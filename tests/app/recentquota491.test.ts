// @vitest-environment jsdom
/**
 * 491차: 최근 문서 저장 공간이 찼을 때(사용자 결정 12-10 — 추천안 10) — 넣기가 저장 공간 부족(QuotaExceededError)으로 거절되면
 * 가장 오래된 최근 문서부터 하나씩 지우고 다시 넣는다. 지울 것이 없거나, 지운 크기 합이 새 문서 크기 이상인데도 거절되면
 * (새 문서 하나만으로 넘침 — 더 지워도 소용없음) 그만둔다(문서는 그대로 열림). 실제로 지웠을 때만 알림 한 번(지운 수).
 * 전에는 넣기가 실패하면 false만 돌려주고 앱은 넘어갔다 — 옛 항목을 지우지도 알리지도 않아 새로 연 파일은 늘 목록에 못 들었다.
 * 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통, storagefail277 꼴)에 용량이 있는 가짜 바탕
 * (다른 항목 크기 합 + 새 크기 > 용량이면 put이 QuotaExceededError — 같은 크기 표본이면 넷째 넣기에서 거절)을 주고,
 * 꼴마다 따로 남은 목록·지운 것·알림·연 문서를 견준다. 기다림은 마감 시간 안 조건(ci-guard 13번), 조각은 미리(5번),
 * 깎기 시계는 useSimTimers(18번), 전역 가짜·관찰자·듣개는 파일 끝에 되돌린다(19번).
 */
import { File as NodeFile } from 'node:buffer';
import { readFileSync } from 'node:fs';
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
import { RecentStore, type RecentData } from '../../src/app/recent';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const SAMPLE = new TextEncoder().encode(ncSampleProgram());
/** 표본 하나의 바이트 수 — 가짜 바탕 용량의 단위 */
const S = SAMPLE.length;
const times = (n: number): Uint8Array => new Uint8Array(Array.from({ length: n }, () => [...SAMPLE]).flat());
/** 491차 새 알림(틀 열쇠 — 앱은 fmtInt로 수를 채움) */
const KEY = '저장 공간이 차서 오래된 최근 문서 {0}개를 지웠습니다.';
const said = (n: number): string => KEY.replace('{0}', String(n));
const SAID = /저장 공간이 차서 오래된 최근 문서 \d+개를 지웠습니다\./;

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

// ───────────────────────── 용량이 있는 최근 문서 바탕(recent-memory 갈음) ─────────────────────────
type CapBackend = MemoryBackend & { cap: number; always: '' | 'QuotaExceededError' | 'SecurityError'; removed: string[] };
/** 다른 항목 크기 합 + 새 크기 > cap이면 put이 QuotaExceededError(거래 abort 꼴). always면 put이 늘 그 이름으로 거절. 지운 항목 이름을 적는다 */
function capBackend(cap: number): CapBackend {
  const m = memoryBackend() as CapBackend;
  const put = m.put;
  const remove = m.remove;
  m.cap = cap;
  m.always = '';
  m.removed = [];
  m.put = async (e, d) => {
    if (m.always) throw new DOMException(m.always === 'SecurityError' ? 'The operation is insecure.' : 'The quota has been exceeded.', m.always);
    let used = 0;
    for (const [id, v] of m.entries) if (id !== e.id) used += v.entry.size;
    if (used + e.size > m.cap) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    return put(e, d);
  };
  m.remove = async (ids) => {
    for (const id of ids) m.removed.push(m.entries.get(id)?.entry.name ?? id);
    return remove(ids);
  };
  return m;
}

/** 앱이 부른 넣기가 끝났는지 셀 수 있는 저장소(동작은 RecentStore 그대로) */
class WatchedStore extends RecentStore {
  pending = 0;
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
/** 이 시험에서 뜬 491차 알림 글(문서에 붙은 알림을 관찰자로 모음) */
const toasts: string[] = [];
const toastWatch = new MutationObserver((rs) => {
  for (const r of rs)
    for (const n of r.addedNodes) {
      const hit = n instanceof Element && n.matches('.toast') ? SAID.exec(n.textContent ?? '') : null;
      if (hit) toasts.push(hit[0]);
    }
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
const fileOf = (name: string, bytes: Uint8Array): File => new NodeFile([bytes as Uint8Array<ArrayBuffer>], name) as unknown as File;
/** 파일을 열고 앱이 부른 최근 문서 넣기·목록 그리기가 끝날 때까지 — 앞 넣기와 시각이 겹치지 않게 시계가 한 번 넘어간 뒤 연다 */
async function open(app: NcViewerApp, store: WatchedStore, name: string, bytes: Uint8Array = SAMPLE): Promise<void> {
  const t0 = Date.now();
  expect(await until(() => Date.now() > t0)).toBe(true);
  expect(await app.openFile(fileOf(name, bytes))).toBe(true);
  expect(await until(() => store.pending === 0)).toBe(true);
  await app.renderRecent();
  await tick();
}
/** a·b·c(표본 크기 S 셋 — 용량 3S를 채움)를 차례로 연 앱 */
async function filled(b: CapBackend): Promise<{ app: NcViewerApp; store: WatchedStore; base: string[] }> {
  const store = new WatchedStore(b);
  const app = makeApp(store);
  for (const n of ['a.nc', 'b.nc', 'c.nc']) await open(app, store, n);
  return { app, store, base: recentRows() };
}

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

describe('491차 최근 문서 저장 공간이 찼을 때 — 가장 오래된 것부터 지워 자리를 내고 한 번 알림', () => {
  it('R1 셋을 둔 뒤 같은 크기 넷째가 거절되면 가장 오래된 하나를 지우고 넣는다 — 알림 한 번', async () => {
    const b = capBackend(3 * S);
    const { app, store, base } = await filled(b);
    await open(app, store, 'd.nc');
    expect({ base, rows: recentRows(), removed: b.removed, toasts, doc: app.state().docName, uncaught }).toEqual({
      base: ['c.nc', 'b.nc', 'a.nc'],
      rows: ['d.nc', 'c.nc', 'b.nc'],
      removed: ['a.nc'],
      toasts: [said(1)],
      doc: 'd.nc',
      uncaught: [],
    });
  });

  it('R2 두 배 크기 파일은 가장 오래된 둘을 지워야 들어간다 — 알림은 지운 수를 담아 한 번', async () => {
    const b = capBackend(3 * S);
    const { app, store } = await filled(b);
    await open(app, store, 'big.nc', times(2));
    expect({ rows: recentRows(), removed: b.removed, toasts, doc: app.state().docName, uncaught }).toEqual({
      rows: ['big.nc', 'c.nc'],
      removed: ['a.nc', 'b.nc'],
      toasts: [said(2)],
      doc: 'big.nc',
      uncaught: [],
    });
  });

  it('R3 넣기가 늘 거절되면(지운 크기가 새 크기만큼인데도 거절) 하나만 지우고 그만둔다 — 문서는 열림, 알림 한 번', async () => {
    const b = capBackend(3 * S);
    const { app, store } = await filled(b);
    b.always = 'QuotaExceededError';
    await open(app, store, 'full.nc');
    expect({ rows: recentRows(), removed: b.removed, toasts, doc: app.state().docName, uncaught }).toEqual({
      rows: ['c.nc', 'b.nc'],
      removed: ['a.nc'],
      toasts: [said(1)],
      doc: 'full.nc',
      uncaught: [],
    });
  });

  it('R4 대조: 지울 것이 없으면(첫 파일도 못 넣음) 지우기·알림 0 — 문서는 열림', async () => {
    const b = capBackend(S - 1);
    const store = new WatchedStore(b);
    const app = makeApp(store);
    await open(app, store, 'a.nc');
    expect({ rows: recentRows(), removed: b.removed, toasts, doc: app.state().docName, uncaught }).toEqual({ rows: [], removed: [], toasts: [], doc: 'a.nc', uncaught: [] });
  });

  it('R5 대조: 저장 공간 부족이 아닌 거절(SecurityError)은 지우지 않는다 — 목록 그대로·알림 0', async () => {
    const b = capBackend(3 * S);
    const { app, store } = await filled(b);
    b.always = 'SecurityError';
    await open(app, store, 'x.nc');
    expect({ rows: recentRows(), removed: b.removed, toasts, doc: app.state().docName, uncaught }).toEqual({
      rows: ['c.nc', 'b.nc', 'a.nc'],
      removed: [],
      toasts: [],
      doc: 'x.nc',
      uncaught: [],
    });
  });

  it('R6 새 파일이 용량보다 크면 지울 것이 없을 때까지 지우고 그만둔다 — 문서는 열림, 알림 한 번(지운 수)', async () => {
    const b = capBackend(3 * S);
    const { app, store } = await filled(b);
    await open(app, store, 'huge.nc', times(4));
    expect({ rows: recentRows(), removed: b.removed, toasts, doc: app.state().docName, uncaught }).toEqual({
      rows: [],
      removed: ['a.nc', 'b.nc', 'c.nc'],
      toasts: [said(3)],
      doc: 'huge.nc',
      uncaught: [],
    });
  });

  it('T 새 원문은 사전 넷에 — 값에 한글 0·{0} 그대로', () => {
    const got = ['en', 'ja', 'zh-CN', 'de'].map((l) => {
      const v = (JSON.parse(read(`site/locales/${l}.json`)) as Record<string, unknown>)[KEY];
      return `${l}: ${typeof v === 'string' && !/[가-힣]/.test(v) && v.includes('{0}') ? 'ok' : String(v)}`;
    });
    expect(got).toEqual(['en: ok', 'ja: ok', 'zh-CN: ok', 'de: ok']);
  });
});
