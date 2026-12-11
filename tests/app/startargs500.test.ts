// @vitest-environment jsdom
/**
 * 500차(리드 결정 12-11 — 12-10 「그대로」를 고침, SKP 483과 같은 꼴): 링크(?open=)·예제(?sample)·사전 예제(?demo=)로 연 뒤 다른 문서를 열면
 * 주소에서 그 시작 인자만 뺀다(MDN History.replaceState — 지금 기록 항목을 고침, 새 기록 0; 다른 인자·해시 그대로). 전에는 남아 새로 고침·북마크가
 * 보던 문서가 아닌 링크 파일·예제를 다시 열었다(받지 않는 ?open=이면 같은 오류 글).
 * D. 다른 문서를 열면 뺌 — 로컬 파일·다른 주소·예제 열기, 받지 않는 링크 뒤도(고치기 전 실패)
 * K. 그대로 — 링크 문서를 보는 동안·같은 링크·같은 예제를 다시 열 때·다른 열기가 실패했을 때·링크 받기 실패(NC 492 꼴)
 * G. 남에게 주는 링크(정보 탭 「링크 복사」)는 지금 문서 기준 — 다른 주소를 열면 그 주소, 로컬 파일이면 단추 없음(가드)
 * 받기는 가짜 fetch(실제 네트워크 없음), 3D 보기 코어·워커는 가짜(openurl-share 꼴). 가짜는 시험마다 되돌리고 기다림은 마감 시간 안 조건(ci-guard 13번).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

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
import { parseStartParams } from '../../src/app/format';
import { RecentStore } from '../../src/app/recent';
import { demoProgram } from '../../src/view/demos';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';

const TEXT = ncSampleProgram();
const SAMPLE = new TextEncoder().encode(TEXT);
const DEMO_NAME = demoProgram('g04')!.name;
const LOCAL = 'local.nc';
/** 그릴 공구 경로가 없는 파일(열기 실패) */
const EMPTY = '(empty)\n';

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(openurl-share 꼴) ─────────────────────────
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

// ───────────────────────── 가짜 fetch — 같은 사이트 /files/*.nc는 예제 글, 주소에 missing이 들면 HTTP 404 ─────────────────────────
function respond(url: string): object {
  const missing = url.includes('missing');
  return {
    ok: !missing,
    status: missing ? 404 : 200,
    redirected: false,
    url: '',
    headers: { get: (n: string): string | null => (n.toLowerCase() === 'content-type' ? 'text/plain; charset=utf-8' : null) },
    arrayBuffer: async (): Promise<ArrayBuffer> => SAMPLE.slice().buffer as ArrayBuffer,
  };
}

// ───────────────────────── 앱과 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

function makeApp(href: string): NcViewerApp {
  history.replaceState(null, '', href);
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await tick();
  }
  return true;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const startError = (): string => {
  const el = document.querySelector<HTMLElement>('.start-error');
  return el && !el.hidden ? (el.firstChild?.textContent ?? '') : '';
};
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
const opened = (app: NcViewerApp, name: string): boolean => app.state().docName === name && idle(app);
/** 시작 주소가 연 것을 기다림 — 문서 이름, null이면 시작 화면 오류 글(받지 않는 링크·받기 실패) */
const started = (app: NcViewerApp, first: string | null): Promise<boolean> => until(() => (first === null ? startError() !== '' && idle(app) : opened(app, first)));
const button = (root: ParentNode, label: string): HTMLButtonElement | undefined => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label);
/** 주소 줄(경로·인자·해시) */
const addr = (): string => location.pathname + location.search + location.hash;
/** 새로 고침이 열 것(시작과 같은 풀이) — 시작 인자가 없으면 null */
const reload = (): string | null => parseStartParams(location.search, location.href)?.kind ?? null;
/** 고른 로컬 파일(location320 꼴 — 이름·크기·앞부분·전체 바이트) */
const file = (name: string, text: string): File => {
  const bytes = new TextEncoder().encode(text);
  return { name, size: bytes.length, slice: () => ({ arrayBuffer: async () => bytes.slice().buffer }), arrayBuffer: async () => bytes.slice().buffer } as unknown as File;
};
/** 정보 탭 「링크 복사」 단추(없으면 undefined) */
const infoLink = (): HTMLButtonElement | undefined => {
  window.opencadApp!.setPanelTab('info');
  return button(document.querySelector('.panel-body')!, '링크 복사');
};

type Act = 'file' | 'url' | 'sample';
/** 다른 문서 열기 — 로컬 파일 고르기·다른 주소(「주소로 열기」와 같은 openUrl)·예제 열기 단추 */
const OPEN: Readonly<Record<Act, (app: NcViewerApp) => Promise<boolean>>> = {
  file: (app) => app.openFile(file(LOCAL, TEXT)),
  url: (app) => app.openUrl('/files/b.nc'),
  sample: (app) => app.openSample(),
};
const OPENS_AS: Readonly<Record<Act, string>> = { file: LOCAL, url: 'b.nc', sample: NC_SAMPLE_NAME };

/** [꼴, 시작 주소, 시작이 연 문서(null = 받지 않는 링크 — 시작 화면 오류 글), 다음 열기, 다음 열기 뒤 주소] */
const DROPS: readonly (readonly [string, string, string | null, Act, string])[] = [
  ['D1 링크 → 로컬 파일(다른 인자·해시 그대로)', '/opencad-nc/?open=/files/part.nc&utm_source=x#v', 'part.nc', 'file', '/opencad-nc/?utm_source=x#v'],
  ['D2 예제 → 로컬 파일', '/opencad-nc/?sample&x=1#v', NC_SAMPLE_NAME, 'file', '/opencad-nc/?x=1#v'],
  ['D3 대소문자 다른 ?Sample → 로컬 파일', '/opencad-nc/?Sample', NC_SAMPLE_NAME, 'file', '/opencad-nc/'],
  ['D4 사전 예제(?demo=) → 로컬 파일', '/opencad-nc/?demo=g04', DEMO_NAME, 'file', '/opencad-nc/'],
  ['D5 받지 않는 링크 → 로컬 파일', '/opencad-nc/?open=javascript:alert(1)', null, 'file', '/opencad-nc/'],
  ['D6 링크 → 다른 주소', '/opencad-nc/?open=/files/part.nc', 'part.nc', 'url', '/opencad-nc/'],
  ['D7 링크 → 예제 열기', '/opencad-nc/?open=/files/part.nc', 'part.nc', 'sample', '/opencad-nc/'],
];

/** [꼴, 시작 주소, 시작이 연 문서(null = 받기 실패), 다음 열기(없으면 null), 다음 열기 결과] */
const KEEPS: readonly (readonly [string, string, string | null, ((app: NcViewerApp) => Promise<boolean>) | null, boolean])[] = [
  ['K1 링크 문서를 보는 동안', '/opencad-nc/?open=/files/part.nc#v', 'part.nc', null, true],
  ['K2 같은 링크를 다시 엶', '/opencad-nc/?open=/files/part.nc#v', 'part.nc', (app) => app.openUrl('/files/part.nc'), true],
  ['K3 다른 파일 열기가 실패(그릴 공구 경로 없음)', '/opencad-nc/?open=/files/part.nc#v', 'part.nc', (app) => app.openFile(file('empty.nc', EMPTY)), false],
  ['K4 예제를 다시 엶', '/opencad-nc/?sample#v', NC_SAMPLE_NAME, (app) => app.openSample(), true],
  ['K5 링크 받기 실패(HTTP 404)', '/opencad-nc/?open=/files/missing.nc#v', null, null, true],
  ['K6 같은 사전 예제를 다시 엶', '/opencad-nc/?demo=g04#v', DEMO_NAME, (app) => app.openDemo('g04'), true],
];

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/url-dialog');
  await import('../../src/view/sample');
  await import('../../src/view/demos');
  vi.stubGlobal('self', parseScope);
  await import('../../src/worker/parse.worker');
  vi.unstubAllGlobals();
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
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('fetch', async (u: unknown) => respond(String(u)));
  uncaught.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('D. 다른 문서를 열면 주소에서 시작 인자만 뺀다', () => {
  it.each(DROPS)('%s — 새 기록 0, 새로 고침은 앞 문서를 다시 열지 않음', async (_label, href, first, act, want) => {
    const app = makeApp(href);
    expect(await started(app, first)).toBe(true);
    const n = history.length;
    expect(await OPEN[act](app)).toBe(true);
    await tick();
    expect([app.state().docName, addr(), reload(), history.length - n, uncaught]).toEqual([OPENS_AS[act], want, null, 0, []]);
  });
});

describe('K. 주소 그대로 — 링크 문서를 보는 동안·같은 것을 다시 열 때·열기 실패', () => {
  it.each(KEEPS)('%s', async (_label, href, first, next, ok) => {
    const app = makeApp(href);
    expect(await started(app, first)).toBe(true);
    const before = reload();
    const n = history.length;
    if (next) expect(await next(app)).toBe(ok);
    await tick();
    expect([app.state().docName, addr(), before !== null && reload() === before, history.length - n, uncaught]).toEqual([first, href, true, 0, []]);
  });
});

describe('G. 남에게 주는 링크는 지금 문서 기준(가드)', () => {
  it('G1 링크 문서 뒤 다른 주소를 열면 「링크 복사」는 그 주소 링크', async () => {
    const written: string[] = [];
    // jsdom의 navigator에는 clipboard가 없다 — 시험 동안만 붙이고 끝에 뗀다(openurl-share A5 꼴)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => void written.push(t) } });
    onTestFinished(() => void delete (navigator as { clipboard?: unknown }).clipboard);
    const app = makeApp('/opencad-nc/?open=/files/part.nc&utm_source=x#v');
    expect(await started(app, 'part.nc')).toBe(true);
    expect(await app.openUrl('/files/b.nc')).toBe(true);
    infoLink()!.click();
    expect(await until(() => written.length > 0)).toBe(true);
    expect([written, uncaught]).toEqual([[`http://localhost:3000/opencad-nc/?open=${encodeURIComponent('http://localhost:3000/files/b.nc')}`], []]);
  });

  it('G2 링크 문서 뒤 로컬 파일을 열면 「링크 복사」 단추가 없다', async () => {
    const app = makeApp('/opencad-nc/?open=/files/part.nc');
    expect(await started(app, 'part.nc')).toBe(true);
    const had = !!infoLink();
    expect(await app.openFile(file(LOCAL, TEXT))).toBe(true);
    await tick();
    expect([had, !!infoLink(), uncaught]).toEqual([true, false, []]);
  });
});
