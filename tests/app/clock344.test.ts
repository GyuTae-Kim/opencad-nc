// @vitest-environment jsdom
/**
 * 344차 (A) 시간 재기 감사(벽시계 대 단조 시계) — 걸린 시간·남은 시간·제한·간격·두 번 누름 사이는 단조 시계(performance.now·rAF 시각·타이머 지연)로 재야
 * 사용자가 시계를 돌리거나 NTP가 맞추거나 잠자기에서 깨어 벽시계(Date)가 앞뒤로 뛰어도 음수 시간·끝나지 않는 기다림·곧바로 끝남이 없고,
 * 날짜·시각을 보이거나 저장하는 자리(최근 문서 시각·서비스 워커가 둔 공유 자리 열쇠)는 벽시계여야 한다. 표는 .runtime/r344/clock-table.md(C1~C18)와 같은 번호.
 * - 소스 글 표: src·tools/sw-source.mjs의 시계 읽기 줄 수(벽 Date.now()·new Date( / 단조 performance.now())가 파일마다 표와 같고, 두 시계를 한 줄에 둔 줄·
 *   벽시계 읽기를 빼는 줄은 표의 대체(payload.ts — performance 없을 때)뿐, 타이머 지연에 벽시계 0. 새 자리는 판정(재는 것·시계)과 함께 표에 더해야 통과한다.
 * - 실제 앱(jsdom — 뷰어 코어 가짜, 해석은 워커와 같은 길 parseForView): 해석 가운데 Date를 한 시간 뒤로 돌려도 읽은 시간은 음수·「—」가 아니고,
 *   최근 문서는 앞날 기록도 지금 시각 글(「미래」 글 0), 재생 자리는 Date를 한 시간 뒤로·두 시간 앞으로·두 시간 뒤로 뛰게 해도 프레임 시각 차이(100 ms)만큼씩,
 *   알림은 제 시간(4초)에만 닫히고(곧바로 닫힘·안 닫힘 0) 알림 칸 미룸(calm)은 1초 — 가짜 시계 setSystemTime은 Date만 옮긴다(performance·타이머 그대로 — 250차 첫 시험).
 * - ④ performance 없는 곳(payload.ts 대체 Date): 해석 가운데 시계가 뒤로 가면 읽은 시간은 「—」(「-3600초」 같은 글 0), 앞으로 가도 음수·NaN 0.
 * 250차 time-jump250이 덮은 길(재생 첫 프레임·5분 프레임, 측정 잠금·끌어온 점 click 거르기, 최근 문서 차례·한도, 깎기 실행기·예산)은 표에 「250차」로만 둔다.
 * 저부하: 작은 프로그램 하나·앱 하나, 기다림 없음(재생 rAF는 손으로 돌리는 줄 — 프레임 시각을 가짜 performance로).
 */
import { Blob as NodeBlob } from 'node:buffer';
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
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    handleKey(): boolean {
      return false;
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
  /** 해석 단계마다 부르는 시험 갈고리(해석 가운데 시계를 돌린다) */
  const hook: { at: ((fraction: number) => void) | null } = { at: null };
  return { FakeViewer, hook };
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
    async open(name: string, data: ArrayBuffer, opts: unknown, progress?: (fraction: number, stage: string) => void) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object, (f, s) => {
        fake.hook.at?.(f);
        progress?.(f, s);
      });
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { calm, toast } from '../../src/app/dom';
import { formatMs } from '../../src/app/format';
import { parseForView } from '../../src/app/payload';
import { RecentStore, recentId } from '../../src/app/recent';
import { memoryBackend, type MemoryBackend } from './recent-memory';

const ROOT = resolve(__dirname, '../..');
const MIN = 60_000;
const HOUR = 60 * MIN;
/** 시험의 「지금」(분 가운데 — 몇 ms 앞뒤가 같은 분으로 보이게) */
const REAL = new Date(2026, 11, 5, 15, 30, 30).getTime();
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const bytes = (): ArrayBuffer => new TextEncoder().encode(PROGRAM).buffer as ArrayBuffer;

// ───────────────────────── 소스 글 표 ─────────────────────────

const COMMENT = /^\s*(?:\/\/|\*|\/\*)/;
/** 벽시계 읽기 */
const WALL = /\bDate\.now\(\)|\bnew Date\(/;
/** 단조 시계 읽기 */
const MONO = /\bperformance\.now\(\)/;
/** 벽시계 읽기를 빼는 줄(걸린 시간을 벽시계로 잼 — ①) */
const WALL_DIFF = /(?:\bDate\.now\(\)|\.getTime\(\))\)*\s*-(?![-=])|-\s*(?:\bDate\.now\(\)|\bnew Date\()/;
/** 타이머 지연에 벽시계 */
const TIMER_WALL = /\bset(?:Timeout|Interval)\(.*(?:\bDate\.now\(\)|\bnew Date\()/;

/** 파일 → [벽시계 읽기 줄, 단조 시계 읽기 줄, 까닭(표 번호)] */
const CLOCKS: Readonly<Record<string, readonly [number, number, string]>> = {
  'src/app/app.ts': [2, 1, 'C9 최근 문서 줄 시각의 「지금」·C10 여러 파일 작업 저장 시각(벽 — 보이기·저장) · C11 재생 앞 시각(단조 — rAF 시각과 같은 기점)'],
  'src/app/compare-ui.ts': [0, 2, 'C19 견주기를 12 ms씩 나눠 돌리는 예산(단조 — 575차, 깎기 조각 예산 C15 꼴)'],
  'src/worker/rest.worker.ts': [0, 2, 'C21 남은 살을 찾는 진행을 0.1초에 한 번만 알림(단조 — 641차)'],
  'src/craft-solid.ts': [0, 3, 'C25 3D 모형의 길을 60 ms마다 쉬어 가는 예산(단조 — 661차. 답은 시계에 달리지 않음)'],
  'src/craft-solid-check.ts': [0, 11, 'C25 지은 글을 모형과 견주며 쉬어 가는 예산(단조 — 661차)'],
  'src/craft-scan.ts': [0, 3, 'C25 다듬는 길을 60 ms마다 쉬어 가는 예산(단조 — 662차. 답은 시계에 달리지 않음)'],
  'src/craft-scan-check.ts': [0, 3, 'C25 다듬은 글의 골을 재며 쉬어 가는 예산(단조 — 662차)'],
  'src/app/dom.ts': [0, 2, 'C12 알림 칸 1초에 한 번(calm — 단조)'],
  'src/app/edit-store.ts': [1, 0, 'C24 고치던 줄을 남긴 시각(벽 — 저장. 넘치면 오래된 것부터 지움, 615차)'],
  'src/app/measure-lock.ts': [0, 2, 'C14 손가락 누름 뒤 click 거르기 1초(단조 — 250차 I1)'],
  'src/app/measure-track.ts': [0, 3, 'C13 같은 꼴(단조 — 250차 I2)'],
  'src/app/payload.ts': [2, 2, 'C7·C8 읽은 시간(단조 — performance 없을 때만 Date 대체, ④)'],
  'src/app/recent.ts': [6, 0, 'C1~C6 최근 문서 시각 검사·보이기·저장, 공유 자리 ±10분 창(벽 — 서비스 워커가 둔 열쇠 시각과 견줌)'],
  'src/sim/engine.ts': [0, 1, 'C15 계산 조각 예산(단조 — 250차 S4)'],
  'src/sim/target.ts': [0, 3, 'C20 목표 모양의 높이를 재는 조각 예산(단조 — 591차, C15 꼴)'],
  'src/sim/shape-protocol.ts': [0, 3, 'C21 새 요청이 왔는지 40 ms마다 쉬어 보기(단조 — 604차, C15 꼴)'],
  'src/sim/turn.ts': [0, 1, 'C23 선반을 깎는 조각 예산(단조 — 614차, C15 꼴)'],
  'src/sim/runner.ts': [0, 11, '614차 선반의 셈 시간과 진행(단조, 같은 꼴) · C16 계산·메시 시간·진행 보내기 250 ms(단조 — 250차 S3) · 610차 모든 면을 합치는 시간과 그 진행(같은 꼴)'],
  'src/sim/whole.ts': [0, 3, 'C22 모든 면을 합치는 조각 예산(단조 — 610차, C15 꼴)'],
  'src/app/queue-ui.ts': [2, 0, 'C26 걸 차례 상자의 「비는 날」의 처음 값인 오늘 · 날 수를 날짜 글로(벽 — 보이기, 638차)'],
  'src/app/check-ui.ts': [1, 0, 'C28 돌리기 전 확인의 종이에 적는 본 때(벽 — 보이기, 643차)'],
  'src/app/cost-ui.ts': [1, 0, 'C27 견적서에 적는 오늘(벽 — 보이기, 639차)'],
  'src/app/xlsx.ts': [1, 0, 'C28 엑셀 파일의 zip에 적는 시각(벽 — 저장, 639차. C25와 같음)'],
  'src/zip.ts': [1, 0, 'C25 zip에 적는 파일의 시각(벽 — 저장, 627차)'],
  'tools/sw-source.mjs': [3, 0, 'C17·C18 서비스 워커가 둔 최근 문서 시각·공유 자리 열쇠(벽 — 저장)'],
};
/** 두 시계를 한 줄에 둔 줄 · 벽시계 읽기를 빼는 줄 — [줄 수, 까닭] */
const MIXED: Readonly<Record<string, readonly [number, string]>> = {
  'src/app/payload.ts': [2, 'C7·C8 한 줄 안 대체(typeof performance) — 두 줄이 같은 갈래라 두 시계를 섞어 빼지 않음(③ 0)'],
};
const WALL_DIFFS: Readonly<Record<string, readonly [number, string]>> = {
  'src/app/payload.ts': [1, 'C8 대체 갈래만(performance 없는 곳 — ④) — 뒤로 뛰면 음수, formatMs 「—」(아래 시험)'],
};

const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const code = (p: string): string[] => read(p).split('\n').filter((l) => !COMMENT.test(l));
const sources = (): string[] => [
  ...(readdirSync(join(ROOT, 'src'), { recursive: true }) as string[]).map((r) => `src/${r.split('\\').join('/')}`).filter((p) => /\.ts$/.test(p)),
  'tools/sw-source.mjs',
];

describe('344차 시계 표 — 소스 글', () => {
  it('시계 읽기 줄 수(벽·단조)가 파일마다 표와 같고, 두 시계 한 줄·벽시계 빼기는 표의 대체뿐, 타이머 지연에 벽시계 0(어긴 것 전체를 메시지로)', () => {
    const bad: string[] = [];
    const files = sources().sort();
    const seen: Record<string, [number, number]> = {};
    const mixed: Record<string, number> = {};
    const diffs: Record<string, number> = {};
    for (const f of files) {
      const lines = code(f);
      const w = lines.filter((l) => WALL.test(l)).length;
      const m = lines.filter((l) => MONO.test(l)).length;
      if (w || m) seen[f] = [w, m];
      const both = lines.filter((l) => WALL.test(l) && MONO.test(l)).length;
      if (both) mixed[f] = both;
      const d = lines.filter((l) => WALL_DIFF.test(l)).length;
      if (d) diffs[f] = d;
      for (const l of lines) if (TIMER_WALL.test(l)) bad.push(`${f}: 타이머 지연에 벽시계 「${l.trim().slice(0, 100)}」 — 지연은 남은 ms(단조)로`);
    }
    for (const f of new Set([...Object.keys(seen), ...Object.keys(CLOCKS)])) {
      const [w, m] = seen[f] ?? [0, 0];
      const want = CLOCKS[f];
      if (!want || want[0] !== w || want[1] !== m) bad.push(`${f}: 시계 읽기 벽 ${w}·단조 ${m}줄(표 ${want ? `${want[0]}·${want[1]}` : '없음'}) — 재는 것(시각 보이기·저장은 벽 / 걸린 시간·남은 시간·간격은 단조)을 판정해 표에`);
    }
    for (const f of new Set([...Object.keys(mixed), ...Object.keys(MIXED)])) if ((mixed[f] ?? 0) !== (MIXED[f]?.[0] ?? 0)) bad.push(`${f}: 두 시계를 한 줄에 ${mixed[f] ?? 0}줄(표 ${MIXED[f]?.[0] ?? 0}) — 섞어 빼면 기점이 달라 엉뚱한 값(③)`);
    for (const f of new Set([...Object.keys(diffs), ...Object.keys(WALL_DIFFS)])) if ((diffs[f] ?? 0) !== (WALL_DIFFS[f]?.[0] ?? 0)) bad.push(`${f}: 벽시계 읽기를 빼는 줄 ${diffs[f] ?? 0}(표 ${WALL_DIFFS[f]?.[0] ?? 0}) — 걸린 시간은 performance.now()로(①)`);
    expect(files.length, '본 소스 파일 수').toBeGreaterThan(60);
    expect(bad, `시계 표 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('셈 꼴: 벽시계 빼기·타이머 지연 벽시계는 잡고, 더하기 창·시각 글·단조 빼기는 빼지 않는다(꾸민 글)', () => {
    const lines = [
      'const wait = s.at + 1000 - performance.now();',
      'const at = (ms: number): string => SHARE + (Date.now() + ms).toString(36);',
      "out.ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;",
      'const left = deadline - Date.now();',
      'const spent = new Date().getTime() - start;',
      'setTimeout(done, end - Date.now());',
    ];
    expect([lines.map((l) => WALL_DIFF.test(l)), lines.map((l) => TIMER_WALL.test(l))]).toEqual([
      [false, false, true, true, true, true],
      [false, false, false, false, false, true],
    ]);
  });
});

// ───────────────────────── 실제 앱(jsdom) ─────────────────────────

// 손으로 돌리는 rAF(프레임 시각을 시험이 정한다)
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
/** 지금 걸린 프레임을 시각 t로 한 번 돌린다(그 안에서 건 것은 다음 번) */
function frame(t: number): void {
  const now = [...frames];
  frames.clear();
  for (const [, cb] of now) cb(t);
}
function makeApp(backend: MemoryBackend): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(backend) });
}
/** 최근 문서 한 줄을 저장소에 바로 둔다(그 시각으로 — 앞당긴 시계로 둔 기록 흉내) */
function seed(b: MemoryBackend, name: string, time: number): void {
  const id = recentId(name, PROGRAM.length);
  b.entries.set(id, { entry: { id, name, size: PROGRAM.length, time }, data: new NodeBlob([PROGRAM]) as unknown as Blob });
}
const rows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
/** 그 줄의 시각 글(「크기 · 시각」의 뒤) */
const timeOf = (name: string): string =>
  [...document.querySelectorAll('.recent-list .recent-item')]
    .find((li) => li.querySelector('.recent-name')?.textContent === name)
    ?.querySelector('.recent-meta')
    ?.textContent?.split(' · ')
    .at(-1) ?? '';
const NOTE = '344차 시계 알림';
const noteShown = (): boolean => [...document.querySelectorAll('.toasts > .toast')].some((t) => t.firstChild?.textContent === NOTE);

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/shortcuts');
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  frames.clear();
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  fake.hook.at = null;
  vi.useRealTimers();
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('344차 실제 앱 — Date만 앞뒤로 뛰게 함(vi.setSystemTime)', () => {
  it('읽은 시간·최근 문서 시각·재생 자리·알림 시간·알림 칸 미룸이 벽시계 뜀에 흔들리지 않는다(음수·끝나지 않는 기다림·곧바로 끝남·「미래」 글 0)', async () => {
    const b = memoryBackend();
    seed(b, 'now344.nc', REAL - HOUR);
    seed(b, 'ahead344.nc', REAL + HOUR);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(REAL);
    const app = makeApp(b);
    // C7·C8: 해석 가운데(공구 경로 만드는 단계) 시계를 한 시간 뒤로
    fake.hook.at = (f) => void (f >= 0.7 && vi.setSystemTime(REAL - HOUR));
    expect(await app.openBuffer('c344.nc', bytes())).toBe(true);
    fake.hook.at = null;
    const ms = (app as unknown as { doc: { ms: number } | null }).doc?.ms ?? Number.NaN;
    const readTime = [Number.isFinite(ms) && ms >= 0 && ms < 10_000, formatMs(ms) === '—'];
    // C2·C9: 지금(REAL - 1h)보다 늦은 기록(REAL + 1h)도 지금 시각 글
    await app.renderRecent();
    const recent = [rows(), timeOf('ahead344.nc') === timeOf('now344.nc'), timeOf('ahead344.nc') !== ''];

    // C11·C12·알림: setTimeout·performance도 가짜로(setSystemTime은 Date만 — performance·타이머 그대로)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
    frame(performance.now());
    frame(performance.now());
    app.setSpeed(1);
    app.togglePlay();
    const steps: number[] = [];
    for (const jump of [-HOUR, 2 * HOUR, -2 * HOUR]) {
      vi.setSystemTime(Date.now() + jump);
      vi.advanceTimersByTime(100);
      frame(performance.now());
      steps.push(Math.round((app.state().playSec ?? Number.NaN) * 1000));
    }
    app.togglePlay();

    toast(NOTE, 'info', 4000);
    const shown = [noteShown()];
    vi.setSystemTime(Date.now() - HOUR);
    vi.advanceTimersByTime(3999);
    shown.push(noteShown());
    vi.setSystemTime(Date.now() + 2 * HOUR);
    shown.push(noteShown());
    vi.advanceTimersByTime(1);
    shown.push(noteShown());

    const key = {};
    const puts: number[] = [];
    calm(key, () => void puts.push(1));
    vi.setSystemTime(Date.now() - HOUR);
    calm(key, () => void puts.push(2));
    const early = [...puts];
    vi.advanceTimersByTime(999);
    const mid = [...puts];
    vi.setSystemTime(Date.now() + 2 * HOUR);
    vi.advanceTimersByTime(1);
    calm(key);

    expect([readTime, recent, steps, shown, [early, mid, puts], uncaught]).toEqual([
      [true, false],
      [['ahead344.nc', 'now344.nc'], true, true],
      [100, 200, 300],
      [true, true, true, false],
      [[1], [1], [1, 2]],
      [],
    ]);
  });

  it('④ performance가 없는 곳(payload.ts Date 대체): 해석 가운데 시계가 한 시간 뒤로 가면 읽은 시간은 「—」(음수 글 0), 앞으로 가도 음수·NaN 0', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(REAL);
    vi.stubGlobal('performance', undefined);
    const back = parseForView('b344.nc', new Uint8Array(bytes()), {}, (f) => void (f >= 0.7 && vi.setSystemTime(REAL - HOUR)));
    vi.setSystemTime(REAL);
    const ahead = parseForView('a344.nc', new Uint8Array(bytes()), {}, (f) => void (f >= 0.7 && vi.setSystemTime(REAL + HOUR)));
    vi.unstubAllGlobals();
    expect([back.ms < 0, formatMs(back.ms), Number.isFinite(ahead.ms) && ahead.ms >= 0]).toEqual([true, '—', true]);
  });
});
