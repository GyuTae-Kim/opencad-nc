/**
 * 642차: 소재 고르기(순수 셈 — 화면은 src/app/buy-ui.ts). 부품 하나에 드는 토막의 크기와 살 수 있는 봉 · 판의 표에서, 하나에서 몇 토막이 나오고 무엇을 몇 개 사야 가장 싼지 셈한다. 길이는 모두 mm다.
 *
 * - **봉에서**: 길이 L에서 n토막 = 내림((L − 못 쓰는 끝 + 톱날) ÷ (토막 + 톱날)). 토막 사이마다 톱날 하나가 들고, 마지막 토막의 뒤는 봉의 끝이라 들지 않는다. 척에 물리는 길이는 토막의 크기에 이미 들어 있다.
 * - **봉을 물린 채 하나씩**(655차. 선반의 봉 작업): n = 내림((L − 마지막에 물려 남는 길이) ÷ (토막 + 절단 폭)). 척에 남는 것이 뒤에 있으므로 마지막 부품에도 절단 폭이 든다. 남는 토막은 척에 물렸던 것까지 한 덩어리다. 판에서는 나지 않는다.
 * - **비스듬히**(643차): 각재보다 긴 네모도 대각선 쪽으로 돌려 들어가면 난다(육각은 642차부터).
 * - **눕히기**: 부품의 어느 쪽을 봉의 길이로 놓을지 모두 대어 보고 가장 많이 나오는 것을 쓴다. 결의 방향을 정했으면 그쪽만.
 * - **판에서**: 톱은 끝에서 끝까지 지나간다. 자르는 자리를 토막의 폭과 높이를 더한 값들에서만 고르면 되므로(왼쪽으로 붙이면 늘 그렇다) 그 자리들을 모두 대어 가장 많은 수를 찾는다(nest).
 *   자리가 너무 많으면(MOST_WORK) 모두 대지 않고 두 번까지 나눈 배치만 보며, 넓이에서 나오는 위 한계와 같지 않으면 가장 나은 답이라고 하지 않는다.
 * - **파이프**(643차): 속이 빈 부품만 난다. 바깥지름이 부품보다 크고 안지름이 부품의 구멍보다 작아야 한다. 속이 빈 부품은 속이 찬 봉에서도 난다.
 * - **무엇을 살까**: 가진 토막을 먼저 쓰고, 모자란 M토막을 채우는 가장 싼 섞음을 찾는다(cover). 값이 같으면 버리는 것이 적은 것, 그것도 같으면 개수가 적은 것이다.
 *   하나에 가장 싼 것(b)이 아닌 것은 많아야 n(b) − 1개다: 그보다 많으면 그 가운데 몇 개의 토막 수가 n(b)로 나누어떨어져, 더 비싸지 않게 b로 바꿀 수 있다. 그래서 M이 커도 표는 작다.
 *
 * 일의 양: 판마다 자리의 수의 세제곱(MOST_WORK까지), 섞음은 토막 수 × 살 수 있는 것의 수(MOST_TABLE까지).
 */

import { pushAll } from './arrays';

/** 봉 [지름] · 육각 봉 [맞변] · 각재 [폭, 두께] · 판 [두께, 폭] · 643차: 파이프 [바깥지름, 안지름] */
export type BarShape = 'round' | 'hex' | 'flat' | 'sheet' | 'tube';
export const BAR_SIZES: Record<BarShape, number> = { round: 1, hex: 1, flat: 2, sheet: 2, tube: 2 };
export interface Bar {
  shape: BarShape;
  size: readonly number[];
  length: number;
}
/** 네모 [X, Y, Z] · 둥근 것 [지름, 길이] · 육각 [맞변, 길이] · 643차: 속이 빈 둥근 것 [바깥지름, 안지름, 길이] */
export type PartShape = 'box' | 'round' | 'hex' | 'tube';
export interface Piece {
  shape: PartShape;
  size: readonly number[];
}
export interface BuyAsk {
  /** 토막 하나(깎을 여유와 물리는 몫까지) */
  piece: Piece;
  /** 소재의 길이 쪽(결)으로 놓아야 하는 치수: 네모는 0 X · 1 Y · 2 Z, 둥근 것과 육각은 0 축. 없으면 null */
  grain: number | null;
  count: number;
  /** 톱날 폭 · 봉마다 못 쓰는 끝 · 판의 둘레에서 못 쓰는 폭 */
  kerf: number;
  end: number;
  edge: number;
  /** 655차: 봉을 선반에 물린 채 하나씩 잘라 떨군다: 마지막에 물려 남는 길이(없으면 톱으로 토막을 낸다). kerf는 절단 바이트의 폭이고 end는 쓰지 않는다 */
  hold?: number;
  /** price = 하나의 값(모르면 null) */
  shop: readonly { bar: Bar; price: number | null }[];
  have: readonly { bar: Bar; count: number }[];
  /** 이보다 짧은 토막은 버린다. null = 이 토막을 하나 더 낼 수 없으면 버린다 */
  keep: number | null;
}

const EPS = 1e-6;
const R3 = Math.sqrt(3);
/** 판 하나에서 대어 볼 자리의 수와, 섞음의 표의 크기 */
const MOST_WORK = 2e7;
const MOST_TABLE = 2e7;
/** 폭이나 길이 하나에 줄이 이보다 많이 놓이면 나눠 보지 않는다(아주 작은 토막에서 끝없이 돌지 않게) */
const MOST_ROWS = 3000;

export const volumeOf = ({ shape, size, length }: Bar): number => areaOf(shape, size) * length;
const areaOf = (shape: BarShape, [a, b]: readonly number[]): number => (shape === 'round' ? (Math.PI * a! * a!) / 4 : shape === 'hex' ? (R3 / 2) * a! * a! : shape === 'tube' ? (Math.PI * (a! * a! - b! * b!)) / 4 : a! * b!);
export const pieceVolume = ({ shape, size: [a, b, c] }: Piece): number => (shape === 'box' ? a! * b! * c! : shape === 'tube' ? areaOf(shape, [a!, b!]) * c! : areaOf(shape, [a!]) * b!);

// ───────────────────────── 하나에서 몇 토막 ─────────────────────────

/** 봉의 길이로 놓는 치수와 단면. axis는 화면에 적을 방향이다(네모: 봉을 따라가는 치수의 번호, 둥근 것과 육각: 0 축을 봉을 따라 · 1 가로로) */
interface Lay {
  axis: number;
  len: number;
  cross: { shape: 'rect'; p: number; q: number } | { shape: 'round' | 'hex'; d: number; /** 구멍의 지름(속이 찼으면 0) */ bore: number };
}
function lays({ shape, size }: Piece, grain: number | null): Lay[] {
  const rect = (axis: number, len: number, p: number, q: number): Lay => ({ axis, len, cross: { shape: 'rect', p, q } });
  if (shape === 'box') return [0, 1, 2].filter((c) => grain === null || c === grain).map((c) => rect(c, size[c]!, size[(c + 1) % 3]!, size[(c + 2) % 3]!));
  const [d, l] = [size[0]!, size.at(-1)!];
  const own: Lay = { axis: 0, len: l, cross: { shape: shape === 'hex' ? 'hex' : 'round', d, bore: shape === 'tube' ? size[1]! : 0 } };
  if (grain !== null) return [own];
  const wide = (2 * d) / R3;
  return shape !== 'hex' ? [own, rect(1, d, d, l)] : [own, rect(1, d, wide, l), rect(1, wide, d, l)];
}
/** 그 단면이 들어가는 가장 작은 봉의 지름 */
const roundFor = (c: Lay['cross']): number => (c.shape === 'rect' ? Math.hypot(c.p, c.q) : c.shape === 'round' ? c.d : (2 * c.d) / R3);
/** 그 단면이 들어가는 가장 작은 육각 봉의 맞변: 네모는 한 변을 육각의 변이나 귀 쪽으로 맞춘 것 가운데 작은 것 */
const hexFor = (c: Lay['cross']): number => (c.shape !== 'rect' ? c.d : Math.min(Math.max(c.q, (R3 * c.p + c.q) / 2), Math.max(c.p, (R3 * c.q + c.p) / 2)));
function inFlat(c: Lay['cross'], w: number, h: number): boolean {
  const fits = (p: number, q: number): boolean => (p <= w + EPS && q <= h + EPS) || (p <= h + EPS && q <= w + EPS);
  if (c.shape === 'rect') {
    if (fits(c.p, c.q)) return true;
    // 643차: 긴 쪽이 각재의 긴 쪽보다 길어도 비스듬히 돌리면 들어갈 수 있다. 돌린 네모가 닿는 폭이 a가 되는 각에서 다른 쪽이 b를 넘지 않는가
    const [a, b, p, q] = [Math.max(w, h), Math.min(w, h), Math.max(c.p, c.q), Math.min(c.p, c.q)];
    const d2 = p * p + q * q;
    return p > a && q <= b && d2 >= a * a && (2 * p * q * a + (p * p - q * q) * Math.sqrt(d2 - a * a)) / d2 <= b + EPS;
  }
  if (c.shape === 'round') return fits(c.d, c.d);
  // 육각은 비스듬히 돌려 두 폭을 나눠 가질 수 있다: 폭은 귀에서 잰 각의 코사인으로 줄고, 두 폭의 각은 더해 30도다
  const wide = (2 * c.d) / R3;
  if (Math.min(w, h) < c.d - EPS) return false;
  return Math.acos(Math.min(1, w / wide)) + Math.acos(Math.min(1, h / wide)) <= Math.PI / 6 + EPS;
}
/** 파이프에서 나나: 바깥은 덮고, 구멍은 부품의 구멍보다 크지 않아야 한다 */
const inTube = (c: Lay['cross'], od: number, id: number): boolean => c.shape === 'round' && c.bore > 0 && c.d <= od + EPS && id <= c.bore + EPS;
const crosses = (c: Lay['cross'], { shape, size: [a, b] }: Bar): boolean => (shape === 'tube' ? inTube(c, a!, b!) : shape === 'round' ? roundFor(c) <= a! + EPS : shape === 'hex' ? hexFor(c) <= a! + EPS : inFlat(c, a!, b!));

/** 들어가지 않는 까닭: 단면 · 길이 · 판의 두께 · 판의 넓이 · 속이 찬 부품을 파이프에서 · 파이프의 구멍이 큼 · 판은 봉처럼 물릴 수 없음(655차). by = 모자라는 길이(한 수로 말할 수 있을 때) */
interface Lack {
  what: 'cross' | 'length' | 'thick' | 'plane' | 'solid' | 'bore' | 'chuck';
  by: number | null;
}
export interface Fit {
  /** 하나에서 나오는 토막 */
  n: number;
  axis: number;
  /** 봉에서 자르는 길이(판이면 0) */
  len: number;
  nest: Nest | null;
  /** 어떻게 놓아도 이보다 많을 수는 없는 수와, n이 톱질로 낼 수 있는 가장 많은 수인가 */
  most: number;
  sure: boolean;
  lack: Lack | null;
}
type Rules = Pick<BuyAsk, 'piece' | 'grain' | 'kerf' | 'end' | 'edge' | 'hold'>;
export function* fitOf(bar: Bar, ask: Rules): Generator<void, Fit> {
  const none = (what: Lack['what'], by: number | null): Fit => ({ n: 0, axis: 0, len: 0, nest: null, most: 0, sure: true, lack: { what, by } });
  if (bar.shape === 'sheet') return ask.hold === undefined ? yield* sheetFit(bar, ask, none) : none('chuck', null);
  // 척에 물린 채 자르면 마지막 토막의 뒤에도 자르는 폭이 든다
  const room = ask.hold === undefined ? bar.length - ask.end : bar.length - ask.hold - ask.kerf;
  let best: Fit | null = null;
  let short = Infinity;
  const all = lays(ask.piece, ask.grain);
  for (const { axis, len, cross } of all) {
    if (!crosses(cross, bar)) continue;
    const n = Math.floor((room + ask.kerf + EPS) / (len + ask.kerf));
    if (n < 1) short = Math.min(short, len - room);
    // 같은 수면 짧게 자르는 쪽이 긴 토막을 남긴다
    else if (!best || n > best.n || (n === best.n && len < best.len - EPS)) best = { n, axis, len, nest: null, most: n, sure: true, lack: null };
  }
  if (best) return best;
  if (short < Infinity) return none('length', short);
  if (bar.shape === 'tube') {
    const { d, bore } = all[0]!.cross as { d: number; bore: number };
    return ask.piece.shape !== 'tube' || bore <= 0 ? none('solid', null) : d > bar.size[0]! + EPS ? none('cross', d - bar.size[0]!) : none('bore', bar.size[1]! - bore);
  }
  const need = bar.shape === 'flat' ? null : all.reduce((v, x) => Math.min(v, (bar.shape === 'round' ? roundFor : hexFor)(x.cross)), Infinity) - bar.size[0]!;
  return none('cross', need);
}

/** 그 꼴의 가장 작은 봉과 판(길이 · 넓이는 토막 하나만큼). 봉은 단면이 가장 작은 방향이다 */
export function smallest(piece: Piece, grain: number | null): { round: [d: number, len: number]; hex: [s: number, len: number]; flat: [w: number, h: number, len: number]; sheet: number; tube: [od: number, id: number] | null } {
  const all = lays(piece, grain);
  const pick = <T extends readonly number[]>(of: (l: Lay) => T, key: (v: T) => number): T => all.map(of).reduce((a, b) => (key(b) < key(a) - EPS ? b : a));
  const square = (l: Lay): [number, number, number] => (l.cross.shape === 'rect' ? [Math.max(l.cross.p, l.cross.q), Math.min(l.cross.p, l.cross.q), l.len] : l.cross.shape === 'round' ? [l.cross.d, l.cross.d, l.len] : [(2 * l.cross.d) / R3, l.cross.d, l.len]);
  return { round: pick((l) => [roundFor(l.cross), l.len], (v) => v[0]), hex: pick((l) => [hexFor(l.cross), l.len], (v) => v[0]), flat: pick(square, (v) => v[0] * v[1]), sheet: flats(piece, grain).reduce((v, x) => Math.min(v, x.thick), Infinity), tube: piece.shape === 'tube' && piece.size[1]! > 0 ? [piece.size[0]!, piece.size[1]!] : null };
}

// ───────────────────────── 판 ─────────────────────────

/** 판의 두께로 놓는 치수와, 판에 놓이는 네모(b가 판의 길이 쪽). free = 돌려 놓아도 된다 */
export interface Slab {
  axis: number;
  thick: number;
  a: number;
  b: number;
  free: boolean;
}
export function flats({ shape, size }: Piece, grain: number | null): Slab[] {
  if (shape === 'box')
    return [0, 1, 2]
      .filter((t) => t !== grain)
      .map((t) => {
        const [p, q] = [(t + 1) % 3, (t + 2) % 3];
        const along = grain === p ? p : q;
        return { axis: t, thick: size[t]!, a: size[along === p ? q : p]!, b: size[along]!, free: grain === null };
      });
  const [d, l] = [size[0]!, size.at(-1)!];
  const wide = (2 * d) / R3;
  const lying = (thick: number, a: number): Slab => ({ axis: 1, thick, a, b: l, free: grain === null });
  const lie = shape !== 'hex' ? [lying(d, d)] : [lying(d, wide), lying(wide, d)];
  return grain === null ? [{ axis: 0, thick: l, a: d, b: shape !== 'hex' ? d : wide, free: true }, ...lie] : lie;
}
/** 같은 토막 nx × ny개를 (x, y)부터 붙여 놓은 네모. w · h는 토막의 크기 */
interface Block {
  x: number;
  y: number;
  nx: number;
  ny: number;
  w: number;
  h: number;
}
/** 묶음 사이의 톱질: 폭 쪽(x)이나 길이 쪽(y)의 at에서 [from, to)를 가로지른다. 묶음 안은 토막의 크기마다 자른다 */
interface SawCut {
  way: 'x' | 'y';
  at: number;
  from: number;
  to: number;
}
/** 판 하나의 배치. 자리는 못 쓰는 둘레의 안쪽 귀에서 잰다 */
interface Nest {
  blocks: Block[];
  cuts: SawCut[];
}
/** 폭 W · 길이 L(톱날을 더해 넓힌 것)에서 [수, 어떻게 나눴나] */
interface Seen {
  n: number;
  how: 0 | 1 | { way: 'x' | 'y'; at: number; a: Seen; b: Seen; wa: number; wb: number };
}
/** 판 하나에 놓는 셈. 넓힌 치수(토막 + 톱날, 판 + 톱날)로 하면 톱날이 사라진다 */
export class Nester {
  readonly most: number;
  sure = false;
  private readonly a: number;
  private readonly b: number;
  readonly W: number;
  readonly L: number;
  private X: number[] = [];
  private Y: number[] = [];
  private best: Int32Array | null = null;
  /** 칸마다: 0 · 1 = 그대로 · 돌려 붙임, 양수 2k+2 = X[k]에서, 2k+3 = Y[k]에서 나눔 */
  private how: Int32Array | null = null;
  private readonly memo = new Map<string, Seen>();
  constructor(
    w: number,
    l: number,
    a: number,
    b: number,
    private readonly free: boolean,
    private readonly kerf: number,
  ) {
    [this.W, this.L, this.a, this.b] = [w + kerf, l + kerf, a + kerf, b + kerf];
    const [low, high] = this.a < this.b ? [this.a, this.b] : [this.b, this.a];
    const reach = (v: number): number => {
      if (v / high > MOST_ROWS) return v;
      let top = 0;
      for (let i = 0; i * high <= v + EPS; i++) top = Math.max(top, i * high + Math.floor((v - i * high + EPS) / low) * low);
      return top;
    };
    this.most = free ? Math.floor((reach(this.W) * reach(this.L)) / (this.a * this.b) + EPS) : this.grid(this.W, this.L, 0);
  }
  private grid(w: number, h: number, turned: 0 | 1): number {
    const [p, q] = turned ? [this.b, this.a] : [this.a, this.b];
    return w < p - EPS || h < q - EPS ? 0 : Math.floor((w + EPS) / p) * Math.floor((h + EPS) / q);
  }
  private plain(w: number, h: number): Seen {
    const [n, m] = [this.grid(w, h, 0), this.free ? this.grid(w, h, 1) : 0];
    return m > n ? { n: m, how: 1 } : { n, how: 0 };
  }
  /** 자르는 자리로 볼 값들: i개의 a와 j개의 b를 이은 길이. 너무 많으면 null */
  private spots(v: number): number[] | null {
    if ((v / this.a) * (v / this.b) > 40_000) return null;
    const out: number[] = [];
    for (let i = 0; i * this.a <= v + EPS; i++) for (let j = 0; i * this.a + j * this.b <= v + EPS; j++) out.push(i * this.a + j * this.b);
    out.sort((p, q) => p - q);
    return out.filter((x, k) => !k || x > out[k - 1]! + EPS);
  }
  *solve(): Generator<void, number> {
    const flat = this.plain(this.W, this.L);
    if (flat.n === this.most) {
      this.sure = true;
      return flat.n;
    }
    const [X, Y] = [this.spots(this.W), this.spots(this.L)];
    if (X && Y && (X.length * Y.length * (X.length + Y.length)) / 2 <= MOST_WORK) {
      yield* this.table(X, Y);
      this.sure = true;
      return this.best![this.best!.length - 1]!;
    }
    const got = yield* this.search(this.W, this.L, 2);
    this.sure = got.n === this.most;
    return got.n;
  }
  /** 자리마다의 표: 나누지 않은 것과, 모든 자리에서 끝에서 끝까지 한 번 나눈 것 가운데 가장 많은 것 */
  private *table(X: number[], Y: number[]): Generator<void, void> {
    [this.X, this.Y] = [X, Y];
    const wide = Y.length;
    const best = (this.best = new Int32Array(X.length * wide));
    const how = (this.how = new Int32Array(X.length * wide));
    /** rest[i][k] = X[i] − X[k]에 들어가는 가장 큰 자리 */
    const rests = (l: number[]): Int32Array[] =>
      l.map((v, i) => {
        const out = new Int32Array(i + 1);
        let r = i;
        for (let k = 0; k <= i; k++) {
          while (r > 0 && l[r]! > v - l[k]! + EPS) r--;
          out[k] = r;
        }
        return out;
      });
    const [rx, ry] = [rests(X), rests(Y)];
    let work = 0;
    for (let i = 1; i < X.length; i++)
      for (let j = 1; j < wide; j++) {
        const at = i * wide + j;
        const s = this.plain(X[i]!, Y[j]!);
        let [n, h] = [s.n, s.how as number];
        const cap = Math.floor((X[i]! * Y[j]!) / (this.a * this.b) + EPS);
        for (let k = 1; n < cap && X[k]! <= X[i]! / 2 + EPS && k < i; k++) {
          const v = best[k * wide + j]! + best[rx[i]![k]! * wide + j]!;
          if (v > n) [n, h] = [v, 2 * k + 2];
        }
        for (let k = 1; n < cap && Y[k]! <= Y[j]! / 2 + EPS && k < j; k++) {
          const v = best[i * wide + k]! + best[i * wide + ry[j]![k]!]!;
          if (v > n) [n, h] = [v, 2 * k + 3];
        }
        [best[at], how[at]] = [n, h];
        if ((work += (i + j) / 2) > 2e6) {
          work = 0;
          yield;
        }
      }
  }
  /** 표를 만들기에 자리가 너무 많을 때: 토막의 폭이나 높이의 배수에서만, depth번까지 나눈다 */
  private *search(w: number, h: number, depth: number): Generator<void, Seen> {
    const key = `${depth} ${w.toFixed(4)} ${h.toFixed(4)}`;
    const had = this.memo.get(key);
    if (had) return had;
    let top = this.plain(w, h);
    const cap = Math.floor((w * h) / (this.a * this.b) + EPS);
    if (depth && Math.max(w, h) / Math.min(this.a, this.b) <= MOST_ROWS)
      for (const way of ['x', 'y'] as const) {
        const all = way === 'x' ? w : h;
        for (const step of this.free && Math.abs(this.a - this.b) > EPS ? [this.a, this.b] : [this.a])
          for (let at = step; at < all - EPS && top.n < cap; at += step) {
            const rest = all - at;
            const a = yield* way === 'x' ? this.search(at, h, depth - 1) : this.search(w, at, depth - 1);
            const b = yield* way === 'x' ? this.search(rest, h, depth - 1) : this.search(w, rest, depth - 1);
            if (a.n + b.n > top.n) top = { n: a.n + b.n, how: { way, at, a, b, wa: at, wb: rest } };
          }
      }
    if (depth > 1 || this.memo.size % 256 === 0) yield;
    this.memo.set(key, top);
    return top;
  }
  /** 폭이나 길이를 짧게 잘라 k토막이 나오는 가장 짧은 길이(넓힌 것)와 그 배치. 나머지는 긴 토막으로 남는다 */
  *strip(way: 'x' | 'y', k: number): Generator<void, { at: number; nest: Nest }> {
    const all = way === 'x' ? this.W : this.L;
    if (this.best) {
      const l = way === 'x' ? this.X : this.Y;
      const wide = this.Y.length;
      const of = (i: number): number => (way === 'x' ? i * wide + wide - 1 : (this.X.length - 1) * wide + i);
      let [lo, hi] = [0, l.length - 1];
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (this.best[of(mid)]! >= k) hi = mid;
        else lo = mid + 1;
      }
      return { at: l[lo]!, nest: this.drawn(way === 'x' ? lo : this.X.length - 1, way === 'x' ? this.Y.length - 1 : lo) };
    }
    if (all / Math.min(this.a, this.b) > MOST_ROWS) return { at: all, nest: yield* this.whole() };
    const steps = [...new Set([this.a, ...(this.free ? [this.b] : [])])].flatMap((s) => Array.from({ length: Math.floor((all + EPS) / s) }, (_, i) => (i + 1) * s)).sort((p, q) => p - q);
    const see = (v: number): Generator<void, Seen> => (way === 'x' ? this.search(v, this.L, 1) : this.search(this.W, v, 1));
    let [lo, hi] = [0, steps.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((yield* see(steps[mid]!)).n >= k) hi = mid;
      else lo = mid + 1;
    }
    const at = steps[lo] ?? all;
    const seen = lo < steps.length ? yield* see(at) : yield* this.search(this.W, this.L, 2);
    return { at, nest: this.sketch(seen, way === 'x' ? at : this.W, way === 'x' ? this.L : at) };
  }
  *whole(): Generator<void, Nest> {
    return this.best ? this.drawn(this.X.length - 1, this.Y.length - 1) : this.sketch(yield* this.search(this.W, this.L, 2), this.W, this.L);
  }
  private block(x: number, y: number, w: number, h: number, turned: 0 | 1): Block[] {
    const [p, q] = turned ? [this.b, this.a] : [this.a, this.b];
    const [nx, ny] = [Math.floor((w + EPS) / p), Math.floor((h + EPS) / q)];
    return nx && ny ? [{ x, y, nx, ny, w: p - this.kerf, h: q - this.kerf }] : [];
  }
  private put(out: Nest, way: 'x' | 'y', at: number, x: number, y: number, w: number, h: number): void {
    out.cuts.push({ way, at: (way === 'x' ? x : y) + at - this.kerf, from: way === 'x' ? y : x, to: (way === 'x' ? y + h : x + w) - this.kerf });
  }
  private drawn(i0: number, j0: number): Nest {
    const out: Nest = { blocks: [], cuts: [] };
    const [X, Y, wide] = [this.X, this.Y, this.Y.length];
    const go = (i: number, j: number, x: number, y: number, w: number, h: number): void => {
      const s = this.how![i * wide + j]!;
      if (!this.best![i * wide + j]) return;
      if (s < 2) return void pushAll(out.blocks, this.block(x, y, X[i]!, Y[j]!, s as 0 | 1));
      const k = Math.floor((s - 2) / 2);
      const across = s % 2 === 0;
      const l = across ? X : Y;
      const v = l[k]!;
      const left = l[across ? i : j]! - v;
      let r = across ? i : j;
      while (r > 0 && l[r]! > left + EPS) r--;
      this.put(out, across ? 'x' : 'y', v, x, y, w, h);
      if (across) {
        go(k, j, x, y, v, h);
        go(r, j, x + v, y, w - v, h);
      } else {
        go(i, k, x, y, w, v);
        go(i, r, x, y + v, w, h - v);
      }
    };
    go(i0, j0, 0, 0, i0 === X.length - 1 ? this.W : X[i0]!, j0 === wide - 1 ? this.L : Y[j0]!);
    return out;
  }
  private sketch(s: Seen, w: number, h: number): Nest {
    const out: Nest = { blocks: [], cuts: [] };
    const go = (t: Seen, x: number, y: number, tw: number, th: number): void => {
      if (!t.n) return;
      if (typeof t.how === 'number') return void pushAll(out.blocks, this.block(x, y, tw, th, t.how));
      const { way, at, a, b } = t.how;
      this.put(out, way, at, x, y, tw, th);
      go(a, x, y, way === 'x' ? at : tw, way === 'x' ? th : at);
      go(b, way === 'x' ? x + at : x, way === 'x' ? y : y + at, way === 'x' ? tw - at : tw, way === 'x' ? th : th - at);
    };
    go(s, 0, 0, w, h);
    return out;
  }
}
const nesters = new WeakMap<Fit, Nester>();
function* sheetFit(bar: Bar, ask: Rules, none: (what: Lack['what'], by: number | null) => Fit): Generator<void, Fit> {
  const [thick, wide] = bar.size as [number, number];
  const all = flats(ask.piece, ask.grain);
  const [w, l] = [wide - 2 * ask.edge, bar.length - 2 * ask.edge];
  let best: { n: number; s: Slab; own: Nester } | null = null;
  let thin = Infinity;
  /** 모두 대어 보지 못한 방향에서 나올 수도 있는 수 */
  let open = 0;
  for (const s of all) {
    if (s.thick > thick + EPS) {
      thin = Math.min(thin, s.thick - thick);
      continue;
    }
    const own = new Nester(w, l, s.a, s.b, s.free, ask.kerf);
    if (!own.most) continue;
    const n = yield* own.solve();
    if (!own.sure) open = Math.max(open, own.most);
    // 같은 수면 두께를 덜 걷어 내는 쪽
    if (n && (!best || n > best.n || (n === best.n && s.thick > best.s.thick))) best = { n, s, own };
  }
  if (!best) return thin < Infinity && all.every((s) => s.thick > thick + EPS) ? none('thick', thin) : none('plane', null);
  const { n, s, own } = best;
  const fit: Fit = { n, axis: s.axis, len: 0, nest: yield* own.whole(), most: Math.max(n, open), sure: open <= n, lack: null };
  nesters.set(fit, own);
  return fit;
}

// ───────────────────────── 남는 토막 ─────────────────────────

/** 남는 토막: 봉은 길이, 판은 폭 × 길이 */
export interface Left {
  width: number | null;
  length: number;
}
interface Cut {
  left: Left | null;
  /** 남길 만한가 */
  kept: boolean;
  /** 이 배치로 자른 판(봉이면 null) */
  nest: Nest | null;
}
/** 하나에서 k토막만 자를 때 */
export function* cutOf(bar: Bar, fit: Fit, k: number, ask: Pick<BuyAsk, 'kerf' | 'end' | 'edge' | 'keep' | 'hold'>): Generator<void, Cut> {
  if (bar.shape !== 'sheet') {
    const length = bar.length - (ask.hold === undefined ? ask.end : 0) - k * (fit.len + ask.kerf);
    // 물렸던 것까지 한 덩어리로 남는다. 짧은 길이를 정하지 않았으면 물리고도 하나를 더 낼 수 있어야 남긴다
    if (ask.hold !== undefined) return { left: length > EPS ? { width: null, length } : null, kept: length > EPS && length >= (ask.keep ?? ask.hold + fit.len + ask.kerf) - EPS, nest: null };
    return { left: length > EPS ? { width: null, length } : null, kept: length > EPS && length >= (ask.keep ?? fit.len) - EPS, nest: null };
  }
  const own = nesters.get(fit)!;
  if (k >= fit.n) return { left: null, kept: false, nest: fit.nest };
  const [w, l] = [bar.size[1]! - 2 * ask.edge, bar.length - 2 * ask.edge];
  const [x, y] = [yield* own.strip('x', k), yield* own.strip('y', k)];
  const [dx, dy] = [w - x.at, l - y.at];
  const across = dx * l > dy * w;
  const left: Left = across ? { width: dx, length: l } : { width: w, length: dy };
  const [p, q] = [Math.min(left.width!, left.length), Math.max(left.width!, left.length)];
  const [b] = fit.nest!.blocks;
  const { at, nest } = across ? x : y;
  // 남는 토막을 떼어 내는 톱질이 맨 먼저다
  if (p > EPS) nest.cuts.unshift({ way: across ? 'x' : 'y', at: at - ask.kerf, from: 0, to: across ? l : w });
  return { left: p > EPS ? left : null, kept: p > EPS && (ask.keep !== null ? p >= ask.keep - EPS : p >= Math.min(b!.w, b!.h) - EPS && q >= Math.max(b!.w, b!.h) - EPS), nest };
}

// ───────────────────────── 무엇을 몇 개 ─────────────────────────

interface Item {
  n: number;
  price: number;
  volume: number;
}
/** a가 b보다 나은가: 값 → 부피 → 개수. 셈의 끝수는 같은 것으로 본다 */
export const near = (a: number, b: number): boolean => a === b || (Math.abs(a - b) < Infinity && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));
const less = (a: readonly number[], b: readonly number[]): boolean => {
  for (const [i, v] of a.entries()) if (!near(v, b[i]!)) return v < b[i]!;
  return false;
};
/** M토막을 채우는 가장 나은 섞음(품목마다 몇 개). sure가 거짓이면 least가 넘을 수 없는 아래 한계다 */
export function* cover(items: readonly Item[], M: number): Generator<void, { counts: number[]; sure: boolean; least: number }> {
  const counts = items.map(() => 0);
  const use = items.flatMap((x, i) => (x.n > 0 ? [{ i, n: Math.min(x.n, M), price: x.price, volume: x.volume }] : []));
  if (M <= 0 || !use.length) return { counts, sure: true, least: 0 };
  const each = (x: (typeof use)[number]): number[] => [x.price / x.n, x.volume / x.n, 1 / x.n];
  const b = use.reduce((p, q) => (less(each(q), each(p)) ? q : p));
  // 덜 나오면서 싸지 않은 것은 볼 것이 없다
  const list = use.filter((x) => !use.some((y) => y !== x && y.n >= x.n && !less([x.price, x.volume], [y.price, y.volume]) && (less([y.price, y.volume], [x.price, x.volume]) || y.n > x.n || y.i < x.i)));
  if (!list.includes(b)) list.push(b);
  const other = (b.n - 1) * list.reduce((n, x) => Math.max(n, x.n), 0);
  let base = Math.max(0, Math.floor((M - other) / b.n));
  let sure = true;
  if ((M - base * b.n) * list.length > MOST_TABLE) [sure, base] = [false, Math.floor(M / b.n)];
  const T = M - base * b.n;
  const [cost, vol, num, pick] = [new Float64Array(T + 1), new Float64Array(T + 1), new Float64Array(T + 1), new Int32Array(T + 1)];
  /** 값 → 부피 → 개수의 차례로 나은가(수만으로: 이 고리는 토막 수 × 품목의 수만큼 돈다) */
  const over = (p: number, v: number, k: number, m: number): boolean => (near(p, cost[m]!) ? (near(v, vol[m]!) ? k < num[m]! : v < vol[m]!) : p < cost[m]!);
  for (let m = 1; m <= T; m++) {
    [cost[m], vol[m], num[m]] = [Infinity, Infinity, Infinity];
    for (let k = 0; k < list.length; k++) {
      const x = list[k]!;
      const r = m > x.n ? m - x.n : 0;
      const [p, v, n] = [cost[r]! + x.price, vol[r]! + x.volume, num[r]! + 1];
      if (over(p, v, n, m)) [cost[m], vol[m], num[m], pick[m]] = [p, v, n, k];
    }
    if (m % 20_000 === 0) yield;
  }
  counts[b.i] = base;
  for (let m = T; m > 0; m = Math.max(0, m - list[pick[m]!]!.n)) counts[list[pick[m]!]!.i]!++;
  return { counts, sure, least: (M * b.price) / b.n };
}
/** 가진 토막만으로 되면 부피를 가장 적게 쓰는 것을 고른다(하나하나가 있는 수까지) */
function* enough(items: readonly (Item & { count: number })[], N: number): Generator<void, number[]> {
  const counts = items.map(() => 0);
  /** 1 · 2 · 4 …개씩 묶어 있는 수까지 */
  const packs = items.flatMap((x, i) => {
    const out: { i: number; k: number }[] = [];
    let left = x.n ? Math.min(x.count, Math.ceil(N / x.n)) : 0;
    for (let k = 1; left > 0; k *= 2) {
      out.push({ i, k: Math.min(k, left) });
      left -= k;
    }
    return out;
  });
  if (N * packs.length > MOST_TABLE) {
    // 토막 하나에 드는 부피가 작은 것부터
    let left = N;
    for (const i of items.map((_, i) => i).filter((i) => items[i]!.n).sort((p, q) => items[p]!.volume / items[p]!.n - items[q]!.volume / items[q]!.n)) {
      counts[i] = Math.min(items[i]!.count, Math.ceil(left / items[i]!.n));
      left = Math.max(0, left - counts[i]! * items[i]!.n);
    }
    return counts;
  }
  const vol = new Float64Array(N + 1).fill(Infinity);
  const num = new Float64Array(N + 1);
  vol[0] = 0;
  const took = packs.map(() => new Uint8Array(N + 1));
  for (const [p, { i, k }] of packs.entries()) {
    const [n, v] = [items[i]!.n * k, items[i]!.volume * k];
    for (let m = N; m > 0; m--) {
      const r = Math.max(0, m - n);
      if (vol[r]! < Infinity && less([vol[r]! + v, num[r]! + k], [vol[m]!, num[m]!])) [vol[m], num[m], took[p]![m]] = [vol[r]! + v, num[r]! + k, 1];
    }
    yield;
  }
  for (let p = packs.length - 1, m = N; p >= 0 && m > 0; p--) {
    if (!took[p]![m]) continue;
    counts[packs[p]!.i]! += packs[p]!.k;
    m = Math.max(0, m - items[packs[p]!.i]!.n * packs[p]!.k);
  }
  return counts;
}

/** 자르는 한 줄: 같은 소재 bars개를 하나에 cut토막씩 */
export interface Use extends Cut {
  of: 'have' | 'shop';
  i: number;
  bars: number;
  cut: number;
}
export interface Plan {
  uses: Use[];
  /** 살 것마다의 수 */
  buy: number[];
  /** 사는 값. 값을 모르는 것을 사면 null */
  price: number | null;
  /** 쓰는 소재 · 남길 토막의 부피와, 버리는 부피(톱밥 · 끝 · 자투리 · 토막보다 굵은 만큼) */
  used: number;
  kept: number;
  waste: number;
}
export interface Buy {
  shop: Fit[];
  have: Fit[];
  /** 가진 토막에서 나오는 수(쓰는 것만) */
  own: number;
  /** 가장 나은 섞음. 살 수 있는 것에서 토막이 나오지 않으면 null */
  best: Plan | null;
  /** 가진 토막 뒤에 그것만 살 때 */
  alone: (Plan | null)[];
  /** 값으로 골랐나(아니면 부피가 적은 것으로) */
  byPrice: boolean;
  /** best가 모두 대어 본 답인가. 아니면 least = 이보다 쌀 수는 없는 값 */
  sure: boolean;
  least: number;
}
export function* buyOf(ask: BuyAsk): Generator<void, Buy> {
  const fits = new Map<string, Fit>();
  const fit = function* (bar: Bar): Generator<void, Fit> {
    const key = JSON.stringify([bar.shape, bar.size, bar.length]);
    let f = fits.get(key);
    if (!f) fits.set(key, (f = yield* fitOf(bar, ask)));
    return f;
  };
  const [shop, have]: [Fit[], Fit[]] = [[], []];
  for (const x of ask.shop) shop.push(yield* fit(x.bar));
  for (const x of ask.have) have.push(yield* fit(x.bar));
  const N = ask.count;
  const mine = ask.have.map((x, i) => ({ n: have[i]!.n, price: 0, volume: volumeOf(x.bar), count: x.count }));
  const all = mine.reduce((n, x) => n + x.n * x.count, 0);
  const picked = all >= N ? yield* enough(mine, N) : mine.map((x) => (x.n ? x.count : 0));
  const own = picked.reduce((n, c, i) => n + c * mine[i]!.n, 0);
  const M = Math.max(0, N - own);
  const byPrice = ask.shop.some((x, i) => shop[i]!.n > 0 && x.price !== null);
  const items = ask.shop.map((x, i): Item => ({ n: byPrice && x.price === null ? 0 : shop[i]!.n, price: byPrice ? (x.price ?? 0) : 0, volume: volumeOf(x.bar) }));

  const plan = function* (buy: number[]): Generator<void, Plan> {
    const uses: Use[] = [];
    const rows = [...picked.map((bars, i) => ({ of: 'have' as const, i, bars, bar: ask.have[i]!.bar, fit: have[i]! })), ...buy.map((bars, i) => ({ of: 'shop' as const, i, bars, bar: ask.shop[i]!.bar, fit: shop[i]! }))].filter((x) => x.bars > 0);
    let spare = rows.reduce((n, x) => n + x.bars * x.fit.n, 0) - N;
    const area = (bar: Bar, l: Left | null): number => (!l ? 0 : l.width === null ? areaOf(bar.shape, bar.size) * l.length : bar.size[0]! * l.width * l.length);
    // 남는 토막은 한 자리에 모은다: 남길 수 있는 가장 큰 토막이 되는 소재에서 덜 자른다
    let last: { row: (typeof rows)[number]; cut: number } | null = null;
    if (spare > 0) {
      let most = -1;
      for (const row of rows) {
        if (spare >= row.fit.n) continue;
        const c = yield* cutOf(row.bar, row.fit, row.fit.n - spare, ask);
        const v = c.kept ? area(row.bar, c.left) : 0;
        if (v > most) [most, last] = [v, { row, cut: row.fit.n - spare }];
      }
      if (last) spare = 0;
    }
    let [used, kept] = [0, 0];
    for (const row of rows) {
      used += row.bars * volumeOf(row.bar);
      for (const [bars, cut] of last?.row === row ? [[row.bars - 1, row.fit.n], [1, last.cut]] as const : [[row.bars, row.fit.n]] as const) {
        if (!bars) continue;
        const c = yield* cutOf(row.bar, row.fit, cut, ask);
        if (c.kept) kept += bars * area(row.bar, c.left);
        uses.push({ of: row.of, i: row.i, bars, cut, ...c });
      }
    }
    return { uses, buy, price: buy.some((c, i) => c && ask.shop[i]!.price === null) ? null : buy.reduce((n, c, i) => n + (c ? c * ask.shop[i]!.price! : 0), 0), used, kept, waste: used - kept - N * pieceVolume(ask.piece) };
  };
  const can = M === 0 || items.some((x) => x.n > 0);
  const mix = yield* cover(items, M);
  const alone: (Plan | null)[] = [];
  for (const [i, f] of shop.entries()) alone.push(f.n && M ? yield* plan(shop.map((_, k) => (k === i ? Math.ceil(M / f.n) : 0))) : null);
  return { shop, have, own: Math.min(own, N), best: can ? yield* plan(mix.counts) : null, alone, byPrice, sure: mix.sure, least: mix.least };
}
