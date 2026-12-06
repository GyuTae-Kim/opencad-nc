// @vitest-environment jsdom
/**
 * 350차(STEP 359차에서 온 꼴): PNG 저장이 코어 그림 만들기(toBlob)를 기다리는 사이 다른 파일을 열어 문서가 바뀌면
 * 떠난 문서의 그림을 앞 문서 이름(.png)으로 내려받고 「지금 화면을 PNG로 저장했습니다」 알림을 냈다(그 사이 보이는 것은 새 문서).
 * 이제 기다림 뒤 문서가 바뀌었으면 내려받기·임시 주소·알림·기록 없이 버린다 — 실패(그림 만들기 거절)도 떠난 문서면 오류 알림 없이 버림(335차 「늦은 결과·오류는 버림」 꼴).
 * 문서가 그대로면(뒤 열기 실패 — 앞 문서 남음, 같은 문서 다시 읽기 — 같은 문서 객체) 전과 같이 저장한다.
 * - ① A 저장(그림 붙잡음) → B 열기 → 그림 옴: 내려받기·임시 주소·「PNG」 알림 0, 그 뒤 B 저장은 b.png 하나(pngBusy 풀림)
 * - ② A 저장 → B 열기 → 그림 만들기 거절: 「그림을 저장하지 못했습니다」 알림 0
 * - ③ A 저장 → B 열기 실패(해석 오류): 문서 A 그대로 — a.png 하나·알림 하나
 * - ④ A 저장 → A 다시 읽기: 같은 문서 — a.png 하나·알림 하나
 * 뷰어 코어(WebGL)는 가짜(그림을 붙잡는 문), 해석 워커는 받은 요청을 적는 가짜 Worker(race327 꼴). 기다림은 마감 시간 안 조건으로(ci-guard 13번).
 */
import { Blob as NodeBlob } from 'node:buffer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  /** PNG 그림 만들기(코어 toBlob)를 붙잡는 문과 부른 수 */
  const png = { blob: null as Promise<Blob> | null, calls: 0 };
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
    toBlob(): Promise<Blob> {
      png.calls++;
      return png.blob ?? Promise.resolve(new Blob(['png']));
    }
  }
  return { FakeViewer, png };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});

import { NcViewerApp } from '../../src/app/app';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const PROG_A = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const PROG_B = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-2 F200\nG1 X40 Y0\nG1 X40 Y30\nG0 Z5\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 있는 원문(app.ts savePng) */
const SAVED = '지금 화면을 PNG로 저장했습니다.';
const FAILED = '그림을 저장하지 못했습니다';

// ───────────────────────── 가짜 해석 Worker(race327 꼴) ─────────────────────────
interface Posted {
  type: string;
  id?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  readonly posted: Posted[] = [];
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
  }
  postMessage(msg: Posted): void {
    this.posted.push(msg);
  }
  terminate(): void {}
}
const parseWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-parse');
const parsePosted = (): number => parseWorkers().reduce((n, w) => n + w.posted.length, 0);

/** 시계 한 차례(처리 안 된 거부는 다음 시계 차례에 알려진다) */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
/** 조건이 설 때까지(마감 시간 — ci-guard 13번; 한 차례씩 넘겨 고정 대기 정적 합(sleeps336 예산)을 늘리지 않음) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await tick();
  }
  return true;
}

/** 해석 워커에 새 요청이 오면 답한다 — 해석 결과(parse.worker.ts open과 같은 길) 또는 오류 */
async function answer<T>(start: () => Promise<T>, error?: string): Promise<T> {
  const before = parsePosted();
  const p = start();
  expect(await until(() => parsePosted() > before), '해석 요청이 오지 않음').toBe(true);
  const w = parseWorkers().at(-1)!;
  const req = w.posted.at(-1)!;
  if (error) w.onmessage?.({ data: { id: req.id, type: 'error', message: error } });
  else w.onmessage?.({ data: { id: req.id, type: 'done', result: parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []) } });
  return p;
}
const open = (app: NcViewerApp, name: string, text: string, error?: string): Promise<boolean> => answer(() => app.openBuffer(name, bytes(text)), error);

/** 그림을 붙잡은 채 PNG 저장을 시작한다(코어 toBlob은 savePng 첫 기다림 앞에서 불린다) — 풀기(성공·실패)와 그 저장 */
function holdPng(app: NcViewerApp): { saving: Promise<void>; ok: (b: Blob) => void; no: (e: unknown) => void } {
  let ok!: (b: Blob) => void;
  let no!: (e: unknown) => void;
  fake.png.blob = new Promise<Blob>((r, j) => {
    ok = r;
    no = j;
  });
  const saving = app.savePng();
  fake.png.blob = null;
  return { saving, ok, no };
}

// ───────────────────────── 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
const toastsWith = (text: string): number => [...document.querySelectorAll('.toasts > .toast')].filter((t) => t.textContent?.includes(text)).length;
/** 내려받기(<a download> 누름)의 이름과 임시 주소를 만든 수 */
const downloads: string[] = [];
let urls = 0;

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

const urlApi = URL as unknown as { createObjectURL?: (b: Blob) => string; revokeObjectURL?: (u: string) => void };
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
  // PNG 저장의 임시 주소(jsdom에 없음)
  urlApi.createObjectURL = () => {
    urls++;
    return 'blob:pngleave350';
  };
  urlApi.revokeObjectURL = () => {};
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  delete urlApi.createObjectURL;
  delete urlApi.revokeObjectURL;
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
  // 프레임은 돌리지 않는다(이 시험이 보는 길은 프레임 없이 끝난다)
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('Blob', NodeBlob);
  FakeWorker.made = [];
  fake.png.blob = null;
  fake.png.calls = 0;
  downloads.length = 0;
  urls = 0;
  uncaught.length = 0;
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('350차 PNG 저장 — 그림을 기다리는 사이 문서가 바뀌면 떠난 문서의 결과를 버림', () => {
  it('① A 저장(그림 붙잡음) → B 열기 → 그림 옴: 내려받기·임시 주소·「PNG」 알림 0 — 그 뒤 B 저장은 b.png 하나(pngBusy 풀림)', async () => {
    const app = makeApp();
    expect(await open(app, 'a.nc', PROG_A)).toBe(true);
    const h = holdPng(app);
    expect(await open(app, 'b.nc', PROG_B)).toBe(true);
    h.ok(new Blob(['png-a']));
    await h.saving;
    await tick();
    const left = [app.state().docName, [...downloads], urls, toastsWith('PNG'), toastsWith(FAILED)];
    await app.savePng();
    await tick();
    expect([left, fake.png.calls, downloads, toastsWith(SAVED), uncaught]).toEqual([['b.nc', [], 0, 0, 0], 2, ['b.png'], 1, []]);
  });

  it('② A 저장 → B 열기 → 그림 만들기 거절(문맥 잃음 꼴): 「그림을 저장하지 못했습니다」·「PNG」 알림 0, 문서 B', async () => {
    const app = makeApp();
    expect(await open(app, 'a.nc', PROG_A)).toBe(true);
    const h = holdPng(app);
    expect(await open(app, 'b.nc', PROG_B)).toBe(true);
    h.no(new Error('WebGL context lost'));
    await h.saving;
    await tick();
    expect([app.state().docName, downloads, urls, toastsWith(FAILED), toastsWith('PNG'), uncaught]).toEqual(['b.nc', [], 0, 0, 0, []]);
  });

  it('③ A 저장 → B 열기 실패(해석 오류 — 문서 A 그대로) → 그림 옴: a.png 하나·저장 알림 하나(전과 같음)', async () => {
    const app = makeApp();
    expect(await open(app, 'a.nc', PROG_A)).toBe(true);
    const h = holdPng(app);
    expect(await open(app, 'b.nc', PROG_B, '해석 오류')).toBe(false);
    h.ok(new Blob(['png-a']));
    await h.saving;
    await tick();
    expect([app.state().docName, downloads, urls, toastsWith(SAVED), uncaught]).toEqual(['a.nc', ['a.png'], 1, 1, []]);
  });

  it('④ A 저장 → 같은 문서 다시 읽기(같은 문서 객체) → 그림 옴: a.png 하나·저장 알림 하나(전과 같음)', async () => {
    const app = makeApp();
    expect(await open(app, 'a.nc', PROG_A)).toBe(true);
    const h = holdPng(app);
    await answer(() => app.reparse({}));
    h.ok(new Blob(['png-a']));
    await h.saving;
    await tick();
    expect([app.state().docName, downloads, urls, toastsWith(SAVED), uncaught]).toEqual(['a.nc', ['a.png'], 1, 1, []]);
  });
});
