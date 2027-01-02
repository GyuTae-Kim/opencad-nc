/**
 * 649차: 도면의 윤곽을 따라 윗모서리에 모따기를 내는 길(순수 셈). 가공 짓기(craft.ts)가 부르고, 다시 읽어 재는 것은 craft-draw-check.ts다.
 *
 * 공구는 끝이 잘린 원뿔이다: 끝 지름 t, 날의 온 각 A, 가장 굵은 데의 지름 D. 끝에서 h만큼 위의 반지름은 t ÷ 2 + h · tan(A ÷ 2)이다.
 *
 * | 넣은 것 | 뜻 |
 * |---|---|
 * | 폭 w | 윗면에서 잰 것. 깊이는 w ÷ tan(A ÷ 2)이다(90도 날이면 폭과 같다) |
 * | 더 내릴 깊이 e | 모따기의 아래 끝에서 공구 끝까지. 날의 끝이 아니라 그만큼 위로 깎는다 |
 * | 한 층 · 마지막 층의 깊이(651차) | 층마다 폭이 좁은 모따기를 차례로 낸다. 벽에서 떨어진 거리는 폭과 상관없으므로 모든 층이 같은 길을 높이만 낮춰 돈다 |
 *
 * 그래서 공구 끝은 윗면 − 깊이 − e에 있고, 공구의 가운데는 벽에서 **d = t ÷ 2 + e · tan(A ÷ 2)** 떨어져 간다. 윗면의 높이에서 날은 d + w까지 뻗는다(reach).
 *
 * **실제의 모서리**: 벽을 깎은 공구가 들어가지 못한 안쪽 귀에는 둥근 살이 남아 있다. 도면의 윤곽으로 가면 모따기 공구의 끝이 그 살에 박힌다. 그래서 윤곽을 앞 공구의 반지름만큼 떨어졌다가 되돌린 것
 * (귀가 그 반지름으로 둥글다)을 모서리로 본다. 앞 공구는 앞의 가공들에서 찾거나(done이 null), 이미 깎아 둔 부품이면 사람이 넣는다.
 *
 * | 짓지 않는 것 | |
 * |---|---|
 * | 공구의 끝이나 몸이 살 · 바닥 · 닿으면 안 되는 윤곽에 닿음 | 앞의 가공들이 깎은 데를 길마다 본다(Air). 이미 깎은 부품이면 넣은 바닥과 윤곽만 본다 |
 * | 모서리를 앞의 가공이 이미 더 낮게 깎음 | 높이가 다른 모서리를 함께 고르면 하나는 허공에서 깎게 된다 |
 * | 날이 모자람 · 끝이 뾰족한 공구를 끝으로 깎음 | |
 *
 * 말하는 것: 모따기 공구도 다 들어가지 못해 폭이 좁아지는 귀와, 앞 공구가 들어가지 못해 모서리가 없는 목과 윤곽(left — 윤곽이면 alone), 양쪽 모따기가 만나 윗면이 없어지는 얇은 벽(thin).
 *
 * 일의 양: 토막 수 × 곁의 토막 수 + 길의 길이 ÷ (반지름 ÷ 4) × 둘레의 점 96개.
 */
import { Walls, Way, along, crossed, deepest, holds, leftOf, opened, rings, tracks, within, type DrawFault, type DrawMade, type DrawStep, type Left } from './craft-draw';
import { areaOf, boxOf, reversed } from './outline';
import { Road, Shelf, arcEdge, ballOf, distanceTo, headingAt, lengthOf, lineEdge, meets, pointAt, relaxed, type Chain, type Edge, type P2, type Rim } from './rest-curve';

export interface EdgeDraw {
  wide: number;
  lift: number;
  /** 651차: 한 층의 깊이(Z로. 없거나 0이면 한 번에)와 마지막 층의 깊이(없거나 0이면 고르게) */
  down?: number;
  last?: number;
  /** 닿으면 안 되는 윤곽들 */
  avoid: Edge[][];
  /** 이미 깎아 둔 부품: 공구가 다니는 쪽의 바닥과, 벽을 깎은 공구의 지름. null이면 앞의 가공들이 깎은 대로 */
  done: { floor: number; prior: number } | null;
}
/** 원뿔의 온 각(도)과 끝 지름 */
export interface Cone {
  point: number;
  tip: number;
}
/** 앞의 가공 하나가 지난 길: 평평한 공구의 반지름과 토막들(이송만) */
export interface Past {
  r: number;
  runs: { e: Edge; z: number }[];
  /** 옆으로 깎은 높이들: 남은 살의 윗면이 될 수 있는 데 */
  floors: number[];
}
interface EdgeAsk {
  loops: Edge[][];
  islands: Edge[][];
  edge: EdgeDraw;
  cone: Cone;
  dia: number;
  up: boolean;
  stop: boolean;
  top: number;
  /** 소재의 윗면: top이 이보다 낮으면 곁에 더 높은 살이 있을 수 있다 */
  high: number;
  safe: number;
  gap: number;
  mm: number;
  past: readonly Past[];
  inside(x: number, y: number): number;
}
interface EdgeMade extends Omit<DrawMade, 'over' | 'rings'> {
  rings: number;
  /** 층마다 더 내려가는 깊이 */
  bites: number[];
  /** 공구 끝의 높이와, 윗면의 높이에서 날이 뻗는 반지름 */
  low: number;
  reach: number;
}

/** 넣은 폭에서: 기울기(반지름 ÷ 높이), 모따기의 깊이, 벽에서 공구의 가운데까지, 윗면에서 뻗는 반지름 */
export function coneAt({ point, tip }: Cone, { wide, lift }: Pick<EdgeDraw, 'wide' | 'lift'>): { tan: number; deep: number; d: number; reach: number } {
  const tan = Math.tan((point * Math.PI) / 360);
  const d = tip / 2 + lift * tan;
  return { tan, deep: wide / tan, d, reach: d + wide };
}

/** 651차: 층마다 더 내려가는 깊이. 마지막 층은 넣은 만큼, 나머지는 넣은 깊이를 넘지 않게 고르게 */
function bitesOf(deep: number, down = 0, last = 0): number[] {
  if (last >= deep - 1e-9) return [deep];
  const rest = deep - last;
  const n = down > 0 ? Math.max(1, Math.ceil(rest / down - 1e-9)) : 1;
  return [...Array.from({ length: Math.min(n, 1e5) }, () => rest / n), ...(last > 0 ? [last] : [])];
}

/** 앞의 가공들이 그 높이까지 깎아 낸 데 */
export class Air {
  private readonly at = new Map<number, { r: number; w: Walls }[]>();
  constructor(private readonly past: readonly Past[], private readonly inside: (x: number, y: number) => number, private readonly slack: number, private readonly high: number) {}
  clear(x: number, y: number, z: number): boolean {
    // 소재의 밖이거나 소재의 윗면보다 높은 데
    if (z >= this.high || this.inside(x, y) <= this.slack) return true;
    return this.below(z).some(({ r, w }) => w.dist(x, y, r + 2 * this.slack) <= r + this.slack);
  }
  /** 657차: 그 점에서 이만큼까지는 틀림없이 깎여 있다(더 넓을 수 있다) */
  room(x: number, y: number, z: number): number {
    return this.below(z).reduce((q, { r, w }) => Math.max(q, r - w.dist(x, y, r)), 0);
  }
  /**
   * 659차: 두 점을 잇는 선에서 r 안이 그 높이까지 모두 비어 있나. 네모를 넷으로 나눠 가며, 통째로 빈 데에 든 것은 그치고 남는 것은 reach의 3/4까지 나눈다.
   * 점을 뿌려 보면 점과 점 사이로 드는 살의 귀를 놓친다(여유 2 mm를 넣었는데 1.67 mm인 데가 있었다). 살에 그만큼까지 가까운 것은 살로 본다
   */
  disc(ax: number, ay: number, bx: number, by: number, r: number, z: number): boolean {
    if (z >= this.high) return true;
    const own = this.below(z);
    const [dx, dy] = [bx - ax, by - ay];
    const long = dx * dx + dy * dy;
    const far = (x: number, y: number): number => ((t) => Math.hypot(x - ax - dx * t, y - ay - dy * t))(long ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long)) : 0);
    const go = (x: number, y: number, half: number): boolean => {
      const need = half * Math.SQRT2;
      if (far(x, y) > r + need) return true;
      if (-this.inside(x, y) + this.slack >= need || own.some(({ r: q, w }) => q - w.dist(x, y, q + 2 * this.slack) + this.slack >= need)) return true;
      if (need < 0.75 * this.slack) return far(x, y) > r;
      const h = half / 2;
      return go(x - h, y - h, h) && go(x + h, y - h, h) && go(x - h, y + h, h) && go(x + h, y + h, h);
    };
    return go((ax + bx) / 2, (ay + by) / 2, Math.max(Math.abs(dx), Math.abs(dy)) / 2 + r);
  }
  private below(z: number): { r: number; w: Walls }[] {
    let l = this.at.get(z);
    if (!l) this.at.set(z, (l = this.past.flatMap(({ r, runs }) => ((low) => (low.length ? [{ r, w: new Walls(2 * r, low) }] : []))(runs.flatMap((q) => (q.z <= z + this.slack / 20 ? [q.e] : []))))));
    return l;
  }
}
/** 지은 가공의 길을 뒤의 모따기가 볼 꼴로 */
export function pastOf(cut: { x: number; y: number; near: number; steps: readonly DrawStep[] }, r: number): Past {
  const runs: Past['runs'] = [];
  const floors = new Set<number>();
  for (const { e, how, z0, z1 } of tracks(cut)) {
    if (!how) continue;
    runs.push({ e, z: Math.max(z0, z1) });
    if (z0 === z1) floors.add(z0);
  }
  return { r, runs, floors: [...floors] };
}

/**
 * 모서리의 살 쪽에 지금 남아 있는 윗면의 높이: 가장 높은 데와, 그보다 낮은 데. 높이가 다른 모서리를 한 가공에 넣으면 낮은 쪽은 허공에서 깎게 된다.
 * 윤곽마다 살 쪽으로 0.1 mm 들어간 점들에서, 앞의 가공이 지난 가장 낮은 높이를 본다
 */
export function* edgeTops(loops: readonly Edge[][], islands: readonly Edge[][], past: readonly Past[], inside: (x: number, y: number) => number, high: number, mm: number): Generator<void, { top: number; low: [x: number, y: number, z: number] }> {
  const floors = past.map(({ r, runs }) => ({ r, l: [...new Set(runs.map((q) => q.z))].filter((z) => z < high).sort((p, q) => p - q).map((z) => ({ z, w: new Walls(2 * r, runs.flatMap((q) => (q.z === z ? [q.e] : []))) })) }));
  let top = -Infinity;
  let low: [number, number, number] = [0, 0, Infinity];
  let n = 0;
  for (const [l, side] of [...loops.map((q) => [q, 1] as const), ...islands.map((q) => [q, -1] as const)])
    for (const e of l) {
      const k = Math.max(1, Math.ceil((lengthOf(e) * mm) / 2));
      for (let i = 0; i < k; i++) {
        if (++n % 256 === 0) yield;
        // 윤곽은 반시계로 돈다: 안쪽으로 다니면 살은 오른쪽
        const [[x, y], [hx, hy]] = [pointAt(e, (i + 0.5) / k), headingAt(e, (i + 0.5) / k)];
        const [u, v] = [x + (side * hy * 0.1) / mm, y - (side * hx * 0.1) / mm];
        if (inside(u, v) <= 0) continue;
        const z = floors.reduce((q, { r, l: own }) => Math.min(q, own.find((f) => f.z < q && f.w.dist(u, v, 2 * r) <= r)?.z ?? q), high);
        top = Math.max(top, z);
        if (z < low[2]) low = [x, y, z];
      }
    }
  return { top: top === -Infinity ? high : top, low };
}

/** 토막들이 끝이 아닌 데에서 서로 가로지르나 */
function tangled(all: readonly Edge[], size: number, fine: number): boolean {
  const shelf = new Shelf<null>(size);
  for (const e of all) shelf.add(e, null);
  const amid = (e: Edge, s: number): boolean => Math.min(s, 1 - s) * lengthOf(e) > fine / 4;
  return all.some((e) => shelf.near(...ballOf(e), (f) => f !== e && meets(e, f).some(([s, t]) => amid(e, s) && amid(f, t))));
}
/** 윤곽의 요소와, 공구가 다니는 자리(어느 포켓의 안인가. 부품의 밖이면 −1) */
interface Spot extends Rim {
  home: number;
}
/** 자리마다의 길: 살의 두께를 부품을 가로질러 다른 자리의 길까지 재지 않게 */
const wallsIn = (l: readonly Chain<Spot>[], size: number): ((home: number) => Walls) => {
  const all = new Map<number, Walls>();
  for (const c of l) {
    const { home } = c.of[0]!;
    const w = all.get(home) ?? new Walls(size);
    all.set(home, w);
    for (const e of c.edges) w.add(e);
  }
  const none = new Walls(size);
  return (home) => all.get(home) ?? none;
};
type Brim = { rims: Chain<Spot>[]; left: Left[]; paths: Chain<Spot>[] } | { fail: [DrawFault, ...number[]] };
/**
 * 반지름 r1의 공구가 지나간 뒤의 실제 모서리: 윤곽들을 그만큼 떨어졌다가 되돌린 둘레와, 공구가 들어가지 못해 모서리가 없는 목. shrink = 당기는 거리, wide = 모따기의 폭
 */
function* brim(own: readonly Chain<Spot>[], r1: number, shrink: number, side: 1 | -1, done: boolean, wide: number, fine: number): Generator<void, Brim> {
  const left: Left[] = [];
  const h = r1 - shrink;
  const got = yield* rings(own.flatMap((c) => c.of), h, fine);
  if (!got) return { fail: ['shape'] };
  if (!got.length) return { fail: ((p) => (done ? ['edge-tight', p[0], p[1], 2 * r1] : ['edge-solid', p[0], p[1]]) as [DrawFault, ...number[]])(pointAt(own[0]!.edges[0]!, 0)) };
  // 앞 공구가 아예 들어가지 못한 목에는 모따기할 모서리가 없다. 한 번도 닿지 못한 윤곽이면 그 둘레가 모두 살이다
  const were = wallsIn(got, 2 * r1);
  for (const { edges: q, of } of own) {
    // 남는 두께는 당기지 않은 반지름에서: 꼭 맞는 목의 벽이 당긴 만큼 남은 것으로 이어져 귀 여럿이 한 목으로 묶이지 않게
    const bare = yield* leftOf(q, side, were(of[0]!.home), r1 - fine / 200, 0, fine);
    if (!Array.isArray(bare)) {
      if (done) return { fail: ['edge-tight', bare.x, bare.y, 2 * r1] };
      // 652차: 둘레가 온통 남은 살에 묻힌 윤곽. 낼 모서리가 없을 뿐, 그 살은 다른 윤곽의 모따기가 물어도 된다: 살의 겉에서 잰 모따기는 묻힌 윤곽에서 잰 것보다 깊지 않다
      left.push({ ...bare, t: Number.isFinite(bare.t) ? bare.t : wide, alone: true });
      continue;
    }
    // 둘레가 꺾인 만큼의 귀에서 나오는 두께면, 그 귀를 둥글게 따라 돈다
    for (const b of bare) if (!(b.turn! > 1e-6 && b.turn! < 0.98 * Math.PI && b.t <= (h / Math.sin((Math.PI - b.turn!) / 2) - h) * 1.02 + fine)) left.push({ ...b, neck: true });
  }
  let back = got.map((c) => relaxed(c, h));
  // 목의 양쪽에서 들어온 공구의 원이 겹치면 그 사이의 살은 없어졌다: 되돌린 둘레가 서로 가로지르므로 겹친 몫을 잘라 낸다
  if (tangled(back.flatMap((c) => c.edges), 2 * r1, fine)) {
    const cut = yield* rings(got.flatMap((c) => c.edges.map((e): Spot => ({ e, side: -side as 1 | -1, home: c.of[0]!.home }))), h, fine);
    if (!cut?.length) return { fail: ['shape'] };
    back = cut;
  }
  return { rims: back.map((c) => ({ ...c, of: c.edges.map((e): Spot => ({ e, side, home: c.of[0]!.home })) })), left, paths: got };
}
export function* makeEdge(a: EdgeAsk): Generator<void, EdgeMade | [DrawFault, ...number[]]> {
  const { edge, cone, mm } = a;
  const fine = 0.004 / mm;
  const every = [...a.loops, ...a.islands];
  if (!every.length) return ['none'];
  // ── 공구 ──
  if (!(cone.point > 0 && cone.point < 180) || cone.tip >= a.dia) return ['edge-cone', cone.point, cone.tip, a.dia];
  const { deep, d, reach, tan } = coneAt(cone, edge);
  if (d <= fine) return ['edge-point'];
  if (2 * reach > a.dia + 1e-9) return ['edge-dia', 2 * reach, a.dia];
  const low = a.top - deep - edge.lift;
  if (edge.down && edge.last! > edge.down + 1e-9) return ['edge-last', edge.last!, edge.down];
  const bites = bitesOf(deep, edge.down, edge.last);
  if (bites.length * every.reduce((n, l) => n + l.length, 0) > 2e5) return ['many', bites.length];
  if (edge.done && low <= edge.done.floor + 1e-9) return ['edge-floor', low, edge.done.floor];
  const cross = crossed([...every, ...edge.avoid], fine);
  if (cross) return ['cross-loops', ...cross];
  yield;

  // 하향이면 살이 가는 쪽의 오른쪽에 있다: 공구는 윤곽의 왼쪽
  const side = a.up ? -1 : 1;
  const face = (l: readonly Edge[], solid: boolean): Edge[] => (solid !== a.up ? reversed(l) : [...l]);
  const nominal = [...a.loops.map((l) => face(l, false)), ...a.islands.map((l) => face(l, true))];
  const sizes = a.loops.map((l) => Math.abs(areaOf(l)));
  /** 공구가 다니는 자리: 안쪽으로 다닐 윤곽은 제 안, 섬은 그것을 품은 가장 작은 윤곽의 안, 아니면 부품의 밖 */
  const homes = new Map(nominal.map((l, i) => [l, i < a.loops.length ? i : a.loops.reduce((q, b, k) => ((q < 0 || sizes[k]! < sizes[q]!) && within(l, b) ? k : q), -1)]));
  // ── 실제의 모서리 ──
  const slack = 0.02 / mm;
  const old = edge.done ? [] : a.past.map((p) => ({ r: p.r, w: new Walls(2 * p.r, p.runs.flatMap((q) => (q.z <= low + slack / 20 ? [q.e] : []))) }));
  const groups = new Map<number, Edge[][]>();
  for (const l of nominal) {
    let r1 = edge.done ? edge.done.prior / 2 : 0;
    if (!edge.done) {
      // 그 윤곽에 닿은 가장 가는 공구. 한 점에서만 닿거나 닿지 못한 섬이면 가장 가까이 지난 공구다: 함께 둘러야 목의 어귀가 드러난다
      let least = Infinity;
      for (const { r, w } of old) {
        let gap = Infinity;
        // 지금까지의 답보다 두 배 넘게 먼 것은 끝까지 재지 않는다
        for (const e of l) for (const s of [0, 0.25, 0.5, 0.75]) gap = Math.min(gap, ((p) => w.dist(p[0], p[1], r + 2 * Math.min(least, gap) + slack) - r)(pointAt(e, s)));
        gap = Math.max(gap, slack);
        if (gap < least - 1e-9 || (gap < Infinity && gap <= least + 1e-9 && r < r1)) [least, r1] = [gap, r];
      }
    }
    // 공구만 한 온 원(드릴의 구멍)에는 남은 귀가 없고, 반지름만큼 떨어진 길도 없다
    const key = l.every((e) => e.r > 0 && e.sweep * side > 0 && e.r < r1 + 1e-3 / mm && Math.hypot(e.cx - l[0]!.cx, e.cy - l[0]!.cy) < 1e-3 / mm) ? 0 : r1;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const rims: Chain<Spot>[] = [];
  const left: Left[] = [];
  for (const [r1, l] of groups) {
    const own = l.map((q): Chain<Spot> => ({ edges: q, of: q.map((e): Spot => ({ e, side, home: homes.get(q)! })), closed: true }));
    if (!r1) {
      for (const c of own) rims.push(c);
      continue;
    }
    let got = yield* brim(own, r1, fine / 200, side, !!edge.done, edge.wide, fine);
    // 654차: 폭이 앞 공구와 꼭 같은 목은 앞의 가공이 0.0004 mm 당겨 지나갔을 수 있다(craft-draw.ts makeDraw). 그러면 여기서도 당겨 지나간 둘레로 본다
    if ('fail' in got || got.left.length) {
      const again = yield* brim(own, r1, fine / 10, side, !!edge.done, edge.wide, fine);
      /** 앞의 가공이 지나지 않은 점의 수(이미 깎아 둔 부품이면 모른다) */
      const missed = (q: Extract<Brim, { rims: unknown }>): number => {
        let n = 0;
        if (!edge.done) for (const c of q.paths) for (const p of along(c.edges, r1 / 4)) if (!old.some((o) => o.r === r1 && o.w.dist(p.x, p.y, 2 * slack) <= slack)) n++;
        return n;
      };
      if (!('fail' in again) && ('fail' in got || (opened(got.paths, again.paths, r1) && missed(again) <= missed(got)))) got = again;
    }
    if ('fail' in got) return got.fail;
    for (const q of got.left) left.push(q);
    for (const q of got.rims) rims.push(q);
  }
  const wallEdges = rims.flatMap((c) => c.edges);
  const walls = new Walls(Math.max(d, 1e-3) * 2, wallEdges);
  yield;

  // ── 길 ──
  const d0 = d - fine / 200;
  const paths = yield* rings(rims.flatMap((c) => c.of), d0, fine);
  if (!paths) return ['shape'];
  const near = wallsIn(paths, Math.max(d, fine) * 2);
  for (const { edges, of } of rims) {
    const got = paths.length ? yield* leftOf(edges, side, near(of[0]!.home), d, 0, fine) : { x: edges[0]!.ax, y: edges[0]!.ay };
    if (!Array.isArray(got)) return ['edge-tight', got.x, got.y, 2 * d];
    for (const q of got) left.push(q);
  }

  // ── 공구가 닿는 데 ──
  const avoid = new Walls(2 * reach, edge.avoid.flat());
  const air = new Air(a.past, a.inside, slack, a.high);
  const rimShelf = new Shelf<null>(2 * reach);
  for (const e of wallEdges) rimShelf.add(e, null);
  /** 모서리의 저쪽(깎을 살 쪽)인가 */
  const beyond = (x: number, y: number, u: number, v: number): boolean => {
    const over = (ray: Edge): boolean => rimShelf.near(...ballOf(ray), (e) => meets(ray, e).length > 0);
    // 658차: 두 토막이 이어지는 점을 꼭 지나는 선은 어느 쪽과도 만나지 않는다고 나올 수 있다. 머리카락만큼 비켜 한 번 더 본다
    const by = fine / 4 / (Math.hypot(u - x, v - y) || 1);
    return over(lineEdge(x, y, u, v)) || over(lineEdge(x, y, u + (v - y) * by, v - (u - x) * by));
  };
  const recessed = a.top < a.high - fine;
  /** 공구의 끝에서 이 반지름인 데의 높이 */
  const surface = (rho: number): number => low + Math.max(0, rho - cone.tip / 2) / tan;
  /**
   * 볼 둘레들. 높이 h의 넓은 살은 날이 h에서 뻗는 반지름보다 가까우면 닿으므로, 살의 윗면이 될 수 있는 높이마다(소재의 윗면, 앞의 가공이 옆으로 깎은 높이들) 그 반지름의 바로 안을 촘촘히 돈다.
   * 그 사이의 작은 것은 셋으로 나눈 둘레에서 본다
   */
  const levels = [...new Set([a.high, a.top, ...a.past.flatMap((p) => p.floors)])].filter((h) => h > low + fine && h <= a.high);
  const rounds = [
    ...[cone.tip / 2, (cone.tip + reach) / 3, (cone.tip / 2 + 2 * reach) / 3].map((rho) => ({ rho, n: 24 })),
    ...levels.map((h) => ({ rho: Math.min(a.dia / 2, cone.tip / 2 + (h - low) * tan) - slack, n: 48 })),
  ].filter((q, k, l) => q.rho > 0 && !l.slice(k + 1).some((v) => Math.abs(v.rho - q.rho) < slack));
  /** 가운데가 그 점에 있을 때 닿으면 안 되는 살에 닿는 데 */
  const hitAt = (x: number, y: number): [number, number] | null => {
    if (edge.done) return null;
    if (!air.clear(x, y, low)) return [x, y];
    for (const { rho, n } of rounds)
      for (let k = 0; k < n; k++) {
        const [u, v] = [x + rho * Math.cos((2 * k * Math.PI) / n), y + rho * Math.sin((2 * k * Math.PI) / n)];
        // 윗면보다 위에서는(더 낮은 데의 모서리) 모서리의 저쪽이라도 더 높은 살에 닿으면 안 된다
        if (!air.clear(u, v, surface(rho)) && (rho > reach || !beyond(x, y, u, v))) return [u, v];
      }
    return null;
  };
  // 이미 깎아 둔 부품의 낮은 모서리면, 닿으면 안 되는 윤곽이 더 높이 서 있는지 모른다: 가장 굵은 데까지 뗀다
  const keep = recessed && edge.done ? a.dia / 2 : reach;
  const hits = (e: Edge): [DrawFault, number, number] | null => {
    if (edge.avoid.length && !holds(e, (x, y) => avoid.dist(x, y, keep + lengthOf(e)), keep - fine / 4, fine)) {
      const p = [...Array(17)].map((_, k) => pointAt(e, k / 16)).reduce((q, v) => (avoid.dist(...(v as [number, number])) < avoid.dist(...(q as [number, number])) ? v : q));
      return ['edge-hit', p[0], p[1]];
    }
    const n = Math.max(1, Math.ceil(lengthOf(e) / (reach / 4)));
    for (let k = 0; k <= n; k++) {
      const got = hitAt(...(pointAt(e, k / n) as [number, number]));
      if (got) return ['edge-solid', ...got];
    }
    return null;
  };
  let n = 0;
  for (const c of paths)
    for (const e of c.edges) {
      if (++n % 16 === 0) yield;
      const got = hits(e);
      if (got) return got;
    }

  left.sort((p, q) => q.t - p.t);
  if (left.length && a.stop) return ['edge-left', left.length, left[0]!.t, left[0]!.x, left[0]!.y];

  // ── 차례와 들고 나는 데 ──
  const way = new Way(5e4 / mm, fine);
  const rest = [...paths];
  let begun = false;
  while (rest.length) {
    yield;
    const far = (c: Chain<Rim>): number => (begun ? c.edges.reduce((q, e) => Math.min(q, distanceTo(e, way.x, way.y)), Infinity) : boxOf(c.edges)[0] + boxOf(c.edges)[1]);
    let k = 0;
    for (const [i, c] of rest.entries()) if (far(c) < far(rest[k]!) - 1e-9) k = i;
    const [c] = rest.splice(k, 1) as [Chain<Spot>];
    const road = new Road(c);
    /** 날이 윗모서리에서 벗어난 자리에서 접하며 들어간다. 자리가 없으면 가운데의 빈 데나 길 위에서 바로 */
    const rho = edge.wide + fine;
    let come: Edge | null = null;
    let quit: Edge | null = null;
    let at = 0;
    let sum = 0;
    const tries = [...c.edges.map((e) => (sum += lengthOf(e)) - lengthOf(e) / 2), ...Array.from({ length: 24 }, (_, i) => (i * road.length) / 24)].map((l) => ({ l, by: ((p) => (begun ? Math.hypot(p[0] - way.x, p[1] - way.y) : p[0] + p[1]))(road.at(l)) }));
    tries.sort((p, q) => p.by - q.by);
    for (const { l } of tries.slice(0, 64)) {
      const [p, h] = [road.at(l), road.heading(l)];
      const [cx, cy] = [p[0] - side * h[1] * rho, p[1] + side * h[0] * rho];
      const [i, o] = [arcEdge(cx, cy, rho, Math.atan2(-h[1], -h[0]), (side * Math.PI) / 2), arcEdge(cx, cy, rho, Math.atan2(p[1] - cy, p[0] - cx), (side * Math.PI) / 2)];
      const ok = (e: Edge): boolean => holds(e, (x, y) => walls.dist(x, y, 2 * reach + rho), d0, fine) && !hits(e);
      if (walls.dist(i.ax, i.ay) < reach - fine || walls.dist(o.bx, o.by) < reach - fine || !ok(i) || !ok(o)) continue;
      [come, quit, at] = [{ ...i, bx: p[0], by: p[1] }, { ...o, ax: p[0], ay: p[1] }, l];
      break;
    }
    if (!come && areaOf(c.edges) * side > 0) {
      // 작은 구멍: 가장 넓은 데의 가운데에서 내려가 곧게
      const mid = deepest(boxOf(c.edges), (x, y) => walls.dist(x, y), fine);
      let best: P2 | null = null;
      for (let i = 0; i < 48; i++) {
        const p = road.at((i * road.length) / 48);
        if (!best || Math.hypot(p[0] - mid.x, p[1] - mid.y) < Math.hypot(best[0] - mid.x, best[1] - mid.y) - fine) [best, at] = [p, (i * road.length) / 48];
      }
      const line = lineEdge(mid.x, mid.y, ...best!);
      if (mid.d >= d0 && holds(line, (x, y) => walls.dist(x, y, 4 * reach), d0, fine) && !hits(line)) [come, quit] = [line, lineEdge(...best!, mid.x, mid.y)];
    }
    const start = come ? ([come.ax, come.ay] as const) : road.at(at);
    if (begun) {
      way.to(0, way.x, way.y, a.safe);
      way.to(0, start[0], start[1], a.safe);
      way.to(0, start[0], start[1], Math.min(a.safe, a.top + a.gap));
    }
    begun = true;
    /** 다음 층으로: 나온 자리에서 들어갈 자리까지 그 높이에서 곧게 갈 수 있으면 그대로, 아니면 위로 */
    const over = come && quit && Math.hypot(quit.bx - come.ax, quit.by - come.ay) > 1e-9 ? lineEdge(quit.bx, quit.by, come.ax, come.ay) : null;
    const flat = !over || (holds(over, (x, y) => walls.dist(x, y, 4 * reach), d0, fine) && !hits(over));
    const loop = road.slice(at, at + road.length).edges;
    let gone = 0;
    for (const [i, bite] of bites.entries()) {
      const z = i === bites.length - 1 ? low : a.top - (gone += bite) - edge.lift;
      if (i && over) {
        if (flat) way.to(2, start[0], start[1], way.z);
        else {
          way.to(0, way.x, way.y, a.safe);
          way.to(0, start[0], start[1], a.safe);
          way.to(0, start[0], start[1], Math.min(a.safe, a.top + a.gap));
        }
      }
      way.to(1, start[0], start[1], z);
      if (come) way.run(2, [come], z);
      way.run(2, loop, z);
      if (quit) way.run(2, [quit], z);
      if (i % 64 === 63) yield;
    }
  }
  return { steps: way.steps, bites, rings: paths.length, left, wide: [], tabs: [], wall: paths.flatMap((c) => c.edges), dives: paths.length, thin: yield* lands(rims, side, edge.wide, a.inside, fine), rim: wallEdges, low, reach };
}

/**
 * 양쪽에서 모따기를 내거나 소재의 옆이 가까워 윗면이 남지 않는 벽. 모서리의 점마다 살 쪽으로 반지름 w의 원을 대어, 그 안에 다른 모서리가 들면 벽이 2w보다 얇다.
 * 볼록한 귀의 두 변도 원 안에 들지만 얇은 벽이 아니다: 모서리를 따라간 거리가 곧은 거리의 세 배를 넘지 않는다
 */
function* lands(rims: readonly Chain<Rim>[], side: 1 | -1, w: number, inside: (x: number, y: number) => number, fine: number): Generator<void, { x: number; y: number; t: number }[]> {
  const shelf = new Shelf<{ k: number; at: number }>(4 * w);
  const long = rims.map((c) => c.edges.reduce((q, e) => q + lengthOf(e), 0));
  for (const [k, c] of rims.entries()) {
    let at = 0;
    for (const e of c.edges) {
      shelf.add(e, { k, at });
      at += lengthOf(e);
    }
  }
  const out: { x: number; y: number; t: number }[] = [];
  let count = 0;
  for (const [k, c] of rims.entries()) {
    let at = 0;
    for (const e of c.edges) {
      const len = lengthOf(e);
      const n = Math.max(1, Math.ceil(len / (w / 2)));
      for (let j = 0; j < n; j++) {
        if (++count % 512 === 0) yield;
        const s = (j + 0.5) / n;
        const [[x, y], [hx, hy]] = [pointAt(e, s), headingAt(e, s)];
        const [u, v] = [x + side * hy * w, y - side * hx * w];
        let t = Infinity;
        const edge = inside(x, y);
        if (edge > fine && edge < w - fine) t = edge;
        shelf.near(u, v, w, (f, q) => {
          if (distanceTo(f, u, v) >= w - 2 * fine) return false;
          const chord = distanceTo(f, x, y);
          if (q.k === k) {
            const far = Math.abs(q.at + lengthOf(f) / 2 - at - len * s);
            const round = Math.min(far, long[k]! - far) - lengthOf(f) / 2;
            if (round < 3 * chord) return false;
          }
          t = Math.min(t, chord);
          return false;
        });
        if (t < Infinity) out.push({ x, y, t });
      }
      at += len;
    }
  }
  const kept: typeof out = [];
  for (const p of out.sort((q, r) => q.t - r.t)) if (kept.length < 50 && !kept.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 4 * w + p.t)) kept.push(p);
  return kept;
}
