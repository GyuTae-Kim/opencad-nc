// @vitest-environment jsdom
/**
 * 343차(WCAG 2.4.3 초점 차례·2.4.7) 초점 복귀 감사 — 실제 앱(jsdom·가짜 뷰어·해석은 워커와 같은 길 parseForView). 앱은 파일에 하나(beforeAll) —
 * 앞 시험이 만든 앱도 창 keydown을 계속 듣고 그 Esc 처리(전파 막음)가 칸 자신의 듣개를 가로막을 수 있어서다. 표는 .runtime/r343/focus-table.md.
 * 겹쳐 뜨는 것(펼침 메뉴 넷·단면 상자·키보드 단축키 창·패널·측정 띠·재생 띠·찾기 칸·읽는 중 덮개·알림 상자·해석 판단 띠)을 연 자리에서 열고
 * 닫는 길(Esc·닫기·연 버튼 다시 누름·안의 동작·바깥 칸·초점 받지 않는 곳 누름·Tab·다른 메뉴에 밀림·창 폭 바뀜·열린 동안 다시 그림)마다 닫은 뒤를 본다:
 *  ① 초점이 연 자리(문서 body로 빠지지 않음) ② 연 자리가 사라졌거나 숨었으면 알맞은 다음 자리 ③ 사용자가 이미 옮긴 초점은 앱이 다시 옮기지 않음
 *  ④ 연 버튼의 aria-expanded가 false ⑤ 앱이 돌려준 focus()는 { preventScroll: true }(앞 차수 꼴 — 알림·판단 띠·덮개·단축키 창).
 * jsdom은 브라우저 초점 규칙이 없어 focus()를 감싼다(focus-rules.ts 꼴): 숨은·inert·막힌 칸은 초점을 받지 않고, 초점 든 칸이 숨거나 떼어지면 body로 본다.
 * 사용자가 옮긴 초점(Tab·누름)은 감싸지 않은 focus로 — 앱이 부른 focus만 센다. 「다시 누름」은 누를 때 버튼에 초점을 주지 않는 브라우저(사파리·맥 파이어폭스) 꼴.
 * 고친 것(343차): 메뉴·단면 상자를 연 버튼을 다시 눌러 닫으면 초점이 숨은 항목에 남아 문서로 빠짐(①) → 그 길도 closeMenu(true)(209차 꼴),
 * 메뉴 버튼·막대 버튼·코드 목록으로 돌려주는 일곱 자리에 preventScroll(⑤). 정적: src/app에서 preventScroll 없는 focus() 줄은 표(열기·화살표·굴림 목록 안 다음 칸)뿐.
 * 어긴 것 목록 전체를 메시지로 낸다. 가짜 전역·감싼 focus는 파일 끝에 되돌린다(시계는 setupFiles도).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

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

// ───────────────────────── 초점 셈(브라우저 규칙 흉내) ─────────────────────────
const realFocus = HTMLElement.prototype.focus;
/** 앱이 부른 focus(칸·옵션) — 사용자가 옮긴 초점(userFocus)은 세지 않는다 */
const calls: { el: HTMLElement; o: FocusOptions | undefined }[] = [];
const userFocus = (el: HTMLElement): void => realFocus.call(el);
/** 브라우저라면 지금 초점이 있을 칸 — 초점 든 칸이 떼어졌거나 숨은·inert 칸 안이거나 막혔으면 body(focus fixup) */
function focused(): Element | null {
  const a = document.activeElement;
  if (!a || a === document.body) return a;
  return !a.isConnected || a.closest('[inert], [hidden]') || (a as HTMLButtonElement).disabled === true ? document.body : a;
}
const who = (el: Element | null): string => {
  if (!el) return 'null';
  if (el === document.body) return 'body';
  const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 16) ?? '';
  return `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''}「${name}」`;
};

interface Want {
  /** 닫은 뒤 초점이 있어야 할 칸(null = 브라우저 몫 — 초점 받지 않는 곳 누름·Tab: ①② 셈 밖) */
  to: Element | null | (() => Element | null);
  /** aria-expanded가 false로 돌아와야 할 연 버튼 */
  opener?: HTMLElement;
  /** ③ 사용자가 이미 초점을 옮김 — 앱이 focus()를 부르지 않아야 */
  keep?: boolean;
}
/** 닫는 길 하나를 돌리고 ①~⑤를 본다(done이 있으면 그 조건까지 기다린 뒤) */
async function closeBy(bad: string[], what: string, act: () => unknown, want: Want, done?: () => boolean): Promise<void> {
  const from = calls.length;
  await act();
  if (done) await vi.waitUntil(done, { timeout: 2000, interval: 5 }).catch(() => bad.push(`${what}: 끝을 기다리다 시간이 다 됨`));
  const mine = calls.slice(from);
  const now = focused();
  const to = typeof want.to === 'function' ? want.to() : want.to;
  if (to !== null) {
    if (!now || now === document.body) bad.push(`${what}: ① 초점이 문서(body)로 빠짐(${who(to)}여야)`);
    else if (now !== to) bad.push(`${what}: ①② 초점 ${who(now)}(${who(to)}여야)`);
  }
  if (want.keep && mine.length) bad.push(`${what}: ③ 사용자가 옮긴 초점을 앱이 다시 옮김 — ${mine.map((c) => who(c.el)).join(', ')}`);
  if (want.opener && want.opener.getAttribute('aria-expanded') !== 'false') bad.push(`${what}: ④ 연 버튼 aria-expanded ${want.opener.getAttribute('aria-expanded')}`);
  if (mine.some((c) => c.el === now && c.o?.preventScroll !== true)) bad.push(`${what}: ⑤ preventScroll 없이 ${who(now)}로 초점을 옮김`);
}

// ───────────────────────── 앱 ─────────────────────────
let app: NcViewerApp;
/** matchMedia 바뀜 듣개(창 폭 바뀜을 흉내 — 휴대폰 질의) */
const media: { q: string; f: () => void }[] = [];
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

const key = (k: string, t: Element = document.activeElement ?? document.body): KeyboardEvent => {
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  t.dispatchEvent(ev);
  return ev;
};
const canvas = (): HTMLCanvasElement => document.querySelector<HTMLCanvasElement>('.v3d canvas')!;
const wraps = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.menu-wrap')];
const btnOf = (w: HTMLElement): HTMLButtonElement => w.querySelector<HTMLButtonElement>(':scope > button')!;
const popOf = (w: HTMLElement): HTMLElement => w.querySelector<HTMLElement>(':scope > .menu, :scope > .sec-pop')!;
const tool = (label: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(`.toolbar .tbtn[aria-label="${label}"]`)!;
const shutMenus = (): void => (app as unknown as { closeMenu(): void }).closeMenu();
/** 키보드로 연 버튼에 초점 → 누름(Enter) — 열면 앱이 메뉴·상자 안 칸으로 초점을 옮긴다 */
const openBy = (b: HTMLButtonElement): void => {
  userFocus(b);
  b.click();
};
const openKeys = async (): Promise<void> => {
  (app as unknown as { openShortcuts(): void }).openShortcuts();
  await vi.waitUntil(() => !!document.querySelector('.sc-box'), { timeout: 2000, interval: 5 });
};

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/shortcuts');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: (_t: string, f: () => void) => void media.push({ q, f }), removeEventListener: () => {} }));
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
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, o?: FocusOptions) {
    calls.push({ el: this, o });
    if (!this.closest('[inert], [hidden]') && (this as HTMLButtonElement).disabled !== true) realFocus.call(this, o);
  });
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
  expect(await app.openSample()).toBe(true);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  fake.hold.on = false;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('343차 (A) 겹쳐 뜨는 것을 닫으면 초점이 연 자리로', () => {
  it('펼침 메뉴 넷·단면 상자: Esc·항목 누름·연 버튼 다시 누름·바깥 칸·초점 받지 않는 곳 누름·Tab·다른 메뉴에 밀림·창 폭 바뀜', async () => {
    const bad: string[] = [];
    const ws = wraps();
    if (ws.length !== 5) bad.push(`펼침 칸 ${ws.length}(설정·표준 뷰·보기 설정·그리기·단면 상자 다섯이어야 — 새 칸이면 표에)`);
    const h1 = document.querySelector<HTMLElement>('.titlebar h1')!;
    for (const w of ws) {
      const b = btnOf(w);
      const pop = popOf(w);
      const name = b.getAttribute('aria-label') ?? '?';
      const isMenu = pop.matches('.menu');
      openBy(b);
      if (pop.hidden || !pop.contains(document.activeElement)) bad.push(`${name}: 열어도 안 칸에 초점이 가지 않음(시험 틀)`);
      await closeBy(bad, `${name} Esc`, () => key('Escape'), { to: b, opener: b });
      if (isMenu) {
        openBy(b);
        await closeBy(bad, `${name} 항목 누름(Enter)`, () => (document.activeElement as HTMLElement).click(), { to: b, opener: b });
      }
      openBy(b);
      await closeBy(bad, `${name} 연 버튼 다시 누름(누름에 초점을 주지 않는 브라우저)`, () => b.click(), { to: b, opener: b });
      openBy(b);
      await closeBy(bad, `${name} 바깥 칸(3D 보기)으로 초점`, () => userFocus(canvas()), { to: canvas(), opener: b, keep: true });
      openBy(b);
      await closeBy(bad, `${name} 초점 받지 않는 곳 누름`, () => h1.dispatchEvent(new Event('pointerdown', { bubbles: true })), { to: null, opener: b, keep: true });
      if (!pop.hidden) bad.push(`${name}: 초점 받지 않는 곳을 눌러도 열린 채`);
      shutMenus();
      if (isMenu) {
        openBy(b);
        await closeBy(bad, `${name} Tab(151차 — 다음 칸은 브라우저가)`, () => key('Tab'), { to: null, opener: b, keep: true });
        shutMenus();
      }
      // 창 폭 바뀜(153차): 연 버튼이 이 폭에도 보이면 그 버튼, 이 폭에서 숨으면(좁은 화면 전용 「보기 설정」) 3D 보기
      openBy(b);
      const gone = !!b.closest('.toolbar .narrow-only');
      await closeBy(bad, `${name} 창 폭 바뀜`, () => media.filter((m) => m.q.includes('max-height: 499.98px')).forEach((m) => m.f()), { to: gone ? canvas() : b, opener: b });
    }
    // 다른 메뉴에 밀림: 설정 메뉴를 연 채 표준 뷰 버튼을 누름(누를 때 그 버튼이 초점 — 크롬 꼴)
    const [a, c] = [ws[0]!, ws[1]!];
    openBy(btnOf(a));
    const from = calls.length;
    openBy(btnOf(c));
    if (!popOf(a).hidden || btnOf(a).getAttribute('aria-expanded') !== 'false') bad.push('다른 메뉴를 열어도 앞 메뉴가 닫히지 않음(④)');
    if (calls.slice(from).some((x) => x.el === btnOf(a))) bad.push('다른 메뉴를 열 때 앞 메뉴 버튼으로 초점을 빼앗음(③)');
    if (!popOf(c).contains(focused())) bad.push(`다른 메뉴를 연 뒤 초점 ${who(focused())}(새 메뉴 안이어야)`);
    key('Escape');
    bad.push(...uncaught.splice(0));
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('키보드 단축키 창: Esc·닫기·바깥 누름 → 연 자리, 설정 메뉴 항목으로 연 창 → 설정 버튼, 열린 동안 연 칸이 떼어짐 → 패널 지금 탭(207차)', async () => {
    const bad: string[] = [];
    userFocus(canvas());
    await openKeys();
    await closeBy(bad, '단축키 창 Esc', () => key('Escape'), { to: canvas() });
    userFocus(canvas());
    await openKeys();
    await closeBy(bad, '단축키 창 닫기 버튼', () => document.querySelector<HTMLButtonElement>('.sc-close')!.click(), { to: canvas() });
    userFocus(canvas());
    await openKeys();
    const out = new Event('pointerdown', { bubbles: true });
    Object.defineProperty(out, 'pointerType', { value: 'mouse' });
    await closeBy(bad, '단축키 창 바깥 누름(마우스)', () => document.querySelector('.sc-back')!.dispatchEvent(out), { to: canvas() });
    // 설정 메뉴 「키보드 단축키」(안의 동작): 누르면 메뉴가 닫혀 설정 버튼 — 창이 뜬 뒤 닫으면 다시 설정 버튼
    const settings = btnOf(wraps()[0]!);
    openBy(settings);
    const item = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((x) => x.textContent?.startsWith('키보드 단축키'));
    if (!item) bad.push('설정 메뉴에 「키보드 단축키」 항목 없음(시험 틀)');
    else {
      userFocus(item);
      await closeBy(bad, '설정 메뉴 「키보드 단축키」 누름', () => item.click(), { to: settings, opener: settings });
      await vi.waitUntil(() => !!document.querySelector('.sc-box'), { timeout: 2000, interval: 5 });
      await closeBy(bad, '설정 메뉴로 연 단축키 창 Esc', () => key('Escape'), { to: settings });
    }
    // 연 칸이 열린 동안 다시 그려 떼어짐 → 패널 지금 탭 버튼(207차 남는 칸)
    app.togglePanel(true);
    document.querySelector<HTMLButtonElement>('.panel-tab[data-tab="tools"]')!.click();
    const inBody = document.querySelector<HTMLButtonElement>('.panel-body button:not(:disabled)');
    if (!inBody) bad.push('공구 탭 몸통에 버튼 없음(시험 틀)');
    else {
      userFocus(inBody);
      await openKeys();
      (app as unknown as { panel: { refresh(): void } }).panel.refresh();
      if (inBody.isConnected) bad.push('패널을 다시 그려도 연 칸이 그대로(시험 틀)');
      await closeBy(bad, '단축키 창 Esc — 연 칸이 다시 그림으로 떼어짐', () => key('Escape'), { to: () => document.querySelector('.panel-tab.active') });
    }
    bad.push(...uncaught.splice(0));
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('패널 ✕·측정 띠 ✕·재생 띠 ✕ → 막대의 연 버튼(154·177차 toOpener), 찾기 칸 Esc → 코드 목록', async () => {
    const bad: string[] = [];
    app.togglePanel(true);
    const pclose = document.querySelector<HTMLButtonElement>('.panel button[aria-label="패널 닫기"]')!;
    userFocus(pclose);
    await closeBy(bad, '패널 ✕', () => pclose.click(), { to: tool('패널') });
    app.toggleMeasure(true);
    await vi.waitUntil(() => app.state().measuring, { timeout: 2000, interval: 5 }).catch(() => bad.push('측정이 켜지지 않음(시험 틀)'));
    const mclose = document.querySelector<HTMLButtonElement>('.measure-bar button[aria-label="측정 끝내기"]')!;
    userFocus(mclose);
    await closeBy(bad, '측정 띠 ✕', () => mclose.click(), { to: tool('측정') });
    // 재생 띠: 패널이 닫혔고 재생 자리가 있으면 뜬다
    app.togglePanel(false);
    window.opencadApp!.seek(1);
    const strip = document.querySelector<HTMLElement>('.play-strip')!;
    if (strip.hidden) bad.push('재생 띠가 뜨지 않음(시험 틀)');
    const sclose = strip.querySelector<HTMLButtonElement>('button[aria-label^="재생 끝내기"]')!;
    userFocus(sclose);
    await closeBy(bad, '재생 띠 ✕', () => sclose.click(), { to: tool('재생') });
    // 찾기 칸(늘 보이는 칸 — Esc는 찾기를 비우고 찾은 내용인 코드 목록으로): 코드 목록에서 열면 그 자리, 3D 보기에서 열어도 코드 목록(표 — 둠)
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('code');
    const list = (): HTMLElement | null => document.querySelector<HTMLElement>('.panel-body .code-list');
    const input = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>('.code-search input');
    for (const [where, from] of [
      ['코드 목록', list],
      ['3D 보기', canvas],
    ] as const) {
      const at = from();
      if (at) userFocus(at);
      app.openFind();
      if (document.activeElement !== input()) bad.push(`찾기 칸에 초점이 가지 않음(${where} — 시험 틀)`);
      await closeBy(bad, `찾기 칸 Esc(${where}에서 엶)`, () => key('Escape', input()!), { to: list });
    }
    bad.push(...uncaught.splice(0));
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('읽는 중 덮개 Esc·「취소」 → 연 자리(180·182차), 알림 ✕ → 남은 알림의 같은 자리·없으면 3D 보기(208·209차), 판단 띠 ✕·다시 읽는 동작 → 3D 보기(176차)', async () => {
    const bad: string[] = [];
    const cancel = document.querySelector<HTMLButtonElement>('.busy-cancel')!;
    for (const [how, run] of [
      ['Esc', () => key('Escape')],
      ['「취소」', () => cancel.click()],
    ] as const) {
      userFocus(canvas());
      fake.hold.on = true;
      void window.opencadApp!.open('held343.nc', 'G0 X1 Y1\nG1 X5 F100\nM30\n');
      await vi.waitUntil(() => app.state().busy, { timeout: 2000, interval: 5 }).catch(() => bad.push('덮개가 뜨지 않음(시험 틀)'));
      if (document.activeElement !== cancel) bad.push(`덮개가 떠도 초점이 「취소」가 아님 — ${who(document.activeElement)}(시험 틀)`);
      await closeBy(bad, `덮개 ${how}`, run, { to: canvas() });
    }
    fake.hold.on = false;
    // 알림: 읽지 못한 열기 둘(문서가 열려 있어 알림 상자로) — 맨 앞 알림의 ✕를 차례로 누른다
    userFocus(canvas());
    await window.opencadApp!.open('empty-a343.nc', '');
    await window.opencadApp!.open('empty-b343.nc', '');
    const toasts = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.toasts > .toast')];
    if (toasts().length < 2) bad.push(`알림 ${toasts().length}개(둘 이상이어야 — 시험 틀)`);
    for (let n = toasts().length; n > 0; n--) {
      const [first, ...rest] = toasts();
      const x = first!.querySelector<HTMLButtonElement>('.toast-x')!;
      userFocus(x);
      await closeBy(bad, `알림 ✕(남은 알림 ${rest.length})`, () => x.click(), { to: rest[0]?.querySelector('.toast-x') ?? canvas() });
    }
    // 판단 띠: 소수점 없는 큰 좌표(최소 단위로 읽기 동작이 있는 줄 하나)
    const INT = 'G21 G90\nG0 X10000 Y10000\nG1 X20000 Y10000 F300\nG1 X20000 Y20000\nG1 X10000 Y20000\nM30\n';
    const row = (): HTMLElement | null => document.querySelector<HTMLElement>('.notice-bar [data-notice="integer-units"]');
    for (const [how, sel] of [
      ['✕(마지막 줄)', 'button.icon'],
      ['동작 「최소 단위로 읽기」(다시 읽기 — 줄이 사라짐)', 'button.mb-btn:not(.icon)'],
    ] as const) {
      if (!(await window.opencadApp!.open(`int343-${sel.length}.nc`, INT))) bad.push(`판단 띠 시험 파일이 열리지 않음(${how})`);
      const b = row()?.querySelector<HTMLButtonElement>(sel);
      if (!b) {
        bad.push(`「소수점 없는 큰 좌표」 띠·버튼이 없음(${how} — 시험 틀)`);
        continue;
      }
      userFocus(b);
      await closeBy(bad, `판단 띠 ${how}`, () => b.click(), { to: canvas() }, () => !app.state().busy && !row());
    }
    bad.push(...uncaught.splice(0));
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

// ───────────────────────── 정적: preventScroll 없는 focus() 자리 ─────────────────────────
const APP_SRC: readonly (readonly [string, string])[] = readdirSync(join(ROOT, 'src/app'))
  .filter((n) => n.endsWith('.ts'))
  .sort()
  .map((n) => [n, read(`src/app/${n}`)] as const);
/** preventScroll 없이 부르는 focus() 줄(「파일: 줄」)과 까닭 — 여는 자리·옮기는 자리(굴리는 칸 안이면 보이게 굴려야 한다). 닫고 돌려주는 자리는 표에 넣지 않는다 */
const PLAIN: Readonly<Record<string, string>> = {
  'app.ts: el?.focus();': '309차 「본문으로 건너뛰기」 — 쪽 맨 앞 링크에서 본문 첫 칸으로',
  'app.ts: (checked ?? items[0])?.focus();': '메뉴를 열 때 고른 항목으로(굴리는 메뉴 목록 안)',
  'app.ts: shown[j]?.focus();': '메뉴 안 ↑↓·Home·End(굴리는 메뉴 목록 안)',
  "app.ts: (axes.find((a) => a.el.getAttribute('aria-pressed') === 'true') ?? axes[0])!.el.focus();": '단면 상자를 열 때 눌린 축 버튼으로',
  "app.ts: (next?.querySelector<HTMLElement>(sel) ?? this.startEl.querySelector<HTMLElement>('.dropzone'))?.focus();": '최근 문서 줄을 지운 뒤 같은 자리 다음 줄(굴리는 목록 안)',
  "app.ts: this.startEl.querySelector<HTMLElement>('.dropzone')?.focus();": '최근 문서를 모두 지운 뒤 시작 화면 열기 칸',
  'panel.ts: tabs[j]!.focus();': '패널 탭 ←→·Home·End(굴리는 탭 줄 안)',
  'panel.ts: if (had && b.disabled) (b.previousElementSibling as HTMLElement | null)?.focus();': '209차 막힌 「여기까지 그리기」 → 같은 줄 앞 칸(패널 몸통 안)',
  'panel.ts: this.findInput.focus();': '찾기 칸 열기(Ctrl/⌘+F)',
  'shortcuts.ts: (document.activeElement === shut ? body : shut).focus();': '단축키 창 안 Tab 돌기(굴리는 몸통 안)',
  'shortcuts.ts: shut.focus();': '단축키 창 열기 — 닫기 버튼(forced-colors259가 이 줄을 봄)',
  // 유입 ④-1: 주소로 열기 상자 둘(url-dialog.ts) — 열기·상자 안 돌기·받지 않는 주소면 칸으로(모두 상자 안, 굴리는 본문이면 보이게)
  'url-dialog.ts: o.first.focus();': '주소로 열기 상자 열기 — 「열기」 단추(다른 사이트 확인)·주소 칸',
  'url-dialog.ts: list[(at < 0 ? 0 : at + (e.shiftKey ? list.length - 1 : 1)) % list.length]!.focus();': '주소로 열기 상자 안 Tab 돌기(굴리는 본문 안)',
  // 646차: 가공을 더하면 그 가공의 첫 칸으로(굴리는 상자 안이라 보이게)
  "craft-turn-ui.ts: root.children[parts.length + (twice() ? 1 : 0)]?.querySelector<HTMLElement>('input')?.focus();": '더한 가공의 첫 칸으로(647차 — 선반, 652차 — 둘째 물림의 것도)',
  "craft-ui.ts: cardAt(of, parts.length)?.querySelector<HTMLElement>('input')?.focus();": '더한 가공의 첫 칸으로(654차 — 둘째 물림의 것도)',
  'url-dialog.ts: input.focus();': '받지 않는 주소 — 고칠 주소 칸으로(칸 밑 오류 글과 함께)',
};

describe('343차 정적 — 닫고 돌려주는 focus()는 preventScroll', () => {
  it('src/app에서 preventScroll 없이 부르는 focus() 줄은 표(열기·화살표·굴림 목록 안 다음 칸)뿐 — 새 자리는 돌려주기면 { preventScroll: true }, 여는 자리면 까닭과 함께 표에', () => {
    const got: string[] = [];
    for (const [f, text] of APP_SRC) for (const l of text.split('\n')) if (!/^\s*(\/\/|\*|\/\*)/.test(l) && /\.focus\(/.test(l) && !/preventScroll/.test(l)) got.push(`${f}: ${l.trim()}`);
    const want = Object.keys(PLAIN).sort();
    got.sort();
    const extra = got.filter((g) => !(g in PLAIN));
    const gone = want.filter((w) => !got.includes(w));
    expect([extra, gone], `표 밖 ${extra.length}:\n${extra.join('\n')}\n표에만 ${gone.length}:\n${gone.join('\n')}`).toEqual([[], []]);
  });
});
