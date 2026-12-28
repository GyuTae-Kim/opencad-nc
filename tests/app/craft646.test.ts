// @vitest-environment jsdom
/**
 * 646차: 가공 프로그램 짓기 상자 — 빈 칸을 말하는 것, 지은 글과 소재를 새 문서로 여는 것, 단위마다 따로 기억하는 것, 가공의 차례, 네 언어.
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { startCraft } from '../../src/app/craft-ui';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';

class ParseWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage({ id, name, bytes, nc }: { id: number; name: string; bytes: ArrayBuffer; nc: never }): void {
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } } as never));
  }
  terminate(): void {}
}
const opened: { name: string; text: string; opts: NcOpenOptions }[] = [];
const box = (): HTMLElement => document.querySelector<HTMLElement>('.ud-box')!;
const field = (label: string, k = -1): HTMLInputElement => (k < 0 ? box() : box().querySelectorAll<HTMLElement>('.cr-card')[k]!).querySelector<HTMLInputElement>(`input[aria-label="${label}"], select[aria-label="${label}"]`)!;
const put = (label: string, v: string, k = -1): void => {
  const el = field(label, k);
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const button = (t: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === t)!;
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const ready = (): Promise<unknown> => vi.waitFor(() => expect(button('새 문서로 열기').disabled).toBe(false), { interval: 5 });
function start(): void {
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (name, data, opts) => void opened.push({ name, text: new TextDecoder().decode(data), opts }) });
}
const STOCK: [string, string][] = [['소재의 가로(X)', '100'], ['소재의 세로(Y)', '80'], ['소재 윗면의 높이', '0'], ['소재 바닥의 높이', '-20'], ['안전 높이', '50'], ['윗면에서 이만큼 위부터 이송으로', '2'], ['소재의 옆에서 뗄 거리', '3']];
const POCKET: [string, string][] = [['공구 번호', '1'], ['지름', '10'], ['회전수', '3000'], ['깎는 이송', '600'], ['내려가는 이송', '200'], ['가운데 X', '30'], ['가운데 Y', '40'], ['가로', '40'], ['세로', '30'], ['귀의 반지름', '6'], ['돌린 각', '0'], ['바닥', '-5'], ['한 번에 내려가는 깊이', '2.5'], ['옆으로 먹는 폭', '5'], ['옆에 남길 살', '0'], ['바닥에 남길 살', '0'], ['내려가는 각', '5']];
/** 네 언어에서 한국어가 남는 글 */
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of root.querySelectorAll('[aria-label], [placeholder]')) out.push(x.getAttribute('aria-label') ?? '', x.getAttribute('placeholder') ?? '');
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};

beforeAll(() => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
beforeEach(() => {
  localStorage.clear();
  opened.length = 0;
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('빈 칸이 있으면 짓지 않고 무엇이 비었는지 말한다. 다 넣으면 짓고, 새 문서로 열 때 넣은 소재를 함께 준다', async () => {
  start();
  expect(box().querySelector('[role="status"]')!.textContent).toBe('깎을 것을 더하십시오.');
  button('네모 포켓').click();
  expect([/컨트롤러, 소재의 가로\(X\)/.test(body()), /1번 가공: 공구 번호, 지름, 회전수, 깎는 이송/.test(body()), button('새 문서로 열기').disabled, left(box())]).toEqual([true, true, true, []]);
  put('컨트롤러', 'haas');
  for (const [k, v] of STOCK) put(k, v);
  for (const [k, v] of POCKET.slice(0, -1)) put(k, v, 0);
  expect(body()).toBe('넣지 않은 값이 있어 짓지 않았습니다.1번 가공: 내려가는 각');
  put('내려가는 각', '5', 0);
  await ready();
  // 마지막 겹의 반폭 10에서 가운데 고리의 4까지 6을 두 겹으로: 귀의 반지름 1에서 3.12, 뾰족한 귀에서 2.88(× √2 = 4.074)
  expect([[...box().querySelectorAll('tbody td')].map((c) => c.textContent), left(box())]).toEqual([['1', '네모 포켓', '40 × 30', '40 × 30', 'Z-5', '2 × 2.5', '4.074', '0'], []]);
  button('새 문서로 열기').click();
  expect([box(), opened.length, opened[0]!.name, opened[0]!.opts]).toEqual([null, 1, 'craft.nc', { dialect: 'haas', lathe: false, stock: { min: [0, 0, -20], max: [100, 80, 0] } }]);
  const { nc } = parseForView('craft.nc', new TextEncoder().encode(opened[0]!.text), opened[0]!.opts);
  expect([nc!.stock, nc!.tools[0]!.diameter, nc!.warnItems.filter((w) => !w.text.startsWith('G28 ')).length]).toEqual([{ min: [0, 0, -20], max: [100, 80, 0] }, 10, 0]);
});

it('넣은 값은 다시 열어도 남고, 단위마다 따로다. 지을 수 없으면 까닭을 수와 함께 말한다', async () => {
  start();
  put('컨트롤러', 'fanuc');
  for (const [k, v] of STOCK) put(k, v);
  button('네모 포켓').click();
  for (const [k, v] of POCKET) put(k, v, 0);
  await ready();
  button('닫기').click();
  start();
  await ready();
  put('귀의 반지름', '3', 0);
  await vi.waitFor(() => expect(body()).toContain('공구의 반지름(5)이 귀의 반지름(3)보다 커서 귀에 살이 0.828 남습니다.'), { interval: 5 });
  expect([button('새 문서로 열기').disabled, left(box())]).toEqual([true, []]);
  // 인치로 바꾸면 mm로 넣은 수가 인치로 읽히지 않는다
  put('단위', 'inch');
  expect([field('소재의 가로(X)').value, box().querySelectorAll('.cr-card').length]).toEqual(['', 0]);
  put('단위', 'mm');
  expect([field('소재의 가로(X)').value, field('귀의 반지름', 0).value]).toEqual(['100', '3']);
});

it('가공을 더하면 앞 가공의 공구를 옮겨 적고, 차례를 바꾸거나 빼면 다시 짓는다', async () => {
  start();
  put('컨트롤러', 'heidenhain');
  for (const [k, v] of STOCK) put(k, v);
  button('네모 포켓').click();
  for (const [k, v] of POCKET) put(k === '공구 번호' ? '공구 번호나 이름' : k, v, 0);
  button('둥근 포켓').click();
  for (const [k, v] of [['가운데 X', '30'], ['가운데 Y', '40'], ['지름(둥근 모양)', '20'], ['바닥', '-9'], ['한 번에 내려가는 깊이', '4'], ['옆으로 먹는 폭', '5'], ['옆에 남길 살', '0'], ['바닥에 남길 살', '0'], ['내려가는 각', '5']] as const) put(k, v, 1);
  await ready();
  expect([field('지름', 1).value, [...box().querySelectorAll('tbody tr')].map((r) => r.children[5]!.textContent)]).toEqual(['10', ['2 × 2.5', '1 × 4']]);
  // 둥근 포켓을 먼저 깎으면 소재의 윗면부터 셋으로 나눈다
  box().querySelectorAll<HTMLButtonElement>('.cr-up')[1]!.click();
  await ready();
  expect([[...box().querySelectorAll('tbody tr')].map((r) => `${r.children[1]!.textContent} ${r.children[5]!.textContent}`), document.activeElement!.className]).toEqual([['둥근 포켓 3 × 3', '네모 포켓 2 × 2.5'], 'btn small cr-down']);
  box().querySelectorAll<HTMLButtonElement>('.cr-out')[0]!.click();
  await ready();
  expect([box().querySelectorAll('.cr-card').length, box().querySelectorAll('tbody tr').length, left(box())]).toEqual([1, 1, []]);
});
