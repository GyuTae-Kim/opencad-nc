// @vitest-environment jsdom
/**
 * 588차: 폴더째 견준 짝마다의 차이표와 작업 시트를 한 문서로 인쇄하고 표 하나로 저장하기(src/app/set-sheet.ts · compare-set.ts). 답은 짝을 하나씩 열어 본 화면과 그 문서를 인쇄한 글이다.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView) — moved587.test.ts와 같다. 쪽이 나뉘는 자리와 그림은 브라우저로 보았다.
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
      if (fake.state.hold) await fake.state.hold;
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

import { translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { createDoc } from '../../src/app/doc';
import { PairsCsv, setCsv, tableCsv } from '../../src/app/export-data';
import { fileText } from '../../src/app/filetext';
import { readFixes } from '../../src/app/fix-csv';
import { fmtNum, setLengthUnits } from '../../src/app/format';
import { installLocalization } from '../../src/app/i18n';
import { parseForView } from '../../src/app/payload';
import { RecentStore } from '../../src/app/recent';
import { buildSheet } from '../../src/app/sheet';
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
  await until(() => $('#cmp-batch'));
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

const bytesOf = (f: string): Uint8Array => new TextEncoder().encode(f);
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
const tight = (e: Element): string => e.textContent!.replace(/\s+/g, '');
/** 견주기 탭이나 차이표의 글(버튼과 지금 자리는 빼고, 옮긴 가공 앞까지) */
const said = (root: Element): string[] => {
  // 깎은 모양(590차)은 짝을 열었을 때만 셈하고 종이에는 싣지 않는다
  const cut = root.querySelector('#shape-status')?.parentElement;
  const all = [...root.querySelectorAll('h3, .prop-row, li, .hint')].filter((e) => !e.closest('.cmp-nav') && !cut?.contains(e)).map(tight);
  const end = all.findIndex((t) => t === '다른파일로옮긴가공' || t === '옮겼는지살필가공');
  return end < 0 ? all : all.slice(0, end);
};
/** 종이의 짝마다: 이름 → [차이표의 글, 시트들] */
const pairsOf = (paper: HTMLElement): Map<string, { diff?: Element; sheets: [string, string][] }> => {
  const out = new Map<string, { diff?: Element; sheets: [string, string][] }>();
  for (const s of paper.children) {
    const title = (s.querySelector('.set-of, h1')!.firstElementChild ?? s.querySelector('h1')!).textContent!.replace(/^\d+ · /, '');
    if (s.matches('.set-list')) continue;
    const at = out.get(title) ?? { sheets: [] };
    out.set(title, at);
    if (s.matches('.set-diff')) at.diff = s;
    else at.sheets.push([s.querySelector('.set-of')!.lastElementChild!.textContent!, tight(s.querySelector('.sheet')!)]);
  }
  return out;
};
const cover = (paper: HTMLElement): string[][] => [...paper.querySelectorAll('.set-list tbody tr')].map((r) => [...r.children].map((c) => c.textContent!));

const [A, B, C] = [mill(0), mill(11), mill(23)];
const SLOT = ['G0 X0 Y0', 'Z10.', 'G1 Z-5. F300', 'X40.', 'G0 Z50.'];
const turning = (deep: string): string => prog(8, { l: SLOT }, { l: ['G0 B90.', ...SLOT] }, { t: 2, l: ['G0 B180.', ...SLOT.map((l) => l.replace('Z-5.', deep))] });
const inch = (f: number): string => ['%', 'O7', 'G21 G90 G17', 'T1 M6', 'S1000 M3', 'G54 G0 X0 Y0', 'G43 H1 Z25.4', 'G1 Z-2.54 F254', `X12.7123 F${f}`, 'Y40.', 'G0 Z25.4', 'M30', '%'].join('\n');
const inches = ['%', 'O7', 'G20 G90 G17', 'T1 M6', 'S1000 M3', 'G54 G0 X0 Y0', 'G43 H1 Z1.', 'G1 Z-.1 F10.', 'X.50048 F30.', 'Y1.5748', 'G0 Z1.', 'M30', '%'].join('\n');
const panel = (...holes: [number, number][]): string => ['[H', 'VERSION="4.0 Alpha"', '_BSX=600', '_BSY=400', '_BSZ=18', '<100 \\WerkStck\\', 'LA="600"', 'BR="400"', 'DI="18"', ...holes.flatMap(([x, y]) => ['<102 \\BohrVert\\', `XA="${x}"`, `YA="${y}"`, 'BM="LS"', 'TI="12"', 'DU="8"']), '!'].join('\n');
const main = (n: number): string => ['%', `O${n}`, 'G21 G90 G17', 'T1 M6', 'S1000 M3', 'G54 G0 X0 Y0', 'G43 H1 Z50.', 'M98 P9001', 'G0 Z50.', 'M30', '%'].join('\n');
const sub = (x: number): string => ['%', 'O9001', 'G0 X70. Y70.', 'Z2.', 'G1 Z-3. F300', `X${x}. F700`, 'G0 Z50.', 'M99', '%'].join('\n');
/** 꼴이 다른 짝들: 옮긴 가공, 글만 다른 것, 같은 것, 인치와 mm, 나눈 것과 합친 것, 돌린 면, 부르는 파일, 판재, 견주지 못하는 것, 짝이 없는 것 */
const BEFORE: Files = {
  'OP10.nc': prog(1, A, drill(7)), 'OP20.nc': prog(2, B), 'NEAR.nc': prog(3, C), 'SAME.nc': prog(4, mill(71)),
  'IN.nc': inch(700), 'BR-1.nc': prog(5, mill(31), mill(43)), 'BR-2.nc': prog(6, mill(57), drill(9)), 'TURN.nc': turning('Z-4.'),
  'MAIN.nc': main(9), 'O9001.nc': sub(90), 'side.mpr': panel([50, 50], [300, 200]), 'BAD.nc': prog(10, mill(83)), 'GONE.nc': prog(11, mill(97)),
};
const AFTER: Files = {
  ...BEFORE, 'OP10.nc': prog(1, A), 'OP20.nc': prog(2, B, drill(7)), 'NEAR.nc': `(REV B)\n${prog(3, C)}`, 'IN.nc': inches, 'BR.nc': prog(12, mill(31), mill(43), mill(57, 750), drill(9)),
  'TURN.nc': turning('Z-6.'), 'O9001.nc': sub(95), 'side.mpr': panel([50, 50], [310, 200]), 'BAD.nc': 'O10\nM98 P7777\nM30\n',
};
for (const n of ['BR-1.nc', 'BR-2.nc', 'GONE.nc']) delete AFTER[n];

/** 목록의 짝을 연다 */
async function openRow(name: string): Promise<void> {
  const b = [...body().querySelectorAll<HTMLElement>('.warn-item')].find((e) => e.querySelector('.ln')?.textContent === name);
  if (!b) throw new Error(`목록에 없음: ${name}`);
  b.click();
  await until(() => $('.panel-body')!.textContent!.includes('프로그램 목록으로') || $('.panel-body')!.textContent!.includes('판 목록으로'));
  await until(() => rowsOf('견주기') && !status().includes('중'));
}
const back = async (): Promise<void> => {
  press([...body().querySelectorAll('button')].find((b) => /목록으로$/.test(b.textContent!))!.textContent!);
  await until(() => $('#cmp-batch'));
};

describe('588차 여러 짝의 차이표와 작업 시트를 한 번에 인쇄', () => {
  it('짝을 하나씩 열어 본 차이표·인쇄한 작업 시트와 글자까지 같다(두 쪽을 바꿔서도)', async () => {
    const app = await start();
    await both(BEFORE, AFTER);
    const paper = await print('all', 'both');
    const pairs = pairsOf(paper);
    const other = ['IN.nc', 'MAIN.nc', 'OP10.nc', 'OP20.nc', 'TURN.nc', 'side.mpr'];
    const chain = 'BR-1.nc + BR-2.nc → BR.nc';
    expect([...pairs].filter(([, v]) => v.diff).map(([k]) => k).sort()).toEqual([chain, ...other].sort());
    const odd: string[] = [];
    let seen = 0;
    const same = (what: string, x: unknown, y: unknown): void => {
      seen++;
      if (JSON.stringify(x) !== JSON.stringify(y)) odd.push(`${what}\n  종이 ${JSON.stringify(x)}\n  화면 ${JSON.stringify(y)}`);
    };
    for (const name of [chain, ...other]) {
      await openRow(name);
      const { diff, sheets } = pairs.get(name)!;
      same(`${name} 차이표`, said(diff!), said(body()));
      same(`${name} 앞 시트`, sheets[0], ['바꾸기 전 파일의 작업 시트', tight(buildSheet(app.doc!, null))]);
      await back();
    }
    // 뒤 파일의 시트는 앞뒤를 바꿔 열면 연 문서의 것이다
    press('앞뒤 바꾸기');
    await until(() => status().includes('프로그램') && !status().includes('중'));
    const turned = pairsOf(await print('changed', 'after'));
    for (const name of [chain, ...other]) {
      const now = name === chain ? 'BR.nc → BR-1.nc + BR-2.nc' : name;
      same(`${name} 바꾼 쪽의 뒤 시트`, turned.get(now)!.sheets, [['바뀐 뒤 파일의 작업 시트', pairs.get(name)!.sheets[0]![1]]]);
      await openRow(now);
      same(`${name} 바꾼 차이표`, said(turned.get(now)!.diff!), said(body()));
      same(`${name} 뒤 시트`, pairs.get(name)!.sheets[1], ['바뀐 뒤 파일의 작업 시트', tight(buildSheet(app.doc!, null))]);
      await back();
    }
    expect([odd, seen]).toEqual([[], 7 * 5]);
    // 면마다의 가공(584차)·이은 공정(585차)이 정말 들어 있다
    expect([pairs.get('TURN.nc')!.sheets[1]![1].includes('면마다의가공'), pairs.get(chain)!.sheets[0]![1].includes('작업파일:BR-1.nc,BR-2.nc')]).toEqual([true, true]);
  }, 20_000);

  it('첫 쪽에 짝마다의 수·묶은 방법·옮긴 가공·견주지 못한 까닭과 담지 않은 짝, 짝이 없는 파일을 적고 나머지는 새 쪽에', async () => {
    await start();
    await both(BEFORE, AFTER);
    expect([progress(), (body().querySelector('select[aria-label="작업 시트"]') as HTMLSelectElement).value]).toEqual(['담을 짝 8개 · 인쇄하면 약 15쪽', 'after']);
    const paper = await print('changed', 'after');
    expect(document.body.classList.contains('has-sheet')).toBe(true);
    const rows = cover(paper);
    expect(rows.map((r) => [r[1], r[2], r[4], r[5]])).toEqual([
      ['BAD.nc', '', '', ''],
      ['BR-1.nc + BR-2.nc → BR.nc', '차례로 이음', '1', ''],
      ['IN.nc', '', '1', ''],
      ['MAIN.nc', '함께 읽은 파일: O9001.nc', '1', ''],
      ['OP10.nc', '', '1', '1'],
      ['OP20.nc', '', '1', '1'],
      ['side.mpr', '', '1', ''],
      ['TURN.nc', '', '1', ''],
    ]);
    expect(rows.map((r) => r[0])).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    // 589차: 짝 이름은 그 짝의 첫 쪽(차이표가 있으면 차이표)으로 가는 링크다. 쪽이 없는 짝(견주지 못한 것)은 링크가 아니다
    const links = [...paper.querySelectorAll('.set-list tbody tr')].map((r) => r.children[1]!.querySelector('a')?.getAttribute('href') ?? null);
    const goal = links.map((l) => l && paper.querySelector(l));
    expect([links[0], goal.slice(1).map((g) => g && `${g.className} ${g.querySelector('h1')!.textContent}`), paper.querySelectorAll('[id^="set-pair-"]').length]).toEqual([null, rows.slice(1).map((r) => `set-diff ${r[0]} · ${r[1]}`), 7]);
    expect(rows[0]![3]).toBe('견주지 못함: 부르는 프로그램을 찾지 못해 그릴 공구 경로가 없습니다. 주 프로그램과 부프로그램을 함께 고르십시오. · 바뀐 뒤 파일의 작업 시트를 싣지 못함 · 그릴 공구 경로를 찾지 못했습니다. 이동 명령(G0·G1·L 등)이 없는 프로그램일 수 있습니다. (해석 경고: 단위 코드(G20/G21)가 없어 mm로 봄)');
    const list = paper.querySelector('.set-list')!;
    expect([...list.querySelectorAll('.prop-group > p')].map((e) => e.textContent)).toEqual([
      '다른 프로그램 7개 · 같은 프로그램 2개 · 견주지 못한 파일 1개 · 짝이 없는 파일 1개 · 다른 파일로 옮긴 가공 1곳',
      '담은 짝 8개 · 담지 않은 같은 짝 2개',
    ]);
    expect([...list.querySelectorAll('.prop-group')].at(-1)!.textContent).toContain('GONE.nc');
    // 옮긴 가공은 빠진 쪽과 더해진 쪽 모두에, 목록의 글 그대로
    const line = rowsOf('다른 파일로 옮긴 가공')![0]!;
    const pairs = pairsOf(paper);
    const moved = [...pairs].filter(([, v]) => v.diff && [...v.diff.querySelectorAll('h3')].some((e) => e.textContent === '다른 파일로 옮긴 가공')).map(([k, v]) => [k, [...v.diff!.querySelectorAll('ul.warn-list li')].at(-1)!.textContent]);
    expect(moved).toEqual([['OP10.nc', line], ['OP20.nc', line]]);
    // 그림은 시트마다 하나(판재도), 짝을 놓을 때마다 비우고 끝나면 닫는다. 다음 인쇄 때 주소를 놓는다
    expect([paper.querySelectorAll('.set-job img').length, blobs, fake.state.shots.filter((s) => s !== 'clear')]).toEqual([7, { made: 7, freed: 0 }, ['light mm', 'light inch', 'light mm', 'light mm', 'light mm', 'light mm', 'light mm', 'dispose']]);
    window.dispatchEvent(new Event('beforeprint'));
    expect([blobs.freed, document.querySelector('body > .sheet'), document.body.classList.contains('has-sheet')]).toEqual([7, null, false]);
    // 화면의 자리 수는 연 문서(mm)의 것 그대로
    expect(fmtNum(0.12345)).toBe('0.123');
  });

  it('고른 짝만 담고, 담지 않은 다른 짝이 있다고 말한다. 시트를 넣지 않으면 차이표만', async () => {
    await start();
    await both(BEFORE, AFTER);
    choose('담을 짝', 'picked');
    expect([progress(), [...body().querySelectorAll('button')].find((b) => b.textContent === '짝마다 인쇄…')!.disabled]).toEqual(['담을 짝 0개', true]);
    const box = (name: string): HTMLInputElement => [...body().querySelectorAll('.group-item')].find((e) => e.querySelector('.name > span')?.textContent === name)!.querySelector('input')!;
    for (const n of ['TURN.nc', 'SAME.nc', 'NEAR.nc']) box(n).click();
    box('NEAR.nc').click();
    const paper = await print('picked', 'none');
    expect([cover(paper).map((r) => [r[1], r[3]]), paper.children.length, blobs.made]).toEqual([[['SAME.nc', '같음'], ['TURN.nc', '차이 1곳']], 2, 0]);
    expect(paper.querySelector('.set-list')!.textContent).toContain('담은 짝 2개 · 담지 않은 짝 8개(그 가운데 다르거나 견주지 못한 짝 7개)');
    // 짝을 열었다 돌아와도 고른 것이 남는다
    await openRow('TURN.nc');
    await back();
    expect([progress(), box('SAME.nc').checked, box('NEAR.nc').checked]).toEqual(['담을 짝 2개 · 인쇄하면 약 2쪽', true, false]);
  });

  it('깎는 양을 싣게 하면 시트마다 그 프로그램을 깎은 것을 공구 표 밑에 넣고, 재는 만큼을 말한다. 시트가 없으면 고를 수 없다(633차)', async () => {
    const app = await start();
    const cut: string[] = [];
    const told: string[] = [];
    Object.assign(app, {
      simLoader: async () => ({
        loadApart: async (d: { name: string }, say: (n: number) => void) => {
          cut.push(d.name);
          say(40);
          told.push(progress());
          const e = document.createElement('p');
          e.textContent = `깎은 것 ${d.name}`;
          return [e];
        },
      }),
    });
    await both({ 'OP10.nc': prog(1, A), 'SAME.nc': prog(4, B) }, { 'OP10.nc': prog(1, A, drill(7)), 'SAME.nc': prog(4, B) });
    const box = (): HTMLInputElement => [...body().querySelectorAll('label')].find((l) => l.textContent === '깎는 양과 닿은 줄도 싣기')!.querySelector('input')!;
    choose('작업 시트', 'none');
    expect(box().disabled).toBe(true);
    const plain = await print('all', 'both');
    expect([cut, plain.textContent!.includes('깎은 것')]).toEqual([[], false]);
    box().click();
    const paper = await print('all', 'both');
    expect(cut).toEqual(['OP10.nc', 'OP10.nc', 'SAME.nc', 'SAME.nc']);
    expect(told.map((t) => t.split(' · ')[1])).toEqual(Array(4).fill('깎는 양을 재는 중 40%'));
    expect([...paper.querySelectorAll('.set-job')].map((x) => x.textContent!.split('깎은 것').length)).toEqual([2, 2, 2, 2]);
  });

  it('짝 하나를 읽지 못해도 나머지는 나오고, 그 짝과 까닭은 첫 쪽에 남는다. 그만두면 인쇄하지 않는다', async () => {
    await start();
    await both(BEFORE, AFTER);
    fake.state.broken = 'TURN.nc';
    const paper = await print('changed', 'after');
    const row = cover(paper).find((r) => r[1] === 'TURN.nc')!;
    expect([row[3], row[4]]).toEqual(['차이 1곳 · 차이표를 싣지 못함 · 바뀐 뒤 파일의 작업 시트를 싣지 못함 · 메모리가 모자랍니다.', '1']);
    expect([pairsOf(paper).has('TURN.nc'), pairsOf(paper).size]).toEqual([false, 6]);
    fake.state.broken = '';
    // 읽는 동안 그만두기: 워커를 끝내고, 버튼은 초점을 받을 수 있는 채로 돌아온다
    let go = (): void => {};
    fake.state.hold = new Promise((r) => (go = r));
    const [n, gone] = [papers.length, fake.state.disposed];
    const at = fake.state.opened.length;
    press('짝마다 인쇄…');
    await until(() => progress() === '견주는 중 1 / 8' && fake.state.opened.length > at);
    const [run, stop] = ['짝마다 인쇄…', '그만두기'].map((t) => [...body().querySelectorAll('button')].filter((b) => b.textContent === t && !b.hidden).at(-1)!);
    expect([run!.getAttribute('aria-disabled'), run!.disabled]).toEqual(['true', false]);
    run!.click();
    stop!.focus();
    stop!.click();
    expect([progress(), stop!.hidden, document.activeElement === run, run!.getAttribute('aria-disabled')]).toEqual(['담을 짝 8개 · 인쇄하면 약 15쪽', true, true, 'false']);
    go();
    fake.state.hold = null;
    await new Promise((r) => setTimeout(r));
    await new Promise((r) => setTimeout(r));
    expect([papers.length, fake.state.disposed > gone, toasts().filter((t) => t.includes('작업 시트')), document.querySelectorAll('body > [inert]').length]).toEqual([n, true, [], 0]);
    // 그만둔 뒤 다시 할 수 있다
    expect(cover(await print('changed', 'after')).length).toBe(8);
  });

  it('차이가 100곳을 넘으면 종이에는 처음 100곳과 남은 수를, 표에는 모두 적는다. 자리에서 지은 수는 짝의 수와 같다', async () => {
    const holes = (z: (i: number) => number): string => prog(1, { t: 2, l: Array.from({ length: 260 }, (_, i) => [`G0 X${i * 3}. Y${(i * 7) % 50}.`, 'Z2.', `G1 Z-${z(i)}. F150`, 'G0 Z50.']).flat() });
    await start();
    await both({ 'A.nc': holes(() => 5), 'B.nc': prog(2, A) }, { 'A.nc': holes((i) => (i % 2 ? 5 : 6)), 'B.nc': prog(2, A) });
    expect(status()).toBe('다른 프로그램 1개 · 같은 프로그램 1개');
    const paper = await print('changed', 'none');
    const count = Number(cover(paper)[0]![4]);
    expect(count).toBeGreaterThan(120);
    expect([paper.querySelectorAll('.set-diff ol > li').length, [...paper.querySelectorAll('.set-diff .hint')].map((e) => e.textContent).filter((t) => t!.startsWith('외'))]).toEqual([100, [`외 ${count - 100}곳은 「짝마다 CSV로 저장」한 표에 있습니다.`]]);
    expect((await csv('changed', 'none')).filter((l) => l.includes(',"차이",')).length).toBe(count);
  });
});

/** 짝마다 CSV로 저장한 글의 줄 */
async function csv(which: string, sheet: string): Promise<string[]> {
  let saved: Blob | null = null;
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const make = vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((saved = b as Blob), 'blob:csv'));
  choose('담을 짝', which);
  choose('작업 시트', sheet);
  press('짝마다 CSV로 저장');
  await until(() => saved && !progress().includes('중'));
  const name = (click.mock.contexts[0] as HTMLAnchorElement).download;
  click.mockRestore();
  make.mockRestore();
  expect(name).toBe('BEFORE-pairs.csv'.replace('BEFORE', name.replace(/-pairs\.csv$/, '')));
  const text = await new Promise<string>((r) => {
    const f = new FileReader();
    f.onload = () => r(new TextDecoder('utf-8', { ignoreBOM: true }).decode(f.result as ArrayBuffer));
    f.readAsArrayBuffer(saved!);
  });
  expect(text.startsWith('\ufeff"짝",')).toBe(true);
  return text.slice(1).split('\r\n');
}

describe('588차 여러 짝을 표 하나로 저장', () => {
  it('앞에 짝 이름을 더한 것 말고는 결과 CSV·공구 CSV·가공 CSV의 줄 그대로이고, 차이마다 한 줄이 종이의 글과 같다', async () => {
    const app = await start();
    await both(BEFORE, AFTER);
    const lines = await csv('all', 'both');
    const set = (app.doc!.compare as unknown as { set: Parameters<typeof setCsv>[0] & { moved: { lines: Parameters<typeof setCsv>[3] } } }).set;
    const old = setCsv(set, 'ko', [], set.moved.lines).slice(1).trimEnd().split('\r\n');
    const rows = lines.slice(0, lines.indexOf(''));
    const bare = (l: string): string => l.slice(l.indexOf(',') + 1);
    expect(rows[0]).toBe(`"짝",${old[0]}`);
    // 견주지 못한 짝에는 시트를 싣지 못한 까닭이 더 붙는다. 옮긴 가공은 두 짝에 모두 있다
    const plain = rows.slice(1).filter((l) => !l.includes(',"차이",') && !l.startsWith('"BAD.nc"'));
    const want = old.slice(1).filter((l) => !l.startsWith('"BAD.nc"'));
    expect([plain.filter((l) => !want.includes(bare(l))), want.filter((l) => !plain.some((q) => bare(q) === l)), plain.length]).toEqual([[], [], want.length + 1]);
    expect(rows.filter((l) => l.startsWith('"BAD.nc"'))).toEqual([expect.stringContaining('바뀐 뒤 파일의 작업 시트를 싣지 못함')]);
    const paper = pairsOf(await print('all', 'none'));
    const told = [...paper].flatMap(([k, v]) => [...(v.diff?.querySelectorAll('ol > li') ?? [])].map((e) => `${k}|${[...e.querySelectorAll('.ln, .msg')].map((x) => x.textContent).join(' · ')}`));
    const cells = rows.filter((l) => l.includes(',"차이",')).map((l) => `${/^"([^"]*)"/.exec(l)![1]}|${/,"차이",,"'?([^"]*)",$/.exec(l)![1]}`);
    expect([cells, cells.length]).toEqual([told, 7]);
    // 공구 표와 가공 표
    const from = (head: string): string[] => {
      const at = lines.findIndex((l) => l.startsWith(`"짝","쪽",${head}`));
      const end = lines.indexOf('', at);
      return lines.slice(at, end);
    };
    const table = (name: string, text: string, kind: 'tools' | 'operations'): string[] => {
      const res = parseForView(name, bytesOf(text));
      setLengthUnits(res.scene.units);
      const t = tableCsv(createDoc(name, 0, res), kind, 'ko').slice(1).trimEnd().split('\r\n');
      setLengthUnits('mm');
      return t;
    };
    const [tools, ops] = [from('"번호","이름"'), from('"번호","가공"')];
    expect([tools[0], ops[0]]).toEqual([`"짝","쪽",${table('OP10.nc', BEFORE['OP10.nc']!, 'tools')[0]}`, `"짝","쪽",${table('side.mpr', BEFORE['side.mpr']!, 'operations')[0]}`]);
    for (const [n, kind, all] of [['OP10.nc', 'tools', tools], ['IN.nc', 'tools', tools], ['TURN.nc', 'tools', tools], ['side.mpr', 'operations', ops]] as const)
      expect(all.filter((l) => l.startsWith(`"${n}"`))).toEqual([...table(n, BEFORE[n]!, kind).slice(1).map((l) => `"${n}","바꾸기 전",${l}`), ...table(n, AFTER[n]!, kind).slice(1).map((l) => `"${n}","바뀐 뒤",${l}`)]);
    // 고친 짝을 되살리는 표가 아니다
    expect(readFixes(bytesOf(lines.join('\r\n')), [Object.keys(BEFORE), Object.keys(AFTER)])).toBeNull();
  });

  it('쉼표를 소수점으로 쓰는 언어는 칸을 ;로 나누고, 수식으로 읽힐 이름과 짝은 작은따옴표를 앞에 둔다', () => {
    const table = new PairsCsv('de');
    const file = (name: string) => ({ name, path: name, arrayBuffer: async () => new ArrayBuffer(0) });
    const row = { a: [file('=A1.nc')], b: [file('=A1.nc')], text: ['차이 1곳'], count: 1 } as unknown as Parameters<PairsCsv['add']>[0]['row'];
    const name = [fileText('=A1.nc')];
    for (const g of [table.add({ name, row, note: null, places: [['+ 줄 3 · 더해진 이동 1']], moved: [] }), table.sheet(name, [1, createDoc('=A1.nc', 0, parseForView('a.nc', bytesOf(prog(1, A))))])]) while (!g.next().done);
    const got = table.done({ only: [['x.nc'], []] }).join('').split('\r\n');
    expect(got.slice(1, 5)).toEqual(['"\'=A1.nc";"\'=A1.nc";;"다름";1;"차이 1곳";', '"\'=A1.nc";"\'=A1.nc";;"차이";;"\'+ 줄 3 · 더해진 이동 1";', ';"x.nc";;"바꾸기 전에만";;;', '']);
    expect(got[6]).toMatch(/^"'=A1\.nc";"바뀐 뒤";"T1";;;;-3;"0:\d+\.\d";\d+,\d;\d+(,\d)?;"mm"$/);
  });
});

describe('589차 고른 짝과 어림 쪽 수', () => {
  const box = (name: string): HTMLInputElement => [...body().querySelectorAll('.group-item')].find((e) => e.querySelector('.name > span')?.textContent === name)!.querySelector('input')!;
  const picked = (): string[] => [...body().querySelectorAll('.group-item')].filter((e) => e.querySelector('input')!.checked).map((e) => e.querySelector('.name > span')!.textContent!);
  const settled = async (n: number): Promise<void> => until(() => fake.state.opened.length >= n && $('#cmp-batch') && !status().includes('중'));

  it('설정을 바꾸거나 앞뒤를 바꾸거나 폴더를 다시 골라도 고른 짝은 남고, 짝이 달라진 것만 풀며 몇 개인지 적는다', async () => {
    const app = await start();
    const old = { 'A.nc': prog(1, A), 'B.nc': prog(2, B), 'C.nc': prog(3, C), 'OLD.nc': prog(4, mill(57), mill(71)) };
    const now = { 'A.nc': prog(1, A, drill(7)), 'B.nc': prog(2, B), 'C.nc': prog(3, C, drill(9)), 'NEW.nc': prog(4, mill(57), mill(71), drill(3)) };
    await both(old, now);
    choose('담을 짝', 'picked');
    for (const n of ['A.nc', 'B.nc', 'OLD.nc → NEW.nc']) box(n).click();
    const want = ['A.nc', 'B.nc', 'OLD.nc → NEW.nc'];
    expect([picked(), progress()]).toEqual([want, '담을 짝 3개 · 인쇄하면 약 6쪽']);
    let n = fake.state.opened.length;
    app.setSettings({ ...app.settings, rapidFeedMm: 5000 });
    await settled(n + 6);
    expect([picked(), progress()]).toEqual([want, '담을 짝 3개 · 인쇄하면 약 6쪽']);
    n = fake.state.opened.length;
    press('앞뒤 바꾸기');
    await settled(n + 6);
    expect([picked(), progress()]).toEqual([['A.nc', 'B.nc', 'NEW.nc → OLD.nc'], '담을 짝 3개 · 인쇄하면 약 6쪽']);
    // 짝을 끊으면 그 짝만 풀린다. 고르기를 바꾸면 그 말은 지운다
    choose('지은 짝', [...body().querySelector<HTMLSelectElement>('select[aria-label="지은 짝"]')!.options].find((o) => o.text.startsWith('NEW.nc'))!.value);
    press('짝 끊기');
    await until(() => status().includes('짝이 없는 파일 2개') && !status().includes('중') && $('#cmp-batch'));
    expect([picked(), progress()]).toEqual([['A.nc', 'B.nc'], '담을 짝 2개 · 짝이 달라져 고른 것에서 뺀 짝 1개 · 인쇄하면 약 4쪽']);
    choose('담을 짝', 'all');
    expect(progress()).toBe('담을 짝 3개 · 인쇄하면 약 6쪽');
    choose('담을 짝', 'picked');
    box('C.nc').click();
    expect(progress()).toBe('담을 짝 3개 · 인쇄하면 약 6쪽');
  });

  it('어림 쪽 수는 차이 수와 공구 수로 늘고, 파일을 더 읽지 않는다', async () => {
    await start();
    const many = (tools: number, cuts: number, f: number): string => prog(1, ...Array.from({ length: tools }, (_, i): Op => ({ ...mill(i * 3), t: i + 1 })), ...Array.from({ length: cuts }, (_, i): Op => ({ l: [`G0 X${i}. Y${100 + i}.`, 'Z2.', `G1 Z-3. F${i % 2 ? 300 : f}`, 'G0 Z50.'] })));
    await both({ 'FEW.nc': many(2, 2, 300), 'TOOLS.nc': many(30, 2, 300), 'CUTS.nc': many(2, 120, 300) }, { 'FEW.nc': many(2, 2, 350), 'TOOLS.nc': many(30, 2, 350), 'CUTS.nc': many(2, 120, 350) });
    const n = fake.state.opened.length;
    choose('담을 짝', 'picked');
    const pages = (name: string, sheet: string): string => {
      choose('작업 시트', sheet);
      box(name).click();
      const t = progress();
      box(name).click();
      return t.split('약 ')[1]!;
    };
    // 첫 쪽 하나 + 차이표(40곳까지 한 쪽) + 시트(공구 18줄까지 한 쪽)
    expect(['FEW.nc', 'TOOLS.nc', 'CUTS.nc'].map((f) => ['none', 'after', 'both'].map((s) => pages(f, s)))).toEqual([['2쪽', '3쪽', '4쪽'], ['2쪽', '4쪽', '6쪽'], ['3쪽', '4쪽', '5쪽']]);
    expect(fake.state.opened.length).toBe(n);
  });

  it('없어진 파일에서 새 파일로 옮긴 가공은 첫 쪽과 표의 끝에 적는다', async () => {
    await start();
    await both({ 'A.nc': prog(1, A), 'GONE.nc': prog(2, B, mill(41), mill(53), drill(7)) }, { 'A.nc': prog(1, A, mill(97)), 'NEW.nc': prog(3, mill(62), mill(74), mill(86), drill(7)) });
    const line = rowsOf('다른 파일로 옮긴 가공')!;
    expect(line.length).toBe(1);
    const paper = await print('changed', 'none');
    const list = [...paper.querySelectorAll('.set-list .prop-group')];
    expect([list.at(-1)!.querySelector('h3')!.textContent, [...list.at(-1)!.querySelectorAll('li')].map((e) => e.textContent)]).toEqual(['다른 파일로 옮긴 가공', line]);
    expect([...list.at(-2)!.querySelectorAll('li')].map((e) => e.textContent)).toEqual(['GONE.nc 다른 파일로 옮겨 간 이동 1, 빠진 이동 9', 'NEW.nc 다른 파일에서 옮겨 온 이동 1, 더해진 이동 9']);
    const rows = await csv('changed', 'none');
    expect(rows.slice(rows.findIndex((l) => l.startsWith(',')))).toEqual([
      ',"GONE.nc",,"바꾸기 전에만",,"다른 파일로 옮겨 간 이동 1, 빠진 이동 9",',
      ',"NEW.nc",,"바뀐 뒤에만",,"다른 파일에서 옮겨 온 이동 1, 더해진 이동 9",',
      expect.stringMatching(/^,"GONE\.nc","NEW\.nc","옮긴 가공",,"GONE\.nc · 줄 \d+ → NEW\.nc · 줄 \d+ · T2 · 절삭 이동 1",$/),
      '',
    ]);
  });
});

describe('588차 설정과 단위', () => {
  it('기계 설정을 바꾸면 목록도 새 설정으로 다시 견준다. 바꾸지 않았으면 그대로 둔다', async () => {
    const app = await start();
    await both({ 'A.nc': prog(1, A), 'B.nc': prog(2, B) }, { 'A.nc': prog(1, A, drill(7)), 'B.nc': prog(2, B) });
    const [n, s] = [fake.state.opened.length, app.settings];
    app.setSettings({ ...s, rapidFeedMm: 5000 });
    await until(() => fake.state.opened.length >= n + 3 && status().includes('다른 프로그램'));
    expect([status(), fake.state.opened.slice(n)]).toEqual(['다른 프로그램 1개 · 같은 프로그램 1개', ['A.nc', 'A.nc', 'A.nc']]);
    const paper = await print('changed', 'after');
    expect(paper.querySelector('.set-job .sheet-note')!.textContent).toContain('급속 속도 5,000 mm/분');
  });

  it('기본 단위를 바꿔 다시 읽으면 길이 글의 자리도 그 단위로 바뀐다', async () => {
    const app = await start();
    await app.openFiles([new File([prog(1, A).replace('G21 ', '')], 'u.nc')]);
    expect(fmtNum(0.12345)).toBe('0.123');
    await app.reparse({ units: 'inch' });
    expect([app.doc!.scene.units, fmtNum(0.12345)]).toEqual(['inch', '0.1235']);
    await app.reparse({ units: 'mm' });
    expect(fmtNum(0.12345)).toBe('0.123');
  });
});

describe('588차 다섯 언어', () => {
  it('견주기 탭과 종이의 앱 글은 네 언어 모두 옮겨지고 한국어가 남지 않는다(견주지 못한 까닭까지)', async () => {
    const left: string[] = [];
    let seen = 0;
    // 꼴마다 하나씩: 옮긴 가공, 이은 것, 돌린 면, 견주지 못하는 것, 짝이 없는 것
    const some = (f: Files): Files => Object.fromEntries(Object.entries(f).filter(([n]) => /^(OP|BR|TURN|BAD|GONE)/.test(n)));
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) {
      history.replaceState(null, '', `/opencad-nc/${lang}/`);
      const app = await start();
      const dispose = await installLocalization(document.getElementById('app')!);
      try {
        const say = (t: string): string => translate(t, lang);
        // 589차: 없어진 파일에서 새 파일로 옮긴 것과, 새 파일 가운데 읽을 수 없는 것
        await both({ ...some(BEFORE), 'GONE.nc': prog(11, mill(97), mill(110), mill(122), mill(134)) }, { ...some(AFTER), 'NEW.nc': prog(13, mill(97), mill(150), mill(162), mill(174)), 'ODD.nc': 'O14\nM98 P7778\nM30\n' });
        const look = (root: Element): void => {
          const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            if (n.parentElement!.closest('[translate="no"]')) continue;
            seen++;
            if (/[가-힣]/.test(n.nodeValue!)) left.push(`${lang}: ${n.nodeValue}`);
          }
        };
        fake.state.broken = 'TURN.nc';
        for (const [which, sheet] of [['all', 'after'], ['picked', 'none']] as const) {
          const n = papers.length;
          choose(say('담을 짝'), which);
          choose(say('작업 시트'), sheet);
          if (which === 'picked') [...body().querySelectorAll<HTMLElement>('.group-item input')].slice(0, 2).forEach((e) => e.click());
          await new Promise((r) => setTimeout(r));
          look(body());
          press(say('짝마다 인쇄…'));
          await until(() => papers.length > n);
          look(papers.at(-1)!);
          // 섞은 글의 칸(translate=no)까지: 견본의 파일 이름에는 한글이 없다. 쌍점은 사전의 꼴
          const first = papers.at(-1)!.querySelector('.set-list')!.textContent!;
          if (/[가-힣]/.test(first)) left.push(`${lang} 첫 쪽: ${first}`);
          if (which === 'all') expect(first).toContain(translate('견주지 못함: \ue000', lang, true).replace('\ue000', ''));
        }
        await until(() => !/\d \/ \d/.test(progress()));
        // 표의 짝이 없는 파일 줄(589차 — 옮긴 수와 읽지 못한 까닭)
        const set = (app.doc!.compare as unknown as { set: Parameters<typeof setCsv>[0] }).set;
        const table = setCsv(set, lang);
        if (/[가-힣]/.test(table)) left.push(`${lang} 표: ${table}`);
        expect(table.split('\r\n').filter((l) => /^"(GONE|NEW|ODD)/.test(l) && !/,,"",$/.test(l)).length).toBe(3);
      } finally {
        dispose();
      }
    }
    history.replaceState(null, '', '/');
    expect([left, seen > 1500]).toEqual([[], true]);
    // 화면에 띄우기 어려운 글
    const rare = ['작업 시트를 만들지 못했습니다: 메모리가 모자랍니다.', '담은 짝 1개 · 담지 않은 같은 짝 1,234개', '외 1,234곳은 「짝마다 CSV로 저장」한 표에 있습니다.', '차례로 이음 · 함께 읽은 파일: \ue000, \ue001', '살필 것 3'];
    expect(['en', 'de', 'ja', 'zh-CN'].flatMap((l) => rare.map((t) => translate(t, l, true)).filter((t) => /[가-힣]/.test(t)))).toEqual([]);
  }, 20_000);
});
