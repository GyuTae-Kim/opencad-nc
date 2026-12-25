import { createLanguageMenu } from 'opencad-site-kit/i18n/language-menu';
import { VIEW_LABELS } from 'opencad-viewer3d/camera';
/** Localize only presentation DOM. CAD data, input values and command keys stay intact. */
import { catalogs, currentLanguage, languages, languageUrl, metadataForLanguage, registerCatalog, sourceMessage, translate } from '../../site/i18n-core.mjs';
// 212차: 사전 조각을 받지 못한 알림(dom.ts — 둘 다 첫 화면 모듈, 서로의 값을 모듈 맨 위에서 쓰지 않아 돌아 가져와도 된다)
import { loadDone, loadFailed } from './dom';
import { bidiEdges, isolateText, type FileText, type Mixed } from './filetext';
// 221차: 화면 글에 넣는 수 꼴의 언어(format.ts — 셈 수 천 단위·프로그램 값 천 단위 쉼표). active와 함께 정한다. 264차: 화면 언어도 적어 둔다(브라우저 쪽 번역이 바꾸는 <html lang> 대신 앱이 읽는다)
import { setNumberLanguage, setScreenLanguage } from './format';

const loaders: Record<string, () => Promise<{default: Record<string,string>}>> = {
  en: () => import('../../site/locales/en.json'), ja: () => import('../../site/locales/ja.json'),
  'zh-CN': () => import('../../site/locales/zh-CN.json'), de: () => import('../../site/locales/de.json'),
};
async function loadLanguage(language: string): Promise<void> { if (loaders[language]) registerCatalog(language,(await loaders[language]()).default); }

/** 지금 화면 언어(사전을 받은 뒤 installLocalization이 정하고 언어를 바꾸면 따라간다 — 그 전과 닫은 뒤는 한국어) */
let active = 'ko';
/**
 * 뷰 큐브 면 글(코어 viewcube 모듈의 CUBE_FACES — 그 객체의 글을 바꾸면 코어 그림에 닿는다). 55차: 코어를 받을 때 core.ts가 넘긴다 —
 * 첫 화면 그래프에서 viewcube 모듈을 빼 코어 0.51.0으로 올려도 첫 화면 JS가 54차보다 크지 않게(코어 조각이 쓰는 큐브 그리기가 함께 첫 화면 조각에 들어갔다)
 */
let cubeFaces: readonly { label: string }[] = [];
let cubeOriginal: string[] = [];
const cubeLabels = (): void => cubeFaces.forEach((face, index) => { face.label = translate(cubeOriginal[index]!, active); });
/** 코어의 뷰 큐브 면 목록을 받아 지금 언어로 옮긴다(언어를 바꾸면 따라가고, 같은 목록을 다시 받아도 원래 글을 지킨다) */
export function localizeCubeFaces(faces: readonly { label: string }[]): void {
  if (faces !== cubeFaces) {
    cubeFaces = faces;
    cubeOriginal = faces.map(face => face.label);
  }
  cubeLabels();
}
/**
 * 파일 글이 섞인 글(filetext.ts)을 지금 언어로(54차, opencad-skp 52차와 같은 꼴): 파일 글 자리를 번역기가 보지 않는 사용 영역 글자(U+E000~)로
 * 바꿔 옮긴 뒤 되돌린다(사전 틀의 {0}이 그 글자를 그대로 잡고, 나눔 글로 조각낼 때도 한글이 없는 조각이라 그대로 둔다).
 * 옮긴 글을 넣은 속성은 data-i18n-keep에, 마디를 담은 요소는 data-i18n-skip으로 번역층에서 빼고, 언어를 바꾸면 앱이 다시 그린다(app.ts languagechange).
 * ui(199차): 틀이 잡은 값도 옮긴다 — 파일 글 자리는 사용 영역 글자라 그대로이고 남은 한글은 앱 글뿐이다(오류 알림 「…: 다시 읽지 못했습니다 — {까닭}」의 까닭이 한국어로 남았다)
 */
function mixed(parts: Mixed, ui = false): [string, FileText[]] {
  const files: FileText[] = [];
  return [translate(parts.map(p => typeof p === 'string' ? p : String.fromCharCode(0xe000 + files.push(p) - 1)).join(''), active, ui), files];
}
/** 글자 c가 파일 글 자리면 그 파일 글(아니면 undefined) */
const slot = (c: string, files: FileText[]): FileText | undefined => c.length === 1 ? files[c.charCodeAt(0) - 0xe000] : undefined;
export function mixText(parts: Mixed): string {
  const [text, files] = mixed(parts);
  // 328차(WCAG 1.3.2): 속성·알림 글은 CSS로 가둘 수 없어 방향 글자·오른쪽 글자가 든 파일 글은 FSI…PDI로(filetext.ts isolateText — 뒤 앱 글이 뒤집히지 않게)
  return Array.from(text, c => { const f = slot(c, files); return f ? isolateText(f.file) : c; }).join('');
}
/**
 * 앱이 지은 틀에 앱·코어 글(코어 Error 글 등 — 파일 글이 아님)을 끼운 글을 지금 언어로(107차): 화면 번역층은 {0}이 잡은 값을 파일 자료로 보고
 * 그대로 끼워 "Failed to save picture: 3D 보기 문맥이 …"처럼 까닭이 한국어로 남았다 — 잡은 값도 사전에서 옮긴다. 파일 이름이 끼는 글은 mix·mixText
 */
export const uiText = (text: string): string => translate(text, active, true);
/** 섞은 글 → 화면 마디(파일 글은 translate="no" 묶음). 담는 요소에 data-i18n-skip을 둔다. ui면 틀이 잡은 앱 글도 옮긴다(mixed) */
export function mixNodes(parts: Mixed, ui?: boolean): (string | Node)[] {
  const [text, files] = mixed(parts, ui);
  const out: (string | Node)[] = [];
  let run = '';
  for (const c of text) {
    const file = slot(c, files);
    if (file === undefined) {
      run += c;
      continue;
    }
    if (run) out.push(run);
    run = '';
    const el = document.createElement('span'); el.setAttribute('translate', 'no');
    // 328차(WCAG 1.3.2): 방향 글자·오른쪽 글자가 든 파일 글은 dir="auto"(그 글의 방향 — 칸 CSS 가둠(248차)은 그대로)와 칸 안 가둠 글자 짝 맞춤 —
    // 짝 없는 PDI가 칸의 가둠을 먼저 닫아 뒤 덮어쓰기가 칸 밖 앱 글까지 가거나, 닫지 않은 가둠이 칸의 닫음을 가로채 칸이 문단 끝까지 늘지 않게(filetext.ts bidiEdges)
    const e = bidiEdges(file.file);
    if (e) el.dir = 'auto';
    el.textContent = e ? e[0] + file.file + e[1] : file.file;
    if (file.lang) el.lang = file.lang;
    out.push(el);
  }
  if (run) out.push(run);
  return out;
}

type RecordValue = { source: string; rendered: string };
// NC group names (rapid, tool groups, panel operation kinds) are app words; data names such as Siemens named tools carry translate="no". 263차: font = 브라우저 쪽 번역(Chrome·Edge)이 글 마디를 바꿔 넣은 번역기 글 — 옮기면 받은 다른 언어 사전 값을 화면 언어로 되돌려 번역기와 서로 되불렀다
const SKIP = '[data-static-languages], [translate="no"], [data-i18n-skip], script, style, [contenteditable]:not([contenteditable="false"]), textarea, input, code, pre, canvas, svg, font, .anno-layer, .pmi-layer, .docname, .doc-name, .code-list, .cmd-input, .file-name, .tree .name, .tree-name, .boot-recent-list button, .plist .name, .def-cell, .scene-tabs, .scene-cap';
/** Skipped elements whose own attributes (title, aria-label) are still UI words: inputs, and the program code list, its warning line-number tooltips and warning marks (312차) */
const ATTR_SELF = 'input, textarea, canvas, [contenteditable], .code-list';
const ATTR_INSIDE = '.code-list .ln, .code-list .wm';
export async function installLocalization(root: HTMLElement): Promise<() => void> {
  let language = currentLanguage(location.href);
  // 212차: 그 언어 주소로 연 첫 사전을 받지 못하면(오프라인에서 새 판과 옛 캐시가 엇갈림 등) 한국어로 세운다 — 전에는 거부로 설치가 멈춰 언어 메뉴 없이 한국어 화면이었다(새로 고침뿐).
  // 끝에 알림(아래 failed — 메뉴에서 다시 고르거나 「다시 시도」)
  const first = language;
  language = await loadLanguage(language).then(() => language, () => 'ko');
  setNumberLanguage((active = language));
  const originalViews = Object.entries(VIEW_LABELS);
  function canvasLabels(): void {
    for (const [view,label] of originalViews) VIEW_LABELS[view as keyof typeof VIEW_LABELS] = translate(label,language);
    cubeLabels();
  }
  canvasLabels();
  const presentationRoot = document.body;
  const texts = new WeakMap<Node, RecordValue>();
  const attributes = new WeakMap<Element, Map<string, RecordValue>>();
  const control = createLanguageMenu(languages, language, changeLanguage);
  /**
   * 한국어(원문) 화면이고 받은 사전이 없는 동안: 옮길 글도 되찾을 원문도 없다(sourceMessage와 translate가 받은 글을 그대로 준다). 링크의 주소만 본다 — 전에는 바뀐 요소마다
   * 속성 여섯과 글 마디를 모두 훑어, 큰 목록을 다시 그릴 때마다 그 시간이 들었다. 처음 다른 언어로 바꾸는 훑기(changeLanguage)에서는 화면의 글이 모두 원문이다
   */
  let plain = language === 'ko' && !Object.keys(catalogs).length;
  function value(current: string, record?: RecordValue): RecordValue {
    const source = record && current === record.rendered ? record.source : plain ? current : sourceMessage(current);
    const rendered = translate(source, language);
    // Keep spacing around split text nodes and inline elements.
    return { source, rendered: rendered === source ? source : (source.match(/^\s*/)?.[0] ?? '') + rendered + (source.match(/\s*$/)?.[0] ?? '') };
  }
  function element(el: Element): void {
    if ((el.matches(SKIP) && !el.matches(ATTR_SELF)) || el.closest('[translate="no"], [data-i18n-skip]')) return;
    const records = attributes.get(el) ?? new Map<string, RecordValue>(); attributes.set(el, records);
    // data-i18n-keep: 파일 글이거나 앱이 이미 옮겨 넣은 속성(mixText — 54차)
    const keep = el.getAttribute('data-i18n-keep')?.split(' ');
    for (const name of ['title','aria-label','aria-description','placeholder','alt']) {
      if (!el.hasAttribute(name) || keep?.includes(name)) continue;
      const record = value(el.getAttribute(name)!, records.get(name)); records.set(name, record);
      if (el.getAttribute(name) !== record.rendered) el.setAttribute(name, record.rendered);
    }
    if (el instanceof HTMLAnchorElement && el.hasAttribute('href')) {
      const current = el.getAttribute('href')!; const old = records.get('href');
      const source = old && current === old.rendered ? old.source : current;
      const rendered = languageUrl(new URL(source, document.baseURI).href, language);
      records.set('href',{source,rendered}); if (el.getAttribute('href') !== rendered) el.setAttribute('href',rendered);
    }
  }
  function update(node: Node): void {
    // 감시 기록을 받을 때 이미 빠진 마디(가상 목록이 되돌려 둔 코드 줄 등)는 건너뛴다 — 건너뛸 조상(.code-list)을 잃어 파일 글을 옮겼다(54차)
    if (!node.isConnected) return;
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.parentElement || node.parentElement.closest(SKIP)) return;
      const record = value(node.nodeValue ?? '', texts.get(node)); texts.set(node, record);
      if (node.nodeValue !== record.rendered) node.nodeValue = record.rendered;
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.parentElement?.closest(SKIP) || node.matches(SKIP)) {
      // Data text stays as it is; only the UI attributes of the skipped element and its code-list line numbers are translated.
      if (node.matches(ATTR_SELF) || node.matches(ATTR_INSIDE)) element(node);
      if (node.closest('.code-list')) node.querySelectorAll(ATTR_INSIDE).forEach(element);
      return;
    }
    element(node);
    for (const child of Array.from(node.childNodes)) update(child);
  }
  /** 원문 화면에서 바뀐 것(plain). deep이 아니면 그 요소만(속성이나 글이 바뀐 것) */
  function links(node: Node, deep = true): void {
    if (!(node instanceof Element)) return;
    if (node.localName === 'a') update(node);
    else if (deep) for (const a of node.querySelectorAll('a')) update(a);
  }
  function mountSelector(): void {
    // The shared widget preserves native language names with translate="no".
    // Its own accessible name still follows the selected UI language.
    const label = translate('언어 선택', language);
    const trigger = control.element.querySelector('button');
    const menu = document.getElementById(trigger?.getAttribute('aria-controls') ?? '');
    for (const el of [trigger, menu]) if (el && el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
    if (trigger && trigger.title !== label) trigger.title = label;
    const host = root.querySelector('.titlebar, .topbar, header');
    if (host) { control.element.classList.remove('language-control-floating'); if (control.element.parentNode !== host) host.append(control.element); }
    if (!control.element.isConnected) { control.element.classList.add('language-control-floating'); root.append(control.element); }
  }
  /** 원문 사이트 정보(한국어 — 사이트 제목·앱 이름) */
  const site = metadataForLanguage('ko');
  /** 235차(WCAG 2.4.2): 제목 원문을 지금 언어로 — 문서 제목(파일 이름과 앱 이름 꼬리, app.ts setDoc)은 앱 이름 꼬리만 옮기고 파일 이름은 그대로 */
  const titleText = (source: string): string =>
    source.endsWith(site.siteName) ? source.slice(0, -site.siteName.length) + translate(site.siteName, language) : translate(source, language);
  let titleSource = sourceMessage(document.title);
  // 235차: 처음 제목에 한글이 없으면 정적 쪽 사이트 제목(앱이 쓰는 제목은 늘 한국어 앱 이름 꼬리) — 첫 사전을 받지 못해 한국어로 선 다른 언어 쪽은
  // 그 사전 없이는 원문을 되찾지 못해 그 쪽 언어 제목이 한국어 화면에 남고 다른 언어로 바꿔도 그대로였다
  if (!/[가-힣]/.test(titleSource)) titleSource = site.title;
  function metadata(): void {
    const data = metadataForLanguage(language);
    document.documentElement.lang = language; setScreenLanguage(language);
    document.title = titleText(titleSource);
    const fields: [string,string][] = [
      ['meta[name="description"]',data.description],['meta[name="author"]',data.author.name],['meta[property="og:locale"]',data.locale],
      ['meta[property="og:title"]',data.title],['meta[property="og:description"]',data.description],['meta[property="og:url"]',data.url],
      ['meta[property="og:site_name"]',data.siteName],['meta[property="og:image"]',data.image.url],['meta[property="og:image:secure_url"]',data.image.url],['meta[property="og:image:alt"]',data.image.alt],
      ['meta[name="twitter:title"]',data.title],['meta[name="twitter:description"]',data.description],['meta[name="twitter:image"]',data.image.url],['meta[name="twitter:image:alt"]',data.image.alt],
    ];
    for (const [query,content] of fields) document.querySelector(query)?.setAttribute('content',content);
    document.querySelector('link[rel="canonical"]')?.setAttribute('href',data.url);
    const graph = document.querySelector('script[type="application/ld+json"]');
    if (graph?.textContent) {
      const existing = JSON.parse(graph.textContent);
      for (const item of existing['@graph'] ?? []) {
        if (item['@type'] === 'WebApplication') Object.assign(item,{...data.application,'@id':data.url+'#app',url:data.url,description:data.description,inLanguage:language,image:data.image.url,author:data.author});
        if (item['@type'] === 'BreadcrumbList') item.itemListElement=data.breadcrumbs;
      }
      graph.textContent=JSON.stringify(existing).replace(/</g,'\\u003c');
    }
  }
  /**
   * 언어 메뉴 글(그 언어 이름 — 실패 알림의 이름, 214차 loadDone도). 235차(WCAG 3.1.2): 그 언어로 쓴 이름이라 번역하지 않는 파일 글 자리로 끼우고 그 마디에 lang
   * (전에는 화면 언어 글 안에 lang 없이 이어 붙여 화면 읽기 프로그램이 화면 언어로 읽었다 — 언어 메뉴 항목은 lang을 단다)
   */
  const nameOf = (code: string): FileText => ({ file: languages.find((l) => l.code === code)!.label, lang: code });
  /**
   * 212차: 언어 next의 사전을 받지 못했다 — 알림 상자에 「{언어 이름}을(를) 불러오지 못했습니다.」와 「다시 시도」(그 언어로 바꾸기). 이름은 언어 메뉴 글(한글 없음).
   * 글은 지금 화면 언어(받지 못한 언어가 아니라 바꾸기 전 언어 — loadFailed의 mixSpan이 active로 옮긴다)
   */
  const failed = (next: string): void => loadFailed(nameOf(next), () => void changeLanguage(next));
  /**
   * 245차: 바꾸기 차례 — 받는 사이 다른 바꾸기(받기 실패 알림의 「다시 시도」와 언어 메뉴 — 메뉴 버튼 막음은 메뉴끼리만)가 시작했으면 앞 바꾸기는 버린다(마지막에 고른 언어가 이김).
   * 전에는 끝난 차례대로 둘 다 화면에 올라 늦게 받은 앞 언어가 남거나 잠깐 올랐다 바뀌었고, 앞 언어의 늦은 받기 실패를 이미 바꾼 화면에 알렸다
   */
  let turn = 0;
  async function changeLanguage(next: string): Promise<void> {
    const mine = ++turn;
    // 212차: 메뉴에서 고른 언어의 사전을 받지 못하면 알림(전에는 글 없이 그대로). 245차: 마지막 차례일 때만
    try { await loadLanguage(next); } catch { if (mine === turn) failed(next); return; }
    // 214차: 받으면(메뉴에서 다시 골라 받은 때도) 떠 있는 그 언어의 실패 알림을 닫는다 — 213차는 새 언어로 다시 옮겨져(relangToasts) 그 언어 화면에 8초 남았다.
    // 245차: 받은 사전은 받은 것이라 차례 견주기 앞(뒤면 버린 차례가 다시 시도 셈을 남겨 그 언어의 다음 실패가 「새로 고침」이 된다)
    loadDone(nameOf(next));
    if (mine !== turn) return;
    const url = new URL(languageUrl(location.href,next));
    // Dev servers use /en/; published apps use /opencad-<format>/en/.
    if (location.hostname === '127.0.0.1' || location.hostname === 'localhost') {
      const base = location.pathname.match(/^\/(?:2dcad-viewer|opencad-(?:dwgdxf|skp|step|nc))\//)?.[0] ?? '/';
      url.pathname = base + (next === 'ko' ? '' : next + '/');
    }
    language = next;
    setNumberLanguage((active = next));
    control.setLanguage(language);
    history.replaceState(history.state,'',url.pathname+url.search+url.hash);
    metadata(); canvasLabels(); update(presentationRoot); plain &&= next === 'ko';
    mountSelector();
    root.dispatchEvent(new CustomEvent('languagechange',{detail:language}));
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'childList') for (const node of Array.from(record.addedNodes)) plain ? links(node) : update(node);
      else if (plain) links(record.target, false);
      else update(record.target);
    }
    mountSelector();
  });
  metadata(); if (plain) links(presentationRoot); else update(presentationRoot); mountSelector();
  const title = document.querySelector('title');
  // 235차: 제목 마디 글(쓴 그대로 — 제목 읽기는 빈칸을 모은다)이 지금 원문의 옮김이면 번역층이 쓴 글이라 그대로, 아니면 그 글을 원문으로 받아 원문의 옮김을 한 번 쓴다.
  // 전에는 원문을 통째로 옮긴 글과 견주어, 사전에 없는 문서 제목(옮겨도 원문 그대로)은 다른 언어 화면에서 같은 이름의 문서를 다시 열면 앱이 쓴 한국어 꼬리가 남았고,
  // 한글 없는 다른 언어 제목이 쓰이면 그 글을 그대로 다시 써 감시가 끝없이 돌았다(STEP 249차와 같은 꼴 — 같은 글을 써도 바뀜 기록이 생김)
  const titleObserver = new MutationObserver(() => {
    const current = title?.textContent ?? '';
    if (current === titleText(titleSource)) return;
    titleSource = sourceMessage(current);
    document.title = titleText(titleSource);
  });
  if (title) titleObserver.observe(title,{childList:true,subtree:true,characterData:true});
  observer.observe(presentationRoot,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['title','aria-label','aria-description','placeholder','alt','href']});
  // 591차: 감시를 켠 뒤에 알린다 — 사전을 받기 전에 문서를 열었으면 앱이 이때 패널을 한국어 원문으로 다시 그리는데, 전에는 감시가 그 뒤에 켜져 그 글이 한국어로 남았다
  root.dispatchEvent(new CustomEvent('languagechange',{detail:language}));
  if (language !== first) failed(first);
  return () => {
    setNumberLanguage((active = 'ko')); setScreenLanguage('');
    observer.disconnect(); titleObserver.disconnect(); control.dispose();
    for (const [view,label] of originalViews) VIEW_LABELS[view as keyof typeof VIEW_LABELS]=label;
    cubeLabels();
  };
}
