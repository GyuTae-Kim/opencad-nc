/**
 * 파일 주소로 열기 상자 둘(유입 ④-1 — 포럼·메신저에 붙인 「이 파일 보기」 링크, site-kit opencad-site-kit/open-url 공용 규칙). 열 때 받는 조각(app.ts — 첫 화면 JS 밖,
 * 오프라인은 서비스 워커가 빌드 조각을 미리 담는다). 스타일은 키보드 단축키 창의 shortcuts.css를 같이 쓴다(.sc-back·.sc-box·.sc-head + 이 상자의 .ud-*).
 * - askOpenSite: 시작 주소 ?open=이 다른 사이트 파일이면 받기 전에 그 사이트 이름(host)과 주소 전체를 보이고 묻는다 — 「열기」면 true, 「취소」·Esc·뒤로 단추·바깥 누르기면 false.
 * - askAddress: 시작 화면 「주소로 열기」 — 주소 칸(type=url)에 넣고 「열기」(Enter). check가 거절 글을 돌려주면 칸 밑에 보이고(aria-invalid — 칸에 초점) 상자는 그대로,
 *   받으면 상자를 닫고(초점을 연 곳으로 돌린 뒤) 돌려준 함수로 연다. 사용자가 직접 넣은 주소라 다른 사이트여도 다시 묻지 않는다.
 * 상자 꼴은 키보드 단축키 창(shortcuts.ts — 205·275·282차)과 같다: role=dialog·aria-modal·aria-labelledby(제목)·aria-describedby(본문), 열린 동안 parent의 다른 자식은 inert
 * (이미 inert인 것은 건드리지 않는다), Tab·Shift+Tab은 상자 안 칸만 돌고, Esc·안드로이드 뒤로(watchClose)·바깥 누르기(누름과 click 모두 바깥)는 취소,
 * 닫으면 inert를 풀고 연 곳(숨거나 떼어졌으면 spare 차례의 첫 칸)으로 초점. 앱 창 키는 상자 안 키를 고르지 않는다(app.ts onKey — aria-modal).
 */
import './shortcuts.css';
import { h, mixSpan, oneShot, watchClose } from './dom';
import { fileText, mix } from './filetext';

/** 다른 사이트 파일을 묻는 상자 제목 */
export const OPEN_SITE_TITLE = '다른 사이트의 파일 열기';
/** 「주소로 열기」 상자 제목(시작 화면 단추와 같은 글) */
export const OPEN_ADDRESS_TITLE = '주소로 열기';

let seq = 0;

type Spare = () => readonly (HTMLElement | null | undefined)[];

interface ModalParts {
  parent: HTMLElement;
  title: string;
  /** 본문 마디(단추 줄 앞) */
  body: readonly HTMLElement[];
  /** 단추 줄(앞이 주 단추) */
  buttons: readonly HTMLButtonElement[];
  /** 상자 설명(aria-describedby — 본문 첫 문단) */
  describe?: HTMLElement;
  /** 열 때 초점 */
  first: HTMLElement;
  /** 취소(Esc·뒤로 단추·바깥 누르기) — 닫은 뒤 한 번 */
  onCancel: () => void;
  /** 있으면 본문·단추를 form으로 감싸 Enter(칸)·주 단추 누름을 받는다 */
  onSubmit?: () => void;
  spare?: Spare;
}

/** 상자를 parent 끝에 열고 닫기 함수를 돌려준다(두 번 닫아도 한 번) */
function openModal(o: ModalParts): () => void {
  const opener = document.activeElement as HTMLElement | null;
  const id = `ud-title-${++seq}`;
  const actions = h('div', { class: 'ud-actions' }, ...o.buttons);
  const inner = o.onSubmit ? h('form', { class: 'ud-body', novalidate: true }, ...o.body, actions) : h('div', { class: 'ud-body' }, ...o.body, actions);
  if (o.describe && !o.describe.id) o.describe.id = `ud-desc-${seq}`;
  // 상자 자신도 초점을 받을 수 있게(-1): 본문 글을 눌러도 초점이 상자 밖(문서)으로 빠지지 않는다
  const box = h(
    'div',
    { class: 'sc-box ud-box', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id, 'aria-describedby': o.describe?.id, tabindex: -1 },
    h('div', { class: 'sc-head' }, h('h2', { id }, o.title)),
    inner,
  );
  const back = h('div', { class: 'sc-back' }, box);
  const made = [...o.parent.children].filter((el) => !el.hasAttribute('inert'));
  for (const el of made) el.setAttribute('inert', '');
  o.parent.append(back);
  let open = true;
  const close = (): void => {
    if (!open) return;
    // 282차 꼴: 상자가 떼어지면 두 번 누름의 둘째 click이 밑 칸을 누르지 않게
    oneShot();
    open = false;
    off();
    back.remove();
    for (const el of made) el.removeAttribute('inert');
    for (const el of [opener, ...(o.spare?.() ?? [])]) {
      if (!el?.isConnected) continue;
      el.focus({ preventScroll: true });
      if (document.activeElement === el) break;
    }
  };
  const cancel = (): void => {
    if (!open) return;
    close();
    o.onCancel();
  };
  // 275차 꼴: 안드로이드 뒤로 단추·뒤로 몸짓(닫기 요청)도 취소
  const off = watchClose(cancel);
  if (o.onSubmit) {
    const submit = o.onSubmit;
    inner.addEventListener('submit', (e) => {
      e.preventDefault();
      if (open) submit();
    });
  }
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    } else if (e.key === 'Tab') {
      // 상자 안 칸만 돈다(숨은·끈 칸 빼고)
      const list = [...box.querySelectorAll<HTMLElement>('button, input, [tabindex="0"]')].filter((el) => !el.closest('[hidden]') && !(el as HTMLButtonElement).disabled);
      if (!list.length) return;
      e.preventDefault();
      const at = list.indexOf(document.activeElement as HTMLElement);
      list[(at < 0 ? 0 : at + (e.shiftKey ? list.length - 1 : 1)) % list.length]!.focus();
    }
  });
  // 바깥 누르기 = 취소: 누름(pointerdown)과 그 click이 모두 상자 밖일 때만(상자 안 글을 끌어 고르다 밖에서 떼면 그대로). 단축키 창은 마우스를 pointerdown에서 닫지만,
  // 이 상자는 click에서 닫는다 — 여는 단추(시작 화면 「주소로 열기」)를 두 번 누르면 둘째 누름이 막 뜬 상자 바깥에 닿는데, 그 click은 여는 쪽 oneShot으로
  // dom.ts clickGate가 거른다(282차 꼴 — pointerdown은 거르지 않는다)
  let down = false;
  back.addEventListener('pointerdown', (e) => {
    down = !box.contains(e.target as Node);
  });
  back.addEventListener('click', (e) => {
    if (down && !box.contains(e.target as Node)) cancel();
    down = false;
  });
  o.first.focus();
  return close;
}

const button = (label: string, cls: string, type: 'button' | 'submit' = 'button'): HTMLButtonElement => h('button', { class: `tbtn ${cls}`, type }, label);

/**
 * 시작 주소 ?open=이 다른 사이트(host)의 파일이면 받기 전에 묻는다. 파일은 OpenCAD 서버를 거치지 않지만 그 사이트는 이 기기의 IP를 안다 — 그 말과 주소 전체(고정폭, 길면 줄 바꿈)를 보인다.
 * 열 때 초점은 「열기」(링크를 누른 사람이 열려고 온 길 — 본문은 상자 설명으로 함께 읽힌다)
 */
export function askOpenSite(parent: HTMLElement, host: string, url: string, spare?: Spare): Promise<boolean> {
  return new Promise((done) => {
    const yes = button('열기', 'primary');
    const no = button('취소', 'outline');
    const desc = h(
      'p',
      {},
      mixSpan(mix`${fileText(host)}에서 파일을 받아 이 브라우저에서 엽니다. 파일은 OpenCAD 서버를 거치지 않지만, 그 사이트에는 이 기기의 인터넷 주소(IP)가 전해집니다.`),
    );
    const close = openModal({
      parent,
      title: OPEN_SITE_TITLE,
      body: [desc, h('code', { class: 'ud-url', translate: 'no' }, url)],
      buttons: [yes, no],
      describe: desc,
      first: yes,
      onCancel: () => done(false),
      spare,
    });
    yes.addEventListener('click', () => {
      close();
      done(true);
    });
    no.addEventListener('click', () => {
      close();
      done(false);
    });
  });
}

/**
 * 「주소로 열기」 상자. check(칸 값)가 글을 돌려주면 받지 않은 까닭(칸 밑 오류 글 — 상자는 그대로), 함수를 돌려주면 상자를 닫은 뒤 그 함수로 연다.
 * onClose는 어느 길로 닫혀도 한 번(앱의 두 번 열지 않기 표시를 푼다)
 */
export function askAddress(parent: HTMLElement, check: (value: string) => string | (() => void), onClose?: () => void, spare?: Spare): void {
  const n = ++seq;
  const input = h('input', {
    id: `ud-input-${n}`,
    class: 'ud-input',
    type: 'url',
    inputmode: 'url',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    enterkeyhint: 'go',
    'aria-describedby': `ud-hint-${n}`,
  });
  const hint = h('p', { id: `ud-hint-${n}`, class: 'ud-hint' }, 'GitHub 파일 주소도 됩니다.');
  const err = h('p', { id: `ud-error-${n}`, class: 'ud-error', role: 'alert', hidden: true });
  const yes = button('열기', 'primary', 'submit');
  const no = button('취소', 'outline');
  let shut = false;
  const ended = (): void => {
    if (shut) return;
    shut = true;
    onClose?.();
  };
  const close = openModal({
    parent,
    title: OPEN_ADDRESS_TITLE,
    body: [h('label', { class: 'ud-label', for: input.id }, '파일 주소'), input, hint, err],
    buttons: [yes, no],
    first: input,
    onCancel: ended,
    onSubmit: () => {
      const r = check(input.value);
      if (typeof r === 'string') {
        // 같은 글을 다시 넣어도 알림 칸이 다시 읽게 비운 뒤 넣는다
        err.textContent = '';
        err.textContent = r;
        err.hidden = false;
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', `${err.id} ${hint.id}`);
        input.focus();
        return;
      }
      close();
      ended();
      r();
    },
    spare,
  });
  // 고치기 시작하면 오류 표시를 거둔다(글은 다음 「열기」까지 그대로 — 읽던 까닭이 사라지지 않게)
  input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
  no.addEventListener('click', () => {
    close();
    ended();
  });
}
