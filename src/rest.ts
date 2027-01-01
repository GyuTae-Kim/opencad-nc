/**
 * 641차: 남은 살 깎기 — 큰 공구가 들어가지 못해 안쪽 귀와 좁은 틈에 남긴 살을 작은 평 엔드밀로 마저 깎는 길(순수 셈 — 평면 도형은 rest-curve.ts, 글은 rest-write.ts, 화면은 src/app/rest-ui.ts).
 *
 * **윤곽**(rimsOf)
 *
 * | 프로그램이 적은 것 | 윤곽 |
 * |---|---|
 * | 반경 보정을 켠 길(옮긴 거리를 앎) | 적힌 길 그대로 |
 * | 도면에서 지은 프로그램(650차 — rims) | 도면의 선 그대로 |
 * | 공구의 가운데 길 | 모른다. 사용자가 그렇다고 할 때만(walls) 공구가 만든 벽을 늘여 만나는 데까지를 윤곽으로 본다 |
 *
 * 어느 쪽이든 바로 바깥에 살이 남아 있는 데만 벽이다(isWall): 들어가고 나오는 길, 뒤에 다른 가공이 걷어 낸 벽은 윤곽이 아니다.
 *
 * **길**: 윤곽의 바닥 높이마다, 위에서부터 한 층(down)씩. 층마다 모든 윤곽에서 같은 거리(공구 반지름 + 여유 + 옆 폭의 몇 배)만큼 떨어진 길을 바깥 것부터 돌며, 공구 밑에 아직 살이 있는 데만 깎는다.
 * 그래서 옆으로 먹는 두께는 side를 넘지 않고, 이웃한 벽과 섬도 파고들지 않는다. 내려가는 데와 들어가고 나오는 원호는 **본 프로그램이 이미 깎은 자리** 안에서만 정한다. 없으면 짓지 않는다.
 *
 * **남은 살의 두께**: 윤곽의 점에서 공구가 지나간 데까지의 거리. 직선끼리의 귀면 R(1 ÷ sin(각 ÷ 2) − 1)이다.
 *
 * 짓지 않는 귀에는 까닭(RestWhy)을 준다. 일의 양: 층 수 × 겹 수 × 윤곽의 길이 ÷ (공구 반지름 ÷ 4) × 곁의 이동 수.
 */
import { FLAG_MACHINE_EST, MOVE_ARC, MOVE_DRILL, MOVE_RAPID } from './model';
import { Road, Shelf, arcEdge, distanceTo, headingAt, lengthOf, lineEdge, part, pointAt, relaxed, ringsAt, shifted, type Chain, type Edge, type P2, type Rim } from './rest-curve';
import type { SimMoves } from './sim/engine';
import { prepareTool, type SimTool } from './sim/tool';
import type { CompPlan } from './sim/via';
import { Track } from './swap';

export interface RestAsk {
  /** 프로그램의 이동(적힌 길)과 줄 */
  written: SimMoves & { line: ArrayLike<number> };
  /** 공구 가운데의 길(반경 보정으로 옮긴 것). 옮기지 않았으면 적힌 길과 같다. of = 적힌 길의 이동 */
  path: SimMoves;
  of: ArrayLike<number>;
  plan: Pick<CompPlan, 'steps'> | null;
  /** 공구들. sure = 지름을 안다 */
  tools: readonly { number: number; tool: SimTool; sure: boolean }[];
  /** 소재 윗면 */
  top: number;
  /** 작은 공구: 지름 · 날 길이 · 공구 끝에서 홀더까지 */
  dia: number;
  flute: number;
  reach: number;
  /** 한 번에 내려가는 깊이 · 옆으로 먹는 폭 · 벽에 남길 여유 · 도면의 귀 반지름(없으면 null) */
  down: number;
  side: number;
  leave: number;
  corner: number | null;
  /** 가운데 길이 만든 벽을 늘여 만나는 데를 윤곽으로 본다 */
  walls: boolean;
  /** 650차: 도면에서 지은 프로그램이면 그 도면의 윤곽(craft-rest.ts). 그 줄들의 벽은 묻지 않는다 */
  rims?: readonly RestRim[];
  /** 이보다 얇게 남은 살은 세지 않는다(짧은 직선으로 이은 귀의 마디마다 남는 것) */
  least: number;
  /** 화면의 1이 몇 mm인가 */
  mm: number;
}
/** 도면의 윤곽 한 토막과 공구가 있는 쪽, 바닥, 그것을 따라 돈 줄 [처음, 끝), 공구의 반지름과 벽에 남긴 살 */
export interface RestRim extends Rim {
  floor: number;
  from: number;
  to: number;
  r: number;
  leave: number;
}
/** narrow = 공구가 들어가지 못함, slot = 온 폭을 먹어야 함, entry = 내려갈 자리가 없음, flute · reach = 길이가 모자람, stock = 벽 전체에 여유가 남아 있음, round = 큰 공구의 바닥 귀가 둥긂, foreign = 모르는 살에 닿음, part = 들어가는 데까지만 깎음(cut이 있다) */
export type RestWhy = 'part' | 'narrow' | 'slot' | 'entry' | 'flute' | 'reach' | 'stock' | 'round' | 'foreign';
/** 살이 남은 자리 하나 */
export interface RestPlace {
  at: [x: number, y: number, z: number];
  /** 벽을 낸 줄 */
  line: number;
  /** 가장 두꺼운 데의 두께: 지금과, 마저 깎은 뒤 */
  before: number;
  after: number;
  why: RestWhy | null;
  /** 있어야 하는 길이(flute · reach), 벽에 남은 두께(stock) */
  need: number;
  /** 이 자리를 깎는 길의 번호(cuts의 것). 없으면 −1 */
  cut: number;
}
/** 0 급속, 1 내려가는 이송, 2 깎는 이송. 원호면 arc */
interface RestStep {
  how: 0 | 1 | 2;
  x: number;
  y: number;
  z: number;
  arc?: { cx: number; cy: number; sweep: number };
}
/** 귀 하나(이어진 귀들)를 깎는 길. 첫 점의 위까지는 부르는 쪽이 데려온다 */
export interface RestCut {
  floor: number;
  levels: number;
  steps: RestStep[];
}
export interface RestMade {
  places: RestPlace[];
  cuts: RestCut[];
  /** 묻지 않아 짓지 않은, 가운데 길의 벽이 만든 귀의 수(walls가 거짓일 때) */
  unknown: number;
  /** 윤곽을 적은 가공이 없다 */
  bare: boolean;
  /** 층마다 서 있는 벽(지은 글을 다시 볼 때) */
  guards: { z: number; walls: Edge[] }[];
}

interface Wall extends Rim {
  floor: number;
  line: number;
  /** 공구가 이 벽에서 떨어져 지나간 거리: 이 안의 살은 윤곽이 비어 있다고 말한 데다 */
  band: number;
  /** 일부러 남긴 벽의 여유(없으면 0) */
  thick: number;
  flat: boolean;
  /** 처음의 벽(자른 것이면) */
  whole: Wall;
}
interface Sweep {
  z: number;
  r: number;
}

/** 이미 깎인 데: 높이가 그대로인 평 엔드밀의 길은 그대로 셈하고, 나머지(기운 길 · 둥근 날 · 드릴)는 swap.ts의 셈으로 */
class Cleared {
  private readonly shelf: Shelf<Sweep>;
  private most = 0;
  /** far = 재는 두께의 한도 */
  constructor(size: number, private readonly far: number, private readonly other: Track | null) {
    this.shelf = new Shelf(size);
  }
  add(e: Edge, z: number, r: number): void {
    this.shelf.add(e, { z, r });
    this.most = Math.max(this.most, r);
  }
  /** 그 점이 깎인 데에서 얼마나 떨어졌나(깎였으면 0). enough보다 가까운 것이 드러나면 그친다 */
  gap(x: number, y: number, z: number, enough: number): number {
    let best = this.far;
    this.shelf.near(x, y, this.most + enough, (e, v) => {
      if (v.z <= z + 1e-9) best = Math.min(best, distanceTo(e, x, y) - v.r);
      return best <= enough;
    });
    if (best > enough && this.other) best = Math.min(best, this.other.far(x, y, z, enough));
    return Math.max(0, best);
  }
  /** 남은 살의 두께: 가까운 데가 멀어도 끝까지 */
  thick(x: number, y: number, z: number): number {
    let best = this.far;
    this.shelf.near(x, y, this.far + this.most, (e, v) => {
      if (v.z <= z + 1e-9) best = Math.min(best, distanceTo(e, x, y) - v.r);
      return best <= 0;
    });
    return Math.max(0, Math.min(best, this.other ? this.other.far(x, y, z) : Infinity));
  }
  /** 지나간 길 하나가 원(반지름 r)을 통째로 덮나 */
  holds(x: number, y: number, r: number, z: number, skin: number): boolean {
    return this.shelf.near(x, y, Math.max(0, this.most - r + skin), (e, v) => v.z <= z + 1e-9 && distanceTo(e, x, y) <= v.r - r + skin);
  }
}

const RINGS = [[1, 48], [0.8, 32], [0.55, 20], [0.3, 10], [0, 1]] as const;

interface Limits {
  /** 적은 자리의 반올림과, 살로 볼 두께, 벽의 바깥을 보는 거리 */
  skin: number;
  thin: number;
  out: number;
}
const limitsOf = (mm: number): Limits => ({ skin: 0.004 / mm, thin: 0.01 / mm, out: 0.05 / mm });
function edgeOf(m: SimMoves, i: number): Edge {
  const [ax, ay, bx, by] = [m.points[i * 3]!, m.points[i * 3 + 1]!, m.points[i * 3 + 3]!, m.points[i * 3 + 4]!];
  const g = m.arc[i]!;
  if (m.kind[i] !== MOVE_ARC || g < 0) return lineEdge(ax, ay, bx, by);
  const [cx, cy] = [m.arcCenter[g * 3]!, m.arcCenter[g * 3 + 1]!];
  // 두 끝은 적힌 자리 그대로 둔다(이웃과 이어지게)
  return { ...arcEdge(cx, cy, Math.hypot(ax - cx, ay - cy), Math.atan2(ay - cy, ax - cx), m.arcSweep[g]!), ax, ay, bx, by };
}
/** 가장 굵은 공구의 반지름 */
const bigOf = (a: RestAsk): number => a.tools.reduce((v, t) => Math.max(v, t.tool.diameter / 2), a.dia / 2);
const isLevel = (p: SimMoves, i: number): boolean => Math.abs(p.points[i * 3 + 5]! - p.points[i * 3 + 2]!) < 1e-7;
const isUpright = (p: SimMoves, i: number): boolean => Math.hypot(p.points[i * 3 + 3]! - p.points[i * 3]!, p.points[i * 3 + 4]! - p.points[i * 3 + 1]!) < 1e-9 && p.arc[i]! < 0;
/** 본 프로그램이 깎은 데 */
function* clearedBy(a: RestAsk): Generator<number, Cleared> {
  const { path: p, top, mm } = a;
  const tools = new Map(a.tools.map((t) => [t.number, t]));
  const flags = Uint16Array.from(p.flags);
  const exact: number[] = [];
  let rough = 0;
  for (let i = 0; i < p.count; i++) {
    const plain = tools.get(p.tool[i]!)?.tool.kind === 'flat' && (isLevel(p, i) || isUpright(p, i)) && (p.arc[i]! < 0 || !p.arcPlane[p.arc[i]!]);
    if (p.kind[i] === MOVE_RAPID || flags[i]! & FLAG_MACHINE_EST) flags[i] = flags[i]! | FLAG_MACHINE_EST;
    else if (plain) {
      flags[i] = flags[i]! | FLAG_MACHINE_EST;
      if (Math.min(p.points[i * 3 + 2]!, p.points[i * 3 + 5]!) < top) exact.push(i);
    } else rough++;
  }
  const other = rough ? new Track({ moves: { ...p, flags }, tools: a.tools.map((t) => ({ number: t.number, tool: prepareTool({ kind: t.tool.kind, diameter: t.tool.diameter, corner: t.tool.corner, angle: t.tool.angle, ...(t.tool.tip ? { tip: t.tool.tip } : {}) }), key: '' })), scale: 1 }, Int32Array.from({ length: p.count }, (_, i) => i), top, 0.0005 / mm) : null;
  const big = bigOf(a);
  const was = new Cleared(4 * big, 6 * big, other);
  for (const [k, i] of exact.entries()) {
    was.add(edgeOf(p, i), Math.min(p.points[i * 3 + 2]!, p.points[i * 3 + 5]!), tools.get(p.tool[i]!)!.tool.diameter / 2);
    if (k % 4096 === 4095) yield 0;
  }
  return was;
}
/** 원(반지름 r) 밑에 아직 살이 있나. own = 지금까지 지은 길이 깎은 데 */
function bitesAt(was: Cleared, own: Cleared | null, x: number, y: number, r: number, z: number, { skin, thin }: Limits): boolean {
  if (was.holds(x, y, r, z, skin) || own?.holds(x, y, r, z, skin)) return false;
  for (const [q, n] of RINGS) for (let k = 0; k < n; k++) if (leftAt(was, own, x + (r - skin) * q * Math.cos((k * 2 * Math.PI) / n), y + (r - skin) * q * Math.sin((k * 2 * Math.PI) / n), z, thin)) return true;
  return false;
}
const leftAt = (was: Cleared, own: Cleared | null, x: number, y: number, z: number, thin: number): boolean => was.gap(x, y, z, thin / 2) > thin / 2 && (!own || own.gap(x, y, z, thin / 2) > thin / 2);

/** 한 바퀴 돌아온 윤곽이면 그 바퀴의 토막 [from, to]: 앞뒤의 들어가고 나오는 길은 벽이 아니다. 돌아오지 않는 윤곽이면 모두 */
function around(l: readonly Edge[]): { from: number; to: number } {
  const near = 1e-3;
  const size = Math.max(1e-2, l.reduce((v, e) => v + lengthOf(e), 0) / Math.max(1, l.length));
  const shelf = new Shelf<number>(size);
  l.forEach((e, k) => shelf.add(e, k));
  for (let k = 0; k + 1 < l.length; k++) {
    const { ax, ay } = l[k]!;
    let to = -1;
    // 겹쳐 돌면 처음 자리가 뒤 토막의 가운데에 놓인다
    shelf.near(ax, ay, near, (e, j) => {
      if (j > k && (Math.hypot(e.bx - ax, e.by - ay) < near || (j > k + 1 && Math.hypot(e.ax - ax, e.ay - ay) > near && distanceTo(e, ax, ay) < near))) to = Math.max(to, j);
      return false;
    });
    if (to >= 0) return { from: k, to };
  }
  return { from: 0, to: l.length - 1 };
}

export function* makeRest(a: RestAsk): Generator<number, RestMade> {
  const { written: w, path: p, top, mm } = a;
  const r = a.dia / 2;
  const limits = limitsOf(mm);
  const { skin, thin, out } = limits;
  const tools = new Map(a.tools.map((t) => [t.number, t]));
  const big = bigOf(a);
  const level = (i: number): boolean => isLevel(p, i);
  const was = yield* clearedBy(a);
  const uncut = (x: number, y: number, z: number, own: Cleared | null): boolean => leftAt(was, own, x, y, z, thin);
  /** 바로 바깥에 살이 있는 데(요소의 몫) */
  const wallParts = (e: Edge, side: number, z: number): [number, number][] => {
    const len = lengthOf(e);
    const on = (s: number): boolean => {
      const [[x, y], [hx, hy]] = [pointAt(e, s), headingAt(e, s)];
      const [qx, qy] = [x + side * hy * out, y - side * hx * out];
      return was.gap(qx, qy, z, out * 0.4) > out * 0.4;
    };
    const n = Math.max(2, Math.ceil(len / (r / 2)));
    // 끝점의 바깥은 이웃한 벽의 것이라 조금 안에서 본다
    const inside = Math.min(0.25, (out * 2) / Math.max(len, 1e-9));
    const at = Array.from({ length: n + 1 }, (_, k) => (k === 0 ? inside : k === n ? 1 - inside : k / n));
    const got = at.map(on);
    const edge = (s0: number, s1: number, first: boolean): number => {
      let [lo, hi] = [s0, s1];
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        if (on(mid) === first) lo = mid;
        else hi = mid;
      }
      return (lo + hi) / 2;
    };
    const list: [number, number][] = [];
    for (let k = 0; k <= n; k++) {
      if (!got[k]) continue;
      const from = k === 0 ? 0 : edge(at[k - 1]!, at[k]!, false);
      while (k < n && got[k + 1]) k++;
      list.push([from, k === n ? 1 : edge(at[k]!, at[k + 1]!, true)]);
    }
    return list.filter(([s, t]) => (t - s) * len > 1e-6);
  };

  // ── 윤곽 ──
  const walls: Wall[] = [];
  const heads = new Shelf<Wall>(big);
  const put = (e: Edge, side: 1 | -1, floor: number, line: number, band: number, thick: number, isFlat: boolean): void => {
    const near = (u: number, v: number): boolean => Math.abs(u - v) < 1e-4;
    let had: Wall | null = null;
    heads.near(e.ax, e.ay, 1e-4, (_, x) => {
      if (x.side === side && near(x.e.ax, e.ax) && near(x.e.ay, e.ay) && near(x.e.bx, e.bx) && near(x.e.by, e.by) && near(x.e.r, e.r) && near(x.e.sweep, e.sweep)) had = x;
      return !!had;
    });
    const twin = had as Wall | null;
    if (twin) {
      // 층마다 도는 같은 윤곽: 가장 깊은 바닥, 가장 얇은 여유
      twin.thick = Math.min(twin.thick, thick);
      if (floor < twin.floor - 1e-9) [twin.floor, twin.line, twin.flat] = [floor, line, isFlat];
      twin.band = Math.max(twin.band, band);
      return;
    }
    const x = { e, side, floor, line, band, thick, flat: isFlat } as Wall;
    x.whole = x;
    walls.push(x);
    heads.add(lineEdge(e.ax, e.ay, e.ax, e.ay), x);
  };
  /** 윤곽을 적은 이동 */
  const told = new Uint8Array(w.count);
  let known = 0;
  for (const s of a.plan?.steps ?? []) {
    const t = tools.get(s.tool);
    if (!t || s.why === 'ask' || s.why === 'cone' || !(s.radius >= t.tool.diameter / 4) || s.run.frame || s.run.plane) continue;
    known++;
    const side = (s.run.side === 1) !== !!s.run.mirror ? 1 : -1;
    const end = Math.min(s.run.end, w.count);
    told.fill(1, s.run.first, end);
    let i = s.run.first;
    const flatways = (k: number): boolean => Math.hypot(w.points[k * 3 + 3]! - w.points[k * 3]!, w.points[k * 3 + 4]! - w.points[k * 3 + 1]!) > 1e-7 || w.arc[k]! >= 0;
    // 보정이 켜지는 첫 이동은 윤곽이 아니다(급속으로 켜면 그 급속들)
    while (i < end && !flatways(i)) i++;
    if (w.kind[i] === MOVE_RAPID) while (i < end && (w.kind[i] === MOVE_RAPID || !flatways(i))) i++;
    else i++;
    /** 한 높이에서 이어 돈 윤곽 */
    let loop: { e: Edge; line: number }[] = [];
    let z = 0;
    const close = (): void => {
      const { from, to } = around(loop.map((x) => x.e));
      loop.forEach((x, k) => k >= from && k <= to && put(x.e, side, z, x.line, s.radius, Math.max(0, s.radius - t.tool.diameter / 2), t.tool.kind === 'flat'));
      loop = [];
    };
    for (; i < end; i++) {
      const z0 = w.points[i * 3 + 2]!;
      const cut = w.kind[i] !== MOVE_RAPID && !(w.flags[i]! & FLAG_MACHINE_EST) && flatways(i) && Math.abs(w.points[i * 3 + 5]! - z0) <= 1e-7 && z0 < top;
      if (loop.length && (!cut || z0 !== z)) close();
      if (!cut) continue;
      z = z0;
      loop.push({ e: edgeOf(w, i), line: w.line[i]! });
    }
    close();
  }
  // ── 도면의 윤곽 ──
  if (a.rims?.length) {
    const roads = new Shelf<number>(4 * big);
    for (let i = 0; i < p.count; i++) if (p.kind[i] !== MOVE_RAPID && level(i)) roads.add(edgeOf(p, i), i);
    yield 0.01;
    for (const [k, q] of a.rims.entries()) {
      known++;
      // 벽을 낸 줄: 그 바닥에서 가장 가까이 지난 이동
      const [x, y] = pointAt(q.e, 0.5);
      let [line, far] = [q.from, Infinity];
      roads.near(x, y, q.r + q.leave + out, (e, i) => {
        const l = w.line[a.of[i]!]!;
        if (l < q.from || l >= q.to || Math.abs(p.points[i * 3 + 2]! - q.floor) > skin) return false;
        const d = distanceTo(e, x, y);
        if (d < far - 1e-9) [line, far] = [l, d];
        return false;
      });
      put(q.e, q.side, q.floor, line, q.r + q.leave, q.leave, true);
      if (k % 1024 === 1023) yield 0.02;
    }
    // 이 줄들의 벽은 이미 안다(가공 하나에 구간 하나)
    const spans = [...new Map(a.rims.map((q) => [q.from, q.to]))];
    for (let i = 0; i < w.count; i++) if (spans.some(([from, to]) => w.line[i]! >= from && w.line[i]! < to)) told[i] = 1;
  }
  yield 0.02;
  // ── 가운데 길이 만든 벽 ──
  const guessed: { e: Edge; side: 1 | -1; z: number; line: number; r: number; flat: boolean }[][] = [];
  let unknown = 0;
  let run: number[] = [];
  const centers = (): void => {
    const list = run;
    run = [];
    if (list.length < 2) return;
    const t = tools.get(p.tool[list[0]!]!)!.tool;
    const [R, z] = [t.diameter / 2, p.points[list[0]! * 3 + 2]!];
    const edges = list.map((i) => edgeOf(p, i));
    const closed = Math.hypot(edges[0]!.ax - edges.at(-1)!.bx, edges[0]!.ay - edges.at(-1)!.by) < 1e-4;
    for (const side of [1, -1] as const) {
      const rims = edges.map((e) => shifted(e, -side * R));
      const solid = rims.map((e) => (e ? wallParts(e, side, z) : []));
      const found: (typeof guessed)[0] = [];
      const ends: { a?: P2; b?: P2 }[] = edges.map(() => ({}));
      for (let k = 0; k < edges.length; k++) {
        const n = k + 1 < edges.length ? k + 1 : closed ? 0 : -1;
        if (n < 0 || !rims[k] || !rims[n] || edges[k]!.r || edges[n]!.r) continue;
        const [[px, py], [qx, qy]] = [headingAt(edges[k]!, 1), headingAt(edges[n]!, 0)];
        const turn = Math.atan2(px * qy - py * qx, px * qx + py * qy);
        if (!(turn * side > 1e-3) || Math.abs(turn) > (Math.PI * 5) / 6 || solid[k]!.at(-1)?.[1] !== 1 || solid[n]![0]?.[0] !== 0) continue;
        const more = R * Math.tan(Math.abs(turn) / 2);
        const worth = a.leave + Math.max(thin, a.least);
        const [x, y] = [rims[k]!.bx + px * more, rims[k]!.by + py * more];
        if (R / Math.cos(turn / 2) - R <= worth || was.thick(x, y, z) <= worth) continue;
        [ends[k]!.b, ends[n]!.a] = [[x, y], [x, y]];
        unknown++;
      }
      rims.forEach((e, k) => {
        if (!e) return;
        const [s, t2] = [ends[k]!.a, ends[k]!.b];
        for (const [u, v] of solid[k]!) {
          const q = part(e, u, v);
          const long = q.r ? q : lineEdge(...(u === 0 && s ? s : ([q.ax, q.ay] as const)), ...(v === 1 && t2 ? t2 : ([q.bx, q.by] as const)));
          found.push({ e: long, side, z, line: w.line[a.of[list[k]!]!]!, r: R, flat: t.kind === 'flat' });
        }
      });
      if (ends.some((q) => q.a)) guessed.push(found);
    }
  };
  for (let i = 0; i < p.count; i++) {
    const i3 = i * 3;
    const cut = p.kind[i] !== MOVE_RAPID && p.kind[i] !== MOVE_DRILL && !(p.flags[i]! & FLAG_MACHINE_EST) && tools.has(p.tool[i]!) && !told[a.of[i]!] && level(i) && p.points[i3 + 2]! < top && (p.arc[i]! < 0 || !p.arcPlane[p.arc[i]!]);
    if (run.length && (!cut || run.at(-1) !== i - 1 || p.tool[i] !== p.tool[i - 1])) centers();
    if (cut) run.push(i);
    if (i % 4096 === 4095) yield 0.02;
  }
  centers();
  // 같은 귀를 층마다 돈 것은 하나로 센다
  if (a.walls) for (const l of guessed) for (const q of l) put(q.e, q.side, q.z, q.line, q.r, 0, q.flat);
  else if (unknown) {
    const seen: P2[] = [];
    unknown = 0;
    for (const l of guessed)
      l.forEach((q, k) => {
        const n = l[(k + 1) % l.length]!;
        if (Math.hypot(q.e.bx - n.e.ax, q.e.by - n.e.ay) > 1e-6 || q.e.r || n.e.r || seen.some(([x, y]) => Math.hypot(x - q.e.bx, y - q.e.by) < thin)) return;
        if (was.thick(q.e.bx, q.e.by, q.z) <= a.leave + Math.max(thin, a.least)) return;
        seen.push([q.e.bx, q.e.by]);
        unknown++;
      });
  }
  yield 0.05;

  // ── 벽마다: 살이 남은 데 ──
  const at = new Map<string, Wall[]>();
  /** 그 높이에 서 있는 벽들 */
  const wallsAt = (z: number): Wall[] => {
    const key = z.toFixed(6);
    let l = at.get(key);
    if (!l) at.set(key, (l = walls.filter((x) => x.floor <= z + 1e-6).flatMap((x) => wallParts(x.e, x.side, z).map(([s, t]) => ({ ...x, e: part(x.e, s, t), whole: x })))));
    return l;
  };
  const goal = a.leave + Math.max(thin, a.least);
  interface Spot {
    pts: P2[];
    tips: P2[];
    walls: Set<Wall>;
    floor: number;
  }
  const spots: Spot[] = [];
  const floors = [...new Set(walls.map((x) => Number(x.floor.toFixed(6))))].sort((x, y) => y - x);
  for (const f of floors) {
    const mine: Spot[] = [];
    for (const x of wallsAt(f)) {
      if (Math.abs(x.floor - f) > 1e-5) continue;
      const len = lengthOf(x.e);
      const n = Math.max(1, Math.ceil(len / (r / 4)));
      let now: Spot | null = null;
      let least = Infinity;
      for (let k = 0; k <= n; k++) {
        const q = pointAt(x.e, k / n);
        const t = was.thick(q[0], q[1], f);
        least = Math.min(least, t);
        if (t > goal) (now ??= mine[mine.push({ pts: [], tips: [q, q], walls: new Set([x.whole]), floor: f }) - 1]!).pts.push(q);
        else now = null;
        if (now) now.tips[1] = q;
      }
      // 여유를 두고 돈 벽이라도 뒤에 다른 길이 걷어 냈으면 남은 것이 없다
      if (least <= goal) x.whole.thick = Math.min(x.whole.thick, a.leave);
    }
    // 맞닿은 것끼리 하나로(요소마다의 두 끝을 본다)
    const ends = (q: Spot): P2[] => q.tips;
    for (let k = 0; k < mine.length; k++)
      for (let j = mine.length - 1; j > k; j--)
        if (ends(mine[j]!).some(([x, y]) => ends(mine[k]!).some(([u, v]) => Math.hypot(x - u, y - v) < r / 100 + 2e-4))) {
          for (const q of mine[j]!.pts) mine[k]!.pts.push(q);
          for (const q of mine[j]!.tips) mine[k]!.tips.push(q);
          for (const q of mine[j]!.walls) mine[k]!.walls.add(q);
          mine.splice(j, 1);
          j = mine.length;
        }
    for (const q of mine) spots.push(q);
  }

  // ── 길 ──
  interface Pass {
    z: number;
    k: number;
    edges: Edge[];
    walls: Wall[];
    pts: P2[];
    /** 들어가고 나오는 원호(없으면 지을 수 없다) */
    inn: Edge | null;
    off: Edge | null;
    bad: RestWhy | null;
  }
  interface Bunch {
    /** 다른 묶음에 합쳤다 */
    into: Bunch | null;
    floor: number;
    high: number;
    passes: Pass[];
  }
  const near = r + a.leave;
  const round = a.corner === null ? near : Math.max(near, a.corner + a.leave);
  const bunches: Bunch[] = [];
  const fences = new Map<number, Shelf<null>>();
  const done = new Cleared(4 * r, 6 * big, null);
  const bites = (x: number, y: number, z: number, own: Cleared | null): boolean => bitesAt(was, own, x, y, r, z, limits);
  /** 앞쪽 반원이 모두 살인가 */
  const full = (x: number, y: number, [hx, hy]: P2, z: number): boolean => {
    const h = Math.atan2(hy, hx);
    for (let k = -6; k <= 6; k++) if (!uncut(x + r * 0.97 * Math.cos(h + (k * Math.PI) / 13), y + r * 0.97 * Math.sin(h + (k * Math.PI) / 13), z, done)) return false;
    return true;
  };
  /** 귀에서는 두 벽에서 함께 다가가, 벽에서 옮긴 거리의 1 ÷ sin(각 ÷ 2)배를 먹는다. 가장 날카로운 귀에서도 side를 넘지 않게 */
  const sharp = (f: number): number => {
    let least = 1;
    const on = [...new Set(spots.flatMap((q) => (q.floor === f ? [...q.walls] : [])))];
    for (const x of on)
      for (const y of on) {
        if (x.side !== y.side || Math.hypot(x.e.bx - y.e.ax, x.e.by - y.e.ay) > 1e-4) continue;
        const [[px, py], [qx, qy]] = [headingAt(x.e, 1), headingAt(y.e, 0)];
        const turn = Math.atan2(px * qy - py * qx, px * qx + py * qy);
        if (turn * x.side > 0) least = Math.min(least, Math.cos(turn / 2));
      }
    return Math.max(0.05, least);
  };
  const sharps = new Map(floors.map((f) => [f, sharp(f)]));
  let step = 0;
  const total = Math.max(1, floors.length);
  for (const f of floors) {
    if (!spots.some((s) => s.floor === f)) {
      step++;
      continue;
    }
    const layers = Math.max(1, Math.ceil((top - f) / a.down - 1e-9));
    const bunch: Bunch[] = [];
    const mates = new Shelf<Bunch>(4 * r);
    const side = a.side * sharps.get(f)!;
    for (let n = 1; n <= layers; n++) {
      const z = n === layers ? f : top - ((top - f) * n) / layers;
      const rims = wallsAt(z);
      if (!rims.length) continue;
      const shelf = new Shelf<Wall>(4 * big);
      for (const x of rims) shelf.add(x.e, x);
      const band = rims.reduce((v, x) => Math.max(v, x.band), 0);
      const most = Math.max(1, Math.ceil((band - near) / side - 1e-9));
      for (let k = most - 1; k >= 0; k--) {
        const d = near + k * side;
        const rings: Chain<Wall>[] = d >= round - 1e-9 ? yield* paced(ringsAt(rims, d), (step + (n - 1) / layers) / total) : (yield* paced(ringsAt(rims, round), (step + (n - 1) / layers) / total)).map((c) => relaxed(c, round - d));
        for (const c of rings) {
          const road = new Road(c);
          for (const { s0, s1, inn, off } of yield* pieces(road, z)) {
            const { edges, of } = road.slice(s0, s1);
            if (!edges.length) continue;
            const high = of.reduce((v, x) => Math.max(v, x.floor), -Infinity);
            if (Math.abs(high - f) > 1e-5) continue;
            const pass: Pass = { z, k, edges, walls: [...new Set(of.map((x) => x.whole))], pts: [], inn, off, bad: inn && off ? null : 'entry' };
            const count = Math.max(2, Math.ceil((s1 - s0) / (r / 6)));
            let [slot, alien] = [0, false];
            for (let i = 0; i <= count; i++) {
              const l = s0 + ((s1 - s0) * i) / count;
              const [x, y] = road.at(l);
              pass.pts.push([x, y]);
              slot = full(x, y, road.heading(l), z) ? slot + (s1 - s0) / count : 0;
              if (slot > r && a.side < 2 * r - thin) pass.bad = 'slot';
              if (!alien && !was.holds(x, y, r, z, skin))
                for (let q = 0; q < 24 && !alien; q++) {
                  const [u, v] = [x + r * 0.98 * Math.cos((q * Math.PI) / 12), y + r * 0.98 * Math.sin((q * Math.PI) / 12)];
                  alien = uncut(u, v, z, done) && !shelf.near(u, v, band, (e, b) => distanceTo(e, u, v) <= b.band + thin);
                }
            }
            if (alien) pass.bad = 'foreign';
            if (pass.walls.some((x) => x.thick > a.leave + thin)) pass.bad = 'stock';
            if (pass.walls.some((x) => !x.flat)) pass.bad = 'round';
            for (const e of edges) done.add(e, z, r);
            // 곁의 것과 한 묶음으로
            const reach = 2 * r + Math.min(r, a.side);
            const own = new Set<Bunch>();
            const some = pass.pts.filter((_, i) => i % 3 === 0 || i === pass.pts.length - 1);
            for (const [x, y] of some)
              mates.near(x, y, reach, (e, b) => {
                let root = b;
                while (root.into) root = root.into;
                if (!own.has(root) && Math.hypot(e.ax - x, e.ay - y) < reach) own.add(root);
                return false;
              });
            const [to = { into: null, floor: f, high: n === 1 ? top : top - ((top - f) * (n - 1)) / layers, passes: [] }, ...more] = own;
            if (!own.size) bunch.push(to);
            for (const b of more) {
              for (const q of b.passes) to.passes.push(q);
              to.high = Math.max(to.high, b.high);
              b.into = to;
            }
            for (const [x, y] of some) mates.add(lineEdge(x, y, x, y), to);
            to.passes.push(pass);
          }
        }
      }
    }
    for (const b of bunch) if (!b.into) bunches.push(b);
    step++;
  }
  function* paced<T>(g: Generator<void, T>, v: number): Generator<number, T> {
    for (;;) {
      const q = g.next();
      if (q.done) return q.value;
      yield 0.05 + 0.9 * v;
    }
  }
  /** 길에서 공구 밑에 살이 있는 데 [처음, 끝](닫힌 길은 끝이 길이를 넘을 수 있다) */
  function* pieces(road: Road<Wall>, z: number): Generator<number, { s0: number; s1: number; inn: Edge | null; off: Edge | null }[]> {
    const { length, ends, c } = road;
    const at = [0];
    const h = r / 4;
    let from = 0;
    for (const e of ends) {
      const n = Math.max(2, Math.ceil((e - from) / h));
      for (let k = 1; k <= n; k++) at.push(from + ((e - from) * k) / n);
      from = e;
    }
    const on: boolean[] = [];
    for (const [k, l] of at.entries()) {
      const [x, y] = road.at(l);
      on.push(bites(x, y, z, done));
      if (k % 512 === 511) yield 0;
    }
    if (!on.includes(true)) return [];
    const edge = (l0: number, l1: number, first: boolean): number => {
      let [lo, hi] = [l0, l1];
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        const [x, y] = road.at(mid);
        if (bites(x, y, z, done) === first) lo = mid;
        else hi = mid;
      }
      return first ? hi : lo;
    };
    const out: [number, number][] = [];
    // 닫힌 길은 살이 없는 데서 시작한다. 모두 살이면 한 바퀴
    const n = at.length - 1;
    const zero = c.closed ? on.findLastIndex((v) => !v) : 0;
    if (zero < 0) return [{ s0: 0, s1: length, inn: null, off: null }];
    const lift = (k: number): number => (k > n ? at[k - n]! + length : at[k]!);
    const is = (k: number): boolean => on[k > n ? k - n : k]!;
    const last = c.closed ? zero + n : n;
    for (let k = zero; k <= last; k++) {
      if (!is(k)) continue;
      const s0 = k === zero ? lift(k) : edge(lift(k - 1), lift(k), false);
      while (k < last && is(k + 1)) k++;
      const s1 = k === last ? lift(k) : edge(lift(k), lift(k + 1), true);
      const had = out.at(-1);
      // 조금 떨어진 둘은 이어서 돈다
      if (had && s0 - had[1] < 2 * r) had[1] = s1;
      else out.push([s0, s1]);
    }
    // 살이 없는 데로 물러나며, 들어가고 나올 원호가 놓이는 첫 자리를 찾는다
    return out.map(([s0, s1]) => {
      const reach = (l: number, way: 1 | -1): [number, Edge | null] => {
        for (let k = 0; k <= 60; k++) {
          const v = l + (way * k * r) / 20;
          if ((!c.closed && (v < 0 || v > length)) || (c.closed && s1 - s0 + (k * r) / 20 > length - r / 20)) break;
          const [x, y] = road.at(v);
          if (bites(x, y, z, null)) continue;
          const arc = leadAt(road, v, way < 0, z);
          if (arc) return [v, arc];
        }
        return [l, null];
      };
      const [[a0, inn], [a1, off]] = [reach(s0, -1), reach(s1, 1)];
      return { s0: a0, s1: a1, inn, off };
    });
  }
  /** 벽에서 떨어져 있나(공구 가운데가 반지름과 여유보다 가까이 가지 않나) */
  function apart(x: number, y: number, z: number): boolean {
    let shelf = fences.get(z);
    if (!shelf) {
      fences.set(z, (shelf = new Shelf<null>(4 * big)));
      for (const w2 of wallsAt(z)) shelf.add(w2.e, null);
    }
    return !shelf.near(x, y, near, (e) => distanceTo(e, x, y) < near - skin / 2);
  }
  /** 길의 자리 l에 붙는 원호: 벽에서 떨어지는 쪽으로. enter면 바깥 점에서 길로, 아니면 길에서 바깥 점으로 */
  function leadAt(road: Road<Wall>, l: number, enter: boolean, z: number): Edge | null {
    const { side } = road.rim(l);
    const [[x, y], [hx, hy]] = [road.at(l), road.heading(l)];
    for (const size of [1, 0.6, 0.35, 0.2, 0.1, 0.05]) {
      const h = r * size;
      const [cx, cy] = [x - side * hy * h, y + side * hx * h];
      const a0 = Math.atan2(y - cy, x - cx);
      const arc = enter ? arcEdge(cx, cy, h, a0 - (side * Math.PI) / 2, (side * Math.PI) / 2) : arcEdge(cx, cy, h, a0, (side * Math.PI) / 2);
      // 내려가는 자리는 벽과 살에서 조금 떨어져야 한다
      const [u, v] = enter ? [arc.ax, arc.ay] : [arc.bx, arc.by];
      if (bitesAt(was, null, u, v, r + thin, z, { ...limits, skin: 0 })) continue;
      const n = Math.max(4, Math.ceil(lengthOf(arc) / (r / 6)));
      // 벽에 닿을락 말락 하는 데를 건너뛰지 않게 벽까지의 거리는 더 잘게 본다
      const fine = Math.ceil(Math.PI / 4 / Math.acos(Math.max(0, 1 - skin / (4 * h))));
      let free = true;
      for (let k = 0; k <= fine && free; k++) free = ((s) => apart(s[0], s[1], z))(pointAt(arc, k / fine));
      for (let k = 0; k <= n && free; k++) free = ((s) => !bites(s[0], s[1], z, null))(pointAt(arc, k / n));
      if (free) return arc;
    }
    return null;
  }

  // ── 묶음마다 이어 적기 ──
  const cuts: RestCut[] = [];
  const boxes = new Map<Bunch | Spot, readonly number[]>();
  const dropped: { b: Bunch; why: RestWhy; need: number }[] = [];
  const kept: Bunch[] = [];
  for (const b of bunches) {
    // 셀 만한 살이 없는 자리(짧은 직선의 마디)
    if (!spots.some((q) => q.floor === b.floor && close(b, q) <= near + r / 2)) continue;
    const bad = b.passes.find((q) => q.bad)?.bad ?? null;
    if (bad) {
      dropped.push({ b, why: bad, need: bad === 'stock' ? b.passes.reduce((v, q) => q.walls.reduce((u, x) => Math.max(u, x.thick), v), 0) : 0 });
      continue;
    }
    if (b.high - b.floor > a.flute + 1e-6) {
      dropped.push({ b, why: 'flute', need: b.high - b.floor });
      continue;
    }
    if (top - b.floor > a.reach + 1e-6) {
      dropped.push({ b, why: 'reach', need: top - b.floor });
      continue;
    }
    const steps = joined(b);
    if (!steps) {
      dropped.push({ b, why: 'entry', need: 0 });
      continue;
    }
    kept.push(b);
    cuts.push({ floor: b.floor, levels: new Set(b.passes.map((q) => q.z)).size, steps });
  }
  /** 살이 없는 데만 지나나(곧은 토막) */
  function open(x0: number, y0: number, x1: number, y1: number, z: number): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (r / 6)));
    for (let k = 0; k <= n; k++) if (((x, y) => !apart(x, y, z) || bites(x, y, z, null))(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n)) return false;
    return true;
  }
  function joined(b: Bunch): RestStep[] | null {
    const steps: RestStep[] = [];
    let last: { x: number; y: number; z: number } | null = null;
    const passes = [...b.passes].sort((x, y) => y.z - x.z || y.k - x.k);
    for (const q of passes) {
      const { inn, off, z } = q;
      if (!inn || !off) return null;
      if (!last || !open(last.x, last.y, inn.ax, inn.ay, last.z)) {
        // 올라가 그 위로 옮긴다: 높이는 글을 짓는 쪽이 정한다(z = Infinity)
        steps.push({ how: 0, x: inn.ax, y: inn.ay, z: Infinity });
        steps.push({ how: 1, x: inn.ax, y: inn.ay, z });
      } else {
        if (Math.hypot(last.x - inn.ax, last.y - inn.ay) > 1e-6) steps.push({ how: 2, x: inn.ax, y: inn.ay, z: last.z });
        if (z < last.z - 1e-9) steps.push({ how: 1, x: inn.ax, y: inn.ay, z });
      }
      for (const e of [inn, ...q.edges, off]) steps.push({ how: 2, x: e.bx, y: e.by, z, ...(e.r ? { arc: { cx: e.cx, cy: e.cy, sweep: e.sweep } } : {}) });
      last = { x: off.bx, y: off.by, z };
    }
    return steps;
  }

  function boxOf(key: Bunch | Spot, pts: () => readonly P2[]): readonly number[] {
    let box = boxes.get(key);
    if (!box) boxes.set(key, (box = pts().reduce((v, [x, y]) => [Math.min(v[0]!, x), Math.min(v[1]!, y), Math.max(v[2]!, x), Math.max(v[3]!, y)], [Infinity, Infinity, -Infinity, -Infinity])));
    return box;
  }

  // ── 답 ──
  const after = new Cleared(4 * r, 6 * big, null);
  for (const b of kept) for (const q of b.passes) for (const e of q.edges) after.add(e, q.z, r);
  function close(b: Bunch, s: Spot): number {
    let best = Infinity;
    // 멀리 있는 것은 상자로 거른다
    const [p, q] = [boxOf(b, () => b.passes.flatMap((x) => (x.k ? [] : x.pts))), boxOf(s, () => s.pts)];
    if (Math.max(p[0]! - q[2]!, q[0]! - p[2]!, p[1]! - q[3]!, q[1]! - p[3]!) > near + r) return Infinity;
    for (const q of b.passes) if (!q.k) for (const [x, y] of q.pts) for (const [u, v] of s.pts) best = Math.min(best, (x - u) ** 2 + (y - v) ** 2);
    return Math.sqrt(best);
  }
  const places = spots.map((s): RestPlace => {
    let [before, left] = [0, 0];
    let spot: P2 = s.pts[0]!;
    for (const [x, y] of s.pts) {
      const t = was.thick(x, y, s.floor);
      if (t > before + 1e-9) [before, spot] = [t, [x, y]];
      left = Math.max(left, Math.min(t, after.thick(x, y, s.floor)));
    }
    const line = [...s.walls].reduce((v, x) => (distanceTo(x.e, spot[0], spot[1]) < distanceTo(v.e, spot[0], spot[1]) - 1e-6 ? x : v)).line;
    const of = (l: readonly Bunch[]): number => l.reduce<[number, number]>(([k, d], b, i) => ((v) => (v <= d ? [i, v] : [k, d]))(b.floor === s.floor ? close(b, s) : Infinity), [-1, near + r / 2])[0];
    const cut = of(kept);
    // 가장 날카로운 귀에서 남을 것보다 두꺼우면, 거기까지는 공구가 들어가지 못한 것이다
    if (cut >= 0 && left < before - thin / 2) return { at: [spot[0], spot[1], s.floor], line, before, after: left, why: left > (round / sharps.get(s.floor)!) * 1.05 - Math.min(r, round) ? 'part' : null, need: 0, cut };
    const k = of(dropped.map((q) => q.b));
    return { at: [spot[0], spot[1], s.floor], line, before, after: before, why: k >= 0 ? dropped[k]!.why : 'narrow', need: k >= 0 ? dropped[k]!.need : 0, cut: -1 };
  });
  return { places, cuts, unknown: a.walls ? 0 : unknown, bare: !known && !unknown && !walls.length, guards: [...new Set(kept.flatMap((b) => b.passes.map((q) => q.z)))].map((z) => ({ z, walls: wallsAt(z).map((x) => x.e) })) };
}

/** 다시 읽은 길에서 찾은 잘못. at = 그 이동 */
export type RestFault = 'plunge' | 'rapid' | 'wall' | 'deep' | 'left';
/**
 * 지은 글을 다시 읽은 길(path)이 약속대로인가: 곧장 내려가는 데와 급속이 지나는 데에는 살이 없고, 벽을 여유보다 가까이 지나지 않고, 바닥보다 깊지 않고, 본 프로그램에 이어 깎은 뒤 남은 살이 말한 만큼인가.
 * near = 급속으로 내려와도 되는 높이. 잘못이 없으면 null
 */
export function* checkRest(a: RestAsk, made: Pick<RestMade, 'places' | 'guards'>, path: SimMoves, near: number): Generator<number, { fault: RestFault; move: number } | null> {
  const r = a.dia / 2;
  const limits = limitsOf(a.mm);
  // 인치는 0.0001까지만 적는다
  const slack = (a.mm > 1 ? 0.0055 : 0.0035) / a.mm;
  const was = yield* clearedBy(a);
  const own = new Cleared(4 * r, 6 * bigOf(a), null);
  const size = 4 * r + a.leave;
  const shelves = new Map(made.guards.map((g): [number, Shelf<null>] => {
    const l = new Shelf<null>(size);
    for (const e of g.walls) l.add(e, null);
    return [g.z, l];
  }));
  const least = made.places.reduce((v, q) => (q.cut >= 0 ? Math.min(v, q.at[2]) : v), Infinity);
  for (let i = 0; i < path.count; i++) {
    if (i % 64 === 63) yield i / path.count;
    if (path.flags[i]! & FLAG_MACHINE_EST) continue;
    const [z0, z1] = [path.points[i * 3 + 2]!, path.points[i * 3 + 5]!];
    const low = Math.min(z0, z1);
    if (low >= near - slack) continue;
    const bad = (fault: RestFault): { fault: RestFault; move: number } => ({ fault, move: i });
    if (low < least - slack) return bad('deep');
    const upright = isUpright(path, i);
    if (path.kind[i] === MOVE_RAPID) {
      // 곧장 올라가는 것만
      if (upright && z1 > z0) continue;
      return bad('rapid');
    }
    const [x, y] = [path.points[i * 3]!, path.points[i * 3 + 1]!];
    if (upright) {
      if (z1 < z0 && bitesAt(was, null, x, y, r, z1 + slack, limits)) return bad('plunge');
      continue;
    }
    if (!isLevel(path, i)) return bad('plunge');
    const guard = [...shelves].find(([z]) => Math.abs(z - z0) <= slack)?.[1];
    if (!guard) return bad('deep');
    const e = edgeOf(path, i);
    const n = Math.max(1, Math.ceil(lengthOf(e) / (r / 8)));
    for (let k = 0; k <= n; k++) {
      const [u, v] = pointAt(e, k / n);
      if (guard.near(u, v, r + a.leave, (q) => distanceTo(q, u, v) < r + a.leave - slack)) return bad('wall');
    }
    own.add(e, z0, r);
  }
  for (const q of made.places) {
    const [x, y, z] = q.at;
    if (q.cut >= 0 && Math.min(was.thick(x, y, z + slack), own.thick(x, y, z + slack)) > q.after + slack) return { fault: 'left', move: -1 };
  }
  return null;
}
