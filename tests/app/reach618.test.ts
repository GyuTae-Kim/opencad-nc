// @vitest-environment jsdom
/**
 * 618차: 정보 탭의 「기계의 이동 범위」(src/app/reach-ui.ts). 셈의 답은 tests/reach618.test.ts가 본다.
 * 패널은 진짜이고 앱은 문서를 쥔 대역이다. 해석 워커는 같은 해석을 바로 부르는 대역이다.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import { NcPanel, loadPanelInfo, type PanelHost } from '../../src/app/panel';
import { parseForView } from '../../src/app/payload';
import type { ParseRequest, ParseResponse } from '../../src/app/protocol';
import { defaultSettings } from '../../src/app/settings';

class FakeWorker {
  onmessage: ((e: { data: ParseResponse }) => void) | null = null;
  over = false;
  postMessage(m: ParseRequest): void {
    queueMicrotask(() => this.over || this.onmessage!({ data: { id: m.id, type: 'done', result: parseForView(m.name, new Uint8Array(m.bytes), m.nc) } }));
  }
  terminate(): void {
    this.over = true;
  }
}

const TEXT = 'G21 G90 G17 G54\nT1 M6\nG43 H1 Z50.\nG0 X-520. Y0.\nG1 Z-30. F100.\nX10.\nG55\nG0 X0. Y0.\nG53 Z0.\nM30\n';
interface Tab {
  d: NcDoc;
  p: NcPanel;
  went: number[];
}
async function tab(text = TEXT): Promise<Tab> {
  await loadPanelInfo();
  const bytes = new TextEncoder().encode(text);
  const d = createDoc('a.nc', bytes.length, parseForView('a.nc', bytes.slice(), { dialect: 'fanuc' }));
  d.panelTab = 'info';
  const space = document.body.appendChild(document.createElement('main'));
  const went: number[] = [];
  const quiet = (): void => {};
  const host = {
    doc: d, viewer: null, settings: defaultSettings(), touch: false, phone: false, measuring: false, isPlaying: false, speed: 1,
    playbackInfo: () => null, groups: () => [],
    stopPlay: quiet, renderToolbar: quiet, renderStatus: quiet, renderNotices: quiet, refreshPlayStrip: quiet, togglePanel: quiet, applyDoc: quiet,
    selectLine: (line: number) => void went.push(line + 1),
  };
  const p = new NcPanel(host as unknown as PanelHost, space);
  p.show(d);
  return { d, p, went };
}
const box = (t: Tab): HTMLElement => [...t.p.el.querySelectorAll<HTMLElement>('.prop-group')].find((g) => g.querySelector('h3')!.textContent === '기계의 이동 범위')!;
const press = (t: Tab, label: string): void => [...box(t).querySelectorAll('button')].find((b) => b.textContent === label)!.click();
const field = (t: Tab, label: string): HTMLInputElement => box(t).querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const put = (t: Tab, label: string, v: string): void => {
  const el = field(t, label);
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const said = (t: Tab): string => ['.reach-state', '.reach-out'].map((c) => box(t).querySelector(c)!.textContent!).join(' ');
const lines = (t: Tab): string[] => [...box(t).querySelectorAll('.warn-item')].map((b) => b.textContent!);
async function open(t: Tab): Promise<void> {
  press(t, '이동 범위 점검');
  await vi.waitFor(() => expect(field(t, 'G54 — X')).toBeTruthy(), 5000);
}

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
});
afterEach(() => {
  document.body.replaceChildren();
  localStorage.removeItem('opencad-nc.machines');
});
afterAll(() => vi.unstubAllGlobals());

describe('기계의 이동 범위', () => {
  it('프로그램이 쓰는 원점과 길이의 칸을 두고, 값을 넣을 때마다 넘는 줄과 둘 범위를 적는다. 누르면 그 줄로 간다', async () => {
    const t = await tab();
    await open(t);
    // 앱이 정해 둔 수는 없다
    expect([...box(t).querySelectorAll<HTMLInputElement>('input[type=number]')].map((el) => el.value).join('')).toBe('');
    expect(said(t)).toContain('최소나 최대를 넣으면 범위를 넘는 줄을 찾습니다.');
    expect(field(t, 'H1 — Z')).toBeTruthy();
    for (const [k, v] of [['최소 — X', '-1000'], ['최대 — X', '0'], ['최소 — Z', '-500'], ['최대 — Z', '0'], ['G54 — X', '-500'], ['G54 — Z', '-450']]) put(t, k!, v!);
    await vi.waitFor(() => expect(lines(t)).toHaveLength(1));
    expect(lines(t)[0]).toContain('X 최소를 20 mm 넘음');
    // 넘은 축의 여유는 음수다: X는 -1020 ~ -490
    expect([...box(t).querySelectorAll('table[aria-label="축마다 가는 데와 여유"] tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join('|'))[0]).toBe('X|-1,020 4번 줄|-490 6번 줄|-20 4번 줄|490 6번 줄');
    // 모르는 값은 말하고, G54의 Z는 H1을 몰라 뺐다고 적는다
    expect(said(t)).toMatch(/넣지 않은 값이 든 자리는 보지 않았습니다: G54 Y · G55 X · G55 Y · H1/);
    expect(said(t)).toContain('H1 값을 몰라 뺌');
    // 한 줄이 두 축에서 넘으면 목록은 둘, 줄은 하나
    put(t, '최소 — Y', '0');
    put(t, 'G54 — Y', '-5');
    await vi.waitFor(() => expect([lines(t).length, said(t).slice(0, 11)]).toEqual([2, '범위를 넘는 줄 1개']));
    put(t, '최소 — Y', '');
    put(t, 'G54 — Y', '');
    put(t, 'H1 — Z', '100');
    // 프로그램의 Z는 -30 ~ 50이라 원점은 -500 - (-30 + 100) ~ 0 - (50 + 100)
    await vi.waitFor(() => expect(said(t)).toMatch(/G54 Z-570 .*-150 /));
    const el = field(t, 'G54 — X');
    el.focus();
    put(t, 'G54 — X', '-400');
    await vi.waitFor(() => expect(lines(t)).toEqual([]));
    // 답만 다시 그려 초점이 남는다
    expect(document.activeElement).toBe(el);
    put(t, 'G54 — X', '-500');
    await vi.waitFor(() => expect(lines(t)).toHaveLength(1));
    box(t).querySelector<HTMLButtonElement>('.warn-item')!.click();
    expect([t.went, t.d.panelTab]).toEqual([[4], 'code']);
    // 정보 탭으로 돌아오면 이어서 보인다
    t.d.panelTab = 'info';
    t.p.render();
    await vi.waitFor(() => expect(lines(t)).toHaveLength(1));
  });

  it('기계마다 이름을 붙여 기억하고 파일로 주고받는다. 같은 이름은 덮어쓰지 않고, 지운 것은 되돌린다', async () => {
    const t = await tab();
    await open(t);
    put(t, '최대 — X', '12.5');
    put(t, '기계의 이름', 'VF-2');
    expect(Object.keys(JSON.parse(localStorage.getItem('opencad-nc.machines')!).list)).toEqual(['VF-2']);
    let kept = '';
    const save = vi.spyOn(files, 'saveText').mockImplementation((_, tail, bytes) => void (kept = `${tail} ${new TextDecoder().decode(bytes)}`));
    press(t, '기계 파일로 저장');
    await vi.waitFor(() => expect(kept).toContain('.machine.json'));
    const text = kept.slice(kept.indexOf('{'));
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      Object.defineProperty(this, 'files', { value: [{ text: () => Promise.resolve(text) }] });
      this.dispatchEvent(new Event('change'));
    });
    press(t, '기계 파일 열기…');
    const names = (): string[] => [...box(t).querySelector('select')!.options].map((o) => o.value);
    await vi.waitFor(() => expect(names()).toEqual(['VF-2', 'VF-2 1']));
    expect(field(t, '최대 — X').value).toBe('12.5');
    press(t, '기계 지우기');
    expect(names()).toEqual(['VF-2']);
    [...document.querySelectorAll<HTMLButtonElement>('.toast button')].find((b) => b.textContent === '되돌리기')!.click();
    expect(names()).toEqual(['VF-2', 'VF-2 1']);
    press(t, '기계 더하기');
    expect([names().length, field(t, '최대 — X').value]).toEqual([3, '']);
    pick.mockRestore();
    save.mockRestore();
  });

  it('이 상자의 글은 네 언어 사전에 모두 있다', async () => {
    const t = await tab();
    await open(t);
    for (const [k, v] of [['최소 — X', '-1000'], ['최대 — X', '-900'], ['G54 — X', '-500'], ['G55 — X', '-500']]) put(t, k!, v!);
    await vi.waitFor(() => expect(said(t)).toContain('어디에 두어도'));
    const all = [...box(t).querySelectorAll('*')].flatMap((e) => (e.closest('[translate=no]') ? [] : [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!).concat(e.getAttribute('aria-label') ?? '')));
    const left = ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => all.filter((s) => /[가-힣]/.test(translate(l, s))).map((s) => `${l}: ${s}`));
    expect(left).toEqual([]);
  });
});
