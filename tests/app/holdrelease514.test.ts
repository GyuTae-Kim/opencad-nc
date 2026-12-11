// @vitest-environment jsdom
/**
 * 514차(리드 확인 결함 — 떼어진 알림의 시계가 지운 사본을 쥠): dom.ts dropToast는 알림 칸만 떼고(el.remove) 그 칸의 멈춤 도우미(230차 holdOpen) 시계와
 *   숨은 탭 once 듣기(271차)를 남겼다. 그래서 되돌리기 알림(512·513차 — 24시간)을 ✕·「되돌리기」·알림 넷 한도·같은 글로 떼어도 시계가 24시간 동안 떼어진 칸과
 *   그 「되돌리기」 함수(지운 사본·앞 값)를 쥐었다. 넷 한도가 새 알림 자신을 빼면(오류 넷 뒤 새 안내 — 147차) 뺀 뒤에 시계를 걸었다.
 *   STEP dom.ts pushToast의 drop(297차 — 알림이 빠질 때 시계·visibilitychange 듣기를 뗌)과 같은 꼴: 떼는 길이 그 칸의 멈춤을 거둔다.
 *   진짜 앱(remain512 틀 — 가짜 뷰어·최근 문서 메모리 바탕)에서 가짜 시계 남은 수(60초를 두 번 넘겨 짧은 시계를 비운 뒤 — 24시간 시계만 남음)를
 *   알림 띄우기 전 값과 견준다. 꼴마다 it 따로.
 * 파일 끝: 가짜 시계·전역 가짜·숨김 속성을 되돌린다(ci-guard 18·19번 — 앱 시계는 tests/file-end-timers.ts·useSimTimers).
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
import { toast, undoToast } from '../../src/app/dom';
import { RecentStore, recentId, type RecentEntry } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 앱이 기다리는 깎기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다
useSimTimers();

const DAY = 24 * 60 * 60 * 1000;
const PROGRAM = 'G21 G90\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG0 Z5\nM30\n';
const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
/** 앱이 쓰는 원문(사전 열쇠) */
const UNDO = '되돌리기';
const REMOVED = '{0}: 최근 문서에서 지웠습니다.';
const SAME = '같은 글의 되돌리기 알림';

// ───────────────────────── 앱·관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 탭 숨김(holdOpen이 읽는 document.hidden — 파일 끝에 속성을 지워 원래 값으로) */
let hidden = false;

/** 깎기 워커 대신: 받기만 한다 */
class IdleWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
}
/** 조건을 마감 시간까지 기다린다(ci-guard 13번 — 고정 대기 0) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 0));
  }
  return true;
}
/** 가짜 시계 동안 앱의 약속 고리만 비운다(마이크로태스크만 — ci-guard 13번 예외) */
async function flush(): Promise<void> {
  for (let i = 0; i < 200; i++) await Promise.resolve();
}
const rows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
const rowOf = (name: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('.recent-list .recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === name) ?? null;
/** 첫 마디 글이 text인 알림들 */
const toastsOf = (text: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.toasts > .toast')].filter((t) => t.firstChild?.textContent === text);
const undoOf = (t: HTMLElement | null | undefined): HTMLButtonElement | null => [...(t?.querySelectorAll<HTMLButtonElement>('.toast-act') ?? [])].find((b) => b.textContent === UNDO) ?? null;
const removedText = REMOVED.replace('{0}', 'c.nc');

const A = enc(PROGRAM);
const B = enc(`${PROGRAM}(b)\n`);
const C = enc(`${PROGRAM}(c c)\n`);
const entry = (name: string, data: ArrayBuffer, time: number): RecentEntry => ({ id: recentId(name, data.byteLength), name, size: data.byteLength, time });

/** 짧은 시계(알림 4초·앱 기다림)를 비운 뒤 남은 가짜 시계 수 — 24시간 시계만 남는다 */
async function settle(): Promise<number> {
  vi.advanceTimersByTime(60_000);
  await flush();
  vi.advanceTimersByTime(60_000);
  await flush();
  return vi.getTimerCount();
}
/** 앱(최근 문서 a·b·c)을 세우고 목록이 선 뒤 가짜 시계 — 알림 띄우기 전 남은 수 */
async function start(): Promise<number> {
  const b = memoryBackend();
  for (const [e, d] of [
    [entry('a.nc', A, 3000), A],
    [entry('b.nc', B, 2000), B],
    [entry('c.nc', C, 1000), C],
  ] as const)
    b.entries.set(e.id, { entry: { ...e }, data: d });
  document.body.innerHTML = '<div id="app"></div>';
  new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(b) });
  expect(await until(() => rows().length === 3)).toBe(true);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  return settle();
}
/** c.nc 줄의 ✕ — 되돌리기 알림(있으면) */
async function removeC(): Promise<HTMLElement | undefined> {
  rowOf('c.nc')!.querySelector<HTMLButtonElement>('.recent-del')!.click();
  await flush();
  return toastsOf(removedText)[0];
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  Reflect.deleteProperty(document, 'hidden');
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
  uncaught.length = 0;
  hidden = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('514차 떼어진 알림의 멈춤 거두기(진짜 앱 — 가짜 시계 남은 수를 알림 띄우기 전과 견줌)', () => {
  it('Z0 대조 — 그냥 두면 되돌리기 알림과 그 시계 하나가 남고, 24시간이 되면 알림과 시계가 함께 사라진다', async () => {
    const base = await start();
    const shown = !!undoOf(await removeC());
    const open = (await settle()) - base;
    vi.advanceTimersByTime(DAY);
    await flush();
    const after = (await settle()) - base;
    expect({ shown, open, kept: toastsOf(removedText).length, after, uncaught }).toEqual({ shown: true, open: 1, kept: 0, after: 0, uncaught: [] });
  });

  it('Z1 ✕로 닫은 되돌리기 알림의 24시간 시계가 남지 않는다', async () => {
    const base = await start();
    (await removeC())!.querySelector<HTMLButtonElement>('.toast-x')!.click();
    await flush();
    const left = (await settle()) - base;
    expect({ kept: toastsOf(removedText).length, left, uncaught }).toEqual({ kept: 0, left: 0, uncaught: [] });
  });

  it('Z2 「되돌리기」로 닫으면 목록이 돌아오고 그 알림의 시계가 남지 않는다', async () => {
    const base = await start();
    undoOf(await removeC())!.click();
    await flush();
    const left = (await settle()) - base;
    expect({ rows: rows().length, left, uncaught }).toEqual({ rows: 3, left: 0, uncaught: [] });
  });

  it('Z3 알림 넷 한도로 빠진 되돌리기 알림의 시계가 남지 않는다(새 안내 넷)', async () => {
    const base = await start();
    await removeC();
    for (const n of [1, 2, 3, 4]) toast(`안내 ${n}`);
    const kept = toastsOf(removedText).length;
    const left = (await settle()) - base;
    expect({ kept, left, uncaught }).toEqual({ kept: 0, left: 0, uncaught: [] });
  });

  it('Z4 같은 글의 새 알림이 앞 알림을 떼면 앞 알림의 시계가 남지 않는다(알림·시계 하나씩)', async () => {
    const base = await start();
    undoToast(SAME, () => {});
    undoToast(SAME, () => {});
    await flush();
    const shown = toastsOf(SAME).length;
    const left = (await settle()) - base;
    expect({ shown, left, uncaught }).toEqual({ shown: 1, left: 1, uncaught: [] });
  });

  it('Z5 숨은 탭에서 시간이 된 알림을 ✕로 닫으면 다시 보일 때 새 시계를 걸지 않는다', async () => {
    const base = await start();
    const t = await removeC();
    hidden = true;
    vi.advanceTimersByTime(DAY);
    await flush();
    const kept = toastsOf(removedText).length;
    t!.querySelector<HTMLButtonElement>('.toast-x')!.click();
    await flush();
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    await flush();
    const left = (await settle()) - base;
    expect({ kept, left, uncaught }).toEqual({ kept: 1, left: 0, uncaught: [] });
  });

  it('Z6 오류 넷 뒤 새 되돌리기 알림이 넷 한도로 곧바로 빠져도(147차 — 안내부터 뺌) 그 시계가 남지 않는다', async () => {
    const base = await start();
    for (const n of [1, 2, 3, 4]) toast(`오류 ${n}`, 'error');
    const shown = !!(await removeC());
    const left = (await settle()) - base;
    expect({ shown, left, uncaught }).toEqual({ shown: false, left: 0, uncaught: [] });
  });
});
