// @vitest-environment jsdom
/**
 * 593차: 판재 가공 파일을 폴더째 견줄 때 다른 판으로 옮긴 가공의 화면·결과 CSV·짝마다의 인쇄(src/app/compare-panel.ts movedOf). 무엇이 옮긴 것인지는 tests/panel-moved593.test.ts가 본다.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView) — set-sheet588.test.ts와 같다.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const cam0 = { target: [50, 30, 0], yaw: -0.8, pitch: 0.6, distance: 300, projection: 'perspective', fovY: 0.8 };
  const state = { scenes: [] as unknown[], cam: cam0 as unknown, flown: [] as unknown[], light: [] as (number | null)[], disposed: 0, opened: [] as string[], shots: [] as string[], broken: '', hold: null as Promise<void> | null, onPick: null as ((p: unknown) => void) | null };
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
    constructor(host: HTMLElement, private readonly opts: { theme?: string; animate?: unknown }) {
      this.canvas = document.createElement('canvas');
      host.append(this.canvas);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setScene(s: unknown): void {
      this.scene = s;
      state.scenes.push(s);
    }
    // 화면 밖의 것(animate: false)만 적는다
    private note(t: string): void {
      if (this.opts.animate === false) state.shots.push(t);
    }
    setView(n: string): void {
      this.note(n);
    }
    toBlob(): Promise<Blob> {
      this.note(`${this.opts.theme} ${(this.scene as { units: string }).units}`);
      return Promise.resolve(new Blob(['png']));
    }
    clear(): void {
      this.note('clear');
    }
    dispose(): void {
      this.note('dispose');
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
  function Viewer3d(host: HTMLElement, opts: object): object {
    return new fake.FakeViewer(host, opts);
  }
  return { ...core, Viewer3d };
});
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress?: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      fake.state.opened.push([name, ...extra.map((f) => f.name)].join(' + '));
      // 문서로 여는 첫 파일(SIDE-L)은 붙잡지 않는다
      if (fake.state.hold && name === 'SIDE-R.mpr') await fake.state.hold;
      if (name === fake.state.broken) throw new Error('메모리가 모자랍니다.');
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object, undefined, extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })));
    }
    cancel(): void {}
    dispose(): void {
      fake.state.disposed++;
    }
  }
  return { ParseWorkerClient };
});

// 메모리가 모자란 때(짝이 없는 가공을 모으다가)
const short = vi.hoisted(() => ({ on: false }));
vi.mock('../../src/panel-moved', async (load) => {
  const own = await load<typeof import('../../src/panel-moved')>();
  return {
    ...own,
    panelLooseOf(...a: Parameters<typeof own.panelLooseOf>) {
      if (short.on) throw new RangeError('Array buffer allocation failed');
      return own.panelLooseOf(...a);
    },
  };
});

import { translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { PANELS } from '../../src/app/compare-panel';
import type { SetRow } from '../../src/app/compare-set';
import { setCsv } from '../../src/app/export-data';
import { RecentStore } from '../../src/app/recent';
import { runAll } from '../../src/compare';
import { parseMpr, type MprPart } from '../../src/index';
import { comparePanels } from '../../src/panel-compare';
import { panelLooseOf } from '../../src/panel-moved';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

useSimTimers();

const bytes = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;
const $ = <T extends HTMLElement>(q: string): T | null => document.querySelector<T>(q);
const body = (): HTMLElement => $('.panel-body')!;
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
  return g && [...g.querySelectorAll('.prop-row, li')].map((e) => [...(e.querySelector('button') ?? e).childNodes].map((c) => c.textContent).join(' '));
};

interface Op {
  t?: number;
  wcs?: string;
  l: string[];
}
const mill = (x: number, f = 700): Op => ({ l: [`G0 X${x}. Y5.`, 'Z2.', 'G1 Z-3. F300', `X${x + 30}. F${f}`, 'Y40.', 'G0 Z50.'] });
const drill = (x: number, o: Partial<Op> = {}): Op => ({ t: 2, l: [`G0 X${x}. Y5.`, 'Z2.', 'G1 Z-9. F150', 'G0 Z50.'], ...o });
const prog = (o: number, ...ops: Op[]): string => ['%', `O${o}`, 'G21 G90 G17', ...ops.flatMap(({ t = 1, wcs = 'G54', l }) => [`T${t} M6`, `S${t}000 M3`, `${wcs} G0 X0 Y0`, 'G43 H1 Z50.', ...l]), 'M30', '%'].join('\n');
type Files = Record<string, string>;

/** 놓은 폴더 */
function entryOf(name: string, files: Files, when: number): FileSystemEntry {
  const all = Object.entries(files).map(([n, text]) => {
    const f = new File([text], n, { lastModified: when });
    Object.defineProperty(f, 'arrayBuffer', { value: async () => bytes(text) });
    return { name: n, isFile: true, isDirectory: false, file: (ok: (f: File) => void) => ok(f) } as unknown as FileSystemEntry;
  });
  return { name, isFile: false, isDirectory: true, createReader: () => ({ readEntries: (ok: (l: FileSystemEntry[]) => void) => ok(all.splice(0)) }) } as unknown as FileSystemEntry;
}
async function both(before: Files, after: Files): Promise<void> {
  const ev = new Event('drop', { bubbles: true, cancelable: true });
  const entries = [entryOf('v1', before, 1000), entryOf('v2', after, 2000)];
  Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files: [], items: entries.map((e) => ({ kind: 'file', webkitGetAsEntry: () => e })) } });
  window.dispatchEvent(ev);
  await until(() => $('#cmp-batch') && !status().includes('중'));
}

// 이은 짝을 열 때 앱이 새로 만드는 File: jsdom에는 읽는 함수가 없다
const had = Object.getOwnPropertyDescriptor(File.prototype, 'arrayBuffer');
const readable = {
  configurable: true,
  value(this: File) {
    return new Promise((ok) => {
      const f = new FileReader();
      f.onload = () => ok(f.result);
      f.readAsArrayBuffer(this);
    });
  },
};
/** 인쇄 창에 간 시트들과 그림의 수 */
let papers: HTMLElement[] = [];
let blobs = { made: 0, freed: 0 };
let apps: AbortController[] = [];
async function start(): Promise<NcViewerApp> {
  document.body.innerHTML = '<div id="app"></div>';
  // 앞의 앱이 놓기를 함께 받지 않게 창 듣개를 이 앱 것으로만
  for (const a of apps) a.abort();
  const own = new AbortController();
  apps.push(own);
  const add = window.addEventListener.bind(window) as (t: string, f: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions) => void;
  const spy = vi.spyOn(window, 'addEventListener').mockImplementation(((t: string, f: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions) => add(t, f, { ...(typeof o === 'object' ? o : { capture: !!o }), signal: own.signal })) as unknown as typeof window.addEventListener);
  const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
  spy.mockRestore();
  return app;
}

beforeAll(async () => {
  await import('../../src/app/panel-info');
  await import('../../src/app/sim');
  await import('../../src/app/notices');
  await import('../../src/app/compare-panel');
  await import('../../src/app/set-sheet');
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
  Object.assign(fake.state, { scenes: [], cam: fake.cam0, flown: [], light: [], disposed: 0, opened: [], shots: [], broken: '', hold: null });
  localStorage.clear();
  Object.defineProperty(File.prototype, 'arrayBuffer', readable);
  papers = [];
  blobs = { made: 0, freed: 0 };
  vi.stubGlobal('print', () => {
    window.dispatchEvent(new Event('beforeprint'));
    papers.push($('body > .sheet')!);
  });
  Object.assign(URL, { createObjectURL: () => `blob:${++blobs.made}`, revokeObjectURL: () => blobs.freed++ });
  Object.defineProperty(HTMLImageElement.prototype, 'decode', { value: async () => {}, configurable: true });
});
afterEach(() => {
  short.on = false;
  if (had) Object.defineProperty(File.prototype, 'arrayBuffer', had);
  else delete (File.prototype as Partial<File>).arrayBuffer;
  // 앞 시험의 시트가 쥔 그림을 놓는다(남으면 다음 시험의 인쇄가 놓은 수에 든다)
  window.dispatchEvent(new Event('beforeprint'));
  for (const a of apps) a.abort();
  apps = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

const press = (text: string): void => {
  const b = [...body().querySelectorAll('button')].find((e) => e.textContent === text);
  if (!b || b.disabled) throw new Error(`누를 수 없음: ${text} / ${status()}`);
  b.click();
};
const choose = (label: string, value: string): void => {
  const s = body().querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  s.value = value;
  s.dispatchEvent(new Event('change', { bubbles: true }));
};
const progress = (): string => $('#cmp-batch')!.textContent!;
/** 짝마다 인쇄 */
async function print(which: string, sheet: string): Promise<HTMLElement> {
  const n = papers.length;
  choose('담을 짝', which);
  choose('작업 시트', sheet);
  press('짝마다 인쇄…');
  await until(() => papers.length > n && !progress().includes('중'));
  return papers.at(-1)!;
}

const macro = (head: string, o: Record<string, string | number>): string[] => [`<${head}`, ...Object.entries(o).map(([k, v]) => `${k}="${v}"`)];
type O = Record<string, string | number>;
const V = (x: number, y: number, o: O = {}): string[] => macro('102 \\BohrVert\\', { XA: x, YA: y, TI: 13, DU: 5, ...o });
/** 32 mm 줄 구멍 */
const col = (x: number, y: number, n: number, o: O = {}): string[][] => Array.from({ length: n }, (_, i) => V(x, y + 32 * i, o));
const mpr = (ops: string[][], size = [600, 400, 18], head: string[] = []): string => ['[H', 'VERSION="4.0 Alpha"', ...head, '', ...macro('100 \\WerkStck\\', { LA: size[0]!, BR: size[1]!, DI: size[2]! }), ...ops.flat(), '!', ''].join('\n');
/** 판마다 늘 있는 구멍 하나 */
const own = (d: number): string[] => V(300, 200, { DU: d });
/** 그 자리의 구멍이 적힌 줄(1부터) */
const line = (t: string, x: number, y: number): number => {
  const l = t.split('\n');
  return l.findIndex((v, i) => v.startsWith('<') && l[i + 1] === `XA="${x}"` && l[i + 2] === `YA="${y}"`) + 1;
};
const bare = (l: string[] | undefined): string[] | undefined => l?.map((r) => r.replace(/줄 \d+/g, '줄'));
const groupOf = (title: string): Element => [...body().querySelectorAll('.prop-group')].find((e) => e.querySelector('h3')!.textContent === title)!;
const hints = (): string[] => [...body().querySelectorAll('.hint')].map((e) => e.textContent!);
const MOVED = '다른 파일로 옮긴 가공';
const CHECK = '옮겼는지 살필 가공';
const TOP = mpr([own(22)]);
const OLD = { 'SIDE-L.mpr': mpr([own(20), ...col(37, 64, 8)]), 'SIDE-R.mpr': mpr([own(21)]), 'TOP.mpr': TOP };
const NEW = { 'SIDE-L.mpr': mpr([own(20)]), 'SIDE-R.mpr': mpr([own(21), ...col(37, 64, 8)]), 'TOP.mpr': TOP };

describe('다른 판으로 옮긴 가공의 화면', () => {
  it('줄 구멍을 옆 판으로 옮긴 폴더: 어느 판의 몇 번 줄에서 어디로 갔는지 한 줄로 적고 짝마다의 차이는 그대로 둔다. CSV와 인쇄에도 같은 글이고, 줄을 누르면 빠진 구멍을 연다', async () => {
    const app = await start();
    await both(OLD, NEW);
    expect(status()).toBe('다른 판 2장 · 같은 판 1장 · 다른 파일로 옮긴 가공 1곳');
    // 줄 번호는 손으로 센 것: 머리 일곱 줄, 늘 있는 구멍 다섯 줄 뒤
    expect([line(OLD['SIDE-L.mpr'], 37, 64), line(NEW['SIDE-R.mpr'], 37, 64)]).toEqual([13, 13]);
    const [where, what] = ['SIDE-L.mpr · 줄 13 → SIDE-R.mpr · 줄 13', '수직 구멍 · 윗면 · Ø5 · 깊이 13 · 가공 8개'];
    expect([rowsOf('다른 판'), rowsOf(MOVED), rowsOf(CHECK)]).toEqual([['SIDE-L.mpr 차이 1곳', 'SIDE-R.mpr 차이 1곳'], [`${where} ${what}`], undefined]);
    expect(hints()).toContain('옮긴 가공을 빼고 남은 가공: 빠진 가공 0, 더해진 가공 0');
    const { set } = app.doc!.compare as unknown as { set: Parameters<typeof setCsv>[0] & { moved: { lines: Parameters<typeof setCsv>[3] } } };
    expect(setCsv(set, 'ko', [], set.moved.lines).trimEnd().split('\r\n').at(-1)).toBe(`"SIDE-L.mpr","SIDE-R.mpr","옮긴 가공",,"${where} · ${what}",`);
    const paper = await print('changed', 'none');
    const said = [...paper.querySelectorAll('li')].map((e) => e.textContent!).filter((t) => t.includes('→') && t.includes('SIDE-R'));
    // 첫 쪽이 아니라 빠진 짝과 더해진 짝의 차이표에 하나씩
    expect(said).toEqual([`${where} ${what}`, `${where} ${what}`]);
    groupOf(MOVED).querySelector('button')!.click();
    await until(() => $('#cmp-at')?.textContent);
    expect([fake.state.opened.at(-1), fake.state.flown.length, $('#cmp-here')!.textContent!.includes('13')]).toEqual(['SIDE-L.mpr', 1, true]);
  });

  it('살필 것은 까닭과 함께: 깊이가 다름 · 뒤집힘 · 밀어도 맞음 · 흔한 꼴이 다른 자리로 · 하나뿐인 값 · 다른 데에도 남음 · 갈 수 있는 판이 여럿', async () => {
    await start();
    const four = (f: (x: number) => number): string[][] => [[100, 50], [200, 50], [100, 150], [250, 120]].map(([x, y]) => V(f(x!), y!, { DU: 8 }));
    const a = [own(20), ...col(37, 64, 8), ...four((x) => x), ...col(533, 64, 9, { DU: 6 }), ...col(389, 64, 6, { DU: 4 }), V(450, 300, { DU: 35 }), V(410, 50, { DU: 9 }), V(420, 90, { DU: 9 }), ...col(341, 64, 4, { DU: 7 })];
    const b = [own(21), ...col(37, 64, 8, { TI: 10 }), ...four((x) => 600 - x), ...col(533, 64, 8, { DU: 6 }), ...col(453, 64, 6, { DU: 4 }), V(480, 330, { DU: 35 }), V(410, 50, { DU: 9 }), ...col(341, 64, 4, { DU: 7 })];
    await both({ 'A.mpr': mpr(a), 'B.mpr': mpr([own(21)]), 'C.mpr': mpr([own(22)]) }, { 'A.mpr': mpr([own(20)]), 'B.mpr': mpr(b), 'C.mpr': mpr([own(22), ...col(341, 64, 4, { DU: 7 })]) });
    expect([status(), rowsOf(MOVED)]).toEqual(['다른 판 3장 · 같은 판 0장 · 옮겼는지 살필 가공 7곳', undefined]);
    expect(bare(rowsOf(CHECK))!.map((t) => t.replace('A.mpr · 줄 → B.mpr · 줄', '').replaceAll('수직 구멍 · 윗면 · ', '').trim())).toEqual([
      'Ø5 · 가공 8개 · 깊이 13 → 10',
      'Ø8 · 깊이 13 · 가공 4개 · 뒤집으면 자리가 맞음',
      'Ø6 · 깊이 13 · 빠진 가공 9 · 더해진 가공 8 · 밀거나 돌려도 똑같이 맞아 어느 것이 빠졌는지 정하지 못함',
      'Ø4 · 깊이 13 · 가공 6개 · 옮김 X +64 · 줄 구멍처럼 흔한 꼴이고 자리가 달라, 새로 생긴 가공일 수도 있음',
      'Ø35 · 깊이 13 · 가공 1개 · 옮김 X +30 Y +30 · 값이 같은 가공은 여기뿐이지만 자리가 다름',
      'Ø9 · 깊이 13 · 가공 1개 · 같은 가공이 다른 데에도 남아 정하지 못함',
      ', C.mpr · 줄 Ø7 · 깊이 13 · 가공 4개 · 같은 가공이 여럿이라 정하지 못함(빠진 곳 1, 더해진 곳 2)',
    ]);
  });

  it('한 장을 둘로 나눠 새 파일이 생긴 폴더: 짝이 없는 새 판에서도 찾아 옮겨 온 수와 나머지를 적고, 줄을 누르면 짝이 있는 쪽을 연다', async () => {
    await start();
    const right = (x: number): string[][] => [...col(900 - x, 64, 6), ...[100, 300].flatMap((y) => [V(1100 - x, y, { DU: 35 }), V(1109.5 - x, y - 22.5, { DU: 3 }), V(1109.5 - x, y + 22.5, { DU: 3 })])];
    const left = [own(20), ...col(37, 64, 6)];
    const fresh = mpr([...right(600), V(20, 20, { DU: 12 })]);
    await both({ 'PANEL.mpr': mpr([...left, ...right(0)], [1200, 400, 18]), 'TOP.mpr': TOP }, { 'PANEL.mpr': mpr(left), 'PANEL-2.mpr': fresh, 'EMPTY.mpr': '[H\nVERSION="4.0 Alpha"\n!\n', 'TOP.mpr': TOP });
    expect(status()).toBe('다른 판 1장 · 같은 판 1장 · 짝이 없는 파일 2개 · 다른 파일로 옮긴 가공 3곳');
    const row = (a: number, b: number, what: string, n: number): string => `PANEL.mpr · 줄 ${a} → PANEL-2.mpr · 줄 ${b} 수직 구멍 · 윗면 · Ø${what} · 깊이 13 · 가공 ${n}개 · 옮김 X -600`;
    expect([rowsOf(MOVED), rowsOf(CHECK)]).toEqual([[row(43, 8, '5', 6), row(73, 38, '35', 2), row(78, 43, '3', 4)], undefined]);
    expect(rowsOf('짝이 없는 파일')).toEqual(['바뀐 뒤에만 EMPTY.mpr, PANEL-2.mpr', 'EMPTY.mpr   견주지 못함 · 읽을 가공도 판 크기도 없음', 'PANEL-2.mpr   다른 파일에서 옮겨 온 가공 12, 더해진 가공 1']);
    const b = groupOf(MOVED).querySelectorAll('button')[1]!;
    expect(b.title).toBe('누르면 빠진 자리를 열어 보입니다');
    b.click();
    await until(() => $('#cmp-at')?.textContent);
    // 연 자리는 그 줄이 빠진 자리다
    expect([fake.state.opened.at(-1), $('#cmp-at')!.textContent, $('#cmp-here')!.textContent!.includes('73')]).toEqual(['PANEL.mpr', '2 / 3', true]);
  });

  it('앞뒤를 바꾸면 옮긴 방향도 바뀌고, 짝을 끊으면 짝이 없는 판으로 옮긴 것으로 적는다 — 끊은 두 파일끼리는 잇지 않는다', async () => {
    await start();
    await both(OLD, NEW);
    press('앞뒤 바꾸기');
    await until(() => status().includes('옮긴') && !status().includes('중') && rowsOf(MOVED)?.[0]!.startsWith('SIDE-R'));
    expect(bare(rowsOf(MOVED))).toEqual(['SIDE-R.mpr · 줄 → SIDE-L.mpr · 줄 수직 구멍 · 윗면 · Ø5 · 깊이 13 · 가공 8개']);
    const pick = [...body().querySelectorAll('select')].find((e) => [...e.options].some((o) => o.text.startsWith('SIDE-L.mpr')))!;
    pick.value = [...pick.options].find((o) => o.text.startsWith('SIDE-L.mpr'))!.value;
    pick.dispatchEvent(new Event('change', { bubbles: true }));
    press('짝 끊기');
    await until(() => status().includes('짝이 없는') && !status().includes('중'));
    expect([status(), bare(rowsOf(MOVED)), rowsOf('짝이 없는 파일')]).toEqual([
      '다른 판 1장 · 같은 판 1장 · 짝이 없는 파일 2개 · 다른 파일로 옮긴 가공 1곳',
      ['SIDE-R.mpr · 줄 → SIDE-L.mpr · 줄 수직 구멍 · 윗면 · Ø5 · 깊이 13 · 가공 8개'],
      ['바꾸기 전에만 SIDE-L.mpr', '바뀐 뒤에만 SIDE-L.mpr', 'SIDE-L.mpr   다른 파일에서 옮겨 온 가공 8, 더해진 가공 1'],
    ]);
  });

  it('프로그램과 판이 섞인 폴더: 두 갈래를 저마다 잇고 한 목록에 적는다. 인치 판과 mm 판 사이는 mm로 적고 단위를 붙인다', async () => {
    await start();
    const [A, B] = [mill(0), mill(11)];
    const inch = (ops: string[][]): string => mpr(ops, [24, 16, 0.75], ['INCH="1"']);
    const at = [[1.5, 2.5], [1.5, 9], [9, 2.5], [20, 12]] as const;
    const before = { 'OP10.nc': prog(1, A, drill(7)), 'OP20.nc': prog(2, B), 'L.mpr': inch([V(12, 8, { DU: 1 }), ...at.map(([x, y]) => V(x, y, { DU: 0.25, TI: 0.5 }))]), 'R.mpr': mpr([own(21)]) };
    const after = { 'OP10.nc': prog(1, A), 'OP20.nc': prog(2, B, drill(7)), 'L.mpr': inch([V(12, 8, { DU: 1 })]), 'R.mpr': mpr([own(21), ...at.map(([x, y]) => V(x * 25.4, y * 25.4, { DU: 6.35, TI: 12.7 }))]) };
    await both(before, after);
    expect([status(), bare(rowsOf(MOVED))]).toEqual([
      '다른 프로그램 4개 · 같은 프로그램 0개 · 다른 파일로 옮긴 가공 2곳',
      ['OP10.nc · 줄 → OP20.nc · 줄 T2 · 절삭 이동 1', 'L.mpr · 줄 → R.mpr · 줄 수직 구멍 · 윗면 · Ø6.35 mm · 깊이 12.7 mm · 가공 4개'],
    ]);
    expect(hints().filter((t) => /^(옮긴 가공을|한 (파일|판)에서)/.test(t)).map((t) => (/^한/.test(t) ? t.split(' ', 2).join(' ') : t))).toEqual([
      '옮긴 가공을 빼고 남은 절삭 이동: 빠진 이동 0, 더해진 이동 0',
      '한 파일에서',
      '옮긴 가공을 빼고 남은 가공: 빠진 가공 0, 더해진 가공 0',
      '한 판에서',
    ]);
  });

  it('견주는 동안 바뀔 수 있는 것: 앞뒤·짝을 고치는 단추는 끝날 때까지 없고, 그만두면 늦게 온 답을 버리고, 다른 두 폴더를 놓으면 새 것의 옮긴 가공만 적는다', async () => {
    await start();
    const hold = (): (() => void) => {
      let go = (): void => {};
      fake.state.hold = new Promise<void>((r) => (go = r));
      return go;
    };
    const drop = async (before: Files, after: Files): Promise<void> => {
      fake.state.opened = [];
      void both(before, after).catch(() => {});
      await until(() => fake.state.opened.length && status().includes('중'));
    };
    const words = (): string[] => [...body().querySelectorAll('button')].map((b) => b.textContent!);
    const first = hold();
    await drop(OLD, NEW);
    expect([words().includes('그만두기'), words().filter((t) => ['앞뒤 바꾸기', '짝 끊기'].includes(t))]).toEqual([true, []]);
    press('그만두기');
    first();
    // 둘째: 견주는 사이 앞뒤가 바뀐 다른 두 폴더를 놓는다. 앞 것의 답은 새 것이 끝난 뒤에 온다
    const second = hold();
    await drop(OLD, NEW);
    fake.state.hold = null;
    await both(NEW, OLD);
    const want = ['SIDE-R.mpr · 줄 → SIDE-L.mpr · 줄 수직 구멍 · 윗면 · Ø5 · 깊이 13 · 가공 8개'];
    expect(bare(rowsOf(MOVED))).toEqual(want);
    second();
    await new Promise((r) => setTimeout(r));
    expect([status(), bare(rowsOf(MOVED))]).toEqual(['다른 판 2장 · 같은 판 1장 · 다른 파일로 옮긴 가공 1곳', want]);
  });

  it('정말 빠진 구멍만 있으면 아무 말도 하지 않고, 메모리가 모자라 모으지 못했으면 찾지 못했다고 하고 짝마다의 결과는 그대로 적는다', async () => {
    await start();
    await both(OLD, { ...OLD, 'SIDE-L.mpr': mpr([own(20)]), 'SIDE-R.mpr': mpr([own(21), V(80, 90, { DU: 8 })]) });
    expect([status(), rowsOf(MOVED), rowsOf(CHECK)]).toEqual(['다른 판 2장 · 같은 판 1장', undefined, undefined]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    short.on = true;
    await start();
    await both(OLD, NEW);
    expect([status(), rowsOf('다른 판')!.length]).toEqual(['다른 판 2장 · 같은 판 1장', 2]);
    expect(hints()).toContain('메모리가 모자라 다른 파일로 옮긴 가공은 찾지 못했습니다. 짝마다의 차이는 그대로입니다.');
  });
});

describe('길이의 단위', () => {
  it('인치 판끼리는 인치 넷째 자리까지, 두 판의 단위가 다르면 mm로 — 지금 연 문서의 단위와 상관없다', () => {
    const file = (path: string) => ({ name: path, path, arrayBuffer: async () => new ArrayBuffer(0) });
    const plate = (k: number, ops: string[][]): MprPart => parseMpr(mpr([V(12 * k, 8 * k, { DU: +k.toFixed(4) }), ...ops], [24 * k, 16 * k, 0.75 * k], k === 1 ? ['INCH="1"'] : []));
    const cups = (k: number, dx = 0): string[][] => [[1.5, 2.5], [1.5, 9], [9, 2.5]].map(([x, y]) => V(+((x! + dx) * k).toFixed(5), +(y! * k).toFixed(5), { DU: +(0.3125 * k).toFixed(5), TI: +(0.5313 * k).toFixed(5) }));
    const said = (k: number): string => {
      const rows = [[plate(1, cups(1)), plate(1, [])], [plate(k, []), plate(k, cups(k, 0.0625))]].map(([a, b], i) => ({ a: [file(`P${i}.mpr`)], b: [file(`P${i}.mpr`)], panels: panelLooseOf(runAll(comparePanels(a!, b!)), a!, b!) }) as unknown as SetRow);
      return runAll(PANELS.moved(rows, new Map()))!.lines[0]!.text.map((p) => (typeof p === 'string' ? p : (p as { file?: string }).file ?? JSON.stringify(p))).join('');
    };
    expect([said(1), said(25.4)]).toEqual([
      '수직 구멍 · 윗면 · Ø0.3125 · 깊이 0.5313 · 가공 3개 · 옮김 X +0.0625',
      '수직 구멍 · 윗면 · Ø7.938 mm · 깊이 13.495 mm · 가공 3개 · 옮김 X +1.588 mm',
    ]);
  });
});

describe('다섯 언어의 옮긴 가공 글', () => {
  it('자리·값·까닭·규칙에 한국어가 남지 않는다', () => {
    const file = (path: string) => ({ name: path, path, arrayBuffer: async () => new ArrayBuffer(0) });
    const at = [[37, 64], [400, 90], [150, 300]] as const;
    const three = (o: O): string[][] => at.map(([x, y]) => V(x, y, o));
    const D = (o: O): string => mpr([own(21), ...three({ DU: 5, ...o })]);
    const found = (before: string[], after: string[]) => {
      const rows = before.map((t, i) => {
        const [a, b] = [parseMpr(t), parseMpr(after[i]!)];
        return { a: [file(`P${i}.mpr`)], b: [file(`P${i}.mpr`)], panels: panelLooseOf(runAll(comparePanels(a, b)), a, b) } as unknown as SetRow;
      });
      return runAll(PANELS.moved(rows, new Map()))!.lines;
    };
    const [L, M, R] = [mpr([own(20), ...three({ DU: 5 })]), mpr([own(20)]), mpr([own(21)])];
    const lines = [
      ...found([L, R], [M, D({})]),
      ...found([L, R], [M, D({ TI: 10 })]),
      ...found([L, R], [M, D({ TI: 20 })]),
      ...found([L, R], [M, D({ TNO: 7 })]),
      ...found([L, R], [M, D({ EN: 0 })]),
      ...found([L, R], [M, mpr([own(21), ...at.map(([x, y]) => V(600 - x, y))])]),
      ...found([L, R], [M, mpr([own(21), ...at.map(([x, y]) => V(600 - x, 400 - y))])]),
      ...found([L, R], [M, mpr([own(21), ...at.map(([x, y]) => V(400 - y, x))])]),
      ...found([L, R, R], [M, D({}), D({})]),
      ...found([mpr([own(20), ...col(37, 64, 9)]), R], [M, mpr([own(21), ...col(37, 64, 8)])]),
      ...found([mpr([own(20), ...col(37, 64, 9)]), R], [M, mpr([own(21), ...col(101, 64, 9)])]),
      ...found([mpr([own(20), V(50, 60)]), R], [M, mpr([own(21), V(90, 60)])]),
      ...found([mpr([own(20), V(50, 60), V(70, 90)]), R], [M, mpr([own(21), V(50, 60)])]),
    ];
    const said = (l: string): string[] => lines.map((x) => translate([...x.where, ' · ', ...x.text].map((p) => (typeof p === 'string' ? p : '\ue000')).join(''), l));
    const same = (t: string): string => `\ue000 · 줄 13 → \ue000 · 줄 13${t}`;
    expect(said('ko')).toEqual(
      [
        ' · 깊이 13 · 가공 3개',
        ' · 가공 3개 · 깊이 \ue000',
        ' · 가공 3개 · 깊이 \ue000 · 이제 판을 뚫음',
        ' · 깊이 13 · 가공 3개 · 쓰는 공구 \ue000',
        ' · 깊이 13 · 가공 3개 · 켜짐 → 꺼짐',
        ' · 깊이 13 · 가공 3개 · 뒤집으면 자리가 맞음',
        ' · 깊이 13 · 가공 3개 · 180° 돌리면 자리가 맞음',
        ' · 깊이 13 · 가공 3개 · 90° 돌리면 자리가 맞음',
        ' · 깊이 13 · 가공 3개 · 같은 가공이 여럿이라 정하지 못함(빠진 곳 1, 더해진 곳 2)',
        ' · 깊이 13 · 빠진 가공 9 · 더해진 가공 8 · 밀거나 돌려도 똑같이 맞아 어느 것이 빠졌는지 정하지 못함',
        ' · 깊이 13 · 가공 9개 · 옮김 \ue000 · 줄 구멍처럼 흔한 꼴이고 자리가 달라, 새로 생긴 가공일 수도 있음',
        ' · 깊이 13 · 가공 1개 · 옮김 \ue000 · 값이 같은 가공은 여기뿐이지만 자리가 다름',
        ' · 깊이 13 · 가공 1개 · 같은 가공이 다른 데에도 남아 정하지 못함',
      ].map((t, i) => same(`${i === 8 ? ', \ue000 · 줄 13' : ''} · 수직 구멍 · 윗면 · \ue000${t}`)),
    );
    const rest = [...PANELS.rules(['3', '4']), PANELS.went(0, '3', '4'), PANELS.went(1, '3', '4'), '읽을 가공도 판 크기도 없음'];
    expect(['en', 'de', 'ja', 'zh-CN'].flatMap((l) => [...said(l), ...rest.map((t) => translate(t, l))]).filter((t) => /[가-힣]/.test(t))).toEqual([]);
  });
});
