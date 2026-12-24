/**
 * 600차: 옆에서 본 자리(sides.ts)를 목표 모양의 면에 칠한다(순수 셈). 깎은 소재의 그림(602차부터 옆에서 판 홈과 구멍도 있다 — carved.ts)은 격자의 칸으로 칠하고, 이것은 목표 모양의 면에 그 자리만큼만 칠한다.
 *
 * | 자리 | 그리는 것 |
 * |---|---|
 * | 옆에 남은 살 · 옆에서 파먹은 곳 | 그 옆에서 보이는 목표 모양의 면을 그 자리만큼 |
 * | 옆에서 뚫을 곳에 남은 살 | 목표 모양이 없는 곳이므로 남은 살 그대로의 덩어리(적은 자리의 두 끝 사이) |
 *
 * 자리의 모양(SpotMap): 부피를 재는 점(flip.ts judge — 다른 칸마다 고르게 흩은 것)을 칸의 토막마다 세어, 절반 넘게 다른 토막이다. 그래서 칸보다 좁은 띠도 제 너비로 나오고 넓이가 목록의 값과 맞는다.
 * 면: 목표 모양의 삼각형을 토막으로 자른 조각이다. 삼각형 밖으로 나가지 않고 다른 점에서 잰 높이의 면만 남기므로, 격자가 성기어도 모서리 밖이나 턱 위로 번지지 않는다. 조각의 가운데에서 그 옆에서 가장 앞에 있는 것만 남긴다.
 * 평평한 면의 온 칸은 이웃끼리 큰 네모로 묶는다 — 넓은 옆면을 덜 깎으면 칸이 수십만이다. 높이가 다른 칸은 묶지 않는다(앞의 면에 반쯤 가린 조각이 통째로 빠진다).
 *
 * 일의 크기: 옆 물림이 있는 쪽마다 목표 모양 훑기 두 번 + 조각 수(다른 칸과, 거기 놓인 삼각형의 합). 기억은 목표 모양의 삼각형마다 36바이트와 조각마다 삼각형 몇 개
 */
import type { GridSpec } from './grid';
import { LESS_RGB, MORE_RGB } from './mesh';
import { Points, type ShapePlace } from './shape';
import { Grow, eachTriangle, overPoints, pointHeights, type Goal } from './target';

/** 칠한 목표 모양(원점은 소재 그림과 같다) */
export interface SidePaint {
  /** 목표 모양의 삼각형들 */
  goal: Float32Array;
  /** 칠한 조각의 삼각형들과 꼭짓점마다의 색 */
  spots: Float32Array;
  colors: Float32Array;
  /** 자리 k의 삼각형은 [starts[k], starts[k + 1]) */
  starts: Uint32Array;
}

/** 자리의 네모 하나: u0 · v0 · u1 · v1과, 거기서 잰 목표 모양의 높이(가장 낮은 것 · 가장 높은 것) */
type Rect = [number, number, number, number, number, number];

/** 부피를 재는 점들에서 자리의 모양 */
export class SpotMap {
  /** 칸 한 변의 토막 수: 토막마다 점이 여섯은 있게 */
  private readonly sub: number;
  /** 점마다(칸의 차례대로 per개씩) 놓인 토막과, 두 쪽에서 본 목표 모양의 높이 */
  private readonly part: Uint8Array;
  private readonly tall: readonly [Float32Array, Float32Array];
  /** 자리 번호마다 다른 점들 */
  private readonly hits = new Map<number, number[]>();

  /** marked = 다른 칸들, per = 칸마다의 점 */
  constructor(
    private readonly spec: GridSpec,
    private readonly marked: readonly number[],
    private readonly per: number,
    private readonly tol: number,
  ) {
    const n = marked.length * per;
    this.sub = Math.max(1, Math.min(8, Math.floor(Math.sqrt(per / 6))));
    this.part = new Uint8Array(n);
    this.tall = [new Float32Array(n), new Float32Array(n)];
  }

  /** k째 점: 자리와 목표 모양의 높이 */
  see(k: number, x: number, y: number, g1: number, g2: number): void {
    const { spec, sub } = this;
    const c = this.marked[Math.floor(k / this.per)]!;
    const cx = spec.nx - 1;
    const at = (v: number, from: number, d: number, i: number): number => Math.max(0, Math.min(sub - 1, Math.floor(((v - from) / d - i) * sub)));
    this.part[k] = at(y, spec.y0, spec.dy, Math.floor(c / cx)) * sub + at(x, spec.x0, spec.dx, c % cx);
    [this.tall[0][k], this.tall[1][k]] = [g1, g2];
  }
  hit(place: number, k: number): void {
    const of = this.hits.get(place);
    if (of) of.push(k);
    else this.hits.set(place, [k]);
  }

  /** 칸마다 칠할 토막들과 그 높이(side = 본 쪽, 2 = 뚫을 곳): 목표 모양의 높이가 다른 점과 같은 점 가운데 절반 넘게 다른 토막. 토막보다 좁은 띠면 다른 점이 가장 많은 토막 하나 */
  private *cells(place: number, side: 0 | 1 | 2): Generator<{ c: number; parts: number[]; lo: number; hi: number }> {
    const { per, sub, part, tol } = this;
    const g = this.tall[side === 1 ? 1 : 0];
    const list = (this.hits.get(place) ?? []).sort((p, q) => p - q);
    const area = sub * sub;
    for (let i = 0; i < list.length; ) {
      const m = Math.floor(list[i]! / per);
      const [n, all] = [new Uint16Array(area), new Uint16Array(area)];
      const [lo, hi] = [new Float64Array(area).fill(Infinity), new Float64Array(area).fill(-Infinity)];
      for (; i < list.length && list[i]! < (m + 1) * per; i++) {
        const t = part[list[i]!]!;
        n[t] = n[t]! + 1;
        lo[t] = Math.min(lo[t]!, g[list[i]!]!);
        hi[t] = Math.max(hi[t]!, g[list[i]!]!);
      }
      for (let k = m * per; k < (m + 1) * per; k++) {
        const t = part[k]!;
        if (side === 2 || (g[k]! >= lo[t]! - tol && g[k]! <= hi[t]! + tol)) all[t] = all[t]! + 1;
      }
      let parts = Array.from(n.keys()).filter((t) => n[t]! && n[t]! * 2 >= all[t]!);
      if (!parts.length) parts = [n.indexOf(n.reduce((p, v) => Math.max(p, v), 0))];
      yield { c: this.marked[m]!, parts, lo: parts.reduce((v, t) => Math.min(v, lo[t]!), Infinity), hi: parts.reduce((v, t) => Math.max(v, hi[t]!), -Infinity) };
    }
  }

  /** 자리의 네모들. flat = 칸의 네 마디에서 목표 모양이 평평한가(아니면 이웃과 묶지 않는다) */
  rects(place: number, side: 0 | 1 | 2, flat: (cell: number) => boolean): Rect[] {
    const { spec, sub, tol } = this;
    const cx = spec.nx - 1;
    const out: Rect[] = [];
    const [X, Y] = [(i: number): number => spec.x0 + i * spec.dx, (j: number): number => spec.y0 + j * spec.dy];
    /** 묶은 온 칸들과, 가로 끝이 같은 것 가운데 마지막 것 */
    const wide: { i0: number; i1: number; j0: number; j1: number; lo: number; hi: number }[] = [];
    const above = new Map<string, (typeof wide)[0]>();
    const near = (p: { lo: number; hi: number }, q: { lo: number; hi: number }): boolean => Math.max(p.hi, q.hi) - Math.min(p.lo, q.lo) <= tol;
    let run: (typeof wide)[0] | null = null;
    const close = (): void => {
      if (!run) return;
      const key = `${run.i0} ${run.i1}`;
      const up = above.get(key);
      if (up && up.j1 === run.j0 && near(up, run)) [up.j1, up.lo, up.hi] = [run.j1, Math.min(up.lo, run.lo), Math.max(up.hi, run.hi)];
      else above.set(key, wide[wide.push(run) - 1]!);
      run = null;
    };
    for (const { c, parts, lo, hi } of this.cells(place, side)) {
      const [i, j] = [c % cx, Math.floor(c / cx)];
      if (parts.length === sub * sub && flat(c)) {
        if (run && run.j0 === j && run.i1 === i && near(run, { lo, hi })) [run.i1, run.lo, run.hi] = [i + 1, Math.min(run.lo, lo), Math.max(run.hi, hi)];
        else {
          close();
          run = { i0: i, i1: i + 1, j0: j, j1: j + 1, lo, hi };
        }
        continue;
      }
      // 토막을 줄마다 이어서
      for (let k = 0, e = 1; k < parts.length; k = e++) {
        const t = parts[k]!;
        while (e < parts.length && parts[e] === t + e - k && parts[e]! % sub) e++;
        out.push([X(i + (t % sub) / sub), Y(j + Math.floor(t / sub) / sub), X(i + ((t % sub) + e - k) / sub), Y(j + (Math.floor(t / sub) + 1) / sub), lo, hi]);
      }
    }
    close();
    for (const r of wide) out.push([X(r.i0), Y(r.j0), X(r.i1), Y(r.j1), r.lo, r.hi]);
    return out;
  }
}

/** 다각형(u · v · w가 이어진 것)을 축 a의 값이 at보다 크거나(keep = 1) 작은(−1) 쪽만 */
function half(p: readonly number[], a: 0 | 1, at: number, keep: 1 | -1): number[] {
  const out: number[] = [];
  for (let k = 0; k < p.length; k += 3) {
    const n = (k + 3) % p.length;
    const [d0, d1] = [(p[k + a]! - at) * keep, (p[n + a]! - at) * keep];
    if (d0 >= 0) out.push(p[k]!, p[k + 1]!, p[k + 2]!);
    if (d0 >= 0 === d1 >= 0) continue;
    const f = d0 / (d0 - d1);
    for (let c = 0; c < 3; c++) out.push(c === a ? at : p[k + c]! + (p[n + c]! - p[k + c]!) * f);
  }
  return out;
}

/** 자리 하나를 칠할 것 */
export interface Spot {
  place: ShapePlace;
  rects: Rect[];
}

/** 한 옆(goal · spec = 그쪽에서 본 목표 모양과 격자)에서 보이는 면을 자리마다 자른다. 돌려주는 것은 자리마다의 다각형들(u · v · w) */
export function* clipSpots(goal: Goal, spec: GridSpec, spots: readonly Spot[], tol: number): Generator<number, number[][][]> {
  const list = spots.flatMap(({ rects }, k) => rects.map((r) => ({ r, k })));
  const xy = new Grow(new Float64Array(1024));
  const of = new Grow(new Uint32Array(512));
  // 네모가 닿는 칸마다 점 하나 — 삼각형 곁의 점으로 네모를 찾는다
  list.forEach(({ r }, n) => {
    const [i0, i1] = [Math.floor((r[0] - spec.x0) / spec.dx + 1e-6), Math.ceil((r[2] - spec.x0) / spec.dx - 1e-6)];
    const [j0, j1] = [Math.floor((r[1] - spec.y0) / spec.dy + 1e-6), Math.ceil((r[3] - spec.y0) / spec.dy - 1e-6)];
    for (let j = j0; j < j1; j++)
      for (let i = i0; i < i1; i++) {
        xy.push(spec.x0 + (i + 0.5) * spec.dx);
        xy.push(spec.y0 + (j + 0.5) * spec.dy);
        of.push(n);
      }
  });
  const pts = new Points(spec, xy.a, of.n);
  const last = new Int32Array(list.length).fill(-1);
  let id = -1;
  const found: { k: number; p: number[] }[] = [];
  const mid = new Grow(new Float64Array(1024));
  const w = new Grow(new Float64Array(512));
  yield* overPoints(goal, pts, Math.max(spec.dx, spec.dy) / 2, () => ++id >= 0, (i, t) => {
    const n = of.a[pts.order[i]!]!;
    if (last[n] === id) return;
    last[n] = id;
    const { r, k } = list[n]!;
    let p: number[] = Array.from(t);
    for (const [a, at, keep] of [[0, r[0], 1], [0, r[2], -1], [1, r[1], 1], [1, r[3], -1]] as const) if (p.length) p = half(p, a, at, keep);
    if (p.length < 9 || Math.abs(turnOf(p)) < 1e-9 * spec.dx * spec.dy) return;
    // 네모가 턱에 걸쳤으면 자리의 높이에 있는 면만(턱 위의 면으로 번지지 않는다)
    const [p0, p1] = [Math.min, Math.max].map((of) => p.reduce((v, x, q) => (q % 3 === 2 ? of(v, Math.min(spec.top, x)) : v), p[2]!)) as [number, number];
    if (p1 < r[4] - tol || p0 > r[5] + tol) return;
    found.push({ k, p });
    const c = [0, 1, 2].map((a) => p.reduce((s, v, q) => (q % 3 === a ? s + v : s), 0) / (p.length / 3));
    mid.push(c[0]!);
    mid.push(c[1]!);
    w.push(c[2]!);
  });
  // 가장 앞의 면만
  const at = new Points(spec, mid.a, w.n);
  const z = new Float32Array(w.n);
  yield* pointHeights(goal, at, 0, 0, z);
  const out = spots.map((): number[][] => []);
  const seen = new Uint8Array(w.n);
  at.order.forEach((n, i) => (seen[n] = Math.min(spec.top, w.a[n]!) >= z[i]! - tol / 10 ? 1 : 0));
  found.forEach(({ k, p }, n) => seen[n] && out[k]!.push(p));
  return out;
}

/** 위에서 본 다각형의 두 배 넓이(반시계면 양수) */
export function turnOf(p: readonly number[]): number {
  let s = 0;
  for (let k = 0; k < p.length; k += 3) {
    const n = (k + 3) % p.length;
    s += p[k]! * p[n + 1]! - p[n]! * p[k + 1]!;
  }
  return s;
}

/** 자리마다의 다각형(격자의 X · Y · Z, 바깥에서 보아 반시계)을 한 그물로 */
export function paintOf(goal: Goal, origin: readonly number[], places: readonly ShapePlace[], of: ReadonlyMap<ShapePlace, number[][]>): SidePaint {
  const body = new Float32Array(goal.stl.count * 9);
  let n = 0;
  for (const _ of eachTriangle(goal, (t) => {
    for (let k = 0; k < 9; k++) body[n++] = t[k]! - origin[k % 3]!;
  }));
  const starts = new Uint32Array(places.length + 1);
  places.forEach((g, k) => (starts[k + 1] = starts[k]! + (of.get(g) ?? []).reduce((s, p) => s + p.length / 3 - 2, 0)));
  const count = starts[places.length]!;
  const [spots, colors] = [new Float32Array(count * 9), new Float32Array(count * 12)];
  let v = 0;
  for (const g of places)
    for (const p of of.get(g) ?? [])
      for (let k = 3; k + 3 < p.length; k += 3)
        for (const q of [0, k, k + 3]) {
          for (let a = 0; a < 3; a++) spots[v * 3 + a] = p[q + a]! - origin[a]!;
          colors.set([...(g.more ? MORE_RGB : LESS_RGB), 1], v++ * 4);
        }
  return { goal: n < body.length ? body.slice(0, n) : body, spots, colors, starts };
}
