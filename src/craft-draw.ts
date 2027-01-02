/**
 * 648차: 도면의 윤곽(outline.ts)을 따라 깎는 길(순수 셈) — 가공 짓기(craft.ts)의 바깥 둘레와 포켓. 떨어진 길은 남은 살 깎기와 같은 rest-curve.ts의 ringsAt이다.
 *
 * **전부 걷어 내기**(planArea): 모든 윤곽에서 같은 거리만큼 떨어진 고리들을 깊은 데서 바깥으로 한 겹씩 돈다.
 *
 * | 것 | 하는 법 |
 * |---|---|
 * | 겹의 사이 | 넣은 폭으로 짓고, 살의 어느 점에서도 그 폭을 넘지 않는지 잰다. 넘으면 1 ÷ √2로(직각의 귀) 줄이고, 그래도 넘는 데(더 뾰족한 귀 · 좁아지는 목)는 공구 반지름 안으로 줄여 섬이 남지 않게 한 뒤 자리와 폭을 말한다 |
 * | 차례 | 고리마다 그 안의 고리를 먼저. 이미 깎은 데에서 바로 곁으로 건너가고, 갈 수 없으면 안전 높이로 넘어간다 |
 * | 처음 내려가는 데 | 안쪽이 빈 고리마다 가장 깊은 데서. 바깥 둘레는 소재 밖에서 |
 * | 마지막 겹 | 벽에 접하는 원호로 들어가고 나온다(자리가 없으면 곧게) |
 *
 * **둘레만 한 줄**(slot): 윤곽을 따라 돌며 내려간다. 온 폭을 먹는다. 붙임살(tab)이 있으면 그 자리에서 남길 높이로 들었다가, 지나서 비스듬히 오가며 내려간다.
 *
 * **붙임살**: 두께는 정말 남는 살의 것이다(tabBase). 윤곽의 점 T에서 폭의 반씩 벌린 띠가 홈을 가로지르게 남긴다. 공구의 원이 그 띠에 닿는 동안 든다. 띠의 가장 좁은 데가 넣은 폭이다.
 *
 * **공구가 들어가지 못하는 데**(leftOf): 윤곽의 점마다 공구가 지난 데까지의 거리. 귀(오목한 데)와 좁은 목을 가른다.
 *
 * 일의 양: 겹 수 × 토막 수 × 곁의 토막 수. 층마다 같은 길이라 한 번만 셈한다.
 */
import { Road, Shelf, arcEdge, ballOf, distanceTo, lengthOf, lineEdge, meets, pointAt, ringsAt, type Chain, type Edge, type P2, type Rim } from './rest-curve';
import { areaOf, bendAt, boxOf, crosses, reversed, turned, windingOf } from './outline';
import type { EdgeDraw } from './craft-edge';
import type { LineDraw } from './craft-line';

export interface CraftDraw {
  /** 바깥 둘레면 부품들의 바깥 윤곽, 포켓이면 포켓들의 둘레(반시계, 작업 좌표) */
  loops: Edge[][];
  /** 포켓 안에 남길 섬들 */
  islands: Edge[][];
  /** 소재 끝까지(포켓이면 안을 모두) 걷어 낸다. 아니면 둘레만 한 줄 */
  whole: boolean;
  /** 남길 붙임살: 둘레를 따라 잰 자리(0 ~ 1), 폭, 남는 살의 두께(tabBase에서 잼) */
  tabs: { at: number[]; width: number; height: number } | null;
  /** 공구가 들어가지 못하는 데가 있으면 짓지 않는다 */
  stop: boolean;
  /** 구멍의 자리들 */
  spots: [number, number][];
  /** 649차: 따라 깎을 선(craft-line.ts)과 모따기(craft-edge.ts). 모따기면 loops는 공구가 안쪽으로, islands는 바깥쪽으로 다니는 윤곽이다 */
  line?: LineDraw;
  edge?: EdgeDraw;
}
/** 0 급속, 1 내려가는 이송, 2 깎는 이송 */
export interface DrawStep {
  how: 0 | 1 | 2;
  x: number;
  y: number;
  z: number;
  arc?: { cx: number; cy: number; sweep: number };
  /** 657차: 이 이동 앞에 적을 주석 */
  say?: string;
}
/** 공구가 지나지 않아 남는 살: 가장 두꺼운 데와 그 두께(남길 살은 뺀 것). neck = 귀가 아니라 좁은 데 */
export interface Left {
  x: number;
  y: number;
  t: number;
  neck: boolean;
  /** 649차: 이어진 그 데에서 윤곽이 공구 쪽으로 꺾이고 굽은 각의 합(라디안). 곁에서 반대로 굽은 것은 빼지 않는다 */
  turn?: number;
  /** 652차: 모따기에서, 앞 공구가 한 번도 닿지 못해 둘레에 모서리가 없는 윤곽 */
  alone?: true;
}
/** 붙임살 하나: 윤곽의 점과 가는 쪽, 공구가 있는 쪽 */
export interface Tab {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
}
export interface DrawMade {
  steps: DrawStep[];
  rings: number;
  /** 처음 여는 데를 뺀, 옆으로 가장 많이 먹는 폭 */
  over: number;
  left: Left[];
  /** 넣은 폭보다 넓게 먹는 데 */
  wide: { x: number; y: number; w: number }[];
  tabs: Tab[];
  /** 마지막 겹의 길(다시 읽어 볼 때 섬이 남았는지 가린다) */
  wall: Edge[];
  /** 내려가는 데의 수(층마다) */
  dives: number;
  /** 649차: 얇게 남는 살 — 홈과 홈 사이(선), 양쪽 모따기가 만나 윗면이 없어지는 벽(모따기) */
  thin?: { x: number; y: number; t: number }[];
  /** 649차: 모따기를 낸 실제의 모서리(앞 공구가 남긴 둥근 귀까지) */
  rim?: Edge[];
}
export type DrawFault = 'tight' | 'left' | 'nest' | 'cross-loops' | 'stray' | 'shape' | 'deep-helix' | 'deep-ramp' | 'tab-high' | 'tab-fit' | 'none' | 'many' | 'line-short' | 'line-closed' | 'line-more' | 'edge-cone' | 'edge-point' | 'edge-dia' | 'edge-floor' | 'edge-tight' | 'edge-left' | 'edge-hit' | 'edge-solid' | 'edge-gone' | 'edge-last';
type DrawFail = [DrawFault, ...number[]];
interface DrawAsk {
  draw: CraftDraw;
  out: boolean;
  dia: number;
  side: number;
  leave: number;
  up: boolean;
  enter: 'ramp' | 'helix' | 'plunge';
  /** 내려가는 각의 탄젠트 */
  tan: number;
  top: number;
  /** 층마다의 높이 */
  zs: number[];
  /** 소재의 바닥 */
  bottom: number;
  safe: number;
  gap: number;
  clear: number;
  /** 프로그램의 단위가 몇 mm인가 */
  mm: number;
  /** 소재의 네모까지(안이면 +)와, 그 점에서 그쪽으로 far만큼 떨어질 때까지 갈 거리 */
  stock: { inside(x: number, y: number): number; leaves(x: number, y: number, dx: number, dy: number, far: number): number; box: [number, number, number, number] };
}

const TAU = Math.PI * 2;
/** 겹치는 몫과, 처음 여는 원의 크기(공구 반지름의 몇 배) · 내려갈 자리의 가장 작은 크기(지름의 몇 배) — craft.ts와 같다 */
const LAP = 0.98;
const CORE = 0.8;
const ROOM = 0.25;

/** 여러 토막에서 가장 가까운 거리 */
export class Walls {
  private readonly shelf: Shelf<null>;
  /** 담은 것 모두의 네모: 그 밖은 훑지 않는다 */
  private readonly box = [Infinity, Infinity, -Infinity, -Infinity];
  /** size = 칸의 크기. 멀리까지 묻는 것이면 크게, 가까운 데만(limit를 주어) 묻는 것이면 작게 */
  constructor(private readonly size: number, edges: readonly Edge[] = []) {
    this.shelf = new Shelf(size);
    for (const e of edges) this.add(e);
  }
  add(e: Edge): void {
    this.shelf.add(e, null);
    const [x, y, r] = ballOf(e);
    const b = this.box;
    [b[0], b[1], b[2], b[3]] = [Math.min(b[0]!, x - r), Math.min(b[1]!, y - r), Math.max(b[2]!, x + r), Math.max(b[3]!, y + r)];
  }
  /** limit보다 멀면 limit(담은 것이 없으면 늘 그렇다) */
  dist(x: number, y: number, limit = Infinity): number {
    const [x0, y0, x1, y1] = this.box as [number, number, number, number];
    if (x0 > x1) return limit;
    const most = Math.min(limit, Math.hypot(Math.max(x - x0, x1 - x), Math.max(y - y0, y1 - y)) + this.size);
    for (let far = Math.min(this.size / 2, most); ; far = Math.min(most, far * 4)) {
      let best = Infinity;
      this.shelf.near(x, y, far, (e) => {
        best = Math.min(best, distanceTo(e, x, y));
        return false;
      });
      if (best <= far || far >= most) return Math.min(best, most);
    }
  }
}
/** f가 토막의 모든 점에서 need보다 작지 않은가. f는 길보다 빨리 바뀌지 않는다(거리) */
export function holds(e: Edge, f: (x: number, y: number) => number, need: number, fine: number): boolean {
  const len = lengthOf(e);
  // 꼭 need만큼 떨어져 나란히 가는 길은 끝까지 나눠도 가려지지 않는다. h마다 보면 점과 점 사이에서 놓치는 것은 h² ÷ 8 need뿐이다(need만큼 떨어진 점까지의 거리)
  const least = Math.max(fine, Math.sqrt(Math.abs(need) * fine) / 4);
  const go = (a: number, b: number): boolean => {
    const v = f(...(pointAt(e, (a + b) / 2) as [number, number]));
    const half = ((b - a) / 2) * len;
    if (v < need - fine / 100) return false;
    return v - half >= need || half < least || (go(a, (a + b) / 2) && go((a + b) / 2, b));
  };
  return f(e.ax, e.ay) >= need - fine / 100 && f(e.bx, e.by) >= need - fine / 100 && go(0, 1);
}
/** 고리 위의 점들: 토막의 두 끝과 gap마다 */
export function* along(l: readonly Edge[], gap: number): Generator<{ x: number; y: number; e: Edge; k: number; s: number; at: number }> {
  let at = 0;
  for (const [k, e] of l.entries()) {
    const len = lengthOf(e);
    const n = Math.max(1, Math.ceil(len / gap));
    for (let i = 0; i < n; i++) {
      const [x, y] = pointAt(e, i / n);
      yield { x, y, e, k, s: i / n, at: at + (len * i) / n };
    }
    at += len;
  }
}
/** 길 위의 가장 가까운 자리 */
function locate(l: readonly Edge[], x: number, y: number): { at: number; d: number } {
  let [best, at, all] = [Infinity, 0, 0];
  for (const e of l) {
    const len = lengthOf(e);
    const d = distanceTo(e, x, y);
    if (d < best) {
      let s = 0;
      if (e.r) {
        const a = (((Math.atan2(y - e.cy, x - e.cx) - e.a0) * Math.sign(e.sweep)) % TAU + TAU) % TAU;
        s = a / Math.abs(e.sweep);
        if (s > 1) s = Math.hypot(x - e.ax, y - e.ay) < Math.hypot(x - e.bx, y - e.by) ? 0 : 1;
      } else s = len ? Math.min(1, Math.max(0, ((x - e.ax) * (e.bx - e.ax) + (y - e.ay) * (e.by - e.ay)) / (len * len))) : 0;
      [best, at] = [d, all + s * len];
    }
    all += len;
  }
  return { at, d: best };
}

/** 길 위의 가장 가까운 점 */
export function footOn(l: readonly Edge[], x: number, y: number): P2 {
  let { at } = locate(l, x, y);
  for (const e of l) {
    const len = lengthOf(e);
    if (at <= len) return pointAt(e, len ? at / len : 0);
    at -= len;
  }
  return [l[l.length - 1]!.bx, l[l.length - 1]!.by];
}

/** 안에서 벽까지가 가장 먼 점(넷으로 나눠 가며, 남은 칸이 지금의 답을 이길 수 없으면 버린다) */
export function deepest(box: readonly [number, number, number, number], depth: (x: number, y: number) => number, fine: number): { x: number; y: number; d: number } {
  const [x0, y0, x1, y1] = box;
  let size = Math.max(x1 - x0, y1 - y0) / 8;
  let best = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, d: -Infinity };
  let cells: [number, number][] = [];
  for (let x = x0 + size / 2; x < x1 + size / 2; x += size) for (let y = y0 + size / 2; y < y1 + size / 2; y += size) cells.push([x, y]);
  while (cells.length) {
    const rows = cells.map(([x, y]) => ({ x, y, d: depth(x, y) }));
    for (const r of rows) if (r.d > best.d) best = r;
    const reach = (size / 2) * Math.SQRT2;
    if (reach < fine) break;
    const q = size / 4;
    cells = rows.filter((r) => r.d + reach > best.d + fine / 2).flatMap(({ x, y }): [number, number][] => [[x - q, y - q], [x + q, y - q], [x - q, y + q], [x + q, y + q]]);
    size /= 2;
  }
  return best;
}

/**
 * 열린 길의 두 끝에서 모두 most까지 덜어 내어 near 안에서 맞닿으면 닫힌 길이다. 650차: 곧은 변과 원호가 거의 접하면(꺾임 0.02도) 만나는 데를 지난 2 µm 꼬리가 앞과 뒤에 하나씩 붙어,
 * 그 사이의 온 바퀴를 열렸다고 보고 짓지 않았다
 */
function closeUp<T extends Rim>(c: Chain<T>, most: number, near: number): void {
  const n = c.edges.length;
  let best: [cut: number, from: number, to: number] | null = null;
  for (let [i, lead] = [0, 0]; i < n && lead <= most; lead += lengthOf(c.edges[i++]!))
    for (let [j, cut] = [n - 1, lead]; j >= i && cut <= (best ? best[0] : most); cut += lengthOf(c.edges[j--]!)) {
      const [a, b] = [c.edges[i]!, c.edges[j]!];
      if (Math.hypot(a.ax - b.bx, a.ay - b.by) <= near && (!best || cut < best[0])) best = [cut, i, j + 1];
    }
  if (!best) return;
  [c.edges, c.of, c.closed] = [c.edges.slice(best[1], best[2]), c.of.slice(best[1], best[2]), true];
}
/** 모두 닫힌 떨어진 길. 꼭 맞닿는 거리에서 이어지지 않으면 거리를 조금씩 바꿔 본다. 끝내 안 되면 null */
export function* rings<T extends Rim>(rims: readonly T[], d: number, fine: number, caps?: (d: number) => { e: Edge; of: T }[]): Generator<void, Chain<T>[] | null> {
  for (const by of [0, -1, 1, -3, 3, -8, 8]) {
    const all = yield* ringsAt(rims, d + (by * fine) / 200, true, caps?.(d + (by * fine) / 200));
    // 거의 접한 데의 꼬리만큼(적는 자리의 반올림보다 작게) 벌어진 것은 닫힌 것이다
    for (const c of all) if (!c.closed) closeUp(c, 10 * fine, fine / 8);
    // 짧은 직선이 이어진 데에서 여러 요소가 한 점 가까이에서 만나면 티끌이 남는다. 길이 아니다: 나머지가 모두 닫혔으면 빠진 것이 없다
    const got = all.filter((c) => c.edges.reduce((q, e) => q + lengthOf(e), 0) > (c.closed ? 2e-3 : 10 * fine));
    if (got.every((c) => c.closed)) return got;
  }
  return null;
}

/** 단계마다 적을 이동. 지금 자리를 안다 */
export class Way {
  readonly steps: DrawStep[] = [];
  x = NaN;
  y = NaN;
  z = NaN;
  to(how: 0 | 1 | 2, x: number, y: number, z: number): void {
    if (x === this.x && y === this.y && z === this.z) return;
    this.steps.push({ how, x, y, z });
    [this.x, this.y, this.z] = [x, y, z];
  }
  run(how: 1 | 2, l: readonly Edge[], z: number): void {
    for (const e of l) this.edge(how, e, z);
  }
  /** most = 원호의 반지름의 한도: 컨트롤러가 받는 중심의 수는 ±99,999 mm쯤까지다. 그보다 크면(거의 곧은 곡선) 처짐이 fine의 8분의 1인 직선들로 */
  constructor(private readonly most: number, private readonly fine: number) {}
  edge(how: 1 | 2, e: Edge, z: number): void {
    if (!e.r) return this.to(how, e.bx, e.by, z);
    if (e.r > this.most) {
      const n = Math.max(1, Math.ceil(Math.sqrt((e.r * (1 - Math.cos(e.sweep / 2))) / (this.fine / 8))));
      const from = Number.isNaN(this.z) ? z : this.z;
      for (let k = 1; k <= n; k++) this.to(how, ...(pointAt(e, k / n) as [number, number]), from + ((z - from) * k) / n);
      return;
    }
    this.steps.push({ how, x: e.bx, y: e.by, z, arc: { cx: e.cx, cy: e.cy, sweep: e.sweep } });
    [this.x, this.y, this.z] = [e.bx, e.by, z];
  }
  /** 길을 따라 고르게 z까지 */
  sink(l: readonly Edge[], z: number): void {
    const from = this.z;
    const all = l.reduce((q, e) => q + lengthOf(e), 0);
    let done = 0;
    for (const e of l) {
      done += lengthOf(e);
      this.edge(1, e, from + ((z - from) * done) / all);
    }
  }
}

/** 지은 걸음들을 토막으로. 처음 자리는 cut.x · cut.y이고 이송으로 바꾸는 높이(near)에 있다 */
export function* tracks(c: { x: number; y: number; near: number; steps: readonly DrawStep[] }): Generator<{ e: Edge; how: 0 | 1 | 2; z0: number; z1: number }> {
  let [x, y, z] = [c.x, c.y, c.near];
  for (const s of c.steps) {
    const { arc: a } = s;
    yield { e: a ? { ...arcEdge(a.cx, a.cy, Math.hypot(x - a.cx, y - a.cy), Math.atan2(y - a.cy, x - a.cx), a.sweep), bx: s.x, by: s.y } : lineEdge(x, y, s.x, s.y), how: s.how, z0: z, z1: s.z };
    [x, y, z] = [s.x, s.y, s.z];
  }
}

/** 층마다 되풀이하는 한 걸음 */
type Move =
  /** 내려갈 자리: 곧게 · 나선(가운데와 반지름) · 비스듬히(두 끝) */
  | { t: 'open'; x: number; y: number; r: number; line: Edge | null }
  /** 소재 밖에서 내려감 */
  | { t: 'drop'; x: number; y: number }
  /** 이미 깎은 자리로 넘어감 */
  | { t: 'hop'; x: number; y: number }
  | { t: 'cut'; edges: Edge[] };

interface Node {
  c: Chain<Rim>;
  road: Road<Rim>;
  /** 윤곽에서의 거리와, 바로 바깥 겹까지 */
  d: number;
  level: number;
  step: number;
  /** 안의 고리들과, 바깥 고리마다 건너갈 자리(이 고리의 길이) */
  kids: Set<number>;
  links: Map<number, number[]>;
  done: boolean;
}

/**
 * 도면의 좌표는 소수 네 자리쯤으로 적히므로, 폭이 공구와 꼭 같게 그린 홈도 0.0001 mm쯤 좁을 수 있다. 들어가지 못하는 데가 나오면 0.0004 mm 당겨 다시 본다:
 * 적는 자리(0.001 mm)의 반보다 작다. 처음부터 당기지 않는 것은 꼭 맞는 치수의 끝자리가 흔들리지 않게 하려는 것이다
 */
export function* makeDraw(a: DrawAsk): Generator<void, DrawMade | DrawFail> {
  const fine = 0.004 / a.mm;
  const got = yield* trace(a, fine / 200);
  const fault = (g: DrawMade | DrawFail): number => (Array.isArray(g) ? (['tight', 'left', 'deep-helix', 'deep-ramp'].includes(g[0]) ? 1 : -1) : 0);
  const necks = (g: DrawMade | DrawFail): number[] => (Array.isArray(g) ? [] : g.left.flatMap((l) => (l.neck ? [l.t] : [])));
  if (fault(got) < 0 || (!fault(got) && !necks(got).length)) return got;
  const again = yield* trace(a, fine / 10);
  if (Array.isArray(again)) return got;
  if (Array.isArray(got)) return again;
  return necks(again).length < necks(got).length || opened([{ edges: got.wall }], [{ edges: again.wall }], a.dia / 2) ? again : got;
}
/** 조금 당겼더니 못 들어가던 데로 길이 이어졌나: 당긴 것만으로는 길이가 바뀌지 않는다. 남는 두께로는 알 수 없다 — 큰 목 하나가 열려 작은 목 여럿이 남기도 한다(654차) */
export function opened(was: readonly { edges: readonly Edge[] }[], now: readonly { edges: readonly Edge[] }[], r: number): boolean {
  const long = (l: typeof was): number => l.reduce((n, c) => c.edges.reduce((q, e) => q + lengthOf(e), n), 0);
  return long(now) > long(was) + r / 10;
}
function* trace(a: DrawAsk, shrink: number): Generator<void, DrawMade | DrawFail> {
  const { draw, out, mm } = a;
  const r = a.dia / 2;
  const fine = 0.004 / mm;
  if (!draw.loops.length) return ['none'];
  // ── 고른 윤곽들이 서로 어떤 사이인가 ──
  const every = [...draw.loops, ...draw.islands];
  const hit = crossed(every, fine);
  if (hit) return ['cross-loops', ...hit];
  for (const [i, l] of every.entries())
    for (const [j, q] of every.slice(0, i).entries()) {
      const [p, s] = [boxOf(l), boxOf(q)];
      if (p[0] > s[2] || p[2] < s[0] || p[1] > s[3] || p[3] < s[1]) continue;
      const isle = [i, j].filter((k) => k >= draw.loops.length).length;
      if (isle !== 1 && (within(l, q) || within(q, l))) return ['nest', ...(pointAt(l[0]!, 0) as [number, number])];
    }
  for (const l of draw.islands) if (!draw.loops.some((q) => within(l, q))) return ['stray', ...(pointAt(l[0]!, 0) as [number, number])];
  yield;

  // 하향이면 살이 가는 쪽의 오른쪽에 있다: 공구는 윤곽의 왼쪽. 상향이면 거꾸로
  const side = a.up ? -1 : 1;
  const face = (l: readonly Edge[], solid: boolean): Edge[] => (solid !== a.up ? reversed(l) : [...l]);
  const outer = draw.loops.map((l) => face(l, out));
  const inner = draw.islands.map((l) => face(l, true));
  const rims: Rim[] = [...outer, ...inner].flatMap((l) => l.map((e): Rim => ({ e, side })));
  // 폭이 공구와 꼭 같은 홈도 짓게 조금 당긴다
  const d0 = r + a.leave - shrink;
  const walls = new Walls(Math.max(d0, 1e-3) * 2, rims.map((w) => w.e));
  const first = yield* rings(rims, d0, fine);
  if (!first) return ['shape'];
  // 둘레만 돌 때 만에 따로 떨어진 고리는 돌지 않는다: 그 안의 살이 조각으로 떨어져 나온다. 남는 살로 말한다
  const wall = draw.whole || !out ? first : first.filter((c) => areaOf(c.edges) * side < 0);
  const wallEdges = wall.flatMap((c) => c.edges);
  const near = new Walls(Math.max(r, fine) * 2, wallEdges);

  // ── 공구가 들어가지 못하는 데 ──
  const left: Left[] = [];
  for (const l of [...outer, ...inner]) {
    const got = yield* leftOf(l, side, near, r, a.leave, fine);
    // 포켓이나 부품을 하나도 따라가지 못하면 짓지 않는다. 둘레에 공구가 못 들어가는 섬은 그 둘레가 남는 데다
    if (!Array.isArray(got)) {
      if (outer.includes(l)) return ['tight', ...(pointAt(l[0]!, 0) as [number, number]), a.dia];
      left.push(got);
      continue;
    }
    for (const q of got) left.push(q);
  }
  // 좁은 목은 맞은편 두 벽에서 함께 나온다: 한 곳으로
  const spots: Left[] = [];
  for (const q of left.sort((p, s) => s.t - p.t)) if (!spots.some((s) => s.neck && q.neck && Math.hypot(s.x - q.x, s.y - q.y) < a.dia + s.t)) spots.push(q);
  if (spots.length && draw.stop) return ['left', spots.length, spots[0]!.t, spots[0]!.x, spots[0]!.y];

  const way = new Way(5e4 / mm, fine);
  const base = { left: spots, wall: wallEdges };
  if (!draw.whole) {
    const got = yield* slots(a, wall, outer, side, way, fine);
    return 'fail' in got ? got.fail : { ...base, steps: way.steps, rings: 1, over: a.dia, wide: [], tabs: got.tabs, dives: got.dives };
  }

  // ── 겹의 사이 ──
  const lap = Math.min(a.side, LAP * a.dia);
  /** 남겨야 하는 살인가 */
  const solid = (x: number, y: number): boolean => draw.loops.some((l) => windingOf(l, x, y) !== 0) === out || draw.islands.some((l) => windingOf(l, x, y) !== 0);
  let most = 0;
  if (out) most = deepest(a.stock.box, (x, y) => (solid(x, y) ? -1 : 1) * walls.dist(x, y), fine).d + fine;
  let plan: Plan | DrawFail = ['shape'];
  for (const s of [...new Set([lap, lap / Math.SQRT2, Math.min(lap / Math.SQRT2, LAP * r)])]) {
    plan = yield* area(a, rims, side, d0, s, lap, most, walls, solid, fine, wall);
    if (Array.isArray(plan)) return plan;
    if (plan.over <= lap + fine) break;
  }
  const { lots, over, wide, count } = plan as Plan;
  // ── 층 ──
  let begun = false;
  let dives = 0;
  for (const moves of lots) {
    dives += moves.filter((m) => m.t === 'open').length;
    let was = a.top;
    for (const z of a.zs) {
      for (const m of moves) {
        if (m.t === 'cut') {
          way.run(2, m.edges, z);
          continue;
        }
        const [x, y] = m.t === 'open' ? (m.line ? [m.line.ax, m.line.ay] : [m.x + m.r, m.y]) : [m.x, m.y];
        const low = m.t === 'drop' ? a.top + a.gap : m.t === 'hop' ? z + a.gap : was + a.gap;
        if (begun) {
          way.to(0, way.x, way.y, a.safe);
          way.to(0, x, y, a.safe);
          way.to(0, x, y, Math.min(a.safe, low));
        }
        begun = true;
        if (m.t !== 'open' || (!m.r && !m.line)) {
          way.to(1, x, y, z);
          continue;
        }
        way.to(1, x, y, was);
        const deep = was - z;
        if (m.line) {
          const n = legs(deep, lengthOf(m.line), a.tan);
          for (let k = 1; k <= n; k++) way.to(1, ...(k % 2 ? ([m.line.bx, m.line.by] as const) : ([m.line.ax, m.line.ay] as const)), was - (deep * k) / n);
          // 비탈을 되돌아가며 깎는다
          way.to(2, ...(n % 2 ? ([m.line.ax, m.line.ay] as const) : ([m.line.bx, m.line.by] as const)), z);
        } else {
          const n = Math.max(1, Math.ceil(deep / a.tan / ((m.r * Math.PI) / 2) - 1e-9));
          const quarter = (k: number): Edge => arcEdge(m.x, m.y, m.r, (side * k * Math.PI) / 2, (side * Math.PI) / 2);
          for (let k = 0; k < n; k++) way.edge(1, quarter(k), was - (deep * (k + 1)) / n);
          for (let k = n; k < n + 4 || k % 4; k++) way.edge(2, quarter(k), z);
        }
      }
      was = z;
      yield;
    }
  }
  return { ...base, steps: way.steps, rings: count, over, wide, tabs: [], dives };
}
/** 두 윤곽이 서로 가로지르는 데(없으면 null) */
export function crossed(every: readonly (readonly Edge[])[], fine: number): [number, number] | null {
  const boxes = every.map(boxOf);
  for (const [i, l] of every.entries())
    for (const [j, q] of every.slice(0, i).entries()) {
      const [p, s] = [boxes[i]!, boxes[j]!];
      if (p[0] > s[2] || p[2] < s[0] || p[1] > s[3] || p[3] < s[1]) continue;
      for (const e of l) for (const f of q) for (const [u, v] of meets(e, f)) if (crosses(e, u, f, v, l, q, fine)) return pointAt(e, u) as [number, number];
    }
  return null;
}
const legs = (deep: number, len: number, tan: number): number => Math.max(1, Math.ceil(deep / (len * tan) - 1e-9));
/** 고리 a가 고리 b 안에 있나(서로 가로지르지 않을 때) */
export function within(a: readonly Edge[], b: readonly Edge[]): boolean {
  let votes = 0;
  for (const s of [0.17, 0.5, 0.83]) for (const e of [a[0]!, a[Math.floor(a.length / 2)]!, a[a.length - 1]!]) votes += windingOf(b, ...(pointAt(e, s) as [number, number])) ? 1 : -1;
  return votes > 0;
}

/** 윤곽의 점마다 공구가 지난 데까지의 거리에서, 남길 살보다 두껍게 남는 데들. 온 둘레가 그러면 가장 두꺼운 데 하나만 */
export function* leftOf(l: readonly Edge[], side: 1 | -1, near: Walls, r: number, leave: number, fine: number): Generator<void, Left[] | Left> {
  const pts = [...along(l, r / 4)].map((p) => ({ ...p, t: 0 }));
  for (const [k, p] of pts.entries()) {
    if (k % 512 === 511) yield;
    p.t = near.dist(p.x, p.y) - r - leave;
  }
  const over = 2 * fine;
  const from = pts.findIndex((p) => p.t <= over);
  if (from < 0) return pts.map(({ x, y, t }): Left => ({ x, y, t, neck: true })).reduce((p, q) => (q.t > p.t ? q : p));
  const out: Left[] = [];
  const n = pts.length;
  const on = (i: number): (typeof pts)[0] => pts[(((from + i) % n) + n) % n]!;
  for (let i = 1; i <= n; i++) {
    if (on(i).t <= over) continue;
    let [a, b] = [i, i];
    while (b < n && on(b + 1).t > over) b++;
    i = b;
    const top = peak(Array.from({ length: b - a + 1 }, (_, k) => on(a + k)), r / 4, (e, s) => near.dist(...(pointAt(e, s) as [number, number])) - r - leave);
    const [x, y] = pointAt(top.e, top.s);
    // 살이 얇아지는 두 끝까지 늘려 꺾인 각을 더한다: 둥근 귀에서는 그 끝도 굽어 있다
    while (b - a < n && on(a - 1).t > over / 80) a--;
    while (b - a < n && on(b + 1).t > over / 80) b++;
    let turn = 0;
    for (let k = a - 1; k <= b; k++) {
      const [p, q] = [on(k), on(k + 1)];
      for (const v of p.k === q.k && q.s > p.s ? [q.e.sweep * (q.s - p.s)] : [p.e.sweep * (1 - p.s), bendAt(p.e, q.e), q.e.sweep * q.s]) turn += Math.max(0, side * v);
    }
    out.push({ x, y, t: top.t, neck: !corner(l, top.k, top.s, side, r + leave, top.t), turn });
  }
  return out;
}
/**
 * 잇단 점들에서 at이 가장 큰 데. 점 사이에서 셋으로 나눠 찾는다. at은 길보다 빨리 바뀌지 않으므로, 점에서 본 값이 가장 큰 점보다 점의 사이(gap)만큼 작은 봉우리까지는 점 사이에서 더 높을 수 있다.
 * 토막이 바뀌는 자리의 점은 뒤의 토막에만 든다(660차): 봉우리가 앞 토막의 끝 쪽에 있을 수 있으므로 이웃한 점이 다른 토막이면 그 점까지도 찾는다. 그러지 않으면 남는 살을 얇게 말한다
 */
export function peak<T extends { e: Edge; s: number; t: number }>(run: readonly T[], gap: number, at: (e: Edge, s: number) => number): T {
  let best = run.reduce((p, q) => (q.t > p.t ? q : p));
  const most = best.t;
  const climb = (p: T, a: number, b: number): void => {
    for (let k = 0; k < 30; k++) {
      const [u, v] = [a + (b - a) / 3, b - (b - a) / 3];
      if (at(p.e, u) < at(p.e, v)) a = u;
      else b = v;
    }
    const s = (a + b) / 2;
    const t = at(p.e, s);
    if (t > best.t) best = { ...p, s, t };
  };
  for (const [i, p] of run.entries()) {
    const [was, next] = [run[i - 1], run[i + 1]];
    if (p.t < most - gap || p.t < (was?.t ?? -Infinity) || p.t < (next?.t ?? -Infinity)) continue;
    const by = gap / Math.max(lengthOf(p.e), 1e-9);
    climb(p, Math.max(0, p.s - by), Math.min(1, p.s + by));
    if (was && was.e !== p.e) climb(was, was.s, 1);
    if (next && next.e !== p.e) climb(next, 0, next.s);
  }
  return best;
}
/** 그 두께가 이웃한 두 변이 만나는 귀 하나에서 나오는 것인가. 공구가 d까지 다가가는 귀의 살은 (d − ρ) ÷ sin(각 ÷ 2) + ρ − d이다(ρ = 귀의 반지름) */
function corner(l: readonly Edge[], k: number, s: number, side: 1 | -1, d: number, t: number): boolean {
  const n = l.length;
  const e = l[k]!;
  const small = e.r > 0 && e.r < d && e.sweep * side > 0;
  const turn = small ? Math.abs(e.sweep) + Math.max(0, side * bendAt(l[(k + n - 1) % n]!, e)) + Math.max(0, side * bendAt(e, l[(k + 1) % n]!)) : s < 0.5 ? side * bendAt(l[(k + n - 1) % n]!, e) : side * bendAt(e, l[(k + 1) % n]!);
  const rho = small ? e.r : 0;
  return turn > 1e-6 && turn < Math.PI && t <= ((d - rho) / Math.sin((Math.PI - turn) / 2) + rho - d) * 1.02 + 1e-6;
}

interface Plan {
  lots: Move[][];
  over: number;
  wide: { x: number; y: number; w: number }[];
  count: number;
}
/** s씩 떨어진 고리들과 그 차례. most = 소재에서 윤곽까지 가장 먼 거리(바깥 둘레에서만) */
function* area(a: DrawAsk, rims: readonly Rim[], side: 1 | -1, d0: number, s0: number, lap: number, most: number, walls: Walls, solid: (x: number, y: number) => boolean, fine: number, first: readonly Chain<Rim>[]): Generator<void, Plan | DrawFail> {
  const r = a.dia / 2;
  const more = most ? Math.max(0, Math.ceil((most + r - lap - d0) / s0 - 1e-9)) : Infinity;
  const s = most && more ? Math.min(s0, (most + r - lap - d0) / more) : s0;
  const nodes: Node[] = [];
  /** 소재에 닿는 고리인가 */
  const touches = (c: Chain<Rim>): boolean => {
    if (!most) return true;
    for (const p of along(c.edges, r / 2)) if (a.stock.inside(p.x, p.y) > -r - r / 4) return true;
    return false;
  };
  const put = (c: Chain<Rim>, d: number, level: number, step: number): number => nodes.push({ c, road: new Road(c), d, level, step, kids: new Set(), links: new Map(), done: false }) - 1;
  /** 안의 고리들을 바로 바깥 고리에 잇는다: 안의 어느 점에서든 바깥 고리까지는 꼭 step이다 */
  const link = (kids: readonly number[], outs: readonly number[], step: number): void => {
    const shelf = new Shelf<number>(Math.max(step, r / 2) * 2);
    for (const k of outs) for (const e of nodes[k]!.c.edges) shelf.add(e, k);
    for (const k of kids)
      for (const p of along(nodes[k]!.c.edges, r / 2)) {
        const hit = new Set<number>();
        shelf.near(p.x, p.y, step + fine, (e, j) => {
          if (!hit.has(j) && distanceTo(e, p.x, p.y) <= step + fine / 4) hit.add(j);
          return false;
        });
        for (const j of hit) {
          nodes[j]!.kids.add(k);
          const l = nodes[k]!.links.get(j);
          if (l) l.push(p.at);
          else nodes[k]!.links.set(j, [p.at]);
        }
      }
  };
  let was: number[] = [];
  let count = 0;
  for (let k = 0; k <= more; k++) {
    const got = k ? yield* rings(rims, d0 + k * s, fine) : first;
    if (!got) return ['shape'];
    const now = got.filter(touches).map((c) => put(c, d0 + k * s, k, s));
    if (k) link(now, was, s);
    if (!now.length) break;
    count++;
    was = now;
    yield;
  }
  // 겹의 사이가 공구 반지름보다 넓으면 안쪽이 빈 고리의 한가운데가 남을 수 있다
  if (s > LAP * r)
    for (const level of new Set(nodes.map((n) => n.level))) {
      const bare = nodes.flatMap((n, k) => (n.level === level && !n.kids.size && (!most || areaOf(n.c.edges) * side > 0) ? [k] : []));
      if (!bare.length) continue;
      const got = yield* rings(rims, nodes[bare[0]!]!.d + LAP * r, fine);
      if (!got) return ['shape'];
      const mine = got.map((c) => put(c, nodes[bare[0]!]!.d + LAP * r, level + 0.5, LAP * r));
      link(mine, bare, LAP * r);
      // 다른 고리의 안쪽 것은 이미 있다
      for (const k of mine) if (!nodes[k]!.links.size) nodes[k]!.done = true;
    }

  // ── 차례 ──
  const cleared = new Walls(Math.max(r, s) / 2);
  /** 그 자리의 공구가 새로 먹는 두께 */
  const bite = (x: number, y: number): number => Math.min(cleared.dist(x, y, a.dia), most ? Math.max(0, a.stock.inside(x, y) + r) : Infinity);
  const plan: Plan = { lots: [], over: 0, wide: [], count };
  let moves: Move[] = [];
  let at: P2 | null = null;
  /** 방금 돈 고리와, 그 위의 자리(원호로 나왔으면 -1) */
  let last = -1;
  let spot = -1;
  /** 방금 지나 아직 깎은 데로 치지 않은 길. 고리가 먹는 두께는 그 고리로 들어온 길을 빼고 잰다: 들어온 원호 바로 곁만 얇아 보인다 */
  const fresh: Edge[] = [];
  const settle = (): void => {
    for (const e of fresh) cleared.add(e);
    fresh.length = 0;
  };
  const go = (l: Edge[]): void => {
    const cut = l.filter((e) => lengthOf(e) > 1e-9);
    if (!cut.length) return;
    moves.push({ t: 'cut', edges: cut });
    for (const e of cut) fresh.push(e);
    at = [cut[cut.length - 1]!.bx, cut[cut.length - 1]!.by];
  };
  const line = (to: P2): Edge => lineEdge(at![0], at![1], to[0], to[1]);
  /** 벽에 닿지 않고 넣은 폭 안으로 갈 수 있나 */
  const free = (e: Edge, need: number): boolean => holds(e, (x, y) => walls.dist(x, y, need * 2 + lengthOf(e)), need, fine) && holds(e, (x, y) => -bite(x, y), -lap - fine / 4, fine);
  const hop = (p: P2): void => {
    moves.push({ t: 'hop', x: p[0], y: p[1] });
    at = p;
  };
  /** 고리를 at0에서 한 바퀴. 처음 여는 고리가 아니면 먹는 두께를 잰다 */
  const loop = (k: number, at0: number, open: boolean): void => {
    const n = nodes[k]!;
    const { edges } = n.road.slice(at0, at0 + n.road.length);
    if (!open) {
      let run: { x: number; y: number; w: number } | null = null;
      for (const p of along(edges, r / 4)) {
        const w = bite(p.x, p.y);
        plan.over = Math.max(plan.over, w);
        if (w <= lap + fine) run = null;
        else if (!run) plan.wide.push((run = { x: p.x, y: p.y, w }));
        else if (w > run.w + 1e-9) Object.assign(run, { x: p.x, y: p.y, w });
      }
    }
    settle();
    go(edges);
    settle();
    n.done = true;
    [last, spot] = [k, at0];
  };
  /** 막힌 데를 연다: 가장 깊은 데에서 내려가 그 고리로 */
  const open = (k: number): DrawFail | null => {
    const n = nodes[k]!;
    const { edges } = n.c;
    const inside = (x: number, y: number): boolean => windingOf(edges, x, y) !== 0;
    // 고리 밖에서는 고리에서 멀어진 만큼 얕게: 고리를 넘을 때 값이 튀지 않아야 나눠 찾을 수 있다
    const rim = new Walls(Math.max(r, fine) * 2, edges);
    let mid = deepest(boxOf(edges), (x, y) => (solid(x, y) ? -walls.dist(x, y) : inside(x, y) ? walls.dist(x, y) : n.d - rim.dist(x, y)), Math.max(fine, a.dia / 200));
    // 폭이 공구와 꼭 같은 홈에서는 고리가 곧 가장 깊은 데다: 찾은 점이 고리보다 얕으면 고리 위로
    if (mid.d < n.d) {
      const [x, y] = n.road.at(locate(edges, mid.x, mid.y).at);
      mid = { x, y, d: n.d };
    }
    const room = mid.d - d0;
    const floor = r + a.leave;
    if (a.enter === 'plunge') moves.push({ t: 'open', x: mid.x, y: mid.y, r: 0, line: null });
    else if (a.enter === 'helix') {
      if (room < ROOM * a.dia - 2 * fine) return ['deep-helix', mid.x, mid.y, 2 * mid.d, 2 * (floor + ROOM * a.dia)];
      moves.push({ t: 'open', x: mid.x, y: mid.y, r: Math.min(CORE * r, room), line: null });
    } else {
      // 가운데를 지나는 가장 긴 곧은 자리. 바깥 둘레의 만에서는 입으로 빠져나가 벽이 없는 데로 끝없이 갈 수 있다: 도면만큼 갔으면 그친다
      const span = ((b) => Math.hypot(b[2] - b[0], b[3] - b[1]))(boxOf(rims.map((w) => w.e)));
      const reach = (dx: number, dy: number): number => {
        // 멀리까지 묻지 않는다: 큰 포켓의 한가운데에서는 벽까지의 칸을 모두 훑게 된다
        const ok = (t: number): number => walls.dist(mid.x + dx * t, mid.y + dy * t, d0 + 4 * a.dia) - d0 + fine / 1000;
        // 폭이 공구와 꼭 같은 홈에서는 여유가 0인 채로 간다. 그래도 걸음은 공구 반지름의 16분의 1이라, 사이에 튀어나온 귀가 있어도 반지름의 2,000분의 1보다 깊이 넘지 않는다
        let [lo, hi] = [0, 0];
        for (let i = 0; i < 4000 && lo < span; i++) {
          const by = ok(lo);
          hi = lo + Math.max(by, r / 16);
          if (ok(hi) < 0) break;
          lo = hi;
        }
        for (let i = 0; i < 20; i++) {
          const m = (lo + hi) / 2;
          if (ok(m) < 0) hi = m;
          else lo = m;
        }
        return lo;
      };
      let best = { len: -1, a: 0, f: 0, b: 0 };
      // 5도마다와, 고리의 긴 변들의 쪽(각이 어중간한 좁은 홈은 그 쪽으로만 길다)
      const ways = [...Array.from({ length: 36 }, (_, i) => (i * Math.PI) / 36), ...edges.filter((e) => !e.r && lengthOf(e) > r / 2).slice(0, 64).map((e) => Math.atan2(e.by - e.ay, e.bx - e.ax))];
      for (const q of ways) {
        const [f, b] = [reach(Math.cos(q), Math.sin(q)), reach(-Math.cos(q), -Math.sin(q))];
        if (f + b > best.len + fine) best = { len: f + b, a: q, f, b };
      }
      if (best.len < 2 * ROOM * a.dia - 2 * fine) return ['deep-ramp', mid.x, mid.y, best.len + 2 * floor, 2 * (floor + ROOM * a.dia)];
      // 한 층을 한 번에 내려갈 만큼이면 된다
      const deep = (a.top - a.zs[a.zs.length - 1]!) / a.zs.length;
      const want = Math.min(best.len, Math.max(deep / a.tan, 2 * ROOM * a.dia));
      const [f, b] = best.f < want / 2 ? [best.f, want - best.f] : best.b < want / 2 ? [want - best.b, best.b] : [want / 2, want / 2];
      const [c, q] = [Math.cos(best.a), Math.sin(best.a)];
      moves.push({ t: 'open', x: mid.x, y: mid.y, r: 0, line: lineEdge(mid.x - c * b, mid.y - q * b, mid.x + c * f, mid.y + q * f) });
    }
    const m = moves[moves.length - 1]! as Extract<Move, { t: 'open' }>;
    if (m.line) {
      cleared.add(m.line);
      const n2 = legs((a.top - a.zs[a.zs.length - 1]!) / a.zs.length, lengthOf(m.line), a.tan);
      at = n2 % 2 ? [m.line.ax, m.line.ay] : [m.line.bx, m.line.by];
    } else if (m.r) {
      for (let i = 0; i < 4; i++) cleared.add(arcEdge(m.x, m.y, m.r, (i * Math.PI) / 2, Math.PI / 2));
      at = [m.x + m.r, m.y];
    } else {
      cleared.add(lineEdge(m.x, m.y, m.x, m.y));
      at = [m.x, m.y];
    }
    // 내려간 길의 끝은 그 고리의 밖일 수 있다: 가운데 쪽으로 되돌아가다가 고리를 처음 만나는 데로. 안이면 가장 가까운 데까지 곧게 가도 고리를 넘지 않는다
    let to: P2 | null = null;
    if (!inside(...(at as [number, number]))) {
      const back = line([mid.x, mid.y]);
      let first = Infinity;
      for (const e of edges) for (const [s] of meets(back, e)) first = Math.min(first, s);
      if (first <= 1) to = pointAt(back, first);
    }
    const start = to ? locate(edges, ...(to as [number, number])).at : locate(edges, ...(at as [number, number])).at;
    go([line(n.road.at(start))]);
    loop(k, start, true);
    return null;
  };
  /** 소재 밖에서 들어간다: 윤곽에서 곧게 멀어지는 쪽으로 소재를 벗어날 때까지 */
  const drop = (k: number): boolean => {
    const n = nodes[k]!;
    let best: { at: number; u: number; p: P2; o: P2 } | null = null;
    const step = n.road.length / 48;
    let sum = 0;
    const tries = [...Array.from({ length: 48 }, (_, i) => i * step), ...n.c.edges.map((e) => (sum += lengthOf(e)) - lengthOf(e) / 2)];
    for (const l of tries) {
      const [p, h] = [n.road.at(l), n.road.heading(l)];
      const [nx, ny] = [-side * h[1], side * h[0]];
      const u = a.stock.leaves(p[0], p[1], nx, ny, r + a.clear);
      if (best && u >= best.u - fine) continue;
      const o: P2 = [p[0] + nx * u, p[1] + ny * u];
      if (u > 0 && !holds(lineEdge(...p, ...o), (x, y) => walls.dist(x, y, n.d * 2 + u), n.d, fine)) continue;
      best = { at: l, u, p, o };
    }
    if (!best) return false;
    moves.push({ t: 'drop', x: best.o[0], y: best.o[1] });
    at = best.o;
    go([line(best.p)]);
    loop(k, best.at, false);
    return true;
  };
  /** 마지막 겹: 벽에 접하는 4분의 1바퀴로 들어가고 나온다 */
  const lead = (k: number): boolean => {
    const n = nodes[k]!;
    let sum = 0;
    const here = at!;
    const tries = [...n.c.edges.map((e) => (sum += lengthOf(e)) - lengthOf(e) / 2), ...Array.from({ length: 16 }, (_, i) => (i * n.road.length) / 16)].map((l) => ({ l, far: ((p) => Math.hypot(p[0] - here[0], p[1] - here[1]))(n.road.at(l)) }));
    tries.sort((p, q) => p.far - q.far);
    for (const { l } of tries.slice(0, 24))
      for (const by of [1, 0.6, 0.3]) {
        const rho = s * by;
        const [p, h] = [n.road.at(l), n.road.heading(l)];
        const [cx, cy] = [p[0] - side * h[1] * rho, p[1] + side * h[0] * rho];
        const come = arcEdge(cx, cy, rho, Math.atan2(-h[1], -h[0]), (side * Math.PI) / 2);
        const quit = arcEdge(cx, cy, rho, Math.atan2(p[1] - cy, p[0] - cx), (side * Math.PI) / 2);
        const clear = (e: Edge): boolean => holds(e, (x, y) => walls.dist(x, y, d0 * 2 + rho), d0, fine);
        if (!clear(quit) || !free(come, d0)) continue;
        const start: P2 = [come.ax, come.ay];
        if (!reach(start, d0)) continue;
        go([{ ...come, bx: p[0], by: p[1] }]);
        loop(k, l, false);
        go([{ ...quit, ax: p[0], ay: p[1] }]);
        spot = -1;
        return true;
      }
    return false;
  };
  /** 지금 자리에서 그 점까지: 곧게, 방금 돈 고리를 따라가서, 아니면 넘어서(이미 깎은 자리일 때만) */
  const reach = (to: P2, need: number): boolean => {
    if (at) {
      const e = line(to);
      if (lengthOf(e) < 1e-9) return true;
      if (free(e, need)) {
        go([e]);
        return true;
      }
      if (last >= 0 && spot >= 0) {
        const { road } = nodes[last]!;
        const q = locate(road.c.edges, ...(to as [number, number]));
        const e2 = lineEdge(...road.at(q.at), ...to);
        if (lengthOf(e2) < 1e-9 || free(e2, need)) {
          walk(q.at);
          go([e2]);
          return true;
        }
      }
    }
    if (bite(...(to as [number, number])) > fine / 4) return false;
    hop(to);
    return true;
  };
  /** 방금 돈 고리 위를 가까운 쪽으로 */
  const walk = (to: number): void => {
    const { road } = nodes[last]!;
    const ahead = (((to - spot) % road.length) + road.length) % road.length;
    go(ahead <= road.length / 2 ? road.slice(spot, spot + ahead).edges : reversed(road.slice(spot + ahead - road.length, spot).edges));
    spot = to;
  };
  /** 안의 고리에서 바로 바깥의 고리로 */
  const enter = (k: number): void => {
    const n = nodes[k]!;
    if (n.level === 0 && lead(k)) return;
    const here = at ? locate(n.c.edges, ...(at as [number, number])) : null;
    // 깊이는 길보다 빨리 바뀌지 않는다: 두 고리의 사이보다 멀지 않으면 그 사이를 벗어나지 않는다
    if (here && spot >= 0 && here.d <= nodes[last]!.d - n.d + fine / 4) {
      go([line(n.road.at(here.at))]);
      return loop(k, here.at, false);
    }
    // 건너갈 자리가 있는 안의 고리: 방금 돈 것이 먼저
    const from = n.kids.has(last) ? last : [...n.kids].find((j) => nodes[j]!.done)!;
    const spots = nodes[from]!.links.get(k)!;
    let best = spots[0]!;
    if (from === last && spot >= 0) {
      const { length } = nodes[last]!.road;
      const far = (v: number): number => ((d) => Math.min(d, length - d))(Math.abs(v - spot) % length);
      for (const v of spots) if (far(v) < far(best)) best = v;
      walk(best);
    } else hop(nodes[from]!.road.at(best));
    const to = locate(n.c.edges, ...(at as unknown as [number, number]));
    go([line(n.road.at(to.at))]);
    loop(k, to.at, false);
  };
  /** 섬을 둘러싼 고리인데 그 바깥으로 도는 겹이 없다(섬과 벽 사이가 두 겹보다 좁다): 이미 깎은 길의 가장 가까운 데서 건너간다 */
  const bridge = (k: number): boolean => {
    const n = nodes[k]!;
    let best: { at: number; far: number; p: P2; j: number; q: number } | null = null;
    for (const [j, m] of nodes.entries()) {
      if (!m.done || !m.links.size === !!m.level) continue;
      for (const p of along(n.c.edges, r / 2)) {
        const q = locate(m.road.c.edges, p.x, p.y);
        if (best && q.d >= best.far - fine) continue;
        if (!holds(lineEdge(...(m.road.at(q.at) as [number, number]), p.x, p.y), (x, y) => walls.dist(x, y, d0 * 2 + q.d), d0, fine)) continue;
        best = { at: p.at, far: q.d, p: m.road.at(q.at), j, q: q.at };
      }
    }
    if (!best) return false;
    if (best.j === last && spot >= 0) walk(best.q);
    else hop(best.p);
    go([line(n.road.at(best.at))]);
    loop(k, best.at, false);
    return true;
  };
  const stack: { k: number; kids: number[] }[] = [];
  // 안쪽으로 닫힌 고리부터: 섬을 둘러싼 고리는 거기서 건너간다
  const roots = [...nodes.keys()].filter((k) => nodes[k]!.level === 0);
  for (const root of [...roots.filter((k) => areaOf(nodes[k]!.c.edges) * side > 0), ...roots.filter((k) => areaOf(nodes[k]!.c.edges) * side <= 0)]) {
    if (nodes[root]!.done) continue;
    stack.push({ k: root, kids: [...nodes[root]!.kids] });
    while (stack.length) {
      const t = stack[stack.length - 1]!;
      const kid = t.kids.find((j) => !nodes[j]!.done);
      if (kid !== undefined) {
        stack.push({ k: kid, kids: [...nodes[kid]!.kids] });
        continue;
      }
      stack.pop();
      if (nodes[t.k]!.done) continue;
      if (nodes[t.k]!.kids.size) enter(t.k);
      else if (!(most && drop(t.k))) {
        // 바깥 둘레의 가장 바깥 고리는 안이 없어 열 수 없다
        const fail: DrawFail | null = areaOf(nodes[t.k]!.c.edges) * side > 0 ? open(t.k) : !most && bridge(t.k) ? null : ['shape'];
        if (fail) return fail;
      }
      yield;
    }
    // 이어진 고리가 모두 끝났으면 다음 것은 따로 깎는다
    const tied = nodes.some((n) => n.done && [...n.links.keys()].some((j) => !nodes[j]!.done));
    if (!tied) {
      plan.lots.push(moves);
      [moves, at, last, spot] = [[], null, -1, -1];
    }
  }
  if (moves.length) plan.lots.push(moves);
  return plan;
}

/** 둘레만 한 줄: 고리마다 돌며 내려간다 */
function* slots(a: DrawAsk, wall: readonly Chain<Rim>[], loops: readonly Edge[][], side: 1 | -1, way: Way, fine: number): Generator<void, { tabs: Tab[]; dives: number } | { fail: DrawFail }> {
  const r = a.dia / 2;
  const off = r + a.leave;
  const { tabs: t } = a.draw;
  const floor = a.zs[a.zs.length - 1]!;
  const under = tabBase(floor, a.bottom);
  const high = t ? under + t.height : -Infinity;
  if (t && t.at.length && high >= a.top - fine) return { fail: ['tab-high', t.height, a.top - under] };
  const roads = wall.map((c) => new Road(c));
  const cuts: { road: Road<Rim>; tabs: [number, number, Tab][] }[] = roads.map((road) => ({ road, tabs: [] }));
  const list: Tab[] = [];
  for (const l of t?.at.length ? loops : []) {
    const all = l.reduce((q, e) => q + lengthOf(e), 0);
    for (const s of t!.at) {
      // 자리는 반시계로 잰다
      const on = new Road({ edges: l, of: l.map((e): Rim => ({ e, side })), closed: true });
      const ccw = areaOf(l) > 0;
      const u = (ccw ? s : 1 - s) * all;
      const [p, h] = [on.at(u), on.heading(u)];
      const tab: Tab = { x: p[0], y: p[1], tx: h[0], ty: h[1], nx: -side * h[1], ny: side * h[0] };
      const [px, py] = [p[0] + tab.nx * off, p[1] + tab.ny * off];
      let best = { k: -1, at: 0, d: Infinity };
      for (const [k, c] of wall.entries()) {
        const q = locate(c.edges, px, py);
        if (q.d < best.d) best = { k, ...q };
      }
      // 완만하게 오목한 데(짧은 직선으로 그린 곡선)에서는 길이 그 점의 법선에서 조금 비켜 지난다. 공구가 들어가지 못하는 귀에는 두지 않는다
      if (best.d > r / 2) return { fail: ['tab-fit', p[0], p[1]] };
      const { road } = cuts[best.k]!;
      const gap = (v: number): number => tabGap(tab, t!.width, 2 * off, ...(road.at(v) as [number, number])) - r;
      const march = (dir: 1 | -1): number => {
        let v = 0;
        for (let i = 0; i < 2000 && v < road.length / 2; i++) {
          const g = gap(best.at + dir * v);
          if (g > -fine / 100) break;
          v += Math.max(-g, fine / 100);
        }
        return v;
      };
      const [b, f] = [best.at - march(-1), best.at + march(1)];
      if (f - b >= road.length / 2) return { fail: ['tab-fit', p[0], p[1]] };
      // 같은 고리의 다른 데나 곁의 고리가 그 띠를 지나면 붙임살이 잘린다
      const spare = (e: Edge): boolean => holds(e, (x, y) => tabGap(tab, t!.width, 2 * off, x, y), r - fine, fine);
      if (!road.slice(f, b + road.length).edges.every(spare) || roads.some((x, k) => k !== best.k && !x.c.edges.every(spare))) return { fail: ['tab-fit', p[0], p[1]] };
      cuts[best.k]!.tabs.push([b, f, tab]);
      list.push(tab);
      yield;
    }
  }
  let begun = false;
  for (const { road, tabs } of cuts) {
    const L = road.length;
    const mod = (v: number): number => ((v % L) + L) % L;
    const own = tabs.map(([b, e, tab]): [number, number, Tab] => [mod(b), mod(b) + e - b, tab]).sort((p, q) => p[0] - q[0]);
    /** 붙임살 사이의 빈 데 [처음, 끝) */
    const spans = own.map(([, e], k): [number, number] => [e, k + 1 < own.length ? own[k + 1]![0] : own[0]![0] + L]);
    for (const [k, [p, q]] of spans.entries()) if (q - p < 2 * ROOM * a.dia) return { fail: ['tab-fit', own[k]![2].x, own[k]![2].y] };
    // 시작은 첫 붙임살 뒤나 가장 긴 곧은 변의 가운데
    let pos = spans[0]?.[0] ?? 0;
    if (!spans.length) {
      let [sum, long] = [0, 0];
      for (const e of road.c.edges) {
        const len = lengthOf(e);
        if (len * (e.r ? 0.5 : 1) > long) [long, pos] = [len * (e.r ? 0.5 : 1), sum + len / 2];
        sum += len;
      }
    }
    /** from에서 to까지의 토막(거꾸로도). 여러 바퀴면 나눠서 */
    const walk = (from: number, to: number): Edge[] => {
      const out: Edge[] = [];
      if (to < from) return walk(to, from).map(turned).reverse();
      for (let v = from; to - v > 1e-9; v += L) for (const e of road.slice(v, Math.min(to, v + L)).edges) out.push(e);
      return out;
    };
    const slope = a.enter === 'plunge' ? 0 : 1 / a.tan;
    const [x, y] = road.at(pos);
    if (begun) {
      way.to(0, way.x, way.y, a.safe);
      way.to(0, x, y, a.safe);
      way.to(0, x, y, Math.min(a.safe, a.top + a.gap));
    }
    begun = true;
    way.to(1, x, y, a.top);
    let was = a.top;
    for (const z of a.zs) {
      yield;
      if (!spans.length || z >= high - 1e-9) {
        const down = (was - z) * slope;
        if (down) way.sink(walk(pos, pos + down), z);
        else way.to(1, way.x, way.y, z);
        pos = mod(pos + down);
        way.run(2, walk(pos, pos + L), z);
        was = z;
        continue;
      }
      // 붙임살 앞까지 앞 층의 높이로 간다
      const i0 = spans.reduce((q, [p], k) => (mod(p - pos + 1e-9) < mod(spans[q]![0] - pos + 1e-9) ? k : q), 0);
      if (mod(spans[i0]![0] - pos + 1e-9) > 2e-9) way.run(2, walk(pos, pos + mod(spans[i0]![0] - pos)), way.z);
      for (let k = 0; k < spans.length; k++) {
        const j = (i0 + k) % spans.length;
        const [p, q] = spans[j]!;
        if (way.z > was) way.to(1, way.x, way.y, was);
        let need = (way.z - z) * slope;
        let v = p;
        for (let dir = 1; need > 1e-9; dir = -dir) {
          const by = Math.min(need, dir > 0 ? q - v : v - p);
          way.sink(walk(v, v + dir * by), way.z - ((way.z - z) * by) / need);
          v += dir * by;
          need -= by;
        }
        way.to(1, way.x, way.y, z);
        if (v !== p) way.run(2, walk(v, p), z);
        way.run(2, walk(p, q), z);
        // 붙임살을 넘는다
        way.to(2, way.x, way.y, high);
        const next = spans[(j + 1) % spans.length]!;
        way.run(2, walk(q, q + mod(next[0] - q)), high);
        pos = next[0];
      }
      was = z;
    }
  }
  return { tabs: list, dives: cuts.length };
}
/** 붙임살의 두께를 재는 데: 소재의 바닥과 깎는 바닥 가운데 높은 쪽. 뚫으려고 소재의 바닥보다 아래까지 깎으면 그 아래에는 남을 살이 없다 */
export const tabBase = (floor: number, bottom: number): number => Math.max(floor, bottom);
/** 붙임살의 띠(윤곽에서 홈의 폭만큼)까지의 거리 */
export function tabGap(t: Tab, width: number, slot: number, x: number, y: number): number {
  const [dx, dy] = [x - t.x, y - t.y];
  const [u, v] = [Math.abs(dx * t.tx + dy * t.ty) - width / 2, dx * t.nx + dy * t.ny];
  return Math.hypot(Math.max(0, u), Math.max(0, -v, v - slot));
}
