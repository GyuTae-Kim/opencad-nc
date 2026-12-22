// @vitest-environment jsdom
/**
 * 244차: 연타·재진입 견딤 — 오래 걸리는(await가 있는) 일을 시작하는 버튼·메뉴·끌어다 놓기를 빠르게 두 번 누르거나, 그 일이 끝나기 전에 같은 일·다른 일을 또 시작해도
 * (가) 잡히지 않은 예외·약속 거부가 없고 (나) 같은 일을 두 번 하지 않거나(막음 — 바쁨 깃발·덮개 inert·차례 번호) 둘째가 첫째를 바르게 대신하며(마지막 것이 이김) 결과가 둘 남거나 섞이지 않고
 * (다) 바쁨 표시·덮개가 남지 않고 (라) 초점이 갈 곳이 있다. 감사 표는 .runtime/r244/progress.md와 같은 번호(V·B·P).
 * - 고친 것(V7): PNG 저장을 그림을 만드는 사이 또 누르면(두 번 누름) 그림·내려받기·trackExport가 둘이었다 — 바쁨 깃발로 둘째를 받지 않는다(끝나면 — 실패 길도 — 다시 누를 수 있음).
 * - 지킴(실제 앱): 예제를 여는 사이 파일 놓기(V3), 예제 열기 두 번·여는 중 또 열기(V4), 깎기 켜는 사이 끄기(V5), 최근 문서 열기·지우기·모두 지우기 두 번(V10·V11·V9),
 *   목록을 그리는 사이 지우기(V1), 예제·최근 문서 열기 겹침(V4·V10), 다시 해석 중 설정 또 바꿈(V13), 취소 바로 뒤 다시 열기·취소 두 번(B2), 재생 두 번(P1).
 * 끝나는 때는 붙잡아 둔 약속으로 정한다(해석 요청 문·최근 문서 읽기·목록 읽기·toBlob — 239차 꼴). 뷰어 코어(WebGL)는 가짜, 해석은 진짜 해석 워커 몸통(가짜 Worker가 같은 스레드에서 —
 * 243차 꼴), 깎기 워커는 만든 것만 센다. 기다림은 마감 시간 안 조건으로(ci-guard 13번), 마이크로태스크 비우기만 고리(13번 예외). 가짜는 시험마다 처음 꼴로 돌린다.
 * 앱은 창(window)에 다는 듣기를 떼는 정리 함수가 없어(238차 남은 일) 앞 시험의 앱도 창 사건을 받는다 — 창에 사건을 보내는 시험(V3 끌어다 놓기)은 맨 앞에 두고,
 * 읽기 멈춤은 창 키(Esc — onKey가 같은 cancelLoad를 부름) 대신 덮개 「취소」 버튼으로 누른다.
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  /** 그림 저장 가짜: toBlob은 시험이 풀 때까지 붙잡아 둔다(큰 캔버스 그리기 — 끝나는 때를 시험이 정함) */
  const png = { calls: 0, waiting: [] as { ok: (b: Blob) => void; no: (e: Error) => void }[] };
  /** 앱이 부른 trackExport 형식들 */
  const exports: string[] = [];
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
    toBlob(_type?: unknown): Promise<Blob> {
      png.calls++;
      return new Promise<Blob>((ok, no) => png.waiting.push({ ok, no }));
    }
  }
  return { FakeViewer, png, exports };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('opencad-site-kit/analytics', async (importOriginal) => {
  const m = await importOriginal<typeof import('opencad-site-kit/analytics')>();
  return {
    ...m,
    trackExport: (f: Parameters<typeof m.trackExport>[0]): void => {
      fake.exports.push(String(f));
      m.trackExport(f);
    },
  };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore, recentId } from '../../src/app/recent';
import { NC_SAMPLE_NAME } from '../../src/view/sample';
import { browserFocus, focused } from './focus-rules';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
/** 블록 건너뛰기(/) 줄이 든 프로그램 — 설정 「/ 블록 건너뛰기」를 켜면 이동이 하나 준다 */
const BLOCK = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\n/G1 X10\nG1 X20 Y10\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const SAVED = '지금 화면을 PNG로 저장했습니다.';
const CLEARED = '최근 문서를 모두 지웠습니다.';
const STOPPED = '읽기를 멈췄습니다.';
const REREAD = '다시 읽었습니다.';

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(243차 꼴), 문을 닫아 두면 풀 때까지 기다린다 ─────────────────────────
const parseScope = {
  onmessage: null as ((ev: { data: unknown }) => void) | null,
  onmessageerror: null as unknown,
  to: null as FakeWorker | null,
  postMessage(msg: unknown): void {
    const w = this.to;
    if (w && !w.terminated) w.onmessage?.({ data: msg });
  },
};
/** 해석 요청 수와 문(null이면 바로 — 약속이면 풀릴 때까지 해석하지 않는다) */
const parse = { requests: 0, gate: null as Promise<void> | null };
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
  }
  postMessage(msg: unknown): void {
    if (this.opts.name !== 'opencad-nc-parse') return;
    parse.requests++;
    const go = (): void =>
      void setTimeout(() => {
        if (this.terminated) return;
        parseScope.to = this;
        try {
          parseScope.onmessage!({ data: msg });
        } catch (e) {
          this.onerror?.(new ErrorEvent('error', { message: `Uncaught ${(e as Error).name}: ${(e as Error).message}`, cancelable: true }));
        } finally {
          parseScope.to = null;
        }
      }, 0);
    if (parse.gate) void parse.gate.then(go);
    else go();
  }
  terminate(): void {
    this.terminated = true;
  }
}
/** 해석 문을 닫는다 — 돌려준 함수로 연다 */
function holdParse(): () => void {
  let open!: () => void;
  parse.gate = new Promise<void>((r) => (open = r));
  return () => {
    parse.gate = null;
    open();
  };
}
const simWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-sim');

// ───────────────────────── 최근 문서 바탕(메모리) — 다음 한 번의 목록·내용 읽기를 붙잡는다 ─────────────────────────
type Gate = 'list' | 'read';
function gated(): { b: MemoryBackend; hold: (k: Gate) => () => void } {
  const b = memoryBackend();
  const gates: Partial<Record<Gate, Promise<void>>> = {};
  const take = (k: Gate): Promise<void> | undefined => {
    const g = gates[k];
    delete gates[k];
    return g;
  };
  const list = b.list.bind(b);
  const read = b.read.bind(b);
  // 붙잡은 읽기는 부른 때의 내용을 돌려준다(IndexedDB 거래의 그때 꼴)
  b.list = async () => {
    const g = take('list');
    const r = await list();
    if (g) await g;
    return r;
  };
  b.read = async (id: string) => {
    const g = take('read');
    const r = await read(id);
    if (g) await g;
    return r;
  };
  return {
    b,
    hold: (k) => {
      let open!: () => void;
      gates[k] = new Promise<void>((r) => (open = r));
      return () => open();
    },
  };
}
function put(b: MemoryBackend, name: string, time: number, text = PROGRAM): void {
  const data = new TextEncoder().encode(text);
  const id = recentId(name, data.length);
  b.entries.set(id, { entry: { id, name, size: data.length, time }, data: new NodeBlob([data]) as unknown as Blob });
}

// ───────────────────────── 임시 주소·내려받기(그림 저장) ─────────────────────────
const URL_START = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
};
const urls = { made: 0, revoked: 0 };
function stubObjectUrls(): void {
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => `blob:${location.origin}/${++urls.made}` });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => void urls.revoked++ });
}
function restoreObjectUrls(): void {
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = URL_START[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
}
/** 내려받기 누름(a.click — jsdom은 이동을 하지 않으니 파일 이름만 적는다) */
const clicks: string[] = [];

// ───────────────────────── 앱과 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 새 문서를 화면에 올린 수(setDoc — 결과가 둘 올라가지 않음) */
let setDocs: { mock: { calls: unknown[] }; mockClear(): unknown };

function makeApp(b: MemoryBackend = memoryBackend()): NcViewerApp {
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
/** 시계 한 차례(처리 안 된 거부는 다음 시계 차례에 알려진다) */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
/** 마이크로태스크만 비운다(가짜 시계 동안 — ci-guard 13번 예외) */
async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}
const toasts = (kind: 'info' | 'error'): string[] => [...document.querySelectorAll(`.toast.${kind}`)].map((t) => t.firstChild?.textContent ?? '');
const closeToasts = (): void => {
  for (const x of [...document.querySelectorAll<HTMLButtonElement>('.toast .toast-x')]) x.click();
};
/** 덮개·바쁨이 남지 않음 */
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
const startSample = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.dz-actions .tbtn.outline')!;
const titleSample = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.title-actions button[aria-label="예제 열기"]')!;
const rows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
const rowButton = (name: string, sel: '.recent-open' | '.recent-del'): HTMLButtonElement =>
  [...document.querySelectorAll('.recent-list .recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === name)!.querySelector<HTMLButtonElement>(sel)!;
const canvasFocused = (app: NcViewerApp): boolean => !!app.viewer && focused() === app.viewer.canvas;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 맨 앞 시험이 코어를 처음 받느라 마감을 넘지 않게 코어 조각도)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/view/sample');
  vi.stubGlobal('self', parseScope);
  await import('../../src/worker/parse.worker');
  vi.unstubAllGlobals();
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
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  stubObjectUrls();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement): void {
    clicks.push(this.download);
  });
  browserFocus();
  setDocs = vi.spyOn(NcViewerApp.prototype as unknown as { setDoc: (d: unknown) => void }, 'setDoc');
  FakeWorker.made = [];
  parse.requests = 0;
  parse.gate = null;
  clicks.length = 0;
  urls.made = 0;
  urls.revoked = 0;
  fake.png.calls = 0;
  fake.png.waiting.length = 0;
  fake.exports.length = 0;
  uncaught.length = 0;
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
});
afterEach(() => {
  vi.useRealTimers();
  parse.gate = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreObjectUrls();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('244차 지킴(창 사건 — 앞 시험의 앱이 없을 때 맨 앞에)', () => {
  it('V3 예제를 여는 사이(덮개) 파일을 끌어다 놓음 → 놓은 파일이 이김(앞 결과 버림), 덮개는 끝에 걷히고 초점 3D 보기', async () => {
    const app = makeApp();
    const open = holdParse();
    startSample().click();
    expect(await until(() => app.state().busy)).toBe(true);
    const ev = new Event('drop', { cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files: [new NodeFile([PROGRAM], 'drop.nc') as unknown as File] } });
    window.dispatchEvent(ev);
    expect(await until(() => parse.requests === 2)).toBe(true);
    const busy = app.state().busy;
    open();
    expect(await until(() => app.state().docName === 'drop.nc' && idle(app))).toBe(true);
    await tick();
    expect([busy, setDocs.mock.calls.length, canvasFocused(app), uncaught]).toEqual([true, 1, true, []]);
  });
});

describe('244차 고친 것(V7): PNG 저장을 그림을 만드는 사이 또 눌러도 한 번만 저장한다', () => {
  it('V7 막대 버튼 두 번 → toBlob·내려받기·trackExport 하나, 끝나면(성공·실패) 다시 누를 수 있고 초점은 버튼 그대로; 메뉴 항목은 누르면 메뉴가 닫힌다', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    expect(await until(() => idle(app))).toBe(true);
    closeToasts();
    // 성공 길의 4초 뒤 임시 주소 거두기·알림 닫기는 가짜 시계로(시험 뒤에 돌지 않게)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const btn = document.querySelector<HTMLButtonElement>('.toolbar button[aria-label="PNG 저장"]')!;
    btn.focus();
    btn.click();
    btn.click();
    await flush();
    const asked = fake.png.calls;
    for (const w of fake.png.waiting.splice(0)) w.ok(new Blob(['png'], { type: 'image/png' }));
    await flush();
    const first = [asked, [...clicks], [...fake.exports], toasts('info').filter((t) => t === SAVED).length, btn.disabled, focused() === btn];
    vi.advanceTimersByTime(4000);
    expect(first).toEqual([1, ['opencad-sample.png'], ['png'], 1, false, true]);
    expect([urls.made, urls.revoked]).toEqual([1, 1]);
    // 실패 길(코어 거절 — 문맥 잃음)에서도 깃발을 푼다: 실패 글 뒤 다시 누르면 저장
    btn.click();
    await flush();
    for (const w of fake.png.waiting.splice(0)) w.no(new Error('3D 보기 문맥이 없어 그림을 만들 수 없습니다'));
    await flush();
    expect(toasts('error')).toEqual(['그림을 저장하지 못했습니다: 3D 보기 문맥이 없어 그림을 만들 수 없습니다']);
    btn.click();
    await flush();
    for (const w of fake.png.waiting.splice(0)) w.ok(new Blob(['png'], { type: 'image/png' }));
    await flush();
    expect([fake.png.calls, clicks.length, fake.exports.length]).toEqual([3, 2, 2]);
    // 좁은 화면 「보기 설정」 메뉴의 PNG 저장: 누르면 메뉴가 닫혀(두 번 누름의 둘째가 항목에 닿지 않음) 저장 하나
    document.querySelector<HTMLButtonElement>('.toolbar button[aria-label="보기 설정"]')!.click();
    const item = [...document.querySelectorAll<HTMLButtonElement>('.toolbar [role="menuitem"]')].find((b) => b.textContent === 'PNG 저장')!;
    item.click();
    await flush();
    expect([item.closest<HTMLElement>('[role="menu"]')!.hidden, fake.png.calls]).toEqual([true, 4]);
    for (const w of fake.png.waiting.splice(0)) w.ok(new Blob(['png'], { type: 'image/png' }));
    await flush();
    vi.advanceTimersByTime(4000);
    vi.useRealTimers();
    await tick();
    expect([clicks.length, urls.made, urls.revoked, uncaught]).toEqual([3, 3, 3, []]);
  });
});

describe('244차 지킴(실제 앱): 같은 일 두 번·끝나기 전 다른 일', () => {
  it('V4 예제 열기 두 번(받는 사이) → 해석 하나·문서 하나; 여는 중(덮개) 제목 막대로 또 → 둘째가 이김, 시작 화면 버튼은 덮개 동안 inert', async () => {
    const app = makeApp();
    startSample().click();
    startSample().click();
    expect(await until(() => app.state().docName === NC_SAMPLE_NAME && idle(app))).toBe(true);
    await tick();
    expect([parse.requests, setDocs.mock.calls.length, canvasFocused(app), uncaught]).toEqual([1, 1, true, []]);

    const fresh = makeApp();
    setDocs.mockClear();
    parse.requests = 0;
    const open = holdParse();
    startSample().click();
    expect(await until(() => fresh.state().busy)).toBe(true);
    // 덮개 동안 작업 영역(시작 화면)은 inert — 브라우저는 시작 화면 버튼의 둘째 누름을 받지 않는다. 제목 막대는 덮개 밖
    const blocked = [!!startSample().closest('[inert]'), !!titleSample().closest('[inert]')];
    titleSample().click();
    expect(await until(() => parse.requests === 2)).toBe(true);
    open();
    expect(await until(() => fresh.state().docName === NC_SAMPLE_NAME && idle(fresh))).toBe(true);
    await tick();
    expect([blocked, setDocs.mock.calls.length, canvasFocused(fresh), uncaught]).toEqual([[true, false], 1, true, []]);
  });

  it('V5 깎기: 켜는 사이 끄기(받기 전 두 번 토글) → 끔·워커 끝냄; 켜기 두 번 → 켬 하나·워커 하나', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    await Promise.all([app.setSim(), app.setSim()]);
    const off = [app.state().sim?.on, app.state().sim?.computing, simWorkers().length, simWorkers()[0]?.terminated];
    await Promise.all([app.setSim(true), app.setSim(true)]);
    const on = [app.state().sim?.on, simWorkers().length, simWorkers()[1]?.terminated];
    const checks = [...document.querySelectorAll('[role="menuitemcheckbox"]')].filter((b) => b.textContent === '소재 깎기').map((b) => b.getAttribute('aria-checked'));
    await tick();
    expect([off, on, checks, idle(app), uncaught]).toEqual([[false, false, 1, true], [true, 2, false], ['true', 'true'], true, []]);
  });

  it('V10 최근 문서 열기 두 번 → 첫 누름에 덮개가 목록을 inert로, 코드로 둘째가 와도 하나만 열림·줄 하나·덮개 없음·초점 3D 보기', async () => {
    const { b, hold } = gated();
    put(b, 'part.nc', 1);
    const app = makeApp(b);
    expect(await until(() => rows().length === 1)).toBe(true);
    const open = rowButton('part.nc', '.recent-open');
    open.focus();
    const release = hold('read');
    open.click();
    const inert = !!open.closest('[inert]');
    open.click();
    expect(await until(() => app.state().docName === 'part.nc' && idle(app))).toBe(true);
    release();
    await tick();
    expect(await until(() => rows().length === 1)).toBe(true);
    await tick();
    expect([inert, app.state().docName, setDocs.mock.calls.length, rows(), idle(app), canvasFocused(app), uncaught]).toEqual([true, 'part.nc', 1, ['part.nc'], true, true, []]);
  });

  it('V11 최근 문서 ✕ 두 번 → 그 줄만 지워짐(줄 두 벌·오류 알림 없음), 초점은 같은 자리 다음 줄 ✕', async () => {
    const { b } = gated();
    put(b, 'a.nc', 3);
    put(b, 'b.nc', 2);
    put(b, 'c.nc', 1);
    makeApp(b);
    expect(await until(() => rows().length === 3)).toBe(true);
    const del = rowButton('b.nc', '.recent-del');
    del.focus();
    del.click();
    del.click();
    expect(await until(() => rows().join() === 'a.nc,c.nc')).toBe(true);
    await tick();
    await tick();
    expect([rows(), b.entries.size, toasts('error'), focused() === rowButton('c.nc', '.recent-del'), uncaught]).toEqual([['a.nc', 'c.nc'], 2, [], true, []]);
  });

  it('V9 모두 지우기 두 번 → 비움(멱등)·목록 숨김·안내 하나·오류 0·초점 열기 칸', async () => {
    const { b } = gated();
    put(b, 'a.nc', 2);
    put(b, 'b.nc', 1);
    makeApp(b);
    expect(await until(() => rows().length === 2)).toBe(true);
    const clear = document.querySelector<HTMLButtonElement>('.recent-clear')!;
    clear.focus();
    clear.click();
    clear.click();
    expect(await until(() => !!document.querySelector<HTMLElement>('.recent')!.hidden)).toBe(true);
    await tick();
    await tick();
    expect([b.entries.size, rows(), toasts('info').filter((t) => t === CLEARED).length, toasts('error'), focused() === document.querySelector('.dropzone'), uncaught]).toEqual([
      0,
      [],
      1,
      [],
      true,
      [],
    ]);
  });

  it('V1 목록을 그리는 사이(읽기를 붙잡음) 한 줄을 지움 → 늦게 끝난 앞 그리기(지우기 전 내용)는 버려 지운 줄이 다시 나오지 않고 줄 두 벌 없음', async () => {
    const { b, hold } = gated();
    put(b, 'a.nc', 2);
    put(b, 'b.nc', 1);
    makeApp(b);
    expect(await until(() => rows().length === 2)).toBe(true);
    const release = hold('list');
    // 언어 바꿈이 목록을 다시 그린다(시각 글 — app.ts languagechange)
    document.getElementById('app')!.dispatchEvent(new CustomEvent('languagechange', { detail: 'ko' }));
    rowButton('a.nc', '.recent-del').click();
    expect(await until(() => rows().join() === 'b.nc')).toBe(true);
    release();
    await tick();
    await tick();
    expect([rows(), toasts('error'), uncaught]).toEqual([['b.nc'], [], []]);
  });

  it('V4·V10 예제를 받는 사이 최근 문서 열기 → 최근 문서(마지막)가 이김; 최근 문서를 읽는 사이(덮개) 제목 막대 예제 열기 → 예제(마지막)가 이기고 늦게 끝난 읽기는 버림', async () => {
    const { b, hold } = gated();
    put(b, 'part.nc', 1);
    const app = makeApp(b);
    expect(await until(() => rows().length === 1)).toBe(true);
    startSample().click();
    rowButton('part.nc', '.recent-open').click();
    expect(await until(() => app.state().docName === 'part.nc' && idle(app))).toBe(true);
    await tick();
    expect([parse.requests, setDocs.mock.calls.length, uncaught]).toEqual([1, 1, []]);

    const again = makeApp(b);
    setDocs.mockClear();
    expect(await until(() => rows().length === 1)).toBe(true);
    const release = hold('read');
    rowButton('part.nc', '.recent-open').click();
    expect(again.state().busy).toBe(true);
    titleSample().click();
    expect(await until(() => again.state().docName === NC_SAMPLE_NAME && idle(again))).toBe(true);
    release();
    await tick();
    await tick();
    expect([again.state().docName, setDocs.mock.calls.length, idle(again), canvasFocused(again), uncaught]).toEqual([NC_SAMPLE_NAME, 1, true, true, []]);
  });

  it('V13 다시 해석 중 설정을 또 바꿈 → 둘째가 이김(마지막 설정으로 그림), 다시 읽음 알림 하나·덮개 없음', async () => {
    const app = makeApp();
    expect(await app.openBuffer('blk.nc', bytes(BLOCK))).toBe(true);
    const full = app.state().moves;
    const open = holdParse();
    parse.requests = 0;
    app.setSettings({ ...app.settings, rapidFeedMm: 1000 });
    expect(app.state().busy).toBe(true);
    app.setSettings({ ...app.settings, blockDelete: true });
    expect(await until(() => parse.requests === 2)).toBe(true);
    open();
    expect(await until(() => idle(app) && toasts('info').some((t) => t.endsWith(REREAD)))).toBe(true);
    await tick();
    expect([app.state().moves < full, app.settings.blockDelete, app.settings.rapidFeedMm, toasts('info').filter((t) => t.endsWith(REREAD)).length, toasts('error'), uncaught]).toEqual([
      true,
      true,
      1000,
      1,
      [],
      [],
    ]);
  });

  it('B2 최근 문서를 읽는 사이 「취소」 → 멈춤, 바로 다시 열기 → 열리고 늦게 끝난 앞 읽기는 버림; 멈춘 뒤 또 멈추기는 거절(깃발)', async () => {
    const { b, hold } = gated();
    put(b, 'part.nc', 1);
    const app = makeApp(b);
    expect(await until(() => rows().length === 1)).toBe(true);
    const release = hold('read');
    const open = rowButton('part.nc', '.recent-open');
    open.focus();
    open.click();
    expect(app.state().busy).toBe(true);
    document.querySelector<HTMLButtonElement>('.busy-cancel')!.click();
    const stopped = [idle(app), window.opencadApp!.cancel(), toasts('info').filter((t) => t === STOPPED).length, focused() === open];
    open.click();
    expect(await until(() => app.state().docName === 'part.nc' && idle(app))).toBe(true);
    release();
    await tick();
    await tick();
    expect([stopped, app.state().docName, setDocs.mock.calls.length, toasts('info').filter((t) => t === STOPPED).length, idle(app), canvasFocused(app), uncaught]).toEqual([
      [true, false, 1, true],
      'part.nc',
      1,
      // 560차: 문서가 열리면 앞 「읽기를 멈췄습니다.」는 걷힌다(전에는 1 — 제 시간까지 남음)
      0,
      true,
      true,
      [],
    ]);
  });

  it('P1 재생 버튼 두 번 → 재생·멈춤(동기 토글 — 239차 R5 근거), 잡히지 않은 오류 없음', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    const play = document.querySelector<HTMLButtonElement>('.toolbar button[aria-label="재생"]')!;
    play.click();
    const playing = app.state().playing;
    play.click();
    await tick();
    expect([playing, app.state().playing, uncaught]).toEqual([true, false, []]);
  });
});
