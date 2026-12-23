// @vitest-environment jsdom
/**
 * 587차: 폴더째 견주기에서 다른 파일로 옮긴 가공의 화면과 결과 CSV(src/app/moved-ui.ts · compare-set.ts · export-data.ts setCsv). 무엇이 옮긴 것인지는 tests/moved587.test.ts가 본다.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView) — folder583.test.ts와 같다.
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

// 메모리가 모자란 때(짝이 없는 절삭을 모으다가)
const short = vi.hoisted(() => ({ on: false }));
vi.mock('../../src/moved', async (load) => {
  const own = await load<typeof import('../../src/moved')>();
  return {
    ...own,
    *looseOf(...a: Parameters<typeof own.looseOf>) {
      if (short.on) throw new RangeError('Array buffer allocation failed');
      return yield* own.looseOf(...a);
    },
  };
});

import { catalogs, translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import type { SetSide } from '../../src/app/compare-set';
import { setCsv } from '../../src/app/export-data';
import { fileText } from '../../src/app/filetext';
import { MENDED, readFixes } from '../../src/app/fix-csv';
import { movedOf } from '../../src/app/moved-ui';
import { RecentStore } from '../../src/app/recent';
import { runAll } from '../../src/compare';
import type { Loose } from '../../src/moved';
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
const hints = (): string[] => [...body().querySelectorAll('.hint')].map((e) => e.textContent!);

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
  await until(() => status().includes('프로그램') && !status().includes('중'));
}

let apps: AbortController[] = [];
async function start(): Promise<void> {
  document.body.innerHTML = '<div id="app"></div>';
  // 앞의 앱이 놓기를 함께 받지 않게 창 듣개를 이 앱 것으로만
  for (const a of apps) a.abort();
  const own = new AbortController();
  apps.push(own);
  const add = window.addEventListener.bind(window) as (t: string, f: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions) => void;
  const spy = vi.spyOn(window, 'addEventListener').mockImplementation(((t: string, f: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions) => add(t, f, { ...(typeof o === 'object' ? o : { capture: !!o }), signal: own.signal })) as unknown as typeof window.addEventListener);
  new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
  spy.mockRestore();
}

beforeAll(async () => {
  await import('../../src/app/panel-info');
  await import('../../src/app/sim');
  await import('../../src/app/notices');
  await import('../../src/app/compare-panel');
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
  Object.assign(fake.state, { scenes: [], cam: fake.cam0, flown: [], light: [], disposed: 0, opened: [], hold: null });
  localStorage.clear();
});
afterEach(() => {
  short.on = false;
  for (const a of apps) a.abort();
  apps = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

const [A, B, C] = [mill(0), mill(11), mill(23)];
const OLD = { 'OP10.nc': prog(1, A, drill(7)), 'OP20.nc': prog(2, B), 'OP30.nc': prog(3, C) };

describe('다른 파일로 옮긴 가공의 화면', () => {
  it('어느 파일의 몇 번 줄에서 어디로 옮겼는지 적고, 짝마다의 차이는 그대로 둔다. 줄을 누르면 빠진 자리를 연다', async () => {
    await start();
    await both(OLD, { ...OLD, 'OP10.nc': prog(1, A), 'OP20.nc': prog(2, B, drill(7)) });
    expect(status()).toBe('다른 프로그램 2개 · 같은 프로그램 1개 · 다른 파일로 옮긴 가공 1곳');
    const line = (files: Files, f: string): number => files[f]!.split('\n').indexOf('G1 Z-9. F150') + 1;
    const to = prog(2, B, drill(7));
    expect(rowsOf('다른 파일로 옮긴 가공')).toEqual([`OP10.nc · 줄 ${line(OLD, 'OP10.nc')} → OP20.nc · 줄 ${line({ x: to }, 'x')} T2 · 절삭 이동 1`]);
    expect(rowsOf('옮겼는지 살필 가공')).toBeUndefined();
    expect(rowsOf('다른 프로그램')!.length).toBe(2);
    expect(hints()).toContain('옮긴 가공을 빼고 남은 절삭 이동: 빠진 이동 0, 더해진 이동 0');
    const group = [...body().querySelectorAll('.prop-group')].find((e) => e.querySelector('h3')!.textContent === '다른 파일로 옮긴 가공')!;
    group.querySelector('button')!.click();
    await until(() => $('#cmp-at')?.textContent);
    expect([fake.state.opened.at(-1), fake.state.flown.length]).toEqual(['OP10.nc', 1]);
    // 고른 자리의 줄에 빠진 구멍이 들어 있다
    expect($('#cmp-here')!.textContent).toContain('G1 Z-9. F150');
  });

  it('작업 좌표계나 이송이 바뀐 채 옮긴 것과 둘 가운데 어느 것인지 모르는 것은 살필 것에 적는다', async () => {
    await start();
    // 가공 하나에서 좌표계와 이송이 함께 바뀌면 한 줄에(같은 글은 한 번만)
    const files = (x: Op, y: Op): Files => ({ ...OLD, 'OP10.nc': prog(1, A), 'OP20.nc': prog(2, B, x), 'OP30.nc': prog(3, C, y) });
    const before = { ...OLD, 'OP10.nc': prog(1, A, drill(7), { ...mill(40), t: 3 }) };
    await both(before, files(drill(7, { wcs: 'G55' }), { ...mill(40, 750), t: 3, wcs: 'G55' }));
    expect(status()).toBe('다른 프로그램 3개 · 같은 프로그램 0개 · 옮겼는지 살필 가공 2곳');
    expect(rowsOf('다른 파일로 옮긴 가공')).toBeUndefined();
    expect(rowsOf('옮겼는지 살필 가공')!.map((r) => r.replace(/줄 \d+/g, '줄'))).toEqual([
      'OP10.nc · 줄 → OP20.nc · 줄 T2 · 절삭 이동 1 · G54 → G55',
      'OP10.nc · 줄 → OP30.nc · 줄 T3 · 절삭 이동 3 · G54 → G55 · F700 → F750',
    ]);
    await start();
    await both(OLD, files(drill(7), drill(7)));
    expect(rowsOf('옮겼는지 살필 가공')!.map((r) => r.replace(/줄 \d+/g, '줄'))).toEqual(['OP10.nc · 줄 → OP20.nc · 줄, OP30.nc · 줄 T2 · 절삭 이동 1 · 같은 가공이 여럿이라 정하지 못함(빠진 곳 1, 더해진 곳 2)']);
  });

  it('앞뒤를 바꾸면 옮긴 방향도 바뀌고, 짝을 끊으면 짝이 없는 파일로 옮긴 것으로 적는다', async () => {
    await start();
    await both(OLD, { ...OLD, 'OP10.nc': prog(1, A), 'OP20.nc': prog(2, B, drill(7)) });
    const done = async (label: string, run: () => void): Promise<void> => {
      run();
      await until(() => status().includes(label) && !status().includes('중'));
    };
    const press = (text: string): void => [...body().querySelectorAll('button')].find((b) => b.textContent === text)!.click();
    await done('옮긴', () => press('앞뒤 바꾸기'));
    expect(rowsOf('다른 파일로 옮긴 가공')!.map((r) => r.replace(/줄 \d+/g, '줄'))).toEqual(['OP20.nc · 줄 → OP10.nc · 줄 T2 · 절삭 이동 1']);
    await done('짝이 없는', () => {
      const pick = [...body().querySelectorAll('select')].find((e) => [...e.options].some((o) => o.text.startsWith('OP10.nc')))!;
      pick.value = [...pick.options].find((o) => o.text.startsWith('OP10.nc'))!.value;
      pick.dispatchEvent(new Event('change', { bubbles: true }));
      press('짝 끊기');
    });
    // 589차: 끊은 OP10 둘은 저마다 짝이 없는 파일이다. 그 둘에 똑같이 든 가공(A)은 옮긴 것이 아니고, OP20에서 옮긴 것은 그대로 옮긴 것이다
    expect([status(), rowsOf('다른 파일로 옮긴 가공')!.map((r) => r.replace(/줄 \d+/g, '줄')), rowsOf('짝이 없는 파일')]).toEqual([
      '다른 프로그램 1개 · 같은 프로그램 1개 · 짝이 없는 파일 2개 · 다른 파일로 옮긴 가공 1곳',
      ['OP20.nc · 줄 → OP10.nc · 줄 T2 · 절삭 이동 1'],
      ['바꾸기 전에만 OP10.nc', '바뀐 뒤에만 OP10.nc', 'OP10.nc   다른 파일에서 옮겨 온 이동 1, 더해진 이동 3'],
    ]);
  });

  it('589차: 새로 생기거나 없어진 파일로 옮긴 것도 적고, 그 파일마다 옮긴 수와 나머지를 적는다. 줄을 누르면 짝이 있는 쪽을, 둘 다 짝이 없으면 그 두 파일을 연다', async () => {
    await start();
    const before = { 'OP10.nc': prog(1, A, drill(7)), 'OP20.nc': prog(2, B), 'OP30.nc': prog(3, C, mill(40), mill(52), mill(97)), 'SAME.nc': prog(5, mill(83)) };
    const after = { 'OP10.nc': prog(1, A), 'OP20.nc': prog(2, B, mill(40)), 'SAME.nc': prog(5, mill(83)), 'WORK.nc': prog(9, mill(71), drill(7), mill(52), mill(33), mill(62)), 'BAD.nc': 'O10\nM98 P7777\nM30\n' };
    await both(before, after);
    expect(status()).toBe('다른 프로그램 2개 · 같은 프로그램 1개 · 짝이 없는 파일 3개 · 다른 파일로 옮긴 가공 3곳');
    // 줄 번호는 손으로 센 것: 머리 세 줄 뒤에 가공마다 앞머리 넷(T · S · 좌표계 · G43)과 제 줄
    const line = (t: string, x: string, op: string): number => {
      const l = t.split('\n');
      const k = l.findIndex((v) => v.startsWith(`G0 X${x}. `));
      return l.indexOf(op, k) + 1;
    };
    const [mills, hole] = ['G1 Z-3. F300', 'G1 Z-9. F150'];
    const [a, b] = [before, after] as [Files, Files];
    const want = [
      `OP10.nc · 줄 ${line(a['OP10.nc']!, '7', hole)} → WORK.nc · 줄 ${line(b['WORK.nc']!, '7', hole)} T2 · 절삭 이동 1`,
      `OP30.nc · 줄 ${line(a['OP30.nc']!, '40', mills)} → OP20.nc · 줄 ${line(b['OP20.nc']!, '40', mills)} T1 · 절삭 이동 3`,
      `OP30.nc · 줄 ${line(a['OP30.nc']!, '52', mills)} → WORK.nc · 줄 ${line(b['WORK.nc']!, '52', mills)} T1 · 절삭 이동 3`,
    ];
    expect(rowsOf('다른 파일로 옮긴 가공')).toEqual(want);
    expect(rowsOf('짝이 없는 파일')).toEqual([
      '바꾸기 전에만 OP30.nc',
      'OP30.nc   다른 파일로 옮겨 간 이동 6, 빠진 이동 6',
      '바뀐 뒤에만 BAD.nc, WORK.nc',
      'BAD.nc   견주지 못함 · 부르는 프로그램을 찾지 못해 그릴 공구 경로가 없습니다. 주 프로그램과 부프로그램을 함께 고르십시오.',
      'WORK.nc   다른 파일에서 옮겨 온 이동 4, 더해진 이동 9',
    ]);
    // 나머지: 빠진 것은 OP30의 두 가공, 더해진 것은 WORK의 셋
    expect(hints()).toContain('옮긴 가공을 빼고 남은 절삭 이동: 빠진 이동 6, 더해진 이동 9');
    const press = async (k: number): Promise<string> => {
      fake.state.opened = [];
      const g = [...body().querySelectorAll('.prop-group')].find((e) => e.querySelector('h3')!.textContent === '다른 파일로 옮긴 가공')!;
      const b = g.querySelectorAll('button')[k]!;
      const title = b.title;
      b.click();
      await until(() => rowsOf('견주기') && !status().includes('중') && $('#cmp-at')?.textContent);
      const got = `${title} | ${fake.state.opened.join(' · ')} | ${$('#cmp-here')!.textContent!.includes(k ? mills : hole)}`;
      [...body().querySelectorAll('button')].find((e) => e.textContent!.endsWith('목록으로'))!.click();
      await until(() => rowsOf('다른 파일로 옮긴 가공'));
      return got;
    };
    expect([await press(0), await press(1), await press(2)]).toEqual([
      // 열려 있던 문서는 다시 읽지 않는다
      '누르면 빠진 자리를 열어 보입니다 | OP10.nc | true',
      '누르면 더해진 자리를 열어 보입니다 | OP20.nc · OP20.nc | true',
      // 두 파일을 견주면 옮긴 가공은 같은 이동이라 처음 다른 곳부터 보인다
      '누르면 두 파일을 열어 견줍니다 | OP30.nc · WORK.nc | false',
    ]);
  });

  it('메모리가 모자라 다 모으지 못했으면 찾지 못했다고 하고 짝마다의 결과는 그대로 적는다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    short.on = true;
    await start();
    await both(OLD, { ...OLD, 'OP10.nc': prog(1, A), 'OP20.nc': prog(2, B, drill(7)) });
    expect([status(), rowsOf('다른 프로그램')!.length]).toEqual(['다른 프로그램 2개 · 같은 프로그램 1개', 2]);
    expect(hints()).toContain('메모리가 모자라 다른 파일로 옮긴 가공은 찾지 못했습니다. 짝마다의 차이는 그대로입니다.');
  });

  it('공정마다 나눈 프로그램에서 옮긴 것은 나눈 파일의 이름과 그 파일의 줄로 적는다', async () => {
    await start();
    const parts = { 'BR-1.nc': prog(1, A, mill(40)), 'BR-2.nc': prog(2, B, mill(52), drill(7)) };
    await both({ ...parts, 'LID.nc': prog(3, C) }, { 'BR.nc': prog(1, A, mill(40), B, mill(52)), 'LID.nc': prog(3, C, drill(7)) });
    const line = (t: string): number => t.split('\n').indexOf('G1 Z-9. F150') + 1;
    expect(rowsOf('차례로 이어 견준 프로그램')!.length).toBe(1);
    expect(rowsOf('다른 파일로 옮긴 가공')).toEqual([`BR-2.nc · 줄 ${line(parts['BR-2.nc'])} → LID.nc · 줄 ${line(prog(3, C, drill(7)))} T2 · 절삭 이동 1`]);
  });

  it('정말 빠진 가공만 있으면 아무것도 덧붙이지 않는다', async () => {
    await start();
    await both(OLD, { ...OLD, 'OP10.nc': prog(1, A), 'OP20.nc': prog(2, B, drill(9)) });
    expect([status(), rowsOf('다른 파일로 옮긴 가공'), rowsOf('옮겼는지 살필 가공')]).toEqual(['다른 프로그램 2개 · 같은 프로그램 1개', undefined, undefined]);
  });
});

describe('다섯 언어의 옮긴 가공 글', () => {
  it('자리와 달라진 값에 한국어가 남지 않고, 줄 번호를 뒤에서 닫는 언어도 파일 이름을 넘지 않는다', () => {
    const [k, n] = [new Uint32Array(20), new Uint32Array(20).map((_, i) => i)];
    const vals = { feed: new Float32Array(20).fill(300), spindle: new Float32Array(20), flags: new Uint16Array(20), hNum: new Int16Array(20), dNum: new Int16Array(20), wcs: new Int16Array(20) };
    const loose = (tool: number, count: number) => ({ kind: 'gcode', dialect: 'fanuc', units: 'mm', tools: [], n: count, key: k, line: n, gap: k, tool: new Int32Array(20).fill(tool), vals, more: new Map(), angles: [], dirs: [], axes: 0 }) as unknown as Loose;
    const file = (path: string) => ({ name: path, path, arrayBuffer: async () => new ArrayBuffer(0) });
    const rows = (a: number, b: number) => ['P.nc', 'Q.nc', 'R.nc', 'S.nc', 'T.nc', 'U.nc'].map((f, i) => ({ a: [file(f)], b: [file(f)], loose: [i < a ? loose(2, 1) : null, i >= 6 - b ? loose(2, 1) : null] as [Loose | null, Loose | null] }));
    const one = [{ a: [file('P.nc')], b: [file('P.nc')], loose: [loose(-1, 1), null] as [Loose | null, Loose | null] }, { a: [file('Q.nc')], b: [file('Q.nc')], loose: [null, loose(4, 1)] as [Loose | null, Loose | null] }];
    const lines = [rows(1, 1), rows(1, 5), rows(5, 1), one].map((r) => runAll(movedOf(r))!.lines[0]!);
    // 파일 글은 화면처럼 번역기가 보지 않는 글자로
    const said = (l: string): string[] => lines.map((x) => translate([...x.where, ' · ', ...x.text].map((p) => (typeof p === 'string' ? p : '\ue000')).join(''), l));
    expect(said('ko')).toEqual([
      '\ue000 · 줄 1 → \ue000 · 줄 1 · T2 · 절삭 이동 1',
      '\ue000 · 줄 1 → \ue000 · 줄 1, \ue000 · 줄 1, \ue000 · 줄 1, \ue000 · 줄 1 · 외 1곳 · T2 · 절삭 이동 1 · 같은 가공이 여럿이라 정하지 못함(빠진 곳 1, 더해진 곳 5)',
      '\ue000 · 줄 1, \ue000 · 줄 1, \ue000 · 줄 1, \ue000 · 줄 1 · 외 1곳 → \ue000 · 줄 1 · T2 · 절삭 이동 1 · 같은 가공이 여럿이라 정하지 못함(빠진 곳 5, 더해진 곳 1)',
      '\ue000 · 줄 1 → \ue000 · 줄 1 · T?\ue000 → T4\ue000 · 절삭 이동 1',
    ]);
    expect(['en', 'de', 'ja', 'zh-CN'].flatMap(said).filter((t) => /[가-힣]/.test(t))).toEqual([]);
    expect(said('zh-CN').map((t) => t.split(' · T')[0])).toEqual([
      '\ue000 · 第 1 行 → \ue000 · 第 1 行',
      '\ue000 · 第 1 行 → \ue000 · 第 1 行, \ue000 · 第 1 行, \ue000 · 第 1 行, \ue000 · 第 1 行 · 另有 1 处',
      '\ue000 · 第 1 行, \ue000 · 第 1 行, \ue000 · 第 1 行, \ue000 · 第 1 行 · 另有 1 处 → \ue000 · 第 1 行',
      '\ue000 · 第 1 行 → \ue000 · 第 1 行',
    ]);
  });
});

describe('결과 CSV의 옮긴 가공', () => {
  const side = (...paths: string[]): SetSide => ({ files: paths.map((path) => ({ name: path, path, arrayBuffer: async () => new ArrayBuffer(0) })), folder: ['f'] });
  const lines = [
    { sure: true, names: ['OP10.nc', 'OP20.nc'], where: [fileText('OP10.nc'), ' · 줄 12 → ', fileText('OP20.nc'), ' · 줄 8'], text: ['T1 · 절삭 이동 5'] },
    { sure: false, names: ['OP10.nc', 'OP20.nc, OP30.nc'], where: ['x'], text: ['y'] },
  ] as unknown as Parameters<typeof setCsv>[3];

  it('짝마다의 줄 뒤에 옮긴 가공을 적고 차이 수는 비운다. 고친 짝만 되살리는 것은 그대로다(다섯 언어)', () => {
    const [a, b] = [side('OP10.nc', 'OP20.nc'), side('OP10.nc', 'OP20.nc')];
    const row = (i: number) => ({ a: [a.files[i]!], b: [b.files[i]!], text: ['z'], count: 5 });
    const set = { rows: [row(0), row(1)], only: [['gone.nc'], []] } as unknown as Parameters<typeof setCsv>[0];
    const cells = (t: string): string[] => t.replace(/^\ufeff/, '').trimEnd().split('\r\n');
    const got = cells(setCsv(set, 'ko', [['OP10.nc', 'OP20.nc', true]], lines));
    expect(got.map((l) => l.split(',').length)).toEqual([6, 6, 6, 6, 6, 7, 6]);
    expect(got.slice(4)).toEqual(['"OP10.nc","OP20.nc","옮긴 가공",,"OP10.nc · 줄 12 → OP20.nc · 줄 8 · T1 · 절삭 이동 5",', '"OP10.nc","OP20.nc, OP30.nc","옮겼는지 살필 가공",,"x · y",', got[6]!]);
    // 수식으로 풀릴 이름은 두 이름 칸 모두 작은따옴표를 앞에(내용 칸은 앱 글이 앞서지 않아도 이름이 먼저라 같다)
    const odd = [{ ...lines![0]!, names: ['=A1.nc', '+B.nc'], where: [fileText('=A1.nc'), ' · 줄 1'] }] as unknown as typeof lines;
    expect(cells(setCsv(set, 'ko', [], odd)).at(-1)).toBe('"\'=A1.nc","\'+B.nc","옮긴 가공",,"\'=A1.nc · 줄 1 · T1 · 절삭 이동 5",');
    // 옮긴 가공이 없으면 586차까지의 표와 같다
    expect(cells(setCsv(set, 'ko', [['OP10.nc', 'OP20.nc', true]], []))).toEqual([...got.slice(0, 4), got[6]]);
    const keys = [a, b].map((s) => s.files.map((f) => f.path!)) as [string[], string[]];
    const fixes = (t: string) => readFixes(new TextEncoder().encode(t), keys);
    for (const l of ['en', 'de', 'ja', 'zh-CN']) {
      const word = (w: string): string => catalogs[l]![w]!;
      // 상태 칸의 낱말이 고친 짝의 낱말과 겹치지 않는다
      expect([word('옮긴 가공'), word('옮겼는지 살필 가공')].filter((w) => (MENDED.flat() as string[]).includes(w))).toEqual([]);
    }
    expect(fixes(setCsv(set, 'ko', [['OP10.nc', 'OP20.nc', true]], lines))).toEqual(fixes(setCsv(set, 'ko', [['OP10.nc', 'OP20.nc', true]], [])));
  });
});
