// @vitest-environment jsdom
/**
 * 513차(README 504차 「남음」 — 324차 판단 거리 나머지 둘 + 512차 다음 후보):
 * ① 상태 줄 contentinfo·코드 찾기 search 이름 없음 — 풀림, 같음: APG Landmark Regions는 contentinfo를 「Each page may have one」·최상위로 두고, 같은 역할이
 *   여럿일 때만 「each should have a unique label」. MDN ARIA search role 「If there is more than one search landmark role in a document, provide a label for each
 *   landmark」(하나뿐이면 이름을 요구하지 않음 — 역할 이름이 읽히므로 이름에 「찾기」를 다시 쓰지 않음). 앱은 구획 밖 footer 하나·role=search 하나이고, 찾기 칸에는
 *   이름이 있다 — 그 자리를 굳힌다(새 원문 0). 같은 역할 여럿·최상위 규칙은 landmarks324가 지킨다.
 * ② 「기본값으로」·「기억 지우기」 되돌리기 알림 24시간(512차 최근 문서와 같은 꼴): 누른 뒤 앞 값은 화면 칸·글·저장 어디에도 남지 않아 그 알림의 「되돌리기」가
 *   되살리는 유일한 길이다 — Understanding 2.2.1 「If the user has no other means of discovering the same information (or performing the same function)」 →
 *   「20 Hour Exception」(24시간). ✕·되돌리기·알림 넷 한도로 닫힘은 그대로. 세 자리가 dom.ts 상수 하나를 함께 쓴다(같은 셈 두 곳 0).
 *   진짜 앱(undo303 틀 — 가짜 뷰어·가짜 시계)과 소스 글 가드.
 * 어긴 것은 목록 전체를 메시지로 낸다. 파일 끝: 가짜 시계·전역 가짜·저장소를 되돌린다(ci-guard 18·19번 — 앱 시계는 tests/file-end-timers.ts·useSimTimers).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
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
import { RecentStore } from '../../src/app/recent';
import { SETTINGS_KEY, defaultSettings, type NcSettings } from '../../src/app/settings';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const H = 60 * 60 * 1000;
const DAY = 24 * H;
const TOOLS_KEY = 'opencad-nc.sim.tools';
const PROGRAM = 'G21 G90\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG0 Z5\nM30\n';
const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
/** 앱이 쓰는 원문(사전 열쇠) */
const UNDO = '되돌리기';
const RESET = '기계·읽기 설정을 기본값으로 돌렸습니다.';
const FORGOT = '기억한 공구 값을 지웠습니다.';

// ───────────────────────── 소스 글(파일마다 한 번 — setupcost341) ─────────────────────────
const texts = new Map<string, string>();
/** 주석 줄(//·/*·*)을 뺀 코드 글 */
function code(p: string): string {
  let t = texts.get(p);
  if (t === undefined) texts.set(p, (t = readFileSync(join(ROOT, p), 'utf8').replace(/^\s*(?:\/\/|\/?\*).*$/gm, '')));
  return t;
}
const count = (p: string, re: RegExp): number => [...code(p).matchAll(new RegExp(re.source, 'g'))].length;
const APP = 'src/app/app.ts';
const DOM = 'src/app/dom.ts';

// ───────────────────────── 앱·관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

/** 깎기 워커 대신: 받기만 한다 */
class IdleWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
}
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 조건을 마감 시간까지 기다린다(ci-guard 13번 — 고정 대기 0) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 0));
  }
  return true;
}
/** 가짜 시계 동안 앱의 약속 고리만 비운다(마이크로태스크만 — ci-guard 13번 예외) */
async function flush(): Promise<void> {
  for (let i = 0; i < 200; i++) await Promise.resolve();
}
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')?.hidden;
const button = (text: string): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text);
/** 첫 마디 글이 text인 알림(없으면 null) */
const toastOf = (text: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('.toasts > .toast')].find((t) => t.firstChild?.textContent === text) ?? null;
const undoOf = (t: HTMLElement | null): HTMLButtonElement | null => [...(t?.querySelectorAll<HTMLButtonElement>('.toast-act') ?? [])].find((b) => b.textContent === UNDO) ?? null;
const stored = (key: string): unknown => JSON.parse(localStorage.getItem(key) ?? 'null');
/** 화면에 보이는 글과 칸 값 모두 */
const shown = (): string => `${document.body.textContent ?? ''}\n${[...document.querySelectorAll<HTMLInputElement>('input, select, textarea')].map((i) => i.value).join('\n')}`;
interface SimPeek {
  userTools: Record<string, unknown>;
  setTool(r: { number: number }, patch: object): void;
}
const simOf = (app: NcViewerApp): SimPeek => (app as unknown as { sim: SimPeek }).sim;

// ───────────────────────── 「기본값으로」·「기억 지우기」 ─────────────────────────
const BEFORE: NcSettings = { ...defaultSettings(), rapidFeedMm: 4321, offsetMm: [101.25, 202.75, 303.125], limitMin: [-55.5, null, null] };
const BEFORE_SHOWN = ['4321', '101.25', '202.75', '303.125', '-55.5'];
const TOOLS = { 1: { diameter: 7.25 }, 2: { kind: 'ball' } };

/** 문서를 열고 앞 값을 넣은 뒤 정보 탭에서 「기본값으로」를 누를 수 있게 한다 */
async function settingsReady(): Promise<NcViewerApp> {
  const app = makeApp();
  expect(await app.openBuffer('remain513.nc', enc(PROGRAM))).toBe(true);
  app.setSettings(BEFORE);
  expect(await until(() => idle(app))).toBe(true);
  window.opencadApp!.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  expect(await until(() => idle(app) && !!button('기본값으로'))).toBe(true);
  return app;
}
/** 문서를 열고 깎기 탭에 공구 둘을 기억한 뒤 「기억 지우기」를 누를 수 있게 한다 */
async function toolsReady(): Promise<{ app: NcViewerApp; sim: SimPeek }> {
  const app = makeApp();
  expect(await app.openBuffer('remain513.nc', enc(PROGRAM))).toBe(true);
  await app.setSim(true);
  expect(await until(() => app.state().sim?.on === true)).toBe(true);
  const sim = simOf(app);
  sim.setTool({ number: 1 }, { diameter: 7.25 });
  sim.setTool({ number: 2 }, { kind: 'ball' });
  window.opencadApp!.togglePanel(true);
  window.opencadApp!.setPanelTab('sim');
  expect(await until(() => !!button('기억 지우기') && !button('기억 지우기')!.disabled)).toBe(true);
  return { app, sim };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  localStorage.clear();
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
  vi.stubGlobal('Worker', IdleWorker);
  localStorage.clear();
  uncaught.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('513차 ② 설정 「기본값으로」 되돌리기 알림 24시간(2.2.1 — 진짜 앱, 가짜 시계)', () => {
  it('D1 누른 바로 뒤 앞 값은 화면 글·칸 값·저장 어디에도 없다(알림의 되돌리기가 되살리는 유일한 길)', async () => {
    const app = await settingsReady();
    button('기본값으로')!.click();
    await flush();
    const left = BEFORE_SHOWN.filter((v) => shown().includes(v));
    expect([left, isDeepStrictEqual(app.settings, defaultSettings()), isDeepStrictEqual(stored(SETTINGS_KEY), defaultSettings()), !!undoOf(toastOf(RESET)), uncaught]).toEqual([[], true, true, true, []]);
  });

  it('S1 10초가 지나도·24시간 − 1초까지 「되돌리기」 알림이 남고, 누르면 앞 값이 돌아온다', async () => {
    const bad: string[] = [];
    const app = await settingsReady();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    button('기본값으로')!.click();
    await flush();
    if (!undoOf(toastOf(RESET))) bad.push('S1 누른 뒤 되돌리기 알림 없음');
    await vi.advanceTimersByTimeAsync(10_100);
    await flush();
    if (!undoOf(toastOf(RESET))) bad.push('S1 10.1초에 되돌리기 알림이 닫힘(24시간 남아야 — 앞 값을 되살릴 다른 길 없음)');
    await vi.advanceTimersByTimeAsync(DAY - 1000 - 10_100);
    await flush();
    const undo = undoOf(toastOf(RESET));
    if (!undo) bad.push('S1 24시간 − 1초에 되돌리기 알림 없음');
    else {
      undo.click();
      await flush();
    }
    vi.useRealTimers();
    if (undo && !(await until(() => isDeepStrictEqual(app.settings, BEFORE)))) bad.push(`S1 되돌린 설정 ${JSON.stringify(app.settings)}(앞 값이어야)`);
    if (undo && !isDeepStrictEqual({ ...defaultSettings(), ...(stored(SETTINGS_KEY) as object) }, BEFORE)) bad.push(`S1 되돌린 뒤 저장 ${JSON.stringify(stored(SETTINGS_KEY))}`);
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  it('S2 24시간 − 1초에 알림이 남고, 24시간이 지나면 닫히며 기본값 그대로', async () => {
    const bad: string[] = [];
    const app = await settingsReady();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    button('기본값으로')!.click();
    await flush();
    await vi.advanceTimersByTimeAsync(DAY - 1000);
    await flush();
    if (!undoOf(toastOf(RESET))) bad.push('S2 24시간 − 1초에 되돌리기 알림이 닫힘');
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    if (toastOf(RESET)) bad.push('S2 24시간 + 1초 뒤에도 알림이 남음');
    if (!isDeepStrictEqual(app.settings, defaultSettings()) || !isDeepStrictEqual(stored(SETTINGS_KEY), defaultSettings())) bad.push(`S2 시간이 지난 뒤 설정 ${JSON.stringify(app.settings)}(기본값 그대로여야)`);
    vi.useRealTimers();
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });
});

describe('513차 ② 깎기 공구 「기억 지우기」 되돌리기 알림 24시간(2.2.1 — 진짜 앱, 가짜 시계)', () => {
  it('D2 누른 바로 뒤 기억한 지름은 화면 글·칸 값에 없고 저장·기억도 빈다(알림의 되돌리기가 되살리는 유일한 길)', async () => {
    const { app, sim } = await toolsReady();
    button('기억 지우기')!.click();
    await flush();
    const got = [shown().includes('7.25'), stored(TOOLS_KEY), Object.keys(sim.userTools).length, !!undoOf(toastOf(FORGOT)), uncaught];
    await app.setSim(false);
    expect(got).toEqual([false, {}, 0, true, []]);
  });

  it('F1 10초가 지나도·24시간 − 1초까지 「되돌리기」 알림이 남고, 누르면 공구 기억이 돌아온다', async () => {
    const bad: string[] = [];
    const { app, sim } = await toolsReady();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    button('기억 지우기')!.click();
    await flush();
    if (!undoOf(toastOf(FORGOT))) bad.push('F1 누른 뒤 되돌리기 알림 없음');
    await vi.advanceTimersByTimeAsync(10_100);
    await flush();
    if (!undoOf(toastOf(FORGOT))) bad.push('F1 10.1초에 되돌리기 알림이 닫힘(24시간 남아야 — 기억한 공구 값을 되살릴 다른 길 없음)');
    await vi.advanceTimersByTimeAsync(DAY - 1000 - 10_100);
    await flush();
    const undo = undoOf(toastOf(FORGOT));
    if (!undo) bad.push('F1 24시간 − 1초에 되돌리기 알림 없음');
    else {
      undo.click();
      await flush();
    }
    vi.useRealTimers();
    if (undo && !(await until(() => isDeepStrictEqual(sim.userTools, TOOLS)))) bad.push(`F1 되돌린 공구 ${JSON.stringify(sim.userTools)}`);
    if (undo && !isDeepStrictEqual(stored(TOOLS_KEY), TOOLS)) bad.push(`F1 되돌린 뒤 저장 ${JSON.stringify(stored(TOOLS_KEY))}`);
    await app.setSim(false);
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  it('F2 24시간 − 1초에 알림이 남고, 24시간이 지나면 닫히며 지운 그대로', async () => {
    const bad: string[] = [];
    const { app } = await toolsReady();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    button('기억 지우기')!.click();
    await flush();
    await vi.advanceTimersByTimeAsync(DAY - 1000);
    await flush();
    if (!undoOf(toastOf(FORGOT))) bad.push('F2 24시간 − 1초에 되돌리기 알림이 닫힘');
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    if (toastOf(FORGOT)) bad.push('F2 24시간 + 1초 뒤에도 알림이 남음');
    if (!isDeepStrictEqual(stored(TOOLS_KEY), {})) bad.push(`F2 시간이 지난 뒤 공구 기억 ${JSON.stringify(stored(TOOLS_KEY))}({}여야)`);
    vi.useRealTimers();
    await app.setSim(false);
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });
});

describe('513차 ② 소스 글 — 되돌리기 알림 시간 상수 하나', () => {
  /** [무엇, 파일, 꼴, 수] — 근거가 기대는 소스 글 */
  const GUARDS: [string, string, RegExp, number][] = [
    ['G1 되돌리기 알림 시간 상수 — 24시간(dom.ts 하나)', DOM, /export const UNDO_MS = 24 \* 60 \* 60 \* 1000;/, 1],
    ['G2 undoToast가 늘 그 상수로', DOM, /toast\(message, 'info', UNDO_MS, \{ label: '되돌리기', run: undo \}\)/, 1],
    ['G3 앱에 따로 둔 최근 문서 시간 상수 0(같은 셈 두 곳 0)', APP, /RECENT_UNDO_MS/, 0],
    ['G4 설정 「기본값으로」 되돌리기 부름', 'src/app/panel-info.ts', /undoToast\('기계·읽기 설정을 기본값으로 돌렸습니다\.', \(\) => host\.setSettings\(\{ \.\.\.host\.settings, \.\.\.Object\.fromEntries\(back\) \}\)\);/, 1],
    ['G5 공구 「기억 지우기」 되돌리기 부름', 'src/app/sim.ts', /undoToast\('기억한 공구 값을 지웠습니다\.', \(\) => \{/, 1],
  ];
  it.each(GUARDS)('%s', (_what, file, re, n) => {
    expect(count(file, re)).toBe(n);
  });

  it('T 되돌리기 알림 시간은 20시간보다 길고 setTimeout 한도(2^31 − 1 ms) 안', () => {
    const m = /export const UNDO_MS = ([\d ]+(?:\* [\d ]+)*);/.exec(code(DOM));
    const ms = m ? m[1]!.split('*').reduce((a, b) => a * Number(b.trim()), 1) : 0;
    expect(ms).toBeGreaterThan(20 * H);
    expect(ms).toBeLessThanOrEqual(2 ** 31 - 1);
  });
});

describe('513차 ① 상태 줄 contentinfo·코드 찾기 search — 하나뿐이라 이름 없어도 됨(APG·MDN)', () => {
  /** 구획(article·aside·main·nav·section 또는 그 역할) 안이면 footer는 contentinfo가 아니다(HTML-AAM) */
  const SCOPED = 'article, aside, main, nav, section, [role="article"], [role="complementary"], [role="main"], [role="navigation"], [role="region"]';
  const named = (el: Element): boolean => el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby');

  it('L1 코드 탭: role=search는 하나이고 랜드마크 이름이 없으며, 그 안 찾기 칸은 이름 「코드에서 찾기」', async () => {
    const app = makeApp();
    expect(await app.openBuffer('remain513.nc', enc(PROGRAM))).toBe(true);
    window.opencadApp!.togglePanel(true);
    window.opencadApp!.setPanelTab('code');
    expect(await until(() => !!document.querySelector('.code-search'))).toBe(true);
    const marks = [...document.querySelectorAll('[role="search"], search')];
    const input = marks[0]?.querySelector('input');
    expect([marks.length, marks.map(named), input?.getAttribute('aria-label'), uncaught]).toEqual([1, [false], '코드에서 찾기', []]);
  });

  it('L2 구획 밖 footer(contentinfo)는 상태 줄 하나이고 이름이 없다(하나뿐 — 최상위)', async () => {
    const app = makeApp();
    expect(await app.openBuffer('remain513.nc', enc(PROGRAM))).toBe(true);
    const foots = [...document.querySelectorAll('footer, [role="contentinfo"]')].filter((f) => !f.parentElement?.closest(SCOPED));
    expect([foots.map((f) => `${f.localName}.${f.className}`), foots.map(named), uncaught]).toEqual([['footer.statusbar'], [false], []]);
  });

  const SITES: [string, string, RegExp, number][] = [
    ['L3 코드 찾기 묶음 role=search 한 자리(panel-late.ts)', 'src/app/panel-late.ts', /h\('div', \{ class: 'code-search', role: 'search' \}/, 1],
    ['L3 상태 줄 footer 한 자리(app.ts)', APP, /h\('footer', \{ class: 'statusbar'/, 1],
  ];
  it.each(SITES)('%s', (_what, file, re, n) => {
    expect(count(file, re)).toBe(n);
  });
});

describe('513차 셈이 헛돌지 않는다', () => {
  it('없는 꼴은 0, dom.ts 코드 글은 길다', () => {
    expect(count(DOM, /no-such-undo-toast-513/)).toBe(0);
    expect(code(DOM).length).toBeGreaterThan(1000);
  });
});
