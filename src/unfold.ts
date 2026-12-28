/**
 * 627차: 프로그램을 펼친 새 파일을 짓는다(순수 셈 — 화면은 src/app/unfold-ui.ts). 매크로나 부프로그램을 못 돌리는 기계에 보낼 때 쓴다.
 *
 * **돈 차례를 따라 적는다**(makeFlat): 갈래와 되풀이, 부르기는 해석기가 이미 풀어 돌렸다. 그 차례(steps.ts)대로 줄을 하나씩 옮기며, 식이 있던 낱말만 그때의 값으로 적는다. 그 밖의 줄은 처음 글자 그대로다.
 *
 * | 고르는 것 | 어떻게 적나 | 그대로 두는 것 |
 * |---|---|---|
 * | 부프로그램 | 부른 자리에 부른 만큼 | — |
 * | 변수 · 셈 · 갈래 | 그때의 값으로. 부르기도 함께 펼친다 | — |
 * | 고정 사이클 | 구멍마다 G0 · G1 · G4(간 점은 해석기가 그린 것) | 주축과 맞물린 것(KEPT): 탭 · 정밀 보링 · 바닥에서 주축을 멈추는 보링 |
 * | 원호 | 허용 폭 안에서 선분으로 | — |
 * | G52 · G68 · G51 · G51.1 (makeFrames) | 그 틀을 거친 좌표로. 좌표를 고쳐 적는 일은 place.ts Writer가 한다 | — |
 * | 극좌표 G16 (makeFlat, 628차) | 해석기가 셈한 직교 좌표로. 반지름과 각을 읽는 규칙이 방언마다 달라(571차) 다시 셈하지 않는다 | — |
 *
 * **부르기를 펼치지 않을 때**: 부프로그램의 줄은 파일에 한 번만 있으므로, 부를 때마다 같은 글이 나와야 한다. 아니면 까닭을 말한다.
 *
 * **짐작하지 않는다**: 넣은 적이 없는 변수와 기계의 상태를 읽는 변수에 기대면 그 줄을 말하고 짓지 않는다.
 *
 * **지은 뒤에 다시 읽어 견준다**(sameUnfolded): 이동마다의 자리 · 이송 · 주축 · 공구 · 좌표계 · 보정 · 걸린 시간(머무름까지)과, 돈 차례의 G · M 코드가 모두 처음과 같을 때만 낸다.
 *
 * 반올림: 변수의 값은 기계가 받는 가장 작은 자리(mm 셋째 · inch 넷째)로 적는다. G91이면 그 차이가 쌓이므로 쌓인 만큼을 줄마다 적어 두고(slack), 견줄 때 그만큼만 봐준다.
 *
 * 일의 양: 돈 블록의 수 + 새 줄의 수. 화면이 멈추지 않게 STEP줄마다 쉰다(yield).
 */
import { editBase, editedBytes, type Piece } from './edit';
import { affine, applyAffine, invertAffine } from './affine';
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, FLAG_COOLANT, FLAG_CYCLE, MODAL_CSS, MODAL_PLANE, MODAL_POLAR, MOVE_RAPID, PLANE_AXES, type NcCompRun, type NcDialect, type NcLatheSystem } from './model';
import { commentsIn, EST, N_33, NO_END, PECK_SCALED, SKIP, SPACED, STEP, Stop, Walker, Writer, digitsOf, gsOf, has, middle, moving, parks, readRow, sidesOf, stop, writeNum, type PlaceDoc, type Row, type Turned, type Word } from './place';
import type { Why } from './restart';
import { CODE_M, HOLE_DWELL, HOLE_FEED, HOLE_HIGH, STEP_CALL, STEP_CTRL, STEP_CYCLE, STEP_FAST, STEP_INC, STEP_LOOP, STEP_SET, type NcStepFrame, type NcSteps } from './steps';
import { sourceLine } from './text';
import { N_DRILL, N_THREAD, N_TURN, NEED_TURN, TURN_OTHER, TURN_VALUES, turnBody, turnCode, turnWhy, turnable } from './unfold-lathe';
import { heiLine, sieLine } from './words';

export interface UnfoldAsk {
  subs: boolean;
  /** 변수 · 셈 · 갈래. 켜면 부르기도 펼친다 */
  macros: boolean;
  cycles: boolean;
  /** 원호와 선분 사이의 가장 먼 거리(화면의 단위). 0이면 원호를 그대로 둔다 */
  arcs: number;
  frames: boolean;
  /** 632차: CYCLE93을 부르는 공구 → 날의 폭(화면의 단위)과 귀의 방향(comp.ts LATHE_TIP). 없는 공구의 CYCLE93은 그대로 둔다 */
  widths?: ReadonlyMap<number, { size: number; tip: number; name: string }>;
}
export interface UnfoldDoc extends PlaceDoc {
  steps?: NcSteps;
  timeline: Float64Array;
  /** 629차: Fanuc 계열 선반의 G 코드 체계 */
  latheSystem?: NcLatheSystem;
  /** 선반: 주축과 맞물린 이동 [처음, 끝, 처음, 끝, …) */
  threads?: readonly number[];
  /** 632차: Sinumerik 선반 — 날의 두 귀를 바꿔 쓰는 홈(model.ts grooves) */
  grooves?: readonly number[];
}
export interface Unfolded {
  bytes: Uint8Array<ArrayBuffer>;
  /** 새 줄 → 처음 줄(더한 주석은 -1) */
  source: Int32Array;
  /** 새 줄마다 봐주는 거리(G91에 쌓인 반올림). 없으면 모두 0 */
  slack: Float32Array | null;
  digits: number;
  /** 반올림으로 어긋날 수 있는 거리(digits자리의 한 칸이 1). 반올림한 값이 없으면 0 */
  loose: number;
  notes: Why[];
  /** 632차: 날의 폭만큼 옮겨 적은 CYCLE93이 있으면, 처음 이동의 점을 그렇게 옮긴 것과 제자리로 돌아오려고 더한 새 줄 */
  shifted?: { points: Float64Array; back: ReadonlySet<number> };
  /** 펼친 것의 수 */
  counts: { calls: number; values: number; holes: number; arcs: number; segments: number; frames: number };
}
export type UnfoldResult = { ok: true; made: Unfolded } | { ok: false; whys: Why[] };

// ───────────────────────── 까닭 ─────────────────────────

const LATHE = '선반 프로그램은 아직 펼치지 않습니다.';
export const NOTHING = '펼칠 것이 이 프로그램에 없습니다.';
export const NEED_VALUES = '이 줄은 변수를 씁니다. 「변수와 셈과 갈래」도 함께 고르십시오.';
export const NEED_SUBS = '부를 때마다 다르게 적어야 하는 줄입니다. 「부프로그램 부르기」도 함께 고르십시오.';
export const UNREAD = (t: string): string => `뜻을 읽지 못한 「${t}」이(가) 있습니다.`;
export const HIGH = '고정 사이클의 처음 높이가 기계 끝이라 좌표로 적을 수 없습니다. 사이클 앞에서 Z를 적은 높이로 내려오게 하십시오.';
const PER_TIME = '이송을 이동마다의 시간(G93)으로 적는 동안에는 사이클과 원호를 나눠 적을 수 없습니다.';
const ARC_COMP = '보정을 켜거나 끄는 이동이거나 기울인 평면이라, 이 원호를 선분으로 바꿀 수 없습니다.';
export const COMP_SIZE = '반경 보정을 켠 채로 도는 원호인데 공구의 반지름을 모릅니다. 나눈 선분 사이의 귀에 공구가 드는지 알 수 없습니다. 깎기 탭의 공구 표에 지름을 넣으십시오.';
const COMP_TIGHT = '반경 보정을 켠 채로 공구가 원호의 안쪽을 돕니다. 선분으로 나누면 귀와 귀 사이가 짧아 공구가 들어가지 못하고, 기계가 알람을 냅니다.';
const POLAR = '극좌표(G16)를 켠 동안입니다. 「좌표로」도 함께 고르십시오.';
export const ARC_MIXED = '한 줄에서 원호 말고 다른 이동도 나옵니다(모서리 다듬기 · 접근). 선분으로 바꾸지 않습니다.';
export const SCALED = '기울인 평면이나, 축마다 다른 배율과 좌표 회전을 함께 켠 동안의 좌표는 고쳐 적지 않습니다.';
export const SCALED_ARC = '축마다 다른 배율이나 기울인 평면을 켠 채로 도는 원호는 선분으로 바꾸지 않습니다.';
const NEGATIVE = '음수 배율로 뒤집습니다. 원호와 보정의 쪽을 기계가 바꾸는지 확인하지 못해 좌표로 바꾸지 않습니다.';
/** 한 축만 거울이면 좌표 회전의 방향도 뒤집힌다는 글이 있다(place.ts FLIP_TURN). 앱은 적힌 대로 돌려 그리므로, 그 좌표를 적으면 기계의 길과 다를 수 있다 */
const FLIPPED = '한 축 거울과 좌표 회전을 함께 켠 동안입니다. 도는 방향이 반대가 되는 컨트롤러가 있어 좌표로 바꾸지 않습니다.';
const DWELL_VAR = '머무는 시간(P)을 변수로 적어, 초인지 밀리초인지 정할 수 없습니다.';
const SHARED_92 = 'G92로 원점을 잡습니다. 이 컨트롤러의 G52와 같은 값을 써서 좌표를 나눠 적을 수 없습니다.';
export const DIFFERS = '지은 파일을 다시 읽으니 이 줄의 움직임이 처음 파일과 다릅니다.';
const WARNED = '지은 파일을 읽으니 처음 파일에 없던 경고가 나옵니다.';

export const N_ROUND = (n: number): string => `셈한 값(변수와 식 · 나눈 점)은 소수 ${n}자리에서 반올림해 적었습니다.`;
export const N_DRIFT = 'G91로 되풀이하는 값에 반올림이 쌓입니다. 가장 크게 벗어난 거리가 괜찮은지 확인하십시오.';
export const N_KEPT = (l: string): string => `주축과 맞물려 움직이는 사이클 ${l}은(는) 그대로 두었습니다.`;
const N_PECK = '쪼아 뚫을 때 다시 들어가는 틈과 칩을 끊으며 물러나는 거리는 기계의 매개변수입니다. 앱이 정한 값으로 적었습니다.';
const N_STORED = '기계에 남는 변수(#500부터)에 값을 넣는 줄을 뺐습니다. 다른 프로그램이 그 값을 쓰면 직접 넣으십시오.';
const N_LABEL = '되풀이해 적은 줄에서는 줄 번호(N)를 뺐습니다.';

/** 선반의 이동하는 줄(U · W는 증분). 기계 좌표 · 원점 잡기 · 머무름은 아니다 */
const turns = (r: Row): boolean => !r.set && !gsOf(r).some((g) => g === 4 || g === 10 || g === 28 || g === 30 || g === 50 || g === 53 || g === 65) && ['X', 'Z', 'U', 'W'].some((c) => has(r, c));
const isThread = (g: number): boolean => g === 32 || g === 33 || g === 34;

/** 주축과 맞물린 사이클: G1으로 적으면 나사가 뭉개지거나 벽을 긁는다. 나머지(EXPAND)만 펼친다 */
const EXPAND = new Set([73, 81, 82, 83, 85, 89]);
const CYCLES = new Set([73, 74, 76, 77, 81, 82, 83, 84, 84.2, 84.3, 85, 86, 87, 88, 89, 70, 71, 72]);
/** 블록의 이동이 끝난 뒤에 듣는 M 코드 */
const AFTER = new Set([0, 1, 2, 5, 9, 30, 60]);
const HAAS_LOCAL = 97;

const ms = (r: Row): number[] => r.words.flatMap((w) => (w.c === 'M' && w.v !== null ? [w.v] : []));
const macroCall = (r: Row): boolean => gsOf(r).some((g) => g === 65 || g === 66 || g === 66.1 || g === 67);
const calls = (r: Row): boolean => macroCall(r) || ms(r).some((m) => m === 98 || m === HAAS_LOCAL || m === 198);
/** 주석만 있거나 빈 줄 */
const silent = (r: Row): boolean => !r.words.length && !r.flow && !r.set && r.odd === null;
/** 줄 번호 말고 남은 것이 없다 */
const empty = (t: string): boolean => /^\s*(?:\/\d?\s*)?(?:N\s*\d+\s*)?$/i.test(t);

export interface Cut {
  at: number;
  end: number;
  text: string;
}
/** 낱말을 빼거나 바꾼 줄. 뺀 낱말 앞뒤의 빈칸은 하나만 남긴다 */
export function patch(src: string, list: Cut[]): string {
  let out = src;
  for (const e of [...list].reverse()) {
    let { at, end } = e;
    if (!e.text) {
      while (out[end] === ' ' && (at === 0 || out[at - 1] === ' ')) end++;
      if (end >= out.length) while (at > 0 && out[at - 1] === ' ') at--;
    }
    out = out.slice(0, at) + e.text + out.slice(end);
  }
  return out;
}

/** 그 블록에서 켜진 틀 */
export function* framesOf(s: NcSteps): Generator<NcStepFrame, never> {
  let k = 0;
  const { frames } = s;
  for (let step = 0; ; step++) {
    while (k + 1 < frames.length && frames[k + 1]!.step <= step) k++;
    yield frames[k] ?? { step: 0, xf: null, off: [0, 0, 0], g52: [0, 0, 0], scale: 1 };
  }
}
/** 화면의 점 → 프로그램의 좌표 */
export function toProgram(f: NcStepFrame, p: readonly number[]): [number, number, number] {
  const q = [p[0]! - f.off[0], p[1]! - f.off[1], p[2]! - f.off[2]] as [number, number, number];
  const back = f.xf && invertAffine(affine(f.xf.slice(0, 9), f.xf.slice(9)));
  if (back) applyAffine(back, q, q);
  return [q[0] / f.scale, q[1] / f.scale, q[2] / f.scale];
}
/** 틀의 [X와 Y의 배율, Z의 배율]. 배율이 축마다 다르고 돌리지 않았으면 앞의 것이 NaN, 기울였거나 비스듬히 늘였으면 null */
export function sizeOf(m: readonly number[] | null): [number, number] | null {
  if (!m) return [1, 1];
  if ([m[2], m[5], m[6], m[7]].some((v) => Math.abs(v!) > 1e-9) || !(m[8]! > 0)) return null;
  const [p, q] = [Math.hypot(m[0]!, m[3]!), Math.hypot(m[1]!, m[4]!)];
  const near = (v: number): number => (Math.abs(v - 1) < 1e-9 ? 1 : v);
  if (Math.abs(p - q) < 1e-9 * p && Math.abs(m[0]! * m[1]! + m[3]! * m[4]!) < 1e-9 * p * q) return [near(p), near(m[8]!)];
  return Math.abs(m[1]!) < 1e-9 && Math.abs(m[3]!) < 1e-9 ? [NaN, near(m[8]!)] : null;
}

// ───────────────────────── 돈 차례대로 적기 ─────────────────────────

export interface Out {
  from: number;
  /** null = 처음 글자 그대로 */
  text: string | null;
  slack: number;
  /** 632차: 옮겨 적은 홈에서 사이클이 끝난 자리로 돌아오는 줄 */
  back?: boolean;
}

export function* makeFlat(d: UnfoldDoc, bytes: Uint8Array, ask: UnfoldAsk): Generator<void, UnfoldResult> {
  try {
    const { steps, dialect } = d;
    const lathe = !!d.lathe;
    if (lathe && !turnable(dialect)) stop(TURN_OTHER, -1);
    if (!steps || worded(dialect)) throw new Error('makeFlat');
    const s = steps;
    if (s.fault) throw new Stop(s.fault);
    // 629차: G70이 부르는 윤곽은 다른 자리에 있어, 선반 사이클을 풀면 돈 차례대로 적어야 한다
    const flat = ask.subs || ask.macros || (lathe && ask.cycles);
    const { source, moves: m } = d;
    const rows = new Map<number, Row>();
    const texts = new Map<number, string>();
    const textOf = (l: number): string => {
      let t = texts.get(l);
      if (t === undefined) texts.set(l, (t = sourceLine(source, l)));
      return t;
    };
    const rowOf = (l: number): Row => {
      let r = rows.get(l);
      if (!r) rows.set(l, (r = readRow(textOf(l))));
      return r;
    };
    const inch = d.units === 'inch';
    // 자리마다의 소수: 기계가 받는 가장 작은 자리. LinuxCNC와 Mach3은 배정밀도로 받는다
    const free = dialect === 'linuxcnc' || dialect === 'mach3' || dialect === 'grbl';
    /** 644차: 초로 적은 휴지. 소수점이 없으면 Mach4는 1/1000초로 읽으므로, Mach3과 Mach4가 모두 초로 읽게 소수점을 적는다 */
    const seconds = (t: string): string => (dialect === 'mach3' && !t.includes('.') ? `${t}.` : t);
    let digits = free ? 6 : inch ? 4 : 3;
    let letters = 0;
    for (let i = 0; i < source.lineCount; i++) {
      if (i % STEP === STEP - 1) yield;
      const r = rowOf(i);
      for (const x of r.words) if (x.v !== null && (lathe ? 'XZUWIKR' : 'XYZIJKR').includes(x.c)) digits = Math.max(digits, Math.min(6, textOf(i).slice(x.from, x.end).split('.')[1]?.length ?? 0));
      if (r.words.length > 1) letters += SPACED.test(textOf(i)) ? 1 : -1;
    }
    const gap = letters >= 0 ? ' ' : '';
    const counts: Unfolded['counts'] = { calls: 0, values: 0, holes: 0, arcs: 0, segments: 0, frames: 0 };
    const kept = new Set<string>();
    let [rounded, drifts, pecked, stored, dropped] = [false, false, false, false, false];
    const drift = [0, 0, 0];
    const num = (v: number): string => {
      const t = writeNum(v, '0.', digits, false);
      if (Math.abs(Number(t) - v) > 1e-9) rounded = true;
      return t;
    };

    /** 그 블록의 이동이 G91인가(같은 줄에 적은 것까지) */
    const relative = (k: number, r: Row): boolean => (s.flags[k]! & STEP_INC ? !gsOf(r).includes(90) : gsOf(r).includes(91));
    /** 그 블록에서 글자 c의 값(식이면 셈한 것). 없으면 null */
    const valueOf = (k: number, r: Row, c: string): number | null => {
      let at = 0;
      for (const [i, w] of r.words.entries()) {
        if (!i && w.c === 'N') continue;
        if (w.c === c && !w.comma) return w.v ?? s.words.get(k)?.[at * 2 + 1] ?? null;
        at++;
      }
      return null;
    };
    /** 식의 값을 그 글자에 맞게 적는다 */
    const value = (w: Word, v: number, line: number, k: number, r: Row): string => {
      const cyc = !!(s.flags[k]! & STEP_CYCLE) || gsOf(r).some((g) => CYCLES.has(g));
      const whole = 'GMTHDONSL'.includes(w.c) || w.c === 'P' || (w.c === 'K' && cyc && dialect !== 'haas');
      if (w.c === 'P' && dialect === 'haas' && (cyc || gsOf(r).includes(4))) stop(DWELL_VAR, line);
      if (whole) {
        if (w.c === 'S' && !free) return String(Math.round(v));
        const t = String(Number(v.toFixed(w.c === 'G' ? 1 : free ? 6 : 0)));
        if (Math.abs(Number(t) - v) > 1e-6) stop(UNREAD(`${w.c}${Number(v.toFixed(6))}`), line);
        return w.c === 'P' && (cyc || gsOf(r).includes(4)) ? seconds(t) : t;
      }
      if (w.c === 'F') return writeNum(v, '0.', Math.max(4, digits), false);
      const t = num(v);
      const a = lathe ? 'XYZU·W'.indexOf(w.c) % 3 : 'XYZ'.indexOf(w.c);
      if (a >= 0 && !w.comma && ((lathe && (w.c === 'U' || w.c === 'W')) || relative(k, r))) {
        // 고정 사이클의 되풀이(K · L)는 그만큼 여러 번 간다
        const e = Math.abs(Number(t) - v) * (cyc ? Math.max(1, valueOf(k, r, 'K') ?? valueOf(k, r, 'L') ?? 1) : 1);
        if (e > 1e-9) {
          drift[a] = drift[a]! + e;
          drifts = true;
        }
      }
      return t;
    };
    /** 극좌표로 적은 줄의 새 낱말: 간 자리(되풀이의 j번째)와, R로 적은 원호의 가운데. G91이면 앞 자리에서 잰다(두 자리를 저마다 반올림해 쌓이지 않는다) */
    const polarWords = (k: number, r: Row, j: number, center: readonly number[] | null = null): { at: string; center: string } => {
      const p = s.polar.get(k)!;
      const axes = [p[0]!, p[1]!];
      const inc = relative(k, r);
      const to = (a: number): number => p[2 + (j + 1) * 3 + a]!;
      const from = (a: number): number => p[2 + j * 3 + a]!;
      const step = (v: number, was: number): string => writeNum(Number(num(v)) - Number(num(was)), '0.', digits, false);
      for (const a of axes) drift[a] = inc ? Math.max(drift[a]!, 10 ** -digits) : 0;
      return { at: axes.map((a) => `${'XYZ'[a]}${inc ? step(to(a), from(a)) : num(to(a))}`).join(gap), center: center ? axes.map((a) => `${'IJK'[a]}${step(center[a]!, from(a))}`).join(gap) : '' };
    };
    /** 그 블록의 줄: 식을 값으로 바꾸고, drop이 고른 낱말을 뺀다. 고친 데가 없으면 null */
    const edited = (k: number, r: Row, drop?: (w: Word) => boolean, bare = false, center: readonly number[] | null = null, ij = ''): string | null => {
      const l = s.line[k]!;
      const polar = ask.frames ? s.polar.get(k) : undefined;
      const words = polar ? polarWords(k, r, 0, center) : null;
      let put = false;
      const cuts: Cut[] = [];
      const vals = s.words.get(k);
      let at = 0;
      for (const [i, w] of r.words.entries()) {
        const head = i === 0 && w.c === 'N';
        let v: number | null = w.v;
        if (vals && !head) {
          const c = w.c.charCodeAt(0) - 65 + (w.comma ? 26 : 0);
          if (vals[at] !== c) stop(UNREAD(textOf(l).slice(w.at, w.end)), l);
          v = vals[at + 1]!;
          at += 2;
        }
        if (drop?.(w) || (head && bare)) {
          // 모서리의 쉼표까지
          cuts.push({ at: w.comma ? textOf(l).lastIndexOf(',', w.at) : w.at, end: w.end, text: '' });
          continue;
        }
        if (ask.frames && w.c === 'G' && (v === 16 || (v === 15 && !has(r, 'H')))) {
          if (v === 16) counts.frames++;
          cuts.push({ at: w.at, end: w.end, text: '' });
          continue;
        }
        // 반지름과 각은 두 축을 함께 정한다: 먼저 나온 낱말 자리에 둘을 적는다
        if (polar && !w.comma && (w.c === 'XYZ'[polar[0]!] || w.c === 'XYZ'[polar[1]!])) {
          cuts.push({ at: w.at, end: w.end, text: put ? '' : words!.at });
          put = true;
          continue;
        }
        if ((center || ij) && w.c === 'R' && !w.comma) {
          cuts.push({ at: w.at, end: w.end, text: words?.center || ij });
          continue;
        }
        if (w.v !== null) continue;
        if (!vals) stop(NEED_VALUES, l);
        counts.values++;
        cuts.push(Number.isNaN(v) ? { at: w.at, end: w.end, text: '' } : { at: w.from, end: w.end, text: value(w, v!, l, k, r) });
      }
      return cuts.length ? patch(textOf(l), cuts) : null;
    };

    // ── 줄 하나씩 ──
    const out: Out[] = [];
    /** 부르기를 펼치지 않을 때: 줄마다의 글(여러 번 지나면 같아야 한다) */
    const fixed = new Map<number, (string | null)[]>();
    const seen = new Uint8Array(source.lineCount);
    const labels = new Set<number>();
    const frame = framesOf(s);
    /** 새 글에서 켜진 이동 방식. 처음 글과 어긋나면 G를 적은 줄에 끼운다 */
    let mode = 0;
    let g93: boolean | null = null;
    /** 가운데를 좌표로 적는 G90.1을 켠 프로그램인가 */
    let byPlace: boolean | null = null;
    const checked = new Map<NcCompRun, Map<number, string>>();
    /** 풀어 적은 것이 있어 어긋날 수 있다 */
    let turned = false;
    // ── 629차: 선반 ──
    const drills = new Set<string>();
    const setup = new Set<number>();
    const said = new Map<number, string[]>();
    if (lathe) for (const w of d.warnItems) said.set(w.line, [...(said.get(w.line) ?? []), w.text]);
    const cautions: Why[] = [];
    let [comp, threaded, turning] = [false, false, false];
    /** 처음 글에서 켜진 이동이 나사인가(해석기는 G1과 같은 방식으로 적는다) */
    let thread = false;
    for (let k = 0; k < s.count; k++) {
      if (k % STEP === STEP - 1) yield;
      const l = s.line[k]!;
      const f = frame.next().value;
      const flags = s.flags[k]!;
      const r = rowOf(l);
      const src = textOf(l);
      const first = !seen[l];
      seen[l] = 1;
      const mine: (string | null)[] = [];
      const done = (): void => {
        // 629차: 건너뛰는 줄은 표시(/)가 붙은 한 줄로 남을 때만 같다. 여러 줄이 되면 스위치를 켠 기계에서 표시 없는 줄이 돈다
        if (r.skip && !silent(r) && !(mine.length === 1 && (mine[0] === null || /^\s*\//.test(mine[0]!)))) stop(SKIP, l);
        if (flat) for (const text of mine) out.push({ from: l, text, slack: Math.max(drift[0]!, drift[1]!, drift[2]!) });
        else {
          const had = fixed.get(l);
          if (had && (had.length !== mine.length || had.some((t, i) => t !== mine[i]))) stop(NEED_SUBS, l);
          fixed.set(l, mine);
        }
      };
      /** 뺀 줄의 주석은 처음 한 번만 남긴다 */
      const remark = (): void => {
        const c = first ? commentsIn(src) : '';
        if (c) mine.push(c);
        done();
      };
      if (silent(r)) {
        if (!flat || first) mine.push(null);
        done();
        continue;
      }
      if (r.skip && (r.flow || r.set || calls(r))) stop(SKIP, l);
      if (flags & (STEP_CTRL | STEP_SET) || r.flow || r.set) {
        if (!ask.macros) stop(NEED_VALUES, l);
        if (flags & STEP_SET && /#\s*[5-9]\d\d\s*=/.test(src) && dialect !== 'linuxcnc') stored = true;
        remark();
        continue;
      }
      if (r.odd !== null) stop(UNREAD(r.odd), l);
      const gs = gsOf(r);
      const m1 = ms(r);
      // ── 부르기와 돌아오기 ──
      if (macroCall(r)) {
        if (!ask.macros) stop(NEED_VALUES, l);
        counts.calls++;
        if (!gs.includes(67)) mine.push(`(${gs.includes(65) ? 'G65' : 'G66'} O${valueOf(k, r, 'P') ?? ''})`);
        done();
        continue;
      }
      const call = m1.includes(98) || m1.includes(HAAS_LOCAL) || m1.includes(198);
      const back = m1.includes(99) && s.depth[k]! > 0;
      const last = k === s.count - 1;
      const drop = flat && (call || back || (m1.includes(99) && !last)) ? (w: Word): boolean => (w.c === 'M' && (w.v === 98 || w.v === HAAS_LOCAL || w.v === 198 || w.v === 99)) || w.c === 'P' || ((w.c === 'L' || w.c === 'K') && call) : undefined;
      if (!flat && s.words.has(k) && r.words.some((w) => w.v === null)) stop(NEED_VALUES, l);
      /** 되풀이해 적는 줄의 N은 뺀다 */
      let bare = false;
      if (flat && r.words[0]!.c === 'N' && r.words[0]!.v !== null) {
        bare = labels.has(r.words[0]!.v);
        dropped ||= bare;
        labels.add(r.words[0]!.v);
      }
      if (flat && call) {
        // 부프로그램의 가운데 줄부터 부르는 컨트롤러가 있다(renumber.ts와 같은 까닭)
        const part = r.words.find((w) => w.c === 'Q' || w.c === 'H');
        if (part) stop(UNREAD(src.slice(part.at, part.end)), l);
        counts.calls++;
        const rest = edited(k, r, drop, bare)!;
        if (!empty(rest)) mine.push(rest);
        mine.push(`(${m1.includes(HAAS_LOCAL) ? 'M97 N' : 'M98 O'}${valueOf(k, r, 'P') ?? ''})`);
        done();
        continue;
      }

      // ── 선반 사이클 ──
      const turn = s.turns.get(k);
      if (lathe) {
        for (const g of gs) if (g >= 40 && g < 43) comp = g >= 41;
        if (turn?.code) {
          const own = turn.path.filter((x, i) => i % 6 === 0 && x === l).length;
          if (!ask.cycles) {
            if (turn.code < 740 && turn.code >= 700) stop(NEED_TURN, l);
            if (s.words.has(k)) stop(TURN_VALUES, l);
          } else {
            if (r.skip) stop(SKIP, l);
            const why = turnWhy(turn, own, { dialect, system: d.latheSystem, letters: new Set(r.words.map((w) => w.c)), comp, setup, says: said.get(l) ?? [] });
            if (typeof why === 'string') stop(why, l);
            for (const text of why) if (!cautions.some((c) => c.line === l && c.text === text)) cautions.push({ text, line: l });
            const cuts = own && turn.path.some((x, i) => i % 6 === 1 && x > 0);
            const feed = cuts ? r.words.find((w) => w.c === 'F') : undefined;
            const f = feed ? `F${feed.v === null ? value(feed, valueOf(k, r, 'F')!, l, k, r) : src.slice(feed.from, feed.end)}` : null;
            const made = turnBody(turn, l, { num, digits, gap, feed: f, dialect, system: d.latheSystem });
            around(k, r, drop, bare, mine, (w) => (w.c === 'G' && w.v !== null && turnCode(w.v, dialect, d.latheSystem)) || w === feed || 'XZUWPQRIKDAELHJ'.includes(w.c), made.body);
            if (own) counts.holes++;
            if (made.now >= 0) mode = made.now;
            threaded ||= made.threads;
            rounded ||= made.moved;
            turning = true;
            drift.fill(0);
            leave(k, l, mine);
            continue;
          }
        }
      }
      // ── 고정 사이클 ──
      const hole = s.holes.get(k);
      if (hole && lathe) drills.add(`G${hole[0]}`);
      else if (hole && ask.cycles) {
        if (EXPAND.has(hole[0]!)) {
          drill(k, l, r, f, hole, drop, bare, mine);
          done();
          continue;
        }
        kept.add(`G${hole[0]}`);
      }
      // ── 원호 ──
      const [from, to] = [s.move[k]!, k + 1 < s.count ? s.move[k + 1]! : m.count];
      let arc = -1;
      if (!hole) for (let i = from; i < to; i++) if (m.arc[i]! >= 0) arc = i;
      if (ask.arcs > 0 && !hole) {
        if (arc >= 0) {
          bend(k, l, r, f, arc, to - from, drop, bare, mine);
          done();
          continue;
        }
      }
      // ── 그대로 ──
      const polar = ask.frames ? s.polar.get(k) : undefined;
      // 극좌표로 되풀이하는 구멍(G91 Y30. K12)은 자리마다 한 줄이다
      const reps = polar ? (polar.length - 5) / 3 : 1;
      const again = reps > 1 ? (w: Word): boolean => !!drop?.(w) || ((w.c === 'K' || w.c === 'L') && !w.comma) : drop;
      let center: number[] | null = null;
      if (polar && arc >= 0 && has(r, 'R')) {
        const g = m.arc[arc]!;
        center = toProgram(f, [0, 1, 2].map((a) => d.arcs.center[g * 3 + a]!));
      }
      let ij = '';
      if (!polar && arc >= 0 && arc === from && !lathe && has(r, 'R')) {
        const at = steady(d, arc, digits, (p) => toProgram(f, p));
        // G90.1을 켠 프로그램은 그대로 둔다
        if (at && !(byPlace ??= s.codes.some((c, i) => !!(i % 2) && c === 901))) {
          const start = toProgram(f, [0, 1, 2].map((a) => m.points[arc * 3 + a]!));
          ij = PLANE_AXES[d.arcs.plane[m.arc[arc]!]!]!.slice(0, 2).map((a) => `${'IJK'[a]}${writeNum(Number(num(at[a]!)) - Number(num(start[a]!)), '0.', digits, false)}`).join(gap);
        }
      }
      let text = edited(k, r, again, bare, center, ij);
      const own = gs.filter((g) => (g >= 0 && g <= 3 && Number.isInteger(g)) || (lathe && isThread(g))).map((g) => (isThread(g) ? 32 : g)).at(-1);
      if (own !== undefined) thread = own === 32;
      /** 처음 글에서 이 줄에 켜져 있던 이동 방식 */
      const modal = thread && s.motion[k] === 1 ? 32 : s.motion[k]!;
      const cycling = hole || (flags & STEP_CYCLE && !gs.includes(80) && own === undefined);
      if (own !== undefined) mode = own;
      else if (!cycling && ((lathe ? turns(r) : moving(r)) || (gs.includes(53) && 'XYZ'.split('').some((c) => has(r, c)))) && mode !== modal && turned) {
        // 풀어 적은 줄이 바꿔 놓은 이동 방식을 되돌린다
        const t = text ?? src;
        const at = readRow(t).words.find((w) => w.c !== 'N')!.at;
        text = `${t.slice(0, at)}G${modal === 32 && (dialect === 'linuxcnc' || (d.latheSystem ?? 'A') !== 'A') ? 33 : modal}${gap}${t.slice(at)}`;
        mode = modal;
      }
      if (!polar) follow(r, k);
      if (text === null || !empty(text)) mine.push(text);
      else {
        const c = first ? commentsIn(src) : '';
        if (c) mine.push(c);
      }
      for (let j = 1; j < reps; j++) mine.push(polarWords(k, r, j).at);
      if (turn && ask.cycles) leave(k, l, mine);
      else done();
    }

    /** 이 블록의 글을 내고, 그 뒤에 다른 줄의 것으로 이어진 길(G70이 끝나고 시작점으로 돌아옴)을 그 줄의 글로 낸다 */
    function leave(k: number, l: number, mine: (string | null)[]): void {
      for (const text of mine) out.push({ from: l, text, slack: Math.max(drift[0]!, drift[1]!, drift[2]!) });
      const { path } = s.turns.get(k)!;
      for (const from of new Set(path.filter((x, i) => i % 6 === 0 && x !== l))) {
        const back = turnBody({ code: 0, from: null, wide: 1, path }, from, { num, digits, gap, feed: null, dialect, system: d.latheSystem });
        // 떠나는 자리를 모르므로 두 축을 모두 적는다
        for (const text of back.body) out.push({ from, text, slack: 0 });
        if (back.now >= 0) mode = back.now;
        turned = true;
      }
    }

    /** 절대로 적은 축은 쌓인 반올림이 사라진다 */
    function follow(r: Row, k: number): void {
      const inc = relative(k, r);
      if (inc || gsOf(r).some((g) => g === 4 || g === 10 || g === 52 || g === 92)) return;
      for (const [a, c] of ['X', 'Y', 'Z'].entries()) if (has(r, c)) drift[a] = 0;
    }
    /** 남길 낱말을 이동의 앞과 뒤로 나눠 적고, 그 사이에 body를 넣는다 */
    function around(k: number, r: Row, drop: ((w: Word) => boolean) | undefined, bare: boolean, mine: (string | null)[], own: (w: Word) => boolean, body: string[]): void {
      const late = (w: Word): boolean => w.c === 'M' && w.v !== null && AFTER.has(w.v);
      const plain = (w: Word): boolean => own(w) || !!drop?.(w);
      const pre = edited(k, r, (w) => plain(w) || late(w), bare)!;
      if (!empty(pre)) mine.push(pre);
      else if (commentsIn(pre)) mine.push(commentsIn(pre));
      const inc = relative(k, r);
      if (inc && body.length) body[0] = `G90${gap}${body[0]}`;
      for (const t of body) mine.push(t);
      if (inc && body.length) mine.push('G91');
      const post = r.words.filter((w) => late(w) && !drop?.(w)).map((w) => textOf(s.line[k]!).slice(w.at, w.end));
      if (post.length) mine.push(post.join(gap));
      turned = true;
    }
    function drill(k: number, l: number, r: Row, f: NcStepFrame, hole: number[], drop: ((w: Word) => boolean) | undefined, bare: boolean, mine: (string | null)[]): void {
      if (perTime(l)) stop(PER_TIME, l);
      const code = hole[0]!;
      polarOff(k, l);
      const size = sizeOf(f.xf);
      if ((code === 83 || code === 73) && size && size[1] !== 1) stop(PECK_SCALED, l);
      const body: string[] = [];
      const at = [NaN, NaN, NaN];
      let now = -1;
      let fresh = true;
      for (let i = 1; i < hole.length; i += 4) {
        const kind = hole[i]!;
        if (kind === HOLE_HIGH) stop(HIGH, l);
        if (kind === HOLE_DWELL) {
          const sec = hole[i + 1]!;
          body.push(`G4${gap}P${free ? seconds(String(Number(sec.toFixed(6)))) : Math.round(sec * 1000)}`);
          continue;
        }
        const p = [hole[i + 1]!, hole[i + 2]!, hole[i + 3]!];
        // 구멍마다의 첫 점은 자리로 옮겨 가는 것이다: 높이는 그대로다
        const words = [0, 1, 2].filter((a) => (fresh ? a < 2 : Math.abs(p[a]! - at[a]!) > 1e-9 || Number.isNaN(at[a]!))).map((a) => `${'XYZ'[a]}${num(p[a]!)}`);
        const g = kind === HOLE_FEED ? 1 : 0;
        if (words.length) body.push(`${g !== now ? `G${g}${gap}` : ''}${words.join(gap)}`);
        if (words.length) now = g;
        for (let a = 0; a < 3; a++) if (!fresh || a < 2) at[a] = p[a]!;
        // 다음이 다른 자리로 가는 급속이면 새 구멍이다
        const next = hole[i + 4] === undefined ? null : [hole[i + 5]!, hole[i + 6]!, hole[i + 7]!];
        fresh = !!next && hole[i + 4] !== HOLE_DWELL && (Math.abs(next[0]! - p[0]!) > 1e-9 || Math.abs(next[1]! - p[1]!) > 1e-9);
        if (fresh) at[2] = p[2]!;
      }
      counts.holes += hole.filter((v, i) => i % 4 === 1 && v === HOLE_FEED).length ? 1 : 0;
      if (code === 83 || code === 73) pecked = true;
      around(k, r, drop, bare, mine, (w) => (w.c === 'G' && w.v !== null && (CYCLES.has(w.v) || w.v === 98 || w.v === 99 || w.v === 80)) || 'XYZRQPLKIJE'.includes(w.c), body.length ? body : ['G0']);
      mode = now < 0 ? 0 : now;
      drift.fill(0);
    }
    function bend(k: number, l: number, r: Row, f: NcStepFrame, i: number, n: number, drop: ((w: Word) => boolean) | undefined, bare: boolean, mine: (string | null)[]): void {
      if (n !== 1) stop(ARC_MIXED, l);
      polarOff(k, l);
      if (perTime(l)) stop(PER_TIME, l);
      if (!(sizeOf(f.xf)?.[0]! > 0)) stop(SCALED_ARC, l);
      if (m.flags[i]! & (FLAG_COMP_LEFT | FLAG_COMP_RIGHT)) {
        const why = fits(i);
        if (why) stop(why, l);
      }
      const body: string[] = [];
      const points = chords(d, i, ask.arcs);
      let was = toProgram(f, [0, 1, 2].map((a) => m.points[i * 3 + a]!));
      for (const [q, p] of points.entries()) {
        const at = toProgram(f, p);
        const words = [0, 1, 2].filter((a) => num(at[a]!) !== num(was[a]!)).map((a) => `${'XYZ'[a]}${num(at[a]!)}`);
        if (words.length || q === points.length - 1) body.push(`${body.length ? '' : `G1${gap}`}${(words.length ? words : [`X${num(at[0])}`, `Y${num(at[1])}`]).join(gap)}`);
        was = at;
      }
      counts.arcs++;
      counts.segments += points.length;
      around(k, r, drop, bare, mine, (w) => (w.c === 'G' && (w.v === 2 || w.v === 3)) || 'XYZIJKRP'.includes(w.c), body);
      mode = 1;
      drift.fill(0);
    }
    /** 극좌표를 켠 채 둘 것이면 직교 좌표로 적은 점이 다른 데가 된다 */
    function polarOff(k: number, l: number): void {
      if (!ask.frames && m.modal[Math.min(m.count - 1, s.move[k]!)]! & MODAL_POLAR) stop(POLAR, l);
    }
    /** 보정을 켠 원호를 나눈 선분 사이의 귀마다 공구가 드는가. 안 되면 그 까닭 */
    function fits(i: number): string | null {
      const run = (d.compRuns ?? []).find((x) => x.first <= i && i < x.end);
      if (!run) return ARC_COMP;
      let bad = checked.get(run);
      if (!bad) checked.set(run, (bad = tightOf(d, run, ask.arcs, 2 * 10 ** -digits)));
      return bad.get(i) ?? null;
    }
    /** G93이 켜져 있는가: 돈 코드의 차례에서 그 줄까지 마지막으로 적은 것 */
    function perTime(l: number): boolean {
      if (g93 === null) {
        g93 = false;
        for (let i = 1; i < s.codes.length && !g93; i += 2) g93 = s.codes[i] === 930;
      }
      return g93 && l >= 0;
    }

    // ── 끝 ──
    if (!s.count) stop(NO_END, -1);
    const all: Out[] = [];
    if (flat) {
      for (const x of out) all.push(x);
      // 주 프로그램이 끝난 뒤의 % 만 남긴다: 부프로그램은 이미 펼쳤다
      let tail = source.lineCount;
      while (tail > s.line[s.count - 1]! + 1 && /^\s*%?\s*$/.test(textOf(tail - 1))) tail--;
      if (tail > s.line[s.count - 1]!) for (let i = tail; i < source.lineCount; i++) all.push({ from: i, text: null, slack: 0 });
    } else
      for (let i = 0; i < source.lineCount; i++) {
        if (i % STEP === STEP - 1) yield;
        for (const text of fixed.get(i) ?? [null]) all.push({ from: i, text, slack: 0 });
      }
    const notes: Why[] = [];
    if (rounded) notes.push({ text: N_ROUND(digits), line: -1 });
    if (drifts) notes.push({ text: N_DRIFT, line: -1 });
    if (kept.size) notes.push({ text: N_KEPT([...kept].join(' · ')), line: -1 });
    if (pecked) notes.push({ text: N_PECK, line: -1 });
    if (turning) notes.push({ text: N_TURN, line: -1 });
    if (threaded) notes.push({ text: N_THREAD, line: -1 });
    if (drills.size && ask.cycles) notes.push({ text: N_DRILL([...drills].join(' · ')), line: -1 });
    for (const c of cautions) notes.push(c);
    if (stored) notes.push({ text: N_STORED, line: -1 });
    if (dropped) notes.push({ text: N_LABEL, line: -1 });
    return { ok: true, made: yield* pack(bytes, all, { digits, loose: rounded ? 0.51 : 0, notes, counts }) };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [e.why] };
    throw e;
  }
}

export function* pack(bytes: Uint8Array, all: Out[], rest: Pick<Unfolded, 'digits' | 'loose' | 'notes' | 'counts' | 'shifted'>): Generator<void, Unfolded> {
  const source = new Int32Array(all.length);
  const slack = all.some((x) => x.slack > 0) ? new Float32Array(all.length) : null;
  const pieces: Piece[] = [];
  for (const [i, x] of all.entries()) {
    if (i % STEP === STEP - 1) yield;
    source[i] = x.from;
    if (slack) slack[i] = x.slack;
    const last = pieces[pieces.length - 1];
    if (x.text !== null) pieces.push({ text: x.text, from: x.from });
    else if (last && 'n' in last && last.at + last.n === x.from) last.n++;
    else pieces.push({ at: x.from, n: 1 });
  }
  return { bytes: editedBytes(editBase(bytes), pieces).bytes, source, slack, ...rest };
}

/**
 * 634차: 반지름으로 적은 원호가 온 원에 가까우면(남은 틈이 반지름보다 좁으면) 두 끝과 반지름의 반올림이 가운데를 반지름 ÷ 틈만큼 크게 옮긴다: 반지름 20 · 틈 0.05에서 0.0001이 0.04가 된다.
 * 새 글에서 반올림될 값이 있으면 가운데를 적어야 한다: 그 가운데(show를 거친 좌표)를 내고, 아니면 null(처음 글 그대로 둔다)
 */
export function steady(d: Pick<PlaceDoc, 'moves' | 'arcs'>, i: number, digits: number, show: (p: number[]) => readonly number[]): readonly number[] | null {
  const { moves: m, arcs } = d;
  const g = m.arc[i]!;
  if (g < 0 || !(Math.abs(arcs.sweep[g]!) > Math.PI)) return null;
  const [u, v] = PLANE_AXES[arcs.plane[g]!]!;
  const [s, e, c] = [m.points.subarray(i * 3), m.points.subarray(i * 3 + 3), arcs.center.subarray(g * 3)].map((p) => show([p[0]!, p[1]!, p[2]!])) as [readonly number[], readonly number[], readonly number[]];
  const r = Math.hypot(s[u]! - c[u]!, s[v]! - c[v]!);
  if (Math.hypot(e[u]! - s[u]!, e[v]! - s[v]!) >= r) return null;
  return [s[u]!, s[v]!, e[u]!, e[v]!, r].every((x) => Math.abs(Number(x.toFixed(digits)) - x) < 1e-9) ? null : c;
}
/** 원호를 선분으로 나눈 점들(처음 점은 빼고, 끝점까지). 나눈 점은 모두 원호 위에 있고, 선분의 가운데가 tol보다 멀어지지 않는다 */
export function chords(d: Pick<PlaceDoc, 'moves' | 'arcs'>, i: number, tol: number): number[][] {
  const { moves: m, arcs } = d;
  const g = m.arc[i]!;
  const [u, v, w] = PLANE_AXES[arcs.plane[g]!]!;
  const at = (a: number, end: boolean): number => m.points[i * 3 + (end ? 3 : 0) + a]!;
  const [cu, cv] = [arcs.center[g * 3 + u]!, arcs.center[g * 3 + v]!];
  const [du, dv] = [at(u, false) - cu, at(v, false) - cv];
  const [r0, r1] = [Math.hypot(du, dv), Math.hypot(at(u, true) - cu, at(v, true) - cv)];
  const r = Math.max(r0, r1);
  const sweep = arcs.sweep[g]!;
  const step = tol < r ? Math.min(Math.PI / 2, 2 * Math.acos(1 - tol / r)) : Math.PI / 2;
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / step - 1e-9));
  const out: number[][] = [];
  for (let q = 1; q < n; q++) {
    const t = q / n;
    const [c, s] = [Math.cos(sweep * t), Math.sin(sweep * t)];
    const k = r0 > 0 ? (r0 + (r1 - r0) * t) / r0 : 1;
    const p = [0, 0, 0];
    p[u] = cu + (du * c - dv * s) * k;
    p[v] = cv + (du * s + dv * c) * k;
    p[w] = at(w, false) + (at(w, true) - at(w, false)) * t;
    out.push(p);
  }
  out.push([at(0, true), at(1, true), at(2, true)]);
  return out;
}

/**
 * 628차: 보정을 켠 구간의 원호를 선분으로 나눴을 때 공구가 들지 못하는 원호와 그 까닭.
 *
 * 보정한 길은 선분마다 반지름만큼 옮긴 것이다. 꺾이는 데가 공구의 바깥쪽이면 옮긴 선분 사이를 이을 뿐이라 언제나 된다. 안쪽이면 두 선분이 저마다 R·tan(꺾인 각/2)만큼 짧아지므로,
 * 양 끝에서 짧아진 만큼보다 길어야 옮긴 길이 남는다(남지 않으면 컨트롤러가 간섭 알람을 낸다). 원호의 양 끝에서 앞뒤 요소와 만나는 귀도 같이 본다.
 * 원호 하나만 보면 그 조건은 「공구 반지름 < 원호 반지름」과 같다. 일의 양: 구간의 이동 수 + 나눈 선분의 수
 */
export function tightOf(d: UnfoldDoc, run: NcCompRun, tol: number, least: number): Map<number, string> {
  const { moves: m } = d;
  const [u, v] = PLANE_AXES[run.plane]!;
  const bad = new Map<number, string>();
  const left = (run.mirror ? 3 - run.side : run.side) === 1;
  /** 선분마다 [그 이동(원호면), 가는 쪽, 길이] */
  const segs: { arc: number; way: number; long: number }[] = [];
  let first = true;
  for (let i = run.first; i < run.end; i++) {
    const g = m.arc[i]!;
    const arc = g >= 0 ? i : -1;
    if (arc >= 0 && (run.frame || d.arcs.plane[g] !== run.plane)) {
      bad.set(i, ARC_COMP);
      continue;
    }
    if (arc >= 0 && !(run.radius > 0)) {
      bad.set(i, COMP_SIZE);
      continue;
    }
    let was = [m.points[i * 3 + u]!, m.points[i * 3 + v]!];
    const list = arc >= 0 ? chords(d, i, tol).map((p) => [p[u]!, p[v]!]) : [[m.points[i * 3 + 3 + u]!, m.points[i * 3 + 3 + v]!]];
    let moved = false;
    for (const p of list) {
      const [x, y] = [p[0]! - was[0]!, p[1]! - was[1]!];
      const long = Math.hypot(x, y);
      if (long < 1e-9) continue;
      moved = true;
      // 보정을 켜는 이동은 옮긴 요소가 아니라 거기로 다가가는 것이다
      if (!first) segs.push({ arc, way: Math.atan2(y, x), long });
      else if (arc >= 0) bad.set(i, ARC_COMP);
      was = p;
    }
    if (moved) first = false;
  }
  /** 귀마다 짧아지는 길이 */
  const cut = segs.map((b, k) => {
    const a = segs[k - 1];
    if (!a) return 0;
    let turn = b.way - a.way;
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn <= -Math.PI) turn += 2 * Math.PI;
    const inside = left ? turn : -turn;
    return inside > 1e-9 ? run.radius * Math.tan(Math.min(inside / 2, Math.PI / 2 - 1e-6)) : 0;
  });
  for (const [k, x] of segs.entries()) {
    const [head, tail] = [cut[k]!, cut[k + 1] ?? 0];
    if (!(head + tail) || x.long - head - tail > least) continue;
    for (const q of [x.arc, head ? segs[k - 1]!.arc : -1, tail ? segs[k + 1]!.arc : -1]) if (q >= 0 && !bad.has(q)) bad.set(q, COMP_TIGHT);
  }
  return bad;
}

// ───────────────────────── 옮기고 돌리는 코드를 좌표로 ─────────────────────────

const FRAME_G = new Set([52, 68, 69, 51.1, 50.1, 100, 101, 51, 50]);
/** 켜고 끄는 코드 가운데 끄기만 하는 것: 한 줄에 적은 이동은 남긴다 */
const FRAME_END = new Set([69, 50]);
const tidy = (v: number): number => Math.round(v * 1e12) / 1e12 + 0;
export function* makeFrames(d: UnfoldDoc, bytes: Uint8Array, small = false): Generator<void, UnfoldResult> {
  try {
    if (d.lathe) stop(LATHE, -1);
    const { steps, dialect } = d;
    if (!steps || worded(dialect)) throw new Error('makeFlat');
    const s = steps;
    if (s.fault) throw new Stop(s.fault);
    const w = yield* new Walker(d, true).scan();
    const digits = yield* digitsOf(w, d);
    const count = d.source.lineCount;
    let words = 0;
    let frames = 0;
    for (let i = 0; i < count; i++) {
      if (i % STEP === STEP - 1) yield;
      const r = w.row(i);
      if (r.words.length > 1) words += SPACED.test(w.text(i)) ? 1 : -1;
      const g = r.words.filter((x) => x.c === 'G' && x.v !== null && FRAME_G.has(x.v));
      if (!g.length) continue;
      if (r.skip) stop(SKIP, i);
      if (r.words.some((x) => x.v === null)) stop(NEED_VALUES, i);
      frames++;
      const takes = g.some((x) => !FRAME_END.has(x.v!));
      const scales = g.some((x) => x.v === 51);
      if (scales && r.words.some((x) => 'IJKPXYZ'.includes(x.c) && x.v! < 0 && (dialect === 'mach3' || 'IJKP'.includes(x.c)))) stop(NEGATIVE, i);
      const text = patch(w.text(i), r.words.filter((x) => g.includes(x) || (takes && 'XYZABR'.includes(x.c)) || (x.c === 'I' && takes) || (scales && 'JKP'.includes(x.c))).map((x) => ({ at: x.at, end: x.end, text: '' })));
      w.texts[i] = text;
      w.rows[i] = readRow(text);
    }
    if (!frames) stop(NOTHING, -1);
    // LinuxCNC에서는 G92와 G52가 한 값이라 나눌 수 없다
    if (dialect === 'linuxcnc') for (let i = 1; i < s.codes.length; i += 2) if (s.codes[i] === 920) stop(SHARED_92, s.codes[i - 1]!);
    const pen = new Writer(w, digits, dialect === 'linuxcnc' || dialect === 'mach3' || dialect === 'grbl', small, words >= 0);
    const frame = framesOf(s);
    let k = -1;
    const again = new Map<number, number>();
    let now: Turned | null = null;
    let was: NcStepFrame | null = null;
    let [skew, shifted] = [false, false];
    yield* w.run((row, line, before, _main, _depth, at) => {
      const f = frame.next().value;
      if (s.line[++k] !== line) stop(DIFFERS, line);
      if (f !== was) {
        const g = f.g52;
        const size = sizeOf(f.xf);
        if (!size) stop(SCALED, line);
        const [wide, high] = size!;
        const x = f.xf ?? [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
        const next: Turned = { a: tidy(x[0]!), b: tidy(x[1]!), c: tidy(x[3]!), d: tidy(x[4]!), ox: tidy((x[9]! + g[0]) / f.scale), oy: tidy((x[10]! + g[1]) / f.scale), oz: tidy((x[11]! + g[2]) / f.scale), ...(wide !== 1 || high !== 1 ? { s: wide, k: high } : {}) };
        const same = now && (['a', 'b', 'c', 'd', 'ox', 'oy', 'oz', 's', 'k'] as const).every((q) => Object.is(now![q], next[q]));
        if (!same && now) for (const p of [before, at]) Object.assign(p, { x: null, y: null, ex: 0, ey: 0, mx: 0, my: 0, ez: 0, mz: 0 });
        now = next;
        was = f;
        if (next.b && next.a * next.d - next.b * next.c < 0) stop(FLIPPED, line);
        shifted ||= !!(g[0] || g[1] || g[2]);
        skew ||= next.s !== undefined || (next.b !== 0 && next.a !== 0);
      }
      pen.line(row, line, before, at, now!);
      // 비스듬히 돌린 G91의 사이클을 되풀이하면(K · L) 반올림이 그만큼 여러 번 든다. 다음 줄에서는 Writer가 갚는다
      const times = at.cycle && !at.abs && (now!.s !== undefined || (now!.b && now!.a)) ? Math.max(row.words.find((x) => x.c === 'K')?.v ?? 0, row.words.find((x) => x.c === 'L')?.v ?? 0) : 0;
      if (times > 1) again.set(line, times * Math.SQRT1_2 * 10 ** -digits);
    });
    const all: Out[] = [];
    for (let i = 0; i < count; i++) {
      const src = sourceLine(d.source, i);
      const text = pen.made.get(i) ?? w.text(i);
      if (text === src) all.push({ from: i, text: null, slack: 0 });
      else if (!empty(text)) all.push({ from: i, text, slack: again.get(i) ?? 0 });
    }
    return { ok: true, made: yield* pack(bytes, all, { digits, loose: skew ? 1 : 0, notes: [...(again.size ? [{ text: N_DRIFT, line: -1 }] : []), ...(skew ? [{ text: `돌린 좌표는 소수 ${digits}자리에서 반올림했습니다.`, line: -1 }] : []), ...(shifted && dialect === 'haas' ? [{ text: N_33, line: -1 }] : [])], counts: { calls: 0, values: 0, holes: 0, arcs: 0, segments: 0, frames } }) };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [e.why] };
    throw e;
  }
}
/** 두 번에 나눠 지은 것을 하나로: 줄의 짝과 봐주는 거리를 처음 파일에 잇는다 */
export function chained(a: Unfolded, b: Unfolded): Unfolded {
  const back = <T extends Int32Array | Float32Array>(of: T | null): T | null => of && (b.source.map((i) => (i < 0 ? -1 : of[i]!)) as T);
  const slack = a.slack || b.slack ? Float32Array.from(b.source, (i, k) => (i < 0 ? 0 : (a.slack?.[i] ?? 0) + (b.slack?.[k] ?? 0))) : null;
  const counts = { ...a.counts };
  for (const k of Object.keys(counts) as (keyof typeof counts)[]) counts[k] += b.counts[k];
  return { bytes: b.bytes, source: back(a.source)!, slack, digits: Math.min(a.digits, b.digits), loose: b.loose ? a.loose * Math.SQRT2 + b.loose : a.loose, notes: [...a.notes, ...b.notes], counts };
}

/** 이 프로그램에 무엇이 있나(화면이 고를 것을 정한다): 돈 차례에서 센다 */
interface UnfoldHas {
  calls: number;
  flows: number;
  holes: number;
  arcs: number;
  frames: number;
  /** 극좌표를 켠 수(628차) */
  polar: number;
  steps: number;
}
export function* hasOf(d: UnfoldDoc): Generator<void, UnfoldHas> {
  const s = d.steps!;
  const n: UnfoldHas = { calls: 0, flows: 0, holes: d.lathe ? [...s.turns.values()].filter((t) => t.code).length : s.holes.size, arcs: 0, frames: 0, polar: 0, steps: s.count };
  if (worded(d.dialect)) {
    for (let k = 0; k < s.count; k++) {
      if (k % STEP === STEP - 1) yield;
      if (s.flags[k]! & (STEP_CTRL | STEP_SET)) n.flows++;
      if (s.flags[k]! & (STEP_CALL | STEP_LOOP)) n.calls++;
    }
    n.flows += s.cuts.size + s.asked.size;
    n.frames = s.frames.some((f) => f.xf || (d.dialect === 'heidenhain' && f.off.some((v) => v))) ? 1 : 0;
    // 극좌표로만 적은 블록도 끝난 자리가 남아 있다
    n.polar = s.ends.size;
    for (let i = 0; i < d.moves.count; i++) if (d.moves.arc[i]! >= 0) n.arcs++;
    return n;
  }
  for (let k = 0; k < s.count; k++) {
    if (k % STEP === STEP - 1) yield;
    if (s.flags[k]! & (STEP_CTRL | STEP_SET)) n.flows++;
  }
  // 값을 식으로 적은 줄만 있어도(G65의 인수) 펼칠 것이 있다
  for (const v of s.words.values()) if (v.length) n.flows++;
  for (let i = 0; i < d.moves.count; i++) if (d.moves.arc[i]! >= 0) n.arcs++;
  for (let i = 1; i < s.codes.length; i += 2) {
    const c = s.codes[i]!;
    if (c === CODE_M + 98 || c === CODE_M + 97 || c === CODE_M + 198 || c === 650 || c === 660) n.calls++;
    else if (c === 520 || c === 680 || c === 511 || c === 1010 || c === 510) n.frames++;
    else if (c === 160) n.polar++;
  }
  return n;
}

// ───────────────────────── 다시 읽어 견주기 ─────────────────────────

type Compared = (Why & { what: string; more?: string }) | { moves: number; off: number };
export const bareText = (t: string): string => t.replace(/[-+]?\d+(?:\.\d+)?/g, '#');
/** 펼치면 새로 나오거나 달라지는 것이 맞는 말 */
const fine = (t: string): boolean => /기계 좌표 쪽 이동|오프셋 값을 몰라/.test(t);

/** 돈 차례의 G · M 코드 가운데 펼쳐도 그대로여야 하는 것 */
export function* codesOf(d: UnfoldDoc, ask: UnfoldAsk): Generator<[line: number, code: number]> {
  const s = d.steps!;
  const words = worded(d.dialect);
  for (let i = 0; i < s.codes.length; i += 2) {
    const c = s.codes[i + 1]!;
    if (words) {
      // 628차: 부르는 M(M99 · M89)은 풀었고, 원호를 켜는 코드와 극의 자리는 이동에서 견줬다
      // 631차: 선반 사이클이 켜는 노즈 보정과 나사(G33)도
      if (d.lathe && ask.cycles && (c === 330 || c === 400 || c === 410 || c === 420)) continue;
      if (c === CODE_M + 99 || c === CODE_M + 89 || c < 50 || c === 900 || c === 910 || (ask.frames && ((c >= 1100 && c <= 1120) || c === 410 || c === 420))) continue;
      yield [s.codes[i]!, c];
      continue;
    }
    if (d.lathe) {
      // 부르는 M과 이동 방식(G32 · G33까지)은 이동에서 견줬다. B · C의 G90 · G91은 펼친 줄을 둘러싸며 더한다
      const g = c / 10;
      if (c >= CODE_M ? c === CODE_M + 98 || c === CODE_M + 97 || c === CODE_M + 198 || c === CODE_M + 99 : g < 5 || isThread(g) || g === 65 || g === 66 || g === 67 || ((g === 90 || g === 91) && d.latheSystem !== 'A') || (ask.cycles && turnCode(g, d.dialect, d.latheSystem))) continue;
      yield [s.codes[i]!, c];
      continue;
    }
    if (c >= CODE_M ? c === CODE_M + 98 || c === CODE_M + 97 || c === CODE_M + 198 || c === CODE_M + 99 : c < 50 || c === 900 || c === 910 || c === 980 || c === 990 || c === 800 || c === 650 || c === 660 || c === 661 || c === 670) continue;
    // 볼트 구멍 패턴(Haas G70 ~ G72)은 구멍마다 풀었다
    if (ask.cycles && c < CODE_M && (EXPAND.has(c / 10) || c === 700 || c === 710 || c === 720)) continue;
    if (ask.frames && c < CODE_M && (FRAME_G.has(c / 10) || c === 150 || c === 160)) continue;
    // 거울은 보정의 쪽을, 90도 회전은 옆 평면을 서로 바꾼다. 어느 쪽인지는 이동에서 견줬다
    yield [s.codes[i]!, ask.frames && (c === 420 || c === 190) ? c - 10 : c];
  }
}

export const gap3 = (of: (axis: number) => number): number => Math.hypot(of(0), of(1), of(2));
/** 그 이동이 주축과 맞물린 것인가. 이동의 차례로 묻는다 */
function leads(list: readonly number[] = []): (move: number) => boolean {
  let k = 0;
  return (move) => {
    while (k < list.length && list[k + 1]! <= move) k += 2;
    return k < list.length && list[k]! <= move;
  };
}
/** 첫 이동 앞에 움직인 줄과 그 방식 */
function approach(d: UnfoldDoc): [line: number, motion: number][] {
  const s = d.steps!;
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < s.count && !s.move[k]; k++) {
    if (s.move[k + 1]) continue;
    if (worded(d.dialect)) {
      const t = sourceLine(d.source, s.line[k]!);
      const goes = d.dialect === 'heidenhain' ? heiLine(t).words.some((w) => /^I?(?:[XYZ]|P[RA])[-+.\d]/.test(w.t)) && /^(?:\s*\d+)?\s*L(?:P)?\s/i.test(t) : sieLine(t).tokens.some((x) => /^(?:[XYZ]|[AR]P)$/.test(x.c)) && !sieLine(t).tokens.some((x) => /^A?(?:TRANS|ROT|SCALE|MIRROR)$/.test(x.c) || (x.c === 'G' && x.v !== null && x.v >= 58 && x.v !== 90 && x.v !== 91));
      if (goes) out.push([s.line[k]!, d.dialect === 'heidenhain' ? +!(s.flags[k]! & STEP_FAST) : s.motion[k + 1]!]);
      continue;
    }
    const r = readRow(sourceLine(d.source, s.line[k]!));
    if (moving(r) && !gsOf(r).some((g) => FRAME_G.has(g) || g === 92 || g === 51)) out.push([s.line[k]!, s.motion[k + 1]!]);
  }
  return out;
}

export function* sameUnfolded(first: UnfoldDoc, now: UnfoldDoc, made: Pick<Unfolded, 'source' | 'slack' | 'digits' | 'loose' | 'shifted'>, ask: UnfoldAsk): Generator<void, Compared> {
  const [a, b] = [first.moves, now.moves];
  const other = (what: string, i: number): Compared => ({ text: DIFFERS, what, line: a.count ? a.line[Math.min(a.count - 1, i)]! : -1 });
  const known = new Set(first.warnItems.map((w) => bareText(w.text)));
  for (const w of now.warnItems) if (!known.has(bareText(w.text)) && !fine(w.text)) return { text: WARNED, more: w.text, what: '경고', line: made.source[w.line] ?? -1 };
  const one = 10 ** -made.digits;
  const exact = first.units === 'inch' ? 2e-6 : 5e-5;
  const base = one * made.loose + exact;
  const [sideA, sideB] = [sidesOf(first.compRuns), sidesOf(now.compRuns)];
  const mask = ~(EST | FLAG_CYCLE | FLAG_COMP_LEFT | FLAG_COMP_RIGHT);
  const modal = MODAL_PLANE | (ask.frames ? 0 : MODAL_POLAR) | MODAL_CSS;
  const [leadA, leadB] = [leads(first.threads), leads(now.threads)];
  let off = 0;
  let j = 0;
  /** 앞 이동이 끝나며 어긋난 것까지 봐준다 */
  let lag = 0;
  // 632차: 날의 폭만큼 옮겨 적은 홈
  const aim = made.shifted?.points ?? a.points;
  for (let i = 0; i < a.count; i++) {
    let from0 = aim;
    if (made.shifted?.back.has(b.line[j]!) && b.kind[j] === MOVE_RAPID) {
      // 홈의 자리에서 사이클이 끝난 자리로 돌아온다
      for (let q = 0; q < 3; q++) if (Math.abs(b.points[j * 3 + q]! - aim[i * 3 + q]!) > base * 2 || Math.abs(b.points[j * 3 + 3 + q]! - a.points[i * 3 + q]!) > base * 2) return other('출발점', i);
      from0 = a.points;
      j++;
    }
    if (i % STEP === STEP - 1) yield;
    // 날이 바닥을 다 채우면 건너편 벽 쪽으로 비키는 이동이 없다
    if (made.shifted && gap3((q) => aim[i * 3 + 3 + q]! - from0[i * 3 + q]!) <= base * 2 && gap3((q) => a.points[i * 3 + 3 + q]! - a.points[i * 3 + q]!) > base * 2) continue;
    if (j >= b.count) return other('이동 수', i);
    const line = a.line[i]!;
    // 반올림하면 아주 짧은 이동이 사라질 수 있다
    const far = gap3((q) => a.points[i * 3 + 3 + q]! - a.points[i * 3 + q]!);
    const g = a.arc[i]!;
    const cut = ask.arcs > 0 && g >= 0 && b.arc[j]! < 0;
    if (made.source[b.line[j]!] !== line || (a.kind[i] === MOVE_RAPID) !== (b.kind[j] === MOVE_RAPID)) {
      if (made.loose && far <= base * 2) continue;
      return other(made.source[b.line[j]!] !== line ? '차례' : '이동 종류', i);
    }
    const tol = base + (made.slack ? made.slack[b.line[j]!]! : 0);
    // 629차: 같은 줄에 같은 갈래의 이동이 이어지면, 사라진 짧은 이동의 자리에 다음 이동이 와 있다
    if (made.loose && far <= base * 2 && gap3((q) => a.points[i * 3 + 3 + q]! - b.points[j * 3 + 3 + q]!) > tol * 2) continue;
    const n = cut ? chords(first, i, ask.arcs) : null;
    const from = j;
    let to = j + 1;
    if (n) {
      // 나눈 선분은 모두 원호 위의 점을 차례로 지난다
      while (to < b.count && to - from < n.length && b.arc[to]! < 0 && made.source[b.line[to]!] === line) to++;
      let q = 0;
      /** 반올림하면 앞 점과 같은 자리가 되어 빠질 수 있는 점인가 */
      const tiny = (at: number): boolean => made.loose > 0 && gap3((x) => n[at]![x]! - (at ? n[at - 1]![x]! : a.points[i * 3 + x]!)) <= one * 2;
      for (let t = from; t < to; t++) {
        const p = [0, 1, 2].map((e) => b.points[t * 3 + 3 + e]!);
        while (q < n.length && !p.every((v, e) => Math.abs(v - n[q]![e]!) <= tol * 1.5) && tiny(q)) q++;
        if (q >= n.length || !p.every((v, e) => Math.abs(v - n[q]![e]!) <= tol * 1.5)) return other('원호', i);
        q++;
      }
      while (q < n.length && tiny(q)) q++;
      if (q < n.length) return other('원호', i);
    } else if (g >= 0) {
      const h = b.arc[j]!;
      if (h < 0 || first.arcs.plane[g] !== now.arcs.plane[h] || Math.sign(first.arcs.sweep[g]!) !== Math.sign(now.arcs.sweep[h]!) || Math.abs(first.arcs.sweep[g]! - now.arcs.sweep[h]!) > Math.max(1e-6, (tol * 6) / Math.max(1e-9, gap3((q) => a.points[i * 3 + q]! - first.arcs.center[g * 3 + q]!)))) return other('원호', i);
      // 반지름으로 적은 짧은 원호의 중심은 끝점의 반올림보다 반지름 ÷ 현만큼 크게 옮겨 간다. 두 끝과 도는 쪽이 같으니, 길이 같은지는 원호의 가운데로 본다(633차)
      const short = Math.abs(first.arcs.sweep[g]!) < Math.PI;
      const [was, is] = [short ? middle(first, i) : first.arcs.center.subarray(g * 3), short ? middle(now, j) : now.arcs.center.subarray(h * 3)];
      for (let q = 0; q < 3; q++) if (Math.abs(was[q]! + aim[i * 3 + q]! - a.points[i * 3 + q]! - is[q]!) > tol * 3) return other('원호', i);
    } else if (b.arc[j]! >= 0) return other('원호', i);
    const e = to - 1;
    for (let t = from; t < to; t++) {
      if ((a.kind[i] === MOVE_RAPID) !== (b.kind[t] === MOVE_RAPID)) return other('이동 종류', i);
      if (a.tool[i] !== b.tool[t]) return other('공구', i);
      // 주속 일정에서 급속의 회전수는 앞 이동의 것이 남은 값이다: 이송하는 이동에서 견준다
      if (Math.abs(a.spindle[i]! - b.spindle[t]!) > 0.5 && !(first.lathe && a.kind[i] === MOVE_RAPID && a.modal[i]! & MODAL_CSS)) return other('주축', i);
      if (a.kind[i] !== MOVE_RAPID && Math.abs(a.feed[i]! - b.feed[t]!) > 1e-4 * Math.max(1, Math.abs(a.feed[i]!))) return other('이송', i);
      if (a.wcs[i] !== b.wcs[t]) return other('작업 좌표계', i);
      // 이송이 리드와 같으면 G1로 적은 나사도 이동은 같다
      if (leadA(i) !== leadB(t)) return other('나사', i);
      const differs = (a.flags[i]! ^ b.flags[t]!) & mask;
      // 사이클 줄에 함께 적은 M9는 풀어 적은 이동의 뒤로 간다(깎는 동안 절삭유를 끄지 않게). 코드의 차례는 아래에서 견준다
      const off9 = differs === FLAG_COOLANT && !!(a.flags[i]! & FLAG_CYCLE) && ask.cycles && ms(readRow(sourceLine(first.source, line))).includes(9);
      if ((differs && !off9) || (a.modal[i]! & modal) !== (b.modal[t]! & modal)) return other('상태', i);
      if (a.hNum[i] !== b.hNum[t]) return other('길이 보정', i);
    }
    const [[pa, ra], [pb, rb]] = [sideA(i), sideB(j)];
    if (pa !== pb || (pa && !(Math.abs(ra - rb) < 1e-6 || (Number.isNaN(ra) && Number.isNaN(rb) && a.dNum[i] === b.dNum[j])))) return other('반경 보정', i);
    const parked = parks(a.flags[i]!) && parks(b.flags[e]!);
    let gone = 0;
    for (let q = 0; q < 3; q++) {
      const [end, start] = [Math.abs(aim[i * 3 + 3 + q]! - b.points[e * 3 + 3 + q]!), Math.abs(from0[i * 3 + q]! - b.points[from * 3 + q]!)];
      if (end > tol && !(parked && q === 2)) return other('끝점', i);
      if (start > Math.max(tol, lag) && !(q === 2 && (a.flags[i]! | b.flags[from]!) & EST)) return other('출발점', i);
      if (!(parked && q === 2)) gone = Math.max(gone, end);
    }
    off = Math.max(off, gone);
    lag = tol;
    // 걸린 시간: 머무름과 공구 교환이 여기에 든다
    if (!n) {
      const [ta, tb] = [first.timeline[i]! - (i ? first.timeline[i - 1]! : 0), now.timeline[e]! - (from ? now.timeline[from - 1]! : 0)];
      const speed = a.kind[i] === MOVE_RAPID || !(a.feed[i]! > 0) ? far / Math.max(1e-9, ta) : a.feed[i]! / 60;
      // 옮겨 적어 길이가 달라진 이동은 그만큼 더 걸린다
      const more = made.shifted && far > base * 2 ? ((gap3((q) => b.points[e * 3 + 3 + q]! - b.points[from * 3 + q]!) - far) / far) * ta : 0;
      // 가운데의 반올림은 반지름을 바꿔, 원호의 길이를 돈 각만큼 바꾼다(634차)
      const bend = g >= 0 ? 1.5 * Math.abs(first.arcs.sweep[g]!) : 0;
      if (Math.abs(ta - tb + more) > 1e-4 + ((4 + bend) * tol) / Math.max(1e-6, speed) + 1e-3 * far) return other('걸리는 시간', i);
    }
    j = to;
  }
  while (j < b.count && made.shifted?.back.has(b.line[j]!) && b.kind[j] === MOVE_RAPID) j++;
  if (j < b.count) return other('이동 수', a.count);
  // ── 처음 다가가는 줄: 어디서 오는지 몰라 이동으로 세지 않으므로, 급속이 이송으로 바뀌어도 위에서는 보이지 않는다 ──
  const [ra, rb] = [approach(first), approach(now)];
  const holes = new Set([...first.steps!.holes.keys()].map((k) => first.steps!.line[k]!));
  const want = ra.filter(([l, g]) => g < 2 && !(ask.cycles && holes.has(l)));
  const got = rb.filter(([l, g]) => g < 2 && !(ask.cycles && holes.has(made.source[l]!)));
  for (let k = 0; k < Math.max(want.length, got.length); k++) if (made.source[got[k]?.[0] ?? -1] !== want[k]?.[0] || got[k]![1] !== want[k]![1]) return { text: DIFFERS, what: '이동 종류', line: want[k]?.[0] ?? made.source[got[k]![0]] ?? -1 };
  // ── 이동에 나타나지 않는 것: 절삭유 · 멈춤 · 공구 교환 · 정밀 제어 ──
  const [ca, cb] = [codesOf(first, ask), codesOf(now, ask)];
  for (;;) {
    const [x, y] = [ca.next(), cb.next()];
    if (x.done && y.done) break;
    if (x.done || y.done || x.value[1] !== y.value[1] || made.source[y.value[0]] !== x.value[0]) return { text: DIFFERS, what: '코드', line: x.done ? (made.source[y.value![0]] ?? -1) : x.value[0] };
  }
  return { moves: a.count, off };
}
/** 628차: 낱말로 적는 두 컨트롤러는 unfold-words.ts가 펼친다 */
export const worded = (d: NcDialect): boolean => d === 'siemens' || d === 'heidenhain';
