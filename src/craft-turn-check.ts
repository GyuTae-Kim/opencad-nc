/**
 * 647차: 지은 선반의 글을 다시 읽은 것이 넣은 치수 그대로인가(순수 셈). 하나라도 어긋나면 내지 않는다.
 *
 * 1. 적으려던 이동과 하나하나 같고, 공구 · 주속이나 회전수와 그 한도 · 이송 · 리드가 넣은 값이다.
 * 2. 읽은 길로 봉을 처음부터 깎아(sim/turn.ts — 노즈의 원과 홈 날의 폭까지) 급속이 소재에, 날이 척의 조(여유까지)에, 바가 구멍의 반대편에 닿지 않고, 가공마다의 가장 깊은 절입이 넣은 값을 넘지 않는다.
 * 3. 다 깎은 단면이 표의 모양과 0.01 mm 안에서 같다. 정삭까지 했으면 같고, 황삭까지만 했으면 남길 살보다 얇은 데가 없다. 모양은 표에서 바로 셈한다(shapeAt — 길을 지은 셈과 따로).
 *    도면에서 읽은 모양이면 겉에 수직으로 잰다(craft-form-check.ts). 651차: 날의 각을 넣은 가공은 두 변과 홀더가 살과 척에 닿지 않는지도 본다(craft-flank-check.ts).
 *
 * 일의 양: 이동 수 + 계단 수 × 재는 자리의 수.
 */
import { shapeAt, sortOf, stairsOf, type TurnCraftJob, type TurnCraftPart, type TurnCut, type TurnSide } from './craft-turn';
import { offsetsOf } from './craft-check';
import { between, sharpOf, spansOf } from './craft-flank';
import { formAt } from './craft-form';
import { flankHit } from './craft-flank-check';
import { seeForm, type FormFact } from './craft-form-check';
import { arcEdge, headingAt, lineEdge, pointAt, type Edge } from './rest-curve';
import type { TurnCraftHead, TurnCraftText } from './craft-turn-write';
import { FLAG_MACHINE_EST, FLAG_PER_REV, MOVE_ARC, MOVE_RAPID, type NcArcs, type NcMoves } from './model';
import { TurnEngine, type TurnTool } from './sim/turn';
import { turnFeeds, turnSpins } from './sim/turn-setup';
import { TurnSolid, type Slab } from './sim/turn-solid';

/** 다시 읽은 문서에서 보는 것 */
export interface TurnCraftDoc {
  units: 'mm' | 'inch';
  lathe?: boolean;
  entry?: number;
  moves: Pick<NcMoves, 'count' | 'kind' | 'points' | 'line' | 'tool' | 'feed' | 'spindle' | 'flags' | 'arc' | 'modal'>;
  arcs: Pick<NcArcs, 'center' | 'plane' | 'sweep'>;
  threads?: readonly number[];
  css?: readonly number[];
  offs?: readonly number[];
  warnItems: readonly { text: string; line: number }[];
}
export type TurnFault = 'read' | 'path' | 'state' | 'warn' | 'rapid' | 'grip' | 'bar' | 'deep' | 'over' | 'left' | 'hole' | 'groove' | 'thread' | 'part' | 'face' | 'flank';
/** 다시 읽어 잰 것 */
export interface TurnFacts2 {
  /** 가공마다 가장 깊은 절입(드릴과 나사는 0) */
  deep: number[];
  /** 계단마다 [지름, 끝의 Z](재지 않은 쪽은 비움) */
  out: [number, number][];
  in: [number, number][];
  front: number;
  /** 바깥 · 안에 남은 살의 가장 얇은 데와 두꺼운 데(깎지 않았으면 null) */
  skin: Record<TurnSide, [number, number] | null>;
  /** 650차: 도면에서 읽은 모양의 토막마다 */
  form: Record<TurnSide, FormFact[]>;
}
export type TurnSeen = { ok: true; facts: TurnFacts2; /** 652차: 다 깎은 모양 */ solid: TurnSolid } | { ok: false; fault: TurnFault; part: number; line: number; text?: string; /** 도면의 모양에서 어긋난 자리(Z와 지름) */ at?: [number, number] };

/** 날의 꼴(sim/turn.ts의 말로) */
function turnToolOf(p: TurnCraftPart): TurnTool {
  const { tool: t } = p;
  const base = { r: 0, size: 0, angle: 118, bar: 0 };
  const sort = sortOf(p);
  if (sort === 'drill') return { ...base, kind: 'drill', tip: 4, size: t.dia, angle: t.angle };
  if (sort === 'groove') return { ...base, kind: 'groove', tip: 4, size: t.width, r: t.r };
  if (sort === 'od-thread' || sort === 'id-thread') return { ...base, kind: 'turn', tip: sort === 'od-thread' ? 8 : 6, bar: sort === 'id-thread' ? t.bar : 0 };
  return { ...base, kind: 'turn', tip: sort === 'id' ? 1 : t.way === 'front' ? 3 : 4, r: t.r, bar: sort === 'id' ? t.bar : 0 };
}
/** z에서의 [안, 바깥] 반지름(살이 없으면 null). 토막의 경계면 side 쪽의 것 */
function wallsAt(solid: TurnSolid, z: number): [number, number] | null {
  const s: Slab = solid.find(z);
  if (!s.iv.length || z < s.z0 - 1e-9 || z > s.z1 + 1e-9) return null;
  const t = Math.min(1, Math.max(0, (z - s.z0) / (s.z1 - s.z0)));
  const n = s.iv.length;
  return [s.iv[0]! + (s.iv[1]! - s.iv[0]!) * t, s.iv[n - 2]! + (s.iv[n - 1]! - s.iv[n - 2]!) * t];
}

/** 오목하게 꺾인 귀들(2도 넘게): 노즈가 앞뒤의 겉을 함께 물어 걷은 넓이가 한 번의 깊이가 아니다 */
const bends = (l: readonly Edge[]): { z: number; w: number }[] =>
  l.slice(1).flatMap((e, k) => {
    const [[pz, pw], [qz, qw]] = [headingAt(l[k]!, 1), headingAt(e, 0)];
    return pz * qw - pw * qz < -0.035 ? [{ z: e.ax, w: e.ay }] : [];
  });

/** 보정 번호를 공구 번호와 다르게 넣었으면 그렇다고 하는 말은 잘못이 아니다 */
const OWN_H = /인데 공구 길이 보정이 H/;

export function* checkTurn(job: TurnCraftJob, cuts: readonly TurnCut[], made: TurnCraftText, head: TurnCraftHead, now: TurnCraftDoc): Generator<void, TurnSeen> {
  const { moves: m, arcs } = now;
  /** 넣은 치수와 달라도 되는 만큼 */
  const tol = head.inch ? 0.0005 : 0.01;
  const bad = (fault: TurnFault, part: number, line: number, text?: string): Extract<TurnSeen, { ok: false }> => ({ ok: false, fault, part, line, ...(text === undefined ? {} : { text }) });
  if (now.units !== (head.inch ? 'inch' : 'mm') || !now.lathe) return bad('read', -1, -1);
  const other = job.parts.some((p) => p.tool.offset !== null && p.tool.offset !== p.tool.call);
  for (const w of now.warnItems) if (!(other && OWN_H.test(w.text))) return bad('warn', -1, w.line, w.text);

  // ── 1. 적으려던 이동 그대로인가 ──
  const close = (a: number, b: number): boolean => Math.abs(a - b) <= (head.inch ? 1e-4 : 1e-3) * 0.6;
  const { spin, css, cap } = turnSpins(now);
  /** 켜져 있어야 하는 보정: Fanuc · Haas는 T에 적은 네 자리, 나머지는 D와 H */
  const offs = offsetsOf(now.offs, m.count);
  const paired = head.dialect === 'fanuc' || head.dialect === 'haas';
  const thread = new Uint8Array(m.count);
  for (let k = 0; k < (now.threads?.length ?? 0); k += 2) thread.fill(1, now.threads![k]!, now.threads![k + 1]!);
  /** 이동마다의 가공(-1 = 어느 것도 아님)과, 가공마다의 첫 이동 */
  const starts: number[] = [];
  let i = 0;
  let at: { x: number; z: number } | null = null;
  for (const b of made.blocks) {
    const { tool: t } = job.parts[b.part]!;
    starts.push(i);
    for (let q = b.plan[0]; q < b.plan[1]; q++) {
      if (q % 4096 === 4095) yield;
      const w = made.plan[q]!;
      // 첫 자리는 어디서 오는지 몰라 이동이 아니고, 이미 그 자리면 이동이 없다
      if (!at || (Math.abs(at.x - w.x) < 1e-9 && Math.abs(at.z - w.z) < 1e-9)) {
        at = { x: w.x, z: w.z };
        continue;
      }
      const line = m.line[i] ?? -1;
      if (i >= m.count || line < b.from || line >= b.to || m.flags[i]! & FLAG_MACHINE_EST) return bad('path', b.part, line);
      const p = i * 3;
      const rapid = m.kind[i] === MOVE_RAPID;
      if (rapid !== (w.how === 0) || !close(m.points[p]!, at.x) || !close(m.points[p + 2]!, at.z) || !close(m.points[p + 3]!, w.x) || !close(m.points[p + 5]!, w.z) || Math.abs(m.points[p + 4]!) > 1e-9) return bad('path', b.part, line);
      const g = m.arc[i]!;
      if (w.arc ? m.kind[i] !== MOVE_ARC || g < 0 || arcs.plane[g] !== 1 || !close(arcs.center[g * 3]!, w.arc.cx) || !close(arcs.center[g * 3 + 2]!, w.arc.cz) || Math.abs(arcs.sweep[g]! - w.arc.sweep) > 0.05 : m.kind[i] === MOVE_ARC) return bad('path', b.part, line);
      if (!!thread[i] !== (w.how === 2)) return bad('thread', b.part, line);
      const pace = !rapid && (Math.abs(m.feed[i]! - w.feed) > 1e-6 * Math.max(1, w.feed) || (w.how === 1 && !(m.flags[i]! & FLAG_PER_REV)));
      const turn = t.css ? Math.abs(css[i]! - t.speed) > 1e-3 || Math.abs(cap[i]! - t.max!) > 1e-3 : css[i]! !== 0 || Math.abs(spin[i]! - t.speed) > 0.01;
      if (pace || turn || m.tool[i] !== t.call || offs[i] !== (paired ? t.call * 100 : 0) + (t.offset ?? t.call)) return bad('state', b.part, line);
      at = { x: w.x, z: w.z };
      i++;
    }
  }
  if (i !== m.count) return bad('path', -1, m.line[i]!);
  yield;

  // ── 2. 깎아 본다 ──
  const { stock } = job;
  const back = stock.front - stock.length;
  const jaw = back + stock.grip + job.clear;
  /** 652차: 앞 물림이 남긴 모양(봉에서 시작하면 없다) */
  const start = stock.left ? TurnSolid.of(stock.left) : null;
  const tools = new Map(job.parts.map((p) => [p.tool.call, turnToolOf(p)]));
  const blank = { outer: stock.outer / 2, inner: stock.inner / 2, back, front: stock.front, ...(stock.left ? { left: stock.left } : {}) };
  const engine = new TurnEngine(
    {
      moves: { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep, ...(now.entry === undefined ? {} : { entry: true }) },
      speed: new Float32Array(m.count).fill(1),
      feed: turnFeeds(m),
      jobs: Int32Array.from(starts),
      threads: Int32Array.from(now.threads ?? []),
      tools: [...tools].map(([number, tool]) => ({ number, tool })),
      stock: blank,
      guess: false,
      comp: null,
      // 도면의 모양은 겉에 수직으로 2 tol 안에서 본다: 원호를 나눈 것이 그 몫을 먹지 않게
      tol: job.form ? tol / 4 : tol,
      // 척의 바깥지름은 묻지 않는다: 조의 앞면에서 여유만큼 앞부터는 어느 굵기에서도 가지 않는다
      hold: { chuck: { r: 1e6, z: jaw }, tail: null },
      bites: true,
    },
    head.inch,
  );
  while (!engine.advance({ move: m.count, frac: 0 }, 8)) yield;
  const { facts, solid } = engine;
  const partOf = (move: number): number => made.blocks[starts.reduce((k, s, n) => (s <= Math.max(0, move) ? n : k), 0)]!.part;
  const line = (move: number): number => (move < 0 ? (now.entry ?? -1) : m.line[move]!);
  const hold = facts.holds?.find((h) => h.depth > tol);
  if (hold) return bad('grip', partOf(hold.move), line(hold.move));
  const sunk = job.parts.some((p) => p.tool.lean) ? yield* flankHit({ moves: { count: m.count, kind: m.kind as Uint8Array, points: m.points as Float64Array, tool: m.tool as Int32Array, flags: m.flags as Uint16Array, arc: m.arc as Int32Array, arcCenter: arcs.center as Float64Array, arcPlane: arcs.plane as Uint8Array, arcSweep: arcs.sweep as Float64Array, entry: now.entry !== undefined }, threads: now.threads ?? [], tools: [...tools].map(([number, tool]) => ({ number, tool })), stock: blank, blocks: made.blocks.map((b, k) => ((p) => ({ part: b.part, from: starts[k]!, lean: p.kind === 'rough' || p.kind === 'finish' ? (job.parts.find((q) => q.tool.call === p.tool.call && q.tool.lean)?.tool.lean ?? null) : null, r: p.tool.r, inner: p.side === 'in', front: p.tool.way === 'front', bare: ((f) => f?.bare ?? f?.edges ?? [])(job.form?.[p.side]) }))(job.parts[b.part]!)), jaw, ...(stock.jaw === undefined ? {} : { top: stock.jaw + job.clear }), tol, inch: head.inch }) : null;
  if (sunk) return bad(sunk.what === 'lead' ? 'over' : sunk.what, sunk.part, line(sunk.move));
  const hit = facts.hits[0];
  if (hit) return bad(hit.what === 'bar' ? 'bar' : 'rapid', partOf(hit.move), line(hit.move));
  const deep = made.blocks.map(() => 0);
  // 한 번에 깎는 두께: 축이나 앞면과 나란히 가는 이동의 토막(1 mm 안쪽)마다 걷어 낸 넓이 ÷ 길이. 턱에 다 온 데는 옆날이 턱의 면에 닿아 그 높이까지 세므로, 노즈의 지름과 거기 남아 있던 살(앞의 황삭이 남긴 것과 그 노즈가 귀에 남긴 둥근 살)만큼 빼고 본다
  const { rows, path } = facts.bites!;
  const rest = made.blocks.map((b, n) => {
    const p = job.parts[b.part]!;
    const was = made.blocks.slice(0, n).map((o) => job.parts[o.part]!).filter((o) => o.kind === 'rough' && o.side === p.side).pop();
    return 2 * p.tool.r + tol + (was ? Math.max(p.leave, was.leave + 2 * was.tool.r) : p.leave);
  });
  /**
   * 도면의 모양을 따라가는 이동: 걷어 낸 넓이 ÷ Z로 간 길이 = 반지름으로 먹은 깊이(층을 나눈 뜻과 같다). 노즈가 들어가지 못하는 귀와 60도보다 선 턱의 곁에서는 옆날이 턱의 살까지 함께 물어 깊이가 아니다
   */
  const shut = made.blocks.map((b) => {
    const p = job.parts[b.part]!;
    const f = job.form?.[p.side];
    if (!f || (p.kind !== 'rough' && p.kind !== 'finish')) return null;
    const c = cuts.find((q) => q.part === b.part)!;
    const steep = c.after!.flatMap((e) => [0, 0.5, 1].flatMap((t) => (Math.abs(headingAt(e, t)[0]) < 0.5 ? [pointAt(e, t)[0]] : [])));
    return { s: p.side === 'in' ? -1 : 1, way: p.tool.way === 'front' ? -1 : 1, end: p.tool.way === 'front' ? -Infinity : c.steps.reduce((low, q) => (q.how ? Math.min(low, q.z) : low), Infinity), left: [...(c.left ?? []), ...(p.tool.lean ? bends(c.after!) : [])], r: p.tool.r, steep };
  });
  const thickness = (k: number, n: number, move: number, x: number, z: number): number => {
    const q = shut[n]!;
    const [cz, cw] = [z + q.way * q.r, q.s * x + q.r];
    const by = rest[n]! + q.r;
    if (z - q.end < by || q.steep.some((o) => Math.abs(o - cz) < by) || Math.abs(z - m.points[move * 3 + 5]!) < (m.kind[move] === MOVE_ARC ? 0 : by) || q.left.some((o) => Math.hypot(o.z - cz, o.w - cw) < by + q.r)) return 0;
    let go = Math.abs(z - path[k * 4 + 1]!);
    if (go < 0.4 * rows[k * 6 + 3]!) return 0;
    const g = m.arc[move]!;
    // 원호에서는 노즈가 겉에 닿는 점이 가운데와 다른 빠르기로 간다
    if (m.kind[move] === MOVE_ARC && g >= 0) {
      const ring = Math.hypot(m.points[move * 3]! - arcs.center[g * 3]!, m.points[move * 3 + 2]! - arcs.center[g * 3 + 2]!);
      if (q.way * q.s * arcs.sweep[g]! <= 0) go *= (ring + q.r) / Math.max(ring, 1e-9);
    }
    return rows[k * 6 + 2]! / Math.max(go, 1e-9);
  };
  for (let k = 0, n = 0; k < rows.length / 6; k++) {
    if (k % 4096 === 4095) yield;
    const move = rows[k * 6]!;
    while (n + 1 < starts.length && starts[n + 1]! <= move) n++;
    const p = job.parts[made.blocks[n]!.part]!;
    if (p.kind !== 'rough' && p.kind !== 'finish' && p.kind !== 'face') continue;
    const [x0, z0, x1, z1] = [path[k * 4]!, path[k * 4 + 1]!, path[k * 4 + 2]!, path[k * 4 + 3]!];
    if (p.kind !== 'face' && job.form?.[p.side]) {
      const thick = thickness(k, n, move, x1, z1);
      deep[n] = Math.max(deep[n]!, thick);
      if (thick > p.down + tol) return bad('deep', made.blocks[n]!.part, line(move));
      continue;
    }
    const along = Math.abs(x1 - x0) < 1e-9;
    if (p.kind === 'face' ? Math.abs(z1 - z0) > 1e-9 : !along || Math.abs(z1 - m.points[move * 3 + 5]!) < rest[n]!) continue;
    const thick = rows[k * 6 + 2]! / rows[k * 6 + 3]!;
    deep[n] = Math.max(deep[n]!, thick);
    if (thick > p.down + tol) return bad('deep', made.blocks[n]!.part, line(move));
  }
  yield;

  // ── 3. 단면 ──
  const done = made.blocks.map((b) => job.parts[b.part]!);
  let front = -Infinity;
  // 구멍의 드릴 자국이 원뿔인 데에서는 앞면의 층 사이에 허용보다 얇은 부스러기가 떠 있을 수 있다(652차): 앞면이 아니다
  for (let s: Slab | null = solid.first; s; s = s.next) if (s.iv.some((v, k) => k % 4 > 1 && v - s!.iv[k - 2]! > tol)) front = s.z1;
  const faced = [...done].reverse().find((p) => p.kind === 'face');
  if (faced && Math.abs(front - faced.z) > tol) return bad('face', job.parts.indexOf(faced), -1);
  const cutoff = done.find((p) => p.kind === 'part');
  /** 홈이 지운 데와, 홈에서 잰 것 */
  const grooves: [number, number][] = [];
  for (const [n, p] of done.entries()) {
    const { part, from } = made.blocks[n]!;
    if (p.kind === 'groove') {
      const [a, b, r] = [p.z, p.z + p.width, p.tool.r];
      grooves.push([a - tol, b + tol]);
      for (let k = 0; k <= 8; k++) {
        const z = a + r + tol + ((b - a - 2 * r - 2 * tol) * k) / 8;
        const w = wallsAt(solid, z);
        if (!w || Math.abs(w[1] - p.dia / 2) > tol) return bad('groove', part, from);
      }
      // 두 벽: 바로 밖은 바닥보다 굵다
      for (const [z, far] of [[a - 2 * tol, back], [b + 2 * tol, front]] as const) {
        const w = wallsAt(solid, z);
        if (Math.abs(z - far) > 2 * tol && z < front && w && w[1] < p.dia / 2 + tol && !grooves.some(([l, h]) => l < z && h > z)) return bad('groove', part, from);
      }
    } else if (p.kind === 'drill') {
      const r = p.tool.dia / 2;
      // 잘라 낸 데보다 깊은 몫은 남아 있지 않다
      const full = Math.max(p.z + r / Math.tan((p.tool.angle * Math.PI) / 360), cutoff ? cutoff.z : -Infinity, stock.left ? back : -Infinity) + tol;
      const [up, tip] = [full < front ? wallsAt(solid, full) : null, wallsAt(solid, p.z - 2 * tol)];
      if (full < front && (!up || up[0] < r - tol)) return bad('hole', part, from);
      if (!cutoff && p.z - 2 * tol > back && tip && tip[0] > tol && !done.some((o) => o !== p && o.kind === 'drill' && o.z < p.z) && !stock.inner && !stock.left) return bad('hole', part, from);
    } else if (p.kind === 'part') {
      const gap = facts.parted;
      if (!gap || gap.z < p.z - p.tool.width - tol || gap.z >= p.z || wallsAt(solid, p.z - p.tool.r - 2 * tol)) return bad('part', part, from);
      grooves.push([p.z - p.tool.width - tol, p.z + tol]);
    }
  }
  const skin: TurnFacts2['skin'] = { out: null, in: null };
  const sizes: Record<TurnSide, [number, number][]> = { out: [], in: [] };
  const form: TurnFacts2['form'] = { out: [], in: [] };
  for (const side of ['out', 'in'] as const) {
    let n = -1;
    for (const [k, p] of done.entries()) if ((p.kind === 'rough' || p.kind === 'finish') && p.side === side) n = k;
    if (n < 0) continue;
    yield;
    const { part, from } = made.blocks[n]!;
    const own = job.form?.[side];
    if (own) {
      const s = side === 'out' ? 1 : -1;
      const { bare = own.edges } = own;
      const mine = [...done.entries()].filter(([, p]) => p.side === side && (p.kind === 'rough' || p.kind === 'finish'));
      const goal = cuts.find((c) => c.part === part)!.after!;
      // 안이면 먼저 뚫은 구멍이 모양보다 굵은 데가 있다
      if (between(spansOf(bare, cuts.find((c) => c.part === part)!.surface!).whole, goal, tol).length) return bad('over', part, from);
      /** 652차: 앞 물림이 이미 이 모양보다 낮게 깎아 둔 데. 이 글이 깎은 것이 아니다 */
      const sunk = (z: number): boolean => !!start && [-2, 0, 2].some((by) => ((q) => !!q && s * (s > 0 ? q[1] : q[0]) < formAt(goal, z) - tol)(wallsAt(start, z + by * tol)));
      // 깎인 겉의 꺾이는 데마다: 벽의 자리가 허용만큼 다를 수 있으므로 앞뒤의 모양 가운데 낮은 것과 견준다
      const [zf, ze] = [job.face, goal[goal.length - 1]!.bx];
      for (let q: Slab | null = solid.find(ze); q && q.z0 < zf; q = q.next) {
        if (!q.iv.length) continue;
        for (const [z, w] of side === 'out' ? [[q.z0, q.iv[q.iv.length - 2]!], [q.z1, q.iv[q.iv.length - 1]!]] : [[q.z0, -q.iv[0]!], [q.z1, -q.iv[1]!]]) {
          if (z! < ze + 4 * tol || z! > zf - 4 * tol || grooves.some(([a, b]) => z! > a - tol && z! < b + tol) || (cutoff && z! < cutoff.z + 2 * tol) || sunk(z!)) continue;
          if (w! < [-2, 0, 2].reduce((low, by) => Math.min(low, formAt(goal, z! + by * tol)), Infinity) - 2 * tol) return { ...bad('over', part, from), at: [z!, 2 * Math.abs(w!)] };
        }
      }
      // 겉 전체를 지난 마지막 가공과, 그 뒤에 들어간 데만 깎은 것들
      const main = mine.reduce((q, [, p], i) => (p.tool.way === 'chuck' ? i : q), 0);
      for (const [k, p] of mine.slice(main)) {
        const b = made.blocks[k]!;
        const cut = cuts.find((c) => c.part === b.part)!;
        const way = p.tool.way === 'front' ? -1 : 1;
        const centers: Edge[] = [];
        for (let q = starts[k]!; q < (starts[k + 1] ?? m.count); q++) {
          if (m.kind[q] === MOVE_RAPID) continue;
          const [az, aw, bz, bw] = [m.points[q * 3 + 2]! + way * p.tool.r, s * m.points[q * 3]! + p.tool.r, m.points[q * 3 + 5]! + way * p.tool.r, s * m.points[q * 3 + 3]! + p.tool.r];
          const g = m.arc[q]!;
          if (m.kind[q] !== MOVE_ARC || g < 0) centers.push(lineEdge(az, aw, bz, bw));
          else {
            const [cz, cw] = [arcs.center[g * 3 + 2]! + way * p.tool.r, s * arcs.center[g * 3]! + p.tool.r];
            centers.push(arcEdge(cz, cw, Math.hypot(az - cz, aw - cw), Math.atan2(aw - cw, az - cz), s * arcs.sweep[g]!));
          }
        }
        /** 뒤의 가공이 다시 깎은 데 */
        const dug = made.blocks.slice(k + 1).flatMap((o) => ((c) => (c && job.parts[c.part]!.side === side ? (c.spans ?? []).map(({ edges: l }) => ({ from: l[0]!.ax, to: l[l.length - 1]!.bx })) : []))(cuts.find((c) => c.part === o.part)));
        for (const { edges, met } of cut.spans!) {
          // 앞의 가공이 더 깊이 깎아 둔 데는 이 가공이 닿지 않는다
          const gone = [...dug, ...between(edges, goal, tol / 2)];
          const seen = yield* seeForm({ side, edges, met, surface: cut.surface!, face: job.face, walls: (z) => wallsAt(solid, z), path: centers, r: p.tool.r, leave: p.kind === 'finish' ? 0 : p.leave, told: cut.left!, skip: (z) => grooves.some(([a, b]) => z > a - tol && z < b + tol) || gone.some((q) => z > q.to - tol && z < q.from + tol) || (!!cutoff && z < cutoff.z + 2 * tol) || (!!stock.left && z < back + 2 * tol) || sunk(z), drawn: bare, sharp: p.tool.lean ? sharpOf(p.tool.lean) : 2, tol });
          if ('fault' in seen) return { ...bad(seen.fault, b.part, b.from), at: [seen.at[0], 2 * Math.abs(seen.at[1])] };
          // 뒤의 가공이 통째로 다시 깎은 토막은 그 가공의 것으로 보인다
          for (const f of seen.facts) if (!dug.some((q) => f.z[0] <= q.from + tol && f.z[1] >= q.to - tol)) form[side].push(f);
          const had: [number, number] | null = skin[side];
          skin[side] = had ? [Math.min(had[0], seen.skin[0]), Math.max(had[1], seen.skin[1])] : seen.skin;
        }
      }
      // 앞을 향한 날이 마저 깎은 데도 제자리에
      form[side].sort((a, b) => b.z[0] - a.z[0]);
      continue;
    }
    const stairs = stairsOf(side === 'out' ? job.out : job.in, side);
    const cut = cuts.find((c) => c.part === part)!;
    const surface = side === 'out' ? stock.outer / 2 : Infinity;
    const want = (z: number): number => Math.min(surface, shapeAt(job.face, stairs, z));
    const w = (z: number): number | null => ((q) => (q ? (side === 'out' ? q[1] : -q[0]) : null))(wallsAt(solid, z));
    const last = stairs[stairs.length - 1]!.z;
    const { kind, leave } = job.parts[part]!;
    /** 이 쪽을 깎기 앞의 겉(w): 소재의 겉이나, 관의 벽과 드릴로 뚫은 구멍 */
    const before = (z: number): number => (side === 'out' ? stock.outer / 2 : -done.reduce((r, p) => (p.kind === 'drill' && z >= p.z + p.tool.dia / 2 / Math.tan((p.tool.angle * Math.PI) / 360) ? Math.max(r, p.tool.dia / 2) : r), stock.inner / 2));
    let [thin, thick] = [Infinity, 0];
    /** 재는 자리: 계단마다 고르게, 귀에서는 촘촘히 */
    const spots: number[] = [];
    stairs.forEach((s, k) => {
      const z0 = k ? stairs[k - 1]!.z : job.face;
      for (let q = 1; q < 24; q++) spots.push(s.z + ((z0 - s.z) * q) / 24);
      for (let q = 1; q < 16; q++) spots.push(z0 - (s.size * q) / 16, s.z + (s.root * q) / 16);
    });
    const room = cut.skin + 2 * tol;
    for (const z of spots) {
      if (z <= last + tol || z >= job.face - tol || grooves.some(([a, b]) => z > a - tol && z < b + tol) || (cutoff && z < cutoff.z)) continue;
      const have = w(z);
      if (have === null) return bad('over', part, from);
      // 벽의 자리가 허용만큼 다를 수 있으므로 그만큼 앞뒤의 모양과 견준다
      const low = Math.min(want(z), want(z + tol));
      const high = Math.max(want(z), want(z - (cut.skin > 0 ? room : tol)));
      if (have < low - tol) return bad('over', part, from);
      if (have > high + (cut.skin > 0 ? room : tol)) return bad('left', part, from);
      if (stairs.every((s, k) => Math.abs(z - s.z) > s.root + room && Math.abs(z - (k ? stairs[k - 1]!.z : job.face)) > s.size + room)) {
        // 남길 살보다 얇게 있던 데는 깎지 않았으므로 처음 두께 그대로다
        const had = before(z) - want(z);
        thin = Math.min(thin, have - want(z) + Math.max(0, leave - had));
        thick = Math.max(thick, have - want(z));
      }
    }
    if (thin < Infinity) {
      if (thin < (kind === 'finish' ? 0 : leave) - tol) return bad('over', part, from);
      if (thick > (kind === 'finish' ? 0 : cut.skin) + tol) return bad('left', part, from);
      skin[side] = [thin, thick];
    } else skin[side] = [0, cut.skin];
    // ── 표에 적을 치수: 곧은 데의 가운데에서 지름, 턱의 가운데 높이를 지나는 자리에서 Z ──
    stairs.forEach((s, k) => {
      const z0 = k ? stairs[k - 1]!.z : job.face;
      const mid = w((s.z + s.root + z0 - s.size) / 2);
      const next = k + 1 < stairs.length ? Math.min(stairs[k + 1]!.w, surface) : (w(s.z - 3 * tol) ?? s.w);
      const up = (next + s.w) / 2;
      let wall = NaN;
      if (up > s.w + tol) for (let q: Slab | null = solid.find(z0 - 1e-6); q; q = q.prev) {
        // 잘라 낸 자리는 턱이 아니다
        if (!q.iv.length) continue;
        const v = side === 'out' ? q.iv[q.iv.length - 1]! : -q.iv[1]!;
        if (v >= up) {
          wall = q.z1;
          break;
        }
      }
      sizes[side].push([mid === null ? NaN : 2 * Math.abs(mid), wall]);
    });
  }
  return { ok: true, facts: { deep, out: sizes.out, in: sizes.in, front, skin, form }, solid };
}
