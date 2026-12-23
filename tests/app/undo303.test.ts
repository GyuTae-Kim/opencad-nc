// @vitest-environment jsdom
/**
 * 303차: 되돌리기 어려운 일·실수 회복 감사 — 휴대폰에서 손가락으로 옆 단추를 잘못 누른 한 번이 다시 만들 수 없는 사용자 자료(이 브라우저에만 둔 최근 문서 바이트,
 * 기억한 기계·읽기 설정, 깎기 공구 값)를 말없이 지우지 않는지. 감사 표는 .runtime/r303/progress.md 표 1A와 같은 번호(U1~U4 고침, U5~U16 지킴·셈 밖).
 * 실제 앱(jsdom·가짜 뷰어·해석은 parseForView — sim-timers262 꼴, 깎기 워커는 받기만, 최근 문서는 메모리 바탕 tests/app/recent-memory.ts)에서 일마다 한 번 누른 뒤:
 * - (가)(나) 지우기 자체는 그대로(곧바로 지움)이고 「…지웠습니다」 알림에 「되돌리기」 단추가 있다(확인 상자 없이 — 잇단 지우기를 막지 않음)
 * - (다) 되돌리기를 누르면 원래대로 — 최근 문서는 차례·크기·마지막 연 시각·파일 수·바이트, 설정·공구 표는 값(저장소까지). 그 사이 다른 탭이 바꾼 것은 둔다
 * - (바) 되돌리기 없이 시간이 지나면(가짜 시계 — 최근 문서는 512차부터, 설정·공구는 513차부터 24시간 − 1초에는 아직 떠 있고 24시간 뒤 닫힘; 전에는 10초) 지운 그대로
 * - (마) 알림은 role=status, 되돌리기 단추의 설명이 그 알림이고, 새 원문 넷이 네 사전에 한글 없이 있다
 * 어긴 것은 목록 전체를 메시지로 낸다. 파일 끝: 가짜 시계·전역 가짜를 되돌린다(ci-guard 18·19번 — 앱 시계는 tests/file-end-timers.ts·useSimTimers).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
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
import { RecentStore, recentId, type RecentEntry } from '../../src/app/recent';
import { SETTINGS_KEY, defaultSettings, type NcSettings } from '../../src/app/settings';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const TOOLS_KEY = 'opencad-nc.sim.tools';
const PROGRAM = 'G21 G90\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG0 Z5\nM30\n';
const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
/** 앱이 쓰는 원문(사전 열쇠 — 시험이 짓는 글 없음) */
const UNDO = '되돌리기';
const REMOVED = '{0}: 최근 문서에서 지웠습니다.';
const CLEARED = '최근 문서를 모두 지웠습니다.';
const RESET = '기계·읽기 설정을 기본값으로 돌렸습니다.';
const FORGOT = '기억한 공구 값을 지웠습니다.';

// ───────────────────────── 앱·관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

/** 깎기 워커 대신: 받기만 한다 */
class IdleWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
}
function makeApp(b: MemoryBackend = memoryBackend()): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(b) });
}
/** 조건을 마감 시간까지 기다린다(ci-guard 13번) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** 가짜 시계 동안 앱의 약속 고리만 비운다(마이크로태스크만 — ci-guard 13번 예외) */
async function flush(): Promise<void> {
  for (let i = 0; i < 200; i++) await Promise.resolve();
}
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')?.hidden;
const rows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
const rowOf = (name: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('.recent-list .recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === name) ?? null;
const button = (text: string): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text);
/** 첫 마디 글이 text인 알림(없으면 null) */
const toastOf = (text: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('.toasts > .toast')].find((t) => t.firstChild?.textContent === text) ?? null;
const undoOf = (t: HTMLElement | null): HTMLButtonElement | null => [...(t?.querySelectorAll<HTMLButtonElement>('.toast-act') ?? [])].find((b) => b.textContent === UNDO) ?? null;
const stored = (key: string): unknown => JSON.parse(localStorage.getItem(key) ?? 'null');
/** 다른 탭이 쓴 것: 저장소에 바로 쓰고 브라우저처럼 이 창에 storage 사건 */
function otherTab(key: string, v: unknown): void {
  const oldValue = localStorage.getItem(key);
  const newValue = JSON.stringify(v);
  localStorage.setItem(key, newValue);
  window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage }));
}
interface SimPeek {
  userTools: Record<string, unknown>;
  setTool(r: { number: number }, patch: object): void;
}
const simOf = (app: NcViewerApp): SimPeek => (app as unknown as { sim: SimPeek }).sim;

/**
 * (마) 알림이 화면 낭독기에 닿는 꼴: 알림 상자 aria-live polite 안의 role=status 알림이고, 되돌리기 단추의 설명(aria-describedby)이 그 알림(302차 — 여러 알림의 같은 이름 단추를 가름)
 */
function speaks(row: string, t: HTMLElement, undo: HTMLButtonElement, bad: string[]): void {
  if (t.parentElement?.getAttribute('aria-live') !== 'polite' || t.getAttribute('role') !== 'status') bad.push(`${row} (마) 알림이 aria-live 상자의 role=status가 아님(${t.getAttribute('role')})`);
  if (!t.id || undo.getAttribute('aria-describedby') !== t.id) bad.push(`${row} (마) 되돌리기 단추 설명이 그 알림이 아님(${undo.getAttribute('aria-describedby')} · ${t.id})`);
}

// ───────────────────────── 최근 문서 ─────────────────────────
const A = enc(PROGRAM);
const B = enc(`${PROGRAM}(b)\n`);
const C = enc(`${PROGRAM}(c c)\n`);
const D = enc(`${PROGRAM}(d d d)\n`);
const entry = (name: string, data: ArrayBuffer, time: number, files?: number): RecentEntry => ({ id: recentId(name, data.byteLength), name, size: data.byteLength, time, ...(files ? { files } : {}) });
/** 셋(새것이 먼저 a·b·c — b는 파일 둘 작업) */
function seeded(): MemoryBackend {
  const b = memoryBackend();
  for (const [e, d] of [
    [entry('a.nc', A, 3000), A],
    [entry('b.nc', B, 2000, 2), B],
    [entry('c.nc', C, 1000), C],
  ] as const)
    b.entries.set(e.id, { entry: { ...e }, data: d });
  return b;
}
/** 저장된 것 전부(항목 칸·바이트 글 — 열쇠 차례) */
const snap = (b: MemoryBackend): string =>
  JSON.stringify([...b.entries.values()].map((v) => ({ ...v.entry, bytes: new TextDecoder().decode(v.data as ArrayBuffer) })).sort((x, y) => x.id.localeCompare(y.id)));
const removedText = (name: string): string => REMOVED.replace('{0}', name);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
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
  vi.stubGlobal('Worker', IdleWorker);
  localStorage.clear();
  uncaught.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('303차 최근 문서 — 잘못 누른 ✕·모두 지우기(U1·U2)', () => {
  it('U1 ✕ 한 번: 곧바로 지우고 「이름: 최근 문서에서 지웠습니다.」 알림의 「되돌리기」로 차례·크기·시각·파일 수·바이트가 돌아온다 — 그 사이 다른 탭이 다시 넣은 것은 둔다', async () => {
    const bad: string[] = [];
    const b = seeded();
    makeApp(b);
    expect(await until(() => rows().length === 3)).toBe(true);
    const order = rows();
    const before = snap(b);
    const idB = recentId('b.nc', B.byteLength);
    rowOf('b.nc')!.querySelector<HTMLButtonElement>('.recent-del')!.click();
    if (!(await until(() => !rows().includes('b.nc')))) bad.push('U1 (바) ✕가 목록에서 지우지 않음(지우기 자체가 바뀜)');
    if (b.entries.has(idB)) bad.push('U1 (바) ✕가 저장에서 곧바로 지우지 않음(지움을 미룸)');
    const t = (await until(() => !!toastOf(removedText('b.nc')), 1000)) ? toastOf(removedText('b.nc')) : null;
    const undo = undoOf(t);
    if (!t) bad.push(`U1 (가) 지운 알림 없음 — 이 브라우저에만 둔 내용을 말없이 지움(알림 ${JSON.stringify([...document.querySelectorAll('.toast')].map((x) => x.textContent))})`);
    else if (!undo) bad.push('U1 (나) 지운 알림에 「되돌리기」 단추 없음');
    else {
      speaks('U1', t, undo, bad);
      undo.click();
      if (!(await until(() => rows().join() === order.join()))) bad.push(`U1 (다) 되돌린 뒤 목록 차례 ${rows().join(',')}(${order.join(',')}이어야)`);
      if (snap(b) !== before) bad.push(`U1 (다) 되돌린 뒤 저장이 지우기 전과 다름 ${snap(b)}`);
      if (toastOf(removedText('b.nc'))) bad.push('U1 되돌린 뒤에도 알림이 남음');
    }
    // 다른 탭: 지운 뒤 같은 문서를 다시 열어(맨 앞 — 시각 9000) 넣었다 → 되돌리기는 그 기록을 옛 것으로 덮지 않는다
    rowOf('b.nc')?.querySelector<HTMLButtonElement>('.recent-del')?.click();
    expect(await until(() => !rows().includes('b.nc'))).toBe(true);
    b.entries.set(idB, { entry: { ...entry('b.nc', B, 9000, 2) }, data: B });
    const t2 = (await until(() => !!undoOf(toastOf(removedText('b.nc'))), 1000)) ? undoOf(toastOf(removedText('b.nc'))) : null;
    if (!t2) bad.push('U1 (다) 두 탭 — 되돌리기 단추 없음');
    else {
      t2.click();
      expect(await until(() => rows().length === 3)).toBe(true);
      if (b.entries.get(idB)?.entry.time !== 9000) bad.push(`U1 (다) 두 탭 — 되돌리기가 다른 탭이 다시 넣은 기록을 옛 시각으로 덮음(${b.entries.get(idB)?.entry.time})`);
    }
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  it('U2 모두 지우기 한 번: 곧바로 비우고 「최근 문서를 모두 지웠습니다.」의 「되돌리기」로 셋 모두 돌아온다 — 그 사이 다른 탭이 넣은 것은 둔다', async () => {
    const bad: string[] = [];
    const b = seeded();
    makeApp(b);
    expect(await until(() => rows().length === 3)).toBe(true);
    const order = rows();
    const before = snap(b);
    document.querySelector<HTMLButtonElement>('.recent-clear')!.click();
    if (!(await until(() => !!document.querySelector<HTMLElement>('.recent')?.hidden))) bad.push('U2 (바) 모두 지우기가 카드를 숨기지 않음(바뀐 동작)');
    if (b.entries.size) bad.push(`U2 (바) 모두 지우기가 저장을 곧바로 비우지 않음(${b.entries.size})`);
    const t = (await until(() => !!toastOf(CLEARED), 1000)) ? toastOf(CLEARED) : null;
    const undo = undoOf(t);
    if (!t) bad.push('U2 (가) 모두 지운 알림 없음');
    else if (!undo) bad.push('U2 (가)(나) 모두 지운 알림에 「되돌리기」 단추 없음 — 잘못 누른 한 번이 모든 최근 문서 내용을 지움');
    else {
      speaks('U2', t, undo, bad);
      undo.click();
      if (!(await until(() => rows().join() === order.join()))) bad.push(`U2 (다) 되돌린 뒤 목록 ${rows().join(',')}(${order.join(',')}이어야)`);
      if (snap(b) !== before) bad.push(`U2 (다) 되돌린 뒤 저장이 지우기 전과 다름 ${snap(b)}`);
      if (document.querySelector<HTMLElement>('.recent')?.hidden) bad.push('U2 (다) 되돌린 뒤 카드가 숨은 채');
    }
    // 다른 탭: 모두 지운 뒤 d를 새로 넣고 b를 다시 열었다(시각 9000) → 되돌리기는 a·c를 돌리고 d·새 b는 둔다
    document.querySelector<HTMLButtonElement>('.recent-clear')?.click();
    expect(await until(() => !!document.querySelector<HTMLElement>('.recent')?.hidden)).toBe(true);
    const d = entry('d.nc', D, 4000);
    b.entries.set(d.id, { entry: { ...d }, data: D });
    b.entries.set(recentId('b.nc', B.byteLength), { entry: { ...entry('b.nc', B, 9000, 2) }, data: B });
    const u2 = (await until(() => !!undoOf(toastOf(CLEARED)), 1000)) ? undoOf(toastOf(CLEARED)) : null;
    if (!u2) bad.push('U2 (다) 두 탭 — 되돌리기 단추 없음');
    else {
      u2.click();
      if (!(await until(() => rows().join() === 'b.nc,d.nc,a.nc,c.nc'))) bad.push(`U2 (다) 두 탭 — 되돌린 목록 ${rows().join(',')}(b.nc,d.nc,a.nc,c.nc — 다른 탭 것을 두고 a·c만 돌아와야)`);
    }
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  it('U2 큰 합(303차 보완 — 리드 검토): 되돌리기로 쥘 바이트 합이 한 줄 지우기 최대(60 MB)를 넘으면 내용을 읽지 않고(읽기 0) 되돌리기 없이 바로 지운다 — 60 MB 안이면 되돌리기', async () => {
    const bad: string[] = [];
    const MB = 1024 * 1024;
    /** 목록 크기(meta size)만 크게 둔 항목 — 바이트는 작게(시험이 메모리를 쓰지 않는다) */
    const big = (b: MemoryBackend, name: string, mb: number, time: number): void => {
      const e: RecentEntry = { id: recentId(name, mb * MB), name, size: mb * MB, time };
      b.entries.set(e.id, { entry: e, data: A });
    };
    const counted = (b: MemoryBackend): { reads: number } => {
      const n = { reads: 0 };
      const read = b.read.bind(b);
      b.read = async (id) => (n.reads++, read(id));
      return n;
    };
    for (const [mbs, undo] of [
      [[40, 30], false],
      [[30, 30], true],
    ] as const) {
      const b = memoryBackend();
      mbs.forEach((mb, i) => big(b, `big${i}.nc`, mb, 2000 - i));
      const n = counted(b);
      makeApp(b);
      expect(await until(() => rows().length === mbs.length)).toBe(true);
      document.querySelector<HTMLButtonElement>('.recent-clear')!.click();
      if (!(await until(() => !!toastOf(CLEARED), 1000))) bad.push(`U2 큰 합 ${mbs.join('+')} MB: 모두 지운 알림 없음`);
      const got = { reads: n.reads, undo: !!undoOf(toastOf(CLEARED)), left: b.entries.size };
      const want = { reads: undo ? mbs.length : 0, undo, left: 0 };
      if (!isDeepStrictEqual(got, want)) bad.push(`U2 큰 합 ${mbs.join('+')} MB: 읽기 ${got.reads}·되돌리기 ${got.undo}·남은 항목 ${got.left}(${want.reads}·${want.undo}·0이어야 — 60 MB 넘으면 읽지 않고 되돌리기 없이 바로 지움)`);
      document.body.innerHTML = '';
    }
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  // 512차: 최근 문서 되돌리기 알림은 24시간(app.ts RECENT_UNDO_MS — 2.2.1 20 Hour Exception, 되살릴 다른 길 없음). 전에는 9초에 남고 10초 뒤 닫힘을 셌다
  it('U1·U2 (바) 되돌리기 없이 시간이 지나면: 24시간 − 1초에는 알림이 남아 있고 24시간 뒤 닫히며 지운 그대로(가짜 시계)', async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const bad: string[] = [];
    const b = seeded();
    makeApp(b);
    expect(await until(() => rows().length === 3)).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    rowOf('c.nc')!.querySelector<HTMLButtonElement>('.recent-del')!.click();
    await flush();
    if (!undoOf(toastOf(removedText('c.nc')))) bad.push('U1 (바) 지운 뒤 되돌리기 알림 없음');
    await vi.advanceTimersByTimeAsync(DAY - 1000);
    if (!undoOf(toastOf(removedText('c.nc')))) bad.push('U1 (나) 24시간 − 1초에 되돌리기 알림이 이미 닫힘');
    await vi.advanceTimersByTimeAsync(1100);
    await flush();
    if (toastOf(removedText('c.nc'))) bad.push('U1 (바) 24시간 뒤에도 알림이 남음');
    if (rows().join() !== 'a.nc,b.nc' || b.entries.has(recentId('c.nc', C.byteLength))) bad.push(`U1 (바) 시간이 지난 뒤 지운 것이 돌아옴(${rows().join(',')})`);
    document.querySelector<HTMLButtonElement>('.recent-clear')!.click();
    await flush();
    if (!undoOf(toastOf(CLEARED))) bad.push('U2 (바) 모두 지운 뒤 되돌리기 알림 없음');
    await vi.advanceTimersByTimeAsync(DAY - 1000);
    if (!undoOf(toastOf(CLEARED))) bad.push('U2 (나) 24시간 − 1초에 되돌리기 알림이 이미 닫힘');
    await vi.advanceTimersByTimeAsync(1100);
    await flush();
    if (toastOf(CLEARED)) bad.push('U2 (바) 24시간 뒤에도 알림이 남음');
    if (rows().length || b.entries.size) bad.push(`U2 (바) 시간이 지난 뒤 지운 것이 돌아옴(${rows().join(',')} · ${b.entries.size})`);
    vi.useRealTimers();
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });
});

describe('303차 기억한 값 — 「기본값으로」·「기억 지우기」(U3·U4)', () => {
  it('U3 기계·읽기 설정 「기본값으로」 한 번: 기본값으로 돌리고 「되돌리기」로 원점·범위·선반 공구 표가 돌아온다(다른 탭이 그 사이 바꾼 칸은 둠), 그냥 두면 24시간 뒤 닫히고 기본값 그대로(513차 — 전 10초)', async () => {
    const bad: string[] = [];
    const app = makeApp();
    expect(await app.openBuffer('undo303.nc', enc(PROGRAM))).toBe(true);
    const BEFORE: NcSettings = { ...defaultSettings(), rapidFeedMm: 5000, offsetMm: [10, 20, 30], limitMin: [-5, null, null], latheTools: { 1: { radiusMm: 0.4, orientation: 3 } } };
    app.setSettings(BEFORE);
    expect(await until(() => idle(app))).toBe(true);
    window.opencadApp!.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    expect(await until(() => !!button('기본값으로'))).toBe(true);
    button('기본값으로')!.click();
    if (!isDeepStrictEqual(app.settings, defaultSettings()) || !isDeepStrictEqual(stored(SETTINGS_KEY), defaultSettings())) bad.push('U3 (바) 「기본값으로」가 기본값으로 돌리지 않음(바뀐 동작)');
    const t = toastOf(RESET);
    const undo = undoOf(t);
    if (!t) bad.push('U3 (가) 기본값으로 돌린 알림 없음 — 넣어 둔 원점·범위·선반 공구 표를 말없이 지움');
    else if (!undo) bad.push('U3 (나) 알림에 「되돌리기」 단추 없음');
    else {
      speaks('U3', t, undo, bad);
      expect(await until(() => idle(app))).toBe(true);
      otherTab(SETTINGS_KEY, { ...defaultSettings(), toolChangeSec: 4 });
      expect(await until(() => app.settings.toolChangeSec === 4)).toBe(true);
      undo.click();
      const want = { ...BEFORE, toolChangeSec: 4 };
      if (!(await until(() => isDeepStrictEqual(app.settings, want)))) bad.push(`U3 (다) 되돌린 설정 ${JSON.stringify(app.settings)}(누르기 전 값 + 다른 탭 공구 교환 시간 4여야)`);
      if (!isDeepStrictEqual({ ...defaultSettings(), ...(stored(SETTINGS_KEY) as object) }, want)) bad.push(`U3 (다) 되돌린 뒤 저장 ${JSON.stringify(stored(SETTINGS_KEY))}`);
    }
    expect(await until(() => idle(app) && !!button('기본값으로'))).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    button('기본값으로')!.click();
    await flush();
    if (!undoOf(toastOf(RESET))) bad.push('U3 (바) 다시 누른 뒤 되돌리기 알림 없음');
    // 513차: 「기본값으로」 되돌리기 알림도 24시간(dom.ts UNDO_MS — 앞 값이 화면·저장 어디에도 남지 않아 2.2.1). 전에는 9초에 남고 10초 뒤 닫힘을 셌다
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000 - 1000);
    if (!undoOf(toastOf(RESET))) bad.push('U3 (나) 24시간 − 1초에 되돌리기 알림이 이미 닫힘');
    await vi.advanceTimersByTimeAsync(1100);
    await flush();
    if (toastOf(RESET)) bad.push('U3 (바) 24시간 뒤에도 알림이 남음');
    if (!isDeepStrictEqual(app.settings, defaultSettings()) || !isDeepStrictEqual(stored(SETTINGS_KEY), defaultSettings())) bad.push(`U3 (바) 시간이 지난 뒤 설정 ${JSON.stringify(app.settings)}(기본값 그대로여야)`);
    vi.useRealTimers();
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  it('U4 깎기 공구 「기억 지우기」 한 번: 비우고 「되돌리기」로 공구 값이 돌아온다(다른 탭이 그 사이 더한 공구는 둠), 그냥 두면 24시간 뒤 닫히고 지운 그대로(513차 — 전 10초)', async () => {
    const bad: string[] = [];
    const app = makeApp();
    expect(await app.openBuffer('undo303.nc', enc(PROGRAM))).toBe(true);
    await app.setSim(true);
    expect(await until(() => app.state().sim?.on === true)).toBe(true);
    const sim = simOf(app);
    sim.setTool({ number: 1 }, { diameter: 10 });
    sim.setTool({ number: 2 }, { kind: 'ball' });
    const BEFORE = stored(TOOLS_KEY);
    window.opencadApp!.togglePanel(true);
    window.opencadApp!.setPanelTab('sim');
    const forget = (): HTMLButtonElement | undefined => button('기억 지우기');
    expect(await until(() => !!forget() && !forget()!.disabled)).toBe(true);
    forget()!.click();
    if (!isDeepStrictEqual(stored(TOOLS_KEY), {}) || Object.keys(sim.userTools).length) bad.push('U4 (바) 「기억 지우기」가 비우지 않음(바뀐 동작)');
    const t = toastOf(FORGOT);
    const undo = undoOf(t);
    if (!t) bad.push('U4 (가) 공구 기억을 지운 알림 없음 — 넣어 둔 지름·종류를 말없이 지움');
    else if (!undo) bad.push('U4 (나) 알림에 「되돌리기」 단추 없음');
    else {
      speaks('U4', t, undo, bad);
      otherTab(TOOLS_KEY, { 5: { diameter: 3 } });
      expect(await until(() => !!sim.userTools[5])).toBe(true);
      undo.click();
      const want = { 1: { diameter: 10 }, 2: { kind: 'ball' }, 5: { diameter: 3 } };
      if (!(await until(() => isDeepStrictEqual(sim.userTools, want)))) bad.push(`U4 (다) 되돌린 공구 ${JSON.stringify(sim.userTools)}(지운 공구 1·2 + 다른 탭 공구 5여야 — 지우기 전 ${JSON.stringify(BEFORE)})`);
      if (!isDeepStrictEqual(stored(TOOLS_KEY), want)) bad.push(`U4 (다) 되돌린 뒤 저장 ${JSON.stringify(stored(TOOLS_KEY))}`);
    }
    // 되돌리지 못했으면(고치기 전) 지울 기억이 없어 단추가 막힌다 — 다시 하나 넣고 시간 길을 본다(멈추지 않고 어긴 것을 모두 모은다)
    if (!(await until(() => !!forget() && !forget()!.disabled, 1000))) sim.setTool({ number: 1 }, { diameter: 10 });
    expect(await until(() => !!forget() && !forget()!.disabled)).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    forget()!.click();
    await flush();
    if (!undoOf(toastOf(FORGOT))) bad.push('U4 (바) 다시 누른 뒤 되돌리기 알림 없음');
    // 513차: 「기억 지우기」 되돌리기 알림도 24시간(dom.ts UNDO_MS — 지운 공구 값이 화면·저장 어디에도 남지 않아 2.2.1). 전에는 9초에 남고 10초 뒤 닫힘을 셌다
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000 - 1000);
    if (!undoOf(toastOf(FORGOT))) bad.push('U4 (나) 24시간 − 1초에 되돌리기 알림이 이미 닫힘');
    await vi.advanceTimersByTimeAsync(1100);
    await flush();
    if (toastOf(FORGOT)) bad.push('U4 (바) 24시간 뒤에도 알림이 남음');
    if (!isDeepStrictEqual(stored(TOOLS_KEY), {})) bad.push(`U4 (바) 시간이 지난 뒤 공구 기억 ${JSON.stringify(stored(TOOLS_KEY))}({}여야)`);
    vi.useRealTimers();
    await app.setSim(false);
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });
});

describe('303차 (마) 새 원문 — 네 사전', () => {
  it('되돌리기 알림의 원문 넷(지운 알림 셋·되돌리기 단추)이 en·ja·zh-CN·de 사전에 한글 없이 있다', () => {
    const bad: string[] = [];
    for (const l of ['en', 'ja', 'zh-CN', 'de']) {
      const d = JSON.parse(readFileSync(join(ROOT, 'site/locales', `${l}.json`), 'utf8')) as Record<string, string>;
      for (const k of [REMOVED, UNDO, CLEARED, RESET, FORGOT]) {
        const v = d[k];
        if (typeof v !== 'string') bad.push(`(마) ${l} 「${k}」 없음 — 한국어로 남음`);
        else if (/[가-힣]/.test(v)) bad.push(`(마) ${l} 「${k}」 값에 한글 「${v}」`);
        else if (k === REMOVED && !v.includes('{0}')) bad.push(`(마) ${l} 「${k}」 값에 {0} 없음`);
      }
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
