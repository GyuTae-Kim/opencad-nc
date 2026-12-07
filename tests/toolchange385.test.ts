// @vitest-environment jsdom
/**
 * 385차: 정보 탭 「공구 교환 시간」 행 — 공구 교환 시간 합이 0보다 클 때만 그리는 행인데 글은 formatDuration(0.1초 반올림)이라,
 * 기계·읽기 설정 공구 교환 시간 0.02초 × 교환 1번(합 0.02초)이면 행은 나오는데 글이 「0:00.0」 — 0이 아닌 값을 0으로 보이던 것(SKP 399차 꼴).
 * 이제 0.1초 반올림이 0이 되는 합(0.05초 밑)만 첫 유효 자리까지 소수를 늘린다(0.02 → 「0:00.02」, 0.004 → 「0:00.004」; 아홉째 자리 밑은 「< 0:00.000000001」).
 * 0.05초부터는 전과 같은 formatDuration 글(가드).
 * 실제 앱(jsdom·가짜 뷰어 — 해석은 워커와 같은 길 parseForView): 설정을 저장소에 둔 뒤 앱을 세워 G-code·Heidenhain을 열고 정보 탭 글을 본다.
 * 기다림은 조건과 마감 시간(vi.waitFor — ci-guard 13번), 전역 가짜·저장소는 시험마다 되돌린다(340차).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    current: unknown = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get scene(): unknown {
      return this.current;
    }
    setScene(s: unknown): void {
      this.current = s;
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
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../src/app/app';
import { RecentStore } from '../src/app/recent';
import { SETTINGS_KEY } from '../src/app/settings';
import { memoryBackend } from './app/recent-memory';

const ROW = '공구 교환 시간';
const ONE = 'G21 G90 G17\nT1 M6\nG0 X0 Y0 Z5\nG1 Z-1 F500\nG1 X10\nM30\n';
const TWO = 'G21 G90 G17\nT1 M6\nG0 X0 Y0 Z5\nG1 Z-1 F500\nG1 X10\nG0 Z5\nT2 M6\nG1 Z-1 F500\nG1 X0\nM30\n';
const HEID = '0 BEGIN PGM R MM\n1 TOOL CALL 1 Z S1000\n2 L X+0 Y+0 Z+5 R0 FMAX\n3 L Z-1 F500\n4 L X+10\n5 END PGM R MM\n';

/** [이름, 파일 이름, 프로그램, 설정 공구 교환 시간(초 — null은 설정 없음), 교환 수, 정보 탭 글(null은 행 없음)] */
const CASES: readonly (readonly [string, string, string, number | null, number, string | null])[] = [
  ['G-code 0.02초 × 1', 'a.nc', ONE, 0.02, 1, '0:00.02'],
  ['G-code 0.02초 × 2', 'a.nc', TWO, 0.02, 2, '0:00.04'],
  ['G-code 0.004초 × 1', 'a.nc', ONE, 0.004, 1, '0:00.004'],
  ['G-code 0.049초 × 1', 'a.nc', ONE, 0.049, 1, '0:00.05'],
  ['Heidenhain 0.03초 × 1', 'r.h', HEID, 0.03, 1, '0:00.03'],
  ['G-code 1e-300초 × 1(아홉째 자리 밑)', 'a.nc', ONE, 1e-300, 1, '< 0:00.000000001'],
  ['가드: G-code 0.06초 × 1', 'a.nc', ONE, 0.06, 1, '0:00.1'],
  ['가드: G-code 1.5초 × 2', 'a.nc', TWO, 1.5, 2, '0:03.0'],
  ['가드: G-code 75초 × 1', 'a.nc', ONE, 75, 1, '1:15.0'],
  ['가드: 설정 없음 — 행 없음', 'a.nc', ONE, null, 1, null],
];

const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 정보 탭의 이름 → 값 */
const props = (): Record<string, string> =>
  Object.fromEntries([...document.querySelectorAll('.panel-body .prop-row')].map((r) => [r.querySelector('.k')?.textContent ?? '', r.querySelector('.v')?.textContent ?? '']));

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../src/app/viewer-ui');
  await import('../src/app/panel-info');
  await import('../src/app/notices');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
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
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('385차 정보 탭 공구 교환 시간 글', () => {
  it.each(CASES)('%s', async (_name, file, program, sec, changes, want) => {
    if (sec !== null) localStorage.setItem(SETTINGS_KEY, JSON.stringify({ toolChangeSec: sec }));
    document.body.innerHTML = '<div id="app"></div>';
    const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
    expect(await app.openBuffer(file, bytes(program))).toBe(true);
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    await vi.waitFor(
      () => {
        if (!props()['예상 시간']) throw new Error('정보 탭 예상 시간 줄이 아직 없음');
      },
      { timeout: 3000, interval: 5 },
    );
    const st = app.doc!.nc!.stats;
    // 시간 셈의 합 = 설정 × 교환 수(행이 그 합을 보인다)
    expect([st.toolChanges, st.toolChangeTime]).toEqual([changes, (sec ?? 0) * changes]);
    expect([props()[ROW] ?? null, uncaught], `공구 교환 시간 합 ${st.toolChangeTime}`).toEqual([want, []]);
  });
});
