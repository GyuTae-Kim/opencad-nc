// @vitest-environment jsdom
/**
 * 274차: 처리하지 않은 약속 거절·잡히지 않은 오류 전수 감사 — 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통, 273차 꼴)에서
 * 거절될 수 있는 약속을 가짜로 거절시키고(해석 요청 `vi.spyOn(…).mockRejectedValueOnce`·문서 바이트 사본 RangeError·깎기 문서 값 정하기 RangeError·
 * 최근 문서 바탕 실패·그림 만들기 거절) 사용자가 누르는 길(정보 탭 고르기·파일 칸·메뉴·버튼)로 불러, 알림 글·덮개(busy) 걷힘·고른 값이 문서 값으로 돌아옴·
 * 켜짐과 막대가 맞음·처리하지 않은 거절 0을 단언한다.
 * - (가)·(다) 고친 것: R1·R2 다시 읽기(실패 뒤 정보 탭 고른 값이 남음·사본이 try 밖), A1 파일 더하기(사본이 try 밖), J1 여러 파일 열기(성공 뒤 최근 문서 사본 —
 *   열린 문서를 거절로 돌려줌), S1 깎기 켜기(문서 값 정하기가 try 밖 — 켜짐만 남음).
 * - (나)·둠 굳힘: B1 최근 문서 바탕 실패(읽기·모두 지우기 — 있는 글, 덮개 걷힘), B2 그림 저장 거절(알림, 다시 누르면 다시 함).
 * - (라)·정적: 앱이 버리는 약속 자리 표(새 자리가 생기면 실패 — 거절될 수 있는지 보고 표에 더한다)·고친 자리의 사본·prepare가 try 안·전역 거절 듣개 0(판단 — 콘솔만).
 * 감사 표는 .runtime/r274/progress.md(P1~P17). 시험이 어긴 것 목록 전체를 메시지로 낸다. 가짜(spy·전역)는 시험마다·파일 끝에 되돌린다(19번 — 시계는 setupFiles도).
 */
import { File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  /** 깎기 문서 값 정하기의 전체 글 풀기를 던지게(아주 큰 파일 — 글 길이 한도 흉내) */
  const big = { on: false };
  /** 그림 만들기(toBlob) — 시험이 바꾼다 */
  const shot = { blob: (): Promise<Blob> => Promise.resolve(new Blob(['png'])) };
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
    toBlob(): Promise<Blob> {
      return shot.blob();
    }
  }
  return { FakeViewer, big, shot };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('../../src/text', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/text')>();
  return {
    ...m,
    sourceText: (src: Parameters<typeof m.sourceText>[0]): string => {
      if (fake.big.on) throw new RangeError('Invalid string length');
      return m.sourceText(src);
    },
  };
});

import { NcViewerApp } from '../../src/app/app';
import { ParseWorkerClient } from '../../src/app/client';
import { RecentStore } from '../../src/app/recent';
import { NC_SAMPLE_NAME } from '../../src/view/sample';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기를 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(273차 꼴), 깎기 요청은 받기만 ─────────────────────────
const parseScope = {
  onmessage: null as ((ev: { data: unknown }) => void) | null,
  onmessageerror: null as unknown,
  to: null as FakeWorker | null,
  postMessage(msg: unknown): void {
    const w = this.to;
    if (w && !w.terminated) w.onmessage?.({ data: msg });
  },
};
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {}
  postMessage(msg: unknown): void {
    if (this.opts.name !== 'opencad-nc-parse') return;
    setTimeout(() => {
      if (this.terminated) return;
      parseScope.to = this;
      try {
        parseScope.onmessage!({ data: msg });
      } catch (e) {
        this.onerror?.(new ErrorEvent('error', { message: `Uncaught ${(e as Error).name}: ${(e as Error).message}`, cancelable: true }));
      } finally {
        parseScope.to = null;
      }
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}

// ───────────────────────── 앱·관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

type DocPeek = { doc: { name: string; nc?: { source: { bytes: Uint8Array } } } | null };
function makeApp(recent: RecentStore = new RecentStore(memoryBackend())): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent });
}
const docOf = (app: NcViewerApp): DocPeek['doc'] => (app as unknown as DocPeek).doc;
function within<T>(p: Promise<T>, ms: number): Promise<T | '응답 없음'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<'응답 없음'>((r) => (timer = setTimeout(() => r('응답 없음'), ms)))]).finally(() => clearTimeout(timer));
}
/** 조건이 설 때까지(마감 시간 — ci-guard 13번). 고치기 전에는 오지 않는 것을 기다리는 곳은 짧게 */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
const errorsShown = (): string =>
  [document.querySelector<HTMLElement>('.start-error:not([hidden])')?.textContent ?? '', ...[...document.querySelectorAll('.toast')].map((t) => t.textContent ?? '')].filter(Boolean).join(' | ');
const select = (label: string): HTMLSelectElement | null => document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
/** 열린 문서의 바이트 사본(slice)만 던지게 한다(메모리가 모자람 흉내 — 다른 Uint8Array 사본은 그대로) */
function failDocCopy(app: NcViewerApp): void {
  const real = Uint8Array.prototype.slice;
  (vi.spyOn(Uint8Array.prototype, 'slice') as unknown as { mockImplementation(f: (this: Uint8Array, s?: number, e?: number) => Uint8Array): void }).mockImplementation(function (this: Uint8Array, s?: number, e?: number) {
    if (this === docOf(app)?.nc?.source.bytes) throw new RangeError('Array buffer allocation failed');
    return real.call(this, s, e);
  });
}
const textFile = (name: string, text: string): File => new NodeFile([text], name) as unknown as File;
const simItems = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]')].filter((b) => b.textContent === '소재 깎기');

const MAIN = ['%', 'O1000 (MAIN)', 'G21 G17 G90 G54', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'M98 P1001', 'G0 X100 Y0', 'M30', '%', ''].join('\n');
const SUB = ['%', 'O1001 (SUB A)', 'G1 Z-1 F100', 'X10', 'G0 Z5', 'M99', '%', ''].join('\n');

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  vi.stubGlobal('self', parseScope);
  await import('../../src/worker/parse.worker');
  vi.unstubAllGlobals();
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
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
  uncaught.length = 0;
});
afterEach(() => {
  fake.big.on = false;
  fake.shot.blob = () => Promise.resolve(new Blob(['png']));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('(가)·(다) 거절될 수 있는 약속 — 고친 것', () => {
  it('R1·R2 다시 읽기: 해석 실패·문서 사본 메모리 실패 → 알림, 덮개 걷힘, 정보 탭 「G-code 형식」이 문서 값으로 돌아옴', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    window.opencadApp!.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    expect(await until(() => !!select('G-code 형식'))).toBe(true);
    const bad: string[] = [];
    const pick = (): string => {
      const sel = select('G-code 형식')!;
      const v = sel.options[1]!.value;
      sel.value = v;
      sel.dispatchEvent(new Event('change'));
      return v;
    };
    // R1: 해석 요청이 거절(워커 멈춤 — 있는 글)
    vi.spyOn(ParseWorkerClient.prototype, 'open').mockRejectedValueOnce(new Error('해석 워커가 멈췄습니다(메모리가 모자랄 수 있습니다)'));
    const v1 = pick();
    if (!(await until(() => errorsShown().includes('다시 읽지 못했습니다') && idle(app), 1500))) bad.push(`R1 알림·덮개(알림 「${errorsShown()}」, 덮개 ${!idle(app)})`);
    await tick();
    if (select('G-code 형식')?.value !== 'auto') bad.push(`R1 실패한 다시 읽기 뒤 정보 탭 고르기가 고른 값 그대로(${select('G-code 형식')?.value} — 고른 ${v1}, 문서는 자동)`);
    vi.restoreAllMocks();
    // R2: 다시 읽을 사본(열린 문서 바이트)을 만들 메모리가 없음
    const before = document.querySelectorAll('.toast.error').length;
    failDocCopy(app);
    pick();
    if (!(await until(() => document.querySelectorAll('.toast.error').length > before && idle(app), 1500))) bad.push(`R2 사본 실패에 알림 없음(알림 「${errorsShown()}」, 덮개 ${!idle(app)})`);
    else if (!errorsShown().includes('메모리가 모자라')) bad.push(`R2 알림이 메모리 글이 아님(「${errorsShown()}」)`);
    await tick();
    if (select('G-code 형식')?.value !== 'auto') bad.push(`R2 정보 탭 고르기가 고른 값 그대로(${select('G-code 형식')?.value})`);
    vi.restoreAllMocks();
    // 다시 고르면 다시 읽는다(같은 값을 다시 고를 수 있음)
    pick();
    if (!(await until(() => (docOf(app) as unknown as { ncOptions: { dialect?: string } }).ncOptions.dialect === select('G-code 형식')?.value && idle(app), 1500))) bad.push('R 다시 고르기로 다시 읽지 못함');
    await tick();
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('A1 파일 더하기: 열린 문서 사본을 만들 메모리가 없음 → 알림(있는 글), 덮개 없음, 열린 문서 그대로', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    const bad: string[] = [];
    failDocCopy(app);
    app.chooseFile(true);
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [textFile('O1001.nc', SUB)] });
    input.dispatchEvent(new Event('change'));
    if (!(await until(() => errorsShown().includes('메모리가 모자라'), 1500))) bad.push(`A1 더하기 실패에 알림 없음(「${errorsShown()}」)`);
    await tick();
    if (!idle(app)) bad.push('A1 덮개가 남음');
    if (docOf(app)?.name !== NC_SAMPLE_NAME) bad.push(`A1 열린 문서가 바뀜(${docOf(app)?.name})`);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('J1 여러 파일 열기: 연 뒤 최근 문서에 둘 사본을 만들 메모리가 없어도 열린 작업은 열림으로 끝난다(넣은 페이지에 true — 거절 아님)', async () => {
    const recent = memoryBackend();
    const app = makeApp(new RecentStore(recent));
    failDocCopy(app);
    let got: unknown;
    try {
      got = await within(app.openFiles([textFile('main.nc', MAIN), textFile('O1001.nc', SUB)]), 3000);
    } catch (e) {
      got = `거절: ${(e as Error).message}`;
    }
    await tick();
    const bad: string[] = [];
    if (got !== true) bad.push(`J1 openFiles 결과 ${String(got)}(문서 ${docOf(app)?.name})`);
    if (docOf(app)?.name !== 'main.nc') bad.push(`J1 작업이 열리지 않음(${docOf(app)?.name})`);
    if (!idle(app)) bad.push('J1 덮개가 남음');
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('S1 깎기 켜기: 문서 값 정하기가 던짐(아주 큰 파일 — 글 길이 한도) → 알림(있는 글), 켜짐과 메뉴 aria-checked가 맞음, 작게 되면 다시 켜기가 계산', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    const bad: string[] = [];
    fake.big.on = true;
    simItems()[0]!.click();
    if (!(await until(() => errorsShown().includes('시뮬레이션을 계산하지 못했습니다'), 1500))) bad.push(`S1 켜기 실패에 알림 없음(「${errorsShown()}」)`);
    else if (!errorsShown().includes('메모리가 모자랍니다')) bad.push(`S1 알림이 메모리 글이 아님(「${errorsShown()}」)`);
    await tick();
    const on = String(!!app.state().sim?.on);
    const checks = simItems().map((b) => b.getAttribute('aria-checked'));
    if (checks.some((c) => c !== on)) bad.push(`S1 켜짐(${on})과 메뉴 aria-checked(${checks.join(',')})가 다름`);
    // 다시: 끄고 켜면(이번에는 풀림) 계산을 시작한다 — 실패한 정하기가 열쇠를 남겨 막지 않음
    fake.big.on = false;
    if (app.state().sim?.on) simItems()[0]!.click();
    expect(await until(() => !app.state().sim?.on, 1000)).toBe(true);
    simItems()[0]!.click();
    if (!(await until(() => !!app.state().sim?.on && !!app.state().sim?.computing, 1500))) bad.push(`S1 다시 켜기가 계산을 시작하지 않음(켜짐 ${app.state().sim?.on}, 계산 ${app.state().sim?.computing})`);
    await tick();
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });
});

describe('(나)·둠 굳힘 — 안에서 다 잡는 약속', () => {
  it('B1 최근 문서 바탕이 실패해도(읽기·모두 지우기) 있는 글로 알리고 덮개가 걷힌다', async () => {
    const backend: MemoryBackend = memoryBackend();
    const recent = new RecentStore(backend);
    expect(await recent.add('kept.nc', new TextEncoder().encode(SUB).buffer as ArrayBuffer)).toBe(true);
    const app = makeApp(recent);
    expect(await until(() => !!document.querySelector('.recent-open'))).toBe(true);
    const bad: string[] = [];
    backend.fail = true;
    document.querySelector<HTMLButtonElement>('.recent-open')!.click();
    if (!(await until(() => errorsShown().includes('저장된 내용을 읽지 못했습니다') && idle(app), 1500))) bad.push(`B1 읽기 실패(알림 「${errorsShown()}」, 덮개 ${!idle(app)})`);
    document.querySelector<HTMLButtonElement>('.recent-clear')!.click();
    if (!(await until(() => errorsShown().includes('최근 문서를 지우지 못했습니다'), 1500))) bad.push(`B1 모두 지우기 실패(「${errorsShown()}」)`);
    await tick();
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('B2 그림 저장: 그림 만들기가 거절 → 알림, 다시 누르면 다시 만든다(눌림 풀림)', async () => {
    const app = makeApp();
    expect(await within(app.openSample(), 3000)).toBe(true);
    const bad: string[] = [];
    let calls = 0;
    fake.shot.blob = () => (calls++, Promise.reject(new Error('context lost')));
    const btn = document.querySelector<HTMLButtonElement>('button.tbtn[aria-label="PNG 저장"]')!;
    btn.click();
    if (!(await until(() => errorsShown().includes('그림을 저장하지 못했습니다'), 1500))) bad.push(`B2 알림 없음(「${errorsShown()}」)`);
    btn.click();
    if (!(await until(() => calls === 2, 1500))) bad.push(`B2 다시 누름이 받아지지 않음(만들기 ${calls}번)`);
    await tick();
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });
});

describe('(라)·정적 — 버리는 약속 자리 표', () => {
  it('Z1 앱이 버리는(void) 약속 자리는 표(progress P1~P17) 그대로, 고친 자리의 사본·문서 값 정하기는 try 안, 전역 거절 듣개 0(판단 — 콘솔만)', () => {
    const bad: string[] = [];
    // 약속이 아닌 void(대입·동기 함수·듣개 달기·배열 넣기·떼기)
    const notPromise = new Set(['document.addEventListener', '(pressedAt', 'el.remove', '(textPicked']);
    // 앱이 버리는 약속: 거절될 수 없거나(안에서 다 잡음) 알림 길이 따로 있는 것 — 새 자리가 생기면 그 함수가 거절될 수 있는지 보고 이 표에 더한다
    const expected: Record<string, number> = {
      'app.ts this.setSim': 3,
      // 491차: 저장 공간이 차서 오래된 최근 문서를 지운 뒤 목록 다시 그리기(recent.onFreed) 하나 더 — renderRecent는 list가 잡아 거절 없음(303차 꼴)
      'app.ts this.renderRecent': 5,
      'app.ts this.addFiles': 1,
      // 596차: 한 개를 고르거나 놓아도 openFiles로(목표 모양인지 그 안에서 가른다 — 한 개면 그 안에서 openFile, 둘 다 안을 try로 다 잡아 거절 없음) 2 → 3, openFile 2 → 0, 앱으로 연 파일의 (files.length 1 → 0
      'app.ts this.openFiles': 3,
      'app.ts this.savePng': 2,
      'app.ts this.startFromUrl': 1,
      'app.ts this.clearRecent': 1,
      'app.ts this.openRecent': 1,
      'app.ts this.removeRecent': 1,
      'app.ts saved?.then': 1,
      'app.ts this.recent.add': 1,
      // 303차: 최근 문서 「되돌리기」(undoRecent) — restore는 안을 try로 다 잡고 뒤 renderRecent는 list가 잡아 거절 없음
      'app.ts this.recent.restore': 1,
      // 364차: 탭 복귀 최근 문서 다시 읽기(reloadRecent) — tryList가 안을 잡고(못 읽으면 null) 다시 그리기는 막 읽은 목록이라 거절 없음
      'app.ts this.reloadRecent': 1,
      'app.ts loadViewerCore': 1,
      'app.ts this.ensureMeasureTools': 1,
      'app.ts this.reparse': 1,
      'app.ts registerServiceWorker': 1,
      'app.ts (await': 2,
      'app.ts loadViewerUi': 1,
      // 유입 ④-1: 「주소로 열기」 상자 조각 받기(.catch가 실패 알림 — 단축키 창과 같은 꼴) 1 → 2
      // 유입 ④-2: 공유용 HTML 조각 받기(받기 실패는 둘째 then 인자가 알림, saveShareFile은 안에서 다 잡아 거절 없음) 2 → 3
      // 유입 ⑤: 위챗 알림 띠 모듈 받기(위챗일 때만 — 받지 못하면 둘째 then 인자가 띠 없이 끝냄) 3 → 4
      // 583차: 놓은 폴더 열기 조각 받기(받기 실패는 둘째 then 인자가 다시 시도 알림, dropFolders는 안을 try로 다 잡아 알림 — 거절 없음) 4 → 5
      'app.ts import': 1,
      // 646차: 깃발을 내리는 것(약속이 아님 — 주소로 열기 · 공유용 HTML · 단축키 창)
      'app.ts (this.addressOpen': 1,
      'app.ts (this.shareBusy': 1,
      'app.ts (this.keysHelp': 1,
      // 646차: 조각을 받아 여는 자리(dom.ts openLate — then의 둘째가 받음. 여는 일은 저마다 안에서 잡는다: 폴더 열기 · 가공 짓기). 시작 화면의 예제 열기도 그 꼴의 단추로
      'dom.ts load': 1,
      'dom.ts run': 1,
      // 646차: 짓기(catch가 상자에 적음) · 새 문서로 열기(app.openBuffer가 안에서 잡음)
      'craft-ui.ts run': 1,
      // 650차: 열고 나서 도면의 윤곽을 적는 것과 남은 귀를 잇는 것, 654차: 물림마다의 글을 여는 것(app.openBuffer가 안에서 잡음)
      // 660차: 규격 하나의 글을 새 문서로 여는 것 3 → 4
      'craft-ui.ts enter': 4,
      // 648차: 도면 읽기(catch가 상자에 적음)와 선 잇기(안의 try가 모두 잡아 상자에 적음)
      'craft-draw-ui.ts this.read': 1,
      'craft-draw-ui.ts (async': 1,
      // 660차: 일감 읽기와 열기(catch가 상자에 적음), 되돌리기(도면을 다시 드는 일 — 이미 한 번 읽은 것), 규격마다 짓기와 CSV 읽기(catch가 상자에 적음), 도면의 선을 기다리는 것(거절 없음)
      'craft-job-ui.ts undo': 1,
      // 661차: 3D 모형 열기 · 읽기(catch가 상자에 적음)와 재기(안의 try가 모두 잡아 상자에 적음)
      'craft-solid-ui.ts this.open': 1,
      'craft-solid-ui.ts this.read': 1,
      'craft-solid-ui.ts (async': 1,
      'craft-job-ui.ts this.read': 1,
      'craft-job-ui.ts open': 1,
      'craft-sizes-ui.ts this.run': 1,
      'craft-sizes-ui.ts this.read': 1,
      'craft-turn-ui.ts waits.push': 1,
      'craft-ui.ts waits.push': 1,
      // 647차: 선반의 상자도 같은 꼴
      'craft-turn-ui.ts run': 1,
      'craft-turn-ui.ts host.openBuffer': 1,
      // 595차(596차에 app.ts에서 옮김): 놓은 목표 모양 파일 — 정보 탭 조각 받기(받기 실패는 둘째 then 인자가 다시 시도 알림, startTarget은 기다림 없음)
      'notices.ts loadPanelInfo': 1,
      // 유입 ④-1: 주소 칸으로 연 주소 받기(openUrl — 받기·열기 실패는 안에서 잡아 오류 글, 거절 없음)·링크 복사(클립보드 쓰기 성공·실패 둘 다 알림으로 받음)
      'app.ts this.openUrl': 1,
      'app.ts Promise.resolve': 1,
      // 574차: 내보내기 조각 받기(withExport — 실패는 둘째 인자가 받아 다시 시도 알림, 저장 실패는 export-data.ts attempt가 잡음)
      // 575차: 견주기 — start는 안을 try로 다 잡아 거절 없음(켤 때·다시 읽은 뒤), 조각 받기 실패는 둘째 then 인자가 다시 시도 알림, 카메라 옮기기(코어 flyTo — 실패하지 않고 닿지 못하면 false)
      // 578차: 다른 판 하나 열기(판 줄·「다음 다른 판」 — 파일을 읽지 못한 것은 openFile이 안에서 잡아 오류 글, 거절 없음)
      // 587차: 옮긴 가공의 줄에서 그 짝 열기(위와 같은 함수) 2 → 3
      'compare-set.ts openPair': 3,
      // 584차: 짝을 고친 뒤 다시 견주기(start는 안을 try로 다 잡아 거절 없음)
      'compare-set.ts this.start': 1,
      // 586차: 저장한 표에서 고친 짝 되살리기(파일 읽기·풀기는 안에서 try로 잡아 알림, 뒤는 기다림 없는 그리기 — 거절 없음)
      'compare-set.ts this.restore': 1,
      // 588차: 한꺼번에 인쇄·저장(gather — 안을 try로 다 잡아 알림, 조각 받기 실패는 다시 시도 알림 — 거절 없음): 인쇄·저장 버튼과 다시 시도
      'compare-set.ts this.gather': 3,
      // 591차: 견주기를 켜는 일과 차이로 가는 일을 compare-frame.ts로 옮김(목표 모양과 함께 씀)
      'compare-frame.ts c.start': 1,
      // 590차: 깎은 모양 견주기(begin — 쉼 뒤를 try로 다 잡아 상태 글로 알림, 거절 없음): 켤 때·다시 시도·공구 표를 고치고 돌아온 때·셈하는 동안 고친 때
      'shape-ui.ts this.begin': 4,
      'compare-frame.ts v.flyTo': 1,
      // 591차: 목표 모양과 견주기 — begin은 위와 같은 함수, 놓는 자리를 고친 뒤와 읽는 동안 면이 바뀐 뒤도(거절 없음). shape-setup.ts의 것은 배열에 넣은 수를 버리는 줄(약속 아님)
      // 592차: 아래에서 깎는 프로그램을 다 읽은 뒤(resume) 2 → 3. 그 파일 읽기(open)는 읽기·풀기를 try로 다 잡아 그 묶음의 줄로 알리고 뒤는 기다림 없는 그리기(거절 없음)
      'target-ui.ts this.begin': 3,
      // 596차: 나눌 자리를 고른 것도 같은 open(다시 읽기의 거절도 그 안의 try가 잡음) 1 → 2
      // 597차: 물림의 목록을 고친 뒤의 읽기를 load로 모으고 한곳(renew)에서 부름(파일 읽기와 토막 나누기를 물림마다 try로 다 잡아 그 물림의 줄로 알림 — 거절 없음) open 2 → load 1
      'target-ui.ts this.load': 1,
      'target-ui.ts this.shape.begin': 1,
      'shape-setup.ts out.doubts.push': 1,
      'doc-late.ts d.compare?.start': 1,
      // 591차: 목표 모양 조각 받기(같은 둘째 then 인자가 다시 시도 알림) 1 → 2
      // 618차: 기계의 이동 범위 조각 받기(같은 둘째 then 인자) 2 → 3 · 셈하기(거절은 묶음의 말로) · 기계 파일 읽기(둘째 then 인자가 알림) · 해석기의 답을 쓰지 않음(약속이 아님)
      // 620차: 옮기기 점검 조각 받기(같은 둘째 then 인자) 3 → 4 · 다시 견주기(compare-ui.ts start — 읽기를 try로 다 잡아 탭의 말로) · 다시 그리기(기다림 없음)
      // 623차: 공구 준비표 조각 받기(같은 둘째 then 인자) 4 → 5 · 길이 재기(둘째 then 인자가 알림) · 더한 프로그램 읽기(파일마다 try로 다 잡음)
      // 645차: 자리마다의 원점 조각(panel-info.ts 7 → 8 — then의 둘째가 받음), 원점을 고치면 다시 읽기(알림은 reparse 안에서)
      'panel-info.ts import': 8,
      'seat-ui.ts p.host.reparse': 1,
      // 624차: 길이 재기를 차례로 기다리게 바꿈(끝의 catch가 알림) p.host 1 → 0, (async 1 → 2 · 옮기고 돌리기 — 공구를 부르는 줄 찾기(글만 훑음), 짓고 견주기(끝의 catch가 상자의 말로 알림)
      'kit-ui.ts (async': 2,
      'place-ui.ts sliced': 1,
      'place-ui.ts (async': 1,
      // 625차: 합치기 — 프로그램 더하기(파일마다의 catch가 알림), 짓고 견주기(끝의 catch가 상자의 말로 알림)
      'join-ui.ts (async': 1,
      'join-ui.ts build': 1,
      // 630차: 선반 합치기 — 연 파일 읽기(끝의 catch가 알림)와 프로그램 더하기(파일마다의 catch가 알림), 홀로 깎아 거리 읽기(까닭이면 빈 값), 짓고 견주기(끝의 catch가 상자의 말로 알림)
      'join-turn-ui.ts (async': 2,
      'join-turn-ui.ts measure': 1,
      'join-turn-ui.ts build': 1,
      // 626차: 구멍 점검 — 모으기(끝의 catch가 알림) · 프로그램 더하기(파일마다의 catch가 알림), 줄 번호 — 짓고 견주기(끝의 catch가 상자의 말로 알림)
      'hole-ui.ts work': 1,
      'hole-ui.ts (async': 1,
      'number-ui.ts (async': 1,
      // 627차: 펼치기와 나누기 — 짓고 견주기(끝의 catch가 상자의 말로 알림)
      'unfold-ui.ts build': 1,
      // 632차: 재기(안에서 잡음) · 짓기(catch) · 온 만큼과 한도 적기(약속이 아님)
      'feeds-ui.ts build': 1,
      'feeds-ui.ts (async': 1,
      'feeds-ui.ts (told.textContent': 1,
      'feeds-ui.ts limits.set': 1,
      // 634차: 재기(안에서 잡음) · 앞 판을 재기(안에서 잡음) · 답과 온 만큼 적기(약속이 아님)
      'power-ui.ts (async': 1,
      'power-ui.ts against': 1,
      'power-ui.ts (told.textContent': 2,
      'power-ui.ts (at.textContent': 1,
      // 636차: 치수 찾기(안에서 잡음 — 열 때와 적힌 길을 고를 때)
      'gauge-ui.ts look': 2,
      // 638차: 걸 차례 — 상자 조각 받기(then의 둘째가 받음), 차례 찾기(catch가 상자에 적음), 인쇄 조각 받기(then의 둘째가 받음)와 인쇄(printNow — 그림이 없어 던지지 않음)
      // 639차: 견적 상자 조각 받기(kit-ui.ts 1 → 2), 인쇄 조각 받기와 인쇄, 엑셀 쓰기 조각 받기(모두 then의 둘째가 받음)
      'cost-ui.ts import': 1,
      // 640차: 비중과 단가 파일 읽기(then의 둘째가 알림), 공구 바꿔 보기 — 상자 조각 받기(kit-ui.ts 2 → 3), 깎아 보기와 짓기(안에서 잡아 상자에 적음), 인쇄 조각 받기(then의 둘째가 받음)와 인쇄
      'cost-ui.ts f.text': 1,
      // 641차: 남은 살 깎기 — 상자 조각 받기(kit-ui.ts 3 → 4), 찾기(안에서 잡아 상자에 적음), 인쇄 조각 받기(then의 둘째가 받음)와 인쇄, 고른 길 알리기. 나머지는 약속이 아니라 값을 버리는 줄(글 바꾸기 · 까닭 적기 · 저장)
      'rest-ui.ts run': 1,
      'rest-ui.ts p.host.simLoader': 1,
      'rest-ui.ts import': 1,
      'rest-ui.ts x.printNow': 1,
      'rest-ui.ts (percent.textContent': 1,
      'rest-ui.ts (x.whys': 4,
      'cost-ui.ts (all': 1,
      'swap-ui.ts run': 1,
      'swap-ui.ts write': 1,
      'swap-ui.ts p.host.simLoader': 1,
      'swap-ui.ts import': 1,
      'swap-ui.ts x.printNow': 1,
      'cost-ui.ts m.printNow': 1,
      'export-data.ts import': 1,
      // 642차: 소재 고르기 — 상자 조각 받기(kit-ui.ts 4 → 5), 셈하기(sliced — then의 둘째가 상자에 적음), 인쇄 조각 받기(then의 둘째가 받음)와 인쇄. 나머지는 약속이 아니라 값을 버리는 줄.
      // 남은 살 깎기 — 한 파일로 잇기(link — 안에서 잡아 상자에 적음)와 까닭 적기
      // 643차: 돌리기 전 확인 — 상자 조각 받기(panel-info.ts 6 → 7), 깎기 조각 받기 · 인쇄 조각 받기(then의 둘째가 받음), 깎아 보기 · 프로그램 더하기 · 여는 일(안에서 잡음). 섞어 자르기의 셈(buy-ui.ts sliced 1 → 2, then의 둘째). 컨트롤러를 고르면 다시 읽기(notices.ts 1 → 2)
      'check-ui.ts p.host.simLoader': 1,
      'check-ui.ts heavyRun': 1,
      'check-ui.ts import': 1,
      'check-ui.ts m.printNow': 1,
      'check-ui.ts (async': 2,
      'buy-ui.ts sliced': 2,
      'buy-ui.ts import': 1,
      'buy-ui.ts m.printNow': 1,
      'buy-doc.ts (t': 1,
      'buy-doc.ts out.bad.push': 1,
      'rest-ui.ts link': 1,
      'rest-ui.ts (x.one': 1,
      'kit-ui.ts import': 5,
      'queue-ui.ts solve': 1,
      'queue-ui.ts import': 1,
      'queue-ui.ts m.printNow': 1,
      // 637차: 셈하기(안에서 잡음) · 짓기(catch가 상자에 적음)
      // 639차 검토: 거칠기 셈을 다시 할 수 있게 이름을 붙임((async 1 → run 2: 처음과 다시 셈하기). 기다리는 것은 모두 try 안이고, catch는 까닭을 적는다
      'finish-ui.ts run': 2,
      'finish-ui.ts build': 1,
      // 635차: 읽기(안에서 잡음) · 짓기(catch가 상자에 적음)
      'tour-ui.ts (async': 1,
      'tour-ui.ts build': 1,
      // 622차: 견준 파일의 시간을 다시 재기(조각 받기 실패는 timeAside가 잡음)
      'compare-ui.ts docLate': 1,
      'port-ui.ts this.start': 1,
      'port-ui.ts (d.panelTab': 1,
      'reach-ui.ts look': 2,
      // 619차: 파일 읽기를 book-ui.ts로 옮김(같은 둘째 then 인자)
      'book-ui.ts f.text': 1,
      // 577차: 견주기 조각을 문서 갈래로 고름(위와 같은 둘째 then 인자)·작업 시트(printSheet는 안을 try로 다 잡아 알림 — 거절 없음, 조각 받기 실패는 둘째 then 인자)
      'panel-info.ts (d.nc': 1,
      'panel-info.ts m.printSheet': 1,
      // 615차: 줄 고치기 조각 받기(받지 못하면 다시 시도 알림) · 고친 글 다시 읽기(거절은 화면의 말로) · 남겨 두기와 되살릴 것 찾기(edit-store.ts가 삼킴) · 저장 상자의 견주기(거절은 상자의 말로)
      // 616차: 다시 시작 조각 받기(같은 둘째 then 인자) 2 → 3 · 상자 열기(바이트를 읽는 것뿐) · 짓고 견주기(끝의 catch가 상자의 말로 알림)
      // 624차: 옮기고 돌리기 조각 받기(같은 둘째 then 인자) 3 → 4
      // 626차: 줄 번호 조각 받기 4 → 5
      // 630차: 합치기 조각은 선반이면 다른 것을 받는다(같은 둘째 then 인자) import 7 → 6
      // 634차: 깎는 힘과 동력 조각 받기 7 → 8, 635차: 빈 이동 줄이기 조각 받기 8 → 9, 636차: 첫 제품 상자 조각 받기 9 → 10, 637차: 거칠기 상자 조각 받기 10 → 11
      'doc-late.ts import': 11,
      'doc-late.ts (p.doc?.nc?.lathe': 1,
      // 625차: 합치기 조각 받기(같은 둘째 then 인자)
      'doc-late.ts m.startRestart': 1,
      'restart-ui.ts (async': 1,
      // 621차: 찾아 바꾸기 — 줄 훑기와 얹기(글자만 다루는 셈이라 거절 없음)
      'replace-ui.ts scan': 4,
      'replace-ui.ts sliced': 1,
      'edit-ui.ts this.client.open': 1,
      'edit-ui.ts (this.error': 2,
      'edit-ui.ts editStore.write': 1,
      'edit-ui.ts this.compare': 1,
      'notices.ts recallEdit': 1,
      'i18n.ts changeLanguage': 1,
      // 614차: 닿은 줄을 CSV로 저장(안을 try로 다 잡아 알림 — 거절 없음)
      'sim.ts this.saveTouches': 1,
      'main.ts installLocalization': 1,
      'notices.ts host.reparse': 2,
      // 644차: Mach의 휴지를 고르면 다시 읽기(알림은 reparse 안에서)
      'panel-info.ts host.reparse': 2,
      'panel.ts load': 1,
    };
    const seen: Record<string, number> = {};
    for (const dir of ['src/app', 'src/view']) {
      for (const f of readdirSync(join(ROOT, dir)).filter((n) => n.endsWith('.ts'))) {
        const src = read(`${dir}/${f}`);
        for (const m of src.matchAll(/(?:^|[\s{;])void[ \t]+(?!0)(\(?[\w$.?]+)/gm)) {
          if (notPromise.has(m[1]!)) continue;
          const key = `${f} ${m[1]}`;
          seen[key] = (seen[key] ?? 0) + 1;
        }
      }
    }
    for (const k of new Set([...Object.keys(expected), ...Object.keys(seen)])) if (expected[k] !== seen[k]) bad.push(`버리는 약속 자리 ${k}: 표 ${expected[k] ?? 0} / 소스 ${seen[k] ?? 0}`);
    const app = read('src/app/app.ts');
    const sim = read('src/app/sim.ts');
    const span = (s: string, from: string, to: string): string => {
      const a = s.indexOf(from);
      return a < 0 ? '' : s.slice(a, s.indexOf(to, a));
    };
    const insideTry = (body: string, risky: string): boolean => body.includes(risky) && body.indexOf('try {') >= 0 && body.indexOf('try {') < body.indexOf(risky);
    if (!insideTry(span(app, 'async reparse(', 'const res = await this.client.open(d.name'), '.slice()')) bad.push('reparse: 문서 사본(slice)이 try 밖');
    if (!insideTry(span(app, 'async reparse(', 'const res = await this.client.open(d.name'), 'TextEncoder')) bad.push('reparse: 판재 글 사본(TextEncoder)이 try 밖');
    if (!insideTry(span(app, 'async addFiles(', 'await this.openBuffer('), '.slice()')) bad.push('addFiles: 열린 문서 사본(slice)이 try 밖');
    if (!insideTry(span(app, 'private rememberDoc(', 'void saved'), '.slice()')) bad.push('rememberDoc: 최근 문서 사본(slice)이 try 밖');
    if (span(sim, 'setOn(on: boolean): void {', 'this.host.renderToolbar();').includes('this.prepare(')) bad.push('sim setOn: 문서 값 정하기(prepare)가 start의 try 밖');
    // (라) 274차 판단: 전역 거절·오류 듣개는 두지 않는다(콘솔만 — 코어·site-kit·남의 스크립트 거절을 가르기 어렵고 띄울 글이 「알 수 없는 오류」뿐). 바꾸면 progress 표와 이 줄을 함께
    for (const dir of ['src/app', 'src/view'])
      for (const f of readdirSync(join(ROOT, dir)).filter((n) => n.endsWith('.ts')))
        if (/unhandledrejection|window\.onerror|window\.addEventListener\('error'/.test(read(`${dir}/${f}`))) bad.push(`${f}: 전역 거절·오류 듣개(274차 판단과 다름)`);
    expect(bad, bad.join('\n')).toEqual([]);
  });
});
