// @vitest-environment jsdom
/**
 * 279차: 키를 누르고 있기(자동 반복) 견딤 — 운영 체제는 약 0.5초 뒤부터 초당 약 30번 keydown을 repeat: true로 거듭 보내고, 뗄 때 keyup 한 번.
 * 감사 표는 .runtime/r279/progress.md 표 A와 같은 번호(K 듣개·키, F 고침). 키마다 초점 칸에 keydown 한 번 + 33 ms마다 repeat 30번(1초) + keyup을 보낸다
 * (브라우저 꼴 흉내 — 앱이 막지 않은 keydown마다 버튼의 Enter는 누름, 범위 막대·고르기 칸의 화살표는 값 한 칸).
 * - (가) 켜고 끄는 일·한 번만 하는 일은 한 번: 판단 띠 「파일 더하기」(고르기 창)·「여기까지 그리기」(이동 없는 줄 — 알림)의 Enter 되풀이(F1 고침),
 *   F7·Space·Ctrl+O·도구 막대 격자 Enter(256차 지킴). 소스 글: 키 고르기의 일 종류(keys.ts KeyAction)는 모두 되풀이 막음·이어서 할 일·코어 몫 가운데 한 곳(표 KINDS).
 * - (나) 이어서 할 일(← → 한 이동·↑ ↓ 줄·Ctrl+G·찾기 칸 Enter·걸음 버튼 Enter·판재 ← →·재생 막대·따라가기 막대·손잡이 화살표)은 걸음마다 그대로 하되
 *   알림 칸 글은 칸마다 1초 창에 둘(처음·끝)까지(276차 기준 — F2 고침), 저장소 쓰기는 둘까지(F3 고침), 깎기 워커 목표·3D 보기 그리기 요청은 keydown마다 하나 넘지 않고
 *   장면 다시 올리기·워커 새 계산 0(지킴 — 그리기는 코어가, 계산은 워커가 프레임·차례로 묶는다).
 * - (다) 누른 채 창을 떠나면(blur — keyup 없음) 누르고 있기 상태가 남지 않는다: 다음 고르기는 곧바로 알림 칸에, 미룬 저장은 마지막 크기로, 측정 Shift는 풂.
 * - (라) 글 칸·고르기 칸에서 누르고 있는 키는 앱 단축키로 새지 않는다(재생·걸음·격자·3D 보기 키 0, 막지 않음), 조합 중 Enter 되풀이는 찾기로 가지 않는다.
 * - (마) 앱이 받은 되풀이 keydown은 모두 막고, 앱이 받지 않는 키(코드 목록 PageDown·범위 막대·고르기 칸 화살표)는 막지 않고 앱 일 0.
 * 뷰어 코어는 가짜(부른 함수를 센다), 해석은 워커와 같은 길(parseForView), 깎기 워커는 계산하지 않는 가짜(보낸 글을 센다), rAF는 손으로 돌리고 시간은 가짜 시계(13번),
 * 앱이 창에 단 듣개는 시험마다 뗀다(앞 시험의 앱이 키를 함께 받지 않게 — 254차 꼴), 깎기 탭 시계는 useSimTimers(18번),
 * 관찰자·저장소 감시·가짜 시계·스텁은 시험마다와 파일 끝에 되돌린다(19번).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
    /** 앱이 부른 뷰어 함수(이름 → 수) — 그리기 요청 셈 */
    static calls = new Map<string, number>();
    static count(name: string): void {
      FakeViewer.calls.set(name, (FakeViewer.calls.get(name) ?? 0) + 1);
    }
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
      // 앱이 부르는 나머지(setScene·setMarker·highlight…)는 세기만 한다
      return new Proxy(this, {
        get: (t, p, r) => {
          if (p in t) return Reflect.get(t, p, r);
          return typeof p === 'string'
            ? () => {
                FakeViewer.count(p);
                return null;
              }
            : undefined;
        },
      });
    }
    setGridVisible(on: boolean): void {
      FakeViewer.count('setGridVisible');
      this.gridVisible = on;
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    handleKey(): boolean {
      FakeViewer.count('handleKey');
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
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
/** 이동 예순이 넘는 G-code(줄 2 = 이동 없는 줄 — 「여기까지 그리기」 알림) */
const PROG = ['%', 'O0279', 'G21 G90 G17', 'T1 M6', 'G0 X0 Y0 Z5', 'G1 Z-1 F300', ...Array.from({ length: 60 }, (_, i) => `G1 X${(i + 1) * 2} Y${i % 2 ? 5 : 0}`), 'G0 Z5', 'M30', '%', ''].join('\n');
/** Siemens: 다른 파일의 부프로그램(L9001 — 판단 띠 「파일 더하기」 줄, 208차 시험과 같은 예제) */
const SIE = ['; PART 1', 'G71 G17 G90', 'T="FLAT_D6" D1', 'M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F200', 'G1 X20', 'G1 Y20', 'L9001', 'M30', ''].join('\n');
/** 수직 구멍 12개 판(가공 하나씩 따라가기 12걸음 — 276차 시험과 같은 꼴) */
const MPR12 = [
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
  ...Array.from({ length: 12 }, (_, i) => `<102 \\BohrVert\\\nXA="${40 + i * 45}"\nYA="100"\nTI="10"\nDU="8"\n`),
].join('\n');
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 한 번 누름의 keydown 수(첫 누름 + 되풀이 30) */
const KEYDOWNS = 31;
/** 3D 보기를 다시 그리게 하는 코어 함수(keydown마다 하나 넘으면 어김, 장면 다시 올리기는 0) */
const DRAW = ['setDrawLimitBySegmentId', 'setMarker', 'setHighlightSegments', 'highlight', 'setMeasureSnapLimit', 'fit', 'setView', 'setScene'];

// ───────────────────────── 깎기 워커(계산하지 않음 — 보낸 글 종류를 센다) ─────────────────────────
class FakeWorker {
  static posts = new Map<string, number>();
  onmessage: unknown = null;
  onerror: unknown = null;
  postMessage(msg: { type: string }): void {
    FakeWorker.posts.set(msg.type, (FakeWorker.posts.get(msg.type) ?? 0) + 1);
  }
  terminate(): void {}
}

// ───────────────────────── 저장소 쓰기 감시 ─────────────────────────
const setItem = Storage.prototype.setItem;
const sets: string[] = [];
function watchStorage(): void {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string): void {
    sets.push(`${k}=${v}`);
    setItem.call(this, k, v);
  });
}

// ───────────────────────── 손으로 돌리는 rAF·걸음 ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function frame(): void {
  const now = [...frames.values()];
  frames.clear();
  for (const cb of now) cb(performance.now());
}
/** 조건을 마감 시간까지 기다린다(ci-guard 13번 — 진짜 시계에서만 부른다) */
async function until(ok: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다린 조건이 마감 안에 맞지 않음');
    await new Promise((r) => setTimeout(r, 5));
  }
}

// ───────────────────────── 알림 칸 듣기(276차 시험 꼴) ─────────────────────────
const LIVE = '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]';
const HIDDEN = '[hidden], [aria-hidden="true"], [inert]';
const quiet = (el: Element, region: Element): boolean => el.matches(HIDDEN) || (el !== region && el.getAttribute('aria-live') === 'off');
function heardText(n: Node, region: Element): string {
  if (!region.isConnected || !region.contains(n) || region.closest(HIDDEN)) return '';
  for (let el = n.parentElement; el && el !== region; el = el.parentElement) if (quiet(el, region)) return '';
  const walk = (m: Node): string => (m instanceof Element ? (quiet(m, region) ? '' : [...m.childNodes].map(walk).join('')) : m.nodeType === Node.TEXT_NODE ? (m.nodeValue ?? '') : '');
  return walk(n).trim();
}
interface Ear {
  name: string;
  region: Element;
  mo: MutationObserver;
  buf: MutationRecord[];
  heard: { t: number; text: string }[];
}
const ears: Ear[] = [];
function listen(): void {
  stopListening();
  for (const region of document.querySelectorAll(LIVE)) {
    if (region.parentElement?.closest(LIVE)) continue;
    const buf: MutationRecord[] = [];
    const mo = new MutationObserver((rs) => void buf.push(...rs));
    mo.observe(region, { childList: true, subtree: true, characterData: true });
    ears.push({ name: region.className || region.tagName.toLowerCase(), region, mo, buf, heard: [] });
  }
}
function stopListening(): void {
  for (const e of ears) e.mo.disconnect();
  ears.length = 0;
}
function hear(): void {
  for (const e of ears) {
    e.buf.push(...e.mo.takeRecords());
    const texts = e.buf
      .flatMap((r) => (r.type === 'characterData' ? [r.target] : [...r.addedNodes]))
      .map((n) => heardText(n, e.region))
      .filter(Boolean);
    e.buf.length = 0;
    if (texts.length) e.heard.push({ t: performance.now(), text: texts.join(' | ') });
  }
}
async function step(ms = 16): Promise<void> {
  frame();
  await vi.advanceTimersByTimeAsync(ms);
  hear();
}
/** 미룬 것이 다 돌도록(1.4초) */
async function rest(): Promise<void> {
  for (let i = 0; i < 90; i++) await step();
}
const fakeTime = (): void => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
/** 칸마다 1초 창에 들린 바뀜이 둘(처음·끝)을 넘으면 「장면 · 칸 n번/1초 (앞 글 …)」 */
function floods(scene: string): string[] {
  const out: string[] = [];
  for (const e of ears) {
    const ts = e.heard.map((h) => h.t);
    const most = Math.max(0, ...ts.map((t) => ts.filter((u) => u >= t && u < t + 1000).length));
    if (most > 2) out.push(`${scene} · 알림 칸 ${e.name} ${most}번/1초 (${e.heard.slice(0, 2).map((h) => h.text).join(' / ')} …)`);
  }
  return out;
}

// ───────────────────────── 키 누르고 있기 ─────────────────────────
const focused = (): Element => document.activeElement ?? document.body;
const toBody = (): void => (document.activeElement as HTMLElement | null)?.blur?.();
/** 브라우저 기본 동작 흉내: 버튼의 Enter = 누름 */
const pressDefault = (t: Element): void => {
  if (t instanceof HTMLButtonElement) t.click();
};
/** 범위 막대 화살표 = 값 한 칸(dir) + input */
const rangeDefault =
  (dir: number) =>
  (t: Element): void => {
    if (!(t instanceof HTMLInputElement) || t.type !== 'range') return;
    t.value = String(Number(t.value) + dir * (Number(t.step) || 1));
    t.dispatchEvent(new Event('input', { bubbles: true }));
  };
/** 고르기 칸 ↓ = 다음 항목 + change(닫힌 고르기 칸 — 윈도·리눅스 크롬 꼴) */
const selectDefault = (t: Element): void => {
  if (!(t instanceof HTMLSelectElement) || t.selectedIndex >= t.options.length - 1) return;
  t.selectedIndex++;
  t.dispatchEvent(new Event('change', { bubbles: true }));
};
/**
 * 키 하나를 누르고 있기: 초점 칸에 첫 keydown + 33 ms마다 repeat n번 + 끝(keyup 또는 창 blur). 막지 않은 keydown마다 기본 동작 흉내(dflt).
 * 되풀이는 그때 초점 칸에 간다(앞 누름이 초점을 옮기면 새 칸 — 실제 자판 꼴). keydown마다 막았는지를 돌려준다
 */
async function hold(init: KeyboardEventInit, dflt?: (t: Element) => void, n = KEYDOWNS - 1, end: 'keyup' | 'blur' = 'keyup'): Promise<boolean[]> {
  const prevented: boolean[] = [];
  for (let i = 0; i <= n; i++) {
    const t = focused();
    const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init, repeat: i > 0 });
    t.dispatchEvent(ev);
    prevented.push(ev.defaultPrevented);
    if (!ev.defaultPrevented) dflt?.(t);
    await step(33);
  }
  if (end === 'blur') window.dispatchEvent(new Event('blur'));
  else focused().dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, ...init }));
  await step();
  return prevented;
}
interface Took {
  prevented: boolean[];
  floods: string[];
  sets: string[];
  posts: Map<string, number>;
  calls: Map<string, number>;
}
/** 셈을 비우고 들은 뒤 누르고 있기 → 미룬 것까지 */
async function took(scene: string, init: KeyboardEventInit, dflt?: (t: Element) => void): Promise<Took> {
  fake.FakeViewer.calls.clear();
  FakeWorker.posts.clear();
  sets.length = 0;
  listen();
  const prevented = await hold(init, dflt);
  await rest();
  return { prevented, floods: floods(scene), sets: [...sets], posts: new Map(FakeWorker.posts), calls: new Map(fake.FakeViewer.calls) };
}
/** (나) 무거운 일 셈: 알림 칸 1초 창 둘 넘음·저장소 쓰기 둘 넘음·워커 새 계산·워커 목표나 그리기 요청이 keydown 수 넘음·장면 다시 올리기 */
function heavy(scene: string, t: Took): string[] {
  const out = [...t.floods];
  if (t.sets.length > 2) out.push(`${scene} · 저장소 쓰기 ${t.sets.length}번 (${t.sets.slice(0, 2).join(', ')} …)`);
  for (const [k, n] of t.posts) if (k === 'init' || n > KEYDOWNS) out.push(`${scene} · 깎기 워커 ${k} ${n}번`);
  for (const [k, n] of t.calls) if (DRAW.includes(k) && (k === 'setScene' ? n > 0 : n > KEYDOWNS)) out.push(`${scene} · 3D 보기 ${k} ${n}번(keydown ${KEYDOWNS}번)`);
  return out;
}
const allOf = (a: boolean[], v: boolean): boolean => a.length === KEYDOWNS && a.every((x) => x === v);

// ───────────────────────── 앱 ─────────────────────────
/** 앱이 창에 단 듣개(시험 끝에 뗀다) */
const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
function makeApp(): { app: NcViewerApp; root: HTMLElement } {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const add = window.addEventListener.bind(window) as (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
  const record = (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions): void => {
    if (fn) added.push([type, fn, opts]);
    add(type, fn, opts);
  };
  if (!vi.isMockFunction(window.addEventListener)) vi.spyOn(window, 'addEventListener').mockImplementation(record as unknown as typeof window.addEventListener);
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) }), root };
}
/** 숨은 파일 칸 누름(고르기 창 부름)을 센다 */
function fileClicks(root: HTMLElement): unknown[] {
  const files: unknown[] = [];
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement): void {
    if (this.type === 'file' && root.contains(this)) files.push(1);
  });
  return files;
}
/** G-code 문서를 열고 패널 코드 탭·깎기(가짜 워커)까지 — 진짜 시계 */
async function openProg(sim: boolean): Promise<{ app: NcViewerApp; root: HTMLElement }> {
  const r = makeApp();
  expect(await r.app.openBuffer('k279.nc', bytes(PROG))).toBe(true);
  if (sim) await r.app.setSim(true);
  r.app.togglePanel(true);
  window.opencadApp!.setPanelTab('code');
  return r;
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/shortcuts');
  await import('../../src/app/payload');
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('Worker', FakeWorker);
  frames.clear();
  fake.FakeViewer.calls.clear();
  FakeWorker.posts.clear();
  sets.length = 0;
  uncaught.length = 0;
  localStorage.clear();
  watchStorage();
});
afterEach(() => {
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  stopListening();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  frames.clear();
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});
afterAll(() => {
  // 파일 끝: 관찰자·저장소 감시·가짜 시계·스텁·오류 듣개를 되돌린다(ci-guard 19번 — 앱 시계는 setupFiles·useSimTimers가 비운다)
  stopListening();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  frames.clear();
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});

describe('(가) 켜고 끄는 일·한 번만 하는 일은 누르고 있어도 한 번', () => {
  it('K1·K2·K4(지킴) F7·Space·Ctrl+O, B1(지킴) 도구 막대 격자 Enter, F1(고침) 「여기까지 그리기」·판단 띠 「파일 더하기」 Enter — 실행 수 하나, 되풀이는 막기만', async () => {
    const { app, root } = await openProg(false);
    const r2 = { files: fileClicks(root) };
    const play = vi.spyOn(app, 'togglePlay');
    const draw = vi.spyOn(app, 'drawToLine');
    fakeTime();
    const bad: string[] = [];
    const once = (what: string, n: number, prevented: boolean[], wantPrevented: boolean | null): void => {
      if (n !== 1) bad.push(`${what} · 실행 ${n}번(한 번이어야)`);
      if (wantPrevented !== null && !prevented.slice(1).every((x) => x === wantPrevented)) bad.push(`${what} · 되풀이 막음 ${prevented.slice(1).filter(Boolean).length}/${KEYDOWNS - 1}`);
    };
    const grids = (): number => fake.FakeViewer.calls.get('setGridVisible') ?? 0;

    toBody();
    let p = await hold({ key: 'F7' });
    once('K1 F7 격자', grids(), p, true);
    fake.FakeViewer.calls.clear();
    toBody();
    p = await hold({ key: ' ', code: 'Space' });
    once('K2 Space 재생/멈춤', play.mock.calls.length, p, true);
    app.stopPlay();
    toBody();
    p = await hold({ key: 'o', code: 'KeyO', ctrlKey: true });
    once('K4 Ctrl+O 고르기 창', r2.files.length, p, true);

    // 도구 막대 격자(aria-pressed)를 Enter로 누르고 있기 — 256차 F2
    fake.FakeViewer.calls.clear();
    root.querySelector<HTMLButtonElement>('.toolbar [title="바닥 격자 (F7)"]')!.focus();
    p = await hold({ key: 'Enter' }, pressDefault);
    once('B1 도구 막대 격자 Enter', grids(), p, true);

    // 「여기까지 그리기」: 이동 없는 줄(줄 3 — G21 G90 G17)을 고르고 Enter를 누르고 있기 — 걸음 버튼이 아닌 한 번 하는 버튼
    window.opencadApp!.selectLine(2);
    await step();
    const toHere = root.querySelector<HTMLButtonElement>('.panel .play [aria-label="여기까지 그리기"]');
    expect([toHere !== null, toHere?.disabled], '여기까지 그리기 버튼').toEqual([true, false]);
    toHere!.focus();
    const t = await took('「여기까지 그리기」 Enter', { key: 'Enter' }, pressDefault);
    once('F1 「여기까지 그리기」 Enter', draw.mock.calls.length, t.prevented, null);
    bad.push(...t.floods);

    // 판단 띠 「파일 더하기」(Siemens 다른 파일의 부프로그램): Enter를 누르고 있으면 고르기 창을 거듭 불렀다
    vi.useRealTimers();
    expect(await app.openBuffer('k279.MPF', bytes(SIE))).toBe(true);
    await until(() => !!root.querySelector('.notice-bar [data-notice="missing-program"] button.mb-btn:not(.icon)'));
    fakeTime();
    const add = root.querySelector<HTMLButtonElement>('.notice-bar [data-notice="missing-program"] button.mb-btn:not(.icon)')!;
    add.focus();
    r2.files.length = 0;
    p = await hold({ key: 'Enter' }, pressDefault);
    once('F1 판단 띠 「파일 더하기」 Enter', r2.files.length, p, null);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('소스 글: 키 고르기의 일 종류(keys.ts KeyAction)는 모두 표 KINDS에 — 되풀이 막음 목록(app.ts onKey)이 표의 「막음」과 같다(새 종류를 더하면 여기 표에도)', () => {
    /** 일 종류 → 누르고 있을 때(되풀이) 하는 일 */
    const KINDS: Record<string, string> = {
      open: '막음 — 한 번(고르기 창)',
      shortcuts: '막음 — 한 번(단축키 창)',
      grid: '막음 — 켜고 끄기',
      play: '막음 — 켜고 끄기',
      lock: '막음 — 켜고 끄기(같은 축이면 풂)',
      escape: '앞머리 막음 — Esc는 한 단계(256차 F1 — 되풀이 Esc는 일 고르기 전에 막음)',
      step: '이어서 — 한 이동씩(알림 칸은 1초에 한 번 — 279차)',
      opStep: '이어서 — 한 가공씩(알림 칸은 1초에 한 번 — 279차)',
      line: '이어서 — 한 줄씩(알림 칸은 1초에 한 번 — 279차)',
      find: '이어서 — 다음 찾기(Ctrl/⌘+G) · 멱등(Ctrl/⌘+F 찾기 칸 열기)',
      viewer: '코어 몫 — F·1~7 멱등(같은 끝 자리), 코어 handleKey가 repeat 값을 본다',
    };
    const types = [...read('src/app/keys.ts').matchAll(/\| \{ type: '(\w+)'/g)].map((m) => m[1]!);
    const app = read('src/app/app.ts');
    const list = /ev\.repeat && \/\^\(([\w|]+)\)\$\/\.test\(a\.type\)/.exec(app)?.[1]?.split('|') ?? [];
    const blocked = Object.entries(KINDS)
      .filter(([, v]) => v.startsWith('막음'))
      .map(([k]) => k);
    expect([types.sort(), list.sort(), /if \(ev\.repeat && \(ev\.key === 'Escape'/.test(app)]).toEqual([Object.keys(KINDS).sort(), blocked.sort(), true]);
  });
});

describe('(나) 이어서 할 일은 걸음마다 하되 무거운 일은 1초·프레임 꼴로', () => {
  it('G-code(깎기 켬): ← → 한 이동·코드 목록 ↓·찾기 칸 Ctrl+G·찾기 칸 Enter·「다음 이동」 Enter·재생 막대 →·패널 손잡이 ←', async () => {
    const { app, root } = await openProg(true);
    const api = window.opencadApp!;
    const ws = root.querySelector<HTMLElement>('main.workspace')!;
    vi.spyOn(ws, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800, toJSON: () => ({}) } as DOMRect);
    const moves = vi.spyOn(app, 'stepMove');
    fakeTime();
    await step();
    const bad: string[] = [];

    // K10 창 ← → 한 이동(문서 — 초점 없음)
    toBody();
    let t = await took('→ 한 이동', { key: 'ArrowRight' });
    if (moves.mock.calls.length !== KEYDOWNS) bad.push(`→ 한 이동 · 걸음 ${moves.mock.calls.length}번(${KEYDOWNS}번이어야)`);
    if (!allOf(t.prevented, true)) bad.push('→ 한 이동 · 막지 않은 keydown 있음');
    if (!((t.posts.get('target') ?? 0) > 0)) bad.push('→ 한 이동 · 깎기 워커 목표 0(깎기가 켜져 있어야)');
    bad.push(...heavy('→ 한 이동', t));

    // K10 코드 목록 ↓ 한 줄씩
    api.selectLine(6);
    root.querySelector<HTMLElement>('.code-list')!.focus();
    t = await took('코드 목록 ↓', { key: 'ArrowDown' });
    if (api.state.selLine !== 6 + KEYDOWNS) bad.push(`코드 목록 ↓ · 고른 줄 ${api.state.selLine}(${6 + KEYDOWNS}이어야)`);
    if (!allOf(t.prevented, true)) bad.push('코드 목록 ↓ · 막지 않은 keydown 있음');
    bad.push(...heavy('코드 목록 ↓', t));

    // K7 찾기 칸 Ctrl+G 다음 찾기 · K18 찾기 칸 Enter 다음 찾기
    toBody();
    root.ownerDocument.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true, cancelable: true }));
    root.ownerDocument.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true, cancelable: true }));
    const input = root.querySelector<HTMLInputElement>('.code-search input')!;
    expect(document.activeElement, '찾기 칸 초점').toBe(input);
    input.value = 'G1 X';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await step(300);
    api.selectLine(0);
    t = await took('찾기 칸 Ctrl+G', { key: 'g', code: 'KeyG', ctrlKey: true });
    // 찾은 줄은 6~65(G1 X…) — 줄 0에서 다음 찾기 31번이면 31째(줄 36)
    if (api.state.selLine !== 6 + KEYDOWNS - 1) bad.push(`찾기 칸 Ctrl+G · 고른 줄 ${api.state.selLine}(${6 + KEYDOWNS - 1}이어야)`);
    if (!allOf(t.prevented, true)) bad.push('찾기 칸 Ctrl+G · 막지 않은 keydown 있음');
    bad.push(...heavy('찾기 칸 Ctrl+G', t));
    api.selectLine(0);
    input.focus();
    t = await took('찾기 칸 Enter', { key: 'Enter' });
    if (api.state.selLine !== 6 + KEYDOWNS - 1) bad.push(`찾기 칸 Enter · 고른 줄 ${api.state.selLine}(${6 + KEYDOWNS - 1}이어야)`);
    if (!allOf(t.prevented, true)) bad.push('찾기 칸 Enter · 막지 않은 keydown 있음');
    bad.push(...heavy('찾기 칸 Enter', t));

    // B2 「다음 이동」(걸음 버튼) Enter — 되풀이마다 한 걸음(막지 않음 — 브라우저가 누름)
    app.seek(0);
    moves.mockClear();
    root.querySelector<HTMLButtonElement>('.panel .play [aria-label="다음 이동"]')!.focus();
    t = await took('「다음 이동」 Enter', { key: 'Enter' }, pressDefault);
    if (moves.mock.calls.length !== KEYDOWNS) bad.push(`「다음 이동」 Enter · 걸음 ${moves.mock.calls.length}번(${KEYDOWNS}번이어야)`);
    if (!allOf(t.prevented, false)) bad.push('「다음 이동」 Enter · 막은 keydown 있음(걸음 버튼은 되풀이마다 누름)');
    bad.push(...heavy('「다음 이동」 Enter', t));

    // 재생 막대 →(범위 막대 — 브라우저가 값 한 칸, 앱 키는 넘김)
    moves.mockClear();
    const range = root.querySelector<HTMLInputElement>('.panel .play input[type="range"]')!;
    range.value = '0';
    range.focus();
    t = await took('재생 막대 →', { key: 'ArrowRight' }, rangeDefault(1));
    if (moves.mock.calls.length) bad.push(`재생 막대 → · 앱 한 이동 ${moves.mock.calls.length}번(0이어야)`);
    if (!allOf(t.prevented, false)) bad.push('재생 막대 → · 막은 keydown 있음(값 넘김은 막대 몫)');
    if (range.value !== String(KEYDOWNS)) bad.push(`재생 막대 → · 값 ${range.value}(${KEYDOWNS}이어야)`);
    bad.push(...heavy('재생 막대 →', t));

    // K17 패널 크기 손잡이 ←(넓게 20px씩)
    const grip = root.querySelector<HTMLElement>('.panel-grip')!;
    const panel = root.querySelector<HTMLElement>('.panel')!;
    panel.style.setProperty('--panel-w', '300px');
    grip.focus();
    t = await took('패널 손잡이 ←', { key: 'ArrowLeft' });
    const width = t.sets.filter((s) => s.startsWith('opencad-nc.panel.width=')).pop();
    if (!allOf(t.prevented, true)) bad.push('패널 손잡이 ← · 막지 않은 keydown 있음');
    if (width !== `opencad-nc.panel.width=${parseInt(panel.style.getPropertyValue('--panel-w'))}`) bad.push(`패널 손잡이 ← · 마지막 저장 ${width}(지금 폭 ${panel.style.getPropertyValue('--panel-w')})`);
    bad.push(...heavy('패널 손잡이 ←', t));
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('판재(깎기 켬 — 가공 하나씩 따라가기): 창 → 한 가공·따라가기 막대 ←', async () => {
    const { app, root } = makeApp();
    expect(await app.openBuffer('k279.mpr', bytes(MPR12))).toBe(true);
    await app.setSim(true);
    await app.setSim(true, { step: 0 });
    app.togglePanel(false);
    const sim = (app as unknown as { sim: { stepBy(d: number): void; opSteps(): unknown[] } }).sim;
    const n = sim.opSteps().length;
    const by = vi.spyOn(sim, 'stepBy');
    fakeTime();
    await step();
    const bad: string[] = [];
    toBody();
    let t = await took('판재 → 한 가공', { key: 'ArrowRight' });
    if (by.mock.calls.length !== KEYDOWNS) bad.push(`판재 → 한 가공 · 걸음 ${by.mock.calls.length}번(${KEYDOWNS}번이어야)`);
    if (!allOf(t.prevented, true)) bad.push('판재 → 한 가공 · 막지 않은 keydown 있음');
    bad.push(...heavy('판재 → 한 가공', t));

    const range = root.querySelector<HTMLInputElement>('.play-strip.sim-steps input[type="range"]');
    expect([range !== null, n >= 12], '따라가기 막대(가공 열둘)').toEqual([true, true]);
    range!.value = String(n);
    range!.focus();
    t = await took('따라가기 막대 ←', { key: 'ArrowLeft' }, rangeDefault(-1));
    if (!allOf(t.prevented, false)) bad.push('따라가기 막대 ← · 막은 keydown 있음(값 넘김은 막대 몫)');
    bad.push(...heavy('따라가기 막대 ←', t));
    await app.setSim(false);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });
});

describe('(다)(라)(마) 누른 채 떠남·글 칸·기본 동작', () => {
  it('(다) 누른 채 창을 떠나면(blur) 다음 고르기는 곧바로 알림 칸에·미룬 저장은 마지막 크기로·측정 Shift는 풂, (라) 글 칸·고르기 칸 키는 앱으로 새지 않음, (마) 코드 목록 PageDown은 막지 않음', async () => {
    const { app, root } = await openProg(false);
    const api = window.opencadApp!;
    app.toggleMeasure(true);
    await until(() => app.state().measureTools && fake.FakeViewer.last!.measureMode);
    app.toggleMeasure(false);
    const ws = root.querySelector<HTMLElement>('main.workspace')!;
    vi.spyOn(ws, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800, toJSON: () => ({}) } as DOMRect);
    const moves = vi.spyOn(app, 'stepMove');
    const lines = vi.spyOn(app, 'stepLine');
    const play = vi.spyOn(app, 'togglePlay');
    const ups = vi.spyOn(MeasureLock.prototype, 'shiftUp');
    fakeTime();
    await step();
    const bad: string[] = [];
    const sel = root.querySelector<HTMLElement>('.st-sel')!;

    // (다) → 를 누른 채(되풀이 10번) 창을 떠남 — keyup 없음
    toBody();
    await hold({ key: 'ArrowRight' }, undefined, 10, 'blur');
    const was = sel.textContent;
    api.selectLine(2);
    const now = sel.textContent;
    if (now === was) bad.push(`(다) 떠난 뒤 고르기가 상태 줄에 곧바로 들지 않음(「${now}」)`);
    await rest();
    if (sel.textContent !== now) bad.push(`(다) 떠난 뒤 미룬 글이 고른 줄을 덮음(「${sel.textContent}」)`);
    // 손잡이 ←를 누른 채 떠남 → 미룬 저장은 마지막 크기
    const grip = root.querySelector<HTMLElement>('.panel-grip')!;
    const panel = root.querySelector<HTMLElement>('.panel')!;
    panel.style.setProperty('--panel-w', '300px');
    grip.focus();
    sets.length = 0;
    await hold({ key: 'ArrowLeft' }, undefined, 10, 'blur');
    await rest();
    const width = sets.filter((s) => s.startsWith('opencad-nc.panel.width=')).pop();
    if (width !== `opencad-nc.panel.width=${parseInt(panel.style.getPropertyValue('--panel-w'))}`) bad.push(`(다) 손잡이 — 떠난 뒤 저장 ${width}(지금 폭 ${panel.style.getPropertyValue('--panel-w')})`);
    // 측정 Shift를 누른 채 떠남 → 풂(256·271차 지킴)
    app.toggleMeasure(true);
    await step();
    toBody();
    ups.mockClear();
    await hold({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }, undefined, 10, 'blur');
    if (!ups.mock.calls.length) bad.push('(다) Shift를 누른 채 떠난 뒤 측정 Shift 잠금을 풀지 않음');
    app.toggleMeasure(false);
    await step();

    // (라) 찾기 칸(글 칸)에서 누르고 있는 글자·Space·화살표·숫자·Delete와 조합 중 Enter
    api.setPanelTab('code');
    await step();
    const input = root.querySelector<HTMLInputElement>('.code-search input') ?? null;
    if (!input) {
      toBody();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true, cancelable: true }));
    }
    const box = root.querySelector<HTMLInputElement>('.code-search input')!;
    box.value = 'G1 X';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await step(300);
    api.selectLine(3);
    fake.FakeViewer.calls.clear();
    moves.mockClear();
    lines.mockClear();
    play.mockClear();
    for (const k of [{ key: 'f', code: 'KeyF' }, { key: ' ', code: 'Space' }, { key: 'ArrowRight' }, { key: '1', code: 'Digit1' }, { key: 'Delete' }, { key: 'Enter', isComposing: true, keyCode: 229 }]) {
      box.focus();
      const p = await hold(k);
      if (p.some(Boolean)) bad.push(`(라) 찾기 칸 ${JSON.stringify(k.key)} · 막은 keydown ${p.filter(Boolean).length}번`);
    }
    const leak = [moves.mock.calls.length, play.mock.calls.length, fake.FakeViewer.calls.get('handleKey') ?? 0, fake.FakeViewer.calls.get('setGridVisible') ?? 0, api.state.selLine];
    if (leak.join() !== '0,0,0,0,3') bad.push(`(라) 찾기 칸 키가 앱으로 샘 — 한 이동·재생·3D 보기 키·격자·고른 줄 ${leak.join(', ')}(0,0,0,0,3이어야)`);
    // 고르기 칸(재생 속도) ↓
    const speed = root.querySelector<HTMLSelectElement>('.panel .play select')!;
    speed.selectedIndex = 0;
    speed.focus();
    const sp = await hold({ key: 'ArrowDown' }, selectDefault);
    if (sp.some(Boolean) || moves.mock.calls.length || lines.mock.calls.length) bad.push(`(라) 재생 속도 고르기 칸 ↓ · 막음 ${sp.filter(Boolean).length} · 한 이동 ${moves.mock.calls.length} · 줄 ${lines.mock.calls.length}`);

    // (마) 코드 목록 PageDown(목록 굴림 — 앱 키 아님)
    root.querySelector<HTMLElement>('.code-list')!.focus();
    const pd = await hold({ key: 'PageDown' });
    if (pd.some(Boolean) || lines.mock.calls.length || api.state.selLine !== 3) bad.push(`(마) 코드 목록 PageDown · 막음 ${pd.filter(Boolean).length} · 줄 걸음 ${lines.mock.calls.length} · 고른 줄 ${api.state.selLine}`);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(uncaught).toEqual([]);
  });
});
