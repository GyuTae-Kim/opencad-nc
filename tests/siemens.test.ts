import { describe, expect, it } from 'vitest';
import { detectGcodeDialect, looksSiemens, parseGcode } from '../src/gcode';
import { parseNcFile } from '../src/index';
import { parseSiemens } from '../src/siemens';
import { FLAG_MACHINE_EST, MOVE_ARC, MOVE_DRILL, moveEnd, type NcProgram } from '../src/model';
import { makeSource } from '../src/text';
import { translate } from '../site/i18n.mjs';

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const ends = (p: NcProgram): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(moveEnd(p.moves, i).map(r3));
  return out;
};
const run = (text: string): NcProgram => parseSiemens(makeSource(text), { initialPosition: [0, 0, 50] });
const holes = (p: NcProgram): number[][] => {
  const out: number[][] = [];
  for (let h = 0; h < p.holes.count; h++) out.push([0, 1, 2].map((k) => r3(p.holes.top[h * 3 + k]!)));
  return out;
};
const sweeps = (p: NcProgram): number[] => Array.from(p.arcs.sweep, (s) => Math.round((s * 180) / Math.PI));

const BASIC = `; SINUMERIK TEST
N10 G90 G17 G54 G71
N20 T="CUTTER_10" D1
N30 M6
N40 S3000 M3
N50 G0 X0 Y0 Z10
N60 R1=20
N70 G1 X=R1 Y0 Z-1 F200
N80 G2 X40 Y0 CR=10
N90 G1 X=IC(10)
N100 G3 X50 Y20 I=AC(50) J=AC(10)
N110 G0 Z10
N120 MCALL CYCLE81(10,0,2,-5,)
N130 X10 Y10
N140 X20 Y10
N150 MCALL
N160 TRANS X100
N170 ROT RPL=30
N180 G0 X0 Y0
N190 G1 X10 F100
N200 TRANS
N210 L100
N220 SUPA G0 Z0
N230 M30`;

describe('Siemens Sinumerik', () => {
  it('판별: MCALL·CYCLE·T="…"·CR=·AC(…)·%_N_ 머리, 다른 방언은 아님', () => {
    expect(looksSiemens(BASIC)).toBe(true);
    expect(detectGcodeDialect(BASIC)).toBe('siemens');
    expect(detectGcodeDialect('%_N_PART1_MPF\n;$PATH=/_N_WKS_DIR/_N_A_WPD\nG0 X0')).toBe('siemens');
    expect(detectGcodeDialect('N10 G1 X10 CR=5')).toBe('siemens');
    expect(detectGcodeDialect('%\nO1000\nG0 X0 Y0\nG81 X1 Y1 Z-1 R1 F100\nM30\n%')).toBe('fanuc');
    expect(detectGcodeDialect('o100 sub\nG1 X1\no100 endsub')).toBe('linuxcnc');
    expect(detectGcodeDialect('%\nO1000 (HAAS)\nG0 X0')).toBe('haas');
    // Fanuc 괄호 주석 안의 CR=·T="…"·MCALL은 Siemens 표지가 아니다
    expect(detectGcodeDialect('%\nO0004 (COMP)\n(T1 D=10. CR=0. - FLAT END MILL)\n(MCALL T="X")\nG0 X0\nM30\n%')).toBe('fanuc');
    expect(parseNcFile('part.mpf', BASIC).kind).toBe('gcode');
    const p = parseNcFile('part.mpf', BASIC);
    if ('program' in p) expect(p.program.dialect).toBe('siemens');
  });

  it('주소 = 식, IC/AC, CR=, I=AC, MCALL CYCLE81, TRANS·ROT(절대 지령은 프레임을 바꾼다), SUPA', () => {
    const p = parseSiemens(makeSource(BASIC));
    expect(ends(p).slice(0, 4)).toEqual([
      [20, 0, -1],
      [40, 0, -1],
      [50, 0, -1],
      [50, 20, -1],
    ]);
    expect(sweeps(p)).toEqual([-180, 180]);
    expect(Array.from(p.arcs.center.slice(3, 5))).toEqual([50, 10]);
    expect(holes(p)).toEqual([
      [10, 10, 2],
      [20, 10, 2],
    ]);
    // ROT RPL=30이 TRANS X100을 지운다 → X10이 30도 돈 자리
    expect(ends(p)).toContainEqual([8.66, 5, 10]);
    expect(p.tools.map((t) => t.name)).toEqual(['CUTTER_10']);
    expect(p.warnings.some((w) => w.includes('부프로그램 L100을(를) 찾지 못함'))).toBe(true);
    // SUPA Z0 = 기계 좌표 쪽(안전 높이)
    expect(p.moves.flags[p.moves.count - 1]! & FLAG_MACHINE_EST).toBe(FLAG_MACHINE_EST);
    expect(p.units).toBe('mm');
    expect(p.warnings.some((w) => w.includes('읽을 수 없는'))).toBe(false);
  });

  it('흐름: IF GOTOF·IF/ELSE/ENDIF·WHILE·FOR·REPEAT/UNTIL·REPEAT 표지 P=', () => {
    const p = run(`G71 G90 G1 F100
R1=0
WHILE R1<3
X=R1*10 Y0
R1=R1+1
ENDWHILE
FOR R2=1 TO 2
Y=R2*5
ENDFOR
R3=0
REPEAT
R3=R3+1
UNTIL R3>=2
X=R3*100
IF R3==2 GOTOF SKIP
X999
SKIP: Y99
IF R3>5
X777
ELSE
X55
ENDIF
START: Z-1
END1: Z-2
REPEAT START END1 P=2
M30`);
    expect(ends(p).map((e) => [e[0], e[1], e[2]])).toEqual([
      [0, 0, 50],
      [10, 0, 50],
      [20, 0, 50],
      [20, 5, 50],
      [20, 10, 50],
      [200, 10, 50],
      [200, 99, 50],
      [55, 99, 50],
      [55, 99, -1],
      [55, 99, -2],
      [55, 99, -1],
      [55, 99, -2],
      [55, 99, -1],
      [55, 99, -2],
    ].slice(1));
  });

  it('부프로그램: %_N_…_SPF 머리·PROC 매개변수·L 번호·P 반복·M17·RET', () => {
    const p = run(`%_N_MAIN_MPF
G71 G90 G0 X0 Y0 Z5
HOLEROW P2
L100
DRILLAT(30, 40)
M30
%_N_HOLEROW_SPF
G91 G1 X10 F100
G90
M17
%_N_L100_SPF
G0 Y-5
RET
PROC DRILLAT(REAL XX, REAL YY)
G0 X=XX Y=YY
M17`);
    expect(ends(p)).toEqual([
      [0, 0, 5],
      [10, 0, 5],
      [20, 0, 5],
      [20, -5, 5],
      [30, 40, 5],
    ]);
    expect(p.warnings).toEqual([]);
  });

  it('원호: CIP 중간점, AR 여는 각(중심·끝점), TURN 나선, 극좌표 G111 AP·RP', () => {
    const p = run(`G71 G90 G17 G1 X0 Y0 Z0 F100
CIP X20 Y0 I1=10 J1=10
G2 X40 Y0 AR=180
G3 I-10 J0 AR=90
G2 X50 Y10 I0 J10 TURN=1 Z-4
G111 X100 Y100
G1 RP=10 AP=90
AP=180`);
    // CIP: (0,0) → (10,10) → (20,0) = 중심 (10,0) 시계
    expect(Array.from(p.arcs.center.slice(0, 2)).map(r3)).toEqual([10, 0]);
    expect(sweeps(p)[0]).toBe(-180);
    expect(sweeps(p)[1]).toBe(-180);
    // 중심 (30,0)에서 (40,0)을 반시계 90도 → (30,10)
    expect(ends(p)[3]).toEqual([30, 10, 0]);
    // TURN=1: 한 바퀴 더(360 + 원래 호)
    expect(Math.abs(sweeps(p)[3]!)).toBeGreaterThan(360);
    expect(ends(p).slice(-2)).toEqual([
      [100, 110, -4],
      [90, 100, -4],
    ]);
    expect(Array.from(p.moves.kind).filter((k) => k === MOVE_ARC).length).toBe(4);
  });

  it('HOLES1·HOLES2 + MCALL CYCLE83(쪼기)·CYCLE82(휴지)', () => {
    const p = run(`G71 G90 G17 T1 M6
G0 X0 Y0 Z20
MCALL CYCLE83(10, 0, 2, -12, , -4, , 2, 0, 0, 1, 1)
HOLES1(0, 0, 0, 10, 10, 3)
MCALL CYCLE82(10, 0, 2, -3, , 1.5)
HOLES2(50, 50, 20, 0, 0, 4)
MCALL
M30`);
    expect(holes(p).map((h) => [h[0], h[1]])).toEqual([
      [10, 0],
      [20, 0],
      [30, 0],
      [70, 50],
      [50, 70],
      [30, 50],
      [50, 30],
    ]);
    // CYCLE83: 첫 절입 4(FDEP -4), 2씩 줄여 최소 2 → -4, -6, -8, -10, -12
    const drills: number[] = [];
    for (let i = p.holes.move[0]!; i < p.holes.move[1]!; i++) if (p.moves.kind[i] === MOVE_DRILL) drills.push(r3(moveEnd(p.moves, i)[2]));
    expect(drills).toEqual([-4, -6, -8, -10, -12]);
    expect(p.stats.dwellTime).toBeCloseTo(1.5 * 4);
  });

  it('프레임: ATRANS·AROT 덧붙이기, MIRROR는 원호 방향을 뒤집고, SCALE은 배율', () => {
    const p = run(`G71 G90 G17 G1 F100 X0 Y0 Z0
TRANS X10
ATRANS Y5
AROT RPL=90
G1 X10 Y0
TRANS
MIRROR X0
G0 X0 Y0
G2 X10 Y0 CR=5
MIRROR
SCALE X2 Y2
G1 X10 Y10
SCALE`);
    // (10,0)을 90도 돌리고 (10,5)만큼: (10, 15)
    expect(ends(p)[1]).toEqual([10, 15, 0]);
    // 거울 X: (10,0) → (-10,0), 시계 → 반시계
    const arcIdx = Array.from(p.moves.kind).indexOf(MOVE_ARC);
    expect(ends(p)[arcIdx]).toEqual([-10, 0, 0]);
    expect(Math.sign(p.arcs.sweep[0]!)).toBe(1);
    expect(ends(p)[ends(p).length - 1]).toEqual([20, 20, 0]);
  });

  it('G74 기준점 접근, G4 F 초, G70 inch, 지원하지 않는 사이클·시스템 변수는 경고', () => {
    const p = run(`G70 G90 G0 X1 Y1 Z1
G4 F2.5
G1 Z-0.1 F10
G74 Z1=0
CYCLE930(10, 0, 1, -5)
R5=$AA_IW[X]
G0 X2`);
    expect(p.units).toBe('inch');
    expect(p.stats.dwellTime).toBeCloseTo(2.5);
    expect(p.moves.flags[2]! & FLAG_MACHINE_EST).toBe(FLAG_MACHINE_EST);
    // 44차: CYCLE71은 그리게 되어 지원하지 않는 사이클 보기를 CYCLE72로, 46차: CYCLE72도 그리게 되어 CYCLE76(사각 돌출부 밀링)으로,
    // 356차: CYCLE76도 그리게 되어 CYCLE90(나사 밀링)으로, 358차: CYCLE90도 그리게 되어 CYCLE93(선반 홈)으로,
    // 359차: CYCLE93도 그리게 되어 CYCLE930(ShopTurn 홈 — 그리지 않음)으로 바꿈
    expect(p.warnings.some((w) => w.includes('CYCLE930') && w.includes('지원하지 않음'))).toBe(true);
    expect(p.warnings.some((w) => w.includes('$AA_IW'))).toBe(true);
    expect(ends(p).slice(-1)[0]![0]).toBe(2);
  });

  it('44차: 선반 모드에서도 G90·G94 X Z는 절대 이동·분당 이송(Fanuc 단순 사이클로 그리지 않음), X는 지름 지정', () => {
    const p = parseSiemens(makeSource('G71 G18\nT1 D1\nG0 X81 Z125\nG0 G90 X60 Z110\nG1 G94 X50 Z100 F100\nM30'), { lathe: true, initialPosition: [100, 0, 200] });
    expect(ends(p)).toEqual([
      [40.5, 0, 125],
      [30, 0, 110],
      [25, 0, 100],
    ]);
    expect(p.latheSystem).toBeUndefined();
  });
});

/**
 * 556차: 프로그램이 적은 설정 원점 $P_UIFR([1]~[4] = G54~G57, [5]~ = G505~). 전에는 「대입은 무시함」이라 두 자리(G54·G55)에 나눠 깎는 글을 「G55 오프셋 값을 몰라 G54와(과) 같은 원점으로 그림」으로 겹쳐 그렸다.
 * 같은 값을 적은 Fanuc G10 L2 글과 같은 길이어야 한다. 이동만 읽는다(회전·배율·대칭이 있으면 통째로 전처럼 무시하고 알림)
 */
describe('556차 — Sinumerik 설정 원점 $P_UIFR', () => {
  const part = (g: string): string[] => [`${g} G0 X0 Y0 Z5`, 'G1 Z-1 F100', 'X10', 'G2 X10 Y10 I0 J5', 'G0 Z5'];
  const strip = (w: string): string => w.replace(/^\d+번 줄: /, '').replace(/ \(모두 \d+번\)$/, '');
  const sie = (lines: string[], opts: object = {}) => {
    const p = parseSiemens(makeSource(['G71 G17 G90', ...lines, 'M30'].join('\n')), { initialPosition: [0, 0, 50], ...opts });
    return { ends: ends(p), warns: p.warnings.map(strip) };
  };
  const fanuc = (lines: string[]) => ends(parseGcode(['G21 G17 G90', ...lines, 'M30'].join('\n'), { dialect: 'fanuc', initialPosition: [0, 0, 50] }));
  const IGNORED = '시스템 변수 $P_UIFR 대입은 무시함';
  const UNKNOWN = 'G55 오프셋 값을 몰라 G54와(과) 같은 원점으로 그림';
  const G54 = '$P_UIFR[1]=CTRANS(X,-300,Y,-200,Z,-400)';
  const WANT = fanuc(['G10 L2 P1 X-300 Y-200 Z-400', 'G10 L2 P2 X-180 Y-150 Z-390', ...part('G54'), ...part('G55')]);

  it.each<[string, string[]]>([
    ['CTRANS', [G54, '$P_UIFR[2]=CTRANS(X,-180,Y,-150,Z,-390)']],
    ['축·성분 하나씩(빈칸·식)', [G54, 'R1=2', '$P_UIFR[R1,X,TR]=-180', '$P_UIFR[ 2 , Y , TR ] = -(100+50)', '$P_UIFR[2,Z,TR]=-390 $P_UIFR[2,Z,RT]=0']],
    ['굵은 값 + 미세 값', [G54, '$P_UIFR[2]=CTRANS(X,-181,Y,-150):CFINE(X,1)', '$P_UIFR[2,Z,TR]=-391', '$P_UIFR[2,Z,FI]=1']],
    ['적은 값을 읽어 옮김', [G54, '$P_UIFR[2]=$P_UIFR[1]:CTRANS(X,120)', '$P_UIFR[2,Y,TR]=$P_UIFR[1,Y,TR]+50', '$P_UIFR[2,Z,TR]=$P_UIFR[2,Z,TR]+10']],
    ['바꾸지 않는 회전·배율·회전축 0', [G54, '$P_UIFR[2]=CTRANS(X,-180,Y,-150,Z,-390,C,0):CROT(Z,0):CSCALE(X,1)', '$P_UIFR[2,X,SC]=1', '$P_UIFR[2,X,MI]=0', '$P_UIFR[2,C,TR]=0']],
  ])('%s: G55 자리가 Fanuc G10 L2와 같은 곳, 알림 없음', (_n, head) => {
    const p = sie([...head, ...part('G54'), ...part('G55')]);
    expect(p.warns).toEqual([]);
    expect(p.ends).toEqual(WANT);
    // 둘째 자리는 두 값의 차이(120, 50, 10)만큼 옮겨짐
    expect(p.ends.slice(-1)[0]).toEqual([130, 60, 15]);
  });

  it('[5]는 G505, 자동 판별(.nc·앱 길)로도, 같은 블록의 뒤 낱말도 읽음', () => {
    const p = sie([G54, '$P_UIFR[5]=CTRANS(X,-180,Y,-150,Z,-390)', ...part('G54'), ...part('G505')]);
    expect([p.ends, p.warns]).toEqual([WANT, []]);
    const f = parseNcFile('two.nc', ['G71 G17 G90', G54, '$P_UIFR[2]=CTRANS(X,-180)', ...part('G54'), ...part('G55'), 'M30'].join('\n'));
    if (!('program' in f)) throw new Error('프로그램이 아님');
    expect(f.program.dialect).toBe('siemens');
    expect(ends(f.program).slice(-1)[0]).toEqual([130, 210, 405]);
    expect(sie(['X1 $P_UIFR[2]=CTRANS(X,-180) Y2'])).toEqual({ ends: [[1, 2, 50]], warns: [] });
  });

  it('적은 값은 그 좌표계를 다음에 고를 때 듦', () => {
    const p = sie([G54, '$P_UIFR[2]=CTRANS(X,-180,Y,-200,Z,-400)', 'G54 G0 X0 Y0 Z5', 'G55 X0', '$P_UIFR[2,X,TR]=-100', 'X1', 'G55 X1', 'G54 X1']);
    expect(p.ends.map((e) => e[0])).toEqual([0, 120, 121, 201, 1]);
    expect(p.warns).toEqual([]);
  });

  it('첫 이동 뒤 처음 고르는 G54의 값은 알리지 않고, 그리는 기준이 된 뒤 바꾸면 G10 L2처럼 알림(옮기지 않음)', () => {
    expect(sie(['G0 X0 Y0 Z20', G54, ...part('G54')]).warns).toEqual([]);
    const p = sie([G54, 'G54 G0 X0 Y0 Z5', '$P_UIFR[1,X,TR]=-250', 'G54 X10']);
    expect([p.ends.slice(-1)[0], p.warns]).toEqual([[10, 0, 5], ['G54 오프셋 값이 첫 이동 뒤에 바뀜 — 바뀐 몫만큼 옮기지 않고 그림']]);
  });

  it.each<[string, string[], number[], string[]]>([
    ['둘 다 X만', ['$P_UIFR[1,X,TR]=-300', '$P_UIFR[2,X,TR]=-180'], [130, 10, 5], ['G55 Y·Z 오프셋 값을 몰라 G54와(과) 같은 원점으로 그림']],
    ['G55만 X만', [G54, '$P_UIFR[2,X,TR]=-180'], [130, 10, 5], ['G55 Y·Z 오프셋 값을 몰라 G54와(과) 같은 원점으로 그림']],
    ['G54만 X만', ['$P_UIFR[1,X,TR]=-300', '$P_UIFR[2]=CTRANS(X,-180,Y,50)'], [130, 60, 5], ['G54 Y·Z 오프셋 값을 몰라 0으로 보고 G55 Y·Z 값만큼 옮겨 그림']],
    ['G54는 적지 않음', ['$P_UIFR[2]=CTRANS(X,120)'], [130, 10, 5], ['G54 오프셋 값을 몰라 0으로 보고 G55 값만큼 옮겨 그림']],
  ])('적지 않은 축은 같은 원점으로 보고 그 축을 알림: %s', (_n, head, last, warns) => {
    const p = sie([...head, ...part('G54'), ...part('G55')]);
    expect([p.ends.slice(-1)[0], p.warns]).toEqual([last, warns]);
    for (const w of warns) for (const l of ['en', 'de', 'ja', 'zh-CN']) expect(translate(w, l), l).not.toMatch(/[가-힣]/);
  });

  it('SUPA(기계 좌표): 모든 축을 적었으면 그 자리로, X만 적었으면 Z를 0으로 지어내지 않고 전처럼 안전 높이로', () => {
    const back = (head: string[]) => sie([...head, ...part('G54'), 'SUPA G0 Z0']);
    const full = back([G54]);
    expect([full.ends.slice(-1)[0], full.warns]).toEqual([[10, 10, 400], []]);
    const none = back([]);
    expect(none.warns.join()).toContain('안전 높이');
    expect(back(['$P_UIFR[1,X,TR]=-300'])).toEqual(none);
    // 557차: 아는 축만 적은 SUPA는 그 자리로(전에는 한 축이라도 모르면 X·Y도 제자리)
    const x = sie(['$P_UIFR[1,X,TR]=-300', ...part('G54'), 'SUPA G0 X-280']);
    expect([x.ends.slice(-1)[0], x.warns]).toEqual([[20, 10, 5], []]);
  });

  it('인치 글의 값은 인치, 선반 X는 TRANS처럼 반지름', () => {
    const inch = parseSiemens(makeSource('G70 G17 G90\n$P_UIFR[1]=CTRANS(X,0)\n$P_UIFR[2]=CTRANS(X,2)\nG54 G0 X0 Y0 Z1\nG55 X1\nM30'), { initialPosition: [0, 0, 2] });
    expect([inch.units, ends(inch).slice(-1)[0]]).toEqual(['inch', [3, 0, 1]]);
    const turn = (shift: string[]): number[][] => sie(['DIAMON', '$P_UIFR[1]=CTRANS(X,0)', 'G54 G0 X40 Z5', ...shift, 'X30 Z0'], { lathe: true }).ends;
    expect(turn(['$P_UIFR[2]=CTRANS(X,5,Z,-100)', 'G55'])).toEqual(turn(['TRANS X5 Z-100']));
    expect(turn(['TRANS X5 Z-100']).slice(-1)[0]).toEqual([20, 0, -100]);
  });

  it.each([
    '$P_UIFR[2]=CTRANS(X,-180):CROT(Z,30)',
    '$P_UIFR[2]=CTRANS(X,-180):CMIRROR(X)',
    '$P_UIFR[2]=CTRANS(X,-180,C,90)',
    '$P_UIFR[2]=FRAME1',
    '$P_UIFR[2]=$P_UIFR[3]',
    '$P_UIFR[2,Z,RT]=30',
    '$P_UIFR[2,X,TR]=$AA_IW[X]',
    '$P_UIFR[2,X,TR]=$P_UIFR[3,X,TR]',
    '$P_UIFR[0]=CTRANS(X,-180)',
    '$P_UIFR[100]=CTRANS(X,-180)',
  ])('이동만이 아니거나 값을 모르면 통째로 전처럼 무시하고 알림: %s', (line) => {
    const p = sie([line, ...part('G54'), ...part('G55')]);
    expect(p.warns).toEqual([IGNORED, UNKNOWN]);
    expect(p.ends).toEqual(sie([...part('G54'), ...part('G55')]).ends);
  });
});

describe('569차 — Sinumerik 각·모서리 이송·점 패턴·식', () => {
  const S = (b: string, sub = ''): string => `%_N_TEST_MPF\nG17 G90 G71 G94\nT1 D1 M6\nS1000 M3\nG0 X0 Y0 Z10\n${b}\nM30\n${sub}`;
  const go = (b: string, sub = ''): NcProgram => parseSiemens(makeSource(S(b, sub)), { initialPosition: [0, 0, 10] });
  /** 머리의 첫 급속 뒤 끝점들 */
  const pts = (b: string, sub = ''): number[][] => ends(go(b, sub)).filter((_, i, a) => i > 0 || a[0]!.some((v, k) => v !== [0, 0, 10][k]));

  it('ANG= 각으로 준 직선: 한 좌표와 평면 첫 축에서 잰 각 — 전에는 ANG을 말없이 버려 적은 축만 움직였다', () => {
    expect(pts('G1 X10 F100\nX20 ANG=45')).toEqual([[10, 0, 10], [20, 10, 10]]);
    expect(pts('G1 X10 F100\nY10 ANG=45')).toEqual([[10, 0, 10], [20, 10, 10]]);
    expect(pts('G1 X10 F100\nG91 X10 ANG=135')).toEqual([[10, 0, 10], [20, -10, 10]]);
    expect(pts('G1 X10 F100\nX20 ANG=45 RND=2\nX40').length).toBe(4);
    // 선반(G18)은 첫 축이 Z — 설명서 꼴 X88.8 ANG=110: Z는 반지름 차 / tan(110°)
    const t = parseSiemens(makeSource('G18 G90 G95 DIAMON\nT1 D1\nS500 M3\nG0 X40 Z0\nG1 X88.8 ANG=110 F0.2\nM30'), { lathe: true, initialPosition: [0, 0, 0] });
    const [x, , z] = moveEnd(t.moves, t.moves.count - 1);
    expect([x, z]).toEqual([expect.closeTo(44.4, 6), expect.closeTo(24.4 / Math.tan((110 * Math.PI) / 180), 6)]);
  });

  it('ANG을 쓸 수 없는 블록은 알리고 좌표만, DEF로 만든 ANG은 전처럼 변수', () => {
    const p = go('G1 X20 Y20 ANG=30 F100');
    expect(p.warnings).toEqual(['6번 줄: ANG은 한 축만 적은 직선이나, 다음 블록에 끝점과 각이 있는 두 직선에서만 읽음 — 무시함']);
    expect(ends(p).at(-1)).toEqual([20, 20, 10]);
    const q = go('DEF REAL ANG\nANG=30\nG1 X=ANG F100');
    expect([ends(q).at(-1), q.warnings]).toEqual([[30, 0, 10], []]);
  });

  it('FRC는 그 모서리만, FRCM은 FRCM=0까지 모서리마다의 이송 — 길은 같고 시간만', () => {
    const feeds = (b: string): number[] => {
      const p = go(b);
      return Array.from({ length: p.moves.count }, (_, i) => i).filter((i) => p.moves.kind[i] === MOVE_ARC).map((i) => p.moves.feed[i]!);
    };
    expect(feeds('G1 X20 F100 RND=5 FRC=50\nY20 RND=5\nX0')).toEqual([50, 100]);
    expect(feeds('G1 X20 F100 RND=5 FRCM=50\nY20 RND=5\nX0 RND=5 FRCM=0\nY0')).toEqual([50, 50, 100]);
    expect(feeds('RNDM=5 FRCM=50\nG1 X20 F100\nY20 FRC=20\nX0')).toEqual([50, 20]);
    expect(pts('G1 X20 F100 RND=5 FRC=50\nY20\nX0')).toEqual(pts('G1 X20 F100 RND=5\nY20\nX0'));
  });

  it('CYCLE801 격자·틀: 자리마다 MCALL 사이클 — 손셈 자리(바탕 각 0·90도), 틀은 둘레만', () => {
    const drill = (c: string): string[] => holes(go(`F100\nMCALL CYCLE81(5,0,2,-3)\n${c}\nMCALL`)).map(([x, y]) => `${x},${y}`).sort();
    expect(drill('CYCLE801(10,20,0,10,5,3,2,0)')).toEqual(['10,20', '10,25', '20,20', '20,25', '30,20', '30,25']);
    expect(drill('CYCLE801(10,20,90,10,5,3,2,0,0,0,0,"",0,1)')).toEqual(['10,20', '10,30', '10,40', '5,20', '5,30', '5,40']);
    const frame = drill('CYCLE801(0,0,0,10,10,4,3,1)');
    expect(frame).toHaveLength(10);
    expect(new Set(frame).size).toBe(10);
    expect(frame.filter((s) => s === '10,10' || s === '20,10')).toEqual([]);
    expect(drill('CYCLE801(0,0,0,10,10,2,3,1)')).toHaveLength(6);
  });

  it('CYCLE801의 읽지 않는 값: 기울임 각이면 그리지 않고, 숨긴 자리는 그리고 알림', () => {
    const skew = go('MCALL CYCLE81(5,0,2,-3)\nCYCLE801(0,0,0,10,10,2,1,0,0,30,0)\nMCALL');
    expect([skew.holes.count, skew.warnings]).toEqual([0, ['7번 줄: CYCLE801: 기울임 각(_ANG1·_ANG2)은 읽지 않음 — 그리지 않음']]);
    const hide = go('F100\nMCALL CYCLE81(5,0,2,-3)\nCYCLE801(0,0,0,10,10,2,1,0,0,0,0,"1",0,0)\nMCALL');
    expect([hide.holes.count, hide.warnings]).toEqual([2, ['8번 줄: CYCLE801: 숨긴 자리(_HIDE)도 그림']]);
  });

  it('MCALL 부프로그램은 HOLES1·HOLES2·CYCLE801의 자리마다 부르고, 다 돌면 다음 줄로 — 전에는 자리만 지나갔다', () => {
    const sub = '%_N_PRB_SPF\nG1 Z-1 F100\nG0 Z10\nRET\n';
    for (const c of ['HOLES1(0,0,0,10,10,3)', 'HOLES2(20,0,10,0,90,3)', 'CYCLE801(10,0,0,10,10,3,1,0)']) {
      const p = go(`MCALL PRB\n${c}\nMCALL\nG0 X99`, sub);
      expect(ends(p).filter((e) => e[2] === -1), c).toHaveLength(3);
      expect([ends(p).at(-1)![0], p.warnings], c).toEqual([99, []]);
    }
    const one = go('MCALL PRB\nHOLES1(0,0,0,10,10,3)\nMCALL', sub);
    expect(ends(one).filter((e) => e[2] === -1).map((e) => e[0])).toEqual([10, 20, 30]);
    const lost = go('MCALL PRQ\nHOLES1(0,0,0,10,10,2)\nMCALL\nG0 X99');
    expect([ends(lost).at(-1)![0], lost.warnings.length]).toEqual([99, 1]);
  });

  it('ROTS 셋과 CROTS는 알리고 움직이지 않으며(전에는 각을 좌표로 읽어 급속), 하나면 ROT·AROT와 같다', () => {
    for (const [k, b] of [['ROTS', 'ROTS X45 Y30 Z10'], ['CROTS', 'CROTS X45 Y30']] as const) {
      const p = go(`${b}\nG1 X10 F100`);
      expect([ends(p).slice(-1), p.moves.count, p.warnings]).toEqual([[[10, 0, 10]], go('G1 X10 F100').moves.count, [`6번 줄: ${k} 입체 각 회전은 지원하지 않음(앞 프레임 그대로 그림)`]]);
    }
    expect(pts('ROTS Z90\nG1 X10 F100')).toEqual(pts('ROT Z90\nG1 X10 F100'));
    expect(pts('TRANS X5\nAROTS Z90\nG1 X10 F100')).toEqual(pts('TRANS X5\nAROT Z90\nG1 X10 F100'));
  });

  it('식: MINVAL·MAXVAL과 비트 연산 B_AND·B_OR·B_XOR·B_NOT — 전에는 읽을 수 없는 블록', () => {
    const x = (e: string): number => ends(go(`G1 X=${e} F100`)).at(-1)![0]!;
    expect(['MINVAL(3,5)', 'MAXVAL(3,5)', '12 B_AND 10', '12 B_OR 3', '12 B_XOR 10', '(B_NOT 5)+7', '1+4 B_AND 4'].map(x)).toEqual([3, 5, 8, 15, 6, 1, 4]);
  });

  it('PROC의 VAR 매개변수는 값만 넘김을 알린다 — VAR 없는 매개변수는 알리지 않는다', () => {
    const w = (v: string): string[] => go('DEF REAL WERT=1\nSUBV(WERT)\nG1 X=WERT F100', `%_N_SUBV_SPF\nPROC SUBV(${v}REAL PAR)\nPAR=PAR+4\nRET\n`).warnings;
    expect([w('VAR '), w('')]).toEqual([['7번 줄: SUBV의 VAR 매개변수는 값만 넘김 — 부른 쪽 변수는 바뀌지 않음'], []]);
  });

  it('새 알림은 네 언어 사전에 있다', () => {
    const msgs = ['ANG은 한 축만 적은 직선이나, 다음 블록에 끝점과 각이 있는 두 직선에서만 읽음 — 무시함', '읽을 수 없는 블록 — 두 입체 각이 평면을 정하지 못함', 'CYCLE801: 숨긴 자리(_HIDE)도 그림', 'ROTS 입체 각 회전은 지원하지 않음(앞 프레임 그대로 그림)', 'SUBV의 VAR 매개변수는 값만 넘김 — 부른 쪽 변수는 바뀌지 않음', '#3000 알람 — 기계는 여기서 멈춤, 뒤는 이어서 그림'];
    for (const l of ['en', 'de', 'ja', 'zh-CN']) for (const m of msgs) expect(translate(m, l), `${l} ${m}`).not.toMatch(/[가-힣]/);
  });
});

describe('570차 — Sinumerik 입체 각 둘·두 직선의 각', () => {
  const S = (b: string): string => `%_N_TEST_MPF\nG17 G90 G71 G94\nT1 D1 M6\nS1000 M3\nG0 X0 Y0 Z0\n${b}\nM30\n`;
  const go = (b: string): NcProgram => parseSiemens(makeSource(S(b)), { initialPosition: [0, 0, 0] });
  const D = Math.PI / 180;
  /** 프레임 아래 길이 10의 새 축 끝점(그 축만 움직인다) */
  const axis = (frame: string, a: string): number[] => moveEnd(go(`${frame}\nG1 ${a}10 F100`).moves, 0);
  const near = (got: number[], want: number[]): void => got.forEach((v, k) => expect(v, `${got.map(r3)} ≠ ${want.map(r3)}`).toBeCloseTo(want[k]!, 6));

  it('ROTS X·Y: 새 X축은 처음의 XZ 평면에서 Y각만큼, 새 평면은 YZ 평면과 X각인 선에서 만난다 — 전에는 알리고 기울이지 않았다', () => {
    const x = axis('ROTS X45 Y30', 'X');
    near(x, [10 * Math.cos(30 * D), 0, -10 * Math.sin(30 * D)]);
    const y = axis('ROTS X45 Y30', 'Y');
    const z = axis('ROTS X45 Y30', 'Z');
    // YZ 평면의 X45도 선은 새 평면 안 — 새 Z축과 직각. 세 축은 서로 직각이고 길이 10
    expect(z[1]! * Math.cos(45 * D) + z[2]! * Math.sin(45 * D)).toBeCloseTo(0, 6);
    for (const [u, v] of [[x, y], [y, z], [z, x]] as const) expect(u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!).toBeCloseTo(0, 6);
    for (const u of [x, y, z]) expect(Math.hypot(...u)).toBeCloseTo(10, 6);
    expect(go('ROTS X45 Y30\nG1 X10 F100').warnings).toEqual([]);
  });

  it('짝마다의 첫 축: Z·X는 새 Z축이 YZ 평면에서 X각, Y·Z는 새 Y축이 XY 평면에서 Z각. 한 각이 0이면 ROT와 같다', () => {
    near(axis('ROTS Z45 X30', 'Z'), [0, -10 * Math.sin(30 * D), 10 * Math.cos(30 * D)]);
    near(axis('ROTS Y45 Z30', 'Y'), [-10 * Math.sin(30 * D), 10 * Math.cos(30 * D), 0]);
    for (const a of ['X', 'Y', 'Z']) {
      near(axis('ROTS X45 Y0', a), axis('ROT X45', a));
      near(axis('ROTS X0 Y30', a), axis('ROT Y30', a));
    }
  });

  it('AROTS는 앞 프레임에 더하고 ROTS는 새로 놓는다. 평면이 서지 않는 두 각은 읽을 수 없는 블록', () => {
    const [ax, ay, az] = axis('ROTS X45 Y30', 'X');
    near(moveEnd(go('TRANS X5 Y6\nAROTS X45 Y30\nG1 X10 Y0 Z0 F100').moves, 0), [5 + ax!, 6 + ay!, az!]);
    near(moveEnd(go('TRANS X5 Y6\nROTS X45 Y30\nG1 X10 Y0 Z0 F100').moves, 0), [ax!, ay!, az!]);
    expect(go('ROTS X90 Y90\nG1 X10 F100').warnings).toEqual(['6번 줄: 읽을 수 없는 블록 — 두 입체 각이 평면을 정하지 못함']);
  });

  it('두 직선: 각만 적은 블록은 다음 블록의 끝점·각과 만나는 점까지 — 전에는 알리고 끝점으로 곧게 갔다', () => {
    const want = [[10, 10, 0], [20, 0, 0]];
    for (const [a, b] of [['ANG=45', 'ANG=-45'], ['ANG1=45', 'ANG2=-45'], ['ANG1=45', 'ANG2=315']] as const) {
      const p = go(`G1 F100 ${a}\n; 주석\n\nN30 X20 Y0 ${b}`);
      expect([ends(p), p.warnings], a).toEqual([want, []]);
    }
    // 모서리 모따기 CHF(선 길이)도 만나는 점에서 — 90도 모서리의 5는 두 변을 5/√2씩
    const c = ends(go('G1 F100 ANG=45 CHF=5\nX20 Y0 ANG=-45'));
    expect(c).toEqual([[7.5, 7.5, 0], [12.5, 7.5, 0], [20, 0, 0]]);
  });

  it('두 직선(선반 G18): 각은 Z에서 — 설명서 예 (Z80, X10) 148.65도, 끝점 X85 Z40 100도', () => {
    const p = parseSiemens(makeSource('G18 G90 G95 G71 DIAMOF\nT1 D1\nS500 M3\nG0 X10 Z80\nG1 F0.2\nN20 ANG1=148.65\nN30 X85 Z40 ANG2=100\nM30'), { lathe: true, initialPosition: [10, 0, 80] });
    const m = p.moves.count;
    const [x, , z] = moveEnd(p.moves, m - 2);
    // 두 직선 위에 있는 점: 첫 직선의 기울기 tan 148.65도, 둘째 직선의 기울기 tan 100도
    expect((x! - 10) / (z! - 80)).toBeCloseTo(Math.tan(148.65 * D), 6);
    expect((85 - x!) / (40 - z!)).toBeCloseTo(Math.tan(100 * D), 6);
    expect([moveEnd(p.moves, m - 1).map(r3), p.warnings]).toEqual([[85, 0, 40], []]);
  });

  it('만나는 점을 정할 수 없으면 알리고 그 블록만 버린다: 나란한 두 직선·증분 끝점·각 없는 다음 블록·뒤쪽에서 만남. 축도 각도 뜻이 없는 ANG1=은 전처럼 변수', () => {
    for (const b of ['ANG=0\nX20 Y0 ANG=0', 'ANG=45\nG91 X20 Y0 ANG=-45', 'ANG=45\nX20 Y0', 'ANG=225\nX20 Y0 ANG=-45']) {
      const p = go(`G1 F100\n${b}`);
      expect(ends(p), b).toEqual([[20, 0, 0]]);
      expect(p.warnings[0], b).toMatch(/^7번 줄: ANG은 한 축만 적은 직선이나, 다음 블록에 끝점과 각이 있는 두 직선에서만 읽음 — 무시함(?: \(모두 2번\))?$/);
    }
    for (const d of ['', 'DEF REAL ANG1\n']) {
      const v = go(`${d}ANG1=30\nG1 X=ANG1 F100`);
      expect([ends(v), v.warnings]).toEqual([[[30, 0, 0]], []]);
    }
  });

  it('642차: CYCLE832에 이름으로 적은 정밀도(_FINISH)는 읽지 못한 블록이 아니다. 같은 이름을 스스로 만든 프로그램은 그 값이다', () => {
    const p = go('G1 F100\nCYCLE832(0.01,_FINISH,1)\nCYCLE832(0.05,_ORI_ROUGH,1)\nX20\nCYCLE832(0,_OFF,1)');
    expect([ends(p), p.warnings]).toEqual([[[20, 0, 0]], []]);
    const own = go('DEF REAL _FINISH\n_FINISH=30\nG1 X=_FINISH F100');
    expect([ends(own), own.warnings]).toEqual([[[30, 0, 0]], []]);
    expect(go('G1 X=_POLISH F100').warnings).toHaveLength(1);
  });
});
