// @vitest-environment jsdom
/**
 * 591차: 목표 모양(STL)과 견주는 「견주기」 탭(src/app/target-ui.ts). 판정과 자리의 글 · 3D 칠하기 · 놓는 자리와 단위 · 허용치 · 그만두기와 실패 · 네 언어.
 * 셈의 답은 tests/target591.test.ts가 본다. 워커는 같은 일(shapeJob)을 이 스레드에서, 칸은 긴 변 40개로 줄여 돌린다.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraState, Scene3d } from 'opencad-viewer3d';

const fake = vi.hoisted(() => {
  const cam0 = { target: [30, 20, 0], yaw: -0.8, pitch: 0.6, distance: 300, projection: 'perspective', fovY: 0.8 };
  const state = { scenes: [] as unknown[], cam: cam0 as unknown, flown: [] as unknown[], onPick: null as ((p: unknown) => void) | null };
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
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
    dispose(): void {}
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
import { binary, moved, steps } from '../stl-parts';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';
import { shapeAnswers } from './shape-answers';

useSimTimers();

/** 워커 대신: hold면 견주기를 붙들어 둔다 */
class ShapeWorker {
  static all: ShapeWorker[] = [];
  static hold = false;
  onmessage: ((ev: { data: ShapeReply }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  dead = false;
  input: ShapeInput | null = null;
  private readonly job = shapeAnswers((data) => this.dead || this.onmessage?.({ data }));
  constructor(_url: URL, o: { name: string }) {
    // 깎기 탭의 워커는 답하지 않는다
    if (o.name === 'opencad-nc-shape') ShapeWorker.all.push(this);
    else this.dead = true;
  }
  postMessage(ask: ShapeInput | StlAsk): void {
    if (this.dead) return;
    if ('stl' in ask) return void this.job(ask);
    this.input = ask;
    if (ShapeWorker.hold) return;
    const s = ask.spec;
    void this.job(ask.goal!.own ? ask : { ...ask, spec: gridFor({ min: [s.x0, s.y0, s.bottom], max: [s.x0 + (s.nx - 1) * s.dx, s.y0 + (s.ny - 1) * s.dy, s.top] }, 40) });
  }
  terminate(): void {
    this.dead = true;
  }
}

const HEAD = '%\nO1\n(T1 D=10. CR=0. - FLAT END MILL)\nG21 G90 G17\n';
const nc = (z: number, head = HEAD): string => `${head}T1 M6\nG0 X15 Y15\nZ2\nG1 Z${z} F100\nG1 X35\nG1 Y25\nG1 X15\nG1 Y15\nG1 Y20\nG1 X35\nG0 Z5\n`;
/** 60 × 40 × 20 판의 10~40 × 10~30 포켓, 깊이 5 */
const part = steps(-20, [[0, 0, 60, 40, 0], [10, 10, 40, 30, -5]]);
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
const rows = (el: ParentNode): string[] => [...el.querySelectorAll('.prop-row')].map((e) => [...e.children].map((c) => c.textContent).join(' = '));
const places = (): HTMLElement[] => [...box().querySelectorAll<HTMLElement>('[data-shape]')];
const ready = (): boolean => /같습니다|다릅니다|않습니다|못했습니다|고치십시오/.test(says());
const set = (el: HTMLInputElement | HTMLSelectElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const moves = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('.stl-move')];

function start(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
async function openDoc(text = nc(-5), name = 'a.nc', app = start()): Promise<NcViewerApp> {
  expect(await app.openBuffer(name, bytes(text))).toBe(true);
  app.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  expect(await until(() => $('.panel-body .prop-group'))).toBe(true);
  return app;
}
function choose(data: ArrayBuffer, name = 'part.stl', open = '목표 모양(STL·3MF·OBJ)과 견주기…'): HTMLInputElement {
  const file = new File([], name);
  Object.defineProperty(file, 'arrayBuffer', { value: async () => data });
  press(open);
  const input = $<HTMLInputElement>('.panel-body input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [file] });
  input.dispatchEvent(new Event('change'));
  return input;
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
  ShapeWorker.hold = false;
  Object.assign(fake.state, { scenes: [], cam: fake.cam0, flown: [] });
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('591차 목표 모양과 견주기', () => {
  it('남은 살과 파먹은 곳을 부피 · 깊이 · 자리로 적고, 줄을 누르면 칠한 소재를 올리고 그리로 간다. 끄면 처음대로', async () => {
    await openDoc(nc(-5.2));
    const plain = last();
    const input = choose(binary(part));
    expect([input.accept, input.multiple]).toEqual(['.stl,.3mf,.obj', false]);
    expect(await until(ready)).toBe(true);
    // 모서리 (1 − π/4) · 25 × 5 넷 = 107.3, 바닥 (600 − 21.5) × 0.2 = 115.7
    expect(says()).toBe('목표 모양과 5곳에서 다릅니다.');
    expect(rows(box()).slice(0, 3)).toEqual(['남은 살 = 약 108 mm³ · 4곳', '파먹은 곳 = 약 116 mm³ · 1곳', '가장 큰 깊이 차이 = 5 mm']);
    expect(rows(box()).slice(-2)).toEqual(['소재 = 60 × 40 × 20 mm', '소재를 정한 것 = 절삭 범위와 목표 모양을 모두 담는 상자']);
    // 부피가 큰 것부터: 바닥, 모서리 넷
    expect(places().map((b) => b.textContent!.replace(/ · X.*/, ''))).toEqual(['파먹은 곳 0.2 mm · 부피 약 116 mm³', ...Array(4).fill(expect.stringMatching(/^남은 살 5 mm · 부피 약 2(6\.9|7) mm³$/))]);
    expect(places()[0]!.textContent).toMatch(/Z -5\.2 → -5$/);
    expect([...document.querySelectorAll('.panel-body .prop-group')].flatMap((g) => rows(g)).slice(0, 2)).toEqual(['연 문서 = a.nc', '목표 모양 = part.stl']);
    expect(rows($('#stl-range')!.parentNode!).slice(-2)).toEqual(['목표 모양의 범위 = X 0 ~ 60 · Y 0 ~ 40 · Z -20 ~ 0 mm', '절삭 범위로 어림한 소재 = X 8 ~ 42 · Y 8 ~ 32 · Z -7.2 ~ 0 mm']);
    expect([painted(), ShapeWorker.all.map((w) => w.dead)]).toEqual([0, [true]]);
    places()[1]!.click();
    expect([$<HTMLInputElement>('#shape-paint')!.checked, painted() > 0, last().lines.length]).toEqual([true, true, 0]);
    const cam = fake.state.flown.at(-1) as CameraState;
    expect([10, 40]).toContain(Math.round(cam.target[0] / 10) * 10);
    // 칠한 소재를 누르면 그 자리의 줄로(다른 탭에 있어도)
    window.opencadApp!.setPanelTab('info');
    fake.state.onPick!({ kind: 'mesh', id: last().meshes.find((m) => m.id.startsWith('shape-'))!.id, index: 0, point: [25, 20, -5.2] });
    expect(places().map((b) => b.getAttribute('aria-current'))).toEqual(['true', null, null, null, null]);
    press('견주기 끄기');
    // 칠한 것을 거둔 뒤 아래 띠에 「고른 것 shape-0-0」(깎인 소재)이 남지 않는다
    expect(document.body.textContent).not.toMatch(/고른 것 (shape|깎인 소재)/);
    expect([painted(), last().lines.length, last().meshes.length, fake.state.cam, $('#cmp-shape')]).toEqual([0, plain.lines.length, plain.meshes.length, fake.cam0, null]);
  });

  it('단위를 고르고 옮기면 다시 견주고, 소재 윗면 가운데에 맞춘다. 수가 아니면 그대로 두고 알린다', async () => {
    localStorage.setItem(TOOLS_KEY, JSON.stringify({ 1: { kind: 'flat', diameter: 10 } }));
    const path = [[35, 15], [35, 25], [15, 25], [15, 15], [15, 20], [35, 20]].map(([x, y]) => `L X+${x} Y+${y}\n`).join('');
    await openDoc(`BEGIN PGM A MM\nBLK FORM 0.1 Z X+0 Y+0 Z-20\nBLK FORM 0.2 X+60 Y+40 Z+0\nTOOL CALL 1 Z S2000\nL X+15 Y+15 Z+5 R0 FMAX\nL Z-5 F200\n${path}L Z+50 R0 FMAX\nM30\nEND PGM A MM\n`, 'a.h');
    // 가운데 밑이 원점인 inch STL
    choose(binary(moved(part, 1 / 25.4, [-30 / 25.4, -20 / 25.4, 20 / 25.4])));
    expect(await until(ready)).toBe(true);
    expect($('#stl-range .v')!.textContent).toBe('X -1.181 ~ 1.181 · Y -0.787 ~ 0.787 · Z 0 ~ 0.787 mm');
    // 소재를 파일에 적었으면 STL을 옮겨도 소재는 그대로다
    const stockAt = $('#stl-stock .v')!.textContent;
    expect(rows($('#stl-stock')!.parentNode!).at(-1)).toBe('소재의 범위 = X 0 ~ 60 · Y 0 ~ 40 · Z -20 ~ 0 mm');
    set($<HTMLSelectElement>('#stl-unit')!, 'inch');
    expect(await until(() => $('#stl-range .v')!.textContent === 'X -30 ~ 30 · Y -20 ~ 20 · Z 0 ~ 20 mm')).toBe(true);
    expect(says()).toBe('목표 모양이 소재와 겹치지 않습니다. 파일의 단위와 놓는 자리를 고치십시오.');
    press('소재 윗면 가운데에 맞춤');
    expect(await until(() => moves().map((el) => el.value).join() === '30,20,-20')).toBe(true);
    expect(await until(() => says() === '목표 모양과 4곳에서 다릅니다.')).toBe(true);
    expect([$('#stl-range .v')!.textContent, $('#stl-stock .v')!.textContent]).toEqual([stockAt, stockAt]);
    const n = ShapeWorker.all.length;
    set($<HTMLSelectElement>('#stl-tol')!, '0.5');
    expect(await until(() => ShapeWorker.all.length === n + 1 && ready())).toBe(true);
    expect(ShapeWorker.all.at(-1)!.input!.tol).toBe(0.5);
    // 탭을 다녀와도 고른 값이 남고 다시 셈하지 않는다
    window.opencadApp!.setPanelTab('info');
    window.opencadApp!.setPanelTab('cmp');
    expect([ShapeWorker.all.length, ready(), $<HTMLSelectElement>('#stl-unit')!.value, $<HTMLSelectElement>('#stl-tol')!.value, moves().map((el) => el.value)]).toEqual([n + 1, true, 'inch', '0.5', ['30', '20', '-20']]);
    const made = ShapeWorker.all.length;
    set(moves()[0]!, '1e9');
    expect([moves()[0]!.getAttribute('aria-invalid'), $('.num-err')?.textContent, ShapeWorker.all.length]).toEqual(['true', '-100,000~100,000 사이의 수를 넣으십시오.', made]);
    // 빈칸은 0
    set(moves()[1]!, '');
    expect([moves()[1]!.value, moves()[0]!.getAttribute('aria-invalid')]).toEqual(['0', 'true']);
    expect(await until(() => ShapeWorker.all.length === made + 1 && ready())).toBe(true);
    expect($('#stl-range .v')!.textContent).toBe('X 0 ~ 60 · Y -20 ~ 20 · Z -20 ~ 0 mm');
    press('파일 좌표 그대로');
    expect([moves().map((el) => el.value), moves()[0]!.getAttribute('aria-invalid')]).toEqual([['0', '0', '0'], null]);
    expect($('.num-err')).toBeNull();
    expect(await until(() => $('#stl-range .v')!.textContent!.startsWith('X -30') && says().startsWith('목표 모양이 소재와'))).toBe(true);
  });

  it('셈하는 동안 그만둘 수 있고, STL이 아니거나 메모리가 모자라면 그렇게 말하고, 다른 문서를 열면 워커를 끝낸다', async () => {
    ShapeWorker.hold = true;
    const app = await openDoc();
    choose(binary(part));
    expect(await until(() => ShapeWorker.all[0]?.input)).toBe(true);
    ShapeWorker.all[0]!.onmessage!({ data: { type: 'progress', done: 0.426 } });
    expect(says()).toBe('프로그램을 끝까지 깎아 목표 모양과 견주는 중… 42%');
    press('그만두기');
    expect([says(), ShapeWorker.all[0]!.dead]).toEqual(['깎은 모양 견주기를 그만두었습니다.', true]);
    press('깎은 모양 견주기');
    expect(await until(() => ShapeWorker.all[1]?.input)).toBe(true);
    ShapeWorker.all[1]!.onmessage!({ data: { type: 'failed', why: 'Array buffer allocation failed' } });
    expect([says(), $('#shape-status')!.getAttribute('role'), ShapeWorker.all[1]!.dead]).toEqual(['깎은 모양을 견주지 못했습니다: 메모리가 모자랍니다.', 'alert', true]);
    choose(bytes(nc(-5)), 'b.stl', '다른 목표 모양 고르기');
    expect(await until(() => says() === '깎은 모양을 견주지 못했습니다: STL·3MF·OBJ 파일이 아니거나 삼각형이 없습니다')).toBe(true);
    expect(rows(document)).toContain('목표 모양 = b.stl');
    choose(binary(part), 'c.stl', '다른 목표 모양 고르기');
    expect(await until(() => ShapeWorker.all[3]?.input)).toBe(true);
    expect(await app.openBuffer('c.nc', bytes(nc(-5)))).toBe(true);
    expect(ShapeWorker.all[3]!.dead).toBe(true);
  });

  it('깎기 탭에서 다른 면을 고르고 돌아오면 그 면을 견준다', async () => {
    const tilt = 'G0 X0 Y0 Z50\nG68.2 X0 Y0 Z0 I0 J90 K0\nG53.1\nG0 X5 Y5 Z20\nG1 Z-4 F300\nG1 X40\nG0 Z20\nG69\nM30\n';
    const app = await openDoc(nc(-5) + tilt);
    choose(binary(part));
    expect(await until(ready)).toBe(true);
    const face = (): string => rows(box()).find((r) => r.startsWith('깎은 면'))!;
    expect([face(), box().textContent!.includes('「깎기」 탭에서 깎을 면을 고른 뒤'), ShapeWorker.all.length]).toEqual(['깎은 면 = 똑바로 선 면', true, 1]);
    window.opencadApp!.setPanelTab('sim');
    expect(await until(() => $('[aria-label="깎을 면"]'))).toBe(true);
    const pick = $<HTMLSelectElement>('[aria-label="깎을 면"]')!;
    set(pick, [...pick.options].find((o) => o.value !== 'up')!.value);
    window.opencadApp!.setPanelTab('cmp');
    expect(await until(() => ShapeWorker.all.length === 2 && ready())).toBe(true);
    expect([ShapeWorker.all[1]!.input!.sides[0]!.moves.back !== undefined, face().includes('기움 90°')]).toEqual([true, true]);
    // STL을 읽는 동안 다른 면을 고르면 새 면으로 다시 읽는다(앞 면으로 잰 범위를 쓰지 않는다)
    const range = $('#stl-range .v')!.textContent;
    window.opencadApp!.setPanelTab('sim');
    expect(await until(() => $('[aria-label="깎을 면"]'))).toBe(true);
    const other = app.simPick()!.want;
    set($<HTMLSelectElement>('[aria-label="깎을 면"]')!, 'up');
    ShapeWorker.hold = true;
    window.opencadApp!.setPanelTab('cmp');
    const send = ShapeWorker.prototype.postMessage;
    let late = (): void => {};
    ShapeWorker.prototype.postMessage = function (ask) {
      late = () => send.call(this, ask);
    };
    expect(await until(() => ShapeWorker.all.length === 3)).toBe(true);
    ShapeWorker.prototype.postMessage = send;
    (app.simPick() as { want: string | null }).want = other;
    late();
    expect(await until(() => ShapeWorker.all.at(-1)!.input)).toBe(true);
    expect([ShapeWorker.all.length, ShapeWorker.all.at(-1)!.input!.sides[0]!.moves.back !== undefined, $('#stl-range .v')!.textContent]).toEqual([4, true, range]);
  });

  it('네 언어의 화면에 한국어가 남지 않는다', async () => {
    const left: string[] = [];
    let seen = 0;
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) {
      history.replaceState(null, '', `/opencad-nc/${lang}/`);
      const app = start();
      const dispose = await installLocalization(document.getElementById('app')!);
      try {
        await openDoc(nc(-4.8, HEAD.replace(/\(T1.*\n/, '')), 'a.nc', app);
        expect(await until(() => button(translate('목표 모양(STL·3MF·OBJ)과 견주기…', lang)))).toBe(true);
        choose(binary(part.slice(1)), 'part.stl', translate('목표 모양(STL·3MF·OBJ)과 견주기…', lang));
        expect(await until(() => $('#shape-paint'))).toBe(true);
        places()[0]!.click();
        const body = $('.panel-body')!;
        const texts = (): string[] => {
          const out = [...body.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')!);
          const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) out.push(n.textContent!);
          return out;
        };
        // 번역층은 마디가 바뀐 다음 차례에 옮긴다
        await vi.waitFor(() => expect(texts().filter((t) => /[가-힣]/.test(t))).toEqual([])).catch(() => left.push(...texts().filter((t) => /[가-힣]/.test(t)).map((t) => `${lang}: ${t}`)));
        seen += texts().length;
      } finally {
        dispose();
      }
    }
    // 화면에 한꺼번에 띄우기 어려운 글
    const rare: string[] = [];
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) for (const s of RARE) if (/[가-힣]/.test(translate(s, lang, true))) rare.push(`${lang}: ${translate(s, lang, true)}`);
    expect([left, rare]).toEqual([[], []]);
    expect(seen).toBeGreaterThan(120);
  }, 20_000);
});

const RARE = [
  '「깎기」 탭에서 깎을 면을 고른 뒤 이 탭으로 돌아오면 그 면을 견줍니다.',
  '깎기 탭에서 고른 면을 견준 파일에서는 깎지 않아 깎은 모양을 견주지 않습니다.',
  '목표 모양 파일을 읽는 중…',
  '프로그램을 끝까지 깎아 목표 모양과 견주는 중… 42%',
  '목표 모양과 12곳에서 다릅니다.',
  '목표 모양과 1,234곳에서 다릅니다. 아래 까닭으로 실제와 다를 수 있습니다.',
  '위에서 보이는 면이 목표 모양과 같습니다.',
  '파먹은 곳',
  '파먹은 곳 0.2 mm',
  '평균 0.35 mm',
  '목표 모양의 둘레 밖에서 소재 끝까지 이어진 남은 소재 약 42,000 mm³는 부품에 닿지 않아 세지 않았습니다.',
  '깎은 모양을 견주지 못했습니다: STL·3MF·OBJ 파일이 아니거나 삼각형이 없습니다',
  'STL 파일이 끝맺지 않아 읽은 삼각형 1,234개만 견줬습니다.',
  '파일에서 읽지 못한 삼각형 3개를 뺐습니다.',
  '이 앱이 저장한 깎은 모양이라 칸마다 잰 높이끼리만 견줬습니다. 칸보다 작은 차이는 알 수 없습니다.',
  '목표 모양에 위에서 보이지 않는 면이 있습니다(옆에서 판 곳이나 아랫면의 모양). 그 면은 견주지 않았습니다.',
  '목표 모양이 소재 밖으로 1.5 mm 나갑니다. 소재 안만 견줬습니다.',
  '목표 모양의 아랫면(Z -10) 밑에 남은 소재는 견주지 않았습니다.',
  '목표 모양이 소재와 겹치지 않습니다. 파일의 단위와 놓는 자리를 고치십시오.',
  '회전축을 돌려 깎는 면은 목표 모양이 어느 쪽으로 도는지 알 수 없어 견주지 않습니다.',
  '목표 모양(STL·3MF·OBJ)과 견주기',
  'X · Y · Z 옮길 거리(inch)',
];
