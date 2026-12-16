// @vitest-environment jsdom
/**
 * 517차 ① README 328차 판단 거리 둘 — 실제 앱(jsdom):
 * ⓐ 패널 아래 띠의 고른 줄 원문(80단위까지 — doc-late.ts selectedLineText)을 UTF-16 단위로 잘라 서로게이트 짝·글자 묶음을 가르던 것
 *    (MDN 용어집 UTF-16 「many String APIs operate on code units, not code points」, MDN isWellFormed — 짝 없는 서로게이트는 well-formed 아님).
 *    고친 꼴은 같은 파일 267차 safeFileName과 같은 갈래(글자 묶음 — Intl.Segmenter, 없으면 코드 포인트).
 * ⓑ 이름 여럿을 한 파일 글 칸에 이어(「a, b」 — 칸이 dir="auto"면 첫 이름 방향으로 칸 전체가 정해짐) 이름 차례가 뒤집힐 수 있던 것
 *    (W3C 「Inline markup and bidirectional text in HTML」 Spillover — 쉼표로 나뉜 반대 방향 항목은 항목마다 가둠). 이름마다 칸, 쉼표는 칸 밖 앱 글(filetext.ts fileList).
 * 그림 글자·묶음 글자는 이스케이프로 적는다(ci-guard 15번 꼴). 뷰어 코어(WebGL)는 가짜, 해석 워커는 받은 요청을 진짜 해석(parseForView)으로 바로 답하는 가짜.
 * 기다림은 vi.waitFor(마감 안 조건 — ci-guard 13번·sleeps336, 고정 대기 0).
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 앱을 만든 시험 파일의 장면 올리기 시계를 시험 끝에 비운다(sim-timers.ts)
useSimTimers();

const ROOT = resolve(__dirname, '../..');

// ───────────────────────── 가짜 해석 워커(받은 요청을 진짜 해석으로 바로 답함 — bidi328 꼴) ─────────────────────────
interface Posted {
  type: string;
  id?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {}
  postMessage(msg: Posted): void {
    if (this.opts.name !== 'opencad-nc-parse' || msg.type !== 'open') return;
    queueMicrotask(() => {
      const result = parseForView(msg.name!, new Uint8Array(msg.bytes!), msg.nc ?? {}, () => {}, []);
      this.onmessage?.({ data: { id: msg.id, type: 'done', result } });
    });
  }
  terminate(): void {}
}

// ───────────────────────── 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 조건이 설 때까지(마감 3초 — 서면 true) */
async function until(ok: () => boolean, timeout = 3000): Promise<boolean> {
  try {
    await vi.waitFor(
      () => {
        if (!ok()) throw new Error('아직');
      },
      { timeout, interval: 5 },
    );
    return true;
  } catch {
    return false;
  }
}
const file = (name: string, text: string): File => new NodeFile([text], name) as unknown as File;
/** 이진 자료(NUL 바이트) — 여러 파일 열기에서 「읽지 않은 파일」로 빠짐 */
const binFile = (name: string): File => new NodeFile([new Uint8Array(64)], name) as unknown as File;
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 짝 없는 서로게이트 수 */
function lone(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i++;
      else n++;
    } else if (c >= 0xdc00 && c <= 0xdfff) n++;
  }
  return n;
}
/** 메시지용: 서로게이트·묶음·방향 글자를 이스케이프 글로 */
const show = (s: string): string => s.replace(/[\ud800-\udfff\u200D\u0590-\u08FF\u2066-\u2069]/g, (c) => `\\u${c.charCodeAt(0).toString(16).toUpperCase()}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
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
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  uncaught.length = 0;
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

// ───────────────────────── ⓐ 띠의 고른 줄 원문 자르기 ─────────────────────────
const HEAD = 'G1 X20 Y10 (';
const GRIN = '\u{1F600}';
/** 👩\u200D💻(여자 + ZWJ + 노트북 — 다섯 단위 한 묶음) */
const CODER = '\u{1F469}\u200D\u{1F4BB}';
/** [이름, 고른 줄 원문, 띠 칸 글(고친 뒤 바람)] — 띠는 80단위까지(doc-late.ts footLines selectedLineText(d, 80)) */
const CUTS: readonly (readonly [string, string, string])[] = [
  // S1: 앞 79단위 뒤 😀(자리 79·80) — 80단위로 자르면 앞 반만 남음
  ['S1 80단위째가 😀의 앞 반', `${HEAD}${'A'.repeat(67)}${GRIN.repeat(10)})`, `${HEAD}${'A'.repeat(67)}…`],
  // S2: 앞 77단위 뒤 👩\u200D💻(자리 77~81) — 80단위로 자르면 👩 + ZWJ만 남음(짝은 안 가르나 묶음을 가름)
  ['S2 80단위가 👩\u200D💻 묶음 가운데', `${HEAD}${'A'.repeat(65)}${CODER.repeat(5)})`, `${HEAD}${'A'.repeat(65)}…`],
  // S3 대조: 왼쪽 글자뿐 긴 줄 — 앞 80자 + 「…」 그대로
  ['S3 대조 — 80자 넘는 ASCII 줄', `${HEAD}${'B'.repeat(100)})`, `${HEAD}${'B'.repeat(68)}…`],
  // S4 대조: 80단위 안의 그림 글자·묶음 — 원문 그대로
  ['S4 대조 — 80단위 안 그림 글자 줄', `${HEAD}${GRIN}${CODER})`, `${HEAD}${GRIN}${CODER})`],
];
const program = (line: string): string => `G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\n${line}\nM30\n`;

describe('517차 ⓐ 패널 아래 띠의 고른 줄 원문 — 서로게이트 짝·글자 묶음을 가르지 않음(실제 앱)', () => {
  it.each(CUTS)('%s', async (_label, line, want) => {
    const app = makeApp();
    expect(await app.openFile(file('cut517.nc', program(line)))).toBe(true);
    app.selectLine(3, undefined, true);
    const cell = (): Element | undefined => [...document.querySelectorAll('.panel-foot [translate="no"]')].find((e) => (e.textContent ?? '').startsWith(HEAD));
    expect(await until(() => !!cell()), '띠에 고른 줄 원문 칸이 없음').toBe(true);
    const got = cell()!.textContent ?? '';
    const bad: string[] = [];
    if (lone(got)) bad.push(`짝 없는 서로게이트 ${lone(got)} 「${show(got.slice(-6))}」`);
    if (got !== want) bad.push(`띠 글 끝 「${show(got.slice(-8))}」(바람 「${show(want.slice(-8))}」)`);
    if (got.replace(/…$/, '').length > 80) bad.push(`80단위 넘음 ${got.length}`);
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

// ───────────────────────── ⓑ 이름 여럿 — 이름마다 파일 글 칸 ─────────────────────────
/** 아랍 글자 이름(방향 글자 0 — 오른쪽 글자) */
const AR = '\u0645\u062B\u0627\u0644.bin';
const PROG = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
/** 방향 글자(가둠 짝 맞춤 글자)를 뺀 글 */
const bare = (s: string): string => s.replace(/[\u2066-\u2069]/g, '');
/** 알림 상자(「읽지 않은 파일」·「Files not read」) */
const unreadToast = (): Element | undefined => [...document.querySelectorAll('.toasts > .toast')].find((t) => /읽지 않은 파일|Files not read/.test(t.textContent ?? ''));
/** 알림 상자의 파일 글 칸 글(차례대로)과 이웃한 두 칸 사이 앱 글 */
function cells(root: Element): { names: string[]; between: string[] } {
  const list = [...root.querySelectorAll('[translate="no"]')];
  const between: string[] = [];
  for (let i = 1; i < list.length; i++) {
    const r = document.createRange();
    r.setStartAfter(list[i - 1]!);
    r.setEndBefore(list[i]!);
    between.push(r.toString());
  }
  return { names: list.map((e) => bare(e.textContent ?? '')), between };
}

describe('517차 ⓑ 이름 여럿을 한 파일 글 칸에 잇지 않음 — 이름마다 칸, 쉼표는 칸 밖(실제 앱)', () => {
  it('B1 여러 파일 열기에서 이진 파일 둘(아랍 글자 이름·왼쪽 글자 이름): 「읽지 않은 파일」 머리와 이진 까닭에서 이름마다 칸 하나', async () => {
    const app = makeApp();
    expect(await app.openFiles([file('a517.nc', PROG), binFile(AR), binFile('b517.bin')])).toBe(true);
    expect(await until(() => !!unreadToast()), '「읽지 않은 파일」 알림 없음').toBe(true);
    const { names, between } = cells(unreadToast()!);
    // 머리 「읽지 않은 파일: A, B」 + 이진 까닭 「A, B: …」 — 칸 넷, 머리·까닭 안 이름 사이는 「, 」
    expect([names.map(show), between[0], between[2], uncaught]).toEqual([[AR, 'b517.bin', AR, 'b517.bin'].map(show), ', ', ', ', []]);
  });

  it('B3 대조 — 이진 파일 하나: 이름 칸 하나가 이름 그대로(머리·까닭)', async () => {
    const app = makeApp();
    expect(await app.openFiles([file('a517.nc', PROG), binFile('c517.bin')])).toBe(true);
    expect(await until(() => !!unreadToast()), '「읽지 않은 파일」 알림 없음').toBe(true);
    expect([cells(unreadToast()!).names, uncaught]).toEqual([['c517.bin', 'c517.bin'], []]);
  });

  it('B2 대조 — 영어 화면: 머리가 「Files not read: 」로 옮겨지고 이름 둘이 그 차례로', async () => {
    const app = makeApp();
    const root = document.getElementById('app')!;
    const dispose = await installLocalization(root);
    try {
      document.querySelector<HTMLButtonElement>('.language-list [data-language="en"]')?.click();
      expect(await until(() => document.documentElement.lang === 'en'), '언어 en으로 바뀌지 않음').toBe(true);
      expect(await app.openFiles([file('a517.nc', PROG), binFile(AR), binFile('b517.bin')])).toBe(true);
      expect(await until(() => !!unreadToast()), '알림 없음').toBe(true);
      const head = bare(unreadToast()!.firstElementChild?.textContent ?? '');
      expect([show(head), uncaught]).toEqual([show(`Files not read: ${AR}, b517.bin`), []]);
    } finally {
      document.querySelector<HTMLButtonElement>('.language-list [data-language="ko"]')?.click();
      await until(() => document.documentElement.lang === 'ko');
      dispose();
    }
  });
});

describe('517차 ⓑ 정적 — 이름 목록을 한 파일 글 칸에 잇는 꼴 0', () => {
  it('G1 src/app에 `fileText(… .join(` 꼴(주석 줄 뺌) 0 — 이름 목록은 filetext.ts fileList(이름마다 칸)로', () => {
    const dir = join(ROOT, 'src/app');
    const hits: string[] = [];
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts')).sort()) {
      readFileSync(join(dir, f), 'utf8')
        .split('\n')
        .forEach((l, i) => {
          if (!/^\s*(\/\/|\*|\/\*)/.test(l) && /fileText\([^)]*\.join\(/.test(l)) hits.push(`${f}:${i + 1}`);
        });
    }
    expect(hits).toEqual([]);
  });
});
