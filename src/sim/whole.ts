/**
 * 610차: 여러 면에서 깎은 모양을 한 덩어리로(순수 셈 — 워커와 시험이 쓴다).
 *
 * 어느 면에서 깎든 걷어 낸 살은 돌아오지 않으므로, 다 깎은 모양은 면마다 남은 것의 겹친 데다. 면마다의 높이 지도는 깎기(engine.ts)가 그대로 만들고, 그 겉면은 carved.ts와 같은 뜻으로 모은다:
 * 저마다의 높이 지도의 면 가운데 다른 면이 비우지 않은 곳과, 소재 상자의 겉면 가운데 어느 면도 비우지 않은 곳. 면의 방향은 아무 쪽이나 된다(45도 모따기, 기울인 구멍).
 * 자르는 셈(under)도 carved.ts의 것이다 — 답이 둘로 갈리지 않게. 부피를 칸으로 나누지 않는다.
 *
 * | 정한 것 | 까닭 |
 * |---|---|
 * | 공작물에서 자리를 아는 면만 받는다(부르는 쪽이 고른다 — app/whole.ts) | 회전축만 돌린 면은 도는 중심을 모르면 어디인지 모른다 |
 * | 깎지 않은 마디의 높이는 그 자리에서 본 소재의 겉면(그보다 아주 조금 위) | 소재 위 아득한 데에 두면 벽이 한 칸 안에서 깎인 쪽으로 쏠린다. 옆이나 비스듬한 면에서도 벽이 칸의 가운데를 지난다 |
 * | 날이 겉면 위로만 지나간 마디는 그 높이(겉면에서 한 칸까지) | 깎인 면이 겉면으로 빠져나가는 데(모따기의 끝)가 꺾이지 않게 |
 * | 상자의 모서리 곁 마디는 이웃한 마디에서 보이는 겉면들 가운데 높은 것 | 두 겉면이 만나는 모서리를 깎지도 않았는데 무디게 하지 않게 |
 * | 겹친 두 면(위에서 판 바닥이 아래에서 판 바닥과 꼭 닿은 곳 등)은 마주 보면 둘 다 버리고, 같은 쪽을 보면 하나만 | 두께 없는 막이나 두 겹이 되지 않게(eps = 칸의 십억분의 1) |
 *
 * 어림은 칸 하나뿐이다: 면마다 벽이 그 면의 격자 한 칸(빗변 √2칸) 안에서 비스듬하므로, 두 면이 만나는 모서리도 그만큼 무디거나 어긋날 수 있다.
 *
 * 일의 크기: 면마다 깎기 한 번(면 수 × 이동) + 마디 수. 그물은 면마다 네 갈래로 나눠 가며(큰 덩어리부터) 다른 면의 가장 높은 값과 낮은 값만 보고 통째로 넣거나 빼므로, 끝까지 나누는 것은 두 면이 만나는 선을 따라서만이다.
 * 기억은 면마다 마디 하나에 15바이트쯤(높이 8 · 표시 1 · 덩어리의 높낮이 5.3). 깎는 동안에는 모든 면의 격자(마디 하나에 5바이트, 612차 깎는 양을 재면 2.5바이트 더)를 함께 쥔다 — 닿음과 깎는 양을 볼 때 다른 면이 그때까지 깎은 것을 묻는다(flesh.ts).
 */
import type { NcFaces } from '../model';
import { split, under, type Vert } from './carved';
import type { SimMoves } from './engine';
import { CutFlesh, faceCut } from './flesh';
import { CutLoad, LoadBook, type LoadInput, type SimLoad } from './load';
import { WALL_SLOPE } from './mesh';
import type { SimHits } from './protocol';
import type { SimBox } from './setup';
import { stitch, type SeamPart } from './stitch';
import { Grow } from './target';
import { prepareTool, type PreparedTool, type SimTool } from './tool';

export interface WholeInput {
  /** flags는 해석기의 것 그대로(면마다 여기서 가른다), back은 쓰지 않는다 */
  moves: SimMoves;
  faces: NcFaces;
  /** 합칠 면(NcFaces.list의 번호) */
  ids: readonly number[];
  /** 소재 상자(공작물의 좌표 = 화면의 좌표) */
  box: SimBox;
  /** 바란 칸의 크기 */
  cell: number;
  tools: { number: number; tool: SimTool }[];
  defaultTool: SimTool;
  /** 닿은 것으로 보지 않는 깊이(기본 0.01) */
  rapidTol?: number;
  /** 612차: 있으면 공구가 한꺼번에 깎는 양을 모든 면에서 잰다 */
  load?: LoadInput;
  /** 612차: 깎는 양만 잰다(작업 시트) — 그물을 만들지 않고 parts는 비어 있다 */
  quiet?: true;
}

/** 그물 하나: 소재의 깎이지 않은 겉면(of = -1)이나 ids의 of번째 면이 깎은 데 */
interface WholePart {
  of: number;
  positions: Float32Array;
  /** 꼭짓점마다 xyz(정규화 정수). 가파른 데만 있고 나머지는 0(면 법선) */
  normals: Int16Array;
  indices: Uint32Array;
}

export interface WholeResult {
  /** positions는 이 점에서 잰 것(소재 상자의 가운데) */
  origin: [number, number, number];
  parts: WholePart[];
  /** 가장 큰 칸(마디 한도로 키운 면이 있으면 바란 것보다 크다) */
  cell: number;
  /** 마디 수의 합 */
  nodes: number;
  /** 611차: 그때까지 모든 면에서 깎인 소재를 지난 급속과, 거기에 닿은 자루 · 홀더(at은 화면의 좌표) */
  events: { move: Int32Array; depth: Float64Array };
  hits: SimHits;
  /** 612차: 한꺼번에 깎는 양(모든 면을 한 표로) */
  load?: SimLoad;
}

/** 높이 지도 하나, 또는 상자의 겉면 하나(h = null, 높이 flat) */
interface Sheet {
  rank: number;
  /** 칸 수와 칸의 크기 */
  cx: number;
  cy: number;
  du: number;
  dv: number;
  /** 이 면의 좌표(U · V = 칸으로 센 자리, W = 높이) → 화면(원점에서), 그 거꾸로. 행 우선 3 × 3 + 옮기기 */
  from: Float64Array;
  to: Float64Array;
  axis: [number, number, number];
  flat: number;
  /** 상자가 차지하는 높이 */
  low: number;
  high: number;
  h: Float64Array | null;
  /** 깎인 마디 */
  live: Uint8Array;
  /** 2, 4, 8 … 칸 덩어리마다의 가장 낮은 값과 높은 값(깎이지 않은 칸은 Infinity — 자르지 않는다) */
  lo: Float64Array[];
  hi: Float64Array[];
}

/** 화면의 점(원점에서) n · p ≤ d */
interface Plane {
  n: [number, number, number];
  d: number;
}

/** 늘어나는 그물 */
class Mesher {
  private p = new Float32Array(3072);
  private v = new Int16Array(3072);
  /** 다음 꼭짓점들의 법선 */
  readonly n = new Int16Array(3);
  private t = new Uint32Array(3072);
  private np = 0;
  private nt = 0;
  private readonly rim = new Grow(new Uint32Array(1024));
  /** q = 점을 맞출 격자(32비트로 꼭 적히는 2의 거듭제곱). 두 면에서 따로 셈한 같은 점이 비트까지 같아진다 */
  constructor(private readonly q: number) {}
  vertex(x: number, y: number, z: number): number {
    if (this.np + 3 > this.p.length) {
      const old = this.p;
      this.p = new Float32Array(old.length * 2);
      this.p.set(old);
      const was = this.v;
      this.v = new Int16Array(old.length * 2);
      this.v.set(was);
    }
    this.v.set(this.n, this.np);
    this.p[this.np] = Math.round(x / this.q) * this.q;
    this.p[this.np + 1] = Math.round(y / this.q) * this.q;
    this.p[this.np + 2] = Math.round(z / this.q) * this.q;
    this.np += 3;
    return this.np / 3 - 1;
  }
  /** rim = 다른 덩어리와 만나는 모서리(a → b가 1, b → c가 2, c → a가 4의 합. stitch.ts가 본다). 두 꼭짓점이 같은 자리면 넣지 않는다 */
  tri(a: number, b: number, c: number, rim: number): void {
    if (this.same(a, b) || this.same(b, c) || this.same(c, a)) return;
    if (rim) this.rim.push((this.nt / 3) * 8 + rim);
    if (this.nt + 3 > this.t.length) {
      const old = this.t;
      this.t = new Uint32Array(old.length * 2);
      this.t.set(old);
    }
    this.t[this.nt] = a;
    this.t[this.nt + 1] = b;
    this.t[this.nt + 2] = c;
    this.nt += 3;
  }
  private same(a: number, b: number): boolean {
    const { p } = this;
    return p[a * 3] === p[b * 3] && p[a * 3 + 1] === p[b * 3 + 1] && p[a * 3 + 2] === p[b * 3 + 2];
  }
  take(of: number): WholePart & SeamPart {
    return { of, positions: this.p.slice(0, this.np), normals: this.v.slice(0, this.np), indices: this.t.slice(0, this.nt), rim: this.rim.a.slice(0, this.rim.n) };
  }
}

const mul = (m: ArrayLike<number>, k: number, x: number, y: number, z: number): number => m[k * 3]! * x + m[k * 3 + 1]! * y + m[k * 3 + 2]! * z;

/** 덩어리 크기마다의 높낮이 */
function pyramid(s: Sheet): void {
  const { cx, cy, live } = s;
  const h = s.h!;
  const w = cx + 1;
  let [nx, ny] = [Math.ceil(cx / 2), Math.ceil(cy / 2)];
  let lo = new Float64Array(nx * ny).fill(Infinity);
  let hi = new Float64Array(nx * ny).fill(-Infinity);
  for (let j = 0; j < cy; j++)
    for (let i = 0; i < cx; i++) {
      const [k, o] = [j * w + i, (j >> 1) * nx + (i >> 1)];
      if (live[k]! | live[k + 1]! | live[k + w]! | live[k + w + 1]!) {
        lo[o] = Math.min(lo[o]!, h[k]!, h[k + 1]!, h[k + w]!, h[k + w + 1]!);
        hi[o] = Math.max(hi[o]!, h[k]!, h[k + 1]!, h[k + w]!, h[k + w + 1]!);
      } else hi[o] = Infinity;
    }
  for (;;) {
    s.lo.push(lo);
    s.hi.push(hi);
    if (nx * ny === 1) return;
    const [mx, my] = [Math.ceil(nx / 2), Math.ceil(ny / 2)];
    const [l, g] = [new Float64Array(mx * my).fill(Infinity), new Float64Array(mx * my).fill(-Infinity)];
    for (let j = 0, k = 0; j < ny; j++)
      for (let i = 0; i < nx; i++, k++) {
        const o = (j >> 1) * mx + (i >> 1);
        l[o] = Math.min(l[o]!, lo[k]!);
        g[o] = Math.max(g[o]!, hi[k]!);
      }
    [lo, hi, nx, ny] = [l, g, mx, my];
  }
}

/** 한 칸의 높낮이(깎이지 않았으면 둘 다 Infinity) */
const pair = [0, 0];
function cellRange({ h, live, cx }: Sheet, i: number, j: number): void {
  const w = cx + 1;
  const k = j * w + i;
  if (!(live[k]! | live[k + 1]! | live[k + w]! | live[k + w + 1]!)) {
    pair[0] = pair[1] = Infinity;
    return;
  }
  const [a, b, c, d] = [h![k]!, h![k + 1]!, h![k + w]!, h![k + w + 1]!];
  pair[0] = Math.min(a, b, c, d);
  pair[1] = Math.max(a, b, c, d);
}

/** 칸 i0 … i1, j0 … j1(끝도 든다)의 높낮이를 pair에. 덩어리로 넉넉히 본다 */
function rangeOf(s: Sheet, i0: number, i1: number, j0: number, j1: number): void {
  let level = 0;
  while ((i1 >> level) - (i0 >> level) > 2 || (j1 >> level) - (j0 >> level) > 2) level++;
  let [lo, hi] = [Infinity, -Infinity];
  const nx = Math.ceil(s.cx / 2 ** level);
  for (let j = j0 >> level; j <= j1 >> level; j++)
    for (let i = i0 >> level; i <= i1 >> level; i++) {
      if (level) [pair[0], pair[1]] = [s.lo[level - 1]![j * nx + i]!, s.hi[level - 1]![j * nx + i]!];
      else cellRange(s, i, j);
      if (pair[0]! < lo) lo = pair[0]!;
      if (pair[1]! > hi) hi = pair[1]!;
    }
  pair[0] = lo;
  pair[1] = hi;
}

export function* wholeMesh(input: WholeInput): Generator<number, WholeResult> {
  const { box, moves, ids, faces, rapidTol = 0.01 } = input;
  const mid = box.min.map((v, k) => (v + box.max[k]!) / 2) as [number, number, number];
  const half = box.max.map((v, k) => v - mid[k]!);
  const reach = Math.max(half[0]!, half[1]!, half[2]!);
  const planes: Plane[] = [0, 1, 2].flatMap((k) => [1, -1].map((s): Plane => ({ n: [0, 1, 2].map((e) => (e === k ? s : 0)) as Plane['n'], d: half[k]! })));
  const tools = new Map<number, PreparedTool>(input.tools.map((t) => [t.number, prepareTool(t.tool)]));
  const fallback = prepareTool(input.defaultTool);
  /** 깎기가 전체의 이만큼, 그물이 나머지 */
  const CUT = input.quiet ? 1 : 0.7;
  let cell = 0;
  let nodes = 0;
  let eps = 0;
  const walls: Sheet[] = [];

  // 면마다 제 격자에서 깎되, 프로그램의 차례로 함께 나아간다: 급속 · 자루 · 홀더가 닿는지 볼 때 다른 면이 그때까지 깎은 것을 안다(611차)
  const toolOf = (n: number): PreparedTool => tools.get(n) ?? fallback;
  const cuts = ids.map((id) => faceCut(input, id, toolOf, () => ({ rapidTol, checkpointWork: Infinity })));
  const at = new Map(cuts.map((c, k) => [c.id, k]));
  const book = new LoadBook(cuts.reduce((n, c) => Math.max(n, c.size), 0), input.load?.spindle && input.moves.count);
  for (const c of cuts) {
    const flesh = new CutFlesh(c.R, box, rapidTol, () => cuts.filter((o) => o !== c), null);
    c.engine.flesh = flesh;
    if (input.load) c.engine.load = new CutLoad(c.engine.moves, c.grid, toolOf, input.load, flesh, book, c.high, c.id);
  }
  for (let k = 0; k < faces.move.length; k++) {
    const c = cuts[at.get(faces.face[k]!) ?? -1];
    if (!c) continue;
    const target = { move: Math.min(moves.count, faces.move[k + 1] ?? moves.count), frac: 0 };
    while (!c.engine.advance(target, 40)) yield (CUT * c.engine.done) / moves.count;
    c.engine.load?.rest();
    yield (CUT * target.move) / moves.count;
  }
  const load = cuts[0]?.engine.load?.result();
  for (const [rank, c] of cuts.entries()) {
    cell = Math.max(cell, c.size);
    nodes += c.spec.nx * c.spec.ny;
    const own = Math.max(1e-9 * c.size, 1e-12 * Math.max(-c.low, c.high, reach));
    eps = Math.max(eps, own);
    if (!input.quiet) walls.push(sheetOf(rank, c.R, c.spec, c.grid.h, Math.fround(c.high + c.size), c.low, c.high, mid, planes, own));
  }
  const events = cuts.flatMap((c) => c.engine.events).sort((a, b) => a.move - b.move);
  // 화면의 좌표로: 면의 축은 서로 수직이고 길이가 1이라 거꾸로는 행과 열을 바꾼 것이다
  const hits = cuts.flatMap(({ engine, R }) => engine.hits.map((o) => ({ ...o, at: [0, 1, 2].map((k) => R[k]! * (o.x - R[9]!) + R[3 + k]! * (o.y - R[10]!) + R[6 + k]! * (o.z - R[11]!)) }))).sort((a, b) => a.move - b.move);
  // 그물을 짓기 앞에 격자를 놓는다
  cuts.length = 0;

  const parts: (WholePart & SeamPart)[] = [];
  const q = 2 ** (Math.ceil(Math.log2(reach)) - 22);
  /** 상자의 겉면 여섯 */
  const skin = planes.map(({ n, d }): Sheet => {
    const k = n.map(Math.abs).indexOf(1);
    const [a, b] = n[k]! > 0 ? [(k + 1) % 3, (k + 2) % 3] : [(k + 2) % 3, (k + 1) % 3];
    const [cx, cy] = [Math.max(1, Math.round((2 * half[a]!) / input.cell)), Math.max(1, Math.round((2 * half[b]!) / input.cell))];
    const from = new Float64Array(12);
    from[a * 3] = (2 * half[a]!) / cx;
    from[b * 3 + 1] = (2 * half[b]!) / cy;
    from[k * 3 + 2] = n[k]!;
    from[9 + a] = -half[a]!;
    from[9 + b] = -half[b]!;
    return { rank: -1, cx, cy, du: from[a * 3]!, dv: from[b * 3 + 1]!, from, to: from, axis: n, flat: d, low: d, high: d, h: null, live: new Uint8Array(0), lo: [], hi: [] };
  });
  let done = 0;
  const all = skin.reduce((n, s) => n + s.cx * s.cy, 0) + nodes;
  const skinMesh = new Mesher(q);
  for (const s of input.quiet ? [] : [...skin, ...walls]) {
    const out = s.h ? new Mesher(q) : skinMesh;
    for (const n of march(s, walls, s.h ? planes : [], eps, out)) yield CUT + (1 - CUT) * Math.min(1, (done + n) / all);
    done += s.cx * s.cy;
    if (s.h) parts.push(out.take(s.rank));
  }
  if (!input.quiet) parts.unshift(skinMesh.take(-1));
  if (parts.length) stitch(parts, 2 * cell, 3 * q);
  return {
    origin: mid,
    parts: parts.map(({ rim: _, ...p }) => p),
    cell,
    nodes,
    events: { move: Int32Array.from(events, (e) => e.move), depth: Float64Array.from(events, (e) => e.depth) },
    hits: { move: Int32Array.from(hits, (o) => o.move), part: Uint8Array.from(hits, (o) => o.part), depth: Float64Array.from(hits, (o) => o.depth), at: Float64Array.from(hits.flatMap((o) => o.at)) },
    ...(load ? { load } : {}),
  };
}

/** 깎은 높이 지도 → 겹칠 면. raw = 깎은 높이(깎지 않은 마디는 top) */
function sheetOf(rank: number, R: ArrayLike<number>, spec: { x0: number; y0: number; nx: number; ny: number; dx: number; dy: number }, raw: Float32Array, top: number, low: number, high: number, mid: readonly [number, number, number], planes: readonly Plane[], eps: number): Sheet {
  const { x0, y0, nx, ny, dx, dy } = spec;
  // 화면(원점에서) → 칸으로 센 자리와 높이
  const t = [0, 1, 2].map((k) => mul(R, k, ...mid) + R[9 + k]!);
  const to = new Float64Array(12);
  const from = new Float64Array(12);
  const scale = [dx, dy, 1];
  const zero = [x0, y0, 0];
  for (let k = 0; k < 3; k++) {
    for (let e = 0; e < 3; e++) {
      to[k * 3 + e] = R[k * 3 + e]! / scale[k]!;
      // 돌리기의 거꾸로는 행과 열을 바꾼 것이다
      from[e * 3 + k] = R[k * 3 + e]! * scale[k]!;
    }
    to[9 + k] = (t[k]! - zero[k]!) / scale[k]!;
  }
  for (let e = 0; e < 3; e++) from[9 + e] = -(R[e]! * (t[0]! - x0) + R[3 + e]! * (t[1]! - y0) + R[6 + e]! * t[2]!);
  const axis: Sheet['axis'] = [R[6]!, R[7]!, R[8]!];
  // 깎기의 높이는 32비트라 글에 적힌 깊이에서 반올림만큼 어긋났다. 그 반올림보다 굵은 소수 자리로 다듬으면 적힌 값으로 돌아와, 꼭 맞닿은 두 바닥이 어긋나지 않는다
  const digits = 10 ** -Math.ceil(Math.log10(2 ** -23 * Math.max(Math.abs(low), Math.abs(high), 1e-30)));
  const h = new Float64Array(raw.length);
  const live = new Uint8Array(raw.length);
  const s: Sheet = { rank, cx: nx - 1, cy: ny - 1, du: dx, dv: dy, from, to, axis, flat: 0, low, high, h, live, lo: [], hi: [] };
  // 겉면마다 그 자리의 높이 a + b U + c V(위로 보는 것 · 아래로 보는 것)와, 옆면(높이와 상관없이 a + b U + c V ≥ 0)
  const [ups, downs, sides]: number[][][] = [[], [], []];
  for (const { n, d } of planes) {
    const g = [0, 1, 2].map((k) => n[0] * from[k]! + n[1] * from[3 + k]! + n[2] * from[6 + k]!);
    const rest = d - (n[0] * from[9]! + n[1] * from[10]! + n[2] * from[11]!);
    if (Math.abs(g[2]!) < 1e-9) sides!.push([rest, -g[0]!, -g[1]!]);
    else (g[2]! > 0 ? ups : downs)!.push([rest / g[2]!, -g[0]! / g[2]!, -g[1]! / g[2]!]);
  }
  const at = (p: readonly number[], i: number, j: number): number => p[0]! + p[1]! * i + p[2]! * j;
  const upper = (i: number, j: number): number => {
    let k = 0;
    for (let e = 1; e < ups!.length; e++) if (at(ups![e]!, i, j) < at(ups![k]!, i, j)) k = e;
    return k;
  };
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k++) {
      const own = at(ups![upper(i, j)]!, i, j);
      let skin = own;
      if (ups!.length > 1) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) skin = Math.max(skin, at(ups![upper(i + a, j + b)]!, i, j));
      const inside = downs!.every((p) => at(p, i, j) <= own + eps) && sides!.every((p) => at(p, i, j) >= -eps);
      const z = Math.round(raw[k]! * digits) / digits;
      if (raw[k]! < top && (!inside || z < skin + 2 * eps)) {
        live[k] = 1;
        h[k] = z;
      } else h[k] = raw[k]! < top ? Math.min(z, skin + Math.max(dx, dy)) : skin + 4 * eps;
    }
  pyramid(s);
  return s;
}

/** 칸 줄에서 이만큼(칸) 안의 점은 줄 위의 것이다 */
const NEAR = 1e-9;
const snap = (v: number): number => (Math.abs(v) < NEAR ? 0 : v);

/** 다각형(화면, 원점에서)에서 면 w보다 tie만큼 아래에 든 조각들. 걸친 것만 칸 줄에서 반씩 나눠 가므로 긴 벽의 삼각형도 만나는 데서만 잘게 나뉜다 */
function below(poly: Vert[], w: Sheet, tie: number): Vert[][] {
  const [U, V, W] = [0, 1, 2].map((k) => (v: Vert): number => mul(w.to, k, v[0]!, v[1]!, v[2]!) + w.to[9 + k]!) as [(v: Vert) => number, (v: Vert) => number, (v: Vert) => number];
  const out: Vert[][] = [];
  const todo = [poly];
  while (todo.length) {
    const q = todo.pop()!;
    const [lo, hi] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    for (const p of q)
      for (const [k, f] of [U, V, W].entries()) {
        const x = f(p);
        if (x < lo[k]!) lo[k] = x;
        if (x > hi[k]!) hi[k] = x;
      }
    // 칸 줄에 닿기만 한 쪽의 칸은 보지 않는다(줄 위의 높이는 두 칸이 같다)
    const at = (x: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor(x)));
    const [i0, j0] = [at(lo[0]! + NEAR, w.cx), at(lo[1]! + NEAR, w.cy)];
    const [i1, j1] = [Math.max(i0, at(hi[0]! - NEAR, w.cx)), Math.max(j0, at(hi[1]! - NEAR, w.cy))];
    rangeOf(w, i0, i1, j0, j1);
    if (pair[0]! - hi[2]! >= tie) out.push(q);
    else if (pair[1]! - lo[2]! < tie) continue;
    else if (i0 === i1 && j0 === j1) for (const piece of under(q, U, V, (p) => W(p) + tie, { nx: w.cx + 1, ny: w.cy + 1 }, w.h!, NEAR)) out.push(piece);
    else {
      const [f, k] = i1 - i0 >= j1 - j0 ? [U, (i0 + i1 + 1) >> 1] : [V, (j0 + j1 + 1) >> 1];
      for (const half of split(q, (p) => snap(f(p) - k))) if (half.length > 2) todo.push(half);
    }
  }
  return out;
}

/** 면 s의 겉면 가운데 상자(planes)와 다른 면(walls)이 비우지 않은 곳을 out에. 지난 칸 수를 이따금 돌려준다 */
function* march(s: Sheet, walls: readonly Sheet[], planes: readonly Plane[], eps: number, out: Mesher): Generator<number> {
  const { from, cx, cy } = s;
  /** 면 s의 좌표(U · V · W)로 적은 상자의 겉면: 안쪽이면 g0 + g · (U, V, W) ≥ eps */
  const bounds = planes.map(({ n, d }) => {
    const g = [0, 1, 2].map((k) => -(n[0] * from[k]! + n[1] * from[3 + k]! + n[2] * from[6 + k]!));
    return { n, d, g, g0: d - (n[0] * from[9]! + n[1] * from[10]! + n[2] * from[11]!) };
  });
  /** 면 s의 좌표 → 다른 면의 좌표. tie = 그 면보다 이만큼 아래여야 남는다 */
  const others = walls
    .filter((w) => w !== s)
    .map((w) => {
      const m = new Float64Array(12);
      for (let k = 0; k < 3; k++) {
        for (let e = 0; e < 3; e++) m[k * 3 + e] = w.to[k * 3]! * from[e]! + w.to[k * 3 + 1]! * from[3 + e]! + w.to[k * 3 + 2]! * from[6 + e]!;
        m[9 + k] = mul(w.to, k, from[9]!, from[10]!, from[11]!) + w.to[9 + k]!;
      }
      const same = s.axis[0] * w.axis[0] + s.axis[1] * w.axis[1] + s.axis[2] * w.axis[2] > 0.999;
      return { w, m, tie: same && s.rank < w.rank ? -eps : eps };
    });
  type Bound = (typeof bounds)[number];
  type Other = (typeof others)[number];
  const range = (a: number, x0: number, x1: number): [number, number] => (a > 0 ? [a * x0, a * x1] : a < 0 ? [a * x1, a * x0] : [0, 0]);
  const put = (i: number, j: number, z: number): number => out.vertex(from[0]! * i + from[1]! * j + from[2]! * z + from[9]!, from[3]! * i + from[4]! * j + from[5]! * z + from[10]!, from[6]! * i + from[7]! * j + from[8]! * z + from[11]!);
  const zAt = (i: number, j: number): number => (s.h ? s.h[j * (cx + 1) + i]! : s.flat);
  /**
   * 칸 (i, j)의 가파른 삼각형(높이 z 셋)이면 다음 꼭짓점들의 법선을 정하고 참. 둥근 벽은 칸마다 가로 · 세로 · 빗변을 오가는 계단이라 면 법선으로 칠하면 얼룩이 진다 —
   * 벽이 보는 쪽은 둘레 여섯 마디씩의 높이가 기운 쪽으로, 가파르기는 그 삼각형의 것으로 한다
   */
  const steep = (i: number, j: number, z: readonly number[]): boolean => {
    out.n.fill(0);
    const slope = (Math.max(z[0]!, z[1]!, z[2]!) - Math.min(z[0]!, z[1]!, z[2]!)) / Math.max(s.du, s.dv);
    if (!s.h || slope < WALL_SLOPE) return false;
    let [gx, gy] = [0, 0];
    for (let b = -2; b <= 3; b++)
      for (let a = -2; a <= 3; a++) {
        // 상자 밖의 아득한 높이가 한쪽으로 끌지 않게 상자의 높이 안에서
        const h = Math.max(s.low, Math.min(s.high, zAt(Math.max(0, Math.min(cx, i + a)), Math.max(0, Math.min(cy, j + b)))));
        gx += a > 0 ? h : -h;
        gy += b > 0 ? h : -h;
      }
    const g = Math.hypot(gx / s.du, gy / s.dv);
    if (!(g > 0)) return false;
    const up = 1 / Math.hypot(1, slope);
    const [x, y] = [gx, gy].map((v, k) => (-v / (k ? s.dv : s.du) / g) * slope * up) as [number, number];
    for (let e = 0; e < 3; e++) out.n[e] = Math.round(((from[e * 3]! / s.du) * x + (from[e * 3 + 1]! / s.dv) * y + from[e * 3 + 2]! * up) * 32767);
    return true;
  };
  let level = 0;
  while (1 << level < Math.max(cx, cy)) level++;
  const todo: { i: number; j: number; level: number; b: readonly Bound[]; o: readonly Other[] }[] = [{ i: 0, j: 0, level, b: bounds, o: others }];
  let seen = 0;
  let clock = performance.now();
  while (todo.length) {
    const { i, j, level, b, o } = todo.pop()!;
    const [i1, j1] = [Math.min(cx, i + (1 << level)), Math.min(cy, j + (1 << level))];
    if (performance.now() - clock > 40) {
      yield seen;
      clock = performance.now();
    }
    let [lo, hi] = [s.flat, s.flat];
    if (s.h) {
      if (level) [lo, hi] = [s.lo[level - 1]![(j >> level) * Math.ceil(cx / 2 ** level) + (i >> level)]!, s.hi[level - 1]![(j >> level) * Math.ceil(cx / 2 ** level) + (i >> level)]!];
      else {
        cellRange(s, i, j);
        [lo, hi] = [pair[0]!, pair[1]!];
      }
    }
    // 깎이지 않았거나 상자의 위
    if (lo > s.high) {
      seen += (i1 - i) * (j1 - j);
      continue;
    }
    let gone = false;
    const bs: Bound[] = [];
    for (const p of b) {
      const [u, v, w] = [range(p.g[0]!, i, i1), range(p.g[1]!, j, j1), range(p.g[2]!, lo, hi)];
      if (p.g0 + u[1] + v[1] + w[1] < eps) gone = true;
      else if (p.g0 + u[0] + v[0] + w[0] < eps) bs.push(p);
      if (gone) break;
    }
    const os: Other[] = [];
    // 상자 안에 든 데만 남으므로 상자의 높이까지만 본다
    const [z0, z1] = [Math.max(lo, s.low), Math.min(hi, s.high)];
    if (!gone)
      for (const p of o) {
        const [a0, a1, b0, b1, c0, c1] = [0, 1, 2].flatMap((k) => {
          const [u, v, w] = [range(p.m[k * 3]!, i, i1), range(p.m[k * 3 + 1]!, j, j1), range(p.m[k * 3 + 2]!, z0, z1)];
          return [p.m[9 + k]! + u[0] + v[0] + w[0], p.m[9 + k]! + u[1] + v[1] + w[1]];
        }) as [number, number, number, number, number, number];
        const at = (x: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor(x)));
        rangeOf(p.w, at(a0 - 1e-6, p.w.cx), at(a1 + 1e-6, p.w.cx), at(b0 - 1e-6, p.w.cy), at(b1 + 1e-6, p.w.cy));
        if (pair[1]! - c0 < p.tie) gone = true;
        else if (!(pair[0]! - c1 >= p.tie)) os.push(p);
        if (gone) break;
      }
    if (gone) {
      seen += (i1 - i) * (j1 - j);
      continue;
    }
    if (!bs.length && !os.length && (lo === hi || level < 6)) {
      seen += (i1 - i) * (j1 - j);
      if (lo === hi && level) {
        // 평평한 덩어리: 가장자리의 마디마다 부채꼴(이웃한 덩어리와 마디가 같다)
        const ring: number[] = [];
        for (let a = i; a < i1; a++) ring.push(put(a, j, lo));
        for (let a = j; a < j1; a++) ring.push(put(i1, a, lo));
        for (let a = i1; a > i; a--) ring.push(put(a, j1, lo));
        for (let a = j1; a > j; a--) ring.push(put(i, a, lo));
        const c = put((i + i1) / 2, (j + j1) / 2, lo);
        ring.forEach((v, k) => out.tri(c, v, ring[(k + 1) % ring.length]!, 2));
      } else {
        const w = i1 - i + 1;
        const first = put(i, j, zAt(i, j));
        for (let y = j; y <= j1; y++) for (let x = i; x <= i1; x++) if (x > i || y > j) put(x, y, zAt(x, y));
        for (let y = 0; y < j1 - j; y++)
          for (let x = 0; x < i1 - i; x++) {
            const k = first + y * w + x;
            for (const [q, rim] of [
              [[0, 0, 1, 0, 1, 1], (y ? 0 : 1) + (x === i1 - i - 1 ? 2 : 0)],
              [[0, 0, 1, 1, 0, 1], (y === j1 - j - 1 ? 2 : 0) + (x ? 0 : 4)],
            ] as const) {
              const [a, b, c] = [0, 2, 4].map((e) => k + q[e]! + q[e + 1]! * w) as [number, number, number];
              // 법선이 있는 삼각형은 제 꼭짓점 셋을 갖는다
              if (steep(i + x, j + y, [0, 2, 4].map((e) => zAt(i + x + q[e]!, j + y + q[e + 1]!)))) {
                const own = [0, 2, 4].map((e) => put(i + x + q[e]!, j + y + q[e + 1]!, zAt(i + x + q[e]!, j + y + q[e + 1]!)));
                out.tri(own[0]!, own[1]!, own[2]!, rim);
              } else out.tri(a, b, c, rim);
            }
          }
      }
      continue;
    }
    if (level) {
      const half = 1 << (level - 1);
      for (const y of [j, j + half]) for (const x of [i, i + half]) if (x < cx && y < cy) todo.push({ i: x, j: y, level: level - 1, b: bs, o: os });
      continue;
    }
    seen++;
    for (const t of [
      [0, 0, 1, 0, 1, 1],
      [0, 0, 1, 1, 0, 1],
    ]) {
      if (s.h && ![0, 2, 4].some((k) => s.live[(j + t[k + 1]!) * (cx + 1) + i + t[k]!])) continue;
      let list: Vert[][] = [
        [0, 2, 4].map((k) => {
          const [x, y] = [i + t[k]!, j + t[k + 1]!];
          const z = zAt(x, y);
          return [0, 1, 2].map((e) => mul(from, e, x, y, z) + from[9 + e]!);
        }),
      ];
      for (const { n, d } of bs) list = list.map((q) => split(q, (v) => d - n[0] * v[0]! - n[1] * v[1]! - n[2] * v[2]! - eps)[0]).filter((q) => q.length > 2);
      for (const { w, tie } of os) list = list.flatMap((q) => below(q, w, tie));
      if (list.length) steep(i, j, [0, 2, 4].map((k) => zAt(i + t[k]!, j + t[k + 1]!)));
      for (const q of list) {
        const v = q.map((p) => out.vertex(p[0]!, p[1]!, p[2]!));
        for (let k = 2; k < v.length; k++) out.tri(v[0]!, v[k - 1]!, v[k]!, 7);
      }
      out.n.fill(0);
    }
  }
}
