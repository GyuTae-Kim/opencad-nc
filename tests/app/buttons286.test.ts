// @vitest-environment jsdom
/**
 * 286차: 오른쪽·가운데 단추·펜 옆 단추·길게 누르기·문맥 메뉴 키 견딤 — 사용자는 주 단추(왼쪽)만 쓰지 않는다(메뉴를 찾거나 실수로 오른쪽, 휠 누름, 터치패드 두 손가락 누름,
 * 펜 옆 단추, 손가락 길게 누르기, 키보드 메뉴 키·Shift+F10). 감사 표는 .runtime/r286/progress.md 표 1A(B1~B13·C1~C5)와 같은 번호.
 * - (가) 끌기 손잡이·막대(패널 크기 손잡이·단면 손잡이·판재 따라가기 막대)는 오른쪽·가운데·펜 옆 단추 누름으로 끌기를 시작하지 않는다 — 누를 때 문맥 메뉴가 뜨는 macOS·Linux는
 *   그 누름의 pointerup이 오지 않아 끌기 상태(포인터 잡기·듣개·dragging·끌기 깃발)가 남았고, 메뉴가 닫힌 뒤 단추 없이 지나가기만 해도 폭·단면이 따라갔다.
 *   왼쪽 끌기 중 오른쪽 누름의 메뉴가 뗌을 삼키면 단추 없는 첫 움직임에서 pointercancel처럼 끝낸다.
 * - (나) 오른쪽 누름의 뗌(Windows — 뗄 때 메뉴)이 패널 손잡이 누르기(다음 정해진 크기)로 치이지 않고, 펜 옆 단추 누름이 측정 띠 잠금·끌어온 점 단추를 누르지 않는다.
 * - (다) 길게 누르기는 정적 글(3D 보기 callout·손잡이 touch-action), (라) 예제·최근 문서는 버튼(가운데 누름에 일 없음)·도구 막대 링크는 href,
 *   (마) 앱 문맥 메뉴 없음 — 메뉴 키·Shift+F10에 앱 일 없음(3D 보기 캔버스·뷰 큐브의 브라우저 메뉴는 코어가 막는다 — 셈 밖).
 * - 고친 것 F1~F5: panel.ts·viewer-ui.ts·sim.ts·measure-lock.ts·measure-track.ts 누름 듣개에 주 단추 가드, 패널·단면 손잡이 움직임에 「누른 단추 없음」 끝(새 듣개 0).
 * 실제 앱(jsdom)·가짜 뷰어·같은 스레드 해석(281차 resize281 꼴). jsdom 22에는 PointerEvent가 없어 MouseEvent(button·buttons)에 pointerType·pointerId를 단다.
 * 깎기 탭을 켜니 useSimTimers(ci-guard 18번), 스텁·감시·오류 듣개·창 크기는 시험·파일 끝에 되돌린다(19번), 기다림은 마감 안 조건(13번).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
    /** 단면 손잡이 끌기(moveSectionByPixels)가 받은 화소 차이 */
    static moves: [number, number][] = [];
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
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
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

import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NcViewerApp } from '../../src/app/app';
import { bindGrip } from '../../src/app/panel-late';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const PROGRAM = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
/** 수직 구멍 셋 판(가공 하나씩 따라가기 세 걸음) */
const MPR3 = [
  '[H',
  'VERSION="4.0 Alpha"',
  '_BSX=600',
  '_BSY=400',
  '_BSZ=19',
  '',
  '<100 \\WerkStck\\',
  'LA="600"',
  'BR="400"',
  'DI="19"',
  '',
  ...Array.from({ length: 3 }, (_, i) => `<102 \\BohrVert\\\nXA="${100 + i * 150}"\nYA="100"\nTI="10"\nDU="8"\n`),
].join('\n');
const WIDTH_KEY = 'opencad-nc.panel.width';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

// ───────────────────────── 누름 꼴 ─────────────────────────
interface Press {
  readonly kind: 'mouse' | 'pen' | 'touch';
  readonly button: number;
  readonly buttons: number;
}
const LEFT: Press = { kind: 'mouse', button: 0, buttons: 1 };
const RIGHT: Press = { kind: 'mouse', button: 2, buttons: 2 };
const MIDDLE: Press = { kind: 'mouse', button: 1, buttons: 4 };
const PEN_SIDE: Press = { kind: 'pen', button: 2, buttons: 2 };
const PEN_TIP: Press = { kind: 'pen', button: 0, buttons: 1 };
const TOUCH: Press = { kind: 'touch', button: 0, buttons: 1 };

/** 포인터 사건(누름·움직임은 그 단추가 눌린 채 — buttons, 뗌은 모두 놓음) */
function send(el: EventTarget, type: string, p: Press, x: number, y: number, id = 1): MouseEvent {
  const held = type === 'pointerdown' || type === 'pointermove';
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : p.button, buttons: held ? p.buttons : 0 });
  Object.defineProperty(e, 'pointerType', { value: p.kind });
  Object.defineProperty(e, 'pointerId', { value: id });
  Object.defineProperty(e, 'isPrimary', { value: true });
  el.dispatchEvent(e);
  return e;
}
/** 단추를 누르지 않은 마우스 움직임(문맥 메뉴가 닫힌 뒤 손잡이 위를 지나감 — 마우스 포인터 번호는 늘 1) */
const hover = (el: EventTarget, x: number, y: number): MouseEvent => send(el, 'pointermove', { kind: 'mouse', button: -1, buttons: 0 }, x, y);
/** 브라우저 문맥 메뉴 사건(오른쪽 누름·메뉴 키·길게 누르기) */
function menu(el: EventTarget, x = 0, y = 0): MouseEvent {
  const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 2 });
  el.dispatchEvent(e);
  return e;
}

// ───────────────────────── 앱 ─────────────────────────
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
function makeApp(backend: MemoryBackend = memoryBackend()): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(backend) });
}
const setItems = (key: string): number => (vi.mocked(Storage.prototype.setItem).mock.calls as [string, string][]).filter(([k]) => k === key).length;
/** 넓은 화면(1280 × 800) 작업 영역과 패널 자리 — CSS 꼴: 폭 min(--panel-w 또는 380, 60%), 포인터 잡기 수를 센다 */
function stubGrip(app: NcViewerApp): { panel: HTMLElement; grip: HTMLElement; caps: number[] } {
  const ws = document.querySelector<HTMLElement>('.workspace')!;
  const panel = app.panel.el;
  const grip = panel.querySelector<HTMLElement>('.panel-grip')!;
  // 627차: 손잡이의 움직임은 첫 문서를 보일 때 건다(panel.ts show) — 이 시험은 문서 없이 손잡이만 본다
  bindGrip(app.panel, ws);
  const caps: number[] = [];
  grip.setPointerCapture = (id: number) => void caps.push(id);
  ws.getBoundingClientRect = () => rect(0, 80, 1280, 690);
  panel.getBoundingClientRect = () => {
    const w = Math.min(parseFloat(panel.style.getPropertyValue('--panel-w')) || 380, 1280 * 0.6);
    return rect(1280 - w, 80, w, 690);
  };
  return { panel, grip, caps };
}
type Lock = { button: HTMLButtonElement; toggle(): boolean };
type Track = { button: HTMLButtonElement; pick(): boolean };
type Steps = { setStep(k: number | null, drag?: boolean): void };
const toolsOf = (app: NcViewerApp): { mlock: Lock | null; mtrack: Track | null; sim: Steps | null } => app as unknown as { mlock: Lock | null; mtrack: Track | null; sim: Steps | null };

const innerWidth0 = window.innerWidth;
const innerHeight0 = window.innerHeight;
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  await import('../../src/app/sim');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  vi.unstubAllGlobals();
});
beforeEach(() => {
  fake.FakeViewer.moves = [];
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  // 깎기 워커는 계산하지 않는다(켜는 길·따라가기 목표 보내기만 — liveregion276 꼴)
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth0 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: innerHeight0 });
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('286차 오른쪽·가운데·펜 옆 단추·길게 누르기·메뉴 키', () => {
  it('(가)(나) B9 패널 크기 손잡이: 오른쪽(Windows 뗄 때 메뉴·macOS 누를 때 메뉴 뒤 단추 없는 움직임)·가운데·펜 옆 단추 누름은 끌지도 다음 크기로 돌지도 않고, 왼쪽 끌기 중 오른쪽 메뉴가 뗌을 삼키면 단추 없는 움직임에서 끝 — 왼쪽 끌기·손가락 탭은 그대로', () => {
    const bad: string[] = [];
    /** 새 앱 손잡이 하나로 한 경우(앞 경우의 남은 듣개가 섞이지 않게) — 폭·저장·포인터 잡기 */
    const one = (what: string, run: (grip: HTMLElement) => void, want: { w: string; saves: number; caps: number }): void => {
      // 앞 경우가 저장한 폭은 새 앱의 처음 폭(NcPanel이 읽음)이 되니 비운다
      localStorage.clear();
      const { panel, grip, caps } = stubGrip(makeApp());
      vi.mocked(Storage.prototype.setItem).mockClear();
      run(grip);
      const got = { w: panel.style.getPropertyValue('--panel-w'), saves: setItems(WIDTH_KEY), caps: caps.length };
      if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${what}: 폭 「${got.w}」·저장 ${got.saves}번·포인터 잡기 ${got.caps}번(바람 「${want.w}」·${want.saves}·${want.caps})`);
    };
    const none = { w: '', saves: 0, caps: 0 };
    one('① 오른쪽 누름·뗌 → 메뉴(Windows)', (g) => (send(g, 'pointerdown', RIGHT, 902, 300), send(g, 'pointerup', RIGHT, 902, 300), menu(g, 902, 300)), none);
    one('② 오른쪽 누름 → 메뉴(macOS·Linux — 뗌 없음) → 메뉴가 닫힌 뒤 단추 없이 지나감', (g) => (send(g, 'pointerdown', RIGHT, 902, 300), menu(g, 902, 300), hover(g, 882, 300), hover(g, 700, 300)), none);
    one('③ 가운데 누른 채 끌기', (g) => (send(g, 'pointerdown', MIDDLE, 902, 300, 2), send(g, 'pointermove', MIDDLE, 850, 300, 2), send(g, 'pointerup', MIDDLE, 850, 300, 2)), none);
    one('④ 펜 옆 단추 누른 채 끌기', (g) => (send(g, 'pointerdown', PEN_SIDE, 902, 300, 3), send(g, 'pointermove', PEN_SIDE, 850, 300, 3), send(g, 'pointerup', PEN_SIDE, 850, 300, 3)), none);
    one(
      '⑤ 왼쪽 끌기(20px) 중 오른쪽 누름 → 메뉴가 왼쪽 뗌을 삼킴 → 단추 없는 움직임 둘',
      (g) => (send(g, 'pointerdown', LEFT, 902, 300), send(g, 'pointermove', LEFT, 882, 300), menu(g, 882, 300), hover(g, 800, 300), hover(g, 700, 300)),
      { w: '400px', saves: 1, caps: 1 },
    );
    one('⑥ 왼쪽 끌기(20px)·뗌(그대로)', (g) => (send(g, 'pointerdown', LEFT, 902, 300), send(g, 'pointermove', LEFT, 882, 300), send(g, 'pointerup', LEFT, 882, 300)), { w: '400px', saves: 1, caps: 1 });
    // 손가락 탭(끌지 않음): 다음 정해진 크기(보통 380 → 크게 — 172차)
    one('⑦ 손가락 탭', (g) => (send(g, 'pointerdown', TOUCH, 902, 300, 9), send(g, 'pointerup', TOUCH, 902, 300, 9)), { w: '900px', saves: 1, caps: 1 });
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('(가) B11 단면 손잡이: 오른쪽(누를 때 메뉴 — 뗌 없음)·가운데·펜 옆 단추 누름은 끌기·dragging을 남기지 않아 단추 없이 지나가도 단면이 그대로, 왼쪽 끌기 중 메뉴가 뗌을 삼키면 끝 — 누름은 전처럼 바깥 누름 닫기(문서)에 닿지 않음', async () => {
    const app = makeApp();
    expect(await app.openBuffer('a.nc', bytes(PROGRAM))).toBe(true);
    expect(await until(() => !!document.querySelector('.sec-handle'))).toBe(true);
    const hd = document.querySelector<HTMLElement>('.sec-handle')!;
    let docDowns = 0;
    const onDoc = (): void => void docDowns++;
    document.addEventListener('pointerdown', onDoc);
    const bad: string[] = [];
    /** 한 경우: 단면 옮김(그 경우 안)·끝난 뒤 dragging — 끝에 왼쪽 뗌으로 남은 끌기를 거둬 다음 경우와 섞이지 않게 */
    const one = (what: string, run: () => void, want: [number, number][]): void => {
      fake.FakeViewer.moves = [];
      run();
      const got = JSON.stringify(fake.FakeViewer.moves);
      if (got !== JSON.stringify(want) || hd.classList.contains('dragging')) bad.push(`${what}: 단면 옮김 ${got}(바람 ${JSON.stringify(want)})·dragging ${hd.classList.contains('dragging')}`);
      send(hd, 'pointerup', LEFT, 0, 0, 1);
      send(hd, 'pointerup', LEFT, 0, 0, 2);
      send(hd, 'pointerup', LEFT, 0, 0, 3);
    };
    one('① 오른쪽 누름 → 메뉴(뗌 없음) → 단추 없이 지나감', () => (send(hd, 'pointerdown', RIGHT, 600, 400), menu(hd, 600, 400), hover(hd, 610, 400), hover(hd, 630, 400)), []);
    one('② 가운데 누른 채 끌기', () => (send(hd, 'pointerdown', MIDDLE, 600, 400, 2), send(hd, 'pointermove', MIDDLE, 610, 400, 2), send(hd, 'pointerup', MIDDLE, 610, 400, 2)), []);
    one('③ 펜 옆 단추 누른 채 끌기', () => (send(hd, 'pointerdown', PEN_SIDE, 600, 400, 3), send(hd, 'pointermove', PEN_SIDE, 610, 400, 3), send(hd, 'pointerup', PEN_SIDE, 610, 400, 3)), []);
    one('④ 왼쪽 끌기(10px) 중 오른쪽 메뉴가 뗌을 삼킴 → 단추 없이 지나감', () => (send(hd, 'pointerdown', LEFT, 600, 400), send(hd, 'pointermove', LEFT, 610, 400), menu(hd, 610, 400), hover(hd, 640, 400), hover(hd, 650, 400)), [[10, 0]]);
    one('⑤ 왼쪽 끌기(10px)·뗌', () => (send(hd, 'pointerdown', LEFT, 600, 400), send(hd, 'pointermove', LEFT, 610, 400), send(hd, 'pointerup', LEFT, 610, 400)), [[10, 0]]);
    one('⑥ 펜 끝 끌기(−10, 10)', () => (send(hd, 'pointerdown', PEN_TIP, 600, 400, 3), send(hd, 'pointermove', PEN_TIP, 590, 410, 3), send(hd, 'pointerup', PEN_TIP, 590, 410, 3)), [[-10, 10]]);
    if (docDowns) bad.push(`단면 손잡이 누름 ${docDowns}번이 문서(바깥 누름 닫기)까지 감 — 전처럼 0이어야`);
    document.removeEventListener('pointerdown', onDoc);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('(가) B12 판재 따라가기 막대: 오른쪽(누를 때 메뉴 — 뗌 없음)·가운데·펜 옆 단추 누름은 끌기 깃발을 켜지 않아 다음 키 걸음이 끌기 꼴(1초 묶음)로 가지 않음 — 왼쪽 누름은 끌기 그대로', async () => {
    const app = makeApp();
    expect(await app.openBuffer('b286.mpr', bytes(MPR3))).toBe(true);
    await app.setSim(true);
    await app.setSim(true, { step: 0 });
    app.togglePanel(false);
    const range = document.querySelector<HTMLInputElement>('.play-strip.sim-steps input[type="range"]');
    expect([range !== null, Number(range?.max)], '따라가기 띠 막대(가공 셋)').toEqual([true, 3]);
    const sim = toolsOf(app).sim!;
    const step = vi.spyOn(sim, 'setStep');
    const bad: string[] = [];
    /** 키 걸음 하나(막대에 초점 — 브라우저가 값을 바꾸고 input·change) → 그 input이 넘긴 끌기 값 */
    const key = (v: number): boolean | undefined => {
      step.mockClear();
      range!.value = String(v);
      range!.dispatchEvent(new Event('input'));
      const drag = step.mock.calls[0]?.[1];
      range!.dispatchEvent(new Event('change'));
      return drag;
    };
    send(range!, 'pointerdown', RIGHT, 10, 300);
    menu(range!, 10, 300);
    if (key(1) !== false) bad.push('① 오른쪽 누름 → 메뉴(뗌 없음) 뒤 키 걸음이 끌기 꼴(drag true)');
    send(range!, 'pointerdown', MIDDLE, 10, 300, 2);
    if (key(2) !== false) bad.push('② 가운데 누름(뗌 없음 — 자동 굴림) 뒤 키 걸음이 끌기 꼴(drag true)');
    send(range!, 'pointerdown', PEN_SIDE, 10, 300, 3);
    menu(range!, 10, 300);
    if (key(3) !== false) bad.push('③ 펜 옆 단추 누름 → 메뉴 뒤 키 걸음이 끌기 꼴(drag true)');
    // 왼쪽(주 단추) 누름은 끌기 그대로(276차) — 뗌·change에서 풂(277차)
    send(range!, 'pointerdown', LEFT, 10, 300);
    step.mockClear();
    range!.value = '2';
    range!.dispatchEvent(new Event('input'));
    if (step.mock.calls[0]?.[1] !== true) bad.push(`④ 왼쪽 누른 채 끄는 걸음이 끌기 꼴이 아님(${String(step.mock.calls[0]?.[1])})`);
    send(range!, 'pointerup', LEFT, 10, 300);
    range!.dispatchEvent(new Event('change'));
    if (key(1) !== false) bad.push('⑤ 왼쪽 뗌 뒤 키 걸음이 끌기 꼴');
    expect(bad, bad.join('\n')).toEqual([]);
    await app.setSim(false);
    expect(uncaught).toEqual([]);
  });

  it('(나) B6·B8 측정 띠 잠금·끌어온 점 단추: 펜 옆 단추 누름(뒤따르는 뗌·메뉴)은 잠금을 켜고 끄거나 점을 기억하지 않음 — 펜 끝·손가락은 그대로, 마우스는 click만', async () => {
    const app = makeApp();
    expect(await app.openBuffer('a.nc', bytes(PROGRAM))).toBe(true);
    expect(await until(() => !!toolsOf(app).mlock && !!toolsOf(app).mtrack)).toBe(true);
    const lock = toolsOf(app).mlock!;
    const track = toolsOf(app).mtrack!;
    const toggle = vi.spyOn(lock, 'toggle').mockReturnValue(false);
    const pick = vi.spyOn(track, 'pick').mockReturnValue(false);
    // 측정 띠의 38 × 38 단추 자리(화면 좌표)
    track.button.getBoundingClientRect = () => rect(100, 200, 38, 38);
    const bad: string[] = [];
    const lb = lock.button;
    send(lb, 'pointerdown', PEN_SIDE, 10, 10, 3);
    menu(lb, 10, 10);
    send(lb, 'pointerup', PEN_SIDE, 10, 10, 3);
    if (toggle.mock.calls.length) bad.push(`B6 펜 옆 단추 누름에 잠금 켜고 끔 ${toggle.mock.calls.length}번(바람 0)`);
    send(lb, 'pointerdown', RIGHT, 10, 10);
    send(lb, 'pointerup', RIGHT, 10, 10);
    send(lb, 'pointerdown', MIDDLE, 10, 10);
    send(lb, 'pointerup', MIDDLE, 10, 10);
    if (toggle.mock.calls.length) bad.push(`B6 마우스 오른쪽·가운데 누름에 잠금 켜고 끔 ${toggle.mock.calls.length}번(바람 0 — click은 주 단추만)`);
    send(lb, 'pointerdown', PEN_TIP, 10, 10, 4);
    send(lb, 'pointerdown', TOUCH, 10, 10, 5);
    if (toggle.mock.calls.length !== 2) bad.push(`B6 펜 끝·손가락 누름에 잠금 켜고 끔 ${toggle.mock.calls.length}번(바람 2 — 그대로)`);
    const tb = track.button;
    send(tb, 'pointerdown', PEN_SIDE, 119, 219, 6);
    send(tb, 'pointerup', PEN_SIDE, 119, 219, 6);
    menu(tb, 119, 219);
    if (pick.mock.calls.length) bad.push(`B8 펜 옆 단추 누름·단추 안 뗌에 점 기억 ${pick.mock.calls.length}번(바람 0)`);
    send(tb, 'pointerdown', PEN_TIP, 119, 219, 7);
    send(tb, 'pointerup', PEN_TIP, 119, 219, 7);
    if (pick.mock.calls.length !== 1) bad.push(`B8 펜 끝 누름·단추 안 뗌에 점 기억 ${pick.mock.calls.length}번(바람 1 — 그대로)`);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('(라)(마) C1~C3 가운데 누름·메뉴 키: 예제·최근 문서는 버튼이라 가운데 누름(auxclick)에 열리지 않고 도구 막대 링크는 href, 메뉴 키·Shift+F10·문맥 메뉴에 앱이 하는 일 없음', async () => {
    const backend = memoryBackend();
    backend.entries.set('a', { entry: { id: 'a', name: 'part.nc', size: 2048, time: Date.now() - 60_000, files: 0 }, data: bytes(PROGRAM) });
    const app = makeApp(backend);
    await app.renderRecent();
    const bad: string[] = [];
    const sample = [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('예제 열기'));
    const recent = document.querySelector<HTMLElement>('.recent-open');
    if (sample?.tagName !== 'BUTTON' || recent?.tagName !== 'BUTTON') bad.push(`C3 예제 ${sample?.tagName}·최근 문서 ${recent?.tagName}(바람 BUTTON — 링크면 가운데 누름이 새 탭)`);
    const links = [...document.querySelectorAll<HTMLAnchorElement>('a.tbtn')];
    if (links.length < 2 || links.some((a) => !a.getAttribute('href'))) bad.push(`C3 도구 막대 링크 ${links.length}개·href ${links.map((a) => a.getAttribute('href') ?? '없음').join(', ')}(가운데 누름은 새 탭 — href 있어야)`);
    for (const el of [sample, recent]) {
      if (!el) continue;
      send(el, 'pointerdown', MIDDLE, 5, 5);
      send(el, 'pointerup', MIDDLE, 5, 5);
      el.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
    }
    await new Promise((r) => setTimeout(r, 30));
    if (app.doc) bad.push(`C3 가운데 누름에 문서가 열림(${app.doc.name})`);
    // 메뉴 키·Shift+F10(초점 칸 — 예제 버튼)과 그 문맥 메뉴: 앱 문맥 메뉴가 없어 브라우저 메뉴 그대로(막지 않음), 앱 일 없음
    sample?.focus();
    const keys = [new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true }), new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true })];
    for (const k of keys) document.activeElement!.dispatchEvent(k);
    if (keys.some((k) => k.defaultPrevented)) bad.push('C2 메뉴 키·Shift+F10을 앱이 막음(앱 문맥 메뉴가 없으니 브라우저 몫)');
    if (sample && menu(sample).defaultPrevented) bad.push('C1 예제 버튼 문맥 메뉴를 앱이 막음');
    await new Promise((r) => setTimeout(r, 30));
    if (app.doc || app.state().measuring || document.querySelector('[role="dialog"][aria-modal="true"]') || document.querySelector('.toast'))
      bad.push(`C2 메뉴 키 뒤 앱 상태가 바뀜(문서 ${app.doc?.name ?? '없음'}·측정 ${app.state().measuring}·대화 상자 ${!!document.querySelector('[role="dialog"][aria-modal="true"]')}·알림 ${!!document.querySelector('.toast')})`);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('정적 글: 끌기·누름 시작 다섯 자리(B6·B8·B9·B11·B12)의 주 단추 가드와 손잡이 둘의 「누른 단추 없음」 끝, 앱 contextmenu·auxclick·mousedown 듣개·메뉴 키 0(C1~C3 판정), 길게 누르기 CSS(C4)', () => {
    const bad: string[] = [];
    const SITES: { file: string; down: string; guard: string; move?: string }[] = [
      { file: 'src/app/panel-late.ts', down: "grip.addEventListener('pointerdown', (ev) => {", guard: 'if (ev.button) return;', move: 'if (winSize() !== at || !e.buttons) return up(e);' },
      { file: 'src/app/viewer-ui.ts', down: "el.addEventListener('pointerdown', (ev) => {", guard: 'if (ev.button) return;', move: 'if (winSize() !== at || !ev.buttons) return end();' },
      { file: 'src/app/sim.ts', down: "range.addEventListener('pointerdown', (e) => (drag = !e.button));", guard: "range.addEventListener('pointerdown', (e) => (drag = !e.button));" },
      { file: 'src/app/measure-lock.ts', down: "this.button.addEventListener('pointerdown', (e) => {", guard: "if (e.pointerType === 'mouse' || e.button) return void (pressedAt = -Infinity);" },
      { file: 'src/app/measure-track.ts', down: "this.button.addEventListener('pointerdown', (e) => {", guard: "if (e.pointerType === 'mouse' || e.button) return void (pressedAt = -Infinity);" },
    ];
    for (const s of SITES) {
      const lines = read(s.file).split('\n').map((l) => l.trim());
      const at = lines.indexOf(s.down);
      if (at < 0) {
        bad.push(`${s.file}: 누름 듣개 줄 없음 「${s.down}」`);
        continue;
      }
      // 누름 몸통 앞 여덟 줄 안(주석·preventDefault 뒤)에 주 단추 가드
      if (!lines.slice(at, at + 8).includes(s.guard)) bad.push(`${s.file}: 누름 몸통에 주 단추 가드 없음 「${s.guard}」`);
      if (s.move && !lines.includes(s.move)) bad.push(`${s.file}: 끄는 움직임에 누른 단추 없음 끝 없음 「${s.move}」`);
    }
    // 앱 UI(src/app·src/view — 코어·site-kit 밖) 모든 .ts
    for (const f of ['src/app', 'src/view'].flatMap((d) => readdirSync(join(ROOT, d)).filter((n) => n.endsWith('.ts')).map((n) => `${d}/${n}`))) {
      // 615차: edit-ui.ts의 mousedown 셋(달기 둘 · 떼기 하나)은 줄이나 단추를 눌러도 치던 칸의 초점을 잃지 않게 할 뿐이다. 어느 단추로 누르든 하는 일이 같고, 일은 click이 한다
      if (f !== 'src/app/edit-ui.ts') for (const m of read(f).matchAll(/['"`](contextmenu|auxclick|mousedown|ContextMenu|F10)['"`]/g)) bad.push(`${f}: 「${m[1]}」 — 286차 표 C1~C3 판정(앱 문맥 메뉴·가운데 누름·메뉴 키 없음)을 다시 보고 이 시험을 맞춘다`);
    }
    const css = read('src/app/styles.css');
    const block = (sel: string): string => {
      const a = css.indexOf(`${sel} {`);
      return a < 0 ? '' : css.slice(a, css.indexOf('}', a));
    };
    if (!/-webkit-touch-callout:\s*none/.test(block('.view > .v3d'))) bad.push('C4 3D 보기(.view > .v3d)에 -webkit-touch-callout: none 없음(길게 눌러 정밀 조준할 때 iOS 확대경·말풍선)');
    for (const sel of ['.panel-grip', '.sec-handle']) if (!/touch-action:\s*none/.test(block(sel))) bad.push(`C4 ${sel}에 touch-action: none 없음(손가락 끌기·길게 누르기)`);
    expect(bad, bad.join('\n')).toEqual([]);
  });
});
