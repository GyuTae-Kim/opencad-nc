// @vitest-environment jsdom
/**
 * 355차(CI 시간) 재발 막기 — 시험 도우미 fast-closest.ts(번역 화면 시험이 쓰는 closest 바꿈)가 DOM이 바뀌어도 원래 closest와 같은 답을 내고(낡은 기억 0),
 * 같은 DOM 판에서는 조상 답을 다시 맞추지 않는지(기억 — 355차가 더한 몫, 고치기 전 matches 오르기는 부를 때마다 사슬 전체를 맞췄다).
 * 바꾸는 꼴마다(자식 목록·보는 속성·보지 않는 속성·글 마디 값·속성 없는 상태·`:scope`·문서 밖 요소·구조 의사 클래스·틀린 선택자) 원래 closest로 고른 답과 견준다.
 */
import { describe, expect, it } from 'vitest';
import { watchedAttributes } from './fast-closest';

/** 도우미가 바꾸기 전의 원래 closest(이 모듈을 읽을 때 — beforeAll 전). 도우미는 vite.config.ts의 setupFiles가 켠다 */
const native = Element.prototype.closest;

/** 번역층(src/app/i18n.ts)의 건너뛸 선택자 꼴(속성·class·논리 의사 클래스) */
const SKIP = '[translate="no"], [data-i18n-skip], [contenteditable]:not([contenteditable="false"]), code, .code-list, .tree .name';
const QUERIES = [SKIP, '.open', 'li:first-child', 'section:not(.shut)', ':checked', 'ul:scope > li, section', '#main', '[hidden]'];

/** 모든 요소 × 모든 선택자에서 바뀐 closest와 원래 closest가 다른 것 */
function mismatches(root: ParentNode): string[] {
  const bad: string[] = [];
  for (const el of [...root.querySelectorAll('*')])
    for (const s of QUERIES) {
      const got = el.closest(s);
      const want = native.call(el, s);
      if (got !== want) bad.push(`${el.tagName}.${el.className} · ${s} · ${got?.tagName ?? 'null'} ≠ ${want?.tagName ?? 'null'}`);
    }
  return bad;
}

function build(): HTMLElement {
  document.body.innerHTML = '';
  const main = document.createElement('main');
  main.id = 'main';
  main.innerHTML =
    '<section class="a"><div class="tree"><span class="name">이름</span></div>' +
    '<ul><li class="x">하나</li><li class="y"><input type="checkbox"><b>둘</b></li></ul>' +
    '<p translate="no"><i>파일</i></p><div contenteditable="false"><em>글</em></div></section>' +
    '<section class="b"><code><span>G1 X1</span></code></section>';
  document.body.append(main);
  return main;
}

describe('355차 fast-closest — 기억하는 matches 오르기', () => {
  it('부르지 않아도 모든 jsdom 시험에서 켜져 있다(592차)', () => expect(Element.prototype.closest).not.toBe(native));

  it('DOM을 바꾸는 꼴마다 원래 closest와 답이 같다(낡은 기억 0 — 어긴 것 전체)', () => {
    const main = build();
    const steps: [string, () => void][] = [
      ['처음', () => {}],
      ['class 바꿈', () => main.querySelector('section.a')!.classList.add('shut', 'open')],
      ['보는 속성 더함', () => main.querySelector('li.y')!.setAttribute('translate', 'no')],
      ['보는 속성 뺌', () => main.querySelector('p')!.removeAttribute('translate')],
      ['contenteditable 값', () => main.querySelector('div[contenteditable]')!.setAttribute('contenteditable', 'true')],
      ['보지 않는 속성(title)', () => main.querySelector('b')!.setAttribute('title', '풍선')],
      ['글 마디 값', () => (main.querySelector('b')!.firstChild!.nodeValue = 'two')],
      ['속성 없는 상태(checked)', () => (main.querySelector('input')!.checked = true)],
      ['자식 옮김', () => main.querySelector('section.b')!.append(main.querySelector('li.y')!)],
      ['앞에 형제 넣음(:first-child)', () => main.querySelector('ul')!.prepend(document.createElement('li'))],
      ['hidden', () => (main.querySelector<HTMLElement>('section.b')!.hidden = true)],
      ['id 바꿈', () => (main.id = 'other')],
    ];
    const bad: string[] = [];
    for (const [name, step] of steps) {
      step();
      for (const m of mismatches(document)) bad.push(`${name}: ${m}`);
    }
    expect(bad, `원래 closest와 다른 답 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('문서 밖 요소(떨어진 나무)는 기억 없이 맞고, 붙인 뒤·떼어 낸 뒤에도 답이 같다 · 틀린 선택자는 원래처럼 던진다', () => {
    build();
    const loose = document.createElement('div');
    loose.className = 'open';
    loose.innerHTML = '<p><span>밖</span></p>';
    const span = loose.querySelector('span')!;
    const before = [span.closest('.open'), mismatches(loose)];
    loose.className = '';
    const changed = [span.closest('.open'), mismatches(loose)];
    document.body.append(loose);
    loose.className = 'open';
    const attached = [span.closest('.open'), mismatches(document)];
    loose.remove();
    loose.className = '';
    const removed = [span.closest('.open'), mismatches(loose)];
    expect([before, changed, attached, removed]).toEqual([
      [loose, []],
      [null, []],
      [loose, []],
      [null, []],
    ]);
    expect(() => span.closest('[')).toThrow();
  });

  it('같은 DOM 판에서 같은 선택자를 거듭 부르면 조상을 다시 맞추지 않는다(깊이 40 · 50번 부름 — 기억 없으면 matches 2000번)', () => {
    build();
    let deepest: HTMLElement = document.body;
    for (let i = 0; i < 40; i++) deepest = deepest.appendChild(document.createElement('div'));
    const proto = Element.prototype as unknown as { matches: (this: Element, s: string) => boolean };
    const orig = proto.matches;
    let calls = 0;
    proto.matches = function matches(this: Element, s: string): boolean {
      calls++;
      return orig.call(this, s);
    };
    let found: (Element | null)[] = [];
    try {
      for (let i = 0; i < 50; i++) found.push(deepest.closest(SKIP));
    } finally {
      proto.matches = orig;
    }
    found = [...new Set(found)];
    expect([found, calls <= 60 ? '기억' : `matches ${calls}번`]).toEqual([[null], '기억']);
  });

  it('기억해도 되는 선택자 가름: 속성·class·id·논리·구조 의사 클래스는 보는 속성으로, 상태 의사 클래스·의사 요소·이스케이프·이름 공간은 기억하지 않음', () => {
    const plain = (s: string): string[] | null => {
      const w = watchedAttributes(s);
      return w && [...w].sort();
    };
    expect([plain(SKIP), plain('li:first-child'), plain('#a:not(.b)'), plain(':focus'), plain('a:not(:hover)'), plain('p::before'), plain('a\\:b'), plain('[xlink|href]')]).toEqual([
      ['class', 'contenteditable', 'data-i18n-skip', 'translate'],
      [],
      ['class', 'id'],
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});
