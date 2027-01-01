/**
 * 652차: 선반 부품을 두 물림으로 다 깎기(순수 셈). 한쪽을 깎고 돌려 물려 반대쪽을 깎는 글 둘을 짓는 데 드는 셈이다. 길은 craft-turn.ts, 글은 craft-turn-write.ts, 글 하나하나를 다시 읽어 재는 것은 craft-turn-check.ts, 화면은 src/app/craft-two-ui.ts.
 *
 * **좌표**. 첫 물림의 Z를 z, 둘째 물림의 Z를 v라고 하면 v = about − z다(about = 둘째의 다 깎은 앞면 + 첫 물림에서 본 부품의 뒷면). 둘째의 단면은 도면을 척이 반대쪽에 있는 것으로 다시 읽은 것이다(section.ts).
 *
 * | 사람이 넣는 것 | 뜻 |
 * |---|---|
 * | 나누는 자리(split) | 첫 물림의 Z. 기운 겉이나 원호의 한가운데는 안 된다: Z가 조금만 어긋나도 지름에 턱이 진다 |
 * | 겹칠 거리(lap) | 첫 물림이 나누는 자리를 지나 더 깎는 길이. 첫 글의 끝에는 노즈의 둥근 살이 남으므로 노즈의 반지름보다 길어야 한다 |
 * | 둘째 앞면에 남은 살(rest) | 첫 물림에서 잘라 냈으면 그 자리와 맞아야 한다 |
 * | 무는 원통 · 척 안에 드는 길이(deep) · 조의 너비와 높이 | 멈춤쇠는 다 깎은 첫 앞면에 닿는다. 조는 그 앞면에서 deep − wide부터 deep까지를 덮는다 |
 * | 무는 길이 ÷ 지름의 가장 작은 값(least) | 짧은지는 사람이 정한 몫으로만 말한다. 무는 힘과 흔들림은 셈하지 않는다 |
 *
 * **차례**: planTwo(도면을 두 쪽에서 읽고 나누는 자리를 봄) → 첫 글을 짓고 다시 읽어 깎음 → secondJob(그 모양을 뒤집어 둘째의 소재로, 조가 무는 데를 그 모양에서 잼) → 둘째 글을 짓고 그 소재에서 깎음 → seeTwo(다 깎은 모양을 도면의 온 겉과 견줌).
 * 둘째 글의 길은 나누는 자리의 너머를 「이미 깎인 겉」으로 보고 그 위에서 그친다(craft-flank.ts spansOf의 on).
 *
 * 일의 양: 겉의 점 수 × 토막을 짚어 가는 수(이웃한 점은 이웃한 토막이다).
 */
import type { TurnCraftJob, TurnCraftPart, TurnCut, TurnSide } from './craft-turn';
import { flip, restOf, slice, type Lean } from './craft-flank';
import type { TurnForm } from './craft-form';
import { headingAt, lengthOf, pointAt, type Edge } from './rest-curve';
import { readSection, type SectionAsk, type SectionFault } from './section';
import type { Slab, TurnSolid } from './sim/turn-solid';

/** 물릴 수 있는 곧은 원통(첫 물림의 Z. from이 앞) */
export interface Barrel {
  from: number;
  to: number;
  dia: number;
}
export interface TwoAsk {
  /** 첫 물림의 척과 앞면으로 읽는 물음. stop.in은 구멍을 내는 물림의 Z다 */
  section: SectionAsk;
  /** 첫 물림(모양은 여기서 넣는다) */
  first: TurnCraftJob;
  split: number;
  lap: number;
  /** 구멍을 내는 물림(도면에 구멍이 없으면 null) */
  hole: 1 | 2 | null;
  second: { face: number; rest: number; safe: number; parts: TurnCraftPart[] };
  grip: Barrel & { deep: number; wide: number; high: number; least: number };
}
export type TwoReason = 'split' | 'slope' | 'lap' | 'finish' | 'deep' | 'rest-part' | 'rest-long' | 'hold-none' | 'hold-big' | 'hold-thread' | 'hold-short' | 'section';
/** setup = 몇째 물림의 것인가(0 = 둘 모두) */
export interface TwoWhy {
  setup: 0 | 1 | 2;
  text: TwoReason;
  at: number[];
  side?: TurnSide;
  fault?: SectionFault;
}
interface TwoPlan {
  ask: TwoAsk;
  length: number;
  /** 첫 물림에서 본 부품의 뒷면과, 나누는 자리(둘째의 Z) */
  back: number;
  about: number;
  split: number;
  first: TurnCraftJob;
  form: Partial<Record<TurnSide, TurnForm>>;
  /** 도면의 온 겉(들어갔다 나오는 데까지): 첫 물림에서 읽은 것과 둘째 물림에서 읽은 것. 안은 둘째의 좌표로만 */
  whole: { first: Edge[]; second: Edge[]; in: Edge[] };
}

const TINY = 1e-7;
const sideways = (l: readonly Edge[], by: number): Edge[] => l.map((e) => ({ ...e, ax: e.ax + by, bx: e.bx + by, ...(e.r ? { cx: e.cx + by } : {}) }));
const flat = (e: Edge): boolean => !e.r && e.ax - e.bx > TINY && Math.abs(e.ay - e.by) < 1e-6;

/** 물릴 수 있는 원통들: 나누는 자리보다 앞에 있는 곧은 데 */
export function barrelsOf(form: TurnForm | null | undefined, split: number): Barrel[] {
  return (form?.bare ?? form?.edges ?? []).flatMap((e) => (flat(e) && e.ax > split + TINY && e.ay > TINY ? [{ from: e.ax, to: Math.max(e.bx, split), dia: 2 * e.ay }] : []));
}
/** 그 쪽의 마지막 가공이 정삭인가 */
const finished = (parts: readonly TurnCraftPart[], side: TurnSide): boolean => [...parts].reverse().find((p) => p.side === side && (p.kind === 'rough' || p.kind === 'finish'))?.kind === 'finish';

export function planTwo(ask: TwoAsk): { ok: true; plan: TwoPlan } | { ok: false; whys: TwoWhy[] } {
  const whys: TwoWhy[] = [];
  const no = (setup: TwoWhy['setup'], text: TwoReason, ...at: number[]): void => void whys.push({ setup, text, at });
  const { section: s, split, lap, second, grip } = ask;
  const read = (setup: 1 | 2, stop: number | null): ReturnType<typeof readSection> =>
    readSection({ ...s, ...(setup === 2 ? { chuck: s.chuck === 'low' ? ('high' as const) : ('low' as const), face: second.face } : {}), hole: ask.hole === setup, stop: { out: stop, in: ask.hole === setup ? s.stop.in : null } });
  const failed = (setup: 1 | 2, q: Extract<ReturnType<typeof readSection>, { ok: false }>): { ok: false; whys: TwoWhy[] } => ({ ok: false, whys: [{ setup, text: 'section', at: q.at, side: q.side, fault: q.fault }] });
  const [one, two] = [read(1, null), read(2, null)];
  if (!one.ok) return failed(1, one);
  if (!two.ok) return failed(2, two);
  const { length } = one;
  const back = s.face - length;
  const about = second.face + back;
  const at = about - split;
  if (!(split < s.face - TINY && split > back + TINY)) no(0, 'split', split, back, s.face);
  if (!(grip.deep < length)) no(2, 'deep', grip.deep, length);
  for (const [setup, parts] of [[1, ask.first.parts], [2, second.parts]] as const) {
    if (!finished(parts, 'out')) whys.push({ setup, text: 'finish', at: [], side: 'out' });
    if (ask.hole === setup && parts.some((p) => p.side === 'in' && p.kind === 'rough') && !finished(parts, 'in')) whys.push({ setup, text: 'finish', at: [], side: 'in' });
  }
  if (whys.length) return { ok: false, whys };
  const [a, b] = [read(1, split - lap), read(2, at)];
  if (!a.ok) return failed(1, a);
  if (!b.ok) return failed(2, b);
  // ── 나누는 자리의 꼴 ──
  const mine = b.form.out!;
  const all = two.form.out!.bare!;
  const beyond = slice(all, at, second.face - length);
  const clean = (l: readonly Edge[]): Edge[] => {
    const q = [...l];
    // 끝에서 곧추 내려가는 것은 너머의 것이다
    while (q.length && ((e) => e.ax - e.bx < TINY && e.by < e.ay)(q[q.length - 1]!)) q.pop();
    return q;
  };
  const [edges, bare] = [clean(mine.edges), clean(mine.bare!)];
  const last = bare[bare.length - 1];
  const tilt = last ? headingAt(last, 1)[1] : 0;
  const next = beyond[0];
  // 같은 기울기로 이어지면 기운 겉의 한가운데다. 거기서 꺾이면 원통과 만나는 귀라 된다
  if (!last || !next || (last.ax - last.bx > TINY && Math.abs(tilt) > 0.02 && Math.abs(next.ay - last.by) < 1e-5 && Math.abs(headingAt(next, 0)[1] - tilt) < 0.02)) no(0, 'slope', split);
  // 첫 글의 끝에 남는 노즈의 둥근 살이 겹치는 데 안에 들어야 한다. 첫 물림에서 보아 나누는 자리에서 굵어지면 그 턱의 면이 끝이다
  const r = [...ask.first.parts].reverse().find((p) => p.side === 'out' && p.kind === 'finish' && p.tool.way === 'chuck')?.tool.r ?? 0;
  const drop = !!next && !!last && next.ay < last.by - 1e-5;
  if (lap < r - 1e-9 && !drop) no(0, 'lap', lap, r);
  if (whys.length) return { ok: false, whys };
  const inside = ask.hole === 1 ? sideways(flip(one.form.in?.bare ?? []), about) : (two.form.in?.bare ?? []);
  return {
    ok: true,
    plan: {
      ask,
      length,
      back,
      about,
      split: at,
      first: { ...ask.first, form: a.form, out: [], in: [] },
      form: { ...b.form, out: { ...mine, edges, bare, beyond } },
      whole: { first: one.form.out!.bare!, second: all, in: inside },
    },
  };
}

/** 그 사이에서 겉의 반지름이 r인 길이와, 가장 굵은 데 */
function heldIn(solid: TurnSolid, lo: number, hi: number, r: number, tol: number): { long: number; most: number; at: number; wall: number | null } {
  const out = { long: 0, most: 0, at: lo, wall: null as number | null };
  for (let s: Slab | null = solid.find(lo + TINY); s && s.z0 < hi - TINY; s = s.next) {
    const [a, b] = [Math.max(lo, s.z0), Math.min(hi, s.z1)];
    const n = s.iv.length;
    if (!n || b - a < TINY) continue;
    const edge = (z: number, k: number): number => s!.iv[k]! + ((s!.iv[k + 1]! - s!.iv[k]!) * (z - s!.z0)) / (s!.z1 - s!.z0);
    const [p, q] = [edge(a, n - 2), edge(b, n - 2)];
    if (Math.abs(p - r) <= tol && Math.abs(q - r) <= tol) {
      out.long += b - a;
      if (Math.max(edge(a, 0), edge(b, 0)) > tol) out.wall = Math.min(out.wall ?? Infinity, r - edge(a, 0), r - edge(b, 0));
    }
    if (Math.max(p, q) > out.most) [out.most, out.at] = [Math.max(p, q), p >= q ? a : b];
  }
  return out;
}
/** 물리는 데: 무는 길이와 지름, 무는 데의 벽의 두께(구멍이 없으면 null) */
export interface Held {
  long: number;
  dia: number;
  wall: number | null;
  /** 조의 앞면 · 멈춤쇠(둘째의 Z)와 조가 덮는 데(첫 물림의 Z. 앞이 먼저) */
  jaw: number;
  stop: number;
  cover: [number, number];
  /** 첫 물림 뒤에 따로 잘라 내야 하면 그 자리(첫 물림의 Z) */
  saw: number | null;
  /** 조보다 척 안쪽에 드는 가장 굵은 데의 지름 */
  behind: number;
  /** 조의 너비 */
  wide: number;
}

/** 첫 글로 깎은 모양(첫 물림의 Z)에서 둘째 물림의 소재와 가공을 짓는다 */
export function secondJob(plan: TwoPlan, solid: TurnSolid, tol: number): { ok: true; job: TurnCraftJob; held: Held } | { ok: false; whys: TwoWhy[] } {
  const whys: TwoWhy[] = [];
  const no = (text: TwoReason, ...at: number[]): void => void whys.push({ setup: 2, text, at });
  const { ask, back, about, length } = plan;
  const { first, second, grip } = ask;
  const { stock, parts, gap, clear } = first;
  // ── 앞면에 남은 살 ──
  const cutoff = parts.find((p) => p.kind === 'part');
  const room = back - (cutoff ? cutoff.z : stock.front - stock.length);
  if (cutoff ? Math.abs(room - second.rest) > tol : second.rest > room + tol) no(cutoff ? 'rest-part' : 'rest-long', second.rest, room);
  // ── 조가 무는 데 ──
  const face = ask.section.face;
  const cover: [number, number] = [Math.min(face, face - grip.deep + grip.wide), face - grip.deep];
  const on = heldIn(solid, cover[1], cover[0], grip.dia / 2, tol);
  const near = Math.min(cover[0], grip.from) - Math.max(cover[1], grip.to);
  if (!(near > tol) || !(on.long > tol)) no('hold-none', cover[0], cover[1], grip.from, grip.to, 2 * on.most);
  else if (on.most > grip.dia / 2 + tol) no('hold-big', on.at, 2 * on.most, grip.dia);
  else if (on.long < grip.least * grip.dia - tol) no('hold-short', on.long, grip.dia, on.long / grip.dia, grip.least);
  const thread = parts.find((p) => p.kind === 'thread' && p.side === 'out' && p.start + p.run > cover[1] && p.z - p.over < cover[0]);
  if (thread) no('hold-thread', thread.start, thread.z, cover[0], cover[1]);
  if (whys.length) return { ok: false, whys };
  const stop = second.face - length;
  const job: TurnCraftJob = {
    stock: { outer: stock.outer, inner: stock.inner, front: second.face + second.rest, length: length + second.rest, grip: grip.deep, left: solid.turned(back - second.rest, about), jaw: grip.dia / 2 + grip.high },
    clear,
    gap,
    safe: { dia: first.safe.dia, z: second.safe },
    face: second.face,
    out: [],
    in: [],
    form: plan.form,
    ...(first.mm === undefined ? {} : { mm: first.mm }),
    parts: second.parts,
  };
  const behind = heldIn(solid, cover[0], face, -1, 0).most * 2;
  return { ok: true, job, held: { long: on.long, dia: grip.dia, wall: on.wall, jaw: stop + grip.deep, stop, cover, saw: !cutoff && room > second.rest + tol ? back - second.rest : null, behind, wide: grip.wide } };
}

/** 도면보다 높게 남은 데 하나. setup의 Z로 적는다. way = front 같은 각의 날이 앞을 향하면, other 다른 물림에서 깎으면, more 더 가파르거나 긴 날이나 홈으로, shape 날의 꼴을 넣지 않아 메워 둔 데. move = 나누는 자리에 붙어 있으면, 거기까지 옮길 자리(첫 물림의 Z) */
export interface TwoLeft {
  setup: 1 | 2;
  from: number;
  to: number;
  t: number;
  way: 'front' | 'other' | 'more' | 'shape' | 'hole';
  move: number | null;
}
export interface TwoFacts {
  /** 이음매의 곁에서 도면과 가장 크게 다른 것(반지름으로)과, 견준 점의 수 */
  seam: number;
  spots: number;
  /** 가장 얇은 벽(구멍이 있을 때)과 그 자리(둘째의 Z), 조가 무는 데의 벽이 둘째 물림 뒤에 얼마인가 */
  wall: { t: number; z: number } | null;
  held: number | null;
  /** 드릴의 끝 모양 그대로라 도면과 견주지 않은 데가 있다 */
  tip: boolean;
}
interface SeeTwoAsk {
  plan: TwoPlan;
  held: Held;
  /** 두 글을 모두 깎은 모양(둘째의 Z) */
  solid: TurnSolid;
  one: { job: TurnCraftJob; cuts: readonly TurnCut[] };
  two: { job: TurnCraftJob; cuts: readonly TurnCut[] };
  tol: number;
}

/** 물림마다 마지막 가공이 귀에 남긴다고 말한 것(나누는 자리의 너머는 다른 물림의 것이다)과, 거기 살이 겉을 따라 이어지는 길이 */
export function nooksOf(job: TurnCraftJob, cuts: readonly TurnCut[], split: number): { z: number; w: number; t: number; side: TurnSide; far: number }[] {
  return (['out', 'in'] as const).flatMap((side) => {
    const c = cuts.filter((q) => q.left && job.parts[q.part]!.side === side).pop();
    const r = c ? job.parts[c.part]!.tool.r : 0;
    return (c?.left ?? []).flatMap((q) => (side === 'out' && q.z < split - TINY ? [] : [{ z: q.z, w: q.w, t: q.t, side, far: Math.sqrt(q.t * q.t + 2 * q.t * r) }]));
  });
}
/** 다 깎은 모양을 도면의 온 겉과 견준다. 노즈가 들어가지 못해 귀에 남는다고 말한 것과 홈으로 판 것은 봐준다 */
export function* seeTwo({ plan, held, solid, one, two, tol }: SeeTwoAsk): Generator<void, { ok: true; facts: TwoFacts } | { ok: false; over: [z: number, dia: number] } | { ok: false; left: TwoLeft[] }> {
  const { about, split, whole, ask } = plan;
  const { lap } = ask;
  const ends = [ask.second.face, ask.second.face - plan.length] as const;
  const walls = (z: number): [number, number] | null => {
    const s = solid.find(z);
    if (!s.iv.length || z < s.z0 - 1e-9 || z > s.z1 + 1e-9) return null;
    const t = Math.min(1, Math.max(0, (z - s.z0) / (s.z1 - s.z0)));
    const n = s.iv.length;
    return [s.iv[0]! + (s.iv[1]! - s.iv[0]!) * t, s.iv[n - 2]! + (s.iv[n - 1]! - s.iv[n - 2]!) * t];
  };
  const runs = [{ ...one, setup: 1 as const }, { ...two, setup: 2 as const }];
  const told = runs.flatMap(({ job, cuts, setup }) => nooksOf(job, cuts, setup === 1 ? ask.split : split).map((q) => ({ ...q, z: setup === 1 ? about - q.z : q.z, far: q.far + 4 * tol })));
  const grooves = runs.flatMap(({ job, setup }) => job.parts.flatMap((p) => (p.kind === 'groove' ? [setup === 1 ? [about - p.z - p.width, about - p.z] : [p.z, p.z + p.width]] : [])));
  const drilled = ask.hole !== null && !finished(ask.hole === 1 ? ask.first.parts : ask.second.parts, 'in');
  /** 가장 굵은 드릴의 반지름: 막힌 구멍의 바닥에서 그 안쪽은 드릴의 끝 모양이다 */
  const bit = (ask.hole === 2 ? ask.second.parts : ask.first.parts).reduce((q, p) => (p.kind === 'drill' ? Math.max(q, p.tool.dia / 2) : q), 0);
  const r1 = one.job.parts.reduce((q, p) => (p.side === 'out' && p.kind === 'finish' ? Math.max(q, p.tool.r) : q), 0);
  const facts: TwoFacts = { seam: 0, spots: 0, wall: null, held: held.wall, tip: false };
  const high: { side: TurnSide; z: number; t: number; face: number }[] = [];
  let count = 0;
  for (const side of ['out', 'in'] as const) {
    const sign = side === 'out' ? 1 : -1;
    const meat = (z: number, w: number): boolean => ((q) => !!q && (sign > 0 ? w <= q[1] && w >= q[0] : -w >= q[0] && -w <= q[1]))(walls(z));
    for (const e of side === 'out' ? whole.second : whole.in) {
      const n = Math.min(200, Math.max(3, Math.ceil(lengthOf(e) / (50 * tol))));
      for (let i = 0; i < n; i++) {
        if (++count % 1024 === 0) yield;
        const [z, w] = pointAt(e, (i + 0.5) / n);
        const [hz, hw] = headingAt(e, (i + 0.5) / n);
        const [nz, nw] = [hw, -hz];
        if (side === 'in' && !flat(e) && (drilled || -w <= bit + 2 * tol)) {
          facts.tip = true;
          continue;
        }
        if (z > ends[0] - 2 * tol || z < ends[1] + 2 * tol) continue;
        facts.spots++;
        const dug = side === 'out' && grooves.some(([a, b]) => z > a! - 2 * tol && z < b! + 2 * tol);
        const [bz, bw] = [z - 2 * tol * nz, w - 2 * tol * nw];
        // 얇은 봉우리의 안쪽 점은 반대쪽 겉의 밖에 놓인다
        if (!dug && !meat(bz, bw) && bz < ends[0] && bz > ends[1] && bw * sign > 0 && under(side, bz, bw)) return { ok: false, over: [z, 2 * Math.abs(w)] };
        if (told.some((q) => q.side === side && Math.hypot(q.z - z, q.w - w) < q.far)) continue;
        const have = walls(z);
        if (Math.abs(hz) > 0.9 && have && Math.abs(z - split) <= lap + r1) facts.seam = Math.max(facts.seam, Math.abs((sign > 0 ? have[1] : -have[0]) - w));
        if (!meat(z + 2 * tol * nz, w + 2 * tol * nw)) continue;
        // 곧추선 턱에서는 반지름의 차가 살의 두께가 아니다: 면에서 수직으로 잰다
        const steep = Math.abs(hz) < 0.5;
        let face = 0;
        if (steep) for (let d = 4 * tol; d < 400 * tol && meat(z + d * nz, w + d * nw); d += 4 * tol) face = d;
        high.push({ side, z, t: have && !steep ? (sign > 0 ? have[1] : -have[0]) - w : 0, face });
      }
    }
  }
  yield;
  if (high.length) return { ok: false, left: gather(high) };
  for (let s: Slab | null = solid.first; s; s = s.next) {
    if (s.iv.length < 4 || !(Math.max(s.iv[0]!, s.iv[1]!) > tol)) continue;
    const t = Math.min(s.iv[2]! - s.iv[0]!, s.iv[3]! - s.iv[1]!);
    if (t > tol && (!facts.wall || t < facts.wall.t)) facts.wall = { t, z: (s.z0 + s.z1) / 2 };
  }
  facts.held = heldIn(solid, about - held.cover[0], about - held.cover[1], held.dia / 2, 2 * tol).wall;
  return { ok: true, facts };

  /** 도면에서 그 점이 정말 살 쪽인가: 같은 Z의 겉보다 낮은가 */
  function under(side: TurnSide, z: number, w: number): boolean {
    for (const e of side === 'out' ? whole.second : whole.in) if (z <= e.ax + TINY && z >= e.bx - TINY && e.ax - e.bx > TINY) {
      let [lo, hi] = [0, 1];
      for (let k = 0; k < 50; k++) ((mid) => (pointAt(e, mid)[0] > z ? (lo = mid) : (hi = mid)))((lo + hi) / 2);
      return w < pointAt(e, hi)[1] - tol / 2;
    }
    return false;
  }
  /** 남은 점들을 이어진 데로 모으고, 어떻게 깎을지를 물림마다의 날로 본다 */
  function gather(l: typeof high): TwoLeft[] {
    const out: TwoLeft[] = [];
    const leans = runs.map(({ job }): Lean | null => [...job.parts].reverse().find((p) => p.side === 'out' && p.tool.lean)?.tool.lean ?? null);
    const rest = runs.map(({ job, cuts, setup }) => {
      const mine = cuts.filter((c) => c.after && job.parts[c.part]!.side === 'out');
      const c = mine[mine.length - 1];
      return c ? restOf(setup === 1 ? whole.first : whole.second, c.after!, c.surface!, leans[setup - 1]!, tol / 2) : [];
    });
    for (const side of ['out', 'in'] as const) {
      const spots = l.filter((q) => q.side === side).sort((a, b) => b.z - a.z);
      for (const [k, q] of spots.entries()) {
        const was = spots[k - 1];
        const now = out[out.length - 1];
        const setup = side === 'in' ? (ask.hole ?? 1) : q.z > split ? 2 : 1;
        const own = setup === 2 ? q.z : about - q.z;
        if (was && now && now.setup === setup && was.z - q.z < 120 * tol && (side === 'in') === (now.way === 'hole')) {
          [now.from, now.to, now.t] = [Math.max(now.from, own), Math.min(now.to, own), Math.max(now.t, q.t || (now.t ? 0 : q.face))];
          continue;
        }
        // 길에서 셈한 남은 데가 있으면 그 끝과 두께로: 재는 점의 사이보다 곱다. 나누는 자리의 너머는 다른 물림의 것이다
        const how = side === 'in' ? undefined : rest[setup - 1]!.find((o) => o.from > own - tol && o.to < own + tol);
        const edge = setup === 1 ? ask.split : split;
        const over = !!how && how.to < edge + tol;
        out.push({ setup, from: how?.from ?? own, to: how ? Math.max(how.to, edge) : own, t: Math.max(q.t || (how ? 0 : q.face), how && !over ? how.t : 0), way: side === 'in' ? 'hole' : how?.front ? 'front' : how?.flip ? 'other' : leans[setup - 1] ? 'more' : 'shape', move: how && over ? (setup === 1 ? how.from : about - how.from) : null });
      }
    }
    for (const q of out) if (!q.t) q.t = high.reduce((v, o) => ((own) => (own <= q.from + tol && own >= q.to - tol ? Math.max(v, o.face) : v))(q.setup === 2 ? o.z : about - o.z), 0);
    return out;
  }
}
/** 그림과 세팅 글에 쓸, 토막들의 바깥과 안의 꺾은선 */
export function outlineOf(l: readonly Pick<Slab, 'z0' | 'z1' | 'iv'>[]): { out: [number, number][]; in: [number, number][] } {
  const out: [number, number][] = [];
  const inn: [number, number][] = [];
  for (const s of l) {
    const n = s.iv.length;
    if (!n) continue;
    out.push([s.z0, s.iv[n - 2]!], [s.z1, s.iv[n - 1]!]);
    inn.push([s.z0, s.iv[0]!], [s.z1, s.iv[1]!]);
  }
  return { out, in: inn };
}
