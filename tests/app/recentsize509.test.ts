// @vitest-environment jsdom
/**
 * 509차: 60 MB보다 큰 파일은 최근 문서에 두지 않는다(`RECENT_MAX_SIZE`) — 전에는 넣기가 false만 돌려주고 앱은 말없이 넘어가,
 * 연 파일이 처음 화면 최근 문서에 왜 없는지 알 길이 없었다(508차 「알림 빠짐 후보」). 이제 저장소가 있고 크기가 한도를 넘으면
 * 넣기마다 한 번 info 알림(491차 `onFreed`와 같은 길 — 근거 NN/g 「Visibility of System Status」). 저장소가 없으면(최근 문서 자체가 없음) 알림 0.
 * 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통, recentquota491 틀)에 크기 칸만 큰 파일(내용은 표본 — 메모리 작게)을 열고
 * 꼴마다 따로 남은 목록·알림·연 문서를 견준다. 기다림은 마감 시간 안 조건(ci-guard 13번), 조각은 미리(5번),
 * 깎기 시계는 useSimTimers(18번), 전역 가짜·관찰자·듣개는 파일 끝에 되돌린다(19번).
 * G1은 323차 판단 거리 ⓔ의 가드(509차 풂 — 코드 찾기·숫자 칸은 형식으로 브라우저가 Enter 글을 고름).
 */
import { File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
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
  return { FakeViewer };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});

import { NcViewerApp } from '../../src/app/app';
import { RECENT_MAX_SIZE, RecentStore, type RecentBackend, type RecentData } from '../../src/app/recent';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const SAMPLE = new TextEncoder().encode(ncSampleProgram());
/** 509차 새 알림(통째 원문 — 수 자리 채움 없음, 200 MB 공유용 HTML 원문 꼴) */
const KEY = '60 MB보다 큰 파일은 최근 문서에 두지 않습니다.';

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(273차 꼴), 깎기 요청은 받기만 ─────────────────────────
const parseScope = {
  onmessage: null as ((ev: { data: unknown }) => void) | null,
  onmessageerror: null as unknown,
  to: null as FakeWorker | null,
  postMessage(msg: unknown): void {
    const w = this.to;
    if (w && !w.terminated) w.onmessage?.({ data: msg });
  },
};
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {}
  postMessage(msg: unknown): void {
    if (this.opts.name !== 'opencad-nc-parse') return;
    setTimeout(() => {
      if (this.terminated) return;
      parseScope.to = this;
      try {
        parseScope.onmessage!({ data: msg });
      } catch (e) {
        this.onerror?.(new ErrorEvent('error', { message: `Uncaught ${(e as Error).name}: ${(e as Error).message}`, cancelable: true }));
      } finally {
        parseScope.to = null;
      }
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}

/** 앱이 부른 넣기가 끝났는지 셀 수 있는 저장소(동작은 RecentStore 그대로) */
class WatchedStore extends RecentStore {
  pending = 0;
  constructor(backend: RecentBackend | null) {
    super(backend);
  }
  override async add(name: string, data: RecentData, now?: number, files?: number): Promise<boolean> {
    this.pending++;
    try {
      return await super.add(name, data, now, files);
    } finally {
      this.pending--;
    }
  }
}

// ───────────────────────── 앱·관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 이 시험에서 뜬 509차 알림(문서에 붙은 알림을 관찰자로 모음) */
const toasts: string[] = [];
const toastWatch = new MutationObserver((rs) => {
  for (const r of rs)
    for (const n of r.addedNodes) if (n instanceof Element && n.matches('.toast') && (n.textContent ?? '').includes(KEY)) toasts.push(KEY);
});

function makeApp(recent: RecentStore): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent });
}
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 0));
  }
  return true;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const recentRows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
/** 내용은 표본, 크기 칸만 size(60 MB를 넘는 파일을 메모리 작게 — 앱의 열기는 크기를 보지 않고 최근 문서 넣기만 크기를 본다) */
function fileOf(name: string, size = SAMPLE.length): File {
  const f = new NodeFile([SAMPLE as Uint8Array<ArrayBuffer>], name) as unknown as File;
  if (size !== SAMPLE.length) Object.defineProperty(f, 'size', { value: size });
  return f;
}
/** 파일을 열고 앱이 부른 최근 문서 넣기·목록 그리기가 끝날 때까지 — 앞 넣기와 시각이 겹치지 않게 시계가 한 번 넘어간 뒤 연다 */
async function open(app: NcViewerApp, store: WatchedStore, name: string, size?: number): Promise<void> {
  const t0 = Date.now();
  expect(await until(() => Date.now() > t0)).toBe(true);
  expect(await app.openFile(fileOf(name, size))).toBe(true);
  expect(await until(() => store.pending === 0)).toBe(true);
  await app.renderRecent();
  await tick();
}
const BIG = RECENT_MAX_SIZE + 1;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  vi.stubGlobal('self', parseScope);
  await import('../../src/worker/parse.worker');
  vi.unstubAllGlobals();
  toastWatch.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  // 파일 끝: 관찰자·듣개를 되돌린다(ci-guard 19번)
  toastWatch.disconnect();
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
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  toasts.length = 0;
  uncaught.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('509차 60 MB보다 큰 파일 — 최근 문서에 두지 않을 때 한 번 알림', () => {
  it('S1 60 MB를 넘는 파일 하나: 문서는 열리고 최근 문서는 비며 알림 한 번', async () => {
    const store = new WatchedStore(memoryBackend());
    const app = makeApp(store);
    await open(app, store, 'big.nc', BIG);
    expect({ rows: recentRows(), toasts, doc: app.state().docName, uncaught }).toEqual({ rows: [], toasts: [KEY], doc: 'big.nc', uncaught: [] });
  });

  it('S2 보통 파일을 둔 뒤 큰 파일: 목록은 그대로·알림 한 번', async () => {
    const store = new WatchedStore(memoryBackend());
    const app = makeApp(store);
    await open(app, store, 'a.nc');
    await open(app, store, 'big.nc', BIG);
    expect({ rows: recentRows(), toasts, doc: app.state().docName, uncaught }).toEqual({ rows: ['a.nc'], toasts: [KEY], doc: 'big.nc', uncaught: [] });
  });

  it('S3 큰 파일을 두 번 열면 열 때마다 알림 하나', async () => {
    const store = new WatchedStore(memoryBackend());
    const app = makeApp(store);
    await open(app, store, 'big.nc', BIG);
    await open(app, store, 'big2.nc', BIG);
    expect({ rows: recentRows(), toasts, uncaught }).toEqual({ rows: [], toasts: [KEY, KEY], uncaught: [] });
  });

  it('S4 대조: 딱 60 MB 파일은 최근 문서에 든다 — 알림 0', async () => {
    const store = new WatchedStore(memoryBackend());
    const app = makeApp(store);
    await open(app, store, 'edge.nc', RECENT_MAX_SIZE);
    expect({ rows: recentRows(), toasts, uncaught }).toEqual({ rows: ['edge.nc'], toasts: [], uncaught: [] });
  });

  it('S5 대조: 저장소가 없으면(최근 문서 자체가 없음) 큰 파일도 알림 0', async () => {
    const store = new WatchedStore(null);
    const app = makeApp(store);
    await open(app, store, 'big.nc', BIG);
    expect({ toasts, doc: app.state().docName, uncaught }).toEqual({ toasts: [], doc: 'big.nc', uncaught: [] });
  });

  it('S6 대조: 보통 파일은 최근 문서에 든다 — 알림 0', async () => {
    const store = new WatchedStore(memoryBackend());
    const app = makeApp(store);
    await open(app, store, 'a.nc');
    expect({ rows: recentRows(), toasts, uncaught }).toEqual({ rows: ['a.nc'], toasts: [], uncaught: [] });
  });

  it('T 새 원문은 사전 넷에 — 값이 있고 한글 0·「60」 그대로', () => {
    const got = ['en', 'ja', 'zh-CN', 'de'].map((l) => {
      const v = (JSON.parse(read(`site/locales/${l}.json`)) as Record<string, unknown>)[KEY];
      return `${l}: ${typeof v === 'string' && !/[가-힣]/.test(v) && v.includes('60') ? 'ok' : String(v)}`;
    });
    expect(got).toEqual(['en: ok', 'ja: ok', 'zh-CN: ok', 'de: ok']);
  });
});

describe('509차 323차 판단 거리 ⓔ 가드 — Enter 글은 칸 형식으로 브라우저가 고름(MDN enterkeyhint)', () => {
  it('G1 코드 찾기 칸은 type search, src/app에서 enterkeyhint는 주소로 열기 칸과 줄을 고치는 칸(615차 — Enter가 다음 줄이라 next) 둘뿐', () => {
    const files = (readdirSync(join(ROOT, 'src/app')) as string[]).filter((f) => /\.ts$/.test(f)).sort();
    const hint = files.filter((f) => /enterkeyhint/i.test(read(`src/app/${f}`)));
    expect({ search: /h\('input', \{ type: 'search'/.test(read('src/app/panel-late.ts')), hint }).toEqual({ search: true, hint: ['edit-ui.ts', 'url-dialog.ts'] });
  });
});
