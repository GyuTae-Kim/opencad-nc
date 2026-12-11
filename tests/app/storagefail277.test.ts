// @vitest-environment jsdom
/**
 * 277차: 저장 실패 견딤 — 브라우저 저장소 쓰기는 실패할 수 있다(가득 참 QuotaExceededError, 사생활 보호 창·막힌 사이트 자료 SecurityError, IndexedDB 거래 abort).
 * 242차(storage-fail242)가 막힘·가득 참·깨짐에서 던짐 0·기본값을 굳혔다. 이 파일은 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통, 273차 꼴)에서
 * `Storage.prototype.setItem`·`getItem`을 DOMException으로 던지게 하고 최근 문서 바탕(recent.ts의 RecentBackend 갈음 — recent-memory)의 put을 거절해,
 * - (가) 앱이 던지지 않고(window error·unhandledRejection 0) 화면 상태가 고른 대로인지(기계·읽기 설정·깎기 공구 표·보기·테마·한 글자 키·패널 폭),
 * - (나) 사용자가 고쳐 「이 브라우저에 기억합니다」라 한 값을 못 쓰면 한 번 알리는지, 최근 문서 목록이 못 넣은 파일을 남은 것처럼 보이지 않는지,
 * - (다) 저장소가 풀린 뒤 다음 쓰기가 못 쓴 바꿈까지 함께 쓰는지(한 번 실패로 끄지 않음), 실패가 되풀이돼도 알림은 세션에 하나인지,
 * - (라) 지우는 호출(removeItem·clear·바탕 remove·clear)이 생기지 않는지, (마) 망가진·다른 판 값은 기본값으로 쓰고 사용자가 고르기 전에는 덮어쓰지 않는지,
 * - (B) 워크플로가 Node 20 판 액션을 다시 쓰지 않는지(정적 줄)
 * 를 본다. 감사 표는 .runtime/r277/progress.md(L·I·E). 시험이 어긴 것 목록 전체를 메시지로 낸다. 깎기 탭 시계는 useSimTimers(18번),
 * 바꾼 Storage 프로토타입·전역 가짜·듣개는 파일 끝에 되돌린다(19번 — 앱 시계는 setupFiles도).
 */
import { File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
  return { FakeViewer };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});

import { NcViewerApp } from '../../src/app/app';
import { CHAR_KEYS_KEY } from '../../src/app/keys';
import { RecentStore } from '../../src/app/recent';
import { SETTINGS_KEY, defaultSettings, type NcSettings } from '../../src/app/settings';
import { THEME_KEY } from '../../src/app/theme';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const SAMPLE = new TextEncoder().encode(ncSampleProgram());
const SIM_KEY = 'opencad-nc.sim';
const TOOLS_KEY = 'opencad-nc.sim.tools';
/** 277차 새 알림 글(세션에 한 번) */
const NOTICE = '바꾼 값을 이 브라우저에 기억하지 못했습니다. 이 창을 닫으면 사라집니다.';

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(273차 꼴), 깎기 요청은 받기만 ─────────────────────────
const parseScope = {
  onmessage: null as ((ev: { data: unknown }) => void) | null,
  onmessageerror: null as unknown,
  to: null as FakeWorker | null,
  postMessage(msg: unknown): void {
    const w = this.to;
    if (w && !w.terminated) w.onmessage?.({ data: msg });
  },
};
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {}
  postMessage(msg: unknown): void {
    if (this.opts.name !== 'opencad-nc-parse') return;
    setTimeout(() => {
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
  }
  terminate(): void {
    this.terminated = true;
  }
}

// ───────────────────────── 던지는 저장소(Storage 프로토타입 — 파일 끝에 되돌림) ─────────────────────────
type Fail = '' | 'QuotaExceededError' | 'SecurityError';
const fail = { set: '' as Fail, get: '' as Fail };
/** 앱이 부른 쓰기·지우기 수(시험이 직접 넣고 비우는 것은 ORIG로 — 세지 않음) */
const calls = { set: 0, remove: 0, clear: 0 };
const proto = Storage.prototype;
const ORIG = { setItem: proto.setItem, getItem: proto.getItem, removeItem: proto.removeItem, clear: proto.clear };
const thrown = (name: Exclude<Fail, ''>): DOMException => new DOMException(name === 'QuotaExceededError' ? 'The quota has been exceeded.' : 'The operation is insecure.', name);
const seed = (k: string, v: string): void => ORIG.setItem.call(localStorage, k, v);
const raw = (k: string): string | null => ORIG.getItem.call(localStorage, k);
const stored = (k: string): unknown => JSON.parse(raw(k) ?? 'null');

/** 최근 문서 바탕: put만 거절(QuotaExceededError — 거래 abort 꼴), 지우기 셈 */
type QuotaBackend = MemoryBackend & { putFail: boolean; removes: number; clears: number };
function quotaBackend(): QuotaBackend {
  const m = memoryBackend() as QuotaBackend;
  const put = m.put;
  const remove = m.remove;
  const clear = m.clear;
  m.putFail = false;
  m.removes = 0;
  m.clears = 0;
  m.put = async (e, d) => {
    if (m.putFail) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    return put(e, d);
  };
  m.remove = async (ids) => {
    m.removes++;
    return remove(ids);
  };
  m.clear = async () => {
    m.clears++;
    return clear();
  };
  return m;
}

// ───────────────────────── 앱·관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 이 파일(= 한 세션)에서 뜬 277차 알림 수 — 문서에 붙은 알림을 관찰자로 센다(시험마다 몸통을 비워도 이어 셈) */
let notices = 0;
const noticeWatch = new MutationObserver((rs) => {
  for (const r of rs) for (const n of r.addedNodes) if (n instanceof Element && n.matches('.toast') && n.textContent?.includes(NOTICE)) notices++;
});

function makeApp(recent: RecentStore = new RecentStore(memoryBackend())): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent });
}
function within<T>(p: Promise<T>, ms: number): Promise<T | '응답 없음'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<'응답 없음'>((r) => (timer = setTimeout(() => r('응답 없음'), ms)))]).finally(() => clearTimeout(timer));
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
/** 처리 안 된 거부·관찰자 알림은 다음 시계 차례에 온다 */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
const input = (label: string): HTMLInputElement | null => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
function typeNum(label: string, v: string): void {
  const el = input(label)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
}
const menuItem = (role: string, text: string): HTMLElement => [...document.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find((b) => b.textContent?.includes(text))!;
interface SimPeek {
  prefs: { res: unknown; color: unknown; paths: unknown };
  userTools: Record<string, Record<string, unknown>>;
  setTool(r: { number: number }, patch: object): void;
  reread(key: string | null): void;
}
const simOf = (app: NcViewerApp): SimPeek => (app as unknown as { sim: SimPeek }).sim;
const recentRows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
const nodeFile = (name: string): File => new NodeFile([SAMPLE as Uint8Array<ArrayBuffer>], name) as unknown as File;
/** 정보 탭(기계·읽기 설정 칸)을 연다 */
async function infoTab(app: NcViewerApp): Promise<boolean> {
  window.opencadApp!.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  return (await until(() => !!input('급속 속도(mm/분)'))) && idle(app);
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  vi.stubGlobal('self', parseScope);
  await import('../../src/worker/parse.worker');
  vi.unstubAllGlobals();
  proto.setItem = function (this: Storage, k: string, v: string): void {
    calls.set++;
    if (fail.set) throw thrown(fail.set);
    ORIG.setItem.call(this, k, v);
  };
  proto.getItem = function (this: Storage, k: string): string | null {
    if (fail.get) throw thrown(fail.get);
    return ORIG.getItem.call(this, k);
  };
  proto.removeItem = function (this: Storage, k: string): void {
    calls.remove++;
    ORIG.removeItem.call(this, k);
  };
  proto.clear = function (this: Storage): void {
    calls.clear++;
    ORIG.clear.call(this);
  };
  noticeWatch.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  // 파일 끝: 바꾼 Storage 프로토타입·관찰자·듣개를 되돌린다(ci-guard 19번)
  Object.assign(proto, ORIG);
  noticeWatch.disconnect();
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  fail.set = fail.get = '';
  ORIG.clear.call(localStorage);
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
  fail.set = fail.get = '';
  ORIG.clear.call(localStorage);
  calls.set = calls.remove = calls.clear = 0;
  uncaught.length = 0;
});
afterEach(() => {
  fail.set = fail.get = '';
  ORIG.clear.call(localStorage);
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('(가)·(나)·(다) 사용자가 고친 값 — 못 쓰면 고른 대로·한 번 알림·다음 쓰기에 함께', () => {
  it('L2 가득 참: 정보 탭의 급속 속도·공구 교환 시간 — 화면·해석은 고른 대로, 알림 하나(되풀이해도), 풀린 뒤 다음 바꿈이 못 쓴 두 칸까지 쓴다', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    expect(await infoTab(app)).toBe(true);
    const bad: string[] = [];
    fail.set = 'QuotaExceededError';
    typeNum('급속 속도(mm/분)', '5000');
    expect(await until(() => idle(app))).toBe(true);
    await tick();
    if (app.settings.rapidFeedMm !== 5000 || input('급속 속도(mm/분)')?.value !== '5000') bad.push(`(가) 급속 속도가 고른 대로가 아님(설정 ${app.settings.rapidFeedMm} · 칸 ${input('급속 속도(mm/분)')?.value})`);
    if (notices !== 1) bad.push(`(나) 못 쓴 설정 알림 ${notices}번(한 번이어야)`);
    typeNum('공구 교환 시간(초)', '3');
    expect(await until(() => idle(app))).toBe(true);
    await tick();
    if (app.settings.toolChangeSec !== 3) bad.push(`(가) 공구 교환 시간이 고른 대로가 아님(${app.settings.toolChangeSec})`);
    if (notices > 1) bad.push(`(다) 되풀이한 실패에 알림을 거듭 띄움(${notices}번)`);
    // 저장소가 풀림 — 다음 바꿈(블록 건너뛰기)이 못 쓴 급속 속도·공구 교환 시간까지 함께
    fail.set = '';
    app.setSettings({ ...app.settings, dogleg: true });
    expect(await until(() => idle(app))).toBe(true);
    const s = stored(SETTINGS_KEY) as NcSettings | null;
    if (s?.rapidFeedMm !== 5000 || s?.toolChangeSec !== 3 || s?.dogleg !== true)
      bad.push(`(다) 풀린 뒤 쓰기가 못 쓴 바꿈을 빠뜨림(저장 급속 ${s?.rapidFeedMm} · 공구 교환 ${s?.toolChangeSec} · 도그레그 ${s?.dogleg})`);
    await tick();
    if (calls.remove || calls.clear) bad.push(`(라) 지우는 호출 removeItem ${calls.remove} · clear ${calls.clear}`);
    expect([bad, uncaught]).toEqual([[], []]);
  });

  it('L11 가득 참: 깎기 공구 표·보기 — 탭은 고른 대로, 알림은 세션에 하나뿐, 풀린 뒤 다음 바꿈이 못 쓴 공구·해상도까지 쓰고, 「기억 지우기」를 못 쓴 뒤 공구 하나를 바꿔도 지운 공구가 남지 않는다', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    await app.setSim(true);
    expect(await until(() => app.state().sim?.on === true)).toBe(true);
    const sim = simOf(app);
    const bad: string[] = [];
    sim.setTool({ number: 1 }, { diameter: 10 });
    fail.set = 'QuotaExceededError';
    sim.setTool({ number: 2 }, { kind: 'ball' });
    await app.setSim(true, { res: 512 });
    await tick();
    if (sim.userTools[2]?.kind !== 'ball' || sim.prefs.res !== 512) bad.push(`(가) 깎기 탭이 고른 대로가 아님(공구 2 ${String(sim.userTools[2]?.kind)} · 해상도 ${String(sim.prefs.res)})`);
    if (notices !== 1) bad.push(`(나)(다) 이 세션의 알림 ${notices}번(공구 표를 못 쓰면 하나 — 앞 시험이 띄웠으면 더 띄우지 않음)`);
    fail.set = '';
    sim.setTool({ number: 3 }, { diameter: 4 });
    await app.setSim(true, { color: 'stock' });
    const tools = stored(TOOLS_KEY);
    const prefs = stored(SIM_KEY) as { res?: unknown; color?: unknown } | null;
    if (JSON.stringify(tools) !== JSON.stringify({ 1: { diameter: 10 }, 2: { kind: 'ball' }, 3: { diameter: 4 } })) bad.push(`(다) 풀린 뒤 공구 표가 못 쓴 공구 2를 빠뜨림(${JSON.stringify(tools)})`);
    if (prefs?.res !== 512 || prefs?.color !== 'stock') bad.push(`(다) 풀린 뒤 보기 설정이 못 쓴 해상도를 빠뜨림(${JSON.stringify(prefs)})`);
    // 「기억 지우기」(통째 {})를 못 쓴 뒤 저장소가 풀리고 공구 하나를 바꾼다 — 지운 공구 1~3이 저장소에 남으면 새로 고칠 때 돌아온다
    window.opencadApp!.togglePanel(true);
    window.opencadApp!.setPanelTab('sim');
    const forget = await until(() => !![...document.querySelectorAll('button')].find((b) => b.textContent === '기억 지우기' && !b.disabled));
    fail.set = 'QuotaExceededError';
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '기억 지우기')?.click();
    fail.set = '';
    sim.setTool({ number: 4 }, { diameter: 6 });
    if (!forget) bad.push('「기억 지우기」 단추를 찾지 못함');
    else if (JSON.stringify(stored(TOOLS_KEY)) !== JSON.stringify({ 4: { diameter: 6 } })) bad.push(`(다) 못 쓴 「기억 지우기」 뒤 쓰기가 지운 공구를 남김(${JSON.stringify(stored(TOOLS_KEY))})`);
    await app.setSim(false);
    await tick();
    if (notices !== 1) bad.push(`(다) 이 세션의 알림 ${notices}번(하나여야)`);
    if (calls.remove || calls.clear) bad.push(`(라) 지우는 호출 removeItem ${calls.remove} · clear ${calls.clear}`);
    expect([bad, uncaught]).toEqual([[], []]);
  });

  it('막힘(SecurityError — 읽기·쓰기 모두): 기본값으로 돌고 설정·테마·한 글자 키·패널 폭은 이 창에서 고른 대로, 풀린 뒤 다음 설정 쓰기가 막힌 동안 바꾼 칸까지 쓴다', async () => {
    fail.get = fail.set = 'SecurityError';
    const app = makeApp();
    const bad: string[] = [];
    if (JSON.stringify(app.settings) !== JSON.stringify(defaultSettings()) || app.state().theme !== 'light') bad.push(`(마) 기본값으로 돌지 않음(테마 ${app.state().theme})`);
    expect(await within(app.openSample(), 3000)).toBe(true);
    app.setSettings({ ...app.settings, rapidFeedMm: 7000 });
    expect(await until(() => idle(app))).toBe(true);
    menuItem('menuitem', '테마로 바꾸기').click();
    menuItem('menuitemcheckbox', '한 글자 단축키').click();
    const panel = document.querySelector<HTMLElement>('.panel')!;
    document.querySelector<HTMLElement>('.panel-grip')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    await tick();
    const got = [app.settings.rapidFeedMm, app.state().theme, menuItem('menuitemcheckbox', '한 글자 단축키').getAttribute('aria-checked'), panel.style.getPropertyValue('--panel-w') !== ''];
    if (JSON.stringify(got) !== JSON.stringify([7000, 'dark', 'false', true])) bad.push(`(가) 막힘에서 고른 대로가 아님 [급속·테마·한 글자 키·패널 폭] ${JSON.stringify(got)}`);
    if (notices !== 1) bad.push(`(나)(다) 이 세션의 알림 ${notices}번(하나여야)`);
    fail.get = fail.set = '';
    app.setSettings({ ...app.settings, toolChangeSec: 2 });
    expect(await until(() => idle(app))).toBe(true);
    const s = stored(SETTINGS_KEY) as NcSettings | null;
    if (s?.rapidFeedMm !== 7000 || s?.toolChangeSec !== 2) bad.push(`(다) 풀린 뒤 쓰기가 막힌 동안 바꾼 급속 속도를 빠뜨림(저장 급속 ${s?.rapidFeedMm} · 공구 교환 ${s?.toolChangeSec})`);
    // 테마는 쓸 때마다 값 통째 — 다음 고르기가 곧 다시 쓴다
    menuItem('menuitem', '테마로 바꾸기').click();
    if (raw(THEME_KEY) !== 'light') bad.push(`(다) 풀린 뒤 테마 쓰기(${raw(THEME_KEY)})`);
    await tick();
    if (calls.remove || calls.clear) bad.push(`(라) 지우는 호출 removeItem ${calls.remove} · clear ${calls.clear}`);
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

describe('(마) 망가진·다른 판 값 — 기본값으로, 사용자가 고르기 전에는 덮어쓰지 않는다', () => {
  it('기계·읽기 설정·깎기 보기·공구 표·테마·한 글자 키가 망가져도 기본값으로 열고 깎기를 켠다 — 소재 되돌림·다른 탭 따라가기(보기 설정을 고르지 않음)가 망가진·다른 판 값을 덮지 않는다', async () => {
    const values: Record<string, string> = {
      [SETTINGS_KEY]: '{oops',
      [SIM_KEY]: '{"res":"huge","color":"rainbow","paths":"no"}',
      [TOOLS_KEY]: '{"1":{"diameter":-3,"kind":"laser"}}',
      [THEME_KEY]: 'purple',
      [CHAR_KEYS_KEY]: 'maybe',
    };
    for (const [k, v] of Object.entries(values)) seed(k, v);
    const app = makeApp();
    const bad: string[] = [];
    expect(await within(app.openSample(), 3000)).toBe(true);
    await app.setSim(true);
    const sim = simOf(app);
    const opened = [JSON.stringify(app.settings) === JSON.stringify(defaultSettings()), app.state().theme, JSON.stringify(sim.prefs), app.state().sim?.on];
    if (JSON.stringify(opened) !== JSON.stringify([true, 'light', JSON.stringify({ res: 'auto', color: 'depth', paths: true }), true])) bad.push(`기본값으로 돌지 않음 ${JSON.stringify(opened)}`);
    // 보기 설정을 고르지 않는 부름: 소재 되돌림
    await app.setSim(true, { stock: null });
    // 다른 판의 탭이 쓴 보기 설정(이 판이 모르는 해상도·칸) — 따라가되 덮어쓰지 않는다(창 사건 대신 바로 부름 — 앞 시험의 앱도 창 사건을 듣는다)
    const later = '{"res":4096,"color":"stock","paths":false,"tilt":2}';
    seed(SIM_KEY, later);
    sim.reread(SIM_KEY);
    if (JSON.stringify(sim.prefs) !== JSON.stringify({ res: 'auto', color: 'stock', paths: false })) bad.push(`다른 탭 보기 설정을 따라가지 않음(${JSON.stringify(sim.prefs)})`);
    await app.setSim(false);
    await tick();
    const kept = Object.entries({ ...values, [SIM_KEY]: later }).filter(([k, v]) => raw(k) !== v);
    if (kept.length) bad.push(`(마) 고르지 않은 값을 덮어씀: ${kept.map(([k, v]) => `${k} ${v} → ${raw(k)}`).join(' / ')}`);
    if (calls.set || calls.remove || calls.clear) bad.push(`(마)(라) 고르지 않았는데 쓰기 ${calls.set} · removeItem ${calls.remove} · clear ${calls.clear}`);
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

describe('(나)·(다)·(라) 최근 문서 — 못 넣은 파일은 목록에 보이지 않고, 다음 열기에 다시 넣으며, 가득 차면 가장 오래된 것만 지운다(491차)', () => {
  // 491차(사용자 결정 10 — 가득 차면 가장 오래된 최근 문서부터 지우고 다시 넣음): put이 늘 거절인 동안 연 full.nc는 good.nc 하나를 지운 뒤
  // (지운 크기 ≥ 새 크기인데 또 거절) 그만둔다 — 바탕 지우기 0 → 1, 끝 목록 again·good → again(그때 기대는 지우기 0·목록 again·good)
  it('I3 put 거절(QuotaExceededError): 연 파일은 열리고 목록에 남은 것처럼 보이지 않음, 가장 오래된 것 하나만 지우고 그만(491차), 풀린 뒤 연 파일은 목록에', async () => {
    const b = quotaBackend();
    const app = makeApp(new RecentStore(b));
    const bad: string[] = [];
    expect(await within(app.openFile(nodeFile('good.nc')), 3000)).toBe(true);
    if (!(await until(() => recentRows().includes('good.nc'), 1500))) bad.push('기준: 둔 파일이 목록에 오지 않음');
    b.putFail = true;
    expect(await within(app.openFile(nodeFile('full.nc')), 3000)).toBe(true);
    await tick();
    await app.renderRecent();
    if (app.state().docName !== 'full.nc') bad.push(`(가) 못 넣은 파일이 열리지 않음(${app.state().docName})`);
    if (recentRows().includes('full.nc')) bad.push(`(나) 못 넣은 파일이 목록에 남은 것처럼 보임(${recentRows().join(',')})`);
    b.putFail = false;
    expect(await within(app.openFile(nodeFile('again.nc')), 3000)).toBe(true);
    if (!(await until(() => recentRows().includes('again.nc'), 1500))) bad.push(`(다) 풀린 뒤 연 파일을 넣지 않음(${recentRows().join(',')})`);
    await tick();
    if (b.removes !== 1 || b.clears) bad.push(`(라) 최근 문서 지우기 remove ${b.removes}(491차 — 가장 오래된 것 하나) · clear ${b.clears}`);
    expect([bad, recentRows(), uncaught]).toEqual([[], ['again.nc'], []]);
  });
});

/** 주석 줄(//·*·/* 로 시작)을 뺀 코드 줄 */
const codeLines = (f: string): string[] => read(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));

describe('소스 글(277차)', () => {
  it('(나)(다) 사용자가 고친 값의 쓰기는 공용 saveValue 한 길(설정·깎기 공구 표·보기), (라) 지우는 자리는 표 그대로, 최근 문서 남기기는 목록·내용을 한 거래에', () => {
    const bad: string[] = [];
    const sim = codeLines('src/app/sim.ts');
    if (sim.some((l) => /localStorage\.setItem\(/.test(l))) bad.push('sim.ts가 저장소에 바로 씀(saveValue 밖)');
    for (const want of ['saveValue(TOOLS_KEY', 'saveValue(PREF_KEY']) if (!sim.some((l) => l.includes(want))) bad.push(`sim.ts에 ${want} 없음`);
    if (!codeLines('src/app/settings.ts').some((l) => l.includes('saveValue(SETTINGS_KEY'))) bad.push('settings.ts saveSettings가 saveValue를 쓰지 않음');
    // 지우는 자리: localStorage removeItem·clear 0, IndexedDB delete·clear는 recent.ts의 사용자 지움·공유 자리(252차)·내용 없는 줄 뿐
    const dels: string[] = [];
    const walk = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : []));
    for (const f of walk('src/app')) for (const l of codeLines(f)) if (/\.removeItem\(|Storage\.clear\(|\.delete\((?:META|DATA|SHARE|IDBKeyRange)|\bs\.clear\(\)/.test(l)) dels.push(`${f}: ${l.trim()}`);
    const DELS = [
      'src/app/recent.ts: s.delete(META + id);',
      'src/app/recent.ts: s.delete(DATA + id);',
      'src/app/recent.ts: await run(\'readwrite\', (s) => s.clear());',
      'src/app/recent.ts: s.delete(SHARE + key);',
      'src/app/recent.ts: s.delete(IDBKeyRange.bound(SHARE, at(-6e5)));',
      'src/app/recent.ts: s.delete(IDBKeyRange.bound(at(6e5), `${SHARE}\\uffff`));',
    ];
    if (JSON.stringify(dels) !== JSON.stringify(DELS)) bad.push(`(라) 지우는 자리가 표와 다름: ${JSON.stringify(dels)}`);
    // 남기기: 내용·목록 put이 한 run(거래) 안 — 가득 차 abort되면 둘 다 없다(목록에 남은 것처럼 보이지 않음)
    const rec = read('src/app/recent.ts');
    const put = rec.slice(rec.indexOf('async put(entry, data)'), rec.indexOf('async touch(id, time)'));
    if ((put.match(/run\('readwrite'/g) ?? []).length !== 1 || !/s\.put\(blob, DATA \+ entry\.id\);\s*s\.put\(entry, META \+ entry\.id\);/.test(put)) bad.push('recent.ts put이 내용·목록을 한 거래에 넣지 않음');
    expect(bad).toEqual([]);
  });

  it('(B) 워크플로가 Node 20 판 액션을 쓰지 않는다 — uses마다 node24 판 이상(표 밖 액션은 판을 확인해 표에)', () => {
    // 2026-12 runs.using 확인(277차 progress 1B): checkout·setup-node v5, cache(restore·save) v5, upload-artifact v6(v5는 아직 node20), actions-gh-pages v4
    const MIN: Record<string, number> = {
      'actions/checkout': 5,
      'actions/setup-node': 5,
      'actions/cache': 5,
      'actions/cache/restore': 5,
      'actions/cache/save': 5,
      'actions/upload-artifact': 6,
      'peaceiris/actions-gh-pages': 4,
    };
    const bad: string[] = [];
    const dir = '.github/workflows';
    for (const f of readdirSync(join(ROOT, dir)).filter((n) => /\.ya?ml$/.test(n)))
      // 503차: 제3자 액션은 커밋 SHA로 고정하고 판은 덧말(`@<40자 SHA> # vN.N.N` — tests/app/evidence503) — 그 덧말의 큰 판으로 읽는다
      for (const m of read(`${dir}/${f}`).matchAll(/^\s*(?:-\s+)?uses:\s*([\w./-]+)@(?:v(\d+)|[0-9a-f]{40}\s+#\s*v(\d+))/gm)) {
        const v = m[2] ?? m[3];
        const min = MIN[m[1]!];
        if (min === undefined) bad.push(`${f}: ${m[1]}@v${v} — 표 밖(판의 runs.using을 확인해 MIN에)`);
        else if (Number(v) < min) bad.push(`${f}: ${m[1]}@v${v} — node20 판(${min} 이상)`);
      }
    expect(bad).toEqual([]);
  });

  it('(B) 283차 한글 글꼴 캐시: PR 휴대폰 검사 두 작업의 받기만 앞 이미지 판 머리(restore-keys)로도 받고, 남기기·main 배포 찾기·남기기·기준 받기는 정확한 열쇠 그대로', () => {
    // 워크플로를 단계로 나눠 noto-cjk 캐시 단계만(단계 앞 주석은 그 앞 단계 몫 — actions/cache 줄이 없는 단계는 빠짐)
    const steps = (f: string): string[] =>
      read(`.github/workflows/${f}`)
        .split(/\n(?=\s*- (?:name|uses):)/)
        .filter((s) => /noto-cjk/.test(s) && /actions\/cache\/(?:restore|save)@/.test(s));
    const exact = /key: \$\{\{ steps\.glyph-key\.outputs\.key \}\}/;
    const bad: string[] = [];
    const pr = steps('mobile-validation.yml');
    const restores = pr.filter((s) => /cache\/restore@/.test(s));
    if (restores.length !== 2 || restores.some((s) => !exact.test(s) || !/restore-keys: \$\{\{ steps\.glyph-key\.outputs\.prefix \}\}/.test(s)))
      bad.push(`mobile-validation 받기 ${restores.length}곳 — 둘 다 정확한 열쇠 + 앞 머리 restore-keys여야`);
    for (const s of [...pr.filter((x) => /cache\/save@/.test(x)), ...steps('deploy.yml')])
      if (/restore-keys/.test(s) || !exact.test(s)) bad.push(`정확한 열쇠만이어야: ${s.trim().split('\n')[0]}`);
    const prefixes = read('.github/workflows/mobile-validation.yml').split('echo "prefix=noto-cjk-${ImageOS:-}-$RUNNER_ARCH-" >> "$GITHUB_OUTPUT"').length - 1;
    if (prefixes !== 2) bad.push(`열쇠 단계 머리 출력 ${prefixes}곳(둘이어야)`);
    // 앞 판 파일을 받으면(cache-hit false) 스크립트가 캐시 길 — apt·묶기(새 열쇠로 남기기)는 받은 파일을 풀지 못할 때만
    if (!read('.github/korean-glyphs.sh').includes('if [ -s "$c/files.tar" ] && sudo tar -xpf "$c/files.tar" -C / && sudo fc-cache -s; then')) bad.push('korean-glyphs.sh 캐시 길 줄이 바뀜');
    expect(bad).toEqual([]);
  });
});
