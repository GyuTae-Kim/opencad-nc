// @vitest-environment jsdom
/**
 * 313차: 링크 목적(WCAG 2.4.4 맥락 안) · 새 창 예고(3.2.5 AAA — 판단 거리). 화면 낭독기 사용자는 링크 목록(링크만 모아 듣기)으로 쪽을 훑는다 —
 * 「여기」·「자세히」·「더 보기」처럼 글만으로 가는 곳을 모르는 링크는 목록에서 쓸모가 없고, 말없이 새 창·바깥 사이트로 가면 길을 잃는다.
 * 감사 표는 .runtime/r313/links.md(L1~L3·S1~S5·표 C). 감사 때 어김 0 — 이 시험은 재발 막기다.
 * - (가)(나)(다)(라) 실제 앱(jsdom)의 첫 화면·단축키 창(도움말 — 열린 동안 바깥 inert)·문서·정보 탭(경고 목록)·공구 탭(Z 최저)·독립 창(홈 화면 앱)에서
 *   닿는 링크마다 이름이 비지 않고 목적 없는 낱말만이 아닌지, 링크 표(LINKS — 새 링크는 판정과 함께)와 가는 곳·창 꼴이 같은지, 같은 글이 다른 곳으로 가지 않는지,
 *   새 창이면 rel noopener·예고가 없으면 판단 표(NEW_WINDOW_UNANNOUNCED — 사용자 결정 거리) 안인지, 링크처럼 보이는 칸(.linkish·.warn-item)은 단추(앱 안 일)인지.
 * - 소개 쪽(index.html — 앱이 서기 전)의 링크 글, (마) 모은 링크 이름·설명이 다섯 언어 사전에서 목적을 잃지 않는지(옮겨지고 목적 없는 낱말이 아님).
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), rAF는 손으로 돌리는 줄, 기다림은 마감 시간 조건(ci-guard 13번), 시계는 useSimTimers·setupFiles(18·19번).
 */
import { readFileSync } from 'node:fs';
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
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 앱 시계를 시험 끝에 비운다(ci-guard 18번 — 깎기는 켜지 않는다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const enc = new TextEncoder();
const SA = '(display-mode: standalone)';
/** G53 경고 둘(정보 탭 경고 목록) · 공구 하나(공구 탭 Z 최저 — 절삭 Z -1) */
const WARN = ['G21 G90 G17', 'T1 M6', 'G0 X0 Y0 Z10', 'G1 Z-1 F100', 'G53 G0 Z0', 'G0 X10', 'G1 Z-1', 'G53 G0 Z0', 'M30'].join('\n');
const LANGS = ['en', 'de', 'ja', 'zh-CN'] as const;

// ───────────────────────── 판정 표 ─────────────────────────

type Win = '같은 창' | '새 창' | '쪽 안';
/** 앱 화면 링크 표(접근 이름 → 가는 곳·창 꼴(보통 탭 / 독립 창)·판정). 표 밖 새 링크는 어김 — 판정과 함께 표에 */
const LINKS: Readonly<Record<string, { to: RegExp; tab: Win; alone: Win; judge: string }>> = {
  'OpenCAD 도구': { to: /^https:\/\/gyutae-kim\.github\.io\/opencad$/, tab: '같은 창', alone: '새 창', judge: 'L1 글이 가는 곳(도구 모음) — 보통 탭은 같은 탭(298차)' },
  // 497차(G201 보기 1): 독립 창에서만 새 창이라 그때 이름 끝에 「(새 창)」
  'OpenCAD 도구(새 창)': { to: /^https:\/\/gyutae-kim\.github\.io\/opencad$/, tab: '새 창', alone: '새 창', judge: 'L1 독립 창 — 새 창 예고가 이름에(497차)' },
  'GitHub(새 창)': { to: /^https:\/\/github\.com\/GyuTae-Kim\/opencad-nc$/, tab: '새 창', alone: '새 창', judge: 'L2 글은 가는 사이트, 설명(title)·제목 막대(앱 이름)로 이 앱 소스 저장소(맥락 안) · 늘 새 창 — 예고가 이름에(497차)' },
  '본문으로 건너뛰기': { to: /^#$/, tab: '쪽 안', alone: '쪽 안', judge: 'L3 309차 건너뛰기 — 쪽 안 이동이라 링크 역할' },
};
/** 3.2.5(AAA) 새 창·바깥 예고가 없는 링크 — 없음: 497차가 두 새 창 링크 이름에 「(새 창)」(WCAG 기법 G201 보기 1). 예고 없는 새 창은 어김 */
const NEW_WINDOW_UNANNOUNCED: readonly string[] = [];
/** 이름·설명에 있으면 새 창·바깥 예고로 본다 */
const ANNOUNCE = /새 창|새 탭|바깥 사이트|외부 사이트/;
/** 글만으로 가는 곳·하는 일을 모르는 낱말(이름 전체가 이것뿐이면 어김) — 다섯 언어 · 주소만 */
const VAGUE =
  /^(?:여기|이곳|자세히|자세히 보기|더 보기|더보기|링크|클릭|보기|here|click here|this|more|read more|learn more|details|link|hier|mehr|weiter|ここ|こちら|詳細|もっと見る|リンク|这里|此处|更多|详情|链接|https?:\/\/\S*)$/i;

// ───────────────────────── 셈 ─────────────────────────

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
/** 보이는 글(svg·aria-hidden 빼고) */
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
/** 접근 이름(aria-labelledby → aria-label → 글 → title) */
function accName(el: Element): string {
  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (ids) return clean(ids.split(/\s+/).map((id) => textOf(document.getElementById(id) ?? document.createElement('i'))).join(' '));
  return clean(el.getAttribute('aria-label') ?? '') || clean(textOf(el)) || clean(el.getAttribute('title') ?? '');
}
/** 링크 목록에 드는 칸(숨김·inert·aria-hidden 밖) */
const reachable = (el: Element): boolean => !el.closest('[hidden], [inert], [aria-hidden="true"]');

interface Seen {
  links: number;
  likes: number;
  texts: Set<string>;
}
/** 지금 화면의 링크·링크처럼 보이는 칸 셈 — 어긴 것은 「(가)~(라) 상태: …」 */
function audit(state: string, alone: boolean, bad: string[], seen: Seen): void {
  const dest = new Map<string, Set<string>>();
  for (const a of document.querySelectorAll('a, [role="link"]')) {
    if (!reachable(a)) continue;
    seen.links++;
    const href = a.getAttribute('href');
    const name = accName(a);
    const at = `${state}: 「${name}」`;
    if (href === null || /^\s*javascript:/i.test(href)) {
      bad.push(`(라) ${at} — 가는 곳 없는 링크(href ${href === null ? '없음' : 'javascript:'}) — 앱 안 일이면 단추`);
      continue;
    }
    if (!name) {
      bad.push(`(가) ${state}: 이름 없는 링크 → ${href}`);
      continue;
    }
    if (VAGUE.test(name)) bad.push(`(가) ${at} — 글만으로 가는 곳을 모름`);
    dest.set(name, (dest.get(name) ?? new Set<string>()).add(href));
    const blank = a.getAttribute('target') === '_blank';
    const desc = clean(a.getAttribute('title') ?? '');
    if (blank && !/\bnoopener\b/.test(a.getAttribute('rel') ?? '')) bad.push(`(다) ${at} — 새 창인데 rel noopener 없음`);
    if (blank && !ANNOUNCE.test(`${name} ${desc}`) && !NEW_WINDOW_UNANNOUNCED.includes(name)) bad.push(`(다) ${at} — 예고 없는 새 창이 판단 표 밖`);
    const row = LINKS[name];
    const win: Win = href.startsWith('#') ? '쪽 안' : blank ? '새 창' : '같은 창';
    if (!row) bad.push(`(가) ${at} → ${href} — 표 밖 링크(새 링크는 판정과 함께 표에)`);
    else {
      if (!row.to.test(href)) bad.push(`(나) ${at} — 표와 다른 곳 ${href}`);
      if (win !== (alone ? row.alone : row.tab)) bad.push(`(다) ${at} — ${win}(표 ${alone ? row.alone : row.tab})`);
    }
    seen.texts.add(name);
    if (desc) seen.texts.add(desc);
  }
  for (const [name, hrefs] of dest) if (hrefs.size > 1) bad.push(`(나) ${state}: 같은 글 「${name}」이 다른 곳 ${[...hrefs].join(' · ')}`);
  // 링크처럼 보이는 칸(밑줄 점선 글 — 줄로 가기): 앱 안 일(줄 고르기)이라 단추 · 이름과 설명(어디로)이 있어야
  for (const b of document.querySelectorAll('.linkish, .warn-item')) {
    if (!reachable(b)) continue;
    seen.likes++;
    const title = clean(b.getAttribute('title') ?? '');
    if (b.localName !== 'button' || b.getAttribute('type') !== 'button') bad.push(`(라) ${state}: 링크처럼 보이는 칸 ${b.localName}.${b.className} — 앱 안 일이면 단추`);
    else if (!accName(b) || VAGUE.test(accName(b)) || !title) bad.push(`(라) ${state}: 링크처럼 보이는 단추 이름 「${accName(b)}」·설명 「${title}」`);
    if (title) seen.texts.add(title);
  }
}
/** 소개 쪽(index.html — 앱이 서기 전) 링크: 글이 목적 · 새 창 없음 · 같은 글은 같은 곳 */
function introLinks(bad: string[], texts: Set<string>): number {
  const dest = new Map<string, string>();
  let n = 0;
  for (const m of read('index.html').matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/g)) {
    n++;
    const href = /href="([^"]*)"/.exec(m[1]!)?.[1] ?? '';
    const text = clean(m[2]!.replace(/<[^>]+>/g, ''));
    if (!text || VAGUE.test(text)) bad.push(`(가) index.html 「${text}」 → ${href} — 글만으로 가는 곳을 모름`);
    if (/\btarget=/.test(m[1]!)) bad.push(`(다) index.html 「${text}」 — 새 창(판단 표 밖)`);
    if (dest.has(text) && dest.get(text) !== href) bad.push(`(나) index.html 같은 글 「${text}」이 다른 곳`);
    dest.set(text, href);
    texts.add(text);
  }
  return n;
}
/** (마) 다섯 언어: 한국어 글은 네 사전에서 옮겨지고 옮긴 글도 목적 없는 낱말이 아님 */
function languages(texts: Iterable<string>, bad: string[]): number {
  let n = 0;
  for (const s of texts)
    for (const lang of LANGS) {
      n++;
      const t = clean(translate(s, lang));
      if (!t || VAGUE.test(t)) bad.push(`(마) ${lang} 「${s}」 → 「${t}」 — 목적 없는 글`);
      else if (/[가-힣]/.test(s) && /[가-힣]/.test(t)) bad.push(`(마) ${lang} 「${s}」 — 옮겨지지 않음`);
    }
  return n;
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
function setMode(alone: boolean): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: alone && q === SA, addEventListener: () => {}, removeEventListener: () => {} }));
}
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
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
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  frames.clear();
  localStorage.clear();
});
afterEach(() => {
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

describe('313차 링크 목적(WCAG 2.4.4)·새 창 예고(3.2.5 판단) — 실제 앱 상태마다', () => {
  it('(가)~(마) 첫 화면·단축키 창·문서·정보 탭·공구 탭·독립 창 · 소개 쪽 · 다섯 언어 — 어긴 것 목록 전체', async () => {
    const t0 = Date.now();
    const bad: string[] = [];
    const seen: Seen = { links: 0, likes: 0, texts: new Set() };
    history.replaceState(null, '', '/opencad-nc/');

    // 보통 탭 · 첫 화면
    setMode(false);
    let app = makeApp();
    await until(() => app.state().ready);
    audit('첫 화면', false, bad, seen);
    // L3 건너뛰기는 쪽 안 이동 — 누름 기본 동작(주소 #)을 막는다
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    document.querySelector('a.skip-link')?.dispatchEvent(ev);
    if (!ev.defaultPrevented) bad.push('(라) L3 건너뛰기 누름이 주소를 바꿈(기본 동작을 막지 않음)');

    // 단축키 창(도움말): 열린 동안 바깥은 inert — 창 안 링크 0
    (app as unknown as { openShortcuts(): void }).openShortcuts();
    await until(() => !!document.querySelector('.sc-box'));
    const before = seen.links;
    audit('단축키 창', false, bad, seen);
    const inDialog = seen.links - before;
    document.querySelector<HTMLElement>('.sc-close')!.click();
    await until(() => !document.querySelector('.sc-box'));

    // 문서(경고 둘) · 정보 탭(경고 목록 — 줄로 가기 단추) · 공구 탭(Z 최저 — 줄로 가기 단추)
    expect(await app.openBuffer('w.nc', enc.encode(WARN).buffer as ArrayBuffer)).toBe(true);
    await until(() => app.state().parsed && !app.state().busy);
    audit('문서', false, bad, seen);
    const api = window.opencadApp!;
    api.togglePanel(true);
    for (const [tab, sel] of [
      ['info', '.panel-body .warn-list .warn-item'],
      ['tools', '.panel-body table.tools button.linkish'],
    ] as const) {
      api.setPanelTab(tab);
      await until(() => !!document.querySelector(sel));
      audit(`${tab} 탭`, false, bad, seen);
    }

    // 독립 창(홈 화면 앱) — 도구 링크도 새 창
    setMode(true);
    app = makeApp();
    await until(() => app.state().ready);
    audit('독립 창', true, bad, seen);

    const intro = introLinks(bad, seen.texts);
    const tr = languages(seen.texts, bad);
    console.info(`313차: 링크 ${seen.links}(단축키 창 안 ${inDialog}) · 링크처럼 보이는 단추 ${seen.likes} · 소개 쪽 링크 ${intro} · 글 ${seen.texts.size} × 네 언어 ${tr} · 어김 ${bad.length} · ${Date.now() - t0} ms`);
    expect(bad, bad.join('\n')).toEqual([]);
    expect(inDialog).toBe(0);
    expect(seen.likes).toBeGreaterThan(0);
    expect(intro).toBeGreaterThan(0);
  });

  it('셈이 어김을 잡는다(스스로 확인): 목적 없는 글·표 밖·rel 없음·예고 없는 새 창·같은 글 다른 곳·href 없음·javascript:·이름 없음·단추 아닌 링크 꼴', () => {
    document.body.innerHTML =
      '<a href="https://x.test/">여기</a>' +
      // 497차: 표 열쇠가 「GitHub(새 창)」이 되어 같은 이름으로(표와 다른 곳 (나)·rel 없음 (다)를 그대로 셈)
      '<a href="https://x.test/g" target="_blank">GitHub(새 창)</a>' +
      '<a href="https://y.test/1" target="_blank" rel="noopener">도움말 쪽</a><a href="https://y.test/2">도움말 쪽</a>' +
      '<a href="https://w.test/" target="_blank" rel="noopener">사용 설명(새 창)</a>' +
      '<a>열기</a><a href="javascript:void 0">닫기</a><a href="https://z.test/"></a>' +
      '<span class="linkish">3</span><button type="button" class="warn-item">5번 줄</button>' +
      '<div hidden><a href="https://h.test/">여기</a></div>';
    const bad: string[] = [];
    const seen: Seen = { links: 0, likes: 0, texts: new Set() };
    audit('스스로', false, bad, seen);
    const count: Record<string, number> = {};
    for (const b of bad) count[b.slice(0, 3)] = (count[b.slice(0, 3)] ?? 0) + 1;
    expect(count, bad.join('\n')).toEqual({ '(가)': 6, '(나)': 2, '(다)': 2, '(라)': 4 });
    expect({ links: seen.links, likes: seen.likes }).toEqual({ links: 8, likes: 2 });
  });
});
