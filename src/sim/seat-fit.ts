/**
 * 602차: 뒤집어 물린 부품이 놓였을 만한 자리 여럿에 프로그램의 토막들을 한꺼번에 대어 본다(순수 셈 — 자리를 고르는 것은 app/turn-hint.ts).
 *
 * 깎지 않는다. 길에서 고른 점마다 날의 아랫면을 목표 모양의 높이와 견준다: 바르게 놓인 프로그램의 날 끝은 목표 모양의 면에 닿아 지나가고, 틀리게 놓이면 파고들거나 뜬다.
 *
 * | 점에서 날의 아랫면이 | 어긋남(off) |
 * |---|---|
 * | 목표 모양에 닿음(가장 높은 데와의 차이가 허용치 안) | 0. 닿은 길(touch)로 센다 |
 * | 그 위로 뜸 | 그 높이. 부품 높이의 1/4이면 1이다 |
 * | 목표 모양을 파고듦 | 그 깊이의 두 배. 덜 깎은 황삭은 흔하지만 파고드는 것은 틀린 것이다 |
 * | 목표 모양이 없는 데에 있고 바로 옆에 벽이 있음(외곽을 따라 깎음) | 0. 닿은 길로는 세지 않는다 — 어느 높이로 지나도 같다 |
 * | 목표 모양이 없는 데에 있고 옆에도 없음 | 0.5 |
 *
 * 높이는 성긴 격자의 마디에서 읽는다. 날의 가장자리는 벽에 붙어 지나는 것이 보통이므로 한 칸 반 안쪽에서 보고, 면이 기울었으면 한 칸 사이의 높이 차만큼 너그럽게 본다.
 *
 * 일의 크기: 이동을 한 번 훑고(토막마다 많아야 2 × MANY점, 모두 2 × TOTAL점), 자리의 수(많아야 천쯤) × 점의 수 × 스물다섯 번 높이를 읽는다. 이동이 아무리 많아도 뒤의 것은 그대로다.
 */
import { applyAffine, ZERO3 } from '../affine';
import { gridFor, type GridSpec } from './grid';
import { WALL_SLOPE } from './mesh';
import { highest, runner, type ShapeInput, type ShapeOutput } from './shape';
import { kept, nodeHeights, turned, type Stl } from './target';
import { profileAt, type PreparedTool } from './tool';

/** 대어 볼 자리들 */
export interface SeatAsk {
  /** 토막마다 그 작업 좌표계의 원점(격자의 좌표) */
  zero: readonly (readonly number[])[];
  /** 자리마다 토막의 작업 좌표계 → 격자의 좌표(affine.ts 꼴 12개). 처음 것만 격자의 좌표에서 — 뒤집지 않고 그대로 깎는 것이다 */
  to: readonly Float64Array[];
  /** 소재의 윗면이 원점인데 소재를 모르면 부품이 얼마나 아래에 있는지 모른다. 이 번호의 자리는 가장 많은 길이 목표 모양에 닿을 만큼 내려서도 대어 본다(답의 뒤에 붙인다) */
  slide: readonly number[];
  /** 604차: 토막마다 고르는 점의 수(없으면 MANY). 옆으로 세운 자리까지 대면 자리가 네 배다 */
  most?: number;
}
/** 자리 · 토막마다 적는 수: 길의 길이, 어긋남(0~1) × 길이, 닿은 길, 파고든 길, 거의 닿거나(부품 높이의 1/40 안) 벽을 따라간 길, 604차: 그 가운데 벽만 따라간 길 */
export const FIT = 6;

/** 토막마다 고르는 점의 수(두 배를 넘으면 하나 걸러 버린다)와, 토막이 아주 많을 때 모두의 수 */
const MANY = 128;
const TOTAL = 4096;

/** 길을 따라 고르게 고른 점들 */
class Trail {
  readonly at: number[][] = [];
  private gap: number;
  private left = 0;
  private skip = 1;
  private spot = 0;
  constructor(gap: number, private readonly most: number) {
    this.gap = gap;
  }
  /** 점 하나(w = 맡은 길이) */
  private put(x: number, y: number, z: number, w: number, t: PreparedTool): void {
    this.at.push([x, y, z, w, this.tools.push(t) - 1]);
  }
  readonly tools: PreparedTool[] = [];
  add(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: PreparedTool): void {
    const L = Math.hypot(bx - ax, by - ay);
    // 곧게 내려간 것은 바닥의 점 하나. 길이 길어 점을 거르면 이것도 거른다
    if (L < 1e-9) {
      if (bz < az && this.spot++ % this.skip === 0) this.put(bx, by, bz, 2 * t.r * this.skip, t);
      return this.thin();
    }
    let s = this.gap - this.left;
    for (; s <= L; s += this.gap) {
      const f = s / L;
      this.put(ax + (bx - ax) * f, ay + (by - ay) * f, az + (bz - az) * f, this.gap, t);
      if (this.at.length > 2 * this.most) this.thin();
    }
    this.left = L - (s - this.gap);
  }
  private thin(): void {
    if (this.at.length <= 2 * this.most) return;
    for (let k = 0; k * 2 < this.at.length; k++) (this.at[k] = this.at[k * 2]!)[3]! *= 2;
    this.at.length = Math.ceil(this.at.length / 2);
    this.gap *= 2;
    this.skip *= 2;
  }
}

/** 604차: 한 축에서 본 목표 모양: 격자(그 축이 위)와 두 쪽에서 본 높이, 목표가 없는 데의 값, 가장 바깥 면의 높이 */
interface Face {
  spec: GridSpec;
  maps: readonly [Float32Array, Float32Array];
  none: readonly [number, number];
  outer: readonly [number, number];
}

/** 부품이 없는 데를 지나는 길의 어긋남 */
const AWAY = 0.5;
/** 둘레의 여덟 방향 */
const [COS, SIN] = [Math.cos, Math.sin].map((f) => Float64Array.from({ length: 8 }, (_, k) => f((k * Math.PI) / 4))) as [Float64Array, Float64Array];

/** 토막들(who)을 자리들(seats)에 대어 본다. 답의 fits는 자리마다 토막마다 FIT개씩 */
export function* fitSeats(input: ShapeInput, stl: Stl): Generator<number, ShapeOutput> {
  const { spec, tol, sides, who } = input;
  const ask = input.seats!;
  const { nx, ny, dx, dy, x0, y0 } = spec;
  const cell = Math.max(dx, dy);
  const parts = ask.zero.length;
  const most = Math.max(8, Math.min(ask.most ?? MANY, Math.floor(TOTAL / parts)));
  const trails = Array.from({ length: parts }, () => new Trail(cell, most));
  // 1. 이동을 한 번 훑어 점을 고른다
  const turns = runner(sides, tol, tol / 2);
  let part = 0;
  const cut = {
    spec,
    rapidTol: tol,
    paintRapid: false,
    stampSegment: (ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: PreparedTool, rapid?: boolean) => {
      const [, move] = turns.where();
      while (part < parts - 1 && move >= who![part]!) part++;
      if (!rapid && Number.isFinite(ax + ay + az + bx + by + bz)) trails[part]!.add(ax, ay, az, bx, by, bz, t);
      return { visited: 0, changed: 0, rapidDepth: 0 };
    },
    stampRegion: () => ({ visited: 0, changed: 0, rapidDepth: 0 }),
  };
  yield* turns.run(0, cut, 0.6);
  // 2. 목표 모양의 높이를 위에서, 아래에서(아래는 Z의 부호를 뒤집는다). 604차: 옆으로 세운 자리가 있으면 그 축의 두 쪽에서도
  const m = input.goal!.m;
  const goal = kept({ stl, m });
  /** 자리가 깎는 방향(격자의 좌표): 공구의 축과, 그 축의 −쪽에서인가 */
  const wayOf = (to: Float64Array): [number, boolean] => {
    const a = Math.abs(to[8]!) > 0.5 ? 2 : Math.abs(to[2]!) > 0.5 ? 0 : 1;
    return [a, to[a * 3 + 2]! < 0];
  };
  const min = [x0, y0, spec.bottom];
  const max = [x0 + (nx - 1) * dx, y0 + (ny - 1) * dy, spec.top];
  /** 축마다 본 목표 모양 */
  const faces: (Face | undefined)[] = [];
  const axes = [2, 0, 1].filter((a) => a === 2 || ask.to.some((to) => wayOf(to)[0] === a));
  for (const a of axes) {
    const own = a === 2 ? spec : gridFor({ min: [0, 1, 2].map((k) => min[(a + 1 + k) % 3]!), max: [0, 1, 2].map((k) => max[(a + 1 + k) % 3]!) }, Math.max(nx, ny) - 1);
    const maps = [new Float32Array(own.nx * own.ny), new Float32Array(own.nx * own.ny)] as const;
    for (const f of nodeHeights(turned(goal, a), own, 0, 0, maps[0], maps[1])) yield 0.6 + (0.2 * f) / axes.length;
    faces[a] = { spec: own, maps, none: [Math.fround(own.bottom), Math.fround(-own.top)], outer: maps.map(highest) as [number, number] };
  }
  // 3. 대어 본다
  const { slide } = ask;
  const out = new Float64Array((ask.to.length + slide.length) * parts * FIT);
  const drops = new Float64Array(slide.length);
  const p = [0, 0, 0];
  /** 603차: 날마다 높이를 읽을 자리들(가운데에서 떨어진 만큼)과 거기서 날 아랫면의 높이 */
  const feels = new Map<PreparedTool, { n: number; x: Float64Array; y: Float64Array; up: Float64Array }>();
  const feel = (t: PreparedTool): { n: number; x: Float64Array; y: Float64Array; up: Float64Array } => {
    const was = feels.get(t);
    if (was) return was;
    const rim = t.r - 1.5 * cell;
    const n = rim > 0 ? 17 : 1;
    const out = { n, x: new Float64Array(n), y: new Float64Array(n), up: new Float64Array(n).fill(profileAt(t, 0)) };
    for (let k = 1; k < n; k++) {
      const r = k > 8 ? rim : rim / 2;
      out.x[k] = r * COS[k & 7]!;
      out.y[k] = r * SIN[k & 7]!;
      out.up[k] = profileAt(t, r);
    }
    feels.set(t, out);
    return out;
  };
  /** 자리 to에서 drop만큼 내려(뒤집은 물림의 위아래로) 토막마다 셈해 o부터 적는다. gaps를 주면 점마다 닿으려면 내려야 하는 만큼과 맡은 길이를 담는다 */
  const lay = (to: Float64Array, own: boolean, drop: number, o: number, gaps?: [number, number][]): void => {
    const [axis, under] = wayOf(to);
    const { spec: g, maps, none: nones, outer } = faces[axis]!;
    const map = maps[under ? 1 : 0]!;
    const none = nones[under ? 1 : 0]!;
    const tall = g.top - g.bottom;
    const high = (x: number, y: number): number => {
      const u = Math.round((x - g.x0) / g.dx);
      const v = Math.round((y - g.y0) / g.dy);
      return u < 0 || v < 0 || u >= g.nx || v >= g.ny ? none : map[v * g.nx + u]!;
    };
    /** 높이 g에서 한 칸 옆까지의 비탈(벽 곁은 기운 면이 아니다) */
    const rise = (g: number, v: number): number => (v > none && Math.abs(v - g) < WALL_SLOPE * cell ? Math.abs(v - g) : 0);
    for (let k = 0; k < parts; k++, o += FIT) {
      const { at, tools } = trails[k]!;
      const zero = own ? ask.zero[k]! : ZERO3;
      for (const q of at) {
        const w = q[3]!;
        const t = tools[q[4]!]!;
        const { n: spots, x: ox, y: oy, up } = feel(t);
        applyAffine(to, [q[0]! - zero[0]!, q[1]! - zero[1]!, q[2]! - zero[2]!], p);
        const x = p[(axis + 1) % 3]!;
        const y = p[(axis + 2) % 3]!;
        const h = (under ? -p[axis]! : p[axis]!) + drop;
        // 날의 가운데와, 가장자리의 한 칸 반 안쪽과 그 반에서 가장 높이 솟은 데
        let top = -Infinity;
        let from = 0;
        for (let n = spots - 1; n >= 0; n--) {
          const g = high(x + ox[n]!, y + oy[n]!);
          const d = g - h - up[n]!;
          if (!(g > none && d > top)) continue;
          top = d;
          from = n;
        }
        const [sx, sy] = [x + ox[from]!, y + oy[from]!];
        const sg = high(sx, sy);
        out[o]! += w;
        if (top === -Infinity) {
          let wall = false;
          for (let n = 0; n < 8 && !wall; n++) wall = high(x + (t.r + 1.5 * cell) * COS[n]!, y + (t.r + 1.5 * cell) * SIN[n]!) > Math.max(none, h);
          if (wall) (out[o + 4]! += w), (out[o + 5]! += w);
          else out[o + 1]! += w * AWAY;
          continue;
        }
        // 깊이가 하나인 길은 어떤 평평한 면에도 그만큼 내리면 닿으므로, 움푹한 면에 닿는 것만 센다
        if (k && top > 2 * tol && top < tall / 3 && sg < outer[under ? 1 : 0] - 2 * tol) gaps?.push([top, w]);
        const off = Math.max(0, Math.abs(top) - Math.min(cell, Math.max(rise(sg, high(sx + cell, sy)), rise(sg, high(sx, sy + cell)))));
        if (off <= 2 * tol + tall / 40) out[o + 4]! += w;
        if (off <= 2 * tol) out[o + 2]! += w;
        else if (top > 0) (out[o + 3]! += w), (out[o + 1]! += w * Math.min(1, (8 * off) / tall));
        else out[o + 1]! += w * Math.min(1, (4 * off) / tall);
      }
    }
  };
  for (const [i, to] of ask.to.entries()) {
    const s = slide.indexOf(i);
    const gaps: [number, number][] = [];
    lay(to, i > 0, 0, i * parts * FIT, s < 0 ? undefined : gaps);
    if (gaps.length) {
      drops[s] = common(gaps, 2 * tol);
      lay(to, true, drops[s]!, (ask.to.length + s) * parts * FIT);
    }
    yield 0.8 + (0.2 * (i + 1)) / ask.to.length;
  }
  return { grid: null, result: { places: [], more: 0, less: 0, identical: false, rapid: [], nodes: nx * ny, probes: 0, rest: 0, fits: out, drops } };
}

/** 폭 wide 안에 드는 길이가 가장 긴 값(그 가운데의 무게 중심) */
function common(list: [number, number][], wide: number): number {
  list.sort((a, b) => a[0] - b[0]);
  let [best, most, from, sum] = [0, 0, 0, 0];
  for (const [to, [v, w]] of list.entries()) {
    sum += w;
    while (list[from]![0] < v - wide) sum -= list[from++]![1];
    if (sum <= most) continue;
    most = sum;
    best = list.slice(from, to + 1).reduce((n, x) => n + x[0] * x[1], 0) / sum;
  }
  return best;
}
