// @vitest-environment jsdom
/**
 * 247차: 화면 크기 바뀜 견딤 — 휴대폰을 돌리거나(세로 ↔ 가로)·창 크기를 바꾸거나·좁은 ↔ 넓은 화면 경계(PHONE_QUERY)를 넘어도
 * (가) 잡히지 않은 예외가 없고, (나) 열린 펼침 메뉴·단면 상자가 새 크기에 맞게 다시 놓이며(경계를 넘으면 닫히고 초점은 3D 보기), 단축키 창은 열린 채 초점이 창 안,
 * (라) 끄는 도중 창이 바뀌어도 패널 폭·시트 높이가 범위 안(보이는 크기는 CSS가 창 안으로), (바) 같은 크기 바뀜이 잇달아 와도 프레임 요청이 쌓이지 않고,
 * (사) 코드 목록(가상 목록)은 높이가 바뀌어도 맨 위 줄(긴 목록 — 비율로 잇는 굴림)과 보이던 고른 줄을 지킨다. 감사 표는 .runtime/r247/progress.md K1~K27.
 * - 고친 것: app.ts 펼침 메뉴·단면 상자(K6·K7 — 연 때만 자리를 쟀다: 휴대폰 세로 ↔ 가로는 둘 다 휴대폰이라 닫히지도 않아 아래가 잘리거나 오른쪽 밖),
 *   vlist.ts(K21 — 높이가 바뀌어도 scrollTop 화소 그대로: 긴 목록은 다른 줄을 가리키고, 줄어든 목록은 아래쪽 고른 줄이 화면 밖).
 * 실제 앱(jsdom)·가짜 뷰어·같은 스레드 해석(246차 꼴). jsdom은 배치가 없어 화면(innerWidth·innerHeight·matchMedia)·펼침 상자 자리(getBoundingClientRect)·
 * 목록 높이(clientHeight)를 가짜로 주고, ResizeObserver는 콜백을 쥐는 가짜(notify — 붙은 관찰 칸 모두를 관찰자마다 한 번; resize는 브라우저 차례대로
 * resize 사건 → 뒤집힌 미디어 목록 change → 관찰자 알림). 프레임은 담아 두고 손으로 돌린다. 가짜는 시험마다 처음 꼴로, 기다림은 마감 안 조건(ci-guard 13번).
 */
import { readFileSync } from 'node:fs';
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

import { touchPointerEvent } from '../../src/app/aim';
import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { VirtualList, rowVisible, topRowAt } from '../../src/view/vlist';
import { memoryBackend } from './recent-memory';

const ROOT = join(__dirname, '..', '..');
const PROGRAM = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const open = (app: NcViewerApp, name: string, text: string): Promise<boolean> => app.openBuffer(name, bytes(text));
const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

// ───────────────────────── 가짜 화면(폭·높이·손가락)과 미디어 목록 ─────────────────────────
const vp = { w: 1280, h: 800, coarse: false };
/** 앱·깎기 조각이 쓰는 미디어 조건(쉼표 = 또는, and = 그리고): max-width·max-height·pointer만 셈, 그 밖(어두운 테마 등)은 거짓 */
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

// ───────────────────────── 가짜 ResizeObserver(콜백·관찰 칸) ─────────────────────────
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
/** 관찰자 알림(브라우저는 관찰자마다 프레임에 한 번) */
function notify(): void {
  for (const r of [...ros]) r.fire();
}
/** 크기 바뀜 한 번: resize 사건 → 뒤집힌 미디어 목록의 change → 관찰자 알림 */
function resize(w: number, h: number, coarse: boolean): void {
  setViewport(w, h, coarse);
  window.dispatchEvent(new Event('resize'));
  const flipped = mqls.filter((l) => {
    const m = mq(l.media);
    if (m === l.matches) return false;
    l.matches = m;
    return true;
  });
  for (const l of flipped) for (const fn of [...l.fns]) fn({ matches: l.matches, media: l.media });
  notify();
}

// ───────────────────────── 프레임·관찰 ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
/** 담아 둔 프레임을 돌린다(그 안에서 청한 다음 프레임까지 — 여섯 차례 한도, 재생 고리는 돌리지 않는다) */
function flush(): void {
  for (let round = 0; round < 6 && frames.size; round++) {
    const now = [...frames.values()];
    frames.clear();
    for (const cb of now) cb(0);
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

// ───────────────────────── 펼침 상자 ─────────────────────────
const btnOf = (label: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(`.toolbar button[aria-label="${label}"]`)!;
const popOf = (b: HTMLElement): HTMLElement => b.parentElement!.querySelector<HTMLElement>('.menu, .sec-pop')!;
/** 상자 자리(jsdom 배치 대신): 왼쪽 left(앱이 넣은 style.left만큼 옮김)·버튼 아래 top, 너비·높이는 내용 크기(앱은 잴 때 max-height를 비운다) */
function stubPop(pop: HTMLElement, left: number, top: number, width: number, height: number): void {
  pop.getBoundingClientRect = () => rect(left + (parseFloat(pop.style.left) || 0), top, width, height);
}
/** 상자가 지금 화면(가장자리 8px 안) 밖으로 나간 쪽(max-height로 줄인 높이로) */
function outside(pop: HTMLElement): string[] {
  const r = pop.getBoundingClientRect();
  const high = Math.min(r.height, parseFloat(pop.style.maxHeight) || Infinity);
  const out: string[] = [];
  if (r.left < 0) out.push(`왼쪽 ${r.left}`);
  if (r.right > vp.w - 8 + 0.5) out.push(`오른쪽 ${r.right} > ${vp.w - 8}`);
  if (r.top + high > vp.h - 8 + 0.5) out.push(`아래 ${r.top + high} > ${vp.h - 8}`);
  return out;
}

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
  setViewport(1280, 800, false);
  vi.stubGlobal('matchMedia', matchMediaFake);
  vi.stubGlobal('ResizeObserver', FakeRO);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => (frames.set(++frameId, cb), frameId));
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
});
afterEach(() => {
  frames.clear();
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth0 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: innerHeight0 });
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('247차 화면 크기 바뀜: 돌림·창 크기·좁은 ↔ 넓은 경계에도 떠 있는 것은 화면 안·보던 것은 그대로', () => {
  it('(나) K6: 휴대폰 세로에서 연 「보기 설정」을 가로로 돌리면(둘 다 휴대폰 — 닫히지 않음) 열린 채 아래가 모자란 만큼 메뉴 안에서 굴리고, 다시 세로로 돌리면 풀린다', async () => {
    setViewport(390, 844, true);
    const app = makeApp();
    expect(await open(app, 'a.nc', PROGRAM)).toBe(true);
    const more = btnOf('보기 설정');
    const list = popOf(more);
    stubPop(list, 150, 90, 200, 360);
    more.click();
    const had = document.activeElement;
    expect([list.hidden, outside(list), list.style.maxHeight, list.contains(had)]).toEqual([false, [], '', true]);
    // 가로 844×390: 손가락·높이 500 아래라 그대로 휴대폰(PHONE_QUERY change 없음) — 전에는 연 때 잰 자리 그대로 아래 450 > 382로 잘렸다
    resize(844, 390, true);
    expect([list.hidden, more.getAttribute('aria-expanded'), document.activeElement === had]).toEqual([false, 'true', true]);
    expect(outside(list), '세로에서 연 「보기 설정」을 가로로').toEqual([]);
    expect(list.style.maxHeight).toBe(`${390 - 90 - 8}px`);
    resize(390, 844, true);
    expect([list.hidden, outside(list), list.style.maxHeight, document.activeElement === had]).toEqual([false, [], '', true]);
    expect(uncaught).toEqual([]);
  });

  it('(나) K6·K7: 가로에서 연 「표준 뷰」·단면 상자를 세로로 돌리면 열린 채 오른쪽 넘침만큼 왼쪽으로 옮긴다(초점 그대로)', async () => {
    setViewport(844, 390, true);
    const app = makeApp();
    expect(await open(app, 'a.nc', PROGRAM)).toBe(true);
    const views = btnOf('표준 뷰');
    const viewList = popOf(views);
    stubPop(viewList, 300, 90, 200, 232);
    views.click();
    expect([viewList.hidden, outside(viewList), viewList.style.left]).toEqual([false, [], '0px']);
    resize(390, 844, true);
    expect([viewList.hidden, outside(viewList), viewList.style.left, viewList.contains(document.activeElement)]).toEqual([false, [], `${-(300 + 200 - (390 - 8))}px`, true]);
    resize(844, 390, true);
    expect([outside(viewList), viewList.style.left]).toEqual([[], '0px']);
    const sec = btnOf('단면');
    const pop = popOf(sec);
    stubPop(pop, 250, 90, 280, 150);
    sec.click();
    expect([viewList.hidden, pop.hidden, outside(pop)]).toEqual([true, false, []]);
    resize(390, 844, true);
    expect([pop.hidden, outside(pop), pop.style.left, pop.contains(document.activeElement)]).toEqual([false, [], `${-(250 + 280 - (390 - 8))}px`, true]);
    expect(uncaught).toEqual([]);
  });

  it('(가)(나)(바) K4·K14·K19·K25: 측정 중 같은 크기 알림이 잇달아 와도 프레임 요청은 하나, 넓은 화면으로 넘으면 메뉴는 닫히고 초점은 3D 보기, 단축키 창은 열린 채 초점이 창 안', async () => {
    setViewport(390, 844, true);
    const app = makeApp();
    expect(await open(app, 'a.nc', PROGRAM)).toBe(true);
    expect(await until(() => app.state().measureTools)).toBe(true);
    app.toggleMeasure(true);
    expect(app.state().measuring).toBe(true);
    const grip = document.querySelector<HTMLElement>('.panel-grip')!;
    notify();
    expect(grip.getAttribute('aria-orientation')).toBe('horizontal');
    // (바) 돌리는 동안 같은 알림이 여러 번: 측정 툴팁 다시 놓기(mlock.schedule)는 프레임 하나로 모인다
    flush();
    const f0 = frames.size;
    notify();
    const f1 = frames.size;
    for (let i = 0; i < 4; i++) notify();
    expect([f1 > f0, frames.size]).toEqual([true, f1]);
    flush();
    // 휴대폰 → 넓은 화면(PHONE_QUERY·손가락 change): 펼친 「보기 설정」은 닫히고(이 폭에 없는 버튼) 초점은 3D 보기, 손잡이 방향은 세로 분리자
    const more = btnOf('보기 설정');
    more.click();
    expect(popOf(more).contains(document.activeElement)).toBe(true);
    resize(1280, 800, false);
    expect([popOf(more).hidden, more.getAttribute('aria-expanded'), document.activeElement === app.viewer!.canvas]).toEqual([true, 'false', true]);
    expect(grip.getAttribute('aria-orientation')).toBe('vertical');
    // 단축키 창(대화 상자 — CSS fixed inset 0·max-height 100%)을 연 채 경계를 넘고 돌린다
    const keysItem = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.querySelector('span')?.textContent === '키보드 단축키')!;
    keysItem.click();
    expect(await until(() => !!document.querySelector('[aria-modal="true"]')?.contains(document.activeElement))).toBe(true);
    const dlg = document.querySelector<HTMLElement>('[aria-modal="true"]')!;
    resize(390, 844, true);
    resize(844, 390, true);
    expect([dlg.isConnected, dlg.contains(document.activeElement), app.state().measuring]).toEqual([true, true, true]);
    dlg.querySelector<HTMLButtonElement>('.sc-close')!.click();
    app.toggleMeasure(false);
    flush();
    expect(uncaught).toEqual([]);
  });

  it('(라) K17·K18: 저장한 폭 900·시트 85%는 범위 안(보이는 크기는 CSS가 창 안으로), 끄는 도중 창이 줄거나 돌려도 폭 260~900·시트 22~85%', async () => {
    localStorage.setItem('opencad-nc.panel.width', '900');
    localStorage.setItem('opencad-nc.panel.sheet', '5');
    setViewport(1000, 800, false);
    const app = makeApp();
    const panel = app.panel.el;
    const ws = document.querySelector<HTMLElement>('.workspace')!;
    expect([panel.style.getPropertyValue('--panel-w'), ws.style.getPropertyValue('--sheet-h')]).toEqual(['900px', '85%']);
    const css = readFileSync(join(ROOT, 'src/app/styles.css'), 'utf8');
    expect(css).toMatch(/\n\.panel \{[^}]*width: var\(--panel-w, 380px\);\s*max-width: 60%;/);
    expect(css).toContain('height: var(--sheet-h, 46%);');
    expect(await open(app, 'a.nc', PROGRAM)).toBe(true);
    const grip = panel.querySelector<HTMLElement>('.panel-grip')!;
    grip.setPointerCapture = () => {};
    ws.getBoundingClientRect = () => rect(0, 0, vp.w, vp.h - 100);
    panel.getBoundingClientRect = () => rect(vp.w - 380, 0, 380, vp.h - 100);
    resize(1280, 800, false);
    // 넓은 화면 폭: 누른 뒤 창을 900으로 줄이고 왼쪽 끝 밖까지 끈다
    grip.dispatchEvent(touchPointerEvent('pointerdown', 3, 900, 300, 'pen'));
    resize(900, 800, false);
    grip.dispatchEvent(touchPointerEvent('pointermove', 3, -500, 300, 'pen'));
    grip.dispatchEvent(touchPointerEvent('pointerup', 3, -500, 300, 'pen'));
    const w = parseFloat(panel.style.getPropertyValue('--panel-w'));
    expect([w >= 260 && w <= 900, Number(localStorage.getItem('opencad-nc.panel.width')) === w]).toEqual([true, true]);
    // 시트 높이: 휴대폰 세로에서 누른 뒤 가로로 돌리고 화면 아래 밖까지 끈다
    resize(390, 844, true);
    grip.dispatchEvent(touchPointerEvent('pointerdown', 4, 200, 400));
    resize(844, 390, true);
    grip.dispatchEvent(touchPointerEvent('pointermove', 4, 200, 5000));
    grip.dispatchEvent(touchPointerEvent('pointerup', 4, 200, 5000));
    const s = parseFloat(ws.style.getPropertyValue('--sheet-h'));
    expect([s >= 22 && s <= 85, Math.round(Number(localStorage.getItem('opencad-nc.panel.sheet')) * 100)]).toEqual([true, s]);
    expect(uncaught).toEqual([]);
  });

  it('(사) K21: 코드 탭에서 고른 줄이 보이던 목록 높이를 줄여도(시트·돌림) 그 줄이 보이고, 다시 늘리면 맨 위 줄 그대로', async () => {
    const app = makeApp();
    const body = Array.from({ length: 200 }, (_, i) => `G1 X${i % 50} Y${Math.floor(i / 50)}`);
    expect(await open(app, 'long.nc', `${['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F100', ...body, 'G0 Z5', 'M30'].join('\n')}\n`)).toBe(true);
    const d = app.doc!;
    d.panelTab = 'code';
    app.panel.show(d);
    const list = document.querySelector<HTMLElement>('.code-list')!;
    let listH = 540;
    Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => listH });
    flush();
    app.selectLine(25);
    const count = d.nc!.source.lineCount;
    expect([count > 200, list.scrollTop, rowVisible(25, list.scrollTop, 540, 18, count)]).toEqual([true, 0, true]);
    listH = 270;
    notify();
    flush();
    expect(rowVisible(25, list.scrollTop, 270, 18, count), `고른 줄 25 — scrollTop ${list.scrollTop}`).toBe(true);
    const st = list.scrollTop;
    listH = 540;
    notify();
    flush();
    expect(list.scrollTop).toBeCloseTo(st, 6);
    expect(uncaught).toEqual([]);
  });

  it('(사)(바) K21: 가상 목록 — 400만 줄(비율로 잇는 굴림)도 높이가 바뀌면 맨 위 줄을 지키고, 지켜 둘 줄은 보였을 때만 계속 보이게, 알림이 잇달아 와도 프레임 하나', () => {
    const make = (count: number, keep: () => number): { list: VirtualList; setH: (h: number) => void } => {
      const list = new VirtualList({ rowHeight: 18, render: () => {}, keep });
      document.body.append(list.el);
      let H = 600;
      Object.defineProperty(list.el, 'clientHeight', { configurable: true, get: () => H });
      list.setCount(count);
      return { list, setH: (h: number) => void (H = h) };
    };
    const N = 4_000_000;
    const a = make(N, () => -1);
    a.list.scrollTop = (2_000_000 / (N - 600 / 18)) * (8_000_000 - 600);
    const top0 = topRowAt(a.list.scrollTop, 600, 18, N);
    expect(Math.abs(top0 - 2_000_000)).toBeLessThan(1e-3);
    a.setH(300);
    notify();
    flush();
    const top1 = topRowAt(a.list.scrollTop, 300, 18, N);
    expect(Math.abs(top1 - top0), `맨 위 줄 ${top0} → ${top1}(600 → 300px)`).toBeLessThan(0.01);
    a.setH(900);
    notify();
    flush();
    expect(Math.abs(topRowAt(a.list.scrollTop, 900, 18, N) - top0), '300 → 900px').toBeLessThan(0.01);
    a.list.el.remove();
    // 지켜 둘 줄 30(맨 위 0 · 600px이면 보임) → 300px로 줄이면 그 줄로 굴린다
    const keep = { row: 30 };
    const b = make(1000, () => keep.row);
    b.setH(300);
    notify();
    flush();
    expect(rowVisible(30, b.list.scrollTop, 300, 18, 1000), `scrollTop ${b.list.scrollTop}`).toBe(true);
    // 사용자가 굴려 지켜 둘 줄이 이미 안 보이면 맨 위 줄만 지킨다(그 줄로 끌어오지 않음)
    b.list.scrollTop = 500 * 18;
    b.setH(600);
    notify();
    flush();
    expect(topRowAt(b.list.scrollTop, 600, 18, 1000)).toBeCloseTo(500, 6);
    // (바) 높이 알림이 잇달아 다섯 번 — 다시 그리기 프레임은 하나
    const f0 = frames.size;
    for (let i = 0; i < 5; i++) {
      b.setH(300 + i * 10);
      notify();
    }
    expect(frames.size - f0).toBe(1);
    flush();
    expect(topRowAt(b.list.scrollTop, 340, 18, 1000)).toBeCloseTo(500, 6);
  });
});
