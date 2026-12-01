// @vitest-environment jsdom
/**
 * 253차: 메모리 부족 알림 견딤 — 큰 NC 프로그램을 열거나 깎기를 켜다 기기 메모리가 모자라면(던지는 가짜 — 실제로 큰 메모리를 잡지 않는다)
 * (가) 멈추지 않고 「메모리가 모자랍니다」 꼴 글이 나오며 영어 원문(RangeError·allocation·cloned)이 보이지 않고, (나) 앞 문서는 그대로 쓰고 다시 열기·다시 깎기가 되며
 * (죽은 워커는 버리고 새로 만든다), (다) 실패한 단계에 맞는 글이다(파일 읽기 「파일을 읽지 못했습니다」, 3D 보기 「3D 보기를 만들지 못했습니다」, 깎기·그림 저장 「메모리가 모자랍니다.」).
 * 감사 표는 .runtime/r253/progress.md와 같은 번호(O 열기·S 깎기·P 그림 저장).
 * - 고친 것: errorText가 이름(RangeError)을 잃은 글(워커 error 「Uncaught RangeError: …」·깎기 실행기가 넘긴 글)·호출 쌓기 넘침·글 길이·Firefox 꼴을 알아보고, 읽기 밖 단계는
 *   「메모리가 모자랍니다.」(O6b·O9·O10·P1), 최근 문서·여러 파일 읽기 실패의 까닭(O4·O2), 새 문서를 3D 보기에 올리다 멈추면 앞 문서로(O11), 깎기 실패 글·준비(메인)·
 *   소재 장면 올리기의 예외(S2·S4·S5·S7·S8).
 * - 지킴: 파일 읽기 실패 글(O1), 메시지 없는 워커 죽음·messageerror(O8·S7 — 240차 원문), 실패 뒤 다시 열기·다시 깎기는 새 워커.
 * 실제 앱(jsdom·가짜 뷰어 — setScene을 한 번 던지게)·진짜 해석 손님(client.ts)과 가짜 Worker(240차 꼴 — 해석은 시험이 parseForView로 답함, 깎기는 같은 실행기를 이 스레드에서
 * 돌리거나 시험이 오류를 보냄). 내용은 Node File(jsdom Blob에는 arrayBuffer가 없다 — 252차 꼴)·그 arrayBuffer를 한 번 던지게. 기다림은 마감 시간 안 조건(ci-guard 13번),
 * 가짜(Worker·URL·deviceMemory·arrayBuffer)는 시험마다 처음 꼴로.
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeScene {
  meshes: { id: string }[];
}
const ctl = vi.hoisted(() => ({
  /** 참을 돌려주면 그 setScene 한 번이 RangeError(코어 안 할당 실패 흉내) — 한 번 던지면 비운다 */
  refuse: null as ((s: { meshes: { id: string }[] }) => boolean) | null,
  /** 참이면 다음 뷰어 만들기 한 번이 RangeError */
  ctorFail: false,
}));

const fake = vi.hoisted(() => {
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
    /** 올라간 장면(시험이 본다 — 앱이 부르는 이름과 겹치지 않게) */
    shownScene: { meshes: { id: string }[] } | null = null;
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
      return this.shownScene;
    }
    setScene(s: { meshes: { id: string }[] }): void {
      if (ctl.refuse?.(s)) {
        ctl.refuse = null;
        throw new RangeError('Array buffer allocation failed');
      }
      this.shownScene = s;
    }
    /** 조각만 바꾸기는 하지 않는다(늘 장면 전체 — scheduleRefresh 길) */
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
    if (ctl.ctorFail) {
      ctl.ctorFail = false;
      throw new RangeError('Array buffer allocation failed');
    }
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});

import { NcViewerApp } from '../../src/app/app';
import { parseForView } from '../../src/app/payload';
import { errorText, type NcOpenOptions } from '../../src/app/protocol';
import { RecentStore, recentId, type RecentEntry } from '../../src/app/recent';
import type { SimRequest, SimResponse } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

const PROGRAM_A = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
const PROGRAM_B = 'G21 G90 G17\nT2 M6\nS1200 M3\nG0 X0 Y0 Z5\nG1 Z-2 F80\nG1 X15 Y8\nG0 Z5\nM30\n';
const enc = new TextEncoder();
const bytes = (text: string): ArrayBuffer => enc.encode(text).buffer as ArrayBuffer;
const nodeFile = (name: string, text: string): File => new NodeFile([enc.encode(text) as Uint8Array<ArrayBuffer>], name) as unknown as File;
/** 읽기 단계의 메모리 글(이미 있는 원문)·읽기 밖 단계의 글(253차 새 원문)·240차 원문 */
const LOW_READ = '메모리가 모자라 파일을 끝까지 읽지 못했습니다. 더 작은 파일로 나누거나 다른 브라우저에서 열어 보십시오.';
const LOW = '메모리가 모자랍니다.';
const SIM_LOW = `시뮬레이션을 계산하지 못했습니다: ${LOW}`;
const PARSE_LOST = '해석 워커가 멈췄습니다(메모리가 모자랄 수 있습니다)';
const SIM_LOST = '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)';
const ALLOC = 'Array buffer allocation failed';
const ENGLISH = /RangeError|allocation|cloned|call stack|recursion|out of memory/i;

// ───────────────────────── 가짜 Worker(해석·깎기 — 이름으로 가름) ─────────────────────────
interface Posted {
  type: string;
  id?: number;
  gen?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  static made: FakeWorker[] = [];
  /** 깎기 워커가 같은 실행기를 이 스레드에서 돌리는지(아니면 받은 요청만 적는다) */
  static runSim = false;
  /** 참이면 보내기가 DataCloneError(복제할 메모리가 모자람 흉내) */
  static refusePost = false;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  readonly posted: Posted[] = [];
  terminated = false;
  private readonly runner: SimRunner | null = null;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
    if (opts.name === 'opencad-nc-sim' && FakeWorker.runSim)
      this.runner = new SimRunner(
        (msg: SimResponse) => void setTimeout(() => !this.terminated && this.onmessage?.({ data: msg }), 0),
        (run) => void setTimeout(() => !this.terminated && run(), 0),
      );
  }
  postMessage(msg: Posted): void {
    if (FakeWorker.refusePost) throw new DOMException("Failed to execute 'postMessage' on 'Worker': Data cannot be cloned, out of memory.", 'DataCloneError');
    this.posted.push(msg);
    if (!this.terminated) this.runner?.handle(msg as unknown as SimRequest);
  }
  terminate(): void {
    this.terminated = true;
  }
}
const parseWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-parse');
const simWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-sim');
/** 해석 워커처럼 받은 요청을 해석해 결과를 보낸다(parse.worker.ts open과 같은 길) */
function reply(w: FakeWorker, req: Posted = w.posted.at(-1)!): void {
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []);
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
}
function openDoc(app: NcViewerApp, name: string, text: string): Promise<boolean> {
  const p = app.openBuffer(name, bytes(text));
  reply(parseWorkers().at(-1)!);
  return p;
}
const crash = (message = ''): ErrorEvent => new ErrorEvent('error', { message, cancelable: true });
const shows = (text: string): boolean => !!document.body.textContent?.includes(text);
const english = (): boolean => ENGLISH.test(document.body.textContent ?? '');
const viewer = (): InstanceType<typeof fake.FakeViewer> => fake.FakeViewer.last!;
const hasSim = (s: FakeScene | null): boolean => !!s?.meshes.some((m) => m.id.startsWith('sim-'));
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 2000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

function makeApp(recent: RecentStore = new RecentStore(memoryBackend())): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent });
}
type Inside = { panel: { doc: { name: string } | null }; startEl: HTMLElement; viewEl: HTMLElement; root: HTMLElement };
const inside = (app: NcViewerApp): Inside => app as unknown as Inside;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 240차 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});
const urlDesc = { createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'), revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL') };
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
  // 프레임은 돌리지 않는다(보는 길은 시계·약속으로 끝난다)
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.made = [];
  FakeWorker.runSim = false;
  FakeWorker.refusePost = false;
  ctl.refuse = null;
  ctl.ctorFail = false;
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = urlDesc[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
  delete (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  document.body.innerHTML = '';
});

describe('(가)·(다) 메모리 글(errorText — protocol.ts)', () => {
  it('O6b·O9(고침) 이름을 잃은 글·호출 쌓기 넘침·글 길이·Firefox 꼴도 메모리 글, 메모리 밖 RangeError는 그대로, 읽기 밖 단계는 「메모리가 모자랍니다.」', () => {
    const low = [
      new RangeError(ALLOC),
      new Error(`Uncaught RangeError: ${ALLOC}`),
      new RangeError('Maximum call stack size exceeded'),
      new RangeError('Invalid string length'),
      new RangeError('Invalid typed array length: 4294967296'),
      Object.assign(new Error('too much recursion'), { name: 'InternalError' }),
      Object.assign(new Error('allocation size overflow'), { name: 'InternalError' }),
      ALLOC,
    ];
    expect(low.map((e) => errorText(e))).toEqual(low.map(() => LOW_READ));
    expect([errorText(new RangeError('Invalid time value')), errorText(new RangeError('Invalid count value: -1')), errorText(new Error('잘못된 줄'))]).toEqual(['Invalid time value', 'Invalid count value: -1', '잘못된 줄']);
    // 복제의 「out of memory」(240차 갈래)는 그대로
    expect(errorText(new Error('Data cannot be cloned, out of memory.'))).toBe('메모리가 모자라 파일을 끝까지 읽지 못했습니다.');
    expect([errorText(new RangeError(ALLOC), false), errorText('Data cannot be cloned, out of memory.', false), errorText(`Uncaught RangeError: ${ALLOC}`, false), errorText(new Error('boom'), false)]).toEqual([LOW, LOW, LOW, 'boom']);
  });
});

describe('열기(실제 앱) — 앞 문서 A를 연 채', () => {
  it('O9(고침) B를 해석하던 워커가 잡지 못한 RangeError로 죽으면 메모리 글(영어 없음) — A 그대로, 죽은 워커는 버리고 다시 열면 새 워커로 B', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    const sceneA = viewer().shownScene;
    const b = app.openBuffer('b.nc', bytes(PROGRAM_B));
    const [w] = parseWorkers();
    w!.onerror?.(crash(`Uncaught RangeError: ${ALLOC}`));
    expect([await b, app.state().busy, app.state().docName, app.state().error, english(), w!.terminated, viewer().shownScene === sceneA]).toEqual([false, false, 'a.nc', `b.nc: ${LOW_READ}`, false, true, true]);
    expect(await openDoc(app, 'b.nc', PROGRAM_B)).toBe(true);
    expect([parseWorkers().length, app.state().docName, app.state().error]).toEqual([2, 'b.nc', null]);
  });

  it('O8(지킴) 메시지 없이 죽거나(error 빈 글) 결과를 풀지 못하면(messageerror) 240차 원문 — A 그대로, 다시 열면 새 워커', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    const b1 = app.openBuffer('b.nc', bytes(PROGRAM_B));
    parseWorkers()[0]!.onerror?.(crash());
    expect([await b1, app.state().docName, app.state().error]).toEqual([false, 'a.nc', `b.nc: ${PARSE_LOST}`]);
    const b2 = app.openBuffer('b.nc', bytes(PROGRAM_B));
    parseWorkers()[1]!.onmessageerror?.(new Event('messageerror', { cancelable: true }));
    expect([await b2, app.state().docName, app.state().error, parseWorkers()[1]!.terminated]).toEqual([false, 'a.nc', `b.nc: ${PARSE_LOST}`, true]);
    expect(await openDoc(app, 'b.nc', PROGRAM_B)).toBe(true);
    expect([parseWorkers().length, app.state().docName]).toEqual([3, 'b.nc']);
  });

  it('O1(지킴)·O4(고침) 파일·최근 문서 내용을 읽다(Blob.arrayBuffer) 메모리가 모자라면 「파일을 읽지 못했습니다(메모리가…)」 — A 그대로, 기록은 남고 다시 누르면 열림', async () => {
    const backend = memoryBackend();
    const app = makeApp(new RecentStore(backend));
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    const spy = vi.spyOn(NodeBlob.prototype, 'arrayBuffer').mockRejectedValueOnce(new RangeError(ALLOC));
    const file = nodeFile('b.nc', PROGRAM_B);
    expect(await app.openFile(file)).toBe(false);
    const READ = `b.nc: 파일을 읽지 못했습니다(${LOW_READ}).`;
    expect([app.state().docName, app.state().error, app.state().busy]).toEqual(['a.nc', READ, false]);
    const entry: RecentEntry = { id: recentId('b.nc', file.size), name: 'b.nc', size: file.size, time: Date.now() };
    backend.entries.set(entry.id, { entry, data: file as unknown as Blob });
    spy.mockRejectedValueOnce(new RangeError(ALLOC));
    expect(await app.openRecent(entry)).toBe(false);
    expect([app.state().docName, app.state().error, app.state().busy, backend.entries.has(entry.id), english()]).toEqual(['a.nc', READ, false, true, false]);
    const again = app.openRecent(entry);
    expect(await until(() => parseWorkers()[0]!.posted.length === 2)).toBe(true);
    reply(parseWorkers()[0]!);
    expect([await again, app.state().docName]).toEqual([true, 'b.nc']);
  });

  it('O2(고침) 여러 파일을 함께 열다 모두 읽지 못하면(메모리) 「이진 자료」가 아니라 읽기 실패 글 — A 그대로', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    vi.spyOn(NodeBlob.prototype, 'arrayBuffer').mockRejectedValue(new RangeError(ALLOC));
    expect(await app.openFiles([nodeFile('m.nc', PROGRAM_B), nodeFile('s.nc', PROGRAM_B)])).toBe(false);
    expect([app.state().docName, app.state().error, app.state().busy]).toEqual(['a.nc', `m.nc: 파일을 읽지 못했습니다(${LOW_READ}).`, false]);
  });

  it('O11(고침) B를 3D 보기에 올리다 멈추면(setScene RangeError) 반쯤 넣은 B를 놓고 A를 다시 올린다 — 글은 그 단계, 다시 열면 B', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    const sceneA = viewer().shownScene;
    ctl.refuse = () => true;
    expect(await openDoc(app, 'b.nc', PROGRAM_B)).toBe(false);
    expect([app.state().docName, inside(app).panel.doc?.name, viewer().shownScene === sceneA, app.state().busy, app.state().error, document.title.startsWith('a.nc')]).toEqual([
      'a.nc',
      'a.nc',
      true,
      false,
      `b.nc: 3D 보기를 만들지 못했습니다: ${LOW}`,
      true,
    ]);
    expect(await openDoc(app, 'b.nc', PROGRAM_B)).toBe(true);
    expect([app.state().docName, inside(app).panel.doc?.name, viewer().shownScene === sceneA]).toEqual(['b.nc', 'b.nc', false]);
  });

  it('O11(고침)·O10(고침) 첫 문서를 3D 보기에 올리다 멈추거나 뷰어를 만들다 멈추면 시작 화면(반쯤 연 문서 없음)·그 단계 글 — 다시 열면 열림', async () => {
    const app = makeApp();
    ctl.refuse = () => true;
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(false);
    const at = inside(app);
    const VIEW = `a.nc: 3D 보기를 만들지 못했습니다: ${LOW}`;
    expect([app.state().docName, at.panel.doc, at.startEl.hidden, at.viewEl.hidden, at.root.classList.contains('no-doc'), app.state().error, shows(VIEW)]).toEqual([null, null, false, true, true, VIEW, true]);
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    expect(app.state().docName).toBe('a.nc');
    const app2 = makeApp();
    ctl.ctorFail = true;
    expect(await openDoc(app2, 'a.nc', PROGRAM_A)).toBe(false);
    expect([app2.state().docName, app2.state().error, inside(app2).viewEl.hidden]).toEqual([null, VIEW, true]);
  });
});

describe('깎기(실제 앱)', () => {
  it('S5·S7(고침) 깎기 워커가 할당 실패를 알리거나 잡지 못한 RangeError로 죽으면 「…: 메모리가 모자랍니다.」 — 문서 그대로, 다시 켜면 새 워커', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    await app.setSim(true);
    const [w1] = simWorkers();
    const gen = w1!.posted.find((m) => m.type === 'init')!.gen;
    w1!.onmessage?.({ data: { type: 'error', gen, message: ALLOC } });
    expect([shows(SIM_LOW), english(), app.state().sim?.computing, w1!.terminated, app.state().docName]).toEqual([true, false, false, true, 'a.nc']);
    await app.setSim(false);
    await app.setSim(true);
    const w2 = simWorkers()[1]!;
    w2.onerror?.(crash(`Uncaught RangeError: ${ALLOC}`));
    expect([english(), app.state().sim?.computing, w2.terminated]).toEqual([false, false, true]);
    await app.setSim(false);
    await app.setSim(true);
    // 메시지 없이 죽으면 240차 원문(지킴)
    simWorkers()[2]!.onerror?.(crash());
    expect([shows(`시뮬레이션을 계산하지 못했습니다: ${SIM_LOST}`), simWorkers().length]).toEqual([true, 3]);
  });

  it('S4(고침) 깎기 워커로 이동 배열을 옮기다 복제할 메모리가 모자라면(DataCloneError) 같은 글 — 계산 중 표시 없이, 다시 켜면 새 워커', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    FakeWorker.refusePost = true;
    await app.setSim(true);
    FakeWorker.refusePost = false;
    expect([shows(SIM_LOW), english(), app.state().sim?.computing, simWorkers()[0]?.terminated]).toEqual([true, false, false, true]);
    await app.setSim(false);
    await app.setSim(true);
    expect([simWorkers().length, simWorkers()[1]!.posted.map((m) => m.type)]).toEqual([2, ['init']]);
  });

  it('S2(고침) 깎기를 준비하다(메인 — 격자 칸 수·판재 이동) 던지면 약속 거부·잡지 못한 예외 없이 같은 글 — 다시 켜면 계산', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    Object.defineProperty(navigator, 'deviceMemory', {
      configurable: true,
      get: (): number => {
        throw new RangeError(ALLOC);
      },
    });
    let rejected = '';
    await app.setSim(true).catch((e: Error) => (rejected = e.message));
    delete (navigator as unknown as { deviceMemory?: number }).deviceMemory;
    expect([rejected, shows(SIM_LOW), english(), app.state().sim?.computing]).toEqual(['', true, false, false]);
    await app.setSim(false);
    await app.setSim(true);
    expect([simWorkers().length, app.state().sim?.computing]).toEqual([1, true]);
  });

  it('S8(고침) 깎은 소재 장면을 3D 보기에 올리다 멈추면(setScene RangeError) 잡지 못한 예외 없이 같은 글 — 보기는 문서 장면으로, 다시 켜면 다시 깎아 올림', async () => {
    FakeWorker.runSim = true;
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    const docScene = viewer().shownScene;
    ctl.refuse = (s) => hasSim(s);
    await app.setSim(true, { res: 256 });
    expect(await until(() => shows(SIM_LOW))).toBe(true);
    expect(await until(() => viewer().shownScene === docScene)).toBe(true);
    expect([uncaught, english(), app.state().sim?.computing, simWorkers()[0]!.terminated, app.state().docName]).toEqual([[], false, false, true, 'a.nc']);
    await app.setSim(false);
    await app.setSim(true);
    expect(await until(() => hasSim(viewer().shownScene))).toBe(true);
    expect(uncaught).toEqual([]);
  });

  it('보통(지킴) A를 열고 B를 열고 깎기를 켜면 소재 장면이 올라가고 오류·영어 글 없음', async () => {
    FakeWorker.runSim = true;
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    expect(await openDoc(app, 'b.nc', PROGRAM_B)).toBe(true);
    await app.setSim(true, { res: 256 });
    expect(await until(() => hasSim(viewer().shownScene) && app.state().sim?.computing === false)).toBe(true);
    expect([app.state().docName, app.state().error, uncaught, english(), shows(LOW)]).toEqual(['b.nc', null, [], false, false]);
  });
});

describe('그림 저장(실제 앱)', () => {
  it('P1(고침) 임시 주소를 만들 메모리가 모자라면(createObjectURL RangeError) 「그림을 저장하지 못했습니다: 메모리가 모자랍니다.」 — 다시 누르면 저장', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', PROGRAM_A)).toBe(true);
    let made = 0;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: (): string => {
        if (!made++) throw new RangeError(ALLOC);
        return 'blob:r253';
      },
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await app.savePng();
    expect([shows(`그림을 저장하지 못했습니다: ${LOW}`), english()]).toEqual([true, false]);
    await app.savePng();
    expect([made, shows('지금 화면을 PNG로 저장했습니다.')]).toEqual([2, true]);
  });
});
