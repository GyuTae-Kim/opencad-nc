// @vitest-environment jsdom
/**
 * 640차: 「공구 바꿔 보기」 상자(src/app/swap-ui.ts). 셈의 답은 tests/swap640.test.ts가 본다. 여기서는 칸의 값이 바른 물음이 되는지, 되는 것부터 늘어놓는지, 모르는 것을 써도 된다고 하지 않는지, 새 파일이 고칠 줄만 고치는지 본다.
 * 해석 · 깎기 · 모양 견주기의 워커는 같은 셈을 바로 부른다.
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import type { InfoPanel } from '../../src/app/panel-info';
import { parseForView } from '../../src/app/payload';
import { defaultSettings } from '../../src/app/settings';
import * as sheet from '../../src/app/sheet';
import { SimView, type SimHost } from '../../src/app/sim';
import { startSwap } from '../../src/app/swap-ui';
import { SimRunner } from '../../src/sim/runner';
import type { ShapeInput } from '../../src/sim/shape';
import { shapeReplies } from '../../src/sim/shape-protocol';

class AnyWorker {
  onmessage: ((e: { data: never }) => void) | null = null;
  private readonly runner = new SimRunner((data) => this.onmessage?.({ data: data as never }), (run) => queueMicrotask(run), 1e9);
  constructor(private readonly url: URL) {}
  postMessage(m: never): void {
    const url = String(this.url);
    if (url.includes('sim.worker')) return this.runner.handle(m);
    if (url.includes('shape.worker')) return queueMicrotask(() => { for (const r of shapeReplies(m as ShapeInput)) this.onmessage?.({ data: r as never }); });
    const { id, name, bytes, nc } = m as { id: number; name: string; bytes: ArrayBuffer; nc: never };
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } as never }));
  }
  terminate(): void {}
}
const TEXT = 'G21 G90 G17 G54 G40\n(T1 D10 END MILL 4 FLUTE)\n(T2 D6 END MILL 2 FLUTE)\nT1 M6\nS3000 M3\nG0 X30. Y20. Z5.\nG1 Z-5. F400\nX16.\nY16.\nX44.\nY24.\nX16.\nY20.\nX30.\nG41 D1 G1 X30. Y10.\nX50.\nY30.\nX10.\nY10.\nX30.\nG40 Y20.\nG0 Z5.\nT2 M6\nS5000 M3\nG0 X30. Y20.\nG1 Z-6. F150\nX35.\nG0 Z5.\nM30\n';
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const press = (label: string): void => [...box().querySelectorAll('button')].find((b) => b.textContent === label)!.click();
const put = (label: string, v: string): void => {
  const el = box().querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]:is(input, select)`)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const said = (): string => box().querySelector('[role="status"]')!.textContent!;
const answers = (): string[] => [...box().querySelectorAll('.sw-one')].map((x) => x.querySelector('h4')!.textContent!);
const run = async (): Promise<void> => {
  press('써도 되는지 보기');
  await vi.waitFor(() => expect(said()).toMatch(/가진 공구 \d+개 가운데/), { timeout: 10_000 });
};
/** 가진 공구 하나를 더한다 */
const tool = (n: number, values: Record<string, string>): void => {
  press('공구 더하기');
  for (const [k, v] of Object.entries(values)) put(`가진 공구 ${n} ${k}`, v);
};
const EM = { '날 길이': '20', '홀더 밖 길이': '40', '날 수': '3' };
const NOOK = '안쪽 귀 4곳이 더 파입니다: 반지름 5 → 4, 가장 크게 0.414 mm. 도면에 귀의 반지름이 있으면 확인하십시오.';
let went: number[] = [];
let doc: NcDoc;
function open(as?: 'outline', text = TEXT): void {
  document.querySelector('#app')!.replaceChildren(document.createElement('main'));
  const bytes = new TextEncoder().encode(text);
  doc = createDoc('part.nc', bytes.length, parseForView('part.nc', bytes.slice(), { dialect: 'fanuc' }));
  if (as) doc.compAs = as;
  const quiet = (): void => {};
  const host = { viewer: null, doc, settings: defaultSettings(), touch: false, viewLayer: document.createElement('div'), refreshScene: quiet, holdScene: () => false, selectLine: (l: number) => went.push(l), selectMprOp: quiet, refreshPanel: quiet, renderToolbar: quiet };
  const sim = new SimView(host as unknown as SimHost);
  sim.setOptions({ res: 256, stock: { min: [0, 0, -20], max: [60, 40, 0] } });
  startSwap({ doc, body: document.querySelector('main')!, host: { ...host, simLoader: async () => sim } } as unknown as InfoPanel, doc);
}
/** 화면의 글마다 네 언어에서 한국어가 남는 것(화면의 번역층과 같은 셈으로) */
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"], [data-i18n-skip]')) out.push(walk.currentNode.textContent!);
  for (const x of root.querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l)) ? [`${l}: ${x}`] : [])));
};

beforeAll(() => {
  vi.stubGlobal('Worker', AnyWorker);
  const app = document.createElement('div');
  app.id = 'app';
  document.body.replaceChildren(app);
});
beforeEach(() => {
  localStorage.clear();
  went = [];
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.replaceChildren();
});

it('되는 것부터 늘어놓고, 어긋난 데의 크기와 줄, 바꿀 보정 값과 회전수를 적는다. 새 파일은 고칠 값만 고친다', async () => {
  open('outline');
  expect(said()).toBe('가진 공구를 하나는 더하십시오.');
  tool(1, { 이름: 'THICK', 지름: '12', ...EM });
  tool(2, { 이름: 'SHORT', 지름: '10', ...EM, '날 길이': '3', '날 수': '4' });
  tool(3, { 이름: 'THIN', 지름: '8', ...EM });
  tool(4, { 이름: 'TAP', 갈래: 'tap', 지름: '10' });
  await run();
  expect([said(), answers()]).toEqual(['가진 공구 3개 가운데 쓸 수 있는 것 1개', ['값을 바꾸면 쓸 수 있음 THIN · 평 엔드밀 ø8', '쓸 수 없음 SHORT · 평 엔드밀 ø10', '쓸 수 없음 THICK · 평 엔드밀 ø12']]);
  const text = box().textContent!;
  for (const t of ['기계의 보정 D1: 반지름 5 → 4(지름으로 넣는 기계면 10 → 8)', 'S3000 F400 → S3750 F375', '날 길이가 2 mm 모자라 자루가 소재에 닿습니다(있어야 하는 길이 5).', '살이 남는 데 4곳, 가장 크게 0.414 mm', NOOK, '갈래가 달라 보지 않은 공구 1개', '반경 보정을 켠 길과 공구의 가운데 길이 섞여 있습니다.']) expect(text).toContain(t);
  expect(left(box())).toEqual([]);

  const [saved, table, printed] = [vi.spyOn(files, 'saveText').mockImplementation(() => {}), vi.spyOn(files, 'saveSwap').mockImplementation(() => {}), vi.spyOn(sheet, 'printNow').mockResolvedValue()];
  press('CSV로 저장');
  press('인쇄');
  await vi.waitFor(() => expect([table.mock.calls.length, printed.mock.calls.length]).toEqual([1, 1]));
  const sheets = table.mock.calls[0]![1];
  expect([sheets[0]!.length, sheets[1]!.filter((r) => JSON.stringify(r[0]) === '{"file":"THICK"}').length, sheets[2]![1]!.slice(3, 7)]).toEqual([8, 4, [[3000, 0], [400, 4], [3750, 0], [375, 4]]]);
  expect(printed.mock.calls[0]![0].textContent).toContain('값을 바꾸면 쓸 수 있음 THIN');
  // 더 파이는 귀는 종이와 CSV에도 줄과 함께 있다
  expect(printed.mock.calls[0]![0].textContent).toContain(NOOK);
  const nooks = sheets[1]!.filter((r) => r[3] === '안쪽 귀가 더 파임');
  expect([sheets[0]!.filter((r) => r[4] === NOOK).map((r) => r[0]), nooks.map((r) => [r[0], (r[4] as readonly number[])[0]!.toFixed(3)]), nooks.every((r) => (r[9] as { line: number }).line >= 14)]).toEqual([[{ file: 'THIN' }], Array.from({ length: 4 }, () => [{ file: 'THIN' }, '0.414']), true]);
  press('값을 바꾼 새 파일 짓기');
  await vi.waitFor(() => expect(box().textContent).toContain('고친 줄 2개'));
  expect(box().textContent).toContain('이 보정 값은 기계에만 있어 파일에서 고치지 못했습니다. 직접 바꾸십시오.');
  // 새 파일만 들고 기계로 가도 보이게: 답에 한 번, 새 파일 곁에 한 번
  expect(box().textContent!.split(NOOK).length - 1).toBe(2);
  expect(left(box())).toEqual([]);
  press('새 파일로 저장');
  await vi.waitFor(() => expect(saved).toHaveBeenCalled());
  expect([saved.mock.calls[0]![1], new TextDecoder().decode(saved.mock.calls[0]![2]), document.querySelector('.sc-box')]).toEqual(['-swap.nc', TEXT.replace('S3000', 'S3750').replace('F400', 'F375'), null]);
});

it('보정 값과 날 수를 모르면 아직 모른다고 하고, 넣은 공구를 기억한다. 줄을 누르면 닫고 그 줄로 간다', async () => {
  open();
  tool(1, { 이름: 'THIN', 지름: '8', '날 길이': '20' });
  await run();
  expect(answers()).toEqual(['아직 모름 THIN · 평 엔드밀 ø8']);
  for (const t of ['반경 보정 값을 모르는 길이 있어 두 모양을 견줄 수 없습니다.', '가진 공구의 날 수를 넣지 않아 이송을 셈하지 못했습니다.', '홀더 밖 길이나 홀더 지름을 넣지 않아 홀더가 닿는지 모릅니다(넉넉한 길이 5 mm).']) expect(box().textContent).toContain(t);
  // 값을 고치면 묵은 답을 지운다
  put('가진 공구 1 날 수', '4');
  expect([answers(), JSON.parse(localStorage.getItem('opencad-nc.toolbox')!).list['공구함 1'].tools[0]]).toEqual([[], { name: 'THIN', kind: 'flat', dia: 8, corner: null, angle: null, teeth: 4, flute: 20, shank: null, reach: null, holder: null, pitch: null }]);
  await run();
  expect([answers(), box().textContent!.includes('살이 남는 데')]).toEqual([['아직 모름 THIN · 평 엔드밀 ø8'], false]);
  // 상자에서 바로 고르면 깎기 탭의 것도 함께 바뀌고, 풀린다
  put('보정을 켠 줄에 적힌 길', 'outline');
  put('가진 공구 1 홀더 밖 길이', '40');
  await vi.waitFor(() => expect(doc.compAs).toBe('outline'));
  await run();
  expect(answers()).toEqual(['값을 바꾸면 쓸 수 있음 THIN · 평 엔드밀 ø8']);
  box().querySelector<HTMLElement>('.sw-one .linkish')!.click();
  expect([went.length, document.querySelector('.sc-box')]).toEqual([1, null]);
});

it('끝각이 다른 드릴은 Z까지, 프로그램이 적은 보정 값은 그 줄까지 고친 새 파일을 짓는다(641차)', async () => {
  const saved = vi.spyOn(files, 'saveText').mockImplementation(() => {});
  saved.mockClear();
  const make = async (text: string, values: Record<string, string>): Promise<string> => {
    localStorage.clear();
    open('outline', text);
    tool(1, values);
    await run();
    press('값을 바꾼 새 파일 짓기');
    await vi.waitFor(() => expect(box().textContent).toContain('고친 줄'));
    expect(left(box())).toEqual([]);
    const said = box().textContent!;
    press('새 파일로 저장');
    await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    const now = new TextDecoder().decode(saved.mock.calls[0]![2]).split('\n');
    saved.mockClear();
    return `${text.split('\n').flatMap((l, k) => (l === now[k] ? [] : [now[k]!])).join(' / ')} ${/구멍을 [\d.]+ mm 더 얕게/.exec(said)?.[0] ?? ''}${said.includes('기계에만 있어') ? '기계' : ''}`.trim();
  };
  const drill = 'G21 G90 G17 G54\nT1 M6 (T1 D10 DRILL 118DEG)\nS500 M3\nG0 X20. Y20. Z5.\nG81 X20. Y20. Z-15. R2. F120\nX40.\nG80\nG0 Z50.\nM30\n';
  // 5 ÷ tan 59° − 5 ÷ tan 70° = 1.184
  expect(await make(drill, { 이름: 'D10', 갈래: 'drill', 지름: '10', 끝각: '140', '날 길이': '60', '홀더 밖 길이': '80' })).toBe('G81 X20. Y20. Z-13.816 R2. F120 구멍을 1.184 mm 더 얕게');
  expect(await make(TEXT.replace('S3000 M3', 'S3000 M3\nG10 L12 P1 R5.'), { 지름: '8', ...EM, '날 수': '4' })).toBe('S3750 M3 / G10 L12 P1 R4. / G1 Z-5. F500');
});
