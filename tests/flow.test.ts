import { describe, expect, it } from 'vitest';
import { GExpr, evalMprExpr, type GVarRef } from '../src/expr';
import { detectGcodeDialect, parseGcode } from '../src/gcode';
import { moveEnd, type NcProgram } from '../src/model';

const xs = (p: NcProgram): number[] => {
  const out: number[] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(Math.round(moveEnd(p.moves, i)[0] * 1000) / 1000);
  return out;
};
const run = (text: string, opts = {}): NcProgram => parseGcode(text, { initialPosition: [0, 0, 0], ...opts });

describe('식 계산', () => {
  const vars = new Map<GVarRef, number>([
    [1, 3],
    [2, 4],
    ['_x', 7],
  ]);
  const g = (s: string): number | undefined => new GExpr(s, 0, { get: (r) => vars.get(r) }).expr();
  it('G-code 식: 대괄호·변수·함수·낱말 연산', () => {
    expect(g('[#1+#2]*2')).toBe(14);
    expect(g('#1+#2*2')).toBe(11);
    expect(g('SQRT[#1*#1+#2*#2]')).toBe(5);
    expect(g('SIN[30]')).toBeCloseTo(0.5);
    expect(g('ATAN[1]/[1]')).toBeCloseTo(45);
    expect(g('10MOD3')).toBe(1);
    expect(g('2**3')).toBe(8);
    expect(g('#1GT2')).toBe(1);
    expect(g('#1EQ3AND#2LT4')).toBe(0);
    expect(g('#[#1-2]')).toBe(3);
    expect(g('#<_x>+1')).toBe(8);
    expect(g('#99+1')).toBe(1); // 빈 변수는 0
    expect(g('-[#1]')).toBe(-3);
    expect(g('ROUND[2.5]+FIX[-1.5]+FUP[1.2]')).toBe(3 - 2 + 2);
  });
  it('FIX·FUP: Fanuc·ISO·Haas는 소수 버림·올림(음수도 절댓값 기준), LinuxCNC는 floor·ceil', () => {
    const fanuc = (s: string): number => new GExpr(s, 0, { get: () => undefined, fanucRounding: true }).expr();
    expect([fanuc('FIX[-1.2]'), fanuc('FUP[-1.2]'), fanuc('FIX[1.8]'), fanuc('FUP[1.2]'), fanuc('FUP[-2]')]).toEqual([-1, -2, 1, 2, -2]);
    expect([g('FIX[-1.2]'), g('FUP[-1.2]')]).toEqual([-2, -1]);
    const text = '#1=-1.2\n#2=FIX[#1]\n#3=FUP[#1]\nG0 X#2 Y#3 Z5\n';
    const end = (dialect: string): number[] => {
      const p = run(text, { dialect });
      return moveEnd(p.moves, p.moves.count - 1).map((v) => Math.round(v * 1000) / 1000);
    };
    expect(end('fanuc')).toEqual([-1, -2, 5]);
    expect(end('iso')).toEqual([-1, -2, 5]);
    expect(end('haas')).toEqual([-1, -2, 5]);
    expect(end('linuxcnc')).toEqual([-2, -1, 5]);
  });
  it('MPR 식: 이름·괄호·함수·비교·IF', () => {
    const env = new Map<string, number>([
      ['L', 600],
      ['B', 400],
      ['dicke', 19],
    ]);
    const m = (s: string): number => evalMprExpr(s, { get: (n) => env.get(n) });
    expect(m('L/2')).toBe(300);
    expect(m('(L-B)*2+dicke')).toBe(419);
    expect(m('2^3^2')).toBe(512);
    expect(m('SIN(30)*2')).toBeCloseTo(1);
    expect(m('ARCTAN(1)')).toBeCloseTo(45);
    expect(m('SQRT(16)+ABS(-2)')).toBe(6);
    expect(m('L>B')).toBe(1);
    expect(m('L<>600')).toBe(0);
    expect(m('IF L>500 THEN 32 ELSE 16')).toBe(32);
    expect(m('IF L<500 AND B>0 THEN 1 ELSE 2')).toBe(2);
    expect(m('MAX(L,B,1000)')).toBe(1000);
    expect(() => m('L+Q')).toThrow();
    expect(() => m('L+')).toThrow();
  });
});

describe('변수·제어(Fanuc 매크로)', () => {
  it('#변수 대입과 낱말 값', () => {
    const p = run(`#1=10
#2=[#1+5]*2
#3=#1+#2/2
G1 X#1 F100
X#2
X-#1
X[#3-0.5]`);
    expect(xs(p)).toEqual([10, 30, -10, 24.5]);
  });

  it('빈 변수 낱말은 생략한다', () => {
    const p = run(`G1 X5 Y5 F100
G1 X#7 Y10`);
    expect(moveEnd(p.moves, 1)).toEqual([5, 10, 0]);
  });

  it('WHILE DO END 반복', () => {
    const p = run(`#1=1
WHILE [#1 LE 3] DO1
G1 X#1 F100
#1=#1+1
END1
G1 X100`);
    expect(xs(p)).toEqual([1, 2, 3, 100]);
  });

  it('IF GOTO와 IF THEN', () => {
    const p = run(`#1=0
N10 #1=#1+1
G1 X#1 F100
IF [#1 LT 3] GOTO10
IF [#1 EQ 3] THEN #2=50
G1 X#2
GOTO 99
G1 X999
N99 G1 X7`);
    expect(xs(p)).toEqual([1, 2, 3, 50, 7]);
  });

  it('끝없는 반복은 블록 한도에서 멈춘다', () => {
    const p = run(`N1 G91 G1 X1 F100
GOTO1`, { maxBlocks: 1000 });
    expect(p.moves.count).toBe(500);
    expect(p.warnings.some((w) => w.includes('끝없는 반복'))).toBe(true);
  });

  it('M98/M99 부프로그램과 L 반복, P 앞자리 반복 수', () => {
    const p = run(`O0001
G90 G1 X0 F100
M98 P1000 L2
M98 P31000
G1 X100
M30
O1000
G91 X1
G90
M99`);
    expect(xs(p)).toEqual([1, 2, 3, 4, 5, 100]);
    expect(Array.from(p.moves.line).slice(0, 2)).toEqual([7, 7]);
  });

  it('없는 부프로그램은 경고', () => {
    const p = run(`M98 P5555
G1 X1 F100`);
    expect(xs(p)).toEqual([1]);
    expect(p.warnings.some((w) => w.includes('O5555'))).toBe(true);
  });

  it('G65 매크로 호출: 인수 → 지역 변수, 호출이 끝나면 원래 지역 변수', () => {
    const p = run(`#1=1
G65 P9000 A10 B20
G1 X#1 F100
M30
O9000
G1 X#1 F100
G1 X#2
M99`);
    expect(xs(p)).toEqual([10, 20, 1]);
  });

  it('M97 같은 프로그램 안 N 부르기(Haas)', () => {
    const p = run(`G1 X1 F100
M97 P100
G1 X3
M30
N100 G1 X2
M99`);
    expect(xs(p)).toEqual([1, 2, 3]);
  });
});

describe('LinuxCNC o-코드', () => {
  it('sub/call과 인수, 이름 변수', () => {
    const p = run(`o100 sub
  G1 X#1 Y#2 F100
  #<_last> = #1
o100 endsub
o100 call [5] [6]
o100 call [7] [8]
G1 X#<_last>`, { dialect: 'linuxcnc' });
    expect(xs(p)).toEqual([5, 7]);
    expect(moveEnd(p.moves, 1)).toEqual([7, 8, 0]);
    // 마지막 G1 X7은 제자리라 이동이 없다
    expect(p.moves.count).toBe(2);
  });

  it('이 범위에 없는 지역 이름 변수(#<이름>)를 읽으면 경고(LinuxCNC는 오류) — EXISTS·부프로그램 안에서 만든 것·전역(#<_이름>)은 그대로', () => {
    const text = `G21 G17 G90
#<depth> = 5
o100 sub
  G1 X10 Z-#<depth> F100
  o101 if [EXISTS[#<depth>]]
    G1 X99
  o101 endif
  #<inner> = 2
  G1 Y#<inner>
o100 endsub
G0 X0 Y0 Z1
o100 call
G1 Z-#<depth>
M2`;
    const p = run(text, { dialect: 'linuxcnc' });
    expect(p.warnings).toEqual(['4번 줄: 지역 이름 변수 #<depth>가 이 범위에서 정해지지 않음 — LinuxCNC는 오류(빈 값으로 읽음)']);
    // 부프로그램 안의 #<depth>는 빈 값(Z 낱말을 뺌), EXISTS는 0이라 X99로 가지 않음, 주 프로그램에서는 5
    expect(Array.from({ length: p.moves.count }, (_, i) => moveEnd(p.moves, i))).toEqual([
      [0, 0, 1],
      [10, 0, 1],
      [10, 2, 1],
      [10, 2, -5],
    ]);
    expect(run(text.replace(/#<depth>/g, '#<_depth>'), { dialect: 'linuxcnc' }).warnings).toEqual([]);
  });

  it('if/elseif/else/endif', () => {
    const text = (v: number): string => `#1 = ${v}
o1 if [#1 LT 1]
  G1 X10 F100
o1 elseif [#1 LT 2]
  G1 X20 F100
o1 else
  G1 X30 F100
o1 endif
G1 Y1`;
    expect(xs(run(text(0)))[0]).toBe(10);
    expect(xs(run(text(1)))[0]).toBe(20);
    expect(xs(run(text(5)))[0]).toBe(30);
  });

  it('while/endwhile, do/while, repeat/endrepeat, break', () => {
    const p = run(`#1 = 0
o2 while [#1 LT 3]
  #1 = [#1 + 1]
  G1 X#1 F100
o2 endwhile
o3 do
  #1 = [#1 + 1]
  G1 X#1
o3 while [#1 LT 5]
o4 repeat [2]
  G91 G1 X10
o4 endrepeat
G90
o5 while [1]
  G1 X0
  o5 break
o5 endwhile
G1 Y1`, { dialect: 'linuxcnc' });
    expect(xs(p)).toEqual([1, 2, 3, 4, 5, 15, 25, 0, 0]);
  });

  it('방언 판별', () => {
    expect(detectGcodeDialect('o100 sub\nG1 X1\no100 endsub')).toBe('linuxcnc');
    expect(detectGcodeDialect('%\nO1234\nG0 X0\n#100=5\n%')).toBe('fanuc');
    expect(detectGcodeDialect('; Generated for GRBL\nG21\nG0 X1')).toBe('grbl');
    expect(detectGcodeDialect('(Mach3 post)\nG0 X1')).toBe('mach3');
    expect(detectGcodeDialect('0 BEGIN PGM A MM\n1 L X+1 R0 FMAX\n2 END PGM A MM')).toBe('heidenhain');
    expect(detectGcodeDialect('G0 X1 Y2\nG1 Z-1 F100')).toBe('iso');
  });
});

describe('569차 매크로 값', () => {
  const F = (b: string, sub = ''): string => `%\nO0001\nG21 G90 G17\nG0 X0 Y0 Z10.\n${b}\nM30\n${sub}%`;
  const at = (b: string, sub = '', opts = {}): number[] => xs(run(F(b, sub), opts)).slice(1);
  /** 인수를 받은 매크로가 그 지역 변수들을 X로 간다 */
  const args = (call: string, ...n: number[]): number[] => at(call, `O9100\n${n.map((k) => `G1 X#${k} F100`).join('\n')}\nM99\n`);

  it('AND 앞 조건이 거짓이어도 뒤 조건을 읽는다 — 전에는 「읽을 수 없는 블록 — ] 없음」이고 WHILE이 돌지 않았다', () => {
    for (const [a, b, want] of [[1, 1, [9]], [1, 2, [5, 9]], [2, 1, [5, 9]], [2, 2, [5, 9]]] as const) {
      const p = run(F(`#1=1\nIF [[#1 EQ ${a}] AND [#1 EQ ${b}]] GOTO 10\nG1 X5. F100\nN10 G1 X9. F100`));
      expect(xs(p).slice(1)).toEqual(want);
      expect(p.warnings).toEqual([]);
    }
    expect(at('#1=0\n#2=0\nWHILE [[#1 LT 3] AND [#2 LT 2]] DO1\n#1=#1+1\n#2=#2+1\nG1 X#1 F100\nEND1')).toEqual([1, 2]);
    // LinuxCNC도 같은 식 계산기
    expect(xs(run('#1=1\nG1 F100\no1 if [[#1 EQ 5] AND [#1 EQ 1]]\nG1 X5\no1 endif\nG1 X9', { dialect: 'linuxcnc' }))).toEqual([9]);
  });

  it('AND·OR·XOR는 Fanuc 계열에서 비트마다, LinuxCNC는 참·거짓 — 비교 결과(1·0)끼리는 두 방언이 같다', () => {
    const g = (s: string, fanucRounding: boolean): number => new GExpr(s, 0, { get: () => undefined, fanucRounding }).expr();
    expect(['12AND10', '12OR3', '12XOR10', '6AND1'].map((s) => g(s, true))).toEqual([8, 15, 6, 0]);
    expect(['12AND10', '12OR3', '12XOR10', '6AND1'].map((s) => g(s, false))).toEqual([1, 1, 0, 1]);
    for (const f of [true, false]) expect(['[1EQ1]AND[2EQ2]', '[1EQ1]AND[2EQ3]', '[1EQ2]AND[2EQ2]', '[1EQ2]OR[2EQ2]', '[1EQ1]XOR[2EQ2]'].map((s) => g(s, f))).toEqual([1, 0, 0, 1, 0]);
  });

  it('EQ·NE는 빈 값과 0을 가르고(Fanuc 계열) 크고 작음은 빈 값을 0으로 — X0을 넘긴 매크로가 「X 없음」 갈래로 갔다', () => {
    const sub = 'O9100\nIF [#24 EQ #0] GOTO 90\nG1 X5. F100\nN90 G1 X9. F100\nM99\n';
    expect(at('G65 P9100 X0', sub)).toEqual([5, 9]);
    expect(at('G65 P9100 Y0', sub)).toEqual([9]);
    const g = (s: string, fanucRounding = true): number => new GExpr(s, 0, { get: (r) => (r === 1 ? 0 : undefined), fanucRounding }).expr();
    expect(['#1EQ#0', '#1NE#0', '#2EQ#0', '#2NE#0', '#2EQ0', '#2GE0', '#2LT1', '#2+1', '[#2+0]EQ0', '#1EQ0'].map((s) => g(s))).toEqual([0, 1, 1, 0, 0, 1, 1, 1, 1, 1]);
    // 앱이 모르는 시스템 변수는 빈 값이 아니다, LinuxCNC에는 빈 값이 없다
    expect([g('#3901EQ0'), g('#2EQ0', false)]).toEqual([1, 1]);
  });

  it('빈 변수만 대입하면 빈 값 그대로라 그 낱말은 없는 것과 같다 — 전에는 0(셈이 들면 0)', () => {
    expect(at('G1 X5. F100\n#2=#1\nG1 X#2 Y1.')).toEqual([5, 5]);
    expect(at('G1 X5. F100\n#2=#1+0\nG1 X#2 Y1.')).toEqual([5, 0]);
  });

  it('G65 인수: M은 #13, 되풀이한 I·J·K는 #7부터(인수 지정 II), 같은 변수면 뒤의 것 — 한 번씩만 적으면 차례와 상관없이 #4·#5·#6', () => {
    expect(args('G65 P9100 A1. M13 Q17.', 1, 13, 17)).toEqual([1, 13, 17]);
    expect(args('G65 P9100 I4. J5. K6. I7. J8. K9. I10.', 4, 5, 6, 7, 8, 9, 10)).toEqual([4, 5, 6, 7, 8, 9, 10]);
    expect(args('G65 P9100 A1. B2. I-3. I4. D5.', 1, 2, 4, 7)).toEqual([1, 2, -3, 5]);
    expect(args('G65 P9100 D5. I-3. I4.', 4, 7)).toEqual([-3, 4]);
    expect(args('G65 P9100 K6. J5. I4.', 4, 5, 6)).toEqual([4, 5, 6]);
    // 소수점 없는 값 = 최소 단위를 켜면 앞 묶음도 같게
    const p = run(F('G65 P9100 I4000 J5000 I7000', 'O9100\nG1 X#4 F100\nG1 X#5\nG1 X#7\nM99\n'), { integerUnits: true });
    expect(xs(p).slice(1)).toEqual([4, 5, 7]);
  });

  it('모달 정보 #4001·#4009·#4109·#4119: 매크로가 넣어 둔 이송으로 되돌린다 — 전에는 #4109가 비어 F0이 되고 시간이 0이었다', () => {
    const p = run(F('S1000 M3\nG1 X10. F250.\n#12=#4109\nG1 X20. F999.\nG1 X30. F#12'));
    expect(p.warnings).toEqual([]);
    expect(p.moves.feed[3]).toBe(250);
    expect(at('S1000 M3\nG81 X1. Z5. R8. F100\n#1=#4001\n#2=#4009\n#3=#4119\nG80\nG1 X#1\nG1 X#2\nG1 X#3').slice(-3)).toEqual([0, 81, 1000]);
  });

  it('#3000 알람은 말하고 이어 그린다 — 대입하지 않은 갈래는 말하지 않는다', () => {
    expect(run(F('#3000=1(NO TOOL)\nG1 X5. F100')).warnings).toEqual(['5번 줄: #3000 알람 — 기계는 여기서 멈춤, 뒤는 이어서 그림']);
    expect(run(F('IF [1 EQ 1] GOTO 10\n#3000=1(NO TOOL)\nN10 G1 X5. F100')).warnings).toEqual([]);
  });

  it('방언 판별: O 번호 다음 줄이 IF·WHILE로 시작하는 Fanuc 매크로는 LinuxCNC가 아니다 — 한 줄에 적은 o-코드는 그대로 LinuxCNC', () => {
    for (const w of ['IF [#1 EQ #0] GOTO 10', 'WHILE [#1 LT 5] DO1', 'if [#1 eq #0] goto 10']) expect(detectGcodeDialect(`O9100\n${w}\nG1 X1. F100\nN10 M99`)).toBe('fanuc');
    for (const w of ['o100 if [#1 EQ 0]', 'O100IF [#1 EQ 0]', 'o100\twhile [#1 LT 5]', 'o<main> call [1]', '  o3 repeat [2]']) expect(detectGcodeDialect(`${w}\nG1 X1 F100`)).toBe('linuxcnc');
  });
});

describe('569차 소수점 없는 값', () => {
  const F = (b: string, unit = 'G21'): string => `%\nO0001\n${unit} G90 G17\nG0 X0 Y0 Z10.\n${b}\nM30\n%`;
  const H = (b: string): string => `%\n(HAAS VF2)\nO00001\nG21 G90 G17\nG0 X0 Y0 Z10.\n${b}\nM30\n%`;
  const sum = (p: NcProgram): unknown => [xs(p), Array.from({ length: p.moves.count }, (_, i) => moveEnd(p.moves, i).slice(1).map((v) => Math.round(v * 1000) / 1000)), Math.round(p.stats.time * 1000), p.warnings];
  const same = (a: string, b: string, opts = {}): void => expect(sum(run(b, opts))).toEqual(sum(run(a, opts)));

  it('소수점을 뺀 값이 소수점을 적은 값과 같다: 휴지 G4 X·U, 회전각 G68 R, 모서리 ,R·,C, Haas 쪼기 I·J·K — 전에는 1500초·회전 없음·모서리 그대로·한 번에', () => {
    same(F('G4 X1.5\nG1 X5. F100'), F('G4 X1500\nG1 X5. F100'));
    same(F('G4 U1.5\nG1 X5. F100'), F('G4 U1500\nG1 X5. F100'));
    expect(run(F('G4 X1500')).stats.dwellTime).toBeCloseTo(1.5, 6);
    for (const [a, b] of [['45.', '45000'], ['-90.', '-90000']]) same(F(`G68 X0 Y0 R${a}\nG1 X10. F100`), F(`G68 X0 Y0 R${b}\nG1 X10. F100`));
    for (const w of ['R', 'C']) {
      same(F(`G1 X10. F100 ,${w}2.\nG1 Y10.`), F(`G1 X10. F100 ,${w}2000\nG1 Y10.`));
      same(F(`G1 X10. F100 ,${w}2.\nG3 X0 Y10. R10.`), F(`G1 X10. F100 ,${w}2000\nG3 X0 Y10. R10.`));
    }
    same(H('G83 X10. Z-20. R2. I8. J2. K4. F100'), H('G83 X10. Z-20. R2. I8000 J2000 K4000 F100'));
  });

  it('적힌 그대로 뜻이 서는 값은 그대로: 작은 정수(X5·R45·,R2·I8), 요소 안에 드는 ,R150, 한 바퀴 안의 R300', () => {
    expect(run(F('G4 X5')).stats.dwellTime).toBeCloseTo(5, 6);
    for (const [a, b] of [['R45.', 'R45'], ['R300.', 'R300']]) same(F(`G68 X0 Y0 ${a}\nG1 X10. F100`), F(`G68 X0 Y0 ${b}\nG1 X10. F100`));
    same(F('G1 X10. F100 ,R2.\nG1 Y10.'), F('G1 X10. F100 ,R2\nG1 Y10.'));
    same(F('G1 X500. F100 ,R150.\nG1 Y500.'), F('G1 X500. F100 ,R150\nG1 Y500.'));
    same(H('G83 X10. Z-20. R2. I8. J2. K4. F100'), H('G83 X10. Z-20. R2. I8 J2 K4 F100'));
    // Mach3에는 최소 입력 단위가 없다 — 45000° = 125바퀴
    expect(xs(run('G21 G90 G17\nG0 X0 Y0\nG68 X0 Y0 R45000\nG1 X10 F100', { dialect: 'mach3' }))).toEqual([10]);
  });

  it('인치에서 「소수점 없는 값 = 최소 단위」를 켜면 길이는 0.0001 inch, 각·배율·시간은 0.001 — 전에는 모두 0.0001이라 45°가 4.5°, 두 배가 0.2배였다', () => {
    const o = { integerUnits: true };
    same(F('G4 X1.5\nG1 X1. F10.', 'G20'), F('G4 X1500\nG1 X10000 F10.', 'G20'), o);
    same(F('G68 X0 Y0 R45.\nG1 X1. F10.', 'G20'), F('G68 X0 Y0 R45000\nG1 X10000 F10.', 'G20'), o);
    same(F('G51 X0 Y0 I2. J2. K1.\nG1 X1. F10.', 'G20'), F('G51 X0 Y0 I2000 J2000 K1000\nG1 X10000 F10.', 'G20'), o);
    same(F('G16\nG1 X1. Y90. F10.\nG15\nG1 X1. Y9.', 'G20'), F('G16\nG1 X10000 Y90000 F10.\nG15\nG1 X10000 Y90000', 'G20'), o);
    same(F('G17 G16\nG1 X1. Y30. F10.', 'G20'), F('G17 G16\nG1 X10000 Y30000 F10.', 'G20'), o);
  });
});
