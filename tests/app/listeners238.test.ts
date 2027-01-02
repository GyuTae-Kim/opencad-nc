// @vitest-environment jsdom
/**
 * 238차: 파일을 다시 열 때마다·패널 탭을 다시 그릴 때마다·깎기를 켤 때마다·단축키 창을 열 때마다·측정을 켤 때마다 창·문서·오래 사는 칸(앱 뿌리·3D 보기 칸·
 * 측정 띠·코드 목록·패널 틀)에 다는 듣기(addEventListener)와 관찰자(MutationObserver·ResizeObserver·matchMedia 듣기)가 쌓이지 않는지 본다.
 * 감사 표는 .runtime/r238/progress.md 표 1과 같은 번호(쌓이는 자리 0 — 고친 것 없음, 이 파일은 셈만).
 * - 실제 앱(jsdom): EventTarget.prototype.addEventListener·removeEventListener를 감싸 살아 있는 듣기(같은 사건·처리기·capture는 하나 — 브라우저 꼴)를
 *   대상(창·문서·앱 뿌리 안 붙은 칸·그 밖 붙은 칸)마다 세고, 걸음마다 다섯 번 되풀이해 둘째 뒤와 다섯째 뒤 셈이 같은지 본다 —
 *   ResizeObserver는 흉내(만듦·disconnect·관찰 칸·떼어진 관찰 칸), MutationObserver는 감싸기(만듦·disconnect), matchMedia는 흉내(change 듣기 수).
 * - 소스 글: 표 1 줄은 줄 글 그대로(수까지), 그 밖 addEventListener 줄(그때 새로 만든 칸·생성자에서 한 번 만든 보통 칸 — 칸과 함께 사라짐)은 파일마다 줄 수 —
 *   새 자리는 판정과 함께 표에 더해야 통과한다(keyboard-trap233·pointer-cancel232 소스 셈과 같은 꼴). 표 밖 줄이 창·문서·뿌리·3D 보기 칸에 달면 실패.
 * 뷰어 코어(WebGL)는 가짜(측정 켜기 값만 — 코어 안 듣기는 node_modules 몫, 보고만), 해석은 워커와 같은 길(parseForView), 깎기 워커는 아무것도 하지 않는 칸.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    // 측정을 켜고 끌 때 앱이 값으로 읽는 것(가짜의 Proxy는 없는 이름에 함수를 돌려준다)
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
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 살아 있는 듣기·관찰자 세기 ─────────────────────────
interface Entry {
  readonly type: string;
  readonly fn: unknown;
  readonly capture: boolean;
}
const live = new Map<EventTarget, Entry[]>();
const proto = EventTarget.prototype;
const realAdd = proto.addEventListener;
const realRemove = proto.removeEventListener;
const captureOf = (o?: boolean | EventListenerOptions): boolean => (typeof o === 'boolean' ? o : !!o?.capture);
type Listen = (type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => void;
function note(t: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | EventListenerOptions): void {
  if (!fn) return;
  const list = live.get(t) ?? [];
  const capture = captureOf(opts);
  if (!list.some((e) => e.type === type && e.fn === fn && e.capture === capture)) list.push({ type, fn, capture });
  live.set(t, list);
}
function unnote(t: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | EventListenerOptions): void {
  const list = live.get(t);
  const capture = captureOf(opts);
  const i = list ? list.findIndex((e) => e.type === type && e.fn === fn && e.capture === capture) : -1;
  if (i >= 0) list!.splice(i, 1);
}
/**
 * 문서·칸은 EventTarget.prototype을 감싼다. 창은 vitest jsdom 환경이 전역(window === globalThis)에 jsdom 창의 함수를 묶어(bind) 둔 것이라
 * 프로토타입을 거치지 않는다 — 전역 addEventListener·removeEventListener를 따로 감싼다(vi.stubGlobal — 끝나면 되돌림)
 */
function wrap(): void {
  proto.addEventListener = function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions): void {
    note(this, type, fn, opts);
    realAdd.call(this, type, fn, opts);
  };
  proto.removeEventListener = function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | EventListenerOptions): void {
    unnote(this, type, fn, opts);
    realRemove.call(this, type, fn, opts);
  };
  const winAdd: Listen = window.addEventListener;
  const winRemove: Listen = window.removeEventListener;
  vi.stubGlobal('addEventListener', ((type, fn, opts) => {
    note(window, type, fn, opts);
    winAdd.call(window, type, fn, opts);
  }) as Listen);
  vi.stubGlobal('removeEventListener', ((type, fn, opts) => {
    unnote(window, type, fn, opts);
    winRemove.call(window, type, fn, opts);
  }) as Listen);
}

/** ResizeObserver 흉내: 살아 있는 것과 그 관찰 칸 */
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
/** MutationObserver 감싸기: 만든 수 − 끊은 수(시험 자신의 기다림은 RealMO) */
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
/** matchMedia 흉내: 모든 목록의 change 듣기 */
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

interface Snap {
  window: number;
  document: number;
  /** 앱 뿌리 안 붙은 칸 */
  app: number;
  /** 그 밖 붙은 칸(body의 알림 상자 등) */
  body: number;
  ro: number;
  roTargets: number;
  roDetached: number;
  mo: number;
  mql: number;
}
function snap(root: HTMLElement): Snap {
  const s: Snap = { window: 0, document: 0, app: 0, body: 0, ro: ros.size, roTargets: 0, roDetached: 0, mo: moLive, mql: mqlFns.size };
  for (const [t, list] of live) {
    if (!list.length) continue;
    if (t === window) s.window += list.length;
    else if (t === document) s.document += list.length;
    else if (t instanceof Node && t.isConnected) s[root.contains(t) ? 'app' : 'body'] += list.length;
  }
  for (const r of ros)
    for (const el of r.targets) {
      s.roTargets++;
      if (!el.isConnected) s.roDetached++;
    }
  return s;
}

// ───────────────────────── DOM 도우미 ─────────────────────────
const until = async (ok: () => boolean, ms = 4000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — ci-guard 13번: 횟수가 아니라 시간과 조건) */
const quiet = (quietMs = 20): Promise<void> =>
  new Promise((done) => {
    let t: ReturnType<typeof setTimeout>;
    const fin = (): void => {
      clearTimeout(t);
      clearTimeout(cap);
      mo.disconnect();
      done();
    };
    const mo = new RealMO(() => {
      clearTimeout(t);
      t = setTimeout(fin, quietMs);
    });
    mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(fin, quietMs);
    const cap = setTimeout(fin, 4000);
  });

let dispose: (() => void) | undefined;
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각(깎기·정보 탭·3D 보기 위 UI·측정 도구·단축키 창·예제)을 미리 받아 둔다(ci-guard 5번 — 234·235차 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  await import('../../src/view/sample');
});
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeRO);
  vi.stubGlobal('MutationObserver', CountMO);
  vi.stubGlobal('matchMedia', matchMediaStub);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  // 깎기 워커는 계산하지 않는다(켜고 끄는 길만 — 끄면 terminate)
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(): void {}
      terminate(): void {}
    },
  );
  localStorage.clear();
  wrap();
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  proto.addEventListener = realAdd;
  proto.removeEventListener = realRemove;
  live.clear();
  ros.clear();
  mqlFns.clear();
  moLive = 0;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('238차: 다시 열 때마다 쌓이는 듣기·관찰자', () => {
  it('예제 열기(+ 패널 탭 모두 다시 그리기)·깎기 켜고 끄기·단축키 창 열고 닫기·측정 켜고 끄기를 다섯 번씩 — 살아 있는 듣기·관찰자 수는 둘째 뒤와 다섯째 뒤가 같다', async () => {
    const t0 = Date.now();
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
    dispose = await installLocalization(root);
    const seen: Record<string, Snap[]> = {};
    const rounds = async (name: string, step: () => Promise<void>): Promise<void> => {
      const at: Snap[] = [];
      for (let i = 1; i <= 5; i++) {
        await step();
        await quiet();
        if (i === 2 || i === 5) at.push(snap(root));
      }
      seen[name] = at;
    };
    const first = snap(root);

    await rounds('열기', async () => {
      expect(await app.openSample()).toBe(true);
      await quiet();
      const tabs = [...root.querySelectorAll<HTMLElement>('.panel-tab')].map((b) => b.dataset.tab!);
      expect(tabs.length).toBeGreaterThan(2);
      for (const tab of tabs) {
        root.querySelector<HTMLButtonElement>(`.panel-tab[data-tab="${tab}"]`)!.click();
        await quiet();
      }
    });
    expect(app.state().measureTools, '측정 도구를 붙였다(W8·W9·E5·E6·E9·E10·R2)').toBe(true);

    await rounds('깎기', async () => {
      await app.setSim(true);
      await quiet();
      expect(app.state().sim?.on).toBe(true);
      await app.setSim(false);
      expect(app.state().sim?.on).toBe(false);
    });

    const keysItem = [...root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.querySelector('span')?.textContent === '키보드 단축키')!;
    await rounds('단축키 창', async () => {
      keysItem.click();
      await until(() => !!root.querySelector('[role="dialog"][aria-modal="true"]'));
      root.querySelector<HTMLButtonElement>('.sc-close')!.click();
      // 단면 상자(.sec-pop)도 role=dialog라 모달(창)만 본다
      expect(root.querySelector('[aria-modal="true"]')).toBeNull();
    });

    await rounds('측정', async () => {
      app.toggleMeasure(true);
      await quiet();
      expect(app.state().measuring).toBe(true);
      app.toggleMeasure(false);
      expect(app.state().measuring).toBe(false);
    });

    for (const [name, [two, five]] of Object.entries(seen)) expect(five, `${name}: 둘째 뒤 ${JSON.stringify(two)}`).toEqual(two);
    // 앱 한 번·처음 한 번 다는 것은 있다(표 1 — 창 10·문서 3·RO 4·MO 2·matchMedia change 3, 코어·사이트 도구 몫은 셈하지 않음)
    const end = seen['측정']![1]!;
    expect([end.window >= 10, end.document >= 3, end.ro, end.mo, end.mql]).toEqual([true, true, 4, 2, 3]);

    // 감싸기가 쌓임을 잡는다: 창에 처리기 둘(같은 것 거듭은 하나)·뿌리에 하나를 더하면 늘고, 떼면 돌아온다
    const before = snap(root);
    const a = (): void => {};
    const b = (): void => {};
    window.addEventListener('keydown', a);
    window.addEventListener('keydown', b);
    window.addEventListener('keydown', a);
    root.addEventListener('click', a);
    const more = snap(root);
    expect([more.window - before.window, more.app - before.app]).toEqual([2, 1]);
    window.removeEventListener('keydown', a);
    window.removeEventListener('keydown', b);
    root.removeEventListener('click', a);
    expect(snap(root)).toEqual(before);
    console.info(`238차: 처음 ${JSON.stringify(first)} · 걸음마다 둘째=다섯째 ${JSON.stringify(seen)} · ${Date.now() - t0} ms`);
  });
});

// ───────────────────────── 소스 글: 다는 자리 표 ─────────────────────────
interface Site {
  /** progress.md 표 1의 번호 */
  readonly row: string;
  readonly file: string;
  /** 그 코드 줄(앞뒤 빈칸 뺌) */
  readonly line: string;
  /** 같은 줄 글의 수(기본 1) */
  readonly n?: number;
  /** 다는 때 — 쌓이지 않는 까닭 */
  readonly when: string;
}
const A = 'src/app/';
/** 창·문서·오래 사는 칸에 다는 줄과 관찰자·matchMedia·떼기 줄 — 모두 「쌓이지 않음」(progress.md 표 1) */
const SITES: readonly Site[] = [
  { row: 'E6', file: `${A}aim.ts`, line: 'this.trap.addEventListener(type, h, true);', when: '처음 한 번(TouchAim — attachMeasure 가드)' },
  { row: 'E6', file: `${A}aim.ts`, line: 'this.off.push(() => this.trap.removeEventListener(type, h, true));', when: '떼기(dispose — 앱은 부르지 않음)' },
  { row: 'M4', file: `${A}app.ts`, line: 'return window.matchMedia(PHONE_QUERY).matches;', when: '듣기 없음(.matches)' },
  { row: 'E1', file: `${A}app.ts`, line: "root.addEventListener('languagechange', (e) => {", when: '앱 한 번(생성자)' },
  { row: 'M2', file: `${A}app.ts`, line: "this.coarse = typeof window.matchMedia === 'function' ? window.matchMedia(COARSE_QUERY) : null;", when: '앱 한 번' },
  { row: 'E8', file: `${A}app.ts`, line: "this.measureClear.addEventListener('click', () => {", when: '앱 한 번(측정 띠)' },
  { row: 'E8', file: `${A}app.ts`, line: "measureClose.addEventListener('click', () => this.toggleMeasure(false));", when: '앱 한 번(측정 띠)' },
  { row: 'R1', file: `${A}app.ts`, line: 'const ro = (this.bandRo = new ResizeObserver(() => {', when: '앱 한 번(관찰 더하기는 칸마다 처음 한 번)' },
  { row: 'W1', file: `${A}app.ts`, line: "window.addEventListener('keydown', (ev) => this.onKey(ev), true);", when: '앱 한 번' },
  { row: 'W2', file: `${A}app.ts`, line: 'window.addEventListener(', when: '앱 한 번(keydown·keyup 고리)' },
  // 261차: 같은 처리를 떠날 때(pagehide — bfcache)에도 — blur·pagehide 고리(줄 하나·창 듣개 둘)
  { row: 'W3', file: `${A}app.ts`, line: 'window.addEventListener(type, () => {', when: '앱 한 번(blur·pagehide 고리)' },
  { row: 'D1', file: `${A}app.ts`, line: 'document.addEventListener(type, (ev) => {', when: '앱 한 번(pointerdown·focusin 고리)' },
  { row: 'M1', file: `${A}app.ts`, line: "window.matchMedia(PHONE_QUERY).addEventListener('change', () => {", when: '앱 한 번' },
  { row: 'M2', file: `${A}app.ts`, line: "this.coarse?.addEventListener('change', () => {", when: '앱 한 번' },
  { row: 'M3', file: `${A}app.ts`, line: "window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {", when: '앱 한 번' },
  { row: 'M4', file: `${A}app.ts`, line: "return window.matchMedia('(prefers-color-scheme: dark)').matches;", when: '듣기 없음(.matches)' },
  // G코드 사전 「재생」(?demo=): 예제를 연 뒤 한 번 움직임 줄이기 선호를 읽는다(재생을 시작할지 — playDemo), change 듣기 없음
  { row: 'M4', file: `${A}app.ts`, line: "const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;", when: '듣기 없음(.matches — 사전 예제를 연 뒤 한 번)' },
  // 298차: 독립 창(홈 화면 앱)인지 — 생성자 한 번 .matches(도구 링크 새 창·설정 메뉴 「새로 고침」), change 듣기 없음
  { row: 'M4', file: `${A}app.ts`, line: "const alone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;", when: '듣기 없음(.matches — 생성자 한 번)' },
  { row: 'W4', file: `${A}app.ts`, line: "window.addEventListener('dragenter', (e) => {", when: '앱 한 번(bindDrop ← 생성자)' },
  { row: 'W5', file: `${A}app.ts`, line: "window.addEventListener('dragover', (e) => {", when: '앱 한 번' },
  { row: 'W6', file: `${A}app.ts`, line: "window.addEventListener('dragleave', (e) => {", when: '앱 한 번' },
  { row: 'W7', file: `${A}app.ts`, line: "window.addEventListener('drop', (e) => {", when: '앱 한 번' },
  { row: 'E3', file: `${A}app.ts`, line: "v.canvas.addEventListener('pointerdown', (e) => {", when: '처음 한 번(뷰어 만들 때 — 뷰어는 하나)' },
  { row: 'E4', file: `${A}app.ts`, line: "this.viewEl.addEventListener('pointerup', () => {", when: '처음 한 번(뷰어 만들 때)' },
  // 257차: 주소 열기(openUrl)의 받기를 끊는 신호 — 듣기를 달지 않는다(fetch signal만, 읽기 멈추기가 끊고 비움 — 열기마다 새로, 앞 것은 받기와 함께 끝남)
  // 607차: 작업 시트의 깎는 양 재기를 그만두는 신호 — 재기 하나마다 새로 만들고, 그 신호에 단 듣기는 재기가 끝나면 뗀다
  { row: 'S2', file: `${A}panel-info.ts`, line: 'let cutting: { d: NcDoc; percent: number; stop: AbortController } | null = null;', when: '듣기 없음(필드)' },
  { row: 'S2', file: `${A}panel-info.ts`, line: 'const job = load && withCut ? (cutting = { d, percent: 0, stop: new AbortController() }) : null;', when: '듣기 없음(인쇄마다 새로)' },
  // 624차: 옮기고 돌리기 — 짓는 것 하나(값을 고치거나 상자를 닫으면 끊음)
  { row: 'S2', file: `${A}place-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 짓는 것)' },
  { row: 'S2', file: `${A}place-ui.ts`, line: 'const mine = (job = new AbortController());', when: '지을 때마다 새로(앞의 것을 끊음)' },
  // 625차: 합치기 — 같은 꼴
  { row: 'S2', file: `${A}join-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 짓는 것)' },
  { row: 'S2', file: `${A}join-ui.ts`, line: 'const now = (job = new AbortController());', when: '지을 때마다 새로(앞의 것을 끊음)' },
  // 630차: 선반 합치기 — 같은 꼴
  { row: 'S2', file: `${A}join-turn-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 짓는 것)' },
  { row: 'S2', file: `${A}join-turn-ui.ts`, line: 'const { signal } = (job = new AbortController());', when: '지을 때마다 새로(앞의 것을 끊음)' },
  // 626차: 구멍 점검 · 줄 번호 — 같은 꼴
  { row: 'S2', file: `${A}hole-ui.ts`, line: 'job: AbortController | null;', when: '듣기 없음(필드)' },
  { row: 'S2', file: `${A}hole-ui.ts`, line: 'const { signal } = (o.job = new AbortController());', when: '셀 때마다 새로(앞의 것을 끊음)' },
  { row: 'S2', file: `${A}unfold-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 짓는 것)' },
  { row: 'S2', file: `${A}unfold-ui.ts`, line: 'const { signal } = (job = new AbortController());', when: '지을 때마다 새로(앞의 것을 끊음)' },
  { row: 'S2', file: `${A}power-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 재는 것)' },
  { row: 'S2', file: `${A}power-ui.ts`, line: 'const { signal } = (job = new AbortController());', n: 2, when: '이 프로그램과 앞 판을 잴 때마다 새로(앞의 것을 끊음)' },
  { row: 'S2', file: `${A}finish-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 셈하거나 짓는 것)' },
  { row: 'S2', file: `${A}finish-ui.ts`, line: 'const { signal } = (job = new AbortController());', n: 2, when: '열 때와 지을 때마다 새로(앞의 것을 끊음)' },
  { row: 'S2', file: `${A}swap-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 깎아 보거나 짓는 것)' },
  { row: 'S2', file: `${A}swap-ui.ts`, line: 'const { signal } = (job = new AbortController());', n: 2, when: '깎아 볼 때와 지을 때마다 새로(앞의 것을 끊음)' },
  { row: 'S2', file: `${A}swap-ui.ts`, line: "signal.removeEventListener('abort', stop);", when: '떼기(답 · 오류 · 그만두기에)' },
  { row: 'S2', file: `${A}check-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 끝까지 깎아 보는 것, 643차)' },
  { row: 'S2', file: `${A}check-ui.ts`, line: 'const mine = (job = new AbortController());', when: '깎아 볼 때마다 새로(닫거나 그만두거나 문서가 바뀌면 끊음, 643차)' },
  { row: 'S2', file: `${A}craft-turn-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 짓는 것, 647차)' },
  { row: 'S2', file: `${A}craft-turn-ui.ts`, line: 'const { signal } = (job = new AbortController());', when: '값을 고칠 때마다 새로(앞의 것을 끊음, 647차)' },
  { row: 'S2', file: `${A}craft-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 짓는 것)' },
  { row: 'S2', file: `${A}craft-ui.ts`, line: 'const { signal } = (job = new AbortController());', when: '값을 고칠 때마다 새로(앞의 것을 끊음, 646차)' },
  { row: 'S2', file: `${A}rest-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 찾거나 확인하는 것)' },
  { row: 'S2', file: `${A}rest-ui.ts`, line: 'const { signal } = (job = new AbortController());', when: '찾을 때마다, 한 파일로 이을 때마다(642차) 새로(앞의 것을 끊음)', n: 2 },
  { row: 'S2', file: `${A}rest-ui.ts`, line: "signal.removeEventListener('abort', stop);", when: '떼기(답 · 오류 · 그만두기에)' },
  { row: 'S2', file: `${A}gauge-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 치수를 찾는 것)' },
  { row: 'S2', file: `${A}gauge-ui.ts`, line: 'const { signal } = (job = new AbortController());', when: '열 때와 적힌 길을 고를 때마다 새로(앞의 것을 끊음)' },
  { row: 'S2', file: `${A}tour-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 읽거나 짓는 것)' },
  { row: 'S2', file: `${A}tour-ui.ts`, line: 'const { signal } = (job = new AbortController());', n: 2, when: '열 때와 지을 때마다 새로(앞의 것을 끊음)' },
  { row: 'S2', file: `${A}feeds-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 재거나 짓는 것)' },
  { row: 'S2', file: `${A}feeds-ui.ts`, line: 'const { signal } = (job = new AbortController());', n: 2, when: '재고 지을 때마다 새로(앞의 것을 끊음)' },
  { row: 'S2', file: `${A}number-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 짓는 것)' },
  { row: 'S2', file: `${A}number-ui.ts`, line: 'const { signal } = (job = new AbortController());', when: '지을 때마다 새로(앞의 것을 끊음)' },
  // 623차: 필요한 길이 재기
  { row: 'S2', file: `${A}kit-ui.ts`, line: 'job: { percent: number; stop: AbortController } | null;', when: '듣기 없음(필드)' },
  { row: 'S2', file: `${A}kit-ui.ts`, line: 'const job = (o.job = { percent: 0, stop: new AbortController() });', when: '듣기 없음(잴 때마다 새로)' },
  { row: 'S2', file: `${A}sheet.ts`, line: 'stop: AbortController;', when: '듣기 없음(필드)' },
  // 614차: 닿은 줄을 CSV로 저장하려고 끝까지 보는 신호와, 고정구 · 선반을 한 번 따로 보는 셈의 그만두기(끝나면 뗌)
  { row: 'S2', file: `${A}sim.ts`, line: 'private saving: AbortController | null = null;', when: '듣기 없음(필드)' },
  { row: 'S2', file: `${A}sim.ts`, line: 'const job = (this.saving = new AbortController());', when: '듣기 없음(저장마다 새로)' },
  // 615차: 줄 고치기(문서마다 한 번 — 떠날 때 drop이 모두 뗌)와, 저장 상자의 견주기를 그만두는 신호(상자마다 새로)
  { row: 'D12', file: `${A}edit-ui.ts`, line: "document.addEventListener('visibilitychange', this.hidden);", when: '고치기를 켠 문서마다 — drop이 뗌' },
  { row: 'D12', file: `${A}edit-ui.ts`, line: "document.removeEventListener('visibilitychange', this.hidden);", when: '떼기' },
  { row: 'D12', file: `${A}edit-ui.ts`, line: "window.visualViewport?.removeEventListener('resize', this.fit);", when: '떼기(보이는 화면의 크기)' },
  { row: 'D12', file: `${A}edit-ui.ts`, line: "window.visualViewport?.removeEventListener('scroll', this.fit);", when: '떼기' },
  { row: 'D12', file: `${A}edit-ui.ts`, line: "this.p.code?.el.removeEventListener('mousedown', this.stay);", when: '떼기(코드 목록 — 앱에 하나)' },
  { row: 'D12', file: `${A}edit-ui.ts`, line: "this.p.code?.el.removeEventListener('keydown', this.listKey);", when: '떼기' },
  { row: 'D12', file: `${A}edit-ui.ts`, line: "this.p.code?.el.removeEventListener('scroll', this.scrolled);", when: '떼기' },
  { row: 'S2', file: `${A}set-sheet.ts`, line: 'const stop = new AbortController();', when: '듣기 없음(633차 — 시트마다 새로, 그만두면 재는 것을 끊음)' },
  { row: 'S2', file: `${A}edit-ui.ts`, line: 'const stop = new AbortController();', when: '상자마다 새로(상자를 닫으면 끊음)' },
  { row: 'S2', file: `${A}restart-ui.ts`, line: 'const stop = new AbortController();', when: '상자마다 새로(상자를 닫으면 끊음)' },
  { row: 'S2', file: `${A}fixture-ui.ts`, line: "signal.removeEventListener('abort', stop);", when: '떼기(답 · 오류 · 그만두기에)' },
  { row: 'S2', file: `${A}turn-ui.ts`, line: "signal.removeEventListener('abort', stop);", when: '떼기(같음)' },
  { row: 'S2', file: `${A}sim.ts`, line: "signal.removeEventListener('abort', stop);", when: '재기마다 하나 — 끝나면 뗌' },
  { row: 'S1', file: `${A}app.ts`, line: 'private fetchAbort: AbortController | null = null;', when: '듣기 없음(필드)' },
  { row: 'S1', file: `${A}app.ts`, line: 'const ac = (this.fetchAbort = new AbortController());', when: '듣기 없음(주소 열기마다 새로 — cancelLoad가 끊음)' },
  // 262차: 브라우저 인쇄 동안 3D 보기를 떠 둔 그림으로(printShot — beforeprint·afterprint 고리, 줄 하나·창 듣개 둘)
  { row: 'W10', file: `${A}doc-late.ts`, line: 'window.addEventListener(type, () => {', when: '처음 한 번(뷰어 만들 때 — 뷰어는 하나)' },
  // 577차: 작업 시트 — 브라우저 메뉴로 인쇄하면 시트를 걷고 화면을 찍는다(누를 때 받는 조각이 처음 실릴 때 한 번)
  { row: 'W13', file: `${A}sheet.ts`, line: "window.addEventListener('beforeprint', () => {", when: '조각마다 한 번(모듈 맨 위)' },
  // 562차: 재생 띠가 뜨고 질 때 바뀐 칸에 한 번 다시 맞춤(showStrip) — 첫 알림에서 스스로 뗀다(쌓이지 않음)
  { row: 'R5', file: `${A}doc-late.ts`, line: 'const ro = new ResizeObserver(() => {', when: '띠가 뜨고 질 때마다(전체 보기일 때만) — 첫 알림에서 뗌' },
  { row: 'R5', file: `${A}doc-late.ts`, line: 'ro.disconnect();', when: '떼기(첫 알림)' },
  { row: 'D2', file: `${A}dom.ts`, line: "if (!watching) document.addEventListener('focusin', unhide);", when: '모듈 한 번(watching 깃발)' },
  // 282차: 한 번만 할 일(oneShot)의 두 번 누름 — 둘째·셋째 click(detail ≥ 2)을 받지 않는 click 잡기 단계 듣개(tests/app/doubletap282)
  { row: 'D8', file: `${A}dom.ts`, line: "document.addEventListener('click', clickGate, true);", when: '모듈 한 번(guarded 깃발 — 앱 생성자 guardClicks)' },
  { row: 'E11', file: `${A}dom.ts`, line: "el.addEventListener('pointerenter', () => (t.over = true));", when: '칸마다 처음 한 번(holds WeakMap)' },
  { row: 'E11', file: `${A}dom.ts`, line: "el.addEventListener('pointerleave', () => {", when: '칸마다 처음 한 번' },
  { row: 'E11', file: `${A}dom.ts`, line: "el.addEventListener('focusout', t.later);", when: '칸마다 처음 한 번' },
  { row: 'O1', file: `${A}i18n.ts`, line: 'const observer = new MutationObserver(records => {', when: '앱 한 번(installLocalization)' },
  { row: 'O2', file: `${A}i18n.ts`, line: 'const titleObserver = new MutationObserver(() => {', when: '앱 한 번' },
  { row: 'O1', file: `${A}i18n.ts`, line: 'observer.disconnect(); titleObserver.disconnect(); control.dispose();', when: '떼기(dispose — 둘 다)' },
  { row: 'R2', file: `${A}measure-lock.ts`, line: 'new ResizeObserver(() => {', when: '처음 한 번(MeasureLock — ensureMeasureTools 가드)' },
  { row: 'E9', file: `${A}measure-lock.ts`, line: "this.button.addEventListener('pointerdown', (e) => {", when: '처음 한 번(측정 띠 잠금 단추)' },
  { row: 'E9', file: `${A}measure-lock.ts`, line: "this.button.addEventListener('click', () => {", when: '처음 한 번' },
  { row: 'E5', file: `${A}measure-lock.ts`, line: "c.addEventListener('pointermove', (e) => {", when: '처음 한 번(attach — attachMeasure 가드)' },
  { row: 'E5', file: `${A}measure-lock.ts`, line: "c.addEventListener('pointerdown', () => (this.undo = null));", when: '처음 한 번' },
  { row: 'E5', file: `${A}measure-lock.ts`, line: "c.addEventListener('pointerleave', () => (this.ptr = this.undo = null));", when: '처음 한 번' },
  { row: 'W8·W9', file: `${A}measure-lock.ts`, line: 'window.addEventListener(', n: 2, when: '처음 한 번(keydown·keyup — attach)' },
  { row: 'E10', file: `${A}measure-track.ts`, line: "this.button.addEventListener('pointerdown', (e) => {", when: '처음 한 번(측정 띠 끌어온 점 단추)' },
  { row: 'E10', file: `${A}measure-track.ts`, line: "this.button.addEventListener('pointerup', (e) => {", when: '처음 한 번' },
  { row: 'E10', file: `${A}measure-track.ts`, line: "this.button.addEventListener('pointercancel', () => (held = null));", when: '처음 한 번' },
  { row: 'E10', file: `${A}measure-track.ts`, line: "this.button.addEventListener('click', () => {", when: '처음 한 번' },
  { row: 'E13', file: `${A}panel.ts`, line: "this.tabsEl.addEventListener('keydown', (e) => {", when: '앱 한 번(NcPanel 생성자)' },
  { row: 'E14', file: `${A}panel-late.ts`, line: "grip.addEventListener('pointerdown', (ev) => {", when: '앱 한 번(bindResize)' },
  { row: 'E15', file: `${A}panel-late.ts`, line: "grip.removeEventListener('pointermove', move);", when: '떼기(그 누름의 up)' },
  { row: 'E15', file: `${A}panel-late.ts`, line: "grip.removeEventListener('pointerup', up);", when: '떼기' },
  { row: 'E15', file: `${A}panel-late.ts`, line: "grip.removeEventListener('pointercancel', up);", when: '떼기' },
  { row: 'E15', file: `${A}panel-late.ts`, line: "grip.addEventListener('pointermove', move);", when: '누름마다 — 짝 떼기 있음' },
  { row: 'E15', file: `${A}panel-late.ts`, line: "grip.addEventListener('pointerup', up);", when: '누름마다 — 짝 떼기 있음' },
  { row: 'E15', file: `${A}panel-late.ts`, line: "grip.addEventListener('pointercancel', up);", when: '누름마다 — 짝 떼기 있음' },
  { row: 'E14', file: `${A}panel-late.ts`, line: "grip.addEventListener('keydown', (e) => {", when: '앱 한 번' },
  { row: 'E14', file: `${A}panel-late.ts`, line: "grip.addEventListener('focus', sync);", when: '앱 한 번' },
  { row: 'R3', file: `${A}panel-late.ts`, line: "const ro = typeof ResizeObserver !== 'undefined' && new ResizeObserver(sync);", when: '앱 한 번(560차: 관찰자 하나로 작업 영역과 패널을 봄)' },
  { row: 'M4', file: `${A}client.ts`, line: "return (m ? m <= 4 : window.matchMedia?.('(pointer: coarse)').matches) ? 2_000_000 : 4_000_000;", when: '듣기 없음(.matches — 파일을 읽을 때마다, 638차)' },
  { row: 'S2', file: `${A}queue-ui.ts`, line: 'let job: AbortController | null = null;', when: '듣기 없음(지금 대어 보는 것)' },
  { row: 'S2', file: `${A}queue-ui.ts`, line: 'const now = (job = new AbortController());', when: '찾을 때마다 새로(앞의 것을 끊음)' },
  { row: 'M4', file: `${A}panel.ts`, line: "const coarse = window.matchMedia?.('(pointer: coarse)').matches;", when: '듣기 없음(.matches — ensureCode 한 번)' },
  { row: 'E2', file: `${A}shortcuts.ts`, line: "parent.addEventListener('languagechange', () => s.replaceChildren());", when: '처음 한 번(그 뿌리에 창을 처음 열 때 — said 가드)' },
  { row: 'M4', file: `${A}sim.ts`, line: "return window.matchMedia('(max-width: 759.98px), (pointer: coarse) and (max-height: 499.98px)').matches;", when: '듣기 없음(.matches)' },
  { row: 'M4', file: `${A}craft-draw-ui.ts`, line: "const input = h('input', { type: 'file', hidden: true, 'aria-hidden': 'true', tabindex: -1, accept: matchMedia('(pointer: coarse)').matches ? null : '.dxf' });", when: '듣기 없음(.matches — 648차 도면을 고를 때마다)' },
  { row: 'M4', file: `${A}craft-job-ui.ts`, line: "const input = h('input', { type: 'file', hidden: true, 'aria-hidden': 'true', tabindex: -1, accept: matchMedia('(pointer: coarse)').matches ? null : accept });", when: '듣기 없음(.matches — 660차 일감이나 CSV를 고를 때마다)' },
  { row: 'M4', file: `${A}fixture-ui.ts`, line: "const input = h('input', { type: 'file', hidden: true, 'aria-hidden': 'true', tabindex: -1, accept: matchMedia('(pointer: coarse)').matches ? null : '.stl,.3mf,.obj' });", when: '듣기 없음(.matches — 613차 고정구 파일을 고를 때마다)' },
  { row: 'E7', file: `${A}viewer-ui.ts`, line: "el.addEventListener('pointerdown', (ev) => {", when: '처음 한 번(단면 손잡이 — 3D 보기 띠를 붙일 때)' },
  { row: 'E7', file: `${A}viewer-ui.ts`, line: "el.addEventListener('pointermove', (ev) => {", when: '처음 한 번' },
  { row: 'E7', file: `${A}viewer-ui.ts`, line: "el.addEventListener('pointerup', end);", when: '처음 한 번' },
  { row: 'E7', file: `${A}viewer-ui.ts`, line: "el.addEventListener('pointercancel', end);", when: '처음 한 번' },
  { row: 'E12', file: 'src/view/vlist.ts', line: "this.el.addEventListener('scroll', () => this.schedule(), { passive: true });", when: '처음 한 번(VirtualList — ensureCode 가드)' },
  { row: 'E12', file: 'src/view/vlist.ts', line: "this.el.addEventListener('click', (ev) => {", when: '처음 한 번' },
  { row: 'R4', file: 'src/view/vlist.ts', line: 'new ResizeObserver(() => this.schedule()).observe(this.el);', when: '처음 한 번' },
  // 271차: 탭 숨김(visibilitychange) — 숨은 동안 시간이 된 알림·장면 올리기 기다림만 once(보이면 떨어짐), 손가락 정밀 조준은 처음 한 번(dispose 떼기),
  // 패널·단면 손잡이는 끄는 동안만(끝에서 뗌). 쌓이지 않음(tests/app/hiddentab271 소스 글 — 달기마다 떼기 짝이나 once)
  { row: 'D3', file: `${A}dom.ts`, line: "if (document.hidden) return void document.addEventListener('visibilitychange', t.later, { once: true });", when: '숨은 동안 시간이 된 칸만(once — 그 칸의 later, 같은 칸은 겹치지 않음)' },
  // 514차: later가 새로 재거나 거둘 때(dropToast가 떼어진 알림의 멈춤을 거둘 때도) 그 once 듣기를 먼저 뗀다(tests/app/holdrelease514)
  { row: 'D3', file: `${A}dom.ts`, line: "document.removeEventListener('visibilitychange', t.later);", when: '떼기(later — 새로 재거나 거둘 때)' },
  { row: 'D4', file: `${A}aim.ts`, line: "document.addEventListener('visibilitychange', away);", when: '처음 한 번(TouchAim — attachMeasure 가드)' },
  { row: 'D4', file: `${A}aim.ts`, line: "this.off.push(() => document.removeEventListener('visibilitychange', away));", when: '떼기(dispose — 앱은 부르지 않음)' },
  { row: 'D5', file: `${A}panel-late.ts`, line: "document.addEventListener('visibilitychange', up);", when: '누름마다 — 짝 떼기 있음(그 누름의 up)' },
  { row: 'D5', file: `${A}panel-late.ts`, line: "document.removeEventListener('visibilitychange', up);", when: '떼기(그 누름의 up)' },
  { row: 'D6', file: `${A}viewer-ui.ts`, line: "document.addEventListener('visibilitychange', end);", when: '누름마다 — 짝 떼기 있음(end)' },
  { row: 'D6', file: `${A}viewer-ui.ts`, line: "document.removeEventListener('visibilitychange', end);", when: '떼기(end)' },
  { row: 'D7', file: `${A}sim.ts`, line: "if (document.hidden) return void document.addEventListener('visibilitychange', this.resume, { once: true });", when: '숨은 동안 시간이 된 기다림만(once — 같은 함수 resume)' },
  // 576차: 깎기 탭 숫자 칸을 나가는 중인지(키·누름·떼기 — 잡기 단계, 적기만). SimView는 앱에 하나(한 번 만들고 지우지 않음)
  { row: 'D10', file: `${A}sim.ts`, line: "for (const t of ['keydown', 'pointerdown', 'pointerup', 'pointercancel']) document.addEventListener(t, this.leaving, true);", when: '앱 한 번(SimView 생성자)' },
  // 577차: 정보 탭 기계·읽기 설정·선반 노즈 R 숫자 칸도 같은 처리. 칸을 만들 때마다 부르지만 같은 함수·같은 잡기 단계라 브라우저가 하나만 둔다(쌓이지 않음)
  { row: 'D11', file: `${A}panel-info.ts`, line: "const watchLeave = (): void => ['keydown', 'pointerdown', 'pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, leave, true));", when: '문서에 하나(같은 함수를 다시 달아도 늘지 않음)' },
  // 273차: 다른 탭이 바꾼 기계·읽기 설정·깎기 공구 표·보기 설정을 따라가는 storage 듣기(tests/app/twotabs273)
  // 623차: 다른 탭이 고친 공구 수명을 다음에 그릴 때 다시 읽는다
  { row: 'W11', file: `${A}kit-ui.ts`, line: "window.addEventListener('storage', (e) => {", when: '조각을 받을 때 한 번(모듈)' },
  { row: 'W11', file: `${A}hole-ui.ts`, line: "window.addEventListener('storage', (e) => {", when: '조각을 받을 때 한 번(모듈, 626차)' },
  { row: 'W11', file: `${A}app.ts`, line: "window.addEventListener('storage', (e) => {", when: '앱 한 번(생성자)' },
  // 362차: 탭에 돌아오면 최근 문서 시각 글만 지금 기준으로(stampRecent — 줄은 그대로, tests/app/recenttime362)
  { row: 'D9', file: `${A}app.ts`, line: "document.addEventListener('visibilitychange', () => {", when: '앱 한 번(생성자)' },
  // 363차: 연결이 돌아오면 끊긴 동안 그린 받기 실패 글(시작 화면 오류 칸·탭 몸통)을 지금 연결 상태로(tests/app/online363)
  { row: 'W12', file: `${A}app.ts`, line: "window.addEventListener('online', () => {", when: '앱 한 번(생성자)' },
];
/** 표 밖 addEventListener 줄(그때 새로 만든 칸·생성자에서 한 번 만든 보통 칸 — 칸과 함께 사라짐): 파일마다 줄 수 */
const OTHER_ADDS: Readonly<Record<string, number>> = {
  // 309차: 쪽 맨 앞 건너뛰기 링크 click(생성자에서 한 번 만든 앱 뿌리 첫 칸 — 칸과 함께 사라짐, 창·문서에 달지 않음) 28 → 29
  // 유입 ④-1: 시작 화면 「주소로 열기」 단추 click·시작 화면 오류 칸 동작 단추 click(actionNodes — 그때 새로 만든 칸) 29 → 31
  // 646차: 시작 화면의 단추 넷이 한 자리에서 달린다 31 → 29
  [`${A}app.ts`]: 29,
  // 647차: 선반의 상자 = 계단 빼기 · 더하기, 위로 · 아래로 · 빼기, 가공 더하기, 끊으면 워커 거두기, 닫기 · 열기 · 저장
  // 651차: 셈한 뒷날의 각을 넣는 단추 8 → 9
  [`${A}craft-turn-ui.ts`]: 14,
  [`${A}craft-two-ui.ts`]: 1,
  // 653차: 구멍 묶음의 칸 = 도면에서 읽기, 구멍의 번호, 피치 넣기
  [`${A}craft-holes-ui.ts`]: 3,
  [`${A}craft-thread-ui.ts`]: 1,
  // 656차: 숨은선의 윤곽을 둘째 물림의 포켓으로, 표의 값으로 넣기
  [`${A}craft-back-ui.ts`]: 1,
  [`${A}craft-pipe-ui.ts`]: 1,
  // 657차: 글자 새기기의 칸 = 번호 자리 넣기, 다음 번호로
  [`${A}craft-letter-ui.ts`]: 2,
  // 659차: 고정구와 홀더의 칸 = 클램프 더하기 · 빼기
  [`${A}craft-hold-ui.ts`]: 2,
  // 658차: 홈 깎기의 칸 = 가운데 줄이 될 선의 번호
  [`${A}craft-slot-ui.ts`]: 1,
  // 646차: 가공 짓기 상자 = 위로 · 아래로 · 빼기, 가공 더하기, 끊으면 워커 거두기, 닫기 · 열기 · 저장
  // 648차: 윤곽의 번호 · 붙임살의 자리 · 고르게 넷 6 → 9
  // 654차: 물림마다의 글을 여는 단추와 저장하는 단추, 세팅 글을 저장하는 단추
  // 660차: 받지 않는 값을 적은 칸(상자의 묶음마다 change 하나) 13 → 14
  // 661차: 3D 모형의 셈을 그만두는 단추 14 → 15
  [`${A}craft-ui.ts`]: 15,
  // 661차: 모형 열기 · 소재의 가운데에
  [`${A}craft-solid-ui.ts`]: 2,
  [`${A}craft-section-ui.ts`]: 2,
  // 648차: 도면의 칸 = 고른 파일, 도면 열기, 원점을 두는 단추
  [`${A}craft-draw-ui.ts`]: 3,
  // 660차: 일감의 단추 · 모르는 칸을 빼고 여는 단추 · 고르는 숨은 칸, 치수표의 짓는 단추 · 열을 고르는 칸 · 칸의 값과 붙이기 · 빼기 · 저장 · 열기
  [`${A}craft-job-ui.ts`]: 3,
  [`${A}craft-sizes-ui.ts`]: 8,
  [`${A}dom.ts`]: 3,
  // 520차: 긴 목록의 「… n개 더 보기」 click(그 목록과 함께 사라짐) 0 → 1
  // 615차: 찾기 칸 끝의 고치기 단추(찾기 칸과 함께 한 번) 1 → 2 · 616차: 그 옆의 다시 시작 단추 2 → 3
  // 624차: 옮기고 돌리기 단추(찾기 칸과 함께 사라짐) 3 → 4
  [`${A}doc-late.ts`]: 5,
  // 616차: 다시 시작 상자 — 닫기 · 저장 · 좋은 줄 click과 신호의 abort(상자와 함께 사라짐). 617차: M 코드의 표시 change · 다시 짓기 click 4 → 6
  [`${A}restart-ui.ts`]: 6,
  // 621차: 찾아 바꾸기 상자(닫으면 상자와 함께 사라짐), 보정을 켠 길 고르기(탭 몸통과 함께)
  [`${A}replace-ui.ts`]: 8,
  [`${A}comp-ui.ts`]: 1,
  // 617차: 허공을 지난 길의 줄 click(탭 몸통과 함께 사라짐)
  [`${A}air-ui.ts`]: 1,
  // 618차: 기계 고르기 · 이름 · 값 change와 단추(한 줄이 만든다) · 줄 click 둘(탭 몸통과 함께 사라짐)
  // 619차: 고르기 · 이름 · 단추를 book-ui.ts로 옮기고 CSV 단추를 더함 6 → 4
  [`${A}reach-ui.ts`]: 4,
  // 645차: 자리마다의 원점의 수 칸과 단추(다시 그릴 때마다 새로 만들고 함께 사라짐)
  [`${A}seat-ui.ts`]: 2,
  // 619차: 기계 · 기준 고르기 · 이름 change · 단추 click(한 줄이 만든다) · 숨은 파일 칸 change(부를 때 만든 칸)
  [`${A}book-ui.ts`]: 4,
  // 619차: 절삭 조건 — 줄 단추 · 목록의 줄 · 「날 수 넣기」 · 저장 click, 공구마다의 기준 change(탭 몸통과 함께 사라짐)
  [`${A}cond-ui.ts`]: 5,
  // 605차: 한꺼번에 깎는 양 — 줄 단추·많이 깎는 곳의 줄 click, 부피율 그림의 pointermove·pointerleave·click(모두 탭 몸통과 함께 사라짐)
  // 607차: 「깎는 양 CSV로 저장」 click 5 → 6
  [`${A}load-ui.ts`]: 6,
  // 623차: Haas의 다섯 자리 P를 고르는 단추(띠의 줄과 함께 사라짐) 4 → 5
  [`${A}notices.ts`]: 5,
  // 유입 ④-1: 정보 탭 「링크 복사」 click(탭 몸통과 함께 사라짐) 18 → 19 · ④-2: 「공유용 HTML로 저장」 click 19 → 20
  // 574차: 표 밑 「… CSV로 저장」 click(탭 몸통과 함께 사라짐) 20 → 21
  // 575차: 견주기 — 정보 탭 단추 click·숨은 파일 칸 change(부를 때 만든 칸) 21 → 23, 견주기 탭 단추 넷(탭을 그릴 때 새로 만든 칸)
  // 577차: 「작업 시트 인쇄…」 click(탭 몸통과 함께 사라짐) 23 → 24
  // 579차: 5축 기계 구조 고르기·회전축 도는 쪽 change(탭을 그릴 때 새로 만든 칸) 24 → 26
  // 591차: 「목표 모양과 견주기…」 click(탭 몸통과 함께 사라짐) 27 → 28, 목표 모양의 단추(한 줄)·단위·허용치·옮길 값 change(탭을 그릴 때 새로 만든 칸)
  // 607차: 「깎는 양과 닿은 줄도 싣기」 change · 「그만두기」 click · 가속도 칸 줄의 change(모자란 것 말하기) — 탭을 그릴 때 새로 만든 칸 28 → 31
  // 618차: 이동 범위 점검 단추 32 → 33
  // 620차: 옮기기 점검 단추 33 → 34
  // 622차: 시간만 다시 쟀을 때 「공구 경로」 묶음을 새로(그 묶음에 단 것 — 탭 몸통과 함께 사라짐) 34 → 35
  // 623차: 공구 준비표 단추 click, Haas의 다섯 자리 P change(탭 몸통과 함께 사라짐) 35 → 37
  // 626차: 구멍 점검 시작 단추 37 → 38
  // 638차: 걸 차례 단추 38 → 39
  // 639차: 공구 탭에서 견적 상자를 여는 단추 39 → 40
  // 644차: Mach의 휴지 고르기 44 → 45
  [`${A}panel-info.ts`]: 45,
  // 624차: 옮기고 돌리기 상자 — 수 칸 · 고르기 · 공구 상자 · 안다는 상자 change, 짓기 · 저장 · 닫기 click, 끊으면 워커를 놓음(상자와 함께 사라짐)
  // 625차: 합치기로 가는 단추 8 → 9. 합치기 상자 — 고르기 · 수 칸 change, 더하기 · 빼기 · 모두 같은 공구로 · 짓기 · 저장 · 닫기 click, 끊으면 워커를 놓음(상자와 함께 사라짐)
  // 626차: 줄 번호로 가는 단추 9 → 10. 줄 번호 상자 — 수 칸 change, 짓기 · 저장 · 닫기 click, 끊으면 워커를 놓음(상자와 함께 사라짐). 구멍 점검 — 갈래 · 값 · 차례 change, 빼기 · 더하기 · CSV · 자리 click, 싣기 change(묶음과 함께 사라짐)
  // 627차: 펼치기로 가는 단추 10 → 11. 펼치기 상자 — 펼칠 것 · 폭과 한도 · 나누기 · M 코드 change, 짓기 · 저장 · 닫기 · 다시 짓기 · 이어서 짓기 click, 끊으면 워커를 놓고 묻기를 그만둠(상자와 함께 사라짐)
  // 632차: 날의 폭 칸 12 → 13. feeds-ui.ts = 닫기 · 저장 · 색 · 칸 셋 · 짓기 · 늦은 읽기 끊기
  [`${A}unfold-ui.ts`]: 13,
  [`${A}feeds-ui.ts`]: 8,
  // 634차: power-ui.ts = 닫기 · 줄로 가기 · 칸 · 토크 표 · 단위 · 색 · 앞 판 · CSV · 늦은 읽기 끊기 · 파일 고르기. sim.ts 33 → 36(상자로 가는 단추 · 길의 색 지우기 · 척과 심압대의 칸), turn-ui.ts 10 → 11(닿은 줄로)
  [`${A}power-ui.ts`]: 10,
  // 636차: gauge-ui.ts = 닫기 · CSV · 줄로 가기 · 고르기(넣는 법과 적힌 길) · 치수 더하기 · 잰 곳 · 수 칸 · 이름 · 빼기 · 목록에서 고르기 · 표에서 읽기 · 시트에 싣기. sim.ts 37 → 38(상자로 가는 단추)
  [`${A}gauge-ui.ts`]: 12,
  // 637차: finish-ui.ts = 닫기 · 저장 · 줄로 가기 · 3D의 색 · 짓기 · 시트에 싣기 · CSV · 종류와 값 둘 · 끊으면 워커 거두기. sim.ts 38 → 40(상자로 가는 단추와 길의 색 지우기)
  // 639차 검토: 셈을 그만두는 단추와 다시 셈하는 단추 10 → 12
  [`${A}finish-ui.ts`]: 12,
  // 638차: 걸 차례 상자 — 이름 change, 빼기 둘 · 더하기 둘 · 찾기 · 인쇄 · CSV · 닫기 click, 펼치는 칸 toggle(상자와 함께 사라짐). 639차: 칸 도우미 넷을 form-rows.ts로 옮기고 이어받기 click 하나를 더함 14 → 11
  [`${A}queue-ui.ts`]: 11,
  // 639차: 상자의 칸 — 수 · 날짜 · 글 · 켜고 끄기 · 고르기 change
  [`${A}form-rows.ts`]: 5,
  // 639차: 견적 상자 — 작은 단추(빼기 둘) · 더하기 둘 · 인쇄 · CSV · 엑셀 · 닫기 click, 개수 change, 펼치는 칸 toggle(상자와 함께 사라짐)
  [`${A}cost-ui.ts`]: 9,
  // 635차: tour-ui.ts = 닫기 · 저장 · CSV · 늦은 읽기 끊기 · 켜고 끄기 · 짓기 · 시트에 싣기
  [`${A}tour-ui.ts`]: 7,
  [`${A}place-ui.ts`]: 11,
  // 629차: 줄 번호 상자에서 펼치는 상자로 가는 단추(선반만, 상자와 함께 사라짐) 5 → 6
  // 630차: 합치는 상자로 가는 단추(선반만) 6 → 7
  [`${A}number-ui.ts`]: 7,
  [`${A}hole-ui.ts`]: 8,
  // 630차: 펼쳐서 다시 짓는 단추 9 → 10. 선반 합치기 상자 — 고르기 · 수 칸 change, 더하기 · 빼기 · 모두 같은 공구로 · 펼쳐서 다시 짓기 · 짓기 · 저장 · 닫기 click, 끊으면 워커를 놓음(상자와 함께 사라짐)
  // 644차: 자리 놓기 · 소재와 고정구에서 재기(상자와 함께 사라짐) 10 → 12
  [`${A}join-ui.ts`]: 12,
  [`${A}join-turn-ui.ts`]: 10,
  // 623차: 공구 준비표와 수명 — 줄 단추 · 재기 · 그만두기 · 더하기 · 빼기 · CSV click, 수 칸 · 단위 · 작업 시트 상자 change(탭 몸통과 함께 사라짐)
  // 638차: 걸 차례 단추 9 → 10
  // 640차: 공구 바꿔 보기로 가는 단추 11 → 12. swap-ui.ts = 줄로 가기 · 가진 공구 빼기 · 짓기 · 닫기 · 보기 · 그만두기 · 더하기 · 저장 · 인쇄 · CSV · 끊으면 워커 거두기 · 끊으면 해석 워커 거두기
  [`${A}swap-ui.ts`]: 12,
  // 641차: 남은 살 깎기로 가는 단추 12 → 13. rest-ui.ts = 줄로 가기 · 더 보기 · 닫기 · 찾기 · 그만두기 · 3D의 길 지우기 · 3D에서 보기 · 저장 · 인쇄 · CSV · 끊으면 워커 거두기 둘. cost-order.ts = 작은 단추(담기 · 빼기)
  // 642차: 소재 고르기로 가는 단추 13 → 14. buy-ui.ts = 작은 단추(더하기 · 빼기 …) · 접는 묶음 · 닫기 · 견적에 넣기 · 인쇄 · CSV · 엑셀
  [`${A}kit-ui.ts`]: 14,
  [`${A}buy-ui.ts`]: 7,
  // 643차: 돌리기 전 확인 — 줄로 가기 · 그 화면으로 · 빼기 · 표시 · 작업 시트에도 싣기 · 닫기 · 깎아 보기 · 그만두기 · 인쇄 · CSV · 더하기(상자와 함께 사라짐). 그 상자를 여는 단추(panel-info.ts 43 → 44)
  [`${A}check-ui.ts`]: 11,
  [`${A}rest-ui.ts`]: 12,
  [`${A}cost-order.ts`]: 1,
  // 620차: 옮기기 점검 — 받는 컨트롤러와 기계의 설정 change, 점검 끄기 둘 · CSV · 목록의 줄 click(탭 몸통과 함께 사라짐)
  // 621차: 「이 줄들에서 찾아 바꾸기」 click 6 → 7
  // 622차: 작업 시트에도 싣기 상자 change 7 → 8
  [`${A}port-ui.ts`]: 8,
  // 592차: 위로 올 면 · 돌림 고르기 change(탭을 그릴 때 새로 만든 칸) 4 → 5
  // 595차: 견줄 부품 고르기 change(탭을 그릴 때 새로 만든 칸) 5 → 6
  [`${A}target-ui.ts`]: 12,
  [`${A}compare-ui.ts`]: 4,
  // 590차: 깎은 모양 묶음 — 버튼(그만두기·다시 시도가 한 줄)·칠하기 상자 change·자리의 줄 click(묶음을 그릴 때 새로 만든 칸)
  [`${A}shape-ui.ts`]: 3,
  // 578차: 여러 장 견주기 — 파일 고르기 단추(둘이 한 줄)·끄기·판 줄·판 목록으로·다음 다른 판(탭을 그릴 때 새로 만든 칸)
  // 580차: compare-set.ts로 옮김(프로그램 여러 개와 함께 씀)
  // 581차: 「결과 CSV로 저장」 click(탭을 그릴 때 새로 만든 칸) 5 → 6
  // 584차: 짝 고치기 단추(잇기·끊기·되돌리기가 한 줄 — 탭을 그릴 때 새로 만든 칸) 6 → 7
  // 585차: 차례에 더하기·빼기 click·파일 고르기 change(짝 고치기 — 탭을 그릴 때 새로 만든 칸) 7 → 10
  // 587차: 다른 파일로 옮긴 가공의 줄 click(탭을 그릴 때 새로 만든 칸) 10 → 11
  // 588차: 한꺼번에 인쇄·저장의 상자·고르기 change와 인쇄·저장·그만두기 click(탭을 그릴 때 새로 만든 칸) 11 → 16
  // 633차: 짝마다의 시트에 깎는 양을 싣는 상자의 change(묶음을 그릴 때 새로 만든 칸)
  [`${A}compare-set.ts`]: 18,
  // 627차: 재생 막대와 찾기 칸의 것 일곱을 panel-late.ts로
  [`${A}panel.ts`]: 2,
  [`${A}panel-late.ts`]: 7,
  [`${A}shortcuts.ts`]: 4,
  // 276차: 판재 따라가기 막대의 누름·값 정해짐(끌기 동안 지금 가공 고르기를 묶음 — 그 칸과 함께 사라짐) 17 → 19
  // 277차: 같은 막대의 놓기·취소(값 그대로 놓거나 취소되면 change가 오지 않아 끌기 깃발이 남았다) 19 → 21
  // 574차: 「깎은 모양 STL로 저장」 click(탭 몸통과 함께 사라짐) 21 → 22
  // 576차: 자루·홀더 치수 칸 change·닿은 줄 click(탭 몸통과 함께 사라짐) 22 → 24
  // 607차: 깎는 양 재기를 그만두는 신호의 abort(재기마다 하나 — 끝나면 뗌) 25 → 26
  // 614차: 닿은 줄 저장 · DXF 저장 click, 선반의 색 change(탭 몸통과 함께 사라짐) 26 → 29
  // 619차: 날 수 · 절삭 조건의 한계 칸 change(탭 몸통과 함께 사라짐) 29 → 31
  // 645차: 자리들의 소재와 고칠 자리 고르기 40 → 41
  [`${A}sim.ts`]: 42,
  // 614차: 선반의 탭 — 닿은 줄 · 표의 줄 · 저장 · 자동으로 · 기억 지우기 click, 종류 · 향한 쪽 change(탭 몸통과 함께 사라짐), 한 번 따로 깎아 보는 셈의 abort
  // 615차: 많이 깎는 곳의 줄 · 「이 크기로 정함」 click(탭 몸통과 함께 사라짐) 8 → 10
  [`${A}turn-ui.ts`]: 11,
  // 615차: 줄 고치기 — 단추 click 셋(한 줄이 넷을 만듦) · 줄 칸의 input · keydown · paste · blur와 상자의 단추 click 셋 · 견주기를 그만두는 신호의 abort(칸이나 상자와 함께 사라짐), 단추 줄 · 코드 목록 · 보이는 화면의 듣기 여섯(drop이 뗌)
  [`${A}edit-ui.ts`]: 16,
  // 613차: 고정구 — 단추 click(한 줄이 만듦) · 무는 쪽 · 단위 · 다른 면에서도 상자 change · 파일 빼기 click · 닿은 줄 click · 고른 파일 change(모두 그때 새로 만든 칸)
  // 614차: 한 번 따로 보는 셈의 abort(끝나면 뗌) 7 → 8
  [`${A}fixture-ui.ts`]: 8,
  // 유입 ④-1: 주소로 열기 상자 둘(그때 새로 만든 상자·뒤 칸·칸·단추 — 상자와 함께 사라짐): 상자 keydown·form submit·뒤 칸 pointerdown·click·열기·취소 click 둘·주소 칸 input·취소 click
  [`${A}url-dialog.ts`]: 8,
  // G코드 사전 쪽(도구 쪽 — 앱이 아닌 정적 쪽)의 찾기 칸 input(쪽 HTML의 칸 — 쪽과 함께 사라짐, 쪽에 한 번 mountSearch)
  'src/dictionary/search.ts': 1,
};
const ADD = /\.addEventListener\(/;
const WATCH = /\.removeEventListener\(|new (?:Mutation|Resize)Observer\b|\.disconnect\(\)|matchMedia|setInterval\(|AbortController/;
/** 표 밖 줄이 달면 안 되는 대상(창·문서·뿌리·3D 보기 칸 등) */
const LONG_TARGET = /(?:^|[^\w.])(?:window|document|globalThis|self|root|parent)\.addEventListener|\.(?:viewEl|workspace|canvas|trap|root|tabsEl|body)\.addEventListener/;

function srcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...srcFiles(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}

describe('소스 글: 듣기·관찰자 다는 자리(238차)', () => {
  it('창·문서·오래 사는 칸·관찰자·matchMedia·떼기 줄은 모두 표에(수까지), 그 밖 addEventListener 줄은 파일마다 수가 같고 창·문서·뿌리·3D 보기 칸에 달지 않는다', () => {
    const want = new Map<string, number>();
    for (const s of SITES) want.set(`${s.file}\t${s.line}`, (want.get(`${s.file}\t${s.line}`) ?? 0) + (s.n ?? 1));
    const seen = new Map<string, number>();
    const others: Record<string, number> = {};
    const strays: string[] = [];
    let adds = 0;
    for (const f of srcFiles('src')) {
      for (const raw of read(f).split('\n')) {
        if (/^\s*(\/\/|\*|\/\*)/.test(raw) || !(ADD.test(raw) || WATCH.test(raw))) continue;
        const line = raw.trim();
        const k = `${f}\t${line}`;
        if (ADD.test(line)) adds++;
        if (want.has(k)) seen.set(k, (seen.get(k) ?? 0) + 1);
        else if (ADD.test(line) && !WATCH.test(line) && !LONG_TARGET.test(line)) others[f] = (others[f] ?? 0) + 1;
        else strays.push(`${f}: ${line}`);
      }
    }
    expect(strays, '표 밖 다는 자리(판정과 함께 SITES·progress.md 표 1에)').toEqual([]);
    expect([...want].filter(([k, n]) => seen.get(k) !== n).map(([k, n]) => `${k.replace('\t', ': ')} 표 ${n} · 소스 ${seen.get(k) ?? 0}`)).toEqual([]);
    expect(others).toEqual(OTHER_ADDS);
    // 리드 셈과 견줌(progress.md 「셈」): addEventListener 130줄 = 표 47 + 그 밖 83, 창 10·문서 2·떼기 4·MO 2·RO 4·disconnect 1·matchMedia 7(`matchMedia?.(` 꼴 하나 더)
    // (262차: doc-late.ts 인쇄 고리 줄 W10 하나 더 — 129 → 130·창 9 → 10)
    // (271차: 탭 숨김 visibilitychange 달기 다섯·떼기 셋 — D3~D7, 130 → 135·문서 2 → 7·떼기 4 → 7)
    // (273차: 다른 탭 설정 따라가기 storage 듣기 W11 — 135 → 136·창 10 → 11)
    // (276차: 판재 따라가기 막대 pointerdown·change — 그 밖 sim.ts 둘, 136 → 138)
    // (277차: 같은 막대 pointerup·pointercancel — 그 밖 sim.ts 둘, 138 → 140)
    // (282차: 두 번 누름 click 잡기 D8 — dom.ts 문서 듣개 하나, 140 → 141·문서 7 → 8)
    // (298차: 독립 창 질의 M4 한 줄 — 듣기 없는 .matches, matchMedia 7 → 8·듣개 셈 그대로)
    // (309차: 건너뛰기 링크 click — 그 밖 app.ts 하나, 141 → 142)
    // (362차: 탭 복귀 최근 문서 시각 글 D9 — app.ts 문서 듣개 하나, 142 → 143·문서 8 → 9)
    // (363차: 연결이 돌아오면 받기 실패 글 W12 — app.ts 창 듣개 하나, 143 → 144·창 11 → 12)
    // (G코드 사전: 쪽 찾기 칸 input — 그 밖 dictionary/search.ts 하나, 144 → 145 · 「재생」 뒤 움직임 줄이기 질의 M4 한 줄 — 듣기 없는 .matches, matchMedia 8 → 9)
    // (유입 ④-1 파일 주소로 열기: 그 밖 app.ts 둘·panel-info.ts 하나·url-dialog.ts 여덟, 145 → 156 · ④-2 공유용 HTML: panel-info.ts 하나, 156 → 157)
    // (520차: 긴 목록의 「… n개 더 보기」 — 그 밖 doc-late.ts 하나, 157 → 158)
    const count = (re: RegExp): number => SITES.filter((s) => re.test(s.line)).reduce((a, s) => a + (s.n ?? 1), 0);
    // (574차: 표 CSV·깎은 모양 STL 저장 단추 — 그 밖 panel-info.ts 하나·sim.ts 하나, 158 → 160)
    // (575차: 견주기 — 그 밖 panel-info.ts 둘·compare-ui.ts 넷, 160 → 166)
    // (576차: 깎기 탭 — 문서 듣개 한 줄 D10·그 밖 sim.ts 둘, 166 → 169·문서 9 → 10)
    // (577차: 정보 탭 숫자 칸 나감 D11·작업 시트 beforeprint W13·그 단추 — 그 밖 panel-info.ts 하나, 169 → 172·창 12 → 13·문서 10 → 11)
    // (578차: 판 여러 장 견주기 — 그 밖 compare-panel.ts 다섯, 172 → 177)
    // (579차: 5축 기계 구조 — 그 밖 panel-info.ts 둘, 177 → 179)
    // (581차: 견준 결과 CSV 저장 — 그 밖 compare-set.ts 하나, 179 → 180)
    // (582차: 깎을 면 고르기 — 그 밖 sim.ts 하나, 180 → 181)
    // (583차: 「폴더와 견주기…」 — 그 밖 panel-info.ts 하나, 181 → 182)
    // (584차: 짝 고치기 — 그 밖 compare-set.ts 하나, 182 → 183)
    // (585차: 차례로 잇기 — 그 밖 compare-set.ts 셋, 183 → 186)
    // (587차: 다른 파일로 옮긴 가공의 줄 — 그 밖 compare-set.ts 하나, 186 → 187)
    // (588차: 한꺼번에 인쇄·저장 — 그 밖 compare-set.ts 다섯, 187 → 192)
    // (590차: 깎은 모양 견주기 — 그 밖 shape-ui.ts 셋, 192 → 195)
    // (591차: 목표 모양과 견주기 — 그 밖 panel-info.ts 하나·target-ui.ts 넷, 195 → 200)
    // (592차: 목표 모양의 방향 고르기 — 그 밖 target-ui.ts 하나, 200 → 201)
    // (595차: 견줄 부품 고르기 — 그 밖 target-ui.ts 하나, 201 → 202)
    // (596차: 두 물림을 나눌 자리 고르기 — 그 밖 target-ui.ts 넷, 202 → 206)
    // (597차: 물림의 깎는 쪽 고르기 — 그 밖 target-ui.ts 하나, 206 → 207)
    // (598차: 정하지 못한 짝의 줄 — 그 밖 compare-set.ts 하나, 207 → 208)
    // (601차: 물림이 바뀐 것으로 보이는 자리에서 나누기 — 그 밖 target-ui.ts 하나, 208 → 209)
    // (605차: 한꺼번에 깎는 양 — 그 밖 load-ui.ts 다섯, 209 → 214)
    // (607차: 작업 시트의 깎는 양과 축 가속도 — 그 밖 panel-info.ts 셋·load-ui.ts 하나·sim.ts 하나, 214 → 219)
    // (609차: 회전축이 이송을 묶는 줄의 단추 — 그 밖 panel-info.ts 하나, 219 → 220)
    // (613차: 고정구 — 그 밖 fixture-ui.ts 일곱, 220 → 227)
    // 614차: 227 → 239(선반의 탭 여덟 · 닿은 줄 저장)
    // 615차: 239 → 259(줄 고치기 열일곱 · 고치기 단추 · 선반의 많이 깎는 곳 둘)
    // 616차: 259 → 264(다시 시작 단추와 상자) · 617차: 264 → 267(M 코드의 표시 둘 · 허공을 지난 줄)
    // 618차: 267 → 274(기계의 이동 범위 여섯과 그 단추)
    // 619차: 274 → 283(절삭 조건 다섯과 그 칸 둘, 이름을 붙여 기억하는 줄을 나눈 것과 CSV 단추)
    // 620차: 283 → 290(옮기기 점검)
    // 624차: 315 → 324(옮기고 돌리기 상자 여덟과 그 단추)
    // 625차: 324 → 334(합치기 상자 아홉과 거기로 가는 단추)
    // 626차: 334 → 350(구멍 점검 여덟과 storage 듣기 하나, 줄 번호 상자 다섯, 거기로 가는 단추 둘)
    // 627차: 350 → 362(펼치기 상자 열하나와 거기로 가는 단추)
    // 628차: 362 → 363(펼치기 상자에서 합치는 상자로 가는 단추)
    // 629차: 363 → 364(선반의 줄 번호 상자에서 펼치는 상자로 가는 단추)
    // 630차: 364 → 376(선반의 합치는 상자 열과, 거기로 가는 단추 · 펼쳐서 다시 짓는 단추)
    // 632차: 376 → 387(이송 고치기 상자 여덟과 거기로 가는 단추, 길의 색 지우기, 펼치기 상자의 날의 폭)
    // (633차: 짝마다의 시트에 깎는 양 — 그 밖 compare-set.ts 하나, 387 → 388)
    // (635차: 빈 이동 줄이기 상자 일곱, 깎기 탭의 단추 하나, 402 → 410. 636차: 첫 제품 상자 열둘, 깎기 탭의 단추 하나, 410 → 423. 637차: 거칠기 상자 열, 깎기 탭의 단추 둘, 423 → 435. 638차: 걸 차례 상자 열넷, 공구 탭의 단추 둘, 435 → 451. 639차: 견적 상자 아홉, 칸 도우미를 한곳으로(다섯 더하고 셋 뺌), 공구 탭의 단추 둘, 거칠기 상자의 그만두기와 다시 셈하기, 451 → 466. 640차: 공구 바꿔 보기 상자 열둘, 공구 탭의 단추 둘, 466 → 480)
    // (634차: 깎는 힘과 동력 상자 열, 깎기 탭의 단추와 칸 셋, 선반의 닿은 줄 하나, 388 → 402)
    // (641차: 남은 살 깎기 상자 열둘, 거기로 가는 단추 둘, 한 주문의 작은 단추 하나, 480 → 495)
    // (648차: 가공 짓기의 도면 칸 셋과 번호 · 붙임살의 칸 셋, 535 → 541)
    // (650차: 단면으로 읽을 선의 번호와 「모두」, 남은 귀를 이어 깎는 단추, 공구 표의 끝 지름, 541 → 545)
    // (651차: 선반 상자에서 셈한 뒷날의 각을 넣는 단추, 545 → 546)
    // (652차: 둘째 물림의 가공을 옮겨 적는 단추, 물림마다 글을 열고 저장하는 둘, 세팅 글 저장, 셈한 남은 살을 넣는 단추, 546 → 551)
    // (657차: 글자 새기기의 번호 자리 넣기와 다음 번호로, 560 → 562)
    // (658차: 홈 깎기의 선의 번호, 562 → 563)
    // (659차: 클램프 더하기 · 빼기, 563 → 565)
    // (660차: 일감과 치수표, 두 짓기 상자의 받지 않는 값, 565 → 578)
    // (661차: 3D 모형의 단추 둘과 셈을 그만두는 단추, 578 → 581)
    expect(adds).toBe(581);
    expect(count(ADD) + Object.values(OTHER_ADDS).reduce((a, n) => a + n, 0)).toBe(581);
    // (514차: 알림 멈춤 later의 숨은 탭 듣기 떼기 D3 — dom.ts 떼기 하나, 떼기 7 → 8·듣개 셈 그대로)
    expect([/window\.addEventListener/, /document\.addEventListener/, /removeEventListener/, /new MutationObserver/, /new ResizeObserver/, /\.disconnect\(\)/, /matchMedia/].map(count)).toEqual([15, 12, 19, 2, 5, 2, 13]);
    // (648차: 도면을 고를 때 손가락 기기인지 한 번 봄 — craft-draw-ui.ts, matchMedia 11 → 12)
    // (638차: 이동 한도를 정할 때 손가락 기기인지 한 번 봄 — client.ts, matchMedia 10 → 11)
    // (615차: 줄 고치기 D12 — edit-ui.ts 문서 듣기 하나 · 떼기 여섯, 문서 11 → 12 · 떼기 11 → 17)
    // (607차: 깎는 양 재기를 그만두는 신호 S2 — sim.ts 떼기 하나, 떼기 8 → 9)
    // (562차: 재생 띠 맞춤 R5 — doc-late.ts 관찰자 하나·떼기 하나, RO 4 → 5·disconnect 1 → 2)
    // 표 1 번호(X1·X2 워커는 줄 셈 밖): W 8(W8·W9 한 줄 글)·D 2·E 15·R 4·O 2·M 4 + 257차 S 1(받기 끊는 신호 — 듣기 없음) + 262차 W10(인쇄) + 271차 D3~D7(탭 숨김) + 273차 W11(storage) + 282차 D8(두 번 누름)
    // + 362차 D9(탭 복귀 최근 문서 시각 글) + 363차 W12(연결이 돌아오면 받기 실패 글) + 607차 S2(깎는 양 재기를 그만두는 신호)
    expect(new Set(SITES.map((s) => s.row)).size).toBe(52);
  });
});
