/**
 * 629차: 선반 사이클(G70 ~ G76 · G90 · G92 · G94)을 이동으로 적는다(순수 셈). 돈 차례를 따라가는 일은 unfold.ts makeFlat이 하고, 여기는 사이클 한 블록의 글만 짓는다.
 *
 * 간 길은 다시 셈하지 않는다: 해석기가 3D에 그린 길을 그대로 받는다(steps.ts turns). 체계(A · B · C)마다 다른 코드도 해석기가 A의 코드로 바꿔 읽은 것이다.
 *
 * | 길 | 적는 것 |
 * |---|---|
 * | 급속 · 이송 | G0 · G1. 바뀐 축만 |
 * | 윤곽을 따라가는 원호 | G2 · G3 X Z I K(여유만큼 옮긴 원호 그대로) |
 * | 나사(G92 · G76) | G32(B · C 체계는 G33, LinuxCNC는 G33 K). G1으로 적으면 주축과 맞물리지 않아 산이 뭉개진다 |
 *
 * 631차: Sinumerik의 CYCLE95 · CYCLE97 · CYCLE94 · CYCLE96도(wordsWhy · wordsBody). 이송이 사이클 안에서 바뀌고(FF1 ~ FF3), 다듬질의 노즈 보정은 사이클이 켜며, 나사 줄마다 시작 각이 다르다.
 *
 * 짓지 않는 것: 보정을 켠 채 부른 사이클(G71은 보정을 듣지 않는데 풀어 적은 G1은 듣는다), 부른 자리를 모르는 사이클, 절입을 기계의 매개변수에서 읽는 사이클, 해석기가 다 그리지 못했다고 말한 사이클.
 */
import type { NcDialect, NcLatheSystem } from './model';
import { TURN_CCW, TURN_CW, TURN_DWELL, TURN_RAPID, TURN_THREAD, type NcTurnStep } from './steps';

export const TURN_OTHER = '이 컨트롤러의 선반 사이클은 펼치지 않습니다. Fanuc · Haas · LinuxCNC · Sinumerik만 됩니다.';
export const NEED_TURN = 'G70 ~ G73은 윤곽의 줄 번호를 가리켜, 부르기나 변수만 펼칠 수 없습니다. 「선반 사이클」도 함께 고르십시오.';
export const TURN_VALUES = '사이클의 값을 변수로 적은 줄입니다. 소수점이 있고 없음에 따라 뜻이 달라져 값만 바꿔 적을 수 없습니다. 「선반 사이클」도 함께 고르십시오.';
const COMP = '노즈 보정(G41 · G42)을 켠 채로 부르는 사이클입니다. 사이클 안에서 보정이 듣는지가 컨트롤러마다 달라 이동으로 풀지 않습니다. 사이클 앞에서 G40으로 끄십시오.';
const FROM = '사이클을 부르기 앞에 X와 Z를 적은 적이 없습니다. 어디서부터 깎는지 알 수 없습니다.';
const SETUP = '절입과 횟수를 적은 첫 블록이 없습니다. 기계의 매개변수에 든 값으로 깎으므로 앱이 알 수 없습니다.';
const TAPER = '나사의 끝 테이퍼(E · L)는 G33을 이어 적어야 합니다. 이은 줄에서 LinuxCNC가 주축을 다시 기다리는지 확인하지 못해 풀지 않습니다.';
export const N_TURN = '사이클 안에서 물러나는 길과 절입의 수는 기계의 매개변수에 따라 조금 다릅니다. 앱이 3D에 그린 길 그대로 적었습니다.';
export const N_THREAD = '나사는 주축과 맞물리는 G32 · G33으로 적었습니다. 산이 맞으려면 모든 절입을 같은 회전수로 깎아야 합니다.';
export const N_THREAD_WORDS = '나사는 주축과 맞물리는 G33으로 적고, 여러 줄 나사의 시작 각(SF)을 줄마다 적었습니다. 산이 맞으려면 모든 절입을 같은 회전수로 깎아야 합니다.';
export const N_DRILL = (l: string): string => `구멍 사이클 ${l}은(는) 그대로 두었습니다.`;

export const turnable = (d: NcDialect): boolean => d === 'fanuc' || d === 'iso' || d === 'haas' || d === 'linuxcnc';

/** 그 체계에서 선반 사이클을 부르는 G인가(1.1처럼 적은 값) */
export function turnCode(g: number, dialect: NcDialect, system: NcLatheSystem | undefined): boolean {
  if (dialect === 'linuxcnc') return (g >= 70 && g < 73) || g === 76;
  if (system === 'C') return (g >= 72 && g <= 78) || g === 20 || g === 21 || g === 24;
  return (g >= 70 && g <= 76) || (system === 'B' ? g >= 77 && g <= 79 : g === 90 || g === 92 || g === 94);
}

/** 해석기가 사이클을 다 그리지 못했다는 말. 나머지(II형으로 그림 …)는 조심할 것으로 보인다 */
const SHORT = /그리지 않음|건너뛰|건너뜀|모자람|찾지 못|읽지 않음|멈춤|없음|없어 다듬질|0임|오류|옮기지 않음|그대로 그림|로 그림$|없이 그림/;
const CYCLE_SAYS = /^G(?:7\d(?:\.\d)?|9[024])\b/;

interface TurnAt {
  dialect: NcDialect;
  system: NcLatheSystem | undefined;
  /** 그 줄에 든 낱말 */
  letters: ReadonlySet<string>;
  comp: boolean;
  /** 첫 블록(길이 없는 것)을 이미 지난 코드 */
  setup: Set<number>;
  /** 그 줄에서 해석기가 한 말 */
  says: readonly string[];
}
/** 풀 수 없으면 그 까닭. 풀 수 있으면 조심할 말들 */
export function turnWhy(t: NcTurnStep, own: number, at: TurnAt): string | string[] {
  if (!turnable(at.dialect)) return TURN_OTHER;
  const says = at.says.filter((x) => CYCLE_SAYS.test(x));
  const short = says.find((x) => SHORT.test(x));
  if (short) return short;
  const finish = t.code === 700 && at.dialect !== 'linuxcnc';
  if (!own && !finish) {
    at.setup.add(t.code);
    return says;
  }
  if (!t.from) return FROM;
  if (at.comp && !finish) return COMP;
  const has = (l: string): boolean => [...l].some((c) => at.letters.has(c));
  if (at.dialect !== 'linuxcnc' && !at.setup.has(t.code) && ((t.code === 730 && !has('D')) || (t.code === 760 && !has('DK')))) return SETUP;
  if (at.dialect === 'linuxcnc') for (let i = 7; i < t.path.length; i += 6) if (t.path[i] === TURN_THREAD && t.path[i - 6] === TURN_THREAD) return TAPER;
  return says;
}

/**
 * 원호의 I와 K. 두 끝과 가운데를 저마다 반올림하면 시작과 끝의 반지름이 어긋나 컨트롤러가 알람을 내는 일이 있다: 이웃한 끝자리(아홉 가지) 가운데 두 반지름이 가장 가까운 것을 고른다.
 * d = 적은 두 끝의 차(반지름, Z), c = 시작에서 가운데까지, one = 적는 가장 작은 자리
 */
function centered(d: readonly [number, number], c: readonly [number, number], one: number, num: (v: number) => string): [i: string, k: string, moved: boolean] {
  let best: [string, string, boolean] = [num(c[0]), num(c[1]), false];
  let gap = Infinity;
  for (const i of [0, -1, 1])
    for (const k of [0, -1, 1]) {
      // 원호가 축에 맞게 시작하면(I나 K가 0) 그대로 둔다
      if ((i && Math.abs(c[0]) < one / 2) || (k && Math.abs(c[1]) < one / 2)) continue;
      const s: [string, string, boolean] = [num(c[0] + i * one), num(c[1] + k * one), !!(i || k)];
      const [a, b] = [Number(s[0]), Number(s[1])];
      const off = Math.abs(Math.hypot(a, b) - Math.hypot(d[0] - a, d[1] - b));
      if (off < gap - one / 1000) [best, gap] = [s, off];
    }
  return best;
}

/**
 * 간 길 → 줄들. num = 좌표를 적는 법, feed = 그 줄에 적힌 F(처음 깎는 줄에 붙인다), line = 이 줄이 낸 길만(다른 줄의 것은 뺀다).
 * 돌려주는 now = 끝난 뒤에 켜진 이동 방식(나사면 32), moved = 반지름을 맞추려고 원호의 가운데를 한 자리 옮긴 것이 있다
 */
export function turnBody(t: NcTurnStep, line: number, o: { num(v: number): string; digits: number; gap: string; feed: string | null; dialect: NcDialect; system: NcLatheSystem | undefined }): { body: string[]; now: number; threads: boolean; moved: boolean } {
  const { num, gap } = o;
  const body: string[] = [];
  let at: [string, string] = t.from ? [num(t.from[0]), num(t.from[1])] : ['', ''];
  let now = -1;
  let { feed } = o;
  let threads = false;
  let moved = false;
  const linux = o.dialect === 'linuxcnc';
  for (let q = 0; q < t.path.length; q += 6) {
    if (t.path[q] !== line) continue;
    const kind = t.path[q + 1]!;
    const to: [string, string] = [num(t.path[q + 2]!), num(t.path[q + 3]!)];
    const arc = kind === TURN_CW || kind === TURN_CCW;
    const words = [0, 1].filter((a) => arc || to[a] !== at[a]).map((a) => `${'XZ'[a]}${to[a]}`);
    const was = at;
    at = to;
    if (!words.length) continue;
    const g = kind === TURN_THREAD ? 32 : kind;
    const code = g === 32 && (linux || (o.system ?? 'A') !== 'A') ? 33 : g;
    if (arc) {
      const c = centered([(Number(to[0]) - Number(was[0])) * t.wide, Number(to[1]) - Number(was[1])], [t.path[q + 4]!, t.path[q + 5]!], 10 ** -o.digits, num);
      moved ||= c[2];
      for (const a of [0, 1] as const) if (Number(c[a]) || (a && !Number(c[0]))) words.push(`${'IK'[a]}${c[a]}`);
    }
    if (g === 32) {
      threads = true;
      if (linux) words.push(`K${num(t.path[q + 4]!)}`);
    }
    if (g !== TURN_RAPID && feed !== null) {
      words.push(feed);
      feed = null;
    }
    body.push(`${g !== now || arc ? `G${code}${gap}` : ''}${words.join(gap)}`);
    now = g;
  }
  return { body, now, threads, moved };
}

// ───────────────────────── Sinumerik(631차) ─────────────────────────

/** 이동으로 풀어 적는 사이클. CYCLE93은 날의 폭과 두 번째 날(D)을 기계가 들고 있어 폭을 넣었을 때만(632차 grooved), CYCLE92는 바꾼 회전수를, CYCLE98은 마디를 잇는 법을 기계가 정해 그대로 둔다 */
const WORD_TURNS: ReadonlySet<string> = new Set(['CYCLE94', 'CYCLE95', 'CYCLE96', 'CYCLE97']);
export const N_LEFT = (l: string): string => `사이클 ${l}은(는) 그대로 두었습니다. 날의 폭이나 회전수처럼 기계가 든 값으로 움직여, 앱이 그린 길을 적으면 다르게 깎입니다.`;
export const N_NOSE = '다듬질과 언더컷에는 사이클이 스스로 켜는 노즈 보정(G41 · G42)을 적었습니다. 공구 자료에 노즈 반지름과 날의 방향이 있어야 합니다.';
/** 632차: 날의 폭을 넣고 푼 CYCLE93 */
export const N_GROOVE = (tools: string): string => `CYCLE93은 두 날(D와 그다음 D) 대신 한 날로 적었습니다: ${tools}. 폭이 실제 날과 다르면 홈의 폭이 그만큼 달라집니다. 노즈 보정은 적지 않아, 비탈과 모따기와 둥근 귀에는 노즈만큼 살이 남습니다.`;
const WIDER = '넣은 날의 폭이 홈의 바닥이나 귀 사이보다 넓습니다.';
const RIDGE = (w: string): string => `자리와 자리 사이(${w})가 넣은 날의 폭보다 넓어 살이 남습니다. 사이클의 IDEP를 날의 폭보다 작게 적으십시오.`;
const EMPTY = '앱이 이 사이클의 길을 그리지 못했습니다.';

/** 풀 수 없으면 그 까닭, 그대로 두면 null, 풀 수 있으면 참 */
export function wordsWhy(t: NcTurnStep, says: readonly string[], wide = false): string | true | null {
  if (!WORD_TURNS.has(t.name!) && !(wide && t.name === 'CYCLE93')) return null;
  const short = says.find((x) => x.startsWith(t.name!) && (SHORT.test(x) || /파고들 수/.test(x)));
  if (short) return short;
  if (!t.path.length) return says.find((x) => x.startsWith(t.name!)) ?? EMPTY;
  return t.from ? true : FROM;
}

/** 간 길 → 줄들. num = 좌표를 적는 법, one = 적는 가장 작은 자리. 돌려주는 nose = 노즈 보정을 켰다, threads = 나사가 있다, moved = 원호의 가운데를 한 자리 옮겼다 */
export function wordsBody(t: NcTurnStep, num: (v: number) => string, one: number): { body: string[]; nose: boolean; threads: boolean; moved: boolean } {
  const body: string[] = [];
  const more = t.more!;
  let at: [string, string] = [num(t.from![0]), num(t.from![1])];
  let now = -1;
  let fed = t.feed!;
  const out = { body, nose: false, threads: false, moved: false };
  for (let q = 0, w = 0; q < t.path.length; q += 6, w += 3) {
    const kind = t.path[q + 1]!;
    const to: [string, string] = [num(t.path[q + 2]!), num(t.path[q + 3]!)];
    const [feed, comp, angle] = [more[w]!, more[w + 1]!, more[w + 2]!];
    if (kind === TURN_DWELL) {
      body.push(`G4 F${num(t.path[q + 2]!)}`);
      continue;
    }
    const arc = kind === TURN_CW || kind === TURN_CCW;
    const words = [0, 1].filter((a) => arc || to[a] !== at[a]).map((a) => `${'XZ'[a]}${to[a]}`);
    const was = at;
    at = to;
    if (!words.length && !comp) continue;
    if (arc) {
      const c = centered([(Number(to[0]) - Number(was[0])) * t.wide, Number(to[1]) - Number(was[1])], [t.path[q + 4]!, t.path[q + 5]!], one, num);
      out.moved ||= c[2];
      for (const a of [0, 1] as const) if (Number(c[a]) || (a && !Number(c[0]))) words.push(`${'IK'[a]}${c[a]}`);
    }
    if (kind === TURN_THREAD) {
      out.threads = true;
      words.push(`${t.path[q + 5] ? 'I' : 'K'}${num(t.path[q + 4]!)}`);
      if (angle) words.push(`SF=${num(angle)}`);
    } else if (kind !== TURN_RAPID && feed > 0 && Math.abs(feed - fed) > 1e-9) {
      words.push(`F${num(feed)}`);
      fed = feed;
    }
    if (comp > 40) out.nose = true;
    body.push([kind !== now || arc ? `G${kind === TURN_THREAD ? 33 : kind}` : '', comp ? `G${comp}` : '', ...words].filter(Boolean).join(' '));
    now = kind;
  }
  // 사이클이 끝나면 F는 앞의 것으로 돌아간다
  if (fed !== t.feed && t.feed! > 0) body.push(`F${num(t.feed!)}`);
  return out;
}

/**
 * 632차: CYCLE93의 길을 날 하나의 길로. 사이클은 두 벽을 날의 두 귀(D와 D + 1)로 깎고 해석기는 귀가 가는 윤곽을 그렸으므로, 적는 날의 귀에 맞게 이동마다 옮긴다(turn-setup.ts turnPoints가 깎기에 쓰는 것과 같은 자리).
 * shift(n) = 이 사이클의 n번째 이동이 끝나는 자리를 옮긴 만큼(축 axis, 프로그램의 값), lead = 자리에서 날의 작은 쪽 귀까지, wide = 날의 폭(축 axis의 값), spans = 자리와 벽마다의 [처음, 끝) 이동.
 * 끝에 사이클이 끝난 자리로 돌아오는 급속 하나를 더한다: 뒤의 줄이 한 축만 적어도 처음 프로그램과 같은 자리에서 간다.
 */
export function grooved(t: NcTurnStep, o: { axis: 0 | 2; shift(n: number): number; wide: number; low: number; high: number; spans: readonly (readonly [number, number])[]; num(v: number): string }): string | NcTurnStep {
  const col = o.axis ? 3 : 2;
  const deep = o.axis ? 2 : 3;
  const eps = 1e-6 * Math.max(1, o.wide);
  if (o.wide > o.high - o.low + eps) return WIDER;
  const path = t.path.slice();
  /** 이동 → 길의 자리(머무름은 이동이 아니다) */
  const at: number[] = [];
  for (let q = 0; q < path.length; q += 6) if (path[q + 1] !== TURN_DWELL) at.push(q);
  const end = (n: number, c: number): number => (n < 0 ? t.from![c === 2 ? 0 : 1] : t.path[at[n]! + c]!);
  let was = 0;
  for (const [n, q] of at.entries()) {
    const by = o.shift(n);
    const arc = path[q + 1] === TURN_CW || path[q + 1] === TURN_CCW;
    // 바닥을 따라가다 건너편 벽에서 멈추는 것은 괜찮지만, 원호나 비탈이 거기 걸리면 모양이 달라진다
    if (path[q + 1] !== TURN_RAPID && Math.abs(by - was) > eps && (arc || Math.abs(end(n, deep) - end(n - 1, deep)) > eps)) return WIDER;
    path[q + col] = path[q + col]! + by;
    was = by;
  }
  // 곧장 들어간 자리마다 날이 덮는 데를 이어 붙여, 남는 살이 없는지
  const spots: number[] = [];
  for (const [a, b] of o.spans) {
    let [spot, pure] = [NaN, true];
    for (let n = a; n < b; n++) {
      if (path[at[n]! + 1] === TURN_RAPID) continue;
      if (Math.abs(end(n, col) - end(n - 1, col)) > eps || path[at[n]! + 1] !== 1) pure = false;
      spot = path[at[n]! + col]!;
    }
    if (pure && !Number.isNaN(spot)) spots.push(spot);
  }
  spots.sort((a, b) => a - b);
  const most = spots.reduce((g, v, i) => (i ? Math.max(g, v - spots[i - 1]!) : 0), 0);
  if (most > o.wide + 1e-3 * o.wide) return RIDGE(o.num(most));
  const last = t.path.slice(-6);
  return { ...t, path: [...path, last[0]!, TURN_RAPID, end(at.length - 1, 2), end(at.length - 1, 3), 0, 0], more: [...t.more!, 0, 0, 0] };
}
