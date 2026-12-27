/**
 * 640차: 바꾼 공구의 S와 F를 고친 글(순수 셈 — 값은 src/swap.ts condsOf, 화면은 src/app/swap-ui.ts). 처음 글의 S와 F 낱말의 수만 바꾸고 나머지 바이트는 그대로 둔다.
 * 641차: 프로그램이 스스로 적은 보정 값과, 끝각이 다른 드릴의 깊이도 함께 고친다(어느 낱말인지는 src/swap-depth.ts).
 *
 * 낱말 하나는 다음 S(F)가 나올 때까지의 이동에 듣는다. 그 이동이 모두 이 공구의 것이고 바랄 값이 하나일 때만 고친다. 다른 공구가 물려받거나, 여러 번 도는 줄이 저마다 다른 값을 바라거나, 변수나 식으로 적었으면
 * 짓지 않고 그 줄과 까닭을 준다. 지은 뒤 다시 읽어 이동마다의 자리 · 공구 · 상태가 처음과 같고, 이 공구의 S와 F와 보정 값과 구멍의 바닥이 정한 값이고, 다른 공구의 것이 그대로일 때만 낸다(sameButSpeed).
 *
 * 일의 양: 돈 블록의 수 + 이동 수.
 */
import { FLAG_CYCLE, FLAG_INVERSE_TIME, FLAG_MACHINE_EST, FLAG_PER_REV, MOVE_RAPID } from './model';
import { STEP, Stop, readRow, stop, writeNum } from './place';
import type { Why } from './restart';
import type { SwapCond } from './swap';
import { cycleDepth, heightIn, holesBy, radiiIn, slotIn, wholeDepth, type Drop, type Hole, type Spot } from './swap-depth';
import { sourceLine } from './text';
import { pack, type Out, type UnfoldDoc, type Unfolded } from './unfold';
import { heiEnd, heiLine, sieLine } from './words';

const SHARED = '이 줄의 값을 다른 공구나 다른 조건의 길도 물려받습니다. 그 길의 첫 줄에 값을 따로 적은 뒤 다시 지으십시오.';
const ODD = '값을 변수나 식으로 적은 줄은 고치지 않습니다. 표의 값을 보고 직접 고치십시오.';
const NONE = '앞에 값을 적은 줄이 없습니다.';
const INVERSE = '시간으로 적은 이송(G93)은 고치지 않습니다.';
const CYCLE = '사이클의 값(Q206 · FFP1 …)으로 적은 이송은 고치지 않습니다. 표의 값을 보고 직접 고치십시오.';
const DIFFERS = '지은 파일을 다시 읽으니 이 줄의 길이나 상태가 처음 파일과 다릅니다.';
const WRONG = '지은 파일을 다시 읽으니 이 줄의 S나 F가 정한 값과 다릅니다.';
const WARNED = '지은 파일을 읽으니 처음 파일에 없던 경고가 나옵니다.';
const NOTHING = '바꿀 값이 이 파일에 없습니다.';
const SHARED_D = '이 줄의 보정 값을 다른 공구도 씁니다. 비어 있는 번호에 값을 적고 프로그램의 D를 그 번호로 고치십시오.';
const ODD_D = '보정 값을 변수나 식으로 적은 줄은 고치지 않습니다.';
const SHARED_Z = '이 줄의 Z를 구멍의 바닥이 아닌 데나 다른 공구도 씁니다. 깊이를 고치지 않습니다.';
const ODD_Z = '구멍의 깊이를 변수나 식, 앱이 고치지 않는 사이클의 값으로 적은 줄입니다. 깊이를 직접 고치십시오.';
const WRONG_D = '지은 파일을 다시 읽으니 이 줄의 보정 값이 정한 값과 다릅니다.';
const WRONG_Z = '지은 파일을 다시 읽으니 이 구멍의 깊이나 가운데 멈추는 자리가 정한 것과 다릅니다.';

interface Word {
  c: 'S' | 'F';
  from: number;
  end: number;
  v: number | null;
}
/** 한 줄의 S와 F */
function wordsOf(t: string, kind: 'g' | 's' | 'h'): Word[] {
  if (kind === 'h')
    return heiLine(t).words.flatMap((w): Word[] => {
      const m = /^([SF])([-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+))$/.exec(w.t);
      if (m) return [{ c: m[1] as 'S' | 'F', from: w.at + 1, end: w.end, v: Number(m[2]!.replace(',', '.')) }];
      return /^(?:F(?:Q|AUTO|Z|U)|SQ)/.test(w.t) ? [{ c: w.t[0] as 'S' | 'F', from: w.at + 1, end: w.end, v: null }] : [];
    });
  if (kind === 's') {
    const { tokens } = sieLine(t);
    // G4 S3은 멈추는 바퀴 수다
    if (tokens.some((w) => w.c === 'G' && w.v === 4)) return [];
    return tokens.flatMap((w): Word[] => ((w.as === 'word' || w.as === 'set') && (w.c === 'S' || w.c === 'F') ? [{ c: w.c, from: w.from, end: w.end, v: w.v }] : []));
  }
  const { words } = readRow(t);
  // 멈추는 시간과 최고 회전수
  if (words.some((w) => w.c === 'G' && (w.v === 4 || w.v === 50 || w.v === 92))) return [];
  return words.flatMap((w): Word[] => (!w.comma && (w.c === 'S' || w.c === 'F') ? [{ c: w.c, from: w.from, end: w.end, v: w.v }] : []));
}

/** 641차: S와 F 말고 함께 고칠 것. dr = 반지름이 달라지는 만큼(프로그램이 적은 보정 값에 더한다) */
export interface SwapMore {
  dr: number;
  drop: Drop | null;
}
interface SwapWant {
  /** 이동마다 바라는 S와 F(NaN = 그대로) */
  spin: Float64Array;
  feed: Float64Array;
  tool: number;
  more: SwapMore;
  /** 보정 값을 고친 칸들 */
  slots: ReadonlySet<string>;
}
const cuts = (m: UnfoldDoc['moves'], i: number): boolean => m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST);
const keyOf = (m: UnfoldDoc['moves'], i: number): string => `${Math.abs(m.spindle[i]!)} ${m.feed[i]} ${!!(m.flags[i]! & FLAG_PER_REV)}`;
function wantOf(m: UnfoldDoc['moves'], tool: number, conds: readonly SwapCond[], more: SwapMore, slots: ReadonlySet<string>): SwapWant {
  const by = new Map(conds.map((c) => [`${c.spin} ${c.feed} ${c.rev}`, c]));
  const out: SwapWant = { spin: new Float64Array(m.count).fill(NaN), feed: new Float64Array(m.count).fill(NaN), tool, more, slots };
  for (let i = 0; i < m.count; i++) {
    const c = m.tool[i] === tool && cuts(m, i) ? by.get(keyOf(m, i)) : undefined;
    if (c?.spin2 != null && c.spin2 !== c.spin) out.spin[i] = c.spin2;
    if (c?.feed2 != null && c.feed2 !== c.feed) out.feed[i] = c.feed2;
  }
  return out;
}

const text = (v: number, was: string): string => {
  const t = String(Number(v.toFixed(4)));
  return /\.\s*$|\.\d/.test(was) && !t.includes('.') ? `${t}.` : t;
};
/** 고칠 자리와 새 값들. 같은 자리를 다른 값으로 바라면 까닭을 말하고 멈춘다 */
class Edits {
  readonly lines = new Map<number, Map<number, { spot: Spot; v: number | null }>>();
  /** delta = 뜻하는 값이 달라지는 만큼. null = 처음 그대로여야 한다 */
  want(spot: Spot, delta: number | null, odd: string, shared: string): void {
    if (delta !== null && spot.v === null) stop(odd, spot.line);
    let l = this.lines.get(spot.line);
    if (!l) this.lines.set(spot.line, (l = new Map()));
    const v = delta === null ? null : spot.v! + delta * spot.by;
    const was = l.get(spot.from);
    if (was && was.v !== v) stop(shared, spot.line);
    l.set(spot.from, { spot, v });
  }
}
/** 프로그램이 적은 보정 값을 고칠 자리 */
function radiusEdits(d: UnfoldDoc, tool: number, dr: number, kind: 'g' | 's' | 'h', to: Edits): Set<string> {
  const runs = (d.compRuns ?? []).map((r) => ({ slot: slotIn(r), line: r.line, tool: d.moves.tool[r.first] }));
  const slots = new Set(runs.flatMap((r) => (r.tool === tool && r.slot !== null ? [r.slot] : [])));
  if (!slots.size || Math.abs(dr) < 1e-9) return new Set();
  for (const r of runs) if (r.tool !== tool && r.slot !== null && slots.has(r.slot)) stop(SHARED_D, r.line);
  const all: ReturnType<typeof radiiIn> = [];
  for (let l = 0; l < d.source.lineCount; l++) {
    const t = sourceLine(d.source, l);
    if (/G|TC_DP|DEF/i.test(t)) for (const x of radiiIn(t, l, kind, d.dialect)) if (slots.has(x.slot)) all.push(x);
  }
  // 형상을 적은 칸이면 마모는 그대로 둔다
  const shaped = new Set(all.filter((x) => !x.wear).map((x) => x.slot));
  for (const x of all) if (!x.wear || !shaped.has(x.slot)) to.want(x.spot, dr, ODD_D, SHARED_D);
  return slots;
}
/** 구멍의 바닥을 적은 자리 */
function* depthEdits(d: UnfoldDoc, tool: number, drop: Drop, holes: readonly Hole[], kind: 'g' | 's' | 'h', to: Edits): Generator<void, void> {
  const { moves: m, source } = d;
  const s = d.steps!;
  const low = new Float64Array(m.count).fill(NaN);
  for (const h of holes) low.fill(h.low, h.first, h.end);
  let height: Spot | null = null;
  let cycle: Spot[] = [];
  const text = (l: number): string => sourceLine(source, l);
  for (let k = 0; k < s.count; k++) {
    if (k % STEP === STEP - 1) yield;
    const l = s.line[k]!;
    const own = heightIn(text(l), l, kind);
    if (own) height = own;
    if (kind !== 'g') {
      const end = kind === 'h' ? heiEnd(text, l, source.lineCount) : l + 1;
      const got = Array.from({ length: end - l }, (_, i) => cycleDepth(text(l + i), l + i, kind, i > 0)).filter((x) => x !== null);
      if (got.length) cycle = got.flat();
    }
    const last = k + 1 < s.count ? s.move[k + 1]! : m.count;
    for (let i = s.move[k]!; i < last; i++) {
      const z = m.points[i * 3 + 5]!;
      if (Math.abs(z - m.points[i * 3 + 2]!) < 1e-9 || m.flags[i]! & FLAG_MACHINE_EST) continue;
      const mine = m.tool[i] === tool;
      const floor = mine && cuts(m, i) && Math.abs(z - low[i]!) < 1e-6;
      const cycled = !!(m.flags[i]! & FLAG_CYCLE);
      // 사이클이 스스로 멈추는 가운데 자리는 깊이의 낱말이 적은 데가 아니다
      if (cycled && mine && !floor) continue;
      const spots = cycled && kind !== 'g' ? cycle : height ? [height] : [];
      if (floor && !spots.length) stop(ODD_Z, m.line[i]!);
      for (const x of spots) to.want(x, floor ? drop.by : null, ODD_Z, SHARED_Z);
    }
  }
}
/** more = 함께 고칠 보정 값과 깊이(641차) */
export function* makeSpeeds(d: UnfoldDoc, bytes: Uint8Array, tool: number, conds: readonly SwapCond[], more: SwapMore = { dr: 0, drop: null }): Generator<void, { ok: true; made: Unfolded; want: SwapWant; changed: number; whole: number | null } | { ok: false; whys: Why[] }> {
  try {
    const { moves: m, source } = d;
    const s = d.steps!;
    if (s.fault) throw new Stop(s.fault);
    const kind = d.kind === 'heidenhain' ? 'h' : d.dialect === 'siemens' ? 's' : 'g';
    const deep = new Edits();
    const slots = radiusEdits(d, tool, more.dr, kind, deep);
    let whole: number | null = null;
    if (more.drop) {
      const holes = holesBy(m, tool, FLAG_MACHINE_EST);
      whole = wholeDepth(m, holes, more.drop);
      yield* depthEdits(d, tool, more.drop, holes, kind, deep);
    }
    const want = wantOf(m, tool, conds, more, slots);
    const lines = new Map<number, Word[]>();
    const wordsAt = (l: number): Word[] => {
      let w = lines.get(l);
      if (!w) lines.set(l, (w = wordsOf(sourceLine(source, l), kind)));
      return w;
    };
    /** 낱말마다 바라는 값: 그대로(null)이거나 새 값 */
    const edits = new Map<number, Map<Word, number | null>>();
    for (let i = 0; i < m.count; i++) if (m.tool[i] === tool && cuts(m, i) && m.flags[i]! & FLAG_INVERSE_TIME) stop(INVERSE, m.line[i]!);
    for (const c of ['S', 'F'] as const) {
      const value = c === 'S' ? want.spin : want.feed;
      let now: { line: number; word: Word } | null = null;
      for (let k = 0; k < s.count; k++) {
        if (k % STEP === STEP - 1) yield;
        const l = s.line[k]!;
        const word = wordsAt(l).filter((w) => w.c === c).at(-1);
        if (word) now = { line: l, word };
        const to = k + 1 < s.count ? s.move[k + 1]! : m.count;
        for (let i = s.move[k]!; i < to; i++) {
          if (!cuts(m, i)) continue;
          const v = Number.isNaN(value[i]!) ? null : value[i]!;
          if (!now) {
            if (v !== null) stop(NONE, m.line[i]!);
            continue;
          }
          const was = c === 'S' ? Math.abs(m.spindle[i]!) : m.feed[i]!;
          if (now.word.v === null || Math.abs(now.word.v - was) > 1e-4 * Math.max(1, was)) {
            // 그 낱말이 말한 값이 아니다: 사이클의 이송이거나 식이다
            if (v !== null) stop(now.word.v === null ? ODD : c === 'F' ? CYCLE : ODD, m.line[i]!);
            continue;
          }
          let e = edits.get(now.line);
          if (!e) edits.set(now.line, (e = new Map()));
          if (e.has(now.word) && e.get(now.word) !== v) stop(SHARED, now.line);
          e.set(now.word, v);
        }
      }
    }
    const all: Out[] = [];
    let changed = 0;
    for (let l = 0; l < source.lineCount; l++) {
      if (l % STEP === STEP - 1) yield;
      let t = sourceLine(source, l);
      const speeds = [...(edits.get(l) ?? [])].flatMap(([w, v]) => (v === null ? [] : [{ from: w.from, end: w.end, to: text(v, t.slice(w.from, w.end)) }]));
      const others = [...(deep.lines.get(l)?.values() ?? [])].flatMap(({ spot: x, v }) => (v === null ? [] : [{ from: x.from, end: x.end, to: writeNum(v, t.slice(x.from, x.end), d.units === 'inch' ? 4 : 3, true) }]));
      const list = [...speeds, ...others].sort((a, b) => b.from - a.from);
      for (const x of list) t = `${t.slice(0, x.from)}${x.to}${t.slice(x.end)}`;
      if (list.length) changed++;
      all.push({ from: l, text: list.length ? t : null, slack: 0 });
    }
    if (!changed) stop(NOTHING, -1);
    const made = yield* pack(bytes, all, { digits: 6, loose: 0, notes: [], counts: { calls: 0, values: 0, holes: 0, arcs: 0, segments: 0, frames: 0 } });
    return { ok: true, made, want, changed, whole };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [e.why] };
    throw e;
  }
}

const bare = (t: string): string => t.replace(/[-+]?\d+(?:\.\d+)?/g, '#');
/** 다시 읽은 것이 고치기로 한 것 말고는 처음과 같고, 고친 것이 바란 값인가. 아니면 그 줄과 까닭 */
export function* sameButSpeed(first: UnfoldDoc, now: UnfoldDoc, want: SwapWant): Generator<void, Why | null> {
  const [m, w] = [first.moves, now.moves];
  const { drop, dr } = want.more;
  const known = new Set(first.warnItems.map((x) => bare(x.text)));
  for (const x of now.warnItems) if (!known.has(bare(x.text))) return { text: WARNED, line: x.line };
  if ((!drop && m.count !== w.count) || first.arcs.sweep.length !== now.arcs.sweep.length || first.source.lineCount !== now.source.lineCount) return { text: DIFFERS, line: -1 };
  for (let k = 0; k < first.arcs.center.length; k++) if (first.arcs.center[k] !== now.arcs.center[k]) return { text: DIFFERS, line: -1 };
  for (let k = 0; k < first.arcs.sweep.length; k++) if (first.arcs.sweep[k] !== now.arcs.sweep[k] || first.arcs.plane[k] !== now.arcs.plane[k]) return { text: DIFFERS, line: -1 };
  const unit = first.units === 'inch' ? 1e-4 : 1e-3;
  // ── 보정 값 ──
  const [runs, again] = [first.compRuns ?? [], now.compRuns ?? []];
  if (runs.length !== again.length) return { text: DIFFERS, line: -1 };
  for (const [k, r] of runs.entries()) {
    const q = again[k]!;
    const slot = slotIn(r);
    const goal = m.tool[r.first] === want.tool && slot !== null && want.slots.has(slot) ? r.radius + dr : r.radius;
    if (r.line !== q.line || r.side !== q.side || r.slot !== q.slot || !(Number.isNaN(goal) ? Number.isNaN(q.radius) || r.noted : Math.abs(q.radius - goal) <= 0.6 * unit)) return { text: WRONG_D, line: r.line };
  }
  const spinOf = (i: number): number => (Number.isNaN(want.spin[i]!) ? Math.abs(m.spindle[i]!) : want.spin[i]!);
  const feedOf = (i: number): number => (Number.isNaN(want.feed[i]!) ? m.feed[i]! : want.feed[i]!);
  /** 이동 i(처음)와 j(새것)가 같은가 */
  const differs = (i: number, j: number): Why | null => {
    const line = m.line[i]!;
    for (let a = 0; a < 6; a++) if (m.points[i * 3 + a] !== w.points[j * 3 + a]) return { text: DIFFERS, line };
    for (const k of ['line', 'kind', 'tool', 'flags', 'arc', 'wcs', 'hNum', 'dNum', 'modal'] as const) if (m[k][i] !== w[k][j]) return { text: DIFFERS, line };
    // 급속에 남은 S와 F는 쓰지 않는 값이다. 도는 쪽은 그대로여야 한다
    if (Math.sign(m.spindle[i]!) !== Math.sign(w.spindle[j]!)) return { text: DIFFERS, line };
    if (!cuts(m, i)) return null;
    const [spin, feed] = [spinOf(i), feedOf(i)];
    return Math.abs(Math.abs(w.spindle[j]!) - spin) > 1e-3 * Math.max(1, spin) || Math.abs(w.feed[j]! - feed) > 1e-4 * Math.max(1, feed) ? { text: WRONG, line } : null;
  };
  // ── 이동마다. 깊이를 고쳤으면 구멍은 통째로 견준다(쪼는 수가 달라질 수 있다) ──
  const [a, b] = drop ? [holesBy(m, want.tool, FLAG_MACHINE_EST), holesBy(w, want.tool, FLAG_MACHINE_EST)] : [[], []];
  if (a.length !== b.length) return { text: WRONG_Z, line: -1 };
  let [i, j, h] = [0, 0, 0];
  while (i < m.count || j < w.count) {
    if ((i + 1) % STEP === 0) yield;
    if (i >= m.count || j >= w.count) return { text: DIFFERS, line: -1 };
    const [p, q] = [a[h], b[h]];
    if (p && q && p.first === i) {
      const bad = q.first !== j ? { text: DIFFERS, line: m.line[i]! } : holeDiffers(m, w, p, q, drop!.by, unit, spinOf, feedOf);
      if (bad) return bad;
      [i, j] = [p.end, q.end];
      h++;
      continue;
    }
    const bad = differs(i, j);
    if (bad) return bad;
    i++;
    j++;
  }
  return null;
}
/** 구멍 하나: 바닥만 by만큼 깊고, 그보다 위에서 멈추는 자리와 처음과 끝의 높이 · 상태는 그대로인가 */
function holeDiffers(m: UnfoldDoc['moves'], w: UnfoldDoc['moves'], p: Hole, q: Hole, by: number, unit: number, spin: (i: number) => number, feed: (i: number) => number): Why | null {
  const line = m.line[p.first]!;
  const near = (x: number, y: number, tol = 1e-9): boolean => Math.abs(x - y) <= tol;
  const deep = Math.max(p.low, q.low) + 2 * unit;
  /** 바닥보다 위에서 끝나는 깎기 */
  const stops = (g: UnfoldDoc['moves'], o: Hole): number[] => Array.from({ length: o.end - o.first }, (_, k) => o.first + k).flatMap((i) => (cuts(g, i) && g.points[i * 3 + 5]! > deep ? [g.points[i * 3 + 5]!] : []));
  const [s, t] = [stops(m, p), stops(w, q)];
  const floor = (g: UnfoldDoc['moves'], o: Hole): number => Array.from({ length: o.end - o.first }, (_, k) => o.first + k).find((i) => cuts(g, i) && near(g.points[i * 3 + 5]!, o.low, 1e-6))!;
  const [f, e] = [floor(m, p), floor(w, q)];
  if (!near(q.low, p.low - by, 0.6 * unit) || !near(p.high, q.high) || s.length !== t.length || s.some((z, k) => !near(z, t[k]!))) return { text: WRONG_Z, line: m.line[f]! };
  for (let a = 0; a < 3; a++) if (m.points[p.first * 3 + a] !== w.points[q.first * 3 + a] || m.points[p.end * 3 + a] !== w.points[q.end * 3 + a]) return { text: DIFFERS, line };
  for (const k of ['line', 'kind', 'tool', 'flags', 'wcs', 'hNum', 'dNum', 'modal'] as const) if (m[k][f] !== w[k][e]) return { text: DIFFERS, line: m.line[f]! };
  if (Math.sign(m.spindle[f]!) !== Math.sign(w.spindle[e]!)) return { text: DIFFERS, line: m.line[f]! };
  return near(Math.abs(w.spindle[e]!), spin(f), 1e-3 * Math.max(1, spin(f))) && near(w.feed[e]!, feed(f), 1e-4 * Math.max(1, feed(f))) ? null : { text: WRONG, line: m.line[f]! };
}
