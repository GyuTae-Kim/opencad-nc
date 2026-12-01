// @vitest-environment jsdom
/**
 * 257차: 오래 걸리는 일 그만두기(취소) 견딤 — (가) 그만둘 길이 보이고 닿는가(덮개 「취소」·Esc), (나) 그만두면 실제로 멈추는가(워커 terminate·AbortSignal·차례 번호 —
 * 늦은 결과가 화면에 들어오지 않음), (다) 그만둔 뒤 앞 상태가 그대로인가(앞 문서·제목·덮개·초점·패널 칸·3D 보기), (라) 바로 다시 하기가 되는가(새 워커 — 결과와 취소가 겹쳐도 한쪽만),
 * 그리고 그만두기를 연타·누르고 있어도 한 번만. 감사 표는 .runtime/r257/progress.md와 같은 번호(J·K·R).
 * - 고친 것: R4(K1) 덮개 동안 연 메뉴 안 Esc가 메뉴를 닫지 않고 읽기를 그만뒀다, R1(J3) 첫 문서의 3D 보기 코어를 받는 사이 취소하면 늦게 온 코어가 시작 화면 밑에
 *   빈 3D 보기를 보이게 남겼다, R2(J5) 주소에서 받는 사이 취소해도 끝까지 받았다, R3(J8) 다시 읽기를 취소하면 정보 탭 칸이 문서와 다른 값으로 남아 같은 값을 다시 고를 수 없었다.
 * - 지킴: J2 해석 중 취소(워커를 끝내고 앞 문서·제목·초점 그대로, 늦은 결과 버림, 결과가 막 온 뒤 취소는 취소가 이김), J11 깎기 계산 중 끄기·설정 바꿈·새 문서(워커를 끝내고 늦은 결과 버림).
 * 실제 앱(jsdom·가짜 뷰어)에 진짜 해석 손님(client.ts)과 가짜 Worker(받은 요청을 적고, 응답은 시험이 워커처럼 parseForView로 보냄 — 240차 꼴). 「오래 걸림」은 쥔 약속으로 흉내 내고
 * (해석 응답을 보내지 않음·3D 보기 코어 받기·주소 받기를 쥠) 진짜 시계로 기다리지 않는다. 기다림은 조건과 마감(vi.waitFor — ci-guard 13번), 마이크로태스크 비우기만 고리(13번 예외).
 * 앱은 창(window) 듣기를 떼지 않아 앞 시험의 앱도 창 키를 받는다 — 창 키를 보내는 시험(R4)을 맨 앞에 둔다.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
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
  }
  /** 3D 보기 코어 받기: core가 있으면 그 약속(시험이 쥠), 없으면 진짜 받기(real) */
  const ctl = { core: null as Promise<unknown> | null, real: null as (() => Promise<unknown>) | null };
  return { FakeViewer, ctl };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('../../src/app/core', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/app/core')>();
  fake.ctl.real = m.loadViewerCore;
  return { ...m, loadViewerCore: () => (fake.ctl.core ?? m.loadViewerCore()) as ReturnType<typeof m.loadViewerCore> };
});

import { NcViewerApp } from '../../src/app/app';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const SAMPLE = ncSampleProgram();
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 이미 있는 원문(app.ts cancelLoad 알림) */
const STOPPED = '읽기를 멈췄습니다';
const KEPT = '읽기를 멈췄습니다 — 열린 문서는 그대로 둡니다.';

// ───────────────────────── 가짜 Worker(해석·깎기 — 이름으로 가름, 240차 꼴) ─────────────────────────
interface Posted {
  type: string;
  id?: number;
  gen?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  readonly posted: Posted[] = [];
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
  }
  postMessage(msg: Posted): void {
    this.posted.push(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
}
const parseWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-parse');
const simWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-sim');
/** 해석 워커처럼 받은 요청을 해석해 결과를 보낸다(parse.worker.ts open과 같은 길) */
function reply(w: FakeWorker, req: Posted = w.posted.at(-1)!): void {
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []);
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
}
/** 파일을 열고 해석 워커가 바로 답한다 */
function openDoc(app: NcViewerApp, name: string, text = PROGRAM): Promise<boolean> {
  const p = app.openBuffer(name, bytes(text));
  reply(parseWorkers().at(-1)!);
  return p;
}
/** 마이크로태스크만 비운다(이벤트 고리를 넘기지 않음 — ci-guard 13번 예외) */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const shows = (text: string): boolean => !!document.body.textContent?.includes(text);
/** 알림 상자에 그 글이 든 알림 수 */
const toasts = (text: string): number => [...document.querySelectorAll('.toasts > *')].filter((t) => t.textContent?.includes(text)).length;
const key = (el: Element, k: string, repeat = false): KeyboardEvent => {
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, repeat });
  el.dispatchEvent(ev);
  return ev;
};
const q = <T extends HTMLElement>(sel: string): T => document.querySelector<T>(sel)!;

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 240차 꼴). 3D 보기 코어도 한 번 받아 둔다(쥔 시험이 진짜 약속으로 풀 수 있게)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/measure-tools');
  await (await import('../../src/app/panel')).loadPanelInfo();
  await (await import('../../src/app/core')).loadViewerCore();
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', (m: string) => ({ media: m, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  // 프레임은 돌리지 않는다(이 시험이 보는 길은 프레임 없이 끝난다)
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.made = [];
  fake.ctl.core = null;
  localStorage.clear();
});
afterEach(() => {
  fake.ctl.core = null;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('그만두기 키(창 Esc — 맨 앞)', () => {
  it('R4(고침) K1·K2: 덮개 동안 연 메뉴 안 Esc는 메뉴만 닫고 읽기는 계속 — 다음 Esc가 한 번 그만두고, 되풀이·두 번째 취소는 아무것도 하지 않는다', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    const b = app.openBuffer('b.nc', bytes(PROGRAM));
    const [w] = parseWorkers();
    expect([app.state().busy, w!.posted.length]).toEqual([true, 2]);
    // 덮개 밖(제목 막대) 설정 메뉴를 연다 — 초점은 메뉴 항목
    const btn = q<HTMLButtonElement>('.title-actions [aria-haspopup="menu"]');
    btn.click();
    const list = btn.closest('.menu-wrap')!.querySelector<HTMLElement>('.menu')!;
    expect([list.hidden, list.contains(document.activeElement)]).toEqual([false, true]);
    key(document.activeElement!, 'Escape');
    expect([list.hidden, document.activeElement === btn, app.state().busy, w!.terminated, toasts(STOPPED)]).toEqual([true, true, true, false, 0]);
    // 다음 Esc(새 누름)가 그만둔다 — 앞 문서·제목 그대로, 초점은 누른 자리(덮개 밖)
    key(btn, 'Escape');
    expect([app.state().busy, w!.terminated, app.state().docName, document.title.startsWith('a.nc'), document.activeElement === btn, toasts(KEPT)]).toEqual([false, true, 'a.nc', true, true, 1]);
    // 누르고 있음(되풀이)·두 번째 취소는 아무것도 하지 않는다
    expect([key(btn, 'Escape', true).defaultPrevented, key(btn, 'Escape', true).defaultPrevented, app.cancelLoad()]).toEqual([true, true, false]);
    expect([await b, toasts(STOPPED), app.state().docName, app.state().error]).toEqual([false, 1, 'a.nc', null]);
    // 바로 다시 열기 — 새 워커
    expect(await openDoc(app, 'b.nc')).toBe(true);
    expect([parseWorkers().length, app.state().docName]).toEqual([2, 'b.nc']);
  });
});

describe('파일 열기 그만두기', () => {
  it('J2(지킴) 해석 중 「취소」: 워커를 끝내고 앞 문서·제목·덮개·초점 그대로, 늦은 결과는 버리고 같은 파일을 바로 다시 열면 새 워커 — 결과가 막 온 뒤 취소는 취소가 이김', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    const canvas = q<HTMLCanvasElement>('.view canvas');
    canvas.focus();
    const b = app.openBuffer('b.nc', bytes(PROGRAM));
    const [w1] = parseWorkers();
    const old = w1!.posted.at(-1)!;
    const busy = q<HTMLElement>('.busy');
    const cancel = q<HTMLButtonElement>('.busy-cancel');
    // 그만둘 길: 덮개의 「취소」(초점이 옮겨 옴 — 182차), 풀이에 Esc
    expect([busy.hidden, document.activeElement === cancel, cancel.title.includes('Esc')]).toEqual([false, true, true]);
    cancel.click();
    const root = q<HTMLElement>('#app');
    expect([w1!.terminated, busy.hidden, root.classList.contains('is-busy'), app.state().docName, document.title.startsWith('a.nc'), document.activeElement === canvas, toasts(KEPT)]).toEqual([
      true,
      true,
      false,
      'a.nc',
      true,
      true,
      1,
    ]);
    // 끝낸 워커의 늦은 결과는 버린다
    reply(w1!, old);
    expect([await b, app.state().docName, app.state().busy]).toEqual([false, 'a.nc', false]);
    // 같은 파일 바로 다시 — 새 워커(죽은 워커를 다시 쓰지 않음)
    expect(await openDoc(app, 'b.nc')).toBe(true);
    const w2 = parseWorkers()[1]!;
    expect([parseWorkers().length, w1!.posted.length, app.state().docName]).toEqual([2, 2, 'b.nc']);
    // 결과가 막 온 뒤(이어지는 차례 전) 취소: 취소가 이긴다 — 둘 다 들어가지 않음(같은 글 알림은 하나로 — 211차)
    const c = app.openBuffer('c.nc', bytes(PROGRAM));
    reply(w2);
    expect(app.cancelLoad()).toBe(true);
    expect([await c, app.state().docName, app.state().busy, w2.terminated, toasts(KEPT), app.cancelLoad()]).toEqual([false, 'b.nc', false, true, 1, false]);
  });

  it('R1(고침) J3: 첫 문서의 3D 보기 코어를 받는 사이 취소하면 늦게 온 코어가 3D 보기를 보이게 두지 않는다 — 시작 화면 밑 빈 보기가 Tab 차례에 남지 않고, 다시 열면 보인다', async () => {
    const app = makeApp();
    let release = (): void => {};
    fake.ctl.core = new Promise((r) => (release = () => r(fake.ctl.real!())));
    const view = q<HTMLElement>('.view');
    const start = q<HTMLElement>('.start');
    const p = app.openBuffer('a.nc', bytes(PROGRAM));
    reply(parseWorkers()[0]!);
    await flush();
    // 해석은 끝났고 3D 보기 코어를 기다리는 중 — 덮개가 떠 있다
    expect([app.state().busy, view.hidden, start.hidden]).toEqual([true, true, false]);
    q<HTMLButtonElement>('.busy-cancel').click();
    expect([app.state().busy, toasts(STOPPED)]).toEqual([false, 1]);
    release();
    expect(await p).toBe(false);
    const root = q<HTMLElement>('#app');
    expect([view.hidden, start.hidden, root.classList.contains('no-doc'), app.state().docName, !!view.querySelector('canvas')]).toEqual([true, false, true, null, true]);
    // 다시 열면(코어는 이미 받음) 보인다
    expect(await openDoc(app, 'b.nc')).toBe(true);
    expect([view.hidden, start.hidden, app.state().docName]).toEqual([false, true, 'b.nc']);
  });

  it('R2(고침) J5: 주소에서 받는 사이 취소하면 받기를 끊는다(AbortSignal) — 오류 알림 없이 앞 문서 그대로, 다시 받으면 열린다', async () => {
    const calls: { url: string; signal?: AbortSignal; ok: (r: unknown) => void }[] = [];
    vi.stubGlobal('fetch', (url: string, init?: { signal?: AbortSignal }) => {
      return new Promise((ok, no) => {
        calls.push({ url, signal: init?.signal, ok });
        init?.signal?.addEventListener('abort', () => no(new DOMException('The operation was aborted.', 'AbortError')));
      });
    });
    const response = { ok: true, status: 200, headers: { get: () => 'text/plain' }, arrayBuffer: async () => bytes(PROGRAM) };
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    const u = app.openUrl('b.nc');
    expect([app.state().busy, app.state().stage, calls.length]).toEqual([true, '파일 받는 중', 1]);
    q<HTMLButtonElement>('.busy-cancel').click();
    expect([calls[0]!.signal?.aborted, app.state().busy]).toEqual([true, false]);
    expect([await u, app.state().docName, app.state().error, shows('받지 못했습니다'), toasts(KEPT)]).toEqual([false, 'a.nc', null, false, 1]);
    // 바로 다시 받기 — 열린다
    const v = app.openUrl('b.nc');
    calls[1]!.ok(response);
    // 취소가 옛 해석 워커를 끝내 다시 받은 파일은 새 워커로 간다(옛 워커의 요청 셈은 a.nc 하나 그대로)
    await vi.waitFor(() => expect(parseWorkers().map((w) => w.posted.length)).toEqual([1, 1]), { timeout: 2000, interval: 5 });
    reply(parseWorkers()[1]!);
    expect([await v, app.state().docName]).toEqual([true, 'b.nc']);
  });

  it('R3(고침) J8: 다시 읽기를 취소하면 정보 탭 칸이 문서 값으로 돌아오고 초점은 같은 칸 — 같은 값을 다시 고르면 다시 읽는다', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    q<HTMLButtonElement>('#panel-tab-info').click();
    const units = q<HTMLSelectElement>('select[aria-label="기본 단위"]');
    expect([units.value, app.state().units]).toEqual(['mm', 'mm']);
    units.focus();
    units.value = 'inch';
    units.dispatchEvent(new Event('change', { bubbles: true }));
    const cancel = q<HTMLButtonElement>('.busy-cancel');
    expect([app.state().busy, app.state().stage, document.activeElement === cancel]).toEqual([true, '다시 읽는 중', true]);
    cancel.click();
    await flush();
    const now = q<HTMLSelectElement>('select[aria-label="기본 단위"]');
    expect([now.value, document.activeElement === now, app.state().units, app.state().busy, toasts(KEPT)]).toEqual(['mm', true, 'mm', false, 1]);
    // 같은 값을 다시 고르면 다시 읽는다(새 워커)
    now.value = 'inch';
    now.dispatchEvent(new Event('change', { bubbles: true }));
    expect(app.state().busy).toBe(true);
    reply(parseWorkers().at(-1)!);
    await vi.waitFor(() => expect(app.state().busy).toBe(false), { timeout: 2000, interval: 5 });
    expect([q<HTMLSelectElement>('select[aria-label="기본 단위"]').value, shows('다시 읽었습니다.'), parseWorkers().length]).toEqual(['inch', true, 2]);
  });
});

describe('깎기 그만두기', () => {
  it('J11(지킴) 계산 중 끄기·설정 바꿈·새 문서는 그 계산의 워커를 끝내고, 끈 뒤 옛 워커의 결과·오류는 버리며, 다시 켜면 새 워커 — 그만두지 않은 계산은 그대로', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', SAMPLE)).toBe(true);
    await app.setSim(true);
    const [w1] = simWorkers();
    expect([app.state().sim?.computing, !!document.querySelector('.sim-chip'), w1?.posted.map((m) => m.type)]).toEqual([true, true, ['init']]);
    const g1 = w1!.posted[0]!.gen;
    // 끄기: 워커를 끝내고 칩을 걷는다 — 끈 뒤 옛 워커의 오류는 버린다
    await app.setSim(false);
    expect([w1!.terminated, app.state().sim?.computing, !!document.querySelector('.sim-chip')]).toEqual([true, false, false]);
    w1!.onmessage?.({ data: { type: 'error', gen: g1, message: '옛 계산 오류' } });
    expect([shows('옛 계산 오류'), app.state().sim?.at]).toEqual([false, null]);
    // 다시 켜기 — 새 워커
    await app.setSim(true);
    const w2 = simWorkers()[1]!;
    expect([simWorkers().length, w2.posted.map((m) => m.type), app.state().sim?.computing]).toEqual([2, ['init'], true]);
    // 계산 중 설정 바꿈(격자) — 앞 계산을 끝내고 새 워커로 다시
    await app.setSim(true, { res: 512 });
    const w3 = simWorkers()[2]!;
    expect([w2.terminated, w3.posted.map((m) => m.type), app.state().sim?.computing]).toEqual([true, ['init'], true]);
    // 계산 중 새 문서 — 앞 계산을 끝내고 새 문서로 다시
    expect(await openDoc(app, 'b.nc', SAMPLE)).toBe(true);
    const w4 = simWorkers()[3]!;
    expect([w3.terminated, w4.terminated, w4.posted.map((m) => m.type), app.state().sim?.computing]).toEqual([true, false, ['init'], true]);
    await app.setSim(false);
    expect([w4.terminated, simWorkers().length]).toEqual([true, 4]);
  });
});
