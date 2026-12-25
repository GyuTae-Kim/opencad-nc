/**
 * 592차: 뒤집어 두 번 물려 깎는 부품을 목표 모양(STL)과 견준다(순수 셈). 첫째 쪽은 위에서, 둘째 쪽은 아래에서 깎는 프로그램이다.
 * 597차: 쪽마다 프로그램이 여럿일 수 있다(ShapeSide.under). 같은 쪽의 것들은 한 높이 지도에 차례로 깎는다 — 높이는 가장 낮은 것만 남으므로 위 → 아래 → 위로 물려도 두 쪽의 셈 그대로다.
 *
 * 두 쪽을 한 격자(첫째 쪽의 X · Y · Z)에서 깎는다. 아래에서 깎는 쪽과 아래에서 본 목표 모양은 Z의 부호만 뒤집은 자리(w = −z)에서 셈하므로, 높이 지도 · 살핌 점 · 위아래 띠는 shape.ts의 것을 그대로 쓴다.
 * 자리 하나에 남은 살은 [−h2, h1](h1 = 위에서 깎인 높이, h2 = 아래에서 깎인 w), 목표는 [−g2, g1]이다.
 *
 * | 자리 | 말하는 것 | 조건 |
 * |---|---|---|
 * | 목표가 있는 곳 | 위쪽에 남은 살 | h1 − max(g1, −h2) > T |
 * | | 아래쪽에 남은 살 | h2 − max(g2, −h1) > T |
 * | | 위에서 파먹은 곳 | g1 − max(h1, −g2) > T |
 * | | 아래에서 파먹은 곳 | g2 − max(h2, −g1) > T |
 * | 목표가 없는 곳 | 뚫을 곳에 남은 살 | h1 + h2 > T |
 * | | 얇은 막(모르는 것으로 센다) | 0 < h1 + h2 ≤ T |
 *
 * 높이마다 확실한 쪽의 띠를 쓴다: 남은 살은 프로그램의 아래 띠와 목표의 위 띠, 파먹은 곳은 그 반대. max의 둘째 값은 반대쪽에서 이미 없앤 것을 두 번 세지 않게 한다 —
 * 두 쪽에서 반씩 뚫은 구멍은 h1 + h2 ≤ 0이라 남은 살이 없다. 두 프로그램이 같은 살을 파먹었으면 줄마다 제 몫을 적고, 합에서는 한 번만 센다.
 *
 * 떼어 낸 틀: 뚫을 곳에 남은 살 가운데 소재 끝까지 이어지고 부품에 닿지 않은 것. 부품의 세로 벽 바로 밖의 점(goalPoints의 wall)이 하나라도 걸렸거나, 세로 벽이 없는 칸에 부품과 함께 있으면 닿은 것으로 본다.
 *
 * 위에서도 아래에서도 보이지 않는 면(옆 구멍, 옆에서 판 홈): 세로줄에서 살과 살 사이가 빈 곳(target.ts pointVoids). 마디 · 살핌 점 · 삼각형의 가운데에서 재고, 걸린 점은 옆으로 T/2 안의 여덟 자리에서도 비었을 때만 센다 —
 * 세로 벽의 반올림이 만든 1e-6의 틈은 면이 아니다.
 *
 * 599차: 셈을 준비(prepare)와 판정(judge)으로 나눠, 옆에서 깎는 물림이 있으면 축마다 이 셈을 한 번씩 한다(sides.ts). 그때는 남은 살의 토막에서 다른 축의 물림이 비운 몫과 다른 축이 맡은 몫을 뺀다(Cross).
 *
 * 일의 크기(이동은 두 쪽의 것을 모두 더한 수): shape.ts와 같은 깎기 두 번, 목표 모양 훑기 마디와 점에서 두 번씩(603차: 두 쪽을 함께 가운데에서 한 번, 답이 달라질 수 있는 자리만 둘레까지 한 번)과 빈 곳 훑기 두 번(걸린 점이 있으면 여덟 번 더). 옆 물림이 있으면 기운 면이 많은 부품에서만 마디를 아홉 번.
 * 기억은 마디마다 높이 여덟, 점마다 높이 여덟, 목표 모양의 삼각형마다 72바이트(262,144개까지 — target.ts kept).
 */
import { FACE, LEFT, ON, WALL, flood, splitFrames, type Split } from './frame';
import { HeightGrid, MARK_HOLE, MARK_LESS, MARK_MORE, type GridSpec } from './grid';
import type { Keep } from './keep';
import { DENSE, Points, RIM, Spread, bySize, closer, credit, cutView, cutter, emptyPlace, farFrom, goalAt, highest, listed, markCells, nodeAt, nodeBands, nodesOf, reachTo, roomOf, runner, scatter, sinker, spotsOf, walk, widenAt, type Bands, type Runner, type ShapeInput, type ShapeOutput, type ShapePlace, type ShapeResult, type ViewOf } from './shape';
import { SpotMap, type Spot } from './side-paint';
import { Grow, midPoints, peakOf, pointHeights, pointVoids, kept, reachOf, ringOf, turned, upturned, type Goal, type Near, type Stl } from './target';

/** 다른 것의 갈래(비트): 위쪽 · 아래쪽 · 뚫을 곳에 남은 살, 위에서 · 아래에서 파먹은 곳 */
const KINDS = [
  { more: true, side: 0 },
  { more: true, side: 1 },
  { more: true, side: 2 },
  { more: false, side: 0 },
  { more: false, side: 1 },
] as const;
const THROUGH = 4;

/** 갈래 k의 두 높이(프로그램 → 목표, 격자의 Z)를 pair에 적고 그 차이를 돌려준다. h = 프로그램, g = 목표의 높이(둘째 쪽은 w) */
const pair: [number, number] = [0, 0];
function gap(k: number, h1: number, h2: number, g1: number, g2: number): number {
  let [a, b] = [h1, -h2];
  if (k === 0) b = Math.max(g1, -h2);
  else if (k === 1) [a, b] = [-h2, -Math.max(g2, -h1)];
  else if (k === 3) [a, b] = [Math.max(h1, -g2), g1];
  else if (k === 4) [a, b] = [-Math.max(h2, -g1), -g2];
  pair[0] = a;
  pair[1] = b;
  // 위쪽의 남은 살 · 뚫을 곳 · 아래에서 파먹은 곳은 앞의 것이 높다
  return k === 0 || k === 2 || k === 4 ? a - b : b - a;
}

/** 599차: 물림이 보는 축(격자의 좌표에서 X = 0 · Y = 1 · Z = 2). 축 a의 셈은 u = (a + 1)째 · v = (a + 2)째 · w = a째 좌표로 한다 */
export type Axis = 0 | 1 | 2;

/** 599차: 옆에서 깎는 물림이 있을 때 남은 살의 토막들에서 뺄 것(sides.ts). 토막은 그 축의 (u, v)에서 lo < w < hi */
export interface Cross {
  /** 그 축에서 물림이 깎는 쪽(+ · −). 깎지 않는 쪽에서 본 것은 말하지 않는다 */
  used(a: Axis): readonly [boolean, boolean];
  /** 이 축이 맡고 아무도 비우지 않은 가장 긴 토막으로 lo · hi를 좁힌다(없으면 NaN). film = 허용치보다 얇은 막 */
  trim(a: Axis, q: Bars): Generator<number>;
  /** 그 토막에서 셈할 길이를 len에, 남은 것이 있으면 some에 1 */
  weigh(a: Axis, q: Bars, len: Float64Array, some: Uint8Array): Generator<number>;
  /** 자리마다 하나뿐인 점에서 가장 긴 토막을 촘촘히 */
  measure(a: Axis, q: Bars): Generator<number>;
  /** 파먹은 토막 가운데 살의 길이를 len에. 돌려주는 것은 앞 축(Z · X · Y의 차례)의 줄에서 이미 센 길이의 합 */
  bite(a: Axis, q: Bars, len: Float64Array): Generator<number, number>;
  /** 다른 축에서만 걸린, 칸보다 얇은 남은 살(이 축의 u · v · w와 KINDS의 갈래) */
  extra(a: Axis): readonly [number, number, number, 0 | 1 | 2][];
  /** 이 축의 물림이 적히지 않은 자리에 다른 축의 물림을 */
  name(a: Axis, places: readonly ShapePlace[]): Generator<number>;
}
/** 토막들 */
export interface Bars {
  n: number;
  u: Float64Array;
  v: Float64Array;
  lo: Float64Array;
  hi: Float64Array;
  /** KINDS의 갈래 */
  kind: ArrayLike<number>;
}
class BarList {
  private readonly all = [0, 1, 2, 3, 4].map(() => new Grow(new Float64Array(1024)));
  /** 토막의 번호 */
  add(u: number, v: number, a: number, b: number, kind: number): number {
    const [us, vs, los, his, kinds] = this.all;
    us!.push(u);
    vs!.push(v);
    los!.push(Math.min(a, b));
    his!.push(Math.max(a, b));
    kinds!.push(kind);
    return us!.n - 1;
  }
  done(): Bars {
    const { n } = this.all[0]!;
    const [u, v, lo, hi, kind] = this.all.map((g) => g.a.subarray(0, n)) as [Float64Array, Float64Array, Float64Array, Float64Array, Float64Array];
    return { n, u, v, lo, hi, kind };
  }
}

/** 한 축의 두 쪽을 끝까지 깎아 둔 것 */
export interface Pair {
  axis: Axis;
  spec: GridSpec;
  /** 쪽마다의 격자(아래는 w의 부호를 뒤집은 것)와 목표 모양, 그쪽에서 깎는 프로그램들 */
  views: readonly [{ spec: GridSpec; goal: Goal }, { spec: GridSpec; goal: Goal }];
  lists: [number[], number[]];
  turns: Runner;
  tol: number;
  /** 살핌 점의 간격, 점들, 점마다 부품의 벽에 붙었나(frame.ts WALL · FACE) */
  every: number;
  pts: Points;
  walls: Uint8Array;
  /** 마디 · 점의 높이: 쪽마다 위 띠와 아래 띠 */
  grids: HeightGrid[];
  at: Float32Array[];
  want2: Float32Array[];
  zs: Float32Array[];
  zg: Float32Array[];
  rapid: [number, number][];
  /** 마디의 띠도 답이 달라질 수 있는 데에서만 둘레까지 쟀다 */
  plain: boolean;
  /** 자리마다 어느 물림의 것인지 적는다(who = 파먹기 시작한 이동도) */
  many: boolean;
  who?: boolean;
  /** 606차: shape.ts ShapeInput의 few, 자리마다의 물림을 적지 않나 */
  few: boolean;
  bare: boolean;
}

/** 두 쪽을 끝까지 깎아 견준다. 쉴 때마다 진행(0~1)을 준다 */
export function* compareFlip(ask: ShapeInput, stl: Stl, keep?: Keep): Generator<number, ShapeOutput> {
  const input = keep ? { ...ask, sides: keep.own(ask.sides) } : ask;
  const p = yield* prepare(input, keep?.goalOf(stl, input.goal!.m) ?? kept({ stl, m: input.goal!.m }), input.spec, 2, keep);
  const { grids, result } = yield* judge(p, null);
  const hidden = input.goal!.whole && ask.skip !== 'mesh' ? yield* voids(p.views[0].goal, p.spec, p.pts, p.tol) : undefined;
  return { grid: grids[0]!, under: grids[1]!, result: { ...result, ...(hidden ? { hidden } : {}) } };
}

/**
 * 600차: 가운데에서만 잰 띠(g = 쪽마다 위 띠와 아래 띠)를, 둘레 여덟 자리까지 재야 답이 정해지는 자리에서만 넓힌다(of = 넓힐 쪽).
 * 둘레까지 재면 위 띠는 오르기만 하고 아래 띠는 내리기만 하므로, 가운데로 재어 두 쪽에 모두 목표가 있고 어느 갈래로도 T 넘게 다르지 않으면 둘레까지 재어도 다르지 않다(kindsOf).
 * 다른 자리에서는 judge가 읽는 값이 모두 전과 같다 — 답은 같고 목표 모양을 훑는 수만 준다. 603차: 둘레가 가운데와 다를 수 있는 자리(near)만 본다
 */
function* widenBands(views: Pair['views'], tol: number, ring: readonly (readonly [number, number])[], near: Uint8Array, xy: (k: number) => [number, number], h: Bands, g: Bands, of: readonly (0 | 1)[]): Generator<number> {
  const [b1, b2] = views.map((v) => Math.fround(v.spec.bottom)) as [number, number];
  const [h1, h2, h3, h4] = h as [Float32Array, Float32Array, Float32Array, Float32Array];
  const [up1, low1, up2, low2] = g as [Float32Array, Float32Array, Float32Array, Float32Array];
  const ask = near.slice();
  for (let k = 0; k < ask.length; k++) {
    if (!ask[k]) continue;
    const [g1, g2] = [up1[k]!, up2[k]!];
    // 한쪽은 이미 둘레까지 잰 것이고 그쪽에서 목표가 없다
    if (of.length < 2 && !(of[0] ? g1 > b1 : g2 > b2)) ask[k] = 0;
    else if (g1 > b1 && g2 > b2 && !(gap(0, h2[k]!, h4[k]!, g1, g2) > tol || gap(1, h2[k]!, h4[k]!, g1, g2) > tol || low1[k]! - h1[k]! > tol || low2[k]! - h3[k]! > tol)) ask[k] = 0;
  }
  const list = listed(ask);
  yield* widenAt(views, of, ring, list, list.length, xy, g);
}

/** 축 a의 두 쪽을 끝까지 깎고 목표 모양을 두 쪽에서 본다(whole = 격자의 X · Y · Z로 본 목표 모양, spec = 그 축의 격자). 604차: 물림들과 목표 모양이 모두 그대로인 축은 간직한 것을 준다 */
export function* prepare(input: ShapeInput, whole: Goal, spec: GridSpec, axis: Axis, keep?: Keep): Generator<number, Pair> {
  const { tol, sides } = input;
  const e = tol / 2;
  // 아래에서 본 격자와 목표 모양
  const below: GridSpec = { ...spec, top: -spec.bottom, bottom: -spec.top };
  const goal = turned(whole, axis);
  const under = upturned(goal);
  const views = [
    { spec, goal },
    { spec: below, goal: under },
  ] as const;
  const turns = runner(sides, tol, e);
  const { all, step, none } = turns;
  /** 쪽마다 그쪽에서 깎는 프로그램들 */
  const lists = [false, true].map((under) => sides.flatMap((s, k) => ((s.across ?? 2) === axis && !!s.under === under ? [k] : []))) as [number[], number[]];
  const nodes = spec.nx * spec.ny;
  const cell = Math.max(spec.dx, spec.dy);
  // 600차: 점은 가운데만 재고 둘레는 아래에서 답이 달라질 수 있는 점만. 깎는 물림이 없는 쪽은 마디도 그렇게 한다. 603차: 두 쪽을 한 번에 훑고, 옆에서 깎는 물림이 없으면 마디도 모두 그렇게(옆의 셈은 다르지 않은 마디의 띠도 읽는다)
  const plain = !input.across && lists.every((l) => l.length);
  const more = { axis, spec, views, lists, turns, tol, many: sides.length > 2 || !!input.who, ...(input.who ? { who: true } : {}), few: !!input.few, bare: input.skip === 'names' };
  const cuts = ([0, 1] as const).map((s): Omit<ViewOf, 'want'> => ({ slot: axis * 2 + s, sides: lists[s].map((k) => sides[k]!), list: lists[s], spec: views[s].spec, tol, e }));
  const olds = cuts.map((v) => keep?.find(v));
  const rapid: [number, number][] = [];
  const same = keep?.whole(axis, whole, olds.map((c) => c?.up), plain) as Pick<Pair, 'every' | 'pts' | 'walls' | 'at' | 'want2' | 'zs' | 'zg' | 'plain'> | undefined;
  if (same) {
    olds.forEach((c, s) => c!.rapid.forEach((r, i) => (rapid[lists[s]![i]!] = r)));
    // 위 띠는 뚫린 곳을 적으며 고치므로 새로 베낀다
    const grids = olds.map((c, s) => {
      const g = new HeightGrid(views[s]!.spec);
      g.h.set(c!.up);
      return g;
    });
    return { ...same, ...more, rapid, grids, at: [grids[0]!.h, same.at[1]!, grids[1]!.h, same.at[3]!] };
  }

  // ── 1. 살핌 점: 목표 모양의 벽과 면, 두 프로그램의 길 — 자리(X · Y)는 두 쪽이 함께 쓴다 ──
  const [x1, y1] = [spec.x0 + (spec.nx - 1) * spec.dx, spec.y0 + (spec.ny - 1) * spec.dy];
  const inside = (x: number, y: number): boolean => x >= spec.x0 && y >= spec.y0 && x <= x1 && y <= y1;
  let want = 0;
  const count = (x: number, y: number): void => void (want += inside(x, y) ? 1 : 0);
  yield* step(goalAt(goal, spec, cell, e, count, false), 0.02);
  const path = [0, 0];
  for (const s of [0, 1] as const) {
    if (olds[s]) path[s] = olds[s]!.want;
    else yield* all(lists[s], walk(views[s].spec, tol, e, cell, (x, y) => void (path[s]! += inside(x, y) ? 1 : 0)), 0.02);
    want += path[s]!;
  }
  const every = cell * Math.max(1 / DENSE, want / roomOf(input, nodes));
  const spread = new Spread(e);
  const place = (x: number, y: number): boolean => inside(x, y) && spread.put(x, y);
  /** 부품의 벽에 붙은 점(먼저 놓아 번호가 앞이다) */
  const told = new Grow(new Uint32Array(1 << 12));
  yield* step(goalAt(goal, spec, every, e, (x, y, wall) => {
    if (place(x, y)) told.push(wall ? WALL : FACE);
  }), 0.02);
  for (const s of [0, 1] as const) {
    const v = views[s].spec;
    const to = walk(v, tol, e, every, place);
    yield* all(lists[s], to, 0.02);
    to.stampSegment(v.x0, v.y0, v.bottom - 1, v.x0, v.y0, v.bottom - 1, none);
  }
  const n = spread.n;
  const pts = new Points(spec, spread.xy, n);
  const walls = pts.told(told);

  // ── 2. 두 쪽을 깎고, 목표 모양의 띠를 두 쪽에서 ──
  const grids: HeightGrid[] = [];
  const at: Float32Array[] = [];
  const want2: Float32Array[] = [];
  const zs: Float32Array[] = [];
  const zg: Float32Array[] = [];
  const ring = ringOf(e);
  for (const s of [0, 1] as const) {
    const cut = yield* cutView(turns, { ...cuts[s]!, want: path[s]! }, pts.seen(views[s].spec), 0.24, keep, olds[s]);
    cut.rapid.forEach((r, i) => (rapid[lists[s][i]!] = r));
    grids.push(cut.up);
    at.push(cut.up.h, cut.low);
    want2.push(new Float32Array(nodes), new Float32Array(nodes));
    zs.push(cut.zu, cut.zl);
    zg.push(new Float32Array(n), new Float32Array(n));
  }
  const [nodeNear, pointNear] = [nodes, n].map((m): Near => ({ r: reachOf(ring), at: new Uint8Array(m) })) as [Near, Near];
  yield* step(nodeBands(views, ring, lists.map((l) => !plain && l.length > 0), want2, nodeNear), 0.16);
  yield* step(pointHeights(goal, pts, 0, 0, zg[0]!, zg[2]!, pointNear), 0.04);
  zg[1]!.set(zg[0]!);
  zg[3]!.set(zg[2]!);
  yield* step(widenBands(views, tol, ring, pointNear.at, (k) => [pts.x[k]!, pts.y[k]!], zs, zg, [0, 1]), 0.02);
  for (const of of plain ? [[0, 1] as const] : ([0, 1] as const).flatMap((s) => (lists[s].length ? [] : [[s]]))) yield* step(widenBands(views, tol, ring, nodeNear.at, nodeAt(spec), at, want2, of), 0.02);
  const data = { every, pts, walls, at, want2, zs, zg, plain };
  if (keep) {
    const up = cuts.map((v) => keep.find(v)!.up);
    keep.putWhole({ axis, goal: whole, up, plain, data: { ...data, at: [up[0]!, at[1]!, up[1]!, at[3]!] } });
  }
  return { ...data, ...more, rapid, grids };
}

/** 603차: 자리마다의 다른 갈래(비트)를 kinds에, 목표가 있는 곳인가(ON)를 state에. 돌려주는 것은 목표가 없는 데에 살이 조금이라도 남았지만 T를 넘지 않는 자리들 */
function kindsOf(kinds: Uint8Array, state: Uint8Array, h: Bands, g: Bands, b1: number, b2: number, tol: number, says: number): number[] {
  const [hu1, hl1, hu2, hl2] = h as [Float32Array, Float32Array, Float32Array, Float32Array];
  const [up1, low1, up2, low2] = g as [Float32Array, Float32Array, Float32Array, Float32Array];
  const thin: number[] = [];
  for (let k = 0; k < kinds.length; k++) {
    const l1 = hl1[k]!;
    const l2 = hl2[k]!;
    const gu1 = up1[k]!;
    const gu2 = up2[k]!;
    if (!(gu1 > b1 && gu2 > b2)) {
      if (l1 + l2 > tol) kinds[k] = THROUGH;
      else if (l1 + l2 > 0) thin.push(k);
      continue;
    }
    state[k] = ON;
    let v = (l1 - Math.max(gu1, -l2) > tol ? 1 : 0) | (l2 - Math.max(gu2, -l1) > tol ? 2 : 0);
    const gl1 = low1[k]!;
    const gl2 = low2[k]!;
    if (gl1 > b1 && gl2 > b2) v |= (gl1 - Math.max(hu1[k]!, -gl2) > tol ? 8 : 0) | (gl2 - Math.max(hu2[k]!, -gl1) > tol ? 16 : 0);
    kinds[k] = v & says;
  }
  return thin;
}

/** 살핌 점의 갈래와 목표가 있나(1) · 세로 벽이 wide칸 안에 있나(2)를 그 칸에, 뚫을 곳에 남은 살이 있나(LEFT)를 state에 */
function markPoints(spec: GridSpec, pts: Points, kinds: Uint8Array, state: Uint8Array, walls: Uint8Array, wide: number, cells: Uint8Array, part: Uint8Array): void {
  const [cx, cy] = [spec.nx - 1, spec.ny - 1];
  for (let k = 0; k < kinds.length; k++) {
    const i = Math.max(0, Math.min(cx - 1, Math.floor((pts.x[k]! - spec.x0) / spec.dx + 1e-6)));
    const j = Math.max(0, Math.min(cy - 1, Math.floor((pts.y[k]! - spec.y0) / spec.dy + 1e-6)));
    const c = j * cx + i;
    if (kinds[k]) cells[c]! |= kinds[k]!;
    if (state[k]) part[c]! |= 1;
    if (kinds[k]! & THROUGH) state[k]! |= LEFT;
    if (walls[k] !== WALL) continue;
    const x1 = Math.min(cx - 1, i + wide);
    const y1 = Math.min(cy - 1, j + wide);
    for (let y = Math.max(0, j - wide); y <= y1; y++) for (let x = Math.max(0, i - wide); x <= x1; x++) part[y * cx + x]! |= 2;
  }
}

/** 3. 다른 마디 · 살핌 점 → 칸 → 갈래마다 이어진 자리와 틀 */
function* sort(of2: Pair, cross: Cross | null) {
  const { axis, spec, views, lists, turns, tol, every, pts, walls, at, want2, zs, zg } = of2;
  const { all } = turns;
  const below = views[1].spec;
  const n = pts.count;
  const nodes = spec.nx * spec.ny;
  const [used0, used1] = cross ? cross.used(axis) : [true, true];
  /** 말하는 갈래: 깎지 않는 쪽에서 본 것은 뺀다 */
  const says = (used0 ? 1 | 8 : 0) | (used1 ? 2 | 16 : 0) | THROUGH;

  const [b1, b2] = [Math.fround(spec.bottom), Math.fround(below.bottom)];
  const eps = tol / 50;
  let film: ShapeResult['film'];
  const films = new BarList();
  /** 그 갈래의 확실한 높이들(남은 살 = 프로그램의 아래 띠와 목표의 위 띠, 파먹은 곳 = 그 반대) */
  const apart = (kind: number, h: readonly Float32Array[], g: readonly Float32Array[], k: number): number => (KINDS[kind]!.more ? gap(kind, h[1]![k]!, h[3]![k]!, g[0]![k]!, g[2]![k]!) : gap(kind, h[0]![k]!, h[2]![k]!, g[1]![k]!, g[3]![k]!));
  const [cx, cy] = [spec.nx - 1, spec.ny - 1];
  const cells = new Uint8Array(cx * cy);
  /** 칸마다: 1 = 목표가 있는 자리가 있다, 2 = 세로 벽이 가깝다 */
  const part = new Uint8Array(cx * cy);
  const cellAt = (x: number, y: number): number => Math.max(0, Math.min(cx - 1, Math.floor((x - spec.x0) / spec.dx + 1e-6))) + cx * Math.max(0, Math.min(cy - 1, Math.floor((y - spec.y0) / spec.dy + 1e-6)));
  const nodeKinds = new Uint8Array(nodes);
  /** 594차: 마디와 살핌 점마다 목표가 있는 자리인가 · 뚫을 곳에 남은 살이 있나(frame.ts) */
  const nodeState = new Uint8Array(nodes);
  const pointAt = (k: number): [number, number] => [pts.x[k]!, pts.y[k]!];
  const pointKinds = new Uint8Array(n);
  const pointState = new Uint8Array(n);
  for (const [kinds, state, h, g, xy] of [[nodeKinds, nodeState, at, want2, nodeAt(spec)], [pointKinds, pointState, zs, zg, pointAt]] as const)
    for (const k of kindsOf(kinds, state, h, g, b1, b2, tol, says)) {
      const [l1, l2] = [h[1]![k]!, h[3]![k]!];
      const thick = l1 + l2;
      if (thick <= eps) continue;
      if (cross) films.add(...xy(k), -l2, l1, 2);
      else if (thick > (film?.thick ?? 0)) film = { thick, at: xy(k) };
    }
  // 599차: 남은 살의 토막마다 다른 축의 물림이 비운 몫을 뺀다. of = 마디 · 점과 갈래마다 토막의 번호 + 1
  let bars!: Bars;
  const barOf = new Map<Uint8Array, Int32Array>();
  /** 599차: 다른 축에서만 걸린 얇은 살(갈래와 자리) */
  const extra = cross?.extra(axis) ?? [];
  if (cross) {
    const list = new BarList();
    for (const [kinds, h, g, xy] of [[nodeKinds, at, want2, nodeAt(spec)], [pointKinds, zs, zg, pointAt]] as const) {
      const of = new Int32Array(kinds.length * 3);
      for (const k of listed(kinds)) {
        const [x, y] = xy(k);
        for (let kind = 0; kind < 3; kind++)
          if ((kinds[k]! >> kind) & 1) {
            apart(kind, h, g, k);
            of[k * 3 + kind] = list.add(x, y, pair[0], pair[1], kind) + 1;
          }
      }
      barOf.set(kinds, of);
    }
    bars = list.done();
    yield* cross.trim(axis, bars);
    for (const [kinds, of] of barOf) for (const i of listed(of)) if (!(bars.hi[of[i]! - 1]! > bars.lo[of[i]! - 1]!)) kinds[Math.floor(i / 3)]! &= ~(1 << i % 3);
    const f = films.done();
    yield* cross.trim(axis, f);
    for (let k = 0; k < f.n; k++) {
      const thick = f.hi[k]! - f.lo[k]!;
      if (thick > (film?.thick ?? 0)) film = { thick, at: [f.u[k]!, f.v[k]!] };
    }
  }
  /** 그 갈래에서 확실히 다른 깊이(두 높이는 pair에) */
  const depthOf = (kind: number, h: readonly Float32Array[], g: readonly Float32Array[], k: number, kinds: Uint8Array): number => {
    const b = kind < 3 && cross ? barOf.get(kinds)![k * 3 + kind]! - 1 : -1;
    if (b < 0) return apart(kind, h, g, k);
    [pair[0], pair[1]] = kind === 1 ? [bars.lo[b]!, bars.hi[b]!] : [bars.hi[b]!, bars.lo[b]!];
    return bars.hi[b]! - bars.lo[b]!;
  };
  markCells(cells, nodeKinds, spec.nx, spec.ny);
  markCells(part, nodeState, spec.nx, spec.ny);
  for (const k of listed(nodeKinds)) if (nodeKinds[k]! & THROUGH) nodeState[k]! |= LEFT;
  for (const [x, y, , kind] of extra) cells[cellAt(x, y)]! |= 1 << kind;
  markPoints(spec, pts, pointKinds, pointState, walls, Math.max(1, Math.ceil(every / Math.min(spec.dx, spec.dy))), cells, part);
  const reach = 1 + Math.min(4, Math.ceil(every / Math.min(spec.dx, spec.dy)));
  let places: (ShapePlace & { edge?: boolean; held?: boolean })[] = [];
  const label = KINDS.map(({ more, side }, kind) => {
    const of = new Int32Array(cx * cy);
    flood(cells, 1 << kind, cx, cy, reach, of, () => places.push({ ...emptyPlace(more), side, ...(axis === 2 ? {} : { across: axis }) }), (i, j) => {
      if (1 << kind !== THROUGH || axis !== 2) return;
      const p = places[places.length - 1]!;
      if (part[j * cx + i] === 1) p.edge = false;
      else if (!i || !j || i === cx - 1 || j === cy - 1) p.edge ??= true;
    });
    return of;
  });
  /** 594차: 틀을 가른 뒤에는 한 칸에 두 자리가 있을 수 있다 */
  let split: Split | null = null;
  const seatAt = (kind: number, c: number, x: number, y: number, firm: boolean): number => (split && 1 << kind === THROUGH ? split.at(c, x, y, false, firm) : label[kind]![c]!) - 1;
  const owner = (kind: number, c: number, x: number, y: number, firm: boolean): (typeof places)[0] | undefined => places[seatAt(kind, c, x, y, firm)];
  /**
   * 603차: 다른 마디(k)와 살핌 점(~k)을 갈래마다 한 번만 모은다(odd = 번호와 갈래). 그 자리의 번호(whose)는 틀을 가르기 앞뒤에 한 번씩만 찾는다.
   * 전에는 세 번 훑을 때마다 모든 마디와 점에서 갈래마다 다시 찾았다
   */
  const [odd, kindOf]: [number[], number[]] = [[], []];
  for (const kinds of [nodeKinds, pointKinds])
    for (const k of listed(kinds))
      for (let v = kinds[k]!, kind = 0; v; v >>= 1, kind++)
        if (v & 1) {
          odd.push(kinds === nodeKinds ? k : ~k);
          kindOf.push(kind);
        }
  const whose = new Int32Array(odd.length);
  const nameAll = (): void => {
    for (let m = 0; m < odd.length; m++) {
      const k = odd[m]!;
      if (k >= 0) {
        const [i, j] = [k % spec.nx, Math.floor(k / spec.nx)];
        whose[m] = seatAt(kindOf[m]!, Math.min(i, cx - 1) + cx * Math.min(j, cy - 1), spec.x0 + i * spec.dx, spec.y0 + j * spec.dy, true);
      } else whose[m] = seatAt(kindOf[m]!, cellAt(pts.x[~k]!, pts.y[~k]!), pts.x[~k]!, pts.y[~k]!, true);
    }
  };
  nameAll();
  /** 다른 자리를 갈래마다 모두 */
  const eachSpot = (run: (p: (typeof places)[0], x: number, y: number, depth: number, thin: boolean, wall: number) => void): void => {
    for (let m = 0; m < odd.length; m++) {
      const p = places[whose[m]!];
      if (!p) continue;
      const k = odd[m]!;
      if (k >= 0) run(p, spec.x0 + (k % spec.nx) * spec.dx, spec.y0 + Math.floor(k / spec.nx) * spec.dy, depthOf(kindOf[m]!, at, want2, k, nodeKinds), false, 0);
      else run(p, pts.x[~k]!, pts.y[~k]!, depthOf(kindOf[m]!, zs, zg, ~k, pointKinds), true, walls[~k]!);
    }
    for (const [x, y, z, kind] of extra) {
      const p = owner(kind, cellAt(x, y), x, y, true);
      if (!p) continue;
      [pair[0], pair[1]] = kind === 1 ? [z - tol / 2, z + tol / 2] : [z + tol / 2, z - tol / 2];
      run(p, x, y, tol, true, 0);
    }
  };
  for (let m = 0; m < odd.length; m++) if (odd[m]! < 0 && walls[~odd[m]!] === WALL && places[whose[m]!]) places[whose[m]!]!.edge = false;
  if (axis === 2 && places.some((p) => p.side === 2 && p.edge === false)) {
    const tops: number[] = [];
    for (const [s, v] of views.entries()) tops.push(of2.plain ? yield* turns.step(peakOf(v.goal, v.spec, ringOf(tol / 2)), 0) : highest(want2[s * 2]!));
    split = yield* splitFrames({
      spec,
      node: nodeState,
      pts,
      point: pointState,
      wall: walls,
      rim: (RIM * tol) / 2,
      label: label[2]!,
      touches: places.map((p) => p.side === 2 && p.edge === false),
      reach,
      paths: function* (see) {
        for (const s of [0, 1] as const) yield* all(lists[s], cutter(views[s].spec, (ax, ay, az, bx, by, bz, t) => void (Math.min(az, bz) < tops[s]! - tol && see(ax, ay, bx, by, t.r)), () => {}), 0.01);
      },
    });
    if (split) for (const f of split.fresh) places.push({ ...emptyPlace(true), side: 2, ...(f.frame ? { edge: true, held: f.held } : {}), ...(f.tab ? { tab: true } : {}) });
    for (const id of split?.tabs ?? []) places[id - 1]!.tab = true;
    if (split) nameAll();
  }
  return { b1, b2, eps, cells, cx, cellAt, label, split, seatAt, owner, eachSpot, nodeKinds, film, places };
}

/** 601차: 위아래의 물림만으로 보아 떼어 냈거나 탭으로만 붙은 틀이 있는 자리인가(x · y) */
export function* framesOf(z: Pair): Generator<number, (x: number, y: number) => boolean> {
  const { cellAt, owner } = yield* sort(z, null);
  return (x, y) => !!owner(2, cellAt(x, y), x, y, false)?.edge;
}

/**
 * 두 쪽의 높이에서 다른 곳을 찾아 잰다. cross가 있으면 남은 살의 토막마다 다른 축의 물림이 비운 몫과 다른 축이 맡은 몫을 뺀다.
 * 옆의 축(X · Y)은 틀을 가르지 않는다 — 맡은 것이 옆에서만 보이는 살과 그 물림이 지난 자리뿐이다. 600차: 옆의 축은 자리마다의 모양(spots)도 돌려준다(목표 모양에 칠한다 — side-paint.ts)
 */
export function* judge(of2: Pair, cross: Cross | null): Generator<number, { grids: HeightGrid[]; result: ShapeResult; spots: Spot[] }> {
  const { axis, spec, views, lists, turns, tol, pts, grids, want2, rapid, many, who: since } = of2;
  const { step } = turns;
  const below = views[1].spec;
  const n = pts.count;
  const nodes = spec.nx * spec.ny;
  const found = yield* sort(of2, cross);
  const { b1, b2, eps, cells, cx, label, split, eachSpot, nodeKinds, film } = found;
  let { places } = found;

  eachSpot((p, x, y, depth, thin) => {
    if (!thin) p.thin = false;
    reachTo(p, x, y, depth);
  });
  // 적을 자리: 가장 깊은 점 가운데 그 자리의 한가운데에 가까운 것
  const off = new Map<ShapePlace, number>();
  eachSpot((p, x, y, depth, _thin, wall) => {
    if (depth < p.depth - tol / 10) return;
    const far = farFrom(p, x, y, wall);
    if (!closer(p, off.get(p), far, x, y, tol)) return;
    off.set(p, far);
    p.at = [x, y, pair[0]!, pair[1]!];
  });

  // ── 4. 부피: 다른 칸에 고르게 흩은 점에서 본디 날로(599차: 축이 둘 넘으면 점을 반씩) ──
  const marked = listed(cells);
  /** 두 프로그램이 함께 파먹은 몫 */
  let twice = 0;
  /** 600차: 옆의 자리의 모양 */
  let shapes: SpotMap | null = null;
  const seats = new Map(places.map((p, i) => [p, i]));
  if (marked.length) {
    const per = Math.max(1, Math.min(1024, Math.floor(spotsOf(of2) / (cross ? 2 : 1) / marked.length)));
    const last = marked.length * per;
    if (axis !== 2) shapes = new SpotMap(spec, Array.from(marked), per, tol);
    const spotsAt = new Float64Array((last + places.length) * 2);
    places.forEach((p, i) => spotsAt.set(p.at.slice(0, 2), (last + i) * 2));
    marked.forEach((c, k) => scatter(spec, c, k * per, (k + 1) * per, spotsAt));
    const fine = new Points(spec, spotsAt, last + places.length);
    const h: Float32Array[] = [];
    const g = [new Float32Array(fine.count), new Float32Array(fine.count)] as const;
    yield* step(pointHeights(views[0].goal, fine, 0, 0, g[0], g[1]), 0.04);
    for (const s of [0, 1] as const) {
      const v = views[s];
      const seen = fine.seen(v.spec);
      const cut = seen.fresh();
      yield* turns.near(lists[s], sinker(v.spec, (ax, ay, az, bx, by, bz, t) => seen.stamp(ax, ay, az, bx, by, bz, t, cut), (reg, ri) => seen.region(reg, ri, 0, cut)), fine, 0.03);
      h.push(cut.z);
    }
    const area = (spec.dx * spec.dy) / per;
    const skin = [new Float64Array(places.length), new Float64Array(places.length)] as const;
    /** 599차: 다른 축과 겹치는지 볼 토막과 그 자리 */
    const [some3, deep3, bites3] = [new BarList(), new BarList(), new BarList()];
    const [who, eaten, spots]: [number[], number[], number[]] = [[], [], []];
    /** 600차: 토막마다 어느 점인가 */
    const from: number[] = [];
    for (const i of tailOf(fine.order, last)) {
      const k = fine.order[i]! - last;
      const p = places[k]!;
      const [h1, h2] = [h[0]![i]!, h[1]![i]!];
      [skin[0][k], skin[1][k]] = [h1, h2];
      const depth = gap(KINDS.findIndex((q) => q.more === p.more && q.side === p.side), h1, h2, g[0]![i]!, g[1]![i]!);
      if (!(depth > 0)) continue;
      if (cross && p.more) (spots.push(k), deep3.add(fine.x[i]!, fine.y[i]!, pair[0], pair[1], p.side!));
      else {
        p.depth = depth;
        [p.at[2], p.at[3]] = pair;
      }
    }
    const sums = { volume: new Float64Array(places.length), area: new Float64Array(places.length) };
    twice = tally({ fine, last, per, marked, cells, h, g, b1, b2, tol, area, sums, seat: (kind, c, x, y) => found.seatAt(kind, c, x, y, false), shapes }, cross && { some: some3, who, from, bites: bites3, eaten });
    places.forEach((p, i) => ([p.volume, p.area] = [sums.volume[i]!, sums.area[i]!]));
    if (cross) {
      const [len, has] = [new Float64Array(who.length), new Uint8Array(who.length)];
      yield* cross.weigh(axis, some3.done(), len, has);
      who.forEach((w, i) => {
        places[w]!.volume += len[i]! * area;
        if (has[i]) (places[w]!.area += area), shapes?.hit(w, from[i]!);
      });
      const deep = deep3.done();
      yield* cross.measure(axis, deep);
      spots.forEach((w, i) => {
        const [p, lo, hi] = [places[w]!, deep.lo[i]!, deep.hi[i]!];
        if (!(hi > lo)) return;
        p.depth = hi - lo;
        [p.at[2], p.at[3]] = p.side === 1 ? [lo, hi] : [hi, lo];
      });
      const solid = new Float64Array(eaten.length);
      twice += (yield* cross.bite(axis, bites3.done(), solid)) * area;
      eaten.forEach((w, i) => (places[w]!.volume += solid[i]! * area));
    }
    if ((cross || many) && !of2.bare) yield* credit(turns, places, ([0, 1] as const).map((s) => ({ spec: views[s].spec, list: lists[s], z: skin[s], has: (p) => p.side === 2 || p.side === s })), tol, since);
    if (cross && !of2.bare) yield* cross.name(axis, places);
  }

  // ── 5. 칠하기: 틀은 칠하지도 세지도 않고 부피만 준다 ──
  let [rest, held] = [0, 0];
  for (const p of places) if (p.edge) p.held ? (held += p.volume) : (rest += p.volume);
  for (const c of marked) if (cells[c]! & THROUGH && ((split && !split.paints(c)) || places[label[2]![c]! - 1]?.edge)) cells[c]! &= ~THROUGH;
  places = places.filter((p, i) => !p.edge && !split?.gone.includes(i + 1));
  for (const p of places) delete p.edge;
  const [top, bot] = grids as [HeightGrid, HeightGrid];
  const beside = nodesOf(cells, spec.nx, spec.ny);
  const paint = (g: HeightGrid, k: number, mine: number, v: number, more: number, less: number): void => {
    if (v & (more | less)) g.mark[k] = (mine & (more | less) ? mine : v) & more ? MARK_MORE : MARK_LESS;
  };
  for (const k of listed(beside)) {
    const v = beside[k]!;
    paint(top, k, nodeKinds[k]! & v, v, 1 | THROUGH, 8);
    paint(bot, k, nodeKinds[k]! & v, v, 2 | THROUGH, 16);
  }
  // 뚫린 곳: 두 그물이 바닥에서 만나게 하고 그 사이는 그리지 않는다. 위아래로 파먹어 뚫린 곳은 바닥에 색을 보인다(옆으로 뚫린 곳은 벽에만 — 막으면 창이 막힌 것으로 보인다)
  for (const k of openOf(top.h, bot.h, eps)) {
    top.h[k] = b1;
    bot.h[k] = Math.fround(below.top);
    top.mark[k] = nodeKinds[k]! & beside[k]! & (8 | 16) ? (axis === 2 ? MARK_LESS : MARK_LESS | MARK_HOLE) : MARK_HOLE;
    bot.mark[k] = MARK_HOLE;
  }
  // 602차: 옆으로 파먹어 뚫린 구멍의 벽은 어느 쪽에서 뚫었든 한쪽 그물에 있다. 그 테두리도 칠해 벽이 끝까지 한 색이게
  if (axis !== 2)
    top.mark.forEach((m, k) => {
      if (m !== (MARK_LESS | MARK_HOLE)) return;
      const [i, j] = [k % spec.nx, Math.floor(k / spec.nx)];
      for (let y = Math.max(0, j - 1); y <= Math.min(spec.ny - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(spec.nx - 1, i + 1); x++) if (!(top.mark[y * spec.nx + x]! & MARK_HOLE)) top.mark[y * spec.nx + x] = MARK_LESS;
    });

  /** 칸의 네 마디에서 그쪽에서 본 목표 모양이 평평한가 */
  const flat = (s: 0 | 1) => (c: number): boolean => {
    const k = Math.floor(c / cx) * spec.nx + (c % cx);
    const [hi, lo] = [Math.max, Math.min].map((of, i) => of(...[k, k + 1, k + spec.nx, k + spec.nx + 1].map((n) => want2[s * 2 + i]![n]!))) as [number, number];
    return hi - lo <= tol / 4 && lo > views[s].spec.bottom;
  };
  const spots = !shapes ? [] : places.map((p): Spot => ({ place: p, rects: shapes!.rects(seats.get(p)!, p.side!, p.side === 2 ? () => true : flat(p.side!)) }));
  places.sort(bySize);
  const sum = (more: boolean): number => places.reduce((s, p) => s + (p.more === more ? p.volume : 0), 0);
  return { grids, spots, result: { places, more: sum(true), less: Math.max(0, sum(false) - twice), identical: false, rapid, nodes, probes: n, rest, ...(held ? { held } : {}), ...(film ? { film } : {}) } };
}

/** tally가 볼 것: 흩은 점들(last째 앞까지, 칸 marked마다 per개씩)과 쪽마다의 높이, 자리마다 모을 부피와 넓이 */
interface Tally {
  fine: Points;
  last: number;
  per: number;
  marked: Uint32Array;
  cells: Uint8Array;
  h: Bands;
  g: Bands;
  b1: number;
  b2: number;
  tol: number;
  area: number;
  sums: { volume: Float64Array; area: Float64Array };
  /** 그 갈래에서 점이 든 자리의 번호(없으면 −1) */
  seat(kind: number, c: number, x: number, y: number): number;
  shapes: SpotMap | null;
}
/** 다른 축과 겹치는지 볼 토막들(남은 살 · 파먹은 곳)과, 저마다의 자리 · 점 */
interface Shared {
  some: BarList;
  who: number[];
  from: number[];
  bites: BarList;
  eaten: number[];
}
/** 흩은 점마다 다른 만큼을 그 자리에 더한다. 돌려주는 것은 두 프로그램이 함께 파먹은 몫. 603차: 그 갈래가 없는 칸은 자리를 찾지 않는다 */
function tally({ fine, last, per, marked, cells, h, g, b1, b2, tol, area, sums, seat, shapes }: Tally, cross: Shared | null): number {
  const { order, count, x, y } = fine;
  const [cut1, cut2, goal1, goal2] = [h[0]!, h[1]!, g[0]!, g[1]!];
  let twice = 0;
  for (let i = 0; i < count; i++) {
    const k = order[i]!;
    if (k >= last) continue;
    const c = marked[Math.floor(k / per)]!;
    const h1 = cut1[i]!;
    const h2 = cut2[i]!;
    const g1 = goal1[i]!;
    const g2 = goal2[i]!;
    shapes?.see(k, x[i]!, y[i]!, g1, g2);
    let bites = 0;
    let sum = 0;
    const bits = cells[c]! & (g1 > b1 && g2 > b2 ? ~THROUGH : THROUGH);
    for (let kind = 0; bits >> kind; kind++) {
      if (!((bits >> kind) & 1)) continue;
      const dz = gap(kind, h1, h2, g1, g2);
      if (!(dz > 0)) continue;
      const w = seat(kind, c, x[i]!, y[i]!);
      if (w < 0) continue;
      const more = kind < 3;
      if (cross && more) {
        cross.who.push(w);
        cross.from.push(k);
        cross.some.add(x[i]!, y[i]!, pair[0], pair[1], kind);
        continue;
      }
      if (cross) {
        cross.eaten.push(w);
        cross.bites.add(x[i]!, y[i]!, pair[0], pair[1], kind);
      } else sums.volume[w]! += dz * area;
      if (dz > tol / 2) {
        sums.area[w]! += area;
        shapes?.hit(w, k);
      }
      if (more) continue;
      bites++;
      sum += dz;
    }
    if (bites > 1) twice += Math.max(0, sum - (g1 + g2) + Math.max(0, Math.min(h1, g1) + Math.min(h2, g2))) * area;
  }
  return twice;
}

/** 처음 번호가 last보다 앞이 아닌 점들(담은 차례의 번호) */
function tailOf(order: Uint32Array, last: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < order.length; i++) if (order[i]! >= last) out.push(i);
  return out;
}

/** 두 쪽에서 깎여 뚫린 마디들 */
function openOf(top: Float32Array, bot: Float32Array, eps: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < top.length; k++) if (!(top[k]! + bot[k]! > eps)) out.push(k);
  return out;
}

/** 위에서도 아래에서도 보이지 않는 면이 있는 자리 하나(없으면 undefined) */
function* voids(goal: Goal, spec: GridSpec, pts: Points, tol: number): Generator<number, ShapeResult['hidden']> {
  const mids = new Spread(tol);
  for (const _ of midPoints(goal, spec, (x, y) => void mids.put(x, y))) yield 0.98;
  const nodes = new Float64Array(spec.nx * spec.ny * 2);
  for (let k = 0; k < nodes.length / 2; k++) {
    nodes[k * 2] = spec.x0 + (k % spec.nx) * spec.dx;
    nodes[k * 2 + 1] = spec.y0 + Math.floor(k / spec.nx) * spec.dy;
  }
  let overlap: ShapeResult['hidden'];
  for (const make of [() => new Points(spec, mids.xy, mids.n), () => pts, () => new Points(spec, nodes, nodes.length / 2)]) {
    const all = make();
    const gaps = new Float64Array(all.count);
    for (const _ of pointVoids(goal, all, 0, 0, gaps)) yield 0.98;
    // 걸린 점만 옆으로 T/2 안의 여덟 자리에서 다시
    const xy: number[] = [];
    const sign: number[] = [];
    gaps.forEach((v, i) => {
      if (Math.abs(v) > tol) (xy.push(all.x[i]!, all.y[i]!), sign.push(Math.sign(v)));
    });
    if (!sign.length) continue;
    const few = new Points(spec, Float64Array.from(xy), sign.length);
    const keep = new Uint8Array(sign.length).fill(1);
    const again = new Float64Array(sign.length);
    for (const [ox, oy] of ringOf(tol / 2).slice(1)) {
      for (const _ of pointVoids(goal, few, ox, oy, again)) yield 0.99;
      again.forEach((v, i) => {
        if (!(v * sign[few.order[i]!]! > tol)) keep[i] = 0;
      });
    }
    for (let i = 0; i < keep.length; i++) {
      if (!keep[i]) continue;
      const found = { at: [few.x[i]!, few.y[i]!] as [number, number], overlap: sign[few.order[i]!]! < 0 };
      if (!found.overlap) return found;
      overlap ??= found;
    }
  }
  return overlap;
}
