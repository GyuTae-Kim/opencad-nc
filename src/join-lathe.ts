/**
 * 630차: 선반 프로그램 여럿을 한 파일로 잇는다(순수 셈 — 화면은 src/app/join-turn-ui.ts, 바이트 잇기는 join.ts assemble, 깎은 모양은 sim/turn-line.ts).
 *
 * 밀링(join.ts)과 다른 것:
 *
 * | 무엇 | 어떻게 |
 * |---|---|
 * | 놓는 데 | 다음 부품은 같은 봉의 척 쪽(-Z)이다. 원점을 그만큼 옮긴다: 작업 좌표계를 나누거나(G55 …), G10 L2의 값을 고치거나, G50 X Z(B · C 체계는 G92)의 Z를 고친다. 처음 프로그램이 쓰는 꼴을 따른다 |
 * | 공구 | T0101의 앞 두 자리(공구대의 자리)와 뒤 두 자리(보정)를 따로 옮긴다. 보정은 기계의 표라 다른 공구와 겹치면 새 번호로 |
 * | 이음 | 공구를 물리는 줄을 지어 넣지 않는다. 앞 토막이 끝난 자리에서 공구대를 돌리므로, 소재 안에서 끝난 토막 뒤에는 잇지 않는다 |
 * | 상태 | 회전수 한도 · 주속 일정 · 이송 방식 · 주축 · 절삭유 · 평면 가운데 앞 토막과 다른 것만 다시 적는다 |
 * | 차례 | 자리가 겹치는 두 토막과, 봉을 끊는 토막의 앞뒤는 적은 차례대로 둔다. 나머지만 공구마다 모은다 |
 *
 * **견주기**(checkTurned): 지은 파일을 다시 읽어 돈 줄의 차례 · 고친 낱말 · 원점 · 이동과 상태가 처음과 같고, 토막마다 걷어 낸 살과 급속이 닿은 줄과 마지막 모양이 같을 때만 낸다.
 *
 * 짐작하지 않는다: 뜻을 모르는 M 코드(척 · 심압대 …)가 든 프로그램은 공구마다 모으지 않고, 봉을 당기거나 뒤집어 무는 일은 짓지 않는다(멈춤 M0만 넣는다).
 *
 * 일의 양: 줄 수의 합 + 돈 블록의 수 + 이동 수 × 2(모양) + 토막 수의 제곱(차례의 앞뒤).
 */
import { apply, assemble, free, joinNotice, N_CHARS, N_GREEDY, NO_TOOL, NUMBER_VAR, ONE, OTHER, SAME_TWICE, putTop, SUB_TOOL, TOOK_INC, TOOK_NONE, UNITS, WCS_FULL, WCS_TAKEN, wcsNames, type Fix, type Item } from './join';
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, FLAG_MACHINE, FLAG_START_EST, MODAL_CSS, MODAL_INC, MOVE_ARC, MOVE_DRILL, MOVE_RAPID, type NcLatheSystem } from './model';
import { NO_OWN_PLACE, N_OPENED, N_STAYS, Rely, opened } from './opening';
import { EST, FLOW, NO_END, SKIP, STEP, Stop, bareText, gsOf, has, prelude, readRow, stop, writeNum, type PlaceDoc, type PlaceRow, type Row, type Word } from './place';
import { callOf, type Why } from './restart';
import type { SimMoves } from './sim/engine';
import type { TurnStock, TurnTool } from './sim/turn';
import { runPieces, solidsDiffer, type TurnPiece, type TurnRun } from './sim/turn-line';
import { turnSpins } from './sim/turn-setup';
import { STEP_CTRL, STEP_SET, type NcSteps } from './steps';
import { sourceLine } from './text';

export interface TurnDoc extends PlaceDoc {
  latheSystem?: NcLatheSystem;
  steps?: NcSteps;
  css?: readonly number[];
  threads?: readonly number[];
}
/** 앞 프로그램 뒤에 놓는 법: 같은 봉의 척 쪽 · 멈추고 다시 물림 · 같은 부품을 이어서 */
export type TurnWay = 'bar' | 'stop' | 'same';
export interface TurnPart {
  doc: TurnDoc;
  bytes: Uint8Array;
  /** 같은 파일을 여러 번 넣었으면 같은 번호 */
  file: number;
  way: TurnWay;
  /** way가 'bar'일 때: 앞 부품에서 척 쪽으로 옮기는 거리 */
  pitch: number;
  /** 작업 좌표계(null = 처음 프로그램의 것). G50으로 원점을 잡는 프로그램에서는 보지 않는다 */
  wcs: string | null;
  tools: readonly { number: number; tool: TurnTool }[];
  stock: TurnStock | null;
  /** 보정을 켠 이동의 노즈 중심 경로(그 문서의 좌표 — turn-setup.ts turnComp) */
  comp: { at: Int32Array; seg: Float64Array } | null;
  /** X에 적은 값 1이 반지름으로 몇인가(지름으로 적으면 0.5) */
  wide: number;
  /** 633차: 깎는 날이 가는 점(turn-setup.ts turnPoints — CYCLE93은 두 귀를 한 날의 자리로 옮긴 것). 없으면 문서의 것 */
  cut?: Float64Array;
  /** 홀로 깎은 것(aloneOf): 다 깎은 앞면의 Z와 봉을 끊은 자리 */
  alone: Alone | null;
}
export interface Alone {
  front: number;
  parted: [number, number] | null;
}
export interface TurnAsk {
  order: 'tool' | 'part';
  /** 봉의 바깥 반지름(넣지 않았으면 프로그램에서 어림한 것 가운데 가장 큰 것) */
  outer?: number | null;
  /** 같은 공구로 고른 것: 「프로그램:자리」 → 앞 프로그램의 「프로그램:자리」 */
  same: ReadonlyMap<string, string>;
}
interface TurnMap {
  /** 공구대의 자리 · 보정 번호 · 작업 좌표계 */
  st: Map<number, number>;
  off: Map<number, number>;
  wcs: Map<string, string>;
}
export interface TurnJoined<R extends Shaped = Read> {
  bytes: Uint8Array<ArrayBuffer>;
  rows: PlaceRow[];
  /** 새 줄 → 이은 처음 줄(starts[k] + 줄, 더한 줄은 -1) */
  source: Int32Array;
  starts: number[];
  notes: (Why & { part?: number })[];
  maps: TurnMap[];
  /** 프로그램마다 쓰는 [자리, 보정] */
  tools: [number, number][][];
  /** 프로그램마다 원점을 옮긴 거리(그 물림의 처음 프로그램에서)와, 작업 좌표계를 나눴으면 기계에 넣을 것 */
  shift: number[];
  offsets: { part: number; name: string; from: string; /** 다시 물린 부품이라 기계에서 새로 잡을 것이면 null */ z: number | null }[];
  order: { part: number; tool: number; swap: boolean; /** 633차: 이름으로 부르는 공구의 글(Sinumerik) */ name?: string }[];
  swaps: [number, number];
  segs: Seg[];
  /** 토막의 차례(segs의 번호) */
  list: number[];
  /** 일부러 뺀 줄(이은 줄 번호) */
  gone: ReadonlySet<number>;
  /** 부프로그램의 글을 함께 쓰는 앞 프로그램(없으면 -1) */
  share: readonly number[];
  style: Style;
  /** 633차: Sinumerik — 프로그램마다 공구(해석기의 번호) → 새 파일에서 부르는 글("ROUGH" · 5) */
  called?: ReadonlyMap<number, string>[];
  /** 633차: Sinumerik — 프로그램마다 원점을 옮긴 거리 가운데 TRANS로 적은 몫 */
  slid?: readonly number[];
  reads: readonly R[];
  /** 적은 차례대로 깎은 것 */
  runs: readonly GroupRun[];
}
export type TurnJoinResult<R extends Shaped = Read> = { ok: true; made: TurnJoined<R> } | { ok: false; whys: (Why & { part: number })[] };

// ───────────────────────── 까닭 ─────────────────────────

const DIALECT = '이 컨트롤러의 선반 프로그램은 합치지 않습니다. Fanuc · Haas · Sinumerik의 선반만 됩니다.';
export const NOT_LATHE = '밀링 프로그램입니다. 선반 프로그램끼리만 합칩니다.';
const OTHER_SYSTEM = 'G 코드 체계(A · B · C)가 처음 프로그램과 다릅니다. 같은 G92가 나사이기도 하고 최고 회전수이기도 해 합치지 않습니다.';
const T_FORM = '공구를 T0101처럼 자리 두 자리와 보정 두 자리로 적지 않았습니다. 어느 자리와 보정인지 정할 수 없습니다.';
export const COMP = '노즈 보정(G41 · G42)을 켠 채로 공구를 바꾸거나 끝납니다. G40을 넣은 뒤에 합치십시오.';
export const LEFT = (c: string): string => `${c}을(를) 켠 채로 공구를 바꾸거나 끝납니다. 끄는 줄을 넣은 뒤에 합치십시오.`;
const G10 = '이 G10은 고쳐 적을 수 없습니다. 작업 좌표계의 원점을 X와 Z로 적는 G10 L2만 됩니다.';
const G52 = 'G52로 좌표계를 옮깁니다. 부품마다 옮긴 원점과 겹쳐 어디를 깎는지 정할 수 없습니다.';
const RESET = '프로그램 가운데에서 원점을 다른 자리로 다시 잡습니다. 부품마다 옮긴 원점과 겹칩니다.';
const HAAS_SET = 'Haas에서 G50 X · Z가 원점을 어떻게 옮기는지 확인하지 못해 합치지 않습니다. G54 ~ G59로 원점을 잡은 뒤에 합치십시오.';
const STYLES = '처음 프로그램과 원점을 잡는 방법이 다릅니다(G50 X Z와 작업 좌표계). 어디가 같은 자리인지 알 수 없습니다.';
const START = '원점을 잡는 G50의 X · Z 값이 처음 프로그램과 다릅니다. 두 프로그램이 서로 다른 자리에서 시작하므로 이을 수 없습니다.';
const NO_SPOT = '앞에 깎는 공구가 기준점(G28)에서 끝나, G50으로 잡은 원점에서 얼마나 떨어져 있는지 알 수 없습니다.';
const NOT_HOME = '이 공구는 기준점(G28)에서 원점을 잡는데, 앞에 깎는 공구가 기준점에서 끝나지 않습니다.';
export const INSIDE = '공구를 소재 밖으로 물리지 않고 끝납니다. 거기서 공구대를 돌리면 소재에 부딪칩니다. 끝나기 앞에 물리는 줄을 넣은 뒤에 합치십시오.';
export const BORROW = (g: string): string => `첫 이동에 G 코드가 없어 앞의 ${g}을(를) 이어받습니다. 이 줄에 G0이나 G1을 적은 뒤에 합치십시오.`;
export const NO_FEED = '이송(F)을 적지 않고 깎습니다. 앞 프로그램의 이송으로 깎게 됩니다.';
export const NO_SPEED = '회전수(S)를 적지 않고 주축을 돌립니다. 앞 프로그램의 회전수로 돕니다.';
export const FOREIGN = (m: string): string => `기계마다 뜻이 다른 M 코드(${m})가 있어 공구마다 모을 수 없습니다. 척이나 심압대가 어떤 상태인지 앱은 모릅니다. 「부품마다 끝까지」를 고르십시오.`;
const TWO_OFF = (n: string): string => `공구 둘이 보정 ${n}번을 함께 써서, 그 가운데 하나만 다른 프로그램의 공구와 같다고 할 수 없습니다.`;
export const NO_WIDTH = (t: string): string => `${t}의 폭이나 지름을 몰라, 차례를 바꾼 뒤의 모양이 같은지 볼 수 없습니다. 「날의 폭과 지름」에 값을 넣거나 「부품마다 끝까지」를 고르십시오.`;
export const NO_STOCK = '이송으로 깎는 이동이 없어 소재의 크기를 어림할 수 없습니다.';
const EXTERNAL = '다른 기억 장치의 부프로그램(M198)을 부릅니다. 그 안에서 공구나 좌표계를 바꾸는지 알 수 없습니다.';
const PITCH = '다음 부품을 옮기는 거리를 0보다 크게 넣으십시오.';
export const SHORT = (more: string): string => `앞 부품을 자르는 날이 이 부품의 앞면보다 ${more} 더 안쪽까지 깎습니다. 옮기는 거리를 그만큼 늘리십시오.`;
export const MANY = '작업 좌표계를 여럿 쓰는 프로그램입니다. 「작업 좌표계」에서 처음 것과 다른 것을 고르십시오.';
const HUNG = '기준점(G28)에서 증분으로 잰 자리에서 깎습니다. 부품을 옮겨도 이 자리는 따라가지 않습니다. 이 줄 앞에 Z의 절대 좌표를 적은 뒤에 합치십시오.';
export const DIFFERS = '지은 파일을 다시 읽으니 이 줄의 움직임이 처음 프로그램과 다릅니다.';
export const CYCLE_LEFT = '이 사이클은 물러나는 거리나 절입을 스스로 적지 않아, 앞 프로그램이 적은 값으로 깎습니다. 홀로 돌릴 때와 길이 다릅니다. 이 사이클 앞에 그 값을 적은 뒤에 합치십시오.';
export const WARNED = '지은 파일을 읽으니 처음 파일에 없던 경고가 나옵니다.';
const SHAPE = '새 차례로 깎으면 이 공구가 걷어 내는 살이 처음과 다릅니다. 「부품마다 끝까지」를 고르십시오.';
const RAPID = '공구를 바꾼 자리에서 다가가는 급속이 소재를 지납니다. 앞 공구를 더 멀리 물리거나, 다가가는 줄을 X와 Z로 나누십시오.';

const N_OFFSET = (l: string): string => `두 프로그램이 같은 공구의 같은 보정 번호를 함께 씁니다(${l}). 그 번호의 보정 값이 두 프로그램에서 같았는지 확인하십시오.`;
export const N_TURRET = (l: string): string => `공구를 새 자리에 꽂고 보정을 넣으십시오: ${l}`;
export const N_CAP = (c: string): string => `앞 프로그램의 최고 회전수 ${c}이(가) 이 프로그램에도 남습니다. 홀로 돌릴 때는 한도가 없었습니다.`;
const N_CAP_AGAIN = (c: string): string => `뒤 프로그램의 최고 회전수 ${c}이(가) 파일을 다시 돌릴 때 처음 프로그램에도 남습니다. 홀로 돌릴 때는 한도가 없었습니다.`;
const N_NO_CAP = '최고 회전수(G50 S)를 적지 않고 주속 일정(G96)으로 가운데까지 깎습니다. 기계의 가장 높은 회전수까지 올라갑니다.';
export const N_LEFT = (m: string): string => `앞 프로그램이 쓴 ${m}을(를) 이 프로그램은 적지 않습니다. 기계마다 뜻이 다른 코드입니다. 척이나 심압대가 앞 프로그램이 끝난 상태 그대로여도 되는지 확인하십시오.`;
const N_PER = (g: string): string => `이송 방식을 적지 않은 프로그램입니다. 앱이 읽은 대로 ${g}을(를) 적었습니다.`;
export const N_SPOT = (l: string): string => `프로그램이 끝난 자리에서 바로 공구대를 돌립니다: ${l}. 긴 공구가 소재나 척에 닿지 않는지 확인하십시오.`;
export const N_STOP = '여기서 멈춥니다(M0). 부품을 다시 물린 뒤 이어서 돌리십시오.';
export const N_STOPPED = 'M0에서 멈춥니다. 이때 봉을 당기거나 다시 물리면 옮겨 둔 원점과 어긋납니다.';
export const N_UNKNOWN = (l: string): string => `폭이나 지름을 모르는 공구(${l})가 있어, 깎은 모양이 같은지는 보지 않았습니다. 차례는 바꾸지 않았습니다.`;
const N_LABEL = '줄 번호(N)가 다른 프로그램과 겹칩니다. 기계에서 N으로 줄을 찾을 때 앞의 것이 나옵니다.';
const N_BACK = '끝에서 원점을 처음 자리로 되돌리고 시작한 자리로 갑니다. 다음 봉도 같은 자리에서 시작합니다. 도중에 멈췄으면 공구대를 시작한 자리로 옮긴 뒤에 처음부터 돌리십시오.';
export const N_NOT_CUT = '봉을 끊는 이동을 찾지 못했습니다. 다음 부품과의 거리가 맞는지 확인하십시오.';
export const N_ORDER = '자리가 겹치거나 봉을 끊는 공구는 적은 차례대로 두었습니다.';

// ───────────────────────── 읽기 ─────────────────────────

/** 원점을 잡는 방법: 작업 좌표계 · 기준점에서 G50 · 시작한 자리에서 G50 */
type Style = 'wcs' | 'home' | 'start';
interface Modal {
  /** 켜진 이동(없으면 -1): 0 ~ 3 · 32 · 90 · 92 · 94(A 체계의 번호) */
  motion: number;
  plane: string;
  abs: string;
  per: string;
  comp: boolean;
  css: string;
  speed: string;
  cap: string;
  spin: string;
  cool: string;
  feed: string;
  wcs: string;
  frame: string;
}
const start = (): Modal => ({ motion: -1, plane: '', abs: '', per: '', comp: false, css: '', speed: '', cap: '', spin: '', cool: '', feed: '', wcs: '', frame: '' });
/** 토막이 끝난 자리(X는 반지름, Z — 프로그램의 좌표). home = 기준점으로 보냄 */
export interface Spot {
  x: number;
  z: number;
  home: [boolean, boolean];
}
export const spotKey = (p: Spot): string => `${p.x.toFixed(3)} ${p.z.toFixed(3)}`;
export interface Seg {
  k: number;
  /** 주 프로그램의 줄 [from, to)와 공구를 부르는 줄 */
  from: number;
  to: number;
  call: number;
  station: number;
  /** 돈 블록 [first, end)와 이동 [move, last) */
  first: number;
  end: number;
  move: number;
  last: number;
  was: Modal;
  now: Modal;
  /** 첫 이동까지 스스로 적은 것. bare = 첫 이동에 G가 없음 · borrow = 처음 깎는 줄까지 F가 없음 */
  sets: ReadonlySet<string>;
  lean: { axes: string; inc: string; line: number } | null;
  spot: Spot;
  /** 이 토막이 제 앞의 G28 없이 원점을 잡는 줄(없으면 -1)과, 들어올 때의 원점(G50이 적은 X · Z) */
  setAt: number;
  /** 첫 이동 앞에서 원점을 스스로 잡는가(다음 공구를 위해 토막의 끝에 적은 G50은 아니다) */
  own: boolean;
  origin: [number, number] | null;
}
/** 모양의 셈에 드는 것: 문서와, 이동마다 빼야 하는 화면의 원점 */
export type Shaped = Pick<Read, 'doc' | 'off'>;
export interface Read {
  k: number;
  doc: TurnDoc;
  sys: NcLatheSystem;
  rows: Lines;
  end: number;
  segs: Seg[];
  /** 공구대가 도는 자리의 차례 */
  seq: number[];
  /** 이 프로그램이 공구를 바꾸는 자리(적은 X와 Z) */
  turnsAt: Set<string>;
  style: Style | null;
  /** 처음 G50이 적은 X(지름 그대로) · Z와 그 줄 */
  preset: { x: number; z: number; line: number } | null;
  /** 원점을 잡는 줄(고칠 것), 지금 자리의 값을 다시 적기만 하는 줄(토막의 첫 이동 앞) */
  sets: Set<number>;
  again: Set<number>;
  wcs: string[];
  /** 작업 좌표계 → G10이 적은 [X, Z] */
  table: Map<string, [number | null, number | null]>;
  tens: Set<number>;
  subs: Set<number>;
  labels: Set<number>;
  numbers: Set<number>;
  foreign: Map<string, number>;
  pairs: Map<string, [number, number]>;
  /** 갈래나 변수가 있는 줄(없으면 -1) · 부프로그램 안에서 공구를 바꾸는 줄 */
  flow: number;
  inner: number;
  /** 처음 멈추는 줄(M0) */
  stopAt: number;
  /** 기준점에서 증분으로 잰 Z에서 깎는 줄(없으면 -1): 원점을 옮겨도 따라가지 않는다 */
  hung: number;
  /** 이동마다 화면의 원점(X, Z): 빼면 프로그램의 좌표다 */
  off: Float64Array;
  /** 적기 앞에 쓰는 갈래와 적은 코드들(opening.ts) */
  rely: Rely;
}

class Lines {
  private readonly rows: (Row | undefined)[] = [];
  constructor(private readonly doc: PlaceDoc) {}
  text(i: number): string {
    return sourceLine(this.doc.source, i);
  }
  row(i: number): Row {
    return (this.rows[i] ??= readRow(this.text(i)));
  }
}
const ms = (r: Row): number[] => r.words.flatMap((w) => (w.c === 'M' && w.v !== null ? [w.v] : []));
const word = (r: Row, c: string): Word | undefined => r.words.find((x) => x.c === c && !x.comma);
const AXES = ['X', 'Z', 'U', 'W'];
/** 체계마다의 코드 → A 체계의 뜻. 좌표 설정과 최고 회전수를 겸하는 것은 'set' */
type Code = number | 'set' | 'abs' | 'inc' | 'min' | 'rev' | 'unit';
const SHARED: Record<number, Code> = { 90: 'abs', 91: 'inc', 92: 'set', 94: 'min', 95: 'rev' };
function turnMeaning(g: number, sys: NcLatheSystem, thread: boolean): Code {
  if (sys === 'A') return g === 50 || (g === 92 && !thread) ? 'set' : g === 98 ? 'min' : g === 99 ? 'rev' : g === 20 || g === 21 ? 'unit' : g === 33 ? 32 : g;
  if (g in SHARED) return SHARED[g]!;
  if (g === 33) return 32;
  if (sys === 'B') return g === 77 ? 90 : g === 78 ? 92 : g === 79 ? 94 : g === 20 || g === 21 ? 'unit' : g === 98 || g === 99 ? 0.5 : g;
  return g === 20 ? 90 : g === 21 ? 92 : g === 24 ? 94 : g === 70 || g === 71 ? 'unit' : g >= 72 && g <= 78 ? g - 2 : g === 98 || g === 99 ? 0.5 : g;
}
const perCode = (sys: NcLatheSystem, rev: boolean): string => (sys === 'A' ? (rev ? 'G99' : 'G98') : rev ? 'G95' : 'G94');
const setCode = (sys: NcLatheSystem): string => (sys === 'A' ? 'G50' : 'G92');
const FRAMES_ON = new Set([12.1, 112, 7.1, 107, 68, 51.2, 101]);
const FRAMES_OFF = new Set([13.1, 113, 69, 50.2, 100]);
/** 켜는 코드 → 끄는 줄. 그 줄이 갈래의 이름이다 */
const FRAME: Record<number, string> = { 12.1: 'G13.1', 112: 'G113', 7.1: 'G7.1 C0.', 107: 'G107 C0.', 68: 'G69', 51.2: 'G50.2', 101: 'G100 X0. Z0.' };
const FRAMES = Object.values(FRAME);
const KNOWN_M = new Set([0, 1, 2, 3, 4, 5, 7, 8, 9, 30, 98, 99, 198]);
const WCS = (g: number): boolean => (g >= 54 && g < 60) || g === 154;

function wcsName(text: string, r: Row): { name: string; g: Word; p: Word | undefined } | null {
  const g = r.words.find((x) => x.c === 'G' && x.v !== null && WCS(x.v));
  if (!g) return null;
  const p = g.v === 54.1 || g.v === 154 ? word(r, 'P') : undefined;
  return { name: `G${text.slice(g.from, g.end).replace(/\s/g, '')}${p ? ` P${p.v}` : ''}`, g, p };
}
/** 작업 좌표계의 원점을 적는 G10의 자리: G10 L2 P1 = G54. 아니면 null */
function tenName(r: Row, haas: boolean): string | null {
  const [l, p] = [word(r, 'L')?.v, word(r, 'P')?.v];
  if (p === undefined || p === null || !Number.isInteger(p)) return null;
  if (l === 2) return p >= 1 && p <= 6 ? `G${53 + p}` : null;
  return l === 20 && p >= 1 ? `${haas ? 'G154' : 'G54.1'} P${p}` : null;
}
const tenWords = (name: string): string => (/ P/.test(name) ? `L20 P${name.split(' P')[1]}` : `L2 P${Number(name.slice(1)) - 53}`);
/** 번호 → 해석기가 이동마다 적는 좌표계 번호 */
const wcsIndex = (name: string): number => (name.includes(' P') ? 5 + Number(name.split(' P')[1]) : Number(name.slice(1)) - 54);

/** 프로그램 하나를 돈 차례대로 읽는다. whole = 공구마다 나누지 않고 온 프로그램을 토막 하나로 */
function* read(k: number, doc: TurnDoc, wide: number, whole: boolean): Generator<void, Read> {
  const s = doc.steps!;
  const { moves: m } = doc;
  const sys = doc.latheSystem ?? 'A';
  const rows = new Lines(doc);
  if (s.fault) throw new Stop(s.fault);
  const out: Read = { k, doc, sys, rows, end: -1, segs: [], seq: [], turnsAt: new Set(), style: null, preset: null, sets: new Set(), again: new Set(), wcs: [], table: new Map(), tens: new Set(), subs: new Set(), labels: new Set(), numbers: new Set(), foreign: new Map(), pairs: new Map(), flow: -1, inner: -1, stopAt: -1, hung: -1, off: new Float64Array(m.count * 2), rely: new Rely() };
  // ── 온 글에서: 번호 ──
  for (let i = 0; i < doc.source.lineCount; i++) {
    if (i % STEP === STEP - 1) yield;
    for (const x of rows.row(i).words) if (x.v !== null && 'OPNQ'.includes(x.c)) out.numbers.add(x.v % 10000).add(x.v);
    for (const g of rows.text(i).replace(/\([^)]*\)?/g, ' ').matchAll(/GOTO\s*(\d+)?/gi)) {
      if (g[1] === undefined) stop(NUMBER_VAR, i);
      out.labels.add(Number(g[1]));
    }
  }
  // ── 돈 차례에서 ──
  let f = 0;
  let [ox, oz] = [0, 0];
  let now = start();
  let seg = null as Seg | null;
  let sets = new Set<string>();
  /** 이 토막에서: 첫 이동 앞인가 · 적은 축 · 기준점으로 보낸 축 · F를 적었는가 · 깎았는가 */
  let [fresh, fed, cutting] = [true, false, false];
  let known: [boolean, boolean] = [false, false];
  let sent: [boolean, boolean] = [false, false];
  /** 지금 기준점에 있는 축, 프로그램이 아직 움직이지 않았는가 */
  let home: [boolean, boolean] = [false, false];
  let still = true;
  let hung = false;
  /** 처음 공구를 부르기 앞에 원점을 잡았다 */
  let early = false;
  /** 그 자리가 G28이 아니라 G53이 보낸 곳 */
  let odd = false;
  let origin: Seg['origin'] = null;
  let station = -1;
  const spot = (at: number): Spot => ({ x: at ? m.points[at * 3]! - out.off[at * 2 - 2]! : NaN, z: at ? m.points[at * 3 + 2]! - out.off[at * 2 - 1]! : NaN, home: [home[0], home[1]] });
  for (let q = 0; q < s.count; q++) {
    if (q % STEP === STEP - 1) yield;
    const line = s.line[q]!;
    const depth = s.depth[q]!;
    const row = rows.row(line);
    const text = rows.text(line);
    const [from, to] = [s.move[q]!, s.move[q + 1] ?? m.count];
    while (f < s.frames.length && s.frames[f]!.step <= q) {
      const x = s.frames[f++]!;
      if (x.xf) stop(LEFT('좌표 회전'), line);
      [ox, oz] = [x.off[0], x.off[2]];
    }
    for (let i = from; i < to; i++) [out.off[i * 2], out.off[i * 2 + 1]] = [ox, oz];
    if (s.flags[q]! & (STEP_CTRL | STEP_SET) || row.flow || row.set) {
      if (out.flow < 0) out.flow = line;
      continue;
    }
    if (!row.words.length) continue;
    if (row.odd !== null) stop(`뜻을 읽지 못한 「${row.odd}」이(가) 있습니다.`, line);
    // ── 낱말마다의 값(식이면 셈한 것) ──
    const values = s.words.get(q);
    const value = new Map<Word, number>();
    for (const [i, w] of row.words.entries()) {
      if (!i && w.c === 'N') continue;
      value.set(w, w.v ?? values?.[value.size * 2 + 1] ?? NaN);
      if (w.v === null && out.flow < 0) out.flow = line;
    }
    const codes = ms(row);
    // ── 공구 ──
    const t = word(row, 'T');
    if (t) {
      if (t.v === null) stop(NUMBER_VAR, line);
      if (t.v! >= 10000 || (t.v! > 0 && t.v! < 100)) stop(T_FORM, line);
      const [to2, offset] = [Math.floor(t.v! / 100), t.v! % 100];
      if (to2) out.pairs.set(`${to2}:${offset}`, [to2, offset]);
      if (to2 && to2 !== station) {
        station = to2;
        const p = spot(from);
        if (out.seq.length && !p.home[0] && !p.home[1]) out.turnsAt.add(spotKey(p));
        out.seq.push(to2);
        if (depth && out.inner < 0) out.inner = line;
        if (!seg || (!whole && !depth)) {
          if (row.skip) stop(SKIP, line);
          if (seg && line <= seg.call) stop(FLOW, line);
          let head = line;
          while (seg && head > seg.call + 1 && prelude(rows.row(head - 1))) head--;
          // 부르는 줄 앞의 준비(주석 · M1)도 이 토막의 것이다
          let first = q;
          while (seg && first > seg.first && s.line[first - 1]! >= head && s.line[first - 1]! < line && !s.depth[first - 1]) first--;
          const had = seg;
          if (had) Object.assign(had, { end: first, last: from, now, spot: spot(from) });
          sets = had ? new Set() : sets;
          seg = { k, from: had ? head : 0, to: -1, call: line, station: to2, first: had ? first : 0, end: s.count, move: had ? from : 0, last: m.count, was: had ? now : start(), now, sets, lean: null, spot: spot(from), setAt: -1, own: !had && early, origin: had ? origin : null };
          if (had) [fresh, fed, cutting, known, sent] = [true, false, false, [false, false], [false, false]];
          out.segs.push(seg);
        }
      }
    }
    // ── 켜고 끄는 것 ──
    const next = { ...now };
    const put = <C extends keyof Modal>(c: C, v: Modal[C]): void => {
      next[c] = v;
      if (fresh) sets.add(c);
    };
    const xz = AXES.filter((c) => has(row, c));
    const means = gsOf(row).map((g) => [turnMeaning(g, sys, xz.length > 0 && has(row, 'F')), g] as const);
    const is = (v: Code): boolean => means.some(([c]) => c === v);
    if (means.some(([, g]) => g === 65 || g === 66)) {
      const p = word(row, 'P');
      if (!p || p.v === null) stop(NUMBER_VAR, line);
      out.subs.add(p!.v!);
      continue;
    }
    // ── 적은 것과 쓰는 것(630차: 끝 → 처음의 이음) ──
    const { rely } = out;
    const tell = (group: string, code: string): void => rely.say(group, code, row.skip);
    for (const [c, g] of means) {
      if (c === 'unit') tell('unit', `G${g}`);
      else if (c === 'abs' || c === 'inc') tell('abs', c === 'abs' ? 'G90' : 'G91');
      else if (c === 'min' || c === 'rev') tell('per', perCode(sys, c === 'rev'));
      else if (typeof c === 'number' && (c <= 3 || c === 32 || ((c === 90 || c === 92 || c === 94) && (xz.length || sys !== 'A')))) tell('motion', `G${g}`);
      else if (g >= 17 && g <= 19) tell('plane', `G${g}`);
      else if (g >= 40 && g <= 42) tell('comp', `G${g}`);
      else if (g === 96 || g === 97) tell('css', `G${g}`);
      else if (c === 'set' && has(row, 'S')) tell('cap', `S${Number(value.get(word(row, 'S')!)!.toFixed(3))}`);
      const off = FRAME[g] ?? FRAMES.find((x) => x.split(' ')[0] === `G${g}`);
      if (off) tell(off, !FRAME[g] || (/ C0/.test(off) && word(row, 'C')?.v === 0) ? off : 'on');
    }
    if (means.some(([, g]) => WCS(g))) tell('wcs', wcsName(text, row)!.name);
    if (xz.length && !means.some(([c]) => c === 4 || c === 10 || c === 'set')) {
      rely.use(line, 'unit', 'abs');
      const machine = is(28) || is(30) || is(53);
      if (!machine) rely.use(line, 'wcs', 'comp', ...FRAMES);
      const cycle = means.some(([c]) => typeof c === 'number' && c >= 70 && c <= 76);
      if (!machine && !cycle) rely.use(line, 'motion');
      let cuts = cycle;
      for (let i = from; i < to && !cuts; i++) cuts = m.kind[i] !== MOVE_RAPID;
      if (cuts || (!machine && now.motion > 0 && !is(0))) rely.use(line, 'per', 'plane', 'css', 'cap');
    }
    if (codes.includes(3) || codes.includes(4)) rely.use(line, 'css');
    for (const [c, g] of means) {
      if (c === 'abs' || c === 'inc') put('abs', c === 'abs' ? 'G90' : 'G91');
      else if (c === 'min' || c === 'rev') put('per', perCode(sys, c === 'rev'));
      else if (c === 0 || c === 1 || c === 2 || c === 3 || c === 32 || ((c === 90 || c === 92 || c === 94) && (xz.length || sys !== 'A'))) put('motion', c);
      else if (g === 17 || g === 18 || g === 19) put('plane', `G${g}`);
      else if (g >= 40 && g <= 42) put('comp', g !== 40);
      else if (g === 96 || g === 97) put('css', `G${g}`);
      else if (g === 52) stop(G52, line);
      else if (FRAMES_ON.has(g)) next.frame = (g === 7.1 || g === 107) && word(row, 'C')?.v === 0 ? '' : `G${g}`;
      else if (FRAMES_OFF.has(g)) next.frame = '';
      else if (WCS(g)) {
        const w = wcsName(text, row)!;
        if (w.p && w.p.v === null) stop(NUMBER_VAR, line);
        put('wcs', w.name);
        if (!out.wcs.includes(w.name)) out.wcs.push(w.name);
      }
    }
    const [S, F] = [word(row, 'S'), word(row, 'F')];
    if (S && is('set')) put('cap', `S${Number(value.get(S)!.toFixed(3))}`);
    else if (S && !is(4)) put('speed', `S${Number(value.get(S)!.toFixed(3))}`);
    if (F && !is(4)) {
      put('feed', F.v === null ? `F${Number(value.get(F)!.toFixed(6))}` : text.slice(F.at, F.end).toUpperCase().replace(/\s/g, ''));
      fed = true;
    }
    for (const c of codes) {
      if (c >= 3 && c <= 5) put('spin', `M${c}`);
      else if (c >= 7 && c <= 9) put('cool', `M${c}`);
      else if (c === 0 && out.stopAt < 0) out.stopAt = line;
      else if (!KNOWN_M.has(c) && !out.foreign.has(`M${c}`)) out.foreign.set(`M${c}`, line);
    }
    // ── 자리 ──
    // G70 ~ G73의 U · W는 자리가 아니라 여유와 절입이다
    const shape = means.some(([c]) => typeof c === 'number' && c >= 70 && c <= 73);
    const val = (c: string): number | null => (shape || !has(row, c) ? null : value.get(word(row, c)!)!);
    const [ax, az] = [val('X') !== null || val('U') !== null, val('Z') !== null || val('W') !== null];
    if (is(28) || is(30) || is(53)) {
      const all = !ax && !az;
      for (const [a, on] of [ax, az].entries()) if (on || all) known[a] = sent[a] = home[a] = true;
      if (is(53)) sent = [false, false];
      if (az || all) hung = true;
      odd = is(53);
      still = false;
    } else if (is(10)) {
      const name = tenName(row, doc.dialect === 'haas');
      const [x, z] = [val('X'), val('Z')];
      if (!name || depth || next.abs === 'G91' || val('U') !== null || val('W') !== null || row.words.some((w) => w.v === null) || (x === null && z === null)) stop(G10, line);
      const had = out.table.get(name!);
      out.table.set(name!, [x ?? had?.[0] ?? null, z ?? had?.[1] ?? null]);
      out.tens.add(line);
    } else if (is('set') && xz.length) {
      const [x, z] = [val('X'), val('Z')];
      if (doc.dialect === 'haas') stop(HAAS_SET, line);
      if (x === null || z === null || row.words.some((w) => w.v === null) || depth || row.skip || (odd && home[0])) stop(RESET, line);
      const style: Style | null = home[0] && home[1] ? 'home' : still ? 'start' : null;
      if (!style) {
        // 지금 자리의 값을 그대로 다시 적은 것은 아무것도 바꾸지 않는다
        const p = spot(from);
        if (home[0] || home[1] || out.style !== 'start' || Math.abs(p.x / wide - x!) > 2e-3 || Math.abs(p.z - z!) > 2e-3) stop(RESET, line);
        if (seg && fresh) out.again.add(line);
      } else {
        if ((out.style && out.style !== style) || (style === 'start' && out.preset)) stop(RESET, line);
        out.style = style;
        out.sets.add(line);
        if (!seg) early = true;
        else if (fresh) seg.own = true;
        if (seg && fresh && !(sent[0] && sent[1])) seg.setAt = line;
      }
      out.preset ??= { x: x!, z: z!, line };
      origin = [x!, z!];
    } else if (!is(4) && (ax || az || to > from)) {
      still = false;
      let first = from;
      while (first < to && m.kind[first] === MOVE_RAPID) first++;
      const cuts = first < to;
      if (seg && !seg.lean) {
        const inc = (['U', 'W', 'X', 'Z'] as const).find((c, i) => val(c) !== null && !known[i % 2] && (i < 2 || next.abs === 'G91'));
        const drill = cuts && m.kind[first] === MOVE_DRILL;
        const left = [!known[0] && !(drill && ax) ? 'X' : '', !known[1] && !(drill && az) ? 'Z' : ''].filter(Boolean).join(' · ');
        if (inc) seg.lean = { axes: left, inc, line };
        // 프로그램의 처음에 이송으로 다가가면 어디서 오는지 몰라 이동이 나오지 않는다
        else if ((cuts || (next.motion > 0 && to === from)) && left) seg.lean = { axes: left, inc: '', line };
      }
      for (const [a, on] of [ax, az].entries()) if (on) [known[a], home[a], sent[a]] = [true, false, false];
      const [there, was] = [val('Z') !== null && next.abs !== 'G91', hung];
      if (there) hung = false;
      // 이송으로 시작하는 줄과 사이클은 떠나는 자리도 부품의 것이어야 한다
      if (cuts && (first === from || s.turns.get(q)?.code ? was : hung) && out.hung < 0) out.hung = line;
      if (fresh && !means.some(([c]) => typeof c === 'number' && (c <= 3 || c === 32 || (c >= 70 && c <= 94 && c !== 80)))) sets.add('bare');
      if (cuts && seg) {
        if (!next.feed) stop(NO_FEED, line);
        if ((next.spin === 'M3' || next.spin === 'M4') && !next.speed) stop(NO_SPEED, line);
        if (!cutting && !fed) sets.add('borrow');
        cutting = true;
      }
      fresh = false;
    }
    // ── 부르기와 가리키는 번호 ──
    const p = word(row, 'P')?.v ?? null;
    if (codes.includes(198)) stop(EXTERNAL, line);
    if (codes.includes(98)) {
      if (p === null) stop(NUMBER_VAR, line);
      out.subs.add(callOf(doc, p!, word(row, 'L')?.v ?? null, (n) => out.numbers.has(n))[0]);
    }
    if (shape && has(row, 'P') && has(row, 'Q')) for (const c of ['P', 'Q']) {
      const w = word(row, c)!;
      if (w.v === null) stop(NUMBER_VAR, line);
      out.labels.add(w.v!);
    }
    if (codes.includes(99) && p !== null) out.labels.add(p);
    if (row.skip && (codes.some((c) => c === 30 || c === 2 || c === 98 || c === 99) || is('set') || is(10) || means.some(([, g]) => WCS(g)))) stop(SKIP, line);
    now = next;
    if (!depth && (codes.includes(30) || codes.includes(2) || codes.includes(99))) {
      out.end = line;
      if (seg) Object.assign(seg, { end: q + 1, last: to, now, spot: spot(to) });
      break;
    }
  }
  if (out.end < 0) stop(NO_END, -1);
  if (!out.segs.length) stop(NO_TOOL, -1);
  out.segs.forEach((x, i) => (x.to = out.segs[i + 1]?.from ?? out.end));
  out.style ??= 'wcs';
  if (out.style !== 'wcs' && (out.wcs.length || out.table.size)) stop(RESET, out.preset!.line);
  return out;
}

// ───────────────────────── 번호 ─────────────────────────

const no = (text: string, line: number, k: number): never => {
  throw new Stop({ text, line, part: k } as Why & { part: number });
};
const two = (n: number): string => String(n).padStart(2, '0');
/** 공구대의 자리와 보정 번호의 짝. 앞 프로그램의 번호는 그대로 둔다 */
function mapsOf(reads: readonly Read[], parts: readonly TurnPart[], same: TurnAsk['same'], notes: TurnJoined['notes']): TurnMap[] {
  const maps = reads.map((): TurnMap => ({ st: new Map([[0, 0]]), off: new Map([[0, 0]]), wcs: new Map() }));
  const pairs = reads.map((r) => [...r.pairs.values()]);
  /** 어느 프로그램에든 적힌 번호: 새로 매기는 번호는 이것을 피한다 */
  const written = { st: new Set(pairs.flat().map((x) => x[0])), off: new Set(pairs.flat().map((x) => x[1])) };
  /** 새 번호를 쓰는 것: 자리, 보정 → 그 자리들 */
  const taken = new Set<number>();
  const regs = new Map<number, Set<number>>();
  const shared: string[] = [];
  const moved: string[] = [];
  const fresh = (used: Set<number>, like: number): number => {
    const n = like && !used.has(like) ? like : free(used);
    used.add(n);
    return n;
  };
  reads.forEach((r, k) => {
    const map = maps[k]!;
    const roots = new Set<string>();
    const mine = new Set(pairs[k]!.map((x) => x[0]));
    const before = new Set(taken);
    for (const s of mine) {
      const root = same.get(`${k}:${s}`);
      if (root && roots.has(root)) no(SAME_TWICE, r.segs.find((x) => x.station === s)?.call ?? -1, k);
      if (root) roots.add(root);
      const [rk, rs] = root ? (root.split(':').map(Number) as [number, number]) : [-1, -1];
      const to = root ? maps[rk]!.st.get(rs)! : before.has(s) ? fresh(written.st, 0) : s;
      map.st.set(s, to);
      taken.add(to);
      if (to !== s && !root && !moved.includes(`T${two(to)}`)) moved.push(`T${two(to)}`);
    }
    // 이 프로그램의 보정 번호마다 그것을 쓰는 자리들
    const users = new Map<number, number[]>();
    for (const [s, o] of pairs[k]!) if (o) users.set(o, [...(users.get(o) ?? []), s]);
    const had = new Map([...regs].map(([o, l]) => [o, new Set(l)]));
    for (const [o, list] of users) {
      /** 앞 프로그램 가운데 같은 공구를 같은 번호로 쓰는 것이 있으면 같은 칸이다 */
      const roots2 = new Set(list.map((s) => {
        let j = 0;
        while (j < k && !pairs[j]!.some((y) => y[1] === o && maps[j]!.st.get(y[0]) === map.st.get(s))) j++;
        return j < k ? maps[j]!.off.get(o)! : 0;
      }));
      if (roots2.size > 1) no(TWO_OFF(two(o)), r.segs.find((x) => list.includes(x.station))?.call ?? -1, k);
      const [root] = roots2;
      const st = map.st.get(list[0]!)!;
      let to = root || o;
      if (!root && had.has(o)) to = fresh(written.off, o === list[0] && !had.has(st) ? st : 0);
      map.off.set(o, to);
      if (root) {
        const text = `T${two(st)}${two(to)}`;
        if (!shared.includes(text) && !reads.some((_, j) => j < k && parts[j]!.file === parts[k]!.file)) shared.push(text);
      }
      const now = regs.get(to) ?? new Set();
      for (const s of list) now.add(map.st.get(s)!);
      regs.set(to, now);
    }
  });
  if (shared.length) notes.push({ text: N_OFFSET(shared.join(' · ')), line: -1 });
  if (moved.length) notes.push({ text: N_TURRET(moved.join(' · ')), line: -1 });
  return maps;
}

/** 봉에서 옮긴 만큼(그 물림의 처음 프로그램에서)과, 몇 번째 물림인가 */
export function placed(parts: readonly TurnPart[]): { shift: number[]; group: number[] } {
  const [shift, group]: [number[], number[]] = [[], []];
  const one = parts[0]!.doc.units === 'inch' ? 1e4 : 1e3;
  parts.forEach((p, k) => {
    const back = k ? shift[k - 1]! : 0;
    if (k && p.way === 'bar' && !(p.pitch > 0)) no(PITCH, -1, k);
    shift.push(!k || p.way === 'stop' ? 0 : p.way === 'bar' ? Math.round((back - p.pitch) * one) / one : back);
    group.push(k ? group[k - 1]! + (p.way === 'stop' ? 1 : 0) : 0);
  });
  return { shift, group };
}
/** 작업 좌표계: 프로그램이 쓰는 것마다 새 이름. 원점이 같은 앞 프로그램과는 나눠 쓴다 */
function wcsOf(reads: readonly Read[], parts: readonly TurnPart[], maps: TurnMap[], shift: readonly number[], group: readonly number[]): void {
  const names = wcsNames(reads[0]!.doc.dialect);
  const used = new Map<string, number>();
  reads.forEach((r, k) => {
    const own = r.wcs.length ? r.wcs : ['G54'];
    const ask = parts[k]!.wcs;
    if (!k || (ask === null && shift[k] === shift[0] && group[k] === group[0])) {
      if (k && own.length > 1) no(MANY, -1, k);
      const base = reads[0]!.wcs[0] ?? 'G54';
      for (const n of own) {
        maps[k]!.wcs.set(n, k ? base : n);
        used.set(k ? base : n, used.get(k ? base : n) ?? k);
      }
      return;
    }
    const mine: string[] = [];
    own.forEach((n, i) => {
      const to = i || ask === null ? names.slice(i ? names.indexOf(mine[0]!) : 0).find((x) => !used.has(x) && !mine.includes(x)) : ask;
      if (!to) return no(WCS_FULL, -1, k);
      const j = used.get(to);
      // 같은 자리에 놓인 프로그램끼리는 좌표계를 나눠 쓸 수 있다
      if (j !== undefined && (shift[j] !== shift[k] || (own.length > 1 && i)) && !(group[j] !== group[k] && shift[j] === shift[k])) no(WCS_TAKEN(to), -1, k);
      mine.push(to);
      maps[k]!.wcs.set(n, to);
    });
    for (const n of mine) used.set(n, used.get(n) ?? k);
  });
}

// ───────────────────────── 봉의 모양 ─────────────────────────

/** 앞 토막이 끝난 자리에서 처음 깎는 데까지 다가가는 급속의 점 [x, z, x, z, …](봉의 자리). est = 떠나는 자리를 모름 */
export interface Lead {
  est: boolean;
  at: number[];
}
/** 토막 seg의 이동을 봉의 자리로. lead = 처음 깎는 이동까지 다가가는 길(null = 그 프로그램의 것) */
export function pieceOf(part: TurnPart, off: Float64Array, seg: Pick<Seg, 'move' | 'last'>, shift: number, id: (tool: number) => number, lead: Lead | null): TurnPiece & { from: number } {
  const { moves: m, arcs, threads = [] } = part.doc;
  let head = seg.move;
  while (head < seg.last && m.kind[head] === MOVE_RAPID) head++;
  const pts = part.cut ?? m.points;
  const x = (i: number, end: boolean): number => pts[(i + (end ? 1 : 0)) * 3]! - off[i * 2]!;
  const z = (i: number, end: boolean): number => pts[(i + (end ? 1 : 0)) * 3 + 2]! - off[i * 2 + 1]! + shift;
  const from = lead ? head : seg.move;
  const extra = lead ? lead.at.length / 2 - 1 : 0;
  const count = Math.max(0, seg.last - from) + Math.max(0, extra);
  const points = new Float64Array(count * 3 + 3);
  const [kind, flags, tool, arc] = [new Uint8Array(count), new Uint16Array(count), new Int32Array(count), new Int32Array(count).fill(-1)];
  const [center, plane, sweep]: [number[], number[], number[]] = [[], [], []];
  const t = m.count ? id(m.tool[Math.min(from, m.count - 1)]!) : 0;
  if (lead) {
    for (let i = 0; i < lead.at.length / 2; i++) [points[i * 3], points[i * 3 + 2]] = [lead.at[i * 2]!, lead.at[i * 2 + 1]!];
    // 다가간 끝은 처음 깎는 이동이 떠나는 데다. 셈의 끝자리가 달라 비스듬한 길이 되지 않게 그 값을 그대로 쓴다
    if (from < seg.last) {
      const end = [x(from, false), z(from, false)] as const;
      if (Math.abs(points[extra * 3]! - end[0]) < 1e-6 && Math.abs(points[extra * 3 + 2]! - end[1]) < 1e-6) [points[extra * 3], points[extra * 3 + 2]] = end;
    }
    for (let i = 0; i < extra; i++) [kind[i], flags[i], tool[i]] = [MOVE_RAPID, i || !lead.est ? 0 : FLAG_START_EST, t];
  } else if (count) [points[0], points[2]] = [x(from, false), z(from, false)];
  const at = new Int32Array(count + 1);
  const seg2: number[] = [];
  for (let i = from, n = Math.max(0, extra); i < seg.last; i++, n++) {
    [points[n * 3 + 3], points[n * 3 + 4], points[n * 3 + 5]] = [x(i, true), m.points[i * 3 + 4]!, z(i, true)];
    [kind[n], flags[n], tool[n]] = [m.kind[i]!, m.flags[i]!, id(m.tool[i]!)];
    const g = m.arc[i]!;
    if (g >= 0) {
      arc[n] = plane.length;
      center.push(arcs.center[g * 3]! - off[i * 2]!, arcs.center[g * 3 + 1]!, arcs.center[g * 3 + 2]! - off[i * 2 + 1]! + shift);
      plane.push(arcs.plane[g]!);
      sweep.push(arcs.sweep[g]!);
    }
    at[n] = seg2.length / 4;
    const { comp } = part;
    if (comp) for (let q = comp.at[i]!; q < comp.at[i + 1]!; q++) seg2.push(comp.seg[q * 4]! - off[i * 2 + 1]! + shift, comp.seg[q * 4 + 1]! - off[i * 2]!, comp.seg[q * 4 + 2]! - off[i * 2 + 1]! + shift, comp.seg[q * 4 + 3]! - off[i * 2]!);
    at[n + 1] = seg2.length / 4;
  }
  const own: number[] = [];
  for (let q = 0; q < threads.length; q += 2) {
    const [a, b] = [Math.max(threads[q]!, from), Math.min(threads[q + 1]!, seg.last)];
    if (a < b) own.push(a - from + Math.max(0, extra), b - from + Math.max(0, extra));
  }
  const moves: SimMoves = { count, kind, points, tool, flags, arc, arcCenter: Float64Array.from(center), arcPlane: Uint8Array.from(plane), arcSweep: Float64Array.from(sweep) };
  return { moves, threads: Int32Array.from(own), comp: seg2.length ? { at, seg: Float64Array.from(seg2) } : null, tools: part.tools.map((x2) => ({ number: id(x2.number), tool: x2.tool })), from: from - Math.max(0, extra) };
}
/** 그 물림에 든 프로그램들의 소재를 한 봉으로 */
function barOf(parts: readonly TurnPart[], shift: readonly number[], of: readonly number[]): TurnStock | null {
  const l = of.flatMap((k) => (parts[k]!.stock ? [{ ...parts[k]!.stock!, k }] : []));
  if (!l.length) return null;
  return l.reduce((a: TurnStock, b) => ({ outer: Math.max(a.outer, b.outer), inner: Math.min(a.inner, b.inner), back: Math.min(a.back, b.back + shift[b.k]!), front: Math.max(a.front, b.front + shift[b.k]!) }), { outer: 0, inner: Infinity, back: Infinity, front: -Infinity });
}
/** 프로그램마다의 공구 번호를 겹치지 않게(이름으로 부르는 공구는 100,000부터다) */
export const TOOL_SPAN = 1_000_000;
export const idOf = (k: number) => (t: number): number => (k + 1) * TOOL_SPAN + t;

/** 한 물림을 적은 차례대로 깎은 것: 토막마다의 사실과 봉. 견줄 처음 차례다. 나사만 깎는 물림이면 소재를 몰라 비어 있다 */
export interface GroupRun {
  of: number[];
  segs: number[];
  cut: { stock: TurnStock; run: TurnRun } | null;
}
export function* referenceRun(parts: readonly TurnPart[], reads: readonly Shaped[], segs: readonly Seg[], shift: readonly number[], group: readonly number[], outer: number | null): Generator<void, GroupRun[]> {
  const out: GroupRun[] = [];
  for (let g = 0; g <= group[group.length - 1]!; g++) {
    const of = parts.map((_, k) => k).filter((k) => group[k] === g);
    const stock = barOf(parts, shift, of);
    const mine = segs.flatMap((x, i) => (group[x.k] === g ? [i] : []));
    if (stock && outer) stock.outer = outer;
    if (!stock) out.push({ of, segs: mine, cut: null });
    else out.push({ of, segs: mine, cut: { stock, run: yield* runPieces(mine.map((i) => pieceOf(parts[segs[i]!.k]!, reads[segs[i]!.k]!.off, segs[i]!, shift[segs[i]!.k]!, idOf(segs[i]!.k), null)), stock, parts[0]!.doc.units === 'inch') } });
  }
  return out;
}

// ───────────────────────── 차례 ─────────────────────────

/** 토막이 봉의 겉보다 안으로 드는 축의 범위(날의 폭까지). 들지 않으면 null */
function reachOf(p: TurnPiece, outer: number): [number, number] | null {
  const { moves: m } = p;
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = 0; i < m.count; i++) {
    if (m.flags[i]! & FLAG_MACHINE) continue;
    const t = p.tools.find((x) => x.number === m.tool[i])?.tool;
    const w = t ? Math.max(t.kind === 'groove' ? t.size : 0, t.r) : 0;
    const ends = m.flags[i]! & FLAG_START_EST ? [1] : [0, 1];
    if (ends.every((e) => Math.abs(m.points[(i + e) * 3]!) >= outer - 1e-6)) continue;
    for (const e of ends) {
      const z = m.points[(i + e) * 3 + 2]!;
      [lo, hi] = [Math.min(lo, z - w), Math.max(hi, z + w)];
    }
  }
  return lo <= hi ? [lo, hi] : null;
}

const MOST_ORDERS = 20_000;
/**
 * 공구를 바꾸는 수가 가장 적은 차례. need[i] = 토막 i보다 먼저 와야 하는 것(모두 i보다 앞의 번호다. 그래서 막히는 일이 없다).
 * 지금 공구로 이을 수 있는 토막은 바로 가져오는 것이 늘 가장 좋으므로, 고를 것은 다음 공구뿐이다(join.ts orderOf와 같은 생각에 앞뒤의 매임을 더한 것)
 */
export function* orderTurn(tools: readonly number[], need: readonly (readonly number[])[], most = MOST_ORDERS): Generator<void, { list: number[]; exact: boolean }> {
  interface Node {
    /** 토막마다 아직 기다리는 것의 수(마친 것은 -1) */
    wait: Int32Array;
    from: Node | null;
    got: number[];
    cost: number;
  }
  const { length } = tools;
  /** 토막을 마치면 풀리는 것 */
  const after: number[][] = tools.map(() => []);
  const first = new Int32Array(length);
  need.forEach((l, i) => {
    for (const j of new Set(l)) {
      after[j]!.push(i);
      first[i] = first[i]! + 1;
    }
  });
  const kinds = [...new Set(tools)];
  const heads = (wait: Int32Array): number[] => kinds.filter((t) => wait.some((n, i) => !n && tools[i] === t));
  const left = (wait: Int32Array): number => kinds.filter((t) => wait.some((n, i) => n >= 0 && tools[i] === t)).length;
  const take = (n: Node, tool: number): Node => {
    const wait = n.wait.slice();
    const got: number[] = [];
    const can = new Set<number>();
    wait.forEach((k, i) => void (!k && tools[i] === tool && can.add(i)));
    // 방금 깎던 토막의 바로 다음 것부터: 처음에 이어져 있던 대로 간다
    let last = n.got[n.got.length - 1] ?? -1;
    while (can.size) {
      let [next, low] = [Infinity, Infinity];
      for (const i of can) {
        low = Math.min(low, i);
        if (i > last) next = Math.min(next, i);
      }
      last = next < Infinity ? next : low;
      can.delete(last);
      wait[last] = -1;
      got.push(last);
      for (const i of after[last]!) if (!(wait[i] = wait[i]! - 1) && tools[i] === tool) can.add(i);
    }
    return { wait, from: n, got, cost: n.cost + 1 };
  };
  const root: Node = { wait: first, from: null, got: [], cost: 0 };
  const rows: Node[][] = [[root]];
  const seen = new Set<string>();
  let end: Node | null = null;
  let steps = 0;
  search: for (let f = 0; f < rows.length; f++) {
    const row = rows[f];
    while (row?.length) {
      const n = row.pop()!;
      const key = n.wait.map((k) => (k < 0 ? 1 : 0)).join('');
      if (seen.has(key)) continue;
      seen.add(key);
      const next = heads(n.wait);
      if (!next.length) {
        end = n;
        break search;
      }
      if (++steps % 16 === 0) yield;
      if (steps > most) break search;
      for (const t of next.reverse()) {
        const x = take(n, t);
        (rows[x.cost + left(x.wait)] ??= []).push(x);
      }
    }
  }
  const exact = !!end;
  // 끝까지 따지지 못하면, 한 번에 가장 많이 잇는 공구부터
  for (end ??= root; ; yield) {
    const at: Node = end;
    const next = heads(at.wait);
    if (!next.length) break;
    end = next.map((t) => take(at, t)).reduce((a, b) => (b.got.length > a.got.length ? b : a));
  }
  let list: number[] = [];
  for (let n: Node | null = end; n; n = n.from) list = n.got.concat(list);
  return { list, exact };
}
/** 토막마다 먼저 와야 하는 것: 제 프로그램의 앞 토막, 자리가 겹치는 앞 프로그램의 토막, 봉을 끊는 토막의 앞뒤 */
export function needsOf(segs: readonly Seg[], runs: readonly GroupRun[], pieces: ReadonlyMap<number, TurnPiece>): { need: number[][]; tied: boolean } {
  const need = segs.map((s, i) => (i && segs[i - 1]!.k === s.k ? [i - 1] : []));
  let tied = false;
  for (const g of runs) {
    const { cut: c } = g;
    const reach = new Map(g.segs.map((i) => [i, c && reachOf(pieces.get(i)!, c.stock.outer)]));
    const parted = new Map(g.segs.map((i, n) => [i, c && c.run.pieces[n]!.parted]));
    for (const i of g.segs) {
      for (const j of g.segs) {
        if (j >= i) break;
        if (segs[j]!.k === segs[i]!.k) continue;
        const [a, b] = [reach.get(j) ?? null, reach.get(i) ?? null];
        const [p, q] = [parted.get(j) ?? null, parted.get(i) ?? null];
        // 봉을 모르면 적은 차례대로
        const lap = !c || (!!a && !!b && a[0] < b[1] + 1e-6 && b[0] < a[1] + 1e-6);
        // 뒤의 것이 봉을 끊으면 그보다 앞쪽에서 할 일은 먼저 끝나야 하고, 앞의 것이 끊은 뒤에야 그 앞쪽으로 들 수 있다
        const cut = (!!q && !!a && a[1] > q[0] - 1e-6) || (!!p && !!b && b[1] > p[0] - 1e-6);
        if (!lap && !cut) continue;
        need[i]!.push(j);
        tied = true;
      }
    }
    // 다시 물린 뒤의 것은 앞 물림을 모두 마친 뒤에
    const before = segs.flatMap((_, i) => (i < g.segs[0]! ? [i] : []));
    for (const i of g.segs) need[i] = need[i]!.concat(before);
  }
  // 처음 프로그램의 머리는 파일의 처음에 있어야 한다
  for (let i = 1; i < segs.length; i++) need[i]!.push(0);
  return { need, tied };
}

// ───────────────────────── 이음 ─────────────────────────

export const on = (v: string): boolean => v === 'M3' || v === 'M4' || v === 'M7' || v === 'M8';
const MOTION: Record<number, string> = { 2: 'G2', 3: 'G3', 32: 'G32', 90: 'G90', 92: 'G92', 94: 'G94' };
/** 앞 토막(prev)이 남긴 상태에서 토막 s가 처음에 있던 상태로: 다른 것만 적는다 */
function seam(n: Modal, s: Seg, r: Read, wcs: [from: string, to: string], notes: TurnJoined['notes']): string[] {
  const { was: w, sets } = s;
  const { sys } = r;
  const out: string[] = [];
  const need = (c: keyof Modal): boolean => !sets.has(c);
  if (on(n.spin) && ((!on(w.spin) && need('spin')) || (on(w.spin) && need('spin') && n.spin !== w.spin))) out.push('M5');
  if (on(n.cool) && !on(w.cool) && need('cool')) out.push('M9');
  const codes: string[] = [];
  const same = (c: 'plane' | 'abs' | 'per', base: string): void => {
    if (!need(c) || (w[c] || base) === (n[c] || base)) return;
    codes.push(w[c] || base);
    if (c === 'per' && !w.per) notes.push({ text: N_PER(base), line: -1, part: r.k });
  };
  same('plane', 'G18');
  if (sys !== 'A') same('abs', 'G90');
  same('per', perCode(sys, true));
  if (wcs[0] !== wcs[1] && need('wcs')) codes.push(wcs[1]);
  if (codes.length) out.push(codes.join(' '));
  if (need('cap')) {
    if (w.cap && w.cap !== n.cap) out.push(`${setCode(sys)} ${w.cap}`);
    else if (!w.cap && n.cap) notes.push({ text: N_CAP(n.cap), line: s.call, part: r.k });
  }
  const css = w.css || 'G97';
  const spin: string[] = [];
  if ((need('css') && css !== (n.css || 'G97')) || (need('speed') && w.speed && w.speed !== n.speed)) spin.push([css, w.speed].filter(Boolean).join(' '));
  if (on(w.spin) && need('spin') && w.spin !== n.spin) spin.push(w.spin);
  if (on(w.cool) && need('cool') && w.cool !== n.cool) spin.push(w.cool);
  if (spin.length) out.push(spin.join(' '));
  if (sets.has('bare')) {
    const m = Math.max(0, w.motion);
    if (m > 1) no(BORROW(MOTION[m] ?? `G${m}`), s.call, r.k);
    if (Math.max(0, n.motion) !== m || n.motion < 0) out.push(`G${m}`);
  }
  if (sets.has('borrow') && w.feed !== n.feed) out.push(w.feed);
  return out;
}

// ───────────────────────── 줄 고치기 ─────────────────────────

/** 주석의 맨 앞에 적은 공구: (T0101 - OD ROUGH) · (TOOL 1 …) */
const TOOL_NOTE = /(\(\s*T(?:OOL)?\s*#?\s*)(\d{1,4})(?![\d.])/gi;
const ends = (w: Word): boolean => w.c === 'M' && (w.v === 30 || w.v === 2 || w.v === 99);
const hollow = (t: string): boolean => /^\s*(?:\/\d?\s*)?(?:N\s*\d+\s*)?$/i.test(t);
interface Names {
  o: Map<number, number>;
  n: Map<number, number>;
}
interface How {
  /** 끝내는 낱말(M30)을 뺀다 · 프로그램 번호를 뺀다 · 원점을 잡는 X와 Z를 뺀다 */
  end?: boolean;
  title?: boolean;
  drop?: boolean;
  /** 원점의 Z에 더하는 값 */
  z?: number;
}
function edited(r: Read, i: number, map: TurnMap, names: Names, digits: number, how: How = {}): string {
  const src = r.rows.text(i);
  const row = r.rows.row(i);
  const st = (t: number): number => (map.st.get(Math.floor(t / 100)) ?? Math.floor(t / 100)) * 100 + (map.off.get(t % 100) ?? t % 100);
  const said = (t: string): string => t.replace(TOOL_NOTE, (all, head: string, n: string) => {
    const v = Number(n);
    const to = v < 100 ? map.st.get(v) : r.pairs.has(`${Math.floor(v / 100)}:${v % 100}`) ? st(v) : undefined;
    return v && to !== undefined ? head + String(to).padStart(n.length, '0') : all;
  });
  const out: Fix[] = [];
  const put = (w: Word | undefined, v: number | undefined): void => {
    if (!w || w.v === null || v === undefined || v === w.v) return;
    const was = src.slice(w.from, w.end);
    out.push({ at: w.from, end: w.end, text: String(v).padStart(was.startsWith('0') || w.c === 'T' ? was.length : 0, '0') });
  };
  const goto = (t: string): string => t.replace(/(GOTO\s*)(\d+)/gi, (all, head: string, n: string) => (names.n.has(Number(n)) ? head + names.n.get(Number(n)) : all));
  if (row.set || !row.words.length) return said(goto(src));
  const gs = gsOf(row);
  const macro = gs.some((g) => g === 65 || g === 66);
  const codes = ms(row);
  const [p, q] = [word(row, 'P'), word(row, 'Q')];
  const xz = AXES.some((c) => has(row, c));
  const means = gs.map((g) => turnMeaning(g, r.sys, xz && has(row, 'F')));
  const zero = (w: Word): void => void out.push({ at: w.at, end: w.end, text: '' });
  for (const w of row.words) {
    if (how.end && ends(w)) zero(w);
    else if (w.c === 'O') {
      if (how.title) zero(w);
      else put(w, names.o.get(w.v!));
    } else if (w.c === 'N' && !macro) put(w, names.n.get(w.v!));
    else if (w.c === 'T' && !macro && w.v) put(w, st(w.v));
  }
  if (p && p.v !== null && (codes.includes(98) || macro)) {
    const [to, reps] = macro ? [p.v, 1] : callOf(r.doc, p.v, word(row, 'L')?.v ?? null, (n) => r.numbers.has(n));
    const now = names.o.get(to);
    // P30100: 앞자리는 되풀이다
    if (now !== undefined && now !== to) out.push(to === p.v ? { at: p.from, end: p.end, text: String(now) } : { at: p.from, end: p.end, text: `${reps}${String(now).padStart(4, '0')}` });
  }
  if (codes.includes(99) || means.some((c) => typeof c === 'number' && c >= 70 && c <= 73 && p && q)) for (const w of [p, q]) put(w, names.n.get(w?.v ?? NaN));
  const wcs = macro ? null : wcsName(src, row);
  if (wcs) {
    const to = map.wcs.get(wcs.name);
    if (to && to !== wcs.name) {
      if (wcs.p) zero(wcs.p);
      out.push({ at: wcs.g.at, end: wcs.g.end, text: to });
    }
  }
  const z = word(row, 'Z');
  const shift = (v: number): void => {
    if (z && v) out.push({ at: z.from, end: z.end, text: writeNum(z.v! + v, src.slice(z.from, z.end), digits, false) });
  };
  if (r.tens.has(i)) {
    const from = tenName(row, r.doc.dialect === 'haas')!;
    const to = map.wcs.get(from) ?? from;
    if (to !== from) for (const [w, t] of [[word(row, 'L')!, tenWords(to).split(' ')[0]!], [p!, tenWords(to).split(' ')[1]!]] as const) out.push({ at: w.at, end: w.end, text: t });
    shift(how.z ?? 0);
  } else if (r.sets.has(i) || r.again.has(i)) {
    if (how.drop) {
      for (const w of [word(row, 'X')!, z!]) zero(w);
      // S가 없으면 G50만 남는다
      if (!has(row, 'S')) for (const w of row.words) if (w.c === 'G' && turnMeaning(w.v!, r.sys, false) === 'set') zero(w);
    } else if (r.style === 'home') shift(-(how.z ?? 0));
  }
  return said(goto(out.length ? apply(src, out) : src));
}

// ───────────────────────── 짓기 ─────────────────────────

const family = (d: string): string => (d === 'iso' ? 'fanuc' : d);
const placesOf = (t: string): number => t.split('.')[1]?.length ?? 0;

/**
 * 화면의 원점을 뺀 문서: 이동이 모두 프로그램에 적은 좌표에 놓인다. 해석기는 G50 X200. Z150.을 그때 선 자리의 값으로 보아 화면을 그만큼 옮기므로,
 * 회전 중심(X0)과 앞면(Z0)에서 재는 셈(소재 · 공구의 어림 · 깎은 모양)은 이것으로 한다. 옮긴 것이 없으면 그대로 돌려준다
 */
export function settle<T extends TurnDoc>(doc: T): T {
  const { steps: s, moves: m, arcs } = doc;
  if (!s || s.frames.every((f) => !f.off[0] && !f.off[2])) return doc;
  const [points, center] = [m.points.slice(), arcs.center.slice()];
  let f = 0;
  let [ox, oz] = [0, 0];
  for (let q = 0; q < s.count; q++) {
    while (f < s.frames.length && s.frames[f]!.step <= q) [ox, oz] = [s.frames[f]!.off[0], s.frames[f++]!.off[2]];
    for (let i = s.move[q]!; i < (s.move[q + 1] ?? m.count); i++) {
      for (const at of i ? [i + 1] : [0, 1]) [points[at * 3], points[at * 3 + 2]] = [m.points[at * 3]! - ox, m.points[at * 3 + 2]! - oz];
      const g = m.arc[i]!;
      if (g >= 0) [center[g * 3], center[g * 3 + 2]] = [arcs.center[g * 3]! - ox, arcs.center[g * 3 + 2]! - oz];
    }
  }
  return { ...doc, moves: { ...m, points }, arcs: { ...arcs, center }, steps: { ...s, frames: s.frames.filter((x) => x.xf).map((x) => ({ ...x, off: [0, 0, 0] as [number, number, number] })) } };
}

/** 프로그램 하나를 홀로 깎은 것: 다음 부품까지의 거리를 보여 주는 데와, 앞 부품의 절단이 다음 앞면에 드는지 볼 때 */
export function* aloneOf(part: Omit<TurnPart, 'alone'>): Generator<void, (Alone & { unknown: number[] }) | Why> {
  try {
    const doc = part.doc;
    if (!part.stock) return { text: NO_STOCK, line: -1 };
    const r = yield* read(0, doc, part.wide, true);
    const run = yield* runPieces([pieceOf(part as TurnPart, r.off, { move: 0, last: r.segs[0]!.last }, 0, (t) => t, null)], part.stock, doc.units === 'inch');
    const [x] = run.pieces;
    return { front: x!.front, parted: x!.parted, unknown: x!.unknown };
  } catch (e) {
    if (e instanceof Stop) return e.why;
    throw e;
  }
}

/** 합친 파일을 짓는다. 다시 읽어 견주기(checkTurned) 전의 것이다 */
export function* makeTurnJoined(parts: readonly TurnPart[], ask: TurnAsk): Generator<void, TurnJoinResult> {
  let part = 0;
  try {
    if (parts.length < 2) stop(ONE, -1);
    const [{ doc: first }] = parts as [TurnPart];
    const whole = ask.order === 'part';
    const reads: Read[] = [];
    for (const [k, p] of parts.entries()) {
      part = k;
      const { doc } = p;
      if (!doc.lathe) stop(NOT_LATHE, -1);
      if (family(doc.dialect) !== 'fanuc' && doc.dialect !== 'haas') stop(DIALECT, -1);
      if (family(doc.dialect) !== family(first.dialect)) stop(OTHER, -1);
      if ((doc.latheSystem ?? 'A') !== (first.latheSystem ?? 'A')) stop(OTHER_SYSTEM, -1);
      if (doc.units !== first.units) stop(UNITS, -1);
      const r = yield* read(k, doc, p.wide, whole);
      if (!whole) {
        if (r.flow >= 0) stop(FLOW, r.flow);
        if (r.inner >= 0) stop(SUB_TOOL, r.inner);
        const [m] = r.foreign;
        if (m) stop(FOREIGN(m[0]), m[1]);
      }
      reads.push(r);
    }
    part = -1;
    const [r0] = reads as [Read];
    const style = r0.style!;
    for (const [k, r] of reads.entries()) {
      if (r.style !== style) no(STYLES, r.preset?.line ?? -1, k);
      if (style === 'start' && (Math.abs(r.preset!.x - r0.preset!.x) > 1e-6 || Math.abs(r.preset!.z - r0.preset!.z) > 1e-6)) no(START, r.preset!.line, k);
    }
    const notes: TurnJoined['notes'] = [];
    const maps = mapsOf(reads, parts, ask.same, notes);
    const { shift, group } = placed(parts);
    if (style === 'wcs') wcsOf(reads, parts, maps, shift, group);
    reads.forEach((r, k) => void (shift[k] && r.hung >= 0 && no(HUNG, r.hung, k)));
    const inch = first.units === 'inch';
    let digits = inch ? 4 : 3;
    for (const r of reads) for (const i of [...r.sets, ...r.tens]) digits = Math.max(digits, placesOf(r.rows.text(i).slice(word(r.rows.row(i), 'Z')?.from ?? 0, word(r.rows.row(i), 'Z')?.end ?? 0)));
    const num = (v: number): string => writeNum(v, '0.', digits, false);

    // ── 앞 부품을 자르는 날이 다음 앞면에 드는가 ──
    parts.forEach((p, k) => {
      if (!k || p.way !== 'bar') return;
      const [a, b] = [parts[k - 1]!.alone, p.alone];
      if (!a?.parted || !b) return void (a && notes.push({ text: N_NOT_CUT, line: -1, part: k - 1 }));
      const over = b.front + shift[k]! - (a.parted[0] + shift[k - 1]!);
      if (over > (inch ? 1e-4 : 2e-3)) no(SHORT(`${Number(over.toFixed(inch ? 4 : 3))} ${inch ? 'in' : 'mm'}`), -1, k);
    });

    // ── 차례 ──
    const segs = reads.flatMap((r) => r.segs);
    const runs = yield* referenceRun(parts, reads, segs, shift, group, ask.outer ?? null);
    const unknown = [...new Set(runs.flatMap((g) => g.segs.flatMap((i, n) => (g.cut?.run.pieces[n]!.unknown ?? []).map((t) => `${segs[i]!.k + 1} T${two(t % TOOL_SPAN)}`))))];
    let list = segs.map((_, i) => i);
    if (!whole) {
      const pieces = new Map(segs.map((x, i) => [i, pieceOf(parts[x.k]!, reads[x.k]!.off, x, shift[x.k]!, idOf(x.k), null)]));
      const { need, tied } = needsOf(segs, runs, pieces);
      const got = yield* orderTurn(segs.map((x) => maps[x.k]!.st.get(x.station)!), need);
      list = got.list;
      if (!got.exact) notes.push({ text: N_GREEDY, line: -1 });
      if (tied) notes.push({ text: N_ORDER, line: -1 });
    }
    const moved = list.some((x, i) => x !== i);
    if (moved && unknown.length) no(NO_WIDTH(unknown.join(' · ')), -1, Number(unknown[0]!.split(' ')[0]) - 1);
    if (!moved && unknown.length) notes.push({ text: N_UNKNOWN(unknown.join(' · ')), line: -1 });

    // ── 부프로그램과 줄 번호 ──
    const all = new Set(reads.flatMap((r) => [...r.numbers]));
    const names: Names[] = reads.map(() => ({ o: new Map(), n: new Map() }));
    let number = 1000;
    const fresh = (): number => {
      while (all.has(++number));
      return number;
    };
    const heads = reads.map((r) => {
      const l = new Set<number>();
      for (let i = 0; i < r.doc.source.lineCount; i++) {
        const [w] = r.rows.row(i).words;
        if (w?.c === 'N' && w.v !== null) l.add(w.v);
      }
      return l;
    });
    let twice = false;
    reads.forEach((r, k) => {
      for (const n of heads[k]!) {
        if (!heads.some((l, j) => j < k && l.has(n))) continue;
        if (r.labels.has(n) || reads.some((q, j) => j < k && q.labels.has(n))) names[k]!.n.set(n, fresh());
        else twice = true;
      }
    });
    if (twice) notes.push({ text: N_LABEL, line: -1 });
    /** 프로그램마다 끝난 뒤의 줄(부프로그램). 같은 파일을 여러 번 넣은 것이 같은 글이면 한 번만 적는다 */
    const os = new Set<number>();
    const share = reads.map(() => -1);
    const tails: { from: number; text: string }[][] = [];
    const tailOf = (r: Read, k: number, n: Names): { from: number; text: string }[] => {
      const l: { from: number; text: string }[] = [];
      for (let i = r.end + 1; i < r.doc.source.lineCount; i++) if (!/^\s*%?\s*$/.test(r.rows.text(i))) l.push({ from: i, text: edited(r, i, maps[k]!, n, digits) });
      return l;
    };
    for (let i = 0; i < r0.end; i++) for (const x of r0.rows.row(i).words) if (x.c === 'O' && x.v !== null) os.add(x.v);
    reads.forEach((r, k) => {
      const mine = new Set<number>();
      for (let i = r.end + 1; i < r.doc.source.lineCount; i++) {
        const o = r.rows.row(i).words.find((x) => x.c === 'O')?.v;
        if (o !== undefined && o !== null) mine.add(o);
      }
      const twin = parts.map((p) => p.file).indexOf(parts[k]!.file);
      if (twin < k) {
        const l = tailOf(r, k, { o: names[twin]!.o, n: names[k]!.n });
        if (l.length === tails[twin]!.length && l.every((x, i) => x.text === tails[twin]![i]!.text)) {
          names[k]!.o = names[twin]!.o;
          share[k] = twin;
          return void tails.push([]);
        }
      }
      for (const o of mine) if (os.has(o)) names[k]!.o.set(o, fresh());
      for (const o of mine) os.add(names[k]!.o.get(o) ?? o);
      tails.push(tailOf(r, k, names[k]!));
    });

    // ── 늘어놓기 ──
    const out: Item[] = [];
    const order: TurnJoined['order'] = [];
    const starts: number[] = [];
    const gone = new Set<number>();
    reads.reduce((n, r) => (starts.push(n), n + r.doc.source.lineCount), 0);
    const say = (k: number, ...l: string[]): void => {
      for (const text of l) out.push({ k, from: -1, text });
    };
    const put = (k: number, i: number, text: string): void => {
      if (text === reads[k]!.rows.text(i)) out.push({ k, from: i, text: null });
      else if (hollow(text)) gone.add(starts[k]! + i);
      else out.push({ k, from: i, text });
    };
    const tabled = new Set<number>([0]);
    const spots: string[] = [];
    const wcsAt = (k: number, name: string): string => maps[k]!.wcs.get(name || 'G54') ?? (name || [...maps[k]!.wcs.values()][0] || 'G54');
    let hand = 0;
    list.forEach((at, n) => {
      const s = segs[at]!;
      const { k } = s;
      const r = reads[k]!;
      const prev = n ? segs[list[n - 1]!]! : null;
      const natural = !!prev && prev.k === k && list[n - 1] === at - 1;
      const j = prev?.k ?? 0;
      const again = new Set<number>();
      if (prev && !natural) {
        const q = reads[j]!;
        if (prev.now.comp) no(COMP, prev.to - 1, j);
        if (s.was.comp) no(COMP, s.call, k);
        if (prev.now.frame) no(LEFT(prev.now.frame), prev.to - 1, j);
        if (s.was.frame) no(LEFT(s.was.frame), s.call, k);
        if (s.lean) no(s.lean.inc ? TOOK_INC(s.lean.inc) : TOOK_NONE(s.lean.axes), s.lean.line, k);
        const { spot } = prev;
        const bar = parts[j]!.stock;
        if (!spot.home[0] && !spot.home[1] && bar && !(Math.abs(spot.x) >= bar.outer - 1e-6 || spot.z >= bar.front - 1e-6)) no(INSIDE, prev.to - 1, j);
        if (!spot.home[0] && prev === q.segs[q.segs.length - 1] && !q.turnsAt.has(spotKey(spot))) spots.push(`${j + 1} X${num(spot.x / parts[j]!.wide)} Z${num(spot.z)}`);
        say(k, `(PROGRAM ${k + 1} T${two(maps[k]!.st.get(s.station)!)}${two(maps[k]!.off.get([...r.pairs.values()].find((x) => x[0] === s.station)![1])!)})`);
        const left = { ...prev.now };
        if (group[k] !== group[j]) {
          say(k, ...(on(left.spin) ? ['M5'] : []), ...(on(left.cool) ? ['M9'] : []), 'M0');
          [left.spin, left.cool] = ['M5', 'M9'];
          notes.push({ text: N_STOP, line: s.call, part: k });
        }
        // ── 원점 ──
        const [a, b] = [shift[j]!, shift[k]!];
        if (style === 'start') {
          if (spot.home[0] || spot.home[1] || Number.isNaN(spot.x)) no(NO_SPOT, prev.to - 1, j);
          if (a !== b) say(k, `${setCode(r.sys)} X${num(spot.x / parts[j]!.wide)} Z${num(spot.z + a - b)}`);
          for (const i of r.again) if (i >= s.from && i < s.to) again.add(i);
        } else if (style === 'home') {
          const both = spot.home[0] && spot.home[1];
          if (s.setAt >= 0 && !both) no(NOT_HOME, s.setAt, k);
          if (!s.own) {
            if (!both || !s.origin) no(NOT_HOME, s.call, k);
            say(k, `${setCode(r.sys)} X${num(s.origin![0])} Z${num(s.origin![1] - b)}`);
          }
        }
        say(k, ...seam(left, s, r, style === 'wcs' ? [wcsAt(j, prev.now.wcs), wcsAt(k, s.was.wcs)] : ['', ''], notes));
        // 그 물림의 처음 프로그램이 원점을 G10으로 적으면, 적지 않은 프로그램의 것도 적어 준다
        const g0 = group.indexOf(group[k]!);
        const base = reads[g0]!.table.get(reads[g0]!.wcs[0] ?? 'G54');
        if (!tabled.has(k) && base && !r.table.size && k !== g0) {
          const to = wcsAt(k, r.wcs[0] ?? '');
          if (to !== wcsAt(g0, reads[g0]!.wcs[0] ?? '')) say(k, `G10 ${tenWords(to)}${base[0] === null ? '' : ` X${num(base[0])}`} Z${num((base[1] ?? 0) + b)}`);
        }
        tabled.add(k);
      }
      for (let i = s.from; i < s.to; i++) {
        const src = r.rows.text(i);
        if (k && /^\s*%/.test(src)) {
          gone.add(starts[k]! + i);
          continue;
        }
        put(k, i, edited(r, i, maps[k]!, names[k]!, digits, { title: k > 0, z: shift[k]!, drop: (k > 0 && style === 'start' && r.sets.has(i)) || again.has(i) }));
      }
      if (s === r.segs[r.segs.length - 1]) {
        // M30과 한 줄에 적은 것(G28 U0 W0 M30)은 그 프로그램의 마지막 토막에 든다
        const only = r.rows.row(r.end).words.every((w) => w.c === 'N' || ends(w));
        const text = edited(r, r.end, maps[k]!, names[k]!, digits, { end: true });
        if (!only) put(k, r.end, text);
        else if (k) gone.add(starts[k]! + r.end);
      }
      for (const t of whole ? r.seq : [s.station]) {
        const to = maps[k]!.st.get(t)!;
        order.push({ part: k, tool: to, swap: to !== hand });
        hand = to;
      }
    });
    // ── 끝 ──
    const last = segs[list[list.length - 1]!]!;
    if (style === 'start' && shift[last.k]) {
      const { spot } = last;
      if (spot.home[0] || spot.home[1]) no(NO_SPOT, last.to - 1, last.k);
      say(last.k, `${setCode(r0.sys)} X${num(spot.x / parts[last.k]!.wide)} Z${num(spot.z + shift[last.k]!)}`, `G0 X${num(r0.preset!.x)} Z${num(r0.preset!.z)}`);
      notes.push({ text: N_BACK, line: -1 });
    }
    const endRow = r0.rows.row(r0.end).words;
    if (endRow.every((w) => w.c === 'N' || ends(w))) out.push({ k: 0, from: r0.end, text: null });
    else say(0, endRow.some((w) => w.c === 'M' && w.v === 2) ? 'M2' : endRow.some((w) => w.c === 'M' && w.v === 99) ? 'M99' : 'M30');
    reads.forEach((r, k) => {
      for (const x of tails[k]!) put(k, x.from, x.text);
      if (!k) return;
      const kept = new Set(tails[k]!.map((x) => x.from));
      for (let i = r.end + 1; i < r.doc.source.lineCount; i++) if (!kept.has(i)) gone.add(starts[k]! + i);
    });
    let tail = r0.doc.source.lineCount;
    while (tail > r0.end + 1 && /^\s*%?\s*$/.test(r0.rows.text(tail - 1))) tail--;
    for (let i = tail; i < r0.doc.source.lineCount; i++) out.push({ k: 0, from: i, text: null });

    // ── 끝 → 처음(630차) ──
    // 시작한 자리에서 원점을 잡는 프로그램은 끝에서 그 자리로 돌아온다
    const { lean } = r0.segs[0]!;
    if (lean && style !== 'start') no(NO_OWN_PLACE(lean.axes || (/[XU]/.test(lean.inc) ? 'X' : 'Z')), lean.line, 0);
    const relies = reads.map((r) => r.rely);
    const { rely } = r0;
    const codes = (g: string): string[] => relies.flatMap((r) => [...(r.said.get(g) ?? [])]);
    const unit = rely.used.has('unit') ? codes('unit').slice(0, 1) : [];
    const modal = opened(rely, relies, [['abs', 'G90'], ['plane', 'G18'], ['comp', 'G40'], ['per', perCode(r0.sys, true)], ['css', 'G97'], ['motion', 'G0']]);
    const at54 = style === 'wcs' && rely.used.has('wcs') && maps.some((m) => [...m.wcs.values()].some((v) => v !== 'G54')) ? ['G54'] : [];
    const top = [...unit, ...(modal.length ? [modal.join(' ')] : []), ...at54, ...FRAMES.filter((g) => rely.used.has(g) && codes(g).includes('on'))];
    if (top.length) {
      let head = 0;
      while (out[head]!.k === 0 && out[head]!.from >= 0 && (/^\s*%?\s*$/.test(r0.rows.text(out[head]!.from)) || has(r0.rows.row(out[head]!.from), 'O'))) head++;
      putTop(out, head, top);
      notes.push({ text: N_OPENED(top.join(' ')), line: -1, part: 0 });
    }
    const caps = codes('cap');
    if (rely.used.has('cap') && rely.said.get('css')?.has('G96') && caps.length) notes.push({ text: N_CAP_AGAIN(caps[caps.length - 1]!), line: rely.used.get('cap')!, part: 0 });
    reads.forEach((r, k) => {
      const gap = [...r.foreign.keys()].filter((x) => !r0.foreign.has(x));
      if (gap.length && parts.map((p) => p.file).indexOf(parts[k]!.file) === k) notes.push({ text: N_STAYS(gap.join(' · ')), line: r.foreign.get(gap[0]!)!, part: k });
    });

    // ── 조심할 것 ──
    if (spots.length) notes.push({ text: N_SPOT(spots.join(' · ')), line: -1 });
    reads.forEach((r, k) => {
      const { css, moves: m } = r.doc;
      const spins = css?.length ? turnSpins({ css, moves: m as never }) : null;
      let bare = -1;
      if (spins) for (let i = 0; i < m.count && bare < 0; i++) if (m.kind[i] !== MOVE_RAPID && spins.css[i]! > 0 && !spins.cap[i]! && Math.min(Math.abs(m.points[i * 3 + 3]!), Math.abs(m.points[i * 3]!)) < (inch ? 0.04 : 1)) bare = m.line[i]!;
      if (bare >= 0) notes.push({ text: N_NO_CAP, line: bare, part: k });
      if (r.stopAt >= 0 && reads.length > 1) notes.push({ text: N_STOPPED, line: r.stopAt, part: k });
      for (let j = 0; j < k; j++) {
        if (parts.some((p, i) => i < j && p.file === parts[j]!.file)) continue;
        const gap = [...reads[j]!.foreign.keys()].filter((x) => !r.foreign.has(x));
        if (gap.length && !parts.some((p, i) => i < k && i > j && p.file === parts[k]!.file)) notes.push({ text: N_LEFT(gap.join(' · ')), line: reads[j]!.foreign.get(gap[0]!)!, part: j });
      }
    });
    const offsets: TurnJoined['offsets'] = [];
    if (style === 'wcs') reads.forEach((r, k) => {
      const lead = group.indexOf(group[k]!);
      const [name, from] = [wcsAt(k, r.wcs[0] ?? ''), wcsAt(lead, reads[lead]!.wcs[0] ?? '')];
      if (k !== lead && name !== from && !reads[lead]!.table.size && !r.table.size) offsets.push({ part: k, name, from, z: shift[k]! });
      else if (k && k === lead && name !== wcsAt(0, r0.wcs[0] ?? '') && !r.table.size) offsets.push({ part: k, name, from: '', z: null });
    });
    const made = yield* assemble(parts.map((p) => ({ ...p, box: null })), out, starts, (k, i) => reads[k]!.rows.text(i));
    if (made.lost) notes.push({ text: N_CHARS, line: -1 });
    return { ok: true, made: { bytes: made.bytes, rows: made.rows, source: made.source, starts, notes: [...new Map(notes.map((x) => [`${x.part} ${x.line} ${x.text}`, x])).values()], maps, tools: reads.map((r) => [...r.pairs.values()]), shift, offsets, order, swaps: [reads.reduce((n, r) => n + r.seq.length, 0), order.filter((x) => x.swap).length], segs, list, gone, share, style, reads, runs } };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [{ part, ...e.why } as Why & { part: number }] };
    throw e;
  }
}

// ───────────────────────── 다시 읽어 견주기 ─────────────────────────

export type Told = (Why & { what: string; more?: string; part: number }) | { moves: number; /** 홀로 돌려도 급속이 소재를 지나 모양을 견주지 못한 줄(없으면 null) */ unsure: { part: number; line: number } | null };
/** 고쳐도 되는 낱말: 다른 견주기(공구 · 원점 · 돈 차례)가 따로 본다 */
const MASK = new Set(['T', 'O', 'N']);
/** 고친 줄의 낱말이 번호와 원점 말고는 처음과 같은가 */
function sameWords(r: Read, i: number, text: string, end: boolean): boolean {
  const row = r.rows.row(i);
  const now = readRow(text);
  const ten = r.tens.has(i);
  const set = r.sets.has(i) || r.again.has(i);
  const call = ms(row).some((m) => m === 98 || m === 99) || (has(row, 'P') && has(row, 'Q')) || gsOf(row).some((g) => g === 65 || g === 66);
  const wcs = gsOf(row).some(WCS);
  const free1 = (w: Word): boolean => MASK.has(w.c) || (ten && 'LPZ'.includes(w.c)) || (set && 'XZG'.includes(w.c)) || (call && 'PQ'.includes(w.c)) || (wcs && (w.c === 'P' || (w.c === 'G' && w.v !== null && WCS(w.v)))) || (end && ends(w));
  const src = r.rows.text(i);
  const [a, b] = [row.words.filter((w) => !free1(w)), now.words.filter((w) => !free1(w))];
  return row.skip === now.skip && a.length === b.length && a.every((w, q) => w.c === b[q]!.c && w.v === b[q]!.v && (w.v !== null || src.slice(w.from, w.end) === text.slice(b[q]!.from, b[q]!.end)));
}

/** 축마다의 원점: 무엇에서 잰 것인가(시작한 자리 S · 기준점 H · 작업 좌표계의 표 W)와 그 거리 */
type Zero = [base: string, x: number, z: number];
/** 돈 차례를 따라 원점을 이어 적는다. 줄의 글만 보고, 지은 쪽의 셈은 쓰지 않는다 */
class Zeros {
  private pos: [string, string, number, number] = ['S', 'S', 0, 0];
  private set: Zero | null = null;
  private readonly table = new Map<string, [number, number]>();
  private wcs = 'G54';
  constructor(
    private readonly sys: NcLatheSystem,
    private readonly haas: boolean,
    private readonly wide: number,
  ) {}
  /** 줄 하나를 지난 뒤. at = 그 줄이 끝난 자리(프로그램의 좌표), 움직이지 않았으면 null */
  line(row: Row, text: string, at: readonly [number, number] | null): void {
    const w = wcsName(text, row);
    if (w) this.wcs = w.name;
    const gs = gsOf(row);
    const [x, z] = [word(row, 'X')?.v ?? null, word(row, 'Z')?.v ?? null];
    if (gs.includes(10)) {
      const name = tenName(row, this.haas);
      const had = name ? this.table.get(name) : undefined;
      if (name) this.table.set(name, [x ?? had?.[0] ?? NaN, z ?? had?.[1] ?? NaN]);
    } else if (gs.includes(28)) {
      const all = !AXES.some((c) => has(row, c));
      if (all || x !== null || has(row, 'U')) [this.pos[0], this.pos[2]] = ['H', 0];
      if (all || z !== null || has(row, 'W')) [this.pos[1], this.pos[3]] = ['H', 0];
    } else if (gs.some((g) => turnMeaning(g, this.sys, false) === 'set') && !(this.sys === 'A' && has(row, 'F')) && x !== null && z !== null) {
      this.set = [this.pos[0] === this.pos[1] ? this.pos[0] : '?', this.pos[2] - x * this.wide, this.pos[3] - z];
    } else if (at) {
      const o = this.set ?? ['W', 0, 0];
      this.pos = [o[0], o[0], o[1] + at[0], o[2] + at[1]];
    }
  }
  now(): Zero {
    if (this.set) return this.set;
    const t = this.table.get(this.wcs);
    return t ? ['G10', t[0], t[1]] : [this.wcs, 0, 0];
  }
}

/**
 * 지은 파일(now)을 다시 읽은 것이 처음 프로그램들과 같은가: 돈 줄의 차례 · 줄마다의 낱말 · 공구와 보정 · 원점 · 이동과 상태를 하나하나 본다.
 * 봐주는 것은 셋이다: 이음 뒤 처음 깎기까지 다가가는 급속의 길, 기준점의 어림한 자리, 처음에 없던 회전수 한도가 남은 것(말한다).
 */
export function* checkTurned(parts: readonly TurnPart[], now: TurnDoc, made: TurnJoined): Generator<void, Told> {
  const { starts, source, segs, list, reads, maps, shift, gone, share } = made;
  const lead0 = (k: number): number => made.runs.find((g) => g.of.includes(k))!.of[0]!;
  const bad = (what: string, k: number, line: number, text = DIFFERS, more?: string): Told => ({ text, what, line, part: k, ...(more ? { more } : {}) });
  const partOf = (id: number): number => starts.reduce((n, s, k) => (s <= id ? k : n), 0);
  // ── 경고 ──
  const known = new Set(parts.flatMap((p) => p.doc.warnItems.map((w) => bareText(w.text))));
  for (const w of now.warnItems) if (!known.has(bareText(w.text)) && !joinNotice(w.text)) {
    const id = source[w.line] ?? -1;
    const k = id < 0 ? 0 : partOf(id);
    return bad('경고', k, id < 0 ? -1 : id - starts[k]!, WARNED, w.text);
  }
  const s = now.steps;
  if (!s || s.fault) return bad('돈 차례', 0, -1);
  // ── 낱말 ──
  for (const x of made.rows) if (x.from >= 0 && !sameWords(reads[x.copy]!, x.from, x.text, x.from === reads[x.copy]!.end)) return bad('낱말', x.copy, x.from);
  // ── 돈 줄의 차례 ──
  /** 처음의 돈 블록: 프로그램 · 블록 · 이음 뒤 처음 깎기 앞인가 · 토막 */
  let want: [k: number, q: number, seg: number][] = [];
  const tail: typeof want = [];
  for (const at of list) {
    const { k, first, end } = segs[at]!;
    const r = reads[k]!;
    const { line } = r.doc.steps!;
    const only = r.rows.row(r.end).words.every((w) => w.c === 'N' || ends(w));
    for (let q = first; q < end; q++) if (!k && only && q === end - 1 && at === r.segs.length - 1) tail.push([k, q, at]);
    else if (!gone.has(starts[k]! + line[q]!) || (share[k]! >= 0 && line[q]! > r.end)) want.push([k, q, at]);
  }
  want = want.concat(tail);
  const off = new Float64Array(now.moves.count * 2);
  const [b, a0] = [now.moves, parts.map((p) => p.doc.moves)];
  const spinB = turnSpins(now as never);
  const spinA = parts.map((p) => turnSpins(p.doc as never));
  const threadsOf = (d: TurnDoc): ((i: number) => boolean) => {
    const l = d.threads ?? [];
    return (i) => {
      let [lo, hi] = [0, l.length / 2];
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (l[mid * 2]! <= i) lo = mid + 1;
        else hi = mid;
      }
      return lo > 0 && i < l[lo * 2 - 1]!;
    };
  };
  const [threadB, threadA] = [threadsOf(now), parts.map((p) => threadsOf(p.doc))];
  const inch = now.units === 'inch';
  const tol = inch ? 2e-6 : 5e-5;
  const rows = new Lines(now);
  const zeroB = new Zeros(reads[0]!.sys, now.dialect === 'haas', parts[0]!.wide);
  const zeroA = reads.map((r, k) => new Zeros(r.sys, r.doc.dialect === 'haas', parts[k]!.wide));
  /** 프로그램마다 원점을 이어 적은 블록까지 */
  const past = reads.map(() => 0);
  let [n, f, ox, oz, moves] = [0, 0, 0, 0, 0];
  let seg = -1;
  let loose = false;
  const leads = new Map<number, Lead>();
  let lead = null as Lead | null;
  let zeroed = false;
  /** 638차: 다음 블록까지 끼운 줄에서 멈춘 수. 다시 물리는 이음에서 꼭 한 번, 다른 데서는 없다 */
  let halts = 0;
  const xz = (d: PlaceDoc, o: Float64Array, i: number, end: boolean): [number, number] => [d.moves.points[(i + (end ? 1 : 0)) * 3]! - o[i * 2]!, d.moves.points[(i + (end ? 1 : 0)) * 3 + 2]! - o[i * 2 + 1]!];
  for (let q = 0; q < s.count; q++) {
    if (q % STEP === STEP - 1) yield;
    while (f < s.frames.length && s.frames[f]!.step <= q) [ox, oz] = [s.frames[f]!.off[0], s.frames[f++]!.off[2]];
    const [c, d] = [s.move[q]!, s.move[q + 1] ?? b.count];
    for (let i = c; i < d; i++) [off[i * 2], off[i * 2 + 1]] = [ox, oz];
    const line = s.line[q]!;
    const row = rows.row(line);
    zeroB.line(row, rows.text(line), d > c ? xz(now, off, d - 1, true) : null);
    const id = source[line]!;
    if (id < 0) {
      // 끼운 줄이 움직이는 것은 끝에서 시작한 자리로 가는 급속뿐이다
      if (ms(row).includes(0)) halts++;
      if (d > c && (n < want.length - tail.length || made.style !== 'start' || Array.from({ length: d - c }, (_, i) => b.kind[c + i]).some((x) => x !== MOVE_RAPID))) return bad('끼운 줄', 0, -1);
      continue;
    }
    const w = want[n++];
    if (!w) return bad('차례', partOf(id), id - starts[partOf(id)]!);
    const [k, q0, at] = w;
    const r = reads[k]!;
    const l0 = r.doc.steps!.line[q0]!;
    if (id !== (share[k]! >= 0 && l0 > r.end ? starts[share[k]!]! : starts[k]!) + l0) return bad('차례', k, l0);
    // 처음 프로그램의 끝 줄(M30)은 파일의 끝에 있다
    if (at !== seg && n <= want.length - tail.length) {
      const before = list[list.indexOf(at) - 1];
      loose = before !== undefined && !(before === at - 1 && segs[before]!.k === k);
      [seg, zeroed, lead] = [at, false, null];
      if (loose) {
        const { k: j, spot } = segs[before!]!;
        const est = spot.home[0] || spot.home[1] || Number.isNaN(spot.x);
        leads.set(at, (lead = { est, at: est ? [0, 0] : [spot.x, spot.z + shift[j]!] }));
        if (lead0(j) !== lead0(k)) halts--;
      }
    }
    if (halts) return bad('멈춤', k, l0);
    // ── 공구와 보정 ──
    const [t0, t1] = [word(r.rows.row(l0), 'T'), word(row, 'T')];
    if (t0?.v || t1?.v) {
      const v = t0?.v ?? -1;
      if ((maps[k]!.st.get(Math.floor(v / 100)) ?? -1) * 100 + (maps[k]!.off.get(v % 100) ?? -1) !== t1?.v) return bad('공구', k, l0);
    }
    // ── 원점 ──
    const s0 = r.doc.steps!;
    const m = a0[k]!;
    const [a, z] = [s0.move[q0]!, s0.move[q0 + 1] ?? m.count];
    for (; past[k]! <= q0; past[k]!++) {
      const p = past[k]!;
      const to = s0.move[p + 1] ?? m.count;
      zeroA[k]!.line(r.rows.row(s0.line[p]!), r.rows.text(s0.line[p]!), to > s0.move[p]! ? xz(r.doc, r.off, to - 1, true) : null);
    }
    const parked = (doc: typeof b, i: number): boolean => !!(doc.flags[i]! & FLAG_MACHINE);
    /** 원점이 다르면 셈의 끝자리가 달라, 사이클의 층 사이에 길이 없는 이동이 하나 더 나오기도 한다 */
    const real = (doc: typeof b, i: number): boolean => !parked(doc, i) && (doc.kind[i] === MOVE_ARC || Math.hypot(doc.points[i * 3 + 3]! - doc.points[i * 3]!, doc.points[i * 3 + 5]! - doc.points[i * 3 + 2]!) > tol);
    const mine = Array.from({ length: z - a }, (_, i) => a + i).filter((i) => real(m, i));
    const got = Array.from({ length: d - c }, (_, i) => c + i).filter((i) => real(b, i));
    const cuts = mine.some((i) => m.kind[i] !== MOVE_RAPID);
    if (cuts && !zeroed) {
      const [u, v] = [zeroA[k]!.now(), zeroB.now()];
      const [base, x0, z0] = u[0] === 'G10' || v[0] !== 'G10' ? u : (reads[lead0(k)]!.table.get(reads[lead0(k)]!.wcs[0] ?? 'G54')?.reduce<[string, number, number]>((o, y, i) => ((o[i + 1] = y ?? NaN), o), ['G10', NaN, NaN]) ?? u);
      const named = base === 'S' || base === 'H' || base === 'G10';
      const eq = (p: number, y: number): boolean => Object.is(p, y) || Math.abs(p - y) < tol * 2;
      if (named ? v[0] !== base || !eq(v[1], x0) || !eq(v[2], z0 + shift[k]!) : v[0] !== (maps[k]!.wcs.get(base) ?? base)) return bad('원점', k, l0);
      zeroed = true;
    }
    // 원점을 다시 잡은 줄 뒤에는 다시 본다(공구마다 G50을 적는 프로그램)
    if (gsOf(row).some((g) => WCS(g) || g === 10 || turnMeaning(g, r.sys, false) === 'set')) zeroed = false;
    // ── 이동 ──
    if (loose && lead) for (let i = c; i < d && b.kind[i] === MOVE_RAPID; i++) {
      const [x, y] = xz(now, off, i, true);
      if (parked(b, i)) [lead.est, lead.at] = [true, [x, y + shift[k]!]];
      else lead.at.push(x, y + shift[k]!);
    }
    /** 사이클의 길이 다르면 앞 프로그램이 남긴 사이클의 값(G71 R · G74 R …) 때문이다 */
    const cycle = !!r.doc.steps!.turns.get(q0)?.code;
    const off2 = (what: string): Told => bad(what, k, l0, cycle ? CYCLE_LEFT : DIFFERS);
    if (loose && !cuts) {
      // 다가가는 급속: 적은 축이 간 데만 같으면 된다
      if (got.some((i) => b.kind[i] !== MOVE_RAPID)) return bad('이동 종류', k, l0);
      if (mine.length && got.length && !gsOf(row).some((g) => g === 28 || g === 30 || g === 53)) {
        const [e0, e1] = [xz(r.doc, r.off, mine[mine.length - 1]!, true), xz(now, off, got[got.length - 1]!, true)];
        if ((['X', 'U'].some((x) => has(row, x)) && Math.abs(e0[0] - e1[0]) > tol) || (['Z', 'W'].some((x) => has(row, x)) && Math.abs(e0[1] - e1[1]) > tol)) return bad('끝점', k, l0);
      }
      continue;
    }
    if (mine.length !== got.length && !(loose && Math.abs(mine.length - got.length) === 1)) return off2('이동 수');
    // 이음 뒤의 구멍 사이클은 제 자리로 가는 급속이 하나 더 있거나 없을 수 있다
    const skip = [Math.max(0, mine.length - got.length), Math.max(0, got.length - mine.length)];
    if ([[mine, m, skip[0]], [got, b, skip[1]]].some(([l, doc, x]) => x && (doc as typeof b).kind[(l as number[])[0]!] !== MOVE_RAPID)) return off2('이동 수');
    for (let i = skip[0]!, j = skip[1]!; i < mine.length; i++, j++) {
      const [p, y] = [mine[i]!, got[j]!];
      const rapid = m.kind[p] === MOVE_RAPID;
      if (m.kind[p] !== b.kind[y]) return off2('이동 종류');
      if (maps[k]!.st.get(m.tool[p]!) !== b.tool[y]) return bad('공구', k, l0);
      const [e0, e1, s1, s2] = [xz(r.doc, r.off, p, true), xz(now, off, y, true), xz(r.doc, r.off, p, false), xz(now, off, y, false)];
      // 기준점에서 한 축만 데려오는 급속: 적지 않은 축은 아직 어림한 기준점에 있다
      const est = rapid && !!((m.flags[p]! | b.flags[y]!) & EST);
      if (['X', 'Z'].some((c2, x) => Math.abs(e0[x]! - e1[x]!) > tol && !(est && (!has(row, c2) || m.modal[p]! & MODAL_INC)))) return off2('끝점');
      if (!rapid && (Math.abs(s1[0] - s2[0]) > tol || Math.abs(s1[1] - s2[1]) > tol)) return off2('출발점');
      const mask = ~(EST | (rapid ? FLAG_COMP_LEFT | FLAG_COMP_RIGHT : 0));
      if ((m.flags[p]! & mask) !== (b.flags[y]! & mask) || m.modal[p] !== b.modal[y]) return bad('상태', k, l0);
      if (threadA[k]!(p) !== threadB(y)) return bad('나사', k, l0);
      if (!rapid) {
        const css = !!(m.modal[p]! & MODAL_CSS);
        const [u, v] = [spinA[k]!, spinB];
        if (css ? u.css[p] !== v.css[y] || (u.cap[p] ? u.cap[p] !== v.cap[y] : false) || Math.sign(m.spindle[p]!) !== Math.sign(b.spindle[y]!) : m.spindle[p] !== b.spindle[y]) return bad('주축', k, l0);
        if (Math.abs(m.feed[p]! - b.feed[y]!) > 1e-6 * Math.max(1, Math.abs(m.feed[p]!))) return bad('이송', k, l0);
        if (made.style === 'wcs' && wcsIndex(maps[k]!.wcs.get(nameOf(m.wcs[p]!, r.doc.dialect === 'haas')) ?? nameOf(m.wcs[p]!, r.doc.dialect === 'haas')) !== b.wcs[y]) return bad('작업 좌표계', k, l0);
      }
      if (m.kind[p] === MOVE_ARC) {
        const [g, h] = [m.arc[p]!, b.arc[y]!];
        if ((g < 0) !== (h < 0)) return off2('원호');
        if (g >= 0) {
          const [A, B] = [r.doc.arcs, now.arcs];
          if (A.plane[g] !== B.plane[h] || Math.abs(A.sweep[g]! - B.sweep[h]!) > 1e-6 || Math.abs(A.center[g * 3]! - r.off[p * 2]! - B.center[h * 3]! + off[y * 2]!) > tol || Math.abs(A.center[g * 3 + 2]! - r.off[p * 2 + 1]! - B.center[h * 3 + 2]! + off[y * 2 + 1]!) > tol) return off2('원호');
        }
      }
      moves++;
    }
    loose = false;
  }
  if (halts) return bad('멈춤', 0, -1);
  if (n !== want.length) return bad('차례', want[n]![0], reads[want[n]![0]]!.doc.steps!.line[want[n]![1]]!);
  return yield* sameShape(parts, made, leads, moves);
}
const nameOf = (i: number, haas: boolean): string => (i > 5 && i < 255 ? `${haas ? 'G154' : 'G54.1'} P${i - 5}` : `G${54 + (i === 255 ? 0 : i)}`);

/** 새 차례로 깎은 봉이 적은 차례대로 깎은 봉과 같은가: 토막마다 걷어 낸 살과 급속이 닿은 줄, 끊은 자리, 마지막 모양 */
export function* sameShape(parts: readonly TurnPart[], made: Pick<TurnJoined<Shaped>, 'segs' | 'list' | 'reads' | 'shift' | 'runs'>, leads: ReadonlyMap<number, Lead>, moves: number): Generator<void, Told> {
  const { segs, list, reads, shift, runs } = made;
  const inch = parts[0]!.doc.units === 'inch';
  const moved = list.some((x, n) => x !== n);
  let unsure: { part: number; line: number } | null = null;
  const lineOf = (at: number, move: number): { part: number; line: number } => {
    const s = segs[at]!;
    const d = reads[s.k]!.doc.moves;
    return { part: s.k, line: d.count ? d.line[Math.min(d.count - 1, Math.max(s.move, move))]! : s.call };
  };
  const say = (text: string, what: string, at: number, move: number, piece: { from: number }): Told => ({ text, what, ...lineOf(at, piece.from + move) });
  for (const g of runs) {
    if (!g.cut) continue;
    const { stock, run: was } = g.cut;
    const mine = list.filter((x) => g.segs.includes(x));
    const pieces = mine.map((x) => pieceOf(parts[segs[x]!.k]!, reads[segs[x]!.k]!.off, segs[x]!, shift[segs[x]!.k]!, idOf(segs[x]!.k), leads.get(x) ?? null));
    const run = yield* runPieces(pieces, stock, inch);
    for (const [n, x] of mine.entries()) {
      const [a, b] = [was.pieces[g.segs.indexOf(x)]!, run.pieces[n]!];
      const deep = (l: typeof a.hits): number => l.reduce((v, h) => Math.max(v, h.depth), 0);
      const tol = inch ? 0.001 : 0.02;
      // 차례가 그대로인데 처음부터 급속이 소재를 지나면 소재의 어림이 틀린 것이다: 다가가는 길을 견줄 수 없다고 말한다
      if (!moved && deep(a.hits) > tol) {
        unsure ??= lineOf(x, segs[x]!.move + a.hits.find((h) => h.depth === deep(a.hits))!.move);
        continue;
      }
      if (b.hits.length && deep(b.hits) > deep(a.hits) + tol) return say(RAPID, '급속', x, b.hits.find((h) => h.depth === deep(b.hits))!.move, pieces[n]!);
      if (b.late >= 0 && a.late < 0) return say(SHAPE, '떨어진 조각', x, b.late, pieces[n]!);
      if (Math.abs(a.volume - b.volume) > 1e-6 * Math.max(1, a.volume) + (inch ? 1e-6 : 1e-2)) return say(SHAPE, '깎은 양', x, 0, pieces[n]!);
      if (!a.parted !== !b.parted || (a.parted && Math.abs(a.parted[0] - b.parted![0]) > tol)) return say(SHAPE, '끊은 자리', x, 0, pieces[n]!);
    }
    const z = solidsDiffer(was.solid, run.solid, inch ? 1e-4 : 2e-3);
    if (z !== null && !unsure) return { text: SHAPE, what: '모양', part: g.of[0]!, line: -1 };
  }
  return { moves, unsure };
}
