// @vitest-environment jsdom
/**
 * 239차: 끝난 뒤 늦게 도는 콜백 — 나중에 도는 콜백(setTimeout·requestAnimationFrame·약속 뒤 코드)이 그것을 건 파일·재생·깎기·창·측정이 이미 끝난 뒤(새 파일 열기·멈춤·끄기·닫기·Esc)
 * 돌아 옛 상태를 건드리지 않는지 본다. 감사 표는 .runtime/r239/progress.md 표 1(시계·rAF·워커)·표 2(약속 뒤 길)와 같은 번호.
 * - 고친 것(표 2 A5~A10 — app.ts 파일을 여는 길): openFile·openFiles·addFiles·openSample·openShared·openRecentId는 openBuffer 앞 기다림(파일 읽기·예제 조각 받기·공유 받은 파일 읽기·
 *   최근 문서 목록) 뒤에 openBuffer가 새 차례(loadSeq)를 받아, 그 사이 시작한 새 열기를 버리고 늦게 끝난 앞 고름을 열었다(addFiles는 잡아 둔 옛 문서를 다시 열어 새 문서를 바꿈).
 *   openRecent 꼴로 기다림 앞에 차례를 잡고 뒤에 다르면 버린다.
 * - 지킴(실제 앱): 재생 고리(R5 — 새 파일이 멈추고 rAF를 거둠)·깎기 워커 결과(X2·A17 — 새 파일 뒤 옛 차례(gen) 결과·오류는 버림).
 * - 소스 글: src의 시계·rAF·워커·마이크로태스크 줄과 거두는 줄은 모두 표에(줄 글 그대로, 수까지 — 판정과 함께), 열기 길의 차례 잡기·견주기도 함수마다 —
 *   짝 없는 자리가 표 밖으로 새로 생기면 실패(listeners238 줄 글 셈과 같은 꼴; setTimeout 파일별 수는 timing230 SITES와 같다).
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), 깎기 워커는 받은 글을 적는 칸. rAF는 손으로 돌리는 줄(가짜), 기다림은 약속으로(횟수 기다림 없음 — ci-guard 13번).
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      return parseForView(
        name,
        new Uint8Array(data),
        (opts ?? {}) as object,
        () => {},
        extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })),
      );
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore, recentId } from '../../src/app/recent';
import { NC_SAMPLE_NAME } from '../../src/view/sample';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const MAIN = '%\nO1000 (MAIN)\nG21 G17 G90 G54\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nM98 P1001\nG0 X100 Y0\nM30\n%\n';
const SUB = '%\nO1001 (SUB)\nG1 Z-1 F100\nX10\nG0 Z5\nM99\n%\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;

/** 고른 파일 흉내 — 읽기(arrayBuffer)가 끝나는 때를 시험이 정한다(큰 파일 읽기) */
function slowFile(name: string): { file: File; finish: (text: string) => void } {
  let done!: (b: ArrayBuffer) => void;
  const got = new Promise<ArrayBuffer>((r) => (done = r));
  const file = { name, size: 64, slice: () => ({ arrayBuffer: () => got }), arrayBuffer: () => got } as unknown as File;
  return { file, finish: (text) => done(bytes(text)) };
}

// ───────────────────────── 가짜 rAF(손으로 돌림)·깎기 워커 ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
/** 지금 걸린 프레임을 한 번 돌린다(그 안에서 건 것은 다음 번) */
function frame(t: number): void {
  const now = [...frames];
  frames.clear();
  for (const [, cb] of now) cb(t);
}
interface Posted {
  type: string;
  gen: number;
}
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  readonly posted: Posted[] = [];
  terminated = false;
  constructor() {
    FakeWorker.made.push(this);
  }
  postMessage(msg: Posted): void {
    this.posted.push(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
}

function makeApp(backend: MemoryBackend = memoryBackend()): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(backend) });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 238차 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/view/sample');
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
  // 공유 받은 파일·최근 문서 내용(Blob → File — 읽기 arrayBuffer가 있는 Node 꼴, pwa 시험 꼴)
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  frames.clear();
  FakeWorker.made = [];
  localStorage.clear();
});
afterEach(() => {
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('239차 고친 것(표 2 A5~A10): 열기 앞 기다림 사이에 시작한 새 열기를 늦게 끝난 앞 고름이 덮지 않는다', () => {
  it('A5 openFile: 큰 파일을 읽는 사이 다른 파일을 열면, 읽기가 늦게 끝나도 그 파일을 열지 않는다(새 파일 그대로)', async () => {
    const app = makeApp();
    const big = slowFile('big.nc');
    const a = app.openFile(big.file);
    expect(await app.openBuffer('b.nc', bytes(PROGRAM))).toBe(true);
    big.finish(PROGRAM);
    expect([await a, app.state().docName]).toEqual([false, 'b.nc']);
  });

  it('A6 openFiles: 여러 파일을 읽는 사이 다른 파일을 열면, 읽기가 늦게 끝나도 그 작업을 열지 않는다', async () => {
    const app = makeApp();
    const main = slowFile('main.nc');
    const sub = { name: 'O1001.nc', size: 64, arrayBuffer: async () => bytes(SUB) } as unknown as File;
    const a = app.openFiles([main.file, sub]);
    expect(await app.openBuffer('b.nc', bytes(PROGRAM))).toBe(true);
    main.finish(MAIN);
    expect([await a, app.state().docName, app.state().jobFiles]).toEqual([false, 'b.nc', null]);
  });

  it('A7 addFiles: 더할 파일을 읽는 사이 다른 파일을 열면, 잡아 둔 옛 문서에 더해 다시 열지 않는다(새 문서 그대로·작업 파일 없음)', async () => {
    const app = makeApp();
    expect(await app.openBuffer('main.nc', bytes(MAIN))).toBe(true);
    const sub = slowFile('O1001.nc');
    const a = app.addFiles([sub.file]);
    expect(await app.openBuffer('b.nc', bytes(PROGRAM))).toBe(true);
    sub.finish(SUB);
    expect([await a, app.state().docName, app.state().jobFiles]).toEqual([false, 'b.nc', null]);
  });

  it('A8 openSample: 예제 조각을 받는 사이 다른 파일을 열면 예제를 열지 않는다', async () => {
    const app = makeApp();
    const a = app.openSample();
    const b = app.openBuffer('b.nc', bytes(PROGRAM));
    expect([...(await Promise.all([a, b])), app.state().docName]).toEqual([false, true, 'b.nc']);
  });

  it('A9 openShared: 공유 받은 파일을 읽는 사이 다른 파일을 열면 공유 파일을 열지 않는다', async () => {
    const backend = memoryBackend();
    backend.shares.set('k', [{ name: 'shared.nc', data: new NodeBlob([PROGRAM]) as unknown as Blob }]);
    const app = makeApp(backend);
    const a = app.openShared('k');
    const b = app.openBuffer('b.nc', bytes(PROGRAM));
    expect([...(await Promise.all([a, b])), app.state().docName]).toEqual([false, true, 'b.nc']);
  });

  it('A10 openRecentId: 최근 문서 목록을 읽는 사이 다른 파일을 열면 그 최근 문서를 열지 않는다', async () => {
    const backend = memoryBackend();
    const data = new TextEncoder().encode(PROGRAM);
    const id = recentId('part.nc', data.length);
    backend.entries.set(id, { entry: { id, name: 'part.nc', size: data.length, time: 1 }, data: new NodeBlob([data]) as unknown as Blob });
    const app = makeApp(backend);
    const a = app.openRecentId(id);
    const b = app.openBuffer('b.nc', bytes(PROGRAM));
    expect([...(await Promise.all([a, b])), app.state().docName]).toEqual([false, true, 'b.nc']);
  });
});

describe('239차 지킴(실제 앱): 새 파일 뒤 옛 재생·옛 깎기 결과를 그리지 않는다', () => {
  it('R5 재생 고리: 재생 중 새 파일을 열면 rAF를 거두고 멈춘다 — 프레임을 더 돌려도 새 문서는 전체 경로(재생 자리 없음)', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    expect(app.state().docName).toBe(NC_SAMPLE_NAME);
    frame(performance.now());
    app.togglePlay();
    const t0 = performance.now();
    frame(t0 + 200);
    frame(t0 + 400);
    expect([app.state().playing, (app.state().playSec ?? 0) > 0]).toEqual([true, true]);
    expect(await app.openBuffer('b.nc', bytes(PROGRAM))).toBe(true);
    for (let i = 1; i <= 5; i++) frame(t0 + 400 + i * 200);
    expect([app.state().docName, app.state().playing, app.state().playSec, frames.size]).toEqual(['b.nc', false, null, 0]);
  });

  it('X2·A17 깎기 워커: 깎기를 켠 채 새 파일을 열면 옛 워커를 끝내고, 그 뒤 온 옛 차례(gen) 결과·오류는 새 문서 깎기 상태에 넣지 않는다', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    await app.setSim(true);
    const [old] = FakeWorker.made;
    const init = old?.posted.find((m) => m.type === 'init');
    expect([app.state().sim?.on, !!init]).toEqual([true, true]);
    expect(await app.openBuffer('b.nc', bytes(PROGRAM))).toBe(true);
    expect([old!.terminated, FakeWorker.made.length]).toEqual([true, 2]);
    const at = { move: 2, frac: 0 };
    old!.onmessage?.({ data: { type: 'update', gen: init!.gen, at, target: at, reached: true, tiles: [], events: [], stats: { removed: 1 } } });
    old!.onmessage?.({ data: { type: 'error', gen: init!.gen, message: '옛 계산 오류' } });
    const sim = app.state().sim!;
    expect([sim.on, sim.at, sim.stats, document.body.textContent?.includes('옛 계산 오류')]).toEqual([true, null, null, false]);
  });
});

// ───────────────────────── 소스 글: 시계·rAF·워커 자리 표 ─────────────────────────
type Guard = '거둠' | '살아 있음' | '차례' | '해 없음';
interface Site {
  /** progress.md 표 1의 번호 */
  readonly row: string;
  readonly file: string;
  /** 그 코드 줄(앞뒤 빈칸 뺌) */
  readonly line: string;
  readonly n?: number;
  readonly guard: Guard;
}
const A = 'src/app/';
/** 표 1: 시계·rAF·워커·마이크로태스크를 거는 줄과 거두는 줄 — 모두 「건드리지 않음」(progress.md 표 1) */
const SITES: readonly Site[] = [
  { row: 'T1', file: `${A}aim.ts`, line: 'this.timer = setTimeout(() => this.start(id), AIM_HOLD_MS);', guard: '거둠' },
  { row: 'T1', file: `${A}aim.ts`, line: 'clearTimeout(this.timer);', guard: '거둠' },
  { row: 'T2', file: `${A}app.ts`, line: 'return Promise.race([p.then(() => undefined, () => undefined), new Promise<void>((r) => (timer = setTimeout(r, ms)))]).finally(() => clearTimeout(timer));', guard: '거둠' },
  { row: 'R1', file: `${A}app.ts`, line: "requestAnimationFrame(() => this.toWarnings());", guard: '해 없음' },
  { row: 'R2', file: `${A}app.ts`, line: 'requestAnimationFrame(() =>', guard: '살아 있음' },
  { row: 'T3', file: `${A}app.ts`, line: 'setTimeout(() => {', guard: '살아 있음' },
  { row: 'R3', file: `${A}app.ts`, line: 'requestAnimationFrame(() => requestAnimationFrame(() => {', guard: '살아 있음' },
  { row: 'R4', file: `${A}app.ts`, line: 'if (window.innerWidth < NARROW_WIDTH && this.viewer) requestAnimationFrame(() => requestAnimationFrame(() => this.viewer?.fit(false)));', guard: '해 없음' },
  { row: 'T4', file: `${A}app.ts`, line: 'setTimeout(() => URL.revokeObjectURL(a.href), 4000);', guard: '해 없음' },
  // 유입 ④-2: 공유용 HTML 내려받기 주소 거두기(그림 저장 T4와 같은 꼴 — 앱 상태를 건드리지 않음)
  { row: 'T4', file: `${A}share-file.ts`, line: 'setTimeout(() => URL.revokeObjectURL(a.href), 4000);', guard: '해 없음' },
  // 574차: 표 CSV·깎은 모양 STL 내려받기 주소 거두기(같은 꼴)
  { row: 'T4', file: `${A}export-data.ts`, line: 'setTimeout(() => URL.revokeObjectURL(a.href), 4000);', guard: '해 없음' },
  // 575차: 견주기를 나눠 돌리는 쉼 — 깨어나면 그 견주기가 아직 이 문서 것인지 보고 아니면 그만둔다(sliced의 alive)
  { row: 'T15', file: `${A}compare-ui.ts`, line: 'await new Promise((r) => setTimeout(r));', guard: '차례' },
  // 590차: 깎은 모양 견주기 — 준비 앞의 쉼(깨어나면 run을 견줘 그 사이 끄거나 다시 시작했으면 그만둔다)·워커(답마다 지금 워커인지 견줌)와 끝내기 둘(끄기·다른 문서 · 끝남·오류)
  { row: 'T18', file: `${A}shape-ui.ts`, line: 'await new Promise((r) => setTimeout(r));', guard: '차례' },
  // 616차: 앞줄을 읽는 동안의 쉼(쉰 뒤 상자를 닫았는지 봄)
  { row: 'T21', file: `${A}replace-ui.ts`, line: 'clearTimeout(timer);', n: 3, guard: '거둠' },
  { row: 'T21', file: `${A}replace-ui.ts`, line: 'timer = window.setTimeout(() => void scan(), WAIT);', guard: '거둠' },
  { row: 'T20', file: `${A}restart-ui.ts`, line: 'await new Promise((r) => setTimeout(r));', guard: '차례' },
  { row: 'X3', file: `${A}shape-ui.ts`, line: "const w = (this.worker = new Worker(new URL('../worker/shape.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-shape' }));", guard: '차례' },
  { row: 'X3', file: `${A}shape-ui.ts`, line: 'this.worker?.terminate();', guard: '거둠' },
  // 640차: 공구를 바꿔 깎은 모양을 한 번 견주고 끝나는 워커(답 · 오류 · 그만두기에 끝냄 — sim.ts once와 같은 꼴)
  { row: 'X3', file: `${A}swap-ui.ts`, line: "const w = new Worker(new URL('../worker/shape.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-shape' });", guard: '차례' },
  { row: 'X3', file: `${A}swap-ui.ts`, line: 'w.terminate();', guard: '거둠' },
  { row: 'X3', file: `${A}rest-ui.ts`, line: "const w = new Worker(new URL('../worker/rest.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-rest' });", guard: '차례' },
  { row: 'X3', file: `${A}rest-ui.ts`, line: 'w.terminate();', guard: '거둠' },
  // 661차: 3D 모형을 들고 있는 워커(상자를 닫으면 끝냄, 늦은 답은 요청의 번호로 버림)
  { row: 'X3', file: `${A}craft-solid-ui.ts`, line: "const w = (this.worker = new Worker(new URL('../worker/solid.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-solid' }));", guard: '차례' },
  { row: 'X3', file: `${A}craft-solid-ui.ts`, line: 'this.worker?.terminate();', guard: '거둠' },
  { row: 'R5', file: `${A}app.ts`, line: 'this.raf = requestAnimationFrame(tick);', n: 2, guard: '거둠' },
  { row: 'R5', file: `${A}app.ts`, line: 'if (this.raf) cancelAnimationFrame(this.raf);', guard: '거둠' },
  { row: 'X1', file: `${A}client.ts`, line: 'this.worker?.terminate();', guard: '거둠' },
  { row: 'X1', file: `${A}client.ts`, line: "const w = new Worker(new URL('../worker/parse.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-parse' });", guard: '차례' },
  { row: 'X1', file: `${A}client.ts`, line: 'w.terminate();', guard: '거둠' },
  { row: 'T5', file: `${A}dom.ts`, line: 'clearTimeout(t.timer);', guard: '거둠' },
  { row: 'T5', file: `${A}dom.ts`, line: 't.timer = setTimeout(() => {', guard: '거둠' },
  // 276차: 알림 칸 묶기(calm — 1초 안에 다시 온 글은 1초가 찰 때 하나). 같은 열쇠는 앞 시계를 거두고, 칸이 숨거나 곧바로 넣을 때 거둔다(덮개 단계 글 — 숨으면,
  // 판재 따라가기 고르기 — 끌기가 아닌 걸음·그새 다른 문서면 넣지 않음)
  { row: 'T13', file: `${A}dom.ts`, line: 'clearTimeout(s.t);', guard: '거둠' },
  { row: 'T13', file: `${A}dom.ts`, line: 'if (wait > 0) s.t = setTimeout(() => calm(key, put), wait);', guard: '거둠' },
  // 498차: 그래픽 문맥을 잃은 뒤 10초 할 일 안내(SKP 480과 같은 꼴) — 되찾음이 거두고, 울릴 때 그 잃음 안내가 아니면 아무것도 하지 않음
  { row: 'T14', file: `${A}app.ts`, line: 'stuck = setTimeout(() => {', guard: '거둠' },
  { row: 'T14', file: `${A}app.ts`, line: 'clearTimeout(stuck);', guard: '거둠' },
  { row: 'R6', file: `${A}measure-lock.ts`, line: 'this.raf = requestAnimationFrame(() => {', n: 2, guard: '해 없음' },
  { row: 'R7', file: `${A}measure-lock.ts`, line: 'requestAnimationFrame(() => {', guard: '차례' },
  { row: 'R8', file: `${A}panel.ts`, line: 'requestAnimationFrame(() => {', guard: '해 없음' },
  { row: 'R9', file: `${A}panel.ts`, line: 'requestAnimationFrame(() => {', guard: '살아 있음' },
  // 288차: 찾기 훑기(findScan)도 미룬 찾기를 거둔다(멈추기 전 Enter가 훑으면 같은 글로 다시 훑지 않게) — 둘
  { row: 'T6', file: `${A}panel-late.ts`, line: 'clearTimeout(p.findTimer);', n: 2, guard: '거둠' },
  { row: 'T6', file: `${A}panel-late.ts`, line: 'p.findTimer = window.setTimeout(() => p.findScan(), 250);', guard: '거둠' },
  { row: 'R10', file: `${A}shortcuts.ts`, line: 'requestAnimationFrame(() =>', guard: '차례' },
  { row: 'T7', file: `${A}shortcuts.ts`, line: 'setTimeout(() => {', guard: '차례' },
  { row: 'T8', file: `${A}shortcuts.ts`, line: 'setTimeout(() => me === turn && say.replaceChildren(), 5000);', guard: '차례' },
  // 576차: 숫자 칸을 나간 다음 차례에 탭 다시 그리기(지금 문서의 지금 탭을 그림 — 미룬 것이 없으면 아무것도 안 함) — 둘
  { row: 'T9', file: `${A}sim.ts`, line: 'window.setTimeout(() => {', n: 2, guard: '살아 있음' },
  // 577차: 정보 탭 숫자 칸을 나간 다음 차례에 친 값을 지금 설정 위에 건다(그 사이 걸었거나 없으면 아무것도 안 함)
  { row: 'T16', file: `${A}panel-info.ts`, line: 'window.setTimeout(() => {', guard: '살아 있음' },
  // 577차: 작업 시트 — 번역층이 넣은 마디를 옮길 한 차례(그 뒤는 누른 인쇄 한 번) · iframe이 인쇄 창을 막았는지 1초 뒤 한 번(창이 떴으면 아무것도 안 함)
  { row: 'T17', file: `${A}sheet.ts`, line: 'await new Promise((r) => setTimeout(r));', guard: '해 없음' },
  { row: 'T17', file: `${A}sheet.ts`, line: 'setTimeout(() => {', guard: '차례' },
  { row: 'X2', file: `${A}sim.ts`, line: "const simWorker = (): Worker => new Worker(new URL('../worker/sim.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-sim' });", guard: '차례' },
  // 607차: 작업 시트의 깎는 양만 재는 워커 — 답이 오거나 그만두면 끝낸다(그 뒤의 늦은 사건은 아무것도 하지 않음)
  { row: 'X2', file: `${A}sim.ts`, line: 'w.terminate();', guard: '거둠' },
  { row: 'X2', file: `${A}sim.ts`, line: 'this.worker?.terminate();', guard: '거둠' },
  // 613차: 고정구에 닿는지 셈하는 워커와 고정구 파일을 읽는 워커 — 답이 오거나 새로 셈하거나 끄면 끝낸다(그 뒤의 늦은 사건은 job을 견줘 버림)
  { row: 'X4', file: `${A}fixture-ui.ts`, line: 'this.job?.terminate();', n: 2, guard: '거둠' },
  { row: 'X4', file: `${A}fixture-ui.ts`, line: 'w.terminate();', n: 3, guard: '거둠' },
  // 614차: 선반을 깎는 워커(새로 시작하거나 끄면)와, 작업 시트를 위해 한 번 끝까지 깎아 보는 워커(답 · 오류 · 그만두기에)
  { row: 'X4', file: `${A}turn-ui.ts`, line: 'this.w?.terminate();', n: 1, guard: '거둠' },
  { row: 'X4', file: `${A}turn-ui.ts`, line: 'w.terminate();', n: 1, guard: '거둠' },
  // 615차: 줄 고치기 — 치기를 멈춘 뒤 다시 읽기 · 읽는 중이라고 말하기 · 남겨 두기(문서를 떠나면 모두 거둠 — drop), 칸이 떨어졌는지 · 자판이 뜬 뒤 줄 보이기(칸이 있을 때만)
  { row: 'T19', file: `${A}edit-ui.ts`, line: 'for (const t of Object.values(this.timers)) clearTimeout(t);', guard: '거둠' },
  { row: 'T19', file: `${A}edit-ui.ts`, line: 'clearTimeout(this.timers.read);', guard: '거둠' },
  { row: 'T19', file: `${A}edit-ui.ts`, line: 'this.timers.read = window.setTimeout(() => this.parse(), ms);', guard: '거둠' },
  { row: 'T19', file: `${A}edit-ui.ts`, line: 'clearTimeout(this.timers.slow);', n: 2, guard: '거둠' },
  { row: 'T19', file: `${A}edit-ui.ts`, line: 'this.timers.slow = window.setTimeout(() => {', guard: '거둠' },
  { row: 'T19', file: `${A}edit-ui.ts`, line: 'clearTimeout(this.timers.keep);', n: 2, guard: '거둠' },
  { row: 'T19', file: `${A}edit-ui.ts`, line: 'this.timers.keep = window.setTimeout(() => this.save(), KEEP);', guard: '거둠' },
  { row: 'R12', file: `${A}edit-ui.ts`, line: 'requestAnimationFrame(() => {', guard: '살아 있음' },
  { row: 'R12', file: `${A}edit-ui.ts`, line: 'requestAnimationFrame(() => this.input && this.p.code?.reveal(this.line));', guard: '살아 있음' },
  { row: 'Q1', file: `${A}sim.ts`, line: 'queueMicrotask(() => (this.errorNew = false));', guard: '해 없음' },
  { row: 'T10', file: `${A}sim.ts`, line: 'this.refreshTimer = window.setTimeout(', guard: '해 없음' },
  { row: 'T11', file: `${A}sim.ts`, line: 'this.refreshTimer = window.setTimeout(() => {', guard: '해 없음' },
  { row: 'T12', file: 'src/sim/runner.ts', line: 'private readonly later: (run: () => void) => void = (run) => setTimeout(run, 0),', guard: '거둠' },
  { row: 'R11', file: 'src/view/vlist.ts', line: 'this.raf = requestAnimationFrame(() => {', guard: '해 없음' },
];
const TIMER = /\b(?:setTimeout|setInterval|requestAnimationFrame|requestIdleCallback|queueMicrotask|clearTimeout|clearInterval|cancelAnimationFrame)\(|new Worker\(|\.terminate\(\)/;

function srcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir)).sort()) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...srcFiles(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}

/** 표 2: 파일을 여는 길 — 기다림 앞에 차례를 잡고(++면 새 차례) 기다림 뒤에 견준다(A1~A4 지킴, A5~A10 239차 고침) */
const OPENS: readonly [row: string, sig: string][] = [
  ['A1', 'async openBuffer('],
  ['A2', 'async reparse('],
  ['A3', 'async openUrl('],
  ['A4', 'async openRecent('],
  ['A5', 'async openFile('],
  ['A6', 'async openFiles('],
  ['A7', 'async addFiles('],
  // 646차: 예제 열기와 사전 예제의 한 길
  ['A8', 'private async openMade<M>('],
  ['A9', 'async openShared('],
  ['A10', 'async openRecentId('],
];
/** 클래스 메서드 몸통(두 칸 들여 쓴 이름 줄부터 두 칸 들여 쓴 닫는 괄호 줄까지) */
function body(src: string, sig: string): string {
  const at = src.indexOf(`\n  ${sig}`);
  if (at < 0) return '';
  const end = src.indexOf('\n  }\n', at);
  return src.slice(at, end < 0 ? undefined : end);
}

describe('소스 글: 끝난 뒤 늦게 도는 콜백 자리(239차)', () => {
  it('시계·rAF·워커·마이크로태스크를 거는 줄과 거두는 줄은 모두 표에(수까지, 판정과 함께) — 리드 셈 setTimeout 12·clearTimeout 4·rAF 13·cancelAnimationFrame 1·Worker 2·terminate 3', () => {
    const want = new Map<string, number>();
    for (const s of SITES) want.set(`${s.file}\t${s.line}`, (want.get(`${s.file}\t${s.line}`) ?? 0) + (s.n ?? 1));
    const seen = new Map<string, number>();
    const strays: string[] = [];
    for (const f of srcFiles('src'))
      for (const raw of read(f).split('\n')) {
        if (/^\s*(\/\/|\*|\/\*)/.test(raw) || !TIMER.test(raw)) continue;
        const k = `${f}\t${raw.trim()}`;
        if (want.has(k)) seen.set(k, (seen.get(k) ?? 0) + 1);
        else strays.push(`${f}: ${raw.trim()}`);
      }
    expect(strays, '표 밖 자리(판정과 함께 SITES·progress.md 표 1에)').toEqual([]);
    expect([...want].filter(([k, n]) => seen.get(k) !== n).map(([k, n]) => `${k.replace('\t', ': ')} 표 ${n} · 소스 ${seen.get(k) ?? 0}`)).toEqual([]);
    const count = (re: RegExp): number => SITES.filter((s) => re.test(s.line)).reduce((a, s) => a + (s.n ?? 1), 0);
    // 276차: dom.ts calm(T13) 시계 하나·거두기 하나 — setTimeout 12 → 13·clearTimeout 4 → 5. 288차: panel.ts findScan 거두기 하나(T6) — clearTimeout 5 → 6
    // 유입 ④-2: share-file.ts 공유용 HTML 내려받기 주소 거두기(T4 꼴 — 해 없음) setTimeout 13 → 14
    // 574차: export-data.ts 내려받기 주소 거두기(T4 꼴 — 해 없음) setTimeout 15 → 16
    // 575차: compare-ui.ts 나눠 돌리는 쉼(T15 — 차례) setTimeout 16 → 17
    // 576차: sim.ts 숫자 칸을 나간 다음 차례 다시 그리기(T9 꼴 — 살아 있음) setTimeout 17 → 18
    // 577차: panel-info.ts 값 걸기(T16)·sheet.ts 번역 한 차례와 막힌 인쇄 알림(T17) setTimeout 18 → 21
    // 590차: shape-ui.ts 준비 앞의 쉼(T18 — 차례) setTimeout 21 → 22, 워커 하나(X3)·끝내기 둘 2 → 3 · 3 → 5
    // 604차: 끝내는 줄을 shape-ui.ts quit 하나로 모음 5 → 4
    // 640차: 공구를 바꿔 깎은 모양을 견주는 워커(swap-ui.ts) 3 → 4 · 12 → 13
    // 641차: 남은 살을 찾는 워커(rest-ui.ts) 4 → 5 · 13 → 14
    // 661차: 3D 모형을 들고 있는 워커(craft-solid-ui.ts) 5 → 6 · 14 → 15
    // 616차: restart-ui.ts 앞줄을 읽는 동안의 쉼(T20 — 차례) setTimeout 25 → 26
    // 498차: app.ts 문맥 잃음 할 일 안내 시계 하나·거두기 하나(T14) — setTimeout 14 → 15·clearTimeout 6 → 7
    expect([/setTimeout\(/, /clearTimeout\(/, /requestAnimationFrame\(/, /cancelAnimationFrame\(/, /new Worker\(/, /\.terminate\(\)/, /queueMicrotask\(/].map(count)).toEqual([27, 16, 15, 1, 6, 15, 1]);
    // 짝 없는 시계·rAF 26(거둠 1·살아 있음 7 — 576차 sim.ts·577차 panel-info.ts 하나씩·차례 6 — 575차 compare-ui.ts·577차 sheet.ts 하나씩·해 없음 12 — 574차 export-data.ts·577차 sheet.ts 하나씩) — 짝 있는 것(같은 파일에 거두는 줄)은 T1·T2·T5·T6·R5·T13(276차)·T14(498차)
    const paired = new Set(['T1', 'T2', 'T5', 'T6', 'R5', 'T13', 'T14']);
    const lone = SITES.filter((s) => /setTimeout\(|requestAnimationFrame\(/.test(s.line) && !paired.has(s.row));
    const by = (g: Guard): number => lone.filter((s) => s.guard === g).reduce((a, s) => a + (s.n ?? 1), 0);
    expect([by('거둠'), by('살아 있음'), by('차례'), by('해 없음')]).toEqual([5, 9, 8, 12]);
  });

  it('파일을 여는 길: 함수마다 기다림 앞에 차례를 잡고(const seq = …this.loadSeq) 기다림 뒤에 견준다(seq !== this.loadSeq) — 표 2 A1~A10', () => {
    const app = read(`${A}app.ts`);
    const miss = OPENS.filter(([, sig]) => {
      const b = body(app, sig);
      return !(/const seq = (?:\+\+)?this\.loadSeq;/.test(b) && b.includes('seq !== this.loadSeq'));
    }).map(([row, sig]) => `${row} ${sig}`);
    expect(miss).toEqual([]);
  });
});
