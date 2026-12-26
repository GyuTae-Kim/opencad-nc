// @vitest-environment jsdom
/**
 * 624차: 코드 탭의 「프로그램 옮기고 돌리기」 상자(src/app/place-ui.ts). 짓는 셈의 답은 tests/place624.test.ts가 본다.
 * 패널은 진짜이고 앱은 문서를 쥔 대역이다. 해석 워커는 같은 해석을 바로 부른다.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { shop } from '../../src/app/machine';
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

const TEXT = '%\nO1 (PART)\nG21 G90 G17\nT1 M6\nG0 G54 X0 Y0 S900 M3\nG43 H1 Z20.\nG1 Z-2. F300\nX30.\nG2 X40. Y10. R10.\nG0 Z20.\nT2 M6\nG0 X5. Y5. S800 M3\nG43 H2 Z20.\nG81 Z-5. R2. F80\nG80\nG0 Z20.\nM30\n%\n';
const enc = new TextEncoder();
function tab(text = TEXT, nc: object = { dialect: 'fanuc' }, name = 'a.nc'): { d: NcDoc; p: NcPanel } {
  const bytes = enc.encode(text);
  const d = createDoc(name, bytes.length, parseForView(name, bytes.slice(), nc as never), nc as never);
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
  return { d, p };
}
const button = (p: NcPanel): HTMLButtonElement => p.el.querySelector<HTMLButtonElement>('.place-btn')!;
const box = (): HTMLElement => document.querySelector<HTMLElement>('.sc-box')!;
const press = (label: string): void => [...box().querySelectorAll('button')].find((b) => b.textContent === label)!.click();
const save = (): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === '새 파일로 저장')!;
const put = (label: string, v: string): void => {
  const el = box().querySelector<HTMLInputElement | HTMLSelectElement>(`:is(input, select)[aria-label="${label}"]`)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const rows = (): string[] => [...box().querySelectorAll('.pl-change')].map((x) => [...x.children].map((c) => c.textContent).join(' | '));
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
  shop.book = null;
  localStorage.clear();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
afterAll(() => vi.unstubAllGlobals());

describe('옮기고 돌리는 상자', () => {
  it('지으면 범위와 바뀐 줄을 보이고 저장한다. 값을 고치면 지은 것을 버린다. 거울이면 표시해야 저장한다', async () => {
    const kept = vi.spyOn(files, 'saveText').mockImplementation(() => {});
    shop.book = { use: 'VMC', list: { 'VMC': { min: [-5, -100, -100], max: [500, 500, 500], origins: { G54: [0, 0, 0] }, lengths: {}, home: [null, null, null], radii: {} } } };
    const { p } = tab();
    button(p).click();
    await vi.waitFor(() => expect(box()?.querySelector('.pl-tools .re-check')).toBeTruthy());
    expect([...box().querySelectorAll('.pl-tools label')].map((x) => x.textContent)).toEqual(['T1 4번 줄', 'T2 11번 줄']);
    // 아무것도 넣지 않으면 말하고 짓지 않는다
    press('짓고 견주기');
    await vi.waitFor(() => expect(box().querySelector('.rs-why')?.textContent).toBe('옮기지도 돌리지도 뒤집지도 않았습니다. 칸에 값을 넣으십시오.'));
    put('옮기기 X', '100');
    expect(box().querySelector('.rs-body')!.textContent).toBe('값이 바뀌었습니다. 다시 지으십시오.');
    press('짓고 견주기');
    await vi.waitFor(() => expect(save().disabled).toBe(false));
    expect(document.activeElement).toBe(save());
    expect(rows()).toEqual(['새 파일 5번 줄 | G0 G54 X0 Y0 S900 M3 | G0 G54 X100. Y0 S900 M3', '새 파일 8번 줄 | X30. | X130.', '새 파일 9번 줄 | G2 X40. Y10. R10. | G2 X140. Y10. R10.', '새 파일 12번 줄 | G0 X5. Y5. S800 M3 | G0 X105. Y5. S800 M3']);
    expect([...box().querySelectorAll('table[aria-label="깎는 범위"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join(' '))[0]).toBe('X 0 ~ 40 100 ~ 140');
    expect(box().textContent).toContain('기계의 이동 범위: VMC · ');
    expect(box().querySelectorAll('.pl-fig path.now, .pl-fig path.was')).toHaveLength(2);
    expect(left(box())).toEqual([]);
    put('거울로 뒤집기', 'X');
    expect(save().disabled).toBe(true);
    press('짓고 견주기');
    await vi.waitFor(() => expect(box().querySelector('.pl-know input')).toBeTruthy());
    expect(save().disabled).toBe(true);
    box().querySelector<HTMLInputElement>('.pl-know input')!.click();
    expect(save().disabled).toBe(false);
    save().click();
    await vi.waitFor(() => expect(kept).toHaveBeenCalled());
    expect(new TextDecoder().decode(kept.mock.calls[0]![2])).toContain('G3 X60. Y10. R10.');
    expect([kept.mock.calls[0]![1], box()]).toEqual(['-placed.nc', null]);
  });

  it('기능을 넣으면 코드마다 뜻과 근거를 적고, 공구 하나만 고르면 그 줄만 바뀐다. Heidenhain의 단추는 펼치기와 나누기를, 선반의 단추는 줄 번호 다시 매기기를 연다', async () => {
    const { p } = tab();
    button(p).click();
    await vi.waitFor(() => expect(box()?.querySelector('.pl-tools .re-check')).toBeTruthy());
    put('거울로 뒤집기', '');
    put('옮기기 X', '0');
    put('도는 각(°)', '90');
    put('방법', 'code');
    press('짓고 견주기');
    await vi.waitFor(() => expect(save().disabled).toBe(false));
    expect([...box().querySelectorAll('table[aria-label="넣은 코드와 근거"] tbody tr')].map((r) => [...r.children].slice(0, 2).map((c) => c.textContent).join(' | '))).toEqual(['G17 G68 X0. Y0. R90. | 좌표 회전(X Y는 가운데, R은 각)', 'G69 | 좌표 회전을 끔']);
    expect(left(box())).toEqual([]);
    put('방법', 'write');
    box().querySelector<HTMLInputElement>('.pl-tools input')!.click();
    press('짓고 견주기');
    await vi.waitFor(() => expect(rows()).toEqual(['새 파일 12번 줄 | G0 X5. Y5. S800 M3 | G0 X-5. Y5. S800 M3']));
    press('닫기');
    expect(box()).toBeNull();
    const other = ([['0 BEGIN PGM A MM\n1 L X+0 FMAX\n2 END PGM A MM\n', {}, 'a.h'], ['G21\nT0101\nG0 X50. Z2.\nG1 Z-10. F0.2\nM30\n', { dialect: 'fanuc', lathe: true }, 'l.nc']] as const).map(([text, nc, name]) => button(tab(text, nc, name).p));
    // 626차: 선반은 옮길 수 없지만 줄 번호는 다시 매긴다
    // 627차: Heidenhain도 옮길 수 없지만 나눌 수는 있다
    expect([other[0]!.hidden, other[0]!.title, other[1]!.hidden, other[1]!.title]).toEqual([false, '프로그램 펼치기와 나누기', false, '줄 번호 다시 매기기 · 펼치기 · 합치기']);
  });
});
