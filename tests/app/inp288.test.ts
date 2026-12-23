// @vitest-environment jsdom
/**
 * 288차: 긴 동기 일이 입력을 막는 자리 견딤(INP — 큰 파일). 해석·깎기 계산은 워커에서 돌지만 메인 스레드에 남는 일(결과 받기·장면 넘기기·코드 목록 다시 그리기·
 * 찾기 칸·재생 막대 끌기·공구 표·정보 탭·깎기 켜기·공구 바꿈)이 입력 하나마다 줄 수에 비례하면 큰 파일(수십만 줄)에서 그 사이 누른 것이 늦게 반응한다.
 * 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통, 287차 꼴)으로 시간 문턱이 아니라 일의 수 — 줄 글 읽기(text.ts sourceLine 부름 수)·
 * 찾기 훑기 수·장면 넘기기 수 — 를 단언해 러너 빠르기에 흔들리지 않게 한다(어긴 것 목록 전체를 메시지로).
 * 큰 파일(10만·50만 줄)에서 입력마다 잰 시간은 INP288_MEASURE=1일 때만 돈다(저부하 — 꼴마다 한 번, CI는 건너뜀; 표는 .runtime/r288/progress.md).
 * (B) main 배포 워크플로가 시험을 PR CI와 같은 조각으로 나눠 돌고, 올리기가 빌드·시험 뒤에 같은 열쇠의 빌드로만 오는지 정적 글로 본다.
 * 깎기 탭 시계는 useSimTimers(18번), 전역 가짜·감시·듣개는 파일 끝에 되돌린다(19번).
 */
import { readdirSync, readFileSync } from 'node:fs';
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
    scenes = 0;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setScene(): void {
      this.scenes++;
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

/** 줄 글 읽기 수(코드 목록·찾기 칸·깎기 공구 힌트가 부르는 text.ts sourceLine — 줄 수에 비례하는 일을 센다) */
const work = vi.hoisted(() => ({ lines: 0 }));

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('../../src/text', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/text')>();
  return {
    ...m,
    sourceLine: (...a: Parameters<typeof m.sourceLine>): string => {
      work.lines++;
      return m.sourceLine(...a);
    },
  };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const MEASURE = !!process.env.INP288_MEASURE;

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(287차 꼴), 깎기 요청은 받기만 ─────────────────────────
/** 재기: 워커 몸통 시간·결과 복제 어림(직렬화+풀기 — 브라우저는 이전 버퍼 밖 묶음을 메인에서 푼다)·깎기 요청 복제 어림(ms) */
const timing = { worker: 0, clone: 0, simClone: 0 };
const parseScope = {
  onmessage: null as ((ev: { data: unknown }) => void) | null,
  onmessageerror: null as unknown,
  to: null as FakeWorker | null,
  postMessage(msg: unknown, transfer: Transferable[] = []): void {
    const w = this.to;
    if (!w || w.terminated) return;
    if (MEASURE && (msg as { type?: string }).type === 'done') {
      const t = performance.now();
      try {
        msg = structuredClone(msg, { transfer });
      } catch {
        /* 복제가 막히면 그대로(어림 0) */
      }
      timing.clone += performance.now() - t;
    }
    w.onmessage?.({ data: msg });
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
    if (this.opts.name !== 'opencad-nc-parse') {
      if (MEASURE) {
        const t = performance.now();
        structuredClone(msg);
        timing.simClone += performance.now() - t;
      }
      return;
    }
    setTimeout(() => {
      if (this.terminated) return;
      parseScope.to = this;
      const t = performance.now();
      try {
        parseScope.onmessage!({ data: msg });
      } catch (e) {
        this.onerror?.(new ErrorEvent('error', { message: `Uncaught ${(e as Error).name}: ${(e as Error).message}`, cancelable: true }));
      } finally {
        parseScope.to = null;
        timing.worker += performance.now() - t;
      }
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}

// ───────────────────────── 앱·관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

interface PanelPeek {
  findScan(): Int32Array;
}
interface SimRow {
  number: number;
  tool: { diameter: number };
}
interface SimPeek {
  rows: SimRow[];
  setTool(r: SimRow, patch: object): void;
}
interface AppPeek {
  panel: PanelPeek;
  sim: SimPeek | null;
  doc: { nc: { source: { lineCount: number } } } | null;
}
const peek = (app: NcViewerApp): AppPeek => app as unknown as AppPeek;
const proto = NcViewerApp.prototype as unknown as { setDoc: (d: unknown) => void };

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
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
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;

/**
 * 큰 합성 G-code: 줄 lines개 안팎, 공구 tools개(공구 줄은 이동을 만들지 않는다 — 공구 탭의 첫 이동 줄 찾기가 앞에서부터 훑는 꼴), 50줄마다 원호(R — 현 0.25).
 * 287차 앞 큰 파일 시험(broken-files241 ONE_LINE·stale-doc246 LIMIT)처럼 글로 만든다
 */
function bigNc(lines: number, tools = 20): string {
  const out: string[] = ['%', 'O1000', 'G21 G90 G17 G54'];
  const per = Math.max(8, Math.floor((lines - 4) / tools));
  for (let t = 1; t <= tools && out.length < lines - 1; t++) {
    out.push(`T${t} M6`, `S${6000 + t * 100} M3`, 'G0 X0 Y0 Z5');
    for (let i = 0; i < per - 3 && out.length < lines - 1; i++) {
      const x = ((i % 400) * 0.25).toFixed(3);
      const y = ((((i / 400) | 0) % 400) * 0.25).toFixed(3);
      out.push(i % 50 === 49 ? `G2 X${x} Y${y} R5 F900` : `G1 X${x} Y${y} Z-1 F1200`);
    }
  }
  out.push('M30');
  return `${out.join('\n')}\n`;
}

async function openBig(app: NcViewerApp, lines: number, ms = 10_000): Promise<boolean> {
  const ok = (await within(window.opencadApp!.open(`big-${lines}.nc`, bigNc(lines)), ms)) === true;
  return ok && (await until(() => idle(app), ms));
}
function codeTab(): void {
  window.opencadApp!.togglePanel(true);
  window.opencadApp!.setPanelTab('code');
}
const lineCount = (app: NcViewerApp): number => peek(app).doc?.nc.source.lineCount ?? 0;
const findInput = (): HTMLInputElement => document.querySelector<HTMLInputElement>('input[aria-label="코드에서 찾기"]')!;
const findCount = (): string => document.querySelector('.find-count')?.textContent ?? '';
const typeFind = (v: string): void => {
  const i = findInput();
  i.value = v;
  i.dispatchEvent(new Event('input', { bubbles: true }));
};
const enterFind = (): void => void findInput().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
const codeRows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.code-list .vlist-row')];
const playRange = (): HTMLInputElement => [...document.querySelectorAll<HTMLInputElement>('input[aria-label="재생 위치"]')].find((r) => !r.closest('.play-strip'))!;
const toolRows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('table.tools tr.clickable')];
const clickRow = (el: HTMLElement): void => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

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
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  // 파일 끝: 듣개를 되돌리고 저장소를 비운다(ci-guard 19번)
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
  localStorage.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

/** 일의 수 시험의 파일 크기 — 줄 수에 비례하는 일이면 입력마다 이만큼 읽는다(보이는 줄 몫은 수십) */
const N = 6000;
/** 입력 하나가 읽어도 되는 줄 글 수: jsdom 목록 창(300px ÷ 18px + 앞뒤 8줄 — 약 33줄)을 몇 번 다시 그리는 몫. N의 1/15 */
const LIMIT = 400;

/** 찾기 훑기 수 — 패널 findScan(미룬 시계·Enter가 부르는 같은 함수)을 그 패널에서만 감싸 센다(restore가 감싼 것을 지워 프로토타입으로) */
function countScans(app: NcViewerApp): { n: number; restore: () => void } {
  const panel = peek(app).panel;
  const orig = panel.findScan;
  const box = { n: 0, restore: (): void => void delete (panel as { findScan?: unknown }).findScan };
  panel.findScan = function (this: PanelPeek): Int32Array {
    box.n++;
    return orig.call(this);
  };
  return box;
}

/** 옛 셈(287차까지의 findScan — 줄마다 글로 풀어 대문자 포함·N 번호 정규식) — 빠른 길이 찾은 줄을 바꾸지 않는지(마) 견줄 답 */
function oldFind(lines: string[], typed: string): number[] {
  const q0 = typed.trim();
  const nf = q0.normalize('NFKC');
  const q = /^(:\s*|N0*)\d+$/i.test(nf) ? nf : q0;
  if (!q || /^:\s*\d+$/.test(q)) return [];
  const nm = /^N0*(\d+)$/i.exec(q);
  const re = nm ? new RegExp(`^\\s*(?:/\\d?\\s*)?N0*${nm[1]}(?!\\d)`, 'i') : null;
  const needle = q.toUpperCase();
  return lines.flatMap((t, i) => ((re ? re.test(t) : t.toUpperCase().includes(needle)) ? [i] : []));
}
/** 대문자로 바꾸면 ASCII 글자가 되는 비ASCII 꼴(ſ → S·ı → I·ﬁ → FI·ß → SS)·한글 주석·N 번호 꼴 — 큰 합성 파일 사이에 끼운다 */
const SPECIAL = ['(ſpindle warm)', '(TOOL ıd 3)', '(ﬁnish pass)', '(Maße prüfen)', '(황삭 공구 T5)', 'N0100 G1 X1 Y2', 'n100 G0 Z5', '/N100 G1 X3', '/2 N100 G1 X3', 'N1000 G1 X4', '  N100 G1 X5'];
function mixedNc(lines: number): string[] {
  const out = bigNc(lines, 6).split('\n');
  SPECIAL.forEach((s, k) => out.splice(100 + k * 400, 0, s));
  return out;
}
/** windows-1252 파일(ß = 0xDF·ü = 0xFC — UTF-8로 맞지 않아 앱이 1252로 읽는다) */
const LATIN = ['G21 G90', '(MAßE PRüFEN)', 'G0 X0 Y0 Z5', 'G1 X10 Y0 Z-1 F100', '(spülen)', 'M30', ''];

describe('(가)(라)(마) 찾기 칸 — 글자마다 훑지 않고, 같은 글로 두 번 훑지 않으며, 훑기는 ASCII 줄을 글로 풀지 않는다(찾은 줄은 같다)', () => {
  it('글자 셋에 훑기 0 → 멈추면 한 번 · 멈추기 전 Enter도 한 번(미룬 시계가 같은 글로 다시 훑어 셈 글 「k/N」을 「N개」로 덮지 않음)', async () => {
    const app = makeApp();
    expect(await openBig(app, N, 15_000)).toBe(true);
    codeTab();
    const bad: string[] = [];
    const scans = countScans(app);
    try {
      for (const v of ['G', 'G2', 'G2 ']) typeFind(v);
      if (scans.n) bad.push(`글자 셋에 훑기 ${scans.n}번(0이어야 — 멈추면 센다)`);
      if (!(await until(() => /개|없음/.test(findCount())))) bad.push(`멈춘 뒤 셈 글이 오지 않음(「${findCount()}」)`);
      if (scans.n !== 1) bad.push(`멈춘 뒤 훑기 ${scans.n}번(한 번이어야)`);
      // 멈추기 전에 Enter(찾기 칸 미룸 250 ms 안) — 그 자리에서 한 번 훑고 첫 찾은 줄로 간다
      scans.n = 0;
      typeFind('G2 X');
      enterFind();
      const shown = findCount();
      if (!/^1\/[\d,]+$/.test(shown)) bad.push(`Enter 뒤 셈 글 「${shown}」(「1/N」이어야)`);
      // 미룬 시계가 울릴 때(250 ms)를 넘겨 — 다시 훑지 않음을 보려면 그 뒤까지 기다려야 한다(시간으로 — 13번)
      await sleep(400);
      if (scans.n !== 1) bad.push(`멈추기 전 Enter 뒤 훑기 ${scans.n}번(한 번이어야 — 미룬 시계가 같은 글로 다시 훑음)`);
      if (findCount() !== shown) bad.push(`셈 글 「${shown}」 → 「${findCount()}」(Enter가 간 차례 글이 남아야)`);
      // 다음 Enter는 찾은 줄을 다시 쓴다(훑기 0)
      scans.n = 0;
      enterFind();
      if (scans.n) bad.push(`둘째 Enter에 훑기 ${scans.n}번(찾은 줄을 다시 써야)`);
      if (!/^2\/[\d,]+$/.test(findCount())) bad.push(`둘째 Enter 셈 글 「${findCount()}」`);
    } finally {
      scans.restore();
    }
    bad.push(...uncaught);
    expect(bad).toEqual([]);
  });

  it(`훑기 한 번의 줄 글 읽기 ≤ 비ASCII 줄 + ${LIMIT}(ASCII 글 찾기·N 번호) — 찾은 줄은 옛 셈과 같다(ſ·ı·ﬁ·ß·한글·windows-1252·줄로 가기)`, async () => {
    const app = makeApp();
    const lines = mixedNc(N);
    expect((await within(window.opencadApp!.open('mixed.nc', lines.join('\n')), 15_000)) === true && (await until(() => idle(app), 15_000))).toBe(true);
    codeTab();
    const bad: string[] = [];
    const panel = peek(app).panel;
    const wide = lines.filter((t) => /[^\0-\x7f]/.test(t)).length;
    const check = (name: string, src: string[], q: string, ascii: boolean): void => {
      findInput().value = q;
      const w0 = work.lines;
      const got = [...panel.findScan()];
      const reads = work.lines - w0;
      const want = oldFind(src, q);
      if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${name} 「${q}」 찾은 줄 [${got.slice(0, 8)}…${got.length}] ≠ 옛 셈 [${want.slice(0, 8)}…${want.length}]`);
      if (ascii && reads > wide + LIMIT) bad.push(`${name} 「${q}」 줄 글 읽기 ${reads}(줄 ${src.length} — ASCII 줄은 바이트로 견줘야)`);
    };
    for (const q of ['SP', 'id', 'FI', 'SS', 'T5', 'G2 X', 'x1', 'z-1 f1200', 'N100', 'N0100', 'n1000', ':12']) check('UTF-8', lines, q, true);
    check('UTF-8', lines, '황삭', false);
    // windows-1252: 바이트 그대로 연다(앱이 1252로 읽는다)
    const bytes = Uint8Array.from([...LATIN.join('\n')].map((c) => c.charCodeAt(0)));
    expect((await within(window.opencadApp!.open('latin.nc', bytes), 15_000)) === true && (await until(() => idle(app), 15_000))).toBe(true);
    codeTab();
    const latin = new TextDecoder('windows-1252').decode(bytes).split('\n');
    for (const q of ['SS', 'MASSE', 'PR', 'SP']) check('windows-1252', latin, q, true);
    bad.push(...uncaught);
    expect(bad).toEqual([]);
  });
});

describe('(가) 입력 하나가 줄 수에 비례하는 일을 하지 않는다', () => {
  it(`줄 누름·↑↓ 걸음·한 이동 걷기·재생 막대 끌기 20번·패널 탭 바꿈·공구 탭 줄 누름 — 입력마다 줄 글 읽기 ≤ ${LIMIT}(줄 ${N})`, async () => {
    const app = makeApp();
    expect(await openBig(app, N, 15_000)).toBe(true);
    codeTab();
    const bad: string[] = [];
    const seen: string[] = [];
    const step = (name: string, run: () => void): void => {
      const w0 = work.lines;
      run();
      const d = work.lines - w0;
      seen.push(`${name} ${d}`);
      if (d > LIMIT) bad.push(`${name}: 줄 글 읽기 ${d}(줄 ${lineCount(app)})`);
    };
    step('코드 줄 누름', () => clickRow(codeRows()[5]!));
    step('↓ 줄 옮기기', () => app.stepLine(1));
    step('↑ 줄 옮기기', () => app.stepLine(-1));
    step('다음 이동(→)', () => window.opencadApp!.stepMove(1));
    for (let i = 1; i <= 20; i++)
      step(`재생 막대 끌기 ${i}`, () => {
        const r = playRange();
        r.value = String(i * 47);
        r.dispatchEvent(new Event('input', { bubbles: true }));
      });
    step('정보 탭으로', () => window.opencadApp!.setPanelTab('info'));
    step('코드 탭으로', () => window.opencadApp!.setPanelTab('code'));
    step('공구 탭으로', () => window.opencadApp!.setPanelTab('tools'));
    const tr = toolRows();
    if (tr.length < 2) bad.push(`공구 표 줄 ${tr.length}`);
    else step('공구 표 줄 누름', () => clickRow(toolRows()[1]!));
    bad.push(...uncaught);
    expect(bad, seen.join(' · ')).toEqual([]);
  });

  it('(나) 파일을 연 직후 — 결과를 받은 뒤(setDoc) 줄 글 읽기는 보이는 줄 몫, 장면 넘기기 한 번', async () => {
    const app = makeApp();
    window.opencadApp!.togglePanel(true);
    const was = proto.setDoc;
    const calls: number[] = [];
    proto.setDoc = function (this: unknown, d: unknown): void {
      const w0 = work.lines;
      was.call(this, d);
      calls.push(work.lines - w0);
    };
    try {
      expect(await openBig(app, N, 15_000)).toBe(true);
    } finally {
      proto.setDoc = was;
    }
    const bad: string[] = [];
    if (calls.length !== 1 || calls[0]! > LIMIT) bad.push(`setDoc ${calls.length}번 · 줄 글 읽기 ${calls.join(',')}(≤ ${LIMIT})`);
    const scenes = (window.opencadApp!.viewer as unknown as { scenes: number }).scenes;
    if (scenes !== 1) bad.push(`장면 넘기기 ${scenes}번(한 번이어야)`);
    bad.push(...uncaught);
    expect(bad).toEqual([]);
  });
});

// ───────────────────────── (B) main 배포 시험을 조각 작업으로 ─────────────────────────
/**
 * 워크플로의 jobs: 아래 작업마다 글(두 칸 들여 쓴 작업 이름 줄부터 다음 작업 앞까지 — 주석 줄은 뺀다: 다음 작업 머리 주석이 앞 작업 몫으로 들고, 까닭 글에
 * 「npm test」·「vite build」 같은 낱말이 있어 단계로 잘못 셌다(288차 끝 묶음 첫 번))
 */
function jobsOf(y: string): Record<string, string> {
  const body = y.slice(y.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '');
  const ms = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  const out: Record<string, string> = {};
  ms.forEach((m, k) => (out[m[1]!] = body.slice(m.index!, ms[k + 1]?.index ?? body.length)));
  return out;
}
const shardList = (job: string): string => /shard: \[([\d, ]+)\]/.exec(job)?.[1] ?? '';
const vitestLine = (job: string): string => /run: (npx vitest run --shard=\$\{\{ matrix\.shard \}\}\/\d+)/.exec(job)?.[1] ?? '';

describe('(B) main 배포 — 시험은 PR CI와 같은 조각, 올리기는 빌드·시험 뒤 같은 열쇠의 빌드로', () => {
  it('deploy.yml: build ∥ test(조각 명령·수·순서기 그대로) → deploy(needs [build, test], fail-on-cache-miss) · build·test 권한 읽기만 · baseline-reports는 기다리지 않음', () => {
    const dep = read('.github/workflows/deploy.yml');
    const ci = read('.github/workflows/ci.yml');
    const j = jobsOf(dep);
    const c = jobsOf(ci);
    const bad: string[] = [];
    for (const k of ['build', 'test', 'deploy', 'baseline-reports']) if (!j[k]) bad.push(`작업 ${k} 없음(있는 것: ${Object.keys(j).join(', ')})`);
    const build = j.build ?? '';
    const test = j.test ?? '';
    const deploy = j.deploy ?? '';
    // 덮는 시험: PR CI 조각과 같은 명령·같은 조각 목록(순서기·무게표는 vite 설정이 둘 다 쓴다)
    if (!shardList(test) || shardList(test) !== shardList(c.test ?? '')) bad.push(`조각 목록 deploy [${shardList(test)}] · ci [${shardList(c.test ?? '')}]`);
    if (!vitestLine(test) || vitestLine(test) !== vitestLine(c.test ?? '')) bad.push(`시험 명령 deploy 「${vitestLine(test)}」 · ci 「${vitestLine(c.test ?? '')}」`);
    if (vitestLine(test) && !vitestLine(test).endsWith(`/${shardList(test).split(',').length}`)) bad.push(`조각 수와 --shard 분모가 다름: ${vitestLine(test)}`);
    // 한 러너 전체 시험이 남지 않음: 주석 줄을 뺀 글의 줄마다(`run: |` 여러 줄 안도) npm test·npm run test(test:seo처럼 뒤붙은 이름은 아님)·vitest가
    // --shard 없이 있으면(이름 줄은 뺌). 288차 끝 묶음 첫 번 뒤 — 그 전 판은 `run: npm test` 한 줄 꼴만 봐 여러 줄 run·조각 없는 vitest를 놓쳤다
    const fullRuns = (y: string): string[] =>
      y
        .replace(/^\s*#.*\n/gm, '')
        .split('\n')
        .filter((l) => /\bnpm (?:test|t|run test)(?![\w:-])|\bvitest\b/.test(l) && !/--shard=/.test(l) && !/^\s*-?\s*name:/.test(l))
        .map((l) => l.trim());
    if (fullRuns(dep).length) bad.push(`한 러너 전체 시험(npm test·조각 없는 vitest)이 남음: ${fullRuns(dep).join(' | ')}`);
    const probe = '  # 전체 시험(npm test)\n      - run: |\n          npm ci\n          npm test\n      - run: npx vitest run\n      - run: npm run test:seo\n      - run: npx vitest run --shard=${{ matrix.shard }}/5\n';
    if (fullRuns(probe).join(' | ') !== 'npm test | - run: npx vitest run') bad.push(`판별이 여러 줄 run·조각 없는 vitest를 놓침: [${fullRuns(probe).join(' | ')}]`);
    if (!/lscpu/.test(test) || !/timeout-minutes: \d+/.test(test)) bad.push('시험 조각 작업에 러너 정보 줄·timeout-minutes가 있어야(272차)');
    // ci.yml 조각 1의 main 쪽 줄(형 검사·test:seo·빌드) 뜻은 build 작업이 맡는다(npm run build = tsc --noEmit · vite build · 두 검사)
    if (!/run: npm run build\b/.test(build) || !/run: npm run test:seo\b/.test(build)) bad.push('build 작업에 npm run build·npm run test:seo가 있어야');
    // 기준 빌드 캐시: 휴대폰 검사가 받는 그 열쇠로 남기고, 올리기가 같은 열쇠로 받는다(없으면 실패 — 올리지 않음)
    const key = 'key: mobile-baseline-${{ github.sha }}';
    if (!/actions\/cache\/save@/.test(build) || !build.includes(key) || !/path: dist\b/.test(build)) bad.push('build 작업이 dist를 mobile-baseline-<커밋> 열쇠로 남겨야');
    if (!/actions\/cache\/restore@/.test(deploy) || !deploy.includes(key) || !/fail-on-cache-miss: true/.test(deploy)) bad.push('deploy 작업이 같은 열쇠로 받고 fail-on-cache-miss: true여야');
    if (/npm (?:ci|run build)|vite build/.test(deploy)) bad.push('deploy 작업이 다시 빌드함(build 작업의 dist를 올려야)');
    if (deploy.indexOf('fail-on-cache-miss') > deploy.indexOf('actions-gh-pages')) bad.push('올리기가 빌드 받기보다 앞');
    // 올리기는 빌드·시험 모두 통과 뒤에만, 권한은 build·test 읽기만(deploy만 쓰기 — 위 permissions), baseline-reports는 그대로 기다리지 않음
    if (!/needs: \[build, test\]/.test(deploy)) bad.push('deploy 작업이 needs: [build, test]여야');
    for (const [k, s] of [['build', build], ['test', test]] as const) if (!/permissions:\n\s+contents: read/.test(s)) bad.push(`${k} 작업 권한이 contents: read여야`);
    if (/permissions:/.test(deploy) || !/^permissions:\n {2}contents: write/m.test(dep)) bad.push('deploy 작업은 위 permissions(contents: write)를 써야');
    if (/needs:/.test(j['baseline-reports'] ?? '')) bad.push('baseline-reports가 다른 작업을 기다림(276차 — needs 없음)');
    if (!/^concurrency:\n {2}group: pages\n {2}cancel-in-progress: true/m.test(dep)) bad.push('concurrency가 바뀜');
    expect(bad).toEqual([]);
  });

  // 296차(작업 시간 제한 감사): 작업 단위 timeout-minutes가 없으면 멈춘 작업(새지 않는 시계·워커 걸림·apt 걸림)이 기본 360분 동안 PR 검사·배포를 붙잡는다(ci test·deploy build·deploy가 없었다).
  // 값 = 최근 실행 가장 긴 작업 시간 × 3 이상(올림, 최소 10분 — 글꼴 apt 길이 있는 작업은 그 길(326초 — ci-guard 20번) × 3보다 넉넉히). 새 작업·새 워크플로는 값과 까닭을 이 표에 더한다
  it('296차: 세 워크플로의 작업마다 작업 단위 timeout-minutes가 있고 표와 같다(빠진 작업·표 밖 작업·값 바뀜을 모두 메시지로)', () => {
    const LIMITS: Record<string, Record<string, number>> = {
      // 326차: triage(실패·취소 조각 가르기 — 체크아웃·npm 없이 gh api 한 번, 실패한 실행에서만 돎)는 짧게 5분(최소 10분 꼴의 예외 — 멈춰도 러너 분을 덜 먹게)
      'ci.yml': { test: 10, triage: 5 },
      'deploy.yml': { build: 10, test: 15, deploy: 20, 'baseline-reports': 15 },
      'mobile-validation.yml': { 'validate-mobile': 20, 'browser-check': 15 },
    };
    const bad: string[] = [];
    const files = readdirSync(join(ROOT, '.github/workflows')).filter((n) => /\.ya?ml$/.test(n)).sort();
    if (JSON.stringify(files) !== JSON.stringify(Object.keys(LIMITS).sort())) bad.push(`워크플로 [${files.join(', ')}] — 표에 더한다`);
    for (const f of files) {
      const jobs = jobsOf(read(`.github/workflows/${f}`));
      for (const [name, body] of Object.entries(jobs)) {
        const m = /^ {4}timeout-minutes: (\d+)\s*$/m.exec(body);
        const want = LIMITS[f]?.[name];
        if (!m) bad.push(`${f} ${name}: 작업 단위 timeout-minutes 없음(기본 360분)`);
        else if (want === undefined) bad.push(`${f} ${name}: 표 밖 작업(${m[1]}분 — 값과 까닭을 표에)`);
        else if (Number(m[1]) !== want) bad.push(`${f} ${name}: ${m[1]}분(표 ${want})`);
      }
      for (const name of Object.keys(LIMITS[f] ?? {})) if (!jobs[name]) bad.push(`${f} ${name}: 표의 작업이 없음`);
    }
    expect(bad, `작업 시간 제한 어김 ${bad.length}`).toEqual([]);
  });
});

// ───────────────────────── 재기(INP288_MEASURE=1 — 큰 파일, 꼴마다 한 번) ─────────────────────────
describe.runIf(MEASURE)('재기 — 큰 파일에서 입력마다 메인 스레드 시간(ms)', () => {
  it.each([100_000, 500_000])('%i줄', async (n) => {
    const app = makeApp();
    window.opencadApp!.togglePanel(true);
    const rows: [string, number][] = [];
    const time = (name: string, run: () => void): void => {
      const t = performance.now();
      run();
      rows.push([name, performance.now() - t]);
    };
    const was = proto.setDoc;
    let setDocMs = 0;
    proto.setDoc = function (this: unknown, d: unknown): void {
      const t = performance.now();
      was.call(this, d);
      setDocMs += performance.now() - t;
    };
    timing.worker = timing.clone = timing.simClone = 0;
    const t0 = performance.now();
    let ok = false;
    try {
      ok = await openBig(app, n, 300_000);
    } finally {
      proto.setDoc = was;
    }
    rows.push(['열기 전체(워커 몸통 포함)', performance.now() - t0], ['워커 몸통(셈 밖)', timing.worker], ['결과 복제 어림', timing.clone], ['setDoc(결과 받은 뒤 메인)', setDocMs]);
    expect(ok).toBe(true);
    const lc = lineCount(app);
    time('코드 탭 그리기', () => window.opencadApp!.setPanelTab('code'));
    time('코드 줄 누름', () => clickRow(codeRows()[5]!));
    time('↓ 줄 옮기기', () => app.stepLine(1));
    time('다음 이동(→)', () => window.opencadApp!.stepMove(1));
    let dragMax = 0;
    for (let i = 1; i <= 10; i++) {
      const t = performance.now();
      const r = playRange();
      r.value = String(i * 97);
      r.dispatchEvent(new Event('input', { bubbles: true }));
      dragMax = Math.max(dragMax, performance.now() - t);
    }
    rows.push(['재생 막대 끌기(10번 가운데 가장 긴)', dragMax]);
    let typeMax = 0;
    for (const v of ['G', 'G2', 'G2 ']) {
      const t = performance.now();
      typeFind(v);
      typeMax = Math.max(typeMax, performance.now() - t);
    }
    rows.push(['찾기 글자(셋 가운데 가장 긴)', typeMax]);
    const panel = peek(app).panel;
    const scan = panel.findScan.bind(panel);
    let scanMs = 0;
    let scans = 0;
    panel.findScan = (): Int32Array => {
      const t = performance.now();
      const r = scan();
      scanMs += performance.now() - t;
      scans++;
      return r;
    };
    expect(await until(() => /개|없음/.test(findCount()), 60_000)).toBe(true);
    rows.push([`찾기 훑기(멈춘 뒤 — ${scans}번)`, scanMs]);
    time('Enter(찾은 줄 다시 씀)', enterFind);
    scanMs = scans = 0;
    typeFind('G2 X');
    time('Enter(멈추기 전 — 그 자리 훑기)', enterFind);
    await sleep(400);
    rows.push([`멈추기 전 Enter 뒤 훑기 합(${scans}번)`, scanMs]);
    time('정보 탭 그리기', () => window.opencadApp!.setPanelTab('info'));
    time('공구 탭 그리기', () => window.opencadApp!.setPanelTab('tools'));
    time('공구 표 줄 누름(마지막 공구)', () => clickRow(toolRows().at(-1)!));
    time('측정 켜기', () => app.toggleMeasure(true));
    time('측정 끄기', () => app.toggleMeasure(false));
    const t1 = performance.now();
    await window.opencadApp!.setSim(true);
    rows.push(['깎기 켜기(준비·요청 복제 어림 포함)', performance.now() - t1], ['  그 가운데 깎기 요청 복제 어림', timing.simClone]);
    const sim = peek(app).sim!;
    timing.simClone = 0;
    time('깎기 공구 지름 바꿈(공구 1)', () => sim.setTool(sim.rows[0]!, { diameter: sim.rows[0]!.tool.diameter + 1 }));
    rows.push(['  그 가운데 깎기 요청 복제 어림', timing.simClone]);
    time('깎기 켠 채 재생 자리(seek)', () => window.opencadApp!.seek(1));
    await window.opencadApp!.setSim(false);
    console.log(`[inp288] ${n}줄(lineCount ${lc}) uncaught ${uncaught.length}${uncaught.length ? ` — ${uncaught.join(' / ')}` : ''}\n${rows.map(([k, v]) => `  ${k}: ${v.toFixed(1)}`).join('\n')}`);
  }, 600_000);
});
