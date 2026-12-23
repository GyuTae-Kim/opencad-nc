// @vitest-environment jsdom
/**
 * 289차: 새 판 배포 뒤 열린 탭 견딤 — 서비스 워커 갱신·옛 조각·캐시 판. 경우 번호는 .runtime/r289/progress.md 1A 표(1~14)와 같다.
 * - 서비스 워커(SW1~SW3): tools/sw-source.mjs 본문을 가짜 self·caches·fetch로 돌린다. 배포는 gh-pages force_orphan이라 서버에는 새 판 파일만 있다(옛 assets/는 404).
 *   판 A 설치·활성 → B 배포·설치(기다림) → C 배포가 조각 하나 빠짐(설치 실패) → D 설치 → 다른 탭의 새로 고침(SKIP_WAITING → activate·claim).
 *   (라) 설치 실패는 옛 판 그대로·(마) 옛 탭·새 탭이 제 판 조각만·오프라인 온전·(바) 판마다 캐시가 쌓이지 않고 다른 앱 캐시·최근 문서(IndexedDB)는 그대로.
 * - 앱(A1~A4): 실제 앱(jsdom·가짜 뷰어)에 가짜 SwContainer(site-kit registerServiceWorker가 받는 꼴 — 배포 빌드처럼 DEV를 끈다)·가짜 Worker
 *   (받지 못한 워커 파일은 브라우저처럼 글 없는 Event('error'))·나눠 받는 조각 실패(CHUNK_FAIL 글). 다시 읽기(location.reload)는 jsdom 가상 콘솔의
 *   「Not implemented: navigation」으로 센다. 어긴 것은 목록으로 모아 한 번에 낸다.
 * - 고친 것: F1 워커 파일 404가 「메모리가 모자랄 수 있습니다」였다(protocol.ts workerFault) · F2 다른 탭이 고른 뒤 남은 「새로 고침」이 아무 일도 하지 않았다(app.ts) ·
 *   F3 기다리다 버려진 판의 캐시가 activate까지 쌓였다(sw-source.mjs install).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { serviceWorkerSource } from '../../tools/sw-source.mjs';

const ctl = vi.hoisted(() => ({ failShortcuts: false }));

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
// 옛 탭이 새 배포 뒤 처음 받는 단축키 조각: 서버에 없어(404) 브라우저가 import()를 거절한 글(던진 공장은 캐시되지 않아 다시 받기가 공장을 다시 부른다)
vi.mock('../../src/app/shortcuts', async (importOriginal) => {
  if (ctl.failShortcuts) throw new TypeError('Failed to fetch dynamically imported module: https://x.test/app/assets/shortcuts-A.js');
  return importOriginal();
});

import { NcViewerApp } from '../../src/app/app';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱의 장면 올리기 시계를 시험 끝에 비운다(sim-timers.ts)
useSimTimers();

/** F1 새 원문(protocol.ts workerFault) */
const WORKER_GONE = '워커를 받지 못했습니다. 앱의 새 버전이 나왔을 수 있으니 새로 고친 뒤 다시 하십시오.';
/** 이미 있는 원문(던진 오류 — 글이 든 ErrorEvent — 는 그대로) */
const PARSE_LOST = '해석 워커가 멈췄습니다(메모리가 모자랄 수 있습니다)';
const SIM_LOST = '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)';

// ───────────────────────── 서비스 워커 본문(가짜 self·caches·fetch) ─────────────────────────
const SCOPE = 'https://x.test/app/';
const keyOf = (r: unknown): string => (typeof r === 'string' ? r : (r as { url: string }).url);
/** 판 v의 미리 담을 목록(나눠 받는 조각·워커 포함 — NC는 lazy 규칙 없이 dist 전부) */
const urlsOf = (v: string): string[] => ['./', 'en/', 'manifest.webmanifest', `assets/index-${v}.js`, `assets/sim-${v}.js`, `assets/parse.worker-${v}.js`];

interface SwInst {
  v: string;
  on: Map<string, (e: unknown) => void>;
  worker: { state: string };
  skipped: number;
}

function world() {
  const stores = new Map<string, Map<string, string>>();
  const server = new Map<string, string>();
  const w = { online: true, claims: [] as string[], idbOpens: [] as string[] };
  const reg: { scope: string; active: { state: string } | null } = { scope: SCOPE, active: null };
  const net = async (r: unknown): Promise<Response> => {
    if (!w.online) throw new TypeError('Failed to fetch');
    const body = server.get(keyOf(r));
    return body === undefined ? new Response('', { status: 404 }) : new Response(body);
  };
  const cacheOf = (n: string) => {
    let m = stores.get(n);
    if (!m) stores.set(n, (m = new Map()));
    const mm = m;
    return {
      put: async (r: unknown, res: Response) => void mm.set(keyOf(r), await res.text()),
      match: async (r: unknown) => (mm.has(keyOf(r)) ? new Response(mm.get(keyOf(r))) : undefined),
      // 브라우저처럼 통째: 하나라도 받지 못하면 아무것도 넣지 않고 거절
      addAll: async (rs: unknown[]) => {
        const got: [string, string][] = [];
        for (const r of rs) {
          const res = await net(r);
          if (!res.ok) throw new TypeError(`Cache.addAll: ${res.status} ${keyOf(r)}`);
          got.push([keyOf(r), await res.text()]);
        }
        for (const [k, b] of got) mm.set(k, b);
      },
    };
  };
  const caches = {
    open: async (n: string) => cacheOf(n),
    match: async (r: unknown) => {
      for (const m of stores.values()) if (m.has(keyOf(r))) return new Response(m.get(keyOf(r)));
      return undefined;
    },
    keys: async () => [...stores.keys()],
    delete: async (n: string) => stores.delete(n),
  };
  // 설치·활성은 최근 문서·공유 받기 자리(IndexedDB)를 열지 않는다 — 열면 적는다
  const indexedDB = {
    open: (name: string) => {
      w.idbOpens.push(name);
      return {};
    },
  };
  /** 판 v를 서버에 올린다(gh-pages force_orphan — 앞 판 파일은 모두 사라짐). missing은 빠진 파일(올리다 만 배포) */
  const deploy = (v: string, missing: string[] = []): void => {
    server.clear();
    for (const u of urlsOf(v)) if (!missing.includes(u)) server.set(new URL(u, SCOPE).href, `${v}:${u}`);
  };
  const load = (v: string): SwInst => {
    const inst: SwInst = { v, on: new Map(), worker: { state: 'installing' }, skipped: 0 };
    const self = {
      location: { origin: 'https://x.test' },
      registration: reg,
      clients: { claim: async () => void w.claims.push(v) },
      skipWaiting: () => void inst.skipped++,
      addEventListener: (t: string, f: (e: unknown) => void) => void inst.on.set(t, f),
    };
    new Function('self', 'caches', 'fetch', 'indexedDB', 'IDBKeyRange', serviceWorkerSource({ version: v, urls: urlsOf(v) }))(self, caches, net, indexedDB, { bound: () => ({}) });
    return inst;
  };
  const install = async (s: SwInst): Promise<boolean> => {
    let p: Promise<unknown> | undefined;
    s.on.get('install')!({ waitUntil: (x: Promise<unknown>) => (p = x) });
    try {
      await p;
      s.worker.state = 'installed';
      return true;
    } catch {
      s.worker.state = 'redundant';
      return false;
    }
  };
  const activate = async (s: SwInst): Promise<void> => {
    reg.active = s.worker;
    s.worker.state = 'activating';
    let p: Promise<unknown> | undefined;
    s.on.get('activate')!({ waitUntil: (x: Promise<unknown>) => (p = x) });
    await p;
    s.worker.state = 'activated';
  };
  /** 그 판이 맡은 페이지의 요청(손대지 않으면 네트워크 그대로) */
  const get = async (s: SwInst, path: string, nav = false): Promise<{ status: number; text: string } | string> => {
    let p: Promise<Response> | undefined;
    const request = { url: new URL(path, SCOPE).href, method: 'GET', mode: nav ? 'navigate' : 'no-cors', headers: new Headers(nav ? { accept: 'text/html' } : {}) };
    s.on.get('fetch')!({ request, respondWith: (x: Promise<Response>) => (p = x) });
    try {
      const res = await (p ?? net(request));
      return { status: res.status, text: await res.text() };
    } catch (e) {
      return `거절: ${(e as Error).message}`;
    }
  };
  const ncCaches = (): string[] => [...stores.keys()].filter((k) => k.startsWith('opencad-nc-'));
  return { w, reg, stores, deploy, load, install, activate, get, ncCaches };
}

/** 다른 앱 캐시(같은 출처 github.io 아래)를 둔다 */
function otherApps(stores: Map<string, Map<string, string>>): () => string[] {
  stores.set('opencad-step-1a2b', new Map([['https://x.test/opencad-step/assets/a.js', 'step']]));
  stores.set('opencad-skp-3c4d', new Map([['https://x.test/opencad-skp/assets/b.js', 'skp']]));
  return () => [...stores.keys()].filter((k) => !k.startsWith('opencad-nc-'));
}

describe('서비스 워커 본문 — 판 A → B·C·D 배포', () => {
  it('SW1 (라)(마)(바) 맡은 판 A가 있는 채 B·C(조각 하나 404 — 설치 실패)·D가 오면: 옛 탭은 A 캐시의 옛 조각, 새 탭은 새 조각, C 실패는 아무것도 지우지 않고, 캐시는 맡은 판과 기다리는 판 둘만(F3)', async () => {
    const bad: string[] = [];
    const sw = world();
    const others = otherApps(sw.stores);
    sw.deploy('A');
    const a = sw.load('A');
    if (!(await sw.install(a))) bad.push('A 설치 실패');
    await sw.activate(a);
    sw.deploy('B');
    const b = sw.load('B');
    if (!(await sw.install(b))) bad.push('B 설치 실패');
    // (마) 옛 탭(A 페이지)은 옛 이름, 새 탭(B 페이지 — HTML은 네트워크 먼저)은 새 이름 — 맡은 A의 fetch가 모든 캐시에서 제 이름 그대로
    const seen = [await sw.get(a, 'assets/sim-A.js'), await sw.get(a, 'assets/parse.worker-A.js'), await sw.get(a, 'assets/sim-B.js')];
    const want = [{ status: 200, text: 'A:assets/sim-A.js' }, { status: 200, text: 'A:assets/parse.worker-A.js' }, { status: 200, text: 'B:assets/sim-B.js' }];
    if (JSON.stringify(seen) !== JSON.stringify(want)) bad.push(`B 기다림 중 조각: ${JSON.stringify(seen)}`);
    // (라) C 배포가 조각 하나 빠짐 → 설치 실패(통째) — 옛 판 그대로, 지운 캐시 0
    sw.deploy('C', ['assets/sim-C.js']);
    const c = sw.load('C');
    if (await sw.install(c)) bad.push('(라) 조각 하나가 404인 C 설치가 성공함');
    if (JSON.stringify(sw.ncCaches()) !== JSON.stringify(['opencad-nc-A', 'opencad-nc-B', 'opencad-nc-C'])) bad.push(`(라) C 실패 뒤 캐시 ${sw.ncCaches().join('·')}`);
    if ((sw.stores.get('opencad-nc-C')?.size ?? 0) !== 0) bad.push('(라) 실패한 C 캐시에 반쯤 담김');
    const afterFail = await sw.get(a, 'assets/sim-A.js');
    if (typeof afterFail === 'string' || afterFail.text !== 'A:assets/sim-A.js') bad.push(`(라) C 실패 뒤 옛 조각: ${JSON.stringify(afterFail)}`);
    // (바) D 설치 — 기다리다 버려진 B·실패한 C의 캐시는 지우고 맡은 A(옛 탭이 씀)와 D만
    sw.deploy('D');
    const d = sw.load('D');
    if (!(await sw.install(d))) bad.push('D 설치 실패');
    if (JSON.stringify(sw.ncCaches()) !== JSON.stringify(['opencad-nc-A', 'opencad-nc-D'])) bad.push(`(바) 판마다 캐시가 쌓임: ${sw.ncCaches().join('·')}(맡은 A와 기다리는 D만이어야)`);
    if (JSON.stringify(others()) !== JSON.stringify(['opencad-step-1a2b', 'opencad-skp-3c4d'])) bad.push(`(바) 다른 앱 캐시: ${others().join('·')}`);
    // (마) 오프라인: 맡은 A의 페이지는 A의 HTML·조각으로 온전
    sw.w.online = false;
    const offline = [await sw.get(a, './', true), await sw.get(a, 'assets/index-A.js'), await sw.get(a, 'assets/sim-A.js'), await sw.get(a, 'assets/parse.worker-A.js')];
    const texts = offline.map((r) => (typeof r === 'string' ? r : r.text));
    if (JSON.stringify(texts) !== JSON.stringify(['A:./', 'A:assets/index-A.js', 'A:assets/sim-A.js', 'A:assets/parse.worker-A.js'])) bad.push(`(마) 오프라인 옛 판: ${texts.join(' | ')}`);
    if (sw.w.idbOpens.length) bad.push(`(바) 설치·활성이 IndexedDB를 엶: ${sw.w.idbOpens.join('·')}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('SW2 (나)(바) 다른 탭이 새로 고침(SKIP_WAITING) → D activate가 옛 A 캐시를 지우고 claim — 옛 탭의 옛 조각·워커는 서버 404를 그대로 넘긴다(앱이 받기 실패로 알아듣는다), 다른 앱 캐시·최근 문서는 그대로', async () => {
    const bad: string[] = [];
    const sw = world();
    const others = otherApps(sw.stores);
    sw.deploy('A');
    const a = sw.load('A');
    await sw.install(a);
    await sw.activate(a);
    sw.deploy('D');
    const d = sw.load('D');
    await sw.install(d);
    d.on.get('message')!({ data: { type: 'SKIP_WAITING' } });
    if (d.skipped !== 1) bad.push(`SKIP_WAITING → skipWaiting ${d.skipped}번`);
    await sw.activate(d);
    if (JSON.stringify(sw.ncCaches()) !== JSON.stringify(['opencad-nc-D'])) bad.push(`activate 뒤 캐시 ${sw.ncCaches().join('·')}`);
    if (JSON.stringify(sw.w.claims) !== JSON.stringify(['A', 'D'])) bad.push(`claim ${sw.w.claims.join('·')}`);
    if (JSON.stringify(others()) !== JSON.stringify(['opencad-step-1a2b', 'opencad-skp-3c4d'])) bad.push(`다른 앱 캐시: ${others().join('·')}`);
    // 옛 탭(A 페이지)을 이제 D가 맡는다 — 옛 조각·옛 워커는 캐시에 없고 서버에서 404(던지지 않고 그대로 — 브라우저 import()·new Worker가 실패를 알린다)
    const old = [await sw.get(d, 'assets/sim-A.js'), await sw.get(d, 'assets/parse.worker-A.js')].map((r) => (typeof r === 'string' ? r : r.status));
    if (JSON.stringify(old) !== JSON.stringify([404, 404])) bad.push(`옛 탭의 옛 조각·워커: ${old.join('·')}`);
    sw.w.online = false;
    const nowOff = [await sw.get(d, './', true), await sw.get(d, 'assets/sim-D.js')].map((r) => (typeof r === 'string' ? r : r.text));
    if (JSON.stringify(nowOff) !== JSON.stringify(['D:./', 'D:assets/sim-D.js'])) bad.push(`(마) 오프라인 새 판: ${nowOff.join(' | ')}`);
    if (sw.w.idbOpens.length) bad.push(`IndexedDB를 엶: ${sw.w.idbOpens.join('·')}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('SW3 (바) 맡은 판이 없는 처음 설치는 앞서 실패한 설치의 opencad-nc- 캐시를 지우고, 맡은 판이 넘겨받는 중(activating — 그 activate가 지운다)이면 설치는 지우지 않는다', async () => {
    const bad: string[] = [];
    const sw = world();
    const others = otherApps(sw.stores);
    sw.stores.set('opencad-nc-left', new Map());
    sw.deploy('A');
    const a = sw.load('A');
    await sw.install(a);
    if (JSON.stringify(sw.ncCaches()) !== JSON.stringify(['opencad-nc-A'])) bad.push(`처음 설치 뒤 캐시 ${sw.ncCaches().join('·')}(A만이어야)`);
    // A가 넘겨받는 중인데 B가 설치를 마침 — 지우는 것은 A의 activate 몫(맡은 판의 캐시를 잘못 고르지 않게)
    sw.stores.set('opencad-nc-older', new Map());
    sw.reg.active = { state: 'activating' };
    sw.deploy('B');
    const b = sw.load('B');
    await sw.install(b);
    if (JSON.stringify(sw.ncCaches()) !== JSON.stringify(['opencad-nc-A', 'opencad-nc-older', 'opencad-nc-B'])) bad.push(`넘겨받는 중 설치 뒤 캐시 ${sw.ncCaches().join('·')}`);
    if (JSON.stringify(others()) !== JSON.stringify(['opencad-step-1a2b', 'opencad-skp-3c4d'])) bad.push(`다른 앱 캐시: ${others().join('·')}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });
});

// ───────────────────────── 앱(가짜 SwContainer·가짜 Worker) ─────────────────────────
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
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
  }
  postMessage(msg: Posted): void {
    this.posted.push(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
}
const parseWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-parse');
const simWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-sim');
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 해석 워커처럼 받은 요청을 해석해 결과를 보낸다 */
function reply(w: FakeWorker, req: Posted = w.posted.at(-1)!): void {
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []);
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
}
/** 브라우저가 워커 파일을 받지 못했을 때 보내는 사건(글 없는 Event — 던진 오류는 글이 든 ErrorEvent) */
const notLoaded = (): Event => new Event('error', { cancelable: true });
const crash = (message = ''): ErrorEvent => new ErrorEvent('error', { message, cancelable: true });

type W = { v: string; state: string; postMessage(m: unknown): void; addEventListener(t: string, f: () => void): void; fire(): void };
/** 가짜 서비스 워커 손님: 판 A가 맡고 B가 기다린다(site-kit registerServiceWorker가 받는 꼴) */
function fakeContainer() {
  const posted: string[] = [];
  const on: Record<string, (() => void)[]> = {};
  const fire = (t: string): void => (on[t] ?? []).forEach((f) => f());
  const worker = (v: string, state: string): W => {
    const fns: (() => void)[] = [];
    return {
      v,
      state,
      postMessage: (m: unknown) => void posted.push(`${v} ${(m as { type: string }).type}`),
      addEventListener: (_t: string, f: () => void) => void fns.push(f),
      fire: () => fns.forEach((f) => f()),
    };
  };
  const A = worker('A', 'activated');
  const reg = {
    waiting: worker('B', 'installed') as W | null,
    installing: null as W | null,
    active: A as W | null,
    addEventListener: (t: string, f: () => void) => void (on[t] ??= []).push(f),
    update: async () => undefined,
  };
  const sw = {
    controller: A as unknown,
    register: async () => reg,
    addEventListener: (t: string, f: () => void) => void (on[t] ??= []).push(f),
  };
  /** 새 판 v가 설치되어 기다린다(앞에 기다리던 판은 버려진다) */
  const arrive = (v: string): W => {
    const w = worker(v, 'installing');
    reg.installing = w;
    fire('updatefound');
    w.state = 'installed';
    reg.waiting = w;
    reg.installing = null;
    w.fire();
    return w;
  };
  /** v가 맡는다(clients.claim — 이 탭에도 controllerchange) */
  const takeOver = (w: W): void => {
    w.state = 'activated';
    reg.active = w;
    reg.waiting = null;
    sw.controller = w;
    fire('controllerchange');
  };
  return { sw, reg, posted, arrive, takeOver };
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
const toastsWith = (text: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.toasts .toast')].filter((t) => t.textContent?.includes(text));
const shows = (text: string): boolean => !!document.body.textContent?.includes(text);

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/**
 * 다시 읽기(location.reload) 셈 — jsdom은 탐색을 하지 않고 가상 콘솔에 「Not implemented: navigation」을 낸다. 그 글만 세고(콘솔로 넘기지 않음),
 * 다른 jsdom 오류는 원래 듣개(콘솔 넘김)로 그대로 보낸다 — 파일 끝에 원래 듣개를 되돌린다
 */
const reloads: string[] = [];
let forward: ((e: Error) => void)[] = [];
const onJsdom = (e: Error): void => {
  if (/navigation/.test(e.message)) reloads.push(e.message);
  else for (const f of forward) f(e);
};
type VirtualConsole = {
  on(t: string, f: (e: Error) => void): void;
  off(t: string, f: (e: Error) => void): void;
  listeners(t: string): ((e: Error) => void)[];
  removeAllListeners(t: string): void;
};
const vconsole = (globalThis as unknown as { jsdom?: { virtualConsole?: VirtualConsole } }).jsdom?.virtualConsole;

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 240차 꼴). 단축키 조각은 실패시킬 것이라 받지 않는다
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
  forward = vconsole?.listeners('jsdomError') ?? [];
  vconsole?.removeAllListeners('jsdomError');
  vconsole?.on('jsdomError', onJsdom);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  vconsole?.off('jsdomError', onJsdom);
  for (const f of forward) vconsole?.on('jsdomError', f);
  forward = [];
});

describe('앱 — 새 배포 뒤 열린 옛 탭', () => {
  let box: ReturnType<typeof fakeContainer>;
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
    // 배포 빌드처럼(app.ts는 DEV가 아니고 서비스 워커를 쓸 수 있는 곳에서만 등록한다 — jsdom은 localhost)
    vi.stubEnv('DEV', false);
    box = fakeContainer();
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: box.sw });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    FakeWorker.made = [];
    ctl.failShortcuts = false;
    uncaught.length = 0;
    reloads.length = 0;
    localStorage.clear();
    history.replaceState(null, '', '/');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    delete (navigator as unknown as Record<string, unknown>).serviceWorker;
    document.body.innerHTML = '';
  });

  it('A1 (다)(나) 새 판 알림은 B·C 거듭 와도 하나·초점 그대로, 다른 탭이 고른 뒤(이 탭도 새 판이 맡음) 남은 「새로 고침」은 다시 읽는다(F2)', async () => {
    expect(vconsole, 'jsdom 가상 콘솔(다시 읽기 셈)').toBeTruthy();
    const bad: string[] = [];
    makeApp();
    const open = document.querySelector<HTMLElement>('.dropzone') ?? document.querySelector<HTMLElement>('button')!;
    open.focus();
    const focused = document.activeElement;
    if (!(await until(() => toastsWith('새 버전이 있습니다.').length === 1))) bad.push('B 알림 없음');
    box.arrive('C');
    expect(await until(() => toastsWith('새 버전이 있습니다.').length !== 1, 30)).toBe(false);
    const notes = toastsWith('새 버전이 있습니다.');
    if (notes.length !== 1) bad.push(`(다) A→B→C 알림 ${notes.length}개`);
    if (document.activeElement !== focused) bad.push(`(다) 알림이 초점을 옮김: ${(document.activeElement as HTMLElement | null)?.className}`);
    if (notes[0] && notes[0].getAttribute('role') !== 'status') bad.push(`(다) 알림 role ${notes[0].getAttribute('role')}`);
    // 다른 탭이 C를 골라 이 탭도 C가 맡는다 — 이 탭은 고르지 않았으니 저절로 다시 읽지 않는다(문서를 잃지 않게 — site-kit)
    box.takeOver(box.reg.waiting!);
    if (reloads.length) bad.push(`다른 탭이 고른 넘겨받기에 저절로 다시 읽음 ${reloads.length}`);
    notes[0]?.querySelector<HTMLButtonElement>('button.toast-act')?.click();
    expect(await until(() => reloads.length > 0, 200)).toBe(true);
    if (reloads.length !== 1) bad.push(`(나) 남은 「새로 고침」 누름이 다시 읽지 않음(다시 읽기 ${reloads.length} · 보낸 것 ${box.posted.join('·') || '없음'})`);
    if (toastsWith('새 버전이 있습니다.').length) bad.push('누른 알림이 남음');
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('A2 (나) 이 탭이 먼저 고르면 기다리는 판에 SKIP_WAITING → 넘겨받은 뒤 한 번 다시 읽는다(site-kit 길 그대로)', async () => {
    const bad: string[] = [];
    makeApp();
    expect(await until(() => toastsWith('새 버전이 있습니다.').length === 1)).toBe(true);
    const waiting = box.reg.waiting!;
    toastsWith('새 버전이 있습니다.')[0]?.querySelector<HTMLButtonElement>('button.toast-act')?.click();
    if (JSON.stringify(box.posted) !== JSON.stringify(['B SKIP_WAITING'])) bad.push(`보낸 것 ${box.posted.join('·')}`);
    if (reloads.length) bad.push(`넘겨받기 전 다시 읽음 ${reloads.length}`);
    box.takeOver(waiting);
    expect(await until(() => reloads.length > 0, 200)).toBe(true);
    if (reloads.length !== 1) bad.push(`넘겨받은 뒤 다시 읽기 ${reloads.length}`);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('A3 (가) 옛 탭의 해석·깎기 워커 파일 404(글 없는 error)는 새 판 안내 글(F1), 워커 안에서 던진 오류(글 있는·없는 ErrorEvent)는 그대로', async () => {
    const bad: string[] = [];
    const app = makeApp();
    const a = app.openBuffer('a.nc', bytes('G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n'));
    parseWorkers()[0]!.onerror?.(notLoaded());
    await a;
    if (app.state().error !== `a.nc: ${WORKER_GONE}`) bad.push(`해석 워커 404: 「${app.state().error}」`);
    if (app.state().busy) bad.push('해석 워커 404 뒤 덮개가 남음');
    const b = app.openBuffer('b.nc', bytes('G0 X1\nM30\n'));
    parseWorkers()[1]!.onerror?.(crash());
    await b;
    if (app.state().error !== `b.nc: ${PARSE_LOST}`) bad.push(`던진 오류(글 없음): 「${app.state().error}」`);
    // 깎기: 예제 프로그램(소재 상자가 선다)을 열고 깎기를 켠 뒤 깎기 워커 파일을 받지 못함
    const c = app.openBuffer('sample.nc', bytes(ncSampleProgram()));
    reply(parseWorkers()[2]!);
    if (!(await c)) bad.push('예제 열기 실패');
    await app.setSim(true);
    const sw1 = simWorkers()[0];
    sw1?.onerror?.(notLoaded());
    if (!shows(`시뮬레이션을 계산하지 못했습니다: ${WORKER_GONE}`)) bad.push(`깎기 워커 404: 「${document.querySelector('.sim-error, .toast.error')?.textContent ?? ''}」`);
    if (app.state().sim?.computing) bad.push('깎기 워커 404 뒤 계산 중 표시가 남음');
    await app.setSim(false);
    await app.setSim(true);
    simWorkers()[1]?.onerror?.(crash());
    if (!shows(`시뮬레이션을 계산하지 못했습니다: ${SIM_LOST}`)) bad.push('던진 오류(깎기)의 글이 바뀜');
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('A4 (가)(나) 옛 탭이 처음 받는 나눠 받는 조각이 404(CHUNK_FAIL)면 「…을(를) 불러오지 못했습니다.」 하나 — 다시 시도도 실패하면 「새로 고침」이 다시 읽는다', async () => {
    const bad: string[] = [];
    ctl.failShortcuts = true;
    const app = makeApp() as unknown as { openShortcuts(): void };
    app.openShortcuts();
    const failed = (): HTMLElement[] => toastsWith('키보드 단축키을(를) 불러오지 못했습니다.');
    if (!(await until(() => failed().length === 1))) bad.push('조각 실패 알림 없음');
    const act = (): HTMLButtonElement | null => failed()[0]?.querySelector<HTMLButtonElement>('button.toast-act') ?? null;
    if (act()?.textContent !== '다시 시도') bad.push(`첫 버튼 「${act()?.textContent}」`);
    act()?.click();
    expect(await until(() => act()?.textContent === '새로 고침')).toBe(true);
    if (failed().length !== 1) bad.push(`다시 시도 뒤 알림 ${failed().length}개`);
    if (act()?.textContent !== '새로 고침') bad.push(`또 실패 뒤 버튼 「${act()?.textContent}」`);
    act()?.click();
    expect(await until(() => reloads.length > 0, 200)).toBe(true);
    if (reloads.length !== 1) bad.push(`「새로 고침」 다시 읽기 ${reloads.length}`);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });
});
