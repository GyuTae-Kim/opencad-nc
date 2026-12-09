// @vitest-environment jsdom
/**
 * 465차: 누른 경고의 다음 차례(panel.ts `warnNext` — 경고 글 → 그 경고가 난 줄 차례)가 새 문서로 이어졌다(README 246차 줄 「고르지 않음」).
 * 문서 A에서 같은 글 경고(줄 둘 이상)를 한 번 누른 뒤 같은 글 경고가 있는 문서 B를 열고 처음 누르면 B의 첫 줄이 아니라
 * A에서 이어진 차례의 줄(둘째 줄)로 갔다 — 사용자에게는 엉뚱한 줄.
 * 고침: 경고 목록 출처(doc.nc ?? doc.mpr)가 바뀌면 차례를 비운다(같은 파일 `warnLinesFor` 꼴). 같은 문서에서 거듭 누르면 전처럼 차례대로 돈다(대조).
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), 고른 줄은 앱 `selectLine`의 첫 인자로 본다(패널이 `host.selectLine`을 부름).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePts = 0;
    measurePoints: number[][] = [];
    measureTrackPoints: number[][] = [];
    measureHoverSnap: unknown = null;
    measureHoverLock: unknown = null;
    measureInferenceLock: unknown = null;
    measureLabelRect = null;
    keyboardCursor: unknown = null;
    viewCubeRect = null;
    viewCubeSize = 112;
    gridVisible = true;
    viewCubeVisible = true;
    axesVisible = true;
    section = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      this.canvas.setAttribute('aria-label', '3D 보기');
      wrap.append(this.canvas);
      host.append(wrap);
      // 앱이 부르는 나머지(setScene·highlight·setMarker…)는 아무 일도 하지 않는다
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return this.measurePts;
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    handleKey(): boolean {
      return false;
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
vi.mock('../src/app/client', async () => {
  const { parseForView } = await import('../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      return parseForView(name, new Uint8Array(data.slice(0)), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../src/app/app';
import { loadPanelInfo } from '../src/app/panel';
import { RecentStore } from '../src/app/recent';
import { memoryBackend } from './app/recent-memory';
import { useSimTimers } from './app/sim-timers';

// 앱이 깎기 조각을 받을 수 있어 시험 끝에 그 시계를 비운다(ci-guard 18번 — 깎기는 켜지 않는다)
useSimTimers();

interface WarnItem {
  text: string;
  line: number;
  lines: number[];
}
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 같은 글 경고(G68에 각도 R 없음)가 두 줄에 나는 프로그램 — lead 줄만큼 앞에 급속 줄을 더해 경고 줄 자리를 바꾼다 */
const program = (lead: number): string =>
  [
    'G21 G90 G17',
    ...Array.from({ length: lead }, (_, i) => `G0 X${i + 1} Y0`),
    'G0 X0 Y0 Z5',
    'G68 X0 Y0',
    'G1 Z-1 F100',
    'G1 X10',
    'G69',
    'G68 X0 Y0',
    'G1 Y10',
    'G69',
    'G0 Z5',
    'M30',
  ].join('\n') + '\n';

let app: NcViewerApp;
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각과 정보 탭 조각을 미리 받아 둔다(ci-guard 5번 — 파일 끝 뒤 모듈 평가 막기)
  await import('../src/app/viewer-ui');
  await import('../src/app/measure-tools');
  await import('../src/app/notices');
  await import('../src/app/sim');
  await loadPanelInfo();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝: 스텁을 되돌린다(ci-guard 19번 — 앱 시계는 setupFiles·useSimTimers가 비운다)
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** 앱을 세운다 — jsdom에 없는 matchMedia·ResizeObserver와 rAF는 interrupt317 꼴로 스텁(rAF는 부르지 않고 번호만) */
function makeApp(): void {
  let raf = 0;
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', () => ++raf);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 지금 패널 문서의 경고 항목 */
function items(): WarnItem[] {
  const d = (app.panel as unknown as { doc: { nc?: { warnItems?: WarnItem[] }; mpr?: { warnItems?: WarnItem[] } } | null }).doc;
  return [...(d?.nc?.warnItems ?? d?.mpr?.warnItems ?? [])];
}
/** 줄 둘 이상에 난 같은 글 경고 */
const multi = (list: WarnItem[]): WarnItem[] => list.filter((w) => w.lines.length >= 2);
/** 경고 목록에서 그 경고를 누른 것처럼 패널 gotoWarning을 부르고 고른 줄(selectLine 첫 인자)을 돌려준다 */
function press(w: WarnItem): number {
  const spy = vi.spyOn(app, 'selectLine');
  app.panel.gotoWarning(w);
  const line = spy.mock.calls.at(-1)?.[0];
  spy.mockRestore();
  return line ?? -99;
}

describe('465차 누른 경고의 다음 차례 — 새 문서로 이어지지 않음', () => {
  it('문서 A에서 한 번 누른 뒤 문서 B를 열고 처음 누르면 B의 첫 줄(이어서 둘째 줄)', async () => {
    makeApp();
    expect(await app.openBuffer('a465.nc', bytes(program(0)))).toBe(true);
    const a = multi(items());
    expect(a.length).toBeGreaterThan(0);
    const wa = a[0]!;
    expect(press(wa)).toBe(wa.lines[0]);

    expect(await app.openBuffer('b465.nc', bytes(program(3)))).toBe(true);
    const wb = multi(items()).find((w) => w.text === wa.text);
    expect(wb).toBeTruthy();
    expect(wb!.lines).not.toEqual(wa.lines);
    expect(press(wb!)).toBe(wb!.lines[0]);
    expect(press(wb!)).toBe(wb!.lines[1]);
  });

  it('대조: 같은 문서에서 거듭 누르면 첫 줄 → 둘째 줄 → … → 다시 첫 줄로 돈다', async () => {
    makeApp();
    expect(await app.openBuffer('c465.nc', bytes(program(1)))).toBe(true);
    const w = multi(items())[0];
    expect(w).toBeTruthy();
    const got = Array.from({ length: w!.lines.length + 1 }, () => press(w!));
    expect(got).toEqual([...w!.lines, w!.lines[0]]);
  });
});
