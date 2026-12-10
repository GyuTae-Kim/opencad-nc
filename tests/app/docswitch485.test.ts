// @vitest-environment jsdom
/**
 * 485차: 파일을 바꿀 때 문서마다 상태 — 480차가 코드 읽기로만 「문서마다」라 한 상태를 진짜 앱으로 파일 A → 파일 B 차례로 센다.
 * 꼴마다 같은 앱에서 「A(상태 없음) → B」의 B 관찰과 「A(상태 만듦) → B」의 B 관찰이 같아야 한다 — A의 상태가 B에 걸리지 않고,
 * B의 단추·API 길로 다시 켤 때 A 값이 되살아나지 않는다(STEP 470차 「다른 길로 켤 때 남은 기억」 꼴). 꼴마다 A에서 상태가 실제로 생겼는지도 본다.
 * - 고른 줄·3D 강조(selLine·highlight — 문서 필드), 숨긴 묶음(hiddenGroups — 문서 필드), 측정 점·측정 띠(applyDoc가 측정 기록을 지움),
 *   단면(코어가 새 장면에서 끄고 알림 — 가짜 뷰어가 흉내; 축 단추로 다시 켤 때 위치는 앱이 코어의 지금 값으로만 정함), 패널 탭(문서 필드).
 * - 고친 것: 단면이 꺼지면(새 문서에서 꺼짐 포함) 막힌 위치 막대를 다시 켤 자리(만들 때 값)로 — 전에는 앞 파일 단면 자리(예: 30%)에 남아
 *   다음 파일의 꺼진 막대가 그 자리를 보이다가 축을 누르면 가운데로 켜졌다(app.ts renderSection).
 * - 빼는 것: 찾을 글·재생 속도·설정(앱 전체 세션 값 — 307차), 측정 방향 잠금(잠금 자체는 코어 값).
 * - 두 차례가 같은 파일 이름을 다시 열지 않게 둘째 차례는 다른 이름(같은 글)으로 연다(이름으로 문서를 되살리는 길이 있어도 B 자기 상태가 섞이지 않게).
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
    measureInferenceLock = null;
    measureLabelRect = null;
    keyboardCursor = null;
    viewCubeRect = null;
    current: unknown = null;
    section: Section = null;
    /** 지금 장면(setScene)이 올라온 뒤 앱이 부른 묶음 보이기·강조 */
    groupCalls: [string, boolean][] = [];
    highlights: unknown[] = [];
    measureCbs: ((m: unknown) => void)[] = [];
    sectionCbs: ((s: Section) => void)[] = [];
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
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return this.current;
    }
    /** 코어처럼 새 장면은 단면을 끄고 알린다(앱 renderSection 주석 — 「새 문서에서 꺼짐」) */
    setScene(s: unknown): void {
      this.current = s;
      this.groupCalls = [];
      this.highlights = [];
      if (this.section) {
        this.section = null;
        this.tell();
      }
    }
    setGroupVisible(g: string, on: boolean): void {
      this.groupCalls.push([g, on]);
    }
    highlight(ids: unknown): void {
      this.highlights.push(ids);
    }
    onMeasure(cb: (m: unknown) => void): () => void {
      this.measureCbs.push(cb);
      return () => {};
    }
    onSectionChange(cb: (s: Section) => void): () => void {
      this.sectionCbs.push(cb);
      return () => {};
    }
    /** 뒤집기를 주지 않으면 거짓(코어의 뒤집기 기억은 코어 몫 — 여기서는 앱이 넘기는 값만 본다) */
    setSectionAxis(axis: string, t: number, opts: { flip?: boolean } = {}): void {
      this.section = { axis, t, flip: opts.flip ?? false };
      this.tell();
    }
    setSection(s: Section): void {
      this.section = s ? { ...s } : null;
      this.tell();
    }
    tell(): void {
      for (const cb of this.sectionCbs) cb(this.section ? { ...this.section } : null);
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
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const PROGRAM_A = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
const PROGRAM_B = 'G21 G90 G17\nT2 M6\nS1200 M3\nG0 X0 Y0 Z5\nG1 Z-2 F80\nG1 X15 Y8\nG0 Z5\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const open = (app: NcViewerApp, name: string, text: string): Promise<boolean> => app.openBuffer(name, bytes(text));
/** 측정 결과 하나(코어 MeasureResult 꼴 — stale-doc246과 같음) */
const MEAS = { a: [0, 0, -1], b: [20, 0, -1], distance: 20, dx: 20, dy: 0, dz: 0 };
const raw = (): InstanceType<typeof fake.FakeViewer> => fake.FakeViewer.last!;
const api = (): NonNullable<typeof window.opencadApp> => window.opencadApp!;

type Sec = { btn: HTMLButtonElement; axes: { axis: string | null; el: HTMLButtonElement }[]; range: HTMLInputElement; flip: HTMLButtonElement; val: HTMLSpanElement };
const secOf = (app: NcViewerApp): Sec => (app as unknown as { sec: Sec }).sec;
/** 단면 UI(단추·축 단추·슬라이더·뒤집기·값 글) */
const secUi = (app: NcViewerApp): object => {
  const s = secOf(app);
  return { btn: s.btn.outerHTML, axes: s.axes.map((a) => a.el.outerHTML), range: [s.range.value, s.range.outerHTML], flip: s.flip.outerHTML, val: s.val.textContent };
};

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
/** 프레임은 돌리지 않고 담아 둔다 */
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — stale-doc246과 같은 묶음)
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
  /** 두 차례 모두 첫 A를 연 뒤 한 번(세션 값 — 측정 모드 등) */
  base?: (app: NcViewerApp) => Promise<void> | void;
  /** A에서 상태를 만든다 — 만들어졌으면 참 */
  make: (app: NcViewerApp) => Promise<boolean> | boolean;
  /** B에서 보이는 것(B의 단추·API 길로 다시 켜 본 결과 포함) */
  see: (app: NcViewerApp) => Promise<object> | object;
  /** 상태 없이 연 B의 관찰이 가져야 할 꼴(시험 자체가 빈 견줌이 되지 않게) */
  plain?: object;
}

const CASES: [string, Case][] = [
  [
    '고른 줄·3D 강조(selLine·highlight) — B에서 다음 줄로(stepMove)',
    {
      make: (app) => {
        api().selectLine(6);
        return app.state().selLine === 6;
      },
      see: (app) => {
        // 강조는 가짜 뷰어가 마지막 장면을 받은 뒤 부름만 담는다(앱이 문서를 올린 뒤 장면을 다시 올리면 「부름 없음」 — 두 차례 견줌에만 쓴다)
        const first = { sel: app.state().selLine, hl: raw().highlights.at(-1) ?? '부름 없음' };
        api().stepMove(1);
        return { ...first, step: app.state().selLine };
      },
      plain: { sel: -1 },
    },
  ],
  [
    '숨긴 묶음(hiddenGroups) — B에서 다른 묶음을 끔',
    {
      make: (app) => {
        app.setGroupVisible('rapid', false);
        return app.doc!.hiddenGroups.has('rapid') && raw().groupCalls.some(([g, on]) => g === 'rapid' && !on);
      },
      see: (app) => {
        const first = { hidden: [...app.doc!.hiddenGroups], calls: raw().groupCalls.slice() };
        app.setGroupVisible('feed', false);
        return { ...first, again: [...app.doc!.hiddenGroups] };
      },
      plain: { hidden: [], calls: [], again: ['feed'] },
    },
  ],
  [
    '측정 점·측정 띠(측정 모드는 켠 채)',
    {
      base: async (app) => {
        expect(await until(() => app.state().measureTools), '측정 도구 조각').toBe(true);
        app.toggleMeasure(true);
      },
      make: (app) => {
        for (const cb of raw().measureCbs) cb({ ...MEAS });
        return !!app.doc!.measure;
      },
      see: (app) => ({ measure: app.doc!.measure, measuring: app.state().measuring, lock: app.state().measureLock, bar: document.querySelector('.mb-text')?.textContent ?? null }),
      plain: { measure: null, measuring: true },
    },
  ],
  [
    '단면(축·위치·뒤집기) — B에서 축 단추로 다시 켬',
    {
      make: async (app) => {
        api().setSection('x', 0.3, true);
        return until(() => {
          const s = app.state().section;
          return s?.axis === 'x' && s.t === 0.3 && s.flip === true;
        });
      },
      see: async (app) => {
        const first = { section: app.state().section, ui: secUi(app) };
        secOf(app).axes.find((a) => a.axis === 'x')!.el.click();
        const on = await until(() => !!app.state().section);
        return { ...first, on, again: app.state().section };
      },
      plain: { section: null, on: true, again: { axis: 'x', t: 0.5, flip: false } },
    },
  ],
  [
    '패널 탭(panelTab)',
    {
      make: (app) => {
        const t = app.state().panelTab === 'code' ? 'info' : 'code';
        api().setPanelTab(t);
        return app.state().panelTab === t;
      },
      see: (app) => ({ tab: app.state().panelTab }),
    },
  ],
];

describe('485차 파일을 바꿀 때 문서마다 상태: A에서 만든 상태가 B에 걸리지 않고 B에서 다시 켤 때 되살아나지 않는다', () => {
  it.each(CASES)('%s', async (_name, c) => {
    const app = makeApp();
    // 첫 차례: A(상태 없음) → B
    expect(await open(app, 'a.nc', PROGRAM_A)).toBe(true);
    await c.base?.(app);
    expect(await open(app, 'b.nc', PROGRAM_B)).toBe(true);
    const plain = await c.see(app);
    if (c.plain) expect(plain, '상태 없이 연 B').toMatchObject(c.plain);
    // 둘째 차례: A(상태 만듦) → B(같은 글·다른 이름)
    expect(await open(app, 'a2.nc', PROGRAM_A)).toBe(true);
    expect(await c.make(app), 'A에서 상태가 생김').toBe(true);
    expect(await open(app, 'b2.nc', PROGRAM_B)).toBe(true);
    const after = await c.see(app);
    expect(after, 'A의 상태가 B에 걸리지 않음(상태 없이 연 B와 같음)').toEqual(plain);
    expect(uncaught).toEqual([]);
  });
});
