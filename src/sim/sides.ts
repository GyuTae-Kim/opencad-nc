/**
 * 599차: 옆에서 깎는 물림이 든 부품을 목표 모양과 견준다(순수 셈). 공구가 격자의 X축이나 Y축과 나란한 물림이다.
 *
 * 높이 지도 하나로는 한 방향밖에 담지 못하므로 축마다(Z, 그리고 옆 물림이 있는 X · Y) 그 축을 위로 놓은 격자에서 두 쪽의 셈(flip.ts)을 한 번씩 한다. 파먹은 곳은 물림마다 따로 정확하다:
 * 부품의 살 가운데 그 공구가 지난 것이다(부피는 그 길이 가운데 살만 세고, 두 축에서 함께 파먹은 살은 합에서 한 번만 센다). 남은 살은 모든 물림이 비우지 않은 것이라 한 축만 보아서는 모른다. 그래서 축마다 찾은 남은 살의 토막에서 두 가지를 뺀다.
 *
 * | 토막의 점 | 하는 일 |
 * |---|---|
 * | 다른 축의 물림이 비운 자리 | 남은 살이 아니다 |
 * | 위나 아래에서 보이는 자리 | 위아래의 셈이 맡는다. 옆 물림이 그 자리 앞까지 깎았고 옆에서 재는 남은 깊이가 더 얕으면 옆이 맡는다(옆면을 덜 깎은 것) |
 * | 옆에서만 보이는 자리(옆 구멍 · 옆 홈) | 보이는 옆이 맡는다. X와 Y에서 모두 보이면 남은 깊이가 얕은 쪽, 같으면 X |
 * | 견준 어느 쪽에서도 보이지 않는 자리 | 견주지 못한 것으로 알린다(hidden) |
 *
 * 맡을 쪽은 점마다 물림들의 높이와 목표 모양만으로 정하므로 한 자리를 두 번 세지 않고, 물림을 늘어놓은 차례와도 상관없다.
 *
 * 점의 판단: 먼저 축마다 깎아 둔 마디의 높이로 토막을 한 칸씩 걸어 짐작하고, 토막의 두 끝(허용치만큼 안쪽)과 짐작한 살의 가운데는 그 점에서 날로 다시 깎아 확인한다. 마디 둘레 3 × 3이 모두 비운 점은 다시 깎지 않는다.
 * 둘레의 마디끼리 답이 갈리는 점(공구나 부품의 벽 곁)은 짐작을 믿지 않고 살이 있을 수 있는 것으로 둔다 — 버리면 벽을 따라 반 칸만큼 부피가 모자란다.
 * 그 사이에 낀 칸보다 얇은 살은 옆 격자의 살핌 점(그 물림의 벽 바로 밖)에 걸리므로, 위아래의 셈이 맡을 것이면 그 자리를 넘겨준다(extra).
 *
 * 일의 크기: 축마다 flip.ts의 셈 한 번(많아야 셋) + 남은 살의 토막 수 × 토막의 칸 수 + 다시 깎는 점(토막마다 셋까지)마다 가까운 이동의 수. 옆 물림이 지나지 않은 자리의 세로 토막은 다시 보지 않는다.
 */
import { judge, prepare, type Axis, type Bars, type Cross, type Pair } from './flip';
import { MARK_HOLE, type GridSpec, type HeightGrid } from './grid';
import { Points, Spread, bySize, credit, cutter, emptyPlace, type ShapeInput, type ShapeOutput, type ShapePlace, type ShapeResult } from './shape';
import { midPoints, pointHeights, pointLayers, ringOf, type Stl } from './target';

/** 한 번에 다시 깎는 점 */
const BATCH = 200_000;
/** 황금비의 소수부 — 토막 안의 자리를 고르게 */
const GOLD = 0.6180339887498949;

/** 한 방향: 축과 쪽(0 = +, 1 = −), hs · gs에서의 번호 */
interface Way {
  a: Axis;
  s: 0 | 1;
  i: number;
  spec: GridSpec;
  /** 마디의 높이(늘린 날)와 목표 모양의 높이, 저마다 둘레 3 × 3의 가장 높은 값과 낮은 값 */
  h: Float32Array;
  g: Float32Array;
  hx: readonly [Float32Array, Float32Array];
  gx: readonly [Float32Array, Float32Array];
}

/** 격자의 X · Y · Z → 축 a의 u · v · w와 그 거꾸로 */
export const across = (a: number, q: ArrayLike<number>): [number, number, number] => [q[(a + 1) % 3]!, q[(a + 2) % 3]!, q[a]!];
export function along(a: number, u: number, v: number, w: number): [number, number, number] {
  const q: [number, number, number] = [0, 0, 0];
  [q[(a + 1) % 3], q[(a + 2) % 3], q[a]] = [u, v, w];
  return q;
}

/** 마디마다 둘레 3 × 3의 가장 높은 값과 가장 낮은 값 */
function widest({ nx, ny }: GridSpec, h: Float32Array): [Float32Array, Float32Array] {
  return [Math.max, Math.min].map((of) => {
    const row = new Float32Array(h.length);
    const out = new Float32Array(h.length);
    for (let k = 0; k < h.length; k++) {
      const i = k % nx;
      row[k] = of(h[k]!, h[i ? k - 1 : k]!, h[i < nx - 1 ? k + 1 : k]!);
    }
    for (let k = 0; k < h.length; k++) out[k] = of(row[k]!, row[k >= nx ? k - nx : k]!, row[k < (ny - 1) * nx ? k + nx : k]!);
    return out;
  }) as [Float32Array, Float32Array];
}

export function* compareSides(input: ShapeInput, stl: Stl): Generator<number, ShapeOutput> {
  const { tol } = input;
  const specs = [input.across![0], input.across![1], input.spec] as const;
  const axes = ([0, 1, 2] as const).filter((a) => specs[a]);
  const done = [0, 0, 0];
  function* part<T>(a: Axis, g: Generator<number, T>): Generator<number, T> {
    for (;;) {
      const r = g.next();
      if (r.done) return r.value;
      done[a] = Math.max(done[a]!, r.value);
      yield ((done[0]! + done[1]! + done[2]!) / axes.length) * 0.96;
    }
  }
  const pairs = new Map<Axis, Pair>();
  for (const a of axes) pairs.set(a, yield* part(a, prepare(input, stl, specs[a]!, a)));
  const x = new Crossing(pairs, tol, !!input.goal!.whole);
  yield* part(2, x.sweep());
  // 옆을 먼저: 옆의 살핌 점에만 걸린 것을 위아래의 셈에 넘긴다
  const out = [];
  for (const a of axes) out.push(yield* part(a, judge(pairs.get(a)!, x)));
  const [top, under] = out[out.length - 1]!.grids as [HeightGrid, HeightGrid];
  x.shave(top, under);
  const hidden = input.goal!.whole ? yield* x.unseen() : undefined;
  const all = out.map((o) => o.result);
  const sum = (f: (r: ShapeResult) => number): number => all.reduce((n, r) => n + f(r), 0);
  const film = all.flatMap((r) => r.film ?? []).sort((p, q) => q.thick - p.thick)[0];
  const rapid: [number, number][] = [];
  for (const p of pairs.values()) p.rapid.forEach((r, k) => (rapid[k] = r));
  const { rest, held } = all[all.length - 1]!;
  return {
    grid: top,
    under,
    result: { places: all.flatMap((r) => r.places).sort(bySize), more: sum((r) => r.more), less: sum((r) => r.less), identical: false, rapid, nodes: sum((r) => r.nodes), probes: sum((r) => r.probes), rest, ...(held ? { held } : {}), ...(film ? { film } : {}), ...(hidden ? { hidden } : {}) },
  };
}

class Crossing implements Cross {
  /** 물림이 깎는 방향들 */
  private readonly ways: Way[] = [];
  /** 지금 보는 점에서 방향마다의 높이, 목표의 높이, 목표가 있나 */
  private readonly hs = new Float64Array(6);
  private readonly gs = new Float64Array(6);
  private readonly solid = new Uint8Array(6);
  /** 옆 물림이 지난 X와 Y(위에서 본 1,024칸) */
  private readonly swept = [new Uint8Array(1024), new Uint8Array(1024)] as const;
  private readonly found: [number, number, number, 0 | 1 | 2][] = [];
  private readonly z: Pair;
  /** near가 본 점에서 둘레의 마디끼리 답이 갈렸나 */
  private vague = false;

  constructor(
    private readonly pairs: ReadonlyMap<Axis, Pair>,
    private readonly tol: number,
    /** 면이 모두 맞물렸다 */
    private readonly whole: boolean,
  ) {
    this.z = pairs.get(2)!;
    for (const [a, p] of pairs)
      for (const s of [0, 1] as const) {
        const { spec } = p.views[s];
        const [h, g] = [p.at[s * 2 + 1]!, p.want2[s * 2]!];
        if (p.lists[s].length) this.ways.push({ a, s, i: a * 2 + s, spec, h, g, hx: widest(spec, h), gx: widest(spec, g) });
      }
  }

  used(a: Axis): readonly [boolean, boolean] {
    const { lists } = this.pairs.get(a)!;
    return [lists[0].length > 0, lists[1].length > 0];
  }
  extra(a: Axis): readonly [number, number, number, 0 | 1 | 2][] {
    return a === 2 ? this.found : [];
  }

  /** 옆 물림이 소재를 지난 X와 Y의 구간 */
  *sweep(): Generator<number> {
    const { spec } = this.z;
    for (const { a, s, spec: seen } of this.ways) {
      if (a === 2) continue;
      // 축 X에서는 u가 Y, 축 Y에서는 v가 X
      const [to, from, width] = a === 0 ? [this.swept[1], spec.y0, (spec.ny - 1) * spec.dy] : [this.swept[0], spec.x0, (spec.nx - 1) * spec.dx];
      const p = this.pairs.get(a)!;
      yield* p.turns.all(p.lists[s], cutter(seen, (ax, ay, az, bx, by, bz, t) => {
        if (!(Math.min(az, bz) < seen.top)) return;
        const [c0, c1] = a === 0 ? [ax, bx] : [ay, by];
        const m = t.r + 2 * this.tol;
        const bin = (c: number): number => Math.floor(((c - from) / width) * 1024);
        to.fill(1, Math.max(0, bin(Math.min(c0, c1) - m)), Math.max(0, bin(Math.max(c0, c1) + m) + 1));
      }, () => {}), 0);
    }
  }
  /** 세로 토막이 옆 물림과 만날 수 있나 */
  private touched(x: number, y: number): boolean {
    const { spec } = this.z;
    const bin = (c: number, from: number, width: number): number => Math.max(0, Math.min(1023, Math.floor(((c - from) / width) * 1024)));
    return !!(this.swept[0][bin(x, spec.x0, (spec.nx - 1) * spec.dx)]! | this.swept[1][bin(y, spec.y0, (spec.ny - 1) * spec.dy)]!);
  }

  /** hs · gs의 점 q를 맡는 축. 목표가 없는 곳(solid = 0)은 소재의 끝까지 보인다. 비운 자리면 −1, 견준 어느 쪽에서도 보이지 않으면 3 */
  private owner(q: ArrayLike<number>): number {
    const { ways, hs, gs, solid, tol } = this;
    let [who, best, open] = [3, Infinity, false];
    for (const { a, s, i } of ways) {
      const w = s ? -q[a]! : q[a]!;
      if (w > hs[i]!) return -1;
      if (a !== 2 || (solid[i] && !(w > gs[i]!))) continue;
      open = true;
      who = 2;
      best = Math.min(best, hs[i]! - gs[i]!);
    }
    for (const { a, s, i, spec } of ways) {
      if (a === 2 || (solid[i] && !((s ? -q[a]! : q[a]!) > gs[i]!))) continue;
      // 위나 아래에서도 보이면 이 물림이 그 앞까지 깎은 곳만
      if (open && !(solid[i] && hs[i]! < spec.top - tol / 50)) continue;
      const deep = hs[i]! - gs[i]!;
      if (deep < best - tol) [best, who] = [deep, a];
    }
    return who;
  }

  /** 마디의 높이를 hs · gs에(own = 이 축의 것은 그대로 둔다). 둘레가 모두 비운 자리면 참, 둘레의 마디끼리 답이 갈리면 vague */
  private near(q: ArrayLike<number>, own: number): boolean {
    const { hs, gs, solid, tol } = this;
    let gone = false;
    this.vague = false;
    for (const { a, s, i, spec, h, g, hx, gx } of this.ways) {
      if (a === own) continue;
      const col = Math.max(0, Math.min(spec.nx - 1, Math.round((q[(a + 1) % 3]! - spec.x0) / spec.dx)));
      const row = Math.max(0, Math.min(spec.ny - 1, Math.round((q[(a + 2) % 3]! - spec.y0) / spec.dy)));
      const k = row * spec.nx + col;
      hs[i] = h[k]!;
      gs[i] = g[k]!;
      solid[i] = g[k]! > spec.bottom + 1e-6 ? 1 : 0;
      const w = s ? -q[a]! : q[a]!;
      const [h1, h0, g1, g0] = [hx[0][k]!, hx[1][k]!, gx[0][k]!, gx[1][k]!];
      if (w > h1) gone = true;
      else if (w > h0 || (w > g0 && (w <= g1 || h1 - h0 > tol || g1 - g0 > tol))) this.vague = true;
    }
    return gone;
  }
  /** 토막 k가 놓인 축의 높이: 그 토막을 만든 두 높이 그대로 */
  private self(a: Axis, q: Bars, k: number): void {
    const { hs, gs, solid } = this;
    const [lo, hi, kind] = [q.lo[k]!, q.hi[k]!, q.kind[k]!];
    hs[a * 2] = kind === 1 ? Infinity : hi;
    hs[a * 2 + 1] = kind === 0 ? Infinity : -lo;
    gs[a * 2] = kind === 1 ? Infinity : lo;
    gs[a * 2 + 1] = kind === 0 ? Infinity : -hi;
    solid[a * 2] = solid[a * 2 + 1] = kind === 2 ? 0 : 1;
  }

  /** 점들(X · Y · Z)에서 방향마다의 높이를 날로 다시 깎아: real = 본디 날, 아니면 늘린 날 */
  private *exact(n: number, q: Float64Array, real: boolean): Generator<number, (k: number) => void> {
    const [H, G] = [this.ways.map(() => new Float32Array(n)), this.ways.map(() => new Float32Array(n))];
    for (const [a, p] of this.pairs) {
      const xy = new Float64Array(n * 2);
      for (let k = 0; k < n; k++) [xy[k * 2], xy[k * 2 + 1]] = [q[k * 3 + ((a + 1) % 3)]!, q[k * 3 + ((a + 2) % 3)]!];
      const pts = new Points(p.spec, xy, n);
      const tmp = new Float32Array(n);
      for (const [w, way] of this.ways.entries()) {
        if (way.a !== a) continue;
        const { spec, goal } = p.views[way.s];
        const seen = pts.seen(spec);
        const cut = seen.fresh();
        yield* p.turns.all(p.lists[way.s], cutter(spec, (ax, ay, az, bx, by, bz, t) => {
          if (real) seen.stamp(ax, ay, az, bx, by, bz, t, cut);
          else seen.stamp(ax, ay, az - t.lift, bx, by, bz - t.lift, t.big, cut);
        }, (reg, ri) => seen.region(reg, ri, real ? 0 : this.tol / 2, cut)), 0);
        for (const _ of pointHeights(goal, seen, 0, 0, tmp)) yield 0;
        for (let i = 0; i < n; i++) [H[w]![pts.order[i]!], G[w]![pts.order[i]!]] = [cut.z[i]!, tmp[i]!];
      }
    }
    return (k) => {
      for (const [w, { i, spec }] of this.ways.entries()) {
        this.hs[i] = H[w]![k]!;
        this.gs[i] = G[w]![k]!;
        this.solid[i] = G[w]![k]! > spec.bottom + 1e-6 ? 1 : 0;
      }
    };
  }
  /** 점들을 나눠서: 점마다 hs · gs를 채우고 run */
  private *each(q: readonly number[], real: boolean, run: (k: number, at: Float64Array) => void): Generator<number> {
    const at = new Float64Array(3);
    for (let from = 0; from < q.length; from += BATCH * 3) {
      const some = Float64Array.from(q.slice(from, from + BATCH * 3));
      const n = some.length / 3;
      const load = yield* this.exact(n, some, real);
      for (let k = 0; k < n; k++) {
        load(k);
        for (const c of [0, 1, 2]) at[c] = some[k * 3 + c]!;
        run(from / 3 + k, at);
      }
    }
  }

  /** 축 a의 세로 방향에서 다른 축들의 칸 가운데 가장 작은 것 */
  private stride(a: Axis): number {
    let d = Infinity;
    for (const { a: b, spec } of this.ways) if (b !== a) d = Math.min(d, (b + 1) % 3 === a ? spec.dx : spec.dy);
    return d;
  }
  /** 토막 k를 한 칸씩 걸으며 맡는 축과, 짐작이 갈리는 점인가를 준다 */
  private walk(a: Axis, q: Bars, k: number, stride: number, run: (w: number, step: number, who: number, vague: boolean) => void): void {
    this.self(a, q, k);
    const [lo, hi] = [q.lo[k]!, q.hi[k]!];
    const n = Math.max(1, Math.min(4096, Math.ceil((hi - lo) / stride)));
    const at = along(a, q.u[k]!, q.v[k]!, 0);
    for (let j = 0; j < n; j++) {
      at[a] = lo + ((j + 0.5) * (hi - lo)) / n;
      const gone = this.near(at, a);
      run(at[a], (hi - lo) / n, this.owner(at), !gone && this.vague);
    }
  }

  *trim(a: Axis, q: Bars): Generator<number> {
    const { tol } = this;
    const stride = this.stride(a);
    const ask: number[] = [];
    /** 다시 깎을 점의 토막과 뜻: 0 = 짐작한 살의 가운데, 1 · 2 = 아래 끝 · 위 끝, 3 = 위아래의 셈에 넘길 것 */
    const of: number[] = [];
    const [lo, hi] = [q.lo.slice(), q.hi.slice()];
    const [from, to] = [new Float64Array(q.n).fill(NaN), new Float64Array(q.n)];
    const p = this.pairs.get(a)!;
    for (let k = 0; k < q.n; k++) {
      const [u, v] = [q.u[k]!, q.v[k]!];
      if (a === 2 && !this.touched(u, v)) continue;
      q.lo[k] = NaN;
      // 가장 긴 토막: 맡을 것, 위아래가 맡을 얇은 것, 짐작이 갈리는 것
      const best = [0, 0, 0];
      const run = [0, 0, 0];
      const thin = [NaN, NaN];
      const maybe = [NaN, NaN];
      const near = a === 2 ? -1 : Math.round((v - p.spec.y0) / p.spec.dy) * p.spec.nx + Math.round((u - p.spec.x0) / p.spec.dx);
      this.walk(a, { ...q, lo, hi }, k, stride, (w, step, who, vague) => {
        for (const m of [0, 1, 2] as const) {
          const on = m === 2 ? vague : m ? who === 2 && a !== 2 && this.shut(p, near, w) : who === a;
          run[m] = on ? run[m]! + step : 0;
          if (!(run[m]! > best[m]! + step / 2)) continue;
          best[m] = run[m]!;
          if (m) [(m === 1 ? thin : maybe)[0], (m === 1 ? thin : maybe)[1]] = [w + step / 2 - run[m]!, w + step / 2];
          else [from[k], to[k]] = [w + step / 2 - run[m]!, w + step / 2];
        }
      });
      const put = (w: number, m: number): void => {
        ask.push(...along(a, u, v, w));
        of.push(k, m);
      };
      const mid = (lo[k]! + hi[k]!) / 2;
      if (!best[0] && best[2]) [from[k], to[k]] = [maybe[0]!, maybe[1]!];
      if (best[0] || best[2]) put((from[k]! + to[k]!) / 2, 0);
      for (const [m, w] of [[1, Math.min(lo[k]! + tol, mid)], [2, Math.max(hi[k]! - tol, mid)]] as const) if (!this.near(along(a, u, v, w), a)) put(w, m);
      if (best[1]) put((thin[0]! + thin[1]!) / 2, 3);
    }
    const seen = new Set<number>();
    yield* this.each(ask, false, (i, at) => {
      const [k, m] = [of[i * 2]!, of[i * 2 + 1]!];
      const who = this.owner(at);
      if (m === 3) {
        if (who === 2) this.found.push([at[0]!, at[1]!, at[2]!, this.kindOf(at)]);
        return;
      }
      if (who !== a || (m && seen.has(k))) return;
      seen.add(k);
      // 끝의 토막은 두께를 모른다 — 적을 자리에서 measure가 다시 잰다
      if (m) [q.lo[k], q.hi[k]] = m === 1 ? [lo[k]!, Math.min(hi[k]!, lo[k]! + tol)] : [Math.max(lo[k]!, hi[k]! - tol), hi[k]!];
      else [q.lo[k], q.hi[k]] = [from[k]!, to[k]!];
    });
  }
  /** 마디 k에서는 이 축의 물림이 w를 비웠나 */
  private shut(p: Pair, k: number, w: number): boolean {
    return (p.lists[0].length > 0 && w > p.at[1]![k]!) || (p.lists[1].length > 0 && -w > p.at[3]![k]!);
  }
  /** 위아래의 셈에서 어느 갈래인가 */
  private kindOf(at: ArrayLike<number>): 0 | 1 | 2 {
    if (!this.solid[this.ways.find((w) => w.a === 2)!.i]) return 2;
    return this.used(2)[0] && at[2]! > this.gs[4]! ? 0 : 1;
  }

  *weigh(a: Axis, q: Bars, len: Float64Array, some: Uint8Array): Generator<number> {
    const { tol } = this;
    const stride = this.stride(a);
    const ask: number[] = [];
    const of: number[] = [];
    for (let k = 0; k < q.n; k++) {
      const [u, v, lo, hi] = [q.u[k]!, q.v[k]!, q.lo[k]!, q.hi[k]!];
      if (a === 2 && !this.touched(u, v)) {
        len[k] = hi - lo;
        some[k] = hi - lo > tol / 2 ? 1 : 0;
        continue;
      }
      // 살이 있을 만한 구간들(짐작한 것을 한 칸 반씩 넓혀)에서 점 하나
      const parts: [number, number][] = [];
      const wide = (x: number, y: number): void => {
        const [x0, y0] = [Math.max(lo, x - 1.5 * stride), Math.min(hi, y + 1.5 * stride)];
        const last = parts[parts.length - 1];
        if (last && x0 <= last[1]) last[1] = Math.max(last[1], y0);
        else parts.push([x0, y0]);
      };
      this.walk(a, q, k, stride, (w, step, who, vague) => {
        if (who !== a && !vague) return;
        if (!vague && hi - lo > tol / 2) some[k] = 1;
        wide(w - step / 2, w + step / 2);
      });
      if (!parts.length) for (const w of [lo, hi]) if (!this.near(along(a, u, v, w), a)) wide(w, w);
      const all = parts.reduce((n, [x, y]) => n + y - x, 0);
      if (!all) continue;
      len[k] = all;
      let t = ((0.5 + k * GOLD) % 1) * all;
      for (const [x, y] of parts) {
        if (t <= y - x) {
          ask.push(...along(a, u, v, x + t));
          of.push(k);
          break;
        }
        t -= y - x;
      }
      if (of[of.length - 1] !== k) len[k] = 0;
    }
    yield* this.each(ask, true, (i, at) => {
      const k = of[i]!;
      if (this.owner(at) === a) some[k] = 1;
      else len[k] = 0;
    });
  }

  *measure(a: Axis, q: Bars): Generator<number> {
    const on = Array.from({ length: q.n }, (_, k) => k).filter((k) => a !== 2 || this.touched(q.u[k]!, q.v[k]!));
    if (!on.length) return;
    // 고르게 걸어 가장 긴 토막을 찾고, 그 두 끝의 한 걸음 안을 다시 나눠 좁힌다
    const n = Math.max(16, Math.min(400, Math.floor(BATCH / on.length)));
    const [from, to, step] = [new Float64Array(q.n).fill(NaN), new Float64Array(q.n), new Float64Array(q.n)];
    const ask: number[] = [];
    for (const k of on) for (let j = 0; j < n; j++) ask.push(...along(a, q.u[k]!, q.v[k]!, q.lo[k]! + ((j + 0.5) * (q.hi[k]! - q.lo[k]!)) / n));
    let [run, best] = [0, 0];
    yield* this.each(ask, true, (i, at) => {
      const [k, j] = [on[Math.floor(i / n)]!, i % n];
      if (!j) [run, best, step[k]] = [0, 0, (q.hi[k]! - q.lo[k]!) / n];
      run = this.owner(at) === a ? run + 1 : 0;
      if (run <= best) return;
      best = run;
      [from[k], to[k]] = [q.lo[k]! + (j + 1 - run) * step[k]!, q.lo[k]! + (j + 1) * step[k]!];
    });
    const fine: number[] = [];
    const kept = on.filter((k) => to[k]! > from[k]!);
    const M = 32;
    for (const k of kept) for (const w of [from[k]!, to[k]!]) for (let j = 0; j < M; j++) fine.push(...along(a, q.u[k]!, q.v[k]!, w + ((j + 0.5) / M - 0.5) * step[k]!));
    /** 끝마다 두 끝 사이에서 남은 점의 수 */
    const left = new Uint8Array(kept.length * 2);
    yield* this.each(fine, true, (i, at) => void (this.owner(at) === a && left[Math.floor(i / M)]!++));
    kept.forEach((k, i) => {
      const [x, y] = [from[k]! + (0.5 - left[i * 2]! / M) * step[k]!, to[k]! - (0.5 - left[i * 2 + 1]! / M) * step[k]!];
      // 토막의 끝까지면 그 끝 그대로
      [q.lo[k], q.hi[k]] = [from[k]! - q.lo[k]! < step[k]! / 2 && left[i * 2]! >= M / 2 ? q.lo[k]! : x, q.hi[k]! - to[k]! < step[k]! / 2 && left[i * 2 + 1]! >= M / 2 ? q.hi[k]! : y];
    });
  }

  *bite(a: Axis, q: Bars, len: Float64Array): Generator<number, number> {
    const p = this.pairs.get(a)!;
    const xy = new Float64Array(q.n * 2);
    /** 토막마다 점 하나의 높이와, 그 위의 면(위를 보면 +1, 아래를 보면 −1)의 합 — 0이면 살 밖이다 */
    const w = Float64Array.from({ length: q.n }, (_, k) => q.lo[k]! + ((0.5 + k * GOLD) % 1) * (q.hi[k]! - q.lo[k]!));
    const above = new Int8Array(q.n).fill(this.whole ? 0 : 1);
    for (let k = 0; k < q.n; k++) [xy[k * 2], xy[k * 2 + 1], len[k]] = [q.u[k]!, q.v[k]!, this.whole ? 0 : q.hi[k]! - q.lo[k]!];
    const pts = new Points(p.spec, xy, q.n);
    if (this.whole)
      for (const _ of pointLayers(p.views[0].goal, pts, 0, 0, (i, z, up) => {
        const k = pts.order[i]!;
        len[k] = len[k]! + (up ? 1 : -1) * Math.max(q.lo[k]!, Math.min(q.hi[k]!, z));
        if (z > w[k]!) above[k]! += up ? 1 : -1;
      })) yield 0;
    const ask: number[] = [];
    const of: number[] = [];
    for (let k = 0; k < q.n; k++) {
      // 통째로 뒤집힌 STL은 부호가 거꾸로고, 파고든 덩어리는 겹쳐 센다
      len[k] = Math.min(q.hi[k]! - q.lo[k]!, Math.abs(len[k]!));
      if (a !== 2 && above[k]) (ask.push(...along(a, q.u[k]!, q.v[k]!, w[k]!)), of.push(k));
    }
    let sum = 0;
    yield* this.each(ask, true, (i, at) => {
      const k = of[i]!;
      if (this.ways.some(({ a: b, s, i }) => (b === 2 || b < a) && (s ? -at[b]! : at[b]!) > this.hs[i]! && (s ? -at[b]! : at[b]!) <= this.gs[i]!)) sum += q.hi[k]! - q.lo[k]!;
    });
    return sum;
  }

  *name(a: Axis, places: readonly ShapePlace[]): Generator<number> {
    if (a !== 2) return;
    for (const [b, p] of this.pairs) {
      const lone = places.filter((g) => g.more && !g.by);
      if (b === 2 || !lone.length) continue;
      const seen = lone.map((g): ShapePlace => {
        const [u, v, w] = across(b, [g.at[0], g.at[1], (g.at[2] + g.at[3]) / 2]);
        return { ...emptyPlace(true), depth: g.depth, at: [u, v, w, w] };
      });
      yield* credit(p.turns, seen, ([0, 1] as const).map((s) => ({ spec: p.views[s].spec, list: p.lists[s], z: seen.map((g) => (s ? -g.at[2] : g.at[2])), has: () => true })), this.tol);
      seen.forEach((g, k) => g.by && (lone[k]!.by = g.by));
    }
  }

  /** 그림: 옆 물림이 위나 아래에서부터 비운 만큼 윗면과 아랫면을 깎는다(마디의 높이로 — 셈에는 쓰지 않는다) */
  shave(top: HeightGrid, under: HeightGrid): void {
    const { spec } = this.z;
    const stride = this.stride(2);
    const gone = (x: number, y: number, z: number): boolean => {
      this.near([x, y, z], 2);
      return this.ways.some(({ a, s, i }) => a !== 2 && (s ? -[x, y, z][a]! : [x, y, z][a]!) > this.hs[i]!);
    };
    for (let k = 0; k < top.h.length; k++) {
      const [x, y] = [spec.x0 + (k % spec.nx) * spec.dx, spec.y0 + Math.floor(k / spec.nx) * spec.dy];
      let [z0, z1] = [-under.h[k]!, top.h[k]!];
      if (z1 <= z0 || !this.touched(x, y)) continue;
      while (z1 > z0 && gone(x, y, Math.max(z0, z1 - stride / 2))) z1 -= stride;
      while (z0 < z1 && gone(x, y, Math.min(z1, z0 + stride / 2))) z0 += stride;
      if (z1 > z0) {
        [top.h[k], under.h[k]] = [z1, -z0];
        continue;
      }
      [top.h[k], under.h[k]] = [spec.bottom, -spec.top];
      top.mark[k] = under.mark[k] = MARK_HOLE;
    }
  }

  /** 견준 어느 쪽에서도 보이지 않는 자리 하나. 세로줄에서 살이 없는 구간마다 두 끝과 그 사이를 옆에서 본다 */
  *unseen(): Generator<number, ShapeResult['hidden']> {
    const { spec, pts, views } = this.z;
    const { goal } = views[0];
    const { tol } = this;
    const stride = this.stride(2);
    const below = this.used(2)[1];
    const mids = new Spread(tol);
    for (const _ of midPoints(goal, spec, (x, y) => void mids.put(x, y))) yield 0.97;
    const nodes = Float64Array.from({ length: spec.nx * spec.ny * 2 }, (_, k) => (k % 2 ? spec.y0 + Math.floor((k >> 1) / spec.nx) * spec.dy : spec.x0 + ((k >> 1) % spec.nx) * spec.dx));
    const sides = this.ways.filter((w) => w.a !== 2);
    /** 점마다 살이 없는 구간들(위나 아래에서 보이는 곳은 뺀다) */
    const gapsOf = function* (all: Points, ox: number, oy: number): Generator<number, [number, number][][]> {
      const layers = Array.from({ length: all.count }, (): [number, number][] => []);
      for (const _ of pointLayers(goal, all, ox, oy, (i, z, up) => void layers[i]!.push([z, up ? 1 : -1]))) yield 0.97;
      return layers.map((l) => {
        l.sort((p, q) => p[0] - q[0]);
        const out: [number, number][] = below || !l.length ? [] : [[spec.bottom, l[0]![0]]];
        // 가장 낮은 면을 지나면 살이다(통째로 뒤집힌 STL도). 닿은 덩어리의 면은 높이가 같다
        let n = 0;
        l.forEach(([z, up], k) => {
          n += up * l[0]![1];
          if (!n && k < l.length - 1) out.push([z, l[k + 1]![0]]);
        });
        return n ? [] : out.filter(([p, q]) => q - p > tol);
      });
    };
    /** 점들(X · Y · Z)이 옆에서 보이나 */
    const visible = function* (this: Crossing, q: Float64Array): Generator<number, Uint8Array> {
      const n = q.length / 3;
      const out = new Uint8Array(n);
      const z = new Float32Array(n);
      for (const { a, s } of sides) {
        const p = this.pairs.get(a)!;
        const at = new Points(p.spec, Float64Array.from({ length: n * 2 }, (_, k) => q[(k >> 1) * 3 + ((a + 1 + (k % 2)) % 3)]!), n).seen(p.views[s].spec);
        for (const _ of pointHeights(p.views[s].goal, at, 0, 0, z)) yield 0.98;
        for (let i = 0; i < n; i++) if ((s ? -1 : 1) * q[at.order[i]! * 3 + a]! > z[i]!) out[at.order[i]!] = 1;
      }
      return out;
    }.bind(this);
    for (const all of [new Points(spec, mids.xy, mids.n), pts, new Points(spec, nodes, nodes.length / 2)]) {
      const q: number[] = [];
      (yield* gapsOf(all, 0, 0)).forEach((list, i) => {
        for (const [z0, z1] of list) {
          const n = Math.min(8, Math.ceil((z1 - z0) / stride));
          const at = z1 - z0 > 3 * tol ? [z0 + tol, z1 - tol] : [(z0 + z1) / 2];
          for (let k = 0; k < n; k++) at.push(z0 + ((k + 0.5) * (z1 - z0)) / n);
          for (const z of at) q.push(all.x[i]!, all.y[i]!, z);
        }
      });
      for (let from = 0; from < q.length; from += BATCH * 3) {
        const some = Float64Array.from(q.slice(from, from + BATCH * 3));
        const seen = yield* visible(some);
        let blind = Array.from(seen, (v, k) => (v ? -1 : k)).filter((k) => k >= 0);
        // 옆으로 T/2 안의 여덟 자리에서도 비었고 보이지 않을 때만(세로 벽의 반올림은 면이 아니다)
        for (const [ox, oy] of ringOf(tol / 2).slice(1)) {
          if (!blind.length) break;
          const few = new Points(spec, Float64Array.from(blind.flatMap((k) => [some[k * 3]!, some[k * 3 + 1]!])), blind.length);
          const list = yield* gapsOf(few, ox, oy);
          const free = new Uint8Array(blind.length);
          list.forEach((l, i) => {
            const z = some[blind[few.order[i]!]! * 3 + 2]!;
            if (l.some(([z0, z1]) => z > z0 && z < z1)) free[few.order[i]!] = 1;
          });
          const lit = yield* visible(Float64Array.from(blind.flatMap((k) => [some[k * 3]! + ox, some[k * 3 + 1]! + oy, some[k * 3 + 2]!])));
          blind = blind.filter((_, i) => free[i] && !lit[i]);
        }
        const [k] = blind;
        if (k !== undefined) return { at: [some[k * 3]!, some[k * 3 + 1]!, some[k * 3 + 2]!], overlap: false };
      }
    }
    return undefined;
  }
}
