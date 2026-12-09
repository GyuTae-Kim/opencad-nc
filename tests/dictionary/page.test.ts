/**
 * G코드 사전 쪽(gcode-dictionary/index.html + 빌드가 채우는 표 — tools/gcode-page.mjs, 자료 site/gcode/codes.json).
 *  가) 쪽 DOM: 코드마다 줄 하나(id — #G02·#hh-CC·#sie-CYCLE81), 요약 표의 쪽 안 링크, 재생 링크는 예제가 있는 코드에만 ../?demo=<예제 id> 꼴로,
 *      제어기·갈래 목록·찾기 칸(스크립트가 켤 때까지 숨김)·알림 글, 광고 자리 하나(요약 표 뒤), 끝 줄의 NC 뷰어 열기(../)
 *  나) 찾기 칸(src/dictionary/search.ts): 코드는 앞부터(두 글자부터는 안에 들어 있어도), 이름·하는 일은 두 글자부터 — 맞는 줄이 없는 갈래·제어기는 숨기고 상태 칸에 수,
 *      쪽 안 링크는 #id로
 *  다) 번역: 정적 글 마디·속성과 쪽 사이트 정보는 네 사전에 있고(수를 끼운 소개·「{0} 예제 재생」은 틀 열쇠), 공용 빌드 번역기로 옮긴 다른 언어 쪽에
 *      한국어가 남지 않으며 코드 칸은 그대로, 쪽 안 링크는 그 쪽 언어 주소 + #id, 재생·뷰어 링크는 앱의 그 언어 주소(검색 글 그대로)로 간다
 *  라) 휴대폰 폭: 표 설명 칸을 줄바꿈 막지 않고(nowrap은 재생 링크만), 끊을 자리 없는 글은 overflow-wrap: anywhere
 * node 환경에서 jsdom 문서를 따로 만든다(사이트 설정의 앱 정보 원본 읽기 — tools/site.mjs manifest.source — 는 file: 주소라 jsdom 환경에서 읽지 못한다).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localizeHtml } from 'opencad-site-kit/i18n/localization-plugin';
import { translate } from '../../site/i18n.mjs';
import { site } from '../../tools/site.mjs';
import { allCodes, renderGcodePage, type GcodePageData } from '../../tools/gcode-page.mjs';
import { localAnchors, mountSearch, rowMatches } from '../../src/dictionary/search';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const read = (p: string): string => readFileSync(join(process.cwd(), p), 'utf8');
const DATA: GcodePageData = JSON.parse(read('site/gcode/codes.json'));
const TEMPLATE = read('gcode-dictionary/index.html');
const HTML = renderGcodePage(TEMPLATE, DATA);
const PAGE = site.pages.find((p) => p.path === 'gcode-dictionary/')!;
const LANGS = ['en', 'ja', 'zh-CN', 'de'] as const;
const HANGUL = /[가-힣]/;
const normalize = (s: string): string => s.replace(/\s+/g, ' ').trim();
const load = (lang: string): Record<string, string> => JSON.parse(read(`site/locales/${lang}.json`));
const CODES = allCodes(DATA);
/** 쪽 HTML의 body(스크립트·언어 줄 뺌) */
const body = (html: string): HTMLElement => {
  const b = new JSDOM(html).window.document.body as HTMLElement;
  b.querySelectorAll('script, [data-static-languages]').forEach((el: Element) => el.remove());
  return b;
};

describe('가) 쪽 DOM', () => {
  const doc = body(HTML).ownerDocument as Document;

  it('빌드 자리 셋을 모두 채웠고, 코드마다 줄 하나(id 겹침 없음) — 코드 칸·이름·하는 일(+덧붙임)', () => {
    expect(TEMPLATE.match(/<!-- gcode-dictionary:(?:count|top|list) -->/g)).toHaveLength(3);
    expect(HTML).not.toContain('<!-- gcode-dictionary:');
    const rows = [...doc.querySelectorAll<HTMLTableRowElement>('.gc-cat tbody tr')];
    expect(rows.map((r) => r.id)).toEqual(CODES.map((c) => c.id));
    expect(new Set(rows.map((r) => r.id)).size).toBe(DATA.count);
    for (const [id, code] of [['G02', 'G02'], ['hh-CC', 'CC'], ['sie-CYCLE81', 'CYCLE81'], ['G54', 'G54~G59'], ['hh-200', 'CYCL DEF 200']])
      expect(doc.getElementById(id)?.querySelector('th code')?.textContent, id).toBe(code);
    const g02 = doc.getElementById('G02') as HTMLTableRowElement;
    expect(g02.cells[1]!.textContent).toBe('원호 보간(시계 방향)');
    expect(g02.querySelector('.gc-note')?.textContent).toContain('완전한 원은 I·J·K로 씁니다');
    expect(g02.dataset.keys).toBe('G2');
    expect(doc.getElementById('G54')!.dataset.keys).toBe('G54 G55 G56 G57 G58 G59');
    expect(doc.querySelector('.gc-intro')!.textContent).toContain(`코드 ${DATA.count}개`);
  });

  it('재생 링크는 예제가 있는 코드 줄에만 ../?demo=<예제 id>로, 이름(aria-label)에 코드와 보이는 글 「재생」', () => {
    const fails: string[] = [];
    for (const c of CODES) {
      const tr = doc.getElementById(c.id)!;
      const a = tr.querySelector<HTMLAnchorElement>('a.gc-play');
      if (!!c.demo !== !!a) fails.push(`${c.id}: 예제 ${c.demo} · 링크 ${!!a}`);
      if (a && a.getAttribute('href') !== `../?demo=${c.demo}`) fails.push(`${c.id}: ${a.getAttribute('href')}`);
      if (a && (a.getAttribute('aria-label') !== `${c.code} 예제 재생` || a.textContent !== '재생')) fails.push(`${c.id}: 이름 ${a.getAttribute('aria-label')}`);
    }
    expect(fails).toEqual([]);
    // 재생 칸이 없는 갈래는 그 칸을 두지 않는다
    for (const s of doc.querySelectorAll<HTMLElement>('.gc-cat')) {
      const any = !!s.querySelector('a.gc-play');
      expect(s.querySelectorAll('thead th').length, s.id).toBe(any ? 4 : 3);
    }
  });

  it('요약 표: 코드 → 쪽 안 링크 ./#id(그 줄이 있다) · 이름 · 재생, 광고 자리 하나가 요약 절 뒤·제어기별 절 앞', () => {
    const rows = [...doc.querySelectorAll<HTMLTableRowElement>('.gc-top tbody tr')];
    expect(rows.map((r) => r.querySelector('th a')?.getAttribute('href'))).toEqual(DATA.top.map((id) => `./#${id}`));
    for (const id of DATA.top) expect(doc.getElementById(id), id).not.toBeNull();
    expect(doc.querySelector('.gc-top')!.getAttribute('aria-labelledby')).toBe('gc-top-title');
    const ad = doc.querySelectorAll('#gc-ad');
    expect(ad).toHaveLength(1);
    expect(ad[0]!.previousElementSibling?.querySelector('#gc-top-title')).not.toBeNull();
    expect(ad[0]!.nextElementSibling?.querySelector('#gc-search')).not.toBeNull();
  });

  it('제어기·갈래 목록은 ./#ctrl-…·./#cat-… 링크(그 절이 있다), 절마다 제목과 표 이름이 이어지고 찾기 칸은 숨긴 채 알림 글 둘', () => {
    const links = [...doc.querySelectorAll<HTMLAnchorElement>('.gc-cats a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(DATA.controllers.flatMap((c) => [`./#ctrl-${c.id}`, ...c.groups.map((g) => `./#cat-${c.id}-${g.id}`)]));
    for (const c of DATA.controllers)
      for (const g of c.groups) {
        const id = `cat-${c.id}-${g.id}`;
        const s = doc.getElementById(id)!;
        expect(s.getAttribute('aria-labelledby')).toBe(`${id}-title`);
        expect(s.querySelector('table')!.getAttribute('aria-labelledby')).toBe(`${id}-title`);
        expect(doc.getElementById(`${id}-title`)!.textContent).toBe(`${g.title} ${g.codes.length}`);
      }
    const box = doc.getElementById('gc-search')!;
    expect([box.hidden, box.getAttribute('role')]).toEqual([true, 'search']);
    expect(doc.getElementById('gc-q')!.getAttribute('type')).toBe('search');
    expect(doc.getElementById('gc-count')!.getAttribute('role')).toBe('status');
    expect(doc.getElementById('gc-msg-found')!.textContent).toBe('찾은 코드 {0}개');
    expect(doc.getElementById('gc-msg-none')!.hidden).toBe(true);
  });

  it('끝 줄과 머리 줄: NC 뷰어 열기(../)·도구 목록·포트폴리오, 머리 정보 자리 하나와 앱 뿌리 파일(../)', () => {
    const hrefs = [...doc.querySelectorAll('footer a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['../', 'https://gyutae-kim.github.io/opencad', 'https://gyutae-kim.github.io/', 'https://github.com/GyuTae-Kim/opencad-nc']);
    expect(doc.querySelector('.gc-brand')!.getAttribute('href')).toBe('../');
    expect(TEMPLATE.match(/<!-- site-metadata -->/g)).toHaveLength(1);
    expect(TEMPLATE).toContain('href="../favicon.svg"');
    // 앱 정보 링크는 검색 정보 자리에 언어별로 들어간다(links: 'metadata') — 쪽 HTML에 따로 두지 않는다
    expect(TEMPLATE).not.toContain('rel="manifest"');
  });
});

describe('나) 찾기 칸', () => {
  it('줄 맞추기: 코드는 앞부터(대소문자 무시), 두 글자부터는 코드 안에서도 · 이름·하는 일은 로마자·숫자면 두 글자부터, 한글·한자는 한 글자부터', () => {
    const row = { keys: ['G83'], text: '펙 드릴링 사이클(깊은 구멍)' };
    expect(rowMatches(row, '')).toBe(true);
    expect(rowMatches(row, 'g')).toBe(true);
    expect(rowMatches(row, 'g8')).toBe(true);
    expect(rowMatches(row, '83')).toBe(true);
    expect(rowMatches(row, '8')).toBe(false);
    expect(rowMatches(row, '드릴')).toBe(true);
    expect(rowMatches(row, '드')).toBe(true);
    expect(rowMatches(row, '탭')).toBe(false);
    expect(rowMatches({ keys: ['G84'], text: '탭핑 사이클' }, '탭')).toBe(true);
    expect(rowMatches({ keys: ['M08'], text: 'flood coolant' }, 'f')).toBe(false);
    expect(rowMatches({ keys: ['hh-252'], text: '円形ポケット' }, '円')).toBe(true);
    expect(rowMatches({ keys: ['CYCLE83'], text: '' }, '83')).toBe(true);
    expect(rowMatches({ keys: ['G00', 'G0'], text: '' }, 'g0')).toBe(true);
    expect(rowMatches({ keys: ['M03', 'M3'], text: '' }, 'm3')).toBe(true);
  });

  it('입력하면 맞는 줄만, 맞는 줄이 없는 갈래·제어기는 숨기고 상태 칸에 찾은 수 · 없으면 알림 · 지우면 모두', () => {
    const doc = new JSDOM(HTML).window.document as Document;
    const root = doc.getElementById('app')!;
    mountSearch(root);
    const input = doc.getElementById('gc-q') as HTMLInputElement;
    const status = doc.getElementById('gc-count')!;
    const shown = (): string[] => [...doc.querySelectorAll<HTMLTableRowElement>('.gc-cat tbody tr')].filter((tr) => !tr.hidden).map((tr) => tr.id);
    const type = (v: string): void => {
      input.value = v;
      input.dispatchEvent(new doc.defaultView!.Event('input'));
    };
    expect(doc.getElementById('gc-search')!.hidden).toBe(false);
    type('G8');
    expect(shown()).toEqual(expect.arrayContaining(['G80', 'G81', 'G83', 'G89']));
    expect(shown()).not.toContain('G01');
    expect(status.textContent).toBe(`찾은 코드 ${shown().length}개`);
    type('g55');
    expect(shown()).toEqual(['G54', 'sie-G54']);
    expect(doc.getElementById('ctrl-hh')!.hidden).toBe(true);
    type('83');
    expect(shown()).toEqual(expect.arrayContaining(['G83', 'sie-CYCLE83']));
    type('탭핑');
    expect(shown()).toEqual(expect.arrayContaining(['G84', 'hh-206', 'sie-CYCLE840']));
    type('탭');
    expect(shown()).toEqual(expect.arrayContaining(['G74', 'G84', 'hh-206', 'hh-207', 'sie-CYCLE84']));
    type('zzzz');
    expect(shown()).toEqual([]);
    expect(status.textContent).toBe('찾는 코드가 없습니다. 다른 코드나 낱말로 찾아 보세요.');
    expect([...doc.querySelectorAll<HTMLElement>('.gc-ctrl')].every((s) => s.hidden)).toBe(true);
    type('');
    expect(shown()).toHaveLength(DATA.count);
    expect(status.textContent).toBe('');
  });

  it('쪽 안 링크: 지금 쪽과 같은 쪽이면 #id만 남긴다(검색 글·index.html을 지킨다), 재생 링크는 그대로', () => {
    const doc = new JSDOM(HTML, { url: 'https://gyutae-kim.github.io/opencad-nc/gcode-dictionary/index.html?utm_source=x' }).window.document as Document;
    localAnchors(doc, new URL(doc.URL));
    expect(doc.querySelector('.gc-top th a')!.getAttribute('href')).toBe(`#${DATA.top[0]}`);
    expect(doc.querySelector('.gc-cats a')!.getAttribute('href')).toBe('#ctrl-iso');
    expect(doc.querySelector('a.gc-play')!.getAttribute('href')).toBe('../?demo=g00-g01');
  });
});

describe('다) 번역', () => {
  /** body의 한국어 글 마디·번역기가 옮기는 속성 */
  const messages = ((): string[] => {
    const b = body(HTML);
    const out = new Set<string>();
    const walk = b.ownerDocument.createTreeWalker(b, 4);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const t = normalize(n.nodeValue ?? '');
      if (HANGUL.test(t)) out.add(t);
    }
    b.querySelectorAll('*').forEach((el: Element) => {
      for (const a of ['alt', 'title', 'aria-label', 'placeholder']) {
        const v = el.getAttribute(a);
        if (v && HANGUL.test(v)) out.add(normalize(v));
      }
    });
    return [...out];
  })();
  const own = JSON.parse(read('site/pages/gcode-dictionary.json'));
  const metaTexts = [PAGE.name, ...JSON.stringify(own).match(/"(?:[^"\\]|\\.)*"/g)!.map((q) => JSON.parse(q) as string)].filter((t) => HANGUL.test(t));

  it('정적 글 마디·속성·쪽 사이트 정보는 네 사전의 통째 열쇠다(수를 끼운 소개·「코드 예제 재생」은 틀 열쇠 {0})', () => {
    expect(messages.length).toBeGreaterThan(400);
    const lead = normalize(TEMPLATE.match(/<p class="gc-intro">([\s\S]*?)<\/p>/)![1]!.replace('<!-- gcode-dictionary:count -->', '{0}'));
    const templates = (m: string): string => (/ 예제 재생$/.test(m) ? '{0} 예제 재생' : m.includes(`코드 ${DATA.count}개`) ? lead : m);
    const missing = LANGS.flatMap((l) => {
      const d = load(l);
      return [...new Set([...messages, ...metaTexts].map(templates))].filter((m) => !d[m]).map((m) => `${l}: ${m}`);
    });
    expect(missing).toEqual([]);
    expect(Object.keys(own).sort()).toEqual(['application', 'description', 'title']);
    expect(own.application.applicationCategory).toBe('ReferenceApplication');
    expect(PAGE.name).toBe('G코드 사전');
    expect(PAGE.url).toBe('https://gyutae-kim.github.io/opencad-nc/gcode-dictionary/');
    // 중국어는 현지 검색어(G代码大全)로
    expect(translate(own.title, 'zh-CN')).toContain('G代码大全');
  });

  it('공용 번역기로 옮긴 다른 언어 쪽: 한국어가 남지 않고 코드 칸은 그대로, 쪽 안 링크는 그 쪽 언어 주소 + #id, 재생·뷰어 링크는 앱의 그 언어 주소', () => {
    const built = HTML.replace('<!-- site-metadata -->', `<!-- localized-metadata:start -->${site.renderMetadata('ko', PAGE)}<!-- localized-metadata:end -->`);
    const codeText = (d: Document): string[] => [...d.querySelectorAll('.gc-cat tbody th code')].map((c) => c.textContent ?? '');
    const ko = codeText(new JSDOM(built).window.document);
    for (const l of LANGS) {
      const doc = new JSDOM(localizeHtml(built, l, site, PAGE)).window.document as Document;
      const app = `https://gyutae-kim.github.io/opencad-nc/${l}/`;
      expect(codeText(doc), l).toEqual(ko);
      expect(doc.querySelector('.gc-top th a')!.getAttribute('href'), l).toBe(`${PAGE.url}${l}/#${DATA.top[0]}`);
      expect(doc.querySelector('.gc-cats a')!.getAttribute('href'), l).toBe(`${PAGE.url}${l}/#ctrl-iso`);
      const plays = [...doc.querySelectorAll('.gc-cat a.gc-play')].map((a) => a.getAttribute('href'));
      expect(plays.length, l).toBe(CODES.filter((c) => c.demo).length);
      expect(plays.every((h) => h!.startsWith(`${app}?demo=`)), l).toBe(true);
      expect(doc.getElementById('G02')!.querySelector('a.gc-play')!.getAttribute('aria-label'), l).toBe(translate('{0} 예제 재생', l).replace('{0}', 'G02'));
      // 보이는 글 「재생」이 접근 이름 안에 든다(WCAG 2.5.3 — 그 언어로도)
      expect(translate('{0} 예제 재생', l), l).toContain(translate('재생', l));
      expect([...doc.querySelectorAll('a')].filter((a) => a.getAttribute('href') === app).length, l).toBe((TEMPLATE.match(/href="\.\.\/"/g) ?? []).length);
      const b = doc.body;
      b.querySelectorAll('script, [data-static-languages]').forEach((el: Element) => el.remove());
      const attrs = [...b.querySelectorAll('[aria-label], [placeholder], [title]')].flatMap((el) => ['aria-label', 'placeholder', 'title'].map((a) => el.getAttribute(a) ?? ''));
      const left = [b.textContent ?? '', ...attrs].join('\n').split('\n').filter((line) => HANGUL.test(line));
      expect(left, l).toEqual([]);
      expect(doc.title, l).not.toMatch(HANGUL);
      expect(doc.querySelector('meta[name="description"]')!.getAttribute('content'), l).not.toMatch(HANGUL);
      expect(doc.querySelector('link[rel="canonical"]')!.getAttribute('href'), l).toBe(`${PAGE.url}${l}/`);
      const ld = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!);
      expect(JSON.stringify(ld), l).not.toMatch(HANGUL);
      expect(ld['@graph'][0]['@type'], l).toBe('WebApplication');
    }
  });

  it('앱 첫 화면의 정적 도구 줄 「도구: G코드 사전」은 앱 뿌리 기준 주소(언어 쪽은 그 언어 도구 주소로)', () => {
    const index = read('index.html');
    expect(index).toContain('<p>도구: <a href="gcode-dictionary/">G코드 사전</a></p>');
    for (const l of LANGS) {
      const doc = new JSDOM(localizeHtml(index, l, site)).window.document as Document;
      const a = [...doc.querySelectorAll('a')].find((x) => x.textContent === translate('G코드 사전', l))!;
      expect(a.getAttribute('href'), l).toBe(`${PAGE.url}${l}/`);
    }
  });
});

describe('라) 휴대폰 폭에서 표가 넘치지 않는 CSS', () => {
  const css = read('src/dictionary/dictionary.css').replace(/\/\*[\s\S]*?\*\//g, '');
  it('줄바꿈을 막는 것은 머리 칸·코드 칸(넓은 화면)·재생 링크뿐, 휴대폰 폭에서는 코드 칸도 풀고 설명 칸은 끊을 자리 없는 글도 줄을 바꾼다', () => {
    const nowrap = [...css.matchAll(/([^{}]+)\{[^}]*white-space:\s*nowrap[^}]*\}/g)].map((m) => m[1]!.trim());
    expect(nowrap.filter((s) => /\btd\b|last-child/.test(s))).toEqual([]);
    expect(css).toMatch(/\.gc-play\s*\{\s*white-space:\s*nowrap;\s*\}/);
    expect(css).toMatch(/\.gc-main\s*\{[^}]*overflow-wrap:\s*anywhere/);
    const phone = css.slice(css.indexOf('@media (max-width: 600px)'));
    expect(phone).toMatch(/\.gc-table tbody th\s*\{[^}]*white-space:\s*normal;[^}]*overflow-wrap:\s*anywhere/);
    expect(phone).toMatch(/\.gc-table td\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });
});
