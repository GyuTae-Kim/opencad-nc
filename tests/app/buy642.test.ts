// @vitest-environment jsdom
/**
 * 642차: 「소재 고르기」 상자(src/app/buy-ui.ts). 셈의 답은 tests/buy642.test.ts가 본다. 여기서는 넣지 않은 값을 짐작하지 않는지, 붙여 넣은 표와 고친 칸이 바른 물음이 되는지, 통화를 바꾸면 값으로 고르지 않는지,
 * 견적에 넘기는지, 기억하는지, 네 언어에 한국어가 남지 않는지 본다.
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { startBuy } from '../../src/app/buy-ui';
import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { startKit } from '../../src/app/kit-ui';
import type { InfoPanel } from '../../src/app/panel-info';
import { parseForView } from '../../src/app/payload';
import { defaultSettings } from '../../src/app/settings';
import * as sheet from '../../src/app/sheet';

const TURN = 'G21 G18 G90\nT0101\nG97 S800 M3\nG0 X52. Z2.\nG1 Z0. F0.2\nX-1.6\nG0 X40. Z2.\nG1 Z-90.\nX50.\nG0 Z2.\nM30\n';
const PLATE = 'BEGIN PGM A MM\nBLK FORM 0.1 Z X+0 Y+0 Z-10\nBLK FORM 0.2 X+40 Y+30 Z+0\nTOOL CALL 1 Z S1000 ; D10 END MILL\nL X+0 Y+0 Z+5 R0 FMAX M3\nL Z-5 F400\nL X+40\nL Z+50 R0 FMAX M30\nEND PGM A MM\n';
let doc: NcDoc;
const panel = (): InfoPanel => ({ doc, body: document.querySelector('main')!, host: { doc, settings: defaultSettings(), touch: false } }) as unknown as InfoPanel;
function open(text: string, name = 'shaft.nc', o: object = { dialect: 'fanuc', lathe: true }): void {
  document.body.innerHTML = '<div id="app"><main></main></div>';
  const bytes = new TextEncoder().encode(text);
  doc = createDoc(name, bytes.length, parseForView(name, bytes.slice(), o));
  startKit(doc);
  startBuy(panel(), doc);
}
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const at = (label: string): HTMLInputElement => box().querySelector<HTMLInputElement>(`[aria-label="${label}"]:is(input, select, textarea)`)!;
const set = (label: string, v: string): void => {
  at(label).value = v;
  at(label).dispatchEvent(new Event('change'));
};
const button = (t: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === t)!;
const rows = (name: string): string[] => [...box().querySelectorAll(`table[aria-label="${name}"] tbody tr`)].map((r) => [...r.children].map((c) => c.textContent).join(' | '));
const said = (): string => box().querySelector('[role="status"]')!.textContent!;
const solved = (): Promise<void> => vi.waitFor(() => expect([said(), box().querySelector('table[aria-label="한 가지만 살 때"], table[aria-label="자르는 차례"]') !== null]).toEqual(['', true]), { timeout: 10_000 });
/** 화면의 글마다 네 언어에서 한국어가 남는 것(화면의 번역층과 같은 셈으로) */
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"], [data-i18n-skip]')) out.push(walk.currentNode.textContent!);
  for (const x of root.querySelectorAll('[aria-label], [placeholder]')) for (const k of ['aria-label', 'placeholder']) if (x.getAttribute(k)) out.push(x.getAttribute(k)!);
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l)) ? [`${l}: ${x}`] : [])));
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());
afterAll(() => {
  localStorage.clear();
  document.body.replaceChildren();
});

it('짐작하지 않고 묻는다. 표를 붙여 넣으면 가장 싼 섞음과 자르는 차례가 나오고, 견적으로 넘어간다', async () => {
  open(TURN);
  expect([said(), left(box())]).toEqual(['넣지 않은 값: 부품의 지름, 부품의 길이, 만들 개수, 톱날 폭, 살 수 있는 소재나 가진 토막', []]);
  for (const [k, v] of [['부품의 지름', '48'], ['부품의 길이', '90'], ['바깥면에서 깎을 여유(반지름에)', '1'], ['끝면마다 깎을 여유', '1'], ['토막마다 물려서 버리는 몫', '5'], ['만들 개수', '31'], ['톱날 폭', '3'], ['비중(g/cm³)', '7.85']]) set(k!, v!);
  // 토막 ø50 × 97. 읽지 못한 줄은 칸에 남는다
  at('붙여 넣을 소재 표(꼴, 크기, 길이, 값, 이름)').value = '꼴\t지름\t길이\t값\n둥근 봉\t50\t1000\t100000\tS45C\n둥근 봉\t50\t3000\t240000\n둥근 봉\t50\t100\t15000\n둥근 봉\t49\t3000\t1000\n둥근 봉\t50';
  button('살 소재로 더하기').click();
  await solved();
  expect([at('붙여 넣을 소재 표(꼴, 크기, 길이, 값, 이름)').value, box().querySelector('.by-bad')!.textContent!.includes('지름과 길이가 있어야 합니다.'), at('살 소재 1의 이름').value]).toEqual(['둥근 봉\t50', true, 'S45C']);
  expect(rows('자르는 차례')).toEqual([expect.stringMatching(/^1 \| 둥근 봉 ø50 × 3,000 \| 1 \| 30 \| 97 \| — \| /), expect.stringMatching(/^2 \| 둥근 봉 ø50 × 100 \| 1 \| 1 \| 97 \| — \| /)]);
  expect(box().textContent).toContain('사는 값 ₩255,000 — 부품 하나에 ₩8,226');
  expect(rows('한 가지만 살 때').map((r) => r.split(' | ').slice(0, 4))).toEqual([['둥근 봉 ø50 × 1,000 S45C', '10', '4', '₩400,000'], ['둥근 봉 ø50 × 100', '1', '31', '₩465,000'], ['둥근 봉 ø50 × 3,000', '30', '2', '₩480,000']]);
  expect(box().textContent).toContain('지름이 1 mm 모자랍니다.');
  set('살 소재 2의 값', '80');
  set('살 소재 2의 값의 단위', 'kg');
  // ø50 × 3000 = 46.24 kg × 80 = 3 699원
  await solved();
  expect(rows('한 가지만 살 때')[0]).toMatch(/ø50 × 3,000 \| 30 \| 2 \| ₩7,398 \| /);
  const [table, printed] = [vi.spyOn(files, 'saveBuy').mockImplementation(() => {}), vi.spyOn(sheet, 'printNow').mockResolvedValue()];
  button('CSV로 저장').click();
  button('인쇄').click();
  await vi.waitFor(() => expect([table.mock.calls.length, printed.mock.calls.length]).toEqual([1, 1]));
  const paper = printed.mock.calls[0]![0] as HTMLElement;
  expect([table.mock.calls[0]![1].map(([n, r]) => [n, r.length]), left(box()), left(paper), paper.querySelectorAll('svg').length > 0]).toEqual([[['자르는 차례', 3], ['한 가지만 살 때', 5], ['넣은 값', 12]], [], [], true]);
  button('견적에 넣기').click();
  await vi.waitFor(() => expect(document.querySelector<HTMLInputElement>('[aria-label="소재 한 개의 값"]')?.value).toMatch(/^\d/));
  // 섞음: 3 m(3 699원) 하나와 100 mm(15 000원)보다 3 m 둘이 싸다. 7 397.6 ÷ 31
  expect(Number(document.querySelector<HTMLInputElement>('[aria-label="소재 한 개의 값"]')!.value)).toBeCloseTo(((Math.PI * 625 * 3000 * 7.85) / 1e6) * 80 * 2 / 31, 6);
  // 통화를 바꾸면 표의 값으로 고르지 않는다. 넣은 값은 이 문서와 재질에서 기억한다
  localStorage.setItem('opencad-nc.cost', JSON.stringify({ ...JSON.parse(localStorage.getItem('opencad-nc.cost')!), shop: { currency: 'USD' } }));
  document.querySelector('.sc-back')!.remove();
  startBuy(panel(), doc);
  await solved();
  expect([at('부품의 지름').value, box().textContent!.includes('표의 값은 다른 통화로 넣은 것이라'), button('견적에 넣기').disabled, left(box())]).toEqual(['48', true, true, []]);
});

it('파일이 적은 소재에서 시작하고, 판은 자르는 차례를 번호로 적는다. 가진 토막으로 되면 사지 않는다', async () => {
  open(PLATE, 'plate.h', {});
  expect([at('넣는 크기의 뜻').value, at('부품의 X').value, at('부품의 Z').value]).toEqual(['blank', '40', '10']);
  set('만들 개수', '7');
  set('톱날 폭', '0');
  at('붙여 넣을 소재 표(꼴, 크기, 길이, 값, 이름)').value = '판 10x70x100 20';
  button('살 소재로 더하기').click();
  await solved();
  // 70 × 100에서 다섯, 둘째 판에서 둘: 판의 남는 쪽을 먼저 떼어 낸다
  expect(rows('자르는 차례').map((r) => r.split(' | ').slice(0, 4))).toEqual([['1', '판재 10 × 70 × 100', '1', '5'], ['2', '판재 10 × 70 × 100', '1', '2 (5개까지 나옴)']]);
  expect([box().querySelectorAll('.by-sheet svg').length, box().querySelectorAll('.by-steps li').length > 2, left(box())]).toEqual([2, true, []]);
  set('결의 방향', '0');
  await solved();
  expect(rows('자르는 차례')[0]!.split(' | ')[3]).toBe('4');
  button('가진 토막 한 줄 더하기').click();
  for (const [k, v] of [['가진 토막 1의 꼴', 'sheet'], ['가진 토막 1의 두께', '12'], ['가진 토막 1의 폭', '200'], ['가진 토막 1의 길이', '300']]) set(k!, v!);
  await vi.waitFor(() => expect(box().textContent).toContain('가진 토막만으로 모두 나옵니다. 살 것이 없습니다.'));
  // 크기를 파일이 적은 것보다 작게 고치면 말한다
  set('부품의 X', '39');
  await vi.waitFor(() => expect(box().textContent).toContain('파일이 적은 소재는 X 쪽이 40 mm인데 토막은 39 mm입니다.'));
  expect(left(box())).toEqual([]);
});

it('643차: 크기가 다른 부품을 한 봉이나 판에 섞어 자르고, 이 부품의 몫만 견적에 넣는다. 파이프도 고른다', async () => {
  open(TURN);
  for (const [k, v] of [['부품의 꼴', 'tube'], ['넣는 크기의 뜻', 'blank'], ['부품의 바깥지름', '50'], ['부품의 안지름', '50'], ['부품의 길이', '600'], ['만들 개수', '3'], ['톱날 폭', '0'], ['비중(g/cm³)', '7.85']]) set(k!, v!);
  expect(said()).toContain('바깥지름보다 작은 안지름');
  set('부품의 안지름', '30');
  at('붙여 넣을 소재 표(꼴, 크기, 길이, 값, 이름)').value = '파이프 50 x 10T x 1000 10\n판 60x600x2000 500\n둥근 봉 50 1000 40';
  button('살 소재로 더하기').click();
  button('함께 자를 부품 한 줄 더하기').click();
  expect(said()).toContain('함께 자를 부품 1의 크기와 개수');
  for (const [k, v] of [['바깥지름', '48'], ['안지름', '30'], ['길이', '400'], ['개수', '3'], ['이름', 'RING']]) set(`함께 자를 부품 1의 ${k}`, v!);
  await vi.waitFor(() => expect([said(), rows('섞어 자르는 차례').length]).toEqual(['', 1]));
  expect(rows('섞어 자르는 차례')[0]).toBe('1 | 파이프 ø50 / ø30 × 1,000 | 3 | 부품 1 shaft.nc 600 × 1부품 2 RING 400 × 1 | —');
  expect([box().textContent!.includes('사는 값 ₩30'), box().querySelectorAll('.by-bar svg').length, left(box())]).toEqual([true, 1, []]);
  const [table, printed] = [vi.spyOn(files, 'saveBuy').mockImplementation(() => {}), vi.spyOn(sheet, 'printNow').mockResolvedValue()];
  button('CSV로 저장').click();
  button('인쇄').click();
  await vi.waitFor(() => expect([table.mock.calls.length, printed.mock.calls.length]).toEqual([1, 1]));
  expect([table.mock.calls[0]![1].map(([n, r]) => [n, r.length]), left(printed.mock.calls[0]![0] as HTMLElement)]).toEqual([[['함께 자르는 부품', 3], ['섞어 자르는 차례', 3], ['넣은 값', 7]], []]);
  // 이 부품의 몫: 부피로 1600 × 600 : 1404 × 400 → 30원의 63.1%를 셋으로
  button('견적에 넣기').click();
  await vi.waitFor(() => expect(document.querySelector<HTMLInputElement>('[aria-label="소재 한 개의 값"]')?.value).toMatch(/^\d/));
  expect(Number(document.querySelector<HTMLInputElement>('[aria-label="소재 한 개의 값"]')!.value)).toBeCloseTo((30 * 960_000) / (960_000 + 561_600) / 3, 6);
  // 644차: 판이 싸면 판에서 함께 자른다. 배치와 톱질의 차례가 그림 · 글 · 표에 함께 있다
  document.querySelector('.sc-back')!.remove();
  startBuy(panel(), doc);
  set('살 소재 2의 값', '5');
  await vi.waitFor(() => expect(rows('섞어 자르는 차례')[0]).toMatch(/^1 \| 판재 60 × 600 × 2,000 \| 1 \| 부품 1 shaft\.nc 폭 .+, 3개부품 2 RING 폭 .+, 3개 \| [\d,]+ × [\d,]+ 남김$/));
  expect([box().querySelectorAll('.by-sheet svg .by-part').length, box().querySelectorAll('.by-steps li').length > 2, left(box())]).toEqual([6, true, []]);
  table.mockClear();
  button('CSV로 저장').click();
  await vi.waitFor(() => expect(table.mock.calls.length).toBe(1));
  expect(table.mock.calls[0]![1].map(([n]) => n)).toEqual(['함께 자르는 부품', '섞어 자르는 차례', '판의 배치', '톱질의 차례', '넣은 값']);
  // 다시 열어도 남고, 다른 문서에서 이 부품을 골라 더할 수 있다
  document.querySelector('.sc-back')!.remove();
  startBuy(panel(), doc);
  expect(at('함께 자를 부품 1의 이름').value).toBe('RING');
  open(TURN, 'other.nc');
  at('기억한 부품에서 더하기').value = '0';
  at('기억한 부품에서 더하기').dispatchEvent(new Event('change'));
  expect([at('함께 자를 부품 1의 이름').value, at('함께 자를 부품 1의 길이').value, at('함께 자를 부품 1의 개수').value]).toEqual(['shaft.nc', '600', '3']);
});


it('655차: 선반 프로그램이 잘라 떨구는 부품의 값을 단추로 채우고, 봉마다의 수는 물려 남는 길이를 넣어야 셈한다', async () => {
  const OFF = TURN.replace('Z-90.', 'Z-46.').replace('M30\n', 'T0505 (CUT OFF W=3)\nG0 X54. Z-46.\nG1 X0. F0.05\nG0 X60.\nM30\n');
  open(OFF, 'ring.nc');
  expect(box().textContent).toContain('13번째 줄에서 부품을 잘라 떨굽니다. 날의 폭 3 mm, 다 깎은 앞면에서 잘라 낸 뒷면까지 43 mm');
  button('잘라 떨구는 값으로 채우기').click();
  // 소재를 모르는 글이라 지름은 묻는다
  expect([said(), at('자르는 법').value, at('부품의 길이').value, at('절단 폭').value, document.activeElement === at('마지막에 물려 남는 길이'), at('톱날 폭'), at('결의 방향')]).toEqual(['넣지 않은 값: 부품의 지름, 만들 개수, 마지막에 물려 남는 길이, 살 수 있는 소재나 가진 토막', 'bar', '43', '3', true, null, null]);
  for (const [k, v] of [['부품의 지름', '48'], ['바깥면에서 깎을 여유(반지름에)', '1'], ['앞면에서 깎을 여유', '1'], ['만들 개수', '45'], ['마지막에 물려 남는 길이', '60']]) set(k!, v!);
  at('붙여 넣을 소재 표(꼴, 크기, 길이, 값, 이름)').value = '둥근 봉 50 1000 100\n둥근 봉 50 997 50\n판 60 1000 2000 1';
  button('살 소재로 더하기').click();
  await solved();
  // 한 개에 44 + 3. (1000 − 60) ÷ 47 = 20, 997에서는 19. 45개는 997의 것 셋(57개)이 싸다. 남는 것은 척에 물렸던 것까지: 997 − 19 × 47 = 104, 마지막 봉은 7개만 잘라 668
  expect(rows('한 가지만 살 때').map((r) => r.split(' | ').slice(0, 4))).toEqual([['둥근 봉 ø50 × 997', '19', '3', '₩150'], ['둥근 봉 ø50 × 1,000', '20', '3', '₩300']]);
  expect(rows('자르는 차례').map((r) => r.split(' | ').slice(1, 6))).toEqual([['둥근 봉 ø50 × 997', '2', '19', '44', '104 버림'], ['둥근 봉 ø50 × 997', '1', '7 (19개까지 나옴)', '44', '668 남김']]);
  for (const t of ['판은 척에 물려 하나씩 잘라 떨굴 수 없습니다.', '척 쪽의 60 mm만큼은 마지막까지 물려 있습니다.', '마지막 부품에도 절단 폭을 셌습니다.']) expect(box().textContent).toContain(t);
  const [table, printed] = [vi.spyOn(files, 'saveBuy').mockImplementation(() => {}), vi.spyOn(sheet, 'printNow').mockResolvedValue()];
  button('CSV로 저장').click();
  button('인쇄').click();
  await vi.waitFor(() => expect([table.mock.calls.length, printed.mock.calls.length]).toEqual([1, 1]), { timeout: 10_000 });
  const paper = printed.mock.calls[0]![0] as HTMLElement;
  expect([table.mock.calls[0]![1].at(-1)![1].map((r) => r[0]).filter((t) => /폭|남는|끝/.test(String(t))), paper.textContent!.includes('절단 폭 3 mm · 마지막에 물려 남는 길이 60 mm'), left(box()), left(paper)]).toEqual([['절단 폭', '마지막에 물려 남는 길이'], true, [], []]);
  // 절단 바이트는 부품의 뒷면을 지나 제 폭만큼 더 간다: 그것은 토막이 작은 것이 아니다
  expect(box().textContent).not.toContain('토막이 프로그램에 견줘 작습니다.');
  set('부품의 길이', '30');
  await vi.waitFor(() => expect(box().textContent).toContain('Z 쪽으로 깎는 길이는 46 mm인데 부품 하나의 길이와 절단 폭을 더하면 34 mm입니다.'), { timeout: 10_000 });
  expect(left(box())).toEqual([]);
  // 다시 열어도 남고, 톱으로 되돌리면 톱날 폭을 묻는다
  document.querySelector('.sc-back')!.remove();
  startBuy(panel(), doc);
  expect([at('자르는 법').value, at('마지막에 물려 남는 길이').value]).toEqual(['bar', '60']);
  set('자르는 법', '');
  expect([said(), at('결의 방향') !== null, left(box())]).toEqual(['넣지 않은 값: 톱날 폭', true, []]);
});
