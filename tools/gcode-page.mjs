// G코드 사전 쪽(gcode-dictionary/index.html)의 표: 빌드(vite.config.ts gcodePage)와 시험이 같이 쓴다. node 모듈을 가져오지 않는다.
// 자료는 site/gcode/codes.json(손으로 쓴 설명 — tests/dictionary/data.test.ts가 해석기로 지원 여부를 지킨다). 쪽 HTML의 자리 셋을 정적 HTML로 바꾼다 —
// 검색에 잡히게 스크립트 없이 보이고, 다른 언어 쪽은 공용 빌드 번역기(localizeHtml)가 글·aria-label을 사전으로, 링크를 그 언어 주소로 옮긴다.
//  - <!-- gcode-dictionary:count -->: 실린 코드 수
//  - <!-- gcode-dictionary:top -->: 자주 쓰는 G코드·M코드 표(코드 — 그 코드 줄로 가는 쪽 안 링크 · 이름 · 재생)
//  - <!-- gcode-dictionary:list -->: 찾기 칸(스크립트가 켠다 — src/dictionary/search.ts)·제어기·갈래 목록·제어기마다 갈래 표(코드 줄 id — #G02·#hh-CC)
// 쪽 안 링크는 ./#id 꼴: 공용 번역기는 #만 쓴 링크를 앱 뿌리 언어 주소로 풀므로 그 쪽 주소에서 풀리는 상대 꼴로 둔다(언어 쪽은 그 쪽 언어 주소 + #id).
// 재생 링크는 ../?demo=<예제 id>(앱 뿌리 — 언어 쪽은 앱의 그 언어 주소로). 앱은 사전 예제(site/gcode/demos.json)의 열쇠만 연다(src/app/app.ts openDemo).
// 코드 칸(<code>)의 글은 코드라 번역기가 옮기지 않는다(한글이 없고 사전 열쇠도 아니다 — 시험이 언어 쪽에서 그대로인지 본다).

const PLACE = /<!-- gcode-dictionary:(count|top|list) -->/g;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 재생 링크(예제가 있는 코드만). 보이는 글 「재생」이 접근 이름 「{코드} 예제 재생」에 든다(WCAG 2.5.3) */
const playLink = (c) => `<a class="gc-play" href="../?demo=${encodeURIComponent(c.demo)}" aria-label="${esc(c.code)} 예제 재생">재생</a>`;

/** 모든 코드(제어기 → 갈래 차례) */
export function allCodes(data) {
  return data.controllers.flatMap((c) => c.groups.flatMap((g) => g.codes));
}

function topTable(data) {
  const byId = new Map(allCodes(data).map((c) => [c.id, c]));
  const rows = data.top.map((id) => {
    const c = byId.get(id);
    return `<tr><th scope="row"><a href="./#${esc(c.id)}"><code>${esc(c.code)}</code></a></th><td>${esc(c.name)}</td><td>${c.demo ? playLink(c) : ''}</td></tr>`;
  });
  return [
    '<table class="gc-table gc-top" aria-labelledby="gc-top-title">',
    '<thead><tr><th scope="col">코드</th><th scope="col">이름</th><th scope="col">재생</th></tr></thead>',
    `<tbody>\n${rows.join('\n')}\n</tbody>`,
    '</table>',
  ].join('\n');
}

function group(ctrl, g) {
  const anyPlay = g.codes.some((c) => c.demo);
  const id = `cat-${ctrl.id}-${g.id}`;
  const head = `<tr><th scope="col">코드</th><th scope="col">이름</th><th scope="col">하는 일</th>${anyPlay ? '<th scope="col">재생</th>' : ''}</tr>`;
  const rows = g.codes.map((c) => {
    const keys = c.aliases?.length ? ` data-keys="${esc(c.aliases.join(' '))}"` : '';
    const what = `${esc(c.what)}${c.note ? `<span class="gc-note">${esc(c.note)}</span>` : ''}`;
    return `<tr id="${esc(c.id)}"${keys}><th scope="row"><code>${esc(c.code)}</code></th><td>${esc(c.name)}</td><td>${what}</td>${anyPlay ? `<td>${c.demo ? playLink(c) : ''}</td>` : ''}</tr>`;
  });
  return [
    `<section class="gc-cat" id="${id}" aria-labelledby="${id}-title">`,
    `<h4 id="${id}-title">${esc(g.title)} <span class="gc-n">${g.codes.length}</span></h4>`,
    `<table class="gc-table" aria-labelledby="${id}-title">`,
    `<thead>${head}</thead>`,
    `<tbody>\n${rows.join('\n')}\n</tbody>`,
    '</table>',
    '</section>',
  ].join('\n');
}

function controller(ctrl) {
  const id = `ctrl-${ctrl.id}`;
  return [
    `<section class="gc-ctrl" id="${id}" aria-labelledby="${id}-title">`,
    `<h3 id="${id}-title">${esc(ctrl.title)}</h3>`,
    `<p class="gc-lead">${esc(ctrl.lead)}</p>`,
    ...ctrl.groups.map((g) => group(ctrl, g)),
    '</section>',
  ].join('\n');
}

function list(data) {
  return [
    // 찾기 칸: 스크립트가 켤 때까지 숨긴다(스크립트 없이도 표는 그대로 보인다). 알림 글 둘은 번역기가 옮긴 그 언어 글을 스크립트가 쓴다
    '<div class="gc-search" id="gc-search" role="search" aria-label="코드 찾기" hidden>',
    '<label for="gc-q">코드 찾기</label>',
    '<input id="gc-q" type="search" autocomplete="off" spellcheck="false" placeholder="코드·이름·하는 일(예: G83, 탭, 원호)" />',
    '<p class="gc-count" id="gc-count" role="status" aria-live="polite"></p>',
    '<span id="gc-msg-found" hidden>찾은 코드 {0}개</span>',
    '<span id="gc-msg-none" hidden>찾는 코드가 없습니다. 다른 코드나 낱말로 찾아 보세요.</span>',
    '</div>',
    '<nav class="gc-cats" aria-label="제어기·갈래"><ul>',
    ...data.controllers.map(
      (c) => `<li><a href="./#ctrl-${c.id}">${esc(c.title)}</a><ul>${c.groups.map((g) => `<li><a href="./#cat-${c.id}-${g.id}">${esc(g.title)}</a></li>`).join('')}</ul></li>`,
    ),
    '</ul></nav>',
    ...data.controllers.map(controller),
  ].join('\n');
}

/** 쪽 HTML의 자리를 자료로 채운다(자리가 없는 HTML은 그대로) */
export function renderGcodePage(html, data) {
  return html.replace(PLACE, (_, place) => (place === 'count' ? String(data.count) : place === 'top' ? topTable(data) : list(data)));
}

/** Vite 플러그인: 개발 서버·빌드 모두 쪽 HTML을 번역기·검색 정보보다 먼저 채운다(order pre — 언어 쪽은 채운 쪽을 옮긴다) */
export function gcodePage(data) {
  return {
    name: 'opencad-gcode-dictionary',
    transformIndexHtml: { order: 'pre', handler: (html) => renderGcodePage(html, data) },
  };
}
