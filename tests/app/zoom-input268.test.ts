// @vitest-environment jsdom
/**
 * 268차: 확대 입력 견딤 — 사용자는 글자·화면을 키우려고 브라우저 확대(Ctrl/⌘ + 휠·Ctrl/⌘ + + - = 0·트랙패드 두 손가락 벌리기(ctrlKey가 붙은 wheel)·
 * 휴대폰 두 손가락 벌리기)를 쓴다. 앱이 이것을 막으면 WCAG 1.4.4·1.4.10을 어긴다.
 * (가) 시작 화면·문서 화면의 창·문서·패널 탭·코드 목록·코드 찾기 칸·패널 손잡이·도구 막대·재생 막대·메뉴·단축키 창 위 확대 키와 Ctrl+휠을 앱이 막지 않고
 *     상태(고른 줄·탭·재생·격자·패널 폭·열린 메뉴·창·초점)가 그대로다 — 3D 캔버스 위 휠·벌리기는 코어 몫(가짜 뷰어라 셈 밖, 키만 본다),
 * (나) 앱은 휠 deltaY·deltaMode를 쓰지 않는다 — 줄(deltaMode 1)·쪽(2) 단위 휠에 상태가 그대로,
 * (다) Shift+휠·아주 큰 delta·트랙패드 관성(작은 delta 수십 번)·아주 큰 굴림에 상태가 깨지지 않고 코드 목록이 줄 범위 안을 그린다,
 * (라) touch-action: none은 손잡이(패널 크기·단면)에만, viewport는 확대를 막지 않는다(정적 글).
 * 감사 표는 .runtime/r268/progress.md(K 키·W 휠·T touch-action·V viewport 번호). 기다림은 마감 시간 안 조건(ci-guard 13번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
    static grids: boolean[] = [];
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
    gridVisible = true;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      FakeViewer.last = this;
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setGridVisible(on: boolean): void {
      this.gridVisible = on;
      FakeViewer.grids.push(on);
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    handleKey(): boolean {
      return false;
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
  return { FakeViewer };
});

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

/** 줄 번호가 있는 작은 G-code */
const PROG = ['%', 'O0268', 'N10 G21 G90 G17', 'N20 T1 M6', 'N30 G0 X0 Y0 Z5', 'N40 G1 Z-1 F100', 'N50 G1 X10', 'N60 G1 Y10', 'N70 G1 X0', 'N80 G1 Y0', 'N90 M30', '%', ''].join('\n');
/** 긴 G-code(코드 목록을 아주 크게 굴림 — 줄 4000) */
const LONG = ['%', 'O0269', 'G21 G90 G17', 'T1 M6', 'G0 X0 Y0 Z5', ...Array.from({ length: 3992 }, (_, i) => `N${(i + 1) * 10} G1 X${i % 50} Y${i % 7} F500`), 'M30', '%'].join('\n');
const enc = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;

/** 브라우저 확대 키(US·숫자판·JIS·입력기 처리 중) — Ctrl과 ⌘ 둘, 처음 누름과 누르고 있는 되풀이 둘 */
const ZOOM_KEYS: KeyboardEventInit[] = [
  { key: '+', code: 'Equal', shiftKey: true },
  { key: '=', code: 'Equal' },
  { key: '-', code: 'Minus' },
  { key: '0', code: 'Digit0' },
  { key: '+', code: 'NumpadAdd' },
  { key: '-', code: 'NumpadSubtract' },
  { key: '0', code: 'Numpad0' },
  { key: '+', code: 'Semicolon', shiftKey: true },
  { key: 'Process', code: 'Equal' },
];
const MODS: [string, KeyboardEventInit][] = [
  ['Ctrl', { ctrlKey: true }],
  ['⌘', { metaKey: true }],
];
/** 확대 휠: Ctrl+휠(마우스 한 칸)·트랙패드 벌리기(ctrlKey + 작은 소수 delta)·줄·쪽 단위 */
const ZOOM_WHEELS: WheelEventInit[] = [
  { deltaY: -100, ctrlKey: true },
  { deltaY: 100, ctrlKey: true },
  { deltaY: -3.5, ctrlKey: true },
  { deltaY: 2.25, ctrlKey: true },
  { deltaY: -3, deltaMode: 1, ctrlKey: true },
  { deltaY: 1, deltaMode: 2, ctrlKey: true },
];
/** 확대 밖 휠: 줄·쪽 단위·Shift+휠 가로·아주 큰 delta */
const PLAIN_WHEELS: WheelEventInit[] = [
  { deltaY: 120 },
  { deltaY: 3, deltaMode: 1 },
  { deltaY: -1, deltaMode: 2 },
  { deltaX: 120, shiftKey: true },
  { deltaY: 120, shiftKey: true },
  { deltaY: 1e9 },
  { deltaY: -1e9, deltaX: 1e9 },
  { deltaY: 1e9, deltaMode: 2, ctrlKey: true },
];

async function until(ok: () => boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const key = (el: EventTarget, init: KeyboardEventInit): KeyboardEvent => {
  const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(ev);
  return ev;
};
const wheel = (el: EventTarget, init: WheelEventInit): WheelEvent => {
  const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(ev);
  return ev;
};
const toBody = (): void => (document.activeElement as HTMLElement | null)?.blur?.();
const fmt = (o: object): string => JSON.stringify(o).replace(/"/g, '');
/** 숨은 파일 칸 누름(고르기 창 부름)을 센다 */
function fileClicks(root: HTMLElement): unknown[] {
  const files: unknown[] = [];
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement): void {
    if (this.type === 'file' && root.contains(this)) files.push(1);
  });
  return files;
}

/**
 * 한 자리에 확대 키(Ctrl·⌘ × 처음·되풀이)와 휠을 보내 어긴 것을 모은다: 막음(defaultPrevented)·상태 바뀜(snap)·초점 옮김.
 * at이 null이면 문서(초점 없음 — body). 휠은 noWheel이면 건너뛴다(3D 캔버스 — 코어 몫)
 */
function probe(bad: string[], place: string, at: HTMLElement | null, snap: () => string, wheels: WheelEventInit[] = ZOOM_WHEELS, noWheel = false): void {
  // 초점을 받지 않는 칸(시작 화면·상태 막대)은 문서에 초점을 두고 그 칸에 보낸다. 이미 초점이 있으면 그대로(메뉴·창은 초점이 나가면 닫힌다)
  if (!at || document.activeElement !== at) toBody();
  at?.focus();
  const target = at ?? document.body;
  const focus = document.activeElement;
  for (const [m, mod] of MODS)
    for (const k of ZOOM_KEYS)
      for (const repeat of [false, true]) {
        const before = snap();
        const ev = key(target, { ...k, ...mod, repeat });
        const what = `${place} ${m}+${k.key}(${k.code}${repeat ? ' 되풀이' : ''})`;
        if (ev.defaultPrevented) bad.push(`${what}: 막음`);
        if (snap() !== before) bad.push(`${what}: 상태 ${before} → ${snap()}`);
        if (document.activeElement !== focus) bad.push(`${what}: 초점 옮김`);
      }
  if (noWheel) return;
  for (const w of wheels) {
    const before = snap();
    const ev = wheel(target, w);
    if (ev.defaultPrevented) bad.push(`${place} 휠 ${fmt(w)}: 막음`);
    if (snap() !== before) bad.push(`${place} 휠 ${fmt(w)}: 상태 ${before} → ${snap()}`);
  }
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

/** 앱이 창에 단 듣개(시험 끝에 뗀다 — 앞 시험의 앱이 키를 함께 받지 않게 — 254차 꼴) */
const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
/** 앱이 어디에든 단 휠·터치·몸짓 듣개(확대를 가로챌 수 있는 것 — 268차 감사 표 W1) */
const ZOOMY = new Set(['wheel', 'mousewheel', 'DOMMouseScroll', 'touchstart', 'touchmove', 'gesturestart', 'gesturechange']);
let zoomy: string[] = [];
function makeApp(recent = new RecentStore(memoryBackend())): { app: NcViewerApp; root: HTMLElement } {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const proto = EventTarget.prototype.addEventListener;
  vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) {
    if (ZOOMY.has(type)) zoomy.push(`${type} on ${(this as Element).className || (this as Element).tagName || String(this)}`);
    if (this === window && fn) added.push([type, fn, opts]);
    proto.call(this, type, fn, opts);
  });
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent }), root };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/shortcuts');
  await import('../../src/app/payload');
  await import('../../src/view/sample');
  await import('opencad-viewer3d');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  fake.FakeViewer.grids.length = 0;
  uncaught.length = 0;
  zoomy = [];
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('(가) 브라우저 확대 키·Ctrl+휠·트랙패드 벌리기를 앱이 막지 않는다', () => {
  it('K1·K3·W1 시작 화면(문서 없음): 문서·열기 칸·열기 버튼·제목 막대·도구 막대 위 Ctrl/⌘ + + - = 0(숫자판·JIS·입력기·되풀이)과 확대 휠을 막지 않고 고르기 창·상태가 그대로', async () => {
    const t0 = Date.now();
    const store = new RecentStore(memoryBackend());
    await store.add('a.nc', enc(PROG), 1);
    const { app, root } = makeApp(store);
    expect(await until(() => !!root.querySelector('.recent-list .recent-name'))).toBe(true);
    const files = fileClicks(root);
    const snap = (): string => JSON.stringify([app.state(), files.length, document.querySelectorAll('[aria-modal="true"]').length]);
    const bad: string[] = [];
    const q = (s: string): HTMLElement => root.querySelector<HTMLElement>(s)!;
    probe(bad, '문서', null, snap);
    probe(bad, '열기 칸', q('.dropzone'), snap);
    probe(bad, '열기 버튼', q('.dropzone .dz-actions button'), snap);
    probe(bad, '최근 문서', q('.recent-list button'), snap);
    probe(bad, '제목 막대', q('.titlebar button'), snap);
    probe(bad, '시작 화면', q('.start'), snap, [...ZOOM_WHEELS, ...PLAIN_WHEELS]);
    // 창 자체에 온 휠(문서 밖 — 그대로 둠)
    for (const w of ZOOM_WHEELS) if (wheel(window, w).defaultPrevented) bad.push(`창 휠 ${fmt(w)}: 막음`);
    // 탐지 대조: 창에 Ctrl/⌘+휠·Ctrl/⌘+= 를 막는 듣개를 잠깐 달면 같은 probe가 잡는다(위 0건이 시험이 못 봐서가 아님 — 키 4·휠 6)
    const appZoomy = [...zoomy];
    const stopWheel = (e: WheelEvent): void => void (e.ctrlKey && e.preventDefault());
    const stopKey = (e: KeyboardEvent): void => void ((e.ctrlKey || e.metaKey) && e.key === '=' && e.preventDefault());
    window.addEventListener('wheel', stopWheel, { passive: false });
    window.addEventListener('keydown', stopKey);
    const ctl: string[] = [];
    probe(ctl, '대조', null, snap);
    window.removeEventListener('wheel', stopWheel);
    window.removeEventListener('keydown', stopKey);
    // 대조: 같은 길로 보낸 Ctrl+O는 앱 열기(창 키가 살아 있음 — 위 0건이 듣개가 없어서가 아님)
    toBody();
    const ctrlO = key(document.body, { key: 'o', code: 'KeyO', ctrlKey: true }).defaultPrevented;
    expect(bad, `앱이 막거나 바꾼 확대 입력 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
    expect([ctl.length, ctrlO, files.length, appZoomy, uncaught]).toEqual([10, true, 1, [], []]);
    expect(Date.now() - t0).toBeLessThan(4000);
  });

  it('K1·K4~K9·W1 문서 화면: 문서·3D 보기(키만)·패널 탭·코드 목록·패널 손잡이·도구 막대·재생 막대·코드 찾기 칸·열린 메뉴·단축키 창·측정 중 — 막지 않고 상태·초점이 그대로', async () => {
    const t0 = Date.now();
    const { app, root } = makeApp();
    expect(await app.openBuffer('z268.nc', enc(PROG))).toBe(true);
    const api = window.opencadApp!;
    api.selectLine(4);
    const files = fileClicks(root);
    const panel = root.querySelector<HTMLElement>('.panel')!;
    const views = root.querySelector<HTMLButtonElement>('.toolbar [aria-label="표준 뷰"]')!;
    const snap = (): string =>
      JSON.stringify([
        app.state(),
        fake.FakeViewer.grids.length,
        panel.style.getPropertyValue('--panel-w'),
        files.length,
        document.querySelectorAll('[aria-modal="true"]').length,
        views.getAttribute('aria-expanded'),
      ]);
    const bad: string[] = [];
    const q = (s: string): HTMLElement => {
      const el = root.querySelector<HTMLElement>(s);
      if (!el) bad.push(`찾지 못함 ${s}`);
      return el ?? document.body;
    };
    probe(bad, '문서', null, snap, [...ZOOM_WHEELS, ...PLAIN_WHEELS]);
    probe(bad, '3D 보기', fake.FakeViewer.last!.canvas, snap, [], true);
    probe(bad, '패널 탭', q('.panel-tabs [role="tab"][aria-selected="true"]'), snap);
    probe(bad, '코드 목록', q('.code-list'), snap, [...ZOOM_WHEELS, ...PLAIN_WHEELS]);
    probe(bad, '패널 손잡이', q('.panel-grip'), snap);
    probe(bad, '도구 막대', q('.toolbar [title="바닥 격자 (F7)"]'), snap);
    probe(bad, '재생 막대', q('.panel [aria-label="재생 위치"]'), snap, [...ZOOM_WHEELS, ...PLAIN_WHEELS]);
    probe(bad, '상태 막대', q('.statusbar'), snap, [...ZOOM_WHEELS, ...PLAIN_WHEELS]);
    // 코드 찾기 칸(Ctrl/⌘ 글자는 앱 키로 읽는 칸 — 256차): 대조로 Ctrl+F가 칸을 연다(막음)
    toBody();
    const ctrlF = key(document.body, { key: 'f', code: 'KeyF', ctrlKey: true }).defaultPrevented;
    probe(bad, '코드 찾기 칸', q('.code-search input'), snap);
    // 열린 메뉴(초점이 메뉴 항목 — 메뉴는 열린 채)
    views.click();
    const inMenu = !!document.activeElement?.closest('[role="menu"]');
    probe(bad, '열린 메뉴', document.activeElement as HTMLElement, snap);
    key(document.activeElement!, { key: 'Escape' });
    // 단축키 창(aria-modal — 창 키는 그 상자 몫으로 돌아선다)
    toBody();
    key(document.body, { key: '?', code: 'Slash', shiftKey: true });
    expect(await until(() => !!document.activeElement?.closest('[aria-modal="true"]'))).toBe(true);
    probe(bad, '단축키 창', document.activeElement as HTMLElement, snap);
    key(document.activeElement!, { key: 'Escape' });
    expect(await until(() => !document.querySelector('[aria-modal="true"]'))).toBe(true);
    // 측정 중(측정 조각의 창 키 듣개 — Esc 툴팁·Shift+Tab·축 화살표)
    app.toggleMeasure(true);
    expect(await until(() => app.state().measureTools && fake.FakeViewer.last!.measureMode)).toBe(true);
    probe(bad, '측정 중 문서', null, snap);
    probe(bad, '측정 중 3D 보기', fake.FakeViewer.last!.canvas, snap, [], true);
    expect(bad, `앱이 막거나 바꾼 확대 입력 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
    expect([ctrlF, inMenu, api.state.selLine, zoomy, uncaught]).toEqual([true, true, 4, [], []]);
    expect(Date.now() - t0).toBeLessThan(4000);
  });
});

describe('(나)(다) 줄·쪽 단위 휠·Shift+휠·아주 큰 delta·아주 큰 굴림', () => {
  it('W1·W3 긴 문서(4000줄): 휠 꼴마다·트랙패드 관성(작은 delta 40번)에 앱이 막지 않고 상태가 그대로, 코드 목록을 아주 크게 굴려도 줄 범위 안을 그린다', async () => {
    const { app, root } = makeApp();
    expect(await app.openBuffer('z268-long.nc', enc(LONG))).toBe(true);
    const api = window.opencadApp!;
    api.selectLine(10);
    const lines = app.state().lines;
    const snap = (): string => JSON.stringify(app.state());
    const bad: string[] = [];
    for (const s of ['.panel-body', '.code-list', '.toolbar', '.titlebar', '.statusbar']) {
      const el = root.querySelector<HTMLElement>(s);
      if (!el) {
        bad.push(`찾지 못함 ${s}`);
        continue;
      }
      for (const w of [...PLAIN_WHEELS, ...ZOOM_WHEELS]) {
        const before = snap();
        if (wheel(el, w).defaultPrevented) bad.push(`${s} 휠 ${fmt(w)}: 막음`);
        if (snap() !== before) bad.push(`${s} 휠 ${fmt(w)}: 상태 바뀜`);
      }
      // 트랙패드 관성: 줄어드는 작은 delta 40번(벌리기 ctrlKey와 굴림 둘)
      for (const ctrlKey of [false, true])
        for (let i = 0; i < 40; i++) if (wheel(el, { deltaY: 40 * 0.9 ** i, ctrlKey }).defaultPrevented) bad.push(`${s} 관성 ${ctrlKey ? '벌리기' : '굴림'} ${i}: 막음`);
    }
    // 아주 큰 굴림(브라우저가 휠로 굴린 자리 — 줄 범위 밖 화소·음수도): 그린 줄이 0 ~ 줄 수 - 1 안, 자리 옮김이 유한
    const list = root.querySelector<HTMLElement>('.code-list')!;
    const rows = (): number[] => [...list.querySelectorAll<HTMLElement>('.vlist-row')].map((r) => Number(r.dataset.row));
    const shift = (): string => list.querySelector<HTMLElement>('.vlist-rows')?.style.transform ?? '';
    const seen: string[] = [];
    for (const st of [1e9, -1e9, 1e15, 0]) {
      list.scrollTop = st;
      list.dispatchEvent(new Event('scroll'));
      const ok = await until(() => {
        const r = rows();
        return r.length > 0 && (st > 0 ? r.includes(lines - 1) : r.includes(0));
      });
      const r = rows();
      const tr = shift();
      if (!ok || r.some((n) => !Number.isInteger(n) || n < 0 || n >= lines) || !/^translateY\(-?[\d.]+px\)$/.test(tr)) seen.push(`scrollTop ${st}: 줄 ${r[0]}~${r.at(-1)} (${r.length}) ${tr}`);
    }
    expect([...bad, ...seen], `휠·굴림에서 어긴 것 ${bad.length + seen.length}건:\n${[...bad, ...seen].join('\n')}`).toEqual([]);
    expect([lines > 3990, api.state.selLine, app.state().panelTab, zoomy, uncaught]).toEqual([true, 10, 'code', [], []]);
  });
});

describe('(라) 손가락 두 개 벌리기 — touch-action·viewport(정적 글)', () => {
  it('T1·T2·V1·X1 touch-action: none은 패널 손잡이·단면 손잡이에만, text-size-adjust는 none이 아님, viewport는 확대를 막지 않음, 앱 src에 휠·터치·몸짓 듣개 0', () => {
    const css = read('src/app/styles.css');
    const bad: string[] = [];
    // touch-action 선언마다 그 규칙의 고르개(바로 앞 { 앞 글)
    const ta: string[] = [];
    for (const m of css.matchAll(/touch-action\s*:\s*([^;}]+)/g)) {
      const head = css.slice(0, m.index);
      const open = head.lastIndexOf('{');
      const sel = head.slice(head.lastIndexOf('}', open) + 1, open).replace(/\/\*[\s\S]*?\*\//g, '').trim().replace(/\s+/g, ' ');
      ta.push(`${sel} → ${m[1]!.trim()}`);
    }
    if (ta.join(' | ') !== '.panel-grip → none | .sec-handle → none') bad.push(`touch-action 선언이 손잡이 둘 밖에도: ${ta.join(' | ')}`);
    for (const m of css.matchAll(/text-size-adjust\s*:\s*([^;}]+)/g)) if (m[1]!.trim() === 'none') bad.push('text-size-adjust: none(사용자 글자 키움을 막음)');
    // viewport: 다섯 언어 쪽은 site-kit이 index.html 머리로 만든다(dist 5/5 같은 값 — 268차 표 V1)
    const html = read('index.html');
    const vp = [...html.matchAll(/<meta\s+name="viewport"\s+content="([^"]*)"/g)].map((m) => m[1]!);
    if (vp.length !== 1) bad.push(`viewport 메타 ${vp.length}개`);
    for (const c of vp) if (/user-scalable\s*=\s*(no|0)|maximum-scale|minimum-scale/i.test(c)) bad.push(`viewport가 확대를 막음: ${c}`);
    // 앱 src(코어·site-kit 밖): 휠·터치·몸짓 듣개를 새로 달면 이 감사를 다시(ctrlKey·deltaMode·passive — 268차 표 W1)
    const tsFiles = (dir: string): string[] =>
      readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? tsFiles(`${dir}/${n}`) : n.endsWith('.ts') ? [`${dir}/${n}`] : []));
    for (const f of tsFiles('src'))
      read(f)
        .split('\n')
        .forEach((line, i) => {
          if (/['"](wheel|mousewheel|DOMMouseScroll|touchstart|touchmove|gesturestart|gesturechange)['"]|\bonwheel\b|\bdeltaMode\b|\bdeltaY\b/.test(line)) bad.push(`${f}:${i + 1} ${line.trim()}`);
        });
    expect(bad, `확대를 막을 수 있는 자리 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
    expect(vp).toEqual(['width=device-width, initial-scale=1, viewport-fit=cover']);
  });
});
