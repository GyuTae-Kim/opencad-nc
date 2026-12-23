// @vitest-environment jsdom
/**
 * 508차 가드(진짜 앱 — 앱 코드 0): 321차가 남긴 둘을 근거로 풀었다 — 둘 다 지금 꼴과 같다.
 * ① 2.2.6 시간 초과(AAA) 판단 거리 — WCAG Understanding 2.2.6: 「Users are warned of the duration of any user inactivity that could cause data loss」,
 *   「the data is preserved for more than 20 hours when the user does not take any actions」, 「only applies to timeouts that are within the content
 *   provider's knowledge or control」. 앱은 최근 문서·설정을 시간으로 지우지 않는다(브라우저가 지우는 때는 20시간 넘게 남거나·무활동이 아니거나·창을 닫음,
 *   되돌리기 알림은 사용자가 ✕로 지운 뒤 — 무활동 아님, 60 MB 한도는 크기). → 21시간·30일 전 최근 문서가 목록에 남고 열린다.
 * ② `navigator.storage.persist()` 칸(사용자 결정 거리) — web.dev Persistent storage: 「The best time to request your storage be marked as persistent is
 *   when you save critical user data」·「Do not ask for persistent storage on page load」. NC가 저장하는 것은 원본이 따로 있는 파일 사본과 다시 넣을 수 있는
 *   설정뿐이라 부를 때가 없다 → 세우기·목록·최근 문서 열기 동안 persist·persisted 부름 0(expiry321은 persist만 셈).
 * 파일 끝: 전역 가짜·navigator.storage를 되돌린다(ci-guard 18·19번 — 앱 시계는 tests/file-end-timers.ts·useSimTimers).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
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
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore, recentId, type RecentEntry } from '../../src/app/recent';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 앱이 기다리는 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다
useSimTimers();

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 최근 문서 셋 — 이름과 지난 시간(앱이 시간으로 지우지 않으면 셋 모두 남는다) */
const AGES = [
  ['new.nc', 60_000],
  ['old21h.nc', 21 * HOUR],
  ['old30.nc', 30 * DAY],
] as const;
const NAMES = AGES.map(([n]) => n);

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 가짜 navigator.storage(부름 수) — 파일 끝에 되돌린다 */
const storageCalls = { persist: 0, persisted: 0 };
const fakeStorage = {
  persist: async (): Promise<boolean> => (storageCalls.persist++, false),
  persisted: async (): Promise<boolean> => (storageCalls.persisted++, false),
  estimate: async (): Promise<{ usage: number; quota: number }> => ({ usage: 0, quota: 1e9 }),
};
const hadStorage = Object.getOwnPropertyDescriptor(navigator, 'storage');

class IdleWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
}
const PROGRAM = 'G21 G90\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG0 Z5\nM30\n';
const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
function seeded(now: number): MemoryBackend {
  const b = memoryBackend();
  for (const [name, ago] of AGES) {
    const data = enc(`${PROGRAM}(${name})\n`);
    const entry: RecentEntry = { id: recentId(name, data.byteLength), name, size: data.byteLength, time: now - ago };
    b.entries.set(entry.id, { entry, data });
  }
  return b;
}
/** 조건을 마감 시간까지 기다린다(ci-guard 13번 — 한 바퀴는 setTimeout 0: sleeps336 고정 대기 합 예산을 늘리지 않음) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 0));
  }
  return true;
}
const rows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
const rowOf = (name: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('.recent-list .recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === name) ?? null;

/** 최근 문서 셋을 둔 진짜 앱을 세우고 목록이 셋이 될 때까지 기다린다 */
async function start(): Promise<{ app: NcViewerApp; b: MemoryBackend }> {
  const b = seeded(Date.now());
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(b) });
  expect(await until(() => rows().length === NAMES.length)).toBe(true);
  return { app, b };
}
async function openRecent(app: NcViewerApp, name: string): Promise<boolean> {
  rowOf(name)?.querySelector<HTMLButtonElement>('.recent-open')?.click();
  return until(() => app.state().docName === name && !app.state().busy);
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  Object.defineProperty(navigator, 'storage', { configurable: true, get: () => fakeStorage });
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  if (hadStorage) Object.defineProperty(navigator, 'storage', hadStorage);
  else delete (navigator as { storage?: unknown }).storage;
  localStorage.clear();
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
  vi.stubGlobal('Worker', IdleWorker);
  localStorage.clear();
  uncaught.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('508차 — 2.2.6 시간 초과·persist 칸(321차 거리) 진짜 앱 가드: 지금 꼴과 같음', () => {
  it('E1 2.2.6: 21시간·30일 전 최근 문서도 목록에 남는다 — 앱은 시간으로 지우지 않음(시각 차례 그대로)', async () => {
    await start();
    expect([rows(), uncaught]).toEqual([NAMES, []]);
  });

  it('E2 2.2.6: 30일 전 최근 문서가 열리고 저장소 항목 셋이 그대로', async () => {
    const { app, b } = await start();
    const opened = await openRecent(app, 'old30.nc');
    const kept = [...b.entries.values()].map((v) => v.entry.name).sort();
    expect([opened, app.state().docName, kept, uncaught]).toEqual([true, 'old30.nc', [...NAMES].sort(), []]);
  });

  it('E3 persist: 세우기·목록·최근 문서 열기 동안 persist·persisted 부름 0 — 페이지 열 때 묻지 않고, 저장하는 것이 critical user data가 아님', async () => {
    const before = { ...storageCalls };
    const { app } = await start();
    const opened = await openRecent(app, 'new.nc');
    const used = { persist: storageCalls.persist - before.persist, persisted: storageCalls.persisted - before.persisted };
    expect([opened, used, uncaught]).toEqual([true, { persist: 0, persisted: 0 }, []]);
  });
});
