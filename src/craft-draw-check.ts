/**
 * 648차: 도면의 윤곽을 따라 지은 글을 다시 읽은 것이 그 윤곽대로인가(순수 셈). 가공 짓기의 확인(craft-check.ts)이 부른다.
 *
 * | 보는 것 | 어떻게 |
 * |---|---|
 * | 파고듦(over) | 읽은 이동마다 윤곽의 모든 토막까지의 거리(두 토막의 사이를 닫힌 식으로)가 공구 반지름과 남길 살을 더한 것보다 작지 않고, 깎는 쪽이 맞다 |
 * | 남음(left) | 윤곽의 점마다 바닥을 지난 길까지. 더 두껍게 남은 데는, 그 점에 닿을 공구의 자리가 다른 벽에 막힌 데여야 한다 |
 * | 섬(island) | 비스듬한 줄들에서 공구가 지나지 않은 구간의 점마다, 거기에 닿을 공구의 자리가 하나라도 있으면 |
 * | 붙임살(tab) | 남길 띠를 넣은 두께보다 낮게 지난 데가 없고, 그 위는 그 높이로 지났다. 두께는 소재의 바닥과 깎는 바닥 가운데 높은 쪽에서 잰다 |
 * | 바닥과 층(deep · step) | 가장 깊은 데와, 옆으로 깎은 높이들의 사이 |
 *
 * 길을 지을 때의 떨어진 고리(rest-curve.ts ringsAt)는 쓰지 않는다: 모두 윤곽까지의 거리에서 바로 본다.
 *
 * 일의 양: 이동 수 × 곁의 토막 + (크기 ÷ 공구 반지름)의 제곱 × 곁의 토막.
 */
import { layersOf, type CraftCut, type CraftPart } from './craft';
import { Walls, footOn, holds, tabBase, tabGap } from './craft-draw';
import { MOVE_ARC, MOVE_RAPID, type NcArcs, type NcMoves } from './model';
import { boxOf, windingOf } from './outline';
import { Shelf, arcEdge, ballOf, distanceTo, headingAt, lengthOf, lineEdge, meets, pointAt, type Edge } from './rest-curve';

type DrawSeen = { fault: 'over' | 'left' | 'island' | 'deep' | 'step' | 'tab'; line: number } | { size: [number, number]; floor: number; thin: number; thick: number; step: number; tab: [number, number] | null };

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

export function* measureDraw(p: CraftPart, cut: CraftCut, stockBox: readonly [number, number, number, number], bottom: number, b: { from: number; to: number }, m: Pick<NcMoves, 'count' | 'kind' | 'points' | 'line' | 'arc'>, arcs: Pick<NcArcs, 'center' | 'sweep'>, tol: number): Generator<void, DrawSeen> {
  const no = (fault: Extract<DrawSeen, { fault: string }>['fault'], line = b.from): DrawSeen => ({ fault, line });
  const { loops, islands, whole, tabs } = p.draw!;
  const outer = p.kind === 'outline';
  const r = p.tool.dia / 2;
  const off = r + p.leave;
  const want = p.floor + p.under;
  const base = tabBase(want, bottom);
  const high = tabs ? base + tabs.height : -Infinity;
  const strips = cut.draw!.tabs;
  /** 깎아도 되는 쪽인가 */
  const allowed = (x: number, y: number): boolean => {
    const on = loops.some((l) => windingOf(l, x, y) !== 0);
    return outer ? !on : on && !islands.some((l) => windingOf(l, x, y) !== 0);
  };
  const edges = [...loops, ...islands].flat();
  const shelf = new Shelf<null>(2 * off);
  for (const e of edges) shelf.add(e, null);
  const walls = new Walls(2 * off, edges);

  // ── 이동마다 ──
  let [deep, thin, n, ran] = [Infinity, Infinity, 0, false];
  const low: Edge[] = [];
  const over: Edge[] = [];
  /** 붙임살의 띠에 닿은 이동 가운데 가장 낮은 것 */
  let ridgeZ = Infinity;
  /** 옆으로 깎은 높이마다의 길이 */
  const levels = new Map<number, number>();
  for (let i = 0; i < m.count; i++) {
    if (m.line[i]! < b.from || m.line[i]! >= b.to) continue;
    if (m.kind[i] === MOVE_RAPID) {
      ran = false;
      continue;
    }
    if (++n % 128 === 0) yield;
    const at = (k: number): number => m.points[i * 3 + k]!;
    const g = m.arc[i]!;
    let e = lineEdge(at(0), at(1), at(3), at(4));
    if (m.kind[i] === MOVE_ARC && g >= 0) {
      const [cx, cy] = [arcs.center[g * 3]!, arcs.center[g * 3 + 1]!];
      e = { ...arcEdge(cx, cy, Math.hypot(at(0) - cx, at(1) - cy), Math.atan2(at(1) - cy, at(0) - cx), arcs.sweep[g]!), bx: at(3), by: at(4) };
    }
    const z = Math.min(at(2), at(5));
    const flat = Math.abs(at(2) - at(5)) < tol / 10;
    deep = Math.min(deep, z);
    if (z < cut.top - tol) {
      // 벽을 넘지 않고 이어 가는 동안에는 쪽이 바뀌지 않는다
      if (!ran && !allowed(at(0), at(1))) return no('over', m.line[i]!);
      ran = true;
      let least = Infinity;
      const [mx, my, far] = ballOf(e);
      shelf.near(mx, my, far + off + tol, (f) => {
        least = Math.min(least, apart(e, f));
        return false;
      });
      if (least < off - tol) return no('over', m.line[i]!);
      thin = Math.min(thin, least - r);
      if (z < ridgeZ && strips.some((t) => !holds(e, (x, y) => tabGap(t, tabs!.width, 2 * off, x, y), r - tol, tol / 4))) {
        if (z < high - tol) return no('tab', m.line[i]!);
        ridgeZ = z;
      }
    }
    if (flat && lengthOf(e) > tol) levels.set(at(5), (levels.get(at(5)) ?? 0) + lengthOf(e));
    if (at(2) < want + tol && at(5) < want + tol) low.push(e);
    if (tabs && Math.abs(z - high) < tol && flat) over.push(e);
  }
  if (Math.abs(deep - want) > tol) return no('deep');
  for (const z of layersOf(cut.top, want, p.down)) if (![...levels.keys()].some((q) => Math.abs(q - z) < tol)) return no('step');
  let [step, was] = [0, cut.top];
  for (const z of [...levels].flatMap(([z, len]) => (len > Math.min(r, p.tool.dia) && z < cut.top - tol ? [z] : [])).sort((x, y) => y - x)) {
    step = Math.max(step, was - z);
    was = z;
  }
  if (step > p.down + tol) return no('step');
  yield;

  // ── 벽 ──
  const done = new Walls(r / 2, low);
  const ridge = new Walls(2 * r, over);
  const spared = (x: number, y: number): boolean => strips.some((t) => tabGap(t, tabs!.width, 2 * off, x, y) < r + tol);
  /** 좌표의 끝자리. 길을 지을 때 당겨 보는 0.0004 mm(craft-draw.ts)보다 작아야 한다: 그보다 좁은 데는 짓는 쪽도 들어가지 못한다고 말한다 */
  const hair = tol / 40;
  /** 그 자리에 공구의 가운데가 올 수 있나(여유 slack만큼 넉넉히) */
  const room = (x: number, y: number, slack: number): boolean => walls.dist(x, y, 2 * off) >= off - slack && allowed(x, y);
  const wall = new Walls(2 * r, cut.draw!.wall);
  let thick = 0;
  for (const l of [...loops, ...islands]) {
    /** 반시계로 도는 윤곽에서 공구가 있는 쪽 */
    const side = (outer || islands.includes(l) ? -1 : 1) as 1 | -1;
    for (const e of l) {
      const len = lengthOf(e);
      const k = Math.max(1, Math.ceil(len / (r / 2)));
      for (let i = 0; i <= k; i++) {
        if (++n % 256 === 0) yield;
        const [[x, y], [hx, hy]] = [pointAt(e, i / k), headingAt(e, i / k)];
        if (done.dist(x, y, off + 2 * tol) - r <= p.leave + tol) continue;
        const [cx, cy] = [x - side * hy * off, y + side * hx * off];
        if (spared(cx, cy)) continue;
        // 둘레만 도는 가공은 만에 따로 떨어진 데를 돌지 않는다(남는 데로 말했다)
        if (room(cx, cy, hair) && (whole || wall.dist(cx, cy) < tol || !cut.draw!.left.length)) return no('left');
        // 가장 가까운 길이 붙임살 위면(귀 바로 곁의 붙임살은 그 귀까지 든 채 지난다) 여기 남은 것은 붙임살이다
        if (strips.length && spared(...(footOn(cut.draw!.wall, x, y) as [number, number]))) continue;
        thick = Math.max(thick, done.dist(x, y) - r);
      }
    }
  }
  if (thick > cut.corner + 2 * tol) return no('left');
  for (const t of strips) if (ridge.dist(t.x + t.nx * off, t.y + t.ny * off) > r / 2 + tol) return no('tab');
  if (whole && (yield* gaps(p, stockBox, done, walls, allowed, room, tol))) return no('island');
  const box = loops.map(boxOf).reduce((q, v) => [Math.min(q[0], v[0]), Math.min(q[1], v[1]), Math.max(q[2], v[2]), Math.max(q[3], v[3])]);
  const grow = (outer ? 2 : -2) * thin;
  return {
    size: [box[2] - box[0] + grow, box[3] - box[1] + grow],
    floor: deep,
    thin,
    // 붙임살에 묻힌 귀는 그 위의 층에서 남는다: 길을 지을 때 잰 두께로
    thick: Math.max(thick, p.leave, strips.length ? cut.corner : 0),
    step,
    // 정말 남는 살: 띠를 지난 가장 낮은 데와, 그 밑에 살이 있는 데
    tab: strips.length ? [base, ridgeZ] : null,
  };
}

/** 깎아야 하는데 공구가 지나지 않은 데가 있나 */
function* gaps(p: CraftPart, stock: readonly [number, number, number, number], done: Walls, walls: Walls, allowed: (x: number, y: number) => boolean, room: (x: number, y: number, slack: number) => boolean, tol: number): Generator<void, boolean> {
  const r = p.tool.dia / 2;
  const off = r + p.leave;
  const areas = p.kind === 'outline' ? [stock] : p.draw!.loops.map(boxOf);
  const [c, q] = [Math.cos(0.52), Math.sin(0.52)];
  /** 닿아야 하는데 닿지 않은 점인가: 거기에 닿을 공구의 자리를 찾는다 */
  const missed = (x: number, y: number): boolean => {
    if (!allowed(x, y) || (p.kind === 'outline' && !(x > stock[0] + tol && x < stock[2] - tol && y > stock[1] + tol && y < stock[3] - tol))) return false;
    const d = walls.dist(x, y);
    if (d >= off) return true;
    // 가장 가까운 벽에서 곧게 멀어진 자리
    const h = tol / 20;
    const [gx, gy] = [walls.dist(x + h, y) - walls.dist(x - h, y), walls.dist(x, y + h) - walls.dist(x, y - h)];
    const l = Math.hypot(gx, gy) || 1;
    if (off - d <= r - 2 * tol && room(x + (gx / l) * (off - d), y + (gy / l) * (off - d), tol / 40)) return true;
    for (let k = 0; k < 24; k++) if (room(x + (r - 2 * tol) * Math.cos((k * Math.PI) / 12), y + (r - 2 * tol) * Math.sin((k * Math.PI) / 12), 0)) return true;
    return false;
  };
  for (const [x0, y0, x1, y1] of areas) {
    const [mx, my, reach] = [(x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2];
    const rows = Math.ceil((4 * reach) / r);
    for (let j = 0; j < rows; j++) {
      if (j % 4 === 3) yield;
      const v = -reach + ((j + 0.5) * 2 * reach) / rows;
      // 줄을 따라가며: 지난 데에서는 가장자리까지 건너뛰고, 지나지 않은 데는 점마다 본다
      for (let u = -reach; u < reach; ) {
        const [x, y] = [mx + u * c - v * q, my + u * q + v * c];
        const t = done.dist(x, y, 1.5 * r + 2 * tol) - r;
        if (t < tol) {
          u += Math.max(tol, -t);
          continue;
        }
        if (missed(x, y)) return true;
        u += Math.max(tol, Math.min(t, r / 2));
      }
    }
  }
  return false;
}
