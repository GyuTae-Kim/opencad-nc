// @vitest-environment jsdom
/**
 * 473차: 253차가 남긴 것 — 여러 파일 가운데 일부만 못 읽으면 「읽지 않은 파일: …」 알림이 이름뿐이라(까닭 없음) 왜 빠졌는지 알 수 없었고,
 * 열린 작업에 파일 더하기(addFiles)는 모두 못 읽어도 그 알림뿐이었다(app.ts openFiles·addFiles — readFiles가 모은 까닭을 버림).
 * 기준: 그 알림에 파일 하나 열기와 같은 까닭을 이미 있는 원문으로 붙인다 — 이진 파일은 「{이름}: 글 파일이 아닌 이진 자료로 보입니다. …」,
 * 읽다 던진 파일은 처음 것의 「{이름}: 파일을 읽지 못했습니다({까닭}).」. 알림 수·종류(info)·열린 문서는 그대로.
 * 진짜 앱(뷰어 코어는 가짜, 해석은 같은 스레드 — stalefail472·overlap245 꼴). 기다림은 시계 한 차례(ci-guard 13번).
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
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

import { NcViewerApp } from '../../src/app/app';
import { BINARY_MESSAGE } from '../../src/app/format';
import { RecentStore } from '../../src/app/recent';
import { browserFocus } from './focus-rules';
import { memoryBackend } from './recent-memory';

const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 바른 NC 글 파일(앞부분·통째 읽기 — node File) */
const textFile = (name: string, text = PROGRAM): File => new File([text], name);
/** 모르는 확장자의 이진 파일(0 바이트 64개 — looksBinary) */
const binFile = (name: string): File => new File([new Uint8Array(64)], name);
/** 읽다 던지는 파일(앞부분·통째 읽기 모두 거부 — 권한 잃음·메모리 부족 흉내; 거부는 부를 때 만든다) */
function badFile(name: string): File {
  const no = (): Promise<ArrayBuffer> => Promise.reject(new Error('NotReadableError'));
  return { name, size: 64, slice: () => ({ arrayBuffer: no }), arrayBuffer: no } as unknown as File;
}
/** 파일 하나 열기·모두 못 읽은 여러 파일 열기와 같은 원문의 앞(까닭 글은 날 글 다룸에 맡김) */
const READ = (name: string): string => `${name}: 파일을 읽지 못했습니다(`;
const BIN = (names: string): string => `${names}: ${BINARY_MESSAGE}`;

// ───────────────────────── 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 시계 한 차례(처리 안 된 거부는 다음 시계 차례에 알려진다) */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const errorToasts = (): Element[] => [...document.querySelectorAll('.toasts > .toast.error')];
/** 「읽지 않은 파일」 안내 알림(info)의 글 */
const unread = (): string[] =>
  [...document.querySelectorAll('.toasts > .toast.info')].map((t) => t.textContent ?? '').filter((t) => t.includes('읽지 않은 파일'));

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 앞 문서(base.nc — NC 문서라 파일 더하기 길이 열림)를 연 앱 */
async function setup(): Promise<NcViewerApp> {
  const app = makeApp();
  expect(await app.openBuffer('base.nc', bytes(PROGRAM))).toBe(true);
  return app;
}

type Case = {
  name: string;
  run: (app: NcViewerApp) => Promise<boolean>;
  /** 열기·더하기 결과 */
  ok: boolean;
  /** 끝난 뒤 문서 이름 */
  doc: string;
  /** 알림 머리(그대로) */
  head: string;
  /** 알림에 들어야 할 까닭 글(앞) */
  why: string[];
};
const CASES: Case[] = [
  {
    name: '여러 파일 열기 — 일부 읽다 던짐',
    run: (app) => app.openFiles([textFile('main.nc'), badFile('bad.nc')]),
    ok: true,
    doc: 'main.nc',
    head: '읽지 않은 파일: bad.nc',
    why: [READ('bad.nc')],
  },
  {
    name: '여러 파일 열기 — 일부 이진',
    run: (app) => app.openFiles([textFile('main.nc'), binFile('photo.jpg')]),
    ok: true,
    doc: 'main.nc',
    head: '읽지 않은 파일: photo.jpg',
    why: [BIN('photo.jpg')],
  },
  {
    name: '여러 파일 열기 — 이진·읽기 실패 섞임',
    run: (app) => app.openFiles([textFile('main.nc'), binFile('photo.jpg'), badFile('bad.nc')]),
    ok: true,
    doc: 'main.nc',
    head: '읽지 않은 파일: photo.jpg, bad.nc',
    why: [BIN('photo.jpg'), READ('bad.nc')],
  },
  {
    name: '파일 더하기 — 모두 읽다 던짐',
    run: (app) => app.addFiles([badFile('sub.nc')]),
    ok: false,
    doc: 'base.nc',
    head: '읽지 않은 파일: sub.nc',
    why: [READ('sub.nc')],
  },
  {
    name: '파일 더하기 — 모두 이진',
    run: (app) => app.addFiles([binFile('photo.jpg')]),
    ok: false,
    doc: 'base.nc',
    head: '읽지 않은 파일: photo.jpg',
    why: [BIN('photo.jpg')],
  },
  {
    name: '파일 더하기 — 일부 이진',
    run: (app) => app.addFiles([textFile('sub.nc'), binFile('photo.jpg')]),
    ok: true,
    doc: 'base.nc',
    head: '읽지 않은 파일: photo.jpg',
    why: [BIN('photo.jpg')],
  },
];

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — stalefail472 꼴)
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
  browserFocus();
  uncaught.length = 0;
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('473차 「읽지 않은 파일」 알림의 까닭 — 파일 하나 열기와 같은 원문을 붙인다', () => {
  it.each(CASES)('$name: 알림 하나·머리 그대로·까닭 글이 듦·문서 그대로', async (c) => {
    const app = await setup();
    const ok = await c.run(app);
    await tick();
    const notes = unread();
    expect([
      ok,
      app.state().docName,
      notes.length,
      notes.map((t) => t.includes(c.head)),
      c.why.map((w) => notes.some((t) => t.includes(w))),
      errorToasts().length,
      uncaught,
    ]).toEqual([c.ok, c.doc, 1, [true], c.why.map(() => true), 0, []]);
  });
});

describe('473차 대조 — 그대로인 것', () => {
  it('모두 바른 파일: 「읽지 않은 파일」 알림 0', async () => {
    const app = await setup();
    const ok = await app.openFiles([textFile('main.nc'), textFile('sub.nc', 'G0 X1\n')]);
    await tick();
    expect([ok, unread().length, errorToasts().length, uncaught]).toEqual([true, 0, 0, []]);
  });

  it('여러 파일 열기가 모두 못 읽음: 오류 칸에 처음 던진 파일의 읽기 실패 글(253차 그대로)·「읽지 않은 파일」 알림 0', async () => {
    const app = await setup();
    const ok = await app.openFiles([binFile('photo.jpg'), badFile('bad.nc')]);
    await tick();
    expect([ok, app.state().docName, app.state().error?.startsWith(READ('bad.nc')), unread().length, errorToasts().length, uncaught]).toEqual([
      false,
      'base.nc',
      true,
      0,
      1,
      [],
    ]);
  });

  it('파일 하나 열기 읽기 실패: 오류 칸에 까닭(그대로)·「읽지 않은 파일」 알림 0', async () => {
    const app = await setup();
    const ok = await app.openFile(badFile('bad.nc'));
    await tick();
    expect([ok, app.state().docName, app.state().error?.startsWith(READ('bad.nc')), unread().length, uncaught]).toEqual([false, 'base.nc', true, 0, []]);
  });
});
