// @vitest-environment jsdom
/**
 * 655차: 가공 짓기 상자의 나사 밀링 — 손으로 넣는 나사 하나의 칸이 무엇이 비었는지 말하고, 다 넣어야 짓고, 지을 수 없으면 까닭과 수를 말하는 것. 관용 나사는 tests/app/pipe656.test.ts에 있다. 셈은 tests/thread655.test.ts에 있다.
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
const button = (t: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === t)!;
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const card = (): string => box().querySelector('.cr-card')!.textContent!;
const SOON = { interval: 5, timeout: 10_000 };
const ready = (): Promise<unknown> => vi.waitFor(() => expect(button('새 문서로 열기').disabled).toBe(false), SOON);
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
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ dialect: 'haas', wcs: 'G54', mm: { x: 80, y: 60, top: 0, bottom: -30, safe: 50, gap: 2, clear: 3, origin: 'center', parts: [] } }));
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (_, data) => void opened.push(new TextDecoder().decode(data)) });
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('탭 사이클을 지을 수 없는 컨트롤러에서도 안 나사를 짓는다. 비어 있는 값을 모두 말하고, 셈으로 나오는 것은 보이기만 한다', async () => {
  button('나사 밀링').click();
  expect(body()).toContain('1번 가공: 안 나사인지 바깥 나사인지, 나사의 글, 나사의 깊이, 나사의 가운데 X, 나사의 가운데 Y, 나사의 윗면 Z, 공구 번호, 공구의 지름, 축을 따라 놓인 산의 수, 앞 끝에서 첫 산의 가운데까지, 날의 수, 회전수, 날당 이송, 내려가는 이송, 나눠 깎는 몫(합이 100)');
  put('안 나사인지 바깥 나사인지', 'in');
  // 656차부터 곧은 관용 나사도 짓는다: 피치를 묻지 않고 규격의 값을 묻는다
  put('나사의 글', 'G1/2-14');
  expect([body().includes('1번 가공: 1인치의 산 수, 기준 지름, 관통인지 막힘인지'), body().includes('기준 길이'), untold()]).toEqual([true, false, []]);
  for (const [k, v] of [['나사의 글', 'm36x4'], ['나사의 깊이', '24'], ['나사의 가운데 X', '0'], ['나사의 가운데 Y', '0'], ['나사의 윗면 Z', '0'], ['밑구멍의 지름', '32'], ['밑구멍을 내는 것', 'made'], ['구멍의 끝', 'blind'], ['드릴의 온 지름이 끝나는 Z', '-29'], ['바닥에서 뗄 거리', '1'], ['공구 번호', '7'], ['공구의 지름', '20'], ['축을 따라 놓인 산의 수', '1'], ['앞 끝에서 첫 산의 가운데까지', '2'], ['날의 수', '4'], ['회전수', '2000'], ['날당 이송', '0.05'], ['내려가는 이송', '300'], ['나눠 깎는 몫', '60 30 10']] as const) put(k, v);
  expect([field('나사의 글').value, field('골의 지름').placeholder, document.activeElement === field('나눠 깎는 몫')]).toEqual(['M36X4', '36', true]);
  for (const t of ['G3으로 돕니다(하향).', '바깥지름 − 피치 = 32, 나사의 안지름 = 31.67.', '날당 이송 × 날의 수 × 회전수 = 400(mm/min)', '1/8이면 36, 1/16이면 36.433']) expect(card()).toContain(t);
  // 날은 2 + 2까지인데 24 + 3 + 2까지 내려간다
  await says('1번 가공: 공구의 끝이 윗면에서 29 내려가 날이 있는 길이(4)보다 깊습니다. 목의 지름과 날 끝에서 굵은 자루까지의 길이를 넣으십시오.');
  expect(body()).toContain('공구의 끝이 Z-29까지 내려가 바닥(Z-29)에서 1만큼 떨어지지 못합니다.');
  for (const [k, v] of [['목의 지름', '16.5'], ['날 끝에서 굵은 자루까지의 길이', '28'], ['나사의 깊이', '23']] as const) put(k, v);
  await says('목의 지름(16.5)이 16보다 가늘어야 합니다.');
  expect([body().includes('공구의 끝이 윗면에서 28 내려가'), body().includes('떨어지지 못합니다')]).toEqual([false, false]);
  put('목의 지름', '15');
  await ready();
  const rows = [...box().querySelectorAll('table[aria-label="가공마다 넣은 치수와 다시 읽어 잰 치수"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join('|'));
  expect(rows).toEqual(['1|나사 밀링|M36X4 ⌀36|⌀36 P4|Z-28|3 × 1.2|1.2|—']);
  // 나선의 반지름 (36 − 20) ÷ 2 = 8, 이송 400 × 8 ÷ 18. 들어갈 때는 반지름 4의 원호라 400 × 4 ÷ 14
  for (const t of ['나선의 반지름은 8, 공구 가운데의 이송은 177.7, 들어가고 나올 때는 114.2입니다.', '공구의 끝은 Z-28까지 갑니다. 산은 깊이 23까지 모든 각에서 온전합니다.', '3번에 나눠 깎습니다(골의 지름): 34.4, 35.6, 36', '앱은 나사의 등급에 맞는지 말하지 않습니다.']) expect(body()).toContain(t);
  expect([untold(), box().querySelectorAll('.rs-body .rm-no').length]).toEqual([[], 1]);
  button('새 문서로 열기').click();
  const text = opened[0]!.split('\r\n');
  const from = text.indexOf('(RIGHT HAND INSIDE - PATH OF TOOL CENTER, NO G41 G42)');
  expect([text.includes('T7 M6 (T7 D20 THREAD MILL M36X4)'), text.slice(from + 1, from + 6)]).toEqual([true, ['G0 Z2.', 'G1 Z-28. F300.', 'G3 X7.2 Y0. Z-27. I3.6 J0. F105.8', 'G3 X-7.2 Y0. Z-25. I-7.2 J0. F167.4', 'G3 X7.2 Y0. Z-23. I7.2 J0. F167.4']]);
});
it('바깥 왼나사를 위에서 아래로 깎고, 두 번 물리기로 바꾸면 물림의 값을 묻는다', async () => {
  startCraft({ openBuffer: (_, data) => void opened.push(new TextDecoder().decode(data)) });
  await ready();
  for (const [k, v] of [['안 나사인지 바깥 나사인지', 'out'], ['나사의 글', 'M30X2 LH'], ['깎는 차례', 'down']] as const) put(k, v);
  expect(card()).toContain('G3으로 돕니다(상향).');
  expect(body()).toContain('1번 가공: 기둥 밑의 바닥 Z, 골의 지름'.replace('기둥 밑의 바닥 Z, ', ''));
  for (const [k, v] of [['나사의 깊이', '12'], ['기둥의 지름', '30'], ['기둥을 내는 것', 'made'], ['기둥 밑의 바닥 Z', '-20'], ['골의 지름', '28']] as const) put(k, v);
  await says('골의 지름(28)은 이 나사의 산에서 26.969 ~ 27.835입니다. 나사와 날 끝의 폭을 확인하십시오.');
  put('골의 지름', '27.835');
  await ready();
  expect([untold(), body().includes('유효지름(28.701)이')]).toEqual([[], true]);
  button('새 문서로 열기').click();
  const text = opened[1]!.split('\r\n');
  const arcs = text.slice(text.indexOf('(LEFT HAND OUTSIDE - PATH OF TOOL CENTER, NO G41 G42)')).filter((l) => /^G[23] /.test(l));
  // 들어가고 나오는 사분원은 나선과 반대로 돈다
  expect([arcs[0]!.slice(0, 2), arcs[1]!.slice(0, 2), arcs[2]!.slice(0, 2), arcs.at(-1)!.slice(0, 2)]).toEqual(['G2', 'G3', 'G3', 'G2']);
  startCraft({ openBuffer: () => undefined });
  await ready();
  const times = box().querySelector<HTMLSelectElement>('select[aria-label="물리는 횟수"]')!;
  times.value = 'two';
  times.dispatchEvent(new Event('change'));
  // 656차부터 두 번 물려도 나사 밀링을 짓는다
  expect([body().startsWith('넣지 않은 값이 있어 짓지 않았습니다.뒤집기와 둘째 물림: 뒤집는 쪽'), untold()]).toEqual([true, []]);
});
