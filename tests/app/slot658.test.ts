// @vitest-environment jsdom
/**
 * 658차: 가공 짓기 상자의 홈 깎기 — 무엇이 비었는지, 공차의 가운데와 쓸 수 있는 공구, 온 길이로 넣은 끝, T홈의 칸 하나가 가공 둘로 펴지는 것, 도면의 선, 아직 짓지 않는 것. 셈은 tests/slot658.test.ts에 있다.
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
const field = (label: string): HTMLInputElement => box().querySelector<HTMLInputElement>(`.cr-card :is(input, select)[aria-label="${label}"]`)!;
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
const cells = (): (string | null)[] => [...box().querySelectorAll('.ce-table tbody td')].map((e) => e.textContent);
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
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ dialect: 'haas', wcs: 'G54', mm: { x: 100, y: 60, top: 0, bottom: -30, safe: 30, gap: 1, clear: 2, origin: 'corner', parts: [] } }));
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (_, data) => void opened.push(new TextDecoder().decode(data)) });
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('키 홈: 빈 것을 말하고, 공차의 가운데와 쓸 수 있는 공구를 보이고, 온 길이로 넣은 끝에서 폭의 반씩 줄여 짓는다', async () => {
  button('홈 깎기').click();
  expect(card()).toContain('더브테일과 밑이 넓은 O링 홈은 아직 짓지 않습니다.');
  expect(body()).toContain('1번 가공: 홈의 꼴, 벽에서 벽까지의 폭, 처음 끝 X, 처음 끝 Y, 나중 끝 X, 나중 끝 Y, 처음 끝, 나중 끝, 홈의 바닥 Z, 한 번에 내려가는 깊이, 공구 번호, 공구의 지름, 날의 길이');
  fill([['홈의 꼴', 'key'], ['벽에서 벽까지의 폭', '8']]);
  // 키 홈의 공차와 다듬질할 살은 앱이 정하지 않는다
  for (const t of ['폭의 위 공차', '폭의 아래 공차', '벽마다 다듬질로 걷을 살']) expect(body()).toContain(t);
  expect(untold()).toEqual([]);
  fill([['폭의 위 공차', '-0.015'], ['폭의 아래 공차', '-0.051'], ['처음 끝 X', '20'], ['처음 끝 Y', '30'], ['나중 끝 X', '50'], ['나중 끝 Y', '30'], ['처음 끝', 'shut'], ['나중 끝', 'shut']]);
  expect(body()).toContain('막힌 끝의 자리');
  fill([['막힌 끝의 자리', 'tip'], ['홈의 바닥 Z', '-4'], ['한 번에 내려가는 깊이', '2'], ['공구 번호', '1'], ['공구의 지름', '7.8'], ['날의 길이', '20'], ['회전수', '3000'], ['깎는 이송', '300'], ['내려가는 이송', '100'], ['벽마다 다듬질로 걷을 살', '0.1'], ['옆으로 먹는 폭', '2'], ['내려가는 각', '3']]);
  expect(card()).toContain('공차의 가운데인 7.967의 폭으로 깎습니다(7.949 ~ 7.985).');
  expect(card()).toContain('엔드밀의 지름이 7.767 이하여야 합니다.');
  await says('공구의 지름(7.8)이 굵어 벽마다 남길 살(0.1)이 나오지 않습니다. 지름 7.767 이하의 공구를 쓰거나');
  put('공구의 지름', '7.5');
  await ready();
  // 온 길이 30에서 폭을 뺀 22.033
  expect(cells().slice(0, 5)).toEqual(['1', '홈 깎기', '22.033 × 7.967', expect.stringMatching(/^22\.033 × 7\.96[678]$/), 'Z-4']);
  expect(body()).toContain('1번 가공은 두 벽을 모두 하향으로 깎습니다. 깎는 폭은 7.967,');
  expect(body()).toContain('깎는 폭보다 좁으면 그만큼 「지름(재어 본 것)」을 줄이고 넓으면 늘려 다시 지으십시오.');
  expect(untold()).toEqual([]);
  put('막힌 끝의 자리', 'mid');
  await vi.waitFor(() => expect(cells()[2]).toBe('30 × 7.967'), SOON);
  // 폭에 맞춘 공구로 한 번에: 지름을 고쳐 넣어도 폭은 그대로이므로 고치라고 하지 않는다
  fill([['홈의 꼴', 'long'], ['벽을 내는 법', 'one'], ['공구의 지름', '7.97']]);
  await vi.waitFor(() => expect(cells()[2]).toBe('30 × 7.97'), SOON);
  expect([body().includes('1번 가공은 공구의 폭(7.97) 그대로 한 번에 깎습니다.'), body().includes('「지름(재어 본 것)」을 줄이고')]).toEqual([true, false]);
});

it('T홈: 칸 하나가 목과 머리로 펴지고, 커터를 넣을 데가 없거나 목이 벽에 닿으면 말한다', async () => {
  fill([['홈의 꼴', 'tee'], ['벽에서 벽까지의 폭', '12'], ['폭의 위 공차', ''], ['폭의 아래 공차', ''], ['벽을 내는 법', 'one'], ['홈의 바닥 Z', '-20'], ['한 번에 내려가는 깊이', '5'], ['공구의 지름', '10'], ['날의 길이', '25']]);
  for (const t of ['머리의 폭', '머리의 높이', '목의 홈을 머리의 바닥에서 위로 남길 높이', 'T홈 커터의 공구 번호', 'T홈 커터의 목의 지름', 'T홈 커터의 끝에서 굵은 자루까지']) expect(body()).toContain(t);
  fill([['머리의 폭', '21'], ['머리의 높이', '9'], ['목의 홈을 머리의 바닥에서 위로 남길 높이', '0'], ['T홈 커터의 공구 번호', '2'], ['T홈 커터의 머리의 지름', '20'], ['T홈 커터의 날의 높이', '9'], ['T홈 커터의 목의 지름', '11'], ['T홈 커터의 끝에서 굵은 자루까지', '25'], ['T홈 커터의 회전수', '600'], ['T홈 커터의 깎는 이송', '80'], ['T홈 커터의 내려가는 이송', '60'], ['T홈 커터가 옆으로 먹는 폭', '1']]);
  expect(card()).toContain('커터의 목이 홈의 벽에 닿습니다. 목의 지름은 10.8 이하여야 합니다.');
  await says('커터의 목이 12의 폭을 지납니다.');
  expect(untold()).toEqual([]);
  put('T홈 커터의 목의 지름', '10');
  expect(card()).toContain('커터의 목과 홈의 벽 사이에는 0.5의 틈이 남습니다.');
  await says('막힌 홈에는 T홈 커터를 넣을 데가 없습니다.');
  fill([['처음 끝 X', '0'], ['처음 끝', 'open']]);
  await ready();
  const rows = cells();
  expect([rows.slice(0, 3), rows.slice(8, 11)]).toEqual([['1', '홈 깎기', '50 × 12'], ['1', 'T홈의 머리', '50 × 21']]);
  for (const t of ['중간에 멈췄으면 그 자리에서 들어 올리지 마십시오.', '커터를 넣기 전에 목의 홈에 쌓인 칩을 비우십시오.', '머리와 윗면 사이에 남는 살은 두께 11,', '공구를 2번 부릅니다.']) expect(body()).toContain(t);
  expect(untold()).toEqual([]);
  button('새 문서로 열기').click();
  expect(opened[0]!.split('\r\n').filter((t) => /SLOT|CUTTER|WIDTH/.test(t))).toEqual(['(1 SLOT Z-20)', '(WIDTH 12 - TOOL CENTER PATH, NO G41 G42)', 'T2 M6 (T2 D20 T SLOT CUTTER)', '(2 T SLOT HEAD Z-20)', '(WIDTH 21 - TOOL CENTER PATH, NO G41 G42)', '(CUTTER GOES DOWN AND UP ONLY OUTSIDE OR IN THE WIDE HOLE)']);
});
