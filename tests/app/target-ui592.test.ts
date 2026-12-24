// @vitest-environment jsdom
/**
 * 592차: 뒤집어 두 번 물려 깎는 부품과 돌려 놓은 목표 모양의 화면(src/app/target-ui.ts) — 아래에서 깎는 프로그램 더하기 · 위로 올 면과 돌림 · 쪽마다의 글과 좌표 ·
 * 아래에서 보기 · 읽는 동안과 셈하는 동안 바뀌는 입력 · 네 언어. 셈의 답은 tests/flip592.test.ts가 본다
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraState, Scene3d } from 'opencad-viewer3d';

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
  static cells = 40;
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
/** 두 프로그램 모두 소재를 적은 Heidenhain 파일: 저마다 윗면이 Z0, 왼쪽 앞이 원점 */
const heid = (...cuts: [number, number, number, number, number, number][]): string =>
  `BEGIN PGM A MM\nBLK FORM 0.1 Z X+0 Y+0 Z-20\nBLK FORM 0.2 X+60 Y+40 Z+0\n${cuts.map(([t, z, x0, y0, x1, y1]) => `TOOL CALL ${t} Z S2000\nL X${x0} Y${y0} Z+5 R0 FMAX\nL Z${z} F200\nL X${x1} Y${y1}\nL Z+50 R0 FMAX\n`).join('')}M30\nEND PGM A MM\n`;
const TOP = heid([2, -3, -5, 10, 65, 10]);
const UNDER = heid([2, -4, 20, -5, 20, 45], [1, -2, -8, 1, 68, 1]);
/** 아래 홈을 0.1 더 깊게, 단은 0.1 덜 깊게 */
const OFF = heid([2, -4.1, 20, -5, 20, 45], [1, -1.9, -8, 1, 68, 1]);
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
const last = (): Scene3d => fake.state.scenes[fake.state.scenes.length - 1] as Scene3d;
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
async function openPart(part: readonly Tri[] = PART, text = TOP, app = start(), lang = 'ko'): Promise<NcViewerApp> {
  expect(await app.openBuffer(text.startsWith('%') ? 'top.nc' : 'top.h', bytes(text))).toBe(true);
  app.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  const open = translate('목표 모양(STL·3MF·OBJ)과 견주기…', lang);
  expect(await until(() => button(open))).toBe(true);
  choose(open, ['part.stl', binary(part)]);
  return app;
}
async function both(under = UNDER): Promise<NcViewerApp> {
  const app = await openPart();
  expect(await until(ready)).toBe(true);
  choose(ADD, ['under.h', bytes(under)]);
  expect(await until(() => pickOf('stl2-up') && ready())).toBe(true);
  return app;
}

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
  ShapeWorker.cells = 40;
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

describe('592차 뒤집어 두 번 물려 깎는 부품을 목표 모양과 견주기', () => {
  it('위에서 깎는 프로그램만으로는 다르고, 아래에서 깎는 프로그램을 더하면 같다. 빼면 처음대로', async () => {
    await openPart();
    expect(await until(ready)).toBe(true);
    // 아래쪽 홈과 단은 위에서 보이지 않는다
    expect([says(), why()]).toEqual(['찾은 차이는 없지만, 아래 까닭으로 같다고 하지는 않습니다.', ['목표 모양에 위에서 보이지 않는 면이 있습니다(옆에서 판 곳이나 아랫면의 모양). 그 면은 견주지 않았습니다.']]);
    const input = choose(ADD, ['under.h', bytes(UNDER)], ['sub.h', bytes('BEGIN PGM SUB MM\nEND PGM SUB MM\n')]);
    expect([input.multiple, says()]).toEqual([true, '깎은 모양을 견주려고 준비하는 중…']);
    expect(await until(() => pickOf('stl2-up') && ready())).toBe(true);
    expect([says(), why()]).toEqual([SAME, []]);
    // X축을 축으로 뒤집은 방향으로, 그 프로그램에 적은 소재의 윗면 가운데에
    expect([pickOf('stl2-up').selectedOptions[0]!.textContent, pickOf('stl2-turn').value, shifts('stl2'), $('#stl2-range .v')!.textContent, $('#stl2-stock')!.textContent]).toEqual(['-Z', '0', '0,40,-20', 'X 0 ~ 60 · Y 0 ~ 40 · Z -20 ~ 0 mm', '소재의 범위X 0 ~ 60 · Y 0 ~ 40 · Z -20 ~ 0 mm']);
    // 연 문서와 같은 설정으로, 부르는 파일까지 함께 읽고, 읽는 워커는 끝낸다
    expect([fake.state.opened.at(-1)![0], fake.state.opened.at(-1)![2], fake.state.closed > 0]).toEqual(['under.h', ['sub.h'], true]);
    expect(newest().input!.flip).toBe(true);
    press('이 프로그램 빼기');
    expect(await until(() => says().startsWith('찾은 차이는 없지만'))).toBe(true);
    expect([pickOf('stl2-up'), button(ADD) !== undefined, newest().input!.flip]).toEqual([null, true, undefined]);
  });

  it('어느 쪽인지와 그 프로그램의 좌표로 적고, 누르면 아래에서 본다. 아랫면을 누르면 아래쪽 줄로', async () => {
    await both(OFF);
    expect(says()).toBe('목표 모양과 3곳에서 다릅니다.');
    // 홈 4 × 34 × 0.1 = 13.6과 홈의 단 안쪽 4 × 6 × 0.1, 단 (60 − 4) × 6 × 0.1 = 33.6이 홈에서 둘로 갈린다
    const text = places().map((b) => b.textContent!);
    expect(text.map((t) => t.split(' · ')[0])).toEqual(['아래쪽에 남은 살 0.1 mm', '아래에서 파먹은 곳 0.1 mm', '아래쪽에 남은 살 0.1 mm']);
    // 아래 프로그램에 적은 깊이 그대로: 깎은 높이 → 목표
    expect(text.map((t) => /Z .*$/.exec(t)![0])).toEqual(['Z -1.9 → -2', 'Z -4.1 → -4', 'Z -1.9 → -2']);
    // 단은 그 프로그램에서 y 0~6
    expect(text.filter((t) => /남은 살/.test(t)).map((t) => { const y = Number(/ Y ([-\d.]+)/.exec(t)![1]); return y >= 0 && y <= 6; })).toEqual([true, true]);
    expect([...document.querySelectorAll('#cmp-shape .hint')].map((e) => e.textContent).filter((t) => t!.includes('프로그램의 좌표'))).toHaveLength(1);
    places()[1]!.click();
    const cam = fake.state.flown.at(-1) as CameraState;
    expect([cam.pitch, cam.yaw]).toEqual([expect.closeTo(-0.6, 6), expect.closeTo(-0.8, 6)]);
    const low = last().meshes.filter((m) => m.id.startsWith('shape-under-'));
    expect(low.length).toBeGreaterThan(0);
    // 아랫면은 Z −20에서 −16까지이고 바깥(아래)을 본다
    const [zs, down] = [[] as number[], [] as boolean[]];
    for (const m of low) {
      const { positions: p, indices: q } = m as unknown as { positions: Float32Array; indices: Uint32Array };
      for (let i = 2; i < p.length; i += 3) zs.push(p[i]! + m.origin![2]!);
      for (let i = 0; i < q.length; i += 3) {
        const [a, b, c] = [q[i]! * 3, q[i + 1]! * 3, q[i + 2]! * 3];
        down.push((p[b]! - p[a]!) * (p[c + 1]! - p[a + 1]!) - (p[b + 1]! - p[a + 1]!) * (p[c]! - p[a]!) < 1e-9);
      }
    }
    expect([Math.min(...zs.slice(0, 5e4)), Math.max(...zs.slice(0, 5e4)), down.includes(false)]).toEqual([expect.closeTo(-20, 3), expect.closeTo(-15.9, 3), false]);
    fake.state.onPick!({ kind: 'mesh', id: low[0]!.id, index: 0, point: [40, 38, -18.1] });
    expect(places().map((b) => b.getAttribute('aria-current'))).toEqual(['true', null, null]);
  });

  it('위로 올 면과 돌림을 고르면 소재 윗면 가운데에 맞춰 놓고, 아래쪽 방향도 따라간다', async () => {
    // 부품의 (x, y, z)를 (x, z, −y)로 저장한 STL: +Y가 위다
    await openPart(PART.map((t) => t.flatMap((_, k) => (k % 3 ? [] : [t[k]!, t[k + 2]! + 5, -t[k + 1]!]))));
    expect(await until(ready)).toBe(true);
    choose(ADD, ['under.h', bytes(UNDER)]);
    expect(await until(() => pickOf('stl2-up') && ready())).toBe(true);
    expect(says()).not.toBe(SAME);
    set(pickOf('stl-up'), '4');
    expect(await until(() => says() === SAME)).toBe(true);
    expect([shifts('stl'), pickOf('stl2-up').selectedOptions[0]!.textContent, shifts('stl2')]).toEqual(['0,0,-5', '-Y', '0,40,-15']);
    // 아래쪽을 손대면 그 뒤로는 따라가지 않는다. 180° 돌리면 뒤집은 축이 Y가 되어 다르다
    set(pickOf('stl2-turn'), '2');
    expect(await until(() => /다릅니다/.test(says()))).toBe(true);
    expect([shifts('stl2'), ShapeWorker.all.at(-1)!.input!.flip]).toEqual(['60,0,-15', true]);
    set(pickOf('stl-turn'), '2');
    expect(await until(() => shifts('stl') === '60,40,-5' && ready())).toBe(true);
    expect(pickOf('stl2-turn').value).toBe('2');
    // 같은 쪽에서 깎는다고 하면 합치지 않는다
    set(pickOf('stl2-up'), '4');
    expect(await until(() => says().startsWith('더한 프로그램도 위에서 깎습니다.'))).toBe(true);
  });

  it('읽지 못한 프로그램을 빼고 견준 답을 내지 않고, 읽는 동안 그만두거나 다른 문서를 열면 멈춘다', async () => {
    const app = await openPart();
    expect(await until(ready)).toBe(true);
    choose(ADD, ['bad.h', bytes('x')]);
    expect(await until(() => says() === '아래에서 깎는 프로그램을 읽지 못해 견주지 않았습니다. 다른 프로그램을 고르거나 빼십시오.')).toBe(true);
    expect($('#stl2-why')!.textContent).toBe('bad.h: NC 파일이 아닙니다');
    let open = (): void => {};
    fake.state.gate = new Promise((r) => (open = r));
    choose('다른 프로그램 고르기', ['under.h', bytes(UNDER)]);
    expect(await until(() => fake.state.opened.at(-1)![0] === 'under.h')).toBe(true);
    // 읽는 동안 값을 바꾸거나 다시 눌러도 한쪽만 견준 답은 나오지 않는다
    const n = ShapeWorker.all.length;
    set(pickOf('stl-tol'), '0.1');
    expect(await until(() => ready() || ShapeWorker.all.length > n, 60)).toBe(false);
    press('그만두기');
    open();
    expect(await until(() => pickOf('stl2-up'))).toBe(true);
    expect([says(), ShapeWorker.all.length]).toEqual(['깎은 모양 견주기를 그만두었습니다.', n]);
    press('깎은 모양 견주기');
    expect(await until(() => says() === SAME)).toBe(true);
    expect(newest().input!.tol).toBe(0.1);
    // 다른 문서를 열면 읽던 것도 셈도 멈춘다
    fake.state.gate = new Promise((r) => (open = r));
    choose('다른 프로그램 고르기', ['late.h', bytes(UNDER)]);
    expect(await until(() => fake.state.opened.at(-1)![0] === 'late.h')).toBe(true);
    const [made, closed] = [ShapeWorker.all.length, fake.state.closed];
    const next = app.openBuffer('c.h', bytes(TOP));
    open();
    expect(await next).toBe(true);
    expect(await until(() => ShapeWorker.all.length > made, 60)).toBe(false);
    expect(fake.state.closed).toBeGreaterThan(closed);
  });

  it('읽거나 셈하는 동안 입력이 바뀌면 새 값으로 다시 셈한다', async () => {
    // 답은 보지 않고 무엇을 셈했는지만 본다
    ShapeWorker.cells = 12;
    const app = await both();
    window.opencadApp!.setPanelTab('sim');
    expect(await until(() => app.simPick())).toBe(true);
    window.opencadApp!.setPanelTab('cmp');
    const sim = app.simPick()!;
    let own: unknown = null;
    vi.spyOn(sim, 'ownStock').mockImplementation(() => own as never);
    vi.spyOn(app, 'simPick').mockImplementation(() => sim);
    const out: [string, () => void][] = [
      ['공구 표', () => localStorage.setItem(TOOLS_KEY, JSON.stringify({ ...TOOLS, 2: { kind: 'flat', diameter: 5 } }))],
      ['소재', () => (own = { min: [-1, -1, -20], max: [61, 41, 0] })],
    ];
    const here: [string, () => void][] = [
      ['단위', () => set(pickOf('stl-unit'), 'inch')],
      ['단위 되돌림', () => set(pickOf('stl-unit'), 'mm')],
      ['허용치', () => set(pickOf('stl-tol'), '0.2')],
      ['위로 올 면', () => set(pickOf('stl-up'), '1')],
      ['위로 올 면 되돌림', () => set(pickOf('stl-up'), '0')],
      ['돌림', () => set(pickOf('stl-turn'), '2')],
      ['돌림 되돌림', () => set(pickOf('stl-turn'), '0')],
      ['옮김', () => set(moves('stl')[0]!, '0.5')],
      ['아래쪽 돌림', () => set(pickOf('stl2-turn'), '2')],
      ['아래쪽 돌림 되돌림', () => set(pickOf('stl2-turn'), '0')],
      ['아래쪽 옮김', () => set(moves('stl2')[1]!, '40.5')],
      ['아래쪽 프로그램', () => choose('다른 프로그램 고르기', ['off.h', bytes(OFF)])],
      ['아래쪽 프로그램 빼기', () => press('이 프로그램 빼기')],
    ];
    const about = (w: ShapeWorker): string => JSON.stringify([w.input!.tol, w.input!.flip, w.input!.goal, w.input!.spec, w.input!.sides.map((s) => [s.tools, Array.from(s.moves.back ?? []), Array.from(s.moves.points)])]);
    const bad: string[] = [];
    const change = async (stage: 'stl' | 'cut', name: string, run: () => void, tab: boolean): Promise<void> => {
      ShapeWorker.hold = null;
      if (!ready()) newest().finish?.();
      if (!(await until(ready))) return void bad.push(`${stage} ${name}: 앞 셈이 끝나지 않음`);
      const was = about(newest());
      // 같은 값으로 다시 시작해 붙들어 두고, 그 사이에 바꾼다
      ShapeWorker.hold = stage;
      const n = ShapeWorker.all.length;
      set(pickOf('stl-tol'), pickOf('stl-tol').value);
      if (!(await until(() => ShapeWorker.all.length > n && newest().finish))) return void bad.push(`${stage} ${name}: 붙들지 못함`);
      const held = newest();
      run();
      ShapeWorker.hold = null;
      if (tab !== held.dead) bad.push(`${stage} ${name}: 앞 셈이 ${held.dead ? '멈춤' : '돌고 있음'}`);
      held.finish?.();
      if (!(await until(() => newest() !== held && newest().input && ready()))) bad.push(`${stage} ${name}: 다시 셈하지 않음(${says()})`);
      else if (!held.dead || about(newest()) === was) bad.push(`${stage} ${name}: 앞 값으로 셈함`);
    };
    for (const [name, run] of here) await change('cut', name, run, true);
    for (const [name, run] of out) await change('cut', name, run, false);
    localStorage.setItem(TOOLS_KEY, JSON.stringify(TOOLS));
    own = null;
    window.opencadApp!.setPanelTab('info');
    window.opencadApp!.setPanelTab('cmp');
    choose(ADD, ['under.h', bytes(UNDER)]);
    expect(await until(() => pickOf('stl2-up') && ready())).toBe(true);
    for (const [name, run] of out) await change('stl', name, run, false);
    for (const [name, run] of here.slice(3, 5)) await change('stl', name, run, true);
    expect(bad).toEqual([]);
  }, 20_000);

  it('문서를 다른 설정으로 다시 읽으면 아래에서 깎는 프로그램도 그 설정으로 다시 읽는다', async () => {
    const line = (t: number, z: number, x0: number, y0: number, x1: number, y1: number): string => `T${t} M6\nG0 X${x0} Y${y0}\nZ5\nG1 Z${z} F200\nG1 X${x1} Y${y1}\nG0 Z5\n`;
    const app = await openPart(PART, `%\nO1\nG90 G17\n${line(2, -3, -5, 10, 65, 10)}`);
    expect(await until(ready)).toBe(true);
    choose(ADD, ['under.nc', bytes(`%\nO2\nG90 G17\n${line(2, -4, 20, -5, 20, 45)}${line(1, -2, -8, 1, 68, 1)}`)]);
    expect(await until(() => pickOf('stl2-up') && ready())).toBe(true);
    // 소재를 적지 않은 파일이라 어림한 소재에 맞춰 놓였다 — 옮길 거리를 직접 넣는다
    expect($('#stl2-stock .k')!.textContent).toBe('절삭 범위로 어림한 소재');
    for (const [k, v] of ['0', '40', '-20'].entries()) set(moves('stl2')[k]!, v);
    expect(await until(() => ready() && $('#stl2-range .v')!.textContent === 'X 0 ~ 60 · Y 0 ~ 40 · Z -20 ~ 0 mm')).toBe(true);
    // 어림한 소재의 남는 양옆만 부품에 붙어 있다
    const was = [says(), ...places().map((b) => b.textContent!.split(' · ')[0])];
    expect(was).toEqual(['목표 모양과 2곳에서 다릅니다.', '뚫을 곳에 남은 살 20 mm', '뚫을 곳에 남은 살 20 mm']);
    const n = fake.state.opened.length;
    await app.reparse({ units: 'inch' });
    expect(await until(() => fake.state.opened.length === n + 2 && ready())).toBe(true);
    expect(fake.state.opened.slice(n).map(([name, o]) => [name, (o as { units?: string }).units])).toEqual([['top.nc', 'inch'], ['under.nc', 'inch']]);
    expect([places().length, $('#stl2-range .v')!.textContent, shifts('stl2'), pickOf('stl-tol').selectedOptions[0]!.textContent, newest().input!.tol]).toEqual([2, 'X 0 ~ 60 · Y 0 ~ 40 · Z -20 ~ 0 in', '0,40,-20', '0.002 in', 0.002]);
  });

  it('네 언어의 화면에 한국어가 남지 않는다', async () => {
    const left: string[] = [];
    let seen = 0;
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) {
      history.replaceState(null, '', `/opencad-nc/${lang}/`);
      const app = start();
      const dispose = await installLocalization(document.getElementById('app')!);
      try {
        await openPart(PART, TOP, app, lang);
        expect(await until(() => button(translate(ADD, lang)))).toBe(true);
        choose(translate(ADD, lang), ['under.h', bytes(OFF)]);
        expect(await until(() => pickOf('stl2-up') && $('#shape-paint'))).toBe(true);
        const body = $('.panel-body')!;
        const texts = (): string[] => {
          const out = [...body.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')!);
          const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) out.push(n.textContent!);
          return out;
        };
        await vi.waitFor(() => expect(texts().filter((t) => /[가-힣]/.test(t))).toEqual([])).catch(() => left.push(...texts().filter((t) => /[가-힣]/.test(t)).map((t) => `${lang}: ${t}`)));
        seen += texts().length;
      } finally {
        dispose();
      }
    }
    const rare: string[] = [];
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) for (const s of RARE) if (/[가-힣]/.test(translate(s, lang, true))) rare.push(`${lang}: ${translate(s, lang, true)}`);
    expect([left, rare]).toEqual([[], []]);
    expect(seen).toBeGreaterThan(200);
  }, 20_000);
});

/** 화면에 한꺼번에 띄우기 어려운 글 */
const RARE = [
  SAME,
  '위쪽에 남은 살 0.1 mm',
  '뚫을 곳에 남은 살 5 mm',
  '위에서 파먹은 곳 0.2 inch',
  '뚫을 곳에 허용치보다 얇은 막이 남습니다(두께 0.03 mm).',
  '목표 모양에 서로 파고든 덩어리가 있어, 위에서도 아래에서도 보이지 않는 면이 있는지 다 가리지 못했습니다.',
  '목표 모양에 위에서도 아래에서도 보이지 않는 면이 있습니다(옆 구멍이나 옆에서 판 홈). 그 면은 견주지 않았습니다.',
  '아래에서 깎는 프로그램을 읽지 못해 견주지 않았습니다. 다른 프로그램을 고르거나 빼십시오.',
  '목표 모양이 소재보다 크지만, 위에서 보아 90° 돌리면 들어갑니다.',
  '목표 모양이 소재보다 크지만, 목표 모양의 Y축을 위아래로 세우면 들어갑니다. 어느 쪽이 위인지는 크기로 알 수 없습니다.',
  '목표 모양이 아래에서 깎는 프로그램의 소재와 겹치지 않습니다. 그 프로그램에서 놓는 자리를 고치십시오.',
  '아래에서 깎는 프로그램에 적은 소재가 위에서 깎는 프로그램의 소재 밖으로 1.5 mm 나갑니다. 위에서 깎는 프로그램의 소재로 견줬습니다.',
  '두 프로그램의 절삭 범위와 목표 모양을 모두 담는 상자',
  '아래에서 깎는 프로그램으로는 G-code나 Heidenhain 프로그램만 더할 수 있습니다.',
  '이 앱이 저장한 STL은 한쪽에서 깎은 모양이라 두 프로그램과 함께 견줄 수 없습니다. 설계 프로그램에서 저장한 파일을 고르십시오.',
  '더한 프로그램도 위에서 깎습니다. 두 프로그램이 서로 반대쪽에서 깎을 때만 함께 견줍니다. 위로 올 면을 고치거나 따로 견주십시오.',
  '더한 프로그램은 아래가 아니라 다른 쪽에서 깎습니다. 두 프로그램이 서로 반대쪽에서 깎을 때만 함께 견줍니다. 위로 올 면을 고치거나 따로 견주십시오.',
  '그리지 않거나 어림한 줄이 12개 있습니다. 그 파일을 열면 줄마다 볼 수 있습니다.',
];

describe('594차 탭(브리지)으로 붙은 바깥 틀', () => {
  /** 40 × 30 × 8 부품과 사방으로 25 큰 소재: 지름 10 날로 둘레를 돌며 앞 변의 가운데(목 4 · 높이 3)와 왼쪽 변의 가운데(온 높이)를 남긴다. deep = 윗면 한가운데에 파야 할 10 × 10 포켓의 깊이(프로그램은 파지 않는다) */
  const TAB_PART = (deep: number): Tri[] => boxes([[0, 0, -8, 40, 30, 0, 1], ...(deep ? [[15, 10, -deep, 25, 20, 0, 0]] : [])]);
  const go = (...p: string[]): string => p.map((l) => `L ${l}\n`).join('');
  const TABS = `BEGIN PGM A MM\nBLK FORM 0.1 Z X-25 Y-25 Z-8\nBLK FORM 0.2 X+65 Y+55 Z+0\nTOOL CALL 1 Z S2000\n${go('X-5 Y-5 Z+5 R0 FMAX', 'Z-8.2 F200', 'X+13', 'Z-5', 'X+27', 'Z-8.2', 'X+45', 'Y+35', 'X-5', 'Y+22', 'Z+3', 'Y+8', 'Z-8.2', 'Y-5', 'Z+50 R0 FMAX')}M30\nEND PGM A MM\n`;
  const hints = (): string[] => [...document.querySelectorAll('#cmp-shape .hint')].map((e) => e.textContent!);
  const rows = (label: string): string[] => [...document.querySelectorAll(`#cmp-shape ul[aria-label^="${label}"] [data-shape]`)].map((e) => e.textContent!);

  it('탭은 다른 남은 살과 따로 늘어놓고, 틀은 부피만 적는다. 탭만 남아도 같다고 하지 않는다', async () => {
    await openPart(TAB_PART(2), TABS);
    expect(await until(ready)).toBe(true);
    expect(says()).toBe('목표 모양과 3곳에서 다릅니다. 그 가운데 2곳은 탭(브리지)으로 보입니다.');
    // 포켓 10 × 10 × 2, 탭 (4 · 10 + (4 − π) · 25) × 3과 × 8
    expect(rows('목표 모양과 다른 곳').map((t) => t.split(' · ').slice(0, 2))).toEqual([['남은 살 2 mm', '부피 약 200 mm³']]);
    const tabs = rows('탭(브리지)으로 보이는 곳 2곳');
    expect(tabs.map((t) => t.split(' · ')[0])).toEqual(['탭(브리지)으로 보이는 남은 살 8 mm', '탭(브리지)으로 보이는 남은 살 3 mm']);
    const volume = (t: string): number => Number(/약 ([\d,.]+)/.exec(t)![1]!.replace(/,/g, ''));
    expect(tabs.map(volume)).toEqual([expect.closeTo(492, -2), expect.closeTo(184, -1.3)]);
    // 틀: 90 × 80에서 60 × 50(바깥 모서리는 반지름 5)을 뺀 것 × 8
    const frame = hints().find((t) => t.startsWith('아직 부품에 붙어 있는 바깥 틀'))!;
    expect(volume(frame)).toBeCloseTo((90 * 80 - 60 * 50 + (4 - Math.PI) * 25) * 8, -3);
    expect(hints().filter((t) => t.startsWith('탭(브리지)으로 보이는 곳은 모양만 보고'))).toHaveLength(1);
    // 줄을 누르면 그 탭으로 — 칠한 소재의 틀을 눌러도 탭 줄로 가지 않는다
    const row = places().find((b) => b.textContent!.includes('보이는 남은 살 3 mm'))!;
    row.click();
    expect([row.getAttribute('aria-current'), last().meshes.some((m) => m.id.startsWith('shape-'))]).toEqual(['true', true]);
    fake.state.onPick!({ id: 'shape-0-0', point: [-20, -20, 0] });
    expect(row.getAttribute('aria-current')).toBe('true');
    fake.state.onPick!({ id: 'shape-0-0', point: [-5, 15, 0] });
    expect(places().find((b) => b.getAttribute('aria-current'))!.textContent).toContain('보이는 남은 살 8 mm');
  });

  it('탭만 남은 부품과, 견주는 동안 허용치를 바꾼 뒤의 답', async () => {
    await openPart(TAB_PART(0), TABS);
    expect(await until(ready)).toBe(true);
    const all = '목표 모양과 2곳에서 다릅니다. 모두 탭(브리지)으로 보이는 곳입니다.';
    expect([says(), rows('목표 모양과 다른 곳'), rows('탭(브리지)').length]).toEqual([all, [], 2]);
    ShapeWorker.hold = 'cut';
    set(pickOf('stl-tol'), '0.1');
    expect(await until(() => newest().finish && newest().input)).toBe(true);
    const held = newest();
    // 붙들어 둔 동안 부품을 밀면 앞 셈은 멈추고, 옮긴 자리로 다시 가른다
    set(moves('stl')[0]!, '0.3');
    ShapeWorker.hold = null;
    expect(held.dead).toBe(true);
    expect(await until(() => newest() !== held && ready())).toBe(true);
    expect(rows('탭(브리지)').length).toBeGreaterThan(0);
    expect(says()).not.toBe(all);
  });

  it('네 언어의 화면에 한국어가 남지 않는다', async () => {
    const left: string[] = [];
    const heads: string[] = [];
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) {
      history.replaceState(null, '', `/opencad-nc/${lang}/`);
      const app = start();
      const dispose = await installLocalization(document.getElementById('app')!);
      try {
        await openPart(TAB_PART(2), TABS, app, lang);
        expect(await until(() => places().length === 3)).toBe(true);
        const box = $('#cmp-shape')!;
        const korean = (): string[] => [box.textContent!, ...[...box.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')!)].filter((t) => /[가-힣]/.test(t));
        await vi.waitFor(() => expect(korean()).toEqual([])).catch(() => left.push(...korean().map((t) => `${lang}: ${t}`)));
        heads.push(says());
      } finally {
        dispose();
      }
    }
    const all = ['en', 'de', 'ja', 'zh-CN'].map((l) => translate('목표 모양과 2곳에서 다릅니다. 모두 탭(브리지)으로 보이는 곳입니다.', l, true)).filter((t) => /[가-힣]/.test(t));
    expect([left, all]).toEqual([[], []]);
    expect(heads).toEqual([
      'Places that differ from the target shape: 3. Of these, places that look like holding tabs (bridges): 2.',
      'Stellen, die von der Zielform abweichen: 3. Davon Stellen, die wie Haltestege aussehen: 2.',
      '目標形状と 3 か所で違います。そのうち 2 か所はタブ（ブリッジ）と見られます。',
      '与目标形状有 3 处不同，其中 2 处看起来是连接桥。',
    ]);
  });
});
