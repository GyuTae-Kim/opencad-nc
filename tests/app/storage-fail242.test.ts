// @vitest-environment jsdom
/**
 * 242차: 저장소 실패 견딤 — 브라우저 저장소가 막히거나(사생활 보호 창·저장소 끔·iframe — `localStorage`라는 이름에 닿기만 해도 SecurityError, IndexedDB 게터·open이
 * 던지거나 onerror·onblocked·versionchange로 끝남) 가득 차거나(setItem·put이 QuotaExceededError) 깨져도(JSON 아님·다른 꼴·범위 밖 수) 실제 앱(jsdom·가짜 뷰어·
 * 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로, 241차 꼴)이 (가) 잡히지 않은 예외·약속 거부 없이, (나) 파일 열기·예제 열기·깎기 켜기·최근 문서 열기를 그대로 하고,
 * (다) 설정(테마·기계·읽기 설정·한 글자 단축키·패널·깎기 보기)은 기본값으로 쓰이고 바꾸면 이 창에서 듣고, (라) 최근 문서가 실패하면 알림 글 또는 조용한 빈 목록이며
 * 덮개·바쁨이 남지 않고, (마) 깨진 값은 기본값·범위로 바꾸는지 본다. 감사 표는 .runtime/r242/progress.md와 같은 번호(L·I).
 * 가짜 저장소는 이 파일 안에 작게(새 의존성 없음). 저부하: 큰 파일을 저장하지 않고(가득 참은 가짜로), 깨진 격자 칸 수로 깎기를 돌리지 않는다(자르는지 먼저 보고,
 * 고를 수 있는 값일 때만 켠다 — 깎기 워커는 가짜라 계산하지 않는다).
 * - 고친 것: L4 저장소가 기억하지 못하면 이 창에서 고른 테마를 시스템 테마 바뀜이 덮었다, L10 깎기 보기 설정을 거르지 않았다(해상도 무한대면 격자 고르기가 끝나지 않고,
 *   글이면 격자 배열 RangeError), I5 최근 문서 목록의 깨진 항목(시각이 날짜 범위 밖이면 시각 글 RangeError가 잡히지 않았고, 이름이 글이 아니면 목록이 통째로 비었다).
 * 시험이 끝나면 저장소 전역(localStorage·indexedDB·IDBKeyRange)을 처음 꼴로 돌린다(다른 시험에 새지 않게). R242_TABLE=1이면 끝에 관찰 표를 찍는다.
 */
import { File as NodeFile } from 'node:buffer';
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
import { RecentStore, recentId, type RecentEntry } from '../../src/app/recent';
import { SETTINGS_KEY, defaultSettings } from '../../src/app/settings';
import { THEME_KEY } from '../../src/app/theme';
import { MAX_GRID_NODES } from '../../src/sim/grid';
import { SIM_RESOLUTIONS } from '../../src/sim/setup';
import { SIM_TOOL_KINDS, type SimToolRow } from '../../src/sim/tool';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

const SAMPLE = new TextEncoder().encode(ncSampleProgram());
const NOW = Date.now();
const nodeFile = (bytes: Uint8Array, name: string): File => new NodeFile([bytes as Uint8Array<ArrayBuffer>], name) as unknown as File;
const sampleBuffer = (): ArrayBuffer => SAMPLE.slice().buffer as ArrayBuffer;

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(241차 꼴), 깎기 요청은 받기만(계산하지 않음) ─────────────────────────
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

// ───────────────────────── 가짜 저장소 ─────────────────────────
const START = {
  localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
  indexedDB: Object.getOwnPropertyDescriptor(globalThis, 'indexedDB'),
  IDBKeyRange: Object.getOwnPropertyDescriptor(globalThis, 'IDBKeyRange'),
};
type GlobalName = keyof typeof START;
function restore(name: GlobalName): void {
  const d = START[name];
  if (d) Object.defineProperty(globalThis, name, d);
  else delete (globalThis as unknown as Record<string, unknown>)[name];
}
const denied = (): DOMException => new DOMException('The operation is insecure.', 'SecurityError');
const put = (name: GlobalName, d: PropertyDescriptor): void => void Object.defineProperty(globalThis, name, { configurable: true, ...d });

/** localStorage 가짜: blocked = 이름에 닿기만 해도 SecurityError(`typeof localStorage`도), quota = 쓰기마다 QuotaExceededError, values = 주어진 글(깨진 값)을 읽고 쓰기는 된다 */
function setLocal(mode: 'blocked' | 'quota' | 'values', values: Record<string, string> = {}): Map<string, string> {
  const m = new Map(Object.entries(values));
  if (mode === 'blocked') {
    put('localStorage', {
      get: () => {
        throw denied();
      },
    });
    return m;
  }
  const store = {
    getItem: (k: string): string | null => m.get(k) ?? null,
    setItem: (k: string, v: string): void => {
      if (mode === 'quota') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      m.set(k, String(v));
    },
    removeItem: (k: string): void => void m.delete(k),
    clear: (): void => m.clear(),
    key: (i: number): string | null => [...m.keys()][i] ?? null,
    get length(): number {
      return m.size;
    },
  };
  put('localStorage', { get: () => store });
  return m;
}

interface Req {
  result?: unknown;
  error?: DOMException | null;
  onsuccess?: () => void;
  onerror?: () => void;
  onblocked?: () => void;
  onupgradeneeded?: () => void;
}
interface Range {
  lower: string;
  upper: string;
}
const inRange = (k: string, q: string | Range): boolean => (typeof q === 'string' ? k === q : k >= q.lower && k <= q.upper);
const later = (f: () => void): void => void setTimeout(f, 0);
type IdbMode = 'ok' | 'open-throws' | 'open-error' | 'blocked' | 'versionchange' | 'quota';

/**
 * IndexedDB 가짜(작게 — recent.ts가 쓰는 open·transaction·objectStore·getAll·get·put·delete·clear만): ok = 메모리에 둔다, open-throws = open이 바로 SecurityError,
 * open-error = onerror(InvalidStateError — 사생활 보호 창 꼴), blocked = onblocked, versionchange = 연결마다 곧 다른 탭 판 올림(앱이 닫는다 — 그 연결의 거래는 InvalidStateError),
 * quota = put이 든 거래가 QuotaExceededError로 abort. seed는 [열쇠, 값] — 깨진 기록을 넣는다
 */
function fakeIdb(mode: IdbMode, seed: [string, unknown][] = []) {
  const data = new Map<string, unknown>(seed);
  let made = seed.length > 0;
  let opens = 0;
  let aborts = 0;
  const err = (name: string): DOMException => new DOMException(`가짜 ${name}`, name);
  const factory = {
    open(_name: string, _version?: number): Req {
      opens++;
      if (mode === 'open-throws') throw err('SecurityError');
      const r: Req = {};
      later(() => {
        if (mode === 'open-error') {
          r.error = err('InvalidStateError');
          r.onerror?.();
          return;
        }
        if (mode === 'blocked') {
          r.onblocked?.();
          return;
        }
        let closed = false;
        const db = {
          onversionchange: null as (() => void) | null,
          objectStoreNames: { contains: (n: string): boolean => made && n === 'recent' },
          createObjectStore: (): void => void (made = true),
          close: (): void => void (closed = true),
          transaction(_store: string, _mode: string) {
            if (closed) throw err('InvalidStateError');
            if (!made) throw err('NotFoundError');
            const queue: (() => void)[] = [];
            let abort: DOMException | null = null;
            const req = (run: () => unknown): Req => {
              const q: Req = {};
              queue.push(() => {
                q.result = run();
                q.onsuccess?.();
              });
              return q;
            };
            const store = {
              getAll: (q: Range): Req => req(() => [...data].filter(([k]) => inRange(k, q)).map(([, v]) => v)),
              get: (k: string): Req => req(() => data.get(k)),
              put: (v: unknown, k: string): Req =>
                req(() => {
                  if (mode === 'quota') abort ??= err('QuotaExceededError');
                  else data.set(k, v);
                  return k;
                }),
              delete: (q: string | Range): Req =>
                req(() => {
                  for (const k of [...data.keys()]) if (inRange(k, q)) data.delete(k);
                }),
              clear: (): Req => req(() => data.clear()),
            };
            const t: { error: DOMException | null; objectStore: () => typeof store; oncomplete?: () => void; onerror?: () => void; onabort?: () => void } = {
              error: null,
              objectStore: () => store,
            };
            later(() => {
              for (let i = 0; i < queue.length; i++) queue[i]!();
              if (abort) {
                aborts++;
                t.error = abort;
                t.onerror?.();
                t.onabort?.();
              } else t.oncomplete?.();
            });
            return t;
          },
        };
        r.result = db;
        if (!made) r.onupgradeneeded?.();
        r.onsuccess?.();
        if (mode === 'versionchange') db.onversionchange?.();
      });
      return r;
    },
  };
  return { factory, data, opens: () => opens, aborts: () => aborts };
}
/** 가짜 IndexedDB를 전역에(getter = 게터가 SecurityError — iframe·저장소 끔 꼴) */
function setIdb(f: object | 'getter'): void {
  if (f === 'getter')
    put('indexedDB', {
      get: () => {
        throw denied();
      },
    });
  else put('indexedDB', { writable: true, value: f });
  put('IDBKeyRange', { writable: true, value: { bound: (lower: string, upper: string): Range => ({ lower, upper }) } });
}
/** 목록 항목 자리(깨진 꼴도 넣으므로 값은 아무 꼴) */
const meta = (e: unknown): [string, unknown] => [`meta:${String((e as { id?: unknown }).id)}`, e];
const entry = (name: string, time: number, size = SAMPLE.length): RecentEntry => ({ id: recentId(name, size), name, size, time });
const GOOD = entry('good.nc', NOW - 60_000);

// ───────────────────────── 앱과 관찰 ─────────────────────────
/** 처리 안 된 오류·약속 거부 */
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
const rows: string[] = [];

/** 시스템 테마 등 미디어 조건(바꾸면 단 듣기를 부른다) */
const media = new Map<string, { matches: boolean; on: Set<() => void> }>();
function mq(q: string): { matches: boolean; on: Set<() => void> } {
  let m = media.get(q);
  if (!m) media.set(q, (m = { matches: false, on: new Set() }));
  return m;
}
function systemDark(dark: boolean): void {
  const m = mq('(prefers-color-scheme: dark)');
  m.matches = dark;
  for (const f of [...m.on]) f();
}

function makeApp(recent?: RecentStore): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, recent ? { recent } : {});
}
function within<T>(p: Promise<T>, ms: number): Promise<T | '응답 없음'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<'응답 없음'>((r) => (timer = setTimeout(() => r('응답 없음'), ms)))]).finally(() => clearTimeout(timer));
}
/** 약속 하나를 기다리고 거부는 잡히지 않은 것으로 센다(앱이 `void`로 띄우는 길을 직접 부를 때) */
async function settle<T>(p: Promise<T>): Promise<T | '거부'> {
  try {
    return await p;
  } catch (e) {
    uncaught.push(`rejection: ${String((e as Error)?.message ?? e)}`);
    return '거부';
  }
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
/** 처리 안 된 약속 거부는 다음 시계 차례에 알려진다(한 번 — 알림 차례) */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const recentRows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
const recentHidden = (): boolean => !!document.querySelector<HTMLElement>('.recent')!.hidden;
const errorsShown = (): string =>
  [document.querySelector<HTMLElement>('.start-error:not([hidden])')?.textContent ?? '', ...[...document.querySelectorAll('.toast')].map((t) => t.textContent ?? '')].filter(Boolean).join(' | ');
/** 덮개·바쁨이 남지 않음 */
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
const menuItem = (role: string, text: string): HTMLElement => [...document.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find((b) => b.textContent?.includes(text))!;
interface SimPeek {
  prefs: { res: unknown; color: unknown; paths: unknown };
  rows: SimToolRow[];
}
const simOf = (app: NcViewerApp): SimPeek => (app as unknown as { sim: SimPeek }).sim;
/** 파일을 고른 것처럼 연 뒤 예제를 연다 */
async function openBoth(app: NcViewerApp, name = 'part.nc'): Promise<[boolean | '응답 없음', boolean | '응답 없음']> {
  const file = await within(app.openFile(nodeFile(SAMPLE, name)), 3000);
  const sample = await within(app.openSample(), 3000);
  return [file, sample && app.state().docName === NC_SAMPLE_NAME];
}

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
  if (process.env.R242_TABLE) console.info(`242차 관찰 표\n${rows.join('\n')}`);
});
beforeEach(() => {
  media.clear();
  vi.stubGlobal('matchMedia', (q: string) => {
    const m = mq(q);
    return {
      media: q,
      get matches() {
        return m.matches;
      },
      addEventListener: (_t: string, f: () => void) => void m.on.add(f),
      removeEventListener: (_t: string, f: () => void) => void m.on.delete(f),
    };
  });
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
  restore('localStorage');
  restore('indexedDB');
  restore('IDBKeyRange');
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('localStorage 막힘·가득 참 — 기본값으로 쓰고 바꾸면 이 창에서 듣는다', () => {
  for (const mode of ['blocked', 'quota'] as const)
    it(`${mode === 'blocked' ? '막힘(이름에 닿으면 SecurityError)' : '가득 참(쓰기마다 QuotaExceededError)'}: 열기·예제·깎기 그대로, 설정·테마·한 글자 키·패널·깎기 보기를 바꾸면 이 창에서`, async () => {
      setLocal(mode);
      const app = makeApp(new RecentStore(memoryBackend()));
      // (다) 기본값: 기계·읽기 설정·시스템 테마(밝음)·한 글자 단축키 켬
      expect([app.settings, app.state().theme, menuItem('menuitemcheckbox', '한 글자 단축키').getAttribute('aria-checked')]).toEqual([defaultSettings(), 'light', 'true']);
      // (나) 열기·예제
      expect(await openBoth(app)).toEqual([true, true]);
      // (다) 기계·읽기 설정 바꾸기(블록 건너뛰기는 다시 읽음)
      app.setSettings({ ...app.settings, rapidFeedMm: 5000, blockDelete: true });
      expect(await until(() => idle(app))).toBe(true);
      expect([app.settings.rapidFeedMm, app.settings.blockDelete, app.state().docName]).toEqual([5000, true, NC_SAMPLE_NAME]);
      // 한 글자 단축키 끄기
      menuItem('menuitemcheckbox', '한 글자 단축키').click();
      expect(menuItem('menuitemcheckbox', '한 글자 단축키').getAttribute('aria-checked')).toBe('false');
      // 테마: 고르기 전에는 시스템을 따르고(지킴), 이 창에서 고르면 시스템 테마가 바뀌어도 고른 것(L4 — 고치기 전에는 기억하지 못해 시스템 쪽으로 덮였다)
      systemDark(true);
      const followed = app.state().theme;
      systemDark(false);
      menuItem('menuitem', '테마로 바꾸기').click();
      const picked = app.state().theme;
      systemDark(true);
      systemDark(false);
      expect([followed, picked, app.state().theme]).toEqual(['dark', 'dark', 'dark']);
      // 패널 크기(손잡이 키 — 넓은 화면 ←)
      const panel = document.querySelector<HTMLElement>('.panel')!;
      const w0 = panel.style.getPropertyValue('--panel-w');
      document.querySelector<HTMLElement>('.panel-grip')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
      expect([w0, panel.style.getPropertyValue('--panel-w') !== '']).toEqual(['', true]);
      // (나) 깎기 켜기 — 기본 보기 설정, 격자가 한도 안. 보기 설정을 바꾸면 이 창에서
      await app.setSim(true);
      const st = app.state().sim!;
      expect([st.on, st.computing, !!st.grid && st.grid[0] * st.grid[1] <= MAX_GRID_NODES, simOf(app).prefs]).toEqual([true, true, true, { res: 'auto', color: 'depth', paths: true }]);
      await app.setSim(true, { color: 'stock', res: 512 });
      expect([simOf(app).prefs, app.state().sim!.on]).toEqual([{ res: 512, color: 'stock', paths: true }, true]);
      await app.setSim(false);
      await tick();
      // (가)·(라)
      expect([uncaught, idle(app)]).toEqual([[], true]);
      rows.push(`L ${mode}\t열기·예제 열림\t설정·한 글자 키·테마·패널·깎기 보기 이 창에서\t미처리 ${uncaught.length}`);
    });
});

describe('localStorage 깨짐 — 기본값·범위로(마)', () => {
  it('L1·L4·L6·L8: 기계·읽기 설정·테마·한 글자 키·패널 크기가 깨져도 기본값·범위로 — 열기·예제 그대로(고치기 전에도 지킴)', async () => {
    const broken = '{"rapidFeedMm":-5,"toolChangeSec":1e999,"offsetMm":"x","referenceMm":[1e999,2],"limitMin":[1,null,"a"],"limitMax":{},"blockDelete":"yes","checkToolNumbers":0,"dogleg":1,"toolSize":"true","latheTools":{"1":{"radiusMm":-1,"orientation":99},"abc":{"radiusMm":1},"0012":{"radiusMm":0.4,"orientation":3.5}}}';
    const want = { ...defaultSettings(), referenceMm: [null, 2, null], limitMin: [1, null, null], latheTools: { 12: { radiusMm: 0.4, orientation: null } } };
    const got: unknown[] = [];
    for (const [raw, expected] of [
      ['{oops', defaultSettings()],
      ['"text"', defaultSettings()],
      ['[1,2,3]', { ...defaultSettings() }],
      ['null', defaultSettings()],
      [broken, want],
    ] as const) {
      setLocal('values', { [SETTINGS_KEY]: raw, [THEME_KEY]: 'purple', [CHAR_KEYS_KEY]: 'maybe', 'opencad-nc.panel.width': '1e999', 'opencad-nc.panel.sheet': 'Infinity' });
      const app = makeApp(new RecentStore(memoryBackend()));
      const opened = await openBoth(app);
      await tick();
      const panel = document.querySelector<HTMLElement>('.panel')!;
      got.push([
        JSON.stringify(app.settings) === JSON.stringify(expected),
        app.state().theme,
        menuItem('menuitemcheckbox', '한 글자 단축키').getAttribute('aria-checked'),
        panel.style.getPropertyValue('--panel-w'),
        // 시트 높이 변수는 패널을 담는 작업 영역에(panel.ts 141)
        panel.parentElement!.style.getPropertyValue('--sheet-h'),
        opened,
        [...uncaught],
        idle(app),
      ]);
      restore('localStorage');
    }
    const one = [true, 'light', 'true', '', '45%', [true, true], [], true];
    expect(got).toEqual([one, one, one, one, one]);
    rows.push('L1·L4·L6·L8 깨짐\t기본값·범위\t열기·예제 열림');
  });

  it('L10·L11: 깎기 보기 설정·공구 표가 깨져도 고를 수 있는 값으로 — 켜면 격자가 한도 안(고치기 전에는 해상도가 고를 수 없는 값이면 켜지 않는다 — 무한대는 격자 고르기가 끝나지 않음)', async () => {
    const def = { res: 'auto', color: 'depth', paths: true };
    const tools = '{"1":{"diameter":-3,"kind":"laser","corner":1e999,"angle":0},"2":"junk","3":null,"x":[1]}';
    const cases: [string, typeof def | { res: number; color: string; paths: boolean }][] = [
      ['{"res":1e999,"color":"rainbow","paths":"no"}', def],
      ['{"res":"huge","color":null,"paths":null}', def],
      ['{"res":-4}', def],
      ['{"res":0.5,"color":"stock"}', { ...def, color: 'stock' }],
      ['[1,2]', def],
      ['{oops', def],
      ['"depth"', def],
      // 지킴: 고를 수 있는 값은 그대로
      ['{"res":512,"color":"stock","paths":false}', { res: 512, color: 'stock', paths: false }],
    ];
    const got: unknown[] = [];
    for (const [raw] of cases) {
      setLocal('values', { 'opencad-nc.sim': raw, 'opencad-nc.sim.tools': tools });
      const app = makeApp(new RecentStore(memoryBackend()));
      expect(await within(app.openSample(), 3000)).toBe(true);
      await app.setSim(false);
      const prefs = { ...simOf(app).prefs };
      let grid = '켜지 않음';
      let toolsOk: boolean | string = '켜지 않음';
      if ((SIM_RESOLUTIONS as readonly unknown[]).includes(prefs.res)) {
        await app.setSim(true);
        const g = app.state().sim!.grid;
        grid = g && Number.isFinite(g[0] * g[1]) && g[0] * g[1] <= MAX_GRID_NODES ? '한도 안' : `한도 밖 ${String(g)}`;
        toolsOk = simOf(app).rows.every(
          (r) => r.tool.diameter > 0 && Number.isFinite(r.tool.diameter) && SIM_TOOL_KINDS.includes(r.tool.kind) && r.tool.angle >= 1 && r.tool.angle <= 179 && r.tool.corner >= 0 && r.tool.corner <= r.tool.diameter / 2,
        );
        await app.setSim(false);
      }
      await tick();
      got.push([prefs, grid, toolsOk, [...uncaught], idle(app)]);
      rows.push(`L10 ${raw}\t${JSON.stringify(prefs)}\t${grid}\t공구 ${String(toolsOk)}`);
      restore('localStorage');
    }
    expect(got).toEqual(cases.map(([, want]) => [want, '한도 안', true, [], true]));
  });
});

describe('IndexedDB(최근 문서) 막힘·가득 참·깨짐', () => {
  it('기준: 작동하는 가짜 IndexedDB — 연 파일이 남고 목록에서 다시 열린다(가짜가 바르게 도는지)', async () => {
    const f = fakeIdb('ok');
    setIdb(f.factory);
    const app = makeApp();
    await settle(app.renderRecent());
    expect([app.recent.available, recentRows(), recentHidden()]).toEqual([true, [], true]);
    expect(await openBoth(app)).toEqual([true, true]);
    expect(await until(() => recentRows().length === 1)).toBe(true);
    const [e] = await app.recent.list();
    expect([await within(app.openRecent(e!), 3000), app.state().docName, recentRows(), recentHidden()]).toEqual([true, 'part.nc', ['part.nc'], false]);
    await tick();
    expect([uncaught, idle(app)]).toEqual([[], true]);
  });

  for (const mode of ['getter', 'open-throws', 'open-error', 'blocked', 'versionchange'] as const)
    it(`막힘 — ${mode}: 목록은 조용히 비고, 열기·예제·남기기 실패에도 열림, 다시 열기·공유 열기는 알림 글(I1~I5·I7·I11)`, async () => {
      const f = fakeIdb(mode === 'getter' ? 'ok' : mode, [meta(GOOD), [`data:${GOOD.id}`, sampleBuffer()]]);
      setIdb(mode === 'getter' ? 'getter' : f.factory);
      const app = makeApp();
      await settle(app.renderRecent());
      expect([app.recent.available, recentRows(), recentHidden()]).toEqual([mode !== 'getter', [], true]);
      // ?recent=<id> — 목록을 못 읽으면 찾지 못함 알림(문서 없음 → 시작 화면 오류 칸)
      expect(await within(app.openRecentId(GOOD.id), 3000)).toBe(false);
      expect(errorsShown()).toContain('공유한 파일을 이 브라우저에서 찾지 못했습니다');
      // ?share=<열쇠> — 못 읽음 알림
      expect(await within(app.openShared('k1'), 3000)).toBe(false);
      expect(errorsShown()).toContain('공유한 파일을 읽지 못했습니다');
      // (나) 열기(남기기는 실패) · 예제
      expect(await openBoth(app)).toEqual([true, true]);
      await settle(app.renderRecent());
      // 그린 뒤 저장소가 막힌 줄을 누른 꼴 — 못 읽음 알림, 덮개 걷음
      expect(await within(app.openRecent(GOOD), 3000)).toBe(false);
      expect(errorsShown()).toContain('이 브라우저에 저장된 내용을 읽지 못했습니다');
      await tick();
      expect([recentRows(), recentHidden(), uncaught, idle(app), app.state().docName]).toEqual([[], true, [], true, NC_SAMPLE_NAME]);
      rows.push(`I ${mode}\t목록 빔(카드 숨김)\t열기·예제 열림\t다시 열기·공유 알림\t열기 시도 ${f.opens()}`);
    });

  // 491차(사용자 결정 10 — 가득 차면 가장 오래된 최근 문서부터 지우고 다시 넣음): 이 바탕은 put마다 거절이라 good.nc 하나를 지우고 다시 넣어도 거절되어 그만둔다
  // (지운 크기 ≥ 새 크기거나 지울 것 없음). 연 문서는 그대로 열린다. 전에는 둔 목록이 남고 다시 열렸다(그때 기대: 목록 good.nc·다시 열기 열림)
  it('가득 참 — put이 QuotaExceededError: 가장 오래된 것을 지우고 다시 넣어도 거절되면 그만, 연 문서는 열린다(I7·I8 — 491차)', async () => {
    const f = fakeIdb('quota', [meta(GOOD), [`data:${GOOD.id}`, sampleBuffer()]]);
    setIdb(f.factory);
    const app = makeApp();
    await settle(app.renderRecent());
    expect(recentRows()).toEqual(['good.nc']);
    expect(await within(app.openFile(nodeFile(SAMPLE, 'part.nc')), 3000)).toBe(true);
    expect(await until(() => f.aborts() >= 2 && recentRows().length === 0)).toBe(true);
    await settle(app.renderRecent());
    await tick();
    expect([recentRows(), app.state().docName, uncaught, idle(app), f.aborts()]).toEqual([[], 'part.nc', [], true, 2]);
    rows.push(`I quota\t남기기 실패(abort ${f.aborts()}) — 가장 오래된 것 지우고 다시 넣기 뒤 그만(491차)\t연 문서 그대로`);
  });

  it('깨짐 ① 시각이 날짜 범위 밖·글인 항목은 목록에서 빠지고 성한 항목은 보인다(I5 — 고치기 전에는 시각 글 RangeError가 잡히지 않았다)', async () => {
    const seed: [string, unknown][] = [
      meta(GOOD),
      [`data:${GOOD.id}`, sampleBuffer()],
      meta(entry('late.nc', 1e20)),
      meta(entry('early.nc', -1e17)),
      meta({ ...entry('str.nc', 0), time: '어제' }),
      meta({ ...entry('nan.nc', 0), time: null }),
    ];
    setIdb(fakeIdb('ok', seed).factory);
    const app = makeApp();
    await settle(app.renderRecent());
    await tick();
    const shown = recentRows();
    expect(await within(app.openRecent(GOOD), 3000)).toBe(true);
    await settle(app.renderRecent());
    await tick();
    expect([shown, uncaught, app.state().docName, idle(app)]).toEqual([['good.nc'], [], 'good.nc', true]);
    rows.push(`I 깨짐① 시각\t보인 줄 ${shown.join(',')}`);
  });

  it('깨짐 ② 꼴이 아닌 항목(null·빈 항목·이름이 수)은 빠지고 성한 항목은 보이며, 새로 연 파일도 남는다(I5·I7 — 고치기 전에는 줄 세우기가 던져 목록이 통째로 비고 남기기가 실패했다)', async () => {
    const seed: [string, unknown][] = [meta(GOOD), [`data:${GOOD.id}`, sampleBuffer()], ['meta:null', null], ['meta:empty', {}], meta({ id: 7, name: 42, size: 3, time: NOW - 30_000 })];
    setIdb(fakeIdb('ok', seed).factory);
    const app = makeApp();
    await settle(app.renderRecent());
    const shown = recentRows();
    expect(await within(app.openFile(nodeFile(SAMPLE, 'part.nc')), 3000)).toBe(true);
    const added = await until(() => recentRows().includes('part.nc'), 1000);
    await tick();
    expect([shown, added, recentRows(), uncaught, idle(app)]).toEqual([['good.nc'], true, ['part.nc', 'good.nc'], [], true]);
    rows.push(`I 깨짐② 꼴\t보인 줄 ${shown.join(',')}\t새로 남김 ${String(added)}`);
  });

  it('깨짐 ③ 내용이 깨진 항목(글·수·객체·없음)은 열지 못함 알림 — 덮개 걷음, 없는 것은 목록에서 지움, 그 뒤 예제가 열린다(I6 — 고치기 전에도 지킴)', async () => {
    const bad = [entry('text.nc', NOW - 1000, 5), entry('num.nc', NOW - 2000, 5), entry('obj.nc', NOW - 3000, 5), entry('gone.nc', NOW - 4000, 5)];
    const seed: [string, unknown][] = [...bad.map(meta), [`data:${bad[0]!.id}`, 'G1 X1'], [`data:${bad[1]!.id}`, 12345], [`data:${bad[2]!.id}`, { bytes: 1 }]];
    setIdb(fakeIdb('ok', seed).factory);
    const app = makeApp();
    await settle(app.renderRecent());
    const before = recentRows();
    const seen: unknown[] = [];
    // 문서가 없어 알림은 시작 화면 오류 칸 하나(다음 알림이 바꾼다) — 차례마다 적는다
    const texts: string[] = [];
    for (const e of bad) {
      const ok = await within(settle(app.openRecent(e)), 3000);
      texts.push(errorsShown());
      seen.push([e.name, ok, texts.at(-1)!.includes(`${e.name}: `), idle(app)]);
    }
    await settle(app.renderRecent());
    const sample = await within(app.openSample(), 3000);
    await tick();
    expect(before).toEqual(['text.nc', 'num.nc', 'obj.nc', 'gone.nc']);
    expect(seen).toEqual(bad.map((e) => [e.name, false, true, true]));
    expect(texts[1]).toMatch(/num\.nc: 이 브라우저에 저장된 내용을 읽지 못했습니다/);
    expect(texts[3]).toMatch(/gone\.nc: 이 브라우저에 저장된 내용을 찾지 못해 최근 문서에서 지웠습니다/);
    expect([recentRows(), sample, uncaught, idle(app)]).toEqual([['text.nc', 'num.nc', 'obj.nc'], true, [], true]);
    rows.push(`I 깨짐③ 내용\t열지 못함 알림 4\t없는 것 지움`);
  });
});
