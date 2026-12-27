/**
 * 639차: 가공비 견적의 셈(src/cost.ts)과, 프로그램과 넣은 값을 물음으로 옮기는 것(src/app/cost-doc.ts), 엑셀 파일(src/app/xlsx.ts). 답은 모두 손셈이다.
 * 무작위 견적을 분수로 따로 셈한 답과 견준 것은 README 639차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { costDoc, countsOf, type RunValues, type StockValues, type ToolValues } from '../src/app/cost-doc';
import { xlsxOf } from '../src/app/xlsx';
import { COST_PARTS, byWeight, costAt, costLacks, stockWeight, type CostAsk, type CostRun } from '../src/cost';

const run = (o: Partial<CostRun> = {}): CostRun => ({ sec: 600, guess: true, short: false, load: 120, setup: 1800, rate: 60000, setupRate: 60000, per: 1, ...o });
const ask = (o: Partial<CostAsk> = {}): CostAsk => ({ runs: [run()], tools: [], stock: 5000, lines: [], scrap: 0, profit: 0, margin: false, whole: false, step: 1, ...o });
const parts = (a: CostAsk, n: number, stretch?: number): number[] => {
  const x = costAt(a, n, stretch);
  return [...COST_PARTS.map((k) => x.parts[k]), x.unit, x.total];
};

describe('한 개의 값', () => {
  it('준비는 주문마다 한 번이라 개수로 나누고, 도는 시간 · 갈아 끼우기 · 소재는 개수마다 든다', () => {
    // 60 000원/시간: 준비 30분 30 000, 도는 10분 10 000, 갈아 끼우기 2분 2 000
    expect([parts(ask(), 1), parts(ask(), 10), parts(ask(), 100)]).toEqual([
      [30000, 10000, 2000, 0, 5000, 0, 0, 0, 47000, 47000],
      [3000, 10000, 2000, 0, 5000, 0, 0, 0, 20000, 200000],
      [300, 10000, 2000, 0, 5000, 0, 0, 0, 17300, 1730000],
    ]);
  });
  it('앞면과 뒷면을 더하고, 한 번에 여섯을 만들면 일곱 개에 두 번 돈다', () => {
    expect(parts(ask({ runs: [run(), run({ setup: 600, sec: 300, rate: 30000, setupRate: 20000 })], stock: 0 }), 10)).toEqual([3333, 12500, 3000, 0, 0, 0, 0, 0, 18833, 188330]);
    const six = ask({ runs: [run({ per: 6, setup: 0, load: 0 })], stock: 0 });
    expect([1, 6, 7, 12].map((n) => costAt(six, n).total)).toEqual([10000, 10002, 19999, 20004]);
    expect(costAt(six, 7).turns).toEqual([2]);
  });
  it('공구는 닳은 몫 × 값 × 꽂는 인서트 ÷ 코너 수, 불량은 1 ÷ (1 − 불량)으로 개수마다 드는 것에만, 이익은 두 가지로', () => {
    // 인서트 8 000원짜리 다섯, 코너 넷: 날 한 벌 10 000. 두 프로그램에서 5%와 20%
    const tool = { price: 8000, inserts: 5, edges: 4, uses: [{ run: 0, worn: 0.05, whole: 0.05 }, { run: 0, worn: 0.2, whole: 0.25 }] };
    expect([costAt(ask({ tools: [tool] }), 10).parts.tool, costAt(ask({ tools: [tool], whole: true }), 10).parts.tool]).toEqual([2500, 3000]);
    // 개수마다 17 000 + 1 000 = 18 000 → 10% 불량이면 2 000. 한 번 드는 고정구 50 000과 준비에는 곱하지 않는다
    const lines = [{ value: 50000, by: 'lot' as const }, { value: 1000, by: 'part' as const }];
    expect(parts(ask({ lines, scrap: 0.1 }), 10)).toEqual([3000, 10000, 2000, 0, 5000, 6000, 2000, 0, 28000, 280000]);
    expect([false, true].map((margin) => costAt(ask({ profit: 0.2, margin }), 10).unit)).toEqual([24000, 25000]);
  });
  it('줄의 합은 늘 한 개의 값이고, 합계는 그것에 개수를 곱한 것이다', () => {
    // 셋으로 나눈 준비 0.333과 소재 0.333, 이익 0.333…: 버리면 0.99
    const a = ask({ runs: [run({ setup: 60, sec: 0, load: 0, setupRate: 60 })], stock: 1 / 3, lines: [{ value: 1 / 3, by: 'part' }], step: 0.01 });
    expect(parts(a, 3)).toEqual([0.34, 0, 0, 0, 0.33, 0.33, 0, 0, 1, 3]);
    expect([0.001, 0.01, 1, 10, 100].map((step) => costAt(ask({ step, stock: 1234.5678 }), 7).unit)).toEqual([17520.282, 17520.28, 17520, 17520, 17500]);
  });
  it('실제로 잰 시간은 늘려 보지 않는다', () => {
    const a = ask({ runs: [run(), run({ guess: false, setup: 0 })] });
    expect(costAt(a, 10, 1.1).unit - costAt(a, 10).unit).toBe(1000);
  });
  it('넣지 않은 것은 0으로 더하고 무엇이 없는지 말한다. 0이라고 넣은 것은 묻지 않는다', () => {
    const none = ask({ runs: [run({ setup: null, load: null, rate: null, setupRate: null, short: true })], stock: null, lines: [{ value: null, by: 'lot' }], tools: [{ price: null, inserts: 1, edges: 1, uses: [{ run: 0, worn: null, whole: null }] }] });
    expect([costLacks(none).map((x) => x.what), costAt(none, 1).unit]).toEqual([['setup', 'short', 'load', 'rate', 'price', 'life', 'stock', 'line'], 0]);
    expect(costLacks(ask({ runs: [run({ setup: 0, load: 0, setupRate: null })], stock: 0, tools: [{ price: 0, inserts: 1, edges: 1, uses: [{ run: 0, worn: null, whole: null }] }] }))).toEqual([]);
  });
});

describe('소재', () => {
  it('무게는 자르는 길이에 톱질 여유를 더하고, 인치와 파운드를 바꾼다', () => {
    // 100 × 20 × (47 + 3) mm = 100 cm³ × 7.85 = 0.785 kg
    expect(stockWeight('box', [100, 20, 47], 3, 7.85, false)).toBeCloseTo(0.785, 12);
    expect([stockWeight('round', [50, 98], 2, 2.7, false), stockWeight('tube', [50, 30, 98], 2, 2.7, false), stockWeight('hex', [30, 98], 2, 2.7, false)]).toEqual([expect.closeTo((Math.PI * 25 ** 2 * 100 * 2.7) / 1e6, 12), expect.closeTo((Math.PI * (625 - 225) * 100 * 2.7) / 1e6, 12), expect.closeTo((((Math.sqrt(3) / 2) * 900 * 100) * 2.7) / 1e6, 12)]);
    // 1 inch³의 물 = 16.387 g
    expect([stockWeight('box', [1, 1, 1], 0, 1, true), byWeight(0.45359237, 7, true), byWeight(2, 7, false), stockWeight('tube', [30, 30, 10], 0, 1, false)]).toEqual([expect.closeTo(0.016387064, 12), 7, 14, null]);
  });
});

it('개수를 읽는다', () => {
  expect(['1, 10 100', '5/5/20', '', '0', '1.5', '2000000'].map(countsOf)).toEqual([[1, 10, 100], [5, 20], null, null, null, null]);
});

it('프로그램과 넣은 값을 물음으로: 분은 초로, 같은 공구는 한 번만 묻고, 번호뿐인 공구는 파일마다 따로 묻는다', () => {
  const use = (sec: number) => ({ tool: 1, sec, len: 0, holes: 0, blind: 0, calls: [0], h: [], d: [], pieces: [{ at: 0, sec, len: 0, holes: 0, rank: 2 as const }] });
  const tool = (id: string, by: 'name' | 'number', sec: number) => ({ number: 1, name: '', row: {}, id, by, key: id, use: use(sec) });
  const prog = (name: string, ...tools: object[]) => ({ name, sec: 100, nc: { units: 'mm', notices: [] }, tools, swaps: [1, 0], parts: null });
  const progs = [prog('a.nc', tool('D10', 'name', 60), tool('T5', 'number', 30)), prog('b.nc', tool('D10', 'name', 120), tool('T5', 'number', 30)), prog('c.nc', tool('D8', 'name', 1))] as never[];
  const own = (x: { name: string }): RunValues => ({ on: x.name !== 'c.nc', real: x.name === 'b.nc' ? 3 : null, per: null, setup: 15, load: null, rate: x.name === 'b.nc' ? 7 : null });
  const stock: StockValues = { by: 'piece', shape: 'box', size: [], saw: null, piece: 9 };
  const asked: string[] = [];
  const price = (key: string): ToolValues => {
    asked.push(key);
    return { price: 1, inserts: null, edges: 4 };
  };
  const { ask: a, tools } = costDoc(progs, own as never, price, () => ({ by: 'min', value: 15 }), stock, { density: null, price: null, pound: false }, [], { rate: 5, setupRate: null, scrap: 5, profit: null, margin: false, whole: false }, 1, false);
  expect([asked, tools.map((t) => t.runs)]).toEqual([['D10', 'a.nc T5', 'b.nc T5'], [[0, 1], [0], [1]]]);
  expect(a.runs).toEqual([
    { sec: 100, guess: true, short: false, load: null, setup: 900, rate: 5, setupRate: 5, per: 1 },
    { sec: 180, guess: false, short: false, load: null, setup: 900, rate: 7, setupRate: 7, per: 1 },
  ]);
  expect([a.tools[0]!.uses.map((x) => [x.run, x.worn, x.whole]), a.stock, a.scrap]).toEqual([[[0, 1 / 15, 1 / 15], [1, 2 / 15, 1 / 7]], 9, 0.05]);
});

it('엑셀: 수는 수로 담고, 글은 수식이 되지 않으며, 담을 수 없는 글자와 겹치는 시트 이름을 고친다', () => {
  const bytes = xlsxOf([{ name: '견적/1', rows: [['개수', '값'], [[10, 0], [1234.5, 2]], ['=1+1', 'a<b>&"\u0001\ud800']] }, { name: '견적1', rows: [['x']] }], new Date(2026, 0, 2));
  const text = new TextDecoder().decode(bytes);
  for (const t of ['<sheet name="견적1" sheetId="1"', '<sheet name="견적1 2" sheetId="2"', '<c r="A2" s="2"><v>10</v></c><c r="B2" s="4"><v>1234.5</v></c>', '<c r="A3" t="inlineStr"><is><t xml:space="preserve">=1+1</t></is></c>', '<t xml:space="preserve">a&lt;b&gt;&amp;&quot;</t>', 'formatCode="#,##0.00"', '[Content_Types].xml', 'xl/worksheets/sheet2.xml']) expect(text).toContain(t);
  expect(text).not.toContain('<f>');
});
