// @vitest-environment jsdom
/**
 * 472차: 245차가 남긴 것 — 뒤 열기를 시작한 뒤에도 앞 열기의 기다림 안에서 바로 내는 실패 글(고른 파일이 이진 파일·파일을 읽지 못함·예제 조각을 받지 못함)이
 * 새로 연 문서 위에 떴다(app.ts openFile·openSample — 실패 알림이 차례 견줌(loadSeq·openTurn)보다 앞). 목록·공유·최근 문서 내용·주소·여러 파일 열기의 실패 글은 견줌 뒤라 뜨지 않았다.
 * 기준: 뒤 열기가 시작했으면(또는 Esc로 멈췄으면) 버린 앞 열기의 실패는 알리지 않는다 — 뒤 문서 그대로·오류 알림 0·오류 칸 비움. 겹침 없는 실패는 그대로 알린다(대조).
 * 진짜 앱(뷰어 코어는 가짜, 해석은 같은 스레드 — overlap245 꼴). 끝나는 때는 붙잡아 둔 약속으로 정하고, 기다림은 시계 한 차례·마감 시간 안 조건(ci-guard 13번).
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ctl = vi.hoisted(() => ({
  /** 예제 조각 공장의 문(받기 끝을 시험이 정한다) */
  sample: null as Promise<void> | null,
  /** 예제 조각 받기 실패(공장이 던지면 캐시되지 않아 다음 받기가 공장을 다시 부른다 — overlap245 꼴) */
  sampleFail: false,
}));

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
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      return parseForView(
        name,
        new Uint8Array(data),
        (opts ?? {}) as object,
        () => {},
        extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })),
      );
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});
vi.mock('../../src/view/sample', async (importOriginal) => {
  if (ctl.sample) await ctl.sample;
  if (ctl.sampleFail) throw new TypeError('Failed to fetch dynamically imported module: /assets/sample.js');
  return importOriginal();
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { browserFocus } from './focus-rules';
import { memoryBackend } from './recent-memory';

const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;

// ───────────────────────── 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 시계 한 차례(처리 안 된 거부는 다음 시계 차례에 알려진다) */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const errorToasts = (): Element[] => [...document.querySelectorAll('.toasts > .toast.error')];
/** 열기 뒤 상태: [문서 이름, 오류 알림 수, 오류 칸이 비었는지, 잡히지 않은 예외] */
const seen = (app: NcViewerApp): unknown[] => [app.state().docName, errorToasts().length, app.state().error === null, [...uncaught]];

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 앞 문서(base.nc)를 연 앱 — 문서가 있을 때 실패는 오류 알림으로 뜬다 */
async function setup(): Promise<NcViewerApp> {
  const app = makeApp();
  expect(await app.openBuffer('base.nc', bytes(PROGRAM))).toBe(true);
  return app;
}
/** 고른 파일 흉내 — 앞부분(slice)·통째 읽기가 끝나는 때와 결과를 시험이 정한다(큰 파일 읽기 — overlap245 slowFile 꼴) */
function heldFile(name: string): { file: File; resolve: (b: ArrayBuffer) => void; reject: (e: Error) => void } {
  let ok!: (b: ArrayBuffer) => void;
  let no!: (e: Error) => void;
  const got = new Promise<ArrayBuffer>((r, j) => {
    ok = r;
    no = j;
  });
  const file = { name, size: 64, slice: () => ({ arrayBuffer: () => got }), arrayBuffer: () => got } as unknown as File;
  return { file, resolve: ok, reject: no };
}

const KINDS = ['이진 파일', '읽기 실패', '예제 조각 받기 실패'] as const;
type Kind = (typeof KINDS)[number];
/** 앞 열기를 시작한다 — 기다림은 fail까지 붙잡아 두고, fail이 그 기다림을 실패로 끝낸다 */
function start(kind: Kind, app: NcViewerApp): { done: Promise<boolean>; fail: () => void } {
  switch (kind) {
    case '이진 파일': {
      // 모르는 확장자 — 앞부분(0 바이트)을 보고 이진 파일로 막는다
      const f = heldFile('photo.jpg');
      return { done: app.openFile(f.file), fail: () => f.resolve(new ArrayBuffer(64)) };
    }
    case '읽기 실패': {
      const f = heldFile('first.nc');
      return { done: app.openFile(f.file), fail: () => f.reject(new Error('NotReadableError')) };
    }
    case '예제 조각 받기 실패': {
      let open!: () => void;
      ctl.sample = new Promise<void>((r) => (open = r));
      return {
        done: app.openSample(),
        fail: () => {
          ctl.sampleFail = true;
          ctl.sample = null;
          open();
        },
      };
    }
  }
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — overlap245 꼴). 예제 조각은 공장 뒤라 받지 않는다(받으면 캐시되어 붙잡을 수 없다)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/sim');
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
      onmessage = null;
      onerror = null;
      postMessage(): void {}
      terminate(): void {}
    },
  );
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  // 예제 조각 받기 실패는 console.error로도 남긴다(openFailed) — 시험 출력만 조용히
  vi.spyOn(console, 'error').mockImplementation(() => {});
  browserFocus();
  uncaught.length = 0;
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
});
afterEach(() => {
  ctl.sample = null;
  ctl.sampleFail = false;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('472차 버린 앞 열기의 실패 글 — 뒤 열기가 시작했으면 새 문서 위에 알리지 않는다', () => {
  it.each(KINDS)('%s: 앞 열기가 기다리는 사이 뒤 파일을 다 열고 앞 기다림이 실패로 끝남 → 앞 열기는 버림·뒤 문서 그대로·오류 알림 0·오류 칸 비움', async (kind) => {
    const app = await setup();
    const first = start(kind, app);
    const later = heldFile('later.nc');
    const opened = app.openFile(later.file);
    later.resolve(bytes(PROGRAM));
    const second = await opened;
    first.fail();
    const dropped = await first.done;
    await tick();
    expect([dropped, second, ...seen(app)]).toEqual([false, true, 'later.nc', 0, true, []]);
  });
});

describe('472차 대조 — 그대로인 것', () => {
  it.each(KINDS)('%s 겹침 없이 한 번: 실패를 알린다(앞 문서 그대로·오류 알림 1·오류 칸 채움)', async (kind) => {
    const app = await setup();
    const first = start(kind, app);
    first.fail();
    const ok = await first.done;
    await tick();
    expect([ok, ...seen(app)]).toEqual([false, 'base.nc', 1, false, []]);
  });

  it('여러 파일 열기(openFiles)는 이미 차례 견줌 뒤에 알린다 — 겹친 뒤 모두 읽지 못해도 알리지 않음(뒤 문서 그대로)', async () => {
    const app = await setup();
    const a = heldFile('a.nc');
    const b = heldFile('b.nc');
    const first = app.openFiles([a.file, b.file]);
    const later = heldFile('later.nc');
    const opened = app.openFile(later.file);
    later.resolve(bytes(PROGRAM));
    const second = await opened;
    a.reject(new Error('NotReadableError'));
    // 차례로 읽으면 b는 a 뒤에 읽기 시작한다 — 거부를 받을 곳이 생긴 뒤에 끝낸다
    await tick();
    b.reject(new Error('NotReadableError'));
    const dropped = await first;
    await tick();
    expect([dropped, second, ...seen(app)]).toEqual([false, true, 'later.nc', 0, true, []]);
  });
});
