// @vitest-environment jsdom
/**
 * 641차: 「남은 살 깎기」 상자(src/app/rest-ui.ts). 셈의 답은 tests/rest641.test.ts가 본다. 여기서는 넣지 않은 값을 짐작하지 않는지, 묻는 것을 묻는지, 확인을 거친 글만 저장하는지, 네 언어에 한국어가 남지 않는지 본다.
 * 해석 · 깎기 · 남은 살의 워커는 같은 셈을 바로 부른다.
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import type { InfoPanel } from '../../src/app/panel-info';
import { parseForView } from '../../src/app/payload';
import { startRest } from '../../src/app/rest-ui';
import { defaultSettings } from '../../src/app/settings';
import * as sheet from '../../src/app/sheet';
import { SimView, type SimHost } from '../../src/app/sim';
import { checkRest, makeRest } from '../../src/rest';
import { lineEdge } from '../../src/rest-curve';
import type { RestJob } from '../../src/worker/rest.worker';

const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
/** 다시 본 답을 거짓으로 바꿔 본다 */
let fault: 'wall' | null = null;
class AnyWorker {
  onmessage: ((e: { data: never }) => void) | null = null;
  constructor(private readonly url: URL) {}
  postMessage(m: never): void {
    const say = (data: unknown): void => this.onmessage?.({ data: data as never });
    queueMicrotask(() => {
      if (String(this.url).includes('rest.worker')) {
        const q = m as RestJob;
        return say(q.type === 'make' ? { type: 'made', made: run(makeRest(q.ask)) } : { type: 'checked', fault: fault ? { fault, move: 3 } : run(checkRest(q.ask, q.made, q.path, q.near)) });
      }
      const { id, name, bytes, nc } = m as { id: number; name: string; bytes: ArrayBuffer; nc: never };
      say({ id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) });
    });
  }
  terminate(): void {}
}
const HEAD = 'G21 G90 G17 G54 G40\nG91 G28 Z0.\nG90\nT1 M6 (T1 D10 END MILL 4 FLUTE)\nS3000 M3\nG43 H1 Z50.\nG0 X30. Y20. Z5.\nG1 Z-5. F400\nX16.\nY16.\nX44.\nY24.\nX16.\nY20.\nX30.\n';
const OUTLINE = `${HEAD}G41 D1 G1 X30. Y10.\nX50.\nY30.\nX10.\nY10.\nX30.\nG40 Y20.\nG0 Z50.\nM30\n`;
const CENTER = `${HEAD}Y15.\nX45.\nY25.\nX15.\nY15.\nX30.\nG0 Z50.\nM30\n`;
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const button = (label: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === label)!;
const put = (label: string, v: string): void => {
  const el = box().querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]:is(input, select)`)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const said = (): string => box().querySelector('[role="status"]')!.textContent!;
const go = async (want: RegExp): Promise<void> => {
  button('남은 살을 찾아 길 짓기').click();
  await vi.waitFor(() => expect(said()).toMatch(want), { timeout: 10_000 });
};
const rows = (): string[] => [...box().querySelectorAll('table[aria-label="살이 남은 자리"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join(' | '));
let drawn = 0;
let doc: NcDoc;
let reopen = (): void => {};
function open(text: string, as?: 'outline', stock = true): void {
  document.querySelector('#app')!.replaceChildren(document.createElement('main'));
  const bytes = new TextEncoder().encode(text);
  doc = createDoc('part.nc', bytes.length, parseForView('part.nc', bytes.slice(), { dialect: 'fanuc' }));
  if (as) doc.compAs = as;
  const quiet = (): void => {};
  const host = { viewer: { getCamera: () => null }, applyDoc: () => drawn++, doc, settings: defaultSettings(), touch: false, viewLayer: document.createElement('div'), refreshScene: quiet, holdScene: () => false, selectLine: quiet, selectMprOp: quiet, refreshPanel: quiet, renderToolbar: quiet };
  const sim = new SimView({ ...host, viewer: null } as unknown as SimHost);
  sim.setOptions({ res: 256, ...(stock ? { stock: { min: [0, 0, -20], max: [60, 40, 0] } } : {}) });
  reopen = () => startRest({ doc, body: document.querySelector('main')!, host: { ...host, simLoader: async () => sim } } as unknown as InfoPanel, doc);
  reopen();
}
const VALUES = { '공구 번호나 이름': '7', '작은 공구의 지름': '4', '작은 공구의 날 수': '3', '작은 공구의 날 길이': '12', '작은 공구의 홀더 밖 길이': '25', 회전수: '5000', '깎는 이송': '450', '내려가는 이송': '120', '한 번에 내려가는 깊이': '2.5', '옆으로 먹는 폭': '1', '벽에 남길 여유': '0', '안전 높이': '50', '이송으로 내려가기 시작하는 높이': '2' };
const fill = (): void => {
  for (const [k, x] of Object.entries(VALUES)) put(k, x);
};
/** 화면의 글마다 네 언어에서 한국어가 남는 것(화면의 번역층과 같은 셈으로) */
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"], [data-i18n-skip]')) out.push(walk.currentNode.textContent!);
  for (const x of root.querySelectorAll('[aria-label], [placeholder]')) for (const k of ['aria-label', 'placeholder']) if (x.getAttribute(k)) out.push(x.getAttribute(k)!);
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
  fault = null;
  drawn = 0;
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.replaceChildren();
});

it('도면에서 지어 연 문서면 가운데 길뿐이어도 도면의 선을 윤곽으로 쓰고 귀의 모양을 묻지 않는다. 높이는 지을 때의 것이다(650차)', async () => {
  open(CENTER);
  const at: [number, number][] = [[10, 10], [50, 10], [50, 30], [10, 30]];
  const nc = doc.nc!;
  doc.drawnBy = { nc, rims: at.map((p, k) => ({ e: lineEdge(...p, ...at[(k + 1) % 4]!), side: 1, floor: -5, from: 0, to: nc.source.lineCount, r: 5, leave: 0 })), safe: 50, near: 3, top: 0 };
  button('닫기').click();
  reopen();
  const value = (label: string): string => box().querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!.value;
  expect([['안전 높이', '이송으로 내려가기 시작하는 높이', '소재 윗면의 높이'].map(value), box().textContent!.includes('이 프로그램을 지은 도면의 선을 윤곽으로 씁니다.'), left(box())]).toEqual([['50', '3', '0'], true, []]);
  fill();
  await go(/^살이 남은 자리 4곳 가운데 4곳을/);
  expect([box().textContent!.includes('공구의 가운데 길이 만든 벽'), rows().map((r) => r.split(' | ')[1])]).toEqual([false, ['X10 Y10 Z-5', 'X50 Y10 Z-5', 'X50 Y30 Z-5', 'X10 Y30 Z-5']]);
  // 다시 읽어 문서가 바뀌었으면 줄이 달라졌을 수 있어 쓰지 않는다
  doc.drawnBy = { ...doc.drawnBy, nc: { ...nc } };
  button('닫기').click();
  reopen();
  expect(box().textContent!.includes('이 프로그램을 지은 도면의 선을 윤곽으로 씁니다.')).toBe(false);
});

it('넣지 않은 값을 말하고, 다 넣으면 귀마다의 답과 새 프로그램이 나온다. 저장 · 인쇄 · CSV · 3D', async () => {
  open(OUTLINE, 'outline');
  await go(/^넣지 않은 값/);
  expect([said(), left(box())]).toEqual(['넣지 않은 값: 공구 번호나 이름, 지름, 날 길이, 홀더 밖 길이, 회전수, 깎는 이송, 내려가는 이송, 한 번에 내려가는 깊이, 옆으로 먹는 폭, 벽에 남길 여유, 안전 높이, 이송으로 내려가기 시작하는 높이', []]);
  fill();
  // π × 4 × 5000 ÷ 1000, 450 ÷ 5000 ÷ 3
  expect(box().textContent).toContain('절삭 속도 63 m/min · 날 하나의 이송 0.03 mm');
  put('도면의 귀 반지름', '1.5');
  await go(/도면의 귀 반지름보다/);
  put('도면의 귀 반지름', '');
  await go(/^살이 남은 자리/);
  expect([said(), rows()[0]]).toEqual(['살이 남은 자리 4곳 가운데 4곳을 마저 깎습니다.', expect.stringMatching(/^1 \| X50 Y10 Z-5 \| 2\.071 \| 0\.828 \| .+ \| 마저 깎음$/)]);
  for (const t of ['허공에서 한 번 돌려 보십시오.', '귀마다 많으면 2층으로 나눠 깎습니다.', '공구 길이 보정 H7에', '프로그램 번호(O)는 넣지 않았습니다.']) expect(box().textContent).toContain(t);
  expect([left(box()), box().querySelectorAll('.rm-plan path').length]).toEqual([[], 2]);
  const [saved, table, printed] = [vi.spyOn(files, 'saveText').mockImplementation(() => {}), vi.spyOn(files, 'saveRest').mockImplementation(() => {}), vi.spyOn(sheet, 'printNow').mockResolvedValue()];
  button('CSV로 저장').click();
  button('인쇄').click();
  await vi.waitFor(() => expect([table.mock.calls.length, printed.mock.calls.length]).toEqual([1, 1]));
  expect([table.mock.calls[0]![1][0]!.length, printed.mock.calls[0]![0].textContent!.includes('허공에서 한 번 돌려 보십시오.'), left(printed.mock.calls[0]![0] as HTMLElement)]).toEqual([5, true, []]);
  button('새 파일로 저장').click();
  await vi.waitFor(() => expect(saved).toHaveBeenCalled());
  const text = new TextDecoder().decode(saved.mock.calls[0]![2]);
  expect([saved.mock.calls[0]![1], text.includes('T7 M6 (T7 D4 END MILL)'), text.includes('G43 H7 Z50.'), document.querySelector('.sc-box')]).toEqual(['-rest.nc', true, true, null]);
  // 넣은 값은 이 문서에서 기억한다. 3D의 새 길은 상자를 닫아도 남고 다시 열어 지운다
  startRest({ doc, body: document.querySelector('main')!, host: { viewer: { getCamera: () => null }, applyDoc: () => drawn++, doc, settings: defaultSettings(), simLoader: async () => null } } as unknown as InfoPanel, doc);
  expect([box().querySelector<HTMLInputElement>('[aria-label="깎는 이송"]')!.value, button('3D의 새 길 지우기').hidden]).toEqual(['450', true]);
});
it('642차: 본 프로그램 뒤에 이은 한 파일을 고르면 잇고 다시 읽어 저장한다. 번호가 부딪치면 묻는다', async () => {
  open(OUTLINE, 'outline');
  fill();
  put('공구 번호나 이름', '1');
  await go(/본 프로그램이 그 번호로 부르는 공구의 지름이 다릅니다/);
  put('공구 번호나 이름', '7');
  await go(/4곳을 마저 깎습니다/);
  // 지은 길은 그대로 두고 잇기만 한다
  put('저장할 파일', 'one');
  await vi.waitFor(() => expect(box().textContent).toContain('프로그램 번호와 이름은 본 프로그램과 같습니다.'));
  expect([button('새 파일로 저장').disabled, left(box())]).toEqual([false, []]);
  const saved = vi.spyOn(files, 'saveText').mockImplementation(() => {});
  saved.mockClear();
  button('새 파일로 저장').click();
  await vi.waitFor(() => expect(saved).toHaveBeenCalled());
  const text = new TextDecoder().decode(saved.mock.calls[0]![2]);
  expect([saved.mock.calls[0]![1], text.includes(OUTLINE.slice(0, OUTLINE.indexOf('M30'))), text.indexOf('T7 M6') > text.indexOf('G41 D1'), text.match(/M30/g)!.length]).toEqual(['-with-rest.nc', true, true, 1]);
});
it('다시 읽어 벽을 파고들면 저장하지 않고, 소재 윗면을 어림했으면 묻는다', async () => {
  open(OUTLINE, 'outline');
  fill();
  fault = 'wall';
  await go(/지은 길이 없습니다/);
  expect([box().textContent!.includes('윤곽보다 벽에 가까이 지나갑니다.'), button('새 파일로 저장').disabled, button('3D에서 새 길 보기').disabled, rows()[0]!.endsWith('길을 지었으나 쓰지 않음'), left(box())]).toEqual([true, true, true, true, []]);
  open(OUTLINE, 'outline', false);
  await go(/^넣지 않은 값: 소재 윗면$/);
  put('소재 윗면의 높이', '0');
  fault = null;
  await go(/4곳을 마저 깎습니다/);
  button('3D에서 새 길 보기').click();
  expect([doc.drawn!.map((l) => l.id), doc.drawn![0]!.positions.length > 0, drawn, document.querySelector('.sc-box')]).toEqual([['rest-cut', 'rest-rapid'], true, 1, null]);
});

it('보정을 켠 길이 윤곽인지 모르면 묻고, 가운데 길의 벽은 묻기 전에는 짓지 않는다', async () => {
  open(OUTLINE);
  fill();
  await go(/도면의 윤곽인지 알 수 없습니다/);
  open(CENTER);
  await go(/^세어야 할 만큼/);
  expect([box().textContent!.includes('공구의 가운데 길만 적은 벽이 만든 귀가 4곳 더 있습니다.'), left(box())]).toEqual([true, []]);
  put('공구의 가운데 길이 만든 벽', 'walls');
  await go(/4곳 가운데 4곳을/);
});
