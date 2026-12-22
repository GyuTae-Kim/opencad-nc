// @vitest-environment jsdom
/**
 * 휴대폰·터치 화면(app.ts): 좁은 화면 도구 막대, "보기 설정" 메뉴, 측정 띠, 손가락 기기의 파일 고르기·안내 글, 시작 화면의 최근 문서.
 * 뷰어 코어(WebGL)와 해석 워커는 가짜로 바꾼다 — 코어 쪽은 앱이 부르는 것만 흉내 내고 나머지 부르기는 null을 돌려준다.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  type Cb = (m: unknown) => void;
  class FakeViewer {
    static last: FakeViewer | null = null;
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePts = 0;
    readonly measureCbs: Cb[] = [];
    projection: 'perspective' | 'orthographic' = 'perspective';
    renderMode = 'shadedEdges';
    gridVisible = true;
    viewCubeVisible = true;
    axesVisible = true;
    viewCubeSize = 112;
    fitCalls = 0;
    fit(): void { this.fitCalls++; }
    section = null;
    /** 코어 측정 읽기(시험이 바꾼다): 미리 보기·잠금(0.10.0), Shift로 잠글 방향·거리 글상자 자리(0.12.0) */
    measureHoverSnap = null;
    measureInferenceLock = null;
    measureHoverLock = null;
    measureLabelRect = null;
    /** 끌어온 점(코어 0.16.0 — 앱이 setMeasureTrackPoints로 준 것, 측정을 지우면 지운다) */
    trackPts: number[][] = [];
    get measureTrackPoints(): number[][] {
      return this.trackPts.map((p) => [...p]);
    }
    setMeasureTrackPoints(points: number[][] | null): number {
      if (!this.measureMode) return 0;
      this.trackPts = (points ?? []).slice(0, 3).map((p) => [...p]);
      return this.trackPts.length;
    }
    constructor(host: HTMLElement, opts?: { viewCubeSize?: number }) {
      if (opts?.viewCubeSize) this.viewCubeSize = opts.viewCubeSize;
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      wrap.append(this.canvas);
      host.append(wrap);
      FakeViewer.last = this;
      // 앱이 부르는 나머지(setScene·highlight·setMarker…)는 아무 일도 하지 않는다
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return this.measurePts;
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
      if (!on) this.clearMeasure();
    }
    clearMeasure(): void {
      const had = this.measurePts > 0;
      this.measurePts = 0;
      this.trackPts = [];
      if (had) for (const cb of this.measureCbs) cb(null);
    }
    /** 코어가 두 점을 찍은 것처럼 결과를 알린다 */
    emitMeasure(m: { distance: number; dx: number; dy: number; dz: number }): void {
      this.measurePts = 2;
      for (const cb of this.measureCbs) cb({ a: [0, 0, 0], b: [m.dx, m.dy, m.dz], ...m });
    }
    onMeasure(cb: Cb): () => void {
      this.measureCbs.push(cb);
      return () => {};
    }
    setScene(): void {
      this.measurePts = 0;
    }
    getProjection(): string {
      return this.projection;
    }
    setProjection(p: 'perspective' | 'orthographic'): void {
      this.projection = p;
    }
    getRenderMode(): string {
      return this.renderMode;
    }
    setRenderMode(m: string): void {
      this.renderMode = m;
    }
    setGridVisible(on: boolean): void {
      this.gridVisible = on;
    }
    setViewCubeVisible(on: boolean): void {
      this.viewCubeVisible = on;
    }
    setAxesVisible(on: boolean): void {
      this.axesVisible = on;
    }
    groups(): unknown[] {
      return [];
    }
  }
  return { FakeViewer, parses: 0 };
});

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
vi.mock('../../src/app/client', async () => {
  const { loadNcFile } = await import('../../src/index');
  const { ncPayload } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer) {
      fake.parses++;
      const { parsed, scene } = loadNcFile(name, new Uint8Array(data));
      const out: Record<string, unknown> = { kind: parsed.kind, scene, ms: 1 };
      if ('part' in parsed) out.mpr = { lines: parsed.part.lines };
      else out.nc = ncPayload(parsed.program);
      return out;
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

// 알림(toast)은 그대로 띄우되 부른 글을 볼 수 있게 감싼다
vi.mock('../../src/app/dom', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/app/dom')>();
  return { ...m, toast: vi.fn(m.toast) };
});

import { NcViewerApp } from '../../src/app/app';
import { toast } from '../../src/app/dom';
import { BINARY_MESSAGE } from '../../src/app/format';
import { measureHint, panelMeasureHint, statusMeasureHint } from '../../src/app/measure';
// 216차: 잠금 글은 측정 도구 조각만 써 measure.ts(첫 화면)에서 measure-lock.ts로 옮겼다
import { ARROW_LOCK_HINT, LOCK_HINTS, SHIFT_LOCK_HINTS } from '../../src/app/measure-lock';
import { AIM_HOLD_MS, touchPointerEvent } from '../../src/app/aim';
import { RecentStore, recentId } from '../../src/app/recent';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { translate } from '../../site/i18n.mjs';

const ROOT = resolve(__dirname, '../..');

/** 화면 폭·높이·누르개 흉내(matchMedia). 쉼표는 "또는", and는 "그리고"로 조건마다 흉내 낸 값을 본다 */
function media(narrow: boolean, coarse: boolean, low: boolean): void {
  const one = (c: string): boolean => (c.includes('coarse') ? coarse : c.includes('max-width') ? narrow : c.includes('max-height') ? low : false);
  vi.stubGlobal('matchMedia', (q: string) => ({
    media: q,
    matches: q.split(',').some((part) => part.split(' and ').every(one)),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function makeApp(narrow = false, coarse = false, low = false, recent?: MemoryBackend): { app: NcViewerApp; root: HTMLElement } {
  media(narrow, coarse, low);
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, recent ? { recent: new RecentStore(recent) } : {}), root };
}

/** 고른 파일 흉내(글 내용) */
function textFile(name: string, text: string): File {
  const bytes = new TextEncoder().encode(text);
  return { name, size: bytes.length, slice: () => ({ arrayBuffer: async () => bytes.slice().buffer }), arrayBuffer: async () => bytes.slice().buffer } as unknown as File;
}
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';

const label = (el: Element): string => el.getAttribute('aria-label') ?? '';
const menuButton = (root: HTMLElement, name: string): HTMLButtonElement => [...root.querySelectorAll<HTMLButtonElement>('.toolbar .tbtn')].find((b) => label(b) === name)!;
const menuItems = (wrap: Element): HTMLButtonElement[] => [...wrap.querySelectorAll<HTMLButtonElement>('.menu button')];
const itemByText = (wrap: Element, text: string): HTMLButtonElement => menuItems(wrap).find((b) => b.textContent === text)!;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  fake.parses = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('좁은 화면 도구 막대', () => {
  it('새 문서는 패널 배치 뒤 맞추고, 뒤늦게 온 이전 문서의 맞춤은 건너뛴다', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    const { app } = makeApp(false, true);
    expect(await app.openSample()).toBe(true);
    expect(await app.openSample()).toBe(true);
    const viewer = fake.FakeViewer.last!;
    expect(app.state().panelOpen).toBe(true);
    expect(viewer.fitCalls).toBe(0);
    for (let round = 0; round < 3; round++) {
      const ready = frames.splice(0);
      ready.forEach(cb => cb(round * 16));
    }
    expect(viewer.fitCalls).toBe(1);
  });
  it('휴대폰 한 줄에는 보기·측정 단추만 남기고, 나머지는 넓은 화면 전용(보기 설정 메뉴로 모음)', () => {
    const { root } = makeApp();
    const bar = root.querySelector('.toolbar')!;
    const narrow = [...bar.querySelectorAll(':scope > .tbtn:not(.wide-only), :scope > .menu-wrap:not(.wide-only) > .tbtn')].map(label);
    expect(narrow).toEqual(['전체 보기', '표준 뷰', '보기 설정', '단면', '측정', '재생', '패널']);
    const wide = [...bar.querySelectorAll(':scope > .wide-only')].map((el) => (el.classList.contains('menu-wrap') ? label(el.querySelector('.tbtn')!) : el.classList.contains('tb-sep') ? '|' : label(el)));
    expect(wide).toEqual(['원근 투영(누르면 평행)', '|', '그리기', '격자', '뷰 큐브', '좌표축', 'PNG 저장']);
    // "보기 설정"은 좁은 화면에서만
    expect(menuButton(root, '보기 설정').closest('.menu-wrap')!.classList.contains('narrow-only')).toBe(true);
  });

  it('"보기 설정" 메뉴: 투영(하나 고르기)·그리기 모드·격자·뷰 큐브·좌표축(켜고 끄기)·PNG 저장, 상태를 따라간다', async () => {
    const { app, root } = makeApp(true);
    const more = menuButton(root, '보기 설정');
    expect(more.disabled).toBe(true);
    expect(await app.openSample()).toBe(true);
    expect(more.disabled).toBe(false);
    const wrap = more.closest('.menu-wrap')!;
    const list = wrap.querySelector<HTMLElement>('.menu')!;
    expect(menuItems(wrap).map((b) => `${b.textContent}:${b.getAttribute('role')}:${b.getAttribute('aria-checked')}`)).toEqual([
      '원근 투영:menuitemradio:true',
      '평행 투영:menuitemradio:false',
      '음영:menuitemradio:false',
      '음영 + 모서리:menuitemradio:true',
      '와이어프레임:menuitemradio:false',
      'X-ray:menuitemradio:false',
      // 318차(일관된 차례): 소재 깎기는 넓은 화면 차례(그리기 메뉴 안 — 격자 앞) 그대로
      '소재 깎기:menuitemcheckbox:false',
      '격자:menuitemcheckbox:true',
      '뷰 큐브:menuitemcheckbox:true',
      '좌표축:menuitemcheckbox:true',
      'PNG 저장:menuitem:null',
    ]);
    expect(list.querySelectorAll('.menu-sep')).toHaveLength(3);

    more.click();
    expect(list.hidden).toBe(false);
    itemByText(wrap, '평행 투영').click();
    expect(list.hidden).toBe(true);
    const v = fake.FakeViewer.last!;
    expect(v.projection).toBe('orthographic');
    expect(itemByText(wrap, '평행 투영').getAttribute('aria-checked')).toBe('true');
    expect(itemByText(wrap, '원근 투영').getAttribute('aria-checked')).toBe('false');

    itemByText(wrap, '격자').click();
    expect(v.gridVisible).toBe(false);
    expect(itemByText(wrap, '격자').getAttribute('aria-checked')).toBe('false');
    itemByText(wrap, '와이어프레임').click();
    expect(v.renderMode).toBe('wireframe');
    // 넓은 화면 그리기 모드 메뉴도 같은 상태
    const render = menuButton(root, '그리기').closest('.menu-wrap')!;
    expect(itemByText(render, '와이어프레임').getAttribute('aria-checked')).toBe('true');
  });

  it('휴대폰 가로(손가락 기기에 낮은 화면)는 폭이 넓어도 처음엔 패널을 닫고 뷰 큐브를 작게 — 태블릿·컴퓨터는 그대로', async () => {
    const cases: Array<[string, boolean, boolean, boolean, boolean, number]> = [
      ['휴대폰 가로', false, true, true, false, 76],
      ['휴대폰 세로', true, true, false, false, 76],
      ['태블릿', false, true, false, true, 112],
      ['컴퓨터의 낮은 창', false, false, true, true, 112],
    ];
    for (const [name, narrow, coarse, low, panelOpen, cube] of cases) {
      const { app } = makeApp(narrow, coarse, low);
      expect(await app.openSample(), name).toBe(true);
      expect(app.state().panelOpen, name).toBe(panelOpen);
      expect(fake.FakeViewer.last!.viewCubeSize, name).toBe(cube);
    }
  });
});

describe('측정 띠(휴대폰·터치)', () => {
  it('측정을 켜면 다음에 누를 곳 안내, 결과는 거리와 dx·dy·dz, 다시 재기·끝내기 단추(Esc 대신)', async () => {
    const { app, root } = makeApp(true);
    await app.openSample();
    const bar = root.querySelector<HTMLElement>('.measure-bar')!;
    const text = (): string => bar.querySelector('.mb-text')!.textContent ?? '';
    const [clear, close] = [...bar.querySelectorAll<HTMLButtonElement>('.mb-btn:not(.mb-lock):not(.mb-track)')];
    expect(bar.hidden).toBe(true);

    menuButton(root, '측정').click();
    expect(app.state().measuring).toBe(true);
    expect(bar.hidden).toBe(false);
    expect(text()).toBe(measureHint(0, false));
    expect(clear!.disabled).toBe(true);

    // 첫 점: 코어 알림이 없으니 떼기(버블)에서 맞춘다
    const v = fake.FakeViewer.last!;
    v.measurePts = 1;
    v.canvas.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    // 둘째 점 방향을 잡는 동안: 안내 다음에 따로 방향 잠금 안내(키보드 기기 — Shift로 잠글 방향이 없으면 화살표)와 잠금 단추
    expect(bar.querySelector('.mb-hint')!.textContent).toBe(measureHint(1, false));
    expect(bar.querySelector('.mb-lock-hint')!.textContent).toBe(ARROW_LOCK_HINT);
    expect(bar.querySelector<HTMLButtonElement>('.mb-lock')!.hidden).toBe(false);
    expect(clear!.disabled).toBe(false);
    // 커서가 코어가 Shift로 잠글 방향(measureHoverLock — 모서리 끝의 모서리 방향 등) 위면 그 방향을 알린다(측정 띠·상태 줄)
    (v as unknown as { measureHoverLock: unknown }).measureHoverLock = { kind: 'axis', axis: 'x', direction: [1, 0, 0] };
    v.canvas.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(bar.querySelector('.mb-lock-hint')!.textContent).toBe(SHIFT_LOCK_HINTS.x);
    expect(root.querySelector('.st-sel')!.textContent).toContain(SHIFT_LOCK_HINTS.x);
    (v as unknown as { measureHoverLock: unknown }).measureHoverLock = null;

    v.emitMeasure({ distance: 50, dx: 30, dy: -40, dz: 0 });
    expect(bar.querySelector<HTMLButtonElement>('.mb-lock')!.hidden).toBe(true);
    expect(bar.querySelector('.mb-value')!.textContent).toBe('50 mm');
    expect(bar.querySelector('.mb-sub')!.textContent).toBe('dx 30 · dy -40 · dz 0');
    expect(root.querySelector('.st-sel')!.textContent).toContain('거리 50 mm');

    clear!.click();
    expect(v.measurePts).toBe(0);
    expect(text()).toBe(measureHint(0, false));
    expect(clear!.disabled).toBe(true);

    expect(label(close!)).toBe('측정 끝내기');
    close!.click();
    expect(app.state().measuring).toBe(false);
    expect(bar.hidden).toBe(true);
    expect(menuButton(root, '측정').getAttribute('aria-pressed')).toBe('false');
    expect(app.state().aiming).toBe(false);
  });

  it('24차: 측정 띠의 끌어온 점 단추 — 잠금 단추 다음, 정밀 조준 중 나타나 누르면 십자선 아래 점을 코어에 주고 점 수를 적으며, 다시 재기가 지운다', async () => {
    const { app, root } = makeApp(true, true);
    await app.openSample();
    menuButton(root, '측정').click();
    const bar = root.querySelector<HTMLElement>('.measure-bar')!;
    // 117차: 띠 위 알림 영역(role=status)은 측정 띠가 보일 때부터 숨김 없이 비어 있다(글이 바뀌면 화면 읽기 프로그램이 읽게 — 전에는 글과 함께 숨김을 풀었다)
    const flash = bar.querySelector<HTMLElement>('.measure-flash')!;
    expect(bar.hidden).toBe(false);
    expect(flash.getAttribute('role')).toBe('status');
    expect(flash.hidden).toBe(false);
    expect(flash.textContent).toBe('');
    const acts = [...bar.querySelectorAll<HTMLButtonElement>('.mb-acts > .mb-btn')];
    // 잠금 · 끌어온 점 · 다시 재기 · 끝내기
    expect(acts.map((b) => (b.classList.contains('mb-lock') ? 'lock' : b.classList.contains('mb-track') ? 'track' : (label(b) || b.textContent)))).toEqual(['lock', 'track', '다시 재기', '측정 끝내기']);
    const track = bar.querySelector<HTMLButtonElement>('.mb-track')!;
    const clear = acts[2]!;
    // 조준하지 않고 기억한 점도 없으면 숨는다(측정 띠는 예전 그대로)
    expect(track.hidden).toBe(true);
    expect(label(track)).toBe('끌어온 점 기억');
    expect(clear.disabled).toBe(true);
    const v = fake.FakeViewer.last!;
    // 한 손가락으로 길게 눌러 정밀 조준(시간으로 기다린다) — 단추가 나타난다
    v.canvas.dispatchEvent(touchPointerEvent('pointerdown', 5, 100, 200));
    const t0 = performance.now();
    while (!app.state().aiming && performance.now() - t0 < AIM_HOLD_MS + 2000) await new Promise((r) => setTimeout(r, 50));
    expect(app.state().aiming).toBe(true);
    expect(track.hidden).toBe(false);
    // 232차: 끌어온 점 단추는 누르는 순간이 아니라 그 누름의 pointerup이 단추 안일 때 기억한다(pointer-cancel232) — 누름·떼기를 함께(jsdom 자리 0은 0×0 상자 안)
    const press = (): void => {
      for (const type of ['pointerdown', 'pointerup']) {
        const e = new MouseEvent(type, { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'pointerType', { value: 'touch' });
        track.dispatchEvent(e);
      }
    };
    // 점 붙잡기가 없으면 기억하지 않고 띠 위에 알린다
    press();
    expect(v.trackPts).toEqual([]);
    expect(bar.querySelector('.measure-flash')!.textContent).toContain('기억할 점이 없습니다');
    // 정밀 조준 십자선이 끝점 위(코어 미리 보기)
    (v as unknown as { measureHoverSnap: unknown }).measureHoverSnap = { point: [20, 10, -1], snap: 'endpoint' };
    press();
    expect(v.trackPts).toEqual([[20, 10, -1]]);
    expect(track.querySelector('.mb-badge')!.textContent).toBe('1');
    // 118차: 화면 읽기 이름에도 기억한 점 수(수 표시는 aria-hidden)
    expect(label(track)).toBe('끌어온 점 기억 · 기억한 점 1개');
    expect(track.classList.contains('on')).toBe(true);
    expect(bar.querySelector('.measure-flash')!.textContent).toContain('끌어온 점으로 기억했습니다');
    // 조준 손가락을 떼도 기억한 점이 있으니 단추(점 수)는 남는다
    (v as unknown as { measureHoverSnap: unknown }).measureHoverSnap = null;
    v.canvas.dispatchEvent(touchPointerEvent('pointerup', 5, 100, 200));
    expect(app.state().aiming).toBe(false);
    expect(track.hidden).toBe(false);
    // 끌어온 점만 있어도 다시 재기로 지운다
    expect(clear.disabled).toBe(false);
    clear.click();
    expect(v.trackPts).toEqual([]);
    expect(track.querySelector<HTMLElement>('.mb-badge')!.hidden).toBe(true);
    expect(label(track)).toBe('끌어온 점 기억');
    expect(track.hidden).toBe(true);
    expect(clear.disabled).toBe(true);
  });

  it('손가락 기기: 띠·패널·상태 막대 안내에서 Esc 설명을 빼고 길게 누르기(정밀 조준)를 알린다', async () => {
    const { app, root } = makeApp(true, true);
    await app.openSample();
    menuButton(root, '측정').click();
    expect(root.querySelector('.measure-bar .mb-text')!.textContent).toBe(measureHint(0, false, true));
    // 예제는 G-code라 원호 중심·이동 가운데 점 붙잡기도 알린다
    expect(root.querySelector('.panel-foot')!.textContent).toContain(panelMeasureHint(true, true));
    expect(root.querySelector('.st-sel')!.textContent).toBe(statusMeasureHint(true));
    expect(root.textContent).not.toMatch(/Esc = 지우기|Esc 취소/);
    // 십자선 층은 3D 보기 위에
    expect(root.querySelector('.view > .aim-layer .aim-reticle')).not.toBeNull();
  });

  it('138차: 키보드로 누른 다시 재기가 지워 막히면 초점을 3D 보기로(문서로 빠지지 않게) — 초점이 그 버튼에 없거나 막히지 않으면 그대로', async () => {
    const { app, root } = makeApp(true);
    await app.openSample();
    menuButton(root, '측정').click();
    expect(app.state().measuring).toBe(true);
    const bar = root.querySelector<HTMLElement>('.measure-bar')!;
    const [clear] = [...bar.querySelectorAll<HTMLButtonElement>('.mb-btn:not(.mb-lock):not(.mb-track)')];
    const v = fake.FakeViewer.last!;
    // 코어 캔버스는 키보드 초점을 받는다(tabIndex 0 — 가짜 뷰어는 캔버스만 만든다)
    v.canvas.tabIndex = 0;
    v.emitMeasure({ distance: 50, dx: 30, dy: -40, dz: 0 });
    expect(clear!.disabled).toBe(false);
    // 막히지 않으면 띠를 다시 맞춰도 초점은 그 버튼 그대로
    clear!.focus();
    v.canvas.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(document.activeElement).toBe(clear);
    // 키보드로 누름(jsdom click은 초점을 옮기지 않고 focus fixup이 없어 막힌 버튼에 초점이 남는다 — 브라우저는 문서로 보낸다)
    clear!.click();
    expect(v.measurePts).toBe(0);
    expect(clear!.disabled).toBe(true);
    expect(document.activeElement).toBe(v.canvas);
    // 초점이 다른 곳이면 막혀도 건드리지 않는다
    v.emitMeasure({ distance: 50, dx: 30, dy: -40, dz: 0 });
    expect(clear!.disabled).toBe(false);
    const other = document.body.appendChild(document.createElement('button'));
    other.focus();
    clear!.click();
    expect(clear!.disabled).toBe(true);
    expect(document.activeElement).toBe(other);
  });

  it('187차: 폭 320px(WCAG 1.4.10 — 1280 화면 400% 확대)에서 측정 띠 버튼 묶음은 줄지 않아(flex: none) 버튼이 셋·넷이면 글 칸만 몇 글자 폭으로 줄던 것을 — 좁은 화면 규칙에서만 줄을 감싸 글 칸이 8em(글이 더 짧으면 글 폭)보다 좁아지면 묶음을 다음 줄 오른쪽으로, 지금 맞는 띠와 넓은 화면 규칙은 그대로', async () => {
    const { app, root } = makeApp(true, true);
    await app.openSample();
    menuButton(root, '측정').click();
    // 띠 틀(app.ts·measure-lock.ts·measure-track.ts): 글(.mb-text)·버튼 묶음(.mb-acts — 잠금·끌어온 점·다시 재기·끝내기)·띠 위 알림(absolute — 줄 밖) — 아래에서 읽는 규칙의 선택자가 실제 칸에 맞는다
    const bar = root.querySelector<HTMLElement>('.measure-bar')!;
    const [text, acts, flash] = [...bar.children] as HTMLElement[];
    const btns = [...acts!.children] as HTMLElement[];
    expect([bar.children.length, text!.matches('.mb-text'), acts!.matches('.mb-acts'), flash!.matches('.measure-flash'), btns.length]).toEqual([3, true, true, true, 4]);
    expect(btns.map((b) => [b.matches('.mb-btn'), b.matches('.mb-btn.icon')])).toEqual([[true, true], [true, true], [true, false], [true, true]]);
    const clearLabel = btns[2]!.querySelector(':scope > span')!.textContent!;
    expect([!!btns[2]!.querySelector(':scope > svg'), clearLabel, text!.querySelector(':scope > .mb-hint')!.textContent]).toEqual([true, '다시 재기', measureHint(0, false, true)]);
    // jsdom은 CSS를 그리지 않아 styles.css 글로 본다(185·186차 꼴): 주석을 뺀 글의 맨 바깥 규칙과 @media 덩어리(조건 글로 고름)
    const raw = readFileSync(join(ROOT, 'src/app/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const media = /@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g;
    const decl = (b: string): Record<string, string> =>
      Object.fromEntries(b.split(';').map((d) => d.split(':')).filter((p) => p.length > 1).map(([k, ...v]) => [k!.trim(), v.join(':').trim()]));
    const parse = (css: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sels: m[1]!.split(',').map((s) => s.trim()), body: decl(m[2]!) }));
    const pick = (rules: ReturnType<typeof parse>, sel: string): Record<string, string> => Object.assign({}, ...rules.filter((r) => r.sels.includes(sel)).map((r) => r.body));
    const at = (q: string) => [...raw.matchAll(media)].filter((m) => m[1]!.trim() === q).flatMap((m) => parse(m[2]!));
    const wide = parse(raw.replace(media, ''));
    const [narrow, shown] = [at('(max-width: 759.98px)'), at('(max-width: 759.98px), (pointer: coarse)')];
    const o = (sel: string): Record<string, string> => pick(wide, sel);
    const n = (sel: string): Record<string, string> => ({ ...o(sel), ...pick(narrow, sel) });
    // 넓은 화면(맨 바깥 규칙)은 그대로: 한 줄, 띠 폭은 칸의 한 줄 폭(최대 100% − 16px), 글 칸은 글 폭에서 0까지 줄고 묶음은 줄지 않음
    expect(o('.measure-bar')).toEqual({
      position: 'absolute',
      left: '50%',
      bottom: '10px',
      'z-index': '7',
      display: 'none',
      'align-items': 'center',
      gap: '10px',
      width: 'max-content',
      'max-width': 'calc(100% - 16px)',
      padding: '6px 6px 6px 12px',
      border: '1px solid var(--border-soft)',
      'border-radius': '12px',
      background: 'color-mix(in srgb, var(--bg-panel) 94%, transparent)',
      'box-shadow': 'var(--shadow)',
      transform: 'translateX(-50%)',
    });
    expect(o('.mb-text')).toEqual({ display: 'flex', flex: '1 1 auto', 'flex-direction': 'column', 'min-width': '0', 'line-height': '1.3', 'overflow-wrap': 'anywhere' });
    expect(o('.mb-acts')).toEqual({ display: 'flex', flex: 'none', gap: '4px' });
    expect(o('.mb-btn')).toMatchObject({ gap: '5px', padding: '0 12px', border: '1px solid var(--border-soft)', 'font-size': '13px', 'white-space': 'nowrap' });
    expect([o('.mb-btn.icon'), o('.mb-btn svg').width, o('.measure-flash').position]).toEqual([{ width: '38px', padding: '0' }, '16px', 'absolute']);
    // 띠를 보이는 덩어리(좁은 화면·손가락)는 그대로(564차: 띠가 떠 있는 동안 그림 칸을 띠 위까지로) — 넓은 손가락 화면(태블릿)에는 새 규칙이 걸리지 않는다
    expect(shown.map((r) => r.sels)).toEqual([['.measure-bar:not([hidden])'], ['body:has(.measure-bar:not([hidden])) .toasts'], ['.view:has(> .measure-bar:not([hidden])) > .v3d'], ['.view:has(> .measure-bar:not([hidden])) > .notice-bar:not(:focus-within)']]);
    // 565차: 재는 동안 판단 띠를 접는다(고치기 전 390×844에서 선반 경로 끝 53px이 그 밑) — 키보드 초점이 안에 있으면 그대로
    expect(shown[3]!.body).toEqual({ display: 'none' });
    // 폭 손셈(어림 — 185차와 같음): 한글·가나·한자 1em, 빈칸 0.3em, 그 밖(라틴·숫자·기호) 0.6em. 띠 글은 body 13px을 물려받아 8em = 104px
    const em = parseFloat(o('body').font!);
    const width = (s: string, px: number): number =>
      [...s].reduce((w, c) => w + (/[ᄀ-ᇿ　-ヿ㄰-㆏㐀-鿿가-힯＀-￯]/.test(c) ? 1 : c === ' ' ? 0.3 : 0.6) * px, 0);
    const nums = (v: string): number[] => v.split(' ').map((t) => parseFloat(t));
    const [, padR, , padL] = nums(o('.measure-bar').padding!);
    const chrome = padL! + padR! + 2 * parseFloat(o('.measure-bar').border!);
    const gap = parseFloat(o('.measure-bar').gap!);
    const side = Number(/^calc\(100% - (\d+)px\)$/.exec(o('.measure-bar')['max-width']!)![1]);
    const edge = 2 * nums(o('.mb-btn').padding!)[1]! + 2 * parseFloat(o('.mb-btn').border!) + parseFloat(o('.mb-btn svg').width!) + parseFloat(o('.mb-btn').gap!);
    const icon = parseFloat(o('.mb-btn.icon').width!);
    const actGap = parseFloat(o('.mb-acts').gap!);
    expect([em, chrome, gap, side, edge, icon, actGap]).toEqual([13, 20, 10, 16, 47, 38, 4]);
    /**
     * 띠 하나를 화면 폭 vw에 놓으면(CSS Flexbox 9.3 줄 나누기·9.7 크기 나누기): 글 칸 폭, 줄 수, 글·묶음의 가로 자리, 넘침 없음.
     * 띠 폭은 칸의 한 줄 max-content(글 + 사이 + 묶음 — 여러 줄 행 flex도 합)와 최대 폭 가운데 작은 쪽. 글 칸 가설 크기 = 기준 크기(없으면 글 폭)를 최대 폭으로 자른 값
     */
    const lay = (vw: number, mc: number, aw: number, r: (sel: string) => Record<string, string>) => {
      const [b, t] = [r('.measure-bar'), r('.mb-text')];
      const inner = Math.min(mc + gap + aw + chrome, vw - side) - chrome;
      const max = t['max-width'] === 'max-content' ? mc : Infinity;
      const hyp = Math.min(t['flex-basis'] ? parseFloat(t['flex-basis']) * em : mc, max);
      const [end, auto] = [b['justify-content'] === 'flex-end', t['margin-right'] === 'auto'];
      if (b['flex-wrap'] !== 'wrap' || hyp + gap + aw <= inner + 1e-9) {
        // 한 줄: 묶음은 줄지 않고 글 칸이 남은 폭을 받는다(모자라면 0까지 — min-width 0, 글 폭에 닿으면 멈추고 남는 폭은 auto 여백·justify-content)
        const size = Math.min(Math.max(0, inner - gap - aw), max);
        const left = inner - gap - aw - size;
        return { inner, text: size, lines: 1, textX: end && !auto ? left : 0, actsX: size + gap + (end || auto ? left : 0), fits: inner - gap - aw >= -1e-9 };
      }
      // 두 줄: 첫 줄 글 혼자(글 폭에서 멈추면 auto 여백이 남는 폭을 받음), 둘째 줄 묶음(justify-content)
      const size = Math.min(inner, max);
      return { inner, text: size, lines: 2, textX: end && !auto ? inner - size : 0, actsX: end ? inner - aw : 0, fits: aw <= inner + 1e-9 };
    };
    // 띠 글(줄마다 글자 크기 — 가장 긴 줄이 글 폭): 첫 점 전 안내 · 첫 점 뒤 안내 + 잠금 안내(마우스는 화살표·Shift·잠근 방향, 손가락은 잠근 방향) · 결과(거리·축 길이·스냅 이름)
    const [hint, sub, value, btnPx] = ['.mb-hint', '.mb-sub', '.mb-value', '.mb-btn'].map((s) => parseFloat(o(s)['font-size']!)) as [number, number, number, number];
    type State = { lines: [string, number][]; lock: boolean; mc?: number };
    const states = (tr: (s: string) => string, touch: boolean): State[] => [
      { lines: [[tr(measureHint(0, false, touch)), hint]], lock: false },
      ...[null, ...(touch ? [] : [ARROW_LOCK_HINT, ...Object.values(SHIFT_LOCK_HINTS)]), ...Object.values(LOCK_HINTS)].map(
        (s): State => ({ lines: [[tr(measureHint(1, false, touch)), hint], ...(s ? [[tr(s), sub] as [string, number]] : [])], lock: true }),
      ),
      { lines: [['50 mm', value], ['dx 30 · dy -40 · dz 0', sub], [`${tr('끝점')} → ${tr('중심')}`, sub]], lock: false },
      // 결과 글은 수에 따라 짧다(축 하나 재기 「dx 10 · dy 0 · dz 0」은 실제 글꼴로 약 90~100px — 8em보다 짧을 수 있음): 4em~7.5em 글 폭도 본다
      ...[4, 5, 6, 7, 7.5].map((k): State => ({ lines: [['', 0]], lock: false, mc: k * em })),
    ];
    const bad: string[] = [];
    const changed: string[] = [];
    const wrapped = new Set<string>();
    const seen: Record<string, number[]> = {};
    for (const lang of ['ko', 'en', 'ja', 'zh-CN', 'de']) {
      const tr = (s: string): string => (lang === 'ko' ? s : translate(s, lang));
      const clear = width(tr(clearLabel), btnPx) + edge;
      for (const touch of [false, true]) {
        const list = states(tr, touch);
        if (lang !== 'ko') expect(list.flatMap((st) => st.lines.map(([s]) => s)).filter((s) => /[가-힣]/.test(s)), lang).toEqual([]);
        for (const st of list) {
          const mc = st.mc ?? Math.max(...st.lines.map(([s, px]) => width(s, px)));
          // 묶음: 다시 재기·끝내기 + 첫 점 뒤 잠금, 정밀 조준 중이거나 기억한 점이 있으면 끌어온 점(마우스도 머무르기로 기억)
          for (const count of st.lock ? [3, 4] : [2, 3]) {
            const aw = clear + (count - 1) * icon + (count - 1) * actGap;
            for (const vw of [320, 360, 390, 759]) {
              const before = lay(vw, mc, aw, o);
              const after = lay(vw, mc, aw, n);
              const least = Math.min(8 * em, mc);
              const tag = `${vw}${touch ? ' 손가락' : ''} ${lang} ${count}개 글 ${Math.round(mc)}`;
              if (after.text < least - 1e-9 || !after.fits || after.textX !== 0 || Math.abs(after.actsX - (after.inner - aw)) > 1e-9) bad.push(`${tag}: 글 칸 ${Math.round(after.text)}${after.fits ? '' : ' 넘침'}`);
              // 지금 글 칸이 8em(글이 더 짧으면 글 폭) 이상인 띠는 고친 뒤에도 한 줄 그대로(같은 글 칸)
              if (before.text >= least - 1e-9 && (after.lines !== 1 || Math.abs(after.text - before.text) > 1e-9)) changed.push(tag);
              if (vw === 390 && after.lines > 1 && st.lines[0]![1]) wrapped.add(`${lang} ${count}`);
              if (vw === 320 && st === list[1] && count === 4) seen[`${lang}${touch ? ' 손가락' : ''}`] = [before.text, after.text, after.lines];
            }
          }
        }
      }
    }
    // 320·360·390·759(좁은 화면 끝)에서 다섯 언어·띠 글·버튼 둘~넷 모두 글 칸이 8em(글이 더 짧으면 글 폭) 이상, 글은 왼쪽·묶음은 오른쪽, 띠 밖으로 넘치지 않음
    expect(bad).toEqual([]);
    expect(changed).toEqual([]);
    // 손셈 자리값(320, 첫 점 뒤 잠금 안내 없음, 버튼 넷): 고치기 전 글 칸 → 고친 뒤 글 칸·줄 수 — 영어 손가락은 3.5px(글자마다 한 줄)에서 안내 한 줄 폭 194px로
    expect([seen['ko'], seen['de 손가락'], seen['ja 손가락']].map((v) => v!.map(Math.round))).toEqual([
      [45, 223, 2],
      [27, 194, 2],
      [49, 201, 2],
    ]);
    expect([seen['en 손가락']![0], seen['en 손가락']![1], seen['en 손가락']![2]]).toEqual([expect.closeTo(3.5, 6), expect.closeTo(194.4, 6), 2]);
    // 휴대폰 검사 폭(390)에서 줄을 감싸는 것은 버튼 넷(첫 점 뒤 조준 중·기억한 점)의 영어·독일어뿐 — 나머지는 지금처럼 한 줄
    expect([...wrapped].sort()).toEqual(['de 4', 'en 4']);
    // 좁은 화면 규칙은 이 둘뿐(줄 감싸기·묶음 오른쪽 / 글 칸 기준 크기 8em·글 폭에서 멈춤·남는 폭은 글 오른쪽 여백)
    expect(narrow.filter((r) => r.sels.some((s) => ['.measure-bar', '.mb-text', '.mb-acts', '.mb-btn'].includes(s))).map((r) => [r.sels, r.body])).toEqual([
      [['.measure-bar'], { 'flex-wrap': 'wrap', 'justify-content': 'flex-end' }],
      [['.mb-text'], { 'flex-basis': '8em', 'max-width': 'max-content', 'margin-right': 'auto' }],
    ]);
  });
});

describe('휴대폰 아래 띠의 차례(568차)', () => {
  it('코드 탭은 이동 상태 두 줄이 고른 줄 원문보다 먼저(전에는 공구·보정 줄이 굴려야 보였다) — 다른 탭과 넓은 화면은 원문이 먼저, 폭이 바뀌면 곧바로', async () => {
    let narrow = true;
    const changes: (() => void)[] = [];
    vi.stubGlobal('matchMedia', (q: string) => ({
      media: q,
      get matches() {
        return narrow && q.includes('max-width');
      },
      addEventListener: (_type: string, cb: () => void) => {
        if (q.includes('max-height')) changes.push(cb);
      },
      removeEventListener: () => {},
    }));
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root);
    expect(await app.openFile(textFile('a.nc', PROGRAM))).toBe(true);
    const api = window.opencadApp!;
    const foot = (): string[] => [...root.querySelectorAll('.panel-foot > div')].map((d) => d.textContent!.split(' · ')[0]!);
    api.togglePanel(true);
    api.setPanelTab('code');
    api.selectLine(3);
    expect(foot()).toEqual(['직선 이송', '공구 없음', '줄 4 G1 X20 Y10', '끝점 X 20']);
    api.setPanelTab('info');
    expect(foot()).toEqual(['줄 4 G1 X20 Y10', '직선 이송', '공구 없음', '끝점 X 20']);
    api.setPanelTab('code');
    narrow = false;
    changes.forEach((cb) => cb());
    expect(foot()).toEqual(['줄 4 G1 X20 Y10', '직선 이송', '공구 없음', '끝점 X 20']);
  });
});

describe('화면 폭 바뀜 초점(153차)', () => {
  it('153차: 화면 폭이 바뀌어(넓은 화면 ↔ 휴대폰) 닫는 메뉴·단면 상자, 그 폭에서 숨는 막대 버튼·측정 띠에 있던 초점은 연 버튼(보이면)이나 3D 보기로 — 초점이 그 밖이거나 칸이 남으면 그대로', async () => {
    // 화면 흉내를 바꿀 수 있게(조건은 media()와 같게 보고 matches는 읽을 때마다 다시 본다) 휴대폰 질의의 change 듣기를 모아, 폭을 바꾼 뒤 부른다
    const scr = { narrow: true, coarse: false };
    const changes: (() => void)[] = [];
    const one = (c: string): boolean => (c.includes('coarse') ? scr.coarse : c.includes('max-width') ? scr.narrow : false);
    vi.stubGlobal('matchMedia', (q: string) => ({
      media: q,
      get matches() {
        return q.split(',').some((part) => part.split(' and ').every(one));
      },
      addEventListener: (_type: string, cb: () => void) => {
        if (q.includes('max-height')) changes.push(cb);
      },
      removeEventListener: () => {},
    }));
    const resize = (narrow: boolean): void => {
      scr.narrow = narrow;
      for (const cb of changes) cb();
    };
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root);
    expect(await app.openSample()).toBe(true);
    expect(changes).toHaveLength(1);
    const v = fake.FakeViewer.last!;
    // 코어 캔버스는 키보드 초점을 받는다(tabIndex 0 — 가짜 뷰어는 캔버스만 만든다)
    v.canvas.tabIndex = 0;
    const wrapOf = (name: string): HTMLElement => menuButton(root, name).closest<HTMLElement>('.menu-wrap')!;
    // 휴대폰 → 넓은 화면: 보기 설정 메뉴는 닫히고 그 버튼도 숨어(narrow-only) 3D 보기로(jsdom은 focus fixup이 없어 고치기 전에는 숨은 항목에 남는다 — 브라우저는 문서로 보낸다)
    const more = menuButton(root, '보기 설정');
    more.click();
    expect(document.activeElement).toBe(itemByText(wrapOf('보기 설정'), '원근 투영'));
    resize(false);
    expect(wrapOf('보기 설정').querySelector<HTMLElement>('.menu')!.hidden).toBe(true);
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(v.canvas);
    // 넓은 화면 → 휴대폰: 그리기 메뉴(wide-only)도 버튼이 숨어 3D 보기로
    menuButton(root, '그리기').click();
    expect(document.activeElement!.textContent).toBe('음영 + 모서리');
    resize(true);
    expect(wrapOf('그리기').querySelector<HTMLElement>('.menu')!.hidden).toBe(true);
    expect(document.activeElement).toBe(v.canvas);
    // 두 폭에 다 있는 표준 뷰 메뉴·단면 상자는 닫고 연 버튼으로(Esc와 같은 곳)
    const views = menuButton(root, '표준 뷰');
    views.click();
    expect(document.activeElement).toBe(menuItems(wrapOf('표준 뷰'))[0]);
    resize(false);
    expect(views.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(views);
    const section = menuButton(root, '단면');
    section.click();
    expect(document.activeElement!.textContent).toBe('끔');
    resize(true);
    expect(root.querySelector<HTMLElement>('.sec-pop')!.hidden).toBe(true);
    expect(document.activeElement).toBe(section);
    // 메뉴가 닫혀 있어도 그 폭에서 숨는 막대 버튼(휴대폰 → 보기 설정, 넓은 화면 → 격자)에 있던 초점은 3D 보기로
    more.focus();
    resize(false);
    expect(document.activeElement).toBe(v.canvas);
    menuButton(root, '격자').focus();
    resize(true);
    expect(document.activeElement).toBe(v.canvas);
    // 두 폭에 다 있는 버튼이면 그대로
    const measure = menuButton(root, '측정');
    measure.focus();
    resize(false);
    expect(document.activeElement).toBe(measure);
    // 측정 띠: 휴대폰에서는 남아 그대로, 마우스 기기에서 넓어지면 숨어 3D 보기로(측정은 그대로 이어 잼)
    measure.click();
    expect(app.state().measuring).toBe(true);
    const close = root.querySelector<HTMLButtonElement>('.measure-bar [aria-label="측정 끝내기"]')!;
    close.focus();
    resize(true);
    expect(document.activeElement).toBe(close);
    resize(false);
    expect(document.activeElement).toBe(v.canvas);
    expect(app.state().measuring).toBe(true);
    // 손가락 기기는 넓어져도 측정 띠가 보여 그대로
    scr.coarse = true;
    resize(true);
    close.focus();
    resize(false);
    expect(document.activeElement).toBe(close);
  });
});

describe('칸 안에서 누른 닫기 초점(154차)', () => {
  it('154차: 패널 「패널 닫기」를 키보드로 눌러 패널이 숨으면 초점을 연 버튼(막대 「패널」)으로 — 초점이 패널 밖이면 그대로', async () => {
    const { app, root } = makeApp(true);
    expect(await app.openSample()).toBe(true);
    const v = fake.FakeViewer.last!;
    // 코어 캔버스는 키보드 초점을 받는다(tabIndex 0 — 가짜 뷰어는 캔버스만 만든다)
    v.canvas.tabIndex = 0;
    const open = menuButton(root, '패널');
    const panel = root.querySelector<HTMLElement>('.panel')!;
    const close = panel.querySelector<HTMLButtonElement>('[aria-label="패널 닫기"]')!;
    // 휴대폰은 패널을 닫아 두고 시작한다 — 막대 「패널」로 연다
    expect(panel.hidden).toBe(true);
    open.click();
    expect(panel.hidden).toBe(false);
    // 키보드로 누름(jsdom click은 초점을 옮기지 않고 focus fixup이 없어 숨은 버튼에 초점이 남는다 — 브라우저는 문서로 보낸다)
    close.focus();
    close.click();
    expect(panel.hidden).toBe(true);
    expect(open.getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(open);
    // 초점이 패널 밖(3D 보기)이면 닫아도 그대로
    open.click();
    expect(panel.hidden).toBe(false);
    v.canvas.focus();
    close.click();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(v.canvas);
  });

  it('154차: 측정 띠 「측정 끝내기」·띠 안 Esc로 측정을 끝내 띠가 숨으면 초점을 연 버튼(막대 「측정」)으로 — 초점이 띠 밖이면 그대로', async () => {
    const { app, root } = makeApp(true);
    expect(await app.openSample()).toBe(true);
    const v = fake.FakeViewer.last!;
    v.canvas.tabIndex = 0;
    const measure = menuButton(root, '측정');
    const bar = root.querySelector<HTMLElement>('.measure-bar')!;
    const close = bar.querySelector<HTMLButtonElement>('[aria-label="측정 끝내기"]')!;
    // 키보드로 누른 「측정 끝내기」
    measure.click();
    expect(app.state().measuring).toBe(true);
    close.focus();
    close.click();
    expect(app.state().measuring).toBe(false);
    expect(bar.hidden).toBe(true);
    expect(document.activeElement).toBe(measure);
    // 띠 안 Esc: 찍은 점이 없으면 창 키가 측정을 끝낸다(가짜 뷰어는 Esc를 받지 않는다 — 코어도 지울 점이 없으면 받지 않음)
    measure.click();
    expect(app.state().measuring).toBe(true);
    close.focus();
    close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(app.state().measuring).toBe(false);
    expect(bar.hidden).toBe(true);
    expect(document.activeElement).toBe(measure);
    // 초점이 띠 밖(3D 보기)이면 그대로
    measure.click();
    v.canvas.focus();
    close.click();
    expect(app.state().measuring).toBe(false);
    expect(document.activeElement).toBe(v.canvas);
  });

  it('154차: 측정 띠 안 Esc로 찍은 점을 지워 잠금 버튼만 숨으면(띠·측정은 남음) 초점을 3D 보기로(138차 「다시 재기」와 같은 곳)', async () => {
    const { app, root } = makeApp(true);
    expect(await app.openSample()).toBe(true);
    const v = fake.FakeViewer.last!;
    v.canvas.tabIndex = 0;
    // 코어 Esc 흉내(handleKey): 찍은 점이 있으면 지우고 받는다(코어 clearMeasure는 점이 있었으면 곧바로 측정 결과 null을 알린다) — 이 시험만
    (v as unknown as { handleKey: (e: KeyboardEvent) => boolean }).handleKey = (e) => {
      if (e.key !== 'Escape' || !v.measurePts) return false;
      v.clearMeasure();
      return true;
    };
    menuButton(root, '측정').click();
    expect(app.state().measuring).toBe(true);
    const bar = root.querySelector<HTMLElement>('.measure-bar')!;
    const lock = bar.querySelector<HTMLButtonElement>('.mb-lock')!;
    // 첫 점: 둘째 점 방향을 잡는 동안 잠금 버튼이 보인다
    v.measurePts = 1;
    v.canvas.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(lock.hidden).toBe(false);
    lock.focus();
    lock.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(v.measurePts).toBe(0);
    expect(lock.hidden).toBe(true);
    expect(app.state().measuring).toBe(true);
    expect(bar.hidden).toBe(false);
    expect(document.activeElement).toBe(v.canvas);
  });

  it('177차: 재생 띠 ✕(재생 끝내기)를 키보드로 눌러 띠가 숨으면 초점을 연 버튼(막대 「재생」)으로 — 띠가 남거나 초점이 띠 밖이면 그대로', async () => {
    const { app, root } = makeApp(true);
    expect(await app.openSample()).toBe(true);
    const v = fake.FakeViewer.last!;
    v.canvas.tabIndex = 0;
    const play = menuButton(root, '재생');
    const strip = root.querySelector<HTMLElement>('.play-strip')!;
    const next = strip.querySelector<HTMLButtonElement>('[aria-label="다음 이동"]')!;
    const close = strip.querySelector<HTMLButtonElement>('[aria-label="재생 끝내기(전체 경로)"]')!;
    // 휴대폰은 패널을 닫아 두고 시작한다 — 재생 자리가 생기면 3D 보기 아래 재생 띠
    app.seek(1);
    expect(strip.hidden).toBe(false);
    // 띠가 남는 누름(다음 이동)은 초점을 그대로
    next.focus();
    next.click();
    expect(strip.hidden).toBe(false);
    expect(document.activeElement).toBe(next);
    // 키보드로 누른 ✕: 띠가 숨으면(jsdom은 focus fixup이 없어 숨은 버튼에 초점이 남는다 — 브라우저는 문서로 보낸다) 막대 「재생」으로
    close.focus();
    close.click();
    expect(app.state().playSec).toBeNull();
    expect(strip.hidden).toBe(true);
    expect(document.activeElement).toBe(play);
    // 막대 「재생」은 숨은 뒤에도 보이고 누를 수 있다 — 누르면 처음부터 재생해 띠를 다시 연다(다시 누르면 멈춤 — 띠는 남음)
    expect(play.hidden).toBe(false);
    expect(play.disabled).toBe(false);
    play.click();
    expect(app.state().playing).toBe(true);
    expect(strip.hidden).toBe(false);
    play.click();
    expect(app.state().playing).toBe(false);
    expect(strip.hidden).toBe(false);
    // 초점이 띠 밖(3D 보기)이면 ✕로 띠가 숨어도 그대로
    v.canvas.focus();
    close.click();
    expect(strip.hidden).toBe(true);
    expect(document.activeElement).toBe(v.canvas);
  });
});

describe('손가락 기기의 파일 고르기와 시작 화면', () => {
  it('마우스 기기는 확장자로 거르고, 손가락 기기는 거르지 않는다(iOS가 .nc·.mpr를 흐리게 막지 않게)', () => {
    let input = makeApp(false, false).root.querySelector<HTMLInputElement>('input[type=file]')!;
    expect(input.getAttribute('accept')).toContain('.nc');
    expect(input.getAttribute('accept')).toContain('.mpr');
    input = makeApp(true, true).root.querySelector<HTMLInputElement>('input[type=file]')!;
    expect(input.hasAttribute('accept')).toBe(false);
  });

  it('시작 화면은 끌어다 놓기·키 안내(마우스)와 고르기·손가락 안내(터치)를 둘 다 두고 CSS가 고른다', () => {
    const { root } = makeApp();
    const fine = [...root.querySelectorAll('.start .fine-only')].map((e) => e.textContent);
    const coarse = [...root.querySelectorAll('.start .coarse-only')].map((e) => e.textContent);
    // 57차: 키 안내에 Enter(3D 보기 가상 커서 — 56차 키보드 붙잡기)
    expect(fine).toEqual(['NC 파일을 여기에 끌어다 놓으십시오', '창 어디에 놓아도 열립니다. 주 프로그램과 부프로그램 파일을 함께 놓으면 한 작업으로 읽습니다.', expect.stringMatching(/^키: F 전체 보기 · .* · Enter 가상 커서 · Esc /)]);
    expect(coarse).toEqual(['NC 파일을 골라 여십시오', '주 프로그램과 부프로그램 파일을 함께 고르면 한 작업으로 읽습니다.', '한 손가락 끌기 회전 · 두 손가락 이동·확대 · 측정 중 길게 누르면 정밀 조준']);
  });

  it('모르는 확장자는 앞부분만 읽어 이진 파일(사진·동영상)을 바로 막는다 — 파일 전체를 읽지 않는다', async () => {
    const { app, root } = makeApp(true, true);
    const head = new Uint8Array(4096);
    head.set([0xff, 0xd8, 0xff, 0xe0]);
    const whole = vi.fn();
    const file = { name: 'IMG_0001.jpg', size: 50_000_000, slice: () => ({ arrayBuffer: async () => head.buffer }), arrayBuffer: whole } as unknown as File;
    expect(await app.openFile(file)).toBe(false);
    expect(whole).not.toHaveBeenCalled();
    expect(fake.parses).toBe(0);
    expect(app.state().error).toBe(`IMG_0001.jpg: ${BINARY_MESSAGE}`);
    expect(root.querySelector('.start-error')!.textContent).toBe(`IMG_0001.jpg: ${BINARY_MESSAGE}`);

    // 글 파일이면 확장자가 낯설어도 연다(내용으로 판별)
    const text = new TextEncoder().encode('G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n');
    const ok = { name: 'program.txt', size: text.length, slice: () => ({ arrayBuffer: async () => text.slice().buffer }), arrayBuffer: async () => text.slice().buffer } as unknown as File;
    expect(await app.openFile(ok)).toBe(true);
    expect(app.state().docName).toBe('program.txt');
  });

  it('그릴 것이 없는 프로그램 알림은 안내 글과 첫 해석 경고(줄·글)를 둔다 — 다른 언어에서 경고가 한국어로 남지 않게(31차 — 224차: 한 칸에 틀 열쇠로)', async () => {
    const { app, root } = makeApp(true, true);
    const EMPTY = '그릴 공구 경로를 찾지 못했습니다. 이동 명령(G0·G1·L 등)이 없는 프로그램일 수 있습니다.';
    // 31차는 글 마디마다 따로 두었다(사이 글 「: 」·「 (」·「)」는 번역층이 옮기지 않아 중국어에서도 반각). 224차: 「이름: 안내 (해석 경고: 줄: 경고)」를 한 칸(mixSpan — 그릴 때 언어,
    // 틀 열쇠 「{0}: {1}」·「{0} (해석 경고: {1})」·「{0}번 줄: {1}」)에 — 한국어 글은 31차 조각을 이은 글 그대로, 파일 이름은 그 안의 번역하지 않는 묶음(translate="no" — 54차).
    // 네 언어 글(중국어 사전 다수 꼴·영어 그대로·한국어 남지 않음)은 i18n-live201 (ㄴ)(앱 — 다섯 언어 화면)·i18n-joins224(함수 — 줄·횟수·작업 파일 꼴)가 본다
    const cell = (el: Element): [string, string | null | undefined, number] => [el.textContent ?? '', el.querySelector('[translate="no"]')?.textContent, el.querySelectorAll('[data-i18n-skip]').length];
    // 시작 화면: Heidenhain 부르기만 있는 프로그램(줄 있는 경고)
    expect(await app.openFile(textFile('sub.h', '0 BEGIN PGM T MM\n1 TOOL CALL 1 Z S3000\n2 CALL PGM SUB\n3 END PGM T MM\n'))).toBe(false);
    const a = ['sub.h', ': ', EMPTY, ' (', '해석 경고', ': ', '3번 줄', ': ', 'CALL PGM SUB: 프로그램을 찾지 못함 — 다른 파일이면 함께 열어야 읽음', ')'].join('');
    expect(cell(root.querySelector('.start-error')!)).toEqual([a, 'sub.h', 1]);
    expect(app.state().error).toBe(a);
    // 문서가 열려 있으면 알림 상자: 단위 코드가 없는 G-code(줄 없는 경고) — 알림 상자 글(닫기 ✕ 앞)
    expect(await app.openFile(textFile('ok.nc', PROGRAM))).toBe(true);
    expect(await app.openFile(textFile('none.nc', 'G999 X10\nM30\n'))).toBe(false);
    const last = (): Element => [...document.querySelectorAll('.toast.error')].at(-1)!.firstElementChild!;
    expect(cell(last())).toEqual([['none.nc', ': ', EMPTY, ' (', '해석 경고', ': ', '단위 코드(G20/G21)가 없어 mm로 봄', ')'].join(''), 'none.nc', 0]);
    // 경고가 없으면 안내 글만
    expect(await app.openFile(textFile('blank.nc', 'G21\nM30\n'))).toBe(false);
    expect(cell(last())).toEqual([`blank.nc: ${EMPTY}`, 'blank.nc', 0]);
  });

  it('156차: 앱을 만들 때 빈 알림 상자(aria-live)를 붙여 두어, 첫 알림(열기 뒤 해석 경고 안내 — role=status)이 상자째 새로 붙지 않고 이미 있던 알림 영역의 바뀜이 된다', async () => {
    const { app } = makeApp();
    // 고치기 전: 첫 알림 때 상자를 만들어 붙였다(여기서 상자가 없음 — 새로 붙은 알림 영역의 첫 글은 화면 읽기 프로그램이 읽지 않을 수 있음)
    const host = document.querySelector<HTMLElement>('body > .toasts');
    expect(host).not.toBeNull();
    expect([host!.getAttribute('aria-live'), host!.childElementCount, host!.textContent]).toEqual(['polite', 0, '']);
    // 단위 코드(G20/G21)가 없는 프로그램: 열면 해석 경고 안내(info)가 이 쪽의 첫 알림
    expect(await app.openFile(textFile('w.nc', PROGRAM.replace('G21 G90\n', '')))).toBe(true);
    const first = host!.firstElementChild!;
    expect([first.className, first.getAttribute('role'), first.firstChild?.textContent]).toEqual(['toast info', 'status', expect.stringMatching(/^해석 경고 \d+개 — /)]);
    expect([...document.querySelectorAll('.toasts')]).toEqual([host]);
  });
});

describe('최근 문서(시작 화면)', () => {
  const card = (root: HTMLElement): HTMLElement => root.querySelector<HTMLElement>('.start .recent')!;
  const rows = (root: HTMLElement): HTMLLIElement[] => [...root.querySelectorAll<HTMLLIElement>('.recent-item')];
  const names = (root: HTMLElement): string[] => rows(root).map((li) => li.querySelector('.recent-name')!.textContent ?? '');

  it('비어 있으면 카드를 숨기고, 고른 파일이 열리면 이름·크기·시각을 보인다 — 예제·열리지 않은 파일은 두지 않는다', async () => {
    const backend = memoryBackend();
    const { app, root } = makeApp(true, true, false, backend);
    await vi.waitFor(() => expect(card(root).hidden).toBe(true));
    // 열기 상자 바로 아래, 지원 형식 앞
    expect(card(root).previousElementSibling?.classList.contains('start-error')).toBe(true);
    expect(card(root).nextElementSibling?.classList.contains('formats')).toBe(true);
    expect(card(root).textContent).toContain('이 기기의 이 브라우저에만 저장하며 서버로 보내지 않습니다');

    expect(await app.openSample()).toBe(true);
    const bad = textFile('comment-only.nc', '(no moves)\n');
    expect(await makeApp(true, true, false, backend).app.openFile(bad)).toBe(false);
    expect(backend.entries.size).toBe(0);

    const { app: app2, root: root2 } = makeApp(true, true, false, backend);
    expect(await app2.openFile(textFile('part.nc', PROGRAM))).toBe(true);
    await vi.waitFor(() => expect(backend.entries.size).toBe(1));
    expect([...backend.entries.keys()]).toEqual([recentId('part.nc', PROGRAM.length)]);
    await vi.waitFor(() => expect(names(root2)).toEqual(['part.nc']));
    expect(card(root2).hidden).toBe(false);
    const row = rows(root2)[0]!;
    expect(row.querySelector('.recent-meta')!.textContent).toMatch(new RegExp(`^${PROGRAM.length} B · `));
    // 파일 이름·크기·시각은 번역하지 않는다
    expect(row.querySelector('.recent-name')!.getAttribute('translate')).toBe('no');
    expect(row.querySelector('.recent-meta')!.getAttribute('translate')).toBe('no');
  });

  it('다시 읽은 페이지(탭이 버려졌다 돌아옴)에서 줄을 누르면 그 파일을 다시 열고 맨 앞으로 올린다', async () => {
    const backend = memoryBackend();
    const first = makeApp(true, true, false, backend);
    expect(await first.app.openFile(textFile('a.nc', PROGRAM))).toBe(true);
    expect(await first.app.openFile(textFile('b.nc', `${PROGRAM}\n`))).toBe(true);
    await vi.waitFor(() => expect(backend.entries.size).toBe(2));
    for (const [i, v] of [...backend.entries.values()].entries()) v.entry.time = 1000 + i;

    // 새로 읽은 페이지: 문서 없이 시작 화면
    const { app, root } = makeApp(true, true, false, backend);
    await vi.waitFor(() => expect(names(root)).toEqual(['b.nc', 'a.nc']));
    expect(app.state().docName).toBeNull();
    const before = fake.parses;
    rows(root)[1]!.querySelector<HTMLButtonElement>('.recent-open')!.click();
    await vi.waitFor(() => expect(app.state().docName).toBe('a.nc'));
    expect(fake.parses).toBe(before + 1);
    expect(app.state().parsed).toBe(true);
    await vi.waitFor(() => expect(names(root)).toEqual(['a.nc', 'b.nc']));
  });

  it('✕는 그 항목만, 모두 지우기는 전부 지우고 비면 카드를 숨긴다(손가락 기기 줄은 CSS로 44px 이상)', async () => {
    const backend = memoryBackend();
    const store = new RecentStore(backend);
    await store.add('a.nc', new TextEncoder().encode(PROGRAM).buffer as ArrayBuffer, 1);
    await store.add('b.nc', new TextEncoder().encode(PROGRAM).buffer as ArrayBuffer, 2);
    await store.add('c.nc', new TextEncoder().encode(PROGRAM).buffer as ArrayBuffer, 3);
    const { root } = makeApp(true, true, false, backend);
    await vi.waitFor(() => expect(names(root)).toEqual(['c.nc', 'b.nc', 'a.nc']));

    const del = rows(root)[1]!.querySelector<HTMLButtonElement>('.recent-del')!;
    expect(label(del)).toBe('최근 문서에서 b.nc 지우기');
    expect(del.type).toBe('button');
    del.focus();
    del.click();
    await vi.waitFor(() => expect(names(root)).toEqual(['c.nc', 'a.nc']));
    // 초점은 다음 항목의 지우기 단추로
    expect(document.activeElement).toBe(rows(root)[1]!.querySelector('.recent-del'));

    const clear = [...root.querySelectorAll<HTMLButtonElement>('.recent button')].find((b) => b.textContent === '모두 지우기')!;
    clear.click();
    await vi.waitFor(() => expect(card(root).hidden).toBe(true));
    expect(backend.entries.size).toBe(0);
    expect(rows(root)).toHaveLength(0);
  });

  it('카드의 글·설명·알림은 네 언어 사전에 있고, 파일 이름은 번역하지 않고 그대로 넣는다', async () => {
    const backend = memoryBackend();
    const name = '부품 가공 1.nc';
    await new RecentStore(backend).add(name, new TextEncoder().encode(PROGRAM).buffer as ArrayBuffer, 1);
    const { root } = makeApp(true, true, false, backend);
    await vi.waitFor(() => expect(names(root)).toEqual([name]));
    const texts = new Set<string>([
      `${name}: 이 브라우저에 저장된 내용을 찾지 못해 최근 문서에서 지웠습니다.`,
      `${name}: 이 브라우저에 저장된 내용을 읽지 못했습니다. 잠시 뒤 다시 눌러 보십시오.`,
      '최근 문서를 모두 지웠습니다.',
      '최근 문서를 지우지 못했습니다. 잠시 뒤 다시 해 보십시오.',
      '최근 문서 읽는 중…',
    ]);
    const walk = (el: Element): void => {
      if (el.getAttribute('translate') === 'no') return;
      for (const a of ['title', 'aria-label']) if (el.hasAttribute(a)) texts.add(el.getAttribute(a)!);
      for (const n of el.childNodes) {
        if (n.nodeType === Node.TEXT_NODE && n.textContent!.trim()) texts.add(n.textContent!.trim());
        else if (n.nodeType === Node.ELEMENT_NODE) walk(n as Element);
      }
    };
    walk(card(root));
    expect(texts.size).toBeGreaterThanOrEqual(10);
    for (const lang of ['en', 'ja', 'zh-CN', 'de']) {
      for (const t of texts) {
        const out = translate(t, lang);
        if (t.includes(name)) expect(out, `${lang}: ${t}`).toContain(name);
        expect(out.replace(name, ''), `${lang}: ${t}`).not.toMatch(/[가-힣]/);
      }
    }
  });

  it('내용을 못 찾은 항목은 알리고 목록에서 지운다 · 저장소를 못 쓰면(비공개 창) 카드 없이 그냥 연다', async () => {
    const backend = memoryBackend();
    const store = new RecentStore(backend);
    await store.add('gone.nc', new TextEncoder().encode(PROGRAM).buffer as ArrayBuffer, 1);
    const { app, root } = makeApp(true, true, false, backend);
    await vi.waitFor(() => expect(names(root)).toEqual(['gone.nc']));
    backend.entries.get(recentId('gone.nc', PROGRAM.length))!.data = null as unknown as ArrayBuffer;
    rows(root)[0]!.querySelector<HTMLButtonElement>('.recent-open')!.click();
    await vi.waitFor(() => expect(card(root).hidden).toBe(true));
    expect(app.state().docName).toBeNull();
    expect(root.querySelector('.start-error')!.textContent).toContain('gone.nc: 이 브라우저에 저장된 내용을 찾지 못해');

    const blocked = memoryBackend();
    blocked.fail = true;
    const b = makeApp(true, true, false, blocked);
    expect(await b.app.openFile(textFile('part.nc', PROGRAM))).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(card(b.root).hidden).toBe(true);
  });

  const enc = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;

  it('잠깐 못 읽으면(연결 끊김·메모리 부족) 항목을 두고 다시 해 보라고 알린다', async () => {
    const backend = memoryBackend();
    await new RecentStore(backend).add('keep.nc', enc(PROGRAM), 1);
    const { app, root } = makeApp(true, true, false, backend);
    await vi.waitFor(() => expect(names(root)).toEqual(['keep.nc']));
    const read = backend.read;
    backend.read = async () => {
      throw new DOMException('Connection to Indexed Database server lost', 'UnknownError');
    };
    rows(root)[0]!.querySelector<HTMLButtonElement>('.recent-open')!.click();
    await vi.waitFor(() => expect(root.querySelector('.start-error')!.textContent).toBe('keep.nc: 이 브라우저에 저장된 내용을 읽지 못했습니다. 잠시 뒤 다시 눌러 보십시오.'));
    expect(app.state().busy).toBe(false);
    expect(app.state().docName).toBeNull();
    expect(backend.entries.size).toBe(1);
    expect(names(root)).toEqual(['keep.nc']);
    // 다시 누르면 열린다
    backend.read = read;
    rows(root)[0]!.querySelector<HTMLButtonElement>('.recent-open')!.click();
    await vi.waitFor(() => expect(app.state().docName).toBe('keep.nc'));
  });

  it('읽는 동안 덮개(취소 가능)를 보이고, 그 사이 다른 파일을 열거나 취소하면 늦게 온 최근 문서는 버린다', async () => {
    const backend = memoryBackend();
    await new RecentStore(backend).add('old.nc', enc(PROGRAM), 1);
    const { app, root } = makeApp(true, true, false, backend);
    await vi.waitFor(() => expect(names(root)).toEqual(['old.nc']));
    const read = backend.read;
    let release = (): void => {};
    backend.read = async (id) => {
      await new Promise<void>((r) => (release = r));
      return read(id);
    };
    const open = (): void => rows(root)[0]!.querySelector<HTMLButtonElement>('.recent-open')!.click();

    open();
    expect(app.state().busy).toBe(true);
    expect(app.state().stage).toBe('최근 문서 읽는 중');
    // 155차: 숨었던 덮개의 첫 단계 글은 한 번 그린 뒤에 들어간다
    await vi.waitFor(() => expect(root.querySelector('.busy-stage')!.textContent).toBe('최근 문서 읽는 중…'));
    expect(root.querySelector('.busy-name')!.textContent).toBe('old.nc');
    // 그 사이 다른 파일을 열었다
    const before = fake.parses;
    expect(await app.openFile(textFile('new.nc', `${PROGRAM}\n`))).toBe(true);
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(app.state().docName).toBe('new.nc');
    expect(fake.parses).toBe(before + 1);

    // 취소(덮개의 취소·Esc)해도 버린다
    const second = makeApp(true, true, false, backend);
    await vi.waitFor(() => expect(names(second.root)[0]).toBeDefined());
    second.root.querySelector<HTMLButtonElement>('.recent-open')!.click();
    expect(second.app.state().busy).toBe(true);
    expect(second.app.cancelLoad()).toBe(true);
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(second.app.state().busy).toBe(false);
    expect(second.app.state().docName).toBeNull();
    expect(second.app.state().error).toBeNull();
  });

  it('143차: 덮개는 알림 영역이 아니고 단계 글 칸만 role=status — 「취소」 버튼·파일 이름은 알림 밖(STEP 145차 꼴)', async () => {
    const backend = memoryBackend();
    await new RecentStore(backend).add('old.nc', enc(PROGRAM), 1);
    const { app, root } = makeApp(true, true, false, backend);
    await vi.waitFor(() => expect(names(root)).toEqual(['old.nc']));
    const read = backend.read;
    let release = (): void => {};
    backend.read = async (id) => {
      await new Promise<void>((r) => (release = r));
      return read(id);
    };
    rows(root)[0]!.querySelector<HTMLButtonElement>('.recent-open')!.click();
    expect(app.state().busy).toBe(true);
    const busy = root.querySelector<HTMLElement>('.busy')!;
    expect(busy.hidden).toBe(false);
    // role=status는 영역 전체를 읽어(aria-atomic) 덮개가 알림이면 단계가 바뀔 때마다 「취소」 버튼 이름까지 읽는다
    expect([busy.getAttribute('role'), busy.getAttribute('aria-live')]).toEqual([null, null]);
    const live = '[role=status], [role=alert], [aria-live]';
    // 155차: 첫 단계 글은 한 번 그린 뒤
    await vi.waitFor(() => expect(busy.querySelector('.busy-stage')!.textContent).toBe('최근 문서 읽는 중…'));
    const regions = [...busy.querySelectorAll<HTMLElement>(live)];
    expect(regions.map((r) => [r.className, r.getAttribute('role'), r.getAttribute('aria-live'), r.textContent])).toEqual([['busy-stage', 'status', 'polite', '최근 문서 읽는 중…']]);
    // 알림 영역 안에는 버튼·링크·다른 알림 영역이 없고, 「취소」 버튼과 파일 이름은 어느 알림 영역에도 들지 않는다
    expect(regions[0]!.querySelector(`button, a, ${live}`)).toBeNull();
    expect(busy.querySelector('.busy-cancel')!.closest(live)).toBeNull();
    expect(busy.querySelector('.busy-name')!.closest(live)).toBeNull();
    release();
    await vi.waitFor(() => expect(app.state().docName).toBe('old.nc'));
  });

  it('180차: 덮개 「취소」에 초점이 있을 때 덮개가 숨으면 문서가 없으면 시작 화면 열기 칸, 있으면 3D 보기로 — 초점이 덮개 밖이면 그대로(WCAG 2.4.3)', async () => {
    const backend = memoryBackend();
    await new RecentStore(backend).add('old.nc', enc(PROGRAM), 1);
    const { app, root } = makeApp(true, true, false, backend);
    await vi.waitFor(() => expect(names(root)).toEqual(['old.nc']));
    const read = backend.read;
    let release = (): void => {};
    let fail = false;
    backend.read = async (id) => {
      await new Promise<void>((r) => (release = r));
      if (fail) throw new DOMException('Connection to Indexed Database server lost', 'UnknownError');
      return read(id);
    };
    const openBtn = (name: string): HTMLButtonElement => rows(root).find((li) => li.querySelector('.recent-name')!.textContent === name)!.querySelector<HTMLButtonElement>('.recent-open')!;
    const busy = root.querySelector<HTMLElement>('.busy')!;
    const cancel = busy.querySelector<HTMLButtonElement>('.busy-cancel')!;
    const zone = (): HTMLElement => root.querySelector<HTMLElement>('.start .dropzone')!;
    const settle = (): Promise<unknown> => new Promise((r) => setTimeout(r, 10));

    // 초점이 덮개 밑(누른 「열기」 버튼)이면 「취소」를 눌러도(초점을 옮기지 않는 누르기) 그 자리로
    // 182차: 덮는 자리(시작 화면)는 inert라 뜰 때 초점은 「취소」로 갔다가 걷히면 돌아온다
    openBtn('old.nc').focus();
    openBtn('old.nc').click();
    expect(busy.hidden).toBe(false);
    expect(document.activeElement).toBe(cancel);
    cancel.click();
    expect(app.state().busy).toBe(false);
    expect(busy.hidden).toBe(true);
    expect(document.activeElement).toBe(openBtn('old.nc'));
    release();
    await settle();

    // 문서 없음: 「취소」를 키보드로(초점이 그 버튼) — 숨은 버튼에 남거나 문서로 빠지지 않고 열기 칸으로
    // (182차: 덮개 밖 제목 막대에서 Tab으로 「취소」에 온 꼴 — 덮개 밑에서 뜨면 위처럼 그 자리로 돌아간다)
    root.querySelector<HTMLButtonElement>('.tbtn[aria-label="열기"]')!.focus();
    openBtn('old.nc').click();
    cancel.focus();
    cancel.click();
    expect(busy.hidden).toBe(true);
    expect(document.activeElement).toBe(zone());
    release();
    await settle();
    expect(app.state().docName).toBeNull();

    // 읽지 못해 덮개가 숨을 때도 같은 자리(setBusy 하나)
    fail = true;
    openBtn('old.nc').click();
    cancel.focus();
    release();
    await vi.waitFor(() => expect(app.state().busy).toBe(false));
    expect(busy.hidden).toBe(true);
    expect(root.querySelector('.start-error')!.textContent).toBe('old.nc: 이 브라우저에 저장된 내용을 읽지 못했습니다. 잠시 뒤 다시 눌러 보십시오.');
    expect(document.activeElement).toBe(zone());

    // 문서 있음: 열린 문서는 그대로 두므로 3D 보기로
    fail = false;
    expect(await app.openFile(textFile('a.nc', PROGRAM))).toBe(true);
    // 코어 캔버스는 키보드 초점을 받는다(tabIndex 0 — 가짜 뷰어는 캔버스만 만든다)
    fake.FakeViewer.last!.canvas.tabIndex = 0;
    await vi.waitFor(() => expect(names(root)).toContain('a.nc'));
    openBtn('old.nc').click();
    expect(app.state().busy).toBe(true);
    cancel.focus();
    cancel.click();
    expect(busy.hidden).toBe(true);
    expect(document.activeElement).toBe(fake.FakeViewer.last!.canvas);
    release();
    await settle();
    expect(app.state().docName).toBe('a.nc');
  });

  it('155차: 숨었던 덮개를 보이는 차례에는 단계 칸을 줄 바꿈 없는 빈칸으로 두고 한 번 그린 뒤 첫 단계 글을 넣는다 — 그사이 다음 단계면 그 글, 닫거나 다시 열었으면 늦은 글은 넣지 않음(STEP 157차)', async () => {
    // 그림 차례는 시험이 쥔다: 한 장 = 그 프레임의 rAF를 돌리고 그 뒤 타이머까지
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    const paint = async (n = frames.length): Promise<void> => {
      for (const cb of frames.splice(0, n)) cb(0);
      await new Promise((r) => setTimeout(r, 0));
    };
    const { app, root } = makeApp();
    const busy = app as unknown as { setBusy(stage: string | null, fraction?: number, name?: string): void };
    const card = root.querySelector<HTMLElement>('.busy')!;
    const stage = root.querySelector<HTMLElement>('.busy-stage')!;
    // 단계 칸의 글 마디(단계 글과 「…」은 따로 — 번역층이 단계 글만 찾게)
    const nodes = (): string[] => [...stage.childNodes].map((n) => n.textContent ?? '');
    const NBSP = ' ';
    await paint();
    expect(card.hidden).toBe(true);

    // 숨은 덮개를 보이는 차례: 칸은 빈칸 하나(줄 높이 그대로), 파일 이름은 곧바로 → 그린 뒤 첫 단계 글
    busy.setBusy('여는 중', 0.02, 'a.nc');
    expect(card.hidden).toBe(false);
    expect(nodes()).toEqual([NBSP]);
    expect(root.querySelector('.busy-name')!.textContent).toBe('a.nc');
    await paint();
    expect(nodes()).toEqual(['여는 중', '…']);
    // 276차: 보이는 동안 바뀐 단계도 앞 단계 글에서 1초 안이면 1초가 찰 때(dom.ts calm — 화면 낭독기 알림 홍수, tests/app/liveregion276) — 그사이 닫으면 버린다
    busy.setBusy('해석 중', 0.5, 'a.nc');
    expect(nodes()).toEqual(['여는 중', '…']);

    // 닫고 다시 열면 앞 열기의 끝 단계 글 대신 빈칸 — 그림 전에 온 다음 단계도 빈칸 그대로였다가 그린 뒤 그 글
    busy.setBusy(null);
    expect(card.hidden).toBe(true);
    busy.setBusy('다시 읽는 중', 0.05, 'a.nc');
    expect(nodes()).toEqual([NBSP]);
    busy.setBusy('해석 중', 0.3, 'a.nc');
    expect(nodes()).toEqual([NBSP]);
    await paint();
    expect(nodes()).toEqual(['해석 중', '…']);

    // 그림 전에 닫았다 다시 열면 앞 차례의 늦은 글은 넣지 않고(새 차례의 그림 뒤에), 그림 전에 닫힌 채면 넣지 않는다
    busy.setBusy(null);
    busy.setBusy('파일 받는 중', 0.01, 'b.nc');
    busy.setBusy(null);
    busy.setBusy('여는 중', 0.02, 'b.nc');
    await paint(1);
    expect(nodes()).toEqual([NBSP]);
    await paint();
    expect(nodes()).toEqual(['여는 중', '…']);
    busy.setBusy(null);
    busy.setBusy('최근 문서 읽는 중', 0.02, 'c.nc');
    busy.setBusy(null);
    await paint();
    expect(card.hidden).toBe(true);
    expect(nodes()).toEqual([NBSP]);
  });

  it('지우기에 실패하면 성공이라고 하지 않고 실패를 알린다(항목은 그대로)', async () => {
    const backend = memoryBackend();
    await new RecentStore(backend).add('a.nc', enc(PROGRAM), 1);
    const { root } = makeApp(true, true, false, backend);
    await vi.waitFor(() => expect(names(root)).toEqual(['a.nc']));
    backend.clear = async () => {
      throw new DOMException('lost', 'UnknownError');
    };
    backend.remove = backend.clear;
    vi.mocked(toast).mockClear();
    [...root.querySelectorAll<HTMLButtonElement>('.recent button')].find((b) => b.textContent === '모두 지우기')!.click();
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith('최근 문서를 지우지 못했습니다. 잠시 뒤 다시 해 보십시오.', 'error', 5000));
    expect(toast).not.toHaveBeenCalledWith('최근 문서를 모두 지웠습니다.', 'info', 2500);
    rows(root)[0]!.querySelector<HTMLButtonElement>('.recent-del')!.click();
    await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(2));
    expect(names(root)).toEqual(['a.nc']);
    expect(card(root).hidden).toBe(false);
  });
});
