// @vitest-environment jsdom
/**
 * 305차: 맥락 바뀜 없이 감사(WCAG 3.2.1 초점·3.2.2 입력) — 키보드·화면 낭독기·스위치 사용자는 칸을 차례로 지나가며(Tab·화살표) 무엇이 있는지 본다.
 * 초점이 닿기만 해도·값을 하나 고르기만 해도 문서가 열리거나 탭·쪽·카메라·초점이 확 바뀌면 길을 잃는다. 감사 표는 .runtime/r305/progress.md 표 1A와 같은 번호(C1~C30).
 * 실제 앱(jsdom·가짜 WebGL 위 실제 코어 — 움직임 줄이기로 카메라를 곧바로)에서:
 * - (가)(라) 고르는 칸마다 초점(focus·focusin)과 화살표(↑↓ — 탭은 ←→)만으로 문서·패널 탭·카메라·쪽 주소·새 창·다시 읽기가 일어나지 않고 초점은 그 칸에 있다
 *   (C1 최근 문서 줄·C11 메뉴 단추와 항목·C13 탭·C3~C8·C19~C28 패널 칸). jsdom의 고르기 상자는 화살표로 값을 바꾸지 않으므로 「닫힌 상자의 ↑↓ = 바꿈」(브라우저에 따라)은
 *   아래 (나)의 change로 본다.
 * - (나) 값을 고르면(change): 같은 자리 표시만 바뀌는 칸은 초점이 그 칸(다시 그렸으면 같은 열쇠 칸)에 남고, 다시 읽는 칸(덮개가 초점을 「취소」로 옮김 — 182차,
 *   단위·선반·주 프로그램은 카메라 다시 맞춤)은 칸 이름이나 설명에 미리 알림(「다시 읽음」·「바꾸면 파일을 다시 읽습니다…」 — 있는 원문)이 있어야 한다(G13).
 *   고친 것: C22~C27(정보 탭 G-code 형식·기본 단위·선반 G 코드 체계·주 프로그램 고르기, 기계·읽기 설정 상자 셋, 선반 공구 방향 — 설명에 묶음 풀이 줄).
 * - (바) 누름(click — Enter·Space의 브라우저 동작)은 그대로: 최근 문서 줄·패널 탭·「표준 뷰」 항목·다시 읽는 고르기가 지금처럼 일한다.
 * - (마) 예고 원문이 네 사전에 한글 없이. 소스 글: 앱 src의 초점 듣기(focus·focusin)는 표 C12·C14·C18 셋뿐.
 * 어긴 것은 목록 전체를 메시지로 낸다. 기다림은 마감 시간 안 조건(ci-guard 13번), 맡은 조각은 미리 받는다(5번). 파일 끝: 가짜 GL·rAF·matchMedia·scrollIntoView·window.open을
 * 되돌린다(18·19번 — 앱 시계는 tests/file-end-timers.ts·useSimTimers).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Viewer3d } from 'opencad-viewer3d';
import { VIEW_LABELS } from 'opencad-viewer3d/camera';
import { installCanvasFakes } from './fake-webgl';

const seen = vi.hoisted(() => ({ opens: 0 }));
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      seen.opens++;
      return parseForView(
        name,
        new Uint8Array(data),
        (opts ?? {}) as object,
        () => {},
        extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })),
      );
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

// 262차(CI): 실제 앱을 만드는 시험 파일 — 깎기 탭을 그리므로 공용 정리 도우미를 맨 위에서 부른다
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
/** 밀링 반경 보정 구간 둘(보기 선택 「보정 경로 보기」가 생긴다 — lathe-tools 시험과 같은 글) */
const MILL = `G21 G90 G17\n(T1 D=10.)\nT1 M6\nG0 X-20 Y-20 Z5\nG1 Z-2 F100\nG41 D1 X0 Y0 F500\nY50\nG40 X-20 Y70\nG42 D1 X0 Y100\nX50\nG40 X70 Y120\nM30\n`;
/** Fanuc 선반(선반 G 코드 체계·선반 공구 표가 생긴다 — lathe-tools 시험과 같은 글) */
const LATHE = `O1000\nG18 G21 G40 G99\nT0101\nG0 X80. Z5.\nG42 G1 X40. Z2. F0.2\nG1 Z-20.\nX60.\nG40 G0 X80.\nM30\n`;
const MAIN = `%\nO1000 (MAIN)\nG21 G17 G90 G54\nT1 M6\nG0 X0 Y0 Z5\nM98 P1001\nG0 X100 Y0\nM30\n%\n`;
const SUB = `%\nO1001 (SUB)\nG1 Z-1 F100\nG1 X20 Y10\nG0 Z5\nM99\n%\n`;
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG1 X40 Y0\nG0 Z5\nM30\n';
/** 앱이 쓰는 미리 알림 원문(사전 열쇠 — 시험이 짓는 글 없음) */
const NOTES = ['다시 읽음', '바꾸면 파일을 다시 읽습니다.', '바꾸면 파일을 다시 읽습니다. 이 브라우저에 기억합니다.'];
const ADVISED = /다시 읽/;

/** 조건을 마감 시간까지 기다린다(ci-guard 13번) */
async function until(ok: () => boolean, ms = 4000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const camKey = (v: Viewer3d | null | undefined): string => (v ? JSON.stringify(v.getCamera()) : '');
/** 카메라가 잇달아 세 번(20 ms 간격) 그대로일 때까지 */
async function calm(v: Viewer3d | null | undefined): Promise<void> {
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

// ───────────────────────── 앱 ─────────────────────────
let restoreGl: (() => void) | null = null;
const scroll = (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
const winOpen = vi.fn(() => null);
let shared: { app: NcViewerApp; root: HTMLElement } | null = null;

/** 문서·탭·카메라·쪽 주소·새 창·다시 읽기 수 — 큰 맥락 바뀜을 보는 꼴 */
function state(app: NcViewerApp): Record<string, unknown> {
  return { doc: app.doc, name: app.doc?.name ?? '', tab: app.doc?.panelTab ?? '', cam: camKey(app.viewer), href: location.href, windows: winOpen.mock.calls.length, opens: seen.opens };
}
function changed(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  return Object.keys(a).filter((k) => a[k] !== b[k]);
}
const shown = (el: Element): boolean => !el.closest('[hidden], [inert], .coarse-only') && !(el as HTMLInputElement).disabled;
/** 접근 이름 어림(aria-label → 감싼 label 글 — 보이는 「다시 읽음」 풀이까지) */
const named = (el: Element): string => el.getAttribute('aria-label') ?? (el.closest('label')?.textContent ?? '');
/** 칸 열쇠 이름(aria-label → 감싼 label의 이름 글 칸 — 셈 칩·풀이는 뺌) */
const keyName = (el: Element): string => el.getAttribute('aria-label') ?? (el.closest('label')?.querySelector('.name, .k')?.textContent ?? '');
/** 칸 설명(aria-describedby가 가리킨 칸 글 → 칸 자신의 title) */
const described = (el: Element): string => {
  const ids = el.getAttribute('aria-describedby');
  return ids ? ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : (el.getAttribute('title') ?? '');
};
/** 같은 칸 열쇠(다시 그린 뒤 찾기 — 재생 띠·패널의 「재생 속도」는 자리로 가른다) */
const keyOf = (el: Element): string => `${el.closest('.panel') ? 'panel' : el.closest('.play-strip') ? 'strip' : 'bar'}:${el.tagName}:${keyName(el).trim()}`;
const CHOICES = '.panel select, .panel input[type="checkbox"], .play-strip select';
const choices = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(CHOICES)].filter(shown);
const byKey = (root: HTMLElement, k: string): HTMLElement | undefined => choices(root).find((el) => keyOf(el) === k);
const busyShown = (root: HTMLElement): boolean => !root.querySelector<HTMLElement>('.busy')!.hidden;

async function app305(): Promise<{ app: NcViewerApp; root: HTMLElement }> {
  if (shared) return shared;
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const store = new RecentStore(memoryBackend());
  expect(await store.add('r305.nc', enc(PROGRAM))).toBe(true);
  const app = new NcViewerApp(root, { recent: store });
  shared = { app, root };
  return shared;
}
async function openPanelInfo(app: NcViewerApp, root: HTMLElement, name: string, text: string, opts: Parameters<NcViewerApp['openBuffer']>[2] = {}): Promise<void> {
  expect(await app.openBuffer(name, enc(text), opts)).toBe(true);
  await calm(app.viewer);
  window.opencadApp!.togglePanel(true);
  window.opencadApp!.setPanelTab('info');
  expect(await until(() => !!root.querySelector('.panel select[aria-label="G-code 형식"]'))).toBe(true);
}

/**
 * (가)(라) 초점·화살표만: 칸마다 focus → ↑↓(탭은 ←→)을 보내 큰 맥락 바뀜이 없고 초점이 그 칸에 있는지(탭은 탭 줄 안에서 옮김이 그 일 — 탭 바뀜만 본다)
 */
async function sweepFocus(app: NcViewerApp, list: HTMLElement[], bad: string[], where: string): Promise<number> {
  let n = 0;
  for (const el of list) {
    if (!el.isConnected || !shown(el)) continue;
    n++;
    const k = keyOf(el);
    const s0 = state(app);
    el.focus();
    await Promise.resolve();
    const s1 = state(app);
    if (changed(s0, s1).length || document.activeElement !== el) bad.push(`${where} (가) 「${k}」에 초점만으로 ${[...changed(s0, s1), ...(document.activeElement !== el ? ['초점'] : [])].join('·')} 바뀜`);
    const tab = el.getAttribute('role') === 'tab';
    for (const key of tab ? ['ArrowRight', 'ArrowLeft'] : ['ArrowDown', 'ArrowUp']) {
      (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 0));
    }
    const s2 = state(app);
    const lost = !tab && document.activeElement !== el;
    if (changed(s0, s2).length || lost) bad.push(`${where} (라) 「${k}」에서 화살표만으로 ${[...changed(s0, s2), ...(lost ? ['초점'] : [])].join('·')} 바뀜`);
  }
  return n;
}

/**
 * (나) 값 고르기: 칸마다 다른 값(고르기 상자는 다음 옵션, 상자는 뒤집기) + change → 곧바로 초점·덮개, 기다린 뒤 문서·탭·쪽·새 창과 초점.
 * 다시 읽은 칸(덮개·초점 옮김)은 이름·설명에 미리 알림이 있어야 한다. 끝나면 원래 값으로 되돌린다
 */
async function sweepChange(app: NcViewerApp, root: HTMLElement, bad: string[], where: string, only?: RegExp): Promise<{ n: number; big: string[] }> {
  const big: string[] = [];
  const keys = [...new Set(choices(root).map(keyOf))].filter((k) => !only || only.test(k));
  let n = 0;
  for (const k of keys) {
    // 「소재 깎기」는 깎기 계산(워커)을 켠다 — 보기 옵션(C6)이라 이 셈 밖
    if (/소재 깎기/.test(k)) continue;
    for (const back of [false, true]) {
      const el = byKey(root, k);
      if (!el) {
        bad.push(`${where} 「${k}」를 ${back ? '되돌릴' : '고를'} 때 찾지 못함`);
        break;
      }
      if (!back) n++;
      el.focus();
      const s0 = state(app);
      const advised = ADVISED.test(named(el)) || ADVISED.test(described(el));
      if (el instanceof HTMLSelectElement) el.selectedIndex = (el.selectedIndex + (back ? el.options.length - 1 : 1)) % el.options.length;
      else (el as HTMLInputElement).checked = !(el as HTMLInputElement).checked;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      // 초점이 그 칸도, 그 칸을 다시 그린 같은 열쇠 칸(121·137차)도 아니면 옮겨 간 것
      const at = document.activeElement as HTMLElement | null;
      const moved = !at || (at !== el && !(choices(root).includes(at) && keyOf(at) === k));
      const busy = busyShown(root);
      if (!(await until(() => !busyShown(root)))) bad.push(`${where} 「${k}」 덮개가 걷히지 않음`);
      await new Promise((r) => setTimeout(r, 0));
      const s1 = state(app);
      const again = byKey(root, k);
      const reread = (s1.opens as number) > (s0.opens as number);
      if (back) continue;
      // 문서 바꿈·탭·쪽·새 창은 어느 칸이든 없어야(다시 읽기는 같은 문서를 고쳐 쓴다)
      const hard = changed(s0, s1).filter((x) => /^(doc|tab|href|windows)$/.test(x));
      if (hard.length) bad.push(`${where} (나) 「${k}」를 고르자 ${hard.join('·')} 바뀜`);
      if (moved || busy || reread) {
        big.push(k);
        if (!advised) bad.push(`${where} (나) 「${k}」를 고르면 다시 읽음(초점 → 「취소」${s1.cam !== s0.cam ? '·카메라 다시 맞춤' : ''}) — 칸 이름·설명에 미리 알림 없음(이름 「${named(el).trim()}」·설명 「${described(el).trim()}」)`);
        if (document.activeElement !== again) bad.push(`${where} (나) 「${k}」 다시 읽은 뒤 초점이 그 칸에 돌아오지 않음(${(document.activeElement as HTMLElement | null)?.outerHTML.slice(0, 80)})`);
      } else {
        if (document.activeElement !== again) bad.push(`${where} (나) 「${k}」를 고르자 초점이 그 칸을 떠남`);
        if (s1.cam !== s0.cam) bad.push(`${where} (나) 「${k}」를 고르자 카메라가 움직임`);
      }
    }
  }
  return { n, big };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/doc-late');
  await import('../../src/app/sim');
  restoreGl = installCanvasFakes(800, 600);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  // 넓은 화면·마우스, 움직임 줄이기(코어 animate 'auto' — 카메라를 날리지 않고 곧바로)
  vi.stubGlobal('matchMedia', (q: string) => ({
    media: q,
    matches: /prefers-reduced-motion/.test(q),
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
  vi.stubGlobal('open', winOpen);
  Element.prototype.scrollIntoView = () => {};
});
afterAll(() => {
  restoreGl?.();
  vi.unstubAllGlobals();
  (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = scroll;
  shared = null;
  document.body.innerHTML = '';
});

describe('305차 (가)~(라)(바) 실제 앱 — 초점·화살표·값 고르기만으로 큰 맥락 바뀜이 없고, 다시 읽는 칸은 미리 알림', () => {
  it('C1 최근 문서 줄·시작 화면 열기 칸: 초점·화살표로는 열리지 않고(문서 없음 그대로), 누름(click)으로 연다', async () => {
    const { app, root } = await app305();
    const bad: string[] = [];
    expect(await until(() => root.querySelectorAll('.recent-list .recent-open').length === 1)).toBe(true);
    const rows = [...root.querySelectorAll<HTMLElement>('.recent-list button, .start .dropzone')];
    const n = await sweepFocus(app, rows, bad, '시작 화면');
    if (app.doc) bad.push('시작 화면 초점·화살표만으로 문서가 열림');
    // (바) 누름은 그대로 — 최근 문서 줄을 누르면 연다
    root.querySelector<HTMLButtonElement>('.recent-list .recent-open')!.click();
    if (!(await until(() => app.doc?.name === 'r305.nc'))) bad.push('(바) 최근 문서 줄을 눌러도 열리지 않음');
    expect([n, bad], `시작 화면 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([3, []]);
  }, 20_000);

  it('C3~C5·C11·C13·C19~C26 밀링 문서: 도구 막대 메뉴·탭·정보 탭 칸 초점·화살표, 메뉴 항목 화살표, 값 고르기(다시 읽는 칸 미리 알림)', async () => {
    const { app, root } = await app305();
    const bad: string[] = [];
    await openPanelInfo(app, root, 'm305.nc', MILL);
    // (가)(라) 초점·화살표 — 도구 막대·제목 막대 메뉴 단추, 패널 탭, 정보 탭·재생 칸(고르기·상자·숫자 칸·막대)
    const list = [...root.querySelectorAll<HTMLElement>('.toolbar [aria-haspopup], .title-actions [aria-haspopup], .panel [role="tab"], .panel select, .panel input, .play-strip select, .play-strip input')];
    const n = await sweepFocus(app, list, bad, '밀링');
    // (라) 메뉴 항목: 열고 ↓로 모든 항목을 지나가도 항목 일(보기 방향·투영·그리기·격자·테마·단축키 설정)이 일어나지 않고 메뉴는 열린 채
    let items = 0;
    for (const btn of root.querySelectorAll<HTMLButtonElement>('.menu-wrap > button[aria-haspopup="menu"]')) {
      if (!shown(btn)) continue;
      const look = (): string => JSON.stringify([state(app), document.documentElement.dataset.theme, [...root.querySelectorAll('[role^="menuitem"][aria-checked]')].map((b) => b.getAttribute('aria-checked'))]);
      const s0 = look();
      btn.click();
      const list2 = btn.closest('.menu-wrap')!.querySelector<HTMLElement>('[role="menu"]')!;
      const count = [...list2.querySelectorAll('button')].filter((b) => !b.hidden).length;
      items += count;
      for (let i = 0; i < count + 1; i++) (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 0));
      if (look() !== s0) bad.push(`(라) 「${named(btn)}」 메뉴 항목을 ↓로 지나가기만 해도 항목 일이 일어남`);
      if (list2.hidden || !list2.contains(document.activeElement)) bad.push(`(라) 「${named(btn)}」 메뉴가 ↓로 닫히거나 초점이 메뉴를 떠남`);
      btn.click();
    }
    // (나) 정보 탭·재생 띠 고르기·상자
    const ch = await sweepChange(app, root, bad, '밀링');
    // (바) 누름은 그대로: 패널 탭 누름 = 탭 바뀜, 「표준 뷰」 항목 누름 = 보기 방향, 다시 읽는 고르기는 여전히 다시 읽음
    root.querySelector<HTMLButtonElement>('.panel [role="tab"][data-tab="tools"]')?.click();
    if (app.doc?.panelTab !== 'tools') bad.push(`(바) 「공구」 탭을 눌러도 탭이 그대로(${app.doc?.panelTab})`);
    window.opencadApp!.setPanelTab('info');
    const cam = camKey(app.viewer);
    root.querySelector<HTMLButtonElement>('.toolbar [aria-label="표준 뷰"]')!.click();
    [...root.querySelectorAll<HTMLButtonElement>('.toolbar .menu button')].find((b) => b.firstElementChild?.textContent === VIEW_LABELS.front)?.click();
    if (!(await until(() => camKey(app.viewer) !== cam, 2000))) bad.push('(바) 「표준 뷰」 「앞」 항목을 눌러도 보기가 그대로');
    for (const want of ['panel:SELECT:G-code 형식', 'panel:SELECT:기본 단위', 'panel:INPUT:보정 경로 보기', 'panel:INPUT:H·D 번호 확인'])
      if (!ch.big.includes(want)) bad.push(`(바) 「${want}」를 골라도 다시 읽지 않음(고른 칸 ${ch.n} · 다시 읽은 칸 ${ch.big.join(', ')})`);
    expect([n > 25, items > 20, ch.n > 10], `훑은 칸 ${n} · 메뉴 항목 ${items} · 고른 칸 ${ch.n}`).toEqual([true, true, true]);
    expect(bad, `맥락 바뀜 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  }, 30_000);

  it('C25 작업 파일 「주 프로그램」·C24 선반 G 코드 체계·C27 선반 공구 방향: 고르면 다시 읽는 칸은 미리 알림, 초점·화살표만으로는 그대로', async () => {
    const { app, root } = await app305();
    const bad: string[] = [];
    // job.test와 같은 꼴(jsdom 22 Blob에는 arrayBuffer가 없다)
    const file = (name: string, text: string): File => {
      const bytes = new TextEncoder().encode(text);
      return { name, size: bytes.length, slice: () => ({ arrayBuffer: async () => bytes.slice().buffer }), arrayBuffer: async () => bytes.slice().buffer } as unknown as File;
    };
    expect(await app.openFiles([file('main.nc', MAIN), file('O1001.nc', SUB)])).toBe(true);
    await calm(app.viewer);
    window.opencadApp!.setPanelTab('info');
    expect(await until(() => !!root.querySelector('.panel select[aria-label="주 프로그램"]'))).toBe(true);
    await sweepFocus(app, [root.querySelector<HTMLElement>('.panel select[aria-label="주 프로그램"]')!], bad, '작업');
    const job = await sweepChange(app, root, bad, '작업', /주 프로그램/);
    // 선반 공구 표·선반 G 코드 체계는 선반 모드·보정 경로로 읽은 문서에 생긴다(lathe-tools 시험과 같은 열기 옵션)
    await openPanelInfo(app, root, 'l305.nc', LATHE, { lathe: true, comp: true });
    const lathe = [...root.querySelectorAll<HTMLElement>('.panel select')].filter((s) => /선반 G 코드 체계|공구 방향/.test(named(s)));
    await sweepFocus(app, lathe, bad, '선반');
    const lt = await sweepChange(app, root, bad, '선반', /선반 G 코드 체계|공구 방향/);
    expect([job.big, lt.big], '다시 읽은 칸').toEqual([['panel:SELECT:주 프로그램'], ['panel:SELECT:선반 G 코드 체계', 'panel:SELECT:T1 공구 방향']]);
    expect(bad, `맥락 바뀜 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  }, 30_000);

  it('C5·C7 깎기 탭(보기 설정·공구 고르기): 고르면 같은 자리 그림만 — 초점은 같은 칸, 탭·문서·카메라 그대로', async () => {
    const { app, root } = await app305();
    const bad: string[] = [];
    expect(await app.openBuffer('s305.nc', enc(MILL))).toBe(true);
    await calm(app.viewer);
    window.opencadApp!.setPanelTab('sim');
    expect(await until(() => !!root.querySelector('.panel select[aria-label="색"]'))).toBe(true);
    const list = [...root.querySelectorAll<HTMLElement>('.panel select, .panel input')];
    await sweepFocus(app, list, bad, '깎기');
    const ch = await sweepChange(app, root, bad, '깎기');
    expect([ch.n >= 3, ch.big], `고른 칸 ${ch.n}`).toEqual([true, []]);
    expect(bad, `맥락 바뀜 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  }, 30_000);
});

// ───────────────────────── 소스 글·사전 ─────────────────────────
/** 폴더 아래 .ts 파일 */
function walk(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? walk(`${dir}/${n}`) : /\.ts$/.test(n) ? [`${dir}/${n}`] : []));
}
/** 표 1A의 초점 듣기(초점이 닿기만 해도 하는 일 — 모두 작은 것): [파일, 줄 조각, 표 번호·판정] */
const FOCUS_SITES: readonly (readonly [string, string, string])[] = [
  ['src/app/app.ts', "for (const type of ['pointerdown', 'focusin'] as const)", 'C12 지킴 — 연 메뉴·단면 상자를 초점이 떠나면 닫음(APG)'],
  ['src/app/dom.ts', "document.addEventListener('focusin', unhide)", 'C18 지킴 — 알림 상자 자리만 비킴'],
  ['src/app/panel-late.ts', "grip.addEventListener('focus', sync)", 'C14 지킴 — 분리자 aria 값만'],
];

describe('305차 소스 글·(마) 사전', () => {
  it('앱 src의 초점 듣기(focus·focusin)는 표 1A의 셋뿐 — 새 초점 듣기는 표에 판정을 더해야 통과', () => {
    const files = walk('src');
    const found: string[] = [];
    for (const f of files)
      read(f)
        .split('\n')
        .forEach((line) => {
          if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) return;
          if (/['"](?:focus|focusin)['"]/.test(line)) found.push(`${f}: ${line.trim()}`);
        });
    expect(files.length).toBeGreaterThan(30);
    const stray = found.filter((s) => !FOCUS_SITES.some(([f, snip]) => s.startsWith(`${f}: `) && s.includes(snip)));
    const missing = FOCUS_SITES.filter(([f, snip]) => !found.some((s) => s.startsWith(`${f}: `) && s.includes(snip)));
    expect([stray, missing.map(([f, s]) => `${f}: ${s}`)], `초점 듣기 표 밖 ${stray.length} · 표에 있는데 없음 ${missing.length}`).toEqual([[], []]);
  });

  it('(마) 미리 알림 원문이 네 사전에 한글 없이', () => {
    const bad: string[] = [];
    for (const lang of ['en', 'ja', 'zh-CN', 'de']) {
      const dict = JSON.parse(read(`site/locales/${lang}.json`)) as Record<string, string>;
      for (const key of NOTES) {
        const value = dict[key];
        if (typeof value !== 'string' || !value.trim() || /[가-힣]/.test(value)) bad.push(`${lang} 「${key}」 → ${String(value)}`);
      }
    }
    expect(bad, `사전 어김 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
