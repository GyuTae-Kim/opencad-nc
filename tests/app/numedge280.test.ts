// @vitest-environment jsdom
/**
 * 280차: 숫자 칸 경계값 견딤 — 사용자는 숫자 칸(정보 탭 기계·읽기 설정 — 급속 속도·공구 교환 시간·G54 원점·G28 기준점, 선반 노즈 R,
 * 깎기 탭 소재 범위·공구 지름·모서리 R·끝 각, 코드 찾기 「:줄 번호」, 재생 속도·재생 막대)에 글을 치거나 붙여 넣는다.
 * 감사 표는 .runtime/r280/progress.md 표 A와 같은 번호(C 칸, F 고침).
 * - 브라우저 꼴: type="number" 칸은 읽지 못한 글(1e309·NaN·Infinity·1.2.3·쉼표·전각·단위 글·아주 긴 수 글)을 빈 value + validity.badInput으로 준다 —
 *   jsdom은 값 정리만 하고 badInput은 늘 false라(255차 시험이 확인) 「친 글이 있는데 value가 빈 글」이면 badInput으로 흉내 낸다. 공백만은 빈 칸과 같다.
 * - (가) 받은 값으로 다시 읽기·깎기 계산이 끝나고 재생 전체 시간·예상 시간·재생 막대 시각·공구 표시 자리·깎기 워커 목표와 격자·소재 그물이 모두 유한하다(오류 0).
 * - (나) 0·음수·빈 칸이 뜻이 없는 칸(급속 속도·노즈 R·공구 지름·모서리 R·끝 각·깎기 소재 빈 칸)은 틀림 표시(aria-invalid)와 앞 값 그대로.
 * - (다) 읽지 못한 글은 조용히 다른 값이 되지 않는다(틀림 표시·앞 값 그대로).
 * - (라) 칸을 떠난 뒤(Enter·change·blur) 칸에 보이는 수와 앱이 쓰는 수가 같고, 저장소에 쓴 값도 같은 수.
 * - (마) 아주 긴 글: 저장소가 그 글을 담지 않고 찾기는 끝난다.
 * 뷰어 코어는 가짜(넘긴 값에 유한하지 않은 수가 있으면 적음), 해석은 워커와 같은 길(parseForView), 깎기 워커는 같은 실행기를 같은 스레드에서(255차 꼴 — 보낸 글을 봄).
 * 깎기 탭 시계는 useSimTimers(18번), 저장소 감시·오류 듣개·스텁은 시험마다와 파일 끝에 되돌린다(19번). 기다림은 조건과 마감 시간으로(13번).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  /** 넘긴 값에 유한하지 않은 수가 있었던 뷰어 함수 이름 */
  const nonFinite: string[] = [];
  /** 유한하지 않은 수가 있는지(typedOnly면 실수 배열 안만 — 장면 객체의 다른 수는 보지 않음) */
  const has = (v: unknown, depth: number, typedOnly: boolean): boolean => {
    if (typeof v === 'number') return !typedOnly && !Number.isFinite(v);
    if (depth <= 0 || !v || typeof v !== 'object') return false;
    if (v instanceof Float32Array || v instanceof Float64Array) return v.some((x) => !Number.isFinite(x));
    if (ArrayBuffer.isView(v)) return false;
    return Object.values(v as Record<string, unknown>).some((x) => has(x, depth - 1, typedOnly));
  };
  const SCALAR = new Set(['setMarker', 'fit', 'setDrawLimitBySegmentId']);
  const look = (name: string, args: unknown[]): void => {
    let bad = false;
    if (SCALAR.has(name)) bad = args.some((a) => has(a, 3, false));
    else if (name === 'setMesh') bad = args.some((a) => has(a, 3, true));
    else if (name === 'setScene') {
      const meshes = ((args[0] as { meshes?: { id?: string }[] } | undefined)?.meshes ?? []).filter((m) => m.id?.startsWith('sim-'));
      bad = has(meshes, 4, true);
    }
    if (bad) nonFinite.push(name);
  };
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
      return new Proxy(this, {
        get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : typeof p === 'string' ? (...a: unknown[]) => (look(p, a), null) : undefined),
      });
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
  return { FakeViewer, nonFinite, has };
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
import { loadPanelInfo } from '../../src/app/panel';
import { SETTINGS_KEY } from '../../src/app/settings';
import { SimRunner } from '../../src/sim/runner';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

/** 깎기 워커에 보낸 글 가운데 격자·공구·목표에 유한하지 않은 수가 있던 글 종류 */
const workerBad: string[] = [];
/** 워커 대신: 같은 실행기를 이 스레드에서(메시지는 다음 틱에 — 255차 꼴) */
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  private dead = false;
  private readonly runner = new SimRunner((msg) => setTimeout(() => !this.dead && this.onmessage?.({ data: msg }), 0), (run) => setTimeout(() => !this.dead && run(), 0));
  postMessage(msg: Parameters<SimRunner['handle']>[0]): void {
    const m = msg as { type: string; grid?: unknown; tools?: unknown; defaultTool?: unknown; target?: unknown };
    if (fake.has([m.grid, m.tools, m.defaultTool, m.target], 5, false)) workerBad.push(m.type);
    if (!this.dead) this.runner.handle(msg);
  }
  terminate(): void {
    this.dead = true;
  }
}

/** 공구 교환 둘·G28 세 축(기계 좌표를 정하면 X·Y·Z가 기준점으로 감) — 3축 절삭이 있어 깎기도 된다 */
const PROG = [
  '%',
  'O0280',
  'G21 G90 G17',
  'T1 M6',
  'G0 X0 Y0 Z5',
  'G1 Z-1 F300',
  'G1 X20',
  'G1 Y20',
  'G1 X0',
  'G0 Z5',
  'T2 M6',
  'G0 X5 Y5',
  'G1 Z-2 F200',
  'G1 X15',
  'G0 Z5',
  'G28 G91 X0 Y0 Z0',
  'G90',
  'M30',
  '%',
  '',
].join('\n');
/** Fanuc 선반(T0101 — 보정 구간이 쓰는 공구 T1의 노즈 R 칸이 정보 탭에 생김, 255차와 같은 프로그램) */
const LATHE = `O1000\nG18 G21 G40 G99\nT0101\nG0 X80. Z5.\nG42 G1 X40. Z2. F0.2\nG1 Z-20.\nX60.\nG40 G0 X80.\nM30\n`;

/** 사용자가 치거나 붙여 넣는 글(지시문 값 꼴) */
const WIDE = String.fromCharCode(0xff11, 0xff12, 0xff0e, 0xff15);
const TEXTS: readonly (readonly [string, string])[] = [
  ['빈 칸', ''],
  ['공백만', '   '],
  ['-0', '-0'],
  ['0', '0'],
  ['음수', '-3'],
  ['1e309', '1e309'],
  ['1e-400', '1e-400'],
  ['NaN', 'NaN'],
  ['Infinity', 'Infinity'],
  ['아주 큰 수', '99999999999'],
  ['소수점 둘', '1.2.3'],
  ['로캘 쉼표', '1,5'],
  ['천 단위 쉼표', '1,000'],
  ['전각', WIDE],
  ['단위 mm', '12mm'],
  ['단위 inch', '0.5"'],
  ['아주 긴 글', '7'.repeat(5000)],
];
/** 같은 읽기 함수를 쓰는 칸은 꼴마다 대표 하나(읽지 못한 글은 NaN 하나 — 모두 빈 value + badInput) */
const CORE = TEXTS.filter(([k]) => ['빈 칸', '-0', '0', '음수', '1e-400', 'NaN', '아주 큰 수'].includes(k));
/** 아주 큰 수의 float32 밖 꼴(이동 시간·장면 좌표는 float32) */
const F32: readonly (readonly [string, string])[] = [
  ['float32 밖 큰 수', '1e39'],
  ['float32 밖 작은 양수', '1e-39'],
];
const BIG: readonly (readonly [string, string])[] = [['아주 큰 수 1e308', '1e308']];

// ───────────────────────── DOM 도우미(255차 꼴) ─────────────────────────
const until = async (ok: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — ci-guard 13번) */
const quiet = (quietMs = 25): Promise<void> =>
  new Promise((done) => {
    let t: ReturnType<typeof setTimeout>;
    const fin = (): void => {
      clearTimeout(t);
      clearTimeout(cap);
      mo.disconnect();
      done();
    };
    const mo = new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(fin, quietMs);
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(fin, quietMs);
    const cap = setTimeout(fin, 4000);
  });
/** 패널 몸통의 칸(이름으로) */
const ctl = <T extends Element = HTMLInputElement>(label: string, tag = 'input'): T => {
  const el = [...document.querySelectorAll<Element>(`.panel-body ${tag}`)].find((x) => x.getAttribute('aria-label') === label);
  if (!el) throw new Error(`칸 없음: ${label}`);
  return el as T;
};
const has = (label: string): boolean => [...document.querySelectorAll('.panel-body input')].some((x) => x.getAttribute('aria-label') === label);
/**
 * 칸에 글을 친다(브라우저 꼴): 값 정리 뒤 빈 글인데 친 글이 있으면 badInput, 그리고 input → Enter → change → blur
 * (브라우저는 Enter·blur에 change를 낸다 — 한 번만 보낸다)
 */
function put(el: HTMLInputElement, text: string): void {
  el.focus();
  el.value = text;
  Object.defineProperty(el, 'validity', { configurable: true, value: { badInput: el.value === '' && text.trim() !== '' } });
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
  el.blur();
}

// ───────────────────────── 오류·저장소 감시 ─────────────────────────
const errs: string[] = [];
const onError = (e: ErrorEvent): void => void errs.push(`error ${e.message}`);
const onRejection = (e: PromiseRejectionEvent): void => void errs.push(`unhandledrejection ${String(e.reason)}`);
const setItem = Storage.prototype.setItem;
const sets: [string, string][] = [];
const lastSet = (key: string): unknown => {
  for (let i = sets.length - 1; i >= 0; i--) if (sets[i]![0] === key) return JSON.parse(sets[i]![1]);
  return undefined;
};

type Api = NonNullable<typeof window.opencadApp>;
interface SimRowLike {
  number: number;
  tool: { kind: string; diameter: number; corner: number; angle: number };
}
interface Inner {
  doc: { nc: { timeline: Float64Array; stats: { time: number } } | null; scene: { meshes?: { positions?: Float32Array }[] } } | null;
  sim: { stockBox(): { min: number[]; max: number[] } | null; rows: SimRowLike[] } | null;
  speed: number;
}
const inner = (app: NcViewerApp): Inner => app as unknown as Inner;
const enc = new TextEncoder();

async function start(o: { lathe?: boolean } = {}): Promise<{ app: NcViewerApp; api: Api }> {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!);
  const api = window.opencadApp!;
  if (o.lathe) expect(await api.open('l.nc', LATHE, { lathe: true, comp: true })).toBe(true);
  else expect(await app.openBuffer('edge280.nc', enc.encode(PROG).buffer as ArrayBuffer)).toBe(true);
  await until(() => !!api.state.parsed);
  api.togglePanel(true);
  return { app, api };
}
const simDone = (api: Api): boolean => {
  const s = api.state.sim;
  return !!s && s.on && !s.computing && !!s.stats;
};
const simFailed = (): boolean => !!document.getElementById('sim-status')?.hasAttribute('data-fail');

/** 칸 하나: 이름·앱이 쓰는 값·받는 값·빈 칸·저장소 값·기다림 */
interface Field {
  label: string;
  used: () => number | null | undefined;
  /** pos = 0보다 큼, nonneg = 0 이상, any = 아무 수 */
  accept: 'pos' | 'nonneg' | 'any';
  /** 502차: 칸의 뜻 있는 범위(최소·최대 — 밖은 받지 않음; 급속 속도 1~1,000,000·공구 교환 시간 0~3,600, tests/app/evidence502) */
  range?: readonly [number, number];
  /** 빈 칸: default = 기본값으로(받음), reject = 받지 않음 */
  empty: 'default' | 'reject';
  /** 빈 칸·null일 때 앱이 쓰는 수(칸 자리 글과 같은 뜻) */
  dflt: number | null;
  store?: () => unknown;
  sim: boolean;
}

/**
 * (가) 받은 값 뒤 계산이 끝났고 모두 유한한지 — 재생 전체 시간·예상 시간·재생 막대 세 자리(처음·가운데·끝 — 앱 막대와 같은 셈)·공구 표시,
 * 깎기면 계산이 끝났거나 소재 상자 오류이고 워커 글·소재 그물·통계가 유한
 */
function checkCompute(app: NcViewerApp, api: Api, tag: string, bad: string[], sim: boolean): void {
  const nc = inner(app).doc?.nc;
  if (nc) {
    const tl = nc.timeline;
    const total = tl.length ? tl[tl.length - 1]! : 0;
    if (!Number.isFinite(total)) bad.push(`(가) ${tag}: 재생 전체 시간 ${total}`);
    if (!Number.isFinite(nc.stats.time)) bad.push(`(가) ${tag}: 예상 시간 ${nc.stats.time}`);
    for (const f of [0, 0.5, 1]) {
      api.seek(f * total);
      const s = api.state.playSec;
      if (!(typeof s === 'number' && Number.isFinite(s))) bad.push(`(가) ${tag}: 재생 막대 ${f * 1000} → 재생 시각 ${s}`);
    }
    api.seek(null);
  }
  if (sim) {
    const s = api.state.sim;
    if (s?.computing) bad.push(`(가) ${tag}: 깎기 계산이 끝나지 않음`);
    if (s && fake.has(s, 4, false)) bad.push(`(가) ${tag}: 깎기 상태에 유한하지 않은 수`);
  }
  if (workerBad.length) bad.push(`(가) ${tag}: 깎기 워커 글 ${[...new Set(workerBad)].join('·')}에 유한하지 않은 수`);
  if (fake.nonFinite.length) bad.push(`(가) ${tag}: 뷰어 ${[...new Set(fake.nonFinite)].join('·')}에 유한하지 않은 수`);
  if (errs.length) bad.push(`(가) ${tag}: ${errs.join(' / ')}`);
}

const num = (v: string): number | null => (v.trim() === '' ? null : Number(v));
/** 같은 수(null은 그 칸의 기본 수로, -0과 0은 같음) */
const same = (a: number | null | undefined, b: number | null | undefined, dflt: number | null): boolean => (a ?? dflt) === (b ?? dflt);

/** 칸 f에 글 text를 넣고 판정(어긴 것은 bad, 표 줄은 rows) */
async function probe(app: NcViewerApp, api: Api, f: Field, name: string, text: string, bad: string[], rows: string[]): Promise<void> {
  const before = f.used();
  const writes = sets.length;
  errs.length = 0;
  fake.nonFinite.length = 0;
  workerBad.length = 0;
  const el = ctl(f.label);
  put(el, text);
  const value = el.value;
  const badInput = value === '' && text.trim() !== '';
  if (f.sim) await until(() => simDone(api) || simFailed());
  else await until(() => !!api.state.parsed);
  await quiet();
  const now = ctl(f.label);
  const inv = now.getAttribute('aria-invalid') === 'true';
  const stockErr = inv && now.getAttribute('aria-describedby') === 'sim-status';
  const used = f.used();
  const n = num(value);
  // 502차: 범위가 있는 칸은 그 밖도 받지 않음(전에는 float32 밖 1e-39·1e39도 받아 시간표가 끝값으로 묶였다)
  const ok =
    badInput ? false : n === null ? f.empty === 'default' : Number.isFinite(n) && (f.accept === 'any' || (f.accept === 'nonneg' ? n >= 0 : n > 0)) && (!f.range || (n >= f.range[0] && n <= f.range[1]));
  const tag = `${f.label} ${name}`;
  let verdict: string;
  if (ok) {
    verdict = stockErr ? '받음·소재 상자 틀림' : inv ? '받음?틀림' : '받음';
    if (inv && !stockErr) bad.push(`${tag}: 받는 값인데 칸이 틀림`);
    // (라) 칸을 떠난 뒤 보이는 수 = 앱이 쓰는 수(다시 그렸으면 새 칸)
    if (!same(num(now.value), used, f.dflt)) bad.push(`(라) ${tag}: 칸 「${now.value.slice(0, 24)}」 · 앱 ${used}`);
    if (f.store && sets.length > writes && !same(f.store() as number | null | undefined, used, f.dflt)) bad.push(`(라) ${tag}: 저장소 ${String(f.store())} · 앱 ${used}`);
    checkCompute(app, api, tag, bad, f.sim);
  } else {
    verdict = inv ? '거름(틀림)' : '거름?표시 없음';
    if (!inv) bad.push(`(나)(다) ${tag}: 받지 않는 값인데 칸에 틀림 표시가 없음`);
    if (!same(used, before, f.dflt)) bad.push(`(나)(다) ${tag}: 앱 값이 ${before} → ${used}`);
    if (errs.length) bad.push(`(가) ${tag}: ${errs.join(' / ')}`);
  }
  rows.push(`${tag} → ${verdict} [value ${badInput ? 'badInput' : value === '' ? '빈 글' : value.slice(0, 16)} · 앱 ${used}]`);
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
});
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
  localStorage.setItem('opencad-nc.sim', JSON.stringify({ res: 256, color: 'depth', paths: true }));
  sets.length = 0;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string): void {
    sets.push([k, v]);
    setItem.call(this, k, v);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
});
afterAll(() => {
  window.removeEventListener('error', onError);
  window.removeEventListener('unhandledrejection', onRejection);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('280차 숫자 칸 경계값 견딤 — 빈 칸·0·음수·무한대·아주 큰 수·쉼표·전각·단위 글·아주 긴 글', () => {
  it('(가)~(마) 정보 탭 기계·읽기 설정(C1 급속 속도·C2 공구 교환 시간·C3 G54 원점·C4 G28 기준점): 받은 값의 재생 시간·막대 시각이 유한하고 칸·앱·저장소가 같은 수', async () => {
    const t0 = Date.now();
    const { app, api } = await start();
    api.setPanelTab('info');
    await until(() => has('급속 속도(mm/분)'));
    await quiet();
    const bad: string[] = [];
    const rows: string[] = [];
    const st = (): Record<string, unknown> => (lastSet(SETTINGS_KEY) ?? {}) as Record<string, unknown>;
    // 502차: 두 칸에 뜻 있는 범위(급속 1~1,000,000 mm/분·공구 교환 0~3,600초) — 1e-39·1e39·아주 큰 수는 이제 받지 않음(틀림 표시·앞 값)
    const rapid: Field = { label: '급속 속도(mm/분)', used: () => app.settings.rapidFeedMm, accept: 'pos', range: [1, 1e6], empty: 'default', dflt: 10000, store: () => st().rapidFeedMm, sim: false };
    const change: Field = { label: '공구 교환 시간(초)', used: () => app.settings.toolChangeSec, accept: 'nonneg', range: [0, 3600], empty: 'default', dflt: 0, store: () => st().toolChangeSec, sim: false };
    // 503차: 좌표 칸에도 뜻 있는 범위(±100,000 mm — tests/app/evidence503) — 아주 큰 수·1e308은 이제 받지 않음(틀림 표시·앞 값)
    const g54: Field = { label: 'G54 원점의 기계 좌표(mm) — X', used: () => app.settings.offsetMm[0], accept: 'any', range: [-1e5, 1e5], empty: 'default', dflt: null, store: () => (st().offsetMm as unknown[] | undefined)?.[0], sim: false };
    const g28: Field = { label: 'G28 기준점 기계 좌표(mm) — X', used: () => app.settings.referenceMm[0], accept: 'any', range: [-1e5, 1e5], empty: 'default', dflt: null, store: () => (st().referenceMm as unknown[] | undefined)?.[0], sim: false };
    // C1: 정보 탭 readNum의 대표 — 값 꼴 모두 + float32 밖 둘
    for (const [k, v] of [...TEXTS, ...F32]) await probe(app, api, rapid, k, v, bad, rows);
    put(ctl(rapid.label), '');
    await until(() => !!api.state.parsed);
    await quiet();
    for (const [k, v] of [...CORE, ...F32]) await probe(app, api, change, k, v, bad, rows);
    put(ctl(change.label), '');
    await until(() => !!api.state.parsed);
    await quiet();
    // C3·C4: 세 축을 모두 넣어야 기계 좌표를 쓴다 — Y·Z는 0
    for (const ax of ['Y', 'Z']) {
      put(ctl(`G54 원점의 기계 좌표(mm) — ${ax}`), '0');
      await quiet();
    }
    for (const [k, v] of [...CORE, ...BIG]) await probe(app, api, g54, k, v, bad, rows);
    put(ctl(g54.label), '0');
    await until(() => !!api.state.parsed);
    await quiet();
    for (const [k, v] of [...CORE, ...BIG]) await probe(app, api, g28, k, v, bad, rows);
    // (마) 저장소에 아주 긴 글이 들지 않음
    const longest = Math.max(0, ...sets.map(([, v]) => v.length));
    if (longest > 2000) bad.push(`(마) 저장소에 ${longest}자 글`);
    console.info(`280차 정보 탭 ${Date.now() - t0} ms\n${rows.join('\n')}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('(가)~(마) 선반 노즈 R(C5): 0·음수는 기억한 반지름을 지우지 않고, 아주 큰 반지름으로도 다시 읽기가 끝나며 재생 시간이 유한', async () => {
    const t0 = Date.now();
    const { app, api } = await start({ lathe: true });
    api.setPanelTab('info');
    await until(() => has('T1 노즈 R(mm)'));
    await quiet();
    const bad: string[] = [];
    const rows: string[] = [];
    const st = (): Record<string, unknown> => (lastSet(SETTINGS_KEY) ?? {}) as Record<string, unknown>;
    const nose: Field = {
      label: 'T1 노즈 R(mm)',
      used: () => app.settings.latheTools['1']?.radiusMm ?? null,
      accept: 'pos',
      // 503차: 노즈 R 0~100 mm(tests/app/evidence503) — float32 밖 1e39·1e308은 이제 받지 않음
      range: [0, 100],
      empty: 'default',
      dflt: null,
      store: () => ((st().latheTools as Record<string, { radiusMm?: number }> | undefined)?.['1']?.radiusMm ?? null),
      sim: false,
    };
    for (const [k, v] of [...CORE, ...F32, ...BIG]) await probe(app, api, nose, k, v, bad, rows);
    console.info(`280차 노즈 R ${Date.now() - t0} ms\n${rows.join('\n')}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('(가)~(마) 깎기 탭(C6 소재 범위·C7 공구 지름·C8 모서리 R·C9 끝 각): 받은 값으로 계산이 끝나거나 소재 상자 오류이고 워커 글·소재 그물이 유한, 칸·앱·저장소가 같은 수', async () => {
    const t0 = Date.now();
    const { app, api } = await start();
    api.setPanelTab('sim');
    await api.setSim(true);
    await until(() => simDone(api));
    await quiet();
    const bad: string[] = [];
    const rows: string[] = [];
    const sim = (): NonNullable<Inner['sim']> => inner(app).sim!;
    const row = (): SimRowLike['tool'] | undefined => sim().rows.find((r) => r.number === 1)?.tool;
    const tools = (): Record<string, { diameter?: number }> => (lastSet('opencad-nc.sim.tools') ?? {}) as Record<string, { diameter?: number }>;
    const stock: Field = { label: 'X 범위 — 최소', used: () => sim().stockBox()?.min[0], accept: 'any', empty: 'reject', dflt: null, sim: true };
    // 503차: 깎기 공구 지름 0~1,000(문서 단위 — tests/app/evidence503) — 아주 큰 수·1e39는 이제 받지 않음(틀림 표시·앞 값)
    const dia: Field = { label: 'T1 지름', used: () => row()?.diameter, accept: 'pos', range: [0, 1000], empty: 'reject', dflt: null, store: () => tools()['1']?.diameter, sim: true };
    for (const [k, v] of [...CORE, ['아주 큰 음수', '-99999999999'] as const, ...BIG]) await probe(app, api, stock, k, v, bad, rows);
    [...document.querySelectorAll<HTMLButtonElement>('.panel-body button')].find((b) => b.textContent === '자동으로' && !b.disabled)?.click();
    await until(() => simDone(api) || simFailed());
    await quiet();
    // C7: 깎기 탭 readNum의 대표 — 값 꼴 모두 + float32 밖 둘
    for (const [k, v] of [...TEXTS, ...F32]) await probe(app, api, dia, k, v, bad, rows);
    put(ctl(dia.label), '6');
    await until(() => simDone(api) || simFailed());
    await quiet();
    // C8·C9: 종류를 불 노즈·드릴로
    for (const [kind, label] of [
      ['bull', 'T1 모서리 R'],
      ['drill', 'T1 끝 각(도)'],
    ] as const) {
      const sel = ctl<HTMLSelectElement>('T1 종류', 'select');
      sel.value = kind;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await until(() => has(label) && (simDone(api) || simFailed()));
      await quiet();
      const f: Field = { label, used: () => (kind === 'bull' ? row()?.corner : row()?.angle), accept: 'pos', empty: 'reject', dflt: null, sim: true };
      for (const [k, v] of [...CORE, ...F32]) await probe(app, api, f, k, v, bad, rows);
    }
    const longest = Math.max(0, ...sets.map(([, v]) => v.length));
    if (longest > 2000) bad.push(`(마) 저장소에 ${longest}자 글`);
    console.info(`280차 깎기 탭 ${Date.now() - t0} ms\n${rows.join('\n')}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('(가)(다)(마) 코드 찾기 「:줄 번호」·재생 속도·재생 막대: 아주 큰 줄 번호·전각·아주 긴 글에도 찾기가 끝나 고른 줄이 문서 안, 고르기·막대 값은 앱이 받는 값만', async () => {
    const t0 = Date.now();
    const { app, api } = await start();
    api.setPanelTab('code');
    await until(() => !!document.querySelector('.code-search input'));
    await quiet();
    const bad: string[] = [];
    const rows: string[] = [];
    const lines = api.state.lines;
    const input = document.querySelector<HTMLInputElement>('.code-search input')!;
    const count = (): string => document.querySelector('.find-count')?.textContent ?? '';
    const FULL = String.fromCharCode(0xff1a, 0xff11, 0xff12, 0xff10);
    // [이름, 글, 바라는 고른 줄(0부터 — null이면 글 찾기: 셈 글이 생김)]
    const FIND: readonly (readonly [string, string, number | null])[] = [
      ['아주 큰 줄 번호', ':99999999999', lines - 1],
      ['수백 자리 줄 번호', `:${'9'.repeat(400)}`, lines - 1],
      ['0번 줄', ':0', 0],
      // 「:」 뒤가 수가 아니면 줄 가기 꼴이 아니라 글 찾기 — 셈 글은 줄 가기 꼴처럼 비우고(234차 안내 꼴), 고른 줄 그대로(-2)
      ['음수 줄', ':-3', -2],
      ['전각 줄 번호', FULL, Math.min(lines - 1, 119)],
      ['로캘 쉼표', '1,5', null],
      ['공백만', '   ', -2],
      ['아주 긴 글', 'G1 X'.repeat(1250), null],
    ];
    for (const [name, text, want] of FIND) {
      errs.length = 0;
      api.selectLine(-1);
      input.focus();
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await quiet();
      const sel = api.state.selLine;
      const got = want === null ? count() : String(sel);
      const okLine = want === null ? /^(없음|\d)/.test(count()) : want === -2 ? sel === -1 : sel === want;
      if (!okLine) bad.push(`찾기 ${name}: 고른 줄 ${sel} · 셈 「${count()}」 (바람 ${want})`);
      if (errs.length) bad.push(`(가) 찾기 ${name}: ${errs.join(' / ')}`);
      rows.push(`찾기 ${name} → ${got}`);
    }
    if (sets.some(([, v]) => v.length > 2000)) bad.push('(마) 찾기 글이 저장소에');
    // 재생 속도 고르기·재생 막대: 앱이 받는 값만(브라우저가 고르기 항목·막대 범위 밖 값을 거른다)
    const JUNK = ['NaN', '0', '-3', '99999999999', '1e309', '1,5', WIDE, ''];
    for (const sel of document.querySelectorAll<HTMLSelectElement>('select[aria-label="재생 속도"]'))
      for (const v of JUNK) {
        sel.value = v;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        if (![1, 10, 100, 1000].includes(inner(app).speed)) bad.push(`재생 속도 「${v}」 → ${inner(app).speed}`);
      }
    for (const range of document.querySelectorAll<HTMLInputElement>('input[type="range"][aria-label="재생 위치"]'))
      for (const v of JUNK) {
        range.value = v;
        range.dispatchEvent(new Event('input', { bubbles: true }));
        const s = api.state.playSec;
        if (s !== null && !Number.isFinite(s)) bad.push(`재생 막대 「${v}」(value ${range.value}) → 재생 시각 ${s}`);
      }
    rows.push(`재생 속도 고르기 ${document.querySelectorAll('select[aria-label="재생 속도"]').length}개 · 재생 막대 ${document.querySelectorAll('input[type="range"][aria-label="재생 위치"]').length}개 — 값 ${JUNK.length}꼴`);
    console.info(`280차 찾기·고르기·막대 ${Date.now() - t0} ms\n${rows.join('\n')}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });
});
