/**
 * 뷰어를 만들 때 코어와 함께 나눠 받는 3D 보기 위 앱 UI(56차 — core.ts loadViewerCore가 코어와 함께 받고 viewerUi로 준다): 단면 손잡이 끌기와 키보드 붙잡기·고르기(keysnap.ts).
 * 둘 다 뷰어가 생긴 뒤에만 쓰므로 첫 화면 JS(시작 화면 — 파일 열기·최근 문서·예제·언어 메뉴)에서 뺐다(첫 화면 조각을 55차 이하로).
 * 받지 못하면(오프라인에서 새 판 등) 문서는 그대로 열고 단면 손잡이·키보드 붙잡기만 없다(단면은 도구 막대 범위 막대로 옮긴다)
 */
import type { Viewer3d } from 'opencad-viewer3d';
import { h, winSize } from './dom';

export { KeySnap, type KeySnapHost } from './keysnap';

/** 단면 손잡이 끌기 → moveSectionByPixels(UI는 알림으로 맞춘다 — app.ts renderSection·placeSecHandle) */
export function makeSecHandle(viewer: () => Viewer3d | null): HTMLDivElement {
  const el = h('div', { class: 'sec-handle', hidden: true, title: '끌어서 단면 옮기기', 'aria-hidden': 'true' });
  let last: { x: number; y: number; id: number } | null = null;
  /** 281차: 누를 때의 창 크기(dom.ts winSize) */
  let at = '';
  el.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    // 286차: 주 단추(왼쪽·손가락·펜 끝)만 끈다 — 가운데·펜 옆 단추로도 단면이 끌렸고, 오른쪽 누름의 문맥 메뉴가 뗌을 삼키면(macOS·Linux) dragging이 남아
    // 메뉴가 닫힌 뒤 손잡이 위를 지나가기만 해도 단면이 옮겨 갔다. 누름은 전처럼 바깥 누름 닫기(문서)에 닿지 않는다
    if (ev.button) return;
    last = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
    at = winSize();
    el.classList.add('dragging');
    // 271차: 끄는 중 탭이 숨으면(그 누름의 pointerup·pointercancel이 오지 않을 수 있다) 끌기를 끝낸다 — 전에는 돌아와 단추 없이 손잡이를 지나도(마우스 포인터 번호는
    // 늘 같다) 단면이 움직였다. 끄는 동안만 단다(end에서 뗀다)
    document.addEventListener('visibilitychange', end);
    try {
      el.setPointerCapture(ev.pointerId);
    } catch {
      /* 합성 사건 */
    }
  });
  el.addEventListener('pointermove', (ev) => {
    if (!last || ev.pointerId !== last.id) return;
    // 281차: 끄는 도중 창 크기가 바뀌면(휴대폰 돌림·화면 나누기·브라우저 확대) 앞 자리와의 차이가 손 움직임이 아니라 배치 바뀜이라(확대 125%면 같은 손 자리가 (−130, −80))
    // 단면이 튀었다 — 끝낸다(다시 누르면 새 배치에서 끈다)
    // 286차: 누른 단추 없이 움직이면(왼쪽 끌기 중 오른쪽 누름의 문맥 메뉴가 뗌을 삼킴) pointercancel처럼 끝낸다
    if (winSize() !== at || !ev.buttons) return end();
    viewer()?.moveSectionByPixels(ev.clientX - last.x, ev.clientY - last.y);
    last = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
  });
  const end = (): void => {
    last = null;
    el.classList.remove('dragging');
    document.removeEventListener('visibilitychange', end);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  return el;
}
