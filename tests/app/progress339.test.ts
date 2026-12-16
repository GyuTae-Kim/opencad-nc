// @vitest-environment jsdom
/**
 * 339차 (A) 진행 표시 정확성 감사(WCAG 4.1.3 상태 메시지·1.3.1·2.2.1과 맞물림 — 331차 값 글·335차 멈춤 뒤): 사용자를 기다리게 하는 일의 진행 표시
 * (읽기 덮개 막대·단계 글(role=status)·깎기 계산 칩·깎기 알림 영역)가 ① 같은 일 안에서 뒤로 가지 않는지, ② 끝에 다 됨(문서가 보임·「깎았습니다」)과 함께 거두는지와
 * 해석 뒤(95%) 머무는 길이(가짜 시계), ③ 길이를 모를 때 정해진 값을 주지 않는지(aria-valuenow·progressbar·덮개의 보이는 % 0), ④ 알림 칸을 한 시각에 두 번·같은 값으로
 * 다시 쓰지 않고 단계 칸은 1초에 한 번(276차 calm)인지, ⑤ 보이는 단계 글이 지금 단계와 같은지를 실제 앱(jsdom)에서 단언한다(어긴 것 목록 전체를 메시지로).
 * 표는 .runtime/r339/progress-table.md와 같은 번호(P1~P11).
 * - 정적: 진행 값 표 — 해석 단계 값(payload.ts parseForView)은 늘기만 하고 1 밑, 덮개를 여는 값(app.ts setBusy 글·값)은 첫 해석 단계 값 이하(단계마다 0부터 다시 쓰지 않음).
 * - 고친 것: 깎기 계산(P9)에서 재생 자리를 앞 계산 자리보다 뒤로 옮기면(뒤로 감기) 새 목표의 첫 값을 옛 자리(새 목표 너머)로 셈해 99%를 보였다가
 *   워커가 저장점에서 다시 깎는 값(낮은 %)으로 내려갔다 → 옛 자리가 새 목표 너머면 0부터 센다(sim.ts progress).
 * 뷰어 코어는 가짜(코어 받기는 시험이 쥘 수 있음 — cancel335 꼴), 해석·깎기 워커는 받은 요청을 적는 가짜 Worker(진행·결과는 시험이 parseForView 단계 그대로 보냄),
 * 주소 받기는 가짜 fetch, 시계는 가짜(setTimeout·performance)·rAF는 손으로 돌린다. 앱이 기다리지 않고 받는 조각은 beforeAll에서 미리 받는다(ci-guard 5번).
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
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

// 262차(CI): 깎기를 켠 앱의 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(sim-timers.ts — ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
const code = (p: string): string[] => readFileSync(join(ROOT, p), 'utf8').split('\n').filter((l) => !COMMENT.test(l));
const PROG_A = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const PROG_B = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-2 F200\nG1 X40 Y0\nG1 X40 Y30\nG0 Z5\nM30\n';
const SAMPLE = ncSampleProgram();
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 고른 파일(여러 파일 작업) — 내용은 마이크로태스크로 읽힌다(가짜 시계에서 바깥 기다림 없이) */
function file(name: string, text: string): File {
  const b = bytes(text);
  return { name, size: b.byteLength, type: '', arrayBuffer: async () => b.slice(0), slice: () => ({ arrayBuffer: async () => b.slice(0, 4096) }) } as unknown as File;
}

// ───────────────────────── 가짜 Worker(해석·깎기 — 이름으로 가름, cancel335 꼴) ─────────────────────────
interface Pos {
  move: number;
  frac: number;
}
interface Posted {
  type: string;
  id?: number;
  gen?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
  extra?: { name: string; bytes: ArrayBuffer }[];
  target?: Pos;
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
/** 답한 해석 요청(워커 · id) */
const answered = new Set<string>();
/** 아직 답하지 않은 그 이름의 해석 요청 */
function waiting(name: string): [FakeWorker, Posted] | null {
  for (const [k, w] of parseWorkers().entries())
    for (const m of w.posted) if (m.type === 'open' && m.name === name && !w.terminated && !answered.has(`${k}:${m.id}`)) return [w, m];
  return null;
}

// ───────────────────────── 가짜 시계·손으로 돌리는 rAF ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function frame(): void {
  const now = [...frames.values()];
  frames.clear();
  for (const cb of now) cb(performance.now());
}
/** 한 걸음: 걸린 프레임 → 가짜 시계 ms */
async function step(ms: number): Promise<void> {
  frame();
  await vi.advanceTimersByTimeAsync(ms);
}
/** 조건이 설 때까지(가짜 시계 마감 — ci-guard 13번: 횟수가 아니라 시간과 조건) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() >= end) return false;
    await step(5);
  }
  return true;
}
const fakeTime = (): void => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });

// ───────────────────────── 관찰 ─────────────────────────
const q = <T extends HTMLElement>(sel: string): T => document.querySelector<T>(sel)!;
/** 한 번 본 덮개: 막대 %·지금 단계(앱)·보이는 단계 글·숨음·aria 값·보이는 % 글 */
interface Look {
  job: string;
  at: string;
  /** 그때 바라는 단계(보낸 단계 글) — 없으면 셈 밖 */
  want?: string;
  bar: number;
  /** 519차: 모름 꼴(조각이 오가는 막대 — 주소 받기·첫 문서의 코어 기다림) */
  unknown: boolean;
  stage: string;
  shown: string;
  hidden: boolean;
  valuenow: number;
  percent: boolean;
}
const looks: Look[] = [];
function look(app: NcViewerApp, job: string, at: string, want?: string): Look {
  const busy = q('.busy');
  const l: Look = {
    job,
    at,
    ...(want === undefined ? {} : { want }),
    bar: parseFloat(q('.busy .bar').style.width) || 0,
    unknown: q('.busy .bar').classList.contains('unknown'),
    stage: app.state().stage,
    shown: q('.busy-stage').textContent ?? '',
    hidden: busy.hidden === true,
    valuenow: busy.querySelectorAll('[aria-valuenow], [role="progressbar"], progress, meter').length,
    percent: /\d\s*%/.test(busy.textContent ?? ''),
  };
  looks.push(l);
  return l;
}

/** 진행 표시 칸(덮개·깎기 칩·깎기 알림 영역·깎기 상태 글)의 쓰기 — 알림 칸 글(바뀜·같은 글 다시 씀)과 aria 속성(바뀜·같은 값 다시 씀) */
const SCOPE = '.busy, .sim-chip, .sim-live, .sim-status';
const LIVE = '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]';
interface Write {
  job: string;
  t: number;
  where: string;
  kind: 'text' | 'same-text' | 'aria' | 'same-aria';
  text: string;
}
const writes: Write[] = [];
const lastText = new WeakMap<Element, string>();
let job = '';
let mo: MutationObserver | null = null;
function watch(): void {
  mo?.disconnect();
  for (const el of document.querySelectorAll(LIVE)) lastText.set(el, (el.textContent ?? '').trim());
  mo = new MutationObserver((rs) => {
    const t = performance.now();
    const regions = new Set<Element>();
    for (const r of rs) {
      const el = r.target instanceof Element ? r.target : r.target.parentElement;
      if (!el?.closest(SCOPE)) continue;
      if (r.type === 'attributes') {
        const name = r.attributeName!;
        if (!name.startsWith('aria-') && name !== 'role') continue;
        const now = el.getAttribute(name);
        writes.push({ job, t, where: `${el.className} ${name}`, kind: now === r.oldValue ? 'same-aria' : 'aria', text: String(now) });
        continue;
      }
      const live = el.closest(LIVE);
      if (live) regions.add(live);
    }
    // 한 번에 받은 쓰기 묶음(한 차례)마다 칸 하나 — 끝 글이 앞 글과 같으면 같은 글을 다시 쓴 것
    for (const live of regions) {
      const text = (live.textContent ?? '').trim();
      const before = lastText.get(live) ?? '';
      lastText.set(live, text);
      writes.push({ job, t, where: live.className, kind: text === before ? 'same-text' : 'text', text });
    }
  });
  mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeOldValue: true });
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

function makeApp(recent = new RecentStore(memoryBackend())): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!, { recent });
  watch();
  return app;
}

/**
 * 해석 워커처럼 그 요청에 진행 알림(parseForView가 실제로 부른 단계·값 그대로)을 gap ms 사이로 보내고 결과를 보낸다.
 * gap이 1초 이상이면 단계마다(단계 칸 calm 1초가 지난 뒤) 덮개를 보고, 짧으면 마지막 단계 1초 뒤 한 번 본다
 */
async function driveParse(app: NcViewerApp, name: string, gap = 1000): Promise<boolean> {
  if (!(await until(() => !!waiting(name)))) return false;
  const [w, req] = waiting(name)!;
  answered.add(`${parseWorkers().indexOf(w)}:${req.id}`);
  await step(1000);
  look(app, job, '요청 뒤 1초', app.state().stage);
  const stages: [number, string][] = [];
  const extra = (req.extra ?? []).map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) }));
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, (f, s) => void stages.push([f, s]), extra);
  for (const [f, s] of stages) {
    w.onmessage?.({ data: { id: req.id, type: 'progress', fraction: f, stage: s } });
    await step(gap);
    if (gap >= 1000) look(app, job, `${s} ${f}`, s);
  }
  if (gap < 1000) {
    await step(1000);
    look(app, job, `빠른 단계 ${stages.length}개 뒤 1초`, stages.at(-1)![1]);
  }
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
  return true;
}
/** 결과를 보낸 뒤 덮개가 걷힐 때까지 가짜 시계 ms(머묾) */
async function hideAfter(): Promise<number> {
  const t0 = performance.now();
  if (!(await until(() => q('.busy').hidden === true, 10_000))) return Infinity;
  return performance.now() - t0;
}

/** 주소 받기(같은 출처·글 파일) — 크기(Content-Length)를 알거나 모름 */
function holdFetch(): { url: string; ok: (text: string, known: boolean) => void }[] {
  const calls: { url: string; ok: (text: string, known: boolean) => void }[] = [];
  vi.stubGlobal(
    'fetch',
    (url: string, init?: { signal?: AbortSignal }) =>
      new Promise((ok, no) => {
        calls.push({
          url,
          ok: (text, known) => {
            const b = bytes(text);
            const head = (n: string): string | null => (n.toLowerCase() === 'content-type' ? 'text/plain' : n.toLowerCase() === 'content-length' && known ? String(b.byteLength) : null);
            ok({ ok: true, status: 200, redirected: false, url: '', headers: { get: head }, arrayBuffer: async () => b });
          },
        });
        init?.signal?.addEventListener('abort', () => no(new DOMException('The operation was aborted.', 'AbortError')));
      }),
  );
  return calls;
}

/** ①③⑤(덮개 막대·단계 글) — 일마다 */
function lookVerdict(): string[] {
  const bad: string[] = [];
  const jobs = new Map<string, Look[]>();
  for (const l of looks) jobs.set(l.job, [...(jobs.get(l.job) ?? []), l]);
  for (const [j, ls] of jobs) {
    const vis = ls.filter((l) => !l.hidden);
    // 519차: 모름 꼴은 값이 없으니 값을 보인 것끼리 견준다
    const known = vis.filter((l) => !l.unknown);
    for (let i = 1; i < known.length; i++) if (known[i]!.bar < known[i - 1]!.bar) bad.push(`① ${j}: 막대 ${known[i - 1]!.bar}%(${known[i - 1]!.at}) → ${known[i]!.bar}%(${known[i]!.at}) 뒤로`);
    for (const l of ls) {
      if (l.valuenow) bad.push(`③ ${j} ${l.at}: aria-valuenow·progressbar ${l.valuenow}곳`);
      if (l.percent) bad.push(`③ ${j} ${l.at}: 덮개에 보이는 % 글`);
    }
    for (const l of vis) {
      if (l.want !== undefined && l.stage !== l.want) bad.push(`⑤ ${j} ${l.at}: 앱 단계 「${l.stage}」 ≠ 보낸 단계 「${l.want}」`);
      // 숨었던 덮개를 보인 바로 그 차례는 빈칸(155차 — 그린 뒤 첫 글을 넣어야 낭독기가 읽음), 그 밖은 1초(276차 calm) 뒤 지금 단계
      if (l.at === '연 바로 뒤' ? l.shown.trim() !== '' : l.shown !== `${l.stage}…`) bad.push(`⑤ ${j} ${l.at}: 보이는 단계 글 「${l.shown}」 ≠ 지금 단계 「${l.stage}…」`);
    }
  }
  return bad;
}
/** ④ 알림 칸 쓰기 — 같은 값 다시 쓰기 0, 한 시각(같은 차례)에 같은 칸 들리는 글 두 번 0, 덮개 단계 칸은 일마다 1초 창에 들리는 바뀜 하나 */
function writeVerdict(): string[] {
  const bad: string[] = [];
  for (const w of writes) if (w.kind === 'same-text' || w.kind === 'same-aria') bad.push(`④ ${w.job}: 같은 값 다시 쓰기 — ${w.where} 「${w.text}」(${w.t} ms)`);
  const heard = writes.filter((w) => w.kind === 'text' && w.text !== '');
  const at = new Map<string, number>();
  for (const w of heard) at.set(`${w.job}|${w.where}|${w.t}`, (at.get(`${w.job}|${w.where}|${w.t}`) ?? 0) + 1);
  for (const [k, n] of at) if (n > 1) bad.push(`④ 한 시각에 ${n}번 — ${k}`);
  const stage = heard.filter((w) => w.where.split(' ').includes('busy-stage'));
  for (const w of stage) {
    const n = stage.filter((u) => u.job === w.job && u.t >= w.t && u.t < w.t + 1000).length;
    if (n > 1) bad.push(`④ ${w.job}: 단계 칸 1초 창에 ${n}번(${w.t} ms 「${w.text}」부터)`);
  }
  return bad;
}
const verdict = (bad: string[]): void => expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번). 3D 보기 코어도 한 번 받아 둔다(쥔 시험이 진짜 약속으로 풀 수 있게 — cancel335 꼴)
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  FakeWorker.made = [];
  answered.clear();
  fake.ctl.core = null;
  frames.clear();
  looks.length = 0;
  writes.length = 0;
  uncaught.length = 0;
  job = '';
  localStorage.clear();
});
afterEach(() => {
  mo?.disconnect();
  mo = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  fake.ctl.core = null;
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('339차 진행 값 표(정적)', () => {
  it('해석 단계 값은 늘기만 하고 1 밑, 덮개를 여는 값(받기·최근 문서·여는 중·다시 읽기)은 첫 해석 단계 값 이하 — 단계마다 0부터 다시 쓰지 않음', () => {
    const stages = code('src/app/payload.ts').flatMap((l) => [...l.matchAll(/\bprogress\(([\d.]+), ([^)]+)\)/g)].map((m) => [Number(m[1]), m[2]!] as const));
    expect(stages, '해석 단계 표(payload.ts parseForView) — 바꾸면 .runtime/r339/progress-table.md와 ①을 다시').toEqual([
      [0.05, "'파일 확인 중'"],
      [0.15, "READING[check.kind ?? 'gcode']"],
      [0.7, "'공구 경로 만드는 중'"],
      [0.95, "'화면으로 보내는 중'"],
    ]);
    const app = code('src/app/app.ts');
    const opens = app.flatMap((l) => [...l.matchAll(/this\.setBusy\('([^']+)', (-?[\d.]+)/g)].map((m) => [m[1]!, Number(m[2])] as const));
    expect(opens, '덮개를 여는 단계·값(app.ts) — 바꾸면 표와 ①을 다시').toEqual([
      ['최근 문서 읽는 중', 0.02],
      // 519차: 모름 꼴(-1)
      ['파일 받는 중', -1],
      ['여는 중', 0.02],
      ['다시 읽는 중', 0.05],
    ]);
    const calls = {
      forward: app.filter((l) => /this\.setBusy\(stage, f, /.test(l)).length,
      hide: app.filter((l) => /this\.setBusy\(null\)/.test(l)).length,
      all: app.filter((l) => /this\.setBusy\(/.test(l) && !/private setBusy\(/.test(l)).length,
    };
    expect(calls, 'setBusy 부르는 자리(해석 진행 넘김 2·걷기 9·여는 넷 — 리드 셈 16줄은 정의 줄 포함)').toEqual({ forward: 2, hide: 9, all: 15 });
    const bad: string[] = [];
    stages.forEach(([f], i) => {
      if (!(f > 0 && f < 1)) bad.push(`해석 단계 ${i}: 값 ${f}가 0과 1 사이가 아님(끝 1은 거둠이 — 표의 ②)`);
      if (i && f <= stages[i - 1]![0]) bad.push(`해석 단계 ${i}: ${stages[i - 1]![0]} → ${f} 늘지 않음`);
    });
    for (const [s, f] of opens) if (f > stages[0]![0]) bad.push(`덮개를 여는 「${s}」 ${f} > 첫 해석 단계 ${stages[0]![0]} — 해석이 시작하면 막대가 뒤로 감`);
    verdict(bad);
  });
});

describe('339차 실제 앱 — 읽기 덮개(P1·P3~P6)', () => {
  it('파일 열기·주소 받기(크기 앎·모름)·최근 문서·여러 파일 한 작업(빠른 단계)·다시 읽기: ① 막대가 뒤로 가지 않음 ② 결과 뒤 곧바로 거두고 문서가 보임 ③ aria 값·% 글 0 ④ 단계 칸 쓰기 ⑤ 단계 글', async () => {
    fakeTime();
    const calls = holdFetch();
    const store = new RecentStore(memoryBackend());
    const app = makeApp(store);
    const bad: string[] = [];
    const ends: string[] = [];
    /** 결과 뒤: 곧바로(가짜 시계 20 ms 안) 거두고 그 문서가 보임 */
    const done = async (j: string, name: string, open: Promise<unknown>): Promise<void> => {
      const stall = await hideAfter();
      const r = await open;
      if (stall >= 20) bad.push(`② ${j}: 결과 뒤 덮개를 ${stall} ms 뒤에 거둠`);
      if (r === false) bad.push(`② ${j}: 열지 못함`);
      if (app.state().docName !== name || !q('.start').hidden) bad.push(`② ${j}: 거둔 뒤 문서 ${app.state().docName}(기대 ${name})·시작 화면 숨김 ${q('.start').hidden}`);
      ends.push(`${j} 끝 막대 ${looks.filter((l) => l.job === j && !l.hidden).at(-1)?.bar}%`);
      await step(1000);
    };

    // P1 파일 열기(첫 문서 — 코어·측정·정보 조각은 받아 둠)
    job = 'P1 파일 열기';
    const p1 = app.openBuffer('a.nc', bytes(PROG_A));
    look(app, job, '연 바로 뒤', '여는 중');
    if (!(await driveParse(app, 'a.nc'))) bad.push(`${job}: 해석 요청 없음`);
    await done(job, 'a.nc', p1);

    // P3 주소 받기 — 크기 앎(Content-Length)·모름
    for (const [known, name] of [[true, 'u.nc'], [false, 'v.nc']] as const) {
      job = `P3 주소 받기(크기 ${known ? '앎' : '모름'})`;
      const p = app.openUrl(`files/${name}`);
      await step(1000);
      look(app, job, '받는 중 1초', '파일 받는 중');
      await step(4000);
      look(app, job, '받는 중 5초', '파일 받는 중');
      calls.at(-1)!.ok(PROG_B, known);
      if (!(await driveParse(app, name))) bad.push(`${job}: 해석 요청 없음`);
      await done(job, name, p);
    }

    // P4 최근 문서(이 브라우저 저장소 읽기 → 여는 중)
    job = 'P4 최근 문서';
    expect(await store.add('r.nc', bytes(PROG_A))).toBe(true);
    const [e] = await store.list();
    const p4 = app.openRecent(e!);
    look(app, job, '연 바로 뒤', '최근 문서 읽는 중');
    if (!(await driveParse(app, 'r.nc'))) bad.push(`${job}: 해석 요청 없음`);
    await done(job, 'r.nc', p4);

    // P5 여러 파일 한 작업 — 단계 넷이 30 ms 사이로(작은 파일): 단계 칸은 1초에 한 번, 1초 뒤에는 지금 단계
    job = 'P5 여러 파일(빠른 단계)';
    const p5 = app.openFiles([file('c.nc', PROG_A), file('d.nc', PROG_B)]);
    if (!(await driveParse(app, 'c.nc', 30))) bad.push(`${job}: 해석 요청 없음`);
    await done(job, 'c.nc', p5);

    // P6 다시 읽기(단위 바꿈)
    job = 'P6 다시 읽기';
    const p6 = app.reparse({ units: 'inch' });
    look(app, job, '연 바로 뒤', '다시 읽는 중');
    if (!(await driveParse(app, 'c.nc'))) bad.push(`${job}: 해석 요청 없음`);
    await done(job, 'c.nc', p6);
    if (!document.body.textContent?.includes('다시 읽었습니다.')) bad.push(`${job}: 「다시 읽었습니다」 알림 없음`);

    await step(100);
    bad.push(...lookVerdict(), ...writeVerdict(), ...uncaught);
    verdict(bad);
    // 표(progress-table.md ②)와 같은 끝 값 — 해석 마지막 단계(95%)에서 거둠(100%를 거치지 않음: 거두는 차례에 새 문서가 보임)
    expect(ends).toEqual([
      'P1 파일 열기 끝 막대 95%',
      'P3 주소 받기(크기 앎) 끝 막대 95%',
      'P3 주소 받기(크기 모름) 끝 막대 95%',
      'P4 최근 문서 끝 막대 95%',
      'P5 여러 파일(빠른 단계) 끝 막대 95%',
      'P6 다시 읽기 끝 막대 95%',
    ]);
    // 받는 동안 막대(크기를 알아도 모르는 것과 같이 — 받기 진행은 보이지 않음, 표의 판단 거리)
    expect(looks.filter((l) => l.job.startsWith('P3') && l.stage === '파일 받는 중').map((l) => `${l.job} ${l.at} ${l.unknown ? '모름' : `${l.bar}%`}`)).toEqual([
      'P3 주소 받기(크기 앎) 받는 중 1초 모름',
      'P3 주소 받기(크기 앎) 받는 중 5초 모름',
      'P3 주소 받기(크기 모름) 받는 중 1초 모름',
      'P3 주소 받기(크기 모름) 받는 중 5초 모름',
    ]);
  });
});

describe('339차 실제 앱 — 첫 문서 3D 보기 준비(P2): 해석 끝(95%) 뒤 머묾(가짜 시계)', () => {
  it('코어를 쥔 동안은 모름 꼴(519차)·「화면으로 보내는 중」 그대로, 풀면 곧바로 거둠 · 측정 조각이 오지 않으면 3초(MEASURE_WAIT_MS) 뒤 거둠', async () => {
    fakeTime();
    const bad: string[] = [];
    // (가) 코어 받기를 5초 쥠
    let release = (): void => {};
    fake.ctl.core = new Promise((r) => (release = () => r(fake.ctl.real!())));
    let app = makeApp();
    job = 'P2 코어 5초';
    const pa = app.openBuffer('s.nc', bytes(PROG_A));
    if (!(await driveParse(app, 's.nc'))) bad.push(`${job}: 해석 요청 없음`);
    const t0 = performance.now();
    await step(5000);
    // 519차: 코어를 받는 동안은 모름 꼴(전에는 95%에 멈춤)
    if (!look(app, job, '결과 뒤 5초(코어 기다림)', '화면으로 보내는 중').unknown) bad.push(`② ${job}: 코어를 기다리는 동안 막대가 값에 멈춤(모름 꼴이어야 — 519차)`);
    release();
    const before = performance.now() - t0;
    const held = before + (await hideAfter());
    if (!(await pa)) bad.push(`${job}: 열지 못함`);
    bad.push(...lookVerdict(), ...writeVerdict());

    // (나) 측정 도구 조각이 오지 않음(코어는 받아 둠) — 3초 기다린 뒤 연다
    looks.length = 0;
    writes.length = 0;
    fake.ctl.core = null;
    vi.spyOn(NcViewerApp.prototype as unknown as { ensureMeasureTools(): Promise<void> }, 'ensureMeasureTools').mockReturnValue(new Promise<void>(() => {}));
    app = makeApp();
    job = 'P2 측정 조각 없음';
    const pb = app.openBuffer('m.nc', bytes(PROG_A));
    if (!(await driveParse(app, 'm.nc'))) bad.push(`${job}: 해석 요청 없음`);
    const waited = await hideAfter();
    if (!(await pb)) bad.push(`${job}: 열지 못함`);
    bad.push(...lookVerdict(), ...writeVerdict(), ...uncaught);
    verdict(bad);
    // 표(② 머묾 길이): 코어를 쥔 시간 그대로·측정 조각 기다림 한도 3초(5 ms 걸음으로 잼)
    expect([held >= 5000 && held < 5010, waited >= 3000 && waited < 3010], `머묾 코어 ${held} ms · 측정 조각 ${waited} ms`).toEqual([true, true]);
  });
});

describe('339차 실제 앱 — 깎기 계산(P9)', () => {
  it('① 같은 목표 안에서 칩 %가 뒤로 가지 않음(재생 자리를 앞 계산 자리 뒤로 옮긴 새 목표의 첫 값 포함) ② 닿으면 칩을 걷고 「깎았습니다」 ③ aria 값 0 ④ 알림 영역은 처음·끝 한 번씩 ⑤ 알림 글', async () => {
    fakeTime();
    const app = makeApp();
    const bad: string[] = [];
    job = 'P9 문서';
    const p = app.openBuffer('s.nc', bytes(SAMPLE));
    if (!(await driveParse(app, 's.nc'))) bad.push('문서 해석 요청 없음');
    await hideAfter();
    expect(await p).toBe(true);
    looks.length = 0;
    writes.length = 0;
    job = 'P9 깎기';
    watch();
    const on = app.setSim(true);
    if (!(await until(() => simWorkers().length > 0))) bad.push('깎기 워커가 서지 않음');
    await on;
    const w = simWorkers().at(-1)!;
    const init = w.posted.find((m) => m.type === 'init')!;
    const gen = init.gen!;
    const t1 = init.target!;
    const n = t1.move;
    const update = (at: Pos, target: Pos, reached: boolean): void =>
      w.onmessage?.({ data: { type: 'update', gen, at, target, reached, tiles: [], events: [], stats: { computeMs: 1, meshMs: 1, work: 0, checkpoints: 0, checkpointBytes: 0, rewinds: 0 } } });
    const chip = (): number | null => {
      const m = /(\d+)%/.exec(document.querySelector('.sim-chip')?.textContent ?? '');
      return m ? Number(m[1]) : null;
    };
    const segs: { what: string; pct: (number | null)[] }[] = [{ what: `목표 끝(이동 ${n})`, pct: [chip()] }];
    for (const f of [0.2, 0.5, 0.8]) {
      update({ move: Math.floor(n * f), frac: 0 }, t1, false);
      await step(300);
      segs[0]!.pct.push(chip());
    }
    // 재생 자리를 앞 계산 자리(80%) 뒤로 — 워커는 저장점(25%)으로 되감아 새 목표까지 다시 깎는다(engine rewind)
    app.seekMove(Math.floor(n / 2));
    const t2 = w.posted.at(-1)!.target!;
    if (w.posted.at(-1)!.type !== 'target' || !(t2.move < Math.floor(n * 0.8))) bad.push(`뒤로 감기 목표가 가지 않음(${JSON.stringify(w.posted.at(-1))})`);
    segs.push({ what: `뒤로 감기 목표(이동 ${t2.move})`, pct: [chip()] });
    update({ move: Math.floor(n / 4), frac: 0 }, t2, false);
    await step(300);
    segs[1]!.pct.push(chip());
    update(t2, t2, true);
    await step(300);
    // ① 목표마다 칩 %가 늘기만(목표가 바뀌면 새 몫 — 재생 따라가기·뒤로 감기)
    for (const s of segs) {
      if (s.pct.some((v) => v === null)) bad.push(`② ${s.what}: 계산 중인데 칩 없음 [${s.pct.join(', ')}]`);
      for (let i = 1; i < s.pct.length; i++) if ((s.pct[i] ?? 0) < (s.pct[i - 1] ?? 0)) bad.push(`① ${s.what}: 칩 ${s.pct[i - 1]}% → ${s.pct[i]}% 뒤로 [${s.pct.join(', ')}]`);
    }
    // ② 닿으면 칩을 걷고 계산 중이 아님
    if (document.querySelector('.sim-chip')) bad.push('② 닿은 뒤 칩이 남음');
    if (app.state().sim?.computing !== false) bad.push(`② 닿은 뒤 계산 중 ${String(app.state().sim?.computing)}`);
    // ③ 크기 앎(이동 수) — aria 값은 두지 않음(칩은 aria-hidden, 알림은 글)
    const vn = document.querySelectorAll('.sim-chip [aria-valuenow], .sim-live [aria-valuenow], [role="progressbar"]').length;
    if (vn) bad.push(`③ 깎기 aria 값 ${vn}곳`);
    // ④⑤ 알림 영역: 처음(첫 결과 — 「소재 계산 중 N%」)·끝(「…깎았습니다」) 한 번씩
    const said = writes.filter((x) => x.where.split(' ').includes('sim-live') && x.kind === 'text' && x.text !== '').map((x) => x.text);
    if (said.length !== 2 || !/^소재 계산 중 \d+%$/.test(said[0] ?? '') || !said[1]?.includes('깎았습니다')) bad.push(`④⑤ 깎기 알림 영역 글 ${said.length}번: ${said.join(' / ')}`);
    bad.push(...writeVerdict(), ...uncaught);
    verdict(bad);
    // 표(P9 ①): 칩 % = 결과 자리 ÷ 목표(99 한도) — 뒤로 감기 목표의 첫 값은 옛 자리(새 목표 너머)가 아니라 0
    const pct = (at: number, goal: number): number => Math.min(99, Math.floor((at / goal) * 100));
    expect(segs.map((s) => s.pct)).toEqual([
      [0, ...[0.2, 0.5, 0.8].map((f) => pct(Math.floor(n * f), n))],
      [0, pct(Math.floor(n / 4), t2.move + t2.frac)],
    ]);
  });
});
