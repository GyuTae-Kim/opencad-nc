// @vitest-environment jsdom
/**
 * 349차(STEP 357차에서 온 꼴): Files 꼴 끌기인데 파일 목록이 빈 놓기 — 메일 첨부·사진 앱처럼 파일 약속(나중에 만들 파일)이나 폴더를 빈 목록으로 주는 브라우저에서
 * 놓으면 끌어 놓기 덮개만 걷히고 알림 없이 끝나(app.ts bindDrop 「if (!files.length) return」) 왜 열리지 않았는지 알 수 없었다(278차 R4는 「아무것도 열지 않고 덮개를 걷음」만 지킴).
 * 고침: 빈 목록이면 오류 알림 하나 「놓은 항목에서 파일을 받지 못했습니다. 열기로 직접 여십시오.」(공유 실패 원문 「공유한 파일을 받지 못했습니다. 열기로 직접 여십시오.」 꼴 —
 * 새 원문 하나·사전 넷). 같은 놓기를 거듭해도 알림은 하나(211차 같은 글 하나), 파일 든 놓기·파일 아닌 끌기(링크)는 그대로.
 * 고치기 전: (가)·(나)·(다) 모두 알림 0.
 * 실제 앱(jsdom·가짜 뷰어)·해석은 워커와 같은 길(parseForView)을 바로 부르는 가짜 손님(254·347차 꼴). jsdom에는 DragEvent·DataTransfer가 없어 types·files·dropEffect만 든 가짜를 붙인다.
 * 기다림은 마감 시간 안 조건(ci-guard 13번), 시험마다 앱이 창에 단 듣개를 뗀다(앞 시험의 앱이 놓기를 함께 받지 않게 — 254차 꼴).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ctl = vi.hoisted(() => ({ opened: [] as string[] }));

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return 0;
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

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      ctl.opened.push(name);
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
import { installLocalization } from '../../src/app/i18n';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const KO = '놓은 항목에서 파일을 받지 못했습니다. 열기로 직접 여십시오.';
const EN = 'No file could be received from the dropped item. Use Open to open it directly.';
const PROGRAM = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG0 Z5\nM30\n';

function textFile(name: string, text: string): File {
  const bytes = new TextEncoder().encode(text);
  return { name, size: bytes.length, type: '', slice: () => ({ arrayBuffer: async () => bytes.slice().buffer }), arrayBuffer: async () => bytes.slice().buffer } as unknown as File;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
/** 조건을 시간으로 기다린다(ci-guard 13번 — 횟수 아님) */
async function until(ok: () => boolean, ms = 5000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await tick();
  return ok();
}

type Drag = Event & { readonly dataTransfer: { types: string[]; files: File[]; dropEffect: string } };
const FILES = ['Files'];
const LINK = ['text/uri-list', 'text/plain'];
/** 가짜 끌기 사건을 target에서 보낸다(버블) */
function drag(type: 'dragenter' | 'dragover' | 'drop', target: EventTarget, types: string[] = FILES, files: File[] = []): Drag {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { types, files, dropEffect: 'copy' } });
  target.dispatchEvent(ev);
  return ev as Drag;
}
/** 끌어 와 놓는다(enter → over → drop) — 놓기 사건을 돌려준다 */
function dropOn(target: EventTarget, files: File[], types: string[] = FILES): Drag {
  drag('dragenter', target, types);
  drag('dragover', target, types);
  return drag('drop', target, types, files);
}

const mask = (): HTMLElement => document.querySelector<HTMLElement>('.dropmask')!;
const zone = (): HTMLElement => document.querySelector<HTMLElement>('.dropzone')!;
/** 오류 알림 [글, role] — 글은 첫 글 마디(✕ 단추 글 뺌) */
const errors = (): [string, string | null][] => [...document.querySelectorAll('.toast.error')].map((t) => [t.firstChild?.textContent ?? '', t.getAttribute('role')]);
const infos = (): string[] => [...document.querySelectorAll('.toast.info')].map((t) => t.firstChild?.textContent ?? '');

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

/** 앱이 창에 단 듣개(시험 끝에 뗀다) */
const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
let dispose: (() => void) | undefined;
function makeApp(): { app: NcViewerApp; root: HTMLElement } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const add = window.addEventListener.bind(window) as (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
  const record = (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions): void => {
    if (fn) added.push([type, fn, opts]);
    add(type, fn, opts);
  };
  if (!vi.isMockFunction(window.addEventListener)) vi.spyOn(window, 'addEventListener').mockImplementation(record as unknown as typeof window.addEventListener);
  return { app: new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) }), root };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각·첫 열기가 기다리는 해석기·코어(가짜)를 미리 받아 둔다(ci-guard 5번 — 맨 위 곁효과 없는 모듈)
  await import('../../src/app/panel-info');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
  await import('../../src/app/payload');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  history.replaceState(null, '', '/opencad-nc/');
  ctl.opened = [];
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});

describe('349차 Files 꼴인데 파일 목록이 빈 놓기 — 알림 하나', () => {
  it('(가) 시작 화면: 빈 목록 놓기는 덮개를 걷고 기본 동작을 막고 오류 알림 하나(role=alert) — 거듭해도 하나, 링크 끌기는 알림 없음, 파일 든 놓기는 그대로 열림', async () => {
    const { app } = makeApp();
    const first = dropOn(zone(), []);
    const after = [first.defaultPrevented, mask().hidden, app.state().docName, app.state().error, app.state().busy];
    expect(await until(() => errors().length > 0, 1000)).toBe(true);
    const once = errors();
    // 같은 놓기를 거듭해도 알림은 하나(211차 같은 글 하나)
    dropOn(document.body, []);
    const twice = errors();
    // 파일이 아닌 끌기(링크)는 254차 그대로 — 놓지 못함, 알림 더하지 않음
    const link = dropOn(zone(), [], LINK);
    const linked = [link.defaultPrevented, link.dataTransfer.dropEffect, errors().length, mask().hidden];
    // 파일 든 놓기는 그대로 열린다
    dropOn(zone(), [textFile('a.nc', PROGRAM)]);
    const opened = await until(() => app.state().docName === 'a.nc' && !app.state().busy);
    expect([after, once, twice, linked, opened, ctl.opened, infos(), uncaught]).toEqual([
      [true, true, null, null, false],
      [[KO, 'alert']],
      [[KO, 'alert']],
      [true, 'none', 1, true],
      true,
      ['a.nc'],
      [],
      [],
    ]);
  });

  it('(나) 문서를 연 채 빈 목록 놓기: 열린 문서 그대로(다시 열지 않음)·오류 칸 없음·오류 알림 하나', async () => {
    const { app } = makeApp();
    dropOn(zone(), [textFile('a.nc', PROGRAM)]);
    expect(await until(() => app.state().docName === 'a.nc' && !app.state().busy)).toBe(true);
    const canvas = document.querySelector<HTMLCanvasElement>('.v3d canvas')!;
    const ev = dropOn(canvas, []);
    expect(await until(() => errors().length > 0, 1000)).toBe(true);
    expect([ev.defaultPrevented, mask().hidden, app.state().docName, app.state().error, ctl.opened, errors(), uncaught]).toEqual([true, true, 'a.nc', null, ['a.nc'], [[KO, 'alert']], []]);
  });

  it('(다) 영어 화면: 알림 글이 영어(사전 — 한글 0)', async () => {
    const { root } = makeApp();
    dispose = await installLocalization(root);
    document.querySelector<HTMLButtonElement>('.language-list [data-language="en"]')!.click();
    expect(await until(() => document.documentElement.lang === 'en')).toBe(true);
    dropOn(zone(), []);
    expect(await until(() => errors()[0]?.[0] === EN, 2000)).toBe(true);
    expect([errors(), /[가-힣]/.test(errors()[0]?.[0] ?? ''), uncaught]).toEqual([[[EN, 'alert']], false, []]);
  });
});
