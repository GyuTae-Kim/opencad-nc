/**
 * 625차: 서로 다른 프로그램을 한 파일로 합친다(순수 셈 — 화면은 src/app/join-ui.ts). 부품의 자리를 옮기고 돌리는 것은 앞 단계(src/place.ts)가 하고, 여기서는 좌표를 고치지 않는다.
 *
 * - **번호**(numbersOf): 뒤 프로그램의 T가 앞의 것과 부딪치면 빈 번호로 옮기고 H와 D도 따라간다. 같은 공구로 볼지는 사용자가 고른 것(ask.same)만 따른다. 같은 공구로 골랐어도 D는 따로 둔다:
 *   한쪽은 반지름 전체를, 다른 쪽은 마모만 넣는 프로그램일 수 있다. LinuxCNC와 Mach3은 H와 D가 공구 표의 공구 번호라 공구를 따라간다.
 * - **차례**(orderOf): 공구를 부르는 자리에서 나눈 토막을, 한 부품 안의 앞뒤를 지키며 교환이 가장 적은 차례로 늘어놓는다. 깎는 자리가 겹치는 프로그램(황삭 파일과 정삭 파일)은 적은 차례대로만 잇는다.
 * - **이음**(seam): 토막이 처음 이어져 있던 것이 아니면 공구 축을 기계 끝까지 물리고, 그 토막이 처음에 있던 상태(G90 · 평면 · 단위 · 보정 · 이송 방식 · 좌표계 · 주축 · 절삭유 · F)를 모두 다시 적는다.
 * - **다시 읽어 견주기**: 지은 파일의 이동 하나하나가 그 부품의 처음 이동과 같은지는 place.ts samePlaced가 본다(토막마다 제 프로그램과 번호의 짝을 준다).
 *
 * 짐작하지 않는다: 원점을 G92로 잡거나 G10으로 값을 적는 프로그램, 변수로 갈라지는 프로그램, 보정이나 G68을 켠 채 끝나는 프로그램은 까닭을 말하고 짓지 않는다.
 *
 * 일의 양: 줄 수의 합 + 이동 수 × 프로그램 수(지나는 자리). 차례 찾기는 볼 자리의 수(MOST_ORDERS)까지만 모두 따지고, 넘으면 어림한 차례를 쓰고 그렇게 말한다.
 */
import { editBase, editedBytes, type Piece } from './edit';
import { FLAG_MACHINE, FLAG_MACHINE_EST, FLAG_START_EST, FLAG_TOOL_LENGTH, MOVE_DRILL, MOVE_RAPID, type NcDialect } from './model';
import type { Again } from './again';
import { AGAIN_DIFFERS, NO_OWN_FEED, NO_OWN_PLACE, NO_OWN_SPEED, N_OPENED, N_STAYS, Rely, opened } from './opening';
import { NO_END, SAME, SKIP, STEP, Stop, Walker, borrowsFeed, changesOf, commentsIn, digitsOf, gsOf, has, isWcs, moving, parks, prelude, readRow, start, stop, writeNum, type At, type Change, type Chunk, type PlaceDoc, type PlaceRow, type Row, type Side, type Word } from './place';
import { callOf, type Why } from './restart';
import { sourceLine } from './text';
import { heiLine, sieLine } from './words';

export interface JoinPart {
  doc: PlaceDoc;
  bytes: Uint8Array;
  /** 깎는 자리(공구 반지름까지, 부품을 놓은 자리에서)와 윗면. 모르면 null */
  box: JoinBox | null;
}
export interface JoinBox {
  min: readonly [number, number];
  max: readonly [number, number];
  top: number;
}
export interface JoinAsk {
  /** 공구마다 모아서 · 부품마다 끝까지 */
  order: 'tool' | 'part';
  /** 프로그램마다의 작업 좌표계. null = 처음 프로그램의 것(좌표를 옮겨 적었다). 처음 프로그램의 것은 보지 않는다 */
  wcs: readonly (string | null)[];
  /** 같은 공구로 고른 것: 「프로그램:T」 → 앞 프로그램의 「프로그램:T」 */
  same: ReadonlyMap<string, string>;
  /** 644차: 앞의 그 프로그램과 같은 프로그램이다(다른 자리에 한 벌 더). 번호를 모두 함께 쓴다 — D도 같은 뜻이다 */
  twin?: readonly (number | null)[];
  /** 644차: 공구를 바꾸지 않고 자리를 건너갈 때의 높이(처음 프로그램의 좌표)와, 프로그램마다 원점이 처음 원점보다 높은 만큼. 없으면 늘 기계 끝까지 물린다 */
  over?: { z: number; rise: readonly number[] } | null;
  /** 644차: 파일의 처음에 적을 주석(자리마다의 원점) */
  seats?: readonly string[];
}
/** 프로그램 하나에서 번호가 어디로 가는가 */
export interface JoinMap {
  t: Map<number, number>;
  h: Map<number, number>;
  d: Map<number, number>;
  /** 작업 좌표계의 이름 */
  wcs: Map<string, string>;
}
export interface Joined {
  bytes: Uint8Array<ArrayBuffer>;
  /** 고치거나 더한 줄. copy = 몇째 프로그램의 것인가 */
  rows: PlaceRow[];
  /** 새 줄 → 이은 처음 줄(starts[k] + 줄, 더한 줄은 -1) */
  source: Int32Array;
  starts: number[];
  chunks: Chunk[];
  notes: (Why & { part?: number })[];
  maps: JoinMap[];
  /** 프로그램마다, 공구가 부르는 H와 D(처음 번호) */
  regs: ReadonlyMap<number, { h: number[]; d: number[] }>[];
  /** 토막의 차례: [프로그램, 새 T, 공구를 바꾸는가] */
  order: { part: number; tool: number; swap: boolean; /** 628차: 이름으로 부르는 공구도 있는 컨트롤러에서 부르는 글 */ name?: string }[];
  /** 공구를 바꾸는 수: 따로 돌릴 때와 합친 것 */
  swaps: [number, number];
  /** 626차: 새 파일이 도는 공구 교환(줄은 source의 것) */
  changes: Change[];
  digits: number;
  /** 644차: 정한 높이로 건너간 수와, 공구를 바꾸지 않는데도 기계 끝까지 물린 데(몇째 프로그램으로 갈 때, 까닭) */
  low?: { done: number; stops: number; high: { part: number; line: number; text: string }[] };
  /** 628차: Sinumerik · Heidenhain(src/join-words.ts) — 프로그램마다 공구를 부르는 글과, 프리셋이 가는 데 */
  words?: { called: ReadonlyMap<number, string>[]; /** 일부러 뺀 줄(이은 줄 번호) */ gone: ReadonlySet<number>; presets: { first: string; to: ReadonlyMap<string, string> }[] };
}
export type JoinWhy = Why & { part: number };
export type JoinResult = { ok: true; made: Joined } | { ok: false; whys: JoinWhy[] };

// ───────────────────────── 까닭 ─────────────────────────

const LATHE = '선반 프로그램입니다. 선반 프로그램끼리만 합칩니다.';
const DIALECT = '이 컨트롤러의 프로그램은 합치지 않습니다. Fanuc · Haas · LinuxCNC · Mach3 · Sinumerik · Heidenhain의 밀링 프로그램만 됩니다.';
export const OTHER = '컨트롤러가 처음 프로그램과 다릅니다. 같은 코드도 다르게 읽으므로 합치지 않습니다.';
export const UNITS = '단위(inch · mm)가 처음 프로그램과 다릅니다. 합치지 않습니다.';
const G92 = 'G92로 원점을 잡습니다. 합치면 공구가 다른 자리에서 오므로 원점도 달라집니다.';
const G10 = 'G10으로 원점이나 보정 값을 적습니다. 다른 프로그램의 값을 덮을 수 있습니다.';
export const NO_TOOL = '공구를 부르는 줄(T와 M6)이 없습니다. 앞 프로그램의 공구로 깎게 됩니다.';
const NO_NUMBER = '이 M6에 부를 공구의 번호가 없습니다.';
export const EMPTY = 'T0으로 주축을 비운 뒤에도 움직입니다.';
const BY_T = '한쪽은 M6으로, 다른 쪽은 T만으로 공구를 바꿉니다. 합치면 T만 적은 줄이 공구를 바꾸지 않습니다.';
export const LEFT = (c: string): string => `${c}을(를) 켠 채로 공구를 바꾸거나 끝납니다. 끄는 줄을 넣은 뒤에 합치십시오.`;
export const COMP = '반경 보정을 켠 채로 공구를 바꾸거나 끝납니다. G40을 넣은 뒤에 합치십시오.';
const TWO_H = (c: string): string => `공구 둘이 ${c}을(를) 함께 써서, 그 가운데 하나만 다른 프로그램의 공구와 같다고 할 수 없습니다.`;
const MACRO = '매크로에 T · H · D나 좌표계의 번호를 넘깁니다. 번호가 바뀌면 매크로가 다르게 움직일 수 있습니다.';
const EXTERNAL = (n: string): string => `부프로그램 ${n}을(를) 이 파일에서 찾지 못했습니다. 그 안에서 공구나 좌표계를 바꾸는지 알 수 없습니다.`;
export const MANY_WCS = '작업 좌표계를 여럿 쓰는 프로그램은 좌표를 옮겨 합치지 않습니다. 「작업 좌표계」를 고르십시오.';
export const WCS_FULL = '남은 작업 좌표계가 모자랍니다.';
export const WCS_TAKEN = (w: string): string => `다른 프로그램이 이미 ${w}을(를) 씁니다. 다른 좌표계를 고르십시오.`;
export const SAME_TWICE = '한 프로그램의 두 공구를 한 공구로 고를 수 없습니다.';
export const NUMBER_VAR = '공구나 보정, 좌표계의 번호를 변수나 식으로 적었습니다. 새 번호로 고칠 수 없습니다.';
export const SUB_TOOL = '부프로그램 안에서 공구를 바꿔, 공구마다 모을 수 없습니다. 「부품마다 끝까지」를 고르십시오.';
const SUB_ONLY = '부프로그램 안에서만 공구를 바꿔, 어디서 이어야 할지 정할 수 없습니다.';
export const ONE = '합칠 프로그램을 하나 더 넣으십시오.';
const LOW_ENTRY = '공구를 부른 뒤 Z를 적기 앞에 X와 Y의 절대 좌표로 급속으로 가지 않습니다.';
const N_SLANT = '공구를 부른 뒤 X · Y와 Z를 한 줄에 적었습니다. 앞 부품이 끝난 자리의 위에서 비스듬히 내려오므로, 사이에 높은 고정구가 있으면 X · Y로 먼저 가는 줄과 Z로 내려가는 줄을 나누십시오.';
const LOW_LENGTH = '앞에서 켠 길이 보정(H)을 그대로 이어 쓰는지 알 수 없습니다.';
const LOW_LEAVE = '앞 프로그램이 이 높이로 물러날 수 있는 상태로 끝나지 않습니다.';

const N_SAME_D = (list: string): string => `같은 공구로 골랐어도 D는 따로 둡니다(${list}). 한쪽은 반지름 전체를, 다른 쪽은 마모만 넣는 프로그램일 수 있습니다. 저마다 값을 넣으십시오.`;
const N_TABLE = (list: string): string => `공구 표에 새 번호를 넣으십시오: ${list}`;
export const N_STAGED = '다음 공구를 미리 부르던 T는 새 차례에 맞게 다시 적거나 뺐습니다.';
const N_HELD = (list: string): string => `앞 공구가 멈춘 자리를 이어받던 공구는 그 자리를 적어 넣었습니다: ${list}`;
export const N_STOP = 'M0에서 멈춥니다. 여기서 부품을 다시 물리면 함께 물린 다른 부품도 움직입니다.';
export const N_LABEL = '줄 번호(N)가 다른 프로그램과 겹칩니다. 기계에서 N으로 줄을 찾을 때 앞의 것이 나옵니다.';
export const N_CHAINED = '깎는 자리가 겹치는 프로그램이 있어, 그 프로그램들은 적은 차례대로 끝까지 깎습니다.';
export const N_GREEDY = '프로그램이 많아 모든 차례를 따져 보지는 못했습니다. 교환이 더 적은 차례가 있을 수 있습니다.';
export const N_LEFT_ON = (c: string): string => `앞 프로그램이 켠 ${c}이(가) 뒤 프로그램에도 남습니다. 홀로 돌릴 때와 같은지 확인하십시오.`;
const N_MM = '단위 코드(G20 · G21)가 없는 프로그램입니다. 정보 탭의 해석 설정대로 mm로 읽어 G21을 적었습니다.';
const N_INCH = '단위 코드(G20 · G21)가 없는 프로그램입니다. 정보 탭의 해석 설정대로 inch로 읽어 G20을 적었습니다.';
const N_NO_LENGTH = '공구 길이 보정(G43)을 켜지 않고 깎는 프로그램입니다. 길이 보정을 쓰는 프로그램과 함께 두면, 이 공구의 끝은 작업 좌표계의 Z만으로 정해집니다.';
export const N_CHARS = '주석의 글자 부호화가 처음 프로그램과 달라, 적을 수 없는 글자는 ?로 적었습니다.';

// ───────────────────────── 차례 ─────────────────────────

const MOST_ORDERS = 120_000;
/**
 * 공구를 바꾸는 수가 가장 적은 차례. seqs[p] = 줄 p가 차례로 부르는 공구. 돌려주는 것은 [줄, 토막]의 차례.
 * 지금 공구를 이어 쓸 수 있는 토막은 바로 가져오는 것이 늘 가장 좋으므로, 자리는 「줄마다 몇째까지 했나」뿐이고 고를 것은 다음 공구뿐이다(가장 짧은 길 찾기, 남은 수의 아래 한도로 먼저 볼 것을 고른다)
 */
export function* orderOf(seqs: readonly (readonly number[])[], most = MOST_ORDERS): Generator<void, { list: [number, number][]; exact: boolean }> {
  interface Node {
    pos: number[];
    from: Node | null;
    tool: number;
    cost: number;
  }
  const take = (pos: readonly number[], tool: number): number[] => pos.map((k, p) => {
    while (seqs[p]![k] === tool) k++;
    return k;
  });
  const left = (pos: readonly number[]): number => {
    const kinds = new Set<number>();
    let most = 0;
    pos.forEach((k, p) => {
      let n = 0;
      for (let i = k; i < seqs[p]!.length; i++) {
        kinds.add(seqs[p]![i]!);
        if (i === k || seqs[p]![i] !== seqs[p]![i - 1]) n++;
      }
      most = Math.max(most, n);
    });
    return Math.max(most, kinds.size);
  };
  const heads = (pos: readonly number[]): number[] => [...new Set(pos.flatMap((k, p) => (k < seqs[p]!.length ? [seqs[p]![k]!] : [])))];
  const root: Node = { pos: seqs.map(() => 0), from: null, tool: NaN, cost: 0 };
  const rows: Node[][] = [];
  const put = (n: Node): void => void (rows[n.cost + left(n.pos)] ??= []).push(n);
  put(root);
  const seen = new Set<string>();
  let last: Node | null = null;
  let steps = 0;
  search: for (let f = 0; f < rows.length; f++) {
    const row = rows[f];
    // 같은 줄에서는 나중 것(더 나아간 것)부터
    while (row?.length) {
      const n = row.pop()!;
      const key = n.pos.join();
      if (seen.has(key)) continue;
      seen.add(key);
      const next = heads(n.pos);
      if (!next.length) {
        last = n;
        break search;
      }
      if (++steps % STEP === 0) yield;
      if (steps > most) break search;
      for (const tool of next.reverse()) put({ pos: take(n.pos, tool), from: n, tool, cost: n.cost + 1 });
    }
  }
  const exact = !!last;
  if (!last) {
    // 뒤에서 또 쓸 공구는 미루고, 같으면 가장 많이 남은 줄의 것을
    let at = root;
    for (let next = heads(at.pos); next.length; next = heads(at.pos)) {
      const { pos } = at;
      const score = (t: number): number => {
        const later = seqs.filter((s, p) => s[pos[p]!] !== t && s.indexOf(t, pos[p]!) > 0).length;
        return later * 1e6 - seqs.reduce((n, s, p) => Math.max(n, s[pos[p]!] === t ? s.length - pos[p]! : 0), 0);
      };
      const tool = next.reduce((a, b) => (score(b) < score(a) ? b : a));
      at = { pos: take(pos, tool), from: at, tool, cost: at.cost + 1 };
    }
    last = at;
  }
  const path: Node[] = [];
  for (let n: Node | null = last; n?.from; n = n.from) path.push(n);
  const list: [number, number][] = [];
  let ran = -1;
  for (const n of path.reverse()) {
    const mine = n.pos.flatMap((to, p) => (to > n.from!.pos[p]! ? [p] : []));
    // 방금 깎던 줄이 이 공구로도 깎으면 그것부터: 부품을 건너가지 않고 처음에 이어져 있던 대로 간다
    for (const p of mine.includes(ran) ? [ran, ...mine.filter((q) => q !== ran)] : mine) {
      for (let k = n.from!.pos[p]!; k < n.pos[p]!; k++) list.push([p, k]);
      ran = p;
    }
  }
  return { list, exact };
}

// ───────────────────────── 프로그램 읽기 ─────────────────────────

/** 공구를 부르는 자리에서 나눈 토막 [from, to)와 그 이동 [move, last). call = 공구를 바꾸는 줄 */
interface Seg {
  from: number;
  to: number;
  call: number;
  tool: number;
  move: number;
  last: number;
  was: At;
  now: At;
  /** 630차: 앞 공구가 멈춘 자리에 기대는 데와, 그 자리(이 프로그램에서 적은 좌표를 알 때만) */
  lean: Lean | null;
  held: [number, number] | null;
  /** 644차: 끝에서 공구를 물리고 멈추는 줄들의 처음(없으면 to)과, 거기에 들어설 때의 상태와 그 앞의 이동 */
  rest: number;
  calm: At;
  stay: number;
}
interface Read {
  part: number;
  doc: PlaceDoc;
  w: Walker;
  segs: Seg[];
  /** 공구 → 그 공구로 쓴 H와 D(나온 차례) */
  tools: Map<number, { h: number[]; d: number[] }>;
  /** 부프로그램 안의 공구 교환 */
  inner: Change[];
  /** 공구 둘 넘게 함께 쓰는 번호(「H1」)와 그 줄 */
  both: Map<string, number>;
  wcs: string[];
  /** 부르는 부프로그램의 번호(이 파일에 있는 것) */
  subs: Set<number>;
  labels: Set<number>;
  numbers: Set<number>;
  m6: boolean;
  /** 630차: 적기 앞에 쓰는 갈래와 적은 코드들 */
  rely: Rely;
}
const table = (d: NcDialect): boolean => d === 'linuxcnc' || d === 'mach3';
const family = (d: NcDialect): NcDialect => (d === 'iso' ? 'fanuc' : d);
const word = (r: Row, c: string): Word | undefined => r.words.find((x) => x.c === c && !x.comma);
const ms = (r: Row): number[] => r.words.flatMap((w) => (w.c === 'M' && w.v !== null ? [w.v] : []));
const macro = (r: Row): boolean => gsOf(r).some((g) => g === 65 || g === 66 || g === 66.1);
/** 켠 채 두어도 말없이 지나가는 것들(정밀 제어) */
const TUNING = [[5.1, 'G5.1'], [8, 'G8'], [61, 'G61'], [61.1, 'G61.1'], [62, 'G62'], [64, 'G64'], [187, 'G187'], [103, 'G103']] as const;

/** 630차: 좌표를 바꾸는 코드(켜는 것과 끄는 것) → 끄는 줄. 그 줄이 갈래의 이름이다. 거울은 적은 축만 꺼진다(Haas의 축 없는 G100은 아무것도 하지 않는다 — 533차) */
const FRAME: Record<number, string> = {};
for (const [off, ...codes] of [['G69', 68, 69, 68.2, 68.3, 68.4], ['G50', 50, 51], ['G50.1 X0. Y0. Z0.', 50.1, 51.1], ['G15', 15, 16], ['G100 X0. Y0. Z0.', 100, 101], ['G269', 268, 269], ['G52 X0. Y0. Z0.', 52]] as const) for (const g of codes) FRAME[g] = off;
const FRAME_ENDS = new Set([69, 50, 50.1, 15, 100, 269]);
const FRAMES = [...new Set(Object.values(FRAME))];
/** 630차: 한 줄이 적은 모달 */
function said(rely: Rely, row: Row, wcs: string, gs = gsOf(row)): void {
  const say = (group: string, code: string): void => rely.say(group, code, row.skip);
  for (const g of gs) {
    const code = `G${g}`;
    if (g <= 3 || g === 33) [say('motion', code), say('cycle', 'G80')];
    else if (g >= 17 && g <= 19) say('plane', code);
    else if (g === 20 || g === 21) say('unit', code);
    else if (g >= 40 && g < 43) say('comp', code);
    else if ((g >= 43 && g < 45) || g === 49) say('long', code);
    else if (g === 90 || g === 91) say('abs', code);
    else if (g === 90.1 || g === 91.1) say('arc', code);
    else if (g >= 93 && g <= 95) say('per', code);
    else if (g === 98 || g === 99) say('ret', code);
    else if (g >= 73 && g <= 89) say('cycle', code);
    else if (isWcs(g)) say('wcs', wcs);
    if (FRAME[g]) say(FRAME[g]!, (g === 52 ? row.words.every((w) => !'XYZ'.includes(w.c) || w.v === 0) : FRAME_ENDS.has(g)) ? FRAME[g]! : 'on');
  }
  if (has(row, 'F') && !gs.includes(4)) say('feed', 'F');
  if (has(row, 'S')) say('speed', 'S');
}
/** 630차: 그 줄이 쓰는 갈래. s = 그 줄을 지난 뒤의 상태 */
function uses(rely: Rely, row: Row, line: number, s: At, gs: readonly number[]): void {
  const [x, y, z] = [has(row, 'X'), has(row, 'Y'), has(row, 'Z')];
  // 좌표만 적은 줄이 이어지면 앞줄과 쓰는 것이 같다
  const kind = gs.length ? '' : `${+(x || y)}${+z}${s.motion}${s.cycle}${row.words.length > +x + +y + +z}`;
  if (kind.endsWith('false') && kind === rely.kind) return;
  rely.kind = kind;
  if (ms(row).some((m) => m === 3 || m === 4)) rely.use(line, 'speed');
  if (row.set || !(x || y || z) || gs.some((g) => g === 4 || NOT_PLACE.has(g) || (FRAME[g] && g !== 16))) return;
  rely.use(line, 'unit', 'abs', 'cycle');
  if (gs.includes(53) || (gs.some((g) => g === 28 || g === 30) && !s.abs)) return;
  rely.use(line, 'wcs', ...FRAMES);
  if (z) rely.use(line, 'long');
  if (!moving(row)) return;
  if (x || y) rely.use(line, 'comp');
  if (s.cycle) rely.use(line, 'ret');
  else rely.use(line, 'motion');
  if (s.cycle || s.motion) rely.use(line, 'plane', 'per', 'feed');
  if (s.motion > 1 && ['I', 'J', 'K'].some((c) => has(row, c))) rely.use(line, 'arc');
}

function* read(part: number, doc: PlaceDoc): Generator<void, Read> {
  const w = yield* new Walker(doc, true).scan();
  const tools: Read['tools'] = new Map();
  const wcs: string[] = [];
  const subs = new Set<number>();
  const labels = new Set<number>();
  const numbers = new Set<number>();
  let m6 = false;
  for (let i = 0; i < doc.source.lineCount; i++) {
    if (i % STEP === STEP - 1) yield;
    for (const x of w.row(i).words) if (x.v !== null && (x.c === 'O' || x.c === 'P' || x.c === 'N')) numbers.add(x.v % 10000).add(x.v);
    m6 ||= ms(w.row(i)).includes(6);
  }
  /** 부를 차례인 T, 쥔 공구 */
  let [ready, tool] = [-1, -1];
  const called: number[] = [];
  const own = new Map<string, number>();
  const both: Read['both'] = new Map();
  const use = (c: 'h' | 'd', v: number, line: number): void => {
    if (!v || tool < 0) return;
    const at = tools.get(tool) ?? { h: [], d: [] };
    tools.set(tool, at);
    if (!at[c].includes(v)) at[c].push(v);
    const name = `${c.toUpperCase()}${v}`;
    if ((own.get(name) ?? tool) !== tool && !both.has(name)) both.set(name, line);
    own.set(name, tool);
  };
  let [h, d] = [0, 0];
  // 630차: 주 프로그램의 공구마다, 앞 공구가 멈춘 자리에 기대는가와 그 자리
  const { moves } = doc;
  const leans: { lean: Leaning; held: Seg['held'] }[] = [];
  /** 지금 자리의 X · Y를 이 좌표계에서 적은 적이 있다 */
  const placed = [false, false];
  const shifted = !!doc.breaks?.base.some((v, i) => i % 5 && i % 5 < 3 && v);
  const rely = new Rely();
  yield* w.run((row, line, was, _main, depth, s, move) => {
    const gs = gsOf(row);
    said(rely, row, s.wcs, gs);
    uses(rely, row, line, s, gs);
    if (w.calls.length > leans.length) leans.push({ lean: new Leaning(doc, { abs: was.abs }), held: move && !shifted && placed[0] && placed[1] ? [moves.points[move * 3]!, moves.points[move * 3 + 1]!] : null });
    const leaning = leans[leans.length - 1]?.lean;
    if (leaning && !leaning.done && !row.set && !macro(row)) {
      let to = move;
      while (to < moves.count && moves.line[to] === line) to++;
      leaning.line(line, w.text(line), move, to, moving(row) === 2 && s.motion > 0 && !s.cycle);
    }
    if (s.wcs !== was.wcs) placed.fill(false);
    const home = gs.some((g) => g === 28 || g === 30 || g === 53);
    const bare = !['X', 'Y', 'Z'].some((c) => has(row, c));
    if (home || (moving(row) && s.abs)) for (const a of [0, 1]) if (has(row, 'XY'[a]!) || (home && bare)) placed[a] = !home;
    if (gs.includes(92)) stop(G92, line);
    if (gs.includes(10)) stop(G10, line);
    if (row.skip && (ms(row).some((m) => m === 6 || m === 98 || m === 97 || m === 30 || m === 2) || gs.some(isWcs) || has(row, 'T'))) stop(SKIP, line);
    if (macro(row)) {
      const p = word(row, 'P')?.v;
      if (p === undefined || p === null || w.find(`O${p}`) === undefined) stop(EXTERNAL(`O${p ?? '?'}`), line);
      subs.add(p!);
      if (row.words.some((x) => 'THD'.includes(x.c))) stop(MACRO, line);
      return;
    }
    const t = word(row, 'T');
    if (t) {
      if (t.v === null) stop(NUMBER_VAR, line);
      ready = t.v!;
    }
    if (m6 ? ms(row).includes(6) : t && t.v) {
      if (ready < 0) stop(NO_NUMBER, line);
      tool = ready;
      if (!depth) called.push(tool);
      if (!tools.has(tool)) tools.set(tool, { h: [], d: [] });
    }
    for (const [c, k] of [['H', 'h'], ['D', 'd']] as const) {
      const x = word(row, c);
      if (!x) continue;
      if (x.v === null) stop(NUMBER_VAR, line);
      if (k === 'h') h = x.v!;
      else d = x.v!;
      use(k, x.v!, line);
    }
    // 번호를 적지 않고 켠 보정은 앞에서 적은 번호의 것이다
    if (gs.some((g) => g === 43 || g === 44) && !word(row, 'H') && !table(doc.dialect)) use('h', h, line);
    if (gs.some((g) => g === 41 || g === 42) && !word(row, 'D') && !table(doc.dialect)) use('d', d, line);
    const key = s.wcs || 'G54';
    if ((s.wcs || moving(row)) && !wcs.includes(key)) wcs.push(key);
    const m = ms(row);
    const p = word(row, 'P')?.v ?? null;
    if (m.includes(98) && p !== null) subs.add(callOf(doc, p, word(row, 'L')?.v ?? null, (n) => w.find(`O${n}`) !== undefined)[0]);
    if (m.includes(97) && p !== null) labels.add(p);
    if (m.includes(198)) stop(EXTERNAL(`O${p ?? '?'}`), line);
  });
  if (w.end < 0) stop(NO_END, -1);
  if (!w.calls.length && w.inner < 0) stop(NO_TOOL, -1);
  if (!w.calls.length) stop(SUB_ONLY, w.inner);
  // ── 토막 ──
  const from = w.calls.map((c, k) => {
    if (!k) return 0;
    let i = c.line;
    while (i > w.calls[k - 1]!.line + 1 && prelude(w.row(i - 1))) i--;
    return i;
  });
  const rests = from.map((f, k) => restOf(w, Math.max(f, w.calls[k]!.line), from[k + 1] ?? w.end));
  for (const l of [...from, w.end, ...rests]) w.want.set(l, null);
  yield* w.run(() => {});
  const at = (l: number): At => (l ? (w.want.get(l) ?? start()) : start());
  // 끝 줄에 함께 적은 것(M9 M30)도 그 부품의 마지막 토막에 옮겨 적으므로, 그 뒤의 상태로 잇는다(627차 검토: 다음 공구에 M8을 다시 적지 않아 합치기를 거절했다)
  const ended = { ...at(w.end) };
  w.modal(w.row(w.end), w.end, ended);
  const segs = w.calls.map((c, k): Seg => {
    const to = from[k + 1] ?? w.end;
    let stay = w.calls[k + 1]?.move ?? doc.moves.count;
    while (stay > c.move && doc.moves.line[stay - 1]! >= rests[k]! && doc.moves.line[stay - 1]! <= to) stay--;
    return { rest: rests[k]!, calm: at(rests[k]!), stay, from: from[k]!, to, call: c.line, tool: called[k]!, move: k ? c.move : 0, last: w.calls[k + 1]?.move ?? doc.moves.count, was: at(from[k]!), now: k + 1 < from.length ? at(to) : ended, lean: leans[k]!.lean.lean, held: k ? leans[k]!.held : null };
  });
  const inner = w.inner < 0 ? [] : ((yield* changesOf(doc)) ?? []).filter((x) => x[0] !== x[2]);
  return { part, doc, w, segs, tools, inner, both, wcs, subs, labels, numbers, m6, rely };
}

/** 644차: 토막의 끝에서 공구를 기계 끝으로 물리고 주축과 절삭유를 멈추는 줄들. 물리는 줄이 없으면 토막의 끝이다 */
const HOMES = [28, 30, 53];
const QUIET_G = new Set([...HOMES, 0, 40, 49, 80, 90, 91]);
const QUIET_M = new Set([1, 5, 9, 19]);
const quiet = (r: Row): boolean => !r.skip && !r.set && r.words.every((x) => !x.comma && (x.c === 'N' || (x.c === 'G' && x.v !== null && QUIET_G.has(x.v)) || (x.c === 'M' && x.v !== null && QUIET_M.has(x.v)) || ('XYZ'.includes(x.c) && x.v === 0 && gsOf(r).some((g) => HOMES.includes(g)))));
function restOf(w: Walker, call: number, to: number): number {
  let [at, home] = [to, false];
  for (let i = to - 1; i > call && quiet(w.row(i)); i--) {
    if (!w.row(i).words.length) continue;
    at = i;
    home ||= gsOf(w.row(i)).some((g) => HOMES.includes(g));
  }
  return home ? at : to;
}
/**
 * 644차: 공구를 바꾸지 않고 정한 높이로 건너가 이 토막을 시작할 수 있는가. Z를 적기 앞에 X와 Y로 모두 급속으로 가고, 첫 Z는 길이 보정을 켠 줄이나 그 뒤여야 한다(앞에서 켠 보정이 그대로면 그 줄은 아무것도 바꾸지 않는다).
 * 돌려주는 것은 첫 이동의 줄(그 앞의 물리는 줄과 G49는 뺀다)이나 까닭
 */
function lowEntry(prev: { r: Read; s: Seg; h: (n: number) => number }, r: Read, s: Seg, h: (n: number) => number): number | Why {
  const no = (text: string, line: number): Why => ({ text, line });
  const { moves: m } = prev.r.doc;
  const last = prev.s.stay - 1;
  if (last < prev.s.move || parks(m.flags[last]!) || m.flags[last]! & (FLAG_MACHINE_EST | FLAG_START_EST) || prev.s.calm.comp || prev.s.calm.frame) return no(LOW_LEAVE, s.call);
  const [row0, end] = [prev.r.w.row(prev.r.w.end), prev.s === prev.r.segs[prev.r.segs.length - 1]];
  if (end && !quiet({ ...row0, words: row0.words.filter((w) => !ends(w)) })) return no(LOW_LEAVE, s.call);
  let [abs, motion, first] = [s.was.abs, s.was.motion, -1];
  const long = !!(m.flags[last]! & FLAG_TOOL_LENGTH);
  const known = [false, false];
  let on = false;
  for (let i = s.from; i < s.to; i++) {
    const row = r.w.row(i);
    if (!row.words.length && !row.set) continue;
    const gs = gsOf(row);
    if (row.skip || row.set || macro(row) || ms(row).some((x) => x === 98 || x === 97 || x === 0) || gs.includes(44)) return no(LOW_ENTRY, i);
    const home = gs.some((g) => HOMES.includes(g));
    for (const g of gs) {
      if (g === 90 || g === 91) abs = g === 90;
      else if (g <= 3) motion = g;
      else if (g >= 73 && g <= 89 && g !== 80) motion = g;
    }
    if (first < 0) {
      if (home && quiet(row)) continue;
      if (!has(row, 'X') && !has(row, 'Y') && !has(row, 'Z')) {
        on ||= gs.includes(43);
        if (gs.includes(49)) on = false;
        continue;
      }
      first = i;
    }
    if (home || gs.includes(49)) return no(LOW_LENGTH, i);
    on ||= gs.includes(43);
    // X만 적고 다음 줄에 Y를 적어도 된다: Z를 적기 앞에 둘 다 절대로 가면 앞 자리의 값이 남지 않는다
    if (moving(row) && (motion || !abs || gs.some((g) => g > 3 && NOT_PLACE.has(g)))) return no(LOW_ENTRY, i);
    for (const [q, c] of ['X', 'Y'].entries()) if (has(row, c)) known[q] = true;
    if (!has(row, 'Z')) continue;
    if (!known[0] || !known[1] || has(row, 'X') || has(row, 'Y')) return no(LOW_ENTRY, i);
    if (on !== long) return no(LOW_LENGTH, i);
    if (!long) return first;
    // 이 토막이 켠 H의 새 번호가 앞에서 켠 것과 같은가(Z를 적은 줄부터 본다: 그 앞의 급속에는 처음 프로그램에서 앞 공구의 H가 켜져 있을 수 있다)
    const { moves: q } = r.doc;
    for (let k = s.move; k < s.last; k++) if (q.line[k]! >= i && q.flags[k]! & FLAG_TOOL_LENGTH) return h(q.hNum[k]!) === prev.h(m.hNum[last]!) ? first : no(LOW_LENGTH, i);
    return no(LOW_LENGTH, i);
  }
  return no(LOW_ENTRY, s.call);
}

/** 645차: 토막이 공구를 부른 뒤 처음 가는 줄이 X나 Y와 Z를 함께 적었으면 그 줄, 아니면 -1. 부르거나 갈라지면 모른다 */
function slantOf(w: Walker, s: Seg): number {
  for (let i = s.call; i < s.to; i++) {
    const row = w.row(i);
    if (macro(row) || ms(row).some((x) => x === 98 || x === 97)) return -1;
    if (!moving(row) || gsOf(row).some((g) => HOMES.includes(g) || g > 72)) {
      if (gsOf(row).some((g) => g > 72 && g < 90 && g !== 80)) return -1;
      continue;
    }
    return has(row, 'Z') && (has(row, 'X') || has(row, 'Y')) ? i : -1;
  }
  return -1;
}

export const TOOK_INC = (axis: string): string => `공구를 부른 뒤 처음 적은 ${axis} 값이 증분입니다. 앞 공구가 멈춘 자리에서 재므로 합치면 다른 데를 깎습니다. 이 줄의 ${axis} 값을 절대 좌표로 고친 뒤에 합치십시오.`;
export const TOOK_NONE = (axes: string): string => `공구를 부른 뒤 ${axes}의 자리를 적지 않고 깎습니다. 앞 공구가 멈춘 자리를 이어받으므로 합치면 다른 데를 깎습니다. 이 줄 앞에 ${axes}의 절대 좌표를 적은 뒤에 합치십시오.`;
/**
 * 629차: 지은 파일의 자리가 처음과 다를 때, 그 까닭이 「앞 공구가 멈춘 자리를 이어받음」이면 그 축과 줄을 말한다. 아니면 null.
 * 이음에서는 공구를 기계 끝까지 올리므로, 공구를 부른 뒤 처음 적은 축이 증분이거나 아예 적지 않았으면 처음과 다른 자리가 된다.
 * 다른 까닭은 짐작하지 않는다: 어긋난 줄까지 모든 축을 절대로 적었으면 여기서는 말하지 않는다. 일의 양: 그 프로그램의 줄 수.
 */
export function tookOver(made: Pick<Joined, 'chunks'>, said: { what: string; line: number; side?: Side }): Why | null {
  if (said.what !== '출발점' && said.what !== '끝점') return null;
  const { doc, base } = said.side ?? {};
  const from = made.chunks.reduce((n, c) => (c.side?.base === base && c.line !== undefined && c.line <= said.line ? Math.max(n, c.line) : n), -1);
  if (!doc || from < 0) return null;
  const known = [false, false, false];
  const st = { abs: true };
  for (let i = 0; i <= said.line; i++) {
    const text = sourceLine(doc.source, i);
    // 부르거나 갈라지면 글의 차례가 도는 차례가 아니다
    if (i >= from && ELSEWHERE.test(text.replace(/\([^)]*\)|;.*$/g, ' '))) return null;
    const axes = axesOf(doc, text, st);
    if (i < from) continue;
    for (const [a, inc] of axes) {
      if (inc && !known[a]) return { text: TOOK_INC('XYZ'[a]!), line: i };
      known[a] = true;
    }
  }
  const none = ['X', 'Y', 'Z'].filter((_, a) => !known[a]);
  return none.length ? { text: TOOK_NONE(none.join(' · ')), line: said.line } : null;
}
/** 한 줄이 적은 축마다 [번호, 증분인가]. st.abs = 켜진 G90(이 줄의 것까지 고친다). 기계 끝으로 보낸 축도 앞의 자리에 기대지 않으므로 든다 */
function axesOf(doc: Pick<PlaceDoc, 'kind' | 'dialect'>, text: string, st: { abs: boolean }): [axis: number, inc: boolean][] {
  const axes: [number, boolean][] = [];
  if (doc.kind === 'heidenhain') {
    const { words } = heiLine(text);
    if (/^[LC]P$/.test(words[0]?.t ?? '')) axes.push([0, false], [1, false]);
    if (!/^(?:L|C|CR|CT)$/.test(words[0]?.t ?? '')) return axes;
    const machine = words.some((w) => /^M9[12]$/.test(w.t));
    for (const w of words) {
      const m = /^(I?)([XYZ])[-+Q\d.]/.exec(w.t);
      if (m) axes.push(['XYZ'.indexOf(m[2]!), !machine && !!m[1]]);
    }
    return axes;
  }
  if (doc.dialect === 'siemens') {
    const { tokens } = sieLine(text);
    for (const t of tokens) if (t.c === 'G' && (t.v === 90 || t.v === 91)) st.abs = t.v === 90;
    if (tokens.some((t) => (t.c === 'G' && (t.v === 4 || (t.v! >= 110 && t.v! <= 112))) || /^A?(?:TRANS|ROT|SCALE|MIRROR)$/.test(t.c))) return axes;
    const machine = tokens.some((t) => t.c === 'SUPA' || t.c === 'G153' || (t.c === 'G' && (t.v === 53 || t.v === 74 || t.v === 75 || t.v === 153)));
    if (tokens.some((t) => t.c === 'AP' || t.c === 'RP')) axes.push([0, false], [1, false]);
    for (const t of tokens) {
      const a = 'XYZ'.indexOf(t.c);
      if (a < 0 || t.c.length !== 1) continue;
      const how = /^\s*([AI])C\s*\(/i.exec(text.slice(t.from))?.[1]?.toUpperCase();
      axes.push([a, !machine && (how ? how === 'I' : !st.abs)]);
    }
    return axes;
  }
  const row = readRow(text);
  const gs = gsOf(row);
  for (const g of gs) if (g === 90 || g === 91) st.abs = g === 90;
  const machine = gs.some((g) => g === 28 || g === 30 || g === 53);
  if (!machine && gs.some((g) => NOT_PLACE.has(g))) return axes;
  for (const w of row.words) if (!w.comma && 'XYZ'.includes(w.c)) axes.push(['XYZ'.indexOf(w.c), !machine && !st.abs]);
  return axes;
}
/** 630차: 공구를 부른 뒤 앞 공구가 멈춘 X · Y에 기대는 데: 아직 적지 않은 축, 그 가운데 증분으로 적은 것(없으면 -1), 그 줄 */
interface Lean {
  axes: number[];
  inc: number;
  line: number;
}
export const leanWhy = (l: Lean): Why => ({ text: l.inc < 0 ? TOOK_NONE(l.axes.map((a) => 'XY'[a]).join(' · ')) : TOOK_INC('XY'[l.inc]!), line: l.line });
/**
 * 630차: 토막이 앞의 자리에 기대는가. 우연히 같은 자리에서 끝난 프로그램 뒤에 붙으면 견주기가 지나치므로(앞 프로그램을 고치면 말없이 다른 데를 깎는다) 이동이 아니라 글로 본다.
 * 줄을 돈 차례대로 넣고(line), 첫 절삭에서 답이 정해진다(done). Z는 이음에서 늘 기계 끝까지 올리므로 보지 않는다.
 */
export class Leaning {
  done = false;
  lean: Lean | null = null;
  private readonly known = [false, false];
  constructor(
    private readonly doc: PlaceDoc,
    private readonly st: { abs: boolean },
  ) {}
  /** [from, to) = 그 줄이 낸 이동. feeds = 이송으로 X · Y를 가는 줄(프로그램의 처음에 다가가는 이송은 어디서 오는지 몰라 이동으로 나오지 않는다) */
  line(i: number, text: string, from: number, to: number, feeds = false): void {
    if (this.done) return;
    const { moves: m } = this.doc;
    let first = from;
    while (first < to && m.kind[first] === MOVE_RAPID) first++;
    const cuts = first < to;
    const axes = axesOf(this.doc, text, this.st).filter(([a]) => a < 2);
    const inc = axes.find(([a, r]) => r && !this.known[a]);
    if (inc) return this.end({ axes: this.left(), inc: inc[0], line: i });
    // 이송으로 시작하는 줄은 떠나는 자리도 앞에서 정해져 있어야 한다. 구멍 사이클은 제 줄의 X · Y로 먼저 간다
    if ((feeds || (cuts && first === from && m.kind[first] !== MOVE_DRILL)) && this.none(i)) return;
    for (const [a] of axes) this.known[a] = true;
    // 글로 읽지 못한 것(사이클이 스스로 가는 자리 · 부른 표)이 데려간 축
    for (let q = from; q < first; q++) for (const a of [0, 1]) if (m.points[q * 3 + 3 + a] !== m.points[q * 3 + a]) this.known[a] = true;
    if (cuts && !this.none(i)) this.end(null);
  }
  private left(): number[] {
    return [0, 1].filter((a) => !this.known[a]);
  }
  private none(line: number): boolean {
    const axes = this.left();
    if (axes.length) this.end({ axes, inc: -1, line });
    return axes.length > 0;
  }
  private end(lean: Lean | null): void {
    [this.done, this.lean] = [true, lean];
  }
}
/** 부르기 · 되풀이 · 갈래 · 끝 */
const ELSEWHERE = /(?:^|[^A-Z])M0*(?:2|17|30|9[789]|198)(?!\d)|\b(?:CALL\s+(?:LBL|PGM)|LBL|REPEATB?|GOTO[FBCS]?|WHILE|DO\d|IF|MCALL|L\d+)\b/i;
/** 축의 값이 가는 자리가 아닌 코드(머무름 · 원점 잡기 · 틀 · 매크로에 넘기는 값) */
const NOT_PLACE: ReadonlySet<number> = new Set([4, 10, 50, 51, 52, 65, 68, 92]);

/** 그 프로그램이 지나는 줄에서 처음 만나는 것 */
const where = (r: Read, is: (row: Row) => boolean): number => {
  for (let i = 0; i < r.doc.source.lineCount; i++) if (r.w.seen[i] && is(r.w.row(i))) return i;
  return -1;
};

// ───────────────────────── 번호 ─────────────────────────

export const free = (used: ReadonlySet<number>, from = 1): number => {
  while (used.has(from)) from++;
  return from;
};
/** T · H · D의 짝. 앞 프로그램의 번호는 그대로 둔다 */
function numbersOf(reads: readonly Read[], same: JoinAsk['same'], notes: Joined['notes'], twin: NonNullable<JoinAsk['twin']> = []): JoinMap[] {
  const maps = reads.map((): JoinMap => ({ t: new Map([[0, 0]]), h: new Map([[0, 0]]), d: new Map([[0, 0]]), wcs: new Map() }));
  const shared = table(reads[0]!.doc.dialect);
  const regs = (r: Read): number[] => [...r.tools].flatMap(([t, x]) => (shared ? [t, ...x.h, ...x.d] : [...x.h, ...x.d]));
  /** 어느 프로그램에든 적힌 번호: 새로 매기는 번호는 이것을 피한다 */
  const written = { t: new Set(reads.flatMap((r) => (shared ? regs(r) : [...r.tools.keys()]))), r: new Set(reads.flatMap(regs)) };
  const taken = { t: new Set<number>(), r: new Set<number>() };
  /** 지금 프로그램이 새로 받은 H와 D의 번호 → 그 공구 */
  let mine = new Map<number, number>();
  const fresh = (what: 't' | 'r', like = 0): number => {
    const used = new Set([...written[what], ...taken[what], ...(what === 'r' ? mine.keys() : [])]);
    const got = !like || used.has(like) ? free(used) : like;
    if (what === 't') taken.t.add(got);
    return got;
  };
  const split: string[] = [];
  const added = new Set<number>();
  reads.forEach((r, k) => {
    const map = maps[k]!;
    // 644차: 같은 프로그램을 한 벌 더 놓은 것은 번호를 모두 함께 쓴다
    const own = twin[k] ?? null;
    if (own !== null) return void Object.assign(map, { t: new Map(maps[own]!.t), h: new Map(maps[own]!.h), d: new Map(maps[own]!.d) });
    const roots = new Set<string>();
    mine = new Map();
    // 앞 프로그램들이 쓰는 번호(이 프로그램이 받는 것은 끝에 더한다)
    const before = new Set(taken.t);
    for (const [t, x] of r.tools) {
      if (!t) continue;
      const root = same.get(`${k}:${t}`);
      const [rk, rt] = root ? root.split(':').map(Number) as [number, number] : [-1, -1];
      if (root) {
        if (roots.has(root)) stop(SAME_TWICE, r.segs.find((s) => s.tool === t)?.call ?? -1);
        roots.add(root);
      }
      const to = root ? maps[rk]!.t.get(rt)! : before.has(t) ? fresh('t') : t;
      map.t.set(t, to);
      if (to !== t && !root) added.add(to);
      if (shared) {
        // H와 D는 공구 표의 공구다: 제 공구의 것은 공구를 따라가고, 남의 번호는 부딪칠 때만 새 번호로
        for (const n of [...x.h, ...x.d]) {
          const own = n === t ? to : r.tools.has(n) ? undefined : before.has(n) ? (map.h.get(n) ?? map.d.get(n) ?? fresh('t')) : n;
          if (own === undefined) continue;
          for (const m of [map.h, map.d]) m.set(n, own);
          taken.t.add(own);
          if (own !== n && n !== t) added.add(own);
        }
        continue;
      }
      const first = root ? reads[rk]!.tools.get(rt) : undefined;
      for (const c of ['h', 'd'] as const)
        x[c].forEach((n, i) => {
          if (map[c].has(n)) return;
          // 같은 공구의 길이는 하나다. 둘째 H(다른 날이나 마모)는 따로
          const all = r.both.get(`${c.toUpperCase()}${n}`);
          if (c === 'h' && first && all !== undefined) throw new Stop({ text: TWO_H(`H${n}`), line: all, part: k } as JoinWhy);
          if (c === 'h' && first?.h.length && !i) return void map.h.set(n, maps[rk]!.h.get(first.h[0]!)!);
          const like = n === t && all === undefined ? to : n;
          const got = !taken.r.has(like) && (mine.get(like) ?? t) === t && (like === n || !written.r.has(like)) ? like : fresh('r', to);
          map[c].set(n, got);
          mine.set(got, t);
          if (c === 'd' && first?.d.length) split.push(`${[`T${to}`, ...first.d.map((v) => `D${maps[rk]!.d.get(v)}`), `D${got}`].join(' ')}`);
        });
    }
    if (shared) for (const [t] of r.tools) for (const m of [map.h, map.d]) if (t) m.set(t, map.t.get(t)!);
    for (const v of map.t.values()) taken.t.add(v);
    if (!shared) for (const m of [map.h, map.d]) for (const v of m.values()) taken.r.add(v);
  });
  if (split.length) notes.push({ text: N_SAME_D(split.join(', ')), line: -1 });
  if (shared && added.size) notes.push({ text: N_TABLE([...added].map((t) => `T${t}`).join(' ')), line: -1 });
  return maps;
}

/** 고를 수 있는 작업 좌표계의 이름(차례대로) */
export const wcsNames = (d: NcDialect): string[] => [
  ...[54, 55, 56, 57, 58, 59].map((n) => `G${n}`),
  ...(family(d) === 'fanuc' ? Array.from({ length: 48 }, (_, k) => `G54.1 P${k + 1}`) : d === 'haas' ? Array.from({ length: 99 }, (_, k) => `G154 P${k + 1}`) : d === 'linuxcnc' ? ['G59.1', 'G59.2', 'G59.3'] : []),
];
/** 이름 → 해석기가 이동마다 적는 번호(G54 = 0) */
const wcsIndex = (name: string): number => {
  const m = /^G(\d+)(?:\.(\d+))?(?: P(\d+))?$/.exec(name)!;
  return m[3] ? Number(m[3]) + (m[1] === '59' ? -1 : 5) : m[2] ? 5 + Number(m[2]) : Number(m[1]) - 54;
};
function wcsOf(reads: readonly Read[], ask: JoinAsk, maps: JoinMap[]): void {
  const names = wcsNames(reads[0]!.doc.dialect);
  const used = new Set(reads[0]!.wcs.map(wcsIndex));
  for (const n of reads[0]!.wcs) maps[0]!.wcs.set(n, n);
  reads.forEach((r, k) => {
    if (!k) return;
    const base = ask.wcs[k] ?? null;
    const mine: string[] = [];
    r.wcs.forEach((n, i) => {
      let to = base;
      if (base === null) {
        if (i) throw new Stop({ text: MANY_WCS, line: -1, part: k } as JoinWhy);
        to = reads[0]!.wcs[0] ?? 'G54';
      } else {
        const from = Math.max(0, names.indexOf(base));
        if (!i && used.has(wcsIndex(base))) throw new Stop({ text: WCS_TAKEN(base), line: -1, part: k } as JoinWhy);
        if (i) to = names.slice(from).find((x) => !used.has(wcsIndex(x)) && !mine.includes(x)) ?? null;
        if (to === null) throw new Stop({ text: WCS_FULL, line: -1, part: k } as JoinWhy);
      }
      mine.push(to!);
      maps[k]!.wcs.set(n, to!);
    });
    for (const x of mine) used.add(wcsIndex(x));
  });
}

// ───────────────────────── 줄 고치기 ─────────────────────────

export interface Fix {
  at: number;
  end: number;
  text: string;
}
export const apply = (src: string, list: Fix[]): string => {
  let out = src;
  for (const e of list.sort((p, q) => q.at - p.at)) {
    let { at, end } = e;
    // 뺀 낱말 앞뒤의 빈칸은 하나만 남긴다
    if (!e.text) {
      while (out[end] === ' ' && (at === 0 || out[at - 1] === ' ')) end++;
      if (end >= out.length) while (at > 0 && out[at - 1] === ' ') at--;
    }
    out = out.slice(0, at) + e.text + out.slice(end);
  }
  return out;
};
/** 수를 바꿔 적는다: 앞의 0으로 맞춘 자릿수(T01)와 소문자는 그대로 */
const renumber = (src: string, w: Word, v: number): Fix => {
  const was = src.slice(w.from, w.end);
  const plain = /^\d+$/.test(was);
  return { at: w.from, end: w.end, text: plain ? String(v).padStart(was.startsWith('0') ? was.length : 0, '0') : String(v) };
};
/** 주 프로그램의 글을 뺀 줄: 줄 번호만 남았으면 쓸 것이 없다 */
const empty = (t: string): boolean => /^\s*(?:\/\d?\s*)?(?:N\s*\d+\s*)?$/i.test(t);

/** 주석의 맨 앞에 적은 공구 번호: (T1 D10 END MILL) · (TOOL 1 …). 작업자가 읽고, 이 앱도 공구의 이름과 치수를 거기서 읽는다 */
const TOOL_NOTE = /(\(\s*T(?:OOL)?\s*#?\s*)(\d+)(?![\d.])/gi;
const relabel = (t: string, map: JoinMap): string => (t.includes('(') ? t.replace(TOOL_NOTE, (all, head: string, n: string) => {
  const to = map.t.get(Number(n));
  return to === undefined || to === Number(n) ? all : head + String(to).padStart(n.startsWith('0') ? n.length : 0, '0');
}) : t);

interface Names {
  o: Map<number, number>;
  n: Map<number, number>;
}
/** 프로그램을 끝내는 낱말 */
const ends = (w: Word): boolean => w.c === 'M' && (w.v === 30 || w.v === 2 || w.v === 99);
/** 번호를 옮긴 줄. end = 끝내는 낱말(M30)을 뺀다. calls = 공구를 부르는 T를 이렇게(null = T와 M6을 뺌), 없으면 짝대로 */
function edited(r: Read, i: number, map: JoinMap, names: Names, call?: { t: number | null; m6: boolean; put?: boolean } | null, end = false): string {
  const src = r.w.text(i);
  const row = r.w.row(i);
  const said = (t: string): string => relabel(t, map);
  if (row.set || !row.words.length) return said(src);
  const out: Fix[] = [];
  const m = ms(row);
  const args = macro(row);
  const p = word(row, 'P');
  const change = (w: Word | undefined, v: number | undefined): void => {
    if (w && w.v !== null && v !== undefined && v !== w.v) out.push(renumber(src, w, v));
  };
  for (const w of row.words) {
    if (end && ends(w)) out.push({ at: w.at, end: w.end, text: '' });
    else if (w.c === 'O') change(w, names.o.get(w.v!));
    else if (w.c === 'N') change(w, names.n.get(w.v!));
    else if (args || w.comma) continue;
    else if (w.c === 'H') change(w, map.h.get(w.v!));
    else if (w.c === 'D') change(w, map.d.get(w.v!));
    else if (w.c === 'T') {
      if (!call) change(w, map.t.get(w.v!));
      else if (call.t === null) out.push({ at: w.at, end: w.end, text: '' });
      else change(w, call.t);
    } else if (w.c === 'M' && w.v === 6 && call) {
      if (!call.m6) out.push({ at: w.at, end: w.end, text: '' });
      else if (call.put) out.push({ at: w.at, end: w.at, text: `T${call.t} ` });
    }
  }
  if (p && p.v !== null && (m.includes(98) || args)) {
    const l = word(row, 'L')?.v ?? null;
    const [to, reps] = args ? [p.v, 1] : callOf(r.doc, p.v, l, (n) => r.w.find(`O${n}`) !== undefined);
    const now = names.o.get(to);
    // P30100: 앞자리는 되풀이다
    if (now !== undefined && now !== to) out.push(to === p.v ? renumber(src, p, now) : { at: p.from, end: p.end, text: `${reps}${String(now).padStart(4, '0')}` });
  }
  if (m.includes(97)) change(p, names.n.get(p?.v ?? NaN));
  const w = row.words.find((x) => x.c === 'G' && x.v !== null && isWcs(x.v));
  if (w && !args) {
    const own = p && (w.v === 54.1 || w.v === 154 || w.v === 59) ? p : undefined;
    const key = `G${src.slice(w.from, w.end).replace(/\s/g, '')}${own ? ` P${own.v}` : ''}`;
    const to = map.wcs.get(key);
    if (own && own.v === null && [...map.wcs].some(([a, b]) => a !== b)) stop(NUMBER_VAR, i);
    if (to !== undefined && to !== key) {
      if (own) out.push({ at: own.at, end: own.end, text: '' });
      out.push({ at: w.at, end: w.end, text: /[a-z]/.test(src[w.at]!) ? to.toLowerCase() : to });
    }
  }
  return said(out.length ? apply(src, out) : src);
}

// ───────────────────────── 이음 ─────────────────────────

/** 토막의 끝에서 공구 축이 이미 기계 끝에 있는가 */
function homed(w: Walker, s: Seg): boolean {
  for (let i = s.to - 1; i >= s.from; i--) {
    const r = w.row(i);
    if (ms(r).some((m) => m === 98 || m === 97) || macro(r) || r.skip) return false;
    if (gsOf(r).some((g) => g === 28 || g === 30 || g === 53)) {
      const z = word(r, 'Z');
      if (z) return z.v === 0;
      continue;
    }
    if (moving(r)) return false;
  }
  return false;
}
/** 토막의 줄에서, 앞에서 물려받는 것이 있는가: 첫 M3 앞에 S가 없음 · 첫 이동에 G0이나 G1이 없음 · M3이 아예 없음 */
function borrows(w: Walker, s: Seg): { speed: boolean; motion: boolean; spin: boolean } {
  let [speed, motion, spin, moved, turned] = [false, false, true, false, false];
  let said = false;
  for (let i = s.from; i < s.to; i++) {
    const r = w.row(i);
    said ||= has(r, 'S');
    if (ms(r).some((m) => m === 3 || m === 4)) {
      if (!turned) speed = !said;
      [turned, spin] = [true, false];
    }
    if (!moved && moving(r)) [moved, motion] = [true, !gsOf(r).some((g) => g <= 3 || (g >= 73 && g <= 89 && g !== 80))];
  }
  return { speed, motion, spin };
}
/** low = 정한 높이로 건너간다(물러나는 줄). null이면 기계 끝까지 물린다. unit = 단위 코드를 적는가, arcs = 원호의 중심을 적는 법(G90.1 · G91.1)을 적는가. 앞 토막(prev, 파일의 처음이면 null)에서 이 토막(s)으로 넘어가는 줄: [공구를 부르기 앞, 부른 뒤] */
function seam(prev: { r: Read; s: Seg } | null, r: Read, s: Seg, map: JoinMap, returns: boolean, unit: boolean, arcs: boolean, low: string | null = null): [string[], string[]] {
  const now = (low === null ? prev?.s.now : prev?.s.calm) ?? start();
  const { was } = s;
  const { dialect, units } = r.doc;
  if (prev && now.comp) throw new Stop({ text: COMP, line: prev.s.to - 1, part: prev.r.part } as JoinWhy);
  for (const [x, line, part] of [[now, prev ? prev.s.to - 1 : -1, prev?.r.part ?? -1], [was, s.call, r.part]] as const) if (x.frame) throw new Stop({ text: LEFT(x.frame.trim().replace(/ /g, ' · ')), line, part } as JoinWhy);
  if (was.comp) throw new Stop({ text: COMP, line: s.call, part: r.part } as JoinWhy);
  const need = borrows(r.w, s);
  const out: string[] = [];
  if (now.cycle) out.push('G80');
  const running = now.spin === 'M3' || now.spin === 'M4';
  if (running && need.spin) out.push('M5');
  const wet = (x: At): boolean => x.cool === 'M7' || x.cool === 'M8';
  if (wet(now) && !wet(was)) out.push('M9');
  if (low !== null) out.push(low);
  else if (prev && !homed(prev.r.w, prev.s)) out.push(dialect === 'linuxcnc' ? 'G53 G0 Z0.' : 'G91 G28 Z0.');
  // 644차: 정한 높이로 건너갈 때는 길이 보정을 켠 채다. 끄면 공구 길이만큼 내려간다
  out.push(low === null ? `${was.abs ? 'G90' : 'G91'} G${17 + was.plane} ${unit ? (units === 'inch' ? 'G20 ' : 'G21 ') : ''}G40 G49 G80` : `G90 G0 G${17 + was.plane} ${unit ? (units === 'inch' ? 'G20 ' : 'G21 ') : ''}G40`);
  out.push([was.per || 'G94', ...(returns ? [was.ret || 'G98'] : []), ...(low === null && need.motion && was.motion < 2 ? [`G${was.motion}`] : [])].join(' '));
  if (arcs) out.push(was.arcAbs ? 'G90.1' : 'G91.1');
  out.push(map.wcs.get(was.wcs || 'G54') ?? 'G54');
  const after: string[] = [];
  const spun = was.spin === 'M3' || was.spin === 'M4';
  if (need.spin && spun) after.push(`${was.speed} ${was.spin}`.trim());
  else if (need.speed && was.speed) after.push(was.speed);
  if (wet(was) && !(wet(now) && now.cool === was.cool)) after.push(was.cool);
  if (was.feed && borrowsFeed(r.w, s.from, s.to)) after.push(was.feed);
  return [out, after];
}

/** 그 자릿수로 올림한 값: 건너가는 높이가 낮아지지 않게 */
const roundUp = (v: number, digits: number): number => Math.ceil(v * 10 ** digits - 1e-6) / 10 ** digits;
/** 이어받던 X · Y를 적는 줄. 적을 수 없으면(모르거나 자릿수에 담기지 않으면) null */
function heldLine(s: Seg, digits: number): string | null {
  if (!s.held || !s.lean) return null;
  const at = s.lean.axes.map((a) => [s.held![a]!, writeNum(s.held![a]!, '0.', digits, false)] as const);
  return at.every(([v, t]) => Math.abs(Number(t) - v) < 1e-6) ? `G90 G0 ${at.map(([, t], i) => `${'XY'[s.lean!.axes[i]!]}${t}`).join(' ')}` : null;
}

// ───────────────────────── 짓기 ─────────────────────────

export const crosses = (a: JoinBox | null, b: JoinBox | null): boolean => !!a && !!b && [0, 1].every((k) => a.min[k]! < b.max[k]! - 1e-6 && b.min[k]! < a.max[k]! - 1e-6);

/** 합친 파일을 짓는다. 다시 읽어 견주기 전의 것이다 */
export function* makeJoined(parts: readonly JoinPart[], ask: JoinAsk): Generator<void, JoinResult> {
  let part = 0;
  try {
    if (parts.length < 2) stop(ONE, -1);
    const reads: Read[] = [];
    const [{ doc: first }] = parts as [JoinPart];
    for (const [k, p] of parts.entries()) {
      part = k;
      const { dialect, kind, units, lathe } = p.doc;
      if (lathe) stop(LATHE, -1);
      if (kind !== 'gcode' || dialect === 'siemens' || dialect === 'grbl' || dialect === 'heidenhain') stop(DIALECT, -1);
      if (family(dialect) !== family(first.dialect)) stop(OTHER, -1);
      if (units !== first.units) stop(UNITS, -1);
      const r = yield* read(k, p.doc);
      if (reads.length && r.m6 !== reads[0]!.m6) stop(BY_T, r.w.calls[0]?.line ?? -1);
      if (ask.order === 'tool' && r.w.inner >= 0) stop(SUB_TOOL, r.w.inner);
      reads.push(r);
    }
    part = -1;
    const notes: Joined['notes'] = [];
    // T0으로 비우는 토막은 뺀다. 거기서 움직이면 무엇을 하는지 모른다
    for (const r of reads) {
      const end = r.segs[r.segs.length - 1];
      r.segs = r.segs.filter((s) => {
        if (s.tool) return true;
        for (let i = s.from; i < s.to; i++) if (moving(r.w.row(i)) || ms(r.w.row(i)).some((m) => m === 98 || m === 97)) throw new Stop({ text: EMPTY, line: i, part: r.part } as JoinWhy);
        return false;
      });
      // 659차: 끝의 T0 토막을 빼면 M30과 한 줄에 적은 것(M9 M30)은 그 앞의 토막 뒤에 적힌다. 전에는 절삭유가 아직 켜져 있다고 보아 다음 공구에 M8을 적지 않았다
      const last = r.segs[r.segs.length - 1];
      if (last && last !== end) r.w.modal(r.w.row(r.w.end), r.w.end, (last.now = { ...last.now }));
    }
    for (const r of reads) if (!r.segs.length) throw new Stop({ text: NO_TOOL, line: -1, part: r.part } as JoinWhy);
    let maps: JoinMap[];
    try {
      maps = numbersOf(reads, ask.same, notes, ask.twin);
    } catch (e) {
      if (e instanceof Stop) e.why = { part: -1, ...e.why } as JoinWhy;
      throw e;
    }
    wcsOf(reads, ask, maps);

    // ── 차례 ──
    const tool = (k: number, s: Seg): number => maps[k]!.t.get(s.tool)!;
    let list: { k: number; s: Seg }[] = reads.flatMap((r, k) => r.segs.map((s) => ({ k, s })));
    if (ask.order === 'tool') {
      // 깎는 자리가 겹치는 프로그램은 한 줄로 잇는다(적은 차례대로)
      const line = parts.map((_, k) => k);
      let chained = false;
      parts.forEach((p, k) => {
        for (let j = 0; j < k; j++)
          if (crosses(parts[j]!.box, p.box)) {
            const [a, b] = [line[j]!, line[k]!];
            line.forEach((v, i) => (line[i] = v === a || v === b ? Math.min(a, b) : v));
            chained = true;
          }
      });
      if (chained) notes.push({ text: N_CHAINED, line: -1 });
      const rows = [...new Set(line)].map((id) => list.filter((x) => line[x.k] === id));
      const { list: best, exact } = yield* orderOf(rows.map((l) => l.map((x) => tool(x.k, x.s))));
      if (!exact) notes.push({ text: N_GREEDY, line: -1 });
      list = best.map(([p, i]) => rows[p]![i]!);
    }

    // ── 부프로그램과 줄 번호 ──
    const all = new Set(reads.flatMap((r) => [...r.numbers]));
    const names: Names[] = reads.map(() => ({ o: new Map(), n: new Map() }));
    /** 파일에 이미 있는 O: 처음 프로그램의 주 번호와 앞 프로그램의 부프로그램 */
    const os = new Set<number>();
    /** 프로그램마다의 줄 번호(N) */
    const ns: Set<number>[] = [];
    let number = 1000;
    const fresh = (): number => {
      while (all.has(++number));
      return number;
    };
    for (const [k, r] of reads.entries()) {
      const own = new Set<number>();
      for (let i = 0; i < r.doc.source.lineCount; i++) {
        if (i % STEP === STEP - 1) yield;
        const [w] = r.w.row(i).words;
        if (w?.c === 'N' && w.v !== null) own.add(w.v);
        const o = r.w.row(i).words.find((x) => x.c === 'O')?.v;
        if (o === undefined || o === null || (k && i < r.w.end)) continue;
        if (os.has(o)) names[k]!.o.set(o, fresh());
        os.add(names[k]!.o.get(o) ?? o);
      }
      ns.push(own);
    }
    reads.forEach((r, k) => {
      for (const n of r.labels) if (ns.some((s, j) => j !== k && s.has(n))) names[k]!.n.set(n, fresh());
    });
    if (ns.some((s, k) => ns.some((q, j) => j < k && [...s].some((n) => q.has(n) && !names[k]!.n.has(n))))) notes.push({ text: N_LABEL, line: -1 });

    // ── 늘어놓기 ──
    const out: Item[] = [];
    const order: Joined['order'] = [];
    const changes: Change[] = [];
    const chunks: Chunk[] = [];
    const starts: number[] = [];
    reads.reduce((n, r) => (starts.push(n), n + r.doc.source.lineCount), 0);
    const sides = reads.map((r, k): Side => {
      const m = maps[k]!;
      const wcs = new Map([...m.wcs].map(([a, b]) => [wcsIndex(a), wcsIndex(b)]));
      return { doc: r.doc, base: starts[k]!, tool: (n) => m.t.get(n) ?? n, h: (n) => m.h.get(n) ?? n, d: (n) => m.d.get(n) ?? n, wcs: (n) => wcs.get(n) ?? n };
    });
    // 어느 프로그램도 단위를 적지 않았으면 기계의 설정을 따르는 것이라 끼우지 않는다
    const coded = reads.map((r) => where(r, (row) => gsOf(row).some((g) => g === 20 || g === 21)) >= 0);
    let returns = false;
    for (const r of reads) for (let i = 0; i < r.doc.source.lineCount && !returns; i++) returns = r.w.seen[i] === 1 && gsOf(r.w.row(i)).includes(99);
    const arcs = reads.some((r) => r.rely.said.has('arc'));
    /** 630차: 끼운 줄이 적은 모달 */
    const added = new Rely();
    const say = (k: number, ...l: string[]): void => {
      for (const text of l) {
        out.push({ k, from: -1, text });
        said(added, readRow(text), '');
      }
    };
    let staged = false;
    const held: string[] = [];
    let digits = first.units === 'inch' ? 4 : 3;
    for (const r of reads) if (r.segs.some((s) => s.lean && s.held)) digits = Math.max(digits, yield* digitsOf(r.w, r.doc));
    // 처음 프로그램의 %와 프로그램 번호는 어느 토막으로 시작하든 파일의 처음에 있어야 한다
    const [r0] = reads as [Read];
    let head = 0;
    while (head < r0.segs[0]!.to && (/^\s*%?\s*$/.test(r0.w.text(head)) || has(r0.w.row(head), 'O'))) head++;
    for (let i = 0; i < head; i++) out.push({ k: 0, from: i, text: null });
    /** 처음에 이어져 있던 토막은 그대로 잇는다(공구를 다시 부르는 줄까지). 아니면 쥔 공구가 다를 때만 바꾼다 */
    const plan = list.map(({ k, s }, at) => {
      const before = list[at - 1];
      const natural = before?.k === k && reads[k]!.segs.indexOf(before.s) === reads[k]!.segs.indexOf(s) - 1;
      const t = tool(k, s);
      return { k, s, t, natural, swap: natural || !before || tool(before.k, before.s) !== t };
    });
    // 644차: 공구를 바꾸지 않는 이음 가운데 정한 높이로 건너갈 수 있는 것 — 물러나는 줄과 첫 이동의 줄
    const { over } = ask;
    const low: Joined['low'] = { done: 0, stops: 0, high: [] };
    const lows = plan.map(({ k, s, natural, swap }, at): { up: string; first: number; z: number } | null => {
      const before = plan[at - 1];
      if (!over || !before || natural || swap) return null;
      const r = reads[k]!;
      const prev = { r: reads[before.k]!, s: before.s };
      const h = (p: number) => (n: number): number => maps[p]!.h.get(n) ?? n;
      const got = lowEntry({ ...prev, h: h(before.k) }, r, s, h(k));
      if (typeof got !== 'number') {
        low.high.push({ part: k, ...got });
        return null;
      }
      low.done++;
      const z = roundUp(over.z - over.rise[before.k]!, digits);
      const here = prev.r.doc.moves.points[prev.s.stay * 3 + 2]!;
      for (let i = prev.s.rest; i < prev.s.to; i++) if (ms(prev.r.w.row(i)).includes(1)) low.stops++;
      // 이미 더 높으면 그 높이를 적는다: 사이클에서 나온 높이(G98)를 다르게 읽는 기계에서도 낮은 데서 건너가지 않는다
      return { up: `G90 G0 Z${writeNum(Math.max(z, roundUp(here, digits)), '0.', digits, false)}`, first: got, z };
    });
    /** 645차: 앞 부품 뒤에서 비스듬히 내려오는 프로그램(하나에 한 번만 말한다) */
    const slants = new Set<number>();
    plan.forEach(({ k, s, t, natural, swap }, at) => {
      const r = reads[k]!;
      const map = maps[k]!;
      const lifted = lows[at]!;
      const leaves = !!lows[at + 1];
      const before = plan[at - 1];
      if (before && before.k !== k && !lifted && !slants.has(k)) {
        const line = slantOf(r.w, s);
        if (line >= 0) notes.push({ text: N_SLANT, line, part: k });
        if (line >= 0) slants.add(k);
      }
      let after: string[] = [];
      // 처음 프로그램의 첫 토막으로 시작하면 제 머리말이 있다
      if (before ? !natural : k > 0 || s !== r.segs[0]) {
        const [pre, post] = seam(before ? { r: reads[before.k]!, s: before.s } : null, r, s, map, returns, coded.includes(true), arcs, lifted ? lifted.up : null);
        say(k, `(PROGRAM ${k + 1} T${t})`, ...pre);
        after = post;
        // 630차: 앞 공구가 멈춘 자리를 이어받는 토막. 그 자리를 알면 적어 넣고, 모르면 말한다
        if (s.lean && before) {
          const at = heldLine(s, digits);
          if (!at || s.lean.line === s.call) throw new Stop({ ...leanWhy(s.lean), part: k } as JoinWhy);
          const back = [...(s.was.abs ? [] : ['G91']), ...(s.was.motion === 1 ? ['G1'] : [])].join(' ');
          after = [at, ...(back ? [back] : []), ...after];
          held.push(`T${t} ${at.slice(7)}`);
        }
      }
      /** 부를 T가 앞 토막에만 있던 줄(M6만 적음)에는 T를 적어 준다 */
      let bare = !natural && (at > 0 || s !== r.segs[0]);
      for (let i = s.from; i <= s.call; i++) if (has(r.w.row(i), 'T')) bare = false;
      /** 새 차례에서 다음에 바꿀 공구(마지막이면 처음 것) */
      const next = plan.slice(at + 1).find((x) => x.swap) ?? plan.find((x) => x.t !== t);
      for (let i = k ? s.from : Math.max(s.from, head); i < s.to; i++) {
        const row = r.w.row(i);
        const src = r.w.text(i);
        // 뒤 프로그램의 %와 프로그램 번호는 뺀다
        if (k && /^\s*%/.test(src)) continue;
        // 644차: 정한 높이로 건너가면 기계 끝으로 물리고 멈추던 줄은 뺀다(주석만 남긴다)
        if (row.words.length && quiet(row) && ((lifted && i < lifted.first) || (leaves && i >= s.rest))) {
          const note = commentsIn(src);
          if (note) out.push({ k, from: i, text: relabel(note, map) });
          continue;
        }
        let text: string;
        if (i <= s.call && (has(row, 'T') || ms(row).includes(6))) text = edited(r, i, map, names[k]!, { t: swap ? t : null, m6: swap, put: bare });
        else if (r.m6 && has(row, 'T') && !macro(row)) {
          staged = true;
          text = edited(r, i, map, names[k]!, { t: next?.t ?? null, m6: true });
        } else text = edited(r, i, map, names[k]!);
        if (k && i < r.segs[0]!.to && has(row, 'O')) {
          const o = word(row, 'O')!;
          text = relabel(apply(src, [{ at: o.at, end: o.end, text: '' }]), map);
        }
        if (lifted && i < lifted.first && !row.set) {
          const off = readRow(text).words.filter((w) => w.c === 'G' && w.v === 49);
          if (off.length) text = apply(text, off.map((w) => ({ at: w.at, end: w.end, text: '' })));
        }
        if (text === src) out.push({ k, from: i, text: null });
        else if (!empty(text)) out.push({ k, from: i, text });
        if (i === s.call) say(k, ...after);
      }
      // M30과 한 줄에 적은 것(G28 X0 Y0 M30)은 그 부품의 마지막 토막에 든다
      if (!leaves && s === r.segs[r.segs.length - 1] && r.w.row(r.w.end).words.some((w) => w.c !== 'N' && !ends(w))) {
        const text = edited(r, r.w.end, map, names[k]!, null, true);
        if (!empty(text)) out.push({ k, from: r.w.end, text });
      }
      order.push({ part: k, tool: t, swap });
      if (swap) changes.push([starts[k]! + s.call, t, 0]);
      for (const [line, n, main] of r.inner) if (main >= s.from && main < s.to) changes.push([starts[k]! + line, map.t.get(n) ?? n, 0]);
      // 처음에 이어져 있던 토막은 한 덩어리로 견준다
      const to = leaves ? s.stay : s.last;
      if (natural) chunks[chunks.length - 1]!.to = to;
      else chunks.push({ from: s.move, to, t: SAME, link: true, side: sides[k]!, apart: s !== r.segs[0], line: s.from, ...(lifted ? { low: lifted.z } : {}) });
    });
    // ── 끝 ──
    const last = r0.w.row(r0.w.end).words;
    if (last.every((w) => w.c === 'N' || (ends(w) && w.v !== 99))) out.push({ k: 0, from: r0.w.end, text: null });
    else say(0, last.some((w) => w.c === 'M' && w.v === 2) ? 'M2' : 'M30');
    let tail = r0.doc.source.lineCount;
    while (tail > r0.w.end + 1 && /^\s*%?\s*$/.test(r0.w.text(tail - 1))) tail--;
    for (const [k, r] of reads.entries())
      for (let i = r.w.end + 1; i < (k ? r.doc.source.lineCount : tail); i++) {
        const src = r.w.text(i);
        if (/^\s*%?\s*$/.test(src)) continue;
        const text = edited(r, i, maps[k]!, names[k]!);
        out.push({ k, from: i, text: text === src ? null : text });
      }
    for (let i = tail; i < r0.doc.source.lineCount; i++) out.push({ k: 0, from: i, text: null });

    // ── 끝 → 처음(630차) ──
    const relies = [...reads.map((r) => r.rely), added];
    const { rely } = r0;
    /** 첫 프로그램의 머리로 시작하지 않으면 이음이 거의 모두 적었다. 이음이 적지 않는 것은 좌표를 바꾸는 코드뿐이다 */
    const own = plan[0]!.k === 0 && plan[0]!.s === r0.segs[0];
    const has2 = (g: string): boolean => relies.some((r) => r.said.has(g));
    if (own) for (const [g, text] of [['feed', NO_OWN_FEED], ['speed', NO_OWN_SPEED]] as const) if (rely.used.has(g) && has2(g)) throw new Stop({ text, line: rely.used.get(g)!, part: 0 } as JoinWhy);
    const { lean } = r0.segs[0]!;
    if (own && lean) throw new Stop({ text: NO_OWN_PLACE(lean.axes.map((a) => 'XY'[a]).join(' · ')), line: lean.line, part: 0 } as JoinWhy);
    const unit = own && rely.used.has('unit') && coded.includes(true) ? [first.units === 'inch' ? 'G20' : 'G21'] : [];
    const modal = own ? opened(rely, relies, [['abs', 'G90'], ['plane', 'G17'], ['comp', 'G40'], ['long', 'G49'], ['cycle', 'G80'], ['per', 'G94'], ['ret', 'G98'], ['arc', 'G91.1'], ['motion', 'G0']]) : [];
    // G0은 켜 둔 고정 사이클도 끈다. LinuxCNC는 둘을 한 줄에 받지 않는다
    if (modal.includes('G0') && modal.includes('G80')) modal.splice(modal.indexOf('G80'), 1);
    const at54 = own && rely.used.has('wcs') && maps.some((m) => [...m.wcs.values()].some((v) => v !== 'G54')) ? ['G54'] : [];
    const frames = FRAMES.filter((g) => (!own || rely.used.has(g)) && relies.some((r) => r.said.get(g)?.has('on')));
    const top = [...unit, ...(modal.length ? [modal.join(' ')] : []), ...at54, ...frames];
    putTop(out, head, [...(ask.seats ?? []), ...top]);
    // 단위를 적은 것은 N_MM · N_INCH가 말한다
    if (top.length > unit.length) notes.push({ text: N_OPENED(top.slice(unit.length).join(' ')), line: -1, part: 0 });

    // ── 조심할 것 ──
    if (staged) notes.push({ text: N_STAGED, line: -1 });
    if (held.length) notes.push({ text: N_HELD(held.join(', ')), line: -1 });
    const long = reads.map((r) => where(r, (row) => gsOf(row).some((g) => g >= 43 && g < 45)) >= 0);
    for (const [k, r] of reads.entries()) {
      const stopAt = where(r, (row) => ms(row).includes(0));
      // 해석기는 파일의 어디서도 G43을 쓰지 않으면 알리지 않는다
      if (!coded[k] && coded.includes(true)) notes.push({ text: first.units === 'inch' ? N_INCH : N_MM, line: -1, part: k });
      if (!long[k] && long.includes(true)) notes.push({ text: N_NO_LENGTH, line: r.w.calls[0]?.line ?? -1, part: k });
      if (stopAt >= 0) notes.push({ text: N_STOP, line: stopAt, part: k });
      const last = k === reads.length - 1 && ask.order === 'part';
      for (const [g, name] of TUNING) {
        const on = (row: Row): boolean => gsOf(row).includes(g);
        const at = where(r, on);
        if (at >= 0 && (last ? reads.slice(0, 1) : reads).some((q) => where(q, on) < 0)) notes.push({ text: (last ? N_STAYS : N_LEFT_ON)(name), line: at, part: k });
      }
    }

    const { bytes: whole, source, rows, lost } = yield* assemble(parts, out, starts, (k, i) => reads[k]!.w.text(i));
    if (lost) notes.push({ text: N_CHARS, line: -1 });
    const swaps: Joined['swaps'] = [reads.reduce((n, r) => n + r.segs.length, 0), order.filter((x) => x.swap).length];
    return { ok: true, made: { bytes: whole, rows, source, starts, chunks, notes, maps, regs: reads.map((r) => r.tools), order, swaps, changes, digits: first.units === 'inch' ? 4 : 3, ...(over ? { low } : {}) } };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [{ part, ...e.why } as JoinWhy] };
    throw e;
  }
}
/** 새 파일의 줄 하나: 몇째 프로그램의 몇째 줄(더한 줄은 -1), 고친 글(그대로면 null) */
export interface Item {
  k: number;
  from: number;
  text: string | null;
}
/**
 * 630차: 지은 파일을 끝에서 처음으로 이어 다시 돌린 것이 처음과 다르면 그 줄과 까닭(NcOpenOptions.again으로 읽은 것만 본다). 되풀이해 돌리는 파일의 끝 → 처음의 이음은 한 번 읽은 것에는 나타나지 않는다
 */
export function rerunWhy(now: { again?: Again | null }, made: Pick<Joined, 'source' | 'starts'>): (JoinWhy & { what: string }) | null {
  const { again } = now;
  if (again === undefined) throw new Error('again으로 읽지 않은 파일입니다.');
  if (!again) return null;
  const from = again.line < 0 ? -1 : made.source[again.line]!;
  const part = from < 0 ? -1 : made.starts.reduce((n, s, k) => (s <= from ? k : n), 0);
  return { text: AGAIN_DIFFERS, what: `다시 돌리기 ${again.what}`, part, line: part < 0 ? -1 : from - made.starts[part]! };
}
/** 630차: 파일의 처음에 적을 줄들(많아야 열둘)을 at 자리에 */
export const putTop = (out: Item[], at: number, rows: readonly string[]): void => void out.splice(at, 0, ...rows.map((text): Item => ({ k: 0, from: -1, text })));
/** 줄의 차례를 바이트로 잇는다: 고치지 않은 줄은 처음 바이트 그대로이고, 부호화가 다른 프로그램의 글은 처음 프로그램의 것으로 다시 적는다 */
export function* assemble(parts: readonly JoinPart[], out: readonly Item[], starts: readonly number[], textOf: (k: number, line: number) => string): Generator<void, Pick<Joined, 'bytes' | 'source' | 'rows'> & { lost: boolean }> {
  const bases = parts.map((p) => editBase(p.bytes));
  const source = new Int32Array(out.length);
  const rows: PlaceRow[] = [];
  const bytes: Uint8Array[] = [];
  let lost = false;
  const [b0] = bases as [ReturnType<typeof editBase>];
  const mixed = (k: number): boolean => k > 0 && !bases[k]!.ascii && bases[k]!.encoding !== b0.encoding;
  for (let i = 0; i < out.length; ) {
    if (bytes.length % 64 === 63) yield;
    const { k } = out[i]!;
    const pieces: Piece[] = [];
    const base = mixed(k) ? b0 : bases[k]!;
    for (; i < out.length && out[i]!.k === k; i++) {
      const x = out[i]!;
      source[i] = x.from < 0 ? -1 : starts[k]! + x.from;
      if (x.text !== null) rows.push({ from: x.from, text: x.text, at: i, copy: k });
      const last = pieces[pieces.length - 1];
      if (mixed(k)) pieces.push({ text: x.text ?? textOf(k, x.from), from: -1 });
      else if (x.text !== null) pieces.push({ text: x.text, from: x.from });
      else if (last && 'n' in last && last.at + last.n === x.from) last.n++;
      else pieces.push({ at: x.from, n: 1 });
    }
    const got = editedBytes(base, pieces);
    lost ||= got.lost.length > 0;
    // BOM은 파일의 처음에만
    let one: Uint8Array = bytes.length ? got.bytes.subarray(base.start[0]) : got.bytes;
    // 줄 끝이 없는 파일의 마지막 줄
    if (i < out.length && one.length && one[one.length - 1] !== 10 && one[one.length - 1] !== 13) one = Uint8Array.from([...one, 10]);
    bytes.push(one);
  }
  const whole = new Uint8Array(bytes.reduce((n, x) => n + x.length, 0));
  bytes.reduce((n, x) => (whole.set(x, n), n + x.length), 0);
  return { bytes: whole, source, rows, lost };
}
/** 합치며 새로 나오는 것이 맞는 경고: 좌표계의 원점과 기계 끝의 자리를 모름, 따로 둔 D의 번호(이동마다의 H와 D는 견주기가 짝대로인지 본다), 길이 보정을 쓰지 않던 프로그램(N_NO_LENGTH) */
export const joinNotice = (t: string): boolean => /기계 좌표 쪽 이동|오프셋 값을 몰라|번호가 맞는지 확인하십시오$|공구 길이 보정\(G43 H\) 없이|공구 길이 보정을 끈\(G49\) 뒤 다시 켜지 않고/.test(t);

// ───────────────────────── 다른 부품을 지나는 자리 ─────────────────────────

/** 깎는 이동이 지나는 네모(공구 반지름까지)와 윗면(파일이 적은 소재, 없으면 가장 높이 깎은 데) */
export function boxOf(d: PlaceDoc & { stock?: { min: readonly number[]; max: readonly number[] } }, radius: (tool: number) => number, at: readonly [number, number, number?] = [0, 0]): JoinBox | null {
  const { moves: m, arcs } = d;
  const [min, max] = [[Infinity, Infinity], [-Infinity, -Infinity]] as [[number, number], [number, number]];
  let top = -Infinity;
  const see = (x: number, y: number, r: number): void => {
    for (const [k, v] of [x, y].entries()) {
      min[k] = Math.min(min[k]!, v - r + at[k]!);
      max[k] = Math.max(max[k]!, v + r + at[k]!);
    }
  };
  for (let i = 0; i < m.count; i++) {
    if (m.kind[i] === MOVE_RAPID || parks(m.flags[i]!)) continue;
    const r = radius(m.tool[i]!);
    const k = i * 3;
    see(m.points[k]!, m.points[k + 1]!, r);
    see(m.points[k + 3]!, m.points[k + 4]!, r);
    top = Math.max(top, Math.min(m.points[k + 2]!, m.points[k + 5]!));
    const g = m.arc[i]!;
    if (g >= 0 && !arcs.plane[g]) {
      const [cx, cy] = [arcs.center[g * 3]!, arcs.center[g * 3 + 1]!];
      const [x, y] = [m.points[k]! - cx, m.points[k + 1]! - cy];
      const n = Math.ceil(Math.abs(arcs.sweep[g]!) / 0.3);
      for (let q = 1; q < n; q++) {
        const a = (arcs.sweep[g]! * q) / n;
        see(cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a), r);
      }
    }
  }
  const { stock } = d;
  if (stock) {
    see(stock.min[0]!, stock.min[1]!, 0);
    see(stock.max[0]!, stock.max[1]!, 0);
    top = Math.max(top, stock.max[2]!);
  }
  return max[0] >= min[0] ? { min, max, top: top + (at[2] ?? 0) } : null;
}
/** 놓은 자리: X · Y와 원점의 높이 */
type Spot = readonly [number, number, number?];
/** 테이블에서 본 합친 파일의 이동. 해석기가 만들지 않은 건너감이 들어 있어 now.moves보다 많을 수 있다 */
interface Seated {
  count: number;
  points: Float64Array;
  center: Float64Array;
  part: Uint16Array;
  kind: Uint8Array;
  line: Uint32Array;
  tool: Int32Array;
  flags: Uint16Array;
  arc: Int32Array;
  /** now.moves의 몇째인가. 끼운 건너감은 바로 뒤의 것 */
  move: Uint32Array;
  /** 급속의 길이가 해석기가 본 것보다 긴 만큼 */
  more: number;
}
const WORDS = [/(?:^|[^A-Z])X\s*[-+.\d#[=]/, /(?:^|[^A-Z])Y\s*[-+.\d#[=]/, /(?:^|[^A-Z])Z\s*[-+.\d#[=]/];
/** 자리를 적은 것이 아닌 줄(기계 끝 · 휴지 · 값 넣기)과, 다른 데로 가는 줄, 사이클(Z는 구멍의 깊이다) */
const APART = /G\s*0*(?:4|10|28|30|53|92|153)(?![\d.])|SUPA|M\s*9[12](?!\d)/;
const AWAY = /M\s*0*(?:9[78]|198)(?!\d)|G\s*6[56](?!\d)|\bCALL\b/;
const CYCLES = /G\s*(?:7[3-9]|8[1-9])(?!\d)|CYCLE/;
/**
 * 새 파일의 이동을 저마다 그 부품을 놓은 자리로 옮긴 것(고정구에 닿는지 볼 때 — 613차 sim/fixture.ts).
 *
 * 644차: 해석기는 좌표계마다의 원점을 모르므로 모두 한 자리로 보고, 적힌 값이 앞과 같으면 이동을 만들지 않는다. 테이블에서는 그렇지 않다: 앞 부품이 X20에서 끝나고 다음 부품이 X20에서 시작하면 자리의 거리만큼 간다.
 * 거꾸로 적지 않은 축은 좌표계가 바뀌어도 그대로다. 그래서 부품이 바뀐 뒤에는 축마다 처음 적히는 줄을 글에서 찾고, 이동이 없던 건너감을 끼운다.
 */
export function seatedMoves(now: PlaceDoc, made: Pick<Joined, 'source' | 'starts'>, at: readonly (Spot | null)[]): Seated {
  const { moves: m, arcs, source: text } = now;
  const partOf = (line: number, was: number): number => {
    const from = made.source[line]!;
    if (from < 0) return was;
    let p = was;
    while (p && from < made.starts[p]!) p--;
    while (p + 1 < made.starts.length && from >= made.starts[p + 1]!) p++;
    return p;
  };
  let turns = 1;
  for (let i = 1, p = 0; i < m.count; i++) {
    const q = m.line[i] === m.line[i - 1] ? p : partOf(m.line[i]!, p);
    if (q !== p) turns++;
    p = q;
  }
  // 부품이 바뀔 때마다 축은 셋이라 끼우는 것은 많아야 넷이다
  const cap = m.count + turns * 4;
  const out: Seated = { count: 0, points: new Float64Array(cap * 3 + 3), center: arcs.center.slice(), part: new Uint16Array(cap), kind: new Uint8Array(cap), line: new Uint32Array(cap), tool: new Int32Array(cap), flags: new Uint16Array(cap), arc: new Int32Array(cap), move: new Uint32Array(cap), more: 0 };
  const w = [0, 0, 0];
  const set = [true, true, true];
  let [part, scanned, high] = [0, -1, false];
  const push = (x: number, y: number, z: number, p: number, i: number, kind: number, line: number, flags: number, arc: number): void => {
    const n = out.count++;
    out.part[n] = p;
    out.kind[n] = kind;
    out.line[n] = line;
    out.tool[n] = m.tool[i]!;
    out.flags[n] = flags;
    out.arc[n] = arc;
    out.move[n] = i;
    if (kind === MOVE_RAPID) out.more += Math.hypot(x - w[0]!, y - w[1]!, z - w[2]!);
    out.points[n * 3 + 3] = w[0] = x;
    out.points[n * 3 + 4] = w[1] = y;
    out.points[n * 3 + 5] = w[2] = z;
  };
  /** 그 줄들에서 이 부품이 적은 축을 찾는다. 줄마다 step을 부른다 */
  const say = (from: number, to: number, p: number, step = (_: number): void => {}): void => {
    for (let l = from; l <= to && !set.every(Boolean); l++) {
      if (made.source[l]! < 0 || partOf(l, p) !== p) continue;
      const t = sourceLine(text, l).replace(/\([^)]*\)|;.*$/g, ' ').toUpperCase();
      if (AWAY.test(t)) {
        set.fill(true);
        return step(l);
      }
      if (APART.test(t)) continue;
      for (const a of [0, 1, 2]) if (WORDS[a]!.test(t) && !(a === 2 && CYCLES.test(t))) set[a] = true;
      step(l);
    }
  };
  for (let i = 0; i < m.count; i++) {
    const [k, line] = [i * 3, m.line[i]!];
    const p = i && line === m.line[i - 1] ? part : partOf(line, part);
    const off = at[p] ?? [NaN, NaN, 0];
    const real = (n: number, a: number): number => m.points[n + a]! + (off[a] ?? 0);
    if (!i) for (const a of [0, 1, 2]) out.points[a] = w[a] = real(0, a);
    else if (p !== part) {
      set.fill(false);
      scanned = m.line[i - 1]!;
    }
    part = p;
    if (!(set[0] && set[1] && set[2])) {
      const f = high ? FLAG_MACHINE_EST : 0;
      // 이동이 없던 줄마다: X와 Y를 두 줄에 나눠 적었으면 꺾어 간다
      const step = (l: number): void => {
        const s = [0, 1, 2].map((a) => (set[a] ? real(k, a) : w[a]!));
        if (Math.hypot(s[0]! - w[0]!, s[1]! - w[1]!) > 1e-6) push(s[0]!, s[1]!, w[2]!, p, i, MOVE_RAPID, l, f, -1);
        if (Math.abs(s[2]! - w[2]!) > 1e-6) push(s[0]!, s[1]!, s[2]!, p, i, MOVE_RAPID, l, f, -1);
      };
      if (line > scanned) say(scanned + 1, line - 1, p, step);
      if (line >= scanned) say(line, line, p);
      else set.fill(true);
      for (const a of [0, 1, 2]) if (m.points[k + 3 + a] !== m.points[k + a]) set[a] = true;
      scanned = line;
    }
    if (m.kind[i] === MOVE_RAPID) out.more -= Math.hypot(m.points[k + 3]! - m.points[k]!, m.points[k + 4]! - m.points[k + 1]!, m.points[k + 5]! - m.points[k + 2]!);
    push(set[0] ? real(k + 3, 0) : w[0]!, set[1] ? real(k + 3, 1) : w[1]!, set[2] ? real(k + 3, 2) : w[2]!, p, i, m.kind[i]!, line, m.flags[i]!, m.arc[i]!);
    high = parks(m.flags[i]!) || !!(m.flags[i]! & FLAG_MACHINE_EST);
    const g = m.arc[i]!;
    if (g >= 0) for (const a of [0, 1, 2]) out.center[g * 3 + a] = arcs.center[g * 3 + a]! + (off[a] ?? 0);
  }
  return out;
}
/** 다른 부품의 네모를 그 윗면보다 낮게 지나는 급속: 새 파일의 이동과 줄 · 지나는 프로그램 · 지나가는 부품 */
interface Crossing {
  move: number;
  line: number;
  part: number;
  over: number;
}
/** boxes = 놓은 자리의 네모, at = 프로그램마다 놓은 자리(모르면 null). 일의 양은 이동 수 × 프로그램 수 */
export function* crossings(now: PlaceDoc, made: Pick<Joined, 'source' | 'starts'>, boxes: readonly (JoinBox | null)[], at: readonly (Spot | null)[], radius: (part: number, tool: number) => number, m = seatedMoves(now, made, at)): Generator<void, Crossing[]> {
  const out: Crossing[] = [];
  let [x, y, z] = [NaN, NaN, Infinity];
  for (let i = 0; i < m.count; i++) {
    if (i % 20000 === 19999) yield;
    const f = m.flags[i]!;
    const part = m.part[i]!;
    const k = i * 3;
    const machine = !!(f & FLAG_MACHINE);
    const [ex, ey] = machine ? [NaN, NaN] : [m.points[k + 3]!, m.points[k + 4]!];
    const high = parks(f) || !!(f & FLAG_MACHINE_EST);
    const ez = high ? Infinity : m.points[k + 5]!;
    if (Number.isNaN(x) || f & FLAG_START_EST) z = Infinity;
    if (m.kind[i] === MOVE_RAPID && Number.isFinite(ex) && Number.isFinite(x) && Math.hypot(ex - x, ey - y) > 1e-6) {
      const low = Math.min(z, ez);
      for (let q = 0; q < boxes.length; q++) {
        const b = boxes[q];
        if (q === part || !b || low >= b.top - 1e-6) continue;
        const r = radius(part, m.tool[i]!);
        if (hits(x, y, ex, ey, b, r)) out.push({ move: m.move[i]!, line: m.line[i]!, part, over: q });
      }
    }
    [x, y, z] = [ex, ey, ez];
  }
  return out;
}
/** 선분이 r만큼 넓힌 네모를 지나는가 */
function hits(x0: number, y0: number, x1: number, y1: number, b: JoinBox, r: number): boolean {
  let [t0, t1] = [0, 1];
  for (const [p, d, lo, hi] of [[x0, x1 - x0, b.min[0] - r, b.max[0] + r], [y0, y1 - y0, b.min[1] - r, b.max[1] + r]] as const) {
    if (Math.abs(d) < 1e-12) {
      if (p <= lo || p >= hi) return false;
      continue;
    }
    const [a, c] = [(lo - p) / d, (hi - p) / d];
    [t0, t1] = [Math.max(t0, Math.min(a, c)), Math.min(t1, Math.max(a, c))];
  }
  return t0 < t1 - 1e-12;
}
