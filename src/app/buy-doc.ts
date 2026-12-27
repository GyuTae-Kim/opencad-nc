/**
 * 642차: 소재 고르기의 넣은 값 → 셈의 물음(src/buy.ts BuyAsk), 붙여 넣은 표의 글 → 소재의 줄. 순수 함수다(화면은 buy-ui.ts, 프로그램이 깎는 범위는 span.ts).
 *
 * - 길이는 모두 mm로 기억하고 셈한다. 화면에는 문서의 단위로 보인다.
 * - 붙여 넣은 표는 한 줄에 소재 하나다: 꼴 · 크기 · 길이 · 값 · 이름. 읽지 못한 줄은 버리지 않고 까닭과 함께 돌려준다. 단위를 적지 않은 수는 문서의 단위다.
 */
import type { Bar, BarShape, BuyAsk, PartShape, Piece } from '../buy';
import { BAR_SIZES } from '../buy';
import { INCH } from './span';

// ───────────────────────── 넣은 값 ─────────────────────────

/** 살 수 있는 소재 한 줄. price = by의 값(하나 · 1 kg · 1 lb) */
export interface StockRow {
  name: string;
  shape: BarShape;
  size: (number | null)[];
  length: number | null;
  price: number | null;
  by: 'piece' | 'kg' | 'lb';
}
export interface HaveRow extends Omit<StockRow, 'price' | 'by'> {
  count: number | null;
}
/** 톱과 봉에 딸린 것(어느 부품에나) */
export interface SawValues {
  kerf: number | null;
  end: number | null;
  edge: number | null;
  keep: number | null;
}
export interface PartValues {
  shape: PartShape;
  /** 넣은 크기가 부품의 것인가(여유를 더함), 여유까지 든 소재의 것인가 */
  basis: 'part' | 'blank';
  size: (number | null)[];
  /** 네모: 옆면마다 · 윗면 · 아랫면. 둥근 것: 바깥면(반지름에) · 끝면마다. 육각: 끝면마다 */
  side: number | null;
  top: number | null;
  bottom: number | null;
  /** 물려서 버리는 몫: 네모는 두께(Z), 둥근 것과 육각은 길이. 토막마다 */
  hold: number | null;
  grain: number | null;
  count: number | null;
  spare: number | null;
}
export const PART_SIZES: Record<PartShape, number> = { box: 3, round: 2, hex: 2 };

/** 여유와 물리는 몫까지 더한 토막. 크기를 다 넣지 않았으면 null */
export function pieceOf(v: PartValues): Piece | null {
  const size = v.size.slice(0, PART_SIZES[v.shape]);
  if (size.length < PART_SIZES[v.shape] || size.some((x) => x === null)) return null;
  const [a, b, c] = size as number[];
  if (v.basis === 'blank') return { shape: v.shape, size: size as number[] };
  const [side, top, bottom, hold] = [v.side ?? 0, v.top ?? 0, v.bottom ?? 0, v.hold ?? 0];
  if (v.shape === 'box') return { shape: 'box', size: [a! + 2 * side, b! + 2 * side, c! + top + bottom + hold] };
  // 육각은 맞변을 깎지 않고 그대로 쓴다
  return { shape: v.shape, size: [a! + (v.shape === 'round' ? 2 * side : 0), b! + 2 * top + hold] };
}
export const barOf = (r: Pick<StockRow, 'shape' | 'size' | 'length'>): Bar | null => {
  const size = r.size.slice(0, BAR_SIZES[r.shape]);
  return r.length === null || size.length < BAR_SIZES[r.shape] || size.some((x) => x === null) ? null : { shape: r.shape, size: size as number[], length: r.length };
};
/** 1 lb(정의) */
const LB = 0.45359237;
/** 소재 하나의 값. 무게의 값인데 비중을 모르면 null */
export const priceOf = (r: StockRow, volume: number, density: number | null): number | null => (r.price === null ? null : r.by === 'piece' ? r.price : density === null ? null : ((volume * density) / 1e6) * (r.by === 'lb' ? 1 / LB : 1) * r.price);
/** mm³ → kg */
export const kilos = (volume: number, density: number): number => (volume * density) / 1e6;
export const pounds = (kg: number): number => kg / LB;

/** 셈의 물음. shop · have의 번호는 표의 줄 번호로 되돌린다 */
export function askOf(v: PartValues, saw: SawValues, shop: readonly StockRow[], have: readonly HaveRow[], density: number | null, volume: (b: Bar) => number): { ask: BuyAsk; shop: number[]; have: number[] } | null {
  const piece = pieceOf(v);
  if (!piece || !v.count || saw.kerf === null) return null;
  const rows = shop.flatMap((r, i) => ((bar) => (bar ? [{ i, bar, price: priceOf(r, volume(bar), density) }] : []))(barOf(r)));
  const own = have.flatMap((r, i) => ((bar) => (bar && r.count ? [{ i, bar, count: r.count }] : []))(barOf(r)));
  return {
    ask: { piece, grain: v.grain === null ? null : v.shape === 'box' ? v.grain : 0, count: v.count + (v.spare ?? 0), kerf: saw.kerf, end: saw.end ?? 0, edge: saw.edge ?? 0, keep: saw.keep, shop: rows.map(({ bar, price }) => ({ bar, price })), have: own.map(({ bar, count }) => ({ bar, count })) },
    shop: rows.map((x) => x.i),
    have: own.map((x) => x.i),
  };
}

// ───────────────────────── 붙여 넣은 표 ─────────────────────────

/** 꼴의 이름: 다섯 화면 언어와 흔한 카탈로그의 말. 앞의 것부터 본다(「각봉」이 「봉」보다, 「육각」이 「각」보다 먼저) */
const SHAPE_WORDS: readonly (readonly [BarShape, RegExp])[] = [
  ['hex', /육각 ?봉?|六角棒?|\bhex(?:agon(?:al)?)?(?: ?bar)?\b|\bsechskant\w*/i],
  ['sheet', /판재|철판|강판|板材|钢板|鋼板|\bplates?\b|\bsheets?\b|\bplatten?\b|\bbleche?\b|(?:^| )[판板](?= |$)/i],
  ['flat', /각재|각봉|평철|사각 ?봉?|角材|角棒|平鋼|方钢|扁钢|方棒|\b(?:flat|square)(?: ?bar)?\b|\bflach\w*|\bvierkant\w*/i],
  ['round', /둥근 ?봉|환봉|원형 ?봉?|丸棒|圆棒|\bround(?: ?bar)?\b|\brod\b|\brund\w*|(?:^| )[봉棒](?= |$)/i],
];
/** 수 하나와 단위. 1 1/2 · 1-1/2 · 15/16은 분수다: 정수와 분수 사이에는 빈칸이나 -가 있어야 한다(붙은 「15/16」은 15와 16분의 …가 아니라 16분의 15) */
const NUMBER = /^[øØΦφ⌀tT]?(?:(\d{1,6})[ -](\d{1,4})\/(\d{1,4})|(\d{1,4})\/(\d{1,4})|([\d.,]{1,20})) ?(mm|cm|m|inch|in|ft|t|"|″|'|′)?$/i;
/** 크기라고 스스로 말하는 글: 지름 표시 · 단위 · × */
const TELLS = /[øØΦφ⌀×*"″]|\d ?(?:mm|cm|in|inch|ft|t)\b|\d ?x ?\d/i;
const UNIT: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: INCH, inch: INCH, '"': INCH, '″': INCH, ft: 12 * INCH, "'": 12 * INCH, '′': 12 * INCH };
/** 「3,000.5」. comma = 소수점이 쉼표인 화면 언어(독일어)인가. 읽을 수 없으면 null */
export function plainNumber(t: string, comma: boolean): number | null {
  const [group, point] = comma ? ['.', ','] : [',', '.'];
  const [whole, part, ...more] = t.split(point);
  if (more.length || !/\d/.test(t)) return null;
  const groups = whole!.split(group);
  if (part !== undefined && !/^\d*$/.test(part)) return null;
  // 셋씩 묶은 것만 묶음 표시로 본다
  if (groups.length > 1 && !(/^\d{1,3}$/.test(groups[0]!) && groups.slice(1).every((x) => /^\d{3}$/.test(x)))) return null;
  if (!groups.every((x) => /^\d*$/.test(x))) return null;
  const v = Number(`${groups.join('') || '0'}.${part || '0'}`);
  return Number.isFinite(v) ? v : null;
}
/** 길이 하나를 mm로. unit = 적지 않았을 때의 단위 */
function lengthIn(t: string, unit: number, comma: boolean): number | null {
  const m = NUMBER.exec(t.trim());
  if (!m) return null;
  const [, whole, p1, q1, p2, q2, plain, u] = m;
  const v = plain !== undefined ? plainNumber(plain, comma) : Number(q1 ?? q2) ? Number(whole ?? 0) + Number(p1 ?? p2) / Number(q1 ?? q2) : null;
  // 10T의 T는 두께라는 표시다
  return v === null || !(v > 0) ? null : v * (u ? (UNIT[u.toLowerCase()] ?? unit) : unit);
}
/** 「100 x 20 × 3000」. 하나라도 길이가 아니면 null. 끝에만 단위를 적었으면(1219 x 2438 mm) 앞의 것도 그 단위다 */
function sizesIn(t: string, unit: number, comma: boolean): number[] | null {
  const parts = t.split(/ ?[x×*] ?/i);
  const tail = /(mm|cm|inch|in|"|″)$/i.exec(parts.at(-1)!)?.[1];
  const own = tail && parts.length > 1 ? UNIT[tail.toLowerCase()]! : unit;
  const out = parts.map((x) => lengthIn(x, own, comma));
  return out.every((x) => x !== null) ? (out as number[]) : null;
}
const MONEY_MARK = /[₩$€¥£]|원|円|元|\b(?:KRW|USD|EUR|JPY|CNY|GBP)\b/gi;

export interface Pasted {
  shop: StockRow[];
  have: HaveRow[];
  /** 읽지 못한 줄: 줄 번호(1부터) · 글 · 까닭 */
  bad: { at: number; text: string; why: string }[];
}
const NO_SHAPE = '소재의 꼴(둥근 봉 · 육각 봉 · 각재 · 판재)가 없습니다.';
const NO_SIZES: Record<BarShape, string> = { round: '지름과 길이가 있어야 합니다.', hex: '맞변과 길이가 있어야 합니다.', flat: '폭과 두께와 길이가 있어야 합니다.', sheet: '두께와 폭과 길이가 있어야 합니다.' };
const SHORT_BAR = '길이가 지름이나 폭보다 짧습니다. 꼴 · 크기 · 길이 · 값의 차례로 적으십시오.';
const ODD_NUMBER = '읽지 못한 수가 있습니다. 셋씩 묶은 쉼표와 소수점만 읽습니다.';
const TOO_MANY = '수가 너무 많아 어느 것이 값인지 알 수 없습니다.';
/** 빈칸으로만 나눈 한 줄을 칸으로: 1 1/2 · 50 mm · 100 x 20은 한 칸이다 */
const spaced = (t: string): string[] =>
  t
    .replace(/(\d["″]?) ?([x×*]) ?(?=[\d.øØ])/gi, '$1$2')
    .split(' ')
    .reduce<string[]>((l, x) => {
      const last = l.at(-1);
      if (last !== undefined && ((/^[øØ]?\d{1,6}$/.test(last) && /^\d{1,4}\/\d{1,4}\D{0,4}$/.test(x)) || (/\d$/.test(last) && /^(?:mm|cm|m|in|inch|ft)$/i.test(x)))) l[l.length - 1] = `${last} ${x}`;
      else l.push(x);
      return l;
    }, []);
/** own = 마지막 수를 값이 아니라 가진 수로 */
export function pastedRows(text: string, inch: boolean, comma: boolean, own: boolean): Pasted {
  const out: Pasted = { shop: [], have: [], bad: [] };
  const unit = inch ? INCH : 1;
  text.split(/\r?\n/).forEach((whole, k) => {
    const line = whole.slice(0, 400);
    if (!line.trim()) return;
    const tidy = (t: string): string => t.trim().split(/\s+/).join(' ');
    const parted = line.split(line.includes('\t') ? '\t' : /[;|]/).map(tidy).filter(Boolean);
    const cells = parted.length > 1 ? parted : null;
    let shape: BarShape | null = null;
    /** 꼴의 낱말을 뺀 앞과 뒤 */
    const cut = (t: string): [string, string] | null => {
      for (const [s, re] of SHAPE_WORDS) {
        const m = re.exec(t);
        if (!m) continue;
        shape = s;
        return [t.slice(0, m.index).trim(), t.slice(m.index + m[0].length).trim()];
      }
      return null;
    };
    const names: string[] = [];
    const list: string[] = [];
    // 꼴 앞의 맨 수는 재질이나 차례의 번호일 수 있다(6061 환봉): 크기라고 스스로 말하는 것만 크기로 본다
    const early = (t: string): void => void (t && (TELLS.test(t) ? list : names).push(t));
    for (const cell of cells ?? [tidy(line)]) {
      const at: [string, string] | null = shape ? null : cut(cell);
      if (shape && !at) list.push(cell);
      else if (!at) early(cell);
      else {
        for (const t of cells ? [at[0]] : spaced(at[0])) early(t);
        for (const t of cells ? [at[1]] : spaced(at[1])) if (t) list.push(t);
      }
    }
    const sizes: number[] = [];
    const rest: number[] = [];
    const kind = shape as BarShape | null;
    /** 크기로 쓰는 수: 봉 2, 각재와 판 3 */
    const need = kind ? BAR_SIZES[kind] + 1 : 3;
    let odd = false;
    for (const t of list) {
      // 독일의 재질 번호(1.4301): mm로 적는 표에서 넷째 자리까지 적은 크기는 없다
      if (!inch && /^1\.\d{4}$/.test(t)) {
        names.push(t);
        continue;
      }
      const got = sizes.length < need ? sizesIn(t, unit, comma) : null;
      if (got && sizes.length + got.length <= need) {
        for (const v of got) sizes.push(v);
        continue;
      }
      const money = sizes.length >= need ? plainNumber(t.replace(MONEY_MARK, '').replace(/ /g, ''), comma) : null;
      if (money !== null) rest.push(money);
      else {
        odd ||= /^\d[\d.,]*$/.test(t);
        names.push(t);
      }
    }
    // 수가 하나도 없는 줄은 머리글이다
    if (!/\d/.test(line)) return;
    const no = (why: string): void => void out.bad.push({ at: k + 1, text: line.trim().slice(0, 120), why });
    if (!kind) return no(NO_SHAPE);
    if (odd) return no(ODD_NUMBER);
    if (sizes.length < need) return no(NO_SIZES[kind]);
    if (rest.length > 1) return no(TOO_MANY);
    // 판은 적은 차례와 상관없이 가장 얇은 것이 두께, 가장 긴 것이 길이다. 각재는 마지막이 길이다
    if (kind === 'sheet') sizes.sort((p, q) => p - q);
    const [length, size] = [sizes.at(-1)!, sizes.slice(0, -1)];
    // 살 봉이 지름보다 짧으면 칸이 밀린 것이다(재질의 번호를 크기로 읽었다). 가진 토막은 짧을 수 있다
    if (!own && kind !== 'sheet' && size.some((v) => v > length)) return no(SHORT_BAR);
    const row = { name: names.join(' ').slice(0, 60), shape: kind, size, length };
    if (own) out.have.push({ ...row, count: rest.length ? (Number.isInteger(rest[0]) && rest[0]! >= 1 ? rest[0]! : null) : 1 });
    else out.shop.push({ ...row, price: rest[0] ?? null, by: 'piece' });
  });
  return out;
}
