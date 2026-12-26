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
import type { LoadCell } from '../../src/app/load-ui';
import { shop } from '../../src/app/machine';
import { parseForView } from '../../src/app/payload';
import { printReach } from '../../src/app/reach-ui';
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

  it('보정을 켠 이동은 옮긴 길로 봤다고 적고, 같은 답을 작업 시트와 CSV에도 싣는다(619차)', async () => {
    const t = await tab('G21 G90 G17 G54\n(T1 D=10.)\nT1 M6\nG43 H1 Z50.\nG0 X0. Y0.\nG42 D1 G1 X100. Y0. F100.\nX497.\nY50.\nG40 G0 X100.\nT2 M6\nG42 D2 G1 X200. Y0.\nX300.\nG40 G0 X0.\nM30\n');
    await open(t);
    for (const [k, v] of [['최대 — X', '0'], ['G54 — X', '-500'], ['최소 — Y', '-300']]) put(t, k!, v!);
    await vi.waitFor(() => expect(lines(t)).toHaveLength(1));
    expect(lines(t)[0]).toBe('7번 줄X 최대를 2 mm 넘음 · 기계 좌표 X 2');
    expect(said(t)).toContain('기계에 넣은 보정 값이 다르면 그만큼 다릅니다: 반지름 5 mm (T1 지름(주석·공구 정의))');
    expect(said(t)).toContain('공구의 반지름을 몰라, 반경 보정을 켠 이동 2개는 적힌 자리로 봤습니다. 보정 값만큼 더 갈 수 있습니다. 11번 줄');
    const paper = document.createElement('div');
    paper.append(...(await printReach(t.d, defaultSettings())));
    expect([paper.querySelectorAll('button').length, paper.querySelector('li')!.textContent, paper.querySelectorAll('table').length]).toEqual([0, '7번 줄 · X 최대를 2 mm 넘음 · 기계 좌표 X 2', 2]);
    expect(paper.textContent).toContain('범위를 넘는 줄 1개 (기계 1)');
    // 값을 막 고쳐 화면이 셈하는 중에 인쇄해도 그 값의 답 하나를 함께 기다린다
    put(t, '최대 — X', '1');
    const next = document.createElement('div');
    next.append(...(await printReach(t.d, defaultSettings())));
    expect([next.querySelector('li')!.textContent, next.textContent!.includes('멈')]).toEqual(['7번 줄 · X 최대를 1 mm 넘음 · 기계 좌표 X 2', false]);
    await vi.waitFor(() => expect(lines(t)[0]).toContain('X 최대를 1 mm 넘음'));
    put(t, '최대 — X', '0');
    await vi.waitFor(() => expect(lines(t)[0]).toContain('X 최대를 2 mm 넘음'));
    let kept: readonly LoadCell[][][] = [];
    const save = vi.spyOn(files, 'saveReach').mockImplementation((_, tables) => void (kept = tables));
    press(t, '이동 범위 CSV로 저장');
    await vi.waitFor(() => expect(kept).toHaveLength(4));
    save.mockRestore();
    const flat = kept.map((x) => x.map((r) => r.map((c) => (typeof c === 'string' ? c : 'file' in c ? c.file : 'line' in c ? `${c.line + 1}번` : String(Number(c[0].toFixed(c[1]))))).join('|')));
    expect([flat[0]![1], flat[1]![1]]).toEqual(['기계 1|7번|X|최대|2|2|1|', 'X||0|-500|5번|2|7번|||-2|7번|']);
    expect(flat[2]!.slice(1).find((r) => r.startsWith('G54|X'))).toBe('G54|X|-500|||-502|7번|');
  });

  it('프로그램이 값을 적지 않은 보정 번호의 칸을 두고, 넣은 값을 기계와 함께 기억한다(620차)', async () => {
    const t = await tab('G21 G90 G17 G54\n(T1 D=10.)\nT1 M6\nG43 H1 Z50.\nG0 X0. Y0.\nG42 D1 G1 X100. Y0. F100.\nX497.\nY50.\nG40 G0 X100.\nM30\n');
    await open(t);
    for (const [k, v] of [['최대 — X', '0'], ['G54 — X', '-500']]) put(t, k!, v!);
    await vi.waitFor(() => expect(lines(t)[0]).toContain('X 최대를 2 mm 넘음'));
    put(t, 'D1 반경 보정 값', '6');
    await vi.waitFor(() => expect(lines(t)[0]).toContain('X 최대를 3 mm 넘음'));
    expect(said(t)).toContain('보정 값만큼 옮긴 길로 봤습니다: 반지름 6 mm (기계에 넣은 D1)');
    // 공구 중심의 길로 낸 프로그램이면 0이다
    put(t, 'D1 반경 보정 값', '0');
    await vi.waitFor(() => expect(lines(t)).toEqual([]));
    expect(Object.values(JSON.parse(localStorage.getItem('opencad-nc.machines')!).list).map((m) => (m as { radii: object }).radii)).toEqual([{ D1: [null, null, 0] }]);
  });

  it('622차: 보정 값을 넣으면 예상 시간을 옮긴 길로 다시 재고 그렇게 적는다. 넣던 칸은 그대로 있다', async () => {
    const t = await tab('G21 G90 G17 G54\nT1 M6\nS900 M3\nG0 X-30. Y-10. Z5.\nG1 Z0. F600\nG41 D1 X0. Y0.\nY20.\nX40.\nY0.\nX0.\nG40 X-30. Y-10.\nM30\n');
    const path = (): HTMLElement => t.p.el.querySelector<HTMLElement>('[data-times]')!;
    // 앞 시험이 기억한 기계의 값은 잊는다
    shop.book = null;
    Object.assign(t.p.host, { panel: t.p });
    late.followTime(t.p.host as never, t.d);
    await vi.waitFor(() => expect(path().textContent).toContain('보정을 켠 이동의 시간과 길이는 적힌 길로 쟀습니다'));
    const was = t.d.nc!.stats.time;
    press(t, '이동 범위 점검');
    await vi.waitFor(() => expect(field(t, 'D1 반경 보정 값')).toBeTruthy(), 5000);
    const el = field(t, 'D1 반경 보정 값');
    put(t, 'D1 반경 보정 값', '5');
    // 귀 셋을 도는 원호가 늘고, 들고 나는 두 길이 짧아진다(F600 = 10 mm/초)
    const [arcs, into, out] = [(3 * 5 * Math.PI) / 2, Math.hypot(25, 10) - Math.hypot(30, 10), Math.hypot(30, 5) - Math.hypot(30, 10)];
    expect(t.d.nc!.stats.time).toBeCloseTo(was + (arcs + into + out) / 10, 4);
    expect([path().textContent!.includes('반경 보정으로 옮긴 길로 쟀습니다. 적힌 길로 재면 '), el.isConnected]).toEqual([true, true]);
    put(t, 'D1 반경 보정 값', '0');
    expect([t.d.nc!.stats.time, late.timeNotes(t.d.nc!)]).toEqual([was, []]);
    late.timeNotes({ compTime: { written: 1, lost: true, by: '' } } as never).forEach((x) => expect(['de', 'en', 'ja', 'zh-CN'].filter((lang) => /[가-힣]/.test(translate(x, lang)))).toEqual([]));
  });

  it('이 상자의 글은 네 언어 사전에 모두 있다', async () => {
    const t = await tab();
    await open(t);
    for (const [k, v] of [['최소 — X', '-1000'], ['최대 — X', '-900'], ['G54 — X', '-500'], ['G55 — X', '-500']]) put(t, k!, v!);
    await vi.waitFor(() => expect(said(t)).toContain('어디에 두어도'));
    const all = [...box(t).querySelectorAll('*')].flatMap((e) => (e.closest('[translate=no]') ? [] : [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!).concat(e.getAttribute('aria-label') ?? '')));
    const left = ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => all.filter((s) => /[가-힣]/.test(translate(s, l, true))).map((s) => `${l}: ${s}`));
    expect(left).toEqual([]);
  });
});
