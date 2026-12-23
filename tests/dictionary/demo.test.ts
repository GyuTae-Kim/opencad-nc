// @vitest-environment jsdom
/**
 * G코드 사전 쪽의 「재생」 주소(?demo=<예제 id>) — 실제 앱(jsdom·가짜 뷰어·해석은 워커와 같은 길 parseForView, openlink290 꼴).
 *  가) 허용: 자료의 예제 id면 그 예제(문서 이름 opencad-demo-….nc·.h·.mpf)를 열고 공구 경로 재생을 한 번 시작한다. 이름은 대소문자를 가리지 않는다
 *  나) 움직임 줄이기(prefers-reduced-motion: reduce)면 열기만 하고 재생은 시작하지 않는다
 *  다) 거부: 꼴이 맞지 않거나 자료에 없는 id(내장 이름 포함)는 열지 않고 「찾지 못했습니다」 글, 주소로 다른 프로그램·파일을 받지 않는다 —
 *      ?open=이 함께 있으면 그쪽(같은 출처만), 받기 요청은 사전 예제로 나가지 않는다(예제는 앱 조각 안 자료)
 * 가짜(Worker·matchMedia·ResizeObserver·rAF·fetch)는 시험마다 되돌리고 파일 끝에 듣개를 거둔다(파일 끝 시계는 setupFiles).
 */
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
import { DEMO_MISSING } from '../../src/app/format';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from '../app/recent-memory';
import demos from '../../site/gcode/demos.json';
import { translate } from '../../site/i18n.mjs';

// 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(openlink290 꼴)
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
      } finally {
        parseScope.to = null;
      }
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
const fetched: string[] = [];
let reduceMotion = false;

/** 조건이 설 때까지(마감 시간) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 0));
  }
  return true;
}
const startError = (): string => {
  const el = document.querySelector<HTMLElement>('.start-error');
  return el && !el.hidden ? (el.textContent ?? '') : '';
};
/** 앱을 그 주소로 세우고 문서나 오류 글이 설 때까지 — 「보인 것 · 재생 중」 */
async function visit(q: string): Promise<{ app: NcViewerApp; got: string }> {
  history.replaceState(null, '', `/opencad-nc/${q}`);
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
  expect(await until(() => (app.state().docName !== null && !app.state().busy) || !!startError(), 3000)).toBe(true);
  await new Promise((r) => setTimeout(r, 0));
  const s = app.state();
  return { app, got: s.docName !== null ? `doc ${s.docName}${s.playing ? ' · 재생' : ''}` : startError() ? `error ${startError()}` : '조용함' };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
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
  reduceMotion = false;
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: reduceMotion && q.includes('prefers-reduced-motion: reduce'), addEventListener: () => {}, removeEventListener: () => {} }));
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
  vi.stubGlobal('fetch', async (u: unknown) => {
    fetched.push(String(u));
    throw new TypeError('Failed to fetch');
  });
  fetched.length = 0;
  uncaught.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('?demo= — G코드 사전의 「재생」', () => {
  it('가) 자료의 예제 id면 그 예제를 열고 재생을 시작한다(ISO·Heidenhain·Siemens, 이름은 대소문자 무시)', async () => {
    const cases: [string, string][] = [
      ['?demo=g02-g03', `doc ${demos['g02-g03'].name} · 재생`],
      ['?demo=hh-200', `doc ${demos['hh-200'].name} · 재생`],
      ['?demo=sie-pocket3', `doc ${demos['sie-pocket3'].name} · 재생`],
      ['?DEMO=G81', `doc ${demos.g81.name} · 재생`],
      ['?demo=g81&lang=en', `doc ${demos.g81.name} · 재생`],
    ];
    const bad: string[] = [];
    for (const [q, want] of cases) {
      const { got } = await visit(q);
      if (got !== want) bad.push(`${q}: ${got} — 기대 ${want}`);
    }
    expect([bad, uncaught, fetched], bad.join('\n')).toEqual([[], [], []]);
  });

  it('나) 움직임 줄이기면 예제만 열고 재생은 시작하지 않는다', async () => {
    reduceMotion = true;
    const { got } = await visit('?demo=g02-g03');
    expect(got).toBe(`doc ${demos['g02-g03'].name}`);
  });

  it('다) 꼴이 맞지 않거나 자료에 없는 id는 열지 않고 알린다 — 주소로 프로그램·다른 파일을 받지 않는다', async () => {
    const cases: [string, string][] = [
      ['?demo=nope', `error ${DEMO_MISSING}`],
      ['?demo=constructor', `error ${DEMO_MISSING}`],
      ['?demo=', `error ${DEMO_MISSING}`],
      ['?demo=..%2Fsecret.nc', `error ${DEMO_MISSING}`],
      ['?demo=G01%0AG00%20X1', `error ${DEMO_MISSING}`],
      ['?demo=https://example.com/a.nc', `error ${DEMO_MISSING}`],
    ];
    const bad: string[] = [];
    for (const [q, want] of cases) {
      const { app, got } = await visit(q);
      if (got !== want) bad.push(`${q}: ${got} — 기대 ${want}`);
      if (app.state().docName !== null) bad.push(`${q}: 문서를 엶`);
    }
    expect([bad, uncaught, fetched], bad.join('\n')).toEqual([[], [], []]);
    // 알림 글은 네 언어 사전에 있다(화면 번역층이 옮긴다)
    for (const l of ['en', 'ja', 'zh-CN', 'de']) expect(translate(DEMO_MISSING, l), l).not.toMatch(/[가-힣]/);
  });
});
