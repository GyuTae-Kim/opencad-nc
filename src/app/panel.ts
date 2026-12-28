/**
 * 오른쪽 패널(폭 760px 미만이면 아래 시트): 열린 NC 문서의 코드·공구·정보.
 *
 * 탭: G-code·Heidenhain = 코드·공구·정보(+재생 막대), 판재 가공(MPR·PGI·XML) = 가공·변수·코드·정보.
 * 아래 띠에는 고른 줄·객체와 측정 결과를 보인다. 코드 보기는 가상 목록(보이는 줄만 DOM, src/view/vlist.ts).
 * 2dcad-viewer 커밋 d7c584a의 src/app/view3d/panel.ts를 이 앱(문서 하나, 리본 없음)에 맞게 옮겼다.
 * 210차: 첫 화면 JS(시작 화면은 패널 틀만 만든다)에는 틀·탭 줄·재생 막대·코드 탭·아래 띠만 두고, 공구·가공·변수·정보 탭 몸통은
 * 문서를 열 때 받는 정보 탭 조각(panel-info.ts renderTab)이 그린다.
 */
import { sourceLine } from '../text';
import { formatDuration, type PlaySpeed } from '../view/playback';
// 575차: 코드 목록은 문서가 있을 때만 만들어 판단 띠 조각(doc-late.ts가 다시 내보냄)에서 docLate()로 — 첫 화면 JS에서 vlist.ts를 뺌(모바일 성능 예산 jsBytes)
import type { SimBox } from '../sim/setup';
import type { VirtualList } from '../view/vlist';
import { lineLabel, panelTabs, unitLabel, type NcDoc } from './doc';
// 258차: 이동 상태(moveState)·아래 띠 줄 짓기(footLines — renderFoot 몸통)는 문서를 연 뒤에만 쓰여 판단 띠 조각(doc-late.ts)으로 옮겼다 — docLate()로 부른다
import { docLate, onceImport } from './core';
import { h, loadFailed, putLive, steady } from './dom';
import { mix } from './filetext';
import { mixNodes } from './i18n';
import { icon } from './icons';
import { tabMove } from './keys';
import type { CameraState, SceneIssue, Viewer3d } from 'opencad-viewer3d';
import type { NcOpenOptions } from './protocol';
import type { NcSettings } from './settings';
import type { KitCut } from './sim';

/**
 * 코드 탭 밖 탭 몸통(panel-info.ts — 공구·가공·변수·정보 탭, 정보 탭의 해석 설정·보기 선택·공구 경로·기계 설정). 문서를 열 때 받는다
 * (54차 — 정보 탭의 공구 경로 부분을 첫 화면 JS에서 뺐다, 210차 — 탭 몸통 모두를 옮겼다)
 */
let info: typeof import('./panel-info') | null = null;
export const loadPanelInfo = onceImport(() => import('./panel-info').then((m) => (info = m)));

/** 이보다 좁으면 패널을 아래 시트로 */
export const NARROW_WIDTH = 760;

export const WIDTH_KEY = 'opencad-nc.panel.width';
export const SHEET_KEY = 'opencad-nc.panel.sheet';

/** 시트 높이 비율을 쓸 만한 범위로 */
export function sheetFraction(f: number): number {
  return Math.max(0.22, Math.min(0.85, Number.isFinite(f) ? f : 0.45));
}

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
  /** 646차: 지은 글을 새 문서로 연다(가공 짓기) */
  openBuffer?(name: string, data: ArrayBuffer, opts?: NcOpenOptions): Promise<boolean>;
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
  simLoader?(): Promise<{ printedLoad(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<HTMLElement[] | null>; needs?(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<KitCut | string | null>; needsApart?(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<KitCut | string | null>; loadApart?(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<HTMLElement[] | null> }>;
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

/** 재생 막대의 칸들(panel-late.ts playBar) */
export interface PlayEls {
  btn: HTMLButtonElement;
  range: HTMLInputElement;
  time: HTMLSpanElement;
  line: HTMLSpanElement;
  speed: HTMLSelectElement;
  state: HTMLDivElement;
  toHere: HTMLButtonElement;
}

export class NcPanel {
  readonly el: HTMLElement;
  private readonly tabsEl: HTMLDivElement;
  private readonly play: HTMLDivElement;
  readonly body: HTMLDivElement;
  private readonly foot: HTMLDivElement;
  /** 지금 문서(210차: 정보 탭 조각의 탭 몸통이 누른 때 읽는다 — panel-info.ts InfoPanel) */
  doc: NcDoc | null = null;
  code: VirtualList | null = null;
  codeFor: object | null = null;
  lastPlayLine = -2;
  /** 137차: 지금 몸통의 칸 → 열쇠(render가 그린 바로 뒤 적는다) */
  private keys = new Map<Element, string>();
  private playEls: PlayEls | null = null;
  /** 크기 손잡이의 움직임을 걸었나(panel-late.ts bindGrip — 패널은 문서가 있어야 보인다) */
  private sized = false;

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
    if (!this.sized) {
      this.sized = true;
      docLate().bindGrip(this, this.workspace);
    }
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
    if (d.edit && d.edit.at >= 0) return d.edit.at;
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

  /** 짓기는 panel-late.ts playBar(627차 — 문서가 있어야 만든다) */
  buildPlay(): void {
    this.playEls = docLate().playBar(this, this.play);
  }

  // ───────────────────────── 코드 보기 ─────────────────────────

  lineCount(d: NcDoc): number {
    if (d.edit) return d.edit.count();
    if (d.nc) return d.nc.source.lineCount;
    if (d.mpr) return d.mpr.lines.length;
    return 0;
  }

  lineText(d: NcDoc, i: number): string {
    if (d.edit) return d.edit.text(i);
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
      render: (i, el) => docLate().codeRow(this, i, el),
      onClick: (i, ev) => this.clickLine(i, ev),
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
    this.body.append(this.ensureFind(), docLate().editBar(this, d, this.findBar!), c.el);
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
  findInput!: HTMLInputElement;
  findCount!: HTMLSpanElement;
  findFor: object | null = null;
  /** 찾은 줄(오름차순). null = 아직 안 찾음 */
  findHits: Int32Array | null = null;
  findTimer = 0;
  /**
   * 221차: 찾기 칸 셈 글(찾은 수·간 차례 — 수는 화면 언어 꼴)을 짓는 함수와 그 글. 찾기 막대는 다시 그려도 그대로라 언어를 바꾸면 앞 언어 수 꼴이 남았다 —
   * 코드 탭을 다시 그릴 때(renderCode) 지은 글이 바뀌었으면만 다시 쓴다(같으면 두어 알림 영역이 다시 읽지 않게)
   */
  private findText = (): string => '';
  private findShown = '';
  setFind(text: () => string): void {
    this.findText = text;
    // 279차: Ctrl/⌘+G·찾기 칸 Enter를 누르고 있으면 셈 글(알림 칸)이 걸음마다 바뀌었다 — 되풀이 동안은 1초에 한 번(dom.ts steady — 끝에 마지막 셈)
    const count = this.findCount;
    steady(count, () => (count.textContent = this.findShown = text()));
  }

  /** 코드 위 찾기 칸(panel-late.ts findBar — 627차) */
  private ensureFind(): HTMLElement {
    return (this.findBar ??= docLate().findBar(this));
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
    if (next && this.findInput.value) docLate().findGo(this, 1);
  }

  isHit(i: number): boolean {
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

  /** 지금 글로 찾은 줄을 센다(":줄"이면 없음 — panel-late.ts) */
  findScan(): Int32Array {
    return docLate().findScan(this);
  }

  selectFound(line: number): void {
    // 520차: 판재 문서의 그 줄 가공 고르기는 app.ts selectLine이 한다(누름·찾기·↑↓·경고가 같은 길)
    this.host.selectLine(line, undefined, true);
    this.code?.reveal(line, true);
  }

  private clickLine(i: number, ev: MouseEvent): void {
    const d = this.doc;
    if (d && !d.edit?.click(i, ev)) this.host.selectLine(d.nc && d.selLine === i ? -1 : i);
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
  warnLinesFor: object | null = null;
  warnAt(i: number): string | undefined {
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
  renderFoot(): void {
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
