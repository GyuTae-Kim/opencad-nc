/**
 * 655차: 지은 나사 밀링을 다시 읽어, 공구의 가운데가 간 길이 넣은 나사인가(순수 셈). 하나라도 어긋나면 내지 않는다.
 * 길을 지은 셈(craft-thread.ts)의 반지름과 높이는 쓰지 않는다: 읽은 길의 점마다 나사의 식과 견준다.
 *
 * | 보는 것 | 어긋나면 |
 * |---|---|
 * | 공구의 옆이 골의 지름을 넘지 않는다 | over |
 * | 날이 살에 든 모든 점에서, 산의 높이가 나선의 식(한 바퀴에 피치, 넣은 쪽으로)에 있다. 여러 번 나눠 깎아도 같은 나선이다 | helix |
 * | 골의 지름을 다 낸 나선이 윗면의 위부터 넣은 깊이까지 모든 각에서 이어진다(여러 산짜리는 산마다 따로 세어 잇는다) | turns |
 * | 공구의 끝이 바닥에서 넣은 거리만큼 떨어져 있다 | deep |
 * | 날 끝의 빠르기가 날당 이송 × 날 수 × 회전수를 넘지 않고, 나선에서는 그것과 같다 | pace |
 * | 살에 든 채로 급속으로 가지 않는다 | rapid |
 *
 * 들어가고 나오는 동안에는 날이 골에서 물러나 있으므로, 물러난 거리 × tan(산의 반각)만큼은 높이가 달라도 산을 더 파지 않는다. 그만큼만 봐준다.
 *
 * 656차: 테이퍼 나사에서는 골의 지름이 깊이마다 다르다. 산의 가운데가 있는 높이마다 식의 지름(기준면의 것 − 깊이 ÷ 16)을 넘지 않는지(over), 다 낸 나선의 모든 점이 그 지름에 있는지(아니면 그 구간을 낸 것으로 세지 않아 turns),
 * 기준면과 기준 길이를 지나는 데에서 잰 골의 지름이 규격의 것과 같은지(gauge)를 본다.
 *
 * 일의 양: 이동 수 × 16 + 자리 수 × 자리 수(다음 자리로 건너갈 때마다 한 번 모두 본다).
 */
import type { CraftPart } from './craft';
import { formOf, taperOf } from './craft-thread';
import { MOVE_ARC, MOVE_RAPID, type NcArcs, type NcMoves } from './model';

/** 읽은 길에서 잰 나사 */
export interface ThreadFact {
  /** 골의 지름 · 피치 · 왼나사인가 · 모든 각에서 산이 온전한 깊이(윗면에서) */
  root: number;
  pitch: number;
  left: boolean;
  depth: number;
  /** 날 끝의 가장 빠른 빠르기(1분에) */
  speed: number;
  /** 656차: 테이퍼 나사에서 기준 길이만큼 내려간 데의 골의 지름(root는 기준면의 것) */
  gauge?: number;
}
export type ThreadFault = 'over' | 'helix' | 'turns' | 'deep' | 'pace' | 'rapid' | 'gauge';
type Moves = Pick<NcMoves, 'count' | 'kind' | 'points' | 'line' | 'feed' | 'arc'>;

const PIECES = 16;

export function* measureThread(p: CraftPart, top: number, low: number, spots: readonly (readonly [number, number])[], from: number, to: number, m: Moves, arcs: Pick<NcArcs, 'center' | 'plane' | 'sweep'>, tol: number): Generator<void, { fault: ThreadFault; line: number } | { floor: number; fact: ThreadFact }> {
  const t = p.thread!;
  const rc = p.tool.dia / 2;
  const { pitch: P } = t;
  const inside = t.side === 'in';
  const hand = t.left ? -1 : 1;
  const V = t.load * t.teeth * p.tool.spin;
  const { slope } = formOf(t);
  const taper = taperOf(t);
  /** 기준면의 높이, 산의 가운데가 높이 h에 있을 때의 골의 반지름과 밑구멍(기둥)의 반지름 */
  const face = top - (t.pipe?.drop ?? 0);
  const rootAt = (h: number): number => (t.root + taper * (h - face)) / 2;
  const bareAt = (h: number): number => (t.bare + (t.pipe?.cone ? taper * (h - face) : 0)) / 2;
  /** 테이퍼 날이면 맨 위의 산은 그만큼 더 뻗는다 */
  const more = t.pipe?.slant ? (taper * (t.rows - 1) * P) / 2 : 0;
  /** 골의 지름을 잴 두 높이 */
  const marks = taper ? [face, face - t.pipe!.gauge] : [];
  const dias: number[][] = marks.map(() => []);
  const no = (fault: ThreadFault, line: number): { fault: ThreadFault; line: number } => ({ fault, line });
  /** 자리마다: 나선의 위상(산의 가운데 − 피치 × 각 ÷ 2π)과, 골을 다 낸 나선의 구간들 */
  const seen = spots.map(() => ({ phase: NaN, runs: [] as [number, number][] }));
  let [floor, speed, angle, rise, root, gauge] = [Infinity, 0, 0, 0, 0, 0];
  let last = 0;
  /** 그 점이 어느 자리의 것인가. 자리들은 서로 겹치지 않으므로, 바로 앞의 자리 안이면 거기다 */
  const near = (x: number, y: number): number => {
    if (inside && Math.hypot(x - spots[last]![0], y - spots[last]![1]) < t.root / 2) return last;
    let [best, far] = [0, Infinity];
    for (const [k, [a, b]] of spots.entries()) {
      const d = Math.hypot(x - a, y - b);
      if (d < far) [best, far] = [k, d];
    }
    return (last = best);
  };
  // 두 번 훑는다: 먼저 골을 다 낸 나선에서 위상을 얻는다
  for (const pass of [0, 1]) {
    let n = 0;
    for (let i = 0; i < m.count; i++) {
      const line = m.line[i]!;
      if (line < from || line >= to) continue;
      if (++n % 256 === 0) yield;
      const at = (k: number): number => m.points[i * 3 + k]!;
      const g = m.kind[i] === MOVE_ARC ? m.arc[i]! : -1;
      const rapid = m.kind[i] === MOVE_RAPID;
      if (g >= 0 && arcs.plane[g]) return no('helix', line);
      const [qx, qy] = g >= 0 ? [arcs.center[g * 3]!, arcs.center[g * 3 + 1]!] : [0, 0];
      const [rho, a0, sweep] = g >= 0 ? [Math.hypot(at(0) - qx, at(1) - qy), Math.atan2(at(1) - qy, at(0) - qx), arcs.sweep[g]!] : [0, 0, 0];
      const k = near((at(0) + at(3)) / 2, (at(1) + at(4)) / 2);
      const [cx, cy] = spots[k]!;
      const own = seen[k]!;
      if (pass && !rapid) floor = Math.min(floor, at(2), at(5));
      /** 구멍의 가운데를 도는 나선인가 */
      const round = g >= 0 && Math.hypot(qx - cx, qy - cy) <= tol + (taper * P) / 8;
      const spot = (s: number): readonly [number, number, number] => [qx + rho * Math.cos(a0 + sweep * s), qy + rho * Math.sin(a0 + sweep * s), at(2) + (at(5) - at(2)) * s];
      // 테이퍼면 토막의 모든 점이 그 높이의 골에 있어야 한다
      const full = round && (taper ? Array.from({ length: PIECES + 1 }, (_, q) => spot(q / PIECES)).every(([x, y, z]) => Math.abs(Math.hypot(x - cx, y - cy) + rc - rootAt(z + t.tip)) <= tol) : Math.abs((inside ? rho + rc : rho - rc) - t.root / 2) <= tol);
      if (!pass) {
        if (full && Number.isNaN(own.phase)) own.phase = at(2) + t.tip - (hand * P * Math.atan2(at(1) - cy, at(0) - cx)) / (2 * Math.PI);
        continue;
      }
      if (full) {
        own.runs.push([Math.min(at(2), at(5)) + t.tip, Math.max(at(2), at(5)) + t.tip]);
        angle += Math.abs(sweep);
        rise += Math.abs(at(5) - at(2));
        root = 2 * (inside ? rho + rc : rho - rc);
        // 산마다 그 높이를 지나는 데에서
        for (const [j, mark] of marks.entries())
          for (let i = 0; i < t.rows; i++) {
            const h = mark - i * P - t.tip;
            const u = (h - at(2)) / (at(5) - at(2));
            if (u >= 0 && u <= 1) dias[j]!.push(((q) => 2 * (Math.hypot(q[0] - cx, q[1] - cy) + rc) + (t.pipe!.slant ? i * P * taper : 0))(spot(u)));
          }
      }
      for (let q = 0; q <= PIECES; q++) {
        const s = q / PIECES;
        const z = at(2) + (at(5) - at(2)) * s;
        const [x, y] = g >= 0 ? [qx + rho * Math.cos(a0 + sweep * s), qy + rho * Math.sin(a0 + sweep * s)] : [at(0) + (at(3) - at(0)) * s, at(1) + (at(4) - at(1)) * s];
        const d = Math.hypot(x - cx, y - cy);
        /** 날 끝이 골에서 물러난 거리(넘어섰으면 음수)와, 밑구멍이나 기둥의 겉에서 살로 든 거리 */
        const h = z + t.tip;
        const [back, into] = inside ? [rootAt(h) - rc - d, d + rc + more - bareAt(h)] : [d - rc - t.root / 2, t.bare / 2 - d + rc];
        if (z >= face - tol) continue;
        if (back < -tol) return no('over', line);
        if (into <= tol) continue;
        if (rapid) return no('rapid', line);
        // 테이퍼의 골에 있는 토막이 하나도 없다
        if (taper && Number.isNaN(own.phase)) return no('gauge', line);
        const off = z + t.tip - own.phase - (hand * P * Math.atan2(y - cy, x - cx)) / (2 * Math.PI);
        if (!(Math.abs(off - P * Math.round(off / P)) <= tol + slope * Math.max(0, back))) return no('helix', line);
        // 살에 닿는 날 끝의 빠르기: 길의 가운데(qx, qy)에서 날 끝까지의 거리에 따라 다르다
        const u = (inside ? d + rc : d - rc) / Math.max(1e-9, d);
        const edge = g >= 0 ? (m.feed[i]! * Math.hypot(cx + (x - cx) * u - qx, cy + (y - cy) * u - qy)) / rho : m.feed[i]!;
        speed = Math.max(speed, edge);
        // 적는 이송은 공구 가운데의 것을 끝자리에서 낮춘 것이다(1분에 0.1 mm · 0.01인치까지). 661차: 낮춘 몫은 날 끝에서 그 비율로 커진다: 구멍에 꼭 끼는 굵은 공구는 가운데의 이송이 작아 끝자리 하나가 날 끝의 8%다
        if (edge > V * 1.01 || (full && edge * (1 + (tol < 1e-3 ? 0.01 : 0.1) / m.feed[i]!) < V * (taper ? 0.94 : 0.97))) return no('pace', line);
      }
    }
  }
  if (Math.abs(floor - low) > tol || floor < t.floor + t.spare - tol) return no('deep', from);
  let depth = Infinity;
  for (const { runs } of seen) {
    const all = runs.flatMap(([a, b]) => Array.from({ length: t.rows }, (_, k): [number, number] => [a + k * P, b + k * P])).sort((a, b) => a[0] - b[0]);
    const first = all[0]?.[0] ?? Infinity;
    let end = first;
    for (const [a, b] of all) {
      if (a > end + tol) break;
      end = Math.max(end, b);
    }
    if (first > top - t.depth - P / 2 + tol || end < face + (3 * P) / 8 - tol) return no('turns', from);
    depth = Math.min(depth, top - first - P / 2);
  }
  if (taper) {
    // 여러 번 나눠 깎아도 골을 다 낸 것만 세었다
    for (const [j, l] of dias.entries()) if (!l.length || l.some((v) => Math.abs(v - 2 * rootAt(marks[j]!)) > 2 * tol)) return no('gauge', from);
    [root, gauge] = dias.map((l) => l.reduce((a, b) => a + b, 0) / l.length) as [number, number];
  }
  return { floor, fact: { ...(taper ? { gauge } : {}), root, pitch: (rise / angle) * 2 * Math.PI, left: t.left, depth, speed } };
}
