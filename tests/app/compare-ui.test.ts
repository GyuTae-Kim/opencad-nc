// @vitest-environment jsdom
/**
 * 575차: 「견주기」 탭(src/app/compare-ui.ts) — 정보 탭에서 파일 하나를 골라 연 문서와 공구가 지나는 길을 견준다.
 * 켜기·차이 수·오가기·양쪽 줄, 덧그린 장면(빠진 길 점선·더해진 길 실선·문서 경로 옅게), 끄면 문서 장면 그대로, 다시 읽으면 새 설정으로 다시, 다른 문서를 열면 멈춤.
 * 셈의 답은 tests/compare.test.ts가 본다. 뷰어 코어(WebGL)는 가짜(올린 장면과 카메라만 적는다), 해석은 워커와 같은 길(parseForView).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraState, LineSet3d, Scene3d } from 'opencad-viewer3d';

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
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      fake.state.opened.push(name);
      if (fake.state.hold) await fake.state.hold;
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
    dispose(): void {
      fake.state.disposed++;
    }
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { GONE_GROUP, NEW_GROUP } from '../../src/app/compare-ui';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

useSimTimers();

/** 공구 둘. 견줄 짝: 원호 → 직선, 이송만 바뀜, 한 자리에 이동 하나 더 */
const A = `%
O1
G21 G90 G17
T1 M6
S1000 M3
G0 X0 Y0 Z5.
G1 Z-2. F100
X100. F500
Y40.
G3 X80. Y60. I-20. J0
G1 X0
G0 Z5.
T2 M6
S2000 M3
G0 X20. Y20.
G1 Z-3. F80
X60. F400
G0 Z5.
M30
`;
const B = A.replace('G3 X80. Y60. I-20. J0', 'G1 X80. Y60.').replace('X60. F400', 'X60. F600').replace('G0 Z5.\nM30', 'Y45.\nG0 Z5.\nM30');
const bytes = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;

async function until(ok: () => unknown, ms = 4000): Promise<void> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) throw new Error('기다림 끝');
    await new Promise((r) => setTimeout(r));
  }
}
const $ = <T extends HTMLElement>(q: string): T | null => document.querySelector<T>(q);
const body = (): HTMLElement => $('.panel-body')!;
const button = (text: string): HTMLButtonElement | undefined => [...body().querySelectorAll('button')].find((b) => b.textContent === text || b.getAttribute('aria-label') === text);
const status = (): string => $('#cmp-status')?.textContent ?? '';
const tabs = (): string[] => [...document.querySelectorAll('.panel [role=tab]')].map((t) => t.textContent!);
const last = (): Scene3d => fake.state.scenes[fake.state.scenes.length - 1] as Scene3d;
const line = (id: string): LineSet3d | undefined => last().lines.find((l) => l.id === id);

async function openDoc(text = A, name = 'a.nc'): Promise<NcViewerApp> {
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
  const ok = await app.openBuffer(name, bytes(text));
  if (!ok) throw new Error(window.opencadApp!.state.error ?? '열지 못함');
  app.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  await until(() => body().querySelector('.prop-group'));
  return app;
}
/** 숨은 파일 칸에 파일을 넣는다(고르기 창 대신) */
function choose(text: string, name = 'b.nc', by = '다른 프로그램과 견주기…'): void {
  button(by)!.click();
  const input = body().querySelector<HTMLInputElement>('input[type=file]')!;
  const file = new File([text], name);
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes(text) });
  Object.defineProperty(input, 'files', { value: [file] });
  input.dispatchEvent(new Event('change'));
}
const settled = (): Promise<void> => until(() => /^차이|같습니다|: /.test(status()));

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
  Object.assign(fake.state, { scenes: [], cam: fake.cam0, flown: [], light: [], disposed: 0, opened: [], hold: null });
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('575차 견주기 탭', () => {
  it('파일을 고르면 탭이 생기고 차이의 수·빠진 길(점선)·더해진 길(실선)·값만 바뀐 이동을 보이고, 문서 경로는 옅어진다', async () => {
    await openDoc();
    expect(tabs()).not.toContain('견주기');
    const plain = last();
    const cut = plain.lines.find((l) => /^nc-/.test(l.id) && l.color)!;
    choose(B);
    await settled();
    expect(tabs()).toContain('견주기');
    expect(status()).toBe('차이 3곳');
    expect([...body().querySelectorAll('.warn-item')].map((b) => b.textContent)).toEqual([
      '줄 10T1 · 빠진 이동 1 · 더해진 이동 1',
      '줄 17T2 · 값만 바뀐 이동 1 · F400 → F600',
      '줄 18T2 · 빠진 이동 1 · 더해진 이동 2',
    ]);
    const [gone, fresh] = [line('cmp-old-cut')!, line('cmp-new-cut')!];
    expect([gone.group, gone.dashed, fresh.group, fresh.dashed]).toEqual([GONE_GROUP, true, NEW_GROUP, false]);
    expect(gone.color).not.toEqual(fresh.color);
    expect(line(cut.id)!.color![3]).toBeLessThan(cut.color![3]);
    // 문서 장면의 것은 건드리지 않는다
    expect(plain.lines.find((l) => l.id === cut.id)!.color).toEqual(cut.color);
    // 읽은 워커는 끝냈다
    expect([fake.state.opened, fake.state.disposed]).toEqual([['a.nc', 'b.nc'], 1]);
  });

  it('앞뒤로 오가면 그 자리를 강조하고 두 프로그램의 줄을 함께 보이며, 끝에서 처음으로 돈다', async () => {
    await openDoc();
    choose(B);
    await settled();
    const [prev, next] = [button('이전 차이')!, button('다음 차이')!];
    next.focus();
    next.click();
    expect($('#cmp-at')!.textContent).toBe('1 / 3');
    expect($('#cmp-here')!.textContent).toMatch(/줄 10 ?G3 X80\. Y60\. I-20\. J0.*줄 10 ?G1 X80\. Y60\./);
    expect(window.opencadApp!.state.selLine).toBe(9);
    // 원호(나눈 선분 여럿)와 직선이 함께 강조되고 카메라가 그리로 간다
    expect(fake.state.light.at(-1)).toBeGreaterThan(4);
    expect(fake.state.flown).toHaveLength(1);
    // 초점은 누른 단추에 남는다(목록·단추를 다시 만들지 않는다)
    expect([document.activeElement === next, next.isConnected]).toEqual([true, true]);
    next.click();
    // 값만 바뀐 자리는 길이 하나라 한쪽만 강조
    expect([$('#cmp-at')!.textContent, fake.state.light.at(-1), window.opencadApp!.state.selLine]).toEqual(['2 / 3', 1, 16]);
    expect($('#cmp-here')!.textContent).toMatch(/X60\. F400.*X60\. F600/);
    next.click();
    next.click();
    expect($('#cmp-at')!.textContent).toBe('1 / 3');
    prev.click();
    expect($('#cmp-at')!.textContent).toBe('3 / 3');
    expect([...body().querySelectorAll('[aria-current=true]')].map((b) => (b as HTMLElement).dataset.place)).toEqual(['2']);
  });

  it('덧그린 길을 3D에서 누르면 그 차이로 간다(카메라는 그대로)', async () => {
    await openDoc();
    choose(B);
    await settled();
    window.opencadApp!.setPanelTab('code');
    fake.state.onPick!({ kind: 'line', id: 'cmp-new-cut', index: 0, raw: 0, point: [90, 50, -2] });
    expect([window.opencadApp!.state.panelTab, $('#cmp-at')!.textContent, fake.state.flown.length]).toEqual(['cmp', '1 / 3', 0]);
  });

  it('끄면 장면이 문서 것 그대로(같은 객체)이고 탭·고른 줄·오가며 옮긴 카메라도 처음으로 돌아간다', async () => {
    await openDoc();
    const plain = last();
    choose(B);
    await settled();
    button('다음 차이')!.click();
    expect(fake.state.cam).not.toBe(fake.cam0);
    button('견주기 끄기')!.click();
    expect(last()).toBe(plain);
    expect(fake.state.cam as CameraState).toEqual(fake.cam0);
    expect([tabs().includes('견주기'), window.opencadApp!.state.panelTab, window.opencadApp!.state.selLine]).toEqual([false, 'info', -1]);
    expect(button('다른 프로그램과 견주기…')).toBeDefined();
  });

  it('줄 번호·빈칸·주석만 다른 파일은 같다고 하고 장면에 덧그리지 않는다', async () => {
    await openDoc();
    choose(A.replace(/\n(?=[GXYST])/g, '\nN5 ').replace(/M30/, '(END)\nM30'));
    await settled();
    expect(status()).toBe('공구가 지나는 길이 같습니다.');
    expect(last().lines.filter((l) => l.id.startsWith('cmp-'))).toEqual([]);
    expect(button('다음 차이')).toBeUndefined();
  });

  it('읽지 못하는 파일은 까닭을 탭에 알리고 문서는 그대로 — 다른 파일을 고르면 이어 견준다', async () => {
    await openDoc();
    choose('(only a comment)\nM30\n', 'empty.nc');
    await settled();
    expect($('#cmp-status')!.getAttribute('role')).toBe('alert');
    expect(status()).toMatch(/^empty\.nc: /);
    expect(last().lines.some((l) => l.id.startsWith('cmp-'))).toBe(false);
    choose(B, 'b.nc', '다른 파일 고르기');
    await until(() => status() === '차이 3곳');
  });

  it('읽는 동안 그만두거나 다른 문서를 열면 결과가 와도 붙지 않는다', async () => {
    const app = await openDoc();
    let go = (): void => {};
    fake.state.hold = new Promise<void>((r) => (go = r));
    choose(B);
    await until(() => fake.state.opened.length === 2);
    expect(button('그만두기')).toBeDefined();
    button('그만두기')!.click();
    expect([tabs().includes('견주기'), fake.state.disposed]).toEqual([false, 1]);
    choose(B);
    await until(() => fake.state.opened.length === 3);
    fake.state.hold = null;
    expect(await app.openBuffer('c.nc', bytes(A))).toBe(true);
    expect(fake.state.disposed).toBe(2);
    go();
    // 늦은 답의 뒷일은 모두 마이크로태스크다 — 다음 차례 하나면 끝난다
    await new Promise((r) => setTimeout(r));
    expect([tabs().includes('견주기'), last().lines.some((l) => l.id.startsWith('cmp-'))]).toEqual([false, false]);
  });

  it('문서를 다른 설정으로 다시 읽으면 견준 파일도 그 설정으로 다시 읽어 견준다', async () => {
    await openDoc();
    choose(B);
    await settled();
    button('다음 차이')!.click();
    fake.state.opened = [];
    await window.opencadApp!.reparse({ dialect: 'haas' });
    await until(() => status() === '차이 3곳' && line('cmp-new-cut'));
    expect(fake.state.opened).toEqual(['a.nc', 'b.nc']);
    expect([$('#cmp-at')!.textContent, tabs().filter((t) => t === '견주기').length]).toEqual(['차이 3곳', 1]);
  });

  it('576차: 회전축 각만 다르면 같다고 하지 않는다 — 그때만 연 문서를 각과 함께 한 번 더 읽고, 각을 「앞 → 뒤」로 보인다', async () => {
    const rot = (a: string): string => A.replace('T2 M6', `T2 M6\nG0 ${a}`);
    await openDoc(rot('A0.'));
    choose(rot('A90.'));
    await settled();
    // T2의 절삭 둘과 마지막 걸음(끝에서도 본다)
    expect([status(), [...body().querySelectorAll('.warn-item')].map((b) => b.textContent)]).toEqual(['차이 1곳', ['줄 17T2 · 값만 바뀐 이동 3 · A0 → A90']]);
    expect([fake.state.opened, fake.state.disposed]).toEqual([['a.nc', 'b.nc', 'a.nc'], 1]);
    expect(body().textContent).not.toContain('견주지 못한 부분');
  });

  it('576차: 길이 같아도 못 찾은 프로그램이나 한쪽에만 있는 그리지 않는 줄이 있으면 「같습니다」로 끝내지 않는다', async () => {
    const call = (n: number): string => A.replace('M30', `M98 P${n}\nM30`);
    await openDoc(call(1001));
    choose(call(1002));
    await settled();
    expect(status()).toBe('읽은 길은 같습니다. 견주지 못한 부분이 있습니다.');
    const box = [...body().querySelectorAll('.prop-group')].find((g) => g.textContent!.startsWith('견주지 못한 부분'))!;
    expect([...box.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['연 문서 · 찾지 못한 프로그램: O1001', '견준 파일 · 찾지 못한 프로그램: O1002', '그리지 않거나 어림한 줄 가운데 한쪽에만 있는 줄:']);
    expect([...box.querySelectorAll('.cmp-lines')].map((u) => u.textContent)).toEqual(['−줄 19 M98 P1001', '+줄 19 M98 P1002']);
    // 부르는 글이 같아도 그 안은 견주지 못했다
    choose(call(1001), 'c.nc', '다른 파일 고르기');
    await until(() => fake.state.opened.length === 3 && status().startsWith('읽은 길은'));
    expect(body().querySelectorAll('.cmp-lines')).toHaveLength(0);
  });

  it('576차: 글이 같은데 길이 다른 줄은 까닭을 함께 보인다 — 앞 줄의 끝점, 앞에서 정한 좌표계·G90/G91', async () => {
    const sq = (x: string, set = 'G54'): string => `G90 G21 G17\nT1 M6\nG10 L2 P1 X0 Y0 Z0\nG10 L2 P2 X5. Y0 Z0\nG54 G0 X0 Y0 Z5.\nG1 Z-1. F100\n${set}\nX${x}\nY10.\nX0\nG0 Z5.\nM30\n`;
    await openDoc(sq('20.'));
    choose(sq('25.'));
    await settled();
    button('다음 차이')!.click();
    const why = (): string[] => [...$('#cmp-here')!.querySelectorAll('.cmp-why')].map((p) => p.textContent!);
    expect(why()).toEqual(['줄 9 · 글은 같습니다. 앞 줄의 끝점이 달라진 만큼 함께 옮겨졌습니다.', '줄 10 · 글은 같습니다. 앞 줄의 끝점이 달라져 시작점이 다릅니다.']);
    choose(sq('20.', 'G55'), 'b.nc', '다른 파일 고르기');
    await until(() => status() === '차이 1곳' && button('다음 차이') && !why().length);
    button('다음 차이')!.click();
    // X20.·X0은 절대 좌표라 좌표계 탓, Y10.·G0 Z5.는 적지 않은 X가 앞 줄에서 이어진 것
    expect(why()).toEqual(['줄 8, 줄 10 · 글은 같습니다. 앞에서 정한 값(좌표계·G90/G91·평면 등)이 다릅니다. · G54 → G55', '줄 9, 줄 11 · 글은 같습니다. 앞 줄의 끝점이 달라진 만큼 함께 옮겨졌습니다.']);
    // 길과 각이 함께 다른 자리는 각도 보인다
    choose(sq('20.', 'G55\nA90.'), 'b.nc', '다른 파일 고르기');
    await until(() => status() === '차이 1곳' && button('다음 차이') && !why().length);
    expect(body().querySelector('.warn-item')!.textContent).toMatch(/빠진 이동 4 · 더해진 이동 4 · A0 → A90$/);
  });
});

describe('577차 판재 가공 견주기', () => {
  const mpr = (body: string, size = 600): string => `[H\nVERSION="4.0 Alpha"\n[001\nL="${size}"\n<100 \\WerkStck\\\nLA="L"\nBR="400"\nDI="18"\n${body}!\n`;
  const drill = (x: number, y: number, more = ''): string => `<102 \\BohrVert\\\nXA="${x}"\nYA="${y}"\nTI="10"\nDU="5"\n${more}`;
  const pocket = (la: number): string => `<112 \\Tasche\\\nXA="300"\nYA="200"\nLA="${la}"\nBR="40"\nTI="6"\n`;
  const P = mpr(`${drill(50, 50, 'AN="5"\nAB="32"\n')}${pocket(80)}${drill(500, 300, 'TNO="142"\n')}`);
  // 줄의 셋째 구멍만 깊이 12, 포켓 90, 공구 143, 구멍 하나 더(멀리)
  const Q = mpr(`${drill(50, 50, 'AN="2"\n')}${drill(114, 50).replace('"10"', '"12"')}${drill(146, 50, 'AN="2"\n')}${pocket(90)}${drill(500, 300, 'TNO="143"\n')}${drill(500, 100)}`);

  it('정보 탭에서 켜고, 차이 수·3D 두 모양·오가기·두 파일의 줄을 보이고, 끄면 문서 장면 그대로다', async () => {
    await openDoc(P, 'a.mpr');
    const plain = last();
    choose(Q, 'b.mpr');
    await settled();
    // 연 문서도 가공의 모양까지 한 번 더 읽는다(워커는 하나)
    expect([fake.state.opened, fake.state.disposed]).toEqual([['a.mpr', 'b.mpr', 'a.mpr'], 1]);
    expect(tabs()).toEqual(['가공', '변수', '코드', '정보', '깎기', '견주기']);
    expect(status()).toBe('차이 4곳');
    expect([...body().querySelectorAll('.warn-item')].map((b) => b.textContent)).toEqual([
      '줄 9수직 구멍 · 윗면 · Ø5 · X 114 Y 50 · 바뀐 가공 1 · 깊이 10 → 12',
      '줄 16포켓 · 윗면 · 깊이 6 · X 300 Y 200 · 바뀐 가공 1 · 길이 80 → 90',
      '줄 22수직 구멍 · 윗면 · Ø5 · 깊이 10 · X 500 Y 300 · 바뀐 가공 1 · 쓰는 공구 T142 → T143',
      '+ 줄 38수직 구멍 · 윗면 · Ø5 · 깊이 10 · X 500 Y 100 · 더해진 가공 1',
    ]);
    const [gone, fresh] = [line('cmp-old-cut')!, line('cmp-new-cut')!];
    expect([gone.group, gone.dashed, fresh.group, fresh.dashed]).toEqual(['빠진 가공·바뀌기 전', true, '더해진 가공·바뀐 뒤', false]);
    // 구멍은 원 24 + 축 1, 포켓은 네 변. 공구만 바뀐 구멍은 덧그리지 않는다
    expect([gone.positions.length / 6, fresh.positions.length / 6]).toEqual([25 + 4, 25 + 4 + 25]);
    const mesh = (s: Scene3d): number[] => s.meshes.filter((m) => m.id.startsWith('mpr-op-')).map((m) => m.color[3]);
    expect(mesh(last()).every((v, i) => v < mesh(plain)[i]!)).toBe(true);
    button('다음 차이')!.click();
    expect([$('#cmp-at')!.textContent, window.opencadApp!.state.selLine, fake.state.light.at(-1), fake.state.flown.length]).toEqual(['1 / 4', 8, 50, 1]);
    expect([...$('#cmp-here')!.querySelectorAll('.cmp-lines .tx')].map((e) => e.textContent)).toEqual(['<102 \\BohrVert\\ XA="50" YA="50" TI="10" DU="5" AN="5" AB="32"', '<102 \\BohrVert\\ XA="114" YA="50" TI="12" DU="5"']);
    // 3D에서 누른 더해진 구멍으로
    fake.state.onPick!({ kind: 'line', id: 'cmp-new-cut', index: 0, raw: 40, point: [500, 100, 18] });
    expect([$('#cmp-at')!.textContent, window.opencadApp!.state.selLine]).toEqual(['4 / 4', -1]);
    button('견주기 끄기')!.click();
    expect([last() === plain, tabs().includes('견주기'), window.opencadApp!.state.panelTab]).toEqual([true, false, 'info']);
  });

  it('같은 판, 판 값만 다름, 한쪽에만 있는 모르는 가공, 차례만 다름을 갈라 말한다', async () => {
    await openDoc(P, 'a.mpr');
    choose(P, 'b.mpr');
    await settled();
    expect(status()).toBe('판과 가공이 같습니다.');
    const again = async (text: string, done: string): Promise<void> => {
      choose(text, 'c.mpr', '다른 파일 고르기');
      await until(() => status() === done);
    };
    await again(P.replace('L="600"', 'L="650"'), '가공은 같고 판 값이 다릅니다.');
    expect(body().textContent).toContain('길이600 → 650 mm');
    await again(P.replace('\n!', '\n<130 \\Mystery\\\nXA="5"\nYA="6"\n!'), '읽은 가공은 같습니다. 견주지 못한 부분이 있습니다.');
    expect([...body().querySelectorAll('.cmp-lines li')].map((e) => e.textContent)).toEqual(['+줄 28 <130 \\Mystery\\ XA="5" YA="6"']);
    await again(mpr(`${drill(500, 300, 'TNO="142"\n')}${drill(50, 50, 'AN="5"\nAB="32"\n')}${pocket(80)}`), '가공은 같고 차례가 다릅니다.');
    expect(body().textContent).toContain('차례가 다른 가공1');
  });

  it('판재 파일과 공구 경로, MPR과 PGI는 견주지 않고 까닭을 말한다', async () => {
    await openDoc(P, 'a.mpr');
    choose(A);
    await settled();
    expect([$('#cmp-status')!.getAttribute('role'), status()]).toEqual(['alert', 'b.nc: 공구 경로가 있는 프로그램(G-code·Heidenhain)은 그런 프로그램과, 판재 가공 파일(MPR·PGI·XML)은 판재 가공 파일과 견줍니다.']);
    choose('<pgi><panel length="600" width="400" thickness="18"><hole x="50" y="50" z="0" diameter="5" depth="10" direction="z-"/></panel></pgi>', 'b.pgi', '다른 파일 고르기');
    await until(() => status().startsWith('b.pgi: MPR과 PGI·XML은 견주지 않습니다.'));
  });
});

it('577차: 이어 붙이는 줄 이름·새 글은 한 글로 네 사전에 있다 — 「+ 」와 「줄 N」을 따로 이으면 사전에서 찾지 못해 한국어로 남았다', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  for (const l of ['en', 'de', 'ja', 'zh-CN']) {
    const d = JSON.parse(readFileSync(resolve(__dirname, `../../site/locales/${l}.json`), 'utf8')) as Record<string, string>;
    expect([l, d['+ 줄 {0}']]).toEqual([l, expect.stringMatching(/^\+ [^가-힣]*\{0\}[^가-힣]*$/)]);
  }
});
