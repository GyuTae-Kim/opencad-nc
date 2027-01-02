/**
 * 658차: 지은 홈 깎기를 다시 읽어, 공구가 지난 길이 넣은 홈인가(순수 셈). 하나라도 어긋나면 내지 않는다. 길을 지은 셈(craft-slot.ts)의 겹과 원호는 쓰지 않고, 읽은 길의 점마다 가운데 줄까지의 거리에서 잰다.
 *
 * | 보는 것 | 어긋나면 |
 * |---|---|
 * | 공구의 옆(머리의 옆)이 홈의 벽을 넘지 않는다 | over |
 * | 바닥의 높이에서(T홈의 머리는 높이마다) 두 벽과 막힌 끝의 모든 점을 0.01 mm 안까지 지났다 | left |
 * | 층마다 안에 지나지 않은 데가 없다 | island |
 * | 바닥과 층의 깊이, 날의 높이, 머리의 높이를 나눈 사이 | deep · step |
 * | 비스듬히 내려가는 이동은 넣은 각보다 가파르지 않다(659차. 적는 자리로 두 칸 반까지) | ramp |
 * | 벽을 만지며 가는 이동은 모두 한쪽(하향이나 상향)이다 | hand |
 * | T홈의 커터는 머리가 들어갈 만큼 비어 있는 데에서만 위아래로 가고, 살 속에서 급속으로 가지 않는다 | head |
 * | T홈의 커터의 목이 홈의 목 벽에 닿지 않는다(더브테일의 커터는 윗면까지 날이라 보지 않는다) | neck |
 *
 * 층마다 같은 자리를 지나는 이동은 한 번만 잰다.
 * 일의 양: 이동 수 + 서로 다른 길의 길이 ÷ √(0.01 mm × 폭의 반) + 줄의 길이 ÷ √(0.02 mm × 공구의 반지름) × 곁의 토막. 가운데를 지났으면 거기서 공구의 반지름까지는 지난 것이므로, 안은 그보다 먼 데만 묻는다.
 */
import type { CraftPart } from './craft';
import { Walls } from './craft-draw';
import type { Air } from './craft-edge';
import { SLOT_GAP, slotWidth } from './craft-slot';
import { stretched } from './craft-line';
import { MOVE_ARC, MOVE_RAPID, type NcArcs, type NcMoves } from './model';
import { reversed } from './outline';
import { arcEdge, distanceTo, headingAt, lengthOf, lineEdge, pointAt, type Edge } from './rest-curve';

/** 읽은 길에서 잰 홈 */
export interface SlotFact {
  /** 잰 폭(가장 좁은 데와 넓은 데) */
  wide: [number, number];
  /** 머리의 높이(날이 지난 가장 낮은 데에서 가장 높은 데까지. T홈만) */
  high: number | null;
}
export type SlotFault = 'over' | 'left' | 'island' | 'deep' | 'step' | 'hand' | 'head' | 'neck' | 'rapid' | 'ramp';
type Moves = Pick<NcMoves, 'count' | 'kind' | 'points' | 'line' | 'arc'>;

/** clear = 소재의 옆에서 뗄 거리, air = 그 높이까지 비어 있는가(소재의 밖 · 앞의 가공이 깎은 데. T홈의 커터를 넣고 뺄 데를 본다) */
export function* measureSlot(p: CraftPart, top: number, from: number, to: number, m: Moves, arcs: Pick<NcArcs, 'center' | 'sweep'>, mm: number, tol: number, clear: number, air: Pick<Air, 'clear' | 'disc'>): Generator<void, { fault: SlotFault; line: number } | { floor: number; step: number; thin: number; thick: number; fact: SlotFact }> {
  const s = p.slot!;
  const r = p.tool.dia / 2;
  const tee = s.head;
  const half = slotWidth(s, p.tool.dia) / 2;
  const no = (fault: SlotFault, line: number): { fault: SlotFault; line: number } => ({ fault, line });
  /** 트인 끝으로는 얼마든지 나갈 수 있다 */
  const last = s.line[s.line.length - 1]!;
  const ends = [[s.line[0]!.ax, s.line[0]!.ay], [last.bx, last.by]] as const;
  let far = r;
  for (let i = 0; i < m.count; i++) if (m.line[i]! >= from && m.line[i]! < to) for (const [x, y] of ends) far = Math.max(far, Math.hypot(m.points[i * 3 + 3]! - x, m.points[i * 3 + 4]! - y) + 2 * r);
  const road = stretched(s.line, s.open[0] ? far : 0, s.open[1] ? far : 0)!;
  const middle = new Walls(Math.max(4 * half, 1e-3), road);
  const level = road.every((e) => !e.r);
  /**
   * 토막의 모든 점이 가운데 줄에서 most 안인가. 곧은 줄까지의 거리는 볼록하므로 곧은 토막은 두 끝만 보면 된다. 굽었으면 h마다 본다:
   * 줄의 반지름은 폭의 반, 길의 반지름은 공구의 반지름보다 작지 않아 점과 점 사이에서 놓치는 것은 h² ÷ 8 × (1/폭의 반 + 1/공구의 반지름)이다(공구가 폭의 반보다 가늘지 않으면 0.004 mm 안)
   */
  const within = (e: Edge, most: number): boolean => {
    const n = level && !e.r ? 1 : Math.max(1, Math.ceil(lengthOf(e) / Math.sqrt(tol * half)));
    for (let i = 0; i <= n; i++) if (middle.dist(...(pointAt(e, i / n) as [number, number])) > most) return false;
    return true;
  };
  /** 이미 잰 길(어느 쪽으로 가든 같다) */
  const known = new Set<string>();
  /** 가운데 줄에서 가장 가까운 자리 */
  const foot = (x: number, y: number): [number, number] => {
    let [best, out] = [Infinity, [x, y] as [number, number]];
    for (const e of road) {
      const d = distanceTo(e, x, y);
      if (d >= best) continue;
      best = d;
      if (e.r) {
        const q = Math.hypot(x - e.cx, y - e.cy) || 1;
        const on = [e.cx + ((x - e.cx) * e.r) / q, e.cy + ((y - e.cy) * e.r) / q] as [number, number];
        out = Math.abs(Math.hypot(x - on[0], y - on[1]) - d) < 1e-9 ? on : Math.hypot(x - e.ax, y - e.ay) < Math.hypot(x - e.bx, y - e.by) ? [e.ax, e.ay] : [e.bx, e.by];
      } else {
        const [dx, dy] = [e.bx - e.ax, e.by - e.ay];
        const t = Math.min(1, Math.max(0, ((x - e.ax) * dx + (y - e.ay) * dy) / (dx * dx + dy * dy)));
        out = [e.ax + dx * t, e.ay + dy * t];
      }
    }
    return out;
  };
  /** 머리가 그 자리의 그 높이에 놓일 수 있나: 이미 뚫린 구멍 안이거나, 비어 있거나, 목의 홈을 지나갈 만큼 가늘다. 트인 끝의 밖이면 넣은 여유까지 비어 있어야 한다(659차) */
  const room = (x: number, y: number, z: number): boolean => {
    if (s.holes.some((d, k) => d !== null && Math.hypot(x - ends[k]![0], y - ends[k]![1]) + r <= d / 2 + tol)) return true;
    const k = Math.hypot(x - ends[0][0], y - ends[0][1]) <= Math.hypot(x - ends[1][0], y - ends[1][1]) ? 0 : 1;
    return air.disc(x, y, x, y, s.open[k] ? r + clear - 2 * tol : r, z);
  };

  // ── 이동마다 ──
  /** 높이마다, 옆으로 깎은 토막들 */
  const rows = new Map<number, Edge[]>();
  const roads = new Map<number, Set<string>>();
  let [deep, n] = [Infinity, 0];
  for (let i = 0; i < m.count; i++) {
    const line = m.line[i]!;
    if (line < from || line >= to) continue;
    if (++n % 128 === 0) yield;
    const at = (k: number): number => m.points[i * 3 + k]!;
    const [x0, y0, z0, x1, y1, z1] = [at(0), at(1), at(2), at(3), at(4), at(5)];
    const low = Math.min(z0, z1);
    const flat = Math.hypot(x1 - x0, y1 - y0) < tol / 10;
    if (m.kind[i] === MOVE_RAPID) {
      // 윗면보다 낮은 데에서 급속은 곧게 위아래로만. 곧은 홈에서 살을 지나는지는 소재를 깎아 볼 때 본다(craft-check.ts). T홈의 커터는 머리가 빈 데에 있을 때 올라오기만 한다
      if (low >= top - tol) continue;
      if (!flat) return no(tee ? 'head' : 'rapid', line);
      if (tee && (z1 < z0 || !room(x1, y1, low))) return no('head', line);
      continue;
    }
    deep = Math.min(deep, low);
    if (low >= top - tol) continue;
    const g = m.arc[i]!;
    const e = m.kind[i] === MOVE_ARC && g >= 0 ? arcEdge(arcs.center[g * 3]!, arcs.center[g * 3 + 1]!, Math.hypot(x0 - arcs.center[g * 3]!, y0 - arcs.center[g * 3 + 1]!), Math.atan2(y0 - arcs.center[g * 3 + 1]!, x0 - arcs.center[g * 3]!), arcs.sweep[g]!) : lineEdge(x0, y0, x1, y1);
    // 바닥보다 높은 층과 내려가는 길은 다듬질할 살을 남긴다
    const spare = !tee && (flat ? z1 : Math.max(z0, z1)) > p.floor + tol ? s.skin : 0;
    const ahead = x0 < x1 || (x0 === x1 && y0 < y1);
    const same = `${ahead ? `${x0} ${y0} ${x1} ${y1}` : `${x1} ${y1} ${x0} ${y0}`} ${e.r ? `${e.cx} ${e.cy} ${Math.round((ahead ? 1 : -1) * e.sweep * 1e3)}` : ''}`;
    const fresh = !known.has(`${spare} ${same}`);
    known.add(`${spare} ${same}`);
    if (fresh && !within(e, half - r + tol - spare)) return no('over', line);
    if (Math.abs(z1 - z0) > tol / 10) {
      // 위아래로 가는 동안 머리는 빈 데에 있어야 한다
      if (tee && (!flat || !room(x1, y1, low))) return no('head', line);
      // 살 속에서 비스듬히 올라가는 이송은 없다: 바닥이 기운다
      if (!flat && z1 > z0) return no('deep', line);
      if (!flat && !tee && p.enter !== 'plunge' && z0 - z1 > 1.02 * lengthOf(e) * Math.tan((p.angle * Math.PI) / 180) + (mm > 1 ? 2.5e-4 : 2.5e-3)) return no('ramp', line);
      if (flat) continue;
    }
    if (tee && tee.slant === undefined && fresh && !within(e, tee.neck / 2 - tee.shank / 2 - SLOT_GAP / mm / 2)) return no('neck', line);
    if (flat || z0 !== z1) continue;
    // 벽을 만지는 데에서 벽이 어느 쪽인가
    if (half - r > 2 * tol)
      for (const q of [0.25, 0.5, 0.75]) {
        const [x, y] = pointAt(e, q);
        const [u, v] = foot(x, y);
        const d = Math.hypot(x - u, y - v);
        if (d < half - r - tol) continue;
        const [hx, hy] = headingAt(e, q);
        const side = (hx * (y - v) - hy * (x - u)) / d;
        if (Math.abs(side) > 0.5 && side > 0 !== (p.way === 'up')) return no('hand', line);
      }
    const key = [...rows.keys()].find((z) => Math.abs(z - z1) < tol / 4) ?? z1;
    const l = rows.get(key);
    if (l) l.push(e);
    else {
      rows.set(key, [e]);
      roads.set(key, new Set());
    }
    roads.get(key)!.add(same);
  }
  if (Math.abs(deep - p.floor) > tol || !rows.size) return no('deep', from);
  const levels = [...rows.keys()].sort((a, b) => b - a);
  // 바닥까지 내려가기만 하고 거기서 옆으로 가지 않았을 수 있다
  if (Math.abs(levels[levels.length - 1]! - p.floor) > tol) return no('deep', from);
  let step = 0;
  if (tee) {
    // 머리의 높이: 이웃한 두 높이의 사이는 날의 높이보다 넓지 않고, 맨 위는 머리의 윗면이다
    for (const [k, z] of levels.entries()) if (k && levels[k - 1]! - z > s.flute + tol) return no('step', from);
    if (Math.abs(levels[0]! + s.flute - p.floor - tee.high) > tol) return no('deep', from);
    step = s.flute;
  } else {
    if (top - p.floor > s.flute + tol) return no('deep', from);
    let was = top;
    for (const z of levels) {
      step = Math.max(step, was - z);
      was = z;
    }
    if (step > p.down + tol) return no('step', from);
  }

  // ── 벽과 안 ──
  let [narrow, broad, thin, thick] = [Infinity, 0, Infinity, 0];
  let seen: ReadonlySet<string> | null = null;
  for (const z of levels) {
    yield;
    // 바로 위의 층과 같은 길이면 답도 같다
    const own = roads.get(z)!;
    if (!tee && z !== levels[levels.length - 1] && seen?.size === own.size && [...own].every((q) => seen!.has(q))) continue;
    seen = own;
    const low = new Walls(2 * r, rows.get(z)!);
    /** 이 높이에서 벽이 다 나야 하나: 곧은 홈의 위의 층은 다듬질할 살까지 */
    const done = tee || z === levels[levels.length - 1]!;
    const skin = done ? 0 : s.skin;
    const need = (x: number, y: number): number => low.dist(x, y, r + skin + 4 * tol + s.skin) - r;
    /** 줄의 점마다 두 옆 */
    const walls = (e: Edge, q: number): readonly [number, number, number, number] => ((a, h) => [a[0], a[1], -h[1], h[0]] as const)(pointAt(e, q), headingAt(e, q));
    let c = 0;
    for (const e of s.line) {
      // 두 원이 벽에서 만나 남기는 골은 점과 점의 사이 s에서 s² ÷ 8r까지 숨는다: 다 난 벽에서는 그것이 0.0025 mm 안이게 본다. 위의 층은 안이 다 지나갔는지만 본다
      const k = Math.max(4, Math.ceil(lengthOf(e) / (done ? Math.sqrt(2 * r * tol) : r / 2)));
      for (let i = 0; i <= k; i++) {
        if (++c % 64 === 0) yield;
        const [x, y, u, v] = walls(e, i / k);
        let gap = 0;
        for (const d of [1, -1]) {
          const t = need(x + d * u * half, y + d * v * half);
          if (t > skin + tol) return no('left', from);
          gap += t;
          if (done) [thin, thick] = [Math.min(thin, t), Math.max(thick, t)];
        }
        if (done) [narrow, broad] = [Math.min(narrow, 2 * half - gap), Math.max(broad, 2 * half - gap)];
        const rowsIn = Math.ceil((half - skin) / (r / 2));
        const clear = -need(x, y);
        for (let j = 0; j <= rowsIn; j++) {
          const w = ((half - skin) * j) / rowsIn;
          if (w > clear + tol && (need(x + u * w, y + v * w) > tol || need(x - u * w, y - v * w) > tol)) return no('island', from);
        }
      }
    }
    // 막힌 끝의 둥근 데와, 비스듬히 트인 끝에서 늦게 끝나는 벽까지의 살(고리에는 끝이 없다)
    for (const k of s.ring ? [] : ([0, 1] as const)) {
      const l = k ? s.line : reversed(s.line);
      const [x, y, u, v] = walls(l[l.length - 1]!, 1);
      if (s.open[k]) {
        const parts = Math.ceil((half - skin) / (r / 4));
        for (let j = -parts; j <= parts; j++)
          for (let q = 0; q < far; q += r / 8) {
            const w = ((half - skin) * j) / parts;
            const [a, b] = [x + v * q + u * w, y - u * q + v * w];
            if (air.clear(a, b, z)) break;
            if (need(a, b) > tol) return no('left', from);
          }
        continue;
      }
      for (let i = 0; i <= 24; i++) {
        const g = (Math.PI * i) / 24;
        const [a, b] = [-u * Math.cos(g) + v * Math.sin(g), -v * Math.cos(g) - u * Math.sin(g)];
        const t = need(x + a * half, y + b * half);
        if (t > skin + tol) return no('left', from);
        if (done) [thin, thick] = [Math.min(thin, t), Math.max(thick, t)];
      }
    }
  }
  return { floor: deep, step, thin, thick, fact: { wide: [narrow, broad], high: tee ? levels[0]! + s.flute - levels[levels.length - 1]! : null } };
}
