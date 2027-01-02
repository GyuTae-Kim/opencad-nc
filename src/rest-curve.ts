/**
 * 641차: 남은 살 깎기(rest.ts)의 평면 도형 — 윤곽의 요소(곧은 것 · 원호)와, 모든 윤곽에서 같은 거리만큼 떨어진 길(순수 셈).
 *
 * 떨어진 길 = 요소마다 옮긴 것과 볼록한 귀를 도는 원호를 서로 만나는 데서 자르고, 어느 윤곽에서도 d보다 가까운 토막을 버린 뒤 이은 것. 그래서 이웃한 윤곽이나 맞은편 벽도 파고들지 않는다.
 * (컨트롤러의 반경 보정은 앞뒤 블록만 보므로 comp.ts로는 이렇게 되지 않는다.)
 *
 * 일의 양: 요소 수 × 곁(2d 안)의 요소 수.
 */

const TAU = Math.PI * 2;
/** 방향이 있는 토막. 곧으면 r = 0 */
export interface Edge {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx: number;
  cy: number;
  r: number;
  /** 처음의 각과 도는 각(반시계 +) */
  a0: number;
  sweep: number;
}
export type P2 = readonly [number, number];
export const lineEdge = (ax: number, ay: number, bx: number, by: number): Edge => ({ ax, ay, bx, by, cx: 0, cy: 0, r: 0, a0: 0, sweep: 0 });
export function arcEdge(cx: number, cy: number, r: number, a0: number, sweep: number): Edge {
  return { ax: cx + r * Math.cos(a0), ay: cy + r * Math.sin(a0), bx: cx + r * Math.cos(a0 + sweep), by: cy + r * Math.sin(a0 + sweep), cx, cy, r, a0, sweep };
}
export const lengthOf = (e: Edge): number => (e.r ? e.r * Math.abs(e.sweep) : Math.hypot(e.bx - e.ax, e.by - e.ay));
/** 처음에서 s(0 ~ 1)만큼 간 점 */
export function pointAt(e: Edge, s: number): P2 {
  if (!e.r) return [e.ax + (e.bx - e.ax) * s, e.ay + (e.by - e.ay) * s];
  if (s === 0) return [e.ax, e.ay];
  if (s === 1) return [e.bx, e.by];
  const a = e.a0 + e.sweep * s;
  return [e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)];
}
/** 가는 쪽(길이 1) */
export function headingAt(e: Edge, s: number): P2 {
  if (!e.r) {
    const l = Math.hypot(e.bx - e.ax, e.by - e.ay) || 1;
    return [(e.bx - e.ax) / l, (e.by - e.ay) / l];
  }
  const a = e.a0 + e.sweep * s;
  return e.sweep > 0 ? [-Math.sin(a), Math.cos(a)] : [Math.sin(a), -Math.cos(a)];
}
/** 토막을 담는 원 [x, y, 반지름]. 반 바퀴 안의 원호는 현을 지름으로 하는 원에 든다: 648차에 반지름이 수백 m인 원호(도면의 거의 곧은 곡선)의 온 원을 칸마다 훑다가 끝나지 않았다 */
export function ballOf(e: Edge): readonly [number, number, number] {
  if (e.r && Math.abs(e.sweep) > Math.PI) return [e.cx, e.cy, e.r];
  return [(e.ax + e.bx) / 2, (e.ay + e.by) / 2, Math.hypot(e.bx - e.ax, e.by - e.ay) / 2];
}
export function part(e: Edge, s0: number, s1: number): Edge {
  if (s0 <= 0 && s1 >= 1) return e;
  if (e.r) return arcEdge(e.cx, e.cy, e.r, e.a0 + e.sweep * s0, e.sweep * (s1 - s0));
  const [[ax, ay], [bx, by]] = [pointAt(e, s0), pointAt(e, s1)];
  return lineEdge(ax, ay, bx, by);
}
/** 가는 쪽의 왼쪽으로 d만큼 옮긴 것. 안쪽으로 사라지는 원호면 null */
export function shifted(e: Edge, d: number): Edge | null {
  if (!e.r) {
    const [x, y] = headingAt(e, 0);
    return lineEdge(e.ax - y * d, e.ay + x * d, e.bx - y * d, e.by + x * d);
  }
  const r = e.r - Math.sign(e.sweep) * d;
  return r > 1e-9 ? arcEdge(e.cx, e.cy, r, e.a0, e.sweep) : null;
}
/** 원호에서 그 각까지 간 몫(밖이면 가까운 끝에서 얼마나 벗어났는지에 따라 음수나 1보다 큰 값) */
function turnTo(e: Edge, a: number): number {
  let d = e.sweep > 0 ? a - e.a0 : e.a0 - a;
  d = ((d % TAU) + TAU) % TAU;
  const all = Math.abs(e.sweep);
  if (d > all && TAU - d < d - all) d -= TAU;
  return d / all;
}
export function distanceTo(e: Edge, x: number, y: number): number {
  if (!e.r) {
    const [dx, dy] = [e.bx - e.ax, e.by - e.ay];
    const l2 = dx * dx + dy * dy;
    const s = l2 > 0 ? Math.min(1, Math.max(0, ((x - e.ax) * dx + (y - e.ay) * dy) / l2)) : 0;
    return Math.hypot(x - e.ax - dx * s, y - e.ay - dy * s);
  }
  const s = turnTo(e, Math.atan2(y - e.cy, x - e.cx));
  if (s >= 0 && s <= 1) return Math.abs(Math.hypot(x - e.cx, y - e.cy) - e.r);
  return Math.min(Math.hypot(x - e.ax, y - e.ay), Math.hypot(x - e.bx, y - e.by));
}
/** 두 토막이 만나는 데(각각의 몫) */
export function meets(p: Edge, q: Edge): [number, number][] {
  const out: [number, number][] = [];
  const near = 1e-9;
  const take = (s: number, t: number): void => {
    if (s >= -near && s <= 1 + near && t >= -near && t <= 1 + near) out.push([Math.min(1, Math.max(0, s)), Math.min(1, Math.max(0, t))]);
  };
  if (!p.r && !q.r) {
    const [dx, dy, ex, ey] = [p.bx - p.ax, p.by - p.ay, q.bx - q.ax, q.by - q.ay];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12 * Math.hypot(dx, dy) * Math.hypot(ex, ey)) return out;
    const [wx, wy] = [q.ax - p.ax, q.ay - p.ay];
    take((wx * ey - wy * ex) / den, (wx * dy - wy * dx) / den);
    return out;
  }
  if (p.r && q.r) {
    const [dx, dy] = [q.cx - p.cx, q.cy - p.cy];
    const d = Math.hypot(dx, dy);
    if (d < 1e-9 || d > p.r + q.r + 1e-9 || d < Math.abs(p.r - q.r) - 1e-9) return out;
    const a = (p.r * p.r - q.r * q.r + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, p.r * p.r - a * a));
    for (const k of h > 1e-9 ? [1, -1] : [0]) {
      const [x, y] = [p.cx + (a * dx - k * h * dy) / d, p.cy + (a * dy + k * h * dx) / d];
      take(turnTo(p, Math.atan2(y - p.cy, x - p.cx)), turnTo(q, Math.atan2(y - q.cy, x - q.cx)));
    }
    return out;
  }
  if (p.r) return meets(q, p).map(([s, t]) => [t, s]);
  const [dx, dy] = [p.bx - p.ax, p.by - p.ay];
  const [fx, fy] = [p.ax - q.cx, p.ay - q.cy];
  const l2 = dx * dx + dy * dy;
  const b = (fx * dx + fy * dy) / l2;
  const disc = b * b - (fx * fx + fy * fy - q.r * q.r) / l2;
  if (disc < -1e-12) return out;
  const w = Math.sqrt(Math.max(0, disc));
  for (const s of w > 1e-9 ? [-b - w, -b + w] : [-b]) take(s, turnTo(q, Math.atan2(p.ay + dy * s - q.cy, p.ax + dx * s - q.cx)));
  return out;
}
/** 두 토막 사이의 가장 가까운 거리. 가장 가까운 두 점은 끝이거나, 두 토막에 함께 수직인 줄 위에 있다 */
export function apart(e: Edge, f: Edge): number {
  if (meets(e, f).length) return 0;
  let d = Math.min(distanceTo(f, e.ax, e.ay), distanceTo(f, e.bx, e.by), distanceTo(e, f.ax, f.ay), distanceTo(e, f.bx, f.by));
  for (const [p, q] of [[e, f], [f, e]] as const) {
    if (!p.r) continue;
    // 원호의 가운데에서 저쪽 원의 가운데나, 저쪽 직선에 내린 발로
    let [ux, uy] = [q.cx - p.cx, q.cy - p.cy];
    if (!q.r) {
      const [dx, dy] = headingAt(q, 0);
      const s = (p.cx - q.ax) * dx + (p.cy - q.ay) * dy;
      [ux, uy] = [q.ax + dx * s - p.cx, q.ay + dy * s - p.cy];
      if (Math.hypot(ux, uy) < 1e-9) [ux, uy] = [-dy, dx];
    }
    const l = Math.hypot(ux, uy);
    if (l < 1e-12) continue;
    for (const s of [1, -1]) {
      const [x, y] = [p.cx + (s * p.r * ux) / l, p.cy + (s * p.r * uy) / l];
      if (distanceTo(p, x, y) < 1e-9 * (1 + p.r)) d = Math.min(d, distanceTo(q, x, y));
    }
  }
  return d;
}
/** 토막을 칸으로 나눠 담아 곁의 것만 본다 */
export class Shelf<T> {
  private readonly cells = new Map<number, { e: Edge; v: T; stamp: number }[]>();
  private ask = 0;
  constructor(private readonly size: number) {}
  private each(x0: number, y0: number, x1: number, y1: number, use: (key: number) => boolean): boolean {
    const at = (v: number): number => Math.floor(v / this.size);
    for (let j = at(y0); j <= at(y1); j++) for (let i = at(x0); i <= at(x1); i++) if (use((i + 2 ** 20) * 2 ** 21 + j + 2 ** 20)) return true;
    return false;
  }
  add(e: Edge, v: T): void {
    const row = { e, v, stamp: 0 };
    const [bx, by, br] = ballOf(e);
    const [x0, x1, y0, y1] = e.r ? [bx - br, bx + br, by - br, by + br] : [Math.min(e.ax, e.bx), Math.max(e.ax, e.bx), Math.min(e.ay, e.by), Math.max(e.ay, e.by)];
    this.each(x0, y0, x1, y1, (key) => {
      const [i, j] = [Math.floor(key / 2 ** 21) - 2 ** 20, (key % 2 ** 21) - 2 ** 20];
      // 지나지 않는 칸은 뺀다
      if (distanceTo(e, (i + 0.5) * this.size, (j + 0.5) * this.size) > 0.7072 * this.size) return false;
      const l = this.cells.get(key);
      if (l) l.push(row);
      else this.cells.set(key, [row]);
      return false;
    });
  }
  /** (x, y)에서 far 안에 있을 만한 것마다 한 번씩. use가 참이면 그친다 */
  near(x: number, y: number, far: number, use: (e: Edge, v: T) => boolean): boolean {
    this.ask++;
    return this.each(x - far, y - far, x + far, y + far, (key) => {
      for (const row of this.cells.get(key) ?? []) {
        if (row.stamp === this.ask) continue;
        row.stamp = this.ask;
        if (use(row.e, row.v)) return true;
      }
      return false;
    });
  }
}

/** 윤곽의 요소 하나. side = 공구가 있는 쪽(1 왼쪽, −1 오른쪽) */
export interface Rim {
  e: Edge;
  side: 1 | -1;
}
/** 이어진 길. of = 토막마다 어느 요소에서 왔나(귀를 도는 원호면 앞의 것) */
export interface Chain<T extends Rim> {
  edges: Edge[];
  of: T[];
  closed: boolean;
}
const JOIN = 1e-4;
const angleOf = (x: number, y: number): number => Math.atan2(y, x);
/**
 * 모든 윤곽에서 d만큼 떨어진 길들. 방향은 윤곽을 따라간 쪽.
 * whole(648차) = 윤곽이 모두 닫혀 있어 길도 모두 닫힌다: 이어지지 않는 토막은 길이 아니다. 거의 접한 두 요소(꺾임 0.1도)는 만나는 데를 지난 꼬리도 윤곽에서 d의 백만분의 일 안이라 가까운지로는 가려지지 않는다
 * caps(649차) = 열린 선의 두 끝을 도는 반원. 선을 갔다가 되돌아오는 고리로 넣을 때 쓰고, 제자리에서 돌아서는 데에는 따로 귀를 두르지 않는다
 */
export function* ringsAt<T extends Rim>(rims: readonly T[], d: number, whole = false, caps: readonly { e: Edge; of: T }[] = []): Generator<void, Chain<T>[]> {
  const size = Math.max(d, 1e-3) * 2;
  // 점으로 적은 곡선처럼 짧은 토막이 많으면 끝점과 옮긴 토막은 잘게 나눠 담는다: d만 한 칸에는 수천 개가 들어 물을 때마다 모두 보게 된다
  const small = whole ? Math.min(size, Math.max(size / 64, 1e-2, (2 * rims.reduce((q, w) => q + lengthOf(w.e), 0)) / Math.max(1, rims.length))) : size;
  const [raw, from]: [Edge[], T[]] = [[], []];
  const starts = new Shelf<number>(small);
  rims.forEach((w, k) => starts.add(lineEdge(w.e.ax, w.e.ay, w.e.ax, w.e.ay), k));
  for (const w of rims) {
    const s = shifted(w.e, w.side * d);
    if (s) {
      raw.push(s);
      from.push(w);
    }
    // 볼록한 귀: 두 법선 사이를 돈다
    starts.near(w.e.bx, w.e.by, JOIN, (e, k) => {
      const v = rims[k]!;
      if (v.side !== w.side || Math.hypot(e.ax - w.e.bx, e.ay - w.e.by) > JOIN) return false;
      const [[px, py], [qx, qy]] = [headingAt(w.e, 1), headingAt(v.e, 0)];
      const turn = Math.atan2(px * qy - py * qx, px * qx + py * qy);
      if (turn * w.side < -1e-9 && !(caps.length && Math.abs(turn) > Math.PI - 1e-6)) {
        raw.push(arcEdge(w.e.bx, w.e.by, d, angleOf(-py * w.side, px * w.side), turn));
        from.push(w);
      }
      return false;
    });
  }
  for (const c of caps) {
    raw.push(c.e);
    from.push(c.of);
  }
  yield;
  const shelf = new Shelf<number>(small);
  raw.forEach((e, k) => shelf.add(e, k));
  const walls = new Shelf<null>(whole ? Math.max(small, size / 4) : size);
  for (const w of rims) walls.add(w.e, null);
  const [pieces, of]: [Edge[], T[]] = [[], []];
  for (const [k, e] of raw.entries()) {
    const cuts = [0, 1];
    const len = lengthOf(e);
    if (!(len > 1e-9)) continue;
    // 길이만큼의 상자를 훑는다
    shelf.near(...ballOf(e), (q, j) => {
      if (j !== k) for (const [s] of meets(e, q)) cuts.push(s);
      return false;
    });
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [s0, s1] = [cuts[i]!, cuts[i + 1]!];
      if ((s1 - s0) * len < 1e-7) continue;
      const [x, y] = pointAt(e, (s0 + s1) / 2);
      if (walls.near(x, y, d, (w) => distanceTo(w, x, y) < d - 1e-6 * Math.max(1, d))) continue;
      pieces.push(part(e, s0, s1));
      of.push(from[k]!);
    }
    if (k % 256 === 255) yield;
  }
  if (whole) yield* prune(pieces, of, small);
  return chained(pieces, of, small);
}
/** 앞이나 뒤로 이어지지 않는 토막을, 이어지지 않는 것이 없을 때까지 덜어 낸다 */
function* prune<T extends Rim>(pieces: Edge[], of: T[], size: number): Generator<void, void> {
  const [heads, tails] = [new Shelf<number>(size), new Shelf<number>(size)];
  pieces.forEach((e, k) => {
    heads.add(lineEdge(e.ax, e.ay, e.ax, e.ay), k);
    tails.add(lineEdge(e.bx, e.by, e.bx, e.by), k);
  });
  yield;
  const gone = new Uint8Array(pieces.length);
  const next = (x: number, y: number, on: Shelf<number>, self: number, use: (k: number) => boolean): boolean => on.near(x, y, JOIN, (e, k) => !gone[k] && k !== self && Math.hypot(e.ax - x, e.ay - y) <= JOIN && use(k));
  const todo = pieces.map((_, k) => k);
  while (todo.length) {
    const k = todo.pop()!;
    const e = pieces[k]!;
    // 한 바퀴를 다 도는 원호 하나는 스스로 이어진다
    if (gone[k] || Math.hypot(e.ax - e.bx, e.ay - e.by) <= JOIN) continue;
    if (next(e.bx, e.by, heads, k, () => true) && next(e.ax, e.ay, tails, k, () => true)) continue;
    gone[k] = 1;
    const again = (j: number): boolean => {
      todo.push(j);
      return false;
    };
    next(e.bx, e.by, heads, k, again);
    next(e.ax, e.ay, tails, k, again);
  }
  let n = 0;
  for (const [k, e] of pieces.entries()) if (!gone[k]) [pieces[n], of[n++]] = [e, of[k]!];
  pieces.length = of.length = n;
}
function chained<T extends Rim>(pieces: Edge[], of: T[], size: number): Chain<T>[] {
  const [heads, tails] = [new Shelf<number>(size), new Shelf<number>(size)];
  pieces.forEach((e, k) => {
    heads.add(lineEdge(e.ax, e.ay, e.ax, e.ay), k);
    tails.add(lineEdge(e.bx, e.by, e.bx, e.by), k);
  });
  const used = new Uint8Array(pieces.length);
  const step = (x: number, y: number, on: Shelf<number>): number => {
    let [best, far] = [-1, JOIN];
    on.near(x, y, JOIN, (e, k) => {
      const d = Math.hypot(e.ax - x, e.ay - y);
      if (!used[k] && d <= far) [best, far] = [k, d];
      return false;
    });
    return best;
  };
  const out: Chain<T>[] = [];
  for (let k = 0; k < pieces.length; k++) {
    if (used[k]) continue;
    used[k] = 1;
    const run = [k];
    for (let n = step(pieces[k]!.bx, pieces[k]!.by, heads); n >= 0; n = step(pieces[n]!.bx, pieces[n]!.by, heads)) {
      used[n] = 1;
      run.push(n);
    }
    const front: number[] = [];
    for (let n = step(pieces[k]!.ax, pieces[k]!.ay, tails); n >= 0; n = step(pieces[n]!.ax, pieces[n]!.ay, tails)) {
      used[n] = 1;
      front.push(n);
    }
    const all = [...front.reverse(), ...run];
    const [a, b] = [pieces[all[0]!]!, pieces[all.at(-1)!]!];
    out.push({ edges: all.map((n) => pieces[n]!), of: all.map((n) => of[n]!), closed: Math.hypot(a.ax - b.bx, a.ay - b.by) <= JOIN });
  }
  return out;
}
/** 길을 벽 쪽으로 h만큼 되돌린 것: 꺾인 데(윤곽의 오목한 귀)는 반지름 h의 원호로 돈다 */
export function relaxed<T extends Rim>(c: Chain<T>, h: number): Chain<T> {
  const [edges, of]: [Edge[], T[]] = [[], []];
  c.edges.forEach((e, k) => {
    const w = c.of[k]!;
    const s = shifted(e, -w.side * h);
    if (s) {
      edges.push(s);
      of.push(w);
    }
    const n = k + 1 < c.edges.length ? k + 1 : c.closed ? 0 : -1;
    if (n < 0) return;
    const [[px, py], [qx, qy]] = [headingAt(e, 1), headingAt(c.edges[n]!, 0)];
    const turn = Math.atan2(px * qy - py * qx, px * qx + py * qy);
    if (turn * w.side > 1e-9) {
      edges.push(arcEdge(e.bx, e.by, h, angleOf(py * w.side, -px * w.side), turn));
      of.push(w);
    }
  });
  return { edges, of, closed: c.closed };
}
/** 길 위의 자리를 길이로 */
export class Road<T extends Rim> {
  readonly ends: number[] = [];
  readonly length: number;
  constructor(readonly c: Chain<T>) {
    let all = 0;
    for (const e of c.edges) this.ends.push((all += lengthOf(e)));
    this.length = all;
  }
  /** 길이 l의 토막과 그 몫. 닫힌 길은 돌아온다 */
  private find(l: number): [number, number] {
    const v = this.c.closed ? ((l % this.length) + this.length) % this.length : Math.min(this.length, Math.max(0, l));
    let [lo, hi] = [0, this.ends.length - 1];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.ends[mid]! < v) lo = mid + 1;
      else hi = mid;
    }
    const start = lo ? this.ends[lo - 1]! : 0;
    return [lo, Math.min(1, Math.max(0, (v - start) / Math.max(1e-12, this.ends[lo]! - start)))];
  }
  at(l: number): P2 {
    const [k, s] = this.find(l);
    return pointAt(this.c.edges[k]!, s);
  }
  heading(l: number): P2 {
    const [k, s] = this.find(l);
    return headingAt(this.c.edges[k]!, s);
  }
  rim(l: number): T {
    return this.c.of[this.find(l)[0]]!;
  }
  /** [from, to]의 토막들(닫힌 길은 to가 길이를 넘을 수 있다) */
  slice(from: number, to: number): { edges: Edge[]; of: T[] } {
    const [edges, of]: [Edge[], T[]] = [[], []];
    const n = this.c.edges.length;
    const turn = this.c.closed ? Math.floor(from / this.length) : 0;
    for (let lap = turn; lap <= turn + 2; lap++) {
      if (lap > turn && !this.c.closed) break;
      for (let k = 0; k < n; k++) {
        const [a, b] = [lap * this.length + (k ? this.ends[k - 1]! : 0), lap * this.length + this.ends[k]!];
        const [p, q] = [Math.max(a, from), Math.min(b, to)];
        if (q - p < 1e-7) continue;
        edges.push(part(this.c.edges[k]!, (p - a) / (b - a), (q - a) / (b - a)));
        of.push(this.c.of[k]!);
      }
    }
    return { edges, of };
  }
}
