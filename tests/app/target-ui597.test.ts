// @vitest-environment jsdom
/**
 * 597차: 셋 넘게 물려 깎는 부품을 목표 모양과 견주는 화면(src/app/target-ui.ts의 「물림의 차례」).
 * 물림을 더하고 빼고 차례와 쪽을 바꾸기 · 한 파일을 여러 자리에서 나누기 · 줄로 가기 · 읽지 못한 물림과 빈 물림 · 다시 읽기 · 기다리는 동안 바뀌는 입력 · 다섯 언어. 셈의 답은 tests/setups597.test.ts가 본다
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
    if (!('stl' in ask)) this.input = ask;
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

describe('597차 물림이 여럿인 부품', () => {
  it('물림을 차례로 더해 견주고, 자리마다 어느 물림의 몇째 줄인지 적고, 차례 · 쪽 · 빼기를 바꾼다', async () => {
    await openList();
    await settled(1);
    expect(listed()).toEqual(['위 / 연 문서']);
    choose(ADD_LOW, ['low.h', bytes(heid(LOW))]);
    await settled(2);
    choose(ADD_TOP, ['fine.h', bytes(heid(fine(-3.1)))]);
    await settled(3);
    expect(listed()).toEqual(['위 / 연 문서', '아래 / low.h', '위 / fine.h / 1번째 물림과 같음']);
    expect([says(), rowsOf().map((t) => t.replace(/ · 부피.*?(?= · X)/, ''))]).toEqual(['목표 모양과 1곳에서 다릅니다.', [expect.stringMatching(/^위에서 파먹은 곳 0\.1 mm · X .* · 3번째 물림\(위\) · fine\.h · 줄 7 · L X65 Y10$/)]]);
    // 다른 파일의 줄이라 갈 곳이 없다
    expect(button('이 줄을 코드에서 보기')).toBe(undefined);
    // 차례를 바꿔도 답은 같고 번호만 바뀐다. 초점은 그 자리의 단추에 남는다
    named('3번째 물림: 앞으로').focus();
    named('3번째 물림: 앞으로').click();
    await settled(3);
    expect([listed()[1], says(), rowsOf()[0]!.includes('2번째 물림(위) · fine.h')]).toEqual(['위 / fine.h / 1번째 물림과 같음', '목표 모양과 1곳에서 다릅니다.', true]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('3번째 물림: 앞으로');
    // 정삭을 빼면 남은 살이다: 황삭한 줄로 간다
    named('2번째 물림: 이 프로그램 빼기').click();
    await settled(2);
    expect([listed(), rowsOf()[0]]).toEqual([['위 / 연 문서', '아래 / low.h'], expect.stringMatching(/^위쪽에 남은 살 1 mm/)]);
    // 물림이 위 하나와 아래 하나면 접을 수 있다
    press('늘어놓지 않기');
    expect(await until(() => pickOf('stl2-up') && ready() && button('물림을 차례로 늘어놓기'))).toBe(true);
    expect([about('파일'), block(1)]).toEqual(['low.h', undefined]);
  });

  it('한 파일을 여러 자리에서 나누고, 뒤집지 않은 멈춤은 앞 물림과 같은 쪽으로 이어 깎는다. 자리의 줄로 간다', async () => {
    const app = await openList(ONE);
    await settled(1);
    expect(spots()).toHaveLength(3);
    for (const [k, n] of [[1, 2], [0, 3], [2, 4]] as const) {
      spots()[k]!.click();
      await settled(n);
    }
    const seat = moves('stl2').map((el) => el.value).join();
    // 처음에는 앞 물림의 반대쪽(자리를 누른 차례와 무관하다)
    expect(listed()).toEqual(['위 / 연 문서', '아래 / 줄 9 · STOP M5 ; FLIP', '위 / 줄 20 · STOP M5 ; FLIP BACK / 1번째 물림과 같음', '아래 / 줄 26 · STOP M5 ; CHIPS / 2번째 물림과 같음']);
    const was = listed();
    for (const n of [3, 2, 1]) (spots()[n - 1]!.click(), await settled(n));
    for (const [k, n] of [[0, 2], [1, 3], [2, 4]] as const) (spots()[k]!.click(), await settled(n));
    expect([listed(), moves('stl2').map((el) => el.value).join(), seat]).toEqual([was, seat, '0,40,-20']);
    set(sideOf(4), '0');
    await settled(4);
    expect([listed()[3], spots().map((b) => b.getAttribute('aria-current'))]).toEqual(['위 / 줄 26 · STOP M5 ; CHIPS / 3번째 물림에서 뒤집지 않고 이어 깎음', ['true', 'true', 'true']]);
    expect([says(), rowsOf()[0]]).toEqual(['목표 모양과 1곳에서 다릅니다.', expect.stringMatching(/4번째 물림\(위\) · 줄 30 · L X65 Y10$/)]);
    // 토막마다의 줄을 문서에서 찾아간다
    const go = vi.spyOn(app, 'selectLine');
    press('이 줄을 코드에서 보기');
    const [line, picked] = go.mock.calls[0]!;
    expect([line, picked!.length, window.opencadApp!.state.panelTab]).toEqual([29, 1, 'code']);
    window.opencadApp!.setPanelTab('cmp');
    // 나눈 자리를 다시 누르면 나누지 않는다. 토막끼리는 차례를 바꾸지 못한다
    expect(['2번째 물림: 앞으로', '2번째 물림: 뒤로', '4번째 물림: 뒤로'].map((n) => named(n).disabled)).toEqual([true, true, true]);
    spots()[2]!.click();
    await settled(3);
    expect(rowsOf()[0]).toMatch(/3번째 물림\(위\) · 줄 30 · L X65 Y10$/);
    // 이미 나눈 줄
    set($<HTMLInputElement>('#split-line')!, '21');
    expect($('#split-line')!.closest('.prop-row')!.parentElement!.textContent).toContain('이미 나눈 자리입니다. 다른 자리를 고르십시오.');
    // 뒤쪽이 없는 설정으로 다시 읽어도 고른 자리를 다시 찾는다
    await app.reparse({ units: 'mm' });
    await settled(3);
    expect([listed().length, says()]).toEqual([3, '목표 모양과 1곳에서 다릅니다.']);
  });

  it('연 문서의 방향을 먼저 바꾸고 나누든 나누고 바꾸든 같은 자리에 놓이고, 적은 거리는 그대로 둔다', async () => {
    ShapeWorker.cells = 12;
    // 소재를 적지 않아 절삭 범위로 어림한다. 위의 홈은 y 10을 지나고, 뒤집어 깎는 홈은 y -5 ~ 45라 나누면 어림의 가운데가 옮겨진다
    const g = (x0: number, y0: number, x1: number, y1: number): string => `T2 M6\nG0 X${x0} Y${y0}\nZ5\nG1 Z-2 F200\nG1 X${x1} Y${y1}\nG0 Z5\n`;
    await openList(`%\nO1\nG21 G90 G17 G54\n${g(-5, 10, 65, 10)}M0\n${g(20, -5, 20, 45)}M30\n%\n`, start(), 'ko', 'one.nc');
    await settled(1);
    const at = (): string => moves('stl').map((el) => el.value).join();
    const turn = async (v: string, n: number): Promise<string> => (set(pickOf('stl-turn'), v), await settled(n), at());
    const cutIt = async (n: number): Promise<string> => (spots()[0]!.click(), await settled(n), at());
    // 60 × 40을 90° 돌리면 가운데가 (-20, 30)이다: 어림의 가운데 (30, 20)에서 나누면 (30, 10)
    const got = [await turn('1', 1), await cutIt(2), await turn('3', 2), await turn('1', 2), await cutIt(1)];
    expect(got).toEqual(['50,-10,0', '50,-20,0', expect.not.stringMatching(/^50,/), '50,-20,0', '50,-10,0']);
    // 거리를 적은 뒤에는 나눠도 그대로다
    set(moves('stl')[0]!, '48');
    await settled(1);
    expect([at(), await cutIt(2)]).toEqual(['48,-10,0', '48,-10,0']);
    // 단추로 맞추면 다시 따라간다
    $('#stl-fit')!.click();
    expect(await until(() => at() === '50,-20,0' && ready())).toBe(true);
    expect(await cutIt(1)).toBe('50,-10,0');
    // 목록을 펴지 않고 나눌 때도 같다
    press('늘어놓지 않기');
    expect(await until(() => button('물림을 차례로 늘어놓기') && ready())).toBe(true);
    spots()[0]!.click();
    expect(await until(() => pickOf('stl2-up') && at() === '50,-20,0' && ready())).toBe(true);
    press('나누지 않기');
    expect(await until(() => !pickOf('stl2-up') && at() === '50,-10,0' && ready())).toBe(true);
  });

  it('여러 번 지나는 줄은 물림마다 몇 번째인지 고른다', async () => {
    const text = heid(ROUGH, 'CALL LBL 1\n', LOW, 'CALL LBL 1\n', fine()).replace('END PGM', 'LBL 1\nL Z+60 R0 FMAX\nLBL 0\nEND PGM');
    await openList(text);
    await settled(1);
    const inner = text.split('\n').indexOf('L Z+60 R0 FMAX') + 1;
    set($<HTMLInputElement>('#split-line')!, String(inner));
    await settled(2);
    const nth = (n: number): HTMLInputElement => $<HTMLInputElement>(`input[aria-label="${n}번째 물림: 몇 번째 지날 때(모두 2번)"]`)!;
    set($<HTMLInputElement>('#split-line')!, '7');
    await settled(3);
    expect(listed().map((t) => t.split(' / ')[1])).toEqual(['연 문서', '줄 7 · L X65 Y10', `줄 ${inner} · L Z+60 R0 FMAX`]);
    // 두 번째 지날 때로 옮긴다. 이미 나눈 자리로는 옮기지 못한다
    set(nth(3), '2');
    await settled(3);
    named('2번째 물림: 여기서 나누지 않기').click();
    await settled(2);
    set($<HTMLInputElement>('#split-line')!, String(inner));
    await settled(3);
    expect([nth(2).value, nth(3).value, sideOf(2).value, sideOf(3).value, says()]).toEqual(['1', '2', '1', '0', SAME]);
    set(nth(2), '2');
    expect([nth(2).getAttribute('aria-invalid'), block(2)!.textContent!.includes('이미 나눈 자리입니다. 다른 자리를 고르십시오.')]).toEqual(['true', true]);
  });

  it('읽지 못한 물림 · 빈 물림 · 같은 파일 두 번 · 공구 표가 다른 물림', async () => {
    await openList();
    await settled(1);
    choose(ADD_LOW, ['low.h', bytes(heid(LOW))]);
    await settled(2);
    choose(ADD_TOP, ['bad.h', bytes('x')]);
    await settled(3);
    expect([says(), hints().filter((t) => t.startsWith('bad.h'))]).toEqual(['3번째 물림(위) · 읽지 못해 견주지 않았습니다. 다른 프로그램을 고르거나 이 물림을 빼십시오.', [expect.stringContaining('NC 파일이 아닙니다')]]);
    const swap = (n: number, file: [string, ArrayBuffer]): void => {
      named(`${n}번째 물림: 다른 프로그램 고르기`).click();
      const input = $<HTMLInputElement>('.panel-body input[type=file]')!;
      const f = new File([], file[0]);
      Object.defineProperty(f, 'arrayBuffer', { value: async () => file[1].slice(0) });
      Object.defineProperty(input, 'files', { value: [f] });
      input.dispatchEvent(new Event('change'));
    };
    swap(3, ['empty.h', bytes(heid('TOOL CALL 1 Z S2000\nL X+0 Y+0 Z+50 R0 FMAX\n'))]);
    await settled(3);
    expect([says().includes('다릅니다'), why()]).toEqual([true, ['3번째 물림(위) · 깎는 이동이 없어 빼고 견줬습니다.']]);
    swap(3, ['fine.h', bytes(heid(fine()))]);
    await settled(3);
    expect([says(), why()]).toEqual([SAME, []]);
    choose(ADD_LOW, ['low.h', bytes(heid(LOW))]);
    await settled(4);
    expect([says(), listed()[3]]).toEqual([SAME, '아래 / low.h / 2번째 물림과 같음']);
    // 깎는 쪽을 잘못 고르면 그 물림을 말한다
    set(sideOf(4), '0');
    await settled(4);
    expect(says()).toContain('다릅니다');
    named('4번째 물림: 따로 놓기').click();
    await settled(4);
    expect($('#stl4-up')).not.toBe(null);
    set($<HTMLSelectElement>('#stl4-up')!, '2');
    expect(await until(() => says().startsWith('4번째 물림'))).toBe(true);
    expect(says()).toBe('4번째 물림(위) · 위나 아래가 아니라 옆에서 깎습니다. 옆에서 깎는 물림은 함께 견줄 수 없습니다. 위로 올 면을 고치거나 이 물림을 빼십시오.');
    named('4번째 물림: 같은 쪽 물림과 같게 놓기').click();
    await settled(4);
    expect(listed()[3]).toBe('위 / low.h / 1번째 물림과 같음');
  });

  it('기다리는 동안 물림이나 다른 입력이 바뀌면 앞 답을 내지 않고 새 값으로 셈한다', async () => {
    ShapeWorker.cells = 12;
    await openList();
    await settled(1);
    choose(ADD_LOW, ['low.h', bytes(heid(LOW))]);
    await settled(2);
    choose(ADD_TOP, ['fine.h', bytes(heid(fine(-3.1)))]);
    await settled(3);
    const what = (w: ShapeWorker): string => JSON.stringify(w.input, (_k, v: unknown) => (ArrayBuffer.isView(v) ? Array.from(v as Float64Array) : v));
    let tried = 0;
    const runs: [string, () => void, number][] = [
      ['차례', () => named('3번째 물림: 앞으로').click(), 3],
      ['쪽', () => set(sideOf(2), sideOf(2).value === '1' ? '0' : '1'), 3],
      ['쪽을 되돌림', () => set(sideOf(2), sideOf(2).value === '1' ? '0' : '1'), 3],
      ['더하기', () => void choose(ADD_LOW, ['more.h', bytes(heid(cut(2, -1, 40, -5, 40, 45)))]), 4],
      ['빼기', () => named('4번째 물림: 이 프로그램 빼기').click(), 3],
      ['허용치', () => set(pickOf('stl-tol'), pickOf('stl-tol').value === '0.2' ? '0.05' : '0.2'), 3],
      ['연 문서의 자리', () => set(moves('stl')[0]!, String(0.5 * ++tried)), 3],
      ['공구 표', () => (localStorage.setItem(TOOLS_KEY, JSON.stringify({ ...TOOLS, 2: { kind: 'flat', diameter: 5 } })), window.opencadApp!.setPanelTab('info'), window.opencadApp!.setPanelTab('cmp')), 3],
    ];
    const bad: string[] = [];
    let seen = 0;
    for (const [name, run, n] of runs)
      for (const stage of ['stl', 'cut'] as const) {
        if (name === '빼기' && stage === 'cut') continue;
        if (name === '더하기' && stage === 'cut') (named('4번째 물림: 이 프로그램 빼기').click(), await settled(3));
        localStorage.setItem(TOOLS_KEY, JSON.stringify(TOOLS));
        ShapeWorker.hold = stage;
        const made = ShapeWorker.all.length;
        set(moves('stl')[1]!, String(0.25 * ++tried));
        if (!(await until(() => ShapeWorker.all.length > made && newest().finish))) {
          bad.push(`${stage} ${name}: 붙들지 못함`);
          continue;
        }
        const held = newest();
        const was = held.input && what(held);
        run();
        ShapeWorker.hold = null;
        if (name !== '공구 표' && !held.dead) bad.push(`${stage} ${name}: 앞 셈이 돌고 있음`);
        held.finish?.();
        if (!(await until(() => newest() !== held && newest().input && ready() && block(n) && !block(n + 1)))) bad.push(`${stage} ${name}: 다시 셈하지 않음(${says()})`);
        else if (was && what(newest()) === was) bad.push(`${stage} ${name}: 앞 값으로 셈함`);
        seen++;
      }
    expect([bad, seen]).toEqual([[], 15]);
    // 파일을 읽는 동안 그 물림을 빼거나 다른 것을 더하면 늦게 온 것은 버리고 남은 것만 읽는다
    let open = (): void => {};
    fake.state.gate = new Promise((r) => (open = r));
    choose(ADD_TOP, ['late.h', bytes(heid(fine(-9)))]);
    expect(await until(() => fake.state.opened.at(-1)![0] === 'late.h')).toBe(true);
    named('4번째 물림: 이 프로그램 빼기').click();
    fake.state.gate = null;
    choose(ADD_TOP, ['next.h', bytes(heid(fine()))]);
    open();
    await settled(4);
    expect(listed().map((t) => t.split(' / ')[1]).sort()).toEqual(['fine.h', 'low.h', 'next.h', '연 문서'].sort());
    expect(newest().input!.sides).toHaveLength(4);
    // 읽는 동안 끄면 버린다
    fake.state.gate = new Promise((r) => (open = r));
    choose(ADD_TOP, ['late.h', bytes(heid(fine(-9)))]);
    const last = ShapeWorker.all.length;
    press('견주기 끄기');
    open();
    expect(await until(() => ShapeWorker.all.length > last, 60)).toBe(false);
  }, 20_000);

  it('네 언어의 화면에 한국어가 남지 않고, 물림마다의 단추 이름은 보이는 글을 품는다', async () => {
    ShapeWorker.cells = 12;
    const left: string[] = [];
    const seen: string[] = [];
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) {
      history.replaceState(null, '', `/opencad-nc/${lang}/`);
      const app = start();
      const dispose = await installLocalization(document.getElementById('app')!);
      const t = (s: string): string => translate(s, lang);
      const check = async (): Promise<void> => {
        await vi.waitFor(() => expect(korean()).toEqual([])).catch(() => left.push(...korean().map((x) => `${lang}: ${x}`)));
        for (const b of document.querySelectorAll('.panel-body button[aria-label]')) if (b.textContent && !b.getAttribute('aria-label')!.toLowerCase().includes(b.textContent.toLowerCase())) left.push(`${lang}: 이름 「${b.getAttribute('aria-label')}」에 「${b.textContent}」가 없음`);
      };
      try {
        const calls = heid(ROUGH, 'CALL LBL 1\n', LOW, 'CALL LBL 1\n', fine(-3.1)).replace('END PGM', 'LBL 1\nL Z+60 R0 FMAX\nLBL 0\nEND PGM');
        await openList(calls, app, lang);
        const inner = String(calls.split('\n').indexOf('L Z+60 R0 FMAX') + 1);
        const count = (): number => document.querySelectorAll('.panel-body select[aria-label]').length;
        expect(await until(() => $('#shape-paint'))).toBe(true);
        set($<HTMLInputElement>('#split-line')!, inner);
        expect(await until(() => pickOf('stl2-up') && $('#shape-paint'))).toBe(true);
        await check();
        choose(t(ADD_TOP), ['fine.h', bytes(heid(fine(-3.2)))]);
        expect(await until(() => places().some((b) => b.textContent!.includes('fine.h')) && count() > 4)).toBe(true);
        await check();
        seen.push(places().find((b) => b.textContent!.includes('fine.h'))!.textContent!.split(' · ').filter((x) => !/[XYZ] |[\d.]+ mm/.test(x)).join(' · '));
        choose(t(ADD_LOW), ['bad.h', bytes('x')]);
        expect(await until(() => says().includes(t('읽지 못해 견주지 않았습니다. 다른 프로그램을 고르거나 이 물림을 빼십시오.')))).toBe(true);
        await check();
        seen.push(says());
      } finally {
        dispose();
      }
      for (const s of RARE) if (/[가-힣]/.test(translate(s, lang, true))) left.push(`${lang}: ${translate(s, lang, true)}`);
    }
    expect(left).toEqual([]);
    expect(seen).toEqual([
      'Setup 3 (from above) · fine.h · Line 7 · L X65 Y10',
      'Setup 4 (from below) · Nothing was compared because this program could not be read. Choose another program or remove this setup.',
      'Aufspannung 3 (Oberseite) · fine.h · Zeile 7 · L X65 Y10',
      'Aufspannung 4 (Unterseite) · Es wurde nicht verglichen, weil dieses Programm nicht gelesen werden konnte. Wählen Sie ein anderes Programm oder entfernen Sie diese Aufspannung.',
      '段取り3（上から） · fine.h · 行 7 · L X65 Y10',
      '段取り4（下から） · 読み込めなかったため、比較していません。別のプログラムを選ぶか、この段取りを外してください。',
      '第 3 次装夹（从上方） · fine.h · 第 7 行 · L X65 Y10',
      '第 4 次装夹（从下方） · 由于无法读取，未作比较。请选择其他程序或移除此次装夹。',
    ]);
  }, 20_000);
});

/** 화면에 한꺼번에 띄우기 어려운 글 */
const RARE = [
  '3번째 물림(위)',
  '2번째 물림(위)에 적은 소재',
  '2번째 물림(위)에 적은 소재가 견준 소재 밖으로 3 mm 나갑니다.',
  '2번째 물림(아래)에 적은 소재가 견준 소재 밖으로 3 mm 나갑니다.',
  '목표 모양이 2번째 물림(위)의 소재와 겹치지 않습니다. 그 물림에서 놓는 자리를 고치십시오.',
  '목표 모양이 2번째 물림(아래)의 소재와 겹치지 않습니다. 그 물림에서 놓는 자리를 고치십시오.',
  '3번째 물림에서 뒤집지 않고 이어 깎음',
  '모든 물림의 절삭 범위와 목표 모양을 모두 담는 상자',
  '지름을 적지 않아 다른 물림에 적은 지름으로 깎은 공구: T1',
  '파일에 다른 공구가 적혀 있어 깎기 탭의 값을 쓰지 않은 공구: T1',
  '깎는 이동이 없어 빼고 견줬습니다.',
  '가까이 지난 이동 없음',
  '이미 나눈 자리입니다. 다른 자리를 고르십시오.',
  '고른 자리에서 나눌 수 없어 견주지 않았습니다. 다른 자리를 고르거나 이 물림을 빼십시오.',
  '고른 쪽의 반대쪽에서 깎습니다. 깎는 쪽이나 위로 올 면을 고치십시오.',
  '위나 아래가 아니라 옆에서 깎습니다. 옆에서 깎는 물림은 함께 견줄 수 없습니다. 위로 올 면을 고치거나 이 물림을 빼십시오.',
  'G-code나 Heidenhain 프로그램이 아니라 함께 견줄 수 없습니다.',
  '3번째 물림: 같은 쪽 물림과 같게 놓기',
  '3번째 물림: 다른 프로그램 고르기',
];
