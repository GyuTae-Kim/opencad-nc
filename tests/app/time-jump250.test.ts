// @vitest-environment jsdom
/**
 * 250차: 탭 숨김·잠자기 뒤 시간 뜀 견딤 — 휴대폰에서 다른 앱에 갔다 오거나 화면이 꺼졌다 켜지면 rAF가 멈췄다가 돌아온 첫 프레임의 시간 차이가 수 분이 되고,
 * 쌓인 setTimeout이 몰아서 돌고, 사용자가 시계를 돌리면 Date.now가 앞·뒤로 뛴다. 감사 표는 .runtime/r250/progress.md와 같은 번호(P·R·I·D·T·S).
 * - (가) 재생(P1): 첫 rAF 시각이 시작 시각보다 앞서도 뒤로 가지 않고(playback.ts advance — 음수 차이는 0), 5분 만의 프레임도 한 프레임 상한(250 ms)만 나아가며,
 *   끝에 닿은 프레임에서 재생 끝(도구 막대 새로 고침)이 한 번만 돈다(다시 걸지 않음).
 * - (나) 측정 잠금·끌어온 점 버튼(I1·I2): 손가락 누름 뒤 그 누름의 click을 거르는 1초는 performance.now(단조) — 시계(Date)를 하루 앞·뒤로 돌려도 그대로 거르고,
 *   5분 뒤(숨김 뒤) 마우스 click은 앞 누름과 잇지 않고 받는다.
 * - (다) 최근 문서(D1~D3 — 250차 고침): 시계를 뒤로 돌리면(앞당긴 시계로 둔 기록 뒤 시계를 바로잡음) 방금 연 파일이 「앞날」 기록들 뒤로 가 8개를 넘으면 그 파일부터 지웠고,
 *   다시 연 파일도 맨 앞에 오지 않았으며, 앞날 기록의 시각은 내일 날짜로 보였다. 이제 남기거나 다시 열 때 지금보다 늦은 기록은 지금 바로 앞으로 시각을 고정하고(차례 그대로 —
 *   지우지 않음) 한도는 남긴 것 밖에서 세며, 보이는 시각은 지금으로 자른다(「방금」). 시계를 앞으로 돌려도 지우는 것은 한도를 넘는 하나뿐.
 * - (라) 코드 찾기 늦춤(T6): 숨긴 동안 친 글자들의 타이머가 깨어나 몰아 돌아도 찾기는 한 번.
 * - (마) 깎기 실행기(S3)·계산 예산(S4)·읽은 시간(S5): performance.now만 써 Date를 돌려도 보내기 판정이 그대로, 수 분 뜀·음수 차이에도 같은 결과, 시간 글은 음수·NaN·무한이면 「—」.
 * 가짜 시계는 vi.useFakeTimers({ toFake: [...] }) — vitest 4.1(sinon fake-timers)이 받는 이름과 setSystemTime이 Date만 옮기는 것은 첫 시험이 실행으로 확인한다.
 * 5분·하루는 가짜 시계로(실제로 기다리지 않음), 시험마다 vi.useRealTimers()로 돌린다. 재생 rAF는 손으로 돌리는 줄(프레임 시각을 시험이 정한다).
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView). 기다림은 마감 시간 조건(ci-guard 13번 — performance.now로 재 가짜 Date에 묶이지 않게). 저부하: 작은 프로그램·작은 격자.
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
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { formatMs } from '../../src/app/format';
import { MeasureLock } from '../../src/app/measure-lock';
import { TrackPick } from '../../src/app/measure-track';
import { parseForView } from '../../src/app/payload';
import { RECENT_MAX, RecentStore, formatRecentTime, recentId, type RecentEntry } from '../../src/app/recent';
import { parseGcode } from '../../src/gcode';
import type { NcProgram } from '../../src/model';
import { SimEngine, type SimMoves } from '../../src/sim/engine';
import { HeightGrid, gridFor } from '../../src/sim/grid';
import type { SimUpdate } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';
import { prepareTool, type SimTool } from '../../src/sim/tool';
import { memoryBackend, type MemoryBackend } from './recent-memory';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** 시험의 「지금」(분 가운데 — 몇 ms 앞뒤가 같은 분으로 보이게) */
const REAL = new Date(2026, 10, 29, 15, 30, 30).getTime();
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const nodeFile = (name: string): File => new NodeFile([PROGRAM], name) as unknown as File;

// ───────────────────────── 손으로 돌리는 rAF ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
/** 지금 걸린 프레임을 시각 t로 한 번 돌린다(그 안에서 건 것은 다음 번) */
function frame(t: number): void {
  const now = [...frames];
  frames.clear();
  for (const [, cb] of now) cb(t);
}

/** 조건을 마감 시간까지 기다린다(가짜 Date에 묶이지 않게 performance.now로 — 그 시험은 performance를 가짜로 두지 않는다) */
async function until(ok: () => boolean, ms = 2000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const key = (el: EventTarget, init: KeyboardEventInit): void => void el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
/** 손가락·펜 포인터 사건(jsdom 22에는 PointerEvent가 없어 MouseEvent에 pointerType·pointerId를 단다 — aim.test 꼴) */
function ptr(type: string, pointerType: string): MouseEvent {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 0, clientY: 0 });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  Object.defineProperty(e, 'pointerId', { value: 7 });
  return e;
}

function makeApp(backend: MemoryBackend = memoryBackend()): { app: NcViewerApp; root: HTMLElement } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent: new RecentStore(backend) }), root };
}
/** 최근 문서 한 줄을 저장소에 바로 둔다(그 시각으로 — 앞당긴 시계로 둔 기록 흉내) */
function seed(b: MemoryBackend, name: string, time: number): void {
  const id = recentId(name, PROGRAM.length);
  b.entries.set(id, { entry: { id, name, size: PROGRAM.length, time }, data: new NodeBlob([PROGRAM]) as unknown as Blob });
}
const rows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
/** 그 줄의 시각 글(「크기 · 시각」의 뒤) */
const timeOf = (name: string): string | undefined =>
  [...document.querySelectorAll('.recent-list .recent-item')]
    .find((li) => li.querySelector('.recent-name')?.textContent === name)
    ?.querySelector('.recent-meta')
    ?.textContent?.split(' · ')
    .at(-1);
const lang = (): string => document.documentElement.lang || 'ko';
const stored = (b: MemoryBackend): number[] => [...b.entries.values()].map((v) => v.entry.time);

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
  vi.useRealTimers();
  vi.restoreAllMocks();
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('250차 가짜 시계', () => {
  it('vitest 4.1이 toFake 이름 여섯(setTimeout·clearTimeout·performance·Date·requestAnimationFrame·cancelAnimationFrame)을 받고, setSystemTime은 Date만 옮긴다(performance.now 그대로)', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    const p0 = performance.now();
    const d0 = Date.now();
    let at = Number.NaN;
    requestAnimationFrame((t) => (at = t));
    let late = false;
    setTimeout(() => (late = true), 1000);
    vi.advanceTimersByTime(5 * MIN);
    const p1 = performance.now();
    vi.setSystemTime(d0 - DAY);
    expect([p1 - p0, at > p0 && at <= p1, late, performance.now() - p1, Date.now() - (d0 - DAY)]).toEqual([5 * MIN, true, true, 0, 0]);
  });
});

describe('250차 실제 앱(jsdom)', () => {
  it('(가) P1 재생: 첫 rAF 시각이 시작보다 앞서도 뒤로 가지 않고, 5분 만의 프레임은 250 ms만, 끝에 닿은 프레임에서 재생 끝이 한 번(다시 걸지 않음)', async () => {
    const t0 = performance.now();
    const { app } = makeApp();
    expect(await app.openBuffer('p250.nc', bytes(PROGRAM))).toBe(true);
    // 열 때 건 프레임(맞춤 등)을 비운다
    frame(performance.now());
    frame(performance.now());
    const total = app.playbackInfo()!.total;
    app.setSpeed(1);
    // 328차: 누를 때 앱이 잡는 앞 시각(lastT)과 시험의 start를 같게 — 누른 뒤 따로 잡으면 그 사이 일(notifyPlayback·renderToolbar)이 느린 러너에서 40 ms를 넘을 때
    // 「start - 40」 프레임이 앞 시각보다 뒤라 첫 프레임이 나아가 first 0이 깨졌다(idle300 (다) 326차와 같은 꼴 — 허용을 넓히지 않고 누르는 동안 시계를 멈춘다)
    const start = performance.now();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(start);
    app.togglePlay();
    clock.mockRestore();
    // 입력 사건 뒤 같은 프레임의 rAF 시각은 그 사건 때 잰 시작 시각보다 앞일 수 있다
    frame(start - 40);
    const first = app.state().playSec;
    // 숨김(rAF 멈춤) 5분 뒤 돌아온 첫 프레임
    frame(start + 5 * MIN);
    const back = [app.state().playing, app.state().playSec];
    // 숨긴 사이 끝났어야 할 자리 바로 앞으로 옮기고 다시 5분 — 끝에 닿은 그 프레임에서 한 번
    app.seek(total - 0.1);
    const bar = vi.spyOn(app as unknown as { renderToolbar(): void }, 'renderToolbar');
    frame(start + 10 * MIN);
    const end = [app.state().playing, app.state().playSec, bar.mock.calls.length];
    for (let i = 1; i <= 3; i++) frame(start + 10 * MIN + i * 16);
    expect([total > 1, first, back, end, bar.mock.calls.length, app.state().playSec, uncaught]).toEqual([true, 0, [true, 0.25], [false, total, 1], 1, total, []]);
    expect(performance.now() - t0).toBeLessThan(4000);
  });

  it('(나) I1·I2 잠금·끌어온 점 버튼: 손가락 누름의 click 거르기는 performance.now — 시계를 하루 앞·뒤로 돌려도 그대로 거르고, 5분 뒤(숨김 뒤) 마우스 click은 받는다', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
    const layer = document.createElement('div');
    document.body.append(layer);
    const lock = new MeasureLock({ viewer: () => null, touch: () => true, layer, changed: () => {} });
    const pick = new TrackPick({ viewer: () => null, touch: () => true, aiming: () => true, flash: () => {}, changed: () => {} });
    layer.append(lock.button, pick.button);
    const toggles = vi.spyOn(lock, 'toggle');
    const picks = vi.spyOn(pick, 'pick');
    const click = (el: HTMLElement): void => void el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // 손가락: 잠금은 누를 때·끌어온 점은 뗄 때 하고, 그 누름의 click(흉내 사건)은 거른다 — 그 사이 시계를 하루 뒤로·이틀 앞으로
    lock.button.dispatchEvent(ptr('pointerdown', 'touch'));
    vi.setSystemTime(Date.now() - DAY);
    vi.advanceTimersByTime(300);
    click(lock.button);
    pick.button.dispatchEvent(ptr('pointerdown', 'touch'));
    pick.button.dispatchEvent(ptr('pointerup', 'touch'));
    vi.setSystemTime(Date.now() + 2 * DAY);
    vi.advanceTimersByTime(300);
    click(pick.button);
    const once = [toggles.mock.calls.length, picks.mock.calls.length];
    // 숨김 5분 뒤 마우스 click — 앞 손가락 누름과 잇지 않는다
    vi.advanceTimersByTime(5 * MIN);
    click(lock.button);
    click(pick.button);
    expect([once, toggles.mock.calls.length, picks.mock.calls.length]).toEqual([[1, 1], 2, 2]);
  });

  it('(다) D1~D3 최근 문서 — 시계를 뒤로: 앞날 기록 여덟이 있어도 방금 연 파일이 맨 앞에 남고(가장 먼저 둔 앞날 기록을 한도로 지움), 앞날 시각은 「방금」, 다시 연 파일이 맨 앞으로', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(REAL);
    const b = memoryBackend();
    // 시계를 하루 앞당겨 둔 동안 연 여덟(f1이 가장 먼저)
    for (let i = 1; i <= RECENT_MAX; i++) seed(b, `f${i}.nc`, REAL + DAY + i * MIN);
    const { app } = makeApp(b);
    await app.renderRecent();
    const now = formatRecentTime(REAL, REAL, lang());
    const shown = [rows(), rows().every((n) => timeOf(n) === now)];
    // 시계를 바로잡은 뒤 새 파일
    expect(await app.openFile(nodeFile('b.nc'))).toBe(true);
    const kept = await until(() => rows()[0] === 'b.nc');
    const afterOpen = [rows(), b.entries.size, stored(b).every((t) => t <= REAL), rows().every((n) => timeOf(n) === now)];
    // 1분 뒤 앞날이던 f3을 다시 연다
    vi.setSystemTime(REAL + MIN);
    const f3 = (await app.recent.list()).find((e: RecentEntry) => e.name === 'f3.nc')!;
    expect(await app.openRecent(f3)).toBe(true);
    expect([shown, kept, afterOpen, rows(), uncaught]).toEqual([
      [['f8.nc', 'f7.nc', 'f6.nc', 'f5.nc', 'f4.nc', 'f3.nc', 'f2.nc', 'f1.nc'], true],
      true,
      [['b.nc', 'f8.nc', 'f7.nc', 'f6.nc', 'f5.nc', 'f4.nc', 'f3.nc', 'f2.nc'], RECENT_MAX, true, true],
      ['f3.nc', 'b.nc', 'f8.nc', 'f7.nc', 'f6.nc', 'f5.nc', 'f4.nc', 'f2.nc'],
      [],
    ]);
  });

  it('(다) D1·D3·D5 최근 문서 — 시계를 앞으로 돌려도 지우는 것은 한도를 넘는 하나, 되돌리면 그때 연 파일은 「방금」으로 보이고 다음에 연 파일이 그보다 앞', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(REAL);
    const b = memoryBackend();
    for (let i = 1; i <= RECENT_MAX; i++) seed(b, `g${i}.nc`, REAL - i * MIN);
    const { app } = makeApp(b);
    await app.renderRecent();
    // 시계를 이틀 앞으로
    vi.setSystemTime(REAL + 2 * DAY);
    expect(await app.openFile(nodeFile('c.nc'))).toBe(true);
    expect(await until(() => rows()[0] === 'c.nc')).toBe(true);
    const ahead = [rows(), b.entries.size];
    // 시계를 바로잡음 — 다시 그리면 이틀 뒤 날짜가 아니라 지금
    vi.setSystemTime(REAL);
    await app.renderRecent();
    const cTime = timeOf('c.nc');
    expect(await app.openFile(nodeFile('d.nc'))).toBe(true);
    expect(await until(() => rows().includes('d.nc'))).toBe(true);
    expect([ahead, cTime, rows(), b.entries.size, stored(b).every((t) => t <= REAL), uncaught]).toEqual([
      [['c.nc', 'g1.nc', 'g2.nc', 'g3.nc', 'g4.nc', 'g5.nc', 'g6.nc', 'g7.nc'], RECENT_MAX],
      formatRecentTime(REAL, REAL, lang()),
      ['d.nc', 'c.nc', 'g1.nc', 'g2.nc', 'g3.nc', 'g4.nc', 'g5.nc', 'g6.nc'],
      RECENT_MAX,
      true,
      [],
    ]);
  });

  it('(라) T6 코드 찾기: 숨긴 동안 친 글자들의 늦춤 타이머가 깨어나 몰아 돌아도 찾기는 한 번', async () => {
    const { app, root } = makeApp();
    expect(await app.openBuffer('p250.nc', bytes(PROGRAM))).toBe(true);
    key(document.body, { key: 'f', code: 'KeyF', ctrlKey: true });
    const input = root.querySelector<HTMLInputElement>('.code-search input')!;
    const count = root.querySelector<HTMLElement>('.find-count')!;
    const panel = (app as unknown as { panel: { findScan(): void } }).panel;
    const scans = vi.spyOn(panel, 'findScan');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
    const before = count.textContent;
    for (const v of ['G', 'G1', 'G1 X']) {
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    vi.advanceTimersByTime(5 * MIN);
    expect([document.activeElement === input, before, scans.mock.calls.length, (count.textContent ?? '') !== '', uncaught]).toEqual([true, '', 1, true, []]);
  });
});

// ───────────────────────── (마) 깎기 실행기·계산 예산·읽은 시간 ─────────────────────────
const G = (body: string): NcProgram => parseGcode(`G21 G17 G90 G54\n${body}`, { initialPosition: [0, 0, 50] });
function simMoves(p: NcProgram): SimMoves {
  const m = p.moves;
  return { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: p.arcs.center, arcPlane: p.arcs.plane, arcSweep: p.arcs.sweep };
}
const flat = (d: number): SimTool => ({ kind: 'flat', diameter: d, corner: 0, angle: 118 });
const CUT = G('T1 M6\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X5\nG1 X10\nG1 X15\nG1 X20\nG1 Y5\nG1 X0\nG1 Y0\nG0 Z5\n');
const SPEC = gridFor({ min: [-3, -3, -3], max: [23, 8, 0] }, 52);

describe('250차 (마) 깎기·해석 시간', () => {
  it('S3 실행기 진행 보내기(250 ms)는 performance.now — 시계를 하루 뒤로·이틀 앞으로 돌려도 보내지 않고, 5분 뒤에는 보내며, 계산·메시 시간은 유한·음수 없음', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
    const sent: SimUpdate[] = [];
    const runs: (() => void)[] = [];
    // 조각 예산 −1 ms: 한 번 돌 때 이동 하나(끝에 닿기 전 「바뀜 + 250 ms」 판정만 보게)
    const r = new SimRunner((m) => sent.push(m as SimUpdate), (run) => runs.push(run), -1);
    const tool = flat(2);
    r.handle({ type: 'init', gen: 1, moves: simMoves(CUT), grid: SPEC, tools: [{ number: 1, tool }], defaultTool: tool, mode: 'depth', rapidTol: 0.01, checkpointBytes: 1 << 20, target: { move: CUT.moves.count, frac: 0 } });
    const step = (): number => {
      runs.shift()?.();
      return sent.length;
    };
    const seen = [step()];
    vi.advanceTimersByTime(300);
    seen.push(step());
    vi.setSystemTime(Date.now() - DAY);
    seen.push(step());
    vi.setSystemTime(Date.now() + 2 * DAY);
    seen.push(step());
    vi.advanceTimersByTime(5 * MIN);
    seen.push(step());
    while (runs.length) step();
    const last = sent.at(-1)!;
    const ok = sent.every((u) => [u.stats.computeMs, u.stats.meshMs].every((v) => Number.isFinite(v) && v >= 0));
    expect([CUT.moves.count > 6, seen, last.reached, ok]).toEqual([true, [0, 1, 1, 1, 2], true, true]);
  });

  it('S4 계산 예산: 조각 안에서 시계가 하루 뒤로(음수 차이) 가면 이어 가고 5분 뛰면 그 이동 뒤 멈춰 다음 조각에 이어 가며, 결과는 한 번에 깎은 것과 같다', () => {
    const one = new SimEngine(simMoves(CUT), new HeightGrid(SPEC), () => prepareTool(flat(2)));
    one.advance({ move: CUT.moves.count, frac: 0 });
    const two = new SimEngine(simMoves(CUT), new HeightGrid(SPEC), () => prepareTool(flat(2)));
    const clock = [0, -DAY, -DAY + 5, 5 * MIN];
    let k = 0;
    const firstSlice = two.advance({ move: CUT.moves.count, frac: 0 }, 40, () => clock[Math.min(k++, clock.length - 1)]!);
    const at = two.done;
    const rest = two.advance({ move: CUT.moves.count, frac: 0 }, 40, () => 1e9);
    expect([firstSlice, at, rest, Array.from(two.grid.h).every((v, i) => v === one.grid.h[i])]).toEqual([false, 3, true, true]);
  });

  it('S5 읽은 시간: 시계를 돌려도 같은 시계 둘의 차이(음수 없음), 시간 글은 음수·NaN·무한이면 「—」', () => {
    vi.useFakeTimers({ toFake: ['performance', 'Date'] });
    vi.setSystemTime(Date.now() - DAY);
    const res = parseForView('s250.nc', new Uint8Array(bytes(PROGRAM)));
    expect([res.ms, formatMs(res.ms), formatMs(-3 * MIN), formatMs(Number.NaN), formatMs(Number.POSITIVE_INFINITY)]).toEqual([0, '0 ms', '—', '—', '—']);
  });
});
