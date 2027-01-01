/**
 * 653차: 지은 글을 다시 읽어, 구멍마다 들어간 공구의 차례 · 지름 · 깊이가 묶음에 넣은 대로인가(순수 셈). 하나라도 어긋나면 내지 않는다.
 *
 * 읽는 것은 구멍 공정 점검(holes.ts holesOf, 626차)이다: 길을 지은 셈(craft-holes.ts)의 깊이는 쓰지 않고, 다시 읽은 공구 끝의 Z에서 묶음에 넣은 값으로 되돌려 견준다.
 *
 * | 보는 것 | 어긋나면(text) |
 * |---|---|
 * | 자리마다 드는 공구가 센터 → 드릴 → 카운터보어 → 접시 → 리머 → 탭이나 나사 밀 그대로이고, 묶음에 없는 자리에 들지 않음 | order · stray |
 * | 드릴의 지름, 카운터보어의 지름, 리머의 지름(654차) | size |
 * | 온 지름의 깊이(관통이면 바닥을 지난 거리), 카운터보어의 바닥, 온전한 나사의 깊이, 자국과 접시의 지름, 리머가 온전히 넓힌 깊이 | deep |
 * | 막힌 나사와 리머에서 그 끝이 드릴의 온 지름이 끝나는 데보다 여유만큼 위에 있음 | bottom |
 * | 리머가 급속으로 나오지 않음(654차) | lead |
 * | 탭이 한 바퀴에 나아가는 거리가 피치와 같음. 나사 밀의 나선은 craft-thread-check.ts가 잰다(655차) | lead |
 * | 가장 깊은 끝이 받침에 닿지 않음 · 막힌 구멍이 바닥을 뚫지 않음 | rest |
 * | 다음 구멍으로 건너가는 높이가 안전 높이임 | hop |
 *
 * 일의 양: 이동 수 + 자리의 수.
 */
import type { CraftDoc } from './craft-check';
import { MINOR, drillFor, millFor, pointOf, reamFor, sinkFor, tapFor, tmillFor, type HoleJob, type HoleOp } from './craft-holes';
import { holesOf, type HoleKind, type HoleStep, type HoleTool } from './holes';
import { MOVE_RAPID, type NcArcs, type NcMoves, type NcTool } from './model';

export type HoleFault = 'order' | 'stray' | 'size' | 'deep' | 'bottom' | 'lead' | 'rest' | 'hop';
/** 묶음 하나를 다시 읽어 잰 것(모든 자리에서 같다): 공구마다 갈래 · 공구 번호 · 낸 지름(센터면 자국의 지름) · 끝의 Z · 온 지름의 Z */
export interface HoleSeen {
  steps: { kind: 'center' | 'drill' | 'cbore' | 'csink' | 'ream' | 'tap' | 'tmill'; tool: number; dia: number; tip: number; full: number; lead: number }[];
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
  const KIND = { center: 'center', drill: 'drill', bore: 'cbore', sink: 'csink', ream: 'ream', tap: 'tap', tmill: 'thread' } as const satisfies Record<HoleOp['role'], HoleKind>;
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
    const need = [...(s.mark === null || s.made ? [] : ['center']), ...(s.made ? [] : ['drill']), ...(s.bore ? ['cbore'] : []), ...(s.sink ? ['csink'] : []), ...(s.ream && !s.made ? ['ream'] : []), ...(s.thread && (!s.made || s.thread.mill) ? [s.thread.mill ? 'tmill' : 'tap'] : [])];
    /** 돌아서 판 카운터보어는 온 바퀴들로 읽힌다 */
    const have = (steps ?? []).map((q) => (q.kind === 'circle' ? 'cbore' : q.kind === 'thread' ? 'tmill' : q.kind!));
    if (have.join() !== need.join()) return fail('order', set, line, x, y);
    const at = (kind: string): HoleStep | undefined => steps![(have as string[]).indexOf(kind)];
    const no = (fault: HoleFault, q: HoleStep, ...v: number[]): HolesSeen => fail(fault, set, q.dives[0]!.line, x, y, ...v);
    /** 나 있는 구멍에 자리만 팠으면 드릴이 없다 */
    const drill = at('drill');
    const bit = drill && drillFor(tools, s)!;
    const full = drill ? drill.tip + pointOf(drill.dia, bit!.point) : 0;
    const tap = at('tap');
    const t = s.thread;
    let spare: number | null = null;
    if (drill) {
      if (!close(drill.dia, s.dia)) return no('size', drill, drill.dia, s.dia);
      if (s.end === 'thru' ? !close(B - full, j.over) : s.depth !== null && !close(T - full, s.depth)) return no('deep', drill, full);
      if (s.end === 'blind' && drill.tip < B - tol) return no('rest', drill, drill.tip, B);
    }
    const ream = at('ream');
    if (ream && s.ream) {
      const cut = ream.tip + reamFor(tools, s.ream.dia)!.lead;
      if (!close(ream.dia, s.ream.dia) || s.dia >= s.ream.dia) return no('size', ream, ream.dia, s.dia);
      if (s.ream.depth === null ? !close(B - cut, j.over) : !close(T - cut, s.ream.depth)) return no('deep', ream, cut);
      if (s.end === 'blind') {
        spare = ream.tip - full;
        if (spare < j.spare - tol || spare < -tol / 2) return no('bottom', ream, ream.tip, full);
      }
      // 나오는 이동: 살이 있는 높이에서 급속이면 겉이 긁힌다
      for (const d of ream.dives) for (let i = d.move; i < m.count && m.line[i]! < lines[opAt(d.line)]![1]; i++) {
        if (m.points[i * 3 + 5]! <= m.points[i * 3 + 2]! + tol) continue;
        if (m.kind[i] === MOVE_RAPID && m.points[i * 3 + 2]! < T - tol) return no('lead', ream, m.points[i * 3 + 2]!);
        break;
      }
    }
    const sunk = at('csink');
    const cone = sunk && sinkFor(tools, s.sink!.angle)!.cone;
    /** 접시가 윗면에 낸 지름 */
    const mouth = cone ? cone.tip + 2 * (T - sunk!.tip) * Math.tan((cone.point * Math.PI) / 360) : 0;
    if (sunk && !close(mouth, s.sink!.dia)) return no('deep', sunk, sunk.tip);
    if (tap && t) {
      const row = tapFor(tools, t)!;
      const cut = tap.tip + row.lead * t.pitch;
      if (!close(tap.dia, t.dia) || s.dia >= t.dia || s.dia < t.dia - MINOR * t.pitch - tol) return no('size', tap, s.dia, tap.dia);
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
    const mill = at('tmill');
    if (mill && t) {
      // 온 바퀴를 도는 데의 가장 낮은 끝. 들어가거나 나오는 반원은 거기서 피치의 1/4을 더 내려간다
      const row = tmillFor(tools, t)!;
      const cut = mill.tip + row.tip + t.pitch / 2;
      // 관용 나사의 밑구멍은 깊이마다 견준다(craft-thread.ts)
      if (s.dia >= t.dia || (!t.pipe && s.dia < t.dia - MINOR * t.pitch - tol)) return no('size', mill, s.dia, t.dia);
      if (!close(cut, t.depth === null ? B : T - t.depth)) return no('deep', mill, cut);
      if (s.end === 'blind') {
        spare = mill.tip - t.pitch / 4 - full;
        if (spare < j.spare - tol || spare < -tol / 2) return no('bottom', mill, mill.tip, full);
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
    const low = steps!.reduce((q, o) => Math.min(q, o.tip - (o === mill ? t!.pitch / 4 : 0)), Infinity);
    if (!s.made && s.end === 'thru' && low < B - tol && !(j.under !== null && low > B - j.under)) return no('rest', steps![0]!, low, B - (j.under ?? 0));
    out[set] ??= { steps: steps!.map((q, i) => ({ kind: have[i] as 'drill', tool: q.tool, dia: q === center ? mark : q === sunk ? mouth : q === mill ? tmillFor(tools, t!)!.size : q.dia, tip: q === mill ? q.tip - t!.pitch / 4 : q.tip, full: q === drill ? full : q.tip, lead: q === tap || q === mill ? t!.pitch : 0 })), spare, below: B - low };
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
