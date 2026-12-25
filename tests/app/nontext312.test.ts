// @vitest-environment jsdom
/**
 * 312차: 글 아닌 내용(WCAG 1.1.1) — 화면 낭독기 사용자는 그림을 볼 수 없다. 뜻 있는 그림에 대체 글이 없으면 무엇인지 모르고, 꾸밈 그림이 숨지 않으면
 * 「그림, 그림…」을 들으며 헤맨다. 감사 표는 .runtime/r312/nontext.md(G1~G15).
 * - (가)(나) 실제 앱(jsdom)의 시작 화면·문서(코드 탭 — 경고 줄)·공구 탭·정보 탭·깎기 탭·판단 띠에서 모든 svg·img·canvas·[role=img]·색 견본마다
 *   「숨김(aria-hidden 조상 포함·alt="") 또는 이름(aria-label·aria-labelledby·alt·title)」이고, 이름 있는 누를 칸 안의 그림은 숨김인지(어긴 것 목록 전체를 메시지로).
 *   고친 것: 공구 표 색 견본(panel-info.ts — 빈 span 바탕색이라 빈 칸 → 그림 역할 + 색 값 이름) · 코드 목록 경고 줄 ▲(CSS 글리프 — 「삼각형」 → 줄 번호 칸 맨 앞
 *   빈 그림 칸 「해석 경고」, 번역층이 옮김 — i18n.ts ATTR_INSIDE).
 * - (다) 3D 보기 캔버스: 이름은 코어(가짜가 코어 viewer.ts와 같은 「3D 보기」), 설명은 앱(keysnap.ts KEY_HELP). 코어 덧그림·뷰 큐브 캔버스는 코어 몫(셈 밖).
 * - (마) CSS 가상 요소 글(content 글)은 판정 표(CSS_CONTENT) 안이어야 한다 — 새 글리프는 판정과 함께.
 * - (바) 경고 표시 이름은 다섯 언어로: 실제 앱이 그린 경고 줄 마디 그대로 영어 번역층에 넣어 옮겨지는지.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), rAF는 손으로 돌리는 줄, 기다림은 마감 시간 조건(ci-guard 13번), 시계는 useSimTimers·setupFiles(18·19번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    measureHoverSnap = null;
    keyboardCursor = null;
    viewCubeRect = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      // 코어 viewer.ts(캔버스를 만드는 곳)와 같은 이름 — 이름은 코어 몫, 설명은 앱 몫
      this.canvas.setAttribute('aria-label', '3D 보기');
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    handleKey(): boolean {
      return false;
    }
    get measurePointCount(): number {
      return 0;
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
  return { FakeViewer };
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
  }
  return { ParseWorkerClient };
});

import { translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { toast } from '../../src/app/dom';
import { installLocalization } from '../../src/app/i18n';
import { KEY_HELP } from '../../src/app/keysnap';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 그린 앱의 시계를 시험 끝에 비운다(ci-guard 18번 — 깎기는 켜지 않는다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const enc = new TextEncoder();
/** G53 경고 둘(5·8번 줄 — 가상 목록이 jsdom에서 그리는 앞 여덟 줄 안) · 공구 하나(색 견본) */
const WARN = ['G21 G90 G17', 'T1 M6', 'G0 X0 Y0 Z10', 'G1 Z-1 F100', 'G53 G0 Z0', 'G0 X10', 'G1 Z-1', 'G53 G0 Z0', 'M30'].join('\n');
/** 판단 띠 둘(Siemens 판별·찾지 못한 프로그램 — 302·310차 표본) */
const SIE = ['; PART 1', 'G71 G17 G90', 'T="FLAT_D6" D1', 'M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F200', 'G1 X20', 'G1 Y20', 'L9001', 'M30', ''].join('\n');
/** 경고 표시 이름(있는 원문 — 사전 넷에 있다) */
const WARN_MARK = '해석 경고';

// ───────────────────────── 판정 표 ─────────────────────────

/** (마) CSS 가상 요소 글(빈 글 밖) — 「파일 선택자 '글'」: 판정. 표 밖 새 글·표에 있는데 사라진 글은 어김 */
const CSS_CONTENT: Readonly<Record<string, string>> = {
  "styles .docname:not(:empty)::before '— '": 'G9 꾸밈 — 문서 이름 앞 문장 부호',
  "styles .panel-body.code + .panel-foot .state + .state::before ' · '": 'G9 꾸밈 — 휴대폰 가로에서 한 줄로 이은 이동 상태 두 토막 사이 문장 부호(569차)',
  "styles .menu button[role='menuitemcheckbox'][aria-checked='true']::before '✓'": 'G8 상태 — 같은 뜻이 항목의 aria-checked',
  "edit .ce-change del::before '− '": 'G11 뜻 — 달라진 줄 상자의 처음 글(del 요소 — 이름과 색이 함께 말함, 615차)',
  "edit .ce-change ins::before '+ '": 'G11 뜻 — 같은 상자의 고친 글(ins 요소)',
  "styles .vlist-row.warn .ln::before '▲'": 'G7 뜻 — 같은 칸 맨 앞 그림 칸(role=img) 이름 「해석 경고」(312차 — 아래 상태 셈이 DOM으로 본다)',
  'styles .language-list button[aria-checked="true"]::after \'✓\'': 'G10 site-kit 언어 메뉴 상태 — aria-checked',
};

// ───────────────────────── 셈 ─────────────────────────

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
const GRAPHIC = 'svg, img, canvas, [role="img"], .swatch';
const CONTROL = 'button, a[href], [role="button"], [role^="menuitem"], [role="tab"], [role="option"], [role="link"]';
/** 보이는 글(그림·aria-hidden 빼고) */
function textOf(n: Node): string {
  let s = '';
  for (const k of n.childNodes) {
    if (k.nodeType === 3) s += k.nodeValue ?? '';
    else if (k.nodeType === 1) {
      const e = k as Element;
      if (e.localName === 'svg' || e.getAttribute('aria-hidden') === 'true') continue;
      s += ` ${textOf(e)} `;
    }
  }
  return s;
}
/** 누를 칸 이름(aria-labelledby → aria-label → 글 → title) */
function controlName(el: Element): string {
  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (ids) return clean(ids.split(/\s+/).map((id) => textOf(document.getElementById(id) ?? document.createElement('i'))).join(' '));
  return clean(el.getAttribute('aria-label') ?? '') || clean(textOf(el)) || clean(el.getAttribute('title') ?? '');
}
/** 그림 이름(aria-labelledby → aria-label → alt → title·svg 안 title) */
function graphicName(el: Element): string {
  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (ids) return clean(ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' '));
  return clean(el.getAttribute('aria-label') ?? '') || clean(el.getAttribute('alt') ?? '') || clean(el.getAttribute('title') ?? '') || clean(el.querySelector(':scope > title')?.textContent ?? '');
}
const hiddenGraphic = (el: Element): boolean => !!el.closest('[aria-hidden="true"]') || (el.localName === 'img' && el.getAttribute('alt') === '');
const where = (el: Element): string => `${el.localName}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''}.${[...el.classList].join('.')} ← ${el.parentElement?.localName}.${[...(el.parentElement?.classList ?? [])].join('.')}`;

/** 상태마다 그림 셈: (가) 이름 있는 칸 안 그림은 숨김, (나) 그 밖은 숨김 또는 이름, 색 견본은 그림 역할 + 이름 */
interface Tally {
  graphics: number;
  hidden: number;
  named: number;
}
function audit(state: string, bad: string[], tally: Tally): void {
  for (const el of document.querySelectorAll(GRAPHIC)) {
    // 그려지지 않는 칸(hidden — 화면 읽기에도 없음)·svg 안 마디·코어가 만든 캔버스(.v3d — (다)는 따로)는 셈 밖
    if (el.closest('[hidden]') || el.parentElement?.closest('svg') || el.closest('.v3d')) continue;
    tally.graphics++;
    const hidden = hiddenGraphic(el);
    const name = graphicName(el);
    if (hidden) tally.hidden++;
    else if (name) tally.named++;
    const ctl = el.parentElement?.closest(CONTROL);
    if (ctl && controlName(ctl) && !hidden) bad.push(`(가) ${state}: 이름 있는 칸 「${controlName(ctl)}」 안 그림이 숨지 않음 — ${where(el)}`);
    else if (!hidden && !name) bad.push(`(나) ${state}: 숨김도 이름도 없는 그림 — ${where(el)}`);
    if (el.matches('.swatch') && (el.getAttribute('role') !== 'img' || !name)) bad.push(`(나) ${state}: 공구 색 견본에 그림 역할·이름 없음 — ${where(el)}`);
  }
}
/** 코드 목록 경고 줄: 줄 번호 칸 맨 앞 그림 칸(이름)·줄 번호 글 그대로, 경고 없는 줄에는 없음 */
function warnRows(state: string, bad: string[]): string[] {
  const html: string[] = [];
  for (const row of document.querySelectorAll('.code-list .vlist-row')) {
    const ln = row.querySelector('.ln')!;
    const mark = ln.querySelector('[role="img"]');
    if (!row.classList.contains('warn')) {
      if (mark) bad.push(`(사) ${state}: 경고 없는 줄 ${clean(ln.textContent ?? '')}에 경고 표시`);
      continue;
    }
    html.push(row.outerHTML);
    if (!mark || !graphicName(mark)) bad.push(`(나)(마) ${state}: 경고 줄 ${clean(ln.textContent ?? '')}의 ▲에 글 대체 없음(title뿐)`);
    else if (graphicName(mark) !== WARN_MARK) bad.push(`(나) ${state}: 경고 표시 이름 「${graphicName(mark)}」`);
    if (mark && ln.firstElementChild !== mark) bad.push(`(나) ${state}: 경고 표시가 줄 번호 앞이 아님`);
    if (!/^\d+$/.test(clean(ln.textContent ?? ''))) bad.push(`(사) ${state}: 줄 번호 칸 글이 바뀜 「${ln.textContent}」`);
  }
  return html;
}
/** (마) src의 .css에서 빈 글 밖 content 글 — 「파일 선택자 '글'」 */
function cssContent(): string[] {
  const out: string[] = [];
  const walk = (dir: string): string[] => readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? walk(`${dir}/${n}`) : n.endsWith('.css') ? [`${dir}/${n}`] : []));
  for (const f of walk('src')) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const c = /(?:^|;)\s*content:\s*(['"])(.*?)\1/.exec(m[2]!);
      if (c && c[2]) out.push(`${f.replace(/^.*\//, '').replace(/\.css$/, '')} ${clean(m[1]!)} '${c[2]}'`);
    }
  }
  return out;
}

// ───────────────────────── 기다림·손으로 돌리는 rAF ─────────────────────────

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function runFrames(): void {
  for (let k = 0; k < 10 && frames.size; k++) {
    const now = [...frames.values()];
    frames.clear();
    const t = performance.now();
    for (const cb of now) cb(t);
  }
}
const until = async (ok: () => boolean, ms = 5000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    runFrames();
    await new Promise((r) => setTimeout(r, 5));
  }
};

let dispose: (() => void) | undefined;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await loadPanelInfo();
});
beforeEach(() => {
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
  frames.clear();
  localStorage.clear();
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝(ci-guard 19번): 손 rAF 줄·가짜를 비운다(시계는 setupFiles가 비운다)
  frames.clear();
  vi.unstubAllGlobals();
});

describe('312차 글 아닌 내용(WCAG 1.1.1) — 실제 앱 상태마다', () => {
  it('(가) 꾸밈은 숨김 · (나) 뜻 있는 그림은 이름(색 견본·경고 ▲) · (다) 3D 보기 이름·설명 · (마) CSS 글 판정 표 · (바) 경고 표시 번역 — 어긴 것 목록 전체', async () => {
    const t0 = Date.now();
    vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 800);
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const backend = memoryBackend();
    backend.entries.set('a', { entry: { id: 'a', name: 'part.MPF', size: 2048, time: Date.now() - 3_600_000 }, data: enc.encode(SIE).buffer as ArrayBuffer });
    const app = new NcViewerApp(root, { recent: new RecentStore(backend) });
    const api = window.opencadApp!;
    const bad: string[] = [];
    const tally: Tally = { graphics: 0, hidden: 0, named: 0 };

    // 첫 화면(시작 화면 · 최근 문서 하나)
    await app.renderRecent();
    await until(() => !!root.querySelector('.recent-del'));
    audit('시작 화면', bad, tally);

    // 문서(경고 둘) · 알림 하나 · 패널 코드 탭(경고 줄)
    expect(await app.openBuffer('w.nc', enc.encode(WARN).buffer as ArrayBuffer)).toBe(true);
    toast('새 버전이 있습니다.', 'info', 60_000);
    api.togglePanel(true);
    api.setPanelTab('code');
    await until(() => root.querySelectorAll('.code-list .vlist-row.warn').length >= 2);
    audit('문서 · 코드 탭', bad, tally);
    const rows = warnRows('문서 · 코드 탭', bad);
    // (다) 3D 보기 캔버스 — 이름(코어)·설명(앱)
    const canvas = root.querySelector<HTMLCanvasElement>('.v3d canvas');
    if (!canvas?.getAttribute('aria-label')) bad.push('(다) 3D 보기 캔버스 이름 없음(코어)');
    if (canvas?.getAttribute('aria-description') !== KEY_HELP) bad.push(`(다) 앱이 주는 3D 보기 설명(키 도움말)이 아님: 「${canvas?.getAttribute('aria-description')}」`);

    // 공구 탭(색 견본) · 정보 탭(경고 목록) · 깎기 탭
    let swatches = 0;
    for (const [tab, sel] of [
      ['tools', '.panel-body table.tools .swatch'],
      ['info', '.panel-body .warn-list'],
      ['sim', '.panel-body table.sim-tools'],
    ] as const) {
      api.setPanelTab(tab);
      await until(() => !!root.querySelector(sel));
      audit(`문서 · ${tab} 탭`, bad, tally);
      if (tab === 'tools') swatches = root.querySelectorAll(sel).length;
    }

    // 판단 띠 둘(✕ 그림) · 공구 탭
    expect(await app.openBuffer('part.MPF', enc.encode(SIE).buffer as ArrayBuffer)).toBe(true);
    api.setPanelTab('tools');
    await until(() => root.querySelectorAll('.notice-bar [data-notice]').length === 2 && !!root.querySelector('.panel-body table.tools'));
    audit('판단 띠 · 공구 탭', bad, tally);

    // (마) CSS 가상 요소 글
    const css = cssContent();
    for (const k of css) if (!(k in CSS_CONTENT)) bad.push(`(마) 판정 표 밖 CSS 글: ${k}`);
    for (const k of Object.keys(CSS_CONTENT)) if (!css.includes(k)) bad.push(`(마) 표에 있는데 src에 없는 CSS 글: ${k}`);

    // (바) 실제 앱이 그린 경고 줄 마디를 영어 번역층에 — 그린 줄·새로 그린 줄(가상 목록 굴림) 모두 표시 이름이 옮겨진다
    if (rows.length) {
      document.body.innerHTML = `<div id="app"><header class="titlebar"></header><div class="vlist code-list" aria-label="프로그램 코드">${rows[0]}</div></div>`;
      history.replaceState(null, '', '/opencad-nc/en/');
      const mini = document.getElementById('app')!;
      dispose = await installLocalization(mini);
      const want = translate(WARN_MARK, 'en');
      const t = document.createElement('template');
      t.innerHTML = rows[1] ?? rows[0]!;
      mini.querySelector('.code-list')!.append(t.content.firstElementChild!);
      const labels = (): string[] => [...mini.querySelectorAll('.code-list [role="img"]')].map((m) => m.getAttribute('aria-label') ?? '');
      await until(() => labels().length === 2 && labels().every((l) => l === want), 2000).catch(() => {});
      if (!labels().length || labels().some((l) => l !== want)) bad.push(`(바) 경고 표시 이름이 영어로 옮겨지지 않음: ${JSON.stringify(labels())} ≠ ${want}`);
    }

    console.info(`312차: 그림 ${tally.graphics}(숨김 ${tally.hidden} · 이름 ${tally.named}) · 경고 줄 ${rows.length} · 색 견본 ${swatches} · CSS 글 ${css.length} · 어김 ${bad.length} · ${Date.now() - t0} ms`);
    expect(bad).toEqual([]);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(swatches).toBeGreaterThan(0);
  });

  it('셈이 어김을 잡는다(스스로 확인): 이름 있는 단추 안 숨지 않은 그림·이름 없는 그림·역할 없는 색 견본·alt 없는 img', () => {
    document.body.innerHTML =
      '<button type="button" aria-label="열기"><svg viewBox="0 0 2 2"></svg></button><span class="swatch" style="background:red"></span><canvas></canvas><img src="x.png">' +
      '<img src="y.png" alt=""><svg aria-hidden="true"></svg><span class="swatch" role="img" aria-label="rgb(255,0,0)"></span>';
    const bad: string[] = [];
    const tally: Tally = { graphics: 0, hidden: 0, named: 0 };
    audit('스스로', bad, tally);
    expect(bad.map((b) => b.slice(0, 4))).toEqual(['(가) ', '(나) ', '(나) ', '(나) ', '(나) ']);
    expect(tally).toEqual({ graphics: 7, hidden: 2, named: 1 });
  });
});
