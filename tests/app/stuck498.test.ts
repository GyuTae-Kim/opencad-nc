// @vitest-environment jsdom
/**
 * 498차: 그래픽 문맥을 끝내 되찾지 못할 때 할 일 안내(리드 결정 12-11 — SKP 480과 같은 꼴: WebGL 규격 되돌림 단계 「Await a restorable drawing buffer」에
 * 기한이 없어 브라우저가 끝내 되돌려 주지 않을 수 있다). 잃은 뒤 10초 안에 되찾지 못하면 3D 보기 가운데 안내 글을 할 일 글로 바꾸고, 알림 영역은 아직 잃음 글이거나
 * 빈 때만 같은 글로 바꾼다(그사이 들어온 판단 띠 새 줄 같은 다른 알림은 덮지 않음). 잃을 때마다 새 시계, 되찾으면 거둔다.
 * ② 인쇄: 인쇄 덩이(@media print)는 잃음 안내를 숨기지 않아(262차 print262 K2) 종이의 빈 3D 칸에 그 글이 찍힌다 — 고치기 전에도 같음(가드 — MDN beforeprint
 * 「@media print를 먼저」). 뷰어 코어는 가짜(contextlost285 틀 — 잃음·되찾음 알림을 쥐고 시험이 부름), 해석은 워커와 같은 길(parseForView).
 * 시계는 문서를 연 뒤에만 가짜(setTimeout·clearTimeout)로 두고, 시험마다·파일 끝에 진짜 시계·감시·스텁·임시 주소를 되돌린다(isolation340·ci-guard 19번).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  /** 이 시험 앱 뷰어의 잃음·되찾음 알림 */
  const seen = { lostCbs: [] as (() => void)[], restoreCbs: [] as ((need: unknown) => void)[] };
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
    section = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'gl';
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      // 앞 시험 앱의 뷰어 알림은 버린다(이 시험 앱의 뷰어 것만)
      seen.lostCbs.length = 0;
      seen.restoreCbs.length = 0;
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    onContextLost(cb: () => void): () => void {
      seen.lostCbs.push(cb);
      return () => {};
    }
    onContextRestore(cb: (need: unknown) => void): () => void {
      seen.restoreCbs.push(cb);
      return () => {};
    }
    setScene(_s: unknown): void {}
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
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const LOST = '그래픽을 다시 준비하는 중…';
const STUCK = '브라우저가 그래픽 장치를 아직 되돌려 주지 않았습니다. 계속 이대로면 페이지를 새로 고친 뒤 파일을 다시 여세요.';
const STUCK_MS = 10_000;
/** 잃은 동안 알림 영역에 들어온 다른 알림(판단 띠 새 줄 꼴) */
const WARN = '판단 띠: 시험 경고 줄';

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
const canvasProto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
const savedGetContext = canvasProto.getContext;

/** 앱을 만들고 보기 예제를 연다(진짜 시계 — 해석·조각 받기) */
async function openApp(): Promise<NcViewerApp> {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
  expect(await app.openSample()).toBe(true);
  return app;
}
/** 문서를 연 뒤 시계만 가짜로 */
function fakeClock(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
}
/** 코어가 문맥을 잃었다고 알림 */
function lose(): void {
  for (const cb of [...fake.seen.lostCbs]) cb();
}
/** 코어가 문맥을 되찾고 장면을 다시 올린 뒤 알림(놓은 것이 없어 need는 빈 목록) */
function regain(): void {
  for (const cb of [...fake.seen.restoreCbs]) cb({ meshes: [], textures: [] });
}
const notes = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.gl-lost')];
const live = (): HTMLElement => document.querySelector<HTMLElement>('#app > .app-live')!;
/** 안내 수·첫 안내 글·알림 영역 글 */
const look = (): { notes: number; note: string | null | undefined; live: string | null } => ({ notes: notes().length, note: notes()[0]?.textContent, live: live().textContent });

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
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(): void {}
      terminate(): void {}
    },
  );
  let urls = 0;
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => `blob:${location.origin}/${++urls}` });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
  // 인쇄 그림(doc-late printShot)의 2D 문맥 가짜 — jsdom은 캔버스 그리기가 없다
  canvasProto.getContext = function (this: HTMLCanvasElement, type: string) {
    return type === '2d' ? { drawImage: () => {} } : null;
  };
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreObjectUrls();
  canvasProto.getContext = savedGetContext;
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝: 진짜 시계·감시·스텁·임시 주소·2D 문맥 가짜를 되돌린다(ci-guard 19번 — 앱 시계는 setupFiles가 비운다)
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreObjectUrls();
  canvasProto.getContext = savedGetContext;
});

describe('498차 ① 끝내 못 되찾을 때 할 일 안내(10초)', () => {
  it('S1 잃은 뒤 9,999 ms: 안내 하나·잃음 글·알림 영역 잃음 글(아직 바뀌지 않음)', async () => {
    await openApp();
    fakeClock();
    lose();
    vi.advanceTimersByTime(STUCK_MS - 1);
    expect(look()).toEqual({ notes: 1, note: LOST, live: LOST });
  });

  it('S2 10,000 ms: 안내 글·알림 영역이 할 일 글로, 그 뒤 되찾으면 안내 0·알림 영역 빔', async () => {
    await openApp();
    fakeClock();
    lose();
    vi.advanceTimersByTime(STUCK_MS);
    const at = look();
    regain();
    expect({ at, after: look() }).toEqual({ at: { notes: 1, note: STUCK, live: STUCK }, after: { notes: 0, note: undefined, live: '' } });
  });

  it('S3 잃을 때마다 새 시계 — 되찾을 때 앞 시계를 거둬, 다시 잃은 뒤 9,999 ms에는 잃음 글·10,000 ms에 할 일 글', async () => {
    await openApp();
    fakeClock();
    lose();
    vi.advanceTimersByTime(6_000);
    regain();
    lose();
    vi.advanceTimersByTime(STUCK_MS - 1);
    const before = look();
    vi.advanceTimersByTime(1);
    expect({ before, at: look() }).toEqual({ before: { notes: 1, note: LOST, live: LOST }, at: { notes: 1, note: STUCK, live: STUCK } });
  });

  it('S4 잃은 뒤 다른 알림(판단 띠 새 줄 꼴)이 알림 영역에 들어왔으면 덮지 않는다 — 가운데 안내 글만 할 일 글로', async () => {
    await openApp();
    fakeClock();
    lose();
    live().textContent = WARN;
    vi.advanceTimersByTime(STUCK_MS);
    expect(look()).toEqual({ notes: 1, note: STUCK, live: WARN });
  });

  it('S5 잃은 뒤 알림 영역이 비었으면(언어 바꿈이 비우는 꼴) 할 일 글을 넣는다', async () => {
    await openApp();
    fakeClock();
    lose();
    live().textContent = '';
    vi.advanceTimersByTime(STUCK_MS);
    expect(look()).toEqual({ notes: 1, note: STUCK, live: STUCK });
  });

  it('S6 잃음 두 번(되찾음 없이)은 시계 하나·안내 하나', async () => {
    await openApp();
    fakeClock();
    const t0 = vi.getTimerCount();
    lose();
    lose();
    const timers = vi.getTimerCount() - t0;
    vi.advanceTimersByTime(STUCK_MS);
    expect({ timers, ...look() }).toEqual({ timers: 1, notes: 1, note: STUCK, live: STUCK });
  });
});

describe('498차 ② 잃은 동안 인쇄 칸', () => {
  it('S7 잃은 동안 beforeprint~afterprint 사이 안내가 3D 보기에 하나, 인쇄 덩이 숨김 선택자는 안내·그 조상에 걸리지 않음(262차 K2 — 빈 3D 칸에 까닭 글)', async () => {
    await openApp();
    lose();
    window.dispatchEvent(new Event('beforeprint'));
    const n = notes();
    const css = read('src/app/styles.css');
    const at = css.indexOf('@media print {');
    let depth = 0;
    let end = css.length;
    for (let i = css.indexOf('{', at); i >= 0 && i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}' && --depth === 0) {
        end = i;
        break;
      }
    }
    const block = at < 0 ? '' : css.slice(at, end);
    const hide = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => /display:\s*none\s*!important/.test(m[2] ?? ''))
      .flatMap((m) => (m[1] ?? '').split(',').map((s) => s.trim()))
      .filter(Boolean);
    const chain: Element[] = [];
    for (let el: Element | null = n[0] ?? null; el; el = el.parentElement) chain.push(el);
    const hits = hide.filter((sel) => chain.some((el) => el.matches(sel)));
    const inView = !!n[0]?.closest('.view');
    window.dispatchEvent(new Event('afterprint'));
    expect({ notes: n.length, text: n[0]?.textContent, inView, hide: hide.length, hits }).toEqual({ notes: 1, text: LOST, inView: true, hide: 12, hits: [] });
  });
});

describe('498차 사전', () => {
  it('S8 할 일 글은 사전 넷에 — 값은 비지 않고 한글 0', () => {
    const got = ['en', 'de', 'ja', 'zh-CN'].map((l) => {
      const v = (JSON.parse(read(`site/locales/${l}.json`)) as Record<string, unknown>)[STUCK];
      return `${l} ${typeof v === 'string' && v.length > 0 && !/[가-힣]/.test(v)}`;
    });
    expect(got).toEqual(['en true', 'de true', 'ja true', 'zh-CN true']);
  });
});
