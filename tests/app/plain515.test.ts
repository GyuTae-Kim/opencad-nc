// @vitest-environment jsdom
/**
 * 515차: 325차 판단 거리 나머지 둘(형식 이름을 나열한 81자 한 문장·샌드박스 틀의 깎기 워커 글)과 326차 판단 거리(가르기 작업 — 건너뜀 한 줄·휴대폰 검사 워크플로).
 * 셋 모두 근거를 찾아 「풀림 — 같음」(앱 코드 0) — 이 파일은 그 가드다.
 * - P1 (가) `NOT_NC_MESSAGE`: 쉬운 글 지침의 문장 길이는 낱말 수(평균 15~20·위 25)이고 한 문장에 한 생각(digital.gov 「Express only one idea in each sentence」).
 *   81자는 확장자·형식 이름 글자 몫 — 한국어 원문(어절)과 빈칸으로 낱말을 가르는 en·de 값의 문장마다 낱말 25 이하, 둘째 문장(형식 이름 나열)은 할 일 하나.
 * - P2 (나) 샌드박스 틀(allow-same-origin 없음 — 출처 null): MDN `Worker()` — url은 「same-origin with the caller's document」, 어기면 SecurityError. 앱의 해석은 워커에서만이라
 *   해석 워커가 같은 까닭으로 먼저 막혀 문서가 열리지 않고 깎기 워커 만들기에 닿지 않는다 — 진짜 앱(jsdom)에서 열기 오류 칸에 원문(291차), 깎기 워커 시도 0, 날 글 0.
 *   P2b 대조: 해석은 되고 깎기 워커만 막히는 꼴(샌드박스가 만들 수 없음)에서만 날 글이 보인다(325차 lang="en" 길 — 이 길이 실제로 있다는 대조).
 * - P3 (다) 가르기 작업 `triage`는 조각이 여럿인 ci.yml에만(다른 워크플로 0) — 조건으로 건너뛴 작업은 Success라 필수 검사여도 병합을 막지 않음(GitHub Docs 「Status checks」).
 * 뷰어 코어는 가짜, 워커는 이름으로 가르는 가짜 Worker(plain325 꼴), rAF는 손으로 돌리는 줄, 기다림은 `vi.waitFor`(마감 안 조건 — ci-guard 13번·sleeps336),
 * 앱이 받는 조각은 미리(5번), 깎기 시계는 시험 끝에 비우고(18번) 가짜는 되돌린다(19번).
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
import { loadPanelInfo } from '../../src/app/panel';
import { NOT_NC_MESSAGE, parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI) 가드 꼴: 깎기 탭 장면 올리기 시계를 시험 끝에 비운다(이 파일은 깎기를 켠다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 가짜 Worker(이름으로 가름 — 막힘이면 만들 때 SecurityError) ─────────────────────────

interface Posted {
  type: string;
  id?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  static made: FakeWorker[] = [];
  /** 만들기 시도 이름(막혀 던진 것도) */
  static tried: string[] = [];
  /** 참이면 그 이름의 워커 만들기가 SecurityError(샌드박스 틀의 Chrome 글 꼴) */
  static blocked: (name: string) => boolean = () => false;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  readonly posted: Posted[] = [];
  readonly opts: { name?: string };
  constructor(_url: unknown, opts: { name?: string } = {}) {
    this.opts = opts;
    const name = opts.name ?? '';
    FakeWorker.tried.push(name);
    if (FakeWorker.blocked(name)) throw new DOMException(`Failed to construct 'Worker': Script at 'https://example.test/opencad-nc/assets/${name}.js' cannot be accessed from origin 'null'.`, 'SecurityError');
    FakeWorker.made.push(this);
  }
  postMessage(msg: Posted): void {
    this.posted.push(msg);
  }
  terminate(): void {}
}
const parseWorker = (): FakeWorker => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-parse').at(-1)!;
const triedSim = (): number => FakeWorker.tried.filter((n) => n === 'opencad-nc-sim').length;
/** 해석 워커처럼 받은 마지막 요청을 해석해 결과를 보낸다(parse.worker.ts open과 같은 길) */
function reply(w: FakeWorker): void {
  const req = w.posted.at(-1)!;
  const result = parseForView(req.name!, new Uint8Array(req.bytes!), req.nc ?? {}, () => {}, []);
  w.onmessage?.({ data: { id: req.id, type: 'done', result } });
}

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function runFrames(): void {
  for (let k = 0; k < 10 && frames.size; k++) {
    const now = [...frames.values()];
    frames.clear();
    const t = performance.now();
    for (const cb of now) cb(t);
  }
}
/** 조건이 설 때까지(마감 8초 — 그 사이 손 rAF 줄을 돌림) */
const until = (ok: () => boolean): Promise<void> =>
  vi.waitFor(
    () => {
      runFrames();
      if (!ok()) throw new Error('아직');
    },
    { timeout: 8000, interval: 5 },
  );
const bytes = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
const PROG = ['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F600', 'G1 X10', 'G1 Y10', 'G0 Z5', 'M30', ''].join('\n');
const toastWith = (raw: string): Element | undefined => [...document.querySelectorAll('.toast.error')].find((t) => t.textContent?.includes(raw));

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
  FakeWorker.tried = [];
  FakeWorker.blocked = () => false;
  frames.clear();
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
});
afterEach(() => {
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝(ci-guard 19번): 손 rAF 줄·가짜를 비운다(시계는 setupFiles가 비운다)
  frames.clear();
  FakeWorker.made = [];
  FakeWorker.tried = [];
  vi.unstubAllGlobals();
});

describe('515차 325·326차 판단 거리 — 풀림(같음) 가드', () => {
  it('P1 「NC 프로그램으로 보이지 않습니다」 원문: 81자는 형식 이름 몫 — 문장마다 낱말 25 이하(ko·en·de), 둘째 문장은 할 일 하나', () => {
    const value = (lang: string): string => (JSON.parse(read(`site/locales/${lang}.json`)) as Record<string, string>)[NOT_NC_MESSAGE]!;
    const sentences = (s: string): string[] => s.split(/\.\s+/);
    const words = (s: string): number[] => sentences(s).map((x) => x.trim().split(/\s+/).length);
    const ko = sentences(NOT_NC_MESSAGE);
    const table = { ko: words(NOT_NC_MESSAGE), en: words(value('en')), de: words(value('de')) };
    expect(table).toEqual({ ko: [4, 6], en: [8, 16], de: [7, 13] });
    expect(Object.values(table).flat().filter((n) => n > 25)).toEqual([]);
    // 81자(README 325차 셈) — 확장자 다섯·형식 이름 글자 몫이고, 할 일은 「여십시오」 하나
    expect([ko[1]!.length, (ko[1]!.match(/십시오/g) ?? []).length]).toEqual([81, 1]);
  });

  it('P2 샌드박스 틀(Worker 만들기 SecurityError): 열기는 원문으로 막히고 깎기 워커 만들기에 닿지 않음 — 날 글 0', async () => {
    FakeWorker.blocked = () => true;
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
    expect(await app.openBuffer('s.nc', bytes(PROG))).toBe(false);
    const startError = root.querySelector('.start-error:not([hidden])');
    expect(startError?.textContent ?? '').toContain('이 페이지 안에서는 파일을 열 수 없습니다');
    // 문서 없이 깎기를 켜려 해도 깎기 워커는 만들지 않는다(닿는 길 0)
    await Promise.resolve()
      .then(() => app.setSim(true))
      .catch(() => {});
    runFrames();
    expect([FakeWorker.tried.includes('opencad-nc-parse'), triedSim(), (document.body.textContent ?? '').includes('Failed to construct')]).toEqual([true, 0, false]);
  });

  it('P2b 대조(샌드박스가 만들 수 없는 꼴): 해석은 되고 깎기 워커만 막히면 그때만 날 글이 lang="en" 마디로 보임', async () => {
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
    const p = app.openBuffer('ok.nc', bytes(PROG));
    reply(parseWorker());
    expect(await p).toBe(true);
    app.togglePanel(false);
    FakeWorker.blocked = (n) => n === 'opencad-nc-sim';
    await app.setSim(true);
    await until(() => !!toastWith('Failed to construct'));
    const raw = [...toastWith('Failed to construct')!.querySelectorAll('[lang="en"]')].some((e) => e.textContent?.includes('Failed to construct'));
    expect([triedSim() > 0, raw]).toEqual([true, true]);
  });

  it('P3 가르기 작업 triage는 ci.yml에만 — 다른 워크플로 0, 조건은 실패·홀로 취소 때만(모두 통과면 건너뜀 — Success)', () => {
    const dir = '.github/workflows';
    const files = readdirSync(join(ROOT, dir))
      .filter((f) => /\.ya?ml$/.test(f))
      .sort();
    const withTriage = files.filter((f) => /^ {2}triage:\s*$/m.test(read(`${dir}/${f}`)));
    expect(withTriage).toEqual(['ci.yml']);
    expect(read(`${dir}/ci.yml`)).toContain("if: ${{ !cancelled() && (contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled')) }}");
  });
});
