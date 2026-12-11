// @vitest-environment jsdom
/**
 * 516차: 해석 워커를 만든 뒤 곧 error 사건으로 실패하는 길(515차가 실기 몫으로 남긴 것)과 327차 판단 거리 둘(해석 워커 줄서기·단축키 창 조각을 받는 동안 거둘 길).
 * - W (고침) 출처 null 틀(sandbox에 allow-same-origin 없음): Chrome은 Worker 만들기가 SecurityError를 던지지만(291차 원문 길), Firefox 45부터는 만들기가 되고
 *   곧 error 사건이 온다(Mozilla 버그 1241888 — 「no longer throws a SecurityError on the Worker constructor」). 전에는 그 사건이 289차 「새 버전 … 새로 고친 뒤」
 *   (새로 고쳐도 같은 틀이라 풀리지 않음)나 사건 글 날 글(「Failed to load script …」)이 됐다 — 출처가 null(MDN `origin` — 「not a scheme/host/port tuple … "null"」)이면
 *   어떤 error 사건이든 받기 실패라 291차 원문(같은 안내)으로. 대조: 만들 때 SecurityError(291차 그대로)·출처 있음(289차 그대로)·messageerror(240차 그대로), 바쁨 표시는 모두 내려감.
 * - Q1 (가드) 해석 워커 줄서기: 335차가 이미 앞 요청이 돌면 워커를 끝내고(MDN `terminate()` — 「stopped at once」) 새 워커로 — 끝낸 워커의 늦은 사건은 버림.
 * - Q2 (가드) 단축키 창: 결정(12-11 — 사용자가 부른 창, 조각은 미리 담은 작은 파일이라 NN/g 1초 안) — 받는 동안 다시 눌러도 창 하나.
 * 뷰어 코어는 가짜, 워커는 가짜 Worker(만든 뒤 마이크로태스크로 사건), rAF는 손으로 돌리는 줄, 기다림은 `vi.waitFor`(마감 안 조건 — ci-guard 13번·sleeps336),
 * 앱이 받는 조각은 미리(5번), 깎기 시계는 시험 끝에 비우고(18번) 가짜는 되돌린다(19번).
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

import { NcViewerApp } from '../../src/app/app';
import { loadPanelInfo } from '../../src/app/panel';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

useSimTimers();

// ───────────────────────── 가짜 Worker(만든 뒤 마이크로태스크로 실패 사건 — 받기 실패 꼴) ─────────────────────────

type Fail = 'none' | 'throw' | 'load' | 'loadMsg' | 'msgerr';
interface Posted {
  type: string;
  id?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  static made: FakeWorker[] = [];
  /** 만들 때 꼴: throw = SecurityError(Chrome 꼴), load = 글 없는 error, loadMsg = 글 든 ErrorEvent, msgerr = messageerror */
  static fail: Fail = 'none';
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  readonly posted: Posted[] = [];
  terminated = false;
  constructor(_url: unknown, readonly opts: { name?: string } = {}) {
    const fail = FakeWorker.fail;
    if (fail === 'throw') throw new DOMException("Failed to construct 'Worker': Script at 'https://example.test/opencad-nc/assets/parse.worker.js' cannot be accessed from origin 'null'.", 'SecurityError');
    FakeWorker.made.push(this);
    if (fail === 'load') queueMicrotask(() => this.onerror?.(new Event('error')));
    else if (fail === 'loadMsg') queueMicrotask(() => this.onerror?.(new ErrorEvent('error', { message: 'Failed to load script (nsresult = 0x805303f4)' })));
    else if (fail === 'msgerr') queueMicrotask(() => this.onmessageerror?.(new Event('messageerror')));
  }
  postMessage(msg: Posted): void {
    this.posted.push(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
}
/** 해석 워커처럼 받은 마지막 요청을 해석해 결과를 보낸다(parse.worker.ts open과 같은 길) */
function reply(w: FakeWorker): void {
  const req = w.posted.at(-1)!;
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []);
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
}

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function runFrames(): void {
  for (let k = 0; k < 10 && frames.size; k++) {
    const now = [...frames.values()];
    frames.clear();
    const t = performance.now();
    for (const cb of now) cb(t);
  }
}
/** 조건이 설 때까지(마감 8초 — 그 사이 손 rAF 줄을 돌림) */
const until = (ok: () => boolean): Promise<void> =>
  vi.waitFor(
    () => {
      runFrames();
      if (!ok()) throw new Error('아직');
    },
    { timeout: 8000, interval: 5 },
  );
const bytes = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
const PROG = ['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F600', 'G1 X10', 'G1 Y10', 'G0 Z5', 'M30', ''].join('\n');

/** 291차 원문(출처 null 틀 — 새 탭에서 열어야 풀림) */
const BLOCKED = '이 페이지 안에서는 파일을 열 수 없습니다. 앱을 새 탭에서 직접 여십시오.';
/** 289차 원문(새 판 배포 뒤 옛 탭 — 새로 고침이 풀이) */
const GONE = '워커를 받지 못했습니다. 앱의 새 버전이 나왔을 수 있으니 새로 고친 뒤 다시 하십시오.';
/** 240차 원문(결과를 풀지 못함 — 메모리) */
const CRASHED = '해석 워커가 멈췄습니다(메모리가 모자랄 수 있습니다)';

/** 첫 파일을 연다 — 실패면 시작 화면 오류 칸 글·날 글 보임·바쁨 표시 */
async function openOnce(fail: Fail, sandboxed: boolean): Promise<{ ok: boolean; text: string; raw: boolean; busy: unknown[] }> {
  FakeWorker.fail = fail;
  if (sandboxed) vi.stubGlobal('origin', 'null');
  const root = document.getElementById('app')!;
  const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
  const ok = await app.openBuffer('s.nc', bytes(PROG));
  runFrames();
  const text = root.querySelector('.start-error:not([hidden])')?.textContent ?? '';
  const raw = /Failed to|nsresult|SecurityError|origin 'null'/.test(document.body.textContent ?? '');
  const busy = [app.state().busy, !!root.querySelector('.busy:not([hidden])'), root.classList.contains('is-busy'), document.querySelectorAll('[aria-busy="true"]').length];
  return { ok, text, raw, busy };
}
const IDLE = [false, false, false, 0];

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
  await import('../../src/app/shortcuts');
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
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.made = [];
  FakeWorker.fail = 'none';
  frames.clear();
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
});
afterEach(() => {
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝(ci-guard 19번): 손 rAF 줄·가짜를 비운다(시계는 setupFiles가 비운다)
  frames.clear();
  FakeWorker.made = [];
  FakeWorker.fail = 'none';
  vi.unstubAllGlobals();
});

describe('516차 워커를 만든 뒤 곧 error 사건 — 출처 null 틀은 291차 원문', () => {
  it('W1 출처 null + 글 없는 error 사건(Firefox 꼴): 291차 원문(새로 고침 안내 아님)·날 글 0·바쁨 표시 내려감', async () => {
    const r = await openOnce('load', true);
    expect([r.ok, r.text.includes(BLOCKED), r.text.includes('새로 고친 뒤'), r.raw, r.busy]).toEqual([false, true, false, false, IDLE]);
  });

  it('W2 출처 null + 글 든 ErrorEvent(「Failed to load script …」): 291차 원문·날 글 0·바쁨 표시 내려감', async () => {
    const r = await openOnce('loadMsg', true);
    expect([r.ok, r.text.includes(BLOCKED), r.raw, r.busy]).toEqual([false, true, false, IDLE]);
  });

  it('W3 대조 출처 null + 만들 때 SecurityError(Chrome 꼴 — 291차 길 그대로): 291차 원문·날 글 0', async () => {
    const r = await openOnce('throw', true);
    expect([r.ok, r.text.includes(BLOCKED), r.raw, r.busy]).toEqual([false, true, false, IDLE]);
  });

  it('W4 대조 출처 있음 + 글 없는 error 사건(새 판 배포 뒤 옛 탭): 289차 원문 그대로', async () => {
    const r = await openOnce('load', false);
    expect([r.ok, r.text.includes(GONE), r.text.includes(BLOCKED), r.raw, r.busy]).toEqual([false, true, false, false, IDLE]);
  });

  it('W5 대조 출처 null + messageerror(받기 실패 아님 — 결과를 풀지 못함): 240차 원문 그대로', async () => {
    const r = await openOnce('msgerr', true);
    expect([r.ok, r.text.includes(CRASHED), r.text.includes(BLOCKED), r.raw, r.busy]).toEqual([false, true, false, false, IDLE]);
  });
});

describe('516차 327차 판단 거리 — 가드', () => {
  it('Q1 해석 워커 줄서기(335차 꼴): A 해석 중 B 열기 → A 워커 끝냄·B는 새 워커, 끝낸 A 워커의 늦은 error·messageerror는 버림 → B 열림·오류 0', async () => {
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
    const pa = app.openBuffer('a.nc', bytes(PROG));
    await until(() => FakeWorker.made.length === 1 && FakeWorker.made[0]!.posted.length === 1);
    const pb = app.openBuffer('b.nc', bytes(PROG));
    await until(() => FakeWorker.made.length === 2 && FakeWorker.made[1]!.posted.length === 1);
    const [wa, wb] = FakeWorker.made as [FakeWorker, FakeWorker];
    wa.onerror?.(new Event('error'));
    wa.onmessageerror?.(new Event('messageerror'));
    reply(wb);
    const [a, b] = await Promise.all([pa, pb]);
    runFrames();
    const shown = [document.querySelectorAll('.toast.error').length, !!root.querySelector('.start-error:not([hidden])'), (document.body.textContent ?? '').includes('워커')];
    expect([a, b, wa.terminated, wb.terminated, app.state().docName, shown]).toEqual([false, true, true, false, 'b.nc', [0, false, false]]);
  });

  it('Q2 단축키 창(결정 12-11 — 받는 동안 거두지 않음): 받는 동안 두 번 열어도 창 하나', async () => {
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
    const open = (): void => (app as unknown as { openShortcuts(): void }).openShortcuts();
    open();
    open();
    await until(() => document.querySelectorAll('[aria-modal="true"]').length > 0);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(document.querySelectorAll('[aria-modal="true"]').length).toBe(1);
  });
});
