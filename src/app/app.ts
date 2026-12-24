/**
 * OpenCAD NC 뷰어 앱: 제목 막대 · 보기 도구 막대 · 3D 보기 + 패널 · 상태 막대를 만들고, 파일 열기·해석(워커)·보기·재생을 잇는다.
 *
 * - 한 번에 문서 하나. 새 파일을 열면 바꾼다(열기에 실패하면 앞 문서를 그대로 둔다).
 * - 해석은 웹 워커(src/worker/parse.worker.ts)에서 하고, 진행률·단계 글을 작업 영역 위 덮개로 보인다.
 * - 뷰어(Viewer3d)는 첫 문서를 열 때 만든다(WebGL2가 없으면 그때 알기 쉬운 오류 글). 코어 입구는 그때 나눠 받는다(core.ts — 첫 화면 JS를 줄인다).
 * - 키: 캔버스에 초점이 있으면 뷰어가 F·1~7·Esc를 직접 받고, 다른 곳이면 창 캡처 단계에서 같은 키를 뷰어로 보낸다
 *   (입력 칸 제외). F7 = 격자, Space = 재생/멈춤, Ctrl/⌘+O = 열기.
 * - 자동 확인용으로 window.opencadApp(상태·열기 함수)을 둔다.
 * - 휴대폰(폭 760px 미만): 도구 막대는 보기·측정 단추(전체 보기·표준 뷰·보기 설정·단면·측정·재생·패널)만 한 줄에 두고,
 *   나머지(투영·그리기 모드·격자·뷰 큐브·좌표축·PNG)는 "보기 설정" 메뉴로 모은다.
 * - 휴대폰·터치: 측정 중에는 3D 보기 아래 가운데 띠(measure.ts)에 안내·거리·dx·dy·dz와 다시 재기·끝내기 단추를 두고,
 *   길게 누르면 손가락 위 십자선으로 정밀 조준한다(aim.ts — 코어 포인터 처리를 그대로 쓴다).
 * - 측정 도구(방향 잠금·툴팁 measure-lock.ts, 붙잡기 점 snap.ts, 정밀 조준 aim.ts, 원호 접선 tangent.ts)도 문서를 열 때 나눠 받는다
 *   (core.ts loadMeasureTools — 첫 문서는 코어와 함께 받은 뒤 보인다). 받지 못했으면 측정을 켤 때 다시 받는다(FirstUse — 받는 동안 단추는
 *   눌림·받는 중, 다시 누르기·Esc면 켜지 않고, 받지 못하면 알린다).
 * - 최근 문서: 파일 고르기·끌어다 놓기로 연 파일을 이 브라우저(IndexedDB, recent.ts)에 두고 시작 화면에서 바로 다시 연다
 *   (휴대폰 브라우저가 뒤로 간 탭을 버렸다가 다시 읽어도 파일 앱을 다시 거치지 않게). 예제·주소로 연 파일은 두지 않는다.
 *
 * 2dcad-viewer 커밋 d7c584a의 src/app/view3d/manager.ts에서 NC 부분을 옮겨 2D 화면 골격 없이 다시 짰다.
 */
import type { MeasureResult, Pick3d, RenderMode, SceneIssue, SectionAxis, SectionState, ViewName, Viewer3d } from 'opencad-viewer3d';
import { VIEW_LABELS } from 'opencad-viewer3d/camera';
import { GCODE_EXTENSIONS, HEIDENHAIN_EXTENSIONS, MPR_EXTENSIONS, NC_EXTENSIONS, PGI_EXTENSIONS, XML_EXTENSIONS, isPanelKind } from '../extensions';
import { PLAY_SPEEDS, advance, formatDuration, lastMoveOfLine, moveEndTime, pointAlong, stepTarget, totalTime, type PlaySpeed } from '../view/playback';
// 측정 도구 자체(aim·measure-lock·snap·tangent)는 문서를 열 때 나눠 받는다(core.ts loadMeasureTools) — 여기서는 형만
import type { TouchAim } from './aim';
import { FirstUse, docLate, isChunkLoadError, loadMeasureTools, loadViewerCore, loadViewerUi, measureFailText, noticeUi, viewerUi } from './core';
import type { KeySnap } from './keysnap';
import { ParseWorkerClient } from './client';
import { beginOpen, showAnalyticsSettings, trackExport, type OpenAttempt } from 'opencad-site-kit/analytics';
import { formatRecentTime, RecentStore, type RecentEntry } from './recent';
import { SETTINGS_KEY, loadSettings, saveSettings, settingsNeedReparse, settingsOpenOptions, type NcSettings } from './settings';
// 258차: 문서를 연 뒤에만 쓰는 순수 함수(moveState·toolMarker·selectionSummary·moveSegments·replaceResult)는 판단 띠 조각(doc-late.ts)에 — docLate()로 부른다
import { boardLid, boardThrough, createDoc, emptyProgramParts, lineLabel, lineMoveAt, lineMoveList, lineMoveRange, moveEndPoint, mprOpAtLine, mprOps, pathOrigin, playPosition, sceneCounts, sceneFeatures, statusParts, unitLabel, warningLabel, type NcDoc } from './doc';
import { calm, dropDocToasts, failParts, guardClicks, h, holdLive, loadDone, loadFailed, mixSpan, oneShot, putLive, relangToasts, toast, toastArea, toastSpare, undoToast, watchClose } from './dom';
import { fileList, fileText, isolateText, mix, plainText, type Mixed } from './filetext';
import { mixNodes, mixText } from './i18n';
import { BINARY_MESSAGE, DEMO_MISSING, REDIRECT_REFUSED, addressRefusalText, addressTarget, demoFormat, downloadName, extensionList, fileAccept, fmtInt, fmtNum, formatBytes, isNcFileName, looksBinary, openRefusalText, parseOnceParams, parseStartParams, screenLanguage, setLengthUnits, shareErrorText, withoutOnceParams, withoutOpenParam, withoutStartParams, type OpenTarget } from './format';
// 유입 ④-1(파일 주소로 열기): 시작 주소 ?open=·「주소로 열기」·공유 링크의 공용 규칙(받을 주소·받기 설정·넘겨진 끝 주소·링크)
import { openUrlFinalAllowed, openUrlInit, openUrlLink, resolveOpenUrl } from 'opencad-site-kit/open-url';
import { icon, type IconName } from './icons';
import { isEditableTarget, isPressTarget, keyAction, readCharKeysPref, tabMove, viewKeyOf, writeCharKeysPref } from './keys';
// 501차 ⓪: 측정 결과 줄·안내·붙잡은 종류 이름(measure.ts — MEASURE_LOADING·measureHint·measureLines·snapPair·trackMarks)은 문서가 있을 때만 쓰여
// 판단 띠 조각(doc-late.ts가 다시 내보냄)에서 docLate()로 부른다 — 첫 화면 JS에서 measure.ts를 뺌(모바일 성능 예산 jsBytes)
import type { MeasureLock } from './measure-lock';
import type { TrackPick } from './measure-track';
import { NARROW_WIDTH, NcPanel, loadPanelInfo, type PanelHost } from './panel';
import type { ArcCenters } from './snap';
import { errorParts, errorText, sceneHasGeometry, type NcKind, type NcOpenOptions } from './protocol';
import { canUseServiceWorker, consumeLaunchFiles, registerServiceWorker, whenVisible, type SwContainer } from 'opencad-site-kit/pwa/client';
import { acceptEmbeddedFiles, isFramed } from 'opencad-site-kit/embed/app';
import type { WeChatLanguage } from 'opencad-site-kit/wechat';
import { THEME_KEY, otherTheme, readThemePref, resolveTheme, safeStorage, writeThemePref, type ThemeName } from './theme';
import type { SimHost, SimState, SimView } from './sim';

/** 측정 도구 조각(measure-tools.ts)의 모듈 */
type MeasureTools = Awaited<ReturnType<typeof loadMeasureTools>>;
/** 첫 문서에서 코어를 받은 뒤 측정 도구 조각을 더 기다리는 한도(ms) — 넘으면 문서를 먼저 보인다 */
const MEASURE_WAIT_MS = 3000;

/** 약속이 끝나거나(값·실패 모두) ms가 지날 때까지 기다린다 */
function settleWithin(p: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p.then(() => undefined, () => undefined), new Promise<void>((r) => (timer = setTimeout(r, ms)))]).finally(() => clearTimeout(timer));
}

export const APP_TITLE = 'OpenCAD NC 뷰어';
const TOOLS_URL = 'https://gyutae-kim.github.io/opencad';
const REPO_URL = 'https://github.com/GyuTae-Kim/opencad-nc';
/** 다른 웹페이지에 넣었을 때 부모 페이지에서 받는 확장자(점 포함, 소문자 — 여는 확장자 NC_EXTENSIONS 그대로) */
export const EMBED_ACCEPT: readonly string[] = NC_EXTENSIONS.map((e) => `.${e.toLowerCase()}`);

const RENDER_MODES: [RenderMode, string][] = [
  ['shaded', '음영'],
  ['shadedEdges', '음영 + 모서리'],
  ['wireframe', '와이어프레임'],
  ['xray', 'X-ray'],
];
const VIEW_MENU: ViewName[] = ['top', 'front', 'right', 'left', 'back', 'bottom', 'seIso', 'swIso', 'neIso', 'nwIso'];
/** 뷰 큐브 한 변(CSS 화소): 넓은 화면은 코어 기본값, 폭 760px 미만은 작게 */
const CUBE_WIDE = 112;
const CUBE_NARROW = 76;
const NARROW_QUERY = `(max-width: ${NARROW_WIDTH - 0.02}px)`;
/**
 * 휴대폰: 좁은 화면이거나 손가락 기기의 낮은 가로 화면(폭은 760px을 넘을 수 있다).
 * 한 줄 도구 막대(styles.css)·작은 뷰 큐브·처음엔 닫힌 패널로 3D 보기 자리를 지킨다
 */
const PHONE_QUERY = `${NARROW_QUERY}, (pointer: coarse) and (max-height: 499.98px)`;
/** 손가락이 주인 기기(휴대폰·태블릿): 안내 글·파일 고르기를 맞춘다 */
const COARSE_QUERY = '(pointer: coarse)';
/**
 * 198차: 첫 화면 알림 영역의 모습 — 늘 화면에서만 1화소로 잘라 감추고 숨김 속성은 두지 않는다(keysnap.ts .key-live·measure-lock.ts FLASH_EMPTY·sim.ts LIVE_HIDDEN과 같은 값).
 * 알림 영역은 글을 바꾸기 전에 접근성 트리에 있어야 화면 읽기 프로그램이 바뀐 글을 읽는다(117·156·197차)
 */
const LIVE_HIDDEN = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';

/** 요소가 키보드 초점 표시(:focus-visible) 중인지(그 선택자를 모르는 환경이면 false) */
export function matchesFocusVisible(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
}

/** 지금 휴대폰 화면인지(PHONE_QUERY). matchMedia가 없으면 폭만 본다 */
function isPhone(): boolean {
  try {
    return window.matchMedia(PHONE_QUERY).matches;
  } catch {
    return window.innerWidth < NARROW_WIDTH;
  }
}

/** 자동 확인용 상태 */
export interface AppState {
  /** 앱 화면이 준비됨 */
  ready: boolean;
  /** 읽는 중(받기·해석) */
  busy: boolean;
  stage: string;
  /** 열린 문서 이름(없으면 null) */
  docName: string | null;
  /** 문서를 다 읽어 화면에 올렸음 */
  parsed: boolean;
  kind: NcKind | null;
  units: string;
  moves: number;
  lines: number;
  segments: number;
  tools: number;
  operations: number;
  warnings: number;
  /** 코어가 지금 장면 입력에서 빼거나 고친 알림 수(55차 — 코어 0.50.0 sceneIssues) */
  sceneIssues: number;
  /** 마지막 오류 글(성공하면 지운다) */
  error: string | null;
  panelOpen: boolean;
  panelTab: string;
  playing: boolean;
  playSec: number | null;
  selLine: number;
  theme: ThemeName;
  measuring: boolean;
  /** 정밀 조준 중(터치 길게 누르기) */
  aiming: boolean;
  /** 측정 방향 잠금(잠근 방향·툴팁 글·측정 띠 알림·잠금 단추가 보이는지 — 코어 0.10.0 추론 잠금) */
  measureLock: ReturnType<MeasureLock['snapshot']> | null;
  /** 측정 도구 조각을 받기 전에 측정을 켜서 받는 중이면 true(받으면 켠다) */
  measureLoading: boolean;
  /** 측정 도구 조각을 받아 만들었는지 */
  measureTools: boolean;
  /** 단면 보기(꺼져 있으면 null) */
  section: { axis: SectionAxis | null; t: number; flip: boolean } | null;
  /** 여러 파일 작업이면 이은 파일(주 프로그램 먼저), 아니면 null */
  jobFiles: string[] | null;
  /** 소재 깎기 시뮬레이션(한 번도 켜지 않았으면 null) */
  sim: SimState | null;
}

export interface OpencadAppApi {
  readonly state: AppState;
  readonly viewer: Viewer3d | null;
  open(name: string, data: ArrayBuffer | Uint8Array | string, opts?: NcOpenOptions): Promise<boolean>;
  /** 여러 파일을 한 작업으로(주 프로그램은 고르거나 앱이 정한다) — 파일 고르기에서 여럿 고른 것과 같은 길 */
  openJob(files: { name: string; data: ArrayBuffer | Uint8Array | string }[]): Promise<boolean>;
  /** 열린 작업에 파일을 더한다(부프로그램 등) */
  addFiles(files: { name: string; data: ArrayBuffer | Uint8Array | string }[]): Promise<boolean>;
  openUrl(url: string, name?: string): Promise<boolean>;
  openSample(): Promise<boolean>;
  reparse(opts: NcOpenOptions): Promise<void>;
  setTheme(t: ThemeName): void;
  togglePanel(on?: boolean): void;
  setPanelTab(tab: string): void;
  selectLine(line: number): void;
  seek(sec: number | null): void;
  /** 한 이동씩 앞·뒤로 */
  stepMove(delta: number): void;
  /** 고른 줄(또는 line)까지 그리기 */
  drawToLine(line?: number): void;
  togglePlay(): void;
  /** 읽는 중이면 멈춘다(앞 문서는 그대로). 멈췄으면 true */
  cancel(): boolean;
  /** 단면 보기: 축과 범위 안 위치(0~1), null이면 끈다 */
  setSection(axis: SectionAxis | null, t?: number, flip?: boolean): void;
  /** 소재 깎기 시뮬레이션 켜고 끄기(선택: 공구 경로 함께·색·해상도·소재 상자) */
  setSim(on: boolean, opts?: Parameters<SimView['setOptions']>[0]): Promise<void>;
}

declare global {
  interface Window {
    opencadApp?: OpencadAppApi;
  }
}

interface ToolButton {
  el: HTMLButtonElement;
  needsDoc: boolean;
}

export interface NcViewerAppOptions {
  /** 최근 문서 저장소(시험은 메모리 바탕을 끼운다). 없으면 IndexedDB */
  recent?: RecentStore;
}

/**
 * 보이는 화면 크기(펼침 상자 자리 잡기용). 휴대폰은 화면 밖으로 넘친 상자가 window.innerWidth를 늘리므로
 * (레이아웃 뷰포트가 넓어진다) 넘침과 상관없는 문서 요소의 client 크기를 쓴다.
 */
function viewportSize(): { width: number; height: number } {
  const el = document.documentElement;
  return { width: el.clientWidth || window.innerWidth, height: el.clientHeight || window.innerHeight };
}

/** 자동화 API의 파일(이름 + 글·바이트) → File(파일 고르기와 같은 길로 연다) */
function asFile(f: { name: string; data: ArrayBuffer | Uint8Array | string }): File {
  return new File([typeof f.data === 'string' ? f.data : f.data instanceof Uint8Array ? f.data.slice() : f.data.slice(0)], f.name);
}

/** 메뉴 항목 단추: 명령(menuitem) · 하나 고르기(menuitemradio) · 켜고 끄기(menuitemcheckbox) */
function menuItem(label: string, role: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox', run: () => void): HTMLButtonElement {
  const b = h('button', { type: 'button', role, 'aria-checked': role === 'menuitem' ? null : 'false' }, h('span', {}, label));
  b.addEventListener('click', run);
  return b;
}

/** 단추 하나(그림 + 글). 좁은 화면에서는 글을 숨기고 그림만 */
function tbtn(ic: IconName, label: string, title: string, cls = ''): HTMLButtonElement {
  return h('button', { class: `tbtn ${cls}`.trim(), type: 'button', title, 'aria-label': label, html: `${icon(ic)}<span class="lbl">${label}</span>` });
}

/**
 * 유입 ④-1: 시작 화면 오류 칸의 동작 단추 마디(다른 사이트 받기 실패의 「원래 주소 열기」 — 215차 받기 실패 글과 버튼 꼴, 글 뒤 빈칸 하나). 없으면 빈 목록.
 * 클래스 밖 함수 — 시험이 showError를 가짜 this로 부를 때도(i18n.test) 그대로 돈다
 */
function actionNodes(act: { label: string; run: () => void } | null | undefined): (string | Node)[] {
  if (!act) return [];
  const b = h('button', { class: 'btn small', type: 'button' }, act.label);
  b.addEventListener('click', act.run);
  return [' ', b];
}

/** 302차: 최근 문서 줄 「열기」 단추 id 셈(같은 줄 ✕의 설명 — recentRow) */
let recentRowSeq = 0;

export class NcViewerApp implements PanelHost {
  doc: NcDoc | null = null;
  viewer: Viewer3d | null = null;
  private readonly client = new ParseWorkerClient();
  readonly panel: NcPanel;
  /** 기계·읽기 설정(앱 전체, localStorage) */
  settings: NcSettings = loadSettings();

  private theme: ThemeName;
  private readonly storage = safeStorage();
  /** 242차: 이 창에서 테마를 골랐는지 — 저장소가 막히거나 가득 차 기억하지 못해도 시스템 테마가 바뀔 때 고른 테마를 덮지 않게 */
  private themePicked = false;
  /** 171차: 설정 메뉴 「3D 보기 밖에서도 한 글자 단축키(F·1~7)」(기본 켬 — 끄면 그 키는 3D 보기에 초점이 있을 때만, WCAG 2.1.4) */
  private charKeys = readCharKeysPref(this.storage);
  /** 205차: 키보드 단축키 창을 받는 중이거나 열려 있음(openShortcuts — 두 번 열지 않는다) */
  private keysHelp = false;
  /** 256차: 마지막으로 처음 누른(되풀이 아닌) 키의 칸 — 누르고 있는 키의 되풀이(repeat)가 다른 칸에 오면 누른 일이 초점을 옮긴 것(onKey) */
  private keyAt: EventTarget | null = null;
  private panelOpen = !isPhone();
  private playing = false;
  private raf = 0;
  private lastT = 0;
  speed: PlaySpeed = 10;
  private busy = false;
  private stage = '';
  /** 155차: 숨었던 덮개를 보인 차례(그린 뒤 단계 글을 넣을 때까지 — 다시 열거나 닫으면 바뀌어 늦은 글을 버린다) */
  private busyHold: object | null = null;
  /** 182차: 덮개가 뜰 때 덮는 자리(inert)에 있어 「취소」로 옮긴 초점 칸 — 걷히면 돌려준다 */
  private busyFrom: HTMLElement | null = null;
  /** 577차: 마지막 다시 읽기의 loadSeq */
  private reread = 0;
  /** 317차: 덮개가 뜰 때 초점이 있던 칸(setDoc — 읽는 동안 사용자가 옮겼는지) */
  private busyHad: Element | null = null;
  /** 275차: 덮개의 닫기 요청 받기(dom.ts watchClose)를 거두는 함수 */
  private busyOff?: () => void;
  private error: string | null = null;
  private loadSeq = 0;
  /**
   * 245차: 열기 입구마다 기다림(파일 읽기·예제 조각 받기·최근 문서 목록·공유 읽기·최근 문서 읽기·주소 받기) 앞에서 올리는 차례 — 마지막에 시작한 열기가 이긴다.
   * loadSeq는 openBuffer가 기다림 뒤에 올려, 기다림 둘이 겹치면 먼저 끝난 앞 열기가 뒤 열기를 버렸다. loadSeq·openBuffer·Esc 길은 그대로
   * (덮개 전 기다림이 loadSeq를 올리면 덮개를 띄운 앞 열기가 덮개를 걷지 못한 채 새 열기가 덮개 없이 실패할 수 있다 — 239차가 앞에서 올리지 않은 까닭)
   */
  private openTurn = 0;
  /** 257차: 주소에서 받는 열기(openUrl)를 끊는 신호 — 읽기 멈추기(cancelLoad)가 끊는다(전에는 멈춘 뒤에도 끝까지 받아 버렸다) */
  private fetchAbort: AbortController | null = null;
  private ready = false;
  /** 펼친 메뉴·단면 상자. 247차: place는 연 때의 자리 잡기 — 창 크기가 바뀌면(bandRo) 다시 부른다 */
  private menuNow: { wrap: HTMLElement; close: () => void; place: () => void } | null = null;
  /** 275차: 펼친 칸의 닫기 요청 받기(dom.ts watchClose)를 거두는 함수 */
  private menuOff?: () => void;
  /**
   * 펼친 메뉴·단면 상자 — 여닫는 모든 길(누름·Esc·바깥 누르기·초점 밖·Tab·다른 메뉴·폭 바뀜·열기 길)이 이 값을 바꾼다. 275차: 바꿀 때마다 앞 칸의 닫기 요청 받기를 거두고
   * 새 칸이면 하나 만든다 — 안드로이드 뒤로 단추·뒤로 몸짓이 앱을 떠나지 않고 Esc와 같은 길(escMenu — 닫고 그 버튼에 초점)로 닫는다
   */
  private get openMenu(): { wrap: HTMLElement; close: () => void; place: () => void } | null {
    return this.menuNow;
  }
  private set openMenu(m) {
    this.menuOff?.();
    this.menuNow = m;
    this.menuOff = m ? watchClose(() => this.escMenu()) : undefined;
  }
  private readonly coarse: MediaQueryList | null;
  /** 측정 도구 조각(measure-tools.ts — 문서를 열 때 나눠 받는다, core.ts loadMeasureTools). 받기 전에는 null */
  private measureTools: MeasureTools | null = null;
  /** 정밀 조준(터치 길게 누르기, 뷰어와 측정 도구가 다 있을 때 붙인다) */
  private aim: TouchAim | null = null;
  /** 원호 중심 붙잡기 점(해석 결과마다 한 번 — 측정을 처음 켤 때 만든다) */
  private readonly snapCenters = new WeakMap<object, ArcCenters>();
  /** 지금 코어에 준 측정 붙잡기(해석 결과가 같으면 다시 주지 않고, 재생 중에는 붙잡기 한도만 바꾼다) */
  private snapKey: { src: object; limit: number | null } | null = null;
  /** 정보 탭에 그린 코어 장면 알림(문서와 알림 열쇠 — syncSceneIssues) */
  private sceneIssueState: { doc: NcDoc | null; key: string } = { doc: null, key: '' };
  /** 측정 도구를 받기 전에 측정을 켰을 때: 받은 뒤에 켠다(받는 동안 다시 누르면 거둔다, 받지 못하면 알린다) */
  private readonly measureFirstUse = new FirstUse<true>(
    () => this.ensureMeasureTools(),
    (want, error) => this.measureArrived(want, error),
  );
  /** 최근 문서(이 브라우저의 IndexedDB) */
  readonly recent: RecentStore;
  private recentSeq = 0;
  /** 그린 최근 문서 줄의 크기·시각 칸과 그 기록(362차 — 탭에 돌아오면 시각 글만 지금 기준으로 고쳐 쓴다, stampRecent) */
  private recentMetas: [HTMLElement, RecentEntry][] = [];
  /** 다음 파일 고르기가 열린 작업에 더할 파일인지 */
  private pickAdd = false;
  /** 소재 깎기 시뮬레이션(켤 때 나눠 받는다 — sim.ts) */
  private sim: SimView | null = null;
  private simLoad: Promise<SimView> | null = null;
  /** 뷰어에 올린 장면에 반투명 판이 있어 보기에서 누르면 판 너머를 고르는지(applyDoc — doc.ts boardThrough, 키보드 고르기 후보도 — keysnap.ts) */
  pickThrough = false;
  /** 3D 보기 키보드 붙잡기·고르기(56차 keysnap.ts — 뷰어와 함께 받는다) */
  private keySnap: KeySnap | null = null;
  /**
   * 213차: 3D 보기 띠(viewer-ui)를 받지 못했을 때의 다시 받기(ensureViewer attach가 둔다 — 받는 동안·받은 뒤에는 없다).
   * auto면 띠가 필요한 때의 조용한 다시 받기(뷰어가 있을 때 문서 열기·3D 보기 키 — 뷰어마다 셋까지, 214차: 캔버스 첫 손가락 누름·단면 켜기도), 아니면 알림의 「다시 시도」
   */
  private uiRetry?: (auto?: boolean) => void;

  // ── 화면 요소 ──
  private readonly root: HTMLElement;
  private readonly fileInput: HTMLInputElement;
  private readonly docNameEl: HTMLSpanElement;
  private readonly themeBtn: HTMLButtonElement;
  private readonly workspace: HTMLElement;
  /** 3D 보기 칸(뷰어·띠·알림 영역을 담는다) */
  readonly viewEl: HTMLDivElement;
  private readonly startEl: HTMLDivElement;
  private readonly startError: HTMLDivElement;
  private readonly recentCard: HTMLElement;
  private readonly recentList: HTMLUListElement;
  private readonly busyEl: HTMLDivElement;
  private readonly busyStage: HTMLDivElement;
  private readonly busyBar: HTMLDivElement;
  private readonly busyName: HTMLDivElement;
  private readonly busyCancel: HTMLButtonElement;
  private readonly stWarn: HTMLButtonElement;
  private readonly dropMask: HTMLDivElement;
  private readonly stMain: HTMLSpanElement;
  private readonly stSel: HTMLSpanElement;
  private readonly tools: Record<string, ToolButton> = {};
  private readonly projBtn: HTMLButtonElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly playSep: HTMLSpanElement;
  private readonly renderItems: { mode: RenderMode; el: HTMLButtonElement }[] = [];
  private secHandle: HTMLDivElement | null = null;
  /** 좁은 화면 "보기 설정" 메뉴의 투영·켜고 끄기 항목(그리기 모드는 renderItems에 함께 둔다) */
  private readonly moreItems: { proj: Record<'perspective' | 'orthographic', HTMLButtonElement>; grid: HTMLButtonElement; cube: HTMLButtonElement; axes: HTMLButtonElement; sim: HTMLButtonElement };
  /** 넓은 화면 "그리기" 메뉴의 소재 깎기(구분선과 항목) */
  private readonly simWide: [HTMLDivElement, HTMLButtonElement] = [h('div', { class: 'menu-sep', role: 'separator' }), menuItem('소재 깎기', 'menuitemcheckbox', () => void this.setSim())];
  // ── 측정 띠(휴대폰·터치) ──
  private readonly measureBar: HTMLDivElement;
  private readonly measureText: HTMLDivElement;
  private readonly measureClear: HTMLButtonElement;
  /** 측정 띠 단추 자리(잠금 단추는 측정 도구를 받으면 맨 앞에 넣는다) */
  private readonly measureActs: HTMLDivElement;
  /** 측정 방향 잠금·붙잡기 툴팁(measure-lock.ts — 측정 도구 조각을 받으면 만든다) */
  private mlock: MeasureLock | null = null;
  /** 측정 띠의 끌어온 점 단추(measure-track.ts — 측정 도구 조각을 받으면 잠금 단추 다음에 넣는다) */
  private mtrack: TrackPick | null = null;
  private readonly aimLayer: HTMLDivElement;
  /** 판단 띠(216차: 줄은 코어와 함께 받은 notices.ts가 그린다 — 그래서 셋은 공개) */
  readonly noticeBar: HTMLDivElement;
  /**
   * 198차: 판단 띠 글·그래픽 잃음 안내를 알리는 영역 — 앱을 만들 때 #app에 빈 채로 붙여 둔다(작업 영역 밖이라 덮개 동안 inert가 되지 않음).
   * saidKeys는 지난번 그린 판단 띠 줄의 열쇠(같은 줄은 다시 그려도 알리지 않는다)
   */
  readonly said: HTMLDivElement;
  saidKeys: string[] = [];
  /** 201차: 알림 영역에 글을 넣은 화면 언어(languagechange — 언어가 바뀌면 앞 언어 글을 비운다; 번역층을 받기 전 앱은 한국어) */
  private saidLang = 'ko';
  /** 패널을 닫은 채(휴대폰 등) 재생할 때 3D 보기 아래 재생 띠 */
  private readonly playStrip: { el: HTMLDivElement; time: HTMLSpanElement; line: HTMLSpanElement; state: HTMLDivElement; play: HTMLButtonElement; range: HTMLInputElement; speed: HTMLSelectElement };
  /** 189차: 깎기 조각이 붙인 판재 따라가기 띠(SimHost.stripAdded)와 아래쪽 띠 크기 관찰 — liftToasts가 재생·측정 띠와 함께 잰다 */
  private simStrip: HTMLElement | null = null;
  private bandRo: ResizeObserver | null = null;
  private sec!: { btn: HTMLButtonElement; axes: { axis: SectionAxis | null; el: HTMLButtonElement }[]; range: HTMLInputElement; flip: HTMLButtonElement; val: HTMLSpanElement };
  /** 221차: 코어가 마지막으로 알린 단면 상태(언어를 바꾸면 값 글을 새 언어의 수 꼴로 다시 쓴다) */
  private secState: SectionState | null = null;

  constructor(root: HTMLElement, opts: NcViewerAppOptions = {}) {
    root.addEventListener('languagechange', (e) => {
      // 201차: 알림 영역(.app-live)은 판단 띠 새 줄 글을 그때 언어로 옮긴 조각(번역층이 건너뜀)으로 넣고 아래 renderNotices는 같은 줄을 다시 넣지 않아, 언어를 바꾸면
      // 앞 언어 글이 다음 새 줄까지 남았다(화면에는 보이지 않으나 화면 읽기 프로그램의 읽기 모드로 읽힘 — WCAG 3.1.2). 비운다(빈 글은 알리지 않는다 — 200차 KeySnap.sync 꼴).
      // 그래픽 잃음 안내(글 마디 — 번역층이 새 언어로 다시 옮긴다)도 함께 빈다(보이는 안내는 그대로)
      // 202차: 깎기 계산 알림 영역(.sim-live — 화면에 보이지 않음, 글 마디라 번역층이 지난 글을 새 언어로 다시 옮겨 또 읽힐 수 있음)도 같은 꼴로 비우고,
      // 알림 상자의 그때 언어 조각은 원문에서 새 언어로 다시 옮긴다(보이는 글 — dom.ts relangToasts)
      const lang = (e as CustomEvent<string>).detail;
      if (lang !== this.saidLang) {
        this.said.textContent = '';
        this.sim?.quiet();
        relangToasts();
      }
      this.saidLang = lang;
      if (this.viewer) this.viewer.setViewCubeSize(this.viewer.viewCubeSize);
      // 코어 측정 거리 글상자(캔버스 글)를 새 언어로 다시 그린다. 키보드 붙잡기 알림 틀도(56차)
      this.labelFormat();
      this.keySnap?.sync();
      // 221차: 단면 값 글(프로그램 값 수 꼴 — 독일어는 천 단위 없이, format.ts fmtNum)도 새 언어 꼴로. 켜졌을 때만(꺼짐 글은 번역층이 옮긴다)
      if (this.secState) this.renderSection(this.secState);
      // 최근 문서의 시각 글을 화면 언어 형식으로
      void this.renderRecent();
      // 파일 글이 섞인 글(상태 줄·안내 띠·패널·재생 띠·시작 화면 오류 — 그릴 때 옮겨 넣고 번역층은 건너뛴다)을 새 언어로 다시 그린다(54차)
      // 215차: 받기 실패 글(openFailed)이면 그 글과 버튼을 다시 그린다(오류 글로 바꾸지 않는다 — 버튼 초점도 같은 자리)
      if (this.startError && !this.startError.hidden) {
        if (this.startFail) this.renderStartFail();
        else this.startError.replaceChildren(...this.errorNodes(), ...actionNodes(this.errorAct));
      }
      if (this.doc) {
        this.renderStatus();
        this.renderNotices();
        this.panel.show(this.doc);
        this.refreshPlayStrip();
      }
      // 유입 ⑤: 위챗 알림 띠도 새 언어로(site-kit 글이라 번역층이 옮기지 않는다 — data-i18n-skip)
      this.showWeChat();
    });
    this.root = root;
    this.recent = opts.recent ?? new RecentStore();
    // 491차: 저장 공간이 차서 오래된 최근 문서를 지웠으면 한 번 알리고 목록을 다시 그린다(끝내 못 넣어도 지운 것은 지워졌다)
    this.recent.onFreed = (n) => {
      toast(`저장 공간이 차서 오래된 최근 문서 ${fmtInt(n)}개를 지웠습니다.`, 'info', 5000);
      void this.renderRecent();
    };
    // 509차: 60 MB 넘는 파일은 최근 문서에 두지 않는다 — 열 때마다 알림(전에는 말없이 빠짐)
    this.recent.onTooBig = () => toast('60 MB보다 큰 파일은 최근 문서에 두지 않습니다.', 'info', 5000);
    this.coarse = typeof window.matchMedia === 'function' ? window.matchMedia(COARSE_QUERY) : null;
    this.theme = resolveTheme(readThemePref(this.storage), this.systemDark());
    document.documentElement.dataset.theme = this.theme;

    // ── 열기 상자 ──
    // 여러 파일을 고르면 한 작업(주 프로그램 + 부프로그램 파일)으로 연다
    this.fileInput = h('input', { type: 'file', multiple: true, hidden: true, 'aria-hidden': 'true', tabindex: -1 });
    this.syncAccept();
    this.fileInput.addEventListener('change', () => {
      const files = [...(this.fileInput.files ?? [])];
      const add = this.pickAdd;
      this.pickAdd = false;
      this.fileInput.value = '';
      if (!files.length) return;
      if (add && this.doc?.nc) void this.addFiles(files);
      else if (files.length > 1) void this.openFiles(files);
      else void this.openFile(files[0]!);
    });

    // ── 제목 막대 ──
    const openBtn = tbtn('open', '열기', '파일 열기 (Ctrl+O)', 'primary');
    openBtn.addEventListener('click', () => this.chooseFile());
    const sampleBtn = tbtn('sample', '예제 열기', '합성 예제 G-code 열기');
    sampleBtn.addEventListener('click', () => void this.openSample());
    this.themeBtn = tbtn('moon', '테마', '테마 바꾸기', 'theme-btn');
    const themeChoice = h('button', { type: 'button', role: 'menuitem' }, '밝은 / 어두운 테마로 바꾸기');
    themeChoice.addEventListener('click', () => this.setTheme(otherTheme(this.theme), true));
    const analyticsChoice = h('button', { type: 'button', role: 'menuitem' }, '방문 통계 설정');
    analyticsChoice.addEventListener('click', showAnalyticsSettings);
    // 171차(WCAG 2.1.4): 켜고 끄는 항목(격자·뷰 큐브와 같은 menuitemcheckbox) — 끄면 F·1~7은 3D 보기에 초점이 있을 때만(keyAction), 이 브라우저에 기억
    // 205차: ?도 한 글자 단축키(keys.ts — 끄면 3D 보기에서만)
    const charKeysChoice = menuItem('3D 보기 밖에서도 한 글자 단축키(F·1~7·?)', 'menuitemcheckbox', () => {
      writeCharKeysPref(this.storage, (this.charKeys = !this.charKeys));
      charKeysChoice.setAttribute('aria-checked', String(this.charKeys));
    });
    charKeysChoice.setAttribute('aria-checked', String(this.charKeys));
    // 205차: 키보드 단축키 창(? 키와 같음 — 창은 열 때 받는 조각 shortcuts.ts, 글은 그 SHORTCUTS_TITLE과 같다)
    const keysChoice = menuItem('키보드 단축키', 'menuitem', () => this.openShortcuts());
    keysChoice.append(h('kbd', { translate: 'no' }, '?'));
    // 298차: 홈 화면 앱(독립 창 — display-mode standalone·iOS navigator.standalone)에는 주소창·뒤로·새로 고침 띠가 없다. 같은 창에서 열던 「OpenCAD 도구」(같은 출처·
    // 앱 범위 밖)는 연 문서를 버리고 돌아올 길이 기기 몫이라 새 창(브라우저)으로, 「새로 고친 뒤」 안내(워커·측정 도구 조각 — protocol.ts·core.ts)와 시작 화면(최근 문서)으로
    // 돌아갈 길이 앱을 끄는 것뿐이라(당겨서 새로 고침은 styles.css가 막음) 설정 메뉴 끝에 「새로 고침」. 보통 탭은 그대로(도구 링크는 같은 탭 — 261차 bfcache 되살림)
    const alone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    // 다른 웹페이지에 넣은 화면(iframe)에서는 방문 통계를 켜지 않으므로 그 설정 항목도 뺀다
    const settings = this.menu('settings', this.themeBtn, [themeChoice, charKeysChoice, keysChoice, ...(isFramed() ? [] : [analyticsChoice]), ...(alone ? [menuItem('새로 고침', 'menuitem', () => location.reload())] : [])], false);
    // 497차(WCAG 기법 G201 보기 1 — 이름에 새 창 예고): 새 창으로 여는 링크만 이름 끝에 「(새 창)」(보이는 글이 앞머리 — 2.5.3 그대로)
    const toolsLink = h('a', { class: 'tbtn', href: TOOLS_URL, target: alone && '_blank', rel: alone && 'noopener', title: 'OpenCAD 도구 모음', 'aria-label': alone ? 'OpenCAD 도구(새 창)' : 'OpenCAD 도구', html: `${icon('apps')}<span class="lbl">OpenCAD 도구</span>` });
    const repoLink = h('a', { class: 'tbtn', href: REPO_URL, target: '_blank', rel: 'noopener', title: 'GitHub 저장소(소스 코드)', 'aria-label': 'GitHub(새 창)', html: `${icon('code')}<span class="lbl">GitHub</span>` });
    this.docNameEl = h('span', { class: 'docname', translate: 'no' }); // 263차: 파일 이름 — 브라우저 쪽 번역이 옮기지 않게(앱 번역층은 .docname으로 건너뛴다)
    const titlebar = h(
      'header',
      { class: 'titlebar' },
      h('h1', { class: 'brand' }, h('b', {}, 'OpenCAD'), ' NC 뷰어'),
      this.docNameEl,
      h('span', { class: 'spacer' }),
      h('div', { class: 'title-actions' }, openBtn, sampleBtn, settings, toolsLink, repoLink),
    );

    // ── 보기 도구 막대 ──
    this.moreItems = {
      proj: {
        perspective: menuItem('원근 투영', 'menuitemradio', () => this.setProjection('perspective')),
        orthographic: menuItem('평행 투영', 'menuitemradio', () => this.setProjection('orthographic')),
      },
      grid: menuItem('격자', 'menuitemcheckbox', () => this.toggleGrid()),
      cube: menuItem('뷰 큐브', 'menuitemcheckbox', () => this.toggleCube()),
      axes: menuItem('좌표축', 'menuitemcheckbox', () => this.toggleAxes()),
      sim: menuItem('소재 깎기', 'menuitemcheckbox', () => void this.setSim()),
    };
    const toolbar = h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': '보기 도구' });
    const add = (key: string, el: HTMLButtonElement, run: () => void, needsDoc = true): HTMLButtonElement => {
      el.addEventListener('click', run);
      this.tools[key] = { el, needsDoc };
      toolbar.append(el);
      return el;
    };
    // 좁은 화면(휴대폰)에서는 wide-only를 숨기고 narrow-only("보기 설정" 메뉴)로 모은다(styles.css)
    const sep = (cls = ''): HTMLSpanElement => {
      const s = h('span', { class: `tb-sep ${cls}`.trim(), 'aria-hidden': 'true' });
      toolbar.append(s);
      return s;
    };
    add('fit', tbtn('fit', '전체 보기', '전체 보기 (F)'), () => this.viewer?.fit());
    toolbar.append(
      this.menu(
        'views',
        tbtn('views', '표준 뷰', '표준 뷰 (1 앞 · 2 뒤 · 3 왼쪽 · 4 오른쪽 · 5 위 · 6 아래 · 7 등각)'),
        [
          ...VIEW_MENU.map((v) => {
            const key = viewKeyOf(v);
            const b = h('button', { type: 'button', role: 'menuitem' }, h('span', {}, VIEW_LABELS[v]), key ? h('kbd', {}, key) : null);
            b.addEventListener('click', () => this.viewer?.setView(v));
            return b;
          }),
          // 304차(WCAG 2.5.1 포인터 몸짓): 손가락 확대·축소는 코어의 두 손가락 벌리기·오므리기뿐이라 한 손·스타일러스·스위치로는 할 수 없었다 —
          // 한 번 누름 길(코어 zoomBy, 대상점 쪽). 두 손가락 몸짓은 그대로, 새 도구 막대 단추 없이 휴대폰에도 있는 이 메뉴에
          h('div', { class: 'menu-sep', role: 'separator' }),
          menuItem('확대', 'menuitem', () => this.viewer?.zoomBy(0.8)),
          menuItem('축소', 'menuitem', () => this.viewer?.zoomBy(1.25)),
          // 510차(WCAG 2.5.7 끄는 동작 — STEP 501차 꼴): 아무 자리로 옮기기는 끌기·두 손가락 이동뿐이었다 — 한 번 누름 길(모형이 그쪽으로, 끌기와 같은 방향 · 화면 높이의 1/5씩)
          menuItem('모형을 왼쪽으로', 'menuitem', () => this.panBy(-0.2, 0)),
          menuItem('모형을 오른쪽으로', 'menuitem', () => this.panBy(0.2, 0)),
          menuItem('모형을 위로', 'menuitem', () => this.panBy(0, 0.2)),
          menuItem('모형을 아래로', 'menuitem', () => this.panBy(0, -0.2)),
        ],
      ),
    );
    toolbar.append(this.moreMenu());
    this.projBtn = add('proj', tbtn('perspective', '원근', '투영: 원근 ↔ 평행', 'wide-only'), () => this.setProjection(this.projection === 'perspective' ? 'orthographic' : 'perspective'));
    sep('wide-only');
    toolbar.append(
      this.menu(
        'render',
        tbtn('render', '그리기', '그리기 모드: 음영 · 음영+모서리 · 와이어프레임 · X-ray'),
        [
          ...RENDER_MODES.map(([m, label]) => {
            const b = h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': 'false' }, h('span', {}, label));
            b.addEventListener('click', () => this.setRenderMode(m));
            this.renderItems.push({ mode: m, el: b });
            return b;
          }),
          // 소재 깎기(G-code·Heidenhain 문서에만 — 도구 막대를 넓히지 않게 그리기 메뉴에)
          this.simWide[0],
          this.simWide[1],
        ],
        true,
        'wide-only',
      ),
    );
    add('grid', tbtn('grid', '격자', '바닥 격자 (F7)', 'wide-only tgl'), () => this.toggleGrid());
    add('cube', tbtn('cube', '뷰 큐브', '뷰 큐브 보이기', 'wide-only tgl'), () => this.toggleCube());
    add('axes', tbtn('axes', '좌표축', '좌표축 보이기', 'wide-only tgl'), () => this.toggleAxes());
    toolbar.append(this.sectionControl());
    sep();
    add('measure', tbtn('measure', '측정', '두 점 거리·dx·dy·dz (Esc로 지우기)'), () => this.toggleMeasure());
    add('png', tbtn('image', 'PNG 저장', '지금 화면을 PNG 그림으로 저장', 'wide-only'), () => void this.savePng());
    this.playSep = sep();
    this.playBtn = add('play', tbtn('play', '재생', '공구 경로 재생 / 멈춤 (Space)'), () => this.togglePlay());
    sep();
    add('panel', tbtn('panel', '패널', '패널 열기·닫기'), () => this.togglePanel());

    // ── 작업 영역: 3D 보기 + 시작 화면 + 패널 + 덮개 ──
    this.workspace = h('main', { class: 'workspace' });
    this.viewEl = h('div', { class: 'view', hidden: true });
    this.startError = h('div', { class: 'start-error', role: 'alert', hidden: true });
    // 306차(WCAG 1.3.1): 글머리표를 지운 목록(list-style: none)은 WebKit(Safari·iOS VoiceOver)이 목록 뜻을 빼 몇 개 중 몇째인지 듣지 못했다 — role=list를 밝힌다(모양 그대로)
    this.recentList = h('ul', { class: 'recent-list', role: 'list' });
    this.recentCard = this.buildRecent();
    this.startEl = this.buildStart();
    // 143차: 알림은 바뀌는 단계 글 칸만(덮개는 알림 영역이 아님 — role=status는 영역 전체를 읽어 「취소」 버튼 이름까지 읽혔다)
    this.busyStage = h('div', { class: 'busy-stage', role: 'status', 'aria-live': 'polite' }, '여는 중…');
    this.busyBar = h('div', { class: 'bar' });
    // 여는 파일 이름(파일 글 — 번역하지 않는다)
    this.busyName = h('div', { class: 'busy-name', translate: 'no' });
    this.busyCancel = h('button', { class: 'btn small busy-cancel', type: 'button', title: '읽기 멈추기 (Esc) — 열린 문서는 그대로 둡니다' }, '취소');
    this.busyCancel.addEventListener('click', () => this.cancelLoad());
    this.busyEl = h(
      'div',
      { class: 'busy', hidden: true },
      h('div', { class: 'busy-card' }, this.busyStage, h('div', { class: 'progress', 'aria-hidden': 'true' }, this.busyBar), h('div', { class: 'busy-foot' }, this.busyName, this.busyCancel)),
    );
    // ── 측정 띠(좁은 화면·터치에서 측정 중): 안내·결과를 크게 보이고, Esc 대신 다시 재기·끝내기 단추 ──
    this.measureText = h('div', { class: 'mb-text', 'aria-live': 'polite' });
    this.measureClear = h('button', { class: 'mb-btn', type: 'button', title: '찍은 점과 결과 지우기', html: `${icon('reset')}<span>다시 재기</span>` });
    this.measureClear.addEventListener('click', () => {
      this.viewer?.clearMeasure();
      this.refreshBar();
      this.mlock?.schedule();
    });
    const measureClose = h('button', { class: 'mb-btn icon', type: 'button', title: '측정 끝내기', 'aria-label': '측정 끝내기', html: icon('close') });
    measureClose.addEventListener('click', () => this.toggleMeasure(false));
    // 방향 잠금 단추·띠 위 알림·붙잡기 툴팁(measure-lock.ts)은 측정 도구 조각을 받으면 넣는다(installMeasure)
    this.measureActs = h('div', { class: 'mb-acts' }, this.measureClear, measureClose);
    this.measureBar = h('div', { class: 'measure-bar', role: 'group', 'aria-label': '측정', hidden: true }, this.measureText, this.measureActs);
    // 정밀 조준 십자선 층(캔버스 위, 누르기는 받지 않는다)
    this.aimLayer = h('div', { class: 'aim-layer', 'aria-hidden': 'true' });
    // 해석 판단 띠(선반 자동·소수점 없는 좌표·판별한 방언). 198차: 알림 영역이 아니다 — 새로 나온 줄의 글은 미리 붙여 둔 알림 영역(said)이 알린다(renderNotices)
    this.noticeBar = h('div', { class: 'notice-bar', hidden: true });
    this.playStrip = this.buildPlayStrip();
    // 318차(WCAG 1.3.2·2.4.3): 판단 띠는 늘 측정·재생 띠보다 위에 보인다(넓은 화면 위 끝, 좁은 화면은 아래 띠들 위로 — styles.css) — 읽는·Tab 차례도 위에서 아래로
    this.viewEl.append(this.aimLayer, this.noticeBar, this.measureBar, this.playStrip.el);
    // 알림은 3D 보기 아래쪽 띠(해석 판단·재생·측정) 위로 올린다 — 띠가 나타나거나 크기가 바뀌면 다시 잰다
    // 측정 중이면 코어 거리 글상자가 비킬 띠·뷰 큐브 자리도 다시 넘긴다(3D 보기 크기가 바뀌면 오른쪽 위 뷰 큐브가 옮는다 — measure-lock.ts coverRects)
    if (typeof ResizeObserver !== 'undefined') {
      // 247차: 앱 뿌리(창 크기 — 문서가 없어 3D 보기가 숨은 동안에도)도 보아 펼친 메뉴·단면 상자를 새 크기에 다시 놓는다(관찰자 하나 — 브라우저가 프레임마다 한 번 알림)
      const ro = (this.bandRo = new ResizeObserver(() => {
        this.liftToasts();
        this.mlock?.schedule();
        this.openMenu?.place();
      }));
      for (const el of [this.noticeBar, this.playStrip.el, this.measureBar, this.viewEl, root]) ro.observe(el);
    }
    this.workspace.append(this.viewEl, this.startEl);
    this.panel = new NcPanel(this, this.workspace);
    // 497차(W3C WAI 자습서 Headings — 단계를 건너뛰지 않음·머리글은 영역 이름): 문서 패널 맨 앞에 화면 밖 h2 — h1(앱 이름) → h2 → 묶음 h3, 화면 꼴 그대로
    this.panel.el.prepend(h('h2', { style: LIVE_HIDDEN }, '문서 패널'));
    this.workspace.append(this.busyEl);

    // ── 상태 막대 ──
    this.stMain = h('span', { class: 'st-main' });
    // 고른 것 요약의 풍선 글은 그릴 때 옮겨 넣는다(파일 글 자리 — renderStatus)
    this.stSel = h('span', { class: 'st-sel', 'data-i18n-keep': 'title' });
    this.stWarn = h('button', { class: 'st-warn', type: 'button', hidden: true, title: '해석 경고 보기(패널 정보 탭)' });
    this.stWarn.addEventListener('click', () => this.showInfoTab());
    const status = h('footer', { class: 'statusbar', 'aria-live': 'polite' }, this.stMain, this.stWarn, this.stSel);

    this.dropMask = h('div', { class: 'dropmask', hidden: true, 'aria-hidden': 'true' }, h('div', { html: `${icon('drop')}<span>놓으면 엽니다</span>` }));

    root.textContent = '';
    root.classList.add('no-doc');
    // 198차: 판단 띠·그래픽 잃음 알림 영역도 빈 채로 지금(작업 영역 밖 — 절대 자리라 #app 격자 칸을 차지하지 않는다)
    root.append(titlebar, toolbar, this.workspace, status, this.fileInput, this.dropMask, (this.said = h('div', { class: 'app-live', role: 'status', 'aria-live': 'polite', style: LIVE_HIDDEN })));
    // 156차: 알림 상자(aria-live)는 빈 채로 지금 붙여 둔다 — 첫 알림 때 상자째 붙이면 그 첫 안내를 화면 읽기 프로그램이 읽지 않을 수 있다(dom.ts toastArea)
    toastArea();
    // 208차: 알림 ✕·동작 버튼으로 마지막 알림이 빠지면 180·182차 덮개 「취소」 차례의 남는 칸으로 — 받는 첫 칸이라 읽는 중이면 「취소」(작업 영역은 inert),
    // 문서가 있으면 3D 보기, 없으면 시작 화면 열기 칸(dom.ts toast)
    const cells = (): (HTMLElement | null | undefined)[] => [this.busyCancel, this.viewer?.canvas, this.startEl.querySelector<HTMLElement>('.dropzone')];
    toastSpare(cells);
    // 309차(WCAG 2.4.1 블록 건너뛰기): 쪽 맨 앞 「본문으로 건너뛰기」 — 키보드 초점이 갈 때만 보이고(styles.css .skip-link) 누르면 제목 막대·도구 막대 칸을 지나
    // 본문 첫 칸으로(위 남는 칸 차례 — 초점을 받는 첫 칸). 화면 읽기를 쓰지 않는 키보드 사용자에게는 영역(header·main·aside·footer) 사이를 옮길 키가 없다. 주소(#)는 그대로
    const skip = h('a', { class: 'skip-link', href: '#', text: '본문으로 건너뛰기' });
    skip.addEventListener('click', (ev) => {
      ev.preventDefault();
      for (const el of cells()) {
        el?.focus();
        if (el && document.activeElement === el) return;
      }
    });
    root.prepend(skip);
    // 282차: 한 번만 할 일(oneShot)의 두 번 누름 — 둘째·셋째 click을 받지 않는 문서 듣개 하나(dom.ts)
    guardClicks();

    this.bindDrop();
    window.addEventListener('keydown', (ev) => this.onKey(ev), true);
    // Shift 방향 잠금은 코어가 잠그고 푼다(캔버스 키·onKey가 넘기는 창 키·포인터 이동의 shiftKey). 앱은 누르고 뗄 때 툴팁·상태 줄만 맞춘다
    // (캡처 단계 — 캔버스의 코어 키 듣기가 전파를 막아도 받는다). 원호 접선은 onKey가 코어보다 먼저 잠그고(shiftDown), 떼면 여기서 푼다
    for (const type of ['keydown', 'keyup'] as const)
      window.addEventListener(
        type,
        (ev) => {
          const up = type === 'keyup';
          // 279차: 키를 떼면 누르고 있기 끝(dom.ts holdLive — 되풀이 동안 1초에 한 번으로 묶던 알림 칸·저장을 다시 곧바로 넣는다)
          if (up) holdLive(false);
          if (ev.key !== 'Shift' || ev.repeat || !this.mlock) return;
          if (up) this.mlock.shiftUp();
          this.mlock.schedule();
        },
        true,
      );
    // 261차: 페이지를 떠날 때(pagehide — 뒤로·앞으로 가기로 되살릴 페이지는 멈춘 그대로 둔다(bfcache))도 같이 — 키보드(Alt+← · ⌘[)·마우스 옆 단추·손짓으로 떠나면
    // blur·keyup이 오지 않아 되살린 화면에 손을 뗀 Shift의 측정 접선 잠금과 끌기 없는 끌어 놓기 덮개가 남았다
    for (const type of ['blur', 'pagehide'] as const)
      window.addEventListener(type, () => {
        // 279차: 누른 채 떠나면(Alt+Tab — keyup이 오지 않는다) 누르고 있기 상태도 거둔다(다음 고르기는 곧바로 알림 칸에, 미룬 것은 calm이 1초 안에 마지막 것으로)
        holdLive(false);
        this.mlock?.shiftUp();
        this.mlock?.schedule();
        // 254차: 끄는 중 Alt/⌘+Tab으로 다른 창에 가면 이 창에 끌기 끝 사건이 오지 않을 수 있다 — 끌어 놓기 덮개를 걷는다(다시 들어오면 dragenter가 다시 띄운다)
        this.dropMask.hidden = true;
      });
    // 펼친 메뉴·단면 상자는 바깥을 누르거나 152차: 초점이 바깥으로 가면(Tab으로 나감 등 — 메뉴·상자와 그 버튼 밖) 닫는다.
    // 열린 채 남으면 다른 칸의 Esc를 창 키가 닫기로 먼저 가져가 초점을 그 버튼으로 옮기고, 측정 방향 잠금 화살표도 걸리지 않았다
    for (const type of ['pointerdown', 'focusin'] as const)
      document.addEventListener(type, (ev) => {
        if (this.openMenu && !this.openMenu.wrap.contains(ev.target as Node)) this.closeMenu();
        // 254차: 끝 사건을 받지 못해 남은 끌어 놓기 덮개는 끝난 뒤 첫 누름·초점에 걷는다(끄는 동안에는 포인터 사건이 오지 않는다 — 덮개는 누름을 받지 않아 눌러도 남았다)
        this.dropMask.hidden = true;
      });
    try {
      window.matchMedia(PHONE_QUERY).addEventListener('change', () => {
        // 넓은 화면 ↔ 휴대폰: 막대 단추가 바뀌므로 펼친 메뉴를 닫는다
        // 153차: 초점이 닫는 메뉴·상자(그 버튼 포함) 안이나 이 폭에서 숨는 칸(styles.css — 막대의 폭 전용 버튼, 마우스 기기의 측정 띠)에 있으면
        // HTML focus fixup이 문서로 보낸다 — 연 버튼이 이 폭에도 보이면 그리로(Esc와 같은 곳), 아니면 3D 보기로(138차). 초점이 그 밖이면 그대로
        const had = document.activeElement;
        const wrap = this.openMenu?.wrap;
        this.closeMenu();
        const gone = isPhone() ? '.toolbar .wide-only' : `.toolbar .narrow-only${this.coarse?.matches ? '' : ', .measure-bar'}`;
        const btn = wrap?.contains(had) ? wrap.querySelector('button') : null;
        if (btn && !btn.closest(gone)) btn.focus({ preventScroll: true });
        else if (btn || had?.closest(gone)) this.viewer?.canvas.focus({ preventScroll: true });
        this.viewer?.setViewCubeSize(this.cubeSizeFor());
        this.mlock?.schedule();
        // 568차: 아래 띠의 줄 차례가 휴대폰에서 다르다
        this.panel.onMeasure();
      });
      // 마우스를 잇거나 뗀 태블릿: 파일 고르기와 안내 글을 다시 맞춘다
      this.coarse?.addEventListener('change', () => {
        this.syncAccept();
        this.renderStatus();
        this.panel.onMeasure();
        // 266차: 코드 줄 높이(손가락 24·마우스 18)도 — 마우스로 만든 목록이 손가락에서 18px로 남았다
        this.panel.onPointer();
        // 314차(WCAG 2.5.6·2.4.3): 넓은 화면에서 마우스 기기가 되면(태블릿에 키보드·트랙패드를 이음 — 휴대폰 판정은 그대로라 위 듣기는 오지 않는다) 측정 띠가 숨어(styles.css)
        // 그 안 초점이 문서로 빠졌다(키보드로 처음부터 Tab) — 153차 휴대폰 ↔ 넓은 화면 바뀜과 같이 3D 보기로
        if (!this.touch && !isPhone() && document.activeElement?.closest('.measure-bar')) this.viewer?.canvas.focus({ preventScroll: true });
      });
    } catch {
      /* matchMedia가 없는 환경 */
    }
    try {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if (!this.themePicked && !readThemePref(this.storage)) this.setTheme(resolveTheme(null, this.systemDark()));
      });
    } catch {
      /* matchMedia가 없는 환경 */
    }
    // 273차(같은 앱 두 탭): 다른 탭이 바꾼 기계·읽기 설정과 깎기 공구 표·보기 설정을 따라간다 — 전에는 새로 고칠 때까지 옛 값으로 소요 시간·경고·깎기를 셈해
    // 같은 파일인데 탭마다 결과가 달랐다. 읽는 중(덮개)이면 그 읽기를 버리지 않게(다시 읽기는 loadSeq를 올린다) 건너뛴다 — 다음 바뀜에 묶음을 통째로 다시 읽는다.
    // 한 글자 단축키·패널 크기는 보기만 달라 따라가지 않는다.
    // 283차: 테마는 따라간다(다른 탭이 고른 올바른 값만 — 기억 쓰기 없음). 전에는 따라가지 않은 채 그 저장 값 때문에 시스템 테마 바뀜도 무시해 이 탭이
    // 시스템도 사용자가 고른 것도 아닌 옛 테마로 남았다 — 이제 이 탭 테마 = 저장 값 ?? 이 탭에서 고른 것 ?? 시스템(새로 고친 뒤와 같다)
    window.addEventListener('storage', (e) => {
      const t = e.key === THEME_KEY && readThemePref(this.storage);
      if (t) this.setTheme(t);
      else if (e.key !== SETTINGS_KEY) this.sim?.reread(e.key);
      else if (!this.busy) {
        this.useSettings(loadSettings());
        this.panel.refresh();
      }
    });
    // 362차: 탭에 돌아오면(bfcache 복귀도 보임으로 바뀜) 최근 문서 시각 글을 지금 기준으로 — 오늘이면 시각만 쓰는 글이라 시작 화면을 둔 채 자정을 넘겨 돌아오면
    // 어제 연 파일이 날짜 없이 「오후 3:00」(오늘 연 것처럼)으로 남았다. 줄은 다시 만들지 않는다(목록 안 초점 그대로)
    // 364차: 이어서 목록도 다시 읽는다(reloadRecent — 다른 탭이 지우거나 더한 기록, 바뀌었을 때만 다시 그림)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      this.stampRecent();
      void this.reloadRecent();
    });
    // 363차: 연결이 돌아오면 끊긴 동안 그린 늦은 조각 받기 실패 글(dom.ts failText 「인터넷 연결이 끊겨 …. 연결되면 다시 시도하십시오.」)과 버튼을 지금 연결 상태로 다시 그린다 —
    // 전에는 시작 화면 오류 칸·탭 몸통이 다른 일로 다시 그릴 때까지 끊긴 때 글로 남았다(끊긴 채 눌러 본 다시 시도면 214차 「새로 고침」이어야 할 버튼도 「다시 시도」).
    // 탭 몸통은 실패 글이 있을 때만(깎기 계산 오류 칸 sim-status 뺌). 알림 상자(8초)·워커 받기 실패 글(workerFault — 까닭이 지난 일로 맞음)은 그대로
    window.addEventListener('online', () => {
      if (this.startFail && !this.startError.hidden) this.renderStartFail();
      if (this.panel.body.querySelector('p[data-fail]:not(.sim-status)')) this.panel.refresh();
    });

    this.applyThemeUi();
    this.renderToolbar();
    this.renderStatus();
    this.exposeApi();
    this.ready = true;
    void this.renderRecent();
    void this.startFromUrl();
    // 유입 ⑤: 위챗 안 브라우저(MicroMessenger — 보기는 되지만 내려받기를 막음)면 시작 화면 맨 위에 「브라우저에서 열기」 알림 띠. 모듈(site-kit opencad-site-kit/wechat)은
    // 위챗일 때만 받는다(첫 화면 JS 밖), 다른 웹페이지에 넣은 화면(iframe)에서는 띄우지 않는다. 받지 못하면 띠 없이
    if (/MicroMessenger/i.test(navigator.userAgent) && !isFramed())
      void import('opencad-site-kit/wechat').then(
        (m) => this.showWeChat((this.weChat = m)),
        () => undefined,
      );
  }

  /** 유입 ⑤: 받은 위챗 모듈(위챗 밖이면 null)과 띠를 한 번 띄웠는지(닫았으면 언어를 바꿔도 다시 띄우지 않는다 — 저장소를 못 쓰는 탭에서도) */
  private weChat: typeof import('opencad-site-kit/wechat') | null = null;
  private weChatShown = false;

  /** 유입 ⑤: 위챗 알림 띠를 지금 화면 언어로 시작 화면 맨 위(카드 첫머리)에 넣거나 바꾼다. 이 탭에서 닫았으면(site-kit sessionStorage — null) 두지 않는다 */
  private showWeChat(m = this.weChat): void {
    if (!m) return;
    const old = this.startEl.querySelector('.opencad-wechat-notice');
    if (this.weChatShown && !old) return;
    const bar = m.weChatNotice({ lang: screenLanguage() as WeChatLanguage });
    if (!bar) {
      old?.remove();
      return;
    }
    bar.setAttribute('data-i18n-skip', '');
    if (old) old.replaceWith(bar);
    else this.startEl.firstElementChild?.prepend(bar);
    this.weChatShown = true;
  }

  // ───────────────────────── 화면 조각 ─────────────────────────

  private systemDark(): boolean {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return true;
    }
  }

  private buildStart(): HTMLDivElement {
    const open = h('button', { class: 'tbtn primary big', type: 'button', html: `${icon('open')}<span>파일 열기</span>` });
    open.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.chooseFile();
    });
    const sample = h('button', { class: 'tbtn big outline', type: 'button', html: `${icon('sample')}<span>예제 열기</span>` });
    sample.addEventListener('click', (ev) => {
      ev.stopPropagation();
      void this.openSample();
    });
    // 유입 ④-1: 파일 주소(GitHub 파일 쪽·포럼 첨부 등)로 열기 — 파일 열기·예제 곁에 작게(주소 칸 상자 — openAddress)
    const address = h('button', { class: 'tbtn outline', type: 'button', html: `${icon('link')}<span>주소로 열기</span>` });
    address.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.openAddress();
    });
    const zone = h(
      'div',
      // 228차(WCAG 2.5.3): 이름은 보이는 제목, 풀이 줄은 설명 — 제목·풀이 둘씩(마우스·손가락)을 한 칸씩 감싸 가리키면 그 안 CSS로 숨은 마디는 이름 계산이 건너뛰어
      // 지금 보이는 하나만 든다. 전 이름(aria-label)은 보이는 제목을 다섯 언어 모두 품지 않아 보이는 글로 부를 수 없었다(183차 설계 결정 — 새 글·JS 없이 비킴)
      { class: 'dropzone', role: 'button', tabindex: 0, 'aria-labelledby': 'dz-name', 'aria-describedby': 'dz-desc' },
      h('div', { class: 'dz-icon', html: icon('drop') }),
      // 손가락 기기에는 끌어다 놓기가 없으니 고르기 안내로(styles.css fine-only·coarse-only). 감싼 칸은 여백·테두리 없는 블록이라 보이는 꼴은 같다
      h('div', { id: 'dz-name' }, h('p', { class: 'dz-title fine-only' }, 'NC 파일을 여기에 끌어다 놓으십시오'), h('p', { class: 'dz-title coarse-only' }, 'NC 파일을 골라 여십시오')),
      h(
        'div',
        { id: 'dz-desc' },
        h('p', { class: 'dz-sub fine-only' }, '창 어디에 놓아도 열립니다. 주 프로그램과 부프로그램 파일을 함께 놓으면 한 작업으로 읽습니다.'),
        h('p', { class: 'dz-sub coarse-only' }, '주 프로그램과 부프로그램 파일을 함께 고르면 한 작업으로 읽습니다.'),
      ),
      h('div', { class: 'dz-actions' }, open, sample, address),
    );
    zone.addEventListener('click', () => this.chooseFile());
    zone.addEventListener('keydown', (ev) => {
      // 256차: 칸 자신의 키만 — 안에 든 「파일 열기」·「예제 열기」 버튼의 Enter·Space는 그 버튼 몫(전에는 예제 열기에서 눌러도 막고 고르기 창을 띄웠다).
      // 누르고 있는 되풀이는 막기만(고르기 창을 거듭 부르지 않게)
      if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === zone) {
        ev.preventDefault();
        if (!ev.repeat) this.chooseFile();
      }
    });
    const fmt = (name: string, exts: string[], note: string): HTMLElement =>
      h('div', { class: 'fmt' }, h('dt', {}, name), h('dd', {}, h('span', { class: 'exts' }, extensionList(exts)), h('span', { class: 'note' }, note)));
    return h(
      'div',
      { class: 'start' },
      h(
        'div',
        { class: 'start-card' },
        h('h2', {}, 'NC 프로그램을 3D 공구 경로로 봅니다'),
        h('p', { class: 'lead' }, 'G-code·Heidenhain 대화식·woodWOP MPR·WangShi PGI·XML 파일을 열면 공구 경로를 돌려 보고, 코드 줄과 이동을 함께 짚고, 가공 순서를 재생할 수 있습니다.'),
        zone,
        this.startError,
        this.recentCard,
        h(
          'dl',
          { class: 'formats', 'aria-label': '지원 형식' },
          fmt('G-code', GCODE_EXTENSIONS, 'ISO·Fanuc·LinuxCNC·GRBL·Mach3 형식 자동 판별, 원호·나선, 고정 사이클, 부프로그램, 변수, 좌표 회전·배율·거울, 반경 보정 경로·선반·회전축(선택)'),
          fmt('Heidenhain 대화식', HEIDENHAIN_EXTENSIONS, 'BLK FORM 공작물, TOOL CALL, L·C·CR·CT·FK, 드릴·포켓 사이클, Q 변수'),
          fmt('woodWOP MPR', MPR_EXTENSIONS, '판, 수직·수평 드릴, 윤곽 가공, 홈, 포켓, 엣지 밴딩, 변수'),
          fmt('WangShi PGI · XML', [...PGI_EXTENSIONS, ...XML_EXTENSIONS], '판·외곽선, 여섯 면 구멍, 도어 컵, 톱 홈, 사각·원형 포켓, 경로(bulge 호), 변수'),
        ),
        h('p', { class: 'privacy', html: `${icon('lock')}<span><b>파일은 이 브라우저 밖으로 나가지 않습니다.</b> 서버로 올리지 않고 이 기기 안에서 읽습니다. 주소로 연 파일은 그 사이트에서 이 브라우저로 바로 받습니다.</span>` }),
        h('p', { class: 'keys fine-only' }, '키: F 전체 보기 · 1~7 표준 뷰 · F7 격자 · Space 재생/멈춤 · Enter 가상 커서 · Esc 고른 것 지우기 · Shift 측정 중 방향 잠금 · Ctrl+O 열기'),
        h('p', { class: 'keys coarse-only' }, '한 손가락 끌기 회전 · 두 손가락 이동·확대 · 측정 중 길게 누르면 정밀 조준'),
        // 시작 페이지 안내(site/start-guide.html — 예제로 따라 하기·결과 읽는 법·자주 보는 알림): 빌드가 최초 HTML에 넣은 절을 앱을 세우기 전에 카드 끝으로 옮긴다
        // (언어 쪽은 이미 그 언어, 언어를 바꾸면 화면 번역층이 원문을 거꾸로 찾아 옮긴다). 없으면(시험·개발) 빈 자리
        document.getElementById('start-guide'),
      ),
    );
  }

  /**
   * 시작 화면의 최근 문서 카드(목록은 renderRecent가 채운다. 비어 있으면 숨긴다).
   * 321차(WCAG 2.2.6): 최근 문서는 브라우저가 사이트 자료를 지우면(비공개 창 닫음·Safari 7일·저장 공간 압박) 말없이 사라지고 카드는 비면 숨어 까닭도 없었다 —
   * 안내 아래 문단 하나로 미리 알린다(persist()는 Firefox 권한 물음이라 부르지 않는다 — 누를 칸이 없음)
   */
  private buildRecent(): HTMLElement {
    const clear = h('button', { class: 'tbtn outline recent-clear', type: 'button', title: '최근 문서 목록을 모두 지웁니다(원래 파일은 그대로)' }, '모두 지우기');
    clear.addEventListener('click', () => void this.clearRecent());
    return h(
      'section',
      { class: 'recent', 'aria-labelledby': 'recent-title', hidden: true },
      h('div', { class: 'recent-head' }, h('h3', { id: 'recent-title' }, '최근 문서'), clear),
      this.recentList,
      h('p', { class: 'recent-note' }, '최근 문서는 이 기기의 이 브라우저에만 저장하며 서버로 보내지 않습니다.'),
      h('p', { class: 'recent-note' }, '브라우저가 사이트 자료를 지우면 사라집니다(비공개 창을 닫을 때, Safari에서 7일 동안 열지 않을 때).'),
    );
  }

  /** 최근 문서 목록을 다시 그린다(새것이 먼저 — got은 막 읽은 목록). 비었거나 저장소를 못 쓰면 카드를 숨긴다 */
  async renderRecent(got?: RecentEntry[]): Promise<void> {
    const seq = ++this.recentSeq;
    const list = got ?? (await this.recent.list());
    if (seq !== this.recentSeq) return;
    this.recentMetas = [];
    this.recentList.replaceChildren(...list.map((e) => this.recentRow(e)));
    this.recentCard.hidden = !list.length;
    this.stampRecent();
  }

  /** 최근 문서 줄의 크기·시각 글을 지금·화면 언어 기준으로 쓴다(그릴 때·362차 탭에 돌아올 때 — 줄은 그대로) */
  private stampRecent(): void {
    const now = Date.now();
    // 264차: 시각 꼴은 번역층이 정한 화면 언어(브라우저 쪽 번역이 바꾸는 <html lang>이면 translate="no" 칸이라 그 언어 꼴이 그대로 남았다)
    const lang = screenLanguage();
    for (const [el, e] of this.recentMetas) el.textContent = `${formatBytes(e.size)} · ${formatRecentTime(e.time, now, lang)}`;
  }

  /**
   * 364차(여러 탭): 탭에 돌아오면 목록을 다시 읽는다 — 다른 탭이 지우거나(모두 지우기·✕) 더하거나 다시 연 기록이 있으면(id·시각·파일 수가 다름) 다시 그리고
   * (초점은 그 줄의 기록을 따라 — redrawRecent), 같으면 362차대로 줄을 그대로 둔다. 못 읽으면(잠깐의 실패 — tryList null) 보이던 목록을 둔다.
   * 전에는 새로 고칠 때까지 지운 파일 이름이 남아 누르면 붉은 「…찾지 못해 최근 문서에서 지웠습니다.」였고 더한 기록은 보이지 않았다
   */
  private async reloadRecent(): Promise<void> {
    const seq = this.recentSeq;
    const list = await this.recent.tryList();
    const key = (l: readonly RecentEntry[]): string => JSON.stringify(l.map((e) => [e.id, e.time, e.files]));
    if (seq !== this.recentSeq || !list || key(list) === key(this.recentMetas.map(([, e]) => e))) return;
    await this.redrawRecent(document.activeElement?.closest('.recent-del') ? '.recent-del' : '.recent-open', list);
  }

  private recentRow(e: RecentEntry): HTMLLIElement {
    // 파일 이름·크기·시각은 문서 자료라 번역하지 않는다(translate="no"). 크기·시각 글은 stampRecent가 쓴다
    const meta = h('span', { class: 'recent-meta', translate: 'no' });
    this.recentMetas.push([meta, e]);
    const open = h(
      'button',
      { class: 'recent-open', type: 'button', id: `recent-${++recentRowSeq}` },
      // 260차: 이름 칸은 말줄임 — 전체 이름을 풍선 글로(번역층은 translate=no 칸을 건너뛴다)
      h('span', { class: 'recent-name', translate: 'no', title: e.name }, e.name),
      // 여러 파일 작업이면 파일 수(번역되는 글), 크기·시각은 화면 언어 형식 그대로.
      // 287차: 2 이상의 정수만 — 저장소에서 받은 값이라 손으로 고친·다른 꼴 값(Infinity·음수·글·객체)이 「파일 Infinity개 작업」으로 보였다(항목은 그대로 보인다)
      // 342차: 파일 수는 셈 수 꼴(fmtInt — 화면 언어 천 단위, 정보 탭·판단 띠 「작업 파일 N개」와 같은 글)
      Number.isSafeInteger(e.files) && e.files! > 1 ? h('span', { class: 'recent-files' }, `파일 ${fmtInt(e.files!)}개 작업`) : null,
      meta,
    );
    open.addEventListener('click', () => void this.openRecent(e));
    // 파일 이름 자리를 지켜 옮겨 넣는다(언어를 바꾸면 다시 그린다).
    // 302차(WCAG 2.4.6): 같은 이름·다른 크기 항목(고쳐 다시 연 같은 프로그램)이면 ✕ 이름이 같아 무엇을 지우는지 몰랐다 — 설명이 같은 줄 「열기」(이름·크기·시각)
    const label = mixText(mix`최근 문서에서 ${fileText(e.name)} 지우기`);
    const del = h('button', { class: 'recent-del', type: 'button', title: label, 'aria-label': label, 'aria-describedby': open.id, 'data-i18n-keep': 'title aria-label', html: icon('close') });
    del.addEventListener('click', () => void this.removeRecent(e));
    return h('li', { class: 'recent-item' }, open, del);
  }

  /** 펼침 메뉴(표준 뷰·그리기 모드·보기 설정). entries에는 단추와 구분선(.menu-sep)을 섞어 넣는다 */
  private menu(key: string, button: HTMLButtonElement, entries: HTMLElement[], needsDoc = true, cls = ''): HTMLElement {
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.insertAdjacentHTML('beforeend', `<span class="caret">${icon('chevron')}</span>`);
    const items = entries.filter((e): e is HTMLButtonElement => e.tagName === 'BUTTON');
    const list = h('div', { class: 'menu', role: 'menu', hidden: true });
    list.append(...entries);
    const wrap = h('div', { class: `menu-wrap ${cls}`.trim() }, button, list);
    const close = () => {
      list.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      if (this.openMenu?.wrap === wrap) this.openMenu = null;
    };
    // 화면 오른쪽 밖으로 나가지 않게, 아래가 모자라면(휴대폰 가로 등) 메뉴 안에서 굴린다. 247차: 연 채 창 크기가 바뀌면(휴대폰을 돌림 — 세로·가로가 모두
    // 휴대폰이라 PHONE_QUERY가 닫지 않는다, 창 크기·화면 나누기) bandRo가 다시 부른다(전에는 연 때 잰 자리 그대로 아래가 잘리거나 오른쪽 밖). 메뉴 안을 굴린 자리는 지킨다
    const place = (): void => {
      const s = list.scrollTop;
      list.style.left = '0px';
      list.style.maxHeight = '';
      const r = list.getBoundingClientRect();
      const vp = viewportSize();
      const over = r.right - (vp.width - 8);
      if (over > 0) list.style.left = `${-over}px`;
      if (r.bottom > vp.height - 8) list.style.maxHeight = `${Math.max(120, vp.height - r.top - 8)}px`;
      list.scrollTop = s;
    };
    button.addEventListener('click', () => {
      // 343차(WCAG 2.4.3): 열린 채 연 버튼을 다시 눌러 닫으면 — 누름에 버튼 초점을 주지 않는 브라우저(사파리·맥 파이어폭스)는 초점이 숨는 항목에 남아
      // 문서로 빠졌다. Esc·항목 누름처럼 초점이 메뉴 안이었으면 이 버튼으로(closeMenu back — 209차)
      if (!list.hidden) {
        this.closeMenu(true);
        return;
      }
      this.closeMenu();
      list.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      this.openMenu = { wrap, close, place };
      place();
      // 고른 하나(radio)에 초점 — 171차: 켜고 끄는 항목(checkbox)은 빼서 설정 메뉴는 켜 둔 한 글자 단축키 항목이 아닌 첫 항목에서 연다(다른 메뉴는 radio가 앞이라 그대로)
      const checked = list.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]');
      (checked ?? items[0])?.focus();
    });
    list.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement).closest('button')) {
        close();
        button.focus({ preventScroll: true });
        // 282차: 두 번 누름의 둘째 click은 닫힌 메뉴 밑 칸(휴대폰 시작 화면의 열기 칸·최근 문서 ✕ 등)에 닿는다 — 받지 않는다
        oneShot();
      }
    });
    list.addEventListener('keydown', (ev) => {
      // 151차 APG Menu: Tab·Shift+Tab은 메뉴를 닫는다(기본 동작은 막지 않음 — 닫힌 항목은 초점 차례에서 빠져 다음 칸·메뉴 버튼으로 간다)
      if (ev.key === 'Tab') return close();
      // 숨긴 항목(문서에 따라 — 소재 깎기)은 건너뛴다
      const shown = items.filter((b) => !b.hidden);
      const n = shown.length;
      const i = shown.indexOf(document.activeElement as HTMLButtonElement);
      // ↓↑는 끝에서 둘레를 돌고, 151차: Home·End는 처음·끝 항목(창 키 onKey는 이 둘을 흘려보낸다)
      const j = ev.key === 'ArrowDown' ? (i + 1) % n : ev.key === 'ArrowUp' ? (i + n - 1) % n : ev.key === 'Home' ? 0 : ev.key === 'End' ? n - 1 : -1;
      if (j < 0) return;
      ev.preventDefault();
      shown[j]?.focus();
    });
    this.tools[key] = { el: button, needsDoc };
    return wrap;
  }

  /**
   * 열린 메뉴·단면 상자를 닫는다. 209차(WCAG 2.4.3): back이면 초점이 닫는 메뉴·상자(그 버튼 포함) 안이었을 때만 그 버튼으로(Esc·206차와 같은 곳) — 열기 길(openBuffer·openRecent)이 닫으면
   * 메뉴 항목에서 Ctrl+O로 고른 파일·상자 안에서 끌어 놓은 파일이 열리지 않거나 취소될 때 숨은 칸의 초점이 문서로 빠졌다. 열리면 새 문서가 3D 보기로 옮긴다(setDoc)
   */
  private closeMenu(back = false): void {
    const w = this.openMenu?.wrap;
    const btn = back && w?.contains(document.activeElement) ? w.querySelector('button') : null;
    this.openMenu?.close();
    this.openMenu = null;
    // 343차: 돌려주는 초점은 굴리지 않는다(preventScroll — 연 버튼은 방금 누른 자리, 알림·덮개·단축키 창과 같은 꼴)
    btn?.focus({ preventScroll: true });
  }

  /** 257차 Esc·275차 뒤로 단추(닫기 요청 — openMenu): 열린 메뉴·단면 상자를 닫고 그 버튼에 초점(초점이 어디 있었든) */
  private escMenu(): void {
    const btn = this.openMenu?.wrap.querySelector('button');
    this.closeMenu();
    btn?.focus({ preventScroll: true });
  }

  /**
   * 좁은 화면의 "보기 설정" 메뉴: 넓은 화면 도구 막대에만 있는 투영·그리기 모드·격자·뷰 큐브·좌표축·PNG 저장.
   * 318차(WCAG 3.2.3 일관된 차례): 옮겨 담는 명령은 넓은 화면 차례 그대로 — 소재 깎기는 넓은 화면 그리기 메뉴 안(격자 앞)이라 켜고 끄는 무리의 처음에
   */
  private moreMenu(): HTMLElement {
    const line = (): HTMLDivElement => h('div', { class: 'menu-sep', role: 'separator' });
    const m = this.moreItems;
    const render = RENDER_MODES.map(([mode, label]) => {
      const el = menuItem(label, 'menuitemradio', () => this.setRenderMode(mode));
      this.renderItems.push({ mode, el });
      return el;
    });
    return this.menu(
      'more',
      tbtn('sliders', '보기 설정', '보기 설정'),
      [m.proj.perspective, m.proj.orthographic, line(), ...render, line(), m.sim, m.grid, m.cube, m.axes, line(), menuItem('PNG 저장', 'menuitem', () => void this.savePng())],
      true,
      'narrow-only',
    );
  }

  /** 단면 보기 펼침 상자: 축(끔·X·Y·Z), 위치 슬라이더, 뒤집기 */
  private sectionControl(): HTMLElement {
    const btn = tbtn('section', '단면', '단면 보기: 자를 축(X·Y·Z)·위치·뒤집기');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    btn.insertAdjacentHTML('beforeend', `<span class="caret">${icon('chevron')}</span>`);
    const axes = ([null, 'x', 'y', 'z'] as const).map((axis) => {
      const el = h('button', { type: 'button', class: 'seg', 'aria-pressed': 'false', title: axis ? `${axis.toUpperCase()}축에 수직인 평면으로 자르기` : '단면 끄기' }, axis ? axis.toUpperCase() : '끔');
      el.addEventListener('click', () => this.setSectionAxis(axis));
      return { axis, el };
    });
    const range = h('input', { type: 'range', min: 0, max: 1000, step: 1, value: 500, 'aria-label': '단면 위치', disabled: true });
    // 단추·슬라이더·손잡이는 뷰어의 onSectionChange 알림 하나로 맞춘다
    range.addEventListener('input', () => this.viewer?.setSectionPosition(Number(range.value) / 1000));
    const flip = h('button', { type: 'button', class: 'btn small', 'aria-pressed': 'false', title: '잘라 내는 쪽 뒤집기', disabled: true }, '뒤집기');
    flip.addEventListener('click', () => this.viewer?.flipSection());
    const val = h('span', { class: 'sec-val' });
    const panel = h(
      'div',
      { class: 'sec-pop', role: 'dialog', 'aria-label': '단면 보기', hidden: true },
      h('div', { class: 'seg-row', role: 'group', 'aria-label': '자를 축' }, ...axes.map((a) => a.el)),
      h('div', { class: 'sec-row' }, range),
      h('div', { class: 'sec-row' }, val, flip),
    );
    const wrap = h('div', { class: 'menu-wrap' }, btn, panel);
    const close = (): void => {
      panel.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      if (this.openMenu?.wrap === wrap) this.openMenu = null;
    };
    // 화면 밖으로 나가지 않게(휴대폰 폭). 247차: 연 채 창 크기가 바뀌면 다시(메뉴 place와 같다)
    const place = (): void => {
      panel.style.left = '0px';
      const r = panel.getBoundingClientRect();
      const over = r.right - (viewportSize().width - 8);
      if (over > 0) panel.style.left = `${-Math.min(over, r.left - 8)}px`;
    };
    btn.addEventListener('click', () => {
      // 343차: 다시 눌러 닫으면 초점이 상자 안이었을 때 이 버튼으로(메뉴와 같은 closeMenu back)
      if (!panel.hidden) return this.closeMenu(true);
      this.closeMenu();
      panel.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      this.openMenu = { wrap, close, place };
      place();
      (axes.find((a) => a.el.getAttribute('aria-pressed') === 'true') ?? axes[0])!.el.focus();
    });
    this.tools.section = { el: btn, needsDoc: true };
    this.sec = { btn, axes, range, flip, val };
    return wrap;
  }

  /** 단면 축 고르기(null = 끄기). 같은 축이면 위치를 지킨다 */
  setSectionAxis(axis: SectionAxis | null, t?: number, flip?: boolean): void {
    const v = this.viewer;
    if (!v) return;
    if (!axis) v.setSection(null);
    else {
      // 214차: 단면을 켤 때(손잡이가 필요한 때 — 축 고르기 누름마다 한 번, 범위 막대·손잡이 끌기·카메라 알림에는 걸지 않음)에도 받지 못한 3D 보기 띠를 조용히 다시 받는다(uiRetry).
      // 받으면 attach가 지금 켠 단면 자리에 손잡이를 놓는다(아래 setSectionAxis가 같은 차례에 단면을 켠다)
      this.uiRetry?.(true);
      const cur = v.section;
      v.setSectionAxis(axis, t ?? (cur && cur.axis === axis ? cur.t : 0.5), flip === undefined ? {} : { flip });
    }
  }

  /** 단면 UI(단추·슬라이더·값·손잡이)를 뷰어 상태에 맞춘다 — onSectionChange 알림(새 문서에서 꺼짐·손잡이 끌기 포함)에서 부른다 */
  private renderSection(s: SectionState | null = this.viewer?.section ?? null): void {
    const e = this.sec;
    if (!e) return;
    for (const a of e.axes) a.el.setAttribute('aria-pressed', String(s ? s.axis === a.axis : a.axis === null));
    e.range.disabled = !s;
    // 485차: 꺼지면(새 문서에서 꺼짐 포함) 막힌 막대를 다시 켤 자리(만들 때 값 — 축 단추는 코어 지금 값이 없으면 가운데로 켠다)로 — 전에는 앞 파일 단면 자리에 남아
    // 다음 파일의 꺼진 막대가 그 자리를 보이다가 축을 누르면 가운데로 켜졌다
    e.range.value = s ? String(Math.round(Math.max(0, Math.min(1, s.t)) * 1000)) : e.range.defaultValue;
    e.flip.disabled = !s;
    e.flip.setAttribute('aria-pressed', String(!!s?.flip));
    const u = this.doc?.scene.units === 'inch' ? 'in' : this.doc?.scene.units === 'mm' ? 'mm' : '';
    const pos = s ? `${fmtNum(s.position)}${u ? ` ${u}` : ''}` : '';
    e.val.textContent = s ? `${s.axis ? s.axis.toUpperCase() : '평면'} = ${pos}${s.flip ? ' (뒤집음)' : ''}` : '꺼짐';
    // 140차: 0~1000 막대가 수 대신 그 자리를 읽게 값 글의 축·위치를(패널 재생 막대 꼴). 번역층이 옮기지 않는 속성이라 낱말(평면·뒤집음)은 빼고
    // 꺼지면(막대 막힘) 뺀다 — 뒤집음은 뒤집기 버튼 눌림이 알린다
    if (s) e.range.setAttribute('aria-valuetext', s.axis ? `${s.axis.toUpperCase()} = ${pos}` : pos);
    else e.range.removeAttribute('aria-valuetext');
    e.btn.setAttribute('aria-pressed', String(!!s));
    this.placeSecHandle();
  }

  /** 화면 위 단면 손잡이: 장면 가운데를 평면에 내린 점에 두고, 화살표는 잘라 내는 쪽을 가리킨다 */
  private placeSecHandle(): void {
    const el = this.secHandle;
    if (!el) return;
    const v = this.viewer;
    const hd = v?.section ? v.sectionHandle() : null;
    el.hidden = !hd;
    if (!hd) return;
    el.style.transform = `translate(${hd.x}px, ${hd.y}px)`;
    const arrow = Math.hypot(hd.dx, hd.dy) > 0.2;
    el.classList.toggle('no-dir', !arrow);
    if (arrow) el.style.setProperty('--sec-dir', `${Math.atan2(hd.dy, hd.dx)}rad`);
  }

  // ───────────────────────── 열기 ─────────────────────────

  /** 파일 고르기. add = 열린 작업에 더할 파일(부프로그램 등) */
  chooseFile(add = false): void {
    // 282차: 두 번 누름이면 고르기 창을 거듭 불렀다(크롬은 고르기를 줄에 둬 고른 뒤 또 띄운다) — 둘째·셋째 click은 받지 않는다(dom.ts oneShot)
    oneShot();
    this.pickAdd = add;
    this.fileInput.click();
  }

  /** 고른 파일 읽기: 모르는 확장자의 이진 파일·읽지 못한 파일은 빼고 이유를 모은다 */
  private async readFiles(
    files: File[],
  ): Promise<{ ok: { file: File; buf: ArrayBuffer }[]; bad: string[]; bin: string[]; why?: [string, unknown]; whys: [string, unknown][] }> {
    const ok: { file: File; buf: ArrayBuffer }[] = [];
    const bad: string[] = [];
    // 473차: 이진으로 뺀 파일(「읽지 않은 파일」 알림의 까닭 — unreadWhy)
    const bin: string[] = [];
    // 253차: 읽지 못한 파일과 그 까닭(메모리 부족 등 — 모두 못 읽었으면 「이진 자료」가 아니라 처음 것의 읽기 실패 글로)
    // 479차: 처음 것만이 아니라 던진 파일마다 모은다(「읽지 않은 파일」 알림 — 둘째 파일의 다른 까닭이 사라졌다)
    const whys: [string, unknown][] = [];
    for (const f of files) {
      try {
        if (!isNcFileName(f.name) && looksBinary(new Uint8Array(await f.slice(0, 4096).arrayBuffer()))) {
          bad.push(f.name);
          bin.push(f.name);
          continue;
        }
        ok.push({ file: f, buf: await f.arrayBuffer() });
      } catch (e) {
        bad.push(f.name);
        whys.push([f.name, e]);
      }
    }
    return { ok, bad, bin, why: whys[0], whys };
  }

  /**
   * 473차: 「읽지 않은 파일: …」 알림 뒤에 붙일 까닭 — 253차까지 이름뿐이라 왜 빠졌는지 알 수 없었다(파일 더하기는 모두 못 읽어도 그것뿐).
   * 파일 하나 열기와 같은 원문으로: 이진으로 뺀 파일은 이진 글, 읽다 던진 파일은 읽기 실패 글(새 원문 0 — 여러 파일 열기·파일 더하기가 함께 씀)
   * 479차: 읽다 던진 파일마다 한 줄(전에는 처음 것만 — 나머지는 이름만)
   */
  private unreadWhy(bin: string[], whys: [string, unknown][]): (string | Node)[] {
    const out: (string | Node)[] = [];
    if (bin.length) out.push(' ', mixSpan(mix`${fileList(bin)}: ${BINARY_MESSAGE}`));
    for (const why of whys) out.push(' ', mixSpan(mix`${fileText(why[0])}: 파일을 읽지 못했습니다(${errorParts(why[1])}).`));
    return out;
  }

  /**
   * 여러 파일을 한 작업으로 연다: 주 프로그램(다른 파일이 부르지 않고 M30으로 끝나는 파일 — 정보 탭에서 바꾼다) 뒤에
   * 나머지 파일을 잇고, M98·G65 P·CALL PGM·Siemens 이름 부르기를 함께 연 파일에서 찾는다. 최근 문서에는 이은 글을 둔다
   */
  async openFiles(files: File[]): Promise<boolean> {
    if (files.length === 1) return this.openFile(files[0]!);
    const attempt = beginOpen('local', files[0]!.name.split('.').pop() ?? 'other');
    // 239차: 읽는 사이(덮개 없음) 다른 열기가 시작했거나 Esc로 멈췄으면 버린다(openRecent 꼴) — 늦게 끝난 읽기가 새 열기를 버리고 이 작업을 열었다
    const seq = this.loadSeq;
    // 245차: 읽는 사이 뒤 열기가 시작했으면 먼저 읽혀도 버린다(openTurn — 마지막에 시작한 열기가 이김)
    const turn = ++this.openTurn;
    const { ok, bad, bin, why, whys } = await this.readFiles(files);
    if (seq !== this.loadSeq || turn !== this.openTurn) return false;
    if (!ok.length) {
      // 253차: 읽다 던졌으면 파일 열기와 같은 글(전에는 메모리 부족·읽기 실패도 「글 파일이 아닌 이진 자료로 보입니다」)
      this.showError(why ? mix`${fileText(why[0])}: 파일을 읽지 못했습니다(${errorParts(why[1])}).` : mix`${fileList(bad)}: ${BINARY_MESSAGE}`);
      attempt.error(why ? 'read_error' : 'unsupported');
      return false;
    }
    // 473차: 일부만 못 읽으면 이름 뒤에 까닭(이진·읽기 실패 — unreadWhy; 479차: 던진 파일마다)
    if (bad.length) toast([mixSpan(mix`읽지 않은 파일: ${fileList(bad)}`), ...this.unreadWhy(bin, whys)], 'info', 6000);
    const [first, ...rest] = ok;
    const opened = await this.openBuffer(
      first!.file.name,
      first!.buf,
      {},
      attempt,
      rest.map((f) => ({ name: f.file.name, bytes: f.buf })),
    );
    if (opened) this.rememberDoc(ok.map((f) => f.file));
    return opened;
  }

  /** 열린 작업(또는 파일 하나)에 파일을 더해 다시 잇는다 — 주 프로그램은 그대로, 같은 이름은 새 파일로 바꾼다 */
  async addFiles(files: File[]): Promise<boolean> {
    const d = this.doc;
    if (!d?.nc) return this.openFiles(files);
    const attempt = beginOpen('local', files[0]?.name.split('.').pop() ?? 'other');
    // 239차: 읽는 사이 다른 열기·Esc가 있었으면 버린다 — 잡아 둔 d(옛 문서)에 더해 다시 열어 새 문서를 옛 문서로 바꿨다
    const seq = this.loadSeq;
    // 245차: 읽는 사이 뒤 열기가 시작했으면 먼저 읽혀도 버린다(openTurn)
    const turn = ++this.openTurn;
    const { ok, bad, bin, whys } = await this.readFiles(files);
    if (seq !== this.loadSeq || turn !== this.openTurn) return false;
    // 473차: 모두·일부 못 읽으면 이름 뒤에 까닭(전에는 이름뿐 — 모두 못 읽어도 그것뿐이었다; 479차: 던진 파일마다)
    if (bad.length) toast([mixSpan(mix`읽지 않은 파일: ${fileList(bad)}`), ...this.unreadWhy(bin, whys)], 'info', 6000);
    if (!ok.length) {
      attempt.error('unsupported');
      return false;
    }
    let copy: ArrayBuffer;
    try {
      copy = d.nc.source.bytes.slice().buffer as ArrayBuffer;
    } catch (e) {
      // 274차: 열린 문서 사본(큰 문서는 메모리가 모자랄 수 있다)이 던지면 열기 실패 글로 — 전에는 그 거절이 버려져(파일 칸 void) 더하기가 아무 일 없이 끝났다
      this.showError(mix`${fileText(d.name)}: ${errorParts(e, true, true)}`);
      attempt.error('read_error');
      return false;
    }
    const opened = await this.openBuffer(
      d.name,
      copy,
      { ...d.ncOptions, jobMain: d.name },
      attempt,
      ok.map((f) => ({ name: f.file.name, bytes: f.buf })),
    );
    if (opened) this.rememberDoc([]);
    return opened;
  }

  /**
   * 연 문서를 최근 문서에 둔다: 여러 파일 작업이면 이은 글(다시 열면 같은 작업으로 읽힌다 — 목록에 파일 수를 보인다),
   * 파일 하나만 열렸으면(나머지는 형식이 달라 잇지 않음) 고른 파일 가운데 그 파일 그대로
   */
  private rememberDoc(files: File[]): void {
    const d = this.doc;
    if (!d) return;
    const job = d.job;
    const file = files.find((f) => f.name.replace(/^.*[\\/]/, '') === d.name);
    let saved: Promise<boolean> | null = null;
    // 274차: 이은 글 사본(메모리)이 던지면 최근 문서에만 빠진다(저장 실패와 같은 조용한 몫 — 문서는 열렸다). 전에는 openFiles가 거절해 넣은 페이지(embed)가 연 작업을 실패로 받았다
    try {
      if (d.nc && job && job.files.length > 1) saved = this.recent.add(d.name, d.nc.source.bytes.slice().buffer as ArrayBuffer, Date.now(), job.files.length);
      else if (file) {
        saved = this.recent.add(file.name, file);
        // 520차: 함께 고른 나머지를 잇지 않아 파일 하나로 열렸으면 그 파일이 원본(파일 하나 열기·최근 문서처럼 「공유용 HTML로 저장」) — 전에는 단추가 없었다
        d.original ??= file;
        this.panel.refresh();
      }
    } catch {
      /* 위 */
    }
    void saved?.then((ok) => {
      if (ok) void this.renderRecent();
    });
  }

  async openFile(f: File): Promise<boolean> {
    const attempt = beginOpen('local', f.name.split('.').pop() ?? 'other');
    // 239차: 읽는 사이(덮개 없음 — 큰 파일은 오래) 다른 열기가 시작했거나 Esc로 멈췄으면 버린다(openRecent 꼴) — 늦게 끝난 읽기가 새 열기를 버리고 이 파일을 열었다
    const seq = this.loadSeq;
    // 245차: 읽는 사이 뒤 열기가 시작했으면 먼저 읽혀도 버린다(openTurn — 마지막에 고른 파일이 이김)
    const turn = ++this.openTurn;
    let buf: ArrayBuffer;
    try {
      // 손가락 기기는 확장자로 거르지 않아(사진·동영상도 고를 수 있다) 모르는 확장자는 앞부분만 먼저 보고 이진 파일을 막는다
      if (!isNcFileName(f.name) && looksBinary(new Uint8Array(await f.slice(0, 4096).arrayBuffer()))) {
        // 472차: 읽는 사이 뒤 열기가 시작했거나 Esc로 멈췄으면 버린 열기의 실패는 알리지 않는다(새로 연 문서 위에 앞 파일의 실패 글이 떴다 — 245차 남은 일)
        if (seq !== this.loadSeq || turn !== this.openTurn) return false;
        this.showError(mix`${fileText(f.name)}: ${BINARY_MESSAGE}`);
        attempt.error('unsupported');
        return false;
      }
      buf = await f.arrayBuffer();
    } catch (e) {
      // 472차: 버린 열기의 읽기 실패도 알리지 않는다(위와 같은 견줌)
      if (seq !== this.loadSeq || turn !== this.openTurn) return false;
      this.showError(mix`${fileText(f.name)}: 파일을 읽지 못했습니다(${errorParts(e)}).`);
      attempt.error('read_error');
      return false;
    }
    if (seq !== this.loadSeq || turn !== this.openTurn) return false;
    const ok = await this.openBuffer(f.name, buf, {}, attempt, [], undefined, undefined, f);
    // 열린 파일만 최근 문서에 둔다(고른 파일 그대로 — 내용은 워커로 넘겨 비워졌다). 예제·주소로 연 파일은 두지 않는다
    if (ok)
      void this.recent.add(f.name, f).then((saved) => {
        if (saved) void this.renderRecent();
      });
    return ok;
  }

  /**
   * 최근 문서 다시 열기: 이 브라우저에 둔 내용을 읽어(덮개·취소 가능) 연다. 열리면 맨 앞으로.
   * 내용이 없으면 항목을 지우고, 잠깐 못 읽었으면(연결 끊김·메모리 부족 등) 항목을 두고 다시 해 보라고 알린다.
   * 읽는 사이 다른 파일을 열거나 취소하면 읽은 결과는 버린다.
   */
  async openRecent(e: RecentEntry): Promise<boolean> {
    // 282차: 두 번 누름의 둘째 click이 곧 뜬 덮개의 「취소」에 닿아 방금 연 읽기를 멈출 수 있었다(oneShot)
    oneShot();
    const attempt = beginOpen('local', e.name.split('.').pop() ?? 'other');
    // 245차: 읽는 사이(덮개) 덮개 밖(제목 막대 열기·예제 열기·끌어다 놓기)에서 뒤 열기가 시작했으면 먼저 읽혀도 버린다 —
    // 제 덮개를 걷고(뒤 열기는 덮개 없이 기다리다 실패할 수 있어 걷지 않으면 덮개가 남는다)
    const turn = ++this.openTurn;
    const seq = ++this.loadSeq;
    this.closeMenu(true);
    this.setBusy('최근 문서 읽는 중', 0.02, e.name);
    const r = await this.recent.read(e.id);
    if (seq !== this.loadSeq) return false;
    if (turn !== this.openTurn) {
      this.setBusy(null);
      return false;
    }
    if (r.kind !== 'ok') {
      this.setBusy(null);
      attempt.error('read_error');
      if (r.kind === 'missing') {
        this.showError(mix`${fileText(e.name)}: 이 브라우저에 저장된 내용을 찾지 못해 최근 문서에서 지웠습니다.`);
        await this.recent.remove(e.id);
        await this.redrawRecent('.recent-open');
      }
      // 253차: 메모리가 모자라 내용을 올리지 못했으면(두 글이 다르면 메모리 — errorText read) 파일 열기와 같은 글 — 전에는 「잠시 뒤 다시 눌러 보십시오」뿐이라 다시 눌러도 같았다
      else if (errorText(r.e) !== errorText(r.e, false)) this.showError(mix`${fileText(e.name)}: 파일을 읽지 못했습니다(${errorText(r.e)}).`);
      else this.showError(mix`${fileText(e.name)}: 이 브라우저에 저장된 내용을 읽지 못했습니다. 잠시 뒤 다시 눌러 보십시오.`);
      return false;
    }
    // 215차: 3D 보기 코어 조각을 받지 못하면 다시 시도는 이 열기를 처음부터(이 브라우저에 둔 내용을 다시 읽는다)
    const ok = await this.openBuffer(e.name, r.data, {}, attempt, [], () => this.openRecent(e));
    if (ok) {
      await this.recent.touch(e.id);
      await this.renderRecent();
    }
    return ok;
  }

  /** 최근 문서 한 항목 지우기(원래 파일은 그대로). 초점은 다음 항목(없으면 열기 상자)으로 */
  private async removeRecent(e: RecentEntry): Promise<void> {
    // 282차: 지우고 다시 그리면 다음 줄 ✕가 그 자리로 온다(208차 초점도) — 두 번 누름의 둘째 click이 다음 문서까지 지웠다(oneShot)
    oneShot();
    // 303차(실수 회복): 잘못 누른 ✕ 한 번이 이 브라우저에만 둔 내용을 말없이 지웠다 — 지우기 전에 읽어 두고 알림의 「되돌리기」로 그대로 다시 넣는다(undoRecent)
    const kept = await this.recent.keep([e]);
    if (await this.recent.remove(e.id)) this.undoRecent([mixSpan(mix`${fileText(e.name)}: 최근 문서에서 지웠습니다.`)], kept);
    else toast('최근 문서를 지우지 못했습니다. 잠시 뒤 다시 해 보십시오.', 'error', 5000);
    await this.redrawRecent('.recent-del');
  }

  /**
   * 최근 문서 목록을 다시 그린다 — 초점이 있던 줄이 떼어지므로 그 안이었을 때만 다음 항목(모자라면 마지막)의 같은 버튼(sel), 줄이 없으면 열기 상자로.
   * 208차: 이 브라우저에 내용이 없는 줄의 「열기」(openRecent — 그 줄을 지움)도 이 길(전에는 연 버튼째 떼어져 초점이 문서로 빠졌다, WCAG 2.4.3)
   * 364차: 초점 줄의 기록이 새 목록에 남았으면 그 줄로(탭 복귀 다시 읽기 — 다른 탭이 차례를 바꿈; got은 막 읽은 목록)
   */
  private async redrawRecent(sel: string, got?: RecentEntry[]): Promise<void> {
    const at = [...this.recentList.children].findIndex((li) => li.contains(document.activeElement));
    const id = this.recentMetas[at]?.[1].id;
    await this.renderRecent(got);
    if (at < 0) return;
    const kept = this.recentMetas.findIndex(([, e]) => e.id === id);
    const next = this.recentList.children[kept < 0 ? Math.min(at, this.recentList.children.length - 1) : kept];
    (next?.querySelector<HTMLElement>(sel) ?? this.startEl.querySelector<HTMLElement>('.dropzone'))?.focus();
  }

  private async clearRecent(): Promise<void> {
    // 303차: 지우기 전에 목록·내용을 읽어 둔다(알림의 「되돌리기」 — undoRecent)
    const kept = await this.recent.keep(await this.recent.list());
    const ok = await this.recent.clear();
    await this.renderRecent();
    if (!ok) {
      toast('최근 문서를 지우지 못했습니다. 잠시 뒤 다시 해 보십시오.', 'error', 5000);
      return;
    }
    this.startEl.querySelector<HTMLElement>('.dropzone')?.focus();
    this.undoRecent('최근 문서를 모두 지웠습니다.', kept);
  }

  /**
   * 303차(실수 회복): 최근 문서를 지운 알림 — 읽어 둔 내용이 있으면 「되돌리기」(dom.ts undoToast, 누르면 지우기 전 그대로 다시 넣고 다시 그린다), 없으면 2.5초 안내.
   * 512차: 그 알림은 24시간(전에는 10초; 되살릴 다른 길이 없어 2.2.1 — 513차부터 dom.ts UNDO_MS 하나를 세 되돌리기 알림이 함께 씀). ✕·되돌리기·알림 넷 한도로는 전처럼 닫힌다.
   * 그냥 두거나 ✕로 닫으면 지운 그대로(읽어 둔 바이트는 알림과 함께 버려진다 — 지움을 미루지 않아 다른 탭·탭을 닫은 뒤에도 지운 것은 지워져 있다)
   */
  private undoRecent(text: string | Node[], kept: [RecentEntry, ArrayBuffer][]): void {
    if (kept.length) undoToast(text, () => void this.recent.restore(kept).then(() => this.renderRecent()));
    else toast(text, 'info', 2500);
  }

  async openSample(): Promise<boolean> {
    // 282차: 두 번 누름이면 예제를 두 번 읽었다(제목 막대 버튼은 덮개 밖) — 둘째 click은 받지 않는다(oneShot)
    oneShot();
    const attempt = beginOpen('sample', 'nc');
    const again = (): Promise<boolean> => this.openSample();
    // 예제 글을 만드는 코드는 누를 때 받는다(첫 화면 JS에서 뺀다 — 54차, 오프라인 앱은 서비스 워커가 미리 담아 둔다)
    let sample: typeof import('../view/sample');
    // 239차: 예제 조각을 받는 사이 다른 열기가 시작했거나 Esc로 멈췄으면 예제를 열지 않는다(늦게 받은 예제가 새 열기를 버렸다)
    const seq = this.loadSeq;
    // 245차: 받는 사이 뒤 열기가 시작했으면 먼저 받혀도 버린다(openTurn — 「예제 열기」를 누르고 곧 파일을 놓으면 놓은 파일)
    const turn = ++this.openTurn;
    try {
      sample = await import('../view/sample');
    } catch (e) {
      // 215차: 받지 못했다(이 조각은 맨 위 곁효과 없이 받기만 해 받기 실패와 가르지 않는다) — 이름은 그 버튼 글, 다시 시도는 예제 열기를 처음부터
      // 472차: 받는 사이 뒤 열기가 시작했거나 Esc로 멈췄으면 버린 예제 열기의 받기 실패는 알리지 않는다(새로 연 문서 위에 「예제 열기」 실패·오류 칸이 떴다)
      if (seq !== this.loadSeq || turn !== this.openTurn) return false;
      this.openFailed(e, '예제 열기', again);
      attempt.error('fetch_error');
      return false;
    }
    loadDone('예제 열기');
    if (seq !== this.loadSeq || turn !== this.openTurn) return false;
    const bytes = new TextEncoder().encode(sample.ncSampleProgram());
    return this.openBuffer(sample.NC_SAMPLE_NAME, bytes.buffer as ArrayBuffer, {}, attempt, [], again, undefined, undefined, 'sample');
  }

  /**
   * G코드 사전 쪽(gcode-dictionary/)의 「재생」(?demo=<id>): 사전 자료의 고정 예제(site/gcode/demos.json — view/demos.ts)를 연다.
   * 허용 목록은 그 자료의 열쇠다 — 꼴이 맞아도 자료에 없는 id는 열지 않고 알린다. 예제 조각은 이때 받는다(첫 화면 JS에서 뺀다 — openSample과 같은 길:
   * 받는 사이 다른 열기·Esc가 있었으면 열지 않고, 받지 못하면 다시 시도를 단 실패 알림). 통계는 예제 열기(sample)와 같은 이벤트·형식은 예제 확장자
   */
  async openDemo(id: string): Promise<boolean> {
    oneShot();
    const attempt = beginOpen('sample', demoFormat(id));
    const again = (): Promise<boolean> => this.openDemo(id);
    let demos: typeof import('../view/demos');
    const seq = this.loadSeq;
    const turn = ++this.openTurn;
    try {
      demos = await import('../view/demos');
    } catch (e) {
      if (seq !== this.loadSeq || turn !== this.openTurn) return false;
      this.openFailed(e, '예제 열기', again);
      attempt.error('fetch_error');
      return false;
    }
    loadDone('예제 열기');
    if (seq !== this.loadSeq || turn !== this.openTurn) return false;
    const demo = demos.demoProgram(id);
    if (!demo) {
      attempt.error('unsupported');
      this.showError(DEMO_MISSING);
      return false;
    }
    const bytes = new TextEncoder().encode(demo.text);
    return this.openBuffer(demo.name, bytes.buffer as ArrayBuffer, {}, attempt, [], again, undefined, undefined, `demo ${id}`);
  }

  /**
   * 파일 주소에서 받아 연다(?open=·「주소로 열기」). 받을 주소·받기 설정·넘겨진 끝 주소 검사는 site-kit 공용 규칙(opencad-site-kit/open-url — 유입 ④-1):
   * 같은 사이트는 지금처럼 받고, 다른 사이트(묻는 것은 부르는 쪽 — openStartUrl)는 쿠키·보낸 쪽 주소 없이 CORS로 받는다(openUrlInit). 넘겨진 끝 주소는
   * 같은 사이트에서 시작했으면 같은 사이트만, 다른 사이트에서 시작했으면 https만(openUrlFinalAllowed — 290차 같은 출처 검사를 대신함).
   * 다른 사이트 받기가 받기 전에 TypeError로 끝나면(CORS 막힘과 연결 끊김을 가를 수 없음) 그 사이트 이름과 「원래 주소 열기」(새 창). 연 문서는 받은 주소를 쥔다(정보 탭 「링크 복사」)
   */
  async openUrl(url: string, name?: string): Promise<boolean> {
    const target = resolveOpenUrl(url, location.href);
    if (!target.ok) {
      this.showError(openRefusalText(target.reason));
      return false;
    }
    const attempt = beginOpen('url', (name ?? url.split(/[?#]/)[0]!).split('.').pop() ?? 'other');
    // 341차: 이름은 서버가 준 이름(Content-Disposition — HTML download 속성처럼 준 이름보다 앞)>준 이름>되돌린 뒤·연 주소 끝 마디(%인코딩을 풀어 — format.ts downloadName).
    // 전에는 이름 없이 부르면(자동화 API) 주소 끝을 풀지 않아 「%ED%95%9C….nc」가 문서 이름·제목에 남았고 서버 이름·되돌린 주소는 읽지 않았다
    const pick = (cd?: string | null, at?: string): string => downloadName(cd) || name || downloadName(null, at, url) || 'program.nc';
    let label = pick();
    // 245차: 받는 사이(덮개) 덮개 밖에서 뒤 열기가 시작했으면 먼저 받혀도(받지 못해도) 제 덮개만 걷고 버린다(openRecent와 같음)
    const turn = ++this.openTurn;
    const seq = ++this.loadSeq;
    // 519차: 얼마나 걸릴지 모르는 동안은 모름 꼴(-1 — 조각이 오가는 막대). 전에는 다 받을 때까지 2%에 멈춰 있었다
    this.setBusy('파일 받는 중', -1, label);
    const ac = (this.fetchAbort = new AbortController());
    /** 응답 머리를 받았는가(다른 사이트 받기 실패 글은 받기 전 TypeError만) */
    let got = false;
    try {
      const r = await fetch(target.url, { signal: ac.signal, ...openUrlInit(target) });
      got = true;
      // 290차: 같은 출처 검사가 첫 주소에만 걸렸다 — 서버가 다른 출처로 넘기고 그 출처가 CORS를 허락하면 남의 파일이 열렸다(이제 넘겨진 끝 주소는 공용 규칙으로)
      if (!openUrlFinalAllowed(r.url, target, location.href)) throw new Error(REDIRECT_REFUSED);
      // 341차: 200~203만 받은 것 — 204·205(빈 몸)·206(부분 — 범위를 묻지 않았다)은 받지 못한 것(전에는 206을 다 받은 파일로 열었다)
      if (!r.ok || r.status > 203) throw new Error(`파일을 받지 못했습니다(HTTP ${r.status}).`);
      const page = '파일 대신 웹 페이지가 왔습니다. 주소가 맞는지 확인하십시오.';
      // 없는 주소에 시작 페이지를 돌려주는 서버(개발 서버 등)를 거른다
      if (/text\/html/i.test(r.headers.get('content-type') ?? '')) throw new Error(page);
      label = pick(r.headers.get('content-disposition'), r.url);
      const buf = await r.arrayBuffer();
      // 341차: content-type 없이(또는 다른 꼴로) 웹 페이지를 주는 서버(로그인 쪽·없는 쪽을 200으로)도 몸 앞머리로 거른다(BOM은 TextDecoder가 뗀다).
      // 전에는 해석기로 넘어가 「그릴 공구 경로를 찾지 못했습니다」로 알렸다
      if (/^\s*<(?:!doctype\s+html|html[\s>])/i.test(new TextDecoder().decode(buf.slice(0, 256)))) throw new Error(page);
      if (seq !== this.loadSeq) return false;
      if (turn !== this.openTurn) {
        this.setBusy(null);
        return false;
      }
      // 215차: 3D 보기 코어 조각을 받지 못하면 다시 시도는 이 열기를 처음부터(주소에서 다시 받는다)
      return await this.openBuffer(label, buf, {}, attempt, [], () => this.openUrl(url, name), target.url);
    } catch (e) {
      if (seq === this.loadSeq) {
        this.setBusy(null);
        if (turn !== this.openTurn) return false;
        // 유입 ④-1: 다른 사이트가 읽기(CORS)를 막았거나 연결이 끊김 — 날 글(「Failed to fetch」)은 콘솔에만, 원래 주소를 새 창으로 열어 내려받게 한다
        if (target.crossOrigin && !got && (e as Error | undefined)?.name === 'TypeError') {
          console.error(e);
          this.showError(mix`${fileText(target.host)}에서 파일을 받지 못했습니다. 그 사이트가 다른 사이트의 파일 읽기를 막았거나 인터넷 연결이 끊겼습니다. 파일을 내려받아 직접 여십시오.`, {
            label: '원래 주소 열기',
            run: () => {
              window.open(target.url, '_blank', 'noopener');
            },
          });
        }
        // 199차: 「이름: 까닭」을 한 글로 이으면 맞는 사전 틀이 없어 통째 한국어로 남아 글 마디마다 나눴다(218차: 까닭은 그릴 때 언어로).
        // 224차: 틀 열쇠 「{0}: {1}」로 한 칸 — 사이 글이 그 언어 사전 꼴(중국어 「：」)
        else this.showError(mix`${fileText(label)}: ${errorParts(e, true, true)}`);
        attempt.error('fetch_error');
      }
      return false;
    }
  }

  /**
   * 유입 ④-1: 시작 주소 ?open=(공유 링크 「이 파일 보기」)으로 연다. 다른 사이트 파일이면 받기 전에 묻는다(url-dialog.ts askOpenSite — 열 때 받는 조각):
   * 「취소」(Esc·뒤로 단추·바깥 누르기)면 받지 않고 시작 화면 그대로, 주소에서 ?open을 지운다(새로 고침·뒤로가 또 묻지 않게 — 290차 한 번 쓰는 인자 꼴).
   * 묻는 사이 다른 열기(끌어 놓기 등)가 시작했으면 「열기」를 눌러도 받지 않는다. 상자 조각을 받지 못하면 시작 화면 오류 칸에 실패 글과 「다시 시도」(215차 openFailed)
   */
  private async openStartUrl(t: OpenTarget): Promise<boolean> {
    if (t.crossOrigin) {
      const seq = this.loadSeq;
      const turn = this.openTurn;
      const moved = (): boolean => seq !== this.loadSeq || turn !== this.openTurn;
      let m: typeof import('./url-dialog');
      try {
        m = await import('./url-dialog');
      } catch (e) {
        if (!moved()) this.openFailed(e, '주소로 열기', () => this.openStartUrl(t));
        return false;
      }
      loadDone('주소로 열기');
      if (moved()) return false;
      if (!(await m.askOpenSite(this.root, t.host, t.url, () => [this.startEl.querySelector<HTMLElement>('.dropzone')]))) {
        try {
          history.replaceState(history.state, '', withoutOpenParam(location.href));
        } catch {
          /* 주소를 못 바꾸는 환경 */
        }
        return false;
      }
      if (moved()) return false;
    }
    return this.openUrl(t.url, t.name);
  }

  /** 「주소로 열기」 상자를 받는 중이거나 열려 있음(두 번 열지 않는다) */
  private addressOpen = false;

  /**
   * 유입 ④-1: 시작 화면 「주소로 열기」 — 주소 칸 상자(url-dialog.ts askAddress — 열 때 받는 조각)에 넣은 주소를 시작 주소 ?open=과 같은 규칙으로 읽어 연다
   * (format.ts addressTarget — 앞 https:// 없는 「github.com/…」도). 사용자가 직접 넣은 주소라 다른 사이트여도 다시 묻지 않고, 받지 않는 주소는 상자 안에 그 까닭 글.
   * 조각을 받지 못하면 키보드 단축키 창과 같은 실패 알림(다시 시도). 282차: 두 번 누름의 둘째 click이 막 뜬 상자 바깥(취소)을 누르지 않게(oneShot)
   */
  private openAddress(): void {
    oneShot();
    if (this.addressOpen) return;
    this.addressOpen = true;
    void import('./url-dialog')
      .then((m) => {
        loadDone('주소로 열기');
        m.askAddress(
          this.root,
          (value) => {
            const t = addressTarget(value, location.href);
            return typeof t === 'string' ? addressRefusalText(t) : () => void this.openUrl(t.url, t.name);
          },
          () => (this.addressOpen = false),
          () => [this.startEl.querySelector<HTMLElement>('.dropzone')],
        );
      })
      .catch((e: unknown) => {
        this.addressOpen = false;
        console.error(e);
        loadFailed('주소로 열기', () => this.openAddress());
      });
  }

  /**
   * 유입 ④-1: 정보 탭 「링크 복사」 — 주소로 연 문서(NcDoc.source)를 이 앱으로 여는 공유 링크(site-kit openUrlLink — 언어 주소 그대로, 다른 인자 없이 ?open=<받은 주소>)를
   * 클립보드에 넣고 알린다. 클립보드를 쓰지 못하면(권한·옛 브라우저) 그 링크를 오류 알림에 보여 직접 복사하게 한다
   */
  copyLink(): void {
    const src = this.doc?.source;
    if (!src) return;
    const link = openUrlLink(location.href, src);
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(link))
      .then(
        () => toast('링크를 복사했습니다.', 'info'),
        () => toast([mixSpan(mix`링크를 복사하지 못했습니다. 이 링크를 직접 복사하십시오: ${fileText(link)}`)], 'error', 15000),
      );
  }

  /** 유입 ④-2: 공유용 HTML을 만드는 중(두 번 누름에 파일이 둘 생기지 않게 — PNG 저장 pngBusy 꼴) */
  private shareBusy = false;

  /**
   * 유입 ④-2: 정보 탭 「공유용 HTML로 저장」 — 연 원본 파일(NcDoc.original)을 품은 HTML 한 파일(site-kit opencad-site-kit/share-html)을 내려받는다.
   * 만들기·내려받기·알림·통계(trackExport('html'))는 누를 때 받는 조각(share-file.ts — 공유 모듈은 요소 원문을 품어 크다, 첫 화면 JS 밖).
   * 조각을 받지 못하면 키보드 단축키 창과 같은 실패 알림(다시 시도)
   */
  saveShareHtml(): void {
    oneShot();
    const d = this.doc;
    if (!d?.original || this.shareBusy) return;
    this.shareBusy = true;
    void import('./share-file')
      .then(
        (m) => {
          loadDone('공유용 HTML로 저장');
          return m.saveShareFile(d, () => this.doc === d, this.settings);
        },
        (e: unknown) => {
          console.error(e);
          loadFailed('공유용 HTML로 저장', () => this.saveShareHtml());
        },
      )
      .finally(() => (this.shareBusy = false));
  }

  /**
   * 파일 열기(data는 워커로 이전되어 비워진다). 열었으면 true.
   * again(215차): 그 열기를 처음부터 다시 하는 길(예제·최근 문서·?open= 주소 — 손에 바이트가 없는 파일 고르기·끌어 놓기·내장 open은 주지 않는다) — 3D 보기 코어 조각을 받지 못했을 때만 쓴다
   * start(500차): 이 열기가 맞는 시작 인자 — 예제 'sample'·사전 예제 'demo <id>'(주소 열기는 source로) — 다르면 연 뒤 주소에서 시작 인자를 뺀다(syncStartArgs)
   */
  async openBuffer(
    name: string,
    data: ArrayBuffer,
    opts: NcOpenOptions = {},
    attempt: OpenAttempt = beginOpen('local', name.split('.').pop() ?? 'other'),
    extra: { name: string; bytes: ArrayBuffer }[] = [],
    again?: () => unknown,
    source?: string,
    file?: Blob,
    start?: string,
  ): Promise<boolean> {
    const seq = ++this.loadSeq;
    // 335차(긴 작업 취소): 앞 주소 받기(openUrl)가 아직 돌면 끊는다 — 전에는 덮개 밖 「다른 파일 열기」가 앞 결과만 버리고 끝까지 받았다(망·메모리). 앞 해석은 client.open이 끝낸다
    this.fetchAbort?.abort();
    this.fetchAbort = null;
    const size = data.byteLength + extra.reduce((n, f) => n + f.bytes.byteLength, 0);
    // 유입 ④-2(공유용 HTML로 저장): 연 원본 바이트 그대로를 쥔다 — data는 워커로 옮겨 비워지고 문서의 글(G-code의 UTF-16 → UTF-8·판재의 줄)은 원본과 다를 수 있다.
    // 고른·끌어 놓은 파일은 그 File(복사 없음), 그 밖(예제·사전 예제·주소·최근 문서·자동화 open)은 옮기기 전 사본. 여러 파일을 처음 잇는 열기는 하나로 품을 원본이 없어 두지 않는다
    // (이미 이은 작업 글 — 최근 문서 — 은 그 글이 원본). 사본을 만들 메모리가 모자라면 공유 저장만 빠진다
    let original: Blob | undefined;
    try {
      original = file ?? (extra.length ? undefined : new Blob([data]));
    } catch {
      /* 위 */
    }
    this.closeMenu(true);
    this.setBusy('여는 중', 0.02, name);
    // 첫 문서면 3D 뷰어 코어를 해석과 함께 받기 시작한다(실패는 ensureViewer가 알린다)
    if (!this.viewer) void loadViewerCore().catch(() => undefined);
    // 측정 도구 조각도 함께(측정에서만 쓰여 첫 화면 JS에서 뺐다 — 받는 대로 만든다. 받지 못하면 측정을 켤 때 다시 받고 알린다)
    if (!this.mlock) void this.ensureMeasureTools().catch(() => undefined);
    try {
      const res = await this.client.open(
        name,
        data,
        { ...opts, ...settingsOpenOptions(this.settings) },
        (f, stage) => {
          if (seq === this.loadSeq) this.setBusy(stage, f, name);
        },
        extra,
      );
      if (seq !== this.loadSeq) return false;
      if (!sceneHasGeometry(res.scene)) {
        attempt.error('empty');
        // 안내 글과 첫 해석 경고(줄·글) — 224차: 한 칸에 틀 열쇠로(doc.ts emptyProgramParts — 파일 이름은 옮기지 않는다)
        this.showError(mix`${fileText(name)}: ${emptyProgramParts(res)}`);
        return false;
      }
      // 519차: 첫 문서가 3D 보기 코어를 아직 받는 중이면 막대만 모름 꼴로 — 전에는 받는 동안 95%에 멈춰 있었다(STEP 510·SKP 504차와 같게).
      // 단계 칸(role=status)은 다시 쓰지 않는다(같은 글을 다시 쓰면 화면 낭독기가 또 읽는다 — 339차 ④)
      if (!this.viewer) this.showBar(-1);
      await this.ensureViewer();
      if (seq !== this.loadSeq) {
        // 257차: 첫 문서의 3D 보기 코어를 받는 사이 멈췄으면(Esc·「취소」·뒤 열기) 늦게 온 코어로 만든 보기를 문서가 없는 동안 다시 숨긴다 — 전에는 시작 화면이 덮은
        // 빈 3D 보기(캔버스)가 보이는 채 남아 Tab이 가린 칸에 닿고 한 글자 키가 빈 보기로 갔다(다음 문서는 setDoc이 다시 보인다)
        if (!this.doc) this.viewEl.hidden = true;
        return false;
      }
      // 182차: 결과를 넣기 전에 덮개를 걷는다(inert를 거두고 초점을 뜰 때 자리로 — finally의 걷기는 그대로) — 새 문서의 3D 보기 초점(setDoc)이 inert에 막히지 않게
      this.setBusy(null);
      // 여러 파일 작업이면 이름 = 주 프로그램, 크기 = 이은 글
      const doc = createDoc(res.job?.main ?? name, res.job && res.nc ? res.nc.source.bytes.length : size, res, opts);
      // 유입 ④-1: 파일 주소로 연 문서는 받은 주소(정보 탭 「링크 복사」)
      if (source) doc.source = source;
      if (original) doc.original = original;
      const prev = this.doc;
      try {
        this.setDoc(doc);
      } catch (e) {
        // 253차: 3D 보기에 올리다 멈췄다(setScene — 아주 큰 장면은 메모리가 모자랄 수 있다). 반쯤 넣은 새 문서를 놓고 앞 문서를 다시 올린다(없거나 그것도 못 올리면 시작 화면).
        // 전에는 문서·패널·깎기는 새 문서, 보기·제목은 앞 문서로 남아 앞 문서를 다시 쓸 수 없었고, 글은 읽기 단계 글(「파일을 끝까지 읽지 못했습니다」 — 읽기는 끝났다)이었다
        let back = !!prev;
        try {
          if (prev) this.setDoc(prev);
        } catch {
          back = false;
        }
        if (!back) {
          this.doc = null;
          this.sim?.docChanged(null);
          this.panel.show(null);
          this.root.classList.add('no-doc');
          this.startEl.hidden = false;
          this.viewEl.hidden = true;
          // 272차: 문서가 없으니 코어가 쥔 멈춘 장면(setScene이 먼저 잡는다 — 메모리가 모자랐던 그 큰 장면)과 올린 GPU 버퍼를 놓는다(코어 clear — 전에는 시작 화면 뒤에 남았다)
          this.viewer?.clear();
        }
        throw new Error(`3D 보기를 만들지 못했습니다: ${errorText(e, false)}`);
      }
      this.syncStartArgs(start ?? (source && `url ${source}`));
      attempt.success();
      return true;
    } catch (e) {
      if (seq === this.loadSeq) {
        // 215차: 3D 보기 코어 조각을 받지 못했고(ensureViewer가 감싼 오류의 까닭 — 해석 워커·뷰어를 만들지 못함은 까닭이 받기 실패가 아니다) 다시 열 길이 있으면 openFailed
        if (again && isChunkLoadError((e as Error | undefined)?.cause)) this.openFailed(e, '3D 보기', again);
        // 「NC 프로그램으로 보이지 않습니다」·빈 파일·판재 파일 오류 등(위 openUrl과 같은 칸 — 224차 틀 「{0}: {1}」). 까닭은 틀이 잡은 앱 글까지 그릴 때 언어로
        // (218차 — ensureViewer의 「3D 보기를 만들지 못했습니다: {0}」은 원문으로 던진다)
        // 325차: 날 글(한글 없는 브라우저·워커 글)은 lang="en" 자리, 날 글만이면 원문 「파일을 읽지 못했습니다(…).」로(protocol.ts errorParts — 열기·주소 받기·더하기 사본 셋)
        else this.showError(mix`${fileText(name)}: ${errorParts(e, true, true)}`);
        attempt.error('parse_error');
      }
      return false;
    } finally {
      if (seq === this.loadSeq) this.setBusy(null);
    }
  }

  /**
   * 500차(리드 결정 12-11 — 12-10 「그대로」를 고침, SKP 483과 같은 꼴): 새로 연 문서(how — 예제 'sample'·사전 예제 'demo <id>'·주소 열기 'url <받은 주소>', 그 밖은 없음)가
   * 주소의 시작 인자(?open=·?demo=·?sample — parseStartParams, 시작과 같은 풀이)가 여는 것이 아니면 그 인자만 주소에서 뺀다(MDN History.replaceState — 지금 기록 항목을 고침,
   * 새 기록 0; 다른 인자·해시 그대로). 전에는 다른 파일을 연 뒤에도 남아 새로 고침·북마크가 링크 파일·예제를 다시 열었다(받지 않는 ?open=이면 같은 오류 글).
   * 링크 문서를 보는 동안·같은 링크를 다시 열 때(같은 열쇠)·열기 실패(새 문서 없음 — 부르지 않음)는 주소 그대로
   */
  private syncStartArgs(how: string | undefined): void {
    const r = parseStartParams(location.search, location.href);
    if (!r || how === (r.kind === 'url' ? `url ${r.url}` : r.kind === 'demo' ? `demo ${r.id}` : r.kind)) return;
    try {
      history.replaceState(history.state, '', withoutStartParams(location.href));
    } catch {
      /* 주소를 못 바꾸는 환경 */
    }
  }

  /** 방언·단위를 바꿔 다시 읽기(G-code) */
  async reparse(opts: NcOpenOptions): Promise<void> {
    const d = this.doc;
    if (!d?.nc && !d?.mpr) return;
    // 단위·선반·회전축을 바꾸면 모양이 달라지므로 카메라를 새로 맞춘다(552차: 선반 모드가 그대로면 보던 방향으로 — 아래 dir)
    const unitsChanged =
      (opts.units ?? 'mm') !== (d.ncOptions.units ?? 'mm') ||
      opts.lathe !== d.ncOptions.lathe ||
      opts.latheSystem !== d.ncOptions.latheSystem ||
      !!opts.rotary !== !!d.ncOptions.rotary ||
      !!opts.integerUnits !== !!d.ncOptions.integerUnits ||
      (opts.jobMain ?? d.name) !== (d.ncOptions.jobMain ?? d.name);
    const seq = ++this.loadSeq;
    this.reread = seq;
    this.setBusy('다시 읽는 중', 0.05, d.name);
    let done = false;
    try {
      // 274차: 사본(큰 파일은 메모리가 모자랄 수 있다)도 try 안 — 전에는 덮개 앞에서 던져 그 거절이 버려지고(정보 탭 고르기·판단 띠 버튼·설정 — void) 알림 없이 고른 값만 남았다
      const copy = (d.nc ? d.nc.source.bytes.slice() : new TextEncoder().encode(`${d.mpr!.lines.join('\n')}\n`)).buffer as ArrayBuffer;
      const res = await this.client.open(d.name, copy, { ...opts, ...settingsOpenOptions(this.settings) }, (f, stage) => {
        if (seq === this.loadSeq) this.setBusy(stage, f, d.name);
      });
      if (seq !== this.loadSeq || this.doc !== d) return;
      if (!sceneHasGeometry(res.scene)) throw new Error('이 설정으로는 그릴 공구 경로가 없습니다.');
      // 182차: 결과를 넣기 전에 덮개를 걷는다(openBuffer와 같음) — 패널 칸(137차)·판단 띠(176차) 초점 되살림이 inert에 막히지 않게
      this.setBusy(null);
      this.stopPlay();
      const seen = this.viewer?.getCamera() ?? null;
      const cam = !unitsChanged ? seen : null;
      // 552차: 모양이 바뀐 다시 읽기도 선반 모드가 그대로면 보던 방향(방위각·앙각)은 지키고 그 방향으로 전체 보기 — 전에는 위·옆에서 보다가 단위·회전축·정수 단위·
      // 선반 체계·주 프로그램을 바꾸면 남동 등각(선반은 앞)으로 돌아갔다. 선반 모드가 바뀌면 보는 평면이 다른 모드라 그 모드의 처음 보기(선반 앞·밀링 남동 등각)
      const lathe = sceneFeatures(d.scene).lathe;
      // 553차: 카메라를 두는 다시 읽기(형식·기계 설정)도 경로 범위가 바뀌면 보던 방향으로 전체 보기(doc-late.ts keepFit — 아래 refit)
      const refit = docLate().keepFit(this.viewer, d, opts, !!this.sim?.state().shown);
      docLate().replaceResult(d, res, opts);
      const dir = !cam && sceneFeatures(d.scene).lathe === lathe ? seen : null;
      // 265차(WCAG 3.3.7): 좌표 꼴이 그대로인 다시 읽기(카메라를 두는 때와 같음)면 깎기 탭에 직접 넣은 소재 범위를 둔다
      dropDocToasts();
      this.sim?.docChanged(d, !unitsChanged);
      this.error = null;
      this.applyDoc(d, cam ?? null, dir);
      if (cam) refit();
      this.panel.show(d);
      this.panel.setOpen(this.panelOpen);
      this.renderToolbar();
      this.renderStatus();
      this.renderNotices();
      // 178차: 다시 읽으면 재생을 멈추고 재생 자리를 지운다(replaceResult) — 재생 띠도 맞춘다
      this.refreshPlayStrip();
      done = true;
      toast([mixSpan(mix`${fileText(d.name)}: 다시 읽었습니다.`)], 'info', 2500, undefined, true);
    } catch (e) {
      if (seq === this.loadSeq) this.showError(mix`${fileText(d.name)}: 다시 읽지 못했습니다 — ${errorParts(e)}`, undefined, true);
    } finally {
      if (seq === this.loadSeq) this.setBusy(null);
      // 257차: 멈춘(Esc·「취소」) 다시 읽기면 문서는 앞 값이니 패널(정보 탭 형식·단위·켜고 끄기·주 프로그램 칸)도 문서 값으로 다시 그린다 — 전에는 고른 값이 보이는 채 남아
      // 같은 값을 다시 고를 수 없었다(바뀜 사건 없음). 초점은 그 칸 열쇠로 같은 칸(137차 — 덮개가 걷히며 돌려준 뒤).
      // 274차: 실패한 다시 읽기도(그릴 경로 없음·해석 오류·워커 멈춤·메모리 — 덮개를 걷은 뒤) — 전에는 알림만 뜨고 고른 값이 남았다
      // 577차: 뒤에 온 다시 읽기에 밀려났으면 그쪽이 그린다 — 덮개 밑에서 다시 그리면 돌아갈 칸(busyFrom)이 떼어져 초점이 3D 보기로 갔다
      if (!done && this.doc === d && (seq === this.loadSeq || this.reread !== this.loadSeq)) this.panel.refresh();
    }
  }

  /**
   * 기계·읽기 설정을 바꾼다(기억하고, 해석에 쓰는 값이 바뀌었으면 지금 프로그램을 다시 읽는다).
   * 252차: 기억은 바꾼 칸만(다른 탭이 그 사이 바꾼 칸을 지우지 않게 — saveSettings), all(「기본값으로」)이면 통째로
   */
  setSettings(s: NcSettings, all = false): void {
    saveSettings(s, all ? undefined : this.settings);
    this.useSettings(s);
  }

  /** 273차: 설정을 쓴다 — 이 탭에서 바꿀 때와 다른 탭이 바꾼 것을 따라갈 때(storage 사건 — 생성자) */
  private useSettings(s: NcSettings): void {
    const before = this.settings;
    this.settings = s;
    const d = this.doc;
    if (d?.nc && settingsNeedReparse(before, s)) void this.reparse(d.ncOptions);
    else if (d) this.applyPlayback(d);
  }

  private async startFromUrl(): Promise<void> {
    // 홈 화면 앱(공용 도구): 오프라인 서비스 워커와 새 판 알림(배포 빌드만 — 앱으로 돌아오면 새 판 확인),
    // 데스크톱 "연결 프로그램"으로 연 파일(여럿이면 한 작업으로). 언어 페이지는 <base href="../">라 document.baseURI가 앱 뿌리다
    // 289차: 알린 뒤 다른 탭이 새 판을 골라 이 탭도 이미 새 판이 맡았으면(claim — site-kit은 이 탭이 고르지 않아 다시 읽지 않는다) 「새로 고침」은 기다리는 워커가 없어
    // 아무 일도 하지 않았다(옛 조각은 지워진 옛 캐시에만 있었다) — 알린 때의 맡은 워커(was)와 다르면 바로 다시 읽는다
    // 291차: sandbox(allow-same-origin 없음 — 출처 null)에 넣은 틀에서는 navigator.serviceWorker를 읽기만 해도 SecurityError(Chrome) — 전에는 여기서 던져(잡히지 않은 거절)
    // 아래 데스크톱 파일 열기·부모 파일 받기·주소 인자가 모두 빠졌다(부모는 ready를 받지 못함). 넣은 틀은 서비스 워커를 쓰지 않는다(site-kit canUseServiceWorker)
    try {
      const sw = navigator.serviceWorker as unknown as SwContainer;
      if (!import.meta.env.DEV && canUseServiceWorker(location, navigator))
        void registerServiceWorker(sw, new URL('sw.js', document.baseURI),
          (apply, was = sw.controller) => toast('새 버전이 있습니다.', 'info', 60_000, { label: '새로 고침', run: () => (sw.controller === was ? apply() : location.reload()) }), undefined, { onVisible: whenVisible });
    } catch {
      /* 위 — 오프라인·새 판 알림 없이 */
    }
    consumeLaunchFiles((files) => void (files.length > 1 ? this.openFiles(files) : this.openFile(files[0]!)));
    // 다른 웹페이지에 넣었을 때(iframe) 부모 페이지가 넘기는 파일(여럿이면 한 작업으로) — 열기를 마치면 풀리는 Promise를 돌려줘 부모가 끝을 안다.
    // 291차: 크기로 거절하지 않는다(2026-11-02 — 독립 앱의 파일 열기처럼, 메모리 부족은 열기 오류 글). 전에는 site-kit 기본 1 GiB를 넘으면 부모에게 too-large만 가고 틀은 아무 일 없었다
    acceptEmbeddedFiles((files) => (files.length > 1 ? this.openFiles(files) : this.openFile(files[0]!)), { accept: EMBED_ACCEPT, maxBytes: Infinity });
    // 공유 받기(?recent=·?share=·?share-error=)는 한 번만: 주소에서 지운다(다시 읽어도 또 열지 않게).
    // 290차: 빈 값('')도 있는 것 — 조용히 넘기지 않고 「찾지 못했습니다」·받기 실패 글로 알린다
    const once = parseOnceParams(location.search);
    if ((once.recent ?? once.share ?? once.shareError) != null) {
      try {
        history.replaceState(history.state, '', withoutOnceParams(location.href));
      } catch {
        /* 주소를 못 바꾸는 환경 */
      }
    }
    if (once.shareError != null) toast(shareErrorText(once.shareError), 'error', 8000);
    if (once.recent != null) return void (await this.openRecentId(once.recent));
    if (once.share != null) return void (await this.openShared(once.share));
    const req = parseStartParams(location.search, location.href);
    if (!req) return;
    if (req.kind === 'error') this.showError(req.message);
    else if (req.kind === 'sample') await this.openSample();
    else if (req.kind === 'demo') {
      if (await this.openDemo(req.id)) this.playDemo();
    } else await this.openStartUrl(req);
  }

  /**
   * 사전 예제를 연 뒤 공구 경로 재생을 한 번 시작한다(G코드 사전 쪽의 「재생」). 움직임 줄이기(prefers-reduced-motion)를 켠 기기는 열기만 한다 —
   * 재생은 재생 단추·Space로(WCAG 2.3.3·2.2.2 — 재생 막대의 멈춤이 늘 있다). 연 뒤 곧바로 부르므로 사이에 사용자가 한 일은 없지만, 이미 재생 중이면 그대로 둔다
   */
  private playDemo(): void {
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduce && !this.playing) this.togglePlay();
  }

  /** 최근 문서 하나를 열쇠로 연다(공유 받은 파일 하나 — 서비스 워커가 넣었다) */
  async openRecentId(id: string): Promise<boolean> {
    // 239차: 목록을 읽는 사이 다른 열기·Esc가 있었으면 열지 않는다(openRecent가 새 차례를 받아 그 열기를 버렸다)
    const seq = this.loadSeq;
    // 245차: 목록을 읽는 사이 뒤 열기가 시작했으면 먼저 읽혀도 버린다(openTurn)
    const turn = ++this.openTurn;
    const e = (await this.recent.list()).find((x) => x.id === id);
    if (seq !== this.loadSeq || turn !== this.openTurn) return false;
    if (e) return this.openRecent(e);
    this.showError('공유한 파일을 이 브라우저에서 찾지 못했습니다. 열기로 직접 여십시오.');
    return false;
  }

  /** 공유 받은 여러 파일(한 작업으로)·큰 파일을 연다 — 한 번 쓸 자리는 읽으면 지우고, 연 것은 파일을 고른 것처럼 최근 문서에 둔다 */
  async openShared(key: string): Promise<boolean> {
    // 239차: 공유 받은 파일(큰 파일)을 읽는 사이 다른 열기·Esc가 있었으면 열지 않는다(openFile의 차례는 읽은 뒤에 잡힌다)
    const seq = this.loadSeq;
    // 245차: 공유 받은 파일을 읽는 사이 뒤 열기가 시작했으면 먼저 읽혀도 버린다(openTurn)
    const turn = ++this.openTurn;
    const r = await this.recent.takeShare(key);
    if (seq !== this.loadSeq || turn !== this.openTurn) return false;
    if (r.kind !== 'ok') {
      this.showError(r.kind === 'missing' ? '공유한 파일을 이 브라우저에서 찾지 못했습니다. 열기로 직접 여십시오.' : '공유한 파일을 읽지 못했습니다. 열기로 직접 여십시오.');
      return false;
    }
    return r.files.length > 1 ? this.openFiles(r.files) : this.openFile(r.files[0]!);
  }

  /** 읽기(받기·해석)를 멈춘다: 워커를 끝내고 앞 문서는 그대로 둔다 */
  cancelLoad(): boolean {
    if (!this.busy) return false;
    // 282차: 덮개가 걷혀 두 번 누름의 둘째 click이 밑 칸(문서가 없으면 시작 화면 열기 칸 — 고르기 창)을 눌렀다(oneShot)
    oneShot();
    this.loadSeq++;
    this.fetchAbort?.abort();
    this.fetchAbort = null;
    this.client.cancel();
    this.setBusy(null);
    toast(this.doc ? '읽기를 멈췄습니다 — 열린 문서는 그대로 둡니다.' : '읽기를 멈췄습니다.', 'info', 3000, undefined, true);
    return true;
  }

  /** 패널 정보 탭(해석 경고)을 연다 */
  private showInfoTab(): void {
    const d = this.doc;
    if (!d) return;
    d.panelTab = 'info';
    this.panel.show(d);
    this.togglePanel(true);
    requestAnimationFrame(() => this.toWarnings());
  }

  /** 563차: 초점도 경고 목록으로 — 갔다 온 경고가 있으면 그 칸, 없으면 첫 경고(전에는 「경고 N개」 단추에 남아 키보드로 목록까지 Tab 마흔 번 남짓) */
  private toWarnings(): void {
    const q = (s: string): HTMLElement | null => this.panel.el.querySelector(s);
    const back = q('.warn-item[data-back]');
    (back ?? q('.warn-list'))?.scrollIntoView({ block: 'nearest' });
    (back ?? q('.warn-item'))?.focus({ preventScroll: true });
  }

  private setBusy(stage: string | null, fraction = 0, name = ''): void {
    const shown = stage !== null && this.busyEl.hidden;
    const had = document.activeElement;
    const was = this.busy;
    this.busy = stage !== null;
    this.stage = stage ?? '';
    this.busyEl.hidden = !this.busy;
    this.root.classList.toggle('is-busy', this.busy);
    // 182차: 덮개가 덮는 자리(작업 영역의 덮개 밖 칸 — 3D 보기·시작 화면·패널)를 덮개 동안 inert로 — 덮개가 초점을 가두지 않아 Tab이 덮개 밑 판단 띠·패널 칸에 닿고 눌려
    // 읽던 파일을 버리고 앞 문서를 다시 읽었다(WCAG 2.4.3). 숨을 때는 먼저 거두고 그다음 띠·초점. 뜰 때 초점이 그 안이면 「취소」로(inert 칸의 초점은 문서로 빠진다 — 걷히면 아래에서 돌려준다)
    if (was !== this.busy) {
      for (const el of this.workspace.children) if (el !== this.busyEl) el.toggleAttribute('inert', this.busy);
      // 275차: 덮개가 뜬 동안 안드로이드 뒤로 단추·뒤로 몸짓(닫기 요청)은 Esc·「취소」와 같은 읽기 멈추기 — 앱을 떠나 열린 문서까지 잃지 않게. 걷히면 거둔다
      this.busyOff?.();
      this.busyOff = this.busy ? watchClose(() => this.cancelLoad()) : undefined;
      if (this.busy) {
        this.busyHad = had;
        this.busyFrom = this.workspace.contains(had) && !this.busyEl.contains(had) ? (had as HTMLElement) : null;
        // 291차: 넣은 틀(iframe)이 초점을 갖지 않았으면(부모 페이지에 초점 — 부모가 넘긴 파일) 옮기지 않는다(setDoc과 같은 조건)
        if (this.busyFrom && (!isFramed() || document.hasFocus())) this.busyCancel.focus({ preventScroll: true });
      }
    }
    this.refreshBar();
    // 181차: 덮개를 보이거나 숨길 때 재생 띠·따라가기 띠도 맞춘다(두 띠 조건에 덮개 — 덮개 밑에 비쳐 Tab으로 닿고 눌려 읽는 중에 재생·따라가기가 돌았다).
    // 숨을 때는 띠가 먼저 다시 보이고 그다음 아래 「취소」 초점. 단계·진척만 바뀌는 잦은 부름은 건너뛴다
    if (was !== this.busy) this.refreshPlayStrip();
    if (!this.busy) {
      this.busyHold = null;
      // 276차: 미룬 단계 글은 버린다(다음 덮개는 155차 빈칸 뒤 첫 글부터 곧바로)
      calm(this.busyStage);
      // 180차: 「취소」(덮개의 초점 칸)에 초점이 있는 채 덮개가 숨으면(취소·다시 읽기 끝·실패) 초점이 문서로 빠진다 — 덮개 안이었을 때만
      // 열린 문서가 있으면 3D 보기, 없으면 시작 화면 열기 칸으로(153차 차례의 남는 칸). 새 문서는 setDoc이 3D 보기로 두고, 밖이면 그대로
      // 182차: 뜰 때 덮개 밑에서 옮겨 온 초점이면 그 칸이 붙어 있고 숨지 않았을 때 그리로(취소·Esc·못 읽음은 전처럼 그 자리)
      const from = this.busyFrom;
      this.busyFrom = null;
      if (this.busyEl.contains(had)) (from?.isConnected && !from.closest('[hidden]') ? from : this.doc && this.viewer ? this.viewer.canvas : this.startEl.querySelector<HTMLElement>('.dropzone'))?.focus({ preventScroll: true });
      return;
    }
    // 줄임표는 따로 둔다(단계 글만 번역 사전에서 찾게).
    // 276차(화면 낭독기 알림 홍수): 단계 칸(role=status)은 1초에 한 번(dom.ts calm — 미룬 것은 그때 단계) — 작은·중간 파일은 0.1~0.3초 사이에 단계 넷이 와 문서를 연 뒤까지 지난 단계를 읽었다
    const put = (): void => calm(this.busyStage, () => this.busyStage.replaceChildren(document.createTextNode(this.stage), document.createTextNode('…')));
    // 155차: 숨었던 덮개를 보이는 차례에는 단계 칸(role=status)을 줄 바꿈 없는 빈칸으로 두고(줄 높이·카드 크기 그대로) 한 번 그린 뒤 글을 넣는다 — 숨은 칸은 접근성 트리에 없어
    // 숨김을 푸는 같은 차례에 넣은 첫 글을 화면 읽기 프로그램이 읽지 않을 수 있다(STEP 157차). rAF는 그 프레임을 그리기 전이라 그 뒤 타이머.
    // 그사이 닫거나 다시 열었으면 넣지 않고, 다음 단계가 왔으면 그 글을 넣는다
    if (shown) {
      const hold = (this.busyHold = {});
      this.busyStage.textContent = ' ';
      requestAnimationFrame(() =>
        setTimeout(() => {
          if (this.busyHold !== hold) return;
          this.busyHold = null;
          put();
        }),
      );
    } else if (!this.busyHold) put();
    this.showBar(fraction);
    // 260차(WCAG 1.4.10·1.3.1): 이름 칸은 말줄임 — 앞이 같은 긴 이름 둘을 가르게 전체 이름을 풍선 글로
    this.busyName.textContent = this.busyName.title = name;
  }

  /** 읽기 덮개 막대의 폭 — 얼마나 걸릴지 모르면(0보다 작음 — 519차) 조각이 오가는 모름 꼴(styles.css .unknown) */
  private showBar(fraction: number): void {
    this.busyBar.style.width = `${Math.round(Math.max(0.02, Math.min(1, fraction)) * 100)}%`;
    this.busyBar.classList.toggle('unknown', fraction < 0);
  }

  /** 마지막 오류 알림의 글(시작 화면 — 언어를 바꾸면 다시 그린다) */
  private errorMsg: Mixed = [];
  /** 215차: 시작 화면 오류 칸의 받기 실패(openFailed — 조각 이름과 그 열기를 처음부터 하는 길). 다른 오류(showError)가 비운다(문서가 열리면 오류 칸이 숨어 쓰지 않는다) */
  private startFail: [string, () => void] | null = null;

  /**
   * 오류 알림(문서가 있으면 알림 상자, 없으면 시작 화면). 글·섞은 글은 한 칸에 통째로 지금 언어로 옮기고(파일 이름 자리는 그대로 — 54차) 틀이 잡은 앱 글(까닭)도 옮긴다
   * (199차 — mixSpan ui, 언어를 바꾸면 다시 그리고 알림 상자는 relangToasts). 218차: 「이름: 까닭」(openUrl·openBuffer의 열기 오류)의 까닭도 그렇게 — 전에는 글 마디라
   * ensureViewer의 「3D 보기를 만들지 못했습니다: {0}」이 잡은 코어·앱 글을 번역층이 옮기지 않아 언어를 바꾸면 앞 언어·한국어 까닭이 남았다(WCAG 3.1.2).
   * 560차: own이면 지금 문서의 오류(다시 읽지 못함) — 새 문서를 열면 걷는다(dom.ts toast doc)
   * 224차: 31·218차의 조각 갈래(글 마디마다 — 사이 글 「: 」·「 (」·「)」는 번역층이 옮기지 않아 중국어에서도 반각)를 거두고 틀 열쇠로 잇는다(「{0}: {1}」 — 중국어 「：」, doc.ts emptyProgramParts)
   */
  private showError(msg: string | Mixed, act?: { label: string; run: () => void }, own = false): void {
    const m = typeof msg === 'string' ? [msg] : msg;
    this.error = plainText(m);
    this.errorMsg = m;
    this.errorAct = act ?? null;
    this.startFail = null;
    if (this.doc) {
      toast(this.errorNodes(), 'error', 8000, act, own);
      return;
    }
    this.startError.replaceChildren(...this.errorNodes(), ...actionNodes(this.errorAct));
    this.startError.hidden = false;
  }

  /** 유입 ④-1: 마지막 오류 글의 동작 단추(다른 사이트 받기 실패의 「원래 주소 열기」 — 시작 화면 오류 칸은 actionNodes, 문서가 있으면 알림 상자의 동작 단추) */
  private errorAct: { label: string; run: () => void } | null = null;

  private errorNodes(): (string | Node)[] {
    return [mixSpan(this.errorMsg, undefined, true)];
  }

  /**
   * 215차: 다시 열 길이 있는 열기(예제·최근 문서·?open= 주소)가 열 때 받는 조각(예제·3D 보기 코어)을 받지 못했다 — 211차 꼴 「{이름}을(를) 불러오지 못했습니다.」와
   * 「다시 시도」(그 열기를 처음부터 — 214차: 누른 다시 시도도 받지 못하면 「새로 고침」). 전에는 오류 칸·알림 상자에 까닭만(「파일을 받지 못했습니다(네트워크 오류).」 —
   * 다시 시도 없음, 예제·주소는 다시 누르거나 새로 고침뿐). 까닭(브라우저 글)은 콘솔에만. 자리는 showError와 같다 — 문서가 열려 있으면 알림 상자(211차 단축키 창과 같은 자리),
   * 없으면 시작 화면 오류 칸(알림 상자는 8초 뒤 사라져 시작 화면에 실패 글이 남지 않았다 — 앞 오류 글을 이 글과 버튼으로 바꾼다, 마지막 오류 — state().error — 도 이 글)
   */
  private openFailed(e: unknown, name: string, again: () => unknown): void {
    console.error(e);
    this.error = `${name}을(를) 불러오지 못했습니다.`;
    if (this.doc) return loadFailed(name, again);
    this.startFail = [name, again];
    this.renderStartFail();
  }

  /**
   * 215차: 시작 화면 오류 칸에 받기 실패 글과 그 버튼(dom.ts failParts — 알림 상자와 같은 셈: 누른 다시 시도도 받지 못하면 「새로 고침」, 셈 열쇠는 조각 이름이라 받으면 loadDone이 뺀다).
   * 오류 칸이 role=alert라 글·버튼을 바로 넣는다(탭 몸통 꼴 p[role=alert]는 겹친 알림 — 흐린 작은 글 .hint도 오류 칸에 맞지 않는다).
   * 초점: 옛 버튼이 초점을 가졌거나(예제 조각 다시 시도) 덮개(여는 중)를 띄운 것이 옛 버튼이면 새 버튼으로 — 덮개 동안은 오류 칸이 inert라 덮개가 걷힐 때(setBusy의 busyFrom
   * — 떼어진 옛 버튼이면 열기 칸으로 갔다). 덮개 밖에서 busyFrom을 바꿔도 다음 덮개가 새로 정한다
   */
  private renderStartFail(): void {
    const parts = failParts(...this.startFail!);
    const keep = this.startError.contains(document.activeElement) || this.startError.contains(this.busyFrom);
    this.startError.replaceChildren(...parts);
    this.startError.hidden = false;
    if (keep) (this.busyFrom = parts[2]).focus({ preventScroll: true });
  }

  private bindDrop(): void {
    // 254차: 들어간 칸 셈(depth) 대신 마지막으로 들어간 칸 — 끄는 동안 포인터 밑 칸이 지워지면(알림 닫힘·다시 그린 상태 막대·패널·목록) 그 칸의 dragleave가
    // 창에 오지 않아 셈이 남고, 창 밖으로 나가도 덮개가 앱을 가렸다. 브라우저는 새 칸 dragenter 다음에 옛 칸 dragleave를 보내니 들어간 그 칸을 떠날 때(창 밖·Esc 취소) 걷는다
    let over: EventTarget | null = null;
    const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    // 254차: 파일이 아닌 끌기(다른 페이지의 링크·그림)를 입력 칸 밖에 놓으면 브라우저가 그 주소로 옮겨 연 프로그램·깎기 결과를 잃었다 — 놓지 못함으로(입력 칸은 글 넣기 그대로).
    // 파일 끌기면 참. 278차: 그대로 두는 칸은 글을 받는 칸만 — 고르기 칸(select)은 키보드로는 글 칸(isEditableTarget)이나 놓은 글을 받지 않아
    // 브라우저가 그 링크로 옮겨 연 문서를 잃었다(재생 속도·정보 탭·깎기 탭)
    const take = (e: DragEvent): boolean => {
      const files = hasFiles(e);
      const t = e.target as HTMLElement;
      if (!files && isEditableTarget(t) && t.tagName !== 'SELECT') return false;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = files ? 'copy' : 'none';
      return files;
    };
    window.addEventListener('dragenter', (e) => {
      if (!take(e)) return;
      over = e.target;
      this.dropMask.hidden = false;
    });
    window.addEventListener('dragover', (e) => {
      // 278차: 끄는 동안 앞 열기가 끝나거나 여는 중 덮개가 떠 앱이 초점을 옮기면 생성자의 focusin 걷기(254차)가 덮개를 걷어 다음 칸 경계까지 보이지 않았다 —
      // 끌기가 이어지는 동안 다시 띄운다(끝난 뒤에는 이 사건이 오지 않아 남은 덮개 걷기는 그대로)
      if (take(e)) this.dropMask.hidden = false;
    });
    window.addEventListener('dragleave', (e) => {
      if (e.target !== over) return;
      over = null;
      this.dropMask.hidden = true;
    });
    window.addEventListener('drop', (e) => {
      if (!take(e)) return;
      over = null;
      this.dropMask.hidden = true;
      // 583차: 폴더가 있으면 안의 NC 파일을 모두(놓은 그때만 받을 수 있다)
      const entries = [...(e.dataTransfer?.items ?? [])].flatMap((i) => i.webkitGetAsEntry?.() ?? []);
      if (entries.some((x) => x.isDirectory)) return this.dropFolders(entries);
      const files = [...(e.dataTransfer?.files ?? [])];
      // 349차: Files 꼴인데 목록이 비면(메일 첨부·사진 앱처럼 파일 약속이나 폴더를 빈 목록으로 주는 브라우저) 덮개만 걷히고 알림 없이 끝났다 —
      // 공유 실패(shareErrorText) 꼴 오류 알림 하나(같은 놓기를 거듭해도 같은 글 하나 — 211차)
      if (!files.length) {
        toast('놓은 항목에서 파일을 받지 못했습니다. 열기로 직접 여십시오.', 'error', 8000);
        return;
      }
      // 여러 파일은 한 작업(주 프로그램 + 부프로그램 파일)으로
      if (files.length > 1) void this.openFiles(files);
      // 595차: 목표 모양 파일은 여는 형식이 아니라 연 프로그램과 견줄 것이다
      else if (this.doc?.nc && /\.(stl|3mf|obj)$/i.test(files[0]!.name)) this.dropTarget(files[0]!);
      else void this.openFile(files[0]!);
    });
  }

  /** 595차: 놓은 목표 모양과 견준다(정보 탭의 단추와 같은 길) */
  private dropTarget(f: File): void {
    const d = this.doc;
    if (!d) return;
    void loadPanelInfo().then(
      (m) => {
        // 받는 동안 다른 파일을 열었다
        if (this.doc !== d) return;
        this.togglePanel(true);
        m.startTarget(this.panel, d, f);
      },
      (e: unknown) => {
        console.error(e);
        loadFailed('견주기', () => this.dropTarget(f));
      },
    );
  }

  /** 583차: 놓은 폴더를 열거나 두 폴더를 견준다(folder.ts — 놓을 때 받는 조각) */
  private dropFolders(entries: FileSystemEntry[]): void {
    const turn = (): [number, number] => [this.openTurn, this.loadSeq];
    this.openTurn++;
    const from = turn();
    void import('./folder').then(
      (m) => {
        loadDone('폴더 열기');
        void m.dropFolders(entries, this.panel, turn, from);
      },
      (e: unknown) => {
        console.error(e);
        loadFailed('폴더 열기', () => this.dropFolders(entries));
      },
    );
  }

  // ───────────────────────── 문서·뷰어 ─────────────────────────

  /**
   * 뷰어를 만든다(첫 문서 — 코어 입구를 받을 때까지 기다린다). 이미 있으면 그대로.
   * 뷰어는 this.viewer로 쓴다(약속의 값으로 돌려주지 않는다 — 시험의 가짜 뷰어처럼 then이 있는 것도 그대로 두게)
   */
  private async ensureViewer(): Promise<void> {
    // 213차: 뷰어가 있으면 그대로 — 3D 보기 띠를 받지 못한 채면 이 문서 열기에 조용히 다시 받는다(uiRetry, 기다리지 않음)
    if (this.viewer) return this.uiRetry?.(true);
    // 측정 도구 조각(코어보다 훨씬 작다)도 함께 기다려 첫 문서가 보일 때 측정이 바로 켜지게 한다. 받지 못하거나 코어 뒤에도 늦으면
    // 기다리지 않고 연다(측정을 켤 때 FirstUse로 받는다)
    const measure = this.mlock ? null : this.ensureMeasureTools().catch(() => undefined);
    // 정보 탭의 공구 경로 부분(panel-info.ts — 54차에 첫 화면 JS에서 뺐다)도 함께 기다린다(늦거나 받지 못하면 정보 탭이 받은 뒤 다시 그린다)
    const info = loadPanelInfo().catch(() => undefined);
    let core: Awaited<ReturnType<typeof loadViewerCore>>;
    try {
      core = await loadViewerCore();
    } catch (e) {
      // 215차: 받기 실패를 까닭(cause)으로 넘긴다 — 다시 열 길이 있는 열기(openBuffer again)만 그것을 보고 「3D 보기을(를) 불러오지 못했습니다.」와 다시 시도(글은 그대로).
      // 218차: 글은 원문으로 — 받는 쪽(openBuffer showError 'reason')이 그릴 때 언어로 옮긴다(던질 때 옮기면 언어를 바꿔도 그 언어 글로 남았다)
      throw new Error(`3D 보기를 만들지 못했습니다: ${errorText(e)}`, { cause: e });
    }
    // 215차: 받으면 떠 있는 그 실패 알림을 닫는다(214차 꼴 — 다른 길로 열어 받아도)
    loadDone('3D 보기');
    if (measure) await settleWithin(measure, MEASURE_WAIT_MS);
    await settleWithin(info, MEASURE_WAIT_MS);
    if (this.viewer) return;
    this.viewEl.hidden = false;
    let v: Viewer3d;
    try {
      // 55차(코어 0.48.0 animate: 'auto'): 뷰 큐브·키 F·1~7·전체 보기·고른 것 맞춰 보기의 카메라 움직임이 움직임 줄이기 선호(prefers-reduced-motion)를 따르고,
      // 연 뒤 OS·브라우저 설정을 바꿔도 새로 고침 없이 따른다. 처음 맞춤(fit(false))·선반 앞 보기(setView('front', false))는 인자대로 늘 바로
      v = new core.Viewer3d(this.viewEl, { theme: this.theme, viewCubeSize: this.cubeSizeFor(), animate: 'auto' });
    } catch (e) {
      if (!this.doc) this.viewEl.hidden = true;
      // 107차: 코어 Error 글(WebGL2 없음 등)까지 지금 언어로 — 받는 쪽이 파일 이름과 섞는 "{파일}: …"에는 맞는 틀이 없어 통째로 한국어로 남았다.
      // 218차: 원문으로 던지고 받는 쪽(openBuffer showError 'reason')이 그릴 때·언어를 바꿀 때마다 그 언어로 옮긴다(107차는 던질 때 옮겨 언어를 바꾸면 굳은 글이 남았다)
      // 253차: 메모리 부족이면 읽기 밖 글(「메모리가 모자랍니다.」 — errorText read)
      throw new Error(`3D 보기를 만들지 못했습니다: ${errorText(e, false)}`);
    }
    this.viewer = v;
    this.applyThemeUi();
    // 262차: 브라우저 인쇄 동안 3D 보기를 지금 그림으로 바꿔 둔다(코어 GL 캔버스는 그린 뒤 버퍼가 비어 빈 칸일 수 있음 — 판단 띠 조각 doc-late.ts, 뷰어는 하나라 한 번)
    docLate().printShot(v);
    // 판재 문서는 보기에서 누르면 반투명 판 너머를 고른다(27차 — 코어 0.23.0 throughTranslucent: 판 안 구멍·포켓·홈을 누르면 그 가공(onPick → selectMprOp,
    // 가공 목록에서 고른 것과 같다), 뒤에 없으면 판).
    // 29차(코어 0.26.0 front): 알림 하나가 한 누르기의 판 너머 고르기(첫 인자)와 가장 앞 고르기(e.front)를 함께 받는다 — 판이 있는 장면이면 판 너머,
    // 아니면 가장 앞 면(예전 그대로). 판 너머 고르기는 포켓·홈 뚜껑을 지나간다(applyDoc — 코어 0.27.0 setItemPickThrough)
    v.onPick((p, e) => this.onPick(this.pickThrough ? p : (e.front ?? null), e.pointerType === 'keyboard'), { throughTranslucent: true, front: true });
    v.onMeasure((m) => this.onMeasure(m));
    // 단면 손잡이·키보드 붙잡기(56차 viewer-ui.ts — 코어와 함께 받았다. 받지 못했으면 그것만 없이).
    // 212차: 받지 못했으면 알림 상자에 「가상 커서을(를) 불러오지 못했습니다.」와 「다시 시도」(그 조각만 다시 받아 붙인다 — core.ts loadViewerUi; 전에는 글 없이 빠지고
    // 뷰어가 생긴 뒤 다시 받지 않았다). 늦게 붙여도 단면이 켜져 있으면 손잡이가 보이게 자리를 맞춘다
    // 213차: 알림의 「다시 시도」만이 아니라 띠가 필요한 때(다음 문서 열기·3D 보기 키 — uiRetry(true))에도 다시 받는다 — 212차는 알림이 닫히면(8초) 새로 고침뿐이었다.
    // 받는 동안은 uiRetry를 비워(받는 중 깃발) 두 길이 겹쳐 띠를 둘 붙이지 않고, 다시 받지 못하면 같은 알림(211차 같은 글 하나).
    // 조용한 다시 받기는 뷰어마다 셋까지(사용자 동작 두 곳에서만 부르고 되풀이가 고리가 되지 않게 — 그 뒤는 알림의 「다시 시도」만)
    let tries = 0;
    const attach = (): void => {
      const ui = viewerUi();
      if (!ui) {
        this.uiRetry = (auto) => {
          if (auto && tries++ > 2) return;
          this.uiRetry = undefined;
          void loadViewerUi().then(attach, attach);
        };
        return loadFailed('가상 커서', () => this.uiRetry?.());
      }
      // 214차: 받아 붙이면(조용한 다시 받기든 알림의 다시 시도든) 떠 있는 그 실패 알림을 닫는다 — 213차는 8초 남고 그 다시 시도는 아무것도 하지 않고 닫혔다
      loadDone('가상 커서');
      this.viewEl.append((this.secHandle = ui.makeSecHandle(() => this.viewer)));
      this.keySnap = new ui.KeySnap(this, core);
      this.placeSecHandle();
    };
    attach();
    v.onSectionChange((st) => this.renderSection((this.secState = st)));
    v.onCameraChange(() => this.placeSecHandle());
    this.renderSection((this.secState = null));
    // 그래픽 문맥을 잃으면(휴대폰이 앱을 뒤로 보냈다 돌아올 때 등) 되찾을 때까지 3D 보기 가운데에 안내(코어 0.25.0 알림 — 놓기는 쓰지 않아
    // 코어가 장면을 그대로 다시 올린다). 가운데라 위·아래 띠, 왼쪽 위 계산 표시, 오른쪽 위 뷰 큐브와 겹치지 않는다
    // 198차: 안내는 알림 영역이 아니다(role=status로 글과 함께 새로 붙어 첫 글을 읽지 않을 수 있었다) — 같은 글을 미리 붙여 둔 알림 영역에 잃을 때 한 번,
    // 되찾으면 비운다(다음에 잃을 때 같은 글도 바뀜이 되게)
    // 285차: 보이는 안내는 aria-hidden — 알림 영역(1화소로 자른 칸도 화면 읽기에 남음)과 같은 글이라 읽기 모드에서 두 번 읽혔다(197차 깎기 칩 꼴: 알림은 영역이 한 번)
    // 498차(리드 결정 12-11 — SKP 480과 같은 꼴: WebGL 규격의 문맥 되돌림 「Await a restorable drawing buffer」에는 기한이 없어 브라우저가 끝내 돌려주지 않을 수 있다):
    // 잃은 뒤 10초 안에 되찾지 못하면 안내 글을 할 일로 바꾼다(전에는 「다시 준비하는 중」이 끝까지 남았다). 알림 영역은 아직 잃음 글이거나 빈 때(언어를 바꾸면 비움)만 —
    // 그사이 판단 띠 새 줄 같은 다른 알림이 들어왔으면 덮지 않는다. 잃을 때마다 새 시계, 되찾으면 거둔다. 인쇄 덩이는 안내를 숨기지 않아(262차) 종이의 빈 3D 칸에도 이 글
    let lost: HTMLElement | null = null;
    let stuck: ReturnType<typeof setTimeout> | undefined;
    v.onContextLost(() => {
      if (lost) return;
      this.viewEl.append((lost = h('div', { class: 'gl-lost', 'aria-hidden': 'true' }, '그래픽을 다시 준비하는 중…')));
      this.said.textContent = lost.textContent;
      const note = lost;
      stuck = setTimeout(() => {
        if (lost !== note) return;
        const todo = '브라우저가 그래픽 장치를 아직 되돌려 주지 않았습니다. 계속 이대로면 페이지를 새로 고친 뒤 파일을 다시 여세요.';
        const said = this.said.textContent;
        if (!said || said === note.textContent) this.said.textContent = todo;
        note.textContent = todo;
      }, 10_000);
    });
    v.onContextRestore(() => {
      clearTimeout(stuck);
      lost?.remove();
      lost = null;
      this.said.textContent = '';
    });
    // 55차(코어 0.50.0): 코어가 장면 입력에서 빼거나 고친 것(좌표 NaN·아주 큰 값 등 — 해석기가 이미 거르므로 드물다)을 정보 탭 경고 목록에.
    // setScene·setMesh 안에서 찾았을 때 불린다(applyDoc도 setScene 뒤에 맞춘다)
    v.onSceneIssues(() => this.syncSceneIssues());
    // 첫 측정 점은 코어 알림이 없어(결과가 생길 때만) 떼기 뒤에 띠를 맞춘다(코어 듣기 다음, 버블 단계).
    // 101차: 손가락 탭으로 찍은 첫 점은 미리 보기도 없어 미리 보기 알림이 오지 않으므로 툴팁·잠금 버튼도 이 길(refreshBar → mlock.update)로만 맞는다
    // 214차: 3D 보기 캔버스의 첫 손가락 누름(둘째 손가락·끌기의 pointermove는 빼고 — 누름마다 한 번)에도 받지 못한 3D 보기 띠를 조용히 다시 받는다(uiRetry — 213차 뷰어마다 셋까지).
    // 손가락만 쓰는 기기는 3D 보기 키가 없어 213차에는 다음 문서 열기에서만 다시 받았다
    v.canvas.addEventListener('pointerdown', (e) => {
      if (e.isPrimary) this.uiRetry?.(true);
    });
    this.viewEl.addEventListener('pointerup', () => {
      if (v.measureMode) this.refreshBar();
    });
    this.attachMeasure();
  }

  /**
   * 키보드로 측정 점을 찍었다(56차 keysnap.ts — 첫 점은 코어 측정 알림이 없어 측정 띠·잠금 단추를 맞춘다).
   * 57차: 측정 모드의 가상 커서를 켜고 옮기고 끌 때도(포인터 이동이 없다 — 붙잡기 툴팁·방향 잠금 안내를 맞춘다)
   */
  keyMeasured(): void {
    this.refreshBar();
    this.mlock?.schedule();
  }

  /**
   * 측정 도구를 한 번 만든다(조각을 처음에 받는다 — 문서를 열 때 받기 시작한다). 받지 못하면 거부(다음 부름에서 다시 받는다).
   * 받는 사이 다른 부름이 먼저 만들었으면 그대로
   */
  private async ensureMeasureTools(): Promise<void> {
    if (this.mlock) return;
    const m = await loadMeasureTools();
    if (this.mlock) return;
    this.measureTools = m;
    // 원호 접선 잠금: 첫 측정 점에 닿는 원호(G2/G3·판재 윤곽 호 — 첫 점마다 한 번, 코어가 실은 선분 식별자로) 가운데 커서 아래 점이
    // 그 위에 있는 것의 접선(재생 중이면 그린 이동까지 — tangent.ts ArcTangents.ofDoc)
    const tangents = new m.ArcTangents();
    // 방향 잠금(Shift가 없는 손가락 기기): 둘째 점 방향을 잡는 동안만 보이는 잠금 단추, 띠 위 알림, 커서 옆 붙잡기 툴팁
    const lock = new m.MeasureLock({
      viewer: () => this.viewer,
      touch: () => this.touch,
      layer: this.viewEl,
      changed: () => this.renderStatus(),
      arcTangent: (a, p) => (this.doc ? tangents.ofDoc(this.doc, a, p) : null),
      tangentBy: () => tangents.by,
      // 3D 보기 위에 떠서 코어 거리 글상자를 가리는 띠(휴대폰 측정 띠·해석 판단 띠·재생 띠 — 뷰 큐브는 잠금 손잡이가 찾는다)
      overlays: () => [this.measureBar, this.noticeBar, this.playStrip.el],
    });
    this.mlock = lock;
    // 끌어온 점 단추(손가락은 머무르기가 없다 — 정밀 조준 중 다른 손가락으로 누르면 십자선 아래 붙잡은 점을 코어 setMeasureTrackPoints로).
    // 조준 중이거나 기억한 점이 있을 때만 보인다(조준을 시작하고 마칠 때 attachMeasure의 onChange가 맞춘다)
    const track = new m.TrackPick({
      viewer: () => this.viewer,
      touch: () => this.touch,
      aiming: () => !!this.aim?.aiming,
      flash: (text, ms, kind) => lock.showFlash(text, ms, kind),
      changed: () => this.refreshBar(),
    });
    this.mtrack = track;
    this.measureActs.prepend(lock.button, track.button);
    this.measureBar.append(lock.flash);
    // 193차: 알림이 뜨고 지면(빈 1화소 ↔ 글) 크기가 바뀌어 아래쪽 띠 관찰이 liftToasts를 다시 부른다(측정 도구는 한 번만 만든다 — 관찰도 한 번)
    this.bandRo?.observe(lock.flash);
    this.attachMeasure();
  }

  /** 뷰어와 측정 도구가 다 있으면 한 번: 정밀 조준(길게 눌러 십자선 — 떼면 코어가 그 자리를 누른 것으로)과 잠금 툴팁을 캔버스에 붙인다 */
  private attachMeasure(): void {
    const v = this.viewer;
    const m = this.measureTools;
    const lock = this.mlock;
    if (!v || !m || !lock || this.aim) return;
    this.labelFormat();
    // 십자선·손가락 자리는 코어 거리 글상자가 비키게 잠금 손잡이가 코어에 넘긴다(코어 0.13.0 setMeasureLabelAvoid)
    // 조준을 시작하고 마칠 때 측정 띠의 끌어온 점 단추를 보이고 숨긴다(measure-track.ts)
    this.aim = new m.TouchAim(v.canvas, {
      enabled: () => !!this.doc && v.measureMode && !this.busy,
      layer: this.aimLayer,
      onMove: (_at, finger) => lock.setAim(finger),
      onChange: () => this.mtrack?.update(),
    });
    lock.attach(v);
  }

  /**
   * 코어가 캔버스에 그리는 측정 거리 글상자("거리 … mm")를 화면 언어로(32차 — 측정 도구 조각 measure-label.ts, 코어 setMeasureFormat).
   * 그릴 때 문서 언어를 읽으므로 언어를 바꾸면 다시 넘겨 다시 그리게 한다. 조각을 받기 전에는 코어 기본(한국어) 글.
   * 33차: 수·자릿수·단위 글은 코어가 글 꼴의 둘째 인자로 넘긴다(코어 0.31.0 — 장면을 몰라도 된다)
   */
  private labelFormat(): void {
    if (this.viewer && this.measureTools) this.viewer.setMeasureFormat(this.measureTools.measureLabelFormat(undefined, () => !!this.doc?.nc?.lathe));
  }

  private setDoc(d: NcDoc): void {
    this.stopPlay();
    dropDocToasts();
    // 575차: 앞 문서를 견주던 해석 워커도 끝낸다
    if (d !== this.doc) this.doc?.compare?.drop();
    this.doc = d;
    // 294차: 길이 글 자리(인치 문서 넷째 — 화면 글을 키보드 알림·제어기 관례와 같게)는 그리기 전에
    setLengthUnits(d.scene.units);
    this.sim?.docChanged(d);
    this.error = null;
    this.root.classList.remove('no-doc');
    this.startError.hidden = true;
    this.startEl.hidden = true;
    this.viewEl.hidden = false;
    this.panel.show(d);
    this.panel.setOpen(this.panelOpen);
    this.applyDoc(d, null);
    this.docNameEl.textContent = d.name;
    this.docNameEl.title = d.name;
    // 328차(WCAG 1.3.2): 탭 제목·방문 기록·인쇄 머리는 CSS로 가둘 수 없어 방향 글자·오른쪽 글자가 든 이름은 FSI…PDI로(꼬리 「 - 앱 이름」이 뒤집히지 않게 — 언어 바꿈은 꼬리만 옮긴다)
    document.title = `${isolateText(d.name)} - ${APP_TITLE}`;
    this.renderToolbar();
    this.renderStatus();
    const w = d.scene.warnings?.length ?? 0;
    // 선반 자동·소수점 없는 좌표·판별한 방언은 3D 보기 위 띠로(행동 단추와 함께), 경고는 알림으로
    this.renderNotices(false);
    // 178차: 새 문서는 재생을 멈추고 재생 자리가 없다 — 재생 띠도 맞춘다(패널을 닫고 재생하던 띠가 옛 시간·줄 글로 남았다)
    this.refreshPlayStrip();
    if (w) toast(`해석 경고 ${fmtInt(w)}개 — 패널의 "정보" 탭에서 볼 수 있습니다.`, 'info', 4500, undefined, true);
    // 코어 0.9.0부터 캔버스는 키보드 초점(:focus-visible)에 테두리를 그린다. 스크립트 초점은 브라우저가 입력 없이 연 경우(?sample·
    // 공유·파일 연결로 연 첫 화면)에도 테두리를 보이므로, 앞서 초점을 가진 것이 키보드 초점이었을 때만(열기 단추·최근 문서를 키보드로) 보인다
    const prev = document.activeElement;
    const keyboard = !!prev && prev !== document.body && matchesFocusVisible(prev);
    // 291차: 다른 웹페이지에 넣은 틀(iframe)은 틀 문서에 초점이 있을 때만 — 부모 페이지에 초점이 있는 동안 부모가 넘긴 파일·?sample을 열면 3D 보기가 초점을 가져가
    // 부모 페이지에서 치던 글·굴림 화살표·스페이스·단축키를 받았다(<opencad-viewer src>는 쪽을 열 때마다). 틀 안에서 연 것·넣지 않은 화면은 그대로
    // 317차(WCAG 2.2.4 끼어듦): 읽는 동안(뒤 — 워커) 사용자가 덮개 밖 다른 칸(제목·도구 막대 버튼·연 메뉴·알림)으로 옮겼으면 읽기 끝이 그 초점을 3D 보기로 빼앗지 않는다 —
    // 전에는 연 설정 메뉴가 닫히고 하던 자리를 잃었다. 옮기지 않았으면(덮개가 뜬 때 그 칸·초점 없음·덮개가 돌려준 작업 영역 칸) 전처럼 3D 보기
    const moved = !!prev && prev !== document.body && prev !== this.busyHad && !this.workspace.contains(prev);
    if (!moved && (!isFramed() || document.hasFocus())) this.viewer?.canvas.focus({ preventScroll: true, focusVisible: keyboard } as FocusOptions);
    // The first scene may fit while the start screen still has the old canvas
    // size. Let the panel layout and ResizeObserver settle before fitting it.
    const viewer = this.viewer;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.doc === d && this.viewer === viewer) viewer?.fit(false);
    }));
  }

  /** 문서의 장면과 보기 상태를 뷰어에 올린다(cam을 주면 그 카메라를 지킨다, 552차: dir만 주면 그 방향으로 전체 보기) */
  applyDoc(d: NcDoc, cam: ReturnType<Viewer3d['getCamera']> | null, dir: ReturnType<Viewer3d['getCamera']> | null = null): void {
    const v = this.viewer;
    if (!v) return;
    // 깎기 시뮬레이션이 켜져 있으면 문서 장면 + 소재 그물(sim.ts)
    const base = this.sim?.sceneFor(d) ?? d.scene;
    // 575차: 견주는 동안은 빠진 길·더해진 길을 덧그린다(compare-ui.ts)
    const scene = d.compare?.overlay(base) ?? base;
    v.setScene(scene, { keepView: !!cam });
    this.syncSceneIssues();
    // 판재: 반투명 판 너머 고르기(측정·누르기)가 판 안 포켓·홈 그물에서 멈추게(코어 0.24.0 — 그림은 그대로, setScene이 겉모습을 비우므로 장면마다).
    // 29차(코어 0.27.0): 뚜껑(판 면 자리)은 지나가고 벽·바닥과 바닥의 구멍에서 멈춘다 — 판 위에서 포켓 바닥·그 구멍을 잰다
    const through = boardThrough(scene);
    for (const id of through ?? []) {
      v.setItemPickOpaque(id, true);
      const lid = boardLid(scene, id);
      if (lid) v.setItemPickThrough(id, [lid]);
    }
    this.pickThrough = !!through;
    this.keySnap?.sync();
    if (cam) v.setCamera(cam);
    // 552차: 새 장면 맞춤(남동 등각 + 전체 보기) 뒤 보던 방위각·앙각으로 돌려 그 방향으로 맞춘다(투영·굴림은 코어가 이미 이음 — fit은 거절하지 않음)
    else if (dir) {
      v.setCamera({ ...v.getCamera(), yaw: dir.yaw, pitch: dir.pitch });
      v.fit(false);
    }
    // 선반: XZ 단면이 보이게 앞에서
    else if (sceneFeatures(d.scene).lathe) v.setView('front', false);
    // 578차: 공구 방향 선은 고르기·측정에서 뺀다(그 끝점은 프로그램에 없는 점이다)
    if (d.nc?.dirs) v.setItemOpacity('tool-dir', 1, { pickable: false });
    for (const g of d.hiddenGroups) v.setGroupVisible(g, false);
    v.highlight(d.highlight.length ? d.highlight : null);
    // 새 장면은 코어가 찍은 측정 점과 방향 잠금을 지운다(측정 모드는 그대로)
    this.aim?.cancel();
    d.measure = null;
    this.mlock?.reset();
    this.applyPlayback(d);
    this.updateSegHighlight();
  }

  private applyThemeUi(): void {
    const t = this.theme;
    document.documentElement.dataset.theme = t;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#e2e5ea' : '#232830');
    this.themeBtn.innerHTML = `${icon(t === 'light' ? 'moon' : 'sun')}<span class="lbl">설정</span><span class="caret">${icon('chevron')}</span>`;
    this.themeBtn.title = '앱 설정';
    this.themeBtn.setAttribute('aria-label', '앱 설정');
    this.viewer?.setTheme(t);
  }

  setTheme(t: ThemeName, remember = false): void {
    this.theme = t;
    if (remember) this.themePicked = writeThemePref(this.storage, t) || true;
    this.applyThemeUi();
  }

  // ───────────────────────── 고르기·강조 ─────────────────────────

  private onPick(p: Pick3d | null, key = false): void {
    const d = this.doc;
    if (!d) return;
    // 559차: 이송·드릴 선과 겹친 급속을 고르면 그 위에 그려 보이는 선으로(doc-late.ts)
    if (p) p = docLate().drawnPick(d, this.viewer!, p, key);
    d.pick = p;
    if (!p) {
      this.clearSelection();
      return;
    }
    if (d.compare?.pick(p)) return;
    if (p.section || p.id.startsWith('sim-')) {
      // 단면 잘린 면(원본 번호 −1)·깎인 소재 그물: 줄 고르기·강조는 하지 않는다
      this.setHighlight([]);
      d.selKey = null;
      this.selectLine(-1, []);
      this.panel.onPick(true);
      return;
    }
    if (d.nc && (p.kind === 'line' || p.kind === 'point') && p.id.startsWith('nc-')) {
      // NC 선분·구멍: 원본 번호 = 이동 번호 → 그 줄
      const move = p.index;
      const line = move >= 0 && move < d.nc.moves.count ? d.nc.moves.line[move]! : -1;
      this.setHighlight([]);
      this.selectLine(line, move >= 0 ? [move] : [], true);
      return;
    }
    if (isPanelKind(d.kind) && /^mpr-op-\d+$/.test(p.id)) {
      this.selectMprOp(Number(p.id.slice(7)), true);
      return;
    }
    if (isPanelKind(d.kind) && (p.id === 'mpr-hole-centers' || p.id === 'mpr-other-pos')) {
      this.selectMprOp(p.index, true);
      return;
    }
    this.setHighlight([p.id]);
    d.selKey = null;
    this.selectLine(-1, []);
    this.panel.onPick(true);
  }

  private onMeasure(m: MeasureResult | null): void {
    const d = this.doc;
    if (!d) return;
    // 원호 접선 잠금으로 찍은 둘째 점은 결과에 "접선 방향"으로(코어 종류는 나란함), 끌어온 축 위에 찍은 점은 "끌어온 점에서 X축"으로(코어 0.16.0),
    // 끌어온 점 안내 선이 만나는 점은 "… · X축 위"처럼(31차 — 이름은 측정 도구 조각이 짓는다)
    const pts = this.viewer?.measurePoints ?? [];
    const marks = m ? { ...(this.mlock?.tangentResult(m) ? { tangentB: true } : {}), ...docLate().trackMarks(pts), ...this.measureTools?.trackDirNames(pts) } : {};
    d.measure = m && Object.keys(marks).length ? { ...m, ...marks } : m;
    this.panel.onMeasure();
    this.renderStatus();
    // 둘째 점을 찍으면 코어가 잠금을 푼다(잠금 단추·툴팁)
    this.mlock?.schedule();
  }

  fitItems(ids: string[]): void {
    if (ids.length) this.viewer?.fitItems(ids);
  }

  /** 코어가 지금 장면 입력에서 빼거나 고친 것(55차 — 코어 0.50.0 sceneIssues, 정보 탭 "3D 보기 경고"). 뷰어가 없으면 빈 목록 */
  sceneIssues(): readonly SceneIssue[] {
    const list = this.viewer?.sceneIssues;
    return Array.isArray(list) ? list : [];
  }

  /**
   * 코어 장면 알림이 바뀌었으면 정보 탭을 다시 그리고, 그 문서에서 처음 생겼으면 한 번 알린다(setScene 뒤·onSceneIssues).
   * 새 문서는 패널을 먼저 그리고 장면을 올리므로(setDoc) 문서가 바뀌면 앞 문서의 알림이 남지 않게 다시 그린다
   */
  private syncSceneIssues(): void {
    const list = this.sceneIssues();
    const key = list.map((i) => `${i.code}|${i.kind}|${i.id ?? ''}|${i.field ?? ''}|${i.count}`).join(';');
    const s = this.sceneIssueState;
    if (s.doc === this.doc && s.key === key) return;
    const fresh = s.doc !== this.doc || !s.key;
    this.sceneIssueState = { doc: this.doc, key };
    if (this.doc?.panelTab === 'info' && (s.key || key)) this.panel.refresh();
    if (list.length && fresh) toast(`3D 보기 경고 ${fmtInt(list.length)}개 — 패널의 "정보" 탭에서 볼 수 있습니다.`, 'info', 4500, undefined, true);
  }

  setHighlight(ids: string[]): void {
    const d = this.doc;
    if (!d) return;
    d.highlight = ids;
    this.viewer?.highlight(ids.length ? ids : null);
  }

  /** 코드 줄 고르기: 그 줄의 이동을 선분 강조로 보인다(moves를 주면 그것만) */
  selectLine(line: number, moves?: number[], reveal = false): void {
    const d = this.doc;
    if (!d) return;
    // 520차: 판재 문서는 어느 길로 골라도(코드 줄 누름·찾기·↑↓·경고·자동화 API) 그 줄이 든 가공을 함께 — 전에는 누름·찾기만 그래서 ↑↓·경고로 옮기면 3D 강조와 상태 막대가 앞 가공에 남았다
    if (d.mpr && !moves) this.selectMprOp(mprOpAtLine(mprOps(d.scene), line));
    d.selLine = line;
    d.selMoves = moves ?? (d.nc && line >= 0 ? lineMoveList(d.nc, line) : []);
    // 559차: 3D에서 누른 것(pick)은 고른 이동이 바로 그 이동일 때만 남긴다 — 이동 걷기(← →)·급속 사건 목록은 이동을 주어, 앞에서 누른 급속의 상태·좌표가 새 줄 이름과 함께 남았다
    if (!moves || (moves.length && moves[0] !== d.pick?.index)) d.pick = null;
    this.updateSegHighlight();
    this.panel.onSelectLine(reveal);
    this.renderStatus();
  }

  /** MPR 가공 고르기(음수면 고른 것 지우기 — 깎기 탭 가공 하나씩 따라가기의 깎기 전) */
  selectMprOp(i: number, reveal = false): void {
    const d = this.doc;
    if (!d) return;
    if (i < 0) {
      this.clearSelection();
      return;
    }
    const id = `mpr-op-${i}`;
    const has = d.scene.meshes.some((m) => m.id === id) || d.scene.lines.some((l) => l.id === id);
    this.setHighlight(has ? [id] : []);
    d.selKey = String(i);
    d.selLine = mprOps(d.scene)[i]?.line ?? -1;
    d.selMoves = [];
    this.updateSegHighlight();
    this.panel.onPick(reveal);
    this.renderStatus();
  }

  private clearSelection(): void {
    const d = this.doc;
    if (!d) return;
    d.pick = null;
    d.selKey = null;
    this.setHighlight([]);
    this.selectLine(-1, []);
    this.panel.onPick();
  }

  /** 고른 이동(코드 줄)의 선분을 뷰어의 선분 강조로: 보이는 부분은 굵게, 가려진 부분은 흐리게(색은 테마 강조색) */
  private updateSegHighlight(): void {
    const d = this.doc;
    const v = this.viewer;
    if (!v) return;
    // 251차: 원점에서 먼 장면의 선분은 묶음 원점 기준(코어 SegmentHighlightOptions.origin)
    v.setHighlightSegments(d && d.selMoves.length ? docLate().moveSegments(d.scene, d.selMoves) : null, { width: 3, hidden: 0.35, origin: d ? pathOrigin(d.scene) : undefined });
  }

  // ───────────────────────── 보기 명령 ─────────────────────────

  get projection(): 'perspective' | 'orthographic' {
    return this.viewer?.getProjection() ?? 'perspective';
  }

  /**
   * 510차: 모형을 화면에서 오른쪽(dx > 0)·위(dy > 0)로 화면 높이의 dx·dy배 옮긴다. 셈은 문서를 연 뒤 받는 조각(doc-late.ts panView — 코어 camera 셈을
   * 첫 화면에 끌어오지 않게; 뷰어가 있으면 코어와 함께 받아 있다)
   */
  private panBy(dx: number, dy: number): void {
    const v = this.viewer;
    if (v) v.setCamera(docLate().panView(v.getCamera(), dx, dy));
  }

  setProjection(p: 'perspective' | 'orthographic'): void {
    this.viewer?.setProjection(p);
    this.renderToolbar();
  }

  setRenderMode(m: RenderMode): void {
    this.viewer?.setRenderMode(m);
    this.renderToolbar();
  }

  // 격자·뷰 큐브·좌표축 켜짐 상태는 뷰어 코어가 가진다(gridVisible 등). 뷰어가 없으면 막대 단추가 꺼져 있어 부를 일이 없다
  toggleGrid(on?: boolean): void {
    const v = this.viewer;
    if (!v) return;
    v.setGridVisible(on ?? !v.gridVisible);
    this.renderToolbar();
  }

  toggleCube(on?: boolean): void {
    const v = this.viewer;
    if (!v) return;
    v.setViewCubeVisible(on ?? !v.viewCubeVisible);
    this.renderToolbar();
    this.mlock?.schedule();
  }

  toggleAxes(on?: boolean): void {
    const v = this.viewer;
    if (!v) return;
    // 139차: 왼쪽 아래 축 표시와 함께 격자의 장면 안 X·Y축선도(코어 0.113.0 축선 모양 hidden — 전에는 격자를 켠 채 끄면 축선이 남았다).
    // 켜면 모양 없음(처음 뷰어와 같은 그림). 격자 버튼·새 문서에도 남는다(뷰어가 든다)
    const show = on ?? !v.axesVisible;
    v.setAxesVisible(show);
    v.setAxesStyle({ hidden: !show });
    this.renderToolbar();
  }

  /** 지금 화면에 맞는 뷰 큐브 크기(휴대폰은 작게) */
  private cubeSizeFor(): number {
    return isPhone() ? CUBE_NARROW : CUBE_WIDE;
  }

  get measuring(): boolean {
    return !!this.viewer?.measureMode;
  }

  /** 손가락이 주인 기기인지: 안내에서 키(Esc) 설명을 빼고 길게 누르기(정밀 조준)를 알린다 */
  get touch(): boolean {
    return !!this.coarse?.matches;
  }

  get phone(): boolean {
    return isPhone();
  }

  /**
   * 파일 고르기의 확장자 거르기(accept). 휴대폰은 accept의 확장자(.nc·.mpr 등)를 시스템 형식으로 못 바꾸면 그 파일을 흐리게 해
   * 고르지 못하게 한다(iOS) — 손가락 기기는 거르지 않고 고른 뒤 내용을 보고 가린다(openFile·워커 checkNcInput).
   */
  private syncAccept(): void {
    if (this.touch) this.fileInput.removeAttribute('accept');
    else this.fileInput.accept = fileAccept();
  }

  /** 측정 중이거나 측정 도구 조각을 받는 동안 켜려는지(측정 단추 눌림·다시 누르기가 이것을 따른다) */
  private get measureWanted(): boolean {
    return this.measuring || !!this.measureFirstUse.wanted;
  }

  toggleMeasure(on = !this.measureWanted): void {
    const v = this.viewer;
    if (!v) return;
    const lock = this.mlock;
    if (!lock) {
      // 측정 도구 조각을 아직 받지 못했다: 받은 뒤에 켠다(받는 동안 다시 누르기·Esc는 바람을 거둔다 — 받기는 한 번)
      this.measureFirstUse.request(on || null);
      this.renderToolbar();
      this.renderStatus();
      return;
    }
    if (on !== v.measureMode) this.aim?.cancel();
    const had = document.activeElement;
    v.setMeasureMode(on);
    this.syncMeasureSnap();
    lock.reset();
    if (!on && this.doc) this.doc.measure = null;
    this.panel.onMeasure();
    this.renderToolbar();
    this.renderStatus();
    this.refreshPlayStrip();
    this.toOpener(had, this.measureBar, 'measure');
  }

  /** 측정을 켤 때 받던 측정 도구 조각이 왔다(또는 받지 못했다): 그때까지 바랐으면 켜고, 받지 못했으면 바랐을 때만 알린다 */
  private measureArrived(want: true | null, error: unknown): void {
    if (error) {
      // 108차: 끼운 까닭(「파일을 받지 못했습니다(네트워크 오류).」 같은 앱 글)까지 화면 언어로(uiText — 번역층은 {0} 자리 값을 그대로 둔다).
      // 202차: 원문을 든 mixSpan(ui — uiText와 같은 글)으로 담아 언어를 바꾸면 새 언어로 다시 옮긴다(dom.ts relangToasts)
      if (want) toast(isChunkLoadError(error) ? measureFailText(navigator.onLine !== false) : [mixSpan(mix`측정 도구를 열 수 없습니다: ${errorParts(error, false)}`, undefined, true)], 'error', 8000);
    } else if (want && this.mlock && this.viewer && this.doc) {
      this.toggleMeasure(true);
      return;
    }
    this.renderToolbar();
    this.renderStatus();
  }

  togglePanel(on = !this.panelOpen): void {
    const had = document.activeElement;
    this.panelOpen = on;
    this.panel.setOpen(on);
    this.renderToolbar();
    this.toOpener(had, this.panel.el, 'panel');
    this.refreshPlayStrip();
    // 좁은 화면에서는 시트가 3D 보기 높이를 바꾸므로 크기가 정해진 뒤 다시 맞춘다
    if (window.innerWidth < NARROW_WIDTH && this.viewer) requestAnimationFrame(() => requestAnimationFrame(() => this.viewer?.fit(false)));
  }

  /**
   * 154차: 칸 안에서 누른 닫기(패널 「패널 닫기」, 측정 띠 「측정 끝내기」·띠 안 Esc)로 그 칸이 숨으면 HTML focus fixup이 남은 초점을 문서로 보낸다 —
   * 초점이 그 칸 안이었을 때만 연 버튼(막대 「패널」·「측정」 — 두 폭에 다 있고 다시 누르면 다시 엶)으로(153차 차례: 연 버튼 → 남는 칸 → 3D 보기).
   * 초점이 그 밖이거나 칸이 남으면 그대로
   */
  private toOpener(had: Element | null, box: HTMLElement, key: string): void {
    if (box.hidden && box.contains(had)) this.tools[key]?.el.focus({ preventScroll: true });
  }

  setGroupVisible(g: string, on: boolean): void {
    const d = this.doc;
    if (!d) return;
    if (on) d.hiddenGroups.delete(g);
    else d.hiddenGroups.add(g);
    this.viewer?.setGroupVisible(g, on);
  }

  groups(): { name: string; visible: boolean; count: number }[] {
    return this.viewer?.groups() ?? [];
  }

  /**
   * 244차: 그림을 만드는 중(코어 toBlob — 큰 캔버스는 오래 걸림). 그 사이 막대 버튼을 또 누르면(두 번 누름) 그림·내려받기·trackExport가 둘이었다 — 둘째는 받지 않고
   * 끝나면(실패 길도) 푼다. 버튼을 막지(disabled) 않는 것은 누른 버튼의 초점이 문서로 빠지지 않게
   */
  private pngBusy = false;

  async savePng(): Promise<void> {
    // 282차: 그림이 둘째 누름 전에 끝나면(작은 캔버스 — 깃발은 그리는 동안만) 두 번 누름에 PNG가 둘이었다 — 둘째·셋째 click은 받지 않는다(oneShot)
    oneShot();
    const v = this.viewer;
    const d = this.doc;
    if (!v || !d || this.pngBusy) return;
    this.pngBusy = true;
    try {
      // 106차(코어 0.114.0): 그래픽 문맥을 잃은 동안(가운데 안내가 뜬 동안)은 코어가 빈 그림 대신 거절해 아래 catch 알림이 된다
      const b = await v.toBlob('image/png');
      // 350차(STEP 359차 꼴): 기다리는 사이 다른 파일을 열어 문서가 바뀌었으면 떠난 문서의 그림·알림을 버린다(다시 읽기는 같은 문서 — 그대로 저장)
      if (this.doc !== d) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      // 267차: 문서 이름은 남의 글 — 금지·제어·방향 글자·예약 이름·255바이트·빈·점 이름을 한 곳에서 다듬는다(문서가 있어 판단 띠 조각을 받은 뒤)
      a.download = docLate().safeFileName(d.name.replace(/\.[^.]+$/, ''), '.png');
      a.click();
      trackExport('png');
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('지금 화면을 PNG로 저장했습니다.', 'info', 2500);
    } catch (e) {
      // 350차: 떠난 문서의 실패도 알림 없이 버린다(335차 늦은 오류 꼴)
      if (this.doc !== d) return;
      // 107차: 까닭(코어 Error 글)까지 화면 언어로 — 번역층은 {0} 자리 값을 그대로 둔다(uiText와 같은 글 — 202차: 원문을 든 mixSpan)
      // 253차: 메모리 부족(그림·임시 주소를 만들 메모리)은 읽기 밖 글
      // 325차: 날 글(브라우저 캔버스 글 등)은 lang="en" 자리(protocol.ts errorParts — 측정 도구·깎기 조각 알림도)
      toast([mixSpan(mix`그림을 저장하지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error');
    } finally {
      this.pngBusy = false;
    }
  }

  // ───────────────────────── 소재 깎기 시뮬레이션(sim.ts를 켤 때 받는다) ─────────────────────────

  private ensureSim(): Promise<SimView> {
    if (!this.simLoad) {
      const app = this;
      const host: SimHost = {
        get viewer() {
          return app.viewer;
        },
        get doc() {
          return app.doc;
        },
        viewLayer: this.viewEl,
        refreshScene: () => {
          if (this.doc && this.viewer) this.applyDoc(this.doc, this.viewer.getCamera());
        },
        holdScene: () => (this.viewer?.measurePointCount ?? 0) > 0 || !!this.aim?.aiming,
        selectLine: (l, m, r) => this.selectLine(l, m, r),
        selectMprOp: (i, r) => this.selectMprOp(i, r),
        panelOpen: () => this.panelOpen,
        measuring: () => this.measuring,
        busy: () => this.busy,
        // 189차: 붙인 따라가기 띠도 재생 띠처럼 크기를 보고 재어 판단 띠·알림이 그 위로(띠는 떼지 않고 숨기기만 하니 관찰은 한 번)
        stripAdded: (el) => {
          this.simStrip = el;
          this.bandRo?.observe(el);
        },
        refreshPanel: () => {
          if (this.doc?.panelTab === 'sim') this.panel.refresh();
        },
        renderToolbar: () => this.renderToolbar(),
      };
      // 215차: 받으면 소재 깎기 메뉴 길의 실패 알림을 닫는다(214차 꼴 — 깎기 탭 몸통의 다시 시도로 받아도)
      const p = import('./sim').then((m) => (loadDone('소재 깎기'), (this.sim = new m.SimView(host))));
      this.simLoad = p;
      p.catch(() => {
        if (this.simLoad === p) this.simLoad = null;
      });
    }
    return this.simLoad;
  }

  /** 깎기 시뮬레이션 켜고 끄기(on을 주지 않으면 바꾼다) */
  async setSim(on?: boolean, opts?: Parameters<SimView['setOptions']>[0]): Promise<void> {
    let s: SimView;
    try {
      s = await this.ensureSim();
    } catch (e) {
      // 215차: 조각을 받지 못했으면(isChunkLoadError — 측정 도구 measureArrived와 같은 가름) 까닭(브라우저 글)은 콘솔에만, 211차 틀(이름은 메뉴 항목 글)과
      // 「다시 시도」(그 깎기를 처음부터 — 214차: 누른 다시 시도도 받지 못하면 「새로 고침」). 전에는 까닭을 낀 글 4초에 다시 시도가 없었다
      if (isChunkLoadError(e)) {
        console.error(e);
        return loadFailed('소재 깎기', () => void this.setSim(on, opts));
      }
      // 108차: 받기 실패가 아닌 오류(조각은 왔는데 만들지 못함 등)는 까닭(errorText)까지 화면 언어로(202차: 원문을 든 mixSpan — 언어를 바꾸면 따라감)
      toast([mixSpan(mix`시뮬레이션을 불러오지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error');
      return;
    }
    if (opts) s.setOptions(opts);
    s.setOn(on ?? !s.on);
  }

  /** 211차: 깎기 조각 받기(패널 waitTab이 받는 중·받지 못함을 이 함수로 센다 — 한 함수) */
  private readonly simLoader = (): Promise<unknown> => this.ensureSim();

  /**
   * 패널 "깎기" 탭(모듈을 받기 전이면 받은 뒤 다시 그린다 — 정보 탭 조각과 같은 panel.ts waitTab). 211차: 받지 못했으면 실패 글과 「다시 시도」 —
   * 전에는 「불러오는 중…」에 멈췄다(다른 탭에 갔다 와야 다시 받았다)
   */
  simPick(): SimView | null {
    return this.sim;
  }

  renderSimTab(body: HTMLElement, d: NcDoc, was?: string): void {
    if (this.sim) return this.sim.renderTab(body, d, was);
    this.panel.waitTab(this.simLoader, '깎기');
  }

  // ───────────────────────── 재생 ─────────────────────────

  get isPlaying(): boolean {
    return this.playing;
  }

  private canPlay(): boolean {
    return !!this.doc?.nc && this.doc.nc.moves.count > 0;
  }

  /** 재생 시각을 정한다(null = 전체 경로) */
  seek(sec: number | null): void {
    const d = this.doc;
    if (!d?.nc) return;
    const total = totalTime(d.nc.timeline);
    d.playSec = sec === null ? null : Math.max(0, Math.min(total, sec));
    d.playMove = -1;
    this.applyPlayback(d);
    this.notifyPlayback();
    this.renderToolbar();
  }

  /** 재생 자리를 이동 i가 끝난 곳으로(한 이동씩 걷기·여기까지 그리기) */
  seekMove(i: number): void {
    const d = this.doc;
    if (!d?.nc || i < 0 || i >= d.nc.moves.count) return;
    this.stopPlay();
    d.playSec = moveEndTime(d.nc.timeline, i);
    d.playMove = i;
    this.applyPlayback(d);
    this.notifyPlayback();
    this.renderToolbar();
  }

  /**
   * 한 이동씩 앞·뒤로(delta, Shift면 10). 전체 경로를 보고 있으면 앞으로는 처음부터, 뒤로는 끝부터.
   * 538차: 재생 자리는 이동 끝 사이에 있을 수 있다 — 처음(0초, 첫 이동 앞)·시간 막대로 옮기거나 재생을 멈춘 이동 가운데. 다음 이동은 지금 이동의 끝(처음이면 첫 이동의 끝),
   * 이전 이동은 앞 이동의 끝이고 첫 이동 앞이면 처음(처음 단추와 같은 자리). 전에는 이동 번호만 보고 세어 처음 → 다음 이동이 첫 이동을 건너뛰어 둘째 이동 끝으로,
   * 이동 가운데의 다음 이동이 그 이동의 끝을 건너뛰었고, 처음·첫 이동 가운데의 이전 이동은 첫 이동 끝으로 시간을 앞으로 옮겼다
   */
  stepMove(delta: number): void {
    const d = this.doc;
    if (!d?.nc || !d.nc.moves.count) return;
    const cur = d.playSec === null ? null : playPosition(d);
    const n = d.nc.moves.count;
    // 끝난 마지막 이동(-1 = 처음 — 0초에 걸음으로 간 시간 0 이동은 그 이동이 끝난 자리라 처음이 아님)
    const done = !cur ? -1 : cur.frac === 0 && d.playSec! <= 0 ? -1 : cur.frac < 1 ? cur.move - 1 : cur.move;
    const target = !cur ? stepTarget(-1, delta, n) : delta > 0 ? Math.min(n - 1, done + delta) : cur.frac < 1 ? done + 1 + delta : done + delta;
    if (target < 0) {
      this.stopPlay();
      this.seek(0);
      return;
    }
    this.seekMove(target);
    // 코드 보기도 그 줄로(고른 줄은 그대로 두지 않고 따라간다)
    this.selectLine(d.nc.moves.line[target]!, [target], true);
  }

  /** 고른 줄까지 그리기: 그 줄의 첫 이동부터 이어진 마지막 이동이 끝난 자리로 */
  drawToLine(line = this.doc?.selLine ?? -1): void {
    const d = this.doc;
    if (!d?.nc || line < 0) return;
    const [lo, hi] = lineMoveRange(d.nc, line);
    if (hi <= lo) {
      toast('이 줄은 이동을 만들지 않습니다.', 'info', 2500, undefined, true);
      return;
    }
    this.seekMove(lastMoveOfLine(d.nc.moves.line, lineMoveAt(d.nc.lineMoves, lo)));
  }

  /** 고른 줄을 앞·뒤로(코드 보기 키 ↑↓) */
  stepLine(delta: number): void {
    const d = this.doc;
    if (!d) return;
    const n = d.nc ? d.nc.source.lineCount : (d.mpr?.lines.length ?? 0);
    if (!n) return;
    const next = Math.max(0, Math.min(n - 1, (d.selLine < 0 ? (delta > 0 ? -1 : n) : d.selLine) + delta));
    this.selectLine(next, undefined, true);
  }

  togglePlay(): void {
    const d = this.doc;
    if (!d?.nc || !d.nc.moves.count) return;
    if (this.playing) {
      this.stopPlay();
      this.notifyPlayback();
      this.renderToolbar();
      return;
    }
    const total = totalTime(d.nc.timeline);
    if (d.playSec === null || d.playSec >= total) d.playSec = 0;
    d.playMove = -1;
    this.playing = true;
    this.lastT = performance.now();
    const tick = (t: number) => {
      this.raf = 0;
      const doc = this.doc;
      if (!this.playing || !doc?.nc || doc.playSec === null) return;
      const r = advance(doc.playSec, Math.min(250, t - this.lastT), this.speed, totalTime(doc.nc.timeline));
      this.lastT = t;
      doc.playSec = r.sec;
      this.applyPlayback(doc);
      this.notifyPlayback(true);
      if (r.done) {
        this.playing = false;
        this.notifyPlayback();
        this.renderToolbar();
        return;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
    this.notifyPlayback();
    this.renderToolbar();
  }

  setSpeed(s: PlaySpeed): void {
    if (PLAY_SPEEDS.includes(s)) this.speed = s;
    this.notifyPlayback();
  }

  stopPlay(): void {
    this.playing = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** 지금 재생 위치(줄·이동) */
  playbackInfo(): { move: number; frac: number; line: number; sec: number; total: number } | null {
    const d = this.doc;
    if (!d?.nc) return null;
    const total = totalTime(d.nc.timeline);
    if (d.playSec === null) return { move: -1, frac: 0, line: -1, sec: total, total };
    const { move, frac } = playPosition(d)!;
    return { move, frac, line: move >= 0 ? d.nc.moves.line[move]! : -1, sec: d.playSec, total };
  }

  /**
   * 두 점 측정 붙잡기(코어 setMeasureSnap): G-code·Heidenhain 문서를 재는 동안 원호 중심을 늘 후보로 두고, 고른 이동에는
   * 가운데 점(원호는 현이 아니라 호 위)과 중심을 더한다(snap.ts). 재생 중에는 그린 이동까지의 중심만(코어 0.10.0 붙잡기 한도 — 목록은 그대로).
   * 추론 붙잡기(코어 0.9.0)도 켠다: 공구 경로 두 선분의 교차점, 첫 점에서 내린 수직 발, 첫 점에서 X·Y·Z 축 방향.
   * 코어 0.10.0의 나란함(커서가 지나간 선분과 나란한 방향)과 방향 잠금(Shift — 0.12.0부터 모서리 끝에서 그 모서리를 따라 가리킨 점도,
   * 화살표·잠금 단추는 measure-lock.ts)도 켠다.
   * 중심이 512개 이상이면 코어가 점 범위 나무(BVH)로 커서 둘레만 본다. 반경 보정 경로는 보정 조각의 가운데 점·호 중심.
   * 판재 가공(MPR·PGI·XML)은 워커가 보낸 붙잡기 표로 윤곽·판 외곽선의 원호 중심, 원형 포켓 중심, 고른 윤곽 요소의 가운데 점과 추론 붙잡기.
   * 코어가 고른 수직 발·선분 위 점은 원호·스플라인을 나눈 토막 위라 곡선 위로 다듬는다(코어 0.14.0 refine — refine.ts).
   * 교차점(0.15.0 — 토막끼리 조금 비켜 지나가는 넓힌 교차 포함)은 두 곡선의 교차점, 멀리서 내린 열린 수직 발은 곡선 위 발로 다듬는다.
   * 축과 선분의 교차(0.18.0 — 잠근 축은 0.19.0부터)는 곡선 위, 판재에서 축이 구멍·둥근 포켓·둥근 모서리 벽을 뚫는 점은 원기둥 위(0.19.0 refineFace).
   * 측정 밖에서는 끈다(코어 기본 — 꼭짓점·끝점). 붙잡기 선택(refine.ts ncSnapOptions·panelSnapOptions)과 점 계산(snap.ts)은 측정 도구 조각에 있다
   * (측정은 그것을 받은 뒤에만 켠다)
   */
  private syncMeasureSnap(): void {
    const v = this.viewer;
    if (!v) return;
    const d = this.doc;
    const nc = d?.nc;
    const panel = d && !nc ? (d.mpr?.snap ?? null) : null;
    const m = this.measureTools;
    if (!d || (!nc && !panel) || !v.measureMode || !m) {
      if (this.snapKey) v.setMeasureSnap(null);
      this.snapKey = null;
      return;
    }
    if (panel) {
      if (this.snapKey?.src === panel) return;
      this.snapKey = { src: panel, limit: null };
      v.setMeasureSnap(m.panelSnapOptions(panel));
      return;
    }
    if (!nc) return;
    let c = this.snapCenters.get(nc);
    if (!c) {
      this.snapCenters.set(nc, (c = m.arcCenters(nc)));
      // 547차: 늘 후보 한도(snap.ts arcCenters 20만 — 메모리)를 넘으면 문서마다 한 번 알린다(전에는 말없이 거기까지라 뒤 원호의 중심에 왜 붙지 않는지 몰랐다)
      const note = m.arcCentersNotice(c);
      if (note) toast(note, 'info', 6000, undefined, true);
    }
    const pos = d.playSec === null ? null : playPosition(d);
    // 재생 중에는 그린 이동까지의 중심(차례 = 처음 그린 이동 번호 < 한도). 점 목록·색인은 문서마다 한 번만 주고 한도만 바꾼다(코어 0.10.0)
    const limit = pos && pos.move >= 0 ? pos.move + 1 : null;
    if (this.snapKey?.src === nc) {
      if (this.snapKey.limit === limit) return;
      // 코어가 그 커서 자리의 미리 보기를 다시 구하고, 값이 바뀌면 그 그림 뒤 알린다(0.103.0 onMeasureHoverChange — measure-lock.ts가 듣고 툴팁을 맞춘다, 99차)
      v.setMeasureSnapLimit(limit);
    } else {
      const angle = (d.scene.meta as { arcAngle?: unknown } | undefined)?.arcAngle;
      v.setMeasureSnap(m.ncSnapOptions(nc, c, limit, typeof angle === 'number' && angle > 0 ? angle : undefined));
    }
    this.snapKey = { src: nc, limit };
  }

  private applyPlayback(d: NcDoc): void {
    const v = this.viewer;
    if (!v) return;
    this.sim?.follow(d);
    this.syncMeasureSnap();
    if (!d.nc || d.playSec === null) {
      v.setDrawLimitBySegmentId(null);
      v.setMarker(null);
      return;
    }
    const { move, frac } = playPosition(d)!;
    if (move < 0) {
      v.setDrawLimitBySegmentId(null);
      v.setMarker(null);
      return;
    }
    const end = v.setDrawLimitBySegmentId(move, { ghost: 0.14 });
    const late = docLate();
    const seg = late.moveSegments(d.scene, [move]);
    // 251차: 원점에서 먼 장면의 선분은 묶음 원점 기준 — 표시 자리는 원점을 더한 세계 점
    const q = pointAlong(seg, frac);
    const o = pathOrigin(d.scene);
    const pos = (q && o ? q.map((x, k) => x + o[k]!) : q) ?? end ?? moveEndPoint(d.nc, move);
    const mk = late.toolMarker(d.nc, move, this.settings.toolSize, frac);
    v.setMarker(pos, mk.kind, mk);
  }

  // ───────────────────────── 막대 그리기 ─────────────────────────

  private renderToolbar(): void {
    const has = !!this.doc && !!this.viewer;
    for (const t of Object.values(this.tools)) t.el.disabled = t.needsDoc && !has;
    // 551차(WAI-ARIA 1.2 aria-disabled true 「its value cannot be changed by the user」 — 꺼져도 값은 그대로, aria-pressed가 없으면 토글이 아님):
    // 문서가 없어 꺼진 토글(시작 화면·WebGL2 없음)도 aria-pressed를 두고 제 값(다음 문서에 쓰일 켜짐)을 알린다
    const pressed = (key: string, on: boolean): void => this.tools[key]?.el.setAttribute('aria-pressed', String(on));
    const v = this.viewer;
    pressed('grid', v?.gridVisible ?? true);
    pressed('cube', v?.viewCubeVisible ?? true);
    pressed('axes', v?.axesVisible ?? true);
    pressed('measure', this.measureWanted);
    // 측정 도구 조각을 받는 동안 켤 단추(누르면 거둔다)
    const mb = this.tools.measure?.el;
    if (this.measureFirstUse.wanted) mb?.setAttribute('aria-busy', 'true');
    else mb?.removeAttribute('aria-busy');
    // 551차: 패널도 제 값(panelOpen — 문서를 열면 이대로 열림). 전에는 문서가 없으면 「안 눌림」이라 넓은 화면 시작 화면에서 격자 등(눌림)과 갈리고 열면 누르지 않아도 「눌림」으로 바뀌었다
    pressed('panel', this.panelOpen);
    const persp = this.projection === 'perspective';
    this.projBtn.innerHTML = `${icon(persp ? 'perspective' : 'ortho')}<span class="lbl">${persp ? '원근' : '평행'}</span>`;
    this.projBtn.title = persp ? '지금 원근 투영 — 누르면 평행 투영' : '지금 평행 투영 — 누르면 원근 투영';
    this.projBtn.setAttribute('aria-label', persp ? '원근 투영(누르면 평행)' : '평행 투영(누르면 원근)');
    const mode = this.viewer?.getRenderMode() ?? 'shadedEdges';
    for (const r of this.renderItems) r.el.setAttribute('aria-checked', String(r.mode === mode));
    const more = this.moreItems;
    more.proj.perspective.setAttribute('aria-checked', String(persp));
    more.proj.orthographic.setAttribute('aria-checked', String(!persp));
    more.grid.setAttribute('aria-checked', String(v?.gridVisible ?? true));
    more.cube.setAttribute('aria-checked', String(v?.viewCubeVisible ?? true));
    more.axes.setAttribute('aria-checked', String(v?.axesVisible ?? true));
    // 깎기: G-code·Heidenhain과 판재(MPR·PGI·XML) 문서에
    const simOn = !!this.sim?.on;
    for (const el of [more.sim, ...this.simWide]) el.hidden = !this.doc?.nc && !this.doc?.mpr;
    for (const el of [more.sim, this.simWide[1]]) el.setAttribute('aria-checked', String(simOn));
    const canPlay = this.canPlay();
    this.playBtn.hidden = !canPlay;
    this.playSep.hidden = !canPlay;
    this.playBtn.innerHTML = `${icon(this.playing ? 'pause' : 'play')}<span class="lbl">${this.playing ? '멈춤' : '재생'}</span>`;
    // 497차(APG 토글 단추 — 이름이 바뀌면 aria-pressed는 쓰지 않음): 이름이 보이는 글을 따르므로 눌림 대신 켬 모양 class만
    this.playBtn.classList.toggle('on', this.playing);
    this.playBtn.setAttribute('aria-label', this.playing ? '재생 멈춤' : '재생');
  }

  /**
   * 상태 막대(footer 통째 알림 칸). 231차(WCAG 4.1.3): 칸마다 putLive — 고르기·측정·포인터가 바꾼 잠금 안내 때마다 그대로인 문서 요약·경고 수까지 새 마디로 다시 넣어
   * 화면 읽기 프로그램이 거듭 읽을 수 있었다(측정 중 MeasureLock 열쇠 — 끌어온 점 수·Shift로 잠글 방향 — 는 포인터로 바뀐다). 바뀐 마디만 바꾼다
   */
  private renderStatus(): void {
    const d = this.doc;
    if (!d) {
      putLive(this.stMain, '파일을 열면 형식·단위·크기·이동 수·읽은 시간이 여기에 보입니다.');
      putLive(this.stSel);
      this.stWarn.hidden = true;
      this.refreshBar();
      return;
    }
    putLive(this.stMain, statusParts(d).join(' · '));
    const wl = warningLabel(d);
    this.stWarn.hidden = !wl;
    putLive(this.stWarn, wl);
    // 측정 도구 조각을 받는 동안(받은 뒤 측정을 켠다)
    const late = docLate();
    const sel: Mixed = this.measureFirstUse.wanted && !this.measuring ? [late.MEASURE_LOADING] : late.selectionSummary(d, this.measuring, this.touch);
    // 측정 결과의 붙잡은 종류(예: 중심 → 끝점)는 이름마다 따로 번역되게 조각으로 붙인다(잠근 선 위에 찍었으면 "잠금")
    const sp = d.measure ? late.snapPair(d.measure) : null;
    // 방향 잠금 안내(첫 점을 찍은 뒤): 잠근 방향이나 Shift·화살표 — 안내 글과 따로 둔다(번역이 안내 글 전체를 찾게)
    const lock = this.measuring ? this.lockHintNow() : null;
    // 고른 것 요약에는 파일 글(작업 파일·이름 붙은 공구·MPR 가공 이름)이 섞인다 — 지금 언어로 옮겨 담는다(54차)
    putLive(
      this.stSel,
      mixSpan(sel),
      ...(sp ? [' · ', h('span', {}, sp[0]), ' → ', h('span', {}, sp[1]), ...(sp[2] ? [' · ', h('span', { class: 'st-lock' }, '잠금')] : [])] : []),
      ...(lock ? [' · ', h('span', { class: 'st-lock' }, lock)] : []),
    );
    this.stSel.title = mixText(sel);
    this.refreshBar();
  }

  /** 재생 띠(패널이 닫혔을 때): 시간·줄·이동 상태, 처음·이전·재생/멈춤·다음·속도·전체 경로(끝), 시간 막대 */
  private buildPlayStrip(): NcViewerApp['playStrip'] {
    const btn = (ic: IconName, label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { class: 'mb-btn icon', type: 'button', title: label, 'aria-label': label, html: icon(ic) });
      // 279차: 이전·다음 이동은 걸음 버튼(walk — Enter를 누르고 있으면 되풀이마다 한 걸음, onKey)
      if (ic.startsWith('step')) b.classList.add('walk');
      b.addEventListener('click', run);
      return b;
    };
    const time = h('span', { class: 'ps-time' });
    const line = h('span', { class: 'ps-line', 'data-i18n-skip': true });
    const state = h('div', { class: 'ps-state', 'data-i18n-skip': true });
    const play = btn('play', '재생', () => this.togglePlay());
    const speed = h('select', { class: 'select small', 'aria-label': '재생 속도', title: '재생 속도' });
    for (const s of PLAY_SPEEDS) speed.append(h('option', { value: String(s) }, `×${s}`));
    speed.addEventListener('change', () => this.setSpeed(Number(speed.value) as PlaySpeed));
    const range = h('input', { type: 'range', min: 0, max: 1000, step: 1, value: 0, 'aria-label': '재생 위치' });
    range.addEventListener('input', () => {
      const info = this.playbackInfo();
      if (info) this.seek((Number(range.value) / 1000) * info.total);
    });
    const el = h(
      'div',
      { class: 'play-strip', role: 'group', 'aria-label': '재생', hidden: true },
      h('div', { class: 'ps-info' }, time, line, state),
      h(
        'div',
        { class: 'ps-acts' },
        btn('first', '처음으로', () => this.seek(0)),
        btn('stepBack', '이전 이동', () => this.stepMove(-1)),
        play,
        btn('stepFwd', '다음 이동', () => this.stepMove(1)),
        speed,
        btn('close', '재생 끝내기(전체 경로)', () => {
          this.stopPlay();
          this.seek(null);
        }),
      ),
      range,
    );
    return { el, time, line, state, play, range, speed };
  }

  /**
   * 재생 막대(패널)와 재생 띠를 함께 맞춘다.
   * 300차(가만히·배터리 — WCAG 밖 효율): frame(재생 고리의 프레임마다)이면 닫힌 패널(hidden — 휴대폰은 처음부터 닫혀 재생 띠로 재생)의 재생 막대는 건너뛴다.
   * 전에는 보이지 않는 막대를 프레임마다 다시 그렸다(단추 아이콘 HTML·줄·상태 글 — 번역층 마디·이동 상태 계산). 재생 중 패널을 열면 다음 프레임(그리기 전 rAF)이 그리고,
   * 끝·멈춤·찾아가기·새 문서는 frame 아닌 부름이라 숨은 막대도 끝값으로 맞춘다. 보이는 재생 띠는 그대로 프레임마다
   */
  private notifyPlayback(frame = false): void {
    if (!frame || !this.panel.el.hidden) this.panel.onPlayback();
    this.refreshPlayStrip();
  }

  /** 재생 띠: 패널이 닫혔고 재생 중이거나 재생 자리가 있으면(측정 중이 아니면) 보인다. 판재 가공 하나씩 따라가기 띠도 같은 때 맞춘다 */
  private refreshPlayStrip(): void {
    this.sim?.refreshStrip();
    const s = this.playStrip;
    const d = this.doc;
    const info = this.playbackInfo();
    const on = !!d && !!info && !this.panelOpen && !this.busy && !this.measuring && (this.playing || d.playSec !== null);
    // 177차: ✕(재생 끝내기)를 키보드로 눌러 띠가 숨으면 초점이 문서로 빠진다 — 띠 안이었을 때만 연 버튼(막대 「재생」 — 두 폭에 다 있고 다시 누르면 다시 엶)으로(154차 toOpener).
    // 띠가 남거나 초점이 띠 밖이면 그대로
    const had = document.activeElement;
    if (d) docLate().showStrip(this.viewer, s.el, on);
    else s.el.hidden = true;
    this.toOpener(had, s.el, 'play');
    if (!on || !d || !info) return;
    const at = `${formatDuration(info.sec)} / ${formatDuration(info.total)}`;
    s.time.textContent = at;
    // 줄(작업 파일 이름)·상태(이름 붙은 공구)에 파일 글이 섞인다 — 지금 언어로 옮겨 담는다(data-i18n-skip)
    s.line.replaceChildren(...mixNodes(info.line >= 0 && this.doc ? lineLabel(this.doc, info.line) : []));
    const st = d.nc && info.move >= 0 ? docLate().moveState(d.nc, info.move, unitLabel(d.scene.units), info.frac) : null;
    s.state.replaceChildren(...mixNodes(st ? mix`${st.motion} · ${st.modal}` : []));
    // 316차(WCAG 3.1.4): 약어 풀이 풍선 글·설명(칸 글처럼 지금 언어로 — 번역층이 건너뛰는 칸)
    s.state.title = st ? st.legend : '';
    s.play.innerHTML = icon(this.playing ? 'pause' : 'play');
    s.play.setAttribute('aria-label', this.playing ? '재생 멈춤' : '재생');
    s.play.title = this.playing ? '재생 멈춤' : '재생';
    s.range.value = String(info.total > 0 ? Math.round((info.sec / info.total) * 1000) : 1000);
    // 140차: 막대도 0~1000 수 대신 시간을 읽게(패널 재생 막대 onPlayback과 같은 글)
    s.range.setAttribute('aria-valuetext', at);
    s.speed.value = String(this.speed);
  }

  /** 해석 판단 띠: 선반 자동·소수점 없는 좌표·판별한 방언. 단추는 다른 설정으로 다시 읽거나 패널 탭을 연다, ✕는 이 문서에서 닫는다 */
  /**
   * 해석 판단 띠를 그린다. 216차: 줄 그리기(176차 초점 되살림·198차 새 줄 알림 그대로)는 코어와 함께 받는 notices.ts로 옮겼다 — 문서는 그 조각을 받은 뒤에만
   * 생기고(loadViewerCore → setDoc), 문서가 없으면 띠는 만든 그대로 빈 채 숨어 있어(saidKeys도 빔) 할 일이 없다
   */
  renderNotices(keep = true): void {
    if (this.doc) noticeUi()?.renderNotices(this, this.doc, keep);
  }

  /**
   * 알림이 3D 보기 아래쪽 띠를 가리지 않게: 화면 아래쪽에 붙은 띠 가운데 맨 위의 높이(화면 아래에서 잰 px)를 --toast-clear로.
   * 188차: 좁은 화면 판단 띠도 재생·측정 띠 맨 위를 비키게 — 판단 띠를 재기 전에 두 띠 맨 위(3D 보기 아래에서 잰 px + 10)를 --notice-clear로(CSS가 76·140px과 큰 쪽).
   * 판단 띠 자신은 넣지 않아 고리가 없고(옮겨도 크기는 그대로), 판단 띠는 옮긴 자리를 재어 알림은 그 위로.
   * 189차: 깎기 조각이 붙인 판재 따라가기 띠(simStrip — 붙기 전 null)도 재생 띠와 같은 자리로 잰다
   * 193차: 측정 띠 위 잠깐 알림(띠 상자 밖 — 띠 rect에 들지 않아 판단 띠가 알림 글을 덮었다)도 글이 있을 때만 측정 띠 다음에(빈 알림은 1화소 클립)
   * 575차: 알림은 창이 아니라 3D 보기의 아래 가운데에 — 휴대폰에서 창 아래에 떠 시트(가로는 옆 패널)의 「CSV로 저장」 같은 단추를 여러 초 덮었다. 시트를 끝까지 키워
   * 3D 보기가 거의 없으면(96px 밑) 전처럼 창 아래
   */
  private liftToasts(): void {
    const vh = window.innerHeight;
    const f = this.mlock?.flash;
    const v = this.viewEl.getBoundingClientRect();
    const put = (k: string, x: number, none = '0px'): void => document.body.style.setProperty(k, x > 0 && x < Infinity ? `${Math.round(x)}px` : none);
    const room = v.height >= 96;
    // 시트 위의 3D 보기에서는 띠도 창 가운데보다 위에 있을 수 있다
    const mid = (room ? Math.min(vh, v.top + v.bottom) : vh) / 2;
    // 문서가 없으면(3D 보기가 숨어 폭 0) 창 가운데
    put('--toast-x', v.width && v.left + v.width / 2, '50%');
    put('--toast-w', v.width, '100vw');
    let top = Infinity;
    for (const el of [this.playStrip.el, this.simStrip, this.measureBar, f?.textContent ? f : null, this.noticeBar]) {
      if (el === this.noticeBar) this.viewEl.style.setProperty('--notice-clear', Number.isFinite(top) ? `${Math.max(0, Math.round(v.bottom - top + 10))}px` : '0px');
      if (!el || el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.bottom > mid && r.top < top) top = r.top;
    }
    // 3D 보기 아래에 상태 막대(60px 안쪽)보다 큰 것 = 시트
    if (room && vh - v.bottom > 60) top = Math.min(top, v.bottom);
    put('--toast-clear', vh - top + 8);
  }

  /**
   * 방향 잠금 안내(측정 중 첫 점을 찍은 뒤 결과가 없을 때): 잠근 방향, 키보드 기기는 Shift로 잠글 방향(코어 measureHoverLock)이나 화살표.
   * 57차: 가상 커서가 켜진 동안은 화살표가 커서를 옮기므로 Shift 안내만. 측정 도구 조각이 정한다(measure-lock.ts lockHint — 첫 화면 JS를 줄이려고)
   */
  private lockHintNow(): string | Node | null {
    return this.mlock?.hint(!!this.doc?.measure, this.touch) ?? null;
  }

  /** 측정 띠: 측정 중이면 다음에 누를 곳 안내나 결과(거리와 dx·dy·dz), 끌어온 점 단추의 점 수. 보이는 곳은 CSS가 정한다(좁은 화면·터치) */
  private refreshBar(): void {
    const d = this.doc;
    const v = this.viewer;
    const on = !!d && !!v && v.measureMode && !this.busy;
    // 564차: 띠가 뜨고 질 때 전체 보기를 다시 맞춘다(재생 띠와 같은 길 — 그림 칸이 띠 위까지로 줄어든다)
    if (d) docLate().showStrip(v, this.measureBar, on);
    else this.measureBar.hidden = true;
    if (!on || !d || !v) return;
    // 231차: 조각에 모아 알림 칸(mb-text)에는 바뀐 마디만(putLive — 포인터가 바꾼 MeasureLock 열쇠마다 같은 안내를 다시 넣었다)
    const t = document.createDocumentFragment();
    const late = docLate();
    if (d.measure) {
      const m = late.measureLines(d.measure, unitLabel(d.scene.units), d.nc?.lathe);
      t.append(h('b', { class: 'mb-value' }, m.value), h('span', { class: 'mb-sub' }, m.axes));
      // 붙잡은 종류(끝점·가운데 점·중심 — 이름마다 따로 번역되게 조각으로)
      const sp = late.snapPair(d.measure);
      if (sp) t.append(h('span', { class: 'mb-sub mb-snap' }, h('span', {}, sp[0]), ' → ', h('span', {}, sp[1]), ...(sp[2] ? [' · ', h('span', { class: 'st-lock' }, '잠금')] : [])));
    } else {
      t.append(h('span', { class: 'mb-hint' }, late.measureHint(v.measurePointCount, false, this.touch)));
      const lock = this.lockHintNow();
      if (lock) t.append(h('span', { class: 'mb-sub mb-lock-hint' }, lock));
    }
    putLive(this.measureText, ...t.childNodes);
    // 다시 재기는 끌어온 점만 있어도(첫 점 전) 지운다 — 코어 clearMeasure가 끌어온 점도 지운다
    const had = document.activeElement as HTMLButtonElement | null;
    this.measureClear.disabled = !d.measure && !v.measurePointCount && !v.measureTrackPoints.length;
    this.mtrack?.update();
    this.mlock?.update();
    // 138차: 키보드로 누른 다시 재기가 지워 막히면 HTML focus fixup이 초점을 문서로 보낸다 — 3D 보기로(Enter로 가상 커서를 켜 다시 재는 곳).
    // 초점이 그 버튼에 없거나 막히지 않았으면 그대로(자주 불리는 갱신이 초점을 끌어오지 않게)
    // 154차: 띠 안 Esc로 점을 지워 숨는 잠금·끌어온 점 버튼도 같은 곳으로(띠는 남는다 — 지운 뒤 다시 재는 곳)
    if (had && this.measureActs.contains(had) && (had.disabled || had.hidden)) v.canvas.focus({ preventScroll: true });
  }

  // ───────────────────────── 키 ─────────────────────────

  private onKey(ev: KeyboardEvent): void {
    const t = ev.target as HTMLElement | null;
    if (!ev.repeat) this.keyAt = t;
    // 279차: 되풀이 keydown부터 누르고 있기(dom.ts holdLive — 알림 칸·저장소 쓰기를 1초에 한 번으로). 첫 누름·keyup·창 흐려짐에 푼다. Shift·Ctrl·Alt·AltGr·⌘는 빼고
    // (윈도는 수정 키도 되풀이한다 — Shift를 누른 채 재는 동안 측정 띠 글이 늦지 않게). 506차: AltGraph(윈도 AltGr)도 UI Events §3.2 수정 키 — 끝 `$` 없이 앞머리로
    // 견줘 Alt·AltGraph를 함께 뺀다(키 값 가운데 이 넷으로 시작하는 것은 Shift·Control·Alt·AltGraph·Meta뿐 — 글자 키는 한 글자; 첫 화면 바이트 그대로)
    holdLive(ev.repeat && !/^(Shift|Control|Alt|Meta)/.test(ev.key));
    // The language menu owns its keyboard focus, including Escape during loading.
    // 205차: 모달(키보드 단축키 창 — aria-modal) 안의 키도 그 상자 몫(Esc 닫기·Tab 돌기 — 원호 Shift 잠금·읽기 멈추기·메뉴 Esc·앱 키를 고르지 않는다)
    if (t?.closest?.('.language-control, .language-list, [aria-modal="true"]')) return;
    // 256차: 누르고 있는 키의 되풀이(repeat — 운영 체제가 초당 수십 번)는 막기만 한다 — Esc는 한 단계만(메뉴·찾기 칸·단축키 창을 닫은 Esc의 되풀이가 이어서
    // 고른 것을 지우거나 측정을 껐다), Enter는 처음 누른 칸이 아니거나(누른 일이 초점을 옮김 — 지운 최근 문서 줄의 다음 ✕·닫은 메뉴의 버튼) 켜고 끄는 버튼(aria-pressed)·
    // 도구 막대·제목 막대 버튼이면(브라우저는 Enter 되풀이마다 버튼을 누른다 — 격자가 뒤집히고 PNG 저장·예제 열기가 되풀이됨). 걸음 버튼(다음 이동 등)은 되풀이마다 그대로
    // 279차: 누름 칸(버튼·링크 — isPressTarget)은 걸음 버튼(.walk — 이전·다음 이동·가공·찾기)만 되풀이마다 누른다 — 「여기까지 그리기」(이동 없는 줄이면 알림을 거듭)·
    // 판단 띠·정보 탭 「파일 더하기」(고르기 창을 거듭 부름)·처음·전체·끝까지처럼 한 번 하는 버튼이 되풀이됐다(256차는 켜고 끄는 버튼·막대 버튼만 막았다)
    if (ev.repeat && (ev.key === 'Escape' || (ev.key === 'Enter' && (t !== this.keyAt || (isPressTarget(t) && !t?.closest?.('.walk')))))) {
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    // 150차: 패널 탭 버튼의 ←→·Home·End(수정 키 없음)는 탭 줄 몫(panel.ts — APG Tabs). 한 이동 걷기로 가져가 전파를 막지 않게 먼저 돌아선다
    // 223차: 패널 크기 손잡이(분리자 — panel.ts)의 화살표도 그 칸 몫(크기 바꾸기) — 같은 까닭으로 먼저 돌아선다
    const role = t?.getAttribute?.('role');
    if ((role === 'tab' && tabMove(ev, 0, 1) >= 0) || (role === 'separator' && ev.key.startsWith('Arrow'))) return;
    // 원호 접선 Shift 잠금은 코어보다 먼저(아래 viewer 갈래·캔버스 키가 코어에 넘기면 코어는 잠금이 있으면 그대로 둔다)
    if (ev.key === 'Shift' && !ev.repeat && !isEditableTarget(t as (HTMLElement & { type?: string }) | null)) this.mlock?.shiftDown();
    // 257차: 열린 메뉴의 Esc가 읽기 멈추기보다 먼저(메뉴만 닫는다) — 도구 막대·제목 막대는 덮개 밖이라 읽는 동안에도 메뉴를 열 수 있는데, 메뉴 안 Esc가 메뉴는 연 채 읽기를 멈췄다
    if (this.openMenu && ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      this.escMenu();
      return;
    }
    if (this.busy && ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      this.cancelLoad();
      return;
    }
    // 226차(WCAG 1.4.13 닫을 수 있음): 좁은 화면 판단 띠 줄에 키보드 초점이 들어 펼친 글(styles.css 223차)은 3D 보기를 더 덮는데 초점을 옮기지 않고 접을 길이 없었다 —
    // Esc가 먼저 그 줄을 접는다(shut — 초점이 줄을 떠나면 notices.ts가 풀어 다시 들면 다시 펼침). 메뉴 닫기처럼 초점 둘레에 잠깐 뜬 것이 먼저이고 측정·고른 것 지우기는 다음 Esc.
    // 좁은 화면은 그 규칙과 같은 폭(760 미만 — isPhone의 대체 길과 같은 innerWidth 꼴), 글을 눌러 펼친 줄(open)은 누르기로 닫는다
    const nt = ev.key === 'Escape' && t && window.innerWidth < NARROW_WIDTH && matchesFocusVisible(t) ? t.closest('.notice:not(.open):not(.shut)') : null;
    if (nt) {
      ev.preventDefault();
      ev.stopPropagation();
      nt.classList.add('shut');
      return;
    }
    const v = this.viewer;
    // 213차: 3D 보기 키(가상 커서를 켜는 Enter 등 — 누르고 있는 반복 키는 빼고)면 받지 못한 3D 보기 띠를 조용히 다시 받는다(uiRetry)
    if (t === v?.canvas && !ev.repeat) this.uiRetry?.(true);
    // 56차(keysnap.ts): 커서가 꺼져 있으면 캔버스 화살표로 코어가 커서를 켜지 않게 한다(고르기 Tab의 묶음 단위는 58차부터 코어 pickCycle group — 처리해 막는 키는 없다)
    if (v && this.keySnap?.key(ev, t === v.canvas)) return;
    // 범위 막대(재생 위치)는 화살표를 스스로 쓴다
    const onSlider = !!t && t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'range';
    const inCode = !!t?.closest?.('.code-list, .code-search');
    const a = keyAction({
      key: ev.key,
      code: ev.code,
      ctrl: ev.ctrlKey,
      meta: ev.metaKey,
      alt: ev.altKey,
      // 256차: 코드 찾기 칸의 Ctrl/⌘ 글자는 글 칸으로 치지 않는다(O·F·G만 앱 것 — 다른 Ctrl 글자는 keyAction이 넘긴다). Ctrl/⌘+F를 누르고 있으면 첫 누름이 연 찾기 칸에서
      // 되풀이가 브라우저 찾기(가상 목록이라 못 찾는 줄)를 띄웠고, Ctrl/⌘+G 되풀이는 다음 찾기가 아니라 브라우저 찾기였다
      editable: (isEditableTarget(t as (HTMLElement & { type?: string }) | null) && !((ev.ctrlKey || ev.metaKey) && inCode)) || (onSlider && ev.key.startsWith('Arrow')),
      // 149차: 체크 상자·라디오도(Space로 켜고 끔 — 범위 막대는 아님) 그 칸의 Space로 둔다(버튼과 같게)
      onButton: isPressTarget(t),
      onCanvas: !!v && t === v.canvas,
      hasDoc: !!this.doc && !!v && !this.busy,
      canPlay: this.canPlay(),
      shift: ev.shiftKey,
      inCode,
      hasCode: !!this.doc && (!!this.doc.nc || !!this.doc.mpr),
      measureDirecting: !!this.mlock?.directing && !this.doc?.measure,
      arrowOwner: !!this.openMenu || !!t?.closest?.('[role="menu"], [role="tablist"], [role="listbox"], [role="tree"]'),
      canStepOps: !!this.sim?.canStepOps,
      keyCursor: !!this.keySnap?.cursor,
      charKeysOff: !this.charKeys,
    });
    if (!a) return;
    // 256차: 켜고 끄는 일(F7 격자·Space 재생/멈춤·화살표 방향 잠금 — 같은 축이면 풂)과 한 번만 하는 일(Ctrl/⌘+O 고르기 창·? 단축키 창)은 되풀이에 다시 하지 않는다 —
    // 막기만(브라우저 열기가 뜨지 않게). 전에는 누르고 있으면 되풀이마다 뒤집혀 손을 뗀 때 상태가 우연이었고 고르기 창을 거듭 불렀다
    if (ev.repeat && /^(open|shortcuts|grid|play|lock)$/.test(a.type)) {
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    if (a.type === 'open' || a.type === 'shortcuts') {
      // 열기·키보드 단축키 창(205차)은 문서·뷰어가 없어도(시작 화면) 된다
      ev.preventDefault();
      ev.stopPropagation();
      if (a.type === 'open') this.chooseFile();
      else this.openShortcuts();
      return;
    }
    if (!v) return;
    switch (a.type) {
      case 'viewer':
        // F·1~7·Shift·Tab 등은 뷰어 규칙대로(171차: 설정을 끄면 F·1~7은 3D 보기에서만 — keyAction이 넘기지 않음). 받지 않은 키는 그대로 흘려보낸다
        if (v.handleKey(ev)) ev.stopPropagation();
        return;
      case 'escape':
        if (a.canvas) {
          // 캔버스도 Esc를 받아 뷰어가 측정을 지운다(막지 않는다). 앱은 측정 중이 아닐 때 고른 것만 지운다(측정 도구를 받는 중이면 켜려던 것을 거둔다)
          if (this.measureFirstUse.wanted) this.toggleMeasure(false);
          else if (!v.measureMode) this.clearSelection();
          return;
        }
        ev.preventDefault();
        ev.stopPropagation();
        // 측정 중이면 측정 먼저: 찍힌 점이 있으면 뷰어가 지우고, 없으면 측정을 끈다. 받는 중이면 켜려던 것을 거둔다. 아니면 고른 것을 지운다
        if (v.measureMode) {
          if (!v.handleKey(ev)) this.toggleMeasure(false);
        } else if (this.measureFirstUse.wanted) this.toggleMeasure(false);
        else this.clearSelection();
        return;
    }
    ev.preventDefault();
    ev.stopPropagation();
    if (a.type === 'lock') this.mlock?.arrow(a.axis);
    else if (a.type === 'opStep') this.sim?.stepBy(a.delta);
    else if (a.type === 'grid') this.toggleGrid();
    else if (a.type === 'step') this.stepMove(a.delta);
    else if (a.type === 'line') this.stepLine(a.delta);
    else if (a.type === 'find') this.openFind(a.next);
    else this.togglePlay();
  }

  /**
   * 205차: 키보드 단축키 창(? 키·앱 설정 메뉴). 창 글·그리기는 열 때 받는 조각(shortcuts.ts — 첫 화면 JS 밖, 오프라인은 서비스 워커가 미리 담음).
   * 받는 동안·열린 동안은 다시 열지 않고(keysHelp), 받지 못하면 console.error(다음 누름에 다시 받는다 — 211차: 알림 상자에 실패 글과 「다시 시도」도)
   * 206차: 초점이 열린 메뉴(설정·보기 설정 메뉴·단면 상자) 안이면 메뉴 항목 누름(menu — 메뉴를 닫고 메뉴 버튼에 초점)과 같게 메뉴 버튼에서 연다. 메뉴 항목에서 ?로 열면
   * 창 닫기 버튼이 받는 초점에 메뉴가 닫혀(focusin) 연 항목이 숨어, 닫을 때 돌려줄 곳이 없어 초점이 문서로 빠졌다(WCAG 2.4.3)
   */
  private openShortcuts(): void {
    const w = this.openMenu?.wrap;
    if (w?.contains(document.activeElement)) {
      this.closeMenu();
      w.querySelector('button')?.focus({ preventScroll: true });
    }
    if (this.keysHelp) return;
    this.keysHelp = true;
    // 207차: 열린 동안 연 곳이 숨거나 떼어지면(읽는 중 「취소」·시작 화면·다시 그린 패널 칸) 닫을 때 남는 칸으로 — 패널에서 열었으면 지금 탭 버튼,
    // 아니면 180차 덮개 「취소」와 같은 차례(문서가 있으면 3D 보기, 없으면 시작 화면 열기 칸)
    const inPanel = this.panel.el.contains(document.activeElement);
    void import('./shortcuts')
      .then((m) => {
        // 214차: 받으면(? 키·메뉴로 다시 연 때도) 떠 있는 실패 알림을 닫는다 — 213차는 창 위에 8초 남고 그 다시 시도는 창이 열린 동안 아무것도 하지 않았다
        loadDone('키보드 단축키');
        m.openShortcutsDialog(
          this.root,
          () => (this.keysHelp = false),
          () => [inPanel ? this.panel.el.querySelector<HTMLElement>('.panel-tab.active') : null, this.doc && this.viewer ? this.viewer.canvas : this.startEl.querySelector<HTMLElement>('.dropzone')],
        );
      })
      .catch((e: unknown) => {
        this.keysHelp = false;
        console.error(e);
        // 211차: 창 대신 알림 상자에(전에는 console.error만 — ?·메뉴를 눌러도 아무 일이 없었다). 다시 시도는 같은 열기(import()를 다시 부른다)
        loadFailed('키보드 단축키', () => this.openShortcuts());
      });
  }

  /** 코드에서 찾기: 패널 코드 탭을 열고 찾기 칸에 초점(next면 다음 찾기) */
  openFind(next = false): void {
    const d = this.doc;
    if (!d) return;
    if (d.panelTab !== 'code') {
      d.panelTab = 'code';
      this.panel.show(d);
    }
    this.togglePanel(true);
    this.panel.focusFind(next);
  }

  // ───────────────────────── 자동 확인용 ─────────────────────────

  state(): AppState {
    const d = this.doc;
    const c = d ? sceneCounts(d.scene) : null;
    return {
      ready: this.ready,
      busy: this.busy,
      stage: this.stage,
      docName: d?.name ?? null,
      parsed: !!d && !this.busy,
      kind: d?.kind ?? null,
      units: d?.scene.units ?? '',
      moves: d?.nc?.moves.count ?? 0,
      lines: d ? (d.nc?.source.lineCount ?? d.mpr?.lines.length ?? 0) : 0,
      segments: c?.segments ?? 0,
      tools: d?.nc?.tools.length ?? 0,
      operations: d && isPanelKind(d.kind) ? mprOps(d.scene).length : 0,
      warnings: d?.scene.warnings?.length ?? 0,
      sceneIssues: d ? this.sceneIssues().length : 0,
      error: this.error,
      panelOpen: this.panelOpen && !!d,
      panelTab: this.panel.tab,
      playing: this.playing,
      playSec: d?.playSec ?? null,
      selLine: d?.selLine ?? -1,
      jobFiles: d?.job ? [...d.job.files] : null,
      sim: this.sim?.state() ?? null,
      theme: this.theme,
      measuring: this.measuring,
      aiming: !!this.aim?.aiming,
      measureLock: this.measuring ? (this.mlock?.snapshot() ?? null) : null,
      measureLoading: !!this.measureFirstUse.wanted,
      measureTools: !!this.mlock,
      section: (() => {
        const sc = this.viewer?.section;
        return sc ? { axis: sc.axis, t: sc.t, flip: sc.flip } : null;
      })(),
    };
  }

  private exposeApi(): void {
    const app = this;
    const api: OpencadAppApi = {
      get state() {
        return app.state();
      },
      get viewer() {
        return app.viewer;
      },
      open: (name, data, opts) => {
        // 340차: 형식 배열은 영역과 상관없이 사본의 버퍼로 — 넣은 페이지(부모 창)의 Uint8Array는 instanceof가 거짓이라 보기째 워커 옮김 목록에 들어가 DataCloneError로 열지 못했다
        const buf = typeof data === 'string' ? (new TextEncoder().encode(data).buffer as ArrayBuffer) : ArrayBuffer.isView(data) ? (data.slice().buffer as ArrayBuffer) : data;
        return app.openBuffer(name, buf, opts);
      },
      openJob: (files) => app.openFiles(files.map(asFile)),
      addFiles: (files) => app.addFiles(files.map(asFile)),
      openUrl: (url, name) => app.openUrl(url, name),
      openSample: () => app.openSample(),
      reparse: (opts) => app.reparse(opts),
      setTheme: (t) => app.setTheme(t, true),
      togglePanel: (on) => app.togglePanel(on),
      setPanelTab: (tab) => {
        const d = app.doc;
        if (!d) return;
        d.panelTab = tab as NcDoc['panelTab'];
        app.panel.show(d);
      },
      selectLine: (line) => app.selectLine(line, undefined, true),
      seek: (sec) => app.seek(sec),
      stepMove: (delta) => app.stepMove(delta),
      drawToLine: (line) => app.drawToLine(line),
      togglePlay: () => app.togglePlay(),
      cancel: () => app.cancelLoad(),
      setSection: (axis, t, flip) => app.setSectionAxis(axis, t, flip),
      setSim: (on, opts) => app.setSim(on, opts),
    };
    window.opencadApp = api;
  }
}
