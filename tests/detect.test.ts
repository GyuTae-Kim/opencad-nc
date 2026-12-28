import { describe, expect, it } from 'vitest';
import { detectGcodeDialect, detectLathe, looksSiemens, parseGcode, stripParenComments } from '../src/gcode';
import { parseNcFile } from '../src/index';
import { moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const ends = (p: NcProgram): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(moveEnd(p.moves, i).map(r3));
  return out;
};
const program = (name: string, text: string): NcProgram => {
  const r = parseNcFile(name, text);
  if ('part' in r) throw new Error('panel');
  return r.program;
};
const unreadable = (p: NcProgram): string[] => p.warnings.filter((w) => w.includes('읽을 수 없는'));

describe('방언 판별: 낱말에 붙은 주석·겹친 주석은 Siemens 표지가 아니다', () => {
  it('stripParenComments: N1(…)·T1M6(…)·G0X0(…)·((…))는 떼고 CYCLE81(…)·=AC(…)·식 괄호는 남긴다', () => {
    expect(stripParenComments('N1(FACE MILL D80 CR=0.8)\nG0')).toBe('N1 \nG0');
    expect(stripParenComments('T1M6(T1 CR=0.5)')).toBe('T1M6 ');
    expect(stripParenComments('G0X0Y0(START CR=0)')).toBe('G0X0Y0 ');
    expect(stripParenComments('(T1 D=10. CR=0. - DRILL (SPOT))\nG0')).toBe(' \nG0');
    expect(stripParenComments('IF[#1GT5]GOTO10(LOOP CR=1)')).toBe('IF[#1GT5]GOTO10 ');
    expect(stripParenComments('/(SKIP CR=1)')).toBe('/ ');
    expect(stripParenComments('(OPEN CR=1\nG0 X1')).toBe(' \nG0 X1');
    expect(stripParenComments('MCALL CYCLE81(10,0,2,-5,)')).toBe('MCALL CYCLE81(10,0,2,-5,)');
    expect(stripParenComments('G1 X=AC(10) Y=IC(5)')).toBe('G1 X=AC(10) Y=IC(5)');
    expect(stripParenComments('R3=R1*(R2+1) X=(R1+2) Z=SIN(30)')).toBe('R3=R1*(R2+1) X=(R1+2) Z=SIN(30)');
  });

  it('Fanuc 프로그램(O 번호·주석 속 CR=·GOTOF)은 Fanuc으로 읽고, G99 사이클은 R 점으로 물러난다', () => {
    const text = `%
O0002(PLATE)
N1(FACE MILL D80 CR=0.8 GOTOF)
G0G17G40G49G80G90
G91G28Z0
T1M6
G90G54G0X-50.Y0S1200M3
G43H1Z50.M8
G1Z0F300
X150.F800
G0Z50.
N2(CENTER DRILL)
T2M6(SPOT D10 CR=0)
G90G54G0X10.Y10.S2000M3
G43H2Z50.M8
G99G81X10.Y10.Z-3.R3.F100
X90.
G98X10.Y40.
G80
M30
%`;
    expect(detectGcodeDialect(text)).toBe('fanuc');
    const p = program('plate.nc', text);
    expect(p.dialect).toBe('fanuc');
    expect(p.notices ?? []).toEqual([]);
    expect(unreadable(p)).toEqual([]);
    // G99: 구멍 사이는 R3 높이, G98은 처음 높이(Z50)로
    const e = ends(p);
    const drill = e.findIndex((v) => v[2] === -3);
    expect(e[drill + 1]).toEqual([10, 10, 3]);
    expect(e.slice(-1)).toEqual([[10, 40, 50]]);
    expect(p.tools.map((t) => t.number)).toEqual([1, 2]);
  });

  it('T1M6(… CR=0.5) — 공구 번호는 T1', () => {
    const p = program('t.nc', `%\nO1100\nG21 G90 G17 G54\nT1M6(T1 EM D=10 CR=0.5)\nS1000M3\nG0X0Y0(START CR=0)\nG43H1Z10.\nG1Z-1.F100\nX50.\nM30\n%`);
    expect(p.dialect).toBe('fanuc');
    expect(p.tools.map((t) => t.number)).toEqual([1]);
  });

  it('겹친 주석 "(… (SPOT))"이 있는 드릴 프로그램: G91 G99 G81 … K3은 구멍 세 개', () => {
    const text = `%
O1000 (DRILL TEST)
(T1 D=10. CR=0. - ZMIN=-20. - DRILL (SPOT))
G21 G17 G40 G49 G80 G90
T1 M6
S1500 M3
G54 G0 X10. Y10.
G43 H1 Z50. M8
G99 G81 X10. Y10. Z-20. R2. F150.
G80
G0 Z50.
G0 X0 Y0
G91 G99 G81 X10. Y0 Z-15. R-48. K3 F100.
G90 G80
G0 Z50.
M30
%`;
    const p = program('drill.nc', text);
    expect(p.dialect).toBe('fanuc');
    expect(unreadable(p)).toEqual([]);
    expect(p.holes.count).toBe(4);
    const tops: number[][] = [];
    for (let h = 0; h < p.holes.count; h++) tops.push([0, 1, 2].map((k) => r3(p.holes.top[h * 3 + k]!)));
    expect(tops).toEqual([
      [10, 10, 2],
      [10, 0, 2],
      [20, 0, 2],
      [30, 0, 2],
    ]);
  });

  it('겹친 주석이 있는 매크로(#·[식]·WHILE)와 M98 프로그램도 Fanuc으로 끝까지 읽는다', () => {
    const macro = `%
O5000
(T6 D=6. CR=0. (BALL))
G21 G90 G17 G54
T6 M6
S2000 M3
G0 X0 Y0 Z10.
#100=0
WHILE [#100 LT 3] DO1
G0 X[#100*10] Y0
G1 Z-2. F100.
G0 Z2.
#100=#100+1
END1
M30
%`;
    const p = program('macro.nc', macro);
    expect(p.dialect).toBe('fanuc');
    expect(unreadable(p)).toEqual([]);
    // 첫 G0 X0(제자리)은 이동이 아니다: 구멍 세 곳 × (내려가기·올라오기) + 옆으로 두 번
    expect(p.moves.count).toBe(8);
    expect(ends(p).slice(-2)).toEqual([
      [20, 0, -2],
      [20, 0, 2],
    ]);
    const subs = `%
O4000
(T5 D=8. CR=0.5 (BULL))
G21 G90 G17 G54
T5 M6
S2000 M3
G0 X0 Y0 Z10.
M98 P4100 L2
M30
O4100 (SUB)
G91 G1 Z-11. F100.
X10.
G0 Z11.
G90
M99
%`;
    const q = program('subs.nc', subs);
    expect(q.dialect).toBe('fanuc');
    expect(q.warnings.filter((w) => w.includes('M98'))).toEqual([]);
    expect(ends(q).slice(-1)).toEqual([[20, 0, 10]]);
  });

  it('LinuxCNC o-코드 프로그램은 G0 X0(CR=1) 하나로 Siemens가 되지 않는다', () => {
    const text = `o100 sub\nG1 X1 F100\no100 endsub\nG21 G90\nG0 X0(CR=1)\no100 call\nM2`;
    expect(detectGcodeDialect(text)).toBe('linuxcnc');
  });

  it('Siemens 표지 하나는 Fanuc 표지(O 번호·# 변수·M98/G65 P)가 있으면 이기지 못하고, 둘이면 Siemens', () => {
    expect(detectGcodeDialect('%\nO1000\nG0 X0 Y0\nN10 G1 X10 CR=5\nM30')).toBe('fanuc');
    expect(detectGcodeDialect('#1=5\nG1 X10 CR=5')).not.toBe('siemens');
    expect(detectGcodeDialect('G0 X0\nM98 P100\nG1 X10 CR=5')).not.toBe('siemens');
    // Fanuc 표지가 없으면 하나로도 Siemens(예전과 같음)
    expect(detectGcodeDialect('N10 G1 X10 CR=5')).toBe('siemens');
    expect(detectGcodeDialect('N10 G0 X0\nN20 R1=5\nN30 G1 X=R1')).toBe('siemens');
    // 표지 둘(T="…"·MCALL CYCLE81)이면 O 번호가 있어도 Siemens
    expect(detectGcodeDialect('O1\nT="DRILL" D1\nMCALL CYCLE81(10,0,2,-5,)\nX10 Y10\nMCALL')).toBe('siemens');
    expect(looksSiemens('G0 X0 (CR=1)')).toBe(false);
    expect(looksSiemens('G1 X=AC(10)')).toBe(true);
  });
});

describe('LinuxCNC 선반 사이클만 있는 글(566차)', () => {
  const both = (t: string): [string, boolean] => [detectGcodeDialect(t), detectLathe(t)];

  it('G76 P Z I J K와 o-코드 윤곽을 부르는 G71 Q는 LinuxCNC 선반 — 전에는 ISO 밀링이라 「고정 사이클에 깊이(Z)가 없음」·그림 없음', () => {
    const g76 = 'G18 G21 G8\nT1 M6\nS500 M3\nG0 X15 Z4\nG76 P2 Z-20 I-2 J0.5 K1.2 R1\nM2';
    expect(both(g76)).toEqual(['linuxcnc', true]);
    expect(both('G20\nS500 M3\nG0 X1.5 Z.4\nG76P.05Z-1I-.075J.008K.045Q29.5L2E.045\nM2')).toEqual(['linuxcnc', true]);
    expect(both('G18 G21 G7\no100 sub\nG0 X10\nG1 Z-10\nX20\no100 endsub\nG0 X42 Z2\nG71 Q100 D0.2 I2 R0.5\nG70 Q100\nM2')).toEqual(['linuxcnc', true]);
    const r = parseNcFile('t.nc', g76, { gcode: { lathe: 'auto' } });
    if ('part' in r) throw new Error('panel');
    const p = r.program;
    expect([p.lathe, p.moves.count, p.warnings]).toEqual([true, 11, []]);
  });

  it('밀링 G76(정밀 보링)과 Fanuc·Haas 선반 G76은 전과 같다', () => {
    const mill = (g: string): [string, boolean] => both(`G21 G17 G90\nT1 M6\nG0 X0 Y0 Z10\n${g}\nG80\nM30`);
    for (const g of ['G76 X0 Y0 Z-10 R2 Q0.1 P500 F100', 'G98 G76 Z-10. R2. I0.1 J0.1 P500 K1 F100.', 'G76 X5 Y5 Z-10 R2 I0.1 J0 K0 P500']) expect([g, mill(g)]).toEqual([g, ['iso', false]]);
    expect(both('O1\nG21 G99\nT0101\nG97 S500 M3\nG0 X24. Z4.\nG76 P010060 Q100 R0.05\nG76 X17.4 Z-20. P1300 Q400 F2.\nM30')).toEqual(['fanuc', true]);
    expect(both('(HAAS)\nT0101\nG97 S500 M3\nG76 X.913 Z-1. I0. K.0422 D.012 F.0833\nM30')).toEqual(['haas', true]);
    // o-코드 부프로그램이 있어도 Q 없는 볼트 구멍·P Q 황삭은 이 꼴이 아니다
    expect(both('o100 sub\nG1 X1 Y1 F100\no100 endsub\nG17 G90\nG0 X0 Y0\no100 call\nM2')).toEqual(['linuxcnc', false]);
  });
});

describe('짧은 Fanuc 선반 글(567차)', () => {
  const T = 'O1\nG21\nT0101\nS500 M3\nG0 X24. Z4.\n';
  const N = 'G21\nT1\nS500 M3\nG0 X24. Z4.\n';

  it('G96~G99·G18·U·W 없이 선반 사이클이나 T0101만 있는 글도 선반 — 전에는 모두 밀링이라 X 지름이 두 배이고 나사가 보링 구멍', () => {
    for (const t of [
      `${T}G76 X16. Z-20. K2. D0.5 F2.\nM30`,
      `${N}G76 X16. Z-20. K2. D0.5 F2.\nM30`,
      `${N}G76 P021060 Q100 R0.05\nG76 X17.4 Z-20. P1300 Q400 F2.\nM30`,
      `${N}G92 X19. Z-20. F2.\nX18.4\nM30`,
      `${N}G90 X22. Z-20. F0.2\nX20.\nM30`,
      `${N}G94 X0 Z-1. F0.2\nZ-2.\nM30`,
      `${N}G32 Z-20. F2.\nM30`,
      `${N}G75 R0.5\nG75 X16. Z-9. P3000 Q3000 F0.1\nM30`,
      `${N}G75 X16. I3. F0.1\nM30`,
      `${N}G74 R1.\nG74 Z-20. Q8000 F0.1\nM30`,
      `${N}G74 Z-20. K8. F0.1\nM30`,
      `${T}G1 Z-30. F0.2\nG0 X50. T0100\nM30`,
      `G21\nG50 S2000\nT0202\nM3 S500\nG1 X20. Z-30. F0.2\nM30`,
      'O1\nG21\nT0101\nG0X24.Z4.\nG76X16.Z-20.K2.D0.5F2.\nM30',
    ])
      expect([t, detectLathe(t)]).toEqual([t, true]);
  });

  it('밀링은 그대로 밀링: M6·G43·Y 낱말·G17, 밀링 G73·G74·G76, 좌표 설정 G92, 분당 이송을 이어 쓴 G90·G94, Sinumerik G75', () => {
    for (const t of [
      'O1\nG21 G90 G54\nT0101 M06\nS500 M3\nG0 X24. Z4.\nG1 Z-1. F100\nX50.\nM30',
      'O1\nG21\nT0101\nG43 H1 Z5.\nS500 M3\nG1 Z-1. F100\nX50.\nM30',
      'O1\nG21\nT0101\nS500 M3\nG0 X24. Y3. Z4.\nG1 Z-1. F100\nX50.\nM30',
      'O1\nG21 G17\nT0101\nS500 M3\nG0 X24. Z4.\nG1 Z-1. F100\nX50.\nM30',
      'O1\nG21 G90\nT0101\nS1000 M3\nG0 X0 Z5\nG98 G81 X10 Z-5 R2 F100\nG80\nM30',
      `${N}G76 X30. Z-20. R2. Q0.1 K1 F50.\nX50.\nG80\nM30`,
      `${N}G98 G76 Z-10. R2. I0.1 J0.1 P500 K1 F100.\nM30`,
      `${N}G73 X30. Z-20. R2. Q3. K2 F50.\nM30`,
      `${N}G74 X30. Z-20. R2. P500 K2 F500.\nM30`,
      `${N}G92 X0 Z0 F20\nG1 X10. Z-1.\nM30`,
      `${N}G92 X5. Z10.\nG1 X10. Z-1. F100\nM30`,
      `${N}G90 X10. Z5. F100\nG1 Z-1.\nM30`,
      `${N}G90 G1 X10. Z-1. F0.5\nM30`,
      `${N}G94 X10. Z5. F100\nG1 Z-1.\nM30`,
      `${N}G50\nS2000 M3\nG1 X10. Z-1. F100\nM30`,
      'O1\nT1234\nS500 M3\nG0 X24. Z5.\nG1 Z-1. F100\nM30',
      '%_N_A_MPF\nG71 G95\nT1 D1\nS1000 M3\nG90 X10 Z5 F0.2\nG75 X1=0 Z1=0\nM30',
    ])
      expect([t, detectLathe(t)]).toEqual([t, false]);
  });
});

describe('644차: 소수점 없는 휴지는 Mach3에서 초, Mach4에서 1/1000초다', () => {
  /** [휴지의 초, 물음(true) · 알고 읽음(false) · 표지 없음(null)] */
  const dwell = (head: string, line: string, o: { machMilli?: boolean; dialect?: 'mach3' } = {}): [number, boolean | null] => {
    const read = (t: string) => parseGcode(`${head}\nG21 G90\nG0 X0 Y0 Z5\n${t}\nG1 X10 F100\nM30\n`, o);
    const [p, none] = [read(line), read(line.replace(/P[\d.]+/, 'P0'))];
    const n = p.notices?.find((x) => x.kind === 'mach-dwell');
    return [Math.round((p.stats.time - none.stats.time) * 1e4) / 1e4, n ? !n.asked : null];
  };
  it('머리에 하나만 적혔으면 그대로 읽고, 둘 다거나 없으면 초로 읽고 묻는다. 고른 뜻이 먼저다', () => {
    const BOTH = '(Post Processor: mach3_mach4_post)';
    expect([
      dwell('(Mach4Mill)', 'G4 P2000'), dwell('(Mach4)', 'G82 X5 Z-1 R1 P500 F100'), dwell('(Mach4)', 'G4 P2.'),
      dwell('( for Mach2/3 from Vectric )', 'G4 P2'), dwell(BOTH, 'G4 P2'), dwell('(Mach3/4)', 'G4 P2'), dwell('(PART)', 'G4 P2', { dialect: 'mach3' }),
      dwell(BOTH, 'G4 P2', { machMilli: true }), dwell(BOTH, 'G4 P2', { machMilli: false }), dwell('(grbl_post)', 'G4 P2'), dwell('(PART)', 'G4 P2'),
    ]).toEqual([[2, false], [0.5, false], [2, null], [2, false], [2, true], [2, true], [2, true], [0.002, false], [2, false], [2, null], [0.002, null]]);
  });
});

describe('643차: CAM 파일의 컨트롤러', () => {
  const at = (head: string): string => detectGcodeDialect(`${head}\nG21 G90\nT1 M6\nG4 P2\nG1 X1. F100\nM30\n`, 'part.nc');
  it('머리에 적은 이름이 밑줄이나 빗금으로 이어져도 알아본다', () => {
    expect(['( for Mach2/3 from Vectric )', '(Post Processor: mach3_mach4_post)', '(Post Processor: grbl_post)', '(Post Processor: linuxcnc_post)', '(Post Processor: fanuc_post)', '(Postprocessor Excellon Drilling: GRBL_11)'].map(at)).toEqual(['mach3', 'mach3', 'grbl', 'linuxcnc', 'fanuc', 'grbl']);
    // 전에 맞게 읽던 것: 이름처럼 보이는 다른 글
    expect(['(MACHINE 3)', '(MACH34 PART)', '(for grblHAL)', '(FANUC31)', '(made for Mach3.)'].map(at)).toEqual(['iso', 'iso', 'iso', 'iso', 'mach3']);
  });
  it('G64에 거리(P)를 적은 글은 LinuxCNC다. 주석과 P 없는 G64, O 번호가 있는 글은 전과 같다', () => {
    expect(['G17 G91.1\nG64 P0.01', 'N10G90G64P0.02Q0.01', '(USE G64 P0.01)', 'G64', 'O1234\nG64\nG4 P100', '(HAAS)\nG64'].map(at)).toEqual(['linuxcnc', 'linuxcnc', 'iso', 'iso', 'fanuc', 'haas']);
    // G4 P2: LinuxCNC에서 2초, 전에는 0.002초
    const sec = (head: string): number => program('a.nc', `${head}\nG21 G90\nG0 X0 Y0 Z0\nG4 P2\nM30\n`).stats.time;
    expect(sec('G64 P0.01') - sec('G64')).toBeCloseTo(1.998, 6);
  });
  it('이름이 없고 G91.1만 있으면 그대로 읽고 묻는다. 다르게 읽는 것이 없으면 묻지 않는다', () => {
    const kinds = (t: string, dialect?: 'linuxcnc'): (string | undefined)[] => ((r) => ('program' in r ? (r.program.notices ?? []).map((n) => `${n.kind} ${n.hints}`) : []))(parseNcFile('a.nc', t, dialect ? { gcode: { dialect } } : {}));
    const CAM = 'G90 G94 G17 G91.1\nG21\nG0 X0 Y0 Z5.\nG4 P2\nG1 Z-1. F100\nM30\n';
    expect([program('a.nc', CAM).dialect, kinds(CAM), kinds(CAM, 'linuxcnc'), kinds(CAM.replace('G4 P2', 'G4 P2.')), kinds(CAM.replace('G91.1', ''))]).toEqual(['iso', ['dialect-maybe G91.1'], [], [], []]);
  });
});
