/**
 * 628차: Sinumerik과 Heidenhain 프로그램을 펼친 새 글(순수 셈 — 고르는 것과 견주기는 unfold.ts와 같다).
 *
 * G-code의 펼치기(unfold.ts makeFlat)처럼 해석기가 돈 차례(steps.ts)를 따라 줄을 옮긴다. 다른 것:
 *
 * - **부르기**에는 구간 되풀이(REPEAT 표지 · CALL LBL REP)까지 든다. 표지와 돌아오는 줄(RET · LBL 0)은 함께 뺀다.
 * - **틀**(TRANS · ROT · SCALE · MIRROR · CYCL DEF 7 · 8 · 10 · 11 · 26)과 극좌표(AP=RP= · LP · CP)는 글을 셈해 고치지 않고, 해석기가 그 블록을 마친 자리와 그린 원호의 중심을 그대로 적는다.
 *   축을 글자로 적는 법이 여럿이라(X=AC(…) · IX · RP=) 규칙을 다시 짜면 해석기와 어긋날 수 있기 때문이다.
 * - 뜻을 확인하지 못한 말이 틀 안에 있거나, 사이클이 자리를 스스로 들고 있으면(POCKET3 · HOLES2 · PATTERN DEF) 그 줄을 말하고 짓지 않는다.
 *
 * 일의 양: 돈 블록의 수 + 새 줄의 수. STEP줄마다 쉰다(yield).
 */
import { affine, applyAffine, invertAffine } from './affine';
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, PLANE_AXES, type NcCompRun } from './model';
import { NO_END, PECK_SCALED, SKIP, STEP, Stop, stop } from './place';
import type { Why } from './restart';
import { HEI_DRILLS, HOLE_DWELL, HOLE_F, HOLE_FEED, HOLE_FROM, HOLE_HIGH, NO_VALUE, STEP_BACK, STEP_CALL, STEP_CTRL, STEP_INC, STEP_LOOP, STEP_SET, TURN_DWELL, type NcStepFrame } from './steps';
import { sourceLine } from './text';
import { turnPoints } from './sim/turn-setup';
import { N_DRILL, N_GROOVE, N_LEFT, N_NOSE, N_THREAD_WORDS, N_TURN, grooved, wordsBody, wordsWhy } from './unfold-lathe';
import { ARC_MIXED, COMP_SIZE, HIGH, NEED_SUBS, NEED_VALUES, N_DRIFT, N_KEPT, N_ROUND, SCALED, SCALED_ARC, UNREAD, chords, framesOf, pack, patch, sizeOf, steady, tightOf, type Cut, type Out, type UnfoldAsk, type UnfoldDoc, type UnfoldResult } from './unfold';
import { heiEnd, heiLine, qRefs, sieLine, type HeiLine, type SieLine, type Token } from './words';

const NEED_CYCLES = '좌표로 바꾸는 틀 안의 사이클입니다. 사이클의 높이와 자리도 함께 바뀌어야 하니 「고정 사이클」도 고르십시오.';
const FRAMED_CYCLE = '좌표로 바꾸는 틀 안에서 자리를 스스로 들고 있는 사이클입니다. 어떻게 바뀌는지 확인하지 못해 짓지 않습니다.';
const FRAMED_WORD = (t: string): string => `좌표로 바꾸는 틀 안의 「${t}」은(는) 어떻게 고쳐야 하는지 확인하지 못했습니다.`;
const GROOVE_ODD = '이 홈의 어느 이동을 어느 귀로 깎는지 가리지 못했습니다.';
const CONTOUR_VALUES = '사이클이 부르는 윤곽이 변수를 씁니다. 변수를 풀면 윤곽의 값이 사라집니다. 선반이면 「선반 사이클」도 함께 고르십시오.';
const N_LABEL = '되풀이해 적은 줄에서는 표지와 줄 번호를 뺐습니다.';
export const N_NUMBERS = '블록 번호를 차례대로 다시 매겼습니다.';
const N_PECK = '쪼아 뚫을 때 다시 들어가는 틈은 사이클이 스스로 정하는 값입니다. 앱이 정한 값으로 적었습니다.';

const SIE_DRILLS: ReadonlySet<string> = new Set(['CYCLE81', 'CYCLE82', 'CYCLE83']);
const SIE_FRAMES = /^(?:A?(?:TRANS|ROT|SCALE|MIRROR|ROTS)|CROTS)$/;
const SIE_POLES: ReadonlySet<number> = new Set([110, 111, 112]);
const SIE_MACHINE: ReadonlySet<number> = new Set([53, 153, 74, 75]);
/** 자리를 스스로 드는 사이클과 무늬 */
const SIE_PLACED = /^(?:HOLES\d|CYCLE801|POCKET\d|SLOT\d|LONGHOLE|CYCLE(?:6|7|9)\d+|CYCLE899|CYCLE80[02])$/;
const SIE_POINT: ReadonlySet<string> = new Set(['X', 'Y', 'Z', 'AP', 'RP', 'ANG', 'ANG1', 'ANG2']);
const SIE_ARC: ReadonlySet<string> = new Set(['I', 'J', 'K', 'CR', 'AR', 'I1', 'J1', 'K1', 'CIP', 'CT']);
const SIE_CORNER: ReadonlySet<string> = new Set(['RND', 'RNDM', 'CHF', 'CHR']);
const HEI_FRAMES = /^CYCL DEF (?:7|8|10|11|26)(?:\.|$)|^TRANS DATUM\b/;
const AFTER_SIE: ReadonlySet<number> = new Set([0, 1, 2, 5, 9, 30]);

const letter = (a: number): string => 'XYZ'[a]!;
/** 끝의 0과 소수점을 뺀 수 */
const trim = (v: number, digits: number): string => String(Number(v.toFixed(digits)) + 0);

export function* makeFlatWords(d: UnfoldDoc, bytes: Uint8Array, ask: UnfoldAsk): Generator<void, UnfoldResult> {
  try {
    const hei = d.kind === 'heidenhain';
    const s = d.steps!;
    if (s.fault) throw new Stop(s.fault);
    if (!s.count) stop(NO_END, -1);
    const lathe = !!d.lathe;
    // 631차: 선반 사이클의 윤곽은 다른 자리(부프로그램이나 표지 사이)에 있어, 풀면 돈 차례대로 적는다
    const flat = ask.subs || ask.macros || (lathe && ask.cycles);
    const said = new Map<number, string[]>();
    if (lathe) for (const w of d.warnItems) for (const l of (w as { lines?: number[] }).lines ?? [w.line]) said.set(l, [...(said.get(l) ?? []), w.text]);
    /** 그대로 둔 선반 사이클, 풀어 적은 것에 붙일 말 */
    const left = new Set<string>();
    const turnNotes = new Set<string>();
    const { source, moves: m, arcs } = d;
    /** 632차: 날의 폭을 넣은 공구의 홈은, 두 귀로 깎는 이동을 한 날의 자리로 옮긴 점에서 적는다 */
    const spans = d.grooves ?? [];
    const cutters = new Map<number, string>();
    let moved: Float64Array | null = null;
    if (lathe && ask.cycles && ask.widths?.size && spans.length) {
      const kinds = new Map<number, 'groove' | 'face'>();
      for (let q = 0; q < spans.length; q += 6) kinds.set(m.tool[spans[q]!]!, spans[q + 2] ? 'groove' : 'face');
      moved = turnPoints(d as never, [...ask.widths].map(([number, w]) => ({ number, tool: { kind: kinds.get(number) ?? 'groove', tip: w.tip, size: w.size, r: 0, angle: 118, bar: 0 } })) as never);
    }
    const texts = new Map<number, string>();
    const textOf = (l: number): string => {
      let t = texts.get(l);
      if (t === undefined) texts.set(l, (t = sourceLine(source, l)));
      return t;
    };
    const sies = new Map<number, SieLine>();
    const sie = (l: number): SieLine => {
      let x = sies.get(l);
      if (!x) sies.set(l, (x = sieLine(textOf(l))));
      return x;
    };
    // ── 자릿수 ──
    let digits = d.units === 'inch' ? 5 : 4;
    for (let i = 0; i < source.lineCount; i++) {
      if (i % STEP === STEP - 1) yield;
      const t = textOf(i);
      for (const q of t.slice(0, t.indexOf(';') < 0 ? t.length : t.indexOf(';')).matchAll(/[XYZIJ]\s*=?\s*[-+]?\d*\.(\d+)/gi)) digits = Math.max(digits, Math.min(6, q[1]!.length));
    }
    const counts = { calls: 0, values: 0, holes: 0, arcs: 0, segments: 0, frames: 0 };
    const kept = new Set<string>();
    let [rounded, drifts, pecked, dropped] = [false, false, false, false];
    const drift = [0, 0, 0];
    const plain = (v: number): string => {
      const t = trim(v, digits);
      if (Math.abs(Number(t) - v) > 1e-9) rounded = true;
      return t;
    };
    /** 좌표의 글: Heidenhain은 부호를 늘 적는다 */
    const num = (v: number): string => {
      const t = plain(v);
      return hei && t[0] !== '-' ? `+${t}` : t;
    };

    // ── 줄 하나씩 ──
    const out: Out[] = [];
    const fixed = new Map<number, (string | null)[]>();
    const seen = new Uint8Array(source.lineCount);
    const frame = framesOf(s);
    const checked = new Map<NcCompRun, Map<number, string>>();
    /** 새 글에서 켜진 이동 방식(Sinumerik) */
    let mode = 0;
    let turned = false;
    /** 켜 둔 MCALL을 풀어 적는가 */
    let opened = false;
    /** 634차: 놓여 있는 극(Heidenhain, 새 글의 좌표)과, 뒤에서 그 극을 쓰는 돈 차례 */
    let pole: readonly number[] | null = null;
    let poled: Uint8Array | null = null;
    const needsPole = (k: number): boolean => {
      if (!poled) {
        poled = new Uint8Array(s.count + 1);
        for (let i = s.count - 1; i >= 0; i--) poled[i] = s.poles.has(i) ? 0 : /^\s*(?:\/\s*)?(?:\d+\s+)?(?:\/\s*)?(?:C|CP|LP|CTP)\s/i.test(textOf(s.line[i]!)) ? 1 : poled[i + 1]!;
      }
      return !!poled[k + 1];
    };

    for (let k = 0; k < s.count; k++) {
      if (k % STEP === STEP - 1) yield;
      const l = s.line[k]!;
      const f = frame.next().value;
      const flags = s.flags[k]!;
      const until = hei ? heiEnd(textOf, l, source.lineCount) : l + 1;
      const src = textOf(l);
      const first = !seen[l];
      seen[l] = 1;
      const mine: (string | null)[] = [];
      const backs = new Set<number>();
      const done = (): void => {
        // 629차: 건너뛰는 블록은 처음 글자 그대로나 표시(/)가 붙은 한 줄로 남을 때만 같다(unfold.ts와 같은 규칙)
        if (src.includes('/') && (hei ? heiLine(src).skip && heiLine(src).words.length : sie(l).skip && sie(l).tokens.length) && !(mine.length === 1 && /^\s*\//.test(mine[0]!)) && !(mine.length === until - l && mine.every((t, i) => t === textOf(l + i)))) stop(SKIP, l);
        if (flat) for (const [i, text] of mine.entries()) out.push({ from: l, text, slack: Math.max(drift[0]!, drift[1]!, drift[2]!), ...(backs.has(i) ? { back: true } : {}) });
        else {
          const had = fixed.get(l);
          if (had && (had.length !== mine.length || had.some((t, i) => t !== mine[i]))) stop(NEED_SUBS, l);
          fixed.set(l, mine);
        }
      };
      /** 처음 글 그대로(여러 줄에 이은 블록이면 모두) */
      const same = (): void => {
        for (let i = l; i < until; i++) mine.push(textOf(i));
      };
      const remark = (): void => {
        // 여러 줄에 이은 블록의 주석은 값마다의 이름이라 값과 함께 뺀다
        if (first && until === l + 1) for (let i = l; i < until; i++) {
          const q = hei ? heiLine(textOf(i), i > l).note : sie(i).note;
          if (q < textOf(i).length) mine.push(textOf(i).slice(q));
        }
        done();
      };
      const hole = s.holes.get(k);
      const [from, to] = [s.move[k]!, k + 1 < s.count ? s.move[k + 1]! : m.count];
      let arc = -1;
      if (!hole) for (let i = from; i < to; i++) if (m.arc[i]! >= 0) arc = i;

      if (hei ? heidenhain() : sinumerik()) done();

      // ───────────────────────── Sinumerik ─────────────────────────
      /** 거짓이면 이미 적었다 */
      function sinumerik(): boolean {
        const r = sie(l);
        const { tokens } = r;
        if (/^\s*%/.test(src) || (!tokens.length && r.odd === null && !(flags & (STEP_CTRL | STEP_SET | STEP_CALL | STEP_LOOP | STEP_BACK)))) {
          if (!flat || first) same();
          return true;
        }
        const cuts = s.cuts.get(k) ?? [];
        if (r.skip && (flags & (STEP_CTRL | STEP_SET | STEP_CALL | STEP_LOOP | STEP_BACK) || cuts.length)) stop(SKIP, l);
        const says = !!(flags & (STEP_CTRL | STEP_SET));
        if (says || cuts.length) need(ask.macros);
        if (says) return remark(), false;
        /** 돌아가는 줄(주 프로그램의 끝에 적은 M17은 끝내는 줄이다) */
        const leaves = !!(flags & STEP_BACK) && s.depth[k]! > 0;
        if (flags & STEP_BACK && !leaves) return same(), true;
        if (leaves && flat && !tokens.some((x) => x.as === 'word')) return remark(), false;
        if (flags & STEP_LOOP) {
          if (!flat) return same(), true;
          counts.calls++;
          mine.push(`; ${src.slice(r.head, r.note).trim()}`);
          return true;
        }
        if (r.odd !== null) stop(UNREAD(r.odd), l);
        const edits: Cut[] = [];
        const drop = (x: Token): void => void edits.push({ at: x.at, end: x.end, text: '' });
        const gs = tokens.filter((x) => x.c === 'G' && x.as === 'word').map((x) => x.v!);
        const name = tokens.find((x) => x.as === 'name' || x.as === 'call');
        // ── 틀 ──
        if (ask.frames && name && SIE_FRAMES.test(name.c)) {
          counts.frames++;
          return remark(), false;
        }
        if (ask.frames && gs.some((g) => g === 58 || g === 59)) stop(FRAMED_WORD('G58 · G59'), l);
        if (ask.frames && gs.some((g) => SIE_POLES.has(g))) return remark(), false;
        const size = sizeOf(f.xf);
        const bent = ask.frames && !!f.xf;
        if (bent && !size) stop(SCALED, l);
        // ── 식의 값 ──
        const gone: [number, number][] = [];
        for (let i = 0; i < cuts.length; i += 3) if (Number.isNaN(cuts[i + 2]!)) gone.push([cuts[i]!, cuts[i + 1]!]);
        for (const [a, b] of gone) edits.push({ at: a, end: b, text: '' });
        for (let i = 0; i < cuts.length; i += 3) {
          const [a, b, v] = [cuts[i]!, cuts[i + 1]!, cuts[i + 2]!];
          if (Number.isNaN(v) || gone.some((x) => a >= x[0] && b <= x[1])) continue;
          counts.values++;
          const x = tokens.find((q) => a >= q.at && b <= q.end);
          const whole = !!x && /^(?:[TDMGHNLP]|TURN)$/.test(x.c);
          if (whole && Math.abs(v - Math.round(v)) > 1e-6) stop(UNREAD(`${x.c}=${trim(v, 6)}`), l);
          edits.push({ at: a, end: b, text: whole ? String(Math.round(v)) : x?.c === 'F' || x?.c === 'S' ? trim(v, Math.max(4, digits)) : plain(v) });
          const q = x ? 'XYZ'.indexOf(x.c) : -1;
          if (q >= 0 && !bent) {
            const inc = /^\s*C?IC\s*\(/i.test(src.slice(x!.from)) || (!!(flags & STEP_INC ? !gs.includes(90) : gs.includes(91)) && !/^\s*C?AC\s*\(/i.test(src.slice(x!.from)));
            const e = Math.abs(Number(trim(v, digits)) - v);
            if (inc && e > 1e-9) [drift[q], drifts] = [drift[q]! + e, true];
            else if (!inc) drift[q] = 0;
          }
        }
        const machine = gs.some((g) => SIE_MACHINE.has(g)) || tokens.some((x) => x.c === 'SUPA');
        const relative = flags & STEP_INC ? !gs.includes(90) : gs.includes(91);
        for (const x of tokens) if ('XYZ'.includes(x.c) && x.c.length === 1 && x.v !== null && !relative) drift['XYZ'.indexOf(x.c)] = 0;
        // ── 부르기 ──
        const sub = !!(flags & STEP_CALL);
        const calling = tokens.filter((x) => (sub && ((x.c === 'L' && x.as === 'word') || (x.c === 'P' && x.as !== 'name') || x.as === 'call' || (x.as === 'name' && !/^(?:SUPA|CIP|CT|MCALL)$/.test(x.c)) || x.as === 'text')) || (leaves && x.c === 'M' && (x.v === 17 || x.v === 2 || x.v === 30)));
        if (flat) {
          for (const x of calling) drop(x);
          for (const x of tokens) if (x.as === 'label') drop(x);
          if (r.number !== null && first === false) {
            edits.push({ at: src.search(/N/i), end: r.head, text: '' });
            dropped = true;
          }
        }
        // ── 모달 부르기와 사이클 ──
        const modal = tokens.find((x) => x.c === 'MCALL');
        const cycle = tokens.find((x) => x.as === 'call' && /^CYCLE8/.test(x.c));
        const pattern = tokens.find((x) => x.as === 'call' && /^(?:HOLES\d|CYCLE801)$/.test(x.c));
        if (modal) {
          const what = tokens[tokens.indexOf(modal) + 1];
          const was = opened;
          opened = !lathe && !!what && ask.cycles && SIE_DRILLS.has(what.c);
          if (flat && what && !cycle) return remark(), false; // 부프로그램을 모달로 부름: 부를 때마다 펼쳤다
          if (opened || (!what && was)) return remark(), false;
          if (cycle) keeps(cycle.c);
          if (bent && cycle && offZ()) stop(NEED_CYCLES, l);
          if (flat && !what && !first) return remark(), false;
          return write(edits), true;
        }
        // 631차: 선반 — 구멍 사이클은 그대로 두고, 선반 사이클은 간 길을 적는다
        const turn = lathe && ask.cycles ? s.turns.get(k) : undefined;
        let cut2: string[] | null = null;
        let returns = false;
        if (turn) {
          const own = m.tool[to - 1];
          const wide = turn.name === 'CYCLE93' && moved && to > from ? ask.widths!.get(own!) : undefined;
          const why = wordsWhy(turn, said.get(l) ?? [], !!wide);
          if (typeof why === 'string') stop(why, l);
          if (why === null) left.add(turn.name!);
          else {
            let path = turn;
            if (wide) {
              const mine2: (readonly [number, number])[] = [];
              let [base, axis, low, high] = [-1, 2 as 0 | 2, 0, 0];
              for (let q = 0; q < spans.length; q += 6)
                if (spans[q]! >= from && spans[q]! < to) {
                  if (base < 0) [base, axis, low, high] = [spans[q]!, spans[q + 2] ? 2 : 0, spans[q + 3]!, spans[q + 4]!];
                  mine2.push([spans[q]! - base, spans[q + 1]! - base]);
                }
              const one = f.scale * (axis ? 1 : turn.wide);
              const count = turn.path.filter((v, q) => q % 6 === 1 && v !== TURN_DWELL).length;
              if (base < 0 || f.xf || count !== to - base) stop(GROOVE_ODD, l);
              const got: string | typeof turn = grooved(turn, { axis, shift: (n) => (moved![(base + n + 1) * 3 + axis]! - m.points[(base + n + 1) * 3 + axis]!) / one, wide: wide.size / one, low: low / one, high: high / one, spans: mine2, num: plain });
              if (typeof got === 'string') throw new Stop({ text: got, line: l });
              path = got;
              returns = Math.abs(moved![to * 3 + axis]! - m.points[to * 3 + axis]!) / one > 10 ** -digits;
              cutters.set(own!, `${wide.name} ${plain(wide.size)}`);
            }
            const made = wordsBody(path, plain, 10 ** -digits);
            cut2 = made.body;
            for (const [on, t] of [[true, N_TURN], [made.nose, N_NOSE], [made.threads, N_THREAD_WORDS]] as const) if (on) turnNotes.add(t);
            if (made.moved) rounded = true;
            counts.holes++;
          }
        }
        const drills = !lathe && !!hole && ask.cycles && (cycle ? SIE_DRILLS.has(cycle.c) : opened);
        if (hole && !drills && bent && (offZ() || pattern)) stop(NEED_CYCLES, l);
        if (cycle && !drills) keeps(cycle.c);
        const placed = tokens.find((x) => x.as === 'call' && SIE_PLACED.test(x.c));
        if (bent && placed && !drills) stop(FRAMED_CYCLE, l);
        if (!ask.frames && f.xf && drills && !size) stop(SCALED, l);
        // ── 자리 ──
        const points = tokens.filter((x) => SIE_POINT.has(x.c) && x.as !== 'call');
        const polar = points.some((x) => x.c === 'AP' || x.c === 'RP');
        const bend = arc >= 0 && ask.arcs > 0;
        const own = tokens.filter((x) => (x.c === 'G' && x.as === 'word' && (x.v === 2 || x.v === 3)) || SIE_ARC.has(x.c) || x.c === 'TURN');
        const at = s.ends.get(k);
        const moves2 = points.length > 0 || own.some((x) => x.c !== 'G');
        let text: string;
        if (bend) {
          if (to - from !== 1 || tokens.some((x) => SIE_CORNER.has(x.c))) stop(ARC_MIXED, l);
          const body = split(arc, f, relative);
          for (const x of [...own, ...points]) drop(x);
          const late = tokens.filter((x) => x.c === 'M' && x.as === 'word' && AFTER_SIE.has(x.v!));
          for (const x of late) drop(x);
          text = clean(patch(src, tidy(edits)));
          if (!hollow(text)) mine.push(text);
          for (const [i, p] of body.entries()) mine.push(i ? p : `G1 ${p}`);
          if (late.length) mine.push(late.map((x) => src.slice(x.at, x.end)).join(' '));
          [mode, turned] = [1, true];
          drift.fill(0);
        } else {
          if (at && !machine && moves2 && (bent || (ask.frames && polar))) {
            // 틀을 거친 자리
            if (arc < 0 && own.some((x) => SIE_ARC.has(x.c))) stop(SCALED_ARC, l);
            if (to - from > 1 && !hole) stop(ARC_MIXED, l);
            const [a0, a1, a2] = plane();
            // 돌린 틀에서는 한 축만 적어도 두 축이 함께 간다
            const both = polar || points.some((x) => x.c.startsWith('ANG')) || (skewed(f) && points.some((x) => x.c !== letter(a2)));
            const given = [0, 1, 2].filter((a) => points.some((x) => x.c === letter(a)) || (both && a !== a2));
            if (size && size[0] !== 1 && tokens.some((x) => SIE_CORNER.has(x.c))) stop(FRAMED_WORD(tokens.find((x) => SIE_CORNER.has(x.c))!.c), l);
            const say = (a: number, v: number): string => (relative ? `${letter(a)}=AC(${plain(v / f.scale)})` : `${letter(a)}${plain(v / f.scale)}`);
            const words = given.map((a) => say(a, at[a]!));
            const g = arc >= 0 ? m.arc[arc]! : -1;
            if (g >= 0) {
              const c = [0, 1, 2].map((a) => (arcs.center[g * 3 + a]! - f.off[a]!) / f.scale);
              words.unshift(`G${arcs.sweep[g]! > 0 ? 3 : 2}`);
              for (const a of [a0, a1]) words.push(`${'IJK'[a]}=AC(${plain(c[a]!)})`);
              mode = arcs.sweep[g]! > 0 ? 3 : 2;
            }
            const spot = [...points, ...own].reduce((p, q) => (q.at < p.at ? q : p));
            for (const x of [...points, ...own]) if (x.c !== 'TURN') drop(x);
            for (const e of edits) if (e.at === spot.at) e.text = words.join(' ');
            if (!edits.some((e) => e.at === spot.at && e.text)) edits.push({ at: spot.at, end: spot.at, text: `${words.join(' ')} ` });
          } else if (arc >= 0 && arc === from && !lathe) {
            // 온 원에 가까우면 반지름 대신 가운데를 적는다(634차)
            const size2 = own.find((x) => x.c === 'CR' || x.c === 'AR');
            const c = size2 && !own.some((x) => /^[IJK]$/.test(x.c)) ? steady(d, arc, digits, (p) => (ask.frames ? bared(f, p, hei) : inside(f, p, hei))) : null;
            if (c) edits.push({ at: size2!.at, end: size2!.end, text: plane().slice(0, 2).map((a) => `${'IJK'[a]}=AC(${plain(c[a]!)})`).join(' ') });
          }
          if (bent && f.xf![0]! * f.xf![4]! - f.xf![1]! * f.xf![3]! < 0) for (const x of tokens) if (x.c === 'G' && (x.v === 41 || x.v === 42)) edits.push({ at: x.at, end: x.end, text: x.v === 41 ? 'G42' : 'G41' });
          if (drills) for (const x of [cycle, pattern]) if (x) drop(x);
          if (cut2) for (const x of tokens) if (x.as === 'call' && x.c === turn!.name) drop(x);
          text = clean(patch(src, tidy(edits)));
          const g = gs.some((v) => v >= 33 && v < 36) ? 33 : gs.filter((v) => v >= 0 && v <= 3).at(-1);
          const drawn = !!at && arc >= 0 && (bent || (ask.frames && polar));
          const special = own.some((x) => x.c === 'CIP' || x.c === 'CT');
          if (drawn) void 0; // 도는 쪽을 새로 적었다
          else if (special) mode = 4;
          else if (g !== undefined) mode = g;
          else if (lathe && mode === 33) void 0; // 나사는 이어진다
          else if (moves2 && !machine && !(cycle || pattern) && mode !== s.motion[k]! && turned) {
            if (s.motion[k] === 4) stop(ARC_MIXED, l);
            const j = sieLine(text).tokens.find((x) => x.as !== 'label')?.at ?? 0;
            text = `${text.slice(0, j)}G${s.motion[k]} ${text.slice(j)}`;
            mode = s.motion[k]!;
          }
          if (!hollow(text)) mine.push(text);
          else {
            const c = first && r.note < src.length ? src.slice(r.note) : '';
            if (c && !text.includes(c)) mine.push(c);
          }
        }
        if (flat && sub && calling.length) {
          counts.calls++;
          mine.push(`; ${calling.filter((x) => x.c !== 'P').map((x) => src.slice(x.at, x.end)).join(' ')}`);
        }
        if (cut2 || drills) {
          const body = cut2 ?? drill(hole!, l, f, !!pattern);
          if (cut2?.length) [mode, turned] = [0, true];
          if (body.length) {
            if (relative) body[0] = `G90 ${body[0]}`;
            for (const t of body) mine.push(t);
            if (returns) backs.add(mine.length - 1);
            if (relative) mine.push('G91');
          }
        }
        return true;
      }
      /** 식이 있거나 갈래인데 고르지 않았다 */
      function need(ok: boolean): void {
        if (!ok) stop(NEED_VALUES, l);
        const u = [...s.unset].find(([, at]) => at === l);
        if (u) stop(NO_VALUE(u[0]), l);
      }
      function plane(): readonly [number, number, number] {
        return PLANE_AXES[arc >= 0 ? arcs.plane[m.arc[arc]!]! : (m.modal[Math.min(m.count - 1, from)]! & 3)]!;
      }
      /** 사이클의 높이까지 바뀌는 틀인가 */
      function offZ(): boolean {
        const size = sizeOf(f.xf);
        return !!f.xf && (!size || size[1] !== 1 || Math.abs(f.xf[11]!) > 1e-9);
      }
      function keeps(n: string): void {
        if (ask.cycles) kept.add(n);
      }
      function write(edits: Cut[]): void {
        const text = clean(patch(src, tidy(edits)));
        if (!hollow(text)) mine.push(text);
      }

      // ───────────────────────── Heidenhain ─────────────────────────
      function heidenhain(): boolean {
        const lines: HeiLine[] = [];
        for (let i = l; i < until; i++) lines.push(heiLine(textOf(i), i > l));
        const words = lines.flatMap((x, i) => x.words.map((w) => ({ ...w, row: i })));
        const code = words.map((w) => w.t).join(' ');
        if (!words.length || code[0] === '*') {
          if (!flat || first) same();
          return true;
        }
        if (lines[0]!.skip && (flags & (STEP_CTRL | STEP_SET | STEP_CALL | STEP_LOOP | STEP_BACK) || s.asked.has(k))) stop(SKIP, l);
        const values = s.asked.get(k);
        if (flags & (STEP_CTRL | STEP_SET)) return need(ask.macros), remark(), false;
        if (/^BEGIN PGM/.test(code)) {
          if (!s.depth[k] || !flat) same();
          return true;
        }
        if (flags & (STEP_CALL | STEP_LOOP | STEP_BACK)) {
          if (!flat || (/^END PGM/.test(code) && !s.depth[k])) return same(), true;
          if (flags & (STEP_CALL | STEP_LOOP) && !/^SEL /.test(code)) {
            // 구간 되풀이는 부르는 줄을 되풀이한 만큼 지난다: 처음 한 번만 적는다
            if (!first && flags & STEP_LOOP) return true;
            counts.calls++;
            mine.push(`; ${code}`);
          }
          return true;
        }
        const edits: Cut[][] = lines.map(() => []);
        const drop = (w: { row: number; at: number; end: number }, text = ''): void => void edits[w.row]!.push({ at: w.at, end: w.end, text });
        if (values) {
          need(ask.macros);
          let i = 0;
          for (let row = 0; row < lines.length; row++)
            for (const q of qRefs(textOf(l + row))) {
              const v = values[i++]!;
              if (Number.isNaN(v)) stop(NO_VALUE(q.name), l);
              counts.values++;
              const n = q.sign === '-' ? -v : v;
              const bare = /^(?:F[UZ]?|S)$/.test(q.head) || /^TOOL (?:CALL|DEF)/.test(code);
              const t = bare ? trim(n, Math.max(4, digits)) : num(n);
              edits[row]!.push({ at: q.at, end: q.end, text: t });
              const a = 'XYZ'.indexOf(q.head.at(-1) ?? '-');
              const e = Math.abs(Number(t) - n);
              if (a >= 0 && q.head[0] === 'I' && e > 1e-9) [drift[a], drifts] = [drift[a]! + e, true];
              else if (a >= 0 && q.head[0] !== 'I') drift[a] = 0;
            }
        }
        for (const w of words) if (/^[XYZ][-+.\d]/.test(w.t)) drift['XYZ'.indexOf(w.t[0]!)] = 0;
        // ── 틀 ──
        if (ask.frames && HEI_FRAMES.test(code)) {
          if (/^(?:CYCL DEF \d+\.0|TRANS)/.test(code)) counts.frames++;
          return remark(), false;
        }
        const size = sizeOf(f.xf);
        const bent = ask.frames && (!!f.xf || f.off.some((v) => v));
        if (bent && !size) stop(SCALED, l);
        const flip = !!f.xf && f.xf[0]! * f.xf[4]! - f.xf[1]! * f.xf[3]! < 0;
        const high = !!f.off[2] || (!!size && size[1] !== 1) || (!!f.xf && Math.abs(f.xf[11]!) > 1e-9);
        // ── 사이클 ──
        const def = /^CYCL DEF (\d+)(?:\.(\d))?/.exec(code);
        const n = def ? Number(def[1]) : 0;
        if (def && ask.cycles && HEI_DRILLS.has(n) && !hole) return remark(), false;
        const drills = !!hole && ask.cycles && HEI_DRILLS.has(hole[0]!);
        if (hole && ask.cycles && !drills) keeps(`CYCL DEF ${hole[0]}`);
        if (hole && bent && !drills && (high || !HEI_DRILLS.has(hole[0]!) || !/^L\b|^CYCL CALL(?: M\d+)*$/.test(code))) stop(HEI_DRILLS.has(hole[0]!) ? NEED_CYCLES : FRAMED_CYCLE, l);
        if (bent && !hole && /^CYCL CALL|\bM99\b/.test(code)) stop(FRAMED_CYCLE, l);
        if (drills && def) {
          // CYCL DEF 220 · 221은 정의하면 바로 자리마다 부른다
          remarkIn();
          for (const t of drill(hole!, l, f, true)) mine.push(t);
          return true;
        }
        if (drills && /^CYCL CALL/.test(code)) {
          const ms = words.filter((w) => /^M\d+$/.test(w.t));
          if (ms.length) mine.push(`L ${ms.map((w) => w.t).join(' ')}`);
          for (const t of drill(hole!, l, f, !/^CYCL CALL(?: M\d+)*$/.test(code))) mine.push(t);
          return true;
        }
        if (drills) for (const w of words) if (w.t === 'M99' || w.t === 'M89') drop(w);
        // ── 자리 ──
        const kind = words[0]!;
        const at = s.ends.get(k);
        const machine = words.some((w) => w.t === 'M91' || w.t === 'M92');
        const points = words.filter((w) => /^I?(?:[XYZ]|P[RA])[-+.\d]/.test(w.t) || /^I?[XYZ]Q/.test(w.t));
        const polar = /^(?:LP|CP|CTP)$/.test(kind.t);
        /** 고친 자리의 낱말은 모두 첫 낱말 뒤에 적는다 */
        const put = (l2: string[], head = kind.t): void => {
          for (const w of points) drop(w);
          drop(kind, [head, ...l2].join(' '));
        };
        if (arc >= 0 && ask.arcs > 0) {
          if (to - from !== 1 || !/^(?:C|CR|CT|CTP|CP)$/.test(kind.t)) stop(ARC_MIXED, l);
          const body = split(arc, f, false);
          remarkIn();
          const rest = words.slice(1).filter((w) => !points.includes(w) && !/^DR[-+]$|^R[-+.\d]/.test(w.t));
          const [ahead, late] = [rest.filter((w) => !/^M(?:0|1|2|5|9|30)$/.test(w.t)), rest.filter((w) => /^M(?:0|1|2|5|9|30)$/.test(w.t))];
          for (const [i, p] of body.entries()) mine.push(['L', p, ...(i ? [] : ahead.map((w) => sub(w))), ...(i === body.length - 1 ? late.map((w) => w.t) : [])].join(' '));
          drift.fill(0);
          return true;
        }
        const show = (p: readonly number[]): number[] => (ask.frames ? bared(f, p, hei) : inside(f, p, hei));
        if (s.poles.has(k)) pole = show(s.poles.get(k)!);
        // 온 원에 가까운 CR은 반지름 대신 가운데(CC)를 적고, 뒤에서 앞의 극을 쓰면 되돌린다(634차)
        const c = kind.t === 'CR' && arc >= 0 && arc === from && !points.some((w) => /^I?Z/.test(w.t)) ? steady(d, arc, digits, show) : null;
        let back: string | null = null;
        if (c) {
          const end = show([0, 1, 2].map((a) => m.points[arc * 3 + 3 + a]!));
          const say = (p: readonly number[]): string[] => [0, 1].map((a) => `${letter(a)}${num(p[a]!)}`);
          remarkIn();
          mine.push(['CC', ...say(c)].join(' '));
          if (needsPole(k) && pole) back = ['CC', ...say(pole)].join(' ');
          for (const w of words) if (/^DR[-+]$/.test(w.t) && flip) drop(w, w.t === 'DR+' ? 'DR-' : 'DR+');
          else if (/^R[LR]$/.test(w.t) && flip) drop(w, w.t === 'RL' ? 'RR' : 'RL');
          else if (/^R(?!0$)[-+.\dQ]/.test(w.t)) drop(w);
          put(say(end), 'C');
          [drift[0], drift[1]] = [0, 0];
        } else if (at && !machine && (bent || (ask.frames && polar))) {
          const [a0, a1] = [0, 1];
          const both = polar || (skewed(f) && points.some((w) => !/^I?Z/.test(w.t)));
          const given = [0, 1, 2].filter((a) => points.some((w) => w.t.replace(/^I/, '')[0] === letter(a)) || (a < 2 && both));
          const say = (l2: readonly number[]): string[] => l2.map((a) => `${letter(a)}${num(at[a]!)}`);
          const turn = (w: { t: string }): string => (flip ? (w.t === 'DR+' ? 'DR-' : 'DR+') : w.t);
          if (kind.t === 'CC') put(say([a0, a1]));
          else if (/^(?:L|LP|C|CR|CT|CTP|CP)$/.test(kind.t)) {
            if (to - from > 1 && !hole) stop(ARC_MIXED, l);
            if (/^C/.test(kind.t) && arc < 0 && to > from) stop(SCALED_ARC, l);
            for (const w of words) {
              if (/^DR[-+]$/.test(w.t) && !(kind.t === 'CP' && points.some((x) => /^IPA/.test(x.t)))) drop(w, turn(w));
              if (/^R[LR]$/.test(w.t) && flip) drop(w, w.t === 'RL' ? 'RR' : 'RL');
              if (kind.t === 'CR' && /^R(?!0$)[-+.\d]/.test(w.t) && arc >= 0) {
                const g = m.arc[arc]!;
                const from2 = (a: number): number => m.points[arc * 3 + a]! - arcs.center[g * 3 + a]!;
                const far = Math.hypot(from2(0), from2(1));
                drop(w, `R${num(Math.abs(arcs.sweep[g]!) > Math.PI ? -far : far)}`);
              }
            }
            if (kind.t === 'CP' && points.some((x) => /^IPA/.test(x.t))) {
              const deg = (arcs.sweep[m.arc[arc]!]! * 180) / Math.PI;
              for (const w of words) if (/^DR[-+]$/.test(w.t)) drop(w, deg > 0 ? 'DR+' : 'DR-');
              put([`IPA${num(deg)}`, ...say(given.filter((a) => a === 2))]);
              // 662차: 끝점을 적지 않으므로 기계는 반올림한 극과 시작점에서 셈한다. 극이 e만큼 어긋나면 끝은 2e·sin(각 ÷ 2)만큼, 시작점이 어긋나면 그만큼 더 어긋난다
              const slip = (v: number): number => Number(trim(v, digits)) - v;
              const off = (p: readonly number[]): number => Math.hypot(slip(p[0]!), slip(p[1]!));
              const start = show([0, 1, 2].map((a) => m.points[arc * 3 + a]!));
              const far = pole ? Math.hypot(start[0]! - pole[0]!, start[1]! - pole[1]!) : 0;
              const more = off(start) + (pole ? 2 * off(pole) * Math.abs(Math.sin((deg * Math.PI) / 360)) : 0) + (Math.abs(slip(deg)) * Math.PI * far) / 180;
              for (const a of [0, 1]) drift[a] = drift[a]! + (more > 1e-9 ? more : 0);
            } else put(say(given), { LP: 'L', CP: 'C', CTP: 'CT' }[kind.t] ?? kind.t);
          } else if (/^(?:RND|CHF)$/.test(kind.t)) {
            if (size![0] !== 1) stop(FRAMED_WORD(kind.t), l);
          } else if (/^(?:APPR|DEP|LN|F(?:L|C|LT|CT|POL))$/.test(kind.t) || (points.length && kind.t !== 'PATTERN')) stop(FRAMED_WORD(kind.t), l);
        } else if (bent && /^(?:APPR|DEP|LN|FPOL|FLT?|FCT?)$/.test(kind.t)) stop(FRAMED_WORD(kind.t), l);
        for (let i = 0; i < lines.length; i++) {
          const t = clean(patch(textOf(l + i), tidy(edits[i]!)));
          if (!/^\s*\d*\s*$/.test(t)) mine.push(t);
        }
        if (back) mine.push(back);
        if (drills) for (const t of drill(hole!, l, f, false)) mine.push(t);
        return true;

        function remarkIn(): void {
          if (first) for (let i = 0; i < lines.length; i++) if (lines[i]!.note < textOf(l + i).length) mine.push(textOf(l + i).slice(lines[i]!.note));
        }
        /** 그 낱말의 새 글(식이 있던 자리는 값으로) */
        function sub(w: { t: string; row: number; at: number; end: number }): string {
          const row = textOf(l + w.row);
          return patch(row.slice(0, w.end), tidy(edits[w.row]!.filter((e) => e.at >= w.at && e.end <= w.end))).slice(w.at);
        }
      }

      /** 원호를 나눈 점들의 글(프로그램의 좌표, 틀을 좌표로 바꾸면 거친 좌표) */
      function split(i: number, fr: NcStepFrame, relative: boolean): string[] {
        if (fr.xf && !(sizeOf(fr.xf)?.[0]! > 0)) stop(SCALED_ARC, l);
        if (m.flags[i]! & (FLAG_COMP_LEFT | FLAG_COMP_RIGHT)) {
          const run = (d.compRuns ?? []).find((x) => x.first <= i && i < x.end);
          if (!run) stop(COMP_SIZE, l);
          let bad = checked.get(run!);
          if (!bad) checked.set(run!, (bad = tightOf(d, run!, ask.arcs, 2 * 10 ** -digits)));
          if (bad.has(i)) stop(bad.get(i)!, l);
        }
        const list = chords(d, i, ask.arcs);
        const show = (p: readonly number[]): number[] => (ask.frames ? bared(fr, p, hei) : inside(fr, p, hei));
        let was = show([0, 1, 2].map((a) => m.points[i * 3 + a]!));
        const body: string[] = [];
        for (const [q, p] of list.entries()) {
          const now = show(p);
          const say = (a: number): string => (relative ? `${letter(a)}=AC(${plain(now[a]!)})` : `${letter(a)}${num(now[a]!)}`);
          const axes = [0, 1, 2].filter((a) => plain(now[a]!) !== plain(was[a]!));
          if (axes.length || q === list.length - 1) body.push((axes.length ? axes : [0, 1]).map(say).join(' '));
          was = now;
        }
        counts.arcs++;
        counts.segments += list.length;
        return body;
      }
      /** 구멍 하나(무늬면 여럿)의 움직임을 줄로. moves = 자리로 옮겨 가는 것까지 적는다 */
      function drill(list: number[], line: number, fr: NcStepFrame, moves: boolean): string[] {
        const size = sizeOf(fr.xf);
        const n = list[0]!;
        if ((n === 83 || n === 73 || n === 200 || n === 203 || n === 205 || n === 1) && fr.xf && ask.frames && size && size[1] !== 1) stop(PECK_SCALED, line);
        if (n === 83 || n === 73 || n === 1) pecked = true;
        const body: string[] = [];
        /** 틀을 좌표로 바꾸면 틀을 거친 자리에 적는다 */
        const show = (p: [number, number, number]): number[] => (ask.frames ? through(fr, p, hei) : p);
        const at = [NaN, NaN, NaN];
        let now = -1;
        let [feed, modalF, said] = [NaN, NaN, NaN];
        for (let i = 1; i < list.length; i += 4) {
          const kind = list[i]!;
          if (kind === HOLE_HIGH) stop(HIGH, line);
          if (kind === HOLE_F) {
            [feed, modalF] = [list[i + 1]!, list[i + 2]!];
            continue;
          }
          if (kind === HOLE_DWELL) {
            const sec = trim(list[i + 1]!, 4);
            if (hei) body.push('CYCL DEF 9.0 DWELL TIME', `CYCL DEF 9.1 DWELL ${sec}`);
            else body.push(`G4 F${sec}`);
            continue;
          }
          const p = show([list[i + 1]!, list[i + 2]!, list[i + 3]!]);
          if (kind === HOLE_FROM) {
            for (let a = 0; a < 3; a++) at[a] = p[a]!;
            continue;
          }
          // Sinumerik의 처음 점은 구멍의 자리다(높이는 지금 높이). 줄에 적은 자리면 이미 가 있다
          const axes = [0, 1, 2].filter((a) => (Number.isNaN(at[a]!) ? hei || (moves && a < 2) : Math.abs(p[a]! - at[a]!) > 1e-9));
          const cuts = kind === HOLE_FEED;
          for (let a = 0; a < 3; a++) at[a] = p[a]!;
          if (!axes.length) continue;
          const words = axes.map((a) => `${letter(a)}${num(p[a]!)}`).join(' ');
          const f2 = cuts && !Number.isNaN(feed) && feed !== said ? `F${trim(feed, 4)}` : '';
          if (cuts && f2) said = feed;
          if (hei) body.push(`L ${words} R0 ${cuts ? f2 : 'FMAX'}`.trimEnd());
          else body.push(`${now !== +cuts ? `G${+cuts} ` : ''}${words}${f2 ? ` ${f2}` : ''}`);
          now = +cuts;
        }
        if (!Number.isNaN(said) && said !== modalF && modalF > 0) body.push(hei ? `L F${trim(modalF, 4)}` : `F${trim(modalF, 4)}`);
        if (body.length) counts.holes++;
        if (now >= 0) [mode, turned] = [now, true];
        return body;
      }
    }

    // ── 끝 ──
    const all: Out[] = [];
    if (flat) {
      for (const x of out) all.push(x);
      const last = s.line[s.count - 1]!;
      if (hei) {
        // 주 프로그램이 M30으로 끝났으면 END PGM은 돌지 않았다
        const ends = (i: number): boolean => /^\s*\d*\s*END\s+PGM\b/i.test(textOf(i));
        let i = last;
        while (!ends(last) && i < source.lineCount && !ends(i)) i++;
        if (i > last && i < source.lineCount) all.push({ from: i, text: textOf(i), slack: 0 });
      }
      // 634차: 그대로 둔 사이클이 부르는 윤곽은 돈 차례에 없으므로 끝난 뒤에 붙인다. 표지로 적은 것은 주 프로그램의 줄이라 부프로그램들보다 앞에
      const drawn = (n: string): boolean => lathe && ask.cycles && !left.has(n);
      const list = new Map([...s.contours.values()].filter((x) => !drawn(x[3])).map((x) => [`${x[0]} ${x[1]}`, x]));
      for (const [a, b, name] of [...list.values()].sort((p, q) => +!!p[2] - +!!q[2] || p[0] - q[0])) {
        // N 번호로 가리킨 줄은 이미 적은 것이 그대로 남아 있다
        if (!name && seen[a] && !sie(a).tokens.some((x) => x.as === 'label')) continue;
        for (let i = a; i <= b; i++) if (sie(i).tokens.some((x) => x.as === 'set' && x.v === null && !/^\s*(?:A|I|D[AI]|R[AI])C\s*\(\s*[-+]?(?:\d+\.?\d*|\.\d+)\s*\)$/i.test(textOf(i).slice(x.from, x.end)))) stop(CONTOUR_VALUES, i);
        if (name) all.push({ from: a, text: `%_N_${name}_SPF`, slack: 0 });
        for (let i = a; i <= b; i++) if (textOf(i).trim()) all.push({ from: i, text: null, slack: 0 });
      }
    } else
      for (let i = 0; i < source.lineCount; i++) {
        if (i % STEP === STEP - 1) yield;
        const got = fixed.get(i);
        if (!got) {
          all.push({ from: i, text: null, slack: 0 });
          continue;
        }
        for (const text of got) all.push({ from: i, text, slack: 0 });
        // 이어 쓴 줄은 첫 줄에서 함께 적었다
        if (hei) i = heiEnd(textOf, i, source.lineCount) - 1;
      }
    const notes: Why[] = [];
    if (hei && /^\s*\d+(?:\s|$)/.test(textOf(0)) && renumbered(all, textOf)) notes.push({ text: N_NUMBERS, line: -1 });
    for (const x of all) if (x.text !== null && x.from >= 0 && x.text === textOf(x.from)) x.text = null;
    if (rounded) notes.push({ text: N_ROUND(digits), line: -1 });
    if (drifts) notes.push({ text: N_DRIFT, line: -1 });
    for (const t of turnNotes) notes.push({ text: t, line: -1 });
    if (cutters.size) notes.push({ text: N_GROOVE([...cutters.values()].join(' · ')), line: -1 });
    if (left.size) notes.push({ text: N_LEFT([...left].join(' · ')), line: -1 });
    if (kept.size) notes.push({ text: (lathe ? N_DRILL : N_KEPT)([...kept].join(' · ')), line: -1 });
    if (pecked) notes.push({ text: N_PECK, line: -1 });
    if (dropped) notes.push({ text: N_LABEL, line: -1 });
    const back = new Set(all.flatMap((x, i) => (x.back ? [i] : [])));
    return { ok: true, made: yield* pack(bytes, all, { digits, loose: rounded ? 0.51 : 0, notes, counts, ...(cutters.size ? { shifted: { points: moved!, back } } : {}) }) };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [e.why] };
    throw e;
  }
}

/** 겹친 고침은 바깥 것만 남기고 차례대로 */
function tidy(list: Cut[]): Cut[] {
  const l = [...list].sort((a, b) => a.at - b.at || b.end - a.end);
  const out: Cut[] = [];
  for (const e of l) {
    const last = out[out.length - 1];
    if (last && e.at < last.end) continue;
    if (last && e.at === last.at && e.end === last.end) continue;
    out.push(e);
  }
  return out;
}
const clean = (t: string): string => t.replace(/[ \t]+$/, '');
/** 줄 번호 말고 남은 것이 없다 */
const hollow = (t: string): boolean => /^\s*(?:\/\d?\s*)?(?:N\d+\s*)?$/i.test(t);
/** 한 축만 가도 다른 축이 함께 가는 틀인가 */
const skewed = (f: NcStepFrame): boolean => !!f.xf && (Math.abs(f.xf[1]!) > 1e-9 || Math.abs(f.xf[3]!) > 1e-9);
/**
 * 화면의 점과 프로그램의 좌표 사이. 두 해석기가 원점을 다른 자리에 둔다: Sinumerik은 화면 = 틀(좌표) + 원점(좌표계), Heidenhain은 화면 = 틀(좌표 + 원점 이동).
 * through = 프로그램의 좌표 → 틀을 거친 좌표(틀을 뺀 새 글에 적을 것), bared = 화면의 점 → 그 좌표, inside = 화면의 점 → 프로그램의 좌표
 */
function through(f: NcStepFrame, p: readonly number[], hei: boolean): number[] {
  const q = p.map((v, a) => v * f.scale + (hei ? f.off[a]! : 0));
  if (f.xf) applyAffine(affine(f.xf.slice(0, 9), f.xf.slice(9)), q, q);
  return q.map((v) => v / f.scale);
}
const bared = (f: NcStepFrame, p: readonly number[], hei: boolean): number[] => p.map((v, a) => (v - (hei ? 0 : f.off[a]!)) / f.scale);
export function inside(f: NcStepFrame, p: readonly number[], hei: boolean): number[] {
  const q = p.map((v, a) => v - (hei ? 0 : f.off[a]!));
  const back = f.xf && invertAffine(affine(f.xf.slice(0, 9), f.xf.slice(9)));
  if (back) applyAffine(back, q, q);
  return q.map((v, a) => (v - (hei ? f.off[a]! : 0)) / f.scale);
}
/** 블록 번호를 처음 줄의 것부터 차례대로 다시 매긴다. 바뀐 것이 있으면 참 */
export function renumbered(all: Out[], textOf: (l: number) => string): boolean {
  let n = -1;
  let more = false;
  let changed = false;
  for (const x of all) {
    const t = x.text ?? textOf(x.from);
    const follow = more;
    more = /~\s*$/.test(t);
    if (follow || !t.trim()) continue;
    const m = /^(\s*(?:\/\s*)?)(\d+)(?=\s|$)/.exec(t);
    if (n < 0) n = m ? Number(m[2]) : 0;
    const to = m ? `${m[1]}${n}${t.slice(m[0].length)}` : `${n} ${t.trimStart()}`;
    n++;
    if (to !== t) [x.text, changed] = [to, true];
  }
  return changed;
}
