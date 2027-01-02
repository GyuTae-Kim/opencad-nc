// @vitest-environment jsdom
/**
 * 340차 (A) 창↔워커 큰 자료 복제·옮김 감사: 큰 자료(파일 바이트·여러 파일 바이트·해석 결과의 형식 배열·깎기 이동 배열·깎기 결과 그물)가 창과 워커 사이를
 * postMessage로 오갈 때 ① 옮김(transfer) 목록 밖으로 복제되는 형식 배열은 표의 둠(S1 — 깎기 init 이동 배열: 문서가 계속 씀)뿐, ② 옮긴 버퍼는 보낸 쪽에서
 * 떼어지고(byteLength 0) 앱이 그 뒤 다시 읽지 않음(문서 크기·다시 읽기 두 번·최근 문서 다시 열기·깎기 켜기가 그대로 됨), ③ 같은 버퍼를 두 번 복제 0·재생 자리
 * 옮기기는 목표 자리만, ⑤ 진행 알림에 버퍼 0을 실제 앱(jsdom)에서 단언한다(어긴 것 목록 전체를 메시지로). 표는 .runtime/r340/transfer-table.md와 같은 번호(T1~T4·S1).
 * - 가짜 Worker는 받은 메시지를 structuredClone(msg, { transfer })로 넘긴다(브라우저 postMessage 흉내 — 옮긴 버퍼는 보낸 쪽에서 떼어짐). 해석 워커는 parse.worker.ts와
 *   같은 길(parseForView 진행 알림 → collectTransfers 옮김), 깎기 워커는 같은 실행기(SimRunner — sim.worker.ts 꼴)로 답한다.
 * - 큰 버퍼는 만들지 않는다(사용자 지시 「처리는 로컬이니 파일 크기로 거절하거나 자르지 말 것」·저부하): 작은 프로그램 두 크기로 복제 바이트의 비율만 센다.
 * - 고친 것(T1 — app.ts 자동화 API open): 넣은 페이지(다른 영역)의 Uint8Array는 instanceof Uint8Array가 거짓이라 보기째 옮김 목록에 들어가 DataCloneError로
 *   열지 못했다 → ArrayBuffer.isView로 영역과 상관없이 사본의 버퍼를 옮긴다.
 * - 소스 글: postMessage(·감싼 post( 자리마다 옮김 목록 유무가 표와 같다(새 자리는 판정과 함께 표에 더해야 통과).
 * 가짜(Worker·URL 주소·내려받기 누름·전역)는 시험마다 되돌리고(ci-guard 19번), 깎기 탭 시계는 useSimTimers(18번), 기다림은 vi.waitUntil(13번 — 조건과 마감).
 */
import { File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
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
    held: unknown = null;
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
      return this.held;
    }
    setScene(s: unknown): void {
      this.held = s;
    }
    clear(): void {
      this.held = null;
    }
    setMesh(): boolean {
      return false;
    }
    getCamera(): object {
      return { cam: 1 };
    }
    toBlob(): Promise<Blob> {
      return Promise.resolve(new Blob(['png'], { type: 'image/png' }));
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
import { parseForView } from '../../src/app/payload';
import { collectTransfers, type ParseRequest } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import type { SimRequest } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const enc = new TextEncoder();
/** n줄 지그재그 G 코드(호 하나 — 깎기 호 표가 비지 않게, 경고 없음) */
function program(n: number): string {
  const lines = ['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F300', 'G2 X10 Y0 I5 J0'];
  for (let i = 1; i <= n; i++) lines.push(`G1 X${(i % 2) * 20} Y${(i * 0.0125).toFixed(4)}`);
  lines.push('G0 Z5', 'M30');
  return `${lines.join('\n')}\n`;
}
/** 고른 파일(jsdom Blob에는 arrayBuffer가 없다 — Node File, 252차 꼴) */
const nodeFile = (name: string, text: string): File => new NodeFile([enc.encode(text) as Uint8Array<ArrayBuffer>], name) as unknown as File;
const N1 = 200;
const N2 = 800;

// ───────────────────────── 메시지 셈 ─────────────────────────
interface Rec {
  step: string;
  dir: string;
  type: string;
  /** 옮김 목록에 든 바이트 */
  moved: number;
  /** 옮김 목록 밖(복제) 형식 배열 바이트와 그 자리 */
  cloned: number;
  paths: string[];
  /** 복제되는 수(일반 객체·배열의 수 — 8바이트로 셈)·글 길이 */
  plain: number;
  text: number;
  /** 보낸 쪽의 옮긴 버퍼(보낸 뒤 떼어졌는지)·복제한 버퍼(같은 것을 두 번 복제하는지) */
  sent: ArrayBuffer[];
  copied: ArrayBuffer[];
}
const recs: Rec[] = [];
const cloneErrors: string[] = [];
let step = '';

/** 메시지 안 ArrayBuffer(형식 배열의 버퍼 포함)를 모두 훑어 옮김 목록에 든 바이트·복제되는 바이트를 센다(같은 버퍼는 한 번) */
function account(dir: string, msg: unknown, transfer: readonly Transferable[]): Rec {
  const moved = new Set<unknown>(transfer);
  const seen = new Set<object>();
  const bufs = new Map<ArrayBuffer, string>();
  let plain = 0;
  let text = 0;
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'string') return void (text += v.length);
    if (typeof v === 'number') return void (plain += 8);
    if (v === null || typeof v !== 'object') return;
    if (isBuffer(v)) return void (bufs.has(v) || bufs.set(v, path));
    if (ArrayBuffer.isView(v)) {
      const b = v.buffer as ArrayBuffer;
      return void (bufs.has(b) || bufs.set(b, path));
    }
    if (seen.has(v)) return;
    seen.add(v);
    if (v instanceof Map) {
      for (const [k, x] of v) {
        walk(k, `${path}#key`);
        walk(x, `${path}#value`);
      }
      return;
    }
    if (Array.isArray(v) || v instanceof Set) {
      for (const x of v) walk(x, `${path}[]`);
      return;
    }
    for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
  };
  walk(msg, '');
  const rec: Rec = { step, dir, type: String((msg as { type?: unknown } | null)?.type), moved: 0, cloned: 0, paths: [], plain, text, sent: [], copied: [] };
  for (const [b, p] of bufs) {
    if (moved.has(b)) {
      rec.moved += b.byteLength;
      rec.sent.push(b);
    } else if (b.byteLength) {
      rec.cloned += b.byteLength;
      rec.paths.push(p);
      rec.copied.push(b);
    }
  }
  rec.paths.sort();
  recs.push(rec);
  return rec;
}
/** ArrayBuffer인지(영역과 상관없이 — jsdom 시험 환경은 전역 형식 배열 생성자가 jsdom 영역이고 Node File·structuredClone은 Node 영역 버퍼를 준다) */
const isBuffer = (v: unknown): v is ArrayBuffer => Object.prototype.toString.call(v) === '[object ArrayBuffer]';
type View = new (b: ArrayBuffer, offset: number, length: number) => ArrayBufferView;
/**
 * structuredClone(Node 영역)이 만든 사본을 앱 영역(전역 생성자)으로 다시 담는다 — 브라우저는 받는 쪽(창·워커)이 한 영역이라 받은 버퍼가 그 영역의 ArrayBuffer다
 * (안 담으면 워커 흉내의 collectTransfers가 instanceof로 받은 버퍼를 빼 옮김 목록이 실제와 달라진다). 같은 버퍼·객체는 하나로(나눠 쓰는 버퍼 그대로)
 */
function home(v: unknown, seen = new Map<unknown, unknown>()): unknown {
  if (v === null || typeof v !== 'object') return v;
  if (seen.has(v)) return seen.get(v);
  const tag = Object.prototype.toString.call(v);
  let out: unknown;
  if (isBuffer(v)) {
    const b = new ArrayBuffer(v.byteLength);
    new Uint8Array(b).set(new Uint8Array(v));
    out = b;
  } else if (ArrayBuffer.isView(v)) {
    const C = (globalThis as unknown as Record<string, View>)[v.constructor.name]!;
    out = new C(home(v.buffer, seen) as ArrayBuffer, v.byteOffset, (v as unknown as { length: number }).length);
  } else if (Array.isArray(v)) {
    const a: unknown[] = [];
    seen.set(v, a);
    for (const x of v) a.push(home(x, seen));
    return a;
  } else if (tag === '[object Map]') {
    const m = new Map<unknown, unknown>();
    seen.set(v, m);
    for (const [k, x] of v as Map<unknown, unknown>) m.set(home(k, seen), home(x, seen));
    return m;
  } else if (tag === '[object Set]') {
    const s = new Set<unknown>();
    seen.set(v, s);
    for (const x of v as Set<unknown>) s.add(home(x, seen));
    return s;
  } else if (tag === '[object Object]') {
    const o: Record<string, unknown> = {};
    seen.set(v, o);
    for (const [k, x] of Object.entries(v)) o[k] = home(x, seen);
    return o;
  } else out = v;
  seen.set(v, out);
  return out;
}
/** 브라우저 postMessage 흉내: 받는 쪽 사본(옮긴 버퍼는 보낸 쪽에서 떼어짐 — 받는 쪽 영역으로 담음). 막히면 브라우저처럼 던진다(DataCloneError) */
function deliver(where: string, msg: unknown, transfer: Transferable[]): unknown {
  try {
    return home(structuredClone(msg, { transfer }));
  } catch (e) {
    cloneErrors.push(`${step} ${where}: ${(e as Error).name} ${(e as Error).message}`);
    throw e;
  }
}

// ───────────────────────── 가짜 Worker(해석·깎기 — 이름으로 가름) ─────────────────────────
class FakeWorker {
  static made: FakeWorker[] = [];
  /** 깎기 워커가 같은 실행기를 이 스레드에서 돌리는지(아니면 받은 요청을 적기만) */
  static runSim = false;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  terminated = false;
  /** 워커가 받은 사본 */
  readonly got: unknown[] = [];
  private readonly runner: SimRunner | null = null;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
    if (opts.name === 'opencad-nc-sim' && FakeWorker.runSim)
      this.runner = new SimRunner(
        (msg, transfer) => this.reply(msg, transfer),
        (run) => void Promise.resolve().then(() => !this.terminated && run()),
      );
  }
  /** 창 → 워커 */
  postMessage(msg: unknown, transfer: Transferable[] = []): void {
    account(`→ ${this.opts.name}`, msg, transfer);
    const got = deliver(`→ ${this.opts.name}`, msg, transfer);
    this.got.push(got);
    if (this.terminated) return;
    if (this.opts.name === 'opencad-nc-parse') void Promise.resolve().then(() => this.parse(got as ParseRequest));
    else this.runner?.handle(got as SimRequest);
  }
  /** 워커 → 창(워커의 ctx.postMessage(msg, transfer)) */
  private reply(msg: unknown, transfer: Transferable[] = []): void {
    account(`← ${this.opts.name}`, msg, transfer);
    const got = deliver(`← ${this.opts.name}`, msg, transfer);
    void Promise.resolve().then(() => !this.terminated && this.onmessage?.({ data: got }));
  }
  /** parse.worker.ts open과 같은 길: 진행 알림(옮김 없음) → 결과(collectTransfers 옮김) */
  private parse(req: ParseRequest): void {
    if (this.terminated) return;
    const extra = (req.extra ?? []).map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) }));
    const result = parseForView(req.name, new Uint8Array(req.bytes), req.nc ?? {}, (fraction, stage) => this.reply({ id: req.id, type: 'progress', fraction, stage }), extra);
    this.reply({ id: req.id, type: 'done', result }, collectTransfers(result));
  }
  terminate(): void {
    this.terminated = true;
  }
}
const simWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-sim');

// ───────────────────────── 앱·되돌림 ─────────────────────────
const urlDesc = { createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'), revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL') };
function restoreUrls(): void {
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = urlDesc[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
}
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
function makeApp(backend: MemoryBackend = memoryBackend()): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(backend) });
}
/** 앱 속(private — 시험만 읽는다) */
interface Inside {
  doc: { size: number; nc?: { source: { bytes: Uint8Array }; moves: { count: number; points: Float64Array } } } | null;
}
const inside = (app: NcViewerApp): Inside => app as unknown as Inside;
const verdict = (bad: string[]): void => expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
/** 복제되는 몫(형식 배열 바이트 + 수 8바이트 + 글 2바이트) */
const cloneBytes = (r: Rec): number => r.cloned + r.plain + 2 * r.text;
/** 표 S1: 깎기 init이 복제하는 이동 배열(문서가 재생·코드 줄·측정·정보에 계속 쓴다 — 옮기면 문서 쪽이 떼어짐) */
const INIT_CLONED = ['moves.arc', 'moves.arcCenter', 'moves.arcPlane', 'moves.arcSweep', 'moves.flags', 'moves.kind', 'moves.points', 'moves.tool'];

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/sim');
  await (await import('../../src/app/core')).loadViewerCore();
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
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
  // 프레임은 돌리지 않는다(재생·그리기 고리 밖 — 메시지만 센다)
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => 'blob:t340' });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
  // 그림 저장의 내려받기 누름은 jsdom이 길 바꾸기로 받는다 — 누름만 받는다
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  FakeWorker.made = [];
  FakeWorker.runSim = false;
  recs.length = 0;
  cloneErrors.length = 0;
  uncaught.length = 0;
  step = '';
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  restoreUrls();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('340차 실제 앱 — 창↔워커 복제·옮김(T1~T4·S1)', () => {
  it('파일 열기·여러 파일·다시 읽기 두 번·최근 문서·깎기 켜기·재생 자리 옮기기·그림 저장·큰 파일·자동화 API: ① 복제는 표 S1뿐 ② 옮긴 뒤 다시 읽기 0 ③ 두 번 복제 0 ⑤ 진행 알림 버퍼 0', async () => {
    const backend = memoryBackend();
    const app = makeApp(backend);
    const store = new RecentStore(backend);
    const bad: string[] = [];
    const at = (s: string): Rec[] => recs.filter((r) => r.step === s);

    step = 'P1 파일 열기';
    const textA = program(N1);
    const sizeA = enc.encode(textA).byteLength;
    expect(await app.openFile(nodeFile('a340.nc', textA)), step).toBe(true);
    if (inside(app).doc?.size !== sizeA) bad.push(`② ${step}: 문서 크기 ${inside(app).doc?.size} ≠ 파일 ${sizeA}(옮긴 뒤 보낸 버퍼를 다시 잼)`);

    step = 'P2 여러 파일 열기';
    expect(await app.openFiles([nodeFile('b340.nc', program(40)), nodeFile('c340.nc', program(30))]), step).toBe(true);

    step = 'P3 다시 읽기 두 번';
    const kept = inside(app).doc!.nc!.source.bytes;
    await app.reparse({ units: 'inch' });
    await app.reparse({});
    if (kept.byteLength === 0) bad.push(`② ${step}: 다시 읽기가 문서 원본 바이트를 옮겨 비움`);
    if (app.state().error || !app.state().moves) bad.push(`② ${step}: 오류 ${app.state().error}·이동 ${app.state().moves}`);
    if (at(step).filter((r) => r.type === 'open').length !== 2) bad.push(`${step}: 해석 요청 ${at(step).filter((r) => r.type === 'open').length}(2여야)`);

    step = 'P4 최근 문서 다시 열기';
    const list = await store.list();
    const job = list.find((e) => (e.files ?? 1) > 1);
    const single = list.find((e) => e.name === 'a340.nc');
    const jobData = job ? backend.entries.get(job.id)?.data : undefined;
    const jobBytes = isBuffer(jobData) ? jobData.byteLength : -1;
    if (!job || jobBytes <= 0) bad.push(`${step}: 여러 파일 작업 기록 없음(${JSON.stringify(list.map((e) => [e.name, e.files]))})`);
    else {
      expect(await app.openRecent(job), `${step} 작업`).toBe(true);
      if ((jobData as ArrayBuffer).byteLength !== jobBytes) bad.push(`② ${step}: 저장한 작업 바이트가 옮겨져 비워짐`);
    }
    if (!single) bad.push(`${step}: a340.nc 기록 없음`);
    else expect(await app.openRecent(single), `${step} 파일`).toBe(true);

    step = 'P5 깎기 켜기';
    await app.setSim(true);
    const count = app.state().moves;
    // init 꼴은 SimRequest에서 고른다(init 요청 꼴 이름은 unused334 KEPT 표 — 가져오지 않음)
    const got1 = simWorkers().at(-1)?.got.find((m) => (m as SimRequest).type === 'init') as Extract<SimRequest, { type: 'init' }> | undefined;
    if (!got1 || got1.moves.count !== count || got1.moves.points.length !== 3 * (count + 1)) bad.push(`② ${step}: 워커가 받은 이동 ${got1?.moves.count}·점 ${got1?.moves.points.length}(문서 이동 ${count})`);
    if (!inside(app).doc?.nc?.moves.points.byteLength) bad.push(`② ${step}: 깎기 켜기가 문서 이동 배열을 옮겨 비움`);
    const init1 = at(step).find((r) => r.type === 'init');

    step = 'P6 재생 자리 옮기기';
    for (const k of [Math.floor(count / 3), Math.floor(count / 2), 2]) app.seekMove(k);
    if (!at(step).length || at(step).some((r) => r.type !== 'target' || r.moved || r.cloned)) bad.push(`③ ${step}: ${JSON.stringify(at(step).map((r) => [r.type, r.moved, r.cloned]))}(목표 자리만이어야)`);

    step = 'P7 그림 저장';
    await app.savePng();
    if (at(step).length) bad.push(`${step}: 워커 메시지 ${at(step).length}(코어 toBlob 길 — 0이어야)`);

    step = 'P8 큰 파일 열기(깎기 켠 채)';
    const textB = program(N2);
    const sizeB = enc.encode(textB).byteLength;
    expect(await app.openFile(nodeFile('d340.nc', textB)), step).toBe(true);
    const init2 = at(step).find((r) => r.type === 'init');

    step = 'P9 자동화 API open';
    const api = window.opencadApp!;
    const buf = enc.encode(program(20)).buffer as ArrayBuffer;
    const view = new Uint8Array(enc.encode(program(21)));
    // 넣은 페이지(부모 창)가 제 Uint8Array로 부르는 꼴 — 다른 영역(vm 새 문맥)의 형식 배열(jsdom 시험의 TextEncoder 글도 그렇다): 고치기 전에는 instanceof Uint8Array가
    // 거짓이라 보기째 옮김 목록에 들어가 DataCloneError로 열지 못했다(340차 고침 — ArrayBuffer.isView)
    const Other = runInNewContext('Uint8Array') as Uint8ArrayConstructor;
    const foreign = new Other(enc.encode(program(22)));
    expect(await api.open('api340.nc', buf), `${step} ArrayBuffer`).toBe(true);
    expect(await api.open('api340b.nc', view), `${step} Uint8Array`).toBe(true);
    expect(await api.open('api340c.nc', foreign), `${step} 다른 영역 Uint8Array`).toBe(true);
    // README 「내장 open — 바이트는 해석 워커로 넘겨 비워짐」(표 T1 약속): ArrayBuffer는 옮겨 비고, Uint8Array는 사본을 옮겨 부른 쪽 글은 그대로
    if (buf.byteLength !== 0 || view.byteLength === 0 || foreign.byteLength === 0) bad.push(`${step}: ArrayBuffer ${buf.byteLength}(0 — 약속)·Uint8Array ${view.byteLength}·다른 영역 ${foreign.byteLength}(그대로여야)`);
    await app.setSim(false);

    // ① 옮김 목록 밖 형식 배열 복제는 표 S1(깎기 init 이동 배열)뿐
    for (const r of recs) {
      if (r.type === 'init') {
        if (JSON.stringify(r.paths) !== JSON.stringify(INIT_CLONED)) bad.push(`① ${r.step} init 복제 자리 [${r.paths.join(', ')}] ≠ 표 S1`);
      } else if (r.cloned) bad.push(`① ${r.step} ${r.dir} ${r.type}: 옮김 목록 밖 형식 배열 ${r.cloned} B [${r.paths.join(', ')}]`);
    }
    // ② 옮긴 버퍼는 보낸 뒤 떼어짐(흉내가 돎 — 앱이 다시 읽었으면 위 크기·다시 읽기·최근 문서·깎기 이동 단언이 깨짐)
    for (const r of recs) if (r.sent.some((b) => b.byteLength !== 0)) bad.push(`② ${r.step} ${r.dir} ${r.type}: 옮긴 버퍼가 떼어지지 않음(흉내 확인)`);
    // ③ 같은 버퍼를 두 번 복제 0
    const times = new Map<ArrayBuffer, number>();
    for (const r of recs) for (const b of r.copied) times.set(b, (times.get(b) ?? 0) + 1);
    const twice = [...times.values()].filter((n) => n > 1).length;
    if (twice) bad.push(`③ 같은 버퍼를 두 번 넘게 복제 ${twice}개`);
    // ⑤ 진행 알림은 버퍼 없이 작게, 해석 요청은 이름·설정만 복제
    for (const r of recs.filter((x) => x.type === 'progress')) if (r.moved || r.cloned || r.text > 64 || r.plain > 64) bad.push(`⑤ ${r.step} 진행 알림: 옮김 ${r.moved}·복제 ${r.cloned}·글 ${r.text}·수 ${r.plain}`);
    for (const r of recs.filter((x) => x.type === 'open')) if (cloneBytes(r) > 1024) bad.push(`① ${r.step} 해석 요청 복제 ${cloneBytes(r)} B(이름·설정만 — 1 KB 밑)`);
    bad.push(...cloneErrors, ...uncaught);
    verdict(bad);

    // 비율(표 S1·T2c): 이동 배열 복제는 파일 바이트에 비례(둠 — 1 MB G 코드면 약 r MB), 해석 결과·요청의 복제 몫은 비례하지 않음
    const done = recs.filter((r) => r.type === 'done');
    const d1 = done.find((r) => r.step === 'P1 파일 열기')!;
    const d2 = done.find((r) => r.step === 'P8 큰 파일 열기(깎기 켠 채)')!;
    const initRatio = (init2!.cloned - init1!.cloned) / (sizeB - sizeA);
    const doneRatio = (cloneBytes(d2) - cloneBytes(d1)) / (sizeB - sizeA);
    console.info(
      `340차 옮김: 파일 ${sizeA}→${sizeB} B · init 복제 ${init1!.cloned}→${init2!.cloned} B(비 ${initRatio.toFixed(3)}) · 결과 옮김 ${d1.moved}→${d2.moved} B·복제 몫 ${cloneBytes(d1)}→${cloneBytes(d2)} B(비 ${doneRatio.toFixed(4)}) · 메시지 ${recs.length}`,
    );
    expect([initRatio > 1 && initRatio < 4, doneRatio < 0.01], `init 비 ${initRatio}·결과 복제 비 ${doneRatio}`).toEqual([true, true]);
  });

  it('깎기 실행기(sim.worker.ts 꼴) 결과: 조각·옆면·바닥·뒤 사건은 모두 옮김 목록 — 복제는 사건 객체(2,000개까지)·통계뿐, 되감아 다시 보내도 옮긴 버퍼를 다시 쓰지 않음', async () => {
    FakeWorker.runSim = true;
    const app = makeApp();
    const bad: string[] = [];
    step = 'S1 깎기 계산';
    expect(await app.openFile(nodeFile('s340.nc', program(20))), step).toBe(true);
    await app.setSim(true);
    const ok1 = await vi.waitUntil(() => !!app.state().sim?.stats && app.state().sim?.computing === false, { timeout: 5000, interval: 5 }).catch(() => false);
    if (!ok1) bad.push(`${step}: 계산이 끝나지 않음`);
    step = 'S2 되감기';
    app.seekMove(Math.floor(app.state().moves / 2));
    const ok2 = await vi
      .waitUntil(() => recs.some((r) => r.step === step && r.type === 'update' && r.dir === '← opencad-nc-sim') && app.state().sim?.computing === false, { timeout: 5000, interval: 5 })
      .catch(() => false);
    if (!ok2) bad.push(`${step}: 되감은 결과가 오지 않음`);
    await app.setSim(false);
    const ups = recs.filter((r) => r.dir === '← opencad-nc-sim' && r.type === 'update');
    for (const r of ups) {
      if (r.cloned) bad.push(`① ${r.step} 결과: 옮김 목록 밖 형식 배열 ${r.cloned} B [${r.paths.join(', ')}]`);
      // 사건 객체(이동·깊이 수 둘)는 2,000개까지 + 자리·통계 몇 개
      if (r.plain > (2000 * 2 + 64) * 8) bad.push(`③ ${r.step} 결과: 복제 수 ${r.plain / 8}개(사건 객체 2,000개 한도 넘음)`);
    }
    if (!ups.some((r) => r.moved > 0)) bad.push('조각 그물을 옮긴 결과 없음');
    for (const r of recs) if (r.sent.some((b) => b.byteLength !== 0)) bad.push(`② ${r.step} ${r.dir} ${r.type}: 옮긴 버퍼가 떼어지지 않음(흉내 확인)`);
    bad.push(...cloneErrors, ...uncaught);
    verdict(bad);
  });
});

// ───────────────────────── 소스 글 ─────────────────────────
function srcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir)).sort()) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...srcFiles(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}
/** 주석 줄(//·*·/* 로 시작)을 뺀 코드 줄 */
const codeLines = (f: string): string[] => read(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
/** 표(.runtime/r340/transfer-table.md): 보내는 자리 — [파일, 줄, 번호·판정] */
const SITES: readonly (readonly [string, string, string])[] = [
  ['src/app/client.ts', 'w.postMessage(req, [data, ...extra.map((f) => f.bytes)]);', 'T1 해석 요청 — 파일·함께 연 파일 바이트 옮김(크기는 보내기 전에 셈, 문서·최근 문서는 워커가 돌려준 바이트·고른 File)'],
  ['src/app/sim.ts', "this.post({ type: 'target', gen: this.gen, target: t });", 'T4b 재생 자리(작음)'],
  ['src/app/sim.ts', "} else if (this.worker && !this.merged) this.post({ type: 'mode', gen: this.gen, mode: o.color });", 'T4c 색 바꾸기(작음)'],
  ['src/app/sim.ts', 'this.post(req, transferOf(req));', 'T4a init — 이동 배열 복제(S1 둠: 문서가 계속 씀), 깎는 양을 재는 이송 · 칸의 경계는 옮김(605차)'],
  ['src/app/sim.ts', 'w.postMessage(req, transfer);', 'T4a 위와 같은 요청 — 작업 시트의 깎는 양만 재는 워커(607차), 길의 토막마다 무는 양을 재는 워커(632차)'],
  ['src/app/sim.ts', 'private post(msg: SimRequest, transfer: Transferable[] = []): void {', 'T4 감싼 보내기(옮김 목록 기본 빈)'],
  ['src/app/sim.ts', 'this.worker?.postMessage(msg, transfer);', 'T4 옮김 목록 그대로(S1 둠·나머지 작음)'],
  ['src/app/sim.ts', "this.post({ type: 'target', gen: this.gen, target: t });", 'T4b 재생 자리(작음 — 가공 하나씩 따라가기)'],
  ['src/app/target-ui.ts', 'const ask = (input: ShapeInput): null => (this.post(input), null);', 'T6 목표 모양 — 뒤집은 자리가 맞는지 한두 번 더 깎아 볼 셈(shape-ui.ts의 셈과 같은 꼴, 596차)'],
  ['src/app/target-ui.ts', 'this.post(ask);', 'T6 목표 모양 — 물림이 바뀐 자리를 찾으려고 더 깎아 볼 셈(같은 꼴, 601차)'],
  ['src/app/target-ui.ts', 'this.post({ stl: this.have === null ? this.file : null, ...goalTurns(this.place().first ?? this.d, this.place(), this.options().face), part } satisfies StlAsk);', 'T6 목표 모양 — 파일 손잡이와 수 열이나 열아홉(내용은 워커가 읽음, 591차 — 592차에 아래에서 깎는 쪽의 회전도. 604차부터 워커가 이미 읽었으면 손잡이도 없음)'],
  ['src/app/rest-ui.ts', 'w.postMessage(job);', 'T5 남은 살을 찾을 물음 — 문서의 이동 배열 복제(문서가 계속 씀, 641차)'],
  ['src/app/craft-solid-ui.ts', 'this.worker!.postMessage({ ...(q as object), no });', 'T7 3D 모형의 물음 — 파일은 Blob으로, 읽은 이동과 깎은 높이는 복제(문서와 상자가 계속 씀, 661차)'],
  ['src/app/craft-solid-ui.ts', 'this.worker?.postMessage(null);', 'T7 하던 셈을 그치라는 말(661차)'],
  ['src/worker/solid.worker.ts', 'const job = solidJob((m) => ctx.postMessage(m), turn);', 'T7 3D 모형의 답 — 길의 작은 객체와 그림 한 장 복제(661차)'],
  ['src/worker/rest.worker.ts', 'const say = (m: RestReply): void => ctx.postMessage(m);', 'T5 남은 살의 답 — 자리와 길의 작은 객체 복제(641차)'],
  ['src/app/swap-ui.ts', 'w.postMessage(input);', 'T5 공구를 바꿔 깎은 모양 — 문서의 이동 배열 복제(문서가 계속 씀, 640차)'],
  ['src/app/shape-ui.ts', 'this.post(ready.input);', 'T5 깎은 모양 견주기 — 두 문서의 이동 배열 복제(문서가 계속 씀, 590차)'],
  ['src/app/shape-ui.ts', 'protected post(ask: ShapeInput | StlAsk): void {', 'T5 감싼 보내기(604차)'],
  ['src/app/shape-ui.ts', 'w.postMessage(ask);', 'T5 옮김 목록 없음(위의 넷)'],
  ['src/app/shape-ui.ts', 'if (this.owed > this.stale) this.worker!.postMessage(null);', 'T5 그만두라는 말(604차 — 빈 것)'],
  ['src/sim/runner.ts', "this.post({ type: 'error', gen: req.gen, message: e instanceof Error ? e.message : String(e) }, []);", 'T3a 오류(작음)'],
  ['src/sim/runner.ts', "this.post({ type: 'error', gen: s.gen, message: e instanceof Error ? e.message : String(e) }, []);", 'T3a 오류(작음)'],
  ['src/app/sim.ts', 'this.post(req, transferOf(req));', 'T4d 모든 면을 합치라는 요청(610차) — 이동 배열 복제(T4a와 같은 까닭: 문서가 계속 씀), 깎는 양을 재는 이송 · 칸의 경계는 옮김(612차)'],
  ['src/app/fixture-ui.ts', 'w.postMessage(req);', 'T7 고정구에 닿는지 보라는 요청(613차) — 이동 배열 · 고정구의 삼각형 복제(문서와 화면이 계속 씀)'],
  ['src/app/fixture-ui.ts', 'w.postMessage(req);', 'T7 같은 요청 — 작업 시트를 위해 한 번 따로(614차)'],
  ['src/app/turn-ui.ts', 'w.postMessage(this.request(d, this.sent));', 'T8 선반을 깎으라는 요청(614차) — 이동 배열 복제(문서가 계속 씀)'],
  ['src/app/turn-ui.ts', "this.w.postMessage({ type: 'target', gen: this.gen, target: t } satisfies SimRequest);", 'T8 재생 자리(작음)'],
  ['src/app/turn-ui.ts', 'w.postMessage(req);', 'T8 같은 요청 — 작업 시트를 위해 한 번 따로'],
  ['src/sim/runner.ts', 'private post(msg: SimResponse, transfer: Transferable[]): void {', 'T7 감싼 보내기(621차 — 반경 보정으로 옮긴 길이면 이동 번호를 되돌림. 새로 지은 배열은 복제, 나머지는 옮김)'],
  ['src/sim/runner.ts', "this.post({ type: 'turn', gen: s.gen, at, ms: s.ms }, []);", 'T8 진행(작음)'],
  ['src/sim/runner.ts', "this.post({ type: 'turn', gen: s.gen, at: 1, ms: s.ms, facts: engine.facts }, []);", 'T8 닿은 줄과 가공(줄마다 하나인 객체 — 복제)'],
  ['src/sim/runner.ts', "this.post({ type: 'turn', gen: s.gen, at: 1, ms: s.ms, ...(first ? { facts: engine.facts } : {}), loops, pos: engine.at }, loops.flatMap((l) => [l.points.buffer, l.skin.buffer]));", 'T8 단면의 점 옮김'],
  ['src/sim/runner.ts', "this.post({ type: 'error', gen: req.gen, message: e instanceof Error ? e.message : String(e) }, []);", 'T3a 오류(작음 — 선반)'],
  ['src/sim/runner.ts', "this.post({ type: 'error', gen: s.gen, message: e instanceof Error ? e.message : String(e) }, []);", 'T3a 오류(작음 — 선반)'],
  ['src/app/fixture-ui.ts', "w.postMessage({ type: 'solid', gen: 0, file } satisfies SimRequest);", 'T7 고정구 파일 손잡이(내용은 워커가 읽음, 613차)'],
  ['src/sim/runner.ts', "this.steps(req.gen, fixtureHits(req), (at, _ms, result) => this.post({ type: 'fixture', gen: req.gen, at, ...(result ? { result } : {}) }, []));", 'T7 닿은 줄(줄마다 하나인 객체 — 복제)과 진행'],
  ['src/sim/runner.ts', "if (!result) return this.post({ type: 'bite', gen, at }, []);", 'T9 무는 양을 재는 진행(작음, 632차)'],
  ['src/sim/runner.ts', "this.post({ type: 'bite', gen, at, result }, [move, from, to, len, area, over, chip, chipOver, angle, depth, high, state, down, run, skin, push, press].map((x) => x.buffer));", 'T9 토막마다의 값 — 모두 옮김(632차, 634차에 날이 닿은 겉 셋을 더함)'],
  ['src/sim/runner.ts', "this.post({ type: 'solid', gen, mesh, unit: f.own ?? f.file?.unit ?? null, short: f.cut || lost > 0 }, [mesh.buffer]);", 'T7 고정구 파일의 삼각형 옮김'],
  ['src/sim/runner.ts', "this.post({ type: 'error', gen, message: e instanceof Error ? e.message : String(e) }, []);", 'T3a 오류(작음 — 고정구 파일 읽기)'],
  ['src/sim/runner.ts', "this.post({ type: 'whole', gen, at, ms, result }, made.map((x) => x.buffer));", 'T3d 합친 그물(610차)과 닿은 이동(611차) — 점·법선·번호와 이동·깊이·자리 옮김'],
  ['src/sim/runner.ts', "if (!result) return this.post({ type: 'whole', gen, at, ms }, []);", 'T3d 합치는 진행(작음)'],
  ['src/sim/runner.ts', "this.post({ type: 'error', gen, message: e instanceof Error ? e.message : String(e) }, []);", 'T3a 오류(작음)'],
  ['src/sim/runner.ts', 'this.post(msg, transfer);', 'T3c 결과 — 조각·옆면·바닥·뒤 사건 옮김, 사건 객체 2,000개까지 복제'],
  ['src/worker/parse.worker.ts', 'function post(msg: ParseResponse, transfer: Transferable[] = []): void {', 'T2 감싼 보내기(옮김 목록 기본 빈)'],
  ['src/worker/parse.worker.ts', 'ctx.postMessage(msg, transfer);', 'T2 옮김 목록 그대로'],
  ['src/worker/parse.worker.ts', "const progress = (fraction: number, stage: string): void => post({ id, type: 'progress', fraction: Math.max(0, Math.min(1, fraction)), stage });", 'T2a 진행(⑤ 작음)'],
  ['src/worker/parse.worker.ts', "post({ id: req.id, type: 'error', message: errorText(e) });", 'T2b 오류(작음)'],
  ['src/worker/parse.worker.ts', "post({ id: req.id, type: 'done', result }, collectTransfers(result));", 'T2c 결과 — 형식 배열 모두 옮김(판재 줄 글은 복제 — ④)'],
  ['src/worker/parse.worker.ts', "post({ id: req.id, type: 'done', result });", 'T2d 옮김이 막힐 때만 복제(드묾)'],
  ['src/worker/sim.worker.ts', 'const runner = new SimRunner((msg, transfer) => ctx.postMessage(msg, transfer));', 'T3 옮김 목록 그대로'],
  ['src/worker/shape.worker.ts', 'port2.postMessage(0);', '워커가 제게 보내 한 바퀴 쉰다(604차 — 수 하나)'],
  ['src/worker/solid.worker.ts', 'port2.postMessage(0);', '워커가 제게 보내 한 바퀴 쉰다(661차 — 수 하나)'],
  ['src/worker/shape.worker.ts', 'ctx.postMessage(m, transfer);', 'T5 칠한 소재의 배열은 모두 옮김(590차)'],
];
/** postMessage( 자리의 옮김 목록 유무(둘째 인자) */
const TRANSFER: Readonly<Record<string, boolean>> = { 'src/app/client.ts': true, 'src/app/fixture-ui.ts': false, 'src/app/rest-ui.ts': false, 'src/app/craft-solid-ui.ts': false, 'src/worker/solid.worker.ts': false, 'src/worker/rest.worker.ts': false, 'src/app/shape-ui.ts': false, 'src/app/sim.ts': true, 'src/app/swap-ui.ts': false, 'src/app/turn-ui.ts': false, 'src/worker/parse.worker.ts': true, 'src/worker/shape.worker.ts': true, 'src/worker/sim.worker.ts': true };

describe('소스 글(340차)', () => {
  it('postMessage(·감싼 post( 자리는 표 그대로(파일·줄 — 새 자리는 판정과 함께 표에), postMessage( 자리의 옮김 목록 유무도 표와 같다', () => {
    const seen: string[] = [];
    const transfer: Record<string, boolean> = {};
    for (const f of srcFiles('src'))
      for (const l of codeLines(f)) {
        if (!/postMessage\(|(^|[^A-Za-z_$])post\(/.test(l)) continue;
        seen.push(`${f} | ${l.trim()}`);
        if (l.includes('postMessage(')) transfer[f] = /postMessage\(\s*[\w.?]+\s*,/.test(l);
      }
    expect({ seen: seen.sort(), transfer }).toEqual({ seen: SITES.map(([f, l]) => `${f} | ${l}`).sort(), transfer: TRANSFER });
  });
});
