// @vitest-environment jsdom
/**
 * 512차(리드 결정 12-11 앱 공통 둘 + README 504차 「남음」 324차 판단 거리 첫째):
 * ① 최근 문서 「되돌리기」 알림 24시간(STEP 503 꼴): 지운 최근 문서를 되살리는 길은 그 알림의 「되돌리기」뿐이다 — Understanding 2.2.1
 *   「If the user has no other means of discovering the same information (or performing the same function), then each message would need to meet
 *   this success criterion」. 올림·초점·숨은 탭 멈춤(157·230·271차)은 끄기·늘이기·고치기가 아니라 10초가 걸렸다 → 「20 Hour Exception」(24시간 —
 *   setTimeout 한도 안). ✕·되돌리기·알림 넷 한도(사건으로 닫힘)는 그대로. 설정 「기본값으로」·공구 「기억 지우기」의 되돌리기는 10초 그대로(이번 범위 밖).
 *   진짜 앱(undo303 틀 — 가짜 뷰어·최근 문서 메모리 바탕)과 소스 글 가드.
 * ② 화면 이동 메뉴 넷의 번역(앱 공통 — STEP 501 원문이 기준): de·ja를 원문에 맞춤, en·zh-CN은 같음을 지킴.
 * ③ 324차 판단 거리 「패널 complementary가 main 안」: APG Landmark Regions 「complementary landmarks should be top level landmarks」·정의 「remains meaningful
 *   when separated from the main content」, axe best-practice landmark-complementary-is-top-level(main 안 aside가 틀린 예). 패널(열린 문서의 코드 목록·경고·정보·재생)은
 *   본문과 떼면 뜻이 없어 complementary가 아니라 이름 있는 region(요소·class·이름·DOM 자리 그대로 — 옮기지 않음).
 * 어긴 것은 목록 전체를 메시지로 낸다. 파일 끝: 가짜 시계·전역 가짜를 되돌린다(ci-guard 18·19번 — 앱 시계는 tests/file-end-timers.ts·useSimTimers).
 */
import { readFileSync } from 'node:fs';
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
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 앱이 기다리는 깎기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const H = 60 * 60 * 1000;
const DAY = 24 * H;
const PROGRAM = 'G21 G90\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG0 Z5\nM30\n';
const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
/** 앱이 쓰는 원문(사전 열쇠) */
const UNDO = '되돌리기';
const REMOVED = '{0}: 최근 문서에서 지웠습니다.';
const CLEARED = '최근 문서를 모두 지웠습니다.';

// ───────────────────────── 소스 글(파일마다 한 번 — setupcost341) ─────────────────────────
const texts = new Map<string, string>();
/** 주석 줄(//·/*·*)을 뺀 코드 글 */
function code(p: string): string {
  let t = texts.get(p);
  if (t === undefined) texts.set(p, (t = readFileSync(join(ROOT, p), 'utf8').replace(/^\s*(?:\/\/|\/?\*).*$/gm, '')));
  return t;
}
const count = (p: string, re: RegExp): number => [...code(p).matchAll(new RegExp(re.source, 'g'))].length;
const APP = 'src/app/app.ts';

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
/** 조건을 마감 시간까지 기다린다(ci-guard 13번 — 고정 대기 0) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 0));
  }
  return true;
}
/** 가짜 시계 동안 앱의 약속 고리만 비운다(마이크로태스크만 — ci-guard 13번 예외) */
async function flush(): Promise<void> {
  for (let i = 0; i < 200; i++) await Promise.resolve();
}
const rows = (): string[] => [...document.querySelectorAll('.recent-list .recent-name')].map((n) => n.textContent ?? '');
const rowOf = (name: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('.recent-list .recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === name) ?? null;
/** 첫 마디 글이 text인 알림(없으면 null) */
const toastOf = (text: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('.toasts > .toast')].find((t) => t.firstChild?.textContent === text) ?? null;
const undoOf = (t: HTMLElement | null): HTMLButtonElement | null => [...(t?.querySelectorAll<HTMLButtonElement>('.toast-act') ?? [])].find((b) => b.textContent === UNDO) ?? null;

const A = enc(PROGRAM);
const B = enc(`${PROGRAM}(b)\n`);
const C = enc(`${PROGRAM}(c c)\n`);
const entry = (name: string, data: ArrayBuffer, time: number): RecentEntry => ({ id: recentId(name, data.byteLength), name, size: data.byteLength, time });
/** 셋(새것이 먼저 a·b·c) */
function seeded(): MemoryBackend {
  const b = memoryBackend();
  for (const [e, d] of [
    [entry('a.nc', A, 3000), A],
    [entry('b.nc', B, 2000), B],
    [entry('c.nc', C, 1000), C],
  ] as const)
    b.entries.set(e.id, { entry: { ...e }, data: d });
  return b;
}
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
  uncaught.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('512차 ① 최근 문서 「되돌리기」 알림 24시간(2.2.1 20 Hour Exception — 진짜 앱, 가짜 시계)', () => {
  it('R1 ✕ 한 줄: 10초가 지나도·24시간 − 1초까지 「되돌리기」 알림이 남고, 누르면 차례 그대로 돌아온다', async () => {
    const bad: string[] = [];
    const b = seeded();
    makeApp(b);
    expect(await until(() => rows().length === 3)).toBe(true);
    const order = rows().join();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    rowOf('c.nc')!.querySelector<HTMLButtonElement>('.recent-del')!.click();
    await flush();
    if (!undoOf(toastOf(removedText('c.nc')))) bad.push('R1 지운 뒤 되돌리기 알림 없음');
    await vi.advanceTimersByTimeAsync(10_100);
    await flush();
    if (!undoOf(toastOf(removedText('c.nc')))) bad.push('R1 10.1초에 되돌리기 알림이 닫힘(24시간 남아야 — 지운 문서를 되살릴 다른 길 없음)');
    await vi.advanceTimersByTimeAsync(DAY - 1000 - 10_100);
    await flush();
    const undo = undoOf(toastOf(removedText('c.nc')));
    if (!undo) bad.push('R1 24시간 − 1초에 되돌리기 알림 없음');
    else {
      undo.click();
      await flush();
    }
    vi.useRealTimers();
    if (undo && !(await until(() => rows().join() === order))) bad.push(`R1 되돌린 뒤 목록 ${rows().join(',')}(${order}이어야)`);
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  it('R2 모두 지우기: 24시간 − 1초에 「되돌리기」 알림이 남고, 24시간이 지나면 닫히며 지운 그대로', async () => {
    const bad: string[] = [];
    const b = seeded();
    makeApp(b);
    expect(await until(() => rows().length === 3)).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    document.querySelector<HTMLButtonElement>('.recent-clear')!.click();
    await flush();
    if (!undoOf(toastOf(CLEARED))) bad.push('R2 모두 지운 뒤 되돌리기 알림 없음');
    await vi.advanceTimersByTimeAsync(DAY - 1000);
    await flush();
    if (!undoOf(toastOf(CLEARED))) bad.push('R2 24시간 − 1초에 되돌리기 알림이 닫힘');
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    if (toastOf(CLEARED)) bad.push('R2 24시간 + 1초 뒤에도 알림이 남음');
    if (rows().length || b.entries.size) bad.push(`R2 시간이 지난 뒤 지운 것이 돌아옴(${rows().join(',')} · ${b.entries.size})`);
    vi.useRealTimers();
    expect([bad, uncaught], `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  /**
   * [무엇, 파일, 꼴, 수] — 근거가 기대는 소스 글.
   * 513차: 24시간 상수가 app.ts RECENT_UNDO_MS에서 dom.ts UNDO_MS로 옮기고 undoToast의 시간 인자를 뺌(설정 「기본값으로」·공구 「기억 지우기」도 되살릴 다른 길이
   * 없어 같은 24시간 — tests/app/remain513.test.ts). 그래서 G1~G4·T는 새 자리를 보고, G5·G6은 두 인자 부름 그대로(이제 24시간)
   */
  const GUARDS: [string, string, RegExp, number][] = [
    ['G1 되돌리기 시간 상수 — 24시간(513차부터 dom.ts 하나)', 'src/app/dom.ts', /export const UNDO_MS = 24 \* 60 \* 60 \* 1000;/, 1],
    ['G2 최근 문서 되돌리기 알림은 두 인자 부름(시간은 undoToast 안 상수)', APP, /undoToast\(text, \(\) => void this\.recent\.restore\(kept\)\.then\(\(\) => this\.renderRecent\(\)\)\);/, 1],
    ['G3 앱에 따로 둔 최근 문서 시간 상수 0', APP, /RECENT_UNDO_MS/, 0],
    ['G4 undoToast가 늘 그 상수로(10초 자리 0)', 'src/app/dom.ts', /export function undoToast\(message: string \| readonly \(string \| Node\)\[\], undo: \(\) => void\): void \{\s*toast\(message, 'info', UNDO_MS, \{ label: '되돌리기', run: undo \}\);/, 1],
    ['G5 설정 「기본값으로」 되돌리기는 두 인자 그대로(513차부터 24시간)', 'src/app/panel-info.ts', /undoToast\('기계·읽기 설정을 기본값으로 돌렸습니다\.', \(\) => host\.setSettings\(\{ \.\.\.host\.settings, \.\.\.Object\.fromEntries\(back\) \}\)\);/, 1],
    ['G6 공구 「기억 지우기」 되돌리기는 그대로(513차부터 24시간)', 'src/app/sim.ts', /undoToast\('기억한 공구 값을 지웠습니다\.', \(\) => \{/, 1],
  ];
  it.each(GUARDS)('%s', (_what, file, re, n) => {
    expect(count(file, re)).toBe(n);
  });

  it('T 되돌리기 알림 시간은 20시간보다 길고 setTimeout 한도(2^31 − 1 ms) 안', () => {
    const m = /export const UNDO_MS = ([\d ]+(?:\* [\d ]+)*);/.exec(code('src/app/dom.ts'));
    const ms = m ? m[1]!.split('*').reduce((a, b) => a * Number(b.trim()), 1) : 0;
    expect(ms).toBeGreaterThan(20 * H);
    expect(ms).toBeLessThanOrEqual(2 ** 31 - 1);
  });
});

describe('512차 ② 화면 이동 메뉴 넷의 번역(STEP 501 원문 기준)', () => {
  const KEYS = ['모형을 왼쪽으로', '모형을 오른쪽으로', '모형을 위로', '모형을 아래로'] as const;
  const WANT: Record<string, readonly string[]> = {
    en: ['Move model left', 'Move model right', 'Move model up', 'Move model down'],
    de: ['Modell nach links verschieben', 'Modell nach rechts verschieben', 'Modell nach oben verschieben', 'Modell nach unten verschieben'],
    ja: ['モデルを左へ移動', 'モデルを右へ移動', 'モデルを上へ移動', 'モデルを下へ移動'],
    'zh-CN': ['模型左移', '模型右移', '模型上移', '模型下移'],
  };
  const catalogs = new Map(Object.keys(WANT).map((l) => [l, JSON.parse(readFileSync(join(ROOT, `site/locales/${l}.json`), 'utf8')) as Record<string, string>]));
  const ROWS = Object.entries(WANT).flatMap(([lang, vals]) => KEYS.map((k, i) => [lang, k, vals[i]!] as const));
  it.each(ROWS)('%s 「%s」 = %s', (lang, key, want) => {
    expect(catalogs.get(lang)![key]).toBe(want);
  });
});

describe('512차 ③ 패널 랜드마크 — main 안 complementary 0(APG·axe best-practice)', () => {
  /** 명시 role → 없으면 aside는 complementary(이름 있음) */
  const roleOf = (el: Element): string => el.getAttribute('role') ?? (el.localName === 'aside' ? 'complementary' : '');
  it('L1 패널 역할이 complementary면 main 밖이어야(main 안이면 complementary가 아님)', () => {
    makeApp();
    const panel = document.querySelector<HTMLElement>('aside.panel');
    expect(panel, '패널').not.toBeNull();
    const inMain = !!panel!.parentElement?.closest('main, [role="main"]');
    expect({ role: roleOf(panel!), inMain }).not.toEqual({ role: 'complementary', inMain: true });
  });

  it('L2 패널은 이름 「문서 패널」이 있는 랜드마크(region 또는 complementary)', () => {
    makeApp();
    const panel = document.querySelector<HTMLElement>('aside.panel')!;
    expect([/^(region|complementary)$/.test(roleOf(panel)), panel.getAttribute('aria-label')]).toEqual([true, '문서 패널']);
  });

  it('L3 앱 안 main 속 complementary 0', () => {
    makeApp();
    const inside = [...document.querySelectorAll('main aside, main [role="complementary"], [role="main"] aside, [role="main"] [role="complementary"]')].filter((el) => roleOf(el) === 'complementary');
    expect(inside.map((el) => `${el.localName}.${el.className}`)).toEqual([]);
  });
});

describe('512차 셈이 헛돌지 않는다', () => {
  it('없는 꼴은 0, app.ts 코드 글은 길다', () => {
    expect(count(APP, /no-such-undo-toast-512/)).toBe(0);
    expect(code(APP).length).toBeGreaterThan(100_000);
  });
});
