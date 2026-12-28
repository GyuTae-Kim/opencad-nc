// @vitest-environment jsdom
/**
 * 245차: 244차가 남긴 겹침 둘 — 마지막에 고른 것이 이긴다.
 * (1) 언어 바꾸기(i18n.ts changeLanguage): 받기 실패 알림의 「다시 시도」로 한 언어를 받는 사이 언어 메뉴로 다른 언어를 고르면 끝난 차례대로 둘 다 화면에 올라
 *     앞 고름이 늦게 받히면 그 언어가 남고(L2), 먼저 받히면 잠깐 올랐다 바뀌고(L3 — languagechange 둘), 늦게 받지 못하면 이미 바꾼 화면에 앞 언어의 실패를 알렸다(L1).
 *     바꾸기 차례(mine/turn)로 앞 바꾸기를 버린다(받은 사전의 loadDone — 실패 알림 닫기·다시 시도 셈 — 은 받은 것이라 그대로).
 * (2) 열기 입구(app.ts — 덮개 전 기다림 openFile·openFiles·addFiles·openSample·openShared·openRecentId, 덮개 뒤 기다림 openRecent·openUrl): 기다림 둘이 겹치면 먼저 끝난 앞 열기가
 *     openBuffer로 차례(loadSeq)를 올려 뒤 열기를 버렸다(239차 꼴은 기다리는 사이 loadSeq가 올랐는지만 봄). 기다림 앞에서 openTurn을 올리고 뒤에서 견준다(덮개 뒤 기다림은 버릴 때 제 덮개를 걷음).
 * 기준: (가) 잡히지 않은 예외·거부 0 (나) 마지막에 고른 것이 이김 (다) 덮개·바쁨·막은 메뉴 버튼이 남지 않음 (라) 초점이 갈 곳이 있음 — 보통 동작(겹침 없이 한 번)은 그대로(대조).
 * 끝나는 때는 붙잡아 둔 약속으로 정한다(사전 조각·예제 조각 공장의 문, 큰 파일 읽기, 최근 문서 목록·내용·공유 읽기, 주소 받기 — 239·244차 꼴).
 * 사전 조각 공장은 던지면 캐시되지 않고(다시 받기가 공장을 다시 부름) 받으면 캐시되며(loadfail211 꼴), 누른 「다시 시도」의 또 실패는 「새로 고침」이 되어(214차 tried) 언어마다 쓰는 차례를 시험 차례에 맞춘다
 * (L0 ja · L1 de(받지 못한 채 남음) · L2 zh-CN · L3 en과 de). 예제 조각도 처음 받을 때만 붙잡을 수 있어 「앞이 늦게 끝남」 묶음이 열기 시험의 맨 앞.
 * 뷰어 코어(WebGL)는 가짜, 해석은 같은 스레드(parseForView). 기다림은 마감 시간 안 조건으로(ci-guard 13번), 가짜는 시험마다 처음 꼴로. 초점 규칙은 focus-rules.ts.
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ctl = vi.hoisted(() => {
  const c = {
    /** 받기에 실패할 언어 */
    fail: new Set<string>(),
    /** 언어 → 그 사전 조각 받기를 붙잡는 문 */
    hold: new Map<string, Promise<void>>(),
    /** 사전 조각 공장이 끝낸 차례(받음·실패 모두) */
    ended: [] as string[],
    /** 예제 조각 공장의 문(처음 받을 때만 — 받으면 캐시) */
    sample: null as Promise<void> | null,
    async locale(lang: string, orig: () => Promise<unknown>): Promise<unknown> {
      const g = c.hold.get(lang);
      if (g) await g;
      try {
        if (c.fail.has(lang)) throw new TypeError(`Failed to fetch dynamically imported module: /assets/${lang}.js`);
        return await orig();
      } finally {
        c.ended.push(lang);
      }
    },
  };
  return c;
});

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
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      return parseForView(
        name,
        new Uint8Array(data),
        (opts ?? {}) as object,
        () => {},
        extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })),
      );
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});
vi.mock('../../site/locales/en.json', (importOriginal) => ctl.locale('en', importOriginal));
vi.mock('../../site/locales/ja.json', (importOriginal) => ctl.locale('ja', importOriginal));
vi.mock('../../site/locales/zh-CN.json', (importOriginal) => ctl.locale('zh-CN', importOriginal));
vi.mock('../../site/locales/de.json', (importOriginal) => ctl.locale('de', importOriginal));
vi.mock('../../src/view/sample', async (importOriginal) => {
  if (ctl.sample) await ctl.sample;
  return importOriginal();
});

import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { RecentStore, recentId } from '../../src/app/recent';
import { browserFocus, focused } from './focus-rules';
import { memoryBackend, type MemoryBackend } from './recent-memory';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const MAIN = '%\nO1000 (MAIN)\nG21 G17 G90 G54\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nM98 P1001\nG0 X100 Y0\nM30\n%\n';
const SUB = '%\nO1001 (SUB)\nG1 Z-1 F100\nX10\nG0 Z5\nM99\n%\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
/** 예제 이름(예제 조각은 공장 뒤라 맨 위에서 가져오지 않는다 — 가져오면 캐시되어 붙잡을 수 없다) */
let SAMPLE_NAME = '';

// ───────────────────────── 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** 시계 한 차례(처리 안 된 거부는 다음 시계 차례에 알려진다) */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const errorToasts = (): Element[] => [...document.querySelectorAll('.toasts > .toast.error')];

function makeApp(b: MemoryBackend = memoryBackend()): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(b) });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 244차 꼴). 공장 뒤 조각(사전 넷·예제)은 importActual로(import로 받으면 공장이 받기를 허락해 캐시된다 — loadfail211 꼴)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await Promise.all(['../../site/locales/en.json', '../../site/locales/ja.json', '../../site/locales/zh-CN.json', '../../site/locales/de.json'].map((m) => vi.importActual(m)));
  SAMPLE_NAME = (await vi.importActual<typeof import('../../src/view/sample')>('../../src/view/sample')).NC_SAMPLE_NAME;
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
  vi.stubGlobal(
    'Worker',
    class {
      onmessage = null;
      onerror = null;
      postMessage(): void {}
      terminate(): void {}
    },
  );
  // 공유 받은 파일·최근 문서 내용(Blob → File — 읽기 arrayBuffer가 있는 Node 꼴, late-callback239 꼴)
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  browserFocus();
  ctl.fail.clear();
  ctl.hold.clear();
  ctl.ended.length = 0;
  uncaught.length = 0;
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
});
afterEach(() => {
  ctl.sample = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

// ───────────────────────── (1) 언어 바꾸기 ─────────────────────────
const pick = (lang: string): void => document.querySelector<HTMLButtonElement>(`.language-list [data-language="${lang}"]`)!.click();
const trigger = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.language-trigger')!;
const checked = (): string | null | undefined => document.querySelector('.language-list [aria-checked="true"]')?.getAttribute('data-language');
const lang = (): string => document.documentElement.lang;
/** 언어 l의 사전 조각 받기를 붙잡는다 — 돌려준 함수로 푼다 */
function holdLocale(l: string): () => void {
  let open!: () => void;
  ctl.hold.set(
    l,
    new Promise<void>((r) => (open = r)),
  );
  return () => {
    ctl.hold.delete(l);
    open();
  };
}
const ended = (l: string): number => ctl.ended.filter((x) => x === l).length;
/** 앱을 세우고 번역층을 단다(한국어 주소) — 그 뒤 화면에 오른 언어(languagechange)를 적는다 */
async function mountLang(): Promise<{ dispose: () => void; events: string[] }> {
  makeApp();
  const root = document.getElementById('app')!;
  const dispose = await installLocalization(root);
  const events: string[] = [];
  root.addEventListener('languagechange', (e) => void events.push((e as CustomEvent<string>).detail));
  return { dispose, events };
}
/** 메뉴로 고른 언어 l의 사전을 받지 못하게 해 알림(「다시 시도」)을 띄운다 — 실패 깃발은 끈다 */
async function failOnce(l: string): Promise<HTMLButtonElement> {
  ctl.fail.add(l);
  pick(l);
  expect(await until(() => errorToasts().length === 1 && !trigger().disabled)).toBe(true);
  ctl.fail.delete(l);
  const act = errorToasts()[0]!.querySelector<HTMLButtonElement>('.toast-act')!;
  expect(act.textContent).toBe('다시 시도');
  return act;
}
/** 언어 l의 조각 공장이 n번째로 끝날 때까지 — 그 뒤 앱 쪽 이어짐(마이크로태스크)이 돌도록 시계 두 차례 */
async function settled(l: string, n: number): Promise<void> {
  expect(await until(() => ended(l) >= n)).toBe(true);
  await tick();
  await tick();
}

describe('245차 (1) 언어 바꾸기: 받기 실패 알림의 「다시 시도」와 언어 메뉴를 겹쳐 눌러도 마지막에 고른 언어가 이긴다', () => {
  it('L0 대조(겹침 없음): 메뉴로 고른 일본어를 받지 못함 → 「다시 시도」 → 일본어로 바뀜(그 실패 알림 닫힘·메뉴 버튼 풂)', async () => {
    const { dispose, events } = await mountLang();
    try {
      const act = await failOnce('ja');
      act.click();
      expect(await until(() => lang() === 'ja')).toBe(true);
      await tick();
      expect([events, checked(), errorToasts().length, trigger().disabled, uncaught]).toEqual([['ja'], 'ja', 0, false, []]);
    } finally {
      dispose();
    }
  });

  it('L1 앞(「다시 시도」 — 독일어)이 늦게 받지 못함: 그 사이 메뉴로 한국어를 골랐으면 이미 한국어인 화면에 독일어 실패 알림을 띄우지 않는다', async () => {
    const { dispose, events } = await mountLang();
    try {
      const act = await failOnce('de');
      ctl.fail.add('de');
      const release = holdLocale('de');
      act.click();
      pick('ko');
      expect(await until(() => events.length === 1 && !trigger().disabled)).toBe(true);
      release();
      await settled('de', 2);
      expect([lang(), events, checked(), errorToasts().length, trigger().disabled, focused() === trigger(), uncaught]).toEqual(['ko', ['ko'], 'ko', 0, false, true, []]);
    } finally {
      dispose();
    }
  });

  it('L2 앞(「다시 시도」 — 중국어)이 늦게 받힘: 그 사이 메뉴로 고른 일본어가 남는다(중국어는 화면에 오르지 않음, 메뉴 표시도 일본어)', async () => {
    const { dispose, events } = await mountLang();
    try {
      const act = await failOnce('zh-CN');
      const release = holdLocale('zh-CN');
      act.click();
      pick('ja');
      expect(await until(() => lang() === 'ja' && !trigger().disabled)).toBe(true);
      release();
      await settled('zh-CN', 2);
      expect([lang(), events, checked(), errorToasts().length, trigger().disabled, focused() === trigger(), uncaught]).toEqual(['ja', ['ja'], 'ja', 0, false, true, []]);
    } finally {
      dispose();
    }
  });

  it('L3 앞(「다시 시도」 — 영어)이 먼저 받힘: 그 사이 메뉴로 독일어를 골랐으면 영어는 화면에 오르지 않고(잠깐 바뀜 없음) 독일어가 받히면 독일어', async () => {
    const { dispose, events } = await mountLang();
    try {
      const act = await failOnce('en');
      const releaseEn = holdLocale('en');
      act.click();
      const releaseDe = holdLocale('de');
      pick('de');
      const busy = trigger().disabled;
      releaseEn();
      await settled('en', 2);
      const mid = [lang(), [...events]];
      releaseDe();
      expect(await until(() => lang() === 'de' && !trigger().disabled)).toBe(true);
      await tick();
      expect([busy, mid, events, checked(), errorToasts().length, focused() === trigger(), uncaught]).toEqual([true, ['ko', []], ['de'], 'de', 0, true, []]);
    } finally {
      dispose();
    }
  });
});

// ───────────────────────── (2) 열기 입구 ─────────────────────────
/** 고른 파일 흉내 — 읽기(arrayBuffer)가 끝나는 때를 시험이 정한다(큰 파일 읽기 — late-callback239 꼴) */
function slowFile(name: string): { file: File; finish: (text: string) => void } {
  let done!: (b: ArrayBuffer) => void;
  const got = new Promise<ArrayBuffer>((r) => (done = r));
  const file = { name, size: 64, slice: () => ({ arrayBuffer: () => got }), arrayBuffer: () => got } as unknown as File;
  return { file, finish: (text) => done(bytes(text)) };
}
type Gate = 'list' | 'read' | 'share';
/** 최근 문서 바탕(메모리) — 다음 한 번의 목록·내용·공유 읽기를 붙잡는다(reentry244 꼴 + 공유) */
function gated(): { b: MemoryBackend; hold: (k: Gate) => () => void } {
  const b = memoryBackend();
  const gates: Partial<Record<Gate, Promise<void>>> = {};
  const take = (k: Gate): Promise<void> | undefined => {
    const g = gates[k];
    delete gates[k];
    return g;
  };
  const list = b.list.bind(b);
  const readData = b.read.bind(b);
  const takeShare = b.takeShare.bind(b);
  b.list = async () => {
    const g = take('list');
    const r = await list();
    if (g) await g;
    return r;
  };
  b.read = async (id: string) => {
    const g = take('read');
    const r = await readData(id);
    if (g) await g;
    return r;
  };
  b.takeShare = async (key: string) => {
    const g = take('share');
    const r = await takeShare(key);
    if (g) await g;
    return r;
  };
  return {
    b,
    hold: (k) => {
      let open!: () => void;
      gates[k] = new Promise<void>((r) => (open = r));
      return () => open();
    },
  };
}
const PART = new TextEncoder().encode(PROGRAM);
const PART_ID = recentId('part.nc', PART.length);
const rows = (): number => document.querySelectorAll('.recent-list .recent-name').length;
/** 덮개·바쁨이 남지 않음 */
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
/** 열기 뒤 상태: [문서 이름, 덮개 없음, 오류 알림 수, 오류 칸 글, 초점 3D 보기, 잡히지 않은 예외] */
const after = (app: NcViewerApp): unknown[] => [
  app.state().docName,
  idle(app),
  errorToasts().length,
  app.state().error,
  !!app.viewer && focused() === app.viewer.canvas,
  [...uncaught],
];

const KINDS = ['openFile', 'openFiles', 'addFiles', 'openSample', 'openShared', 'openRecentId', 'openRecent', 'openUrl'] as const;
type Kind = (typeof KINDS)[number];
/** 앱을 세운다(최근 문서 하나 — 첫 목록 그리기가 끝날 때까지). addFiles는 더할 문서(p.nc)를 먼저 연다 */
async function setup(kind: Kind): Promise<{ app: NcViewerApp; g: ReturnType<typeof gated> }> {
  const g = gated();
  g.b.entries.set(PART_ID, { entry: { id: PART_ID, name: 'part.nc', size: PART.length, time: 1 }, data: new NodeBlob([PART]) as unknown as Blob });
  const app = makeApp(g.b);
  expect(await until(() => rows() === 1)).toBe(true);
  if (kind === 'addFiles') expect(await app.openBuffer('p.nc', bytes(MAIN))).toBe(true);
  return { app, g };
}
/**
 * 그 입구로 열기를 시작한다 — 기다림(읽기·조각 받기·목록·공유·내용·주소)은 release까지 붙잡아 둔다. 기다리지 않고 돌려준다:
 * 뒤 열기를 같은 차례에 곧바로 시작하게(받아 둔 예제 조각은 곧 받혀 — 시험의 기다림 사이에 앞 열기가 먼저 열리지 않게)
 */
function start(kind: Kind, app: NcViewerApp, g: ReturnType<typeof gated>): { done: Promise<boolean>; release: () => void; name: string } {
  switch (kind) {
    case 'openFile': {
      const f = slowFile('first.nc');
      return { done: app.openFile(f.file), release: () => f.finish(PROGRAM), name: 'first.nc' };
    }
    case 'openFiles': {
      const main = slowFile('main.nc');
      const sub = { name: 'O1001.nc', size: 64, arrayBuffer: async () => bytes(SUB) } as unknown as File;
      return { done: app.openFiles([main.file, sub]), release: () => main.finish(MAIN), name: 'main.nc' };
    }
    case 'addFiles': {
      const sub = slowFile('O1001.nc');
      return { done: app.addFiles([sub.file]), release: () => sub.finish(SUB), name: 'p.nc' };
    }
    case 'openSample': {
      // 처음 받을 때만 공장이 문을 기다린다(받으면 캐시 — 그 뒤에는 곧 받힌다)
      let open!: () => void;
      ctl.sample = new Promise<void>((r) => (open = r));
      return {
        done: app.openSample(),
        release: () => {
          ctl.sample = null;
          open();
        },
        name: SAMPLE_NAME,
      };
    }
    case 'openShared': {
      g.b.shares.set('k', [{ name: 'shared.nc', data: new NodeBlob([PROGRAM]) as unknown as Blob }]);
      const release = g.hold('share');
      return { done: app.openShared('k'), release, name: 'shared.nc' };
    }
    case 'openRecentId': {
      const release = g.hold('list');
      return { done: app.openRecentId(PART_ID), release, name: 'part.nc' };
    }
    case 'openRecent': {
      const release = g.hold('read');
      return { done: app.openRecent({ ...g.b.entries.get(PART_ID)!.entry }), release, name: 'part.nc' };
    }
    case 'openUrl': {
      let open!: () => void;
      const gate = new Promise<void>((r) => (open = r));
      vi.stubGlobal('fetch', async () => {
        await gate;
        return { ok: true, status: 200, headers: { get: () => 'text/plain' }, arrayBuffer: async () => bytes(PROGRAM) };
      });
      return { done: app.openUrl('/files/url.nc'), release: open, name: 'url.nc' };
    }
  }
}

describe('245차 (2) 열기 입구 — 앞이 늦게 끝남(지킴: 늦게 끝난 앞 열기는 버림 — 예제 조각을 처음 받는 시험이 여기라 맨 앞)', () => {
  it.each(KINDS)('%s를 시작하고 큰 파일을 고름 → 큰 파일이 먼저 읽혀 열림, 늦게 끝난 앞 열기는 버림·덮개 없음·초점 3D 보기', async (kind) => {
    const { app, g } = await setup(kind);
    const first = start(kind, app, g);
    const later = slowFile('later.nc');
    const opened = app.openFile(later.file);
    later.finish(PROGRAM);
    const second = await opened;
    first.release();
    const dropped = await first.done;
    await tick();
    expect([dropped, second, ...after(app)]).toEqual([false, true, 'later.nc', true, 0, null, true, []]);
  });
});

describe('245차 (2) 열기 입구 — 앞이 먼저 끝남(고침: 뒤 열기가 시작했으면 먼저 끝난 앞 열기도 버림)', () => {
  it.each(KINDS)('%s를 시작하고 큰 파일을 고름 → 앞 기다림이 먼저 끝나도 열지 않고(덮개도 걷음) 뒤에 고른 큰 파일이 열림', async (kind) => {
    const { app, g } = await setup(kind);
    const first = start(kind, app, g);
    const later = slowFile('later.nc');
    const opened = app.openFile(later.file);
    first.release();
    const dropped = await first.done;
    const between = idle(app);
    later.finish(PROGRAM);
    const second = await opened;
    await tick();
    expect([dropped, between, second, ...after(app)]).toEqual([false, true, true, 'later.nc', true, 0, null, true, []]);
  });
});

describe('245차 (2) 열기 입구 — 대조(겹침 없이 한 번: 그대로 열림)', () => {
  it.each(KINDS)('%s 한 번 → 그 문서가 열림·덮개 없음·오류 0·초점 3D 보기', async (kind) => {
    const { app, g } = await setup(kind);
    const one = start(kind, app, g);
    one.release();
    const ok = await one.done;
    await tick();
    expect([ok, ...after(app)]).toEqual([true, one.name, true, 0, null, true, []]);
  });
});

/** 클래스 메서드 몸통(두 칸 들여 쓴 이름 줄부터 두 칸 들여 쓴 닫는 괄호 줄까지 — late-callback239 꼴) */
function body(src: string, sig: string): string {
  const at = src.indexOf(`\n  ${sig}`);
  if (at < 0) return '';
  const end = src.indexOf('\n  }\n', at);
  return src.slice(at, end < 0 ? undefined : end);
}

describe('245차 소스 글: 열기 입구·언어 바꾸기의 차례', () => {
  it('열기 입구 여덟 몸통에 기다림 앞 차례 올림(const turn = ++this.openTurn;)과 기다림 뒤 견줌(turn !== this.openTurn) — 올림은 그 여덟뿐(openBuffer·reparse는 loadSeq만)', () => {
    const src = read('src/app/app.ts');
    // G코드 사전 「재생」(?demo=) openDemo도 openSample과 같은 꼴(예제 조각 받기 앞 올림·뒤 견줌) — 그 동작은 tests/dictionary/demo.test.ts
    // 646차: 둘은 한 길(openMade)이다
    const miss = [...KINDS.filter((k) => k !== 'openSample').map((k) => `async ${k}(`), 'private async openMade<M>('].filter((sig) => {
      const b = body(src, sig);
      return !(b.includes('const turn = ++this.openTurn;') && b.includes('turn !== this.openTurn'));
    });
    expect([miss, src.split('++this.openTurn').length - 1, body(src, 'async openBuffer(').includes('openTurn'), body(src, 'async reparse(').includes('openTurn')]).toEqual([[], 8, false, false]);
  });

  it('changeLanguage: 기다림 앞 바꾸기 차례(const mine = ++turn;), 받기 실패 알림은 마지막 차례만(if (mine === turn) failed(next);), 받은 뒤 앞 차례는 버림(if (mine !== turn) return;)', () => {
    const src = read('src/app/i18n.ts');
    const at = src.indexOf('  async function changeLanguage(');
    const fn = at < 0 ? '' : src.slice(at, src.indexOf('\n  }\n', at));
    expect(['const mine = ++turn;', 'if (mine === turn) failed(next);', 'if (mine !== turn) return;'].filter((s) => !fn.includes(s))).toEqual([]);
  });
});
