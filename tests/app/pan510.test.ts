// @vitest-environment jsdom
/**
 * 510차(리드 결정 12-11 — STEP 501차 꼴): 끌지 않는 화면 이동 메뉴 넷.
 * 아무 자리로 옮기기(화면 이동)는 끌기·두 손가락 이동뿐이었다(304차가 「방향 단추 넷 — 사용자 결정 거리」로 남김). 근거 WCAG 2.2 Understanding 2.5.7
 * (STEP 501차가 읽은 것 — 인용만: 「All functionality that uses a dragging movement for operation can be achieved by a single pointer without dragging」 ·
 * 예 「the map has up/down/left/right buttons to move the view」). 「표준 뷰」 메뉴 「확대」·「축소」 다음에 「모형을 왼쪽으로」·「오른쪽으로」·「위로」·「아래로」
 * (모형이 화면에서 그쪽으로 — 끌기와 같은 방향, 화면 높이의 1/5씩; 앱 panBy — 코어 cameraBasis, STEP viewhelp panView와 같은 셈). 「고른 곳 가운데로」는 하지 않음.
 * 실제 앱(jsdom·가짜 WebGL 위 실제 코어 — 휴대폰: 폭 760 미만·손가락, 움직임 줄이기)에서:
 * - P1 메뉴 차례·꼴(항목 역할·보이는 글 이름·키 없음), P2 누를 때마다 코어 끌기(panCamera)와 같은 대상점·옛 대상점이 화면 높이의 1/5 옮겨 보임·보는 방향·거리·굴림 그대로,
 *   P3 되돌림, P4 네 사전, P5 소스 글(새 코어 모듈 0 — 이미 첫 화면에 있는 camera에서).
 * 시계 기다림 0: 문서를 연 뒤 카메라를 시험이 정하고 같은 틱에 누르고 읽는다. 파일 끝: 가짜 GL·전역·창 크기·scrollIntoView를 되돌린다(18·19번 — 앱 시계는
 * tests/file-end-timers.ts·useSimTimers).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CameraState, Viewer3d } from 'opencad-viewer3d';
import { computeFrame, panCamera, projectToScreen } from 'opencad-viewer3d/camera';
import { installCanvasFakes } from './fake-webgl';

vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 실제 앱을 만드는 시험 파일 — 공용 정리 도우미를 맨 위에서 부른다
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const LANGS = ['en', 'ja', 'zh-CN', 'de'] as const;
const APP = read('src/app/app.ts');
const LATE = read('src/app/doc-late.ts');
const CATALOGS = LANGS.map((l) => [l, JSON.parse(read(`site/locales/${l}.json`)) as Record<string, string>] as const);
const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG1 X40 Y0\nG0 Z5\nM30\n';
/** 가짜 화면(installCanvasFakes 800×600) */
const W = 800;
const H = 600;

/** [메뉴 글(앱이 쓰는 원문 — 사전 열쇠), dx, dy(화면 높이의 몇 배 — 모형이 오른쪽·위로 +)] — STEP 501차와 같은 값 */
const PAN_ITEMS: [string, number, number][] = [
  ['모형을 왼쪽으로', -0.2, 0],
  ['모형을 오른쪽으로', 0.2, 0],
  ['모형을 위로', 0, 0.2],
  ['모형을 아래로', 0, -0.2],
];
const dxdy = (label: string): [number, number] => {
  const it = PAN_ITEMS.find(([l]) => l === label)!;
  return [it[1], it[2]];
};

// ───────────────────────── 휴대폰 앱 ─────────────────────────
let restoreGl: (() => void) | null = null;
const scroll = (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
const size0 = { w: window.innerWidth, h: window.innerHeight };
let shared: { root: HTMLElement; v: Viewer3d } | null = null;

async function phoneApp(): Promise<{ root: HTMLElement; v: Viewer3d }> {
  if (shared) return shared;
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
  expect(await app.openBuffer('p510.nc', enc(PROGRAM))).toBe(true);
  shared = { root, v: app.viewer! };
  return shared;
}
const viewsBtn = (root: HTMLElement): HTMLButtonElement => root.querySelector<HTMLButtonElement>('.toolbar .tbtn[aria-label="표준 뷰"]')!;
const viewItems = (root: HTMLElement): HTMLButtonElement[] => [...viewsBtn(root).closest('.menu-wrap')!.querySelectorAll<HTMLButtonElement>('.menu button')];
/** 「표준 뷰」 메뉴를 열고 첫 글 조각이 text인 항목을 누른다 — 없으면 메뉴를 닫고 false */
function press(root: HTMLElement, text: string): boolean {
  viewsBtn(root).click();
  const b = viewItems(root).find((x) => x.firstElementChild?.textContent === text);
  if (!b) {
    viewsBtn(root).click();
    return false;
  }
  b.click();
  return true;
}
const near = (a: readonly number[], b: readonly number[], eps = 1e-9): boolean => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]!) <= eps * Math.max(1, Math.abs(b[i]!)));
/** 시험이 정한 카메라(지금 맞춘 대상점·거리·시야각 위에 방향·굴림·투영) */
function setCam(v: Viewer3d, yaw: number, pitch: number, roll: number, projection: CameraState['projection']): CameraState {
  const c0: CameraState = { ...v.getCamera(), yaw, pitch, roll, projection };
  v.setCamera(c0);
  return v.getCamera();
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  restoreGl = installCanvasFakes(W, H);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  // 휴대폰(폭 760 미만·손가락)과 움직임 줄이기(코어 animate 'auto' — 카메라를 날리지 않고 곧바로)
  const one = (c: string): boolean => /max-width|pointer: coarse|prefers-reduced-motion/.test(c);
  vi.stubGlobal('matchMedia', (q: string) => ({
    media: q,
    matches: q.split(',').some((part) => part.split(' and ').every(one)),
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
  Element.prototype.scrollIntoView = () => {};
});
afterAll(() => {
  restoreGl?.();
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: size0.w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: size0.h });
  (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = scroll;
  shared = null;
  document.body.innerHTML = '';
});

describe('510차 휴대폰 실제 앱 — 「표준 뷰」 메뉴의 끌지 않는 화면 이동 넷(WCAG 2.5.7 — STEP 501차 꼴)', () => {
  it('P1 차례: 보기 열 → 확대 → 축소 → 모형을 왼쪽으로·오른쪽으로·위로·아래로(모두 16), 새 넷은 menuitem·보이는 글 이름·키 없음', async () => {
    const { root } = await phoneApp();
    viewsBtn(root).click();
    const items = viewItems(root);
    const texts = items.map((b) => b.firstElementChild?.textContent ?? '');
    const bad: string[] = [];
    if (items.length !== 16) bad.push(`항목 수 ${items.length}(16이어야)`);
    if (JSON.stringify(texts.slice(-6)) !== JSON.stringify(['확대', '축소', ...PAN_ITEMS.map(([l]) => l)])) bad.push(`끝 여섯 ${JSON.stringify(texts.slice(-6))}`);
    for (const [label] of PAN_ITEMS) {
      const b = items.find((x) => x.firstElementChild?.textContent === label);
      if (!b) {
        bad.push(`「${label}」 없음`);
        continue;
      }
      if (b.getAttribute('role') !== 'menuitem' || b.hasAttribute('aria-label') || b.querySelector('kbd') || b.hidden || b.disabled || b.closest('[aria-hidden="true"]'))
        bad.push(`「${label}」 역할 ${b.getAttribute('role')}·aria-label ${b.getAttribute('aria-label')}·키 ${!!b.querySelector('kbd')}·숨김 ${b.hidden}·막힘 ${b.disabled}`);
    }
    viewsBtn(root).click();
    expect(bad, `메뉴 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  /** [이름, 메뉴 글, 투영, 방위각, 앙각, 굴림(라디안)] */
  const CASES: [string, string, CameraState['projection'], number, number, number][] = [
    ['원근 · 비스듬 · 왼쪽', '모형을 왼쪽으로', 'perspective', 0.7, 0.4, 0],
    ['원근 · 비스듬 · 오른쪽', '모형을 오른쪽으로', 'perspective', 0.7, 0.4, 0],
    ['원근 · 비스듬 · 위', '모형을 위로', 'perspective', -1.1, 0.9, 0],
    ['원근 · 비스듬 · 아래', '모형을 아래로', 'perspective', -1.1, 0.9, 0],
    ['평행 · 앞 · 오른쪽', '모형을 오른쪽으로', 'orthographic', 0, 0, 0],
    ['평행 · 비스듬 · 아래', '모형을 아래로', 'orthographic', 2, -0.3, 0],
    ['원근 · 굴림 0.5 · 왼쪽', '모형을 왼쪽으로', 'perspective', 0.3, 0.2, 0.5],
    ['평행 · 굴림 -0.8 · 위', '모형을 위로', 'orthographic', 2, 0.9, -0.8],
  ];

  it.each(CASES)('P2 %s — 「%s」 한 번 누름: 코어 끌기와 같은 대상점, 옛 대상점이 화면 높이의 1/5 그쪽으로, 방향·거리·굴림 그대로, 메뉴 닫힘', async (_n, label, projection, yaw, pitch, roll) => {
    const { root, v } = await phoneApp();
    const c0 = setCam(v, yaw, pitch, roll, projection);
    const [dx, dy] = dxdy(label);
    const sphere = { center: c0.target, radius: 50 };
    const bad: string[] = [];
    if (!press(root, label)) bad.push(`「${label}」 없음 — 끌기·두 손가락 이동 말고 화면을 옮길 한 번 누름 길이 없다(2.5.7)`);
    const c = v.getCamera();
    // ㉠ 끌기(코어 panCamera — 포인터가 오른쪽 dxPx·아래 dyPx)로 같은 양을 옮긴 대상점
    const drag = panCamera(c0, computeFrame(c0, W, H, sphere), dx * H, -dy * H).target;
    if (!near(c.target, drag)) bad.push(`대상점 ${JSON.stringify(c.target)}(끌기 ${JSON.stringify(drag)}여야)`);
    // ㉡ 옛 대상점이 새 화면에서 그쪽으로 화면 높이의 1/5
    const at = projectToScreen(computeFrame(c, W, H, sphere), c0.target);
    const want = [W / 2 + dx * H, H / 2 - dy * H];
    if (!at || Math.abs(at[0] - want[0]!) > 1e-6 || Math.abs(at[1] - want[1]!) > 1e-6) bad.push(`옛 대상점 화면 자리 ${at ? `${at[0]}, ${at[1]}` : '없음'}(${want.join(', ')}이어야)`);
    // ㉢ 보는 방향·거리·굴림·시야각·투영 그대로
    const keep = (x: CameraState): unknown[] => [x.distance, x.yaw, x.pitch, x.roll ?? 0, x.fovY, x.projection];
    if (JSON.stringify(keep(c)) !== JSON.stringify(keep(c0))) bad.push(`그대로여야 할 칸 ${JSON.stringify(keep(c))}(${JSON.stringify(keep(c0))}이어야)`);
    // ㉣ 누른 뒤 메뉴 닫힘
    if (viewsBtn(root).getAttribute('aria-expanded') !== 'false') bad.push('누른 뒤 메뉴가 열린 채');
    expect(bad, `화면 이동 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('P3 되돌림: 왼쪽 뒤 오른쪽·위 뒤 아래면 대상점이 처음 자리로', async () => {
    const { root, v } = await phoneApp();
    const c0 = setCam(v, 0.7, 0.4, 0, 'perspective');
    const pressed = ['모형을 왼쪽으로', '모형을 오른쪽으로', '모형을 위로', '모형을 아래로'].map((l) => press(root, l));
    const c = v.getCamera();
    expect([pressed, near(c.target, c0.target), c.distance]).toEqual([[true, true, true, true], true, c0.distance]);
  });
});

describe('510차 사전·소스 글', () => {
  it('P4 새 원문 넷이 네 사전에 있고 한글 없이 언어 안에서 서로 다른 값', () => {
    const bad: string[] = [];
    for (const [lang, cat] of CATALOGS) {
      const vals = PAN_ITEMS.map(([k]) => cat[k]);
      for (const [i, v] of vals.entries()) if (!v || /[가-힣]/.test(v)) bad.push(`${lang} ${PAN_ITEMS[i]![0]}: ${v ?? '없음'}`);
      if (new Set(vals).size !== vals.length) bad.push(`${lang}: 같은 값 ${vals.join(' · ')}`);
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('P5 앱 길(소스 글): 셈은 문서를 연 뒤 받는 조각(doc-late panView — 코어 cameraBasis), 첫 화면 app.ts의 camera 값 가져오기는 VIEW_LABELS 하나(셈을 끌어오면 gzip 약 5 KB), 메뉴 항목 넷이 panBy → docLate().panView', () => {
    expect([
      /^import \{ VIEW_LABELS \} from 'opencad-viewer3d\/camera';$/m.test(APP),
      (APP.match(/^import [^;]*from 'opencad-viewer3d\/[a-z]+';$/gm) ?? []).length,
      /^import \{ cameraBasis, fitCamera \} from 'opencad-viewer3d\/camera';$/m.test(LATE) && /^export function panView\(c: CameraState, dx: number, dy: number\): CameraState \{$/m.test(LATE),
      (APP.match(/docLate\(\)\.panView\(/g) ?? []).length,
      (APP.match(/this\.panBy\(/g) ?? []).length,
    ]).toEqual([true, 1, true, 1, 4]);
  });
});
