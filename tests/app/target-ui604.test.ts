// @vitest-environment jsdom
/**
 * 604차: 목표 모양과 견주는 화면 — 놓는 자리를 고쳐도 워커를 두고 이어 쓰는지(src/app/shape-ui.ts stays), 더한 파일 안에서 물림이 바뀐 자리와 옆으로 세운 물림을 말하고 눌러 나누는지(target-ui.ts seekAll · hintBox).
 * 606차: 고운 답을 기다리는 동안 보이는 성긴 칸의 어림(shape-ui.ts early).
 * 셈의 답은 tests/keep604.test.ts와 tests/turn-hint604.test.ts가 본다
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
import { binary, boxes } from '../stl-parts';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';
import { ShapeWorker, newest } from './shape-worker';

useSimTimers();


/** 60 × 40 × 20 판: 위에 X로 가로지른 홈(y 8~12, 깊이 3), 아래에 Y로 가로지른 홈(x 18~22, 깊이 4)과 y 34 너머의 단(깊이 2) */
const PART = boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0], [18, 0, -20, 22, 40, -16, 0], [0, 34, -20, 60, 40, -18, 0]]);
const TOOLS = { 1: { kind: 'flat', diameter: 10 }, 2: { kind: 'flat', diameter: 4 } };
const BLK = 'BLK FORM 0.1 Z X+0 Y+0 Z-20\nBLK FORM 0.2 X+60 Y+40 Z+0\n';
const cut = (t: number, z: number, x0: number, y0: number, x1: number, y1: number): string => `TOOL CALL ${t} Z S2000\nL X${x0} Y${y0} Z+5 R0 FMAX\nL Z${z} F200\nL X${x1} Y${y1}\nL Z+50 R0 FMAX\n`;
const heid = (...parts: string[]): string => `BEGIN PGM A MM\n${BLK}${parts.join('')}M30\nEND PGM A MM\n`;
const ROUGH = cut(2, -2, -5, 10, 65, 10);
const fine = (z = -3): string => cut(2, z, -5, 10, 65, 10);
const LOW = cut(2, -4, 20, -5, 20, 45) + cut(1, -2, -8, 1, 68, 1);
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
const ready = (): boolean => /같습니다|다릅니다|않습니다|못했습니다|고치십시오|않았습니다/.test(says());
const pickOf = (id: string): HTMLSelectElement => $<HTMLSelectElement>(`#${id}`)!;
const set = (el: HTMLInputElement | HTMLSelectElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const moves = (id: string): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>(`#${id}-move input`)];
const SAME = '위와 아래에서 보이는 면이 목표 모양과 같습니다.';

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
/** 「n번째 물림」의 묶음 */
const block = (n: number): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('.panel-body [aria-label]')].find((e) => e.getAttribute('aria-label') === `${n}번째 물림: 깎는 쪽`)?.closest<HTMLElement>('.prop-row')!.parentElement ?? undefined;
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
const settled = async (n: number): Promise<void> => expect(await until(() => !!block(n) && !block(n + 1) && ready() && !hints().includes('여는 중'))).toBe(true);
const about = (label: string): string | undefined => [...document.querySelectorAll('.panel-body .prop-row')].find((e) => e.querySelector('.k')?.textContent === label)?.querySelector('.v')?.textContent ?? undefined;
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
  ShapeWorker.reset();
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
const TOP = fine();
/** 문서를 열고 목표 모양을 고른다(목록은 펴지 않는다) */
async function openPart(text: string, app = start(), lang = 'ko', part = PART): Promise<NcViewerApp> {
  expect(await app.openBuffer(text.startsWith('%') ? 'one.nc' : 'one.h', bytes(text))).toBe(true);
  app.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  const open = translate('목표 모양(STL·3MF·OBJ)과 견주기…', lang);
  expect(await until(() => button(open))).toBe(true);
  choose(open, ['part.stl', binary(part)]);
  return app;
}

const NONE = '찾은 차이는 없지만, 아래 까닭으로 같다고 하지는 않습니다.';
describe('604차 놓는 자리를 고칠 때', () => {
  it('답을 받은 뒤에도 워커를 두고 파일을 다시 읽지 않는다. 다른 문서를 열거나 끄면 끝낸다', async () => {
    const app = await openPart(heid(TOP));
    expect(await until(ready)).toBe(true);
    const { worker } = newest();
    set(moves('stl')[0]!, '0.5');
    expect(await until(() => ShapeWorker.all.length === 2 && ready())).toBe(true);
    // 셈하는 사이에 또 고치면 앞의 것은 그만두고 같은 워커에 새로 맡긴다
    ShapeWorker.hold = 'cut';
    set(moves('stl')[0]!, '1');
    expect(await until(() => newest().finish && newest().input)).toBe(true);
    const held = newest();
    set(moves('stl')[0]!, '0');
    expect([held.dead, worker.gone]).toEqual([true, false]);
    ShapeWorker.hold = null;
    expect(await until(() => newest() !== held && ready())).toBe(true);
    expect([ShapeWorker.made, ShapeWorker.reads, newest().input!.goal!.m[9], says()]).toEqual([1, 1, 0, NONE]);
    // 소재와 겹치지 않는 자리에 놓았다가 돌아와도 그대로다
    set(moves('stl')[0]!, '900');
    expect(await until(() => says().startsWith('목표 모양이 소재와'))).toBe(true);
    set(moves('stl')[0]!, '0');
    expect(await until(() => says() === NONE)).toBe(true);
    expect([ShapeWorker.made, ShapeWorker.reads, worker.gone]).toEqual([1, 1, false]);
    // 답을 받은 뒤 워커가 멈추면 답은 그대로 두고, 다음에는 새 워커가 파일부터 읽는다
    worker.onerror!(new Event('error', { cancelable: true }));
    expect([says(), worker.gone]).toEqual([NONE, true]);
    set(moves('stl')[0]!, '0.5');
    expect(await until(() => ShapeWorker.made === 2 && ready())).toBe(true);
    const last = newest().worker;
    expect([ShapeWorker.reads, last.gone]).toEqual([2, false]);
    expect(await app.openBuffer('c.h', bytes(heid(ROUGH)))).toBe(true);
    expect(last.gone).toBe(true);
  });
});

describe('606차 고운 답을 기다리는 동안의 어림', () => {
  const box = (): HTMLElement => $('#cmp-shape')!;
  const rows = (): string[] => [...box().querySelectorAll('.prop-row')].slice(0, 3).map((e) => [...e.children].map((c) => c.textContent).join(' = '));
  const painted = (): boolean => (fake.state.scenes.at(-1) as { meshes: { id: string }[] }).meshes.some((m) => m.id.startsWith('shape-'));
  const rough = (): boolean => box()?.textContent!.includes('어림') ?? false;
  const paint = (): HTMLInputElement => $<HTMLInputElement>('#shape-paint')!;

  it('부피와 깊이만 어림이라고 적고 칠해 볼 수 있다. 자리의 목록과 판정은 고운 답에만 있다. 보던 칠은 이어지고, 또 고치면 거둔다', async () => {
    ShapeWorker.reset(40);
    Object.assign(ShapeWorker, { ahead: true, hold: 'fine' });
    await openPart(heid(fine(-3.4)));
    expect(await until(rough)).toBe(true);
    const said = korean();
    expect(rows()).toEqual([expect.stringMatching(/^파먹은 곳 = 어림 (8\d|9\d|10\d)(\.\d)? mm³$/), '가장 큰 깊이 차이 = 어림 0.4 mm']);
    expect([says().includes('중…'), box().textContent!.includes('성긴 칸(6 mm)'), box().querySelector('[data-shape]'), /\d곳|다릅니다/.test(box().textContent!)]).toEqual([true, true, null, false]);
    paint().click();
    expect(painted()).toBe(true);
    newest().finish!();
    expect([ready(), painted(), paint().checked, box().querySelectorAll('[data-shape]').length, rough()]).toEqual([true, true, true, 1, false]);
    // 칠한 것을 보다가 고치면 어림에도 칠하고, 어림이 온 뒤에 또 고치면 그것은 거둔다
    set(moves('stl')[0]!, '0.5');
    expect([painted(), rough()]).toEqual([false, false]);
    expect(await until(rough)).toBe(true);
    expect([painted(), paint().checked]).toEqual([true, true]);
    const held = newest();
    set(moves('stl')[0]!, '0');
    expect([held.dead, painted(), rough()]).toEqual([true, false, false]);
    expect(await until(rough)).toBe(true);
    // 끈 칠은 고운 답에서도 꺼져 있다
    paint().click();
    newest().finish!();
    expect([ready(), painted(), paint().checked]).toEqual([true, false, false]);
    // 그만두거나 실패하면 어림도 칠도 거둔다
    for (const [z, end, said] of [['-0.4', () => press('그만두기'), /그만두었습니다/], ['-0.3', () => newest().onerror!(new Event('error', { cancelable: true })), /못했습니다/]] as const) {
      set(moves('stl')[2]!, z);
      expect(await until(rough)).toBe(true);
      paint().click();
      expect(painted()).toBe(true);
      end();
      expect([said.test(says()), rough(), painted()]).toEqual([true, false, false]);
    }
    said.push('먼저 성긴 칸(0.5 mm)으로 견준 어림에서는 다른 곳이 보이지 않습니다. 작은 차이는 고운 칸의 답에서 말합니다.');
    expect(['en', 'de', 'ja', 'zh-CN'].flatMap((lang) => said.filter((x) => /[가-힣]/.test(translate(x, lang, true))).map((x) => `${lang}: ${x}`))).toEqual([]);
  });
});

describe('604차 견줄 부품을 바꿀 때', () => {
  it('파일을 읽는 사이에 앞의 부품으로 되돌리면 파일부터 다시 읽는다', async () => {
    const obj = (name: string, from: number, x: number): string => `o ${name}\n${[0, 1, 2, 3].map((k) => `v ${x + (k % 3 ? 10 : 0)} ${k > 1 ? 10 : 0} 0`).join('\n')}\nv ${x} 0 5\nf ${from} ${from + 1} ${from + 4}\nf ${from} ${from + 3} ${from + 2} ${from + 1}\nf ${from + 1} ${from + 2} ${from + 4}\nf ${from + 2} ${from + 3} ${from + 4}\nf ${from + 3} ${from} ${from + 4}\n`;
    await openPart(heid(TOP));
    expect(await until(ready)).toBe(true);
    choose('다른 목표 모양 고르기', ['two.obj', bytes(obj('a', 1, 0) + obj('b', 6, 30))]);
    expect(await until(() => pickOf('stl-part').options.length === 3 && ready())).toBe(true);
    const was = ShapeWorker.reads;
    ShapeWorker.hold = 'stl';
    set(pickOf('stl-part'), '0');
    expect(await until(() => ShapeWorker.reads === was + 1)).toBe(true);
    ShapeWorker.hold = null;
    set(pickOf('stl-part'), '-1');
    expect(await until(ready)).toBe(true);
    expect(ShapeWorker.reads).toBe(was + 2);
  });
});

describe('604차 물림이 바뀐 자리', () => {
  it('더한 파일 안에서 다시 뒤집은 것으로 보이면 그 파일을 적어 말하고, 누르면 그 파일 뒤에 물림이 생긴다', async () => {
    await openPart(heid(ROUGH));
    expect(await until(ready)).toBe(true);
    choose('아래에서 깎는 프로그램 더하기…', ['two.h', bytes(heid(LOW, 'STOP M5 ; FLIP BACK\n', TOP))]);
    expect(await until(() => hint() && ready())).toBe(true);
    expect([about('파일'), hint()!.slice(0, 3)]).toEqual(['two.h', [SEEN, '줄 14 · STOP M5 ; FLIP BACK · 앞 T1 → 뒤 T2', '여기서 나눠 견주기']]);
    go();
    await settled(3);
    expect([listed().map((t) => t.split(' / ').slice(0, 2).join(' / ')), says(), hint()]).toEqual([['위 / 연 문서', '아래 / two.h', '위 / 줄 14 · STOP M5 ; FLIP BACK'], SAME, null]);
  });

  it('옆으로 세워 깎는 토막이 있으면 어느 쪽이 위인지 함께 말하고, 누르면 옆 물림으로 나눈다. 네 언어에서 한국어가 남지 않는다', async () => {
    // 앞면(−Y)에 X로 가로지른 홈(z −12~−8, 깊이 6). 앞면을 위로 세우면 60 × 20이고, 그 한가운데가 원점이다
    const part = boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0], [0, 0, -12, 60, 6, -8, 0]]);
    const text = heid(TOP, 'STOP M5 ; SIDE\n', cut(2, -6, -35, 0, 35, 0));
    await openPart(text, start(), 'ko', part);
    expect(await until(() => hint() && ready())).toBe(true);
    expect(hint()).toEqual([
      '이 파일 안에서 공작물을 옆으로 세워 다시 물린 것으로 보입니다. 아래 자리에서 나눠 저마다 적은 쪽에서 깎은 것으로 보면 날이 목표 모양에 맞게 지나갑니다.',
      '줄 9 · STOP M5 ; SIDE · 앞 T2 → 뒤 T2 · 옆으로 세움(목표 모양의 -Y 쪽이 위)',
      '여기서 나눠 견주기',
      '목표 모양도 그렇게 세워 놓습니다. 실제로 물린 것과 다르면 나눈 뒤에 고치십시오.',
    ]);
    go();
    await settled(2);
    expect([listed()[1], pickOf('stl2-up').selectedOptions[0]!.textContent, says()]).toEqual(['옆 / 줄 9 · STOP M5 ; SIDE', '-Y', '위와 옆에서 보이는 면이 목표 모양과 같습니다.']);
    const left: string[] = [];
    for (const lang of ['en', 'de', 'ja', 'zh-CN']) {
      history.replaceState(null, '', `/opencad-nc/${lang}/`);
      const app = start();
      const dispose = await installLocalization(document.getElementById('app')!);
      try {
        await openPart(text, app, lang, part);
        expect(await until(() => $('#shape-turns'))).toBe(true);
        await vi.waitFor(() => expect(korean()).toEqual([])).catch(() => left.push(...korean().map((x) => `${lang}: ${x}`)));
      } finally {
        dispose();
      }
      for (const s of RARE) if (/[가-힣]/.test(translate(s, lang, true))) left.push(`${lang}: ${translate(s, lang, true)}`);
    }
    expect(left).toEqual([]);
  }, 20_000);
});

/** 화면에 한꺼번에 띄우기 어려운 글 */
const RARE = [
  '뒤집음',
  '처음과 같은 쪽이 위',
  '이 파일 안에서 공작물을 뒤집어 다시 물린 것으로 보입니다. 아래 자리 뒤의 이동을 위에서 깎은 것으로 보면 이미 깎은 데를 다시 지날 뿐인데, 반대쪽에서 깎은 것으로 보면 앞부분과 만나 남은 살을 모두 걷어 냅니다.',
];
