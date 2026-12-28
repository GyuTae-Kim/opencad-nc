/**
 * 624차: 프로그램의 자리를 옮기고 · 돌리고 · 뒤집고 · 여러 벌 놓은 새 파일을 짓는다(순수 셈 — 화면은 src/app/place-ui.ts).
 *
 * 방법은 둘이다. **고쳐 적기**(way 'write')는 좌표의 글을 다시 적는다. **기능 넣기**(way 'code')는 좌표를 그대로 두고 컨트롤러가 받는 코드(CODES)를 앞뒤에 끼운다.
 *
 * **차례대로 돌며 고친다**(walk): 같은 글도 G90과 G91, 켜 둔 사이클과 평면에 따라 뜻이 다르므로 부프로그램까지 부르는 차례대로 지나며 고친다. 한 줄을 여러 번 지나면 늘 같은 글이 나와야 한다.
 * 다르면(고른 공구와 고르지 않은 공구가 함께 부르는 부프로그램, G90에서도 G91에서도 부르는 부프로그램) 한 글로 적을 수 없는 것이라 짓지 않는다. 그래서 두 번 옮겨지는 줄이 없다.
 *
 * **짐작하지 않는다**: 뜻을 아는 G 코드만 지나고, 고쳐야 하는 자리에 변수나 식이 있으면 그 줄을 알리고 멈춘다.
 *
 * **지은 뒤에 다시 읽어 견준다**(samePlaced): 새 파일의 이동 하나하나가 처음 이동을 수식으로 옮긴 것과 같을 때만 낸다. 고친 글이 아니라 해석한 길을 견주므로, 위의 규칙이 틀렸거나 빠졌으면 여기서 걸린다.
 *
 * 비스듬히 돌릴 때: 자리마다 프로그램이 쓰는 자릿수로 반올림한다. 증분은 지나온 반올림을 다음 이동에서 갚아 쌓이지 않게 하고, 원호의 I J는 반올림한 두 끝에서의 반지름이 크게 어긋나지 않는 것으로 고른다.
 * R로 적은 원호는 반원에 가까울수록 끝점의 0.001 mm가 가운데를 0.1 mm까지 옮기므로, 90도를 넘게 도는 것은 I J로 바꿔 적는다.
 *
 * 일의 양: 지나는 줄의 수 × 벌 수(부프로그램은 부를 때마다). 화면이 멈추지 않게 STEP줄마다 쉰다(yield).
 */
import { editBase, editedBytes, type Piece } from './edit';
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, FLAG_COOLANT, FLAG_MACHINE, FLAG_MACHINE_EST, FLAG_START_EST, FLAG_TOOL_LENGTH, MODAL_PLANE, MODAL_XF, MOVE_ARC, MOVE_RAPID, type NcBreaks, type NcCompRun, type NcDialect } from './model';
import { callOf, type Why } from './restart';
import { sourceLine, type NcSource } from './text';

/** 바라는 자리. 차례는 거울 → 돌리기 → 옮기기 → 벌마다의 간격 */
export interface PlaceAsk {
  move: readonly [number, number, number];
  /** 반시계로 도는 각(도)과 가운데 */
  turn: number;
  center: readonly [number, number];
  /** 부호를 뒤집는 축과, 뒤집는 자리 */
  mirror: 'X' | 'Y' | null;
  mirrorAt: number;
  /** X쪽 · Y쪽 벌 수와 간격 */
  count: readonly [number, number];
  pitch: readonly [number, number];
  /** 여러 벌의 차례: 공구마다 모두 · 부품마다 끝까지 */
  order: 'tool' | 'part';
  /** 공구를 부른 차례(0부터) 가운데 옮길 것. null = 온 프로그램 */
  only: ReadonlySet<number> | null;
  way: 'write' | 'code';
}

/** x' = a x + b y + ox, y' = c x + d y + oy, z' = z + oz */
export interface Turned {
  a: number;
  b: number;
  c: number;
  d: number;
  ox: number;
  oy: number;
  oz: number;
  /** 628차: 배율(G51)을 좌표로 풀 때만. s = X와 Y의 배율(축마다 다르면 NaN), k = Z의 배율. a ~ d에는 이미 들어 있다 */
  s?: number;
  k?: number;
}
export const SAME: Turned = { a: 1, b: 0, c: 0, d: 1, ox: 0, oy: 0, oz: 0 };
/** 90도 단위는 0과 ±1로 딱 떨어지게 */
const unit = (deg: number): [cos: number, sin: number] => {
  const q = (((deg % 360) + 360) % 360) / 90;
  if (Number.isInteger(q)) return [[1, 0], [0, 1], [-1, 0], [0, -1]][q] as [number, number];
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r)];
};
function mapOf(ask: PlaceAsk, col = 0, row = 0): Turned {
  const [cos, sin] = unit(ask.turn);
  const [mx, my] = [ask.mirror === 'X' ? -1 : 1, ask.mirror === 'Y' ? -1 : 1];
  const [px, py] = [mx < 0 ? 2 * ask.mirrorAt : 0, my < 0 ? 2 * ask.mirrorAt : 0];
  const [cx, cy] = ask.center;
  const [qx, qy] = [px - cx, py - cy];
  const zero = (v: number): number => v + 0;
  return {
    a: zero(cos * mx),
    b: zero(-sin * my),
    c: zero(sin * mx),
    d: zero(cos * my),
    ox: clean(cx + cos * qx - sin * qy + ask.move[0] + col * ask.pitch[0]),
    oy: clean(cy + sin * qx + cos * qy + ask.move[1] + row * ask.pitch[1]),
    oz: ask.move[2],
  };
}
/** 0.1 + 0.2의 끝자리 */
const clean = (v: number): number => Math.round(v * 1e9) / 1e9 + 0;
const det = (t: Turned): number => t.a * t.d - t.b * t.c;
/** 축이 그대로 · 두 축이 서로 바뀜 · 비스듬함 */
type Shape = 'axis' | 'swap' | 'skew';
const shapeOf = (t: Turned): Shape => (t.s !== undefined ? 'skew' : t.b === 0 && t.c === 0 ? 'axis' : t.a === 0 && t.d === 0 ? 'swap' : 'skew');
/** 돌리거나 뒤집지 않는다 */
const plain = (t: Turned): boolean => t.a === 1 && t.d === 1 && (t.k ?? 1) === 1;
const still = (t: Turned): boolean => plain(t) && !t.ox && !t.oy && !t.oz;
const px = (t: Turned, x: number, y: number): number => t.a * x + t.b * y + t.ox;
const py = (t: Turned, x: number, y: number): number => t.c * x + t.d * y + t.oy;
/** 원호의 평면(0 G17 · 1 G18 · 2 G19)이 가는 평면과, 도는 쪽이 바뀌는가 */
function planeOf(t: Turned, plane: number): [plane: number, flip: boolean] {
  const s = det(t);
  if (!plane) return [0, s < 0];
  const [nx, ny] = plane === 1 ? [s * t.b, s * t.d] : [s * t.a, s * t.c];
  return Math.abs(ny) > Math.abs(nx) ? [1, ny < 0] : [2, nx < 0];
}

// ───────────────────────── 문서 ─────────────────────────

interface PlaceMoves {
  count: number;
  kind: Uint8Array;
  points: Float64Array;
  line: Uint32Array;
  tool: Int32Array;
  feed: Float32Array;
  spindle: Float32Array;
  flags: Uint16Array;
  wcs: Uint8Array;
  modal: Uint16Array;
  hNum: Int16Array;
  dNum: Int16Array;
  arc: Int32Array;
}
export interface PlaceDoc {
  kind: 'gcode' | 'heidenhain';
  dialect: NcDialect;
  units: 'mm' | 'inch';
  lathe?: boolean;
  moves: PlaceMoves;
  arcs: { center: Float64Array; plane: Uint8Array; sweep: Float64Array };
  source: NcSource;
  notices?: readonly { kind: string; whole?: boolean }[];
  breaks?: Pick<NcBreaks, 'base'>;
  compRuns?: readonly NcCompRun[];
  warnItems: readonly { text: string; line: number }[];
}

/** 새 파일의 이동이 처음 이동 [from, to)를 t로 옮긴 것. link = 앞의 것과 이어지지 않는다(앞 벌이 끝난 데서 건너온다) */
export interface Chunk {
  from: number;
  to: number;
  t: Turned;
  link: boolean;
  /** 625차: 여러 프로그램을 합친 파일(src/join.ts) */
  side?: Side;
  /** 처음 이동의 출발점은 앞 토막이 다가간 자리다(이동이 없던 앞 토막은 견줄 것이 없어 빠진다) */
  apart?: boolean;
  /** 629차: 이 토막 앞에 이음을 넣었으면, 토막이 시작하는 줄 */
  line?: number;
  /** 644차: 앞 토막에서 이 높이(앞 프로그램의 좌표)로 건너온다. 없으면 이 토막이 가장 높이 가는 데나 기계 끝이어야 한다 */
  low?: number;
}
/** 토막이 온 프로그램과, 그 번호들이 새 파일에서 가는 번호. base = 새 줄 → 처음 줄(source)에서 그 프로그램의 첫 줄 */
export interface Side {
  doc: PlaceDoc;
  base: number;
  tool(n: number): number;
  h(n: number): number;
  d(n: number): number;
  wcs(n: number): number;
}
/** 바뀌거나 더한 줄: 처음 줄(더한 줄은 -1), 새 글, 새 파일의 줄 번호, 몇째 벌(0부터) */
export interface PlaceRow {
  from: number;
  text: string;
  at: number;
  copy: number;
}
export interface Placed {
  bytes: Uint8Array<ArrayBuffer>;
  rows: PlaceRow[];
  /** 새 줄 → 처음 줄(더한 줄은 -1) */
  source: Int32Array;
  chunks: Chunk[];
  notes: Why[];
  /** 어떤 근거로 어떤 코드를 넣었는지(기능 넣기) */
  codes: string[];
  /** 반올림의 자리(소수 몇째) */
  digits: number;
  /** 뒤집은 길을 깎는다: 하향 절삭과 상향 절삭이 바뀐다 */
  climbs: boolean;
  /** 626차: 새 파일이 도는 차례대로의 공구 교환(글을 따라갈 수 없는 프로그램이면 null) */
  changes: Change[] | null;
}
/** 626차: 실제로 도는 공구 교환 하나: 그 줄, 부르는 공구(번호로 적지 않았으면 NaN), 주 프로그램의 줄(부프로그램 안이면 부른 줄) */
export type Change = [line: number, tool: number, main: number];
type PlaceResult = { ok: true; made: Placed } | { ok: false; whys: Why[] };

// ───────────────────────── 까닭 ─────────────────────────

const LATHE = '선반 프로그램은 짓지 않습니다. 부품을 옮겨도 X는 늘 회전 중심에서 잰 지름입니다.';
const HEIDENHAIN = 'Heidenhain 대화식 프로그램은 아직 짓지 않습니다.';
const SIE_WRITE = 'Sinumerik 프로그램은 좌표를 고쳐 적지 않습니다. 「컨트롤러의 기능 넣기」를 고르십시오.';
const SIE_PART = 'Sinumerik 프로그램은 온 프로그램을 한 벌로 옮기는 것만 짓습니다.';
const NOTHING = '옮기지도 돌리지도 뒤집지도 않았습니다. 칸에 값을 넣으십시오.';
const SAME_SPOT = '벌 사이의 간격이 0이라 같은 자리를 여러 번 깎게 됩니다. 간격을 넣으십시오.';
export const FLOW = '변수로 갈라지거나 되풀이하는 줄이 있어, 줄마다 무엇이 켜져 있는지 정할 수 없습니다.';
export const VAR = '고쳐야 하는 자리에 변수나 식이 있습니다. 「컨트롤러의 기능 넣기」로는 옮길 수 있습니다.';
const ROTARY = '회전축을 쓰는 줄입니다. 부품을 옮기면 회전 중심에서의 거리가 달라져 좌표만 옮길 수 없습니다.';
const UNREAD = (t: string): string => `뜻을 읽지 못한 「${t}」이(가) 있습니다.`;
const CODE = (c: string): string => `「${c}」이(가) 있는 줄은 어떻게 옮겨야 하는지 몰라 짓지 않습니다.`;
const FRAMED = (c: string): string => `프로그램이 「${c}」(으)로 좌표를 이미 돌리거나 뒤집거나 옮깁니다. 겹치면 어디로 가는지 정할 수 없습니다.`;
const MIXED = '중간에 inch와 mm를 바꿉니다.';
const NO_SUB = (name: string): string => `부프로그램 ${name}을(를) 이 파일에서 찾지 못했습니다. 함께 옮기지 않으면 부품이 어긋납니다.`;
const SHARED = '이 줄은 지날 때마다 다르게 고쳐야 해서 한 글로 적을 수 없습니다(부프로그램을 서로 다른 상태에서 부릅니다).';
const COPIED = '부프로그램의 좌표가 벌마다 달라 한 글로 적을 수 없습니다. 「컨트롤러의 기능 넣기」로는 여러 벌 놓을 수 있습니다.';
const HOME = '한 축만 기준점으로 보내는 줄입니다. 돌리면 다른 축이 가게 되어 정할 수 없습니다.';
const LOST_XY = '이 줄에서 적지 않은 축의 자리를 몰라, 비스듬히 돌린 좌표를 적을 수 없습니다.';
const SIDE = 'G18 · G19 평면의 원호나 사이클은 비스듬히 돌릴 수 없습니다.';
const SIDE_CYCLE = 'G18 · G19 평면의 고정 사이클은 돌리거나 뒤집지 않습니다.';
const SHIFTED = '비켜서 나오는 쪽(I · J)을 적은 보링이라 돌리거나 뒤집지 않습니다.';
const UNEVEN = '축마다 배율이 다른 채로 도는 원호입니다. 타원이 되어 원호로 적을 수 없습니다.';
export const PECK_SCALED = 'Z에 배율을 켠 채로 쪼아 뚫습니다. 쪼는 깊이(Q)에도 배율이 드는지 확인하지 못해 좌표로 바꾸지 않습니다.';
const PART_G52 = 'G52에 한 축만 적어, 돌리면 다른 축에 남은 값을 알 수 없습니다.';
export const SKIP = '건너뛰기 표시(/)가 있는 줄이 자리나 상태를 바꿉니다. 스위치에 따라 달라져 한 글로 적을 수 없습니다.';
const TWICE = '한 줄에 같은 낱말을 두 번 적었습니다.';
const DEEP_CALL = '부프로그램이 너무 깊거나 끝나지 않습니다.';
const TOOL_SUB = '부프로그램 안에서 공구를 바꿔, 공구마다 나눌 수 없습니다. 「부품마다 끝까지」를 고르거나 온 프로그램을 옮기십시오.';
const PART_ONLY = '고른 공구만 여러 벌 놓을 때는 차례를 「공구마다 모두」로 고르십시오.';
export const NO_END = '프로그램이 끝나는 줄(M30 · M2)을 찾지 못했습니다.';
const NO_CODE = '이 컨트롤러에는 그렇게 옮기는 코드가 없거나, 있는지 확인하지 못했습니다. 「좌표를 고쳐 적기」를 고르십시오.';
/**
 * 한 축만 거울이면 원호와 보정뿐 아니라 좌표 회전의 방향도 뒤집힌다(535차가 적은 Fanuc 안내 글의 검색 요지, 624차 검토에서 다시 봄. 정본 설명서는 읽지 못함).
 * 그러면 G51.1 뒤의 G68 R17.5는 -17.5도로 돈다. 이 앱의 해석기는 적힌 대로 돌리므로 다시 읽어 견주는 것으로는 드러나지 않는다: 짓지 않는다
 */
const FLIP_TURN = '기능으로 거울과 돌리기를 함께 넣으면 도는 방향이 반대가 되는 컨트롤러가 있어 짓지 않습니다. 「좌표를 고쳐 적기」를 고르십시오.';
const COPY_CODE = '기능을 넣어 여러 벌 놓을 때는 옮기기만 됩니다. 돌리거나 뒤집은 것을 여러 벌 놓으려면 「좌표를 고쳐 적기」를 고르십시오.';
const ONLY_CODE = '고른 공구만 옮길 때는 「좌표를 고쳐 적기」를 고르십시오.';
const AT_COMP = '반경 보정을 켠 채로 좌표 회전이나 거울을 켜고 꺼야 하는 줄입니다. 알람이 납니다.';
const AT_CYCLE = '고정 사이클을 켠 채로 좌표 회전이나 거울을 켜고 꺼야 하는 줄입니다.';
const FIRST = '좌표 회전이나 거울을 켠 뒤의 첫 이동은 G90으로 X와 Y를 함께 적어야 합니다.';
const IN_SUB = '부프로그램 안에서 원점이나 기준점을 다뤄(G28 · G53 · G54 …), 좌표 회전이나 거울을 켜고 끌 데가 없습니다.';
const IN_FLOW = '되풀이하거나 갈라지는 줄 사이에서 좌표 회전이나 거울을 켜고 꺼야 합니다.';
const DIFFERS = '지은 파일을 다시 읽으니 이 줄의 이동이 처음 길을 옮긴 것과 다릅니다.';
const DRIFT = (off: string): string => `G91로 되풀이하는 자리의 반올림이 쌓여 처음 길에서 ${off}만큼 벗어납니다. 「컨트롤러의 기능 넣기」를 고르거나 90도 단위로 돌리십시오.`;
const SWAPPED = '지은 파일을 다시 읽으니 공구를 바꾸는 줄이나 그 공구가 처음 프로그램과 다릅니다.';
const WARNED = '지은 파일을 읽으니 처음 파일에 없던 경고가 나옵니다.';
const LINK = '이 공구는 안전 높이로 올라가지 않은 채 끝나, 다음 벌로 건너가다 부딪칠 수 있습니다.';

const N_LEFT = (n: number): string => `주 프로그램이 지나지 않는 줄에도 좌표가 ${n}줄 있습니다. 그 줄은 고치지 않았습니다.`;
const N_DOTLESS = '소수점 없이 적은 좌표가 있습니다. 정보 탭의 해석 설정대로 읽어, 고친 값에는 소수점을 넣었습니다. 기계가 그 수를 어떻게 읽는지 확인하십시오.';
const N_WCS = '작업 좌표계를 여럿 씁니다. 저마다 그 좌표계의 원점을 기준으로 돌리거나 뒤집었습니다.';
const N_THREAD = '나선으로 도는 원호가 있습니다. 나사를 깎는 길이면 뒤집힌 뒤에는 왼나사가 됩니다.';
const N_TAP = '탭은 도는 쪽을 그대로 둡니다. 뒤집은 부품에도 처음과 같은 쪽 나사가 납니다.';
export const N_33 = 'Haas의 G52는 설정 33에 따라 다르게 움직입니다. 설정이 FANUC인지 확인하십시오.';
const N_HOME = '좌표 회전이나 거울을 끈 뒤 X · Y를 G91로 기준점에 보냅니다. 끈 뒤의 첫 이동은 G90이어야 하는 기계가 있으니 확인하십시오.';
const N_SUBS = (names: string): string => `부품 하나를 깎는 줄을 부프로그램 ${names}(으)로 옮겼습니다. 컨트롤러에 같은 번호가 있는지 확인하십시오.`;
const N_ROUND = (n: number): string => `돌린 좌표는 소수 ${n}자리에서 반올림했습니다.`;

// ───────────────────────── 한 줄의 낱말 ─────────────────────────

export interface Word {
  /** 글자(대문자) */
  c: string;
  at: number;
  /** 값의 자리 [from, end) */
  from: number;
  end: number;
  /** 값. 변수나 식이면 null */
  v: number | null;
  /** 모서리의 ,R · ,C */
  comma: boolean;
}
export interface Row {
  words: Word[];
  skip: boolean;
  /** 갈라지기 · 되풀이 · 이름으로 부르는 부프로그램 */
  flow: boolean;
  /** 변수에 값을 넣는 줄 */
  set: boolean;
  /** 읽지 못한 글 */
  odd: string | null;
}
const NUM = /[-+]?\s*(?:\d+\.?\d*|\.\d+)/y;
const isLetter = (c: string | undefined): boolean => c !== undefined && ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'));
/** 식이 끝나는 자리(#1 · #[#2+1] · #<이름> · [ … ]), 아니면 -1 */
function exprEnd(t: string, from: number): number {
  let i = from;
  while (t[i] === '-' || t[i] === '+' || t[i] === ' ') i++;
  while (t[i] === '#') i++;
  if (t[i] === '[') {
    let deep = 0;
    for (; i < t.length; i++) {
      if (t[i] === '[') deep++;
      else if (t[i] === ']' && !--deep) return i + 1;
    }
    return -1;
  }
  if (t[i] === '<') return t.indexOf('>', i) + 1 || -1;
  const m = i > from && t[i - 1] === '#' ? /\d+/y : null;
  if (!m) return -1;
  m.lastIndex = i;
  return m.exec(t) ? m.lastIndex : -1;
}
export function readRow(t: string): Row {
  const row: Row = { words: [], skip: false, flow: false, set: false, odd: null };
  let comma = false;
  for (let i = 0; i < t.length; ) {
    const c = t[i]!;
    if (c === '(') {
      let deep = 1;
      while (++i < t.length && (deep += t[i] === '(' ? 1 : t[i] === ')' ? -1 : 0));
      i++;
    } else if (c === ';' || c === '%' || (c === '$' && !row.words.length)) break;
    else if (c === '/' && !row.words.some((w) => w.c !== 'N')) {
      row.skip = true;
      i++;
      if (/\d/.test(t[i] ?? '')) i++;
    } else if (c === ',') {
      comma = true;
      i++;
    } else if (c === '#' && !row.words.some((w) => w.c !== 'N')) {
      row.set = true;
      break;
    } else if (isLetter(c)) {
      if (isLetter(t[i + 1])) {
        const w = /^[A-Za-z]+/.exec(t.slice(i))![0];
        if (/^(?:IF|WHILE|GOTO|DO|END|THEN|SUB|ENDSUB|CALL|RETURN|ELSE|ELSEIF|ENDIF|ENDWHILE|REPEAT|ENDREPEAT|BREAK|CONTINUE)/i.test(w)) row.flow = true;
        else row.odd = w;
        break;
      }
      let k = i + 1;
      while (t[k] === ' ' || t[k] === '\t') k++;
      NUM.lastIndex = k;
      const q = NUM.exec(t);
      const word: Word = { c: c.toUpperCase(), at: i, from: k, end: q ? NUM.lastIndex : exprEnd(t, k), v: q ? Number(q[0].replace(/\s/g, '')) : null, comma };
      if (word.end < 0) {
        // o<이름> call
        row.odd = c + (t[i + 1] ?? '');
        break;
      }
      row.words.push(word);
      comma = false;
      i = word.end;
    } else if (c <= ' ' || c === '\u00a0') i++;
    else {
      // DO1 · THEN · 식의 비교 따위는 앞에서 걸린다. 남은 기호는 읽지 못한 것이다
      row.odd = c;
      break;
    }
  }
  const [o] = row.words.filter((w) => w.c !== 'N');
  if (o?.c === 'O' && (row.odd || o.v === null)) [row.flow, row.odd] = [true, null];
  return row;
}

/** 소수 몇째까지 적었나 */
const places = (t: string): number => (t.includes('.') ? t.length - t.indexOf('.') - 1 : 0);
const roundTo = (v: number, digits: number): number => Number(v.toFixed(digits)) + 0;
/** v를 was의 꼴로 적는다: 소수점과 뒤의 0, 앞의 0을 뺀 꼴, + 부호. bare = 소수점 없는 수를 그대로 받는 컨트롤러 */
export function writeNum(v: number, was: string, digits: number, bare: boolean): string {
  const r = roundTo(v, digits);
  let need = 0;
  while (need < digits && Math.abs(r - Number(r.toFixed(need))) > 1e-9) need++;
  const dot = was.includes('.');
  const n = Math.max(need, dot ? Math.min(places(was), 9) : 0);
  let s = Math.abs(r).toFixed(n);
  if (!n && (dot || !bare)) s += '.';
  if (/^[-+]?\s*\./.test(was) && s.startsWith('0.') && s.length > 2) s = s.slice(1);
  return (r < 0 ? '-' : /^\s*\+/.test(was) ? '+' : '') + s;
}

// ───────────────────────── 차례대로 지나기 ─────────────────────────

/** 켜 둔 것 */
export interface At {
  abs: boolean;
  motion: number;
  plane: number;
  cycle: number;
  comp: boolean;
  /** 원호의 중심을 절대로 적음(G90.1) */
  arcAbs: boolean;
  /** 625차: 구멍마다 나오는 높이(G98 · G99), 켜 둔 틀(G52 · G68 · G51 …), 길이 보정 */
  ret: string;
  frame: string;
  long: boolean;
  per: string;
  wcs: string;
  speed: string;
  spin: string;
  cool: string;
  feed: string;
  /** 프로그램에 적은 자리(모르면 null)와, 새 프로그램에 적은 자리 */
  x: number | null;
  y: number | null;
  nx: number;
  ny: number;
  /** 증분을 이은 자리: 이 부프로그램에 들어왔거나 절대로 적은 뒤로 온 만큼과, 새 프로그램에서 온 만큼 */
  ex: number;
  ey: number;
  mx: number;
  my: number;
  /** 628차: 증분으로 온 Z와 새 프로그램에서 온 Z(배율만 쓴다) */
  ez: number;
  mz: number;
  /** 절대로 적은 자리의 수: 부프로그램에서 늘었으면 증분을 잇는 틀이 거기서 새로 시작했다 */
  pins: number;
}
export const start = (): At => ({ abs: true, motion: 0, plane: 0, cycle: 0, comp: false, arcAbs: false, ret: '', frame: '', long: false, per: '', wcs: '', speed: '', spin: '', cool: '', feed: '', x: null, y: null, nx: 0, ny: 0, ex: 0, ey: 0, mx: 0, my: 0, ez: 0, mz: 0, pins: 0 });

export const STEP = 4000;
const DEEP = 10;
const MOST = 20_000_000;

/** 낱말의 뜻을 바꾸지 않고 지나는 G 코드. 나머지는 하나씩 다루거나(line) 모르는 것이다 */
const PASS = new Set([9, 20, 21, 33, 43, 44, 49, 61, 61.1, 62, 64, 93, 94, 95, 96, 97, 98, 99, 187, 103, 5.1, 8, 5]);
const CYCLES = new Set([73, 74, 76, 81, 82, 83, 84, 85, 86, 87, 88, 89]);
export const isWcs = (g: number): boolean => (g >= 54 && g < 60) || g === 154;
/** 좌표를 돌리거나 뒤집거나 키우는 코드와 그것을 끄는 코드 */
const FRAME_ON = new Set([68, 51, 51.1, 101, 16, 68.2, 68.3, 68.4, 268, 7.1, 107, 12.1, 112]);
const FRAME_OFF = new Set([69, 50, 50.1, 100, 15, 269]);
/** 끄는 코드가 끄는 것 */
const OFFS: Record<number, RegExp> = { 69: / G(?:68|68\.\d|268)(?= |$)/g, 50: / G51(?= |$)/g, 50.1: / G51\.1(?= |$)/g, 100: / G101(?= |$)/g, 15: / G16(?= |$)/g, 269: / G268(?= |$)/g };
const gText = (g: number): string => `G${g}`;

/** 한 줄을 지날 때마다 부른다: 그 줄, 지나기 앞의 상태, 주 프로그램의 줄(부프로그램 안이면 부른 줄), 깊이, 지난 뒤의 상태, 그 줄의 첫 이동 */
type See = (row: Row, line: number, was: At, main: number, depth: number, now: At, move: number) => void;

/** 줄을 고치거나 살피다가 멈춘 까닭 */
export class Stop extends Error {
  constructor(public why: Why) {
    super(why.text);
  }
}
export const stop = (text: string, line: number): never => {
  throw new Stop({ text, line });
};

export class Walker {
  readonly rows: (Row | undefined)[] = [];
  readonly texts: (string | undefined)[] = [];
  /** 지난 줄 */
  readonly seen: Uint8Array;
  /** 공구를 부른 주 프로그램의 줄, 그 뒤의 첫 이동, 부른 뒤의 상태 */
  calls: { line: number; move: number; at: At }[] = [];
  /** 공구를 부프로그램 안에서 바꾼 첫 줄 */
  inner = -1;
  /** 주 프로그램이 끝나는 줄과 그때의 상태 */
  end = -1;
  wcs = new Set<string>();
  flows: number[] = [];
  /** 이 줄들(주 프로그램)에 들어설 때의 상태를 담아 둔다 */
  readonly want = new Map<number, At | null>();
  /** M6이 있는 프로그램: T는 다음 공구를 부르기만 한다 */
  m6 = false;
  private readonly index = new Map<string, number>();

  constructor(
    readonly d: PlaceDoc,
    /** 갈라지는 줄에서 멈춘다(고쳐 적기) */
    private readonly strict: boolean,
  ) {
    this.seen = new Uint8Array(d.source.lineCount);
  }
  /** 부르는 이름이 시작하는 줄과, M6으로 바꾸는 프로그램인지. 돌기 전에 한 번 */
  *scan(): Generator<void, this> {
    for (let i = 0; i < this.d.source.lineCount; i++) {
      if (i % STEP === STEP - 1) yield;
      const t = this.text(i);
      const m = /^\s*(?:\/\d?\s*)?(?:N\s*\d+\s*)?([O:N])\s*0*(\d+)/i.exec(t);
      const o = m && `${m[1] === ':' ? 'O' : m[1]!.toUpperCase()}${m[2]}`;
      if (o && !this.index.has(o)) this.index.set(o, i);
      const nn = /^\s*(?:\/\d?\s*)?N\s*0*(\d+)/i.exec(t);
      if (nn && !this.index.has(`N${nn[1]}`)) this.index.set(`N${nn[1]}`, i);
      this.m6 ||= /(?:^|[^A-Z])M\s*0*6(?!\d)/i.test(t.replace(/\([^)]*\)?/g, ' '));
    }
    return this;
  }

  /** O100 · N100이 시작하는 줄 */
  find(name: string): number | undefined {
    return this.index.get(name);
  }
  text(i: number): string {
    return (this.texts[i] ??= sourceLine(this.d.source, i));
  }
  row(i: number): Row {
    return (this.rows[i] ??= readRow(this.text(i)));
  }

  /** see가 줄마다 할 일을 한다. 이동 번호는 줄의 차례로 맞춘다 */
  *run(see: See): Generator<void, void> {
    const m = this.d.moves;
    let s = start();
    let j = 0;
    let steps = 0;
    this.calls = [];
    this.wcs = new Set();
    this.flows = [];
    this.inner = this.end = -1;
    /** 돌려주는 것: 프로그램이 끝났나 */
    const go = function* (this: Walker, from: number, depth: number, main: number): Generator<void, boolean> {
      for (let i = from; i < this.d.source.lineCount; i++) {
        if (++steps % STEP === 0) yield;
        if (steps > MOST) stop(DEEP_CALL, i);
        const row = this.row(i);
        this.seen[i] = 1;
        const at = depth ? main : i;
        if (row.flow) {
          if (this.strict) stop(FLOW, i);
          this.flows.push(i);
        }
        if (row.odd !== null && this.strict) stop(UNREAD(row.odd), i);
        const was = s;
        if (!depth && this.want.has(i)) this.want.set(i, was);
        s = { ...s };
        this.modal(row, i, s);
        const ms = row.words.flatMap((w) => (w.c === 'M' && w.v !== null ? [w.v] : []));
        // 공구를 바꾸는 줄: 그 줄의 이동부터 새 공구다
        if (this.swaps(row)) {
          if (depth) this.inner = this.inner < 0 ? i : this.inner;
          else this.calls.push({ line: i, move: j, at: s });
        }
        see(row, i, was, at, depth, s, j);
        while (j < m.count && m.line[j] === i) j++;
        const p = row.words.find((w) => w.c === 'P')?.v ?? null;
        const l = row.words.find((w) => w.c === 'L' || w.c === 'K')?.v ?? null;
        if ((ms.includes(98) || ms.includes(97)) && !row.flow) {
          if (p === null) stop(VAR, i);
          const [to, reps] = ms.includes(97) ? [p!, l ?? 1] : callOf(this.d, p!, l, (n) => this.index.has(`O${n}`));
          const name = `${ms.includes(97) ? 'N' : 'O'}${to}`;
          const sub = this.index.get(name);
          if (sub === undefined || depth >= DEEP) stop(sub === undefined ? NO_SUB(name) : DEEP_CALL, i);
          for (let k = 0; k < reps; k++) {
            const { ex, ey, mx, my, ez, mz, pins } = s;
            Object.assign(s, { ex: 0, ey: 0, mx: 0, my: 0, ez: 0, mz: 0 });
            if (yield* go.call(this, sub! + (ms.includes(97) ? 0 : 1), depth + 1, at)) return true;
            // 절대로 적은 자리가 없었으면 부른 쪽의 것에 이어 붙인다
            if (s.pins === pins) Object.assign(s, { ex: ex + s.ex, ey: ey + s.ey, mx: mx + s.mx, my: my + s.my, ez: ez + s.ez, mz: mz + s.mz });
          }
        }
        if (ms.includes(99)) {
          if (p !== null && depth) stop(FLOW, i);
          if (depth) return false;
        }
        if (ms.includes(30) || ms.includes(2) || (ms.includes(99) && !depth)) {
          if (depth) stop(NO_END, i);
          this.end = i;
          return true;
        }
      }
      return depth === 0;
    };
    yield* go.call(this, 0, 0, 0);
  }
  /** 공구를 바꾸는 줄인가 */
  swaps(row: Row): boolean {
    return row.words.some((w) => (this.m6 ? w.c === 'M' && w.v === 6 : w.c === 'T' && !!w.v));
  }
  /** 켜고 끄는 코드 */
  modal(row: Row, line: number, s: At): void {
    if (row.set) return;
    for (const w of row.words) {
      const { c, v } = w;
      if (v === null) continue;
      const say = `${c}${this.text(line).slice(w.from, w.end).replace(/\s/g, '')}`;
      if (c === 'S') s.speed = say;
      else if (c === 'F' && !row.words.some((x) => x.c === 'G' && x.v === 4)) s.feed = say;
      else if (c === 'M') {
        if (v === 3 || v === 4 || v === 5) s.spin = `M${v}`;
        else if (v === 7 || v === 8 || v === 9) s.cool = `M${v}`;
      } else if (c === 'G') {
        if (v <= 3 && Number.isInteger(v)) [s.motion, s.cycle] = [v, 0];
        else if (v >= 17 && v <= 19 && Number.isInteger(v)) s.plane = v - 17;
        else if (v === 90 || v === 91) s.abs = v === 90;
        else if (v === 90.1 || v === 91.1) s.arcAbs = v === 90.1;
        else if (v === 80) s.cycle = 0;
        else if (CYCLES.has(v)) s.cycle = v;
        else if (v >= 40 && v < 43) s.comp = v !== 40;
        else if (v >= 93 && v <= 95) s.per = say;
        else if (v === 98 || v === 99) s.ret = say;
        else if (v === 43 || v === 44 || v === 49 || v === 43.1 || v === 43.4) s.long = v !== 49;
        else if (v === 52) s.frame = s.frame.replace(' G52', '') + (row.words.some((x) => 'XYZ'.includes(x.c) && x.v !== 0) ? ' G52' : '');
        else if (FRAME_ON.has(v)) s.frame = s.frame.replace(` ${say}`, '') + ` ${say}`;
        else if (FRAME_OFF.has(v)) s.frame = s.frame.replace(OFFS[v]!, '');
        else if (isWcs(v)) {
          const p = row.words.find((x) => x.c === 'P');
          s.wcs = v === 54.1 || v === 154 || (v === 59 && p) ? `${say} P${p?.v ?? ''}` : say;
          this.wcs.add(s.wcs);
        }
      }
    }
  }
}

// ───────────────────────── 고쳐 적기 ─────────────────────────

interface Edit {
  at: number;
  end: number;
  text: string;
}
type Put = (w: Word, c: string, v: number, was: number, like?: Word) => void;
export const SPACED = /[\d.]\s+[A-Za-z]/;
/** 한 변환으로 줄들을 고친다. 줄마다 고친 글 하나 */
export class Writer {
  readonly made = new Map<number, string>();
  /** 지금 고치는 줄 */
  private at = -1;
  /** 고친 자리에 소수점 없는 수가 있었다 */
  dotless = false;
  helix = -1;
  tap = -1;
  constructor(
    private readonly w: Walker,
    private readonly digits: number,
    private readonly bare: boolean,
    /** 소수점 없는 수를 최소 입력 단위로 읽었다 */
    private readonly small: boolean,
    /** 낱말 사이를 띄어 쓰는 프로그램 */
    private readonly spaced: boolean,
  ) {}

  private value(line: number, w: Word, mark = true): number {
    const t = this.w.text(line).slice(w.from, w.end);
    if (mark && !t.includes('.') && w.v) this.dotless = true;
    return this.small && !t.includes('.') ? w.v! / (this.w.d.units === 'inch' ? 10000 : 1000) : w.v!;
  }

  put(line: number, text: string): void {
    const had = this.made.get(line);
    if (had !== undefined && had !== text) stop(SHARED, line);
    this.made.set(line, text);
  }

  /** 줄 하나를 t로 고치고 자리를 s에 이어 적는다 */
  line(row: Row, line: number, was: At, s: At, t: Turned): void {
    const src = this.w.text(line);
    this.at = line;
    if (row.set || !row.words.length) return this.put(line, src);
    const shape = shapeOf(t);
    const edits: Edit[] = [];
    const by = new Map<string, Word>();
    const gs: Word[] = [];
    for (const w of row.words) {
      if (w.c === 'G') gs.push(w);
      else if (w.c === 'M' || w.c === 'N') continue;
      else if (w.comma) {
        if (w.c !== 'R' && w.c !== 'C') stop(UNREAD(`,${w.c}`), line);
      } else {
        if (by.has(w.c) && !still(t)) stop(TWICE, line);
        by.set(w.c, w);
      }
    }
    const g = new Set<number>();
    for (const w of gs) {
      if (w.v === null && !still(t)) stop(VAR, line);
      g.add(w.v ?? NaN);
    }
    let mode: 'move' | 'none' | 'machine' | 'home' | 'shift' = 'move';
    for (const v of g) {
      if (v === 4) mode = 'none';
      else if (v === 53) mode = 'machine';
      else if (v === 28 || v === 30) mode = 'home';
      else if (v === 52) mode = 'shift';
      else if (v === 10) {
        const l = by.get('L')?.v;
        const own = this.w.d.dialect === 'linuxcnc' || this.w.d.dialect === 'grbl' || this.w.d.dialect === 'mach3';
        if ((l === undefined || l === null || (l === 20 && own)) && !still(t)) stop(CODE(l ? `G10 L${l}` : 'G10'), line);
        mode = 'none';
        // 켜 둔 좌표계의 원점일 수 있다
        s.x = s.y = null;
      } else if (v === 50.1 || v === 100) mode = 'none';
      else if ((v === 20 || v === 21) && (v === 20) !== (this.w.d.units === 'inch')) stop(MIXED, line);
      else if (FRAME_ON.has(v)) {
        if (!still(t)) stop(FRAMED(gText(v)), line);
      } else if ((v === 5 && !by.has('P')) || (v === 5.1 && (by.has('X') || by.has('Y') || by.has('I')))) stop(CODE(gText(v)), line);
      else if (!(v <= 3 && Number.isInteger(v)) && !(v >= 17 && v <= 19) && v !== 40 && v !== 41 && v !== 42 && v !== 80 && v !== 90 && v !== 91 && v !== 90.1 && v !== 91.1 && !CYCLES.has(v) && !isWcs(v) && !PASS.has(v) && !FRAME_OFF.has(v) && !still(t)) {
        // 가운데에서 들어가는 쪽이 정해진 원형 포켓은 옮기기만 할 수 있다
        if (!((v === 12 || v === 13) && plain(t))) stop(CODE(gText(v)), line);
      }
    }
    if (g.has(5.1) || (g.has(5) && by.has('P'))) mode = 'none';
    const [X, Y, Z, I, J, K, R] = ['X', 'Y', 'Z', 'I', 'J', 'K', 'R'].map((c) => by.get(c)) as (Word | undefined)[];
    if (mode !== 'none' && !still(t)) for (const c of ['A', 'B', 'C', 'U', 'V', 'W']) if (by.has(c)) stop('ABC'.includes(c) ? ROTARY : UNREAD(c), line);
    const modal = [...g].some((v) => v === 90 || v === 91 || (v >= 17 && v <= 19) || isWcs(v) || CYCLES.has(v) || v === 52);
    if (row.skip && !still(t) && (modal || (shape === 'skew' && (X || Y)))) stop(SKIP, line);

    const lower = (w: Word): boolean => src[w.at]! >= 'a';
    const letter = (c: string, w: Word): string => (lower(w) ? c.toLowerCase() : c);
    const text = (v: number, w: Word): string => writeNum(v, src.slice(w.from, w.end), this.digits, this.bare);
    /** 낱말 w를 글자 c와 값 v로(수의 꼴은 like의 것). 같은 값이면 글을 그대로 둔다 */
    const set: Put = (w, c, v, was, like = w) => {
      if (c === w.c && Math.abs(v - was) < 1e-9) return;
      edits.push({ at: w.at, end: w.end, text: letter(c, w) + src.slice(w.at + 1, w.from) + text(v, like) });
    };
    const gap = this.spaced || SPACED.test(src) ? ' ' : '';
    const need = (w: Word | undefined): number => (w ? (w.v === null ? stop(VAR, line) : this.value(line, w)) : 0);

    // ── G 코드 ──
    const digit = (w: Word, v: string): void => void edits.push({ at: w.end - v.length, end: w.end, text: v });
    const [plane, flip] = shape === 'skew' && s.plane ? [s.plane, false] : planeOf(t, s.plane);
    for (const w of gs) {
      const v = w.v!;
      if ((v === 2 || v === 3) && flip) digit(w, v === 2 ? '3' : '2');
      else if ((v === 41 || v === 42) && det(t) < 0) digit(w, v === 41 ? '42' : '41');
      else if ((v === 41.1 || v === 42.1) && det(t) < 0) digit(w, v === 41.1 ? '42.1' : '41.1');
      else if ((v === 18 || v === 19) && plane !== s.plane) digit(w, v === 18 ? '19' : '18');
    }

    // ── 높이 ──
    const arc = !s.cycle && (s.motion === 2 || s.motion === 3) && mode === 'move';
    const high = t.k ?? 1;
    if (arc && (Number.isNaN(t.s ?? 1) || (s.plane && t.s !== undefined))) stop(UNEVEN, line);
    if ((s.cycle === 73 || s.cycle === 83) && high !== 1 && mode === 'move') stop(PECK_SCALED, line);
    if ((t.oz || high !== 1) && s.abs && (mode === 'move' || mode === 'home')) {
      if (Z) set(Z, 'Z', need(Z) * high + t.oz, need(Z));
      if (R && s.cycle && mode === 'move') set(R, 'R', need(R) * high + t.oz, need(R));
      if (K && arc && s.arcAbs && s.plane) set(K, 'K', need(K) + t.oz, need(K));
    } else if (high !== 1 && !s.abs && (mode === 'move' || mode === 'home')) {
      if (s.cycle) {
        if (Z) set(Z, 'Z', need(Z) * high, need(Z));
        if (R) set(R, 'R', need(R) * high, need(R));
      } else if (Z) {
        // 지나온 반올림을 다음 이동에서 갚는다(X와 Y처럼)
        const v = roundTo((s.ez + need(Z)) * high - s.mz, this.digits);
        set(Z, 'Z', v, need(Z));
        [s.ez, s.mz] = [s.ez + need(Z), s.mz + v];
      }
    }
    if (high !== 1 && s.abs && Z) [s.ez, s.mz] = [0, roundTo(need(Z) * high + t.oz, this.digits) - (need(Z) * high + t.oz)];
    if (s.cycle && !plain(t) && (X || Y || [...g].some((v) => CYCLES.has(v)))) {
      if (s.plane) stop(SIDE_CYCLE, line);
      if ((s.cycle === 76 || s.cycle === 87) && (I || J)) stop(SHIFTED, line);
    }
    if (mode === 'move' && !s.cycle && !arc && (I || J || K) && !still(t) && !plain(t)) stop(UNREAD((I ?? J ?? K)!.c), line);

    // ── 가는 자리 ──
    if (mode === 'machine') {
      if (X || Y) s.x = s.y = null;
    } else if (mode === 'shift') {
      if ((X || Y) && !plain(t)) {
        if (shape !== 'axis' && (!X || !Y)) stop(PART_G52, line);
        this.vector(t, X, Y, need, set);
      }
      s.x = s.y = null;
    } else if (mode === 'home') {
      if (X || Y) {
        if (shape !== 'axis' && (!X || !Y)) stop(HOME, line);
        if (!s.abs) this.vector(t, X, Y, need, set);
        else if (shape === 'axis') {
          if (X) set(X, 'X', t.a * need(X) + t.ox, need(X));
          if (Y) set(Y, 'Y', t.d * need(Y) + t.oy, need(Y));
        } else {
          set(X!, 'X', px(t, need(X), need(Y)), need(X));
          set(Y!, 'Y', py(t, need(X), need(Y)), need(Y));
        }
      }
      if (X || Y || !Z) s.x = s.y = null;
    } else if (mode === 'move') this.move({ row, line, was, s, t, shape, arc, X, Y, I, J, R, edits, set, text, letter, gap, need });
    if ([...g].some(isWcs)) {
      // 좌표계를 바꾸면 적지 않은 축의 자리는 새 좌표계에서 모른다
      if (!X) s.x = null;
      if (!Y) s.y = null;
    }
    if (g.has(50) || g.has(69) || g.has(15)) if (mode === 'move' && !X && !Y) s.x = s.y = null;
    if (arc && Z && !plain(t) && (I || J || R) && this.helix < 0) this.helix = line;
    if ((s.cycle === 84 || s.cycle === 74) && this.tap < 0) this.tap = line;

    let out = src;
    for (const e of edits.sort((p, q) => q.at - p.at || q.end - p.end)) out = out.slice(0, e.at) + e.text + out.slice(e.end);
    this.put(line, out);
  }

  /** 거리(G52 · G91의 중간점): 돌리고 뒤집되 더하지 않는다 */
  private vector(t: Turned, X: Word | undefined, Y: Word | undefined, need: (w: Word | undefined) => number, set: Put): void {
    const [x, y] = [need(X), need(Y)];
    if (X) set(X, 'X', t.a * x + t.b * y, x);
    if (Y) set(Y, 'Y', t.c * x + t.d * y, y);
  }

  private move(o: {
    row: Row; line: number; was: At; s: At; t: Turned; shape: Shape; arc: boolean;
    X?: Word; Y?: Word; I?: Word; J?: Word; R?: Word; edits: Edit[];
    set: Put;
    text: (v: number, w: Word) => string;
    letter: (c: string, w: Word) => string;
    gap: string;
    need: (w: Word | undefined) => number;
  }): void {
    const { row, line, s, t, shape, arc, X, Y, I, J, R, edits, set, text, letter, gap, need } = o;
    const { digits } = this;
    const from = { x: s.x, y: s.y, nx: s.nx, ny: s.ny, ex: s.ex, ey: s.ey, mx: s.mx, my: s.my };
    /** 글을 고치지 않아도 되는 축의 변수는 그대로 지난다 */
    const free = (w: Word | undefined): number | null => (w ? (w.v === null ? null : this.value(line, w, false)) : null);
    if (shape !== 'skew') {
      // 축마다 따로 고친다. 두 축이 바뀌면 글자를 바꿔 적는다
      const swap = shape === 'swap';
      const point = (w: Word, axis: 0 | 1): void => {
        const k = axis ? (swap ? t.b : t.d) : swap ? t.c : t.a;
        const add = s.abs ? ((axis === 0) !== swap ? t.ox : t.oy) : 0;
        if (k === 1 && !add && !swap) return;
        const v = need(w);
        w2.push([w, (axis === 0) !== swap ? 'X' : 'Y', k * v + add, v]);
      };
      const w2: [Word, string, number, number][] = [];
      if (X) point(X, 0);
      if (Y) point(Y, 1);
      this.slots(w2, set);
      const c2: [Word, string, number, number][] = [];
      if (arc) {
        for (const [w, axis] of [[I, 0], [J, 1]] as const) {
          if (!w) continue;
          const k = axis ? (swap ? t.b : t.d) : swap ? t.c : t.a;
          const add = s.arcAbs ? ((axis === 0) !== swap ? t.ox : t.oy) : 0;
          if (k === 1 && !add && !swap) continue;
          const v = need(w);
          c2.push([w, (axis === 0) !== swap ? 'I' : 'J', k * v + add, v]);
        }
        this.slots(c2, set);
      }
      if (X || Y) this.track(s, free(X), free(Y), !!X, !!Y, this.times(row, s));
      return;
    }
    if (!X && !Y && !(arc && (I || J))) return;
    if (arc && s.plane) stop(SIDE, line);
    // 비스듬함: 두 축을 함께 적는다
    const [x, y] = [need(X), need(Y)];
    let [n1, e1]: [readonly [number, number], readonly [number, number]] = [[0, 0], [0, 0]];
    /** 셈하는 틀: 절대면 좌표, 증분이면 이은 자리 */
    const f = s.abs ? { e0: [from.x, from.y], n0: [from.nx, from.ny], ox: t.ox, oy: t.oy } : { e0: [from.ex, from.ey], n0: [from.mx, from.my], ox: 0, oy: 0 };
    const known = f.e0[0] !== null && f.e0[1] !== null;
    const map = (u: number, v: number): [number, number] => [t.a * u + t.b * v + f.ox, t.c * u + t.d * v + f.oy];
    const round = (v: number): number => roundTo(v, digits);
    if (X || Y) {
      if (s.abs) {
        if ((!X && from.x === null) || (!Y && from.y === null)) stop(LOST_XY, line);
        e1 = [X ? x : from.x!, Y ? y : from.y!];
        const [u, v] = map(e1[0], e1[1]);
        n1 = [round(u), round(v)];
      } else {
        e1 = [from.ex + x, from.ey + y];
        const [u, v] = map(e1[0], e1[1]);
        n1 = [round(from.mx + round(u - from.mx)), round(from.my + round(v - from.my))];
      }
      const say = s.abs ? n1 : [round(n1[0] - from.mx), round(n1[1] - from.my)];
      this.pair(X, Y, 'X', 'Y', say[0]!, say[1]!, edits, text, letter, gap);
      const times = this.times(row, s);
      if (s.abs) this.fix(s, e1, n1, t);
      else {
        const [dx, dy] = [say[0]! * times, say[1]! * times];
        Object.assign(s, { ex: from.ex + x * times, ey: from.ey + y * times, mx: from.mx + dx, my: from.my + dy });
        if (s.x !== null && s.y !== null) Object.assign(s, { x: s.x + x * times, y: s.y + y * times, nx: s.nx + dx, ny: s.ny + dy });
      }
    } else if (known) [e1, n1] = [f.e0 as [number, number], f.n0 as [number, number]];
    if (!arc) return;
    if (!known) {
      // 한 바퀴를 도는 원호는 어디에 있든 같다
      if (X || Y || R || s.arcAbs) stop(LOST_XY, line);
      return this.pair(I, J, 'I', 'J', round(t.a * need(I) + t.b * need(J)), round(t.c * need(I) + t.d * need(J)), edits, text, letter, gap);
    }
    const [e0, n0] = [f.e0 as [number, number], f.n0 as [number, number]];
    let c: [number, number];
    if (I || J) c = s.arcAbs ? [I ? need(I) : e0[0], J ? need(J) : e0[1]] : [e0[0] + need(I), e0[1] + need(J)];
    else if (R) {
      const r = need(R);
      const [dx, dy] = [e1[0] - e0[0], e1[1] - e0[1]];
      const long = Math.hypot(dx, dy);
      const h = Math.sqrt(Math.max(0, r * r - (long * long) / 4));
      // 90도 안쪽이면 반올림이 가운데를 거의 옮기지 않는다
      if (r > 0 && long / 2 <= h * (1 + 1e-9)) return void set(R, 'R', r * (t.s ?? 1), r);
      if (!(long > 0)) stop(LOST_XY, line);
      const side = (s.motion === 3) === r > 0 ? 1 : -1;
      c = [(e0[0] + e1[0]) / 2 - (dy / long) * h * side, (e0[1] + e1[1]) / 2 + (dx / long) * h * side];
    } else return;
    const [cx, cy] = map(c[0], c[1]);
    const off = Math.hypot(c[0] - e0[0], c[1] - e0[1]) - Math.hypot(c[0] - e1[0], c[1] - e1[1]);
    const one = 10 ** -digits;
    let best: [number, number] = [0, 0];
    let least = Infinity;
    for (let p = -1; p <= 1; p++)
      for (let q = -1; q <= 1; q++) {
        const [i, j] = [round(round(cx - n0[0]) + p * one), round(round(cy - n0[1]) + q * one)];
        const [ux, uy] = [n0[0] + i, n0[1] + j];
        const away = Math.hypot(ux - cx, uy - cy);
        // 가장 가까운 것. 두 반지름이 처음보다 한 칸 반 넘게 어긋나면(원호 알람) 옆 칸을 본다
        const cost = Math.max(0, Math.abs(Math.hypot(i, j) - Math.hypot(ux - n1[0], uy - n1[1]) - off) - one * 1.5) * 10 + away;
        if (cost < least - 1e-12) [least, best] = [cost, [i, j]];
      }
    const [i, j] = s.arcAbs ? [round(n0[0] + best[0]), round(n0[1] + best[1])] : best;
    if (R && !I && !J) edits.push({ at: R.at, end: R.end, text: `${letter('I', R)}${text(i, R)}${gap}${letter('J', R)}${text(j, R)}` });
    else this.pair(I, J, 'I', 'J', i, j, edits, text, letter, gap);
  }

  /** 되풀이해 뚫는 사이클의 수(증분이면 그만큼 간다) */
  private times(row: Row, s: At): number {
    if (!s.cycle || s.abs) return 1;
    const l = row.words.find((w) => w.c === 'L' || (w.c === 'K' && (this.w.d.dialect === 'fanuc' || this.w.d.dialect === 'iso' || this.w.d.dialect === 'mach3')))?.v;
    return l && l > 0 ? Math.round(l) : 1;
  }

  /** 두 낱말을 바꿔 적을 때 X가 앞에 오게 자리를 맞춘다 */
  private slots(list: [Word, string, number, number][], set: Put): void {
    if (list.length === 2 && list[0]![1] > list[1]![1]) {
      const [p, q] = list as [[Word, string, number, number], [Word, string, number, number]];
      set(p[0], q[1], q[2], p[0].c === q[1] ? p[3] : NaN, q[0]);
      set(q[0], p[1], p[2], q[0].c === p[1] ? q[3] : NaN, p[0]);
    } else for (const [w, c, v, was] of list) set(w, c, v, was);
  }

  /** 두 값을 함께 적는다. 하나만 있던 줄에는 옆에 더한다 */
  private pair(p: Word | undefined, q: Word | undefined, cp: string, cq: string, vp: number, vq: number, edits: Edit[], text: (v: number, w: Word) => string, letter: (c: string, w: Word) => string, gap: string): void {
    /** 같은 낱말의 같은 값이면 처음 글 그대로 */
    const one = (w: Word, c: string, v: number): string => (w.c === c && w.v !== null && Math.abs(this.value(this.at, w, false) - v) < 1e-9 ? this.w.text(this.at).slice(w.at, w.end) : letter(c, w) + text(v, w));
    if (p && q) edits.push({ at: p.at, end: p.end, text: one(p, cp, vp) }, { at: q.at, end: q.end, text: one(q, cq, vq) });
    else {
      const w = (p ?? q)!;
      edits.push({ at: w.at, end: w.end, text: `${one(w, cp, vp)}${gap}${one(w, cq, vq)}` });
    }
  }

  /** 절대로 적은 자리: 증분을 잇는 틀은 여기서 새로 시작한다(남은 반올림까지) */
  private fix(s: At, e: readonly [number, number], n: readonly [number, number], t: Turned): void {
    s.pins++;
    Object.assign(s, { x: e[0], y: e[1], nx: n[0], ny: n[1], ex: 0, ey: 0, mx: n[0] - px(t, e[0], e[1]), my: n[1] - py(t, e[0], e[1]) });
  }

  /** 축마다 고치는 꼴에서 자리만 이어 적는다(뒤에 비스듬히 돌리는 공구가 있을 수 있다) */
  private track(s: At, x: number | null, y: number | null, hasX: boolean, hasY: boolean, times: number): void {
    if (s.abs) {
      if (hasX) s.x = x;
      if (hasY) s.y = y;
      s.pins++;
    } else {
      if (hasX) s.x = x === null || s.x === null ? null : s.x + x * times;
      if (hasY) s.y = y === null || s.y === null ? null : s.y + y * times;
    }
    [s.nx, s.ny] = [s.x ?? 0, s.y ?? 0];
  }
}

/** 프로그램이 좌표에 쓰는 자릿수(적어도 mm 셋째 · inch 넷째, 많아야 여섯째) */
export function* digitsOf(w: Walker, d: PlaceDoc): Generator<void, number> {
  let most = d.units === 'inch' ? 4 : 3;
  for (let i = 0; i < d.source.lineCount; i++) {
    if (i % STEP === STEP - 1) yield;
    for (const x of w.row(i).words) if (x.v !== null && 'XYZIJKR'.includes(x.c)) most = Math.max(most, places(w.text(i).slice(x.from, x.end)));
  }
  return Math.min(most, 6);
}

/** 다음 공구를 부르기 앞의 말과 준비(주석 · 빈 줄 · T만 · M1): 벌마다 되풀이하지 않는다 */
export const prelude = (r: Row): boolean => !r.flow && !r.set && r.odd === null && r.words.every((w) => w.c === 'N' || w.c === 'T' || (w.c === 'M' && (w.v === 0 || w.v === 1)));

/** 줄 [from, to)의 첫 깎기가 F를 적지 않고 앞의 것을 물려받는가 */
export function borrowsFeed(w: Walker, from: number, to: number): boolean {
  for (let i = from; i < to; i++) {
    const { words } = w.row(i);
    if (words.some((x) => x.c === 'F')) return false;
    if (words.some((x) => x.c === 'M' && x.v === 98) || words.some((x) => x.c === 'G' && x.v !== null && ((x.v >= 1 && x.v <= 3) || CYCLES.has(x.v)))) return true;
  }
  return false;
}
/** 벌 하나를 되풀이할 때 앞에 넣는 줄: 앞 벌이 끝나며 달라진 상태(now)를 처음 시작한 때(was)로 */
function restore(w: Walker, { from, to, was, now }: Body, abs = now.abs): string[] {
  const g: string[] = [];
  if (was.abs !== abs) g.push(was.abs ? 'G90' : 'G91');
  if (was.plane !== now.plane) g.push(`G${17 + was.plane}`);
  if (was.per && was.per !== now.per) g.push(was.per);
  if (was.wcs && was.wcs !== now.wcs) g.push(was.wcs);
  if (now.cycle) g.push('G80');
  if (was.feed && was.feed !== now.feed && borrowsFeed(w, from, to)) g.push(was.feed);
  const out = g.length ? [g.join(' ')] : [];
  if ((was.spin === 'M3' || was.spin === 'M4') && (was.spin !== now.spin || was.speed !== now.speed)) out.push(`${was.speed} ${was.spin}`.trim());
  if ((was.cool === 'M7' || was.cool === 'M8') && was.cool !== now.cool) out.push(was.cool);
  else if (now.cool && now.cool !== 'M9' && (!was.cool || was.cool === 'M9')) out.push('M9');
  return out;
}

// ───────────────────────── 기능 넣기 ─────────────────────────

/** 컨트롤러마다의 코드(근거는 옮기기 전 점검의 표 — port.ts). 없으면 그 컨트롤러로는 하지 않는다 */
interface Codes {
  shift?: true;
  turn?: (deg: string) => [on: string, off: string];
  flip?: (axis: string) => [on: string, off: string];
}
const CODES: Partial<Record<NcDialect, Codes>> = {
  fanuc: { shift: true, turn: (r) => [`G17 G68 X0. Y0. R${r}`, 'G69'], flip: (a) => [`G51.1 ${a}0.`, `G50.1 ${a}0.`] },
  haas: { shift: true, turn: (r) => [`G17 G68 X0. Y0. R${r}`, 'G69'], flip: (a) => [`G101 ${a}0.`, `G100 ${a}0.`] },
  linuxcnc: { shift: true },
  mach3: { shift: true, turn: (r) => [`G17 G68 A0 B0 R${r}`, 'G69'] },
};
CODES.iso = CODES.fanuc;
/** 이 컨트롤러에 넣을 수 있는 것(화면이 고를 것을 정한다) */
export const codesOf = (d: NcDialect): { shift: boolean; turn: boolean; flip: boolean } => (d === 'siemens' ? { shift: true, turn: true, flip: true } : { shift: !!CODES[d]?.shift, turn: !!CODES[d]?.turn, flip: !!CODES[d]?.flip });
/** 돌리거나 뒤집는 부분을 「뒤집은 축 → 도는 각」으로. 옮기는 양은 t의 것 그대로다: x' = 돌리기(뒤집기(x)) + 옮기기 */
const partsOf = (ask: PlaceAsk): { deg: number; axis: 'X' | 'Y' | null } => ({ deg: ((ask.turn % 360) + 360) % 360, axis: ask.mirror });
const dotted = (v: number, digits: number): string => writeNum(v, '0.', digits, false);

/** 좌표 회전 · 거울을 켠 채로는 쓸 수 없는 줄 */
const barred = (r: Row): number | null => {
  for (const w of r.words) if (w.v !== null && ((w.c === 'G' && ((w.v >= 27 && w.v <= 30) || w.v === 53 || w.v === 52 || w.v === 92 || w.v === 10 || isWcs(w.v))) || (w.c === 'M' && w.v === 6))) return w.v;
  return null;
};
export const gsOf = (r: Row): number[] => r.words.flatMap((w) => (w.c === 'G' && w.v !== null ? [w.v] : []));
export const has = (r: Row, c: string): boolean => r.words.some((w) => w.c === c && !w.comma);
/** 작업 좌표로 움직이는 줄인가: 0 아님, 1 Z만, 2 X나 Y */
export const moving = (r: Row): number => (r.set || gsOf(r).some((g) => g === 4 || g === 10 || g === 28 || g === 30 || g === 53 || g === 52 || g === 50.1 || g === 65) ? 0 : has(r, 'X') || has(r, 'Y') || ((has(r, 'I') || has(r, 'J')) && gsOf(r).some((g) => g === 2 || g === 3)) ? 2 : has(r, 'Z') ? 1 : 0);

interface Build {
  /** 새 줄의 차례: 처음 줄 그대로(from, text 없음), 고친 줄, 더한 줄(from -1) */
  list: { from: number; text: string | null; copy: number }[];
  chunks: Chunk[];
  notes: Why[];
  codes: string[];
}

const SIE_FRAME = /(?:^|[^A-Z_])(A?(?:TRANS|ROT|ROTS|SCALE|MIRROR)|CYCLE800|TRAORI|TRANSMIT|TRACYL|G58|G59)(?![A-Z_\d])/;
/** 자리를 움직이지 않는 준비. 이것 말고 이름으로 시작하는 줄은 안에서 움직일 수 있다(사이클 · 부프로그램 · 되풀이) */
const SIE_SETUP = /^(?:MSG|WORKPIECE|DEF|STOPRE|CYCLE832|FFW|SOFT|BRISK|DRIVE|COMP|DYN|SUPA|DIAM|PROC|EXTERN|CUT2D|CFC|CFTCP|CFIN|CDO|GROUP|SETMS|LIMS)/;
const SIE_MOVE = /(?:^|[^A-Z_$])[XYZ]\s*(?:=|[-+.\d])/;
/** Sinumerik: 프레임을 첫 이동 앞에 켜고 끝에서 끈다. 원점(G54)이나 기계 좌표(SUPA)로 가는 줄은 프레임과 따로다 */
function siemens(d: PlaceDoc, ask: PlaceAsk, t: Turned, digits: number): Build {
  if (ask.only || ask.count[0] * ask.count[1] > 1) stop(SIE_PART, -1);
  let [first, end] = [-1, -1];
  for (let i = 0; i < d.source.lineCount; i++) {
    const s = sourceLine(d.source, i).toUpperCase().replace(/;.*$/, '').replace(/"[^"]*"/g, '""');
    const q = SIE_FRAME.exec(s);
    if (q) stop(FRAMED(q[1]!), i);
    if (/(?:^|[^A-Z_])G1[89](?!\d)/.test(s)) stop(SIDE, i);
    if (end >= 0 || /^\s*%/.test(s)) continue;
    const word = s.replace(/^\s*\/?\s*(?:N\d+\s*)?/, '');
    if (first < 0 && !SIE_SETUP.test(word) && (/^(?:[A-Z_]{2}|L\d)/.test(word) || (SIE_MOVE.test(s) && !/SUPA|G53|G153|G74|G75/.test(s)))) first = i;
    if (/(?:^|[^A-Z])M0*(?:2|30|17)(?!\d)/.test(s)) end = i;
  }
  if (first < 0 || end < 0) stop(NO_END, -1);
  const { deg, axis } = partsOf(ask);
  const on = [`TRANS X${dotted(t.ox, digits)} Y${dotted(t.oy, digits)} Z${dotted(t.oz, digits)}`, ...(deg ? [`AROT RPL=${dotted(deg, 4)}`] : []), ...(axis ? [`AMIRROR ${axis}0`] : [])];
  const list: Build['list'] = [];
  for (let i = 0; i < d.source.lineCount; i++) {
    if (i === first) for (const text of on) list.push({ from: -1, text, copy: 0 });
    if (i === end) list.push({ from: -1, text: 'TRANS', copy: 0 });
    list.push({ from: i, text: null, copy: 0 });
  }
  return { list, chunks: [{ from: 0, to: d.moves.count, t, link: true }], notes: [], codes: [...on, 'TRANS'] };
}

/** 켜고 끄는 코드를 끼운다 */
function* inserted(d: PlaceDoc, ask: PlaceAsk, digits: number): Generator<void, Build> {
  const kit = CODES[d.dialect];
  const t = mapOf(ask);
  const { deg, axis } = partsOf(ask);
  const copies = ask.count[0] * ask.count[1];
  const shift = !!(t.ox || t.oy || t.oz);
  if (!kit || (shift && !kit.shift) || (deg && !kit.turn) || (axis && !kit.flip)) stop(NO_CODE, -1);
  // Haas의 거울은 작업 원점에서만 뒤집는다: 옮기거나 돌리는 것과 겹치면 어디서 뒤집는지 확인하지 못했다
  if (d.dialect === 'haas' && axis && (shift || deg)) stop(NO_CODE, -1);
  if (deg && axis) stop(FLIP_TURN, -1);
  if (ask.only) stop(ONLY_CODE, -1);
  if (copies > 1 && (deg || axis)) stop(COPY_CODE, -1);
  const walker = yield* new Walker(d, false).scan();
  const before = new Map<number, string[]>();
  const add = (line: number, ...l: string[]): void => void before.set(line, [...(before.get(line) ?? []), ...l]);
  const swap = new Map<number, string>();
  const codes: string[] = [];
  const notes: Why[] = [];
  const turns = !!(deg || axis);
  const flip = axis ? kit!.flip!(axis) : null;
  const turn = deg ? kit!.turn!(dotted(deg, 4)) : null;
  const on = [...(flip ? [flip[0]] : []), ...(turn ? [turn[0]] : [])];
  const off = [...(turn ? [turn[1]] : []), ...(flip ? [flip[1]] : [])];
  const g52 = (x: number, y: number, z: number): string => `G52 X${dotted(x, digits)} Y${dotted(y, digits)} Z${dotted(z, digits)}`;
  let live = false;
  let first = -1;
  let homed = -1;
  const points: number[] = [];
  yield* walker.run((row, line, was, main, depth, s) => {
    const gs = gsOf(row);
    const clash = gs.find((g) => FRAME_ON.has(g) || g === 92 || (g === 52 && row.words.some((w) => 'XYZ'.includes(w.c) && w.v !== 0)));
    if (clash !== undefined) stop(FRAMED(gText(clash)), line);
    // 켠 뒤에 끄는 코드가 있으면 우리 것도 꺼진다
    if (first >= 0 && (shift || copies > 1) && gs.includes(52)) stop(FRAMED('G52'), line);
    if (row.odd !== null && moving(row)) stop(UNREAD(row.odd), line);
    if (row.words.some((w) => 'ABCUVW'.includes(w.c) && !w.comma) && !gs.some((g) => g === 65 || g === 66 || g === 10)) stop(ROTARY, line);
    const kind = moving(row);
    if (kind && first < 0) first = main;
    if (!turns) return;
    if (live && gs.some((g) => FRAME_OFF.has(g))) stop(FRAMED(gText(gs.find((g) => FRAME_OFF.has(g))!)), line);
    if (s.plane && kind === 2) stop(SIDE, line);
    const bar = barred(row);
    const ends = row.words.some((w) => w.c === 'M' && (w.v === 30 || w.v === 2 || (w.v === 99 && !depth)));
    if (live && (bar !== null || ends)) {
      if (depth) stop(IN_SUB, line);
      if (was.comp) stop(AT_COMP, line);
      add(line, ...(was.cycle ? ['G80'] : []), ...off);
      points.push(line);
      live = false;
    }
    if (!live && homed < 0 && !s.abs && gs.some((g) => g === 28 || g === 30) && (has(row, 'X') || has(row, 'Y')) && points.length) homed = line;
    // 매크로가 어디로 가는지는 이 줄만으로 모른다: 켜기 앞이면 돌지 않은 자리로 간다
    if (!live && gs.some((g) => g === 65 || g === 66 || g === 66.1)) stop(FIRST, line);
    if (kind !== 2 || live) return;
    if (was.comp || s.comp) stop(AT_COMP, line);
    if (was.cycle && !gs.some((g) => g === 80 || CYCLES.has(g))) stop(AT_CYCLE, line);
    if (!s.abs || !has(row, 'X') || !has(row, 'Y') || s.motion > 1) stop(FIRST, line);
    // 같은 줄에서 좌표계를 고르면 먼저 고르고 켠다
    const wcs = row.words.filter((w) => w.c === 'G' && w.v !== null && isWcs(w.v));
    if (bar !== null && !wcs.length) stop(FIRST, line);
    if (wcs.length) {
      if (depth) stop(IN_SUB, line);
      const src = walker.text(line);
      const p = row.words.find((w) => w.c === 'P');
      const cut = [...wcs, ...(p && wcs.some((w) => w.v === 54.1 || w.v === 154 || w.v === 59) ? [p] : [])].sort((a, b) => b.at - a.at);
      let out = src;
      for (const w of cut) out = out.slice(0, w.at) + out.slice(w.end).replace(/^[ \t]/, '');
      swap.set(line, out);
      add(line, s.wcs);
    }
    // 증분을 켠 채면 가운데와 각을 증분으로 읽는 기계가 있다. 이 줄은 G90으로 움직인다
    add(main, ...(was.abs ? [] : ['G90']), ...on);
    points.push(main);
    live = true;
  });
  if (walker.end < 0) stop(NO_END, -1);
  const { flows, end } = walker;
  if (points.length && flows.length && points.some((p) => p >= flows[0]! && p <= flows[flows.length - 1]!)) stop(IN_FLOW, flows[0]!);
  if (homed >= 0) notes.push({ text: N_HOME, line: homed });
  if (d.dialect === 'haas' && (shift || copies > 1)) notes.push({ text: N_33, line: -1 });
  if (turns && walker.wcs.size > 1) notes.push({ text: N_WCS, line: -1 });
  const list: Build['list'] = [];
  const plus = (l: readonly string[], copy = 0): void => {
    for (const text of l) list.push({ from: -1, text, copy });
  };
  const keep = (from: number, to: number, copy = 0): void => {
    for (let i = from; i < to; i++) {
      plus(before.get(i) ?? [], copy);
      list.push({ from: i, text: swap.get(i) ?? null, copy });
    }
  };
  const count = d.source.lineCount;
  if (copies < 2) {
    if (shift && first >= 0) {
      // 처음에 한 번 옮기고 끝에서 되돌린다. 좌표 회전보다 먼저다(켠 채로는 G52를 쓸 수 없다)
      before.set(first, [g52(t.ox, t.oy, t.oz), ...(before.get(first) ?? [])]);
      add(end, `G90 ${g52(0, 0, 0)}`);
      codes.push(g52(t.ox, t.oy, t.oz));
    }
    for (const c of [...on, ...off]) codes.push(c);
    keep(0, count);
    return { list, chunks: [{ from: 0, to: d.moves.count, t, link: true }], notes, codes };
  }
  // ── 여러 벌: 깎는 줄을 부프로그램으로 옮기고, 벌마다 G52로 옮겨 부른다 ──
  const parts = yield* bodies(walker, ask);
  const used = new Set<number>();
  for (let i = 0; i < count; i++) for (const w of walker.row(i).words) if ((w.c === 'O' || w.c === 'P' || w.c === 'N') && w.v !== null) used.add(w.v % 10000).add(w.v);
  let number = 1000;
  const fresh = (): number => {
    while (used.has(++number));
    return number;
  };
  const subs: { n: number; part: Body }[] = [];
  const chunks: Chunk[] = [{ from: 0, to: parts[0]!.move, t: SAME, link: true }];
  let line = 0;
  for (const part of parts) {
    keep(line, part.from);
    const n = fresh();
    subs.push({ n, part });
    for (let k = 0; k < copies; k++) {
      const u = mapOf(ask, k % ask.count[0], Math.floor(k / ask.count[0]));
      plus([`${k || !part.was.abs ? 'G90 ' : ''}${g52(u.ox, u.oy, u.oz)}`, `M98 P${n}`], k);
      chunks.push({ from: part.move, to: part.last, t: u, link: true });
    }
    line = part.to;
  }
  plus([`G90 ${g52(0, 0, 0)}`]);
  let tail = count;
  while (tail > end + 1 && /^\s*%?\s*$/.test(walker.text(tail - 1))) tail--;
  keep(line, tail);
  for (const { n, part } of subs) {
    plus([`O${n}`, ...restore(walker, part, true)]);
    keep(part.from, part.to);
    plus(['M99']);
  }
  keep(tail, count);
  codes.push(g52(ask.move[0] + ask.pitch[0], ask.move[1], ask.move[2]), `M98 P${subs[0]!.n}`);
  notes.push({ text: N_SUBS(subs.map((x) => `O${x.n}`).join(', ')), line: -1 });
  return { list, chunks, notes, codes };
}

/** 벌마다 되풀이하는 줄 [from, to)과 그 이동 [move, last), 들어갈 때와 나올 때의 상태 */
interface Body {
  from: number;
  to: number;
  move: number;
  last: number;
  was: At;
  now: At;
}
/** 차례에 따라 온 프로그램을 하나로, 또는 공구마다 나눈다. walker는 한 번 돈 것이다 */
function* bodies(w: Walker, ask: PlaceAsk): Generator<void, Body[]> {
  const { calls, end, d } = w;
  /** 그 줄들에 들어설 때의 상태: 한 번 더 지나며 담는다 */
  const states = function* (...lines: number[]): Generator<void, (line: number) => At> {
    for (const l of lines) w.want.set(l, null);
    yield* w.run(() => {});
    return (l) => w.want.get(l) ?? start();
  };
  if (end < 0) stop(NO_END, -1);
  if (!calls.length) {
    if (w.inner >= 0) stop(TOOL_SUB, w.inner);
    let from = 0;
    while (from < end && !moving(w.row(from)) && !w.row(from).words.some((x) => x.c === 'M' && x.v === 98)) from++;
    const at = yield* states(from, end);
    return [{ from, to: end, move: 0, last: d.moves.count, was: at(from), now: at(end) }];
  }
  if (ask.order === 'part') {
    const { line, move } = calls[0]!;
    // T를 앞줄에 따로 적었으면 거기서부터: M6만 되풀이하면 앞 벌의 마지막 공구를 다시 부른다
    let from = line;
    for (let i = line; i >= 0 && (i === line || prelude(w.row(i))); i--)
      if (has(w.row(i), 'T')) {
        from = i;
        break;
      }
    const at = yield* states(from, end);
    return [{ from, to: end, move, last: d.moves.count, was: at(from), now: at(end) }];
  }
  if (w.inner >= 0) stop(TOOL_SUB, w.inner);
  const ends = calls.map((c, k) => {
    const next = calls[k + 1];
    let to = next?.line ?? end;
    while (next && to > c.line + 1 && prelude(w.row(to - 1))) to--;
    return to;
  });
  const at = yield* states(...ends);
  return calls.map((c, k) => ({ from: c.line + 1, to: ends[k]!, move: c.move, last: calls[k + 1]?.move ?? d.moves.count, was: c.at, now: at(ends[k]!) }));
}

// ───────────────────────── 짓기 ─────────────────────────

/** 좌표를 고쳐 적는다 */
function* written(d: PlaceDoc, ask: PlaceAsk, digits: number, small: boolean, walker: Walker): Generator<void, Build> {
  const [nx, ny] = ask.count;
  const copies = nx * ny;
  const bare = d.dialect === 'linuxcnc' || d.dialect === 'grbl' || d.dialect === 'mach3';
  let words = 0;
  for (let i = 0; i < d.source.lineCount; i++) if (walker.row(i).words.length > 1) words += SPACED.test(walker.text(i)) ? 1 : -1;
  const spaced = words > 0;
  const made: Writer[] = [];
  const maps: Turned[] = [];
  for (let k = 0; k < copies; k++) {
    const t = mapOf(ask, k % nx, Math.floor(k / nx));
    const w = new Writer(walker, digits, bare, small, spaced);
    yield* walker.run((row, line, was, _main, _depth, s) => {
      const on = !ask.only || ask.only.has(walker.calls.length - 1);
      w.line(row, line, was, s, on ? t : SAME);
    });
    made.push(w);
    maps.push(t);
  }
  if (ask.only && walker.inner >= 0) stop(TOOL_SUB, walker.inner);
  const notes: Why[] = [];
  const [t0, w0] = [maps[0]!, made[0]!];
  if (w0.dotless) notes.push({ text: N_DOTLESS, line: -1 });
  if (!plain(t0) && walker.wcs.size > 1) notes.push({ text: N_WCS, line: -1 });
  if (det(t0) < 0 && w0.helix >= 0) notes.push({ text: N_THREAD, line: w0.helix });
  if (shapeOf(t0) === 'skew') notes.push({ text: N_ROUND(digits), line: -1 });
  const count = d.source.lineCount;
  let left = 0;
  let at = -1;
  for (let i = 0; i < count; i++)
    if (!walker.seen[i] && moving(walker.row(i))) {
      left++;
      if (at < 0) at = i;
    }
  if (left) notes.push({ text: N_LEFT(left), line: at });
  const list: Build['list'] = [];
  const keep = (from: number, to: number, k: number): void => {
    for (let i = from; i < to; i++) {
      const text = made[k]!.made.get(i);
      list.push({ from: i, text: text === undefined || text === walker.text(i) ? null : text, copy: k });
    }
  };
  const chunks: Chunk[] = [];
  if (copies < 2) {
    keep(0, count, 0);
    if (!ask.only) chunks.push({ from: 0, to: d.moves.count, t: t0, link: true });
    else {
      const cuts = [0, ...walker.calls.map((c) => c.move), d.moves.count];
      for (let k = 0; k + 1 < cuts.length; k++) chunks.push({ from: cuts[k]!, to: cuts[k + 1]!, t: ask.only.has(k - 1) ? t0 : SAME, link: true });
    }
    return { list, chunks, notes, codes: [] };
  }
  if (ask.only && ask.order === 'part') stop(PART_ONLY, -1);
  // 부프로그램의 줄은 파일에 한 번만 있다
  const parts = yield* bodies(walker, ask);
  const inside = new Uint8Array(count);
  for (const p of parts) inside.fill(1, p.from, p.to);
  for (const w of made) for (const [i, text] of w.made) if (!inside[i] && i > walker.end && text !== made[0]!.made.get(i)) stop(COPIED, i);
  chunks.push({ from: 0, to: parts[0]!.move, t: ask.only ? SAME : t0, link: true });
  let line = 0;
  parts.forEach((p, seg) => {
    keep(line, p.from, 0);
    const n = ask.only && !ask.only.has(seg) ? 1 : copies;
    for (let k = 0; k < n; k++) {
      if (k) for (const text of restore(walker, p)) list.push({ from: -1, text, copy: k });
      keep(p.from, p.to, k);
      chunks.push({ from: p.move, to: p.last, t: n > 1 ? maps[k]! : SAME, link: true });
    }
    line = p.to;
  });
  keep(line, count, 0);
  return { list, chunks, notes, codes: [] };
}

/** 새 파일을 짓는다. 다시 읽어 견주기 전의 것이다. small = 소수점 없는 좌표를 최소 입력 단위로 읽었다(해석 설정) */
export function* makePlaced(d: PlaceDoc, bytes: Uint8Array, ask: PlaceAsk, small = false): Generator<void, PlaceResult> {
  try {
    if (d.lathe) stop(LATHE, -1);
    if (d.kind === 'heidenhain') stop(HEIDENHAIN, -1);
    const t = mapOf(ask);
    if (still(t) && ask.count[0] * ask.count[1] < 2) stop(NOTHING, -1);
    if (ask.count.some((n, k) => n > 1 && !ask.pitch[k])) stop(SAME_SPOT, -1);
    const sie = d.dialect === 'siemens';
    if (sie && ask.way === 'write') stop(SIE_WRITE, -1);
    const walker = yield* new Walker(d, true).scan();
    const digits = sie ? (d.units === 'inch' ? 5 : 4) : yield* digitsOf(walker, d);
    const b = sie ? siemens(d, ask, t, digits) : ask.way === 'code' ? yield* inserted(d, ask, digits) : yield* written(d, ask, digits, small, walker);
    const base = editBase(bytes);
    const pieces: Piece[] = [];
    const rows: PlaceRow[] = [];
    const source = new Int32Array(b.list.length);
    for (const [at, x] of b.list.entries()) {
      if (at % STEP === STEP - 1) yield;
      source[at] = x.from;
      const last = pieces[pieces.length - 1];
      if (x.text === null) {
        if (last && 'n' in last && last.at + last.n === x.from) last.n++;
        else pieces.push({ at: x.from, n: 1 });
        continue;
      }
      rows.push({ from: x.from, text: x.text, at, copy: x.copy });
      // 처음 줄의 글자 가운데 바뀌지 않은 것은 처음 바이트 그대로 둔다(주석의 부호화)
      pieces.push({ text: x.text, from: x.from });
    }
    // 부품마다 끝까지 깎는 여러 벌은 공구를 부르는 줄도 벌마다 되풀이한다
    const all = yield* changesOf(d);
    const copies = ask.order === 'part' ? ask.count[0] * ask.count[1] : 1;
    const from = all?.find((x) => x[0] === x[2])?.[0] ?? Infinity;
    const changes = all && [...all.filter((x) => x[2] < from), ...Array.from({ length: copies }, () => all.filter((x) => x[2] >= from)).flat()];
    const { moves: m } = d;
    let climbs = false;
    if (det(t) < 0) for (let i = 0; i < m.count && !climbs; i++) climbs = m.kind[i] !== MOVE_RAPID && Math.hypot(m.points[i * 3 + 3]! - m.points[i * 3]!, m.points[i * 3 + 4]! - m.points[i * 3 + 1]!) > 1e-6;
    if (det(t) < 0) {
      const tap = findTap(d);
      if (tap >= 0) b.notes.push({ text: N_TAP, line: tap });
    }
    return { ok: true, made: { bytes: editedBytes(base, pieces).bytes, rows, source, chunks: b.chunks, notes: b.notes, codes: b.codes, digits, climbs, changes } };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [e.why] };
    throw e;
  }
}
/** 공구를 부르는 자리: 주 프로그램의 줄과 공구 번호. 공구마다 나눌 수 없는 프로그램이면 없다 */
export function* toolCalls(d: PlaceDoc): Generator<void, { line: number; tool: number }[]> {
  if (d.kind !== 'gcode' || d.dialect === 'siemens') return [];
  try {
    const w = yield* new Walker(d, true).scan();
    yield* w.run(() => {});
    return w.inner < 0 ? w.calls.map((c) => ({ line: c.line, tool: d.moves.tool[Math.min(c.move, d.moves.count - 1)] ?? -1 })) : [];
  } catch (e) {
    if (e instanceof Stop) return [];
    throw e;
  }
}
/** 626차: 실제로 도는 공구 교환을 차례대로(부프로그램 안의 것은 부를 때마다). 글을 끝까지 따라갈 수 없으면 null */
export function* changesOf(d: PlaceDoc): Generator<void, Change[] | null> {
  const w = yield* new Walker(d, false).scan();
  const out: Change[] = [];
  let ready = NaN;
  try {
    yield* w.run((row, line, _was, main) => {
      if (gsOf(row).some((g) => g === 65 || g === 66 || g === 66.1)) return;
      const t = row.words.find((x) => x.c === 'T' && !x.comma);
      if (t) ready = t.v ?? NaN;
      if (w.swaps(row)) out.push([line, ready, main]);
    });
  } catch (e) {
    if (e instanceof Stop) return null;
    throw e;
  }
  return out;
}
/** 탭을 내는 첫 이동의 줄(모달의 위 8비트가 사이클의 번호) */
function findTap({ moves: m }: PlaceDoc): number {
  for (let i = 0; i < m.count; i++) if (m.modal[i]! >> 8 === 84 || m.modal[i]! >> 8 === 74) return m.line[i]!;
  return -1;
}
// ───────────────────────── 다시 읽어 견주기 ─────────────────────────

export const EST = FLAG_MACHINE_EST | FLAG_START_EST;
/** 이동의 끝점이 기계 좌표의 자리(어림한 높이)인가 */
export const parks = (f: number): boolean => !!(f & FLAG_MACHINE) || (f & EST) === FLAG_MACHINE_EST;

/** 이동마다 켜진 반경 보정: 0 없음 · 1 왼쪽 · 2 오른쪽(컨트롤러의 거울이 바꾼 것까지)과 반지름 */
export function sidesOf(runs: readonly NcCompRun[] = []): (move: number) => [side: number, radius: number] {
  return (move) => {
    let [lo, hi] = [0, runs.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (runs[mid]!.first <= move) lo = mid + 1;
      else hi = mid;
    }
    const r = runs[lo - 1];
    return r && move < r.end ? [r.mirror ? 3 - r.side : r.side, r.radius] : [0, 0];
  };
}
/** 좌표계의 원점(화면 좌표). 이동의 차례로 묻는다 */
function originsOf(d: PlaceDoc): (move: number) => [number, number] {
  const base = d.breaks?.base ?? [];
  let k = 0;
  return (move) => {
    if (k && base[k - 5]! > move) k = 0;
    while (k < base.length && base[k]! <= move) k += 5;
    return k ? [base[k - 4]!, base[k - 3]!] : [0, 0];
  };
}
/** 원호의 가운데 점 */
export function middle(d: Pick<PlaceDoc, 'moves' | 'arcs'>, i: number): [number, number, number] {
  const p = d.moves.points;
  const g = d.moves.arc[i]!;
  const [u, v, w] = [[0, 1, 2], [2, 0, 1], [1, 2, 0]][d.arcs.plane[g]!] as [number, number, number];
  const c = [d.arcs.center[g * 3]!, d.arcs.center[g * 3 + 1]!, d.arcs.center[g * 3 + 2]!];
  const s = [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
  const half = d.arcs.sweep[g]! / 2;
  const [du, dv] = [s[u]! - c[u]!, s[v]! - c[v]!];
  const out: [number, number, number] = [0, 0, 0];
  out[u] = c[u]! + du * Math.cos(half) - dv * Math.sin(half);
  out[v] = c[v]! + du * Math.sin(half) + dv * Math.cos(half);
  out[w] = (s[w]! + p[i * 3 + 3 + w]!) / 2;
  return out;
}

const same = (n: number): number => n;
/** 645차: [from, to) 줄에 X나 Y를 적은 것이 있나(주석은 빼고). 일의 양: 파일의 첫 이동 앞의 줄 수 */
function came(d: PlaceDoc, from: number, to: number): boolean {
  for (let i = from; i < to; i++) if (/[XY]\s*[-+=.\d#[]/i.test(sourceLine(d.source, i).replace(/\([^)]*\)/g, ' '))) return true;
  return false;
}
/** 견준 결과: 다르면 까닭(what = 무엇이, more = 해석기의 경고), 같으면 견준 이동 수와 가장 크게 벗어난 거리 */
type Compared = (Why & { what: string; more?: string; side?: Side }) | { moves: number; off: number };

/**
 * 지은 파일의 이동이 처음 이동을 옮긴 것과 하나하나 같은가. 견주지 않는 것: 어림한 높이(기계 끝)의 Z, 앞 벌이나 앞 공구가 끝난 자리에서 건너오는 첫 급속의 출발점.
 * 자리는 반올림한 만큼(비스듬히 돌리면 소수 digits자리의 한 칸, 원호의 가운데는 세 칸)까지 같은 것으로 본다
 */
export function samePlaced(first: PlaceDoc, now: PlaceDoc, made: Pick<Placed, 'chunks' | 'source' | 'digits'>, allow = (_: string): boolean => false): Compared {
  const b = now.moves;
  const own: Side = { doc: first, base: 0, tool: same, h: same, d: same, wcs: same };
  /** 지금 견주는 토막의 프로그램 */
  let side = own;
  let was = first;
  let a = was.moves;
  // 비스듬히 돌리면 부른 자리와 부프로그램 안의 반올림이 반 칸씩 겹친다. 아니면 옮기는 값이 자릿수보다 잘 때만 반올림한다
  const one = 10 ** -made.digits;
  const fine = (v: number): boolean => Math.abs(v - roundTo(v, made.digits)) < 1e-9;
  const tol = made.chunks.some(({ t }) => shapeOf(t) === 'skew') ? one * (1 + 1e-6) : made.chunks.every(({ t }) => fine(t.ox) && fine(t.oy) && fine(t.oz)) ? (first.units === 'inch' ? 2e-6 : 5e-5) : one * 0.51;
  const sideB = sidesOf(now.compRuns);
  const reads = new Map<PlaceDoc, [ReturnType<typeof sidesOf>, ReturnType<typeof originsOf>]>();
  let [sideA, origin] = [sidesOf(was.compRuns), originsOf(was)];
  const other = (what: string, i: number, drift = 0): Compared => ({ text: drift ? DRIFT(drift.toFixed(made.digits + 1)) : DIFFERS, what: drift ? '반올림' : what, line: a.count ? a.line[Math.min(a.count - 1, i)]! : -1, side });
  const known = new Set([first, ...made.chunks.flatMap((c) => (c.side ? [c.side.doc] : []))].flatMap((d) => d.warnItems.map((w) => bareText(w.text))));
  for (const w of now.warnItems) if (!known.has(bareText(w.text)) && !allow(w.text)) return { text: WARNED, more: w.text, what: '경고', line: made.source[w.line] ?? -1 };
  let j = 0;
  let off = 0;
  for (const { from, to, t, link, side: mine, apart, low, line: begin } of made.chunks) {
    if (from >= to) continue;
    side = mine ?? own;
    was = side.doc;
    a = was.moves;
    if (!reads.has(was)) reads.set(was, [sidesOf(was.compRuns), originsOf(was)]);
    [sideA, origin] = reads.get(was)!;
    /** 새 줄이 이 프로그램의 몇째 줄이었나 */
    const lineOf = (at: number): number => made.source[at]! - side.base;
    let [ox, oy] = [NaN, NaN];
    const shifted = (x: number, y: number, z: number): [number, number, number] => [px(t, x - ox, y - oy) + ox, py(t, x - ox, y - oy) + oy, z + t.oz];
    /** 이 벌에서 아직 데려오지 않은 축: 거기는 앞의 것이 끝난 자리일 뿐이다 */
    let loose = link ? 7 : 0;
    if (link && j) {
      // 이 벌에서 가장 높이 간 데(기계 끝은 빼고)
      let top = -Infinity;
      for (let i = from; i < to; i++) {
        if (!parks(a.flags[i]!)) top = Math.max(top, a.points[i * 3 + 5]! + t.oz);
        // 처음 급속은 이동으로 세지 않아, 다가온 높이가 첫 이동의 출발점에만 있을 수 있다
        if (!(a.flags[i]! & EST)) top = Math.max(top, a.points[i * 3 + 2]! + t.oz);
      }
      let high = parks(b.flags[j - 1]!) || b.points[j * 3 + 2]! >= top - tol;
      // 625차: 끼워 넣은 줄이 기계 끝까지 물렸다
      let z = b.points[j * 3 + 2]!;
      for (let q = j; q < b.count && made.source[b.line[q]!]! < 0; q++) {
        high ||= parks(b.flags[q]!);
        z = b.points[q * 3 + 5]!;
      }
      // 644차: 정한 높이로 건너간다
      if (low !== undefined) high ||= z >= low - tol;
      if (!high && side.tool(a.tool[from]!) === b.tool[j - 1]) return { text: LINK, what: '높이', line: a.line[to - 1]!, side };
    }
    for (let i = from; i < to; i++) {
      [ox, oy] = origin(i);
      const k = i * 3;
      const s = shifted(a.points[k]!, a.points[k + 1]!, a.points[k + 2]!);
      const e = shifted(a.points[k + 3]!, a.points[k + 4]!, a.points[k + 5]!);
      // 앞의 것이 끝난 자리에 따라 첫 급속이 하나 더 있거나 없다(이미 그 자리면 움직이지 않는다)
      let gone = false;
      // 해석기는 처음 다가가는 급속을 이동으로 세지 않는다(어디서 오는지 모른다). 그 자리는 첫 이동의 출발점에만 있으므로 거기서 견준다
      const opens = i === 0 && !apart;
      let strict = opens;
      while (loose && (j >= b.count || lineOf(b.line[j]!) !== a.line[i]!)) {
        // 끼워 넣은 줄(기계 끝까지 물리기)은 이 이동의 출발점을 정하지 않는다
        if (j < b.count && made.source[b.line[j]!]! < 0 && b.kind[j] === MOVE_RAPID) {
          j++;
          continue;
        }
        // 644차: 처음에는 이동이 아니던 앞줄이다(다가온 높이가 어림한 기계 끝과 같았음). 이 이동이 없어진 것인지는 그 뒤에 본다
        if (j < b.count && b.kind[j] === MOVE_RAPID && lineOf(b.line[j]!) >= (begin ?? a.line[from]!) && lineOf(b.line[j]!) < a.line[i]!) {
          strict = true;
          j++;
          continue;
        }
        const at = [0, 1, 2].map((q) => b.points[j * 3 + q]!);
        const axes = [0, 1, 2].filter((q) => Math.abs(a.points[k + 3 + q]! - a.points[k + q]!) > 1e-9);
        // 어림한 기계 끝의 높이는 우연히 같아도 그 자리에 있는 것이 아니다
        const guess = j > 0 && !!(b.flags[j - 1]! & FLAG_MACHINE_EST) && parks(b.flags[j - 1]!);
        const there = axes.every((q) => Math.abs(at[q]! - e[q]!) <= tol);
        gone = a.kind[i] === MOVE_RAPID && (parks(a.flags[i]!) || (there && !(guess && axes.includes(2))));
        if (gone) break;
        if (j >= b.count || b.kind[j] !== MOVE_RAPID) {
          // 625차: 어림한 높이가 가는 높이와 우연히 같으면 해석기는 그 줄에 이동을 만들지 않는다. 길이 보정이 켜졌는지는 다음 이동에서 견준다
          gone = a.kind[i] === MOVE_RAPID && there;
          break;
        }
        strict = true;
        j++;
      }
      if (gone) continue;
      if (j >= b.count) return other('이동 수', i);
      const n = j * 3;
      if (lineOf(b.line[j]!) !== a.line[i]) return other('차례', i);
      if (a.kind[i] !== b.kind[j]) return other('이동 종류', i);
      if (side.tool(a.tool[i]!) !== b.tool[j]) return other('공구', i);
      const rapid = a.kind[i] === MOVE_RAPID;
      const [fa, fb] = [a.flags[i]!, b.flags[j]!];
      const starting = rapid && loose;
      // 630차: 이음 뒤에 같은 X · Y를 다시 적은 줄은 처음에는 이동이 아니었다(드릴과 탭이 한 구멍). 그때 높이는 아직 기계 끝이고, 내려온 높이는 다음 이동에서 견준다
      // 644차: 아직 적지 않은 축은 앞의 것이 끝난 자리일 뿐이라 떠나는 데가 다를 수 있다. 거기에 기대어 깎으면 첫 절삭의 출발점에서 걸린다(아래). 파일의 첫 이동은 다가온 자리가 출발점에만 있으므로 늘 견준다
      // 645차: 파일의 첫 급속이 X · Y와 Z를 한 줄에 적었으면 어디서 오는지 모른다(해석기는 곧게 내려온 것으로 적는다). 합치면 앞의 것이 끝난 자리에서 온다.
      // 전에는 그 떠난 데를 견줘, 머리에서 G28로 물리는 프로그램만 앞 부품 뒤에 붙지 않았다. 그 줄 앞에 X나 Y를 적은 것이 있으면 다가온 자리를 아는 것이라 전처럼 견준다
      const blind = opens && rapid && (fa & EST) === EST && (b.flags[j]! & EST) === EST && !came(was, begin ?? 0, a.line[i]!);
      if (strict) for (let q = blind ? 2 : 0; q < 3; q++) if ((opens || !(loose & (1 << q))) && !(q === 2 && (fa & EST || (!opens && fb & EST))) && ((q === 2 && fb & EST) || (Math.abs(b.points[n + q]! - s[q]!) > tol && (a.points[k + q] || b.points[n + q])))) return other('출발점', i);
      if (!starting && a.spindle[i] !== b.spindle[j]) return other('주축', i);
      if (!rapid && Math.abs(a.feed[i]! - b.feed[j]!) > 1e-6 * Math.max(1, Math.abs(a.feed[i]!))) return other('이송', i);
      if (side.wcs(a.wcs[i]!) !== b.wcs[j]) return other('작업 좌표계', i);
      const mask = ~(EST | FLAG_COMP_LEFT | FLAG_COMP_RIGHT | (starting ? FLAG_TOOL_LENGTH | FLAG_COOLANT : 0));
      if ((fa & mask) !== (fb & mask)) return other('상태', i);
      const modal = ~(MODAL_XF | MODAL_PLANE);
      if ((a.modal[i]! & modal) !== (b.modal[j]! & modal) || planeOf(t, a.modal[i]! & MODAL_PLANE)[0] !== (b.modal[j]! & MODAL_PLANE)) return other('상태', i);
      if (!starting && side.h(a.hNum[i]!) !== b.hNum[j]) return other('길이 보정', i);
      const [[pa, ra], [pb, rb]] = [sideA(i), sideB(j)];
      // 합친 파일에서는 반지름이 같아 보여도(둘 다 모르는 값일 수 있다) 번호가 가야 할 데로 갔는지 본다
      if (mine && pa && side.d(a.dNum[i]!) !== b.dNum[j]) return other('반경 보정', i);
      if (pb !== (pa && det(t) < 0 ? 3 - pa : pa) || (pa && !(ra === rb || (Number.isNaN(ra) && Number.isNaN(rb)) || side.d(a.dNum[i]!) === b.dNum[j]))) return other('반경 보정', i);
      // ── 자리 ──
      const parked = parks(fa) && parks(fb);
      for (let q = 0; q < 3; q++) {
        const at = b.points[n + 3 + q]!;
        const gap = Math.abs(at - e[q]!);
        const bit = 1 << q;
        if (gap <= tol) {
          // 644차: 어림한 기계 끝의 높이가 같은 것은 Z를 적은 것이 아니다. 전에는 X와 Y를 두 줄에 적은 프로그램이 앞 부품과 우연히 같은 Y에서 끝나면, 둘째 줄에 아직 남은 앞 공구의 보정을 다르다고 보아 짓지 않았다
          if (!(q === 2 && (fa | fb) & FLAG_MACHINE_EST)) loose &= ~bit;
          off = Math.max(off, gap);
        } else if (parked && q === 2 && (fa | fb) & FLAG_MACHINE_EST) continue;
        // 기계 좌표의 자리는 옮기지 않는다
        else if (parked && Math.abs(at - a.points[k + 3 + q]!) <= tol) loose &= ~bit;
        else if (rapid && loose & bit && at === b.points[n + q]) continue;
        else return other('끝점', i, shapeOf(t) === 'skew' && gap < one * 50 ? gap : 0);
      }
      if (!rapid && loose) {
        for (let q = 0; q < 3; q++) if (loose & (1 << q) && !(q === 2 && (fa | fb) & FLAG_START_EST) && Math.abs(b.points[n + q]! - s[q]!) > tol) return other('출발점', i);
      }
      if (!rapid) loose = 0;
      if (a.kind[i] === MOVE_ARC && a.arc[i]! >= 0) {
        if (b.arc[j]! < 0) return other('원호', i);
        const [g, h] = [a.arc[i]!, b.arc[j]!];
        if (now.arcs.plane[h] !== planeOf(t, was.arcs.plane[g]!)[0]) return other('원호', i);
        const flip = planeOf(t, was.arcs.plane[g]!)[1];
        if (Math.sign(now.arcs.sweep[h]!) !== Math.sign(was.arcs.sweep[g]!) * (flip ? -1 : 1)) return other('원호', i);
        const m = middle(was, i);
        const [want, got] = [shifted(m[0], m[1], m[2]), middle(now, j)];
        // 가운데 점은 두 끝과 중심의 반올림이 함께 든다
        const gap = [0, 1, 2].reduce((v, q) => Math.max(v, Math.abs(want[q]! - got[q]!)), 0);
        if (gap > Math.max(tol * 3, one * 0.1) || Math.abs(Math.abs(now.arcs.sweep[h]!) - Math.abs(was.arcs.sweep[g]!)) > Math.PI / 2) return other('원호', i);
        off = Math.max(off, gap);
      } else if (a.arc[i]! >= 0 !== b.arc[j]! >= 0) return other('원호', i);
      j++;
    }
  }
  while (j < b.count && parks(b.flags[j]!)) j++;
  return j === b.count ? { moves: j, off } : other('이동 수', a.count);
}
/** 626차: 이동마다의 견주기(samePlaced)에 공구 교환의 차례까지. 해석기는 파일의 첫 T를 이미 쥔 공구로 보므로, 첫 M6이 빠져도 이동은 같다 */
export function* checkPlaced(first: PlaceDoc, now: PlaceDoc, made: Pick<Placed, 'chunks' | 'source' | 'digits' | 'changes'>, allow?: (_: string) => boolean): Generator<void, Compared> {
  const said = samePlaced(first, now, made, allow);
  const { changes: want } = made;
  if ('text' in said || !want) return said;
  const got = yield* changesOf(now);
  for (let k = 0; k < Math.max(want.length, got?.length ?? 1); k++) {
    const [a, b] = [want[k], got?.[k]];
    if (a && b && Object.is(a[1], b[1]) && made.source[b[0]] === a[0]) continue;
    const line = a?.[0] ?? made.source[b?.[0] ?? 0] ?? -1;
    const side = made.chunks.reduce<Side | undefined>((s, c) => (c.side && c.side.base <= line && c.side.base >= (s?.base ?? 0) ? c.side : s), undefined);
    return { text: SWAPPED, what: '공구 교환', line: line - (line < 0 ? 0 : (side?.base ?? 0)), side };
  }
  return said;
}
/** 한 줄의 주석만 */
export const commentsIn = (t: string): string => [...t.matchAll(/\([^)]*\)?/g)].map((m) => m[0]).join(' ') || (/;.*$/.exec(t)?.[0] ?? '');
/** 경고의 글에서 수를 뺀 것(좌표나 번호가 달라진 같은 경고) */
export const bareText = (t: string): string => t.replace(/[-+]?\d+(?:\.\d+)?/g, '#');
