// @vitest-environment jsdom
/**
 * 479차: 473차가 남긴 것 — 여러 파일 열기·파일 더하기의 「읽지 않은 파일: …」 알림은 읽다 던진 파일이 여럿이어도
 * 처음 것의 까닭만 붙였다(app.ts readFiles `why ??=` — 나머지는 이름만). 둘째 파일의 다른 까닭(권한 잃음·메모리 부족 등)이 사라졌다.
 * 기준: 던진 파일마다 파일 하나 열기와 같은 원문 「{이름}: 파일을 읽지 못했습니다({까닭}).」 한 줄. 알림 수·종류(info)·머리·열린 문서와
 * 모두 못 읽은 여러 파일 열기의 오류 칸(처음 던진 파일의 글 — 253·473차)은 그대로.
 * 진짜 앱(뷰어 코어는 가짜, 해석은 같은 스레드 — unreadwhy473 꼴). 기다림은 시계 한 차례(ci-guard 13번).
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
/** 바른 NC 글 파일(node File) */
const textFile = (name: string, text = PROGRAM): File => new File([text], name);
/** 모르는 확장자의 이진 파일(0 바이트 64개 — looksBinary) */
const binFile = (name: string): File => new File([new Uint8Array(64)], name);
/** 읽다 던지는 파일 — 까닭 글(영어 날 글)을 파일마다 다르게(거부는 부를 때 만든다) */
function badFile(name: string, why: string): File {
  const no = (): Promise<ArrayBuffer> => Promise.reject(new Error(why));
  return { name, size: 64, slice: () => ({ arrayBuffer: no }), arrayBuffer: no } as unknown as File;
}
const WHY_A = 'Alpha permission lost';
const WHY_B = 'Beta device unplugged';
/** 파일 하나 열기와 같은 원문의 앞 */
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
  /** 알림에 들어야 할 글 조각(줄 앞·까닭 글) */
  has: string[];
};
const CASES: Case[] = [
  {
    name: '여러 파일 열기 — 둘 읽다 던짐(까닭 다름)',
    run: (app) => app.openFiles([textFile('main.nc'), badFile('a.nc', WHY_A), badFile('b.nc', WHY_B)]),
    ok: true,
    doc: 'main.nc',
    head: '읽지 않은 파일: a.nc, b.nc',
    has: [READ('a.nc'), WHY_A, READ('b.nc'), WHY_B],
  },
  {
    name: '여러 파일 열기 — 이진 하나·둘 읽다 던짐',
    run: (app) => app.openFiles([textFile('main.nc'), binFile('photo.jpg'), badFile('a.nc', WHY_A), badFile('b.nc', WHY_B)]),
    ok: true,
    doc: 'main.nc',
    head: '읽지 않은 파일: photo.jpg, a.nc, b.nc',
    has: [BIN('photo.jpg'), READ('a.nc'), WHY_A, READ('b.nc'), WHY_B],
  },
  {
    name: '파일 더하기 — 모두 둘 읽다 던짐',
    run: (app) => app.addFiles([badFile('a.nc', WHY_A), badFile('b.nc', WHY_B)]),
    ok: false,
    doc: 'base.nc',
    head: '읽지 않은 파일: a.nc, b.nc',
    has: [READ('a.nc'), WHY_A, READ('b.nc'), WHY_B],
  },
  {
    name: '파일 더하기 — 일부 둘 읽다 던짐',
    run: (app) => app.addFiles([textFile('sub.nc'), badFile('a.nc', WHY_A), badFile('b.nc', WHY_B)]),
    ok: true,
    doc: 'base.nc',
    head: '읽지 않은 파일: a.nc, b.nc',
    has: [READ('a.nc'), WHY_A, READ('b.nc'), WHY_B],
  },
];

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — unreadwhy473 꼴)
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

describe('479차 「읽지 않은 파일」 알림 — 읽다 던진 파일마다 까닭', () => {
  it.each(CASES)('$name: 알림 하나·머리 그대로·던진 파일마다 줄과 까닭 글·문서 그대로', async (c) => {
    const app = await setup();
    const ok = await c.run(app);
    await tick();
    const notes = unread();
    expect([
      ok,
      app.state().docName,
      notes.length,
      notes.map((t) => t.includes(c.head)),
      c.has.map((w) => notes.some((t) => t.includes(w))),
      errorToasts().length,
      uncaught,
    ]).toEqual([c.ok, c.doc, 1, [true], c.has.map(() => true), 0, []]);
  });
});

describe('479차 대조 — 그대로인 것', () => {
  it('던진 파일 하나: 그 줄과 까닭 글(473차 그대로)', async () => {
    const app = await setup();
    const ok = await app.openFiles([textFile('main.nc'), badFile('a.nc', WHY_A)]);
    await tick();
    const notes = unread();
    expect([ok, notes.length, notes.some((t) => t.includes(READ('a.nc')) && t.includes(WHY_A)), errorToasts().length, uncaught]).toEqual([
      true,
      1,
      true,
      0,
      [],
    ]);
  });

  it('여러 파일 열기가 모두 못 읽음: 오류 칸은 처음 던진 파일의 글(253·473차 그대로)·「읽지 않은 파일」 알림 0', async () => {
    const app = await setup();
    const ok = await app.openFiles([badFile('a.nc', WHY_A), badFile('b.nc', WHY_B)]);
    await tick();
    const error = app.state().error ?? '';
    expect([ok, app.state().docName, error.startsWith(READ('a.nc')), error.includes(WHY_A), error.includes('b.nc'), unread().length, errorToasts().length, uncaught]).toEqual([
      false,
      'base.nc',
      true,
      true,
      false,
      0,
      1,
      [],
    ]);
  });
});
