import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { ncCompPath } from '../src/index';
import { MOVE_ARC, moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const ends = (p: NcProgram): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(moveEnd(p.moves, i).map(r3));
  return out;
};
const run = (text: string, opts = {}): NcProgram => parseGcode(text, { initialPosition: [0, 0, 0], ...opts });

describe('좌표 회전 G68/G69', () => {
  it('원점·중심 둘레 회전, G69로 끄기, 경고 없음', () => {
    const p = run(`G21 G17 G90
G68 X0 Y0 R90
G1 X10 Y0 F100
G69
G1 X10 Y0
G68 X10 Y0 R90
G1 X20 Y0
G69`);
    expect(ends(p)).toEqual([
      [0, 10, 0],
      [10, 0, 0],
      [10, 10, 0],
    ]);
    expect(p.warnings).toEqual([]);
  });

  it('회전 중 증분·생략 축은 프로그램 좌표에서, G91 G68 R은 앞 각에 더하고 중심을 빼면 지금 위치', () => {
    const p = run(`G21 G17 G90
G68 X0 Y0 R90
G1 X10 Y0 F100
G91 G1 X5
G90 G1 Y3
G91 G68 R90
G90 G1 X10 Y0`);
    expect(ends(p)).toEqual([
      [0, 10, 0],
      [0, 15, 0],
      [-3, 15, 0],
      // (10, 0)을 지금 위치(프로그램 15, 3) 둘레로 180도
      [20, 6, 0],
    ]);
  });

  it('원호도 같이 돈다(중심·방향 유지)', () => {
    const p = run(`G21 G17 G90
G68 X0 Y0 R90
G1 X10 Y0 F100
G3 X0 Y10 I-10 J0`);
    expect(ends(p)[1]).toEqual([-10, 0, 0]);
    expect(p.moves.kind[1]).toBe(MOVE_ARC);
    const ai = p.moves.arc[1]!;
    expect([r3(p.arcs.center[ai * 3]!), r3(p.arcs.center[ai * 3 + 1]!)]).toEqual([0, 0]);
    expect(r3(p.arcs.sweep[ai]!)).toBe(r3(Math.PI / 2));
  });

  it('고정 사이클 구멍 자리도 돈다, #5001은 프로그램 좌표', () => {
    const p = run(`G21 G17 G90
G0 Z10
G68 X0 Y0 R90
G81 X10 Y0 Z-5 R1 F100
G80
G0 X7 Y2
#100 = #5001
#101 = #5002
G69
G0 X#100 Y#101`);
    expect(p.holes.count).toBe(1);
    expect([r3(p.holes.top[0]!), r3(p.holes.top[1]!), r3(p.holes.top[2]!)]).toEqual([0, 10, 1]);
    expect(r3(p.holes.bottom[2]!)).toBe(-5);
    expect(ends(p)[ends(p).length - 1]).toEqual([7, 2, 10]);
  });

  it('Mach3 G68 A·B 중심, LinuxCNC G10 L2 R 좌표계 회전, 다른 평면 원호는 직선 조각', () => {
    const m = run(`G21 G17
G68 A10 B0 R90
G1 X20 Y0 F100`, { dialect: 'mach3' });
    expect(ends(m)).toEqual([[10, 10, 0]]);
    expect(m.warnings).toEqual([]);
    const l = run(`G21 G17
G10 L2 P1 X0 Y0 Z0 R90
G54
G1 X10 Y0 F100`, { dialect: 'linuxcnc' });
    expect(ends(l)).toEqual([[0, 10, 0]]);
    const t = run(`G21 G17
G68 X0 Y0 R90
G18
G1 X10 Y0 Z0 F100
G2 X10 Z-10 I0 K-5`);
    expect(t.warnings.some((w) => w.includes('직선 조각'))).toBe(true);
    expect(t.moves.count).toBeGreaterThan(5);
  });
});

describe('배율 G51/G50, 거울 G51.1/G50.1', () => {
  it('Fanuc G51: 중심·P(소수점 없으면 0.001 단위)·I·J·K 축별(음수 = 거울)', () => {
    const p = run(`G21 G17 G90
G51 X0 Y0 P2000
G1 X10 Y5 F100
G50
G1 X10 Y5
G51 X10 Y0 P0.5
G1 X20 Y0
G50
G51 X0 Y0 I2000 J-1000
G1 X10 Y5
G50`);
    expect(ends(p)).toEqual([
      [20, 10, 0],
      [10, 5, 0],
      [15, 0, 0],
      [20, -5, 0],
    ]);
  });

  it('Mach3 G51 X·Y·Z는 축별 배율', () => {
    const p = run(`G21
G51 X2 Y3 Z1
G1 X10 Y10 F100`, { dialect: 'mach3' });
    expect(ends(p)).toEqual([[20, 30, 0]]);
  });

  it('G51.1 거울: 축선에 대해 뒤집고 원호 방향도 바뀐다, G50.1 X로 그 축만 끔', () => {
    const p = run(`G21 G17 G90
G51.1 X5
G1 X10 Y5 F100
G2 X15 Y0 I5 J0
G50.1 X0
G1 X10 Y5`);
    expect(ends(p)).toEqual([
      [0, 5, 0],
      [-5, 0, 0],
      [10, 5, 0],
    ]);
    const ai = p.moves.arc[1]!;
    // 시계(G2)가 거울에서 반시계로
    expect(p.arcs.sweep[ai]!).toBeGreaterThan(0);
    expect(r3(p.arcs.center[ai * 3]!)).toBe(-5);
  });

  it('축마다 다른 배율의 원호는 경고', () => {
    const p = run(`G21 G17
G51 X0 Y0 I2. J1.
G1 X10 Y0 F100
G3 X0 Y10 I-10 J0`);
    expect(p.warnings.some((w) => w.includes('축마다 다른 배율'))).toBe(true);
    expect(ends(p)[1]).toEqual([0, 10, 0]);
  });
});

describe('570차 LinuxCNC 좌표계 — 설명서 글과 손셈', () => {
  /** 머리의 첫 급속(움직임 없음) 뒤 끝점들의 X·Y */
  const L = (b: string): NcProgram => run(`G21 G90 G17 G94\nG0 X0 Y0\n${b}\nM2`, { dialect: 'linuxcnc' });
  const xy = (b: string): number[][] => ends(L(b)).map((e) => e.slice(0, 2));

  it('G92.2는 끄기만, G92.3은 적어 둔 값을 다시 건다. G92.1은 값도 지운다 — 전에는 G92.3 뒤가 G92 앞 원점', () => {
    const b = 'G1 X5 F100\nG92 X0\nG1 X10\n';
    expect(xy(`${b}G92.2\nG1 X10\nG92.3\nG1 X10`)).toEqual([[5, 0], [15, 0], [10, 0], [15, 0]]);
    expect(xy(`${b}G92.1\nG92.3\nG1 X10`)).toEqual([[5, 0], [15, 0], [10, 0]]);
  });

  it('변수 5210(켜짐)·5211~5213(값)을 읽고, 5211에 넣은 값은 G92.3이 건다 — 전에는 늘 0', () => {
    expect(xy('G1 X5 F100\nG92 X0\nG1 X#5211\nG92.2\nG1 X[#5211*2]\nG1 X[#5210+1]')).toEqual([[5, 0], [10, 0], [1, 0]]);
    expect(xy('#5211=7\n#5212=3\nG92.3\nG1 X0 Y0 F100')).toEqual([[7, 3]]);
  });

  it('G52는 G92와 같은 칸이라 덮어쓴다 — 전에는 더했다. Fanuc은 전처럼 따로', () => {
    const b = 'G1 X5 F100\nG92 X0\nG52 X10\nG1 X0';
    expect(xy(b)).toEqual([[5, 0], [10, 0]]);
    expect(ends(run(`%\nO1\nG21 G90\n${b}\nM30\n%`)).map((e) => e[0])).toEqual([5, 15]);
  });

  it('G10 L2는 G91에서도 절대 값 — 전에는 앞 값에 더해 X150. Fanuc은 전처럼 증분', () => {
    const b = 'G10 L2 P1 X0 Y0 Z0\nG10 L2 P2 X100. Y0 Z0\nG54 G0 X0 Y0\nG91\nG10 L2 P2 X50.\nG90\nG55\nG1 X0 Y0 F100';
    expect(xy(b)).toEqual([[50, 0]]);
    expect(ends(run(`%\nO1\nG21 G90\n${b}\nM30\n%`)).map((e) => e[0])).toEqual([150]);
  });

  it('G10 L2 R로 돌린 좌표계에서 G52·G92는 돌린 축을 따른다 — 전에는 돌리지 않은 축', () => {
    const r = 'G10 L2 P1 X0 Y0 Z0 R90\n';
    expect(xy(`${r}G52 X10\nG1 X0 Y0 F100\nG52 X0\nG1 X5 Y0`)).toEqual([[0, 10], [0, 5]]);
    expect(xy(`${r}G1 X10 Y0 F100\nG92 X5 Y0\nG1 X10\nG92.1\nG1 X20`)).toEqual([[0, 10], [0, 15], [0, 20]]);
    expect(xy(`${r}G1 X10 Y0 F100\nG92 X0 Y0\nG1 X10 Y0`)).toEqual([[0, 10], [0, 20]]);
  });

  it('이어진 **는 왼쪽부터: 2**3**2 = 64 — 전에는 512', () => {
    expect(xy('G1 X[2 ** 3 ** 2] F100')).toEqual([[64, 0]]);
  });

  it('겹친 틀에서 맞던 것은 그대로: 거울 + 회전의 보정 쪽은 손으로 뒤집은 글과 같다', () => {
    const F = (b: string): number[] => Array.from(ncCompPath(run(`%\nO1\nG21 G90 G17\nT1 M6 (D10 END MILL)\nG0 X0 Y0\n${b}\nM30\n%`))!.points, r3);
    const a = F('G51.1 X0\nG68 X0 Y0 R90.\nG41 D1 G1 X10. Y0 F100\nX10. Y30.\nX30. Y30.\nG40 X40. Y40.');
    expect(a.length).toBeGreaterThan(12);
    expect(a).toEqual(F('G42 D1 G1 X0 Y-10. F100\nX-30. Y-10.\nX-30. Y-30.\nG40 X-40. Y-40.'));
  });
});

describe('571차 GRBL·Mach3·Haas에서 뜻이 다른 코드 — 설명서 글과 손셈', () => {
  const D = (dialect: 'grbl' | 'mach3' | 'haas' | 'fanuc' | 'linuxcnc', b: string): number[][] =>
    ends(run(`${dialect === 'fanuc' || dialect === 'haas' ? '%\nO1\n' : ''}G21 G90 G17 G94\nG0 X0 Y0\nF100\n${b}\nM30`, { dialect }));
  const xy = (d: Parameters<typeof D>[0], b: string): number[][] => D(d, b).map((e) => e.slice(0, 2));

  it('G43.1 Z는 GRBL·LinuxCNC에서 공구 길이 값이고 이동이 아니다(전에는 Z-5까지 급속). Fanuc G43.1은 전처럼 이동과 함께', () => {
    for (const d of ['grbl', 'linuxcnc'] as const) expect(D(d, 'G43.1 Z-5\nG1 X10')).toEqual([[10, 0, 0]]);
    expect(D('fanuc', 'G43.1 H1 Z-5.\nG1 X10.')).toEqual([[0, 0, -5], [10, 0, -5]]);
  });

  it('GRBL 조그 $J=는 G1처럼 움직이고 G91·G20·F는 그 줄에만(전에는 말없이 빠져 뒤 이동이 다른 자리에서). F 없는 조그와 $H·$X는 전처럼 넘긴다', () => {
    const p = run('G21 G90 G17 G94\nG1 X10 F100\n$J=G91 X5 Y5 F500\nX20\n$J=G20 X1 F10\nG1 X0\n$J=X50\n$H\n$X', { dialect: 'grbl' });
    expect(ends(p).map((e) => e.slice(0, 2))).toEqual([[10, 0], [15, 5], [20, 5], [25.4, 5], [0, 5]]);
    expect(Array.from(p.moves.feed, r3)).toEqual([100, 500, 100, 254, 100]);
  });

  it('G10 L2는 GRBL·Mach3에서 G91이어도 절대 값(전에는 앞 값에 더해 X150). Haas는 전처럼 증분', () => {
    const b = 'G10 L2 P1 X0 Y0\nG10 L2 P2 X100. Y0\nG91\nG10 L2 P2 X50.\nG90\nG55 G1 X0 Y0';
    expect([xy('grbl', b), xy('mach3', b), xy('haas', b)]).toEqual([[[50, 0]], [[50, 0]], [[150, 0]]]);
  });

  it('Mach3 G16의 극 중심은 켤 때의 자리(전에는 작업 원점). Fanuc은 전처럼 작업 원점', () => {
    const b = 'G0 X10. Y10.\nG16\nG1 X10. Y45.\nX10. Y90.\nG15';
    expect(xy('mach3', b)).toEqual([[10, 10], [17.071, 17.071], [10, 20]]);
    expect(xy('fanuc', b)).toEqual([[10, 10], [7.071, 7.071], [0, 10]]);
  });

  it('Mach3 G68은 I가 있을 때만 앞 회전에 더한다(전에는 G91일 때). Fanuc은 전처럼 G91', () => {
    const b = (g: string): string => `G68 X0 Y0 R30.\n${g}\nG90 G1 X10. Y0`;
    expect(xy('mach3', b('G68 X0 Y0 I1 R30.'))).toEqual([[5, 8.66]]);
    expect(xy('mach3', b('G91 G68 X0 Y0 R30.'))).toEqual([[8.66, 5]]);
    expect(xy('fanuc', b('G91 G68 X0 Y0 R30.'))).toEqual([[5, 8.66]]);
  });

  it('주 프로그램의 M99 P…는 뒤쪽 N으로 뛰어 이어 그린다(전에는 거기서 끝). 앞쪽 N이거나 P가 없으면 전처럼 한 번만 그리고 알린다', () => {
    const p = (b: string): NcProgram => run(`%\nO1\nG21 G90\nG1 X5. F100\n${b}\nN70 G1 X0\nM30\n%`, { dialect: 'haas' });
    const j = p('M99 P70\nG1 X99.');
    expect([ends(j).map((e) => e[0]), j.warnings.filter((w) => w.includes('M99'))]).toEqual([[5, 0], []]);
    const back = run('%\nO1\nG21 G90\nN10 G1 X5. F100\nX0\nM99 P10\nG1 X99.\nM30\n%', { dialect: 'haas' });
    expect([ends(back).map((e) => e[0]), back.warnings.some((w) => w.includes('주 프로그램의 M99'))]).toEqual([[5, 0], true]);
    expect(p('M99').warnings.some((w) => w.includes('주 프로그램의 M99'))).toBe(true);
  });

  it('625차: G2 · G3을 켠 채 I · J만 적은 줄도 온 원이다. 사이클 · 직선 · G40의 I와 평면 밖의 K는 원이 아니고, 거울과 회전도 함께 받는다', () => {
    const says = (body: string, dialect = 'fanuc'): string => {
      const p = run(`G21 G90 G17\nG0 X0 Y0 Z0\n${body}\nM30\n`, { dialect });
      return Array.from({ length: p.moves.count }, (_, i) => (p.moves.arc[i]! < 0 ? '-' : `${Math.round((p.arcs.sweep[p.moves.arc[i]!]! * 180) / Math.PI)}@${r3(p.arcs.center[p.moves.arc[i]! * 3]!)}`)).join(' ');
    };
    const arc = 'G2 X10. Y0 I5. F100\n';
    expect(['fanuc', 'haas', 'iso', 'linuxcnc', 'mach3', 'grbl', 'siemens'].map((d) => says(`${arc}I5.`, d))).toEqual(Array(7).fill('-180@5 -360@15'));
    expect([says(`${arc}N7 I-5. J0 F50`), says(`${arc}G91\nI5.`), says(`${arc}G40 I5.`), says(`${arc}K5.`), says('G1 X10. F100\nI5.'), says('G2 I5. F100\nI3.'), says(`G51.1 X0\n${arc}I5.`)]).toEqual(['-180@5 -360@5', '-180@5 -360@15', '-180@5', '-180@5', '-', '-360@5 -360@3', '180@-5 360@-15']);
  });

  it('625차: 한 축만 거울인 채 좌표를 돌리면 도는 쪽이 반대일 수 있다고 알린다(두 축 거울 · 반 바퀴 · 하나를 끈 뒤에는 말하지 않는다)', () => {
    const lines = (body: string, dialect = 'fanuc'): number[] => (run(`G21 G90 G17\n${body}\nG1 X10. Y0 F100\nM30\n`, { dialect }).warningItems ?? []).filter((w) => w.text.includes('도는 방향이 반대일 수 있음')).flatMap((w) => w.lines.map((l) => l + 1));
    expect([lines('G51.1 X0\nG68 X0 Y0 R30.'), lines('G68 X0 Y0 R30.\nG51.1 Y0'), lines('G101 X0\nG68 X0 Y0 R30.', 'haas'), lines('G51.1 X0 Y0\nG68 X0 Y0 R30.\nG50.1 X0')]).toEqual([[3], [3], [3], [4]]);
    expect([lines('G51.1 X0 Y0\nG68 X0 Y0 R30.'), lines('G51.1 X0\nG68 X0 Y0 R180.'), lines('G51.1 X0\nG50.1 X0\nG68 X0 Y0 R30.'), lines('G68 X0 Y0 R30.'), lines('G51.1 Z0\nG68 X0 Y0 R30.')]).toEqual([[], [], [], [], []]);
    // 그리는 쪽은 적힌 대로다(전과 같음)
    expect(ends(run('G21 G90 G17\nG51.1 X0\nG68 X0 Y0 R90.\nG1 X10. Y0 F100\nM30\n'))).toEqual([[0, -10, 0]]);
  });
});
