// @vitest-environment jsdom
/**
 * 252차: 같은 앱을 여러 탭에서 열기 견딤 — 같은 기기의 탭 둘(창 둘·홈 화면 앱과 브라우저 탭)은 localStorage·IndexedDB를 함께 쓴다.
 * 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로, 242차 꼴)에서 「다른 탭」을 흉내 낸다:
 * - (가) 이 탭이 일하는 사이 localStorage를 직접 바꾸고(다른 탭이 쓴 것처럼), 이 탭이 다른 칸을 바꿔 저장해도 다른 탭이 바꾼 칸이 남는지
 *   (기계·읽기 설정 — 칸 하나·좌표 한 축·선반 공구, 깎기 보기 설정·공구 표). 「기본값으로」는 통째로. 탭 하나만 쓰는 보통 경우는 그대로.
 * - (나) 작은 IndexedDB 가짜(242차 꼴 — 연결 둘이 같은 저장을 함께 쓰고, 쓰기 거래가 끝나기 전에 다른 탭 일을 끼우고, 판 올림(versionchange)을 보낸다)에
 *   RecentStore 둘을 세워 차례를 섞는다: 넘침 정리가 다른 탭이 방금 다시 연·남긴 기록을 지우지 않음, 다른 탭이 지운 기록을 열면 「찾지 못해」 글,
 *   닫힌 연결을 다시 쓰지 않고 새 연결, 공유 받은 한 번 쓸 자리 정리가 다른 창에 막 보낸 자리를 지우지 않음.
 * - (다)·(라)는 서비스 워커 쪽 판정 한 줄(.runtime/r252/progress.md W1·W2) — 시험 없음.
 * 감사 표는 .runtime/r252/progress.md와 같은 번호(L·I). 시험이 끝나면 저장소 전역(localStorage 내용·indexedDB·IDBKeyRange)을 처음 꼴로 돌린다.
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
import { RECENT_MAX, RecentStore, indexedDbBackend, recentId, type RecentEntry } from '../../src/app/recent';
import { SETTINGS_KEY, defaultSettings, type NcSettings } from '../../src/app/settings';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

const SAMPLE = new TextEncoder().encode(ncSampleProgram());
const SIM_KEY = 'opencad-nc.sim';
const TOOLS_KEY = 'opencad-nc.sim.tools';

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(242차 꼴), 깎기 요청은 받기만 ─────────────────────────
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

// ───────────────────────── 가짜 IndexedDB(같은 저장을 여러 연결이 함께 — 탭 둘) ─────────────────────────
const START = {
  indexedDB: Object.getOwnPropertyDescriptor(globalThis, 'indexedDB'),
  IDBKeyRange: Object.getOwnPropertyDescriptor(globalThis, 'IDBKeyRange'),
};
function restore(name: keyof typeof START): void {
  const d = START[name];
  if (d) Object.defineProperty(globalThis, name, d);
  else delete (globalThis as unknown as Record<string, unknown>)[name];
}
interface Req {
  result?: unknown;
  error?: Error | null;
  onsuccess?: () => void;
  onerror?: () => void;
  onblocked?: () => void;
  onupgradeneeded?: () => void;
}
interface Range {
  lower: string;
  upper: string;
}
interface Conn {
  onversionchange: (() => void) | null;
  closed: boolean;
}
const inRange = (k: string, q: string | Range): boolean => (typeof q === 'string' ? k === q : k >= q.lower && k <= q.upper);
const later = (f: () => void): void => void setTimeout(f, 0);
/** 목록 항목처럼 평범한 객체는 사본으로 주고받는다(진짜 IndexedDB는 구조 복제 — 앱이 받은 항목을 고쳐도 저장한 것은 그대로) */
const copy = (v: unknown): unknown => (v && Object.getPrototypeOf(v) === Object.prototype ? { ...(v as object) } : v);
/** 브라우저의 DOMException은 Error를 잇는다 — 앱의 끊긴 연결 가름(instanceof Error·name)에 맞춰 이름 붙은 Error로 */
const fail = (name: string): Error => Object.assign(new Error(`가짜 ${name}`), { name });

/**
 * 작은 IndexedDB 가짜(recent.ts가 쓰는 것만 — 242차 꼴): 연결마다 따로이고 저장(data)은 함께. 거래는 요청을 차례로 돌린 뒤 끝난다.
 * afterWrite = 넣기가 든 거래가 저장에 남은 뒤·끝 알림 전에 부른다(그 사이 다른 탭 일을 끼운다), versionchangeNext = 다음 연결 n개는 열리자마자
 * 다른 탭의 판 올림(앱이 닫는다 — 그 연결의 거래는 InvalidStateError), live = 아직 닫지 않은 연결 수
 */
function fakeIdb(seed: [string, unknown][] = []) {
  const data = new Map<string, unknown>(seed);
  const live = new Set<Conn>();
  const st = { opens: 0, versionchangeNext: 0, afterWrite: null as ((puts: string[]) => Promise<void> | void) | null };
  const factory = {
    open(_name: string, _version?: number): Req {
      st.opens++;
      const r: Req = {};
      later(() => {
        const db = {
          onversionchange: null as (() => void) | null,
          closed: false,
          objectStoreNames: { contains: (n: string): boolean => n === 'recent' },
          createObjectStore: (): void => {},
          close: (): void => {
            db.closed = true;
            live.delete(db);
          },
          transaction(_store: string, _mode: string) {
            if (db.closed) throw fail('InvalidStateError');
            const queue: (() => void)[] = [];
            const puts: string[] = [];
            const req = (run: () => unknown): Req => {
              const q: Req = {};
              queue.push(() => {
                q.result = run();
                q.onsuccess?.();
              });
              return q;
            };
            const store = {
              getAll: (q: Range): Req => req(() => [...data].filter(([k]) => inRange(k, q)).map(([, v]) => copy(v))),
              get: (k: string): Req => req(() => copy(data.get(k))),
              put: (v: unknown, k: string): Req =>
                req(() => {
                  data.set(k, copy(v));
                  puts.push(k);
                  return k;
                }),
              delete: (q: string | Range): Req =>
                req(() => {
                  for (const k of [...data.keys()]) if (inRange(k, q)) data.delete(k);
                }),
              clear: (): Req => req(() => data.clear()),
            };
            const t: { error: Error | null; objectStore: () => typeof store; oncomplete?: () => void; onerror?: () => void; onabort?: () => void } = {
              error: null,
              objectStore: () => store,
            };
            later(() => {
              for (let i = 0; i < queue.length; i++) queue[i]!();
              void Promise.resolve(puts.length ? st.afterWrite?.(puts) : undefined).then(() => t.oncomplete?.());
            });
            return t;
          },
        };
        live.add(db);
        r.result = db;
        r.onsuccess?.();
        if (st.versionchangeNext > 0) {
          st.versionchangeNext--;
          db.onversionchange?.();
        }
      });
      return r;
    },
  };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, writable: true, value: factory });
  Object.defineProperty(globalThis, 'IDBKeyRange', { configurable: true, writable: true, value: { bound: (lower: string, upper: string): Range => ({ lower, upper }) } });
  return { data, st, live: (): number => live.size, versionChangeAll: (): void => [...live].forEach((c) => c.onversionchange?.()) };
}
/** 내용(Node File — jsdom Blob에는 arrayBuffer가 없어 앱이 Blob으로 보지 않는다) */
const blob = (n: number): Blob => new NodeFile([SAMPLE.slice(0, n) as Uint8Array<ArrayBuffer>], 'b.nc') as unknown as Blob;
const entry = (name: string, time: number, size = SAMPLE.length): RecentEntry => ({ id: recentId(name, size), name, size, time });
/** 목록 항목과 내용(시각 time) */
const seedOf = (e: RecentEntry): [string, unknown][] => [
  [`meta:${e.id}`, e],
  [`data:${e.id}`, blob(e.size)],
];
const names = (list: RecentEntry[]): string[] => list.map((e) => e.name);

// ───────────────────────── 앱과 관찰 ─────────────────────────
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
const stored = (key: string): unknown => JSON.parse(localStorage.getItem(key) ?? 'null');
/** 다른 탭이 쓴 것처럼 저장소에 바로 */
const otherTab = (key: string, v: unknown): void => localStorage.setItem(key, JSON.stringify(v));
const input = (label: string): HTMLInputElement => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const checkbox = (text: string): HTMLInputElement => [...document.querySelectorAll<HTMLLabelElement>('label.group-item')].find((l) => l.textContent === text)!.querySelector('input')!;
const button = (text: string): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text);
function typeNum(label: string, v: string): void {
  const el = input(label);
  el.value = v;
  el.dispatchEvent(new Event('change'));
}
interface SimPeek {
  prefs: { res: unknown; color: unknown; paths: unknown };
  setTool(r: { number: number }, patch: object): void;
}
const simOf = (app: NcViewerApp): SimPeek => (app as unknown as { sim: SimPeek }).sim;
const recentRows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
const errorsShown = (): string =>
  [document.querySelector<HTMLElement>('.start-error:not([hidden])')?.textContent ?? '', ...[...document.querySelectorAll('.toast')].map((t) => t.textContent ?? '')].filter(Boolean).join(' | ');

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
  localStorage.clear();
  restore('indexedDB');
  restore('IDBKeyRange');
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('(가) 설정 — 이 탭이 저장해도 다른 탭이 바꾼 칸은 남는다', () => {
  it('L2: 기계·읽기 설정 — 다른 탭의 급속 속도·좌표 X·선반 공구 1이 이 탭의 좌표 Y·공구 크기·선반 공구 2 저장 뒤에도 남고, 같은 칸은 마지막 것, 「기본값으로」는 모두 기본값', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    window.opencadApp!.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    expect(await until(() => !!button('기본값으로'))).toBe(true);
    // 다른 탭이 이 탭이 연 뒤에 바꿨다
    const other: NcSettings = { ...defaultSettings(), rapidFeedMm: 5000, offsetMm: [10, null, null], latheTools: { 1: { radiusMm: 0.4, orientation: 3 } } };
    otherTab(SETTINGS_KEY, other);
    // 이 탭: 정보 탭 칸(좌표 Y·공구를 실제 크기로)과 선반 공구 2
    typeNum('G54 원점의 기계 좌표(mm) — Y', '20');
    expect(await until(() => idle(app))).toBe(true);
    checkbox('공구를 실제 크기로 표시').click();
    expect(await until(() => idle(app))).toBe(true);
    app.setSettings({ ...app.settings, latheTools: { ...app.settings.latheTools, 2: { radiusMm: 0.8, orientation: null } } });
    expect(await until(() => idle(app))).toBe(true);
    const merged = stored(SETTINGS_KEY) as NcSettings;
    const kept = [merged.rapidFeedMm, merged.offsetMm, merged.toolSize, merged.latheTools];
    // 이 탭은 다른 탭 값을 따라가지 않는다(storage 사건 없음 — 어김 아님)
    const own = [app.settings.rapidFeedMm, app.settings.offsetMm];
    // 같은 칸(급속 속도)은 마지막에 바꾼 이 탭 값
    typeNum('급속 속도(mm/분)', '7000');
    expect(await until(() => idle(app))).toBe(true);
    const rapid = (stored(SETTINGS_KEY) as NcSettings).rapidFeedMm;
    // 「기본값으로」: 이 탭이 보지 못한 다른 탭 값까지 모두 기본값(뜻 그대로 — 통째로)
    otherTab(SETTINGS_KEY, { ...(stored(SETTINGS_KEY) as NcSettings), blockDelete: true, dogleg: true });
    button('기본값으로')!.click();
    expect(await until(() => idle(app))).toBe(true);
    await tick();
    expect([kept, own, rapid, stored(SETTINGS_KEY), app.settings, uncaught]).toEqual([
      [5000, [10, 20, null], true, { 1: { radiusMm: 0.4, orientation: 3 }, 2: { radiusMm: 0.8, orientation: null } }],
      [null, [null, 20, null]],
      7000,
      defaultSettings(),
      defaultSettings(),
      [],
    ]);
  });

  it('L2 보통(탭 하나): 바꿀 때마다 저장한 설정이 이 탭 설정과 같다 — 칸을 비우면(null) 그 칸도 비고, 선반 공구를 지우면 지워진다', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    const steps: Partial<NcSettings>[] = [
      { rapidFeedMm: 8000 },
      { offsetMm: [1, 2, 3], referenceMm: [0, 0, 5] },
      { latheTools: { 3: { radiusMm: 0.2, orientation: 2 }, 4: { radiusMm: null, orientation: 9 } } },
      { latheTools: { 4: { radiusMm: null, orientation: 9 } }, rapidFeedMm: null },
      { offsetMm: [1, null, 3], checkToolNumbers: false },
    ];
    const same: boolean[] = [];
    for (const p of steps) {
      app.setSettings({ ...app.settings, ...p });
      expect(await until(() => idle(app))).toBe(true);
      same.push(JSON.stringify(stored(SETTINGS_KEY)) === JSON.stringify(app.settings));
    }
    expect([same, app.settings.latheTools, uncaught]).toEqual([[true, true, true, true, true], { 4: { radiusMm: null, orientation: 9 } }, []]);
  });

  it('L8·L9: 깎기 보기 설정·공구 표 — 다른 탭이 바꾼 색·공구 1이 이 탭의 공구 경로 보이기·공구 2 저장 뒤에도 남는다(탭 하나 보통 경우는 그대로)', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    await app.setSim(false);
    // 보통(탭 하나): 해상도를 바꾸면 그대로 저장
    await app.setSim(false, { res: 512 });
    const single = stored(SIM_KEY);
    // 다른 탭이 이 탭이 깎기를 받은 뒤에 바꿨다
    otherTab(SIM_KEY, { res: 512, color: 'stock', paths: true });
    otherTab(TOOLS_KEY, { 1: { diameter: 10 } });
    await app.setSim(false, { paths: false });
    simOf(app).setTool({ number: 2 }, { kind: 'ball' });
    await tick();
    expect([single, stored(SIM_KEY), stored(TOOLS_KEY), simOf(app).prefs, uncaught]).toEqual([
      { res: 512, color: 'depth', paths: true },
      { res: 512, color: 'stock', paths: false },
      { 1: { diameter: 10 }, 2: { kind: 'ball' } },
      // 이 탭은 다른 탭 값을 따라가지 않는다
      { res: 512, color: 'depth', paths: false },
      [],
    ]);
  });
});

describe('(나) 최근 문서 — 두 탭이 같은 IndexedDB를 함께 쓴다', () => {
  const T = Date.now();
  const eight = Array.from({ length: RECENT_MAX }, (_, i) => entry(`e${i + 1}.nc`, T - (RECENT_MAX - i) * 1000));

  it('I1: 이 탭이 파일을 넣는 사이 다른 탭이 가장 오래된 기록을 다시 열면(맨 앞) 넘침 정리가 그 기록·내용을 지우지 않는다 — 그다음 오래된 것을 지운다', async () => {
    const idb = fakeIdb(eight.flatMap(seedOf));
    const a = new RecentStore(indexedDbBackend());
    const b = new RecentStore(indexedDbBackend());
    const added = entry('new.nc', T, 5);
    idb.st.afterWrite = async (puts) => {
      if (!puts.includes(`meta:${added.id}`)) return;
      idb.st.afterWrite = null;
      await b.touch(eight[0]!.id, T + 1);
    };
    const ok = await within(a.add('new.nc', blob(5), T), 3000);
    const list = await b.list();
    const e1 = await b.read(eight[0]!.id);
    // 다시 연 e1(시각 T+1 ≥ 이 탭의 T)은 250차 시각 고정으로 이 탭이 넣은 것 바로 뒤 — 지우는 것은 그다음 오래된 e2
    expect([ok, names(list), e1.kind, idb.live(), uncaught]).toEqual([true, ['new.nc', 'e1.nc', 'e8.nc', 'e7.nc', 'e6.nc', 'e5.nc', 'e4.nc', 'e3.nc'], 'ok', 0, []]);
  });

  it('I1: 두 탭이 거의 같이 남기면 둘 다 남고 한도(8)를 지킨다', async () => {
    const idb = fakeIdb(eight.flatMap(seedOf));
    const a = new RecentStore(indexedDbBackend());
    const b = new RecentStore(indexedDbBackend());
    const got = await within(Promise.all([a.add('a.nc', blob(3), T), b.add('b.nc', blob(4), T + 5)]), 3000);
    const list = await a.list();
    const reads = await Promise.all([a.read(recentId('a.nc', 3)), b.read(recentId('b.nc', 4))]);
    expect([got, list.length, names(list).filter((n) => n === 'a.nc' || n === 'b.nc').sort(), reads.map((r) => r.kind), idb.live(), uncaught]).toEqual([
      [true, true],
      RECENT_MAX,
      ['a.nc', 'b.nc'],
      ['ok', 'ok'],
      0,
      [],
    ]);
  });

  it('I1 보통(탭 하나): 아홉 번째를 넣으면 가장 오래된 것만 지우고, 다시 연 것은 맨 앞', async () => {
    fakeIdb(eight.flatMap(seedOf));
    const a = new RecentStore(indexedDbBackend());
    const ok = await a.add('ninth.nc', blob(6), T);
    await a.touch(eight[1]!.id, T + 1);
    expect([ok, names(await a.list()), (await a.read(eight[0]!.id)).kind]).toEqual([true, ['e2.nc', 'ninth.nc', 'e8.nc', 'e7.nc', 'e6.nc', 'e5.nc', 'e4.nc', 'e3.nc'], 'missing']);
  });

  it('I2: 다른 탭이 지운 기록을 이 탭 목록에서 열면 「찾지 못해 지웠습니다」 — 덮개가 남지 않고 목록에서 빠지며, 남은 기록은 열린다', async () => {
    const x = entry('x.nc', T - 2000);
    const y = entry('y.nc', T - 1000);
    fakeIdb([...seedOf(x), ...seedOf(y)]);
    const app = makeApp(new RecentStore(indexedDbBackend()));
    expect(await until(() => recentRows().length === 2)).toBe(true);
    // 다른 탭이 x를 지웠다
    expect(await new RecentStore(indexedDbBackend()).remove(x.id)).toBe(true);
    const openX = [...document.querySelectorAll<HTMLButtonElement>('.recent-open')].find((b) => b.textContent?.includes('x.nc'))!;
    openX.click();
    expect(await until(() => errorsShown().includes('찾지 못해'))).toBe(true);
    expect(await until(() => recentRows().length === 1)).toBe(true);
    const shown = [app.state().error, idle(app), recentRows()];
    const openY = [...document.querySelectorAll<HTMLButtonElement>('.recent-open')].find((b) => b.textContent?.includes('y.nc'))!;
    openY.click();
    expect(await until(() => app.state().docName === 'y.nc' && idle(app))).toBe(true);
    await tick();
    expect([shown, uncaught]).toEqual([['x.nc: 이 브라우저에 저장된 내용을 찾지 못해 최근 문서에서 지웠습니다.', true, ['y.nc']], []]);
  });

  it('I4: 다른 탭의 판 올림(versionchange)으로 열자마자 닫힌 연결은 다시 쓰지 않고 새 연결로 한 번 더 — 읽기·넣기가 되고 남은 연결 0', async () => {
    const idb = fakeIdb(eight.slice(0, 2).flatMap(seedOf));
    const a = new RecentStore(indexedDbBackend());
    const got: unknown[] = [];
    for (const run of [() => a.list().then(names), () => a.add('v.nc', blob(7), T), () => a.read(eight[0]!.id).then((r) => r.kind)] as (() => Promise<unknown>)[]) {
      const before = idb.st.opens;
      idb.st.versionchangeNext = 1;
      got.push([await within(run(), 3000), idb.st.opens - before >= 2, idb.live()]);
      // 일 사이 다른 탭이 판을 올려도 이 탭이 쥔 연결이 없다
      idb.versionChangeAll();
    }
    expect([got, names(await a.list()), uncaught]).toEqual([
      [
        [['e2.nc', 'e1.nc'], true, 0],
        [true, true, 0],
        ['ok', true, 0],
      ],
      ['v.nc', 'e2.nc', 'e1.nc'],
      [],
    ]);
  });

  it('I7: 공유 받은 자리를 연 탭은 제 자리와 오래 남은 자리만 지운다 — 서비스 워커가 다른 창에 막 보낸 자리는 그 창이 연다', async () => {
    const now = Date.now();
    // 서비스 워커 putShare 꼴 열쇠: 시각(36진)-난수
    const key = (t: number, r: string): string => `${t.toString(36)}-${r}`;
    const slot = (name: string): { time: number; files: { name: string; data: Blob }[] } => ({ time: now, files: [{ name, data: blob(9) }] });
    const own = key(now, 'aaaaaa');
    const fresh = key(now + 1500, 'bbbbbb');
    const stale = key(now - 3_600_000, 'cccccc');
    const ahead = key(now + 86_400_000, 'dddddd');
    const idb = fakeIdb([
      [`share:${own}`, slot('own.nc')],
      [`share:${fresh}`, slot('fresh.nc')],
      [`share:${stale}`, slot('stale.nc')],
      [`share:${ahead}`, slot('ahead.nc')],
    ]);
    const first = await new RecentStore(indexedDbBackend()).takeShare(own);
    const left = [...idb.data.keys()].sort();
    const second = await new RecentStore(indexedDbBackend()).takeShare(fresh);
    const fileNames = (r: Awaited<ReturnType<RecentStore['takeShare']>>): string[] | string => (r.kind === 'ok' ? r.files.map((f) => f.name) : r.kind);
    expect([fileNames(first), left, fileNames(second), [...idb.data.keys()], uncaught]).toEqual([['own.nc'], [`share:${fresh}`], ['fresh.nc'], [], []]);
  });
});

describe('보통 — 파일을 열면 최근 문서에 남는다(탭 하나)', () => {
  it('연 파일이 IndexedDB 가짜에 남고 목록 맨 앞', async () => {
    fakeIdb(seedOf(entry('old.nc', Date.now() - 5000)));
    const app = makeApp(new RecentStore(indexedDbBackend()));
    const file = new NodeFile([SAMPLE as Uint8Array<ArrayBuffer>], 'part.nc') as unknown as File;
    expect(await within(app.openFile(file), 3000)).toBe(true);
    expect(await until(() => recentRows()[0] === 'part.nc')).toBe(true);
    expect(await within(app.openSample(), 3000)).toBe(true);
    await tick();
    expect([recentRows(), app.state().docName, uncaught]).toEqual([['part.nc', 'old.nc'], NC_SAMPLE_NAME, []]);
  });
});
