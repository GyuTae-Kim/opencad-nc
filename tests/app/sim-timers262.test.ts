// @vitest-environment jsdom
/**
 * 262차(CI — PR #307 시험 조각 1/3): 깎기 탭(SimView)을 켠 시험이 끝난 뒤 기다리던 장면 올리기 시계가 울려 「ReferenceError: document is not defined」
 * (refreshScene → fail → showError → redrawTab — tests/app/extreme-values251.test.ts에서 남음, 254차 sim.test #299와 같은 꼴)로 시험 594개가 모두 통과하고도 처리되지 않은
 * 오류 하나로 조각이 실패했다. 정리는 공용 도우미 tests/app/sim-timers.ts useSimTimers()(시험 끝 비우기·파일 끝 다시 걸지 않기)로 모은다.
 * - 소스 글: 실제 앱(new NcViewerApp)을 만들고 깎기 탭을 켜는 꼴(setSim(·SimView·'sim' 탭)이 든 시험 파일은 모두 그 도우미를 맨 위에서 부른다 — 빠진 파일 목록 전체를 메시지로.
 *   도우미가 기대는 이름(app.ts ensureSim — SimView를 만드는 한 길, sim.ts refreshTimer·scheduleRefresh)이 그대로인지도.
 * - 실제 앱(jsdom): 깎기를 켜며 장면 올리기 시계를 건 앱에서 도우미가 그 시계를 비우고(시험 끝), 파일 끝처럼 닫으면 다시 걸지 않는다.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), 깎기 워커는 아무 일도 하지 않는 칸(계산 중으로 남음), rAF는 돌리지 않음. 기다림은 마감 시간 조건(ci-guard 13번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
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
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

const timers = useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
function testFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? testFiles(`${dir}/${n}`) : n.endsWith('.test.ts') ? [`${dir}/${n}`] : []));
}
/** 실제 앱을 만들고 깎기 탭을 켜는 꼴(setSim 부름·SimView·'sim' 탭 글) */
const MAKES_APP = /new NcViewerApp\(/;
const OPENS_SIM = /setSim\(|SimView|'sim'/;
const IMPORTS = /^import \{ useSimTimers \} from '\.\/sim-timers';$/m;
const CALLS = /^(?:const \w+ = )?useSimTimers\(\);$/m;

describe('262차 깎기 탭 장면 올리기 시계 정리 — 소스 글', () => {
  it('실제 앱을 만들고 깎기 탭을 켜는 시험 파일은 모두 맨 위에서 useSimTimers()를 부른다(빠진 파일 전체를 메시지로)', () => {
    const opens = testFiles('tests').filter((f) => {
      const t = read(f);
      return MAKES_APP.test(t) && OPENS_SIM.test(t);
    });
    const missing = opens.filter((f) => {
      const t = read(f);
      return !(IMPORTS.test(t) && CALLS.test(t));
    });
    expect(missing, `useSimTimers()를 부르지 않는 깎기 탭 시험 파일 ${missing.length}/${opens.length}`).toEqual([]);
    // 262차에 센 수(sim-timers262 자신 포함 25) — 늘면 그 파일도 위 규칙을 지켜야 통과한다
    expect(opens.length).toBeGreaterThanOrEqual(25);
  });

  it('도우미가 기대는 이름: SimView는 app.ts ensureSim 한 곳에서만 만들고, 장면 올리기 시계는 sim.ts refreshTimer(scheduleRefresh가 건다)', () => {
    const app = read('src/app/app.ts');
    expect(app).toMatch(/^ {2}private ensureSim\(\): Promise<SimView> \{$/m);
    function srcTs(dir: string): string[] {
      return readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? srcTs(`${dir}/${n}`) : n.endsWith('.ts') ? [`${dir}/${n}`] : []));
    }
    const news = srcTs('src').flatMap((f) => (read(f).match(/new (?:m\.)?SimView\(/g) ?? []).map(() => f));
    // 615차: sim.ts aside — 켜지 않고 셈만 하는 곁의 것(장면을 올리지 않아 시계도 걸지 않음)
    expect(news).toEqual(['src/app/app.ts', 'src/app/sim.ts']);
    const sim = read('src/app/sim.ts');
    expect(sim).toMatch(/^ {2}private refreshTimer = 0;$/m);
    expect(sim).toMatch(/^ {2}private scheduleRefresh\(soon = false\): void \{$/m);
    expect(sim.match(/this\.refreshTimer = window\.setTimeout\(/g)?.length).toBe(2);
  });
});

// ───────────────────────── 실제 앱(jsdom) ─────────────────────────

const PROGRAM = 'G21 G90\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG0 Z5\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 조건을 마감 시간까지 기다린다(ci-guard 13번) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** 깎기 워커 대신: 아무 일도 하지 않는다(계산 중으로 남음 — 장면 올리기 시계만 본다) */
class IdleWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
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
  vi.stubGlobal('Worker', IdleWorker);
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('262차 깎기 탭 장면 올리기 시계 정리 — 실제 앱', () => {
  it('깎기를 켜며 건 장면 올리기 시계를 도우미가 비우고(시험 끝), 파일 끝처럼 닫으면 그 SimView는 다시 걸지 않는다', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
    expect(await app.openBuffer('sim262.nc', bytes(PROGRAM))).toBe(true);
    expect(await until(() => app.state().parsed)).toBe(true);
    expect(timers.pending()).toBe(0);
    // 공구 경로 보이기를 바꾸며 켜면 장면 전체 다시 올리기 시계(0 ms)를 건다 — 고치기 전 extreme-values251 끝에 남던 꼴
    await app.setSim(true, { paths: false });
    expect(app.state().sim?.on).toBe(true);
    expect(timers.pending()).toBe(1);
    expect(timers.clear()).toBe(1);
    expect(timers.pending()).toBe(0);
    // 시험 안에서는 앱 동작 그대로 다시 건다
    await app.setSim(true, { paths: true });
    expect(timers.pending()).toBe(1);
    // 파일 끝(afterAll)과 같은 닫기: 비우고, 그 뒤에 온 일(늦은 워커 알림 등)은 시계를 걸지 않는다
    expect(timers.clear(true)).toBe(1);
    await app.setSim(true, { paths: false });
    expect(timers.pending()).toBe(0);
  });
});
