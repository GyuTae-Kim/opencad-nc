/**
 * 611차: 그때까지 어느 면에서든 깎인 소재에 닿는가(순수 셈 — 워커와 시험이 쓴다).
 *
 * 급속 · 자루 · 홀더가 닿는지는 면마다의 높이 지도(grid.ts)가 본다. 다른 면에서 이미 걷어 낸 살은 그 지도에 그대로 남아 있으므로, 닿은 마디마다 그 기둥의 살이 정말 남았는지 다른 면들의 지도에 물어
 * 남은 살의 가장 높은 데로 낮춘다. 다른 면의 지도는 그 이동의 앞까지만 깎은 것이다 — 뒤에 깎을 살은 아직 있다.
 *
 * | 정한 것 | 까닭 |
 * |---|---|
 * | 소재 상자(공작물의 좌표) 밖은 살이 아니다 | 면 하나의 자동 소재는 그 면에서 본 절삭 범위라 다른 면이 들어오는 길까지 담는다 |
 * | 다른 면의 벽은 그 면의 칸 하나만큼 더 깎인 것으로 본다(그 칸의 네 마디 가운데 가장 낮은 높이) | 벽은 칸 하나 안에서 비스듬하다. 꼭 맞게 깎인 홈을 지나는 급속을 닿았다고 하지 않게 |
 *
 * 그래서 다른 면이 깎은 데 곁에서는 칸 하나보다 얕게 닿는 것을 놓칠 수 있고, 깊이도 그만큼 얕게 나온다.
 *
 * 612차: 한꺼번에 깎는 양(load.ts)도 여기서 묻는다: 낮아진 마디의 기둥에서 두 높이 사이에 남은 살의 길이(left). 닿음과 달리 벽을 어느 쪽으로도 밀지 않는다 —
 * 다른 면의 마디는 저마다 둘레 반 칸씩의 높이다(load.ts가 그 면의 부피를 재는 것과 같은 뜻이라, 면마다 잰 부피를 더하면 합친 모양에서 없어진 부피가 된다). 벽이 칸의 반까지 어긋나 있으므로
 * 절입을 잴 때는 닿음처럼 벽 곁의 칸 하나를 빈 것으로 보아 길게 사라지는 데는 뺀다(sure): 다른 면이 벽을 끝낸 자리를 꼭 맞게 지나는 날이 온 높이를 깎는다고 하지 않게.
 * 살의 길이를 묻는 덩어리는 다른 면이 비운 데나 소재의 겉이 있는 것뿐이고(survey), 비우지 않은 덩어리(grid.ts least)는 통째로 건너뛴다.
 *
 * 일의 크기: 닿은 마디마다 다른 면의 수 × 그 기둥이 지나는 칸 수. 급속은 그 마디를 깎고, 자루 · 홀더는 살이 남은 것을 보았으면 다른 면이 더 깎을 때까지 다시 묻지 않는다(grid.ts left).
 * 다른 면을 깎는 일은 소재 가까이 내려온 급속이나 몸통(깎는 양을 재는 동안에는 날도)이 있을 때만 한다(engine.ts near). 깎는 양은 낮아진 마디마다 비운 데가 있을 수 있는 다른 면의 수 × 낮아진 높이가 지나는 칸 수이고,
 * 벽 곁의 칸까지 보는 것(sure)은 여덟에 하나인 고른 마디뿐이다. 기억은 다른 면마다 마디 하나에 5바이트, 자루 · 홀더가 닿으면 고른 면의 마디 하나에 12바이트.
 */
import { invertAffine } from '../affine';
import { faceFrame } from '../faces';
import type { NcFaces } from '../model';
import { SimEngine, type SimEngineOptions, type SimMoves } from './engine';
import { faceFlags } from './face';
import { BLOCK, HeightGrid, gridFor, type GridSpec } from './grid';
import type { SimOthers } from './protocol';
import type { SimBox } from './setup';
import type { PreparedTool } from './tool';

/** 그때까지 깎인 소재(engine.ts · grid.ts가 묻는다). 좌표는 묻는 면의 것 */
export interface Flesh {
  /** 다른 면들을 이동 i 앞까지 깎는다. 시간이 다 되면 거짓(다시 부르면 이어 간다) */
  upTo(i: number, budgetMs: number, now: () => number): boolean;
  /** 다른 면들이 더 깎으면 커지는 수 */
  age(): number;
  /** (x, y)의 기둥에서 높이 z와 h 사이에 남은 살의 가장 높은 데. 남은 것이 없으면 z */
  top(x: number, y: number, z: number, h: number): number;
}

/** 면 하나를 깎는 자리: 화면 → 그 면의 좌표(행 우선 3 × 3 + 옮기기), 소재 상자가 차지하는 높이, 가장 큰 칸, 격자와 엔진 */
interface FaceCut {
  id: number;
  R: ArrayLike<number>;
  low: number;
  high: number;
  size: number;
  spec: GridSpec;
  grid: HeightGrid;
  engine: SimEngine;
}

interface FaceCutInput {
  /** flags는 해석기의 것 그대로(면마다 여기서 가른다), back · doubt는 쓰지 않는다 */
  moves: SimMoves;
  faces: NcFaces;
  /** 소재 상자(공작물의 좌표 = 화면의 좌표) */
  box: SimBox;
  /** 바란 칸의 크기 */
  cell: number;
}

const mul = (m: ArrayLike<number>, k: number, x: number, y: number, z: number): number => m[k * 3]! * x + m[k * 3 + 1]! * y + m[k * 3 + 2]! * z;

/**
 * 면 하나를 깎을 격자와 엔진. 격자는 공구의 방향만으로 놓는다(X는 수평, 원점은 화면의 원점): 면의 틀은 처음 만난 평면의 것이라, 같은 쪽의 평면이 여럿이면 깎는 차례에 따라 격자가 달라진다.
 * 깎지 않은 마디는 소재보다 한 칸 높이 둔다. opts = 마디 수에 따른 엔진의 값
 */
export function faceCut({ moves, faces, box, cell }: FaceCutInput, id: number, toolOf: (tool: number) => PreparedTool, opts: (nodes: number) => SimEngineOptions): FaceCut {
  const back = faces.list[id]!.frame ? invertAffine(faceFrame(faces.list[id]!.dir, [0, 0, 0])) : null;
  const R = back ?? Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const mid = box.min.map((v, k) => (v + box.max[k]!) / 2) as [number, number, number];
  const half = box.max.map((v, k) => v - mid[k]!);
  // 상자의 가운데와 반의 크기를 면의 좌표로
  const c = [0, 1, 2].map((k) => mul(R, k, ...mid) + R[9 + k]!);
  const e = [0, 1, 2].map((k) => Math.abs(R[k * 3]!) * half[0]! + Math.abs(R[k * 3 + 1]!) * half[1]! + Math.abs(R[k * 3 + 2]!) * half[2]!);
  const [low, high] = [c[2]! - e[2]!, c[2]! + e[2]!];
  const spec = gridFor({ min: [c[0]! - e[0]!, c[1]! - e[1]!, low], max: [c[0]! + e[0]!, c[1]! + e[1]!, high] }, (2 * Math.max(e[0]!, e[1]!)) / cell);
  const size = Math.max(spec.dx, spec.dy);
  const grid = new HeightGrid({ ...spec, top: high + size, bottom: low - size });
  const engine = new SimEngine({ ...moves, flags: faceFlags(moves.flags, faces, moves.count, (k) => k === id), back: back ?? undefined, doubt: undefined }, grid, toolOf, opts(spec.nx * spec.ny));
  return { id, R, low, high, size, spec, grid, engine };
}

/** 벽에 붙은 자리는 이만큼(칸) 옆의 칸도 본다: 원호를 나눈 선분은 칸의 1/4까지 안쪽을 지난다 */
const LEAN = 0.25;

/** 기둥 하나를 다른 면의 격자에서 본 것: 칸으로 센 자리 U · V와 높이 W가 묻는 면의 (x, y, w)에 곧게 바뀐다 */
interface Line {
  cut: FaceCut;
  m: Float64Array;
}

/** survey의 답 */
export const WHOLE = 0;
const SKIN = 1;
export const MIXED = 2;
export const EMPTY = 3;
const blockOf = (v: number, n: number): number => Math.floor(Math.max(0, Math.min(n - 1, v)) / BLOCK);

export class CutFlesh implements Flesh {
  private lines: Line[] | null = null;
  /** 묻는 면의 좌표 → 화면 */
  private readonly out: Float64Array;
  /** clip이 남긴 높이의 범위 */
  private lo = 0;
  private hi = 0;
  /** left가 남긴 살의 토막(위에서부터 count개)과, 다음 면으로 넘길 자리 */
  count = 0;
  upper = new Float64Array(16);
  lower = new Float64Array(16);
  private upper2 = new Float64Array(16);
  private lower2 = new Float64Array(16);
  /** survey한 네모에서 비운 데가 있을 수 있는 다른 면들 */
  private near: Line[] = [];
  /** 소재의 겉에 꼭 놓인 기둥은 살이다(좌표의 끝자리) */
  private readonly slack: number;

  /**
   * self = 화면 → 묻는 면의 좌표(null = 그대로), box = 살이 있는 상자(null = 묻는 면의 격자가 정한 대로), eps = 닿음으로 보지 않는 깊이,
   * others = 다른 면들(처음 물을 때 만든다), first = 다른 면이 처음 깎는 이동(null = 부르는 쪽이 모든 면을 프로그램의 차례로 깎는다)
   */
  constructor(
    self: ArrayLike<number> | null,
    private readonly box: SimBox | null,
    private readonly eps: number,
    private readonly others: () => readonly FaceCut[],
    private readonly first: number | null,
  ) {
    const r = self ?? [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
    this.out = Float64Array.from([r[0]!, r[3]!, r[6]!, r[1]!, r[4]!, r[7]!, r[2]!, r[5]!, r[8]!, 0, 0, 0]);
    for (let k = 0; k < 3; k++) this.out[9 + k] = -mul(this.out, k, r[9]!, r[10]!, r[11]!);
    this.slack = -1e-9 * (box ? [...box.min, ...box.max] : []).reduce((n, v) => Math.max(n, Math.abs(v)), 1);
  }

  /** 612차: 다른 면들의 가장 큰 칸(아직 깎지 않았으면 0) */
  grain(): number {
    let most = 0;
    for (const { cut } of this.lines ?? []) most = Math.max(most, cut.size);
    return most;
  }

  private seen(): Line[] {
    return (this.lines ??= this.others().map((cut) => {
      const { R, spec } = cut;
      const m = new Float64Array(12);
      const scale = [spec.dx, spec.dy, 1];
      const zero = [spec.x0, spec.y0, 0];
      for (let k = 0; k < 3; k++) {
        for (let e = 0; e < 3; e++) m[k * 3 + e] = (R[k * 3]! * this.out[e]! + R[k * 3 + 1]! * this.out[3 + e]! + R[k * 3 + 2]! * this.out[6 + e]!) / scale[k]!;
        m[9 + k] = (mul(R, k, this.out[9]!, this.out[10]!, this.out[11]!) + R[9 + k]! - zero[k]!) / scale[k]!;
      }
      return { cut, m };
    }));
  }

  upTo(i: number, budgetMs: number, now: () => number): boolean {
    if (this.first === null) return !!this.seen();
    // 한 번 깎기 시작했으면 되감을 때도 그 자리까지 되감는다
    if (!this.lines && i <= this.first) return true;
    const from = budgetMs === Infinity ? 0 : now();
    for (const { cut } of this.seen()) if (!cut.engine.advance({ move: i, frac: 0 }, budgetMs === Infinity ? budgetMs : Math.max(1, budgetMs - (now() - from)), now)) return false;
    return true;
  }

  age(): number {
    let sum = 0;
    for (const { cut } of this.lines ?? []) sum += cut.engine.work;
    return sum;
  }

  /** 기둥 (x, y)의 높이 z에서 h까지 가운데 소재 상자 안(lo · hi에). 없으면 거짓. eps = 옆 겉면에서 이만큼 안쪽부터 */
  private clip(x: number, y: number, z: number, h: number, eps: number): boolean {
    this.hi = h;
    this.lo = z;
    const { box, out } = this;
    for (let k = 0; box && k < 3; k++) {
      // 화면의 축 k에서 a + b · w
      const b = out[k * 3 + 2]!;
      const a = out[k * 3]! * x + out[k * 3 + 1]! * y + out[9 + k]!;
      if (Math.abs(b) < 1e-9) {
        if (a < box.min[k]! + eps || a > box.max[k]! - eps) return false;
        continue;
      }
      const p = (box.min[k]! - a) / b;
      const q = (box.max[k]! - a) / b;
      this.hi = Math.min(this.hi, Math.max(p, q));
      this.lo = Math.max(this.lo, Math.min(p, q));
    }
    return this.hi > this.lo;
  }

  top(x: number, y: number, z: number, h: number): number {
    // 겉면을 스치기만 하는 것은 닿은 것이 아니다
    if (!this.clip(x, y, z, h, this.eps)) return z;
    let { hi } = this;
    const { lo } = this;
    const lines = this.lines ?? [];
    // 한 면이 비운 데를 지나 다른 면이 비운 데로 들어갈 수 있으므로, 아무도 더 내리지 못할 때까지
    for (let still = 0, k = 0; lines.length && still < lines.length; k = (k + 1) % lines.length) {
      const next = this.drop(lines[k]!, x, y, lo, hi);
      still = next < hi ? 1 : still + 1;
      hi = next;
      if (hi <= lo) return z;
    }
    return hi;
  }

  /**
   * 612차: 네모 x0 … x1, y0 … y1의 기둥들에서 높이 z0 … z1이 WHOLE = 모두 살 · SKIN = 소재 상자의 겉에만 걸림 · MIXED = 다른 면이 비운 데가 있을 수 있음 · EMPTY = 모두 다른 면이 비웠음.
   * 다음 left와 sure는 이 네모 안의 기둥만 묻는다: 비운 데가 있을 수 있는 면만 near에 남긴다
   */
  survey(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): number {
    const { box, out, slack, near } = this;
    const lines = this.lines ?? [];
    near.length = 0;
    let state = WHOLE;
    /** 줄 m[e] x + m[e + 1] y + m[e + 2] z + m[f]의 가장 작은 값(side = 1)이나 가장 큰 값의 음수(side = -1) */
    const least = (m: ArrayLike<number>, e: number, f: number, side: number): number => {
      const [a, b, c] = [m[e]! * side, m[e + 1]! * side, m[e + 2]! * side];
      return a * (a > 0 ? x0 : x1) + b * (b > 0 ? y0 : y1) + c * (c > 0 ? z0 : z1) + m[f]! * side;
    };
    for (let k = 0; box && k < 3 && state === WHOLE; k++) if (least(out, k * 3, 9 + k, 1) < box.min[k]! + slack || -least(out, k * 3, 9 + k, -1) > box.max[k]! - slack) state = SKIN;
    for (const l of lines) {
      const { m } = l;
      const { nx, ny } = l.cut.spec;
      const { least: low, bmax } = l.cut.grid;
      const top = -least(m, 6, 11, -1);
      const bed = least(m, 6, 11, 1);
      const wide = Math.ceil(nx / BLOCK);
      const u0 = least(m, 0, 9, 1);
      const u1 = -least(m, 0, 9, -1);
      const v0 = least(m, 3, 10, 1);
      const v1 = -least(m, 3, 10, -1);
      let some = false;
      // 벽 곁의 칸(sure)까지 한 칸 넓게
      const [i0, i1] = [blockOf(u0 - 1, nx), blockOf(u1 + 1, nx)];
      const [j0, j1] = [blockOf(v0 - 1, ny), blockOf(v1 + 1, ny)];
      for (let j = j0; j <= j1 && !some; j++) for (let i = i0; i <= i1 && !some; i++) some = low[j * wide + i]! < top;
      if (!some) continue;
      near.push(l);
      state = MIXED;
      let all = true;
      for (let j = j0; j <= j1 && all; j++) for (let i = i0; i <= i1 && all; i++) all = bmax[j * wide + i]! < bed;
      if (all) return EMPTY;
    }
    return state;
  }

  /**
   * left에서, 다른 면의 벽 곁 칸 하나를 빈 것으로 보면 두 칸 넘게 이어서 사라지는 데를 뺀 것. 벽과 나란한 기둥은 온 길이가 벽의 어림일 수 있고(뺀다),
   * 벽이나 바닥을 가로지르는 기둥은 끝이 칸 하나쯤 어긋날 뿐이다(그대로 둔다)
   */
  sure(x: number, y: number, z: number, h: number): number {
    this.left(x, y, z, h);
    const list = Array.from({ length: this.count }, (_, k) => [this.lower[k]!, this.upper[k]!] as const);
    const near = 2 * this.grain();
    let sum = 0;
    for (const [a, b] of list) {
      sum += this.left(x, y, a, b, true);
      if (!this.count) continue;
      for (let k = 0; k <= this.count; k++) {
        const gap = (k ? this.lower[k - 1]! : b) - (k < this.count ? this.upper[k]! : a);
        if (gap <= near) sum += gap;
      }
    }
    return sum;
  }

  /** 612차: (survey한 네모 안) 기둥 (x, y)의 높이 z와 h 사이에 남은 살의 길이. 토막은 upper · lower에. thin = 다른 면의 벽 곁은 칸 하나만큼 빈 것으로 본다 */
  left(x: number, y: number, z: number, h: number, thin = false): number {
    this.count = 0;
    if (!this.clip(x, y, z, h, this.slack)) return 0;
    this.upper[0] = this.hi;
    this.lower[0] = this.lo;
    this.count = 1;
    for (const l of this.near) {
      this.carve(l, x, y, thin);
      if (!this.count) return 0;
    }
    let sum = 0;
    for (let k = 0; k < this.count; k++) sum += this.upper[k]! - this.lower[k]!;
    return sum;
  }

  /** 남은 토막들에서 이 면이 비운 데를 뺀다. 위에서 아래로, 이 면의 마디 하나(비우지 않은 덩어리면 통째)씩 지나간다 */
  private carve({ cut, m }: Line, x: number, y: number, thin: boolean): void {
    const { nx, ny } = cut.spec;
    const { h, least: low } = cut.grid;
    const wide = Math.ceil(nx / BLOCK);
    const top = Math.fround(cut.spec.top);
    const u0 = m[0]! * x + m[1]! * y + m[9]!;
    const v0 = m[3]! * x + m[4]! * y + m[10]!;
    const w0 = m[6]! * x + m[7]! * y + m[11]!;
    const [gu, gv, gw] = [m[2]!, m[5]!, m[8]!];
    // 내려가며 칸 줄이 바뀌는 쪽(1 = 줄이는 쪽, -1 = 늘리는 쪽, 0 = 나란함)
    const su = gu > 1e-9 ? 1 : gu < -1e-9 ? -1 : 0;
    const sv = gv > 1e-9 ? 1 : gv < -1e-9 ? -1 : 0;
    const flat = Math.abs(gw) < 1e-12;
    let n = 0;
    for (let k = 0; k < this.count; k++) {
      const lo = this.lower[k]!;
      let w = this.upper[k]!;
      /** 이어지는 살의 위 끝(살이 아니면 NaN) */
      let open = w;
      while (w > lo) {
        // 그 높이에서 어느 마디의 것인가(줄 사이에 꼭 놓였으면 가는 쪽)
        const i = Math.max(0, Math.min(nx - 1, su > 0 ? Math.ceil(u0 + gu * w + 0.5) - 1 : Math.floor(u0 + gu * w + 0.5)));
        const j = Math.max(0, Math.min(ny - 1, sv > 0 ? Math.ceil(v0 + gv * w + 0.5) - 1 : Math.floor(v0 + gv * w + 0.5)));
        const least = low[(j >> 3) * wide + (i >> 3)]!;
        // 먼저 덩어리를 벗어나는 데까지 보고, 비운 데가 있을 수 있으면 마디를 벗어나는 데까지
        let next = lo;
        let floor = Infinity;
        for (let size = BLOCK - 1; ; size = 0) {
          next = lo;
          const [a, b] = [su > 0 ? i & ~size : i | size, sv > 0 ? j & ~size : j | size];
          if (su > 0 ? a > 0 : su && a < nx - 1) next = Math.max(next, (a - 0.5 * su - u0) / gu);
          if (sv > 0 ? b > 0 : sv && b < ny - 1) next = Math.max(next, (b - 0.5 * sv - v0) / gv);
          // 셈의 끝자리에서 같은 자리에 머물지 않게
          next = Math.max(lo, Math.min(next, w - 1e-12 * Math.max(1, Math.abs(w))));
          if (!size || (!thin && w0 + (gw > 0 ? gw * w : gw * next) <= least)) {
            if (!size) floor = thin ? this.lowest(cut, u0 + (gu * (w + next)) / 2, v0 + (gv * (w + next)) / 2) - this.eps : h[j * nx + i]!;
            break;
          }
        }
        if (floor >= top) floor = Infinity;
        // 이 마디의 기둥에서 빈 데는 높이가 floor보다 위인 쪽이다
        let p = next;
        let q = w;
        if (flat) p = w0 > floor ? p : q;
        else if (gw > 0) p = Math.max(p, (floor - w0) / gw);
        else q = Math.min(q, (floor - w0) / gw);
        if (q > p) {
          if (q < w && Number.isNaN(open)) open = w;
          if (open > q) n = this.put(n, q, open);
          open = p > next ? p : NaN;
        } else if (Number.isNaN(open)) open = w;
        w = next;
      }
      if (open > lo) n = this.put(n, lo, open);
    }
    this.count = n;
    [this.upper, this.upper2] = [this.upper2, this.upper];
    [this.lower, this.lower2] = [this.lower2, this.lower];
  }

  private put(n: number, a: number, b: number): number {
    if (n === this.upper2.length)
      for (const k of ['upper', 'lower', 'upper2', 'lower2'] as const) {
        const old = this[k];
        this[k] = new Float64Array(old.length * 2);
        this[k].set(old);
      }
    this.upper2[n] = b;
    this.lower2[n] = a;
    return n + 1;
  }

  /** 칸으로 센 자리 (u, v) 둘레 네 마디 가운데 가장 낮은 높이(벽에 붙은 자리는 옆 칸도) */
  private lowest(cut: FaceCut, u: number, v: number): number {
    const { nx, ny } = cut.spec;
    const { h } = cut.grid;
    const i0 = Math.max(0, Math.min(nx - 2, Math.floor(u - LEAN)));
    const i1 = Math.max(1, Math.min(nx - 1, Math.floor(u + LEAN) + 1));
    const j0 = Math.max(0, Math.min(ny - 2, Math.floor(v - LEAN)));
    const j1 = Math.max(1, Math.min(ny - 1, Math.floor(v + LEAN) + 1));
    let least = Infinity;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) least = Math.min(least, h[j * nx + i]!);
    return least;
  }

  /** 높이 hi에서 내려가며 이 면이 비우지 않은 첫 자리(lo까지 다 비웠으면 lo) */
  private drop({ cut, m }: Line, x: number, y: number, lo: number, hi: number): number {
    const u0 = m[0]! * x + m[1]! * y + m[9]!;
    const v0 = m[3]! * x + m[4]! * y + m[10]!;
    const w0 = m[6]! * x + m[7]! * y + m[11]!;
    const [gu, gv, gw] = [m[2]!, m[5]!, m[8]!];
    let w = hi;
    while (w > lo) {
      const u = u0 + gu * w;
      const v = v0 + gv * w;
      const least = this.lowest(cut, u, v);
      if (!(w0 + gw * w > least - this.eps)) return w;
      // 다음 칸으로 넘어가는 높이까지 내려간다
      let next = lo;
      if (Math.abs(gu) > 1e-9) next = Math.max(next, ((gu > 0 ? Math.ceil(u) - 1 : Math.floor(u) + 1) - u0) / gu);
      if (Math.abs(gv) > 1e-9) next = Math.max(next, ((gv > 0 ? Math.ceil(v) - 1 : Math.floor(v) + 1) - v0) / gv);
      if (gw > 1e-9) {
        const stop = (least - this.eps - w0) / gw;
        if (stop > next) return Math.min(w, (least - w0) / gw);
      }
      // 셈의 끝자리에서 같은 칸에 머물지 않게
      w = Math.min(next, w - 1e-9 * Math.max(1, Math.abs(w)));
    }
    return lo;
  }
}

/** 고른 면이 다른 면들에서 깎인 살을 묻는 것(runner.ts, 635차: bite.ts). bytes = 다른 면들의 저장점에 쓸 메모리 */
export function fleshOf(moves: SimMoves, others: SimOthers, toolOf: (n: number) => PreparedTool, eps: number, bytes: number): CutFlesh {
  const own = { ...moves, flags: others.flags };
  // 저장점은 고른 면이 쓰는 기억의 넷에 하나까지
  const room = bytes / 4 / others.ids.length;
  // 다른 면의 자루 · 홀더가 닿는지는 그 면을 볼 때 본다
  const bare = new Map<PreparedTool, PreparedTool>();
  const tool = (n: number): PreparedTool => {
    const t = toolOf(n);
    let b = bare.get(t);
    if (!b) bare.set(t, (b = { ...t, bodies: undefined }));
    return b;
  };
  const cut = (id: number): FaceCut => faceCut({ ...others, moves: own }, id, tool, (k) => (room >= k * 5 ? { maxCheckpoints: Math.min(16, Math.floor(room / (k * 5))) } : { checkpointWork: Infinity }));
  return new CutFlesh(moves.back ?? null, others.clip ? others.box : null, eps, () => others.ids.map(cut), others.first);
}
