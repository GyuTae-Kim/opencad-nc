// @vitest-environment jsdom
/**
 * 615차: 코드 탭의 줄 고치기(src/app/edit-ui.ts). 저장할 바이트의 답은 tests/edit615.test.ts가 본다.
 * 패널은 진짜(NcPanel)이고 앱은 문서를 쥔 대역이다. 해석 워커는 parseForView를 바로 부르는 대역이라 결과는 앱과 같고, 답을 늦출 수 있다.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { createDoc, type NcDoc } from '../../src/app/doc';
import { EditDesk } from '../../src/app/edit-ui';
import { editStore } from '../../src/app/edit-store';
import { NcPanel, type PanelHost } from '../../src/app/panel';
import { parseForView } from '../../src/app/payload';
import type { ParseRequest, ParseResponse } from '../../src/app/protocol';
import { defaultSettings } from '../../src/app/settings';
import { SimView } from '../../src/app/sim';
import type { SavedEdit } from '../../src/edit';
import type { SimRequest, SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';

/** 답을 기다리는 읽기(끝낸 워커의 것은 답하지 않는다) */
let asks: { w: FakeWorker; req: ParseRequest }[] = [];
class FakeWorker {
  onmessage: ((e: { data: ParseResponse | SimResponse }) => void) | null = null;
  over = false;
  private readonly runner = new SimRunner((data) => this.over || this.onmessage?.({ data }), (run) => queueMicrotask(run), 1e9);
  postMessage(m: ParseRequest | SimRequest): void {
    if (m.type === 'open') asks.push({ w: this, req: m });
    else this.runner.handle(m);
  }
  terminate(): void {
    this.over = true;
  }
}
const reply = ({ w, req }: (typeof asks)[0]): void => {
  if (w.over) return;
  try {
    w.onmessage!({ data: { id: req.id, type: 'done', result: parseForView(req.name, new Uint8Array(req.bytes), req.nc) } });
  } catch (e) {
    w.onmessage!({ data: { id: req.id, type: 'error', message: (e as Error).message } });
  }
};
const tick = async (): Promise<void> => {
  for (let k = 0; k < 6; k++) await Promise.resolve();
};
/** 치기를 멈춘 뒤 다시 읽고 끼울 때까지 */
const settle = async (): Promise<void> => {
  vi.advanceTimersByTime(400);
  for (const a of asks.splice(0)) reply(a);
  await tick();
};

const TEXT = '%\r\nO1 (POCKET)\r\nG21 G90 G54\r\nT1 M6 (D10 END MILL)\r\nS3000 M3\r\nG0 X-10. Y0. Z5.\r\nG1 Z-2. F300.\r\nG1 X60. F600.\r\nG1 Y20.\r\nG0 Z5.\r\nM30\r\n%';
const enc = (t: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(t);
interface Tab {
  d: NcDoc;
  p: NcPanel;
  went: string[];
  desk(): EditDesk;
}
const open: Tab[] = [];
async function tab(bytes: Uint8Array<ArrayBuffer> = enc(TEXT), name = 'a.nc', saved?: SavedEdit): Promise<Tab> {
  const d = createDoc(name, bytes.length, parseForView(name, bytes.slice()));
  d.original = new Blob([bytes]);
  d.original.arrayBuffer = () => Promise.resolve(bytes.slice().buffer);
  const app = document.createElement('div');
  app.id = 'app';
  const space = app.appendChild(document.createElement('main'));
  document.body.replaceChildren(app);
  const went: string[] = [];
  let sim: SimView | null = null;
  const quiet = (): void => {};
  const host = {
    doc: d, viewer: { getCamera: () => ({ cam: 1 }) }, settings: defaultSettings(), touch: false, phone: false, measuring: false, isPlaying: false, speed: 1,
    playbackInfo: () => ({ sec: 0, total: 0, line: -1, move: -1, frac: 1 }),
    stopPlay: quiet, renderToolbar: quiet, renderStatus: quiet, renderNotices: quiet, refreshPlayStrip: quiet, togglePanel: quiet,
    applyDoc: (_: NcDoc, cam: unknown) => void went.push(JSON.stringify(cam)),
    selectLine: (line: number) => {
      d.selLine = line;
      d.selMoves = [];
      p.onSelectLine(false);
    },
    simPick: () => sim,
    simLoader: () => Promise.resolve((sim ??= new SimView({ viewer: null, doc: d, settings: defaultSettings(), viewLayer: document.createElement('div'), refreshScene: quiet, holdScene: () => false, selectLine: quiet, selectMprOp: quiet, refreshPanel: quiet, renderToolbar: quiet }))),
  };
  const p: NcPanel = new NcPanel(host as unknown as PanelHost, space);
  p.show(d);
  const t: Tab = { d, p, went, desk: () => d.edit as EditDesk };
  open.push(t);
  if (saved) {
    late.resumeEdit(p, (d.kept = saved, d));
    await vi.waitFor(() => expect(d.edit).toBeDefined());
  }
  return t;
}
/** 고치기 단추를 누른다 */
async function start(t: Tab): Promise<Tab> {
  t.p.el.querySelector<HTMLButtonElement>('.edit-btn')!.click();
  await vi.waitFor(() => expect(t.d.edit).toBeDefined());
  return t;
}
const row = (t: Tab, n: number): HTMLElement => [...t.p.el.querySelectorAll<HTMLElement>('.vlist-row')].find((r) => r.querySelector('.ln')!.textContent!.trim() === String(n))!;
const tap = (t: Tab, n: number): void => row(t, n).querySelector<HTMLElement>('.tx')!.click();
const box = (): HTMLInputElement => document.activeElement as HTMLInputElement;
const type = (text: string): void => {
  box().value = text;
  box().dispatchEvent(new Event('input', { bubbles: true }));
};
const key = (k: string, o: KeyboardEventInit = {}): boolean => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
const texts = (t: Tab): string[] => [...Array(t.desk().count()).keys()].map((i) => t.desk().text(i));
const saved = (t: Tab): string => new TextDecoder().decode(t.desk().bytes()!.bytes);
const says = (el: Element): string[] => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) out.push(walk.currentNode.textContent!);
  for (const x of el.querySelectorAll('*')) for (const a of ['aria-label', 'title']) if (x.hasAttribute(a)) out.push(x.getAttribute(a)!);
  return out.filter((x) => /[가-힣]/.test(x));
};

beforeEach(() => {
  asks = [];
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
  vi.spyOn(editStore, 'write').mockResolvedValue();
});
afterEach(() => {
  for (const t of open.splice(0)) t.d.edit?.drop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => document.body.replaceChildren());

describe('코드 탭에서 줄 고치기', () => {
  it('줄을 눌러 치면 멈춘 뒤 다시 읽어 시간과 경로가 바뀐다. 치던 칸은 그대로이고 Enter · Shift+Enter · 화살표 · 지우기 · 되돌리기가 된다', async () => {
    const t = await start(await tab());
    const list = t.p.code!;
    tap(t, 8);
    expect([box().value, t.d.selLine, box().getAttribute('aria-label')]).toEqual(['G1 X60. F600.', 7, '8번 줄 고치기']);
    const input = box();
    const before = t.d.nc!;
    type('G1 X60. F1200.');
    expect(asks).toHaveLength(0);
    await settle();
    // 새 결과를 끼운 뒤에도 같은 칸, 같은 카메라
    expect([t.d.nc === before, box() === input, input.isConnected, t.d.nc!.moves.feed[2], t.d.selLine, t.went]).toEqual([false, true, true, 1200, 7, ['{"cam":1}']]);
    expect(t.desk().bar.textContent).toMatch(/달라진 줄 1개 · 예상 시간 0:\d\d\.\d\(처음 0:\d\d\.\d\)/);
    key('Enter');
    expect([box().value, row(t, 8).className.includes('chg'), row(t, 8).querySelector('.em')!.textContent]).toEqual(['G1 Y20.', true, '±']);
    key('Enter', { shiftKey: true });
    type('G1 X0.');
    // 아직 읽지 않은 줄은 읽은 결과의 어느 줄도 아니다. 그 뒤의 줄은 하나씩 밀린다
    expect([t.desk().seen(9), t.desk().seen(10), list.rowCount]).toEqual([-2, 9, 13]);
    await settle();
    expect([t.d.nc!.moves.count, t.d.selLine, t.desk().seen(10)]).toEqual([5, 9, 10]);
    key('ArrowDown');
    expect(box().value).toBe('G0 Z5.');
    t.p.el.querySelector<HTMLButtonElement>('[aria-label="이 줄 지우기"]')!.click();
    expect([box().value, texts(t).slice(8)]).toEqual(['M30', ['G1 Y20.', 'G1 X0.', 'M30', '%']]);
    key('z', { ctrlKey: true });
    key('z', { ctrlKey: true });
    expect([box().value, texts(t).slice(8)]).toEqual(['', ['G1 Y20.', '', 'G0 Z5.', 'M30', '%']]);
    key('z', { ctrlKey: true, shiftKey: true });
    expect(texts(t).slice(8)).toEqual(['G1 Y20.', 'G1 X0.', 'G0 Z5.', 'M30', '%']);
    // 치던 것만 버린다
    type('XXX');
    key('Escape');
    expect([document.activeElement === list.el, texts(t)[9]]).toEqual([true, 'G1 X0.']);
    expect(saved(t)).toBe(TEXT.replace('F600', 'F1200').replace('G1 Y20.\r\n', 'G1 Y20.\r\nG1 X0.\r\n'));
    // 목록에서 Enter로 고른 줄을 열고, 여러 줄을 붙이면 줄마다 넣는다
    key('Enter');
    box().setSelectionRange(3, 6);
    const paste = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => 'X1.\r\nG1 X2.\r\n' } });
    box().dispatchEvent(paste);
    expect(texts(t).slice(9, 12)).toEqual(['G1 X1.', 'G1 X2.', 'G0 Z5.']);
  });

  it('읽는 사이 더 치면 앞의 답은 버린다. 읽는 사이 해석 설정을 바꾸면 새 설정으로 다시 읽는다. 읽지 못하면 앞의 결과를 둔다', async () => {
    const t = await start(await tab());
    tap(t, 8);
    type('G1 X70. F600.');
    vi.advanceTimersByTime(400);
    const [old] = asks.splice(0);
    type('G1 X80. F600.');
    vi.advanceTimersByTime(400);
    expect([old!.w.over, asks.length]).toEqual([true, 1]);
    // 끝낸 워커가 그래도 답을 보냈다
    old!.w.over = false;
    reply(old!);
    await tick();
    const end = (): number => t.d.nc!.moves.points[9]!;
    expect(end()).toBe(60);
    for (const a of asks.splice(0)) reply(a);
    await tick();
    expect(end()).toBe(80);
    type('G1 X90. F600.');
    vi.advanceTimersByTime(400);
    t.d.ncOptions = { units: 'inch' };
    for (const a of asks.splice(0)) reply(a);
    await tick();
    expect(end()).toBe(80);
    vi.advanceTimersByTime(400);
    expect(asks.map((a) => a.req.nc!.units)).toEqual(['inch']);
    for (const a of asks.splice(0)) reply(a);
    await tick();
    expect(end()).toBe(90);
    // 다른 길로 다시 읽은 결과(정보 탭의 설정)가 오면 지금 글로 한 번 더 읽는다
    type('G1 X95. F600.');
    late.replaceResult(t.d, parseForView('a.nc', enc(TEXT)), {});
    await settle();
    expect(end()).toBe(95);
    const kept = t.d.nc;
    for (const n of [6, 7, 8, 9, 10]) {
      tap(t, n);
      type('');
    }
    await settle();
    expect([t.d.nc === kept, t.desk().bar.querySelector('[role=alert]')?.textContent]).toEqual([true, '그릴 공구 경로가 없습니다. 앞서 읽은 것을 보이고 있습니다.']);
  });

  it('저장하기 전에 달라진 줄과 고치기 전후를 나란히 보이고, 적을 수 없는 글자가 있으면 막는다. 네 언어에 한국어가 남지 않는다', async () => {
    const korean = [...enc('G21\n('), 0xc8, 0xb2, 0xbb, 0xe8, ...enc(')\nT1 M6\nG0 X0 Y0 Z5\nG1 Z-1 F100\nX20\nG0 Y9\nZ5\nM30\n')];
    const t = await start(await tab(Uint8Array.from(korean), 'b.nc'));
    tap(t, 6);
    type('X30 (정삭 é)');
    key('Enter');
    t.p.el.querySelector<HTMLButtonElement>('[aria-label="이 줄 지우기"]')!.click();
    await settle();
    const lines = (): HTMLButtonElement => t.p.el.querySelector<HTMLButtonElement>('.ce-save')!;
    lines().click();
    const dialog = (): HTMLElement => document.querySelector<HTMLElement>('[role=dialog]')!;
    const button = (label: string): HTMLButtonElement => [...dialog().querySelectorAll('button')].find((b) => b.textContent === label)!;
    expect([document.getElementById(dialog().getAttribute('aria-describedby')!)!.textContent, button('새 파일로 저장').disabled]).toEqual(['이 파일의 글자 부호화(EUC-KR)로 적을 수 없는 글자가 있어 저장할 수 없습니다. 그 글자를 고치십시오. 6번 줄 é', true]);
    const all = [...says(t.p.el), ...says(dialog())];
    // 그 줄을 누르면 상자가 닫히고 그 줄을 고친다
    dialog().querySelector<HTMLButtonElement>('.ce-change')!.click();
    expect([document.querySelector('[role=dialog]'), box().value]).toEqual([null, 'X30 (정삭 é)']);
    type('X30 (정삭)');
    await settle();
    lines().click();
    const cells = (): string[][] => [...dialog().querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent!));
    expect(cells()[0]![1]).toBe('…');
    // 느린 기기에서도 끝날 때까지
    await vi.waitFor(() => {
      for (const a of asks.splice(0)) reply(a);
      expect(cells().flat()).not.toContain('…');
    });
    // 고치기 전에는 급속이 홈 옆의 살로 들어간다(7번 줄). 그 줄을 지웠다
    expect(cells().slice(0, 5)).toEqual([['예상 시간', expect.any(String), expect.any(String)], ['닿은 줄', '1', '0'], ['X 최소 ~ 최대(mm)', '0 ~ 20', '0 ~ 30'], ['Y 최소 ~ 최대(mm)', '0 ~ 9', '0 ~ 0'], ['Z 최소 ~ 최대(mm)', '-1 ~ 5', '-1 ~ 5']]);
    let blob: Blob | null = null;
    let name = '';
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => ((blob = b), 'blob:a.test/1'), revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    all.push(...says(dialog()));
    button('새 파일로 저장').click();
    await vi.waitFor(() => expect(name).toBe('b-edited.nc'));
    const want = [...korean];
    const at = new TextDecoder('latin1').decode(Uint8Array.from(want)).indexOf('X20\nG0 Y9\n');
    want.splice(at, 10, ...enc('X30 ('), 0xc1, 0xa4, 0xbb, 0xe8, ...enc(')\n'));
    const r = new FileReader();
    const got = await new Promise<number[]>((ok) => {
      r.onload = () => ok([...new Uint8Array(r.result as ArrayBuffer)]);
      r.readAsArrayBuffer(blob!);
    });
    expect([got, document.querySelector('[role=dialog]')]).toEqual([want, null]);
    const rare = ['다시 읽는 중', '그릴 공구 경로가 없습니다. 앞서 읽은 것을 보이고 있습니다.', '고친 글을 읽지 못했습니다: 빈 파일입니다.', '예상 시간 0:01.0(그대로)', '처음 파일에는 영문만 있어 부호화를 알 수 없습니다. 더한 글자는 UTF-8로 적습니다. 제어기에서 깨지면 영문으로 바꾸십시오.', '처음 파일과 견주지 못했습니다: 빈 파일입니다.', '남아 있던 고친 줄이 이 파일과 맞지 않아 되살리지 못했습니다.', '이 파일에서 고치던 줄이 이 브라우저에 남아 있습니다. 지금 보이는 것은 처음 파일입니다.', '이어서 고치기', '이 브라우저에 남아 있던 줄을 되살렸습니다. 되돌리기를 누르면 처음 파일로 돌아갑니다.', '앱에서 3줄을 고친 글입니다. 이 이름의 처음 파일과 다릅니다.', '이 줄 앞에서 지움', '이 줄 뒤에서 지움', '더한 줄'];
    const left = ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => [...new Set([...all, ...rare])].filter((x) => !/정삭|황삭/.test(x) && /[가-힣]/.test(translate(x, l, true))).map((x) => `${l}: ${x}`));
    expect(left).toEqual([]);
  });

  it('고친 것을 이 브라우저에 남기고, 같은 파일을 다시 열면 이어서 고친다. 판재 파일과 이은 작업은 까닭을 말한다', async () => {
    const t = await start(await tab());
    tap(t, 8);
    type('G1 X61. F600.');
    vi.advanceTimersByTime(600);
    const kept = vi.mocked(editStore.write).mock.lastCall![2]!;
    expect([vi.mocked(editStore.write).mock.lastCall!.slice(0, 2), kept.pieces]).toEqual([['a.nc', TEXT.length], [[0, 7], ['G1 X61. F600.', 7], [8, 4]]]);
    // 처음 글로 돌아오면 남은 것도 지운다
    type('G1 X60. F600.');
    vi.advanceTimersByTime(600);
    expect(vi.mocked(editStore.write).mock.lastCall![2]).toBeNull();
    const again = await tab(enc(TEXT), 'a.nc', kept);
    await settle();
    expect([texts(again)[7], again.d.nc!.moves.points[9], again.desk().bar.textContent!.includes('달라진 줄 1개')]).toEqual(['G1 X61. F600.', 61, true]);
    // 되돌리면 처음 파일이다
    again.desk().bar.querySelector<HTMLButtonElement>('[aria-label="되돌리기"]')!.click();
    expect([texts(again)[7], again.desk().bytes()]).toEqual(['G1 X60. F600.', null]);
    // 이름과 크기가 같아도 글이 다르면 묻지 않는다
    vi.spyOn(editStore, 'read').mockResolvedValue(kept);
    const other = await tab(enc(TEXT.replace('X60', 'X50')));
    const asked = async (x: Tab): Promise<boolean> => {
      await late.recallEdit({ doc: x.d, renderNotices: () => {} }, x.d);
      return late.noticeViews(x.d).some((n) => n.key === 'edit');
    };
    const same = await tab();
    expect([await asked(other), await asked(same)]).toEqual([false, true]);
    // 띠를 보지 않고 고치기 단추를 눌러도 남은 것을 덮어쓰지 않고 이어서 고친다
    await start(same);
    expect(texts(same)[7]).toBe('G1 X61. F600.');
    for (const [name, text, why] of [['p.mpr', '[H\nVERSION="4.0"\n[001\nL="600"\nB="400"\nD="18"\n<100 \\WerkStck\\\nLA="L"\nBR="B"\nDI="D"\n<102 \\BohrVert\\\nXA="50"\nYA="50"\nDU="5"\nTI="10"\n!', '판재 가공 파일']] as const) {
      const x = await tab(enc(text), name);
      x.d.panelTab = 'code';
      x.p.render();
      x.p.el.querySelector<HTMLButtonElement>('.edit-btn')!.click();
      await vi.waitFor(() => expect(document.querySelector('.toast')?.textContent).toContain(why));
      expect(x.d.edit).toBeUndefined();
    }
    const job = await tab();
    job.d.job = { main: 'a.nc', files: ['a.nc', 'b.nc'], starts: [0, 9], skipped: [] };
    job.p.el.querySelector<HTMLButtonElement>('.edit-btn')!.click();
    await vi.waitFor(() => expect(document.querySelector('.toast:last-child')?.textContent).toContain('고칠 파일 하나만 열어'));
  });

  it('621차: 찾아 바꾸기는 바뀔 줄을 먼저 보이고, 고른 줄만 한 번에 바꾸며, 한 번에 되돌린다. 네 언어에 한국어가 남지 않는다', async () => {
    const t = await start(await tab(enc('G21\n(X60 CUT)\nT1 M6\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X60 (X60)\nX600\nG1 X60 Y5\nX60 Y9\nM30\n')));
    tap(t, 6);
    box().setSelectionRange(3, 6);
    const button = t.p.el.querySelector<HTMLButtonElement>('[aria-label="찾아 바꾸기"]')!;
    button.click();
    await tick();
    const pane = document.querySelector<HTMLElement>('[role=dialog]')!;
    const [find, to] = [...pane.querySelectorAll<HTMLInputElement>('input[type=text]')];
    const boxes = (): HTMLInputElement[] => [...pane.querySelectorAll<HTMLInputElement>('.re-row input')];
    const go = [...pane.querySelectorAll('button')].find((b) => b.textContent!.includes('바꾸기'))!;
    const list = (): string[] => [...pane.querySelectorAll('.re-row')].map((r) => [...r.querySelectorAll('.ce-at, del, ins')].map((x) => x.textContent).join(' | '));
    // 칸에서 고른 글로 찾는다. 바꿀 글이 비었으면 지우는 것이다
    expect([find!.value, document.activeElement === find, list()[0]]).toEqual(['X60', true, '6번 줄 | G1 X60 (X60) | G1  (X60)']);
    expect(pane.querySelector('.re-say')!.textContent).toContain('바꿀 글이 비어 있어 찾은 글을 지웁니다.');
    to!.value = 'X70';
    to!.dispatchEvent(new Event('input', { bubbles: true }));
    expect(go.disabled).toBe(true);
    key('Enter');
    to!.focus();
    key('Enter');
    await tick();
    expect([list(), pane.querySelector('.re-say')!.textContent, go.textContent, document.activeElement === go]).toEqual([
      ['6번 줄 | G1 X60 (X60) | G1 X70 (X60)', '8번 줄 | G1 X60 Y5 | G1 X70 Y5', '9번 줄 | X60 Y9 | X70 Y9'],
      '줄 3개에서 3곳이 바뀝니다.낱말이 달라 뺀 것: X600 × 1주석 안이라 뺀 것: 2곳',
      '고른 줄 3개 바꾸기',
      true,
    ]);
    const left = (lang: string): string[] => says(pane).filter((x) => /[가-힣]/.test(x.split(' · ').map((q) => translate(lang, q)).join('')) && /[가-힣]/.test(translate(lang, x)));
    expect(['en', 'de', 'ja', 'zh-CN'].flatMap(left)).toEqual([]);
    boxes()[1]!.click();
    expect(go.textContent).toBe('고른 줄 2개 바꾸기');
    go.click();
    await tick();
    const now = ['G1 X70 (X60)', 'X600', 'G1 X60 Y5', 'X70 Y9'];
    expect([document.querySelector('[role=dialog]'), texts(t).slice(5, 9), t.desk().bytes()!.count]).toEqual([null, now, 2]);
    await settle();
    expect(t.d.nc!.moves.points[6]).toBe(70);
    t.p.el.querySelector<HTMLButtonElement>('[aria-label="되돌리기"]')!.click();
    expect([texts(t).slice(5, 9), t.desk().bytes()]).toEqual([['G1 X60 (X60)', 'X600', 'G1 X60 Y5', 'X60 Y9'], null]);
    // 그 줄들에서만
    t.desk().replace([7, 8], 'X60');
    await tick();
    expect([...document.querySelectorAll('.re-row .ce-at')].map((x) => x.textContent)).toEqual(['8번 줄', '9번 줄']);
  });
});
