// @vitest-environment jsdom
/**
 * 335차 (A) 긴 작업 취소 감사(WCAG 2.2.1 시간 조절·2.1.1 키보드·4.1.3 상태 메시지와 맞물림): 사용자를 기다리게 하는 긴 작업마다 사용자가 할 수 있는 멈춤
 * (덮개 「취소」·Esc·다른 파일 열기·깎기 끄기)을 실제 앱(jsdom)에서 해 보고 ① 일이 실제로 멈추는지(해석·깎기 워커 terminate·주소 받기 AbortSignal),
 * ② 바쁨 표시(덮개·is-busy·inert·aria-busy·깎기 칩)가 내려가는지, ③ 앞 문서·보기가 그대로이거나 시작 화면인지(반쯤 바뀐 것 0), ④ 늦게 온 결과를 버리는지,
 * ⑤ 멈춤 알림이 한 번(스스로 멈춤 — 덮개 「취소」·Esc) 또는 없음(다른 파일 열기·깎기 끄기 — 새 문서·꺼진 깎기가 곧 답)이고 초점이 갈 곳이 있는지 단언한다
 * (어긴 것 목록 전체를 메시지로). 감사 표는 .runtime/r335/cancel-table.md와 같은 번호(L1~L12).
 * - 고친 것: 해석·다시 읽기·주소 받기 중 「다른 파일 열기」(제목 막대 열기·끌어 놓기·여러 파일 작업 — 덮개 밖)는 앞 읽기의 결과만 버리고(loadSeq — 239·245차)
 *   해석 워커는 앞 파일을 끝까지 해석했고(새 파일은 그 뒤에 기다림) 주소 받기는 끝까지 받았다 → client.ts open이 앞 요청이 있으면 워커를 끝내고, openBuffer가 앞 받기를 끊는다.
 * - 지킴: 덮개 「취소」·Esc(257차 cancelLoad — 워커 끝냄·받기 끊음), 최근 문서 읽기 취소(이 브라우저 저장소 읽기는 짧아 끊지 않고 결과만 버림 — 표에 판단),
 *   첫 문서 3D 보기 코어 조각 받기 중 취소(조각은 다음 열기에 쓰이니 계속 받고 보기는 숨김 — 257차), 깎기 계산 중 끄기·새 문서(워커 끝냄 — 257차 J11).
 * 뷰어 코어는 가짜, 해석·깎기 워커는 받은 요청을 적는 가짜 Worker(응답은 시험이 parseForView로 — race327·cancel257 꼴). 기다림은 마감 시간 안 조건(ci-guard 13번),
 * 앱이 기다리지 않고 받는 조각은 beforeAll에서 미리 받는다(ci-guard 5번). 창 Esc를 보내는 시험을 맨 앞에(앞 시험의 앱도 창 키를 받는다 — cancel257).
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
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
  /** 3D 보기 코어 받기: core가 있으면 그 약속(시험이 쥠), 없으면 진짜 받기(real) */
  const ctl = { core: null as Promise<unknown> | null, real: null as (() => Promise<unknown>) | null };
  return { FakeViewer, ctl };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('../../src/app/core', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/app/core')>();
  fake.ctl.real = m.loadViewerCore;
  return { ...m, loadViewerCore: () => (fake.ctl.core ?? m.loadViewerCore()) as ReturnType<typeof m.loadViewerCore> };
});

import { NcViewerApp } from '../../src/app/app';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기를 켠 앱의 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(sim-timers.ts)
useSimTimers();

const PROG_A = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const PROG_B = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-2 F200\nG1 X40 Y0\nG1 X40 Y30\nG0 Z5\nM30\n';
const SAMPLE = ncSampleProgram();
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const file = (name: string, text: string): File => new NodeFile([text], name) as unknown as File;
/** 이미 있는 원문(app.ts cancelLoad 알림 — 앞 문서가 있으면 「… — 열린 문서는 그대로 둡니다.」) */
const STOPPED = '읽기를 멈췄습니다';

// ───────────────────────── 가짜 Worker(해석·깎기 — 이름으로 가름, race327 꼴) ─────────────────────────
interface Posted {
  type: string;
  id?: number;
  gen?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
  extra?: unknown[];
}
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  readonly posted: Posted[] = [];
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
  }
  postMessage(msg: Posted): void {
    this.posted.push(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
}
const parseWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-parse');
const simWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-sim');
/** 그 이름의 해석 요청을 받은 워커와 요청 */
function sent(name: string): [FakeWorker, Posted] | null {
  for (const w of parseWorkers()) {
    const m = w.posted.find((x) => x.name === name);
    if (m) return [w, m];
  }
  return null;
}
/** 해석 워커처럼 그 요청을 해석해 결과를 보낸다(parse.worker.ts open과 같은 길) */
function reply(w: FakeWorker, req: Posted): void {
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []);
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
}
/** 파일을 열고 해석 워커가 바로 답한다 */
function openDoc(app: NcViewerApp, name: string, text = PROG_A): Promise<boolean> {
  const p = app.openBuffer(name, bytes(text));
  const w = parseWorkers().at(-1)!;
  reply(w, w.posted.at(-1)!);
  return p;
}
/** 주소 받기 응답(같은 출처·글 파일) */
const response = (text: string): unknown => ({ ok: true, status: 200, redirected: false, url: '', headers: { get: () => 'text/plain' }, arrayBuffer: async () => bytes(text) });
/** 손으로 끝내는 가짜 fetch — 받은 부름과 신호를 적고, 끊으면 AbortError로 거절(cancel257 R2 꼴) */
function holdFetch(): { signal?: AbortSignal; ok: (r: unknown) => void }[] {
  const calls: { signal?: AbortSignal; ok: (r: unknown) => void }[] = [];
  vi.stubGlobal(
    'fetch',
    (_url: string, init?: { signal?: AbortSignal }) =>
      new Promise((ok, no) => {
        calls.push({ signal: init?.signal, ok });
        init?.signal?.addEventListener('abort', () => no(new DOMException('The operation was aborted.', 'AbortError')));
      }),
  );
  return calls;
}

// ───────────────────────── 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** 시계 한 차례(처리 안 된 거부는 다음 시계 차례에 알려진다) */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
/** 마이크로태스크만 비운다(이벤트 고리를 넘기지 않음 — ci-guard 13번 예외) */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const q = <T extends HTMLElement>(sel: string): T => document.querySelector<T>(sel)!;
const toastsWith = (text: string): number => [...document.querySelectorAll('.toasts > .toast')].filter((t) => t.textContent?.includes(text)).length;
const errorToasts = (): Element[] => [...document.querySelectorAll('.toasts > .toast.error')];
const shows = (text: string): boolean => !!document.body.textContent?.includes(text);
/** 지금 초점 칸에서 Esc(창 듣기가 받는다) */
const esc = (): void => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
const canvas = (): HTMLCanvasElement => q<HTMLCanvasElement>('.view canvas');

/** ②·③·⑤ — 멈춘 뒤 상태(chip: 새 계산이 도는 것이 맞으면 깎기 칩은 셈 밖) */
function after(app: NcViewerApp, doc: string | null, stopToasts: number, chip = false): string[] {
  const bad: string[] = [];
  const s = app.state();
  // ② 바쁨·진행 표시
  if (s.busy) bad.push('② 바쁨(busy)이 남음');
  if (!q('.busy').hidden) bad.push('② 읽기 덮개(진행 막대)가 보임');
  if (q('#app').classList.contains('is-busy')) bad.push('② is-busy가 남음');
  const inert = document.querySelectorAll('[inert]').length;
  if (inert) bad.push(`② inert ${inert}곳이 남음`);
  const busyAttr = document.querySelectorAll('[aria-busy="true"]').length;
  if (busyAttr) bad.push(`② aria-busy ${busyAttr}곳이 남음`);
  if (!chip && document.querySelector('.sim-chip')) bad.push('② 깎기 계산 칩이 남음');
  // ③ 앞 문서·보기 그대로 / 시작 화면(반쯤 바뀐 것 0)
  if (s.docName !== doc) bad.push(`③ 문서 ${s.docName}(기대 ${doc})`);
  const start = q('.start').hidden;
  const view = q('.view').hidden;
  const noDoc = q('#app').classList.contains('no-doc');
  if (doc === null ? start || !view || !noDoc : !start || view || noDoc) bad.push(`③ 화면이 반쯤 바뀜(시작 화면 숨김 ${start}·3D 보기 숨김 ${view}·no-doc ${noDoc})`);
  if (doc !== null && !document.title.startsWith(`${doc} - `)) bad.push(`③ 제목 「${document.title}」`);
  if (s.error) bad.push(`③ 오류 칸: ${s.error}`);
  // ⑤ 멈춤 알림·초점
  const n = toastsWith(STOPPED);
  if (n !== stopToasts) bad.push(`⑤ 멈춤 알림 ${n}(기대 ${stopToasts})`);
  if (errorToasts().length) bad.push(`⑤ 오류 알림 ${errorToasts().length}: ${errorToasts().map((t) => t.textContent).join(' / ')}`);
  const f = document.activeElement as HTMLElement | null;
  if (!f || f === document.body || !f.isConnected || f.closest('[hidden], [inert]')) bad.push(`⑤ 초점 갈 곳 없음(${f?.className || f?.tagName || 'null'})`);
  if (uncaught.length) bad.push(...uncaught);
  return bad;
}
const verdict = (bad: string[]): void => expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);

function makeApp(recent = new RecentStore(memoryBackend())): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번). 3D 보기 코어도 한 번 받아 둔다(쥔 시험이 진짜 약속으로 풀 수 있게 — cancel257 꼴)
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
  // 프레임은 돌리지 않는다(이 시험이 보는 길은 프레임 없이 끝난다)
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  FakeWorker.made = [];
  fake.ctl.core = null;
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  fake.ctl.core = null;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('335차 긴 작업 멈춤 — 창 Esc(맨 앞)', () => {
  it('L1 해석 중 Esc(앞 문서 있음): ① 해석 워커 끝냄 ② 덮개·inert 내려감 ③ 앞 문서·제목 그대로 ④ 늦은 결과 버림 ⑤ 멈춤 알림 한 번·초점은 3D 보기로', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    canvas().focus();
    const b = app.openBuffer('b.nc', bytes(PROG_B));
    const [w, req] = sent('b.nc')!;
    const bad: string[] = [];
    if (q('.busy').hidden || document.activeElement !== q('.busy-cancel')) bad.push('멈출 길(덮개 「취소」 초점)이 보이지 않음');
    esc();
    if (!w.terminated) bad.push('① 해석 워커를 끝내지 않음');
    reply(w, req);
    if (await b) bad.push('④ 늦은 결과가 열림');
    await tick();
    bad.push(...after(app, 'a.nc', 1));
    if (document.activeElement !== canvas()) bad.push('⑤ 초점이 3D 보기로 돌아오지 않음');
    verdict(bad);
  });

  it('L5 다시 읽기(단위 바꿈) 중 Esc: ① 해석 워커 끝냄 ② ③ 문서·단위는 앞 값 ④ 늦은 결과 버림 ⑤ 멈춤 알림 한 번', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    canvas().focus();
    const r = app.reparse({ units: 'inch' });
    const w = parseWorkers().at(-1)!;
    const req = w.posted.at(-1)!;
    const bad: string[] = [];
    if (app.state().stage !== '다시 읽는 중') bad.push(`다시 읽기 덮개 단계 「${app.state().stage}」`);
    esc();
    if (!w.terminated) bad.push('① 해석 워커를 끝내지 않음');
    reply(w, req);
    await r;
    await tick();
    if (app.state().units !== 'mm') bad.push(`④ 늦은 결과로 단위 ${app.state().units}`);
    if (shows('다시 읽었습니다.')) bad.push('④ 「다시 읽었습니다」 알림');
    bad.push(...after(app, 'a.nc', 1));
    verdict(bad);
  });
});

describe('335차 긴 작업 멈춤 — 덮개 「취소」 단추', () => {
  it('L2 첫 파일 해석 중 「취소」(시작 화면): ① 워커 끝냄 ② ③ 시작 화면 그대로(3D 보기 숨김) ④ ⑤ 멈춤 알림 한 번·초점은 열기 칸으로', async () => {
    const app = makeApp();
    const zone = q('.dropzone');
    zone.focus();
    const p = app.openBuffer('a.nc', bytes(PROG_A));
    const [w, req] = sent('a.nc')!;
    q<HTMLButtonElement>('.busy-cancel').click();
    const bad: string[] = [];
    if (!w.terminated) bad.push('① 해석 워커를 끝내지 않음');
    reply(w, req);
    if (await p) bad.push('④ 늦은 결과가 열림');
    await tick();
    bad.push(...after(app, null, 1));
    if (document.activeElement !== zone) bad.push('⑤ 초점이 열기 칸으로 돌아오지 않음');
    verdict(bad);
  });

  it('L3 여러 파일을 한 작업으로 읽는 중 「취소」: ① 워커 끝냄 ② ③ 앞 문서 그대로 ④ ⑤ 한 번', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    canvas().focus();
    const job = app.openFiles([file('c.nc', PROG_A), file('d.nc', PROG_B)]);
    const bad: string[] = [];
    if (!(await until(() => !!sent('c.nc')))) bad.push('작업 해석 요청이 오지 않음');
    const [w, req] = sent('c.nc')!;
    if (req.extra?.length !== 1) bad.push(`한 작업 요청이 아님(함께 연 파일 ${req.extra?.length ?? 0})`);
    q<HTMLButtonElement>('.busy-cancel').click();
    if (!w.terminated) bad.push('① 해석 워커를 끝내지 않음');
    reply(w, req);
    if (await job) bad.push('④ 늦은 작업이 열림');
    await tick();
    bad.push(...after(app, 'a.nc', 1));
    verdict(bad);
  });

  it('L4 주소(?open=)에서 받는 중 「취소」: ① 받기를 끊음(AbortSignal) ② ③ 앞 문서 그대로 ④ ⑤ 한 번', async () => {
    const calls = holdFetch();
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    canvas().focus();
    const u = app.openUrl('b.nc');
    const bad: string[] = [];
    if (app.state().stage !== '파일 받는 중') bad.push(`받기 덮개 단계 「${app.state().stage}」`);
    q<HTMLButtonElement>('.busy-cancel').click();
    if (!calls[0]?.signal?.aborted) bad.push('① 주소 받기를 끊지 않음');
    calls[0]?.ok(response(PROG_B));
    if (await u) bad.push('④ 늦게 받은 파일이 열림');
    await tick();
    if (parseWorkers().some((w) => w.posted.some((m) => m.name === 'b.nc'))) bad.push('④ 끊은 받기의 파일을 해석함');
    bad.push(...after(app, 'a.nc', 1));
    verdict(bad);
  });

  it('L6 최근 문서(이 브라우저 저장소)를 읽는 중 「취소」: ② ③ 시작 화면 그대로 ④ 늦게 읽힌 내용으로 해석을 시작하지 않음 ⑤ 한 번(① 저장소 읽기는 끊지 않음 — 표에 판단)', async () => {
    const be = memoryBackend();
    const store = new RecentStore(be);
    expect(await store.add('r.nc', bytes(PROG_A))).toBe(true);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const read = be.read.bind(be);
    be.read = async (id) => {
      await gate;
      return read(id);
    };
    const app = makeApp(store);
    const zone = q('.dropzone');
    zone.focus();
    const [e] = await store.list();
    const p = app.openRecent(e!);
    const bad: string[] = [];
    if (app.state().stage !== '최근 문서 읽는 중') bad.push(`읽기 덮개 단계 「${app.state().stage}」`);
    q<HTMLButtonElement>('.busy-cancel').click();
    open();
    if (await p) bad.push('④ 늦게 읽힌 최근 문서가 열림');
    await tick();
    if (parseWorkers().length) bad.push(`④ 멈춘 뒤 해석을 시작함(해석 워커 ${parseWorkers().length})`);
    bad.push(...after(app, null, 1));
    if (document.activeElement !== zone) bad.push('⑤ 초점이 열기 칸으로 돌아오지 않음');
    verdict(bad);
  });

  it('L7 첫 문서의 3D 보기 코어 조각을 받는 중 「취소」: ② ③ 시작 화면(늦게 온 코어로 만든 3D 보기는 숨김) ⑤ 한 번(① 조각 받기는 다음 열기에 쓰여 계속 — 257차)', async () => {
    const app = makeApp();
    q('.dropzone').focus();
    let release = (): void => {};
    fake.ctl.core = new Promise((r) => (release = () => r(fake.ctl.real!())));
    const p = app.openBuffer('a.nc', bytes(PROG_A));
    const [w, req] = sent('a.nc')!;
    reply(w, req);
    await flush();
    const bad: string[] = [];
    if (!app.state().busy) bad.push('코어를 기다리는 동안 덮개가 없음');
    q<HTMLButtonElement>('.busy-cancel').click();
    release();
    if (await p) bad.push('④ 늦게 온 코어로 문서가 열림');
    await tick();
    bad.push(...after(app, null, 1));
    verdict(bad);
  });
});

describe('335차 긴 작업 멈춤 — 다른 파일 열기(덮개 밖 — 제목 막대 열기·끌어 놓기)', () => {
  it('L8 해석 중 다른 파일 열기: ① 앞 해석 워커를 끝내고 새 파일은 새 워커로 ② ③ 새 문서 ④ 앞 결과 버림 ⑤ 멈춤 알림 없음(새 문서가 답)', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    canvas().focus();
    const pb = app.openFile(file('b.nc', PROG_B));
    const bad: string[] = [];
    if (!(await until(() => !!sent('b.nc')))) bad.push('b.nc 해석 요청이 오지 않음');
    const [wb, rb] = sent('b.nc')!;
    const pc = app.openFile(file('c.nc', PROG_A));
    if (!(await until(() => !!sent('c.nc')))) bad.push('c.nc 해석 요청이 오지 않음');
    const [wc, rc] = sent('c.nc')!;
    if (!wb.terminated) bad.push('① 앞 해석 워커를 끝내지 않음(b.nc를 끝까지 해석 — 결과만 버림, c.nc는 그 뒤에 기다림)');
    if (wc.terminated) bad.push('새 파일의 해석 워커가 끝남');
    reply(wc, rc);
    if (!(await pc)) bad.push('c.nc가 열리지 않음');
    reply(wb, rb);
    if (await pb) bad.push('④ 앞 파일(b.nc)이 열림');
    await tick();
    bad.push(...after(app, 'c.nc', 0));
    verdict(bad);
  });

  it('L9 다시 읽기 중 다른 파일 열기: ① 다시 읽기 워커를 끝냄 ② ③ 새 문서 ④ 앞 다시 읽기 결과 버림 ⑤ 알림 없음', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    canvas().focus();
    const r = app.reparse({ units: 'inch' });
    const w = parseWorkers().at(-1)!;
    const req = w.posted.at(-1)!;
    const pc = app.openFile(file('c.nc', PROG_A));
    const bad: string[] = [];
    if (!(await until(() => !!sent('c.nc')))) bad.push('c.nc 해석 요청이 오지 않음');
    const [wc, rc] = sent('c.nc')!;
    if (!w.terminated) bad.push('① 다시 읽기의 해석 워커를 끝내지 않음(결과만 버림)');
    reply(wc, rc);
    if (!(await pc)) bad.push('c.nc가 열리지 않음');
    reply(w, req);
    await r;
    await tick();
    if (shows('다시 읽었습니다.')) bad.push('④ 「다시 읽었습니다」 알림');
    bad.push(...after(app, 'c.nc', 0));
    verdict(bad);
  });

  it('L10 주소에서 받는 중 다른 파일 열기: ① 받기를 끊음 ② ③ 새 문서 ④ 늦게 받은 파일을 해석하지 않음 ⑤ 알림 없음', async () => {
    const calls = holdFetch();
    const app = makeApp();
    expect(await openDoc(app, 'a.nc')).toBe(true);
    canvas().focus();
    const u = app.openUrl('b.nc');
    const pc = app.openFile(file('c.nc', PROG_A));
    const bad: string[] = [];
    if (!(await until(() => !!sent('c.nc')))) bad.push('c.nc 해석 요청이 오지 않음');
    const [wc, rc] = sent('c.nc')!;
    if (!calls[0]?.signal?.aborted) bad.push('① 앞 주소 받기를 끊지 않음(끝까지 받아 버림)');
    calls[0]?.ok(response(PROG_B));
    reply(wc, rc);
    if (!(await pc)) bad.push('c.nc가 열리지 않음');
    if (await u) bad.push('④ 늦게 받은 파일이 열림');
    await tick();
    if (sent('b.nc')) bad.push('④ 늦게 받은 파일을 해석함');
    bad.push(...after(app, 'c.nc', 0));
    verdict(bad);
  });
});

describe('335차 긴 작업 멈춤 — 깎기 계산(뒤에서 — 덮개 없음)', () => {
  it('L11 깎기 계산 중 끄기: ① 깎기 워커 끝냄 ② 계산 칩 걷힘 ③ 문서 그대로 ④ 옛 계산 결과·오류 버림 ⑤ 오류 알림 없음', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', SAMPLE)).toBe(true);
    canvas().focus();
    await app.setSim(true);
    const w = simWorkers().at(-1)!;
    const gen = w.posted[0]!.gen;
    const bad: string[] = [];
    if (!app.state().sim?.computing || !document.querySelector('.sim-chip')) bad.push('계산 중 표시(칩)가 없음');
    await app.setSim(false);
    if (!w.terminated) bad.push('① 깎기 워커를 끝내지 않음');
    w.onmessage?.({ data: { type: 'error', gen, message: '옛 계산 오류' } });
    await tick();
    if (shows('옛 계산 오류')) bad.push('④ 옛 계산 오류가 보임');
    if (app.state().sim?.computing !== false) bad.push(`② 계산 중 ${String(app.state().sim?.computing)}`);
    bad.push(...after(app, 'a.nc', 0));
    verdict(bad);
  });

  it('L12 깎기 계산 중 다른 파일 열기: ① 앞 문서 깎기 워커 끝냄(새 문서는 새 워커로 계산) ③ 새 문서 ④ 옛 결과 버림 ⑤ 알림 없음', async () => {
    const app = makeApp();
    expect(await openDoc(app, 'a.nc', SAMPLE)).toBe(true);
    canvas().focus();
    await app.setSim(true);
    const w1 = simWorkers().at(-1)!;
    const gen = w1.posted[0]!.gen;
    expect(await openDoc(app, 'b.nc', SAMPLE)).toBe(true);
    const w2 = simWorkers().at(-1)!;
    w1.onmessage?.({ data: { type: 'error', gen, message: '앞 문서 깎기 오류' } });
    await tick();
    const bad: string[] = [];
    if (!w1.terminated) bad.push('① 앞 문서 깎기 워커를 끝내지 않음');
    if (w1 === w2 || w2.terminated) bad.push('새 문서 깎기 워커가 없음');
    if (shows('앞 문서 깎기 오류')) bad.push('④ 앞 문서 깎기 오류가 보임');
    bad.push(...after(app, 'b.nc', 0, true));
    verdict(bad);
  });
});
