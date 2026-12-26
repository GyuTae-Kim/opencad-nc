// @vitest-environment jsdom
/**
 * 625차: 「여러 프로그램을 한 파일로 합치기」 상자(src/app/join-ui.ts). 짓는 셈의 답은 tests/join625.test.ts가 본다.
 * 패널은 진짜이고 앱은 문서를 쥔 대역이다. 해석 워커는 같은 해석을 바로 부른다.
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { NcPanel, type PanelHost } from '../../src/app/panel';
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
const cut = (t: number, name: string, d: number, x: number): string => `(T${t} D=${d}. ${name})\nT${t} M6\nG0 G54 X${x}. Y0 S900 M3\nG43 H${t} Z50.\nG1 Z-1. F300\nX${x + 20}.\nG0 Z50.\n`;
const HEAD = '%\nO1\nG21 G90 G17\n';
const A = `${HEAD}${cut(1, 'FACE MILL', 50, 0)}${cut(2, 'END MILL', 10, 0)}M30\n%\n`;
const B = `${HEAD}${cut(1, 'END MILL', 10, 5)}${cut(3, 'FACE MILL', 50, 5)}M30\n%\n`;
const enc = new TextEncoder();
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const button = (label: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === label)!;
const put = (label: string, v: string): void => {
  const el = box().querySelector<HTMLInputElement | HTMLSelectElement>(`:is(input, select)[aria-label="${label}"]`)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const give = async (name: string, text: string): Promise<void> => {
  const n = box().querySelectorAll('.jn-row').length;
  button('다른 프로그램 더하기…').click();
  const input = box().querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [{ name, size: text.length, arrayBuffer: async () => enc.encode(text).buffer }] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect([box().querySelectorAll('.jn-row').length, document.querySelector('.toast')?.textContent ?? '']).toEqual([n + 1, '']));
};
/** 화면의 글마다 네 언어에서 한국어가 남는 것 */
const left = (el: Element): string[] => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) out.push(walk.currentNode.textContent!);
  for (const x of el.querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  return out.filter((x) => /[가-힣]/.test(x)).flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
afterAll(() => vi.unstubAllGlobals());

it('프로그램을 더하면 이름과 지름이 같은 공구를 묻고, 고른 뒤에만 지어 저장한다. 값을 고치거나 빼면 지은 것을 버린다', async () => {
  const kept = vi.spyOn(files, 'saveText').mockImplementation(() => {});
  const nc = { dialect: 'fanuc' };
  const d = createDoc('a.nc', A.length, parseForView('a.nc', enc.encode(A), nc as never), nc as never);
  const app = document.createElement('div');
  app.id = 'app';
  const space = app.appendChild(document.createElement('main'));
  document.body.replaceChildren(app);
  const quiet = (): void => {};
  const host = {
    doc: d, viewer: null, settings: defaultSettings(), touch: false, phone: false, measuring: false, isPlaying: false, speed: 1,
    playbackInfo: () => null, stopPlay: quiet, renderToolbar: quiet, renderStatus: quiet, renderNotices: quiet, refreshPlayStrip: quiet, togglePanel: quiet, applyDoc: quiet, selectLine: quiet,
  };
  const p = new NcPanel(host as unknown as PanelHost, space);
  p.show(d);
  p.el.querySelector<HTMLButtonElement>('.place-btn')!.click();
  await vi.waitFor(() => expect(box()).toBeTruthy());
  button('여러 프로그램을 한 파일로 합치기…').click();
  await vi.waitFor(() => expect(box()?.querySelector('h2')?.textContent).toBe('여러 프로그램을 한 파일로 합치기'));
  expect([document.activeElement?.textContent, button('짓고 견주기').disabled]).toEqual(['다른 프로그램 더하기…', true]);

  await give('b.nc', B);
  expect([...box().querySelectorAll('.jn-tool')].map((r) => `${r.querySelector('.k')!.textContent} ${r.querySelector<HTMLSelectElement>('select')!.value}`)).toEqual(['2 · T1 END MILL ø10 ?', '2 · T3 FACE MILL ø50 ?']);
  expect(left(box())).toEqual([]);
  // 고르기 전에는 짓지 않고 그 칸으로 간다
  button('짓고 견주기').click();
  expect([box().querySelector('.rs-why')!.textContent, document.activeElement?.getAttribute('aria-label')]).toEqual(['이름과 지름이 같은 공구가 있습니다. 같은 공구인지 고르십시오.', '2 · T1 END MILL ø10']);
  button('이름과 지름이 같은 것은 모두 같은 공구로').click();
  expect([...box().querySelectorAll<HTMLSelectElement>('.jn-tool select')].map((s) => s.value)).toEqual(['0:2', '0:1']);
  put('2번째 프로그램 놓는 자리 X', '200');
  put('2번째 프로그램 놓는 자리 Y', '0');
  button('짓고 견주기').click();
  const save = button('새 파일로 저장');
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  expect(document.activeElement).toBe(save);
  expect(box().querySelector('.rs-body')!.textContent).toMatch(/공구 교환 4번 → 3번.*낮은 급속이 다른 부품을 지나지 않습니다\./);
  expect([...box().querySelectorAll('table[aria-label="공구와 보정 번호"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join(' | '))).toEqual(['1 | FACE MILL | T1 | H1 | ', '1 | END MILL | T2 | H2 | ', '2 | END MILL | T1 → T2 | H1 → H2 | ', '2 | FACE MILL | T3 → T1 | H3 → H1 | ']);
  expect([...box().querySelectorAll('.jn-order li')].map((x) => x.textContent)).toEqual(['T1 1 a.nc', 'T2 1 a.nc 2 b.nc', 'T1 2 b.nc']);
  expect([box().querySelectorAll('.pl-fig .jn-box').length, left(box())]).toEqual([2, []]);

  // 도는 각을 넣으면 지은 것을 버린다. 좌표를 옮겨 적어 겹치게 놓으면 말한다
  put('2번째 프로그램 작업 좌표계', 'move');
  expect([save.disabled, box().querySelector('.rs-body')!.textContent]).toEqual([true, '값이 바뀌었습니다. 다시 지으십시오.']);
  put('2번째 프로그램 놓는 자리 X', '10');
  put('2번째 프로그램 도는 각(°)', '90');
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  expect(box().querySelector('.rs-body')!.textContent).toMatch(/깎는 자리가 겹칩니다\..*깎는 자리가 겹치는 프로그램이 있어/);
  save.click();
  await vi.waitFor(() => expect(kept).toHaveBeenCalled());
  // B의 (5, 0) → (25, 0)은 90도 돌아 (10, 5) → (10, 25)
  expect(new TextDecoder().decode(kept.mock.calls[0]![2])).toMatch(/\(PROGRAM 2 T2\)\r?\nG91 G28 Z0\.\nG90 G17 G21 G40 G49 G80\nG94\nG54\nG21 G90 G17\n(?:\(.*\)\n)?G0 G54 X10\. Y5\. S900 M3/);
  expect([kept.mock.calls[0]![1], box()]).toEqual(['-joined.nc', null]);
});

it('다른 컨트롤러 · 선반은 더할 수 있어도 까닭을 말하고 짓지 않고, 빼면 처음 상태로 돌아간다. Grbl과 Sinumerik에는 들어가는 단추가 없다', async () => {
  const { startJoin } = await import('../../src/app/join-ui');
  const { startPlace } = await import('../../src/app/place-ui');
  const open = (text: string, dialect: string): Parameters<typeof startJoin> => {
    const nc = { dialect };
    const d = createDoc('a.nc', text.length, parseForView('a.nc', enc.encode(text), nc as never), nc as never);
    const app = document.createElement('div');
    app.id = 'app';
    document.body.replaceChildren(app);
    return [{ host: { doc: d, settings: defaultSettings(), touch: false } } as never, d];
  };
  startJoin(...open(A, 'haas'));
  await give('lathe.nc', '%\nO7\nG21 G18 G99\nT0101\nG96 S200 M3\nG0 X50. Z2.\nG71 U2. R1.\nG71 P10 Q20 U0.5 W0.1 F0.2\nN10 G0 X20.\nG1 Z-10.\nN20 X50.\nG70 P10 Q20\nM30\n%\n');
  button('짓고 견주기').click();
  await vi.waitFor(() => expect(box().querySelector('.ud-error')?.textContent).toBe('새 파일은 짓지 않았습니다.'));
  expect(box().querySelector('.rs-why')!.textContent).toBe('2 lathe.nc 선반 프로그램은 합치지 않습니다.');
  button('빼기').click();
  expect([box().querySelectorAll('.jn-row').length, button('짓고 견주기').disabled, document.activeElement?.textContent]).toEqual([1, true, '다른 프로그램 더하기…']);
  button('닫기').click();
  for (const [text, dialect, there] of [[A, 'fanuc', true], ['G21 G90\nG1 X9. F90\n', 'grbl', false], ['G54 G71\nT1 M6\nG0 X0 Y0\nG1 X9 F90\nM30\n', 'siemens', false]] as const) {
    startPlace(...open(text, dialect));
    expect(!!box().querySelector('.jn-open')).toBe(there);
  }
});
