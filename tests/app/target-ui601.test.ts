// @vitest-environment jsdom
/**
 * 601차: 나누지 않고 견준 답에서 나누기로 데려가기(src/app/turn-hint.ts)와, 더한 파일 안에서 나누기의 화면(src/app/target-ui.ts).
 * 물림이 바뀐 것으로 보이는 자리의 글과 단추 · 말하지 않는 멈춤 · 기다리는 동안 바뀌는 입력과 실패 · 더한 파일의 자리 · 빼기 · 다시 읽기 · 다섯 언어. 셈의 답은 tests/turn-hint601.test.ts와 tests/setups601.test.ts가 본다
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
import { binary, boxes } from '../stl-parts';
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
  /** 맡긴 견주기의 수 */
  static cuts = 0;
  onmessage: ((ev: { data: ShapeReply }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  dead = false;
  input: ShapeInput | null = null;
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
    if (!('stl' in ask)) (this.input = ask), ShapeWorker.cuts++;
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
const ROUGH = cut(2, -2, -5, 10, 65, 10);
const fine = (z = -3): string => cut(2, z, -5, 10, 65, 10);
const LOW = cut(2, -4, 20, -5, 20, 45) + cut(1, -2, -8, 1, 68, 1);
/** 위를 황삭하고, 뒤집어 아래를 깎고, 다시 뒤집어 위를 정삭한다. 정삭 앞에 칩을 치우려고 한 번 더 멈춘다 */
const ONE = heid(ROUGH, 'STOP M5 ; FLIP\n', LOW, 'STOP M5 ; FLIP BACK\n', cut(2, -2.5, -5, 10, 65, 10), 'STOP M5 ; CHIPS\n', fine(-3.1));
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
const SAME = '위와 아래에서 보이는 면이 목표 모양과 같습니다.';
const [ADD_TOP, ADD_LOW] = ['위에서 깎는 프로그램 더하기…', '아래에서 깎는 프로그램 더하기…'];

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
/** 문서를 열고 목표 모양을 고르고 물림의 목록을 편다 */
async function openList(text = heid(ROUGH), app = start(), lang = 'ko', name = 'one.h'): Promise<NcViewerApp> {
  expect(await app.openBuffer(name, bytes(text))).toBe(true);
  app.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  const open = translate('목표 모양(STL·3MF·OBJ)과 견주기…', lang);
  expect(await until(() => button(open))).toBe(true);
  choose(open, ['part.stl', binary(PART)]);
  expect(await until(() => ($('#stl-many') as HTMLButtonElement | null)?.isConnected)).toBe(true);
  $('#stl-many')!.click();
  return app;
}
/** 「n번째 물림」의 묶음 */
const block = (n: number): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('.panel-body [aria-label]')].find((e) => e.getAttribute('aria-label') === `${n}번째 물림: 깎는 쪽`)?.closest<HTMLElement>('.prop-row')!.parentElement ?? undefined;
const named = (name: string): HTMLButtonElement => $<HTMLButtonElement>(`.panel-body button[aria-label="${name}"]`)!;
const sideOf = (n: number): HTMLSelectElement => $<HTMLSelectElement>(`.panel-body select[aria-label="${n}번째 물림: 깎는 쪽"]`)!;
/** 물림마다 [쪽, 파일이나 나눈 자리, 놓는 자리] */
const listed = (): string[] => {
  const out: string[] = [];
  for (let n = 1; block(n); n++) {
    const get = (k: string): string | undefined => [...block(n)!.querySelectorAll('.prop-row')].find((e) => e.querySelector('.k')?.textContent === k)?.querySelector('.v')?.textContent ?? undefined;
    out.push([sideOf(n).selectedOptions[0]!.textContent, get('나눈 자리') ?? get('파일') ?? '연 문서', get('목표 모양을 놓는 자리')].filter(Boolean).join(' / '));
  }
  return out;
};
const rowsOf = (): string[] => places().map((b) => b.textContent!);
const settled = async (n: number): Promise<void> => expect(await until(() => !!block(n) && !block(n + 1) && ready() && !hints().includes('여는 중'))).toBe(true);
const about = (label: string): string | undefined => [...document.querySelectorAll('.panel-body .prop-row')].find((e) => e.querySelector('.k')?.textContent === label)?.querySelector('.v')?.textContent ?? undefined;
const spots = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('#split-spots button')];
const hints = (): string[] => [...document.querySelectorAll('.panel-body .hint')].map((e) => e.textContent!);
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

const hint = (): string[] | null => ($('#shape-turns') ? [...$('#shape-turns')!.querySelectorAll('p, li, button')].map((e) => e.textContent!) : null);
const go = (): void => $('#shape-turns-go')!.click();
const SEEN = '이 파일 안에서 공작물을 뒤집어 다시 물린 것으로 보입니다. 아래 자리에서 나눠 저마다 앞부분의 반대쪽에서 깎은 것으로 보면 파먹은 곳이 없어지거나 크게 줄어듭니다.';
const ABOUT_X = '뒤집은 물림에서는 X축을 축으로 뒤집은 것으로 보고 목표 모양을 놓습니다. 실제로 물린 것과 다르면 나눈 뒤에 고치십시오.';
const TOP = fine();
/** 문서를 열고 목표 모양을 고른다(목록은 펴지 않는다) */
async function openPart(text: string, app = start(), lang = 'ko'): Promise<NcViewerApp> {
  expect(await app.openBuffer(text.startsWith('%') ? 'one.nc' : 'one.h', bytes(text))).toBe(true);
  app.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  const open = translate('목표 모양(STL·3MF·OBJ)과 견주기…', lang);
  expect(await until(() => button(open))).toBe(true);
  choose(open, ['part.stl', binary(PART)]);
  return app;
}
const asked = (): number => ShapeWorker.cuts;

describe('601차 나누기로 데려가기', () => {
  it('뒤집은 뒤가 파먹은 답이면 그 자리를 말하고, 누르면 손으로 나눈 것과 같은 답이 된다', async () => {
    await openPart(heid(TOP, 'STOP M5 ; FLIP\n', LOW));
    expect(await until(ready)).toBe(true);
    // 견준 답은 그대로 있고 그 위에 말한다
    expect([says().includes('다릅니다'), places().length > 0, hint()]).toEqual([true, true, [SEEN, '줄 9 · STOP M5 ; FLIP · 앞 T2 → 뒤 T2', '여기서 나눠 견주기', ABOUT_X]]);
    go();
    expect(await until(() => pickOf('stl2-up') && ready())).toBe(true);
    const got = [says(), about('나눈 자리'), moves('stl2').map((el) => el.value).join(), pickOf('stl2-up').value, hint()];
    expect(got).toEqual([SAME, '줄 9 · STOP M5 ; FLIP', '0,40,-20', '1', null]);
    press('나누지 않기');
    expect(await until(() => !pickOf('stl2-up') && ready())).toBe(true);
    expect(hint()?.[0]).toBe(SEEN);
    spots()[0]!.click();
    expect(await until(() => pickOf('stl2-up') && ready())).toBe(true);
    expect([says(), about('나눈 자리'), moves('stl2').map((el) => el.value).join(), pickOf('stl2-up').value, hint()]).toEqual(got);
  });

  it('여러 번 뒤집었으면 목록을 펴고 한 번에 나눈다. 칩을 치우려던 멈춤에서는 나누지 않는다', async () => {
    await openPart(ONE);
    expect(await until(ready)).toBe(true);
    expect(hint()!.slice(1, -1)).toEqual(['줄 9 · STOP M5 ; FLIP · 앞 T2 → 뒤 T2', '줄 20 · STOP M5 ; FLIP BACK · 앞 T1 → 뒤 T2', '이 자리들에서 나눠 견주기']);
    go();
    await settled(3);
    expect([listed(), rowsOf().map((t) => t.split(' · ')[0])]).toEqual([['위 / 연 문서', '아래 / 줄 9 · STOP M5 ; FLIP', '위 / 줄 20 · STOP M5 ; FLIP BACK / 1번째 물림과 같음'], ['위에서 파먹은 곳 0.1 mm']]);
  });

  it('물림이 바뀐 것으로 보이지 않으면 말하지 않고, 나눌 자리가 없으면 더 셈하지도 않는다', async () => {
    const told: unknown[] = [];
    const forms: [string, string, number][] = [
      ['멈춤이 없음', heid(TOP, cut(2, -3.4, -5, 10, 65, 10)), 1],
      // 602차: 파먹지 않아도 뒤집은 자리에 한 번 대어 본다. 깎아 보지는 않는다
      ['파먹지 않음', heid(ROUGH, 'STOP M5 ; CHIPS\n', TOP), 2],
      ['칩을 치운 뒤 정말로 파먹음', heid(ROUGH, 'STOP M5 ; CHIPS\n', cut(2, -3.4, -5, 10, 65, 10)), 5],
    ];
    for (const [name, text, most] of forms) {
      const was = asked();
      await openPart(text);
      expect(await until(ready)).toBe(true);
      if (hint() || asked() - was > most) told.push([name, hint(), asked() - was]);
    }
    expect(told).toEqual([]);
  });

  it('프로그램이 끝난 뒤에 더 적힌 프로그램이 있으면 견준 답에 들지 않았다고 말하고 거기서 나눈다', async () => {
    const line = (t: number, z: number, x0: number, y0: number, x1: number, y1: number): string => `T${t} M6\nG0 X${x0} Y${y0}\nZ5\nG1 Z${z} F200\nG1 X${x1} Y${y1}\nG0 Z5\n`;
    await openPart(`%\nO1\nG21 G90 G17\n${line(2, -3, -5, 10, 65, 10)}M30\n%\nO2\nG21 G90 G17\n${line(2, -4, 20, -5, 20, 45)}${line(1, -2, -8, 1, 68, 1)}M30\n%\n`);
    expect(await until(ready)).toBe(true);
    expect(hint()).toEqual(['이 프로그램이 끝난 뒤에 다른 프로그램이 더 적혀 있고, 견준 결과에는 들지 않았습니다. 공작물을 뒤집어 물려 이어 깎는 프로그램이면 거기서 나눠 함께 견주십시오.', '줄 12 · O2 · 앞 프로그램이 끝난 다음의 프로그램', '여기서 나눠 견주기']);
    go();
    expect(await until(() => pickOf('stl2-up') && ready())).toBe(true);
    expect([about('나눈 자리'), (fake.state.opened.at(-1)![1] as { from?: number }).from, hint()]).toEqual(['줄 12 · O2', 11, null]);
  });

  it('자리를 찾는 동안 입력이 바뀌면 처음부터 다시 하고, 깎아 보다가 실패하면 이미 견준 답을 보인다', async () => {
    ShapeWorker.cells = 12;
    ShapeWorker.hold = 'cut';
    await openPart(heid(TOP, 'STOP M5 ; FLIP\n', LOW));
    /** 붙든 셈을 하나 풀고 다음 것을 기다린다 */
    const next = async (): Promise<ShapeWorker> => {
      expect(await until(() => newest() && !newest().dead && newest().finish && newest().input)).toBe(true);
      const w = newest();
      const was = w.input;
      w.finish!();
      expect(await until(() => w.finish && w.input !== was)).toBe(true);
      return w;
    };
    const w = await next();
    expect([says(), hint(), !!w.input!.seats]).toEqual(['이 파일 안에서 물림이 바뀌었는지 보는 중…', null, true]);
    set(pickOf('stl-tol'), '0.2');
    expect(w.dead).toBe(true);
    // 워커가 실패를 알리거나 멈춰도 앞의 답은 맞다(602차: 자리에 대어 보다가, 그 자리에서 깎아 보다가)
    for (const how of ['알림', '멈춤']) {
      let again = await next();
      if (how === '멈춤') again = await next();
      expect(!!again.input!.seats).toBe(how === '알림');
      if (how === '알림') again.onmessage!({ data: { type: 'failed', why: '메모리가 모자랍니다' } });
      else again.onerror!(new Event('error', { cancelable: true }));
      expect(await until(ready)).toBe(true);
      expect([how, says().includes('다릅니다'), hint()]).toEqual([how, true, null]);
      set(pickOf('stl-tol'), how === '알림' ? '0.05' : '0.1');
    }
  });
});

describe('601차 더한 파일 안에서 나누기', () => {
  it('더한 파일의 자리를 누르면 그 파일 뒤에 물림이 하나 더 생기고, 줄은 그 파일의 것이다. 파일을 빼면 함께 빠진다', async () => {
    const app = await openList();
    await settled(1);
    choose(ADD_LOW, ['two.h', bytes(heid(LOW, 'STOP M5 ; FLIP BACK\n', fine(-3.1)))]);
    await settled(2);
    choose(ADD_TOP, ['last.h', bytes(heid(cut(2, -1, -5, 10, 65, 10)))]);
    await settled(3);
    // 나눌 자리가 있는 파일에만 묶음이 있다
    const inFile = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('#split2-spots button')];
    expect([inFile().map((b) => b.textContent), $('#split3-spots'), $('#split3-line'), $('#split2-spots')!.getAttribute('aria-label'), spots()]).toEqual([['줄 14 · STOP M5 ; FLIP BACK · 앞 T1 → 뒤 T2'], null, null, 'two.h · 나눌 자리', []]);
    inFile()[0]!.click();
    await settled(4);
    expect([listed(), rowsOf()]).toEqual([['위 / 연 문서', '아래 / two.h', '위 / 줄 14 · STOP M5 ; FLIP BACK / 1번째 물림과 같음', '위 / last.h / 1번째 물림과 같음'], [expect.stringMatching(/^위에서 파먹은 곳 0\.1 mm · .* · 3번째 물림\(위\) · two\.h · 줄 18 · L X65 Y10$/)]]);
    expect([inFile()[0]!.getAttribute('aria-current'), button('이 줄을 코드에서 보기'), hints().includes('이 프로그램을 빼면 이 파일에서 나눈 물림도 함께 빠집니다.')]).toEqual(['true', undefined, true]);
    // 같은 파일의 토막끼리는 차례를 바꾸지 못하고 다른 파일과는 바꾼다
    expect(['2번째 물림: 뒤로', '3번째 물림: 뒤로'].map((n) => named(n).disabled)).toEqual([true, false]);
    // 다시 읽어도 나눈 자리를 다시 찾는다
    const n = fake.state.opened.length;
    await app.reparse({ units: 'mm' });
    expect(await until(() => fake.state.opened.length === n + 3)).toBe(true);
    await settled(4);
    expect([listed()[2], rowsOf().length]).toEqual(['위 / 줄 14 · STOP M5 ; FLIP BACK / 1번째 물림과 같음', 1]);
    // 줄 번호로 하나 더, 그 자리를 다시 누르면 앞 토막에 이어진다
    set($<HTMLInputElement>('#split2-line')!, '10');
    await settled(5);
    expect(listed().slice(1, 4)).toEqual(['아래 / two.h', expect.stringMatching(/^위 \/ 줄 10 · /), expect.stringMatching(/^아래 \/ 줄 14 · /)]);
    named('3번째 물림: 여기서 나누지 않기').click();
    await settled(4);
    expect(listed()[2]).toBe('위 / 줄 14 · STOP M5 ; FLIP BACK / 1번째 물림과 같음');
    named('2번째 물림: 이 프로그램 빼기').click();
    await settled(2);
    expect(listed()).toEqual(['위 / 연 문서', '위 / last.h / 1번째 물림과 같음']);
  });

  it('나눈 파일을 다른 파일로 바꾸면 그 자리를 다시 찾고, 없거나 읽지 못하면 그렇다고 말한다', async () => {
    await openList();
    await settled(1);
    choose(ADD_LOW, ['two.h', bytes(heid(LOW, 'STOP M5 ; FLIP BACK\n', fine(-3.1)))]);
    await settled(2);
    $<HTMLButtonElement>('#split2-spots button')!.click();
    await settled(3);
    const swap = (name: string, text: string): void => {
      named('2번째 물림: 다른 프로그램 고르기').click();
      const input = $<HTMLInputElement>('.panel-body input[type=file]')!;
      const f = new File([], name);
      Object.defineProperty(f, 'arrayBuffer', { value: async () => bytes(text).slice(0) });
      Object.defineProperty(input, 'files', { value: [f] });
      input.dispatchEvent(new Event('change'));
    };
    // 고쳐서 다시 저장한 파일
    swap('two.h', heid(LOW, 'STOP M5 ; FLIP BACK\n', fine()));
    await settled(3);
    expect([says(), listed()[2]]).toEqual([SAME, '위 / 줄 14 · STOP M5 ; FLIP BACK / 1번째 물림과 같음']);
    swap('other.h', heid(LOW));
    await settled(3);
    expect([says(), hints().includes('다시 읽은 프로그램에서 나눈 자리를 찾지 못했습니다. 나눌 자리를 다시 고르십시오.')]).toEqual(['3번째 물림(위) · 고른 자리에서 나눌 수 없어 견주지 않았습니다. 다른 자리를 고르거나 이 물림을 빼십시오.', true]);
    swap('bad.h', 'x');
    await settled(3);
    expect(says()).toBe('2번째 물림(아래) · 읽지 못해 견주지 않았습니다. 다른 프로그램을 고르거나 이 물림을 빼십시오.');
    swap('two.h', heid(LOW, 'STOP M5 ; FLIP BACK\n', fine()));
    await settled(3);
    expect(says()).toBe(SAME);
    // 끝난 뒤의 프로그램이면 바꾼 파일에서 그 줄부터 다시 읽는다
    named('3번째 물림: 여기서 나누지 않기').click();
    await settled(2);
    const g = (t: string): string => t.replace(/TOOL CALL (\d) Z S2000/g, 'T$1 M6').replace(/^L (.*) R0 FMAX$/gm, 'G0 $1').replace(/^L /gm, 'G1 ');
    const low = `%\nO1\nG21 G90 G17\n${g(LOW)}M30\n%\n`;
    const two = (z: number): string => `${low}O2\nG21 G90 G17\n${g(fine(z))}M30\n%\n`;
    swap('two.nc', two(-3));
    await settled(2);
    $<HTMLButtonElement>('#split2-spots button')!.click();
    await settled(3);
    expect([says(), fake.state.opened.at(-1)![0], (fake.state.opened.at(-1)![1] as { from?: number }).from]).toEqual([SAME, 'two.nc', low.split('\n').length - 1]);
    swap('two.nc', two(-3.2));
    await settled(3);
    expect(rowsOf()).toEqual([expect.stringMatching(/^위에서 파먹은 곳 0\.2 mm .* · 3번째 물림\(위\) · two\.nc · 줄 \d+ · G1 X65 Y10$/)]);
  });
});

describe('601차 언어', () => {
  it('새 글이 네 언어의 화면에 한국어로 남지 않는다', async () => {
    ShapeWorker.cells = 12;
    const left: string[] = [];
    const seen: string[] = [];
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) {
      history.replaceState(null, '', `/opencad-nc/${lang}/`);
      const app = start();
      const dispose = await installLocalization(document.getElementById('app')!);
      const t = (s: string): string => translate(s, lang);
      const check = async (): Promise<void> => vi.waitFor(() => expect(korean()).toEqual([])).then(() => {}, () => void left.push(...korean().map((x) => `${lang}: ${x}`)));
      try {
        await openPart(ONE, app, lang);
        expect(await until(() => $('#shape-turns'))).toBe(true);
        await check();
        seen.push($('#shape-turns-go')!.textContent!, $('#shape-turns li')!.textContent!);
        go();
        expect(await until(() => $('#stl2-up') && $('#shape-paint'))).toBe(true);
        choose(t(ADD_LOW), ['two.h', bytes(heid(LOW, 'STOP M5 ; FLIP BACK\n', TOP))]);
        expect(await until(() => $('#split4-spots button') && $('#shape-paint'))).toBe(true);
        $<HTMLButtonElement>('#split4-spots button')!.click();
        expect(await until(() => $('#split4-spots button')?.getAttribute('aria-current') && $('#shape-paint'))).toBe(true);
        await check();
      } finally {
        dispose();
      }
      for (const s of RARE) if (/[가-힣]/.test(translate(s, lang, true))) left.push(`${lang}: ${translate(s, lang, true)}`);
    }
    expect(left).toEqual([]);
    expect(seen).toEqual([
      'Split at these places and compare', 'Line 9 · STOP M5 ; FLIP · before T2 → after T2',
      'An diesen Stellen teilen und vergleichen', 'Zeile 9 · STOP M5 ; FLIP · davor T2 → danach T2',
      'これらの位置で分けて比較', '行 9 · STOP M5 ; FLIP · 前 T2 → 後 T2',
      '在这些位置拆分并比较', '第 9 行 · STOP M5 ; FLIP · 前 T2 → 后 T2',
    ]);
  }, 20_000);
});

/** 화면에 한꺼번에 띄우기 어려운 글 */
const RARE = [
  '이 파일 안에서 물림이 바뀌었는지 보는 중…',
  '아래 자리 뒤의 이동은 이 부품에서 깎아 내는 것이 없습니다. 거기서 공작물을 뒤집어 물렸으면 나눠 함께 견주십시오.',
  '이 프로그램이 끝난 뒤에 다른 프로그램이 더 적혀 있고, 견준 결과에는 들지 않았습니다. 공작물을 뒤집어 물려 이어 깎는 프로그램이면 거기서 나눠 함께 견주십시오.',
  '뒤집은 물림에서는 Y축을 축으로 뒤집은 것으로 보고(180° 돌림) 목표 모양을 놓습니다. 실제로 물린 것과 다르면 나눈 뒤에 고치십시오.',
  '여기서 나눠 견주기',
];
