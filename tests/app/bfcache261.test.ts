// @vitest-environment jsdom
/**
 * 261차: 뒤로·앞으로 가기와 페이지 되살림(bfcache) 견딤 — 이 앱에서 다른 쪽(머리말 「OpenCAD 도구」·같은 탭 바깥 링크)으로 갔다가 「뒤로」로 돌아오면 브라우저는 페이지를
 * 다시 읽지 않고 멈춰 둔 그대로 되살린다(떠날 때 pagehide, 돌아올 때 pageshow — 둘 다 persisted: true; 그사이 타이머·rAF·keyup·blur는 오지 않거나 늦게 온다).
 * 감사 표는 .runtime/r261/progress.md 표 1과 같은 번호(B·S·H·X).
 * - (가) 고친 것(B1·B2 — app.ts 창 blur 처리를 pagehide에도): Shift를 누른 채 키보드(Alt+← · ⌘[)·마우스 옆 단추·손짓으로 떠나면 keyup·blur가 오지 않아 되살린 화면에
 *   손을 뗀 Shift의 측정 접선 잠금(shiftUp을 부르지 않음)과 끌기 없는 끌어 놓기 덮개가 남았다. 되살림이 아닌 첫 읽기(pageshow persisted: false)는 아무것도 바꾸지 않는다.
 * - (가)(라) 지킴: 재생은 돌아온 첫 프레임이 수 분 차이여도 한 프레임 상한(250 ms)만(B5), 떠날 때 읽던 파일은 되살린 뒤 이어 열리고 덮개가 걷힌다(B4).
 * - (나) 지킴(S1·S3 — 252차 합치기): 멈춘 동안 다른 탭이 바꾼 설정 칸·남긴 최근 문서를 되살린 탭의 다음 쓰기가 옛 값으로 덮거나 지우지 않는다.
 * - (다)(마) 지킴: 한 번 쓰는 물음은 replaceState로 지워 기록이 쌓이지 않고(H1), 소스에 기록 쌓기·되살림을 막는 듣개(unload·beforeunload)·no-store·열린 채 남는 연결 꼴이 없다.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView — 문을 쥐면 그때까지 기다림), rAF는 손으로 돌리는 줄. 기다림은 마감 시간 조건(ci-guard 13번).
 * jsdom에 PageTransitionEvent가 없어 Event에 persisted를 단다.
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync, statSync } from 'node:fs';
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
  /** 해석 문 — 있으면 풀릴 때까지 열기가 끝나지 않는다(떠날 때 읽던 파일 흉내) */
  return { FakeViewer, gate: { wait: null as Promise<void> | null } };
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
      if (fake.gate.wait) await fake.gate.wait;
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { MeasureLock } from '../../src/app/measure-lock';
import { RECENT_MAX, RecentStore, recentId } from '../../src/app/recent';
import { SETTINGS_KEY, defaultSettings, type NcSettings } from '../../src/app/settings';
import { memoryBackend, type MemoryBackend } from './recent-memory';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const MIN = 60_000;
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const nodeFile = (name: string): File => new NodeFile([PROGRAM], name) as unknown as File;

// ───────────────────────── 손으로 돌리는 rAF ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
/** 지금 걸린 프레임을 시각 t로 한 번 돌린다(그 안에서 건 것은 다음 번) */
function frame(t: number): void {
  const now = [...frames];
  frames.clear();
  for (const [, cb] of now) cb(t);
}

/** 떠남(pagehide)·되살림(pageshow) — persisted를 단 사건(jsdom에 PageTransitionEvent 없음) */
function page(type: 'pagehide' | 'pageshow', persisted: boolean): void {
  const ev = new Event(type);
  Object.defineProperty(ev, 'persisted', { value: persisted });
  window.dispatchEvent(ev);
}
/** 키보드·옆 단추로 떠났다가 뒤로 돌아옴(그사이 between — 다른 탭 일·시간) */
async function away(between: () => void | Promise<void> = () => {}): Promise<void> {
  page('pagehide', true);
  await between();
  page('pageshow', true);
}
const key = (el: EventTarget, init: KeyboardEventInit): void => void el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
/** 가짜 파일 끌기 사건(254차 drag-drop254 꼴 — jsdom에 DragEvent·DataTransfer 없음) */
function drag(type: 'dragenter' | 'dragleave', target: EventTarget): void {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files: [], dropEffect: 'copy' } });
  Object.defineProperty(ev, 'relatedTarget', { value: null });
  target.dispatchEvent(ev);
}
const mask = (): HTMLElement => document.querySelector<HTMLElement>('.dropmask')!;
const zone = (): HTMLElement => document.querySelector<HTMLElement>('.dropzone')!;

/** 조건을 마감 시간까지 기다린다(ci-guard 13번) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}

function makeApp(backend: MemoryBackend = memoryBackend()): { app: NcViewerApp; root: HTMLElement } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent: new RecentStore(backend) }), root };
}
/** 최근 문서 한 줄을 저장소에 바로 둔다(다른 탭이 남긴 것처럼) */
function seed(b: MemoryBackend, name: string, time: number): void {
  const id = recentId(name, PROGRAM.length);
  b.entries.set(id, { entry: { id, name, size: PROGRAM.length, time }, data: new NodeBlob([PROGRAM]) as unknown as Blob });
}
const stored = (): NcSettings => JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') ?? defaultSettings();

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  frames.clear();
  uncaught.length = 0;
  localStorage.clear();
  fake.gate.wait = null;
});
afterEach(() => {
  fake.gate.wait = null;
  vi.restoreAllMocks();
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('(가) 떠날 때의 한때 상태(261차 고침 — B1·B2)', () => {
  it('Shift를 누른 채·끌어 놓기 덮개가 남은 채 떠나면 되살린 화면에 남지 않는다(blur와 같은 처리), 첫 읽기(persisted: false)는 아무것도 바꾸지 않고 되살린 뒤 Shift는 다시 잠근다', async () => {
    const { app } = makeApp();
    expect(await app.openBuffer('b261.nc', bytes(PROGRAM))).toBe(true);
    app.toggleMeasure(true);
    expect(await until(() => app.state().measureTools)).toBe(true);
    const down = vi.spyOn(MeasureLock.prototype, 'shiftDown');
    const up = vi.spyOn(MeasureLock.prototype, 'shiftUp');
    // 측정 중 Shift 누름(원호 접선 잠금 — 측정 잠금 툴팁·상태 줄) + 끝 사건을 받지 못해 남은 끌어 놓기 덮개(254 D9 꼴)
    key(document.body, { key: 'Shift', code: 'ShiftLeft', shiftKey: true });
    drag('dragenter', app.viewer!.canvas);
    const held = [down.mock.calls.length, up.mock.calls.length, mask().hidden];
    // 첫 읽기의 pageshow(persisted: false)는 되살림이 아니다 — 아무것도 바꾸지 않는다
    page('pageshow', false);
    const first = [up.mock.calls.length, mask().hidden];
    // 키보드로 떠났다가 뒤로(그사이 손을 뗌 — keyup·blur 없음)
    await away();
    const back = [up.mock.calls.length, mask().hidden, app.state().docName, app.state().measureTools];
    // 되살린 뒤 Shift를 다시 누르면 다시 잠근다(누름 상태가 남지 않음)
    key(document.body, { key: 'Shift', code: 'ShiftLeft', shiftKey: true });
    expect([held, first, back, down.mock.calls.length, uncaught]).toEqual([[1, 0, false], [0, false], [1, true, 'b261.nc', true], 2, []]);
  });

  it('문서 없는 시작 화면: 덮개만 남긴 채 떠나도 되살린 화면에 없고, 되살린 뒤 끌기는 다시 덮개를 띄운다', () => {
    makeApp();
    drag('dragenter', zone());
    const shown = !mask().hidden;
    page('pageshow', false);
    const first = !mask().hidden;
    page('pagehide', true);
    page('pageshow', true);
    const back = mask().hidden;
    drag('dragenter', zone());
    const again = !mask().hidden;
    drag('dragleave', zone());
    expect([shown, first, back, again, mask().hidden, uncaught]).toEqual([true, true, true, true, true, []]);
  });
});

describe('(가)(라) 떠날 때 하던 일(지킴 — B4·B5)', () => {
  it('B5 재생 중 떠났다가 5분 뒤 되살리면 첫 프레임은 한 프레임 상한(250 ms)만 나아가고 재생이 이어진다(건너뛰거나 몰아 그리지 않음)', async () => {
    const { app } = makeApp();
    expect(await app.openBuffer('p261.nc', bytes(PROGRAM))).toBe(true);
    frame(performance.now());
    frame(performance.now());
    app.setSpeed(1);
    app.togglePlay();
    const start = performance.now();
    frame(start + 16);
    const before = app.state().playSec!;
    // 떠난 동안 rAF는 돌지 않는다 — 되살린 뒤 첫 프레임 시각은 5분 뒤
    await away();
    frame(start + 16 + 5 * MIN);
    const after = app.state().playSec!;
    expect([app.state().playing, after - before > 0, after - before <= 0.25 + 1e-9, uncaught]).toEqual([true, true, true, []]);
    app.togglePlay();
  });

  it('B4 읽는 중 떠났다가 되살리면 덮개는 그대로(실제로 읽는 중)이고, 읽기가 끝나면 그 문서가 열리고 덮개가 걷힌다', async () => {
    const { app } = makeApp();
    let release!: () => void;
    fake.gate.wait = new Promise<void>((r) => (release = r));
    const opened = app.openBuffer('slow261.nc', bytes(PROGRAM));
    expect(await until(() => app.state().busy)).toBe(true);
    await away();
    const back = app.state().busy;
    release();
    expect([await opened, back, app.state().busy, app.state().docName, uncaught]).toEqual([true, true, false, 'slow261.nc', []]);
  });
});

describe('(나) 멈춘 동안 다른 탭이 바꾼 저장소(지킴 — S1·S3, 252차 합치기)', () => {
  it('S1 설정: 되살린 탭이 칸 하나를 바꿔도 다른 탭이 그사이 바꾼 칸을 옛 값으로 덮지 않는다', () => {
    const { app } = makeApp();
    return away(() => {
      // 다른 탭: 급속 속도를 바꿈
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...stored(), rapidFeedMm: 5000 }));
    }).then(() => {
      app.setSettings({ ...app.settings, toolChangeSec: 3 });
      const s = stored();
      expect([s.rapidFeedMm, s.toolChangeSec, uncaught]).toEqual([5000, 3, []]);
    });
  });

  it('S3 최근 문서: 다른 탭이 그사이 남긴 기록을 되살린 탭이 파일을 열 때 정리로 지우지 않는다(지우는 것은 가장 오래된 하나)', async () => {
    const b = memoryBackend();
    const now = Date.now();
    for (let i = 0; i < RECENT_MAX - 1; i++) seed(b, `old${i}.nc`, now - (i + 1) * 60 * MIN);
    const { app } = makeApp(b);
    expect(await until(() => document.querySelectorAll('.recent-list .recent-item').length === RECENT_MAX - 1)).toBe(true);
    await away(() => seed(b, 'other-tab.nc', now - 1000));
    expect(await app.openFile(nodeFile('mine.nc'))).toBe(true);
    // 넣은 뒤 목록을 다시 읽어 정리하는 것(recent.ts add — 넣기 → 다시 읽기 → 지우기)까지 끝날 때
    expect(await until(() => [...b.entries.values()].some((v) => v.entry.name === 'mine.nc') && b.entries.size <= RECENT_MAX)).toBe(true);
    const names = [...b.entries.values()].map((v) => v.entry.name);
    expect([names.length, names.includes('other-tab.nc'), names.includes(`old${RECENT_MAX - 2}.nc`), uncaught]).toEqual([RECENT_MAX, true, false, []]);
  });
});

describe('(다)(마) 주소·기록과 되살림을 막는 것(지킴 — H1·H2·X1)', () => {
  it('H1 한 번 쓰는 물음(?recent=)은 replaceState로 지우고 다른 인자는 그대로 — 기록이 쌓이지 않는다(pushState 0)', async () => {
    history.replaceState(null, '', '/opencad-nc/?recent=gone&x=1');
    const n = history.length;
    const push = vi.spyOn(history, 'pushState');
    makeApp();
    expect(await until(() => location.search === '?x=1')).toBe(true);
    // 되살림(pageshow persisted)은 시작 물음을 다시 쓰지 않는다
    await away();
    expect([history.length - n, push.mock.calls.length, location.search, uncaught]).toEqual([0, 0, '?x=1', []]);
  });

  it('소스 글: 기록 쌓기(pushState·hashchange·popstate)·되살림을 막는 꼴(unload·beforeunload 듣개·no-store·BroadcastChannel·WebSocket) 0, 주소 바꿈은 replaceState 둘, 떠남은 blur와 같은 처리 한 곳', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(join(ROOT, dir))) {
        const p = `${dir}/${name}`;
        if (statSync(join(ROOT, p)).isDirectory()) walk(p);
        else if (/\.(ts|mjs)$/.test(name)) files.push(p);
      }
    };
    walk('src');
    walk('tools');
    const BAD = /pushState|['"]hashchange['"]|['"]popstate['"]|onpopstate|['"](?:before)?unload['"]|on(?:before)?unload|no-store|BroadcastChannel|new WebSocket/;
    const bad: string[] = [];
    const replace: string[] = [];
    const hide: string[] = [];
    for (const f of files) {
      read(f)
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
          if (BAD.test(line)) bad.push(`${f}:${i + 1}`);
          if (/history\.replaceState\(/.test(line)) replace.push(f);
          if (/pagehide|pageshow/.test(line)) hide.push(`${f}: ${line.trim()}`);
        });
    }
    // 기록 바꾸기(replaceState — 쌓지 않음): app.ts 한 번 쓰는 물음 걷기·다른 사이트 확인 창 취소의 ?open 걷기(유입 ④-1), i18n.ts 언어 바꿈
    // 500차: app.ts 다른 문서를 연 뒤 시작 인자(open·demo·sample) 걷기(syncStartArgs — 지금 기록 항목만 고침, 쌓지 않음) — app.ts 2 → 3
    expect([bad, replace.sort(), hide]).toEqual([[], ['src/app/app.ts', 'src/app/app.ts', 'src/app/app.ts', 'src/app/i18n.ts'], ["src/app/app.ts: for (const type of ['blur', 'pagehide'] as const)"]]);
  });
});
