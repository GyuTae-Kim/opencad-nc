/**
 * 646차: 지은 글을 다시 읽은 것이 넣은 치수 그대로인가(순수 셈). 하나라도 어긋나면 내지 않는다.
 *
 * 1. 적으려던 이동과 하나하나 같고, 공구 · 길이 보정 · 회전수 · 이송 · 좌표계가 넣은 값이다(samePlan).
 * 2. 가공마다 **읽은 길에서** 치수를 다시 잰다: 넣은 테두리를 넘지 않았는지(over), 테두리에서 가장 멀리 남은 살(left), 안에 깎이지 않은 데가 있는지(island), 가장 깊은 바닥(deep), 층의 깊이. 모두 0.01 mm 안이어야 한다.
 *    높이 지도는 칸보다 잔 것을 모르므로 쓰지 않는다. 평면의 거리는 요소(곧은 것 · 원호)에서 바로 잰다.
 * 3. 급속이 소재를 지나지 않는다: 소재를 처음부터 깎아 보는 엔진(sim/engine.ts)으로 본다.
 * 4. 655차: 나사 밀이 앞의 가공이 걷지 않은 살에 들지 않는다: 같은 엔진으로 나사 밀링의 앞뒤 높이를 견줘, 산이 될 데 말고 낮아진 데가 있는지 본다. 나사의 길은 craft-thread-check.ts가 잰다.
 * 5. 657차: 새긴 글자를 읽은 길에서 다시 읽어 글자마다 획의 표와 견준다(craft-letter-check.ts).
 * 6. 658차: 홈 깎기는 읽은 길의 점마다 가운데 줄까지의 거리에서 폭을 잰다(craft-slot-check.ts). 높이 지도에는 T홈의 머리가 담기지 않으므로 소재를 깎아 볼 때 커터는 목의 굵기로 본다: 머리가 살에 닿는지는 거기서 따로 잰다.
 *
 * 7. 661차: 3D 모형의 황삭은 여기서 층의 깊이와 바닥, 살 위로 곧게 누르며 내려가는 데가 있는지를 본다. 모형을 파먹는지와 남은 살은 세모를 들고 있는 워커가 본다(craft-solid-check.ts).
 *
 * **섬**(깎이지 않은 데)은 비스듬한 줄들을 그어, 줄마다 공구가 지난 구간을 이어 붙여 빈틈을 찾는다. 줄의 사이는 공구 반지름의 반이고 길과 나란하지 않으므로, 줄 사이로 숨는 섬은 반지름의 반보다 작은 것뿐이다.
 *
 * 일의 양: 이동 수 + 테두리의 점 × 곁의 토막 + (크기 ÷ 공구 반지름) × 곁의 토막.
 */
import { airOf, drawn, drills, follows, inside, rim, shapeOf, stockShape, threadSpots, type CraftCut, type CraftJob, type CraftPart, type Shape } from './craft';
import { measureDraw, measureEdge, measureLine } from './craft-draw-check';
import { pastOf } from './craft-edge';
import { measureLetters, type LetterFault } from './craft-letter-check';
import { measureSlot, type SlotFact, type SlotFault } from './craft-slot-check';
import { pressed } from './craft-solid-check';
import { tipOf } from './craft-reach';
import { measureThread, type ThreadFact, type ThreadFault } from './craft-thread-check';
import type { CraftHead, CraftText } from './craft-write';
import { FLAG_CYCLE, FLAG_MACHINE_EST, FLAG_START_EST, FLAG_TOOL_LENGTH, MOVE_ARC, MOVE_RAPID, type NcArcs, type NcHoles, type NcMoves } from './model';
import { Shelf, arcEdge, distanceTo, lengthOf, lineEdge, pointAt, type Edge } from './rest-curve';
import { SimEngine } from './sim/engine';
import { HeightGrid, gridFor } from './sim/grid';
import { prepareTool } from './sim/tool';

/** 다시 읽은 문서에서 보는 것 */
export interface CraftDoc {
  units: 'mm' | 'inch';
  dialect: string;
  moves: Pick<NcMoves, 'count' | 'kind' | 'points' | 'line' | 'tool' | 'feed' | 'spindle' | 'flags' | 'arc' | 'hNum'>;
  arcs: Pick<NcArcs, 'center' | 'plane' | 'sweep'>;
  holes?: NcHoles;
  /** 탭마다 [들어가는 이동, 회전수, 한 바퀴에 나아가는 거리] */
  taps?: readonly number[];
  offs?: readonly number[];
  warnItems: readonly { text: string; line: number }[];
}
export type CraftFault = 'read' | 'path' | 'state' | 'warn' | 'over' | 'left' | 'island' | 'deep' | 'step' | 'hole' | 'rapid' | 'tab' | 'line' | 'edge' | 'solid' | 'press' | ThreadFault | LetterFault | SlotFault;
/** 가공 하나를 읽은 길에서 다시 잰 것 */
export interface CraftFact {
  part: number;
  /** 깎인 크기(가로 · 세로, 둥글면 지름). 구멍이면 [수, 지름], 선이면 [길이, 지름], 모따기면 [폭, 깊이] */
  size: [number, number];
  floor: number;
  /** 테두리에 남은 살: 가장 얇은 데와 가장 두꺼운 데(귀) */
  thin: number;
  thick: number;
  /** 가장 깊은 층 */
  step: number;
  /** 648차: 붙임살로 남는 살의 아래와 위(없으면 null) */
  tab?: [number, number] | null;
  /** 651차: 모따기의 층마다 날에 수직으로 먹은 두께 */
  bites?: number[];
  /** 655차: 나사 밀링에서 읽은 나사 */
  thread?: ThreadFact;
  /** 657차: 읽은 길에서 자리마다 도로 읽은 글 */
  said?: string[];
  /** 658차: 읽은 길에서 잰 홈 */
  slot?: SlotFact;
}
/** grid = 다시 읽은 글로 깎은 소재의 높이 */
export type CraftSeen = { ok: true; facts: CraftFact[]; grid: HeightGrid } | { ok: false; fault: CraftFault; part: number; line: number; text?: string };

/** 공구를 기계 끝까지 올리는 줄의 높이를 어림해 그렸다는 말은 잘못이 아니다 */
const LIFTED = /기계 좌표 쪽 이동 — 작업 원점의 기계 위치를 몰라/;
/** 길이 보정 번호를 공구 번호와 다르게 넣었으면 그렇다고 하는 말도 */
const OWN_H = /인데 공구 길이 보정이 H/;

/** 이동마다 켜져 있는 공구 보정의 번호(model.ts offs — 해석기가 도는 동안 적은 것). 적은 것이 없으면 -1 */
export function offsetsOf(offs: readonly number[] | undefined, count: number): Int32Array {
  const out = new Int32Array(count).fill(-1);
  for (let k = 0; k < (offs?.length ?? 0); k += 2) out.fill(offs![k + 1]!, offs![k]!, offs![k + 2] ?? count);
  return out;
}

/** 읽은 문서의 공구 번호 → 넣은 공구(이름으로 부른 공구는 해석기가 번호를 붙인다) */
export function toolsOf(job: CraftJob, made: CraftText, m: CraftDoc['moves']): Map<number, CraftPart['tool']> {
  const tools = new Map<number, CraftPart['tool']>();
  for (let k = 0, b = 0; k < m.count; k++) {
    while (b < made.blocks.length - 1 && m.line[k]! >= made.blocks[b]!.to) b++;
    const [t, was] = [job.parts[made.blocks[b]!.part]!.tool, tools.get(m.tool[k]!)];
    // 더브테일의 깊이가 다르면 윗면에서의 지름도 다르다: 가장 가는 것으로 본다
    if (!was || (t.dove && t.shank! < was.shank!)) tools.set(m.tool[k]!, t);
  }
  return tools;
}

/** from = 둘째 물림이면 첫 물림이 바닥까지 잘라 낸 데를 비운 소재(격자의 마디마다의 높이 — craft-flip.ts leftOver) */
export function* checkCraft(job: CraftJob, cuts: readonly CraftCut[], made: CraftText, head: CraftHead, now: CraftDoc, from: Float32Array | null = null): Generator<void, CraftSeen> {
  const m = now.moves;
  const mm = head.inch ? 25.4 : 1;
  /** 넣은 치수와 달라도 되는 만큼 */
  const tol = 0.01 / mm;
  const bad = (fault: CraftFault, part: number, line: number, text?: string): CraftSeen => ({ ok: false, fault, part, line, ...(text === undefined ? {} : { text }) });
  if (now.units !== (head.inch ? 'inch' : 'mm')) return bad('read', -1, -1);
  const ownH = job.parts.some((p) => p.tool.h !== null);
  for (const x of now.warnItems) if (!LIFTED.test(x.text) && !(ownH && OWN_H.test(x.text))) return bad('warn', -1, x.line, x.text);

  // ── 1. 적으려던 이동 그대로인가 ──
  const near = (a: number, b: number, by = (head.inch ? 1e-4 : 1e-3) * 0.6): boolean => Math.abs(a - b) <= by;
  let i = 0;
  // Sinumerik의 날 번호 D. H는 이동마다의 hNum에 있고, Heidenhain은 공구를 부르는 번호가 곧 보정이다
  const edge = head.dialect === 'siemens' ? offsetsOf(now.offs, m.count) : null;
  const facts: CraftFact[] = [];
  const cycled = (line: number): boolean => made.blocks.some((b) => b.holes && line >= b.holes[0] && line < b.holes[1]);
  /** 기계 끝을 오가는 것과 가공의 줄이 아닌 것(공구를 부른 뒤 첫 자리로)은 견주지 않는다: 온 자리는 다음 이동의 출발점으로 본다 */
  const own = (k: number): boolean => made.blocks.some((b) => m.line[k]! >= b.from && m.line[k]! < b.to) && !(m.flags[k]! & FLAG_MACHINE_EST);
  for (const [n, b] of made.blocks.entries()) {
    const p = job.parts[b.part]!;
    const { tool: t } = p;
    const h = t.h ?? (/^\d+$/.test(t.call) ? Number(t.call) : -1);
    let q = b.plan[0];
    for (; i < m.count && m.line[i]! < b.to; i++) {
      if (i % 4096 === 4095) yield;
      if (!own(i)) continue;
      const line = m.line[i]!;
      const cut = m.kind[i] !== MOVE_RAPID;
      // 탭의 이송은 피치로 따로 견준다(drilled)
      const wrong = Math.abs(Math.abs(m.spindle[i]!) - t.spin) > 0.5 || (cut && p.cycle !== 'tap' && Math.abs(m.feed[i]! - (m.flags[i]! & FLAG_CYCLE || cycled(line) ? t.plunge : (made.plan[q]?.feed ?? NaN))) > 1e-3 * Math.max(1, t.feed)) || (head.dialect !== 'grbl' && /^\d+$/.test(t.call) && m.tool[i] !== Number(t.call)) || (['fanuc', 'haas', 'linuxcnc', 'mach3'].includes(head.dialect) && (m.hNum[i] !== h || !(m.flags[i]! & FLAG_TOOL_LENGTH))) || (edge !== null && edge[i] !== 1);
      if (cycled(line)) {
        if (wrong) return bad('state', b.part, line);
        continue;
      }
      const w = made.plan[q];
      if (!w || q >= b.plan[1]) return bad('path', b.part, line);
      const at = (k: number): number => m.points[i * 3 + k]!;
      const from = made.plan[q - 1];
      if (m.kind[i] !== w.kind || !near(at(3), w.x) || !near(at(4), w.y) || !near(at(5), w.z) || (q > b.plan[0] && from && !(near(at(0), from.x) && near(at(1), from.y) && near(at(2), from.z)) && !(m.flags[i]! & FLAG_START_EST))) return bad('path', b.part, line);
      if (w.arc) {
        const g = m.arc[i]!;
        if (g < 0 || now.arcs.plane[g] || !near(now.arcs.center[g * 3]!, w.arc.cx) || !near(now.arcs.center[g * 3 + 1]!, w.arc.cy) || Math.abs(now.arcs.sweep[g]! - w.arc.sweep) > 0.05 + Math.min(1, (head.inch ? 3e-4 : 3e-3) / Math.max(1e-9, Math.hypot(w.x - w.arc.cx, w.y - w.arc.cy)))) return bad('path', b.part, line);
      }
      if (wrong) return bad('state', b.part, line);
      q++;
    }
    if (q !== b.plan[1]) return bad('path', b.part, b.from);
    // ── 2. 읽은 길에서 다시 잰다 ──
    const seen = p.scan ? yield* scanned(p, cuts[n]!, b, now, job.safe, tol) : p.solid ? yield* roughed(p, cuts[n]!, b, now, tol) : p.slot ? yield* slotted(job, cuts, n, b, now, tol) : p.kind === 'letter' ? yield* read(p, cuts[n]!, b, now, tol) : p.kind === 'thread' ? yield* milled(p, cuts[n]!, b, now, tol) : drawn(p.kind) || follows(p.kind) ? yield* traced(job, p, cuts[n]!, b, now, tol) : drills(p.kind) ? drilled(cuts[n]!, p, b, now, tol) : yield* measured(job, p, cuts[n]!, b, now, tol);
    if ('fault' in seen) return seen;
    facts.push(seen);
  }

  // ── 3. 급속 ──
  const s = stockShape(job);
  const box = gridFor({ min: [s.x - s.hx, s.y - s.hy, job.stock.bottom], max: [s.x + s.hx, s.y + s.hy, job.stock.top] }, 512);
  const grid = new HeightGrid(box);
  const tools = toolsOf(job, made, m);
  const cutting = (on: HeightGrid): SimEngine => new SimEngine(
    { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: now.arcs.center, arcPlane: now.arcs.plane, arcSweep: now.arcs.sweep, entry: true },
    on,
    (k) => ((t) => prepareTool({ kind: t.cone ? 'drill' : t.ball ? 'ball' : t.nose ? 'bull' : 'flat', diameter: t.shank ?? t.dia, corner: t.nose ?? 0, angle: t.cone?.point ?? 118, tip: t.cone?.tip ?? 0 }))(tools.get(k)!),
    { rapidTol: tol, maxCheckpoints: 1, checkpointWork: Infinity },
  );
  const engine = cutting(grid);
  for (const b of made.blocks) {
    const p = job.parts[b.part]!;
    if (p.solid) {
      // 661차: 곧게만 내려가는 이송마다, 그 앞까지 깎은 높이에서 공구의 밑에 살이 있나
      for (let k = 0; k < m.count; k++) {
        const at = (i: number): number => m.points[k * 3 + i]!;
        if (m.line[k]! < b.from || m.line[k]! >= b.to || m.kind[k] === MOVE_RAPID || at(0) !== at(3) || at(1) !== at(4) || at(5) >= at(2)) continue;
        while (!engine.advance({ move: k, frac: 0 }, 8)) yield;
        if (pressed(tipOf(p.tool.dia, p.tool.nose ?? 0), grid.spec, grid.h, at(3), at(4), at(5), tol)) return bad('press', b.part, m.line[k]!);
      }
      continue;
    }
    if (p.kind !== 'thread' || p.thread!.made) continue;
    let k = 0;
    while (k < m.count && m.line[k]! < b.from) k++;
    while (!engine.advance({ move: k, frac: 0 }, 8)) yield;
    const was = grid.h.slice();
    while (k < m.count && m.line[k]! < b.to) k++;
    while (!engine.advance({ move: k, frac: 0 }, 8)) yield;
    if (solid(p, grid, was, tol)) return bad('solid', b.part, b.from);
  }
  while (!engine.advance({ move: m.count, frac: 0 }, 8)) yield;
  let hit = engine.events[0];
  if (hit && from?.length === grid.h.length) {
    // 659차: 네모난 소재에서 걸렸으면 첫 물림이 남긴 소재에서 다시 본다. 잘라 낸 데로 내려가는 급속을 소재를 지난다고 하지 않게(돌려주는 높이는 네모난 소재의 것 그대로다: 앞뒤를 이어 볼 때 쓴다)
    const left = new HeightGrid(box);
    left.restore({ h: from, mark: new Uint8Array(from.length) });
    const again = cutting(left);
    while (!again.advance({ move: m.count, frac: 0 }, 8)) yield;
    hit = again.events[0];
  }
  if (hit) return bad('rapid', made.blocks.find((b) => m.line[Math.max(0, hit.move)]! < b.to)?.part ?? -1, m.line[Math.max(0, hit.move)]!);
  return { ok: true, facts, grid };
}

function* traced(job: CraftJob, p: CraftPart, cut: CraftCut, b: CraftText['blocks'][number], now: CraftDoc, tol: number): Generator<void, CraftFact | Extract<CraftSeen, { ok: false }>> {
  const s = stockShape(job);
  const got = p.kind === 'line' ? yield* measureLine(p, cut, b, now.moves, now.arcs, tol) : p.kind === 'edge' ? yield* measureEdge(p, cut, p.draw!.edge!.done ? p.draw!.edge!.done.prior / 2 : job.parts.reduce((q, x) => Math.max(q, x.tool.dia / 2), 0), b, now.moves, now.arcs, tol) : yield* measureDraw(p, cut, [s.x - s.hx, s.y - s.hy, s.x + s.hx, s.y + s.hy], job.stock.bottom, b, now.moves, now.arcs, tol);
  return 'fault' in got ? { ok: false, fault: got.fault, part: b.part, line: got.line } : { part: b.part, ...got };
}
/** n = 몇째 글 토막(cuts의 차례)인가 */
function* slotted(job: CraftJob, cuts: readonly CraftCut[], n: number, b: CraftText['blocks'][number], now: CraftDoc, tol: number): Generator<void, CraftFact | Extract<CraftSeen, { ok: false }>> {
  const cut = cuts[n]!;
  const p = job.parts[cut.part]!;
  const past = cuts.slice(0, n).flatMap((c) => ((q) => (q.kind === 'tee' || q.kind === 'thread' || q.kind === 'edge' || q.letter ? [] : drills(q.kind) ? [{ r: q.tool.dia / 2, runs: c.holes.map(([x, y]) => ({ e: lineEdge(x, y, x, y), z: q.floor + (q.cycle === 'flat' || q.cycle === 'ream' ? 0 : q.tool.dia / 2) })), floors: [] }] : [pastOf(c, q.tool.dia / 2)]))(job.parts[c.part]!));
  const got = yield* measureSlot(p, cut.top, b.from, b.to, now.moves, now.arcs, job.mm ?? 1, tol, job.clear, airOf(past, job, p));
  return 'fault' in got ? { ok: false, fault: got.fault, part: b.part, line: got.line } : { part: b.part, size: [lineLength(p), got.fact.wide[1]], floor: got.floor, thin: got.thin, thick: got.thick, step: got.step, slot: got.fact };
}
/** 661차: 3D 모형의 황삭: 가장 깊은 바닥과, 옆으로 깎은 높이들의 사이. 읽은 이동 수에 비례 */
function* roughed(p: CraftPart, cut: CraftCut, b: CraftText['blocks'][number], { moves: m }: CraftDoc, tol: number): Generator<void, CraftFact | Extract<CraftSeen, { ok: false }>> {
  const levels = new Set<number>();
  let deep = Infinity;
  for (let i = 0; i < m.count; i++) {
    if (i % 65_536 === 65_535) yield;
    if (m.line[i]! < b.from || m.line[i]! >= b.to || m.kind[i] === MOVE_RAPID) continue;
    const z = m.points[i * 3 + 5]!;
    deep = Math.min(deep, z);
    if (m.points[i * 3 + 2] === z) levels.add(z);
  }
  if (Math.abs(deep - cut.low!) > tol || deep < p.floor - tol) return { ok: false, fault: 'deep', part: b.part, line: b.from };
  let [step, was] = [0, cut.top];
  for (const z of [...levels].sort((x, y) => y - x)) {
    step = Math.max(step, was - z);
    was = z;
  }
  return step > p.down + tol ? { ok: false, fault: 'step', part: b.part, line: b.from } : { part: b.part, size: [0, 0], floor: deep, thin: 0, thick: 0, step };
}
/** 662차: 다듬기: 가장 낮은 높이와, 옆으로 가는 급속이 모두 안전 높이에 있는지(살을 지나는 급속은 아래에서 소재를 깎아 보며 다시 본다) */
function* scanned(p: CraftPart, cut: CraftCut, b: CraftText['blocks'][number], { moves: m }: CraftDoc, safe: number, tol: number): Generator<void, CraftFact | Extract<CraftSeen, { ok: false }>> {
  let deep = Infinity;
  for (let i = 0; i < m.count; i++) {
    if (i % 65_536 === 65_535) yield;
    if (m.line[i]! < b.from || m.line[i]! >= b.to || m.flags[i]! & FLAG_MACHINE_EST) continue;
    const at = (k: number): number => m.points[i * 3 + k]!;
    if (m.kind[i] === MOVE_RAPID) {
      if (Math.hypot(at(3) - at(0), at(4) - at(1)) > tol && Math.min(at(2), at(5)) < safe - tol) return { ok: false, fault: 'rapid', part: b.part, line: m.line[i]! };
      continue;
    }
    deep = Math.min(deep, at(5));
  }
  if (Math.abs(deep - cut.low!) > tol || deep < p.floor - tol) return { ok: false, fault: 'deep', part: b.part, line: b.from };
  return { part: b.part, size: [0, 0], floor: deep, thin: 0, thick: 0, step: 0 };
}
const lineLength = (p: CraftPart): number => p.slot!.line.reduce((q, e) => q + lengthOf(e), 0);
function* read(p: CraftPart, cut: CraftCut, b: CraftText['blocks'][number], now: CraftDoc, tol: number): Generator<void, CraftFact | Extract<CraftSeen, { ok: false }>> {
  const got = yield* measureLetters(p, cut, b, now.moves, now.arcs, tol);
  return 'fault' in got ? { ok: false, fault: got.fault, part: b.part, line: got.line } : { part: b.part, size: [got.count, cut.letter!.wide], floor: got.floor, thin: 0, thick: 0, step: got.step, said: got.said };
}
function* milled(p: CraftPart, cut: CraftCut, b: CraftText['blocks'][number], now: CraftDoc, tol: number): Generator<void, CraftFact | Extract<CraftSeen, { ok: false }>> {
  const got = yield* measureThread(p, cut.top, cut.low!, threadSpots(p), b.from, b.to, now.moves, now.arcs, tol);
  return 'fault' in got ? { ok: false, fault: got.fault, part: b.part, line: got.line } : { part: b.part, size: [got.fact.root, got.fact.pitch], floor: got.floor, thin: 0, thick: 0, step: cut.deep, thread: got.fact };
}
/** 나사 밀이 낮춘 데가 산이 될 데(밑구멍이나 기둥의 겉에서 골까지)의 밖에도 있나. 칸 하나 반만큼은 겉에 걸친 것이다. 일의 양: 마디 수 + 낮아진 마디 × 곁의 자리 */
function solid(p: CraftPart, { h, spec: s }: HeightGrid, was: Float32Array, tol: number): boolean {
  const t = p.thread!;
  const inner = t.side === 'in';
  const edge = 1.5 * Math.max(s.dx, s.dy);
  const size = Math.max(t.root, t.bare) + 2 * edge;
  const cells = new Map<string, (readonly [number, number])[]>();
  const key = (i: number, j: number): string => `${i} ${j}`;
  for (const q of threadSpots(p)) {
    const k = key(Math.floor(q[0] / size), Math.floor(q[1] / size));
    cells.set(k, [...(cells.get(k) ?? []), q]);
  }
  for (let k = 0; k < h.length; k++) {
    if (was[k]! - h[k]! <= tol) continue;
    const [x, y] = [s.x0 + (k % s.nx) * s.dx, s.y0 + Math.floor(k / s.nx) * s.dy];
    const [u, v] = [Math.floor(x / size), Math.floor(y / size)];
    let d = Infinity;
    for (let i = u - 1; i <= u + 1; i++) for (let j = v - 1; j <= v + 1; j++) for (const [a, b] of cells.get(key(i, j)) ?? []) d = Math.min(d, Math.hypot(x - a, y - b));
    if (inner ? d < t.bare / 2 - edge : d > t.bare / 2 + edge) return true;
  }
  return false;
}
function drilled(cut: CraftCut, p: CraftPart, b: CraftText['blocks'][number], now: CraftDoc, tol: number): CraftFact | Extract<CraftSeen, { ok: false }> {
  const no = (line: number): Extract<CraftSeen, { ok: false }> => ({ ok: false, fault: 'hole', part: b.part, line });
  const { moves: m, holes: h } = now;
  /** 구멍마다 [X, Y, 가장 깊은 데] */
  const got: [number, number, number][] = [];
  const close = (a: number, c: number): boolean => Math.abs(a - c) <= tol;
  const inside = (line: number): boolean => line >= b.from && line < b.to;
  // LinuxCNC의 G33.1은 사이클이 아니라 이동이다
  if (b.holes && h?.line.subarray(0, h.count).some((l) => inside(l))) {
    for (let k = 0; h && k < h.count; k++) {
      if (h.line[k]! < b.holes[0] || h.line[k]! >= b.holes[1]) continue;
      const [x, y, z, u, v, w] = [h.top[k * 3]!, h.top[k * 3 + 1]!, h.top[k * 3 + 2]!, h.bottom[k * 3]!, h.bottom[k * 3 + 1]!, h.bottom[k * 3 + 2]!];
      if (!close(x, u) || !close(y, v) || !close(z, cut.near)) return no(h.line[k]!);
      got.push([u, v, w]);
    }
  } else
    for (let i = 0; i < m.count; i++) {
      if (m.line[i]! < b.from || m.line[i]! >= b.to || m.kind[i] === MOVE_RAPID) continue;
      const [x, y, z] = [m.points[i * 3 + 3]!, m.points[i * 3 + 4]!, m.points[i * 3 + 5]!];
      const last = got[got.length - 1];
      if (last && close(last[0], x) && close(last[1], y)) last[2] = Math.min(last[2], z);
      else got.push([x, y, z]);
    }
  if (got.length !== cut.holes.length) return no(b.from);
  for (const [k, [x, y]] of cut.holes.entries()) if (!close(got[k]![0], x) || !close(got[k]![1], y) || !close(got[k]![2], p.floor)) return no(b.from);
  // 653차: 탭이면 구멍마다 한 바퀴에 나아간 거리가 피치인가. 나사의 끝까지 쌓인 어긋남으로 잰다
  if (p.cycle === 'tap') {
    const own = (now.taps ?? []).flatMap((v, k, all) => (k % 3 === 0 && inside(m.line[v]!) ? [[v, all[k + 2]!] as const] : []));
    if (own.length !== cut.holes.length) return no(b.from);
    for (const [v, lead] of own) if (!(Math.abs(lead / p.pitch! - 1) * (cut.near - p.floor) <= tol)) return no(m.line[v]!);
  }
  // 깊은 구멍이면 정말 나눠 들어가는가
  let step = 0;
  for (let i = 0; i < m.count; i++) if (inside(m.line[i]!) && m.kind[i] !== MOVE_RAPID) step = Math.max(step, m.points[i * 3 + 2]! - m.points[i * 3 + 5]!);
  if (p.cycle === 'peck' && step > p.q + (cut.near - cut.top) + tol) return { ...no(b.from), fault: 'step' };
  return { part: b.part, size: [got.length, p.tool.dia], floor: got[0]![2], thin: 0, thick: 0, step };
}

function* measured(job: CraftJob, p: CraftPart, cut: CraftCut, b: CraftText['blocks'][number], now: CraftDoc, tol: number): Generator<void, CraftFact | Extract<CraftSeen, { ok: false }>> {
  const { moves: m, arcs } = now;
  const no = (fault: CraftFault, line = b.from): Extract<CraftSeen, { ok: false }> => ({ ok: false, fault, part: b.part, line });
  const r = p.tool.dia / 2;
  const stock = stockShape(job);
  const outer = p.kind === 'boss' || p.kind === 'disc';
  const s = p.kind === 'face' ? stock : shapeOf(p);
  /** 깎아야 하는 쪽으로 테두리에서 떨어진 거리 */
  const room = (x: number, y: number): number => (outer ? -1 : 1) * inside(s, x, y);
  const want = p.floor + p.under;
  let [deep, thin, n0] = [Infinity, Infinity, 0];
  const low: Edge[] = [];
  /** 옆으로 깎는 이동의 높이들(층) */
  const levels = new Set<number>();
  for (let i = 0; i < m.count; i++) {
    if (m.line[i]! < b.from || m.line[i]! >= b.to || m.kind[i] === MOVE_RAPID) continue;
    if (++n0 % 256 === 0) yield;
    const at = (k: number): number => m.points[i * 3 + k]!;
    const g = m.arc[i]!;
    let e: Edge;
    if (m.kind[i] === MOVE_ARC && g >= 0) {
      const [cx, cy] = [arcs.center[g * 3]!, arcs.center[g * 3 + 1]!];
      e = arcEdge(cx, cy, Math.hypot(at(0) - cx, at(1) - cy), Math.atan2(at(1) - cy, at(0) - cx), arcs.sweep[g]!);
    } else e = lineEdge(at(0), at(1), at(3), at(4));
    const z = Math.min(at(2), at(5));
    deep = Math.min(deep, z);
    if (z < cut.top - tol && p.kind !== 'face') {
      // 테두리까지의 거리는 볼록하거나(밖) 오목하다(안): 곧은 이동의 가장 가까운 데는 끝이거나, 셋으로 나눠 찾는다
      let least = Math.min(room(e.ax, e.ay), room(at(3), at(4)));
      const f = (q: number): number => room(...pointAt(e, q));
      // 거리는 길보다 빨리 바뀌지 않는다: 길이의 반을 빼고도 지금의 가장 가까운 데보다 멀면 볼 것이 없다
      if (least - lengthOf(e) / 2 > r + thin) least = Infinity;
      else if (e.r) for (let k = 1, n = Math.max(2, Math.ceil(Math.abs(e.sweep) / (2 * Math.acos(Math.max(0, 1 - tol / 8 / Math.max(tol, e.r)))))); k < n; k++) least = Math.min(least, f(k / n));
      else if (outer) {
        let [lo, hi] = [0, 1];
        for (let k = 0; k < 40; k++) {
          const [u, v] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
          if (f(u) < f(v)) hi = v;
          else lo = u;
        }
        least = Math.min(least, f(lo));
      }
      if (least - r < p.leave - tol) return no('over', m.line[i]!);
      thin = Math.min(thin, least - r);
    }
    if (Math.abs(at(2) - at(5)) < tol && Math.hypot(at(3) - at(0), at(4) - at(1)) + e.r > tol) levels.add(at(5));
    if (at(2) < want + tol && at(5) < want + tol) low.push(e);
  }
  if (Math.abs(deep - want) > tol) return no('deep');
  // 층마다의 깊이: 옆으로 깎은 높이들의 사이
  let [step, was] = [0, cut.top];
  for (const z of [...levels].sort((a, c) => c - a)) {
    if (z >= cut.top - tol) continue;
    step = Math.max(step, was - z);
    was = z;
  }
  if (step > p.down + tol) return no('step');
  yield;

  // ── 테두리에 남은 살 ──
  const shelf = new Shelf<null>(2 * r);
  for (const [k, e] of low.entries()) {
    if (k % 32 === 31) yield;
    shelf.add(e, null);
  }
  let thick = 0;
  let n = 0;
  if (p.kind !== 'face')
    for (const [x, y] of rim(s, r / 2)) {
      if (++n % 500 === 0) yield;
      let best = Infinity;
      const far = r + cut.corner + tol;
      shelf.near(x, y, far, (e) => {
        best = Math.min(best, distanceTo(e, x, y));
        return false;
      });
      if (best > far) return no('left');
      thick = Math.max(thick, best - r);
    }
  // ── 섬 ──
  const skin = p.kind === 'face' ? tol / 2 : cut.corner + tol;
  const hole = yield* gaps(low, r, stock, s, p.kind === 'face' ? 'all' : outer ? 'out' : 'in', skin, tol);
  if (hole) return no('island');
  const over = outer ? -2 : 2;
  const size: [number, number] = p.kind === 'face' ? [2 * stock.hx, 2 * stock.hy] : [2 * s.hx - over * thin, 2 * s.hy - over * thin];
  return { part: b.part, size, floor: deep, thin: p.kind === 'face' ? 0 : thin, thick, step };
}

/** 비스듬한 줄마다 공구가 지난 구간을 이어 붙여, 깎아야 하는데 지나지 않은 데가 있나 */
function* gaps(low: readonly Edge[], r: number, stock: Shape, s: Shape, side: 'all' | 'in' | 'out', skin: number, tol: number): Generator<void, boolean> {
  const turn = 0.52 + (side === 'all' ? 0 : s.turn);
  const [c, q] = [Math.cos(turn), Math.sin(turn)];
  const [u, v] = [(x: number, y: number): number => x * c + y * q, (x: number, y: number): number => y * c - x * q];
  /** 곧은 토막들: 원호는 처짐이 tol의 1/8인 현으로 나누고, 반지름을 그만큼 넉넉히 본다 */
  const pieces: [number, number, number, number][] = [];
  const sag = tol / 8;
  let made = 0;
  for (const e of low) {
    if (pieces.length > made + 20_000) {
      made = pieces.length;
      yield;
    }
    const n = e.r ? Math.max(1, Math.ceil(Math.abs(e.sweep) / (2 * Math.acos(Math.max(0, 1 - sag / Math.max(sag, e.r)))))) : 1;
    let [x, y] = [e.ax, e.ay];
    for (let k = 1; k <= n; k++) {
      const [a, b] = pointAt(e, k / n);
      pieces.push([u(x, y), v(x, y), u(a, b), v(a, b)]);
      [x, y] = [a, b];
    }
  }
  const wide = r + sag;
  const area = side === 'in' ? s : stock;
  const reach = Math.hypot(area.hx, area.hy);
  const mv = v(area.x, area.y);
  const rows = Math.ceil((4 * reach) / r);
  const gap = (2 * reach) / rows;
  /** 줄마다의 토막 번호 */
  const bins: number[][] = Array.from({ length: rows }, () => []);
  for (const [k, [, v0, , v1]] of pieces.entries()) {
    if (k % 20_000 === 19_999) yield;
    const [a, b] = [Math.floor((Math.min(v0, v1) - wide - mv + reach) / gap), Math.ceil((Math.max(v0, v1) + wide - mv + reach) / gap)];
    for (let j = Math.max(0, a); j <= Math.min(rows - 1, b); j++) bins[j]!.push(k);
  }
  /** 볼록한 것 안의 거리가 at보다 큰 구간(가운데에서 두 쪽으로 반씩 좁혀 간다) */
  const span = (x: Shape, y: number, at: number): [number, number] | null => {
    const f = (a: number): number => inside(x, a * c - y * q, a * q + y * c) - at;
    const mid0 = u(x.x, x.y);
    const far = Math.hypot(x.hx, x.hy) + Math.abs(at) + 1;
    let [lo, hi] = [mid0 - far, mid0 + far];
    for (let k = 0; k < 60; k++) {
      const [a, b] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
      if (f(a) < f(b)) lo = a;
      else hi = b;
    }
    const top = (lo + hi) / 2;
    if (!(f(top) > 0)) return null;
    const end = (out: number): number => {
      let [a, b] = [top, out];
      for (let k = 0; k < 50; k++) {
        const x0 = (a + b) / 2;
        if (f(x0) > 0) a = x0;
        else b = x0;
      }
      return a;
    };
    return [end(mid0 - far), end(mid0 + far)];
  };
  for (let j = 0; j < rows; j++) {
    if (j % 4 === 3) yield;
    const y = mv - reach + (j + 0.5) * gap;
    const all = span(area, y, side === 'in' ? skin : skin / 2);
    if (!all) continue;
    const mid = side === 'out' ? span(s, y, -skin) : null;
    const need: [number, number][] = mid ? [[all[0], Math.min(all[1], mid[0])], [Math.max(all[0], mid[1]), all[1]]] : [all];
    const have: [number, number][] = [];
    for (const k of bins[j]!) {
      const [u0, v0, u1, v1] = pieces[k]!;
      const got = band(u0, v0, u1, v1, y, wide);
      if (got) have.push(got);
    }
    have.sort((a, b) => a[0] - b[0]);
    for (const [a, b] of need) {
      if (b - a <= tol) continue;
      let at = a;
      for (const [lo, hi] of have) {
        if (lo > at + tol) break;
        at = Math.max(at, hi);
      }
      if (at < b - tol) return true;
    }
  }
  return false;
}
/** 토막에서 w 안인 점들 가운데 높이 y의 줄에 있는 구간 */
function band(u0: number, v0: number, u1: number, v1: number, y: number, w: number): [number, number] | null {
  let [lo, hi] = [Infinity, -Infinity];
  for (const [u, v] of [[u0, v0], [u1, v1]] as const) {
    const h = w * w - (y - v) * (y - v);
    if (h >= 0) [lo, hi] = [Math.min(lo, u - Math.sqrt(h)), Math.max(hi, u + Math.sqrt(h))];
  }
  const len = Math.hypot(u1 - u0, v1 - v0);
  if (len > 1e-12 && Math.abs(v1 - v0) > 1e-12 * len) {
    // 두 옆면과 줄이 만나는 데(토막의 길이 안에서)
    const [dx, dy] = [(u1 - u0) / len, (v1 - v0) / len];
    for (const s of [-1, 1]) {
      const [a, b] = [u0 - s * dy * w, v0 + s * dx * w];
      const t = (y - b) / dy;
      if (t >= 0 && t <= len) [lo, hi] = [Math.min(lo, a + dx * t), Math.max(hi, a + dx * t)];
    }
  } else if (Math.abs(y - v0) <= w) [lo, hi] = [Math.min(lo, u0, u1), Math.max(hi, u0, u1)];
  return lo <= hi ? [lo, hi] : null;
}
