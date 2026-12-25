// @vitest-environment jsdom
/**
 * 256차: 키를 누르고 있을 때(자동 반복 — 운영 체제가 keydown을 repeat: true로 초당 수십 번 다시 보낸다) 견딤.
 * (가) 켜고 끄는 일(F7 격자·Space 재생/멈춤·측정 방향 잠금 화살표·켜고 끄는 버튼의 Enter·패널 손잡이 Enter)은 되풀이에 뒤집히지 않고,
 * (나) 한 번만 하는 일(Ctrl/⌘+O 고르기 창·? 단축키 창·Ctrl/⌘+F 찾기 칸·Esc 한 단계·시작 화면 열기 칸·초점을 옮기는 버튼의 Enter — 최근 문서 ✕)은 되풀이에 다시 돌지 않으며,
 * (다) 되풀이가 맞는 일(← → 한 이동·↑ ↓ 줄·Ctrl/⌘+G 다음 찾기·걸음 버튼 Enter·손잡이 화살표)은 그대로 되풀이되고 깎기 다시 계산을 새로 시작하지 않고,
 * (라) 누른 채 창을 떠나면(blur) 측정 Shift 상태가 남지 않고 입력기 조합 중 되풀이는 찾기로 새지 않는다.
 * 감사 표는 .runtime/r256/progress.md와 같은 번호(K 키 처리 자리·B 브라우저 기본 동작·F 고침).
 * 브라우저 꼴 흉내(press): 버튼의 Enter는 keydown마다(되풀이 포함) 누름 — 앱이 막지 않았을 때만. Space는 keyup에 한 번이라 되풀이가 없다. jsdom은 둘 다 하지 않는다.
 * 기다림은 마감 시간 안 조건(ci-guard 13번), 가짜(창 듣개·matchMedia·ResizeObserver·rAF·Worker·스파이)는 시험마다 처음 꼴로.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
    /** 앱이 격자를 켜고 끈 차례(setGridVisible) */
    static grids: boolean[] = [];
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
    gridVisible = true;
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
    setGridVisible(on: boolean): void {
      this.gridVisible = on;
      FakeViewer.grids.push(on);
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    handleKey(): boolean {
      return false;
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

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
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
import { MeasureLock } from '../../src/app/measure-lock';
import { RecentStore } from '../../src/app/recent';
import type { SimRequest } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

/** 깎기 워커 대신: 같은 실행기를 이 스레드에서(메시지는 다음 틱에 — sim.test 꼴). 처음 요청(init — 다시 계산을 새로 시작)과 재생 자리 글(target)을 센다 */
class FakeWorker {
  static inits = 0;
  static targets = 0;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  private dead = false;
  private readonly runner = new SimRunner((msg) => setTimeout(() => !this.dead && this.onmessage?.({ data: msg }), 0), (run) => setTimeout(() => !this.dead && run(), 0));
  postMessage(msg: SimRequest): void {
    if (msg.type === 'init') FakeWorker.inits++;
    if (msg.type === 'target') FakeWorker.targets++;
    if (!this.dead) this.runner.handle(msg);
  }
  terminate(): void {
    this.dead = true;
  }
}

/** 줄 번호가 있는 작은 G-code(0부터: 7·9 = G43) */
const PROG = ['%', 'O0256', 'N10 G21 G90 G17', 'N20 T1 M6', 'N30 G0 X0 Y0 Z5', 'N40 G1 Z-1 F100', 'N50 G1 X10', 'N60 G43 H1 Z5', 'N70 G1 Y10', 'N80 G43 H1 Z3', 'N90 G1 X0 Y0', 'N100 M30', '%', ''].join('\n');
const enc = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;

/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(ok: () => boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** 일어나지 않아야 할 것을 볼 때: 조건이 마감 시간까지 그대로인지(시간으로) */
async function stays(ok: () => boolean, ms = 120): Promise<void> {
  const end = Date.now() + ms;
  while (ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 5));
}
const key = (el: EventTarget, init: KeyboardEventInit): KeyboardEvent => {
  const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(ev);
  return ev;
};
/** 버튼을 Enter로 누른다(브라우저 꼴 — 앱이 keydown을 막지 않았으면 click, 되풀이도 같다) */
const press = (el: Element, repeat = false): KeyboardEvent => {
  const ev = key(el, { key: 'Enter', repeat });
  if (!ev.defaultPrevented && el instanceof HTMLButtonElement) el.click();
  return ev;
};
/** 처음 한 번 + 되풀이 n번을 문서(초점 없음)에 보내고 막았는지 */
const hold = (init: KeyboardEventInit, n = 4): boolean[] => {
  toBody();
  const out = [key(document.body, init).defaultPrevented];
  for (let i = 0; i < n; i++) out.push(key(document.body, { ...init, repeat: true }).defaultPrevented);
  return out;
};
const toBody = (): void => (document.activeElement as HTMLElement | null)?.blur?.();
const names = (root: ParentNode): string[] => [...root.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
/** 숨은 파일 칸 누름(고르기 창 부름)을 센다 */
function fileClicks(root: HTMLElement): unknown[] {
  const files: unknown[] = [];
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement): void {
    if (this.type === 'file' && root.contains(this)) files.push(1);
  });
  return files;
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

/** 앱이 창에 단 듣개(시험 끝에 뗀다 — 앞 시험의 앱이 키를 함께 받지 않게 — 254차 꼴) */
const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
function makeApp(recent = new RecentStore(memoryBackend())): { app: NcViewerApp; root: HTMLElement } {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const add = window.addEventListener.bind(window) as (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
  const record = (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions): void => {
    if (fn) added.push([type, fn, opts]);
    add(type, fn, opts);
  };
  if (!vi.isMockFunction(window.addEventListener)) vi.spyOn(window, 'addEventListener').mockImplementation(record as unknown as typeof window.addEventListener);
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent }), root };
}
async function withDoc(): Promise<{ app: NcViewerApp; root: HTMLElement }> {
  const r = makeApp();
  expect(await r.app.openBuffer('k256.nc', enc(PROG))).toBe(true);
  return r;
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/shortcuts');
  await import('../../src/app/payload');
  await import('../../src/view/sample');
  await import('opencad-viewer3d');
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('Worker', FakeWorker);
  fake.FakeViewer.grids.length = 0;
  FakeWorker.inits = 0;
  FakeWorker.targets = 0;
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('(가)(나) 창 키(onKey) — 켜고 끄기·한 번만 하는 단축키', () => {
  it('K1~K5(고침 F3) F7 격자·Space 재생/멈춤·Ctrl/⌘+O·측정 방향 잠금 화살표는 처음 누름만 하고 되풀이는 막기만(브라우저 열기가 뜨지 않게), ?는 창 하나(지킴)', async () => {
    const t0 = Date.now();
    // jsdom 22는 KeyboardEvent init의 repeat를 받는다
    expect(new KeyboardEvent('keydown', { key: 'a', repeat: true }).repeat).toBe(true);
    const { app, root } = await withDoc();
    const files = fileClicks(root);
    const play = vi.spyOn(app, 'togglePlay');
    const all = [true, true, true, true, true];
    const dp = [hold({ key: 'F7' }), hold({ key: ' ', code: 'Space' }), hold({ key: 'o', code: 'KeyO', ctrlKey: true })];
    expect([fake.FakeViewer.grids, play.mock.calls.length, files.length, dp]).toEqual([[false], 1, 1, [all, all, all]]);

    // ?: 받는 동안 keysHelp, 열리면 초점이 창 안 — 되풀이로 창이 둘이 되지 않음(지킴)
    const dialogs = (): number => document.querySelectorAll('[aria-modal="true"]').length;
    toBody();
    key(document.body, { key: '?', code: 'Slash', shiftKey: true });
    expect(await until(() => dialogs() === 1)).toBe(true);
    for (let i = 0; i < 3; i++) key(document.activeElement ?? document.body, { key: '?', code: 'Slash', shiftKey: true, repeat: true });
    await stays(() => dialogs() === 1);
    const oneDialog = dialogs();
    key(document.activeElement!, { key: 'Escape' });
    expect(await until(() => dialogs() === 0)).toBe(true);

    // 측정 첫 점 뒤 화살표 방향 잠금(같은 축이면 풂 — 되풀이마다 잠그고 풀면 손을 뗀 때 잠금이 우연)
    app.toggleMeasure(true);
    expect(await until(() => app.state().measureTools && fake.FakeViewer.last!.measureMode)).toBe(true);
    vi.spyOn(MeasureLock.prototype, 'directing', 'get').mockReturnValue(true);
    const arrow = vi.spyOn(MeasureLock.prototype, 'arrow').mockImplementation(() => {});
    const lockDp = hold({ key: 'ArrowRight' });
    expect([oneDialog, arrow.mock.calls, lockDp, uncaught]).toEqual([1, [['x']], all, []]);
    expect(Date.now() - t0).toBeLessThan(4000);
  });

  it('K8(고침 F1) Esc 되풀이는 한 단계만: 메뉴·코드 찾기 칸·단축키 창을 닫은 Esc를 누르고 있어도 고른 줄을 지우지 않는다', async () => {
    const { root } = await withDoc();
    const api = window.opencadApp!;
    const sel = (): number => api.state.selLine;
    const held = (): void => {
      for (let i = 0; i < 3; i++) key(document.activeElement ?? document.body, { key: 'Escape', repeat: true });
    };
    // 표준 뷰 메뉴: 첫 Esc가 메뉴를 닫고 메뉴 버튼으로, 되풀이는 그 버튼에서
    api.selectLine(4);
    const views = root.querySelector<HTMLButtonElement>('.toolbar [aria-label="표준 뷰"]')!;
    views.click();
    const inMenu = !!document.activeElement?.closest('[role="menu"]');
    key(document.activeElement!, { key: 'Escape' });
    const back = document.activeElement === views && views.getAttribute('aria-expanded') === 'false';
    held();
    const afterMenu = sel();
    // 코드 찾기 칸: 첫 Esc가 칸을 비우고 코드 목록으로, 되풀이는 목록에서
    toBody();
    key(document.body, { key: 'f', code: 'KeyF', ctrlKey: true });
    const input = root.querySelector<HTMLInputElement>('.code-search input')!;
    input.value = 'G43';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    key(input, { key: 'Enter' });
    const found = sel();
    key(input, { key: 'Escape' });
    const toList = document.activeElement === root.querySelector('.code-list');
    held();
    const afterFind = sel();
    // 단축키 창: 첫 Esc가 닫고 연 곳(문서)으로, 되풀이는 거기서
    toBody();
    key(document.body, { key: '?', code: 'Slash', shiftKey: true });
    expect(await until(() => !!document.querySelector('[aria-modal="true"]'))).toBe(true);
    key(document.activeElement!, { key: 'Escape' });
    expect(await until(() => !document.querySelector('[aria-modal="true"]'))).toBe(true);
    held();
    expect([inMenu, back, afterMenu, found, toList, afterFind, sel(), uncaught]).toEqual([true, true, 4, 7, true, 7, 7, []]);
  });

  it('K6·K7(고침 F4) 코드 찾기 칸의 Ctrl/⌘+F 되풀이는 앱 찾기 칸 그대로(브라우저 찾기 막음), Ctrl/⌘+G 되풀이는 다음 찾기를 되풀이 — 다른 Ctrl 글자·글자 치기는 칸 몫(지킴)', async () => {
    const { root } = await withDoc();
    const api = window.opencadApp!;
    toBody();
    key(document.body, { key: 'f', code: 'KeyF', ctrlKey: true });
    const input = root.querySelector<HTMLInputElement>('.code-search input')!;
    const fHeld = [1, 2].map(() => key(input, { key: 'f', code: 'KeyF', ctrlKey: true, repeat: true }).defaultPrevented);
    const stay = document.activeElement === input;
    input.value = 'G43';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    toBody();
    key(document.body, { key: 'g', code: 'KeyG', ctrlKey: true });
    const lines = [api.state.selLine];
    const gHeld = [1, 2].map(() => {
      const ev = key(input, { key: 'g', code: 'KeyG', ctrlKey: true, repeat: true });
      lines.push(api.state.selLine);
      return ev.defaultPrevented;
    });
    const others = [key(input, { key: 'a', code: 'KeyA', ctrlKey: true }), key(input, { key: 'f', code: 'KeyF' }), key(input, { key: 'ArrowLeft', ctrlKey: true })].map((e) => e.defaultPrevented);
    expect([fHeld, stay, gHeld, lines, document.activeElement === input, others, uncaught]).toEqual([[true, true], true, [true, true], [7, 9, 7], true, [false, false, false], []]);
  });

  it('B1·B2(고침 F2) 버튼의 Enter 되풀이: 최근 문서 ✕는 한 줄만, 켜고 끄는 도구 막대 버튼은 한 번, 메뉴 항목 뒤 메뉴 버튼은 다시 열지 않음, PNG 저장·제목 막대 예제 열기는 막음 — 걸음 버튼(다음 이동)은 되풀이마다(지킴)', async () => {
    const t0 = Date.now();
    const store = new RecentStore(memoryBackend());
    for (const [i, n] of ['a.nc', 'b.nc', 'c.nc'].entries()) await store.add(n, enc(PROG), i + 1);
    const { app, root } = makeApp(store);
    expect(await until(() => names(root).length === 3)).toBe(true);
    // 최근 문서 ✕: 지우면 다음 줄 ✕로 초점 — 되풀이가 그 ✕를 누르면 줄을 하나씩 모두 지운다
    const del = root.querySelector<HTMLButtonElement>('.recent-list .recent-del')!;
    del.focus();
    press(del);
    expect(await until(() => names(root).length === 2 && !!document.activeElement?.matches('.recent-del'))).toBe(true);
    const blocked: boolean[] = [];
    for (let i = 0; i < 2; i++) {
      blocked.push(press(document.activeElement!, true).defaultPrevented);
      await stays(() => names(root).length === 2);
    }
    const left = names(root);

    expect(await app.openBuffer('k256.nc', enc(PROG))).toBe(true);
    // 격자(aria-pressed): 되풀이마다 누르면 뒤집힘
    const grid = root.querySelector<HTMLButtonElement>('.toolbar [title="바닥 격자 (F7)"]')!;
    grid.focus();
    press(grid);
    for (let i = 0; i < 4; i++) press(grid, true);
    const grids = [...fake.FakeViewer.grids];
    // 메뉴 항목을 Enter로 누르면 메뉴가 닫히고 메뉴 버튼으로 — 되풀이가 그 버튼을 누르면 메뉴가 다시 열린다
    const views = root.querySelector<HTMLButtonElement>('.toolbar [aria-label="표준 뷰"]')!;
    views.click();
    press(document.activeElement!);
    const shut = views.getAttribute('aria-expanded');
    for (let i = 0; i < 3; i++) press(document.activeElement!, true);
    const reopened = views.getAttribute('aria-expanded');
    // 한 번만 하는 막대 버튼(PNG 저장 — 그리는 동안만 막던 244차 깃발, 예제 열기 — 되풀이마다 새 열기·해석)
    const png = root.querySelector<HTMLButtonElement>('.toolbar [aria-label="PNG 저장"]')!;
    const sample = root.querySelector<HTMLButtonElement>('.title-actions [aria-label="예제 열기"]')!;
    const once = [png, sample].map((b) => {
      b.focus();
      key(b, { key: 'Enter' });
      return key(b, { key: 'Enter', repeat: true }).defaultPrevented;
    });
    // 걸음 버튼(재생 줄 「다음 이동」): 되풀이마다 한 걸음
    const step = vi.spyOn(app, 'stepMove');
    const fwd = root.querySelector<HTMLButtonElement>('.panel .play [aria-label="다음 이동"]')!;
    fwd.focus();
    press(fwd);
    const stepDp = [1, 2, 3].map(() => press(fwd, true).defaultPrevented);
    expect([left, blocked, grids, shut, reopened, once, step.mock.calls.length, stepDp, uncaught]).toEqual([
      ['b.nc', 'a.nc'],
      [true, true],
      [false],
      'false',
      'false',
      [true, true],
      4,
      [false, false, false],
      [],
    ]);
    expect(Date.now() - t0).toBeLessThan(4000);
  });

  it('K17(고침 F7) 패널 크기 손잡이: Enter(작게·보통·크게를 돎)는 누르고 있어도 한 번, 화살표는 되풀이마다 20px(지킴)', async () => {
    const { root } = await withDoc();
    const ws = root.querySelector<HTMLElement>('main.workspace')!;
    vi.spyOn(ws, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800, toJSON: () => ({}) } as DOMRect);
    const panel = root.querySelector<HTMLElement>('.panel')!;
    const grip = root.querySelector<HTMLElement>('.panel-grip')!;
    const w = (): string => panel.style.getPropertyValue('--panel-w');
    grip.focus();
    const seen: string[] = [];
    key(grip, { key: 'Enter' });
    seen.push(w());
    for (let i = 0; i < 3; i++) {
      key(grip, { key: 'Enter', repeat: true });
      seen.push(w());
    }
    key(grip, { key: 'ArrowRight' });
    seen.push(w());
    for (let i = 0; i < 2; i++) {
      key(grip, { key: 'ArrowRight', repeat: true });
      seen.push(w());
    }
    expect([seen, uncaught]).toEqual([['900px', '900px', '900px', '900px', '880px', '860px', '840px'], []]);
  });
});

describe('(나) 시작 화면 열기 칸', () => {
  it('K13(고침 F5) 열기 칸에서 Enter·Space를 누르고 있어도 고르기 창은 한 번(되풀이는 막기만)', () => {
    const { root } = makeApp();
    const files = fileClicks(root);
    const zone = root.querySelector<HTMLElement>('.dropzone')!;
    zone.focus();
    const dp: boolean[] = [];
    for (const k of ['Enter', ' ']) {
      dp.push(key(zone, { key: k }).defaultPrevented);
      for (let i = 0; i < 3; i++) dp.push(key(zone, { key: k, repeat: true }).defaultPrevented);
    }
    expect([files.length, dp, uncaught]).toEqual([2, [true, true, true, true, true, true, true, true], []]);
  });

  it('K13 덧붙임(고침 F6) 열기 칸 안 「파일 열기」·「예제 열기」 버튼의 Enter는 그 버튼 몫 — 예제 열기는 예제를 열고 고르기 창을 띄우지 않는다', async () => {
    const { app, root } = makeApp();
    const files = fileClicks(root);
    const [open, sample] = [...root.querySelectorAll<HTMLButtonElement>('.dropzone .dz-actions button')];
    open!.focus();
    const openDp = press(open!).defaultPrevented;
    sample!.focus();
    const sampleDp = press(sample!).defaultPrevented;
    const opened = await until(() => app.state().docName === 'opencad-sample.nc' && !app.state().busy, 2000);
    expect([openDp, sampleDp, opened, files.length, uncaught]).toEqual([false, false, true, 1, []]);
  });
});

describe('(다)(라) 되풀이가 맞는 일·누르고 있음 상태(지킴)', () => {
  it('K10·K14·K11·I1 ← → 한 이동·↑ ↓ 줄은 되풀이마다, 조합 중 Enter 되풀이는 찾기에 닿지 않음, Shift 되풀이는 다시 잠그지 않고 누른 채 창을 떠나면(blur) 측정 Shift 상태를 푼다', async () => {
    const { app, root } = await withDoc();
    const api = window.opencadApp!;
    const step = vi.spyOn(app, 'stepMove');
    const stepDp = hold({ key: 'ArrowRight' });
    const steps = step.mock.calls.length;
    api.selectLine(2);
    const list = root.querySelector<HTMLElement>('.code-list')!;
    list.focus();
    key(list, { key: 'ArrowDown' });
    for (let i = 0; i < 3; i++) key(list, { key: 'ArrowDown', repeat: true });
    const line = api.state.selLine;
    toBody();
    key(document.body, { key: 'f', code: 'KeyF', ctrlKey: true });
    const input = root.querySelector<HTMLInputElement>('.code-search input')!;
    input.value = 'G43';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // 실제 자판처럼 처음 누름(되풀이 아님)이 같은 칸에 먼저 오고 되풀이가 뒤따른다
    const ime = [false, true, true].map((repeat) => key(input, { key: 'Enter', isComposing: true, keyCode: 229, repeat }).defaultPrevented);
    const afterIme = api.state.selLine;

    app.toggleMeasure(true);
    expect(await until(() => app.state().measureTools)).toBe(true);
    const down = vi.spyOn(MeasureLock.prototype, 'shiftDown');
    const up = vi.spyOn(MeasureLock.prototype, 'shiftUp');
    toBody();
    key(document.body, { key: 'Shift', code: 'ShiftLeft', shiftKey: true });
    for (let i = 0; i < 3; i++) key(document.body, { key: 'Shift', code: 'ShiftLeft', shiftKey: true, repeat: true });
    const downs = down.mock.calls.length;
    const ups = up.mock.calls.length;
    window.dispatchEvent(new Event('blur'));
    expect([steps, stepDp, line, ime, afterIme, downs, ups, up.mock.calls.length, uncaught]).toEqual([5, [true, true, true, true, true], 6, [false, false, false], 6, 1, 0, 1, []]);
  });

  it('K10 깎기를 켠 채 ← → 되풀이: 재생 자리 글(target)만 보내고 깎기 다시 계산(init)을 새로 시작하지 않는다', async () => {
    const { app } = makeApp();
    expect(await app.openBuffer('opencad-sample.nc', enc(ncSampleProgram()))).toBe(true);
    const api = window.opencadApp!;
    await api.setSim(true, { res: 256 });
    expect(
      await until(() => {
        const s = api.state.sim;
        return !!s && s.on && !s.computing && !!s.stats;
      }),
    ).toBe(true);
    const inits = FakeWorker.inits;
    const targets = FakeWorker.targets;
    hold({ key: 'ArrowRight' });
    await stays(() => FakeWorker.inits === inits);
    expect([inits > 0, FakeWorker.inits - inits, FakeWorker.targets - targets >= 5, uncaught]).toEqual([true, 0, true, []]);
  });
});
