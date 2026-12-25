// @vitest-environment jsdom
/**
 * 276차: 화면 낭독기(VoiceOver·TalkBack·NVDA) 알림 칸 홍수·누락·겹침 견딤. 감사 표는 .runtime/r276/progress.md 표 A(칸 L1~L15)와 같은 번호.
 * 화면 낭독기는 알림 칸(aria-live·role=status·alert)이 바뀔 때마다 그 글을 줄에 쌓아 읽는다. 이 시험은 바깥 알림 칸마다 MutationObserver로 「들리는 바뀜」을 센다 —
 * 한 걸음(프레임·사건·시계) 뒤 칸 안에 새로 붙은 마디·바뀐 글 마디 가운데 숨지 않았고(hidden·aria-hidden·inert) 안쪽 aria-live=off 조각 밖인 글이 있으면 한 번
 * (231차 putLive 꼴 — 같은 글이라도 새 마디면 다시 읽힐 수 있어 센다, 앞뒤 빈칸·NBSP만인 글은 세지 않는다).
 * - (가) 재생(rAF 60번)·끌기(재생 띠·패널 재생 막대·패널 손잡이·카메라·측정 중 마우스·판재 가공 따라가기 막대 — 포인터·input 60번)·읽기 진행(단계 넷)·찾기 칸 치기 동안
 *   칸마다 1초 창에 들린 바뀜이 둘(처음·끝) 넘으면 어김. 고친 것: L2 읽는 중 단계 글(dom.ts calm — 1초에 한 번), L3·L4 측정 잠금 안내(measure-lock.ts hint —
 *   aria-live=off 조각), L4 판재 따라가기 막대 끌기의 지금 가공 고르기(sim.ts — 끄는 동안 calm).
 * - (나) 같은 동작 두 번(다시 읽기 알림·같은 찾기 셈 Enter·같은 측정값·같은 열기 오류·같은 띠 위 경고)에 두 번째도 들리는 바뀜이 있다.
 * - (다) role=alert는 오류 칸에만, assertive 0(소스 글).
 * - (라) 같은 글이 두 칸에서 함께 들리지 않는다 — 가상 커서 X 잠금(가상 커서 알림 sayLock과 상태 줄·측정 띠 잠금 글 — L3·L4 고침).
 * - (마) 앱이 만드는 바깥 알림 칸은 빈 채로 만든다(소스 글 — 글을 품고 만드는 칸은 까닭과 함께 BORN에), 앱을 만든 때 붙은 칸은 비어 있다.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView — 읽기 진행은 단계마다 60 ms 늦춰 알림), rAF는 손으로 돌리는 줄, 시간은 가짜 시계(ci-guard 13번),
 * 사건은 칸에 직접 보내거나 함수를 바로 부른다(275차 — 앞 시험의 앱도 창 사건을 듣는다), 깎기 탭 시계는 useSimTimers(18번), 관찰자·가짜 시계·스텁은 파일 끝에 되돌린다(19번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  type Cb = (m?: unknown) => void;
  /** slow = 해석 단계 알림을 60 ms 사이로(읽기 진행 흉내) */
  const state = { slow: false };
  class FakeViewer {
    static last: FakeViewer | null = null;
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePts = 0;
    measurePoints: number[][] = [];
    measureTrackPoints: number[][] = [];
    measureHoverSnap: unknown = null;
    measureHoverLock: unknown = null;
    measureInferenceLock: unknown = null;
    measureLabelRect = null;
    keyboardCursor: unknown = null;
    viewCubeRect = null;
    viewCubeSize = 112;
    gridVisible = true;
    viewCubeVisible = true;
    axesVisible = true;
    section = null;
    /** 코어 onMeasureHoverChange·onMeasure 알림(시험이 바로 부른다) */
    readonly hoverCbs: Cb[] = [];
    readonly measureCbs: Cb[] = [];
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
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
    }
    onMeasure(cb: Cb): () => void {
      this.measureCbs.push(cb);
      return () => {};
    }
    onMeasureHoverChange(cb: Cb): () => void {
      this.hoverCbs.push(cb);
      return () => {};
    }
    /** 축 이름이면 그 축 잠금, 객체면 그대로, 아니면 풂 */
    setMeasureInferenceLock(l: unknown): boolean {
      this.measureInferenceLock = typeof l === 'string' ? { kind: 'axis', axis: l, direction: l === 'x' ? [1, 0, 0] : l === 'y' ? [0, 1, 0] : [0, 0, 1] } : l && typeof l === 'object' ? l : null;
      return true;
    }
    handleKey(): boolean {
      return false;
    }
    get scene(): unknown {
      return null;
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
  return { FakeViewer, state };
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
    async open(name: string, data: ArrayBuffer, opts: unknown, progress?: (fraction: number, stage: string) => void) {
      const stages: [number, string][] = [];
      const res = parseForView(name, new Uint8Array(data), (opts ?? {}) as object, (f, s) => void stages.push([f, s]));
      // 읽기 진행 흉내: 워커가 단계마다 보내는 알림(파일 확인·읽기·공구 경로·화면으로)을 60 ms 사이로 — 작은·중간 파일은 0.3초 안에 넷
      if (fake.state.slow) {
        for (const [f, s] of stages) {
          await new Promise((ok) => setTimeout(ok, 60));
          progress?.(f, s);
        }
        await new Promise((ok) => setTimeout(ok, 60));
      }
      return res;
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { touchPointerEvent } from '../../src/app/aim';
import { NcViewerApp } from '../../src/app/app';
import { LOCK_HINTS, NO_LOCK_MOUSE } from '../../src/app/measure-lock';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

type Fake = InstanceType<typeof fake.FakeViewer>;
const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG1 X40 Y0\nG1 X60 Y10\nM30\n';
/** 그릴 것이 없는 프로그램(문서가 없으면 시작 화면 오류 칸) */
const EMPTY = '%\nO0001 (EMPTY)\n(only comments)\n; note\nM30\n%\n';
/** 수직 구멍 12개 판(가공 하나씩 따라가기 12걸음) */
const MPR12 = [
  '[H',
  'VERSION="4.0 Alpha"',
  '_BSX=600',
  '_BSY=400',
  '_BSZ=19',
  '',
  '<100 \\WerkStck\\',
  'LA="600"',
  'BR="400"',
  'DI="19"',
  '',
  ...Array.from({ length: 12 }, (_, i) => `<102 \\BohrVert\\\nXA="${40 + i * 45}"\nYA="100"\nTI="10"\nDU="8"\n`),
].join('\n');
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;

// ───────────────────────── 손으로 돌리는 rAF·걸음 ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
/** 지금 걸린 프레임을 한 번 돌린다(그 안에서 건 것은 다음 번) */
function frame(): void {
  const now = [...frames.values()];
  frames.clear();
  for (const cb of now) cb(performance.now());
}

/** 조건을 마감 시간까지 기다린다(ci-guard 13번 — 진짜 시계에서만 부른다) */
async function until(ok: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다린 조건이 마감 안에 맞지 않음');
    await new Promise((r) => setTimeout(r, 5));
  }
}

// ───────────────────────── 알림 칸 듣기 ─────────────────────────
const LIVE = '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]';
const HIDDEN = '[hidden], [aria-hidden="true"], [inert]';
/** 칸 안에서 화면 낭독기가 알리지 않는 칸: 숨음·aria-hidden·inert, 알림 칸 안쪽의 aria-live=off 조각 */
const quiet = (el: Element, region: Element): boolean => el.matches(HIDDEN) || (el !== region && el.getAttribute('aria-live') === 'off');
/** 칸 region 안 마디 n의 들리는 글(칸까지의 위에 조용한 칸이 없고, 안에서 조용한 조각을 뺀 글 — 앞뒤 빈칸·NBSP 걷음) */
function heardText(n: Node, region: Element): string {
  if (!region.isConnected || !region.contains(n) || region.closest(HIDDEN)) return '';
  for (let el = n.parentElement; el && el !== region; el = el.parentElement) if (quiet(el, region)) return '';
  const walk = (m: Node): string => (m instanceof Element ? (quiet(m, region) ? '' : [...m.childNodes].map(walk).join('')) : m.nodeType === Node.TEXT_NODE ? (m.nodeValue ?? '') : '');
  return walk(n).trim();
}
interface Ear {
  name: string;
  region: Element;
  mo: MutationObserver;
  buf: MutationRecord[];
  heard: { t: number; text: string }[];
}
const ears: Ear[] = [];
/** 지금 문서의 바깥 알림 칸(다른 알림 칸 안이 아닌 것)마다 관찰자 하나 */
function listen(): void {
  stopListening();
  for (const region of document.querySelectorAll(LIVE)) {
    if (region.parentElement?.closest(LIVE)) continue;
    const buf: MutationRecord[] = [];
    const mo = new MutationObserver((rs) => void buf.push(...rs));
    mo.observe(region, { childList: true, subtree: true, characterData: true });
    ears.push({ name: region.className || region.tagName.toLowerCase(), region, mo, buf, heard: [] });
  }
}
function stopListening(): void {
  for (const e of ears) e.mo.disconnect();
  ears.length = 0;
}
/** 한 걸음 뒤: 칸마다 새로 붙은 마디·바뀐 글 마디의 들리는 글이 있으면 그 시각과 글 */
function hear(): void {
  for (const e of ears) {
    e.buf.push(...e.mo.takeRecords());
    const texts = e.buf
      .flatMap((r) => (r.type === 'characterData' ? [r.target] : [...r.addedNodes]))
      .map((n) => heardText(n, e.region))
      .filter(Boolean);
    e.buf.length = 0;
    if (texts.length) e.heard.push({ t: performance.now(), text: texts.join(' | ') });
  }
}
/** 한 걸음: 걸린 프레임 → 시계 ms(가짜) → 듣기 */
async function step(ms = 16): Promise<void> {
  frame();
  await vi.advanceTimersByTimeAsync(ms);
  hear();
}
const fakeTime = (): void => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
/** (가) 칸마다 1초 창에 들린 바뀜 수의 가장 큰 값이 둘(처음·끝)을 넘으면 「장면 · 칸 n번/1초 (앞 글…)」 */
function floods(scene: string): string[] {
  const out: string[] = [];
  for (const e of ears) {
    const ts = e.heard.map((h) => h.t);
    const most = Math.max(0, ...ts.map((t) => ts.filter((u) => u >= t && u < t + 1000).length));
    if (most > 2) out.push(`${scene} · ${e.name} ${most}번/1초 (${e.heard.slice(0, 3).map((h) => h.text).join(' / ')} …)`);
  }
  return out;
}
const heardIn = (name: string): string[] => ears.filter((e) => e.name.split(' ').includes(name)).flatMap((e) => e.heard.map((h) => h.text));
const clearHeard = (): void => void ears.forEach((e) => (e.heard.length = 0));

// ───────────────────────── 앱 ─────────────────────────
function makeApp(): { app: NcViewerApp; root: HTMLElement } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) }), root };
}
const lockOf = (app: NcViewerApp): { showFlash(text: string, ms?: number): void } | null => (app as unknown as { mlock: { showFlash(text: string, ms?: number): void } | null }).mlock;
/** G-code 문서를 열고 측정 도구 조각까지(진짜 시계) */
async function openNc(): Promise<{ app: NcViewerApp; root: HTMLElement; v: Fake }> {
  const { app, root } = makeApp();
  expect(await app.openBuffer('l276.nc', bytes(PROGRAM))).toBe(true);
  await until(() => !!lockOf(app));
  return { app, root, v: fake.FakeViewer.last! };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/sim');
  await loadPanelInfo();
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  // 깎기 워커는 계산하지 않는다(켜는 길·따라가기 목표 보내기만)
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(): void {}
      terminate(): void {}
    },
  );
  frames.clear();
  localStorage.clear();
  fake.state.slow = false;
});
afterEach(() => {
  stopListening();
  vi.useRealTimers();
  vi.restoreAllMocks();
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
  fake.state.slow = false;
});
afterAll(() => {
  // 파일 끝: 관찰자·가짜 시계·스텁을 되돌린다(ci-guard 19번 — 앱 시계는 setupFiles·useSimTimers가 비운다)
  stopListening();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  frames.clear();
});

describe('(가) 재생·끌기·읽기 진행 동안 알림 칸이 1초에 둘(처음·끝)보다 많이 바뀌지 않는다', () => {
  it('G-code 문서: 재생(패널 닫힘·코드 탭) rAF 60번, 재생 띠·패널 재생 막대·패널 손잡이·카메라 끌기 60번, 측정 중 마우스가 축에 들고 남 60번, 찾기 칸 치기', async () => {
    const { app, root, v } = await openNc();
    const api = window.opencadApp!;
    fakeTime();
    const bad: string[] = [];
    const drag = (el: Element, type: string, x: number): void => void el.dispatchEvent(touchPointerEvent(type, 1, x, 300, 'mouse' as 'pen'));

    // 재생(패널 닫힘 — 재생 띠): 프레임마다 재생 자리·시각·줄이 바뀐다(알림 칸 밖이어야)
    app.togglePanel(false);
    await step();
    listen();
    app.setSpeed(1);
    app.togglePlay();
    for (let i = 0; i < 60; i++) await step();
    app.togglePlay();
    await step();
    bad.push(...floods('재생(패널 닫힘)'));

    // 재생(패널 열림 — 코드 탭: 줄이 바뀌면 코드 목록이 따라감)
    app.togglePanel(true);
    api.setPanelTab('code');
    await step();
    listen();
    app.togglePlay();
    for (let i = 0; i < 60; i++) await step();
    app.togglePlay();
    await step();
    bad.push(...floods('재생(패널 코드 탭)'));

    // 패널 재생 막대 끌기(input 60번 — 0~1000)
    const panelRange = root.querySelector<HTMLInputElement>('.panel .play input[type="range"]');
    expect(panelRange, '패널 재생 막대').not.toBeNull();
    listen();
    drag(panelRange!, 'pointerdown', 0);
    for (let i = 1; i <= 60; i++) {
      panelRange!.value = String(Math.round((i * 1000) / 60));
      panelRange!.dispatchEvent(new Event('input'));
      await step();
    }
    panelRange!.dispatchEvent(new Event('change'));
    await step();
    bad.push(...floods('패널 재생 막대 끌기'));

    // 패널 손잡이 끌기(마우스 60번)
    const grip = root.querySelector<HTMLElement>('.panel-grip')!;
    grip.setPointerCapture = () => {};
    listen();
    drag(grip, 'pointerdown', 900);
    for (let i = 1; i <= 60; i++) {
      drag(grip, 'pointermove', 900 - i * 4);
      await step();
    }
    drag(grip, 'pointerup', 660);
    await step();
    bad.push(...floods('패널 손잡이 끌기'));

    // 재생 띠 끌기(패널 닫힘 — 재생 자리가 있어야 띠가 보인다)
    app.togglePanel(false);
    app.seek(0);
    await step();
    const stripRange = root.querySelector<HTMLInputElement>('.play-strip:not(.sim-steps) input[type="range"]');
    expect([stripRange !== null, stripRange?.closest('.play-strip')?.hasAttribute('hidden')], '재생 띠 막대').toEqual([true, false]);
    listen();
    drag(stripRange!, 'pointerdown', 0);
    for (let i = 1; i <= 60; i++) {
      stripRange!.value = String(Math.round((i * 1000) / 60));
      stripRange!.dispatchEvent(new Event('input'));
      await step();
    }
    stripRange!.dispatchEvent(new Event('change'));
    await step();
    bad.push(...floods('재생 띠 끌기'));
    app.seek(null);

    // 카메라 끌기(3D 보기에서 마우스 60번 — 측정 밖)
    listen();
    drag(v.canvas, 'pointerdown', 400);
    for (let i = 1; i <= 60; i++) {
      drag(v.canvas, 'pointermove', 400 + i * 3);
      await step();
    }
    drag(v.canvas, 'pointerup', 580);
    await step();
    bad.push(...floods('카메라 끌기'));

    // 측정 중 마우스: 첫 점 뒤 커서가 X축 방향에 들고 남(코어 미리 보기 바뀜 알림 60번 — Shift로 잠글 방향이 생겼다 없어졌다)
    app.toggleMeasure(true);
    v.measurePts = 1;
    v.canvas.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    await step();
    expect([app.state().measuring, v.hoverCbs.length > 0], '측정 중·미리 보기 바뀜 듣기').toEqual([true, true]);
    listen();
    for (let i = 0; i < 60; i++) {
      v.measureHoverLock = i % 2 ? null : { kind: 'axis', axis: 'x', direction: [1, 0, 0] };
      for (const cb of v.hoverCbs) cb();
      await step();
    }
    bad.push(...floods('측정 중 마우스가 축에 들고 남'));
    v.measureHoverLock = null;
    v.measurePts = 0;
    app.toggleMeasure(false);
    await step();

    // 찾기 칸 치기(120 ms마다 한 글자 — 멈추면 250 ms 뒤 찾은 수)
    app.togglePanel(true);
    api.setPanelTab('code');
    await step();
    const find = root.querySelector<HTMLInputElement>('input[aria-label="코드에서 찾기"]')!;
    listen();
    for (const [i] of [...'G1 X20 Y'].entries()) {
      find.value = 'G1 X20 Y'.slice(0, i + 1);
      find.dispatchEvent(new Event('input'));
      await step(120);
    }
    for (let i = 0; i < 30; i++) await step();
    bad.push(...floods('찾기 칸 치기(120 ms마다)'));
    expect(heardIn('find-count').length, '찾은 수는 멈춘 뒤 들린다').toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });

  it('읽기 진행: 단계 넷이 60 ms 사이로 오는 열기 — 읽는 중 단계 글은 1초 창에 둘을 넘지 않고(처음 한 번은 들림), 문서를 연 뒤 지난 단계를 넣지 않는다', async () => {
    const { app, root } = await openNc();
    fakeTime();
    fake.state.slow = true;
    listen();
    const opening = app.openBuffer('l276b.nc', bytes(PROGRAM));
    for (let i = 0; i < 40; i++) await step();
    expect(await opening).toBe(true);
    for (let i = 0; i < 80; i++) await step();
    const bad = floods('읽기 진행(단계 넷 — 60 ms 사이)');
    const stage = heardIn('busy-stage');
    expect([bad, stage.length > 0, root.querySelector('.busy')!.hasAttribute('hidden')]).toEqual([[], true, true]);
  });

  it('판재 가공 하나씩 따라가기 막대 끌기(가공 12개를 1초에 — input 60번): 상태 막대 고른 것은 1초 창에 둘을 넘지 않고 끝에는 마지막 가공을 고른다', async () => {
    const { app, root } = makeApp();
    expect(await app.openBuffer('l276.mpr', bytes(MPR12))).toBe(true);
    await app.setSim(true);
    await app.setSim(true, { step: 0 });
    app.togglePanel(false);
    const range = root.querySelector<HTMLInputElement>('.play-strip.sim-steps input[type="range"]');
    const n = Number(range?.max);
    expect([range !== null, range?.closest('.play-strip')?.hasAttribute('hidden'), n >= 6], '따라가기 띠 막대(가공 여섯 넘게)').toEqual([true, false, true]);
    const steps = (app as unknown as { sim: { opSteps(): { op: number }[] } }).sim.opSteps();
    fakeTime();
    listen();
    range!.dispatchEvent(touchPointerEvent('pointerdown', 1, 0, 300, 'mouse' as 'pen'));
    for (let i = 1; i <= 60; i++) {
      range!.value = String(Math.round((i * n) / 60));
      range!.dispatchEvent(new Event('input'));
      await step();
    }
    range!.dispatchEvent(new Event('change'));
    for (let i = 0; i < 80; i++) await step();
    const bad = floods(`판재 따라가기 막대 끌기(가공 ${n}개)`);
    expect([bad, heardIn('statusbar').length > 0, app.doc!.selKey]).toEqual([[], true, String(steps[n - 1]!.op)]);
    await app.setSim(false);
  });

  // 277차(리드 검토): 끌기 깃발이 누름에서 켜지고 change에서만 꺼져, 값이 그대로인 놓기·취소(pointercancel) 뒤 남아 다음 키 걸음의 첫 고르기가 1초 미뤄졌다
  it('277차: 막대를 값 그대로 놓거나(pointerup) 끌기가 취소되면(pointercancel) 깃발이 풀려 다음 키 걸음은 곧바로 고르고, 끌다 놓으면(pointerup → change · change → pointerup) 미룬 고르기가 마지막 가공을 고른다', async () => {
    const { app, root } = makeApp();
    expect(await app.openBuffer('l277.mpr', bytes(MPR12))).toBe(true);
    await app.setSim(true);
    await app.setSim(true, { step: 0 });
    app.togglePanel(false);
    const range = root.querySelector<HTMLInputElement>('.play-strip.sim-steps input[type="range"]')!;
    const ops = (app as unknown as { sim: { opSteps(): { op: number }[] } }).sim.opSteps().map((s) => String(s.op));
    expect([range !== null, ops.length >= 11]).toEqual([true, true]);
    fakeTime();
    const bad: string[] = [];
    const press = (type: string): void => void range.dispatchEvent(touchPointerEvent(type, 1, 0, 300, 'mouse' as 'pen'));
    const change = (): void => void range.dispatchEvent(new Event('change'));
    const to = async (k: number): Promise<void> => {
      range.value = String(k);
      range.dispatchEvent(new Event('input'));
      await step();
    };
    /** 앞 고르기가 1초 넘게 지나도록(미룬 것까지 다 돈 뒤) */
    const rest = async (): Promise<void> => {
      await vi.advanceTimersByTimeAsync(2100);
      await step();
    };
    const sel = (): string | null => app.doc!.selKey;
    await rest();
    // ① 끌다 놓음 — pointerup 뒤 change: 미룬 고르기가 마지막(가공 4)
    press('pointerdown');
    for (const k of [1, 2, 3, 4]) await to(k);
    press('pointerup');
    change();
    await rest();
    if (sel() !== ops[3]) bad.push(`① 놓기 → change 뒤 미룬 고르기 ${sel()}(가공 4 = ${ops[3]})`);
    // ② change 뒤 pointerup: 마지막(가공 7)
    press('pointerdown');
    for (const k of [5, 6, 7]) await to(k);
    change();
    press('pointerup');
    await rest();
    if (sel() !== ops[6]) bad.push(`② change → 놓기 뒤 미룬 고르기 ${sel()}(가공 7 = ${ops[6]})`);
    // ③ 끌기 한 걸음(곧바로 고름) 뒤 값 그대로 누르고 놓음 → 1초 안 키 걸음(input → change)은 곧바로
    press('pointerdown');
    await to(8);
    press('pointerup');
    change();
    press('pointerdown');
    press('pointerup');
    await to(9);
    change();
    if (sel() !== ops[8]) bad.push(`③ 값 그대로 놓은 뒤 키 걸음이 미뤄짐(지금 ${sel()} · 가공 9 = ${ops[8]})`);
    await rest();
    // ④ 끌다 취소(pointercancel — change 없음) → 1초 안 키 걸음은 곧바로
    press('pointerdown');
    await to(10);
    press('pointercancel');
    await to(11);
    change();
    if (sel() !== ops[10]) bad.push(`④ 끌기 취소 뒤 키 걸음이 미뤄짐(지금 ${sel()} · 가공 11 = ${ops[10]})`);
    await rest();
    expect(bad).toEqual([]);
    await app.setSim(false);
  });
});

describe('(나) 같은 동작 두 번 — 두 번째도 들린다(다시 알릴 것만)', () => {
  it('다시 읽기 알림·같은 찾기 셈(Enter)·같은 측정값(사이에 첫 점)·같은 띠 위 경고, 문서가 없을 때 같은 열기 오류', async () => {
    const miss: string[] = [];
    const { app, root, v } = await openNc();
    const api = window.opencadApp!;
    fakeTime();
    /** 동작 하나 뒤 그 칸에 들린 바뀜이 없으면 적는다 */
    const twice = async (what: string, region: string, act: () => unknown | Promise<unknown>): Promise<void> => {
      for (const k of [1, 2]) {
        clearHeard();
        await act();
        for (let i = 0; i < 4; i++) await step();
        if (!heardIn(region).length) miss.push(`${what} ${k}번째 — ${region}에 들린 바뀜 없음`);
      }
    };

    // 다시 읽기: 「…: 다시 읽었습니다.」 알림(같은 글 — 211차 같은 글 하나 규칙이 앞 알림을 빼고 새로 붙인다)
    listen();
    await twice('다시 읽기', 'toasts', () => app.reparse({}));

    // 같은 찾기 셈: 한 줄만 맞는 글에서 Enter 두 번(「1/1」 두 번)
    app.togglePanel(true);
    api.setPanelTab('code');
    await step();
    const find = root.querySelector<HTMLInputElement>('input[aria-label="코드에서 찾기"]')!;
    find.value = 'X20';
    find.dispatchEvent(new Event('input'));
    for (let i = 0; i < 30; i++) await step();
    listen();
    await twice('같은 찾기 셈(Enter)', 'find-count', () => find.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(root.querySelector('.find-count')!.textContent).toBe('1/1');

    // 같은 측정값: 결과 → 다음 첫 점(코어가 결과를 지움) → 같은 결과
    app.toggleMeasure(true);
    await step();
    const m = { a: [0, 0, 0], b: [20, 10, -1], distance: 22.38, dx: 20, dy: 10, dz: -1 };
    listen();
    await twice('같은 측정값', 'statusbar', async () => {
      v.measurePts = 1;
      for (const cb of v.measureCbs) cb(null);
      await step();
      v.measurePts = 2;
      for (const cb of v.measureCbs) cb(m);
    });
    // 같은 띠 위 경고(잠글 방향 없음 — 134차 같은 글이면 NBSP를 번갈아)
    await twice('같은 띠 위 경고', 'measure-flash', () => lockOf(app)!.showFlash(NO_LOCK_MOUSE, 3200));
    app.toggleMeasure(false);

    // 문서가 없을 때 같은 열기 오류 두 번(시작 화면 오류 칸 — role=alert)
    vi.useRealTimers();
    const { app: empty } = makeApp();
    fakeTime();
    listen();
    await twice('같은 열기 오류(시작 화면)', 'start-error', () => empty.openBuffer('empty276.nc', bytes(EMPTY)));
    expect(miss).toEqual([]);
  });
});

describe('(라) 같은 글이 두 알림 칸에서 함께 들리지 않는다', () => {
  it('가상 커서로 X 잠금·풀기: 잠금 글은 가상 커서 알림 칸 한 곳(상태 줄·측정 띠의 잠금 글은 보이되 알리지 않음)', async () => {
    const { app, v } = await openNc();
    app.toggleMeasure(true);
    v.keyboardCursor = { x: 10, y: 10 };
    v.measurePts = 1;
    v.canvas.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    fakeTime();
    await step();
    await step();
    expect(document.querySelector('.key-live'), '가상 커서 알림 칸').not.toBeNull();
    const twins: string[] = [];
    /** 들린 글 조각(「 · 」·「 | 」로 나눔)이 둘 넘는 칸에서 들렸으면 적는다 */
    const look = (what: string): void => {
      const where = new Map<string, Set<string>>();
      for (const e of ears) for (const h of e.heard) for (const p of h.text.split(/ · | \| /)) if (p.trim().length > 1) where.set(p.trim(), (where.get(p.trim()) ?? new Set()).add(e.name));
      for (const [p, names] of where) if (names.size > 1) twins.push(`${what}: 「${p}」 — ${[...names].join(', ')}`);
    };
    /** 걸음마다 가상 커서 알림 칸에서 들린 글(관찰자는 걸음마다 새로 — 앞 걸음 것은 여기 모은다) */
    const said: string[] = [];
    for (const what of ['X 잠금', 'X 풀기']) {
      listen();
      v.canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', code: 'KeyX', bubbles: true }));
      for (let i = 0; i < 4; i++) await step();
      look(what);
      said.push(...heardIn('key-live'));
    }
    expect(v.measureInferenceLock, 'X를 두 번 눌러 풀림').toBeNull();
    expect(said.some((t) => t.startsWith(LOCK_HINTS.x)), '잠금 글은 가상 커서 알림 칸에서 들린다').toBe(true);
    expect(twins).toEqual([]);
    app.toggleMeasure(false);
  });
});

// ───────────────────────── 소스 글 ─────────────────────────
function srcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir)).sort()) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...srcFiles(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}
/** 주석 줄(//·*·/* 로 시작)을 뺀 코드 줄 */
const codeLines = (f: string): string[] => read(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));

/** (다) role=alert를 두는(또는 견주는) 줄 — 모두 오류 칸 */
const ALERTS: readonly [file: string, snip: string, why: string][] = [
  ['src/app/app.ts', "class: 'start-error', role: 'alert'", 'L1 시작 화면 열기 오류(문서가 없을 때만 — showError 배타)'],
  ['src/app/dom.ts', "role: kind === 'error' ? 'alert' : 'status'", 'L6 알림 상자 — 오류 알림만 alert, 안내는 status'],
  ['src/app/dom.ts', "role: fail === was ? null : 'alert'", 'L7 탭 몸통 받기 실패(220차 — 같은 글 다시 그림은 role 없이)'],
  ['src/app/sim.ts', "el.setAttribute('role', 'alert')", 'L14 깎기 탭 계산 오류(statusLive(el, alert) — alert는 오류일 때만)'],
  ['src/app/sim.ts', "(el.getAttribute('role') === 'alert')", 'L14 꼴을 바꿀지 견줌(두는 줄 아님)'],
  ['src/app/shortcuts.ts', "const LIVE = '[aria-live]", 'L13 알림 칸 선택자(207차 — 두는 줄 아님)'],
  ['src/app/compare-ui.ts', "role: this.error ? 'alert' : 'status'", 'L17 견주기 탭의 상태 글(575차 — 견줄 파일을 읽지 못했을 때만 alert)'],
  ['src/app/edit-ui.ts', "say.setAttribute('role', 'alert')", 'L19 줄 고치기의 말(615차 — 고친 글을 읽지 못한 동안만 alert)'],
  ['src/app/shape-ui.ts', "role: alert ? 'alert' : 'status'", 'L18 깎은 모양 묶음의 상태 글(590차 — 견주지 못했을 때만 alert)'],
  ['src/app/url-dialog.ts', "class: 'ud-error', role: 'alert'", 'L16 주소로 열기 상자의 받지 않는 주소 글(유입 ④-1 — 사용자가 「열기」를 누른 그때 실패만)'],
];
/** (마) 글을 품고 만드는 바깥 알림 칸 — 까닭 */
const BORN: readonly [file: string, snip: string, why: string][] = [
  ['src/app/app.ts', "class: 'busy-stage', role: 'status', 'aria-live': 'polite' }, '여는 중…'", 'L2 숨은 덮개 안(155차 — 보일 때 빈칸으로 한 번 그린 뒤 첫 단계 글)'],
  ['src/app/app.ts', "class: 'statusbar', 'aria-live': 'polite' }, this.stMain, this.stWarn, this.stSel", 'L4 빈 칸 셋(글은 붙인 뒤 renderStatus)'],
  ['src/app/dom.ts', "role: kind === 'error' ? 'alert' : 'status' }, ...parts", 'L6 알림 하나 — 미리 붙여 둔 빈 알림 상자(.toasts — 156차) 안에 붙는다'],
  ['src/app/dom.ts', "role: fail === was ? null : 'alert', 'data-fail': fail }, ...parts", 'L7 role=alert(넣을 때 알림 — 220차)'],
  ['src/app/compare-set.ts', "id: 'cmp-status', role: 'status'", 'L17 판·프로그램 여러 개 견주기의 상태 글(578차 — 사용자가 연 탭을 그릴 때의 글, 몇째 짝인지는 있는 칸의 글만 바꿈)'],
];

describe('소스 글(276차)', () => {
  it('(다) role=alert는 오류 칸에만(표 ALERTS), aria-live=assertive 0, 깎기 탭 statusLive의 alert는 오류 값으로만', () => {
    const found: string[] = [];
    let assertive = 0;
    const lives: string[] = [];
    for (const f of srcFiles('src'))
      for (const l of codeLines(f)) {
        if (/['"`]alert['"`]/.test(l)) found.push(`${f}: ${l.trim()}`);
        if (/assertive/.test(l)) assertive++;
        if (/statusLive\(/.test(l) && !/function statusLive/.test(l)) lives.push(l.trim());
      }
    const stray = found.filter((s) => !ALERTS.some(([f, snip]) => s.startsWith(`${f}: `) && s.includes(snip)));
    const gone = ALERTS.filter(([f, snip]) => !found.some((s) => s.startsWith(`${f}: `) && s.includes(snip))).map(([f, snip]) => `${f}: ${snip}`);
    expect({ stray, gone, assertive, lives: lives.filter((l) => !/statusLive\([\w.]+, !!err/.test(l)) }).toEqual({ stray: [], gone: [], assertive: 0, lives: [] });
  });

  it('(마) 앱이 만드는 바깥 알림 칸은 빈 채로 만든다(글을 품는 칸은 표 BORN — 까닭과 함께), 앱을 만든 때 붙은 알림 칸은 비어 있다', () => {
    const born: string[] = [];
    for (const f of srcFiles('src'))
      for (const l of codeLines(f))
        for (const m of l.matchAll(/\bh\('\w+', \{/g)) {
          // 속성 상자의 닫는 괄호(안의 ${…}도 센다) 뒤가 「)」가 아니면 아이를 품고 만든다
          const open = (m.index ?? 0) + m[0].length - 1;
          let depth = 0;
          let end = -1;
          for (let i = open; i < l.length; i++) {
            if (l[i] === '{') depth++;
            else if (l[i] === '}' && --depth === 0) {
              end = i;
              break;
            }
          }
          const attrs = l.slice(open, end + 1);
          if (end < 0 || !/'aria-live': '(?:polite|assertive)'|role: '(?:status|alert|log)'|role: kind|: 'alert'/.test(attrs)) continue;
          if (!/^\s*\)/.test(l.slice(end + 1))) born.push(`${f}: ${l.trim()}`);
        }
    const stray = born.filter((s) => !BORN.some(([f, snip]) => s.startsWith(`${f}: `) && s.includes(snip)));
    const gone = BORN.filter(([f, snip]) => !born.some((s) => s.startsWith(`${f}: `) && s.includes(snip))).map(([f, snip]) => `${f}: ${snip}`);
    // 앱을 만든 때(문서 없음): 붙은 바깥 알림 칸(상태 줄 빼고 — 첫 안내 글은 쪽 글)은 비어 있다
    makeApp();
    const full = [...document.querySelectorAll(LIVE)]
      .filter((r) => !r.parentElement?.closest(LIVE) && !r.closest(HIDDEN) && !r.matches('.statusbar'))
      .filter((r) => (r.textContent ?? '').trim())
      .map((r) => r.className);
    expect({ stray, gone, full }).toEqual({ stray: [], gone: [], full: [] });
  });
});
