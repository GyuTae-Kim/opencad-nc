// @vitest-environment jsdom
/**
 * 647차: 가공 프로그램 짓기 상자의 선반 — 기계를 바꾸는 것, 빈 칸을 말하는 것, 지은 글과 봉을 새 문서로 여는 것, 짓지 않는 까닭, 네 언어.
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { startCraft } from '../../src/app/craft-ui';
import { createDoc } from '../../src/app/doc';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { TurnDesk } from '../../src/app/turn-ui';

class ParseWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage({ id, name, bytes, nc }: { id: number; name: string; bytes: ArrayBuffer; nc: never }): void {
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } } as never));
  }
  terminate(): void {}
}
const opened: { name: string; text: string; opts: NcOpenOptions }[] = [];
const box = (): HTMLElement => document.querySelector<HTMLElement>('.ud-box')!;
const card = (name: string): HTMLElement => [...box().querySelectorAll<HTMLElement>('.cr-card')].find((c) => c.getAttribute('aria-label') === name)!;
const put = (label: string, v: string, root: HTMLElement = box()): void => {
  const el = root.querySelector<HTMLInputElement>(`input[aria-label="${label}"], select[aria-label="${label}"]`)!;
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const button = (t: string, root: HTMLElement = box()): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === t)!;
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const ready = (): Promise<unknown> => vi.waitFor(() => expect(button('새 문서로 열기').disabled).toBe(false), { interval: 5 });
const cells = (label: string): string[][] => [...box().querySelectorAll(`table[aria-label="${label}"] tbody tr`)].map((r) => [...r.children].map((c) => c.textContent!));
/** 네 언어에서 한국어가 남는 글 */
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of root.querySelectorAll('[aria-label], [placeholder]')) out.push(x.getAttribute('aria-label') ?? '', x.getAttribute('placeholder') ?? '');
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};
const STOCK: [string, string][] = [['소재의 바깥지름', '50'], ['소재의 안지름(봉이면 0)', '0'], ['지금 앞면의 Z', '1'], ['소재의 길이', '90'], ['척이 무는 길이', '30'], ['소재에서 뗄 거리', '2'], ['척의 조에서 뗄 거리', '3'], ['공구를 바꾸는 자리의 지름 X', '150'], ['공구를 바꾸는 자리의 Z', '80'], ['다 깎은 앞면의 Z', '0']];
/** 앞면과 바깥의 황삭 · 정삭: ⌀30 × 20, 모따기 1, 귀 둥글림 0.8 */
function shaft(): void {
  for (const [k, v] of STOCK) put(k, v);
  button('계단 더하기', card('바깥 모양')).click();
  for (const [k, v] of [['지름', '30'], ['끝의 Z', '-20'], ['앞쪽 귀', 'chamfer'], ['앞쪽 귀의 크기', '1'], ['뒤쪽 귀의 둥글림', '0.8']] as const) put(`1번째 계단: ${k}`, v);
  button('앞면 깎기').click();
  for (const [k, v] of [['공구 번호', '1'], ['날 끝 반지름', '0.8'], ['돌리는 법', 'css'], ['절삭 속도', '180'], ['이송', '0.2'], ['깎을 앞면 Z', '0'], ['한 번에 깎는 깊이', '1.5']] as const) put(k, v, card('1번 가공: 앞면 깎기'));
  button('바깥 황삭').click();
  for (const [k, v] of [['한 번에 깎는 깊이', '2.5'], ['정삭으로 남길 살', '0.3']] as const) put(k, v, card('2번 가공: 바깥 황삭'));
}
beforeAll(() => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
beforeEach(() => {
  localStorage.clear();
  opened.length = 0;
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (name, data, opts) => void opened.push({ name, text: new TextDecoder().decode(data), opts }) });
  put('기계', 'lathe');
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('기계를 선반으로 바꾸면 봉과 계단의 칸이 나오고, 다시 열어도 선반이다. 빈 칸과 막는 회전수가 없는 것을 말한다', async () => {
  expect([box().querySelectorAll('.cr-card').length, box().querySelector('[role="status"]')!.textContent, left(box())]).toEqual([2, '깎을 것을 더하십시오.', []]);
  shaft();
  expect(body()).toBe('넣지 않은 값이 있어 짓지 않았습니다.컨트롤러1번 가공: 가장 빠른 회전수2번 가공: 가장 빠른 회전수');
  put('컨트롤러', 'fanuc');
  put('가장 빠른 회전수', '2500', card('1번 가공: 앞면 깎기'));
  // 공구 칸은 앞 가공의 것을 옮겨 적은 것이라 뒤의 것은 따로 넣는다
  put('가장 빠른 회전수', '2500', card('2번 가공: 바깥 황삭'));
  await ready();
  expect(left(box())).toEqual([]);
  button('닫기').click();
  startCraft({ openBuffer: () => {} });
  expect([box().querySelector<HTMLSelectElement>('select')!.value, card('바깥 모양').querySelectorAll('.jn-row').length]).toEqual(['lathe', 1]);
  put('기계', 'mill');
  expect([button('네모 포켓') !== undefined, document.activeElement!.getAttribute('aria-label')]).toEqual([true, '기계']);
});

it('지은 글을 다시 읽어 잰 지름과 턱의 자리를 적고, 새 문서는 넣은 봉과 함께 연다', async () => {
  shaft();
  put('컨트롤러', 'haas');
  for (const k of ['1번 가공: 앞면 깎기', '2번 가공: 바깥 황삭']) put('가장 빠른 회전수', '2500', card(k));
  button('바깥 정삭').click();
  const fin = card('3번 가공: 바깥 정삭');
  for (const [k, v] of [['공구 번호', '2'], ['날 끝 반지름', '0.4'], ['이송', '0.1'], ['한 번에 깎아도 되는 두께', '0.6']] as const) put(k, v, fin);
  await ready();
  // 황삭은 R25에서 R15.3까지 9.7을 넷으로. 귀에는 남길 살보다 (√2 − 1)(0.8 + 0.3 − 0.8) 두껍게 남는다
  expect([cells('계단마다 넣은 치수와 다시 읽어 잰 치수'), cells('가공마다 층과 깊이')]).toEqual([[['바깥 모양 1번째 계단', '⌀30', '⌀30', 'Z-20', 'Z-20']], [['1', '앞면 깎기', 'T1', '1 × 1', '1', '—'], ['2', '바깥 황삭', 'T1', '4 × 2.425', '2.425', '0.424'], ['3', '바깥 정삭', 'T2', '1 × 0.424', '0.3', '—']]]);
  expect(left(box())).toEqual([]);
  button('새 문서로 열기').click();
  expect([box(), opened[0]!.name, opened[0]!.opts]).toEqual([null, 'craft.nc', { dialect: 'haas', lathe: true, stock: { min: [-25, -25, -89], max: [25, 25, 1], bore: 0 } }]);
  // 깎기 탭은 그 봉에서 시작하고, 어림한 것이라고 하지 않는다
  const { text, opts } = opened[0]!;
  const d = createDoc('craft.nc', text.length, parseForView('craft.nc', new TextEncoder().encode(text), opts), opts as never);
  const desk = new TurnDesk({} as never);
  desk.open(d);
  expect([desk.state().stock, desk.state().tools.map(([n, t]) => [n, t.kind, t.tip, t.r])]).toEqual([{ outer: 25, inner: 0, back: -89, front: 1 }, [[1, 'turn', 4, 0.8], [2, 'turn', 4, 0.4]]]);
});

it('지을 수 없으면 까닭을 수와 함께 말하고 열지 못하게 한다', async () => {
  shaft();
  put('컨트롤러', 'siemens');
  for (const k of ['1번 가공: 앞면 깎기', '2번 가공: 바깥 황삭']) put('가장 빠른 회전수', '2500', card(k));
  await ready();
  const told = (t: string): Promise<unknown> => vi.waitFor(() => expect(body()).toContain(t), { interval: 5 });
  // 조의 앞면은 −59, 여유 3이면 −56까지
  put('척이 무는 길이', '70');
  await told('2번 가공: 날이 척의 조에 너무 가깝습니다: Z-20까지 가는데 Z-16보다 척 쪽으로 가지 않아야 합니다.');
  put('척이 무는 길이', '30');
  await ready();
  put('1번째 계단: 지름', '60');
  await told('바깥 모양 1번째 계단: 지름(60)이 소재(50)와 맞지 않습니다.');
  expect([button('새 문서로 열기').disabled, left(box())]).toEqual([true, []]);
  put('1번째 계단: 지름', '30');
  button('바깥 정삭').click();
  for (const [k, v] of [['공구 번호', '2'], ['날 끝 반지름', '1.2'], ['한 번에 깎아도 되는 두께', '1']] as const) put(k, v, card('3번 가공: 바깥 정삭'));
  await told('3번 가공: 날 끝의 반지름(1.2)이 귀의 둥글림(0.8)보다 커서 귀에 살이 0.166 남습니다.');
  put('날이 향한 쪽', 'front', card('1번 가공: 앞면 깎기'));
  await told('1번 가공: 앞을 향한 날로는 이 턱을 깎을 수 없습니다.');
  expect(left(box())).toEqual([]);
});

it('가공 열 가지의 칸과, 넣지 않은 값의 이름이 네 언어에 다 있다', () => {
  for (const side of ['바깥 모양', '안 모양']) button('계단 더하기', card(side)).click();
  for (const b of [...box().querySelectorAll<HTMLButtonElement>('.cr-add button')].map((x) => x.dataset.kind!)) box().querySelector<HTMLButtonElement>(`.cr-add [data-kind="${b}"]`)!.click();
  put('컨트롤러', 'linuxcnc');
  expect([box().querySelectorAll('.cr-card').length, box().querySelectorAll('.rs-why li').length, box().querySelector('select[aria-label="X를 적는 법"]') !== null, left(box())]).toEqual([12, 13, true, []]);
});
