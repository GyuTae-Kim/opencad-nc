// @vitest-environment jsdom
/**
 * 271차: 탭 숨김·되돌아옴(백그라운드 탭·절전) 견딤 — 사용자는 큰 프로그램을 여는 동안·재생하는 동안 다른 탭·앱으로 갔다 돌아오고, 휴대폰은 화면이 꺼지거나 앱을 바꾸면
 * 탭이 숨는다. 숨은 탭에서는 rAF가 멈추고 setTimeout은 늦춰지며(5분 넘게 숨으면 1분 단위까지) 돌아오면 밀린 일이 한꺼번에 돈다. 숨는 순간 누르고 있던 키·손가락의
 * keyup·pointerup·pointercancel은 오지 않을 수 있다. 감사 표는 .runtime/r271/progress.md 표 1과 같은 번호(T·P·C·R).
 * - (가) 고친 것(T1 — dom.ts holdOpen): 숨은 동안 시간이 된 알림(열기 오류·받지 못한 조각의 「다시 시도」·정보)은 닫지 않고 보일 때 그때부터 처음 시간.
 * - (나) 고친 것(P2 aim.ts·P3 panel.ts·P4 viewer-ui.ts): 숨으면 손가락 정밀 조준(길게 누름)을 그만두고 누른 손가락을 잊으며, 패널·단면 손잡이 끌기를 끝낸다.
 *   지킴(P1): 재생은 돌아온 첫 프레임이 수 분 차이여도 한 프레임 상한(250 ms)만 나아가고 이어 간다.
 * - (다) 고친 것(C1 sim.ts): 측정·조준 중 장면 올리기 400 ms 되풀이는 숨은 동안 걸지 않고 보이면 곧바로 다시 본다. 소스에 setInterval 0.
 * - 소스 글: 앱의 visibilitychange 자리(파일마다 줄 수)와 쌓이지 않는 꼴(떼기 짝 또는 once).
 * 숨김·보임은 document.visibilityState·hidden을 Object.defineProperty로 바꾸고 문서에 visibilitychange(bubbles — 브라우저 꼴)를 보낸다(파일 끝에 되돌림).
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), rAF는 손으로 돌리는 줄, 시간은 가짜 시계(ci-guard 13번), 깎기 탭 시계는 useSimTimers(18번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewer3d } from 'opencad-viewer3d';

const fake = vi.hoisted(() => {
  /** 가짜 코어가 알리는 측정 점 수(장면 올리기 기다림 — holdScene) */
  const state = { points: 0 };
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
    handleKey(): boolean {
      return false;
    }
    get measurePointCount(): number {
      return state.points;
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
  return { FakeViewer, state };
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

import { touchPointerEvent } from '../../src/app/aim';
import { NcViewerApp } from '../../src/app/app';
import { loadFailed, toast } from '../../src/app/dom';
import { NcPanel, type PanelHost } from '../../src/app/panel';
import { bindGrip } from '../../src/app/panel-late';
import { RecentStore } from '../../src/app/recent';
import { makeSecHandle } from '../../src/app/viewer-ui';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const MIN = 60_000;
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
/** 그릴 것이 없는 프로그램(열면 「…: 그릴 것이 없습니다」 꼴 오류 — 문서가 열려 있으면 알림 상자, 8초) */
const EMPTY = '%\nO0001 (EMPTY)\n(only comments)\n; note\nM30\n%\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;

// ───────────────────────── 탭 숨김·보임 ─────────────────────────
let visible = true;
const docProps = document as unknown as Record<string, unknown>;
/** 탭을 숨기거나 보인다 — 브라우저처럼 상태를 바꾼 뒤 문서에 visibilitychange(bubbles: 창까지 간다) */
function setVisible(on: boolean): void {
  visible = on;
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}

// ───────────────────────── 손으로 돌리는 rAF ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
/** 지금 걸린 프레임을 시각 t로 한 번 돌린다(그 안에서 건 것은 다음 번) */
function frame(t: number): void {
  const now = [...frames];
  frames.clear();
  for (const [, cb] of now) cb(t);
}

/** 조건을 마감 시간까지 기다린다(ci-guard 13번 — 진짜 시계에서만 부른다) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}

function makeApp(): { app: NcViewerApp; root: HTMLElement } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) }), root };
}
const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
const errToast = (): HTMLElement | null => document.querySelector<HTMLElement>('.toasts > .toast.error');

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (visible ? 'visible' : 'hidden') });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => !visible });
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  // 파일 끝: 숨김·보임을 jsdom 것으로 되돌린다(ci-guard 19번 — 시계는 setupFiles가 비운다)
  visible = true;
  delete docProps.visibilityState;
  delete docProps.hidden;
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  // 깎기 워커는 계산하지 않는다(켜는 길만)
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(): void {}
      terminate(): void {}
    },
  );
  frames.clear();
  uncaught.length = 0;
  localStorage.clear();
  fake.state.points = 0;
  visible = true;
});
afterEach(() => {
  if (!visible) setVisible(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('(가) 숨은 동안 뜬 알림(271차 고침 — T1)', () => {
  it('숨은 동안 뜬 열기 오류·받지 못한 조각(다시 시도)·정보 알림은 돌아오기 전에 닫히지 않고 보인 뒤 그때부터 처음 시간에 닫힌다 — 보던 중 숨은 알림도 같고, 보이는 동안의 알림은 전과 같은 시간', async () => {
    const { app } = makeApp();
    expect(await app.openBuffer('t271.nc', bytes(PROGRAM))).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const bad: string[] = [];
    /** 그 알림이 지금 붙어 있는지 — 기대와 다르면 까닭을 적는다 */
    const check = (what: string, el: Element | null, want: boolean): void => {
      if (!!el?.isConnected !== want) bad.push(`${what}: ${want ? '닫힘' : '남음'}`);
    };

    // ① 숨은 동안 연 파일이 열리지 못함(문서는 그대로 — 알림 상자의 오류 8초)
    setVisible(false);
    expect(await app.openBuffer('empty271.nc', bytes(EMPTY))).toBe(false);
    const err = errToast();
    expect(err, '오류 알림이 떴다').not.toBeNull();
    // ② 숨은 동안 받지 못한 조각(「다시 시도」 — 8초), ③ 정보 알림(4.5초)
    loadFailed('단축키', () => {});
    const retry = [...document.querySelectorAll<HTMLElement>('.toasts > .toast.error')].find((t) => t !== err) ?? null;
    expect(retry?.querySelector('.toast-act')?.textContent, '다시 시도 알림이 떴다').toBe('다시 시도');
    toast('숨은 동안의 정보 271', 'info', 4500);
    const info = [...document.querySelectorAll<HTMLElement>('.toasts > .toast.info')].pop() ?? null;
    // 숨은 채 30분(브라우저는 늦추지만 결국 울린다)
    vi.advanceTimersByTime(30 * MIN);
    check('숨은 30분 — 열기 오류', err, true);
    check('숨은 30분 — 다시 시도', retry, true);
    check('숨은 30분 — 정보', info, true);
    // 돌아옴: 그때부터 처음 시간
    setVisible(true);
    vi.advanceTimersByTime(4000);
    check('보인 뒤 4초 — 열기 오류', err, true);
    check('보인 뒤 4초 — 다시 시도', retry, true);
    check('보인 뒤 4초 — 정보(4.5초)', info, true);
    vi.advanceTimersByTime(1000);
    check('보인 뒤 5초 — 정보(4.5초)', info, false);
    vi.advanceTimersByTime(3000);
    check('보인 뒤 8초 — 열기 오류', err, false);
    check('보인 뒤 8초 — 다시 시도', retry, false);

    // ④ 보던 중(2초) 숨은 알림: 숨은 동안 남고 보인 뒤 처음 시간(4초)
    toast('보던 중 숨은 알림 271', 'info', 4000);
    const half = [...document.querySelectorAll<HTMLElement>('.toasts > .toast.info')].pop() ?? null;
    vi.advanceTimersByTime(2000);
    setVisible(false);
    vi.advanceTimersByTime(10 * MIN);
    check('보던 중 숨은 10분', half, true);
    setVisible(true);
    vi.advanceTimersByTime(3900);
    check('보인 뒤 3.9초 — 보던 중 숨은 알림', half, true);
    vi.advanceTimersByTime(200);
    check('보인 뒤 4.1초 — 보던 중 숨은 알림', half, false);

    // ⑤ 대조: 보이는 동안의 알림은 전과 같은 시간(2.5초)
    toast('보이는 알림 271', 'info', 2500);
    const plain = [...document.querySelectorAll<HTMLElement>('.toasts > .toast.info')].pop() ?? null;
    vi.advanceTimersByTime(2400);
    check('보이는 2.4초', plain, true);
    vi.advanceTimersByTime(200);
    check('보이는 2.6초', plain, false);
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

describe('(나) 재생·누름 상태', () => {
  it('P1 지킴: 재생 중 숨었다가 5분 뒤 돌아오면 첫 프레임은 한 프레임 상한(250 ms)만 나아가고 재생이 이어진다(건너뛰거나 몰아 그리지 않음)', async () => {
    const { app } = makeApp();
    expect(await app.openBuffer('p271.nc', bytes(PROGRAM))).toBe(true);
    frame(performance.now());
    frame(performance.now());
    app.setSpeed(1);
    app.togglePlay();
    const start = performance.now();
    frame(start + 16);
    const before = app.state().playSec!;
    // 숨은 동안 rAF는 돌지 않는다 — 돌아온 뒤 첫 프레임 시각은 5분 뒤
    setVisible(false);
    setVisible(true);
    frame(start + 16 + 5 * MIN);
    const back = app.state().playSec!;
    frame(start + 32 + 5 * MIN);
    const next = app.state().playSec!;
    expect([app.state().playing, back - before > 0, back - before <= 0.25 + 1e-9, next - back > 0, next - back <= 0.016 + 1e-9, uncaught]).toEqual([true, true, true, true, true, []]);
    app.togglePlay();
  });

  it('P2 고침: 손가락 정밀 조준(측정 중 길게 누름) — 누른 채 숨으면 숨은 동안 조준이 켜지지 않고, 조준 중 숨으면 돌아온 뒤 십자선이 없으며, 다음 손가락은 옛 손가락 없이 길게 누름이 다시 된다', async () => {
    const { app } = makeApp();
    expect(await app.openBuffer('a271.nc', bytes(PROGRAM))).toBe(true);
    app.toggleMeasure(true);
    expect(await until(() => app.state().measureTools && !!(app as unknown as { aim: unknown }).aim)).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const canvas = app.viewer!.canvas;
    const downs: number[] = [];
    canvas.addEventListener('pointerdown', (e) => void downs.push((e as PointerEvent).pointerId));
    const touch = (type: string, id: number): void => void canvas.dispatchEvent(touchPointerEvent(type, id, 40, 60));
    const bad: string[] = [];

    // ㄱ 누른 채 숨음(조준 시계 350 ms 전) — pointerup·pointercancel 없음
    touch('pointerdown', 7);
    setVisible(false);
    vi.advanceTimersByTime(2000);
    setVisible(true);
    if (app.state().aiming) bad.push('ㄱ 숨은 동안 조준이 켜져 돌아온 뒤 십자선이 남음');
    downs.length = 0;
    touch('pointerdown', 8);
    vi.advanceTimersByTime(400);
    if (!app.state().aiming) bad.push('ㄱ 돌아온 뒤 길게 누름이 조준을 켜지 않음(옛 손가락이 남아 둘째 손가락으로 셈)');
    if (downs.join() !== '8') bad.push(`ㄱ 코어에 간 누름 ${downs.join()}(옛 손가락을 되보냄)`);
    touch('pointerup', 8);

    // ㄴ 조준 중 숨음 — 돌아온 뒤 십자선이 없고 다음 길게 누름이 된다
    touch('pointerdown', 9);
    vi.advanceTimersByTime(400);
    if (!app.state().aiming) bad.push('ㄴ 길게 누름이 조준을 켜지 않음');
    setVisible(false);
    setVisible(true);
    if (app.state().aiming) bad.push('ㄴ 조준 중 숨었다 돌아오니 십자선이 남음');
    downs.length = 0;
    touch('pointerdown', 10);
    vi.advanceTimersByTime(400);
    if (!app.state().aiming) bad.push('ㄴ 돌아온 뒤 길게 누름이 조준을 켜지 않음');
    if (downs.join() !== '10') bad.push(`ㄴ 코어에 간 누름 ${downs.join()}(옛 손가락을 되보냄)`);
    touch('pointerup', 10);
    expect([bad, app.state().aiming, uncaught]).toEqual([[], false, []]);
  });

  it('P3 고침: 패널 손잡이를 마우스로 끄는 중 숨으면 그 자리 크기로 끝나고(저장), 돌아와 단추 없이 움직여도 크기가 따라가지 않으며 다음 누름은 전과 같다', () => {
    const width0 = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
    try {
      const workspace = document.body.appendChild(document.createElement('div'));
      workspace.getBoundingClientRect = () => rect(0, 0, 1200, 800);
      const panel = new NcPanel({} as PanelHost, workspace);
      // 627차: 손잡이의 움직임은 첫 문서를 보일 때 건다(panel.ts show)
      bindGrip(panel, workspace);
      panel.el.getBoundingClientRect = () => rect(820, 0, 380, 800);
      const grip = panel.el.querySelector<HTMLElement>('.panel-grip')!;
      grip.setPointerCapture = () => {};
      const w = (): string => panel.el.style.getPropertyValue('--panel-w');
      const mouse = (type: string, x: number): void => void grip.dispatchEvent(touchPointerEvent(type, 1, x, 300, 'mouse' as 'pen'));
      mouse('pointerdown', 1000);
      mouse('pointermove', 900);
      const dragged = w();
      setVisible(false);
      const saved = localStorage.getItem('opencad-nc.panel.width');
      setVisible(true);
      // 돌아와 단추 없이 움직임(포인터 잡기가 남으면 어디서나 손잡이로 온다)
      mouse('pointermove', 800);
      const after = w();
      // 다음 누름(끌지 않고 떼기)은 다음 정해진 크기 하나로
      mouse('pointerdown', 820);
      mouse('pointerup', 820);
      expect([dragged, saved, after, w(), localStorage.getItem('opencad-nc.panel.width'), uncaught]).toEqual(['480px', '480', '480px', '900px', '900', []]);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width0 });
    }
  });

  it('P4 고침: 단면 손잡이를 마우스로 끄는 중 숨으면 끌기가 끝나고(끄는 중 표시도), 돌아와 단추 없이 지나가도 단면이 움직이지 않으며 다음 끌기는 전과 같다', () => {
    const moves: [number, number][] = [];
    const el = makeSecHandle(() => ({ moveSectionByPixels: (dx: number, dy: number) => void moves.push([dx, dy]) }) as unknown as Viewer3d);
    document.body.append(el);
    const mouse = (type: string, x: number): void => void el.dispatchEvent(touchPointerEvent(type, 1, x, 100, 'mouse' as 'pen'));
    mouse('pointerdown', 100);
    mouse('pointermove', 110);
    setVisible(false);
    const dragging = el.classList.contains('dragging');
    setVisible(true);
    mouse('pointermove', 150);
    const after = [...moves];
    mouse('pointerdown', 200);
    mouse('pointermove', 205);
    mouse('pointerup', 205);
    expect([dragging, after, moves, el.classList.contains('dragging'), uncaught]).toEqual([false, [[10, 0]], [[10, 0], [5, 0]], false, []]);
  });
});

describe('(다) 숨은 탭에서 도는 시계', () => {
  it('C1 고침: 측정 점이 있는 동안 깎기 탭의 장면 올리기 기다림(400 ms 되풀이)은 숨은 10분 동안 깨지 않고, 보이면 곧바로 다시 보며 측정이 끝나면 장면을 올린다', async () => {
    const { app } = makeApp();
    expect(await app.openBuffer('s271.nc', bytes(PROGRAM))).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await app.setSim(true);
    expect(app.state().sim?.on).toBe(true);
    const sim = (app as unknown as { sim: { refreshTimer: number; scheduleRefresh(soon?: boolean): void; host: { holdScene(): boolean; refreshScene(): void } } }).sim;
    vi.advanceTimersByTime(1000);
    fake.state.points = 1;
    const hold = vi.spyOn(sim.host, 'holdScene');
    const refresh = vi.spyOn(sim.host, 'refreshScene');
    sim.scheduleRefresh();
    // 보이는 동안은 전과 같이 400 ms마다 본다
    vi.advanceTimersByTime(2000);
    const shownWakes = hold.mock.calls.length;
    setVisible(false);
    const h0 = hold.mock.calls.length;
    vi.advanceTimersByTime(10 * MIN);
    const hiddenWakes = hold.mock.calls.length - h0;
    const pendingHidden = sim.refreshTimer !== 0;
    // 돌아옴: 곧바로 다시 본다(측정 점이 남았으면 다시 기다림)
    setVisible(true);
    const h1 = hold.mock.calls.length;
    vi.advanceTimersByTime(1000);
    const backWakes = hold.mock.calls.length - h1;
    // 측정이 끝나면 다음 봄에 장면을 올린다
    fake.state.points = 0;
    vi.advanceTimersByTime(500);
    expect({ shownWakes: shownWakes >= 4, hiddenWakes: hiddenWakes <= 1, pendingHidden, backWakes: backWakes >= 2, refreshed: refresh.mock.calls.length, uncaught }).toEqual({
      shownWakes: true,
      hiddenWakes: true,
      pendingHidden: false,
      backWakes: true,
      refreshed: 1,
      uncaught: [],
    });
    await app.setSim(false);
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

/** progress.md 표 1의 visibilitychange 자리: 파일마다 코드 줄 수(달기·떼기)와 판정 */
const VIS: Readonly<Record<string, { readonly lines: number; readonly row: string }>> = {
  'src/app/aim.ts': { lines: 2, row: 'P2 — 생성자 한 번 달기 + dispose 떼기' },
  // 362차: 탭에 돌아오면 최근 문서 시각 글만 지금 기준으로(앱 생성자 한 번 — 앱과 함께 삶, listeners238 D9 · tests/app/recenttime362)
  'src/app/app.ts': { lines: 1, row: 'R362 — 앱 생성자 한 번 달기(보일 때 stampRecent)' },
  // 514차: later가 새로 재거나 거둘 때 그 once 듣기를 먼저 뗀다(떼어진 알림이 다시 보일 때 시계를 새로 걸지 않게 — tests/app/holdrelease514) 1 → 2
  'src/app/edit-ui.ts': { lines: 2, row: 'D12 — 숨을 때 고치던 줄을 남김(615차 — 고치기를 켠 문서마다 달고, 떠날 때 drop이 뗌)' },
  'src/app/dom.ts': { lines: 2, row: 'T1 — 숨은 동안 시간이 된 칸만 once(그 칸의 later — 칸 하나에 하나) · 514차 later가 그 듣기를 뗌' },
  'src/app/panel-late.ts': { lines: 2, row: 'P3 — 끄는 동안만(달기·up에서 떼기)' },
  'src/app/sim.ts': { lines: 1, row: 'C1 — 숨은 동안 시간이 된 기다림만 once(같은 함수 resume)' },
  'src/app/viewer-ui.ts': { lines: 2, row: 'P4 — 끄는 동안만(달기·end에서 떼기)' },
};

describe('소스 글(271차)', () => {
  it('앱의 visibilitychange 자리는 표 그대로(파일마다 줄 수)이고 달기마다 떼기 짝이나 once가 있다, setInterval 0, 재생 고리의 한 프레임 상한(250 ms) 그대로', () => {
    const seen: Record<string, number> = {};
    const leaks: string[] = [];
    let intervals = 0;
    for (const f of srcFiles('src')) {
      const lines = codeLines(f);
      for (const l of lines) {
        if (/setInterval\(/.test(l)) intervals++;
        if (!l.includes("'visibilitychange'")) continue;
        seen[f] = (seen[f] ?? 0) + 1;
        const add = /addEventListener\('visibilitychange', ([\w.]+)/.exec(l);
        if (add && !/once: true/.test(l) && !lines.some((x) => x.includes(`removeEventListener('visibilitychange', ${add[1]!})`))) leaks.push(`${f}: ${l.trim()}`);
      }
    }
    const want = Object.fromEntries(Object.entries(VIS).map(([f, v]) => [f, v.lines]));
    const play = read('src/app/app.ts').includes('advance(doc.playSec, Math.min(250, t - this.lastT), this.speed, totalTime(doc.nc.timeline));');
    expect({ seen, leaks, intervals, play }).toEqual({ seen: want, leaks: [], intervals: 0, play: true });
  });
});
