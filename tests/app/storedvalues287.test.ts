// @vitest-environment jsdom
/**
 * 287차: 저장된 값 읽기 견딤 — 사용자의 브라우저 저장소에는 앱이 지금 판에서 쓰지 않은 값이 있을 수 있다(옛 판 형식·잘려 남은 JSON·다른 판 탭이 쓴 값·
 * 개발자 도구로 고친 값 — 숫자 자리에 글·NaN·Infinity·음수, 좌표 자리에 객체·null, 묶음 자리에 배열·글, 수 MB 글·깊은 중첩).
 * 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통, 273·277차 꼴)을 저장소에 그 값을 넣고 세워
 * - (가) 오류 없이 기본값으로 열리는지(칸 하나가 이상하면 그 칸만 — 나머지는 살림), 화면 글·칸 값에 NaN·Infinity가 없는지, 이상한 값이 계산(공구 지름·선반 공구)에 드는지,
 * - (나) 읽기만으로 쓰지 않는지, 바꿀 때 다른 판 탭이 쓴 모르는 칸을 지우지 않는지, 앱이 망가진 값에서 만든 글자 칸을 쓰지 않는지,
 * - (다) 옛 판 형식(이름 바뀐 칸은 0 — 표는 .runtime/r287/progress.md, 선반 공구 표가 없던 판), (라) 다른 탭이 이상한 값을 쓴 storage 사건,
 * - (마) 수 MB 글·깊은 중첩 — 첫 화면 읽기 시간, 깊은 공구 칸이 있어도 다른 공구를 바꾸면 잡히지 않은 오류 없이 계산에 드는지
 * 를 본다. 시험이 어긴 것 목록 전체를 메시지로 낸다. 깎기 탭 시계는 useSimTimers(18번), 바꾼 Storage 프로토타입·전역 가짜·듣개는 파일 끝에 되돌린다(19번).
 */
import { readFileSync } from 'node:fs';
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
import { RecentStore, recentId, type RecentEntry } from '../../src/app/recent';
import { SETTINGS_KEY, defaultSettings, loadSettings, settingsOpenOptions, type NcSettings } from '../../src/app/settings';
import { THEME_KEY } from '../../src/app/theme';
import { CHAR_KEYS_KEY } from '../../src/app/keys';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const SIM_KEY = 'opencad-nc.sim';
const TOOLS_KEY = 'opencad-nc.sim.tools';
const WIDTH_KEY = 'opencad-nc.panel.width';
const SHEET_KEY = 'opencad-nc.panel.sheet';
const KEYS = [SETTINGS_KEY, SIM_KEY, TOOLS_KEY, THEME_KEY, CHAR_KEYS_KEY, WIDTH_KEY, SHEET_KEY];

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(273·277차 꼴), 깎기 요청은 받기만 ─────────────────────────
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

// ───────────────────────── 저장소 — 앱이 쓴 열쇠를 센다(시험이 넣는 값은 ORIG로 — 세지 않음) ─────────────────────────
const proto = Storage.prototype;
const ORIG = { setItem: proto.setItem };
const writes: string[] = [];
const seed = (k: string, v: string): void => ORIG.setItem.call(localStorage, k, v);
const raw = (k: string): string | null => localStorage.getItem(k);
const stored = (k: string): unknown => JSON.parse(raw(k) ?? 'null');
/** 이 탭이 쓴 앱 열쇠(읽기만으로는 0이어야) */
const ownWrites = (): string[] => writes.filter((k) => KEYS.includes(k));
/** 다른 탭이 쓴 것: 저장소에 바로 쓰고 브라우저처럼 이 창에 storage 사건 */
function otherTab(key: string, v: string): void {
  const oldValue = raw(key);
  seed(key, v);
  window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: v, storageArea: localStorage }));
}

// ───────────────────────── 앱·관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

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
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
const input = (label: string): HTMLInputElement | null => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
const menuItem = (role: string, text: string): HTMLElement => [...document.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find((b) => b.textContent?.includes(text))!;
interface SimRow {
  number: number;
  tool: { kind: string; diameter: number };
  diameterFrom: string;
}
interface SimPeek {
  prefs: { res: unknown; color: unknown; paths: unknown };
  userTools: Record<string, unknown>;
  rows: SimRow[];
  setTool(r: { number: number }, patch: object): void;
}
const simOf = (app: NcViewerApp): SimPeek => (app as unknown as { sim: SimPeek }).sim;
const toolRow = (app: NcViewerApp, n: number): string => {
  const r = simOf(app).rows.find((x) => x.number === n);
  return r ? `${r.tool.kind} Ø${r.tool.diameter} ${r.diameterFrom}` : '없음';
};
/** 보이는 글·입력 칸 값의 NaN·Infinity·[object 꼴 */
function junkOnScreen(): string[] {
  const out: string[] = [];
  const text = document.body.textContent ?? '';
  for (const m of text.matchAll(/NaN|Infinity|\[object/g)) out.push(`글 「${text.slice(Math.max(0, (m.index ?? 0) - 20), (m.index ?? 0) + 20)}」`);
  for (const i of document.querySelectorAll('input')) if (/NaN|Infinity|\[object/.test(i.value)) out.push(`칸 ${i.getAttribute('aria-label')} = ${i.value}`);
  return out;
}
async function openSample(app: NcViewerApp): Promise<boolean> {
  return (await within(app.openSample(), 3000)) === true && (await until(() => idle(app)));
}
async function openTab(app: NcViewerApp, tab: 'info' | 'sim', label: string): Promise<boolean> {
  window.opencadApp!.togglePanel(true);
  window.opencadApp!.setPanelTab(tab);
  return (await until(() => !!input(label))) && idle(app);
}
const deep = (n: number): string => `${'['.repeat(n)}${']'.repeat(n)}`;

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
    writes.push(k);
    ORIG.setItem.call(this, k, v);
  };
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  // 파일 끝: 바꾼 Storage 프로토타입·듣개를 되돌리고 저장소를 비운다(ci-guard 19번)
  proto.setItem = ORIG.setItem;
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
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
  writes.length = 0;
  uncaught.length = 0;
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('(가)(다) 첫 화면에서 읽는 값 — 꼴마다 그 칸만 기본값, 화면에 NaN·Infinity 0, 읽기만으로 쓰기 0', () => {
  it('S·H·K·Wd·Sh: 잘린 JSON·NaN 글자·숫자 칸에 글·1e999·음수·좌표 자리에 객체·null·선반 공구 표 자리에 배열·바깥이 글·배열, 옛 판(선반 공구 표 없던 판)', async () => {
    const OLD = '{"rapidFeedMm":4000,"toolChangeSec":2,"blockDelete":true,"checkToolNumbers":true,"dogleg":false,"offsetMm":[null,null,null],"referenceMm":[null,null,null],"limitMin":[null,null,null],"limitMax":[null,null,null],"toolSize":false}';
    const cases: [string, string, Partial<NcSettings>][] = [
      ['b 잘린 JSON', '{"rapidFeedMm":5000,"toolChangeSec":3,"offsetMm":[1,2', {}],
      ['d NaN 글자(JSON 아님)', '{"rapidFeedMm":NaN,"toolChangeSec":2}', {}],
      [
        'd 숫자 칸에 글·NaN 글·1e999·음수, 좌표 자리에 객체·null, 켬 칸에 글·수',
        '{"rapidFeedMm":"5000","toolChangeSec":"NaN","offsetMm":{"0":1,"1":2,"2":3},"referenceMm":null,"limitMin":[1e999,-5,"x"],"limitMax":[-1e999,null,10],"blockDelete":"true","dogleg":1,"toolSize":"yes","checkToolNumbers":0}',
        { limitMin: [null, -5, null], limitMax: [null, null, 10] },
      ],
      ['c 선반 공구 표 자리에 배열(차례가 공구 번호가 되면 안 됨)', '{"rapidFeedMm":4000,"latheTools":[{"radiusMm":0.4,"orientation":3},{"radiusMm":0.8,"orientation":2}]}', { rapidFeedMm: 4000 }],
      ['a 옛 판(선반 공구 표 없던 판 — 2598d92 앞)', OLD, { rapidFeedMm: 4000, toolChangeSec: 2, blockDelete: true }],
      ['c 바깥이 JSON 글', JSON.stringify('{"rapidFeedMm":4000}'), {}],
      ['c 바깥이 배열', '[{"rapidFeedMm":4000}]', {}],
    ];
    const bad: string[] = [];
    for (const [name, text, want] of cases) {
      localStorage.clear();
      writes.length = 0;
      const others: Record<string, string> = { [THEME_KEY]: 'DARK', [CHAR_KEYS_KEY]: 'OFF', [WIDTH_KEY]: '400px', [SHEET_KEY]: '-1' };
      seed(SETTINGS_KEY, text);
      for (const [k, v] of Object.entries(others)) seed(k, v);
      const app = makeApp();
      if (!(await openSample(app))) {
        bad.push(`${name}: 예제가 열리지 않음`);
        continue;
      }
      if (!(await openTab(app, 'info', '급속 속도(mm/분)'))) bad.push(`${name}: 정보 탭이 열리지 않음`);
      const expected = { ...defaultSettings(), ...want };
      if (JSON.stringify(app.settings) !== JSON.stringify(expected)) bad.push(`${name}: 설정 ${JSON.stringify(app.settings)} ≠ ${JSON.stringify(expected)}`);
      if (settingsOpenOptions(app.settings).machine?.latheToolsMm) bad.push(`${name}: 해석에 선반 공구 표가 들어감 ${JSON.stringify(settingsOpenOptions(app.settings).machine?.latheToolsMm)}`);
      const total = app.playbackInfo()?.total;
      if (!(typeof total === 'number' && Number.isFinite(total))) bad.push(`${name}: 소요 시간 ${String(total)}`);
      const panel = document.querySelector<HTMLElement>('.panel')!;
      const ui = [app.state().theme, menuItem('menuitemcheckbox', '한 글자 단축키').getAttribute('aria-checked'), panel.style.getPropertyValue('--panel-w'), panel.parentElement!.style.getPropertyValue('--sheet-h')];
      if (JSON.stringify(ui) !== JSON.stringify(['light', 'true', '', ''])) bad.push(`${name}: 테마·한 글자 키·패널 폭·시트 ${JSON.stringify(ui)}`);
      for (const j of junkOnScreen()) bad.push(`${name}: 화면 ${j}`);
      await tick();
      if (ownWrites().length) bad.push(`${name}: 읽기만으로 씀 ${ownWrites().join(', ')}`);
      if (raw(SETTINGS_KEY) !== text) bad.push(`${name}: 저장한 글이 바뀜`);
    }
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

describe('(가)(나)(마) 깎기 공구 표·보기 — 바깥·공구 칸 꼴', () => {
  it('T·P: 바깥이 배열이면 차례가 공구 번호가 되지 않고, 바깥이 JSON 글(20만 자)이면 글자마다 칸이 생기지 않으며, 망가진 공구는 그 공구만 — 바꾸면 그 공구 칸 묶음만 쓴다', async () => {
    const bad: string[] = [];
    const cases: [string, string, string][] = [
      ['바깥 배열', '[null,{"diameter":4}]', '"stock"'],
      ['바깥 JSON 글 20만 자', JSON.stringify('x'.repeat(200000)), JSON.stringify('y'.repeat(200000))],
    ];
    for (const [name, tools, prefs] of cases) {
      localStorage.clear();
      writes.length = 0;
      seed(TOOLS_KEY, tools);
      seed(SIM_KEY, prefs);
      const app = makeApp();
      if (!(await openSample(app))) {
        bad.push(`${name}: 예제가 열리지 않음`);
        continue;
      }
      const t0 = performance.now();
      await app.setSim(true);
      const ms = performance.now() - t0;
      if (!(await until(() => app.state().sim?.on === true))) bad.push(`${name}: 깎기가 켜지지 않음`);
      const sim = simOf(app);
      const keys = Object.keys(sim.userTools);
      if (keys.length) bad.push(`${name}: 공구 표 칸 ${keys.length}개(${keys.slice(0, 3).join(',')}…)`);
      if (toolRow(app, 1) !== 'flat Ø10 file') bad.push(`${name}: T1 ${toolRow(app, 1)}(파일 값 Ø10이어야)`);
      if (JSON.stringify(sim.prefs) !== JSON.stringify({ res: 'auto', color: 'depth', paths: true })) bad.push(`${name}: 보기 설정 ${JSON.stringify(sim.prefs)}`);
      if (await openTab(app, 'sim', 'T1 지름')) {
        const forget = [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '기억 지우기');
        if (!forget?.disabled) bad.push(`${name}: 기억한 공구가 없는데 「기억 지우기」가 켜짐`);
        for (const j of junkOnScreen()) bad.push(`${name}: 화면 ${j}`);
      } else bad.push(`${name}: 깎기 탭이 열리지 않음`);
      await app.setSim(false);
      await tick();
      if (ownWrites().length) bad.push(`${name}: 읽기만으로 씀 ${ownWrites().join(', ')}`);
      console.log(`287 (마) 깎기 켜기 ${name}: ${ms.toFixed(0)} ms`);
    }
    // 망가진 공구 칸: 그 공구만 기본값·파일 값, 바꾸면 그 공구는 칸 묶음으로(앱이 글자·차례 칸을 만들어 쓰지 않음), 다른 망가진 공구는 지우지 않음
    localStorage.clear();
    seed(TOOLS_KEY, '{"1":"junk","2":{"diameter":3,"kind":"ball"},"3":[8]}');
    const app = makeApp();
    if (!(await openSample(app))) bad.push('공구 칸: 예제가 열리지 않음');
    else {
      await app.setSim(true);
      const rows = [1, 2, 3].map((n) => toolRow(app, n));
      if (JSON.stringify(rows) !== JSON.stringify(['flat Ø10 file', 'ball Ø3 user', 'drill Ø8 file'])) bad.push(`공구 칸: 공구 표 ${JSON.stringify(rows)}`);
      simOf(app).setTool({ number: 1 }, { diameter: 5 });
      await tick();
      const t = stored(TOOLS_KEY) as Record<string, unknown> | null;
      if (JSON.stringify(t) !== JSON.stringify({ 1: { diameter: 5 }, 2: { diameter: 3, kind: 'ball' }, 3: [8] })) bad.push(`공구 칸: 바꾼 뒤 저장 ${JSON.stringify(t)}`);
      if (toolRow(app, 1) !== 'flat Ø5 user') bad.push(`공구 칸: 바꾼 T1 ${toolRow(app, 1)}`);
      await app.setSim(false);
    }
    await tick();
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

describe('(나)(다) 다른 판 탭이 쓴 모르는 칸 — 이 탭이 다른 칸을 바꿔도 남고, 아는 칸의 망가진 값은 고쳐 쓴다', () => {
  it('S·P·T: 새 판 칸(spindleMaxRpm·probe·tilt·flute)은 남고, 망가진 급속 속도 글은 기본값으로 고쳐 쓴다', async () => {
    seed(SETTINGS_KEY, JSON.stringify({ ...defaultSettings(), rapidFeedMm: 'fast', spindleMaxRpm: 12000, probe: { x: 1 } }));
    seed(SIM_KEY, JSON.stringify({ res: 512, color: 'stock', paths: true, tilt: 2 }));
    seed(TOOLS_KEY, JSON.stringify({ 1: { diameter: 10, flute: 4 } }));
    const app = makeApp();
    const bad: string[] = [];
    expect(await openSample(app)).toBe(true);
    if (JSON.stringify(app.settings) !== JSON.stringify(defaultSettings())) bad.push(`읽은 설정 ${JSON.stringify(app.settings)}`);
    app.setSettings({ ...app.settings, toolChangeSec: 3 });
    expect(await until(() => idle(app))).toBe(true);
    await app.setSim(false, { paths: false });
    simOf(app).setTool({ number: 2 }, { kind: 'ball' });
    await tick();
    const s = stored(SETTINGS_KEY);
    const wantS = { ...defaultSettings(), spindleMaxRpm: 12000, probe: { x: 1 }, toolChangeSec: 3 };
    if (JSON.stringify(s) !== JSON.stringify(wantS)) bad.push(`설정 저장 ${JSON.stringify(s)} ≠ ${JSON.stringify(wantS)}`);
    const p = stored(SIM_KEY);
    if (JSON.stringify(p) !== JSON.stringify({ res: 512, color: 'stock', paths: false, tilt: 2 })) bad.push(`깎기 보기 저장 ${JSON.stringify(p)}`);
    const t = stored(TOOLS_KEY);
    if (JSON.stringify(t) !== JSON.stringify({ 1: { diameter: 10, flute: 4 }, 2: { kind: 'ball' } })) bad.push(`공구 표 저장 ${JSON.stringify(t)}`);
    await tick();
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

describe('(라) 다른 탭이 이상한 값을 쓴 storage 사건 — 읽을 때와 같이 기본값, 이 탭은 쓰지 않는다', () => {
  it('S 잘린 JSON·P 글·T 배열·H 모르는 테마 — 설정 기본값·T1 파일 값·테마 그대로·쓰기 0·화면에 NaN 0', async () => {
    const app = makeApp();
    expect(await openSample(app)).toBe(true);
    await app.setSim(true);
    expect(await until(() => app.state().sim?.on === true)).toBe(true);
    const bad: string[] = [];
    writes.length = 0;
    otherTab(SETTINGS_KEY, '{"rapidFeedMm":5000,"toolChangeSec":"');
    otherTab(SIM_KEY, '"stock"');
    otherTab(TOOLS_KEY, '[null,{"diameter":4}]');
    otherTab(THEME_KEY, 'purple');
    await tick();
    expect(await until(() => idle(app))).toBe(true);
    if (JSON.stringify(app.settings) !== JSON.stringify(defaultSettings())) bad.push(`설정 ${JSON.stringify(app.settings)}`);
    const sim = simOf(app);
    if (Object.keys(sim.userTools).length) bad.push(`공구 표 칸 ${JSON.stringify(sim.userTools)}`);
    if (toolRow(app, 1) !== 'flat Ø10 file') bad.push(`T1 ${toolRow(app, 1)}(파일 값 Ø10이어야)`);
    if (JSON.stringify(sim.prefs) !== JSON.stringify({ res: 'auto', color: 'depth', paths: true })) bad.push(`보기 설정 ${JSON.stringify(sim.prefs)}`);
    if (app.state().theme !== 'light') bad.push(`테마 ${app.state().theme}`);
    if (await openTab(app, 'sim', 'T1 지름')) for (const j of junkOnScreen()) bad.push(`화면 ${j}`);
    await app.setSim(false);
    await tick();
    if (ownWrites().length) bad.push(`이 탭이 씀 ${ownWrites().join(', ')}`);
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

describe('(가) 최근 문서 — 앱이 받는 항목 값', () => {
  it('R: 파일 수가 Infinity·음수·글·객체·소수인 항목은 그 줄만 숨기고 항목은 보인다(2 이상의 정수는 그대로)', async () => {
    const m = memoryBackend();
    const T = Date.now();
    const filesOf: unknown[] = [Infinity, -3, 'abc', { n: 2 }, 1.5, 3];
    filesOf.forEach((files, i) => {
      const name = `r${i}.nc`;
      const entry = { id: recentId(name, 10), name, size: 10, time: T - i * 1000, files } as unknown as RecentEntry;
      m.entries.set(entry.id, { entry, data: new ArrayBuffer(10) });
    });
    makeApp(new RecentStore(m));
    const bad: string[] = [];
    if (!(await until(() => document.querySelectorAll('.recent-list .recent-name').length === filesOf.length))) bad.push(`목록 ${document.querySelectorAll('.recent-list .recent-name').length}줄`);
    const lines = [...document.querySelectorAll('.recent-files')].map((n) => n.textContent);
    if (JSON.stringify(lines) !== JSON.stringify(['파일 3개 작업'])) bad.push(`파일 수 줄 ${JSON.stringify(lines)}`);
    for (const j of junkOnScreen()) bad.push(`화면 ${j}`);
    await tick();
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

describe('(마) 수 MB 글·깊은 중첩', () => {
  it('첫 화면 읽기가 멈추지 않고 아는 칸은 살린다 — 깊은 공구 칸이 있어도 다른 공구를 바꾸면 잡히지 않은 오류 없이 계산에 들고, 깊은 칸만 빼고 써진다(505차)', async () => {
    const bad: string[] = [];
    const times: string[] = [];
    const big: [string, string][] = [
      ['설정 2 MB 글', JSON.stringify({ rapidFeedMm: 5000, note: 'x'.repeat(2_000_000) })],
      ['설정 20만 겹 중첩', `{"rapidFeedMm":5000,"x":${deep(200000)}}`],
    ];
    for (const [name, text] of big) {
      localStorage.clear();
      seed(SETTINGS_KEY, text);
      let t0 = performance.now();
      const s = loadSettings();
      const read1 = performance.now() - t0;
      t0 = performance.now();
      const app = makeApp();
      const make = performance.now() - t0;
      times.push(`${name} 읽기 ${read1.toFixed(0)} ms · 앱 세우기 ${make.toFixed(0)} ms`);
      if (s.rapidFeedMm !== 5000 || app.settings.rapidFeedMm !== 5000) bad.push(`${name}: 급속 속도 ${s.rapidFeedMm} · ${app.settings.rapidFeedMm}(5000을 살려야)`);
      if (read1 > 1000 || make > 2000) bad.push(`${name}: 읽기 ${read1.toFixed(0)} ms · 앱 세우기 ${make.toFixed(0)} ms(멈춤)`);
      if (!(await openSample(app))) bad.push(`${name}: 예제가 열리지 않음`);
      await tick();
      if (ownWrites().length) bad.push(`${name}: 읽기만으로 씀 ${ownWrites().join(', ')}`);
    }
    // 공구 표 한 칸(공구 9)이 20만 겹 중첩: 정보 탭 꼴로 T1 지름을 바꾼다(칸의 change — 앱 듣개가 던지면 창 error)
    localStorage.clear();
    const deepTools = `{"9":${deep(200000)}}`;
    seed(TOOLS_KEY, deepTools);
    const app = makeApp();
    expect(await openSample(app)).toBe(true);
    await app.setSim(true);
    if (!(await openTab(app, 'sim', 'T1 지름'))) bad.push('깊은 공구: 깎기 탭이 열리지 않음');
    else {
      const el = input('T1 지름')!;
      el.value = '5';
      el.dispatchEvent(new Event('change'));
      await tick();
      if (toolRow(app, 1) !== 'flat Ø5 user') bad.push(`깊은 공구: 바꾼 T1 ${toolRow(app, 1)}(계산에 들어야)`);
      // 505차(리드 결정 12-11 — SKP·STEP과 맞춤): 다시 쓸 수 없는 깊은 공구 칸은 그 칸만 빼고 바꾼 T1을 쓴다 — 287차는 쓰지 않고 한 번 알려(그 값을 지우지 않음)
      // 새로 고치면 바꾼 T1이 사라졌다. 기대를 새 동작으로 바꿈(깊은 칸은 어차피 다시 쓸 수 없어 지닐 수 없음)
      const kept = JSON.parse(raw(TOOLS_KEY) ?? '{}') as Record<string, { diameter?: number }>;
      if ('9' in kept || kept['1']?.diameter !== 5) bad.push(`깊은 공구: 저장 열쇠 ${Object.keys(kept).join(',')} · T1 ${JSON.stringify(kept['1'])}(깊은 공구 9만 빼고 바꾼 T1을 써야)`);
    }
    await app.setSim(false);
    await tick();
    console.log(`287 (마) ${times.join(' / ')}`);
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

describe('정적 글(287차)', () => {
  it('읽는 한 곳(storedObject — 칸 묶음만)·선반 공구 표 묶음만·바꿀 때 모르는 칸 남김·같은 값 견줌이 try 안·공구 바꿈은 칸 묶음만 펼침·최근 문서 파일 수 줄은 2 이상의 정수만', () => {
    const bad: string[] = [];
    const set = read('src/app/settings.ts');
    const sim = read('src/app/sim.ts');
    const app = read('src/app/app.ts');
    if (!set.includes('export function storedObject(text: string | null): Record<string, unknown> | null {')) bad.push('settings.ts storedObject 없음');
    if (!set.includes('const o = storedObject(text);')) bad.push('parseSettings가 storedObject로 읽지 않음');
    if (!set.includes('if (plain(v))')) bad.push('latheTools가 배열을 묶음으로 읽음');
    // 504차: 같은 뜻(날 값 위에 걸러 읽은 값) — 선반 공구 칸 안 모르는 칸을 얹으려 두 값을 이름(raw·s)에 담았다
    if (!set.includes('const raw = storedObject(t);') || !set.includes('return { ...raw, ...s };')) bad.push('saveSettings 읽기가 모르는 칸을 남기지 않음');
    const sv = set.slice(set.indexOf('export function saveValue('), set.indexOf('export function saveSettings('));
    const at = sv.indexOf('JSON.stringify(base) === JSON.stringify(now)');
    if (!(at > 0 && sv.indexOf('try {') >= 0 && sv.indexOf('try {') < at)) bad.push('saveValue 같은 값 견줌이 try 밖');
    // 584차: 공구 표 읽기는 작업 시트와 함께 쓰려고 faces.ts로 옮겼다(글자 그대로)
    const faces = read('src/app/faces.ts');
    if (!faces.includes('return { ...fallback, ...storedObject(localStorage.getItem(key)) } as T;')) bad.push('faces.ts readJson이 storedObject로 읽지 않음');
    if (/JSON\.parse\(/.test(sim + faces)) bad.push('sim.ts·faces.ts가 저장한 글을 따로 JSON.parse');
    if (!sim.includes('[k]: { ...(plain(was[k]) ? was[k] : {}), ...patch }')) bad.push('setTool이 칸 묶음이 아닌 공구를 펼침');
    if (!sim.includes('saveValue(PREF_KEY, this.prefs, was, () => ({ ...readJson(PREF_KEY, {}), ...readPrefs() }))')) bad.push('깎기 보기 쓰기가 모르는 칸을 남기지 않음');
    if (!app.includes('Number.isSafeInteger(e.files) && e.files! > 1 ?')) bad.push('최근 문서 파일 수 줄이 이상한 값을 보임');
    // 새 듣개 0(storage 듣개는 273차 하나 그대로)
    if (app.split("addEventListener('storage'").length - 1 !== 1) bad.push('storage 듣개 수가 바뀜');
    expect(bad).toEqual([]);
  });
});
