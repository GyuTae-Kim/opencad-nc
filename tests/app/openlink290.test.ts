// @vitest-environment jsdom
/**
 * 290차: 링크로 여는 길 견딤 — 주소 인자(?open=·?sample·?recent=·?share=·?share-error=)와 ?open= 받기(손으로 고친·잘린·남이 보낸 링크, 느린·끊긴 네트워크).
 * 경우 번호는 .runtime/r290/progress.md (A) 표와 같다(243차 url-png243이 본 것은 되풀이하지 않는다).
 * P. 순수 함수 표(parseStartParams·parseOnceParams·withoutOnceParams) — 경우마다 기대 값. F2(대소문자 다른 이름)·F3(한 번 쓰는 인자 빈 값)
 * A1 (가)(라) 실제 앱: 대소문자 다른 이름·한 번 쓰는 인자 빈 값이 조용히 시작 화면만 보이지 않고 알아듣는 글(사전 글)·한 번 쓰는 것은 주소에서 지움
 * A2 (나) 같은 출처 주소가 다른 출처로 넘기면(그 출처가 CORS 허락 — response.url·redirected) 열지 않음(F1), 같은 출처 안 넘김은 연다
 * A3 (나) 503·0바이트·도중 끊김(ReadableStream 오류 — 브라우저 셋의 글)·느림(덮개·「취소」 — 257차)
 * A4 (다)(라)(바) 같은 ?share= 링크를 두 탭에서 — 둘째는 「찾지 못했습니다」, 링크로 연 문서는 최근 문서에 넣지 않음(두 번 열어도 줄 0)
 * 어긴 것은 목록 전체를 메시지로 낸다. 받기는 가짜 fetch(실제 네트워크 없음), 최근 문서는 메모리 바탕(가짜 IndexedDB 꼴 — recent-memory).
 * 가짜(fetch·Worker·File·rAF·matchMedia·ResizeObserver)는 시험마다 되돌리고 파일 끝에 듣개를 거둔다(파일 끝 시계는 setupFiles — ci-guard 19번).
 */
import { File as NodeFile, Blob as NodeBlob } from 'node:buffer';
import { ReadableStream as NodeReadableStream } from 'node:stream/web';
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
import { parseOnceParams, parseStartParams, withoutOnceParams } from '../../src/app/format';
import { RecentStore } from '../../src/app/recent';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';
import { memoryBackend, type MemoryBackend } from './recent-memory';

const SAMPLE = new TextEncoder().encode(ncSampleProgram());
/** 유입 ④-1: 넘겨진 끝 주소 거절 글(format.ts REDIRECT_REFUSED — 290차 「다른 사이트의 파일은 열지 않습니다…」를 대신함) */
const OTHER = '파일 주소가 이 앱이 열지 않는 주소로 넘어갔습니다. 파일을 내려받아 직접 여십시오.';
const EMPTY_OPEN = '열 파일 주소(?open=)가 비어 있습니다.';
const SHARE_MISSING = '공유한 파일을 이 브라우저에서 찾지 못했습니다. 열기로 직접 여십시오.';
const SHARE_FAIL = '공유한 파일을 받지 못했습니다. 열기로 직접 여십시오.';
const TOO_BIG = '공유한 파일이 너무 커서 받지 못했습니다. 열기로 직접 여십시오.';
const NET = '파일을 받지 못했습니다(네트워크 오류).';

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(241·243차 꼴) ─────────────────────────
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

// ───────────────────────── 가짜 fetch(응답 꼴) ─────────────────────────
interface FakeResponse {
  ok: boolean;
  status: number;
  redirected: boolean;
  url: string;
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}
/** 받은 주소·신호 */
const fetched: { url: string; signal?: AbortSignal }[] = [];
function respond(body: Uint8Array | (() => Promise<ArrayBuffer>), o: { status?: number; type?: string; url?: string; redirected?: boolean } = {}): FakeResponse {
  const status = o.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected: o.redirected ?? false,
    url: o.url ?? '',
    headers: { get: (n: string): string | null => (n.toLowerCase() === 'content-type' ? (o.type ?? 'text/plain') : null) },
    arrayBuffer: typeof body === 'function' ? body : async (): Promise<ArrayBuffer> => body.slice().buffer as ArrayBuffer,
  };
}
function serve(answer: (url: string, init?: { signal?: AbortSignal }) => FakeResponse): void {
  vi.stubGlobal('fetch', async (u: unknown, init?: { signal?: AbortSignal }) => {
    fetched.push({ url: String(u), signal: init?.signal });
    return answer(String(u), init);
  });
}
/** 도중 끊김: 몸통 스트림이 조각 하나 뒤 오류(브라우저마다 다른 글) — 읽기가 그 오류로 거절 */
function brokenBody(why: string): () => Promise<ArrayBuffer> {
  return async () => {
    const stream = new NodeReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(SAMPLE.slice(0, 64));
        c.error(new TypeError(why));
      },
    });
    const r = stream.getReader();
    for (;;) if ((await r.read()).done) break;
    return new ArrayBuffer(0);
  };
}

// ───────────────────────── 앱과 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

function makeApp(href: string, recent: MemoryBackend = memoryBackend()): NcViewerApp {
  history.replaceState(null, '', href);
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(recent) });
}
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const startError = (): string => {
  const el = document.querySelector<HTMLElement>('.start-error');
  return el && !el.hidden ? (el.textContent ?? '') : '';
};
const toasts = (kind: 'info' | 'error'): string[] => [...document.querySelectorAll(`.toast.${kind}`)].map((t) => t.firstChild?.textContent ?? '');
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
/** 앱이 보인 것 한 줄: 연 문서·시작 화면 오류 칸·오류 알림, 아무것도 없으면 「조용함」 */
function shown(app: NcViewerApp): string {
  const s = app.state();
  if (s.docName !== null && !s.busy) return `doc ${s.docName}`;
  if (startError()) return `error ${startError()}`;
  if (toasts('error').length) return `toast ${toasts('error').join(' | ')}`;
  return '조용함';
}
/** 앱을 그 주소로 세우고 보인 것이 설 때까지(조용하면 마감까지) — 「보인 것 | 주소」 */
async function visit(q: string, recent?: MemoryBackend, ms = 1500): Promise<{ app: NcViewerApp; got: string }> {
  const app = makeApp(`/opencad-nc/${q}`, recent);
  // 조용한 것이 답인 보기도 있어 여기서는 단언하지 않는다 — 보인 것을 부른 쪽이 견준다
  const settled = await until(() => shown(app) !== '조용함' && idle(app), ms);
  if (!settled && shown(app) !== '조용함') throw new Error(`${q}: ${ms} ms 안에 멈추지 않음`);
  await tick();
  return { app, got: `${shown(app)} | 주소 ${location.search}` };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/view/sample');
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
  serve(() => respond(SAMPLE));
  fetched.length = 0;
  uncaught.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('P. 주소 인자 순수 함수 표 — 대소문자 다른 이름(F2)·한 번 쓰는 인자 빈 값(F3)', () => {
  it('P1 parseStartParams·parseOnceParams·withoutOnceParams — 경우마다 기대 값', () => {
    const page = 'http://localhost:3000/opencad-nc/';
    const url = (path: string, name: string): object => ({ kind: 'url', url: `http://localhost:3000${path}`, name, crossOrigin: false, host: 'localhost:3000' });
    const start: [string, unknown][] = [
      ['?open=a.nc', url('/opencad-nc/a.nc', 'a.nc')],
      ['?open=', { kind: 'error', message: EMPTY_OPEN }],
      ['?open', { kind: 'error', message: EMPTY_OPEN }],
      // 유입 ④-1: 다른 사이트 https 파일은 받아들이고 묻는다(crossOrigin — 앱이 받기 전에 확인 창)
      ['?open=https://other.example/a.nc', { kind: 'url', url: 'https://other.example/a.nc', name: 'a.nc', crossOrigin: true, host: 'other.example' }],
      ['?open=a.nc&open=b.nc', url('/opencad-nc/a.nc', 'a.nc')],
      ['?sample', { kind: 'sample' }],
      ['?sample&open=a.nc', url('/opencad-nc/a.nc', 'a.nc')],
      ['?url=a.nc', null],
      ['?opener=a.nc&xopen=1&samples', null],
      // F2: 대소문자 다른 이름(값은 그대로 — 주소는 대소문자를 가린다)
      ['?OPEN=/files/A.NC', url('/files/A.NC', 'A.NC')],
      ['?Open=a.nc&open=b.nc', url('/opencad-nc/a.nc', 'a.nc')],
      ['?Sample', { kind: 'sample' }],
      ['?SAMPLE=1', { kind: 'sample' }],
      ['?theme=dark&OPEN=', { kind: 'error', message: EMPTY_OPEN }],
    ];
    const once: [string, unknown][] = [
      ['?recent=a.nc%3A12&lang=en', { recent: 'a.nc:12', share: null, shareError: null }],
      ['?lang=en&recently=1&shared=2', { recent: null, share: null, shareError: null }],
      ['?recent=a&recent=b', { recent: 'a', share: null, shareError: null }],
      // F3: 있는데 빈 값·빈칸은 ''(없음 null과 가른다 — 앱이 알아듣는 글로 알리고 주소에서 지움)
      ['?recent=', { recent: '', share: null, shareError: null }],
      ['?recent=%20%20', { recent: '', share: null, shareError: null }],
      ['?share=k1&share-error=', { recent: null, share: 'k1', shareError: '' }],
      // F2
      ['?Recent=a', { recent: 'a', share: null, shareError: null }],
      ['?SHARE=k&Share-Error=too-big', { recent: null, share: 'k', shareError: 'too-big' }],
      ['?recent=a&RECENT=b', { recent: 'a', share: null, shareError: null }],
    ];
    const strip: [string, string][] = [
      ['https://x.test/app/en/?recent=a&share=b&share-error=c&sample#v', 'https://x.test/app/en/?sample#v'],
      ['https://x.test/app/?recent=&x=1', 'https://x.test/app/?x=1'],
      ['https://x.test/app/?recently=1&shared=2', 'https://x.test/app/?recently=1&shared=2'],
      // F2: 대소문자 다른 한 번 쓰는 인자도 지운다(다른 인자 Open=d는 쓴 그대로)
      ['https://x.test/app/en/?Recent=a&SHARE=b&Share-Error=c&sample&Open=d#v', 'https://x.test/app/en/?sample&Open=d#v'],
    ];
    const bad: string[] = [];
    const j = (v: unknown): string => JSON.stringify(v);
    for (const [q, want] of start) if (j(parseStartParams(q, page)) !== j(want)) bad.push(`parseStartParams(${q}) = ${j(parseStartParams(q, page))} — 기대 ${j(want)}`);
    for (const [q, want] of once) if (j(parseOnceParams(q)) !== j(want)) bad.push(`parseOnceParams(${q}) = ${j(parseOnceParams(q))} — 기대 ${j(want)}`);
    for (const [href, want] of strip) if (withoutOnceParams(href) !== want) bad.push(`withoutOnceParams(${href}) = ${withoutOnceParams(href)} — 기대 ${want}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });
});

describe('A. 실제 앱 — 링크로 여는 길', () => {
  it('A1 (가)(라) 대소문자 다른 이름·한 번 쓰는 인자 빈 값 — 조용히 시작 화면만 보이지 않고 알아듣는 글, 한 번 쓰는 것은 주소에서 지운다', async () => {
    const cases: [string, string][] = [
      ['?OPEN=/files/part.nc', 'doc part.nc | 주소 ?OPEN=/files/part.nc'],
      ['?Sample', `doc ${NC_SAMPLE_NAME} | 주소 ?Sample`],
      ['?Recent=nope', `error ${SHARE_MISSING} | 주소 `],
      ['?SHARE=nope', `error ${SHARE_MISSING} | 주소 `],
      ['?Share-Error=too-big', `toast ${TOO_BIG} | 주소 `],
      ['?recent=', `error ${SHARE_MISSING} | 주소 `],
      ['?share=%20', `error ${SHARE_MISSING} | 주소 `],
      ['?share-error=', `toast ${SHARE_FAIL} | 주소 `],
      // 그대로인 것(되풀이 막기): 모르는 인자는 읽지 않음, 같은 이름 둘은 첫 값
      ['?fbclid=abc&utm_source=x', '조용함 | 주소 ?fbclid=abc&utm_source=x'],
      ['?open=/files/part.nc&open=/files/b.nc', 'doc part.nc | 주소 ?open=/files/part.nc&open=/files/b.nc'],
    ];
    const bad: string[] = [];
    for (const [q, want] of cases) {
      fetched.length = 0;
      const { got } = await visit(q, undefined, q.startsWith('?fbclid') ? 200 : 1500);
      if (got !== want) bad.push(`${q}: ${got} — 기대 ${want}`);
    }
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });

  it('A2 (나) 같은 출처 주소가 다른 출처로 넘기면(CORS 허락) 열지 않고 「다른 사이트」 글(F1), 같은 출처 안 넘김은 연다', async () => {
    const bad: string[] = [];
    for (const [label, to, want] of [
      ['다른 출처로 넘김', 'https://other.example/part.nc', `error part.nc: ${OTHER}`],
      ['다른 포트로 넘김', 'http://localhost:4000/part.nc', `error part.nc: ${OTHER}`],
      ['같은 출처 안 넘김', 'http://localhost:3000/files/moved.nc', 'doc part.nc'],
    ] as const) {
      serve(() => respond(SAMPLE, { url: to, redirected: true }));
      fetched.length = 0;
      const { app, got } = await visit('?open=/files/part.nc', undefined, 3000);
      if (got !== `${want} | 주소 ?open=/files/part.nc`) bad.push(`${label}: ${got}`);
      // 주소 글이 화면에 그대로 들지 않는다(마) — 글은 사전 글
      if (document.body.textContent!.includes('other.example')) bad.push(`${label}: 넘긴 주소가 화면에`);
      if (!idle(app)) bad.push(`${label}: 덮개가 남음`);
      if (fetched.length !== 1) bad.push(`${label}: 받기 ${fetched.length}번`);
    }
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });

  it('A3 (나) 503·0바이트·도중 끊김(브라우저 셋) — 「이름: 까닭」, 느림은 덮개·「취소」로 끊고 오류 글 없음', async () => {
    const bad: string[] = [];
    const answers: [string, FakeResponse, string][] = [
      ['503', respond(new Uint8Array(0), { status: 503, type: 'text/html' }), 'part.nc: 파일을 받지 못했습니다(HTTP 503).'],
      ['0바이트', respond(new Uint8Array(0)), 'part.nc: 빈 파일입니다.'],
      ['끊김 Chrome', respond(brokenBody('Failed to fetch')), `part.nc: ${NET}`],
      ['끊김 Firefox', respond(brokenBody('NetworkError when attempting to fetch resource.')), `part.nc: ${NET}`],
      ['끊김 Safari', respond(brokenBody('Load failed')), `part.nc: ${NET}`],
    ];
    for (const [label, r, want] of answers) {
      serve(() => r);
      const { app, got } = await visit('?open=/files/part.nc', undefined, 3000);
      if (got !== `error ${want} | 주소 ?open=/files/part.nc`) bad.push(`${label}: ${got}`);
      if (!idle(app)) bad.push(`${label}: 덮개가 남음`);
    }
    // 느림: 머리는 왔고 몸통이 오지 않음 — 덮개(단계·이름·「취소」), 취소하면 받기를 끊고(신호) 오류 글 없이 「읽기를 멈췄습니다.」
    serve((_u, init) =>
      respond(
        () =>
          new Promise<ArrayBuffer>((_ok, no) => {
            init?.signal?.addEventListener('abort', () => no(new DOMException('The operation was aborted.', 'AbortError')));
          }),
      ),
    );
    fetched.length = 0;
    const app = makeApp('/opencad-nc/?open=/files/big.nc');
    if (!(await until(() => app.state().busy && fetched.length === 1))) bad.push('느림: 덮개가 뜨지 않음');
    const cancel = document.querySelector<HTMLButtonElement>('.busy-cancel');
    const during = [app.state().stage, document.querySelector('.busy-name')?.textContent, !document.querySelector<HTMLElement>('.busy')!.hidden, !!cancel];
    if (JSON.stringify(during) !== JSON.stringify(['파일 받는 중', 'big.nc', true, true])) bad.push(`느림: 덮개 ${JSON.stringify(during)}`);
    cancel?.click();
    expect(await until(() => idle(app))).toBe(true);
    await tick();
    const after = [fetched[0]?.signal?.aborted, startError(), toasts('info').includes('읽기를 멈췄습니다.'), app.state().docName, idle(app)];
    if (JSON.stringify(after) !== JSON.stringify([true, '', true, null, true])) bad.push(`느림 취소 뒤: ${JSON.stringify(after)}`);
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });

  it('A4 (다)(라)(바) 같은 ?share= 링크를 두 탭에서 — 둘째는 「찾지 못했습니다」, 주소에서 지움, 링크로 연 문서는 최근 문서에 넣지 않음', async () => {
    // jsdom 22의 File에는 arrayBuffer가 없다 — 브라우저처럼 읽히는 Node 것으로(pwa·url-png243 꼴; 시험 끝에 unstubAllGlobals로 돌린다)
    vi.stubGlobal('File', NodeFile);
    const store = memoryBackend();
    store.shares.set('k1', [{ name: 'shared.nc', data: new NodeBlob([SAMPLE]) as unknown as Blob }]);
    const bad: string[] = [];
    const first = await visit('?share=k1', store, 3000);
    if (first.got !== 'doc shared.nc | 주소 ') bad.push(`첫 탭: ${first.got}`);
    const second = await visit('?share=k1', store);
    if (second.got !== `error ${SHARE_MISSING} | 주소 `) bad.push(`둘째 탭: ${second.got}`);
    // 새로 고침(지운 주소)은 다시 열지도 알리지도 않는다
    const reload = await visit('', store, 200);
    if (reload.got !== '조용함 | 주소 ') bad.push(`새로 고침: ${reload.got}`);
    // 링크(?open=)로 연 문서는 최근 문서에 넣지 않는다 — 같은 링크 두 번도 줄이 늘지 않음(공유로 연 shared.nc 한 줄만)
    const links = memoryBackend();
    for (let i = 0; i < 2; i++) {
      const v = await visit('?open=/files/part.nc', links, 3000);
      if (v.got !== 'doc part.nc | 주소 ?open=/files/part.nc') bad.push(`링크 ${i + 1}: ${v.got}`);
    }
    await tick();
    const rows = [[...store.entries.values()].map((v) => v.entry.name), links.entries.size];
    if (JSON.stringify(rows) !== JSON.stringify([['shared.nc'], 0])) bad.push(`최근 문서: ${JSON.stringify(rows)}`);
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });
});
