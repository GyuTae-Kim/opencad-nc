// @vitest-environment jsdom
/**
 * 304차: 한 손가락·한 번 누름으로 다 되는지 감사(WCAG 2.5.1 포인터 몸짓·2.5.4 움직임 작동) — 한 손만 쓰거나 손 떨림·보조 기구(스타일러스 하나·스위치·머리 마우스)를
 * 쓰는 사람은 두 손가락 벌리기·이동, 길 그리기, 기기 흔들기를 못 한다. 감사 표는 .runtime/r304/progress.md 표 1A와 같은 번호(G1 고침, G2 사용자 결정 거리, G3~G12 지킴·셈 밖).
 * 실제 앱(jsdom·가짜 WebGL 위 실제 코어 — 휴대폰: 폭 760 미만·손가락, 움직임 줄이기로 카메라를 곧바로)에서:
 * - (가)(라) G1 두 손가락 벌리기·오므리기가 바꾼 카메라 거리 비율을 휴대폰 도구 막대 「표준 뷰」 메뉴의 「확대」·「축소」(menuitem — 이름은 보이는 글) 한 번 누름이 같게 만든다.
 *   G2 두 손가락 이동의 한 손가락 길은 정해진 자리로만(「전체 보기」가 장면 가운데로) — 아무 자리 옮기기는 사용자 결정 거리. G3 한 손가락 끌기 돌리기(2.5.7 차수)는 메뉴 항목이
 *   그 보기 방향(코어 setView와 같은 카메라). G4 아래 시트는 쓸어 넘기기 없이 「패널」·「패널 닫기」 한 번 누름으로 열고 닫힌다.
 * - (바) 몸짓 자체는 그대로 — 고친 뒤에도 두 손가락 벌리기·오므리기가 같은 비율(코어 몫).
 * - (나)(다) 소스 글: 기기 움직임 듣기(devicemotion·deviceorientation) 0 — 앱 src·코어 src·site-kit·site·index.html, 앱 src에 쓸어 넘기기·여러 손가락 터치 듣기 0.
 * - (마) 새 원문 둘(「확대」·「축소」)이 네 사전에 한글 없이 있다.
 * - (B) 휴대폰 검사 browser-check(임계 경로 밖)에 앱 번들 꾸러미 취약점 알림 단계 하나(npm audit --omit=dev --audit-level=high — 알리기만, 판 바꿈 없음).
 * 어긴 것은 목록 전체를 메시지로 낸다. 기다림은 마감 시간 안 조건(ci-guard 13번), 맡은 조각은 미리 받는다(5번). 파일 끝: 가짜 GL·rAF·matchMedia·창 크기·scrollIntoView를
 * 되돌린다(18·19번 — 앱 시계는 tests/file-end-timers.ts·useSimTimers).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Viewer3d } from 'opencad-viewer3d';
import { VIEW_LABELS } from 'opencad-viewer3d/camera';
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
import { touchPointerEvent } from '../../src/app/aim';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 실제 앱을 만드는 시험 파일 — 깎기 탭은 켜지 않지만 공용 정리 도우미를 맨 위에서 부른다
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG1 X40 Y0\nG0 Z5\nM30\n';
/** 앱이 쓰는 원문(사전 열쇠 — 시험이 짓는 글 없음) */
const ZOOM_IN = '확대';
const ZOOM_OUT = '축소';

/** 폴더 아래 파일(안쪽 node_modules는 뺌) */
function walk(dir: string, re: RegExp): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) =>
    n === 'node_modules' ? [] : statSync(join(ROOT, dir, n)).isDirectory() ? walk(`${dir}/${n}`, re) : re.test(n) ? [`${dir}/${n}`] : [],
  );
}
/** 조건을 마감 시간까지 기다린다(ci-guard 13번) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const camKey = (v: Viewer3d): string => JSON.stringify(v.getCamera());
/** 카메라가 잇달아 세 번(20 ms 간격) 그대로일 때까지 — 문서를 연 뒤 앱이 미룬 맞춤(rAF)이 끝나게 */
async function calm(v: Viewer3d): Promise<void> {
  const end = performance.now() + 3000;
  let last = camKey(v);
  let same = 0;
  while (same < 3 && performance.now() < end) {
    await new Promise((r) => setTimeout(r, 20));
    const now = camKey(v);
    same = now === last ? same + 1 : 0;
    last = now;
  }
}
const near = (a: readonly number[], b: readonly number[], eps = 1e-6): boolean => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]!) <= eps * Math.max(1, Math.abs(b[i]!)));

/** 손가락 사건(코어 듣기 — 캔버스, 앱의 정밀 조준은 부모 잡기 단계에서 먼저 본다) */
function finger(v: Viewer3d, type: string, id: number, x: number, y: number): void {
  v.canvas.dispatchEvent(touchPointerEvent(type, id, x, y));
}
/** 두 손가락을 (400, 300) 둘레로 놓고 거리 from → to px(한 손가락씩 옮김) — 바뀐 카메라 거리 비율 */
function pinch(v: Viewer3d, from: number, to: number): number {
  const d0 = v.getCamera().distance;
  finger(v, 'pointerdown', 11, 400 - from / 2, 300);
  finger(v, 'pointerdown', 12, 400 + from / 2, 300);
  finger(v, 'pointermove', 11, 400 - to / 2, 300);
  finger(v, 'pointermove', 12, 400 + to / 2, 300);
  finger(v, 'pointerup', 11, 400 - to / 2, 300);
  finger(v, 'pointerup', 12, 400 + to / 2, 300);
  return v.getCamera().distance / d0;
}

// ───────────────────────── 휴대폰 앱 ─────────────────────────
let restoreGl: (() => void) | null = null;
const scroll = (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
const size0 = { w: window.innerWidth, h: window.innerHeight };
let shared: { app: NcViewerApp; root: HTMLElement; v: Viewer3d } | null = null;

async function phoneApp(): Promise<{ app: NcViewerApp; root: HTMLElement; v: Viewer3d }> {
  if (shared) return shared;
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
  expect(await app.openBuffer('g304.nc', enc(PROGRAM))).toBe(true);
  const v = app.viewer!;
  await calm(v);
  shared = { app, root, v };
  return shared;
}
const tool = (root: HTMLElement, name: string): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>(`.toolbar .tbtn[aria-label="${name}"]`);
/** 「표준 뷰」 메뉴에서 첫 글 조각이 text인 항목(보기 항목은 뒤에 키 kbd가 붙는다) */
const viewItem = (root: HTMLElement, text: string): HTMLButtonElement | undefined =>
  [...(tool(root, '표준 뷰')?.closest('.menu-wrap')?.querySelectorAll<HTMLButtonElement>('.menu button') ?? [])].find((b) => b.firstElementChild?.textContent === text);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  restoreGl = installCanvasFakes(800, 600);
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

describe('304차 (가)(라)(바) 휴대폰 실제 앱 — 몸짓 일마다 한 손가락·한 번 누름 길', () => {
  it('G1 두 손가락 벌리기·오므리기 ↔ 「표준 뷰」 메뉴 「확대」·「축소」 한 번 누름: 같은 카메라 거리 비율(방향 그대로), 메뉴 항목 역할·이름, 몸짓은 그대로', async () => {
    const { root, v } = await phoneApp();
    const bad: string[] = [];
    v.setView('top', false);
    v.fit(false);
    const c0 = v.getCamera();
    // (바) 몸짓(코어 몫 — 그대로): 벌리기 200 → 250 px, 오므리기 200 → 160 px
    const spread = pinch(v, 200, 250);
    v.setCamera(c0);
    const squeeze = pinch(v, 200, 160);
    v.setCamera(c0);
    if (!(Math.abs(spread - 0.8) < 1e-9 && Math.abs(squeeze - 1.25) < 1e-9)) bad.push(`G1(바) 두 손가락 몸짓 거리 비율 ${spread}·${squeeze}(0.8·1.25여야 — 코어 몫 그대로)`);
    // 한 손가락 길: 휴대폰 도구 막대(넓은 화면 전용 아님)의 「표준 뷰」 메뉴
    const views = tool(root, '표준 뷰');
    if (!views || views.disabled || views.closest('.wide-only')) bad.push(`G1 휴대폰 도구 막대의 「표준 뷰」 메뉴 단추 ${views ? `막힘 ${views.disabled}` : '없음'}`);
    for (const [text, want, gesture] of [
      [ZOOM_IN, spread, '벌리기'],
      [ZOOM_OUT, squeeze, '오므리기'],
    ] as const) {
      v.setCamera(c0);
      views?.click();
      const b = viewItem(root, text);
      if (!b) {
        bad.push(`G1 「표준 뷰」 메뉴에 「${text}」 없음 — 두 손가락 ${gesture} 말고 ${text}할 한 손가락 길이 없다(2.5.1)`);
        views?.click();
        continue;
      }
      // (라) 화면 낭독기·스위치: 메뉴 항목 역할·이름(보이는 글 — aria-label 없음)·보임
      if (b.getAttribute('role') !== 'menuitem' || b.hasAttribute('aria-label') || b.hidden || b.disabled || b.closest('[aria-hidden="true"]'))
        bad.push(`G1(라) 「${text}」 역할 ${b.getAttribute('role')}·aria-label ${b.getAttribute('aria-label')}·숨김 ${b.hidden}·막힘 ${b.disabled}`);
      b.click();
      const c = v.getCamera();
      const got = c.distance / c0.distance;
      if (!(Math.abs(got - want) < 1e-9)) bad.push(`G1 「${text}」 한 번 누름 거리 비율 ${got}(두 손가락 ${gesture} ${want}과 같아야)`);
      if (c.yaw !== c0.yaw || c.pitch !== c0.pitch) bad.push(`G1 「${text}」가 보기 방향을 바꿈(${c.yaw}·${c.pitch})`);
      if (views?.getAttribute('aria-expanded') !== 'false') bad.push(`G1 「${text}」를 누른 뒤 메뉴가 열린 채`);
    }
    // 확대 뒤 축소는 원래 거리로(한 번씩 되돌림)
    v.setCamera(c0);
    for (const text of [ZOOM_IN, ZOOM_OUT]) {
      views?.click();
      const b = viewItem(root, text);
      if (b) b.click();
      else views?.click();
    }
    if (viewItem(root, ZOOM_IN) && Math.abs(v.getCamera().distance / c0.distance - 1) > 1e-9) bad.push(`G1 확대 → 축소 뒤 거리 비율 ${v.getCamera().distance / c0.distance}(1이어야)`);
    v.setCamera(c0);
    expect(bad, `한 손가락 길 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('G2 두 손가락 이동 — 한 손가락 길은 정해진 자리로만: 「전체 보기」 한 번 누름이 장면 가운데(아무 자리 옮기기는 사용자 결정 거리 — 표 1A)', async () => {
    const { root, v } = await phoneApp();
    const bad: string[] = [];
    v.setView('top', false);
    v.fit(false);
    const c0 = v.getCamera();
    // 두 손가락을 함께 오른쪽으로 60 px(한 손가락씩) — 코어가 대상점을 옮긴다
    finger(v, 'pointerdown', 21, 370, 300);
    finger(v, 'pointerdown', 22, 430, 300);
    finger(v, 'pointermove', 21, 430, 300);
    finger(v, 'pointermove', 22, 490, 300);
    finger(v, 'pointerup', 21, 430, 300);
    finger(v, 'pointerup', 22, 490, 300);
    if (near(v.getCamera().target, c0.target)) bad.push('G2 두 손가락 이동이 대상점을 옮기지 않음(시험 꼴)');
    tool(root, '전체 보기')?.click();
    if (!(await until(() => near(v.getCamera().target, c0.target) && Math.abs(v.getCamera().distance / c0.distance - 1) < 1e-6, 2000)))
      bad.push(`G2 「전체 보기」 뒤 대상점 ${JSON.stringify(v.getCamera().target)}·거리 ${v.getCamera().distance}(맞춘 자리 ${JSON.stringify(c0.target)}·${c0.distance}여야)`);
    v.setCamera(c0);
    expect(bad, `한 손가락 길 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('G3 한 손가락 끌기 돌리기(2.5.7 차수) — 「표준 뷰」 메뉴 항목 한 번 누름이 그 보기 방향(코어 setView와 같은 카메라)', async () => {
    const { root, v } = await phoneApp();
    const bad: string[] = [];
    for (const [name, label] of [
      ['front', VIEW_LABELS.front],
      ['seIso', VIEW_LABELS.seIso],
    ] as const) {
      v.setView('top', false);
      const top = v.getCamera();
      tool(root, '표준 뷰')?.click();
      const b = viewItem(root, label);
      if (!b) {
        bad.push(`G3 「표준 뷰」 메뉴에 「${label}」 없음`);
        continue;
      }
      b.click();
      expect(await until(() => camKey(v) !== JSON.stringify(top), 2000)).toBe(true);
      await calm(v);
      const got = v.getCamera();
      v.setView(name, false);
      const want = v.getCamera();
      if (Math.abs(got.yaw - want.yaw) > 1e-9 || Math.abs(got.pitch - want.pitch) > 1e-9) bad.push(`G3 「${label}」 방향 ${got.yaw}·${got.pitch}(코어 setView ${want.yaw}·${want.pitch})`);
    }
    expect(bad, `한 손가락 길 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('G4 휴대폰 아래 시트 — 쓸어 넘기기 없이 「패널」·「패널 닫기」 한 번 누름으로 열고 닫힌다', async () => {
    const { root } = await phoneApp();
    const bad: string[] = [];
    const panel = root.querySelector<HTMLElement>('.panel')!;
    const close = (): HTMLButtonElement | null => panel.querySelector<HTMLButtonElement>('button[aria-label="패널 닫기"]');
    if (!panel.hidden) close()?.click();
    if (!panel.hidden) bad.push('G4 처음 시트를 닫지 못함');
    tool(root, '패널')?.click();
    if (panel.hidden) bad.push('G4 「패널」 한 번 누름으로 시트가 열리지 않음');
    const x = close();
    if (!x || x.hidden || x.disabled) bad.push('G4 열린 시트에 「패널 닫기」 단추 없음');
    x?.click();
    if (!panel.hidden) bad.push('G4 「패널 닫기」 한 번 누름으로 시트가 닫히지 않음');
    expect(bad, `한 손가락 길 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

describe('304차 (나)(다)(마) 소스 글', () => {
  it('(다) 기기 움직임 듣기 0(앱 src·코어 src·site-kit·site·index.html), (나) 앱 src에 쓸어 넘기기·여러 손가락 터치 듣기 0 — 두 손가락은 코어 몫(앱은 포인터 사건만)', () => {
    const DEVICE = /devicemotion|deviceorientation|DeviceMotionEvent|DeviceOrientationEvent/i;
    const SWIPE = /['"](?:touchstart|touchmove|touchend|touchcancel|gesturestart|gesturechange|gestureend)['"]|\.touches\b|targetTouches|changedTouches|swipe/i;
    const app = walk('src', /\.ts$/);
    const files = [...app, ...walk('node_modules/opencad-viewer3d/src', /\.ts$/), ...walk('node_modules/opencad-site-kit', /\.(?:m?js|m?ts)$/), ...walk('site', /\.mjs$/), 'index.html'];
    const bad: string[] = [];
    for (const f of files)
      read(f)
        .split('\n')
        .forEach((line, i) => {
          if (DEVICE.test(line)) bad.push(`(다) ${f}:${i + 1} ${line.trim()}`);
        });
    for (const f of app)
      read(f)
        .split('\n')
        .forEach((line, i) => {
          if (SWIPE.test(line)) bad.push(`(나) ${f}:${i + 1} ${line.trim()}`);
        });
    // 훑은 파일이 실제로 있는지(경로가 바뀌어 빈 목록으로 통과하지 않게)
    expect([app.length > 30, files.length - app.length > 30]).toEqual([true, true]);
    expect(bad, `기기 움직임·쓸어 넘기기 자리 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(마) 새 원문 둘(「확대」·「축소」)이 네 사전에 한글 없이', () => {
    const bad: string[] = [];
    for (const lang of ['en', 'ja', 'zh-CN', 'de']) {
      const dict = JSON.parse(read(`site/locales/${lang}.json`)) as Record<string, string>;
      for (const key of [ZOOM_IN, ZOOM_OUT]) {
        const value = dict[key];
        if (typeof value !== 'string' || !value.trim() || /[가-힣]/.test(value)) bad.push(`${lang} 「${key}」 → ${String(value)}`);
      }
    }
    expect(bad, `사전 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

// ───────────────────────── (B) 워크플로 ─────────────────────────
/** 워크플로의 jobs: 아래 작업마다 글(주석 줄 뺌 — inp288 꼴) */
function jobsOf(y: string): Record<string, string> {
  const body = y.slice(y.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '');
  const ms = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  const out: Record<string, string> = {};
  ms.forEach((m, k) => (out[m[1]!] = body.slice(m.index!, ms[k + 1]?.index ?? body.length)));
  return out;
}
const stepsOf = (job: string): string[] => job.split(/\n(?=\s*- (?:name|uses):)/).slice(1);

describe('304차 (B) 앱 번들 꾸러미 취약점 알림 — 워크플로 소스 글', () => {
  it('휴대폰 검사 browser-check(임계 경로 밖)에 npm audit --omit=dev --audit-level=high 단계 하나 — 걸리면 경고·작업 요약 한 줄, PR 검사를 실패로 만들지 않음, 판 바꿈 0, main 배포 보기 뒤·도구 기다림 앞', () => {
    const bad: string[] = [];
    const mv = jobsOf(read('.github/workflows/mobile-validation.yml'));
    const steps = stepsOf(mv['browser-check'] ?? '');
    const audit = steps.filter((s) => /npm audit/.test(s));
    if (audit.length !== 1) bad.push(`browser-check의 꾸러미 취약점 단계 ${audit.length}개(하나여야)`);
    const s = audit[0] ?? '';
    for (const need of ['- name: Note known vulnerabilities in app dependencies', 'continue-on-error: true', 'npm audit --omit=dev --audit-level=high', '::warning', '"$GITHUB_STEP_SUMMARY"'])
      if (!s.includes(need)) bad.push(`그 단계에 「${need}」 없음`);
    // 알리기만: 판 바꿈(audit fix·install·update)·끝내기·실패 때 단계·시간 제한·다른 동작(uses) 0
    if (/\bfix\b|npm (?:install|i|ci|update)\b|\bexit 1\b|if: failure\(\)|timeout-minutes|uses:/.test(s.replace(/^\s*-\s+name:.*$/m, ''))) bad.push(`그 단계에 알리기 밖 일: ${s.trim().split('\n')[0]}`);
    const at = steps.indexOf(s);
    const note = steps.findIndex((x) => /- name: Note a failed main deploy/.test(x));
    const wait = steps.findIndex((x) => /- name: Wait for browser check tools/.test(x));
    if (!(at >= 0 && note >= 0 && at === note + 1 && wait === at + 1)) bad.push(`단계 자리 ${at} · main 배포 보기 ${note} · 도구 기다림 ${wait}(그 사이여야)`);
    // 임계 경로 작업(validate-mobile)·CI·배포 워크플로에는 없다(PR에 한 번)
    if (/npm audit/.test(mv['validate-mobile'] ?? '')) bad.push('validate-mobile에 꾸러미 취약점 단계(임계 경로)');
    for (const f of ['ci.yml', 'deploy.yml']) if (/npm audit/.test(read(`.github/workflows/${f}`))) bad.push(`${f}에 꾸러미 취약점 단계`);
    expect(bad, `꾸러미 취약점 알림 어김 ${bad.length}`).toEqual([]);
  });
});
