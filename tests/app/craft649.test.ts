// @vitest-environment jsdom
/**
 * 649차: 가공 프로그램 짓기 상자의 도면의 선과 모따기 — 닫히지 않은 선의 번호와 고르기, 선의 쪽과 끝, 앞에서 깎은 윤곽을 권하는 모따기, 짓지 않는 까닭, 알아 둘 것, 네 언어.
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
const texts: string[] = [];
const box = (): HTMLElement => document.querySelector<HTMLElement>('.ud-box')!;
const field = (label: string, k = -1): HTMLInputElement => (k < 0 ? box() : box().querySelectorAll<HTMLElement>('.cr-card')[k]!).querySelector<HTMLInputElement>(`input[aria-label="${label}"], select[aria-label="${label}"]`)!;
const put = (label: string, v: string, k = -1): void => {
  const el = field(label, k);
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const button = (t: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === t)!;
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const until = (sure: () => void): Promise<unknown> => vi.waitFor(sure, { interval: 5 });
const ready = (): Promise<unknown> => until(() => expect(button('새 문서로 열기').disabled).toBe(false));
/** 네 언어에서 한국어가 남는 글 */
const left = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of box().querySelectorAll('[aria-label], [placeholder]')) out.push(x.getAttribute('aria-label') ?? '', x.getAttribute('placeholder') ?? '');
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};
type Pair = (string | number)[];
const line = (a: number, b: number, c: number, d: number): Pair => [0, 'LINE', 8, 'CUT', 10, a, 20, b, 11, c, 21, d];
const quad = (x: number, y: number, w: number, h: number): Pair => [0, 'LWPOLYLINE', 8, 'CUT', 90, 4, 70, 1, 10, x, 20, y, 10, x + w, 20, y, 10, x + w, 20, y + h, 10, x, 20, y + h];
/** 40 × 30의 포켓, 그 오른쪽에 오른쪽에서 왼쪽으로 그린 줄과 ㄱ자 줄 */
const SHEET = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', ...quad(10, 10, 40, 30), ...line(90, 20, 60, 20), ...line(60, 40, 90, 40), ...line(90, 40, 90, 60), '0', 'ENDSEC', '0', 'EOF'].join('\n');
const STOCK: [string, string][] = [['컨트롤러', 'haas'], ['소재의 가로(X)', '100'], ['소재의 세로(Y)', '80'], ['소재 윗면의 높이', '0'], ['소재 바닥의 높이', '-20'], ['안전 높이', '50'], ['윗면에서 이만큼 위부터 이송으로', '2'], ['소재의 옆에서 뗄 거리', '3']];
const fill = (k: number, l: readonly (readonly [string, string])[]): void => {
  for (const [a, b] of l) put(a, b, k);
};
async function start(): Promise<void> {
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (_, data, opts: NcOpenOptions) => void (opts && texts.push(new TextDecoder().decode(data))) });
  for (const [k, v] of STOCK) put(k, v);
  button('도면(DXF) 열기') ? button('도면(DXF) 열기').click() : button('다른 도면 열기').click();
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const bytes = new TextEncoder().encode(SHEET);
  Object.defineProperty(input, 'files', { value: [Object.assign(new File([bytes], 'line.dxf'), { arrayBuffer: () => Promise.resolve(bytes.slice().buffer) })] });
  input.dispatchEvent(new Event('change'));
  await until(() => expect(box().querySelector('.cr-loops')).not.toBeNull());
}

beforeAll(() => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
beforeEach(() => {
  localStorage.clear();
  texts.length = 0;
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('닫히지 않은 선도 번호를 받아 가운데나 한쪽으로 따라 깎는다. 어디까지 나가는지와 얇게 남는 살을 말한다', async () => {
  await start();
  expect([...box().querySelectorAll('.cr-loops tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join('|'))).toEqual(['1|40 × 30|CUT|가장 바깥|바깥 둘레', '2|50|CUT|닫히지 않은 선(길이)|따라 깎기', '3|30|CUT|닫히지 않은 선(길이)|따라 깎기']);
  button('도면의 선').click();
  // 윤곽을 뺀 선들을 권한다
  expect([field('선의 번호', 0).value, field('옆에 남길 살', 0), field('바닥에 남길 살', 0)]).toEqual(['2 3', null, null]);
  fill(0, [['공구 번호', '4'], ['지름', '4'], ['회전수', '3000'], ['깎는 이송', '600'], ['내려가는 이송', '200'], ['바닥', '-3'], ['한 번에 내려가는 깊이', '2'], ['내려가는 각', '5']]);
  await until(() => expect(body()).toContain('끝에서 더 나갈 거리'));
  put('끝에서 더 나갈 거리', '0', 0);
  await ready();
  const row = (): string => [...box().querySelectorAll('.rs-body tbody tr')].map((r) => [...r.children].slice(1).map((c) => c.textContent).join('|')).join('\n');
  expect([row(), body().includes('1번 가공의 홈은 선의 끝에서 공구의 반지름까지 2 더 나갑니다.'), left()]).toEqual(['도면의 선|80|80|Z-3|2 × 1.5|4|—', true, []]);
  // 왼쪽: 처음(X60)에서 볼 때의 위쪽. ㄱ자의 안쪽 귀에는 남는 살이 있어 멈춘다
  put('공구가 가는 데', 'left', 0);
  put('옆에 남길 살', '0', 0);
  await until(() => expect(body()).toContain('공구가 들어가지 못해 살이 남는 데가 1곳 있습니다.'));
  put('공구가 들어가지 못하는 데가 있으면', 'go', 0);
  await ready();
  button('새 문서로 열기').click();
  expect([/X88\. Y42\./.test(texts[0]!) || /G1 X88\. F600\./.test(texts[0]!), texts[0]!.includes('Y22.'), texts[0]!.includes('Y18.')]).toEqual([true, true, false]);
});

it('홈 깎기도 도면의 선에서 짓는다(658차): 꺾인 선이면 그 자리를 말하고, 곧은 선은 둥근 끝의 홈이 된다', async () => {
  await start();
  button('홈 깎기').click();
  fill(0, [['홈의 꼴', 'long'], ['벽에서 벽까지의 폭', '6'], ['홈의 자리를 정하는 법', 'line']]);
  expect(body()).toContain('홈의 가운데 줄이 될 선의 번호, 처음 끝, 나중 끝');
  // 없는 번호는 버린다. 닫힌 윤곽(1번)의 고리 모양은 아직 짓지 않는다
  put('홈의 가운데 줄이 될 선의 번호', '1 9', 0);
  expect([field('홈의 가운데 줄이 될 선의 번호', 0).value, body().includes('닫히지 않은 선(고리 모양의 홈은 아직 짓지 않음)')]).toEqual(['1', true]);
  put('홈의 가운데 줄이 될 선의 번호', '2 3', 0);
  fill(0, [['처음 끝', 'shut'], ['나중 끝', 'shut'], ['막힌 끝의 자리', 'mid'], ['홈의 바닥 Z', '-3'], ['한 번에 내려가는 깊이', '2'], ['공구 번호', '4'], ['공구의 지름', '5'], ['날의 길이', '12'], ['회전수', '3000'], ['깎는 이송', '600'], ['내려가는 이송', '200'], ['벽을 내는 법', 'two'], ['벽마다 다듬질로 걷을 살', '0.2'], ['옆으로 먹는 폭', '2'], ['내려가는 각', '5']]);
  await until(() => expect(body()).toContain('가운데 줄이 X90 Y40에서 90도 꺾입니다.'));
  put('홈의 가운데 줄이 될 선의 번호', '3', 0);
  await ready();
  expect([[...box().querySelectorAll('.rs-body tbody tr')].map((r) => [...r.children].slice(1, 5).map((c) => c.textContent).join('|')), left()]).toEqual([['홈 깎기|30 × 6|30 × 6|Z-3'], []]);
});

it('모따기는 앞에서 깎은 윤곽을 권하고, 앞의 가공이 없거나 이미 깎아 둔 부품이면 그렇게 묻는다', async () => {
  await start();
  const tool = [['공구 번호', '3'], ['가장 굵은 데의 지름', '10'], ['날의 각', '90'], ['끝 지름', '2'], ['회전수', '5000'], ['깎는 이송', '500'], ['내려가는 이송', '200'], ['모따기의 폭', '1'], ['모따기 아래로 공구 끝을 더 내릴 깊이', '1']] as const;
  button('도면의 모따기').click();
  // 깎은 것이 없으면 몇 겹 안에 들었는지로: 가장 바깥의 것은 공구가 바깥쪽으로
  expect([field('공구가 안쪽으로 다닐 윤곽(포켓 · 구멍)', 0).value, field('공구가 바깥쪽으로 다닐 윤곽(부품 · 섬)', 0).value]).toEqual(['', '1']);
  fill(0, tool);
  await until(() => expect(body()).toContain('앞의 가공이 깎지 않은 살이 있어 공구가 박힙니다.'));
  expect(left()).toEqual([]);
  put('모따기할 벽', 'done', 0);
  fill(0, [['벽의 바닥', '-4'], ['벽을 깎은 공구의 지름', '10']]);
  await ready();
  expect([body().includes('1번 가공은 공구가 다니는 데가 Z-4까지 비어 있고, 안쪽 귀가 지름 10의 공구로 깎여 있다고 보고 지었습니다.'), body().includes('끝 지름을 몰라'), left()]).toEqual([true, false, []]);
  button('빼기').click();
  // 포켓을 깎은 뒤에 더하면 그 윤곽을 안쪽으로
  button('도면의 포켓').click();
  put('윤곽의 번호', '1', 0);
  fill(0, [['공구 번호', '1'], ['지름', '10'], ['회전수', '3000'], ['깎는 이송', '600'], ['내려가는 이송', '200'], ['바닥', '-5'], ['한 번에 내려가는 깊이', '5'], ['옆으로 먹는 폭', '5'], ['옆에 남길 살', '0'], ['바닥에 남길 살', '0'], ['내려가는 법', 'plunge'], ['공구가 들어가지 못하는 데가 있으면', 'go']]);
  button('도면의 모따기').click();
  expect([field('공구가 안쪽으로 다닐 윤곽(포켓 · 구멍)', 1).value, field('공구가 바깥쪽으로 다닐 윤곽(부품 · 섬)', 1).value, field('공구 번호', 1).value]).toEqual(['1', '', '']);
  fill(1, tool);
  await ready();
  expect([[...box().querySelectorAll('.rs-body tbody tr')].map((r) => [...r.children].slice(1).map((c) => c.textContent).join('|'))[1], body().includes('2번 가공의 모따기는 Z0의 윗면에서 폭 1, 깊이 1입니다. 공구의 끝은 Z-2까지 내려갑니다.'), left()]).toEqual(['도면의 모따기|1 × 1|1 × 1|Z-2|1 × 1|1|0', true, []]);
});
