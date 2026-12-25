/**
 * 오른쪽 패널(폭 760px 미만이면 아래 시트): 열린 NC 문서의 코드·공구·정보.
 *
 * 탭: G-code·Heidenhain = 코드·공구·정보(+재생 막대), 판재 가공(MPR·PGI·XML) = 가공·변수·코드·정보.
 * 아래 띠에는 고른 줄·객체와 측정 결과를 보인다. 코드 보기는 가상 목록(보이는 줄만 DOM, src/view/vlist.ts).
 * 2dcad-viewer 커밋 d7c584a의 src/app/view3d/panel.ts를 이 앱(문서 하나, 리본 없음)에 맞게 옮겼다.
 * 210차: 첫 화면 JS(시작 화면은 패널 틀만 만든다)에는 틀·탭 줄·재생 막대·코드 탭·아래 띠만 두고, 공구·가공·변수·정보 탭 몸통은
 * 문서를 열 때 받는 정보 탭 조각(panel-info.ts renderTab)이 그린다.
 */
import { asciiHas, sourceLine } from '../text';
import { PLAY_SPEEDS, formatDuration, type PlaySpeed } from '../view/playback';
// 575차: 코드 목록은 문서가 있을 때만 만들어 판단 띠 조각(doc-late.ts가 다시 내보냄)에서 docLate()로 — 첫 화면 JS에서 vlist.ts를 뺌(모바일 성능 예산 jsBytes)
import type { SimBox } from '../sim/setup';
import type { VirtualList } from '../view/vlist';
import { jobLineOf, jobLineToGlobal, lineLabel, lineNumberText, panelTabs, unitLabel, type NcDoc } from './doc';
// 258차: 이동 상태(moveState)·아래 띠 줄 짓기(footLines — renderFoot 몸통)는 문서를 연 뒤에만 쓰여 판단 띠 조각(doc-late.ts)으로 옮겼다 — docLate()로 부른다
import { docLate, onceImport } from './core';
import { h, loadFailed, putLive, steady, winSize } from './dom';
import { mix } from './filetext';
import { mixNodes } from './i18n';
import { fmtInt } from './format';
import { icon } from './icons';
import { composing, tabMove } from './keys';
import type { CameraState, SceneIssue, Viewer3d } from 'opencad-viewer3d';
import type { NcOpenOptions } from './protocol';
import type { NcSettings } from './settings';

/**
 * 코드 탭 밖 탭 몸통(panel-info.ts — 공구·가공·변수·정보 탭, 정보 탭의 해석 설정·보기 선택·공구 경로·기계 설정). 문서를 열 때 받는다
 * (54차 — 정보 탭의 공구 경로 부분을 첫 화면 JS에서 뺐다, 210차 — 탭 몸통 모두를 옮겼다)
 */
let info: typeof import('./panel-info') | null = null;
export const loadPanelInfo = onceImport(() => import('./panel-info').then((m) => (info = m)));

/** 이보다 좁으면 패널을 아래 시트로 */
export const NARROW_WIDTH = 760;

const WIDTH_KEY = 'opencad-nc.panel.width';
const SHEET_KEY = 'opencad-nc.panel.sheet';

/** 시트 높이 비율을 쓸 만한 범위로 */
export function sheetFraction(f: number): number {
  return Math.max(0.22, Math.min(0.85, Number.isFinite(f) ? f : 0.45));
}

/** 172차: 손잡이를 끌지 않고 누르면 갈 크기 — 지금보다 뚜렷이(5%) 큰 첫 크기, 가장 크면 첫(가장 작은) 크기로 */
const nextSize = (now: number, sizes: number[]): number => sizes.find((s) => s > now * 1.05) ?? sizes[0]!;

/** 패널이 부르는 앱 기능 */
export interface PanelHost {
  readonly speed: PlaySpeed;
  readonly isPlaying: boolean;
  readonly measuring: boolean;
  /** 손가락이 주인 기기인지(안내에서 키 설명을 빼고 길게 누르기를 알린다) */
  readonly touch: boolean;
  /** 휴대폰 화면인지(app.ts PHONE_QUERY) */
  readonly phone: boolean;
  playbackInfo(): { move: number; frac: number; line: number; sec: number; total: number } | null;
  seek(sec: number | null): void;
  togglePlay(): void;
  stopPlay(): void;
  setSpeed(s: PlaySpeed): void;
  /** 한 이동씩 앞·뒤로 */
  stepMove(delta: number): void;
  /** 고른 줄까지 그리기 */
  drawToLine(line?: number): void;
  selectLine(line: number, moves?: number[], reveal?: boolean): void;
  selectMprOp(i: number, reveal?: boolean): void;
  setHighlight(ids: string[]): void;
  /** 주어진 항목에 맞춰 보기 */
  fitItems(ids: string[]): void;
  setGroupVisible(g: string, on: boolean): void;
  groups(): { name: string; visible: boolean; count: number }[];
  reparse(opts: NcOpenOptions): void | Promise<void>;
  togglePanel(on?: boolean): void;
  /** 578차: 파일을 새 문서로 연다(여러 짝 견주기 — 다른 짝을 눌러 열 때. 580차: 부프로그램까지 여럿) */
  openFiles?(files: File[]): Promise<boolean>;
  /** 파일 고르기(add = 열린 작업에 더하기) */
  chooseFile(add?: boolean): void;
  /** 기계·읽기 설정(앱 전체, 기억된다) */
  readonly settings: NcSettings;
  /** 252차: all = 통째로 기억(「기본값으로」 — 아니면 바꾼 칸만) */
  setSettings(s: NcSettings, all?: boolean): void;
  /** "깎기" 탭(소재 깎기 시뮬레이션 — 앱이 나눠 받은 모듈로 그린다). 221차: was는 같은 탭을 다시 그릴 때 그리기 전 몸통의 오류 글 열쇠(220차 failWas) */
  renderSimTab(body: HTMLElement, d: NcDoc, was?: string): void;
  /** 깎은 모양 견주기(shape-ui.ts)가 따르는 깎기 탭의 값 — 590차: 그 면에 정한 소재, 591차: 고른 면을 알아보는 글(고르지 않았으면 null) */
  /** 607차: 깎기 탭의 조각을 받아 — 작업 시트에 싣는 깎는 양(sim.ts printedLoad) */
  simLoader?(): Promise<{ printedLoad(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<HTMLElement[] | null> }>;
  simPick?(): { readonly want: string | null; ownStock(face: string): SimBox | null } | null;
  /** 3D 보기 코어가 지금 장면 입력에서 빼거나 고친 것(55차 — 코어 0.50.0, 정보 탭 "3D 보기 경고") */
  sceneIssues?(): readonly SceneIssue[];
  /** 유입 ④-1: 주소로 연 문서(NcDoc.source)를 이 앱으로 여는 공유 링크를 클립보드에(정보 탭 「링크 복사」) */
  copyLink?(): void;
  /** 유입 ④-2: 연 원본 파일(NcDoc.original)을 품은 공유용 HTML 한 파일을 내려받는다(정보 탭 「공유용 HTML로 저장」) */
  saveShareHtml?(): void;
  /** 575차: 견주기 탭(compare-ui.ts)이 3D 보기를 쓴다 — 장면을 다시 올리기는 문서 장면·깎기·덧그림을 함께(app.ts applyDoc) */
  readonly viewer?: Viewer3d | null;
  applyDoc?(d: NcDoc, cam: CameraState | null): void;
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, v: string): void {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* 저장소를 못 쓰는 환경 */
  }
}

/**
 * 518차: 코드 찾기가 견주는 글 — 보이지 않는 글자(Unicode Default_Ignorable_Code_Point — U+200B·U+00AD·U+2060·U+FEFF·방향 글자 등)를 빼고 조합(NFC)을 맞춘다.
 * 복사해 붙인 주석에 그런 글자가 끼거나 macOS에서 온 풀어쓴 한글(NFD)이면 보이는 글로 찾아도 「없음」이었다(W3C Character Model: String Matching — SKP 501·STEP 506차와 같게).
 * 줄 글·고른 줄·저장은 원문 그대로다
 */
const seen = (s: string): string => s.normalize('NFC').replace(/\p{Default_Ignorable_Code_Point}/gu, '');

export class NcPanel {
  readonly el: HTMLElement;
  private readonly tabsEl: HTMLDivElement;
  private readonly play: HTMLDivElement;
  readonly body: HTMLDivElement;
  private readonly foot: HTMLDivElement;
  /** 지금 문서(210차: 정보 탭 조각의 탭 몸통이 누른 때 읽는다 — panel-info.ts InfoPanel) */
  doc: NcDoc | null = null;
  private code: VirtualList | null = null;
  private codeFor: object | null = null;
  private lastPlayLine = -2;
  /** 137차: 지금 몸통의 칸 → 열쇠(render가 그린 바로 뒤 적는다) */
  private keys = new Map<Element, string>();
  private playEls: { btn: HTMLButtonElement; range: HTMLInputElement; time: HTMLSpanElement; line: HTMLSpanElement; speed: HTMLSelectElement; state: HTMLDivElement; toHere: HTMLButtonElement } | null = null;

  constructor(
    readonly host: PanelHost,
    /** 패널을 담는 작업 영역(시트 높이 변수 --sheet-h를 둔다) */
    private readonly workspace: HTMLElement,
  ) {
    this.tabsEl = h('div', { class: 'panel-tabs', role: 'tablist', 'aria-label': '패널 탭' });
    // 150차: APG Tabs 수동 활성 — ←→(끝에서 둘레를 돎)·Home·End는 초점만 옮기고 고르기는 Enter·Space(버튼 누름), Tab 차례는 고른 탭 하나(render의 tabindex).
    // 옮기면 바로 고르지 않는 까닭: 깎기 탭은 처음 열 때 깎기 조각을 받고 원문 전체를 훑는다 — 처음 탭에서 ← 한 번이 둘레를 돌아 깎기다
    this.tabsEl.addEventListener('keydown', (e) => {
      const tabs = [...this.tabsEl.children] as HTMLElement[];
      const j = tabMove(e, tabs.indexOf(e.target as HTMLElement), tabs.length);
      if (j < 0) return;
      e.preventDefault();
      tabs[j]!.focus();
    });
    const close = h('button', { class: 'icon-btn', type: 'button', title: '패널 닫기', 'aria-label': '패널 닫기', html: icon('close') });
    close.addEventListener('click', () => this.host.togglePanel(false));
    this.play = h('div', { class: 'play', hidden: true });
    // 141차: 몸통 하나를 모든 탭 버튼이 aria-controls로 가리키고, 몸통 이름은 render가 지금 탭 버튼으로(aria-labelledby — APG Tabs). 패널은 앱에 하나라 id도 하나
    this.body = h('div', { class: 'panel-body', role: 'tabpanel', id: 'panel-body' });
    this.foot = h('div', { class: 'panel-foot', hidden: true, 'aria-live': 'polite' });
    // 223차(WCAG 2.1.1): 초점을 받는 분리자(이름은 풍선 글 — 키·값은 bindResize)
    const grip = h('div', { class: 'panel-grip', role: 'separator', tabindex: 0, title: '끌거나 눌러 크기 바꾸기' });
    // 512차(APG Landmark Regions 「complementary landmarks should be top level」·axe best-practice — main 안 aside): 패널은 열린 문서의 내용(본문과 떼면 뜻이 없음)이라
    // complementary가 아니라 이름 있는 region. 요소·class·이름·DOM 자리(main 안)는 그대로
    this.el = h('aside', { class: 'panel', role: 'region', hidden: true, 'aria-label': '문서 패널' }, grip, h('div', { class: 'panel-head' }, this.tabsEl, close), this.play, this.body, this.foot);
    workspace.append(this.el);
    const w = Number(safeGet(WIDTH_KEY));
    if (w >= 260 && w <= 900) this.el.style.setProperty('--panel-w', `${w}px`);
    const s = Number(safeGet(SHEET_KEY));
    if (s > 0) workspace.style.setProperty('--sheet-h', `${Math.round(sheetFraction(s) * 100)}%`);
    this.bindResize(grip);
  }

  /**
   * 넓으면 폭, 좁으면(아래 시트) 높이를 끌어서 바꾼다. 172차(WCAG 2.5.7 끄는 동작의 한 점 대안): 끌지 않고 떼면 다음 정해진 크기로 —
   * 작게(끌기 최소)·보통(CSS 기본 380px·46%)·크게(끌기 최대)를 돈다. 끌기 판정은 코어 문턱과 같다(마우스·펜 4px, 손가락 10px).
   * 지금 크기는 둔 변수를 먼저 읽는다(넓은 화면 패널은 CSS 최대 60%라 그린 폭이 변수보다 작을 수 있다)
   * 223차(WCAG 2.1.1·4.1.2): 손잡이는 초점을 받는 분리자(APG Window Splitter) — 넓은 화면 ←(넓게)·→ 20px, 시트 ↑(높게)·↓ 5%, Enter는 누르기와 같은 다음 크기.
   * 값(aria-valuenow — 기본 범위 0~100)은 패널이 작업 영역의 몇 %인가(넓은 화면 폭·시트 높이), 방향은 그때 화면 폭으로(바꿀 때·초점을 받을 때·224차: 작업 영역 크기가 바뀔 때 — sync).
   * 창 키(app.ts onKey)는 분리자의 화살표에서 돌아선다(재생할 수 있는 문서의 ←→ 한 이동 걷기보다 먼저). Home·End(가장 작게·크게)는 첫 화면 크기 허용 안에 들지 않아 두지 않았다
   */
  private bindResize(grip: HTMLElement): void {
    const area = (): DOMRect => this.workspace.getBoundingClientRect();
    const fitW = (w: number, a = area()): number => Math.max(260, Math.min(900, a.width - 200, w));
    /** 지금 크기(시트는 높이 비율): 둔 변수, 없으면 그린 크기, 그리기 전이면 CSS 기본 */
    const now = (sheet: boolean): number => {
      const r = this.el.getBoundingClientRect();
      return sheet
        ? parseFloat(this.workspace.style.getPropertyValue('--sheet-h')) / 100 || (r.height ? sheetFraction(r.height / Math.max(1, area().height)) : 0.46)
        : parseFloat(this.el.style.getPropertyValue('--panel-w')) || r.width || 380;
    };
    const put = (sheet: boolean, v: number): number => {
      if (sheet) this.workspace.style.setProperty('--sheet-h', `${Math.round(v * 100)}%`);
      else this.el.style.setProperty('--panel-w', `${Math.round(v)}px`);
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
      const r = this.el.getBoundingClientRect();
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
    if (ro) for (const e of [this.workspace, this.el]) ro.observe(e);
    sync();
  }

  // ───────────────────────── 바깥에서 부르는 것 ─────────────────────────

  get tab(): string {
    return this.doc?.panelTab ?? '';
  }

  /** 문서를 보인다(새 문서·다시 읽기) */
  show(d: NcDoc | null): void {
    // 246차: 새 문서·다시 읽은 결과면 앞 해석 결과를 쥔 칸(코드 목록·찾기·경고 줄 열쇠, 찾은 줄, 찾은 줄을 잡은 찾기 셈 글 함수)을 놓는다. 전에는 코드 탭을 그릴 때만 바뀌어
    // 코드 탭을 그리지 않는 새 문서(판재 파일은 가공 탭이 처음)·다른 탭에서 다시 읽기면 옛 결과(이동 배열·글 줄)를 쥐었다. 코드 탭을 그리면 새 문서와 같은 길(줄 수·맨 위·다시 찾기)
    if (this.codeFor !== (d?.nc ?? d?.mpr ?? null)) {
      this.codeFor = this.findFor = this.findHits = this.warnLinesFor = this.warnLines = null;
      this.findText = () => '';
    }
    this.doc = d;
    this.lastPlayLine = -2;
    if (!d) {
      this.el.hidden = true;
      this.codeFor = null;
      return;
    }
    if (!panelTabs(d).some(([k]) => k === d.panelTab)) d.panelTab = panelTabs(d)[0]![0];
    this.buildPlay();
    this.render();
  }

  setOpen(on: boolean): void {
    this.el.hidden = !on || !this.doc;
    if (!this.el.hidden && this.doc?.panelTab === 'code')
      requestAnimationFrame(() => {
        const row = this.focusRow();
        if (row >= 0) this.code?.reveal(row);
        else this.code?.refresh();
      });
  }

  /** 코드 보기에서 보여야 할 줄: 고른 줄, 없으면 재생 중인 줄(-1 = 없음) */
  private focusRow(): number {
    const d = this.doc;
    if (!d) return -1;
    if (d.selLine >= 0) return d.selLine;
    return this.host.playbackInfo()?.line ?? -1;
  }

  /** 3D에서 고른 것이 바뀌었을 때 */
  onPick(reveal = false): void {
    const d = this.doc;
    if (!d) return;
    const t = d.panelTab;
    if (t === 'ops' || t === 'tools') this.render();
    else if (t === 'code') {
      this.code?.refresh();
      if (reveal && d.selLine >= 0) this.code?.reveal(d.selLine, true);
    }
    if (reveal && t === 'ops') this.body.querySelector('tr.current')?.scrollIntoView({ block: 'nearest' });
    this.renderFoot();
  }

  onSelectLine(reveal: boolean): void {
    const d = this.doc;
    if (!d) return;
    if (d.panelTab === 'code') {
      this.code?.refresh();
      if (reveal && d.selLine >= 0) this.code?.reveal(d.selLine, true);
    } else if (d.panelTab === 'ops' || d.panelTab === 'tools') this.render();
    this.renderFoot();
    this.syncToHere();
  }

  /**
   * 「여기까지 그리기」는 고른 줄이 있을 때만. 209차(WCAG 2.4.3): 초점이 그 버튼에 있는 채 막히면(Esc로 고른 것을 지움 등) HTML focus fixup이 초점을 문서로 보냈다 —
   * 같은 줄의 앞 칸(「전체」 — 늘 됨, 121차 깎기 탭 막힘 꼴)으로. 초점이 밖이면 그대로
   */
  private syncToHere(): void {
    const b = this.playEls?.toHere;
    if (!b) return;
    const had = document.activeElement === b;
    b.disabled = !this.doc || this.doc.selLine < 0;
    if (had && b.disabled) (b.previousElementSibling as HTMLElement | null)?.focus();
  }

  onMeasure(): void {
    this.renderFoot();
  }

  /** 266차: 입력 방식이 바뀌면(앱의 손가락 질의 change — 키보드를 떼거나 마우스를 잇는 2-in-1) 코드 줄 높이도 ensureCode처럼(처음 만든 때 값으로 남았다) */
  onPointer(): void {
    this.code?.setRowHeight(this.host.touch ? 24 : 18);
  }

  /** 정보 탭의 묶음 목록 등 다시 그리기 */
  refresh(): void {
    if (this.doc && this.doc.panelTab !== 'code') this.render();
  }

  onPlayback(): void {
    const p = this.playEls;
    const info = this.host.playbackInfo();
    if (!p || !info) return;
    const playing = this.host.isPlaying;
    p.btn.innerHTML = `${icon(playing ? 'pause' : 'play')}<span>${playing ? '멈춤' : '재생'}</span>`;
    // 497차(APG 토글 단추): 보이는 글(재생 ↔ 멈춤)이 이름이라 aria-pressed는 두지 않음 — 켬 모양은 class on(.btn.small.on)
    p.btn.classList.toggle('on', playing);
    p.range.value = String(info.total > 0 ? Math.round((info.sec / info.total) * 1000) : 1000);
    p.range.setAttribute('aria-valuetext', `${formatDuration(info.sec)} / ${formatDuration(info.total)}`);
    p.time.textContent = `${formatDuration(info.sec)} / ${formatDuration(info.total)}`;
    // 줄(작업 파일 이름)·상태(이름 붙은 공구)에 파일 글이 섞인다 — 지금 언어로 옮겨 담는다(data-i18n-skip)
    p.line.replaceChildren(...mixNodes(info.line >= 0 && this.doc ? lineLabel(this.doc, info.line) : ['전체 경로']));
    const nc = this.doc?.nc;
    const st = nc && info.move >= 0 ? docLate().moveState(nc, info.move, unitLabel(this.doc!.scene.units), info.frac) : null;
    p.state.hidden = !st;
    if (st) p.state.replaceChildren(...mixNodes(mix`${st.motion} · ${st.modal}\n${st.pos}`));
    // 316차(WCAG 3.1.4): 약어 풀이 풍선 글·설명(칸 글처럼 지금 언어로 — 번역층이 건너뛰는 칸)
    p.state.title = st ? st.legend : '';
    p.speed.value = String(this.host.speed);
    this.syncToHere();
    if (info.line !== this.lastPlayLine) {
      this.lastPlayLine = info.line;
      if (this.doc?.panelTab === 'code' && this.code) {
        this.code.refresh();
        if (info.line >= 0) this.code.reveal(info.line);
      }
    }
  }

  // ───────────────────────── 틀 ─────────────────────────

  /** 탭 줄·몸통을 다시 그린다(정보 탭 조각의 탭 몸통도 부른다 — 탭 바꿈·눈 버튼 등) */
  render(): void {
    const d = this.doc;
    if (!d) return;
    // 탭 버튼 줄을 새로 만든다 — 초점이 탭 버튼에 있었으면(키보드로 누름 등) 새 줄의 같은 탭 버튼으로(떼어진 버튼에서 문서로 빠지지 않게)
    const focused = this.tabsEl.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.tab : undefined;
    this.tabsEl.textContent = '';
    let name = '';
    for (const [k, label] of panelTabs(d)) {
      const on = k === d.panelTab;
      if (on) name = label;
      const b = h('button', { class: `panel-tab${on ? ' active' : ''}`, type: 'button', role: 'tab', id: `panel-tab-${k}`, 'aria-controls': 'panel-body', 'aria-selected': on ? 'true' : 'false', tabindex: on ? '0' : '-1', 'data-tab': k }, label);
      b.addEventListener('click', () => {
        if (d.panelTab === k) return;
        d.panelTab = k;
        this.render();
      });
      this.tabsEl.append(b);
      if (k === focused) b.focus({ preventScroll: true });
    }
    // 137차: 몸통도 같은 꼴 — 초점이 몸통 칸에 있었으면 그 칸의 열쇠(지난번 그린 바로 뒤 적어 둔 것)
    // 521차: 그린 뒤에 더해진 칸(doc-late.ts moreList 「… n개 더 보기」)은 keys에 없어 제 data-key로
    const had = document.activeElement as HTMLElement;
    const key = this.keys.get(had) ?? `${had?.tagName}|${had?.dataset.key}`;
    const inBody = this.body.contains(document.activeElement);
    const scroll = this.body.scrollTop;
    const sameTab = this.body.dataset.tab === d.panelTab;
    this.body.dataset.tab = d.panelTab;
    // 141차: 몸통으로 들어가면 지금 탭 이름을 듣게(탭 글을 번역층이 옮기면 이름도 따라 옮겨짐)
    this.body.setAttribute('aria-labelledby', `panel-tab-${d.panelTab}`);
    this.body.classList.toggle('code', d.panelTab === 'code');
    if (d.panelTab === 'code') this.renderCode(d);
    else {
      // 220차: 같은 탭을 다시 그리면 그리기 전 몸통의 받기 실패 글 열쇠(dom.ts loadFailed — 같은 글이면 role 없이 그려 다시 읽히지 않게)
      this.failWas = sameTab ? this.body.querySelector<HTMLElement>('[data-fail]')?.dataset.fail : undefined;
      this.body.textContent = '';
      if (d.panelTab === 'sim') this.host.renderSimTab(this.body, d, this.failWas);
      // 210차: 공구·가공·변수·정보 탭 몸통은 문서를 열 때 받는 정보 탭 조각(panel-info.ts renderTab — 첫 화면 JS에서 뺐다). 받기 전이면 받은 뒤 다시 그린다(211차 waitTab)
      else if (info) info.renderTab(this, d);
      else this.waitTab(loadPanelInfo, name);
      if (sameTab) this.body.scrollTop = scroll;
    }
    // 137차: 몸통 칸마다 열쇠(태그 · data-key, 없으면 aria-label·감싼 label·글 — 121차 깎기 탭 꼴)를 그린 바로 뒤(화면 번역층이 옮기기 전 한국어 원문) 적고,
    // 초점이 있던 칸과 같은 열쇠의 첫 칸으로 옮긴다(정보 탭 설정을 바꿔 다시 읽거나 공구 탭 눈 버튼으로 새로 그려도 떼어진 칸에서 문서로 빠지지 않게)
    this.keys = new Map();
    for (const el of this.body.querySelectorAll<HTMLElement>('button, input, select')) {
      const k = `${el.tagName}|${el.dataset.key ?? el.getAttribute('aria-label') ?? el.closest('label')?.textContent ?? el.textContent}`;
      this.keys.set(el, k);
      if (k === key && !this.body.contains(document.activeElement)) el.focus({ preventScroll: true });
    }
    // 175차(WCAG 2.4.3): 코드 탭으로 가는 몸통 버튼(정보 탭 경고·작업 파일, 공구 탭 Z 최저)은 같은 열쇠 칸이 없고 코드 목록(열쇠 칸 밖)은 떼였다 다시 붙어
    // 초점이 문서로 빠졌다 — 초점이 몸통 안이었을 때만 같은 자리의 코드 목록으로(그 줄이 지금 줄, ↑↓로 줄을 옮김 — 찾기 칸 Esc와 같은 곳)
    // 211차: 다른 탭도 같은 열쇠 칸이 없으면(열 때 받는 조각을 받아 실패 글의 「다시 시도」가 사라짐 등) 지금 탭 버튼으로(207차 남는 칸)
    if (inBody && !this.body.contains(document.activeElement)) (d.panelTab === 'code' ? this.code?.el : this.tabsEl.querySelector<HTMLElement>('.active'))?.focus({ preventScroll: true });
    this.renderFoot();
    this.onPlayback();
  }

  /** 211차: 받는 중(true)·받지 못함(false)인 조각(그 받기 함수 — 정보 탭 조각 loadPanelInfo, 깎기 조각 app.ts simLoader) */
  private loads = new Map<() => Promise<unknown>, boolean>();
  /** 220차: 지금 그리는 몸통이 그리기 전에 보이던 받기 실패 글 열쇠(같은 탭일 때만 — render가 적고 waitTab이 loadFailed에 넘긴다) */
  private failWas: string | undefined;

  /**
   * 열 때 받는 조각이 그리는 탭 몸통(정보 탭 조각의 공구·가공·변수·정보 탭 — 210차, 깎기 조각의 깎기 탭 — app.ts renderSimTab)을 받기 전에 그렸다: 「불러오는 중…」을 두고
   * 받고(받는 중이면 그대로 — 받기는 한 번) 끝나면 다시 그린다(코드 탭이 아니면 — refresh). 문서는 app.ts ensureViewer가 정보 탭 조각을 기다린 뒤(3초 한도) 열려 보통은 이미 받았다.
   * 211차: 받지 못했으면(onceImport는 실패를 비워 다음 받기가 다시 받는다) 그 탭 이름으로 실패 글과 「다시 시도」 — 그리기마다 다시 받지 않는다. 전에는 정보 탭 조각은 빈 몸통,
   * 깎기 조각은 「불러오는 중…」 그대로에 console.error만 남았다. 다시 시도는 실패 글을 둔 채 받고, 받으면 그린 몸통에서 초점은 지금 탭 버튼(render), 또 못 받으면 새 「다시 시도」(137차 열쇠)
   * 215차: 누른 다시 시도도 받지 못하면 그 버튼은 「새로 고침」(dom.ts loadFailed — 셈 열쇠는 이 받기 함수, 초점은 같은 자리 버튼)
   */
  waitTab(load: () => Promise<unknown>, name: string): void {
    if (this.loads.get(load) === false) return loadFailed(name, () => this.fetchTab(load), this.body, load, this.failWas);
    this.body.append(h('p', { class: 'hint' }, '불러오는 중…'));
    this.fetchTab(load);
  }

  private fetchTab(load: () => Promise<unknown>): void {
    if (this.loads.get(load)) return;
    this.loads.set(load, true);
    void load()
      .then(
        () => this.loads.delete(load),
        (e: unknown) => {
          console.error(e);
          this.loads.set(load, false);
        },
      )
      .then(() => this.refresh());
  }

  // ───────────────────────── 재생 막대 ─────────────────────────

  private buildPlay(): void {
    const d = this.doc;
    this.play.textContent = '';
    this.playEls = null;
    this.play.hidden = !d?.nc || !d.nc.moves.count;
    if (this.play.hidden) return;
    const mk = (ic: 'first' | 'play' | 'all', label: string, title: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { class: 'btn small', type: 'button', title, html: `${icon(ic)}<span>${label}</span>` });
      b.addEventListener('click', run);
      return b;
    };
    const first = mk('first', '처음', '처음으로', () => this.host.seek(0));
    const btn = mk('play', '재생', '재생 / 멈춤 (Space)', () => this.host.togglePlay());
    btn.classList.add('play-btn');
    const all = mk('all', '전체', '전체 경로 보기', () => {
      this.host.stopPlay();
      this.host.seek(null);
    });
    const speed = h('select', { class: 'select small', 'aria-label': '재생 속도', title: '재생 속도' });
    for (const s of PLAY_SPEEDS) speed.append(h('option', { value: String(s) }, `×${s}`));
    speed.addEventListener('change', () => this.host.setSpeed(Number(speed.value) as PlaySpeed));
    const range = h('input', { type: 'range', min: 0, max: 1000, step: 1, value: 1000, 'aria-label': '재생 위치' });
    range.addEventListener('input', () => {
      const info = this.host.playbackInfo();
      if (info) this.host.seek((Number(range.value) / 1000) * info.total);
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
    const back = iconBtn('stepBack', '이전 이동', '이전 이동 (←, Shift+← 10개)', () => this.host.stepMove(-1));
    const fwd = iconBtn('stepFwd', '다음 이동', '다음 이동 (→, Shift+→ 10개)', () => this.host.stepMove(1));
    const toHere = iconBtn('toHere', '여기까지 그리기', '고른 줄까지 그리기', () => this.host.drawToLine());
    // 재생 중인 이동의 상태(끝점·이송·주축·공구·모달 G)
    const state = h('div', { class: 'play-state', 'aria-live': 'off', 'data-i18n-skip': true });
    // 318차(WCAG 3.2.3 일관된 차례): 패널을 닫으면 같은 일을 하는 재생 띠(app.ts buildPlayStrip)와 같은 차례 — 속도 다음 「전체」(띠는 끝 ✕). 「여기까지 그리기」(이 칸에만)는 「전체」 뒤 그대로
    this.play.append(h('div', { class: 'play-row' }, first, back, btn, fwd, speed, all, toHere, h('span', { class: 'play-info' }, time, line)), range, state);
    this.playEls = { btn, range, time, line, speed, state, toHere };
  }

  // ───────────────────────── 코드 보기 ─────────────────────────

  private lineCount(d: NcDoc): number {
    if (d.nc) return d.nc.source.lineCount;
    if (d.mpr) return d.mpr.lines.length;
    return 0;
  }

  private lineText(d: NcDoc, i: number): string {
    if (d.nc) return sourceLine(d.nc.source, i);
    if (d.mpr) return d.mpr.lines[i] ?? '';
    return '';
  }

  /** 코드 목록은 하나를 만들어 문서가 바뀌면 줄 수만 바꿔 쓴다 */
  private ensureCode(): VirtualList {
    if (this.code) return this.code;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    const { VirtualList } = docLate();
    this.code = new VirtualList({
      rowHeight: coarse ? 24 : 18,
      className: 'code-list',
      render: (i, el) => {
        const doc = this.doc;
        if (!doc) return;
        const digits = String(Math.max(1, this.lineCount(doc))).length;
        const play = this.host.playbackInfo();
        const warn = this.warnAt(i);
        el.className = `vlist-row${i === doc.selLine ? ' sel' : ''}${play && play.line === i ? ' cur' : ''}${this.isHit(i) ? ' hit' : ''}${warn ? ' warn' : ''}`;
        // 173차(WCAG 4.1.2): 지금 줄(고른 줄, 없으면 재생 중인 줄 — focusRow, 한 무리에 하나)은 바탕으로만 보여 화면 읽기가 몰랐다 — 클래스와 같은 자리에서 aria-current로.
        // 줄은 목록 항목(338차 — vlist.ts listitem·전체 수·자리)이라 aria-selected는 뜻이 없다(listbox로 바꾸면 창 키 arrowOwner가 ↑↓ 줄 옮기기를 막음). 재생이 줄마다 옮겨도 aria-live는 두지 않는다
        el.setAttribute('aria-current', String(i === (doc.selLine >= 0 ? doc.selLine : (play?.line ?? -1))));
        const ln = lineNumberText(doc, i);
        const tx = this.lineText(doc, i).replace(/\t/g, '    ');
        // 269차: 그린 내용(자릿수·경고 풍선 글·줄 번호·줄 글)이 같으면 글 마디를 새로 만들지 않는다 — 줄 누름·재생 줄 바뀜·3D 고르기·찾기·굴림의 다시 채움마다
        // 마디를 갈아 고른 글(Selection)이 사라져 줄 안을 끌어 고르거나 두 번 눌러 고른 낱말을 복사하지 못했다(고르기 끝 click이 줄 고르기라 곧바로 다시 채움)
        const key = `${digits}\n${warn}\n${ln}\n${tx}`;
        const row = el as HTMLElement & { key?: string };
        if (row.key === key) return;
        row.key = key;
        el.textContent = '';
        // 263차: 줄 글(프로그램 — G-code·Heidenhain 낱말·주석)은 브라우저 쪽 번역이 옮기지 않게 translate="no"(앱 번역층은 .code-list로 건너뛴다). 줄 번호의 경고 풍선 글은 앱 글.
        // 312차(WCAG 1.1.1): 경고 줄 ▲(styles.css 가상 요소 글리프 — 색과 함께 눈으로만)는 화면 읽기에 「삼각형」이거나 무음이었다(풍선 글은 마우스 몫) — 줄 번호 앞에
        // 그림 역할·이름 「해석 경고」(있는 원문)의 빈 칸(크기 0 — 보이는 꼴 그대로). 이름은 번역층이 옮긴다(i18n.ts ATTR_INSIDE)
        el.append(h('span', { class: 'ln', style: `width:${digits + 1}ch`, ...(warn ? { title: warn } : {}) }, warn ? h('span', { class: 'wm', role: 'img', 'aria-label': '해석 경고' }) : null, ln), h('span', { class: 'tx', translate: 'no' }, tx));
      },
      onClick: (i) => this.clickLine(i),
      // 247차: 목록 높이가 바뀌어도(시트·휴대폰 돌림) 보이던 고른 줄·재생 줄은 보이게
      keep: () => this.focusRow(),
    });
    this.code.el.setAttribute('aria-label', '프로그램 코드');
    return this.code;
  }

  private renderCode(d: NcDoc): void {
    const c = this.ensureCode();
    const src: object | null = d.nc ?? d.mpr;
    if (this.codeFor !== src) {
      this.codeFor = src;
      c.setCount(this.lineCount(d));
      c.scrollTop = 0;
    }
    this.body.textContent = '';
    this.body.append(this.ensureFind(), c.el);
    if (this.findFor !== src) {
      // 새 문서: 찾은 줄은 다시 찾는다(찾는 글은 둔다)
      this.findFor = src;
      this.findHits = null;
      this.setFind(() => '');
    } else if (this.findText() !== this.findShown) this.setFind(this.findText);
    requestAnimationFrame(() => {
      if (this.doc !== d) return;
      const row = this.focusRow();
      if (row >= 0) c.reveal(row);
      else c.refresh();
    });
  }

  // ───────────────────────── 코드 찾기 ─────────────────────────

  private findBar: HTMLElement | null = null;
  private findInput!: HTMLInputElement;
  private findCount!: HTMLSpanElement;
  private findFor: object | null = null;
  /** 찾은 줄(오름차순). null = 아직 안 찾음 */
  private findHits: Int32Array | null = null;
  private findTimer = 0;
  /**
   * 221차: 찾기 칸 셈 글(찾은 수·간 차례 — 수는 화면 언어 꼴)을 짓는 함수와 그 글. 찾기 막대는 다시 그려도 그대로라 언어를 바꾸면 앞 언어 수 꼴이 남았다 —
   * 코드 탭을 다시 그릴 때(renderCode) 지은 글이 바뀌었으면만 다시 쓴다(같으면 두어 알림 영역이 다시 읽지 않게)
   */
  private findText = (): string => '';
  private findShown = '';
  private setFind(text: () => string): void {
    this.findText = text;
    // 279차: Ctrl/⌘+G·찾기 칸 Enter를 누르고 있으면 셈 글(알림 칸)이 걸음마다 바뀌었다 — 되풀이 동안은 1초에 한 번(dom.ts steady — 끝에 마지막 셈)
    const count = this.findCount;
    steady(count, () => (count.textContent = this.findShown = text()));
  }

  /** 코드 위 찾기 칸: 글(대소문자 무시)·N 번호·":줄 번호"(그 줄로 가기). Enter 다음, Shift+Enter 이전, Esc 닫기 */
  private ensureFind(): HTMLElement {
    if (this.findBar) return this.findBar;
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
      b.addEventListener('click', () => this.findGo(dir));
      return b;
    };
    input.addEventListener('input', () => {
      this.findHits = null;
      clearTimeout(this.findTimer);
      // 칠 때마다 다시 찾지 않고 잠깐 멈추면 센다(큰 파일)
      this.findTimer = window.setTimeout(() => this.findScan(), 250);
    });
    input.addEventListener('keydown', (ev) => {
      // 249차: 입력기 조합 중 Enter·Esc는 조합 몫 — 조합을 끝내는 Enter에 다음 찾기로 넘어가거나 Esc에 칸을 비워 쓴 글을 잃지 않게
      if (composing(ev)) return;
      if (ev.key === 'Enter') {
        ev.preventDefault();
        this.findGo(ev.shiftKey ? -1 : 1);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        input.value = '';
        this.findHits = null;
        this.setFind(() => '');
        this.code?.refresh();
        this.code?.el.focus({ preventScroll: true });
      }
    });
    this.findInput = input;
    this.findCount = count;
    this.findBar = h('div', { class: 'code-search', role: 'search' }, h('span', { class: 'find-icon', 'aria-hidden': 'true', html: icon('search') }), input, count, mk('up', '이전 찾기 (Shift+Enter)', -1), mk('down', '다음 찾기 (Enter)', 1));
    return this.findBar;
  }

  /** 찾기 칸에 초점(next면 다음으로) */
  focusFind(next = false): void {
    const d = this.doc;
    if (!d) return;
    if (d.panelTab !== 'code') {
      d.panelTab = 'code';
      this.render();
    }
    this.ensureFind();
    this.findInput.focus();
    this.findInput.select();
    if (next && this.findInput.value) this.findGo(1);
  }

  private isHit(i: number): boolean {
    const a = this.findHits;
    if (!a || !a.length) return false;
    let lo = 0;
    let hi = a.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (a[mid]! === i) return true;
      if (a[mid]! < i) lo = mid + 1;
      else hi = mid - 1;
    }
    return false;
  }

  /**
   * 찾기 칸 글. 249차: NFKC로 「:줄 번호」·N 번호 꼴이면 그 글 — 일본어 입력기 전각 모드의 ：１２０·Ｎ１００·전각 공백(전에는 \d·:에 맞지 않아 글 찾기로 가 「없음」).
   * 글 찾기는 친 글자로(주석의 한글 호환 자모 등을 NFKC가 바꾸지 않게 — 518차: 보이지 않는 글자만 빼고 조합만 맞춤, seen)
   */
  private findQ(): string {
    const q = seen(this.findInput.value).trim();
    const n = q.normalize('NFKC');
    return /^(:\s*|N0*)\d+$/i.test(n) ? n : q;
  }

  /** 지금 글로 찾은 줄을 센다(":줄"이면 없음) */
  private findScan(): Int32Array {
    // 288차: 멈추기 전 Enter(findGo)가 훑었으면 미룬 찾기(input 250 ms)가 같은 글로 다시 훑어(50만 줄 약 0.35초 더) 간 차례 셈 글 「1/N」을 「N개」로 덮었다 — 거둔다
    clearTimeout(this.findTimer);
    const d = this.doc;
    const q = this.findQ();
    const out: number[] = [];
    if (d && q && !/^:\s*\d+$/.test(q)) {
      const n = this.lineCount(d);
      const nm = /^N0*(\d+)$/i.exec(q);
      const re = nm ? new RegExp(`^\\s*(?:/\\d?\\s*)?N0*${nm[1]}(?!\\d)`, 'i') : null;
      const needle = q.toUpperCase();
      // 288차(큰 파일 — 줄마다 글로 풀어 50만 줄 약 0.36초 메인을 막았다): G-code·Heidenhain의 ASCII 줄은 바이트로 본다(text.ts asciiHas — 같은 답, 비ASCII 줄만 글로).
      // N 번호는 그 번호 숫자가 없는 ASCII 줄만 건너뛰고 나머지는 정규식 그대로
      const src = d.nc && /^[ -~]+$/.test(needle) ? d.nc.source : null;
      // 338차(2026-11-02 사용자 「자르지 말 것」): 찾은 줄을 200,000에서 멈춰 셈 글이 「200,000개」(틀린 수)이고 Enter·Ctrl/⌘+G가 그 뒤 찾은 줄로 가지 못했다 — 끝까지 센다
      for (let i = 0; i < n; i++) {
        const a = src && asciiHas(src, i, nm ? nm[1]! : needle);
        if (a === false) continue;
        if (a && !re) out.push(i);
        else {
          const t = seen(this.lineText(d, i));
          if (re ? re.test(t) : t.toUpperCase().includes(needle)) out.push(i);
        }
      }
    }
    this.findHits = Int32Array.from(out);
    this.setFind(() => (q && !/^:/.test(q) ? (out.length ? `${fmtInt(out.length)}개` : '없음') : ''));
    this.code?.refresh();
    return this.findHits;
  }

  /** 다음(1)·이전(-1) 찾은 줄로. ":120"이면 120번 줄로 */
  private findGo(dir: number): void {
    const d = this.doc;
    if (!d) return;
    const q = this.findQ();
    const go = /^:\s*(\d+)$/.exec(q);
    if (go) {
      // 여러 파일 작업이면 고른 줄이 있는 파일(없으면 주 프로그램)의 줄 번호
      const j = jobLineOf(d.job, d.selLine >= 0 ? d.selLine : 0);
      const want = j ? jobLineToGlobal(d.job, j.index, +go[1]!) : +go[1]! - 1;
      const line = Math.max(0, Math.min(this.lineCount(d) - 1, want));
      this.selectFound(line);
      return;
    }
    const hits = this.findHits ?? this.findScan();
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
    this.setFind(() => `${fmtInt(k + 1)}/${fmtInt(hits.length)}`);
    this.selectFound(hits[k]!);
  }

  private selectFound(line: number): void {
    // 520차: 판재 문서의 그 줄 가공 고르기는 app.ts selectLine이 한다(누름·찾기·↑↓·경고가 같은 길)
    this.host.selectLine(line, undefined, true);
    this.code?.reveal(line, true);
  }

  private clickLine(i: number): void {
    const d = this.doc;
    if (d) this.host.selectLine(d.nc && d.selLine === i ? -1 : i);
  }

  // 210차: 공구·가공·변수·정보 탭 몸통(renderTools·minZCell·renderOps·renderVars·groupList·renderInfo·jobGroup·optToggle)은 panel-info.ts로 옮겼다(문서를 열 때 받는 조각)

  /** 누른 경고가 다음에 갈 자리(경고 목록 출처 → 경고 글 → 그 경고가 난 줄 차례). 465차: 출처(문서의 nc·mpr 해석 결과)마다 따로 — 전에는 맵 하나를 새 문서에서도
   *  비우지 않아 새 문서에서 같은 글 경고를 처음 누르면 첫 줄이 아니라 앞 문서에서 이어진 차례의 줄로 갔다. 다시 해석도 새 출처라 처음부터(경고 줄 목록이 바뀔 수 있음).
   *  옛 출처를 쥐지 않게 WeakMap(246차 꼴 — 새 문서에서 경고를 누르지 않아도 옛 해석 결과가 풀린다) */
  private warnNext = new WeakMap<object, Map<string, number>>();

  /** 경고의 줄로(다시 누르면 같은 경고가 난 다음 줄로) — 코드 탭을 연다(정보 탭 조각의 경고 목록이 부른다) */
  gotoWarning(it: { text: string; line: number; lines: number[] }): void {
    const d = this.doc;
    if (!d) return;
    const list = it.lines.length ? it.lines : [it.line];
    // 출처가 없으면(해석 결과 없음) 차례를 쥐지 않고 첫 줄로
    const src = d.nc ?? d.mpr;
    let m = src ? this.warnNext.get(src) : undefined;
    if (src && !m) this.warnNext.set(src, (m = new Map<string, number>()));
    const k = (m?.get(it.text) ?? 0) % list.length;
    m?.set(it.text, k + 1);
    d.panelTab = 'code';
    this.render();
    this.host.selectLine(list[k]!, undefined, true);
  }

  /** 줄 → 그 줄의 경고 글(코드 줄 앞 표시) */
  private warnLines: Map<number, string> | null = null;
  private warnLinesFor: object | null = null;
  private warnAt(i: number): string | undefined {
    const src = this.doc?.nc ?? this.doc?.mpr;
    if (!src?.warnItems) return undefined;
    if (this.warnLinesFor !== src) {
      this.warnLinesFor = src;
      const m = new Map<number, string>();
      for (const it of src.warnItems) for (const l of it.lines.length ? it.lines : it.line >= 0 ? [it.line] : []) m.set(l, m.has(l) ? `${m.get(l)}\n${it.text}` : it.text);
      this.warnLines = m;
    }
    return this.warnLines?.get(i);
  }

  // ───────────────────────── 아래 띠: 고른 것·측정 ─────────────────────────

  /**
   * 231차(WCAG 4.1.3): 아래 띠는 알림 칸 — 고르기·측정·탭 다시 그리기(깎기 계산 사건마다 refreshPanel → render)에 그대로인 고른 줄·결과까지 통째로 새 마디로 넣어
   * 거듭 읽힐 수 있었다. 바뀐 줄부터만 바꾼다(dom.ts putLive)
   */
  private renderFoot(): void {
    const d = this.doc;
    const f = this.foot;
    if (!d) {
      putLive(f);
      f.hidden = true;
      return;
    }
    // 258차: 줄 짓기(고른 줄·이동 상태·고른 것·측정)는 문서를 연 뒤에만 쓰여 판단 띠 조각(doc-late.ts footLines — 이 몸통을 그대로 옮김)에 — 문서가 있으면 늘 받아 있다
    const lines = docLate().footLines(d, this.host.measuring, this.host.touch, this.host.phone);
    f.hidden = !lines.length;
    putLive(f, ...lines);
  }
}
