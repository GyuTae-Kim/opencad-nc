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
 * 짓지 않는 것: 보정을 켠 채 부른 사이클(G71은 보정을 듣지 않는데 풀어 적은 G1은 듣는다), 부른 자리를 모르는 사이클, 절입을 기계의 매개변수에서 읽는 사이클, 해석기가 다 그리지 못했다고 말한 사이클.
 */
import type { NcDialect, NcLatheSystem } from './model';
import { TURN_CCW, TURN_CW, TURN_RAPID, TURN_THREAD, type NcTurnStep } from './steps';

export const TURN_OTHER = '이 컨트롤러의 선반 사이클은 펼치지 않습니다. Fanuc · Haas · LinuxCNC만 됩니다.';
export const NEED_TURN = 'G70 ~ G73은 윤곽의 줄 번호를 가리켜, 부르기나 변수만 펼칠 수 없습니다. 「선반 사이클」도 함께 고르십시오.';
export const TURN_VALUES = '사이클의 값을 변수로 적은 줄입니다. 소수점이 있고 없음에 따라 뜻이 달라져 값만 바꿔 적을 수 없습니다. 「선반 사이클」도 함께 고르십시오.';
const COMP = '노즈 보정(G41 · G42)을 켠 채로 부르는 사이클입니다. 사이클 안에서 보정이 듣는지가 컨트롤러마다 달라 이동으로 풀지 않습니다. 사이클 앞에서 G40으로 끄십시오.';
const FROM = '사이클을 부르기 앞에 X와 Z를 적은 적이 없습니다. 어디서부터 깎는지 알 수 없습니다.';
const SETUP = '절입과 횟수를 적은 첫 블록이 없습니다. 기계의 매개변수에 든 값으로 깎으므로 앱이 알 수 없습니다.';
const TAPER = '나사의 끝 테이퍼(E · L)는 G33을 이어 적어야 합니다. 이은 줄에서 LinuxCNC가 주축을 다시 기다리는지 확인하지 못해 풀지 않습니다.';
export const N_TURN = '사이클 안에서 물러나는 길과 절입의 수는 기계의 매개변수에 따라 조금 다릅니다. 앱이 3D에 그린 길 그대로 적었습니다.';
export const N_THREAD = '나사는 주축과 맞물리는 G32 · G33으로 적었습니다. 산이 맞으려면 모든 절입을 같은 회전수로 깎아야 합니다.';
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
