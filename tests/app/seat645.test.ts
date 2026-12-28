// @vitest-environment jsdom
/**
 * 645차: 여러 자리에 놓은 파일의 화면 — 깎기 탭의 소재와 고정구(자리마다), 옆 자리의 소재와 바이스에 닿는 줄, 정보 탭의 「자리마다의 원점」, 이동 범위 · 돌리기 전 확인 · 작업 시트가 같은 답을 내는지.
 * 부품은 40 × 20, 둘째 자리는 X95 Y0 Z8이고 답은 손셈이다.
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import { shop } from '../../src/app/machine';
import { NcPanel, loadPanelInfo, type PanelHost } from '../../src/app/panel';
import type { InfoPanel } from '../../src/app/panel-info';
import { parseForView } from '../../src/app/payload';
import { renderReach, startReach } from '../../src/app/reach-ui';
import { renderSeats } from '../../src/app/seat-ui';
import { defaultSettings } from '../../src/app/settings';
import { buildSheet } from '../../src/app/sheet';
import { SimView, type SimHost } from '../../src/app/sim';
import type { SimRequest } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';

class AnyWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  private runner = new SimRunner((m) => this.onmessage?.({ data: m } as MessageEvent), (r) => queueMicrotask(r), 1e9);
  postMessage(m: SimRequest | { type: 'open'; id: number; name: string; bytes: ArrayBuffer; nc: never }): void {
    if (m.type !== 'open') return this.runner.handle(m);
    const { id, name, bytes, nc } = m;
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } } as never));
  }
  terminate(): void {}
}
const quiet = (): void => {};
/** 둘째 자리로 갔다가 처음 자리로 돌아온다. over = 건너가는 높이(처음 자리에서 잰 값) */
const FILE = (over: number): string => `%\nO1\n(SEAT 1 G54)\n(SEAT 2 G55 X95. Y0. Z8.)\n(T1 D=10. EM10)\nG21 G90 G17\nT1 M6\nS2000 M3\nG54 G0 X10. Y10.\nG43 H1 Z50.\nG0 Z2.\nG1 Z-2. F300.\nX30. Y15.\nG0 Z${over}.\nG55\nX10. Y10.\nG0 Z${over - 8}.\nG1 Z-2. F300.\nX30. Y15.\nG0 Z${over - 8}.\nG54\nX10. Y10.\nG0 Z50.\nG91 G28 Z0.\nM30\n%\n`;
let doc: NcDoc;
const kept = vi.fn();
function show(over = 40, options: object = {}, edit = (t: string): string => t): { sim: SimView; tab: HTMLElement; p: InfoPanel; draw: () => void } {
  shop.book = null;
  document.body.innerHTML = '<div id="app"><main></main></div>';
  const bytes = new TextEncoder().encode(edit(FILE(over)));
  doc = createDoc('two.nc', bytes.length, parseForView('two.nc', bytes, options as never), options as never);
  const sim = new SimView({ viewer: null, doc, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: quiet, holdScene: () => false, selectLine: quiet, selectMprOp: quiet, refreshPanel: quiet, renderToolbar: quiet } as unknown as SimHost);
  sim.setOptions({ res: 256 } as never);
  const tab = document.querySelector('main')!;
  const p = { host: { settings: defaultSettings(), reparse: kept, touch: false }, body: tab, doc, render: quiet, gotoWarning: quiet } as unknown as InfoPanel;
  return { sim, tab, p, draw: () => { tab.replaceChildren(); sim.renderTab(tab, doc); } };
}
const box = (root: ParentNode, label: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const put = (el: HTMLInputElement | HTMLSelectElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const hits = async (sim: SimView): Promise<string[]> => ((await sim.precheck(doc, quiet, new AbortController().signal)) as { touch: { rows: { line: number; on: unknown; state: string }[] } }).touch.rows.filter((r) => r.state === '닿음').map((r) => `${r.line + 1} ${String(r.on)}`);
/** 네 언어에서 한국어가 남는 글 */
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"], [data-i18n-skip]')) out.push(walk.currentNode.textContent!);
  for (const x of root.querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  for (const x of root.querySelectorAll('[data-i18n-skip]')) out.push([...x.childNodes].map((n) => (n instanceof Element ? '\ue000' : n.textContent)).join(''));
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};

beforeAll(() => {
  vi.stubGlobal('Worker', AnyWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
beforeEach(() => {
  localStorage.clear();
  kept.mockClear();
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('소재는 자리마다 하나이고, 처음 자리에 넣은 소재를 같은 부품의 자리가 함께 쓴다. 높은 소재를 넣으면 건너가다 옆 자리를 치는 줄이 나온다', async () => {
  const { sim, tab, draw } = show(10);
  draw();
  // 어림한 소재: 공구 반지름 5와 여유 2, 윗면은 저마다의 Z0
  const z = (): string[] => ['X 범위 — 최소', 'X 범위 — 최대', 'Z 범위(바닥 ~ 윗면) — 최대'].map((l) => box(tab, l).value);
  expect([z(), [...tab.querySelectorAll('[aria-label="고칠 자리"] option')].map((o) => o.textContent), left(tab)]).toEqual([['3', '37', '0'], ['G54', 'G55'], []]);
  expect(await hits(sim)).toEqual([]);
  // 윗면을 Z4로: 둘째 자리의 윗면은 처음 자리에서 12라, Z10으로 건너가는 줄(가는 것과 돌아오는 것)이 거기에 닿는다
  put(box(tab, 'Z 범위(바닥 ~ 윗면) — 최대'), '4');
  expect(await hits(sim)).toEqual(['11 소재', '16 소재', '22 옆 자리의 소재 · G55']);
  draw();
  put(box(tab, '고칠 자리'), '1');
  draw();
  expect(z()).toEqual(['3', '37', '4']);
  // 둘째 자리에 따로 넣으면 그 자리만 바뀐다
  put(box(tab, 'Z 범위(바닥 ~ 윗면) — 최대'), '0');
  expect(await hits(sim)).toEqual(['11 소재']);
  // 한 소재에 모두: 하나의 상자다
  put(box(tab, '자리들의 소재'), 'one');
  draw();
  expect([z().slice(0, 2), box(tab, '고칠 자리')]).toEqual([['0.4', '134.6'], null]);
});

it('파일의 첫 급속이 온 자리가 소재 안이면 그 줄이 목록에 나온다(646차)', async () => {
  const { sim, tab, draw } = show(40, {}, (t) => t.replace('Z50.\nG0 Z2.', 'Z2.'));
  draw();
  expect(await hits(sim)).toEqual([]);
  put(box(tab, 'Z 범위(바닥 ~ 윗면) — 최대'), '4');
  expect(await hits(sim)).toEqual(['10 소재']);
});

it('처음 자리에 놓은 바이스는 다른 자리에도 놓이고, 건너가다 옆 자리의 바이스를 치는 줄을 찾는다. 원점의 높이를 고치면 답도 바뀐다', async () => {
  const vise = { 'two.nc': { units: 'mm', clear: 0, faces: { up: { vise: null, clamps: [[-8, 0, -5, -2, 20, 5]], files: [], stays: true } } } };
  const at = async (over: number, options = {}, stays = true): Promise<string[]> => {
    localStorage.setItem('opencad-nc.sim.fixtures', JSON.stringify({ 'two.nc': { ...vise['two.nc'], faces: { up: { ...vise['two.nc'].faces.up, stays } } } }));
    return hits(show(over, options).sim);
  };
  // 둘째 자리의 클램프는 X87 ~ 93, 윗면 13(처음 자리에서 잰 값)
  expect([await at(12), await at(14), await at(12, {}, false)]).toEqual([['16 클램프 1 · G55', '22 클램프 1 · G55'], [], []]);
  // 원점이 10 높으면 윗면은 15다. 돌아올 때는 둘째 자리의 Z6, 곧 16이라 닿지 않는다. 높이가 같으면 윗면은 5이고 돌아올 때의 Z4만 닿는다
  expect([await at(14, { seats: { G54: [0, 0, 0], G55: [95, 0, 10] } }), await at(12, { seats: { G54: [0, 0, 0], G55: [95, 0, 0] } })]).toEqual([['16 클램프 1 · G55'], ['22 클램프 1 · G55']]);
});

it('원점의 칸을 고치면 그 표로 다시 읽고, 기계에 넣은 원점과 다르면 말하고 그 원점으로 놓는다. 이동 범위와 시트도 같은 말을 한다', async () => {
  localStorage.setItem('opencad-nc.machines', JSON.stringify({ use: 'M', list: { M: { min: [-500, -400, -500], max: [0, 0, 0], origins: { G54: [-300, -200, -400] }, lengths: { H1: [null, null, 90] } } } }));
  const { p, tab } = show();
  const draw = (): boolean => renderSeats(p, doc, tab);
  draw();
  expect([['X', 'Y', 'Z'].map((a) => box(tab, `G55 원점 ${a}(mm)`).value), [...tab.querySelectorAll('.sim-block, button')].length, left(tab)]).toEqual([['95', '0', '8'], 0, []]);
  put(box(tab, 'G55 원점 X(mm)'), '98.5');
  expect(kept.mock.calls).toEqual([[{ seats: { G54: [0, 0, 0], G55: [98.5, 0, 8] } }]]);
  // 이동 범위: 넣지 않은 G55는 G54에서 셈한다(−300 + 95 + 30 = −175, 끝은 X30)
  startReach(doc);
  const reach = document.createElement('div');
  tab.append(reach);
  renderReach(p, doc, reach);
  await vi.waitFor(() => expect(reach.querySelector('.reach-state')!.textContent).toBe('모두 범위 안입니다.'));
  expect([reach.textContent!.includes('넣지 않은 원점은, 넣은 원점과 자리마다의 거리에서 셈했습니다: G55'), [...reach.querySelectorAll('td')].some((t) => t.textContent!.startsWith('-175 '))]).toEqual([true, true]);
  // 기계에서 잡은 G55가 5 낮으면 저마다 같은 말을 한다
  shop.book!.list.M!.origins.G55 = [-205, -200, -397];
  draw();
  const says = '기계에 넣은 G55의 원점은 그린 자리와 Z-5 mm만큼 다릅니다.';
  const sheet = buildSheet(doc, null);
  expect([tab.textContent!.includes(says), sheet.textContent!.includes(says), left(tab)]).toEqual([true, true, []]);
  kept.mockClear();
  [...tab.querySelectorAll('button')].find((b) => b.textContent === '기계에 넣은 원점으로 놓기')!.click();
  expect(kept.mock.calls).toEqual([[{ seats: { G54: [0, 0, 0], G55: [95, 0, 3] } }]]);
  // 고친 자리로 읽었으면 머리에 적힌 값을 말하고 되돌릴 수 있다
  const next = show(40, { seats: { G54: [0, 0, 0], G55: [95, 0, 3] } });
  localStorage.clear();
  renderSeats(next.p, doc, next.tab);
  expect([next.tab.textContent!.includes('파일의 머리에 적힌 값과 다릅니다: X95 Y0 Z8'), buildSheet(doc, null).textContent!.includes('파일에 적힌 값 X95 Y0 Z8')]).toEqual([true, true]);
  kept.mockClear();
  [...next.tab.querySelectorAll('button')].find((b) => b.textContent === '파일에 적힌 값으로')!.click();
  expect(kept.mock.calls).toEqual([[{}]]);
});

it('원점의 칸을 고쳐 다시 읽으면 초점이 그 칸에 남는다. 한 좌표계에서만 깎는 파일에는 묶음이 없다', async () => {
  await loadPanelInfo();
  show();
  const main = document.querySelector('main')!;
  /** 조각을 받은 뒤 그 문서의 정보 탭을 연다. 고치면 앱처럼 다시 읽어 패널을 새로 그린다 */
  const open = (text: string): NcPanel => {
    const bytes = new TextEncoder().encode(text);
    const read = (o: object): NcDoc => Object.assign(createDoc('two.nc', bytes.length, parseForView('two.nc', bytes, o as never), o as never), { panelTab: 'info' });
    const host = { settings: defaultSettings(), measuring: false, touch: false, isPlaying: false, speed: 1, playbackInfo: () => null, groups: () => [], sceneIssues: () => [], reparse: (o: object) => { kept(o); panel.show(read(o)); } } as unknown as PanelHost;
    const panel = new NcPanel(host, main);
    panel.show(read({}));
    return panel;
  };
  const group = (p: NcPanel): HTMLElement | null => p.body.querySelector('[data-group="자리마다의 원점"]');
  const p = open(FILE(40));
  await vi.waitFor(() => expect(box(p.body, 'G55 원점 X(mm)')).not.toBeNull());
  expect(group(p)!.hidden).toBe(false);
  for (const [axis, v] of [['X', '98.5'], ['Z', '3']] as const) {
    const was = box(p.body, `G55 원점 ${axis}(mm)`);
    was.focus();
    put(was, v);
    const now = box(p.body, `G55 원점 ${axis}(mm)`);
    expect([now === was, document.activeElement === now, now.value]).toEqual([false, true, v]);
  }
  expect(kept.mock.calls.at(-1)).toEqual([{ seats: { G54: [0, 0, 0], G55: [98.5, 0, 3] } }]);
  // G55를 고르기만 하고 깎지 않는다
  const one = open(FILE(40).replace(/G55\n[^]*?\nG54\n/, 'G55\nG54\n'));
  expect(group(one)).toBeNull();
});
