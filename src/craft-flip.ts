/**
 * 654차: 밀링에서 부품을 뒤집어 물려 뒷면을 깎는 둘째 글(순수 셈). 앞면의 글과 뒷면의 글은 둘 다 craft.ts가 짓고 craft-check.ts가 다시 읽어 잰다. 여기서는 뒤집힌 자리와 새 영점, 바이스, 두 글을 이어 깎은 모양을 본다.
 * 화면은 src/app/craft-flip-ui.ts. 선반의 두 물림(craft-two.ts)과 같은 생각이다: 첫 글이 남긴 것에서 시작하고, 둘을 이어 잰 것이 맞을 때만 낸다.
 *
 * **좌표**. 뒷면의 가공도 가로세로는 **앞에서 본 좌표**(첫 물림의 것, 도면 그대로)로 넣고, 높이는 둘째 물림의 Z로 넣는다. 뒤집는 것은 여기서 한다.
 *
 * | 뒤집는 축 | 첫 물림의 (X, Y, Z)가 가는 데 |
 * |---|---|
 * | X 둘레(앞뒤로 넘김) | (X, −Y, −Z) + 새 영점까지 |
 * | Y 둘레(옆으로 넘김) | (−X, Y, −Z) + 새 영점까지 |
 *
 * 위에서 보면 두 쪽 모두 거울에 비친 것이다: 원호의 도는 쪽, 돌린 각, 볼트 원의 첫 각, 선의 왼쪽과 오른쪽이 모두 바뀐다(turnPart).
 *
 * | 사람이 넣는 것 | 뜻 |
 * |---|---|
 * | 영점의 귀와 댈 데 | 뒤집어 물린 뒤의 왼쪽 · 가운데 · 오른쪽, 앞 · 가운데 · 뒤. 소재의 옆이나, 첫 물림에서 끝까지 깎은 바깥 둘레 |
 * | Z0의 자리 | 받침에 닿은 면(첫 물림에서 다 깎은 윗면) · 완성된 뒷면 · 깎기 전의 뒷면 |
 * | 완성 두께 | 받침에 닿은 면에서 뒷면까지 |
 * | 물림마다 바이스가 무는 옆과 높이, 받침 밑의 빈 높이 | 조는 무는 옆의 바깥을 그 높이까지 모두 막는 것으로 본다(조의 길이를 모른다) |
 *
 * **차례**: planFlip(뒤집힌 자리와 높이) → turnPart로 뒷면의 가공을 옮겨 둘째 글을 지음 → seeHold(물림마다 조와 받침) → seeFlip(두 글로 깎은 높이를 앞에서 본 좌표에서 넣은 모양과 견주고, 남은 두께와 떨어지는 조각을 봄).
 *
 * **나사 밀링**(656차): 뒤집어도 오른나사는 오른나사다(돌리는 것이지 비추는 것이 아니다). 그래서 둘째 물림의 나사도 그 물림에서 본 그대로 짓고, 자리와 들어가는 쪽만 옮긴다. 테이퍼 나사의 넓은 쪽은 저마다의 물림에서 위다.
 * 나사의 꼴은 글마다 craft-thread-check.ts가 재고, 여기서는 이어진 데만 본다: 첫 물림에서 뚫은 구멍에 내는 나사면 그 자리에 그 지름의 구멍이 뒷면까지 온전히 나 있는가, 앞뒤에서 낸 두 나사가 만나지 않는가.
 *
 * **글자**(657차): 자리만 옮기고 글자는 뒤집지 않는다(거울에 비친 글자가 되지 않게). 글의 각 · 맞춤 · 원호의 쪽은 그 물림에서 위에서 본 것이다. 번호는 넣은 자리의 부품을 따라간다.
 *
 * 보지 않는 것: 무는 힘 · 휨 · 뒤틀림, 조의 모양과 평행대의 자리, 홀더. 영점을 댄 오차는 두 면이 어긋나는 만큼 그대로 든다.
 *
 * 일의 양: 마디 수(긴 변 512) × 가공 수 + 이동 수 + 앞 가공 × 뒤 가공 × 곁의 토막.
 */
import { drawn, drills, lowOf, stockShape, threadSpots, type CraftCut, type CraftJob, type CraftPart } from './craft';
import { Walls, along, peak, tracks } from './craft-draw';
import { pastOf } from './craft-edge';
import { pointOf } from './craft-holes';
import { shapeEdges } from './craft-loose';
import { slotWidth } from './craft-slot';
import { boxOf, reversed, windingOf } from './outline';
import { arcEdge, lengthOf, lineEdge, pointAt, type Edge } from './rest-curve';
import type { HeightGrid } from './sim/grid';

type FlipAxis = 'x' | 'y';
/** −1 왼쪽(앞) · 0 가운데 · 1 오른쪽(뒤) */
export type Side3 = -1 | 0 | 1;
export interface Hold {
  /** 바이스의 조가 무는 옆: x = 왼쪽과 오른쪽, y = 앞과 뒤. none = 바이스가 아님(보지 않는다) */
  way: 'x' | 'y' | 'none';
  /** 받침에서 조의 윗면까지 */
  grip: number;
  /** 부품의 밑에서 그 아래의 것(평행대 밑의 바이스 바닥)까지 비어 있는 높이 */
  under: number;
  /** 659차: 무는 옆을 따라 잰 조의 폭과 그 가운데(그 물림의 좌표), 조의 두께. 넣지 않은 쪽으로는 끝없이 이어진 것으로 본다 */
  wide?: number | null;
  mid?: number | null;
  thick?: number | null;
}
export interface FlipAsk {
  first: CraftJob;
  axis: FlipAxis;
  /** 둘째 물림에서 본 영점의 자리 */
  zero: readonly [x: Side3, y: Side3];
  on: 'stock' | 'outline';
  level: 'rest' | 'done' | 'raw';
  thick: number;
  /** 둘째 물림의 안전 높이(둘째의 Z) */
  safe: number;
  hold: Record<1 | 2, Hold>;
}
type Box = readonly [x0: number, y0: number, x1: number, y1: number];
export interface FlipPlan {
  ask: FlipAsk;
  /** 첫 물림의 Z: 둘째의 받침에 닿는 면. 둘째의 Z = sum − 첫 물림의 Z */
  rest: number;
  sum: number;
  /** 뒤집기 앞의 두께(받침에 닿는 면에서 소재의 바닥까지) */
  deep: number;
  /** 영점이 첫 물림의 어디인가 */
  at: readonly [x: number, y: number, z: number];
  /** 영점을 댄 데: 첫 물림에서 본 옆(−1 · 0 · 1) */
  seat: readonly [Side3, Side3];
  /** 첫 물림에서 바깥을 모두 걷어 낸 부품의 둘레와 그 바닥(없으면 null). through = 소재의 바닥까지 */
  waist: { edges: Edge[][]; box: Box; floor: number; through: boolean; leave: number } | null;
  stock: Pick<CraftJob, 'stock' | 'origin' | 'mid'>;
}
export type FlipReason = 'thin' | 'face' | 'thick' | 'seat-none' | 'seat-hidden' | 'pieces' | 'step' | 'flat' | 'bare' | 'grip' | 'jaw' | 'jaw-safe' | 'under' | 'axis' | 'open' | 'rest' | 'over' | 'left' | 'done' | 'pilot' | 'pilot-point' | 'thread-meet' | 'boss-made' | 'letter-off';
/** setup = 몇째 물림의 것인가(0 = 둘 모두), part = 그 물림의 몇째 가공인가(-1이면 모두의 값) */
export interface FlipWhy {
  setup: 0 | 1 | 2;
  part: number;
  text: FlipReason;
  at: number[];
}

const TINY = 1e-9;
const grown = (b: Box, by: number): Box => [b[0] - by, b[1] - by, b[2] + by, b[3] + by];
const outer = (p: CraftPart): boolean => p.kind === 'boss' || p.kind === 'disc' || p.kind === 'outline';
/** 바깥을 모두 걷어 내는 가공인가: 둘레만 한 줄 돌아도 소재의 바닥까지 자르면 바깥의 테두리는 떨어진다 */
const strips = (p: CraftPart, bottom: number): boolean => p.kind === 'boss' || p.kind === 'disc' || (p.kind === 'outline' && (p.draw!.whole || (!p.draw!.tabs && p.floor + p.under <= bottom + TINY)));

export function planFlip(ask: FlipAsk): { ok: true; plan: FlipPlan } | { ok: false; whys: FlipWhy[] } {
  const whys: FlipWhy[] = [];
  const no = (setup: FlipWhy['setup'], text: FlipReason, ...at: number[]): void => void whys.push({ setup, part: -1, text, at });
  const { first, axis, thick } = ask;
  const { top, bottom } = first.stock;
  const tol = 0.01 / (first.mm ?? 1);
  // 첫 물림에서 다 깎은 가장 높은 면이 둘째의 받침에 닿는다
  const rest = first.parts.reduce((z, p) => (p.kind === 'face' ? Math.min(z, p.floor + p.under) : z), top);
  const deep = rest - bottom;
  if (thick > deep + tol) no(2, 'thin', thick, deep);
  const floor = first.parts.reduce((z, p) => (strips(p, bottom) ? Math.min(z, p.floor + p.under) : z), Infinity);
  // 같은 둘레를 황삭하고 다시 정삭했으면 살을 가장 적게 남긴 것이 부품의 옆이다
  const skins = floor < Infinity ? first.parts.filter((p) => outer(p) && p.floor + p.under <= floor + TINY) : [];
  const leave = skins.reduce((q, p) => Math.min(q, p.leave), Infinity);
  const edges = skins.flatMap((p) => (p.leave > leave ? [] : p.kind === 'outline' ? p.draw!.loops : [shapeEdges(p)])).filter((l, k, all) => !all.slice(0, k).some((q) => ((a, b) => a.every((v, i) => Math.abs(v - b[i]!) < tol))(boxOf(q), boxOf(l))));
  const waist = edges.length ? { edges, box: grown(boxOf(edges.flat()), leave), floor, through: floor <= bottom + TINY, leave } : null;
  if (waist?.through && edges.length > 1) no(1, 'pieces', edges.length);
  if (ask.on === 'outline' && !waist) no(2, 'seat-none');
  // 뒤집으면 첫 물림에서 깎지 않은 소재가 위에서 그 옆을 가린다
  else if (ask.on === 'outline' && !waist!.through) no(2, 'seat-hidden', floor - bottom);
  if (whys.length) return { ok: false, whys };
  const s = stockShape(first);
  const box: Box = ask.on === 'outline' ? waist!.box : [s.x - s.hx, s.y - s.hy, s.x + s.hx, s.y + s.hy];
  // X 둘레로 넘기면 왼쪽은 왼쪽이고 앞이 뒤로 간다. Y 둘레면 거꾸로
  const seat = [axis === 'x' ? ask.zero[0] : -ask.zero[0] + 0, axis === 'y' ? ask.zero[1] : -ask.zero[1] + 0] as [Side3, Side3];
  const low = ask.level === 'rest' ? 0 : ask.level === 'done' ? -thick : -deep;
  const sum = low + rest;
  const at = [(box[0] + box[2]) / 2 + (seat[0] * (box[2] - box[0])) / 2, (box[1] + box[3]) / 2 + (seat[1] * (box[3] - box[1])) / 2, sum] as const;
  const plan: FlipPlan = { ask, rest, sum, deep, at, seat, waist, stock: { stock: { ...first.stock, top: sum - bottom, bottom: low }, origin: 'corner' } };
  plan.stock.mid = flipped(plan, s.x, s.y);
  return { ok: true, plan };
}
/** 첫 물림의 자리를 둘째 물림의 자리로 */
export const flipped = ({ ask, at }: Pick<FlipPlan, 'ask' | 'at'>, x: number, y: number): [number, number] => (ask.axis === 'x' ? [x - at[0], at[1] - y] : [at[0] - x, y - at[1]]);

/** 둘째 물림의 가로(0)나 세로(1) 자리를 첫 물림의 것으로 */
const homeAt = ({ ask, at }: Pick<FlipPlan, 'ask' | 'at'>, k: 0 | 1, v: number): number => ((ask.axis === 'x') === (k === 0) ? v + at[k] : at[k] - v);

/** 토막 하나를 거울에 비친 자리로 */
const mirrored = (plan: Pick<FlipPlan, 'ask' | 'at'>) => (e: Edge): Edge => {
  const [a, b] = [flipped(plan, e.ax, e.ay), flipped(plan, e.bx, e.by)];
  if (!e.r) return lineEdge(...a, ...b);
  return { ...arcEdge(...flipped(plan, e.cx, e.cy), e.r, plan.ask.axis === 'x' ? -e.a0 : Math.PI - e.a0, -e.sweep), ax: a[0], ay: a[1], bx: b[0], by: b[1] };
};
/** 둘째 물림의 토막을 앞에서 본 자리로: 비추는 축의 자리만 부호가 다르다 */
const homeward = ({ ask, at }: FlipPlan): ((e: Edge) => Edge) => mirrored({ ask, at: ask.axis === 'x' ? [-at[0], at[1], 0] : [at[0], -at[1], 0] });
/** 공구의 가운데가 이송으로 지난 길 */
function trodden(c: CraftCut): Edge[] {
  let [x, y] = [c.x, c.y];
  return c.steps.flatMap((q) => {
    const from = [x, y] as const;
    [x, y] = [q.x, q.y];
    if (!q.how) return [];
    return [q.arc ? arcEdge(q.arc.cx, q.arc.cy, Math.hypot(from[0] - q.arc.cx, from[1] - q.arc.cy), Math.atan2(from[1] - q.arc.cy, from[0] - q.arc.cx), q.arc.sweep) : lineEdge(...from, x, y)];
  });
}
/** 앞에서 본 좌표로 넣은 가공을 둘째 물림의 것으로: 높이는 그대로 두고(둘째의 Z로 넣는다) 가로세로만 뒤집는다 */
export function turnPart(plan: Pick<FlipPlan, 'ask' | 'at'>, p: CraftPart): CraftPart {
  const at = (x: number, y: number): [number, number] => flipped(plan, x, y);
  const overX = plan.ask.axis === 'x';
  const edge = mirrored(plan);
  // 거울에 비치면 도는 쪽이 바뀐다: 윤곽은 늘 반시계로 돌게 다시 뒤집는다
  const loop = (l: readonly Edge[]): Edge[] => reversed(l.map(edge));
  const d = p.draw;
  // 격자의 줄은 첫 구멍에서 오른쪽과 위로 간다: 비친 쪽의 끝 구멍이 처음이 된다
  const t = (p.turn * Math.PI) / 180;
  const far = p.kind !== 'grid' ? [0, 0] : overX ? [-Math.sin(t) * p.py * (p.ny - 1), Math.cos(t) * p.py * (p.ny - 1)] : [Math.cos(t) * p.px * (p.nx - 1), Math.sin(t) * p.px * (p.nx - 1)];
  const [x, y] = at(p.x + far[0]!, p.y + far[1]!);
  return {
    ...p,
    x,
    y,
    turn: -p.turn + 0,
    start: overX ? -p.start + 0 : 180 - p.start,
    // 나사의 쪽은 그대로다. 바깥 나사에 들어가는 쪽만 비친다
    ...(p.thread ? { thread: { ...p.thread, from: (p.thread.from % 2 === (overX ? 1 : 0) ? (p.thread.from + 2) % 4 : p.thread.from) as 0 | 1 | 2 | 3 } } : {}),
    // 658차: 줄의 처음과 끝은 그대로라 트인 끝과 구멍도 그대로다. 도는 쪽(하향)은 비친 줄에서 다시 셈한다
    ...(p.slot ? { slot: { ...p.slot, line: p.slot.line.map(edge) } } : {}),
    ...(p.letter ? { letter: { ...p.letter, spots: p.letter.spots.map((q) => ((v) => ({ ...q, x: v[0], y: v[1] }))(at(q.x, q.y))) } } : {}),
    ...(d
      ? {
          draw: {
            ...d,
            loops: d.loops.map(loop),
            islands: d.islands.map(loop),
            spots: d.spots.map(([u, v]) => at(u, v)),
            // 둘레를 거꾸로 도니 처음에서 잰 몫도 거꾸로다
            tabs: d.tabs && { ...d.tabs, at: d.tabs.at.map((v) => (1 - v) % 1) },
            ...(d.line ? { line: { ...d.line, side: (-d.line.side + 0) as 0 | 1 | -1, list: d.line.list.map((l) => ({ ...l, edges: l.closed ? loop(l.edges) : l.edges.map(edge) })) } } : {}),
            ...(d.edge ? { edge: { ...d.edge, avoid: d.edge.avoid.map(loop) } } : {}),
          },
        }
      : {}),
  };
}
/** 둘째 물림의 일: asked = 뒷면의 가공들(앞에서 본 좌표, 높이는 둘째의 Z) */
export function turnJob(plan: FlipPlan, asked: readonly CraftPart[]): { ok: true; job: CraftJob } | { ok: false; whys: FlipWhy[] } {
  const { first, thick, safe } = plan.ask;
  const tol = 0.01 / (first.mm ?? 1);
  /** 완성된 뒷면의 높이(둘째의 Z) */
  const want = plan.stock.stock.bottom + thick;
  const faces = asked.flatMap((p, k) => (p.kind === 'face' ? [[p.floor + p.under, k] as const] : []));
  const [low, k] = faces.reduce((q, v) => (v[0] < q[0] ? v : q), [Infinity, -1]);
  const why = (part: number, text: FlipReason, ...at: number[]): { ok: false; whys: FlipWhy[] } => ({ ok: false, whys: [{ setup: 2, part, text, at }] });
  if (!faces.length && plan.deep - thick > tol) return why(-1, 'face', want, plan.deep - thick);
  if (faces.length && Math.abs(low - want) > tol) return why(k, 'thick', low, want);
  return { ok: true, job: { ...plan.stock, safe, gap: first.gap, clear: first.clear, ...(first.mm === undefined ? {} : { mm: first.mm }), parts: asked.map((p) => turnPart(plan, p)) } };
}

/**
 * 659차: 첫 물림에서 바닥까지 뚫어 둘째 물림에는 없는 데(둘째의 좌표). 막힌 포켓은 둘째에서 보면 살의 밑에 있으므로 비어 있지 않다.
 * 트인 끝이 빠져나갈 자리와 홈의 벽에서 부품의 옆까지를 이것으로 본다
 */
export function goneOf(plan: FlipPlan, one: { job: CraftJob; cuts: readonly CraftCut[] }): NonNullable<CraftJob['gone']> {
  const { bottom } = one.job.stock;
  const edge = mirrored(plan);
  const through = (z: number): boolean => z <= bottom + TINY;
  const past = one.cuts.flatMap((c) => {
    const p = one.job.parts[c.part]!;
    const r = p.tool.dia / 2;
    if (p.kind === 'tee' || p.kind === 'thread' || p.kind === 'edge' || p.letter) return [];
    if (drills(p.kind)) return p.cycle === 'spot' || p.cycle === 'tap' || p.cycle === 'sink' || !through(p.floor + (p.cycle === 'flat' || p.cycle === 'ream' ? 0 : r)) ? [] : [{ r, runs: c.holes.map(([x, y]) => ({ e: edge(lineEdge(x, y, x, y)), z: -Infinity })), floors: [] }];
    const runs = pastOf(c, r).runs.filter((q) => through(q.z));
    return runs.length ? [{ r, runs: runs.map((q) => ({ e: edge(q.e), z: -Infinity })), floors: [] }] : [];
  });
  return { past, edges: plan.waist?.through ? plan.waist.edges.map((l) => l.map(edge)) : null, leave: plan.waist?.leave ?? 0 };
}
/** 659차: 둘째 물림의 소재에서 첫 물림이 바닥까지 잘라 낸 데를 비운 높이(격자의 마디마다). grid = 첫 글로 깎은 높이, job = 둘째의 일 */
export function leftOver(plan: FlipPlan, { h, spec: s }: HeightGrid, job: CraftJob): Float32Array {
  const own = plan.waist?.through ? new Mask(s).inside(plan.waist.edges) : null;
  const side = own ? new Mask(s).near(plan.waist!.edges.flat(), plan.waist!.leave + Math.hypot(s.dx, s.dy)) : null;
  const { x, y, hx, hy } = stockShape(job);
  const out = new Float32Array(h.length);
  const { bottom } = plan.ask.first.stock;
  for (let j = 0, n = 0; j < s.ny; j++)
    for (let i = 0; i < s.nx; i++, n++) {
      const [u, v] = flipped(plan, s.x0 + i * s.dx, s.y0 + j * s.dy);
      const k = Math.round((v - y + hy) / s.dy) * s.nx + Math.round((u - x + hx) / s.dx);
      out[k] = h[n]! <= bottom + 1e-6 || (own && !own[n] && !side![n]) ? job.stock.bottom : job.stock.top;
    }
  return out;
}

// ───────────────────────── 물림 ─────────────────────────

/** 물림 하나에서 본 것 */
export interface HoldFacts {
  /** 조의 윗면과 받침의 높이(그 물림의 Z), 조가 무는 두 옆의 자리(무는 쪽의 좌표) */
  jaw: number;
  low: number;
  sides: readonly [number, number] | null;
  /** 무는 옆이 첫 물림에서 깎은 둘레인가 */
  cut: boolean;
  /** 조에 마주 닿는 곧은 길이와, 그 가운데 가장 낮게 닿는 높이(첫 물림에서는 온 높이) */
  long: number;
  high: number;
  /** 659차: 조의 가운데 높이에서 잰, 무는 옆과 첫 물림에서 깎은 데 사이의 가장 얇은 벽(마디로 재어 칸 하나만큼 얇게 말한다. 둘째 물림에서만, 없으면 null)과 그 자리(첫 물림의 좌표) */
  weak: { t: number; x: number; y: number } | null;
  /** 조의 바깥 위를 지나는 가장 낮은 공구 끝이 조에서 얼마나 위인가(지나지 않으면 null) */
  over: number | null;
  /** 받침보다 아래로 나가는 가장 깊은 데 */
  below: number;
}
/** 마주 보는 두 옆(무는 쪽 a의 좌표가 lo와 hi)에 함께 곧은 구간들 */
function flats(edges: readonly Edge[], a: 0 | 1, lo: number, hi: number, tol: number): [number, number][] {
  const of = (at: number): [number, number][] =>
    edges.flatMap((e): [number, number][] => {
      const [p, q] = a ? [[e.ay, e.ax], [e.by, e.bx]] : [[e.ax, e.ay], [e.bx, e.by]];
      return !e.r && Math.abs(p![0]! - at) < tol && Math.abs(q![0]! - at) < tol ? [[Math.min(p![1]!, q![1]!), Math.max(p![1]!, q![1]!)]] : [];
    });
  const [l, r] = [of(lo), of(hi)];
  return l.flatMap(([u, v]) => r.flatMap(([s, t]): [number, number][] => (Math.min(v, t) - Math.max(u, s) > tol ? [[Math.max(u, s), Math.min(v, t)]] : [])));
}
/** grid = 첫 글로 깎은 높이(둘째 물림에서만) */
export function* seeHold(plan: FlipPlan, setup: 1 | 2, job: CraftJob, cuts: readonly CraftCut[], grid: HeightGrid | null): Generator<void, { ok: true; facts: HoldFacts } | { ok: false; whys: FlipWhy[] }> {
  const whys: FlipWhy[] = [];
  const no = (part: number, text: FlipReason, ...at: number[]): void => void whys.push({ setup, part, text, at });
  const { way, grip, under } = plan.ask.hold[setup];
  const tol = 0.01 / (job.mm ?? 1);
  const { bottom: low, top } = job.stock;
  const jaw = way === 'none' ? -Infinity : low + grip;
  const facts: HoldFacts = { jaw, low, sides: null, cut: false, long: 0, high: grip, weak: null, over: null, below: 0 };
  const a = way === 'y' ? 1 : 0;
  if (way !== 'none') {
    if (grip > top - low - TINY) no(-1, 'grip', grip, top - low);
    if (job.safe < jaw + tol) no(-1, 'jaw-safe', job.safe, jaw);
    const s = stockShape(plan.ask.first);
    const raw: Box = [s.x - s.hx, s.y - s.hy, s.x + s.hx, s.y + s.hy];
    const { waist, rest } = plan;
    // 둘째: 첫 물림에서 깎은 둘레가 조보다 깊으면 그 둘레를, 깎지 않았으면 소재의 옆을 문다. 그 사이면 턱에 걸린다
    const own = setup === 2 && !!waist;
    if (own && rest - grip < waist.floor - TINY) no(-1, 'step', grip, rest - waist.floor);
    const box = own ? waist.box : raw;
    const outline = own ? waist.edges.flat() : [lineEdge(raw[0], raw[1], raw[2], raw[1]), lineEdge(raw[2], raw[1], raw[2], raw[3]), lineEdge(raw[2], raw[3], raw[0], raw[3]), lineEdge(raw[0], raw[3], raw[0], raw[1])];
    const tight = own ? boxOf(outline) : raw;
    const all = flats(outline, a, tight[a], tight[a + 2]!, tol);
    // 659차: 조의 폭과 가운데를 넣었으면 그 사이만 닿는다. 가운데는 그 물림의 좌표로 넣으므로 첫 물림의 것으로 되돌린다
    const { wide = null, mid = null } = plan.ask.hold[setup];
    const on = wide === null || mid === null ? null : ((c) => [c - wide / 2, c + wide / 2] as const)(setup === 1 ? mid : homeAt(plan, a ? 0 : 1, mid));
    const runs = on ? all.flatMap(([u, v]): [number, number][] => (Math.min(v, on[1]) - Math.max(u, on[0]) > tol ? [[Math.max(u, on[0]), Math.min(v, on[1])]] : [])) : all;
    facts.cut = own;
    // ── 조에 정말 닿는 길이: 첫 물림에서 옆으로 트인 포켓과 모따기를 뺀다 ──
    if (setup === 1 || !grid) facts.long = runs.reduce((q, [u, v]) => q + v - u, 0);
    else {
      const { x0, y0, dx, dy, nx, ny } = grid.spec;
      const step = a ? dx : dy;
      for (const [u, v] of runs) {
        const n = Math.max(1, Math.round((v - u) / step));
        for (let k = 0; k < n; k++) {
          const t = u + ((k + 0.5) * (v - u)) / n;
          const h = [box[a] + 1.5 * (a ? dy : dx), box[a + 2]! - 1.5 * (a ? dy : dx)].map((q) => {
            const [i, j] = a ? [Math.round((t - x0) / dx), Math.round((q - y0) / dy)] : [Math.round((q - x0) / dx), Math.round((t - y0) / dy)];
            return grid.h[Math.min(ny - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))]! - rest + grip;
          });
          const least = Math.min(h[0]!, h[1]!);
          // 벽의 안쪽: 조의 가운데 높이보다 깊이 깎인 첫 마디까지
          for (const side of [0, 1] as const) {
            if (h[side]! <= grip / 2) continue;
            const [step2, most] = a ? [dy, ny] : [dx, nx];
            const line = Math.min((a ? nx : ny) - 1, Math.max(0, a ? Math.round((t - x0) / dx) : Math.round((t - y0) / dy)));
            const wall = box[a + 2 * side]!;
            const from = (wall - (a ? y0 : x0)) / step2;
            for (let q = side ? Math.floor(from - 1.5) : Math.ceil(from + 1.5); q >= 0 && q < most; q += side ? -1 : 1) {
              const thin = Math.abs(q - from) * step2 - step2;
              // 맞은편 옆까지 비지 않았으면 벽이 아니라 온 부품이다
              if (Math.abs(q - from) > (box[a + 2]! - box[a]!) / step2 - 1.5 || (facts.weak && thin >= facts.weak.t)) break;
              if (grid.h[a ? q * nx + line : line * nx + q]! - rest + grip > grip / 2) continue;
              facts.weak = { t: Math.max(0, thin), x: a ? t : wall, y: a ? wall : t };
              break;
            }
          }
          if (least <= tol) continue;
          facts.long += (v - u) / n;
          facts.high = Math.min(facts.high, least);
        }
      }
    }
    if (!all.length) no(-1, 'flat');
    else if (!(facts.long > tol)) no(-1, 'bare');
    const ends = [box[a], box[a + 2]!];
    facts.sides = setup === 1 ? (ends as [number, number]) : (ends.map((v) => flipped(plan, a ? 0 : v, a ? v : 0)[a]).sort((p, q) => p - q) as [number, number]);
  }
  // ── 지나는 길마다: 조의 윗면보다 낮게 조의 쪽으로 나가거나, 받침 밑의 것에 닿는가 ──
  let n = 0;
  const sized = ((h) => (h.thick ?? null) !== null || ((h.wide ?? null) !== null && (h.mid ?? null) !== null))(plan.ask.hold[setup]);
  for (const c of cuts) {
    const p = job.parts[c.part]!;
    const { cone, dia } = p.tool;
    const deepest = drills(p.kind) ? p.floor : lowOf(p, c);
    facts.below = Math.max(facts.below, low - deepest);
    if (low - deepest > TINY && low - deepest > under - tol) no(c.part, 'under', low - deepest, under);
    if (!facts.sides) continue;
    /** 조의 윗면 높이에서 날이 뻗는 반지름 */
    const wide = (z: number): number => (cone ? Math.min(dia / 2, cone.tip / 2 + Math.max(0, jaw - z) * Math.tan((cone.point * Math.PI) / 360)) : dia / 2);
    let hit = false;
    const see = (e: Edge, z: number): void => {
      if (hit) return;
      const b = boxOf([e]);
      const r = z < jaw ? wide(z) : dia / 2;
      if (b[a] - r >= facts.sides![0] - TINY && b[a + 2]! + r <= facts.sides![1] + TINY) return;
      if (z >= jaw + TINY) facts.over = Math.min(facts.over ?? Infinity, z - jaw);
      // 조의 크기를 넣었으면 바깥이 모두 막힌 것이 아니다: 닿는지는 craft-hold.ts가 자리까지 본다
      else if (!sized) {
        hit = true;
        no(c.part, 'jaw', e.bx, e.by, z, jaw);
      }
    };
    for (const [x, y] of c.holes) see(lineEdge(x, y, x, y), p.floor);
    for (const { e, z0, z1 } of tracks(c)) {
      if (++n % 1024 === 0) yield;
      see(e, Math.min(z0, z1));
    }
  }
  return whys.length ? { ok: false, whys } : { ok: true, facts };
}

// ───────────────────────── 이어 깎은 모양 ─────────────────────────

/** 마디들의 네모: 온 격자이거나, 작은 모양이 든 데만 */
type Pane = Pick<HeightGrid['spec'], 'x0' | 'y0' | 'dx' | 'dy' | 'nx' | 'ny'>;
/** 마디들 위의 그림: 윤곽의 안과, 선에서 가까운 데. 줄마다 구간을 더하고 빼 두었다가 한 번에 편다 */
class Mask {
  constructor(private readonly s: Pane) {}
  /** 원호를 처짐이 칸의 1/20 안인 현으로 */
  private *pieces(l: readonly Edge[]): Generator<readonly [number, number, number, number]> {
    const sag = Math.min(this.s.dx, this.s.dy) / 20;
    for (const e of l) {
      const n = e.r ? Math.max(1, Math.ceil(Math.abs(e.sweep) / (2 * Math.acos(Math.max(0, 1 - sag / Math.max(sag, e.r)))))) : 1;
      let [x, y] = [e.ax, e.ay];
      for (let k = 1; k <= n; k++) {
        const [u, v] = k === n ? [e.bx, e.by] : pointAt(e, k / n);
        yield [x, y, u, v];
        [x, y] = [u, v];
      }
    }
  }
  /** 윤곽들의 안 */
  inside(loops: readonly (readonly Edge[])[]): Uint8Array {
    const { x0, dx, dy, nx, ny } = this.s;
    // 줄이 토막의 끝을 꼭 지나면, 이어진 두 토막의 끝이 끝자리만 달라도 세는 수가 어긋난다: 줄을 눈에 띄지 않게 비킨다
    const y0 = this.s.y0 + dy * 1.37e-6;
    const turns = new Int32Array((nx + 1) * ny);
    for (const [ax, ay, bx, by] of this.pieces(loops.flat())) {
      const up = by > ay;
      const [lo, hi] = [Math.min(ay, by), Math.max(ay, by)];
      for (let j = Math.max(0, Math.ceil((lo - y0) / dy)); j < ny && y0 + j * dy < hi; j++) {
        const x = ax + ((y0 + j * dy - ay) * (bx - ax)) / (by - ay);
        turns[j * (nx + 1) + Math.min(nx, Math.max(0, Math.ceil((x - x0) / dx)))]! += up ? -1 : 1;
      }
    }
    return this.fill(turns, nx, ny);
  }
  /** 선에서 r 안 */
  near(l: readonly Edge[], r: number): Uint8Array {
    const { x0, y0, dx, dy, nx, ny } = this.s;
    const turns = new Int32Array((nx + 1) * ny);
    if (!(r > 0)) return new Uint8Array(nx * ny);
    for (const [ax, ay, bx, by] of this.pieces(l)) {
      const long = Math.hypot(bx - ax, by - ay);
      const [ux, uy] = long > 0 ? [(bx - ax) / long, (by - ay) / long] : [1, 0];
      for (let j = Math.max(0, Math.ceil((Math.min(ay, by) - r - y0) / dy)); j < ny && y0 + j * dy <= Math.max(ay, by) + r; j++) {
        const y = y0 + j * dy;
        let [lo, hi] = [Infinity, -Infinity];
        for (const [px, py] of [[ax, ay], [bx, by]] as const) {
          const h = r * r - (y - py) * (y - py);
          if (h >= 0) [lo, hi] = [Math.min(lo, px - Math.sqrt(h)), Math.max(hi, px + Math.sqrt(h))];
        }
        // 토막의 곁: 선을 따라 잰 자리가 0과 길이 사이이고 선에서 r 안인 데
        if (Math.abs(uy) > 1e-12) {
          for (const s of [-r, r]) {
            const x = ax + ((y - ay) * ux - s) / uy;
            const t = (x - ax) * ux + (y - ay) * uy;
            if (t >= 0 && t <= long) [lo, hi] = [Math.min(lo, x), Math.max(hi, x)];
          }
        } else if (Math.abs(y - ay) <= r) [lo, hi] = [Math.min(lo, ax, bx), Math.max(hi, ax, bx)];
        const [i0, i1] = [Math.max(0, Math.ceil((lo - x0) / dx)), Math.min(nx - 1, Math.floor((hi - x0) / dx))];
        if (i1 < i0) continue;
        turns[j * (nx + 1) + i0]!++;
        turns[j * (nx + 1) + i1 + 1]!--;
      }
    }
    return this.fill(turns, nx, ny);
  }
  private fill(turns: Int32Array, nx: number, ny: number): Uint8Array {
    const out = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0, n = 0; i < nx; i++) if ((n += turns[j * (nx + 1) + i]!)) out[j * nx + i] = 1;
    return out;
  }
}
const circle = (x: number, y: number, r: number): Edge[] => [arcEdge(x, y, r, 0, Math.PI), arcEdge(x, y, r, Math.PI, Math.PI)];

/** 이음에서 잰 것 */
/**
 * 앞뒤에서 깎은 데 사이에 남은 살 하나. one · two = 첫 물림과 둘째 물림의 몇째 가공인가.
 * −1이면 그 쪽은 온 면이다: 첫 물림의 다 깎은 윗면(받침에 닿는 면), 완성된 뒷면
 */
interface FlipThin {
  t: number;
  one: number;
  two: number;
  /** 위아래로 잰 바닥이 아니라 옆으로 비켜 잰 벽인가 */
  wall: boolean;
  x: number;
  y: number;
}
export interface FlipFacts {
  /** 견준 마디의 수와 가장 크게 다른 것 */
  spots: number;
  off: number;
  /**
   * 가장 얇은 살 하나(앞뒤가 모두 온 면뿐이면 빔). 반대쪽의 온 면까지의 바닥도 든다.
   * 한 물림 안의 벽, 소재의 옆까지의 벽, 모따기한 모서리는 재지 않는다
   */
  thin: FlipThin[];
  /** 앞뒤에서 깎은 데가 이어져 뚫리는 짝(나 있는 구멍에 자리를 판 것은 빼고). two가 −1이면 뒷면을 걷어서 뚫린다 */
  meets: { one: number; two: number; x: number; y: number }[];
  /** 둘째 물림 뒤에 몇 조각인가 */
  pieces: number;
  /** 받침에 닿는 면이 부품의 얼마인가 */
  seat: number;
}
interface FlipRun {
  job: CraftJob;
  cuts: readonly CraftCut[];
  grid: HeightGrid;
}
/** asked = 둘째의 가공들(앞에서 본 좌표, 높이는 둘째의 Z) */
export function* seeFlip(plan: FlipPlan, one: FlipRun, asked: readonly CraftPart[], two: FlipRun): Generator<void, { ok: true; facts: FlipFacts } | { ok: false; whys: FlipWhy[] }> {
  const whys: FlipWhy[] = [];
  const no = (setup: FlipWhy['setup'], part: number, text: FlipReason, ...at: number[]): void => void whys.push({ setup, part, text, at });
  const { rest, sum, ask, waist } = plan;
  const mm = ask.first.mm ?? 1;
  const tol = 0.01 / mm;
  const s = one.grid.spec;
  const { nx, ny, dx, dy, x0, y0 } = s;
  const count = nx * ny;
  const { bottom, top } = ask.first.stock;
  /** 완성된 뒷면(첫 물림의 Z) */
  const rear = asked.reduce((z, p) => (p.kind === 'face' ? Math.max(z, sum - p.floor - p.under) : z), bottom);
  const facts: FlipFacts = { spots: 0, off: 0, thin: [], meets: [], pieces: 0, seat: 0 };

  // ── 둘째 글이 깎은 높이를 첫 물림의 자리로: 부품을 영점 둘레로 반 바퀴 돌린 것 그대로(뒤집는 식을 쓰지 않는다) ──
  const back = new Float64Array(count);
  const k = ask.axis === 'x' ? [1, 0, 0] : [0, 1, 0];
  /** 축 k의 둘레로 180도: v → 2(k · v)k − v */
  const spin = (v: readonly [number, number, number]): [number, number, number] => ((d) => [2 * d * k[0]! - v[0], 2 * d * k[1]! - v[1], 2 * d * k[2]! - v[2]])(v[0] * k[0]! + v[1] * k[1]! + v[2] * k[2]!);
  const g = two.grid.spec;
  for (let j = 0, n = 0; j < ny; j++) {
    if (j % 64 === 63) yield;
    for (let i = 0; i < nx; i++, n++) {
      const [u, v] = spin([x0 + i * dx - plan.at[0], y0 + j * dy - plan.at[1], 0]);
      const [a, b] = [(u - g.x0) / g.dx, (v - g.y0) / g.dy];
      const [p, q] = [Math.round(a), Math.round(b)];
      if (Math.abs(a - p) > 0.01 || Math.abs(b - q) > 0.01 || p < 0 || q < 0 || p >= g.nx || q >= g.ny) return { ok: false, whys: [{ setup: 2, part: -1, text: 'left', at: [x0 + i * dx, y0 + j * dy, 0, 0] }] };
      back[n] = plan.at[2] - two.grid.h[q * g.nx + p]!;
    }
  }
  const front = one.grid.h;

  // ── 받침에 닿는 면 ──
  let high = -Infinity;
  for (let n = 0; n < count; n++) if (front[n]! > high) high = front[n]!;
  if (Math.abs(high - rest) > tol) no(1, -1, 'rest', high, rest);

  // ── 넣은 모양과 견주기: 마디마다 있을 수 있는 가장 낮은 높이와 가장 높은 높이 ──
  const near = Math.hypot(dx, dy) + 2 * tol;
  /** 그 네모에서 by 안의 마디들과, 그 몇째 마디가 온 격자의 몇째인가 */
  const pane = (b: Box, by: number): { s: Pane; mask: Mask; each(use: (n: number, k: number) => void): void } => {
    const span = (lo: number, hi: number, from: number, step: number, most: number): [number, number] => ((i) => [i, Math.max(0, Math.min(most - 1, Math.ceil((hi + by - from) / step)) - i + 1)])(Math.max(0, Math.min(most - 1, Math.floor((lo - by - from) / step))));
    const [[i0, wide], [j0, high]] = [span(b[0], b[2], x0, dx, nx), span(b[1], b[3], y0, dy, ny)];
    const own: Pane = { x0: x0 + i0 * dx, y0: y0 + j0 * dy, dx, dy, nx: wide, ny: high };
    return {
      s: own,
      mask: new Mask(own),
      each: (use) => {
        for (let j = 0, k = 0; j < high; j++) for (let i = 0; i < wide; i++, k++) use((j0 + j) * nx + i0 + i, k);
      },
    };
  };
  const whole: Box = [-Infinity, -Infinity, Infinity, Infinity];
  const lows = [new Float64Array(count).fill(top), new Float64Array(count).fill(-bottom)];
  const highs = [lows[0]!.slice(), lows[1]!.slice()];
  /** 모따기와 새긴 글자를 뺀 바닥: 그것이 더 낮춘 마디는 여기서 벗어난다(가장 얇은 살을 볼 때) */
  const plain = [...one.job.parts, ...asked].some((p) => p.kind === 'edge' || p.letter) ? [lows[0]!.slice(), lows[1]!.slice()] : lows;
  /** 그 가공이 마디 n을 z까지 깎았나(sure), 깎았을 수 있나. 뒷면은 부호를 바꿔 같은 셈으로 본다 */
  const put = (side: 0 | 1, n: number, z: number, sure: boolean, trim = false): void => {
    if (!trim && z < plain[side]![n]!) plain[side]![n] = z;
    if (z < lows[side]![n]!) lows[side]![n] = z;
    if (sure && z < highs[side]![n]!) highs[side]![n] = z;
  };
  for (const [side, run, parts] of [[0, one, one.job.parts], [1, two, asked]] as const)
    for (const [m, p] of parts.entries()) {
      yield;
      const c = run.cuts.find((q) => q.part === m)!;
      const z = (v: number): number => (side ? v - sum : v);
      const floor = z(drills(p.kind) ? p.floor : lowOf(p, c));
      const r = p.tool.dia / 2;
      if (p.kind === 'face') {
        for (let n = 0; n < count; n++) put(side, n, floor, true);
        continue;
      }
      if (p.thread) {
        // 나선은 각마다 높이가 달라, 골까지는 공구의 끝만큼 낮을 수 있다고만 본다
        const { root, bare, side: where } = p.thread;
        const lead = (bare - root) / 2 + run.job.clear;
        const wide = near + (where === 'in' ? root / 2 : Math.hypot(root / 2 + r + lead, lead) + r);
        for (const [x, y] of threadSpots(p))
          for (let j = Math.max(0, Math.ceil((y - wide - y0) / dy)); j < ny && y0 + j * dy <= y + wide; j++)
            for (let i = Math.max(0, Math.ceil((x - wide - x0) / dx)); i < nx && x0 + i * dx <= x + wide; i++) if (Math.hypot(x0 + i * dx - x, y0 + j * dy - y) <= wide) put(side, j * nx + i, floor, false, true);
        continue;
      }
      if (drills(p.kind)) {
        const { cone } = p.tool;
        for (const [x, y] of side ? spotsOf(p) : c.holes) {
          const wide = r + near;
          for (let j = Math.max(0, Math.ceil((y - wide - y0) / dy)); j < ny && y0 + j * dy <= y + wide; j++)
            for (let i = Math.max(0, Math.ceil((x - wide - x0) / dx)); i < nx && x0 + i * dx <= x + wide; i++) {
              const d = Math.hypot(x0 + i * dx - x, y0 + j * dy - y);
              if (d > wide) continue;
              // 뾰족한 끝의 비탈: 마디와 가운데가 살짝 어긋나도 높이가 그만큼만 다르다
              const slope = cone ? 1 / Math.tan((cone.point * Math.PI) / 360) : 0;
              put(side, j * nx + i, floor + Math.max(0, d - (cone?.tip ?? 0) / 2 - 2 * tol) * slope, false);
              if (d < r - near) put(side, j * nx + i, floor + Math.max(0, d - (cone?.tip ?? 0) / 2 + 2 * tol) * slope, true);
            }
        }
        continue;
      }
      if (p.slot) {
        // T홈의 머리는 위에서 보이지 않는다: 목의 폭 안에서만, 머리의 바닥까지 낮을 수 있다고 본다
        const { line, open, head } = p.slot;
        const half = (head?.neck ?? slotWidth(p.slot, p.tool.dia)) / 2;
        const { mask, each } = pane(boxOf(line), half + near);
        const [may, sure] = [mask.near(line, half + near), mask.near(line, half - near)];
        // 트인 끝에서 공구가 빠져나가는 길(소재의 밖이나 이미 깊이 깎인 데)
        const road = mask.near(side ? c.slot!.road.map(homeward(plan)) : c.slot!.road, half + near);
        const ends = mask.near([0, 1].flatMap((q) => (open[q] ? [q ? ((e) => lineEdge(e.bx, e.by, e.bx, e.by))(line[line.length - 1]!) : lineEdge(line[0]!.ax, line[0]!.ay, line[0]!.ax, line[0]!.ay)] : [])), half + near);
        each((n, q) => (may[q] || road[q]) && put(side, n, floor, !head && !!sure[q] && !ends[q]));
        continue;
      }
      if (p.kind === 'line') {
        const { list, more, side: on } = p.draw!.line!;
        const all = list.flatMap((l) => l.edges);
        const reach = on ? 2 * r + p.leave : r;
        const { mask, each } = pane(boxOf(all), reach + Math.abs(more) + near);
        const may = mask.near(all, reach + Math.max(0, more) + near);
        const sure = on ? null : mask.near(all, r - near);
        const ends = mask.near(list.flatMap((l) => (l.closed ? [] : [l.edges[0]!, l.edges[l.edges.length - 1]!].map((e, q) => (q ? lineEdge(e.bx, e.by, e.bx, e.by) : lineEdge(e.ax, e.ay, e.ax, e.ay))))), r + Math.abs(more) + near);
        each((n, q) => may[q] && put(side, n, floor, !!sure?.[q] && !ends[q]));
        continue;
      }
      if (p.kind === 'edge' || p.letter) {
        // 넣은 벽이 아니라 공구가 지난 길에서: 이미 깎은 벽이면 이 물림의 소재에서는 벽 너머의 빈 데도 살이라 거기까지 깎인다. 글자는 획의 곁이 어디까지 깎이는지만 본다
        const road = side ? trodden(c).map(homeward(plan)) : trodden(c);
        const { mask, each } = pane(boxOf(road), c.reach! + near);
        const may = mask.near(road, c.reach! + near);
        each((n, q) => may[q] && put(side, n, floor, false, true));
        continue;
      }
      const { loops, islands } = drawn(p.kind) ? p.draw! : { loops: [shapeEdges(p)], islands: [] };
      const walls = [...loops, ...islands].flat();
      const out = outer(p);
      const { mask, each } = pane(out ? whole : boxOf(walls), near);
      const [inn, isle, edge, skin] = [mask.inside(loops), islands.length ? mask.inside(islands) : null, mask.near(walls, near), mask.near(walls, p.leave + near)];
      const ringed = drawn(p.kind) && !p.draw!.whole;
      const [thin, wide] = ringed ? [mask.near(walls, p.leave + 2 * r - near), mask.near(walls, p.leave + 2 * r + near)] : [null, null];
      // 공구가 들어가지 못해 남는다고 말한 데가 있거나 붙임살을 두었으면, 다 깎였다고는 보지 않는다
      const full = !c.draw?.left.length && !p.draw?.tabs;
      each((n, q) => {
        const open = (!!inn[q] && !isle?.[q]) !== out;
        if ((open || edge[q]) && (!wide || wide[q])) put(side, n, floor, full && open && !skin[q] && (!thin || !!thin[q]));
      });
    }
  yield;
  for (const [m, p] of asked.entries()) if (p.thread?.side === 'out' && p.hole === 'seat') no(2, m, 'boss-made');
  /** 마디가 부품에 드나: 첫 물림에서 둘레를 끝까지 잘랐으면 그 안만 */
  const mask = new Mask(s);
  const own = waist?.through ? mask.inside(waist.edges) : null;
  const shelf = own ? mask.near(waist!.edges.flat(), near) : null;
  let [solid, seat, last] = [0, 0, Infinity];
  const meat = new Uint8Array(count);
  /** 마디 n에서 위아래로 잰 살의 [위, 아래]. 앞뒤가 모두 온 면이거나, 넣은 바닥까지 깎이지 않은 데(붙임살 · 공구가 들어가지 못한 귀)와 모따기면 null */
  const slab = (n: number): readonly [number, number] | null => {
    const [high, low] = [front[n]!, back[n]!];
    /** 모따기를 뺀, 넣은 높이 */
    const [a, b] = [Math.max(plain[0]![n]!, bottom), -Math.max(plain[1]![n]!, -rest)];
    const [up, down] = [a > rest - tol ? rest : high, b < rear + tol ? rear : low];
    // 드릴의 비탈에서는 있을 수 있는 가장 낮은 높이를 2 tol 안쪽에서 잡았다
    return (up === rest && down === rear) || Math.abs(high - a) > 4 * tol || Math.abs(low - b) > 4 * tol || up - down <= tol ? null : [up, down];
  };
  const thick = (n: number): number => ((q) => (q ? q[0] - q[1] : Infinity))(slab(n));
  let least = Infinity;
  const bad: Record<'over' | 'left', [number, number, number, number, number, 1 | 2]> = { over: [0, 0, 0, 0, 0, 1], left: [0, 0, 0, 0, 0, 1] };
  for (let n = 0; n < count; n++) {
    if (own && !own[n]) continue;
    for (const side of [0, 1] as const) {
      const have = side ? -back[n]! : front[n]!;
      // 둘째가 소재의 바닥(받침)에서 그치는 것과 첫 글의 바닥도 같다
      const [lo, hi] = [Math.max(lows[side]![n]!, side ? -rest : bottom), Math.max(highs[side]![n]!, side ? -rest : bottom)];
      if (lo === hi) facts.spots++;
      const [deep, rise] = [lo - have, have - hi];
      if (lo === hi) facts.off = Math.max(facts.off, Math.abs(deep));
      const w = deep > tol ? 'over' : rise > tol ? 'left' : null;
      if (w && Math.max(deep, rise) > bad[w][0]) bad[w] = [Math.max(deep, rise), x0 + (n % nx) * dx, y0 + Math.floor(n / nx) * dy, side ? -have : have, side ? -(w === 'over' ? lo : hi) : w === 'over' ? lo : hi, side ? 2 : 1];
    }
    if (front[n]! - back[n]! <= tol) continue;
    meat[n] = 1;
    solid++;
    least = Math.min(least, thick(n));
    if (front[n]! > rest - tol) seat++;
    if (!shelf?.[n] && back[n]! < last) last = back[n]!;
  }
  for (const w of ['over', 'left'] as const) if (bad[w][0]) no(bad[w][5], -1, w, ...bad[w].slice(1, 5) as number[]);
  facts.seat = solid ? seat / solid : 0;
  // ── 완성 두께 ──
  if (solid && Math.abs(rest - last - ask.thick) > tol) no(2, -1, 'done', rest - last, ask.thick);
  yield;

  // ── 가장 얇은 바닥의 자리: 그 두께인 마디들의 한가운데에 가장 가까운 것 ──
  let spot: Column | null = null;
  if (least < Infinity) {
    const same: number[] = [];
    for (let n = 0; n < count; n++) if (meat[n] && thick(n) <= least + tol / 10) same.push(n);
    const at = (n: number): [number, number] => [x0 + (n % nx) * dx, y0 + Math.floor(n / nx) * dy];
    const [cx, cy] = same.reduce(([a, b], n) => ((q) => [a + q[0] / same.length, b + q[1] / same.length])(at(n)), [0, 0]);
    const off = (n: number): number => ((q) => Math.hypot(q[0] - cx, q[1] - cy))(at(n));
    const n = same.reduce((a, b) => (off(b) < off(a) ? b : a));
    const [high, low] = slab(n)!;
    // 657차: 두께만 같은 다른 데(앞의 포켓에서 뒷면까지와, 윗면에서 뒤의 포켓까지가 꼭 같은 두께)를 그 가공의 자리로 말하지 않게 두 면의 높이를 본다
    const holds = (x: number, y: number): boolean => ((i, j) => i >= 0 && j >= 0 && i < nx && j < ny && !!meat[j * nx + i] && ((q) => !!q && Math.abs(q[0] - high) <= tol / 10 && Math.abs(q[1] - low) <= tol / 10)(slab(j * nx + i)))(Math.round((x - x0) / dx), Math.round((y - y0) / dy));
    spot = { high, low, x: at(n)[0], y: at(n)[1], holds };
  }
  yield;

  // ── 몇 조각인가 ──
  const todo: number[] = [];
  for (let n = 0; n < count; n++) {
    if (meat[n] !== 1) continue;
    if (n % 65_536 === 0) yield;
    let size = 0;
    todo.push(n);
    meat[n] = 2;
    while (todo.length) {
      const q = todo.pop()!;
      size++;
      const i = q % nx;
      for (const w of [i ? q - 1 : -1, i < nx - 1 ? q + 1 : -1, q - nx, q + nx]) {
        if (w < 0 || w >= count || meat[w] !== 1) continue;
        meat[w] = 2;
        todo.push(w);
      }
    }
    // 칸 몇 개짜리는 윤곽에 걸친 마디다
    if (size > 8) facts.pieces++;
  }
  yield;
  yield* between(plan, one, asked, two, [rear, tol, near], spot, facts, no);
  return whys.length ? { ok: false, whys } : { ok: true, facts };
}
/** 앞에서 본 좌표로 넣은 구멍들의 자리 */
function spotsOf(p: CraftPart): [number, number][] {
  if (p.kind === 'marks') return p.draw!.spots;
  const t = ((p.kind === 'bolt' ? p.start : p.turn) * Math.PI) / 180;
  if (p.kind === 'bolt') return Array.from({ length: p.n }, (_, k) => [p.x + (p.w / 2) * Math.cos(t + (2 * Math.PI * k) / p.n), p.y + (p.w / 2) * Math.sin(t + (2 * Math.PI * k) / p.n)]);
  return Array.from({ length: p.nx * p.ny }, (_, k) => ((i, j): [number, number] => [p.x + i * p.px * Math.cos(t) - j * p.py * Math.sin(t), p.y + i * p.px * Math.sin(t) + j * p.py * Math.cos(t)])(k % p.nx, Math.floor(k / p.nx)));
}

/** 한 면에서 깎아 빈 데 하나: 테두리와, 그 안쪽(또는 바깥쪽)이 빈 데인가, 선이면 그 둘레로 뻗는 폭 */
interface Hollow {
  part: number;
  p: CraftPart;
  edges: Edge[];
  /** 고리나 선마다 한 점: 통째로 안에 들었는지 본다 */
  heads: (readonly [number, number])[];
  box: Box;
  has(x: number, y: number): boolean;
  /** 둘레의 바깥을 모두 걷어 낸 것인가 */
  out: boolean;
  grow: number;
  /** 첫 물림의 Z: 앞면의 것이면 바닥, 뒷면의 것이면 천장 */
  z: number;
  /** 구멍이면 가운데 */
  at: readonly [number, number] | null;
  /** 센터의 자국인가: 대개 드릴이 지우므로 벽은 재지 않고 끝의 깊이만 본다 */
  mark: boolean;
  /** 656차: 구멍이면 온 지름과, 온 지름이 끝나는 높이 */
  wide: number;
  full: number;
  /** 테두리를 칸에 담은 것(처음 물을 때 짓는다) */
  walls?: Walls;
}
/** home = 지은 길의 토막을 앞에서 본 자리로 */
function hollows(parts: readonly CraftPart[], cuts: readonly CraftCut[], z: (v: number) => number, home: (e: Edge) => Edge): Hollow[] {
  return parts.flatMap((p, part): Hollow[] => {
    const floor = z(p.floor + (drills(p.kind) ? 0 : p.under));
    const make = (edges: Edge[], has: Hollow['has'], grow = 0, at: Hollow['at'] = null, heads: Hollow['heads'] = [[edges[0]!.ax, edges[0]!.ay]]): Hollow => ({ part, p, edges, heads, box: grown(boxOf(edges), Math.max(0, grow)), has, out: false, grow, z: floor, at, mark: drills(p.kind) && p.cycle === 'spot', wide: drills(p.kind) ? p.tool.dia : p.kind === 'round' ? p.w : 0, full: drills(p.kind) && p.tool.cone ? z(p.floor + pointOf(p.tool.dia, p.tool.cone.point, p.tool.cone.tip)) : floor });
    // 모따기는 모서리만 깎는다
    if (p.kind === 'face' || p.kind === 'edge') return [];
    if (p.thread) {
      // 바깥 나사의 둘레는 그 앞의 가공이 걷는다
      if (p.thread.side === 'out') return [];
      const r = p.thread.root / 2;
      const end = z(cuts.find((c) => c.part === part)!.thread!.deep - p.thread.pitch / 4);
      return threadSpots(p).map(([x, y]) => ({ ...make(circle(x, y, r), (u, v) => Math.hypot(u - x, v - y) < r, 0, [x, y]), z: end, full: end, wide: 0 }));
    }
    if (drills(p.kind)) return spotsOf(p).map(([x, y]) => make(circle(x, y, p.tool.dia / 2), (u, v) => Math.hypot(u - x, v - y) < p.tool.dia / 2, 0, [x, y]));
    // 선은 공구의 가운데가 지난 길의 둘레다: 한쪽으로 비켜 깎으면 선의 양쪽이 아니다
    if (p.slot) return [make(p.slot.line, () => false, slotWidth(p.slot, p.tool.dia) / 2)];
    if (p.letter) {
      const c = cuts.find((q) => q.part === part)!;
      return [{ ...make(c.letter!.lines.map(home), () => false, c.letter!.wide / 2), z: z(c.low!), full: z(c.low!) }];
    }
    if (p.kind === 'line') return [make(cuts.find((c) => c.part === part)!.draw!.wall.map(home), () => false, p.tool.dia / 2)];
    const { loops, islands } = drawn(p.kind) ? p.draw! : { loops: [shapeEdges(p)], islands: [] as Edge[][] };
    const out = outer(p);
    const all = boxOf([...loops, ...islands].flat());
    const within = (x: number, y: number): boolean => x >= all[0] && x <= all[2] && y >= all[1] && y <= all[3] && loops.some((l) => windingOf(l, x, y) !== 0) && !islands.some((l) => windingOf(l, x, y) !== 0);
    return [{ ...make([...loops, ...islands].flat(), (x, y) => within(x, y) !== out, 0, p.kind === 'round' ? [p.x, p.y] : null, [...loops, ...islands].map((l) => [l[0]!.ax, l[0]!.ay])), ...(out ? { out, box: [-Infinity, -Infinity, Infinity, Infinity] as const } : {}) }];
  });
}
const wallsOf = (q: Hollow): Walls => (q.walls ??= ((b) => new Walls(Math.max(1e-3, Math.max(b[2] - b[0], b[3] - b[1]) / Math.min(24, Math.max(2, Math.sqrt(q.edges.length)))), q.edges))(boxOf(q.edges)));
/**
 * 둘이 겹치는 점(없으면 null)과, 겹치지 않으면 reach 안에서 가장 가까운 거리. 토막이 적은 쪽의 테두리를 점으로 밟고 많은 쪽은 칸에 담아 묻는다.
 * 안팎은 상대의 테두리에 걸음보다 가까운 점에서만 다시 묻는다: 그보다 멀면 앞의 점과 같은 쪽이다
 */
function meeting(f: Hollow, b: Hollow, reach: number): { on: readonly [number, number] | null; far: number; x: number; y: number; work: number } {
  const [a, c] = f.edges.length <= b.edges.length ? [f, b] : [b, f];
  const walls = wallsOf(c);
  const step = Math.max(1e-6, a.edges.reduce((q, e) => q + lengthOf(e), 0) / 400);
  const pts = [...along(a.edges, step)].map((q) => ({ ...q, t: -walls.dist(q.x, q.y, reach + step) }));
  let [was, inn] = [null as { x: number; y: number } | null, false];
  for (const q of pts) {
    if (!was || -q.t < 2 * step || Math.hypot(q.x - was.x, q.y - was.y) > 1.5 * step) inn = c.has(q.x, q.y);
    if (inn) return { on: [q.x, q.y], far: 0, x: q.x, y: q.y, work: pts.length };
    was = q;
  }
  const head = c.heads.find(([x, y]) => a.has(x, y));
  if (head) return { on: head, far: 0, x: head[0], y: head[1], work: pts.length };
  const close = pts.filter((q) => -q.t < reach + step);
  if (!close.length) return { on: null, far: Infinity, x: 0, y: 0, work: pts.length };
  const top = peak(close, step, (e, v) => -walls.dist(...(pointAt(e, v) as [number, number]), reach + step));
  const [x, y] = pointAt(top.e, top.s);
  return { on: null, far: -top.t, x, y, work: pts.length };
}
/** 한 마디의 살 기둥(첫 물림의 Z) */
interface Column {
  high: number;
  low: number;
  x: number;
  y: number;
  /** 그 자리도 같은 두 면 사이인가 */
  holds(x: number, y: number): boolean;
}
/**
 * 가장 얇은 살: 깎아 본 높이에서 찾은 가장 얇은 바닥(spot)에서 시작해, 마디로는 놓치는 것을 식으로 더 본다.
 * - 드릴의 뾰족한 끝에서 반대쪽의 온 면까지
 * - 앞뒤에서 깎은 데의 짝마다: 겹치면 바닥과 천장의 사이, 아니면 가장 가까운 두 점의 거리
 */
function* between(plan: FlipPlan, one: FlipRun, asked: readonly CraftPart[], two: FlipRun, [rear, tol, near]: readonly [number, number, number], spot: Column | null, facts: FlipFacts, no: (setup: 0 | 1 | 2, part: number, text: FlipReason, ...at: number[]) => void): Generator<void, void> {
  const [fronts, backs] = [hollows(one.job.parts, one.cuts, (v) => v, (e) => e), hollows(asked, two.cuts, (v) => plan.sum - v, homeward(plan))];
  const { rest } = plan;
  /** 그 자리를 깎은 것 가운데 높이가 가장 가까운 것 */
  const whose = (l: readonly Hollow[], x: number, y: number, z: number): Hollow => {
    const cost = (q: Hollow): number => Math.abs(q.z - z) + (q.has(x, y) || wallsOf(q).dist(x, y, 2 * (q.grow + near)) <= q.grow + near ? 0 : 1e9);
    return l.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  };
  let best: FlipThin | null = null;
  if (spot) {
    const [f, b] = [spot.high === rest ? null : whose(fronts, spot.x, spot.y, spot.high), spot.low === rear ? null : whose(backs, spot.x, spot.y, spot.low)];
    /** 평평한 바닥이면 넣은 높이 그대로(다시 읽은 글의 반올림을 빼고), 드릴의 비탈이면 잰 높이 */
    const flat = (q: Hollow | null, face: number, z: number): number => (!q ? face : Math.abs(q.z - z) <= tol ? q.z : z);
    // 그 가공의 한가운데도 같은 바닥이면 마디 대신 그 자리를 말한다
    const mid = [f, b].flatMap((q) => (q && !q.out ? [q.at ?? ([(q.box[0] + q.box[2]) / 2, (q.box[1] + q.box[3]) / 2] as const)] : [])).find((q) => spot.holds(...q)) ?? [spot.x, spot.y];
    best = { t: flat(f, rest, spot.high) - flat(b, rear, spot.low), one: f?.part ?? -1, two: b?.part ?? -1, wall: false, x: mid[0], y: mid[1] };
  }
  for (const [own, other, setup] of [[fronts, backs, 1], [backs, fronts, 2]] as const) {
    /** 높이 z에서 반대쪽의 겉(there, 없으면 온 면)까지 */
    const left = (z: number, there = setup === 1 ? rear : rest): number => (setup === 1 ? z - there : there - z);
    for (const q of own) {
      if (q.p.hole === 'blind' && left(q.z) <= tol) no(setup, q.part, 'open', ...(q.at ?? q.heads[0]!));
      // 첫 물림에서는 막혀 있다가 뒷면을 걷으면 뚫리는 것
      else if (setup === 1 && !q.out && !q.mark && !q.p.thread && left(q.z) <= tol && q.z > plan.ask.first.stock.bottom + tol && !facts.meets.some((m) => m.one === q.part)) facts.meets.push({ one: q.part, two: -1, x: (q.at ?? q.heads[0]!)[0], y: (q.at ?? q.heads[0]!)[1] });
      if (!q.at || !q.p.tool.cone) continue;
      // 뾰족한 끝: 같은 쪽에서 그 자리를 더 깊이 팠으면 끝은 살에 있지 않다
      const [x, y] = q.at;
      const facing = other.filter((o) => o.has(x, y)).reduce<Hollow | null>((a, b) => (!a || left(q.z, b.z) < left(q.z, a.z) ? b : a), null);
      const t = left(q.z, facing?.z);
      if (t <= tol || t >= (best?.t ?? Infinity) || own.some((o) => left(o.z) < left(q.z) && o.has(x, y))) continue;
      best = { t, one: setup === 1 ? q.part : (facing?.part ?? -1), two: setup === 1 ? (facing?.part ?? -1) : q.part, wall: false, x, y };
    }
    yield;
  }
  const walls = fronts.filter((q) => !q.mark);
  let n = 0;
  for (const b of backs.filter((q) => !q.mark)) {
    /** 첫 물림에서 뚫은 구멍에 파는 자리면, 같은 축의 구멍이 있어야 한다 */
    let axis = Infinity;
    /** 656차: 첫 물림에서 뚫은 구멍에 내는 나사: 같은 축의 구멍들 */
    const pilots: Hollow[] = [];
    for (const f of walls) {
      if (++n > 4000) {
        n = 0;
        yield;
      }
      const coax = !!f.at && !!b.at && Math.hypot(f.at[0] - b.at[0], f.at[1] - b.at[1]) <= tol;
      if (f.p.thread && b.p.thread && f.z <= b.z + tol && Math.hypot(f.at![0] - b.at![0], f.at![1] - b.at![1]) < (f.p.thread.root + b.p.thread.root) / 2 + tol) {
        no(2, b.part, 'thread-meet', b.at![0], b.at![1], f.z, b.z);
        continue;
      }
      if (coax && (f.p.thread || b.p.thread)) {
        // 나사와 같은 축에 판 것은 그 나사의 구멍으로 이어져 있다: 그 사이는 벽이 아니다
        const seat = b.p.hole === 'seat' && !f.p.thread && f.z <= b.z + tol;
        if (seat) {
          axis = 0;
          pilots.push(f);
        }
        // 막힌 구멍이라고 넣은 데로 뚫리는 것은 아래에서 말한다
        if (!seat || f.p.hole !== 'blind') continue;
      }
      if (b.p.hole === 'seat' && f.at && f.p.hole !== 'seat' && f.z <= b.z + tol) {
        axis = Math.min(axis, Math.hypot(f.at[0] - b.at![0], f.at[1] - b.at![1]));
        // 제 구멍에 판 자리다: 이어지는 것이 맞다
        if (Math.hypot(f.at[0] - b.at![0], f.at[1] - b.at![1]) <= tol && f.p.hole !== 'blind') continue;
      }
      const gap = f.z - b.z;
      // 가로로 이만큼 떨어져 있으면 더 얇을 수 없다
      const apart = Math.hypot(Math.max(0, f.box[0] - b.box[2], b.box[0] - f.box[2]), Math.max(0, f.box[1] - b.box[3], b.box[1] - f.box[3]));
      const least = Math.hypot(apart, Math.max(0, gap));
      const limit: number = best?.t ?? Infinity;
      if (least >= limit) continue;
      // 지금까지의 답보다 먼 것은 얼마나 먼지 묻지 않는다
      const reach = limit < Infinity ? Math.sqrt(Math.max(0, limit * limit - Math.max(0, gap) ** 2)) + f.grow + b.grow : 1e9;
      const { on, far: edge, x, y, work } = meeting(f, b, reach);
      n += work;
      const far = Math.max(0, edge - f.grow - b.grow);
      const lap = on || far <= tol / 10;
      if (lap && gap <= tol) {
        for (const [q, setup] of [[f, 1], [b, 2]] as const) if (q.p.hole === 'blind') no(setup, q.part, 'open', ...(q.at ?? [x, y]));
        // 657차: 잘라 낸 부품의 밖에는 새길 살이 없다
        if ((f.p.letter && b.out) || (b.p.letter && f.out)) no(f.p.letter ? 1 : 2, f.p.letter ? f.part : b.part, 'letter-off', x, y);
        if (!(b.p.hole === 'seat' && f.at) && !f.out && !b.out && !facts.meets.some((q) => q.one === f.part && q.two === b.part)) facts.meets.push({ one: f.part, two: b.part, x, y });
        continue;
      }
      const t = lap ? gap : Math.hypot(far, Math.max(0, gap));
      if (t < limit) best = { t, one: f.part, two: b.part, wall: !lap, x, y };
    }
    if (b.p.hole === 'seat' && axis > tol) no(2, b.part, 'axis', b.at![0], b.at![1], axis);
    else if (b.p.hole === 'seat' && b.p.thread) {
      const { bare } = b.p.thread;
      const own = pilots.find((f) => Math.abs(f.wide - bare) <= tol);
      if (!own) no(2, b.part, 'pilot', b.at![0], b.at![1], pilots.reduce((q, f) => Math.max(q, f.wide), 0), bare);
      // 온 지름이 뒷면까지 가지 않으면 드릴의 뾰족한 데가 나사의 입구에 남는다
      else if (own.full > rear + tol) no(2, b.part, 'pilot-point', b.at![0], b.at![1], own.full, rear);
    }
  }
  facts.thin = best ? [best] : [];
}
