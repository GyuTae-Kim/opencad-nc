/**
 * 643차: 크기가 다른 부품을 한 봉에 섞어 자르기(순수 셈 — 화면은 src/app/mix-ui.ts). 봉 하나에 어느 부품을 몇 토막씩 넣을지와, 무엇을 몇 개 사야 가장 싼지 함께 고른다. 길이는 모두 mm다.
 *
 * - **봉 하나**: 토막의 길이마다 톱날 하나를 더한 것의 합이 (봉의 길이 − 못 쓰는 끝 + 톱날)을 넘지 않는 섞음이 모두 된다(src/buy.ts fitOf와 같은 식). 굵기가 맞지 않는 부품은 그 봉에 들지 않는다.
 * - **모두 대어 보기**: 남은 개수들의 모든 짝(부품마다 0 ~ N의 곱)에서 가장 싼 답을 표로 만든다. 봉에 더 넣을 수 없을 때까지 채운 섞음만 보면 된다: 덜 채운 것은 채운 것에서 남는 토막을 빼면 된다.
 *   가진 토막은 하나하나 한 번씩만 쓰는 층으로 얹는다. 그래서 이 답은 가장 싼 답이다.
 * - **표가 너무 크면**(MOST): 섞음을 나눠 쓰는 것까지 허락한 답(선형 계획)을 풀어 정수만큼 쓰고, 남은 것을 다시 푼다. 나눠 쓴 답은 정수로 쓴 답보다 비쌀 수 없으므로 아래 한계가 되고, 찾은 답이 그 한계와 같으면 가장 싼 답이다. 다르면 그렇게 말한다.
 *
 * 일의 양: 표는 짝의 수 × 섞음의 수(MOST까지), 선형 계획은 (부품의 수)³ × 되풀이(ROUNDS까지) + 섞음 찾기(NODES까지).
 */
import { fitOf, near, pieceVolume, volumeOf, type Bar, type Fit, type Piece } from './buy';

export interface MixPart {
  piece: Piece;
  /** src/buy.ts BuyAsk.grain */
  grain: number | null;
  count: number;
}
/** 판은 넣지 않는다(부르는 쪽이 뺀다) */
export interface MixAsk {
  parts: readonly MixPart[];
  kerf: number;
  end: number;
  keep: number | null;
  shop: readonly { bar: Bar; price: number | null }[];
  have: readonly { bar: Bar; count: number }[];
}
/** 자르는 한 줄: 같은 소재 bars개를 하나에 cut[부품]토막씩 */
export interface MixUse {
  of: 'have' | 'shop';
  i: number;
  bars: number;
  cut: number[];
  left: number;
  kept: boolean;
}
export interface Mix {
  /** 소재마다 부품마다의 답(들어가지 않으면 n = 0과 까닭) */
  shop: Fit[][];
  have: Fit[][];
  /** 답이 없으면 null: lost = 어느 소재에서도 나지 않는 부품 */
  uses: MixUse[] | null;
  lost: number[];
  buy: number[];
  price: number | null;
  byPrice: boolean;
  used: number;
  kept: number;
  waste: number;
  /** 가장 싼 답임을 안다. 아니면 least = 이보다 쌀 수는 없는 값(byPrice가 아니면 부피) */
  sure: boolean;
  least: number;
}

const EPS = 1e-6;
/** 표에서 견주는 수와, 봉 하나에서 세는 섞음의 수 */
const MOST = 3e7;
const PATTERNS = 20_000;
const ROUNDS = 400;
const NODES = 200_000;

/** 살 수 있는 것이나 가진 것 한 가지 */
interface Stick {
  of: 'have' | 'shop';
  i: number;
  /** 부품마다의 길이(톱날을 더한 것. 들지 않으면 Infinity)와 봉의 길이 */
  w: number[];
  room: number;
  cost: number;
  vol: number;
}
/** 더 넣을 수 없을 때까지 채운 섞음 모두. most = 부품마다 넣을 수 있는 가장 많은 수. 너무 많으면 null */
function fills({ w, room }: Stick, most: readonly number[]): number[][] | null {
  const out: number[][] = [];
  const q = most.map(() => 0);
  let ok = true;
  const go = (j: number, left: number): void => {
    if (!ok) return;
    if (j === q.length) {
      if (q.some((n) => n) && !q.some((n, k) => n < most[k]! && w[k]! <= left + EPS)) {
        out.push([...q]);
        ok = out.length <= PATTERNS;
      }
      return;
    }
    const top = Math.min(most[j]!, w[j]! < Infinity ? Math.floor((left + EPS) / w[j]!) : 0);
    // 마지막 부품은 되는 만큼 채운다
    for (let n = top; n >= (j === q.length - 1 ? top : 0); n--) {
      q[j] = n;
      go(j + 1, left - (n ? n * w[j]! : 0));
    }
    q[j] = 0;
  };
  go(0, room);
  return ok ? out : null;
}
/** 값 → 부피 → 개수의 차례로 작은가 */
const less = (c: number, v: number, n: number, c0: number, v0: number, n0: number): boolean => (near(c, c0) ? (near(v, v0) ? n < n0 : v < v0) : c < c0);
type Pick = { stick: Stick; q: number[]; bars: number };
type Table = { picks: Pick[] | null };

/** 모두 대어 보기. own = 가진 봉을 하나하나 편 것. 표가 너무 크면 null, 답이 없으면 picks가 null */
function* exact(need: readonly number[], shop: readonly Stick[], own: readonly Stick[], limit: number): Generator<void, Table | null> {
  const m = need.length;
  const size = need.reduce((n, v) => n * (v + 1), 1);
  if (size * (own.length + 4) > limit) return null;
  const kinds = new Map<Stick, number[][]>();
  let work = 0;
  for (const s of [...shop, ...new Set(own)]) {
    const l = fills(s, need);
    if (!l) return null;
    kinds.set(s, l);
  }
  for (const s of [...shop, ...own]) work += kinds.get(s)!.length * size;
  if (work > limit) return null;
  const step = need.map((_, j) => need.slice(0, j).reduce((n, v) => n * (v + 1), 1));
  let [cost, vol, num] = [new Float64Array(size).fill(Infinity), new Float64Array(size).fill(Infinity), new Float64Array(size).fill(Infinity)];
  [cost[0], vol[0], num[0]] = [0, 0, 0];
  const cols = shop.flatMap((s) => kinds.get(s)!.map((q) => ({ s, q })));
  const from = new Int32Array(size).fill(-1);
  const r = need.map(() => 0);
  const digits = (at: number): void => {
    for (let j = m - 1; j >= 0; j--) {
      r[j] = Math.floor(at / step[j]!);
      at -= r[j]! * step[j]!;
    }
  };
  /** r에서 q를 뺀 짝의 번호(아무것도 빠지지 않으면 -1) */
  const after = (q: readonly number[]): number => {
    let at = 0;
    let cut = false;
    for (let j = 0; j < m; j++) {
      const n = q[j]! < r[j]! ? r[j]! - q[j]! : 0;
      if (n < r[j]!) cut = true;
      at += n * step[j]!;
    }
    return cut ? at : -1;
  };
  let done = 0;
  for (let at = 1; at < size; at++) {
    digits(at);
    for (let k = 0; k < cols.length; k++) {
      const { s, q } = cols[k]!;
      const b = after(q);
      if (b < 0 || cost[b] === Infinity) continue;
      const [c, v, n] = [cost[b]! + s.cost, vol[b]! + s.vol, num[b]! + 1];
      if (less(c, v, n, cost[at]!, vol[at]!, num[at]!)) [cost[at], vol[at], num[at], from[at]] = [c, v, n, k];
    }
    if ((done += cols.length) > 2e5) {
      done = 0;
      yield;
    }
  }
  const took: Int32Array[] = [];
  for (const s of own) {
    const list = kinds.get(s)!;
    const [c, v, n, t] = [cost.slice(), vol.slice(), num.slice(), new Int32Array(size).fill(-1)];
    for (let at = 1; at < size; at++) {
      digits(at);
      for (let k = 0; k < list.length; k++) {
        const b = after(list[k]!);
        if (b < 0 || cost[b] === Infinity) continue;
        const [w, x] = [vol[b]! + s.vol, num[b]! + 1];
        if (less(cost[b]!, w, x, c[at]!, v[at]!, n[at]!)) [c[at], v[at], n[at], t[at]] = [cost[b]!, w, x, k];
      }
    }
    [cost, vol, num] = [c, v, n];
    took.push(t);
    yield;
  }
  let at = size - 1;
  if (cost[at] === Infinity) return { picks: null };
  const picks: Pick[] = [];
  for (let k = own.length - 1; k >= 0; k--) {
    const t = took[k]![at]!;
    if (t < 0) continue;
    digits(at);
    const q = kinds.get(own[k]!)![t]!;
    at = after(q);
    picks.push({ stick: own[k]!, q, bars: 1 });
  }
  while (at) {
    digits(at);
    const { s, q } = cols[from[at]!]!;
    at = after(q);
    picks.push({ stick: s, q, bars: 1 });
  }
  return { picks };
}

/** 값 y로 가장 값진 섞음 하나와, 그보다 값질 수 없는 위 한계 */
function richest({ w, room }: Stick, y: readonly number[], most: readonly number[]): { q: number[]; value: number; bound: number } {
  const order = w.map((_, j) => j).filter((j) => y[j]! > 1e-12 && w[j]! <= room + EPS && most[j]! > 0).sort((a, b) => y[b]! / w[b]! - y[a]! / w[a]!);
  const best = { q: w.map(() => 0), value: 0, bound: 0 };
  const q = w.map(() => 0);
  let nodes = 0;
  const go = (k: number, left: number, value: number): void => {
    if (value > best.value + 1e-12) [best.value, best.q] = [value, [...q]];
    const j = order[k];
    if (j === undefined || nodes > NODES || value + (left + EPS) * (y[j]! / w[j]!) <= best.value + 1e-12) return;
    nodes++;
    for (let n = Math.min(most[j]!, Math.floor((left + EPS) / w[j]!)); n >= 0; n--) {
      q[j] = n;
      go(k + 1, left - n * w[j]!, value + n * y[j]!);
    }
    q[j] = 0;
  };
  go(0, room, 0);
  best.bound = nodes > NODES ? Math.max(best.value, (room + EPS) * (y[order[0]!]! / w[order[0]!]!)) : best.value;
  return best;
}
/** B x = b (작은 정사각 행렬). 풀리지 않으면 null */
function solve(B: readonly (readonly number[])[], b: readonly number[]): number[] | null {
  const n = b.length;
  const a = B.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(a[i]![c]!) > Math.abs(a[p]![c]!)) p = i;
    if (Math.abs(a[p]![c]!) < 1e-11) return null;
    [a[c], a[p]] = [a[p]!, a[c]!];
    for (let i = 0; i < n; i++) {
      const f = i === c ? 0 : a[i]![c]! / a[c]![c]!;
      if (f) for (let k = c; k <= n; k++) a[i]![k]! -= f * a[c]![k]!;
    }
  }
  return a.map((r, i) => r[n]! / r[i]!);
}
/** 나눠 쓰는 것까지 허락한 가장 싼 답과, 그 값(부품 하나의 값 y). 어느 부품이 나지 않으면 null */
function* relaxed(need: readonly number[], shop: readonly Stick[]): Generator<void, { cols: { s: Stick | null; q: number[] }[]; x: number[]; y: number[] } | null> {
  const m = need.length;
  const cols: { s: Stick | null; q: number[] }[] = [];
  for (let j = 0; j < m; j++) {
    let best: { s: Stick; n: number } | null = null;
    for (const s of shop) {
      const n = s.w[j]! < Infinity ? Math.min(Math.max(1, need[j]!), Math.floor((s.room + EPS) / s.w[j]!)) : 0;
      if (n && (!best || s.cost / n < best.s.cost / best.n)) best = { s, n };
    }
    if (!best) return null;
    cols.push({ s: best.s, q: need.map((_, k) => (k === j ? best!.n : 0)) });
  }
  let [x, y]: [number[], number[]] = [[], []];
  for (let round = 0; round < ROUNDS; round++) {
    const rows = need.map((_, i) => cols.map((c) => c.q[i]!));
    const [nx, ny] = [solve(rows, need), solve(cols.map((c) => c.q), cols.map((c) => c.s?.cost ?? 0))];
    if (!nx || !ny) break;
    [x, y] = [nx, ny];
    let add: { s: Stick | null; q: number[] } | null = null;
    let gain = 1e-9;
    // 남는 것을 버리는 칸: 부품의 값이 음수면 덜 맞추는 것이 싸다
    y.forEach((v, j) => {
      if (-v > gain) [gain, add] = [-v, { s: null, q: need.map((_, k) => (k === j ? -1 : 0)) }];
    });
    if (!add)
      for (const s of shop) {
        const r = richest(s, y, need);
        if (r.value - s.cost > gain * Math.max(1, s.cost)) [gain, add] = [(r.value - s.cost) / Math.max(1, s.cost), { s, q: r.q }];
      }
    if (!add) break;
    const d = solve(rows, (add as { q: number[] }).q);
    if (!d) break;
    let [out, least] = [-1, Infinity];
    d.forEach((v, k) => {
      if (v > 1e-10 && x[k]! / v < least - 1e-12) [out, least] = [k, x[k]! / v];
    });
    if (out < 0) break;
    cols[out] = add;
    if (round % 8 === 7) yield;
  }
  return x.length ? { cols, x, y } : null;
}
/** 값들이 모두 되풀이하는 가장 큰 눈금(1/100까지). 없으면 0 */
function grid(costs: readonly number[]): number {
  const l = costs.map((c) => Math.round(c * 100));
  if (l.some((v, i) => Math.abs(v - costs[i]! * 100) > 1e-6 * Math.max(1, v) || v < 1 || v > 1e13)) return 0;
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  return l.length ? l.reduce((a, b) => gcd(a, b)) / 100 : 0;
}
/** 표가 너무 클 때 */
function* rough(need: readonly number[], shop: readonly Stick[], own: readonly Stick[], limit: number): Generator<void, { picks: Pick[] | null; least: number }> {
  const picks: Pick[] = [];
  let left = [...need];
  const all = yield* relaxed(need, shop);
  const y = (all?.y ?? need.map(() => 0)).map((v) => Math.max(0, v));
  // 나눠 쓴 답의 값은 정수로 쓴 답의 아래 한계다. 가진 봉은 저마다 가장 값지게 써도 그만큼만 던다
  const over = shop.reduce((n, s) => Math.max(n, s.cost > 0 ? richest(s, y, need).bound / s.cost : 0), 1);
  const saved = [...new Set(own)].reduce((n, s) => n + own.filter((o) => o === s).length * richest(s, y, need).bound, 0);
  let least = Math.max(0, (y.reduce((n, v, j) => n + v * need[j]!, 0) - saved) / over);
  // 값이 0인 소재가 있으면 한계를 말하지 못한다
  if (shop.some((s) => s.cost <= 0 && richest(s, y, need).bound > 0)) least = 0;
  const g = grid(shop.map((s) => s.cost));
  if (g) least = Math.ceil(least / g - 1e-6) * g;
  // 가진 봉부터 값지게(살 수 있는 데가 없는 부품이면 긴 것부터)
  for (const s of own) {
    const v = y.some((n) => n > 0) ? y : s.w.map((n) => (n < Infinity ? n : 0));
    const { q } = richest(s, v, left);
    if (!q.some((n) => n)) continue;
    picks.push({ stick: s, q, bars: 1 });
    left = left.map((n, j) => n - q[j]!);
  }
  for (let turn = 0; turn < 60 && left.some((n) => n); turn++) {
    const at = left.flatMap((n, j) => (n ? [j] : []));
    const part = (s: Stick): Stick => ({ ...s, w: at.map((j) => s.w[j]!) });
    const back = new Map(shop.map((s) => [part(s), s]));
    const some = at.map((j) => left[j]!);
    const wide = (q: readonly number[]): number[] => left.map((_, j) => (at.includes(j) ? q[at.indexOf(j)]! : 0));
    const small = yield* exact(some, [...back.keys()], [], limit);
    if (small) {
      if (!small.picks) return { picks: null, least };
      for (const p of small.picks) picks.push({ stick: back.get(p.stick)!, q: wide(p.q), bars: p.bars });
      return { picks, least };
    }
    const r = yield* relaxed(some, [...back.keys()]);
    if (!r) return { picks: null, least };
    const whole = r.cols.map((c, k) => (c.s ? Math.floor(r.x[k]! + 1e-7) : 0));
    // 정수가 하나도 없으면 가장 많이 쓴 섞음을 하나 쓴다
    if (!whole.some((n) => n)) {
      let top = -1;
      r.cols.forEach((c, k) => {
        if (c.s && (top < 0 || r.x[k]! > r.x[top]!)) top = k;
      });
      whole[top] = 1;
    }
    for (const [k, bars] of whole.entries()) {
      if (!bars) continue;
      const q = wide(r.cols[k]!.q);
      picks.push({ stick: back.get(r.cols[k]!.s!)!, q, bars });
      left = left.map((n, j) => Math.max(0, n - bars * q[j]!));
    }
    yield;
  }
  return { picks: left.some((n) => n) ? null : picks, least };
}

/** limit = 모두 대어 볼 표의 크기(시험이 작게 준다) */
export function* mixOf(ask: MixAsk, limit = MOST): Generator<void, Mix> {
  const { parts, kerf, end } = ask;
  const fits = function* (bar: Bar): Generator<void, Fit[]> {
    const out: Fit[] = [];
    for (const p of parts) out.push(yield* fitOf(bar, { piece: p.piece, grain: p.grain, kerf, end, edge: 0 }));
    return out;
  };
  const [shop, have]: [Fit[][], Fit[][]] = [[], []];
  for (const x of ask.shop) shop.push(yield* fits(x.bar));
  for (const x of ask.have) have.push(yield* fits(x.bar));
  const byPrice = ask.shop.some((x, i) => x.price !== null && shop[i]!.some((f) => f.n));
  const stick = (of: 'have' | 'shop', i: number, bar: Bar, cost: number): Stick => ({ of, i, w: (of === 'shop' ? shop : have)[i]!.map((f) => (f.n ? f.len + kerf : Infinity)), room: bar.length - end + kerf, cost, vol: volumeOf(bar) });
  const need = parts.map((p) => p.count);
  const buys = ask.shop.flatMap((x, i) => (shop[i]!.some((f) => f.n) && !(byPrice && x.price === null) ? [stick('shop', i, x.bar, byPrice ? x.price! : volumeOf(x.bar))] : []));
  const total = need.reduce((a, b) => a + b, 0);
  // 가진 봉은 큰 것부터 하나하나 편다(모두 쓸 수 있는 수까지)
  const own = ask.have
    .flatMap((x, i) => (have[i]!.some((f) => f.n) ? [{ s: stick('have', i, x.bar, 0), n: Math.min(x.count, total) }] : []))
    .sort((a, b) => b.s.vol - a.s.vol)
    .flatMap(({ s, n }) => Array.from({ length: n }, () => s));
  const lost = parts.flatMap((_, j) => (![...shop, ...have].some((l) => l[j]!.n) ? [j] : []));
  const none: Mix = { shop, have, uses: null, lost, buy: ask.shop.map(() => 0), price: null, byPrice, used: 0, kept: 0, waste: 0, sure: true, least: 0 };
  if (lost.length) return none;
  let sure = true;
  let least = 0;
  let got: Pick[] | null;
  const table = yield* exact(need, buys, own, limit);
  if (table) got = table.picks;
  else {
    const r = yield* rough(need, buys, own, limit);
    [got, least] = [r.picks, r.least];
    sure = !!got && near(got.reduce((n, p) => n + p.bars * p.stick.cost, 0), least);
  }
  if (!got) return { ...none, sure };

  // ── 같은 줄끼리 묶고, 넘치는 토막을 뺀다 ──
  const rows: { stick: Stick; cut: number[]; bars: number }[] = [];
  const put = (s: Stick, cut: number[], bars: number): void => {
    const had = rows.find((r) => r.stick === s && r.cut.every((n, j) => n === cut[j]));
    if (had) had.bars += bars;
    else rows.push({ stick: s, cut, bars });
  };
  for (const p of got) put(p.stick, [...p.q], p.bars);
  const long = (s: Stick, cut: readonly number[]): number => cut.reduce((n, k, j) => n + (k ? k * s.w[j]! : 0), 0);
  // 넘친 것은 빼면 가장 긴 토막이 남는 봉 하나에서 뺀다
  for (;;) {
    const spare = need.map((n, j) => rows.reduce((v, r) => v + r.bars * r.cut[j]!, 0) - n);
    let best: { at: number; cut: number[]; left: number } | null = null;
    for (const [at, r] of rows.entries()) {
      const cut = r.cut.map((n, j) => n - Math.min(n, Math.max(0, spare[j]!)));
      const left = r.stick.room - long(r.stick, cut);
      if (cut.some((n, j) => n < r.cut[j]!) && (!best || left > best.left)) best = { at, cut, left };
    }
    if (!best) break;
    const r = rows[best.at]!;
    if (--r.bars === 0) rows.splice(best.at, 1);
    if (best.cut.some((n) => n)) put(r.stick, best.cut, 1);
  }
  const buy = ask.shop.map((_, i) => rows.reduce((n, r) => n + (r.stick.of === 'shop' && r.stick.i === i ? r.bars : 0), 0));
  let [used, kept] = [0, 0];
  const uses = rows
    .sort((a, b) => (a.stick.of === b.stick.of ? a.stick.i - b.stick.i || b.bars - a.bars : a.stick.of === 'have' ? -1 : 1))
    .map(({ stick: s, cut, bars }): MixUse => {
      const left = s.room - kerf - long(s, cut);
      // 이 부품들 가운데 하나도 더 낼 수 없으면 버린다
      const short = s.w.reduce((n, v) => Math.min(n, v), Infinity) - kerf;
      const keep = left > EPS && left >= (ask.keep ?? short) - EPS;
      const bar = (s.of === 'shop' ? ask.shop : ask.have)[s.i]!.bar;
      used += bars * s.vol;
      if (keep) kept += (bars * s.vol * left) / bar.length;
      return { of: s.of, i: s.i, bars, cut, left: Math.max(0, left), kept: keep };
    });
  return { ...none, uses, buy, price: buy.some((n, i) => n && ask.shop[i]!.price === null) ? null : buy.reduce((n, c, i) => n + (c ? c * ask.shop[i]!.price! : 0), 0), used, kept, waste: used - kept - parts.reduce((n, p) => n + p.count * pieceVolume(p.piece), 0), sure, least };
}
