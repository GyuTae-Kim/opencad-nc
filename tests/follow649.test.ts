/**
 * 649차: 도면의 선을 따라 깎기(src/craft-line.ts), 모서리의 모따기(src/craft-edge.ts), 떨어진 것에 닿는 차례(src/craft-loose.ts). 답은 손셈이다.
 * 무작위로 그린 도면을 따로 짠 작은 기계로 깎아 견준 것은 README 649차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeCraft, type CraftCut, type CraftJob, type CraftPart } from '../src/craft';
import { checkCraft, type CraftDoc, type CraftSeen } from '../src/craft-check';
import type { CraftDraw } from '../src/craft-draw';
import { coneAt, type EdgeDraw } from '../src/craft-edge';
import type { LineDraw } from '../src/craft-line';
import { partedBy } from '../src/craft-loose';
import { writeCraft, type CraftDialect, type CraftHead } from '../src/craft-write';
import { outlinesOf, reversed, segEdge, type Outlines, type Run } from '../src/outline';
import { lengthOf, type Edge } from '../src/rest-curve';
import { toolKindFromText } from '../src/sim/tool';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const round = (v: number, n = 1e3): number => Math.round(v * n) / n + 0;
type Pt = readonly [number, number, number?];
const seg = (l: readonly Pt[], k: number): Run['segs'][0] => ({ ax: l[k]![0], ay: l[k]![1], bx: l[(k + 1) % l.length]![0], by: l[(k + 1) % l.length]![1], bulge: l[k]![2] ?? 0 });
const closed = (l: readonly Pt[]): Run => ({ layer: '0', closed: true, single: false, segs: l.map((_, k) => seg(l, k)) });
const opened = (l: readonly Pt[], layer = '0'): Run => ({ layer, closed: false, single: false, segs: l.slice(1).map((_, k) => seg(l, k)) });
const join = (l: Run[]): Outlines => run(outlinesOf(l, 0.01));
const loop = (l: readonly Pt[]): Edge[] => join([closed(l)]).loops[0]!.edges;
const box = (x: number, y: number, w: number, h: number): [number, number][] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

const MILL = { call: '1', h: null, dia: 4, spin: 3000, feed: 600, plunge: 200 };
/** 90도 · 끝 지름 2 · 가장 굵은 데 10 */
const VEE = { call: '3', h: null, dia: 10, spin: 5000, feed: 500, plunge: 200, cone: { point: 90, tip: 2 } };
const base: CraftPart = { kind: 'outline', tool: MILL, top: null, floor: -4, down: 2, side: 2, leave: 0, under: 0, way: 'climb', enter: 'plunge', angle: 5, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 1, start: 0, nx: 1, ny: 1, px: 0, py: 0, cycle: 'drill', q: 0 };
const draw = (more: Partial<CraftDraw>): CraftDraw => ({ loops: [], islands: [], whole: true, tabs: null, stop: true, spots: [], ...more });
const jobOf = (...parts: Partial<CraftPart>[]): CraftJob => ({ stock: { x: 100, y: 80, top: 0, bottom: -10 }, origin: 'corner', safe: 50, gap: 2, clear: 3, parts: parts.map((p) => ({ ...base, ...p })), mm: 1 });
const made = (j: CraftJob): CraftCut[] => {
  const r = run(makeCraft(j));
  if (!r.ok) throw new Error(JSON.stringify(r.whys));
  return r.cuts;
};
const why = (...parts: Partial<CraftPart>[]): unknown => ((r) => (r.ok ? 'ok' : r.whys.map((w) => [w.part, w.text, ...w.at.map((x) => round(x))])))(run(makeCraft(jobOf(...parts))));
const head = (dialect: CraftDialect): CraftHead => ({ dialect, inch: false, wcs: 'G54', cool: false });
/** 지은 글을 다시 읽어 견준 것. asked = 견줄 주문(지은 것과 다르게 넣어 본다) */
const seen = (j: CraftJob, asked = j, dialect: CraftDialect = 'fanuc'): CraftSeen => {
  const cuts = made(j);
  const w = writeCraft(j, cuts, head(dialect));
  const nc = parseForView(dialect === 'heidenhain' ? 'a.h' : 'a.nc', new TextEncoder().encode(w.text), (dialect === 'heidenhain' ? {} : { dialect, lathe: false }) as never).nc as never as CraftDoc;
  return run(checkCraft(asked, cuts, w, head(dialect), nc));
};
const said = (s: CraftSeen): unknown => (s.ok ? 'ok' : s.fault);

// ───────────────────────── 선 ─────────────────────────
const lines = (list: LineDraw['list'], side: LineDraw['side'] = 0, more = 0, p: Partial<CraftPart> = {}): Partial<CraftPart> => ({ kind: 'line', ...p, draw: draw({ line: { list, side, more }, stop: p.draw?.stop ?? true }) });
const strand = (...l: Pt[]): LineDraw['list'][0] => ({ edges: l.slice(1).map((_, k) => segEdge(seg(l, k))), closed: false });
/** 바닥까지 깎는 이동의 끝점들(되풀이 없이) */
const floorPts = (c: CraftCut): string[] => [...new Set(c.steps.filter((s) => s.how === 2 && Math.abs(s.z + 4) < 1e-9).map((s) => `${round(s.x)} ${round(s.y)}`))];

describe('도면의 선을 따라 깎기', () => {
  it('이은 선의 처음은 그린 방향과 상관없이 X가 작은 끝(같으면 Y가 작은 끝)이고, 레이어마다 긴 것부터 번호를 받는다', () => {
    const o = join([opened([[30, 5], [10, 0]], 'A'), opened([[0, 20], [0, 9]], 'B'), opened([[50, 0], [90, 0, 0.5], [90, 10]], 'A'), opened([[60, 40], [70, 50], [70, 40], [60, 50]], 'A'), closed(box(0, 60, 9, 9))]);
    expect(o.open.map((l) => [l.layer, l.closed, round(l.edges[0]!.ax), round(l.edges[0]!.ay), round(l.length)])).toEqual([['A', false, 50, 0, round(40 + lengthOf(segEdge({ ax: 90, ay: 0, bx: 90, by: 10, bulge: 0.5 })))], ['A', false, 60, 40, round(10 + 20 * Math.SQRT2)], ['A', false, 10, 0, round(Math.hypot(20, 5))], ['B', false, 0, 9, 11]]);
    // 두 대각선은 크기와 길이가 같지만 이름이 다르다
    const x = join([opened([[0, 0], [10, 10]]), opened([[0, 10], [10, 0]])]).open;
    expect([x.length, x[0]!.id === x[1]!.id]).toEqual([2, false]);
  });
  it('왼쪽이면 처음에서 끝을 볼 때의 왼쪽으로 공구 반지름과 남길 살만큼, 가운데면 선 위를 간다. 더 나갈 거리는 두 끝에서 곧게 잰다', () => {
    const l = [strand([20, 20], [60, 20], [60, 50])];
    expect([
      floorPts(made(jobOf(lines(l)))[0]!),
      floorPts(made(jobOf(lines(l, 0, 3)))[0]!),
      floorPts(made(jobOf(lines(l, 0, -3)))[0]!),
      // 왼쪽은 안쪽 귀(58, 22)에서 꺾이고, 오른쪽은 귀를 반지름 2로 돈다
      floorPts(made(jobOf(lines(l, 1, 0, { draw: draw({ stop: false }) })))[0]!),
      floorPts(made(jobOf(lines(l, -1, 3, { leave: 0.5, way: 'up' })))[0]!),
    ]).toEqual([
      ['60 20', '60 50'],
      ['20 20', '60 20', '60 50', '60 53'],
      ['60 20', '60 47'],
      ['58 22', '58 50'],
      ['20 17.5', '60 17.5', '62.5 20', '62.5 50', '62.5 53'],
    ]);
    // 하향이면 선이 가는 쪽의 오른쪽에: 왼쪽으로 갈 때는 처음에서, 오른쪽으로 갈 때는 끝에서 시작한다
    const from = (side: 1 | -1, way: CraftPart['way']): number[] => ((c) => [round(c.x), round(c.y)])(made(jobOf(lines(l, side, 0, { way, draw: draw({ stop: false }) })))[0]!);
    expect([from(1, 'climb'), from(1, 'up'), from(-1, 'climb'), from(-1, 'up')]).toEqual([[20, 22], [58, 50], [62, 50], [20, 18]]);
  });
  it('층마다 안전 높이로 물러났다 처음 끝으로 돌아오거나, 끝에서 그대로 내려가 되짚어 온다. 살 속에는 비스듬히 내려가고 소재 밖에서는 곧게', () => {
    const l = [strand([20, 20], [60, 20])];
    const rapids = (p: Partial<CraftPart>): number => made(jobOf(lines(l, 0, 0, p)))[0]!.steps.filter((s) => !s.how).length;
    expect([rapids({ way: 'climb' }), rapids({ way: 'zig' })]).toEqual([3, 0]);
    /** 곧게 내려가는 걸음들: 어느 높이에서 어디로 */
    const drops = (x0: number): string[] => ((c) => c.steps.flatMap((s, k) => ((p) => (p && s.how === 1 && s.x === p.x && s.y === p.y && s.z < p.z ? [`${s.x}: ${round(p.z)} > ${round(s.z)}`] : []))(c.steps[k - 1])))(made(jobOf(lines([strand([x0, 20], [60, 20])], 0, 0, { way: 'zig', enter: 'ramp' })))[0]!);
    // 처음 걸음은 사이로 급속이 내려온 자리에서 소재의 윗면까지라 여기 들지 않는다
    expect([drops(20), drops(-5), seen(jobOf(lines(l, 0, 0, { way: 'zig', enter: 'ramp', floor: -6 }))).ok]).toEqual([[], [], true]);
    expect(made(jobOf(lines([strand([-5, 20], [60, 20])], 0, 0, { enter: 'ramp' })))[0]!.steps[0]).toMatchObject({ how: 1, x: -5, z: -2 });
    expect(why(lines([strand([20, 20], [21.5, 20])], 0, 0, { enter: 'ramp' }))).toEqual([[0, 'deep-ramp', 20, 20, 1.5, 2]]);
  });
  it('고른 선은 모두 벽이다: 옆으로 갈 때 다른 선의 저쪽 옆이나 끝에 닿기 앞에서 그치고, 닿지 못한 데를 말한다', () => {
    // 가로줄의 왼쪽(위)으로 가는 길을 세로줄이 가로막는다. 세로줄의 아래 끝은 가로줄에서 1 위에 있다
    const l = [strand([10, 20], [90, 20]), strand([50, 21], [50, 70])];
    const c = made(jobOf(lines(l, 1, 0, { draw: draw({ stop: false }) })))[0]!;
    // 길의 높이 22에서 세로줄까지 2: 50 ± 2. 가로줄의 (50, 20)에서 그 끝까지는 √8, 세로줄의 끝에서는 √5
    const xs = c.draw!.wall.filter((e) => Math.abs(e.ay - 22) < 1e-3 && Math.abs(e.by - 22) < 1e-3).flatMap((e) => [e.ax, e.bx]).sort((a, b) => a - b).map((v) => round(v));
    expect([xs, c.draw!.left.map((q) => [round(q.x), round(q.y), round(q.t)]), said(seen(jobOf(lines(l, 1, 0, { draw: draw({ stop: false }) }))))]).toEqual([[10, 48, 52, 90], [[50, 20, round(Math.sqrt(8) - 2)], [50, 21, round(Math.sqrt(5) - 2)]], 'ok']);
    expect(why(lines(l, 1))).toEqual([[0, 'left', expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Number)]]);
    expect([why(lines([strand([10, 20], [90, 20]), strand([50, 27], [50, 22.5])], 1, 3, { draw: draw({ stop: false }) })), why(lines([{ edges: loop(box(10, 10, 20, 20)), closed: true }], 1)), why(lines(l, 0, -41))]).toEqual([[[0, 'line-more', expect.any(Number), expect.any(Number)]], [[0, 'line-closed', 10, 10]], [[0, 'line-short', 10, 20, 80, 82]]]);
  });
  it('홈과 홈 사이에 얇게 남는 살을 자리와 두께로 말한다. 겹친 홈과 갈라지는 두 홈의 사이는 세지 않는다', () => {
    const thin = (...l: LineDraw['list']): unknown[] => made(jobOf(lines(l)))[0]!.draw!.thin!.map((q) => round(q.t));
    expect([thin(strand([10, 20], [50, 20]), strand([10, 24.3], [50, 24.3])), thin(strand([10, 20], [50, 20]), strand([10, 23.9], [50, 23.9])), thin(strand([10, 20], [50, 20]), strand([10, 30], [50, 30])), thin(strand([20, 20], [50, 20]), strand([20, 20.5], [50, 40]))]).toEqual([expect.arrayContaining([0.3]), [], [], []]);
    // 셋째 홈이 그 사이를 지나면 남는 살이 없다
    expect(thin(strand([10, 20], [50, 20]), strand([10, 24.3], [50, 24.3]), strand([10, 22], [50, 22]))).toEqual([]);
  });
  it('급속이 짧게: 가까운 끝부터 잇고 뒤집어 본다. 그린 차례보다 길어지지 않는다', () => {
    const fast = (l: LineDraw['list']): number => ((c) => c.steps.reduce((q, s, k) => (s.how ? q : q + Math.hypot(s.x - c.steps[k - 1]!.x, s.y - c.steps[k - 1]!.y)), 0))(made(jobOf(lines(l, 0, 0, { floor: -2 })))[0]!);
    // 오른쪽에서 왼쪽으로 그린 빗살 다섯: 오가며 깎으면 사이는 저마다 10
    expect(round(fast([0, 3, 1, 4, 2].map((k) => strand([10 + 10 * k, 60], [10 + 10 * k, 20]))))).toBe(40);
  });
  it('다시 읽은 길이 선을 벗어나거나 모자라면 내지 않는다', () => {
    const l = [strand([20, 20], [60, 20, 0.4], [60, 50])];
    const j = jobOf(lines(l, 1, 0, { enter: 'ramp', draw: draw({ stop: false }) }));
    const ask = (line: Partial<LineDraw>, p: Partial<CraftPart> = {}): CraftJob => jobOf({ ...j.parts[0]!, ...p, draw: { ...j.parts[0]!.draw!, line: { ...j.parts[0]!.draw!.line!, ...line } } });
    expect([said(seen(j)), said(seen(j, j, 'heidenhain')), said(seen(j, ask({ side: -1 }))), said(seen(j, ask({ side: 0 }))), said(seen(j, ask({ more: 1 }))), said(seen(j, ask({ more: -1 }))), said(seen(j, ask({}, { leave: 0.05 }))), said(seen(j, ask({}, { down: 1.5 })))]).toEqual(['ok', 'ok', 'line', 'line', 'line', 'line', 'line', 'step']);
    expect(said(seen(j, ask({ list: [...l, strand([20, 70], [30, 70])] })))).toBe('left');
  });
});

// ───────────────────────── 모따기 ─────────────────────────
const WALL = loop(box(20, 20, 40, 30));
const pocket: Partial<CraftPart> = { kind: 'cavity', tool: { ...MILL, call: '2', dia: 10 }, floor: -5, down: 5, side: 5, draw: draw({ loops: [WALL], stop: false }) };
const chamfer = (d: Partial<CraftDraw>, e: Partial<EdgeDraw> = {}, p: Partial<CraftPart> = {}): Partial<CraftPart> => ({ kind: 'edge', tool: VEE, ...p, draw: draw({ ...d, edge: { wide: 1, lift: 1, avoid: [], done: null, ...e } }) });
const done = { floor: -5, prior: 10 };

describe('도면의 모따기', () => {
  it('공구의 각과 끝 지름에서: 깊이는 폭 ÷ tan(각 ÷ 2), 벽에서 떨어질 거리는 끝의 반지름 + 더 내릴 깊이 × tan(각 ÷ 2)', () => {
    const at = (point: number, tip: number, wide: number, lift: number): number[] => ((q) => [q.deep, q.d, q.reach].map((v) => round(v)))(coneAt({ point, tip }, { wide, lift }));
    expect([at(90, 2, 1, 1), at(90, 0, 0.5, 2), at(60, 2, 1, 1), at(120, 1, 1, 0)]).toEqual([[1, 2, 3], [0.5, 2, 2.5], [round(Math.sqrt(3)), round(1 + Math.tan(Math.PI / 6)), round(2 + Math.tan(Math.PI / 6))], [round(1 / Math.sqrt(3)), 0.5, 1.5]]);
  });
  it('앞 공구가 남긴 둥근 귀를 따라 돈다: 도면의 뾰족한 귀로 가지 않아 공구의 끝이 살에 박히지 않는다', () => {
    const j = jobOf(pocket, chamfer({ loops: [WALL] }));
    const c = made(j)[1]!;
    const way = c.steps.filter((s) => s.how === 2);
    // 공구 끝은 −1 − 1, 길은 벽에서 2, 귀는 앞 공구의 반지름 5에서 2를 뺀 3으로 돈다
    expect([c.low, c.reach, Math.min(...way.map((s) => round(s.x))), Math.max(...way.map((s) => round(s.x))), c.draw!.wall.filter((e) => e.r).map((e) => round(e.r, 100)), c.draw!.left]).toEqual([-2, 3, 22, 58, [3, 3, 3, 3], []]);
    const s = seen(j);
    expect(s.ok && s.facts[1]!.size.map((v) => round(v, 100))).toEqual([1, 1]);
    // 들어가는 자리에서는 날이 모서리에서 벗어나 있다: 벽에서 3
    expect([round(c.x - 20, 100) >= 3 && round(60 - c.x, 100) >= 3 && round(c.y - 20, 100) >= 3 && round(50 - c.y, 100) >= 3, said(seen(j, j, 'heidenhain'))]).toEqual([true, 'ok']);
  });
  it('654차: 이미 깎은 벽의 윗면은 그 벽의 곁에서 본다. 다른 데를 판 포켓의 바닥으로 내려가지 않고, 벽의 곁을 통째로 깎은 포켓이면 그 바닥이다', () => {
    const shallow = (b: readonly (readonly [number, number])[]): Partial<CraftPart> => ({ ...pocket, floor: -1.5, down: 2, draw: draw({ loops: [loop(b)], stop: false }) });
    const low = (...first: Partial<CraftPart>[]): number[] => ((c) => [round(c.top), round(c.low!)])(made(jobOf(...first, chamfer({ loops: [WALL] }, { done }))).at(-1)!);
    expect([low(), low(shallow(box(70, 20, 20, 30))), low(shallow(box(14, 14, 52, 42)))]).toEqual([[0, -2], [0, -2], [-1.5, -3.5]]);
  });
  it('모따기 공구가 다 들어가지 못하는 귀는 모자란 폭을 말한다: 직각의 귀에서 거리 2의 0.414배', () => {
    const tight = { done: { floor: -5, prior: 0.02 } };
    expect(why(chamfer({ loops: [WALL] }, tight))).toEqual([[0, 'edge-left', 4, expect.any(Number), expect.any(Number), expect.any(Number)]]);
    const c = made(jobOf(chamfer({ loops: [WALL], stop: false }, tight)))[0]!;
    expect([c.draw!.left.map((q) => round(q.t, 100)), said(seen(jobOf(chamfer({ loops: [WALL], stop: false }, tight))))]).toEqual([Array(4).fill(round(1.99 * (Math.SQRT2 - 1), 100)), 'ok']);
  });
  it('박히거나 닿는 것은 짓지 않고 자리를 말한다: 앞의 가공이 깎지 않은 살 · 바닥 · 섬 · 모자란 날 · 뾰족한 끝', () => {
    const isle = loop(box(24.5, 30, 6, 6));
    const first = (r: unknown): unknown => (Array.isArray(r) ? (r as unknown[][])[0]!.slice(0, 2) : r);
    expect([
      // 차례가 뒤바뀜 · 옆에 살을 남김 · 포켓이 얕아 끝이 바닥에 박힘
      first(why(chamfer({ loops: [WALL] }), pocket)),
      first(why({ ...pocket, leave: 0.2 }, chamfer({ loops: [WALL] }))),
      first(why({ ...pocket, floor: -1.5 }, chamfer({ loops: [WALL] }))),
      // 벽에서 4.5 떨어진 섬: 공구의 가운데는 벽에서 2, 섬까지 2.5인데 윗면에서 날은 3까지 뻗는다
      why(chamfer({ loops: [WALL] }, { done, avoid: [isle] })),
      first(why({ ...pocket, side: 2, tool: MILL, draw: draw({ loops: [WALL], islands: [isle], stop: false }) }, chamfer({ loops: [WALL] }))),
      why(chamfer({ loops: [WALL] }, { done: { floor: -2, prior: 10 } })),
      why(chamfer({ loops: [WALL] }, { done, wide: 3.5 })),
      why(chamfer({ loops: [WALL] }, { done, lift: 0 }, { tool: { ...VEE, cone: { point: 90, tip: 0 } } })),
      why(chamfer({ loops: [loop(box(20, 20, 3.9, 30))] }, { done: { floor: -5, prior: 3 } })),
      why({ ...pocket, tool: { ...VEE, cone: null } }, chamfer({ loops: [WALL] })),
    ]).toEqual([[0, 'edge-solid'], [1, 'edge-solid'], [1, 'edge-solid'], [[0, 'edge-hit', expect.any(Number), expect.any(Number)]], [1, 'edge-solid'], [[0, 'edge-floor', -2, -2]], [[0, 'edge-dia', 11, 10]], [[0, 'edge-point']], [[0, 'edge-tight', expect.any(Number), expect.any(Number), 4]], expect.arrayContaining([[1, 'shape-tool']])]);
    // 섬도 함께 고르면 섬의 모서리까지 2가 있으면 된다
    const both = jobOf({ ...pocket, side: 2, tool: MILL, draw: draw({ loops: [WALL], islands: [isle], stop: false }) }, chamfer({ loops: [WALL], islands: [isle] }));
    expect([made(both)[1]!.draw!.dives, said(seen(both))]).toEqual([2, 'ok']);
  });
  it('앞 공구가 지나지 못한 목에는 모서리가 없다: 섬과 벽 사이에 남은 살을 따라 돌고, 목의 자리를 말한다', () => {
    // 벽에서 6 떨어진 섬: 지름 10은 그 사이를 지나지 못한다
    const isle = loop(box(26, 31, 8, 8));
    const both = (stop: boolean): Partial<CraftPart>[] => [{ ...pocket, draw: draw({ loops: [WALL], islands: [isle], stop: false }) }, chamfer({ loops: [WALL], islands: [isle], stop })];
    const c = made(jobOf(...both(false)))[1]!;
    expect([c.draw!.left.every((q) => q.neck), c.draw!.left.some((q) => q.x === 20 && q.y > 28 && q.y < 42), said(seen(jobOf(...both(false)))), (why(...both(true)) as unknown[][])[0]!.slice(0, 2)]).toEqual([true, true, 'ok', [1, 'edge-left']]);
    // 네 쪽이 모두 좁아 한 번도 닿지 못한 섬
    const shut = loop(box(26, 26, 28, 18));
    expect((why({ ...pocket, kind: 'round', draw: null, x: 80, y: 20, w: 20, r: 0 }, chamfer({ loops: [WALL], islands: [shut] })) as unknown[][])[0]!.slice(0, 2)).toEqual([1, 'edge-solid']);
  });
  it('652차: 남은 살에 둘레가 온통 묻힌 섬이 있어도 나머지의 모따기는 짓고, 그 섬의 자리를 말한다', () => {
    // 벽의 귀와 ㄱ자 섬 사이(틈 3 ~ 4)에 든 작은 섬: 지름 10은 어느 쪽으로도 닿지 못한다
    const [hook, small] = [loop([[30, 22], [34, 22], [34, 34], [22, 34], [22, 30], [30, 30]]), loop(box(24, 24, 3, 3))];
    const both = (stop: boolean): Partial<CraftPart>[] => [{ ...pocket, draw: draw({ loops: [WALL], islands: [hook, small], stop: false }) }, chamfer({ loops: [WALL], islands: [hook, small], stop })];
    const c = made(jobOf(...both(false)))[1]!;
    const alone = c.draw!.left.filter((q) => q.alone);
    expect([alone.length, alone.every((q) => q.x >= 24 && q.x <= 27 && q.y >= 24 && q.y <= 27), c.draw!.rim!.some((e) => e.ax > 23.9 && e.ax < 27.1 && e.ay > 23.9 && e.ay < 27.1), said(seen(jobOf(...both(false)))), (why(...both(true)) as unknown[][])[0]!.slice(0, 2)]).toEqual([1, true, false, 'ok', [1, 'edge-left']]);
  });
  it('654차: 목에 남은 살은 그 포켓 안을 지난 공구에서만 잰다: 부품 너머 바깥 둘레를 돈 길까지 재지 않고, 폭이 공구와 꼭 같은 끝은 지나간 것으로 본다', () => {
    // 20 ~ 30의 네모에서 폭 3.99의 목(30 ~ 50)을 지나 꼭 4인 끝(50 ~ 56). 공구의 가운데는 목의 어귀에서 귀까지 2가 되는 데(√(4 − 1.99²) = 0.2 앞)까지 온다
    const pocket = loop([[20, 20], [56, 20], [56, 24], [50, 24], [50, 23.99], [30, 23.99], [30, 30], [20, 30]]);
    const outer = loop(box(10, 14, 60, 30));
    const all = jobOf({ kind: 'outline', draw: draw({ loops: [outer], stop: false }) }, { kind: 'cavity', draw: draw({ loops: [pocket], stop: false }) }, { kind: 'edge', tool: VEE, draw: draw({ loops: [pocket], islands: [outer], stop: false, edge: { wide: 0.5, lift: 0.5, avoid: [], done: null } }) });
    const [, cavity, edge] = made(all);
    const thick = Math.hypot(10 + Math.sqrt(4 - 1.99 ** 2), 2) - 2;
    expect([cavity, edge].map((c) => c!.draw!.left.filter((q) => q.neck && Math.abs(q.x - 40) < 0.1).map((q) => round(q.t, 100)))).toEqual([[round(thick, 100)], [round(thick, 100), round(thick, 100)]]);
    expect(Math.max(...edge!.draw!.left.map((q) => q.t))).toBeCloseTo(thick, 2);
  });
  it('목의 양쪽에서 들어온 공구의 원이 겹치면 섬은 둘로 떨어져 있다: 저마다의 모서리를 돈다', () => {
    const isles = [31, 38].map((y) => loop(box(39.5, y, 1, 2)));
    const job = jobOf({ ...pocket, draw: draw({ loops: [WALL], islands: isles, stop: false }) }, chamfer({ loops: [], islands: isles, stop: false }, { wide: 0.2, lift: 0.2 }));
    const rim = made(job)[1]!.draw!.rim!;
    // 5 떨어진 두 섬 사이의 한가운데에는 모서리가 없다
    expect([rim.every((e) => Math.abs(e.ay - 35.5) > 1), rim.some((e) => e.ay < 35.5), rim.some((e) => e.ay > 35.5), said(seen(job))]).toEqual([true, true, true, 'ok']);
  });
  it('붙임살을 남긴 둘레의 모따기: 공구의 끝이 붙임살보다 낮으면 짓지 않는다', () => {
    const ring = (height: number): Partial<CraftPart> => ({ tool: { ...MILL, call: '2', dia: 8 }, floor: -10, down: 10, draw: draw({ loops: [WALL], whole: false, tabs: { at: [0.1], width: 4, height } }) });
    expect([why(ring(7.9), chamfer({ islands: [WALL] })), (why(ring(8.5), chamfer({ islands: [WALL] })) as unknown[][])[0]!.slice(0, 2)]).toEqual(['ok', [1, 'edge-solid']]);
  });
  it('윗면을 깎은 뒤에는 그 높이에서 잰다. 이미 깎아 둔 부품이면 넣은 높이를 믿는다', () => {
    const j = jobOf({ kind: 'face', tool: { ...MILL, call: '2', dia: 10 }, floor: -1, side: 6 }, pocket, chamfer({ loops: [WALL] }));
    // 큰 포켓(바닥 −5) 안의 작은 포켓: 모서리는 −5에 있고, 지름 10의 몸은 큰 포켓의 벽에서 5보다 멀어야 한다
    const inner = (x: number): Partial<CraftPart>[] => [pocket, { ...pocket, tool: MILL, side: 2, floor: -9, draw: draw({ loops: [loop(box(x, 28, 14, 14))], stop: false }) }, chamfer({ loops: [loop(box(x, 28, 14, 14))] })];
    expect([made(jobOf(...inner(33)))[2]!.low, said(seen(jobOf(...inner(33)))), (why(...inner(22.5)) as unknown[][])[0]!.slice(0, 2)]).toEqual([-7, 'ok', [2, 'edge-solid']]);
    // 높이가 다른 두 모서리를 함께 고르면 작은 포켓의 것은 허공이다
    expect((why(...inner(33).slice(0, 2), chamfer({ loops: [WALL, loop(box(33, 28, 14, 14))] })) as unknown[][])[0]!.slice(0, 2)).toEqual([2, 'edge-gone']);
    expect([made(j)[2]!.low, said(seen(j)), made(jobOf(chamfer({ loops: [WALL] }, { done }, { top: -2 })))[0]!.low]).toEqual([-3, 'ok', -4]);
  });
  it('양쪽에서 모따기를 내어 윗면이 없어지는 벽과, 모서리가 소재의 옆에 가까운 데를 두께와 함께 말한다', () => {
    const thin = (...loops: Edge[][]): unknown[] => made(jobOf(chamfer({ loops }, { done })))[0]!.draw!.thin!.map((q) => round(q.t));
    expect([thin(WALL, loop(box(61.5, 20, 20, 30))), thin(WALL, loop(box(62.1, 20, 20, 30))), thin(loop(box(0.6, 20, 40, 30)))]).toEqual([expect.arrayContaining([1.5]), [], expect.arrayContaining([0.6])]);
    // 벽이 폭보다 얇아도 다시 재기는 저쪽의 빈 데를 살로 보지 않는다
    expect(said(seen(jobOf(chamfer({ loops: [WALL, loop(box(61.4, 20, 20, 30))] }, { done, wide: 1.5, lift: 0.5 }))))).toBe('ok');
  });
  it('다시 읽어 기운 면의 높이를 견준다: 폭 · 각 · 끝 지름 · 더 내릴 깊이가 조금만 달라도 내지 않는다', () => {
    const j = jobOf(chamfer({ loops: [WALL] }, { done }));
    const ask = (e: Partial<EdgeDraw>, cone = VEE.cone): CraftJob => jobOf(chamfer({ loops: [WALL] }, { done, ...e }, { tool: { ...VEE, cone } }));
    expect([said(seen(j)), said(seen(j, ask({ wide: 1.02 }))), said(seen(j, ask({ lift: 1.02, wide: 0.98 }))), said(seen(j, ask({}, { point: 91, tip: 2 }))), said(seen(j, ask({}, { point: 90, tip: 2.05 })))]).toEqual(['ok', 'deep', 'over', 'over', 'over']);
    // 안과 밖을 바꿔 넣은 것
    expect(said(seen(j, jobOf(chamfer({ islands: [WALL] }, { done }))))).toBe('over');
  });
  it('651차: 한 층의 깊이를 넘지 않게 나누고 마지막 층은 넣은 만큼만. 층마다 같은 길을 높이만 낮춰 돌고, 먹는 두께는 깊이 × sin(각 ÷ 2)이다', () => {
    // 폭 3 · 90도면 깊이 3: 마지막 0.2를 빼고 2.8을 셋으로. 공구 끝은 더 내릴 깊이 1만큼 아래다
    const deep = { done, wide: 3, down: 1, last: 0.2 };
    const j = jobOf(chamfer({ loops: [WALL] }, deep));
    const [c] = made(j);
    const level = (z: number): string[] => c!.steps.filter((s) => s.how === 2 && Math.abs(s.z - z) < 1e-9).map((s) => `${round(s.x)} ${round(s.y)}`);
    const zs = [2.8 / 3, 5.6 / 3, 2.8, 3].map((v) => -v - 1);
    const s = seen(j);
    expect([c!.layers, round(c!.deep), zs.map((z) => level(z).length > 4), zs.every((z) => level(zs[3]!).every((q) => level(z).includes(q))), s.ok && s.facts[0]!.bites!.map((v) => round(v))]).toEqual([4, round(2.8 / 3), [true, true, true, true], true, [2.8 / 3, 2.8 / 3, 2.8 / 3, 0.2].map((v) => round(v * Math.SQRT1_2))]);
    // 나누지 않으면 한 층이고, 마지막 층이 한 층보다 깊으면 짓지 않는다. 층 하나를 빠뜨리거나 더 깊은 한도로 견주면 걸린다
    const layers = (e: Partial<EdgeDraw>): number => made(jobOf(chamfer({ loops: [WALL] }, { done, wide: 3, ...e })))[0]!.layers;
    expect([layers({}), layers({ down: 3 }), layers({ last: 0.2 }), layers({ down: 0.5 }), why(chamfer({ loops: [WALL] }, { ...deep, last: 1.2 })), said(seen(j, jobOf(chamfer({ loops: [WALL] }, { ...deep, down: 0.9 })))), said(seen(j, jobOf(chamfer({ loops: [WALL] }, { ...deep, last: 0.1 }))))]).toEqual([1, 1, 2, 6, [[0, 'edge-last', 1.2, 1]], 'step', 'step']);
  });
  it('공구의 각을 글에 적고 깎기 탭이 읽는다', () => {
    const t = writeCraft(jobOf(chamfer({ loops: [WALL] }, { done }, { tool: { ...VEE, cone: { point: 60, tip: 2 } } })), made(jobOf(chamfer({ loops: [WALL] }, { done }, { tool: { ...VEE, cone: { point: 60, tip: 2 } } }))), head('haas')).text;
    const nc = parseForView('a.nc', new TextEncoder().encode(t), { dialect: 'haas', lathe: false } as never).nc!;
    expect([/T3 M6 \(T3 D10 CHAMFER MILL TIP=60 FLAT=2\)/.test(t), t.includes(`(1 CHAMFER FROM DRAWING Z${round(-Math.sqrt(3) - 1, 1e3)})`), nc.tools[0]!.diameter]).toEqual([true, true, 10]);
    expect([toolKindFromText('D10 CHAMFER MILL TIP=60 FLAT=2'), toolKindFromText('D10 CHAMFER MILL'), toolKindFromText('DRILL TIP=140'), toolKindFromText('CHAMFER TIP=900')]).toEqual([{ kind: 'drill', angle: 60, tip: 2 }, { kind: 'drill', angle: 90 }, { kind: 'drill', angle: 140 }, { kind: 'drill', angle: 90 }]);
  });
});

describe('떨어진 것에 닿는 차례', () => {
  const ring = (l: readonly Pt[], more: Partial<CraftDraw> = {}, p: Partial<CraftPart> = {}): Partial<CraftPart> => ({ floor: -10, down: 10, ...p, draw: draw({ loops: [loop(l)], whole: false, stop: false, ...more }) });
  const told = (...parts: Partial<CraftPart>[]): unknown[] => run(partedBy(jobOf(...parts), made(jobOf(...parts)))).map((q) => [q.part + 1, q.what, q.after.map((k) => k + 1), q.tab]);
  const [A, B] = [box(10, 10, 30, 30), (x: number): [number, number][] => box(x, 10, 30, 30)];
  const hole = (x: number): Partial<CraftPart> => ({ kind: 'marks', floor: -12, draw: draw({ spots: [[x, 25]] }) });
  it('한 판에서 부품 여럿을 하나씩 자를 때: 곁을 지나면 말하지 않고, 스치거나 겹치거나 안에 들면 말한다', () => {
    // 지름 4: 부품 사이가 4보다 넓으면 곁을 지나고, 꼭 4면 먼저 떨어진 부품을 스친다
    expect([told(ring(A), ring(B(44.1)), ring(B(78.5).map(([x, y]) => [x - 30, y + 35]))), told(ring(A), ring(B(44))), told(ring(A), ring(B(43.9))), told(ring(A), hole(25)), told(ring(A), hole(41.9)), told(ring(A), hole(42.1))]).toEqual([
      [[1, 'part', [], true], [2, 'part', [], true], [3, 'part', [], true]],
      [[1, 'part', [2], true], [2, 'part', [], true]],
      [[1, 'part', [2], true], [2, 'part', [], true]],
      [[1, 'part', [2], true]],
      [[1, 'part', [2], true]],
      [[1, 'part', [], true]],
    ]);
    // 남길 살까지가 부품이다: 0.3을 남기고 자른 것을 다시 다듬으면 닿는다
    expect(told(ring(A, {}, { leave: 0.3 }), ring(A))).toEqual([[1, 'part', [2], true], [2, 'part', [], true]]);
  });
  it('창을 한 줄로 도려낸 가운데의 조각과, 포켓이 떼어 낸 섬도 본다. 폭이 좁아 조각이 없으면 세지 않는다', () => {
    const slug = (l: readonly Pt[], p: Partial<CraftPart> = {}): Partial<CraftPart> => ({ ...ring(l, {}, p), kind: 'cavity' });
    const isle = loop(box(20, 20, 10, 10));
    // 지름 4의 길은 벽에서 4까지를 깎는다
    expect([told(slug(A), hole(25)), told(slug(A), hole(11.9)), told(slug(box(10, 10, 30, 7)), hole(38)), told({ ...ring(A, { whole: true, islands: [isle] }), kind: 'cavity' }, hole(25), hole(14))]).toEqual([[[1, 'slug', [2], true]], [[1, 'slug', [], true]], [], [[1, 'isle', [2], false]]]);
  });
  it('끝까지 깎은 선은 소재를 가를 때만: 두 옆으로 나가거나, 닫혔거나, 앞의 것과 두 번 만나면 뒤의 가공을 모두 센다', () => {
    const cut = (...l: LineDraw['list']): Partial<CraftPart> => lines(l, 0, 0, { floor: -10, down: 10 });
    const across = strand([-5, 40], [105, 40]);
    const notch = strand([20, -5], [20, 30]);
    expect([told(cut(across), hole(25)), told(cut(notch), hole(50)), told(cut(notch), cut(strand([10, 10], [60, 10], [60, -5])), hole(80)), told(cut({ edges: loop(A), closed: true })), told(lines([across], 0, 0, { floor: -9 }), hole(25))]).toEqual([[[1, 'piece', [2], false]], [], [[2, 'piece', [3], false]], [[1, 'piece', [], false]], []]);
  });
});

it('모따기 공구에서 그은 선이 두 토막의 이음점을 꼭 지나도 모서리의 저쪽을 살로 잘못 보지 않는다(658차)', () => {
  // 인치로 그린 둥근 네모 둘(포켓과 섬). 곧은 변과 둥근 귀의 이음점을 꼭 지나는 선이 어느 쪽과도 만나지 않는다고 나와, 지을 수 있는 모따기를 「박힌다」며 그쳤다
  const q = Math.tan(Math.PI / 8);
  const ring = (...l: (readonly [number, number])[]): Edge[] => l.map((_, k) => segEdge(seg(l.map(([x, y], i): Pt => [x, y, i % 2 ? 0 : q]), k)));
  const pocket = ring([0.708661422, 0.818897639], [0.897637793, 0.629921262], [1.622047248, 0.629921259], [1.811023618, 0.818897641], [1.811023622, 1.307086618], [1.62204724, 1.496062988], [0.897637794, 1.496062989], [0.708661416, 1.307086619]);
  const isle = ring([1.518363134, 0.849354715], [1.586638301, 0.917629882], [1.586638298, 0.995946816], [1.518363132, 1.064221988], [1.503190869, 1.064221987], [1.434915701, 0.995946815], [1.434915704, 0.91762988], [1.503190871, 0.849354713]);
  const shape = { loops: [pocket], islands: [isle], stop: false };
  const parts: Partial<CraftPart>[] = [
    { kind: 'cavity', tool: { ...MILL, dia: 0.2362 }, floor: -0.1181, down: 0.1181, side: 0.1181, draw: draw(shape) },
    { kind: 'edge', tool: { ...VEE, dia: 0.3937, cone: { point: 120, tip: 0.0787 } }, draw: draw({ ...shape, edge: { wide: 0.0197, lift: 0.0591, avoid: [], done: null } }) },
  ];
  const r = run(makeCraft({ ...jobOf(...parts), stock: { x: 2.5, y: 2.1, top: 0, bottom: -0.3 }, safe: 1, gap: 0.04, clear: 0.08, mm: 25.4 }));
  expect(r.ok ? 'ok' : r.whys.map((w) => w.text)).toBe('ok');
});
it('되돌아간 선을 뒤집어도 같은 토막이다', () => {
  const l = strand([0, 0], [10, 0, 0.5], [10, 10]).edges;
  expect(reversed(reversed(l)).map((e) => [e.ax, e.ay, round(e.sweep)])).toEqual(l.map((e) => [e.ax, e.ay, round(e.sweep)]));
});
