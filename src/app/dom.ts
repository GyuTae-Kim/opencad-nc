/**
 * 작은 DOM 도움: 요소 만들기(h)와 알림(toast), 파일 글을 담는 요소(fileSpan·mixSpan — 54차).
 */
import { mix, plainText, type FileText, type Mixed } from './filetext';
// 264차: 알림 칸 열쇠의 화면 언어(putLive)는 번역층이 정한 언어 — 브라우저 쪽 번역이 바꾸는 <html lang>이면 번역을 켠 뒤 첫 다시 그리기에서 칸을 통째로 다시 넣었다
import { screenLanguage } from './format';
import { mixNodes } from './i18n';

type Attr = string | number | boolean | null | undefined;
type Child = Node | string | null | undefined | false;

/**
 * 요소 만들기. 속성 class·html(innerHTML)·text는 특별히 다루고, true는 빈 속성, false·null·undefined는 넣지 않는다.
 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, Attr> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'text') el.textContent = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/**
 * 275차: 안드로이드 뒤로 단추·뒤로 몸짓(브라우저 「닫기 요청」)을 칸 닫기로 받는다 — 크롬은 `<dialog>`가 아닌 자체 칸(메뉴·단면 상자·읽는 중 덮개·단축키 창)에
 * 닫기 요청을 주지 않아 뒤로 단추가 앱을 떠났다(연 문서·재생 자리·깎기 결과를 잃음). 칸을 열 때 하나 만들고 닫기 요청이면 close(그 칸의 Esc 길),
 * 돌려준 함수로 다른 길(Esc·닫기·바깥 누르기)로 닫을 때 거둔다(남으면 다음 뒤로 단추를 삼킨다). 겹친 칸은 나중에 만든 것(위 칸)부터 닫힌다.
 * CloseWatcher가 없는 브라우저(사파리 등)에서는 아무것도 하지 않는다(history 꼴은 쓰지 않음)
 */
export function watchClose(close: () => void): () => void {
  const C = (globalThis as { CloseWatcher?: new () => { onclose: (() => void) | null; destroy(): void } }).CloseWatcher;
  if (!C) return () => {};
  const w = new C();
  w.onclose = close;
  return () => w.destroy();
}

/**
 * 281차(창 크기·화면 방향 바뀜): 지금 창 크기(CSS px — 돌림·화면 나누기·브라우저 확대가 모두 바꾼다). 누를 때 화면 좌표를 쥐는 끌기(패널 손잡이·단면 손잡이)는
 * 누를 때 값과 견줘 끄는 도중 바뀌면 pointercancel처럼 끝낸다 — 쥔 좌표가 새 배치와 맞지 않아 크기·단면이 튀었다(새 듣개 없이 다음 움직임·뗌에서)
 */
export const winSize = (): string => `${innerWidth}x${innerHeight}`;

/** 282차: 마지막 새 누름의 첫 click(detail 1)과 그 click을 치르며 한 번만 할 일을 했는가(oneShot) */
let firstClick: Event | null = null;
let shot = false;
let guarded = false;

/**
 * 282차(버튼 연타): 한 번만 할 일의 시작이 부른다 — 파일 고르기 창·예제·최근 문서 열기·PNG 저장·최근 문서 ✕·읽기 멈추기, 누르면 닫히는 메뉴 항목·알림·판단 띠 ✕·단축키 창 닫기.
 * 그 누름의 둘째·셋째 click(마우스 두 번 누름·빠른 두 번 탭 — 브라우저가 detail 2·3으로 센다, 그 자리에 무엇이 있든)은 clickGate가 받지 않는다. 첫 click을 치르는 동안만 듣는다 —
 * 키보드·코드로 부르거나(detail 0) 늦게 끝난 일이 다음 누름을 막지 않게. 켜고 끄기·걸음 버튼·공구 줄 두 번 누르기(detail 2를 쓰는 길)는 부르지 않아 그대로
 */
export function oneShot(): void {
  if (firstClick?.eventPhase) shot = true;
}

/** 282차: 문서의 click 잡기 단계 듣개 하나를 단다(앱을 만들 때 — 한 번만) */
export function guardClicks(): void {
  if (guarded) return;
  guarded = true;
  document.addEventListener('click', clickGate, true);
}

/**
 * 새 누름(detail 1)이면 그 click을 적고, 두 번 누름의 나머지(detail ≥ 2)는 첫 click이 한 번만 할 일을 했으면 막는다 — 같은 버튼이 또 돌거나(고르기 창 둘·셋 — 크롬은 고르기를 줄에 둬
 * 고른 뒤 또 띄운다, 예제 해석 둘, PNG 둘) 지우거나 닫은 칸 자리로 온 칸(다음 최근 문서 줄 ✕·내려온 알림·올라온 판단 띠 줄·걷힌 덮개 밑·닫힌 메뉴 밑·단축키 창 밑)을 눌렀다.
 * 키보드·코드 click(detail 0)은 건드리지 않는다(Enter 되풀이는 256·279차 onKey)
 */
function clickGate(e: MouseEvent): void {
  if (e.detail === 1) {
    firstClick = e;
    shot = false;
  } else if (e.detail > 1 && shot) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}

/** 파일 글 하나(번역층이 옮기지 않는다) */
export const fileSpan = (text: string, cls?: string): HTMLSpanElement => h('span', { class: cls, translate: 'no' }, text);

/** 202차: mixSpan이 담은 원문(알림 상자 조각은 그린 쪽이 다시 그리지 않아 언어를 바꾸면 relangToasts가 이 원문으로 다시 옮긴다) */
const mixSource = new WeakMap<Element, [Mixed, boolean | undefined]>();

/**
 * 파일 글이 섞인 글을 지금 언어로 옮겨 담은 span(번역층은 건너뛴다 — 언어를 바꾸면 그린 쪽이 다시 그린다).
 * ui면 사전 틀이 잡은 앱 글(오류 까닭 등)도 옮긴다(199차 — i18n.ts mixNodes)
 */
export function mixSpan(m: Mixed, cls?: string, ui?: boolean): HTMLSpanElement {
  const el = h('span', { class: cls, 'data-i18n-skip': true }, ...mixNodes(m, ui));
  mixSource.set(el, [m, ui]);
  return el;
}

/** 231차: 알림 칸마다 마지막으로 넣은 마디의 열쇠(화면 언어와 넣기 전 HTML·글) */
const liveKeys = new WeakMap<Element, string[]>();

/**
 * 231차(WCAG 4.1.3 상태 메시지): 알림 칸(aria-live) 안을 다시 그린다 — 앞에서부터 같은 마디(넣기 전 HTML·글, 같은 화면 언어)는 그대로 두고 처음 달라진 마디부터 바꾼다(모두 같으면 손대지 않는다).
 * 상태 줄(footer 통째 live)·측정 띠 글·패널 아래 띠는 고르기·패널 다시 그리기(깎기 계산 사건)마다, 측정 중에는 포인터가 점에 머물러 코어가 끌어온 점을 기억하거나
 * 커서 아래 Shift로 잠글 방향이 바뀔 때마다 통째로 새 마디를 넣어, 그대로인 문서 요약·고른 줄·안내를 화면 읽기 프로그램이 거듭 읽을 수 있었다(220·221차 꼴 — 같은 글을 새 알림 마디로).
 * 번역층은 글 마디를 제자리에서 옮겨(nodeValue) 마디 차례가 그대로이고, 언어가 바뀌면 열쇠가 달라 통째로 다시 그린다(54·201차 그대로)
 */
export function putLive(el: Element, ...nodes: (Node | string)[]): void {
  steady(el, () => {
    const lang = screenLanguage();
    const keys = nodes.map((n) => `${lang} ${typeof n === 'string' ? n : n instanceof Element ? n.outerHTML : n.textContent}`);
    const was = liveKeys.get(el);
    const same = was?.length === el.childNodes.length;
    let i = 0;
    if (same) while (i < keys.length && keys[i] === was![i]) i++;
    if (same && i === keys.length && i === was!.length) return;
    while (el.childNodes.length > i) el.lastChild!.remove();
    el.append(...nodes.slice(i));
    liveKeys.set(el, keys);
  });
}

/** 279차: 키를 누르고 있는 되풀이 동안인지(app.ts — 되풀이 keydown부터 keyup·창 흐려짐·다음 첫 누름까지, Shift 같은 수정 키는 빼고) */
let held = false;
export function holdLive(on: boolean): void {
  held = on;
}

/**
 * 279차(키 누르고 있기): 운영 체제는 누르고 있는 키를 초당 약 30번 되풀이해(repeat) ← → 한 이동·↑ ↓ 줄·다음 찾기·판재 따라가기·걸음 버튼 Enter가 걸음마다
 * 상태 막대·패널 아래 띠·찾기 셈(알림 칸)을 바꿔 지난 걸음을 손을 뗀 뒤까지 읽었고, 패널 손잡이 화살표는 걸음마다 저장소에 썼다. 되풀이 동안은 열쇠(칸)마다 calm(1초에 한 번 —
 * 끝에는 마지막 것), 아니면 미룬 것을 버리고 곧바로(그때를 재어 이어지는 되풀이는 1초가 찰 때)
 */
export function steady(key: object, put: () => void): void {
  if (!held) calm(key);
  calm(key, put);
}

/** 276차: 묶음 열쇠(칸·깎기 탭)마다 마지막으로 넣은 때와 미룬 넣기 시계 */
const calms = new WeakMap<object, { at: number; t?: ReturnType<typeof setTimeout> }>();

/**
 * 276차(화면 낭독기 알림 홍수): 잦게 바뀌는 알림 칸 글을 열쇠마다 1초에 한 번만 넣는다(put) — 1초 안에 다시 오면 1초가 찼을 때 마지막 것 하나(그사이 것은 버림).
 * 화면 낭독기는 알림 칸이 바뀔 때마다 그 글을 줄에 쌓아, 읽는 중 단계 글(작은·중간 파일은 0.1~0.3초 사이에 단계 넷)·판재 따라가기 막대 끌기(가공마다 상태 막대)의
 * 지난 글을 문서를 연 뒤·끌기를 멈춘 뒤까지 읽었다. put 없이 부르면 미룬 것을 버리고 처음으로(칸이 숨을 때·다른 길로 곧바로 넣을 때)
 */
export function calm(key: object, put?: () => void): void {
  const s = calms.get(key) ?? { at: -1e9 };
  clearTimeout(s.t);
  if (!put) {
    calms.delete(key);
    return;
  }
  calms.set(key, s);
  const wait = s.at + 1000 - performance.now();
  if (wait > 0) s.t = setTimeout(() => calm(key, put), wait);
  else {
    s.at = performance.now();
    put();
  }
}

let toastHost: HTMLElement | null = null;
/** 227차: 알림 상자 비키기(unhide)를 문서에 달았는가(한 번만 — 몸을 간 시험이 새 상자를 붙여도 듣는 쪽은 지금 상자를 본다) */
let watching = false;

/**
 * 227차(WCAG 2.4.11 초점이 가려지지 않음): 알림 상자(.toasts — z 80, 화면 아래 가운데에 고정)는 패널·휴대폰 시트 몸통·시작 화면·화면 아래까지 늘어난 메뉴의 아래쪽 위에 뜬다.
 * 키보드 초점이 그 밑 칸에 들면 칸이 이미 굴림 칸 안이라 브라우저가 굴리지 않고(몸통 끝 줄은 더 굴릴 수도 없다) 알림 하나에 통째로 가려질 수 있었다.
 * 초점이 든 칸(알림 상자 밖)이 알림 하나의 자리 안에 다 들면 상자를 그 칸 위 6px로 비켜 올리고(인라인 bottom — CSS 자리보다 앞섬), 알림 밖 다른 칸으로 가면 CSS 자리로 돌린다.
 * 알림 안 초점(닫기·동작 버튼)은 그대로(상자가 초점 밑에서 튀지 않게), 일부만 가린 칸·알림 사이 틈·좁은 알림 옆·칸 위에 상자가 들 자리가 없을 때는 올리지 않는다(보통 화면은 그대로)
 */
function unhide(e: FocusEvent): void {
  const host = toastHost;
  const el = e.target;
  if (!host || !(el instanceof Element) || host.contains(el)) return;
  if (host.style.bottom) host.style.bottom = '';
  const r = el.getBoundingClientRect();
  const high = host.getBoundingClientRect().height;
  for (const t of host.children) {
    const b = t.getBoundingClientRect();
    if (high && r.top >= b.top && r.bottom <= b.bottom && r.left >= b.left && r.right <= b.right && r.top - high - 6 >= 0) {
      host.style.bottom = `${Math.round(innerHeight - r.top + 6)}px`;
      return;
    }
  }
}

/**
 * 202차: 언어가 바뀌면(app.ts languagechange) 떠 있는 알림의 그때 언어 조각(mixSpan — 「…: 다시 읽었습니다.」·「읽지 않은 파일: …」·오류 글)을 원문에서 새 언어로 다시 옮긴다.
 * 201차까지는 상자에서 빠질 때(2.5~8초)까지 앞 언어 글이 새 화면 언어 아래 남았다(WCAG 3.1.2). 거두지 않는 까닭: 알림 상자의 글 마디 알림은 번역층이 이미 새 언어로 옮기고
 * (알림 영역 안 글이 바뀜 — 화면 읽기 프로그램에 따라 다시 읽힘, 상태 막대와 같음), 거두면 읽지 못한 알림(문서가 열린 동안 다시 볼 곳이 없는 오류 — 147차)을 잃는다
 */
export function relangToasts(): void {
  for (const el of toastArea().querySelectorAll('[data-i18n-skip]')) {
    const s = mixSource.get(el);
    if (s) el.replaceChildren(...mixNodes(...s));
  }
}

/**
 * 알림 상자(aria-live) — 없거나 문서 밖이면(몸을 간 시험 등) 빈 상자를 body에 새로 붙인다.
 * 156차: 앱을 만들 때 한 번 불러 빈 채로 붙여 둔다(app.ts). 첫 알림 때 상자째 새로 붙이면, 알림 영역은 글이 바뀌기 전부터 접근성 트리에
 * 있어야 하므로 화면 읽기 프로그램에 따라 첫 안내(role=status)를 읽지 않을 수 있었다. 빈 상자는 크기·배경·그림자가 없고 누르기를 통과시킨다(styles.css .toasts)
 * 227차: 처음 붙일 때 문서의 초점 사건에 알림 상자 비키기(unhide)를 한 번 단다
 */
export function toastArea(): HTMLElement {
  if (!toastHost?.isConnected) {
    toastHost = h('div', { class: 'toasts', 'aria-live': 'polite' });
    document.body.append(toastHost);
    if (!watching) document.addEventListener('focusin', unhide);
    watching = true;
  }
  return toastHost;
}

/** 208차: 알림이 버튼 누름으로 빠질 때 남은 알림이 없으면 갈 칸들(앱이 정한다 — 차례대로 초점을 받는 첫 칸) */
let spare: () => readonly (HTMLElement | null | undefined)[] = () => [];
export function toastSpare(f: typeof spare): void {
  spare = f;
}

/**
 * 알림 하나를 뗀다. 208차(WCAG 2.4.3): ✕·동작 버튼을 키보드로 누르면 알림째 떼어져 초점이 문서로 빠졌다(HTML focus fixup) — 초점이 그 알림 안이었을 때만 남은 알림 가운데 같은 차례(모자라면 마지막)의
 * 같은 자리 버튼(✕면 ✕, 아니면 첫 버튼 — 176차 판단 띠 꼴), 남은 알림이 없으면 앱이 준 칸 가운데 초점을 받는 첫 칸(207차 꼴 — 숨은·inert 칸은 받지 않는다). 밖이었으면 그대로.
 * 209차: 넷 한도로 빼는 알림도 이 길로(새 알림이 와 초점 든 안내가 빠지면 같은 자리 — 남은 알림의 같은 차례 버튼)
 * 514차: 그 칸의 멈춤(holdOpen)을 거둔다 — 닫기를 비우고 시계·숨은 탭 듣기를 뗀다. 전에는 ✕·동작·넷 한도·같은 글로 뗀 되돌리기 알림(24시간)의 시계가
 * 떼어진 칸과 「되돌리기」 함수(지운 사본·앞 값)를 24시간 쥐었다(STEP pushToast drop과 같은 꼴)
 */
function dropToast(el: Element): void {
  const box = el.parentElement;
  const at = box ? [...box.children].indexOf(el) : -1;
  const had = el.contains(document.activeElement) ? document.activeElement : null;
  el.remove();
  const t = holds.get(el as HTMLElement);
  if (t) (t.done = null), t.later();
  if (!had) return;
  const next = box?.children[Math.min(at, box.childElementCount - 1)];
  for (const to of next ? [next.querySelector<HTMLElement>(had.matches('.toast-x') ? '.toast-x' : 'button')] : spare()) {
    to?.focus({ preventScroll: true });
    if (to && document.activeElement === to) return;
  }
}

/**
 * 211차 같은 글 하나 규칙의 열쇠: kind와 조각마다 원문(212차 — mixSpan이면 든 원문, 아니면 글. 문자열은 원문 — 번역층이 붙인 뒤 옮긴다).
 * 붙이기 전 글로 짓는다(번역층은 붙인 뒤에 옮긴다)
 */
const keyOf = (kind: string, parts: readonly (string | Node)[]): string => kind + JSON.stringify(parts.map((p) => mixSource.get(p as Element) ?? (p as Node).textContent ?? p));

/** 같은 열쇠의 알림을 뗀다(dropToast — 초점이 그 안이었으면 208·209차 남은 알림의 같은 자리·남는 칸) */
function dropSame(key: string): void {
  for (const c of [...toastArea().children]) if ((c as HTMLElement).dataset.k === key) dropToast(c);
}

/** 621차: 이제 맞지 않게 된 안내를 제 시간 앞에 뗀다 */
export const toastGone = (message: string): void => dropSame(keyOf('info', [message]));

/** 302차: 알림 상자 id 셈(동작·✕ 단추의 설명 — toast) */
let toastSeq = 0;

/**
 * 잠깐 보이는 알림(오류는 role=alert). 글 조각 목록이면 조각마다 글 마디 하나(번역층이 따로 옮긴다). action을 주면 단추 하나(누르면 실행하고 닫는다).
 * 560차: doc이면 지금 문서 이야기(해석·3D 보기 경고 수, 다시 읽음·읽지 못함, 이동 없는 줄, 시뮬레이션하지 않음·계산 오류, 멈춘 읽기의 「열린 문서는 그대로」) — 새 문서를 넣거나
 * 다시 읽으면 dropDocToasts가 걷는다. 전에는 제 시간(2.5~8초)까지 남아 경고 없는 새 문서 위에 앞 문서의 「해석 경고 1개」가 떠 있었다. 저장·지우기·되돌리기·새 버전·
 * 다른 파일의 열기 오류처럼 문서가 바뀌어도 맞는 알림은 그대로 제 시간까지
 * 302차(WCAG 2.4.6·4.1.2): 알림이 여럿이면 「알림 닫기」·「다시 시도」가 같은 이름으로 여럿 보여 무엇을 닫고 다시 하는지 몰랐다 — 두 단추의 설명(aria-describedby)이 그 알림 상자(글)
 */
export function toast(message: string | readonly (string | Node)[], kind: 'info' | 'error' = 'info', ms = 4000, action?: { label: string; run: () => void }, doc = false): void {
  const host = toastArea();
  const parts = [message].flat();
  const el = h('div', { class: `toast ${kind}`, id: `toast-${++toastSeq}`, 'data-doc': doc, role: kind === 'error' ? 'alert' : 'status' }, ...parts);
  // 282차: ✕·동작 버튼으로 빠지면 위 알림이 그 자리로 내려온다 — 두 번 누름의 둘째 click이 그 알림을 닫거나 그 동작을 하지 않게(oneShot)
  const drop = (): void => {
    oneShot();
    dropToast(el);
  };
  if (action) {
    const act = h('button', { class: 'toast-act', type: 'button', 'aria-describedby': el.id }, action.label);
    act.addEventListener('click', () => {
      drop();
      action.run();
    });
    el.append(act);
  }
  const close = h('button', { class: 'toast-x', type: 'button', 'aria-label': '알림 닫기', title: '닫기', 'aria-describedby': el.id }, '×');
  close.addEventListener('click', drop);
  el.append(close);
  // 211차: 같은 글의 알림이 떠 있으면 그것을 빼고 새 알림을 붙인다 — 같은 실패를 거듭해도(받지 못한 조각의 다시 시도·같은 버튼 다시 누름) 쌓이지 않고 하나(가장 새 알림으로
  // 새로 읽히고 시간도 새로). 초점이 그 안이었으면 dropToast(208·209차 — 남은 알림의 같은 자리·남는 칸). 붙이기 전 글로 견준다(번역층은 붙인 뒤에 옮긴다)
  // 212차: 원문으로 견준다 — mixSpan 조각은 그때 언어로 옮겨 넣은 글이라(언어를 바꾸면 relangToasts가 다시 옮김) 211차의 글 견주기는 언어를 바꾼 사이의 같은 실패를 둘로 두었다(keyOf).
  // 214차: 열쇠 짓기·같은 열쇠 떼기를 keyOf·dropSame으로 — 받은 조각의 실패 알림 닫기(loadDone)도 같은 길로
  dropSame((el.dataset.k = keyOf(kind, parts)));
  host.append(el);
  // 157차: 마우스(손가락)가 알림 위에 있거나 초점이 알림 안(동작·닫기 버튼)에 있으면 시간이 되어도 닫지 않고, 떠나면 그때부터 다시 ms(230차 — 그 길을 holdOpen으로 꺼냄).
  // 한도(넷)·✕·동작 버튼은 그대로. 514차: 넷 한도 앞에 건다 — 한도가 이 알림 자신을 빼면(오류 넷 뒤 새 안내) 뺀 뒤에 시계를 걸었다(dropToast가 거둠)
  holdOpen(el, ms, () => el.remove());
  // 147차: 넷을 넘으면 가장 오래된 안내(info)부터 뺀다 — 가벼운 안내가 오류(문서가 열린 동안은 다시 볼 곳이 없다)를 밀어내지 않게.
  // 모두 오류면 가장 오래된 것(한도는 늘 지킨다). 오류가 없으면 전과 같다. 209차: 초점이 빼는 알림 안이면 남은 알림의 같은 자리로(dropToast)
  while (host.childElementCount > 4) dropToast((host.querySelector(':scope>.info') ?? host.firstElementChild)!);
}

/** 560차: 지금 문서 이야기인 알림을 걷는다(위 doc — 초점이 그 안이면 dropToast가 옮김) */
export function dropDocToasts(): void {
  for (const c of toastArea().querySelectorAll('[data-doc]')) dropToast(c);
}

/**
 * 303차(실수 회복 — 휴대폰에서 옆 단추를 잘못 누른 한 번): 다시 만들 수 없는 사용자 자료를 지운 알림에 「되돌리기」(10초 — 누르면 undo, 그냥 두거나 ✕로 닫으면 지운 그대로).
 * 확인 상자보다 가볍다(잇단 지우기를 막지 않는다). 같은 글 알림 하나(211차)·멈춤(157·230·271차)은 toast 그대로
 * 512·513차: 24시간(WCAG 2.2.1 20 Hour Exception, STEP 503과 같은 꼴) — 최근 문서 ✕·모두 지우기, 설정 「기본값으로」, 공구 「기억 지우기」 모두
 * 앞 값이 화면·저장 어디에도 남지 않아 이 「되돌리기」가 되살리는 유일한 길이다. ✕·되돌리기·알림 넷 한도로 닫힘은 그대로
 */
export const UNDO_MS = 24 * 60 * 60 * 1000;
export function undoToast(message: string | readonly (string | Node)[], undo: () => void): void {
  toast(message, 'info', UNDO_MS, { label: '되돌리기', run: undo });
}

/** 230차: 시간으로 닫는 칸(holdOpen)마다 포인터가 올라 있는가·걸린 닫기와 그 시간·타이머·다시 재기 */
interface Hold {
  over: boolean;
  ms: number;
  done: (() => void) | null;
  timer?: ReturnType<typeof setTimeout>;
  later: () => void;
}
const holds = new WeakMap<HTMLElement, Hold>();

/**
 * 시간으로 닫는 내용(WCAG 2.2.1 시간 조절 — 연장): ms 뒤 done을 부른다. 다만 포인터(손가락)가 el 위에 있거나 키보드 초점이 el 안(동작·닫기 버튼)에 있으면 시간이 되어도
 * 부르지 않고, 떠나면(pointerleave·focusout) 그때부터 다시 ms를 잰다 — 다시 볼 곳이 없는 오류·경고·새 버전 안내를 읽거나 버튼을 누르려는 동안 사라져 초점이 문서로 빠지지 않게(157차 알림 상자).
 * 230차: 157차가 toast 안에 둔 길을 꺼내 측정 띠 위 알림(measure-lock.ts showFlash — 잠글 방향·기억할 점이 없다는 경고, 같은 글이 남는 다른 자리 없음)도 함께 쓴다(전에는 올려도 3.2초에 사라짐).
 * 듣기는 칸마다 한 번(띠 위 알림은 늘 있는 같은 칸에 글을 바꿔 넣는다 — 올린 채 새 글이 와도 올림이 이어짐). 같은 칸에 다시 걸면 앞 닫기를 바꾸고, done이 null이면 걸린 닫기를 거둔다
 */
export function holdOpen(el: HTMLElement, ms: number, done: (() => void) | null): void {
  let s = holds.get(el);
  if (!s) {
    const t: Hold = {
      over: false,
      ms,
      done: null,
      later: () => {
        clearTimeout(t.timer);
        // 514차: 숨은 동안 걸린 once 듣기도 뗀다(새로 재거나 거둘 때 — 떼어진 알림이 다시 보일 때 시계를 새로 걸지 않게)
        document.removeEventListener('visibilitychange', t.later);
        if (t.done)
          t.timer = setTimeout(() => {
            if (t.over || el.contains(document.activeElement)) return;
            // 271차(WCAG 2.2.1·4.1.3): 탭이 숨은 동안(다른 탭·앱, 휴대폰 화면 끔) 시간이 되면 닫지 않고 보일 때 그때부터 다시 ms — 숨은 동안 뜬 열기 오류·「다시 시도」
            // 알림이 돌아오기 전에 사라졌다(숨은 탭도 시계는 늦게나마 운다). 듣기는 그 칸의 later 하나(once — 같은 칸은 겹치지 않고 보이면 떨어진다)
            if (document.hidden) return void document.addEventListener('visibilitychange', t.later, { once: true });
            const d = t.done;
            t.done = null;
            d?.();
          }, t.ms);
      },
    };
    holds.set(el, (s = t));
    el.addEventListener('pointerenter', () => (t.over = true));
    el.addEventListener('pointerleave', () => {
      t.over = false;
      t.later();
    });
    el.addEventListener('focusout', t.later);
  }
  s.ms = ms;
  s.done = done;
  s.later();
}

/**
 * 214차: 알림의 「다시 시도」를 누른 조각 이름(loadFailed — 또 받지 못하면 「새로 고침」, 받으면 loadDone이 뺀다).
 * 215차: 셈 열쇠는 이름, 탭 몸통은 받기 함수(panel.ts waitTab — 한 조각을 탭 이름 여럿이 함께 쓴다)
 * 299차: 누른 수(탭 몸통 실패 글 열쇠 — 연결이 끊긴 채 누른 다시 시도의 또 실패도 새 alert)
 */
const tried = new Map<unknown, number>();
/** 211차 실패 글 하나(이름은 그 기능을 여는 탭·메뉴 항목의 글) */
// 235차: 이름이 파일 글 자리(언어 이름 — i18n.ts nameOf, 그 마디에 lang)면 그대로 끼우고 앱 글 이름(탭·메뉴 항목 글)은 앞처럼 이어 옮긴다. 셈 열쇠는 이름 글(plainText)
// 299차(오프라인): 연결이 끊겼으면(navigator.onLine 거짓 — 서비스 워커가 조각을 담기 전이거나 쓸 수 없는 곳) 까닭과 다시 할 때를 함께(core.ts measureFailText 꼴)
const failText = (name: string | FileText, off = navigator.onLine === false): HTMLSpanElement =>
  mixSpan(off ? mix`인터넷 연결이 끊겨 ${name}을(를) 불러오지 못했습니다. 연결되면 다시 시도하십시오.` : mix`${name}을(를) 불러오지 못했습니다.`, undefined, true);

/**
 * 214차 셈(tried)으로 고른 실패 글의 동작: 누른 다시 시도도 받지 못했으면 「새로 고침」, 아니면 누를 때 셈에 넣고 다시 받는 「다시 시도」.
 * 299차: 연결이 끊긴 동안은 「다시 시도」 그대로 — 새로 고침은 서비스 워커가 맡지 않은 쪽을 브라우저의 연결 없음 쪽으로 바꿔 연 문서를 잃는다(연결된 뒤 또 실패면 「새로 고침」)
 */
function failAction(retry: () => void, key: unknown): { label: string; run: () => void } {
  return tried.has(key) && navigator.onLine !== false
    ? { label: '새로 고침', run: () => location.reload() }
    : {
        label: '다시 시도',
        run: () => {
          tried.set(key, (tried.get(key) ?? 0) + 1);
          retry();
        },
      };
}

/**
 * 211차: 열 때 받는 조각(동적 가져오기)을 받지 못했다(오프라인에서 새 판과 옛 캐시가 엇갈림·연결 끊김 등) — 글은 「{이름}을(를) 불러오지 못했습니다.」 하나(이름은 그 기능을 여는
 * 탭·메뉴 항목의 글 — 한 기능 한 낱말, 틀이 잡은 이름도 옮긴다)와 「다시 시도」(같은 받기를 다시 — 받지 못한 약속은 비워 둔다). 전에는 console.error만 남아 빈 탭·「불러오는 중…」에
 * 멈춘 탭·열리지 않는 창으로 까닭 없이 보였다(WCAG 3.3.1·4.1.3). body(탭 몸통 — panel.ts waitTab)를 주면 거기에 글(role=alert)과 버튼, 없으면(창 — 단축키 창) 알림 상자의 동작 버튼.
 * 214차: 알림의 「다시 시도」를 누른 뒤 또 받지 못하면 그 알림의 버튼은 「새로 고침」(같은 문서에서 받지 못한 모듈 받기는 브라우저가 실패로 기억할 수 있어 — HTML module map — 다시 시도가
 * 또 곧바로 실패한다. 새로 고치면 서비스 워커가 HTML을 네트워크 먼저로 받아 새 판과 그 조각을, 오프라인이면 담아 둔 같은 판을 준다). 글은 그대로라 같은 글 알림 하나(버튼만 바뀜).
 * 세는 것은 알림의 다시 시도 누름뿐(tried — 조용한 다시 받기·메뉴·? 키로 다시 연 실패는 넣지 않는다), 받으면 loadDone이 뺀다.
 * 215차: 탭 몸통의 「다시 시도」도 같은 셈과 같은 버튼(214차는 몸통을 그대로 두어 또 눌러도 또 실패했다). 셈 열쇠는 key — 탭 몸통은 받기 함수를 준다(정보 탭 조각 하나를
 * 공구·가공·변수·정보 이름 넷이 함께 써 이름으로 세면 한 탭의 누름이 같은 조각의 다른 탭에 닿지 않는다), 탭을 바꿔 다시 그린 실패 글은 세지 않는다. 몸통 버튼의 data-key는
 * 137차 몸통 열쇠(panel.ts render)라 글이 「새로 고침」으로 바뀌어도 다시 그린 몸통에서 초점은 같은 자리 버튼(211차 — 글이 열쇠면 탭 버튼으로 갔다)
 * 220차(WCAG 4.1.3): 앱이 같은 탭 몸통을 다시 그릴 때마다(언어 바꿈·새 문서·같은 탭 다시 보이기·고르기·한 이동씩·장면 경고 등 — panel.ts render) 같은 실패 글이 새 role=alert 마디로 붙어
 * 사용자가 이 실패에 아무것도 누르지 않았는데도 화면 읽기 프로그램이 거듭 읽을 수 있었다. 글 열쇠(이름과 버튼 원문 — data-fail)가 그리기 전 몸통의 실패 글과 같으면(was) role 없이 같은 글로 그린다.
 * 처음 실패·누른 다시 시도의 또 실패(버튼이 「새로 고침」)·탭을 바꿔 처음 보인 실패는 열쇠가 달라(render는 같은 탭일 때만 was를 준다) alert. 같은 마디를 옮겨 붙이지 않는 까닭은 render가 몸통을 비워
 * 떼었다 붙이면 브라우저에 따라 새로 끼운 alert로 볼 수 있어서다. 버튼 data-key(137·215차 초점 열쇠)는 그대로. 알림 상자 갈래(거듭 누르면 새로 붙여 다시 읽힘 — 211차)는 그대로
 */
export function loadFailed(name: string | FileText, retry: () => void, body?: HTMLElement, key: unknown = plainText([name]), was?: string): void {
  if (!body) return toast([failText(name)], 'error', 8000, failAction(retry, key));
  const parts = failParts(name, retry, key);
  const fail = plainText([name]) + parts[2].textContent + (tried.get(key) ?? '');
  body.append(h('p', { class: 'hint', role: fail === was ? null : 'alert', 'data-fail': fail }, ...parts));
}

/**
 * 215차: 실패 글과 그 동작 버튼 — 탭 몸통(loadFailed)과 시작 화면 오류 칸(app.ts openFailed — 오류 칸이 role=alert라 바로 넣는다)이 같은 셈.
 * 버튼의 data-key는 137차 몸통 열쇠(글이 「새로 고침」으로 바뀌어도 다시 그린 몸통에서 같은 자리)
 */
export function failParts(name: string | FileText, retry: () => void, key: unknown = plainText([name])): [HTMLSpanElement, string, HTMLButtonElement] {
  const act = failAction(retry, key);
  const b = h('button', { class: 'btn small', type: 'button', 'data-key': 'load' }, act.label);
  b.addEventListener('click', act.run);
  return [failText(name), ' ', b];
}

/** 646차: 새 프로그램을 짓는 상자(craft-ui.ts)의 이름 — 시작 화면과 코드 탭의 단추, 상자의 제목 */
export const CRAFT = '가공 프로그램 짓기';
/** 646차: 누를 때 받는 조각 하나를 받아 연다. 받지 못하면 off를 부르고 「다시 시도」를 단 알림을 낸다(again — 주지 않으면 같은 일을 다시) */
export function openLate<M>(name: string, load: () => Promise<M>, run: (m: M) => unknown, again: () => void = () => openLate(name, load, run), off?: () => void): void {
  oneShot();
  void load()
    .then((m) => {
      loadDone(name);
      void run(m);
    })
    .catch((e: unknown) => {
      off?.();
      console.error(e);
      loadFailed(name, again);
    });
}

/**
 * 214차: 그 이름의 조각을 받았다(붙였다) — 떠 있는 그 실패 알림을 닫는다(같은 글 하나 규칙의 열쇠·dropSame). 213차까지는 조용한 다시 받기(3D 보기 띠)·? 키·메뉴로 다시 열어(단축키 창)·
 * 메뉴에서 다시 골라(언어 사전) 받아도 앞 실패 알림이 저절로 닫힐 때(8초)까지 남았고, 그 「다시 시도」는 아무것도 하지 않거나(받은 뒤·창이 열린 동안) 같은 일을 다시 하고 닫혔다
 */
export function loadDone(name: string | FileText): void {
  tried.delete(plainText([name]));
  // 299차: 끊긴 동안 띄운 글(까닭 든 글)도 — 받은 때는 연결된 때라 지금 글만 닫으면 남았다
  for (const off of [false, true]) dropSame(keyOf('error', [failText(name, off)]));
}
