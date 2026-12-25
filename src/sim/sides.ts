/**
 * 599차: 옆에서 깎는 물림이 든 부품을 목표 모양과 견준다(순수 셈). 공구가 격자의 X축이나 Y축과 나란한 물림이다.
 *
 * 높이 지도 하나로는 한 방향밖에 담지 못하므로 축마다(Z, 그리고 옆 물림이 있는 X · Y) 그 축을 위로 놓은 격자에서 두 쪽의 셈(flip.ts)을 한 번씩 한다. 파먹은 곳은 물림마다 따로 정확하다:
 * 부품의 살 가운데 그 공구가 지난 것이다(부피는 그 길이 가운데 살만 세고, 두 축에서 함께 파먹은 살은 합에서 한 번만 센다). 남은 살은 모든 물림이 비우지 않은 것이라 한 축만 보아서는 모른다. 그래서 축마다 찾은 남은 살의 토막에서 두 가지를 뺀다.
 *
 * | 토막의 점 | 하는 일 |
 * |---|---|
 * | 다른 축의 물림이 비운 자리 | 남은 살이 아니다 |
 * | 위나 아래에서 보이는 자리 | 위아래의 셈이 맡는다. 옆 물림이 그 자리 앞까지 깎았고 옆에서 재는 남은 깊이가 더 얕으면 옆이 맡는다(옆면을 덜 깎은 것). 601차: 떼어 냈거나 탭으로만 붙은 틀이면 늘 위아래다 — 옆 물림은 틀의 바깥을 지나갈 뿐이다 |
 * | 옆에서만 보이는 자리(옆 구멍 · 옆 홈) | 보이는 옆이 맡는다. X와 Y에서 모두 보이면 남은 깊이가 얕은 쪽, 같으면 X |
 * | 견준 어느 쪽에서도 보이지 않는 자리 | 견주지 못한 것으로 알린다(hidden) |
 *
 * 맡을 쪽은 점마다 물림들의 높이와 목표 모양만으로 정하므로 한 자리를 두 번 세지 않고, 물림을 늘어놓은 차례와도 상관없다.
 *
 * 점의 판단: 먼저 축마다 깎아 둔 마디의 높이로 토막을 한 칸씩 걸어 짐작하고, 토막의 두 끝(허용치만큼 안쪽)과 짐작한 살의 가운데는 그 점에서 날로 다시 깎아 확인한다. 마디 둘레 3 × 3이 모두 비운 점은 다시 깎지 않는다.
 * 둘레의 마디끼리 답이 갈리는 점(공구나 부품의 벽 곁)은 짐작을 믿지 않고 살이 있을 수 있는 것으로 둔다 — 버리면 벽을 따라 반 칸만큼 부피가 모자란다.
 * 그 사이에 낀 칸보다 얇은 살은 옆 격자의 살핌 점(그 물림의 벽 바로 밖)에 걸리므로, 위아래의 셈이 맡을 것이면 그 자리를 넘겨준다(extra).
 *
 * 일의 크기: 축마다 flip.ts의 셈 한 번(많아야 셋) + 남은 살의 토막 수 × 토막의 칸 수의 1/16(벽 곁만 한 칸씩 — leap) + 다시 깎는 점(토막마다 셋까지)마다 가까운 이동의 수. 옆 물림이 닿지 않은 세로 토막은 다시 보지 않는다(sweep).
 */
import { carvedMesh } from './carved';
import { framesOf, judge, prepare, type Axis, type Bars, type Cross, type Pair } from './flip';
import type { GridSpec, HeightGrid } from './grid';
import type { Keep } from './keep';
import { gridOrigin } from './mesh';
import { Points, Spread, bySize, credit, cutter, emptyPlace, sinker, type ShapeInput, type ShapeOutput, type ShapePlace, type ShapeResult } from './shape';
import { clipSpots, paintOf, turnOf, type Spot } from './side-paint';
import { Grow, kept, midPoints, pointHeights, pointLayers, ringOf, type Stl } from './target';

/** 한 번에 다시 깎는 점 */
const BATCH = 200_000;
/** 옆 물림이 닿은 깊이를 담는 줄의 수 */
const LINES = 1024;
/** 황금비의 소수부 — 토막 안의 자리를 고르게 */
const GOLD = 0.6180339887498949;

/** 한 방향: 축과 쪽(0 = +, 1 = −), hs · gs에서의 번호 */
interface Way {
  a: Axis;
  s: 0 | 1;
  i: number;
  spec: GridSpec;
  /** X · Y · Z 가운데 이 축의 u와 v */
  iu: number;
  iv: number;
  /** 마디마다 여섯(AT): 깎은 높이(늘린 날)와 목표 모양의 높이, 저마다 둘레 3 × 3의 가장 높은 값과 낮은 값. 603차: 늘 함께 읽으므로 이어 담는다 */
  near: Float32Array;
  /** 600차: 마디 RUN개씩 묶은 것(u를 따라, v를 따라 — 쓸 때 만든다) */
  runs: [Runs | null, Runs | null];
}

const AT = 6;

/** 600차: 묶음마다 둘레의 가장 높은 값과 가장 낮은 값(h1 · h0 · g1 · g0)과 마디 하나의 둘레 안에서 가장 크게 갈리는 폭 */
interface Runs {
  /** u를 따라 묶으면 줄마다의 묶음 수, v를 따라 묶으면 nx */
  n: number;
  v: Float32Array;
}
/** 묶음의 마디 수 */
const RUN = 16;
function runsOf({ spec: { nx, ny }, near }: Way, along: 0 | 1): Runs {
  const n = along ? nx : Math.ceil(nx / RUN);
  const v = new Float32Array(n * (along ? Math.ceil(ny / RUN) : ny) * 5);
  for (let o = 0; o < v.length; o += 5) {
    v[o] = v[o + 2] = -Infinity;
    v[o + 1] = v[o + 3] = Infinity;
  }
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k += AT) {
      const o = (along ? Math.floor(j / RUN) * n + i : j * n + Math.floor(i / RUN)) * 5;
      const h1 = near[k + 2]!;
      const h0 = near[k + 3]!;
      const g1 = near[k + 4]!;
      const g0 = near[k + 5]!;
      if (h1 > v[o]!) v[o] = h1;
      if (h0 < v[o + 1]!) v[o + 1] = h0;
      if (g1 > v[o + 2]!) v[o + 2] = g1;
      if (g0 < v[o + 3]!) v[o + 3] = g0;
      v[o + 4] = Math.max(v[o + 4]!, h1 - h0, g1 - g0);
    }
  return { n, v };
}

/** 격자의 X · Y · Z → 축 a의 u · v · w와 그 거꾸로 */
export const across = (a: number, q: ArrayLike<number>): [number, number, number] => [q[(a + 1) % 3]!, q[(a + 2) % 3]!, q[a]!];
export function along(a: number, u: number, v: number, w: number): [number, number, number] {
  const q: [number, number, number] = [0, 0, 0];
  [q[(a + 1) % 3], q[(a + 2) % 3], q[a]] = [u, v, w];
  return q;
}

/** 마디마다 두 높이와 저마다 둘레 3 × 3의 가장 높은 값 · 가장 낮은 값(Way.near) */
function nearOf({ nx, ny }: GridSpec, h: Float32Array, g: Float32Array): Float32Array {
  const out = new Float32Array(h.length * AT);
  for (const [c, v] of [h, g].entries()) {
    // 옆으로 셋, 그다음 위아래로 셋
    const [hi, lo] = [new Float32Array(v.length), new Float32Array(v.length)];
    for (let j = 0, k = 0; j < ny; j++)
      for (let i = 0; i < nx; i++, k++) {
        let p = v[k]!;
        let q = p;
        for (const z of [i ? v[k - 1]! : p, i < nx - 1 ? v[k + 1]! : p]) {
          if (z > p) p = z;
          if (z < q) q = z;
        }
        hi[k] = p;
        lo[k] = q;
      }
    for (let k = 0; k < v.length; k++) {
      const a = k >= nx ? k - nx : k;
      const b = k + nx < v.length ? k + nx : k;
      out[k * AT + c] = v[k]!;
      out[k * AT + 2 + c * 2] = Math.max(hi[k]!, hi[a]!, hi[b]!);
      out[k * AT + 3 + c * 2] = Math.min(lo[k]!, lo[a]!, lo[b]!);
    }
  }
  return out;
}

/** 603차: 점(X · Y · Z)을 이어 담는 것. put = 축 a의 u · v · w로 */
class Asked {
  readonly q = new Grow(new Float64Array(3072));
  put(a: number, u: number, v: number, w: number): void {
    const { q } = this;
    q.push(0);
    q.push(0);
    q.push(0);
    const o = q.n - 3;
    q.a[o + ((a + 1) % 3)] = u;
    q.a[o + ((a + 2) % 3)] = v;
    q.a[o + a] = w;
  }
  get n(): number {
    return this.q.n / 3;
  }
}

export function* compareSides(ask: ShapeInput, stl: Stl, keep?: Keep): Generator<number, ShapeOutput> {
  const { tol } = ask;
  const input = keep ? { ...ask, sides: keep.own(ask.sides) } : ask;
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
  const goal = keep?.goalOf(stl, input.goal!.m) ?? kept({ stl, m: input.goal!.m });
  for (const a of axes) pairs.set(a, yield* part(a, prepare(input, goal, specs[a]!, a, keep)));
  const x = new Crossing(pairs, tol, !!input.goal!.whole);
  yield* part(2, x.sweep());
  x.frame = yield* part(2, framesOf(pairs.get(2)!));
  // 옆을 먼저: 옆의 살핌 점에만 걸린 것을 위아래의 셈에 넘긴다
  const out = [];
  for (const a of axes) out.push(yield* part(a, judge(pairs.get(a)!, x)));
  const [top, under] = out[out.length - 1]!.grids as [HeightGrid, HeightGrid];
  const bare = ask.skip === 'mesh';
  const hidden = input.goal!.whole && !bare ? yield* x.unseen() : undefined;
  const spots = new Map<ShapePlace, number[][]>();
  for (const [i, a] of axes.entries()) if (out[i]!.spots.length && !bare) yield* facesOf(pairs.get(a)!, out[i]!.spots, spots);
  const all = out.map((o) => o.result);
  const sum = (f: (r: ShapeResult) => number): number => all.reduce((n, r) => n + f(r), 0);
  const film = all.flatMap((r) => r.film ?? []).sort((p, q) => q.thick - p.thick)[0];
  const rapid: [number, number][] = [];
  for (const p of pairs.values()) p.rapid.forEach((r, k) => (rapid[k] = r));
  const { rest, held } = all[all.length - 1]!;
  const places = all.flatMap((r) => r.places).sort(bySize);
  return {
    grid: top,
    under,
    ...(bare ? {} : { mesh: carvedMesh(pairs, gridOrigin(top)) }),
    ...(spots.size ? { paint: paintOf(pairs.get(2)!.views[0].goal, gridOrigin(top), places, spots) } : {}),
    result: { places, more: sum((r) => r.more), less: sum((r) => r.less), identical: false, rapid, nodes: sum((r) => r.nodes), probes: sum((r) => r.probes), rest, ...(held ? { held } : {}), ...(film ? { film } : {}), ...(hidden ? { hidden } : {}) },
  };
}

/** 600차: 한 축의 옆의 자리마다 칠할 다각형(X · Y · Z)을 to에. 면은 목표 모양의 면과 겹쳐 그리지 않게 조금 띄운다 */
function* facesOf({ axis, views, tol }: Pair, spots: readonly Spot[], to: Map<ShapePlace, number[][]>): Generator<number> {
  const { spec } = views[0];
  const lift = Math.max(tol, Math.max((spec.nx - 1) * spec.dx, (spec.ny - 1) * spec.dy, spec.top - spec.bottom) / 2000);
  /** 바깥(그쪽)에서 보아 반시계로 */
  const put = (list: number[][], p: readonly number[], s: 0 | 1, up: number): void => {
    const at = Array.from({ length: p.length / 3 }, (_, k) => along(axis, p[k * 3]!, p[k * 3 + 1]!, (p[k * 3 + 2]! + up) * (s ? -1 : 1)));
    list.push((turnOf(p) > 0 === !s ? at : at.reverse()).flat());
  };
  for (const s of [0, 1] as const) {
    const some = spots.filter((x) => x.place.side === s);
    if (!some.length) continue;
    const cut = clipSpots(views[s].goal, views[s].spec, some, tol);
    for (;;) {
      const r = cut.next();
      if (!r.done) {
        yield 0.98;
        continue;
      }
      r.value.forEach((polys, k) => {
        const list: number[][] = [];
        for (const p of polys) put(list, p, s, lift);
        to.set(some[k]!.place, list);
      });
      break;
    }
  }
  for (const { place, rects } of spots) {
    if (place.side !== 2) continue;
    const [z0, z1] = [Math.min(place.at[2], place.at[3]), Math.max(place.at[2], place.at[3])];
    const list: number[][] = [];
    for (const [u0, v0, u1, v1] of rects) {
      const c = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] as const;
      put(list, c.flatMap(([u, v]) => [u, v, z1]), 0, 0);
      put(list, c.flatMap(([u, v]) => [u, v, -z0]), 1, 0);
      c.forEach(([u, v], k) => {
        const [x, y] = c[(k + 1) % 4]!;
        list.push([[u, v, z0], [x, y, z0], [x, y, z1], [u, v, z1]].flatMap(([p, q, w]) => along(axis, p!, q!, w!)));
      });
    }
    to.set(place, list);
  }
}

/** 점들(X · Y · Z)에서 축 a의 u · v만 */
function pick2(q: Float64Array, n: number, a: number): Float64Array {
  const out = new Float64Array(n * 2);
  const [u, v] = [(a + 1) % 3, (a + 2) % 3];
  for (let k = 0; k < n; k++) {
    out[k * 2] = q[k * 3 + u]!;
    out[k * 2 + 1] = q[k * 3 + v]!;
  }
  return out;
}
/** 담은 차례의 값 v를 처음 번호의 w째 자리(점마다 all개씩)에 */
function deal(order: Uint32Array, w: number, all: number, v: Float32Array, to: Float32Array): void {
  for (let i = 0; i < v.length; i++) to[order[i]! * all + w] = v[i]!;
}

class Crossing implements Cross {
  /** 물림이 깎는 방향들 */
  private readonly ways: Way[] = [];
  /** 지금 보는 점에서 방향마다의 높이, 목표의 높이, 목표가 있나 */
  private readonly hs = new Float64Array(6);
  private readonly gs = new Float64Array(6);
  private readonly solid = new Uint8Array(6);
  /** 옆 물림마다: 축과 쪽, 줄마다 가장 깊은 자리(그 물림이 보는 w) */
  private readonly reach: [Axis, 0 | 1, Float32Array][] = [];
  private readonly found: [number, number, number, 0 | 1 | 2][] = [];
  private readonly z: Pair;
  /** near가 본 점에서 둘레의 마디끼리 답이 갈렸나 */
  private vague = false;
  /** 601차: 틀이 있는 자리인가(X · Y) */
  frame: (x: number, y: number) => boolean = () => false;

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
        if (p.lists[s].length) this.ways.push({ a, s, i: a * 2 + s, spec, iu: (a + 1) % 3, iv: (a + 2) % 3, near: nearOf(spec, h, g), runs: [null, null] });
      }
  }

  used(a: Axis): readonly [boolean, boolean] {
    const { lists } = this.pairs.get(a)!;
    return [lists[0].length > 0, lists[1].length > 0];
  }
  extra(a: Axis): readonly [number, number, number, 0 | 1 | 2][] {
    return a === 2 ? this.found : [];
  }

  /**
   * 옆 물림마다 위에서 본 자리를 1,024줄로 나눠, 줄마다 그 물림이 소재에 가장 깊이 들어간 자리를 담는다(reach).
   * 600차: 전에는 물림이 지난 줄인지만 봐서, 앞면을 X로 길게 지나는 홈 하나에도 온 부품의 세로줄을 한 칸씩 걸었다(칸 수의 세제곱)
   */
  *sweep(): Generator<number> {
    const { spec } = this.z;
    const { tol } = this;
    for (const w of this.ways) {
      const { a, s, spec: seen } = w;
      if (a === 2) continue;
      // 축 X에서는 u가 Y, 축 Y에서는 v가 X
      const [from, width] = a === 0 ? [spec.y0, (spec.ny - 1) * spec.dy] : [spec.x0, (spec.nx - 1) * spec.dx];
      const to = new Float32Array(LINES).fill(Infinity);
      const put = (c0: number, c1: number, low: number): void => {
        const bin = (c: number): number => Math.floor(((c - from) / width) * LINES);
        const last = Math.min(LINES - 1, bin(Math.max(c0, c1)));
        for (let b = Math.max(0, bin(Math.min(c0, c1))); b <= last; b++) if (low < to[b]!) to[b] = low;
      };
      const p = this.pairs.get(a)!;
      yield* p.turns.all(p.lists[s], cutter(seen, (ax, ay, az, bx, by, bz, t) => {
        const low = Math.min(az, bz) - t.lift;
        if (!(low < seen.top)) return;
        const m = t.r + 2 * tol;
        put(Math.min(a === 0 ? ax : ay, a === 0 ? bx : by) - m, Math.max(a === 0 ? ax : ay, a === 0 ? bx : by) + m, low);
      }, () => {}), 0);
      const swept = to.map((v) => (v < Infinity ? 1 : 0));
      // 덜 깎은 옆면은 날 끝보다 안쪽의 목표까지 옆이 맡을 수 있다
      const cut = seen.top - tol / 50;
      const near = (a === 0 ? seen.dx : seen.dy) * 1.5;
      // 같은 줄(축 X면 세로, 축 Y면 가로)의 마디는 같은 데에 적으므로 줄마다 가장 깊은 것 하나만
      const line = new Float32Array(a === 0 ? seen.nx : seen.ny).fill(Infinity);
      const goal2 = p.want2[s * 2 + 1]!;
      for (let k = 0; k < goal2.length; k++) {
        if (!(w.near[k * AT + 3]! < cut)) continue;
        const c = a === 0 ? k % seen.nx : Math.floor(k / seen.nx);
        line[c] = Math.min(line[c]!, w.near[k * AT + 5]!, goal2[k]!);
      }
      line.forEach((v, k) => {
        const c = a === 0 ? seen.x0 + k * seen.dx : seen.y0 + k * seen.dy;
        if (v < Infinity) put(c - near, c + near, v);
      });
      const [low, goal] = [p.zs[s * 2 + 1]!, p.zg[s * 2 + 1]!];
      for (let k = 0; k < low.length; k++) {
        const c = a === 0 ? p.pts.x[k]! : p.pts.y[k]!;
        if (low[k]! < cut) put(c - near, c + near, goal[k]!);
      }
      // 물림이 지나지 않은 줄은 그대로 둔다(가까운 칸까지 넓힌 것이 넘어왔다)
      this.reach.push([a, s, to.map((v, b) => (swept[b] ? v : Infinity))]);
    }
  }
  /** 세로줄이 옆 물림이 깎은 곳이나 그 바로 앞의 남은 살과 만날 수 있나. ever = 그 물림이 지난 줄이기만 하면 */
  private touched(x: number, y: number, ever = false): boolean {
    const { spec } = this.z;
    return this.reach.some(([a, s, to]) => {
      const f = a === 0 ? (y - spec.y0) / ((spec.ny - 1) * spec.dy) : (x - spec.x0) / ((spec.nx - 1) * spec.dx);
      const w = a === 0 ? x : y;
      return (ever ? Infinity : s ? -w : w) > to[Math.max(0, Math.min(LINES - 1, Math.floor(f * LINES)))]! - 2 * this.tol;
    });
  }

  /** hs · gs의 점 q를 맡는 축. 목표가 없는 곳(solid = 0)은 소재의 끝까지 보인다. 비운 자리면 −1, 견준 어느 쪽에서도 보이지 않으면 3 */
  private owner(q: ArrayLike<number>): number {
    const { ways, hs, gs, solid, tol } = this;
    let who = 3;
    let best = Infinity;
    let open = false;
    for (let n = 0; n < ways.length; n++) {
      const { a, s, i } = ways[n]!;
      const w = s ? -q[a]! : q[a]!;
      if (w > hs[i]!) return -1;
      if (a !== 2 || (solid[i] && !(w > gs[i]!))) continue;
      open = true;
      who = 2;
      best = Math.min(best, hs[i]! - gs[i]!);
    }
    if (open && this.frame(q[0]!, q[1]!)) return who;
    for (let n = 0; n < ways.length; n++) {
      const { a, s, i, spec } = ways[n]!;
      if (a === 2 || (solid[i] && !((s ? -q[a]! : q[a]!) > gs[i]!))) continue;
      // 위나 아래에서도 보이면 이 물림이 그 앞까지 깎은 곳만
      if (open && !(solid[i] && hs[i]! < spec.top - tol / 50)) continue;
      const deep = hs[i]! - gs[i]!;
      if (!(deep < best - tol)) continue;
      best = deep;
      who = a;
    }
    return who;
  }

  /** 마디의 높이를 hs · gs에(own = 이 축의 것은 그대로 둔다). 둘레가 모두 비운 자리면 참, 둘레의 마디끼리 답이 갈리면 vague */
  private near(q: ArrayLike<number>, own: number): boolean {
    const { ways, hs, gs, solid, tol } = this;
    let gone = false;
    let vague = false;
    for (let n = 0; n < ways.length; n++) {
      const { a, s, i, spec, iu, iv, near } = ways[n]!;
      if (a === own) continue;
      const col = Math.max(0, Math.min(spec.nx - 1, Math.round((q[iu]! - spec.x0) / spec.dx)));
      const row = Math.max(0, Math.min(spec.ny - 1, Math.round((q[iv]! - spec.y0) / spec.dy)));
      const k = (row * spec.nx + col) * AT;
      hs[i] = near[k]!;
      gs[i] = near[k + 1]!;
      solid[i] = near[k + 1]! > spec.bottom + 1e-6 ? 1 : 0;
      const w = s ? -q[a]! : q[a]!;
      const h1 = near[k + 2]!;
      const h0 = near[k + 3]!;
      const g1 = near[k + 4]!;
      const g0 = near[k + 5]!;
      if (w > h1) gone = true;
      else if (w > h0 || (w > g0 && (w <= g1 || h1 - h0 > tol || g1 - g0 > tol))) vague = true;
    }
    this.vague = vague;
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

  /** 점들(X · Y · Z)에서 방향마다의 높이를 날로 다시 깎아: real = 본디 날, 아니면 늘린 날. 점마다 방향의 수만큼 이어 담은 깎은 높이와 목표 모양의 높이를 준다 */
  private *exact(n: number, q: Float64Array, real: boolean): Generator<number, [Float32Array, Float32Array]> {
    const all = this.ways.length;
    const [H, G] = [new Float32Array(n * all), new Float32Array(n * all)];
    for (const [a, p] of this.pairs) {
      if (!this.ways.some((w) => w.a === a)) continue;
      const pts = new Points(p.spec, pick2(q, n, a), n);
      const goal = [new Float32Array(n), new Float32Array(n)] as const;
      for (const _ of pointHeights(p.views[0].goal, pts, 0, 0, goal[0], goal[1])) yield 0;
      for (const [w, way] of this.ways.entries()) {
        if (way.a !== a) continue;
        const { spec } = p.views[way.s];
        const seen = pts.seen(spec);
        const cut = seen.fresh();
        yield* p.turns.near(p.lists[way.s], sinker(spec, (ax, ay, az, bx, by, bz, t) => {
          if (real) seen.stamp(ax, ay, az, bx, by, bz, t, cut);
          else seen.stamp(ax, ay, az - t.lift, bx, by, bz - t.lift, t.big, cut);
        }, (reg, ri) => seen.region(reg, ri, real ? 0 : this.tol / 2, cut)), pts, 0);
        deal(pts.order, w, all, cut.z, H);
        deal(pts.order, w, all, goal[way.s], G);
      }
    }
    return [H, G];
  }
  /** 점들을 나눠서: 점마다 hs · gs를 채우고 run */
  private *each({ q }: Asked, real: boolean, run: (k: number, at: Float64Array) => void): Generator<number> {
    const at = new Float64Array(3);
    const { ways, hs, gs, solid } = this;
    for (let from = 0; from < q.n; from += BATCH * 3) {
      const some = q.a.slice(from, Math.min(q.n, from + BATCH * 3));
      const n = some.length / 3;
      const [H, G] = yield* this.exact(n, some, real);
      for (let k = 0, o = 0; k < n; k++) {
        for (let w = 0; w < ways.length; w++, o++) {
          const { i, spec } = ways[w]!;
          hs[i] = H[o]!;
          gs[i] = G[o]!;
          solid[i] = G[o]! > spec.bottom + 1e-6 ? 1 : 0;
        }
        at[0] = some[k * 3]!;
        at[1] = some[k * 3 + 1]!;
        at[2] = some[k * 3 + 2]!;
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
  /**
   * 600차: at에서 축 a를 따라 걸을 때, 건너뛰어도 걸은 것과 답이 같은 걸음의 수(없으면 0): 모두 다른 물림이 비운 자리이거나, still이면 모두 위나 아래에서 보이는 덜 깎은 자리다.
   * 마디의 묶음으로 보므로 걷는 셈이 칸 수의 세제곱에서 그 1/16로 준다(벽 곁의 묶음만 한 칸씩)
   */
  private leap(a: Axis, at: ArrayLike<number>, step: number, still: boolean): number {
    let least = Infinity;
    let open = false;
    for (let m = 0; m < this.ways.length; m++) {
      const way = this.ways[m]!;
      const { a: b, s, spec, iu, iv } = way;
      if (b === a) continue;
      const col = Math.max(0, Math.min(spec.nx - 1, Math.round((at[iu]! - spec.x0) / spec.dx)));
      const row = Math.max(0, Math.min(spec.ny - 1, Math.round((at[iv]! - spec.y0) / spec.dy)));
      const by = iu === a ? 0 : 1;
      const { n, v } = (way.runs[by] ??= runsOf(way, by));
      const run = Math.floor((by ? row : col) / RUN);
      const o = (by ? run * n + col : row * n + run) * 5;
      const from = by ? spec.y0 : spec.x0;
      const d = by ? spec.dy : spec.dx;
      const left = Math.floor((from + (run * RUN + RUN - 0.5) * d - at[a]!) / step - 1e-6);
      const w = s ? -at[b]! : at[b]!;
      if (w > v[o]!) return Math.max(0, left + 1);
      least = Math.min(least, left);
      const above = w > v[o + 2]!;
      if (w > v[o + 1]! || (w > v[o + 3]! && !(above && v[o + 4]! <= this.tol))) still = false;
      if (b === 2 && above) open = true;
    }
    return still && open ? Math.max(0, least + 1) : 0;
  }
  /** 603차: 지금 걷는 줄에서 다른 축의 방향마다: 그 방향이 보는 높이, 마디의 시작 · 걸음 · 끝, 걷는 쪽의 격자(처음 자리와 칸) */
  private readonly line: { way: Way; w: number; base: number; mul: number; last: number; from: number; d: number }[] = [];
  /** 축 a를 따라 걷기 전에: 다른 축의 방향마다 한쪽 번호와 높이는 줄 내내 그대로다 */
  private fix(a: Axis, at: ArrayLike<number>): void {
    this.line.length = 0;
    for (const way of this.ways) {
      const { a: b, s, spec, iu, iv } = way;
      if (b === a) continue;
      const w = s ? -at[b]! : at[b]!;
      if (iu === a) this.line.push({ way, w, base: Math.max(0, Math.min(spec.ny - 1, Math.round((at[iv]! - spec.y0) / spec.dy))) * spec.nx * AT, mul: AT, last: spec.nx - 1, from: spec.x0, d: spec.dx });
      else this.line.push({ way, w, base: Math.max(0, Math.min(spec.nx - 1, Math.round((at[iu]! - spec.x0) / spec.dx))) * AT, mul: spec.nx * AT, last: spec.ny - 1, from: spec.y0, d: spec.dy });
    }
  }
  /** near와 같은 셈을 fix의 줄에서 — z = 걷는 축의 자리 */
  private pass(z: number): boolean {
    const { line, hs, gs, solid, tol } = this;
    let gone = false;
    let vague = false;
    for (let n = 0; n < line.length; n++) {
      const { way, w, base, mul, last, from, d } = line[n]!;
      const { near, i, spec } = way;
      const k = base + Math.max(0, Math.min(last, Math.round((z - from) / d))) * mul;
      const g = near[k + 1]!;
      hs[i] = near[k]!;
      gs[i] = g;
      solid[i] = g > spec.bottom + 1e-6 ? 1 : 0;
      const h1 = near[k + 2]!;
      const h0 = near[k + 3]!;
      const g1 = near[k + 4]!;
      const g0 = near[k + 5]!;
      if (w > h1) gone = true;
      else if (w > h0 || (w > g0 && (w <= g1 || h1 - h0 > tol || g1 - g0 > tol))) vague = true;
    }
    this.vague = vague;
    return gone;
  }
  /** 토막 k를 한 칸씩 걸으며 맡는 축과, 짐작이 갈리는 점인가를 준다(답이 모두 이 축의 것이 아닌 걸음은 한 번만) */
  private walk(a: Axis, q: Bars, k: number, stride: number, run: (w: number, step: number, who: number, vague: boolean) => void): void {
    this.self(a, q, k);
    const [lo, hi, kind] = [q.lo[k]!, q.hi[k]!, q.kind[k]!];
    const n = Math.max(1, Math.min(4096, Math.ceil((hi - lo) / stride)));
    const step = (hi - lo) / n;
    const at = along(a, q.u[k]!, q.v[k]!, 0);
    const p = this.pairs.get(a)!;
    // 이 축의 물림이 이 자리도 가까운 마디도 깎지 않았으면, 위아래에서 보이는 살은 위아래가 맡는다
    const still = a !== 2 && (kind === 0 ? hi >= p.spec.top : kind === 1 ? lo <= p.spec.bottom : true) && !((near) => this.shut(p, near, hi) || this.shut(p, near, lo))(this.nodeOf(p, q.u[k]!, q.v[k]!));
    this.fix(a, at);
    let next = 0;
    for (let j = 0; j < n; j++) {
      at[a] = lo + ((j + 0.5) * (hi - lo)) / n;
      if (j >= next) {
        const skip = this.leap(a, at, step, still);
        if (skip > 1) {
          run(at[a], step, -1, false);
          j += Math.min(skip, n - j) - 1;
          continue;
        }
        next = j + RUN / 2;
      }
      const gone = this.pass(at[a]);
      run(at[a], step, this.owner(at), !gone && this.vague);
    }
  }
  /** 축의 격자에서 가까운 마디 */
  private nodeOf({ spec }: Pair, u: number, v: number): number {
    return Math.round((v - spec.y0) / spec.dy) * spec.nx + Math.round((u - spec.x0) / spec.dx);
  }

  /** 토막 k에서 이 축이 맡을 가장 긴 살을 짐작해 from · to에 적고, 다시 깎을 점을 ask · of에 담는다(603차: trim의 고리에서 떼어 냈다) */
  private guess(a: Axis, q: Bars, k: number, stride: number, from: Float64Array, to: Float64Array, ask: Asked, of: number[]): void {
    const { tol } = this;
    const p = this.pairs.get(a)!;
    const [u, v, lo, hi] = [q.u[k]!, q.v[k]!, q.lo[k]!, q.hi[k]!];
    const near = this.nodeOf(p, u, v);
    // 가장 긴 토막의 길이와 끝: 맡을 것, 위아래가 맡을 얇은 것, 짐작이 갈리는 것
    const best = [0, 0, 0];
    const run = [0, 0, 0];
    const start = [NaN, NaN, NaN];
    const stop = [0, NaN, NaN];
    this.walk(a, q, k, stride, (w, step, who, vague) => {
      for (let m = 0; m < 3; m++) {
        const on = m === 2 ? vague : m ? who === 2 && a !== 2 && this.shut(p, near, w) : who === a;
        run[m] = on ? run[m]! + step : 0;
        if (!(run[m]! > best[m]! + step / 2)) continue;
        best[m] = run[m]!;
        stop[m] = w + step / 2;
        start[m] = w + step / 2 - run[m]!;
      }
    });
    const put = (w: number, m: number): void => {
      ask.put(a, u, v, w);
      of.push(k, m);
    };
    const mid = (lo + hi) / 2;
    const m = !best[0] && best[2] ? 2 : 0;
    from[k] = start[m]!;
    to[k] = stop[m]!;
    if (best[0] || best[2]) put((from[k]! + to[k]!) / 2, 0);
    const [low, high] = [Math.min(lo + tol, mid), Math.max(hi - tol, mid)];
    if (!this.near(along(a, u, v, low), a)) put(low, 1);
    if (!this.near(along(a, u, v, high), a)) put(high, 2);
    if (best[1]) put((start[1]! + stop[1]!) / 2, 3);
  }
  *trim(a: Axis, q: Bars): Generator<number> {
    const { tol } = this;
    const stride = this.stride(a);
    const ask = new Asked();
    /** 다시 깎을 점의 토막과 뜻: 0 = 짐작한 살의 가운데, 1 · 2 = 아래 끝 · 위 끝, 3 = 위아래의 셈에 넘길 것 */
    const of: number[] = [];
    const [lo, hi] = [q.lo.slice(), q.hi.slice()];
    const was = { ...q, lo, hi };
    const [from, to] = [new Float64Array(q.n).fill(NaN), new Float64Array(q.n)];
    for (let k = 0; k < q.n; k++) {
      if (a === 2 && !this.touched(q.u[k]!, q.v[k]!)) continue;
      q.lo[k] = NaN;
      this.guess(a, was, k, stride, from, to, ask, of);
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

  /** 토막 k에서 살이 있을 만한 길이를 len에 적고, 거기서 확인할 점 하나를 ask · of에 담는다(603차: weigh의 고리에서 떼어 냈다) */
  private lot(a: Axis, q: Bars, k: number, stride: number, len: Float64Array, some: Uint8Array, ask: Asked, of: number[]): void {
    const { tol } = this;
    const [u, v, lo, hi] = [q.u[k]!, q.v[k]!, q.lo[k]!, q.hi[k]!];
    if (a === 2 && !this.touched(u, v)) {
      len[k] = hi - lo;
      some[k] = hi - lo > tol / 2 || this.touched(u, v, true) ? 1 : 0;
      return;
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
    if (!all) return;
    len[k] = all;
    let t = ((0.5 + k * GOLD) % 1) * all;
    for (const [x, y] of parts) {
      if (t <= y - x) {
        ask.put(a, u, v, x + t);
        of.push(k);
        break;
      }
      t -= y - x;
    }
    if (of[of.length - 1] !== k) len[k] = 0;
  }
  *weigh(a: Axis, q: Bars, len: Float64Array, some: Uint8Array): Generator<number> {
    const stride = this.stride(a);
    const ask = new Asked();
    const of: number[] = [];
    for (let k = 0; k < q.n; k++) this.lot(a, q, k, stride, len, some, ask, of);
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
    const ask = new Asked();
    for (const k of on) for (let j = 0; j < n; j++) ask.put(a, q.u[k]!, q.v[k]!, q.lo[k]! + ((j + 0.5) * (q.hi[k]! - q.lo[k]!)) / n);
    let [run, best] = [0, 0];
    yield* this.each(ask, true, (i, at) => {
      const [k, j] = [on[Math.floor(i / n)]!, i % n];
      if (!j) [run, best, step[k]] = [0, 0, (q.hi[k]! - q.lo[k]!) / n];
      run = this.owner(at) === a ? run + 1 : 0;
      if (run <= best) return;
      best = run;
      [from[k], to[k]] = [q.lo[k]! + (j + 1 - run) * step[k]!, q.lo[k]! + (j + 1) * step[k]!];
    });
    const fine = new Asked();
    const kept = on.filter((k) => to[k]! > from[k]!);
    const M = 32;
    for (const k of kept) for (const w of [from[k]!, to[k]!]) for (let j = 0; j < M; j++) fine.put(a, q.u[k]!, q.v[k]!, w + ((j + 0.5) / M - 0.5) * step[k]!);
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
    const w = new Float64Array(q.n);
    const above = new Int8Array(q.n).fill(this.whole ? 0 : 1);
    for (let k = 0; k < q.n; k++) {
      const f = 0.5 + k * GOLD;
      w[k] = q.lo[k]! + (f - Math.floor(f)) * (q.hi[k]! - q.lo[k]!);
      xy[k * 2] = q.u[k]!;
      xy[k * 2 + 1] = q.v[k]!;
      len[k] = this.whole ? 0 : q.hi[k]! - q.lo[k]!;
    }
    const pts = new Points(p.spec, xy, q.n);
    if (this.whole)
      for (const _ of pointLayers(p.views[0].goal, pts, 0, 0, (i, z, up) => {
        const k = pts.order[i]!;
        len[k] = len[k]! + (up ? 1 : -1) * Math.max(q.lo[k]!, Math.min(q.hi[k]!, z));
        if (z > w[k]!) above[k]! += up ? 1 : -1;
      })) yield 0;
    const ask = new Asked();
    const of: number[] = [];
    for (let k = 0; k < q.n; k++) {
      // 통째로 뒤집힌 STL은 부호가 거꾸로고, 파고든 덩어리는 겹쳐 센다
      len[k] = Math.min(q.hi[k]! - q.lo[k]!, Math.abs(len[k]!));
      if (a !== 2 && above[k]) (ask.put(a, q.u[k]!, q.v[k]!, w[k]!), of.push(k));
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
    /** 600차: 살이 없는 구간이 있을 수 있는 점만 — 면이 위아래 하나씩뿐이면 그 사이에는 없다(마디마다 배열을 두면 큰 격자에서 수백 MB다) */
    const busy = function* (all: Points): Generator<number, number[]> {
      const [n, lo] = [new Uint8Array(all.count), new Float64Array(all.count).fill(Infinity)];
      for (const _ of pointLayers(goal, all, 0, 0, (i, z) => {
        n[i] = Math.min(9, n[i]! + 1);
        if (z < lo[i]!) lo[i] = z;
      })) yield 0.97;
      const out: number[] = [];
      n.forEach((v, i) => v && (v !== 2 || (!below && lo[i]! - spec.bottom > tol)) && out.push(i));
      return out;
    };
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
      const open = yield* busy(all);
      const few = new Points(spec, Float64Array.from(open.flatMap((i) => [all.x[i]!, all.y[i]!])), open.length);
      const gaps: [number, number][][] = [];
      (yield* gapsOf(few, 0, 0)).forEach((list, i) => (gaps[few.order[i]!] = list));
      gaps.forEach((list, k) => {
        const [x, y] = [all.x[open[k]!]!, all.y[open[k]!]!];
        for (const [z0, z1] of list) {
          const n = Math.min(8, Math.ceil((z1 - z0) / stride));
          const at = z1 - z0 > 3 * tol ? [z0 + tol, z1 - tol] : [(z0 + z1) / 2];
          for (let k = 0; k < n; k++) at.push(z0 + ((k + 0.5) * (z1 - z0)) / n);
          for (const z of at) q.push(x, y, z);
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
