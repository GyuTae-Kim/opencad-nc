// @vitest-environment jsdom
/**
 * 345차: 오류 글의 날 원문 감사 — 사용자에게 보이는 오류 글(시작 화면 오류 칸·알림 상자 — 둘 다 role=alert)에
 * ① 브라우저·워커가 던진 날 영어 문장, ② 내부 꼴(「[object Object]」·「undefined」·이름만 「NotFoundError」·주소·스택)이 새는지,
 * ③ 알려진 까닭(망 끊김·메모리·워커 받기·sandbox 틀의 워커 만들기·저장 공간 가득)이 있는 원문으로 옮겨지는지, ④ 영어 화면에서 앱 글과 날 글이 섞이는지(한글이 남음),
 * ⑤ 알림 칸에 날 영어 문장이 드는지. 감사 표는 .runtime/r345/rawerror-table.md.
 * - (가) 날 원문을 꺼내는 줄 표(src/app·src/worker·src/sim — e.message·String(e)·워커 error 사건 글): 새 자리는 판정과 함께 표에.
 * - (나) errorText 갈래 표: 알려진 까닭 → 있는 원문, 내부 꼴뿐인 글 → 있는 글 「알 수 없는 오류가 났습니다.」 + 값은 개발자 콘솔(console.warn)에만.
 * - (다) 실제 앱(jsdom): 실패를 흉내 내 한국어 화면의 글을 표와 견주고, 한국어 ①②⑤·영어 ②④ 어김을 둔 것 표와 견준다(어긴 것 전체를 메시지로).
 *   둔 것: 모르는 날 문장(K1 파일 찾을 수 없음·K10 워커 안 TypeError)은 325차 결정대로 lang="en" 진단 자리(지우지 않음 — 「알 수 없는 오류」로 덮을지는 결정 거리).
 * 고친 것(345차 — protocol.ts errorText): Chrome 몸 끊김 「network error」를 망 끊김 원문으로, 내부 꼴뿐인 글을 「알 수 없는 오류가 났습니다.」로(값은 console.warn).
 * 가짜: 뷰어 코어(WebGL)·해석·깎기 Worker(이름으로 가름 — plain325 꼴)·rAF 손 줄·fetch. 기다림은 마감 시간 안 조건(ci-guard 13번), 조각은 미리(5번),
 * 가짜·감시는 시험 끝에 되돌린다(18·19번 — 깎기 시계는 useSimTimers).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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

import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { loadPanelInfo } from '../../src/app/panel';
import { parseForView } from '../../src/app/payload';
import { errorText, type NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI) 가드 꼴: 깎기 탭 장면 올리기 시계를 시험 끝에 비운다(이 파일은 깎기를 켠다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const COMMENT = /^\s*(?:\/\/|\*|\/\*)/;
const NET = '파일을 받지 못했습니다(네트워크 오류).';
const UNKNOWN = '알 수 없는 오류가 났습니다.';

// ───────────────────────── (가) 날 원문을 꺼내는 줄 표 ─────────────────────────

/** 오류 값의 글을 꺼내는 줄(주석 줄 뺌): e.message·m.message·msg.message, String(e), 워커 error 사건 글 */
const RAW = /\b(?:e|m|msg)\.message\b|String\(e\b|ErrorEvent\)\.message/;
const DIRS = ['src/app', 'src/worker', 'src/sim'];
/** [파일, 줄 조각, 줄 수, 판정] — ③ 알려진 까닭 · ② 내부 꼴 · 둠(325차 lang=en 진단) */
const SITES: readonly (readonly [string, string, number, string])[] = [
  ['src/app/protocol.ts', ': (ev as ErrorEvent).message || crashed', 1, '뿌리 — 워커 error 사건: 글 없음은 289·299차 원문(③), 글은 errorText로(메모리 253차 ③ · 모름 325차 둠)'],
  ['src/app/protocol.ts', 'const raw = e instanceof Error ? e.message || e.name', 1, '뿌리 — errorText: 메모리(253)·망(212 + 345차 network error)·조각(212) ③, 내부 꼴뿐(345차 ②) 「알 수 없는 오류」 + console.warn, 모르는 날 문장 둠'],
  ['src/app/core.ts', 'CHUNK_FAIL.test(e.message)', 1, '셈 밖 — 조각 받기 판정(보이지 않음)'],
  ['src/app/client.ts', 'new Error(String(e))', 2, '넘김 — 해석 워커 만들기(SecurityError는 291차 원문 ③)·보내기 실패 → 열기 오류(errorParts — errorText)'],
  ['src/app/client.ts', 'new Error(m.message)', 1, '넘김 — 해석 워커가 보낸 글(워커 안 errorText — 345차 고침이 워커 안에서도) → 열기 오류'],
  ['src/app/sim.ts', 'this.fail(e instanceof Error ? e.message : String(e))', 2, '넘김 — 깎기 워커 만들기·보내기 실패 → fail(errorText — 「[object …]」 345차 ②; SecurityError는 해석 워커가 먼저 291차 원문이라 깎기까지 오지 않음)'],
  ['src/app/sim.ts', 'fail(new Error(m.message))', 1, '콘솔만 — 607차 깎는 양 재기(작업 시트): 알림은 「작업 시트를 만들지 못했습니다.」 원문'],
  ['src/app/sim.ts', 'this.fail(msg.message, true)', 1, '넘김 — 깎기 실행기 글 → fail(errorText)'],
  ['src/app/craft-solid-ui.ts', 'wait?.fail(new Error(e.message ||', 1, '넘김 — 661차 3D 모형 워커의 error 사건: 글 없음은 289차 원문(③), 있으면 상자의 말(errorParts — errorText)'],
  ['src/app/fixture-ui.ts', "if (m.type === 'error') return fail(m.message);", 2, '넘김 — 613차 고정구를 보거나 파일을 읽는 실행기의 글 → 깎기 탭의 줄과 알림 상자(errorParts — errorText)'],
  ['src/app/fixture-ui.ts', "if (m.type === 'error') end(() => fail(new Error(m.message)));", 1, '넘김 — 614차 작업 시트를 위해 한 번 따로 보는 셈의 글 → 시트 · CSV의 알림(errorParts · 원문)'],
  ['src/app/turn-ui.ts', "if (m.type === 'error') end(() => fail(new Error(m.message)));", 1, '넘김 — 614차 같음(선반)'],
  ['src/sim/runner.ts', 'message: e instanceof Error ? e.message : String(e)', 6, '워커 안(610차: 모든 면을 합치는 길도, 613차: 고정구 파일 읽기도, 614차: 선반의 두 자리도) — 오류 아닌 값은 String(e)(「[object Object]」·「undefined」) → 메인 fail의 errorText가 「알 수 없는 오류」로(345차 ②)'],
  ['src/sim/shape-protocol.ts', "why: e instanceof Error ? e.message || e.name : String(e)", 1, '워커 안 — 깎은 모양 견주기의 실패 글 → shape-ui.ts fail(errorText — 메모리 ③, 앱 글은 그대로, 591차)'],
];

function rawLines(): { file: string; line: string }[] {
  const out: { file: string; line: string }[] = [];
  for (const d of DIRS)
    for (const n of readdirSync(join(ROOT, d)).filter((x) => x.endsWith('.ts')).sort())
      for (const line of read(`${d}/${n}`).split('\n')) if (!COMMENT.test(line) && RAW.test(line)) out.push({ file: `${d}/${n}`, line: line.trim() });
  return out;
}

// ───────────────────────── (나) errorText 갈래 표 ─────────────────────────

/** [갈래, 값, 읽기 길, 기대 글, 콘솔로 보냄] */
const UNITS: readonly (readonly [string, unknown, boolean, string, boolean])[] = [
  ['Chrome 받기 실패', new TypeError('Failed to fetch'), true, NET, false],
  ['Chrome 몸 끊김(345차)', new TypeError('network error'), true, NET, false],
  ['Firefox 받기 실패', new TypeError('NetworkError when attempting to fetch resource.'), true, NET, false],
  ['Safari 받기 실패', new TypeError('Load failed'), true, NET, false],
  ['조각 받기 실패', new TypeError('Failed to fetch dynamically imported module: http://127.0.0.1/assets/chunk-x.js'), true, NET, false],
  ['메모리(읽기 밖)', new RangeError('Array buffer allocation failed'), false, '메모리가 모자랍니다.', false],
  ['오류 아닌 값 — 객체(345차)', { code: 1 }, true, UNKNOWN, true],
  ['오류 아닌 값 — 사건(345차)', new Event('error'), true, UNKNOWN, true],
  ['글로 바뀐 객체(345차)', '[object Object]', true, UNKNOWN, true],
  ['워커 앞머리 + 객체(345차)', 'Uncaught [object Object]', true, UNKNOWN, true],
  ['undefined 글(345차)', 'undefined', true, UNKNOWN, true],
  ['글 없는 오류 — 이름만(345차)', Object.assign(new Error(''), { name: 'NotFoundError' }), true, UNKNOWN, true],
  ['빈 값', undefined, true, UNKNOWN, false],
  ['앱 글', new Error('잘못된 줄'), true, '잘못된 줄', false],
  ['모르는 날 문장(둠 — 325차 lang=en 진단)', new TypeError('x is not a function'), true, 'x is not a function', false],
];

// ───────────────────────── (다) 가짜 Worker(해석·깎기 — 이름으로 가름) ─────────────────────────

interface Posted {
  type: string;
  id?: number;
  gen?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  static made: FakeWorker[] = [];
  /** 만들 때 던질 오류(sandbox 틀 — 출처 null의 SecurityError 흉내) */
  static refuse: Error | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  readonly posted: Posted[] = [];
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    if (FakeWorker.refuse) throw FakeWorker.refuse;
    FakeWorker.made.push(this);
  }
  postMessage(msg: Posted): void {
    this.posted.push(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
}
const parseWorker = (): FakeWorker | undefined => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-parse').at(-1);
const simWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-sim');
/** 해석 워커처럼 받은 마지막 요청을 해석해 결과를 보낸다(parse.worker.ts open과 같은 길) */
function reply(w: FakeWorker): void {
  const req = w.posted.at(-1)!;
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []);
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
}
/** 워커 error 사건(워커 안에서 던진 글 — 브라우저가 「Uncaught …: 」 앞머리를 붙인다) */
const crash = (message: string): ErrorEvent => new ErrorEvent('error', { message, cancelable: true });

// ───────────────────────── DOM 도우미 ─────────────────────────

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function runFrames(): void {
  for (let k = 0; k < 10 && frames.size; k++) {
    const now = [...frames.values()];
    frames.clear();
    for (const cb of now) cb(performance.now());
  }
}
/** 조건이 될 때까지(마감 ms — ci-guard 13번). 되면 true */
const until = async (ok: () => boolean, ms = 5000): Promise<boolean> => {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    runFrames();
    await new Promise((r) => setTimeout(r));
  }
  return true;
};
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — ci-guard 13번) */
const quiet = (quietMs = 30): Promise<void> =>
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
const settle = async (): Promise<void> => {
  runFrames();
  await quiet();
  runFrames();
};
const bytes = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
const PROG = ['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F600', 'G1 X10', 'G1 Y10', 'G0 Z5', 'M30', ''].join('\n');
/** 읽으면 e로 거절하는 고른 파일(옮긴·지운 파일·폴더 — 브라우저 File 꼴) */
const failFile = (name: string, e: unknown): File =>
  ({ name, size: 10, arrayBuffer: () => Promise.reject(e), slice: () => ({ arrayBuffer: () => Promise.reject(e) }) }) as unknown as File;
const okFile = (name: string): File =>
  ({ name, size: PROG.length, arrayBuffer: () => Promise.resolve(bytes(PROG)), slice: () => ({ arrayBuffer: () => Promise.resolve(bytes(PROG)) }) }) as unknown as File;

// ───────────────────────── (다) 실패 흉내와 표 ─────────────────────────

/** 시작 화면(문서 없음)·문서 연 뒤 모두 도는 실패 — [번호, 갈래, 하기]. 차례: K6이 해석 워커를 비운 뒤 K7(워커 만들기 거절) */
const FAILS: readonly (readonly [string, string, (app: NcViewerApp) => Promise<unknown>])[] = [
  ['K1', '파일 읽기 거절 NotFoundError(옮긴·지운 파일·폴더)', (app) => app.openFile(failFile('k1.nc', Object.assign(new Error('A requested file or directory could not be found at the time an operation was processed.'), { name: 'NotFoundError' })))],
  ['K2', '파일 읽기 거절 — 글 없는 오류(이름만)', (app) => app.openFile(failFile('k2.nc', Object.assign(new Error(''), { name: 'NotFoundError' })))],
  ['K3', '파일 읽기 거절 — 오류 아닌 값', (app) => app.openFile(failFile('k3.nc', { code: 3 }))],
  [
    'K4',
    '주소 받기 TypeError Failed to fetch',
    (app) => {
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
      return app.openUrl('k4.nc');
    },
  ],
  [
    'K5',
    '주소 받기 몸 끊김 TypeError network error(Chrome)',
    (app) => {
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network error')));
      return app.openUrl('k5.nc');
    },
  ],
  [
    'K6',
    '해석 워커 error — 글 없음(워커 파일을 받지 못함)',
    async (app) => {
      const p = app.openBuffer('k6.nc', bytes(PROG));
      parseWorker()!.onerror!(new Event('error'));
      return p;
    },
  ],
  [
    'K7',
    '해석 워커 만들기 SecurityError(sandbox 틀)',
    async (app) => {
      FakeWorker.refuse = new DOMException("Failed to construct 'Worker': Script at 'http://localhost/assets/parse.worker-x.js' cannot be accessed from origin 'null'.", 'SecurityError');
      try {
        return await app.openBuffer('k7.nc', bytes(PROG));
      } finally {
        FakeWorker.refuse = null;
      }
    },
  ],
  [
    'K8',
    '해석 워커가 보낸 글 — 워커 안 오류 아닌 값(워커의 errorText)',
    async (app) => {
      const p = app.openBuffer('k8.nc', bytes(PROG));
      const w = parseWorker()!;
      w.onmessage?.({ data: { id: w.posted.at(-1)!.id, type: 'error', message: errorText({ code: 8 }) } });
      return p;
    },
  ],
  [
    'K9',
    '해석 워커 error — Uncaught RangeError(메모리)',
    async (app) => {
      const p = app.openBuffer('k9.nc', bytes(PROG));
      parseWorker()!.onerror!(crash('Uncaught RangeError: Maximum call stack size exceeded'));
      return p;
    },
  ],
  [
    'K10',
    '해석 워커 error — 모르는 날 문장',
    async (app) => {
      const p = app.openBuffer('k10.nc', bytes(PROG));
      parseWorker()!.onerror!(crash('Uncaught TypeError: x is not a function'));
      return p;
    },
  ],
];

/** 한국어 화면에 보인 오류 글(Q1은 오류 글 없음 — 문서가 열림) */
const TABLE: Record<string, string> = {
  K1: 'k1.nc: 파일을 읽지 못했습니다(A requested file or directory could not be found at the time an operation was processed.).',
  K2: `k2.nc: 파일을 읽지 못했습니다(${UNKNOWN}).`,
  K3: `k3.nc: 파일을 읽지 못했습니다(${UNKNOWN}).`,
  K4: `k4.nc: ${NET}`,
  K5: `k5.nc: ${NET}`,
  K6: 'k6.nc: 워커를 받지 못했습니다. 앱의 새 버전이 나왔을 수 있으니 새로 고친 뒤 다시 하십시오.',
  K7: 'k7.nc: 이 페이지 안에서는 파일을 열 수 없습니다. 앱을 새 탭에서 직접 여십시오.',
  K8: `k8.nc: ${UNKNOWN}`,
  K9: 'k9.nc: 메모리가 모자라 파일을 끝까지 읽지 못했습니다. 더 작은 파일로 나누거나 다른 브라우저에서 열어 보십시오.',
  K10: 'k10.nc: 파일을 읽지 못했습니다(Uncaught TypeError: x is not a function).',
  Q1: '(오류 글 없음 · 문서 q1.nc · 저장 공간 거절 1번 이상)',
  S1: '시뮬레이션을 계산하지 못했습니다: 메모리가 모자랍니다.',
  S2: `시뮬레이션을 계산하지 못했습니다: ${UNKNOWN}`,
  S3: `시뮬레이션을 계산하지 못했습니다: ${UNKNOWN}`,
};
/** ① 날 영어 문장(라틴 낱말 셋 넘게 잇닿음 — 파일 이름 「k1.nc」·「HTTP 404」 꼴은 걸리지 않음) */
const ENGLISH = /[A-Za-z]+(?:[ ,:'-]+[A-Za-z]+){2,}/;
/** ② 내부 꼴: 객체 꼴·undefined·null·글 없는 오류 이름(괄호 안·끝)·주소·조각 경로·스택 줄 */
const INTERNAL = /\[object |\bundefined\b|\bnull\b|(?:^|[(:] ?)[A-Z][A-Za-z]*Error(?=[).]|$)|:\/\/|\/assets\/|:\d+:\d+\)/;
/** 둔 어김(325차 — 모르는 날 문장은 lang="en" 진단 자리로 지우지 않음, 「알 수 없는 오류」로 덮을지는 결정 거리) */
const KEEP = ['K1 ko ①', 'K1 ko ⑤', 'K10 ko ①', 'K10 ko ⑤'];
/** 값을 개발자 콘솔(console.warn)에만 보낸 실패 — 내부 꼴뿐인 글(K8은 워커 안 errorText 흉내) */
const WARNED = ['K2 ko', 'K3 ko', 'K8 ko', 'S2 ko', 'S3 ko', 'K2 en', 'K3 en', 'K8 en'];

interface Seen {
  id: string;
  lang: 'ko' | 'en';
  text: string;
  live: boolean;
}
/** 한 칸의 어김: 한국어 ①⑤, 두 언어 ②, 영어 ④(한글 남음), 알림 칸 밖 */
function faults(s: Seen): string[] {
  const out: string[] = [];
  const english = ENGLISH.test(s.text);
  if (s.lang === 'ko' && english) out.push(`${s.id} ko ①`);
  if (INTERNAL.test(s.text)) out.push(`${s.id} ${s.lang} ②`);
  if (s.lang === 'en' && /[가-힣]/.test(s.text)) out.push(`${s.id} en ④`);
  if (s.lang === 'ko' && s.live && english) out.push(`${s.id} ko ⑤`);
  if (s.text && !s.live) out.push(`${s.id} ${s.lang} 알림 칸 밖`);
  return out;
}
const textOf = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const liveOf = (el: Element | null | undefined): boolean => !!el?.closest('[role="alert"], [role="status"], [aria-live]:not([aria-live="off"])');

let dispose: (() => void) | undefined;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
});
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.made = [];
  FakeWorker.refuse = null;
  frames.clear();
  localStorage.clear();
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  frames.clear();
  FakeWorker.made = [];
  FakeWorker.refuse = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝(ci-guard 19번): 손 rAF 줄·가짜를 비운다(시계는 setupFiles가 비운다)
  frames.clear();
  FakeWorker.made = [];
  vi.unstubAllGlobals();
});

describe('345차 (A) 오류 글의 날 원문', () => {
  it('(가) src/app·src/worker·src/sim에서 오류 값의 글을 꺼내는 줄이 표와 같다(새 자리는 판정과 함께 표에)', () => {
    const found = rawLines();
    const stray = found.filter((s) => !SITES.some(([f, snip]) => f === s.file && s.line.includes(snip)));
    const off = SITES.map(([f, snip, n]) => [f, snip, found.filter((s) => s.file === f && s.line.includes(snip)).length, n] as const).filter(([, , got, n]) => got !== n);
    expect([stray.map((s) => `${s.file}: ${s.line}`), off]).toEqual([[], []]);
    expect([found.length, SITES.reduce((n, r) => n + r[2], 0)]).toEqual([22, 22]);
  });

  it('(나) errorText: 알려진 까닭은 있는 원문, 내부 꼴뿐인 글은 「알 수 없는 오류가 났습니다.」 + 값은 console.warn에만(어긴 것 전체를 메시지로)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bad: string[] = [];
    for (const [what, value, readPath, want, toConsole] of UNITS) {
      const before = warn.mock.calls.length;
      const got = errorText(value, readPath);
      const sent = warn.mock.calls.slice(before);
      if (got !== want) bad.push(`${what}: 「${got}」 — 기대 「${want}」`);
      if (toConsole !== (sent.length === 1 && sent[0]![0] === value)) bad.push(`${what}: console.warn ${sent.length}번(값 그대로 ${toConsole ? '한 번' : '0번'}이어야)`);
    }
    warn.mockRestore();
    expect(bad, `errorText 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(다) 실제 앱: 실패마다 보인 글이 표와 같고 ①②④⑤ 어김은 둔 것뿐 — 한국어·영어 화면(어긴 것 전체를 메시지로)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const backend = memoryBackend();
    const app = new NcViewerApp(root, { recent: new RecentStore(backend) });
    dispose = await installLocalization(root);
    await settle();
    const got: Record<string, string> = {};
    const seen: Seen[] = [];
    const warned: string[] = [];
    const lastToast = (): Element | null | undefined => [...document.querySelectorAll('.toast.error')].at(-1)?.firstElementChild;
    const clearToasts = (): void => document.querySelectorAll('.toast').forEach((t) => t.remove());
    /** 한 실패를 하고 보인 칸(문서가 없으면 시작 화면 오류 칸, 있으면 마지막 오류 알림 상자)을 읽는다 */
    const step = async (id: string, lang: 'ko' | 'en', act: () => Promise<unknown>): Promise<void> => {
      clearToasts();
      const before = warn.mock.calls.length;
      await act();
      if (lang === 'en') await settle();
      const el = app.state().docName ? lastToast() : root.querySelector('.start-error:not([hidden])');
      const text = textOf(el);
      if (lang === 'ko') got[id] = text;
      seen.push({ id, lang, text, live: liveOf(el) });
      if (warn.mock.calls.length > before) warned.push(`${id} ${lang}`);
    };

    // 한국어 화면·문서 없음 — 시작 화면 오류 칸
    for (const [id, , act] of FAILS) await step(id, 'ko', () => act(app));
    // Q1 저장 공간 가득(최근 문서 두기 거절 — 문서는 열리고 오류 글 없음)
    let quota = 0;
    backend.put = async () => {
      quota++;
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
    clearToasts();
    const q1 = app.openFile(okFile('q1.nc'));
    if (await until(() => parseWorker()?.posted.at(-1)?.name === 'q1.nc')) reply(parseWorker()!);
    const opened = await q1;
    expect(await until(() => quota > 0, 2000)).toBe(true);
    const errs = document.querySelectorAll('.toast.error').length + (root.querySelector('.start-error:not([hidden])') ? 1 : 0);
    got.Q1 = errs || !opened ? `오류 글 ${errs} · 열림 ${opened}` : `(오류 글 없음 · 문서 ${app.state().docName} · 저장 공간 거절 ${quota ? '1번 이상' : '0번'})`;
    app.togglePanel(false);
    await settle();
    // 깎기(패널 닫힘 — 상태 줄이 보이지 않아 알림 상자): 켤 때마다 새 워커
    const sim = async (id: string, act: (w: FakeWorker) => void): Promise<void> =>
      step(id, 'ko', async () => {
        const n = simWorkers().length;
        await app.setSim(false);
        await app.setSim(true);
        if (await until(() => simWorkers().length > n)) act(simWorkers().at(-1)!);
        await settle();
      });
    const gen = (w: FakeWorker): number | undefined => w.posted.find((p) => p.type === 'init')?.gen;
    await sim('S1', (w) => w.onerror!(crash('Uncaught RangeError: Array buffer allocation failed')));
    await sim('S2', (w) => w.onmessage!({ data: { type: 'error', gen: gen(w), message: '[object Object]' } }));
    await sim('S3', (w) => w.onmessage!({ data: { type: 'error', gen: gen(w), message: 'undefined' } }));

    // 영어 화면: 깎기 알림 상자를 다시 옮기고(relangToasts), 실패를 다시 — 문서가 열려 있어 알림 상자
    document.querySelector<HTMLButtonElement>('.language-list [data-language="en"]')!.click();
    expect(await until(() => document.documentElement.lang === 'en')).toBe(true);
    await settle();
    const s3 = lastToast();
    seen.push({ id: 'S3', lang: 'en', text: textOf(s3), live: liveOf(s3) });
    for (const [id, , act] of FAILS) await step(id, 'en', () => act(app));

    warn.mockRestore();
    const faultsFound = seen.flatMap(faults);
    const bad = [
      ...Object.entries(TABLE)
        .filter(([id, want]) => got[id] !== want)
        .map(([id, want]) => `${id} ${FAILS.find(([k]) => k === id)?.[1] ?? ''}: 「${got[id] ?? '(없음)'}」 — 기대 「${want}」`),
      ...faultsFound.filter((f) => !KEEP.includes(f)).map((f) => `어김 ${f}: 「${seen.find((s) => f.startsWith(`${s.id} ${s.lang} `))?.text}」`),
      ...KEEP.filter((f) => !faultsFound.includes(f)).map((f) => `둔 것 ${f}가 이제 없음 — 표에서 뺄 것`),
      ...(JSON.stringify(warned) === JSON.stringify(WARNED) ? [] : [`console.warn 보낸 실패 ${JSON.stringify(warned)} — 표 ${JSON.stringify(WARNED)}`]),
      ...(seen.filter((s) => s.lang === 'en' && !s.text).map((s) => `${s.id} en: 보인 오류 글 없음`)),
    ];
    expect(bad, `날 원문 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });
});
