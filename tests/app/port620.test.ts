// @vitest-environment jsdom
/**
 * 620차: 정보 탭의 「다른 컨트롤러로 옮기기 전 점검」(src/app/port-ui.ts). 표의 답은 tests/port620.test.ts가 본다.
 * 패널은 진짜이고 앱은 문서를 쥔 대역이다. 해석 워커는 같은 해석을 바로 부르는 대역이다.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import * as files from '../../src/app/export-data';
import type { LoadCell } from '../../src/app/load-ui';
import { NcPanel, loadPanelInfo, type PanelHost } from '../../src/app/panel';
import { parseForView } from '../../src/app/payload';
import type { ParseRequest, ParseResponse } from '../../src/app/protocol';
import { defaultSettings } from '../../src/app/settings';

const asked: ParseRequest[] = [];
class FakeWorker {
  onmessage: ((e: { data: ParseResponse }) => void) | null = null;
  over = false;
  postMessage(m: ParseRequest): void {
    asked.push(m);
    queueMicrotask(() => this.over || this.onmessage!({ data: { id: m.id, type: 'done', result: parseForView(m.name, new Uint8Array(m.bytes), m.nc) } }));
  }
  terminate(): void {
    this.over = true;
  }
}

/** Haas로 옮기면: 첫 구멍은 소수점 없는 X라 설정에 달렸고, K는 없는 코드, G54.1도 없는 코드다 */
const TEXT = 'G21 G90 G17 G54\nT1 M6\nS1000 M3\nG0 X100 Y0. Z5.\nG1 Z-1. F300.\nX150.\nG0 Z5.\nG54.1 P1\nG81 X10. Y0. Z-2. R1. F100.\nG91 X10. K3\nG80\nG90\nM30\n';
interface Tab {
  d: NcDoc;
  p: NcPanel;
  went: number[];
}
async function tab(text = TEXT, opts: object = { dialect: 'fanuc' }): Promise<Tab> {
  await loadPanelInfo();
  const bytes = new TextEncoder().encode(text);
  const d = createDoc('a.nc', bytes.length, parseForView('a.nc', bytes.slice(), opts), opts);
  d.panelTab = 'info';
  const went: number[] = [];
  const quiet = (): void => {};
  const host = {
    doc: d, viewer: null, settings: defaultSettings(), touch: false, phone: false, measuring: false, isPlaying: false, speed: 1,
    playbackInfo: () => null, groups: () => [],
    stopPlay: quiet, renderToolbar: quiet, renderStatus: quiet, renderNotices: quiet, refreshPlayStrip: quiet, togglePanel: quiet, applyDoc: quiet,
    selectLine: (line: number) => void went.push(line + 1),
  };
  const p = new NcPanel(host as unknown as PanelHost, document.body.appendChild(document.createElement('main')));
  p.show(d);
  return { d, p, went };
}
const groupOf = (t: Tab, title: string): HTMLElement | undefined => [...t.p.el.querySelectorAll<HTMLElement>('.prop-group')].find((g) => g.querySelector('h3')!.textContent === title);
const press = (t: Tab, label: string): void => [...t.p.el.querySelectorAll('button')].find((b) => b.textContent === label)!.click();
const choose = (t: Tab, label: string, value: string): void => {
  const s = [...t.p.el.querySelectorAll('label')].find((l) => l.textContent!.startsWith(label))!.querySelector('select')!;
  s.value = value;
  s.dispatchEvent(new Event('change'));
};
const state = (t: Tab): string => t.p.el.querySelector('.reach-state')?.textContent ?? '';
const HEAD = '다른 컨트롤러로 옮기기 전 점검';
const done = (t: Tab): Promise<void> => vi.waitFor(() => expect(t.p.el.querySelector('#cmp-status')?.textContent).toMatch(/공구가 지나는 길이 같습니다|이동이 달라지는 곳/), 5000);
async function open(t: Tab): Promise<void> {
  press(t, '옮길 때 달라지는 줄 찾기');
  await done(t);
}

beforeEach(() => {
  asked.length = 0;
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
});
afterEach(() => {
  document.body.replaceChildren();
  localStorage.removeItem('opencad-nc.port');
  vi.resetModules();
});
afterAll(() => vi.unstubAllGlobals());

describe('다른 컨트롤러로 옮기기 전 점검', () => {
  it('뜻이 달라지는 코드마다 두 컨트롤러의 뜻과 근거와 줄을, 이동이 달라지는 자리에는 거리와 코드를 적는다', async () => {
    const t = await tab();
    await open(t);
    // 설정을 정하지 않은 X100은 모름이다
    expect(state(t)).toBe('달라지는 줄 2개 · 모르는 줄 1개');
    const rows = groupOf(t, '뜻이 달라지는 코드')!;
    expect([...rows.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['G54.1 받지 않음 1줄', 'G81 K 받지 않음 1줄', 'X100 모름 1줄']);
    expect([...rows.querySelectorAll('.port-cell')].slice(0, 4).map((c) => c.textContent)).toEqual([
      'Fanuc: 더한 작업 좌표계를 고름 널리 쓰는 뜻으로 봄(글로 확인하지 않음)',
      'Haas: 없는 코드 · 대신 G154 P 검색 요지만 봄',
      'Fanuc: 되풀이 횟수 널리 쓰는 뜻으로 봄(글로 확인하지 않음)',
      'Haas: 없는 코드 · 대신 L 널리 쓰는 뜻으로 봄(글로 확인하지 않음)',
    ]);
    expect([...rows.querySelectorAll('.port-cell')].at(-1)!.textContent).toBe('Haas: 위에서 받는 기계의 설정을 고르면 정해짐');
    rows.querySelector<HTMLButtonElement>('.warn-item')!.click();
    expect(t.went).toEqual([8]);
    t.d.panelTab = 'cmp';
    t.p.render();
    // 되풀이 K3를 Haas는 받지 않으므로 구멍 둘이 줄어든다
    expect(asked.at(-1)!.nc).toMatchObject({ dialect: 'haas', integerUnits: false });
    // 최소 단위로 읽는 기계를 고르면 X100은 0.1이다
    choose(t, '소수점 없는 좌표', '1');
    await vi.waitFor(() => expect(asked.at(-1)!.nc).toMatchObject({ dialect: 'haas', integerUnits: true }));
    await done(t);
    expect(state(t)).toBe('달라지는 줄 3개');
    const places = [...t.p.el.querySelectorAll('.cmp-list .warn-item')].map((b) => b.textContent!);
    expect(places[0]).toContain('끝점이 99.9 mm 벌어짐 · 앞 줄에서 이어진 것일 수 있음 · 줄 4 · X100');
    expect(JSON.parse(localStorage.getItem('opencad-nc.port')!)).toEqual({ to: 'haas', sets: { haas: { coarse: true, feed: null, milli: null } } });
  });

  it('받는 컨트롤러를 바꾸면 다시 견주고, 달라지는 것이 없으면 없다고 하되 보지 않은 것을 적는다', async () => {
    const t = await tab('G21 G90 G17 G54\nT1 M6\nS1000 M3\nG0 X10. Y0. Z5.\nG1 Z-1. F300.\nX15.\nG0 Z5.\nM30\n');
    await open(t);
    expect(state(t)).toBe('달라지는 줄을 찾지 못했습니다.');
    expect(groupOf(t, '뜻이 달라지는 코드')).toBeUndefined();
    expect(groupOf(t, '견주지 않은 것')!.textContent).toContain('공구 길이와 반경의 보정 값, 작업 원점의 값');
    choose(t, '받는 컨트롤러', 'grbl');
    await vi.waitFor(() => expect(state(t)).toBe('달라지는 줄 1개'));
    await done(t);
    press(t, '점검 끄기');
    expect([t.d.compare, t.d.panelTab]).toEqual([undefined, 'info']);
  });

  it('줄을 고쳐 문서를 다시 읽으면 고친 글로 다시 본다', async () => {
    const t = await tab();
    await open(t);
    const text = TEXT.replace('G54.1 P1', 'G55').replace('X100 ', 'X100. ');
    late.replaceResult(t.d, parseForView('a.nc', new TextEncoder().encode(text), { dialect: 'fanuc' }), t.d.ncOptions);
    await vi.waitFor(() => expect(state(t)).toBe('달라지는 줄 1개'));
    await done(t);
  });

  it('CSV에는 줄과 코드마다 뜻 · 대신 쓰는 것 · 근거를, 그 뒤 표에 이동이 달라지는 자리를 싣는다', async () => {
    const save = vi.spyOn(files, 'savePort').mockImplementation(() => {});
    vi.spyOn(late, 'withExport').mockImplementation((_, run) => run(files as never));
    const t = await tab();
    await open(t);
    press(t, '달라지는 줄 CSV로 저장');
    const [rows, , note] = save.mock.calls[0]![1] as LoadCell[][][];
    expect(rows!.slice(2).map((r) => r.slice(0, 3))).toEqual([[{ line: 3 }, { file: 'X100' }, '모름'], [{ line: 7 }, { file: 'G54.1' }, '받지 않음'], [{ line: 9 }, { file: 'G81 K' }, '받지 않음']]);
    expect(note![0]).toEqual(['견주지 않은 것']);
    vi.restoreAllMocks();
  });

  it('대화식과 GRBL의 선반에는 두지 않는다', async () => {
    const lathe = await tab('G21 G0 X50. Z5.\nG1 Z-20. F100\nM30\n', { dialect: 'grbl', lathe: true });
    expect(groupOf(lathe, HEAD)).toBeUndefined();
    expect(groupOf(await tab(), HEAD)).toBeTruthy();
  });

  it('622차: 선반은 G 코드 체계 · 두 줄 꼴 · 지름을 묻고, 고른 대로 받는 쪽의 길을 다시 읽는다. 고르면 작업 시트에도 싣는다', async () => {
    const t = await tab('G21 G99 G97 S800 M3\nT0101\nG0 X60. Z2.\nG90 X50. Z-30. F0.2\nX45.\nG0 X100.\nG71 U2. R1.\nG4 X1.\nM30\n', { dialect: 'fanuc', lathe: true });
    await open(t);
    // 같은 Fanuc도 고를 수 있다. 처음에는 Haas
    expect([...t.p.el.querySelectorAll('label')].find((l) => l.textContent!.startsWith('받는 컨트롤러'))!.querySelectorAll('option')).toHaveLength(6);
    expect(state(t)).toBe('달라지는 줄 2개');
    choose(t, '받는 컨트롤러', 'fanuc');
    await vi.waitFor(() => expect(state(t)).toMatch(/모르는 줄/));
    const cells = (): string[] => [...t.p.el.querySelectorAll('.port-cell')].map((c) => c.textContent!);
    expect(cells()[1]).toBe('Fanuc: 위에서 받는 기계의 설정을 고르면 정해짐');
    const system = (): HTMLSelectElement => [...t.p.el.querySelectorAll('label')].find((l) => l.textContent!.startsWith('G 코드 체계'))!.querySelector('select')!;
    system().focus();
    choose(t, 'G 코드 체계', 'B');
    // 다시 훑는 동안에도 고르던 칸이 있고 초점이 거기에 있다
    expect([system().value, document.activeElement === system()]).toEqual(['B', true]);
    await vi.waitFor(() => expect(asked.at(-1)!.nc).toMatchObject({ dialect: 'fanuc', lathe: true, latheSystem: 'B', latheDiameter: true }));
    await done(t);
    expect([...t.p.el.querySelectorAll('.port-head')].map((h) => h.textContent)).toEqual(['G99 받지만 다르게 읽음 1줄', 'G90 X Z 받지만 다르게 읽음 2줄', 'G71 U R 모름 1줄']);
    expect(cells().slice(2, 4)).toEqual(['Fanuc A: 바깥 · 안지름을 한 번 깎고 돌아옴 Fanuc 선반 설명서의 G 코드 표(읽음)', 'Fanuc B: 절대값으로 적음 Fanuc 선반 설명서의 G 코드 표(읽음)']);
    // 네모로 돌아오지 않고 그 자리에 선다
    expect(t.p.el.querySelector('.cmp-list')!.textContent).toContain('G90 X Z');
    choose(t, 'X에 적는 값', '1');
    await vi.waitFor(() => expect(asked.at(-1)!.nc).toMatchObject({ latheDiameter: false }));
    await done(t);
    expect(t.d.compare!.paper!()).toEqual([]);
    const box = [...t.p.el.querySelectorAll('label')].find((l) => l.textContent === '이 점검을 작업 시트에도 싣기')!.querySelector('input')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    const paper = t.d.compare!.paper!().map((e) => e.textContent!);
    expect(paper.slice(0, 2)).toEqual(['다른 컨트롤러로 옮기기 전 점검', '받는 컨트롤러: Fanuc · G 코드 체계: B · X에 적는 값: 반지름 · 복합 사이클(G71 ~ G76): 모름']);
    expect(paper).toContain('줄: 4, 5');
    expect(paper.indexOf('견주지 않은 것')).toBeGreaterThan(paper.indexOf('줄: 4, 5'));
    const left = ['de', 'en', 'ja', 'zh-CN'].flatMap((lang) => [...t.p.el.querySelectorAll('.prop-group .hint, .prop-group .k, option')].map((e) => e.textContent!).filter((x) => /[가-힣]/.test(translate(x, lang))));
    expect(left).toEqual([]);
  });

  it('화면의 글은 네 언어 사전에 모두 있다', async () => {
    const t = await tab();
    await open(t);
    const text = [...t.p.el.querySelectorAll('.port-head span, .port-cell span, .port-cell b, .prop-group h3, .prop-group .hint, .prop-group .k, .reach-state *, .share-actions button')].filter((e) => !e.children.length && !e.closest('[translate=no]')).map((e) => e.textContent!);
    const left = ['de', 'en', 'ja', 'zh-CN'].flatMap((lang) => [...new Set(text)].filter((x) => /[가-힣]/.test(translate(x, lang))).map((x) => `${lang} ${x}`));
    expect(left).toEqual([]);
  });

  it('621차: 줄 묶음에서 「이 줄들에서 찾아 바꾸기」를 누르면 고치기를 켜고 그 줄에서만 찾는다. 표의 이름이 줄에 없는 글이면 찾을 글을 비운다', async () => {
    const t = await tab(TEXT.replace('X150.', 'X150'));
    await open(t);
    const boxOf = async (code: string): Promise<(string | boolean)[]> => {
      t.d.panelTab = 'cmp';
      t.p.render();
      t.p.el.querySelector<HTMLButtonElement>(`[aria-label="이 줄들에서 찾아 바꾸기 — ${code}"]`)!.click();
      const pane = await vi.waitFor(() => {
        const found = document.querySelector<HTMLElement>('[role=dialog]');
        expect(found).not.toBeNull();
        return found!;
      });
      const [find] = pane.querySelectorAll<HTMLInputElement>('input[type=text]');
      const only = [...pane.querySelectorAll('label')].find((l) => l.textContent!.startsWith('점검이 짚은 줄'))!;
      const got = [find!.value, only.textContent!, only.querySelector('input')!.checked, ...[...pane.querySelectorAll('.re-row .ce-at')].map((x) => x.textContent!), t.d.panelTab, !!t.d.edit];
      [...pane.querySelectorAll('button')].find((b) => b.textContent === '닫기')!.click();
      return got;
    };
    const app = document.body.appendChild(document.createElement('div'));
    app.id = 'app';
    expect([await boxOf('G54.1'), await boxOf('X100')]).toEqual([
      ['G54.1', '점검이 짚은 줄 1개에서만', true, '8번 줄', 'code', true],
      ['', '점검이 짚은 줄 2개에서만', true, 'code', true],
    ]);
    t.d.edit!.drop();
  });
});
