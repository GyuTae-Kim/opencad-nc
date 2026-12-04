// @vitest-environment jsdom
/**
 * 246차: 옛 문서 메모리 남음 — 새 문서를 연 뒤 옛 문서 A(문서 객체·해석 결과·장면·측정 기록)·A의 경로 배열(Float32Array 등)·A 깎기의 장면·조각 메시·
 * 깎기 이동·워커·찾은 줄이 앱에서 닿는 자리에 남지 않는다. 감사 표는 .runtime/r246/progress.md와 같은 번호(A 앱·S 깎기·R 실행기·P 패널).
 * gc를 부르지 않는다(--expose-gc 없음) — 앱 객체에서 시작해 닿는 것을 따라가는 걸음(도달 가능성)과 깎기 워커 끝냄(terminate) 셈만 본다.
 * 걸음: 넓이 우선, 본 것은 Map(어디서 왔는지 — 실패 글에 길), 한도 20만 객체(넘으면 실패가 아니라 「한도」로 적음). 따라가는 것: 객체의 자기 속성 값(getter는 부르지 않음)·
 * 배열·Map(열쇠와 값)·Set. 건너뜀: DOM 마디·창(EventTarget), 코어 뷰어(가짜 — setScene으로 바뀌면 코어 몫), 워커 객체 안(가짜 Worker — 끝내면 그 메모리는 워커와 함께
 * 놓인다: 앱이 옛 워커 객체를 쥐는지만 본다). 못 따라감(셈만 적음): 닫힌 함수·약속 안, WeakMap·WeakSet·WeakRef(통과).
 * 닫힌 함수는 겉으로 본다: 깎기 「다시 시도」 알림은 누르면 닫히고(버튼과 함께 콜백이 떨어짐), 재생 고리의 프레임은 새 문서에 거두고, 찾기 셈 글 함수는 새 문서에 빈 글로.
 * - 고친 것: sim.ts SimView — 깎기를 멈추면(stop) 소재 장면을 지은 문서 장면 열쇠(composedFor — S5)가 옛 장면(공구 경로 배열)을 쥐었고, 새 문서(docChanged)에
 *   판재 가공 하나씩 따라가기 차례(steps — S2)가 옛 판재 이동(배열)을 쥐었다. panel.ts NcPanel — 코드 탭을 그리지 않는 새 문서(판재 파일은 가공 탭이 처음)면
 *   코드 목록·찾기·경고 줄 열쇠(codeFor·findFor·warnLinesFor — P2~P4)와 찾은 줄(findHits)·찾기 셈 글 함수(findText — 찾은 줄 목록을 잡음)가 옛 해석 결과를 쥐었다.
 * - 지킴: 깎기 워커는 새 문서에 끝내고 새 워커에 새 gen으로 init(S10), 실행기는 새 init이 앞 상태(격자·엔진·저장점)를 바꿈(R1), 재생 고리는 새 문서에 거둠(A15),
 *   측정 붙잡기 열쇠(A7)·장면 알림 열쇠(A8)는 새 문서로, 깎기 조각·옛 해석 결과는 끝낸 뒤 앱에서 닿지 않음(S1·S3·S4).
 * 실제 앱(jsdom)·가짜 뷰어·해석은 같은 스레드(parseForView)·깎기 워커는 같은 실행기(SimRunner)를 같은 스레드에서 돌리는 가짜(sim.test 꼴), 작은 격자(긴 변 256칸)·작은 문서 둘.
 * 기다림은 마감 시간 안 조건으로(ci-guard 13번), 가짜는 시험마다 처음 꼴로.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ctl = vi.hoisted(() => ({ simFail: false }));

const fake = vi.hoisted(() => {
  interface FakeMesh {
    id: string;
    positions?: Float32Array;
    colors?: Float32Array;
    normals?: Float32Array;
  }
  interface FakeScene {
    meshes: FakeMesh[];
  }
  class FakeViewer {
    static last: FakeViewer | null = null;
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
    /** 받은 장면(setScene) — 걸음은 뷰어 안을 건너뛰고, 시험이 A 깎기 장면·조각 메시를 집는 데만 쓴다 */
    scenes: FakeScene[] = [];
    current: FakeScene | null = null;
    measureCbs: ((m: unknown) => void)[] = [];
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      FakeViewer.last = this;
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return this.current;
    }
    setScene(s: FakeScene): void {
      this.scenes.push(s);
      this.current = s;
    }
    /** 코어 setMesh처럼 같은 id 자리에서 바꾼 새 장면 객체 */
    setMesh(m: FakeMesh): boolean {
      const s = this.current;
      if (!s) return false;
      const meshes = s.meshes.slice();
      const k = meshes.findIndex((x) => x.id === m.id);
      if (k >= 0) meshes[k] = m;
      else meshes.push(m);
      this.current = { ...s, meshes };
      return true;
    }
    onMeasure(cb: (m: unknown) => void): () => void {
      this.measureCbs.push(cb);
      return () => {};
    }
    getCamera(): object {
      return { cam: 1 };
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
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object, () => {}, []);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});
// 깎기 조각: simFail이면 받기 실패(던진 공장은 캐시되지 않아 「다시 시도」가 공장을 다시 부른다 — loadfail211 꼴)
vi.mock('../../src/app/sim', async (importOriginal) => {
  if (ctl.simFail) throw new TypeError('Failed to fetch dynamically imported module: http://127.0.0.1/assets/sim-x.js');
  return importOriginal();
});

import { NcViewerApp } from '../../src/app/app';
import type { NcDoc } from '../../src/app/doc';
import { RecentStore } from '../../src/app/recent';
import { parseGcode } from '../../src/gcode';
import { gridFor } from '../../src/sim/grid';
import type { SimRequest, SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';
import type { SimTool } from '../../src/sim/tool';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

const PROGRAM_A = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
const PROGRAM_B = 'G21 G90 G17\nT2 M6\nS1200 M3\nG0 X0 Y0 Z5\nG1 Z-2 F80\nG1 X15 Y8\nG0 Z5\nM30\n';
/** 판 600 × 400 × 19: 윗면 구멍·포켓, 옆면 구멍, 아랫면 구멍(sim.test PANEL_MPR과 같음) */
const PANEL_A = [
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
  '<102 \\BohrVert\\',
  'XA="100"',
  'YA="100"',
  'TI="10"',
  'DU="8"',
  '',
  '<112 \\Tasche\\',
  'XA="300"',
  'YA="200"',
  'LA="100"',
  'BR="50"',
  'TI="10"',
  '',
  '<103 \\BohrHoriz\\',
  'XA="0"',
  'YA="100"',
  'ZA="9.5"',
  'DU="8"',
  'TI="30"',
  'BM="XP"',
  '',
  '<131 \\UfluBohr\\',
  'XA="500"',
  'YA="300"',
  'TI="10"',
  'DU="15"',
  '!',
  '',
].join('\n');
/** 작은 판 300 × 200 × 19 · 윗면 구멍 하나 */
const PANEL_B = ['[H', 'VERSION="4.0 Alpha"', '_BSX=300', '_BSY=200', '_BSZ=19', '', '<100 \\WerkStck\\', 'LA="300"', 'BR="200"', 'DI="19"', '', '<102 \\BohrVert\\', 'XA="50"', 'YA="50"', 'TI="10"', 'DU="8"', '!', ''].join('\n');
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const open = (app: NcViewerApp, name: string, text: string): Promise<boolean> => app.openBuffer(name, bytes(text));
/** 측정 결과 하나(코어 MeasureResult 꼴) */
const MEAS = { a: [0, 0, -1], b: [20, 0, -1], distance: 20, dx: 20, dy: 0, dz: 0 };

// ───────────────────────── 가짜 깎기 워커(같은 실행기를 이 스레드에서 — 끝내면 메시지·계산을 멈춘다) ─────────────────────────
type InitRequest = Extract<SimRequest, { type: 'init' }>;
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  readonly inits: InitRequest[] = [];
  terminated = false;
  readonly runner = new SimRunner(
    (msg: SimResponse) => void setTimeout(() => !this.terminated && this.onmessage?.({ data: msg }), 0),
    (run) => void setTimeout(() => !this.terminated && run(), 0),
  );
  constructor() {
    FakeWorker.made.push(this);
  }
  postMessage(msg: SimRequest): void {
    if (msg.type === 'init') this.inits.push(msg);
    if (!this.terminated) this.runner.handle(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
}

// ───────────────────────── 걸음(도달 가능성) ─────────────────────────
const LIMIT = 200_000;
interface Walk {
  /** 본 객체 → [어디서, 열쇠] */
  seen: Map<object, [object | null, string]>;
  limited: boolean;
  funcs: number;
  promises: number;
  weak: number;
  opaque: number;
}
/** root에서 닿는 객체(넓이 우선). opaque는 세되 안은 따라가지 않는다(코어 뷰어·워커) */
function walk(root: object, opaque: (v: object) => boolean = () => false): Walk {
  const r: Walk = { seen: new Map([[root, [null, '']]]), limited: false, funcs: 0, promises: 0, weak: 0, opaque: 0 };
  const queue: object[] = [root];
  const add = (v: unknown, from: object, key: string): void => {
    if (typeof v === 'function') {
      r.funcs++;
      return;
    }
    if (v === null || typeof v !== 'object' || r.seen.has(v) || v instanceof EventTarget) return;
    if (r.seen.size >= LIMIT) {
      r.limited = true;
      return;
    }
    r.seen.set(v, [from, key]);
    if (opaque(v)) r.opaque++;
    else if (v instanceof WeakMap || v instanceof WeakSet || v instanceof WeakRef) r.weak++;
    else if (v instanceof Promise) r.promises++;
    else if (!ArrayBuffer.isView(v) && !(v instanceof ArrayBuffer)) queue.push(v);
  };
  for (let i = 0; i < queue.length; i++) {
    const o = queue[i]!;
    if (o instanceof Map) for (const [k, val] of o) add(k, o, '.(열쇠)'), add(val, o, `.get(${typeof k === 'string' ? JSON.stringify(k) : typeof k})`);
    else if (o instanceof Set) for (const val of o) add(val, o, '.(값)');
    else if (Array.isArray(o)) o.forEach((val, j) => add(val, o, `[${j}]`));
    else
      for (const k of Reflect.ownKeys(o)) {
        const d = Object.getOwnPropertyDescriptor(o, k);
        if (d && 'value' in d) add(d.value, o, `.${String(k)}`);
      }
  }
  return r;
}
function pathOf(w: Walk, o: object): string {
  const parts: string[] = [];
  for (let at: object | null = o, n = 0; at && n < 60; n++) {
    const [from, key]: [object | null, string] = w.seen.get(at)!;
    parts.unshift(key);
    at = from;
  }
  return `app${parts.join('')}`;
}
/** 걸음이 닿은 표적(이름 ← 길) — 비어야 한다 */
const reached = (w: Walk, targets: Map<object, string>): string[] => [...targets].filter(([o]) => w.seen.has(o)).map(([o, name]) => `${name} ← ${pathOf(w, o)}`);
/** o에서 닿는 형식 배열(빈 배열은 빼고 — 함께 쓰는 빈 꼴일 수 있다) */
const views = (o: object, opaque?: (v: object) => boolean): Set<object> =>
  new Set([...walk(o, opaque).seen.keys()].filter((x) => ArrayBuffer.isView(x) && x.byteLength > 0));
const note = (what: string, w: Walk): void =>
  console.info(`246차 걸음(${what}): 본 객체 ${w.seen.size} · 닫힌 함수 ${w.funcs}(못 따라감) · 약속 ${w.promises} · 약한 ${w.weak} · 건너뛴 뷰어·워커 ${w.opaque}${w.limited ? ' · 한도(20만)' : ''}`);
/** 앱에서 걷기(코어 뷰어·워커 안은 건너뜀) */
const fromApp = (app: NcViewerApp): Walk => walk(app, (v) => v === app.viewer || v instanceof FakeWorker);
/** 문서 A의 표적: 문서·해석 결과·장면·측정 기록, A의 경로 배열(B에서도 닿는 것은 빼고) */
function docTargets(app: NcViewerApp, a: NcDoc, b: NcDoc): Map<object, string> {
  const t = new Map<object, string>([
    [a, 'A 문서'],
    [a.scene, 'A 장면'],
  ]);
  if (a.nc) t.set(a.nc, 'A 해석 결과');
  if (a.mpr) t.set(a.mpr, 'A 해석 결과(판재)');
  if (a.measure) t.set(a.measure, 'A 측정 기록');
  const opaque = (v: object): boolean => v === app || v === app.viewer || v instanceof FakeWorker;
  const keep = views(b, opaque);
  for (const v of views(a, opaque)) if (!keep.has(v)) t.set(v, `A 경로 배열(${v.constructor.name})`);
  return t;
}
const simSettled = (app: NcViewerApp): boolean => {
  const s = app.state().sim;
  return !!s && s.on && s.shown && !s.computing && !!fake.FakeViewer.last?.current?.meshes.some((m) => m.id.startsWith('sim-'));
};

// ───────────────────────── 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
async function until(cond: () => boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** 프레임은 돌리지 않고 담아 둔다(거두면 뺀다) — 재생 고리의 프레임을 새 문서가 거두는지 본다 */
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번). 깎기 조각은 공장 뒤라 importActual로(import로 받으면 공장이 받기를 허락해 캐시되어 실패시킬 수 없다)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await vi.importActual('../../src/app/sim');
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => (frames.set(++frameId, cb), frameId));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.made = [];
  ctl.simFail = false;
  uncaught.length = 0;
  localStorage.clear();
  // 작은 격자(긴 변 256칸 — 깎기 탭에서 고를 수 있는 가장 작은 해상도)
  localStorage.setItem('opencad-nc.sim', JSON.stringify({ res: 256 }));
});
afterEach(() => {
  for (const w of FakeWorker.made) w.terminate();
  frames.clear();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('246차 옛 문서 메모리 남음: 새 문서를 연 뒤 옛 문서·깎기 결과가 앱에서 닿지 않는다', () => {
  it('G-code A(깎기 「다시 시도」로 켬·재생·측정) → G-code B(깎기 켠 채): A·A 경로 배열·A 깎기 장면·조각 메시·이동·워커에 닿지 않고, 옛 워커는 끝내고 새 워커에 새 gen init', async () => {
    const app = makeApp();
    expect(await open(app, 'a.nc', PROGRAM_A)).toBe(true);
    const docA = app.doc!;
    // 깎기: 조각을 받지 못함 → 알림의 「다시 시도」 → 켜짐(작은 격자) — 누르면 그 알림은 닫힌다(버튼과 함께 콜백이 떨어짐)
    // 332차(B): 받지 못한 까닭(브라우저 글)은 앱이 콘솔에만 적는다(215차 설계 — app.ts setSim). 오류 길을 일부러 시험하므로 받아서 단언한다
    // (전에는 받지 않아 CI 로그 stderr로 19줄이 샜다 — 조각 다섯의 앱 console.error 묶음은 이것 하나). 까닭은 vitest가 모의 공장 오류를 감싸 cause 사슬까지 본다
    const errText = (x: unknown): string => (x instanceof Error ? `${x.message} ${errText(x.cause)}` : x === undefined ? '' : String(x));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    ctl.simFail = true;
    await app.setSim(true);
    const errs = logged.mock.calls.map((a) => a.map(errText).join(' '));
    logged.mockRestore();
    expect([errs.length, errs.every((t) => t.includes('sim-x.js'))], `앱 console.error ${JSON.stringify(errs)}`).toEqual([1, true]);
    const fail = document.querySelector<HTMLElement>('.toasts > .toast.error');
    expect([fail?.textContent?.includes('소재 깎기을(를) 불러오지 못했습니다.'), fail?.querySelector('.toast-act')?.textContent]).toEqual([true, '다시 시도']);
    ctl.simFail = false;
    fail!.querySelector<HTMLButtonElement>('.toast-act')!.click();
    expect([fail!.isConnected, document.querySelectorAll('.toasts > .toast.error').length]).toEqual([false, 0]);
    expect(await until(() => simSettled(app)), '깎기가 다 모여 소재 장면이 올라감').toBe(true);
    const [wA] = FakeWorker.made;
    const initA = wA!.inits[0]!;
    const stA = (wA!.runner as unknown as { st: { grid: { h: Float32Array } } | null }).st;
    // A 깎기 표적: 소재 장면(코어에 올린 것과 setMesh로 바꾼 것)·조각 메시·그 배열(삼각형 번호는 같은 크기 조각끼리 함께 써 뺀다 — S8)·깎기 이동·워커·워커 쪽 격자
    const raw = fake.FakeViewer.last!;
    const simA = new Map<object, string>([
      [wA!, 'A 깎기 워커'],
      [initA.moves, 'A 깎기 이동'],
    ]);
    if (stA) simA.set(stA.grid, 'A 깎기 격자(워커 쪽)').set(stA.grid.h, 'A 깎기 격자 높이');
    for (const s of [...raw.scenes, raw.current!])
      if (s.meshes.some((m) => m.id.startsWith('sim-'))) {
        simA.set(s, 'A 깎기 장면');
        for (const m of s.meshes.filter((x) => x.id.startsWith('sim-'))) {
          simA.set(m, `A 조각 메시(${m.id})`);
          for (const a of [m.positions, m.colors, m.normals]) if (a) simA.set(a, `A 조각 메시 배열(${m.id})`);
        }
      }
    expect(simA.size).toBeGreaterThan(6);
    // 재생(프레임은 담아 둠)·측정(코어가 알린 결과 하나)
    // 재생 고리의 프레임 = togglePlay가 처음 청한 프레임(그 뒤 다시 그리기가 더 청할 수 있다)
    const playFrame = frameId + 1;
    app.togglePlay();
    expect([app.state().playing, frames.has(playFrame)]).toEqual([true, true]);
    expect(await until(() => app.state().measureTools)).toBe(true);
    app.toggleMeasure(true);
    for (const cb of raw.measureCbs) cb({ ...MEAS });
    expect([app.state().measuring, !!docA.measure]).toEqual([true, true]);

    expect(await open(app, 'b.nc', PROGRAM_B)).toBe(true);
    const docB = app.doc!;
    const wB = FakeWorker.made.at(-1)!;
    // S10: 옛 워커는 끝냄, 새 워커에 새 gen init 하나(옛 이동이 아님) — A15: 재생을 멈추고 그 프레임을 거둠
    expect([wA!.terminated, wB !== wA, wB.terminated, wB.inits.length, wB.inits[0]!.gen > initA.gen, wB.inits[0]!.moves !== initA.moves]).toEqual([true, true, false, 1, true, true]);
    expect([app.state().playing, frames.has(playFrame), app.state().measuring, docB.measure]).toEqual([false, false, true, null]);
    const targets = new Map([...docTargets(app, docA, docB), ...simA]);
    expect(targets.size).toBeGreaterThan(simA.size + 4);
    const w1 = fromApp(app);
    note('G-code B를 연 바로 뒤', w1);
    expect(reached(w1, targets), 'B를 연 바로 뒤(B 깎기가 모이기 전)').toEqual([]);
    // B 깎기가 다 모인 뒤에도
    expect(await until(() => simSettled(app))).toBe(true);
    const w2 = fromApp(app);
    note('B 깎기가 모인 뒤', w2);
    expect(reached(w2, targets), 'B 깎기가 모인 뒤').toEqual([]);
    await app.setSim(false);
    expect([wB.terminated, uncaught]).toEqual([true, []]);
  });

  it('판재 A(코드 탭·찾기·깎기 켜고 끔) → 판재 B(가공 탭이 처음·깎기 끈 채): A 판재 결과·A 깎기 이동(가공 하나씩 따라가기 차례)·A 찾은 줄에 닿지 않고 찾기 셈 글도 놓는다', async () => {
    const app = makeApp();
    expect(await open(app, 'a.mpr', PANEL_A)).toBe(true);
    const docA = app.doc!;
    const api = window.opencadApp!;
    // 코드 탭(판재 파일 글)에서 찾기 한 번(Enter — 찾은 줄을 센다)
    api.setPanelTab('code');
    const find = document.querySelector<HTMLInputElement>('.code-search input')!;
    find.value = 'XA';
    find.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const panel = app.panel as unknown as { findHits: Int32Array | null; findText: () => string };
    const hitsA = panel.findHits;
    // 찾기 셈 글은 「간 차례/찾은 수」(findGo — 찾은 줄을 잡은 닫힌 함수)
    expect([(hitsA?.length ?? 0) > 0, /^1\/\d+$/.test(panel.findText())]).toEqual([true, true]);
    // 깎기를 켜고(판재 이동·가공 하나씩 따라가기 차례를 짓는다) 끈다
    await app.setSim(true);
    const [wA] = FakeWorker.made;
    const initA = wA!.inits[0]!;
    expect([app.state().sim?.on, (app.state().sim?.panel?.items ?? 0) > 0, wA!.inits.length]).toEqual([true, true, 1]);
    await app.setSim(false);
    expect(wA!.terminated).toBe(true);

    expect(await open(app, 'b.mpr', PANEL_B)).toBe(true);
    const docB = app.doc!;
    expect(docB.panelTab).toBe('ops');
    const targets = docTargets(app, docA, docB);
    targets.set(initA.moves, 'A 깎기 이동(판재)').set(hitsA!, 'A 찾은 줄');
    const keep = views(docB);
    for (const v of views(initA.moves)) if (!keep.has(v)) targets.set(v, `A 깎기 이동 배열(${v.constructor.name})`);
    const w = fromApp(app);
    note('판재 B를 연 뒤', w);
    expect(reached(w, targets), '판재 B를 연 뒤').toEqual([]);
    // 찾기 셈 글 함수(닫힌 함수 — A의 찾은 줄 목록을 잡던 것)는 빈 글로(코드 탭을 그리면 지금처럼 다시 찾는다)
    expect([panel.findText(), uncaught]).toEqual(['', []]);
  });

  it('깎기 실행기(워커 몸통 SimRunner — 워커 안 상태): 새 init이 앞 gen의 상태(격자·엔진·저장점)를 바꿔 실행기에서 닿지 않는다', () => {
    const p = parseGcode(PROGRAM_A, { initialPosition: [0, 0, 50] });
    const m = p.moves;
    const tool: SimTool = { kind: 'flat', diameter: 6, corner: 0, angle: 118 };
    const grid = gridFor({ min: [-5, -5, -3], max: [25, 15, 0] }, 60);
    const init = (gen: number): SimRequest => ({
      type: 'init',
      gen,
      moves: { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: p.arcs.center, arcPlane: p.arcs.plane, arcSweep: p.arcs.sweep },
      grid,
      tools: [{ number: 1, tool }],
      defaultTool: tool,
      mode: 'depth',
      rapidTol: 0.01,
      checkpointBytes: 1 << 22,
      target: { move: m.count, frac: 0 },
    });
    const runs: (() => void)[] = [];
    const out: number[] = [];
    const r = new SimRunner(
      (msg) => void out.push(msg.gen),
      (run) => void runs.push(run),
      1e9,
    );
    type St = { gen: number; grid: object; engine: object };
    const st = (): St | null => (r as unknown as { st: St | null }).st;
    r.handle(init(1));
    // 앞 gen은 끝까지 한 번 계산(조각·저장점·사건까지)
    while (runs.length) runs.shift()!();
    const st1 = st()!;
    r.handle(init(2));
    const st2 = st()!;
    const old = new Map<object, string>([
      [st1, '앞 gen 상태'],
      [st1.grid, '앞 격자'],
      [st1.engine, '앞 엔진(저장점)'],
    ]);
    const keep = views(st2);
    for (const v of views(st1)) if (!keep.has(v)) old.set(v, `앞 격자·저장점 배열(${v.constructor.name})`);
    const w = walk(r);
    expect([out, st1.gen, st2.gen, w.seen.has(st2.grid), old.size > 3, reached(w, old)]).toEqual([[1], 1, 2, true, true, []]);
  });
});
