// @vitest-environment jsdom
/**
 * 251차: 끝값 장면 견딤 — 망가지지 않았지만 끝에 있는 가공 프로그램(빈·점 하나·급속만·아주 작은·아주 큰·원점에서 먼·이송 0과 아주 큰 이송·주축 0·반지름 0과 아주 큰 원호·
 * 한 바퀴·소재 0과 1e9·공구 지름 0·공구 0개)을 실제 앱(jsdom·가짜 뷰어 — 해석은 워커와 같은 길 parseForView, 깎기 워커는 같은 실행기 SimRunner를 이 스레드에서)으로 열고
 * 맞춤 보기·재생 끝까지·측정값·정보 탭·깎기 시작·그림 저장을 해 본다. 감사 표는 .runtime/r251/progress.md(A~F 번호).
 * - (가) 해석·장면·깎기 반복이 끝나고(시험 시간 한도) 잡히지 않은 예외가 없다, (나) 범위·재생 띠·정보 탭·상태 막대에 NaN·Infinity 글이 없고 총 시간 0이면 재생이 첫 프레임에 끝난다,
 *   (다) 1e9는 「1,000,000,000」, (라) 깎기 격자 칸 수·칸 크기가 유한(소재 크기 0은 이미 있는 소재 상자 오류 글), (마) 원점에서 먼 장면.
 * - 고친 것(B2~B8): X 1e7 근처 1 mm 안 가공은 장면 좌표(float32)의 칸이 1 mm라 코어가 고르고 붙잡는 끝점·측정 거리·상태 막대의 고른 점 좌표·선분 강조·재생 표시가 뭉개졌다 —
 *   장면에 묶음 원점(코어 0.4.0 origin)을 두고 앱의 강조·표시도 그 원점을 쓴다. 가까운 프로그램은 원점 없이 전과 같다.
 * - 고친 것(D2·D3): 0이 아닌 값이 자릿수에서 0으로 뭉개지던 글(전체 0.001 mm 프로그램의 「이송 길이 0 mm」, 회당 이송 「F0(G95)」) — fmtNum이 그때만 3자리로.
 * 저부하: 작은 프로그램 글만(큰 값은 범위만 크다), 깎기는 긴 변 256칸, 1e9 소재도 마디 한도 안. 재생 프레임은 손으로 돌리고, 그림 저장의 4초 뒤 임시 주소 거두기는 가짜 시계로.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  type Hi = { positions: Float32Array | null; opts: { origin?: readonly number[] } };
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
    scenes: unknown[] = [];
    current: unknown = null;
    fits = 0;
    segHi: Hi | null = null;
    marker: number[] | null = null;
    picks: ((p: unknown, e: object) => void)[] = [];
    measures: ((m: unknown) => void)[] = [];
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
    handleKey(): boolean {
      return false;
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
    setScene(s: unknown): void {
      this.scenes.push(s);
      this.current = s;
    }
    fit(): void {
      this.fits++;
    }
    setHighlightSegments(positions: Float32Array | null, opts: Hi['opts'] = {}): void {
      this.segHi = { positions, opts };
    }
    setMarker(pos: readonly number[] | null): void {
      this.marker = pos ? [...pos] : null;
    }
    onPick(cb: (p: unknown, e: object) => void): () => void {
      this.picks.push(cb);
      return () => {};
    }
    onMeasure(cb: (m: unknown) => void): () => void {
      this.measures.push(cb);
      return () => {};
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

import type { Scene3d } from 'opencad-viewer3d/types';
import { NcViewerApp } from '../../src/app/app';
import { fmtNum } from '../../src/app/format';
import { RecentStore } from '../../src/app/recent';
import { parseGcode } from '../../src/gcode';
import { ncToScene } from '../../src/scene';
import { MAX_GRID_NODES, gridFor } from '../../src/sim/grid';
import { SimRunner } from '../../src/sim/runner';
import { defaultStock } from '../../src/sim/setup';
import { prepareTool, resolveTool } from '../../src/sim/tool';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

type V3 = [number, number, number];
const NO_PATH = '그릴 공구 경로를 찾지 못했습니다';
/** (4c) 원점에서 먼 작은 가공: X 1e7 근처 1 mm 안(줄 4 = 재는 직선, 줄 5 = 원호, 줄 6 = 구멍) */
const FAR = 'G21 G90\nT1 M6\nG0 X10000000 Y0 Z5\nG1 Z-0.5 F100\nG1 X10000000.3 Y0.7\nG3 X10000000.7 Y0.3 I0.4 J0\nG81 X10000000.5 Y0.5 Z-1 R1 F100\nG80\nM30\n';
interface Case {
  id: string;
  label: string;
  text: string;
  reject?: boolean;
}
const CASES: Case[] = [
  { id: '1', label: '빈 프로그램(주석·%·M30)', text: '%\nO0001 (EMPTY)\n(only comments)\n; note\nM30\n%\n', reject: true },
  { id: '2', label: '점 하나(G0 X0 Y0 Z0 되풀이)', text: 'G21 G90\nG0 X0 Y0 Z0\nG0 X0 Y0 Z0\nG0 X0 Y0 Z0\nM30\n', reject: true },
  { id: '3', label: '급속만(깎기 0)', text: 'G21 G90\nG0 X0 Y0 Z5\nG0 X50 Y20\nG0 Z10\nM30\n' },
  { id: '4a', label: '전체 0.001 mm', text: 'G21 G90\nG0 X0 Y0 Z0\nG1 X0.001 F100\nM30\n' },
  { id: '4b', label: 'X 1e9 mm', text: 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F1000\nG1 X1000000000\nM30\n' },
  { id: '4c', label: 'X 1e7 근처 1 mm 안', text: FAR },
  { id: '5a', label: '이송 0(G1 F0) — 총 시간 0', text: 'G21 G90\nG1 X0 Y0 Z0 F0\nG1 X10\nG1 Y10\nM30\n' },
  { id: '5b', label: '이송 F1e12', text: 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F1000000000000\nG1 X10\nM30\n' },
  { id: '5c', label: '회당 이송 G95 F0.04·주축 S0', text: 'G21 G90 G95\nG0 X0 Y0 Z5\nS0 M3\nG1 Z-1 F0.04\nG1 X10\nM30\n' },
  { id: '6a', label: '반지름 0 원호 G2 R0', text: 'G21 G90\nG0 X0 Y0 Z0\nG2 X10 Y0 R0 F100\nM30\n' },
  { id: '6b', label: '아주 큰 원호 R1e9', text: 'G21 G90\nG0 X0 Y0 Z0\nG2 X10 Y0 R1000000000 F100\nM30\n' },
  { id: '6c', label: '시작점과 끝점이 같은 원호(한 바퀴)', text: 'G21 G90\nG0 X10 Y0 Z0\nG3 X10 Y0 I-10 J0 F100\nM30\n' },
];

// ───────────────────────── 손으로 돌리는 rAF ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function frame(t: number): void {
  const now = [...frames];
  frames.clear();
  for (const [, cb] of now) cb(t);
}
/** 조건을 마감 시간까지(ci-guard 13번 — 횟수가 아니라 시간과 조건) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}

/** 깎기 워커 대신 같은 실행기를 이 스레드에서(sim.test 꼴) */
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  private dead = false;
  private readonly runner = new SimRunner((msg) => setTimeout(() => !this.dead && this.onmessage?.({ data: msg }), 0), (run) => setTimeout(() => !this.dead && run(), 0));
  postMessage(msg: Parameters<SimRunner['handle']>[0]): void {
    if (!this.dead) this.runner.handle(msg);
  }
  terminate(): void {
    this.dead = true;
  }
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const viewer = (): InstanceType<typeof fake.FakeViewer> => fake.FakeViewer.last!;
const lastScene = (): Scene3d => viewer().scenes.at(-1) as Scene3d;
/** 화면 글·값 글(aria-valuetext)·풍선 글에 NaN·Infinity가 있는지 */
const badText = (): string[] =>
  [document.body.textContent ?? '', ...[...document.querySelectorAll('[aria-valuetext],[title]')].map((e) => `${e.getAttribute('aria-valuetext') ?? ''} ${e.getAttribute('title') ?? ''}`)].filter((t) => /NaN|Infinity/.test(t));
const fin = (v: ArrayLike<number> | undefined): boolean => !!v && Array.from(v).every(Number.isFinite);
/** 정보 탭의 이름 → 값 */
const props = (): Record<string, string> =>
  Object.fromEntries([...document.querySelectorAll('.panel-body .prop-row')].map((r) => [r.querySelector('.k')?.textContent ?? '', r.querySelector('.v')?.textContent ?? '']));
const toastText = (): string => [...document.querySelectorAll('.toast')].map((t) => t.textContent ?? '').join(' | ');
/** 장면 묶음 l의 선분 j 끝(0 시작·1 끝)을 세계 좌표로(코어처럼 origin + 위치 — 원점이 없으면 위치 그대로) */
function worldEnd(l: Scene3d['lines'][number], j: number, end: 0 | 1): V3 {
  const o = l.origin ?? [0, 0, 0];
  const k = j * 6 + end * 3;
  return [o[0] + l.positions[k]!, o[1] + l.positions[k + 1]!, o[2] + l.positions[k + 2]!];
}
const near = (a: readonly number[], b: readonly number[], tol = 1e-6): boolean => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) <= tol);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('Worker', FakeWorker);
  // 그림 저장의 임시 주소(jsdom Blob은 노드 URL이 받지 않는다 — url-png243 꼴)와 내려받기 누름(이동하지 않음)
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => 'blob:r251' });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  frames.clear();
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = urlDesc[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
  frames.clear();
  document.body.innerHTML = '';
});

describe('251차 해석·장면·깎기 순수 셈(가)·(라)', () => {
  it('(가) 프로그램 꼴마다 해석·장면이 끝나고 시간·길이·범위·원호 각이 유한하다 — 반지름 0은 반원, R1e9는 아주 작은 각, 한 바퀴는 2π', () => {
    const t0 = performance.now();
    for (const c of CASES) {
      const p = parseGcode(c.text);
      const s = ncToScene(p);
      const st = p.stats;
      expect([c.id, fin([st.time, st.feedLength, st.rapidLength, st.feedTime, st.rapidTime]), fin(p.moves.time), fin(p.arcs.sweep), s.lines.every((l) => fin(l.positions))]).toEqual([c.id, true, true, true, true]);
      if (p.bounds) expect([c.id, fin([...p.bounds.min, ...p.bounds.max])]).toEqual([c.id, true]);
    }
    const sweep = (text: string): number[] => Array.from(parseGcode(text).arcs.sweep);
    expect(sweep(CASES[9]!.text).map((v) => Math.abs(v))).toEqual([Math.PI]);
    expect(Math.abs(sweep(CASES[10]!.text)[0]!)).toBeLessThan(1e-7);
    expect(sweep(CASES[11]!.text)).toEqual([2 * Math.PI]);
    expect(performance.now() - t0).toBeLessThan(2000);
  });

  it('(라) 깎기 격자: 소재 0·한 축 0·1e9에도 칸 크기·마디 수가 유한하고 한도 안, 공구 지름 0은 기본 지름, 자동 소재는 절삭 범위가 0이어도 크기가 있다', () => {
    const specs = [
      gridFor({ min: [0, 0, -1], max: [0, 0, 0] }, 1024),
      gridFor({ min: [0, 0, -1], max: [100, 0, 0] }, 1024),
      gridFor({ min: [0, 0, -1], max: [1e9, 1e9, 0] }, 2048),
      gridFor({ min: [0, 0, -1], max: [1e9, 1, 0] }, 2048),
      gridFor({ min: [1e7, 0, -1], max: [1e7 + 1e-3, 1e-3, 0] }, 256),
    ];
    for (const g of specs) expect([fin([g.x0, g.y0, g.dx, g.dy, g.nx, g.ny]), g.dx > 0 && g.dy > 0, g.nx >= 2 && g.ny >= 2, g.nx * g.ny <= MAX_GRID_NODES]).toEqual([true, true, true, true]);
    const row = resolveTool(1, { diameter: 0 }, { diameter: 0 }, 'mm');
    expect([row.tool.diameter, row.diameterFrom, prepareTool({ ...row.tool, diameter: 0 }).r > 0]).toEqual([6, 'default', true]);
    const box = defaultStock({ cutBounds: { min: [5, 5, -1], max: [5, 5, -1] }, units: 'mm' }, 0)!;
    expect([box.max[0] > box.min[0], box.max[1] > box.min[1], box.max[2] > box.min[2]]).toEqual([true, true, true]);
  });

  it('(마) 보통 프로그램(예제 — 원점 둘레)의 장면은 전과 같다 — 묶음 원점이 없다', () => {
    const s = ncToScene(parseGcode(ncSampleProgram()));
    expect([s.lines.length > 0, s.lines.every((l) => l.origin === undefined), (s.points ?? []).every((p) => p.origin === undefined), s.meshes.every((m) => m.origin === undefined)]).toEqual([true, true, true, true]);
  });
});

describe('251차 실제 앱(jsdom)', () => {
  for (const c of CASES)
    it(`(${c.id}) ${c.label}: 열고 맞춤·재생 끝까지·측정값·정보 탭·그림 저장 — NaN·Infinity 글 없음`, async () => {
      const t0 = performance.now();
      const app = makeApp();
      const ok = await app.openBuffer(`p${c.id}.nc`, bytes(c.text));
      if (c.reject) {
        // 이동이 없는 프로그램은 이미 있는 「그릴 공구 경로를 찾지 못했습니다」 글(시작 화면 오류 칸)
        expect([ok, app.state().error?.includes(NO_PATH), app.state().busy, badText(), uncaught]).toEqual([false, true, false, [], []]);
        return;
      }
      expect([ok, app.state().error]).toEqual([true, null]);
      frame(performance.now());
      frame(performance.now());
      const v = viewer();
      const s = lastScene();
      // (나) 맞춤 보기·범위: 범위 유한·뒤집히지 않음, 장면 좌표·원점 유한
      expect([v.fits > 0, fin([...s.bounds!.min, ...s.bounds!.max]), s.bounds!.min.every((x, k) => x <= s.bounds!.max[k]!)]).toEqual([true, true, true]);
      expect([...s.lines, ...(s.points ?? []), ...s.meshes].every((x) => fin(x.positions) && (x.origin === undefined || fin(x.origin)))).toBe(true);
      // (나) 재생 끝까지(패널을 닫아 재생 띠가 보이게): 두 프레임 → 끝 바로 앞으로 → 끝나는 프레임(한도 50 — 반복이 끝남)
      app.togglePanel(false);
      const total = app.playbackInfo()!.total;
      app.setSpeed(1000);
      app.togglePlay();
      const start = performance.now();
      frame(start + 100);
      frame(start + 200);
      const mid = app.playbackInfo()!;
      // 짧은 프로그램은 앞 두 프레임에 이미 끝났다(그때는 옮기지 않는다)
      if (app.state().playing) app.seek(Math.max(0, total - 0.01));
      let k = 0;
      while (app.state().playing && k < 50) frame(start + 300 + 250 * ++k);
      const strip = document.querySelector<HTMLElement>('.play-strip')!;
      expect([Number.isFinite(total), total >= 0, fin([mid.sec, mid.total]), app.state().playing, app.state().playSec, strip.hidden]).toEqual([true, true, true, false, total, false]);
      expect(strip.querySelector('.ps-time')!.textContent).toMatch(/^\d+:\d{2}(?:\.\d|:\d{2}) \/ \d+:\d{2}(?:\.\d|:\d{2})$/);
      if (c.id === '5a') expect([total, k]).toEqual([0, 0]);
      // (다) 회당 이송 F0.04는 0으로 뭉개지지 않는다(재생 띠 상태 — 마지막 이동)
      if (c.id === '5c') expect(strip.querySelector('.ps-state')!.textContent).toMatch(/F0\.04\(G95\)/);
      // 측정값(코어가 준 결과의 글 — 상태 막대)
      const ext = { '4a': 0.001, '4b': 1e9 }[c.id as '4a' | '4b'] ?? 10;
      v.measures[0]!({ a: [0, 0, 0], b: [ext, 0, 0], distance: ext, dx: ext, dy: 0, dz: 0 });
      expect(document.querySelector('.st-sel')!.textContent).toBe(`거리 ${fmtNum(ext)} mm · dx ${fmtNum(ext)} · dy 0 · dz 0`);
      // (나)·(다) 정보 탭
      app.togglePanel(true);
      window.opencadApp!.setPanelTab('info');
      expect(await until(() => !!document.querySelector('.panel-body .prop-row'))).toBe(true);
      const info = props();
      expect([!!info['범위 크기(급속 포함)'], /^\d+:\d{2}(?:\.\d|:\d{2})$/.test(info['예상 시간'] ?? '')]).toEqual([true, true]);
      if (c.id === '4a') expect([info['범위 크기(급속 포함)'], info['이송 길이']]).toEqual(['0.001 × 0 × 0 mm', '0.001 mm']);
      if (c.id === '4b') expect([info['범위 크기(급속 포함)'], info['예상 시간']]).toEqual(['1,000,000,000 × 0 × 6 mm', '16666:40:00']);
      // 그림 저장(4초 뒤 임시 주소 거두기는 가짜 시계로 — 시험 뒤에 남지 않게)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await app.savePng();
      const saved = toastText();
      vi.advanceTimersByTime(4000);
      vi.useRealTimers();
      expect(saved).toContain('지금 화면을 PNG로 저장했습니다.');
      expect([badText(), uncaught]).toEqual([[], []]);
      expect(performance.now() - t0).toBeLessThan(3000);
    });

  it('(마) X 1e7 근처 1 mm 안: 장면 끝점·측정 거리·구멍 점·고른 점 좌표(상태 막대·패널)·선분 강조·재생 표시가 0.001 mm 밑으로 맞고, 코드 줄 끝점 글도 그대로', async () => {
    const app = makeApp();
    expect(await app.openBuffer('far.nc', bytes(FAR))).toBe(true);
    frame(performance.now());
    const nc = app.doc!.nc!;
    const P = nc.moves.points;
    const pt = (i: number): V3 => [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!];
    // 이동 1 = 줄 4 「G1 X10000000.3 Y0.7」 (시작 (1e7, 0, -0.5) → 끝 (1e7 + 0.3, 0.7, -0.5))
    expect([nc.moves.line[1], pt(1), pt(2)]).toEqual([4, [1e7, 0, -0.5], [10000000.3, 0.7, -0.5]]);
    const cut = lastScene().lines.find((l) => l.id === 'nc-cut-1')!;
    const j = Array.from(cut.segmentIds!).indexOf(1);
    const a = worldEnd(cut, j, 0);
    const b = worldEnd(cut, j, 1);
    // 코어는 이 장면 좌표로 끝점을 붙잡고 거리를 잰다
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    expect([near(a, pt(1)), near(b, pt(2)), Math.abs(dist - Math.hypot(0.3, 0.7)) < 1e-6]).toEqual([true, true, true]);
    // 구멍 점도(해석기 구멍 표 — Float64)
    const top = parseGcode(FAR).holes.top;
    const holes = lastScene().points!.find((p) => p.id === 'nc-holes')!;
    const o = holes.origin ?? [0, 0, 0];
    expect(near([o[0] + holes.positions[0]!, o[1] + holes.positions[1]!, o[2] + holes.positions[2]!], [top[0]!, top[1]!, top[2]!])).toBe(true);
    // 고른 점(코어가 그 장면 좌표로 준 점) → 상태 막대·패널 아래 줄 좌표 글, 그 줄의 선분 강조(원점 + 위치)
    const pick = { kind: 'line', id: 'nc-cut-1', index: 1, point: b };
    viewer().picks[0]!(pick, { front: pick, clicks: 1, button: 0, pointerType: 'mouse' });
    expect(document.querySelector('.st-sel')!.textContent).toContain('10,000,000.3, 0.7, -0.5');
    expect(document.querySelector('.panel-foot')!.textContent).toContain('끝점 X 10,000,000.3 · Y 0.7 · Z -0.5 mm · 고른 점 10,000,000.3, 0.7, -0.5');
    const hi = viewer().segHi!;
    const ho = hi.opts.origin ?? [0, 0, 0];
    expect(near([ho[0]! + hi.positions![3]!, ho[1]! + hi.positions![4]!, ho[2]! + hi.positions![5]!], pt(2))).toBe(true);
    // 재생 표시: 이동 1의 가운데 시각 → 가운데 점
    const tl = nc.timeline;
    app.seek((tl[0]! + tl[1]!) / 2);
    expect(near(viewer().marker!, [10000000.15, 0.35, -0.5])).toBe(true);
    expect([badText(), uncaught]).toEqual([[], []]);
  });

  it('(라) 깎기: 원점에서 먼 프로그램·1e9 소재는 유한한 격자로 시작하고, 크기 0 소재는 이미 있는 소재 상자 오류 글', async () => {
    const app = makeApp();
    expect(await app.openBuffer('far.nc', bytes(FAR))).toBe(true);
    await app.setSim(true, { res: 256 });
    expect(await until(() => !!app.state().sim?.shown && !app.state().sim!.computing)).toBe(true);
    const sim = (lastScene().meshes ?? []).filter((m) => m.id.startsWith('sim-'));
    const grid = app.state().sim!.grid!;
    expect([sim.length > 0, sim.every((m) => fin(m.positions) && fin(m.origin)), fin(grid), grid[0] <= 257 && grid[1] <= 257]).toEqual([true, true, true, true]);
    await app.setSim(true, { stock: { min: [0, 0, -10], max: [1e9, 1e9, 0] } });
    expect(await until(() => !!app.state().sim?.shown && !app.state().sim!.computing)).toBe(true);
    const g2 = app.state().sim!.grid!;
    expect([fin(g2), g2[0] * g2[1] <= MAX_GRID_NODES]).toEqual([true, true]);
    await app.setSim(true, { stock: { min: [0, 0, 0], max: [10, 10, 0] } });
    expect(await until(() => toastText().includes('소재 상자가 올바르지 않습니다'))).toBe(true);
    expect([badText(), uncaught]).toEqual([[], []]);
  });
});
