// @vitest-environment jsdom
/**
 * 489차: 넓은 화면·마우스·패널 닫힘에서 사용자 동작의 결과로 바뀌는 상태 글이 화면 읽기 프로그램 알림 칸에도 들어가는지
 * (WCAG 2.2 SC 4.1.3 Status Messages — STEP 475차 꼴: 패널이 닫히고 결과 띠가 숨으면 알림 길이 끊김).
 * - 셈 모형: 보이는 알림 칸 = aria-live(off 빼고)·role=status|alert|log 가운데 [hidden]·aria-hidden 조상이 없는 것.
 *   넓은 화면·마우스면 측정 띠(.measure-bar) 안도 뺀다 — styles.css가 띠를 기본 display: none으로 두고
 *   좁은 화면·굵은 포인터 미디어에서만 보이므로, 띠 안 mb-text의 aria-live는 그때만 알림 길이다.
 *   앱 알림 칸(app-live — 1화소 자름)은 화면에 안 보여도 들리므로 넣는다.
 * - 꼴: 측정 결과(넓은 화면·패널 닫힘 / 패널 열림 대조 / 좁은 화면 대조), 줄 고르기(넓은 화면·패널 닫힘 / 패널 열림 대조).
 *   측정 결과는 그 값(37.5)이 보이는 알림 칸 글에 새로 들어야 하고, 줄 고르기는 보이는 알림 칸 글이 하나 이상 바뀌어야 한다.
 * 실제 앱(jsdom)·가짜 뷰어·같은 스레드 해석은 docswitch485 틀 그대로. 기다림은 마감 시간 안 조건(고정 대기 0 ms).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  type Section = { axis: string; t: number; flip: boolean } | null;
  class FakeViewer {
    static last: FakeViewer | null = null;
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
    current: unknown = null;
    section: Section = null;
    measureCbs: ((m: unknown) => void)[] = [];
    sectionCbs: ((s: Section) => void)[] = [];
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
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return this.current;
    }
    setScene(s: unknown): void {
      this.current = s;
      if (this.section) {
        this.section = null;
        this.tell();
      }
    }
    setGroupVisible(): void {}
    highlight(): void {}
    onMeasure(cb: (m: unknown) => void): () => void {
      this.measureCbs.push(cb);
      return () => {};
    }
    onSectionChange(cb: (s: Section) => void): () => void {
      this.sectionCbs.push(cb);
      return () => {};
    }
    setSectionAxis(axis: string, t: number, opts: { flip?: boolean } = {}): void {
      this.section = { axis, t, flip: opts.flip ?? false };
      this.tell();
    }
    setSection(s: Section): void {
      this.section = s ? { ...s } : null;
      this.tell();
    }
    tell(): void {
      for (const cb of this.sectionCbs) cb(this.section ? { ...this.section } : null);
    }
    getCamera(): object {
      return { cam: 1 };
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
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object, () => {}, []);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const PROGRAM = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 측정 결과 하나(코어 MeasureResult 꼴 — docswitch485와 같고 거리만 프로그램 글·크기에 없는 값) */
const VALUE = '37.5';
const MEAS = { a: [0, 0, -1], b: [37.5, 0, -1], distance: 37.5, dx: 37.5, dy: 0, dz: 0 };
const raw = (): InstanceType<typeof fake.FakeViewer> => fake.FakeViewer.last!;
const api = (): NonNullable<typeof window.opencadApp> => window.opencadApp!;

// ───────────────────────── 화면 조건과 알림 칸 셈 ─────────────────────────
type Screen = 'wide' | 'narrow';
/** 좁은 화면: 너비·굵은 포인터 물음만 참(styles.css 측정 띠 미디어 `(max-width: 759.98px), (pointer: coarse)`), 넓은 화면·마우스: 모두 거짓 */
const media =
  (screen: Screen) =>
  (q: string): object => ({
    media: q,
    matches: screen === 'narrow' && !q.includes('not ') && (q.includes('max-width') || q.includes('pointer: coarse')),
    addEventListener: () => {},
    removeEventListener: () => {},
  });
const LIVE = '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]';
/** 그 화면에서 화면 읽기 프로그램이 읽을 수 있는 알림 칸인가(숨김 속성·aria-hidden 조상 없음, 넓은 화면·마우스의 측정 띠 안 아님) */
function heard(el: Element, screen: Screen): boolean {
  if (el.closest('[hidden], [aria-hidden="true"]')) return false;
  return !(screen === 'wide' && el.closest('.measure-bar'));
}
function snap(screen: Screen): Map<Element, string> {
  const m = new Map<Element, string>();
  for (const el of document.querySelectorAll(LIVE)) if (heard(el, screen)) m.set(el, el.textContent ?? '');
  return m;
}
type Change = { where: string; was: string; text: string };
function diff(before: Map<Element, string>, after: Map<Element, string>): Change[] {
  const out: Change[] = [];
  for (const [el, text] of after) {
    const was = before.get(el) ?? '';
    if (was !== text) out.push({ where: el.getAttribute('class') ?? el.tagName.toLowerCase(), was, text });
  }
  return out;
}

// ───────────────────────── 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
async function until(cond: () => boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 0));
  }
  return true;
}
/** 프레임은 돌리지 않고 담아 둔다 */
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — docswitch485와 같은 묶음)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => (frames.set(++frameId, cb), frameId));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  frames.clear();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

interface Case {
  screen: Screen;
  panel: boolean;
  /** 동작 앞 준비(측정 모드 켜기) */
  prep?: (app: NcViewerApp) => Promise<void>;
  /** 사용자 동작 — 결과 상태가 생겼으면 참 */
  act: (app: NcViewerApp) => boolean;
  /** 보이는 알림 칸 글에 새로 들어야 할 결과 글(없으면 빈 글 아닌 바뀜 하나 이상) */
  want?: string;
}

const measuring = async (app: NcViewerApp): Promise<void> => {
  expect(await until(() => app.state().measureTools), '측정 도구 조각').toBe(true);
  app.toggleMeasure(true);
  expect(await until(() => app.state().measuring), '측정 켬').toBe(true);
};
const measured = (app: NcViewerApp): boolean => {
  for (const cb of raw().measureCbs) cb({ ...MEAS });
  return !!app.doc!.measure;
};
const picked = (app: NcViewerApp): boolean => {
  api().selectLine(6);
  return app.state().selLine === 6;
};

const CASES: [string, Case][] = [
  ['측정 결과 — 넓은 화면·마우스·패널 닫힘', { screen: 'wide', panel: false, prep: measuring, act: measured, want: VALUE }],
  ['측정 결과 — 넓은 화면·마우스·패널 열림(대조)', { screen: 'wide', panel: true, prep: measuring, act: measured, want: VALUE }],
  ['측정 결과 — 좁은 화면(대조 — 측정 띠가 보임)', { screen: 'narrow', panel: false, prep: measuring, act: measured, want: VALUE }],
  ['줄 고르기 — 넓은 화면·마우스·패널 닫힘', { screen: 'wide', panel: false, act: picked }],
  ['줄 고르기 — 넓은 화면·마우스·패널 열림(대조)', { screen: 'wide', panel: true, act: picked }],
];

describe('489차 넓은 화면·마우스·패널 닫힘에서도 동작의 결과 상태 글이 알림 칸에 든다', () => {
  it.each(CASES)('%s', async (_name, c) => {
    vi.stubGlobal('matchMedia', media(c.screen));
    const app = makeApp();
    expect(await app.openBuffer('a.nc', bytes(PROGRAM))).toBe(true);
    app.togglePanel(c.panel);
    expect(app.state().panelOpen, '패널 열림').toBe(c.panel);
    await c.prep?.(app);
    const before = snap(c.screen);
    expect(c.act(app), '동작의 결과 상태가 생김').toBe(true);
    expect(await until(() => diff(before, snap(c.screen)).length > 0, 1000)).toBe(true);
    const changed = diff(before, snap(c.screen));
    const where = changed.map((x) => x.where).join(', ') || '없음';
    if (c.want) {
      const hit = changed.filter((x) => x.text.includes(c.want!) && !x.was.includes(c.want!)).map((x) => x.where);
      expect(hit, `보이는 알림 칸에 새로 든 「${c.want}」(바뀐 칸: ${where})`).not.toEqual([]);
      if (c.screen === 'narrow') expect(hit, '좁은 화면에서는 측정 띠 알림 칸도').toContain('mb-text');
    } else {
      expect(changed.some((x) => x.text.trim() !== ''), `보이는 알림 칸 글이 바뀜(바뀐 칸: ${where})`).toBe(true);
    }
    expect(uncaught).toEqual([]);
  });
});
