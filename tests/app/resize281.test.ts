// @vitest-environment jsdom
/**
 * 281차: 창 크기·화면 방향 바뀜 견딤 — 무언가를 하는 도중 창을 끌어 크기를 바꾸거나(분할 화면·브라우저 확대) 휴대폰·태블릿을 돌리고(resize·orientationchange),
 * 화면 자판이 뜨고 내려도(visualViewport resize) (가) 열린 메뉴는 새 크기 안에 다시 놓이고 좁은 ↔ 넓은 경계를 넘으면 닫히며 초점은 연 버튼·닫기 요청 받기(275차 watchClose)는 거둠,
 * (나) 끄는 도중(패널 손잡이·단면 손잡이) 창이 바뀌면 누를 때 잰 화면 좌표로 값이 튀지 않고 바뀌기 전 크기·자리로 끝남(저장은 한 번), (다) 창 끌기 1초(프레임 60·resize 120)에
 * 저장소 쓰기·알림 칸 바뀜·무거운 3D 보기 부름이 없고 프레임 요청은 프레임마다 둘 이하, (라) 코드 목록은 보이는 줄을 다시 세어 빈 줄이 없고 고른 줄이 화면 안,
 * (마) 찾기 칸에 친 채 보이는 화면만 줄거나 레이아웃까지 줄어 높이 질의 경계를 넘어도 칸·초점·친 글 그대로(270차 판정 그대로). 감사 표는 .runtime/r281/progress.md.
 * - 고친 것: panel.ts 패널 손잡이·viewer-ui.ts 단면 손잡이 — 끄는 도중 창 크기가 바뀌면(dom.ts winSize) 바뀐 뒤 첫 움직임·뗌에서 pointercancel처럼 끝낸다
 *   (전에는 누를 때 잰 x0·작업 영역·앞 자리로 셈해 폭 400 → 680px·시트 51 → 85%로 튀고, 단면은 배치 차이만큼 옮았다).
 * 실제 앱(jsdom)·가짜 뷰어·같은 스레드 해석(247차 resize247 꼴). jsdom은 배치가 없어 화면(innerWidth·innerHeight·matchMedia)·작업 영역·패널·펼침 상자 자리·목록 높이를
 * 가짜로 주고(CSS 꼴 — 넓은 화면 폭 min(변수, 60%), 시트 높이 %), ResizeObserver는 콜백을 쥐는 가짜(notify — 관찰자마다 한 번). 프레임은 담아 두고 손으로 돌린다.
 * 깎기 탭은 켜지 않는다. 창 크기·가짜(전역·visualViewport)·감시는 시험마다 되돌린다(ci-guard 18·19번), 기다림은 마감 안 조건(13번).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
    /** 단면 손잡이 끌기(moveSectionByPixels)가 받은 화소 차이 */
    static moves: [number, number][] = [];
    /** 가짜에 없는 메서드를 부른 이름(다시 그리기·맞춤 등 셈) */
    static calls: string[] = [];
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
    current: unknown = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      FakeViewer.last = this;
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => void FakeViewer.calls.push(String(p))) });
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return this.current;
    }
    setScene(s: unknown): void {
      this.current = s;
    }
    moveSectionByPixels(dx: number, dy: number): void {
      FakeViewer.moves.push([dx, dy]);
    }
    onMeasure(): () => void {
      return () => {};
    }
    getCamera(): object {
      return { cam: 1 };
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
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object, () => {}, []);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { touchPointerEvent } from '../../src/app/aim';
import { NcViewerApp } from '../../src/app/app';
import { bindGrip } from '../../src/app/panel-late';
import { RecentStore } from '../../src/app/recent';
import { rowVisible, topRowAt } from '../../src/view/vlist';
import { memoryBackend } from './recent-memory';

const PROGRAM = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
const LONG = `${['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F100', ...Array.from({ length: 200 }, (_, i) => `G1 X${i % 50} Y${Math.floor(i / 50)}`), 'G0 Z5', 'M30'].join('\n')}\n`;
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const open = (app: NcViewerApp, name: string, text: string): Promise<boolean> => app.openBuffer(name, bytes(text));
const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
const WIDTH_KEY = 'opencad-nc.panel.width';
const SHEET_KEY = 'opencad-nc.panel.sheet';

// ───────────────────────── 가짜 화면(폭·높이·손가락)과 미디어 목록(247차 꼴) ─────────────────────────
const vp = { w: 1280, h: 800, coarse: false };
function mq(media: string): boolean {
  return media.split(',').some((part) =>
    part
      .trim()
      .split(/\s+and\s+/)
      .every((c) => {
        const m = /^\(([a-z-]+):\s*([^)]+)\)$/.exec(c.trim());
        if (!m) return false;
        if (m[1] === 'max-width') return vp.w <= parseFloat(m[2]!);
        if (m[1] === 'max-height') return vp.h <= parseFloat(m[2]!);
        if (m[1] === 'pointer') return (m[2] === 'coarse') === vp.coarse;
        return false;
      }),
  );
}
type Change = (ev: { matches: boolean; media: string }) => void;
interface FakeMql {
  readonly media: string;
  matches: boolean;
  readonly fns: Set<Change>;
  addEventListener(type: string, fn: Change): void;
  removeEventListener(type: string, fn: Change): void;
}
const mqls: FakeMql[] = [];
function matchMediaFake(media: string): FakeMql {
  const l: FakeMql = {
    media,
    matches: mq(media),
    fns: new Set<Change>(),
    addEventListener(type: string, fn: Change): void {
      if (type === 'change') l.fns.add(fn);
    },
    removeEventListener(type: string, fn: Change): void {
      if (type === 'change') l.fns.delete(fn);
    },
  };
  mqls.push(l);
  return l;
}
const innerWidth0 = window.innerWidth;
const innerHeight0 = window.innerHeight;
function setViewport(w: number, h: number, coarse: boolean): void {
  vp.w = w;
  vp.h = h;
  vp.coarse = coarse;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
}

// ───────────────────────── 가짜 ResizeObserver ─────────────────────────
const ros: FakeRO[] = [];
class FakeRO {
  readonly targets = new Set<Element>();
  constructor(private readonly cb: ResizeObserverCallback) {
    ros.push(this);
  }
  observe(el: Element): void {
    this.targets.add(el);
  }
  unobserve(el: Element): void {
    this.targets.delete(el);
  }
  disconnect(): void {
    this.targets.clear();
  }
  fire(): void {
    const es = [...this.targets].filter((t) => t.isConnected).map((target) => ({ target, contentRect: target.getBoundingClientRect() }) as unknown as ResizeObserverEntry);
    if (es.length) this.cb(es, this as unknown as ResizeObserver);
  }
}
function notify(): void {
  for (const r of [...ros]) r.fire();
}
/** 크기 바뀜 한 번(브라우저 차례): resize 사건(창 끌기는 프레임에 여러 번 — times)·orientationchange → 뒤집힌 미디어 목록 change → 관찰자 알림(프레임에 한 번) */
function resize(w: number, h: number, coarse: boolean, times = 1): void {
  setViewport(w, h, coarse);
  for (let i = 0; i < times; i++) window.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new Event('orientationchange'));
  const flipped = mqls.filter((l) => {
    const m = mq(l.media);
    if (m === l.matches) return false;
    l.matches = m;
    return true;
  });
  for (const l of flipped) for (const fn of [...l.fns]) fn({ matches: l.matches, media: l.media });
  notify();
}

// ───────────────────────── 프레임·닫기 요청·관찰 ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
let frameAsks = 0;
function flush(): void {
  for (let round = 0; round < 6 && frames.size; round++) {
    const now = [...frames.values()];
    frames.clear();
    for (const cb of now) cb(0);
  }
}
/** 275차 닫기 요청 받기(CloseWatcher — jsdom에 없음): 만든 수·거둔 수 */
const cw = { made: 0, destroyed: 0 };
class FakeCloseWatcher {
  onclose: (() => void) | null = null;
  constructor() {
    cw.made++;
  }
  destroy(): void {
    cw.destroyed++;
  }
}
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
async function until(cond: () => boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 작업 영역(제목·도구 막대 80px 아래, 상태 막대 30px 위)과 패널 자리 — CSS 꼴: 넓은 화면 폭 min(--panel-w 또는 380, 60%), 좁은 화면 시트 높이 --sheet-h(또는 46%) */
function stubLayout(app: NcViewerApp): { ws: HTMLElement; panel: HTMLElement; grip: HTMLElement } {
  const ws = document.querySelector<HTMLElement>('.workspace')!;
  const panel = app.panel.el;
  const grip = panel.querySelector<HTMLElement>('.panel-grip')!;
  grip.setPointerCapture = () => {};
  ws.getBoundingClientRect = () => rect(0, 80, vp.w, vp.h - 110);
  panel.getBoundingClientRect = () => {
    const a = ws.getBoundingClientRect();
    if (vp.w < 760) {
      const hh = (a.height * (parseFloat(ws.style.getPropertyValue('--sheet-h')) || 46)) / 100;
      return rect(0, a.bottom - hh, a.width, hh);
    }
    const w = Math.min(parseFloat(panel.style.getPropertyValue('--panel-w')) || 380, a.width * 0.6);
    return rect(a.right - w, a.top, w, a.height);
  };
  return { ws, panel, grip };
}
const btnOf = (label: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(`.toolbar button[aria-label="${label}"]`)!;
const setItems = (key: string): number => (vi.mocked(Storage.prototype.setItem).mock.calls as [string, string][]).filter(([k]) => k === key).length;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});
beforeEach(() => {
  ros.length = 0;
  mqls.length = 0;
  frameAsks = 0;
  cw.made = cw.destroyed = 0;
  fake.FakeViewer.moves = [];
  fake.FakeViewer.calls = [];
  setViewport(1280, 800, false);
  vi.stubGlobal('matchMedia', matchMediaFake);
  vi.stubGlobal('ResizeObserver', FakeRO);
  vi.stubGlobal('CloseWatcher', FakeCloseWatcher);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => (frameAsks++, frames.set(++frameId, cb), frameId));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(): void {}
      terminate(): void {}
    },
  );
  uncaught.length = 0;
  localStorage.clear();
  vi.spyOn(Storage.prototype, 'setItem');
});
afterEach(() => {
  frames.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (window as { visualViewport?: unknown }).visualViewport;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth0 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: innerHeight0 });
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('281차 창 크기·화면 방향 바뀜: 끌기·열린 것·무거운 일·보이는 줄·화면 자판', () => {
  it('(나) 패널 손잡이: 넓은 화면 폭을 끄는 도중 창이 1280 → 1000(브라우저 확대·창 나누기)이면 누를 때 잰 자리로 폭이 튀지 않고 바뀌기 전 폭으로 끝나 한 번 저장', async () => {
    const app = makeApp();
    expect(await open(app, 'a.nc', PROGRAM)).toBe(true);
    const { panel, grip } = stubLayout(app);
    const bad: string[] = [];
    const w = (): string => panel.style.getPropertyValue('--panel-w');
    grip.dispatchEvent(touchPointerEvent('pointerdown', 3, 902, 300, 'pen'));
    grip.dispatchEvent(touchPointerEvent('pointermove', 3, 882, 300, 'pen'));
    if (w() !== '400px') bad.push(`끌기 20px → 폭 ${w()}(바람 400px)`);
    resize(1000, 800, false);
    // 같은 손이 새 배치 좌표로 — 전에는 누를 때 x0(902)·앞 작업 영역(1280)으로 셈해 380 + 300 = 680px(새 창 60% = 600 넘음)
    grip.dispatchEvent(touchPointerEvent('pointermove', 3, 602, 300, 'pen'));
    if (w() !== '400px') bad.push(`창이 바뀐 뒤 움직임 → 폭 ${w()}(바뀌기 전 400px 그대로여야)`);
    grip.dispatchEvent(touchPointerEvent('pointermove', 3, 502, 300, 'pen'));
    if (w() !== '400px') bad.push(`끝난 뒤 움직임 → 폭 ${w()}(끌기 상태가 남음)`);
    grip.dispatchEvent(touchPointerEvent('pointerup', 3, 502, 300, 'pen'));
    if (w() !== '400px') bad.push(`뗀 뒤 폭 ${w()}`);
    if (localStorage.getItem(WIDTH_KEY) !== '400') bad.push(`저장한 폭 ${localStorage.getItem(WIDTH_KEY)}(바람 400)`);
    if (setItems(WIDTH_KEY) !== 1) bad.push(`폭 저장 ${setItems(WIDTH_KEY)}번(바람 1)`);
    if (grip.getAttribute('aria-valuenow') !== '40') bad.push(`손잡이 값 ${grip.getAttribute('aria-valuenow')}(새 작업 영역 1000에 400 = 40)`);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('(가)(나) 패널 손잡이: 휴대폰 세로 시트를 끄는 도중 가로로 돌려 넓은 화면(옆 패널)이 되면 보이지 않는 시트 높이를 끌어 저장하지 않고, 누른 채 돌린 뒤 떼도 누르기(다음 크기)로 치지 않음', async () => {
    setViewport(390, 844, true);
    const app = makeApp();
    expect(await open(app, 'a.nc', PROGRAM)).toBe(true);
    const { ws, grip } = stubLayout(app);
    notify();
    const bad: string[] = [];
    const s = (): string => ws.style.getPropertyValue('--sheet-h');
    if (grip.getAttribute('aria-orientation') !== 'horizontal') bad.push(`시트 손잡이 방향 ${grip.getAttribute('aria-orientation')}`);
    // 작업 영역 (0, 80, 390, 734) — 아래 814, 시트 46% 맨 위 약 476
    grip.dispatchEvent(touchPointerEvent('pointerdown', 4, 200, 480));
    grip.dispatchEvent(touchPointerEvent('pointermove', 4, 200, 440));
    if (s() !== '51%') bad.push(`끌기 40px → 시트 ${s()}(바람 51%)`);
    resize(844, 390, true);
    if (grip.getAttribute('aria-orientation') !== 'vertical') bad.push(`돌린 뒤(옆 패널) 손잡이 방향 ${grip.getAttribute('aria-orientation')}`);
    // 전에는 앞 작업 영역 아래(814)로 셈해 (814 − 100) / 734 → 85%로 끌어 저장 — 다시 세로로 돌리면 시트가 85%
    grip.dispatchEvent(touchPointerEvent('pointermove', 4, 200, 100));
    grip.dispatchEvent(touchPointerEvent('pointerup', 4, 200, 100));
    if (s() !== '51%') bad.push(`돌린 뒤 끌기 → 시트 ${s()}(바뀌기 전 51% 그대로여야)`);
    if (localStorage.getItem(SHEET_KEY) !== '0.510') bad.push(`저장한 시트 ${localStorage.getItem(SHEET_KEY)}(바람 0.510)`);
    if (setItems(SHEET_KEY) !== 1) bad.push(`시트 저장 ${setItems(SHEET_KEY)}번(바람 1)`);
    if (panelW(app)) bad.push(`넓은 화면 폭 변수가 생김 ${panelW(app)}`);
    // 누른 채 돌리고 움직이지 않고 떼기: 전에는 누르기(다음 정해진 크기 85%)로 쳤다. 새 앱(손잡이마다 저장 1초 묶음 — 미룬 저장 시계를 남기지 않게)에 저장한 51%로
    resize(390, 844, true);
    // 627차: 손잡이의 움직임은 첫 문서를 보일 때 건다 — 이 앱에는 문서를 열지 않는다
    const other = makeApp();
    bindGrip(other.panel, document.querySelector<HTMLElement>('.workspace')!);
    const two = stubLayout(other);
    const s2 = (): string => two.ws.style.getPropertyValue('--sheet-h');
    two.grip.dispatchEvent(touchPointerEvent('pointerdown', 5, 200, 445));
    resize(844, 390, true);
    two.grip.dispatchEvent(touchPointerEvent('pointerup', 5, 200, 445));
    if (s2() !== '51%') bad.push(`누른 채 돌린 뒤 떼기 → 시트 ${s2()}(누르기로 치지 않아야 — 51%)`);
    if (localStorage.getItem(SHEET_KEY) !== '0.510') bad.push(`누른 채 돌린 뒤 저장한 시트 ${localStorage.getItem(SHEET_KEY)}(바람 0.510)`);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('(나) 단면 손잡이: 끄는 도중 창이 1280 → 1024(브라우저 확대 125%)이면 배치 차이만큼 단면이 튀지 않고 끌기가 끝남', async () => {
    const app = makeApp();
    expect(await open(app, 'a.nc', PROGRAM)).toBe(true);
    expect(await until(() => !!document.querySelector('.sec-handle'))).toBe(true);
    const hd = document.querySelector<HTMLElement>('.sec-handle')!;
    const moves = (): [number, number][] => fake.FakeViewer.moves;
    hd.dispatchEvent(touchPointerEvent('pointerdown', 6, 600, 400, 'pen'));
    hd.dispatchEvent(touchPointerEvent('pointermove', 6, 610, 400, 'pen'));
    const bad: string[] = [];
    if (JSON.stringify(moves()) !== '[[10,0]]') bad.push(`끌기 10px → 단면 옮김 ${JSON.stringify(moves())}`);
    // 같은 마우스 자리가 확대 뒤 (480, 320) — 전에는 (−130, −80)을 손 움직임으로 셈해 단면이 튀었다
    resize(1024, 640, false);
    hd.dispatchEvent(touchPointerEvent('pointermove', 6, 480, 320, 'pen'));
    hd.dispatchEvent(touchPointerEvent('pointermove', 6, 490, 320, 'pen'));
    hd.dispatchEvent(touchPointerEvent('pointerup', 6, 490, 320, 'pen'));
    if (JSON.stringify(moves()) !== '[[10,0]]') bad.push(`창이 바뀐 뒤 단면 옮김 ${JSON.stringify(moves())}(바람 [[10,0]] 그대로)`);
    if (hd.classList.contains('dragging')) bad.push('끌기 표시(dragging)가 남음');
    // 새로 누르면 새 배치에서 다시 끈다
    hd.dispatchEvent(touchPointerEvent('pointerdown', 7, 480, 320, 'pen'));
    hd.dispatchEvent(touchPointerEvent('pointermove', 7, 470, 330, 'pen'));
    hd.dispatchEvent(touchPointerEvent('pointerup', 7, 470, 330, 'pen'));
    if (JSON.stringify(moves()) !== '[[10,0],[-10,10]]') bad.push(`새로 누른 끌기 ${JSON.stringify(moves())}`);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('(가)(다)(라) 창 끌기 1초(프레임 60·resize 120): 메뉴는 열린 채 화면 안·초점 그대로, 저장소·알림 칸·3D 보기 다시 그리기 0, 프레임 요청 프레임마다 둘 이하, 코드 목록 빈 줄 없음·고른 줄 화면 안 — 경계를 넘으면 메뉴 닫힘·초점은 연 버튼', async () => {
    const app = makeApp();
    expect(await open(app, 'long.nc', LONG)).toBe(true);
    stubLayout(app);
    const d = app.doc!;
    d.panelTab = 'code';
    app.panel.show(d);
    const list = document.querySelector<HTMLElement>('.code-list')!;
    // 목록 높이 = 창 높이 − 300(제목·도구·패널 머리·찾기·상태 막대): 500px에서 고른 줄 25(450~468px)가 보이고, 창이 줄면 지켜 둘 줄(247차 keep)로 남아야
    Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => Math.max(0, vp.h - 300) });
    flush();
    app.selectLine(25);
    flush();
    const count = d.nc!.source.lineCount;
    const views = btnOf('표준 뷰');
    const pop = views.parentElement!.querySelector<HTMLElement>('.menu')!;
    pop.getBoundingClientRect = () => rect(700 + (parseFloat(pop.style.left) || 0), 90, 200, 232);
    // 읽는 동안 덮개(275차 — 읽기 멈추기)가 만들고 거둔 닫기 요청 받기는 빼고 메뉴 것만 센다
    cw.made = cw.destroyed = 0;
    views.click();
    const had = document.activeElement;
    const bad: string[] = [];
    if (pop.hidden || !pop.contains(had) || cw.made !== 1) bad.push(`메뉴 열기: 숨김 ${pop.hidden}·초점 안 ${pop.contains(had)}·닫기 요청 받기 ${cw.made}`);
    const live = [...document.querySelectorAll('[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"]')];
    const mo = new MutationObserver(() => {});
    for (const el of live) mo.observe(el, { subtree: true, childList: true, characterData: true, attributes: false });
    flush();
    fake.FakeViewer.calls = [];
    vi.mocked(Storage.prototype.setItem).mockClear();
    let most = 0;
    for (let f = 0; f < 60; f++) {
      const w0 = frameAsks;
      resize(1280 - f * 8, 800 - f * 3, false, 2);
      most = Math.max(most, frameAsks - w0);
      flush();
      const r = pop.getBoundingClientRect();
      if (pop.hidden || r.right > vp.w - 8 + 0.5 || r.left < 0) bad.push(`프레임 ${f}: 메뉴 숨김 ${pop.hidden}·자리 ${r.left}~${r.right} / ${vp.w}`);
      if (document.activeElement !== had) bad.push(`프레임 ${f}: 초점이 ${document.activeElement?.tagName}로`);
      const h = list.clientHeight;
      if (!rowVisible(25, list.scrollTop, h, 18, count)) bad.push(`프레임 ${f}: 고른 줄 25가 화면 밖(scrollTop ${list.scrollTop}·높이 ${h})`);
      const top = topRowAt(list.scrollTop, h, 18, count);
      const shown = new Set([...list.querySelectorAll<HTMLElement>('.vlist-row')].map((el) => Number(el.dataset.row)));
      for (let row = Math.floor(top); row < Math.min(count, Math.ceil(top + h / 18)); row++) if (!shown.has(row)) bad.push(`프레임 ${f}: 보이는 줄 ${row}이 비었음(높이 ${h})`);
    }
    const heavy = fake.FakeViewer.calls.filter((n) => /fit|render|invalidate|setScene|setMesh|setViewCubeSize|setCamera/i.test(n));
    if (heavy.length) bad.push(`3D 보기 무거운 부름 ${heavy.join(',')}`);
    const muts = mo.takeRecords().length;
    mo.disconnect();
    if (muts) bad.push(`알림 칸 바뀜 ${muts}번`);
    const writes = vi.mocked(Storage.prototype.setItem).mock.calls.length;
    if (writes) bad.push(`저장소 쓰기 ${writes}번`);
    if (most > 2) bad.push(`한 프레임 프레임 요청 ${most}번`);
    if (cw.made !== 1 || cw.destroyed !== 0) bad.push(`창 끌기 동안 닫기 요청 받기 만듦 ${cw.made}·거둠 ${cw.destroyed}`);
    // 넓은 → 좁은 경계(700): 막대가 바뀌어 메뉴는 닫히고(닫기 요청 받기 거둠) 초점은 이 폭에도 있는 연 버튼(153·275차)
    resize(700, 760, false);
    flush();
    if (!pop.hidden || views.getAttribute('aria-expanded') !== 'false') bad.push(`경계를 넘은 뒤 메뉴 숨김 ${pop.hidden}·${views.getAttribute('aria-expanded')}`);
    if (document.activeElement !== views) bad.push(`경계를 넘은 뒤 초점 ${document.activeElement?.tagName}.${(document.activeElement as HTMLElement | null)?.className}`);
    if (cw.destroyed !== 1) bad.push(`경계를 넘은 뒤 닫기 요청 받기 거둠 ${cw.destroyed}`);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('(마) 화면 자판: 찾기 칸에 친 채 보이는 화면만 줄고(visualViewport resize·scroll) 레이아웃까지 줄어 손가락 태블릿이 높이 질의 경계를 넘어도 패널·칸·초점·친 글 그대로, 앱은 창 resize·orientationchange·visualViewport를 듣지 않음', async () => {
    setViewport(1024, 768, true);
    const vv = Object.assign(new EventTarget(), { width: 1024, height: 768, offsetTop: 0, offsetLeft: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    const vvAdd = vi.spyOn(vv, 'addEventListener');
    const winAdd = vi.spyOn(window, 'addEventListener');
    const app = makeApp();
    expect(await open(app, 'long.nc', LONG)).toBe(true);
    stubLayout(app);
    app.togglePanel(true);
    const d = app.doc!;
    d.panelTab = 'code';
    app.panel.show(d);
    flush();
    const input = document.querySelector<HTMLInputElement>('.code-search input[type="search"]')!;
    input.focus();
    input.value = 'G1 X4';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flush();
    const bad: string[] = [];
    const same = (when: string): void => {
      if (document.activeElement !== input) bad.push(`${when}: 초점이 ${document.activeElement?.tagName}로`);
      if (input.value !== 'G1 X4') bad.push(`${when}: 친 글 ${JSON.stringify(input.value)}`);
      if (app.panel.el.hidden || !input.isConnected) bad.push(`${when}: 패널 숨김 ${app.panel.el.hidden}·칸 붙음 ${input.isConnected}`);
    };
    vi.mocked(Storage.prototype.setItem).mockClear();
    // 보이는 화면만(iOS Safari·Android Chrome 108+): 자판 300px
    vv.height = 468;
    vv.dispatchEvent(new Event('resize'));
    vv.offsetTop = 120;
    vv.dispatchEvent(new Event('scroll'));
    flush();
    same('보이는 화면만 줄기');
    // 레이아웃까지(resizes-content): 높이 420 — 손가락·높이 500 아래라 휴대폰 질의(PHONE_QUERY)가 켜짐
    resize(1024, 420, true, 3);
    flush();
    same('레이아웃 줄기·경계 넘기');
    resize(1024, 768, true, 3);
    vv.height = 768;
    vv.offsetTop = 0;
    vv.dispatchEvent(new Event('resize'));
    flush();
    same('자판 닫힘');
    const writes = vi.mocked(Storage.prototype.setItem).mock.calls.length;
    if (writes) bad.push(`저장소 쓰기 ${writes}번`);
    const vvTypes = vvAdd.mock.calls.map((c) => c[0]);
    const winTypes = winAdd.mock.calls.map((c) => String(c[0])).filter((t) => t === 'resize' || t === 'orientationchange');
    if (vvTypes.length || winTypes.length) bad.push(`크기 사건 듣개 visualViewport ${vvTypes.join(',')}·창 ${winTypes.join(',')}(앱은 관찰자·미디어 목록 change로만)`);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });
});

/** 넓은 화면 폭 변수(없으면 빈 글) */
function panelW(app: NcViewerApp): string {
  return app.panel.el.style.getPropertyValue('--panel-w');
}
