/**
 * 261차(CI 시간 — 사용자 지시 「매 차수마다 CI 절차를 최적화」): jsdom 22의 Element.closest는 nwsapi가 부를 때마다 선택자 글을 처음부터 다시 풀어(정규식으로 빈칸 고르기·쉼표 나누기 —
 * 풀어 둔 것을 찾기 전) 번역층(src/app/i18n.ts update — 긴 SKIP 선택자)과 시험 거르개가 마디마다 부르는 closest가 번역 화면 시험(i18n-screens199·i18n-states218) CPU 표본의
 * 절반을 넘었다. 그 파일 동안만 closest를 DOM 규칙 그대로의 matches 오르기(자기부터 부모 요소로 — matches는 선택자마다 풀어 둔 것을 다시 씀)로 바꾸고 끝나면 되돌린다.
 * `:scope`가 든 선택자는 closest에서 부른 요소를 가리켜 matches 오르기와 뜻이 달라 원래 것으로. 단언·화면은 바꾸지 않는다(SKP 275차 uilang238과 같은 꼴).
 *
 * 355차(CI 시간 — SKP 366·367 꼴): matches 오르기도 부를 때마다 조상 사슬을 처음부터 다시 맞춰(번역층 update가 글 마디·요소마다 closest(SKIP)를 부름 — 깊이 d면 matches d번),
 * 그 몫이 번역 화면 시험 CPU 표본의 28~36%였다. 같은 DOM 판 동안 같은 요소·같은 선택자의 답을 기억하고 조상의 답을 이어 쓴다(closest(요소) = 요소가 맞으면 요소, 아니면
 * closest(부모) — 조상마다 matches 한 번). 판이 바뀜 = 문서 아래 자식 목록 바뀜(구조 의사 클래스·조상이 바뀜) 또는 기억한 선택자가 보는 속성(대괄호 속성 이름·class·id)의 바뀜:
 * 문서 전체를 보는 MutationObserver를 기억을 쓸 때마다 takeRecords로 그 자리에서 읽어(마이크로태스크를 기다리지 않음) 기억을 비운다. 글 마디 값(characterData)과
 * 선택자가 보지 않는 속성(번역층이 옮겨 넣는 title·aria-label 등)은 답을 바꾸지 않아 비우지 않는다. 기억하지 않는 것(원래 길 — 기억 없는 matches 오르기·`:scope`는 원래 closest):
 * 상태 의사 클래스(:checked·:focus·:hover·:disabled 등 — 속성 바뀜 없이 바뀜)·의사 요소·이스케이프(\)·이름 공간(|)이 든 선택자, 지금 문서 나무 밖(떨어진 나무·다른 문서·그림자 나무) 요소.
 * 592차(시험 부하): 번역층을 켜는 앱 시험 45개 가운데 12개만 이 도우미를 불렀다. 새 앱 시험마다 부르기를 잊지 않게 vite.config.ts test.setupFiles로 모든 jsdom 시험 앞에서 켠다.
 * 감시(MutationObserver)는 closest를 처음 부를 때 건다 — 쓰지 않는 파일은 DOM을 바꾸는 값을 더 치르지 않는다.
 * 재발 막기: tests/app/fastclosest355.test.ts(바꾸는 꼴마다 원래 closest와 같은 답·같은 판에서 matches를 다시 부르지 않음).
 */
import { afterAll, beforeAll } from 'vitest';

type Closest = (this: Element, selectors: string) => Element | null;

/** 기억해도 되는 의사 클래스 — 논리·구조(자식 목록과 속성으로만 바뀜). 이 밖의 `:이름`이 든 선택자는 기억하지 않는다 */
const PURE = new Set([
  'not',
  'is',
  'where',
  'root',
  'first-child',
  'last-child',
  'only-child',
  'nth-child',
  'nth-last-child',
  'first-of-type',
  'last-of-type',
  'only-of-type',
  'nth-of-type',
  'nth-last-of-type',
]);

/** 선택자가 보는 속성 이름(소문자 — 대괄호 속성·`.`이면 class·`#`이면 id; 값 안의 글자도 넉넉히 셈). 기억하면 안 되는 선택자는 null */
export function watchedAttributes(selectors: string): Set<string> | null {
  if (/[\\|]/.test(selectors)) return null;
  for (const m of selectors.matchAll(/:+([\w-]*)/g)) if (m[0].startsWith('::') || !PURE.has(m[1]!.toLowerCase())) return null;
  const out = new Set<string>();
  for (const m of selectors.matchAll(/\[\s*([\w-]+)/g)) out.add(m[1]!.toLowerCase());
  if (selectors.includes('.')) out.add('class');
  if (selectors.includes('#')) out.add('id');
  return out;
}

/** 이 시험 파일의 beforeAll에서 closest를 바꾸고 afterAll에서 되돌린다 */
function useFastClosest(): void {
  const proto = Element.prototype as unknown as { closest: Closest };
  let native: Closest | null = null;
  let watcher: MutationObserver | null = null;
  /** 요소 → 선택자 → 답(지금 DOM 판) */
  let memo = new WeakMap<Element, Map<string, Element | null>>();
  let filled = false;
  /** 선택자 → 보는 속성(null = 기억하지 않음) */
  const kinds = new Map<string, Set<string> | null>();
  /** 기억한 선택자들이 보는 속성의 합(늘기만 — 넉넉히 비움) */
  const looked = new Set<string>();
  const forget = (): void => {
    if (!filled) return;
    memo = new WeakMap();
    filled = false;
  };
  const seen = (records: readonly MutationRecord[]): void => {
    for (const r of records) {
      if (r.type === 'childList' || (r.type === 'attributes' && r.attributeName !== null && looked.has(r.attributeName.toLowerCase()))) {
        forget();
        return;
      }
    }
  };
  beforeAll(() => {
    // 시험이 만든 가짜로 바뀌기 전의 것
    const Watcher = MutationObserver;
    const orig = (native = proto.closest);
    const climb = (from: Element, s: string): Element | null => {
      for (let el: Element | null = from; el; el = el.parentElement) if (el.matches(s)) return el;
      return null;
    };
    const start = (): MutationObserver => {
      watcher = new Watcher(seen);
      watcher.observe(document, { subtree: true, childList: true, attributes: true });
      return watcher;
    };
    proto.closest = function closest(this: Element, selectors: string): Element | null {
      const s = String(selectors);
      if (/:scope/i.test(s)) return orig.call(this, s);
      let kind = kinds.get(s);
      if (kind === undefined) {
        kind = watchedAttributes(s);
        kinds.set(s, kind);
        if (kind) for (const a of kind) looked.add(a);
      }
      if (!kind) return climb(this, s);
      seen((watcher ?? start()).takeRecords());
      const path: Element[] = [];
      let answer: Element | null = null;
      for (let el: Element | null = this; el; el = el.parentElement) {
        const known = memo.get(el)?.get(s);
        if (known !== undefined) {
          answer = known;
          break;
        }
        path.push(el);
        if (el.matches(s)) {
          answer = el;
          break;
        }
      }
      // 기억에 없던 요소는 지금 문서 나무 안일 때만 적는다(떨어진 나무·다른 문서·그림자 나무의 바뀜은 감시가 보지 못한다)
      if (path.length && this.getRootNode() === document) {
        for (const el of path) {
          let row = memo.get(el);
          if (!row) memo.set(el, (row = new Map()));
          row.set(s, answer);
        }
        filled = true;
      }
      return answer;
    };
  });
  afterAll(() => {
    watcher?.disconnect();
    watcher = null;
    memo = new WeakMap();
    if (native) proto.closest = native;
  });
}

if (typeof document !== 'undefined') useFastClosest();
