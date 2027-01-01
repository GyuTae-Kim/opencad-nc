// @vitest-environment jsdom
/**
 * 653차: 가공 짓기 상자의 「도면의 구멍 묶음」 — 도면에서 읽은 묶음을 보이고, 사람이 확인하고 공구를 넣어야 짓고, 지은 글을 구멍마다 다시 재어 보이는 것. 값을 고치면 확인이 풀린다.
 * 셈은 tests/holes653.test.ts에 있다.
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
const group = (name: string): HTMLElement => [...box().querySelectorAll<HTMLElement>('[role="group"]')].find((e) => e.getAttribute('aria-label') === name)!;
const field = (label: string, root: HTMLElement = box()): HTMLInputElement => root.querySelector<HTMLInputElement>(`input[aria-label="${label}"], select[aria-label="${label}"]`)!;
const put = (label: string, v: string, root: HTMLElement = box()): void => {
  const el = field(label, root);
  el.focus();
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const button = (t: string, root: HTMLElement = box()): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === t)!;
const sure = (k: number): void => group(`${k}번 묶음`).querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const SOON = { interval: 5, timeout: 10_000 };
const ready = (): Promise<unknown> => vi.waitFor(() => expect(button('새 문서로 열기').disabled).toBe(false), SOON);
const untold = (): string[] => {
  const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of box().querySelectorAll('[aria-label], [placeholder]')) out.push(x.getAttribute('aria-label') ?? '', x.getAttribute('placeholder') ?? '');
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};
type Pair = (string | number)[];
const ring = (x: number, y: number, d: number): Pair => [0, 'CIRCLE', 8, 'CUT', 10, x, 20, y, 40, d / 2];
const note = (x: number, y: number, t: string): Pair => [0, 'TEXT', 8, 'DIM', 10, x, 20, y, 40, 3, 1, t];
const lead = (x: number, y: number, u: number, v: number): Pair => [0, 'LINE', 8, 'DIM', 10, x, 20, y, 11, u, 21, v];
/** 100 × 60의 판: ⌀9와 ⌀15의 자리 둘, 나사의 밑구멍 ⌀6.8 둘, 글이 없는 ⌀5 하나 */
const PLATE: Pair = [0, 'LWPOLYLINE', 8, 'CUT', 90, 4, 70, 1, 10, 0, 20, 0, 10, 100, 20, 0, 10, 100, 20, 60, 10, 0, 20, 60, ...[20, 80].flatMap((x) => [...ring(x, 15, 9), ...ring(x, 15, 15)]), ...[20, 80].flatMap((x) => ring(x, 45, 6.8)), ...ring(50, 30, 5), ...note(110, 15, '2-%%c9 THRU'), ...note(110, 10, "C'BORE %%c15 DP 5"), ...lead(108, 16.5, 87.5, 15), ...note(110, 45, '2-M8 DP 10'), ...lead(108, 46.5, 83.4, 45), ...note(5, 70, 'BOLT M8X25 4EA')];
const DXF = [0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', ...PLATE, 0, 'ENDSEC', 0, 'EOF'].join('\n');

beforeAll(async () => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  localStorage.clear();
  localStorage.setItem('opencad-nc.craft', JSON.stringify({ dialect: 'fanuc', wcs: 'G54', mm: { x: 100, y: 60, top: 0, bottom: -20, safe: 50, gap: 2, clear: 5, origin: 'corner', parts: [] } }));
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (_, data) => void opened.push(new TextDecoder().decode(data)) });
  button('도면(DXF) 열기').click();
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const bytes = new TextEncoder().encode(DXF);
  Object.defineProperty(input, 'files', { value: [Object.assign(new File([bytes], 'plate.dxf'), { arrayBuffer: () => Promise.resolve(bytes.slice().buffer) })] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(box().querySelectorAll('.cr-loops tbody tr').length).toBeGreaterThan(0), SOON);
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('도면의 글에서 읽은 종류와 값을 묶음마다 보인다. 글이 없는 구멍은 종류를 비워 두고, 확인하고 공구를 넣기 전에는 짓지 않는다', () => {
  button('도면의 구멍 묶음').click();
  const read = (k: number, ...l: string[]): string[] => l.map((t) => field(t, group(`${k}번 묶음`))?.value);
  expect([read(1, '구멍의 번호', '종류', '구멍의 끝', '드릴의 지름', '카운터보어', '카운터보어의 지름', '카운터보어의 깊이'), read(2, '구멍의 번호', '종류', '구멍의 끝', '드릴의 지름', '나사', '나사의 깊이'), read(3, '구멍의 번호', '종류')]).toEqual([['4 5', 'drill', 'thru', '9', 'here', '15', '5'], ['6 7', 'tap', 'blind', '', 'M8', '10'], ['8', '']]);
  expect([group('1번 묶음').textContent!.includes('지시선이 가리킨 글: 2-⌀9 THRU C\'BORE ⌀15 DP 5'), group('3번 묶음').textContent!.includes('이 구멍에 이어진 글이 없습니다.')]).toEqual([true, true]);
  expect(group('1번 가공: 도면의 구멍 묶음').textContent).toContain('어느 구멍의 것인지 몰라 잇지 않은 글: BOLT M8X25 4EA');
  expect(body()).toContain('1번 가공: 구멍의 윗면 Z, 관통이면 온 지름이 바닥을 지나 더 나갈 거리, 소재의 바닥에서 받침까지의 거리, 탭이나 리머의 끝에서 드릴 바닥까지의 여유, 1번 묶음: 도면과 같다는 표시, 2번 묶음: 드릴의 지름, 나사의 피치, 3번 묶음: 종류');
  expect(untold()).toEqual([]);
});
it('피치는 사람이 눌러야 들어가고, 밑구멍은 셈한 값을 보이기만 한다. 값을 고치면 도면과 같다는 표시가 풀린다', async () => {
  for (const [k, x] of [['구멍의 윗면 Z', '0'], ['관통이면 온 지름이 바닥을 지나 더 나갈 거리', '1'], ['탭이나 리머의 끝에서 드릴 바닥까지의 여유', '1'], ['소재의 바닥에서 받침까지의 거리', '10']] as const) put(k, x);
  button('이 피치로 넣기', group('2번 묶음')).click();
  expect([field('나사', group('2번 묶음')).value, field('드릴의 지름', group('2번 묶음')).value, group('2번 묶음').textContent!.includes('바깥지름 − 피치 = 6.75, 나사의 안지름 = 6.647.')]).toEqual(['M8X1.25', '', true]);
  put('드릴의 지름', '6.8', group('2번 묶음'));
  put('센터 자국의 지름', '8.5', group('2번 묶음'));
  expect(document.activeElement).toBe(field('센터 자국의 지름', group('2번 묶음')));
  put('종류', 'skip', group('3번 묶음'));
  sure(1);
  sure(2);
  const tools: [string, [string, string][]][] = [['센터', [['공구 번호', '1'], ['가장 굵은 데의 지름', '10'], ['날의 각', '90'], ['끝 지름', '0'], ['회전수', '2000'], ['내려가는 이송', '100']]], ['⌀6.8', [['공구 번호', '2'], ['끝의 각', '118'], ['회전수', '1200'], ['내려가는 이송', '150']]], ['⌀9', [['공구 번호', '3'], ['끝의 각', '118'], ['회전수', '1000'], ['내려가는 이송', '150']]], ['⌀15', [['공구 번호', '4'], ['공구의 지름', '15'], ['회전수', '800'], ['내려가는 이송', '80']]], ['M8X1.25', [['공구 번호', '5'], ['앞 끝의 온전하지 않은 산의 수', '3'], ['회전수', '500']]]];
  for (const [name, l] of tools) for (const [k, x] of l) put(k, x, group(name));
  // 강성 탭을 켜는 법은 기계마다 다르다: 고르기 전에는 짓지 않는다
  await vi.waitFor(() => expect(body()).toContain('강성 탭을 켜는 법을 고르십시오.'), SOON);
  put('강성 탭을 켜는 법', 'm29');
  await ready();
  const rows = [...box().querySelectorAll('table[aria-label="묶음마다 다시 읽어 잰 공구의 차례와 깊이"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join('|'));
  expect(rows).toEqual(['1|2|드릴|3|⌀9|Z-23.704|Z-21|—|—', '||카운터보어|4|⌀15|Z-5|—|—|—', '2|2|센터|1|⌀8.5|Z-4.25|—|—|—', '||드릴|2|⌀6.8|Z-16.793|Z-14.75|—|—', '||탭 가공|5|⌀8|Z-13.75|—|1.25|1']);
  for (const t of ['3번 묶음은 뚫지 않았습니다.', '1번 묶음에는 센터를 하지 않습니다.', '관통 구멍의 공구 끝은 소재의 바닥보다 3.704 아래까지 나갑니다.', '막힌 구멍의 드릴 끝과 소재의 바닥 사이에 남는 살은 가장 얇은 데가 3.207입니다.']) expect(body()).toContain(t);
  expect([untold(), box().querySelectorAll('.rs-body .rm-no').length]).toEqual([[], 1]);
  button('새 문서로 열기').click();
  const text = opened[0]!.split('\r\n');
  expect([text.filter((l) => /^T\d/.test(l)).map((l) => l.replace(/^T\d+ M6 /, '')), text.slice(text.indexOf('M29 S500'), text.indexOf('M29 S500') + 4)]).toEqual([['(T1 D10 SPOT DRILL TIP=90)', '(T2 D6.8 DRILL TIP=118)', '(T3 D9 DRILL TIP=118)', '(T4 D15 END MILL)', '(T5 D8 TAP M8X1.25)'], ['M29 S500', 'G98 G84 X20. Y45. Z-13.75 R2. F625.', 'X80. Y45.', 'G80']]);
});
it('맞지 않는 값은 몇 번 묶음의 무엇이 얼마인지 말하고 짓지 않는다', async () => {
  startCraft({ openBuffer: () => undefined });
  await ready();
  const wait = (t: string): Promise<void> => vi.waitFor(() => expect(body()).toContain(t), SOON);
  put('드릴의 깊이', '12', group('2번 묶음'));
  expect(body()).toContain('2번 묶음: 도면과 같다는 표시');
  sure(2);
  await wait('1번 가공: 2번 묶음: 드릴의 온 지름이 깊이 12까지인데, 탭의 끝과 여유까지 14.75 이상이어야 합니다. 그대로면 탭이 구멍의 바닥을 칩니다.');
  put('드릴의 깊이', '', group('2번 묶음'));
  sure(2);
  put('소재의 바닥에서 받침까지의 거리', '3');
  await wait('1번 묶음: 공구의 끝이 소재의 바닥보다 3.704 아래로 나가 받침(3 아래)에 닿습니다.');
  put('소재의 바닥에서 받침까지의 거리', '10');
  // 윗면을 1 깎는 가공이 앞에 있으면, Z0에서 잰 깊이는 도면보다 1 얕다
  button('윗면 깎기').click();
  const face = group('2번 가공: 윗면 깎기');
  for (const [k, x] of [['공구 번호', '9'], ['지름', '50'], ['회전수', '1000'], ['깎는 이송', '500'], ['내려가는 이송', '200'], ['남길 높이', '-1'], ['한 번에 내려가는 깊이', '1'], ['옆으로 먹는 폭', '30'], ['바닥에 남길 살', '0']] as const) put(k, x, face);
  button('위로', group('2번 가공: 윗면 깎기')).click();
  await wait('2번 가공에 넣은 구멍의 윗면(Z0)이 앞의 가공이 깎은 높이(Z-1)보다 높습니다. 구멍이 도면보다 1 얕아집니다.');
  button('빼기', group('1번 가공: 윗면 깎기')).click();
  await vi.waitFor(() => expect(body()).not.toContain('얕아집니다.'), SOON);
  // 이송이 맞물리지 않는 컨트롤러와, 설명서를 읽지 못한 컨트롤러에는 탭을 짓지 않는다
  put('컨트롤러', 'mach3');
  await wait('이 컨트롤러의 G84는 이송이 주축과 맞물리지 않아');
  put('컨트롤러', 'haas');
  await wait('이 컨트롤러의 탭 사이클을 제조사의 설명서에서 확인하지 못해');
  expect([body().includes('「나사를 내는 법」에서 나사 밀을 고르면 탭 없이 지을 수 있습니다.'), untold()]).toEqual([true, []]);
  put('컨트롤러', 'fanuc');
  await ready();
});
it('655차: 나사를 나사 밀로 내면 탭이 없는 컨트롤러에서도 짓고, 왼나사도 짓는다. 드릴은 탭보다 얕아도 된다', async () => {
  button('닫기').click();
  startCraft({ openBuffer: (_, data) => void opened.push(new TextDecoder().decode(data)) });
  await ready();
  put('컨트롤러', 'haas');
  const set = (): HTMLElement => group('2번 묶음');
  put('나사를 내는 법', 'mill', set());
  put('나사', 'm8x1.25 lh', set());
  expect([field('나사', set()).value, body().includes('2번 묶음: 도면과 같다는 표시'), body().includes('나사 밀 M8X1.25 LH: 공구 번호, 공구의 지름')]).toEqual(['M8X1.25 LH', true, true]);
  sure(2);
  for (const [k, x] of [['공구 번호', '6'], ['공구의 지름', '5.5'], ['축을 따라 놓인 산의 수', '3'], ['앞 끝에서 첫 산의 가운데까지', '0.7'], ['날의 수', '3'], ['회전수', '4000'], ['날당 이송', '0.03'], ['내려가는 이송', '300'], ['목의 지름', '4'], ['날 끝에서 굵은 자루까지의 길이', '25'], ['나눠 깎는 몫', '100']] as const) put(k, x, group('M8X1.25 LH'));
  await ready();
  // 나사 밀의 끝 = 10 + 0.75 × 1.25 + 0.7 = 11.6375. 드릴의 온 지름은 거기서 여유 1을 더
  const rows = [...box().querySelectorAll('table[aria-label="묶음마다 다시 읽어 잰 공구의 차례와 깊이"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join('|'));
  expect(rows.slice(3)).toEqual(['||드릴|2|⌀6.8|Z-14.68|Z-12.637|—|—', '||나사 밀|6|⌀5.5|Z-11.637|—|1.25|1']);
  expect([body().includes('산 3개를 함께 내며 3.75씩 건너뛰어 3번 되풀이합니다.'), untold()]).toEqual([true, []]);
  button('새 문서로 열기').click();
  const text = opened.at(-1)!;
  expect([text.includes('T6 M6 (T6 D5.5 THREAD MILL M8X1.25 LH)'), / G3 |\bG3\b/.test(text.slice(text.indexOf('LEFT HAND'))), (text.match(/G84/g) ?? []).length]).toEqual([true, false, 0]);
});
