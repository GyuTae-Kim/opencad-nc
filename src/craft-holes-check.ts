/**
 * 653차: 지은 글을 다시 읽어, 구멍마다 들어간 공구의 차례 · 지름 · 깊이가 묶음에 넣은 대로인가(순수 셈). 하나라도 어긋나면 내지 않는다.
 *
 * 읽는 것은 구멍 공정 점검(holes.ts holesOf, 626차)이다: 길을 지은 셈(craft-holes.ts)의 깊이는 쓰지 않고, 다시 읽은 공구 끝의 Z에서 묶음에 넣은 값으로 되돌려 견준다.
 *
 * | 보는 것 | 어긋나면(text) |
 * |---|---|
 * | 자리마다 드는 공구가 센터 → 드릴 → 카운터보어 → 탭 그대로이고, 묶음에 없는 자리에 들지 않음 | order · stray |
 * | 드릴의 지름, 카운터보어의 지름 | size |
 * | 온 지름의 깊이(관통이면 바닥을 지난 거리), 카운터보어의 바닥, 온전한 나사의 깊이, 자국의 지름 | deep |
 * | 막힌 나사에서 탭의 끝이 드릴의 온 지름이 끝나는 데보다 여유만큼 위에 있음 | bottom |
 * | 탭이 한 바퀴에 나아가는 거리가 피치와 같음 | lead |
 * | 가장 깊은 끝이 받침에 닿지 않음 · 막힌 구멍이 바닥을 뚫지 않음 | rest |
 * | 다음 구멍으로 건너가는 높이가 안전 높이임 | hop |
 *
 * 일의 양: 이동 수 + 자리의 수.
 */
import type { CraftDoc } from './craft-check';
import { MINOR, drillFor, millFor, pointOf, tapFor, type HoleJob, type HoleOp } from './craft-holes';
import { holesOf, type HoleKind, type HoleStep, type HoleTool } from './holes';
import { MOVE_RAPID, type NcArcs, type NcMoves, type NcTool } from './model';

export type HoleFault = 'order' | 'stray' | 'size' | 'deep' | 'bottom' | 'lead' | 'rest' | 'hop';
/** 묶음 하나를 다시 읽어 잰 것(모든 자리에서 같다): 공구마다 갈래 · 공구 번호 · 낸 지름(센터면 자국의 지름) · 끝의 Z · 온 지름의 Z */
export interface HoleSeen {
  steps: { kind: 'center' | 'drill' | 'cbore' | 'tap'; tool: number; dia: number; tip: number; full: number; lead: number }[];
  /** 막힌 나사: 탭의 끝에서 드릴의 온 지름이 끝나는 데까지 */
  spare: number | null;
  /** 소재의 바닥에서 가장 깊은 끝까지(바닥 밑이면 양수) */
  below: number;
}
export type HolesSeen = { ok: true; sets: HoleSeen[] } | { ok: false; fault: HoleFault; set: number; at: number[]; line: number };

export interface HoleDoc extends CraftDoc {
  kind: 'gcode' | 'heidenhain';
  moves: CraftDoc['moves'] & Pick<NcMoves, 'wcs'>;
  arcs: NcArcs;
  tools: readonly NcTool[];
}
/** ops = 이 묶음들에서 편 가공들. 그 가공들의 줄 [처음, 끝)과 안전 높이 */
export function* seeHoles(j: HoleJob, ops: readonly HoleOp[], lines: readonly (readonly [from: number, to: number])[], safe: number, doc: HoleDoc): Generator<void, HolesSeen> {
  const { moves: m } = doc;
  const tol = 0.01 / j.mm;
  const close = (a: number, b: number): boolean => Math.abs(a - b) <= tol;
  const { top: T, bottom: B, tools } = j;
  /** 그 줄이 몇째 가공의 것인가(다른 가공의 줄이면 -1) */
  const opAt = (line: number): number => {
    for (const [k, [a, b]] of lines.entries()) if (line >= a && line < b) return k;
    return -1;
  };
  /** 읽은 문서의 공구 번호 → 이 상자의 공구 */
  const own = new Map<number, HoleTool>();
  const KIND = { center: 'center', drill: 'drill', bore: 'cbore', tap: 'tap' } as const satisfies Record<HoleOp['role'], HoleKind>;
  for (let i = 0; i < m.count; i++) {
    if (i % 4096 === 4095) yield;
    const k = opAt(m.line[i]!);
    if (k < 0 || own.has(m.tool[i]!)) continue;
    const { role, part } = ops[k]!;
    const t = part.tool;
    own.set(m.tool[i]!, { number: m.tool[i]!, name: '', dia: t.dia, angle: t.cone?.point ?? 180, flat: t.cone?.tip ?? 0, kind: KIND[role], by: 'user', ...(role === 'tap' ? { tap: { dia: t.dia, pitch: part.pitch!, from: 'name' as const } } : {}) });
  }
  const got = yield* holesOf([{ nc: doc as never, tools: own }], { same: tol, spare: 0, limit: null, bottom: null });
  const fail = (fault: HoleFault, set: number, line: number, ...at: number[]): HolesSeen => ({ ok: false, fault, set, at, line });

  // ── 자리마다 ──
  const want = j.sets.flatMap((s, set) => s.spots.map(([x, y]) => ({ x, y, set, steps: null as HoleStep[] | null }))).sort((a, b) => a.x - b.x);
  const find = (x: number, y: number): (typeof want)[number] | undefined => {
    let [lo, hi] = [0, want.length];
    while (lo < hi) ((mid) => (want[mid]!.x < x - tol ? (lo = mid + 1) : (hi = mid)))((lo + hi) >> 1);
    for (; lo < want.length && want[lo]!.x <= x + tol; lo++) if (Math.hypot(want[lo]!.x - x, want[lo]!.y - y) <= tol) return want[lo]!;
    return undefined;
  };
  for (const [k, s] of got.sites.entries()) {
    if (k % 512 === 511) yield;
    // 같은 자리에 든 다른 가공의 공구는 이 상자의 줄이 아니면 보지 않는다
    const steps = s.steps.filter((q) => opAt(q.dives[0]!.line) >= 0);
    if (!steps.length) continue;
    const spot = find(s.u, s.v);
    if (!spot || spot.steps) return fail('stray', spot?.set ?? -1, steps[0]!.dives[0]!.line, s.u, s.v);
    spot.steps = steps;
  }
  const leads = new Map<number, number>();
  for (let k = 0; k < (doc.taps?.length ?? 0); k += 3) leads.set(doc.taps![k]!, doc.taps![k + 2]!);
  const out: (HoleSeen | null)[] = j.sets.map(() => null);
  for (const [k, { x, y, set, steps }] of want.entries()) {
    if (k % 512 === 511) yield;
    const s = j.sets[set]!;
    const line = steps?.[0]?.dives[0]!.line ?? -1;
    const need = [...(s.mark === null ? [] : ['center']), 'drill', ...(s.bore ? ['cbore'] : []), ...(s.thread ? ['tap'] : [])];
    /** 돌아서 판 카운터보어는 온 바퀴들로 읽힌다 */
    const have = (steps ?? []).map((q) => (q.kind === 'circle' || q.kind === 'thread' ? 'cbore' : q.kind!));
    if (have.join() !== need.join()) return fail('order', set, line, x, y);
    const at = (kind: string): HoleStep | undefined => steps![(have as string[]).indexOf(kind)];
    const no = (fault: HoleFault, q: HoleStep, ...v: number[]): HolesSeen => fail(fault, set, q.dives[0]!.line, x, y, ...v);
    const drill = at('drill')!;
    const bit = drillFor(tools, s)!;
    if (!close(drill.dia, s.dia)) return no('size', drill, drill.dia, s.dia);
    const full = drill.tip + pointOf(drill.dia, bit.point);
    const tap = at('tap');
    const t = s.thread;
    if (s.end === 'thru' ? !close(B - full, j.over) : s.depth !== null && !close(T - full, s.depth)) return no('deep', drill, full);
    if (s.end === 'blind' && drill.tip < B - tol) return no('rest', drill, drill.tip, B);
    let spare: number | null = null;
    if (tap && t) {
      const row = tapFor(tools, t)!;
      const cut = tap.tip + row.lead * t.pitch;
      if (!close(tap.dia, t.dia) || s.dia >= t.dia || s.dia < t.dia - MINOR * t.pitch - tol) return no('size', tap, drill.dia, tap.dia);
      if (t.depth === null ? !close(B - cut, j.over) : !close(T - cut, t.depth)) return no('deep', tap, cut);
      if (s.end === 'blind') {
        spare = tap.tip - full;
        if (spare < j.spare - tol || spare < -tol / 2) return no('bottom', tap, tap.tip, full);
      }
      for (const d of tap.dives) {
        const lead = leads.get(d.move) ?? 0;
        if (!(Math.abs(lead / t.pitch - 1) * (T - tap.tip) <= tol)) return no('lead', tap, lead, t.pitch);
      }
    }
    const bore = at('cbore');
    if (bore && s.bore) {
      if (!close(bore.dia, s.bore.dia) || !millFor(tools, s.bore.dia)) return no('size', bore, bore.dia, s.bore.dia);
      if (!close(T - bore.tip, s.bore.depth)) return no('deep', bore, bore.tip);
    }
    const center = at('center');
    const mark = center ? ((c) => c.tip + 2 * (T - center.tip) * Math.tan((c.point * Math.PI) / 360))(tools.center!.cone) : 0;
    if (center && !close(mark, s.mark!)) return no('deep', center, center.tip);
    const low = steps!.reduce((q, o) => Math.min(q, o.tip), Infinity);
    if (s.end === 'thru' && low < B - tol && !(j.under !== null && low > B - j.under)) return no('rest', drill, low, B - (j.under ?? 0));
    out[set] ??= { steps: steps!.map((q, i) => ({ kind: have[i] as 'drill', tool: q.tool, dia: q === center ? mark : q.dia, tip: q.tip, full: q === drill ? full : q.tip, lead: q === tap ? t!.pitch : 0 })), spare, below: B - low };
  }
  // ── 건너가는 높이 ──
  for (let i = 0; i < m.count; i++) {
    if (i % 4096 === 4095) yield;
    if (m.kind[i] !== MOVE_RAPID || opAt(m.line[i]!) < 0) continue;
    const p = (k: number): number => m.points[i * 3 + k]!;
    if (Math.hypot(p(3) - p(0), p(4) - p(1)) > tol && Math.min(p(2), p(5)) < safe - tol) {
      const spot = find(p(3), p(4));
      if (spot) return fail('hop', spot.set, m.line[i]!, p(3), p(4), Math.min(p(2), p(5)));
    }
  }
  return { ok: true, sets: out.map((q) => q!) };
}
