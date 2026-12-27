/**
 * 639차: 가공비 견적 — 공구 준비표의 단추를 누를 때 받는 조각(셈은 src/cost.ts, 프로그램과 넣은 값을 물음으로 옮기는 것은 cost-doc.ts).
 *
 * - 값은 비어 있고 앱이 짐작하지 않는다. 넣지 않은 것은 0으로 더하고 합 앞에 「≥」와, 무엇이 없는지를 적는다. 0을 넣으면 없는 것이다.
 * - 프로그램과 공구의 수명은 공구 준비표의 것이다. 값을 고치면 바로 다시 셈한다.
 * - 값은 이 브라우저에만 기억한다: 기계 · 이익은 모두에, 비중과 단가는 재질마다, 공구의 값은 공구마다, 나머지는 문서의 이름마다.
 * - 화면 · 종이 · CSV · 엑셀은 같은 셈에서 나온다. 고객에게 줄 것에는 개수와 단가와 합계만 담는다.
 */
import './edit.css';
import { aloneAsk, COST_PARTS, costAt, costLacks, enoughAt, inPounds, STOCK_SIZES, type CostAt, type CostLack, type CostPart, type StockShape } from '../cost';
import { LIFE_BY, type Life, type LifeBy } from '../kit';
import { pickJson } from './book-ui';
import { docLate } from './core';
import { drawOrder, mixed, orderNotes, orderPaper, orderSheet, orderTable, packedIn, refreshed, solveOrder, type Ordered, type Packed } from './cost-order';
import { costDoc, costTools, countsOf, type CostDoc, type LineValues, type RunValues, type ShopValues, type StockValues, type StuffValues, type ToolValues } from './cost-doc';
import { unitLabel, type NcDoc } from './doc';
import { withExport } from './doc-late';
import { h, loadDone, loadFailed, mixSpan, toast, undoToast } from './dom';
import { readJson } from './faces';
import { COUNT, MINUTES, MONEY, SHARE, SIZE, formOf } from './form-rows';
import { fmtInt, fmtNum, screenLanguage } from './format';
import { BUY, COST, addPrograms, dropProgram, kitAgain, kitLife, kitPrograms, kitStuff, kitStuffs, lifeUnits, openBuy, setKitLife, toolText, useKitStuff, type KitTool, type Program } from './kit-ui';
import type { LoadCell } from './load-ui';
import { fieldError, type InfoPanel } from './panel-info';
import { errorParts } from './protocol';
import { plain, saveValue, storedObject } from './settings';
import { openModal } from './url-dialog';

const TITLE = '가공비 견적';
const STUFF_SAVE = '비중과 단가 파일로 저장';
const STUFF_MARK = 'opencad-nc-material';
/** 몫의 이름과, 「이게 없으면 모자란 몫」 */
const PART: Record<CostPart, string> = { setup: '준비', run: '도는 시간', load: '갈아 끼우기', tool: '공구의 닳은 몫', stock: '소재', other: '그 밖', scrap: '불량의 몫', profit: '이익', least: '최소 주문 금액을 채우는 몫' };
const LACK: Record<CostLack['what'], [text: string, part: CostPart]> = {
  rate: ['기계의 시간당 값', 'run'],
  time: ['도는 시간', 'run'],
  short: ['이송을 모르는 길이나 읽지 못한 데가 있어 예상 시간이 모자랍니다. 실제 시간을 넣으십시오', 'run'],
  load: ['부품을 갈아 끼우는 시간', 'load'],
  setup: ['준비 시간', 'setup'],
  setupRate: ['준비의 시간당 값', 'setup'],
  price: ['공구의 값', 'tool'],
  life: ['공구의 수명', 'tool'],
  stock: ['소재의 값', 'stock'],
  line: ['그 밖에 드는 것의 값', 'other'],
};
const SHAPES: readonly (readonly [StockShape, string])[] = [['box', '판'], ['round', '둥근 봉'], ['hex', '육각 봉'], ['tube', '파이프']];
/** 칸마다의 보이는 이름과 이름표 */
const LONG = ['자르는 길이', '소재의 자르는 길이'] as const;
const SIZES: Record<StockShape, readonly (readonly [string, string])[]> = { box: [['폭', '소재의 폭'], ['두께', '소재의 두께'], LONG], round: [['지름', '소재의 지름'], LONG], hex: [['맞변', '소재의 맞변'], LONG], tube: [['바깥지름', '소재의 바깥지름'], ['안지름', '소재의 안지름'], LONG] };
const CURRENCY = new Map([['ko', 'KRW'], ['en', 'USD'], ['de', 'EUR'], ['ja', 'JPY'], ['zh-CN', 'CNY']]);
const CURRENCIES = ['KRW', 'USD', 'EUR', 'JPY', 'CNY', 'GBP', 'CHF', 'TWD', 'INR', 'VND', 'THB', 'PLN', 'CZK', 'SEK', 'MXN', 'BRL', 'TRY'] as const;
const STEPS = [0.001, 0.01, 0.1, 1, 10, 100, 1000] as const;
/** 예상 시간을 이만큼 늘려 본다 */
const STRETCH = [10, 30] as const;

// ───────────────────────── 기억하는 값 ─────────────────────────

const KEY = 'opencad-nc.cost';
/** 기억하는 문서의 수 */
const FILES = 200;
interface Quote {
  counts: string;
  stock: StockValues;
  lines: LineValues[];
  runs: Record<string, RunValues>;
  /** 640차: 함께 주문하는 다른 부품의 합 */
  others: number | null;
  part: string;
  to: string;
}
interface Store {
  shop: ShopValues & { currency: string; step: number | null };
  tools: Record<string, ToolValues>;
  stuff: Record<string, StuffValues>;
  docs: Record<string, Quote>;
  /** 641차: 한 주문에 담은 부품들 */
  order: Packed[];
}
const numIn = (v: unknown, [lo, hi]: readonly [number, number, string], whole = false): number | null => (typeof v === 'number' && v >= lo && v <= hi && (!whole || Number.isInteger(v)) ? v : null);
const textIn = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 60) : '');
const each = <T>(v: unknown, one: (v: Record<string, unknown>) => T): Record<string, T> => (plain(v) ? Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (plain(x) ? [[k, one(x)]] : []))) : {});
const runIn = (v: Record<string, unknown>): RunValues => ({ on: v.on !== false, real: numIn(v.real, MINUTES), per: numIn(v.per, COUNT, true), setup: numIn(v.setup, MINUTES), load: numIn(v.load, MINUTES), rate: numIn(v.rate, MONEY), share: numIn(v.share, COUNT, true) });
const toolIn = (v: Record<string, unknown>): ToolValues => ({ price: numIn(v.price, MONEY), inserts: numIn(v.inserts, COUNT, true), edges: numIn(v.edges, COUNT, true) });
const stuffIn = (v: Record<string, unknown>): StuffValues => ({ density: numIn(v.density, SIZE), price: numIn(v.price, MONEY), pound: v.pound === true });
const stockIn = (v: Record<string, unknown>): StockValues => ({
  by: v.by === 'piece' ? 'piece' : 'weight',
  shape: SHAPES.find(([k]) => k === v.shape)?.[0] ?? 'box',
  size: (Array.isArray(v.size) ? v.size : []).slice(0, 3).map((x) => numIn(x, SIZE)),
  saw: numIn(v.saw, MINUTES),
  piece: numIn(v.piece, MONEY),
});
const quoteIn = (v: Record<string, unknown>): Quote => ({
  counts: textIn(v.counts) || '1, 10, 100',
  stock: stockIn(plain(v.stock) ? v.stock : {}),
  lines: (Array.isArray(v.lines) ? v.lines : []).filter(plain).map((x) => ({ name: textIn(x.name), value: numIn(x.value, MONEY), by: x.by === 'lot' ? 'lot' : 'part' })),
  runs: each(v.runs, runIn),
  others: numIn(v.others, MONEY),
  part: textIn(v.part),
  to: textIn(v.to),
});
function read(): Store {
  const got = readJson<unknown>(KEY, {});
  const v = plain(got) ? got : {};
  const s = plain(v.shop) ? v.shop : {};
  return {
    shop: {
      rate: numIn(s.rate, MONEY),
      setupRate: numIn(s.setupRate, MONEY),
      scrap: numIn(s.scrap, SHARE),
      profit: numIn(s.profit, SHARE),
      margin: s.margin === true,
      whole: s.whole === true,
      least: numIn(s.least, MONEY),
      // 넣은 값의 통화는 화면 언어를 바꿔도 그대로다
      currency: CURRENCIES.find((x) => x === s.currency) ?? CURRENCY.get(screenLanguage()) ?? 'USD',
      step: STEPS.find((x) => x === s.step) ?? null,
    },
    tools: each(v.tools, toolIn),
    stuff: each(v.stuff, stuffIn),
    docs: each(v.docs, quoteIn),
    order: packedIn(v.order),
  };
}

/** 파일이 적은 소재의 크기. 자르는 길이는 X와 Y 가운데 긴 쪽 */
function given(d: NcDoc): (number | null)[] {
  const b = d.nc!.lathe ? null : d.nc!.stock;
  if (!b) return [];
  const [x, y, z] = b.max.map((v, k) => Number((v - b.min[k]!).toFixed(4))) as [number, number, number];
  return x > 0 && y > 0 && z > 0 ? [Math.min(x, y), z, Math.max(x, y)] : [];
}
const freshQuote = (d: NcDoc): Quote => quoteIn({ part: d.name.replace(/\.[^.]+$/, ''), stock: { size: given(d) } });
const quoteOf = (s: Store, d: NcDoc): Quote => (Object.hasOwn(s.docs, d.name) ? s.docs[d.name]! : freshQuote(d));
const withQuote = (s: Store, d: NcDoc, patch: Partial<Quote>): Pick<Store, 'docs'> => {
  const { [d.name]: _, ...rest } = s.docs;
  const old = Object.entries(rest);
  return { docs: { ...Object.fromEntries(old.slice(Math.max(0, old.length - FILES + 1))), [d.name]: { ...quoteOf(s, d), ...patch } } };
};
const stuffOf = (s: Store, inch: boolean): StuffValues => (Object.hasOwn(s.stuff, kitStuff()) ? s.stuff[kitStuff()]! : stuffIn({ pound: inch }));

/** 642차: 소재 고르기(buy-ui.ts)가 함께 쓰는 것: 견적의 통화로 적기, 지금 고른 재질의 비중, 이 문서의 견적에 소재 한 개의 값 넣기 */
interface CostBench {
  currency: string;
  places: number;
  money(v: number): string;
  density: number | null;
}
export function costBench(): CostBench {
  const s = read();
  return { currency: s.shop.currency, places: placesOf(s.shop), money: (v) => money(v, s.shop), density: stuffOf(s, false).density };
}
export function putDensity(density: number | null, inch: boolean): void {
  const s = read();
  saveValue(KEY, { ...s, stuff: { ...s.stuff, [kitStuff()]: { ...stuffOf(s, inch), density } } }, s, read);
}
export function giveStock(d: NcDoc, piece: number): void {
  const s = read();
  saveValue(KEY, { ...s, ...withQuote(s, d, { stock: { ...quoteOf(s, d).stock, by: 'piece', piece } }) }, s, read);
}

// ───────────────────────── 돈 ─────────────────────────

const formats = new Map<string, Intl.NumberFormat>();
/** 통화의 소수 자리(원 · 엔은 0) */
const digitsOf = (currency: string): number => new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
const stepOf = (s: Store['shop']): number => s.step ?? STEPS.find((x) => x === Number((10 ** -digitsOf(s.currency)).toFixed(3))) ?? 0.01;
const placesOf = (s: Store['shop']): number => Math.max(digitsOf(s.currency), Math.round(-Math.log10(stepOf(s))));
function money(v: number, s: Store['shop']): string {
  const lang = screenLanguage();
  const places = placesOf(s);
  const key = `${lang} ${s.currency} ${places}`;
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.NumberFormat(lang, { style: 'currency', currency: s.currency, minimumFractionDigits: places, maximumFractionDigits: places })));
  return f.format(v);
}
const percent = (v: number): string => `${fmtNum(v * 100, v < 0.1 ? 1 : 0)}%`;
const file = (t: string): HTMLElement => h('span', { translate: 'no' }, t);
const minutes = (v: number): string => fmtNum(v, v < 10 ? 2 : 1);

/** 한 번 돌 때 적힌 이송으로 깎는 초(다가가는 이송도) */
const cutting = (x: Program): number => x.tools.reduce((n, t) => n + t.use.sec, 0);

/** 셈 하나에서 나온, 화면과 종이와 파일이 함께 쓰는 것 */
interface Solved {
  progs: readonly Program[];
  doc: CostDoc;
  at: CostAt[];
  lacks: CostLack[];
  /** 모자란 몫 */
  low: Set<CostPart>;
  shop: Store['shop'];
  quote: Quote;
}

export function startCost(p: InfoPanel, d: NcDoc): void {
  let store = read();
  let was = store;
  let open = true;
  let done: Solved | null = null;
  let customer: 'all' | 'customer' | 'order' = 'all';
  const inch = d.nc!.units === 'inch';
  const u = unitLabel(d.scene.units);
  const list = (): readonly Program[] => kitPrograms(d);

  // ── 값 ──
  const quote = (): Quote => quoteOf(store, d);
  /** 값을 기억하는 이름. 이름이 같은 파일을 둘 더하면 뒤의 것에 번호를 붙인다(하나를 끄면 둘이 함께 꺼지지 않게) */
  const nameOf = (x: Program): string => {
    const l = list();
    const n = l.slice(0, l.indexOf(x)).filter((y) => y.name === x.name).length;
    return n ? `${x.name} #${n + 1}` : x.name;
  };
  const runOf = (x: Program): RunValues => (Object.hasOwn(quote().runs, nameOf(x)) ? quote().runs[nameOf(x)]! : runIn({}));
  const toolOf = (key: string): ToolValues => (Object.hasOwn(store.tools, key) ? store.tools[key]! : toolIn({}));
  const stuff = (): StuffValues => stuffOf(store, inch);
  const keep = (patch: Partial<Store>): void => {
    store = { ...store, ...patch };
    saveValue(KEY, store, was, read);
    was = store;
  };
  const setShop = (patch: Partial<Store['shop']>): void => keep({ shop: { ...store.shop, ...patch } });
  const setQuote = (patch: Partial<Quote>): void => keep(withQuote(store, d, patch));
  const setRun = (x: Program, patch: Partial<RunValues>): void => setQuote({ runs: { ...quote().runs, [nameOf(x)]: { ...runOf(x), ...patch } } });
  const setTool = (key: string, patch: Partial<ToolValues>): void => keep({ tools: { ...store.tools, [key]: { ...toolOf(key), ...patch } } });
  const setStock = (patch: Partial<StockValues>): void => setQuote({ stock: { ...quote().stock, ...patch } });
  const setStuff = (patch: Partial<StuffValues>): void => keep({ stuff: { ...store.stuff, [kitStuff()]: { ...stuff(), ...patch } } });

  // ── 상자 ──
  const { num, text, check, pick, row, field } = formOf(() => paint());
  const forms = { shop: h('div', { class: 'pl-form' }), runs: h('div', { class: 'pl-form' }), tools: h('div', { class: 'pl-form' }), stock: h('div', { class: 'pl-form' }), lines: h('div', { class: 'pl-form' }), ask: h('div', { class: 'pl-form' }), order: h('div', { class: 'pl-form' }) };
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const print = h('button', { class: 'tbtn primary', type: 'button' }, '인쇄');
  const csv = h('button', { class: 'tbtn outline', type: 'button' }, 'CSV로 저장');
  const xlsx = h('button', { class: 'tbtn outline', type: 'button' }, '엑셀로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const add = h('button', { class: 'btn small', type: 'button' }, '다른 프로그램 더하기…');
  const more = h('button', { class: 'btn small', type: 'button' }, '드는 것 더하기');
  const small = (label: string, run: () => void): HTMLButtonElement => {
    const b = h('button', { class: 'btn small', type: 'button' }, label);
    b.addEventListener('click', run);
    return b;
  };

  function drawShop(): void {
    const s = store.shop;
    forms.shop.replaceChildren(
      row('한 시간의 값', h('span', {}, '한 시간의 값'), num('기계의 시간당 값', '기계', s.rate, MONEY, (rate) => setShop({ rate })), num('준비의 시간당 값', '준비', s.setupRate, MONEY, (setupRate) => setShop({ setupRate }), '기계와 같음')),
      row(
        '통화와 반올림',
        h('span', {}, '통화와 반올림'),
        field('통화', pick('통화', s.currency, CURRENCIES.map((x) => [x, x]), (currency) => {
          setShop({ currency, step: null });
          drawShop();
          paint();
          forms.shop.querySelector<HTMLElement>('select')?.focus({ preventScroll: true });
        })),
        field('한 개의 값을 맞추는 자리', pick('한 개의 값을 맞추는 자리', String(stepOf(s)), STEPS.map((x) => [String(x), money(x, { ...s, step: x })]), (v) => {
          setShop({ step: Number(v) });
          paint();
        })),
      ),
      row('불량과 이익', h('span', {}, '불량과 이익(%)'), num('불량의 몫(%)', '불량', s.scrap, SHARE, (scrap) => setShop({ scrap })), num('이익(%)', '이익', s.profit, SHARE, (profit) => setShop({ profit })), pick('이익을 셈하는 법', s.margin ? 'margin' : 'add', [['add', '원가에 더하기(20%면 원가 × 1.2)'], ['margin', '판매가의 몫(20%면 원가 ÷ 0.8)']], (v) => {
        setShop({ margin: v === 'margin' });
        paint();
      })),
      row('공구의 몫', h('span', {}, '공구의 몫'), pick('공구의 몫', s.whole ? 'whole' : 'worn', [['worn', '닳은 만큼(깎은 양 ÷ 수명)'], ['whole', '부품 사이에서 갈며 버리는 몫까지']], (v) => {
        setShop({ whole: v === 'whole' });
        paint();
      })),
      row('최소 주문 금액', h('span', {}, '최소 주문 금액'), num('최소 주문 금액', '주문 하나에', s.least, MONEY, (least) => setShop({ least }), '없음')),
    );
  }
  function drawRuns(): void {
    const all = list();
    forms.runs.replaceChildren(
      ...all.map((x, i) => {
        const says = `${fmtInt(i + 1)}번째 프로그램`;
        const v = runOf(x);
        return row(
          says,
          h('span', {}, h('b', { translate: 'no' }, `${i + 1} `), file(x.name)),
          all.length > 1
            ? check('이 부품에 듦', v.on, (on) => {
                setRun(x, { on });
                drawTools();
                paint();
              })
            : null,
          num(`${says} 실제로 걸린 시간(분)`, '실제 시간(분)', v.real, MINUTES, (real) => setRun(x, { real }), `${uiMinutes(x)}`),
          num(`${says} 부품을 갈아 끼우는 시간(분)`, '갈아 끼우기(분)', v.load, MINUTES, (load) => setRun(x, { load })),
          num(`${says} 준비 시간(분)`, '준비(분)', v.setup, MINUTES, (setup) => setRun(x, { setup })),
          num(`${says} 한 번에 만드는 개수`, '한 번에 만드는 개수', v.per, COUNT, (per) => setRun(x, { per }), '1'),
          num(`${says} 준비를 함께 쓰는 부품의 가짓수`, '준비를 함께 쓰는 부품(가지)', v.share, COUNT, (share) => {
            setRun(x, { share });
            drawAsk();
          }, '1'),
          all.length > 1 ? num(`${says} 기계의 시간당 값`, '시간당 값', v.rate, MONEY, (rate) => setRun(x, { rate }), store.shop.rate === null ? '' : String(store.shop.rate)) : null,
          i
            ? small('빼기', () => {
                dropProgram(d, x);
                kitAgain(d);
                draw();
                add.focus({ preventScroll: true });
              })
            : null,
        );
      }),
      h('p', { class: 'ce-note' }, '실제 시간을 비우면 흐리게 적힌 예상 시간을 씁니다. 준비 시간은 주문마다 한 번만 셉니다. 같은 준비로 여러 부품을 함께 내면 그 가짓수를 넣으십시오. 준비를 똑같이 나눠 갖습니다.'),
      h('div', { class: 'share-actions' }, add),
    );
  }
  /** 흐리게 적을 예상 시간 */
  const uiMinutes = (x: Program): string => minutes(x.sec / 60).replaceAll(',', '');
  let toolsOpen = true;
  function drawTools(): void {
    const tools = costTools(list().filter((x) => runOf(x).on));
    const units = lifeUnits(d);
    const box = h(
      'details',
      { class: 'ga-more co-tools', open: toolsOpen },
      h('summary', {}, h('span', {}, `공구 ${fmtInt(tools.length)}개의 값과 수명`)),
      ...tools.map(({ key, tool }, i) => {
        const says = `${fmtInt(i + 1)}번째 공구`;
        const v = toolOf(key);
        const life = kitLife(tool);
        const by = pick(`${says} 수명의 단위`, life?.by ?? (tool.row.tool.kind === 'drill' && tool.use.holes ? 'holes' : 'min'), LIFE_BY.map((k) => [k, units[k][0]]), () => {
          // 막 넣은 수명도 새 단위로(칸이 비었으면 그대로 없음)
          if (value.valueAsNumber > 0) setLife(tool, value.valueAsNumber);
          paint();
        });
        const unit = (): number => units[by.value as LifeBy][1];
        const cell = num(`${says} 수명`, '수명', life && Number((life.value / unit()).toPrecision(8)), SIZE, (n) => setLife(tool, n));
        const value = cell.querySelector('input')!;
        const setLife = (t: KitTool, n: number | null): void => {
          setKitLife(t, n === null || !(n > 0) ? null : ({ by: by.value as LifeBy, value: n * unit() } satisfies Life));
          kitAgain(d);
        };
        return row(
          says,
          file(toolText(tool)),
          num(`${says} 값`, '값', v.price, MONEY, (price) => setTool(key, { price })),
          num(`${says} 한 번에 꽂는 인서트의 수`, '꽂는 인서트', v.inserts, COUNT, (inserts) => setTool(key, { inserts }), '1'),
          num(`${says} 하나를 쓰는 횟수(코너 수)`, '쓰는 횟수(코너)', v.edges, COUNT, (edges) => setTool(key, { edges }), '1'),
          h('span', { class: 'pl-num' }, ...cell.childNodes, by),
        );
      }),
      h('p', { class: 'ce-note' }, h('span', {}, '인서트면 인서트 하나의 값을 넣으십시오. 수명은 공구 준비표와 같은 값이고 지금 고른 재질의 것입니다:'), ' ', file(kitStuff())),
    );
    box.addEventListener('toggle', () => (toolsOpen = box.open));
    forms.tools.replaceChildren(box);
  }
  /** 재질을 고르는 칸(수명도 그 재질의 것이 된다) */
  const stuffPick = (): HTMLSelectElement => {
    const el = pick('재질', kitStuff(), kitStuffs().map((n) => [n, n]), (name) => {
      useKitStuff(name);
      kitAgain(d);
      drawTools();
      drawStock();
      paint();
      forms.stock.querySelector<HTMLElement>('select[aria-label="재질"]')?.focus({ preventScroll: true });
    });
    for (const o of el.options) o.translate = false;
    return el;
  };
  /** 640차: 값을 넣은 재질을 모두 파일로. 단가는 통화가 있어야 뜻이 있다 */
  function saveStuff(): void {
    const materials = Object.fromEntries(Object.entries(store.stuff).filter(([, v]) => v.density !== null || v.price !== null));
    if (!Object.keys(materials).length) return toast('비중이나 단가를 넣은 재질이 없습니다.', 'error');
    docLate().withExport(STUFF_SAVE, (m) => m.saveText(d.name, '.material.json', new TextEncoder().encode(JSON.stringify({ [STUFF_MARK]: 1, currency: store.shop.currency, materials }, null, 2)), '재질마다의 비중과 단가를 파일로 저장했습니다.'));
  }
  /** 받은 값으로 바꾼다(되돌릴 수 있다). 통화가 다르면 단가는 받지 않는다. 파일에서 비운 칸은 지금 값을 그대로 둔다 */
  function loadStuff(): void {
    pickJson(
      p.host.touch,
      (f) =>
        void f.text().then((t) => {
          if (!open) return;
          const o = storedObject(t);
          const got = o && STUFF_MARK in o ? Object.entries(each(o.materials, stuffIn)).flatMap(([n, v]) => (n.trim() && (v.density !== null || v.price !== null) ? [[n.trim().slice(0, 80), v] as const] : [])) : [];
          if (!got.length) return toast('이 앱에서 저장한 비중과 단가 파일이 아닙니다.', 'error', 8000);
          const mine = o!.currency === store.shop.currency;
          const old = store.stuff;
          const next = { ...old };
          for (const [n, v] of got) {
            const had = Object.hasOwn(old, n) ? old[n]! : stuffIn({ pound: v.pound });
            next[n] = { density: v.density ?? had.density, ...(mine && v.price !== null ? { price: v.price, pound: v.pound } : { price: had.price, pound: had.pound }) };
          }
          const changed = got.filter(([n]) => Object.hasOwn(old, n) && JSON.stringify(old[n]) !== JSON.stringify(next[n])).length;
          keep({ stuff: next });
          useKitStuff(got.length === 1 ? got[0]![0] : kitStuff(), got.map(([n]) => n));
          kitAgain(d);
          again();
          const lost = !mine && got.some(([, v]) => v.price !== null);
          undoToast([h('span', {}, `재질 ${fmtInt(got.length)}개의 값을 받았습니다.`), ...(changed ? [' ', h('span', {}, `그 가운데 ${fmtInt(changed)}개는 있던 값을 바꿨습니다.`)] : []), ...(lost ? [' ', h('b', {}, '파일의 통화가 지금 고른 통화와 달라 단가는 받지 않았습니다.')] : [])], () => {
            keep({ stuff: old });
            if (open) again();
          });
        }, (e: unknown) => toast([mixSpan(errorParts(e))], 'error', 8000)),
    );
    const again = (): void => {
      drawTools();
      drawStock();
      paint();
    };
  }
  function drawStock(): void {
    const { stock } = quote();
    const v = stuff();
    const again = (sel: string): void => {
      drawStock();
      paint();
      forms.stock.querySelector<HTMLElement>(`select[aria-label="${sel}"]`)?.focus({ preventScroll: true });
    };
    /** 642차: 어느 봉과 판을 몇 개 살지 고르고, 거기서 나온 한 개의 값을 받아 온다 */
    const choose = small(BUY, () => {
      open = false;
      close!();
      openBuy(p, d);
    });
    const how = pick('소재의 값을 셈하는 법', stock.by, [['weight', '무게로'], ['piece', '한 개의 값으로']], (by) => {
      setStock({ by: by as StockValues['by'] });
      again('소재의 값을 셈하는 법');
    });
    if (stock.by === 'piece') return forms.stock.replaceChildren(row('소재', h('span', {}, '소재'), how, num('소재 한 개의 값', '한 개의 값', stock.piece, MONEY, (piece) => setStock({ piece }))), h('div', { class: 'share-actions' }, choose));
    const size = Array.from({ length: STOCK_SIZES[stock.shape] }, (_, k) => stock.size[k] ?? null);
    forms.stock.replaceChildren(
      row(
        '소재의 크기',
        h('span', {}, `소재의 크기(${u})`),
        how,
        pick('소재의 꼴', stock.shape, SHAPES, (shape) => {
          setStock({ shape: shape as StockShape, size: [] });
          again('소재의 꼴');
        }),
        ...SIZES[stock.shape].map(([name, label], k) => num(label, name, size[k]!, SIZE, (n) => setStock({ size: Array.from(size, (x, q) => (q === k ? n : (quote().stock.size[q] ?? x))) }))),
        num('자를 때마다 더 드는 길이', '톱질 여유', stock.saw, MINUTES, (saw) => setStock({ saw }), '0'),
      ),
      row(
        '소재의 단가',
        h('span', {}, '소재의 단가'),
        kitStuffs().length > 1 ? field('재질', stuffPick()) : null,
        num('비중(g/cm³)', '비중(g/cm³)', v.density, SIZE, (density) => setStuff({ density })),
        num('무게의 단가', '단가', v.price, MONEY, (price) => setStuff({ price })),
        pick('무게의 단위', v.pound ? 'lb' : 'kg', [['kg', '1 kg에'], ['lb', '1 lb에']], (x) => {
          setStuff({ pound: x === 'lb' });
          paint();
        }),
      ),
      h('div', { class: 'share-actions' }, small(STUFF_SAVE, saveStuff), small('비중과 단가 파일 열기…', loadStuff), choose),
      h('p', { class: 'ce-note' }, h('span', {}, '비중과 단가는 지금 고른 재질의 것으로 기억합니다:'), ' ', file(kitStuff()), ...(!Object.hasOwn(store.docs, d.name) && stock.size.length ? [' ', h('span', {}, '소재의 크기는 파일에 적힌 것입니다.')] : [])),
    );
  }
  function drawLines(): void {
    const { lines } = quote();
    const set = (i: number, patch: Partial<LineValues>): void => setQuote({ lines: quote().lines.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
    forms.lines.replaceChildren(
      ...lines.map((x, i) => {
        const says = `${fmtInt(i + 1)}번째 드는 것`;
        return row(
          says,
          h('span', {}, says),
          text(`${says} 이름`, '이름', x.name, (name) => set(i, { name })),
          num(`${says} 값`, '값', x.value, MONEY, (value) => set(i, { value })),
          pick(`${says} 드는 때`, x.by, [['part', '부품마다'], ['lot', '주문마다 한 번']], (by) => {
            set(i, { by: by as LineValues['by'] });
            paint();
          }),
          small('빼기', () => {
            setQuote({ lines: quote().lines.filter((_, k) => k !== i) });
            drawLines();
            paint();
            more.focus({ preventScroll: true });
          }),
        );
      }),
      h('p', { class: 'ce-note' }, '검사 · 후처리 · 포장 · 고정구 · 운반처럼 따로 드는 것을 넣습니다.'),
      h('div', { class: 'share-actions' }, more),
    );
  }
  /** 준비를 다른 부품과 나눠 갖는 프로그램이 있나 */
  const shared = (): boolean => list().some((x) => runOf(x).on && (runOf(x).share ?? 1) > 1);
  function drawAsk(): void {
    const q = quote();
    const counts = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 60, 'aria-label': '견적을 낼 개수들', value: q.counts });
    counts.addEventListener('change', () => {
      const ok = countsOf(counts.value);
      fieldError(counts, ok ? null : '1, 10, 100처럼 1~1,000,000 사이의 수를 쉼표로 나눠 넣으십시오.');
      if (ok) setQuote({ counts: counts.value.trim() });
      paint();
    });
    forms.ask.replaceChildren(
      row('견적을 낼 개수', h('span', {}, '견적을 낼 개수'), counts),
      ...(shared() ? [row('함께 주문하는 부품', h('span', {}, '함께 주문하는 부품'), num('함께 주문하는 다른 부품의 합계', '다른 부품의 합계', q.others, MONEY, (others) => setQuote({ others })))] : []),
      row(
        '종이와 파일',
        h('span', {}, '종이와 파일'),
        text('부품 이름', '부품 이름', q.part, (part) => setQuote({ part })),
        text('받는 곳', '받는 곳', q.to, (to) => setQuote({ to })),
        pick('담을 것', customer, [['all', '안에서 볼 것: 몫과 근거까지 모두'], ['customer', '고객에게 줄 것: 개수와 단가와 합계만'], ['order', '고객에게 줄 것: 주문에 담은 모든 부품']], (v) => {
          customer = v as typeof customer;
          paint();
        }),
      ),
    );
  }
  function draw(): void {
    drawShop();
    drawRuns();
    drawTools();
    drawStock();
    drawLines();
    drawAsk();
    paint();
  }

  // ── 한 주문의 여러 부품(641차) ──
  const sheetOut = h('div', { class: 'rs-body' });
  let order: Ordered | null = null;
  const packed = (): Omit<Packed, 'count'> | null => done && { doc: d.name, size: d.size, part: done.quote.part, currency: store.shop.currency, runs: done.progs.map((x) => ({ name: nameOf(x), setup: '' })), ask: done.doc.ask };
  const redrawOrder = (): void => drawOrder(forms.order, { now: packed, count: () => done?.at[0]?.count ?? 1, get: () => store.order, put: (items) => keep({ order: items }), changed: paint });
  function paintOrder(): void {
    const next = refreshed(store.order, packed());
    if (next) keep({ order: next });
    if (!forms.order.contains(document.activeElement)) redrawOrder();
    order = store.order.length ? solveOrder(store.order, store.shop.currency, store.shop.least ?? 0, stepOf(store.shop)) : null;
    const notes = order ? orderNotes(order) : [];
    sheetOut.replaceChildren(...(order ? [h('div', { class: 'table-wrap' }, orderTable(order, (v) => money(v, store.shop), 'grid ce-table')), ...(notes.length ? [h('ul', { class: 'rs-why' }, ...notes)] : [])] : []));
  }

  // ── 셈 ──
  function solve(): Solved {
    const progs = list();
    const q = quote();
    const on = progs.filter((x) => runOf(x).on);
    const { shop: s } = store;
    const doc = costDoc(progs, runOf, toolOf, kitLife, q.stock, stuff(), q.lines, s, stepOf(s), inch, q.others);
    const lacks = costLacks(doc.ask);
    const low = new Set<CostPart>(lacks.map((x) => LACK[x.what][1]));
    if (lacks.some((x) => x.what === 'rate')) low.add('load');
    if (doc.ask.runs.some((r) => r.setup !== null && r.setup > 0 && r.setupRate === null)) low.add('setup');
    if (doc.ask.scrap && [...low].some((k) => k !== 'setup')) low.add('scrap');
    if (doc.ask.profit && low.size) low.add('profit');
    return { progs: on, doc, at: (countsOf(q.counts) ?? [1]).map((n) => costAt(doc.ask, n)), lacks, low, shop: s, quote: q };
  }
  function paint(): void {
    const wrong = !!close && !!document.querySelector('.sc-box [aria-invalid="true"]');
    const none = !list().some((x) => runOf(x).on);
    done = wrong || none ? null : solve();
    paintOrder();
    for (const b of [print, csv, xlsx]) b.disabled = customer === 'order' ? wrong || !order || mixed(order) : !done;
    out.replaceChildren(...(done ? answer(done, true, u) : [h('p', { class: 'ud-error' }, wrong ? '받지 않는 값이 든 칸이 있습니다. 고치면 다시 셈합니다.' : '이 부품에 드는 프로그램을 하나는 고르십시오.')]));
  }

  const about = h('p', {}, '프로그램의 예상 시간과 넣은 값으로 개수마다 한 개의 값을 셈합니다. 앱이 짐작하는 값은 없습니다. 넣지 않은 것은 합 앞에 「≥」를 붙이고 무엇이 없는지 적습니다. 정말 들지 않는 것에는 0을 넣으십시오. 넣은 값은 이 기기에만 있습니다.');
  const head = (t: string): HTMLElement => h('h3', { class: 'ce-head' }, t);
  let close: (() => void) | null = null;
  draw();
  close = openModal({
    parent: document.getElementById('app')!,
    title: TITLE,
    body: [about, head('값'), forms.shop, head('프로그램'), forms.runs, head('공구'), forms.tools, head('소재'), forms.stock, head('그 밖에 드는 것'), forms.lines, head('견적'), forms.ask, out, head('한 주문의 여러 부품'), forms.order, sheetOut],
    buttons: [print, csv, xlsx, no],
    describe: about,
    first: forms.shop.querySelector<HTMLElement>('input')!,
    onCancel: () => (open = false),
    // 수명이나 프로그램을 고치면 공구 탭의 묶음을 다시 그려, 연 단추가 새것이다
    spare: () => [document.querySelector<HTMLElement>('.kit-cost')],
  });
  no.addEventListener('click', () => {
    open = false;
    close!();
  });
  add.addEventListener('click', () =>
    addPrograms({ body: out, host: p.host, doc: d } as unknown as InfoPanel, d, () => {
      if (!open) return;
      draw();
      add.focus({ preventScroll: true });
    }),
  );
  more.addEventListener('click', () => {
    setQuote({ lines: [...quote().lines, { name: '', value: null, by: 'part' }] });
    drawLines();
    paint();
    [...forms.lines.querySelectorAll<HTMLElement>('input[type="text"]')].at(-1)?.focus({ preventScroll: true });
  });

  // ── 종이와 파일 ──
  function paper(): void {
    const [now, all] = [done, order];
    if (customer === 'order' && all) return printed(orderPaper(all, facts({ ...quote(), part: '' }), (v) => money(v, store.shop)), () => order === all);
    if (!now) return;
    const page = customer !== 'all' ? forCustomer(now) : [h('h1', {}, TITLE), h('p', { class: 'sheet-note' }, h('b', {}, '안에서 보는 종이입니다. 고객에게 주지 마십시오.')), facts(now.quote), ...answer(now, false, u), ...basis(now, d)];
    printed(page, () => done === now);
  }
  function printed(page: HTMLElement[], same: () => boolean): void {
    void import('./sheet').then(
      (m) => {
        loadDone(COST);
        void m.printNow(h('section', { class: 'sheet' }, ...page), () => open && same());
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(COST, paper);
      },
    );
  }
  print.addEventListener('click', paper);
  const give = (as: 'csv' | 'xlsx') => (): void => {
    const [now, all] = [done, order];
    if (customer === 'order') return void (all && withExport(COST, (m) => m.saveCost(d, [['견적', orderSheet(all, placesOf(store.shop))]], as, 'order')));
    if (now) withExport(COST, (m) => m.saveCost(d, customer !== 'all' ? [['견적', customerTable(now)]] : costTables(now, d, u), as, customer !== 'all'));
  };
  csv.addEventListener('click', give('csv'));
  xlsx.addEventListener('click', give('xlsx'));
}

// ───────────────────────── 답 ─────────────────────────

const sum = (s: Solved, v: number, low: boolean): string => `${low ? '≥ ' : ''}${money(v, s.shop)}`;
const counted = (n: number): string => `${fmtInt(n)}개`;

/** 원가가 아니라 받을 값인가 */
const priced = (s: Solved): boolean => s.doc.ask.profit > 0 || s.at.some((x) => x.exact.least > 0);
/** 640차: 준비를 나눠 갖는 부품 없이 이 부품만 주문할 때의 한 개의 값(나눠 갖지 않으면 null) */
const aloneAt = (s: Solved): number[] | null => ((a) => a && s.at.map((x) => costAt(a, x.count).unit))(aloneAsk(s.doc.ask));
/** 개수마다의 표. 몫이 없는 줄은 뺀다 */
function table(s: Solved, look: string | null): HTMLElement {
  const cells = (get: (x: CostAt) => number, low: boolean, tag: 'b' | 'span' = 'span'): HTMLElement[] => s.at.map((x) => h('td', { class: 'num' }, h(tag, { translate: 'no' }, sum(s, get(x), low))));
  const used = COST_PARTS.filter((k) => s.low.has(k) || s.at.some((x) => x.exact[k] > 0));
  return h(
    'table',
    { class: look, 'aria-label': '개수마다 한 개의 값' },
    h('thead', {}, h('tr', {}, h('th', {}, '한 개에 드는 몫'), ...s.at.map((x) => h('th', { class: 'num' }, counted(x.count))))),
    h(
      'tbody',
      {},
      ...used.map((k) => h('tr', {}, h('td', {}, PART[k]), ...cells((x) => x.parts[k], s.low.has(k)))),
      h('tr', { class: 'co-sum' }, h('td', {}, h('b', {}, priced(s) ? '한 개의 값' : '한 개의 원가')), ...cells((x) => x.unit, s.low.size > 0, 'b')),
      h('tr', {}, h('td', {}, '합계'), ...cells((x) => x.total, s.low.size > 0)),
      ...((alone) => (alone ? [h('tr', {}, h('td', {}, '이 부품만 주문하면 한 개의 값'), ...cells((x) => alone[s.at.indexOf(x)]!, s.low.size > 0))] : []))(aloneAt(s)),
    ),
  );
}
/** 막대의 토막이 이보다 넓어야 이름까지 적는다(좁으면 몫만 — 차례는 위의 표와 같다) */
const NAMED = 0.3;
/** 몫의 막대. 같은 수가 표에 있으므로 화면 읽기 프로그램에는 감춘다 */
function bars(s: Solved): HTMLElement[] {
  if (!s.at.some((x) => x.unit > 0)) return [];
  return [
    h(
      'div',
      { class: 'co-chart', 'aria-hidden': 'true' },
      ...s.at.map((x) => {
        const all = COST_PARTS.reduce((n, k) => n + x.exact[k], 0);
        return h(
          'div',
          { class: 'qu-line' },
          h('div', { class: 'qu-name' }, counted(x.count)),
          h('div', { class: 'co-bar' }, ...COST_PARTS.flatMap((k, i) => (all > 0 && x.exact[k] > 0 ? [h('span', { class: `co-${i}`, style: `flex-grow:${((x.exact[k] / all) * 100).toFixed(3)}` }, ...(x.exact[k] / all >= NAMED ? [h('span', {}, PART[k]), ' '] : []), ...(x.exact[k] / all >= 0.1 ? [file(percent(x.exact[k] / all))] : []))] : []))),
        );
      }),
    ),
  ];
}

/** 640차: 최소 주문 금액을 채운 개수와, 몇 개부터 채우지 않아도 되나 */
function leastSays(s: Solved): string[] {
  const { ask } = s.doc;
  if (!ask.least) return [];
  const from = enoughAt(ask);
  const joint = ask.runs.some((r) => (r.share ?? 1) > 1);
  return [
    s.at.some((x) => x.exact.least > 0)
      ? from === null
        ? `주문 하나가 ${money(ask.least, s.shop)}보다 적으면 그만큼 올려 받는 값입니다.`
        : `주문 하나가 ${money(ask.least, s.shop)}보다 적으면 그만큼 올려 받는 값입니다. ${fmtInt(from)}개부터는 올리지 않습니다.`
      : `모든 개수의 합계가 최소 주문 금액(${money(ask.least, s.shop)}) 이상입니다.`,
    ...(joint && s.quote.others === null ? ['함께 주문하는 다른 부품의 합계를 넣지 않아, 이 부품만으로 최소 주문 금액을 채우게 셈했습니다.'] : []),
  ];
}

function answer(s: Solved, screen: boolean, u: string): HTMLElement[] {
  const { ask } = s.doc;
  const title = (t: string): HTMLElement => (screen ? h('h3', { class: 'ce-head' }, t) : h('h2', {}, t));
  const note = (...c: (Node | string)[]): HTMLElement => h('p', { class: screen ? 'ce-note' : 'sheet-note' }, ...c);
  const items = (...c: HTMLElement[]): HTMLElement => h('ul', { class: screen ? 'rs-why' : null }, ...c);
  const li = (...c: (Node | string)[]): HTMLElement => h('li', {}, ...c);
  const wrap = (t: HTMLElement): HTMLElement => h('div', { class: screen ? 'table-wrap' : null }, t);
  const many = s.progs.length > 1;

  // ── 넣지 않은 것 ──
  const who = (x: CostLack): string => ('run' in x ? (many ? s.progs[x.run]!.name : '') : 'tool' in x ? toolText(s.doc.tools[x.tool]!.tool) : 'line' in x ? s.quote.lines[x.line]!.name || String(x.line + 1) : '');
  const kinds = [...new Set(s.lacks.map((x) => x.what))].filter((k) => k !== 'setupRate' || !s.lacks.some((x) => x.what === 'rate'));
  const missing = kinds.map((k) => {
    const names = s.lacks.filter((x) => x.what === k).map(who).filter(Boolean);
    return li(h('span', {}, LACK[k][0]), ...(names.length ? [': ', file(names.join(', '))] : []));
  });

  // ── 가장 드는 것 ──
  const top = s.at.map((x) => {
    const all = COST_PARTS.reduce((n, k) => n + x.exact[k], 0);
    const l = COST_PARTS.filter((k) => k !== 'profit' && k !== 'least' && x.exact[k] > 0).sort((a, b) => x.exact[b] - x.exact[a]).slice(0, 3);
    return l.length ? li(h('b', {}, counted(x.count)), ': ', ...l.flatMap((k, i) => [...(i ? [' · '] : []), h('span', {}, PART[k]), ' ', file(percent(x.exact[k] / all))])) : null;
  }).filter((x) => x !== null);

  // ── 예상과 실제 ──
  const runs = s.progs.map((x, i) => ({ x, r: ask.runs[i]! }));
  const real = runs.flatMap(({ x, r }) => (r.guess || !(x.sec > 0) ? [] : [li(file(x.name), ' ', h('span', {}, `실제 ${minutes((r.sec ?? 0) / 60)}분은 예상 ${minutes(x.sec / 60)}분의 ${fmtNum((r.sec ?? 0) / x.sec, 2)}배입니다.`), ' ', h('span', {}, `실제 시간은 도는 시간에만 썼습니다. 공구의 몫은 프로그램에 적힌 이송으로 깎는 시간(${minutes(cutting(x) / 60)}분) · 길이 · 구멍 수로 셈했습니다.`))]));
  /** 깎는 시간보다 짧은 실제 시간: 잘못 넣었거나 이송을 올려 돌린 것이다 */
  const quick = runs.flatMap(({ x, r }) => (r.guess || !((r.sec ?? 0) < cutting(x) * (1 - 1e-6)) ? [] : [note(file(x.name), ' ', h('b', {}, `실제 시간 ${minutes((r.sec ?? 0) / 60)}분이 적힌 이송으로 깎는 시간 ${minutes(cutting(x) / 60)}분보다 짧습니다.`), ' ', h('span', {}, '분으로 맞게 넣었는지 확인하십시오. 이송을 올려 돌렸다면 공구의 수명도 그 이송에서의 값으로 넣으십시오.'))]));
  const guessed = runs.some(({ r }) => r.guess && r.sec! > 0 && (r.rate ?? 0) > 0);
  const stretch = guessed
    ? [
        wrap(
          h(
            'table',
            { class: screen ? 'grid ce-table' : null, 'aria-label': '예상 시간이 실제와 다를 때' },
            h('thead', {}, h('tr', {}, h('th', {}, '도는 시간이'), ...s.at.map((x) => h('th', { class: 'num' }, counted(x.count))))),
            h('tbody', {}, ...STRETCH.map((v) => h('tr', {}, h('td', {}, `예상보다 ${v}% 길면`), ...s.at.map((x) => {
              const more = costAt(ask, x.count, 1 + v / 100).unit - x.unit;
              return h('td', { class: 'num', translate: 'no' }, `+${money(more, s.shop)}`, ...(x.unit > 0 ? [h('div', { class: 'ce-note' }, `+${percent(more / x.unit)}`)] : []));
            })))),
          ),
        ),
        note('도는 시간만 늘린 값입니다. 공구의 몫은 그대로입니다.'),
      ]
    : [];

  // ── 알아 둘 것 ──
  const swaps = runs.filter(({ x, r }) => r.guess && x.swaps[0] > 0 && !x.swaps[1]);
  const pots = runs.filter(({ r }) => r.per > 1);
  const weight = s.doc.weight;
  const notes = [
    ...(swaps.length ? [li(h('span', {}, '기계의 공구 교환 시간을 넣지 않아 예상 시간에 들지 않았습니다. 정보 탭의 「공구 교환 시간」에 넣거나 실제 시간을 넣으십시오:'), ' ', ...swaps.flatMap(({ x }, i) => [...(i ? [', '] : []), file(x.name), ' ', h('span', {}, `${fmtInt(x.swaps[0])}번`)]))] : []),
    ...(ask.runs.some((r) => r.guess) ? [li(h('span', {}, '예상 시간은 적힌 이송으로 셈한 것이라 실제보다 짧기 쉽습니다. 한 번 돌려 본 시간이 있으면 그것을 넣으십시오.'))] : []),
    ...(s.shop.setupRate === null && ask.runs.some((r) => (r.setup ?? 0) > 0 && r.setupRate) ? [li(h('span', {}, '준비의 시간당 값을 넣지 않아 기계의 시간당 값으로 셈했습니다.'))] : []),
    ...pots.flatMap(({ x, r }) => [li(file(x.name), ' ', h('span', {}, `한 번에 ${fmtInt(r.per)}개를 만들므로 ${fmtInt(s.at[0]!.count)}개면 ${fmtInt(s.at[0]!.turns[s.progs.indexOf(x)]!)}번 돕니다. 모자란 판도 한 번으로 셉니다.`))]),
    ...(weight !== null ? [li(h('span', {}, `소재 한 개의 무게 ${fmtNum(weight, 3)} kg`), ...(u === 'in' || u === 'inch' ? [' ', file(`(${fmtNum(inPounds(weight), 3)} lb)`)] : []))] : []),
    ...runs.flatMap(({ x, r }) => ((r.share ?? 1) > 1 ? [li(file(x.name), ' ', h('span', {}, `준비를 함께 쓰는 부품이 똑같이 나눠 가진 값입니다(부품의 종류: ${fmtInt(r.share!)}). 함께 주문하지 않으면 「이 부품만 주문하면」의 값이 됩니다.`))] : [])),
    ...leastSays(s).map((t) => li(h('span', {}, t))),
    ...(s.shop.scrap === null ? [li(h('span', {}, '불량의 몫을 넣지 않아 모두 양품으로 봤습니다.'))] : [li(h('span', {}, '불량의 몫은 개수마다 드는 돈에만 셉니다. 준비처럼 한 번 드는 돈에는 곱하지 않습니다.'))]),
    ...(s.shop.profit === null ? [li(h('span', {}, '이익을 넣지 않아 원가입니다.'))] : []),
    li(h('span', {}, '세금은 들지 않은 값입니다. 합계는 반올림한 한 개의 값에 개수를 곱한 것입니다.')),
  ];
  return [
    ...(missing.length ? [h('p', { class: screen ? 'ud-error' : null }, h('b', {}, '넣지 않은 값이 있어 실제로는 「≥」 뒤의 값보다 더 듭니다.')), h('p', {}, '넣지 않은 것:'), items(...missing)] : []),
    ...quick,
    ...(screen ? [] : [title('개수마다 한 개의 값')]),
    wrap(table(s, screen ? 'grid ce-table' : null)),
    ...bars(s),
    ...(top.length ? [title('어디에 가장 드나'), items(...top)] : []),
    ...(stretch.length || real.length ? [title('예상 시간이 실제와 다르면'), ...(real.length ? [items(...real)] : []), ...stretch] : []),
    title('알아 둘 것'),
    items(...notes),
    note('공구의 몫은 깎은 시간 · 길이 · 구멍 수를 수명으로 나누고, 날 하나의 값(값 × 꽂는 인서트 ÷ 쓰는 횟수)을 곱한 것입니다. 홀더와 커터 몸통은 들지 않습니다.'),
  ];
}

// ───────────────────────── 종이와 표 ─────────────────────────

const today = (): string => new Date().toLocaleDateString(screenLanguage());
function facts(q: Pick<Quote, 'part' | 'to'>): HTMLElement {
  return h('p', {}, ...(q.part ? [h('span', {}, '부품'), ': ', file(q.part), ' · '] : []), ...(q.to ? [ h('span', {}, '받는 곳'), ': ', file(q.to), ' · '] : []), h('span', {}, '날짜'), ': ', file(today()));
}
/** 고객에게 줄 종이: 개수 · 단가 · 합계만 */
function forCustomer(s: Solved): HTMLElement[] {
  const low = s.low.size > 0;
  const alone = aloneAt(s);
  return [
    h('h1', {}, '견적서'),
    facts(s.quote),
    h('table', { 'aria-label': '견적서' }, h('thead', {}, h('tr', {}, ...['개수', '단가', '합계', ...(alone ? ['이 부품만 주문할 때의 단가'] : [])].map((t) => h('th', { class: 'num' }, t)))), h('tbody', {}, ...s.at.map((x, i) => h('tr', {}, h('td', { class: 'num', translate: 'no' }, fmtInt(x.count)), h('td', { class: 'num', translate: 'no' }, sum(s, x.unit, low)), h('td', { class: 'num', translate: 'no' }, sum(s, x.total, low)), ...(alone ? [h('td', { class: 'num', translate: 'no' }, sum(s, alone[i]!, low))] : []))))),
    ...(alone ? [h('p', { class: 'sheet-note' }, h('b', {}, '단가와 합계는 다른 부품과 함께 주문할 때의 값입니다.'))] : []),
    h('p', { class: 'sheet-note' }, h('span', {}, '세금은 들지 않은 값입니다.'), ...(low ? [' ', h('b', {}, '「≥」는 아직 정하지 못한 값이 있어 더 들 수 있다는 뜻입니다.')] : [])),
  ];
}
/** 안에서 볼 종이의 근거: 프로그램과 공구 */
function basis(s: Solved, d: NcDoc): HTMLElement[] {
  const cell = (c: LoadCell): HTMLElement => (typeof c === 'string' ? h('td', {}, c) : 'file' in c ? h('td', { class: 'wrap', translate: 'no' }, c.file) : 'line' in c ? h('td', {}) : h('td', { class: 'num', translate: 'no' }, fmtNum(c[0], c[1])));
  return [runTable(s), toolTable(s, d)].flatMap(([name, rows]) => [h('h2', {}, name), h('table', { 'aria-label': name }, h('thead', {}, h('tr', {}, ...rows[0]!.map((c) => h('th', {}, c as string)))), h('tbody', {}, ...rows.slice(1).map((r) => h('tr', {}, ...r.map(cell)))))]);
}

type Sheet = [name: string, rows: LoadCell[][]];
const low = (s: Solved): LoadCell => (s.low.size ? '넣지 않은 값이 있어 더 듦' : '');
const customerTable = (s: Solved): LoadCell[][] => {
  const places = placesOf(s.shop);
  const alone = aloneAt(s);
  return [['부품', '개수', '단가', '합계', '통화', '비고', ...(alone ? ['이 부품만 주문할 때의 단가'] : [])], ...s.at.map((x, i): LoadCell[] => [{ file: s.quote.part }, [x.count, 0], [x.unit, places], [x.total, places], { file: s.shop.currency }, low(s), ...(alone ? [[alone[i]!, places] satisfies LoadCell] : [])])];
};
function runTable({ progs, doc }: Solved): Sheet {
  const min = (v: number | null): LoadCell => (v === null ? '' : [v / 60, 2]);
  return ['프로그램', [['프로그램', '예상 시간(분)', '깎는 시간(분)', '실제 시간(분)', '갈아 끼우기(분)', '준비(분)', '한 번에 만드는 개수', '시간당 값', '준비를 함께 쓰는 부품(가지)'], ...progs.map((x, i): LoadCell[] => {
    const r = doc.ask.runs[i]!;
    return [{ file: x.name }, min(x.sec), min(cutting(x)), r.guess ? '' : min(r.sec), min(r.load), min(r.setup), [r.per, 0], r.rate === null ? '' : [r.rate, 3], [r.share ?? 1, 0]];
  })]];
}
function toolTable({ progs, doc }: Solved, d: NcDoc): Sheet {
  const units = lifeUnits(d);
  return ['공구', [['공구', '프로그램', '값', '꽂는 인서트', '쓰는 횟수(코너)', '수명', '단위', '한 번 돌 때 닳는 몫(%)'], ...doc.tools.flatMap(({ tool }, i) =>
    doc.ask.tools[i]!.uses.map(({ run, worn }): LoadCell[] => {
      const t = doc.ask.tools[i]!;
      const life = kitLife(tool);
      return [{ file: toolText(tool) }, { file: progs[run]!.name }, t.price === null ? '' : [t.price, 3], [t.inserts, 0], [t.edges, 0], life ? [life.value / units[life.by][1], 3] : '', life ? units[life.by][0] : '', worn === null ? '' : [worn * 100, 3]];
    }),
  )]];
}
/** 안에서 볼 CSV와 엑셀: 견적 · 프로그램 · 공구 · 넣지 않은 것 */
function costTables(s: Solved, d: NcDoc, u: string): Sheet[] {
  const places = placesOf(s.shop);
  const { stock } = s.quote;
  const alone = aloneAt(s);
  return [
    ['견적', [['개수', ...COST_PARTS.map((k) => PART[k]), priced(s) ? '한 개의 값' : '한 개의 원가', '합계', '통화', '비고', ...(alone ? ['이 부품만 주문하면 한 개의 값'] : [])], ...s.at.map((x, i): LoadCell[] => [[x.count, 0], ...COST_PARTS.map((k): LoadCell => [x.parts[k], places]), [x.unit, places], [x.total, places], { file: s.shop.currency }, low(s), ...(alone ? [[alone[i]!, places] satisfies LoadCell] : [])])]],
    runTable(s),
    toolTable(s, d),
    ['그 밖', [['항목', '값', '드는 때'], [stock.by === 'piece' ? '소재 한 개의 값' : '소재 한 개의 무게(kg)', stock.by === 'piece' ? (stock.piece === null ? '' : [stock.piece, 3]) : s.doc.weight === null ? '' : [s.doc.weight, 4], '부품마다'], ...(stock.by === 'weight' ? SIZES[stock.shape].map(([, name], k): LoadCell[] => [name, stock.size[k] ? [stock.size[k]!, 4] : '', { file: u }]).concat([['톱질 여유', [stock.saw ?? 0, 4], { file: u }]]) : []), ...s.quote.lines.map((x): LoadCell[] => [{ file: x.name }, x.value === null ? '' : [x.value, 3], x.by === 'lot' ? '주문마다 한 번' : '부품마다']), ['불량의 몫(%)', s.shop.scrap === null ? '' : [s.shop.scrap, 2], ''], ['이익(%)', s.shop.profit === null ? '' : [s.shop.profit, 2], s.shop.margin ? '판매가의 몫' : '원가에 더하기'], ...(s.shop.least === null ? [] : [['최소 주문 금액', [s.shop.least, 3], '주문마다 한 번'] satisfies LoadCell[]]), ...(s.doc.ask.others ? [['함께 주문하는 다른 부품의 합계', [s.doc.ask.others, 3], '주문마다 한 번'] satisfies LoadCell[]] : [])]],
    ...(s.lacks.length ? [['넣지 않은 것', [['넣지 않은 것', '어디'], ...s.lacks.map((x): LoadCell[] => [LACK[x.what][0], 'run' in x ? { file: s.progs[x.run]!.name } : 'tool' in x ? { file: toolText(s.doc.tools[x.tool]!.tool) } : 'line' in x ? { file: s.quote.lines[x.line]!.name } : ''])]] satisfies Sheet] : []),
  ];
}
