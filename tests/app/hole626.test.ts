// @vitest-environment jsdom
/**
 * 626차: 공구 탭의 「구멍마다의 공정 점검」(src/app/hole-ui.ts), 「줄 번호 다시 매기기」(number-ui.ts), 합치기 상자의 줄 번호와 고정구(join-ui.ts). 셈의 답은 tests/holes626.test.ts · renumber626.test.ts가 본다.
 * 패널은 진짜이고 앱은 문서를 쥔 대역이다. 해석 워커는 같은 해석을 바로 부른다.
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import * as holeUi from '../../src/app/hole-ui';
import { NcPanel, loadPanelInfo, type PanelHost } from '../../src/app/panel';
import { parseForView } from '../../src/app/payload';
import type { ParseRequest, ParseResponse } from '../../src/app/protocol';
import { defaultSettings } from '../../src/app/settings';

class FakeWorker {
  onmessage: ((e: { data: ParseResponse }) => void) | null = null;
  postMessage(m: ParseRequest): void {
    queueMicrotask(() => this.onmessage!({ data: { id: m.id, type: 'done', result: parseForView(m.name, new Uint8Array(m.bytes), m.nc) } }));
  }
  terminate(): void {}
}
const enc = new TextEncoder();
const quiet = (): void => {};
const select = vi.fn();
async function open(text: string, tab: string, nc: object = { dialect: 'fanuc' }): Promise<{ d: NcDoc; p: NcPanel }> {
  await loadPanelInfo();
  const d = createDoc('a.nc', text.length, parseForView('a.nc', enc.encode(text), nc as never), nc as never);
  d.panelTab = tab as never;
  const app = document.createElement('div');
  app.id = 'app';
  document.body.replaceChildren(app);
  const host = {
    doc: d, viewer: null, settings: defaultSettings(), touch: false, phone: false, measuring: false, isPlaying: false, speed: 1,
    playbackInfo: () => null, groups: () => [], stopPlay: quiet, renderToolbar: quiet, renderStatus: quiet, renderNotices: quiet, refreshPlayStrip: quiet, togglePanel: quiet, applyDoc: quiet, selectLine: select, setHighlight: quiet,
  };
  const p = new NcPanel(host as unknown as PanelHost, app.appendChild(document.createElement('main')));
  p.show(d);
  return { d, p };
}
const button = (at: ParentNode, label: string): HTMLButtonElement => [...at.querySelectorAll('button')].find((b) => b.textContent === label)!;
const put = (at: ParentNode, label: string, v: string): void => {
  const el = [...at.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')].find((x) => x.getAttribute('aria-label') === label)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const give = (at: ParentNode, name: string, text: string): void => {
  button(at, '다른 프로그램 더하기…').click();
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [{ name, size: text.length, arrayBuffer: async () => enc.encode(text).buffer }] });
  input.dispatchEvent(new Event('change'));
};
/** 화면의 글마다 네 언어에서 한국어가 남는 것 */
const left = (el: Element): string[] => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) out.push(walk.currentNode.textContent!);
  for (const x of el.querySelectorAll('[aria-label], [title], [placeholder]')) for (const k of ['aria-label', 'title', 'placeholder']) out.push(x.getAttribute(k) ?? '');
  return out.filter((x) => /[가-힣]/.test(x)).flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  select.mockReset();
  document.body.replaceChildren();
});
afterAll(() => vi.unstubAllGlobals());

const P = [10, 30, 50, 70, 90];
const cut = (t: number, note: string, c: number, z: number, at: number[]): string => `(T${t} ${note})\nT${t} M6\nG0 G54 X${at[0]} Y0 S900 M3\nG43 H${t} Z50.\nG98 G${c} X${at[0]} Y0 Z${z} R2. F100\n${at.slice(1).map((x) => `X${x}\n`).join('')}G80\nG0 Z50.\n`;
const [DRILL, TAP] = [cut(2, 'D6.8 DRILL', 81, -25, P.filter((x) => x !== 50)), cut(3, 'M8 TAP', 84, -18, P)];

it('빠진 드릴과 묶음을 보이고, 자리를 누르면 그 줄로 간다. 갈래를 고르면 다시 셈하고 기억하며, 파일을 더하면 이어서 본다. 시트와 CSV에도 싣는다', async () => {
  const saved = vi.spyOn(files, 'saveHoles').mockImplementation(quiet);
  const { d, p } = await open(`G21 G90\n${DRILL}${TAP}M30\n`, 'tools');
  button(p.body, '구멍 공정 점검하기').click();
  const box = (): HTMLElement => [...p.body.querySelectorAll<HTMLElement>('.reach-box')].find((x) => x.querySelector('.hole-steps, .reach-state') && x.textContent!.includes('공구의 갈래'))!;
  const says = (): string[] => [...box().querySelectorAll('.hole-says .kit-item')].map((x) => x.textContent!);
  await vi.waitFor(() => expect(box().querySelector('.reach-state')!.textContent).toBe('구멍 자리 5곳 · 묶음 2개 · 확인할 것 2개'));
  expect(says()).toEqual(['앞에 뚫은 공구가 없음 · T3 M8 TAP · 다른 프로그램에서 뚫었으면 그 파일을 더하십시오', '빠진 공정 · T2 D6.8 DRILL · 묶음 1(자리 4곳)에는 들어감']);
  expect([...box().querySelector('.hole-steps')!.children].map((x) => x.textContent)).toEqual(['T2 D6.8 DRILL · 드릴 · ø6.8 · 끝 Z-25 · 온 지름의 끝 Z-22.957', 'T3 M8 TAP · 탭 가공 · ø8 · 끝 Z-18 · 바깥지름 − 피치 6.75 거친 나사로 봄 · 드릴과의 차 +0.05']);
  expect(left(box())).toEqual([]);
  // 탭의 셋째 자리(X50)
  const line = `G21 G90\n${DRILL}${TAP}`.split('\n').indexOf('X50', `G21 G90\n${DRILL}`.split('\n').length);
  box().querySelector<HTMLButtonElement>('.hole-spots button')!.click();
  expect(select).toHaveBeenCalledWith(line, [expect.any(Number)], true);
  // 줄을 고르면 앱이 탭을 다시 그린다: 누른 단추에 초점이 남고, 답은 다시 셈하지 않고 그대로 보인다
  const spot = [...box().querySelectorAll<HTMLElement>('.hole-spots button')].at(-1)!;
  spot.focus();
  p.render();
  expect([document.activeElement === spot, document.activeElement?.textContent, says().length]).toEqual([false, spot.textContent, 2]);

  put(box(), 'T2 D6.8 DRILL', 'center');
  await vi.waitFor(() => expect(says()[0]).toContain('자리 5곳'));
  expect(JSON.parse(localStorage.getItem('opencad-nc.holes')!).kinds).toEqual({ 'D6.8 DRILL|6.8': 'center' });
  put(box(), 'T2 D6.8 DRILL', '');
  await vi.waitFor(() => expect(says()).toHaveLength(2));
  put(box(), '탭 드릴 지름의 차의 한계(mm)', '0.01');
  await vi.waitFor(() => expect(says().join()).toContain('T2 D6.8 DRILL · ø6.8 · T3 M8 TAP · 바깥지름 − 피치 6.75 · 차 +0.05 · 자리 4곳'));
  put(box(), '탭 드릴 지름의 차의 한계(mm)', '');

  // 빠진 자리를 뚫는 파일을 먼저 돌리는 것으로 더한다
  give(box(), 'first.nc', `G21 G90\n${cut(9, 'D6.8 DRILL', 81, -25, [50])}M30\n`);
  await vi.waitFor(() => expect(says().join()).not.toContain('앞에 뚫은 공구가 없음'));
  expect(box().textContent).toContain('first.nc');
  put(box(), 'first.nc', '');
  await vi.waitFor(() => expect(says()[0]).toContain('구멍이 나기 전에 들어감 · 1: T3 M8 TAP · 구멍을 내는 공구가 뒤에 옴: 2: T9 D6.8 DRILL'));
  expect(left(box())).toEqual([]);

  button(box(), '구멍 공정 CSV로 저장').click();
  await vi.waitFor(() => expect(saved).toHaveBeenCalled());
  const [steps, check] = saved.mock.calls[0]![1];
  expect([steps!.length, check!.length, steps![1]!.length === steps![0]!.length, check![1]!.length === check![0]!.length]).toEqual([11, 2, true, true]);
  const paper = document.createElement('div');
  paper.append(...(await holeUi.printHoles(d)));
  expect([paper.querySelector('h2')!.textContent, paper.querySelectorAll('ul li').length, left(paper)]).toEqual(['구멍마다의 공정', 1, []]);
});

it('이름 없는 공구에 고른 갈래는 파일을 앞에 더해도 그 파일의 공구에 남고, 구멍을 뚫지 않는 공구는 갈래를 묻지 않는다', async () => {
  const bare = (t: number, c: number, z: number): string => cut(t, '', c, z, [10, 30]).replace(/^.*\n/, '');
  const { p } = await open(`G21 G90\n(T7 D10. END MILL)\nT7 M6\nG0 X0 Y80. S900 M3\nG43 H7 Z2.\nG1 Z-1. F90\nX50.\nG0 Z50.\n${bare(5, 81, -2)}${bare(3, 84, -18)}M30\n`, 'tools');
  button(p.body, '구멍 공정 점검하기').click();
  const at = (): HTMLElement => [...p.body.querySelectorAll<HTMLElement>('.reach-box')].find((x) => x.querySelector('.reach-state'))!;
  const kinds = (): string[] => [...at().querySelectorAll('select')].map((x) => `${x.getAttribute('aria-label')} ${x.value}`);
  // 처음에는 모두 보였다가, 셈이 끝나면 엔드밀이 빠지고 초점은 첫 칸에 남는다
  await vi.waitFor(() => expect(kinds()).toEqual(['T5 ', 'T3 ']));
  expect(document.activeElement?.getAttribute('aria-label')).toBe('T5');
  put(at(), 'T5', 'center');
  await vi.waitFor(() => expect(at().querySelector('.hole-says')?.textContent).toContain('앞에 뚫은 공구가 없음'));
  expect(localStorage.getItem('opencad-nc.holes')).toBeNull();
  give(at(), 'first.nc', `G21 G90\n${bare(5, 81, -25)}M30\n`);
  await vi.waitFor(() => expect(kinds()).toEqual(['1: T5 ', '2: T5 center', '2: T3 ', 'first.nc 1']));
});

const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const NUMBERED = 'N1 G21 G90\nN2 T1 M6\nG0 X0 Y0 S900 M3\nG43 H1 Z50.\nGOTO 7\nN7 G1 Z-1. F90\nX20.\nG0 Z50.\nN9 M30\n';
it('줄 번호를 다시 매겨 저장한다. 선반에서는 코드 탭의 단추가 바로 이 상자를 연다', async () => {
  const kept = vi.spyOn(files, 'saveText').mockImplementation(quiet);
  const first = (await open(NUMBERED, 'code')).p.el.querySelector<HTMLButtonElement>('.place-btn')!;
  first.click();
  await vi.waitFor(() => expect(box()).toBeTruthy());
  button(box(), '줄 번호 다시 매기기…').click();
  await vi.waitFor(() => expect(box()?.querySelector('h2')?.textContent).toBe('줄 번호 다시 매기기'));
  put(box(), '처음 번호', '100');
  put(box(), '간격', '5');
  button(box(), '짓고 견주기').click();
  const save = button(box(), '새 파일로 저장');
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  expect(box().querySelector('.rs-body')!.textContent).toMatch(/줄 번호 4개를 N100부터 N115까지 다시 매겼습니다\. 이동 \d+개가 모두 처음 파일과 같습니다\..*번호를 가리키는 줄 1개/);
  expect(left(box())).toEqual([]);
  save.click();
  await vi.waitFor(() => expect(kept).toHaveBeenCalled());
  expect([kept.mock.calls[0]![1], new TextDecoder().decode(kept.mock.calls[0]![2]).split('\n').filter((l) => /N|GOTO/.test(l))]).toEqual(['-numbered.nc', ['N100 G21 G90', 'N105 T1 M6', 'GOTO 110', 'N110 G1 Z-1. F90', 'N115 M30']]);

  const lathe = (await open('G21\nT0101\nG97 S900 M3\nG0 X50. Z2.\nG1 Z-9. F0.1\nM30\n', 'code', { dialect: 'fanuc', lathe: true })).p.el.querySelector<HTMLButtonElement>('.place-btn')!;
  expect([first.title, lathe.title, lathe.hidden]).toEqual(['프로그램 옮기고 돌리기', '줄 번호 다시 매기기 · 펼치기 · 합치기', false]);
  lathe.click();
  await vi.waitFor(() => expect(box()?.querySelector('h2')?.textContent).toBe('줄 번호 다시 매기기'));
  button(box(), '짓고 견주기').click();
  await vi.waitFor(() => expect(box().querySelector('.rs-why')?.textContent).toMatch(/^줄 번호\(N\)가 있는 줄이 없습니다\./));
});

it('합치며 줄 번호를 다시 매기고, 프로그램마다 놓은 클램프에 다른 프로그램의 공구가 닿는 줄을 말한다', async () => {
  // b.nc의 클램프: 놓는 자리(X40)까지 옮기면 X60 ~ 65, 윗면 Z5. a.nc는 Z2의 급속으로 X90까지 간다
  localStorage.setItem('opencad-nc.sim.fixtures', JSON.stringify({ 'b.nc': { units: 'mm', clear: 1, faces: { up: { vise: null, clamps: [[20, -5, -5, 25, 5, 5]], files: [], stays: true } } } }));
  const one = (more: string): string => `N1 G21 G90\nN2 T1 M6\nG0 X0 Y0 S900 M3\nG43 H1 Z50.\nZ2.\nG1 Z-1. F90\nX9.\nG0 Z2.\n${more}N3 G0 Z50.\nN4 M30\n`;
  const { startJoin } = await import('../../src/app/join-ui');
  const { p, d } = await open(one('X90.\n'), 'code');
  startJoin(p, d);
  give(box(), 'b.nc', one(''));
  await vi.waitFor(() => expect(box().querySelectorAll('.jn-tool')).toHaveLength(1));
  put(box(), '2번째 프로그램 놓는 자리 X', '40');
  put(box(), '2번째 프로그램 놓는 자리 Y', '0');
  put(box(), '줄 번호', 'new');
  button(box(), '짓고 견주기').click();
  await vi.waitFor(() => expect(button(box(), '새 파일로 저장').disabled).toBe(false));
  const text = box().querySelector('.rs-body')!.textContent!;
  expect(text).toMatch(/줄 번호 \d개를 N\d+부터 N\d+까지 다시 매겼습니다\./);
  // 645차: 머리에 자리마다의 원점 두 줄을 적는다
  expect(text).toMatch(/공구가 고정구에 닿음 1곳새 파일 12번 줄 X90\. T1 날 → 2 클램프 1 · 깊이 3 mm/);
  expect([/줄 번호\(N\)가 다른 프로그램과 겹칩니다/.test(text), left(box())]).toEqual([false, []]);
  // 볼 수 없는 고정구만 있으면 그 수만 말한다(놓는 자리 탓이 아니다)
  localStorage.setItem('opencad-nc.sim.fixtures', JSON.stringify({ 'b.nc': { units: 'mm', clear: 1, faces: { up: { vise: null, clamps: [], files: [{ name: 'jaw.stl', unit: 'mm', shift: [0, 0, 0] }], stays: true } } } }));
  button(box(), '짓고 견주기').click();
  await vi.waitFor(() => expect(box().querySelector('.rs-body')!.textContent).toMatch(/낮은 급속이 다른 부품을 지나지 않습니다\.보지 못한 고정구가 1개 있습니다/));
});
