// @vitest-environment jsdom
/**
 * 639차: 「가공비 견적」 상자(src/app/cost-ui.ts). 셈의 답은 tests/cost639.test.ts가 본다. 여기서는 프로그램과 칸의 값이 바른 물음이 되는지, 고객에게 줄 것에 안의 값이 새지 않는지, 값을 기억하는지 본다.
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { startCost } from '../../src/app/cost-ui';
import { createDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { kitPrograms, setKitLife, startKit } from '../../src/app/kit-ui';
import type { InfoPanel } from '../../src/app/panel-info';
import { parseForView } from '../../src/app/payload';
import type { ParseRequest, ParseResponse } from '../../src/app/protocol';
import { defaultSettings } from '../../src/app/settings';
import * as sheet from '../../src/app/sheet';

class FakeWorker {
  onmessage: ((e: { data: ParseResponse }) => void) | null = null;
  postMessage(m: ParseRequest): void {
    queueMicrotask(() => this.onmessage!({ data: { id: m.id, type: 'done', result: parseForView(m.name, new Uint8Array(m.bytes), m.nc) } }));
  }
  terminate(): void {}
}
/** 100 mm를 F100으로 두 번: 깎는 데 2분 */
const A = 'G21 G90\nT1 M6 (T1 D10 END MILL)\nG0 X0 Y0 Z5\nZ0\nG1 X100. F100\nX0.\nG0 Z5.\nM30\n';

function box(text = A): { el: HTMLElement; set(label: string, v: string): void; press(t: string): void; rows(): string[]; said(): string } {
  document.body.innerHTML = '<div id="app"><main></main></div>';
  const bytes = new TextEncoder().encode(text);
  const d = createDoc('front.nc', bytes.length, parseForView('front.nc', bytes.slice(), { dialect: 'fanuc' }));
  startKit(d);
  setKitLife(kitPrograms(d)[0]!.tools[0]!, { by: 'min', value: 20 });
  startCost({ doc: d, body: document.querySelector('main')!, host: { doc: d, settings: defaultSettings(), touch: false } } as unknown as InfoPanel, d);
  const el = document.querySelector<HTMLElement>('.sc-box')!;
  return {
    el,
    set: (label, v) => {
      const at = el.querySelector<HTMLInputElement | HTMLSelectElement>(`:is(input, select)[aria-label="${label}"]`)!;
      at.value = v;
      at.dispatchEvent(new Event('change'));
    },
    press: (t) => [...el.querySelectorAll('button')].find((b) => b.textContent === t)!.click(),
    rows: () => [...el.querySelectorAll('.rs-body table[aria-label="개수마다 한 개의 값"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join(' | ')),
    said: () => el.querySelector('.rs-body')!.textContent!,
  };
}
const fill = (q: ReturnType<typeof box>): void => {
  q.set('기계의 시간당 값', '60000');
  q.set('1번째 프로그램 실제로 걸린 시간(분)', '3');
  q.set('1번째 프로그램 부품을 갈아 끼우는 시간(분)', '1');
  q.set('1번째 프로그램 준비 시간(분)', '30');
  q.set('1번째 공구 값', '40000');
  q.set('1번째 공구 하나를 쓰는 횟수(코너 수)', '4');
  q.set('소재의 값을 셈하는 법', 'piece');
  q.set('소재 한 개의 값', '2500');
};

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
afterAll(() => vi.unstubAllGlobals());

it('넣지 않은 것은 「≥」와 함께 말하고, 다 넣으면 개수마다의 몫과 값이 나온다. 받지 않는 값이 있으면 셈하지 않는다', () => {
  const q = box();
  expect(q.rows().at(-1)).toBe('합계 | ≥ ₩0 | ≥ ₩0 | ≥ ₩0');
  for (const t of ['기계의 시간당 값', '부품을 갈아 끼우는 시간', '준비 시간', '공구의 값: T1 D10 END MILL ø10', '소재의 값', '기계의 공구 교환 시간을 넣지 않아 예상 시간에 들지 않았습니다.']) expect(q.said()).toContain(t);
  fill(q);
  // 준비 30 000, 도는 3 000, 갈아 끼우기 1 000, 공구 2분 ÷ 20분 × 10 000, 소재 2 500
  const want = ['준비 | ₩30,000 | ₩3,000 | ₩300', '도는 시간 | ₩3,000 | ₩3,000 | ₩3,000', '갈아 끼우기 | ₩1,000 | ₩1,000 | ₩1,000', '공구의 닳은 몫 | ₩1,000 | ₩1,000 | ₩1,000', '소재 | ₩2,500 | ₩2,500 | ₩2,500', '한 개의 원가 | ₩37,500 | ₩10,500 | ₩7,800', '합계 | ₩37,500 | ₩105,000 | ₩780,000'];
  expect(q.rows()).toEqual(want);
  expect([q.said().includes('≥'), q.said().includes('1개: 준비 80% · 도는 시간 8% · 소재 6.7%')]).toEqual([false, true]);
  // 무게로: 100 × 20 × 47 + 톱질 3 mm, 비중 7.85, 1 kg에 2 000 → 1 570
  q.set('소재의 값을 셈하는 법', 'weight');
  expect(q.rows().at(-3)).toBe('소재 | ≥ ₩0 | ≥ ₩0 | ≥ ₩0');
  for (const [k, v] of [['소재의 폭', '100'], ['소재의 두께', '20'], ['소재의 자르는 길이', '47'], ['자를 때마다 더 드는 길이', '3'], ['비중(g/cm³)', '7.85'], ['무게의 단가', '2000']] as const) q.set(k, v);
  expect(q.rows().at(-3)).toBe('소재 | ₩1,570 | ₩1,570 | ₩1,570');
  q.set('불량의 몫(%)', '120');
  expect([q.said(), [...q.el.querySelectorAll<HTMLButtonElement>('.ud-actions button:disabled')].map((b) => b.textContent)]).toEqual(['받지 않는 값이 든 칸이 있습니다. 고치면 다시 셈합니다.', ['인쇄', 'CSV로 저장', '엑셀로 저장']]);
});

it('막 넣은 수명의 단위를 바꿔도 수명이 남고, 이름이 같은 파일 둘은 따로 켜고 끈다', async () => {
  const q = box();
  fill(q);
  const tool = (): string | undefined => q.rows().find((r) => r.startsWith('공구'));
  q.set('1번째 공구 수명', '');
  expect(tool()).toBe('공구의 닳은 몫 | ≥ ₩0 | ≥ ₩0 | ≥ ₩0');
  // 200 mm를 깎는다: 1 m면 5분의 1
  q.set('1번째 공구 수명', '1');
  q.set('1번째 공구 수명의 단위', 'len');
  expect(tool()).toBe('공구의 닳은 몫 | ₩2,000 | ₩2,000 | ₩2,000');
  const before = q.rows();
  const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementationOnce(function (this: HTMLInputElement) {
    Object.defineProperty(this, 'files', { value: [{ name: 'front.nc', arrayBuffer: async () => new TextEncoder().encode(A).buffer }] });
    this.dispatchEvent(new Event('change'));
  });
  q.press('다른 프로그램 더하기…');
  pick.mockRestore();
  const boxes = (): HTMLInputElement[] => [...q.el.querySelectorAll<HTMLInputElement>('.qu-check input')];
  await vi.waitFor(() => expect(boxes()).toHaveLength(2));
  expect(q.rows()).not.toEqual(before);
  boxes()[1]!.click();
  expect([boxes().map((x) => x.checked), q.rows()]).toEqual([[true, false], before]);
});

it('실제 시간은 도는 시간에만 쓴다고 말하고, 적힌 이송으로 깎는 시간보다 짧으면 두 값을 적어 알린다', () => {
  const q = box();
  fill(q);
  // 깎는 시간은 2분. 실제 3분이면 도는 시간만 바뀌고 공구의 몫은 그대로다
  expect(q.said()).toContain('실제 시간은 도는 시간에만 썼습니다. 공구의 몫은 프로그램에 적힌 이송으로 깎는 시간(2분) · 길이 · 구멍 수로 셈했습니다.');
  expect(q.said()).not.toContain('보다 짧습니다');
  const tool = q.rows()[3];
  q.set('1번째 프로그램 실제로 걸린 시간(분)', '1.5');
  expect([q.rows()[3], q.said().includes('front.nc 실제 시간 1.5분이 적힌 이송으로 깎는 시간 2분보다 짧습니다. 분으로 맞게 넣었는지 확인하십시오.')]).toEqual([tool, true]);
  // 예상 시간이면 길 때의 표가 있고, 도는 시간만 늘린 것이라고 적는다
  q.set('1번째 프로그램 실제로 걸린 시간(분)', '');
  expect([q.rows()[3], q.said().includes('도는 시간만 늘린 값입니다. 공구의 몫은 그대로입니다.')]).toEqual([tool, true]);
});

it('고객에게 줄 종이와 파일에는 개수와 단가와 합계만 담는다. 안에서 볼 것에는 모두 담는다', async () => {
  const q = box();
  fill(q);
  q.set('이익(%)', '20');
  q.set('이익을 셈하는 법', 'margin');
  q.set('견적을 낼 개수들', '10');
  q.set('부품 이름', 'BRACKET');
  const printed = vi.spyOn(sheet, 'printNow').mockResolvedValue();
  const saved = vi.spyOn(files, 'saveCost').mockImplementation(() => {});
  const page = async (): Promise<string> => {
    printed.mockClear();
    q.press('인쇄');
    await vi.waitFor(() => expect(printed).toHaveBeenCalled());
    return printed.mock.calls[0]![0].textContent!;
  };
  const table = async (): Promise<string> => {
    saved.mockClear();
    q.press('엑셀로 저장');
    await vi.waitFor(() => expect(saved).toHaveBeenCalled());
    return JSON.stringify(saved.mock.calls[0]!.slice(1));
  };
  // 10 500 ÷ 0.8 = 13 125
  const [all, sheets] = [await page(), await table()];
  for (const t of ['안에서 보는 종이입니다', '₩13,125', '₩2,625', 'T1 D10 END MILL', 'BRACKET']) expect(all).toContain(t);
  expect(sheets).toContain('"xlsx",false');
  q.set('담을 것', 'customer');
  const [mine, given] = [await page(), await table()];
  for (const t of ['견적서', '₩13,125', '₩131,250', 'BRACKET']) expect(mine).toContain(t);
  for (const t of ['2,625', '10,500', '3,000', '이익', '준비', '공구', '소재', 'front.nc']) expect(mine).not.toContain(t);
  expect(given).toBe('[[["견적",[["부품","개수","단가","합계","통화","비고"],[{"file":"BRACKET"},[10,0],[13125,0],[131250,0],{"file":"KRW"},""]]]],"xlsx",true]');
});

it('넣은 값을 기억한다: 기계와 공구의 값은 다른 문서에서도, 소재와 줄은 그 문서에서. 줄을 더하고 뺀다', () => {
  const q = box();
  fill(q);
  q.press('드는 것 더하기');
  expect(q.said()).toContain('그 밖에 드는 것의 값: 1');
  q.set('1번째 드는 것 이름', '아노다이징');
  q.set('1번째 드는 것 값', '5000');
  q.set('1번째 드는 것 드는 때', 'lot');
  expect(q.rows()[5]).toBe('그 밖 | ₩5,000 | ₩500 | ₩50');
  const again = box();
  expect([again.rows()[5], again.el.querySelector<HTMLInputElement>('[aria-label="1번째 드는 것 이름"]')!.value]).toEqual(['그 밖 | ₩5,000 | ₩500 | ₩50', '아노다이징']);
  const kept = JSON.parse(localStorage.getItem('opencad-nc.cost')!);
  expect([kept.shop.rate, kept.shop.currency, Object.values(kept.tools), Object.keys(kept.docs)]).toEqual([60000, 'KRW', [{ price: 40000, inserts: null, edges: 4 }], ['front.nc']]);
  again.press('빼기');
  expect(again.rows().some((r) => r.startsWith('그 밖'))).toBe(false);
});

it('준비를 나눠 갖는 부품과 최소 주문 금액: 표와 까닭, 고객에게 줄 종이에도 함께 주문할 때의 값이라고 적는다', async () => {
  const q = box();
  fill(q);
  q.set('1번째 프로그램 준비를 함께 쓰는 부품의 가짓수', '3');
  q.set('최소 주문 금액', '40000');
  // 준비 10 000 + 7 500 = 17 500 → 40 000까지 22 500을 채운다. 혼자면 37 500이라 2 500. 10 000 + 7 500 × 4 = 40 000
  expect(q.rows().slice(-4)).toEqual(['최소 주문 금액을 채우는 몫 | ₩22,500 | ₩0 | ₩0', '한 개의 값 | ₩40,000 | ₩8,500 | ₩7,600', '합계 | ₩40,000 | ₩85,000 | ₩760,000', '이 부품만 주문하면 한 개의 값 | ₩40,000 | ₩10,500 | ₩7,800']);
  for (const t of ['준비를 함께 쓰는 부품이 똑같이 나눠 가진 값입니다(부품의 종류: 3).', '주문 하나가 ₩40,000보다 적으면 그만큼 올려 받는 값입니다. 4개부터는 올리지 않습니다.', '함께 주문하는 다른 부품의 합계를 넣지 않아']) expect(q.said()).toContain(t);
  q.set('함께 주문하는 다른 부품의 합계', '30000');
  expect([q.rows().at(-3), q.said().includes('모든 개수의 합계가 최소 주문 금액(₩40,000) 이상입니다.')]).toEqual(['한 개의 원가 | ₩17,500 | ₩8,500 | ₩7,600', true]);
  q.set('담을 것', 'customer');
  const printed = vi.spyOn(sheet, 'printNow').mockResolvedValue();
  q.press('인쇄');
  await vi.waitFor(() => expect(printed).toHaveBeenCalled());
  const paper = printed.mock.calls[0]![0].textContent!;
  for (const t of ['이 부품만 주문할 때의 단가', '₩10,500', '단가와 합계는 다른 부품과 함께 주문할 때의 값입니다.']) expect(paper).toContain(t);
});

it('재질마다의 비중과 단가를 파일로 주고받는다. 통화가 다르면 단가는 받지 않고 그렇다고 말한다', async () => {
  const q = box();
  q.set('비중(g/cm³)', '7.85');
  q.set('무게의 단가', '2000');
  const saved = vi.spyOn(files, 'saveText').mockImplementation(() => {});
  q.press('비중과 단가 파일로 저장');
  await vi.waitFor(() => expect(saved).toHaveBeenCalled());
  const text = new TextDecoder().decode(saved.mock.calls[0]![2]);
  expect([saved.mock.calls[0]![1], JSON.parse(text)]).toEqual(['.material.json', { 'opencad-nc-material': 1, currency: 'KRW', materials: { '재질 1': { density: 7.85, price: 2000, pound: false } } }]);
  const give = async (t: string): Promise<void> => {
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementationOnce(function (this: HTMLInputElement) {
      Object.defineProperty(this, 'files', { value: [{ text: async () => t }] });
      this.dispatchEvent(new Event('change'));
    });
    q.press('비중과 단가 파일 열기…');
    pick.mockRestore();
    await vi.waitFor(() => expect(document.querySelector('.toast')?.textContent ?? '').not.toBe(''));
  };
  const shown = (): (string | undefined)[] => ['재질', '비중(g/cm³)', '무게의 단가'].map((k) => q.el.querySelector<HTMLInputElement>(`[aria-label="${k}"]`)?.value);
  await give(text.replace('KRW', 'USD').replace('재질 1', 'S45C').replace('7.85', '7.8'));
  expect([shown(), document.querySelector('.toast')!.textContent]).toEqual([['S45C', '7.8', ''], expect.stringContaining('파일의 통화가 지금 고른 통화와 달라 단가는 받지 않았습니다.')]);
  document.querySelector<HTMLElement>('.toast button')!.click();
  expect(shown()).toEqual(['S45C', '', '']);
  document.querySelector('.toast')?.remove();
  await give('{"a":1}');
  expect(document.querySelector('.toast')!.textContent).toContain('이 앱에서 저장한 비중과 단가 파일이 아닙니다.');
});

it('한 주문의 여러 부품: 부품을 담고, 이름이 같은 준비를 나누고, 견적서에는 부품마다의 줄과 합만 담는다', async () => {
  const q = box();
  fill(q);
  q.set('부품 이름', 'BRACKET');
  q.set('견적을 낼 개수들', '10');
  const rows = (): string[] => [...q.el.querySelectorAll('table[aria-label="한 주문의 부품들"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join(' | '));
  expect(rows()).toEqual([]);
  q.press('이 부품을 주문에 담기');
  // 누른 단추가 새로 그려져도 초점은 담은 줄에 있다
  expect(document.activeElement!.getAttribute('aria-label')).toBe('주문의 1번째 부품 개수');
  // 준비 30 000 ÷ 10 + 7 500
  expect(rows()).toEqual(['BRACKET | 10 | ₩10,500 | ₩105,000', '주문의 합계 |  |  | ₩105,000']);
  // 다른 문서에서 담은 부품: 같은 준비(30분)를 쓰고 한 개에 1 000
  const kept = JSON.parse(localStorage.getItem('opencad-nc.cost')!);
  const other = { ...kept.order[0], doc: 'cover.nc', part: 'COVER', count: 5, ask: { ...kept.order[0].ask, tools: [], stock: 1000, runs: [{ ...kept.order[0].ask.runs[0], sec: 0, load: 0 }] } };
  localStorage.setItem('opencad-nc.cost', JSON.stringify({ ...kept, order: [kept.order[0], other] }));
  const again = box();
  Object.assign(q, again);
  q.set('주문의 1번째 부품 준비의 이름', 'VISE');
  q.set('주문의 2번째 부품 준비의 이름', 'VISE');
  // 15 000 ÷ 10 + 7 500 · 15 000 ÷ 5 + 1 000
  expect([rows(), q.el.textContent!.includes('30분을 한 번만 세어 부품끼리 똑같이 나눴습니다(부품의 종류: 2).')]).toEqual([['BRACKET | 10 | ₩9,000 | ₩90,000', 'COVER | 5 | ₩4,000 | ₩20,000', '주문의 합계 |  |  | ₩110,000'], true]);
  // 연 부품의 값을 고치면 담은 것도 바뀌고, 최소 금액은 주문에서 한 번만 채운다
  q.set('소재 한 개의 값', '1500');
  q.set('최소 주문 금액', '120000');
  expect(rows()).toEqual(['BRACKET | 10 | ₩8,000 | ₩80,000', 'COVER | 5 | ₩4,000 | ₩20,000', '최소 주문 금액을 채우는 몫 |  |  | ₩20,000', '주문의 합계 |  |  | ₩120,000']);
  q.set('담을 것', 'order');
  const [printed, saved] = [vi.spyOn(sheet, 'printNow').mockResolvedValue(), vi.spyOn(files, 'saveCost').mockImplementation(() => {})];
  q.press('인쇄');
  q.press('CSV로 저장');
  await vi.waitFor(() => expect([printed.mock.calls.length, saved.mock.calls.length]).toEqual([1, 1]));
  const paper = printed.mock.calls[0]![0].textContent!;
  for (const t of ['견적서', 'BRACKET', 'COVER', '₩120,000', '이 부품들을 함께 주문할 때의 값입니다.']) expect(paper).toContain(t);
  for (const t of ['VISE', 'front.nc', '도는 시간', '소재']) expect(paper).not.toContain(t);
  expect([saved.mock.calls[0]![3], saved.mock.calls[0]![1][0]![1].length]).toEqual(['order', 5]);
  // 통화가 다른 부품은 더하지 않고 종이도 내지 않는다
  q.set('통화', 'USD');
  expect([q.el.textContent!.includes('통화가 달라 더하지 않은 부품이 있습니다.'), [...q.el.querySelectorAll('button')].find((b) => b.textContent === '인쇄')!.disabled]).toEqual([true, true]);
});
