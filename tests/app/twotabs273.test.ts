// @vitest-environment jsdom
/**
 * 273차: 같은 앱 두 탭(또는 홈 화면 앱 창 + 브라우저 탭) 견딤 — 한 탭이 기계·읽기 설정·깎기 공구 표·보기 설정·테마·단축키·패널 크기를 바꾸고,
 * 다른 탭이 다른 설정을 바꾸거나 파일을 열고 닫는다. 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통, 252차 꼴)에서
 * 「다른 탭」은 localStorage에 직접 쓰고 브라우저처럼 이 창에 `storage` 사건을 보낸다(jsdom은 같은 창에는 보내지 않는다 — 직접).
 * - (가) 이 탭이 다른 칸을 바꿔 저장해도 다른 탭이 바꾼 칸이 남는다(252차 mergeChanged — 고치기 전에도 통과, 굳힘).
 * - (나) 계산 결과를 바꾸는 설정(기계·읽기 설정 — 소요 시간, 깎기 공구 표·보기 설정 — 깎기)은 storage 사건으로 따라간다(273차 고침 — 고치기 전 실패).
 *   읽는 중(덮개)에 온 바뀜은 그 읽기를 버리지 않는다(건너뛰고 다음 바뀜에 통째 다시 읽음).
 * - (다) 최근 문서: 두 탭이 같은 저장(recent-memory 바탕 하나 — IndexedDB를 함께 쓰는 꼴)을 쓴다 — 다른 탭이 지운 기록은 「찾지 못해」, 더한 기록은 지우지 않음.
 * - (라) IndexedDB 여는 길(소스 글): 앱 recent.ts는 판 올림 닫기·막힘 거부, 서비스 워커(tools/sw-source.mjs)는 판 1 고정·거래 하나 뒤 finally 닫기.
 * 감사 표는 .runtime/r273/progress.md(S·P·T·K·N·R). 시험이 어긴 것 목록 전체를 메시지로 낸다. 파일 끝에 localStorage·전역 가짜를 되돌린다(19번 — 시계는 setupFiles도).
 */
import { File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync, statSync } from 'node:fs';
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
import { RecentStore, recentId } from '../../src/app/recent';
import { SETTINGS_KEY, defaultSettings, type NcSettings } from '../../src/app/settings';
import { THEME_KEY } from '../../src/app/theme';
import { CHAR_KEYS_KEY } from '../../src/app/keys';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const SAMPLE = new TextEncoder().encode(ncSampleProgram());
const SIM_KEY = 'opencad-nc.sim';
const TOOLS_KEY = 'opencad-nc.sim.tools';
const WIDTH_KEY = 'opencad-nc.panel.width';

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(242·252차 꼴), 깎기 요청은 받기만 ─────────────────────────
/** hold가 있으면 해석 답을 그 약속이 풀릴 때까지 미룬다(읽는 중 덮개를 붙잡아 둔다) */
const parse = { hold: null as Promise<void> | null };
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
    const run = (): void => {
      if (this.terminated) return;
      parseScope.to = this;
      try {
        parseScope.onmessage!({ data: msg });
      } catch (e) {
        this.onerror?.(new ErrorEvent('error', { message: `Uncaught ${(e as Error).name}: ${(e as Error).message}`, cancelable: true }));
      } finally {
        parseScope.to = null;
      }
    };
    // 읽는 중(덮개)을 붙잡는 시험: 풀릴 때까지 해석 답을 미룬다
    if (parse.hold) void parse.hold.then(() => setTimeout(run, 0));
    else setTimeout(run, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}

// ───────────────────────── 앱·다른 탭·관찰 ─────────────────────────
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
/** 조건이 설 때까지(마감 시간 — ci-guard 13번). 따라감을 기다리는 곳은 짧게(고치기 전에는 오지 않는다) */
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
const stored = (key: string): unknown => JSON.parse(localStorage.getItem(key) ?? 'null');
/** 다른 탭이 쓴 것: 저장소에 바로 쓰고 브라우저처럼 이 창에 storage 사건(다른 창이 쓴 열쇠·옛 값·새 값) */
function otherTab(key: string, v: unknown): void {
  const oldValue = localStorage.getItem(key);
  const newValue = typeof v === 'string' ? v : JSON.stringify(v);
  localStorage.setItem(key, newValue);
  window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage }));
}
const input = (label: string): HTMLInputElement | null => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
function typeNum(label: string, v: string): void {
  const el = input(label)!;
  el.value = v;
  el.dispatchEvent(new Event('change'));
}
interface SimPeek {
  prefs: { res: unknown; color: unknown; paths: unknown };
  userTools: Record<string, unknown>;
  setTool(r: { number: number }, patch: object): void;
}
const simOf = (app: NcViewerApp): SimPeek => (app as unknown as { sim: SimPeek }).sim;
const recentRows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
const errorsShown = (): string =>
  [document.querySelector<HTMLElement>('.start-error:not([hidden])')?.textContent ?? '', ...[...document.querySelectorAll('.toast')].map((t) => t.textContent ?? '')].filter(Boolean).join(' | ');
const bytes = (n: number): ArrayBuffer => SAMPLE.slice(0, n).buffer as ArrayBuffer;
const namesIn = (m: MemoryBackend): string[] => [...m.entries.values()].sort((a, b) => b.entry.time - a.entry.time).map((v) => v.entry.name);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  vi.stubGlobal('self', parseScope);
  await import('../../src/worker/parse.worker');
  vi.unstubAllGlobals();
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
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
  uncaught.length = 0;
});
afterEach(() => {
  parse.hold = null;
  localStorage.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('(가)·(나) 설정 — 다른 탭이 바꾼 것', () => {
  it('S1·S2: 다른 탭이 바꾼 급속 속도를 따라 다시 읽고(소요 시간·정보 탭 칸), 이 탭이 공구 교환 시간을 바꿔도 저장된 값에 둘 다 남는다', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    window.opencadApp!.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    expect(await until(() => !!input('급속 속도(mm/분)'))).toBe(true);
    const total0 = app.playbackInfo()!.total;
    const bad: string[] = [];
    otherTab(SETTINGS_KEY, { ...defaultSettings(), rapidFeedMm: 1000 });
    if (!(await until(() => app.settings.rapidFeedMm === 1000 && idle(app), 1500))) bad.push(`S1 설정을 따라가지 않음(이 탭 급속 속도 ${app.settings.rapidFeedMm})`);
    else {
      const total1 = app.playbackInfo()!.total;
      if (!(total1 > total0)) bad.push(`S1 다시 읽지 않음(소요 시간 ${total0} → ${total1})`);
      if (input('급속 속도(mm/분)')?.value !== '1000') bad.push(`S1 정보 탭 칸이 옛 값(${input('급속 속도(mm/분)')?.value})`);
    }
    // 이 탭: 다른 칸(공구 교환 시간)
    typeNum('공구 교환 시간(초)', '3');
    expect(await until(() => idle(app))).toBe(true);
    const s = stored(SETTINGS_KEY) as NcSettings;
    if (s.rapidFeedMm !== 1000 || s.toolChangeSec !== 3) bad.push(`S2 저장된 값이 두 바뀜을 다 지키지 않음(급속 ${s.rapidFeedMm} · 공구 교환 ${s.toolChangeSec})`);
    await tick();
    expect([bad, uncaught]).toEqual([[], []]);
  });

  it('P1~P4: 깎기를 켠 채 다른 탭이 바꾼 공구 표·보기 설정을 따라가고, 이 탭이 공구 2·경로 보이기를 바꿔도 저장된 값에 둘 다 남는다', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    await app.setSim(true);
    expect(await until(() => app.state().sim?.on === true)).toBe(true);
    const bad: string[] = [];
    otherTab(TOOLS_KEY, { 1: { diameter: 10 } });
    otherTab(SIM_KEY, { res: 512, color: 'stock', paths: false });
    await tick();
    const sim = simOf(app);
    if (JSON.stringify(sim.userTools) !== JSON.stringify({ 1: { diameter: 10 } })) bad.push(`P3 공구 표를 따라가지 않음(${JSON.stringify(sim.userTools)})`);
    if (JSON.stringify(sim.prefs) !== JSON.stringify({ res: 512, color: 'stock', paths: false })) bad.push(`P1 보기 설정을 따라가지 않음(${JSON.stringify(sim.prefs)})`);
    // 이 탭: 공구 2·경로 보이기
    sim.setTool({ number: 2 }, { kind: 'ball' });
    await app.setSim(true, { paths: true });
    await tick();
    const tools = stored(TOOLS_KEY);
    const prefs = stored(SIM_KEY);
    if (JSON.stringify(tools) !== JSON.stringify({ 1: { diameter: 10 }, 2: { kind: 'ball' } })) bad.push(`P4 공구 표가 두 바뀜을 다 지키지 않음(${JSON.stringify(tools)})`);
    if (JSON.stringify(prefs) !== JSON.stringify({ res: 512, color: 'stock', paths: true })) bad.push(`P2 보기 설정이 두 바뀜을 다 지키지 않음(${JSON.stringify(prefs)})`);
    await app.setSim(false);
    expect([bad, uncaught]).toEqual([[], []]);
  });

  it('T2·K2·N2: 값 하나 열쇠 — 다른 탭의 테마·패널 폭이 이 탭의 한 글자 단축키 바꿈 뒤에도 그대로', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    otherTab(THEME_KEY, 'dark');
    otherTab(WIDTH_KEY, '500');
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')].find((b) => b.textContent?.includes('한 글자 단축키'))!;
    item.click();
    await tick();
    expect([localStorage.getItem(THEME_KEY), localStorage.getItem(WIDTH_KEY), localStorage.getItem(CHAR_KEYS_KEY), uncaught]).toEqual(['dark', '500', 'off', []]);
  });

  it('S1 읽는 중: 파일을 읽는 사이(덮개) 온 설정 바뀜이 그 읽기를 버리지 않고, 덮개가 걷힌 뒤 온 바뀜은 따라간다', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    const bad: string[] = [];
    const file = new NodeFile([SAMPLE as Uint8Array<ArrayBuffer>], 'part.nc') as unknown as File;
    let release = (): void => {};
    parse.hold = new Promise<void>((r) => (release = r));
    const opening = app.openFile(file);
    const held = await until(() => app.state().busy);
    otherTab(SETTINGS_KEY, { ...defaultSettings(), toolChangeSec: 4 });
    parse.hold = null;
    release();
    expect(held).toBe(true);
    const opened = await within(opening, 3000);
    expect(await until(() => idle(app))).toBe(true);
    if (opened !== true || app.state().docName !== 'part.nc') bad.push(`읽던 파일을 버림(열기 ${String(opened)} · 문서 ${app.state().docName})`);
    otherTab(SETTINGS_KEY, { ...defaultSettings(), toolChangeSec: 5 });
    if (!(await until(() => app.settings.toolChangeSec === 5 && idle(app), 1500))) bad.push(`S1 덮개 뒤 바뀜을 따라가지 않음(공구 교환 ${app.settings.toolChangeSec})`);
    if (app.state().docName !== 'part.nc') bad.push(`따라간 뒤 문서가 바뀜(${app.state().docName})`);
    await tick();
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

describe('(다) 최근 문서 — 두 탭이 같은 저장을 함께 쓴다', () => {
  it('R1~R4: 다른 탭이 지운 기록을 이 탭의 옛 목록에서 열면 「찾지 못해」 — 목록은 다른 탭이 더한 기록과 함께 다시 그리고, 이 탭이 파일을 열어 남겨도 그 기록이 남는다', async () => {
    const T = Date.now();
    const shared = memoryBackend();
    const other = new RecentStore(shared);
    expect(await other.add('x.nc', bytes(40), T - 2000)).toBe(true);
    expect(await other.add('y.nc', bytes(50), T - 1000)).toBe(true);
    const app = makeApp(new RecentStore(shared));
    expect(await until(() => recentRows().length === 2)).toBe(true);
    const before = recentRows();
    // 다른 탭: x를 지우고 z를 남긴다
    expect(await other.remove(recentId('x.nc', 40))).toBe(true);
    expect(await other.add('z.nc', bytes(60), T)).toBe(true);
    [...document.querySelectorAll<HTMLButtonElement>('.recent-open')].find((b) => b.textContent?.includes('x.nc'))!.click();
    expect(await until(() => errorsShown().includes('찾지 못해'))).toBe(true);
    expect(await until(() => recentRows().length === 2 && !recentRows().includes('x.nc'))).toBe(true);
    const after = recentRows();
    // 이 탭이 파일을 열어 남긴다(넘침 정리 — 다른 탭의 z가 남는다)
    const file = new NodeFile([SAMPLE as Uint8Array<ArrayBuffer>], 'part.nc') as unknown as File;
    expect(await within(app.openFile(file), 3000)).toBe(true);
    expect(await until(() => namesIn(shared).includes('part.nc'))).toBe(true);
    await tick();
    expect([before, after, namesIn(shared), uncaught]).toEqual([['y.nc', 'x.nc'], ['z.nc', 'y.nc'], ['part.nc', 'z.nc', 'y.nc'], []]);
  });
});

describe('(라) IndexedDB 여는 길 — 소스 글', () => {
  function files(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(join(ROOT, dir))) {
      const p = `${dir}/${name}`;
      if (statSync(join(ROOT, p)).isDirectory()) out.push(...files(p));
      else if (/\.(ts|mjs|js)$/.test(name)) out.push(p);
    }
    return out;
  }
  it('R7·R8: 여는 곳은 앱 recent.ts와 서비스 워커 둘 — 앱은 판 올림 닫기·막힘 거부, 서비스 워커는 판 1 고정·거래 하나 뒤 finally 닫기, 지우기(deleteDatabase) 0', () => {
    const bad: string[] = [];
    const all = [...files('src'), ...files('tools')];
    const openers = all.filter((f) => /indexedDB/.test(read(f))).sort();
    if (JSON.stringify(openers) !== JSON.stringify(['src/app/recent.ts', 'tools/sw-source.mjs'])) bad.push(`IndexedDB 여는 파일 ${openers.join(', ')}`);
    const deletes = all.filter((f) => /deleteDatabase/.test(read(f)));
    if (deletes.length) bad.push(`deleteDatabase ${deletes.join(', ')}`);
    // 615차: 고치던 줄(edit-store.ts)도 recent.ts의 거래(run)로 읽고 쓴다 — 여는 곳은 그대로 하나
    const app = read('src/app/recent.ts');
    for (const line of ['const r = idb.open(dbName, 1);', 'db.onversionchange = () => db.close();', "r.onblocked = () => reject(new Error('IndexedDB blocked'));"])
      if (!app.includes(line)) bad.push(`recent.ts에 「${line}」 없음`);
    const sw = read('tools/sw-source.mjs');
    if (!sw.includes('indexedDB.open(RECENT_DB, 1)')) bad.push('서비스 워커가 판 1로 열지 않음');
    const opens = sw.split('await openRecent()').length - 1;
    const closes = sw.split(/\} finally \{\s*db\.close\(\);/).length - 1;
    if (opens !== 2 || closes !== opens) bad.push(`서비스 워커 연결 ${opens}·finally 닫기 ${closes}`);
    expect(bad).toEqual([]);
  });
});
