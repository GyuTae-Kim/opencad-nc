// @vitest-environment jsdom
/**
 * 638차: 「기계에 걸 차례」 상자(src/app/queue-ui.ts). 셈의 답은 tests/queue638.test.ts가 본다. 여기서는 프로그램의 공구가 바른 물음이 되는지와, 화면 · 종이 · CSV가 같은 답인지 본다.
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { createDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { startKit } from '../../src/app/kit-ui';
import type { LoadCell } from '../../src/app/load-ui';
import type { InfoPanel } from '../../src/app/panel-info';
import { parseForView } from '../../src/app/payload';
import type { ParseRequest, ParseResponse } from '../../src/app/protocol';
import { startQueue } from '../../src/app/queue-ui';
import { defaultSettings } from '../../src/app/settings';
import * as sheet from '../../src/app/sheet';

class FakeWorker {
  onmessage: ((e: { data: ParseResponse }) => void) | null = null;
  postMessage(m: ParseRequest): void {
    queueMicrotask(() => this.onmessage!({ data: { id: m.id, type: 'done', result: parseForView(m.name, new Uint8Array(m.bytes), m.nc) } }));
  }
  terminate(): void {}
}
/** 공구마다 100 mm를 F100으로(1분) */
const prog = (...tools: string[]): string => `G21 G90\n${tools.map((t) => `${/^T\d+/.exec(t)![0]} M6 (${t})\nG0 X0 Y0 Z5\nG1 Z0 F1000\nX100. F100\nG0 Z5.\n`).join('')}M30\n`;
const A = prog('T1 D10 END MILL', 'T2 D5 DRILL');
/** T1이 다른 공구이고, D5 드릴은 T4다 */
const B = prog('T1 D8 BALL', 'T4 D5 DRILL');

async function box(others: [string, string][]): Promise<{ again(): void; el: HTMLElement; press(t: string): void; set(label: string, v: string): void; rows(): string[]; solved(): Promise<void> }> {
  document.body.innerHTML = '<div id="app"><main></main></div>';
  const bytes = new TextEncoder().encode(A);
  const d = createDoc('a.nc', bytes.length, parseForView('a.nc', bytes.slice(), { dialect: 'fanuc' }));
  startKit(d);
  const p = { doc: d, body: document.querySelector('main')!, host: { doc: d, settings: defaultSettings(), touch: false } } as unknown as InfoPanel;
  startQueue(p, d);
  const el = document.querySelector<HTMLElement>('.sc-box')!;
  const again = (): void => startQueue(p, d);
  const press = (t: string): void => [...el.querySelectorAll('button')].find((b) => b.textContent === t)!.click();
  if (others.length) {
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      Object.defineProperty(this, 'files', { value: others.map(([name, text]) => ({ name, arrayBuffer: async () => new TextEncoder().encode(text).buffer })) });
      this.dispatchEvent(new Event('change'));
    });
    press('다른 프로그램 더하기…');
    pick.mockRestore();
    await vi.waitFor(() => expect(el.querySelectorAll('[aria-label$="약속한 날"]')).toHaveLength(others.length + 1));
  }
  return {
    again,
    el,
    press,
    set: (label, v) => {
      const at = el.querySelector<HTMLInputElement | HTMLSelectElement>(`:is(input, select)[aria-label="${label}"]`)!;
      at.value = v;
      at.dispatchEvent(new Event('change'));
    },
    rows: () => [...el.querySelectorAll('.qu-out tbody tr')].map((r) => [...r.children].map((c) => [...(c.querySelector('div') ? c.children : [c])].map((x) => x.textContent).join(' + ')).join(' | ')),
    solved: async () => {
      press('차례 찾기');
      await vi.waitFor(() => expect(el.querySelector('.qu-out')!.textContent).toMatch(/대어 본 답|대어 보지 못했습니다|걸 수 있는 프로그램이 없습니다/));
    },
  };
}

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
afterAll(() => vi.unstubAllGlobals());

it('공구가 겹치는 것끼리 잇고, 번호가 부딪치거나 옮겨 꽂는 것과 앱이 정한 값을 말한다. 종이와 CSV도 같은 답이다', async () => {
  const q = await box([['b.nc', B], ['c.nc', A]]);
  q.set('1번째 기계 비는 날', '2026-12-28');
  await q.solved();
  // a와 c를 잇고 b에서 T1을 갈고 드릴을 T4로 옮긴다: 2 + 0 + 2. 부품 하나 2분 남짓 + 소재 2분 + 작업 30분, 공구 하나 3분
  expect(q.rows()).toEqual([
    '1 | 1 a.nc | — | T1 D10 END MILL ø10 + T2 D5 DRILL ø5 | 12-28 · 0:00 | 12-28 · 0:40 | — | 1',
    '2 | 3 c.nc | — | — | 12-28 · 0:40 | 12-28 · 1:14 | — | 1',
    '3 | 2 b.nc | T1 D10 END MILL ø10 | T1 D8 BALL ø8 + T4 D5 DRILL ø5T2에서 옮김 | 12-28 · 1:14 | 12-28 · 1:54 | — | 1',
  ]);
  const out = q.el.querySelector('.qu-out')!;
  for (const t of [
    '공구를 4개 꽂고, 늦는 작업은 0개입니다. 넣은 차례대로 걸면 6개를 꽂고 0개가 늦습니다.',
    '걸 수 있는 차례를 모두 대어 본 답입니다.',
    'T1 번호는 같고 공구가 다릅니다. 갈아 끼우는 것으로 셌습니다: 1 T1 D10 END MILL ø10, 3 T1 D10 END MILL ø10, 2 T1 D8 BALL ø8',
    'D5 DRILL ø5 프로그램마다 번호가 다릅니다. 옮겨 꽂는 것으로 셌습니다. 프로그램의 번호를 맞추면 줄 수 있습니다: 1 T2, 3 T2, 2 T4',
    '넣지 않은 칸에는 앱이 정한 값을 썼습니다: 공구 하나 3분 · 부품마다 소재 2분 · 작업 바꾸기 30분 · 하루 8시간 · 넣지 않은 개수 1개',
    '공구 꽂기돌기약속한 날보다 늦음',
  ])
    expect(out.textContent).toContain(t);
  const printed = vi.spyOn(sheet, 'printNow').mockResolvedValue();
  q.press('인쇄');
  await vi.waitFor(() => expect(printed).toHaveBeenCalled());
  const paper = printed.mock.calls[0]![0];
  expect([paper.className, [...paper.querySelectorAll('tbody tr')].map((r) => r.children[1]!.textContent), !!paper.querySelector('.qu-chart svg')]).toEqual(['sheet', ['1 a.nc', '3 c.nc', '2 b.nc'], true]);
  let kept: readonly LoadCell[][][] = [];
  vi.spyOn(files, 'saveQueue').mockImplementation((_, tables) => void (kept = tables));
  q.press('CSV로 저장');
  await vi.waitFor(() => expect(kept).toHaveLength(2));
  expect([kept[0]!.map((r) => r.length), kept[1]!.slice(1).map((r) => r.slice(1, 6))]).toEqual([
    [16, 16, 16, 16],
    [
      [[1, 0], { file: 'a.nc' }, '꽂기', { file: 'T1 D10 END MILL ø10' }, ''],
      [[1, 0], { file: 'a.nc' }, '꽂기', { file: 'T2 D5 DRILL ø5' }, ''],
      [[3, 0], { file: 'b.nc' }, '빼기', { file: 'T1 D10 END MILL ø10' }, ''],
      [[3, 0], { file: 'b.nc' }, '꽂기', { file: 'T1 D8 BALL ø8' }, ''],
      [[3, 0], { file: 'b.nc' }, '옮겨 꽂기', { file: 'T4 D5 DRILL ø5' }, { file: 'T2' }],
    ],
  ]);
  // 값을 고치면 답을 버린다. 약속한 날이 b를 앞으로 당긴다
  q.set('2번째 프로그램 약속한 날', '2026-12-28');
  expect([out.textContent, q.el.querySelectorAll('.ud-actions button:disabled').length]).toEqual(['값이 바뀌었습니다. 차례를 다시 찾으십시오.', 2]);
  q.set('1번째 프로그램 만들 개수', '200');
  await q.solved();
  expect(q.rows().map((r) => r.split(' | ')[1])[0]).toBe('2 b.nc');
});

it('번호를 맞춰 쓰면 옮기지 않고, 번호밖에 모르는 공구는 모른다고 한다. 기계의 값은 기억하고 날짜는 기억하지 않는다', async () => {
  const bare = 'G21 G90\nT5 M6\nG0 X0 Y0 Z5\nG1 X10. F100\nM30\n';
  const q = await box([['b.nc', B], ['c.nc', bare], ['e.nc', bare]]);
  q.set('번호가 다른 같은 공구', 'match');
  q.set('1번째 기계 공구 자리', '1');
  await q.solved();
  const out = q.el.querySelector('.qu-out')!;
  // 공구가 둘인 a · b는 자리 하나에 걸 수 없다
  expect([q.rows().length, out.textContent!.match(/공구 자리가 1개 모자라 걸 수 없습니다\./g)?.length]).toEqual([2, 2]);
  expect(out.textContent).toContain('번호밖에 모르는 공구가 2개 있습니다. 다른 프로그램의 것과 같은지 몰라 프로그램마다 새로 꽂는 것으로 셌습니다.');
  q.set('1번째 기계 공구 자리', '10');
  await q.solved();
  // 드릴은 그대로: a 둘, b는 볼 하나, 번호뿐인 T5는 저마다
  expect(out.textContent).toContain('공구를 5개 꽂고');
  [...q.el.querySelectorAll<HTMLInputElement>('.qu-check input')].at(-1)!.click();
  await q.solved();
  expect(out.textContent).toContain('공구를 4개 꽂고');
  expect(JSON.parse(localStorage.getItem('opencad-nc.queue')!)).toMatchObject({ machines: [{ slots: 10 }], match: true, guess: true });
  expect(localStorage.getItem('opencad-nc.queue')).not.toMatch(/20\d\d-/);
});

it('걸 수 없다고 한 기계는 상자를 다시 열어도, 앞의 기계를 빼도 그 기계다', async () => {
  const q = await box([]);
  const boxes = (): boolean[] => [...document.querySelectorAll<HTMLInputElement>('.pl-form:first-of-type .qu-check input')].filter((x) => x.parentElement!.textContent !== '두 기계에 나눠도 됨').map((x) => x.checked);
  q.press('기계 더하기');
  q.press('기계 더하기');
  document.querySelectorAll<HTMLInputElement>('.pl-form:first-of-type .qu-check input')[1]!.click();
  expect(boxes()).toEqual([true, false, true]);
  q.press('닫기');
  q.again();
  expect(boxes()).toEqual([true, false, true]);
  [...document.querySelectorAll('[aria-label="1번째 기계"] button')].at(-1)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(boxes()).toEqual([false, true]);
});

it('끝난 뒤의 공구를 지금 꽂힌 공구로 이어받고, 나눠도 된다고 고른 작업은 기계마다의 개수를 적는다(639차)', async () => {
  const q = await box([]);
  const out = q.el.querySelector('.qu-out')!;
  await q.solved();
  expect(out.textContent).toContain('공구를 2개 꽂고');
  q.press('끝난 뒤의 공구를 지금 꽂힌 공구로 이어받기');
  expect([JSON.parse(localStorage.getItem('opencad-nc.queue')!).machines[0].now.map((x: { text: string }) => x.text), out.textContent, q.el.querySelector('[data-held="now 0"] summary')!.textContent]).toEqual([['T1 D10 END MILL ø10', 'T2 D5 DRILL ø5'], '이어받았습니다. 끝난 프로그램은 빼고 다음 프로그램을 더한 뒤 차례를 다시 찾으십시오.', '지금 꽂힌 공구 2개']);
  await q.solved();
  expect(out.textContent).toContain('공구를 0개 꽂고');
  // 늘 꽂아 두는 공구로 고르면 지금 꽂힌 것에서는 빠진다
  q.el.querySelector<HTMLInputElement>('[data-held="held 0"] input')!.click();
  expect([...q.el.querySelectorAll('.qu-held summary')].map((x) => x.textContent)).toEqual(['늘 꽂아 두는 공구 1개', '지금 꽂힌 공구 1개']);
  q.press('기계 더하기');
  q.set('1번째 프로그램 만들 개수', '200');
  q.set('먼저 볼 것', 'soon');
  [...q.el.querySelectorAll<HTMLLabelElement>('.qu-check')].find((x) => x.textContent === '두 기계에 나눠도 됨')!.querySelector('input')!.click();
  await q.solved();
  const parts = q.rows().map((r) => r.split(' | ').at(-1)!);
  expect([parts.length, parts.every((x) => x.endsWith(' / 200')), parts.reduce((n, x) => n + parseInt(x, 10), 0)]).toEqual([2, true, 200]);
  expect(out.textContent).toMatch(/1 a\.nc 개수를 \d+개와 \d+개로 나눴습니다\. 고정구도 두 벌이 듭니다\./);
});

it('고정구의 이름이 같은 작업을 잇고, 바꾸는 데와 앱이 정한 값을 적는다(639차)', async () => {
  const q = await box([['b.nc', A], ['c.nc', A]]);
  q.set('1번째 프로그램 고정구', 'Vise 1');
  q.set('2번째 프로그램 고정구', 'PLATE');
  q.set('3번째 프로그램 고정구', ' vise  1 ');
  await q.solved();
  const out = q.el.querySelector('.qu-out')!;
  const cells = [...out.querySelectorAll('tbody tr')].map((r) => r.children[1]!.textContent);
  expect(cells).toEqual(['1 a.nc고정구 바꿈: Vise 1', '3 c.nc고정구 그대로: vise  1', '2 b.nc고정구 바꿈: PLATE']);
  for (const t of ['고정구는 2번 바꿉니다.', '고정구가 같으면 10분']) expect(out.textContent).toContain(t);
});

it('나눈 작업이 늦으면 하나로 세고, CSV의 늦은 날은 늦게 끝나는 토막에만 적는다(639차 검토)', async () => {
  const q = await box([]);
  q.press('기계 더하기');
  q.set('1번째 기계 비는 날', '2026-12-28');
  q.set('2번째 기계 비는 날', '2026-12-28');
  q.set('1번째 프로그램 만들 개수', '100');
  q.set('1번째 프로그램 부품 하나의 시간(분)', '28');
  q.set('1번째 프로그램 약속한 날', '2026-12-28');
  [...q.el.querySelectorAll<HTMLLabelElement>('.qu-check')].find((x) => x.textContent === '두 기계에 나눠도 됨')!.querySelector('input')!.click();
  await q.solved();
  // 하나에 30분: 50시간을 반씩. 공구 둘 6분과 작업 바꾸기 30분을 더해 25시간 36분이면 나흘째다
  const says = q.el.querySelector('.qu-out')!.textContent!;
  for (const t of ['늦는 작업은 1개입니다.', '개수를 50개와 50개로 나눴습니다.', '주문은 둘이 다 끝나야 끝난 것이므로 늦는 작업 하나로 세고']) expect(says).toContain(t);
  let kept: readonly LoadCell[][][] = [];
  vi.spyOn(files, 'saveQueue').mockImplementation((_, tables) => void (kept = tables));
  q.press('CSV로 저장');
  await vi.waitFor(() => expect(kept.length).toBeGreaterThan(0));
  expect(kept[0]!.slice(1).map((r) => r.at(-1))).toEqual([[3, 0], '']);
});
