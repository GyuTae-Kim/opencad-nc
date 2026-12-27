/**
 * 637차: 어느 점을 어느 이동이 쓸고 갔나 — 자리마다의 칸에 이동을 적어 두고 묻는다(순수 셈 — gauge-mill.ts의 남는 벽과 바닥, finish-mill.ts의 남는 면이 쓴다. 636차 gauge-mill.ts에서 떼어 냄).
 *
 * 공구는 똑바로 서 있다. 점에서 길까지의 X · Y 거리가 그 높이의 날보다 가까우면 쓸린 것이다.
 * 일의 양: 칸을 채우는 데 이동의 수 × 지나는 칸(모두 몇백만 안), 물을 때마다 그 칸에 든 이동의 수.
 */
import { MOVE_ARC } from './model';
import { STEP } from './place';
import { diaAt } from './sim/cond';
import type { PreparedTool } from './sim/tool';

interface SweptMoves {
  count: number;
  kind: ArrayLike<number>;
  points: Float64Array;
  arc: ArrayLike<number>;
  tool: ArrayLike<number>;
  flags: ArrayLike<number>;
}
interface SweptArcs {
  center: Float64Array;
  plane: ArrayLike<number>;
  sweep: Float64Array;
}
interface Swept {
  /** 보는 이동(도는 차례) */
  cuts: number[];
  /** 이동마다 가장 낮은 Z */
  lowest: Float64Array;
  /** 점에서 이동까지의 X · Y 거리와 그 자리의 Z */
  near(i: number, x: number, y: number): [far: number, z: number];
  /** 이동 i가 높이 z의 그 점을 쓸고 갔나. 두 길이 맞닿기만 한 선은 남는 살이 아니다(eps의 반) */
  hits(i: number, x: number, y: number, z: number): boolean;
  /** 그 점의 칸에 든 이동(도는 차례) */
  at(x: number, y: number): readonly number[];
  /** 높이 z의 그 점을 쓸고 간 이동이 있나 */
  swept(x: number, y: number, z: number): boolean;
}

/** take = 볼 이동인가(깎는 이동의 차례로 한 번씩 묻는다) */
export function* sweptOf(m: SweptMoves, arcs: SweptArcs, shapeOf: (tool: number) => PreparedTool | null, eps: number, take: (i: number) => boolean): Generator<void, Swept> {
  const p = (i: number, a: number): number => m.points[i * 3 + a]!;
  const cuts: number[] = [];
  const lowest = new Float64Array(m.count);
  let [wide, long] = [0, 0];
  const [lo, hi] = [[Infinity, Infinity], [-Infinity, -Infinity]];
  for (let i = 0; i < m.count; i++) {
    if (i % STEP === STEP - 1) yield;
    if (!take(i)) continue;
    const s = shapeOf(m.tool[i]!);
    if (!s) continue;
    cuts.push(i);
    lowest[i] = Math.min(p(i, 2), p(i, 5));
    wide = Math.max(wide, s.r);
    const b = boxOf(i);
    long += Math.max(b[2] - b[0], b[3] - b[1]);
    for (const a of [0, 1]) [lo[a], hi[a]] = [Math.min(lo[a]!, b[a]! - s.r), Math.max(hi[a]!, b[a + 2]! + s.r)];
  }
  // ── 자리마다 지나간 이동(칸) ──
  const extent = cuts.length ? Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, 1e-6) : 1;
  // 칸에 적는 수를 모두 더해 몇백만 안에 둔다: 긴 길이 아주 많으면 칸을 키운다
  const size = Math.max(extent / 400, wide, long / 1e6);
  const [nx, ny] = [0, 1].map((a) => (cuts.length ? Math.floor((hi[a]! - lo[a]!) / size) + 1 : 1)) as [number, number];
  const cells: number[][] = Array.from({ length: nx * ny });
  for (let q = 0; q < cuts.length; q++) {
    if (q % STEP === STEP - 1) yield;
    const i = cuts[q]!;
    const r = shapeOf(m.tool[i]!)!.r;
    const b = boxOf(i);
    const slim = m.kind[i] !== MOVE_ARC;
    const [x0, y0, x1, y1] = [p(i, 0), p(i, 1), p(i, 3), p(i, 4)];
    for (let j = cellAt(b[1] - r, 1); j <= cellAt(b[3] + r, 1); j++) {
      let [a, e] = [b[0] - r, b[2] + r];
      if (slim && Math.abs(y1 - y0) > 1e-9) {
        // 이 줄의 칸들에 닿는 토막의 X만
        const t = [lo[1]! + j * size - r, lo[1]! + (j + 1) * size + r].map((y) => Math.min(1, Math.max(0, (y - y0) / (y1 - y0))));
        const [u, v] = t.map((w) => x0 + (x1 - x0) * w) as [number, number];
        [a, e] = [Math.min(u, v) - r, Math.max(u, v) + r];
      }
      for (let k = cellAt(a, 0); k <= cellAt(e, 0); k++) (cells[j * nx + k] ??= []).push(i);
    }
  }
  function cellAt(v: number, a: number): number {
    return Math.min((a ? ny : nx) - 1, Math.max(0, Math.floor((v - lo[a]!) / size)));
  }
  /** 이동의 X · Y 범위 */
  function boxOf(i: number): [number, number, number, number] {
    const [x0, y0, x1, y1] = [p(i, 0), p(i, 1), p(i, 3), p(i, 4)];
    const a = m.arc[i]!;
    if (m.kind[i] !== MOVE_ARC || a < 0 || arcs.plane[a]) return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
    const [cx, cy] = [arcs.center[a * 3]!, arcs.center[a * 3 + 1]!];
    const r = Math.max(Math.hypot(x0 - cx, y0 - cy), Math.hypot(x1 - cx, y1 - cy));
    return [cx - r, cy - r, cx + r, cy + r];
  }
  function near(i: number, x: number, y: number): [far: number, z: number] {
    const [x0, y0, z0, x1, y1, z1] = [0, 1, 2, 3, 4, 5].map((a) => p(i, a)) as [number, number, number, number, number, number];
    const a = m.arc[i]!;
    if (m.kind[i] === MOVE_ARC && a >= 0 && !arcs.plane[a]) {
      const [cx, cy, sweep] = [arcs.center[a * 3]!, arcs.center[a * 3 + 1]!, arcs.sweep[a]!];
      const [r0, r1] = [Math.hypot(x0 - cx, y0 - cy), Math.hypot(x1 - cx, y1 - cy)];
      const full = 2 * Math.PI;
      const start = Math.atan2(y0 - cy, x0 - cx);
      let turn = (Math.atan2(y - cy, x - cx) - start) * Math.sign(sweep);
      turn -= Math.floor(turn / full) * full;
      let best: [number, number] = [Infinity, 0];
      // 여러 바퀴면 바퀴마다. 가장 가까운 것 가운데 낮은 것
      for (let t = turn; t <= Math.abs(sweep) + 1e-9; t += full) {
        const w = t / Math.abs(sweep);
        const e: [number, number] = [Math.abs(Math.hypot(x - cx, y - cy) - (r0 + (r1 - r0) * w)), z0 + (z1 - z0) * w];
        if (e[0] < best[0] - 1e-12 || (e[0] < best[0] + 1e-12 && e[1] < best[1])) best = e;
      }
      for (const e of [[Math.hypot(x - x0, y - y0), z0], [Math.hypot(x - x1, y - y1), z1]] as const) if (e[0] < best[0]) best = [e[0], e[1]];
      return best;
    }
    const [dx, dy] = [x1 - x0, y1 - y0];
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-18) return [Math.hypot(x - x0, y - y0), Math.min(z0, z1)];
    const w = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / l2));
    return [Math.hypot(x - x0 - dx * w, y - y0 - dy * w), z0 + (z1 - z0) * w];
  }
  // 거리를 재기 앞에 높이로 거른다
  function hits(i: number, x: number, y: number, z: number): boolean {
    if (lowest[i]! >= z) return false;
    const s = shapeOf(m.tool[i]!)!;
    const [far, low] = near(i, x, y);
    return far < s.r + eps / 2 && low < z && far < diaAt(s, z - low) / 2 + eps / 2;
  }
  const at = (x: number, y: number): readonly number[] => (!cuts.length || x < lo[0]! || x > hi[0]! || y < lo[1]! || y > hi[1]! ? [] : (cells[cellAt(y, 1) * nx + cellAt(x, 0)] ?? []));
  let lately = -1;
  function swept(x: number, y: number, z: number): boolean {
    // 바로 앞에서 쓸고 간 이동이 이 점도 쓸었을 때가 많다
    if (lately >= 0 && hits(lately, x, y, z)) return true;
    for (const i of at(x, y)) {
      if (!hits(i, x, y, z)) continue;
      lately = i;
      return true;
    }
    return false;
  }
  return { cuts, lowest, near, hits, at, swept };
}
