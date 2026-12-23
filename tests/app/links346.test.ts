// @vitest-environment jsdom
/**
 * 346차 (A) 링크·바깥으로 나가는 길 감사(WCAG 2.4.4 링크 목적·3.2.4 일관된 식별) — 번호(L·N·D)는 .runtime/r346/links-table.md와 같다.
 * 앞 차수: 313차 linkpurpose313(링크 목적·새 창 예고 판단 — 번역층 없이 한국어)·298차 standalone298(독립 창 링크 꼴)·261차 bfcache261(떠남·되살림 —
 * beforeunload 없음)·267차 export-name267(내려받기 이름 다듬기)·309차 bypass309(건너뛰기 링크). 이 파일은 번역층을 켠 실제 앱(한국어·영어 — 보통 탭·독립 창·문서)에서:
 *  ① 링크의 접근 이름 = 보이는 이름(대소문자까지 — 한 링크를 두 이름으로 부르지 않음), 비지 않고 목적 없는 낱말이 아니고 그 언어로 옮겨짐
 *  ② 같은 곳으로 가는 링크는 화면(보통 탭·독립 창·문서)마다 같은 이름, 소개 쪽(index.html)과 이름이 다른 짝은 판정 표(SAME_PLACE)뿐
 *  ③ 새 창 꼴은 표(WIN — 313·298차 판단: 예고 없는 새 창은 사용자 결정 거리)와 같고 새 창이면 rel noopener, 가는 곳은 표(DEST — 영어 화면은 그 언어 쪽)
 *  ④ 건너뛰기 링크는 번역층이 href를 앱 주소로 바꿔도 같은 쪽(경로)이고 누름을 막아 주소가 그대로 · 링크·주소를 바꾸는 길(location.*)·내려받기 자리는
 *     소스 글 표(NAV)와 같고 다시 읽기(location.reload — 연 문서를 잃음)는 모두 사용자가 누르는 「새로 고침」 단추(같은 일 같은 이름 — 261·298·299차 판단)
 *  ⑤ 그림 저장 내려받기 이름은 화면 언어와 상관없이 문서 이름 줄기 + .png(267차 다듬기), 내려받기 링크는 쪽에 붙지 않고 새 창 아님
 * 어긴 것은 목록 전체를 메시지로. 뷰어 코어는 가짜, 해석은 워커와 같은 길(parseForView), 기다림은 vi.waitUntil(조건·마감 — ci-guard 13번),
 * 앱이 받는 조각은 미리(5번), 시계는 useSimTimers·setupFiles(18·19번), 전역 가짜·번역층은 시험마다 되돌린다(340차).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
    toBlob(): Promise<Blob> {
      return Promise.resolve(new Blob(['png'], { type: 'image/png' }));
    }
  }
  return { FakeViewer };
});

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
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

import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI) 가드 꼴: 깎기 탭 장면 올리기 시계를 시험 끝에 비운다(이 파일은 깎기를 켜지 않는다 — 새 시험 파일은 맨 위에 둔다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
const HANGUL = /[가-힣]/;
const SA = '(display-mode: standalone)';
type Lang = 'ko' | 'en';
type Kind = 'skip' | 'tools' | 'repo';

// ───────────────────────── 판정 표 ─────────────────────────

/** src/app 코드 줄(주석 뺌)에서 링크·주소를 바꾸는 길·내려받기 꼴 → 파일별 수. 새 자리는 판정과 함께 표에(.runtime/r346/links-table.md) */
const NAV: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "h('a'": { 'app.ts': 3, 'set-sheet.ts': 1 }, // L1 OpenCAD 도구 · L2 GitHub · L3 본문으로 건너뛰기 · L5 인쇄하는 글의 첫 쪽에서 짝의 쪽으로(589차 — 글은 짝 이름, 화면에는 없음)
  // L1 독립 창만 · L2 늘(298·313차) · L4 다른 사이트 받기 실패의 「원래 주소 열기」(유입 ④-1 — window.open 새 창, noopener: 그 사이트에서 파일을 내려받는 길 — 예고 없는 새 창은 313차 판단과 같은 결정 거리)
  "'_blank'": { 'app.ts': 3 },
  "'noopener'": { 'app.ts': 3 },
  'location.reload()': { 'app.ts': 2, 'dom.ts': 1 }, // N1 독립 창 설정 메뉴 · N2 새 판 알림 · N3 조각 받기 실패 — 모두 「새로 고침」 단추
  // N4 한 번 쓰는 물음 걷기 · N5 언어 바꿈 · N6 다른 사이트 확인 창 취소의 ?open 걷기(유입 ④-1) — 탐색 아님(연 문서·시작 화면 그대로)
  // N7 다른 문서를 연 뒤 시작 인자(open·demo·sample) 걷기(500차 syncStartArgs — 지금 기록 항목만 고침, 탐색 아님) 2 → 3
  'history.replaceState(': { 'app.ts': 3, 'i18n.ts': 1 },
  '.download =': { 'app.ts': 1, 'export-data.ts': 1, 'share-file.ts': 1 }, // D1 그림 저장(267차 safeFileName) · D2 공유용 HTML 저장(유입 ④-2 — 같은 다듬기) · D3 표 CSV·STL(574차 — 같은 다듬기)
  'window.open(': { 'app.ts': 1 }, // L4(위 '_blank')
  'location.assign(': {},
  'location.replace(': {},
  'location.href =': {},
  'mailto:': {},
};
/** ③ 새 창 꼴 [보통 탭, 독립 창] — 497차부터 새 창이면 이름 끝에 예고(WCAG 기법 G201 보기 1 — 313차의 사용자 결정 거리를 풂) */
const WIN: Readonly<Record<Kind, readonly [boolean, boolean]>> = { skip: [false, false], tools: [false, true], repo: [true, true] };
/** 497차: 새 창 링크의 이름 끝 예고(화면 언어마다) — ① 보이는 이름·② 같은 곳 같은 이름은 이 예고를 뺀 앞머리로 견준다(보이는 글이 이름 앞머리 — 2.5.3) */
const NOTICE: Readonly<Record<Lang, string>> = { ko: '(새 창)', en: ' (opens in a new window)' };
/** ③ 가는 곳(화면 언어마다 — 같은 사이트 쪽은 번역층이 그 언어 쪽으로) */
const DEST: Readonly<Record<Lang, Readonly<Record<'tools' | 'repo', string>>>> = {
  ko: { tools: 'https://gyutae-kim.github.io/opencad', repo: 'https://github.com/GyuTae-Kim/opencad-nc' },
  en: { tools: 'https://gyutae-kim.github.io/en/opencad', repo: 'https://github.com/GyuTae-Kim/opencad-nc' },
};
/** ② 소개 쪽(index.html — 앱이 서기 전·스크립트 없음)과 앱이 같은 곳에 다른 이름을 단 짝 [가는 곳, 앱 이름, 소개 이름, 판정] */
const SAME_PLACE: readonly (readonly [string, string, string, string])[] = [
  [
    'https://gyutae-kim.github.io/opencad',
    'OpenCAD 도구',
    'OpenCAD 도구 목록',
    'N6 둠 — 같은 머리(「OpenCAD 도구」)에 소개 쪽만 「목록」을 붙인 꼴로 같은 것으로 알아봄, 두 화면이 함께 뜨지 않음(앱이 서면 소개를 바꿈), 소개 글은 사이트 키트 정적 소개 꼴',
  ],
];
/** 글만으로 가는 곳을 모르는 낱말(이름 전체가 이것뿐이면 어김) — 313차 꼴의 줄임 */
const VAGUE = /^(?:여기|이곳|자세히|더 보기|링크|클릭|보기|here|click here|more|read more|learn more|details|link|https?:\/\/\S*)$/i;

// ───────────────────────── 셈 ─────────────────────────

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
/** 보이는 글(svg·aria-hidden 빼고) */
function textOf(n: Node): string {
  let s = '';
  for (const k of n.childNodes) {
    if (k.nodeType === 3) s += k.nodeValue ?? '';
    else if (k.nodeType === 1) {
      const e = k as Element;
      if (e.localName !== 'svg' && e.getAttribute('aria-hidden') !== 'true') s += ` ${textOf(e)} `;
    }
  }
  return s;
}
/** 접근 이름(aria-label → 글 → title) */
const accName = (el: Element): string => clean(el.getAttribute('aria-label') ?? '') || clean(textOf(el)) || clean(el.getAttribute('title') ?? '');
const kind = (a: HTMLAnchorElement): Kind | string => {
  const raw = a.getAttribute('href') ?? '';
  return a.classList.contains('skip-link') ? 'skip' : /^https:\/\/github\.com\//.test(raw) ? 'repo' : /^https:\/\/gyutae-kim\.github\.io\//.test(raw) ? 'tools' : `표 밖(${raw})`;
};
const links = (): HTMLAnchorElement[] => [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) => !a.closest('[hidden], [inert], [aria-hidden="true"]'));
const settled = (lang: Lang): boolean => lang === 'ko' || links().every((a) => !HANGUL.test(accName(a) + textOf(a)));

const CODE = readdirSync(join(ROOT, 'src/app'))
  .filter((f) => f.endsWith('.ts'))
  .sort()
  .map((f) => [f, read(`src/app/${f}`).split('\n').filter((l) => !COMMENT.test(l))] as const);
const INTRO = [...read('index.html').matchAll(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1]!, clean(m[2]!.replace(/<[^>]+>/g, ''))] as const);

/** 지금 화면의 링크마다 ①②③ — 어긴 것은 bad에, 이름은 names(언어·가는 곳 → 이름들)에 */
function audit(state: string, lang: Lang, alone: boolean, bad: string[], names: Map<string, Set<string>>): void {
  const all = links();
  const kinds = all.map(kind).sort().join(' ');
  if (kinds !== 'repo skip tools') bad.push(`${state}: 링크 「${kinds}」 — 표(L1~L3) 밖·빠짐`);
  for (const a of all) {
    const k = kind(a) as Kind;
    const name = accName(a);
    const shown = clean(textOf(a));
    const href = new URL(a.getAttribute('href')!, document.baseURI).href;
    const at = `${state} ${k} 「${name}」`;
    if (!name || VAGUE.test(name) || (lang !== 'ko' && HANGUL.test(name + shown))) bad.push(`① ${at} — 이름 없음·목적 없는 낱말·옮겨지지 않음(보이는 「${shown}」)`);
    const blank = a.getAttribute('target') === '_blank';
    // 497차: 새 창이면 이름 끝에 예고가 있어야 하고(G201), 견줌은 예고를 뺀 앞머리로
    if (blank && !name.endsWith(NOTICE[lang])) bad.push(`③ ${at} 새 창인데 이름 끝에 예고 「${NOTICE[lang]}」 없음`);
    const base = blank && name.endsWith(NOTICE[lang]) ? name.slice(0, -NOTICE[lang].length) : name;
    if (shown && base !== shown) bad.push(`① ${at} ≠ 보이는 이름 「${shown}」 — 한 링크를 두 이름으로`);
    if (k !== 'skip') names.set(`${lang} ${href}`, (names.get(`${lang} ${href}`) ?? new Set<string>()).add(base));
    const want = WIN[k]?.[alone ? 1 : 0];
    if (blank !== want) bad.push(`③ ${at} 새 창 ${blank}(표 ${want})`);
    if (blank && !/\bnoopener\b/.test(a.getAttribute('rel') ?? '')) bad.push(`③ ${at} 새 창인데 rel noopener 없음`);
    if (k !== 'skip' && href !== DEST[lang][k]) bad.push(`③ ${at} → ${href}(표 ${DEST[lang][k]})`);
  }
}
/** ④ 건너뛰기 링크: 같은 쪽(경로) · 누름을 막아 주소 그대로 — 번역층이 바꾼 href 글을 돌려준다 */
function skipLink(state: string, bad: string[]): string {
  const a = document.querySelector<HTMLAnchorElement>('a.skip-link')!;
  const raw = a.getAttribute('href')!;
  const to = new URL(raw, document.baseURI);
  if (to.origin + to.pathname !== location.origin + location.pathname) bad.push(`④ ${state} 건너뛰기 href 「${raw}」 — 다른 쪽(${location.pathname})`);
  const before = location.href;
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
  a.dispatchEvent(ev);
  if (!ev.defaultPrevented || location.href !== before) bad.push(`④ ${state} 건너뛰기 누름이 주소를 바꿈(${before} → ${location.href})`);
  return raw;
}

// ───────────────────────── 앱 ─────────────────────────

const PROG = new TextEncoder().encode(['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F600', 'G1 X10', 'G0 Z5', 'M30', ''].join('\n'));
/** ⑤ 문서 이름(운영 체제가 못 쓰는 글자 셋) → 내려받기 이름 */
const DOC = 'a<b>:c.nc';
const PNG = 'a_b__c.png';
const URL_START = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
};
const clicks: { download: string; connected: boolean; target: string; href: string }[] = [];
let made = 0;
let dispose: (() => void) | undefined;

async function mount(lang: Lang, alone: boolean): Promise<NcViewerApp> {
  dispose?.();
  dispose = undefined;
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: alone && q === SA, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
  history.replaceState(null, '', lang === 'ko' ? '/opencad-nc/' : `/opencad-nc/${lang}/`);
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
  dispose = await installLocalization(root);
  await vi.waitUntil(() => document.documentElement.lang === lang && app.state().ready && settled(lang), { timeout: 3000, interval: 5 });
  return app;
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => `blob:${location.origin}/${++made}` });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement): void {
    clicks.push({ download: this.download, connected: this.isConnected, target: this.target, href: this.href });
  });
  clicks.length = 0;
  localStorage.clear();
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = URL_START[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('346차 링크·바깥으로 나가는 길(WCAG 2.4.4·3.2.4)', () => {
  it('소스 글: 링크·주소를 바꾸는 길·내려받기 자리가 표(NAV)와 같고, 다시 읽기(location.reload)는 모두 「새로 고침」 단추 줄', () => {
    const bad: string[] = [];
    for (const [pat, want] of Object.entries(NAV)) {
      const got: Record<string, number> = {};
      for (const [f, lines] of CODE) {
        const n = lines.reduce((s, l) => s + l.split(pat).length - 1, 0);
        if (n) got[f] = n;
      }
      if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`「${pat}」 ${JSON.stringify(got)} — 표 ${JSON.stringify(want)}(새 자리는 판정과 함께 표에)`);
    }
    for (const [f, lines] of CODE) for (const l of lines) if (l.includes('location.reload()') && !l.includes("'새로 고침'")) bad.push(`N ${f}: 다시 읽기 줄에 「새로 고침」 단추 이름이 없음 — ${clean(l).slice(0, 90)}`);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('실제 앱(한국어·영어 — 보통 탭·독립 창·문서): ① 이름 = 보이는 이름 ② 같은 곳 같은 이름·소개 쪽 짝 ③ 새 창·noopener·가는 곳 ④ 건너뛰기 같은 쪽 ⑤ 내려받기 이름', async () => {
    const bad: string[] = [];
    const names = new Map<string, Set<string>>();
    const skips: string[] = [];
    for (const lang of ['ko', 'en'] as const) {
      for (const alone of [false, true]) {
        const app = await mount(lang, alone);
        const state = `${lang} ${alone ? '독립 창' : '보통 탭'}`;
        audit(state, lang, alone, bad, names);
        skips.push(`${state} ${skipLink(state, bad).replace(location.origin, '')}`);
        if (alone) continue;
        // 문서를 연 뒤(제목 막대 그대로) · ⑤ 그림 저장
        if (!(await app.openBuffer(DOC, PROG.slice().buffer as ArrayBuffer))) bad.push(`${state}: 문서를 열지 못함`);
        await vi.waitUntil(() => app.state().parsed && !app.state().busy, { timeout: 3000, interval: 5 });
        audit(`${state} 문서`, lang, alone, bad, names);
        const before = clicks.length;
        await app.savePng();
        const got = clicks.slice(before);
        if (got.length !== 1) bad.push(`⑤ ${state}: 내려받기 ${got.length}번(1)`);
        for (const c of got) {
          if (c.download !== PNG) bad.push(`⑤ ${state}: 내려받기 이름 「${c.download}」(「${PNG}」 — 문서 이름 줄기 + .png, 화면 언어와 상관없이)`);
          if (c.connected || c.target || !c.href.startsWith('blob:')) bad.push(`⑤ ${state}: 내려받기 링크 쪽에 붙음 ${c.connected}·target 「${c.target}」·href ${c.href}`);
        }
      }
    }
    // ② 한 언어 안에서 같은 곳은 같은 이름(화면 — 보통 탭·독립 창·문서)
    for (const [where, set] of names) if (set.size !== 1) bad.push(`② ${where}: 이름 ${[...set].map((n) => `「${n}」`).join(' · ')} — 같은 곳에 다른 이름`);
    // ② 소개 쪽(한국어)과 앱: 같은 곳의 이름이 다르면 판정 표의 짝이어야 · 표의 짝은 지금도 있어야
    const pairs: string[] = [];
    for (const [href, text] of INTRO) {
      const app = names.get(`ko ${href}`);
      if (app) for (const n of app) if (n !== text) pairs.push(`${href}|${n}|${text}`);
    }
    const table = SAME_PLACE.map(([h, a, i]) => `${h}|${a}|${i}`);
    for (const p of pairs) if (!table.includes(p)) bad.push(`② 소개 쪽과 앱이 같은 곳에 다른 이름 ${p} — 판정 표(SAME_PLACE) 밖`);
    for (const p of table) if (!pairs.includes(p)) bad.push(`② 판정 표의 짝 ${p}이 지금 없음 — 표를 고친다`);
    // ④ 번역층이 바꾼 건너뛰기 href(같은 쪽 — 판정 표 D2 기록): 언어 쪽 경로 + #
    const wantSkips = ['ko 보통 탭 /opencad-nc/#', 'ko 독립 창 /opencad-nc/#', 'en 보통 탭 /opencad-nc/en/#', 'en 독립 창 /opencad-nc/en/#'];
    if (JSON.stringify(skips) !== JSON.stringify(wantSkips)) bad.push(`④ 건너뛰기 href ${JSON.stringify(skips)} — 표 ${JSON.stringify(wantSkips)}`);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('셈이 어김을 잡는다(스스로 확인): 이름 ≠ 보이는 이름·목적 없는 낱말·표와 다른 새 창·noopener 없음·표 밖 링크·다른 쪽 건너뛰기', () => {
    document.body.innerHTML =
      '<a class="skip-link" href="https://x.test/other/">본문으로 건너뛰기</a>' +
      '<a href="https://gyutae-kim.github.io/opencad" aria-label="OpenCAD tools" target="_blank"><span>OpenCAD Tools</span></a>' +
      '<a href="https://github.com/GyuTae-Kim/opencad-nc">여기</a>' +
      '<a href="https://y.test/">도움말</a>';
    // 누름 기본 동작(탐색)은 막아 둔다 — 여기서는 href 꼴만 본다
    document.querySelector('a.skip-link')!.addEventListener('click', (ev) => ev.preventDefault());
    const bad: string[] = [];
    audit('스스로', 'ko', false, bad, new Map());
    skipLink('스스로', bad);
    const count: Record<string, number> = {};
    for (const b of bad) count[/^[①③④]/.test(b) ? b[0]! : '기타'] = (count[/^[①③④]/.test(b) ? b[0]! : '기타'] ?? 0) + 1;
    // ③ 여섯: 497차 「새 창인데 이름 끝에 예고 없음」(도구 링크 — 새 창·이름 「OpenCAD tools」)이 더해짐
    expect(count, bad.join('\n')).toEqual({ '①': 2, '③': 6, '④': 1, 기타: 1 });
  });
});
