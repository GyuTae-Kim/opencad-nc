// @vitest-environment jsdom
/**
 * 275차: 휴대폰 뒤로 가기(안드로이드 뒤로 단추·뒤로 몸짓) 견딤 감사 — 실제 앱(jsdom·가짜 뷰어·해석은 워커와 같은 길 parseForView).
 * 크롬(120+)은 `<dialog>.showModal()`로 연 상자에만 뒤로 단추를 「닫기 요청」으로 주고 자체 칸(div role=dialog·메뉴)에는 주지 않아, 앱이 받지 않으면
 * 뒤로 단추가 브라우저 뒤로 — 앱을 떠나 연 문서·재생 자리·깎기 결과를 잃었다. jsdom에는 CloseWatcher가 없어 가짜(만들기·destroy 셈·close로 onclose 부르기 —
 * 크롬처럼 나중에 만든 지킴이부터 닫힘)를 두고 「뒤로 단추」를 흉내 낸다(지킴이가 없으면 앱을 떠남).
 * - (가) 고친 것: 펼친 메뉴 넷·단면 상자(openMenu 한 길), 키보드 단축키 창(shortcuts.ts close 한 길), 읽는 중 덮개(setBusy — 닫기 요청은 cancelLoad).
 *   뒤로 단추 뒤 앱 상태(칸 숨음·aria-expanded·초점·창 inert·다시 열 수 있음·덮개·알림·열린 문서)가 Esc 닫기와 같은지, 다른 길(Esc·닫기·바깥 누르기·Tab·다른 메뉴 열기·
 *   읽기 끝)로 닫으면 지킴이를 거두는지(남으면 다음 뒤로 단추를 삼킨다), 겹친 칸은 위 칸부터 닫히는지.
 * - (나)·(다) 둠 굳힘: 문서만 열림·재생 중·측정 중에는 지킴이 0(뒤로 단추는 브라우저 뒤로 — 사용자 뜻). CloseWatcher가 없으면(사파리 등) 아무 일 없이 Esc로 그대로.
 * - (라)·정적: history 꼴 0, CloseWatcher는 공용 도움 함수 한 곳, Esc 자리·칸 역할 자리 표(새 자리가 생기면 뒤로 단추 판정을 표에 — .runtime/r275/progress.md K1~K17).
 * 시험이 어긴 것 목록 전체를 메시지로 낸다. 가짜 CloseWatcher·전역은 시험마다·파일 끝에 지운다(19번 — 시계는 setupFiles도).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  /** 해석 요청을 끝내지 않는다(읽는 중 덮개를 띄워 둠) */
  const hold = { on: false };
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    measureHoverSnap = null;
    measureHoverLock = null;
    measureInferenceLock = null;
    measureLabelRect = null;
    keyboardCursor = null;
    viewCubeRect = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return null;
    }
    getProjection(): string {
      return 'perspective';
    }
    getRenderMode(): string {
      return 'shadedEdges';
    }
    groups(): unknown[] {
      return [];
    }
  }
  return { FakeViewer, hold };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      if (fake.hold.on) return new Promise(() => {});
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): boolean {
      return false;
    }
    dispose(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 가짜 CloseWatcher(크롬 꼴 — 나중에 만든 것이 위) ─────────────────────────
class FakeCloseWatcher {
  static live: FakeCloseWatcher[] = [];
  static made = 0;
  static destroyed = 0;
  onclose: ((ev: Event) => void) | null = null;
  oncancel: ((ev: Event) => void) | null = null;
  private active = true;
  constructor() {
    FakeCloseWatcher.made++;
    FakeCloseWatcher.live.push(this);
  }
  private drop(): boolean {
    if (!this.active) return false;
    this.active = false;
    FakeCloseWatcher.live.splice(FakeCloseWatcher.live.indexOf(this), 1);
    return true;
  }
  destroy(): void {
    if (this.drop()) FakeCloseWatcher.destroyed++;
  }
  close(): void {
    if (this.drop()) this.onclose?.(new Event('close'));
  }
  requestClose(): void {
    this.close();
  }
  static reset(): void {
    FakeCloseWatcher.live = [];
    FakeCloseWatcher.made = FakeCloseWatcher.destroyed = 0;
  }
}
const CW = FakeCloseWatcher;
/** 안드로이드 뒤로 단추: 맨 위(나중에 만든) 지킴이에 닫기 요청, 없으면 브라우저 뒤로(앱을 떠남) */
function back(): 'closed' | 'leave' {
  const w = CW.live.at(-1);
  if (!w) return 'leave';
  w.close();
  return 'closed';
}

// ───────────────────────── 앱·관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const key = (k: string, t: Element = document.activeElement ?? document.body): boolean => t.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const who = (el: Element | null): string => {
  if (!el) return 'null';
  if (el === document.body) return 'body';
  const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 16) ?? '';
  return `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''}「${name}」`;
};
const lastToast = (): string => [...document.querySelectorAll('.toast')].at(-1)?.textContent ?? '';
const canvas = (): HTMLCanvasElement => document.querySelector<HTMLCanvasElement>('.v3d canvas')!;
const wraps = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.menu-wrap')];
const btnOf = (w: HTMLElement): HTMLButtonElement => w.querySelector<HTMLButtonElement>(':scope > button')!;
const popOf = (w: HTMLElement): HTMLElement => w.querySelector<HTMLElement>(':scope > .menu, :scope > .sec-pop')!;
const shut = (app: NcViewerApp): void => (app as unknown as { closeMenu(): void }).closeMenu();
/**
 * 단축키 창을 3D 보기에서 연다(연 곳 = 3D 보기). ? 키가 부르는 openShortcuts를 바로 부른다 — 앞 시험이 만든 앱도 창 keydown을 들어(떼는 길 없음) ?를 보내면
 * 그 앱들도 저마다 떼어진 뿌리에 창과 지킴이를 만든다
 */
async function openKeys(app: NcViewerApp): Promise<boolean> {
  canvas().focus();
  (app as unknown as { openShortcuts(): void }).openShortcuts();
  return until(() => !!document.querySelector('.sc-box'), 1500);
}
/** 끝나지 않는 열기로 읽는 중 덮개를 띄운다(3D 보기에 초점을 두고 — 덮개가 「취소」로 옮겼다 걷히면 돌려줌) */
async function startHeldLoad(app: NcViewerApp): Promise<boolean> {
  canvas().focus();
  fake.hold.on = true;
  void window.opencadApp!.open('held.nc', 'G0 X1 Y1\nG1 X5 F100\nM30\n');
  return until(() => app.state().busy, 1500);
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/shortcuts');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  localStorage.clear();
  // 가짜 CloseWatcher를 파일 끝에 지운다(다른 파일로 새지 않게 — unstubAllGlobals 뒤에도 한 번 더)
  delete (globalThis as { CloseWatcher?: unknown }).CloseWatcher;
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('CloseWatcher', FakeCloseWatcher);
  CW.reset();
  localStorage.clear();
  uncaught.length = 0;
});
afterEach(() => {
  fake.hold.on = false;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  CW.reset();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('(가) Esc로 닫는 자체 칸 — 뒤로 단추(닫기 요청)도 같은 길로 닫는다', () => {
  it('펼친 메뉴 넷·단면 상자: 뒤로 단추 = Esc 닫기(숨음·aria-expanded·버튼 초점·문서 그대로), 다른 길로 닫으면 지킴이를 거둔다', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    const doc = app.state().docName;
    const bad: string[] = [];
    const ws = wraps();
    if (ws.length !== 5) bad.push(`펼침 칸 수 ${ws.length}(설정·표준 뷰·보기 설정·그리기·단면 상자 다섯이어야 — 새 칸이면 뒤로 단추 판정을 표에)`);
    for (const w of ws) {
      const b = btnOf(w);
      const pop = popOf(w);
      const name = b.getAttribute('aria-label');
      const snap = (): string => `숨음 ${pop.hidden} · aria-expanded ${b.getAttribute('aria-expanded')} · 초점 ${who(document.activeElement)} · 지킴이 ${CW.live.length} · 문서 ${app.state().docName}`;
      // Esc 길
      b.click();
      if (pop.hidden) bad.push(`${name}: 눌러도 열리지 않음`);
      if (CW.live.length !== 1) bad.push(`${name}: 열린 동안 지킴이 ${CW.live.length}(하나여야)`);
      key('Escape');
      const esc = snap();
      if (!esc.startsWith('숨음 true') || !esc.includes(`초점 ${who(b)}`) || !esc.includes('지킴이 0')) bad.push(`${name}: Esc 뒤 ${esc}`);
      // 뒤로 단추 길
      b.click();
      const r = back();
      if (r === 'leave') bad.push(`${name}: 뒤로 단추가 앱을 떠남(닫기 요청을 받지 않음)`);
      const got = snap();
      if (got !== esc) bad.push(`${name}: 뒤로 단추 뒤 「${got}」 ≠ Esc 뒤 「${esc}」`);
      if (got.includes(`문서 ${doc}`) === false) bad.push(`${name}: 문서를 잃음`);
      shut(app);
      // 다른 길로 닫으면 거둔다(다시 누름·바깥 누름·초점이 밖으로)
      const ways: [string, () => void][] = [
        ['다시 누름', () => b.click()],
        ['바깥 누름', () => document.querySelector('.titlebar h1')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
        ['초점이 밖으로', () => canvas().focus()],
      ];
      if (pop.matches('.menu')) ways.push(['Tab', () => key('Tab')]);
      for (const [how, run] of ways) {
        b.click();
        const made = CW.made;
        const gone = CW.destroyed;
        run();
        if (!pop.hidden) bad.push(`${name}: ${how}로 닫히지 않음`);
        else if (CW.live.length || CW.destroyed !== gone + 1 || CW.made !== made) bad.push(`${name}: ${how}로 닫은 뒤 지킴이 ${CW.live.length}·거둠 ${CW.destroyed - gone}(거둠 하나·남음 0이어야)`);
        shut(app);
      }
    }
    // 다른 메뉴를 열면 앞 메뉴의 지킴이를 거두고 하나만
    btnOf(ws[0]!).click();
    btnOf(ws[1]!).click();
    if (CW.live.length !== 1) bad.push(`메뉴를 바꿔 연 뒤 지킴이 ${CW.live.length}(하나여야)`);
    if (back() === 'leave' || !popOf(ws[1]!).hidden || !popOf(ws[0]!).hidden) bad.push('메뉴를 바꿔 연 뒤 뒤로 단추가 지금 메뉴를 닫지 않음');
    if (CW.live.length) bad.push(`바꿔 연 메뉴를 닫은 뒤 지킴이 ${CW.live.length} 남음(다음 뒤로 단추를 삼킴)`);
    await tick();
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('키보드 단축키 창: 뒤로 단추 = Esc·닫기 버튼과 같은 닫기(창 걷힘·inert 풂·연 곳 초점·다시 열 수 있음), 설정 메뉴에서 연 창도', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    const root = document.getElementById('app')!;
    const bad: string[] = [];
    const snap = (): string =>
      `창 ${document.querySelectorAll('.sc-back').length} · inert ${[...root.children].filter((el) => el.hasAttribute('inert')).length} · 초점 ${who(document.activeElement)} · 지킴이 ${CW.live.length} · 문서 ${app.state().docName}`;
    // Esc 길
    if (!(await openKeys(app))) bad.push('?로 창이 열리지 않음');
    if (CW.live.length !== 1) bad.push(`창이 열린 동안 지킴이 ${CW.live.length}(하나여야)`);
    let gone = CW.destroyed;
    key('Escape');
    const esc = snap();
    if (CW.destroyed !== gone + 1) bad.push(`Esc로 닫은 뒤 지킴이를 거두지 않음(거둠 ${CW.destroyed - gone})`);
    // 뒤로 단추 길
    if (!(await openKeys(app))) bad.push('Esc로 닫은 뒤 다시 열리지 않음');
    if (back() === 'leave') bad.push('창이 열린 채 뒤로 단추가 앱을 떠남(닫기 요청을 받지 않음)');
    const got = snap();
    if (got !== esc) bad.push(`뒤로 단추 뒤 「${got}」 ≠ Esc 뒤 「${esc}」`);
    if (!(await openKeys(app))) bad.push('뒤로 단추로 닫은 뒤 다시 열리지 않음(keysHelp가 남음)');
    // 닫기 버튼 길
    gone = CW.destroyed;
    document.querySelector<HTMLButtonElement>('.sc-close')?.click();
    if (document.querySelector('.sc-back') || CW.live.length || CW.destroyed !== gone + 1) bad.push(`닫기 버튼 뒤 창 ${document.querySelectorAll('.sc-back').length}·지킴이 ${CW.live.length}·거둠 ${CW.destroyed - gone}`);
    // 설정 메뉴 항목으로 연 창: 메뉴 지킴이는 거두고 창 하나, 뒤로 단추는 창을 닫고 설정 버튼으로
    const settings = btnOf(wraps()[0]!);
    settings.click();
    [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((x) => x.textContent?.startsWith('키보드 단축키'))!.click();
    if (!(await until(() => !!document.querySelector('.sc-box'), 1500))) bad.push('설정 메뉴로 창이 열리지 않음');
    if (CW.live.length !== 1) bad.push(`설정 메뉴로 연 창 — 지킴이 ${CW.live.length}(메뉴 것은 거두고 창 하나여야)`);
    if (back() === 'leave' || document.querySelector('.sc-back')) bad.push('설정 메뉴로 연 창을 뒤로 단추가 닫지 않음');
    else if (document.activeElement !== settings) bad.push(`설정 메뉴로 연 창을 닫은 뒤 초점 ${who(document.activeElement)}(설정 버튼이어야 — Esc와 같은 곳)`);
    if (CW.live.length) bad.push(`창을 닫은 뒤 지킴이 ${CW.live.length} 남음`);
    await tick();
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('읽는 중 덮개: 뒤로 단추 = Esc(읽기 멈추기 — 열린 문서 그대로·같은 알림·초점), 취소·읽기 끝으로 걷히면 지킴이를 거둔다', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    const doc = app.state().docName;
    const cover = document.querySelector<HTMLElement>('.busy')!;
    const bad: string[] = [];
    const snap = (): string => `읽는 중 ${app.state().busy} · 덮개 숨음 ${cover.hidden} · 문서 ${app.state().docName} · 알림 「${lastToast()}」 · 초점 ${who(document.activeElement)} · 지킴이 ${CW.live.length}`;
    // Esc 길
    if (!(await startHeldLoad(app))) bad.push('덮개가 뜨지 않음');
    if (CW.live.length !== 1) bad.push(`덮개가 뜬 동안 지킴이 ${CW.live.length}(하나여야)`);
    key('Escape');
    const esc = snap();
    if (!esc.startsWith('읽는 중 false') || !esc.includes(`문서 ${doc}`) || !esc.includes('읽기를 멈췄습니다')) bad.push(`Esc 뒤 ${esc}`);
    // 뒤로 단추 길
    if (!(await startHeldLoad(app))) bad.push('Esc 뒤 덮개가 다시 뜨지 않음');
    if (back() === 'leave') bad.push('읽는 중 뒤로 단추가 앱을 떠남(열린 문서까지 잃음)');
    const got = snap();
    if (got !== esc) bad.push(`뒤로 단추 뒤 「${got}」 ≠ Esc 뒤 「${esc}」`);
    // 「취소」로 걷으면 거둔다
    if (!(await startHeldLoad(app))) bad.push('덮개가 다시 뜨지 않음');
    let gone = CW.destroyed;
    document.querySelector<HTMLButtonElement>('.busy-cancel')!.click();
    if (app.state().busy || CW.live.length || CW.destroyed !== gone + 1) bad.push(`「취소」 뒤 읽는 중 ${app.state().busy}·지킴이 ${CW.live.length}·거둠 ${CW.destroyed - gone}`);
    // 읽기가 끝나 걷히면 거둔다(다음 뒤로 단추는 브라우저 뒤로 — (나))
    fake.hold.on = false;
    gone = CW.destroyed;
    const made = CW.made;
    if (!(await window.opencadApp!.open('done.nc', 'G0 X2 Y2\nG1 X6 F100\nM30\n'))) bad.push('끝나는 열기가 실패');
    if (CW.live.length || CW.destroyed - gone !== CW.made - made) bad.push(`읽기 끝 뒤 지킴이 ${CW.live.length} 남음(만듦 ${CW.made - made}·거둠 ${CW.destroyed - gone})`);
    await tick();
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('겹친 칸은 위 칸부터: 덮개 위 메뉴 → 메뉴 먼저, 덮개 위 단축키 창 → 창 먼저(Esc 차례와 같음), 그다음 읽기 멈춤', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    const bad: string[] = [];
    // 덮개 위 설정 메뉴(제목 막대는 덮개 밖)
    if (!(await startHeldLoad(app))) bad.push('덮개가 뜨지 않음');
    const w = wraps()[0]!;
    btnOf(w).click();
    if (CW.live.length !== 2) bad.push(`덮개 + 메뉴 지킴이 ${CW.live.length}(둘이어야)`);
    back();
    if (!popOf(w).hidden || !app.state().busy) bad.push(`첫 뒤로 단추 뒤 메뉴 숨음 ${popOf(w).hidden}·읽는 중 ${app.state().busy}(메뉴만 닫혀야)`);
    back();
    if (app.state().busy) bad.push('둘째 뒤로 단추가 읽기를 멈추지 않음');
    // 덮개 위 단축키 창
    if (!(await startHeldLoad(app))) bad.push('덮개가 다시 뜨지 않음');
    (app as unknown as { openShortcuts(): void }).openShortcuts();
    if (!(await until(() => !!document.querySelector('.sc-box'), 1500))) bad.push('덮개 위에서 창이 열리지 않음');
    if (CW.live.length !== 2) bad.push(`덮개 + 창 지킴이 ${CW.live.length}(둘이어야)`);
    back();
    if (document.querySelector('.sc-back') || !app.state().busy) bad.push(`첫 뒤로 단추 뒤 창 ${document.querySelectorAll('.sc-back').length}·읽는 중 ${app.state().busy}(창만 닫혀야)`);
    back();
    if (app.state().busy) bad.push('둘째 뒤로 단추가 읽기를 멈추지 않음');
    if (CW.live.length) bad.push(`모두 닫은 뒤 지킴이 ${CW.live.length} 남음`);
    await tick();
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });
});

describe('(나)·(다) 둠 — 칸이 없으면 지킴이 0, CloseWatcher가 없으면 아무 일 없음', () => {
  it('문서만 열림·재생 중·측정 중에는 지킴이 0(뒤로 단추는 브라우저 뒤로 — 사용자 뜻)', async () => {
    const app = makeApp();
    const bad: string[] = [];
    if (CW.live.length) bad.push(`시작 화면 지킴이 ${CW.live.length}`);
    expect(await app.openSample()).toBe(true);
    if (CW.live.length) bad.push(`문서만 열림 지킴이 ${CW.live.length}`);
    app.togglePlay();
    if (!app.state().playing) bad.push('재생이 켜지지 않음');
    if (CW.live.length) bad.push(`재생 중 지킴이 ${CW.live.length}`);
    app.togglePlay();
    app.toggleMeasure(true);
    if (CW.live.length) bad.push(`측정 중 지킴이 ${CW.live.length}`);
    app.toggleMeasure(false);
    if (back() !== 'leave') bad.push('칸이 없는데 뒤로 단추를 앱이 받음');
    await tick();
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('CloseWatcher가 없으면(사파리 등) 메뉴·단축키 창·덮개가 Esc로 그대로 닫히고 던지지 않는다', async () => {
    vi.stubGlobal('CloseWatcher', undefined);
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    const bad: string[] = [];
    for (const w of wraps()) {
      btnOf(w).click();
      key('Escape');
      if (!popOf(w).hidden || document.activeElement !== btnOf(w)) bad.push(`${btnOf(w).getAttribute('aria-label')}: Esc로 닫히지 않음`);
    }
    if (!(await openKeys(app))) bad.push('창이 열리지 않음');
    key('Escape');
    if (document.querySelector('.sc-back')) bad.push('창이 Esc로 닫히지 않음');
    if (!(await startHeldLoad(app))) bad.push('덮개가 뜨지 않음');
    key('Escape');
    if (app.state().busy) bad.push('덮개가 Esc로 걷히지 않음');
    if (CW.made) bad.push(`지킴이를 만듦 ${CW.made}`);
    await tick();
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });
});

// ───────────────────────── 정적 글 ─────────────────────────
function srcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...srcFiles(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}
/** 파일마다 주석 아닌 줄에서 re에 걸리는 줄 수(파일 이름 차례 — 폴더 읽기 차례는 운영 체제마다 다르다) */
function countLines(re: RegExp): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of srcFiles('src').sort()) {
    for (const raw of read(f).split('\n')) if (!/^\s*(\/\/|\*|\/\*)/.test(raw) && re.test(raw)) out[f] = (out[f] ?? 0) + 1;
  }
  return out;
}

describe('정적 글: 뒤로 단추 받기 자리(275차)', () => {
  it('history 꼴 0, CloseWatcher는 공용 도움 함수 한 곳(dom.ts watchClose)·부르는 곳 넷, Esc 자리·칸 역할 자리는 표 그대로', () => {
    const bad: string[] = [];
    const hist = countLines(/popstate|pushState|beforeunload/);
    if (Object.keys(hist).length) bad.push(`history 꼴·떠나기 경고(쓰지 않음 — (라)): ${JSON.stringify(hist)}`);
    const cw = countLines(/CloseWatcher/);
    if (JSON.stringify(cw) !== JSON.stringify({ 'src/app/dom.ts': 1 })) bad.push(`CloseWatcher 자리 ${JSON.stringify(cw)}(dom.ts watchClose 한 줄이어야)`);
    const calls = countLines(/watchClose\(/);
    // 유입 ④-1: url-dialog.ts 주소로 열기 상자 둘(openModal — 뒤로 단추 = 취소)
    const want = { 'src/app/app.ts': 2, 'src/app/dom.ts': 1, 'src/app/shortcuts.ts': 1, 'src/app/url-dialog.ts': 1 };
    if (JSON.stringify(calls) !== JSON.stringify(want)) bad.push(`watchClose 자리 ${JSON.stringify(calls)} ≠ ${JSON.stringify(want)}(app.ts 메뉴·덮개, shortcuts.ts 창, url-dialog.ts 주소로 열기 상자, dom.ts 정의)`);
    // Esc로 닫는 자리(K1~K17 — 새 자리가 생기면 뒤로 단추 판정을 표에)
    const esc = countLines(/'Escape'/);
    // 615차: 줄을 고치는 칸의 Esc(치던 것을 버리고 코드 목록으로 — 연 것이 아니라 칸 하나라 뒤로 단추를 받지 않음)
    const escWant = { 'src/app/app.ts': 4, 'src/app/edit-ui.ts': 1, 'src/app/keys.ts': 2, 'src/app/measure-lock.ts': 1, 'src/app/panel-late.ts': 1, 'src/app/shortcuts.ts': 1, 'src/app/url-dialog.ts': 1 };
    if (JSON.stringify(esc) !== JSON.stringify(escWant)) bad.push(`Esc 자리 ${JSON.stringify(esc)} ≠ ${JSON.stringify(escWant)}`);
    // 칸 역할 자리(메뉴 틀 하나·단면 상자·단축키 창)
    const roles = countLines(/role: '(?:dialog|alertdialog|menu)'|'aria-modal'/);
    const roleWant = { 'src/app/app.ts': 2, 'src/app/shortcuts.ts': 1, 'src/app/url-dialog.ts': 1 };
    if (JSON.stringify(roles) !== JSON.stringify(roleWant)) bad.push(`칸 역할 자리 ${JSON.stringify(roles)} ≠ ${JSON.stringify(roleWant)}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });
});
