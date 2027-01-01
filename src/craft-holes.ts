/**
 * 653차: 도면의 구멍을 종류마다 한 묶음으로 짓는다(순수 셈) — 묶음마다 넣은 종류와 깊이에서 센터 · 드릴 · 카운터보어 · 접시 · 리머 · 탭의 차례와 깊이를 셈해 가공(craft.ts CraftPart)들로 편다(접시와 리머는 654차).
 * 도면에서 묶음을 읽는 것은 hole-sets.ts, 글은 craft-write.ts, 지은 글을 다시 읽어 구멍마다 재는 것은 craft-holes-check.ts, 화면은 src/app/craft-holes-ui.ts다.
 *
 * 앱은 밑구멍의 지름 · 회전수 · 이송 · 깊이를 지어 내지 않는다. 넣은 것에서 셈한다(T = 구멍의 윗면, B = 소재의 바닥, D = 나사의 바깥지름, P = 피치):
 *
 * | 공구 | 끝의 Z |
 * |---|---|
 * | 센터 | T − (자국의 지름 − 끝 지름) ÷ 2 ÷ tan(날의 각 ÷ 2). 모따기를 겸하면 자국의 지름이 모따기의 지름이다 |
 * | 드릴 | 온 지름이 갈 데 − 반지름 ÷ tan(끝 각 ÷ 2) |
 * | 온 지름이 갈 데 | 관통: B − 더 나갈 거리. 막힌 구멍: T − 깊이. 막힌 나사와 리머: 그 끝 − 여유(도면이 드릴의 깊이를 적었으면 그것. 그보다 얕으면 짓지 않는다) |
 * | 탭 | 막힌 나사: T − 나사의 깊이 − 앞 끝의 산 수 × P. 끝까지 내는 나사: B − 더 나갈 거리 − 앞 끝의 산 수 × P |
 * | 나사 밀(655차) | T − 나사의 깊이(끝까지 내면 소재의 두께) − 3P/4 − 앞 끝에서 첫 산의 가운데까지(craft-thread.ts). 탭보다 얕아서 막힌 구멍의 바닥 가까이까지 산을 낸다. 왼나사와 관용 나사(656차)는 이것으로만 짓는다. 테이퍼 나사의 기준면은 카운터보어가 있으면 그 바닥, 없으면 T다 |
 * | 카운터보어 | T − 깊이. 공구의 지름이 같으면 곧게, 가늘면 나선으로 내려가 돌아서 |
 * | 접시 | T − (접시의 지름 − 끝 지름) ÷ 2 ÷ tan(각 ÷ 2). 도면의 각과 공구의 각이 다르면 짓지 않는다: 지름이 맞아도 머리가 뜨거나 묻힌다 |
 * | 리머 | 온전히 넓힐 데 − 앞 끝의 기운 길이. 막힌 구멍: T − 깊이. 관통: B − 더 나갈 거리 |
 *
 * 리머는 넣은 이송으로 들어갔다 같은 이송으로 나온다(빠르게 빼면 겉이 긁힌다). 앞 드릴의 지름과 남길 살은 사람이 저마다 넣고, 둘이 맞지 않으면 짓지 않는다.
 *
 * **차례**: 센터 → 드릴 → 카운터보어 → 접시 → 리머 → 탭 → 나사 밀. 공구 하나는 한 단계에만 쓰이므로, 단계마다 공구를 모으면 구멍마다의 차례를 지키면서 공구를 가장 적게 바꾼다. 다음 구멍으로는 늘 안전 높이로 건너간다.
 *
 * 656차: 앞 물림에서 뚫은 구멍(made)에도 나사 밀로 나사를 낼 수 있다. 그 구멍이 정말 있는지와 지름은 craft-flip.ts가 첫 글로 깎은 것에서 본다. 관용 나사에서 밑구멍이 가는지 굵은지는 깊이마다 달라 craft-thread.ts가 말한다.
 *
 * 나사의 안지름은 D − 1.082532 P다(60도 산, 산의 높이 H = P × √3 ÷ 2에서 5/8 H씩 두 쪽). 밑구멍이 그보다 가늘면 탭의 골까지 살에 닿으므로 짓지 않는다. 그 위에서 얼마로 할지는 사람이 정한다.
 *
 * 일의 양: 자리의 수 × 곁의 자리(겹치는지).
 */
import type { CraftPart, CraftTool } from './craft';
import type { Cone } from './craft-edge';
import { taperOf, tipDepth, type PipeMill, type ThreadMill } from './craft-thread';

export interface HoleSpec {
  spots: [x: number, y: number][];
  kind: 'drill' | 'tap' | 'ream';
  end: 'thru' | 'blind';
  /** 654차: 구멍은 앞 물림에서 이미 냈다. 카운터보어나 접시, 나사 밀로 내는 나사(656차)만 한다(dia = 나 있는 구멍의 지름) */
  made?: boolean;
  /** 드릴의 지름 */
  dia: number;
  /** 온 지름이 갈 깊이(윗면에서). 막힌 구멍이면 있어야 하고, 막힌 나사이면 도면이 적었을 때만 */
  depth: number | null;
  /** 나사: 온전한 산이 있을 깊이(관통 구멍에서 null이면 바닥까지). 655차: mill = 탭이 아니라 나사 밀로 낸다, left = 왼나사(나사 밀로만) */
  thread: { dia: number; pitch: number; depth: number | null; mill?: boolean; left?: boolean; /** 656차: 관용 나사(dia는 기준면의 바깥지름) */ pipe?: Pick<PipeMill, 'kind' | 'gauge' | 'more'> | null } | null;
  /** 이 면에서 팔 카운터보어만 */
  bore: { dia: number; depth: number } | null;
  /** 654차: 이 면에서 팔 접시(온 각, 도) */
  sink?: { dia: number; angle: number } | null;
  /** 654차: 리머의 지름과 온전히 넓힐 깊이(관통 구멍에서 null이면 바닥까지). kind가 ream일 때만 */
  ream?: { dia: number; depth: number | null } | null;
  /** 센터 자국의 지름(하지 않으면 null) */
  mark: number | null;
}
type Bit = Pick<CraftTool, 'call' | 'h' | 'dia' | 'spin' | 'plunge'>;
export interface HoleTools {
  center: (Bit & { cone: Cone }) | null;
  drills: (Bit & { point: number; q: number | null })[];
  /** bore = 팔 카운터보어의 지름. 공구가 그보다 가늘면 돌아서 판다 */
  mills: (Bit & { bore: number; feed: number; side: number; down: number; angle: number })[];
  /** lead = 앞 끝의 온전하지 않은 산의 수 */
  taps: (Omit<Bit, 'plunge'> & { pitch: number; lead: number; name: string })[];
  /** 654차: 접시 공구(각마다 하나. dia = 가장 굵은 데의 지름), 리머(lead = 앞 끝의 기운 길이, leave = 지름으로 남길 살) */
  sinks?: (Bit & { cone: Cone })[];
  reams?: (Bit & { lead: number; leave: number })[];
  /** 655차: 나사마다의 나사 밀. dia = 나사의 바깥지름, size = 공구의 지름 */
  tmills?: (Bit & Pick<ThreadMill, 'pitch' | 'left' | 'root' | 'rows' | 'tip' | 'teeth' | 'load' | 'neck' | 'reach' | 'shares' | 'up'> & { size: number; name: string; /** 656차 */ pipe?: Pick<PipeMill, 'kind' | 'angle' | 'full' | 'slant'> | null })[];
}
export interface HoleJob {
  top: number;
  bottom: number;
  /** 관통에서 온 지름이 바닥을 지나 더 나갈 거리, 탭의 끝에서 드릴의 온 지름이 끝나는 데까지의 여유 */
  over: number;
  spare: number;
  /** 소재의 바닥에서 받침까지(바닥 밑으로 나가는 것이 없으면 null이어도 된다) */
  under: number | null;
  sets: HoleSpec[];
  tools: HoleTools;
  mm: number;
}
export type HoleRole = 'center' | 'drill' | 'bore' | 'sink' | 'ream' | 'tap' | 'tmill';
/** 묶음 하나에서 공구마다의 끝과 온 지름의 Z */
interface HoleDepths {
  center: number | null;
  tip: number;
  full: number;
  bore: number | null;
  sink: number | null;
  ream: number | null;
  /** 탭이나 나사 밀의 끝 */
  tap: number | null;
  /** 탭이 온전한 산을 낼 깊이까지의 Z */
  thread: number | null;
}
export interface HoleOp {
  role: HoleRole;
  part: CraftPart;
  sets: number[];
}
export type HoleReason = 'pilot-big' | 'pilot-thin' | 'bore-small' | 'bore-deep' | 'bore-thread' | 'pilot-short' | 'mill-short' | 'left-tap' | 'pipe-tap' | 'thread-deep' | 'depth' | 'break' | 'rest' | 'under' | 'mark' | 'mark-bore' | 'mill' | 'lap' | 'point' | 'sink-angle' | 'sink-small' | 'sink-tool' | 'sink-tip' | 'sink-deep' | 'sink-bore' | 'mark-sink' | 'ream-thin' | 'ream-leave' | 'ream-short' | 'ream-deep' | 'made' | 'made-tap';
/** set = 몇째 묶음(-1이면 모두의 값) */
export interface HoleWhyNot {
  set: number;
  text: HoleReason;
  at: number[];
}

const RAD = Math.PI / 180;
const TINY = 1e-9;
/** 60도 산의 안지름까지: 바깥지름에서 피치의 몇 배를 빼나 */
export const MINOR = (Math.sqrt(3) * 5) / 8;
const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
/** 끝이 뾰족한 날의 끝에서 온 지름까지 */
export const pointOf = (dia: number, angle: number, tip = 0): number => (dia - tip) / 2 / Math.tan((angle / 2) * RAD);
export const drillFor = (t: HoleTools, s: Pick<HoleSpec, 'dia'>): HoleTools['drills'][number] | undefined => t.drills.find((d) => same(d.dia, s.dia));
export const millFor = (t: HoleTools, dia: number): HoleTools['mills'][number] | undefined => t.mills.find((d) => same(d.bore, dia));
export const tapFor = (t: HoleTools, s: { dia: number; pitch: number }): HoleTools['taps'][number] | undefined => t.taps.find((d) => same(d.dia, s.dia) && same(d.pitch, s.pitch));
/** 655차: 그 나사의 나사 밀 */
export const tmillFor = (t: HoleTools, s: { dia: number; pitch: number; left?: boolean; pipe?: { kind: string } | null }): NonNullable<HoleTools['tmills']>[number] | undefined => t.tmills?.find((d) => same(d.dia, s.dia) && same(d.pitch, s.pitch) && d.left === !!s.left && d.pipe?.kind === s.pipe?.kind);
/** 온 각이 같은 접시 공구 */
export const sinkFor = (t: HoleTools, angle: number): NonNullable<HoleTools['sinks']>[number] | undefined => t.sinks?.find((d) => same(d.cone.point, angle));
export const reamFor = (t: HoleTools, dia: number): NonNullable<HoleTools['reams']>[number] | undefined => t.reams?.find((d) => same(d.dia, dia));
/** 다 깎은 구멍의 지름: 리머나 나사가 지난 뒤 */
const doneDia = (s: HoleSpec): number => Math.max(s.dia, s.ream?.dia ?? 0, s.thread?.dia ?? 0);

/** 묶음 하나의 깊이들 */
function depthsOf(j: HoleJob, s: HoleSpec): HoleDepths {
  const { top: T, bottom: B, over, spare, tools } = j;
  const tap = s.thread && tapFor(tools, s.thread);
  const reach = tap ? tap.lead * s.thread!.pitch : 0;
  const mill = s.thread?.mill ? tmillFor(tools, s.thread) : undefined;
  // 나사 밀은 끝까지 온전한 산을 내므로 바닥을 더 지날 것이 없다
  const thread = s.thread ? (s.thread.depth === null ? B - (s.thread.mill ? 0 : over) : T - s.thread.depth) : null;
  const end = thread === null ? null : s.thread!.mill ? T - tipDepth({ depth: T - thread, pitch: s.thread!.pitch, tip: mill?.tip ?? 0 }) : thread - reach;
  const ream = s.ream ? (s.ream.depth === null ? B - over : T - s.ream.depth) - (reamFor(tools, s.ream.dia)?.lead ?? 0) : null;
  const last = end ?? ream;
  const full = s.end === 'thru' ? B - over : s.depth !== null ? T - s.depth : last === null ? T : last - spare;
  const bit = drillFor(tools, s);
  const { center: c } = tools;
  return { center: s.mark === null || !c ? null : T - pointOf(s.mark, c.cone.point, c.cone.tip), tip: full - (bit ? pointOf(bit.dia, bit.point) : 0), full, bore: s.bore && T - s.bore.depth, sink: s.sink ? T - pointOf(s.sink.dia, s.sink.angle, sinkFor(tools, s.sink.angle)?.cone.tip ?? 0) : null, ream, tap: end, thread };
}

export function planHoles(j: HoleJob): { ok: true; ops: HoleOp[]; depths: HoleDepths[] } | { ok: false; whys: HoleWhyNot[] } {
  const whys: HoleWhyNot[] = [];
  const no = (set: number, text: HoleReason, ...at: number[]): void => void whys.push({ set, text, at });
  const { top: T, bottom: B, tools, sets } = j;
  const { center: c } = tools;
  const depths = sets.map((s) => depthsOf(j, s));
  for (const d of tools.drills) if (!(d.point > 0 && d.point < 180)) no(-1, 'point', d.point);
  for (const [k, s] of sets.entries()) {
    const d = depths[k]!;
    const { thread: t, bore, mark, sink, ream } = s;
    const wide = doneDia(s);
    if (sink) {
      const tool = sinkFor(tools, sink.angle);
      if (bore) no(k, 'sink-bore');
      if (sink.dia < wide + TINY) no(k, 'sink-small', sink.dia, wide);
      if (!tool) no(k, 'sink-angle', sink.angle, tools.sinks?.[0]?.cone.point ?? 0);
      else if (sink.dia > tool.dia + TINY || sink.dia < tool.cone.tip + TINY) no(k, 'sink-tool', sink.dia, tool.cone.tip, tool.dia);
      // 끝의 평평한 데가 나 있는 구멍보다 넓으면 접시의 밑에 턱이 진다
      else if (tool.cone.tip > s.dia + TINY) no(k, 'sink-tip', tool.cone.tip, s.dia);
      else if (d.sink! < (s.end === 'blind' ? d.full : B) - TINY) no(k, 'sink-deep', T - d.sink!, T - (s.end === 'blind' ? d.full : B));
    }
    if (t?.pipe && !t.mill) no(k, 'pipe-tap');
    // 테이퍼 날은 기준면의 위에서 더 굵다
    const room = t ? t.dia + taperOf(t) * ((tmillFor(tools, t)?.rows ?? 1) + 1) * t.pitch : 0;
    if (t && bore && bore.dia < room + TINY) no(k, 'bore-thread', bore.dia, room);
    if (s.made) {
      // 나 있는 구멍에 자리나 나사만 낸다
      if (!bore && !sink && !t) no(k, 'made');
      if (t) {
        if (s.dia > t.dia - TINY) no(k, 'pilot-big', s.dia, t.dia);
        if (!t.mill) no(k, t.left ? 'left-tap' : 'made-tap');
        if (t.depth !== null && T - t.depth < B - TINY) no(k, 'thread-deep', t.depth, T - B);
        if (d.tap! < B - TINY) {
          if (j.under === null) no(k, 'under', B - d.tap!);
          else if (d.tap! < B - j.under + TINY) no(k, 'rest', B - d.tap!, j.under);
        }
      }
      if (bore && bore.dia < wide + TINY) no(k, 'bore-small', bore.dia, wide);
      if (bore && !(bore.depth > 0)) no(k, 'depth', bore.depth);
      else if (bore && d.bore! < B + TINY) no(k, 'bore-deep', bore.depth, T - B);
      const mill = bore && millFor(tools, bore.dia);
      if (mill && mill.dia > bore.dia + TINY) no(k, 'mill', mill.dia, bore.dia);
      continue;
    }
    // ── 지름 ──
    if (ream) {
      const tool = reamFor(tools, ream.dia);
      if (s.dia > ream.dia - TINY) no(k, 'ream-thin', s.dia, ream.dia);
      else if (tool && Math.abs(ream.dia - s.dia - tool.leave) > 0.005 / j.mm) no(k, 'ream-leave', s.dia, ream.dia - s.dia, tool.leave);
      if (bore && bore.dia < ream.dia + TINY) no(k, 'bore-small', bore.dia, ream.dia);
    }
    if (t) {
      const minor = t.dia - MINOR * t.pitch;
      if (s.dia > t.dia - TINY) no(k, 'pilot-big', s.dia, t.dia);
      else if (!t.pipe && s.dia < minor - TINY) no(k, 'pilot-thin', s.dia, minor);
    }
    if (bore && bore.dia < s.dia + TINY) no(k, 'bore-small', bore.dia, s.dia);
    // ── 깊이 ──
    if (s.end === 'blind' && s.depth !== null && !(s.depth > 0)) no(k, 'depth', s.depth);
    if (d.full > T - TINY) no(k, 'depth', T - d.full);
    if (t && d.tap !== null) {
      if (t.left && !t.mill) no(k, 'left-tap');
      if (s.end === 'blind' && d.full > d.tap - j.spare + TINY) no(k, t.mill ? 'mill-short' : 'pilot-short', T - d.full, T - d.tap + j.spare);
      // 관통 구멍에 깊이를 적은 나사: 바닥보다 깊이 적었으면 잘못 적은 것이다
      if (t.depth !== null && T - t.depth < B - TINY) no(k, 'thread-deep', t.depth, T - B);
    }
    if (ream && d.ream !== null) {
      if (ream.depth !== null && !(ream.depth > 0)) no(k, 'depth', ream.depth);
      if (s.end === 'blind' && d.full > d.ream - j.spare + TINY) no(k, 'ream-short', T - d.full, T - d.ream + j.spare);
      if (ream.depth !== null && T - ream.depth < B - TINY) no(k, 'ream-deep', ream.depth, T - B);
    }
    if (bore && d.bore! < Math.max(B, s.end === 'blind' ? d.full : B) + TINY) no(k, 'bore-deep', bore.depth, T - Math.max(B, s.end === 'blind' ? d.full : B));
    if (s.end === 'blind' && d.tip < B + TINY) no(k, 'break', d.tip, B);
    const low = Math.min(d.tip, d.tap ?? Infinity, d.ream ?? Infinity);
    if (low < B - TINY && s.end === 'thru') {
      if (j.under === null) no(k, 'under', B - low);
      else if (low < B - j.under + TINY) no(k, 'rest', B - low, j.under);
    }
    // ── 센터 ──
    if (mark !== null && c) {
      if (mark > c.dia + TINY || mark < c.cone.tip + TINY) no(k, 'mark', mark, c.cone.tip, c.dia);
      else if (d.center! < (s.end === 'blind' ? d.full : B) - TINY) no(k, 'mark', mark, c.cone.tip, c.dia);
      // 카운터보어보다 넓은 자국은 그 모서리를 모따기한다
      if (bore && mark > bore.dia + TINY) no(k, 'mark-bore', mark, bore.dia);
      // 각이 다른 자국이 구멍보다 넓으면 접시의 비탈에 턱이 남는다
      if (sink && mark > s.dia + TINY && !same(c.cone.point, sink.angle)) no(k, 'mark-sink', mark, s.dia);
      else if (sink && mark > sink.dia + TINY) no(k, 'mark-sink', mark, sink.dia);
    }
    const mill = bore && millFor(tools, bore.dia);
    if (mill && mill.dia > bore.dia + TINY) no(k, 'mill', mill.dia, bore.dia);
  }
  // ── 겹치는 구멍 ──
  const all = sets.flatMap((s, k) => s.spots.map(([x, y]) => ({ x, y, k, r: Math.max(s.dia, s.thread?.dia ?? 0, s.bore?.dia ?? 0, s.sink?.dia ?? 0, s.ream?.dia ?? 0, s.mark ?? 0) / 2 }))).sort((a, b) => a.x - b.x);
  const wide = all.reduce((q, a) => Math.max(q, a.r), 0);
  for (let i = 0; i < all.length && whys.length < 20; i++)
    for (let n = i + 1; n < all.length && all[n]!.x - all[i]!.x < all[i]!.r + wide; n++) {
      const [a, b] = [all[i]!, all[n]!];
      if (Math.hypot(b.x - a.x, b.y - a.y) >= a.r + b.r - 1e-6) continue;
      no(Math.max(a.k, b.k), 'lap', a.x, a.y, b.x, b.y);
      break;
    }
  if (whys.length) return { ok: false, whys };

  const ops: HoleOp[] = [];
  const blank = { top: T, down: 0, side: 0, leave: 0, under: 0, way: 'climb', enter: 'ramp', angle: 0, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0 } as const;
  const put = (role: HoleRole, set: number, tool: CraftTool, floor: number, more: Partial<CraftPart>): void => {
    // 같은 공구로 같은 깊이까지 가는 것은 묶음을 넘어 한 가공이다
    // 센터의 자국은 드릴이 지운다: 막힌 것과 뚫린 것을 한 번에 돈다
    const own = role === 'center' ? undefined : sets[set]!.made ? 'seat' : sets[set]!.end === 'blind' ? 'blind' : undefined;
    const was = ops.find((o) => o.role === role && o.part.kind === 'marks' && o.part.tool === tool && o.part.hole === own && Math.abs(o.part.floor - floor) < 1e-9);
    const spots = sets[set]!.spots;
    if (was) {
      was.part.draw!.spots = [...was.part.draw!.spots, ...spots];
      was.sets.push(set);
    } else ops.push({ role, sets: [set], part: { ...blank, kind: 'marks', tool, floor, cycle: 'drill', draw: { loops: [], islands: [], whole: true, tabs: null, stop: true, spots: [...spots] }, ...(own ? { hole: own } : {}), ...more } });
  };
  const of = ({ call, h, dia, spin, plunge }: Bit, more: Partial<CraftTool> = {}): CraftTool => ({ call, h, dia, spin, feed: plunge, plunge, ...more });
  const spot = c && of(c, { cone: c.cone });
  /** 공구마다 하나의 것을 나눠 써야 같은 공구로 안다 */
  const [bits, mills, sinks, reams, taps] = [tools.drills.map((d) => of(d, { cone: { point: d.point, tip: 0 } })), tools.mills.map((d) => of(d, { feed: d.feed })), (tools.sinks ?? []).map((d) => of(d, { cone: d.cone })), (tools.reams ?? []).map((d) => of(d)), tools.taps.map((d) => of({ ...d, plunge: d.pitch * d.spin }, { name: d.name }))];
  const order = (l: readonly { dia: number }[]): number[] => l.map((_, k) => k).sort((a, b) => l[a]!.dia - l[b]!.dia || a - b);
  if (spot) for (const [k, s] of sets.entries()) if (s.mark !== null && !s.made) put('center', k, spot, depths[k]!.center!, { cycle: 'spot' });
  for (const i of order(tools.drills)) {
    const t = tools.drills[i]!;
    for (const [k, s] of sets.entries()) if (!s.made && drillFor(tools, s) === t) put('drill', k, bits[i]!, depths[k]!.tip, t.q ? { cycle: 'peck', q: t.q } : {});
  }
  // 카운터보어: 같은 공구로 여러 지름을 팔 수 있으므로 번호가 같은 것끼리 잇는다
  const calls = [...new Set(tools.mills.map((m) => m.call))];
  const byCall = calls.flatMap((call) => tools.mills.flatMap((m, k) => (m.call === call ? [k] : [])));
  for (const i of byCall) {
    const t = tools.mills[i]!;
    for (const [k, s] of sets.entries()) {
      if (!s.bore || millFor(tools, s.bore.dia) !== t) continue;
      if (same(t.dia, t.bore)) put('bore', k, mills[i]!, depths[k]!.bore!, { cycle: 'flat' });
      else for (const [x, y] of s.spots) ops.push({ role: 'bore', sets: [k], part: { ...blank, kind: 'round', tool: mills[i]!, floor: depths[k]!.bore!, cycle: 'drill', ...(s.made ? { hole: 'seat' as const } : s.end === 'blind' ? { hole: 'blind' as const } : {}), x, y, w: t.bore, down: t.down, side: t.side, enter: 'helix', angle: t.angle } });
    }
  }
  for (const [i, t] of (tools.sinks ?? []).entries()) for (const [k, s] of sets.entries()) if (s.sink && sinkFor(tools, s.sink.angle) === t) put('sink', k, sinks[i]!, depths[k]!.sink!, { cycle: 'sink' });
  for (const i of order(tools.reams ?? [])) for (const [k, s] of sets.entries()) if (s.ream && !s.made && reamFor(tools, s.ream.dia) === tools.reams![i]) put('ream', k, reams[i]!, depths[k]!.ream!, { cycle: 'ream' });
  for (const i of order(tools.taps)) {
    const t = tools.taps[i]!;
    for (const [k, s] of sets.entries()) if (s.thread && !s.thread.mill && tapFor(tools, s.thread) === t) put('tap', k, taps[i]!, depths[k]!.tap!, { cycle: 'tap', pitch: t.pitch });
  }
  for (const i of order(tools.tmills ?? [])) {
    const t = tools.tmills![i]!;
    const tool = of({ ...t, dia: t.size }, { name: t.name });
    for (const [k, s] of sets.entries()) {
      if (!s.thread?.mill || tmillFor(tools, s.thread) !== t) continue;
      const { pitch, left, root, rows, tip, teeth, load, neck, reach, shares, up } = t;
      const blind = s.end === 'blind';
      const thread: ThreadMill = { side: 'in', dia: t.dia, pitch, left, root, rows, tip, teeth, load, neck, reach, shares, up, depth: T - depths[k]!.thread!, bare: s.dia, floor: blind ? depths[k]!.full : B - (j.under ?? 0), spare: blind ? j.spare : 0, made: !!s.made, from: 0, ...(s.thread.pipe ? { pipe: { ...t.pipe!, ...s.thread.pipe, cone: false, drop: taperOf(s.thread) ? (s.bore?.depth ?? 0) : 0 } } : {}) };
      ops.push({ role: 'tmill', sets: [k], part: { ...blank, kind: 'thread', tool, floor: depths[k]!.thread!, cycle: 'drill', draw: { loops: [], islands: [], whole: true, tabs: null, stop: true, spots: [...s.spots] }, ...(s.made ? { hole: 'seat' as const } : blind ? { hole: 'blind' as const } : {}), thread } });
    }
  }
  return { ok: true, ops, depths };
}
