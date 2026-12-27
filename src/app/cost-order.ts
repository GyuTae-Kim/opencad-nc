/**
 * 641차: 한 주문의 여러 부품 — 가공비 견적(cost-ui.ts)의 맨 아래 묶음과 그 종이 · 표. 셈은 src/cost.ts orderOf.
 *
 * - 부품은 그 부품의 프로그램을 연 채 담는다. 담은 것은 그때의 물음(CostAsk)이고 이 브라우저에 남아, 다음 부품의 프로그램을 열어 이어 담는다.
 * - 지금 연 부품을 이미 담았으면 값을 고칠 때마다 담은 것도 함께 바뀐다. 이름이 같은 다른 파일과 섞이지 않게 파일의 크기까지 견준다.
 * - 준비의 이름이 같으면 같은 준비다: 한 번만 세어 그 부품들이 나눠 갖는다. 통화가 다른 부품은 더하지 않고, 그런 것이 있으면 고객에게 줄 종이를 내지 않는다.
 */
import { costLacks, orderOf, type CostAsk, type CostRun, type CostTool, type Order } from '../cost';
import { h } from './dom';
import { COUNT, formOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import type { LoadCell } from './load-ui';
import { plain } from './settings';

/** 담은 부품 하나 */
export interface Packed {
  /** 문서의 이름과 크기 */
  doc: string;
  size: number;
  part: string;
  count: number;
  currency: string;
  /** 프로그램의 이름과 준비의 이름 */
  runs: { name: string; setup: string }[];
  ask: CostAsk;
}
const MOST = 200;

// ───────────────────────── 기억한 값 읽기 ─────────────────────────

const num = (v: unknown): number | null => (typeof v === 'number' && v >= 0 && v < 1e15 ? v : null);
const word = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 200) : '');
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(plain) : []);
const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1e6 ? v : 1);
function askIn(v: Record<string, unknown>): CostAsk | null {
  const runs = list(v.runs).map((r): CostRun => ({ sec: num(r.sec), guess: r.guess !== false, short: r.short === true, load: num(r.load), setup: num(r.setup), rate: num(r.rate), setupRate: num(r.setupRate), per: count(r.per), share: count(r.share) }));
  const step = num(v.step);
  if (!runs.length || !step) return null;
  const rate = (x: unknown): number => Math.min(0.99, num(x) ?? 0);
  return {
    runs,
    tools: list(v.tools).map((t): CostTool => ({ price: num(t.price), inserts: count(t.inserts), edges: count(t.edges), uses: list(t.uses).flatMap((u) => (typeof u.run === 'number' && runs[u.run] ? [{ run: u.run, worn: num(u.worn), whole: num(u.whole) }] : [])) })),
    stock: num(v.stock),
    lines: list(v.lines).map((l) => ({ value: num(l.value), by: l.by === 'lot' ? 'lot' : 'part' })),
    scrap: rate(v.scrap),
    profit: num(v.profit) ?? 0,
    margin: v.margin === true,
    whole: v.whole === true,
    step,
  };
}
export const packedIn = (v: unknown): Packed[] =>
  list(v).flatMap((x) => {
    const ask = plain(x.ask) ? askIn(x.ask) : null;
    const runs = list(x.runs).map((r) => ({ name: word(r.name), setup: word(r.setup) }));
    return ask && runs.length === ask.runs.length && !(ask.margin && ask.profit >= 1) ? [{ doc: word(x.doc), size: num(x.size) ?? 0, part: word(x.part), count: count(x.count), currency: word(x.currency), runs, ask }] : [];
  }).slice(0, MOST);

// ───────────────────────── 답 ─────────────────────────

export interface Ordered {
  items: readonly Packed[];
  /** 통화가 같은 부품의 번호와 셈 */
  on: number[];
  sums: Order;
  currency: string;
  /** 더한 줄(담은 차례) → 넣지 않은 값이 있나 */
  low: boolean[];
}
export function solveOrder(items: readonly Packed[], currency: string, least: number, step: number): Ordered {
  const on = items.flatMap((x, i) => (x.currency === currency ? [i] : []));
  const order = orderOf(on.map((i) => ({ ask: items[i]!.ask, count: items[i]!.count, setups: items[i]!.runs.map((r) => r.setup) })), least, step);
  return { items, on, sums: order, currency, low: order.rows.map((r) => costLacks(r.ask).length > 0) };
}
export const mixed = (o: Ordered): boolean => o.on.length < o.items.length;

const file = (t: string): HTMLElement => h('span', { translate: 'no' }, t);
const FILL = '최소 주문 금액을 채우는 몫';
const SUM = '주문의 합계';
/** 부품마다의 줄과 합 */
export function orderTable(o: Ordered, money: (v: number) => string, look: string | null): HTMLElement {
  const { rows, fill, total } = o.sums;
  const any = o.low.some(Boolean);
  const cell = (v: number, low: boolean): HTMLElement => h('td', { class: 'num', translate: 'no' }, `${low ? '≥ ' : ''}${money(v)}`);
  return h(
    'table',
    { class: look, 'aria-label': '한 주문의 부품들' },
    h('thead', {}, h('tr', {}, h('th', {}, '부품'), ...['개수', '단가', '합계'].map((t) => h('th', { class: 'num' }, t)))),
    h(
      'tbody',
      {},
      ...rows.map((r, k) => h('tr', {}, h('td', { translate: 'no' }, o.items[o.on[k]!]!.part || '—'), h('td', { class: 'num', translate: 'no' }, fmtInt(r.at.count)), cell(r.at.unit, o.low[k]!), cell(r.at.total, o.low[k]!))),
      ...(fill > 0 ? [h('tr', {}, h('td', {}, FILL), h('td', {}), h('td', {}), cell(fill, false))] : []),
      h('tr', { class: 'co-sum' }, h('td', {}, h('b', {}, SUM)), h('td', {}), h('td', {}), cell(total, any)),
    ),
  );
}
/** 안에서 볼 말: 함께 쓰는 준비와 더하지 않은 부품 */
export function orderNotes(o: Ordered): HTMLElement[] {
  const names = (l: readonly number[]): string => l.map((i) => o.items[i]!.part || '—').join(', ');
  return [
    ...o.sums.setups.map((s) => h('li', {}, h('span', {}, '함께 쓰는 준비'), ' ', file(s.name), ': ', h('span', {}, s.sec === null ? '준비 시간을 넣지 않았습니다.' : `${fmtNum(s.sec / 60, 1)}분을 한 번만 세어 부품끼리 똑같이 나눴습니다(부품의 종류: ${fmtInt(s.parts.length)}).`), ' ', file(names(s.parts.map((k) => o.on[k]!))), ...(s.uneven ? [' ', h('b', {}, '부품마다 넣은 준비의 시간이나 시간당 값이 달라 가장 비싼 것으로 셈했습니다.')] : []))),
    ...(mixed(o) ? [h('li', {}, h('b', {}, '통화가 달라 더하지 않은 부품이 있습니다. 그 부품의 프로그램을 열어 다시 담거나 빼십시오:'), ' ', file(names(o.items.flatMap((_, i) => (o.on.includes(i) ? [] : [i])))))] : []),
    ...(o.low.some(Boolean) ? [h('li', {}, h('b', {}, '넣지 않은 값이 있는 부품이 있어 합계가 더 커집니다:'), ' ', file(names(o.on.filter((_, k) => o.low[k]!))))] : []),
  ];
}
/** 고객에게 줄 종이: 부품마다의 개수 · 단가 · 합계와 주문의 합만 */
export function orderPaper(o: Ordered, facts: HTMLElement, money: (v: number) => string): HTMLElement[] {
  return [
    h('h1', {}, '견적서'),
    facts,
    orderTable(o, money, null),
    ...(o.sums.setups.some((s) => s.parts.length > 1) || o.sums.fill > 0 ? [h('p', { class: 'sheet-note' }, h('b', {}, '이 부품들을 함께 주문할 때의 값입니다. 부품이나 개수를 빼면 단가가 달라집니다.'))] : []),
    h('p', { class: 'sheet-note' }, h('span', {}, '세금은 들지 않은 값입니다.'), ...(o.low.some(Boolean) ? [' ', h('b', {}, '「≥」는 아직 정하지 못한 값이 있어 더 들 수 있다는 뜻입니다.')] : [])),
  ];
}
export function orderSheet(o: Ordered, places: number): LoadCell[][] {
  const [money, blank]: [{ file: string }, LoadCell] = [{ file: o.currency }, ''];
  return [
    ['부품', '개수', '단가', '합계', '통화', '비고'],
    ...o.sums.rows.map((r, k): LoadCell[] => [{ file: o.items[o.on[k]!]!.part }, [r.at.count, 0], [r.at.unit, places], [r.at.total, places], money, o.low[k] ? '넣지 않은 값이 있어 더 듦' : '']),
    ...(o.sums.fill > 0 ? [[FILL, blank, blank, [o.sums.fill, places], money, blank] satisfies LoadCell[]] : []),
    [SUM, blank, blank, [o.sums.total, places], money, o.low.some(Boolean) ? '넣지 않은 값이 있어 더 듦' : ''],
  ];
}

// ───────────────────────── 묶음 ─────────────────────────

interface Bench {
  /** 지금 연 부품(셈할 수 없으면 null) */
  now(): Omit<Packed, 'count'> | null;
  /** 처음에 넣어 둘 개수 */
  count(): number;
  get(): readonly Packed[];
  put(items: Packed[]): void;
  /** 담은 것이 달라졌다 */
  changed(): void;
}
const same = (a: Pick<Packed, 'doc' | 'size'>, b: Pick<Packed, 'doc' | 'size'>): boolean => a.doc === b.doc && a.size === b.size;
/** 지금 연 부품을 담아 두었으면 지금의 값으로. 바뀐 것이 없으면 null */
export function refreshed(items: readonly Packed[], now: Omit<Packed, 'count'> | null): Packed[] | null {
  const k = now ? items.findLastIndex((x) => same(x, now)) : -1;
  if (k < 0) return null;
  // 준비의 이름은 담은 것이 정본이다
  const next = { ...now!, count: items[k]!.count, runs: now!.runs.map((r) => ({ ...r, setup: items[k]!.runs.find((q) => q.name === r.name)?.setup ?? '' })) };
  return JSON.stringify(next) === JSON.stringify(items[k]) ? null : items.map((x, i) => (i === k ? next : x));
}
export function drawOrder(at: HTMLElement, b: Bench): void {
  const { num: number, text, row } = formOf(() => b.changed());
  const items = b.get();
  const now = b.now();
  const press = (label: string, run: () => void): HTMLButtonElement => {
    const el = h('button', { class: 'btn small', type: 'button' }, label);
    el.addEventListener('click', run);
    return el;
  };
  const edit = (i: number, patch: Partial<Packed>): void => b.put(b.get().map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const add = press('이 부품을 주문에 담기', () => {
    const own = b.now();
    if (!own) return;
    b.put([...b.get(), { ...own, count: b.count() }]);
    drawOrder(at, b);
    b.changed();
    [...at.querySelectorAll('.pl-row')].at(-1)?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true });
  });
  const held = !!now && items.some((x) => same(x, now));
  add.disabled = !now || held || items.length >= MOST;
  at.replaceChildren(
    ...items.map((x, i) => {
      const says = `주문의 ${fmtInt(i + 1)}번째 부품`;
      return row(
        says,
        h('span', {}, h('b', { translate: 'no' }, `${fmtInt(i + 1)} `), file(x.part || x.doc)),
        number(`${says} 개수`, '개수', x.count, COUNT, (n) => n !== null && edit(i, { count: n })),
        ...x.runs.map((r, k) => text(x.runs.length > 1 ? `${says} ${fmtInt(k + 1)}번째 준비의 이름` : `${says} 준비의 이름`, x.runs.length > 1 ? `준비의 이름 ${fmtInt(k + 1)}` : '준비의 이름', r.setup, (setup) => edit(i, { runs: b.get()[i]!.runs.map((q, j) => (j === k ? { ...q, setup } : q)) }))),
        press('빼기', () => {
          b.put(b.get().filter((_, k) => k !== i));
          drawOrder(at, b);
          b.changed();
          at.querySelector<HTMLElement>('.share-actions button:not(:disabled)')?.focus({ preventScroll: true });
        }),
      );
    }),
    h('p', { class: 'ce-note' }, '한 주문에 부품이 여럿이면 부품마다 그 프로그램을 열어 담으십시오. 담은 것은 이 브라우저에 남습니다. 준비의 이름이 같은 부품은 준비를 한 번만 하는 것으로 보고 나눠 갖습니다. 비우면 그 부품만의 준비입니다.'),
    h('div', { class: 'share-actions' }, add),
    ...(held ? [h('p', { class: 'ce-note' }, '지금 연 부품은 담겨 있습니다. 값을 고치면 담은 것도 함께 바뀝니다.')] : []),
  );
}
