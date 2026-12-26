/**
 * 618차: 이웃한 두 마디 사이에 남아 높이 지도에 보이지 않는 얇은 벽 — 이송이 허공을 지나는지 볼 때만 쓴다(air-mill.ts).
 *
 * 두 홈 사이에 0.3 mm를 남기면(칸이 0.7 mm) 양쪽 마디가 모두 낮아 빈 데로 보인다. 두 홈의 깊이가 같으면 높이에도 흔적이 없다.
 * 그래서 마디마다 마지막으로 낮춘 이동을 적어 두고, 이웃한 두 마디를 서로 다른 이동이 낮췄으면 그 두 이동의 날이 사이를 다 덮는지 셈한다.
 * 다 덮지 못한 자리는 「높이 top까지 살이 있을 수 있는 점」이고, 그 뒤에 지나간 날의 아랫면까지 낮아진다. 살은 돌아오지 않는다.
 *
 * 629차: 그 자리를 먼저 다른 깊이로 지나간 이동이 있으면 살은 그 날의 아랫면까지뿐이다. 마디마다 마지막 바로 앞에 낮춘 이동까지 본다.
 *
 * 벽이 정말 있는지는 확신하지 않는다: 마디를 낮추지 않은 이동이 이미 벽을 깎았을 수 있다. 그래서 이 점을 지나는 길은 「깎는지 모름」이다.
 *
 * 일의 양: 낮아진 덩어리마다 마디 64개를 한 번 견준다. 벽은 허공으로 보이는 길이 소재 윗면보다 낮게 지나는 덩어리에서만, 그 덩어리가 바뀐 뒤 한 번 찾는다.
 */
import { FLAG_MACHINE_EST, MOVE_ARC } from '../model';
import { eachChord, type SimMoves } from './engine';
import { toFacePoint } from './face';
import { BLOCK, type HeightGrid } from './grid';
import { profileAt, type PreparedTool } from './tool';

/** 마디보다 이만큼(재는 한계의 몇 배) 높지 않은 것은 벽이 아니다: 볼로 다듬은 바닥의 결 */
const RIB = 10;
/** 이보다 많이(라디안) 돌면 한 바퀴로 본다 */
const ROUND = 5.5;
/** 담아 두는 원호의 수 */
const KEEP = 256;

/** 점 넷: x, y, 살이 있을 수 있는 높이, 이음의 번호(마디 × 2 + 방향) */
type Walls = number[];
export const WALL = 4;

const NONE: Walls = [];

/** 날이 선분을 지나는 동안 (x, y)에서 가장 낮은 아랫면. 닿지 않으면 Infinity */
export function lowest(t: PreparedTool, ax: number, ay: number, az: number, bx: number, by: number, bz: number, x: number, y: number): number {
  const [dx, dy, dz] = [bx - ax, by - ay, bz - az];
  const [wx, wy] = [x - ax, y - ay];
  const l2 = dx * dx + dy * dy;
  const r2 = t.r * t.r * (1 + 1e-12);
  if (l2 < 1e-18) return wx * wx + wy * wy > r2 ? Infinity : Math.min(az, bz) + profileAt(t, Math.min(t.r, Math.hypot(wx, wy)));
  const kk = wx * dx + wy * dy;
  const q = Math.max(0, Math.min(1, kk / l2));
  const near = (wx - dx * q) ** 2 + (wy - dy * q) ** 2;
  if (near > r2) return Infinity;
  if (!dz) return az + profileAt(t, Math.min(t.r, Math.sqrt(near)));
  const w = Math.sqrt(Math.max(0, kk * kk - l2 * (wx * wx + wy * wy - r2)));
  let [a, b] = [Math.max(0, (kk - w) / l2), Math.min(1, (kk + w) / l2)];
  if (!t.code) return az + dz * (dz > 0 ? a : b);
  const at = (u: number): number => az + dz * u + profileAt(t, Math.min(t.r, Math.hypot(wx - dx * u, wy - dy * u)));
  for (let k = 0; k < 20; k++) {
    const [c, d] = [a + (b - a) / 3, b - (b - a) / 3];
    if (at(c) <= at(d)) b = d;
    else a = c;
  }
  return at((a + b) / 2);
}

export class ThinWalls {
  /** 마디마다 마지막으로 낮춘 이동과 그때의 높이 */
  private own: Int32Array | null = null;
  private was: Float32Array | null = null;
  /** 629차: 그 바로 앞에 낮춘 이동 */
  private prev: Int32Array | null = null;
  /** 덩어리마다 찾은 벽. fresh = 그 뒤로 바뀌지 않았다 */
  private readonly lists = new Map<number, Walls>();
  private readonly fresh: Uint8Array;
  private readonly wide: number;
  private readonly rib: number;
  /** 원호마다 나눈 선분(선분마다 여섯 수) */
  private readonly chords = new Map<number, Float64Array>();
  /** 하고 있는 이동이 낮춘 벽: 되감으면 되돌린다 */
  private undo: [Walls, number, number][] = [];

  constructor(
    private readonly moves: SimMoves,
    private readonly grid: HeightGrid,
    private readonly toolFor: (tool: number) => PreparedTool,
    tol: number,
  ) {
    const { nx, ny } = grid.spec;
    this.wide = Math.ceil(nx / BLOCK);
    this.fresh = new Uint8Array(this.wide * Math.ceil(ny / BLOCK));
    this.rib = RIB * tol;
    try {
      this.own = new Int32Array(nx * ny).fill(-1);
      this.prev = this.own.slice();
      this.was = grid.h.slice();
    } catch {
      // 적어 둘 기억이 없으면 벽을 찾지 않는다
      this.own = this.was = this.prev = null;
    }
  }

  /** 이동 i가 덩어리의 마디를 낮췄다 */
  lowered(bx: number, by: number, i: number): void {
    const { own, was, prev } = this;
    if (!own || !was) return;
    const { h, spec } = this.grid;
    const [i1, j1] = [Math.min(spec.nx, bx * BLOCK + BLOCK), Math.min(spec.ny, by * BLOCK + BLOCK)];
    for (let j = by * BLOCK; j < j1; j++)
      for (let k = j * spec.nx + bx * BLOCK, e = j * spec.nx + i1; k < e; k++)
        if (h[k]! < was[k]!) {
          was[k] = h[k]!;
          if (own[k] !== i) prev![k] = own[k]!;
          own[k] = i;
        }
    // 이음은 왼쪽 · 아래쪽 덩어리의 것이다
    const b = by * this.wide + bx;
    this.fresh[b] = 0;
    if (bx) this.fresh[b - 1] = 0;
    if (by) this.fresh[b - this.wide] = 0;
  }

  /** 덩어리의 벽들 */
  of(bx: number, by: number): Walls {
    const b = by * this.wide + bx;
    if (this.fresh[b]) return this.lists.get(b) ?? NONE;
    this.fresh[b] = 1;
    const old = this.lists.get(b);
    const list = this.find(bx, by);
    // 전에 낮춘 벽은 낮은 채다
    if (old) for (let k = 0; k < list.length; k += WALL) for (let o = 0; o < old.length; o += WALL) if (old[o + 3] === list[k + 3]) list[k + 2] = Math.min(list[k + 2]!, old[o + 2]!);
    if (list.length) this.lists.set(b, list);
    else this.lists.delete(b);
    return list;
  }

  /** 지나간 날의 아랫면까지 낮춘다 */
  lower(list: Walls, k: number, z: number): void {
    this.undo.push([list, k, list[k + 2]!]);
    list[k + 2] = z;
  }
  end(): void {
    this.undo.length = 0;
  }
  drop(): void {
    for (const [l, k, z] of this.undo.reverse()) l[k + 2] = z;
    this.undo = [];
  }

  private find(bx: number, by: number): Walls {
    const { own } = this;
    const out: Walls = [];
    if (!own) return out;
    const { spec, h } = this.grid;
    const { nx, ny } = spec;
    /** 이 덩어리를 돌아서 깎은 이동: 가운데에 칸보다 가는 기둥이 남을 수 있다 */
    const rings = new Set<number>();
    for (let j = by * BLOCK; j < Math.min(ny, by * BLOCK + BLOCK); j++)
      for (let i = bx * BLOCK; i < Math.min(nx, bx * BLOCK + BLOCK); i++) {
        const k = j * nx + i;
        const a = own[k]!;
        if (a < 0) continue;
        if (this.moves.kind[a] === MOVE_ARC && Math.abs(this.moves.arcSweep[this.moves.arc[a]!] ?? 0) > ROUND) rings.add(a);
        for (const way of [0, 1]) {
          if (way ? j + 1 >= ny : i + 1 >= nx) continue;
          const c = own[k + (way ? nx : 1)]!;
          // 곧은 이동 하나가 두 마디를 모두 낮췄으면 사이도 덮었다
          if (c < 0 || (a === c && this.moves.kind[a] !== MOVE_ARC)) continue;
          const [x, y] = [spec.x0 + i * spec.dx, spec.y0 + j * spec.dy];
          this.peak(a, c, x, y, way ? 0 : spec.dx, way ? spec.dy : 0, Math.max(h[k]!, h[k + (way ? nx : 1)]!) + this.rib, k * 2 + way, out);
        }
      }
    for (const a of rings) {
      const l = this.split(a);
      let [x, y] = [0, 0];
      for (let k = 0; k < l.length; k += 6) [x, y] = [x + (l[k]! * 6) / l.length, y + (l[k + 1]! * 6) / l.length];
      const [i, j] = [Math.floor((x - spec.x0) / spec.dx), Math.floor((y - spec.y0) / spec.dy)];
      if (i >> 3 !== bx || j >> 3 !== by || i + 1 >= nx || j + 1 >= ny) continue;
      let [base, z] = [-Infinity, spec.top];
      for (const k of [j * nx + i, j * nx + i + 1, (j + 1) * nx + i, (j + 1) * nx + i + 1]) {
        base = Math.max(base, h[k]!);
        // 다른 이동이 가운데를 깎았으면 기둥이 없다
        z = own[k]! < 0 ? -Infinity : Math.min(z, this.floor(own[k]!, x, y), this.prev![k]! < 0 ? Infinity : this.floor(this.prev![k]!, x, y));
      }
      if (z > base + this.rib) out.push(x, y, z, -1 - a);
    }
    return out;
  }

  /**
   * 두 마디(비율 0과 1) 사이에서 이동 a와 c가 덮고 남은 가장 높은 데가 base보다 높으면 담는다.
   * 같은 깊이를 먼저 판 이동이 마디의 임자라, 뒤에 그 사이를 덮고 지나간 이동은 둘레의 마디(2칸 안)에서 찾는다.
   */
  private peak(a: number, c: number, x: number, y: number, dx: number, dy: number, base: number, key: number, out: Walls): void {
    const { top } = this.grid.spec;
    const on = (o: number, q: number): number => this.floor(o, x + dx * q, y + dy * q);
    if (a === c) {
      for (const q of [0.5, 0.25, 0.75]) {
        const z = Math.min(top, on(a, q));
        if (!(z > base)) continue;
        const [o, most] = this.other(key, base, (i) => on(i, q));
        if (o < 0) return void out.push(x + dx * q, y + dy * q, Math.min(z, most), key);
      }
      return;
    }
    // 한 이동이 다른 쪽 마디까지 그만큼 낮게 덮으면 사이에 남은 것이 없다
    if (on(a, 1) <= base || on(c, 0) <= base) return;
    const jobs: [number, number, number, number, number][] = [[a, c, 0, 1, 0]];
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const [p, r, f, g, deep] = job;
      let [lo, hi, best, at] = [f, g, base, -1];
      for (let k = 0; k < 9; k++) {
        const q = (lo + hi) / 2;
        const [u, v] = [on(p, q), on(r, q)];
        const z = Math.min(top, u, v);
        if (z > best) [best, at] = [z, q];
        if (u === Infinity && v === Infinity) break;
        if (u <= v) lo = q;
        else hi = q;
      }
      if (at < 0) continue;
      const [o, most] = this.other(key, base, (i) => on(i, at));
      if (o < 0 || deep >= 3) return void out.push(x + dx * at, y + dy * at, o < 0 ? Math.min(best, most) : best, key);
      jobs.push([p, o, f, at, deep + 1], [o, r, at, g, deep + 1]);
    }
  }

  /** 이음 둘레의 마디를 낮춘 이동 가운데 그 자리를 base까지 덮는 것(없으면 -1)과, 본 이동들의 가장 낮은 아랫면 */
  private other(key: number, base: number, on: (i: number) => number): [number, number] {
    const { nx, ny } = this.grid.spec;
    const k = key >> 1;
    const [i0, j0] = [k % nx, Math.floor(k / nx)];
    let most = Infinity;
    for (const list of [this.own!, this.prev!]) {
      let last = -1;
      for (let j = Math.max(0, j0 - 2); j <= Math.min(ny - 1, j0 + 3); j++)
        for (let i = Math.max(0, i0 - 2); i <= Math.min(nx - 1, i0 + 3); i++) {
          const o = list[j * nx + i]!;
          if (o < 0 || o === last) continue;
          const z = on(o);
          if (z <= base) return [o, z];
          most = Math.min(most, z);
          last = o;
        }
    }
    return [-1, most];
  }

  /** 이동 i가 지나는 동안 (x, y)에서 가장 낮은 날의 아랫면 */
  private floor(i: number, x: number, y: number): number {
    const m = this.moves;
    const t = this.toolFor(m.tool[i]!);
    const p = m.points;
    const o = i * 3;
    if (m.kind[i] !== MOVE_ARC && !m.back) return lowest(t, p[o]!, p[o + 1]!, p[o + 2]!, p[o + 3]!, p[o + 4]!, p[o + 5]!, x, y);
    const a = m.arc[i]!;
    if (!m.back && m.kind[i] === MOVE_ARC && !m.arcPlane[a] && Math.abs(p[o + 5]! - p[o + 2]!) < 1e-9) {
      // 수평의 원호는 꼭 맞게: 나눈 현은 안쪽으로 칸의 1/4까지 치우쳐 가는 기둥을 덮는다
      const [cx, cy, sweep] = [m.arcCenter[a * 3]!, m.arcCenter[a * 3 + 1]!, m.arcSweep[a]!];
      const turn = 2 * Math.PI;
      const from = (Math.atan2(y - cy, x - cx) - Math.atan2(p[o + 1]! - cy, p[o]! - cx)) * Math.sign(sweep);
      const on = ((from % turn) + turn) % turn <= Math.abs(sweep);
      const d = on ? Math.abs(Math.hypot(x - cx, y - cy) - Math.hypot(p[o]! - cx, p[o + 1]! - cy)) : Math.min(Math.hypot(x - p[o]!, y - p[o + 1]!), Math.hypot(x - p[o + 3]!, y - p[o + 4]!));
      return d > t.r * (1 + 1e-12) ? Infinity : p[o + 2]! + profileAt(t, Math.min(d, t.r));
    }
    const list = this.split(i);
    let z = Infinity;
    for (let k = 0; k < list.length; k += 6) {
      // 가운데에서 이보다 멀면 닿지 않는다
      const [ax, ay, bx, by] = [list[k]!, list[k + 1]!, list[k + 3]!, list[k + 4]!];
      if (Math.min(ax, bx) - t.r > x || Math.max(ax, bx) + t.r < x || Math.min(ay, by) - t.r > y || Math.max(ay, by) + t.r < y) continue;
      z = Math.min(z, lowest(t, ax, ay, list[k + 2]!, bx, by, list[k + 5]!, x, y));
    }
    return z;
  }

  private split(i: number): Float64Array {
    let l = this.chords.get(i);
    if (l) return l;
    const { spec } = this.grid;
    const { back, flags } = this.moves;
    const all: number[] = [];
    if (!(flags[i]! & FLAG_MACHINE_EST))
      eachChord(this.moves, i, 1, Math.min(spec.dx, spec.dy) / 4, (...s) => {
        if (back) for (const k of [0, 3]) toFacePoint(back, s[k]!, s[k + 1]!, s[k + 2]!, s, k);
        for (const v of s) all.push(v);
      });
    if (this.chords.size >= KEEP) this.chords.clear();
    this.chords.set(i, (l = Float64Array.from(all)));
    return l;
  }
}
