// @vitest-environment jsdom
/**
 * 596차: 한 파일에 이어 적은 두 물림을 나눠 목표 모양과 견주는 화면(src/app/target-ui.ts)과, 프로그램과 목표 모양을 함께 끌어 놓기(app.ts openGoals · notices.ts).
 * 나눌 자리의 목록 · 줄 번호 · 둘째 파일과 하나만 · 뒤집지 않은 멈춤 · 빈 쪽 · 다시 읽기 · 기다리는 동안 바뀌는 입력 · 다섯 언어. 셈의 답은 tests/split596.test.ts가 본다
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const cam0 = { target: [30, 20, 0], yaw: -0.8, pitch: 0.6, distance: 300, projection: 'perspective', fovY: 0.8 };
  const state = { scenes: [] as unknown[], cam: cam0 as unknown, flown: [] as unknown[], onPick: null as ((p: unknown) => void) | null, opened: [] as [string, object, string[]][], closed: 0, gate: null as Promise<void> | null };
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePointCount = 0;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    scene: unknown = null;
    fitBounds = { min: [0, 0, -5], max: [60, 40, 5] };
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
      fake.state.opened.push([name, opts as object, extra.map((f) => f.name)]);
      await fake.state.gate;
      if (name.startsWith('bad')) throw new Error('NC 파일이 아닙니다');
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
    dispose(): void {
      fake.state.closed++;
    }
  }
  return { ParseWorkerClient };
});

import { translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { TOOLS_KEY } from '../../src/app/faces';
import { installLocalization } from '../../src/app/i18n';
import { RecentStore } from '../../src/app/recent';
import { gridFor } from '../../src/sim/grid';
import type { ShapeInput } from '../../src/sim/shape';
import type { ShapeReply, StlAsk } from '../../src/sim/shape-protocol';
import { binary, boxes, type Tri } from '../stl-parts';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';
import { shapeAnswers } from './shape-answers';

useSimTimers();

/** 워커 대신: hold면 그 물음을 붙들어 두고 finish()에서 답한다 */
class ShapeWorker {
  static all: ShapeWorker[] = [];
  static hold: 'stl' | 'cut' | null = null;
  /** 긴 변의 칸 수 */
  static cells = 20;
  onmessage: ((ev: { data: ShapeReply }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  dead = false;
  input: ShapeInput | null = null;
  /** 처음 맡은 견주기(601차: 나누지 않은 답이 파먹었으면 그 뒤에 나눠 깎아 볼 것이 더 온다) */
  first: ShapeInput | null = null;
  finish: (() => void) | null = null;
  private readonly job = shapeAnswers((data) => this.dead || this.onmessage?.({ data }));
  constructor(_url: URL, o: { name: string }) {
    if (o.name === 'opencad-nc-shape') ShapeWorker.all.push(this);
    else this.dead = true;
  }
  postMessage(ask: ShapeInput | StlAsk): void {
    if (this.dead) return;
    const run = (): void => {
      this.finish = null;
      if (this.dead) return;
      if ('stl' in ask) return void this.job(ask);
      const s = ask.spec;
      void this.job({ ...ask, spec: gridFor({ min: [s.x0, s.y0, s.bottom], max: [s.x0 + (s.nx - 1) * s.dx, s.y0 + (s.ny - 1) * s.dy, s.top] }, ShapeWorker.cells) });
    };
    if (!('stl' in ask)) (this.input = ask), (this.first ??= ask);
    this.finish = run;
    if (ShapeWorker.hold !== ('stl' in ask ? 'stl' : 'cut')) run();
  }
  terminate(): void {
    this.dead = true;
  }
}
const newest = (): ShapeWorker => ShapeWorker.all[ShapeWorker.all.length - 1]!;

/** 60 × 40 × 20 판: 위에 X로 가로지른 홈(y 8~12, 깊이 3), 아래에 Y로 가로지른 홈(x 18~22, 깊이 4)과 y 34 너머의 단(깊이 2) */
const PART = boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0], [18, 0, -20, 22, 40, -16, 0], [0, 34, -20, 60, 40, -18, 0]]);
const TOOLS = { 1: { kind: 'flat', diameter: 10 }, 2: { kind: 'flat', diameter: 4 } };
const BLK = 'BLK FORM 0.1 Z X+0 Y+0 Z-20\nBLK FORM 0.2 X+60 Y+40 Z+0\n';
const cut = (t: number, z: number, x0: number, y0: number, x1: number, y1: number): string => `TOOL CALL ${t} Z S2000\nL X${x0} Y${y0} Z+5 R0 FMAX\nL Z${z} F200\nL X${x1} Y${y1}\nL Z+50 R0 FMAX\n`;
const heid = (...parts: string[]): string => `BEGIN PGM A MM\n${BLK}${parts.join('')}M30\nEND PGM A MM\n`;
const TOP = cut(2, -3, -5, 10, 65, 10);
/** 아래쪽: 홈(deep)과 단 */
const low = (deep = -4): string => cut(2, deep, 20, -5, 20, 45) + cut(1, -2, -8, 1, 68, 1);
const UNDER = heid(low());
const FLIP = 'STOP M5 ; FLIP\n';
/** 한 파일에 이어 적은 두 물림 */
const ONE = heid(TOP, FLIP, low());
/** 칩을 치우려고 한 번 더 멈춤 */
const CHIPS = heid(cut(2, -1.5, -5, 10, 65, 10), 'STOP M5 ; CHIPS\n', TOP, FLIP, low());
const bytes = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;

async function until(ok: () => unknown, ms = 4000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r));
  }
  return true;
}
const $ = <T extends HTMLElement>(q: string): T | null => document.querySelector<T>(q);
const says = (): string => $('#shape-status')?.textContent ?? '';
const why = (): string[] => [...document.querySelectorAll('.shape-why li')].map((e) => e.textContent!);
const button = (text: string): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>('.panel-body button')].find((b) => b.textContent === text);
const press = (text: string): void => button(text)!.click();
const places = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#cmp-shape [data-shape]')];
const ready = (): boolean => /같습니다|다릅니다|않습니다|못했습니다|고치십시오|않았습니다/.test(says());
const pickOf = (id: string): HTMLSelectElement => $<HTMLSelectElement>(`#${id}`)!;
const set = (el: HTMLInputElement | HTMLSelectElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const moves = (id: string): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>(`#${id}-move input`)];
const shifts = (id: string): string => moves(id).map((el) => el.value).join();
const SAME = '위와 아래에서 보이는 면이 목표 모양과 같습니다.';
const ADD = '아래에서 깎는 프로그램 더하기…';

function start(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
function choose(open: string, ...files: [string, ArrayBuffer][]): HTMLInputElement {
  press(open);
  const input = $<HTMLInputElement>('.panel-body input[type=file]')!;
  Object.defineProperty(input, 'files', {
    value: files.map(([name, data]) => {
      const file = new File([], name);
      Object.defineProperty(file, 'arrayBuffer', { value: async () => data.slice(0) });
      return file;
    }),
  });
  input.dispatchEvent(new Event('change'));
  return input;
}
/** 문서를 열고 목표 모양을 고른다 */
async function openPart(part: readonly Tri[] = PART, text = ONE, app = start(), lang = 'ko'): Promise<NcViewerApp> {
  expect(await app.openBuffer(text.startsWith('%') ? 'one.nc' : 'one.h', bytes(text))).toBe(true);
  app.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  const open = translate('목표 모양(STL·3MF·OBJ)과 견주기…', lang);
  expect(await until(() => button(open))).toBe(true);
  choose(open, ['part.stl', binary(part)]);
  return app;
}
const spots = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('#split-spots button')];
const chosen = (): (string | null)[] => spots().map((b) => b.getAttribute('aria-current'));
const line = (): HTMLInputElement => $<HTMLInputElement>('#split-line')!;
const hints = (): string[] => [...document.querySelectorAll('.panel-body .hint')].map((e) => e.textContent!);
const about = (label: string): string | undefined => [...document.querySelectorAll('.panel-body .prop-row')].find((e) => e.querySelector('.k')?.textContent === label)?.querySelector('.v')?.textContent ?? undefined;
/** 나눈 자리에서 견준 것이 끝났다 */
const divided = (): boolean => !!pickOf('stl2-up') && ready();
const WRONG = '뒤집어 물린 자리가 아닌 것으로 보여 견준 결과를 보이지 않습니다. 나눈 자리 뒤를 뒤집어 깎으면 목표 모양을 파먹고, 뒤집지 않고 그대로 깎으면 파먹지 않고 남은 살을 깎아 냅니다.';
const NONE = '고른 자리에서 나눌 수 없어 견주지 않았습니다. 다른 자리를 고르거나 나누지 말고 견주십시오.';
const korean = (): string[] => {
  const body = $('.panel-body')!;
  const out = [...body.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')!);
  const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!n.parentElement!.closest('[data-i18n-skip]')) out.push(n.textContent!);
  return out.filter((t) => /[가-힣]/.test(t));
};

beforeAll(async () => {
  await import('../../src/app/panel-info');
  await import('../../src/app/sim');
  await import('../../src/app/notices');
  await import('../../src/app/target-ui');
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
  vi.stubGlobal('Worker', ShapeWorker);
  ShapeWorker.all = [];
  ShapeWorker.hold = null;
  ShapeWorker.cells = 20;
  Object.assign(fake.state, { scenes: [], cam: fake.cam0, flown: [], opened: [], closed: 0, gate: null });
  localStorage.clear();
  localStorage.setItem(TOOLS_KEY, JSON.stringify(TOOLS));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('596차 한 파일에 이어 적은 두 물림을 나눠 견주기', () => {
  it('고른 자리에서 나누면 두 파일로 견준 것과 같고, 둘째 파일과 나눈 자리는 하나만 쓴다', async () => {
    await openPart();
    expect(await until(ready)).toBe(true);
    // 나누기 전에는 아래쪽 홈과 단도 위에서 깎은 것이다
    expect([says().includes('다릅니다'), spots().map((b) => b.textContent)]).toEqual([true, ['줄 9 · STOP M5 ; FLIP · 앞 T2 → 뒤 T2']]);
    spots()[0]!.click();
    expect(says()).toBe('깎은 모양을 견주려고 준비하는 중…');
    expect(await until(divided)).toBe(true);
    expect([says(), why(), chosen(), about('나눈 자리'), about('나눈 이동'), shifts('stl2'), newest().input!.flip]).toEqual([SAME, [], ['true'], '줄 9 · STOP M5 ; FLIP', '앞 3개 · 뒤 8개', '0,40,-20', true]);
    // 이 문서를 나눈 것이라 파일을 읽지 않는다
    expect(fake.state.opened.map(([name]) => name)).toEqual(['one.h']);
    // 둘째 파일을 고르면 나눈 자리는 비운다
    choose(ADD, ['under.h', bytes(heid(low(-4.1)))]);
    expect(await until(() => says() === '목표 모양과 1곳에서 다릅니다.' || (divided() && about('파일')))).toBe(true);
    expect([about('파일'), about('나눈 자리'), chosen()]).toEqual(['under.h', undefined, [null]]);
    // 나눈 자리를 고르면 파일은 뺀다
    spots()[0]!.click();
    expect(await until(() => says() === SAME)).toBe(true);
    expect([about('파일'), about('나눈 자리'), button('이 프로그램 빼기'), button(ADD) !== undefined]).toEqual([undefined, '줄 9 · STOP M5 ; FLIP', undefined, true]);
    press('나누지 않기');
    expect(await until(() => ready() && !pickOf('stl2-up'))).toBe(true);
    expect([about('나눈 자리'), newest().first!.flip, chosen()]).toEqual([undefined, undefined, [null]]);
  });

  it('줄 번호로 나누고, 이동이 없는 줄 · 여러 번 지나는 줄 · 빈 쪽 · 받지 않는 값은 그렇다고 말한다', async () => {
    const text = heid(TOP, 'CALL LBL 1\n', low(), 'CALL LBL 1\n').replace('END PGM', 'LBL 1\nL Z+60 R0 FMAX\nLBL 0\nEND PGM');
    const app = await openPart(PART, text);
    expect(await until(ready)).toBe(true);
    const at = text.split('\n').indexOf('CALL LBL 1') + 1;
    expect([spots(), hints().includes('멈춤이나 작업 좌표계가 바뀌는 자리가 없습니다. 줄 번호로 나누십시오.')]).toEqual([[], true]);
    // 부르는 줄에는 이동이 없다: 이동이 있는 다음 줄부터
    set(line(), String(at));
    expect(await until(divided)).toBe(true);
    expect([says(), hints().filter((t) => t.includes('이동이 없어'))]).toEqual([SAME, [`줄 ${at}에는 이동이 없어 이동이 있는 줄 ${at + 2}부터 나눴습니다.`]]);
    // 부프로그램 안의 줄: 두 번 지난다. 두 번째는 뒤에 절삭이 없다
    const inner = text.split('\n').indexOf('L Z+60 R0 FMAX') + 1;
    set(line(), String(inner));
    expect(await until(() => says() === SAME && $('#split-nth'))).toBe(true);
    set($<HTMLInputElement>('#split-nth')!, '2');
    expect(await until(() => says() === NONE)).toBe(true);
    expect($('#stl2-why')!.textContent).toBe('나눈 자리 뒤에 깎는 이동이 없습니다. 더 앞의 자리를 고르십시오.');
    set(line(), '5');
    expect(await until(() => $('#stl2-why')?.textContent === '나눈 자리 앞에 깎는 이동이 없습니다. 더 뒤의 자리를 고르십시오.' && says() === NONE)).toBe(true);
    const n = ShapeWorker.all.length;
    for (const [v, t] of [['1.5', '120처럼 줄 번호를 넣으십시오.'], [String(text.split('\n').length + 9), '그 줄부터 끝까지 이동이 없습니다. 더 앞의 줄을 넣으십시오.']] as const) {
      set(line(), v);
      expect($('.panel-body')!.textContent).toContain(t);
    }
    expect(ShapeWorker.all.length).toBe(n);
    // 3D에서 고른 이동이면 그 이동을 지날 때
    const m = app.doc!.nc!.moves;
    const second = Array.from({ length: m.count }, (_, i) => i).filter((i) => m.line[i] === inner - 1)[1]!;
    app.selectLine(inner - 1, [second]);
    window.opencadApp!.setPanelTab('info');
    window.opencadApp!.setPanelTab('cmp');
    set(line(), String(inner));
    expect(await until(() => about('나눈 자리') && $<HTMLInputElement>('#split-nth')?.value === '2')).toBe(true);
  });

  it('뒤집지 않고 멈춘 자리를 고르면 답 대신 무엇을 볼지 말한다. 진짜로 뒤집은 쪽이 파먹은 것은 그대로 보인다', async () => {
    await openPart(PART, CHIPS);
    expect(await until(ready)).toBe(true);
    expect(spots().map((b) => b.textContent!.split(' · ')[1])).toEqual(['STOP M5 ; CHIPS', 'STOP M5 ; FLIP']);
    spots()[0]!.click();
    expect(await until(() => pickOf('stl2-up') && says() === WRONG)).toBe(true);
    expect([places(), chosen()]).toEqual([[], ['true', null]]);
    press('그래도 견준 결과 보기');
    expect([says().includes('다릅니다'), places().length > 0, document.activeElement?.closest('#cmp-shape')]).toEqual([true, true, null]);
    spots()[1]!.click();
    expect(await until(() => says() === SAME)).toBe(true);
    // 한쪽만 깎는 프로그램의 멈춤
    const flat = boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0]]);
    await openPart(flat, heid(cut(2, -1.5, -5, 10, 65, 10), 'STOP\n', TOP));
    expect(await until(ready)).toBe(true);
    expect(says()).toBe('위에서 보이는 면이 목표 모양과 같습니다.');
    spots()[0]!.click();
    expect(await until(() => pickOf('stl2-up') && says() === WRONG)).toBe(true);
    // 뒤집은 쪽이 0.1 더 깊다: 그대로 깎아도 파먹으므로 뒤집은 자리가 맞다
    await openPart(PART, heid(TOP, FLIP, low(-4.1)));
    expect(await until(ready)).toBe(true);
    spots()[0]!.click();
    expect(await until(divided)).toBe(true);
    expect([says(), places().map((b) => b.textContent!.split(' · ')[0])]).toEqual(['목표 모양과 1곳에서 다릅니다.', ['아래에서 파먹은 곳 0.1 mm']]);
    // 뒤쪽의 원점이 옆에 있으면 뒤집지 않고 깎는 길은 허공을 지난다: 파먹지 않는다고 뒤집지 않은 것이 아니다
    const aside = 'BLK FORM 0.1 Z X+100 Y+0 Z-20\nBLK FORM 0.2 X+160 Y+40 Z+0\n';
    await openPart(PART, heid(TOP, FLIP, aside, cut(2, -4.1, 120, -5, 120, 45), cut(1, -2, 92, 1, 168, 1)));
    expect(await until(ready)).toBe(true);
    spots()[0]!.click();
    expect(await until(divided)).toBe(true);
    expect([says(), places().map((b) => b.textContent!.split(' · ')[0])]).toEqual(['목표 모양과 1곳에서 다릅니다.', ['아래에서 파먹은 곳 0.1 mm']]);
  });

  /** G-code는 소재를 적지 않으므로 깎기 탭에서 정한 것으로 */
  const line2 = (t: number, z: number, x0: number, y0: number, x1: number, y1: number): string => `T${t} M6\nG0 X${x0} Y${y0}\nZ5\nG1 Z${z} F200\nG1 X${x1} Y${y1}\nG0 Z5\n`;
  const [gTop, gLow] = [line2(2, -3, -5, 10, 65, 10), line2(2, -4, 20, -5, 20, 45) + line2(1, -2, -8, 1, 68, 1)];
  const stocked = (app: NcViewerApp): void => void vi.spyOn(app, 'simPick').mockReturnValue({ want: null, ownStock: () => ({ min: [0, 0, -20], max: [60, 40, 0] }) } as never);

  it('M30 뒤의 둘째 프로그램은 그 줄부터 다시 읽고, 다른 설정으로 다시 읽으면 고른 자리를 다시 찾는다', async () => {
    const app = start();
    stocked(app);
    await openPart(PART, `%\nO1\nG21 G90 G17\n${gTop}M30\n%\n%\nO2\nG21 G90 G17 G55\n${gLow}M30\n%\n`, app);
    expect(await until(ready)).toBe(true);
    expect(spots().map((b) => b.textContent)).toEqual(['줄 13 · O2 · 앞 프로그램이 끝난 다음의 프로그램']);
    spots()[0]!.click();
    expect(await until(divided)).toBe(true);
    expect([fake.state.opened.at(-1)![0], (fake.state.opened.at(-1)![1] as { from?: number }).from, about('나눈 이동')]).toEqual(['one.nc', 12, undefined]);
    for (const [k, v] of ['0', '40', '-20'].entries()) set(moves('stl2')[k]!, v);
    expect(await until(() => says() === SAME)).toBe(true);
    // 다시 읽은 문서에도 그 줄에 둘째 프로그램이 있다
    const n = fake.state.opened.length;
    await app.reparse({ units: 'mm' });
    expect(await until(() => fake.state.opened.length === n + 2 && says() === SAME)).toBe(true);
    // #3006은 Fanuc의 멈춤이다. 다른 형식으로 읽으면 그 자리는 없다
    const stop = start();
    stocked(stop);
    await openPart(PART, `%\nO1\nG21 G90 G17 G54\n${gTop}#3006=1(FLIP)\n${gLow}M30\n%\n`, stop);
    expect(await until(ready)).toBe(true);
    spots()[0]!.click();
    expect(await until(divided)).toBe(true);
    await stop.reparse({ dialect: 'linuxcnc' });
    expect(await until(() => says() === NONE)).toBe(true);
    expect($('#stl2-why')!.textContent).toBe('다시 읽은 프로그램에서 나눈 자리를 찾지 못했습니다. 나눌 자리를 다시 고르십시오.');
  });

  it('기다리는 동안 나눌 자리나 다른 입력이 바뀌면 앞 답을 내지 않고 새 값으로 셈한다', async () => {
    ShapeWorker.cells = 12;
    await openPart(PART, CHIPS);
    expect(await until(ready)).toBe(true);
    const what = (w: ShapeWorker): string => JSON.stringify(w.input, (_k, v: unknown) => (ArrayBuffer.isView(v) ? Array.from(v as Float64Array) : v));
    let tried = 0;
    /** 자리 0(칩)에서 나눈 채로 견주다가 바꾼다: 파일을 읽을 때 · 셈할 때 · 뒤집지 않고 깎아 볼 때 */
    const runs: [string, () => void][] = [
      ['다른 자리', () => spots()[1]!.click()],
      ['줄 번호', () => set(line(), '16')],
      ['나누지 않기', () => press('나누지 않기')],
      ['둘째 프로그램', () => choose(ADD, ['under.h', bytes(UNDER)])],
      ['허용치', () => set(pickOf('stl-tol'), '0.2')],
      ['단위', () => set(pickOf('stl-unit'), 'inch')],
      ['아래쪽 돌림', () => set(pickOf('stl2-turn'), '2')],
      ['아래쪽 옮김', () => set(moves('stl2')[1]!, String(40 + 0.5 * ++tried))],
      ['공구 표', () => (localStorage.setItem(TOOLS_KEY, JSON.stringify({ ...TOOLS, 2: { kind: 'flat', diameter: 5 } })), window.opencadApp!.setPanelTab('info'), window.opencadApp!.setPanelTab('cmp'))],
    ];
    const bad: string[] = [];
    let seen = 0;
    // 입력마다 파일을 읽을 때 한 번, 셈할 때와 뒤집지 않고 깎아 볼 때를 번갈아 한 번
    for (const [k, [name, run]] of runs.entries())
      for (const stage of ['stl', k % 2 ? 'cut' : 'trial'] as const) {
        localStorage.setItem(TOOLS_KEY, JSON.stringify(TOOLS));
        set(pickOf('stl-unit'), 'mm');
        set(pickOf('stl-tol'), '0.05');
        ShapeWorker.hold = stage === 'stl' ? 'stl' : 'cut';
        const n = ShapeWorker.all.length;
        spots()[0]!.click();
        if (!(await until(() => ShapeWorker.all.length > n && newest().finish))) {
          bad.push(`${stage} ${name}: 붙들지 못함`);
          continue;
        }
        const held = newest();
        if (stage === 'trial') {
          const first = held.input;
          held.finish!();
          if (!(await until(() => held.finish && held.input !== first))) bad.push(`${stage} ${name}: 뒤집지 않고 깎아 보지 않음`);
        }
        const was = held.input && what(held);
        run();
        ShapeWorker.hold = null;
        if (name !== '공구 표' && !held.dead) bad.push(`${stage} ${name}: 앞 셈이 돌고 있음`);
        held.finish?.();
        if (!(await until(() => newest() !== held && newest().input && ready()))) bad.push(`${stage} ${name}: 다시 셈하지 않음(${says()})`);
        else if (was && what(newest()) === was) bad.push(`${stage} ${name}: 앞 값으로 셈함`);
        seen++;
      }
    expect(bad).toEqual([]);
    expect(seen).toBe(18);
    // 다른 목표 모양을 고르면 놓는 값도 나눈 자리도 처음부터다
    ShapeWorker.hold = 'cut';
    spots()[0]!.click();
    expect(await until(() => newest().finish)).toBe(true);
    const old = newest();
    choose('다른 목표 모양 고르기', ['top.stl', binary(boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0]]))]);
    ShapeWorker.hold = null;
    old.finish!();
    expect(await until(() => about('목표 모양') === 'top.stl' && ready())).toBe(true);
    expect([about('나눈 자리'), newest().first!.flip]).toEqual([undefined, undefined]);
  }, 20_000);

  it('둘째 프로그램을 다시 읽는 동안 다른 자리를 고르거나 끄거나 다른 문서를 열면 늦게 온 답을 버린다', async () => {
    const app = start();
    stocked(app);
    await openPart(PART, `%\nO1\nG21 G90 G17\n${gTop}M0\n${gLow}M30\n%\n%\nO2\nG21 G90 G17 G55\n${gLow}M30\n%\n`, app);
    expect(await until(ready)).toBe(true);
    expect(spots()).toHaveLength(2);
    let open = (): void => {};
    const hold = async (): Promise<void> => {
      fake.state.gate = new Promise((r) => (open = r));
      const n = fake.state.opened.length;
      spots()[1]!.click();
      expect(await until(() => fake.state.opened.length > n)).toBe(true);
    };
    await hold();
    spots()[0]!.click();
    open();
    expect(await until(divided)).toBe(true);
    expect([chosen(), about('나눈 이동')]).toEqual([['true', null], '앞 3개 · 뒤 8개']);
    await hold();
    press('나누지 않기');
    open();
    expect(await until(ready)).toBe(true);
    expect([pickOf('stl2-up'), newest().first!.flip]).toEqual([null, undefined]);
    await hold();
    const made = ShapeWorker.all.length;
    const next = app.openBuffer('c.h', bytes(ONE));
    open();
    expect(await next).toBe(true);
    expect(await until(() => ShapeWorker.all.length > made, 60)).toBe(false);
  });

  it('네 언어의 화면에 한국어가 남지 않는다', async () => {
    ShapeWorker.cells = 12;
    const left: string[] = [];
    const seen: string[] = [];
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) {
      history.replaceState(null, '', `/opencad-nc/${lang}/`);
      const app = start();
      const dispose = await installLocalization(document.getElementById('app')!);
      const check = async (): Promise<void> => {
        await vi.waitFor(() => expect(korean()).toEqual([])).catch(() => left.push(...korean().map((t) => `${lang}: ${t}`)));
      };
      try {
        const calls = heid(cut(2, -1.5, -5, 10, 65, 10), 'CALL LBL 1\n', TOP, 'CALL LBL 1\n', low()).replace('END PGM', 'LBL 1\nSTOP M5 ; FLIP\nLBL 0\nEND PGM');
        await openPart(PART, calls, app, lang);
        expect(await until(() => spots().length === 2 && $('#shape-paint'))).toBe(true);
        await check();
        spots()[0]!.click();
        expect(await until(() => button(translate('그래도 견준 결과 보기', lang)))).toBe(true);
        await check();
        seen.push(spots()[1]!.textContent!, says());
        // 줄 6이 첫 절삭이라 앞쪽이 빈다(597차: 줄 7은 앞에 절삭이 있어 스쳐 지나는 「여는 중」만 보였다)
        set(line(), '6');
        expect(await until(() => $('#stl2-why')?.textContent === translate('나눈 자리 앞에 깎는 이동이 없습니다. 더 뒤의 자리를 고르십시오.', lang))).toBe(true);
        await check();
        // M30 뒤의 프로그램에서 그리지 못한 줄은 그 글까지
        const next = start();
        stocked(next);
        await openPart(PART, `%\nO1\nG21 G90 G17\n${gTop}M30\n%\n%\nO2\nG21 G90 G17\nM98 P77\n${gLow}M30\n%\n`, next, lang);
        expect(await until(() => spots().length === 1 && why().length)).toBe(true);
        spots()[0]!.click();
        expect(await until(() => pickOf('stl2-up') && why().length)).toBe(true);
        seen.push(spots()[0]!.textContent!, ...why(), $('#stl2-range')!.parentElement!.querySelector('.prop-row .v')!.textContent!);
        await check();
      } finally {
        dispose();
      }
      for (const s of RARE) if (/[가-힣]/.test(translate(s, lang, true))) left.push(`${lang}: ${translate(s, lang, true)}`);
    }
    expect(left).toEqual([]);
    expect([seen.length, seen[18], seen[22], seen[23]]).toEqual([24, '第 28 行 · STOP M5 ; FLIP · 前 T2 → 后 T2 · 共 2 次中的第 2 次 · 调用处：第 15 行', '从下方切削的程序 · 第 15 行：M98 P77：未找到 O77 — 若在其他文件中，需一起打开才能读取', '第 13 行 · O2']);
  }, 20_000);
});

/** 화면에 한꺼번에 띄우기 어려운 글 */
const RARE = [
  NONE,
  '나눈 자리 뒤에 깎는 이동이 없습니다. 더 앞의 자리를 고르십시오.',
  '다시 읽은 프로그램에서 나눈 자리를 찾지 못했습니다. 나눌 자리를 다시 고르십시오.',
  '줄 12에는 이동이 없어 이동이 있는 줄 14부터 나눴습니다.',
  '앞 프로그램이 끝난 다음의 프로그램',
  '몇 번째 지날 때(모두 3번)',
  '1~3 사이의 수를 넣으십시오.',
  '120처럼 줄 번호를 넣으십시오.',
  '그 줄부터 끝까지 이동이 없습니다. 더 앞의 줄을 넣으십시오.',
  '멈춤이나 작업 좌표계가 바뀌는 자리가 없습니다. 줄 번호로 나누십시오.',
  '그리지 않거나 어림한 줄이 모두 12개입니다.',
];

describe('596차 프로그램과 목표 모양을 함께 끌어 놓기', () => {
  const fileOf = (name: string, data: ArrayBuffer): File => {
    const f = new File([data], name);
    const read = { value: async () => data.slice(0) };
    Object.defineProperty(f, 'arrayBuffer', read);
    Object.defineProperty(f, 'slice', { value: (a: number, b: number) => ({ arrayBuffer: async () => data.slice(a, b) }) });
    return f;
  };
  const drop = (...files: File[]): void => {
    const ev = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files, dropEffect: 'copy' } });
    window.dispatchEvent(ev);
  };
  const stl = fileOf('part.stl', binary(PART));
  const band = (): HTMLElement | null => $('[data-notice="goal"]');
  const said = (): string => [...document.querySelectorAll('.toast, .start-error, [role=alert]')].map((e) => e.textContent).join(' ');

  it('프로그램을 열고 견줄지 묻는다. 견주기를 누르면 견주고, 닫으면 그만이다', async () => {
    const app = start();
    drop(stl, fileOf('one.h', bytes(ONE)));
    expect(await until(band)).toBe(true);
    expect([app.state().docName, band()!.querySelector('.nt-text')!.textContent, app.doc!.job, app.doc!.compare]).toEqual(['one.h', '함께 놓은 part.stl을(를) 이 프로그램이 깎은 모양과 견줄까요?', null, undefined]);
    band()!.querySelector<HTMLButtonElement>('.mb-btn')!.click();
    expect(await until(ready)).toBe(true);
    expect([band(), about('목표 모양')]).toEqual([null, 'part.stl']);
    // 모르는 파일과 부프로그램이 섞여도 목표 모양만 가른다
    drop(fileOf('two.h', bytes(UNDER)), fileOf('photo.png', new Uint8Array(32).buffer), stl);
    expect(await until(() => app.state().docName === 'two.h' && band())).toBe(true);
    expect([said().includes('읽지 않은 파일: photo.png'), said().includes('part.stl')]).toEqual([true, false]);
    band()!.querySelector<HTMLButtonElement>('button:last-of-type')!.click();
    expect(band()).toBe(null);
  });

  it('목표 모양만 놓으면 연 프로그램과 견주고, 프로그램이 없거나 목표 모양이 여럿이면 무엇을 할지 말한다', async () => {
    const app = start();
    drop(stl);
    expect(await until(() => said().includes('part.stl: 목표 모양 파일입니다. 이 모양을 깎는 G-code나 Heidenhain 프로그램을 먼저 열거나 함께 놓으십시오.'))).toBe(true);
    expect(app.doc).toBe(null);
    drop(stl, fileOf('b.obj', bytes('v 0 0 0\n')), fileOf('one.h', bytes(ONE)));
    expect(await until(() => said().includes('목표 모양은 하나씩 견줍니다. 하나만 놓으십시오: part.stl, b.obj'))).toBe(true);
    expect([app.state().docName, band(), app.doc!.compare]).toEqual(['one.h', null, undefined]);
    drop(stl);
    expect(await until(() => about('목표 모양') === 'part.stl' && ready())).toBe(true);
    // 여는 사이 다른 파일을 열었으면 앞에 놓은 목표 모양을 새 문서에 붙이지 않는다
    let open = (): void => {};
    fake.state.gate = new Promise((r) => (open = r));
    drop(stl, fileOf('slow.h', bytes(ONE)));
    expect(await until(() => fake.state.opened.at(-1)![0] === 'slow.h')).toBe(true);
    fake.state.gate = null;
    drop(fileOf('late.h', bytes(UNDER)));
    open();
    expect(await until(() => app.state().docName === 'late.h')).toBe(true);
    await until(band, 60);
    expect([band(), app.doc!.goal]).toEqual([null, undefined]);
  });
});
