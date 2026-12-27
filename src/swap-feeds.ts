/**
 * 640차: 바꾼 공구의 S와 F만 고친 글(순수 셈 — 값은 src/swap.ts condsOf, 화면은 src/app/swap-ui.ts). 처음 글의 S와 F 낱말의 수만 바꾸고 나머지 바이트는 그대로 둔다.
 *
 * 낱말 하나는 다음 S(F)가 나올 때까지의 이동에 듣는다. 그 이동이 모두 이 공구의 것이고 바랄 값이 하나일 때만 고친다. 다른 공구가 물려받거나, 여러 번 도는 줄이 저마다 다른 값을 바라거나, 변수나 식으로 적었으면
 * 짓지 않고 그 줄과 까닭을 준다. 지은 뒤 다시 읽어 이동마다의 자리 · 공구 · 상태가 처음과 같고, 이 공구의 S와 F가 정한 값이고, 다른 공구의 것이 그대로일 때만 낸다(sameButSpeed).
 *
 * 일의 양: 돈 블록의 수 + 이동 수.
 */
import { FLAG_INVERSE_TIME, FLAG_MACHINE_EST, FLAG_PER_REV, MOVE_RAPID } from './model';
import { STEP, Stop, readRow, stop } from './place';
import type { Why } from './restart';
import type { SwapCond } from './swap';
import { sourceLine } from './text';
import { pack, type Out, type UnfoldDoc, type Unfolded } from './unfold';
import { heiLine, sieLine } from './words';

const SHARED = '이 줄의 값을 다른 공구나 다른 조건의 길도 물려받습니다. 그 길의 첫 줄에 값을 따로 적은 뒤 다시 지으십시오.';
const ODD = '값을 변수나 식으로 적은 줄은 고치지 않습니다. 표의 값을 보고 직접 고치십시오.';
const NONE = '앞에 값을 적은 줄이 없습니다.';
const INVERSE = '시간으로 적은 이송(G93)은 고치지 않습니다.';
const CYCLE = '사이클의 값(Q206 · FFP1 …)으로 적은 이송은 고치지 않습니다. 표의 값을 보고 직접 고치십시오.';
const DIFFERS = '지은 파일을 다시 읽으니 이 줄의 길이나 상태가 처음 파일과 다릅니다.';
const WRONG = '지은 파일을 다시 읽으니 이 줄의 S나 F가 정한 값과 다릅니다.';
const WARNED = '지은 파일을 읽으니 처음 파일에 없던 경고가 나옵니다.';
const SAME_SPEED = '바꿀 S와 F가 없습니다.';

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

interface SwapWant {
  /** 이동마다 바라는 S와 F(NaN = 그대로) */
  spin: Float64Array;
  feed: Float64Array;
}
const cuts = (m: UnfoldDoc['moves'], i: number): boolean => m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST);
const keyOf = (m: UnfoldDoc['moves'], i: number): string => `${Math.abs(m.spindle[i]!)} ${m.feed[i]} ${!!(m.flags[i]! & FLAG_PER_REV)}`;
function wantOf(m: UnfoldDoc['moves'], tool: number, conds: readonly SwapCond[]): SwapWant {
  const by = new Map(conds.map((c) => [`${c.spin} ${c.feed} ${c.rev}`, c]));
  const out: SwapWant = { spin: new Float64Array(m.count).fill(NaN), feed: new Float64Array(m.count).fill(NaN) };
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
export function* makeSpeeds(d: UnfoldDoc, bytes: Uint8Array, tool: number, conds: readonly SwapCond[]): Generator<void, { ok: true; made: Unfolded; want: SwapWant; changed: number } | { ok: false; whys: Why[] }> {
  try {
    const { moves: m, source } = d;
    const s = d.steps!;
    if (s.fault) throw new Stop(s.fault);
    const kind = d.kind === 'heidenhain' ? 'h' : d.dialect === 'siemens' ? 's' : 'g';
    const want = wantOf(m, tool, conds);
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
      const list = [...(edits.get(l) ?? [])].flatMap(([w, v]) => (v === null ? [] : [[w, v] as const])).sort(([a], [b]) => b.from - a.from);
      for (const [w, v] of list) t = `${t.slice(0, w.from)}${text(v, t.slice(w.from, w.end))}${t.slice(w.end)}`;
      if (list.length) changed++;
      all.push({ from: l, text: list.length ? t : null, slack: 0 });
    }
    if (!changed) stop(SAME_SPEED, -1);
    const made = yield* pack(bytes, all, { digits: 6, loose: 0, notes: [], counts: { calls: 0, values: 0, holes: 0, arcs: 0, segments: 0, frames: 0 } });
    return { ok: true, made, want, changed };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [e.why] };
    throw e;
  }
}

const bare = (t: string): string => t.replace(/[-+]?\d+(?:\.\d+)?/g, '#');
/** 다시 읽은 것이 S와 F 말고는 처음과 같고, S와 F가 바란 값인가. 아니면 그 줄과 까닭 */
export function* sameButSpeed(first: UnfoldDoc, now: UnfoldDoc, want: SwapWant): Generator<void, Why | null> {
  const [m, w] = [first.moves, now.moves];
  const known = new Set(first.warnItems.map((x) => bare(x.text)));
  for (const x of now.warnItems) if (!known.has(bare(x.text))) return { text: WARNED, line: x.line };
  if (m.count !== w.count || first.arcs.sweep.length !== now.arcs.sweep.length || first.source.lineCount !== now.source.lineCount) return { text: DIFFERS, line: -1 };
  for (let k = 0; k < first.arcs.center.length; k++) if (first.arcs.center[k] !== now.arcs.center[k]) return { text: DIFFERS, line: -1 };
  for (let k = 0; k < first.arcs.sweep.length; k++) if (first.arcs.sweep[k] !== now.arcs.sweep[k] || first.arcs.plane[k] !== now.arcs.plane[k]) return { text: DIFFERS, line: -1 };
  for (let i = 0; i < m.count; i++) {
    if (i % STEP === STEP - 1) yield;
    const line = m.line[i]!;
    for (let a = 0; a < 6; a++) if (m.points[i * 3 + a] !== w.points[i * 3 + a]) return { text: DIFFERS, line };
    for (const k of ['line', 'kind', 'tool', 'flags', 'arc', 'wcs', 'hNum', 'dNum', 'modal'] as const) if (m[k][i] !== w[k][i]) return { text: DIFFERS, line };
    // 급속에 남은 S와 F는 쓰지 않는 값이다. 도는 쪽은 그대로여야 한다
    if (Math.sign(m.spindle[i]!) !== Math.sign(w.spindle[i]!)) return { text: DIFFERS, line };
    if (!cuts(m, i)) continue;
    const spin = Number.isNaN(want.spin[i]!) ? Math.abs(m.spindle[i]!) : want.spin[i]!;
    const feed = Number.isNaN(want.feed[i]!) ? m.feed[i]! : want.feed[i]!;
    if (Math.abs(Math.abs(w.spindle[i]!) - spin) > 1e-3 * Math.max(1, spin) || Math.abs(w.feed[i]! - feed) > 1e-4 * Math.max(1, feed)) return { text: WRONG, line };
  }
  return null;
}
