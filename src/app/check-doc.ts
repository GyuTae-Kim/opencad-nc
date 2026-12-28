/**
 * 643차: 돌리기 전 확인 한 장의 답 하나의 꼴과, 사람이 기계에서 확인할 것을 프로그램에서 뽑는 셈(순수 함수 — 화면은 check-ui.ts, 갈래마다의 답은 저마다의 화면 조각이 제 셈에서 낸다).
 *
 * 답은 넷이다. **보지 않은 것을 괜찮은 것처럼 적지 않는다**:
 *
 * | 답 | 언제 |
 * |---|---|
 * | hit | 걸린 것이 하나라도 있다(보지 못한 것이 함께 있으면 그것도 적는다) |
 * | clear | 보아야 할 것을 모두 보았고 걸린 것이 없다 |
 * | part | 본 데서는 걸린 것이 없지만 보지 못한 것이 있다 |
 * | blind | 하나도 보지 않았다(값이 없거나, 앱이 보지 않는 것이거나, 아직 깎아 보지 않았다) |
 * | none | 이 프로그램에는 없다 |
 *
 * part와 blind는 같은 갈래다: 화면은 둘 다 「보지 않음」으로 적고, part만 본 데까지의 답을 덧붙인다.
 */
import { BREAK_ROW, BREAK_STOP, FLAG_MACHINE_EST, FLAG_START_EST, MOVE_RAPID, carried } from '../model';
import { sourceLine } from '../text';
import type { Mixed } from './filetext';
import { fmtInt } from './format';
import type { NcPayload } from './protocol';

export type CheckState = 'hit' | 'clear' | 'part' | 'blind' | 'none';
export const CHECKS = ['warn', 'seat', 'reach', 'touch', 'fixture', 'length', 'holes', 'tap', 'comp', 'cond', 'power', 'port'] as const;
export type CheckKey = (typeof CHECKS)[number];
export interface CheckLine {
  key: CheckKey;
  state: CheckState;
  /** 걸린 곳의 수 */
  count: number;
  /** 무엇을 어떤 값으로 보았나 */
  seen: Mixed[];
  /** 가장 나쁜 것과 그 줄(모르면 -1) */
  worst: { line: number; text: Mixed } | null;
  /** 보지 못한 것과, 무엇을 넣으면 되는지 */
  gaps: Mixed[];
}
/** looked = 본 것이 하나라도 있나, there = 이 프로그램에 볼 것이 있나 */
export function lineOf(key: CheckKey, a: { there?: boolean; looked: boolean; count: number; seen: Mixed[]; worst?: CheckLine['worst']; gaps: Mixed[] }): CheckLine {
  const { there = true, looked, count, seen, worst = null, gaps } = a;
  const state: CheckState = !there ? 'none' : count ? 'hit' : !looked ? 'blind' : gaps.length ? 'part' : 'clear';
  return { key, state, count: there ? count : 0, seen: there && state !== 'blind' ? seen : [], worst: there && count ? worst : null, gaps: there ? gaps : [] };
}
/** 끝까지 읽지 못한 글이면 그것을 모든 갈래에 적는다: 뒤의 이동은 어느 셈에도 들지 않았다 */
export function unreadGaps(nc: Pick<NcPayload, 'notices'>): Mixed[] {
  return nc.notices.flatMap((n): Mixed[] => (n.kind === 'cut' && n.cut ? [[`줄 ${fmtInt(n.cut.line + 1)}에서 이동의 수가 한도에 닿아 읽기를 멈췄습니다. 그 뒤는 보지 않았습니다.`]] : n.kind === 'missing-program' ? [['찾지 못한 부프로그램이 있습니다. 거기서 가는 길은 보지 않았습니다. 정보 탭에서 그 파일을 더하십시오.']] : []));
}
/** 갈래의 답에 읽지 못한 것을 더한다: 걸린 것이 없다고 했으면 「보지 못한 것이 있음」이 된다 */
export const withUnread = (x: CheckLine, unread: Mixed[]): CheckLine => (!unread.length || x.key === 'warn' || x.key === 'port' ? x : { ...x, state: x.state === 'clear' ? 'part' : x.state === 'none' ? 'blind' : x.state, gaps: [...x.gaps, ...unread] });

// ───────────────────────── 사람이 확인할 것 ─────────────────────────

/** 공구 하나: 기계의 보정 화면에서 확인할 칸과, 처음 급속으로 가는 자리 */
interface ToolAsk {
  tool: number;
  /** 프로그램이 부르는 길이 · 반경 보정의 번호와 그 줄 */
  h: { n: number; line: number }[];
  d: { n: number; line: number }[];
  /** 이 공구로 바꾼 뒤 처음 적은 높이의 자리와 그 줄(선반은 처음 급속으로 가는 자리). 부프로그램에서 부르는 등 어느 줄인지 모르면 null */
  first: { at: [number, number, number]; line: number } | null;
  /** 이 공구의 첫 이동의 줄 */
  line: number;
}
const bare = (nc: Pick<NcPayload, 'source'>, l: number): string => sourceLine(nc.source, l).replace(/\([^)]*\)?|;.*/g, ' ');
/** 줄 l에서 위로 from까지(많아야 스무 줄) 그런 글을 마지막으로 적은 줄. 없으면 -1 */
function back(nc: Pick<NcPayload, 'source'>, l: number, from: number, is: (text: string) => boolean): number {
  for (let k = l; k >= Math.max(0, l - 20, from); k--) if (is(bare(nc, k))) return k;
  return -1;
}
/** 줄 l이나 그 앞에서 낱말들 가운데 하나(H1 · H01 · G54)를 적은 줄. 찾지 못하면 l */
export function wordLine(nc: Pick<NcPayload, 'source'>, l: number, ...words: string[]): number {
  const at = back(nc, l, 0, (text) => {
    const t = text.toUpperCase().replace(/\s/g, '');
    return words.some((w) => {
      for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) if (!/[A-Z]/.test(t[i - 1] ?? '') && !/[\d.]/.test(t[i + w.length] ?? '')) return true;
      return false;
    });
  });
  return at < 0 ? l : at;
}
const Z_WORD = /(?:^|[^A-Z])Z\s*[-+=.\d]/i;
export function toolAsks(nc: Pick<NcPayload, 'moves' | 'lathe' | 'source'>): ToolAsk[] {
  const { moves: m } = nc;
  const by = new Map<number, ToolAsk>();
  let was = NaN;
  let t!: ToolAsk;
  /** 처음 부르는 번호면 적는다. 부르는 줄은 이동의 줄이나 그 앞이다(첫 자리는 이동이 되지 않는다) */
  const add = (list: ToolAsk['h'], word: string, n: number, line: number): void => {
    if (n < 0 || list.some((x) => x.n === n)) return;
    list.push({ n, line: wordLine(nc, line, `${word}${n}`, `${word}0${n}`, `${word}00${n}`) });
  };
  /** 이 공구의 이동이 시작하는 번호 */
  let call = 0;
  for (let i = 0; i < m.count; i++) {
    const n = m.tool[i]!;
    if (n !== was) {
      was = n;
      call = i;
      t = by.get(n) ?? { tool: n, h: [], d: [], first: null, line: m.line[i]! };
      by.set(n, t);
    }
    if (!carried(m, i)) add(t.h, 'H', m.hNum[i]!, m.line[i]!);
    add(t.d, 'D', m.dNum[i]!, m.line[i]!);
    if (t.first) continue;
    const est = m.flags[i]! & (FLAG_MACHINE_EST | FLAG_START_EST);
    // 기계 좌표로 가거나 그 높이에 머무는 것은 자리를 모르고, 옆으로만 가는 급속은 이 공구의 높이가 아직 정해지지 않은 것일 수 있다
    if (est === FLAG_MACHINE_EST || (!nc.lathe && carried(m, i))) continue;
    const spot = (k: number): [number, number, number] => [m.points[i * 3 + k]!, m.points[i * 3 + k + 1]!, m.points[i * 3 + k + 2]!];
    const line = m.line[i]!;
    // 앞 공구가 물러난 높이와 같은 높이(G43 H2 Z50.)나 프로그램의 첫 자리는 이동이 되지 않는다: 바꾼 뒤에 Z를 적은 줄이 앞에 있으면, 이 이동이 떠나는 자리가 그 높이다
    const from = call ? m.line[call - 1]! : -1;
    if (from >= line) continue;
    const told = est ? -1 : back(nc, line - 1, from + 1, (x) => Z_WORD.test(x));
    if (told >= 0) t.first = { at: spot(0), line: told };
    else if (m.kind[i] === MOVE_RAPID) t.first = { at: spot(3), line };
  }
  return [...by.values()];
}

/** 멈춤과 건너뛸 수 있는 줄(0부터, 글의 차례) */
interface Stops {
  /** 늘 멈추는 줄(M0 · STOP) */
  stop: number[];
  /** 옵션 스톱(M1) */
  optional: number[];
  /** 「/」로 시작하는 줄 */
  skip: number[];
}
const M1 = /(?:^|[^A-Z])M\s*0*1(?!\d)/i;
export function stopsOf(nc: Pick<NcPayload, 'source' | 'breaks' | 'kind'>): Stops {
  const out: Stops = { stop: [], optional: [], skip: [] };
  const at = nc.breaks?.at ?? [];
  const lines = new Set<number>();
  for (let k = 0; k < at.length; k += BREAK_ROW) if (at[k] === BREAK_STOP) lines.add(at[k + 1]!);
  for (const l of [...lines].sort((a, b) => a - b)) out[M1.test(bare(nc, l)) ? 'optional' : 'stop'].push(l);
  const { bytes, lineStart, lineCount } = nc.source;
  for (let l = 0; l < lineCount; l++) {
    let i = lineStart[l]!;
    const end = lineStart[l + 1]!;
    // 해석기가 건너뛰는 줄과 같다: 줄의 맨 앞, Heidenhain은 줄 번호 뒤에서도
    while (i < end && (bytes[i] === 32 || bytes[i] === 9 || (nc.kind === 'heidenhain' && bytes[i]! >= 48 && bytes[i]! <= 57))) i++;
    if (i < end && bytes[i] === 47) out.skip.push(l);
  }
  return out;
}
