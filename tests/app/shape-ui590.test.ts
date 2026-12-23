// @vitest-environment jsdom
/**
 * 590차: 견주기 탭의 「깎은 모양」 묶음(src/app/shape-ui.ts). 판정과 수치의 글 · 자리마다의 줄과 3D 칠하기 · 그만두기와 실패 · 깎기 탭의 값을 고친 뒤 · 판재 · 기운 면 · 네 언어.
 * 셈의 답은 tests/shape590.test.ts가 본다. 워커는 같은 일(shapeReplies)을 이 스레드에서, 칸은 긴 변 40개로 줄여 돌린다.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraState, Scene3d } from 'opencad-viewer3d';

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
import { TOOLS_KEY } from '../../src/app/faces';
import { installLocalization } from '../../src/app/i18n';
import { translate } from '../../site/i18n.mjs';
import { RecentStore } from '../../src/app/recent';
import { gridFor } from '../../src/sim/grid';
import type { ShapeInput } from '../../src/sim/shape';
import { shapeReplies, type ShapeReply } from '../../src/sim/shape-protocol';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

useSimTimers();

/** 워커 대신: hold면 답을 붙들어 둔다 */
class ShapeWorker {
  static all: ShapeWorker[] = [];
  static hold = false;
  onmessage: ((ev: { data: ShapeReply }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  dead = false;
  input: ShapeInput | null = null;
  constructor(
    readonly url: URL,
    readonly options: { name: string },
  ) {
    ShapeWorker.all.push(this);
  }
  postMessage(input: ShapeInput): void {
    this.input = input;
    const s = input.spec;
    const spec = gridFor({ min: [s.x0, s.y0, s.bottom], max: [s.x0 + (s.nx - 1) * s.dx, s.y0 + (s.ny - 1) * s.dy, s.top] }, 40);
    if (ShapeWorker.hold) return;
    const g = shapeReplies({ ...input, spec });
    const step = (): void => {
      const r = this.dead ? null : g.next();
      if (!r || r.done) return;
      this.onmessage?.({ data: r.value });
      setTimeout(step);
    };
    setTimeout(step);
  }
  terminate(): void {
    this.dead = true;
  }
}

const HEAD = '%\nO1\n(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=6. - DRILL)\nG21 G90 G17\n';
const EDGE = 'T1 M6\nG0 X0 Y0\nZ5\nG1 Z-1 F100\nG1 X100\nG1 Y80\nG1 X0\nG1 Y0\nG0 Z5\n';
const slot = (x: number, z: number, back = false): string => `G0 X${back ? 70 : 20} Y${x}\nG1 Z${z} F100\nG1 X${back ? 20 : 70}\nG0 Z5\n`;
const HOLE = 'T2 M6\nG0 X85 Y60\nG0 Z2\nG1 Z-5\nG0 Z5\n';
const A = HEAD + EDGE + slot(20, -2) + slot(40, -2) + HOLE;
/** 첫 홈을 0.2 깊게, 구멍을 빼고, 둘째 홈은 거꾸로 */
const B = HEAD + EDGE + slot(20, -2.2) + slot(40, -2, true);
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
const box = (): HTMLElement => $('#cmp-shape')!;
const says = (): string => $('#shape-status')?.textContent ?? '';
const button = (text: string): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>('.panel-body button')].find((b) => b.textContent === text);
const press = (text: string): void => button(text)!.click();
const last = (): Scene3d => fake.state.scenes[fake.state.scenes.length - 1] as Scene3d;
const painted = (): number => last().meshes.filter((m) => m.id.startsWith('shape-')).length;
const rows = (): string[] => [...box().querySelectorAll('.prop-row')].map((e) => [...e.children].map((c) => c.textContent).join(' = '));
const places = (): HTMLElement[] => [...box().querySelectorAll<HTMLElement>('[data-shape]')];
const ready = (): boolean => /같습니다|다릅니다|않습니다|못했습니다/.test(says());

function start(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
async function openDoc(text = A, name = 'a.nc', app = start()): Promise<NcViewerApp> {
  expect(await app.openBuffer(name, bytes(text))).toBe(true);
  app.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  expect(await until(() => $('.panel-body .prop-group'))).toBe(true);
  return app;
}
function choose(text: string, name = 'b.nc', lang = 'ko'): void {
  const file = new File([text], name);
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes(text) });
  press(translate('다른 프로그램과 견주기…', lang));
  const input = $<HTMLInputElement>('.panel-body input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [file] });
  input.dispatchEvent(new Event('change'));
}

beforeAll(async () => {
  await import('../../src/app/panel-info');
  await import('../../src/app/sim');
  await import('../../src/app/notices');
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
  ShapeWorker.hold = false;
  Object.assign(fake.state, { scenes: [], cam: fake.cam0, flown: [], light: [], disposed: 0, opened: [], hold: null });
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('590차 깎은 모양', () => {
  it('판정 · 부피 · 깊이 · 자리마다의 줄을 보이고, 줄을 누르면 칠한 소재를 올리고 그리로 간다', async () => {
    await openDoc();
    const plain = last();
    choose(B);
    expect(await until(ready)).toBe(true);
    expect(says()).toBe('깎은 모양이 2곳에서 다릅니다.');
    // 구멍: 원기둥 5와 118° 끝(107.4), 홈: (50 × 10 + 25π) × 0.2 = 115.7
    expect(rows().slice(0, 3)).toEqual(['견준 파일이 더 깎은 부피 = 약 116 mm³ · 1곳', '견준 파일이 덜 깎은 부피 = 약 107 mm³ · 1곳', '가장 큰 깊이 차이 = 5 mm']);
    expect(places().map((b) => b.textContent!.replace(/X [\d.]+ Y [\d.]+/, 'X Y'))).toEqual(['견준 파일이 0.2 mm 더 깊음 · 부피 약 116 mm³ · X Y Z -2 → -2.2', '견준 파일이 5 mm 덜 깊음 · 부피 약 107 mm³ · X Y Z -5 → 0']);
    expect(places()[1]!.textContent).toContain('X 85 Y 60');
    // 견주는 워커는 끝냈고, 누르기 전에는 칠하지 않는다
    expect([ShapeWorker.all.length, ShapeWorker.all[0]!.dead, ShapeWorker.all[0]!.options.name, painted()]).toEqual([1, true, 'opencad-nc-shape', 0]);
    const cb = $<HTMLInputElement>('#shape-paint')!;
    expect(cb.checked).toBe(false);
    places()[1]!.click();
    expect([places().map((b) => b.getAttribute('aria-current')), cb.checked, painted() > 0, last().lines.length]).toEqual([[null, 'true'], true, true, 0]);
    // 둘레 상자 열두 모서리와 가장 큰 차이의 세로 선, 카메라는 구멍 쪽으로
    expect(fake.state.light.at(-1)).toBe(13);
    const cam = fake.state.flown.at(-1) as CameraState;
    expect([Math.round(cam.target[0]), Math.round(cam.target[1])]).toEqual([85, 60]);
    // 길의 차이로 가면 칠한 것을 거두고 두 길을 다시 보인다
    $<HTMLButtonElement>('[aria-label="다음 차이"]')!.click();
    expect([places().map((b) => b.getAttribute('aria-current')), $<HTMLInputElement>('#shape-paint')!.checked, painted(), last().lines.some((l) => l.id === 'cmp-old-cut')]).toEqual([[null, null], false, 0, true]);
    $<HTMLInputElement>('#shape-paint')!.click();
    expect(painted()).toBeGreaterThan(0);
    // 칠한 소재를 누르면 그 자리의 줄로
    fake.state.onPick!({ kind: 'mesh', id: last().meshes.find((m) => m.id.startsWith('shape-'))!.id, index: 0, point: [40, 20, -2.1] });
    expect(places().map((b) => b.getAttribute('aria-current'))).toEqual(['true', null]);
    press('견주기 끄기');
    expect([painted(), last().lines.length, last().meshes.length, fake.state.cam]).toEqual([0, plain.lines.length, plain.meshes.length, fake.cam0]);
  });

  it('길이 달라도 모양이 같으면 같다고, 모르는 것이 있으면 까닭과 함께 같다고 하지 않는다. 깎기 탭의 공구 표를 고치고 돌아오면 다시 견준다', async () => {
    await openDoc();
    choose(HEAD + HOLE + EDGE + slot(20, -1) + slot(20, -2, true) + slot(40, -2));
    expect(await until(ready)).toBe(true);
    expect([says(), $('#cmp-status')!.textContent!.startsWith('차이'), box().querySelector('.shape-why'), $('#shape-paint')]).toEqual(['깎은 모양이 같습니다.', true, null, null]);

    const bare = (t: string): string => t.replace(/\(T1.*\n/, '');
    await openDoc(bare(A));
    choose(bare(A).replace('X70', 'X70.001'));
    expect(await until(ready)).toBe(true);
    expect(says()).toBe('찾은 차이는 없지만, 아래 까닭으로 같다고 하지는 않습니다.');
    expect([...box().querySelectorAll('.shape-why li')].map((e) => e.textContent)).toEqual(['지름을 몰라 기본값(6 mm)으로 깎은 공구: T1', '날 끝 모양을 몰라 평 엔드밀로 깎은 공구: T1']);
    expect(box().textContent).toContain('「깎기」 탭의 공구 표에서 지름과 날 끝을 고른 뒤');
    const made = ShapeWorker.all.length;
    // 값이 그대로면 다시 셈하지 않는다
    window.opencadApp!.setPanelTab('info');
    window.opencadApp!.setPanelTab('cmp');
    expect([ShapeWorker.all.length, ready()]).toEqual([made, true]);
    window.opencadApp!.setPanelTab('info');
    localStorage.setItem(TOOLS_KEY, JSON.stringify({ 1: { kind: 'flat', diameter: 10 } }));
    window.opencadApp!.setPanelTab('cmp');
    expect(await until(() => says() === '깎은 모양이 같습니다.')).toBe(true);
    expect(ShapeWorker.all.length).toBe(made + 1);
  });

  it('셈하는 동안 그만둘 수 있고, 메모리가 모자라면 그렇게 말하고, 다른 문서를 열면 워커를 끝낸다', async () => {
    ShapeWorker.hold = true;
    const app = await openDoc();
    choose(B);
    expect(await until(() => ShapeWorker.all[0]?.input)).toBe(true);
    ShapeWorker.all[0]!.onmessage!({ data: { type: 'progress', done: 0.426 } });
    expect(says()).toBe('두 프로그램을 끝까지 깎아 견주는 중… 42%');
    press('그만두기');
    expect([says(), ShapeWorker.all[0]!.dead]).toEqual(['깎은 모양 견주기를 그만두었습니다.', true]);
    press('깎은 모양 견주기');
    expect(await until(() => ShapeWorker.all[1]?.input)).toBe(true);
    // 끝낸 워커의 늦은 사건은 버린다
    const fault = (message: string): Event => Object.assign(new Event('error', { cancelable: true }), { message });
    ShapeWorker.all[0]!.onerror!(fault('Uncaught RangeError: Array buffer allocation failed'));
    expect(says()).toMatch(/준비하는 중|견주는 중/);
    ShapeWorker.all[1]!.onerror!(fault('Uncaught RangeError: Array buffer allocation failed'));
    expect([says(), $('#shape-status')!.getAttribute('role'), ShapeWorker.all[1]!.dead]).toEqual(['깎은 모양을 견주지 못했습니다: 메모리가 모자랍니다.', 'alert', true]);
    press('다시 시도');
    expect(await until(() => ShapeWorker.all[2]?.input)).toBe(true);
    expect(await app.openBuffer('c.nc', bytes(A))).toBe(true);
    expect(ShapeWorker.all[2]!.dead).toBe(true);
  });

  it('판재: 포켓 깊이가 다르면 같은 묶음으로', async () => {
    const panel = (depth: number): string =>
      ['[H', 'VERSION="4.0 Alpha"', '_BSX=300', '_BSY=200', '_BSZ=19', '', '<100 \\WerkStck\\', 'LA="300"', 'BR="200"', 'DI="19"', '', '<112 \\Tasche\\', 'XA="100"', 'YA="100"', 'LA="80"', 'BR="40"', 'RD="5"', 'WI="0"', `TI="${depth}"`, 'ZT="0"', 'XY="80"', 'T_="101"', 'F_="5"', '', '!', ''].join('\n');
    await openDoc(panel(6), 'a.mpr');
    choose(panel(8), 'b.mpr');
    expect(await until(ready)).toBe(true);
    expect(says()).toMatch(/^깎은 모양이 1곳에서 다릅니다\./);
    // (80 × 40 − (4 − π)·25) × 2 = 6357
    const volume = Number(/약 ([\d,]+) mm³/.exec(rows()[0]!)![1]!.replace(',', ''));
    expect(Math.abs(volume / 6357 - 1)).toBeLessThan(0.02);
    expect(places()[0]!.textContent).toContain('견준 파일이 2 mm 더 깊음');
  });

  it('기운 면 하나만 깎는 프로그램은 그 면에서 견주고, 칠한 소재와 자리를 공작물 자리로 돌려 놓는다', async () => {
    const tilt = (z: number): string => `%\nO1\n(T1 D=10. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\nT1 M6\nG0 X0 Y0 Z50\nG68.2 X0 Y0 Z0 I0 J90 K0\nG53.1\nG0 X5 Y5 Z20\nG1 Z${z} F300\nG1 X40\nG0 Z50\nG69\nM30\n`;
    await openDoc(tilt(-4));
    choose(tilt(-5));
    expect(await until(ready)).toBe(true);
    expect(places()).toHaveLength(1);
    expect(rows().find((r) => r.startsWith('깎은 면'))).toMatch(/기움 90°/);
    places()[0]!.click();
    const m = last().meshes.find((x) => x.id.startsWith('shape-'))!;
    expect(m.matrix).toBeTruthy();
    // I0 J90 K0: 면의 +Z는 공작물의 −Y. 깊이 4~5는 Y 4~5, 면의 Y 5는 공작물의 Z 5
    const cam = fake.state.flown.at(-1) as CameraState;
    expect(cam.target.map((v) => Math.round(v))).toEqual([expect.any(Number), expect.closeTo(5, 0), expect.closeTo(5, 0)]);
    expect(cam.target[0]).toBeGreaterThan(-1);
    expect(cam.target[0]).toBeLessThan(46);
  });

  it('네 언어의 화면에 한국어가 남지 않는다', async () => {
    const left: string[] = [];
    let seen = 0;
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) {
      history.replaceState(null, '', `/opencad-nc/${lang}/`);
      const t = A.replace(/\(T1.*\n/, '').replace('G21', 'G21 G54');
      const app = start();
      const dispose = await installLocalization(document.getElementById('app')!);
      try {
        await openDoc(t, 'a.nc', app);
        expect(await until(() => button(translate('다른 프로그램과 견주기…', lang)))).toBe(true);
        choose(t.replace('Z-5', 'Z-4').replace('G54', 'G55').replace('X70', 'X70.05'), 'b.nc', lang);
        expect(await until(() => $('#shape-paint'))).toBe(true);
        places()[0]!.click();
        // 번역층은 마디가 바뀐 다음 차례에 옮긴다
        expect(await until(() => !/[가-힣]/.test(says()))).toBe(true);
        const walk = document.createTreeWalker(box(), NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          seen++;
          if (/[가-힣]/.test(n.textContent!)) left.push(`${lang}: ${n.textContent}`);
        }
      } finally {
        dispose();
      }
    }
    // 화면에 한꺼번에 띄우기 어려운 글
    const rare: string[] = [];
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) for (const s of RARE) if (/[가-힣]/.test(translate(s, lang, true))) rare.push(`${lang}: ${translate(s, lang, true)}`);
    expect([left, rare]).toEqual([[], []]);
    expect(seen).toBeGreaterThan(60);
  }, 20_000);
});

const RARE = [
  '두 파일의 이동이 1,234,567개라 시간이 걸립니다.',
  '깎은 모양을 견주려고 준비하는 중…',
  '두 프로그램을 끝까지 깎아 견주는 중… 42%',
  '깎은 모양 견주기를 그만두었습니다.',
  '깎은 모양 견주기',
  '깎은 모양을 견주지 못했습니다: 메모리가 모자랍니다.',
  '깎은 모양이 같습니다.',
  '깎은 모양이 12곳에서 다릅니다.',
  '견준 파일이 0.2 mm 덜 깊음',
  '칸보다 좁은 곳 12곳',
  '급속이 소재를 지난 곳도 깎은 것으로 셌습니다.',
  '소재를 깎는 이동이 두 파일에서 똑같습니다(차례와 방향은 보지 않음).',
  '견주지 못한 부분에 적은 것이 있습니다.',
  '연 문서 · 고른 면 밖에서 깎거나 방향을 모르는 절삭 12개는 견주지 않았습니다.',
  '자리를 몰라 깎지 않은 이동 12개',
  '시작 자리를 몰라 어림한 절삭 12개',
  '반지름 보정(G41/G42)을 켠 절삭 12개는 보정량을 몰라 적은 길로 깎았습니다.',
  '작업 좌표계를 둘 이상 쓰는데(\ue000) 서로의 자리를 몰라 적은 좌표 그대로 겹쳐 깎았습니다.',
  '파일에 적은 소재가 다릅니다(100 × 80 × 20 mm → 120 × 80 × 20 mm). 둘을 모두 담는 상자에서 깎았습니다.',
  '지름을 적지 않아 다른 쪽 파일의 지름으로 깎은 공구: T1',
  '파일마다 지름이 달라 깎기 탭의 값을 연 문서에만 쓴 공구: T1',
  '두 파일에 같은 방향에서 깎는 면이 없어 깎은 모양을 견주지 않습니다.',
  '깎기 범위를 알 수 없어 깎은 모양을 견주지 않습니다.',
  '깎아 보지 않은 가공 12개',
  '깎은 면',
  '파일에 적은 소재',
  '깎기 탭에서 정한 소재',
  '한쪽 파일에 적은 소재와 다른 쪽의 절삭 범위를 모두 담는 상자',
];
