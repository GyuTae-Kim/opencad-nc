// @vitest-environment jsdom
/**
 * 266차: 입력 방식 바꿈 견딤 — 노트북 겸 태블릿(2-in-1·키보드를 떼는 태블릿·외부 마우스를 잇고 빼는 태블릿)은 쓰는 동안 `(pointer: coarse)`가 바뀌고,
 * 한 화면에서 손가락·마우스·펜(pointerType touch·mouse·pen)을 섞어 쓴다. 감사 표는 .runtime/r266/progress.md I1~I12·M1~M11.
 * (가) 시작할 때 한 번 정한 입력 방식 값이 바뀐 뒤에도 옛 꼴로 남지 않는다, (나) 앞 입력의 상태가 뒤 입력을 잘못 움직이지 않는다,
 * (다) 입력 방식에 맞춘 안내 글이 바뀐 방식을 따른다, (라) 손가락이 되면 누름 칸이 손가락 크기(코드 줄 24px — 222차 #20)로 커진다.
 * - 고친 것: 코드 목록 줄 높이(panel.ts ensureCode — 목록을 처음 만들 때 한 번 읽어, 마우스로 연 2-in-1이 손가락이 되어도 18px로 남았다 — I5),
 *   측정 띠 방향 잠금·끌어온 점 버튼(measure-lock.ts·measure-track.ts — 손가락·펜 누름 뒤 1초 동안 click을 무시해, 그 사이 마우스로 누른 click이 먹혔다 — M4·M5).
 * - 소스 글: 입력 방식을 읽는 줄(pointerType·`(pointer: coarse)`·COARSE_QUERY·this.coarse — 주석 줄 뺌)은 모두 INPUT_SITES에 정하는 때와 함께 —
 *   표 밖에 새로 생기면 판정과 함께 표에 더해야 통과한다(pointer-cancel232·listeners238 소스 셈과 같은 꼴).
 * 실제 앱(jsdom)·가짜 뷰어·같은 스레드 해석(resize247 꼴). matchMedia는 바꾸며 change를 보내는 가짜, 프레임은 담아 두고 손으로 돌린다.
 * jsdom에는 PointerEvent가 없어 MouseEvent에 pointerId·pointerType을 단다(aim.ts touchPointerEvent와 같은 꼴). 기다림은 마감 안 조건(ci-guard 13번),
 * 이 파일이 건 시계는 시험마다 끝에 모두 비운다(ci-guard 18번 — hover-focus226 꼴).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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

import { AIM_HOLD_MS, touchPointerEvent } from '../../src/app/aim';
import { NcViewerApp } from '../../src/app/app';
import { measureHint, panelMeasureHint, statusMeasureHint } from '../../src/app/measure';
import { RecentStore } from '../../src/app/recent';
import { SHORTCUT_NOTES } from '../../src/app/shortcuts';
import { rowVisible } from '../../src/view/vlist';
import { memoryBackend } from './recent-memory';

const ROOT = join(__dirname, '..', '..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const PROGRAM = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const open = (app: NcViewerApp, name: string, text: string): Promise<boolean> => app.openBuffer(name, bytes(text));

// ───────────────────────── 가짜 화면(폭·높이·손가락)과 미디어 목록 ─────────────────────────
const vp = { w: 1280, h: 800, coarse: false };
/** 앱이 쓰는 미디어 조건(쉼표 = 또는, and = 그리고): max-width·max-height·pointer만 셈, 그 밖(어두운 테마 등)은 거짓 */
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
/** 입력 방식 바꿈(키보드를 떼거나 마우스를 잇고 뺌): 값이 뒤집힌 미디어 목록마다 change(브라우저 꼴) */
function switchInput(coarse: boolean): void {
  vp.coarse = coarse;
  const flipped = mqls.filter((l) => {
    const m = mq(l.media);
    if (m === l.matches) return false;
    l.matches = m;
    return true;
  });
  for (const l of flipped) for (const fn of [...l.fns]) fn({ matches: l.matches, media: l.media });
}

// ───────────────────────── 포인터 사건(손가락·마우스·펜) ─────────────────────────
type Kind = 'touch' | 'mouse' | 'pen';
function ptr(type: string, kind: Kind, id: number, x = 0, y = 0): MouseEvent {
  if (kind !== 'mouse') return touchPointerEvent(type, id, x, y, kind);
  const e = new MouseEvent(type, { bubbles: type !== 'pointerleave', cancelable: true, composed: true, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerdown' ? 1 : 0 });
  Object.defineProperty(e, 'pointerId', { value: id });
  Object.defineProperty(e, 'pointerType', { value: 'mouse' });
  Object.defineProperty(e, 'isPrimary', { value: true });
  return e;
}
/** 누르고 떼고 click(손가락·펜은 브라우저가 떼기 뒤 click을 보낸다 — 마우스도 같은 차례) */
function press(el: Element, kind: Kind, id: number): void {
  el.dispatchEvent(ptr('pointerdown', kind, id));
  el.dispatchEvent(ptr('pointerup', kind, id));
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

// ───────────────────────── 가짜 ResizeObserver·프레임·시계 ─────────────────────────
class FakeRO {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function flush(): void {
  for (let round = 0; round < 6 && frames.size; round++) {
    const now = [...frames.values()];
    frames.clear();
    for (const cb of now) cb(0);
  }
}
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
/** 이 파일에서 앱이 건 시계(알림·조준 길게 누르기 등) — 시험마다 끝에 비운다(ci-guard 18번) */
const timers = new Set<unknown>();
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
/** 측정을 켠 문서 화면(측정 도구 조각을 받은 뒤) */
async function measuring(app: NcViewerApp): Promise<void> {
  expect(await open(app, 'a.nc', PROGRAM)).toBe(true);
  expect(await until(() => app.state().measureTools)).toBe(true);
  app.toggleMeasure(true);
  expect(app.state().measuring).toBe(true);
}
interface AimInside {
  presses: Map<number, unknown>;
  heldId: number | null;
  timer: unknown;
}
const aimOf = (app: NcViewerApp): AimInside => (app as unknown as { aim: AimInside }).aim;
const lockOf = (app: NcViewerApp): { toggle(): boolean; ptr: { x: number; y: number } | null } => (app as unknown as { mlock: { toggle(): boolean; ptr: { x: number; y: number } | null } }).mlock;
const trackOf = (app: NcViewerApp): { pick(): boolean } => (app as unknown as { mtrack: { pick(): boolean } }).mtrack;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});
beforeEach(() => {
  mqls.length = 0;
  vp.w = 1280;
  vp.h = 800;
  vp.coarse = false;
  vi.stubGlobal('matchMedia', matchMediaFake);
  vi.stubGlobal('ResizeObserver', FakeRO);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => (frames.set(++frameId, cb), frameId));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('setTimeout', (cb: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    const id: unknown = realSetTimeout(() => {
      timers.delete(id);
      cb(...args);
    }, ms);
    timers.add(id);
    return id;
  });
  vi.stubGlobal('clearTimeout', (id: unknown) => {
    timers.delete(id);
    realClearTimeout(id as Parameters<typeof clearTimeout>[0]);
  });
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
});
afterEach(() => {
  frames.clear();
  for (const id of timers) realClearTimeout(id as Parameters<typeof clearTimeout>[0]);
  timers.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('266차 입력 방식 바꿈: 2-in-1·외부 마우스·펜 — 바뀐 뒤에도 옛 꼴로 남지 않고 섞어도 앞 입력이 남지 않는다', () => {
  it('(가)(라) I5: 마우스로 연 코드 목록은 손가락이 되면 줄이 24px(222차 손가락 크기)로 커지고 고른 줄이 보이게, 마우스로 돌아오면 18px', async () => {
    const app = makeApp();
    const body = Array.from({ length: 200 }, (_, i) => `G1 X${i % 50} Y${Math.floor(i / 50)}`);
    expect(await open(app, 'long.nc', `${['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F100', ...body, 'G0 Z5', 'M30'].join('\n')}\n`)).toBe(true);
    const d = app.doc!;
    d.panelTab = 'code';
    app.panel.show(d);
    const list = document.querySelector<HTMLElement>('.code-list')!;
    Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => 540 });
    flush();
    app.selectLine(25);
    const count = d.nc!.source.lineCount;
    const rows = (): string[] => [...new Set([...list.querySelectorAll<HTMLElement>('.vlist-row')].map((r) => r.style.height))];
    const inner = (): string => list.querySelector<HTMLElement>('.vlist-inner')!.style.height;
    expect([rows(), inner(), rowVisible(25, list.scrollTop, 540, 18, count)]).toEqual([['18px'], `${count * 18}px`, true]);
    const bad: string[] = [];
    const check = (when: string, px: number): void => {
      if (rows().join() !== `${px}px`) bad.push(`${when}: 코드 줄 높이 ${rows().join(',')} — ${px}px이어야`);
      if (inner() !== `${count * px}px`) bad.push(`${when}: 목록 높이 ${inner()} — ${count}줄 × ${px}px이어야`);
      if (!rowVisible(25, list.scrollTop, 540, px, count)) bad.push(`${when}: 보이던 고른 줄 25가 화면 밖(scrollTop ${list.scrollTop})`);
    };
    // 키보드를 떼 태블릿 꼴(손가락이 주인) → 다시 이음(마우스)
    switchInput(true);
    flush();
    check('손가락으로 바뀜', 24);
    switchInput(false);
    flush();
    check('마우스로 돌아옴', 18);
    expect(bad, `입력 방식이 바뀐 뒤 옛 꼴로 남은 것 ${bad.length}개`).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('(다) I2·I3: 측정 안내(상태 막대·측정 띠·패널 아래 띠)와 파일 고르기 거르기는 입력 방식이 바뀔 때마다 따라간다', async () => {
    const app = makeApp();
    await measuring(app);
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const seen = (): { status: string; bar: string; foot: boolean; accept: boolean } => ({
      status: document.querySelector('.st-sel')!.textContent ?? '',
      bar: document.querySelector('.measure-bar .mb-hint')?.textContent ?? '',
      foot: (document.querySelector('.panel-foot')!.textContent ?? '').includes(panelMeasureHint(vp.coarse, true)),
      accept: fileInput.hasAttribute('accept'),
    });
    const want = (touch: boolean): ReturnType<typeof seen> => ({ status: statusMeasureHint(touch), bar: measureHint(0, false, touch), foot: true, accept: !touch });
    expect(seen()).toEqual(want(false));
    switchInput(true);
    flush();
    expect(seen(), '손가락으로 바뀜 — 「길게 누르면 정밀 조준」, Esc 설명 없음, 파일 거르기 없음').toEqual(want(true));
    switchInput(false);
    flush();
    expect(seen(), '마우스로 돌아옴').toEqual(want(false));
    expect(uncaught).toEqual([]);
  });

  it('(나) M1·M2·M4·M5·M6: 손가락 길게 눌러 조준 → 마우스·펜으로 바꿔 눌러도 조준 상태가 남지 않고, 손가락으로 누른 잠금·끌어온 점 버튼을 1초 안에 마우스로 눌러도 먹히지 않는다', async () => {
    vp.coarse = true;
    const app = makeApp();
    await measuring(app);
    const v = fake.FakeViewer.last!;
    const reticle = document.querySelector<HTMLElement>('.aim-reticle')!;
    const bad: string[] = [];
    // 손가락 길게 누름 → 정밀 조준(시간으로 기다린다) → 뗌
    v.canvas.dispatchEvent(ptr('pointerdown', 'touch', 5, 100, 200));
    expect(await until(() => app.state().aiming, AIM_HOLD_MS + 2000)).toBe(true);
    expect(reticle.hidden).toBe(false);
    v.canvas.dispatchEvent(ptr('pointerup', 'touch', 5, 100, 200));
    expect([app.state().aiming, reticle.hidden]).toEqual([false, true]);
    // 외부 마우스를 이음 → 마우스로 3D 보기를 가리키고 누름: 조준은 건드리지 않고 그대로 코어(캔버스)로
    switchInput(false);
    const got: string[] = [];
    for (const type of ['pointermove', 'pointerdown', 'pointerup']) v.canvas.addEventListener(type, (e) => got.push(`${e.type}:${(e as PointerEvent).pointerType}`));
    v.canvas.dispatchEvent(ptr('pointermove', 'mouse', 1, 300, 300));
    v.canvas.dispatchEvent(ptr('pointerdown', 'mouse', 1, 300, 300));
    v.canvas.dispatchEvent(ptr('pointerup', 'mouse', 1, 300, 300));
    const aim = aimOf(app);
    if (got.join() !== 'pointermove:mouse,pointerdown:mouse,pointerup:mouse') bad.push(`조준 뒤 마우스 사건이 코어에 그대로 닿지 않음: ${got.join()}`);
    if (aim.presses.size || aim.heldId !== null || aim.timer !== null || app.state().aiming) bad.push(`조준 뒤 마우스 누름에 조준 상태가 남음(누름 ${aim.presses.size}·잡은 손가락 ${aim.heldId}·시계 ${aim.timer !== null})`);
    // 마우스·펜은 가리킴 자리가 있고 손가락 이동은 없다(Shift 되돌리기 자리 — M6)
    const lock = lockOf(app);
    const ptrAfterMouse = lock.ptr;
    v.canvas.dispatchEvent(ptr('pointerdown', 'touch', 6, 50, 50));
    v.canvas.dispatchEvent(ptr('pointermove', 'touch', 6, 52, 50));
    v.canvas.dispatchEvent(ptr('pointerup', 'touch', 6, 52, 50));
    const ptrAfterTouch = lock.ptr;
    v.canvas.dispatchEvent(ptr('pointermove', 'pen', 9, 70, 80));
    expect([ptrAfterMouse, ptrAfterTouch, lock.ptr]).toEqual([{ x: 300, y: 300 }, null, { x: 70, y: 80 }]);
    // 펜으로 오래 눌러도 조준하지 않는다(펜은 정밀 — 시계를 걸지 않음, M2)
    v.canvas.dispatchEvent(ptr('pointerdown', 'pen', 9, 70, 80));
    if (aim.timer !== null || aim.presses.size) bad.push('펜 누름에 조준 시계가 걸림');
    v.canvas.dispatchEvent(ptr('pointerup', 'pen', 9, 70, 80));
    // 방향 잠금 버튼: 손가락 탭(누를 때 켜고 끔 — 뒤따르는 click은 무시) → 1초 안에 마우스로 누름(click으로 켜고 끔)
    const lockBtn = document.querySelector<HTMLButtonElement>('.mb-lock')!;
    const toggles = vi.spyOn(lock, 'toggle');
    press(lockBtn, 'touch', 7);
    const afterTouch = toggles.mock.calls.length;
    press(lockBtn, 'mouse', 1);
    if (afterTouch !== 1) bad.push(`잠금 버튼 손가락 탭 한 번에 켜고 끔 ${afterTouch}번(1번이어야 — 뒤따르는 click은 무시)`);
    if (toggles.mock.calls.length !== 2) bad.push(`잠금 버튼을 손가락으로 누른 뒤 1초 안에 마우스로 누른 click이 먹힘(켜고 끔 ${toggles.mock.calls.length}번 — 2번이어야)`);
    // 끌어온 점 버튼: 손가락은 단추 안 떼기에 기억(232차) — 뒤따르는 click은 무시 → 1초 안에 마우스로 누름
    const trackBtn = document.querySelector<HTMLButtonElement>('.mb-track')!;
    const picks = vi.spyOn(trackOf(app), 'pick');
    press(trackBtn, 'touch', 8);
    const pickTouch = picks.mock.calls.length;
    press(trackBtn, 'mouse', 1);
    if (pickTouch !== 1) bad.push(`끌어온 점 버튼 손가락 누름 한 번에 기억 ${pickTouch}번(1번이어야)`);
    if (picks.mock.calls.length !== 2) bad.push(`끌어온 점 버튼을 손가락으로 누른 뒤 1초 안에 마우스로 누른 click이 먹힘(기억 ${picks.mock.calls.length}번 — 2번이어야)`);
    expect(bad, `섞어 쓸 때 앞 입력이 남은 것 ${bad.length}개`).toEqual([]);
    app.toggleMeasure(false);
    flush();
    expect(uncaught).toEqual([]);
  });
});

// ───────────────────────── 소스 글: 입력 방식을 읽는 자리 ─────────────────────────

/** 입력 방식을 읽는 코드 줄(pointerType·손가락 질의·앱의 손가락 목록) */
const INPUT = /pointerType|\(pointer: coarse\)|COARSE_QUERY|this\.coarse(?![\w])/;
interface Site {
  /** progress.md 표의 줄 */
  readonly row: string;
  readonly file: string;
  /** 그 코드 줄에 든 글(줄마다 꼭 한 자리에 맞아야 한다) */
  readonly has: string;
  /** 정하는 때(시작 한 번·그때그때·질의 change·사건마다·셈 밖) */
  readonly when: string;
}
const A = 'src/app/';
const INPUT_SITES: readonly Site[] = [
  { row: 'M1', file: `${A}aim.ts`, has: 'export function touchPointerEvent(', when: '셈 밖 — 조준이 코어에 보내는 사건 꼴(듣지 않음)' },
  { row: 'M1', file: `${A}aim.ts`, has: 'pointerType,', when: '셈 밖(같은 함수)' },
  { row: 'M1', file: `${A}aim.ts`, has: "Object.defineProperty(e, 'pointerType'", when: '셈 밖(같은 함수)' },
  { row: 'M1·M2', file: `${A}aim.ts`, has: "if (e.pointerType !== 'touch' || e.target !== this.canvas) return;", when: '사건마다 — 손가락만 조준, 마우스·펜은 그대로 코어' },
  { row: 'M1', file: `${A}aim.ts`, has: 'private relay(', when: '셈 밖(보내는 사건)' },
  { row: 'M1', file: `${A}aim.ts`, has: 'this.canvas.dispatchEvent(touchPointerEvent(', when: '셈 밖(보내는 사건)' },
  { row: 'I6', file: `${A}app.ts`, has: 'const PHONE_QUERY = ', when: '질의 change(휴대폰 ↔ 넓은 화면)' },
  { row: 'I1', file: `${A}app.ts`, has: "const COARSE_QUERY = '(pointer: coarse)';", when: '질의 글' },
  { row: 'I1', file: `${A}app.ts`, has: 'this.coarse = typeof window.matchMedia', when: '목록만 생성자 한 번(.matches는 그때그때)' },
  { row: 'I6', file: `${A}app.ts`, has: "this.coarse?.matches ? '' : ', .measure-bar'", when: '사건 때(PHONE_QUERY change)' },
  { row: 'I2·I3·I5', file: `${A}app.ts`, has: "this.coarse?.addEventListener('change'", when: '질의 change — 파일 거르기·안내·코드 줄 높이(266차)' },
  { row: 'I3·I4', file: `${A}app.ts`, has: 'return !!this.coarse?.matches;', when: '그때그때(touch)' },
  // 559차: 가상 커서가 고른 것(코어가 pointerType 'keyboard'로 알림)은 같은 줄 안에서만 겹친 급속을 드릴·이송으로 바꾼다(doc-late.ts drawnPick)
  { row: 'M11', file: `${A}app.ts`, has: "e.pointerType === 'keyboard')", when: '고를 때마다 — 마우스·손가락·펜은 같다' },
  // 286차: 주 단추가 아닌 누름(펜 옆 단추 — click이 오지 않는다)도 마우스와 같이 받지 않는다(buttons286)
  { row: 'M4', file: `${A}measure-lock.ts`, has: "if (e.pointerType === 'mouse' || e.button)", when: '사건마다 — 마우스 누름은 뒤따르는 click 1초 무시를 푼다(266차)' },
  { row: 'M6', file: `${A}measure-lock.ts`, has: "this.ptr = e.pointerType === 'touch'", when: '사건마다 — 손가락 이동은 가리킴 자리 없음, 펜은 마우스와 같다' },
  { row: 'M5', file: `${A}measure-track.ts`, has: "if (e.pointerType === 'mouse' || e.button)", when: '사건마다 — 마우스 누름은 뒤따르는 click 1초 무시를 푼다(266차)' },
  { row: 'M9', file: `${A}panel-late.ts`, has: "const slop = ev.pointerType === 'touch'", when: '누름마다' },
  { row: 'I5', file: `${A}panel.ts`, has: "const coarse = window.matchMedia?.('(pointer: coarse)').matches;", when: '목록을 만들 때 + 질의 change(onPointer — 266차)' },
  { row: 'M10', file: `${A}shortcuts.ts`, has: "if (out && e.pointerType === 'mouse') close();", when: '누름마다' },
  { row: 'M10', file: `${A}shortcuts.ts`, has: "tap = out && e.pointerType !== 'mouse';", when: '누름마다' },
  { row: 'I8', file: `${A}client.ts`, has: "window.matchMedia?.('(pointer: coarse)').matches) ? 2_000_000", when: '638차 — 파일을 읽을 때마다(메모리를 알려 주지 않는 기기의 몫)' },
  { row: 'I8', file: `${A}sim.ts`, has: "return window.matchMedia('(max-width: 759.98px), (pointer: coarse)", when: '부를 때마다(기기 메모리 몫)' },
  { row: 'I8', file: `${A}craft-draw-ui.ts`, has: "accept: matchMedia('(pointer: coarse)').matches ? null", when: '648차 — 도면을 고를 때마다(손가락 기기는 고르기 창이 모르는 형식을 막아 거르지 않음 — 고정구 파일과 같은 까닭)' },
  { row: 'I8', file: `${A}craft-job-ui.ts`, has: "accept: matchMedia('(pointer: coarse)').matches ? null", when: '660차 — 일감이나 CSV를 고를 때마다(손가락 기기는 고르기 창이 모르는 형식을 막아 거르지 않음)' },
  { row: 'I8', file: `${A}fixture-ui.ts`, has: "accept: matchMedia('(pointer: coarse)').matches ? null", when: '613차 — 고정구 파일을 고를 때마다(손가락 기기는 고르기 창이 모르는 형식을 막아 거르지 않음 — 정보 탭 pickFiles와 같은 까닭)' },
];

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...tsFiles(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}

describe('소스 글: 입력 방식을 읽는 자리와 손가락 CSS(266차)', () => {
  it('입력 방식을 읽는 코드 줄은 모두 표에(줄마다 한 자리), 손가락 크기·안내는 CSS 질의로만 가르고 JS 클래스로 가르는 규칙이 없다', () => {
    const strays: string[] = [];
    const seen = new Map<Site, number>();
    for (const f of tsFiles('src')) {
      for (const raw of read(f).split('\n')) {
        if (/^\s*(\/\/|\*|\/\*)/.test(raw) || !INPUT.test(raw)) continue;
        const hits = INPUT_SITES.filter((s) => s.file === f && raw.includes(s.has));
        if (hits.length !== 1) strays.push(`${f}: ${raw.trim()} (표 ${hits.length}자리)`);
        else seen.set(hits[0]!, (seen.get(hits[0]!) ?? 0) + 1);
      }
    }
    expect(strays, '표 밖 입력 방식 자리(정하는 때·판정과 함께 INPUT_SITES·progress.md 표에)').toEqual([]);
    expect(INPUT_SITES.filter((s) => seen.get(s) !== 1).map((s) => `${s.file}: ${s.has} — 소스 ${seen.get(s) ?? 0}줄`)).toEqual([]);
    // 손가락 기기에서만·마우스 기기에서만 보이는 안내(시작 화면·단축키 창 끝 줄·풀이 줄)는 CSS 질의가 가른다 — 바뀌면 따라가고 화면 읽기에서도 빠진다
    const css = read('src/app/styles.css');
    expect(css).toMatch(/@media not all and \(pointer: coarse\) \{\s*\.coarse-only \{\s*display: none !important;/);
    expect(css).toMatch(/@media \(pointer: coarse\) \{\s*\.fine-only \{\s*display: none !important;/);
    expect([...new Set(SHORTCUT_NOTES.map(([, cls]) => cls))].sort()).toEqual(['', 'coarse-only', 'fine-only']);
    // 입력 방식을 JS가 붙인 클래스·data 속성으로 가르는 규칙 0(한 번 붙이면 바뀐 뒤에도 남는 꼴)
    const gated = ['src/app/styles.css', 'src/app/shortcuts.css', 'src/view/vlist.css'].flatMap((f) =>
      (read(f).match(/\.(?:touch|mouse|pen|coarse|fine|is-touch|no-touch)(?![\w-])|\[data-(?:pointer|input|touch)/g) ?? []).map((m) => `${f}: ${m}`),
    );
    expect(gated).toEqual([]);
  });
});
