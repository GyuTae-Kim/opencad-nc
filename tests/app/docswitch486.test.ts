// @vitest-environment jsdom
/**
 * 486차: 파일을 바꿀 때 문서마다 상태 — 485차(docswitch485)가 보지 못한 셋을 같은 틀로 진짜 앱에서 파일 A → 파일 B 차례로 센다.
 * 꼴마다 같은 앱에서 「A(상태 없음) → B」의 B 관찰과 「A(상태 만듦) → B」의 B 관찰이 같아야 한다 — A의 상태가 B에 걸리지 않고,
 * B의 단추·API 길로 다시 해 볼 때 A 값이 되살아나지 않는다. 꼴마다 A에서 상태가 실제로 생겼는지도 본다.
 * - 경고 줄 고름: 정보 탭 「해석 경고」 항목(panel-info warn-item — 같은 경고가 여러 줄이면 다시 누를 때 다음 줄로)을 누른 차례가 B에 남지 않는다.
 * - 코드 탭 고른 줄 표시: 코드 목록의 지금 줄 표시(panel.ts aria-current — 고른 줄)가 B에 A 줄로 남지 않는다.
 * - 측정 방향 잠금: 측정 모드를 켠 채 A에서 첫 점 뒤 화살표 잠금(앱 화살표 동작이 부르는 MeasureLock.arrow — 잠금은 코어 값)을 건 뒤
 *   B를 열면 잠금 안내(측정 띠 글)·앱 손잡이(MeasureLock 툴팁·알림·잠금 단추)가 B에 남지 않는다. 잠금·첫 점 자체는 코어가 새 장면에서 지운다
 *   (코어 Viewer3d.setScene — 가짜 뷰어가 흉내; 처음 셈은 가짜가 새 장면에서 측정을 남겨 잠금 'x'가 B에 보였다 — 가짜 몫이라 가정을 고침, 486차 진행 기록).
 * - 빼는 것: 코드 목록 스크롤 자리(jsdom은 배치가 없어 셀 수 없음), 485차가 센 꼴(고른 줄 상태·숨긴 묶음·측정 점·단면·패널 탭).
 * 실제 앱(jsdom)·가짜 뷰어·해석은 같은 스레드(parseForView — stale-doc246 꼴). 기다림은 마감 시간 안 조건(ci-guard 13번 — 고정 대기 0 ms, sleeps336 정적 합).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  type Section = { axis: string; t: number; flip: boolean } | null;
  class FakeViewer {
    static last: FakeViewer | null = null;
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    measureHoverSnap = null;
    measureHoverLock = null;
    measureInferenceLock: { kind: string; axis?: string } | null = null;
    measureLabelRect = null;
    keyboardCursor = null;
    viewCubeRect = null;
    current: unknown = null;
    section: Section = null;
    measureCbs: ((m: unknown) => void)[] = [];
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
    /** 코어처럼 측정을 끄면 점·끌어온 점·잠금을 푼다(measure-lock.ts 머리 주석 — 코어 규칙) */
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
      if (!on) this.clearMeasure();
    }
    /** 코어처럼 측정을 지우면 점·끌어온 점·잠금을 푼다 */
    clearMeasure(): void {
      this.measurePoints = [];
      this.measureTrackPoints = [];
      this.measureInferenceLock = null;
    }
    /** 코어 꼴: 축 이름이면 축 잠금, null이면 풂 */
    setMeasureInferenceLock(lock: string | { kind: string; axis?: string } | null): void {
      this.measureInferenceLock = lock == null ? null : typeof lock === 'string' ? { kind: 'axis', axis: lock } : { ...lock };
    }
    get measurePointCount(): number {
      return this.measurePoints.length;
    }
    get scene(): unknown {
      return this.current;
    }
    /** 코어처럼 새 장면은 측정 점·끌어온 점·잠금을 지운다(코어 Viewer3d.setScene — measurePts·inferLock·clearTrack); 앱이 쥔 안내·손잡이가 남는지를 센다 */
    setScene(s: unknown): void {
      this.current = s;
      this.clearMeasure();
    }
    onMeasure(cb: (m: unknown) => void): () => void {
      this.measureCbs.push(cb);
      return () => {};
    }
    getCamera(): object {
      return { cam: 1 };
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
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object, () => {}, []);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { toast } from '../../src/app/dom';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const PROGRAM_A = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
const PROGRAM_B = 'G21 G90 G17\nT2 M6\nS1200 M3\nG0 X0 Y0 Z5\nG1 Z-2 F80\nG1 X15 Y8\nG0 Z5\nM30\n';
/** 같은 깨진 블록(모르는 이름)이 두 줄 — 「읽을 수 없는 블록」 경고(A는 0부터 5·7줄, B는 4·7줄) */
const WARN_A = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X[ABC] Y5\nG1 X20\nG1 X[ABC] Y5\nG0 Z5\nM30\n';
const WARN_B = 'G21 G90 G17\nT2 M6\nS1200 M3\nG0 X0 Y0 Z5\nG1 X[ABC] Y5\nG1 Z-2 F80\nG1 X15 Y8\nG1 X[ABC] Y5\nG0 Z5\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const open = (app: NcViewerApp, name: string, text: string): Promise<boolean> => app.openBuffer(name, bytes(text));
const raw = (): InstanceType<typeof fake.FakeViewer> => fake.FakeViewer.last!;
const api = (): NonNullable<typeof window.opencadApp> => window.opencadApp!;
/** 앱의 측정 방향 잠금 손잡이(app.ts 화살표 동작 `a.type === 'lock'`이 부르는 함수) */
const mlockOf = (app: NcViewerApp): { arrow(axis: 'x' | 'y' | 'z' | null): void } | null =>
  (app as unknown as { mlock: { arrow(axis: 'x' | 'y' | 'z' | null): void } | null }).mlock;
/** 정보 탭 「해석 경고」 첫 항목(함께 연 파일 목록 job-files는 뺌) */
const warnBtn = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('.warn-list:not(.job-files) .warn-item');
/** 지금 줄 표시(aria-current="true")가 붙은 마디의 글 */
const currentRows = (): string[] => [...document.querySelectorAll('[aria-current="true"]')].map((e) => (e.textContent ?? '').trim());

// ───────────────────────── 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
async function until(cond: () => boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 0));
  }
  return true;
}
/** 프레임은 담아 두고, 코드 목록 그리기가 필요할 때만 몇 차례 돌린다(기다림 아님) */
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function flush(): void {
  for (let round = 0; round < 4 && frames.size > 0; round++) {
    const cbs = [...frames.values()];
    frames.clear();
    for (const cb of cbs) cb(performance.now());
  }
}

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — docswitch485와 같은 묶음)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => (frames.set(++frameId, cb), frameId));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  frames.clear();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

interface Case {
  /** 두 차례가 여는 A·B 글(없으면 PROGRAM_A·PROGRAM_B) */
  programs?: [string, string];
  /** 두 차례 모두 첫 A를 연 뒤 한 번(세션 값 — 측정 모드 등) */
  base?: (app: NcViewerApp) => Promise<void> | void;
  /** A에서 상태를 만든다 — 만들어졌으면 참 */
  make: (app: NcViewerApp) => Promise<boolean> | boolean;
  /** B에서 보이는 것(B의 단추·API 길로 다시 해 본 결과 포함) */
  see: (app: NcViewerApp) => Promise<object> | object;
  /** 상태 없이 연 B의 관찰이 가져야 할 꼴(시험 자체가 빈 견줌이 되지 않게) */
  plain?: object;
}

/** 정보 탭을 열고 경고 첫 항목을 누른 뒤 고른 줄 */
async function pressWarn(app: NcViewerApp): Promise<number | null> {
  api().setPanelTab('info');
  if (!(await until(() => !!warnBtn()))) return null;
  warnBtn()!.click();
  return app.state().selLine;
}

const CASES: [string, Case][] = [
  [
    '경고 줄 고름(정보 탭 해석 경고 — 다시 누르면 다음 줄) — B에서 같은 경고를 두 번 누름',
    {
      programs: [WARN_A, WARN_B],
      make: async (app) => (await pressWarn(app)) === 5,
      see: async (app) => {
        const first = await pressWarn(app);
        const item = warnBtn()?.textContent ?? null;
        const second = await pressWarn(app);
        return { found: first != null, item, first, second, tab: app.state().panelTab };
      },
      plain: { found: true, first: 4 },
    },
  ],
  [
    '코드 탭 고른 줄 표시(aria-current) — B에서 다른 줄을 고름',
    {
      make: () => {
        api().selectLine(6);
        api().setPanelTab('code');
        flush();
        return currentRows().some((t) => t.includes('G1 Y10'));
      },
      see: (app) => {
        api().setPanelTab('code');
        flush();
        const first = currentRows();
        api().selectLine(2);
        flush();
        return { first, after: currentRows(), sel: app.state().selLine };
      },
      plain: { sel: 2, after: expect.arrayContaining([expect.stringContaining('S1200 M3')]) },
    },
  ],
  [
    '측정 방향 잠금(측정 모드는 켠 채 — 첫 점 뒤 화살표로 X축 잠금)',
    {
      base: async (app) => {
        expect(await until(() => app.state().measureTools), '측정 도구 조각').toBe(true);
        app.toggleMeasure(true);
      },
      make: (app) => {
        raw().measurePoints = [{ point: [0, 0, -1] }];
        mlockOf(app)?.arrow('x');
        return app.state().measureLock?.lock === 'x';
      },
      see: (app) => ({
        lock: app.state().measureLock,
        measuring: app.state().measuring,
        points: raw().measurePointCount,
        bar: document.querySelector('.mb-text')?.textContent ?? null,
      }),
      plain: { measuring: true, points: 0 },
    },
  ],
];

describe('486차 파일을 바꿀 때 문서마다 상태(485차가 보지 못한 셋): A에서 만든 상태가 B에 걸리지 않는다', () => {
  it.each(CASES)('%s', async (_name, c) => {
    const [progA, progB] = c.programs ?? [PROGRAM_A, PROGRAM_B];
    const app = makeApp();
    // 첫 차례: A(상태 없음) → B
    expect(await open(app, 'a.nc', progA)).toBe(true);
    await c.base?.(app);
    expect(await open(app, 'b.nc', progB)).toBe(true);
    const plain = await c.see(app);
    if (c.plain) expect(plain, '상태 없이 연 B').toMatchObject(c.plain);
    // 둘째 차례: A(상태 만듦) → B(같은 글·다른 이름)
    expect(await open(app, 'a2.nc', progA)).toBe(true);
    expect(await c.make(app), 'A에서 상태가 생김').toBe(true);
    expect(await open(app, 'b2.nc', progB)).toBe(true);
    const after = await c.see(app);
    expect(after, 'A의 상태가 B에 걸리지 않음(상태 없이 연 B와 같음)').toEqual(plain);
    expect(uncaught).toEqual([]);
  });
});

describe('560차 앞 문서 이야기인 알림은 새 문서를 열거나 다시 읽으면 걷고, 문서와 상관없는 알림은 둔다', () => {
  const said = (): string[] => [...document.querySelectorAll('.toast')].map((e) => (e.firstChild?.textContent ?? '').trim());
  const WARN = /^해석 경고 \d+개/;
  const NONE = '이 줄은 이동을 만들지 않습니다.';

  it('경고 있는 문서 → 경고 없는 문서: 「해석 경고」·「이 줄은 이동을 만들지 않습니다.」는 사라지고 링크 복사 알림은 남는다', async () => {
    const app = makeApp();
    expect(await open(app, 'w.nc', WARN_A)).toBe(true);
    app.drawToLine(0);
    toast('링크를 복사했습니다.', 'info');
    expect(said()).toEqual([expect.stringMatching(WARN), NONE, '링크를 복사했습니다.']);
    expect(await open(app, 'b.nc', PROGRAM_B)).toBe(true);
    expect(said()).toEqual(['링크를 복사했습니다.']);
    // 새 문서의 경고는 그대로 뜬다(하나만)
    expect(await open(app, 'w2.nc', WARN_B)).toBe(true);
    expect(said()).toEqual(['링크를 복사했습니다.', expect.stringMatching(WARN)]);
    expect(uncaught).toEqual([]);
  });

  it('다시 읽기: 앞 결과의 알림은 걷고 「다시 읽었습니다」만, 그 알림도 새 문서를 열면 걷는다', async () => {
    const app = makeApp();
    expect(await open(app, 'w.nc', WARN_A)).toBe(true);
    await app.reparse({ ...app.doc!.ncOptions, dialect: 'haas' });
    expect(said()).toEqual(['w.nc: 다시 읽었습니다.']);
    expect(await open(app, 'b.nc', PROGRAM_B)).toBe(true);
    expect(said()).toEqual([]);
  });

  it('다른 파일을 열지 못한 오류는 그 뒤 새 문서를 열어도 남는다(다시 볼 곳이 없음 — 147차)', async () => {
    const app = makeApp();
    expect(await open(app, 'a.nc', PROGRAM_A)).toBe(true);
    expect(await open(app, 'x.nc', '')).toBe(false);
    const err = said();
    expect(err).toEqual([expect.stringMatching(/^x\.nc/)]);
    expect(await open(app, 'b.nc', PROGRAM_B)).toBe(true);
    expect(said()).toEqual(err);
  });
});
