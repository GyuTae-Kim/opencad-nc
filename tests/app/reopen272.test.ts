// @vitest-environment jsdom
/**
 * 272차: 문서를 거듭 열고 닫을 때 새는 것(듣개·워커·object URL·관찰자·시계) 견딤 — 사용자는 한 탭에서 G 코드 파일을 수십 개 차례로 연다(파일 고르기·끌어 놓기·최근 문서·
 * 예제·여러 파일 열기). 문서마다 거는 것을 다음 문서를 열 때 거두지 않으면 열 때마다 메모리·사건 처리가 쌓여 몇십 번 뒤 느려지거나 탭이 죽는다.
 * 감사 표는 .runtime/r272/progress.md 표와 같은 번호(L 듣개·W 워커·U object URL·O 관찰자·T 시계·C 코어·B 큰 배열).
 * - 셈(실제 앱 jsdom): 창·문서·몸의 addEventListener·removeEventListener를 vi.spyOn으로 감싸 살아 있는 듣개를, Worker·ResizeObserver·MutationObserver·
 *   URL.createObjectURL·revokeObjectURL은 가짜로 만든·끝낸 수를, matchMedia는 change 듣개 수를, 시계는 가짜 시계로 10초 뒤 남은 수(되풀이)를, rAF는 손으로 돌려
 *   다 비는지(고리)를 센다. 같은 작은 G 코드 문서를 다섯 번 차례로 열고(파일 고르기 길 openFile — 그림 저장 한 번씩) 깎기를 끈 채·켠 채(깎기 탭을 보며)
 *   「열기 한 번에 느는 수」가 0인지 본다 — 앱 평생 몫(생성자·처음 한 번)은 첫 열기에서만 는다.
 * - (마) 고친 것(C3 — app.ts openBuffer): 첫 문서를 3D 보기에 올리다 멈추면(코어 setScene — 메모리) 시작 화면으로 돌아가며 코어가 쥔 그 장면을 놓는다(clear).
 * - 큰 배열 고친 것(B1 — sim.ts docChanged): 깎기를 켠 채 문서를 바꾸면 옛 문서 소재 크기의 조각 삼각형 번호 배열(indexCache)을 놓는다.
 * - 소스 글: 워커·object URL·관찰자·뷰어를 만드는 자리(파일마다 줄 수 — 새 자리는 판정과 함께 표에)와 두 고침 줄.
 * 뷰어 코어(WebGL)는 가짜(코어처럼 장면을 먼저 잡고 올리다 멈출 수 있음), 해석은 진짜 손님(client.ts)과 가짜 Worker(받은 요청을 parseForView로 답함 — parse.worker.ts와
 * 같은 길), 깎기 워커는 같은 실행기(SimRunner)를 이 스레드에서. 가짜(spy·URL·Worker·관찰자·matchMedia·rAF)는 시험마다 처음 꼴로 되돌리고 파일 끝에도 되돌린다(ci-guard 19번),
 * 깎기 탭 시계는 useSimTimers(18번), 기다림은 가짜 시계·마감 시간과 조건(13번).
 */
import { File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ctl = vi.hoisted(() => ({
  /** 참이면 다음 setScene 한 번이 장면을 잡은 뒤 RangeError(코어 안 할당 실패 흉내 — 코어는 sceneRef를 먼저 잡는다) */
  refuse: false,
}));

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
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
    /** 코어가 쥔 장면(시험이 본다 — 앱이 부르는 이름과 겹치지 않게) */
    held: unknown = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      FakeViewer.last = this;
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return this.held;
    }
    setScene(s: unknown): void {
      this.held = s;
      if (ctl.refuse) {
        ctl.refuse = false;
        throw new RangeError('Array buffer allocation failed');
      }
    }
    /** 코어 clear(): 장면을 놓는다 */
    clear(): void {
      this.held = null;
    }
    /** 조각만 바꾸기는 하지 않는다(늘 장면 전체 — scheduleRefresh 길) */
    setMesh(): boolean {
      return false;
    }
    getCamera(): object {
      return { cam: 1 };
    }
    toBlob(): Promise<Blob> {
      return Promise.resolve(new Blob(['png'], { type: 'image/png' }));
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
import { installLocalization } from '../../src/app/i18n';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import type { SimRequest, SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const enc = new TextEncoder();
/** 소재 w×h mm를 한 번 도는 작은 G 코드(경고 없음) */
const program = (w: number, h: number): string => `G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X${w}\nG1 Y${h}\nG0 Z5\nM30\n`;
const PROGRAM = program(20, 10);
/** 파일 고르기·끌어 놓기로 고른 파일(jsdom Blob에는 arrayBuffer가 없다 — Node File, 252차 꼴). 고를 때마다 새 File(같은 내용) */
const nodeFile = (name: string, text: string): File => new NodeFile([enc.encode(text) as Uint8Array<ArrayBuffer>], name) as unknown as File;

// ───────────────────────── 가짜 Worker(해석·깎기 — 이름으로 가름) ─────────────────────────
interface Posted {
  type: string;
  id?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  static made: FakeWorker[] = [];
  /** 깎기 워커가 같은 실행기를 이 스레드에서 돌리는지(아니면 받은 요청을 버린다) */
  static runSim = false;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  terminated = false;
  private readonly runner: SimRunner | null = null;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
    if (opts.name === 'opencad-nc-sim' && FakeWorker.runSim)
      this.runner = new SimRunner(
        (msg: SimResponse) => void setTimeout(() => !this.terminated && this.onmessage?.({ data: msg }), 0),
        (run) => void setTimeout(() => !this.terminated && run(), 0),
      );
  }
  postMessage(msg: Posted): void {
    if (this.terminated) return;
    if (this.opts.name !== 'opencad-nc-parse') return void this.runner?.handle(msg as unknown as SimRequest);
    // 해석 워커처럼(parse.worker.ts open) 받은 요청을 해석해 답한다 — 시계 밖(마이크로태스크)
    void Promise.resolve().then(() => {
      if (this.terminated) return;
      const result = parseForView(msg.name!, new Uint8Array(msg.bytes!), msg.nc ?? {}, () => {}, []);
      this.onmessage?.({ data: { id: msg.id, type: 'done', result } });
    });
  }
  terminate(): void {
    this.terminated = true;
  }
}
const liveWorkers = (name: string): number => FakeWorker.made.filter((w) => w.opts.name === name && !w.terminated).length;

// ───────────────────────── 창·문서·몸 듣개(vi.spyOn) ─────────────────────────
interface Entry {
  readonly type: string;
  readonly fn: unknown;
  readonly capture: boolean;
}
type Listen = (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
const live = new Map<EventTarget, Entry[]>();
const captureOf = (o?: boolean | EventListenerOptions): boolean => (typeof o === 'boolean' ? o : !!o?.capture);
function unnote(t: EventTarget, type: string, fn: unknown, opts?: boolean | EventListenerOptions): void {
  const list = live.get(t);
  const capture = captureOf(opts);
  const i = list ? list.findIndex((e) => e.type === type && e.fn === fn && e.capture === capture) : -1;
  if (i >= 0) list!.splice(i, 1);
}
function note(t: EventTarget, type: string, fn: unknown, opts?: boolean | AddEventListenerOptions): void {
  if (!fn) return;
  const list = live.get(t) ?? [];
  const capture = captureOf(opts);
  // 같은 사건·처리기·capture는 하나(브라우저 꼴)
  if (!list.some((e) => e.type === type && e.fn === fn && e.capture === capture)) list.push({ type, fn, capture });
  live.set(t, list);
  // { signal }로 단 것은 그 신호가 끊기면 떨어진다(AbortController 꼴)
  const signal = typeof opts === 'object' ? opts.signal : undefined;
  signal?.addEventListener('abort', () => unnote(t, type, fn, opts), { once: true });
}
/** 감싼 세 대상(창은 vitest jsdom 환경에서 전역 자신 — 묶은 함수가 제 속성이다) */
const watched = (): EventTarget[] => [window, document, document.body];
function watch(): void {
  for (const t of watched()) {
    const target = t as unknown as Record<'addEventListener' | 'removeEventListener', Listen>;
    const add = target.addEventListener;
    const remove = target.removeEventListener;
    vi.spyOn(target, 'addEventListener').mockImplementation((type, fn, opts) => {
      note(t, type, fn, opts);
      add.call(t, type, fn, opts);
    });
    vi.spyOn(target, 'removeEventListener').mockImplementation((type, fn, opts) => {
      unnote(t, type, fn, opts);
      remove.call(t, type, fn, opts);
    });
  }
}
/** spy를 되돌린 뒤 물려받은 함수를 감쌌던 문서·몸에 남은 제 속성을 지운다(프로토타입 함수로) */
function unwatch(): void {
  vi.restoreAllMocks();
  for (const t of [document, document.body])
    for (const k of ['addEventListener', 'removeEventListener'])
      if (Object.prototype.hasOwnProperty.call(t, k)) delete (t as unknown as Record<string, unknown>)[k];
  live.clear();
}

// ───────────────────────── 관찰자·matchMedia·object URL·rAF 가짜 ─────────────────────────
const ros = new Set<FakeRO>();
class FakeRO {
  readonly targets = new Set<Element>();
  constructor(_cb: ResizeObserverCallback) {
    ros.add(this);
  }
  observe(el: Element): void {
    this.targets.add(el);
  }
  unobserve(el: Element): void {
    this.targets.delete(el);
  }
  disconnect(): void {
    this.targets.clear();
    ros.delete(this);
  }
}
const RealMO = globalThis.MutationObserver;
let moLive = 0;
class CountMO extends RealMO {
  private on = true;
  constructor(cb: MutationCallback) {
    super(cb);
    moLive++;
  }
  override disconnect(): void {
    if (this.on) moLive--;
    this.on = false;
    super.disconnect();
  }
}
const mqlFns = new Set<unknown>();
const matchMediaStub = (media: string): object => ({
  media,
  matches: false,
  onchange: null,
  addEventListener: (t: string, f: unknown) => t === 'change' && mqlFns.add(f),
  removeEventListener: (t: string, f: unknown) => t === 'change' && mqlFns.delete(f),
  addListener: (f: unknown) => mqlFns.add(f),
  removeListener: (f: unknown) => mqlFns.delete(f),
  dispatchEvent: () => false,
});
const urls = new Set<string>();
let urlSeq = 0;
const urlDesc = { createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'), revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL') };
function fakeUrls(): void {
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => (urls.add(`blob:r272-${++urlSeq}`), `blob:r272-${urlSeq}`) });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (u: string): void => void urls.delete(u) });
}
function restoreUrls(): void {
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = urlDesc[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
  urls.clear();
}
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
let frameAt = 0;
/** 걸린 프레임을 다 빌 때까지 돌린다(한 번에 그때 걸린 것 — 서른 번 넘게 다시 걸리면 고리로 본다). 남은 프레임 수 */
function drainFrames(): number {
  for (let i = 0; i < 30 && frames.size; i++) {
    const now = [...frames.values()];
    frames.clear();
    frameAt += 16;
    for (const cb of now) cb(frameAt);
  }
  return frames.size;
}

// ───────────────────────── 셈 ─────────────────────────
interface Snap {
  window: number;
  document: number;
  body: number;
  parseWorkers: number;
  simWorkers: number;
  objectUrls: number;
  resizeObservers: number;
  resizeTargets: number;
  mutationObservers: number;
  mediaListeners: number;
}
function snap(): Snap {
  const n = (t: EventTarget): number => live.get(t)?.length ?? 0;
  let resizeTargets = 0;
  for (const r of ros) resizeTargets += r.targets.size;
  return {
    window: n(window),
    document: n(document),
    body: n(document.body),
    parseWorkers: liveWorkers('opencad-nc-parse'),
    simWorkers: liveWorkers('opencad-nc-sim'),
    objectUrls: urls.size,
    resizeObservers: ros.size,
    resizeTargets,
    mutationObservers: moLive,
    mediaListeners: mqlFns.size,
  };
}

type Inside = { startEl: HTMLElement; viewEl: HTMLElement };
const inside = (app: NcViewerApp): Inside => app as unknown as Inside;
function makeApp(): { app: NcViewerApp; root: HTMLElement } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) }), root };
}
/** 조건이 설 때까지(마감 시간 — ci-guard 13번, 진짜 시계에서만) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
let dispose: (() => void) | undefined;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  // 파일 끝: 가짜를 모두 되돌린다(ci-guard 19번 — 시계는 setupFiles도 비운다)
  vi.useRealTimers();
  unwatch();
  vi.unstubAllGlobals();
  restoreUrls();
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeRO);
  vi.stubGlobal('MutationObserver', CountMO);
  vi.stubGlobal('matchMedia', matchMediaStub);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.made = [];
  FakeWorker.runSim = false;
  ctl.refuse = false;
  fakeUrls();
  ros.clear();
  mqlFns.clear();
  moLive = 0;
  frames.clear();
  uncaught.length = 0;
  localStorage.clear();
  watch();
  // 그림 저장의 내려받기 누름은 jsdom이 길 바꾸기(없음)로 받아 쌓기 흔적만 남긴다 — 누름만 받는다(주소 만들기·거두기 셈은 그대로)
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.useRealTimers();
  unwatch();
  vi.unstubAllGlobals();
  restoreUrls();
  frames.clear();
  document.body.innerHTML = '';
  localStorage.clear();
});

/**
 * 같은 문서를 다섯 번 연다(첫 열기는 진짜 시계 — 뷰어·조각 받기, 그 뒤 가짜 시계). 열 때마다 그림 저장 한 번·프레임 다 돌리기·10초 흘리기 뒤 셈 —
 * 둘째~다섯째 열기에서 는 것을 모두 적는다(어긴 것 목록)
 */
async function fiveOpens(sim: boolean): Promise<{ bad: string[]; rounds: Snap[]; first: Snap }> {
  const { app, root } = makeApp();
  dispose = await installLocalization(root);
  const first = snap();
  const bad: string[] = [];
  const rounds: Snap[] = [];
  for (let k = 1; k <= 5; k++) {
    expect(await app.openFile(nodeFile('part272.nc', PROGRAM)), `${k}번째 열기`).toBe(true);
    if (k === 1) {
      // 뷰어·조각을 받은 뒤부터 가짜 시계(되풀이 시계 셈 — 10초 뒤 남은 것)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
      if (sim) {
        await app.setSim(true);
        expect(app.state().sim?.on).toBe(true);
      }
    }
    // 깎기를 켰으면 깎기 탭을 보며(문서마다 첫 탭으로 돌아온다)
    if (sim) root.querySelector<HTMLButtonElement>('.panel-tab[data-tab="sim"]')!.click();
    await app.savePng();
    const loopA = drainFrames();
    await vi.advanceTimersByTimeAsync(10_000);
    const loopB = drainFrames();
    const timers = vi.getTimerCount();
    if (loopA || loopB) bad.push(`${k}번째 열기: 프레임을 돌려도 다시 걸리는 rAF ${loopA + loopB}(고리)`);
    if (timers) bad.push(`${k}번째 열기: 10초 뒤 남은 시계 ${timers}(되풀이)`);
    if (sim && !app.state().sim?.stats) bad.push(`${k}번째 열기: 깎기 결과 없음`);
    const now = snap();
    const prev = rounds.at(-1);
    if (prev)
      for (const key of Object.keys(now) as (keyof Snap)[]) if (now[key] > prev[key]) bad.push(`${k}번째 열기: ${key} ${prev[key]} → ${now[key]}`);
    rounds.push(now);
  }
  expect(app.state().docName).toBe('part272.nc');
  if (sim) await app.setSim(false);
  return { bad, rounds, first };
}

describe('같은 문서를 다섯 번 차례로 열기 — 열기 한 번에 느는 수 0(L·W·U·O·T)', () => {
  it('깎기 끈 채: 창·문서·몸 듣개·워커·object URL·관찰자·matchMedia 듣개는 첫 열기 뒤 늘지 않고, 되풀이 시계·rAF 고리 없음', async () => {
    const t0 = Date.now();
    const { bad, rounds, first } = await fiveOpens(false);
    // 해석 워커는 하나를 다시 쓰고(W1), 깎기 워커는 없다. 그림 저장 주소는 4초 뒤 거둔다(U1)
    const end = rounds.at(-1)!;
    expect([bad, [end.parseWorkers, end.simWorkers, end.objectUrls, FakeWorker.made.length], uncaught], JSON.stringify(rounds)).toEqual([[], [1, 0, 0, 1], []]);
    console.info(`272차 깎기 끔: 앱만 ${JSON.stringify(first)} · 열기마다 ${JSON.stringify(rounds)} · ${Date.now() - t0} ms`);
  });

  it('깎기 켠 채(깎기 탭을 보며): 문서마다 깎기 워커를 새로 만들고 앞 것을 끝내 살아 있는 것은 하나 — 그 밖도 첫 열기 뒤 늘지 않음', async () => {
    FakeWorker.runSim = true;
    const t0 = Date.now();
    const { bad, rounds, first } = await fiveOpens(true);
    const end = rounds.at(-1)!;
    const sims = FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-sim');
    // 깎기를 끈 뒤(setSim(false)) 깎기 워커는 모두 끝났다 — 다섯 문서에 다섯 번 만들었다
    expect([bad, [end.parseWorkers, end.simWorkers, sims.length, liveWorkers('opencad-nc-sim')], uncaught], JSON.stringify(rounds)).toEqual([[], [1, 1, 5, 0], []]);
    console.info(`272차 깎기 켬: 앱만 ${JSON.stringify(first)} · 열기마다 ${JSON.stringify(rounds)} · ${Date.now() - t0} ms`);
  });
});

describe('(마) 코어 장면 놓기(272차 고침 — C3)', () => {
  it('첫 문서를 3D 보기에 올리다 멈추면(setScene — 메모리) 시작 화면으로 돌아가며 코어가 쥔 그 장면을 놓는다 — 다시 열면 열림', async () => {
    const { app } = makeApp();
    ctl.refuse = true;
    expect(await app.openFile(nodeFile('big272.nc', PROGRAM))).toBe(false);
    const v = fake.FakeViewer.last!;
    const bad: string[] = [];
    if (v.held) bad.push('시작 화면인데 코어가 멈춘 장면을 쥠(clear를 부르지 않음)');
    if (app.state().docName !== null) bad.push(`문서 ${app.state().docName}`);
    if (inside(app).startEl.hidden || !inside(app).viewEl.hidden) bad.push('시작 화면이 아님');
    expect(await app.openFile(nodeFile('ok272.nc', PROGRAM))).toBe(true);
    if (!v.held) bad.push('다시 연 문서의 장면이 없음');
    expect([bad, app.state().docName, uncaught]).toEqual([[], 'ok272.nc', []]);
  });
});

/** 깎기 탭(SimView)의 속(private — 시험만 읽는다) */
interface SimInside {
  indexCache: Map<string, Uint32Array>;
  tiles: ({ indices: Uint32Array } | null)[];
}

describe('큰 배열(272차 고침 — B1)', () => {
  it('깎기를 켠 채 소재 크기가 다른 문서를 차례로 열면 옛 문서 소재 크기의 조각 삼각형 번호 배열(indexCache)이 남지 않는다', async () => {
    FakeWorker.runSim = true;
    const { app } = makeApp();
    const sizes: [number, number][] = [
      [20, 10],
      [37, 23],
      [51, 17],
      [29, 41],
      [63, 12],
    ];
    const bad: string[] = [];
    const seen: string[] = [];
    for (const [i, [w, h]] of sizes.entries()) {
      expect(await app.openFile(nodeFile(`size${i}.nc`, program(w, h)))).toBe(true);
      if (!i) await app.setSim(true);
      const sim = (app as unknown as { sim: SimInside }).sim;
      // 깎기 결과가 다 올 때까지(조각이 모두 차고 계산이 끝남 — 마감 시간)
      expect(await until(() => !!app.state().sim?.stats && !app.state().sim?.computing && sim.tiles.length > 0 && sim.tiles.every((t) => !!t)), `${w}×${h} 깎기`).toBe(true);
      const used = new Set(sim.tiles.map((t) => t!.indices));
      const stale = [...sim.indexCache.values()].filter((a) => !used.has(a));
      const bytes = stale.reduce((n, a) => n + a.byteLength, 0);
      seen.push(`${w}×${h}: 캐시 ${sim.indexCache.size}·옛 ${stale.length}(${bytes} B)`);
      if (stale.length) bad.push(`${i + 1}번째 문서 ${w}×${h}: 옛 문서 크기의 배열 ${stale.length}개 ${bytes} B 남음(캐시 ${sim.indexCache.size})`);
    }
    await app.setSim(false);
    expect([bad, uncaught], seen.join(' · ')).toEqual([[], []]);
  });
});

// ───────────────────────── 소스 글 ─────────────────────────
function srcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir)).sort()) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...srcFiles(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}
/** 주석 줄(//·*·/* 로 시작)을 뺀 코드 줄 */
const codeLines = (f: string): string[] => read(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
/** 함수 몸통(머리 줄부터 다음 머리 줄 앞까지)의 코드 줄 */
function body(f: string, head: string, next: string): string[] {
  const lines = codeLines(f);
  const a = lines.findIndex((l) => l.includes(head));
  const b = lines.findIndex((l, i) => i > a && l.includes(next));
  return a < 0 || b < 0 ? [] : lines.slice(a, b);
}

/** progress.md 표의 만드는·거두는 자리: 꼴마다 파일별 코드 줄 수와 판정 */
const SITES: readonly { readonly what: string; readonly files: Readonly<Record<string, number>>; readonly row: string }[] = [
  { what: 'new Worker(', files: { 'src/app/client.ts': 1, 'src/app/craft-solid-ui.ts': 1, 'src/app/rest-ui.ts': 1, 'src/app/shape-ui.ts': 1, 'src/app/sim.ts': 1, 'src/app/swap-ui.ts': 1 }, row: 'W8 3D 모형에서 짓는 상자마다 하나(661차 — 상자를 닫으면 끝냄) · W7 남은 살을 찾고 지은 길을 확인하는 것마다(641차 — 답 · 오류 · 그만두기에 끝냄) · W6 공구를 바꿔 깎은 모양을 한 번 견주는 것마다(640차 — 답 · 오류 · 그만두기에 끝냄) · W1 해석 워커 하나를 다시 씀 · W2 깎기 계산마다(앞 것은 stop이 끝냄) · W3 깎은 모양 견주기마다(590차 — 앞 것은 drop이 끝냄. 604차부터 목표 모양과 견주는 것은 하나를 다시 씀)' },
  { what: '.terminate()', files: { 'src/app/client.ts': 2, 'src/app/craft-solid-ui.ts': 1, 'src/app/fixture-ui.ts': 5, 'src/app/rest-ui.ts': 1, 'src/app/shape-ui.ts': 1, 'src/app/sim.ts': 2, 'src/app/swap-ui.ts': 1, 'src/app/turn-ui.ts': 2 }, row: 'W5 선반을 깎는 워커(새로 시작하거나 끄면)와 작업 시트를 위해 한 번 따로 보는 워커(614차 — 고정구도) · W4 고정구에 닿는지 셈하기 · 파일 읽기(613차 — 답 · 오류 · 새로 셈하기 · 끄기) · W1 취소·오류 · W2 stop(새 문서·끄기·오류)과 깎는 양 재기의 끝(607차 — 답·오류·그만두기) · W3 끄기·다른 문서와 끝남·오류(590차 — 604차에 quit 한 줄로)' },
  // 577차: 작업 시트의 3D 그림(sheet.ts) — 다음 시트를 만들거나 화면을 인쇄할 때, 또는 그사이 문서가 바뀌면 거둠(한 번에 하나)
  { what: 'URL.createObjectURL(', files: { 'src/app/app.ts': 1, 'src/app/export-data.ts': 1, 'src/app/set-sheet.ts': 1, 'src/app/share-file.ts': 1, 'src/app/sheet.ts': 1 }, row: 'U4 작업 시트 그림(588차 여러 짝도 — 시트가 쥐고 free가 한꺼번에 놓음) · U1 그림 저장 · U2 공유용 HTML 저장(유입 ④-2) · U3 표 CSV·STL(574차)' },
  { what: 'URL.revokeObjectURL(', files: { 'src/app/app.ts': 1, 'src/app/export-data.ts': 1, 'src/app/share-file.ts': 1, 'src/app/sheet.ts': 2 }, row: 'U4 free(다음 시트·인쇄·문서 바뀜·그만둠)·풀지 못한 그림 · U1·U2·U3 4초 뒤 거둠' },
  { what: 'new ResizeObserver(', files: { 'src/app/app.ts': 1, 'src/app/doc-late.ts': 1, 'src/app/measure-lock.ts': 1, 'src/app/panel-late.ts': 1, 'src/view/vlist.ts': 1 }, row: 'O1~O4 앱 평생·처음 한 번 · 562차 재생 띠 맞춤(doc-late.ts — 첫 알림에서 뗌)' },
  { what: 'new MutationObserver(', files: { 'src/app/i18n.ts': 2 }, row: 'O5 번역층 — 앱 평생(dispose가 끊음)' },
  { what: 'Viewer3d(this.viewEl', files: { 'src/app/app.ts': 1 }, row: 'C1 뷰어는 앱에 하나(ensureViewer 가드)' },
  // 588차: 여러 짝의 그림을 뜨는 화면 밖 보기 하나 — 다 뜨거나 그만두거나 실패하면 dispose(printPairs의 finally)
  { what: '.Viewer3d(host', files: { 'src/app/set-sheet.ts': 1 }, row: 'C4 그림을 뜨는 동안만 하나' },
  { what: 'v?.dispose();', files: { 'src/app/set-sheet.ts': 1 }, row: 'C4 close' },
];

describe('소스 글(272차)', () => {
  it('워커·object URL·관찰자·뷰어를 만드는·거두는 자리는 표 그대로(파일마다 줄 수), 두 고침 줄(C3 코어 장면 놓기·B1 색인 배열 놓기)이 그 함수 몸통에 있다', () => {
    const want: Record<string, Record<string, number>> = {};
    const seen: Record<string, Record<string, number>> = {};
    for (const s of SITES) want[s.what] = { ...s.files };
    for (const f of srcFiles('src'))
      for (const l of codeLines(f))
        for (const s of SITES)
          if (l.includes(s.what)) {
            const m = (seen[s.what] ??= {});
            m[f] = (m[f] ?? 0) + 1;
          }
    const fixes = {
      c3: body('src/app/app.ts', 'async openBuffer(', 'async reparse(').some((l) => l.trim() === 'this.viewer?.clear();'),
      b1: body('src/app/sim.ts', 'docChanged(d: NcDoc | null', 'follow(d: NcDoc)').some((l) => l.trim() === 'this.indexCache.clear();'),
    };
    expect({ seen, fixes }).toEqual({ seen: want, fixes: { c3: true, b1: true } });
  });
});
