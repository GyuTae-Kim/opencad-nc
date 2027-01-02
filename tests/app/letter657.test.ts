// @vitest-environment jsdom
/**
 * 657차: 가공 짓기 상자의 글자와 번호 새기기 — 빈 칸과 글꼴에 없는 글자를 말하고, 부품마다 번호를 올려 짓고, 다음 번호로 넘어가고, 둘째 물림의 글을 짓는 것. 깎기 탭이 나사 밀의 산을 보이지 못한다고 말하는 것. 셈은 tests/letter657.test.ts에 있다.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { startCraft } from '../../src/app/craft-ui';
import { parseForView } from '../../src/app/payload';

class ParseWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage({ id, name, bytes, nc }: { id: number; name: string; bytes: ArrayBuffer; nc: never }): void {
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } } as never));
  }
  terminate(): void {}
}
const opened: string[] = [];
const box = (): HTMLElement => document.querySelector<HTMLElement>('.ud-box')!;
const field = (label: string): HTMLInputElement => box().querySelector<HTMLInputElement>(`.cr-card input[aria-label="${label}"], .cr-card select[aria-label="${label}"]`)!;
const put = (label: string, v: string): void => {
  const el = field(label);
  el.focus();
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const fill = (l: readonly (readonly [string, string])[]): void => l.forEach(([k, v]) => put(k, v));
const button = (t: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === t)!;
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const card = (): string => box().querySelector('.cr-card')!.textContent!;
const SOON = { interval: 5, timeout: 10_000 };
const ready = (): Promise<unknown> => vi.waitFor(() => expect([button('새 문서로 열기').disabled, button('새 문서로 열기').disabled && body()]).toEqual([false, false]), SOON);
const says = (t: string): Promise<unknown> => vi.waitFor(() => expect(body()).toContain(t), SOON);
const untold = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of box().querySelectorAll('[aria-label], [placeholder]')) out.push(x.getAttribute('aria-label') ?? '', x.getAttribute('placeholder') ?? '');
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};

beforeAll(() => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  localStorage.clear();
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ dialect: 'haas', wcs: 'G54', mm: { x: 120, y: 60, top: 0, bottom: -12, safe: 30, gap: 2, clear: 3, origin: 'corner', parts: [] } }));
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (_, data) => void opened.push(new TextDecoder().decode(data)) });
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('새길 글: 빈 칸과 글꼴에 없는 글자를 말하고, 획의 폭을 보이고, 도로 읽은 글을 표에 적는다', async () => {
  button('글자와 번호 새기기').click();
  expect(body()).toContain('1번 가공: 새길 글, 글자의 높이, 글자 사이, 글의 자리 X, 글의 자리 Y, 공구 번호, 끝의 꼴, 회전수, 깎는 이송, 내려가는 이송, 새기는 깊이, 한 번에 내려가는 깊이');
  fill([['새길 글', '가A'], ['글자의 높이', '4'], ['글자 사이', '0.8'], ['글의 자리 X', '10'], ['글의 자리 Y', '20'], ['공구 번호', '7'], ['끝의 꼴', 'cone'], ['공구의 지름', '6'], ['날의 각', '60'], ['끝의 폭', '0.1'], ['회전수', '12000'], ['깎는 이송', '200'], ['내려가는 이송', '80'], ['새기는 깊이', '0.25'], ['한 번에 내려가는 깊이', '0.1']]);
  expect(card()).toContain('글꼴에 없는 글자: 가');
  expect(body()).toContain('글꼴에 있는 글자(한글은 도면의 선으로)');
  expect(card()).toContain('글자 사이는 높이의 2/10(0.8), 획의 폭은 1/10(0.4)입니다.');
  // 0.1 + 2 × 0.25 × tan 30° = 0.3887
  expect(card()).toContain('이 깊이에서 획의 폭은 0.389입니다(글자 높이의 0.1배).');
  expect(untold()).toEqual([]);
  fill([['새길 글', 'Ab-1'], ['새기는 깊이', '1.5']]);
  await says('획의 폭(1.832)이 굵어 글자의 안이 메워집니다. 이 높이에서는 0.92보다 가늘어야 합니다.');
  expect(untold()).toEqual([]);
  put('새기는 깊이', '0.25');
  await ready();
  // 면이 0.05 낮으면 0.1 + 0.4 tan 30° = 0.331, 높으면 0.446
  for (const t of ['폭 0.389, 깊이 0.25입니다. 새길 면이 0.05 낮거나 높으면 폭은 0.331 ~ 0.446입니다.', '글자 4개를 6번 내려가 새깁니다.', '살이 11.75 남습니다.']) expect(body()).toContain(t);
  expect([...box().querySelectorAll('.ce-table tbody td')].map((e) => e.textContent).slice(0, 6)).toEqual(['1', '글자와 번호 새기기', 'Ab-1', 'Ab-1', 'Z-0.25', '3 × 0.083']);
  expect(untold()).toEqual([]);
});

it('부품마다의 번호: 자리를 누르면 들어가고, 자릿수를 넘으면 말하고, 다음 번호로 넘어간다', async () => {
  put('새길 글', 'N');
  button('번호 자리 넣기').click();
  expect([field('새길 글').value, button('번호 자리 넣기').disabled, document.activeElement === field('새길 글')]).toEqual(['N{n}', true, true]);
  expect(body()).toContain('1번 가공: 첫 번호(숫자만)');
  fill([['X 쪽 부품의 수', '3'], ['X 쪽 부품의 사이', '35'], ['첫 번호', '098']]);
  expect(card()).toContain('번호는 098에서 100까지 3개입니다.');
  expect(card()).toContain('한 개를 깎을 때마다 번호를 올리는 프로그램(컨트롤러의 변수)은 아직 짓지 않습니다.');
  put('첫 번호', '998');
  expect(card()).toContain('번호는 998에서 1000까지 3개입니다.');
  put('첫 번호', '098');
  await ready();
  expect([...box().querySelectorAll('.ce-table tbody td')].map((e) => e.textContent).slice(2, 4)).toEqual(['N098 … N100', 'N098 … N100']);
  expect(body()).toContain('번호는 프로그램에 적힌 098에서 100까지입니다. 이 프로그램을 다시 돌리면 같은 번호가 또 새겨집니다.');
  button('다음 번호로').focus();
  button('다음 번호로').click();
  expect(field('첫 번호').value).toBe('101');
  expect(document.activeElement).toBe(button('다음 번호로'));
  put('첫 번호', '0098');
  button('다음 번호로').click();
  expect(field('첫 번호').value).toBe('0101');
  put('첫 번호', '09');
  put('X 쪽 부품의 수', '100');
  expect(card()).toContain('번호가 2자리를 넘습니다.');
  expect(body()).toContain('자릿수가 넉넉한 첫 번호');
  expect(untold()).toEqual([]);
  fill([['X 쪽 부품의 수', '2'], ['새길 글', '{n}'], ['첫 번호', '0068']]);
  expect(card()).toContain('거꾸로 보면 다른 번호로 읽힙니다: 8900. ');
  await ready();
  button('새 문서로 열기').click();
  expect(opened[0]!.split('\r\n').filter((t) => /PART|NUMBERS/.test(t))).toEqual(['(NUMBERS 0068 TO 0069 ARE FIXED - RUN ONCE)', '(PART 1 OF 2 - NO 0068)', '(PART 2 OF 2 - NO 0069)']);
});
