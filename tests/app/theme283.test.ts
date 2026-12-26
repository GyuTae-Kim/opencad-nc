// @vitest-environment jsdom
/**
 * 283차: 테마(밝음·어두움·고대비)가 앱을 연 채 바뀔 때 견딤 — 사용자는 앱을 연 채 운영 체제 테마를 바꾸거나(해 질 녘 자동 어두움 — prefers-color-scheme change,
 * Windows 고대비 — forced-colors change), 앱 안에서 고르거나(설정 메뉴), 다른 탭에서 바꾼다(storage 사건).
 * 감사 표는 .runtime/r283/progress.md 표 1A와 같은 번호(C 자리·M (마) 경우, F 고침).
 * - (가) 바뀐 뒤 캔버스 몫(3D 보기 배경·격자·강조·덧그림 — 코어가 받은 테마로)이 새 테마: 앱이 바뀜마다 viewer.setTheme을 한 번 넘기고, 뷰어를 나중에 만들면 지금 테마로,
 *   PNG 저장(코어 toBlob)은 그때 뷰어 테마로 그린다. data-theme·meta theme-color도 바뀐다.
 * - (나) 열린 메뉴·알림·깎기 탭·초점은 테마 바뀜에 그대로이고, 문서 안 인라인 색은 공구 견본 말고 없다(나머지는 CSS 변수라 저절로 바뀜).
 * - (다) 고대비·대비 질의(forced-colors·prefers-contrast)는 앱 JS가 읽어 쥐지 않는다(CSS 미디어가 바로 — 259차 덩이), 바뀌어도 켬 표시(aria-pressed)가 그대로.
 * - (라) 바뀜 한 번에 setTheme 한 번 — 장면 다시 올리기·깎기 다시 계산(워커 보냄)·저장소 쓰기 0(앱 안 고름만 한 번 씀), 문서를 세 번 다시 열어도 질의 듣개가 늘지 않음.
 * - (마) 고르지 않았으면 시스템을 따르고, 이 탭에서 고르면 시스템이 덮지 않고, 다른 탭이 고르면 그것을 따른다(F1 — 전에는 따르지 않은 채 시스템도 무시해 뒤집혔다),
 *   다른 탭의 이상한 값은 버린다.
 * 뷰어 코어는 가짜(setTheme·toBlob을 적고 나머지 함수는 이름만 적는 null), 해석은 워커와 같은 길(parseForView), 깎기 워커는 보낸 수만 세는 가짜,
 * 깎기 탭 시계는 useSimTimers(ci-guard 18번), 기다림은 마감 시간 안 조건(13번), 가짜 matchMedia·감시·임시 주소는 시험마다와 파일 끝에 되돌린다(19번).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

const fake = vi.hoisted(() => {
  /** 뷰어에 넘긴 테마·만들 때 받은 테마·이름만 적는 함수 부름·PNG를 그린 때의 테마 */
  const seen = { themes: [] as unknown[], made: [] as unknown[], calls: [] as string[], png: [] as unknown[], posts: 0 };
  class FakeViewer {
    static last: FakeViewer | null = null;
    readonly canvas: HTMLCanvasElement;
    theme: unknown;
    measureMode = false;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    measureHoverSnap = null;
    measureHoverLock = null;
    measureInferenceLock = null;
    measureLabelRect = null;
    keyboardCursor = null;
    viewCubeRect = null;
    gridVisible = true;
    viewCubeVisible = true;
    axesVisible = true;
    constructor(host: HTMLElement, opts?: { theme?: unknown }) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      this.theme = opts?.theme;
      seen.made.push(opts?.theme);
      const me = new Proxy(this, {
        get: (t, p, r) =>
          p in t
            ? Reflect.get(t, p, r)
            : () => {
                seen.calls.push(String(p));
                return null;
              },
      });
      FakeViewer.last = me;
      return me;
    }
    setTheme(t: unknown): void {
      this.theme = t;
      // 이 파일 앞 시험들의 앱도 창 storage 듣개를 쥔 채 남아 다른 탭 사건에 저마다 setTheme을 부른다 — 셈은 가장 나중 뷰어(그 시험의 앱) 것만(시험 틀)
      if (this === FakeViewer.last) seen.themes.push(t);
    }
    setGridVisible(on: boolean): void {
      this.gridVisible = on;
    }
    setViewCubeVisible(on: boolean): void {
      this.viewCubeVisible = on;
    }
    setAxesVisible(on: boolean): void {
      this.axesVisible = on;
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
    toBlob(_type?: unknown): Promise<Blob> {
      seen.png.push(this.theme);
      return Promise.resolve(new Blob(['png'], { type: 'image/png' }));
    }
  }
  return { FakeViewer, seen };
});

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress?: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object, undefined, extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })));
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { toast } from '../../src/app/dom';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { THEME_KEY } from '../../src/app/theme';
import { NC_SAMPLE_NAME } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const SCHEME = '(prefers-color-scheme: dark)';

// ───────────────────────── 가짜 matchMedia — 질의마다 matches·듣개(바꾸면 단 듣개를 부른다) ─────────────────────────
const media = new Map<string, { matches: boolean; on: Set<() => void>; added: number }>();
function mq(q: string): { matches: boolean; on: Set<() => void>; added: number } {
  let m = media.get(q);
  if (!m) media.set(q, (m = { matches: false, on: new Set(), added: 0 }));
  return m;
}
/** 운영 체제·브라우저가 그 질의를 바꿈(change 사건) */
function flip(q: string, on: boolean): void {
  const m = mq(q);
  m.matches = on;
  for (const f of [...m.on]) f();
}
const systemDark = (on: boolean): void => flip(SCHEME, on);
/** 질의마다 단 듣개 수(0인 것은 뺌) */
const listeners = (): Record<string, number> => Object.fromEntries([...media].filter(([, m]) => m.on.size).map(([q, m]) => [q, m.on.size]));
const added = (): number => [...media.values()].reduce((s, m) => s + m.added, 0);

// ───────────────────────── 앱과 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
let writes: MockInstance<Storage['setItem']>;
const URL_START = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
};
function restoreObjectUrls(): void {
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = URL_START[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
}

function makeApp(): NcViewerApp {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
/** 다른 탭이 테마 열쇠를 씀(저장소 + storage 사건) — 이 탭이 그 사건을 받는 동안 쓴 수를 돌려준다 */
function otherTab(v: string): number {
  const oldValue = localStorage.getItem(THEME_KEY);
  localStorage.setItem(THEME_KEY, v);
  const n = writes.mock.calls.length;
  window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, oldValue, newValue: v, storageArea: localStorage }));
  return writes.mock.calls.length - n;
}
const themeOf = (app: NcViewerApp): string => app.state().theme;
const menuItem = (start: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')].find((b) => b.textContent?.startsWith(start))!;
/** 문서 안 인라인 색(공구 견본 뺌) */
const inlineColors = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('[style]')]
    .filter((el) => !el.classList.contains('swatch') && /(^|;)\s*(color|background(-color)?|border-color|fill|stroke)\s*:/i.test(el.getAttribute('style') ?? ''))
    .map((el) => `${el.className || el.tagName}: ${el.getAttribute('style')}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  await import('../../src/app/payload');
  await import('../../src/view/sample');
  await loadPanelInfo();
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
beforeEach(() => {
  media.clear();
  vi.stubGlobal('matchMedia', (q: string) => {
    const m = mq(q);
    return {
      media: q,
      get matches() {
        return m.matches;
      },
      addEventListener: (_t: string, f: () => void) => {
        m.added++;
        m.on.add(f);
      },
      removeEventListener: (_t: string, f: () => void) => void m.on.delete(f),
    };
  });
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
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(): void {
        fake.seen.posts++;
      }
      terminate(): void {}
    },
  );
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => `blob:${location.origin}/283` });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
  writes = vi.spyOn(Storage.prototype, 'setItem');
  for (const k of ['themes', 'made', 'calls', 'png'] as const) fake.seen[k].length = 0;
  fake.seen.posts = 0;
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreObjectUrls();
  media.clear();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝: 감시·스텁(가짜 matchMedia·워커)·임시 주소·오류 듣개를 되돌린다(ci-guard 19번 — 앱 시계는 setupFiles·useSimTimers가 비운다)
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreObjectUrls();
  media.clear();
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});

describe('(가)(나)(라) 문서·메뉴·알림·깎기 탭이 열린 채 시스템 테마가 바뀜', () => {
  it('C2·C6·C10: 바뀜 한 번에 setTheme 한 번(새 테마)·data-theme·meta가 새 테마, 장면 올리기·깎기 보냄·저장소 쓰기 0, 열린 것·초점 그대로, PNG는 새 테마로', async () => {
    const app = makeApp();
    const bad: string[] = [];
    expect(await app.openSample()).toBe(true);
    window.opencadApp!.setPanelTab('sim');
    await app.setSim(true);
    // 설정 메뉴를 열고 첫 항목에 초점, 알림 하나
    const settings = document.querySelector<HTMLButtonElement>('.theme-btn')!;
    settings.click();
    const first = menuItem('밝은 / 어두운');
    first.focus();
    toast('테마 시험 알림', 'info', 60_000);
    const before = { theme: themeOf(app), toasts: document.querySelectorAll('.toast').length, sim: app.state().sim?.on, tab: app.state().panelTab };
    if (before.theme !== 'light' || !before.sim || before.tab !== 'sim' || settings.getAttribute('aria-expanded') !== 'true' || document.activeElement !== first)
      bad.push(`시험 틀 · 시작 상태 ${JSON.stringify(before)}·메뉴 ${settings.getAttribute('aria-expanded')}·초점 ${document.activeElement === first}`);

    for (const [dark, want] of [
      [true, 'dark'],
      [false, 'light'],
    ] as const) {
      fake.seen.themes.length = 0;
      fake.seen.calls.length = 0;
      fake.seen.posts = 0;
      const w0 = writes.mock.calls.length;
      systemDark(dark);
      const syncThemes = [...fake.seen.themes];
      await tick();
      const tag = `시스템 ${want}`;
      if (themeOf(app) !== want || document.documentElement.dataset.theme !== want) bad.push(`${tag} · 앱 테마 ${themeOf(app)}·data-theme ${document.documentElement.dataset.theme}`);
      const meta = document.querySelector('meta[name="theme-color"]')?.getAttribute('content');
      if (meta !== undefined && meta !== (want === 'light' ? '#e2e5ea' : '#232830')) bad.push(`${tag} · meta theme-color ${meta}`);
      if (JSON.stringify(syncThemes) !== JSON.stringify([want]) || JSON.stringify(fake.seen.themes) !== JSON.stringify([want]))
        bad.push(`${tag} · 뷰어에 넘긴 테마 ${JSON.stringify(fake.seen.themes)}(바뀜 한 번에 [${want}] 하나여야 — (가)·(라))`);
      const heavy = fake.seen.calls.filter((c) => /^(setScene|clear|fit|setCamera|setSection)/.test(c));
      if (heavy.length || fake.seen.posts) bad.push(`${tag} · 무거운 일 — 뷰어 ${heavy.join('·')}·깎기 워커 보냄 ${fake.seen.posts}`);
      if (writes.mock.calls.length !== w0) bad.push(`${tag} · 저장소 쓰기 ${writes.mock.calls.slice(w0).map((c) => c[0]).join('·')}`);
      if (settings.getAttribute('aria-expanded') !== 'true' || document.querySelector<HTMLElement>('.menu[role="menu"]:not([hidden])') === null) bad.push(`${tag} · 열린 설정 메뉴가 닫힘`);
      if (document.activeElement !== first) bad.push(`${tag} · 초점이 옮겨짐(${(document.activeElement as HTMLElement | null)?.textContent})`);
      if (document.querySelectorAll('.toast').length !== before.toasts) bad.push(`${tag} · 알림 수 ${document.querySelectorAll('.toast').length}(${before.toasts})`);
      if (!app.state().sim?.on || app.state().panelTab !== 'sim') bad.push(`${tag} · 깎기 탭 ${app.state().panelTab}·깎기 ${app.state().sim?.on}`);
      const inl = inlineColors();
      if (inl.length) bad.push(`${tag} · 인라인 색 ${inl.join(' | ')}`);
      // PNG 저장은 그때 뷰어 테마로(코어 toBlob)
      fake.seen.png.length = 0;
      await (app as unknown as { savePng(): Promise<void> }).savePng();
      if (JSON.stringify(fake.seen.png) !== JSON.stringify([want])) bad.push(`${tag} · PNG를 그린 테마 ${JSON.stringify(fake.seen.png)}`);
      // PNG 저장 알림(「지금 화면을 PNG로 저장했습니다.」)이 하나 늘었다 — 다음 바뀜의 알림 수 기준(시험 틀)
      before.toasts = document.querySelectorAll('.toast').length;
    }
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
    await app.setSim(false);
  });

  it('C3: 문서를 열기 전(뷰어 없음)에 테마가 바뀌면 뷰어를 만들 때 지금 테마를 받는다 · 앱 안 고름은 저장소 한 번·setTheme 한 번', async () => {
    const app = makeApp();
    const bad: string[] = [];
    systemDark(true);
    expect(await app.openSample()).toBe(true);
    if (JSON.stringify(fake.seen.made) !== JSON.stringify(['dark']) || fake.seen.themes.at(-1) !== 'dark') bad.push(`뷰어 만들 때 ${JSON.stringify(fake.seen.made)}·넘긴 테마 ${JSON.stringify(fake.seen.themes)}`);
    // 앱 안에서 고름(설정 메뉴 「밝은 / 어두운 테마로 바꾸기」)
    document.querySelector<HTMLButtonElement>('.theme-btn')!.click();
    fake.seen.themes.length = 0;
    const w0 = writes.mock.calls.length;
    menuItem('밝은 / 어두운').click();
    const w = writes.mock.calls.slice(w0).map((c) => `${c[0]}=${c[1]}`);
    if (themeOf(app) !== 'light' || JSON.stringify(fake.seen.themes) !== JSON.stringify(['light']) || JSON.stringify(w) !== JSON.stringify([`${THEME_KEY}=light`]))
      bad.push(`앱 안 고름 · 테마 ${themeOf(app)}·넘긴 테마 ${JSON.stringify(fake.seen.themes)}·쓰기 ${w.join(' ')}`);
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('C4·C13·(라): 문서를 세 번 다시 열어도 질의 듣개가 늘지 않고(질의마다 하나), 시스템 바뀜 세 번에 setTheme 세 번', async () => {
    const app = makeApp();
    const bad: string[] = [];
    expect(await app.openSample()).toBe(true);
    const first = listeners();
    const added1 = added();
    for (let i = 0; i < 3; i++) {
      expect(await app.openSample()).toBe(true);
      expect(await until(() => app.state().docName === NC_SAMPLE_NAME && !app.state().busy)).toBe(true);
    }
    const after = listeners();
    if (JSON.stringify(after) !== JSON.stringify(first) || added() !== added1) bad.push(`다시 열기 세 번 뒤 듣개 ${JSON.stringify(after)}(처음 ${JSON.stringify(first)})·단 수 ${added()}(${added1})`);
    if (after[SCHEME] !== 1) bad.push(`시스템 테마 듣개 ${after[SCHEME] ?? 0}개(하나여야)`);
    fake.seen.themes.length = 0;
    systemDark(true);
    systemDark(false);
    systemDark(true);
    if (JSON.stringify(fake.seen.themes) !== JSON.stringify(['dark', 'light', 'dark'])) bad.push(`시스템 바뀜 세 번에 넘긴 테마 ${JSON.stringify(fake.seen.themes)}`);
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('C11 (다): 고대비·대비 질의가 바뀌어도 앱은 듣지 않고(CSS 미디어 몫) 켬 표시(aria-pressed)·테마 그대로', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    const pressed = (): string => [...document.querySelectorAll('[aria-pressed]')].map((b) => `${b.getAttribute('aria-label')}=${b.getAttribute('aria-pressed')}`).join(' ');
    const p0 = pressed();
    fake.seen.themes.length = 0;
    flip('(forced-colors: active)', true);
    flip('(prefers-contrast: more)', true);
    await tick();
    const l = listeners();
    expect({ forced: l['(forced-colors: active)'] ?? 0, contrast: l['(prefers-contrast: more)'] ?? 0, pressed: pressed() === p0 && p0 !== '', theme: themeOf(app), sent: fake.seen.themes, uncaught }).toEqual({
      forced: 0,
      contrast: 0,
      pressed: true,
      theme: 'light',
      sent: [],
      uncaught: [],
    });
    flip('(forced-colors: active)', false);
    flip('(prefers-contrast: more)', false);
  });
});

describe('(마) 고른 테마·시스템 테마·다른 탭', () => {
  it('M1·M4·M5: 고르지 않으면 시스템을 따르고, 다른 탭이 고르면 그것을 따르며(그 뒤 시스템이 덮지 않음, 쓰기 0), 이상한 값은 버린다', async () => {
    const app = makeApp();
    const bad: string[] = [];
    expect(await app.openSample()).toBe(true);
    systemDark(true);
    const m1a = themeOf(app);
    systemDark(false);
    const m1b = themeOf(app);
    if (m1a !== 'dark' || m1b !== 'light') bad.push(`M1 고르지 않음 · 시스템 어두움 → ${m1a}·밝음 → ${m1b}`);
    // M4 다른 탭이 어두움을 고름(이 탭은 시스템 밝음을 따르던 중)
    fake.seen.themes.length = 0;
    const w = otherTab('dark');
    const m4a = themeOf(app);
    if (m4a !== 'dark' || document.documentElement.dataset.theme !== 'dark' || JSON.stringify(fake.seen.themes) !== JSON.stringify(['dark']))
      bad.push(`M4 다른 탭이 어두움을 고름 · 이 탭 ${m4a}·data-theme ${document.documentElement.dataset.theme}·뷰어 ${JSON.stringify(fake.seen.themes)}(어두움 한 번이어야 — 새로 고친 뒤와 같게)`);
    if (w) bad.push(`M4 · 사건을 받으며 저장소 쓰기 ${w}`);
    systemDark(true);
    systemDark(false);
    if (themeOf(app) !== 'dark') bad.push(`M4 · 그 뒤 시스템 어두움·밝음 → ${themeOf(app)}(고른 어두움이어야 — 시스템도 고른 것도 아닌 채 남음)`);
    // M5 다른 탭이 이상한 값 — 버리고 지금 테마 그대로
    otherTab('purple');
    if (themeOf(app) !== 'dark') bad.push(`M5 이상한 값 · ${themeOf(app)}`);
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('M2·M6: 이 탭에서 고르면 시스템 바뀜이 덮지 않고, 그 뒤 다른 탭이 다른 테마를 고르면 나중 고름을 따른다', async () => {
    const app = makeApp();
    const bad: string[] = [];
    expect(await app.openSample()).toBe(true);
    document.querySelector<HTMLButtonElement>('.theme-btn')!.click();
    menuItem('밝은 / 어두운').click();
    systemDark(true);
    systemDark(false);
    if (themeOf(app) !== 'dark' || localStorage.getItem(THEME_KEY) !== 'dark') bad.push(`M2 이 탭에서 어두움 고름 · 시스템 바뀜 뒤 ${themeOf(app)}·저장 ${localStorage.getItem(THEME_KEY)}`);
    const w = otherTab('light');
    systemDark(true);
    if (themeOf(app) !== 'light' || document.documentElement.dataset.theme !== 'light' || w) bad.push(`M6 다른 탭이 밝음을 고름 · 이 탭 ${themeOf(app)}·data-theme ${document.documentElement.dataset.theme}·쓰기 ${w}(밝음·0이어야)`);
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

describe('정적 글 — 테마 바뀜 길 한 곳·쥔 색 0', () => {
  it('뷰어에 테마를 넘기는 곳 applyThemeUi 하나, 시스템 테마 듣개 하나, storage 듣개가 테마 열쇠를 읽음, 앱 JS가 고대비·대비 질의·계산된 색을 쥐지 않음, 인라인 색은 공구·견주기 견본뿐', () => {
    const bad: string[] = [];
    const app = read('src/app/app.ts');
    if ((app.match(/viewer\?\.setTheme\(/g) ?? []).length !== 1) bad.push('app.ts viewer?.setTheme( 부르는 곳이 하나가 아님');
    if ((app.match(/matchMedia\('\(prefers-color-scheme: dark\)'\)\.addEventListener/g) ?? []).length !== 1) bad.push('app.ts 시스템 테마 듣개가 하나가 아님');
    const storage = app.slice(app.indexOf("window.addEventListener('storage'"), app.indexOf("window.addEventListener('storage'") + 600);
    if (!/THEME_KEY/.test(storage)) bad.push('app.ts storage 듣개가 테마 열쇠를 읽지 않음(F1 — 다른 탭이 고른 테마)');
    const files = [
      ...readdirSync(join(ROOT, 'src/app')).filter((f) => f.endsWith('.ts')).map((f) => `src/app/${f}`),
      ...readdirSync(join(ROOT, 'src/view')).filter((f) => f.endsWith('.ts')).map((f) => `src/view/${f}`),
    ];
    for (const f of files) {
      const src = read(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      if (/forced-colors|prefers-contrast/.test(src)) bad.push(`${f} 고대비·대비 질의를 읽음`);
      for (const m of src.matchAll(/getPropertyValue\('(--[\w-]+)'\)/g)) if (!['--sheet-h', '--panel-w'].includes(m[1]!)) bad.push(`${f} CSS 변수 ${m[1]}를 읽어 쥠`);
      if (/getComputedStyle\([^)]*\)\.(color|backgroundColor|borderColor|fill|stroke)\b/.test(src)) bad.push(`${f} 계산된 색을 읽어 쥠`);
      if (/\.style\.(color|background|backgroundColor|borderColor)\s*=/.test(src)) bad.push(`${f} 인라인 색을 씀`);
      const inl = (src.match(/style: `[^`]*(background|color)/g) ?? []).length;
      // 575차: compare-ui.ts 하나 = 빠진 길·더해진 길 견본(3D 보기의 두 길과 같은 색 — 테마와 무관). 590차: shape-ui.ts 하나 = 더 깎은·덜 깎은 부피의 견본(3D에 칠한 색)
      // 632차: sim.ts 하나 = 길에 칠한 색의 눈금(3D와 같은 색)
      if (inl !== (f === 'src/app/panel-info.ts' || f === 'src/app/compare-ui.ts' || f === 'src/app/shape-ui.ts' || f === 'src/app/sim.ts' ? 1 : 0)) bad.push(`${f} h() 인라인 색 ${inl}곳`);
    }
    const css = read('src/app/styles.css');
    if (/prefers-color-scheme/.test(css)) bad.push('styles.css가 prefers-color-scheme 미디어를 씀(테마는 data-theme 하나로)');
    const forced = css.slice(css.indexOf('@media (forced-colors: active)'));
    if (!/\.swatch[\s\S]*?forced-color-adjust:\s*none/.test(forced)) bad.push('styles.css 고대비 덩이에 공구 견본 forced-color-adjust: none 없음');
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
