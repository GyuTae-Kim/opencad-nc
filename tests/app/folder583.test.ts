// @vitest-environment jsdom
/**
 * 583차: 폴더 하나를 통째로 골라 견주기(src/app/folder.ts · compare-set.ts · panel-info.ts 「폴더와 견주기…」 · app.ts 끌어 놓기).
 * 고르기 단추를 두는 기기, 고른 폴더의 경로·숨은 파일·NC가 아닌 파일, 옮기거나 이름을 바꾼 짝의 줄과 결과 CSV, 폴더 하나·둘을 놓기, 100개씩 주는 readEntries,
 * 프로그램과 판이 섞인 폴더, 읽는 사이의 다른 열기. 짝이 맞는지는 folder-pairs583.test.ts가 무작위로 본다.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView) — compare-ui.test.ts와 같다.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const cam0 = { target: [50, 30, 0], yaw: -0.8, pitch: 0.6, distance: 300, projection: 'perspective', fovY: 0.8 };
  const state = { scenes: [] as unknown[], cam: cam0 as unknown, flown: [] as unknown[], light: [] as (number | null)[], disposed: 0, opened: [] as string[], hold: null as Promise<void> | null, onPick: null as ((p: unknown) => void) | null };
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePointCount = 0;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    scene: unknown = null;
    fitBounds = { min: [0, 0, -5], max: [100, 60, 5] };
    viewCubeRect = null;
    measureLabelRect = null;
    keyboardCursor = null;
    measureHoverSnap = null;
    measureHoverLock = null;
    measureInferenceLock = null;
    constructor(host: HTMLElement) {
      this.canvas = document.createElement('canvas');
      host.append(this.canvas);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setScene(s: unknown): void {
      this.scene = s;
      state.scenes.push(s);
    }
    onPick(cb: (p: unknown, e: object) => void): () => void {
      state.onPick = (p) => cb(p, { front: p, pointerType: 'mouse' });
      return () => {};
    }
    getCamera(): unknown {
      return state.cam;
    }
    setCamera(c: unknown): void {
      state.cam = c;
    }
    flyTo(c: unknown): Promise<void> {
      state.flown.push(c);
      state.cam = c;
      return Promise.resolve();
    }
    setHighlightSegments(p: Float32Array | null): void {
      state.light.push(p ? p.length / 6 : null);
    }
    handleKey(): boolean {
      return false;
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
  return { FakeViewer, state, cam0 };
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
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress?: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      fake.state.opened.push([name, ...extra.map((f) => f.name)].join(' + '));
      if (fake.state.hold) await fake.state.hold;
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object, undefined, extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })));
    }
    cancel(): void {}
    dispose(): void {
      fake.state.disposed++;
    }
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { droppedFolder } from '../../src/app/folder';
import { RecentStore } from '../../src/app/recent';
import en from '../../site/locales/en.json';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

useSimTimers();

const bytes = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;
const $ = <T extends HTMLElement>(q: string): T | null => document.querySelector<T>(q);
const body = (): HTMLElement => $('.panel-body')!;
const button = (text: string): HTMLButtonElement | undefined => [...body().querySelectorAll('button')].find((b) => b.textContent === text);
const status = (): string => $('#cmp-status')?.textContent ?? '';
const toasts = (): string[] => [...document.querySelectorAll('.toasts > *')].map((t) => t.textContent!.replace(/×$/, ''));
async function until(ok: () => unknown, ms = 4000): Promise<void> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) throw new Error(`기다림 끝: ${status()} / ${toasts().join(' | ')}`);
    await new Promise((r) => setTimeout(r));
  }
}
/** 묶음(제목으로)의 줄마다의 글 */
const rowsOf = (title: string): string[] | undefined => {
  const g = [...body().querySelectorAll('.prop-group')].find((e) => e.querySelector('h3')!.textContent === title);
  return g && [...g.querySelectorAll('.prop-row, li')].map((e) => [...e.childNodes].map((c) => c.textContent).join(' '));
};
const hints = (): string[] => [...body().querySelectorAll('.hint')].map((e) => e.textContent!);

const prog = (o: number, y: number, ...more: string[]): string => ['%', `O${o}`, 'G21 G90 G17 G54', 'T1 M6', 'S1000 M3', `G0 X0 Y${y} Z5.`, 'G1 Z-1. F100', `X50. Y${y + 1} F${400 + o}`, `X${50 + o} Y${y + 7}`, `X${20 + o} Y${y + 9}`, 'G0 Z5.', ...more, 'M30', '%'].join('\n');
const sub = (o: number, x: number): string => [`O${o}`, `G0 X${x} Y5.`, 'G1 Z-2. F200', 'G0 Z5.', 'M99'].join('\n');
const panel = (...holes: [number, number][]): string => ['[H', 'VERSION="4.0 Alpha"', '_BSX=600', '_BSY=400', '_BSZ=18', '<100 \\WerkStck\\', 'LA="600"', 'BR="400"', 'DI="18"', ...holes.flatMap(([x, y]) => ['<102 \\BohrVert\\', `XA="${x}"`, `YA="${y}"`, 'TI="10"', 'DU="5"']), '!'].join('\n');

type Files = Record<string, string>;
/** 바꾸기 전 폴더와 바뀐 뒤 폴더: 부품마다 하위 폴더에 같은 이름(main.nc)과 같은 부프로그램 번호 */
const OLD: Files = { 'A/main.nc': prog(1, 10, 'M98 P1001'), 'A/o1001.nc': sub(1001, 5), 'B/main.nc': prog(2, 20, 'M98 P1001'), 'B/o1001.nc': sub(1001, 7), 'lid.nc': prog(3, 30), 'gone.nc': prog(4, 40), 'arm.nc': prog(5, 60) };
const NEW: Files = { 'A/main.nc': OLD['A/main.nc']!, 'A/o1001.nc': OLD['A/o1001.nc']!, 'B/main.nc': OLD['B/main.nc']!, 'B/o1001.nc': sub(1001, 9), 'top/lid.nc': prog(3, 30).replace('X53', 'X54'), 'arm-r2.nc': OLD['arm.nc']!.replace('O5', 'O77'), 'fresh.nc': prog(6, 300) };

function fileOf(path: string, text: string, when = 0): File {
  const file = new File([text], path.split('/').pop()!, { lastModified: when });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes(text) });
  return file;
}
/** 폴더 고르기 창에서 고른 것(맨 위 폴더 이름부터의 경로) */
const picked = (top: string, files: Files): File[] =>
  Object.entries(files).map(([path, text]) => {
    const f = fileOf(path, text);
    Object.defineProperty(f, 'webkitRelativePath', { value: `${top}/${path}` });
    return f;
  });
/** 고르기 단추를 누르고 숨은 파일 칸에 넣는다 */
function choose(by: string, files: File[]): HTMLInputElement {
  button(by)!.click();
  const input = body().querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: files });
  input.dispatchEvent(new Event('change'));
  return input;
}

/** 놓은 폴더. 크롬처럼 한 번에 100개까지만 주고, 다 주면 빈 배열. bad = 읽지 못하는 이름 */
type Tree = { [name: string]: string | Tree };
let asked = 0;
function entryOf(name: string, node: string | Tree, when: number, bad: readonly string[] = []): FileSystemEntry {
  const fail = (no?: (e: DOMException) => void): void => no?.(new DOMException('x', 'NotReadableError'));
  if (typeof node === 'string') return { name, isFile: true, isDirectory: false, file: (ok: (f: File) => void, no?: (e: DOMException) => void) => (asked++, bad.includes(name) ? fail(no) : ok(fileOf(name, node, when))) } as unknown as FileSystemEntry;
  return {
    name,
    isFile: false,
    isDirectory: true,
    createReader: () => {
      const all = Object.entries(node).map(([n, t]) => entryOf(n, t, when, bad));
      return { readEntries: (ok: (l: FileSystemEntry[]) => void, no?: (e: DOMException) => void) => (bad.includes(name) ? fail(no) : ok(all.splice(0, 100))) };
    },
  } as unknown as FileSystemEntry;
}
const treeOf = (files: Files): Tree => {
  const out: Tree = {};
  for (const [path, text] of Object.entries(files)) {
    const parts = path.split('/');
    const last = parts.pop()!;
    let at = out;
    for (const p of parts) at = (at[p] ??= {}) as Tree;
    at[last] = text;
  }
  return out;
};
function drop(...entries: FileSystemEntry[]): void {
  const ev = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files: [], items: entries.map((e) => ({ kind: 'file', webkitGetAsEntry: () => e })) } });
  window.dispatchEvent(ev);
}

let apps: AbortController[] = [];
async function start(name?: string, text?: string): Promise<NcViewerApp> {
  document.body.innerHTML = '<div id="app"></div>';
  // 앞 시험의 앱이 놓기를 함께 받지 않게 창 듣개를 이 시험 것으로만
  const own = new AbortController();
  apps.push(own);
  const add = window.addEventListener.bind(window) as (t: string, f: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions) => void;
  const spy = vi.spyOn(window, 'addEventListener').mockImplementation(((t: string, f: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions) => add(t, f, { ...(typeof o === 'object' ? o : { capture: !!o }), signal: own.signal })) as unknown as typeof window.addEventListener);
  const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
  spy.mockRestore();
  if (name) {
    if (!(await app.openBuffer(name, bytes(text!)))) throw new Error(window.opencadApp!.state.error ?? '열지 못함');
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    await until(() => body().querySelector('.prop-group'));
    fake.state.opened = [];
  }
  return app;
}

// jsdom에는 없다. 무엇을 보이게 했는지 적는다
const scroll = (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
let shown: (string | null)[] = [];
let touch = false;
beforeAll(async () => {
  await import('../../src/app/panel-info');
  await import('../../src/app/sim');
  await import('../../src/app/notices');
  await import('../../src/app/compare-panel');
});
beforeEach(() => {
  touch = false;
  asked = 0;
  shown = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    shown.push(this.textContent);
  };
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: touch && q.includes('coarse'), addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  // jsdom에는 없다(실제 브라우저의 속성 이름)
  Object.defineProperty(HTMLInputElement.prototype, 'webkitdirectory', { configurable: true, value: false });
  Object.assign(fake.state, { scenes: [], cam: fake.cam0, flown: [], light: [], disposed: 0, opened: [], hold: null });
  localStorage.clear();
});
afterEach(() => {
  for (const a of apps) a.abort();
  apps = [];
  delete (HTMLInputElement.prototype as Partial<HTMLInputElement>).webkitdirectory;
  (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = scroll;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('583차 폴더 고르기', () => {
  it('단추는 폴더를 고를 수 있는 기기에만 둔다(손가락 기기·속성이 없는 브라우저에는 없다). 파일 칸은 폴더용이고 확장자로 거르지 않는다', async () => {
    await start('a.nc', prog(1, 10));
    const input = choose('폴더와 견주기…', picked('v2', { 'readme.txt': 'x', '.DS_Store': 'x' }));
    expect([input.hasAttribute('webkitdirectory'), input.accept]).toEqual([true, '']);
    expect([toasts(), status()]).toEqual([['고른 폴더에 NC 파일이 없습니다. 다른 파일 1개는 읽지 않았습니다.'], '']);
    choose('폴더와 견주기…', picked('v2', { '.DS_Store': 'x' }));
    expect(toasts()).toContain('고른 폴더에 NC 파일이 없습니다.');
    expect(hints().some((t) => t.startsWith('폴더를 고르면'))).toBe(true);
    delete (HTMLInputElement.prototype as Partial<HTMLInputElement>).webkitdirectory;
    await start('a.nc', prog(1, 10));
    expect([button('다른 프로그램과 견주기…') !== undefined, button('폴더와 견주기…'), hints().some((t) => t.startsWith('폴더를 고르면'))]).toEqual([true, undefined, false]);
    Object.defineProperty(HTMLInputElement.prototype, 'webkitdirectory', { configurable: true, value: false });
    touch = true;
    const app = await start('a.nc', prog(1, 10));
    expect([app.touch, button('다른 프로그램과 견주기…') !== undefined, button('폴더와 견주기…')]).toEqual([true, true, undefined]);
  });

  it('두 폴더를 골라 견준다: 상대 경로로 짝짓고, 옮긴 것·이름을 바꾼 것·한쪽에만 있는 것을 가른다. 부프로그램은 제 폴더의 것으로 읽는다', async () => {
    const app = await start('lid.nc', prog(3, 30));
    choose('폴더와 견주기…', picked('part v2', { ...NEW, 'sheet.pdf': 'x', 'cad/part.dxf': 'x', 'A/.DS_Store': 'x' }));
    await until(() => status().startsWith('다른 프로그램'));
    // 연 문서는 파일 하나라 경로를 모른다: 이름이 하나뿐인 top/lid.nc와 짝이고 옮겼다고는 하지 않는다
    expect([status(), rowsOf('옮기거나 이름이 바뀐 파일')]).toEqual(['다른 프로그램 1개 · 같은 프로그램 0개 · 짝이 없는 파일 6개', undefined]);
    choose('바꾸기 전 폴더 고르기', picked('part v1', { ...OLD, 'sheet.pdf': 'x' }));
    await until(() => status().includes('옮기거나'));
    expect([status(), rowsOf('여러 프로그램 견주기'), rowsOf('다른 프로그램'), rowsOf('옮기거나 이름이 바뀐 파일'), rowsOf('짝이 없는 파일')]).toEqual([
      '다른 프로그램 2개 · 같은 프로그램 2개 · 옮기거나 이름이 바뀐 파일 2개 · 짝이 없는 파일 2개',
      ['바꾸기 전 파일 7개 · part v1', '바뀐 뒤 파일 7개 · part v2'],
      ['B/main.nc차이 1곳', 'lid.nc → top/lid.nc차이 1곳'],
      ['arm.nc → arm-r2.nc: 이름이 바뀜 — 내용이 같음', 'lid.nc → top/lid.nc: 폴더가 바뀜'],
      ['바꾸기 전에만 gone.nc', '바뀐 뒤에만 fresh.nc'],
    ]);
    expect(hints()).toContain('NC 파일이 아니라 읽지 않은 파일: 바꾸기 전 1개, 바뀐 뒤 2개');
    // 짝의 까닭은 파일 이름과 다른 요소라 통째로 옮겨진다(한 글로 이으면 사전에 없어 한국어가 남는다)
    const why = [...body().querySelectorAll('li > span > span:last-child')].map((e) => e.textContent!).filter((t) => t.includes('바뀜'));
    expect([why, why.filter((t) => !(t in en))]).toEqual([['이름이 바뀜 — 내용이 같음', '폴더가 바뀜'], []]);
    // 두 판의 B/main.nc는 저마다 B 폴더의 부프로그램과(A의 것이 아니라). 589차: 짝이 없는 gone.nc도 읽는다(fresh.nc는 앞의 견주기에서 읽었다)
    expect(fake.state.opened.slice(-7)).toEqual(['arm.nc', 'arm-r2.nc', 'main.nc + o1001.nc', 'main.nc + o1001.nc', 'lid.nc', 'lid.nc', 'gone.nc']);
    // 줄을 누르면 그 짝만 연다
    body().querySelectorAll<HTMLButtonElement>('.warn-item')[0]!.click();
    await until(() => app.doc!.name === 'main.nc' && status() === '차이 1곳');
    expect([app.doc!.name, app.doc!.job!.files, rowsOf('파일')]).toEqual(['main.nc', ['main.nc', 'o1001.nc'], [expect.stringMatching(/^o1001\.nc 빠진 이동/), '경로가 같은 파일 1']]);
    button('다음 다른 프로그램')!.click();
    await until(() => app.doc!.name === 'lid.nc' && status() === '차이 1곳');
    expect([app.doc!.name, app.doc!.job]).toEqual(['lid.nc', null]);
  });

  it('주 프로그램의 이름이 바뀐 작업도 부르는 파일까지 한 줄이고, 눌러 열면 그 프로그램부터 읽는다', async () => {
    const app = await start('x.nc', prog(9, 90));
    const main = prog(11, 100, 'M98 P1001');
    choose('폴더와 견주기…', picked('b', { 'one.nc': main, 'o1001.nc': sub(1001, 8), 'x.nc': prog(9, 90) }));
    await until(() => status().startsWith('다른'));
    choose('바꾸기 전 폴더 고르기', picked('a', { 'zwei.nc': main.replace('O11', 'O12'), 'o1001.nc': sub(1001, 5), 'x.nc': prog(9, 90) }));
    await until(() => status().includes('옮기거나'));
    expect(rowsOf('다른 프로그램')).toEqual(['zwei.nc → one.nc차이 1곳']);
    body().querySelector<HTMLButtonElement>('.warn-item')!.click();
    await until(() => status() === '차이 1곳');
    expect([app.doc!.name, rowsOf('견주기')!.slice(0, 2)]).toEqual(['zwei.nc', ['연 문서 zwei.nc', '견준 파일 one.nc']]);
  });
});

describe('583차 묶음의 한 짝', () => {
  it('바뀐 뒤 이름이 연 작업의 부프로그램 이름과 같아도 연 문서의 파일로 채우지 않는다', async () => {
    const app = await start('x.nc', prog(9, 90));
    const main = prog(11, 100, 'M98 P1001');
    // m.nc가 O1001.nc라는 이름으로 옮겨 가고 부프로그램을 부르지 않는다. 하나만 고른 파일이면 연 작업의 부프로그램으로 보는 이름이다
    choose('폴더와 견주기…', picked('b', { 'P/O1001.nc': sub(1001, 5), 'R/O1001.nc': main.replace('M98 P1001', 'G0 Z6.') }));
    // 프로그램이 하나뿐인 폴더지만 같은 이름이 둘이라 한 작업으로 잇지 않는다
    await until(() => status().startsWith('다른'));
    choose('바꾸기 전 폴더 고르기', picked('a', { 'P/m.nc': main, 'P/O1001.nc': sub(1001, 5) }));
    await until(() => status().includes('옮기거나'));
    expect(rowsOf('옮기거나 이름이 바뀐 파일')).toEqual(['P/m.nc → R/O1001.nc: 이름이 바뀜 — 좌표 줄 100% 같음']);
    const at = [...body().querySelectorAll<HTMLButtonElement>('.warn-item')].find((b) => b.textContent!.startsWith('P/m.nc'))!;
    at.click();
    await until(() => app.doc!.name === 'm.nc' && status().startsWith('차이'));
    expect([rowsOf('견주기')!.slice(0, 2), rowsOf('견주기')!.some((t) => t.startsWith('연 문서의 것으로'))]).toEqual([['연 문서 m.nc', '견준 파일 O1001.nc'], false]);
  });
});

describe('583차 폴더 끌어 놓기', () => {
  it('읽기: 100개씩 주는 목록을 끝까지 읽고, 하위 폴더의 경로를 남기고, NC가 아닌 파일은 세기만, 읽지 못한 것은 이름을 남긴다', async () => {
    const many: Tree = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`p${i}.nc`, 'G0 X1']));
    const side = await droppedFolder([entryOf('jobs', { ...many, deep: { er: { 'O1234': 'G0 X1', 'x.jpg': '', 'locked.nc': '' } }, shut: { 'y.nc': '' }, '.git': { 'z.nc': '' }, '._p1.nc': '', 'Thumbs.db': '' }, 0, ['locked.nc', 'shut'])]);
    expect([side.files.length, side.files[0]!.path, side.files.at(-1)!.path, side.folder, side.other, side.unread]).toEqual([251, 'deep/er/O1234', 'p249.nc', ['jobs'], 1, ['shut', 'deep/er/locked.nc']]);
    // 파일 이름 차례는 수로(p2 다음 p10)
    expect(side.files.slice(1, 13).map((f) => f.path)).toEqual(Array.from({ length: 12 }, (_, i) => `p${i}.nc`));
    // 사진·숨은 파일은 열지도 않는다
    expect(asked).toBe(252);
    // 파일과 함께 놓으면 폴더 이름까지가 경로다
    const both = await droppedFolder([entryOf('v1', { 'a.nc': 'G0 X1', '~$a.nc': '' }, 0), entryOf('b.nc', 'G0 X1', 0)]);
    expect([both.files.map((f) => f.path), both.folder]).toEqual([['b.nc', 'v1/a.nc'], ['v1', 'b.nc']]);
  });

  it('폴더 하나를 놓으면 한 작업으로 열고, 그 폴더째로 다른 폴더와 견준다', async () => {
    const app = await start();
    drop(entryOf('v1', { 'main.nc': prog(1, 10, 'M98 P1001'), 'subs': { 'o1001.nc': sub(1001, 5) }, 'plan.pdf': '' }, 0));
    await until(() => app.doc);
    expect([app.doc!.name, app.doc!.job!.files]).toEqual(['main.nc', ['main.nc', 'o1001.nc']]);
    await until(() => toasts().includes('NC 파일이 아닌 파일 1개는 읽지 않았습니다.'));
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    await until(() => button('폴더와 견주기…'));
    choose('폴더와 견주기…', picked('v2', { 'main.nc': prog(1, 10, 'M98 P1001'), 'subs/o1001.nc': sub(1001, 6), 'extra.nc': prog(8, 80) }));
    await until(() => status().startsWith('다른'));
    expect([status(), rowsOf('여러 프로그램 견주기')]).toEqual(['다른 프로그램 1개 · 같은 프로그램 0개 · 짝이 없는 파일 1개', ['바꾸기 전 파일 2개 · v1', '바뀐 뒤 파일 3개 · v2']]);
    expect(rowsOf('짝이 없는 파일')).toEqual(['바뀐 뒤에만 extra.nc']);
  });

  it('같은 이름이 여러 폴더에 있으면 첫 프로그램 묶음만 열고 그렇다고 한다. 견줄 때는 폴더 전부다', async () => {
    const app = await start();
    drop(entryOf('v1', treeOf(OLD), 0));
    await until(() => app.doc);
    expect([app.doc!.name, app.doc!.job!.files, toasts()]).toEqual(['main.nc', ['main.nc', 'o1001.nc'], expect.arrayContaining(['같은 이름의 파일이 여러 폴더에 있어 A/main.nc만 열었습니다.'])]);
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    await until(() => button('폴더와 견주기…'));
    choose('폴더와 견주기…', picked('v2', NEW));
    await until(() => status().startsWith('다른'));
    expect(status()).toBe('다른 프로그램 2개 · 같은 프로그램 2개 · 옮기거나 이름이 바뀐 파일 2개 · 짝이 없는 파일 2개');
    // 파일을 골라 견줄 때는 연 문서의 파일과만
    window.opencadApp!.setPanelTab('info');
    await until(() => button('다른 프로그램과 견주기…'));
    choose('다른 프로그램과 견주기…', [fileOf('main.nc', OLD['A/main.nc']!), fileOf('lid.nc', prog(3, 30))]);
    await until(() => rowsOf('여러 프로그램 견주기')?.[1] === '바뀐 뒤 파일 2개' && status().startsWith('다른'));
    expect([rowsOf('여러 프로그램 견주기')![0], rowsOf('짝이 없는 파일')]).toEqual(['바꾸기 전 파일 2개', ['바꾸기 전에만 o1001.nc', '바뀐 뒤에만 lid.nc']]);
  });

  it('폴더 둘을 함께 놓으면 바로 견준다: 늦게 고친 쪽이 바뀐 뒤이고, 앞뒤를 바꿀 수 있다', async () => {
    const app = await start();
    // 새 판을 먼저 집었다
    drop(entryOf('v2', treeOf(NEW), 2000), entryOf('v1', treeOf(OLD), 1000));
    await until(() => status().startsWith('다른'));
    expect([app.doc!.name, rowsOf('여러 프로그램 견주기'), rowsOf('짝이 없는 파일')]).toEqual(['main.nc', ['바꾸기 전 파일 7개 · v1', '바뀐 뒤 파일 7개 · v2'], ['바꾸기 전에만 gone.nc', '바뀐 뒤에만 fresh.nc']]);
    asked = 0;
    button('앞뒤 바꾸기')!.click();
    await until(() => status().startsWith('다른'));
    expect([rowsOf('여러 프로그램 견주기'), rowsOf('짝이 없는 파일'), rowsOf('다른 프로그램')]).toEqual([
      ['바꾸기 전 파일 7개 · v2', '바뀐 뒤 파일 7개 · v1'],
      ['바꾸기 전에만 fresh.nc', '바뀐 뒤에만 gone.nc'],
      ['B/main.nc차이 1곳', 'top/lid.nc → lid.nc차이 1곳'],
    ]);
    // 프로그램이 하나씩뿐인 폴더 둘도 묶음으로(문서와 상관없이 고른 것이라)
    drop(entryOf('w1', { 'a.nc': prog(1, 10) }, 1), entryOf('w2', { 'a.nc': prog(1, 12) }, 2));
    await until(() => rowsOf('여러 프로그램 견주기')?.[1] === '바뀐 뒤 파일 1개 · w2' && status().startsWith('다른'));
    expect(status()).toBe('다른 프로그램 1개 · 같은 프로그램 0개');
  });

  it('프로그램과 판이 섞인 폴더 둘: 줄마다 제 갈래로 견주고, 판이 먼저여도 같다', async () => {
    const app = await start();
    const a: Files = { 'door.mpr': panel([50, 50], [300, 200]), 'top.nc': prog(1, 10), 'side.mpr': panel([10, 10], [20, 20], [30, 30]) };
    const b: Files = { 'door.mpr': panel([50, 50], [310, 200]), 'top.nc': prog(1, 12), 'side-new.mpr': panel([10, 10], [20, 20], [30, 30]) };
    drop(entryOf('v1', treeOf(a), 1), entryOf('v2', treeOf(b), 2));
    await until(() => status().startsWith('다른 프로그램'));
    expect([app.doc!.kind, rowsOf('옮기거나 이름이 바뀐 파일')]).toEqual(['mpr', ['side.mpr → side-new.mpr: 이름이 바뀜 — 내용이 같음']]);
    expect([status(), rowsOf('여러 프로그램 견주기') !== undefined, rowsOf('다른 프로그램')]).toEqual(['다른 프로그램 2개 · 같은 프로그램 1개 · 옮기거나 이름이 바뀐 파일 1개', true, ['door.mpr차이 1곳', 'top.nc차이 1곳']]);
    // 눌러 여는 화면은 저마다 판과 프로그램의 견주기다
    body().querySelectorAll<HTMLButtonElement>('.warn-item')[1]!.click();
    await until(() => app.doc!.name === 'top.nc' && status() === '차이 1곳');
    expect([app.doc!.kind, rowsOf('견주기')!.some((t) => t.startsWith('빠진 길'))]).toEqual(['gcode', true]);
    button('다음 다른 프로그램')!.click();
    await until(() => app.doc!.name === 'door.mpr' && status() === '차이 1곳');
    expect([app.doc!.kind, rowsOf('견주기')!.some((t) => t.startsWith('바뀐 가공 1'))]).toEqual(['mpr', true]);
  });

  it('폴더를 읽는 사이에 다른 파일을 열면 놓은 폴더는 버린다. NC 파일이 없는 폴더는 연 문서를 그대로 둔다', async () => {
    const app = await start('a.nc', prog(1, 10));
    drop(entryOf('v1', treeOf(OLD), 0));
    expect(await app.openFiles([fileOf('late.nc', prog(9, 90))])).toBe(true);
    drop(entryOf('none', { 'a.pdf': '', b: {} }, 0));
    await until(() => toasts().includes('고른 폴더에 NC 파일이 없습니다. 다른 파일 1개는 읽지 않았습니다.'));
    drop(entryOf('shut', { 'a.nc': '', in: {} }, 0, ['a.nc', 'in']));
    await until(() => toasts().includes('폴더에서 읽지 못한 것: a.nc, in'));
    // 이름마다 칸이다(쉼표는 앱 글)
    expect([...document.querySelectorAll('.toast')].flatMap((t) => [...t.querySelectorAll('[translate="no"]')].map((e) => e.textContent)).slice(-2)).toEqual(['a.nc', 'in']);
    expect([app.doc!.name, app.doc!.folder, fake.state.opened]).toEqual(['late.nc', undefined, ['late.nc']]);
  });

  it('기기의 메모리가 모자라면 그렇다고 알린다(조각을 받지 못했다고 하지 않는다)', async () => {
    const app = await start();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(app, 'openFiles').mockRejectedValue(new RangeError('Array buffer allocation failed'));
    drop(entryOf('v1', { 'a.nc': prog(1, 10) }, 1));
    await until(() => toasts().length);
    expect([toasts().length, toasts()[0]!.includes('메모리'), app.doc]).toEqual([1, true, null]);
  });

  it('첫 프로그램을 읽지 못하면 다음 프로그램을 열고 견준다', async () => {
    const app = await start();
    drop(entryOf('v1', { 'a.nc': 'O7\n#1=2\nM30', 'b.nc': prog(2, 20) }, 1), entryOf('v2', { 'a.nc': 'O7\n#1=3\nM30', 'b.nc': prog(2, 25) }, 2));
    await until(() => status().startsWith('다른'));
    expect([app.doc!.name, status()]).toEqual(['b.nc', '다른 프로그램 1개 · 같은 프로그램 0개 · 견주지 못한 파일 1개']);
  });
});

describe('584차 짝 고치기', () => {
  const list = (label: string): HTMLSelectElement | null => body().querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
  const options = (label: string): string[] => [...(list(label)?.options ?? [])].map((o) => o.textContent!);
  const pick = (label: string, name: string): void => {
    list(label)!.value = [...list(label)!.options].find((o) => o.textContent === name)!.value;
  };
  const press = (label: string): void => {
    button(label)!.focus();
    button(label)!.click();
  };
  /** 저장하는 CSV의 줄(머리 뺌) */
  async function csv(): Promise<string[]> {
    let got: Blob | null = null;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => ((got = b), 'blob:x'), revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    button('결과 CSV로 저장')!.click();
    await until(() => got);
    const text = await new Promise<string>((ok) => {
      const r = new FileReader();
      r.onload = () => ok(r.result as string);
      r.readAsText(got!);
    });
    return text.replaceAll('"', '').trim().split('\r\n').slice(1);
  }
  const BASE = '다른 프로그램 2개 · 같은 프로그램 2개 · 옮기거나 이름이 바뀐 파일 2개 · 짝이 없는 파일 2개';
  const JOINED = '다른 프로그램 3개 · 같은 프로그램 2개 · 옮기거나 이름이 바뀐 파일 3개';
  const CUT = '다른 프로그램 3개 · 같은 프로그램 1개 · 옮기거나 이름이 바뀐 파일 2개 · 짝이 없는 파일 2개';

  it('짝이 없는 둘을 잇고 짐작한 짝을 끊는다: 바뀐 줄만 다시 읽고, 다시 고르기·앞뒤 바꾸기·CSV·하나씩 보기를 지나도 남는다', async () => {
    const app = await start();
    drop(entryOf('v1', treeOf(OLD), 1000), entryOf('v2', treeOf(NEW), 2000));
    await until(() => status() === BASE);
    expect([options('바꾸기 전 파일'), options('바뀐 뒤 파일'), options('지은 짝')!.slice(0, 3), options('지은 짝')!.length, button('고친 짝 모두 되돌리기')]).toEqual([['gone.nc'], ['fresh.nc'], ['arm.nc → arm-r2.nc', 'lid.nc → top/lid.nc', 'A/main.nc'], 6, undefined]);
    // 이름은 번역하지 않고, 칸마다 보이는 이름표가 있다
    expect([...body().querySelectorAll('select')].filter((s) => !['담을 짝', '작업 시트'].includes(s.getAttribute('aria-label')!)).every((s) => s.closest('label')!.textContent!.startsWith(s.getAttribute('aria-label')!) && [...s.options].every((o) => o.translate === false || o.getAttribute('translate') === 'no'))).toBe(true);
    fake.state.opened = [];
    press('짝으로 잇기');
    await until(() => status() === JOINED);
    expect([fake.state.opened, rowsOf('옮기거나 이름이 바뀐 파일')!.includes('gone.nc → fresh.nc: 직접 이은 짝'), rowsOf('짝이 없는 파일'), list('바꾸기 전 파일')]).toEqual([['gone.nc', 'fresh.nc'], true, undefined, null]);
    // 이을 것이 남지 않아 버튼이 사라지면 초점은 탭으로(문서로 빠지지 않는다)
    expect(document.activeElement!.getAttribute('role')).toBe('tab');
    fake.state.opened = [];
    pick('지은 짝', 'arm.nc → arm-r2.nc');
    press('짝 끊기');
    await until(() => status() === CUT);
    // 589차: 끊은 두 파일은 다른 파일로 옮긴 가공이 있는지 보려고 읽는다
    expect([fake.state.opened, rowsOf('짝이 없는 파일'), document.activeElement!.textContent]).toEqual([['arm.nc', 'arm-r2.nc'], ['바꾸기 전에만 arm.nc', '바뀐 뒤에만 arm-r2.nc'], '짝 끊기']);
    expect((await csv()).map((l) => l.replace(/^\uFEFF/, '').split(/[;,]/).slice(0, 3).join('|')).sort()).toEqual(['A/main.nc||같음', 'B/main.nc||다름', 'arm-r2.nc||바뀐 뒤에만', 'arm.nc||바꾸기 전에만', 'gone.nc|fresh.nc|다름', 'lid.nc|top/lid.nc|다름',
      // 586차: 고친 짝(차례는 이은 것, 끊은 것)
      'gone.nc|fresh.nc|직접 이은 짝', 'arm.nc|arm-r2.nc|직접 끊은 짝'].sort());
    // 앞뒤를 바꾸면 고친 짝도 뒤집힌다
    button('앞뒤 바꾸기')!.click();
    await until(() => status() === CUT);
    expect([rowsOf('짝이 없는 파일'), rowsOf('옮기거나 이름이 바뀐 파일')]).toEqual([['바꾸기 전에만 arm-r2.nc', '바뀐 뒤에만 arm.nc'], ['fresh.nc → gone.nc: 직접 이은 짝', 'top/lid.nc → lid.nc: 폴더가 바뀜']]);
    button('앞뒤 바꾸기')!.click();
    await until(() => status() === CUT && rowsOf('짝이 없는 파일')![0] === '바꾸기 전에만 arm.nc');
    // 한쪽을 다시 골라도: 그 파일이 없는 폴더면 쉬고, 다시 있으면 돌아온다
    // 589차: 한꺼번에 담으려고 고른 짝도 경로로 맞춰 남기고, 파일이 없어진 짝만 푼다
    pick('담을 짝', '고른 짝');
    list('담을 짝')!.dispatchEvent(new Event('change', { bubbles: true }));
    const ticks = (): HTMLElement[] => [...body().querySelectorAll<HTMLElement>('.group-item')].filter((e) => e.querySelector('input')!.checked);
    for (const n of ['lid.nc', 'gone.nc']) [...body().querySelectorAll('.group-item')].find((e) => e.textContent!.startsWith(n))!.querySelector('input')!.click();
    expect(ticks().length).toBe(2);
    const { 'fresh.nc': _f, ...less } = NEW;
    choose('바뀐 뒤 폴더 고르기', picked('v3', less));
    await until(() => status().startsWith('다른') && rowsOf('여러 프로그램 견주기')![1]!.endsWith('v3'));
    expect(rowsOf('짝이 없는 파일')).toEqual(['바꾸기 전에만 arm.nc, gone.nc', '바뀐 뒤에만 arm-r2.nc']);
    expect([ticks().map((e) => e.querySelector('.name > span')!.textContent), $('#cmp-batch')!.textContent!.split(' · ').slice(0, 2)]).toEqual([['lid.nc → top/lid.nc'], ['담을 짝 1개', '짝이 달라져 고른 것에서 뺀 짝 1개']]);
    choose('바뀐 뒤 폴더 고르기', picked('v4', NEW));
    await until(() => status() === CUT);
    // 이은 짝도 눌러 열고, 목록으로 돌아와도 그대로다
    [...body().querySelectorAll<HTMLButtonElement>('.warn-item')].find((b) => b.textContent!.startsWith('gone.nc'))!.click();
    await until(() => app.doc!.name === 'gone.nc' && status().startsWith('차이'));
    button('목록으로')?.click();
    [...body().querySelectorAll('button')].find((b) => b.textContent!.endsWith('목록으로'))?.click();
    await until(() => status() === CUT);
    // 끊은 짝을 다시 이으면 직접 이은 것이 아니라 처음 짐작한 짝이다
    pick('바꾸기 전 파일', 'arm.nc');
    press('짝으로 잇기');
    await until(() => status() === JOINED);
    expect(rowsOf('옮기거나 이름이 바뀐 파일')![0]).toBe('arm.nc → arm-r2.nc: 이름이 바뀜 — 내용이 같음');
    fake.state.opened = [];
    press('고친 짝 모두 되돌리기');
    await until(() => status() === BASE);
    expect([fake.state.opened, button('고친 짝 모두 되돌리기'), rowsOf('짝이 없는 파일')]).toEqual([['gone.nc', 'fresh.nc'], undefined, ['바꾸기 전에만 gone.nc', '바뀐 뒤에만 fresh.nc']]);
  });

  // 598차: 이름과 내용이 어긋나 짓지 않은 짝. P1의 2차와 P2의 1차·2차를 다시 짰고, P9는 P2의 1차를 베낀 새 부품이다
  const REV_A: Files = { 'P1_RevA/OP10.nc': prog(1, 10), 'P1_RevA/OP20.nc': prog(2, 20), 'P2_RevA/OP10.nc': prog(3, 30), 'P2_RevA/OP20.nc': prog(4, 40) };
  const REV_B: Files = { 'Weeke/P1_RevB/OP10.nc': prog(1, 10), 'Weeke/P1_RevB/OP20.nc': prog(12, 220), 'Weeke/P2_RevB/OP10.nc': prog(13, 230), 'Weeke/P2_RevB/OP20.nc': prog(14, 240), 'Weeke/P9/OP10.nc': prog(3, 30) };
  const UNSURE = '정하지 못한 짝';
  const row = (start: string): HTMLButtonElement => [...body().querySelectorAll<HTMLButtonElement>('.warn-item')].find((b) => b.title.includes('짝 고치기') && b.textContent!.startsWith(start))!;
  const picks = (): string[] => ['바꾸기 전 파일', '바뀐 뒤 파일'].map((l) => list(l)?.selectedOptions[0]?.textContent ?? '');

  it('598차 정하지 못한 짝: 까닭을 적고, 누르면 「짝 고치기」에 두 파일을 골라 둔다. 이은 짝은 폴더를 다시 골라도 남고, CSV에도 까닭이 있다', async () => {
    await start();
    drop(entryOf('v1', treeOf(REV_A), 1000), entryOf('v2', treeOf(REV_B), 2000));
    await until(() => status().includes(UNSURE));
    const first = '다른 프로그램 0개 · 같은 프로그램 1개 · 옮기거나 이름이 바뀐 파일 1개 · 짝이 없는 파일 7개 · 정하지 못한 짝 3개 · 다른 파일로 옮긴 가공 1곳';
    expect([status(), rowsOf(UNSURE)]).toEqual([
      first,
      [
        'P1_RevA/OP20.nc → Weeke/P1_RevB/OP20.nc이름은 맞지만 같은 좌표 줄이 거의 없음',
        'P2_RevA/OP10.nc → ?이름은 Weeke/P2_RevB/OP10.nc에 맞지만 내용은 Weeke/P9/OP10.nc에 더 가까움 · 내용이 같음',
        'P2_RevA/OP20.nc → Weeke/P2_RevB/OP20.nc이름은 맞지만 같은 좌표 줄이 거의 없음',
      ],
    ]);
    // 짝이 없는 파일의 묶음에는 까닭을 겹쳐 적지 않는다(옮겨 간 이동의 수만)
    expect(rowsOf('짝이 없는 파일')!.map((t) => t.replace(/\s+/g, ' '))).toEqual([
      '바꾸기 전에만 P1_RevA/OP20.nc, P2_RevA/OP10.nc, P2_RevA/OP20.nc',
      'P2_RevA/OP10.nc 다른 파일로 옮겨 간 이동 4, 빠진 이동 0',
      '바뀐 뒤에만 Weeke/P1_RevB/OP20.nc, Weeke/P2_RevB/OP10.nc, Weeke/P2_RevB/OP20.nc, Weeke/P9/OP10.nc',
      'Weeke/P9/OP10.nc 다른 파일에서 옮겨 온 이동 4, 더해진 이동 0',
    ]);
    // 결과 CSV의 짝이 없는 파일 줄에는 파일마다
    expect((await csv()).filter((l) => l.includes('에만'))).toEqual([
      'P1_RevA/OP20.nc,,바꾸기 전에만,,Weeke/P1_RevB/OP20.nc — 이름은 맞지만 같은 좌표 줄이 거의 없음,',
      'P2_RevA/OP10.nc,,바꾸기 전에만,,이름은 Weeke/P2_RevB/OP10.nc에 맞지만 내용은 Weeke/P9/OP10.nc에 더 가까움 · 내용이 같음 · 다른 파일로 옮겨 간 이동 4, 빠진 이동 0,',
      'P2_RevA/OP20.nc,,바꾸기 전에만,,Weeke/P2_RevB/OP20.nc — 이름은 맞지만 같은 좌표 줄이 거의 없음,',
      'Weeke/P1_RevB/OP20.nc,,바뀐 뒤에만,,P1_RevA/OP20.nc — 이름은 맞지만 같은 좌표 줄이 거의 없음,',
      'Weeke/P2_RevB/OP10.nc,,바뀐 뒤에만,,P2_RevA/OP10.nc — 이름은 맞지만 같은 좌표 줄이 거의 없음,',
      'Weeke/P2_RevB/OP20.nc,,바뀐 뒤에만,,P2_RevA/OP20.nc — 이름은 맞지만 같은 좌표 줄이 거의 없음,',
      'Weeke/P9/OP10.nc,,바뀐 뒤에만,,P2_RevA/OP10.nc — 내용은 같지만 이름이 다른 부품임 · 다른 파일에서 옮겨 온 이동 4, 더해진 이동 0,',
    ]);
    // 누르면 골라 두고 「짝으로 잇기」에 초점이 간다. 차례에 더해 둔 파일은 되돌린다
    pick('바꾸기 전 파일', 'P2_RevA/OP20.nc');
    button('차례에 더하기')!.click();
    row('P2_RevA/OP20.nc').click();
    expect([picks(), document.activeElement!.textContent, shown, options('바꾸기 전 파일').length]).toEqual([['P2_RevA/OP20.nc', 'Weeke/P2_RevB/OP20.nc'], '짝으로 잇기', ['짝으로 잇기'], 3]);
    fake.state.opened = [];
    button('짝으로 잇기')!.click();
    await until(() => status().includes('짝이 없는 파일 5개'));
    expect([rowsOf('옮기거나 이름이 바뀐 파일')!.at(-1), rowsOf(UNSURE)!.length, rowsOf(UNSURE)!.some((t) => t.startsWith('P2_RevA/OP20.nc'))]).toEqual(['P2_RevA/OP20.nc → Weeke/P2_RevB/OP20.nc: 직접 이은 짝', 2, false]);
    // 다른 부품을 더해 다시 골라도 이은 짝은 그대로고, 까닭은 새로 짝지은 것으로 적는다
    choose('바뀐 뒤 폴더 고르기', picked('v3', { ...REV_B, 'Weeke/P3_RevB/OP10.nc': prog(20, 330) }));
    await until(() => status().includes('짝이 없는 파일 6개'));
    expect([rowsOf('옮기거나 이름이 바뀐 파일')!.at(-1), rowsOf(UNSURE)!.length]).toEqual(['P2_RevA/OP20.nc → Weeke/P2_RevB/OP20.nc: 직접 이은 짝', 2]);
    // 끊으면 그 짝의 까닭도 다시 적지 않는다(아니라고 한 짝이다)
    pick('지은 짝', 'P2_RevA/OP20.nc → Weeke/P2_RevB/OP20.nc');
    press('짝 끊기');
    await until(() => status().includes('짝이 없는 파일 8개'));
    expect(rowsOf(UNSURE)!.some((t) => t.startsWith('P2_RevA/OP20.nc'))).toBe(false);
    press('고친 짝 모두 되돌리기');
    await until(() => status().includes('정하지 못한 짝 3개'));
  });

  it('598차 이름이 맞는 쌍 모두 잇기: 견주는 사이에 겹쳐 누르거나 줄을 눌러도 한 번씩만 잇고, 다른 폴더를 고르면 옛 목록이 남지 않는다', async () => {
    await start();
    drop(entryOf('v1', treeOf(REV_A), 1000), entryOf('v2', treeOf({ ...REV_B, 'Weeke/P9/OP10.nc': prog(9, 90) }), 2000));
    await until(() => status().includes(UNSURE));
    const all = button('이름이 맞는 3쌍 모두 잇기')!;
    let go = (): void => {};
    fake.state.hold = new Promise((ok) => (go = ok));
    all.click();
    all.click();
    row('P1_RevA/OP20.nc').click();
    expect(status()).toMatch(/^견주는 중/);
    go();
    fake.state.hold = null;
    await until(() => status().startsWith('다른 프로그램 3개'));
    expect([status(), rowsOf(UNSURE), button('이름이 맞는 3쌍 모두 잇기'), rowsOf('옮기거나 이름이 바뀐 파일')]).toEqual([
      '다른 프로그램 3개 · 같은 프로그램 1개 · 옮기거나 이름이 바뀐 파일 4개 · 짝이 없는 파일 1개',
      undefined,
      undefined,
      ['P1_RevA/OP10.nc → Weeke/P1_RevB/OP10.nc: 폴더가 바뀜 — 내용이 같음', ...['P1_RevA/OP20.nc → Weeke/P1_RevB/OP20.nc', 'P2_RevA/OP10.nc → Weeke/P2_RevB/OP10.nc', 'P2_RevA/OP20.nc → Weeke/P2_RevB/OP20.nc'].map((t) => `${t}: 직접 이은 짝`)],
    ]);
    expect((await csv()).filter((l) => l.includes('직접 이은 짝')).length).toBe(3);
    // 다시 고르는 동안과 그 뒤: 옛 폴더의 까닭이 남지 않는다
    press('고친 짝 모두 되돌리기');
    await until(() => status().includes(UNSURE));
    fake.state.hold = new Promise((ok) => (go = ok));
    choose('바뀐 뒤 폴더 고르기', picked('v4', REV_A));
    expect(rowsOf(UNSURE)).toBeUndefined();
    go();
    fake.state.hold = null;
    await until(() => status() === '다른 프로그램 0개 · 같은 프로그램 4개');
    expect(rowsOf(UNSURE)).toBeUndefined();
  });

  /**
   * 모두 잇기를 누르고 다시 견주는 동안 바뀔 수 있는 것. 앞 결과의 버튼이 그대로 남아 있으므로, 기다리는 동안 누른 것과 다 끝난 뒤 누른 것의 끝이 같아야 한다
   * | 바뀌는 것 | 하는 일 |
   * |---|---|
   * | 견주는 폴더 | 바뀐 뒤 폴더를 다시 고름 · 앞뒤 바꾸기 |
   * | 사람이 고친 짝 | 지은 짝을 끊음 · 다른 까닭의 줄을 눌러 이음 · 고친 짝 모두 되돌리기 |
   * | 언어 | 화면을 다시 그림(languagechange) |
   */
  it('598차 다시 견주는 동안 폴더·고친 짝·언어를 바꿔도 다 끝난 뒤 바꾼 것과 같다', async () => {
    const acts: [string, () => void][] = [
      ['폴더', () => choose('바뀐 뒤 폴더 고르기', picked('v5', { ...REV_B, 'Weeke/P2_RevB/OP20.nc': prog(4, 40), 'Weeke/P4/OP10.nc': prog(21, 350) }))],
      ['앞뒤', () => button('앞뒤 바꾸기')!.click()],
      ['끊기', () => (pick('지은 짝', 'P1_RevA/OP10.nc → Weeke/P1_RevB/OP10.nc'), press('짝 끊기'))],
      ['줄', () => (row('P2_RevA/OP10.nc').click(), press('짝으로 잇기'))],
      ['되돌리기', () => press('고친 짝 모두 되돌리기')],
      ['언어', () => window.dispatchEvent(new Event('languagechange'))],
    ];
    const ends: Record<string, unknown[]> = {};
    for (const [name, act] of acts)
      for (const wait of [false, true]) {
        await start();
        drop(entryOf('v1', treeOf(REV_A), 1000), entryOf('v2', treeOf(REV_B), 2000));
        await until(() => status().includes('정하지 못한 짝 3개'));
        // 되돌릴 것이 있게 하나를 먼저 잇는다
        row('P2_RevA/OP20.nc').click();
        press('짝으로 잇기');
        await until(() => status().includes('정하지 못한 짝 2개'));
        let go = (): void => {};
        if (wait) fake.state.hold = new Promise((ok) => (go = ok));
        row('P1_RevA/OP20.nc').click();
        press('짝으로 잇기');
        if (wait) expect(status()).toMatch(/^견주는 중/);
        else await until(() => status().includes('정하지 못한 짝 1개'));
        act();
        go();
        fake.state.hold = null;
        await until(() => body().querySelector('#cmp-batch') && /^다른 프로그램/.test(status()) && (name !== '폴더' || rowsOf('여러 프로그램 견주기')![1]!.endsWith('v5')) && (name !== '앞뒤' || rowsOf('여러 프로그램 견주기')![0]!.endsWith('v2')));
        (ends[name] ??= []).push([status(), rowsOf(UNSURE), rowsOf('옮기거나 이름이 바뀐 파일'), rowsOf('짝이 없는 파일')]);
      }
    expect(Object.fromEntries(Object.entries(ends).map(([k, [, late]]) => [k, late]))).toEqual(Object.fromEntries(Object.entries(ends).map(([k, [plain]]) => [k, plain])));
    // 저마다 다른 끝이다(누른 것이 듣지 않은 것이 아니다)
    expect(new Set(Object.values(ends).map(([plain]) => JSON.stringify(plain))).size).toBe(acts.length);
  });

  it('부프로그램의 짝을 끊으면 그것을 부르는 줄도 다시 견준다', async () => {
    await start();
    const [a, b] = [{ 'm.nc': prog(1, 10, 'M98 P1001'), 'o1001.nc': sub(1001, 5), 'x.nc': prog(2, 20) }, { 'm.nc': prog(1, 10, 'M98 P1001'), 'o1001.nc': sub(1001, 5), 'x.nc': prog(2, 20) }];
    drop(entryOf('v1', treeOf(a), 1), entryOf('v2', treeOf(b), 2));
    await until(() => status() === '다른 프로그램 0개 · 같은 프로그램 2개');
    // 글이 모두 같아 하나도 읽지 않았다(연 문서만)
    expect(fake.state.opened).toEqual(['m.nc + o1001.nc']);
    pick('지은 짝', 'o1001.nc');
    press('짝 끊기');
    await until(() => status().includes('짝이 없는 파일 2개'));
    // 짝이 아니라고 했으니 글로 넘기지 않고 읽어 견준다(부르는 결과는 같다)
    expect([status(), fake.state.opened.slice(1)]).toEqual(['다른 프로그램 0개 · 같은 프로그램 2개 · 짝이 없는 파일 2개', ['m.nc + o1001.nc', 'm.nc + o1001.nc']]);
  });
});

describe('585차 나눈 프로그램과 합친 프로그램', () => {
  const HEAD = ['G21 G90 G17', 'T1 M6', 'S900 M3', 'G54 G0 X0 Y0', 'G43 H1 Z50.'];
  const cut = (y: number): string[] => ['G0 Z2.', `X1. Y${y}.`, 'G1 Z-2. F100', `X40. Y${y + 1}.`, `X42. Y${y + 6}.`, `X3. Y${y + 7}.`, 'G0 Z50.'];
  const nc = (o: number, ...l: string[]): string => ['%', `O${o}`, ...HEAD, ...l, 'G91 G28 Z0', 'M30', '%', ''].join('\n');
  const PARTS: Files = { 'OP10.nc': nc(10, ...cut(10)), 'OP20.nc': nc(20, ...cut(30)), 'OP30.nc': nc(30, ...cut(50)) };
  const ALL = 'OP10.nc + OP20.nc + OP30.nc';
  // 이은 짝을 열 때 앱이 새로 만드는 File: jsdom에는 읽는 함수가 없다
  const had = Object.getOwnPropertyDescriptor(File.prototype, 'arrayBuffer');
  beforeEach(() => {
    Object.defineProperty(File.prototype, 'arrayBuffer', {
      configurable: true,
      value(this: File) {
        return new Promise((ok) => {
          const f = new FileReader();
          f.onload = () => ok(f.result);
          f.readAsArrayBuffer(this);
        });
      },
    });
  });
  afterEach(() => {
    if (had) Object.defineProperty(File.prototype, 'arrayBuffer', had);
    else delete (File.prototype as Partial<File>).arrayBuffer;
  });
  const merged = (...ys: number[]): string => nc(1, ...ys.flatMap(cut));
  const list = (label: string): HTMLSelectElement | null => body().querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
  const options = (label: string): string[] => [...(list(label)?.options ?? [])].map((o) => o.textContent!);
  const order = (): string[] => [...body().querySelectorAll('ol li .msg')].map((e) => e.textContent!);
  const press = (label: string): void => {
    button(label)!.focus();
    button(label)!.click();
  };
  const open2 = async (a: Files, b: Files): Promise<NcViewerApp> => {
    const app = await start();
    drop(entryOf('v1', treeOf(a), 1000), entryOf('v2', treeOf(b), 2000));
    await until(() => status().startsWith('다른'));
    return app;
  };

  it('합치다 빠뜨린 가공을 저절로 찾는다: 한 줄로 적고, 눌러 열면 공정마다의 차이와 세지 않은 이은 자리가 있다', async () => {
    const app = await open2({ ...PARTS, 'same.nc': prog(1, 90) }, { 'ALL.nc': merged(10, 30, 50), 'same.nc': prog(1, 90) });
    expect([status(), rowsOf('차례로 이어 견준 프로그램'), rowsOf('짝이 없는 파일')]).toEqual(['다른 프로그램 0개 · 같은 프로그램 2개', [`${ALL} → ALL.nc같음 · 세지 않은 이은 자리 2곳`], undefined]);
    // 공정 하나가 통째로 없으면 나머지를 잇고, 그 프로그램은 짝이 없는 파일로 남는다
    choose('바뀐 뒤 폴더 고르기', picked('v3', { 'ALL.nc': merged(10, 50), 'same.nc': prog(1, 90) }));
    await until(() => status() === '다른 프로그램 0개 · 같은 프로그램 2개 · 짝이 없는 파일 1개');
    expect([rowsOf('차례로 이어 견준 프로그램'), rowsOf('짝이 없는 파일')]).toEqual([['OP10.nc + OP30.nc → ALL.nc같음 · 세지 않은 이은 자리 1곳'], ['바꾸기 전에만 OP20.nc']]);
    choose('바뀐 뒤 폴더 고르기', picked('v4', { 'ALL.nc': merged(10, 30, 50).replace('X42. Y36.\n', '').replace('G54', 'G55'), 'same.nc': prog(1, 90) }));
    await until(() => status() === '다른 프로그램 1개 · 같은 프로그램 1개');
    expect([rowsOf('차례로 이어 견준 프로그램')!.length, rowsOf('다른 프로그램')]).toEqual([1, undefined]);
    [...body().querySelectorAll<HTMLButtonElement>('.warn-item')].find((b) => b.textContent!.startsWith(ALL))!.click();
    await until(() => app.doc!.name === ALL && status().startsWith('차이'));
    const files = rowsOf('파일')!;
    expect([files.length, /^OP10\.nc 값만 바뀐 이동 \d+$/.test(files[0]!), /^OP20\.nc 빠진 이동 \d+/.test(files[1]!), files[3]!.startsWith('ALL.nc 더해진 이동')]).toEqual([4, true, true, true]);
    expect([rowsOf('값만 바뀐 이동'), body().textContent!.includes('G54 → G55'), hints().some((t) => t.startsWith('나눈 프로그램은 앞 프로그램이 끝난 자리와'))]).toEqual([undefined, true, true]);
    // 문서는 이은 것으로 읽힌다: 파일마다의 차례, 줄 이름은 저마다의 글의 줄
    expect(app.doc!.job).toMatchObject({ files: ['OP10.nc', 'OP20.nc', 'OP30.nc'], chain: [0, 1, 2] });
    window.opencadApp!.setPanelTab('info');
    const job = [...body().querySelectorAll('.job-files li')].map((e) => [...e.querySelectorAll('span')].map((x) => x.textContent).join(' '));
    expect([job, list('주 프로그램'), button('파일 더하기')]).toEqual([['1번째 프로그램 OP10.nc', '2번째 프로그램 OP20.nc', '3번째 프로그램 OP30.nc'], null, undefined]);
    expect(await app.addFiles([fileOf('x.nc', prog(5, 5))])).toBe(false);
    expect([app.doc!.name, app.doc!.job!.files.length]).toEqual([ALL, 3]);
  });

  it('직접 잇기: 차례에 더하고 빼며 고르고, 다시 고르기·앞뒤 바꾸기·끊기에도 남는다', async () => {
    // 줄이 서로 달라 저절로는 잇지 않는다
    const far = nc(1, ...[100, 200, 300].flatMap(cut));
    await open2(PARTS, { 'ALL.nc': far });
    expect([rowsOf('차례로 이어 견준 프로그램'), rowsOf('짝이 없는 파일')]).toEqual([undefined, ['바꾸기 전에만 OP10.nc, OP20.nc, OP30.nc', '바뀐 뒤에만 ALL.nc']]);
    const joins = (): HTMLButtonElement[] => [...body().querySelectorAll('button')].filter((b) => b.textContent === '차례에 더하기');
    // 여럿인 쪽에만 있다
    expect(joins()).toHaveLength(1);
    list('바꾸기 전 파일')!.selectedIndex = 1;
    joins()[0]!.click();
    joins()[0]!.click();
    joins()[0]!.click();
    expect([order(), options('바꾸기 전 파일'), joins()[0]!.disabled, document.activeElement!.getAttribute('aria-label')]).toEqual([['OP20.nc', 'OP30.nc', 'OP10.nc'], [], true, '1번째 빼기']);
    // 앞의 둘을 빼고 차례대로 다시. 초점은 다음 빼기로
    const drops = (): HTMLButtonElement[] => [...body().querySelectorAll<HTMLButtonElement>('ol button')];
    drops()[0]!.click();
    expect(document.activeElement).toBe(drops()[0]);
    drops()[0]!.click();
    joins()[0]!.click();
    joins()[0]!.click();
    expect(order()).toEqual(['OP10.nc', 'OP20.nc', 'OP30.nc']);
    // 다른 탭에 다녀와도 고르던 차례가 남는다
    window.opencadApp!.setPanelTab('info');
    window.opencadApp!.setPanelTab('cmp');
    expect(order()).toHaveLength(3);
    press('짝으로 잇기');
    await until(() => status() === '다른 프로그램 1개 · 같은 프로그램 0개');
    expect([rowsOf('짝이 없는 파일'), options('지은 짝')]).toEqual([undefined, [`${ALL} → ALL.nc`]]);
    button('앞뒤 바꾸기')!.click();
    await until(() => rowsOf('차례로 이어 견준 프로그램')?.[0]?.startsWith('ALL.nc → OP10'));
    button('앞뒤 바꾸기')!.click();
    await until(() => rowsOf('차례로 이어 견준 프로그램')?.[0]?.startsWith('OP10.nc +'));
    choose('바뀐 뒤 폴더 고르기', picked('v3', { 'ALL.nc': merged(10, 30, 50) }));
    await until(() => status() === '다른 프로그램 0개 · 같은 프로그램 1개');
    press('짝 끊기');
    await until(() => status().includes('짝이 없는 파일 4개'));
    press('고친 짝 모두 되돌리기');
    await until(() => status() === '다른 프로그램 0개 · 같은 프로그램 1개');
  });

  it('586차 다르게 나눈 것끼리: 저절로 이어 한 줄로 적고, 열면 양쪽 모두 파일마다의 차이가 있다', async () => {
    const [x, y] = [[[10, 30], [50, 70]], [[10], [30, 50], [70]]].map((l) => Object.fromEntries(l.map((ys, k): [string, string] => [`OP${(k + 1) * 10}.nc`, nc((k + 1) * 10, ...ys.flatMap(cut))])));
    const app = await open2({ ...x, 'same.nc': prog(1, 90) }, { ...y, 'same.nc': prog(1, 90) });
    const [one, two] = ['OP10.nc + OP20.nc', 'OP10.nc + OP20.nc + OP30.nc'];
    expect([status(), rowsOf('차례로 이어 견준 프로그램'), rowsOf('짝이 없는 파일'), rowsOf('옮기거나 이름이 바뀐 파일')]).toEqual(['다른 프로그램 0개 · 같은 프로그램 2개', [`${one} → ${two}같음 · 세지 않은 이은 자리 3곳`], undefined, undefined]);
    // 셋째 공정에서 한 줄이 빠졌다
    choose('바뀐 뒤 폴더 고르기', picked('v3', { ...y, 'OP30.nc': y!['OP30.nc']!.replace('X42. Y76.\n', ''), 'same.nc': prog(1, 90) }));
    await until(() => status() === '다른 프로그램 1개 · 같은 프로그램 1개');
    [...body().querySelectorAll<HTMLButtonElement>('.warn-item')].find((b) => b.textContent!.startsWith(one))!.click();
    await until(() => app.doc!.name === one && status().startsWith('차이'));
    const files = rowsOf('파일')!;
    expect(files.map((t) => t.replace(/ \d+/g, ' n'))).toEqual(['연 문서 · OP10.nc 경로가 같음', expect.stringMatching(/^연 문서 · OP20\.nc 빠진 이동 n/), '견준 파일 · OP10.nc 경로가 같음', '견준 파일 · OP20.nc 경로가 같음', expect.stringMatching(/^견준 파일 · OP30\.nc 더해진 이동 n/)]);
  });

  it('586차 직접 잇기와 되살리기: 양쪽을 저마다 차례로 골라 잇고, 저장한 표로 다음에 다시 얹는다', async () => {
    const [a, b] = [{ ...PARTS, 'x.nc': prog(1, 90) }, { 'B1.nc': nc(1, ...cut(100)), 'B2.nc': nc(2, ...cut(200)), 'x.nc': prog(1, 90) }];
    const joins = (): HTMLButtonElement[] => [...body().querySelectorAll('button')].filter((t) => t.textContent === '차례에 더하기');
    const CSV = '저장한 CSV에서 고친 짝 불러오기';
    const JOINED = '다른 프로그램 1개 · 같은 프로그램 1개';
    const CHAIN = `${ALL} → B1.nc + B2.nc`;
    const table = async (): Promise<string> => {
      let got: Blob | null = null;
      vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (t: Blob) => ((got = t), 'blob:x'), revokeObjectURL: () => {} }));
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      button('결과 CSV로 저장')!.click();
      await until(() => got);
      return new TextDecoder().decode(await new File([got!], 'r.csv').arrayBuffer());
    };
    await open2(a, b);
    expect([status(), joins().length]).toEqual(['다른 프로그램 0개 · 같은 프로그램 1개 · 짝이 없는 파일 5개', 2]);
    for (const [k, n] of [[0, 3], [1, 2]] as const) for (let i = 0; i < n; i++) joins()[k]!.click();
    expect(order()).toEqual(['OP10.nc', 'OP20.nc', 'OP30.nc', 'B1.nc', 'B2.nc']);
    press('짝으로 잇기');
    await until(() => status() === JOINED);
    expect(rowsOf('차례로 이어 견준 프로그램')![0]).toMatch(`${CHAIN}차이`);
    const text = await table();
    expect(text.split('\r\n').at(-2)).toBe('"OP10.nc + OP20.nc + OP30.nc","B1.nc + B2.nc","직접 이은 짝",,,');
    vi.restoreAllMocks();

    // 다음 날: 폴더 둘을 다시 열고 그 표를 고른다. 기기에 남은 것은 없다
    await open2(a, b);
    expect([status().endsWith('짝이 없는 파일 5개'), localStorage.length ? Object.keys(localStorage).filter((k) => /cmp|compare|fix|mend/.test(k)) : []]).toEqual([true, []]);
    choose(CSV, [fileOf('r.csv', text)]);
    await until(() => status() === JOINED);
    expect([rowsOf('차례로 이어 견준 프로그램')![0]!.startsWith(CHAIN), document.querySelector('.toasts')!.textContent]).toEqual([true, expect.stringContaining('되살린 짝 1개')]);
    // 한 파일이 없어졌으면 얹지 않고 몇 개인지와 이름을 말한다. 다시 견주지 않는다
    const { 'B2.nc': _b, ...less } = b;
    await open2(a, less);
    fake.state.opened = [];
    choose(CSV, [fileOf('r.csv', text)]);
    await until(() => body().textContent!.includes('얹지 않은 고친 짝'));
    expect([document.querySelector('.toasts')!.textContent, rowsOf('짝 고치기')!.at(-1), status(), fake.state.opened]).toEqual([expect.stringContaining('파일이 없거나 이름이 바뀌어 얹지 않은 짝 1개'), `얹지 않은 고친 짝 ${CHAIN}`, '다른 프로그램 0개 · 같은 프로그램 1개 · 짝이 없는 파일 4개', []]);
    // 고친 짝이 없는 표
    choose(CSV, [fileOf('n.csv', '이름,상태\r\n')]);
    await until(() => document.querySelector('.toasts')!.textContent!.includes('고친 짝이 적혀 있지 않은 파일입니다.'));
  });

  it('독립한 프로그램 여럿을 함께 연 작업에 합친 파일 하나를 고르면 이어서 견주고, 합친 것이 아니면 전처럼 그 파일과 견준다', async () => {
    for (const [text, joined] of [[merged(10, 30, 50), true], [prog(7, 77), false]] as const) {
      const app = await start();
      await app.openFiles(Object.entries(PARTS).map(([n, t]) => fileOf(n, t)));
      app.togglePanel(true);
      window.opencadApp!.setPanelTab('info');
      await until(() => button('다른 프로그램과 견주기…') ?? button('다른 프로그램과 견주기'));
      choose(button('다른 프로그램과 견주기…') ? '다른 프로그램과 견주기…' : '다른 프로그램과 견주기', [fileOf('ALL.nc', text)]);
      await until(() => /^(?:다른|차이|읽은)/.test(status()));
      expect([joined, rowsOf('차례로 이어 견준 프로그램')?.length, body().textContent!.includes('견준 파일')]).toEqual([joined, joined ? 1 : undefined, !joined]);
    }
  });
});

describe('584차 내용이 없는 판재', () => {
  it('읽을 가공도 판 크기도 없는 파일 둘은 「같은 판」이 아니라 견주지 못한 파일이다. 한쪽만 비었거나 판만 있으면 전처럼 견준다', async () => {
    await start();
    const bare = '[H\nVERSION="4.0 Alpha"\n!';
    const only = ['[H', 'VERSION="4.0 Alpha"', '<100 \\WerkStck\\', 'LA="600"', 'BR="400"', 'DI="18"', '!'].join('\n');
    const a: Files = { 'a.mpr': panel([50, 50]), 'b.mpr': bare, 'c.mpr': bare, 'd.mpr': only, 'e.mpr': bare };
    const b: Files = { 'a.mpr': panel([50, 50]), 'b.mpr': `${bare}\n\n[001\nq="1"\n`, 'c.mpr': panel([50, 50]), 'd.mpr': `${only}\n\n[001\nq="1"\n`, 'e.mpr': bare };
    drop(entryOf('v1', treeOf(a), 1), entryOf('v2', treeOf(b), 2));
    await until(() => status().startsWith('다른'));
    expect(rowsOf('견주지 못한 파일')).toEqual(['b.mpr: 두 파일 모두 읽을 가공도 판 크기도 없어 견주지 못했습니다.']);
    expect(rowsOf('다른 판')!.some((t) => t.startsWith('c.mpr'))).toBe(true);
    expect(rowsOf('다른 판')!.some((t) => t.startsWith('e.mpr'))).toBe(false);
  });
});
