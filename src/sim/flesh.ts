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
 * 일의 크기: 닿은 마디마다 다른 면의 수 × 그 기둥이 지나는 칸 수. 급속은 그 마디를 깎고, 자루 · 홀더는 살이 남은 것을 보았으면 다른 면이 더 깎을 때까지 다시 묻지 않는다(grid.ts left).
 * 다른 면을 깎는 일은 소재 가까이 내려온 급속이나 몸통이 있을 때만 한다(engine.ts near). 기억은 다른 면마다 마디 하나에 5바이트, 자루 · 홀더가 닿으면 고른 면의 마디 하나에 12바이트.
 */
import { invertAffine } from '../affine';
import { faceFrame } from '../faces';
import type { NcFaces } from '../model';
import { SimEngine, type SimEngineOptions, type SimMoves } from './engine';
import { faceFlags } from './face';
import { HeightGrid, gridFor, type GridSpec } from './grid';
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
export interface FaceCut {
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

export class CutFlesh implements Flesh {
  private lines: Line[] | null = null;
  /** 묻는 면의 좌표 → 화면 */
  private readonly out: Float64Array;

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

  top(x: number, y: number, z: number, h: number): number {
    let hi = h;
    let lo = z;
    const { box, out, eps } = this;
    for (let k = 0; box && k < 3; k++) {
      // 화면의 축 k에서 a + b · w
      const b = out[k * 3 + 2]!;
      const a = out[k * 3]! * x + out[k * 3 + 1]! * y + out[9 + k]!;
      if (Math.abs(b) < 1e-9) {
        // 겉면을 스치기만 하는 것은 닿은 것이 아니다
        if (a < box.min[k]! + eps || a > box.max[k]! - eps) return z;
        continue;
      }
      const [p, q] = [(box.min[k]! - a) / b, (box.max[k]! - a) / b];
      hi = Math.min(hi, Math.max(p, q));
      lo = Math.max(lo, Math.min(p, q));
    }
    if (hi <= lo) return z;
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

  /** 높이 hi에서 내려가며 이 면이 비우지 않은 첫 자리(lo까지 다 비웠으면 lo) */
  private drop({ cut, m }: Line, x: number, y: number, lo: number, hi: number): number {
    const { nx, ny } = cut.spec;
    const { h } = cut.grid;
    const u0 = m[0]! * x + m[1]! * y + m[9]!;
    const v0 = m[3]! * x + m[4]! * y + m[10]!;
    const w0 = m[6]! * x + m[7]! * y + m[11]!;
    const [gu, gv, gw] = [m[2]!, m[5]!, m[8]!];
    let w = hi;
    while (w > lo) {
      const u = u0 + gu * w;
      const v = v0 + gv * w;
      const i0 = Math.max(0, Math.min(nx - 2, Math.floor(u - LEAN)));
      const i1 = Math.max(1, Math.min(nx - 1, Math.floor(u + LEAN) + 1));
      const j0 = Math.max(0, Math.min(ny - 2, Math.floor(v - LEAN)));
      const j1 = Math.max(1, Math.min(ny - 1, Math.floor(v + LEAN) + 1));
      let least = Infinity;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) least = Math.min(least, h[j * nx + i]!);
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
