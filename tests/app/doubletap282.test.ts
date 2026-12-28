// @vitest-environment jsdom
/**
 * 282차: 버튼 연타·겹친 실행 견딤 — 사용자는 버튼을 빠르게 두세 번 누르거나(마우스 두 번 누름·손가락 연타·느린 기기에서 다시 누름) 앞 일이 끝나기 전에 또 시작한다.
 * 브라우저는 두 번 누름의 둘째·셋째 click을 detail 2·3으로 보내고(운영 체제가 시간·자리로 셈 — 그 자리에 무엇이 있든), 키보드·코드 click은 detail 0이다.
 * 감사 표는 .runtime/r282/progress.md 표 1A와 같은 번호(P 한 번만 할 일·T 켜고 끄기·W 걸음·L 글 고르기·확대, F 고침).
 * - (가) 한 번만 할 일은 한 번(F1~F4): 파일 고르기 창(제목 막대·시작 화면·열기 칸·판단 띠·정보 탭 「파일 더하기」 — 크롬은 고르기를 줄에 둬 또 띄움)·예제 열기(해석 하나)·
 *   PNG 저장(그림이 둘째 누름 전에 끝나도 내려받기 하나)·최근 문서 ✕(지운 줄 자리에 올라온 다음 줄의 ✕까지 지우지 않음).
 * - (마) 둘째 click이 닫히거나 지운 칸 뒤로 온 칸을 누르지 않는다(F5~F7): 최근 문서 「열기」 뒤 뜬 덮개 「취소」, 「취소」 뒤 걷힌 덮개 밑 열기 칸, 알림 ✕·동작 뒤 내려온 알림,
 *   판단 띠 ✕ 뒤 올라온 줄, 메뉴 항목 뒤 메뉴 밑 열기 칸, 단축키 창 「닫기」 뒤 제목 막대 메뉴 버튼 — 초점은 첫 누름이 둔 곳 그대로.
 * - (다) 켜고 끄기(격자·뷰 큐브·좌표축·재생·측정·패널·깎기 탭 소재 깎기)는 두 번 누르면 제자리이고 aria-pressed·checked가 실제 상태와 같다(지킴).
 * - (나) 진행 중 또 누름(따로 누른 click — detail 1): PNG는 그리는 동안 하나(244 깃발), 예제를 여는 중 또 열면 둘째가 이김·문서 하나·덮개 걷힘(245 차례 — 지킴).
 * - 정적 글: 연타 막기는 dom.ts 한 곳(문서 click 잡기 단계 듣개 하나)과 한 번만 할 일의 시작 함수가 부르는 oneShot() — 부르는 곳의 수, 앱·코어 src dblclick 듣개 0.
 * 화면 자리는 jsdom에 없어 둘째 click은 「그때 그 자리에 있을 칸」에 보낸다(지운 줄 다음 줄·내려온 알림 등 — 표 1A 근거). jsdom은 inert 칸 누름을 막지 않으니 덮개 밑 칸은 시험이 고른다.
 * 뷰어 코어는 가짜(부른 함수는 null), 해석은 워커와 같은 길(parseForView — 셈·문), 깎기 워커는 계산하지 않는 가짜, 깎기 탭 시계는 useSimTimers(ci-guard 18번),
 * 기다림은 마감 시간 안 조건(13번 — 마이크로태스크 비우기만 고리, 13번 예외), 가짜·감시·가짜 시계는 시험마다와 파일 끝에 되돌린다(19번).
 */
import { Blob as NodeBlob } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  /** 그림 저장 가짜: toBlob은 시험이 풀 때까지 붙잡아 둔다 */
  const png = { calls: 0, waiting: [] as ((b: Blob) => void)[] };
  /** 해석 셈과 문(약속이면 풀릴 때까지 해석하지 않는다) */
  const parse = { n: 0, gate: null as Promise<void> | null };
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
    gridVisible = true;
    viewCubeVisible = true;
    axesVisible = true;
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
    }
    setViewCubeVisible(on: boolean): void {
      this.viewCubeVisible = on;
    }
    setAxesVisible(on: boolean): void {
      this.axesVisible = on;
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
    toBlob(_type?: unknown): Promise<Blob> {
      png.calls++;
      return new Promise<Blob>((ok) => png.waiting.push(ok));
    }
  }
  return { FakeViewer, png, parse };
});

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress?: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      fake.parse.n++;
      if (fake.parse.gate) await fake.parse.gate;
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object, undefined, extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })));
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { toast } from '../../src/app/dom';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore, recentId } from '../../src/app/recent';
import { NC_SAMPLE_NAME } from '../../src/view/sample';
import { browserFocus, focused } from './focus-rules';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
/** Siemens: 다른 파일의 부프로그램(L9001 — 판단 띠 「파일 더하기」 줄, 208·279차 시험과 같은 예제) */
const SIE = ['; PART 1', 'G71 G17 G90', 'T="FLAT_D6" D1', 'M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F200', 'G1 X20', 'G1 Y20', 'L9001', 'M30', ''].join('\n');
/** 함께 여는 둘째 Siemens 파일(작업 — 판단 띠 「작업 파일」 줄·정보 탭 「파일 더하기」) */
const SIE2 = ['; PART 2', 'G71 G17 G90', 'G0 X0 Y0 Z5', 'G1 Z-1 F200', 'G1 X10', 'M30', ''].join('\n');
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const SAVED = '지금 화면을 PNG로 저장했습니다.';
const STOPPED = '읽기를 멈췄습니다.';

// ───────────────────────── 누름 ─────────────────────────
/** 마우스 click 하나(detail = 그 누름의 차례 — 1이면 새 누름, 2·3은 두 번·세 번 누름의 나머지) */
function press(el: Element, detail: number): void {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, detail }));
}
/** 두 번 누름의 나머지: 둘째 click(detail 2)과 dblclick — at은 그때 그 자리에 있는 칸 */
function second(at: Element): void {
  press(at, 2);
  at.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, composed: true, detail: 2 }));
}

// ───────────────────────── 최근 문서 바탕(메모리) — 다음 한 번의 내용 읽기를 붙잡는다 ─────────────────────────
function gated(): { b: MemoryBackend; holdRead: () => () => void } {
  const b = memoryBackend();
  let gate: Promise<void> | null = null;
  const readOne = b.read.bind(b);
  b.read = async (id: string) => {
    const g = gate;
    gate = null;
    const r = await readOne(id);
    if (g) await g;
    return r;
  };
  return {
    b,
    holdRead: () => {
      let open!: () => void;
      gate = new Promise<void>((r) => (open = r));
      return () => open();
    },
  };
}
function put(b: MemoryBackend, name: string, time: number): void {
  const data = new TextEncoder().encode(PROGRAM);
  const id = recentId(name, data.length);
  b.entries.set(id, { entry: { id, name, size: data.length, time }, data: new NodeBlob([data]) as unknown as Blob });
}

// ───────────────────────── 임시 주소·내려받기 ─────────────────────────
const URL_START = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
};
function restoreObjectUrls(): void {
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = URL_START[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
}
/** 내려받기 누름(a.click — 파일 이름만 적는다) */
const downloads: string[] = [];
/** 숨은 파일 칸 누름(고르기 창 부름) */
const pickers: string[] = [];

// ───────────────────────── 앱과 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

function makeApp(b: MemoryBackend = memoryBackend()): NcViewerApp {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(b) });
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
/** 마이크로태스크만 비운다(가짜 시계 동안 — ci-guard 13번 예외) */
async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}
const q = <T extends Element = HTMLButtonElement>(sel: string): T => document.querySelector<T>(sel)!;
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!q<HTMLElement>('.busy').hidden;
const toasts = (): string[] => [...document.querySelectorAll('.toast')].map((t) => t.firstChild?.textContent ?? '');
const rows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
const rowButton = (name: string, sel: '.recent-open' | '.recent-del'): HTMLButtonElement =>
  [...document.querySelectorAll('.recent-list .recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === name)!.querySelector<HTMLButtonElement>(sel)!;
const menuItem = (start: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')].find((b) => b.textContent?.startsWith(start))!;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  await import('../../src/app/payload');
  await import('../../src/view/sample');
  await loadPanelInfo();
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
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
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(): void {}
      terminate(): void {}
    },
  );
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => `blob:${location.origin}/282` });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement): void {
    downloads.push(this.download);
  });
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement): void {
    if (this.type === 'file') pickers.push(this.closest('#app') ? 'app' : 'other');
  });
  browserFocus();
  fake.png.calls = 0;
  fake.png.waiting.length = 0;
  fake.parse.n = 0;
  fake.parse.gate = null;
  downloads.length = 0;
  pickers.length = 0;
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  fake.parse.gate = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreObjectUrls();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝: 가짜 시계·감시·스텁·임시 주소·오류 듣개를 되돌린다(ci-guard 19번 — 앱 시계는 setupFiles·useSimTimers가 비운다)
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreObjectUrls();
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});

describe('(가) 한 번만 할 일은 두 번·세 번 눌러도 한 번', () => {
  it('F1 파일 고르기 창: 제목 막대 「열기」·시작 화면 「파일 열기」·열기 칸·판단 띠 「파일 더하기」·정보 탭 「파일 더하기」를 두 번·세 번 누르면 고르기 창 하나', async () => {
    const app = makeApp();
    const bad: string[] = [];
    const once = (what: string, el: Element | null): void => {
      if (!el) return void bad.push(`${what} · 칸 없음(시험 틀)`);
      const before = pickers.length;
      press(el, 1);
      second(el);
      press(el, 3);
      const n = pickers.length - before;
      if (n !== 1) bad.push(`${what} · 두 번·세 번 누름에 고르기 창 ${n}번(한 번이어야)`);
    };
    once('P1 제목 막대 「열기」', q('.title-actions button[aria-label="열기"]'));
    once('P2 시작 화면 「파일 열기」', q('.dz-actions .tbtn.primary'));
    once('P2 열기 칸', q('.dropzone'));
    // 작업(두 파일)·다른 파일의 부프로그램: 판단 띠 「파일 더하기」 줄과 정보 탭 작업 파일 묶음
    expect(await app.openBuffer('p282.MPF', bytes(SIE), {}, undefined, [{ name: 'q282.MPF', bytes: bytes(SIE2) }])).toBe(true);
    once('P3 판단 띠 「파일 더하기」', document.querySelector('.notice-bar [data-notice="missing-program"] button.mb-btn:not(.icon)'));
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    expect(await until(() => [...document.querySelectorAll('.panel button.btn.small')].some((b) => b.textContent === '파일 더하기'))).toBe(true);
    once('P3 정보 탭 「파일 더하기」', [...document.querySelectorAll('.panel button.btn.small')].find((b) => b.textContent === '파일 더하기') ?? null);
    await tick();
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('F2·F3 예제 열기(제목 막대)·PNG 저장: 첫 누름이 다 끝난 뒤 온 둘째 click에도 해석 하나·내려받기 하나·저장 알림 하나', async () => {
    const app = makeApp();
    const bad: string[] = [];
    const sample = vi.spyOn(app, 'openSample');
    const titleSample = q('.title-actions button[aria-label="예제 열기"]');
    press(titleSample, 1);
    expect(await until(() => app.state().docName === NC_SAMPLE_NAME && idle(app))).toBe(true);
    second(titleSample);
    // 둘째 열기가 돌았으면 그 해석·덮개가 끝날 때까지(뒤 셈이 섞이지 않게)
    if (sample.mock.calls.length > 1) expect(await until(() => fake.parse.n > 1 && idle(app), 1500)).toBe(true);
    await tick();
    expect(await until(() => idle(app))).toBe(true);
    if (sample.mock.calls.length !== 1 || fake.parse.n !== 1) bad.push(`P4 예제 열기 두 번 누름 · 예제 열기 ${sample.mock.calls.length}번·해석 ${fake.parse.n}번(하나씩이어야)`);

    // PNG 저장: 작은 캔버스 — 그림이 둘째 누름 전에 끝난다(244차 깃발은 그리는 동안만 막는다)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const png = q('.toolbar button[aria-label="PNG 저장"]');
    png.focus();
    press(png, 1);
    await flush();
    for (const ok of fake.png.waiting.splice(0)) ok(new Blob(['png'], { type: 'image/png' }));
    await flush();
    second(png);
    press(png, 3);
    await flush();
    for (const ok of fake.png.waiting.splice(0)) ok(new Blob(['png'], { type: 'image/png' }));
    await flush();
    const saved = toasts().filter((t) => t === SAVED).length;
    vi.advanceTimersByTime(4000);
    vi.useRealTimers();
    if (fake.png.calls !== 1 || downloads.length !== 1) bad.push(`P5 PNG 저장 세 번 누름 · 그림 ${fake.png.calls}번·내려받기 ${downloads.length}개(하나씩이어야)`);
    if (saved !== 1) bad.push(`P5 · 저장 알림 ${saved}개`);
    if (focused() !== png) bad.push('P5 PNG 저장 · 초점이 버튼에 남지 않음');
    await tick();
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('F4 최근 문서 ✕ 두 번 누름: 지운 줄 자리에 올라온 다음 줄 ✕에 둘째 click이 닿아도 하나만 지우고 초점은 그 ✕', async () => {
    const b = memoryBackend();
    put(b, 'a.nc', 3);
    put(b, 'b.nc', 2);
    put(b, 'c.nc', 1);
    makeApp(b);
    expect(await until(() => rows().length === 3)).toBe(true);
    const del = rowButton('b.nc', '.recent-del');
    del.focus();
    press(del, 1);
    // 지우고 다시 그려 c.nc 줄이 b.nc 자리로(208차 — 초점도 그 ✕)
    expect(await until(() => rows().join() === 'a.nc,c.nc')).toBe(true);
    const next = rowButton('c.nc', '.recent-del');
    second(next);
    // 메모리 바탕의 지우기·다시 그리기는 마이크로태스크로 끝난다 — 시계 두 차례면 둘째 지우기도 그려진다
    await tick();
    await tick();
    const bad: string[] = [];
    if (rows().join() !== 'a.nc,c.nc' || b.entries.size !== 2) bad.push(`P6 최근 문서 ✕ 두 번 누름 · 남은 줄 [${rows().join(', ')}]·저장 ${b.entries.size}개(a.nc·c.nc 둘이어야 — 다음 줄까지 지움)`);
    if (rows().includes('c.nc') && focused() !== rowButton('c.nc', '.recent-del')) bad.push('P6 · 초점이 같은 자리 다음 줄 ✕가 아님');
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

describe('(마) 둘째 click이 닫히거나 지운 칸 뒤로 온 칸을 누르지 않는다', () => {
  it('F5 덮개: 최근 문서 「열기」의 둘째 click이 뜬 덮개 「취소」에 닿아도 읽기를 멈추지 않음, 「취소」의 둘째 click이 걷힌 덮개 밑 열기 칸에 닿아도 고르기 창 없음', async () => {
    const bad: string[] = [];
    const g1 = gated();
    put(g1.b, 'part.nc', 1);
    const app = makeApp(g1.b);
    expect(await until(() => rows().length === 1)).toBe(true);
    const release = g1.holdRead();
    press(rowButton('part.nc', '.recent-open'), 1);
    if (!app.state().busy) bad.push('P8 · 덮개가 뜨지 않음(시험 틀)');
    second(q('.busy-cancel'));
    release();
    expect(await until(() => app.state().docName === 'part.nc' && idle(app), 1500)).toBe(true);
    if (app.state().docName !== 'part.nc' || toasts().includes(STOPPED)) bad.push(`P8 최근 문서 「열기」 두 번 누름 · 문서 ${app.state().docName}·알림 [${toasts().join(' / ')}](둘째 click이 덮개 「취소」를 눌러 읽기를 멈춤)`);

    const g2 = gated();
    put(g2.b, 'part2.nc', 1);
    const fresh = makeApp(g2.b);
    expect(await until(() => rows().length === 1)).toBe(true);
    const release2 = g2.holdRead();
    // 덮개는 다른 길로(코드 누름 — detail 0) 띄우고, 사용자는 「취소」를 두 번 누른다
    rowButton('part2.nc', '.recent-open').click();
    if (!fresh.state().busy) bad.push('P9 · 덮개가 뜨지 않음(시험 틀)');
    const cancel = q('.busy-cancel');
    cancel.focus();
    const before = pickers.length;
    press(cancel, 1);
    const stopped = idle(fresh);
    second(q('.dropzone'));
    release2();
    await tick();
    await tick();
    if (!stopped) bad.push('P9 · 「취소」가 읽기를 멈추지 않음(시험 틀)');
    if (pickers.length !== before) bad.push(`P9 「취소」 두 번 누름 · 걷힌 덮개 밑 열기 칸이 고르기 창을 ${pickers.length - before}번 띄움`);
    if (toasts().filter((t) => t === STOPPED).length !== 1) bad.push(`P9 · 멈춤 알림 ${toasts().filter((t) => t === STOPPED).length}개(하나여야)`);
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('F6 알림 ✕·동작 뒤 그 자리로 내려온 알림, 판단 띠 ✕ 뒤 올라온 줄을 둘째 click이 닫지 않음', async () => {
    const app = makeApp();
    const bad: string[] = [];
    toast('282 첫 알림', 'info', 60_000);
    toast('282 둘째 알림', 'info', 60_000);
    const box = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.toast')];
    if (box().length !== 2) bad.push(`알림 ${box().length}개(시험 틀)`);
    // 아래 고정 상자: 마지막(아래) 알림을 닫으면 위 알림이 그 자리로
    press(box()[1]!.querySelector('.toast-x')!, 1);
    second(box()[0]!.querySelector('.toast-x')!);
    if (box().length !== 1) bad.push(`P10 알림 ✕ 두 번 누름 · 남은 알림 ${box().length}개(하나여야 — 내려온 알림까지 닫음)`);
    // 동작 버튼: 남은 알림을 코드로 닫고(detail 0) 새 둘 — 위 알림과 동작 알림(아래)
    for (const t of box()) t.querySelector<HTMLButtonElement>('.toast-x')!.click();
    let ran = 0;
    toast('282 셋째 알림', 'info', 60_000);
    toast('282 넷째 알림', 'info', 60_000, { label: '해 보기', run: () => void ran++ });
    if (box().length !== 2) bad.push(`알림 ${box().length}개(시험 틀)`);
    press(box().at(-1)!.querySelector('.toast-act')!, 1);
    const left = box()[0];
    if (left) second(left.querySelector('.toast-x')!);
    if (ran !== 1 || box().length !== 1) bad.push(`P10 알림 동작 두 번 누름 · 동작 ${ran}번·남은 알림 ${box().length}개(한 번·하나여야 — 내려온 알림까지 닫음)`);

    // 판단 띠: 작업(두 파일 — 「작업 파일」 줄)과 다른 파일의 부프로그램(「파일 더하기」 줄)
    expect(await app.openBuffer('p282.MPF', bytes(SIE), {}, undefined, [{ name: 'q282.MPF', bytes: bytes(SIE2) }])).toBe(true);
    const notes = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.notice-bar .notice')];
    const n0 = notes().length;
    if (n0 < 2) bad.push(`판단 띠 줄 ${n0}개(둘 넘어야 — 시험 틀)`);
    const x0 = notes()[0]?.querySelector<HTMLButtonElement>('button.mb-btn.icon');
    if (x0) {
      x0.focus();
      press(x0, 1);
      const x1 = notes()[0]?.querySelector<HTMLButtonElement>('button.mb-btn.icon');
      if (x1) second(x1);
      if (notes().length !== n0 - 1) bad.push(`P11 판단 띠 ✕ 두 번 누름 · 줄 ${n0} → ${notes().length}개(${n0 - 1}이어야 — 올라온 다음 줄까지 닫음)`);
    }
    await tick();
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('F7 메뉴 항목의 둘째 click이 닫힌 메뉴 밑 열기 칸을, 단축키 창 「닫기」의 둘째 click이 밑 제목 막대 메뉴 버튼을 누르지 않음 — 초점은 메뉴 버튼', async () => {
    makeApp();
    const bad: string[] = [];
    const menuBtn = q('.title-actions button.theme-btn');
    const theme0 = document.documentElement.dataset.theme;
    menuBtn.click();
    const before = pickers.length;
    press(menuItem('밝은 / 어두운 테마로 바꾸기'), 1);
    // 휴대폰 시작 화면: 설정 메뉴 밑은 시작 화면(열기 칸)
    second(q('.dropzone'));
    if (document.documentElement.dataset.theme === theme0) bad.push('P12 · 테마가 바뀌지 않음(시험 틀)');
    if (pickers.length !== before) bad.push(`P12 메뉴 항목 두 번 누름 · 닫힌 메뉴 밑 열기 칸이 고르기 창을 ${pickers.length - before}번 띄움`);
    if (focused() !== menuBtn) bad.push('P12 · 초점이 메뉴 버튼이 아님');

    menuBtn.click();
    menuItem('키보드 단축키').click();
    expect(await until(() => !!document.querySelector('.sc-close'))).toBe(true);
    press(q('.sc-close'), 1);
    if (document.querySelector('.sc-close')) bad.push('P13 · 단축키 창이 닫히지 않음(시험 틀)');
    // 휴대폰 전체 화면 창의 오른쪽 위 「닫기」 밑은 제목 막대 오른쪽(설정 메뉴 버튼)
    second(menuBtn);
    if (menuBtn.getAttribute('aria-expanded') !== 'false') bad.push('P13 단축키 창 「닫기」 두 번 누름 · 밑 제목 막대 메뉴가 열림');
    await tick();
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

describe('(다)(나) 켜고 끄기·진행 중 또 누름(지킴)', () => {
  it('T1~T4·P16 켜고 끄기를 두 번 누르면 제자리·aria-pressed·checked는 실제 상태; PNG는 그리는 동안 따로 누른 click도 하나, 예제를 여는 중 또 열면 둘째가 이기고 덮개가 걷힘', async () => {
    const app = makeApp();
    const bad: string[] = [];
    expect(await app.openBuffer('t282.nc', bytes(PROGRAM))).toBe(true);
    expect(await until(() => app.state().measureTools)).toBe(true);
    const v = (): InstanceType<typeof fake.FakeViewer> => fake.FakeViewer.last!;
    const toggles: [string, string, () => boolean][] = [
      ['T1 격자', '.toolbar [title="바닥 격자 (F7)"]', () => v().gridVisible],
      ['T1 뷰 큐브', '.toolbar [title="뷰 큐브 보이기"]', () => v().viewCubeVisible],
      ['T1 좌표축', '.toolbar [title="좌표축 보이기"]', () => v().axesVisible],
      ['T2 재생', '.toolbar button[aria-label="재생"]', () => app.state().playing],
      ['T3 측정', '.toolbar button[aria-label="측정"]', () => app.state().measuring],
      ['T4 패널', '.toolbar button[aria-label="패널"]', () => app.state().panelOpen],
    ];
    for (const [what, sel, on] of toggles) {
      const el = q(sel);
      const s0 = on();
      press(el, 1);
      const s1 = on();
      second(el);
      const s2 = on();
      if (s1 === s0 || s2 !== s0) bad.push(`${what} · 두 번 누름 상태 ${s0} → ${s1} → ${s2}(바뀌고 제자리여야)`);
      // 497차: 재생은 이름이 바뀌어 aria-pressed를 두지 않으므로(APG 토글 단추) 켬 모양 class on이 실제 상태와 같은지 본다
      const mark = what === 'T2 재생' ? String(el.classList.contains('on')) : el.getAttribute('aria-pressed');
      if (mark !== String(s2)) bad.push(`${what} · ${what === 'T2 재생' ? 'class on' : 'aria-pressed'} ${mark}·실제 ${s2}`);
    }
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('sim');
    const simBox = (): HTMLInputElement | undefined =>
      [...document.querySelectorAll<HTMLInputElement>('.panel input[type="checkbox"]')].find((c) => c.closest('label')?.textContent?.includes('소재 깎기'));
    expect(await until(() => !!simBox())).toBe(true);
    press(simBox()!, 1);
    const on1 = app.state().sim?.on;
    // 켜면 탭을 다시 그릴 수 있다 — 둘째 click은 그 자리의 (새) 상자에
    second(simBox()!);
    await tick();
    const box = simBox();
    if (on1 !== true || app.state().sim?.on !== false || box?.checked !== false) bad.push(`P16 깎기 탭 소재 깎기 · 두 번 누름 켬 ${on1} → ${app.state().sim?.on}·상자 ${box?.checked}(켬 뒤 끔·상자 같음이어야)`);

    // (나) PNG를 그리는 동안 따로 누른 click(detail 1 — 새 누름): 244차 깃발로 그림 하나
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const png = q('.toolbar button[aria-label="PNG 저장"]');
    press(png, 1);
    await flush();
    press(png, 1);
    await flush();
    const asked = fake.png.calls;
    for (const ok of fake.png.waiting.splice(0)) ok(new Blob(['png'], { type: 'image/png' }));
    await flush();
    vi.advanceTimersByTime(4000);
    vi.useRealTimers();
    if (asked !== 1 || downloads.length !== 1) bad.push(`(나) PNG 그리는 동안 또 누름 · 그림 ${asked}번·내려받기 ${downloads.length}개`);

    // (나) 예제를 여는 중(해석 문 닫음) 제목 막대로 또 열기(새 누름): 둘째가 이기고(245 차례) 문서 하나·덮개 걷힘
    const setDoc = vi.spyOn(app as unknown as { setDoc: (d: unknown) => void }, 'setDoc');
    let open!: () => void;
    fake.parse.gate = new Promise<void>((r) => (open = r));
    fake.parse.n = 0;
    const titleSample = q('.title-actions button[aria-label="예제 열기"]');
    press(titleSample, 1);
    expect(await until(() => fake.parse.n === 1)).toBe(true);
    press(titleSample, 1);
    expect(await until(() => fake.parse.n === 2)).toBe(true);
    fake.parse.gate = null;
    open();
    expect(await until(() => app.state().docName === NC_SAMPLE_NAME && idle(app))).toBe(true);
    await tick();
    if (fake.parse.n !== 2 || setDoc.mock.calls.length !== 1 || !idle(app)) bad.push(`(나) 예제 여는 중 또 열기 · 해석 ${fake.parse.n}·문서 올림 ${setDoc.mock.calls.length}·덮개 ${idle(app) ? '걷힘' : '남음'}(2·1·걷힘이어야)`);
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

describe('정적 글 — 연타 막기 한 곳', () => {
  it('dom.ts 문서 click 잡기 듣개 하나(guardClicks)와 oneShot() 부르는 곳(app.ts 8·dom.ts 2·notices.ts 1·shortcuts.ts 1·url-dialog.ts 1), 앱 src dblclick 듣개 0', () => {
    const bad: string[] = [];
    const calls = (f: string): number => read(`src/app/${f}`).split('oneShot();').length - 1;
    // G코드 사전 「재생」 openDemo도 openSample처럼 한 번만 할 일의 시작(7 → 8)
    // 유입 ④-1: 시작 화면 「주소로 열기」 openAddress(둘째 click이 막 뜬 상자 바깥 — 취소 — 을 누르지 않게 8 → 9)·url-dialog.ts 상자 닫기(단축키 창 닫기와 같은 꼴)
    // 유입 ④-2: 정보 탭 「공유용 HTML로 저장」 saveShareHtml(두 번 누름에 HTML이 둘 생기지 않게 — PNG 저장 꼴) 9 → 10
    // 646차: 누를 때 받는 조각을 여는 자리(dom.ts openLate) 1 → 2 — 「주소로 열기」 · 공유용 HTML · 단축키 창이 거기를 지난다. 예제 열기와 사전 예제는 한 길(openMade)로: app.ts 10 → 8
    const want: Record<string, number> = { 'app.ts': 8, 'dom.ts': 2, 'notices.ts': 1, 'shortcuts.ts': 1, 'url-dialog.ts': 1 };
    for (const [f, n] of Object.entries(want)) if (calls(f) !== n) bad.push(`${f} oneShot() ${calls(f)}곳(${n}곳이어야)`);
    const dom = read('src/app/dom.ts');
    if ((dom.match(/document\.addEventListener\(\s*'click'/g) ?? []).length !== 1) bad.push('dom.ts 문서 click 잡기 듣개가 하나가 아님');
    if (!/guardClicks\(\)/.test(read('src/app/app.ts'))) bad.push('app.ts가 guardClicks()를 부르지 않음');
    for (const f of ['app.ts', 'dom.ts', 'panel.ts', 'panel-info.ts', 'sim.ts', 'notices.ts', 'shortcuts.ts', 'url-dialog.ts', 'measure-lock.ts', 'measure-track.ts', 'viewer-ui.ts'])
      if (/['"]dblclick['"]/.test(read(`src/app/${f}`))) bad.push(`${f} dblclick 듣개`);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
