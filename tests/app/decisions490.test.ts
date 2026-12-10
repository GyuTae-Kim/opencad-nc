// @vitest-environment jsdom
/**
 * 490차: 사용자 결정(12-10 — 488차 결정 거리 모음의 리드 추천안) 가운데 고치는 셋을 진짜 앱(jsdom·가짜 뷰어·같은 스레드 해석)으로 센다 — 꼴마다 따로.
 * - Haas G150: 처음 돈 부프로그램의 이동이 40개를 넘으면 알림 한 번(그림은 그대로 — 이동을 자르지 않음, 층마다 되풀이 0).
 * - MPR KA: 넘친 X·Y가 앞 값으로 바뀌어 길이 0이 된 호는 「값이 너무 큼」 하나(「호 중심을 정할 수 없어」를 겹쳐 내지 않음 — 같은 까닭 둘 0).
 * - Heidenhain SCL 0: 그 값만 무시하고 앞 배율 그대로 두되 이미 있는 틀 「CYCL DEF {0}은(는) 지원하지 않음」으로 알림(전에는 말없이 앞 배율).
 * 대조: 이동 40개(한도 알림 0)·한도 안 길이 0 KA(「호 중심」 그대로)·넘친 X지만 길이가 남은 KA(「반원」 그대로)·SCL 0.5(알림 0).
 * 실제 앱이 보이는 경고(문서 장면의 경고 글 — 경고 목록·상태의 경고 수가 쓰는 것)를 본다. 기다림은 openBuffer 끝(고정 대기 0).
 */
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
    current: unknown = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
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
    setScene(s: unknown): void {
      this.current = s;
    }
    onMeasure(): () => void {
      return () => {};
    }
    onSectionChange(): () => void {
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
import { RecentStore } from '../../src/app/recent';
import { PANEL_TOO_BIG } from '../../src/expr';
import { translate } from '../../site/i18n.mjs';
import { memoryBackend } from './recent-memory';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
type Doc = { scene: { warnings?: string[]; bounds?: { min: number[]; max: number[] } } };
const docOf = (app: NcViewerApp): Doc => (app as unknown as { doc: Doc }).doc;
/** 앱이 보이는 경고(줄 머리 뺌 — 같은 글이 여러 번이면 「(모두 n번)」이 붙은 한 줄) */
const warns = (app: NcViewerApp): string[] => (docOf(app).scene.warnings ?? []).map((w) => w.replace(/^\d+번 줄: /, ''));
const times = (ws: readonly string[], note: string): number => ws.filter((w) => w.includes(note)).length;

// ───────────────────────── Haas G150 ─────────────────────────
const LIMIT = 'G150 범용 포켓: 부프로그램 이동이 40개를 넘음 — 제어기 한도 밖, 이동은 모두 그림';
const IJ_NOTE = 'G150 범용 포켓: I·J 거친 깎기와 K 다듬질 여유는 그리지 않고 층마다 포켓 윤곽만 그림';
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
/** 이동 n개 윤곽 부프로그램(467차 꼴): 첫 이동 = 시작 구멍 (0, 0) → 가장자리 (10, 0), 그 뒤 반지름 10 정(n − 1)각형을 돌아 (10, 0)에서 끝 */
const sub = (n: number): string => {
  const k = n - 1;
  const rows = ['N100 G1 X10 Y0'];
  for (let j = 1; j < k; j++) rows.push(`X${r3(10 * Math.cos((2 * Math.PI * j) / k))} Y${r3(10 * Math.sin((2 * Math.PI * j) / k))}`);
  rows.push('X10 Y0', 'M99');
  return rows.join('\n');
};
/** 층 하나(R1 − Q3 = −2 = Z), z·words로 층 수·I·J를 바꿈 */
const pocket = (n: number, words = '', z = '-2'): string => `G21 G17 G90\nG0 X0 Y0 Z5\nG150 X0 Y0 Z${z} Q3 R1${words} P100 F200\nG0 Z20\nM30\n${sub(n)}\n`;

// ───────────────────────── MPR KA ─────────────────────────
const MPR_HEAD = `[H\nVERSION="4.0 Alpha"\nINCH="0"\n<100 \\WerkStck\\\nLA="200"\nBR="100"\nDI="19"\n`;
const SMALL = '호 반지름 R이 두 점 거리의 절반보다 작음 — 반원으로 그림';
const NOCENTER = '호 중심을 정할 수 없어 직선으로 그림';
/** 1e16 — 판재 값 한도(1e7)를 넘는 값 */
const BIG = '10000000000000000';
/** (0,0)에서 (x,y)로 가는 KA 하나(478차 꼴) */
const ka = (x: string, r: string, y = '0'): string => `${MPR_HEAD}]1\n$E0\nKP\nX=0\nY=0\nZ=19\n\n$E1\nKA\nX=${x}\nY=${y}\nDS=0\nR=${r}\n!\n`;
const tooBig = (ws: readonly string[]): number => ws.filter((w) => w.includes(` X 식 "${BIG}"`) && w.includes(PANEL_TOO_BIG)).length;

// ───────────────────────── Heidenhain SCL ─────────────────────────
const SCL0 = 'CYCL DEF 11.1 SCL0은(는) 지원하지 않음';
const heid = (v: string[]): string =>
  ['BEGIN PGM P MM', 'L X+0 Y+0 Z+5 FMAX', ...v, 'L Z-1 F100', 'L X+10', 'L Y+10', 'L X+0', 'L Y+0', 'L Z+5 FMAX', 'END PGM P MM'].map((s, i) => `${i} ${s}`).join('\n') + '\n';
const box = (app: NcViewerApp): number[] => {
  const b = docOf(app).scene.bounds!;
  return [...b.min, ...b.max].map((n) => Number(n.toFixed(6)));
};
const BASE = [0, 0, -1, 10, 10, 5];

// ───────────────────────── 앱 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

/** 새 앱에서 파일 하나를 연다(열렸는지·문서 이름까지 확인) */
async function view(name: string, text: string): Promise<NcViewerApp> {
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
  expect(await app.openBuffer(name, bytes(text)), `${name} 열림`).toBe(true);
  expect(app.state().docName).toBe(name);
  return app;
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
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  expect(uncaught).toEqual([]);
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('490차 3 — Haas G150 부프로그램 이동 40개 한도(진짜 앱)', () => {
  it('A1 이동 40개 — 한도 알림 0(I·J 없음 알림 하나 그대로)', async () => {
    const ws = warns(await view('p40.nc', pocket(40)));
    expect(ws).toEqual([IJ_NOTE]);
  });

  it('A2 이동 41개 — 한도 알림 하나, 이동은 40개 프로그램보다 하나 많음(자르지 않음)', async () => {
    const moves40 = (await view('p40.nc', pocket(40))).state().moves;
    const app = await view('p41.nc', pocket(41));
    expect(warns(app)).toEqual([IJ_NOTE, LIMIT]);
    expect(app.state().moves - moves40).toBe(1);
  });

  it('A3 I와 J를 함께 준 41개 — I·J 알림과 한도 알림 둘', async () => {
    expect(warns(await view('pij.nc', pocket(41, ' I1 J1')))).toEqual([IJ_NOTE, LIMIT]);
  });

  it('A4 J 거친 깎기 두 층 41개 — 한도 알림은 한 줄·한 번(층마다 되풀이 0)', async () => {
    const ws = warns(await view('pj2.nc', pocket(41, ' J2', '-5')));
    expect(times(ws, LIMIT)).toBe(1);
    expect(ws.filter((w) => w.includes(LIMIT) && w.includes('(모두'))).toEqual([]);
  });
});

describe('490차 6 — MPR KA 넘친 값으로 길이 0이 된 호의 알림 하나(진짜 앱)', () => {
  it('B1 ㉠ 넘친 X·R3 — 「값이 너무 큼」 하나, 「호 중심」·「반원」 0', async () => {
    const ws = warns(await view('b1.mpr', ka(BIG, '3')));
    expect(tooBig(ws)).toBe(1);
    expect(times(ws, NOCENTER)).toBe(0);
    expect(times(ws, SMALL)).toBe(0);
  });

  it('B2 ㉡ 넘친 X·R0 — 「값이 너무 큼」 하나, 「호 중심」 0', async () => {
    const ws = warns(await view('b2.mpr', ka(BIG, '0')));
    expect(tooBig(ws)).toBe(1);
    expect(times(ws, NOCENTER)).toBe(0);
  });

  it('B3 대조: 한도 안 길이 0 KA(X0 Y0 R3) — 「호 중심」 그대로 하나', async () => {
    const ws = warns(await view('b3.mpr', ka('0', '3')));
    expect(times(ws, NOCENTER)).toBe(1);
    expect(tooBig(ws)).toBe(0);
  });

  it('B4 대조: 넘친 X·Y10·R3 — 바뀐 끝점 (0,10)까지 길이가 남아 「반원」 하나·「값이 너무 큼」 하나', async () => {
    const ws = warns(await view('b4.mpr', ka(BIG, '3', '10')));
    expect(times(ws, SMALL)).toBe(1);
    expect(tooBig(ws)).toBe(1);
    expect(times(ws, NOCENTER)).toBe(0);
  });
});

describe('490차 8 — Heidenhain SCL 0(진짜 앱)', () => {
  it('C1 SCL 0 — 알림 하나·배율 없음 그대로', async () => {
    const app = await view('c1.h', heid(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 0']));
    expect(warns(app)).toEqual([SCL0]);
    expect(box(app)).toEqual(BASE);
  });

  it('C2 SCL 2 뒤 SCL 0 — 알림 하나·앞 배율 ×2 유지', async () => {
    const app = await view('c2.h', heid(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 2', 'CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 0']));
    expect(warns(app)).toEqual([SCL0]);
    expect(box(app)).toEqual([0, 0, -2, 20, 20, 10]);
  });

  it('C3 대조: SCL 0.5 — 알림 0·×0.5', async () => {
    const app = await view('c3.h', heid(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 0.5']));
    expect(warns(app)).toEqual([]);
    expect(box(app)).toEqual([0, 0, -0.5, 5, 5, 5]);
  });
});

describe('490차 새 경고 — 네 언어 한글 0', () => {
  it('T G150 한도 알림과 SCL 0 알림을 옮기면 한글이 남지 않는다', () => {
    for (const l of LANGS) for (const m of [LIMIT, SCL0]) expect(translate(m, l), `${l}: ${m}`).not.toMatch(/[가-힣]/);
  });
});
