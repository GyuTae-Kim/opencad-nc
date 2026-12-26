// @vitest-environment jsdom
/**
 * 630차: 선반 프로그램을 한 파일로 합치는 상자(src/app/join-turn-ui.ts). 짓는 셈의 답은 tests/turnjoin630.test.ts가 본다.
 * 패널 자리에는 문서를 쥔 대역을 넣고, 해석 워커는 같은 해석을 바로 부른다.
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { translate } from '../../site/i18n.mjs';
import { createDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { startTurnJoin } from '../../src/app/join-turn-ui';
import { startNumber } from '../../src/app/number-ui';
import { startUnfold } from '../../src/app/unfold-ui';
import { parseForView } from '../../src/app/payload';
import type { ParseRequest, ParseResponse } from '../../src/app/protocol';
import { defaultSettings } from '../../src/app/settings';

class FakeWorker {
  onmessage: ((e: { data: ParseResponse }) => void) | null = null;
  postMessage(m: ParseRequest): void {
    queueMicrotask(() => this.onmessage!({ data: { id: m.id, type: 'done', result: parseForView(m.name, new Uint8Array(m.bytes), m.nc) } }));
  }
  terminate(): void {}
}
const enc = new TextEncoder();
const tool = (t: string, name: string, ...l: string[]): string => `(${t} - ${name})\n${t}\nG97 S800 M3\n${l.join('\n')}\nG0 X100. Z50.\n`;
const prog = (o: number, ...l: string[]): string => `%\nO${o}\nG21 G40 G99\nG50 S2000\n${l.join('')}M30\n%\n`;
const PIN = prog(1, tool('T0505', 'GROOVE W=3', 'G0 X54. Z-10.', 'G1 X42. F0.08', 'G0 X54.'), tool('T0303', 'CUT OFF', 'G0 X54. Z-33.', 'G1 X-1. F0.05', 'G0 X54.'));
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const button = (label: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === label)!;
const field = <T extends HTMLElement>(label: string): T => box().querySelector<T>(`:is(input, select)[aria-label="${label}"]`)!;
const put = (label: string, v: string): void => {
  const el = field<HTMLInputElement>(label);
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const left = (el: Element): string[] => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) out.push(walk.currentNode.textContent!);
  for (const x of el.querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  return [...new Set(out)].filter((x) => /[가-힣]/.test(x)).flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};
const open = (start: typeof startTurnJoin, text: string, name = 'pin.nc', dialect = 'fanuc'): void => {
  const nc = { dialect, lathe: true };
  const d = createDoc(name, text.length, parseForView(name, enc.encode(text), nc as never), nc as never);
  const app = document.createElement('div');
  app.id = 'app';
  document.body.replaceChildren(app);
  start({ host: { doc: d, settings: defaultSettings(), touch: false } } as never, d);
};
const give = async (name: string, text: string): Promise<void> => {
  const n = box().querySelectorAll('.jn-row').length;
  button('다른 프로그램 더하기…').click();
  const input = box().querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [{ name, size: text.length, arrayBuffer: async () => enc.encode(text).buffer }] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(box().querySelectorAll('.jn-row').length).toBe(n + 1));
};
beforeEach(() => vi.stubGlobal('Worker', FakeWorker));
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
afterAll(() => vi.unstubAllGlobals());

it('한 프로그램을 여러 개 놓는다: 폭을 넣으면 거리를 읽어 보이고, 홈은 모으고 절단은 앞 부품부터 하며, 기계에 넣을 원점을 말한다', async () => {
  const kept = vi.spyOn(files, 'saveText').mockImplementation(() => {});
  open(startTurnJoin, PIN);
  await vi.waitFor(() => expect(field('1번째 프로그램 개수')).toBeTruthy());
  const gap = '1번째 프로그램 앞 부품과의 거리';
  // 절단 공구의 폭이 글에 없어 봉을 끊지 못한다
  expect([button('짓고 견주기').disabled, field<HTMLInputElement>(gap).placeholder, box().querySelector('.jn-row .ce-at')!.textContent!.slice(0, 18), document.activeElement?.textContent]).toEqual([true, '', '폭이나 지름을 모르는 공구가 있어', '다른 프로그램 더하기…']);
  field<HTMLInputElement>('날의 폭 1 · T03 CUT OFF').focus();
  put('날의 폭 1 · T03 CUT OFF', '3');
  await vi.waitFor(() => expect(field<HTMLInputElement>(gap).placeholder).toBe('33.5'));
  expect([box().querySelector('.jn-row .ce-at')!.textContent, document.activeElement?.getAttribute('aria-label')]).toEqual(['부품의 길이 30 · 절단 폭 3 mm', '날의 폭 1 · T03 CUT OFF']);
  put('1번째 프로그램 개수', '3');
  put('깎는 차례', 'tool');
  expect(left(box())).toEqual([]);
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(button('새 파일로 저장').disabled).toBe(false));
  const said = box().querySelector('.rs-body')!;
  expect([/부품 3개의 이동 \d+개가 모두.*공구 교환 6번 → 2번/.test(said.textContent!), [...said.querySelectorAll('.jn-order li')].map((x) => x.textContent), said.querySelectorAll('.pl-fig .jn-box').length, left(box())]).toEqual([true, ['T05 1 pin.nc 2 pin.nc 3 pin.nc', 'T03 1 pin.nc 2 pin.nc 3 pin.nc'], 3, []]);
  expect([...said.querySelectorAll('.rs-why')][0]!.textContent).toBe('2 pin.nc G55 Z 원점을 G54보다 33.5 mm 작게 넣으십시오(척 쪽). X는 같습니다.3 pin.nc G56 Z 원점을 G54보다 67 mm 작게 넣으십시오(척 쪽). X는 같습니다.');
  button('새 파일로 저장').click();
  await vi.waitFor(() => expect(kept).toHaveBeenCalled());
  expect([kept.mock.calls[0]![1], new TextDecoder().decode(kept.mock.calls[0]![2]).match(/^(?:T\d+|G5[4-6]|M30)$/gm)!.join(' ')]).toEqual(['-joined.nc', 'G54 T0505 G55 T0505 G56 T0505 G54 T0303 G55 T0303 G56 T0303 M30']);
});

it('더한 프로그램: 이름과 치수가 같은 공구를 묻고, 다시 물리면 M0을 넣고, 변수가 든 것은 펼쳐 모은다. 까닭은 부품마다 말한다', async () => {
  open(startTurnJoin, PIN);
  await vi.waitFor(() => expect(field('1번째 프로그램 개수')).toBeTruthy());
  await give('back.nc', prog(2, '#101=44.\n', tool('T0707', 'GROOVE W=3', 'G0 X54. Z-5.', 'G1 X#101 F0.08', 'G0 X54.')));
  expect([...box().querySelectorAll('.jn-tool .k')].map((x) => x.textContent)).toEqual(['1 · T03 CUT OFF', '2 · T07 GROOVE W3']);
  expect(field<HTMLSelectElement>('2 · T07 GROOVE W3').value).toBe('?');
  button('짓고 견주기').click();
  expect([box().querySelector('.rs-why')!.textContent, document.activeElement?.getAttribute('aria-label')]).toEqual(['이름과 치수가 같은 공구가 있습니다. 같은 공구인지 고르십시오.', '2 · T07 GROOVE W3']);
  button('이름과 치수가 같은 것은 모두 같은 공구로').click();
  // 절단 폭을 몰라 거리를 읽지 못했고, 넣지도 않았다
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(box().querySelector('.rs-why')?.textContent).toBe('2 back.nc 다음 부품을 옮기는 거리를 0보다 크게 넣으십시오.'));
  put('2번째 프로그램 놓는 법', 'stop');
  expect(document.activeElement?.getAttribute('aria-label')).toBe('2번째 프로그램 놓는 법');
  put('깎는 차례', 'tool');
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(button('이 프로그램을 펼쳐서 다시 짓기')).toBeTruthy());
  expect([/^2 back\.nc 5번 줄 #101=44\. 변수로 갈라/.test(box().querySelector('.rs-why')!.textContent!), left(box())]).toEqual([true, []]);
  button('이 프로그램을 펼쳐서 다시 짓기').click();
  await vi.waitFor(() => expect(button('새 파일로 저장').disabled).toBe(false));
  const said = box().querySelector('.rs-body')!.textContent!;
  expect([/G55 다시 물린 부품에서 새로 잡으십시오\./.test(said), /여기서 멈춥니다\(M0\)/.test(said), /부프로그램과 변수를 풀어 적은 것을 합쳤습니다/.test(said), /T0707 → T0507/.test(said), left(box())]).toEqual([true, true, true, true, []]);
  button('빼기').click();
  expect([box().querySelectorAll('.jn-row').length, button('새 파일로 저장').disabled, document.activeElement?.textContent]).toEqual([1, true, '다른 프로그램 더하기…']);
  button('닫기').click();
  // 줄 번호 상자에서 이 상자로 들어온다
  open(startNumber, PIN);
  expect(!!button('여러 프로그램을 한 파일로 합치기…')).toBe(true);
});

it('Sinumerik: 펼치는 상자에서 들어와, 이름으로 부르는 공구는 묻지 않고, 원점은 TRANS로 옮긴다고 말한다. 변수가 든 것은 펼쳐 모은다(633차)', async () => {
  const kept = vi.spyOn(files, 'saveText').mockImplementation(() => {});
  const mpf = (r: string, x: string): string => `%_N_PIN_MPF\nG54 G18 G90 G95 DIAMON\nLIMS=2000\n${r}T="GROOVE_3" D1 ; GROOVE W=3\nG97 S800 M4\nG0 X54 Z-10\nG1 X${x} F0.08\nG0 X54\nG0 X100 Z50\nT3 D1 ; PARTING W=3\nG97 S800 M4\nG0 X54 Z-33\nG1 X-1 F0.05\nG0 X54\nG0 X100 Z50\nM30\n`;
  open(startUnfold as never, mpf('', '42'), 'pin.mpf', 'siemens');
  expect(!!button('여러 프로그램을 한 파일로 합치기…')).toBe(true);
  button('닫기').click();
  open(startTurnJoin, mpf('', '42'), 'pin.mpf', 'siemens');
  await vi.waitFor(() => expect(field('1번째 프로그램 개수')).toBeTruthy());
  await give('b.mpf', mpf('R1=44\n', '=R1'));
  expect([...box().querySelectorAll('.jn-tool .k')].map((x) => x.textContent)).toEqual(['2 · GROOVE_3 W3', '2 · T3 PARTING W3']);
  expect([field<HTMLSelectElement>('2 · GROOVE_3 W3').value, field<HTMLSelectElement>('2 · T3 PARTING W3').value, field<HTMLSelectElement>('2번째 프로그램 작업 좌표계').selectedOptions[0]!.textContent, field<HTMLInputElement>('2번째 프로그램 앞 부품과의 거리').placeholder]).toEqual(['', '?', '원점은 TRANS로 옮김', '33.5']);
  put('2 · T3 PARTING W3', '0:3');
  put('깎는 차례', 'tool');
  expect(left(box())).toEqual([]);
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(button('이 프로그램을 펼쳐서 다시 짓기')).toBeTruthy());
  button('이 프로그램을 펼쳐서 다시 짓기').click();
  await vi.waitFor(() => expect(button('새 파일로 저장').disabled).toBe(false));
  const said = box().querySelector('.rs-body')!;
  expect([/부품 2개의 이동 \d+개가 모두.*공구 교환 4번 → 2번/.test(said.textContent!), [...said.querySelectorAll('.jn-order li')].map((x) => x.textContent), /원점은 TRANS로 옮겼습니다: 2 TRANS Z-33\.5/.test(said.textContent!), left(box())]).toEqual([true, ['GROOVE_3 1 pin.mpf 2 b.mpf', 'T3 1 pin.mpf 2 b.mpf'], true, []]);
  button('새 파일로 저장').click();
  await vi.waitFor(() => expect(kept).toHaveBeenCalled());
  expect([kept.mock.calls[0]![1], new TextDecoder().decode(kept.mock.calls[0]![2]).match(/^(?:T.*D1|TRANS.*|G1 X=?4.*|M30)/gm)!.join(' ')]).toEqual(['-joined.mpf', 'TRANS T="GROOVE_3" D1 G1 X42 F0.08 TRANS Z-33.5 T="GROOVE_3" D1 G1 X=44 F0.08 TRANS T3 D1 TRANS Z-33.5 T3 D1 M30']);
});
