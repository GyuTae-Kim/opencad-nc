/**
 * 608차: 회전축이 도는 시간과, 프로그램이 스스로 적은 모서리 폭(src/emitter.ts spun · src/pace.ts). 답은 손셈이다.
 * 무작위 견줌은 README 개발 608차 문단에 적었다(저장소 밖).
 */
import { describe, expect, it } from 'vitest';
import { chainNcFiles, parseNcFile } from '../src/index';
import type { NcMachineOptions, NcProgram } from '../src/model';
import { sourceLine } from '../src/text';

const HEAD = 'G21 G17 G90 G54\nG0 X0 Y0 Z0\n';
const read = (text: string | Uint8Array, machine: NcMachineOptions, o: object = {}, name = 'a.nc'): NcProgram => {
  const r = parseNcFile(name, text, { gcode: { initialPosition: [0, 0, 0], machine, ...o }, heidenhain: { machine } });
  if (!('program' in r)) throw new Error('프로그램이 아님');
  return r.program;
};
const klartext = (body: string, machine: NcMachineOptions, unit = 'MM'): NcProgram => read(`BEGIN PGM A ${unit}\nTOOL CALL 1 Z S1000\nL X+0 Y+0 Z+0 R0 FMAX\n${body}\nEND PGM A ${unit}`, machine, {}, 'a.h');
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-4 * Math.max(1, b);
/** 이동 · 공구 · 갈래의 합이 예상 시간과 같은가 */
const agree = (p: NcProgram): boolean => {
  const t = p.stats;
  return [p.moves.time.reduce((a, b) => a + b, 0), p.tools.reduce((s, x) => s + x.time, 0), t.rapidTime + t.feedTime + t.dwellTime].every((v) => near(v, t.time));
};

describe('회전축이 도는 시간', () => {
  /** 이름, 글, 방언, 답(초), 회전축 급속(도/분), 넣지 못한 블록 [급속, 이송] */
  const ROWS: [string, string, string, number, number?, string?][] = [
    ['색인 90도', 'G1 X10 F600\nG0 B90', 'fanuc', 2.5, 3600],
    ['급속을 모르면 빼고 센다', 'G0 X500\nB90', 'fanuc', 3, 0, '1,0'],
    ['함께 가면 늦은 쪽', 'G0 X100 B90\nX600 B0', 'fanuc', 1.5 + 3, 3600],
    ['두 축은 많이 도는 쪽, 같은 각은 돌지 않음', 'G0 X10 A30 C-90\nA30 C-90', 'fanuc', 1.5, 3600],
    ['G91 · G28 · 온 바퀴를 푸는 G92', 'G0 X10\nG91 G0 C360\nC360\nG90 G92 C0\nG0 C90\nG91 G28 C0', 'fanuc', 0.06 + 12 + 1.5 + 1.5, 3600],
    ['Fanuc 회전만은 도/분', 'G0 X10\nG91 G01 C-90. F300.', 'fanuc', 18.06],
    ['Fanuc 함께면 1도를 1 mm로', 'G91 G01 X20. B40. F300.', 'fanuc', Math.hypot(20, 40) / 5],
    ['LinuxCNC 함께면 직선 길이만, 회전만은 합성', 'G1 X30 A40 F100\nA70 C40 F300', 'linuxcnc', 18 + 10],
    ['Mach3 · Sinumerik처럼 하나만이면 도/분, 둘이나 함께면 모름', 'G1 X1 F360\nA90\nA0 C90\nX2 A1', 'mach3', 1 / 6 + 15 + 1 / 6, 0, '0,2'],
    ['Haas는 설정에 달려, 가장 빨리 돌 때보다 짧지 않다는 것만', 'G1 X6 F360\nA90', 'haas', 1 + 1.5, 3600, '0,1'],
    ['역시간은 블록의 시간', 'G93 G1 X1 F60\nA90 F2', 'haas', 31],
    ['공구 끝점 제어의 F는 공구 끝의 것', 'G43.4 H1\nG1 X100 B30 F600\nB0', 'fanuc', 10.5, 3600, '0,1'],
    ['사이클 가운데 색인하고 뚫음', 'G81 X0 Y0 Z-10 R0 F600\nB90\nG80', 'fanuc', 2.12 + 1.5, 3600],
    ['원통 보간과 G52 뒤의 각은 모름', 'G0 X500\nG7.1 C20\nG1 C90 F360\nG7.1 C0\nG52 B10\nG0 B0', 'fanuc', 3, 0, '0,2'],
    ['인치 프로그램도 도/분', 'G20 G1 X1 F60\nA90 F360', 'fanuc', 16],
  ];

  it('급속 · 이송 · 역시간 · 증분 · 기준점 · 사이클: 감아서 그리든 아니든 같은 시간이고 합도 맞는다', () => {
    const off = ROWS.flatMap(([name, body, dialect, want, rotaryRapid = 0, left = '0,0']) =>
      [false, true].flatMap((rotary) => {
        const p = read((name.startsWith('인치') ? HEAD.replace('G21', 'G20') : HEAD) + body, { rotaryRapid }, { dialect, rotary });
        const got = `${p.turning?.fast ?? 0},${p.turning?.dim ?? 0}`;
        return near(p.stats.time, want) && got === left && agree(p) ? [] : [[name, rotary, p.stats.time, want, got]];
      }),
    );
    expect(off).toEqual([]);
  });

  it('Heidenhain: 하나만 돌면 도/분, M116이나 인치면 모름. Sinumerik은 DC · IC와 FGREF', () => {
    const h = (body: string, unit?: string): unknown[] => {
      const p = klartext(`L X+10 F600\n${body}`, { rotaryRapid: 3600 }, unit);
      return [Math.round((p.stats.time - 1) * 1e3) / 1e3, p.turning?.dim ?? 0];
    };
    expect([h('L C+90 F360'), h('L C+90 FMAX'), h('L C+90 F360 M116'), h('L X+20 C+90 F600'), h('PLANE SPATIAL SPA+30 SPB+0 SPC+0 TURN FMAX\nPLANE RESET TURN FMAX')]).toEqual([[15, 0], [1.5, 0], [1.5, 1], [1.5, 1], [0, 2]]);
    const s = (body: string): unknown[] => {
      const p = read(`G71 G90 G17\nG0 X0 Y0 Z0\n${body}`, { rotaryRapid: 3600 }, { dialect: 'siemens' }, 'a.mpf');
      return [Math.round(p.stats.time * 1e3) / 1e3, p.turning?.dim ?? 0];
    };
    expect([s('G0 X100 C10\nC=DC(350)'), s('G0 X100 C10\nC=IC(-45)'), s('G1 X10 F600\nC90 F360'), s('FGREF[C]=50\nG1 X10 F600\nC90 F360')]).toEqual([[0.933, 0], [1.35, 0], [16, 0], [2.5, 1]]);
  });

  it('추정한 안전 높이로 가며 함께 돌면 직선과 회전 가운데 긴 쪽이다', () => {
    const at = (z: number, rotaryRapid: number): NcProgram => read(`G21 G90 G17\nG0 X0 Y0 Z${z}\n${'G90 G1 Z0 F600\nB90\nG91 G28 Z0 B0\n'.repeat(2)}`, { rotaryRapid }, { dialect: 'fanuc', initialPosition: undefined });
    const [slow, plain] = [at(75, 3600), at(75, 0)];
    // Z0에서 75 + 여유 25까지 0.6초, 90도는 1.5초(앞의 B90은 이송 600도/분으로 9초). 두 번 되풀이한다
    expect([near(slow.stats.time - plain.stats.time, 1.8), agree(slow), agree(plain), near(slow.turning!.time, 19.8)]).toEqual([true, true, true, true]);
  });
});

describe('4축 · 5축의 이송(609차)', () => {
  const DEG = Math.PI / 180;
  /** 이름, 글, 방언, 답(초), 회전축 급속, 뜻을 모르는 블록, 묶인 [줄, 적힌 이송의 몫]…, 이송에 드는 가장 빠른 회전 [도/분, 줄], 더할 기계 값 */
  type Row = [string, string, string, number, number, number, number[], [number, number], NcMachineOptions?];
  const ROWS: Row[] = [
    ['TRAORI: 회전이 따라오면 그대로, 묶으면 회전에 맞춤', 'TRAORI\nG1 X100 A90 F1000\nX110 A0', 'siemens', 6 + 1.5, 3600, 0, [4, 0.4], [9000, 4]],
    ['회전축 급속을 모르면 묶지 않고 드는 회전만 말함', 'TRAORI\nG1 X10 A30 C-90 F1000', 'siemens', 0.6, 0, 0, [], [9000, 3]],
    ['G43.4, 같은 줄을 되풀이', 'G43.4 H1\nM98 P2 L3\nM30\nO2\nG91 G1 X10 B90 F1000\nM99', 'fanuc', 4.5, 3600, 0, [6, 0.4], [9000, 6]],
    ['역시간도 묶임, 회전축만은 떨어질 이송이 없음', 'G93 G1 X10 A90 F60\nG1 A0 F600', 'haas', 3, 3600, 0, [2, 2 / 3], [5400, 2]],
    ['Sinumerik의 처음은 직선 축만 재고 회전축은 함께 끝남', 'G1 X100 A90 F1000\nX110 A0', 'siemens', 7.5, 3600, 0, [3, 0.4], [9000, 3]],
    ['FGROUP에 든 회전축은 1도를 1 mm로, FGROUP()은 처음으로', 'FGROUP(X,Y,Z,A)\nG1 X30 A40 F1000\nFGROUP()\nG1 X60 A0', 'siemens', 3 + 1.8, 0, 0, [], [40 / 0.03, 5]],
    ['FGREF는 그 반지름의 둘레, 회전축만이어도', 'FGROUP(X,Y,Z,A)\nFGREF[A]=50\nG1 X30 A40 F1000\nA0', 'siemens', (Math.hypot(30, 40 * DEG * 50) + 40 * DEG * 50) * 0.06, 0, 0, [], [40 / (Math.hypot(30, 40 * DEG * 50) / 1000), 4]],
    ['처음 반지름으로 회전축만이면 도/분, FGROUP 밖의 회전축은 재지 않음', 'FGROUP(X,Y,Z,A)\nG1 A90 F360\nX30 C40 F1000', 'siemens', 15 + 1.8, 0, 0, [], [40 / 0.03, 4]],
    ['TRAORI에 회전축까지 고른 FGROUP, 직선 축을 뺀 FGROUP은 모름', 'FGROUP(X,Y,Z,A)\nTRAORI\nG1 X100 A9 F1000\nTRAFOOF\nFGROUP(X,Y)\nG1 X130 Z40 A0', 'siemens', 9, 3600, 2, [], [0, -1]],
    ['인치에서도 처음은 1도에 1 mm', 'G70 FGROUP(X,Y,Z,A)\nG1 X1 A40 F10\nFGREF[A]=2\nX2 A0', 'siemens', (Math.hypot(1, 40 / 25.4) + Math.hypot(1, 40 * DEG * 2)) * 6, 0, 0, [], [400 / Math.hypot(1, 40 * DEG * 2), 5]],
    ['Haas는 지름을 주면 회전축만 도는 것까지, 함께 가는 것은 모름', 'G1 A90 F1000\nX100 A0\nB90', 'haas', 25 * Math.PI * 0.06 + 6 + 1.5, 3600, 2, [], [0, -1], { rotaryDiaMm: [100, null, null] }],
  ];

  it('F가 재는 것을 제어기의 설명서대로 셈하고, 회전축이 묶는 줄과 몫을 적는다', () => {
    const off = ROWS.flatMap(([name, body, dialect, want, rotaryRapid, dim, slow, [peak, line], more]) => {
      const head = dialect === 'siemens' ? `${body.startsWith('G70') ? '' : 'G71 '}G17 G90\nG0 X0 Y0 Z0\n` : HEAD;
      const p = read(head + body, { rotaryRapid, ...more }, { dialect }, dialect === 'siemens' ? 'a.mpf' : 'a.nc');
      const t = p.turning!;
      // 표의 줄은 몸글의 줄 + 1(0부터 세면 머리 두 줄 뒤)
      const got = [t.dim, ...t.slow.map((v, i) => (i % 2 ? Math.round(v * 1e4) / 1e4 : v)), t.peakLine];
      const answer = [dim, ...slow.map((v, i) => (i % 2 ? Math.round(v * 1e4) / 1e4 : v)), line];
      return near(p.stats.time, want) && near(t.peak, peak) && got.join() === answer.join() && agree(p) ? [] : [[name, p.stats.time, want, t.peak, peak, got, answer]];
    });
    expect(off).toEqual([]);
  });

  it('Heidenhain: M128 뒤의 F는 보정 이송이라 길의 이송이 아니고, F CONT에서 함께 도는 것은 모른다. 이어 읽어도 줄이 맞는다', () => {
    const h = (body: string): unknown[] => {
      const p = klartext(body, { rotaryRapid: 3600 });
      const t = p.turning;
      return [Math.round(p.stats.time * 1e3) / 1e3, t?.dim, t?.slow, t?.held];
    };
    expect([
      h('L X+100 B+9 F125 M128 F1000\nL X+200'),
      h('L X+10 F100\nL M128 F2000\nL X+20 B+9'),
      h('FUNCTION TCPM F TCP AXIS POS PATHCTRL AXIS\nL X+10 B+90 F1000'),
      h('FUNCTION TCPM F CONT AXIS POS PATHCTRL AXIS\nL X+100 B+90 F1000'),
    ]).toEqual([[96, 0, [], 0], [12, 0, [], 0], [1.5, 0, [4, 0.6 / 1.5], 1], [6, 1, [], 0]]);
    const file = (name: string, x: number) => [{ name, bytes: new TextEncoder().encode(`%\nO1\nG21 G90 G17\nG43.4 H1\nG1 X${x} B90 F1000\nX${x + 10} B0\nM30\n%`) }];
    const two = read(chainNcFiles([file('a.nc', 100), file('b.nc', 115)]), { rotaryRapid: 3600 }, { dialect: 'fanuc' });
    const t = two.turning!;
    expect([t.held, t.slow.filter((_, i) => i % 2 === 0).map((l) => sourceLine(two.source, l)), sourceLine(two.source, t.peakLine), Math.round(t.peak)]).toEqual([3, ['X110 B0', 'G1 X115 B90 F1000', 'X125 B0'], 'G1 X115 B90 F1000', 18000]);
  });
});

describe('프로그램이 적은 모서리 폭', () => {
  const M: NcMachineOptions = { accelMm: [1000, 1000, 1000], cornerMm: 0.05, rotaryRapid: 3600 };
  /** 100 mm/s로 50 + 50 직각: 귀에서 v² = min(1000 r, 100²)일 때의 시간 */
  const square = (r: number): number => 1 + (1e4 + (100 - Math.min(100, Math.sqrt(1000 * r))) ** 2) / 1e5;
  /** 귀에서 δ 안의 원호의 반지름 */
  const wide = (dev: number): number => (dev * Math.SQRT1_2) / (1 - Math.SQRT1_2);
  const L = 'G1 X50 F6000\nY50';
  const t = (body: string, dialect: string, name?: string): number => read(`G90 G17\n${body}`, M, { dialect }, name).stats.time;

  it('LinuxCNC G64 P · G61, Haas G187 E, Sinumerik G641, Heidenhain 사이클 32', () => {
    const rows: [string, number, number][] = [
      ['적지 않으면 넣은 폭', t(L, 'linuxcnc'), square(wide(0.05))],
      ['G64 P', t(`G21 G64 P0.2\n${L}`, 'linuxcnc'), square(wide(0.2))],
      ['같은 블록의 G64 P', t('G21 G64 P0.2 G1 X50 F6000\nY50', 'linuxcnc'), square(wide(0.2))],
      ['P 없는 G64는 묶지 않음', t(`G21 G64\n${L}`, 'linuxcnc'), square(25)],
      ['G61은 귀에서 멈춤', t(`G21 G64 P0.2\nG61\n${L}`, 'linuxcnc'), 1.2],
      ['인치의 P', t(`G20 G64 P0.01\nG21\n${L}`, 'linuxcnc'), square(wide(0.254))],
      ['Haas E', t(`G21 G187 P1 E0.2\n${L}`, 'haas'), square(wide(0.2))],
      ['Haas G187만이면 되돌림', t(`G21 G187 E0.2\nG187\n${L}`, 'haas'), square(wide(0.05))],
      ['G61 뒤의 G64는 그 앞의 폭', t(`G21 G187 E0.2\nG61\nG64\n${L}`, 'haas'), square(wide(0.2))],
      ['G641 ADIS는 접하는 점까지', t(`G71 G641 ADIS=1\n${L}`, 'siemens', 'a.mpf'), square(1)],
      ['ADIS가 없으면 G64와 같음', t(`G71 G641\n${L}`, 'siemens', 'a.mpf'), square(wide(0.05))],
      ['G642는 넣은 폭', t(`G71 G641 ADIS=1\nG642\n${L}`, 'siemens', 'a.mpf'), square(wide(0.05))],
      ['사이클 32', klartext('CYCL DEF 32.0 TOLERANZ\nCYCL DEF 32.1 T0.2\nCYCL DEF 32.2 HSC-MODE:1 TA0.5\nL X+50 F6000\nL Y+50', M).stats.time, square(wide(0.2))],
      ['값을 지운 사이클 32', klartext('CYCL DEF 32.1 T0.2\nCYCL DEF 32.0 TOLERANZ\nCYCL DEF 32.1\nL X+50 F6000\nL Y+50', M).stats.time, square(wide(0.05))],
    ];
    expect(rows.filter(([, got, want]) => !near(got, want))).toEqual([]);
  });

  it('폭은 적은 블록의 끝부터 듣고, 폭마다의 시간을 더하면 전체다. 이어 읽어도 같고 줄은 이은 글의 것이다', () => {
    const text = `%\nO1 (HAAS)\nG21 G90 G17\nG187 E0.2\n${L}\nG187 E0.01\nX0\nY0\nG61\nX50\nG64\nY50\nG187 E0.2\nX0\nM30\n%`;
    const p = read(text, M);
    const sum = (x: NcProgram): number => x.pace!.widths.reduce((s, w) => s + w.time, 0);
    expect(p.dialect).toBe('haas');
    expect([p.pace!.widths.map((w) => [w.dev, w.line]), near(sum(p), p.stats.time)]).toEqual([[[0.2, 3], [0.01, 6], [-2, 9]], true]);
    const file = (name: string, s: string) => [{ name, bytes: new TextEncoder().encode(s) }];
    const two = read(chainNcFiles([file('a.nc', text), file('b.nc', text.replace('E0.01', 'E0.3'))]), M);
    expect([two.pace!.widths.map((w) => sourceLine(two.source, w.line)), near(sum(two), two.stats.time)]).toEqual([['G187 E0.2', 'G187 E0.01', 'G61', 'G187 E0.3'], true]);
  });

  it('뜻을 읽지 못한 폭이나 정밀도는 쓰지 않고 줄을 센다(고리에서 되풀이해도 한 줄)', () => {
    const lines = (body: string, dialect: string, name?: string): number[] => read(body, M, { dialect }, name).pace!.unread;
    expect([
      lines(`G21 G90\nG05.1 Q1 R5\n${L}\nG05.1 Q0\nG08 P1\nG61.1\nX0`, 'fanuc'),
      lines(`G21 G90\n#1=0\nWHILE [#1 LT 3] DO1\nG187 P3\nX#1\n#1=#1+1\nEND1`, 'haas'),
      lines(`G71 G90\nCTOL=0.02\nCYCLE832(0.05,1)\n${L}`, 'siemens', 'a.mpf'),
      lines(`G21 G90\nG64 P0.1\nG5.1 X10 Y10 I5 J5\n${L}`, 'linuxcnc'),
    ]).toEqual([[1, 5, 6], [3], [1, 2], []]);
    // Fanuc 계열의 G61.1은 블록마다 멈추라는 것이 아니다
    expect(near(t('G21 G61.1 G1 X50 F6000\nX100', 'fanuc'), 1.1)).toBe(true);
  });

  it('Fanuc의 급속은 블록 끝에서 서고, 회전축만 도는 동안 직선 축은 서 있다. 돌려 세운 면에서도 축마다의 가속도로 간다', () => {
    const rapid = (dialect: string): number => t('G21 G0 X50\nX100', dialect);
    // 급속 10,000 mm/분: 곧게 이어지면 0.6 + 1/6초, 서면 1/6초가 더 든다
    expect([near(rapid('linuxcnc'), 0.6 + 1 / 6), near(rapid('fanuc'), 0.6 + 1 / 3)]).toEqual([true, true]);
    for (const rotary of [false, true]) {
      const p = read('G21 G90\nG1 X50 F6000\nG0 B90\nG1 X100', M, { rotary, dialect: 'linuxcnc' });
      expect([rotary, near(p.stats.time, 1.2 + 1.5), agree(p)]).toEqual([rotary, true, true]);
    }
    const uneven: NcMachineOptions = { ...M, accelMm: [1000, 1000, 100] };
    expect(near(read('G21 G90\nG0 B90\nG1 X100 F6000', uneven, { dialect: 'fanuc' }).stats.time, 1.5 + 1.1)).toBe(true);
  });
});
