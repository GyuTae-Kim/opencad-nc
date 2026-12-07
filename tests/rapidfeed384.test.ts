// @vitest-environment jsdom
/**
 * 384차: 정보 탭 「급속 속도(계산용)」 글 — 기계·읽기 설정에 넣은 급속 속도(시간 셈에 그대로 쓰는 값)를 정수로 반올림해 보이던 것.
 * 전에는 `fmtNum(st.rapidFeed, 0)`이라 12000.5 mm/분이 「12,001」, 2.5가 「3」, 0.5가 「1」, 인치 프로그램에 10000 mm/분을 준 값(시간 셈 393.7007874 inch/분)이
 * 「394」로 보였다(382·383차 이송·회전수 글과 같은 「보이는 값 ≠ 쓰는 값」 꼴). 이제 길이 자리(mm 셋째·인치 넷째 — fmtNum 기본)까지 — 기본값 10000·400은 그대로.
 * 실제 앱(jsdom·가짜 뷰어 — 해석은 워커와 같은 길 parseForView): 설정을 저장소에 둔 뒤 앱을 세워 G-code(mm·인치)·Heidenhain을 열고 정보 탭 글의 수가
 * 해석 결과 stats.rapidFeed를 그 자리로 반올림한 값과 같은지 본다. 기다림은 조건과 마감 시간(vi.waitFor — ci-guard 13번), 전역 가짜·저장소는 시험마다 되돌린다(340차).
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

const ROW = '급속 속도(계산용)';
const MM = 'G21 G90 G17\nG0 X0 Y0 Z5\nG0 X100\nG1 Z-1 F500\nG1 X0\nM30\n';
const INCH = 'G20 G90 G17\nG0 X0 Y0 Z0.2\nG0 X4\nG1 Z-0.05 F20\nG1 X0\nM30\n';
const HEID = '0 BEGIN PGM R MM\n1 TOOL CALL 1 Z S1000\n2 L X+0 Y+0 Z+5 R0 FMAX\n3 L X+100 FMAX\n4 L Z-1 F500\n5 L X+0\n6 END PGM R MM\n';

/** [이름, 파일 이름, 프로그램, 설정 급속 속도(mm/분 — null은 기본값), 정보 탭 글의 수, 길이 자리] */
const CASES: readonly (readonly [string, string, string, number | null, string, number])[] = [
  ['G-code mm 12000.5', 'a.nc', MM, 12000.5, '12,000.5', 3],
  ['G-code mm 2.5', 'a.nc', MM, 2.5, '2.5', 3],
  ['G-code mm 0.5', 'a.nc', MM, 0.5, '0.5', 3],
  ['G-code 인치 10000 mm/분(393.7007874 inch/분)', 'a.nc', INCH, 10000, '393.7008', 4],
  ['Heidenhain mm 12000.5', 'r.h', HEID, 12000.5, '12,000.5', 3],
  ['가드: G-code mm 기본값', 'a.nc', MM, null, '10,000', 3],
  ['가드: G-code 인치 기본값', 'a.nc', INCH, null, '400', 4],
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

describe('384차 정보 탭 급속 속도(계산용) 글', () => {
  it.each(CASES)('%s', async (_name, file, program, rapidMm, want, digits) => {
    if (rapidMm !== null) localStorage.setItem(SETTINGS_KEY, JSON.stringify({ rapidFeedMm: rapidMm }));
    document.body.innerHTML = '<div id="app"></div>';
    const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
    expect(await app.openBuffer(file, bytes(program))).toBe(true);
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    await vi.waitFor(
      () => {
        if (!props()[ROW]) throw new Error('정보 탭 급속 속도 줄이 아직 없음');
      },
      { timeout: 3000, interval: 5 },
    );
    const shown = props()[ROW]!;
    const used = app.doc!.nc!.stats.rapidFeed;
    const num = shown.split(' ')[0]!;
    // 글의 수 = 시간 셈에 쓰는 값을 길이 자리로 반올림한 수(쉼표 뺌)
    expect([num, Number(num.replace(/,/g, '')), uncaught], `「${shown}」 · 시간 셈 값 ${used}`).toEqual([want, Number(used.toFixed(digits)), []]);
  });
});
