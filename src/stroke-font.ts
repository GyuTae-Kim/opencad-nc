/**
 * 657차: 글자와 번호 새기기의 한 줄 글꼴(순수 자료와 셈). 글자마다 공구의 가운데가 가는 획을 이 저장소에서 직접 그렸다. 다른 CAM이나 라이브러리의 글꼴 자료는 보지 않았다.
 *
 * 자리의 단위는 대문자 높이의 1/20이고, 밑줄은 y = 0이다. 대문자와 숫자는 20, 소문자의 몸은 14, 꼬리는 −6까지다(높이 · 7/10 · 3/10은 ISO 3098의 B형 비례).
 *
 * | 적는 법 | 뜻 |
 * |---|---|
 * | `x y` | 획의 처음 |
 * | `L x y` | 곧은 것 |
 * | `A q x y` | 거기까지의 원호. q는 도는 각을 90도로 나눈 것(반시계 +) |
 * | `;` | 공구를 들어 올리고 다음 획 |
 * | 명령이 없는 획 | 점: 그 자리에서 내려갔다 올라온다(마침표, i의 점) |
 *
 * **들어 올리는 횟수**: 이어진 덩어리마다 한 번에 그릴 수 있는 가장 적은 획(홀수 갈래인 점의 수 ÷ 2)으로 적었다. 시험이 센다.
 *
 * **섞이지 않게**: 0에는 안에 빗금이 있고 O에는 없다. 1에는 깃발이, l에는 갈고리가 있고 I는 곧다. 3은 머리가 평평해 8과 다르다. 두 글자의 획은 늘 높이의 1/20 넘게 다르다(시험이 센다).
 *
 * **획의 폭**(THICK): 획이 이보다 굵으면 안이 메워지거나(A · e) 트인 데가 붙는(3 · 5) 글자가 생긴다. 이 폭까지는 모든 글자에서 이어진 덩어리와 갇힌 데의 수가 그대로다(시험이 센다).
 */
import { arcEdge, lineEdge, type Edge } from './rest-curve';

/** 글자의 높이를 나눈 수 */
export const UNITS = 20;
/** 글자가 제 모양을 잃지 않는 가장 굵은 획(높이의 몫). ISO 3098의 B형은 0.1이다 */
export const THICK = 4.6 / UNITS;
/** 빈칸의 폭: 글자 사이가 높이의 2/10, 획의 폭이 1/10이면 낱말 사이가 6/10이 된다(ISO 3098의 B형) */
const SPACE = 2;
const SHAPES = new Map<string, string>(Object.entries({
  A: '0 0 L 7 20 L 14 0; 2.1 6 L 11.9 6',
  B: '0 10 L 0 0 L 7 0 A 2 7 10 A 2 7 20 L 0 20 L 0 10 L 7 10',
  C: '11.1962 17 A 1.6667 0 14 L 0 6 A 1.6667 11.1962 3',
  D: '0 0 L 0 20 L 5 20 A -1 12 13 L 12 7 A -1 5 0 L 0 0',
  E: '11 20 L 0 20 L 0 0 L 11 0; 0 10 L 9 10',
  F: '11 20 L 0 20 L 0 0; 0 10 L 9 10',
  G: '11.1962 17 A 1.6667 0 14 L 0 6 A 2 12 6 L 12 9 L 7 9',
  H: '0 0 L 0 20; 0 10 L 12 10; 12 20 L 12 0',
  I: '0 0 L 0 20',
  J: '8 20 L 8 4 A -2 0 4',
  K: '0 0 L 0 20; 11 20 L 0 9 L 11 0',
  L: '0 20 L 0 0 L 10 0',
  M: '0 0 L 0 20 L 7 8 L 14 20 L 14 0',
  N: '0 0 L 0 20 L 12 0 L 12 20',
  O: '0 6 L 0 14 A -2 12 14 L 12 6 A -2 0 6',
  P: '0 0 L 0 20 L 6.5 20 A -2 6.5 9 L 0 9',
  Q: '7.5 4.5 L 10.2426 1.7574 A 0.5 12 6 L 12 14 A 2 0 14 L 0 6 A 1.5 10.2426 1.7574 L 13 -1',
  R: '0 0 L 0 20 L 6.5 20 A -2 6.5 9 L 0 9; 6 9 L 12 0',
  S: '11.3301 17.5 A 0.6667 7 20 L 5 20 A 2 5 10 L 7 10 A -2 7 0 L 5 0 A -0.6667 0.6699 2.5',
  T: '0 20 L 12 20; 6 20 L 6 0',
  U: '0 20 L 0 6 A 2 12 6 L 12 20',
  V: '0 20 L 7 0 L 14 20',
  W: '0 20 L 4.5 0 L 9 14 L 13.5 0 L 18 20',
  X: '0 0 L 12 20; 0 20 L 12 0',
  Y: '0 20 L 6 10 L 12 20; 6 10 L 6 0',
  Z: '0 20 L 12 20 L 0 0 L 12 0',
  a: '10 14 L 10 0; 10 9 A 2 0 9 L 0 5 A 2 10 5',
  b: '0 20 L 0 0; 0 5 A 2 10 5 L 10 9 A 2 0 9',
  c: '9.3301 11.5 A 1.6667 0 9 L 0 5 A 1.6667 9.3301 2.5',
  d: '10 20 L 10 0; 10 9 A 2 0 9 L 0 5 A 2 10 5',
  e: '0 7 L 10 7 L 10 9 A 2 0 9 L 0 5 A 1.5 8.5355 1.4645',
  f: '8 20 A 1 3 15 L 3 0; 0 14 L 7 14',
  g: '10 14 L 10 -1 A -1 5 -6 L 1 -6; 10 9 A 2 0 9 L 0 5 A 2 10 5',
  h: '0 0 L 0 20; 0 9 A -2 10 9 L 10 0',
  i: '0 0 L 0 14; 0 19',
  j: '4 14 L 4 -2 A -1 0 -6; 4 19',
  k: '0 0 L 0 20; 9 14 L 0 6 L 9 0',
  l: '0 20 L 0 3 A 1 3 0',
  m: '0 0 L 0 14; 0 10 A -2 8 10 L 8 0; 8 10 A -2 16 10 L 16 0',
  n: '0 0 L 0 14; 0 9 A -2 10 9 L 10 0',
  o: '0 5 L 0 9 A -2 10 9 L 10 5 A -2 0 5',
  p: '0 -6 L 0 14; 0 9 A -2 10 9 L 10 5 A -2 0 5',
  q: '10 -6 L 10 14; 10 9 A 2 0 9 L 0 5 A 2 10 5',
  r: '0 0 L 0 14; 0 9 A -1 5 14 L 7 14',
  s: '9.5311 12.25 A 0.6667 6.5 14 L 3.5 14 A 2 3.5 7 L 6.5 7 A -2 6.5 0 L 3.5 0 A -0.6667 0.4689 1.75',
  t: '3 20 L 3 4 A 1 7 0; 0 14 L 7 14',
  u: '0 14 L 0 5 A 2 10 5; 10 14 L 10 0',
  v: '0 14 L 5 0 L 10 14',
  w: '0 14 L 3.5 0 L 7 10 L 10.5 0 L 14 14',
  x: '0 0 L 10 14; 0 14 L 10 0',
  y: '0 14 L 5 0; 10 14 L 2.8571 -6',
  z: '0 14 L 10 14 L 0 0 L 10 0',
  0: '1.7574 1.7574 A -0.5 0 6 L 0 14 A -2 12 14 L 12 6 A -1.5 1.7574 1.7574 L 10.2426 18.2426',
  1: '0 15 L 5 20 L 5 0',
  2: '0 14 A -2.5 10.2426 9.7574 L 0 0 L 12 0',
  3: '0 20 L 12 20 L 6 12 A -3 0 6',
  4: '9 0 L 9 20 L 0 6 L 12 6',
  5: '9.5 20 L 0 20 L 0 10.2426 A -3 0 1.7574',
  6: '9 20 A 1 0 11 L 0 6 A 2 12 6 A 2 0 6',
  7: '0 20 L 12 20 L 4 0',
  8: '5.5 11 A 2 5.5 20 A 2 5.5 11 A 2 5.5 0 A 2 5.5 11',
  9: '3 0 A 1 12 9 L 12 14 A 2 0 14 A 2 12 14',
  '!': '0 20 L 0 6; 0 0',
  '"': '0 20 L 0 15; 5 20 L 5 15',
  '#': '3 3 L 5 17; 9 3 L 11 17; 0 7 L 13 7; 1 13 L 14 13',
  $: '11.3301 17.5 A 0.6667 7 20 L 5 20 A 2 5 10 L 7 10 A -2 7 0 L 5 0 A -0.6667 0.6699 2.5; 6 23 L 6 -3',
  '%': '1 0 L 15 20; 3 14 A 2 3 20 A 2 3 14; 13 0 A 2 13 6 A 2 13 0',
  '&': '13 0 L 2 14 L 2 16.5 A -2 9 16.5 L 9 14 L 0 6 L 0 4.5 A 1 4.5 0 L 6 0 A 1 13 7',
  "'": '0 20 L 0 15',
  '(': '5 22 A 1 5 -2',
  ')': '0 22 A -1 0 -2',
  '*': '5 18 L 5 8; 0.67 15.5 L 9.33 10.5; 0.67 10.5 L 9.33 15.5',
  '+': '0 10 L 12 10; 6 16 L 6 4',
  ',': '1.5 1 L 0 -4',
  '-': '0 10 L 9 10',
  '.': '0 0',
  '/': '0 -2 L 10 22',
  ':': '0 0; 0 11',
  ';': '1.5 1 L 0 -4; 1.5 11',
  '<': '11 17 L 0 10 L 11 3',
  '=': '0 13 L 11 13; 0 7 L 11 7',
  '>': '0 17 L 11 10 L 0 3',
  '?': '0 15 A -3 5 10 L 5 6; 5 0',
  '@': '13 10 A 2 5 10 A 2 13 10 L 13 8.5 A 2 18 8.5 L 18 10 A 3.1 10.4079 1.1108',
  '[': '5 22 L 0 22 L 0 -2 L 5 -2',
  '\\': '0 22 L 10 -2',
  ']': '0 22 L 5 22 L 5 -2 L 0 -2',
  '^': '0 14 L 5 20 L 10 14',
  _: '0 -4 L 12 -4',
  '`': '0 20 L 4 16',
  '{': '6 22 A 1 3 19 L 3 13 A -1 0 10 A -1 3 7 L 3 1 A 1 6 -2',
  '|': '0 22 L 0 -2',
  '}': '0 22 A -1 3 19 L 3 13 A 1 6 10 A 1 3 7 L 3 1 A -1 0 -2',
  '~': '0 9 A -1.2 6 10 A 1.2 12 11',
  '°': '3 14 A 2 3 20 A 2 3 14',
  '±': '0 12 L 12 12; 6 18 L 6 6; 0 1 L 12 1',
  '⌀': '2 2 L 3.8 4.4 A 2 12.2 15.6 A 2 3.8 4.4 L 14 18',
}));

/** 글자 하나: 획(점은 길이가 0인 토막 하나), 왼쪽 끝이 0이 되게 옮긴 폭 */
interface Glyph {
  strokes: readonly (readonly Edge[])[];
  wide: number;
}
/** 그 두 끝을 잇고 sweep만큼 도는 원호 */
function bow(ax: number, ay: number, bx: number, by: number, sweep: number): Edge {
  const k = 1 / (2 * Math.tan(sweep / 2));
  const [cx, cy] = [(ax + bx) / 2 - (by - ay) * k, (ay + by) / 2 + (bx - ax) * k];
  return { ...arcEdge(cx, cy, Math.hypot(ax - cx, ay - cy), Math.atan2(ay - cy, ax - cx), sweep), ax, ay, bx, by };
}
function strokeOf(text: string): Edge[] {
  const w = text.trim().split(' ');
  let [x, y] = [Number(w[0]), Number(w[1])];
  if (w.length === 2) return [lineEdge(x, y, x, y)];
  const out: Edge[] = [];
  for (let i = 2; i < w.length; ) {
    const sweep = w[i] === 'A' ? (Number(w[i + 1]) * Math.PI) / 2 : 0;
    i += sweep ? 2 : 1;
    const [u, v] = [Number(w[i]), Number(w[i + 1])];
    out.push(sweep ? bow(x, y, u, v, sweep) : lineEdge(x, y, u, v));
    [x, y] = [u, v];
    i += 2;
  }
  return out;
}
/** 원호가 왼쪽이나 오른쪽으로 가장 나간 데까지 */
function span(l: readonly Edge[]): [number, number] {
  let [lo, hi] = [Infinity, -Infinity];
  const see = (x: number): void => void ([lo, hi] = [Math.min(lo, x), Math.max(hi, x)]);
  for (const e of l) {
    see(e.ax);
    see(e.bx);
    if (!e.r) continue;
    const [from, to] = [Math.min(e.a0, e.a0 + e.sweep), Math.max(e.a0, e.a0 + e.sweep)];
    for (let k = Math.ceil(from / Math.PI - 1e-9); k * Math.PI <= to + 1e-9; k++) see(e.cx + (k % 2 ? -e.r : e.r));
  }
  return [lo, hi];
}
const made = new Map<string, Glyph>();
/** 글꼴에 있는 글자들(빈칸은 빼고) */
export const LETTERS: readonly string[] = [...SHAPES.keys()];
/** 그 글자의 획. 빈칸이면 획이 없고, 글꼴에 없으면 null */
export function glyphOf(c: string): Glyph | null {
  const was = made.get(c);
  if (was) return was;
  if (c === ' ') return { strokes: [], wide: SPACE };
  const text = SHAPES.get(c);
  if (!text) return null;
  const raw = text.split(';').map(strokeOf);
  const [lo, hi] = span(raw.flat());
  const g: Glyph = { strokes: raw.map((l) => l.map((e) => ({ ...e, ax: e.ax - lo, bx: e.bx - lo, cx: e.r ? e.cx - lo : 0 }))), wide: hi - lo };
  made.set(c, g);
  return g;
}
/** 직경 기호는 여러 글자로 적힌다 */
const SAME = new Map([['Ø', '⌀'], ['ø', '⌀'], ['∅', '⌀'], ['º', '°'], ['−', '-'], ['–', '-'], ['\u{a0}', ' ']]);
export const lettersIn = (t: string): string[] => [...t].map((c) => SAME.get(c) ?? c);
/** 글꼴에 없는 글자들(같은 것은 한 번) */
export const strangers = (t: string): string[] => [...new Set(lettersIn(t).filter((c) => !glyphOf(c)))];
/** 거꾸로 놓고 보면 다른 수로 읽히는 번호(0069 → 6900)면 그 수. 숫자와 줄표로만 된 글에서만 본다: 글자가 섞이면 위아래를 안다 */
export function upside(t: string): string | null {
  const l = lettersIn(t);
  /** 06 8 9와 줄표와 빈칸이 거꾸로 선 것 */
  const back = l.map((c) => '069 8-'.charAt('096 8-'.indexOf(c))).reverse();
  return l.some((c) => !'096 8-'.includes(c)) || !/\d/.test(t) || back.join('') === l.join('') ? null : back.join('');
}
