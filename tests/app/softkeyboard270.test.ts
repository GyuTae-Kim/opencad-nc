// @vitest-environment jsdom
/**
 * 270차: 휴대폰 화면 자판(소프트 키보드) 견딤 — 글 칸에 초점이 가 자판이 열리면 보이는 화면(visual viewport)이 화면 높이의 40~50%로 준다
 * (iOS Safari·Android Chrome 108+는 레이아웃 그대로 보이는 화면만, resizes-content 환경은 레이아웃·100dvh·높이 질의까지). 감사 표는 .runtime/r270/progress.md F1·N1~N6·R1~R11.
 * - (가) 칸이 보통 흐름(휴대폰 아래 시트·넓은 화면 옆 패널)과 굴림 상자 안이라 브라우저가 보이는 화면을 밀어 칸을 자판 위로 낼 수 있다
 *   (정적 글 — position fixed 칸·시트 없음, 손가락 기기 칸 글자 16px — iOS 초점 확대 없음, viewport에 overlays-content 없음),
 * - (나) 칸 성질 표와 자판 꼴 ↔ 받는 부호(소수 자판 inputmode="decimal" = 음수를 받지 않는 칸, 기본 숫자 자판 = 음수를 받는 칸 — 119차),
 *   찾기는 대소문자 무시(자동 대문자 「T1」 = 「t1」),
 * - (다) 자판 Enter는 숫자 칸에서 앱이 먹지 않고(브라우저 change가 옴) 찾기 칸에서는 다음 찾기, 자판을 닫으면(change → blur) 값이 적용되고 친 글이 남는다,
 * - (라) 보이는 화면만 줄거나(visualViewport resize·scroll) 레이아웃까지 줄어(innerHeight·resize 사건·높이 질의 change·관찰자 알림) 휴대폰 경계를 넘어도
 *   패널·탭·초점 칸·친 글이 그대로. 대조: 창 resize에 패널을 닫는 듣개를 잠깐 달면 (라) 탐지가 잡는다.
 * 고칠 것 없음(어긴 것 0). 실제 앱(jsdom)·가짜 뷰어·같은 스레드 해석·깎기 실행기(255차 꼴), 화면·미디어 목록·관찰자 가짜는 247차 꼴.
 * 깎기 탭을 켜므로 useSimTimers()(ci-guard 18번), 기다림은 마감 안 조건(13번). 실기에서만 보이는 것(iOS 밀림·자판 높이·Android Enter 키 코드)은 progress 「실기 확인 거리」.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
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
import { loadPanelInfo } from '../../src/app/panel';
import { SimRunner } from '../../src/sim/runner';
import { ncSampleProgram } from '../../src/view/sample';
import { useSimTimers } from './sim-timers';

// ci-guard 18번: 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비운다(sim-timers.ts)
useSimTimers();

const ROOT = join(__dirname, '..', '..');

/** 워커 대신: 같은 실행기를 이 스레드에서(메시지는 다음 틱에 — 255차 꼴) */
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  private dead = false;
  private readonly runner = new SimRunner((msg) => setTimeout(() => !this.dead && this.onmessage?.({ data: msg }), 0), (run) => setTimeout(() => !this.dead && run(), 0));
  postMessage(msg: Parameters<SimRunner['handle']>[0]): void {
    if (!this.dead) this.runner.handle(msg);
  }
  terminate(): void {
    this.dead = true;
  }
}

/** Fanuc 선반(T0101 — 보정 구간이 쓰는 공구 T1의 노즈 R 칸이 정보 탭에 생김, 255차 꼴) */
const LATHE = `O1000\nG18 G21 G40 G99\nT0101\nG0 X80. Z5.\nG42 G1 X40. Z2. F0.2\nG1 Z-20.\nX60.\nG40 G0 X80.\nM30\n`;
const POS = '0보다 큰 수를 넣으십시오.';
const NONNEG = '0 이상의 수를 넣으십시오.';
const enc = new TextEncoder();

// ───────────────────────── 가짜 화면(폭·높이·손가락)·미디어 목록·관찰자·보이는 화면(247차 꼴) ─────────────────────────
const vp = { w: 390, h: 844, coarse: true };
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
/** 보이는 화면(visualViewport — jsdom에 없음): 자판이 열리면 높이가 줄고 브라우저가 밀면 offsetTop이 는다 */
class FakeVisualViewport extends EventTarget {
  width = 390;
  height = 844;
  offsetTop = 0;
  offsetLeft = 0;
  pageTop = 0;
  pageLeft = 0;
  scale = 1;
}
let vv = new FakeVisualViewport();
const innerWidth0 = window.innerWidth;
const innerHeight0 = window.innerHeight;
function setViewport(w: number, h: number, coarse: boolean): void {
  vp.w = w;
  vp.h = h;
  vp.coarse = coarse;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
  vv.width = w;
  vv.height = h;
  vv.offsetTop = 0;
}
/** resizes-content(레이아웃까지 줄어듦 — 옛 Chrome·WebView): 브라우저 차례대로 resize 사건 → 뒤집힌 미디어 목록 change → 관찰자 알림, 보이는 화면도 같이 */
function layoutResize(w: number, h: number, coarse: boolean): void {
  setViewport(w, h, coarse);
  window.dispatchEvent(new Event('resize'));
  vv.dispatchEvent(new Event('resize'));
  const flipped = mqls.filter((l) => {
    const m = mq(l.media);
    if (m === l.matches) return false;
    l.matches = m;
    return true;
  });
  for (const l of flipped) for (const fn of [...l.fns]) fn({ matches: l.matches, media: l.media });
  for (const r of [...ros]) r.fire();
}
/** resizes-visual(iOS Safari·Android Chrome 108+ 기본): 레이아웃·innerHeight·미디어 질의 그대로, 보이는 화면만 줄고 밀림 */
function visualOnly(h: number, offsetTop: number): void {
  vv.height = h;
  vv.offsetTop = offsetTop;
  vv.pageTop = offsetTop;
  vv.dispatchEvent(new Event('resize'));
  vv.dispatchEvent(new Event('scroll'));
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

// ───────────────────────── DOM 도우미(255차 꼴) ─────────────────────────
const until = async (ok: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — ci-guard 13번) */
const quiet = (quietMs = 30): Promise<void> =>
  new Promise((done) => {
    let t: ReturnType<typeof setTimeout>;
    const fin = (): void => {
      clearTimeout(t);
      clearTimeout(cap);
      mo.disconnect();
      done();
    };
    const mo = new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(fin, quietMs);
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(fin, quietMs);
    const cap = setTimeout(fin, 4000);
  });
/** 패널 몸통에서 이름으로 찾은 칸 */
const ctl = (label: string): HTMLInputElement => {
  const el = [...document.querySelectorAll<HTMLInputElement>('.panel-body input')].find((x) => x.getAttribute('aria-label') === label);
  if (!el) throw new Error(`칸 없음: ${label}`);
  return el;
};
const has = (label: string): boolean => [...document.querySelectorAll('.panel-body input')].some((x) => x.getAttribute('aria-label') === label);
const findInput = (): HTMLInputElement => document.querySelector<HTMLInputElement>('.code-search input')!;
const findCount = (): HTMLElement => document.querySelector<HTMLElement>('.code-search .find-count')!;
/** 자판을 여는 칸(range·checkbox·file·hidden·select 밖) */
const KEYBOARD = '.panel-body input:not([type="range"]):not([type="checkbox"]):not([type="file"]):not([type="hidden"])';
/** 칸 성질 한 줄: 이름 · type · inputmode · min · autocapitalize · spellcheck · enterkeyhint · autocomplete */
const traits = (el: HTMLInputElement): string =>
  [el.getAttribute('aria-label'), el.type, ...['inputmode', 'min', 'autocapitalize', 'spellcheck', 'enterkeyhint', 'autocomplete'].map((a) => el.getAttribute(a) ?? '-')].join(' · ');
/** 칸에 글을 치고(input) 자판을 닫거나 Enter(브라우저 change) */
function put(el: HTMLInputElement, v: string): void {
  el.focus();
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
/** 자판 Enter(검색·이동·완료 키)의 keydown — 앱이 막았는지 */
function enter(el: HTMLElement, init: KeyboardEventInit = {}): boolean {
  const ev = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(ev);
  return ev.defaultPrevented;
}
/** 찾기 칸에 글을 치고 250 ms 미룬 셈이 끝날 때까지 — 셈 글 */
async function typeFind(q: string): Promise<string> {
  const input = findInput();
  input.focus();
  findCount().textContent = '…';
  input.value = q;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await until(() => findCount().textContent !== '…');
  return findCount().textContent ?? '';
}

type Api = NonNullable<typeof window.opencadApp>;
async function start(o: { lathe?: boolean } = {}): Promise<{ app: NcViewerApp; api: Api }> {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!);
  const api = window.opencadApp!;
  if (o.lathe) expect(await api.open('l.nc', LATHE, { lathe: true, comp: true })).toBe(true);
  else expect(await app.openBuffer('opencad-sample.nc', enc.encode(ncSampleProgram()).buffer as ArrayBuffer)).toBe(true);
  await until(() => !!api.state.parsed);
  api.togglePanel(true);
  return { app, api };
}
async function settle(api: Api): Promise<void> {
  await until(() => !!api.state.parsed);
  await quiet();
}
const simDone = (api: Api): boolean => {
  const s = api.state.sim;
  return !!s && s.on && !s.computing && !!s.stats;
};
async function tab(api: Api, t: string, ready: () => boolean): Promise<void> {
  api.setPanelTab(t);
  await until(ready);
  await quiet();
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 255차 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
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
  vv = new FakeVisualViewport();
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
  setViewport(390, 844, true);
  vi.stubGlobal('matchMedia', matchMediaFake);
  vi.stubGlobal('ResizeObserver', FakeRO);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('Worker', FakeWorker);
  uncaught.length = 0;
  localStorage.clear();
  localStorage.setItem('opencad-nc.sim', JSON.stringify({ res: 256, color: 'depth', paths: true }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth0 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: innerHeight0 });
  delete (window as { visualViewport?: unknown }).visualViewport;
  localStorage.clear();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
});

describe('270차 화면 자판: 칸 성질·Enter·자판 닫기·보이는 화면이 줄어도 칸이 그대로', () => {
  it('(나) 칸 성질 표 — 소수 자판(음수 기호 없음) 칸은 음수를 받지 않고, 기본 숫자 자판 칸은 음수를 받으며, 찾기는 대소문자를 가리지 않는다', async () => {
    const t0 = Date.now();
    const { app, api } = await start();
    const rows: string[] = [];
    // 코드 탭: 찾기 칸(새 문서는 코드 탭)
    await tab(api, 'code', () => !!findInput());
    rows.push(...[...document.querySelectorAll<HTMLInputElement>(KEYBOARD)].map(traits));
    // 찾기: 자동 대문자가 바꾼 글(「T1」)과 친 글(「t1」)이 같은 결과
    const lower = await typeFind('t1');
    const upper = await typeFind('T1');
    const line = await typeFind(':12');
    expect([lower, upper === lower, lower === '없음' || lower === '', line], '찾기 대소문자·줄 가기').toEqual([lower, true, false, '']);
    // 정보 탭: 기계·읽기 설정
    await tab(api, 'info', () => has('급속 속도(mm/분)'));
    rows.push(...[...document.querySelectorAll<HTMLInputElement>(KEYBOARD)].map(traits));
    // 깎기 탭: 소재 범위·공구 표
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(() => simDone(api) && has('T3 끝 각(도)'));
    await quiet();
    rows.push(...[...document.querySelectorAll<HTMLInputElement>(KEYBOARD)].map(traits));
    // 503차: 좌표 칸에 뜻 있는 범위 min -100000(tests/app/evidence503)
    const XYZ = (k: string): string[] => ['X', 'Y', 'Z'].map((a) => `${k} — ${a} · number · - · -100000 · - · - · - · -`);
    expect(rows, '자판을 여는 칸의 성질(이름 · type · inputmode · min · autocapitalize · spellcheck · enterkeyhint · autocomplete)').toEqual([
      // 323차: 찾기 칸 자동 대문자 끔(autocapitalize off — 자동 고침 autocorrect off는 inputs323이 봄)
      '코드에서 찾기 · search · - · - · off · false · - · off',
      // 502차: 두 칸에 뜻 있는 범위 min(급속 1·공구 교환 0 — tests/app/evidence502)
      '급속 속도(mm/분) · number · decimal · 1 · - · - · - · -',
      '공구 교환 시간(초) · number · decimal · 0 · - · - · - · -',
      // 607차: 가속과 감속을 넣은 예상 시간
      ...['X', 'Y', 'Z'].map((a) => `축 가속도(mm/s²) — ${a} · number · decimal · 1 · - · - · - · -`),
      '모서리를 둥글리는 폭(mm) · number · decimal · 0 · - · - · - · -',
      ...XYZ('G54 원점의 기계 좌표(mm)'),
      ...XYZ('G28 기준점 기계 좌표(mm)'),
      ...XYZ('허용 범위 최소(mm)'),
      ...XYZ('허용 범위 최대(mm)'),
      // 619차: 절삭 조건의 한계(기준의 이름은 자유 글, 수는 모두 0보다 큼)
      '기준의 이름 · text · - · - · - · - · - · -',
      ...['절삭 속도 — 최소', '절삭 속도 — 최대', '날 하나의 이송 — 최소', '날 하나의 이송 — 최대', '축 방향 절입의 최대(지름의 배수)', '옆 방향 절입의 최대(지름의 배수)', '드릴의 절삭 속도 — 최소', '드릴의 절삭 속도 — 최대', '드릴의 회전당 이송 — 최소', '드릴의 회전당 이송 — 최대'].map((k) => `${k} · number · decimal · 0 · - · - · - · -`),
      ...['X 범위', 'Y 범위', 'Z 범위(바닥 ~ 윗면)'].flatMap((k) => ['최소', '최대'].map((m) => `${k} — ${m} · number · - · - · - · - · - · -`)),
      // 619차: 날 수는 정수라 숫자 자판
      'T1 지름 · number · decimal · 0 · - · - · - · -',
      'T1 날 수 · number · numeric · 1 · - · - · - · -',
      'T2 지름 · number · decimal · 0 · - · - · - · -',
      'T2 날 수 · number · numeric · 1 · - · - · - · -',
      'T3 지름 · number · decimal · 0 · - · - · - · -',
      'T3 끝 각(도) · number · decimal · 0 · - · - · - · -',
      'T3 끝 지름 · number · decimal · 0 · - · - · - · -',
      'T3 날 수 · number · numeric · 1 · - · - · - · -',
      // 576차: 자루·홀더 치수 표
      ...['T1', 'T2', 'T3'].flatMap((t) => ['날 길이', '자루 지름', '홀더까지', '홀더 지름'].map((k) => `${t} ${k} · number · decimal · 0 · - · - · - · -`)),
    ]);

    // 자판 꼴 ↔ 받는 부호: 소수 자판 칸에 「-3」(다른 자판·붙여 넣기)은 받지 않는 값(aria-invalid·받는 꼴 글), 기본 숫자 자판 칸은 받는다
    const bad: string[] = [];
    const sign = async (label: string, want: 'reject' | 'accept', msg?: string): Promise<void> => {
      const el = ctl(label);
      put(el, '-3');
      const inv = el.getAttribute('aria-invalid');
      const id = el.getAttribute('aria-describedby');
      const said = id ? (document.getElementById(id)?.textContent ?? null) : null;
      const got = inv === 'true' ? 'reject' : 'accept';
      if (got !== want || (want === 'reject' && said !== msg)) bad.push(`${label}: ${el.getAttribute('inputmode') ?? '기본'} 자판인데 -3 ${got} (${said})`);
    };
    for (const label of ['T1 지름', 'T2 지름', 'T3 지름', 'T3 끝 각(도)', 'T1 날 길이', 'T2 홀더 지름']) await sign(label, 'reject', POS);
    await sign('X 범위 — 최소', 'accept');
    await until(() => simDone(api));
    await quiet();
    expect(ctl('X 범위 — 최소').value, '받은 음수 소재 범위').toBe('-3');
    await tab(api, 'info', () => has('급속 속도(mm/분)'));
    await sign('급속 속도(mm/분)', 'reject', POS);
    await sign('공구 교환 시간(초)', 'reject', NONNEG);
    await sign('축 가속도(mm/s²) — X', 'reject', POS);
    await sign('모서리를 둥글리는 폭(mm)', 'reject', NONNEG);
    await sign('G54 원점의 기계 좌표(mm) — X', 'accept');
    await settle(api);
    expect(app.settings.offsetMm[0], '받은 음수 G54 X').toBe(-3);
    await sign('허용 범위 최소(mm) — Z', 'accept');
    await settle(api);
    expect(bad, '자판 꼴과 받는 부호가 어긋난 칸').toEqual([]);

    // 선반 노즈 R(소수 자판): 선반 문서의 정보 탭(깎기는 끄고 연다)
    await api.setSim(false);
    expect(await api.open('l.nc', LATHE, { lathe: true, comp: true })).toBe(true);
    await until(() => !!api.state.parsed);
    await tab(api, 'info', () => has('T1 노즈 R(mm)'));
    expect(traits(ctl('T1 노즈 R(mm)'))).toBe('T1 노즈 R(mm) · number · decimal · 0 · - · - · - · -');
    await sign('T1 노즈 R(mm)', 'reject', POS);
    expect([bad, uncaught]).toEqual([[], []]);
    console.info(`270차 (나) 칸 성질·부호: ${Date.now() - t0} ms`);
  });

  it('(다) 자판 Enter·자판 닫기: 찾기 칸 Enter는 다음 찾기, 숫자 칸 Enter는 앱이 먹지 않고 change로 적용, 자판을 닫으면(change → blur) 값이 남는다', async () => {
    const t0 = Date.now();
    const { app, api } = await start();
    const bad: string[] = [];
    // 찾기 칸: 자판 「검색」 키(Enter) → 다음 찾기(셈 글 1/N·고른 줄), 초점은 칸 그대로(자판이 열린 채 다음으로)
    await tab(api, 'code', () => !!findInput());
    const n = await typeFind('t2');
    const input = findInput();
    const took = enter(input);
    const first = api.state.selLine;
    if (!took || first < 0 || !/^1\//.test(findCount().textContent ?? '') || document.activeElement !== input) bad.push(`찾기 Enter: 막음 ${took} 줄 ${first} 셈 ${findCount().textContent} 초점 ${document.activeElement === input}`);
    // 조합 중 Enter(Android 입력기 keyCode 229 — 249차)는 다음 찾기가 아니다
    const composingTook = enter(input, { isComposing: true });
    if (composingTook || api.state.selLine !== first) bad.push(`조합 중 Enter가 찾기를 넘김(줄 ${first} → ${api.state.selLine})`);
    // 자판 닫기(blur): 친 글·셈 그대로
    input.blur();
    await quiet();
    if (input.value !== 't2' || !input.isConnected || !findCount().textContent) bad.push(`찾기 자판 닫기: 글 ${input.value} 셈 ${findCount().textContent}`);
    expect(n).not.toBe('없음');

    // 정보 탭 숫자 칸: Enter keydown은 앱이 막지 않고(막으면 브라우저가 Enter에 change를 내지 않음) 초점 그대로 → change로 적용
    await tab(api, 'info', () => has('급속 속도(mm/분)'));
    const rapid = ctl('급속 속도(mm/분)');
    rapid.focus();
    rapid.value = '1234';
    rapid.dispatchEvent(new Event('input', { bubbles: true }));
    if (enter(rapid) || document.activeElement !== rapid) bad.push('급속 속도 Enter를 앱이 먹음');
    rapid.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(api);
    if (app.settings.rapidFeedMm !== 1234) bad.push(`급속 속도 Enter 뒤 ${app.settings.rapidFeedMm}`);
    // 자판 닫기: 브라우저는 change 다음 blur — 적용되고 다시 그린 칸에 같은 값
    const gx = ctl('G54 원점의 기계 좌표(mm) — X');
    gx.focus();
    gx.value = '-5';
    gx.dispatchEvent(new Event('input', { bubbles: true }));
    gx.dispatchEvent(new Event('change', { bubbles: true }));
    gx.blur();
    await settle(api);
    if (app.settings.offsetMm[0] !== -5 || ctl('G54 원점의 기계 좌표(mm) — X').value !== '-5') bad.push(`G54 X 자판 닫기 뒤 ${app.settings.offsetMm[0]} · ${ctl('G54 원점의 기계 좌표(mm) — X').value}`);

    // 깎기 탭 숫자 칸: Enter·자판 닫기 같은 꼴
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(() => simDone(api) && has('T1 지름'));
    await quiet();
    const xmin = ctl('X 범위 — 최소');
    xmin.focus();
    xmin.value = '-90';
    xmin.dispatchEvent(new Event('input', { bubbles: true }));
    if (enter(xmin) || document.activeElement !== xmin) bad.push('소재 X 최소 Enter를 앱이 먹음');
    xmin.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => simDone(api));
    await quiet();
    if (ctl('X 범위 — 최소').value !== '-90') bad.push(`소재 X 최소 Enter 뒤 ${ctl('X 범위 — 최소').value}`);
    const dia = ctl('T1 지름');
    dia.focus();
    dia.value = '8';
    dia.dispatchEvent(new Event('input', { bubbles: true }));
    dia.dispatchEvent(new Event('change', { bubbles: true }));
    dia.blur();
    await until(() => simDone(api));
    await quiet();
    const saved = JSON.parse(localStorage.getItem('opencad-nc.sim.tools') ?? '{}') as Record<string, { diameter?: number }>;
    if (saved['1']?.diameter !== 8 || ctl('T1 지름').value !== '8') bad.push(`T1 지름 자판 닫기 뒤 ${saved['1']?.diameter} · ${ctl('T1 지름').value}`);
    expect([bad, uncaught]).toEqual([[], []]);
    console.info(`270차 (다) Enter·자판 닫기: ${Date.now() - t0} ms`);
  });

  it('(라) 자판이 열려 보이는 화면만 줄거나(iOS·Android Chrome) 레이아웃까지 줄어도(resizes-content — 손가락 태블릿 가로는 휴대폰 경계를 넘음) 패널·탭·초점 칸·친 글이 그대로', async () => {
    const t0 = Date.now();
    const { api } = await start();
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(() => simDone(api) && has('X 범위 — 최소'));
    await quiet();
    const panelEl = (): HTMLElement => document.querySelector<HTMLElement>('.panel')!;
    const SPOTS: { name: string; tab: string; ready: () => boolean; el: () => HTMLInputElement; typed: string }[] = [
      { name: '코드 찾기', tab: 'code', ready: () => !!findInput(), el: findInput, typed: 'G43' },
      { name: '정보 탭 급속 속도', tab: 'info', ready: () => has('급속 속도(mm/분)'), el: () => ctl('급속 속도(mm/분)'), typed: '1500' },
      { name: '깎기 탭 소재 X 최소', tab: 'sim', ready: () => has('X 범위 — 최소'), el: () => ctl('X 범위 — 최소'), typed: '-7' },
    ];
    /** 지금 어긋난 것(패널 닫힘·탭 바뀜·칸 떼어짐·초점 빠짐·친 글 바뀜·잡히지 않은 예외) */
    const probe = (s: (typeof SPOTS)[number], el: HTMLInputElement): string[] => {
      const out: string[] = [];
      if (!api.state.panelOpen || panelEl().hidden) out.push('패널 닫힘');
      if (api.state.panelTab !== s.tab) out.push(`탭 ${api.state.panelTab}`);
      if (!el.isConnected) out.push('칸 떼어짐');
      if (document.activeElement !== el) out.push(`초점 ${(document.activeElement as HTMLElement | null)?.className || document.activeElement?.tagName}`);
      if (el.value !== s.typed) out.push(`친 글 ${el.value}`);
      out.push(...uncaught.splice(0));
      return out;
    };
    /** 칸에 초점을 주고 친 뒤(아직 적용 전 — 자판이 열린 채) 자판 열기·닫기를 흉내 내 어긋난 것을 모은다 */
    const run = async (label: string, open: () => void, close: () => void, only?: string): Promise<string[]> => {
      const out: string[] = [];
      for (const s of SPOTS) {
        if (only && s.name !== only) continue;
        await tab(api, s.tab, s.ready);
        const el = s.el();
        el.focus();
        el.value = s.typed;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        open();
        await quiet();
        out.push(...probe(s, el).map((x) => `${label} 열림 · ${s.name}: ${x}`));
        close();
        await quiet();
        out.push(...probe(s, el).map((x) => `${label} 닫힘 · ${s.name}: ${x}`));
        el.blur();
      }
      return out;
    };
    const bad: string[] = [];
    // ① iOS Safari·Android Chrome 108+(resizes-visual): 휴대폰 세로 390×844 — 보이는 화면 844 → 470, 브라우저가 칸을 내려고 300 밀기
    bad.push(...(await run('보이는 화면만(세로)', () => visualOnly(470, 300), () => visualOnly(844, 0))));
    // ② resizes-content(옛 Chrome·WebView): 휴대폰 세로 레이아웃 844 → 470(시트 낮은 높이 덩이 — 186차)
    bad.push(...(await run('레이아웃(세로)', () => layoutResize(390, 470, true), () => layoutResize(390, 844, true))));
    // ③ 손가락 태블릿 가로 1280×800(넓은 화면 — 옆 패널): resizes-content면 800 → 430이 (pointer: coarse) and (max-height: 499.98px)라 휴대폰 경계를 넘는다
    layoutResize(1280, 800, true);
    await quiet();
    const phoneQuery = mqls.find((l) => l.media.includes('(pointer: coarse) and (max-height: 499.98px)') && l.fns.size > 0);
    bad.push(...(await run('레이아웃(태블릿 가로)', () => layoutResize(1280, 430, true), () => layoutResize(1280, 800, true))));
    // 같은 자판 열기가 잇달아 와도(브라우저가 자판 애니메이션 동안 여러 번) 그대로
    bad.push(...(await run('잇달아(태블릿 가로)', () => [700, 600, 500, 430].forEach((h) => layoutResize(1280, h, true)), () => [500, 800].forEach((h) => layoutResize(1280, h, true)))));
    expect(phoneQuery, '앱이 듣는 휴대폰 질의(높이 조건 — 자판으로 켜질 수 있음)').toBeTruthy();
    expect(bad, '자판이 열리고 닫힐 때 어긋난 것').toEqual([]);

    // 대조: 창 resize에 패널을 닫는 듣개(어기는 꼴)를 잠깐 달면 위 탐지가 잡는다
    const closeOnResize = (): void => api.togglePanel(false);
    window.addEventListener('resize', closeOnResize);
    const caught = await run('대조', () => layoutResize(1280, 430, true), () => layoutResize(1280, 800, true), '정보 탭 급속 속도');
    window.removeEventListener('resize', closeOnResize);
    expect(caught.some((x) => x.includes('패널 닫힘')), caught.join('\n')).toBe(true);
    console.info(`270차 (라) 보이는 화면·레이아웃 줄어듦: ${Date.now() - t0} ms`);
  });

  it('(가) 정적 글: 칸·시트가 보통 흐름(position fixed 아님)과 굴림 상자 안, 손가락 기기 칸 글자 16px(iOS 초점 확대 없음), 앱 높이 100dvh, viewport가 자판을 덮어 두지 않음', () => {
    const css = readFileSync(join(ROOT, 'src/app/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    /** 미디어 덩이 머리(정확한 글)마다 안 글 */
    const blocks = (head: string): string[] => {
      const out: string[] = [];
      let at = css.indexOf(`${head} {`);
      while (at >= 0) {
        let i = css.indexOf('{', at) + 1;
        const from = i;
        for (let depth = 1; depth > 0 && i < css.length; i++) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
        out.push(css.slice(from, i - 1));
        at = css.indexOf(`${head} {`, i);
      }
      return out;
    };
    /** 글 안의 규칙(선택자 → 선언) — 미디어 덩이 안 규칙도 */
    const rules = (text: string): [string, string][] => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1]!.trim(), m[2]!]);
    const decl = (text: string, sel: string): string[] => rules(text).filter(([s]) => s.split(',').map((x) => x.trim()).includes(sel)).map(([, d]) => d);
    const bad: string[] = [];
    // 앱 높이: 100vh 뒤 100dvh(브라우저 막대에 맞음 — 자판은 브라우저 밀기)
    if (!decl(css, '#app').some((d) => /height: 100vh;\s*height: 100dvh;/.test(d))) bad.push('#app 100dvh 없음');
    // 휴대폰 아래 시트: 작업 영역 flex column 안 보통 흐름(--sheet-h), 패널 규칙 어디에도 position fixed·absolute 없음
    const phone = blocks('@media (max-width: 759.98px)').join('\n');
    if (!decl(phone, '.workspace').some((d) => /flex-direction: column/.test(d))) bad.push('휴대폰 작업 영역 column 아님');
    if (!decl(phone, '.panel').some((d) => /height: var\(--sheet-h, 46%\)/.test(d))) bad.push('휴대폰 시트 높이 없음');
    // 560차: 시트 손잡이(칸 아님 — 투명한 14px, 자리 0)는 시트를 굴려도 시트 맨 위에 붙는다(화면이 아니라 시트 안이라 자판과 상관없음)
    for (const [sel, d] of rules(css))
      if (sel !== '.panel-grip' && /position:\s*(fixed|sticky)/.test(d) && /\.panel|\.code-search|\.num-input|\.sim-pair|\.prop-row/.test(sel)) bad.push(`칸·시트가 ${d.match(/position:\s*\w+/)![0]} — ${sel}`);
    for (const [sel, d] of rules(css)) if (/position:\s*absolute/.test(d) && /^\.panel(-body)?$|\.code-search$|\.num-input$/.test(sel)) bad.push(`칸·시트가 absolute — ${sel}`);
    // 굴림 상자: 탭 몸통(정보·공구·깎기)은 굴림, 코드 탭은 찾기 막대(줄지 않음) + 코드 목록
    if (!decl(css, '.panel-body').some((d) => /overflow: auto/.test(d))) bad.push('탭 몸통 굴림 상자 아님');
    if (!decl(css, '.code-search').some((d) => /flex: none/.test(d))) bad.push('찾기 막대가 줄어듦');
    // 손가락 기기: 칸 글자 16px(iOS Safari는 16px보다 작은 칸에 초점이 가면 화면을 확대해 시트·칸 자리를 흔든다)
    const coarse = blocks('@media (pointer: coarse)').join('\n');
    for (const sel of ['.code-search input', '.num-input']) if (!decl(coarse, sel).some((d) => /font-size: 16px/.test(d))) bad.push(`손가락 기기 ${sel} 16px 아님`);
    // viewport: 자판을 내용 위에 덮어 두는 overlays-content가 아니고 확대를 막지 않음
    const meta = /<meta name="viewport" content="([^"]+)"/.exec(readFileSync(join(ROOT, 'index.html'), 'utf8'))?.[1] ?? '';
    if (!meta.includes('width=device-width') || /overlays-content|user-scalable=no|maximum-scale/.test(meta)) bad.push(`viewport ${meta}`);
    expect(bad).toEqual([]);
  });
});
