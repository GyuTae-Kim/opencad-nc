/**
 * 261차(CI 시간 — 사용자 지시 「매 차수마다 CI 절차를 최적화」): jsdom 22의 Element.closest는 nwsapi가 부를 때마다 선택자 글을 처음부터 다시 풀어(정규식으로 빈칸 고르기·쉼표 나누기 —
 * 풀어 둔 것을 찾기 전) 번역층(src/app/i18n.ts update — 긴 SKIP 선택자)과 시험 거르개가 마디마다 부르는 closest가 번역 화면 시험(i18n-screens199·i18n-states218) CPU 표본의
 * 절반을 넘었다. 그 파일 동안만 closest를 DOM 규칙 그대로의 matches 오르기(자기부터 부모 요소로 — matches는 선택자마다 풀어 둔 것을 다시 씀)로 바꾸고 끝나면 되돌린다.
 * `:scope`가 든 선택자는 closest에서 부른 요소를 가리켜 matches 오르기와 뜻이 달라 원래 것으로. 단언·화면은 바꾸지 않는다(SKP 275차 uilang238과 같은 꼴).
 */
import { afterAll, beforeAll } from 'vitest';

type Closest = (this: Element, selectors: string) => Element | null;

/** 이 시험 파일의 beforeAll에서 closest를 바꾸고 afterAll에서 되돌린다(파일 맨 위에서 한 번 부른다) */
export function useFastClosest(): void {
  const proto = Element.prototype as unknown as { closest: Closest };
  let native: Closest | null = null;
  beforeAll(() => {
    const orig = (native = proto.closest);
    proto.closest = function closest(this: Element, selectors: string): Element | null {
      const s = String(selectors);
      if (/:scope/i.test(s)) return orig.call(this, s);
      for (let el: Element | null = this; el; el = el.parentElement) if (el.matches(s)) return el;
      return null;
    };
  });
  afterAll(() => {
    if (native) proto.closest = native;
  });
}
