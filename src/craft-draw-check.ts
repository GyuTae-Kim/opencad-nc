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
 * 649차: 선을 따라간 것(measureLine)은 길이 그 선(또는 떨어진 자리)을 벗어나지 않고 선의 모든 점을 바닥까지 지났는지, 모따기(measureEdge)는 모서리의 점마다 기운 면의 높이를 원뿔 날이 쓸고 간 데에서 다시 잰다.
 *
 * 길을 지을 때의 떨어진 고리(rest-curve.ts ringsAt)는 쓰지 않는다: 모두 윤곽까지의 거리에서 바로 본다.
 *
 * 일의 양: 이동 수 × 곁의 토막 + (크기 ÷ 공구 반지름)의 제곱 × 곁의 토막.
 */
import { layersOf, type CraftCut, type CraftPart } from './craft';
import { Walls, footOn, holds, tabBase, tabGap } from './craft-draw';
import { MOVE_ARC, MOVE_RAPID, type NcArcs, type NcMoves } from './model';
import { boxOf, windingOf } from './outline';
import { Road, Shelf, arcEdge, ballOf, distanceTo, headingAt, lengthOf, lineEdge, meets, pointAt, type Edge } from './rest-curve';

/** 점에서 잰 두께는 점 사이의 봉우리보다 얇다. 남는 데가 있으면 길을 지을 때 봉우리까지 찾은 두께로 말한다: 그보다 두꺼우면 이미 막았다 */
const peaked = (thick: number, cut: CraftCut, tol: number): number => (thick > 2 * tol ? Math.max(thick, cut.corner) : thick);
type DrawSeen = { fault: 'over' | 'left' | 'island' | 'deep' | 'step' | 'tab' | 'line' | 'edge'; line: number } | { size: [number, number]; floor: number; thin: number; thick: number; step: number; tab: [number, number] | null; bites?: number[] };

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

type Moves = Pick<NcMoves, 'count' | 'kind' | 'points' | 'line' | 'arc'>;
type Arcs = Pick<NcArcs, 'center' | 'sweep'>;
/** 그 가공의 이송마다 평면의 토막과 두 높이 */
function* cutsIn(b: { from: number; to: number }, m: Moves, arcs: Arcs): Generator<{ e: Edge; z0: number; z1: number; line: number; ran: boolean }> {
  let ran = false;
  for (let i = 0; i < m.count; i++) {
    const line = m.line[i]!;
    if (line < b.from || line >= b.to) continue;
    if (m.kind[i] === MOVE_RAPID) {
      ran = false;
      continue;
    }
    const at = (k: number): number => m.points[i * 3 + k]!;
    const g = m.arc[i]!;
    let e = lineEdge(at(0), at(1), at(3), at(4));
    if (m.kind[i] === MOVE_ARC && g >= 0) {
      const [cx, cy] = [arcs.center[g * 3]!, arcs.center[g * 3 + 1]!];
      e = { ...arcEdge(cx, cy, Math.hypot(at(0) - cx, at(1) - cy), Math.atan2(at(1) - cy, at(0) - cx), arcs.sweep[g]!), bx: at(3), by: at(4) };
    }
    yield { e, z0: at(2), z1: at(5), line, ran };
    ran = true;
  }
}
/** 옆으로 깎은 높이들이 넣은 층과 같고, 그 사이가 넣은 깊이를 넘지 않나. 가장 깊은 층을 돌려준다(아니면 null) */
function layered(levels: ReadonlyMap<number, number>, top: number, want: number, down: number, least: number, tol: number): number | null {
  for (const z of layersOf(top, want, down)) if (![...levels.keys()].some((q) => Math.abs(q - z) < tol)) return null;
  let [step, was] = [0, top];
  for (const z of [...levels].flatMap(([z, len]) => (len > least && z < top - tol ? [z] : [])).sort((x, y) => y - x)) {
    step = Math.max(step, was - z);
    was = z;
  }
  return step > down + tol ? null : step;
}

/** 갈 수 있는데 가지 않은 데가 이어진 길이 */
type Idle = { x: number; y: number; sum: number } | null;
/** 649차: 도면의 선을 따라간 가공. size = [바닥까지 깎인 선의 길이, 공구의 지름] */
export function* measureLine(p: CraftPart, cut: CraftCut, b: { from: number; to: number }, m: Moves, arcs: Arcs, tol: number): Generator<void, DrawSeen> {
  const no = (fault: Extract<DrawSeen, { fault: string }>['fault'], line = b.from): DrawSeen => ({ fault, line });
  const { list, side, more } = p.draw!.line!;
  const r = p.tool.dia / 2;
  const off = side ? r + p.leave : 0;
  /** 공구가 있어야 하는 자리: 선에서 옆으로 off만큼, 두 끝에서는 더 나가거나 못 미친 만큼 */
  const lines = list.flatMap((l) => l.edges);
  const walls = new Walls(4 * r, lines);
  /** 끝마다 더 나간 토막(가운데로 갈 때와 옆으로 갈 때 모두 선과 나란하다) */
  const tails: Edge[] = [];
  const spare = Math.max(0, -more);
  const ends = list.flatMap(({ edges: l, closed }) => {
    if (closed) return [];
    const z = l[l.length - 1]!;
    return ([[[l[0]!.ax, l[0]!.ay], headingAt(l[0]!, 0), -1], [[z.bx, z.by], headingAt(z, 1), 1]] as const).map(([[x, y], [hx, hy], dir]) => {
      const q = [x - side * hy * off, y + side * hx * off] as const;
      const tip = [q[0] + dir * hx * Math.max(0, more), q[1] + dir * hy * Math.max(0, more)] as const;
      if (more > 0) tails.push(lineEdge(...q, ...tip));
      return { q, tip };
    });
  });
  const beyond = new Walls(4 * r, tails);
  /** 선의 그 쪽에 있나: 가장 가까운 토막에서 본 왼쪽과 오른쪽. 두 선 사이에 꼭 낀 자리면 그 가운데 하나에서 */
  const right = (x: number, y: number): boolean => {
    const rows = lines.map((e) => ({ e, d: distanceTo(e, x, y) }));
    const far = rows.reduce((q, { d }) => Math.min(q, d), Infinity);
    return rows.some(({ e, d }) => {
      if (d > far + tol) return false;
      const [fx, fy] = footOn([e], x, y);
      const [hx, hy] = e.r ? [(-Math.sign(e.sweep) * (fy - e.cy)) / e.r, (Math.sign(e.sweep) * (fx - e.cx)) / e.r] : headingAt(e, 0);
      return side * (hx * (y - fy) - hy * (x - fx)) > tol;
    });
  };
  let [deep, n] = [Infinity, 0];
  const low: Edge[] = [];
  const levels = new Map<number, number>();
  for (const { e, z0, z1, line, ran } of cutsIn(b, m, arcs)) {
    if (++n % 128 === 0) yield;
    const z = Math.min(z0, z1);
    deep = Math.min(deep, z);
    if (z < cut.top - tol) {
      const k = Math.max(8, Math.ceil(lengthOf(e) / (r / 2)));
      for (let i = 0; i <= k; i++) {
        const [x, y] = pointAt(e, i / k);
        if (Math.abs(walls.dist(x, y, off + 2 * tol) - off) > tol && beyond.dist(x, y, 2 * tol) > tol) return no('line', line);
      }
      if (side && walls.dist(e.ax, e.ay, 4 * r) < off - tol) return no('line', line);
      if (side && !ran && !right(...((more > 0 ? pointAt(e, 1) : [e.ax, e.ay]) as [number, number])) && beyond.dist(e.ax, e.ay, 2 * tol) > tol) return no('line', line);
    }
    if (Math.abs(z0 - z1) < tol / 10 && lengthOf(e) > tol) levels.set(z1, (levels.get(z1) ?? 0) + lengthOf(e));
    if (Math.max(z0, z1) < p.floor + tol) low.push(e);
  }
  if (Math.abs(deep - p.floor) > tol) return no('deep');
  const step = layered(levels, cut.top, p.floor, p.down, r, tol);
  if (step === null) return no('step');
  yield;
  const done = new Walls(4 * r, low);
  /** 다른 선에 막혀 못 가는 데인가 */
  const open = (x: number, y: number): boolean => !side || walls.dist(x, y, 2 * off) >= off - tol / 40;
  /** 못 미치게 한 끝들을 뺀 선 */
  const kept = spare ? list.flatMap(({ edges: l, closed }) => (closed ? l : new Road({ edges: l, of: l.map((e) => ({ e, side: 1 as const })), closed }).slice(spare, l.reduce((q, e) => q + lengthOf(e), 0) - spare).edges)) : lines;
  let [long, thick] = [0, 0];
  let idle = null as Idle;
  for (const { edges, closed } of list) {
    idle = null as Idle;
    const all = edges.reduce((q, e) => q + lengthOf(e), 0);
    let at = 0;
    for (const e of edges) {
      const len = lengthOf(e);
      const k = Math.max(1, Math.ceil(len / (r / 4)));
      for (let i = 0; i < k; i++) {
        if (++n % 256 === 0) yield;
        const s = at + (len * (i + 0.5)) / k;
        const [[x, y], [hx, hy]] = [pointAt(e, (i + 0.5) / k), headingAt(e, (i + 0.5) / k)];
        if (!closed && (s < spare || s > all - spare)) {
          // 못 미치게 한 끝을 지나 깎지 않았다(다른 데의 길이 그리로 지나는 것은 아니면)
          const [cx, cy] = [x - side * hy * off, y + side * hx * off];
          if (Math.min(Math.abs(s - spare), Math.abs(s - all + spare)) > 4 * tol && done.dist(cx, cy, 2 * tol) < tol && !kept.some((f) => distanceTo(f, cx, cy) <= off + tol)) return no('line');
          continue;
        }
        const d = done.dist(x, y);
        if (d <= off + tol) long += len / k;
        else {
          // 갈 수 있는데 가지 않은 데. 비스듬히 내려갈 수 없는 짧은 토막(지름의 반까지)만 건너뛰고, 닿지 못하는 데로 말한다
          const [cx, cy] = [x - side * hy * off, y + side * hx * off];
          const was = idle as Idle;
          idle = open(cx, cy) ? { x: cx, y: cy, sum: was ? was.sum + Math.hypot(cx - was.x, cy - was.y) : 0 } : null;
          if (idle && (p.enter === 'plunge' || !cut.draw!.left.length || idle.sum > r + tol)) return no('left');
          thick = Math.max(thick, d - r);
          continue;
        }
        idle = null;
      }
      at += len;
    }
  }
  // 더 나가게 한 끝까지 갔다
  if (more >= 0) for (const { q, tip } of ends) if (open(...q) && done.dist(...q) < tol && done.dist(...tip) > tol) return no('line');
  if (thick > cut.corner + 2 * tol) return no('left');
  return { size: [long, p.tool.dia], floor: deep, thin: side ? p.leave : 0, thick: side ? Math.max(peaked(thick, cut, tol), p.leave) : 0, step, tab: null };
}
/**
 * 649차: 모따기. 모서리의 점마다 살 쪽으로 몇 군데의 높이를, 원뿔 날이 쓸고 간 가장 낮은 데로 다시 재어 넣은 폭에서 나온 기운 면과 견준다.
 * 651차: 층을 나눴으면 모서리의 점마다 층 하나가 더 내려간 깊이가 넣은 값을 넘지 않아야 하고, 날에 수직인 두께(깊이 × sin(각 ÷ 2))를 층마다 준다.
 * 도면의 모서리와 실제의 모서리(앞 공구가 남긴 둥근 귀 — cut.draw.rim)가 다른 데는, 반지름이 prior인 앞 공구가 정말 들어가지 못하는 데여야 한다. size = [폭, 깊이]
 */
export function* measureEdge(p: CraftPart, cut: CraftCut, prior: number, b: { from: number; to: number }, m: Moves, arcs: Arcs, tol: number): Generator<void, DrawSeen> {
  const no = (fault: Extract<DrawSeen, { fault: string }>['fault'], line = b.from): DrawSeen => ({ fault, line });
  const { loops, islands, edge } = p.draw!;
  const cone = p.tool.cone!;
  const k = 1 / Math.tan((cone.point * Math.PI) / 360);
  const rim = cut.draw!.rim!;
  const size = Math.max(4 * cut.reach!, 1e-3);
  const walls = new Walls(size, rim);
  const nominal = new Walls(size, [...loops, ...islands].flat());
  const keep = new Walls(size, edge!.avoid.flat());
  /** 벽에서 공구의 가운데까지. 날이 모따기의 아래 끝 높이에서 뻗는 반지름이다 */
  const off = cone.tip / 2 + edge!.lift / k;
  /** 안쪽으로 다니는 윤곽과 바깥쪽으로 다니는 윤곽을 함께 고르면, 공구는 저마다의 안이나 모든 것의 밖에 있다 */
  const sided = (x: number, y: number): boolean => {
    let [best, on] = [Infinity, true];
    for (const [l, inner] of [...loops.map((q) => [q, true] as const), ...islands.map((q) => [q, false] as const)]) {
      const d = l.reduce((q, e) => Math.min(q, distanceTo(e, x, y)), Infinity);
      if (d < best) [best, on] = [d, (windingOf(l, x, y) !== 0) === inner];
    }
    return on;
  };
  let [deep, least, n] = [Infinity, Infinity, 0];
  /** 옆으로 간 높이마다의 토막들 */
  const levels = new Map<number, Edge[]>();
  for (const { e, z0, z1, line, ran } of cutsIn(b, m, arcs)) {
    if (++n % 128 === 0) yield;
    const z = Math.min(z0, z1);
    deep = Math.min(deep, z);
    if (z >= cut.top - tol) continue;
    if (!ran && !sided(e.ax, e.ay)) return no('over', line);
    if (!holds(e, (x, y) => nominal.dist(x, y, 2 * off + lengthOf(e)), off - tol, tol / 4)) return no('over', line);
    if (edge!.avoid.length && !holds(e, (x, y) => keep.dist(x, y, 2 * cut.reach! + lengthOf(e)), off + edge!.wide - tol, tol / 4)) return no('over', line);
    if (Math.abs(z0 - z1) >= tol / 10) continue;
    const l = levels.get(z);
    if (l) l.push(e);
    else levels.set(z, [e]);
  }
  const want = cut.top - edge!.wide * k - edge!.lift;
  if (Math.abs(deep - want) > tol || (edge!.done && deep <= edge!.done.floor)) return no('deep');
  yield;
  // ── 기운 면 ──
  const floors = [...levels].sort(([p], [q]) => q - p).map(([z, l]) => ({ z, w: new Walls(size, l), bite: 0 }));
  const done = floors[floors.length - 1]?.w;
  if (!done || floors.length !== cut.layers) return no('step');
  const hair = tol / 40;
  const shelf = new Shelf<null>(size);
  for (const e of rim) shelf.add(e, null);
  const crossed = (ray: Edge): boolean => shelf.near(...ballOf(ray), (e) => meets(ray, e).length > 0);
  let [thick, widest] = [0, 0];
  for (const side of [1, -1] as const)
    for (const l of side > 0 ? loops : islands)
      for (const e of l) {
        // 윤곽은 반시계로 돈다: 안쪽은 왼쪽
        const len = lengthOf(e);
        const c = Math.max(1, Math.ceil(len / Math.max(edge!.wide, off) / 0.5));
        for (let i = 0; i < c; i++) {
          if (++n % 128 === 0) yield;
          const s = (i + 0.5) / c;
          const [[x, y], [hx, hy]] = [pointAt(e, s), headingAt(e, s)];
          const [nx, ny] = [-side * hy, side * hx];
          // 앞 공구가 남긴 귀: 도면의 모서리에 실제의 모서리가 없다
          if (walls.dist(x, y, 4 * tol) > tol) {
            if (nominal.dist(x + nx * prior, y + ny * prior, 2 * prior) >= prior - hair) return no('edge');
            continue;
          }
          const open = walls.dist(x + nx * off, y + ny * off, 2 * off) >= off - hair;
          for (const q of [0, 0.5, 0.98]) {
            const [u, v] = [x - nx * edge!.wide * q, y - ny * edge!.wide * q];
            // 벽이 폭보다 얇으면 그 점은 벽을 지나 저쪽의 빈 데다
            if (q && crossed(lineEdge(x - nx * 2 * tol, y - ny * 2 * tol, u, v))) continue;
            const d = done.dist(u, v);
            const now = Math.min(cut.top, deep + Math.max(0, d - cone.tip / 2) * k);
            // 얇은 벽의 저쪽 모서리가 더 가까우면 거기서 낸 모따기가 그 점을 더 낮춘다
            const should = cut.top - (edge!.wide - Math.min(edge!.wide, walls.dist(u, v))) * k;
            if (now < should - tol) return no('edge');
            // 그 저쪽 모서리에는 공구가 들어가지 못했을 수 있다: 이 모서리에서 낸 만큼은 낮아야 한다
            if (now <= cut.top - edge!.wide * (1 - q) * k + tol) {
              if (!q) {
                let was = cut.top;
                for (const f of floors) {
                  const at = Math.min(was, f.z + Math.max(0, f.w.dist(u, v) - cone.tip / 2) * k);
                  f.bite = Math.max(f.bite, was - at);
                  was = at;
                }
                widest = Math.max(widest, off + edge!.wide - d);
                least = Math.min(least, off + edge!.wide - d);
              }
              continue;
            }
            if (open) return no('edge');
            if (!q) thick = Math.max(thick, d - off);
          }
        }
      }
  if (!(widest > 0)) return no('edge');
  if (thick > cut.corner + 2 * tol) return no('left');
  const step = floors.reduce((q, f) => Math.max(q, f.bite), 0);
  if ((edge!.down && step > edge!.down + tol) || (edge!.last && floors[floors.length - 1]!.bite > edge!.last + tol)) return no('step');
  const sin = Math.sin((cone.point * Math.PI) / 360);
  return { size: [widest, widest * k], floor: deep, thin: 0, thick, step, tab: null, bites: floors.map((f) => f.bite * sin) };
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
    thick: Math.max(peaked(thick, cut, tol), p.leave, strips.length ? cut.corner : 0),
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
