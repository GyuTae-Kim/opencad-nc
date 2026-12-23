/**
 * 581차 기운 구간이 든 프로그램의 깎기 — 똑바로 선 이동만 깎고 나머지는 센다.
 * 답은 (1) 상자 위 홈의 손셈 부피·깊이, (2) 기운 구간을 뺀 프로그램을 같은 엔진으로 깎은 소재(앱이 깎은 것끼리)다.
 * 전에는 G68.2·CYCLE800·PLANE·TRAORI·M128·회전축 낱말이 글에 하나라도 있으면 통째로 깎지 않았다
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { comparePaths } from '../src/compare';
import { FLAG_OFF_WORK, FLAG_TOOL_TILT, MOVE_RAPID } from '../src/model';
import { SimEngine } from '../src/sim/engine';
import { faceMoves } from '../src/sim/face';
import { HeightGrid, MARK_RAPID, gridFor, type GridSpec } from '../src/sim/grid';
import { bodyHitRows, cutBox, cutSplit, defaultStock, rapidEventRows, simBlocker } from '../src/sim/setup';
import { prepareTool } from '../src/sim/tool';
import { dirAt, isUpright } from '../src/tooldir';

const view = (name: string, text: string, o: object = {}): NcPayload => parseForView(name, new TextEncoder().encode(text), o).nc!;

/** 똑바로 선 면을 고른 때의 표시와 깎지 않은 절삭(582차부터 면 기록으로) */
const upright = (nc: NcPayload): ReturnType<typeof faceMoves> => (nc.faces ? faceMoves(nc.moves, nc.faces, 0) : { flags: nc.moves.flags, skip: null });

/** 방언 하나: 프로그램 틀과 같은 뜻의 줄 */
interface Lang {
  name: string;
  wrap: (l: string[]) => string;
  file: string;
  /** 급속·직선(적은 축만) */
  g0: (x?: number, y?: number, z?: number) => string;
  g1: (x?: number, y?: number, z?: number) => string;
  tool: (n: number) => string[];
  /** 원점 (x, 0, 0)에서 X 둘레로 a도 기운 평면에 공구를 맞춤, 그 평면을 끄고 회전축을 0도로 */
  plane: (x: number, a: number) => string[];
  home: string[];
  /** 공구 끝점 제어 동안 A로 기울임, 0도로 돌아와 끔 */
  tcp: (a: number) => string[];
  tcpEnd: string[];
}
const iso = (w: string) => (x?: number, y?: number, z?: number): string => [w, ...[x, y, z].map((v, k) => (v === undefined ? '' : `${'XYZ'[k]}${v.toFixed(3)}`)).filter(Boolean), ...(w === 'G1' ? ['F500'] : [])].join(' ');
const conv = (end: string) => (x?: number, y?: number, z?: number): string => ['L', ...[x, y, z].map((v, k) => (v === undefined ? '' : `${'XYZ'[k]}${v < 0 ? '' : '+'}${v.toFixed(3)}`)).filter(Boolean), 'R0', end].join(' ');
const LANGS: Lang[] = [
  {
    name: 'fanuc', file: 'a.nc', wrap: (l) => ['%', 'O1', 'G21 G17 G90 G54', ...l, 'M30', '%'].join('\n'), g0: iso('G0'), g1: iso('G1'), tool: (n) => [`T${n} M6`, 'S5000 M3'],
    plane: (x, a) => [`G68.2 X${x}. Y0. Z0. I0. J${a}. K0.`, 'G53.1'], home: ['G69', 'G0 A0. B0. C0.'], tcp: (a) => ['G43.4 H1', `G0 A${a}. B0. C0.`], tcpEnd: ['G0 A0. B0. C0.', 'G49'],
  },
  {
    name: 'haas', file: 'a.nc', wrap: (l) => ['%', 'O01000 (HAAS VF-2)', 'G187 P3 E0.1', 'G21 G17 G90 G54', ...l, 'M30', '%'].join('\n'), g0: iso('G0'), g1: iso('G1'), tool: (n) => [`T${n} M6`, 'S5000 M3'],
    plane: (x, a) => [`G268 X${x}. Y0. Z0. I0. J${a}. K0. Q313`, 'G253'], home: ['G269', 'G0 A0. B0. C0.'], tcp: (a) => ['G234 H1', `G0 A${a}. B0. C0.`], tcpEnd: ['G0 A0. B0. C0.', 'G49'],
  },
  {
    name: 'siemens', file: 'a.mpf', wrap: (l) => ['G17 G90 G71', ...l, 'M30'].join('\n'), g0: iso('G0'), g1: iso('G1'), tool: (n) => [`T${n} D1 M6`, 'S5000 M3'],
    plane: (x, a) => [`CYCLE800(1,"TC",200000,57,${x},0,0,${a},0,0,0,0,0,1)`], home: ['CYCLE800(1,"TC",200000,57,0,0,0,0,0,0,0,0,0,1)', 'CYCLE800()'], tcp: (a) => ['TRAORI', `G0 A${a} B0 C0`], tcpEnd: ['G0 A0 B0 C0', 'TRAFOOF'],
  },
  {
    name: 'heidenhain', file: 'a.h', wrap: (l) => ['BEGIN PGM A MM', ...l, 'END PGM A MM'].map((t, i) => `${i} ${t}`).join('\n'), g0: conv('FMAX'), g1: conv('F500'), tool: (n) => [`TOOL CALL ${n} Z S5000`, 'M3'],
    plane: (x, a) => [`CYCL DEF 7.0 DATUM SHIFT`, `CYCL DEF 7.1 X+${x}`, `PLANE SPATIAL SPA${a < 0 ? '' : '+'}${a} SPB+0 SPC+0 TURN FMAX`], home: ['PLANE RESET TURN FMAX', 'CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+0'], tcp: (a) => ['L M128', `L A${a < 0 ? '' : '+'}${a} B+0 C+0 FMAX`], tcpEnd: ['L A+0 B+0 C+0 FMAX', 'L M129'],
  },
];
/** (x0, y) → (x1, y) 깊이 d의 홈. 안전 높이 50에서 들어가고 나온다 */
const slot = (g: Lang, x0: number, x1: number, y: number, d: number): string[] => [g.g0(x0, y, 50), g.g0(undefined, undefined, 2), g.g1(undefined, undefined, -d), g.g1(x1), g.g0(undefined, undefined, 50)];
/** 기운 구간: 평면이나 끝점 제어 안의 홈 */
const tilted = (g: Lang, kind: 'plane' | 'tcp', a: number, d: number): string[] =>
  kind === 'plane' ? [...g.plane(40, a), g.g0(0, 5, 60), g.g0(undefined, undefined, 2), g.g1(undefined, undefined, -d), g.g1(25), g.g0(undefined, undefined, 60), ...g.home, g.g0(0, 0, 50)] : [...g.tcp(a), g.g0(30, -10, 5), g.g1(undefined, undefined, -d), g.g1(60, 10), g.g0(undefined, undefined, 60), ...g.tcpEnd, g.g0(0, 0, 50)];

const BOX = { min: [-10, -30, -20], max: [90, 30, 0] };
const SPEC: GridSpec = gridFor(BOX, 200);
/** 깎기 화면(app/sim.ts)과 같은 표시로 끝까지 깎는다. T1 = D8, T2 = D4 */
function carve(nc: NcPayload, spec = SPEC, bodies = false): { grid: HeightGrid; engine: SimEngine } {
  const m = nc.moves;
  const { flags, skip } = upright(nc);
  const grid = new HeightGrid(spec);
  const engine = new SimEngine({ count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep, ...(skip ? { doubt: skip.move } : {}) }, grid, (n) =>
    prepareTool({ kind: 'flat', diameter: n === 2 ? 4 : 8, corner: 0, angle: 118, ...(bodies ? { fluteLen: 3, shankDia: 20 } : {}) }),
  );
  engine.advance({ move: m.count, frac: 0 });
  return { grid, engine };
}
const same = (a: Float32Array, b: Float32Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const volume = (g: HeightGrid): number => g.h.reduce((s, z) => s + (g.spec.top - z), 0) * g.spec.dx * g.spec.dy;
const why = (nc: NcPayload, text: string, rotaryAxes = true): ReturnType<typeof simBlocker> => simBlocker({ kind: nc.kind, lathe: false, rotaryAxes: rotaryAxes && nc.kind === 'gcode', text, hasCut: true, ...(nc.dirs ? { dirs: nc.dirs } : {}), ...(nc.faces ? { faces: nc.faces } : {}), moves: nc.moves });
/** 깎는 이동 수 [똑바로, 기움·모름, 자리 모름] */
const split = (nc: NcPayload): number[] => {
  const { up, tilt, off } = cutSplit(nc.moves);
  return [up, tilt, off];
};

describe('상자 위 홈 하나 + 기운 구간의 홈', () => {
  // 폭 8, 중심 길이 40, 깊이 4의 홈: (40·8 + π·4²)·4
  const VOLUME = (40 * 8 + Math.PI * 16) * 4;
  it.each(LANGS)('$name: 부피와 깊이는 똑바로 선 홈의 것만이고, 기운 구간이 앞·사이·뒤 어디에 와도 그 구간을 뺀 프로그램과 같은 소재다', (g) => {
    const run = (...l: string[][]): NcPayload => view(g.file, g.wrap([...g.tool(1), g.g0(0, 0, 50), ...l.flat()]));
    const [one, two] = [slot(g, 10, 50, 0, 4), slot(g, 10, 50, 20, 6)];
    const only = carve(run(one)).grid;
    // 마디는 가장자리까지 세므로(폭 8이 0.5 mm 칸으로 17마디) 조금 크다
    expect(Math.abs(volume(only) / VOLUME - 1.05)).toBeLessThan(0.02);
    expect(Math.min(...only.h)).toBeCloseTo(-4, 5);
    const plain = carve(run(one, two)).grid;
    for (const kind of ['plane', 'tcp'] as const) {
      const t = tilted(g, kind, 30, 3);
      const nc = run(one, t);
      expect(why(nc, g.wrap([...t]))).toBeNull();
      expect([split(nc), same(carve(nc).grid.h, only.h)]).toEqual([[2, 2, 0], true]);
      for (const l of [[t, one, two], [one, t, two], [one, two, t], [t, one, t, two, t]]) {
        const nc = run(...l);
        expect([split(nc)[0], split(nc)[2], same(carve(nc).grid.h, plain.h)], `${kind} ${l.length}`).toEqual([4, 0, true]);
        expect(upright(nc).skip!.count).toBe(2 * l.filter((x) => x === t).length);
      }
    }
  });

  it.each(LANGS)('$name: 공구를 바꾸고 기운 구간이 끼어도 같다', (g) => {
    const t = tilted(g, 'plane', 30, 3);
    const run = (mid: string[]): NcPayload => view(g.file, g.wrap([...g.tool(1), g.g0(0, 0, 50), ...slot(g, 10, 50, 0, 4), ...g.tool(2), g.g0(0, 0, 50), ...mid, ...slot(g, 10, 50, 20, 6), ...g.tool(1), ...mid, ...slot(g, 60, 80, -20, 2)]));
    const [a, b] = [run(t), run([])];
    expect([split(a), split(b)]).toEqual([[6, 4, 0], [6, 0, 0]]);
    const [p, q] = [carve(a).grid, carve(b).grid];
    expect([same(p.h, q.h), volume(p) > 0]).toEqual([true, true]);
    // 둘째 홈은 D4: 바닥의 마디 수가 첫 홈(D8)보다 적다
    expect(p.h.filter((z) => Math.abs(z + 6) < 1e-6).length).toBeLessThan(p.h.filter((z) => Math.abs(z + 4) < 1e-6).length);
  });

  it.each(LANGS)('$name: 각이 모두 0인 평면이나 0도의 끝점 제어만 쓰면 통째로 깎고, 모양은 평면 없이 옮겨 적은 것과 같다', (g) => {
    const run = (...l: string[]): NcPayload => view(g.file, g.wrap([...g.tool(1), g.g0(0, 0, 50), ...l]));
    const zero = run(...g.plane(20, 0), ...slot(g, 10, 50, 0, 4), ...g.home, ...slot(g, 10, 50, 20, 6), ...g.tcp(0), ...slot(g, 60, 80, -20, 2), ...g.tcpEnd);
    const plain = run(...slot(g, 30, 70, 0, 4), ...slot(g, 10, 50, 20, 6), ...slot(g, 60, 80, -20, 2));
    expect([split(zero), upright(zero).skip, why(zero, g.wrap(g.plane(20, 0)))]).toEqual([[6, 0, 0], null, null]);
    expect(same(carve(zero).grid.h, carve(plain).grid.h)).toBe(true);
  });
});

describe('깎을 수 있는지와 까닭', () => {
  const fan = (...l: string[]): { nc: NcPayload; text: string } => {
    const text = LANGS[0]!.wrap(['T1 M6', 'S5000 M3', 'G0 X0 Y0 Z50', ...l]);
    return { nc: view('a.nc', text), text };
  };
  it('회전축만 돌고 좌표계가 따라가지 않는 이동은 똑바로 선 면에 넣지 않고(582차부터 따로 한 면), 0도 머리말만 있는 프로그램은 깎는다', () => {
    const table = fan('G0 A0 C0', 'G1 X10 Z-1 F500', 'G0 Z50', 'G0 A90', 'G1 X20 Z-1', 'G0 Z50 A0', 'G1 X30 Z-1');
    expect([split(table.nc), why(table.nc, table.text)]).toEqual([[2, 0, 1], null]);
    expect([upright(table.nc).skip, table.nc.faces!.list.map((f) => f.turn)]).toEqual([{ count: 1, move: expect.any(Number) as number, line: 10 }, [undefined, [90, 0, 0]]]);
    // 회전축이 함께 도는 절삭뿐이면 면이 없다
    const spin = fan('G1 X10 A90 F500', 'X20 A180');
    expect(why(spin.nc, spin.text)).toEqual({ code: 'rotary', line: 6 });
    // 공구가 선 채 C만 돌아도 X·Y는 공작물 위의 자리가 아니다. 도는 블록 자체도(C0 → C360)
    expect(split(fan('G0 C90', 'G1 X10 Z-1 F500', 'G0 C0', 'X20', 'G1 X30 C360', 'X40').nc)).toEqual([1, 0, 2]);
    const head = fan('G0 A0. B0. C0.', 'G1 X10 Z-1 F500', 'G28 A0 C0', 'G1 X20');
    expect([split(head.nc), why(head.nc, head.text)]).toEqual([[2, 0, 0], null]);
    // 0도의 자리를 옮기면(G92 A0 · G10 L2 A30) 어느 쪽이 위인지 모른다. 온 바퀴를 푸는 G92는 그대로
    expect(split(fan('G0 A90', 'G92 A0', 'G0 A0', 'G1 X10 Z-1 F500').nc)).toEqual([0, 0, 1]);
    expect(split(fan('G10 L2 P1 A30', 'G0 A0', 'G1 X10 Z-1 F500').nc)).toEqual([0, 0, 1]);
    expect(split(fan('G0 C360', 'G92 C0', 'G1 X10 Z-1 F500').nc)).toEqual([1, 0, 0]);
  });

  it('회전축 감기를 켜면 감긴 자리가 공작물 위의 자리다: C로 판 고리 홈은 G3 고리 홈과 같고, A로 기운 이동만 깎지 않는다', () => {
    const run = (o: object, ...l: string[]): NcPayload => view('a.nc', LANGS[0]!.wrap(['T1 M6', 'S5000 M3', 'G0 X0 Y0 Z50', 'G0 X20', 'Z2', 'G1 Z-3 F300', ...l, 'G0 Z50']), o);
    const spec = gridFor({ min: [-30, -30, -10], max: [30, 30, 0] }, 120);
    const [ring, arc] = [run({ rotary: true }, 'G1 C360 F500'), run({}, 'G3 I-20 F500')];
    expect(cutSplit(ring.moves).first).toBe(-1);
    const [p, q] = [carve(ring, spec).grid.h, carve(arc, spec).grid.h];
    const cut = q.filter((z) => z < 0).length;
    // 감긴 원은 잘게 나눈 직선이라 가장자리 마디 몇 개만 다르다
    expect([cut > 1500, p.filter((z, i) => z !== q[i]).length < cut * 0.03]).toEqual([true, true]);
    const a = run({ rotary: true }, 'G1 X30', 'G1 A90', 'X20', 'G1 A0', 'X10');
    const n = split(a);
    expect([n[0], n[1]! > 2, n[2]]).toEqual([3, true, 0]);
  });

  it.each([
    ['a.nc', 'G68.2 X0 Y0 Z0 I0 J30 K0', 'G53.1을 적지 않은 평면(공구는 아직 서 있다)'],
    ['a.nc', 'G68.3 X0 Y0 Z0 R10', '읽지 않는 평면'],
    ['a.nc', 'G68.4 X0 Y0 Z0 I0 J30 K0', '읽지 않는 평면'],
    ['a.nc', 'G268 X0 Y0 Z0 I0 J30 K0', 'Haas가 아닌 방언의 G268'],
    ['a.nc', 'G68.2 P3 X0 Y0 Z0 I1 J0 K0', '그리지 않는 꼴'],
    ['a.nc', 'G43.4 H1 A30', '끝점 제어'],
    ['a.nc', 'G43.5 H1\nG1 X5 I0 J0.5 K0.86 F500', '벡터로 적는 끝점 제어'],
    ['a.mpf', 'ROT X30', '좌표계만 기울임'],
    ['a.mpf', 'ROT X180', 'Z를 뒤집는 회전'],
    ['a.mpf', 'TRANS X10\nAROT Y=20', '좌표계만 기울임'],
    ['a.mpf', 'CYCLE800(1,"TC",200000,57,0,0,0,30,0,0,0,0,0,0)', '셈만 하고 돌리지 않는 CYCLE800'],
    ['a.mpf', 'CYCLE800(1,"TC",200000,192,0,0,0,30,0,0,0,0,0,1)', '읽지 않는 꼴'],
    ['a.mpf', 'TRAORI\nG1 X5 A3=0.5 B3=0 C3=0.86 F500', '벡터'],
    ['a.mpf', 'TRAORI\nG1 X5 A2=30 B2=0 C2=0 F500', '뜻을 모르는 각'],
    ['a.h', 'PLANE SPATIAL SPA+30 SPB+0 SPC+0 STAY', '돌리지 않은 평면'],
    ['a.h', 'PLANE PROJECTED PROPR+0 PROMIN+30 ROT+0 TURN FMAX', '읽지 않는 평면'],
    ['a.h', 'CYCL DEF 19.0 WORKING PLANE\nCYCL DEF 19.1 A+30 B+0 C+0', '사이클 19'],
    ['a.h', 'L M128\nL A+30 FMAX', '끝점 제어'],
    ['a.h', 'L M128\nL A+3E1 FMAX', '읽지 못한 각'],
    ['a.h', 'FUNCTION TCPM F TCP AXIS POS PATHCTRL AXIS\nL B-20 FMAX', '끝점 제어'],
  ])('%s %s 뒤의 이동은 깎지 않는다(%s)', (file, on) => {
    const g = LANGS.find((x) => x.file === file)!;
    const l = [...g.tool(1), g.g0(0, 0, 50), g.g0(10, 0, 2), g.g1(undefined, undefined, -1), g.g1(20), g.g0(undefined, undefined, 50), ...on.split('\n'), g.g1(30, 5, 0), g.g1(40, 5, 0)];
    const text = g.wrap(l);
    const nc = view(file, text);
    const n = split(nc);
    expect([n[0], n[1]! >= 2, n[2], why(nc, text, false)]).toEqual([2, true, 0, null]);
    // 깎을 수 있는 면이 없으면 통째로 하지 않고 까닭을 말한다(582차: 벡터로 방향을 아는 채 멈춘 이동은 한 면이다)
    const rest = view(file, g.wrap([...g.tool(1), g.g0(0, 0, 50), ...on.split('\n'), g.g1(30, 5, 0), g.g1(40, 5, 0)]));
    expect(['tilt', 'vector', ...(on.includes('A3=') ? [undefined] : [])]).toContain(why(rest, text, false)?.code);
    expect(rest.faces!.list.length).toBe(on.includes('A3=') ? 2 : 1);
  });

  it('0도로 되돌린 뒤에야 다시 깎는다: 평면만 끄면 아직 기울었고, 비스듬한 평면 뒤에는 C도 적어야 한다', () => {
    const after = (plane: string, ...l: string[]): number[] => split(fan('G0 A0 C0', plane, 'G53.1', 'G1 X10 F500', ...l, 'G1 X20').nc);
    const [one, both] = ['G68.2 X0 Y0 Z0 I0 J30 K0', 'G68.2 X0 Y0 Z0 I45 J30 K0'];
    expect(after(one, 'G69')).toEqual([0, 1, 1]);
    expect(after(one, 'G69', 'G0 A0')).toEqual([1, 1, 0]);
    expect(after(both, 'G69', 'G0 A0')).toEqual([0, 1, 1]);
    expect(after(both, 'G69', 'G0 A0 C0')).toEqual([1, 1, 0]);
    // CYCLE800()은 좌표계만 지운다(축은 그대로) — 각이 모두 0인 CYCLE800이 되돌린다. PLANE RESET은 TURN이어야 한다
    const s = LANGS[2]!;
    const swivel = (...l: string[]): number[] => split(view('a.mpf', s.wrap([...s.tool(1), 'G0 X0 Y0 Z50 A0 C0', 'CYCLE800(1,"TC",200000,57,0,0,0,30,20,0,0,0,0,1)', s.g1(10), ...l, s.g1(20)])));
    expect([swivel('CYCLE800()'), swivel(...s.home)]).toEqual([[0, 1, 1], [1, 1, 0]]);
    const h = LANGS[3]!;
    const reset = (how: string): number[] => split(view('a.h', h.wrap([...h.tool(1), 'L X+0 Y+0 Z+50 C+0 R0 FMAX', 'PLANE SPATIAL SPA+30 SPB+20 SPC+0 TURN FMAX', h.g1(10), `PLANE RESET ${how}`, h.g1(20)])));
    expect([reset('TURN FMAX'), reset('STAY')]).toEqual([[1, 1, 0], [0, 1, 1]]);
  });

  it('0도 평면을 켠 채 C만 따로 돌리면 좌표가 따라가지 않는다: 깎지 않고, C0으로 돌아오거나 끝점 제어를 켜면 다시 깎는다', () => {
    const c = (g: Lang, v: number): string => (g.name === 'heidenhain' ? `L C${v < 0 ? '' : '+'}${v} FMAX` : `G0 C${v}`);
    for (const g of LANGS) {
      const run = (...l: string[]): number[] => split(view(g.file, g.wrap([...g.tool(1), g.g0(0, 0, 50), ...l])));
      const zero = g.plane(0, 0);
      expect(run(...zero, g.g1(10), c(g, 90), g.g1(20), c(g, 0), g.g1(30)), g.name).toEqual([2, 0, 1]);
      expect(run(...zero, c(g, 90), g.tcp(0)[0]!, g.g1(20), g.tcpEnd[1]!, g.g1(30)), g.name).toEqual([1, 0, 1]);
      // 움직이며 C를 돌리는 블록도
      expect(run(...zero, g.g1(10), g.name === 'heidenhain' ? 'L X+20 C+90 R0 F500' : 'G1 X20 C90 F500'), g.name).toEqual([1, 0, 1]);
    }
    // 맞춘 평면(G53.1)은 그때의 C를 따라간 것이고, 맞추지 않은 평면은 모른다
    expect(split(fan('G0 C90', 'G68.2 X0 Y0 Z0 I0 J0 K0', 'G53.1', 'G1 X10 F500').nc)).toEqual([1, 0, 0]);
    expect(split(fan('G0 C90', 'G68.2 X0 Y0 Z0 I0 J0 K0', 'G1 X10 F500').nc)).toEqual([0, 0, 1]);
    // 똑바로 누운 벡터 뒤에도 C는 그대로라고 본다(G68.2의 90도와 같은 답)
    const s = LANGS[2]!;
    expect(split(view('a.mpf', s.wrap([...s.tool(1), 'G0 X0 Y0 Z50 A0 C0', 'TRAORI', 'G1 X5 A3=0 B3=1 C3=0 F500', 'G0 A0', 'TRAFOOF', 'G1 X10'])))).toEqual([1, 1, 0]);
  });

  it('기운 공구에서 켠 TOROT의 좌표계는 모르고, 앞 블록의 모서리 호는 앞 방향의 것이다', () => {
    const g = LANGS[2]!;
    const run = (...l: string[]): NcPayload => view('a.mpf', g.wrap([...g.tool(1), g.g0(0, 0, 50), ...l]));
    expect(split(run('G0 A30', 'TOROT', 'G0 A0', 'G1 X10 F500', 'TOROTOF', 'X20'))).toEqual([1, 0, 1]);
    expect(split(run('TOROT', 'G1 X10 F500'))).toEqual([1, 0, 0]);
    // X10의 모서리 호는 도는 블록(X10 Y10 A3=…)을 읽을 때 들어가지만 똑바로 선 채 지난다
    const rnd = run('TRAORI', 'G1 X10 A3=0 B3=0 C3=1 F500 RND=2', 'Y10 A3=0.5 B3=0 C3=0.86', 'Y20', 'X20 RND=2', 'Y30 A3=0 B3=0 C3=1', 'Y40');
    const m = rnd.moves;
    const got = Array.from({ length: m.count }, (_, i) => i).filter((i) => m.kind[i] !== MOVE_RAPID).map((i) => `${m.line[i]! - 4}${m.flags[i]! & FLAG_TOOL_TILT ? '/' : '|'}`);
    // 줄 1(직선·호) 서 있음, 줄 2 기우는 중, 줄 3, 줄 4(직선·호) 기움, 줄 5 돌아오는 중, 줄 6 서 있음
    expect(got.map((t) => t.at(-1)).join('')).toBe('||////' + '/' + '|');
  });
});

describe('소재 상자와 기운 구간 뒤의 닿음', () => {
  it('자동 소재: 윗면은 똑바로 선 절삭으로, 옆과 바닥은 자리를 아는 기운 절삭까지', () => {
    const g = LANGS[0]!;
    const text = g.wrap([...g.tool(1), g.g0(0, 0, 50), g.g0(0, 0, 32), g.g1(undefined, undefined, 30), g.g1(40), g.g0(undefined, undefined, 60), ...g.plane(0, 90), g.g1(20, 10, -50), g.g0(undefined, undefined, 80), ...g.home, 'G0 C90', g.g1(500, 500, -99), 'G0 C0']);
    const nc = view('a.nc', text);
    expect(split(nc)).toEqual([2, 1, 1]);
    const m = nc.moves;
    const [cutBounds, upBounds] = [cutBox(m, nc.arcs, FLAG_OFF_WORK)!, cutBox(m, nc.arcs, FLAG_OFF_WORK | FLAG_TOOL_TILT)!];
    // X 둘레 90도: 평면의 (20, 10, -50) → 공작물의 (20, 50, 10)
    expect([cutBounds.max.map((v) => +v.toFixed(6)), upBounds]).toEqual([[40, expect.any(Number), expect.any(Number)], { min: [0, 0, 30], max: [40, 0, 32] }]);
    expect(cutBounds.max[1]).toBeCloseTo(50, 6);
    const box = defaultStock({ cutBounds, upBounds, units: 'mm', moves: { ...m, flags: upright(nc).flags } }, 4)!;
    expect(box.max[2]).toBe(30);
    expect([box.max[1] > 50, box.min[2] < 10]).toEqual([true, true]);
    // 기운 절삭이 없는 프로그램의 범위는 해석기가 준 것과 같다(호·추정 이동까지)
    const plain = view('a.nc', g.wrap([...g.tool(1), 'G28 Z0', 'G0 X0 Y0', 'G1 Z-3 F300', 'G3 X20 Y0 I10 J0', 'G1 X40 Y5', 'G28 Z0']));
    expect(cutBox(plain.moves, plain.arcs, FLAG_OFF_WORK)).toEqual(plain.cutBounds);
  });

  it.each(LANGS)('$name: 깎지 않은 이동 뒤에 급속·자루가 닿은 줄은 확실하지 않은 것으로 가르고 빨갛게 칠하지 않는다(앞의 것은 그대로)', (g) => {
    const crash = (y: number): string[] => [g.g0(10, y, 50), g.g0(undefined, undefined, -2), g.g0(30), g.g0(undefined, undefined, 50)];
    const lines = [...g.tool(1), g.g0(0, 0, 50), ...slot(g, 10, 50, 0, 5), ...crash(-20), ...tilted(g, 'plane', 30, 3), ...slot(g, 60, 80, 0, 5), ...crash(20)];
    const nc = view(g.file, g.wrap(lines));
    const { grid, engine } = carve(nc, SPEC, true);
    const m = nc.moves;
    const skip = upright(nc).skip!;
    const { rows, unsure } = rapidEventRows(engine.events, m.line, [], undefined, skip.move);
    const text = (l: number): string => g.wrap(lines).split('\n')[l]!;
    expect([rows.length, unsure.length]).toEqual([2, 2]);
    expect([Math.max(...rows.map((r) => r.move)) < skip.move, Math.min(...unsure.map((r) => r.move)) > skip.move]).toEqual([true, true]);
    expect(text(skip.line)).toMatch(/Z-3/);
    // 살은 그대로 없애되(모형 소재는 이어진다) 표시는 앞의 것만
    const painted = (y: number): number => {
      let n = 0;
      for (let j = 0; j < grid.spec.ny; j++) for (let i = 0; i < grid.spec.nx; i++) if (grid.mark[j * grid.spec.nx + i] === MARK_RAPID && Math.sign(grid.spec.y0 + j * grid.spec.dy) === y) n++;
      return n;
    };
    expect([painted(-1) > 100, painted(1)]).toEqual([true, 0]);
    const l = engine.hits;
    const hits = { move: Int32Array.from(l, (o) => o.move), part: Uint8Array.from(l, (o) => o.part), depth: Float64Array.from(l, (o) => o.depth), at: Float64Array.from(l.flatMap((o) => [o.x, o.y, o.z])) };
    const pick = (f: (i: number) => boolean): number => bodyHitRows(hits, m.line, m.tool, f).length;
    expect([pick((i) => i < skip.move) > 0, pick((i) => i > skip.move) > 0, pick((i) => i < skip.move) + pick((i) => i > skip.move)]).toEqual([true, true, bodyHitRows(hits, m.line, m.tool).length]);
  });
});

/** 난수(시드) */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('무작위로 섞은 프로그램', () => {
  it('똑바로 선 홈·평면·끝점 제어·공구 교환을 섞어도, 기운 구간을 뺀 프로그램과 같은 소재이고 센 수가 맞는다', () => {
    let n = 0;
    let skipped = 0;
    const spec = gridFor(BOX, 60);
    LANGS.forEach((g, q) => {
      const r = rng(581 + q);
      const int = (a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
      for (let k = 0; k < 40; k++) {
        const all: string[] = [...g.tool(1), g.g0(0, 0, 50)];
        const up = all.slice();
        let want = 0;
        for (let j = int(2, 6); j > 0; j--) {
          const t = r();
          if (t < 0.45) {
            const s = slot(g, int(-5, 40), int(41, 85), int(-25, 25), int(1, 15));
            all.push(...s);
            up.push(...s);
          } else if (t < 0.6) {
            const s = [...g.tool(int(1, 2)), g.g0(0, 0, 50)];
            all.push(...s);
            up.push(...s);
          } else if (t < 0.7) {
            // 0도 평면은 옮기기만 하므로 뺀 쪽에도 그대로 둔다
            const s = [...g.plane(int(1, 20), 0), ...slot(g, 0, 20, int(-25, 25), int(1, 9)), ...g.home];
            all.push(...s);
            up.push(...s);
          } else {
            all.push(...tilted(g, r() < 0.6 ? 'plane' : 'tcp', int(1, 90) * (r() < 0.5 ? -1 : 1), int(1, 15)));
            up.push(g.g0(0, 0, 50));
            want += 2;
          }
        }
        const [a, b] = [view(g.file, g.wrap(all)), view(g.file, g.wrap(up))];
        const got = upright(a).skip?.count ?? 0;
        expect([got, same(carve(a, spec).grid.h, carve(b, spec).grid.h)], `${g.name}\n${all.join('\n')}`).toEqual([want, true]);
        n++;
        skipped += got;
      }
    });
    expect([n, skipped > 200]).toEqual([160, true]);
  });

  it('깎는 이동은 재생하는 공구(dirs)도 줄곧 똑바르고, 그 자리는 같은 글을 평면 변환만 손으로 옮긴 자리다 — 구조를 고르든 안 고르든 같은 답', () => {
    const tally = { up: 0, tilt: 0, off: 0 };
    LANGS.forEach((g, q) => {
      const r = rng(5810 + q);
      const pick = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
      const words = g.name === 'heidenhain' ? ['L A+30 FMAX', 'L A+0 FMAX', 'L A+0 C+0 FMAX', 'L A+360 FMAX', 'L C+90 FMAX', 'L C+0 FMAX'] : ['G0 A30', 'G0 A0', 'G0 A0 C0', 'G0 A360', 'G0 C90', 'G0 C0'];
      const state = [...g.plane(10, 30).slice(-2), ...g.plane(10, 0).slice(-2), ...g.home.slice(0, 1), g.tcp(0)[0]!, g.tcpEnd[1]!, ...words, ...words];
      for (let k = 0; k < 60; k++) {
        const l: string[] = [...g.tool(1), g.g0(0, 0, 50)];
        for (let j = 0; j < 14; j++) l.push(pick(state), g.g1(j % 2 ? 10 : 20, j, -1));
        const text = g.wrap(l);
        const runs = [undefined, 'table-AC'].map((axes5) => view(g.file, text, axes5 ? { machine: { axes5 } } : {}));
        const m = runs[0]!.moves;
        for (const nc of runs) {
          for (let i = 0; i < nc.moves.count; i++) {
            const f = nc.moves.flags[i]! & (FLAG_TOOL_TILT | FLAG_OFF_WORK);
            if (nc.moves.kind[i] === MOVE_RAPID) continue;
            tally[!f ? 'up' : f & FLAG_OFF_WORK ? 'off' : 'tilt']++;
            if (f || !nc.dirs) continue;
            for (const t of [0, 0.4, 1]) {
              const v = dirAt(nc.dirs, nc.timeline, i, t);
              expect(v && isUpright(v), `${g.name}\n${text}\n이동 ${i} 줄 ${nc.moves.line[i]}`).toBe(true);
            }
          }
        }
        // 구조를 고르면 더 알 수는 있어도(끝점 제어 동안의 각), 똑바로 선 이동의 답은 같다
        expect(Array.from(runs[1]!.moves.flags, (f) => f & 3072), `${g.name}\n${text}`).toEqual(Array.from(m.flags, (f) => f & 3072));
      }
    });
    // 네 방언 × 60개 × 절삭 14개를 두 번(구조 없이·골라서) 읽는다
    const all = Object.values(tally);
    expect([all.reduce((a, b) => a + b), all.every((v) => v > 400)], JSON.stringify(tally)).toEqual([4 * 60 * 14 * 2, true]);
  });
});

describe('DIN/ISO의 회전축 낱말', () => {
  /** 같은 뜻의 DIN/ISO와 평문(줄 번호가 같다) */
  const pair = (iso: string[], plain: string[], o: object = {}): [NcPayload, NcPayload] => [
    view('a.i', ['%A G71 *', 'T1 G17 S1000*', 'G00 G90 G40 X+0 Y+0 Z+50 M3*', ...iso.map((l) => `${l}*`), 'N99999999 %A G71 *'].join('\n'), o),
    view('a.h', ['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S1000', '2 L X+0 Y+0 Z+50 R0 FMAX M3', ...plain, '99 END PGM A MM'].join('\n'), o),
  ];
  const facts = (nc: NcPayload): unknown => {
    const m = nc.moves;
    return {
      moves: Array.from({ length: m.count }, (_, i) => [m.kind[i], m.line[i], m.flags[i]! & 3072, ...Array.from(m.points.subarray(i * 3 + 3, i * 3 + 6), (v) => +v.toFixed(5))]),
      turns: nc.turns && Array.from(nc.turns),
      dirs: Array.from({ length: m.count }, (_, i) => nc.dirs && dirAt(nc.dirs, nc.timeline, i, 1)?.map((v) => +v.toFixed(5))),
      why: why(nc, ''),
    };
  };
  const CASES: [string, string[], string[]][] = [
    ['직선', ['G01 X+10 Z-1 F500', 'G01 A+30', 'G01 X+20'], ['3 L X+10 Z-1 R0 F500', '4 L A+30 R0', '5 L X+20 R0']],
    ['급속과 두 축', ['G00 B+90 C+0', 'G01 X+10 F500', 'G00 B+0', 'G01 X+20'], ['3 L B+90 C+0 R0 FMAX', '4 L X+10 R0 F500', '5 L B+0 R0 FMAX', '6 L X+20 R0']],
    ['이어진 G01과 이송·M', ['G01 X+10 F500', 'C+45 F200 M8', 'X+20'], ['3 L X+10 R0 F500', '4 L C+45 R0 F200 M8', '5 L X+20 R0']],
    ['X와 함께', ['G01 X+10 A+30 F500', 'G01 X+20 A+0'], ['3 L X+10 A+30 R0 F500', '4 L X+20 A+0 R0']],
    ['증분 G91', ['G01 C+45 F500', 'G91', 'G01 C+45', 'G90', 'G01 X+10'], ['3 L C+45 R0 F500', '', '5 L IC+45 R0', '', '7 L X+10 R0']],
    ['원호', ['G01 X+10 F500', 'I+0 J+0', 'G02 X+0 Y+10 A+30', 'G03 X+10 Y+0 R+10 C+90'], ['3 L X+10 R0 F500', '4 CC X+0 Y+0', '5 C X+0 Y+10 A+30 DR-', '6 CR X+10 Y+0 C+90 R+10 DR+']],
    ['극좌표', ['I+0 J+0', 'G11 R+20 H+30 A+20 F500', 'G10 A+0', 'G11 H+60'], ['3 CC X+0 Y+0', '4 LP PR+20 PA+30 A+20 R0 F500', '5 L A+0 R0 FMAX', '6 LP PR+20 PA+60 R0']],
    ['끝점 제어', ['M128', 'G01 X+10 A+30 F500', 'G01 X+20', 'G01 A+0', 'M129', 'G01 X+30'], ['3 L M128', '4 L X+10 A+30 R0 F500', '5 L X+20 R0', '6 L A+0 R0', '7 L M129', '8 L X+30 R0']],
  ];
  it.each(CASES)('%s: 평문과 같은 이동·공구 방향·회전 기록·깎는 이동이고 견주면 같다(구조를 고르든 안 고르든)', (_, iso, plain) => {
    for (const o of [{ turns: true }, { turns: true, machine: { axes5: 'table-AC' } }, { turns: true, machine: { axes5: 'head-CB' } }]) {
      const [a, b] = pair(iso, plain, o);
      expect(facts(a)).toEqual(facts(b));
      expect(a.turns!.length).toBeGreaterThan(0);
      const g = comparePaths(a, b);
      let r = g.next();
      while (!r.done) r = g.next();
      expect(r.value.count).toBe(0);
    }
  });

  it('전에는 말없이 빠져 똑바로 선 채 깎았다: 이제 다른 면으로 나누고, 이동 상태와 견주기가 각을 안다', () => {
    const [a] = pair(['G01 X+10 Z-1 F500', 'G00 B+90 C+0', 'G01 X+20'], []);
    expect([split(a), why(a, '', false)]).toEqual([[1, 0, 1], null]);
    expect([upright(a).skip!.line, a.faces!.list[1]!.turn]).toEqual([5, [0, 90, 0]]);
    const [k] = pair(['M128', 'G01 X+10 F500', 'G01 B+90 C+0', 'G01 X+20'], [], { machine: { axes5: 'head-CB' } });
    expect(dirAt(k.dirs!, k.timeline, k.moves.count - 1, 1)!.map((v) => Math.round(v * 1e6) / 1e6 || 0)).toEqual([1, 0, 0]);
    expect(a.warnItems).toEqual([]);
  });

  it('원호가 켜진 채 회전축만 적은 블록은 옮길 수 없어 알리고, 그 축의 각은 다시 적을 때까지 모른다. F·M은 전처럼 읽는다', () => {
    const [a] = pair(['G01 X+10 F500', 'I+0 J+0', 'G02 X+0 Y+10', 'C+30 F200 M8', 'G01 X+20', 'G00 C+0', 'G01 X+30'], []);
    expect(a.warnItems.map((w) => [w.text, w.line])).toEqual([["DIN/ISO 원호 블록에 혼자 적은 회전축 낱말 'C+30'은(는) 무시함", 6]]);
    expect([split(a), a.moves.feed[a.moves.count - 1]]).toEqual([[3, 0, 1], 200]);
    const [h] = pair(['G01 X+10 F500', 'I+0 J+0', 'G13 H+90', 'A+30', 'G01 X+20'], []);
    expect(h.warnItems.map((w) => w.text)).toEqual(["DIN/ISO 원호 블록에 혼자 적은 회전축 낱말 'A+30'은(는) 무시함"]);
  });
});
