/**
 * 627차: 패널에서 문서가 있어야만 쓰는 부품 — 크기 손잡이의 움직임 · 재생 막대 짓기 · 코드 줄 그리기 · 찾기 막대와 찾기 셈.
 * panel.ts에서 글자 그대로 옮겼다(첫 화면 JS에서 뺌 — 모바일 성능 예산 jsBytes). 판단 띠 조각(doc-late.ts가 다시 내보냄)에 들어, 문서는 이것을 받은 뒤에만 생긴다:
 * 패널은 문서가 있는 자리에서만 core.ts docLate()로 부르고, 받는 중이나 받지 못한 때의 길이 따로 없다.
 */
import { PLAY_SPEEDS, type PlaySpeed } from '../view/playback';
import { findLines, findQuery } from './doc-late';
import { jobLineOf, jobLineToGlobal, lineNumberText } from './doc';
import { h, steady, winSize } from './dom';
import { fmtInt } from './format';
import { icon } from './icons';
import { composing } from './keys';
import { NARROW_WIDTH, SHEET_KEY, WIDTH_KEY, sheetFraction, type NcPanel, type PlayEls } from './panel';

function safeSet(key: string, v: string): void {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* 저장소를 못 쓰는 환경 */
  }
}

/** 172차: 손잡이를 끌지 않고 누르면 갈 크기 — 지금보다 뚜렷이(5%) 큰 첫 크기, 가장 크면 첫(가장 작은) 크기로 */
const nextSize = (now: number, sizes: number[]): number => sizes.find((s) => s > now * 1.05) ?? sizes[0]!;

/**
 * 넓으면 폭, 좁으면(아래 시트) 높이를 끌어서 바꾼다. 172차(WCAG 2.5.7 끄는 동작의 한 점 대안): 끌지 않고 떼면 다음 정해진 크기로 —
 * 작게(끌기 최소)·보통(CSS 기본 380px·46%)·크게(끌기 최대)를 돈다. 끌기 판정은 코어 문턱과 같다(마우스·펜 4px, 손가락 10px).
 * 지금 크기는 둔 변수를 먼저 읽는다(넓은 화면 패널은 CSS 최대 60%라 그린 폭이 변수보다 작을 수 있다)
 * 223차(WCAG 2.1.1·4.1.2): 손잡이는 초점을 받는 분리자(APG Window Splitter) — 넓은 화면 ←(넓게)·→ 20px, 시트 ↑(높게)·↓ 5%, Enter는 누르기와 같은 다음 크기.
 * 값(aria-valuenow — 기본 범위 0~100)은 패널이 작업 영역의 몇 %인가(넓은 화면 폭·시트 높이), 방향은 그때 화면 폭으로(바꿀 때·초점을 받을 때·224차: 작업 영역 크기가 바뀔 때 — sync).
 * 창 키(app.ts onKey)는 분리자의 화살표에서 돌아선다(재생할 수 있는 문서의 ←→ 한 이동 걷기보다 먼저). Home·End(가장 작게·크게)는 첫 화면 크기 허용 안에 들지 않아 두지 않았다
 */
export function bindGrip(p: Pick<NcPanel, 'el'>, workspace: HTMLElement): void {
  const grip = p.el.querySelector<HTMLElement>('.panel-grip')!;
  const area = (): DOMRect => workspace.getBoundingClientRect();
  const fitW = (w: number, a = area()): number => Math.max(260, Math.min(900, a.width - 200, w));
  /** 지금 크기(시트는 높이 비율): 둔 변수, 없으면 그린 크기, 그리기 전이면 CSS 기본 */
  const now = (sheet: boolean): number => {
    const r = p.el.getBoundingClientRect();
    return sheet
      ? parseFloat(workspace.style.getPropertyValue('--sheet-h')) / 100 || (r.height ? sheetFraction(r.height / Math.max(1, area().height)) : 0.46)
      : parseFloat(p.el.style.getPropertyValue('--panel-w')) || r.width || 380;
  };
  const put = (sheet: boolean, v: number): number => {
    if (sheet) workspace.style.setProperty('--sheet-h', `${Math.round(v * 100)}%`);
    else p.el.style.setProperty('--panel-w', `${Math.round(v)}px`);
    return v;
  };
  const next = (sheet: boolean): number => nextSize(now(sheet), sheet ? [0.22, 0.46, 0.85] : [260, 380, 900].map((w) => fitW(w)));
  const sync = (): void => {
    const sheet = window.innerWidth < NARROW_WIDTH;
    grip.setAttribute('aria-orientation', sheet ? 'horizontal' : 'vertical');
    grip.setAttribute('aria-valuenow', String(Math.round((sheet ? now(true) : now(false) / Math.max(1, area().width)) * 100)));
  };
  const save = (sheet: boolean, v: number): void => {
    // 279차: 화살표를 누르고 있는 되풀이(초당 약 30번)는 저장소 쓰기를 1초에 한 번(dom.ts steady — 미룬 것은 마지막 크기, 손을 떼거나 창을 떠나도 1초 안에). 크기·값(sync)은 곧바로
    steady(grip, () => safeSet(sheet ? SHEET_KEY : WIDTH_KEY, sheet ? v.toFixed(3) : String(Math.round(v))));
    sync();
  };
  grip.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    // 286차: 주 단추(왼쪽·손가락·펜 끝)만 끈다 — 오른쪽·가운데·펜 옆 단추 누름도 끌기를 시작해, 뗄 때 문맥 메뉴(Windows)면 누르기로 쳐 다음 크기로 돌았고
    // 누를 때 메뉴(macOS·Linux)면 그 누름의 뗌이 오지 않아 메뉴가 닫힌 뒤 단추 없이 지나가도 폭이 따라갔다
    if (ev.button) return;
    grip.setPointerCapture(ev.pointerId);
    const asSheet = window.innerWidth < NARROW_WIDTH;
    // 281차: 누를 때의 창 크기 — 끄는 도중 바뀌면(휴대폰 돌림·화면 나누기·브라우저 확대) 아래 x0·y0·작업 영역(box)·패널 자리(r)가 새 배치와 맞지 않아 폭이 튀고
    // (1280 → 1000이면 400 → 680px) 좁은 ↔ 넓은 경계를 넘으면 보이지 않는 앞 꼴 크기를 끌어 저장했다 — 바뀐 뒤 첫 움직임·뗌에서 바뀌기 전 크기로 끝낸다(누르기로 치지 않음)
    const at = winSize();
    const x0 = ev.clientX;
    const y0 = ev.clientY;
    const slop = ev.pointerType === 'touch' ? 10 : 4;
    let moved = false;
    const r = p.el.getBoundingClientRect();
    const box = area();
    // 지금 크기(시트는 높이 비율) — 끌면 끈 만큼, 끌지 않고 떼면 다음 정해진 크기. 281차: 둔 변수 먼저(now) — 끌지 않고 끝나면(창 크기 바뀜·pointercancel)
    // 그린 크기(넓은 화면은 CSS 60%로 묶인 폭)가 아니라 둔 크기를 그대로 기억한다(그린 크기면 둔 900 대신 묶인 폭을 기억해 끌지도 않았는데 다음에 줄었다)
    let v = now(asSheet);
    const move = (e: PointerEvent) => {
      // 286차: 누른 단추 없이 움직이면(왼쪽 끌기 중 오른쪽 누름의 문맥 메뉴가 뗌을 삼킴) 창 크기 바뀜처럼 지금 크기로 끝낸다
      if (winSize() !== at || !e.buttons) return up(e);
      if (Math.hypot(e.clientX - x0, e.clientY - y0) >= slop) moved = true;
      v = put(asSheet, asSheet ? sheetFraction((box.bottom - e.clientY) / Math.max(1, box.height)) : fitW(r.width + (x0 - e.clientX), box));
    };
    const up = (e: Event) => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      document.removeEventListener('visibilitychange', up);
      if (!moved && e.type === 'pointerup' && winSize() === at) v = put(asSheet, next(asSheet));
      save(asSheet, v);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
    // 271차: 끄는 중 탭이 숨으면(그 누름의 pointerup·pointercancel이 오지 않을 수 있다) pointercancel처럼 지금 크기로 끝낸다 — 전에는 돌아와 단추 없이 움직여도
    // 크기가 따라갔다(포인터 잡기가 남으면 어디서나). 끄는 동안만 단다
    document.addEventListener('visibilitychange', up);
  });
  grip.addEventListener('keydown', (e) => {
    const sheet = window.innerWidth < NARROW_WIDTH;
    const k = e.key;
    const d = k === (sheet ? 'ArrowUp' : 'ArrowLeft') ? 1 : k === (sheet ? 'ArrowDown' : 'ArrowRight') ? -1 : 0;
    // 256차: Enter(다음 정해진 크기 — 셋을 돎)는 누르고 있는 되풀이에 돌지 않게(손을 뗀 때 크기가 우연이었다). 화살표는 되풀이마다 그대로
    const v = d ? (sheet ? sheetFraction(now(true) + d * 0.05) : fitW(now(false) + d * 20)) : k === 'Enter' && !e.repeat ? next(sheet) : 0;
    if (!v || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    save(sheet, put(sheet, v));
  });
  grip.addEventListener('focus', sync);
  // 224차: 창 폭만 바뀌어도(초점 없이 — 화면 읽기 탐색 모드) 방향·값을 맞춘다 — 작업 영역 크기가 바뀌면(223차는 다음 초점까지 앞 값). 앱의 띠 감시와 같은 가드
  // 560차: 패널이 보이거나 크기가 바뀔 때도 — 기본 시트가 46%보다 높은 창(390×664 — 55%)에서 숨은 동안의 어림(46)이 초점까지 남았다
  const ro = typeof ResizeObserver !== 'undefined' && new ResizeObserver(sync);
  if (ro) for (const e of [workspace, p.el]) ro.observe(e);
  sync();
}

// ───────────────────────── 재생 막대 ─────────────────────────

/** 재생 막대를 짓는다(재생할 이동이 없으면 비우고 null) */
export function playBar(p: NcPanel, box: HTMLElement): PlayEls | null {
  const d = p.doc;
  box.textContent = '';
  box.hidden = !d?.nc || !d.nc.moves.count;
  if (box.hidden) return null;
  const mk = (ic: 'first' | 'play' | 'all', label: string, title: string, run: () => void): HTMLButtonElement => {
    const b = h('button', { class: 'btn small', type: 'button', title, html: `${icon(ic)}<span>${label}</span>` });
    b.addEventListener('click', run);
    return b;
  };
  const first = mk('first', '처음', '처음으로', () => p.host.seek(0));
  const btn = mk('play', '재생', '재생 / 멈춤 (Space)', () => p.host.togglePlay());
  btn.classList.add('play-btn');
  const all = mk('all', '전체', '전체 경로 보기', () => {
    p.host.stopPlay();
    p.host.seek(null);
  });
  const speed = h('select', { class: 'select small', 'aria-label': '재생 속도', title: '재생 속도' });
  for (const s of PLAY_SPEEDS) speed.append(h('option', { value: String(s) }, `×${s}`));
  speed.addEventListener('change', () => p.host.setSpeed(Number(speed.value) as PlaySpeed));
  const range = h('input', { type: 'range', min: 0, max: 1000, step: 1, value: 1000, 'aria-label': '재생 위치' });
  range.addEventListener('input', () => {
    const info = p.host.playbackInfo();
    if (info) p.host.seek((Number(range.value) / 1000) * info.total);
  });
  const time = h('span', { class: 'mono-dim' });
  const line = h('span', { class: 'mono-dim', 'data-i18n-skip': true });
  // 한 이동씩(← →, Shift면 10)·고른 줄까지 그리기
  const iconBtn = (ic: 'stepBack' | 'stepFwd' | 'toHere', label: string, title: string, run: () => void): HTMLButtonElement => {
    const b = h('button', { class: 'btn small icon-only', type: 'button', title, 'aria-label': label, html: icon(ic) });
    // 279차: 이전·다음 이동은 걸음 버튼(walk — Enter를 누르고 있으면 되풀이마다 한 걸음, app.ts onKey), 「여기까지 그리기」는 한 번
    if (ic !== 'toHere') b.classList.add('walk');
    b.addEventListener('click', run);
    return b;
  };
  const back = iconBtn('stepBack', '이전 이동', '이전 이동 (←, Shift+← 10개)', () => p.host.stepMove(-1));
  const fwd = iconBtn('stepFwd', '다음 이동', '다음 이동 (→, Shift+→ 10개)', () => p.host.stepMove(1));
  const toHere = iconBtn('toHere', '여기까지 그리기', '고른 줄까지 그리기', () => p.host.drawToLine());
  // 재생 중인 이동의 상태(끝점·이송·주축·공구·모달 G)
  const state = h('div', { class: 'play-state', 'aria-live': 'off', 'data-i18n-skip': true });
  // 318차(WCAG 3.2.3 일관된 차례): 패널을 닫으면 같은 일을 하는 재생 띠(app.ts buildPlayStrip)와 같은 차례 — 속도 다음 「전체」(띠는 끝 ✕). 「여기까지 그리기」(이 칸에만)는 「전체」 뒤 그대로
  box.append(h('div', { class: 'play-row' }, first, back, btn, fwd, speed, all, toHere, h('span', { class: 'play-info' }, time, line)), range, state);
  return { btn, range, time, line, speed, state, toHere };
}

// ───────────────────────── 코드 보기 ─────────────────────────

/** 코드 목록의 한 줄(panel.ts ensureCode가 만든 목록이 보이는 줄마다 부른다) */
export function codeRow(p: NcPanel, i: number, el: HTMLElement): void {
  const doc = p.doc;
  if (!doc || doc.edit?.hold(i, el)) return;
  // 615차: 줄을 고치는 동안 읽은 결과의 줄 번호
  const at = doc.edit?.seen(i) ?? i;
  const digits = String(Math.max(1, p.lineCount(doc))).length;
  const play = p.host.playbackInfo();
  const warn = p.warnAt(at);
  el.className = `vlist-row${at === doc.selLine ? ' sel' : ''}${play && play.line === at ? ' cur' : ''}${p.isHit(at) ? ' hit' : ''}${warn ? ' warn' : ''}`;
  // 173차(WCAG 4.1.2): 지금 줄(고른 줄, 없으면 재생 중인 줄 — focusRow, 한 무리에 하나)은 바탕으로만 보여 화면 읽기가 몰랐다 — 클래스와 같은 자리에서 aria-current로.
  // 줄은 목록 항목(338차 — vlist.ts listitem·전체 수·자리)이라 aria-selected는 뜻이 없다(listbox로 바꾸면 창 키 arrowOwner가 ↑↓ 줄 옮기기를 막음). 재생이 줄마다 옮겨도 aria-live는 두지 않는다
  el.setAttribute('aria-current', String(at === (doc.selLine >= 0 ? doc.selLine : (play?.line ?? -1))));
  const ln = lineNumberText(doc, i);
  const tx = p.lineText(doc, i).replace(/\t/g, '    ');
  // 269차: 그린 내용(자릿수·경고 풍선 글·줄 번호·줄 글)이 같으면 글 마디를 새로 만들지 않는다 — 줄 누름·재생 줄 바뀜·3D 고르기·찾기·굴림의 다시 채움마다
  // 마디를 갈아 고른 글(Selection)이 사라져 줄 안을 끌어 고르거나 두 번 눌러 고른 낱말을 복사하지 못했다(고르기 끝 click이 줄 고르기라 곧바로 다시 채움)
  const key = `${digits}\n${warn}\n${ln}\n${tx}`;
  const row = el as HTMLElement & { key?: string };
  if (row.key !== key) {
    row.key = key;
    el.textContent = '';
  // 263차: 줄 글(프로그램 — G-code·Heidenhain 낱말·주석)은 브라우저 쪽 번역이 옮기지 않게 translate="no"(앱 번역층은 .code-list로 건너뛴다). 줄 번호의 경고 풍선 글은 앱 글.
  // 312차(WCAG 1.1.1): 경고 줄 ▲(styles.css 가상 요소 글리프 — 색과 함께 눈으로만)는 화면 읽기에 「삼각형」이거나 무음이었다(풍선 글은 마우스 몫) — 줄 번호 앞에
  // 그림 역할·이름 「해석 경고」(있는 원문)의 빈 칸(크기 0 — 보이는 꼴 그대로). 이름은 번역층이 옮긴다(i18n.ts ATTR_INSIDE)
  el.append(h('span', { class: 'ln', style: `width:${digits + 1}ch`, ...(warn ? { title: warn } : {}) }, warn ? h('span', { class: 'wm', role: 'img', 'aria-label': '해석 경고' }) : null, ln), h('span', { class: 'tx', translate: 'no' }, tx));
  }
  doc.edit?.mark(i, el);
}

// ───────────────────────── 코드 찾기 ─────────────────────────

/** 코드 위 찾기 칸: 글(대소문자 무시)·N 번호·":줄 번호"(그 줄로 가기). Enter 다음, Shift+Enter 이전, Esc 닫기 */
export function findBar(p: NcPanel): HTMLElement {
  // 323차(1.3.5 입력 칸 꼴): 코드 글 칸 — 휴대폰 자판의 첫 글자 대문자·자동 고침(iOS — spellcheck=false는 밑줄만 끔)이 낱말 꼴 코드(CYCL DEF·CALL LBL)를 바꾸지 않게 끈다
  const input = h('input', { type: 'search', class: 'input small', placeholder: '찾기 — T5 · G43 · N100 · :120(줄로 가기)', 'aria-label': '코드에서 찾기', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off' });
  // 234차(WCAG 3.3.2): 「:줄 번호」·N 번호 꼴 안내가 자리 글뿐이라 치면 사라졌다 — 같은 글을 칸 title로(마우스 풍선 글, 이름은 aria-label이라 화면 읽기에는 설명).
  // 번역층이 칸 자신의 title을 자리 글과 같은 열쇠로 옮긴다(ATTR_SELF)
  input.title = input.placeholder;
  const count = h('span', { class: 'mono-dim find-count', 'aria-live': 'polite' });
  const mk = (ic: 'up' | 'down', label: string, dir: number): HTMLButtonElement => {
    const b = h('button', { class: 'btn small icon-only', type: 'button', title: label, 'aria-label': label, html: icon(ic) });
    // 279차: 이전·다음 찾기는 걸음 버튼(walk — Enter 되풀이마다 한 걸음)
    b.classList.add('walk');
    b.addEventListener('click', () => findGo(p, dir));
    return b;
  };
  input.addEventListener('input', () => {
    p.findHits = null;
    clearTimeout(p.findTimer);
    // 칠 때마다 다시 찾지 않고 잠깐 멈추면 센다(큰 파일)
    p.findTimer = window.setTimeout(() => p.findScan(), 250);
  });
  input.addEventListener('keydown', (ev) => {
    // 249차: 입력기 조합 중 Enter·Esc는 조합 몫 — 조합을 끝내는 Enter에 다음 찾기로 넘어가거나 Esc에 칸을 비워 쓴 글을 잃지 않게
    if (composing(ev)) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      findGo(p, ev.shiftKey ? -1 : 1);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      input.value = '';
      p.findHits = null;
      p.setFind(() => '');
      p.code?.refresh();
      p.code?.el.focus({ preventScroll: true });
    }
  });
  p.findInput = input;
  p.findCount = count;
  return h('div', { class: 'code-search', role: 'search' }, h('span', { class: 'find-icon', 'aria-hidden': 'true', html: icon('search') }), input, count, mk('up', '이전 찾기 (Shift+Enter)', -1), mk('down', '다음 찾기 (Enter)', 1));
}

/** 지금 글로 찾은 줄을 센다(":줄"이면 없음) */
export function findScan(p: NcPanel): Int32Array {
  // 288차: 멈추기 전 Enter(findGo)가 훑었으면 미룬 찾기(input 250 ms)가 같은 글로 다시 훑어(50만 줄 약 0.35초 더) 간 차례 셈 글 「1/N」을 「N개」로 덮었다 — 거둔다
  clearTimeout(p.findTimer);
  const d = p.doc;
  const q = findQuery(p.findInput.value);
  const out = d && q ? findLines(q, p.lineCount(d), d.nc?.source, (i) => p.lineText(d, i)) : [];
  p.findHits = Int32Array.from(out);
  p.setFind(() => (q && !/^:/.test(q) ? (out.length ? `${fmtInt(out.length)}개` : '없음') : ''));
  p.code?.refresh();
  return p.findHits;
}

/** 다음(1)·이전(-1) 찾은 줄로. ":120"이면 120번 줄로 */
export function findGo(p: NcPanel, dir: number): void {
  const d = p.doc;
  if (!d) return;
  const q = findQuery(p.findInput.value);
  const go = /^:\s*(\d+)$/.exec(q);
  if (go) {
    // 여러 파일 작업이면 고른 줄이 있는 파일(없으면 주 프로그램)의 줄 번호
    const j = jobLineOf(d.job, d.selLine >= 0 ? d.selLine : 0);
    const want = j ? jobLineToGlobal(d.job, j.index, +go[1]!) : +go[1]! - 1;
    const line = Math.max(0, Math.min(p.lineCount(d) - 1, want));
    p.selectFound(line);
    return;
  }
  const hits = p.findHits ?? p.findScan();
  if (!hits.length) return;
  const cur = d.selLine;
  let k = -1;
  if (dir > 0) {
    k = hits.findIndex((l) => l > cur);
    if (k < 0) k = 0;
  } else {
    for (let j = hits.length - 1; j >= 0; j--)
      if (hits[j]! < cur) {
        k = j;
        break;
      }
    if (k < 0) k = hits.length - 1;
  }
  p.setFind(() => `${fmtInt(k + 1)}/${fmtInt(hits.length)}`);
  p.selectFound(hits[k]!);
}
