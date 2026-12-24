// @vitest-environment jsdom
/**
 * 599차: 옆에서 깎는 물림을 견주기의 목록에 넣는 화면(src/app/target-ui.ts · shape-ui.ts across).
 * 더하기 · 깎는 쪽을 옆으로 · 같은 면의 물림끼리 놓기 · 자리의 좌표와 물림 · 줄을 누르면 옆에서 보는 상자 · 보이지 않는 면 · 까닭의 글 · 다섯 언어. 셈의 답은 tests/sides599.test.ts가 본다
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

import type { CameraState, Scene3d } from 'opencad-viewer3d';
import { cameraBasis, dirToAngles } from 'opencad-viewer3d/camera';
import { translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { TOOLS_KEY } from '../../src/app/faces';
import { installLocalization } from '../../src/app/i18n';
import { RecentStore } from '../../src/app/recent';
import { gridFor, type GridSpec } from '../../src/sim/grid';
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
      const fewer = (s: GridSpec): GridSpec => gridFor({ min: [s.x0, s.y0, s.bottom], max: [s.x0 + (s.nx - 1) * s.dx, s.y0 + (s.ny - 1) * s.dy, s.top] }, ShapeWorker.cells);
      const [u, v] = ask.across ?? [];
      void this.job({ ...ask, spec: fewer(ask.spec), ...(ask.across ? { across: [u ? fewer(u) : null, v ? fewer(v) : null] } : {}) });
    };
    if (!('stl' in ask)) this.input = ask;
    this.finish = run;
    if (ShapeWorker.hold !== ('stl' in ask ? 'stl' : 'cut')) run();
  }
  terminate(): void {
    this.dead = true;
  }
}

/** 60 × 40 × 20 판: 위에 X로 가로지른 홈(y 8~12, 깊이 3), 앞면과 뒷면에 X로 가로지른 홈(z −12~−8, 깊이 6과 5) */
const PART = boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0], [0, 0, -12, 60, 6, -8, 0], [0, 35, -12, 60, 40, -8, 0]]);
const TOOLS = { 1: { kind: 'flat', diameter: 10 }, 2: { kind: 'flat', diameter: 4 } };
const cut = (t: number, z: number, x0: number, y0: number, x1: number, y1: number): string => `TOOL CALL ${t} Z S2000\nL X${x0} Y${y0} Z+5 R0 FMAX\nL Z${z} F200\nL X${x1} Y${y1}\nL Z+50 R0 FMAX\n`;
/** 물림마다 그 면을 위로 놓은 소재(X · Y · 두께) */
const heid = (x: number, y: number, z: number, ...parts: string[]): string => `BEGIN PGM A MM\nBLK FORM 0.1 Z X+0 Y+0 Z-${z}\nBLK FORM 0.2 X+${x} Y+${y} Z+0\n${parts.join('')}M30\nEND PGM A MM\n`;
const TOP = heid(60, 40, 20, cut(2, -3, -5, 10, 65, 10));
const front = (z = -6): string => heid(60, 20, 40, cut(2, z, -5, 10, 65, 10));
const BACK = heid(60, 20, 40, cut(2, -5, -5, 10, 65, 10));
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
const ready = (): boolean => /같습니다|다릅니다|않습니다|고치십시오|고르십시오/.test(says());
const pickOf = (id: string): HTMLSelectElement => $<HTMLSelectElement>(`#${id}`)!;
const set = (el: HTMLInputElement | HTMLSelectElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const moves = (id: string): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>(`#${id}-move input`)];
const [ADD_LOW, ADD_SIDE] = ['아래에서 깎는 프로그램 더하기…', '옆에서 깎는 프로그램 더하기…'];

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
async function openList(text = TOP, app = start(), lang = 'ko', name = 'one.h'): Promise<NcViewerApp> {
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

describe('599차 옆에서 깎는 물림', () => {
  it('더하면 앞면을 위로 세워 가운데에 놓고, 다른 면이면 위로 올 면을 고른다. 같은 면의 것끼리만 같은 자리에 놓을 수 있다', async () => {
    await openList();
    await settled(1);
    choose(ADD_SIDE, ['front.h', bytes(front())]);
    await settled(2);
    expect([listed()[1], pickOf('stl2-up').selectedOptions[0]!.textContent, moves('stl2').map((el) => el.value).join()]).toEqual(['옆 / front.h', '-Y', '0,20,0']);
    // 뒷면의 홈을 깎는 물림이 아직 없다
    expect([says(), why()]).toEqual(['찾은 차이는 없지만, 아래 까닭으로 같다고 하지는 않습니다.', [expect.stringMatching(/^목표 모양에 물림들이 깎는 어느 쪽에서도 보이지 않는 면이 있습니다.* · X [\d.]+ Y [\d.]+ Z -[\d.]+$/)]]);
    choose(ADD_SIDE, ['back.h', bytes(BACK)]);
    await settled(3);
    // 처음에는 앞면을 깎는다고 본다: 뒷면의 홈은 여전히 보이지 않는다
    expect(why()).toHaveLength(1);
    set(pickOf('stl3-up'), '4');
    await settled(3);
    expect([says(), why(), hints().filter((t) => t.startsWith('옆에서 본 차이')), listed()]).toEqual(['위와 옆에서 보이는 면이 목표 모양과 같습니다.', [], [], ['위 / 연 문서', '옆 / front.h', '옆 / back.h']]);
    // 같은 면을 위로 올린 것이 없으면 같게 놓을 것도 없다
    const JOIN = (n: number): HTMLButtonElement => named(`${n}번째 물림: 같은 쪽 물림과 같게 놓기`);
    expect([JOIN(2), JOIN(3)]).toEqual([null, null]);
    choose(ADD_SIDE, ['fine.h', bytes(front(-6.5))]);
    await settled(4);
    set(moves('stl4')[1]!, '19');
    await settled(4);
    const off = says();
    JOIN(4).click();
    await settled(4);
    expect([off, listed()[3], says()]).toEqual([expect.stringMatching(/다릅니다/), '옆 / fine.h / 2번째 물림과 같음', '목표 모양과 1곳에서 다릅니다.']);
    // 쪽을 바꾸면 그쪽의 물림과 같게 놓고, 옆으로 되돌리면 다시 제 자리다
    set(sideOf(4), '0');
    await settled(4);
    expect(listed()[3]).toBe('위 / fine.h / 1번째 물림과 같음');
    set(sideOf(4), '2');
    await settled(4);
    expect([listed()[3], moves('stl4').map((el) => el.value).join()]).toEqual(['옆 / fine.h', '0,20,0']);
  });

  it('자리는 그 물림의 좌표와 줄로 적고, 누르면 그 옆에서 본 상자를 그린다', async () => {
    await openList();
    await settled(1);
    choose(ADD_SIDE, ['front.h', bytes(front(-5))]);
    choose(ADD_SIDE, ['back.h', bytes(BACK)]);
    await settled(3);
    set(pickOf('stl3-up'), '4');
    await settled(3);
    // 남은 살은 60 × 4 × 1. 그 물림의 홈 가운데 y 10, 깎은 바닥 −5에서 목표 −6까지
    expect(rowsOf()).toEqual([expect.stringMatching(/^옆에 남은 살 1 mm · 부피 약 240 mm³ · X (29|30|31)(\.\d+)? Y 10 Z -5 → -6 · 2번째 물림\(옆\) · front\.h · 줄 7 · L X65 Y10$/)]);
    expect(hints().filter((t) => /^옆에서 본 차이의 줄|화살표|물림마다 깎는 쪽/.test(t))).toHaveLength(3);
    // 600차: 그 바닥(y 6, 면에서 0.05 띄움)을 칠한 목표 모양을 본다
    const last = (): Scene3d => fake.state.scenes.at(-1) as Scene3d;
    const shown = (): string[] => [...new Set(last().meshes.flatMap((m) => (m.id.startsWith('shape-') ? [m.id.replace(/-[\d-]+$/, '')] : [])))];
    const checks = (): boolean[] => ['shape-paint', 'shape-paint-goal'].map((id) => $<HTMLInputElement>(`#${id}`)!.checked);
    $('#shape-paint-goal')!.click();
    expect([shown(), checks()]).toEqual([['shape-goal', 'shape-spot'], [false, true]]);
    const { positions, origin } = last().meshes.find((m) => m.id === 'shape-spot')!;
    expect([...new Set(positions.filter((_, k) => k % 3 === 1))].map((y) => Math.round((y + origin![1]) * 100) / 100)).toEqual([5.95]);
    // 칠하지 않은 면을 누르면 아무 줄도 고르지 않고, 칠한 조각을 누르면 그 줄이다
    const current = (): string | null => places()[0]!.getAttribute('aria-current');
    fake.state.onPick!({ id: 'shape-goal', index: 0, point: [30, 0, -4] });
    expect(current()).toBe(null);
    fake.state.onPick!({ id: 'shape-spot', index: 3, point: [30, 6, -10] });
    await vi.waitFor(() => expect(current()).toBe('true'));
    // 한 번에 한 그림만
    $('#shape-paint')!.click();
    expect([shown(), checks()]).toEqual([['shape', 'shape-under', 'shape-rest'], [true, false]]);
    $('#shape-paint')!.click();
    expect([shown(), checks()]).toEqual([[], [false, false]]);
    const from = { ...fake.cam0, ...dirToAngles([0.3, 0.8, 0.5]) } as CameraState;
    [fake.state.flown, fake.state.cam] = [[], from];
    places()[0]!.click();
    const cam = fake.state.flown[0] as CameraState;
    // 뒤에서 보고 있었으면 앞(−Y)이 보이게 돌린다. 600차: 폭 4 · 깊이 6인 홈의 바닥이 보이게 거의 정면으로. 상자는 연 문서의 좌표로 y 5 ~ 6에 있다
    expect([cameraBasis(from).back[1]! > 0.2, cameraBasis(cam).back[1]! < -0.9]).toEqual([true, true]);
    expect([cam.target[1]! >= 4.9 && cam.target[1]! <= 6.1, Math.round(cam.target[2]!)]).toEqual([true, -10]);
    // 옆의 줄을 누르면 목표 모양이다. 소재로 바꿔 그 앞면을 눌러도 그 줄을 고른다
    expect([shown(), checks()]).toEqual([['shape-goal', 'shape-spot'], [false, true]]);
    $('#shape-paint')!.click();
    places()[0]!.removeAttribute('aria-current');
    fake.state.onPick!({ id: 'shape-rest-0', point: [30, 5, -10] });
    expect(await until(() => places()[0]?.getAttribute('aria-current') === 'true')).toBe(true);
    // 602차: 바로 위의 윗면(y 3 ~ 7)을 파먹은 자리가 겹쳐도, 옆 홈의 바닥을 누르면 옆의 줄이고 윗면을 누르면 위의 줄이다
    choose('위에서 깎는 프로그램 더하기…', ['deep.h', bytes(heid(60, 40, 20, cut(2, -1, -5, 5, 65, 5)))]);
    await settled(4);
    $('#shape-paint')!.click();
    const chosen = (): string | undefined => places().find((b) => b.getAttribute('aria-current') === 'true')?.textContent!.slice(0, 5);
    fake.state.onPick!({ id: 'shape-rest-0', point: [30, 5, -10] });
    expect([await until(() => chosen() === '옆에 남은'), checks()]).toEqual([true, [true, false]]);
    fake.state.onPick!({ id: 'shape-0-0', point: [30, 5, -1] });
    expect(await until(() => chosen() === '위에서 파')).toBe(true);
  });

  it('깎는 쪽을 잘못 고르면 고칠 것을 말한다', async () => {
    await openList();
    await settled(1);
    choose(ADD_LOW, ['front.h', bytes(front())]);
    await settled(2);
    set(pickOf('stl2-up'), '5');
    await settled(2);
    // 물림이 둘뿐이면 592차의 말투로
    expect(says()).toBe('더한 프로그램은 아래가 아니라 옆에서 깎습니다. 위로 올 면을 고치거나, 물림을 차례로 늘어놓고 깎는 쪽을 옆으로 고르십시오.');
    set(sideOf(2), '2');
    await settled(2);
    expect([says().startsWith('찾은 차이는 없지만'), pickOf('stl2-up').value]).toEqual([true, '5']);
    set(pickOf('stl2-up'), '1');
    await settled(2);
    expect(says()).toBe('2번째 물림(옆) · 옆이 아니라 위나 아래에서 깎습니다. 깎는 쪽이나 위로 올 면을 고치십시오.');
  });

  it('다섯 언어에서 한국어가 남지 않는다', async () => {
    const left: string[] = [];
    const seen: string[] = [];
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) {
      history.replaceState(null, '', `/opencad-nc/${lang}/`);
      const app = start();
      const dispose = await installLocalization(document.getElementById('app')!);
      try {
        await openList(TOP, app, lang);
        const add = translate(ADD_SIDE, lang);
        expect(await until(() => button(add) && $('#shape-status'))).toBe(true);
        choose(add, ['front.h', bytes(front(-5))]);
        expect(await until(() => places().length === 1)).toBe(true);
        await vi.waitFor(() => expect(korean()).toEqual([])).catch(() => left.push(...korean().map((x) => `${lang}: ${x}`)));
        seen.push(rowsOf()[0]!.split(' · ').filter((x) => !/[XYZ] /.test(x) && !x.includes('mm³')).join(' · '));
      } finally {
        dispose();
      }
      for (const s of RARE) if (/[가-힣]/.test(translate(s, lang, true))) left.push(`${lang}: ${translate(s, lang, true)}`);
    }
    expect(left).toEqual([]);
    expect(seen).toEqual([
      'Excess material on the side 1 mm · Setup 2 (from the side) · front.h · Line 7 · L X65 Y10',
      'Restmaterial an der Seite 1 mm · Aufspannung 2 (Seitenfläche) · front.h · Zeile 7 · L X65 Y10',
      '横側の削り残し 1 mm · 段取り2（横から） · front.h · 行 7 · L X65 Y10',
      '侧面残留余量 1 mm · 第 2 次装夹（从侧面） · front.h · 第 7 行 · L X65 Y10',
    ]);
  }, 20_000);
});

/** 화면에 한꺼번에 띄우기 어려운 글 */
const RARE = [
  '3번째 물림(옆)',
  '2번째 물림(옆)에 적은 소재가 견준 소재 밖으로 3 mm 나갑니다.',
  '목표 모양이 2번째 물림(옆)의 소재와 겹치지 않습니다. 그 물림에서 놓는 자리를 고치십시오.',
  '연 문서에서 깎는 쪽에 비스듬한 쪽에서 깎습니다. 비스듬히 깎는 물림은 함께 견줄 수 없습니다. 이 물림을 빼십시오.',
  '옆이 아니라 위나 아래에서 깎습니다. 깎는 쪽이나 위로 올 면을 고치십시오.',
  '위나 아래가 아니라 옆에서 깎습니다. 깎는 쪽을 옆으로 고르거나 위로 올 면을 고치십시오.',
  '더한 프로그램은 아래가 아니라 옆에서 깎습니다. 위로 올 면을 고치거나, 물림을 차례로 늘어놓고 깎는 쪽을 옆으로 고르십시오.',
  '더한 프로그램은 연 문서에서 깎는 쪽에 비스듬한 쪽에서 깎습니다. 비스듬히 깎는 물림은 함께 견줄 수 없습니다. 따로 견주십시오.',
  '위와 아래와 옆에서 보이는 면이 목표 모양과 같습니다.',
  '위와 옆에서 보이는 면이 목표 모양과 같습니다.',
  '옆에서 파먹은 곳 0.5 mm',
  '목표 모양에 물림들이 깎는 어느 쪽에서도 보이지 않는 면이 있습니다(물림을 더하지 않은 옆의 구멍이나 안에서 넓어지는 곳). 그 면은 견주지 않았습니다.',
];
