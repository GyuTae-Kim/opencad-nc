// @vitest-environment jsdom
/**
 * 324차: 랜드마크 감사(WCAG 1.3.1 정보와 관계 · 2.4.1 블록 건너뛰기의 랜드마크 길 · 1.3.6 목적 식별(AAA — 판단 거리)). 감사 표는 .runtime/r324/landmarks-table.md.
 * 화면 낭독기 사용자는 랜드마크 목록(VoiceOver 로터·NVDA D 키)으로 제목 막대 → 작업 영역(3D 보기·시작 화면) → 패널 → 상태 줄을 건너다닌다.
 * - 실제 앱(jsdom)에서 상태마다(시작 화면·문서·패널 코드 탭·패널 정보 탭·재생 중·단면 상자·키보드 단축키 창) DOM을 한 번 내려가며
 *   랜드마크(HTML-AAM 꼴 — header·footer는 article·aside·main·nav·section(또는 그 역할) 안이면 banner·contentinfo가 아님, 이름 없는 aside는 구획 안이면 아님,
 *   이름 없는 section·form은 region·form이 아님 — 셈 밖, 수만 적음)를 역할·접근 이름·포함 관계(⊂ 가장 가까운 랜드마크·대화 상자)로 모아 표(TABLE)를 고정하고
 *   (나) 닿는(inert 밖) main 하나(모달 창이 열리면 0)·main·banner·contentinfo는 최상위·banner·contentinfo는 하나까지·같은 역할(navigation·region·complementary·search·form)이
 *   둘 넘으면 이름이 있고 서로 다름, (다) 보이는 내용(누를 칸·글)이 어느 랜드마크 안에도 없으면 그 묶음(#app·body 바로 밑)을 표(OUTSIDE)와 견준다 —
 *   건너뛰기 링크·알림(.toasts·role=status·alert)·모달 창·site-kit 몫은 뺀다, (라) site-kit 방문 통계 상자(aside — analytics.ts의 꼴)가 떠도 같은 역할 겹침이 없는지,
 *   (마) 랜드마크 이름이 네 언어 사전에 있고 언어를 바꾸면 따라오는지 — 어긴 것 목록 전체를 메시지로.
 * - 둔 것(결정 거리 — 보이는 화면은 그대로여도 DOM 짜임을 바꿔야 함): 도구 막대(div.toolbar role=toolbar 「보기 도구」 — #app 바로 밑, header와 main 사이)와
 *   그 안의 펼침 메뉴·단면 상자(비모달 role=dialog)는 어느 랜드마크에도 들지 않는다(OUTSIDE 표). role=toolbar는 랜드마크가 아니고 한 요소에 역할은 하나라
 *   role·aria-label만으로는 고칠 수 없다 — header 안으로 옮기거나(격자 #app > .toolbar 줄이 바뀜) 이름 있는 region·nav로 감싸야 한다.
 *   패널 aside는 main 안의 complementary(1.3.1 어김 아님 — axe 모범 사례 「complementary는 최상위」와는 다름, 옮기면 DOM 짜임 — 판단 거리)
 *   → 512차 풂: 패널은 열린 문서의 내용이라 complementary가 아니라 이름 있는 region(role=region — 요소·자리 그대로, APG Landmark Regions·axe best-practice).
 * - 셈 밖: 코어(3D 보기 캔버스 안 — 가짜 뷰어), site-kit(언어 목록·방문 통계 상자 — 자리만 표).
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), rAF는 손으로 돌리는 줄(재생 중 화면이 가라앉게 — 302차 꼴),
 * 기다림은 마감 시간 안 조건(ci-guard 13번), 앱이 받는 조각은 미리(5번), 가짜·번역층은 시험 끝에 되돌린다(18·19번).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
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
  // new로 부르면 돌려준 객체가 그 값이 된다(가짜 뷰어의 Proxy와 같은 길)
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

import { catalogs, translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI) 가드 꼴: 깎기 탭 장면 올리기 시계를 시험 끝에 비운다(이 파일은 깎기를 켜지 않는다 — 새 시험 파일은 맨 위에 둔다)
useSimTimers();

// ───────────────────────── 판정 표 ─────────────────────────

/** 랜드마크 역할(ARIA 1.2 — search·form 포함) */
const LANDMARK = /^(banner|main|navigation|complementary|contentinfo|region|search|form)$/;
const DIALOG = /^(dialog|alertdialog)$/;
/** 같은 역할이 둘 넘으면 이름으로 갈려야 하는 역할 */
const MULTI = /^(navigation|region|complementary|search|form)$/;
/** 랜드마크 밖이어도 되는 것: 건너뛰기 링크·알림 상자·알림 영역(1화소 — 앱·단축키 창)·모달 창 */
const EXEMPT = 'a.skip-link, .toasts, [role="status"], [role="alert"], [aria-modal="true"]';
/** site-kit 몫(언어 고르기·언어 목록·방문 통계 상자) — 셈 밖, 자리만 표 */
const KIT = '.language-control, .language-list, #opencad-analytics-choice';
/** 보이는 내용: 누를·넣을 칸과 그림(글은 아래 hasText) */
const CONTENT = 'button, a[href], input, select, textarea, canvas, img, [tabindex]';

/** 도구 막대 — 랜드마크 밖(결정 거리, 머리 주석) */
const TOOLBAR = 'div.toolbar[role=toolbar] 「보기 도구」';
const BASE = ['banner', 'main', 'contentinfo'];
// 512차: 패널은 이름 있는 region(main 안 complementary 0 — APG Landmark Regions 「complementary landmarks should be top level」·axe best-practice). 전에는 complementary ⊂ main
const PANEL_CODE = ['banner', 'main', 'region 「문서 패널」 ⊂ main', 'search ⊂ region 「문서 패널」', 'contentinfo'];
/** 상태마다 랜드마크 표(문서 차례 — 역할 「이름」 ⊂ 가장 가까운 랜드마크·대화 상자, inert 안이면 · inert)와 랜드마크 밖 묶음 */
const TABLE: Readonly<Record<string, { readonly marks: readonly string[]; readonly outside: readonly string[] }>> = {
  'S1 시작 화면(문서 없음)': { marks: BASE, outside: [TOOLBAR] },
  'S2 문서(패널 닫힘)': { marks: BASE, outside: [TOOLBAR] },
  'S3 패널 열림 · 코드 탭': { marks: PANEL_CODE, outside: [TOOLBAR] },
  'S4 패널 열림 · 정보 탭': { marks: ['banner', 'main', 'region 「문서 패널」 ⊂ main', 'contentinfo'], outside: [TOOLBAR] },
  'S5 재생 중(패널 닫힘 — 재생 띠)': { marks: BASE, outside: [TOOLBAR] },
  'S6 단면 상자(비모달 — 도구 막대 안)': { marks: BASE, outside: [TOOLBAR] },
  'S7 키보드 단축키 창(모달)': {
    marks: ['banner · inert', 'main · inert', 'contentinfo · inert', 'region 「키보드 단축키」 ⊂ dialog 「키보드 단축키」'],
    outside: [],
  },
};
/** 언어를 따라와야 하는 랜드마크·묶음 이름(사전 열쇠 — 네 언어에 값이 있고 한글이 없어야) */
const NAMES = ['문서 패널', '키보드 단축키', '보기 도구'] as const;
const LANGS = ['en', 'ja', 'zh-CN', 'de'] as const;

// ───────────────────────── 셈 ─────────────────────────

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
/** 랜드마크 이름: aria-labelledby → aria-label(랜드마크는 내용에서 이름을 얻지 않는다) */
function nameOf(el: Element): string {
  const by = el.getAttribute('aria-labelledby')?.trim();
  if (by)
    return clean(
      by
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' '),
    );
  return clean(el.getAttribute('aria-label') ?? '');
}
interface Ctx {
  /** article·aside·main·nav·section(또는 article·complementary·main·navigation·region 역할) 안 — header·footer가 banner·contentinfo가 아님 */
  readonly scoped: boolean;
  /** 구획 내용(article·aside·nav·section) 안 — 이름 없는 aside가 complementary가 아님 */
  readonly sect: boolean;
  /** 가장 가까운 랜드마크·대화 상자(표 글) */
  readonly parent: string;
  readonly inMark: boolean;
  readonly inert: boolean;
  readonly exempt: boolean;
  readonly kit: boolean;
  /** #app·body 바로 밑 묶음 */
  readonly block: Element | null;
}
/** HTML-AAM 꼴 역할 */
function roleOf(el: Element, c: Ctx): string {
  const explicit = el.getAttribute('role')?.trim().split(/\s+/)[0];
  if (explicit) return explicit;
  const t = el.localName;
  if (t === 'header') return c.scoped ? '' : 'banner';
  if (t === 'footer') return c.scoped ? '' : 'contentinfo';
  if (t === 'main') return 'main';
  if (t === 'nav') return 'navigation';
  if (t === 'aside') return nameOf(el) || !c.sect ? 'complementary' : '';
  if (t === 'section') return nameOf(el) ? 'region' : '';
  if (t === 'form') return nameOf(el) ? 'form' : '';
  if (t === 'search') return 'search';
  return '';
}
const desc = (el: Element): string => {
  const cls = el.classList[0];
  const role = el.getAttribute('role');
  const name = nameOf(el);
  return `${el.localName}${cls ? `.${cls}` : ''}${role ? `[role=${role}]` : ''}${name ? ` 「${name}」` : ''}`;
};
const hasText = (el: Element): boolean => [...el.childNodes].some((n) => n.nodeType === 3 && /\S/.test(n.nodeValue ?? ''));

interface Mark {
  readonly role: string;
  readonly name: string;
  readonly parent: string;
  readonly inert: boolean;
  readonly kit: boolean;
}
interface Scan {
  readonly marks: Mark[];
  readonly outside: string[];
  /** 이름 없는 section(region 아님 — 셈 밖) 수 */
  readonly bare: number;
}
const label = (role: string, name: string): string => `${role}${name ? ` 「${name}」` : ''}`;
const row = (m: Mark): string => `${label(m.role, m.name)}${m.parent ? ` ⊂ ${m.parent}` : ''}${m.inert ? ' · inert' : ''}`;

/** body를 한 번 내려가며 랜드마크와 랜드마크 밖 내용 묶음을 모은다(숨은 것·aria-hidden 안은 건너뜀) */
function scan(): Scan {
  const marks: Mark[] = [];
  const outside = new Set<string>();
  let bare = 0;
  const visit = (el: Element, c: Ctx): void => {
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return;
    const role = roleOf(el, c);
    const inert = c.inert || el.hasAttribute('inert');
    const kit = c.kit || el.matches(KIT);
    const exempt = c.exempt || el.matches(EXEMPT);
    const top = el.parentElement === document.body || el.parentElement?.id === 'app';
    const block = c.block ?? (top && el.id !== 'app' ? el : null);
    const name = nameOf(el);
    const isMark = LANDMARK.test(role);
    if (isMark) marks.push({ role, name, parent: c.parent, inert, kit });
    else if (el.localName === 'section' && !inert && !kit) bare++;
    if (!isMark && !c.inMark && !inert && !exempt && !kit && (el.matches(CONTENT) || hasText(el))) outside.add(desc(block ?? el));
    const t = el.localName;
    const next: Ctx = {
      scoped: c.scoped || /^(article|aside|main|nav|section)$/.test(t) || /^(article|complementary|main|navigation|region)$/.test(role),
      sect: c.sect || /^(article|aside|nav|section)$/.test(t),
      parent: isMark || DIALOG.test(role) ? label(role, name) : c.parent,
      inMark: c.inMark || isMark,
      inert,
      exempt,
      kit,
      block,
    };
    for (const ch of el.children) visit(ch, next);
  };
  for (const ch of document.body.children) visit(ch, { scoped: false, sect: false, parent: '', inMark: false, inert: false, exempt: false, kit: false, block: null });
  return { marks, outside: [...outside], bare };
}

/** (나) 규칙 — 닿는(inert 밖) 랜드마크로. withKit이면 site-kit 몫도 넣어 겹침을 본다 */
function rules(state: string, s: Scan, withKit = false): string[] {
  const bad: string[] = [];
  const reach = s.marks.filter((m) => !m.inert && (withKit || !m.kit));
  const modal = !!document.querySelector('[aria-modal="true"]:not([hidden])');
  const by = (r: string): Mark[] => reach.filter((m) => m.role === r);
  const mains = by('main').length;
  if (mains !== (modal ? 0 : 1)) bad.push(`${state}: 닿는 main ${mains}개(${modal ? '모달 창이 열리면 0' : '하나여야'})`);
  for (const r of ['banner', 'contentinfo']) if (by(r).length > 1) bad.push(`${state}: ${r} ${by(r).length}개(최상위 하나까지)`);
  for (const m of reach) if (/^(banner|main|contentinfo)$/.test(m.role) && m.parent) bad.push(`${state}: ${m.role}이 ${m.parent} 안(최상위여야)`);
  for (const r of new Set(reach.map((m) => m.role)))
    if (MULTI.test(r) && by(r).length > 1) {
      const names = by(r).map((m) => m.name);
      if (names.some((n) => !n) || new Set(names).size < names.length) bad.push(`${state}: ${r} ${names.length}개의 이름 없음·겹침 「${names.map((n) => n || '-').join('」·「')}」`);
    }
  if (withKit) for (const m of reach) if (m.kit && /^(banner|main|contentinfo)$/.test(m.role)) bad.push(`${state}: site-kit ${m.role} — 앱 ${m.role}와 겹침`);
  return bad;
}

// ───────────────────────── DOM 도우미 ─────────────────────────

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
/** 걸린 프레임을 돌린다(그 안에서 건 것은 다음 번 — 열 번 한도: 재생 고리는 늘 하나 남음 — 302차 꼴) */
function runFrames(): void {
  for (let k = 0; k < 10 && frames.size; k++) {
    const now = [...frames.values()];
    frames.clear();
    const t = performance.now();
    for (const cb of now) cb(t);
  }
}
const until = async (ok: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    runFrames();
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — ci-guard 13번: 횟수가 아니라 시간과 조건) */
const quiet = (quietMs = 30): Promise<void> =>
  new Promise((done) => {
    let t: ReturnType<typeof setTimeout>;
    const fin = (): void => {
      clearTimeout(t);
      clearTimeout(cap);
      mo.disconnect();
      done();
    };
    const mo = new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(fin, quietMs);
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(fin, quietMs);
    const cap = setTimeout(fin, 4000);
  });
const settle = async (): Promise<void> => {
  runFrames();
  await quiet();
  runFrames();
};

const PROG = ['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F600', 'G1 X10', 'G1 Y10', 'G0 Z5', 'M30', ''].join('\n');
let dispose: (() => void) | undefined;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
  await import('../../src/app/shortcuts');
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
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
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

describe('324차 랜드마크 — 실제 앱 상태마다 목록·규칙·랜드마크 밖 내용', () => {
  it('상태 일곱의 랜드마크 표(역할·이름·포함)가 같고 (나) main 하나·최상위 banner·contentinfo·같은 역할 이름, (다) 랜드마크 밖은 도구 막대뿐, (라) site-kit 상자와 겹침 0, (마) 언어를 따라옴', async () => {
    const t0 = Date.now();
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
    dispose = await installLocalization(root);
    const api = window.opencadApp!;
    const bad: string[] = [];
    const got: Record<string, { marks: string[]; outside: string[] }> = {};
    const notes: string[] = [];
    const look = async (state: string, wait = true): Promise<Scan> => {
      if (wait) await settle();
      const s = scan();
      got[state] = { marks: s.marks.filter((m) => !m.kit).map(row), outside: s.outside };
      bad.push(...rules(state, s));
      notes.push(`${state}: 랜드마크 ${s.marks.filter((m) => !m.kit && !m.inert).length}(inert ${s.marks.filter((m) => m.inert).length}) · 이름 없는 section ${s.bare} · 밖 ${s.outside.length}`);
      return s;
    };

    // S1 시작 화면
    await settle();
    await look('S1 시작 화면(문서 없음)');
    // S2 문서(패널 닫힘)
    expect(await app.openBuffer('l324.nc', new TextEncoder().encode(PROG).buffer as ArrayBuffer)).toBe(true);
    api.togglePanel(false);
    await look('S2 문서(패널 닫힘)');
    // S3 패널 · 코드 탭(찾기 묶음 role=search)
    api.togglePanel(true);
    api.setPanelTab('code');
    await until(() => !!root.querySelector('.panel-body .code-search'));
    await look('S3 패널 열림 · 코드 탭');

    // (라) site-kit 방문 통계 상자(게시 주소에서만 — analytics.ts controls()가 body 끝에 붙이는 aside 꼴)가 떠도 같은 역할 겹침 0
    const consent = document.createElement('aside');
    consent.id = 'opencad-analytics-choice';
    consent.setAttribute('aria-label', '방문 통계 설정');
    consent.append(Object.assign(document.createElement('p'), { textContent: '방문 통계' }), Object.assign(document.createElement('button'), { type: 'button', textContent: '허용' }));
    document.body.append(consent);
    const withKit = scan();
    const kitRows = withKit.marks.filter((m) => m.kit).map(row);
    if (JSON.stringify(kitRows) !== JSON.stringify(['complementary 「방문 통계 설정」'])) bad.push(`(라) site-kit 상자 랜드마크 ${JSON.stringify(kitRows)}(최상위 complementary 하나)`);
    bad.push(...rules('(라) S3 + site-kit 방문 통계 상자', withKit, true));
    if (withKit.outside.some((o) => o.includes('opencad-analytics-choice'))) bad.push('(라) site-kit 상자가 랜드마크 밖으로 셈됨');
    consent.remove();

    // (마) 언어를 바꾸면 이름이 따라옴(영어·중국어 — 네 언어 사전 값은 아래 it)
    for (const l of ['en', 'zh-CN'] as const) {
      document.querySelector<HTMLButtonElement>(`.language-list [data-language="${l}"]`)!.click();
      await until(() => document.documentElement.lang === l);
      await settle();
      const s = scan();
      const rows = s.marks.filter((m) => !m.kit).map(row);
      const want = PANEL_CODE.map((x) => x.split('문서 패널').join(translate('문서 패널', l)));
      if (JSON.stringify(rows) !== JSON.stringify(want)) bad.push(`(마) ${l}: 랜드마크 ${JSON.stringify(rows)} — 기대 ${JSON.stringify(want)}`);
      const tb = TOOLBAR.replace('보기 도구', translate('보기 도구', l));
      if (JSON.stringify(s.outside) !== JSON.stringify([tb])) bad.push(`(마) ${l}: 랜드마크 밖 ${JSON.stringify(s.outside)} — 기대 ${JSON.stringify([tb])}`);
      for (const m of s.marks) if (/[가-힣]/.test(m.name)) bad.push(`(마) ${l}: 랜드마크 이름에 한글 「${m.name}」`);
    }
    document.querySelector<HTMLButtonElement>('.language-list [data-language="ko"]')!.click();
    await until(() => document.documentElement.lang === 'ko');

    // S4 패널 · 정보 탭(묶음 section — 이름 없음, region 아님)
    api.setPanelTab('info');
    await until(() => !!root.querySelector('.panel-body section'));
    await look('S4 패널 열림 · 정보 탭');
    // S5 재생 중(패널 닫힘 — 3D 보기 아래 재생 띠)
    api.togglePanel(false);
    await settle();
    app.togglePlay();
    await look('S5 재생 중(패널 닫힘 — 재생 띠)');
    app.togglePlay();
    // S6 단면 상자(비모달 role=dialog — 도구 막대 안)
    const sec = root.querySelector<HTMLButtonElement>('.toolbar button[aria-haspopup="dialog"]')!;
    sec.click();
    await until(() => root.querySelector<HTMLElement>('.sec-pop')?.hidden === false);
    await look('S6 단면 상자(비모달 — 도구 막대 안)');
    sec.click();
    // S7 키보드 단축키 창(? 키 — 모달, 앱 뿌리의 다른 자식은 inert)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }));
    await until(() => !!document.querySelector('[role="dialog"][aria-modal="true"]'));
    await look('S7 키보드 단축키 창(모달)');
    document.querySelector<HTMLButtonElement>('.sc-close')!.click();
    await until(() => !document.querySelector('[role="dialog"][aria-modal="true"]'));

    // 스스로 확인(셈이 어김을 잡는지): 최상위 header 하나 더(banner 둘)·이름 없는 nav 둘·랜드마크 밖 글
    const probe = document.createElement('div');
    probe.innerHTML = '<header class="p324">제목</header><nav class="p324">가</nav><nav class="p324">나</nav><p class="p324">밖 글</p>';
    document.body.append(probe);
    const self = scan();
    const selfBad = rules('스스로 확인', self);
    probe.remove();
    const missed = ['banner 2개', 'navigation 2개의 이름 없음'].filter((k) => !selfBad.some((m) => m.includes(k)));
    if (!self.outside.includes('div')) missed.push('랜드마크 밖 글(div 묶음)');
    if (missed.length) bad.push(`스스로 확인 — 잡지 못함: ${missed.join(' · ')}`);

    console.info(`324차 랜드마크: ${notes.join(' / ')} · ${Date.now() - t0} ms`);
    expect.soft(got, '상태마다 랜드마크 표·랜드마크 밖 묶음').toEqual(TABLE);
    expect(bad, `랜드마크 어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(마) 랜드마크·묶음 이름이 네 언어 사전에 있고 한글이 없다', () => {
    const bad: string[] = [];
    for (const l of LANGS) {
      const d = catalogs[l] as Record<string, string>;
      for (const k of NAMES) {
        const v = d[k];
        if (!v) bad.push(`${l}: 「${k}」 값 없음`);
        else if (/[가-힣]/.test(v)) bad.push(`${l}: 「${k}」 값에 한글 「${v}」`);
      }
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });
});
