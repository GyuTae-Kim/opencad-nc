// @vitest-environment jsdom
/**
 * 595차: 목표 모양을 3MF · OBJ로 고르거나 끌어 놓는 화면(src/app/target-ui.ts · app.ts dropTarget) — 단위의 처음 값 · 견줄 부품 · 깨진 파일 · 기다리는 동안 바뀌는 입력 · 다섯 언어.
 * 읽기와 셈의 답은 tests/target595.test.ts · obj595.test.ts가, 고른 면은 target-ui591.test.ts가, 아래에서 깎는 프로그램의 값은 target-ui592.test.ts가 본다
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Scene3d } from 'opencad-viewer3d';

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
import { shapeJob, type ShapeReply, type StlAsk } from '../../src/sim/shape-protocol';
import { bytes, item, model, obj, solid, threemf } from '../mesh-files';
import { binary, boxes, moved } from '../stl-parts';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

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
  private readonly job = shapeJob((data) => this.dead || this.onmessage?.({ data }));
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

/** 60 × 40 × 20 판의 윗면에 X로 가로지른 홈(y 8~12, 깊이 3). 오른쪽에 작은 판 하나 더 */
const PART = boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0]]);
const SMALL = boxes([[70, 0, -20, 90, 20, 0, 1]]);
const TOOLS = { 1: { kind: 'flat', diameter: 10 }, 2: { kind: 'flat', diameter: 4 } };
const heid = (z: number): string => `BEGIN PGM A MM\nBLK FORM 0.1 Z X+0 Y+0 Z-20\nBLK FORM 0.2 X+60 Y+40 Z+0\nTOOL CALL 2 Z S2000\nL X-5 Y10 Z+5 R0 FMAX\nL Z${z} F200\nL X65 Y10\nL Z+50 R0 FMAX\nM30\nEND PGM A MM\n`;
const TOP = heid(-3);
const inch = threemf(model(solid(1, moved(PART, 1 / 25.4)), item(1), 'unit="inch"'));
const TWO = solid(1, PART, 'name="&lt;b&gt;판&lt;/b&gt;"') + solid(2, SMALL) + solid(3, SMALL, 'type="support"');
const two = threemf(model(TWO, item(1) + item(2) + item(3)));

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
const painted = (): number => last().meshes.filter((m) => m.id.startsWith('shape-')).length;
const places = (): string[] => [...document.querySelectorAll<HTMLElement>('#cmp-shape [data-shape]')].map((e) => e.textContent!);
const ready = (): boolean => /같습니다|다릅니다|않습니다|못했습니다|고치십시오|않았습니다/.test(says());
const pickOf = (id: string): HTMLSelectElement => $<HTMLSelectElement>(`#${id}`)!;
const names = (): string[] => [...pickOf('stl-part').options].map((o) => o.textContent!);
const range = (): string => $('#stl-range .v')!.textContent!;
const set = (el: HTMLInputElement | HTMLSelectElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const OPEN = '목표 모양(STL·3MF·OBJ)과 견주기…';
const AGAIN = '다른 목표 모양 고르기';
const SAME = '위에서 보이는 면이 목표 모양과 같습니다.';

function start(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 읽으면 그 바이트를 주는 파일(약속이면 풀릴 때) */
function fileOf(name: string, data: ArrayBuffer | Promise<ArrayBuffer>): File {
  const file = new File([], name);
  Object.defineProperty(file, 'arrayBuffer', { value: async () => (await data).slice(0) });
  return file;
}
function choose(open: string, name: string, data: ArrayBuffer | Promise<ArrayBuffer>): HTMLInputElement {
  press(open);
  const input = $<HTMLInputElement>('.panel-body input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [fileOf(name, data)] });
  input.dispatchEvent(new Event('change'));
  return input;
}
async function openDoc(text = TOP, app = start(), lang = 'ko', name = 'top.h'): Promise<NcViewerApp> {
  expect(await app.openBuffer(name, bytes(text))).toBe(true);
  app.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  expect(await until(() => button(translate(OPEN, lang)))).toBe(true);
  return app;
}
function drop(...files: File[]): void {
  const ev = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files, dropEffect: 'copy' } });
  document.body.dispatchEvent(ev);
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

describe('595차 3MF · OBJ를 목표 모양으로', () => {
  it('3MF는 적힌 단위로 시작하고 STL과 같은 말을 한다. 다른 단위를 고르면 그 단위로 견주고 알린다', async () => {
    await openDoc(heid(-3.2));
    choose(OPEN, 'part.stl', binary(PART));
    expect(await until(ready)).toBe(true);
    const want = [says(), places(), why(), range()];
    expect([want[0], pickOf('stl-unit').value, [...pickOf('stl-unit').options].map((o) => o.textContent)]).toEqual(['목표 모양과 1곳에서 다릅니다.', 'mm', ['mm', 'inch', 'cm', 'm', 'µm', 'ft']]);
    const input = choose(AGAIN, 'part.3mf', inch);
    expect(input.accept).toBe('.stl,.3mf,.obj');
    expect(await until(() => ready() && pickOf('stl-unit').value === 'inch')).toBe(true);
    expect([says(), places(), why(), range()]).toEqual(want);
    // 부품이 하나면 고를 것이 없다
    expect(pickOf('stl-part').closest<HTMLElement>('.prop-row')!.hidden).toBe(true);
    set(pickOf('stl-unit'), 'mm');
    expect(await until(() => ready() && range() === 'X 0 ~ 2.362 · Y 0 ~ 1.575 · Z -0.787 ~ 0 mm')).toBe(true);
    expect($('#cmp-shape')!.textContent).toContain('3MF에 적힌 단위(inch) 대신 고른 단위(mm)로 견줬습니다.');
    choose(AGAIN, 'part.obj', bytes(obj(PART, { quads: true })));
    expect(await until(() => ready() && range() === want[3])).toBe(true);
    expect([says(), places(), why(), pickOf('stl-unit').value]).toEqual([want[0], want[1], want[2], 'mm']);
  });

  it('부품이 여럿이면 모두를 견주고, 하나를 고르면 그것만. 이름은 글자 그대로, 다른 파일을 고르면 처음부터', async () => {
    await openDoc();
    choose(OPEN, 'two.3mf', two);
    expect(await until(ready)).toBe(true);
    const row = (): HTMLElement => pickOf('stl-part').closest<HTMLElement>('.prop-row')!;
    expect([row().hidden, names().map((t) => t.replace(/[\u2066-\u2069]/g, '')), pickOf('stl-part').value, range()]).toEqual([false, ['모두(2개)', '부품 1 · <b>판</b>', '부품 2'], '-1', 'X 0 ~ 90 · Y 0 ~ 40 · Z -20 ~ 0 mm']);
    expect(why()).toEqual(['목표 모양이 소재 밖으로 30 mm 나갑니다. 소재 안만 견줬습니다.']);
    expect($('#cmp-shape')!.textContent).toContain('3MF에서 부품이 아닌 물체(지지대 등) 1개는 뺐습니다.');
    set(pickOf('stl-part'), '0');
    expect(await until(() => says() === SAME)).toBe(true);
    expect([range(), names().length, row().hidden]).toEqual(['X 0 ~ 60 · Y 0 ~ 40 · Z -20 ~ 0 mm', 3, false]);
    // 탭을 다녀와도 고른 부품이 남는다
    const n = ShapeWorker.all.length;
    window.opencadApp!.setPanelTab('info');
    window.opencadApp!.setPanelTab('cmp');
    expect([pickOf('stl-part').value, says(), ShapeWorker.all.length]).toEqual(['0', SAME, n]);
    set(pickOf('stl-part'), '1');
    expect(await until(() => ready() && range().startsWith('X 70'))).toBe(true);
    expect(says()).toBe('목표 모양이 소재와 겹치지 않습니다. 파일의 단위와 놓는 자리를 고치십시오.');
    choose(AGAIN, 'one.obj', bytes(obj(PART)));
    expect(await until(() => says() === SAME)).toBe(true);
    expect([row().hidden, pickOf('stl-part').value]).toEqual([true, '-1']);
  });

  it('깨진 파일은 까닭을 말하고 앞 결과를 남기지 않는다. 늦게 읽힌 앞 파일은 새 파일을 이기지 않는다', async () => {
    await openDoc(heid(-3.2));
    choose(OPEN, 'part.3mf', inch);
    expect(await until(ready)).toBe(true);
    $<HTMLElement>('#cmp-shape [data-shape]')!.click();
    expect([places().length, painted() > 0]).toEqual([1, true]);
    choose(AGAIN, 'bad.3mf', inch.slice(0, 400));
    expect(await until(() => /못했습니다/.test(says()))).toBe(true);
    expect([says(), $('#shape-status')!.getAttribute('role'), places(), painted(), range(), pickOf('stl-unit').value]).toEqual(['깎은 모양을 견주지 못했습니다: 3MF 파일이 끝맺지 않았습니다. 다시 저장하거나 다시 받으십시오', 'alert', [], 0, '—', 'mm']);
    let send = (_: ArrayBuffer): void => {};
    choose(AGAIN, 'slow.3mf', new Promise((r) => (send = r)));
    expect(await until(() => says() === '목표 모양 파일을 읽는 중…')).toBe(true);
    choose(AGAIN, 'fast.obj', bytes(obj(PART)));
    expect(await until(ready)).toBe(true);
    const want = [says(), range(), ShapeWorker.all.length];
    send(two);
    expect(await until(() => range() !== want[1] || ShapeWorker.all.length !== want[2] || pickOf('stl-part').options.length > 1, 60)).toBe(false);
    expect([says(), $('.panel-body')!.textContent!.includes('fast.obj'), $('.panel-body')!.textContent!.includes('slow.3mf')]).toEqual([want[0], true, false]);
  });

  it('읽거나 셈하는 동안 입력이 바뀌면 새 값으로 다시 셈한다', async () => {
    ShapeWorker.cells = 12;
    const app = await openDoc();
    window.opencadApp!.setPanelTab('sim');
    expect(await until(() => app.simPick())).toBe(true);
    window.opencadApp!.setPanelTab('info');
    const sim = app.simPick()!;
    let own: unknown = null;
    vi.spyOn(sim, 'ownStock').mockImplementation(() => own as never);
    vi.spyOn(app, 'simPick').mockImplementation(() => sim);
    choose(OPEN, 'two.3mf', two);
    expect(await until(ready)).toBe(true);
    const swap = async (name: string, data: ArrayBuffer): Promise<void> => {
      choose(AGAIN, name, data);
      expect(await until(() => $('.panel-body')!.textContent!.includes(name))).toBe(true);
    };
    /** 바꾸는 일과, 그 자리에서 바로 앞 셈을 멈추는가(깎기 탭의 값은 답이 왔을 때 안다) */
    const changes: [string, () => unknown, boolean][] = [
      ['견줄 부품', () => set(pickOf('stl-part'), '0'), true],
      ['단위', () => set(pickOf('stl-unit'), 'cm'), true],
      ['단위 되돌림', () => set(pickOf('stl-unit'), 'mm'), true],
      ['허용치', () => set(pickOf('stl-tol'), '0.2'), true],
      ['돌림', () => set(pickOf('stl-turn'), '2'), true],
      ['옮김', () => set($<HTMLInputElement>('#stl-move input')!, '0.5'), true],
      ['목표 파일', () => swap('part.obj', bytes(obj(PART))), true],
      ['공구 표', () => localStorage.setItem(TOOLS_KEY, JSON.stringify({ ...TOOLS, 2: { kind: 'flat', diameter: 5 } })), false],
      ['소재', () => (own = { min: [-1, -1, -20], max: [61, 41, 0] }), false],
      ['둘째 프로그램', () => choose('아래에서 깎는 프로그램 더하기…', 'under.h', bytes(heid(-2))), true],
    ];
    const about = (w: ShapeWorker): string => !w.input ? `셈하지 않음(${says()})` : JSON.stringify([range(), w.input.tol, w.input.flip, w.input.goal, w.input.spec, w.input.sides.map((s) => [s.tools, Array.from(s.moves.back ?? [])])]);
    const bad: string[] = [];
    let seen = 0;
    for (const [name, run, here] of changes)
      for (const stage of ['stl', 'cut'] as const) {
        const undo: [HTMLSelectElement | HTMLInputElement, string][] = [...document.querySelectorAll<HTMLSelectElement>('.panel-body select')].map((el) => [el, el.value]);
        const was = about(newest());
        const moved0 = $<HTMLInputElement>('#stl-move input')!.value;
        const saved = [localStorage.getItem(TOOLS_KEY), own] as const;
        ShapeWorker.hold = stage;
        const n = ShapeWorker.all.length;
        set(pickOf('stl-tol'), pickOf('stl-tol').value);
        if (!(await until(() => ShapeWorker.all.length > n && newest().finish))) bad.push(`${stage} ${name}: 붙들지 못함`);
        const held = newest();
        await run();
        ShapeWorker.hold = null;
        if (here !== held.dead) bad.push(`${stage} ${name}: 앞 셈이 ${held.dead ? '멈춤' : '돌고 있음'}`);
        held.finish?.();
        if (!(await until(() => newest() !== held && newest().input && ready()))) bad.push(`${stage} ${name}: 다시 셈하지 않음(${says()})`);
        else if (!held.dead || about(newest()) === was) bad.push(`${stage} ${name}: 앞 값으로 셈함`);
        seen++;
        // 읽는 동안 바꾼 것은 되돌려 놓고 셈하는 동안 한 번 더. 파일을 바꾸면 놓는 값도 처음부터다
        if (stage === 'cut') continue;
        if (name === '둘째 프로그램') press('이 프로그램 빼기');
        else if (name === '목표 파일') await swap('two.3mf', two);
        else if (!here) {
          localStorage.setItem(TOOLS_KEY, saved[0]!);
          own = saved[1];
          window.opencadApp!.setPanelTab('info');
          window.opencadApp!.setPanelTab('cmp');
        } else if (name === '옮김') set($<HTMLInputElement>('#stl-move input')!, moved0);
        else for (const [el, v] of undo) if (el.value !== v) set(el, v);
        if (!(await until(ready))) bad.push(`${name}: 되돌리지 못함`);
      }
    expect([bad.join('\n'), seen]).toEqual(['', 20]);
  }, 20_000);

  it('연 프로그램이 있을 때 놓은 STL · 3MF · OBJ 하나는 견주고, 없거나 여럿이거나 판재면 전처럼 연다', async () => {
    const app = await openDoc();
    app.togglePanel(false);
    drop(fileOf('part.3MF', inch));
    expect(await until(() => says() === SAME)).toBe(true);
    expect([app.state().docName, $('.panel-body')!.textContent!.includes('part.3MF')]).toEqual(['top.h', true]);
    const opened = vi.spyOn(app, 'openFile').mockResolvedValue(false);
    const many = vi.spyOn(app, 'openFiles').mockResolvedValue(false);
    drop(fileOf('other.h', bytes(TOP)));
    drop(fileOf('a.stl', binary(PART)), fileOf('b.h', bytes(TOP)));
    expect([opened.mock.calls.length, many.mock.calls.length, says()]).toEqual([1, 1, SAME]);
    const none = start();
    const open = vi.spyOn(none, 'openFile').mockResolvedValue(false);
    drop(fileOf('part.obj', bytes(obj(PART))));
    expect(open.mock.calls.map(([f]) => (f as File).name)).toEqual(['part.obj']);
  });

  it('다섯 언어의 화면에 한국어가 남지 않는다: 부품 이름 · 단위 · 알림과 깨진 파일의 까닭', async () => {
    const attrs = 'unit="inch" xmlns:b="http://schemas.microsoft.com/3dmanufacturing/beamlattice/2017/02" requiredextensions="b"';
    const odd = threemf(model(TWO.replace('판', 'plate'), item(1) + item(2) + item(3) + item(9), attrs));
    const left: string[] = [];
    let seen = 0;
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) {
      history.replaceState(null, '', `/opencad-nc/${lang}/`);
      const app = start();
      const dispose = await installLocalization(document.getElementById('app')!);
      try {
        await openDoc(TOP, app, lang);
        choose(translate(OPEN, lang), 'odd.3mf', odd);
        expect(await until(() => $('#stl-part')?.querySelectorAll('option').length === 3)).toBe(true);
        set(pickOf('stl-unit'), 'mm');
        expect(await until(() => why().length > 1)).toBe(true);
        const texts = (): string[] => {
          const body = $('.panel-body')!;
          const out = [...body.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')!);
          const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) out.push(n.textContent!);
          return out;
        };
        const korean = (): string[] => texts().filter((t) => /[가-힣]/.test(t));
        await vi.waitFor(() => expect(korean()).toEqual([])).catch(() => left.push(...korean().map((t) => `${lang}: ${t}`)));
        seen += texts().length;
        choose(translate(AGAIN, lang), 'bad.3mf', inch.slice(0, 400));
        expect(await until(() => $('#shape-status')?.getAttribute('role') === 'alert')).toBe(true);
        await vi.waitFor(() => expect(korean()).toEqual([])).catch(() => left.push(...korean().map((t) => `${lang}: ${t}`)));
      } finally {
        dispose();
      }
      for (const s of RARE) if (/[가-힣]/.test(translate(s, lang, true))) left.push(`${lang}: ${translate(s, lang, true)}`);
    }
    expect(left).toEqual([]);
    expect(seen).toBeGreaterThan(200);
  }, 20_000);
});

/** 화면에 한꺼번에 띄우기 어려운 글 */
const RARE = [
  ...[
    '3MF 파일이 끝맺지 않았습니다. 다시 저장하거나 다시 받으십시오',
    '3MF 파일 안의 모델이 망가졌습니다. 다시 저장하십시오',
    '3MF 파일이 암호로 잠겨 있습니다. 암호 없이 저장한 파일을 고르십시오',
    '압축 파일 안에 3MF 모델이 없습니다',
    '3MF 파일이 이 앱에서 풀 수 없는 방식으로 압축돼 있습니다',
    '이 브라우저는 압축한 3MF를 풀 수 없습니다. STL로 저장하거나 브라우저를 최신판으로 올리십시오',
    '3MF 파일에 놓인 부품이 없습니다',
    '3MF 파일의 모양이 이 앱이 읽지 않는 확장으로만 적혀 있습니다. STL로 저장한 파일을 고르십시오',
    'OBJ 파일에 면이 없습니다',
    'STL·3MF·OBJ 파일이 아니거나 삼각형이 없습니다',
  ].map((t) => `깎은 모양을 견주지 못했습니다: ${t}`),
  'OBJ의 자유 곡면 3개는 읽지 않았습니다. 곡면을 삼각형으로 나눠 저장한 파일을 고르십시오.',
  '3MF가 가리키는 물체 3개를 읽지 못해 뺐습니다.',
  '3MF에 적힌 단위(µm) 대신 고른 단위(ft)로 견줬습니다.',
];
