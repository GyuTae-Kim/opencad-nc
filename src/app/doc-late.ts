/**
 * 문서를 연 뒤에만 쓰는 순수 함수(258차 — 첫 화면 JS에서 뺐다): 이동 상태(재생 띠·패널 재생 칸·아래 띠), 재생 공구 표시, 상태 줄의 고른 것 요약,
 * 고른 이동의 선분(강조·재생 표시), 다시 읽은 결과 끼우기, 패널 아래 띠의 줄.
 *
 * 판단 띠 조각(notices.ts — 216차)이 다시 내보내 같은 조각에 든다(새 조각 0). 그 조각은 코어처럼 꼭 받는 조각이라(core.ts loadViewerCore)
 * 문서는 이 함수들을 받은 뒤에만 생긴다(app.ts setDoc은 openBuffer의 `await this.ensureViewer()` 뒤에서만). 그래서 앱·패널은 문서가 있는 자리에서만
 * core.ts docLate()로 부르고 받는 중 깃발·실패 길이 없다(부르는 차례는 전과 같은 동기). 받지 못해도 문서를 여는 조각(3D 보기 띠 viewer-ui·
 * 정보 탭 panel-info·측정 도구)에 넣지 않은 까닭은 notices.ts와 같다 — 그 조각이 늦거나 받지 못하면 상태 줄·재생 띠·아래 띠가 깨진다.
 * 글자는 doc.ts(moveState·wcsLabel·toolShape·toolMarker·selectionSummary·moveSegments·replaceResult·selectedLineText)와
 * panel.ts(renderFoot 몸통 → footLines)에서 그대로 옮겼다.
 * (tests/app/core-split.test.ts가 이 모듈이 첫 화면 그래프 밖·notices.ts 그래프 안이고, 옮긴 이름이 첫 화면 모듈로 돌아오지 않는지 본다)
 */
import type { CameraState, Pick3d, Scene3d, Viewer3d } from 'opencad-viewer3d';
import { cameraBasis, fitCamera } from 'opencad-viewer3d/camera';
import { isPanelKind } from '../extensions';
import {
  FLAG_COMP_LEFT,
  FLAG_COMP_RIGHT,
  FLAG_COOLANT,
  FLAG_CYCLE,
  FLAG_INVERSE_TIME,
  FLAG_MACHINE_EST,
  FLAG_START_EST,
  FLAG_PER_REV,
  FLAG_TOOL_LENGTH,
  MODAL_CSS,
  MODAL_INC,
  MODAL_PLANE,
  MODAL_POLAR,
  MODAL_XF,
  MOVE_KIND_NAMES,
  PLANE_AXES,
  bentArcOf,
} from '../model';
import { ownAt } from '../seats';
import { asciiHas, sourceLine, type NcSource } from '../text';
import { formatDuration, idRange } from '../view/playback';
import { KIND_LABEL, itemName, lineAtLabel, lineLabel, moveSummary, mprOps, opLabel, panelTabs, toolLabel, unitLabel, type NcDoc } from './doc';
import { onceImport } from './core';
import type { CraftHost } from './craft-ui';
import { CRAFT, fileSpan, h, loadDone, loadFailed, mixSpan, oneShot, openLate } from './dom';
import { joinMixed, mix, type Mixed } from './filetext';
import { dirAt, dirWhy, tiltOf } from '../tooldir';
import { fmtCount, fmtFeed, fmtInt, fmtNum, fmtPt, fmtX, setLengthUnits } from './format';
import { uiText } from './i18n';
import { panelMeasureHint, snapPair, statusMeasureHint } from './measure';
import type { NcWidth } from '../model';
import type { SavedEdit } from '../edit';
import { editStore, hashOf } from './edit-store';
import type { InfoPanel } from './panel-info';
import type { NcOpenOptions, NcPayload, ParseResult } from './protocol';
import type { SimHost, SimView } from './sim';

// 501차 ⓪: 앱(app.ts onMeasure·renderStatus·refreshBar — 모두 문서가 있을 때만)이 쓰는 측정 글 함수도 이 조각에서 다시 내보낸다 — app.ts가 measure.ts를
// 값으로 가져오지 않아 measure.ts가 첫 화면 JS에서 빠진다(모바일 성능 예산 jsBytes; 함수·값은 같음 — 동작 바뀜 0)
export { MEASURE_LOADING, measureHint, measureLines, snapPair, trackMarks } from './measure';
// 575차: 코드 목록(panel.ts ensureCode — 문서가 있을 때만)도 같은 까닭으로 여기서 다시 내보낸다
export { VirtualList } from '../view/vlist';
// 627차: 패널에서 문서가 있어야만 쓰는 부품(크기 손잡이 · 재생 막대 · 코드 줄 · 찾기)도 같은 까닭으로
export { bindGrip, codeRow, findBar, findGo, findScan, playBar } from './panel-late';

/**
 * 510차(WCAG 2.5.7 — STEP 501차 viewhelp panView와 같은 셈): 모형을 화면에서 오른쪽(dx > 0)·위(dy > 0)로 화면 높이의 dx·dy배 옮긴 카메라.
 * 대상점(눈도 함께)을 화면 축(코어 cameraBasis — 굴림 포함)의 반대쪽으로 옮긴다 — 끌기(코어 panCamera)와 같은 방향, 보는 방향·거리·굴림은 그대로.
 * 화면 높이 = 2·distance·tan(fovY/2)(원근은 대상점 깊이에서, 평행은 화면 그대로 — 코어 CameraState 주석). 이 조각에 둔 까닭: 첫 화면 app.ts가 camera 셈을
 * 값으로 가져오면 camera 모듈 몸이 첫 화면 JS로 옮겨 와 gzip 약 5 KB 늘었다(510차 빌드)
 */
export function panView(c: CameraState, dx: number, dy: number): CameraState {
  const { right, up } = cameraBasis(c);
  const h = 2 * c.distance * Math.tan(c.fovY / 2);
  return { ...c, target: c.target.map((t, i) => t - (right[i]! * dx + up[i]! * dy) * h) as typeof c.target };
}

/**
 * 553차: 카메라를 통째로 두는 다시 읽기(형식(방언)·기계·읽기 설정 — app.ts reparse)도 경로 범위가 바뀌면 552차 결정대로(사용자가 맞춘 투영·방향은 지키고
 * 좌표에 매인 거리·대상점만 새로) 그 방향으로 전체 보기. 다시 읽기 앞에 불러 지금 맞춤 범위(코어 fitBounds)를 잡고, 돌려준 함수를 카메라를 둔 뒤에 부른다 —
 * 범위가 그대로면 아무것도 하지 않는다(당겨 본 카메라 그대로). 전에는 Haas 볼트 구멍·LinuxCNC 선반 반지름·작업 원점(G28·G53)으로 범위가 커지면 화면 밖으로,
 * 읽지 않는 Siemens 낱말·블록 건너뛰기로 작아지면 화면 한 점으로 남았다. 「보기 선택」(반경 보정 경로·꺼진 가공 그리기)은 같은 좌표에 더 그리는 것이라
 * 묶음 켜고 끄기(카메라를 둠)처럼 보지 않는다(범위가 넓어져도 그대로).
 * 560차: 깎은 소재가 보이는 동안(stock)은 맞춤 범위에 소재가 들고 다시 읽은 바로 뒤에는 아직 없어 늘 달랐다 — 형식·기계 설정을 바꿀 때마다 당겨 본 화면이
 * 소재를 뺀 경로만의 전체 보기로 뛰었다. 그때는 문서 장면의 경로 범위(Scene3d.bounds)끼리 견준다
 */
export function keepFit(v: Viewer3d | null, d: NcDoc, opts: NcOpenOptions, stock: boolean): () => void {
  const was = d.ncOptions;
  const at = (): string => JSON.stringify(stock ? d.scene.bounds : v!.fitBounds) ?? '';
  const box = v && !was.comp === !opts.comp && !was.mprDisabled === !opts.mprDisabled ? at() : '';
  return () => {
    if (box && at() !== box) v!.fit(false);
  };
}

/**
 * 561차: 지금 카메라가 전체 보기(코어 fit) 그대로인지 — 같은 방향으로 맞춘 카메라와 대상점·거리가 같은가.
 * 562차: 코어 fit을 불러 보고 되돌리는 대신 같은 셈(fitCamera)만 한다 — 되돌리기가 옮기던 카메라를 그 자리에 세웠다.
 * 폭:높이는 마지막에 그린 캔버스의 것(화소로 반올림한 값)이라 0.5%까지는 같은 것으로 본다
 */
export function atFit(v: Pick<Viewer3d, 'getCamera' | 'fitBounds' | 'canvas'>): boolean {
  const c = v.getCamera();
  if (!c?.target) return false;
  const f = fitCamera(c, v.fitBounds, v.canvas.width / v.canvas.height);
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= c.distance * 0.005;
  return near(f.distance, c.distance) && f.target.every((x, i) => near(x, c.target[i]!));
}

/**
 * 562차: 3D 보기 아래 띠(재생·판재 따라가기)를 보이거나 숨긴다. 전체 보기가 그림 칸 전체에 맞아 세로로 긴 경로(선반)의 아래 100px쯤이 띠 밑에 있었다 —
 * 띠가 떠 있는 동안 그림 칸은 띠 위까지이고(styles.css), 전체 보기 그대로 보고 있었으면 바뀐 칸에 같은 방향으로 다시 맞춘다(폭에 맞은 그림은 줄지 않는다).
 * 돌리거나 당겨 본 카메라는 그대로 — 보던 그림이 칸 높이만큼 줄었다가 띠가 닫히면 돌아온다.
 * 맞춤은 칸 크기가 바뀐 그 프레임에(코어의 크기 관찰이 먼저 만들어져 먼저 불린다)
 */
export function showStrip(v: Viewer3d | null, el: HTMLElement, on: boolean): void {
  if (el.hidden !== on) return;
  const fit = v && atFit(v);
  el.hidden = !on;
  if (!fit) return;
  const ro = new ResizeObserver(() => {
    ro.disconnect();
    v.fit(false);
  });
  ro.observe(v.canvas);
}

/**
 * 다시 읽은 결과를 같은 문서에 바꿔 끼운다(고른 것·재생 위치는 지운다).
 * 307차(WCAG 3.3.7): 숨긴 묶음(정보 탭 묶음 상자·공구 탭 눈 단추)은 둔다 — 전에는 해석 설정·기계·읽기 설정을 바꿔 다시 읽을 때마다 모두 다시 보여 다시 골라야 했다.
 * 묶음 이름은 결과가 바뀌어도 뜻이 같고 앱이 새 장면에 다시 건다(app.ts applyDoc — 이번 결과에 없는 이름은 코어가 아무것도 하지 않음). 새 문서는 빈 묶음(createDoc)
 */
export function replaceResult(d: NcDoc, res: ParseResult, opts: NcOpenOptions): void {
  d.kind = res.kind;
  d.scene = res.scene;
  // 588차: 기본 단위를 바꿔 다시 읽으면 길이 글의 자리도 그 단위로(인치 넷째 — 전에는 열 때의 자리로 남았다)
  setLengthUnits(d.scene.units);
  d.nc = res.nc ?? null;
  d.mpr = res.mpr ?? null;
  d.ms = res.ms;
  d.ncOptions = { ...opts };
  // 작업: 주 프로그램을 바꾸면 이름도 바꾼다. 다시 읽은 글에는 잇지 않은 파일이 없으므로 앞의 것을 둔다
  if (res.job) {
    d.job = { ...res.job, skipped: res.job.skipped.length ? res.job.skipped : (d.job?.skipped ?? []) };
    d.name = res.job.main;
  } else d.job = null;
  d.highlight = [];
  d.pick = null;
  d.measure = null;
  d.selLine = -1;
  d.selMoves = [];
  d.selKey = null;
  d.playSec = null;
  d.playMove = -1;
  if (!panelTabs(d).some(([k]) => k === d.panelTab)) d.panelTab = panelTabs(d)[0]![0];
  if (timer) timer.timeDoc(d);
  // 575차: 견주던 것은 새 결과·새 설정으로 다시(앞 결과는 바로 놓는다)
  void d.compare?.start();
  d.edit?.reread();
}

/** 622차: 반경 보정을 켠 프로그램의 시간을 옮긴 길로 재는 조각(보정을 켠 밀링 프로그램을 열 때만 받는다) */
let timer: typeof import('./comp-time') | null = null;
const loadTimer = onceImport(() => import('./comp-time').then((m) => (timer = m)));
const bent = (d: NcDoc): boolean => !!d.nc?.compRuns?.length && !d.nc.lathe;
/** 문서가 화면에 있지 않은 때(견주기 · 고치기 전의 것 · 지은 파일). 조각을 받지 못하면 적힌 길의 시간 그대로다 */
export const timeAside = async (...docs: Parameters<NonNullable<typeof timer>['timeDoc']>[0][]): Promise<void> => {
  if (docs.some((d) => bent(d as NcDoc))) await loadTimer().then((m) => docs.forEach((d) => m.timeDoc(d)), (e: unknown) => console.error(e));
};
/** 적힌 길로 잰 값 그대로의 해석 결과(옮긴 길로 잰 것이 없으면 그것) */
export const asWritten = (nc: NcPayload): NcPayload => timer?.asWritten(nc) ?? nc;
/** 622차: 시간과 길이를 어느 길로 쟀는지(정보 탭과 작업 시트). 보정을 켠 밀링이 아니면 없다 */
export function timeNotes({ compTime: t }: NcPayload): string[] {
  if (!t) return [];
  return [
    ...(t.written === null ? [] : [`반경 보정으로 옮긴 길로 쟀습니다. 적힌 길로 재면 ${formatDuration(t.written)}입니다.`]),
    ...(t.lost ? ['반경 보정 값을 몰라, 보정을 켠 이동의 시간과 길이는 적힌 길로 쟀습니다. 어떤 길인지는 깎기 탭의 「반경 보정」에서 고르십시오.'] : []),
  ];
}
interface TimeHost {
  readonly doc: NcDoc | null;
  refreshPlayStrip?(): void;
  readonly panel?: { readonly body?: HTMLElement; onPlayback?(): void; render?(): void };
}
/** 시간이 바뀌었다: 보이는 글을 맞춘다(깎기 탭은 스스로 다시 그린다) */
export function timeSaid(host: Partial<TimeHost>, d: NcDoc): void {
  d.compare?.retime?.();
  d.edit?.retime();
  host.refreshPlayStrip?.();
  const { panel } = host;
  if (!panel) return;
  panel.onPlayback?.();
  if (d.panelTab === 'tools') panel.render?.();
  // 정보 탭은 그 묶음만: 기계의 값을 넣던 칸이 떼이지 않게(reach-ui.ts)
  else for (const el of panel.body?.querySelectorAll('[data-times]') ?? []) el.dispatchEvent(new Event('retime'));
}
/** 연 문서의 시간을 지금 고른 것 · 공구 표 · 기계의 값으로 다시 잰다 */
export function followTime(host: TimeHost, d: NcDoc): void {
  if (!bent(d)) return;
  const was = d.nc!.timeline;
  const run = (): void => {
    // 조각을 받는 사이 견주기가 먼저 쟀을 수도 있다
    if (host.doc === d && (timer!.timeDoc(d) || d.nc?.timeline !== was)) timeSaid(host, d);
  };
  if (timer) run();
  else loadTimer().then(run, (e: unknown) => console.error(e));
}

/** 615차: 줄 고치기의 조각을 받아 켠다(saved = 이 브라우저에 남은 것을 이어서). 받지 못하면 다른 조각과 같은 실패 알림(다시 시도) */
function openEdit(p: InfoPanel, d: NcDoc, saved?: SavedEdit, run = (m: typeof import('./edit-ui')): unknown => m.startEdit(p, d, saved)): void {
  oneShot();
  void import('./edit-ui').then(
    (m) => {
      loadDone('줄 고치기');
      return run(m);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed('줄 고치기', () => openEdit(p, d, saved, run));
    },
  );
}
/** 621차: 그 줄들에서 찾아 바꾸기(옮기기 전 점검의 줄 묶음 — port-ui.ts) */
export const replaceIn = (p: InfoPanel, d: NcDoc, lines: readonly number[], find: string): void => openEdit(p, d, undefined, (m) => m.startReplace(p, d, lines, find));

const PENCIL = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 16l.8-3.6L13 4.2a1.5 1.5 0 0 1 2.1 0l.7.7a1.5 1.5 0 0 1 0 2.1l-8.2 8.2z"/><path d="M11.6 5.6l2.8 2.8"/></svg>';
/** 615차: 코드 탭의 찾기 칸(find) 끝에 고치기 단추를 달고, 켰으면 그 밑의 줄을 돌려준다(panel.ts renderCode) */
export function editBar(p: InfoPanel, d: NcDoc, find: HTMLElement): HTMLElement | '' {
  let b = find.querySelector<HTMLButtonElement>('.edit-btn');
  if (!b) {
    find.append((b = h('button', { class: 'btn small icon-only edit-btn', type: 'button', title: '줄 고치기', 'aria-label': '줄 고치기', html: PENCIL })));
    b.addEventListener('click', () => {
      const now = p.doc!;
      // 남은 것이 있으면 이어서: 새로 고치기 시작하면 남은 것을 덮어쓴다
      if (!now.edit) return openEdit(p, now, now.kept);
      now.edit.toggle();
      editBar(p, now, find);
    });
  }
  b.setAttribute('aria-pressed', String(!!d.edit?.on));
  restartButton(p, d, find);
  return d.edit?.bar ?? '';
}

/** 문서의 바이트: 고친 글을 읽어 보이는 중이면 그 글(다시 시작할 파일 · 옮긴 파일) */
export async function bytesOf(d: NcDoc): Promise<Uint8Array> {
  const nc = d.nc!;
  if (d.edit?.bytes()) return nc.source.bytes;
  return d.original ? new Uint8Array(await d.original.arrayBuffer()) : nc.source.bytes;
}

const RESUME = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 4h14M3 16h5M3 10h3"/><path d="M10 8.5l7 4.25-7 4.25z"/></svg>';
/** 616차: 고치기 단추 옆의 「이 줄부터 다시 시작」. 선반 · 여러 파일을 이은 작업에서는 짓지 않으므로 감춘다(src/restart.ts) */
function restartButton(p: InfoPanel, d: NcDoc, find: HTMLElement): void {
  let b = find.querySelector<HTMLButtonElement>('.restart-btn');
  if (!b) {
    find.append((b = h('button', { class: 'btn small icon-only restart-btn', type: 'button', title: '이 줄부터 다시 시작', 'aria-label': '이 줄부터 다시 시작', html: RESUME })));
    b.addEventListener('click', () => openRestart(p));
  }
  b.hidden = !d.nc || !!d.nc.lathe || !!d.job;
  placeButton(p, d, find);
}
const SHIFT = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2.5 11.5h6v6h-6z"/><path d="M11 9.5l4-4 3 3-4 4z"/><path d="M4 8.5a6 6 0 0 1 5-5M6.8 2.8L9 3.4l-.8 2.2"/></svg>';
const PLACE = '프로그램 옮기고 돌리기';
const NUMBER = '줄 번호 다시 매기기';
const UNFOLD = '프로그램 펼치기와 나누기';
const UNFOLD_TURN = '프로그램 펼치기';
/** 633차: Sinumerik의 선반은 펼치는 상자에서 합치는 상자로 들어간다(여러 파일을 함께 연 작업은 펼치기만) */
const JOIN_TURN = '프로그램 펼치기 · 합치기';
const TURNED = '줄 번호 다시 매기기 · 펼치기 · 합치기';
/**
 * 624차: 그 옆의 「프로그램 옮기고 돌리기」(src/place.ts). 626차: 선반에서는 줄 번호 다시 매기기만 되고, 629차부터 그 상자에서 펼치기도, 630차부터 합치기도 연다.
 * 627차: 옮기지 않는 것(부프로그램을 함께 연 작업 · Heidenhain)에서는 펼치기와 나누기(src/unfold.ts · src/divide.ts)를 바로 연다. 차례로 이은 작업에서는 감춘다
 */
const onlyUnfold = (d: NcDoc): boolean => !!d.job || d.nc?.kind === 'heidenhain' || sieTurn(d);
/** 631차: Sinumerik의 선반은 펼치기만 된다(줄 번호와 합치기는 아직). 윤곽을 다른 파일에서 부르는 일이 많아 함께 연 작업에서도 */
const sieTurn = (d: NcDoc): boolean => !!d.nc?.lathe && d.nc.dialect === 'siemens';
function placeButton(p: InfoPanel, d: NcDoc, find: HTMLElement): void {
  let b = find.querySelector<HTMLButtonElement>('.place-btn');
  if (!b) {
    find.append((b = h('button', { class: 'btn small icon-only place-btn', type: 'button', title: PLACE, 'aria-label': PLACE, html: SHIFT })));
    b.addEventListener('click', () => openPlace(p));
  }
  b.title = sieTurn(d) ? (d.job ? UNFOLD_TURN : JOIN_TURN) : d.nc?.lathe ? TURNED : onlyUnfold(d) ? UNFOLD : PLACE;
  b.setAttribute('aria-label', b.title);
  b.hidden = !d.nc || !!d.job?.chain || (!!d.nc.lathe && !!d.job && !sieTurn(d));
  craftButton(p, d, find);
}
const DRAFT = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2.5 5.5h9v9h-9z"/><path d="M5 8h4v4H5z"/><path d="M15.5 2.5v6M12.5 5.5h6M15.5 12v5"/></svg>';
/** 646차: 치수에서 새 프로그램을 짓는 상자(craft-ui.ts) — 시작 화면에서도 이 조각을 거쳐 연다(첫 화면이 그 상자의 조각들 이름을 싣지 않게) */
export const openCraft = (host: CraftHost): void => openLate(CRAFT, () => import('./craft-ui'), (m) => m.startCraft(host, () => [document.querySelector<HTMLElement>('.craft-btn')]));
/** 연 문서와 상관없으므로 프로그램이면 늘 보인다 */
function craftButton(p: InfoPanel, d: NcDoc, find: HTMLElement): void {
  let b = find.querySelector<HTMLButtonElement>('.craft-btn');
  if (!b) {
    find.append((b = h('button', { class: 'btn small icon-only craft-btn', type: 'button', title: CRAFT, 'aria-label': CRAFT, html: DRAFT })));
    b.addEventListener('click', () => openCraft(p.host as CraftHost));
  }
  b.hidden = !d.nc || !p.host.openBuffer;
}
function openPlace(p: InfoPanel): void {
  oneShot();
  if (p.doc?.nc?.lathe && !sieTurn(p.doc)) return openNumber(p);
  if (p.doc && onlyUnfold(p.doc)) return openUnfold(p);
  void import('./place-ui').then(
    (m) => {
      loadDone(PLACE);
      if (p.doc?.nc) m.startPlace(p, p.doc);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(PLACE, () => openPlace(p));
    },
  );
}
/** 626차: 줄 번호 다시 매기기(선반은 바로, 밀링은 옮기고 돌리기 상자에서) */
export function openNumber(p: InfoPanel): void {
  void import('./number-ui').then(
    (m) => {
      loadDone(NUMBER);
      if (p.doc?.nc) m.startNumber(p, p.doc);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(NUMBER, () => openNumber(p));
    },
  );
}
const JOIN = '여러 프로그램을 한 파일로 합치기';
export const FEEDS = '깎는 양에 맞춰 이송 고치기…';
export const POWER = '깎는 힘과 동력 보기…';
export const TOUR = '빈 이동 줄이기…';
export const GAUGE = '첫 제품 재고 보정 고치기…';
export const FINISH = '깎은 면의 거칠기 보기…';
/** 628차: 합치기(G-code와 Sinumerik은 옮기고 돌리기 상자에서, Heidenhain은 펼치기 상자에서). 630차: 선반은 줄 번호 상자에서, 다른 조각(join-turn-ui.ts)으로 */
export function openJoin(p: InfoPanel): void {
  void (p.doc?.nc?.lathe ? import('./join-turn-ui').then((m) => m.startTurnJoin) : import('./join-ui').then((m) => m.startJoin)).then(
    (start) => {
      loadDone(JOIN);
      if (p.doc?.nc) start(p, p.doc);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(JOIN, () => openJoin(p));
    },
  );
}
/** 627차: 펼치기와 나누기(G-code의 밀링은 옮기고 돌리기 상자에서) */
export function openUnfold(p: InfoPanel): void {
  void import('./unfold-ui').then(
    (m) => {
      loadDone(UNFOLD);
      if (p.doc?.nc) m.startUnfold(p, p.doc);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(UNFOLD, () => openUnfold(p));
    },
  );
}
/** 632차: 깎는 양에 맞춘 이송(깎기 탭에서) */
export function openFeeds(view: SimView, host: SimHost, d: NcDoc): void {
  oneShot();
  void import('./feeds-ui').then(
    (m) => {
      loadDone(FEEDS);
      m.startFeeds(view, host, d);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(FEEDS, () => openFeeds(view, host, d));
    },
  );
}
/** 634차: 깎는 힘과 동력(깎기 탭에서) */
export function openPower(view: SimView, host: SimHost, d: NcDoc): void {
  oneShot();
  void import('./power-ui').then(
    (m) => {
      loadDone(POWER);
      m.startPower(view, host, d);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(POWER, () => openPower(view, host, d));
    },
  );
}
/** 636차: 첫 제품을 재고 고칠 보정(깎기 탭에서) */
export function openGauge(view: SimView, host: SimHost, d: NcDoc): void {
  oneShot();
  void import('./gauge-ui').then(
    (m) => {
      loadDone(GAUGE);
      m.startGauge(view, host, d);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(GAUGE, () => openGauge(view, host, d));
    },
  );
}
/** 637차: 깎은 면의 이론 거칠기(깎기 탭에서) */
export function openFinish(view: SimView, host: SimHost, d: NcDoc): void {
  oneShot();
  void import('./finish-ui').then(
    (m) => {
      loadDone(FINISH);
      m.startFinish(view, host, d);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(FINISH, () => openFinish(view, host, d));
    },
  );
}
/** 635차: 빈 이동 줄이기(깎기 탭에서) */
export function openTour(view: SimView, host: SimHost, d: NcDoc): void {
  oneShot();
  void import('./tour-ui').then(
    (m) => {
      loadDone(TOUR);
      m.startTour(view, host, d);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(TOUR, () => openTour(view, host, d));
    },
  );
}
function openRestart(p: InfoPanel): void {
  oneShot();
  void import('./restart-ui').then(
    (m) => {
      loadDone('이 줄부터 다시 시작');
      if (p.doc) void m.startRestart(p, p.doc);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed('이 줄부터 다시 시작', () => openRestart(p));
    },
  );
}

/** 615차: 새로 연 문서에서 고치던 줄이 이 브라우저에 남아 있으면 이어서 고칠지 띠로 묻는다 */
export async function recallEdit(host: { readonly doc: NcDoc | null; renderNotices(): void }, d: NcDoc): Promise<void> {
  if (!d.nc || d.job) return;
  const saved = await editStore.read(d.name, d.size);
  // 이름과 크기가 같아도 글이 다르면 그 줄들은 이 파일의 것이 아니다
  if (!saved || (d.original && saved.hash !== hashOf(new Uint8Array(await d.original.arrayBuffer()))) || host.doc !== d || d.edit) return;
  d.kept = saved;
  host.renderNotices();
}
export const resumeEdit = (p: InfoPanel, d: NcDoc): void => openEdit(p, d, d.kept);

/**
 * 이동 번호들을 장면의 선분 쌍으로(호는 나눈 선분). segmentIds가 오름차순인 NC 선분 묶음(nc-*)만 본다.
 * 반경 보정 경로(nc-comp)는 프로그램 경로가 아니므로 빼고, withComp면 넣는다.
 * 520차: 선분 수 한도(200,000)를 거뒀다 — 되풀이 속 한 줄의 강조가 앞부분뿐일 수 있었다(이동 하나는 장면이 호를 4,096선분까지로 나눠 재생 표시의 옛 한도와 같았다).
 * 이어진 선분은 한 조각으로 묶고 앞 이동이 끝난 자리부터 찾는다(이동 수십만 개도 한 번에)
 */
export function moveSegments(scene: Scene3d, moveIds: readonly number[], withComp = false): Float32Array {
  const parts: Float32Array[] = [];
  let n = 0;
  const want = Int32Array.from(new Set(moveIds)).sort();
  for (const l of scene.lines) {
    const ids = l.segmentIds;
    if (!ids || !l.id.startsWith('nc-') || (!withComp && l.id === 'nc-comp')) continue;
    let from = 0;
    let to = 0;
    const put = (): void => {
      if (to > from) parts.push(l.positions.subarray(from * 6, to * 6));
      n += to - from;
    };
    for (const m of want) {
      const [a, b] = idRange(ids, m, to);
      if (a >= ids.length) break;
      if (b <= a) continue;
      if (a > to) {
        put();
        from = a;
      }
      to = b;
    }
    put();
  }
  const out = new Float32Array(n * 6);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** 공구 이름 → 재생 표시 모양: 볼 → 'ball', 드릴·센터·모따기·탭 → 'cone', 엔드밀·페이스밀 → 'cylinder' (모르면 null) */
export function toolShape(name: string | undefined): 'ball' | 'cone' | 'cylinder' | null {
  if (!name) return null;
  if (/BALL|\bBN\b|KUGEL|볼/i.test(name)) return 'ball';
  if (/DRILL|SPOT|CENT(?:ER|RE)|CHAMF|C'?SINK|COUNTERSINK|\bTAP|BOHR|ZENTRIER|FASE|SENK|REAM|드릴|센터|모따기|탭|리머/i.test(name)) return 'cone';
  if (/MILL|ENDMILL|\bEM\b|FLAT|FACE|SHELL|SLOT|BULL|FR(?:AE|A|Ä)S|엔드밀|평|페이스/i.test(name)) return 'cylinder';
  return null;
}

/**
 * 재생 중 공구 표시: 모양은 공구 이름(모르면 원뿔), 실제 크기(realSize)면 반지름 = 지름/2(지름을 모르면 화면 크기).
 * 578차: 벡터로 적은 공구 방향이 있으면 이동을 frac만큼 지난 때의 축(모르면 똑바로 — 전과 같은 그림)
 */
export function toolMarker(nc: Pick<NcPayload, 'moves' | 'tools'> & Partial<Pick<NcPayload, 'timeline' | 'dirs'>>, move: number, realSize: boolean, frac = 1): { kind: 'ball' | 'cone' | 'cylinder'; radius?: number; axis?: readonly number[] } {
  const t = move >= 0 && move < nc.moves.count ? nc.moves.tool[move]! : -1;
  const tool = t >= 0 ? nc.tools.find((x) => x.number === t) : undefined;
  const kind = toolShape(tool?.name) ?? 'cone';
  const d = tool?.diameter;
  const axis = nc.dirs && dirAt(nc.dirs, nc.timeline ?? [], move, frac);
  return { kind, ...(realSize && d && d > 0 ? { radius: d / 2 } : {}), ...(axis ? { axis } : {}) };
}

/** 작업 좌표계 번호 → 이름 */
export function wcsLabel(idx: number, dialect: string): string {
  if (idx === 255) return '기계 좌표(G53)';
  if (idx <= 5) return `G${54 + idx}`;
  return dialect === 'siemens' ? `G${505 + idx - 6}` : dialect === 'linuxcnc' ? `G59.${idx - 5}` : `G54.1 P${idx - 5}`;
}

/**
 * 316차(WCAG 3.1.4 약어·3.1.3 낯선 낱말 — AAA): 이동 상태 줄(패널 아래 띠·패널 재생 칸·재생 띠)의 F·S·M3·T·H·D·G 코드·R은 화면 어디에도 풀이가 없었다
 * (CNC를 처음 쓰는 사람은 「F300 · S2500 M3」·「G43 H7 · G55 · G90 · G17」를 읽지 못함 — 판단 띠·정보 탭 풍선 글은 그 때·그 탭에서만). 그 줄의 풍선 글·설명으로
 * 약어 풀이 한 줄(새 원문 하나 — 사전 넷). 보이는 꼴 그대로
 */
export const STATE_KEY = 'F 이송 속도(G93 역시간 · G95 회전당) · S 주축 회전수(M3 정회전 · M4 역회전) · T 공구 · G43 H 공구 길이 보정 · G41/G42 D 반경 보정 · G54~G59 작업 좌표계 · G90 절대 · G91 증분 · G17~G19 평면 · G16 극좌표 · R 반지름';

/** 578차: 공구 방향의 풀이(벡터가 있는 문서만 STATE_KEY 뒤에) */
const DIR_KEY = '공구 기움 Z축에서 기운 각(공구 끝에서 자루 쪽 방향 X, Y, Z)';

/** 579차: 5축 기계 구조를 골랐는데도 방향을 모르는 까닭(tooldir.ts DirWhy) */
const DIR_WHY: Record<number, string> = { 1: '공구 축 방향 모름(공구 끝점 제어 꺼짐)', 2: '공구 축 방향 모름(기울인 작업 평면)', 3: '공구 축 방향 모름(고른 기계 구조로 셈할 수 없는 회전축)' };
// 580차: 평면에 맞춰 도는 블록의 가운데
DIR_WHY[6] = DIR_WHY[2]!;

/**
 * 현재 블록(이동 i) 상태 한 덩어리: 끝점 X·Y·Z, 이송·주축·냉각, 공구·H·D, 모달 G(좌표계·G90/G91·평면·보정·이송 꼴·극좌표·변환),
 * 고정 사이클, 원호(중심·반지름·중심각). 줄마다 하나씩(패널 아래 띠·재생 띠).
 * legend는 약어 풀이(STATE_KEY)를 지금 화면 언어로 — 번역층이 건너뛰는 상태 칸(패널 재생 칸·재생 띠 — 칸 글도 그릴 때 옮김)의 풍선 글.
 * 578차: 벡터로 적은 공구 방향이 있으면 이동을 frac만큼 지난 때(재생 — 고른 줄은 끝점)의 기운 각과 방향
 */
export function moveState(nc: NcPayload, i: number, units: string, frac = 1): { pos: string; motion: string; modal: Mixed; arc: string; legend: string } | null {
  const m = nc.moves;
  if (i < 0 || i >= m.count) return null;
  const k = (i + 1) * 3;
  const u = units ? ` ${units}` : '';
  // 645차: 여러 자리에 놓은 파일은 기계의 화면에 나오는 값(그 자리의 작업 좌표)을 적고, 놓은 데서 본 자리를 덧붙인다
  const drawn = [...m.points.subarray(k, k + 3)];
  const own = ownAt(nc, i, drawn);
  const pos = `X ${fmtX(own[0]!, nc.lathe)} · Y ${fmtNum(own[1]!)} · Z ${fmtNum(own[2]!)}${u}${own.some((v, a) => v !== drawn[a]) ? ` · 처음 자리에서 ${fmtPt(drawn)}` : ''}`;
  const fl = m.flags[i]!;
  const kind = MOVE_KIND_NAMES[m.kind[i]!] ?? 'feed';
  const sp = m.spindle[i]!;
  const parts: string[] = [KIND_LABEL[kind] ?? kind];
  if (nc.dirs) {
    const v = dirAt(nc.dirs, nc.timeline, i, frac);
    parts.push(v ? `공구 기움 ${fmtNum(tiltOf(v), 1)}° (${fmtPt(v)})` : (DIR_WHY[dirWhy(nc.dirs, i)] ?? '공구 축 방향 모름'));
  }
  if (kind !== 'rapid' && m.feed[i]! > 0) parts.push(`F${fmtFeed(m.feed[i]!)}${fl & FLAG_INVERSE_TIME ? '(G93)' : fl & FLAG_PER_REV ? '(G95)' : ''}`);
  // 294차: 회전수는 쉼표 없는 글(「S12000」 — 프로그램 글 꼴)이되 1e21 넘는 값도 지수 꼴(「S1e+21」) 없이 — 화면 수 꼴(fmtNum)에서 쉼표만 뺀다.
  // 383차: 프로그램 S(float32)는 그 값으로 돌아가는 가장 짧은 십진(fmtFeed — 이송 글과 같은 길), G96 주속 일정이 셈한 회전수(MODAL_CSS)만 정수 글 —
  // 전에는 모두 정수 글이라 S1500.5가 「S1501」(셈 회전수를 가장 짧은 십진으로 쓰면 이동마다 「S1591.549」 꼴 소수가 섞임)
  // 386차: 0.5 밑 셈 회전수(G50 S0.0003으로 자름)는 정수 글이 「S0 M3」(도는데 0)이라 fmtFeed 길(0이면 첫 유효 자리 — 길이 자리 안은 전과 같은 글)
  const rpm = (m.modal[i]! & MODAL_CSS && Math.abs(sp) >= 0.5 ? fmtNum(Math.abs(sp), 0) : fmtFeed(Math.abs(sp))).replace(/,/g, '');
  parts.push(sp > 0 ? `S${rpm} M3` : sp < 0 ? `S${rpm} M4` : '주축 정지');
  if (fl & FLAG_COOLANT) parts.push('냉각');
  const t = m.tool[i]!;
  const h = m.hNum[i]!;
  const dd = m.dNum[i]!;
  // 567차: 글이 G10으로 그 H의 길이를 적었으면 값도 — 「G43 H1(120.5)」(이송의 「F0.1(G95)」 꼴)
  const hs = nc.hLengths ?? [];
  let hAt = hs.length - 3;
  while (hAt >= 0 && hs[hAt]! > i) hAt -= 3;
  const hl = hAt >= 0 && hs[hAt + 1] === h ? `(${fmtNum(hs[hAt + 2]!)})` : '';
  const tl = [t >= 0 ? toolLabel(nc, t) : '공구 없음', fl & FLAG_TOOL_LENGTH ? `G43${h >= 0 ? ` H${h}${hl}` : ''}` : '', fl & FLAG_COMP_LEFT ? `G41${dd >= 0 ? ` D${dd}` : ''}` : fl & FLAG_COMP_RIGHT ? `G42${dd >= 0 ? ` D${dd}` : ''}` : ''].filter(Boolean);
  const md = m.modal[i]!;
  const g: string[] = [wcsLabel(m.wcs[i]!, nc.dialect), md & MODAL_INC ? 'G91' : 'G90', ['G17', 'G18', 'G19'][md & MODAL_PLANE] ?? 'G17'];
  if (md & MODAL_POLAR) g.push('G16');
  if (md & MODAL_XF) g.push('좌표 변환');
  const cyc = md >> 8;
  if (fl & FLAG_CYCLE) g.push(cyc ? `G${cyc} 사이클` : '사이클');
  if (fl & FLAG_MACHINE_EST) g.push('기계 좌표 쪽(추정)');
  else if (fl & FLAG_START_EST) g.push('출발 높이 추정(기계 좌표 쪽)');
  let arc = '';
  const ai = m.arc[i]!;
  // 574차: 감긴 각·기울인 평면의 원호는 직선 조각이라 이 줄이 비었다 — 나누기 앞 호의 것
  const b = bentArcOf(nc.bentArcs, i);
  const text = (c: number[], r: number, sweep: number): string => `중심 ${fmtPt(ownAt(nc, i, c), nc.lathe)} · R ${fmtNum(r)} · ${sweep < 0 ? '시계' : '반시계'} ${fmtNum(Math.abs((sweep * 180) / Math.PI), 1)}°`;
  if (b >= 0) {
    const t = nc.bentArcs!;
    const c = Array.from(t.center.subarray(b * 3, b * 3 + 3));
    arc = text(c, Math.hypot(...c.map((v, a) => m.points[t.move[b]! * 3 + a]! - v)), t.sweep[b]!);
  } else if (kind === 'arc' && ai >= 0) {
    const a = nc.arcs;
    const plane = a.plane[ai]!;
    const [a0, a1] = PLANE_AXES[plane] ?? PLANE_AXES[0]!;
    const c = [a.center[ai * 3]!, a.center[ai * 3 + 1]!, a.center[ai * 3 + 2]!];
    const r = Math.hypot(m.points[i * 3 + a0]! - c[a0]!, m.points[i * 3 + a1]! - c[a1]!);
    arc = text(c, r, a.sweep[ai]!);
  }
  // 공구 이름(이름만 있는 공구)은 파일 글
  return { pos, motion: parts.join(' · '), modal: joinMixed([...tl, ...g].map((x) => [x])), arc, legend: uiText(STATE_KEY) + (nc.dirs ? ` · ${uiText(DIR_KEY)}` : '') };
}

/**
 * 559차: 3D에서 누른 것이 급속인데 같은 자리에 이송·드릴 선이 겹쳐 있으면 그 선으로. 코어 고르기는 화면 거리·깊이가 같으면 묶음 차례의 앞(급속 — scene.ts가 먼저 넣음)을 고르는데
 * 화면에는 뒤에 그린 이송·드릴 선만 보인다 — 고정 사이클 구멍(바닥에서 급속으로 되돌림)의 초록 선을 누르면 어디서나 「급속 · 끝점 Z10」이고, 내려가는 이송을 누르면 되돌리는 급속 줄이 골라졌다.
 * 후보는 코어 pickCandidates(보이는 묶음·재생 한도·단면은 누르기와 같은 규칙)에서 묶음마다 하나씩 보고, 급속과 같은 점을 지나는 것만(가까운 다른 선은 아님).
 * key = 가상 커서(키보드): 겹친 줄은 Tab으로 돌려 고르므로 같은 줄 안에서만 바꾼다(급속 줄을 돌려 고른 것을 다른 줄로 바꾸지 않게 — keysnap.ts 알림 이름도 이 함수로)
 */
export function drawnPick(d: NcDoc, v: Pick<Viewer3d, 'project' | 'pickCandidates'>, p: Pick3d, key = false): Pick3d {
  const line = d.nc?.moves.line;
  if (!line || p.kind !== 'line' || (p.id !== 'nc-rapid' && p.id !== 'nc-machine')) return p;
  const at = v.project(p.point);
  if (!at) return p;
  const same = (x: number, k: number): boolean => Math.abs(x - p.point[k]!) <= 1e-5 * Math.max(1, Math.abs(x));
  return (
    v
      .pickCandidates(at.x, at.y, { group: (c) => c.id, max: 8 })
      .find((c) => c.kind === 'line' && /^nc-(?!rapid|machine|comp)/.test(c.id) && (!key || line[c.index] === line[p.index]) && c.point.every(same)) ?? p
  );
}

/**
 * 상태 막대 오른쪽: 고른 것 한 줄 요약(측정이 있으면 측정 먼저).
 * measuring은 측정 모드가 켜져 있는지(결과가 없으면 안내 글), touch는 손가락 기기인지(안내에서 Esc 설명을 뺀다).
 */
export function selectionSummary(d: NcDoc | null, measuring = false, touch = false): Mixed {
  if (!d) return [];
  const u = unitLabel(d.scene.units);
  if (d.measure) {
    const m = d.measure;
    return [`거리 ${fmtNum(m.distance)}${u ? ` ${u}` : ''} · dx ${fmtX(m.dx, d.nc?.lathe)} · dy ${fmtNum(m.dy)} · dz ${fmtNum(m.dz)}`];
  }
  if (measuring) return [statusMeasureHint(touch)];
  const p = d.pick;
  if (d.nc && d.selLine >= 0) {
    const head = lineLabel(d, d.selLine);
    if (p && (p.kind === 'line' || p.kind === 'point') && p.id.startsWith('nc-') && p.index >= 0 && p.index < d.nc.moves.count) return mix`${head} · ${moveSummary(d.nc, p.index)} · ${fmtPt(p.point, d.nc.lathe)}`;
    const n = d.selMoves.length;
    return n ? mix`${head} · 이동 ${fmtCount(n)}` : mix`${head} · 이동 없음`;
  }
  if (isPanelKind(d.kind) && d.selKey !== null) {
    const op = mprOps(d.scene)[Number(d.selKey)];
    // 조각마다 따로 번역되게 " · "로 잇는다(가공 이름이 앱이 지은 한국어여도 — 예: PGI "수직 드릴 Ø5 × 13" — 그 언어로, MPR 가공 이름은 파일 글)
    if (op) return mix`가공 ${op.index + 1} · ${op.side ? `${op.side} · ` : ''}${opLabel(d, op)}${op.enabled ? '' : ' · 꺼짐'}`;
  }
  if (p) {
    const item = p.kind === 'mesh' ? d.scene.meshes.find((m) => m.id === p.id) : p.kind === 'line' ? d.scene.lines.find((l) => l.id === p.id) : d.scene.points?.find((x) => x.id === p.id);
    return mix`${itemName(d, p.id, item?.name, item?.group)} · ${fmtPt(p.point, d.nc?.lathe)}`;
  }
  return [];
}

/**
 * 고른 줄의 원문(패널 아래 띠). 517차: max 단위(UTF-16) 안에서 글자 묶음째(묶음 나누기가 없는 브라우저는 코드 포인트) 자른다 —
 * 단위로 자르면 서로게이트 짝(그림 글자·확장 한자)이나 묶음(ZWJ로 이은 그림 글자 등)을 갈라 깨진 글자가 떴다(MDN UTF-16 「many String APIs operate on code units」 — 267차 safeFileName과 같은 갈래).
 * 묶음은 줄 전체에서 차례로 받아 넘치는 첫 묶음에서 멈춘다(앞을 잘라 나누면 잘린 자리에서 묶음 끝을 잘못 봐 묶음 반이 들었다). 코드 포인트는 앞 max + 1로 넉넉하다
 */
export function selectedLineText(d: NcDoc, max = 120): string {
  if (d.selLine < 0) return '';
  const t = (d.nc ? sourceLine(d.nc.source, d.selLine) : (d.mpr?.lines[d.selLine] ?? '')).trim();
  if (t.length <= max) return t;
  let cut = '';
  for (const x of typeof Intl.Segmenter == 'function' ? new Intl.Segmenter().segment(t) : t.slice(0, max + 1)) {
    const g = typeof x == 'string' ? x : x.segment;
    if (cut.length + g.length > max) break;
    cut += g;
  }
  return `${cut}…`;
}

/**
 * 패널 아래 띠의 줄: 고른 줄(이름·원문)과 그 이동 상태, 고른 것, 측정 결과(측정 중 결과가 없으면 안내). 보일 줄이 없으면 빈 배열(띠를 숨긴다).
 * 258차: panel.ts renderFoot이 문서가 있을 때 부른다(그 몸통을 그대로 옮겼다 — measuring·touch·phone은 패널 host의 값).
 * 568차: 휴대폰의 코드 탭은 이동 상태 두 줄을 고른 줄 원문보다 먼저 — 줄어든 띠에 두 줄만 보이는데 첫 줄이 바로 위 목록에서 강조된 원문의 되풀이라 공구·보정 줄은 굴려야 보였다
 */
export function footLines(d: NcDoc, measuring: boolean, touch: boolean, phone = false): HTMLElement[] {
  const lines: HTMLElement[] = [];
  const u = unitLabel(d.scene.units);
  const p = d.pick;
  // 575차: 휴대폰의 견주기 탭은 같은 줄을 탭 몸통에 두 프로그램 함께 보인다 — 띠까지 뜨면 낮은 시트에서 그 줄들이 가려졌다(3D에서 누른 것은 그대로)
  if (d.selLine >= 0 && (d.nc || d.mpr) && !(phone && d.panelTab === 'cmp' && !p)) {
    // 줄 이름(작업 파일 이름)과 줄 원문은 파일 글
    lines.push(h('div', {}, h('b', {}, mixSpan(lineLabel(d, d.selLine))), ' ', fileSpan(selectedLineText(d, 80))));
    if (d.nc) {
      const picked = p && (p.kind === 'line' || p.kind === 'point') && p.id.startsWith('nc-') && p.index >= 0 && p.index < d.nc.moves.count ? p.index : -1;
      const mi = picked >= 0 ? picked : (d.selMoves[0] ?? -1);
      const st = mi >= 0 ? moveState(d.nc, mi, u) : null;
      if (st) {
        // 현재 블록 상태: 이동·이송·주축 / 공구·보정·모달 G / 끝점(고른 점) / 원호.
        // 316차: 약어가 든 줄(이동·모달·원호)의 풍선 글·설명 = 약어 풀이(원문 — 이 띠는 번역층이 옮기는 칸)
        lines.push(h('div', { class: 'state', title: STATE_KEY }, st.motion));
        lines.push(h('div', { class: 'state', title: STATE_KEY }, mixSpan(st.modal)));
        if (phone && d.panelTab === 'code') lines.push(lines.shift()!);
        lines.push(h('div', { class: 'dim' }, `끝점 ${st.pos}${picked >= 0 ? ` · 고른 점 ${fmtPt(p!.point, d.nc.lathe)}` : ''}`));
        if (st.arc) lines.push(h('div', { class: 'dim', title: STATE_KEY }, st.arc));
        if (picked < 0 && d.selMoves.length > 1) lines.push(h('div', { class: 'dim' }, `이 줄의 이동 ${fmtInt(d.selMoves.length)}개를 강조했습니다(첫 이동의 상태).`));
      } else lines.push(h('div', { class: 'dim' }, '이 줄은 이동을 만들지 않습니다.'));
    }
  } else if (p) {
    const item = p.kind === 'mesh' ? d.scene.meshes.find((m) => m.id === p.id) : p.kind === 'line' ? d.scene.lines.find((l) => l.id === p.id) : d.scene.points?.find((x) => x.id === p.id);
    // 이름 붙은 공구의 경로·MPR 가공 이름은 파일 글
    const name = item?.name ?? (p.id.startsWith('sim-') ? '깎인 소재' : p.id);
    lines.push(h('div', {}, h('b', {}, '고른 것 '), mixSpan(itemName(d, p.id, item?.name, item?.group)), item?.group && item.group !== name ? mixSpan(mix` · ${itemName(d, '', item.group, item.group)}`, 'dim') : null));
    lines.push(h('div', { class: 'dim' }, `점 ${fmtPt(p.point, d.nc?.lathe)}`));
  }
  if (d.measure) {
    const m = d.measure;
    lines.push(h('div', {}, h('b', {}, '거리 '), `${fmtNum(m.distance)} ${u}`, h('span', { class: 'dim' }, ` · dx ${fmtX(m.dx, d.nc?.lathe)} · dy ${fmtNum(m.dy)} · dz ${fmtNum(m.dz)}`)));
    // 붙잡은 종류(이름마다 따로 번역되게 조각으로)
    const sp = snapPair(m);
    if (sp) lines.push(h('div', { class: 'dim' }, h('span', {}, sp[0]), ' → ', h('span', {}, sp[1]), ...(sp[2] ? [' · ', h('span', {}, '잠금')] : [])));
  } else if (measuring) lines.push(h('div', { class: 'dim' }, panelMeasureHint(touch, !!d.nc || !!d.mpr?.snap)));
  return lines;
}

/**
 * 520차(사용자 원칙 2026-11-02 「자르지 말 것」): 긴 목록은 처음 first개만 그리고 나머지는 목록 밑 「… n개 더 보기」가 1,000개씩 끝까지 잇는다(SKP 505차 attrview.ts moreBtn과 같은 글·꼴).
 * 전에는 「처음 300개만 보입니다」(해석 경고)·「그 밖 N곳은 목록에 넣지 않았습니다」(급속) 글뿐이거나 글도 없어(보정 구간 20·3D 보기 경고 300) 나머지를 볼 길이 없었다.
 * 보인 수는 문서에 둔다(NcDoc.shown — 깎기 결과·언어 바꿈으로 탭을 다시 그려도 그대로). 키보드로 누르면 초점은 새로 보인 첫 항목의 버튼(버튼이 없으면 그 항목)으로 —
 * 버튼은 이은 줄 아래로 밀리거나 사라진다. 돌려주는 것 = [목록, 버튼(모두 보이면 null)]
 */
export function moreList(d: Pick<NcDoc, 'shown'>, key: string, list: HTMLElement, total: number, first: number, item: (i: number) => HTMLElement): [HTMLElement, HTMLElement | null] {
  const shown = (d.shown ??= {});
  let at = 0;
  const add = (to: number): void => {
    for (const late = at > 0; at < to && at < total; at++) {
      const row = item(at);
      // 521차: 탭을 그린 뒤 이은 줄은 panel.ts render의 칸 열쇠에 없다 — 깎기 계산 사건이 탭을 다시 그릴 때 초점이 그 줄을 잃고 탭 버튼으로 갔다. 번역층이 옮기기 전 글을 열쇠로 둔다
      const b = late ? row.querySelector('button') : null;
      if (b) b.dataset.key ??= b.textContent!;
      list.append(row);
    }
  };
  add(shown[key] ?? first);
  if (at >= total) return [list, null];
  const label = (): string => `… ${fmtInt(total - at)}개 더 보기`;
  const b = h('button', { class: 'btn small', type: 'button' }, label());
  b.addEventListener('click', () => {
    const had = document.activeElement === b;
    const from = at;
    add(at + 1000);
    shown[key] = at;
    if (at < total) b.textContent = label();
    else b.remove();
    if (!had) return;
    const row = list.children[from] as HTMLElement;
    const to = row.querySelector('button') ?? row;
    if (to === row) row.tabIndex = -1;
    to.focus({ preventScroll: true });
  });
  return [list, b];
}

/**
 * 262차: 브라우저 인쇄(Ctrl+P·⌘P·메뉴 인쇄) 동안 3D 보기를 지금 그림으로 바꿔 둔다. 코어는 WebGL 캔버스를 preserveDrawingBuffer: false로 만들어(코어 설정)
 * 그린 뒤 버퍼가 비면 인쇄 미리보기에 빈 칸·검은 칸으로 찍힐 수 있다. beforeprint는 기다려 주지 않아 코어 toBlob과 같은 동기 길(renderNow 바로 뒤 drawImage)로
 * 2D 캔버스에 떠 GL 캔버스 바로 뒤(덧그림 캔버스 아래 — 같은 칸)에 두고 afterprint에서 걷는다. 인쇄 쪽 칸 크기가 달라도 늘이지 않게 object-fit: contain.
 * 보기 크기·카메라·재생·고른 것은 건드리지 않는다. 뜨지 못하면(문맥을 잃음 등) 두지 않는다(전과 같다). 뷰어는 앱에 하나라 뷰어를 만들 때 한 번 부른다(듣기 둘)
 */
export function printShot(v: Pick<Viewer3d, 'canvas' | 'renderNow'>): void {
  let shot: HTMLCanvasElement | null = null;
  for (const type of ['beforeprint', 'afterprint'] as const)
    window.addEventListener(type, () => {
      shot?.remove();
      shot = null;
      const c = v.canvas;
      if (type === 'afterprint' || !c.isConnected) return;
      try {
        v.renderNow();
        const s = document.createElement('canvas');
        s.width = c.width;
        s.height = c.height;
        s.getContext('2d')!.drawImage(c, 0, 0);
        s.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none';
        s.setAttribute('aria-hidden', 'true');
        c.after((shot = s));
      } catch {
        // 뜨지 못하면 바꿔 두지 않는다
      }
    });
}

/**
 * 267차: 내려받기 이름(그림 저장 <a download> — 앱이 이름을 만드는 곳은 여기 하나). 문서 이름은 고른 파일·여러 파일 작업·주소 ?open= 끝 마디·공유 받은
 * 파일에서 온 남의 글이라 운영 체제가 못 쓰는 글자·이름이 들 수 있고 브라우저마다 다르게 다듬었다. 앱이 한 곳에서: Windows 금지 글자·제어 글자·방향 바꿈·
 * 가둠·표시 글자(보이는 확장자 속이기)·짝 없는 서로게이트는 「_」, 앞뒤 점·빈칸은 지우고(앞 점은 숨은 파일, 점뿐이면 빈 이름), 예약 이름(CON·PRN·AUX·NUL·
 * COM·LPT + 숫자 — 뒤에 점이 붙어도)은 「_」를 덧붙이고, 비면 opencad-nc. ext(ASCII)를 붙여 UTF-8 255바이트를 넘으면 줄기를 글자 묶음 경계에서 줄인다.
 * 그림 저장은 문서가 있어야 하니 이 조각에(첫 화면 JS 밖 — format.ts에 두면 첫 화면 gzip 약 +300 B)
 */
export function safeFileName(stem: string, ext: string): string {
  let s = stem
    .replace(/[<>:"/\\|?*\0-\x1f\x7f\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\ud800-\udfff]/gu, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .replace(/^(con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?=\.|$)/i, '$1_');
  const enc = new TextEncoder();
  let room = 255 - ext.length;
  if (enc.encode(s).length > room) {
    // UTF-8 바이트 수 ≥ UTF-16 길이라 앞 room + 1만 나눠도 된다(거기서 잘린 묶음은 room을 넘어 들지 않는다). 묶음 나누기가 없는 브라우저는 코드 포인트로
    const head = s.slice(0, room + 1);
    let cut = '';
    for (const g of typeof Intl.Segmenter == 'function' ? Array.from(new Intl.Segmenter().segment(head), (x) => x.segment) : head) {
      if ((room -= enc.encode(g).length) < 0) break;
      cut += g;
    }
    s = cut.replace(/[\s.]+$/, '');
  }
  // 518차: 보이는 글자가 없는 이름(U+200B 등뿐)도 빈 이름과 같게(SKP 501차와 같은 꼴 — 보이는 글자가 있으면 속의 보이지 않는 글자는 그대로)
  return (s.replace(/\p{Default_Ignorable_Code_Point}/gu, '') ? s : 'opencad-nc') + ext;
}

/** 607차: 시간에 넣은 기계의 값(정보 탭 · 작업 시트) */
export function paceText(nc: NcPayload): string {
  const { accel, corner } = nc.pace!;
  const u = unitLabel(nc.units);
  const [x, y, z] = accel.map((v) => fmtNum(v));
  return `축 가속도 X ${x} · Y ${y} · Z ${z} ${u}/s², 모서리를 둥글리는 폭 ${fmtNum(corner)} ${u}`;
}

/** 608차: 프로그램이 적은 폭의 이름과 처음 적은 줄(넣은 폭으로 시작한 자리는 줄이 없다) */
export function widthName(d: NcDoc, w: NcWidth): Mixed {
  const u = unitLabel(d.nc!.units);
  const { dev, cut, rapid, line } = w;
  const name =
    dev === -2
      ? '블록마다 멈춤'
      : dev === Infinity
        ? '폭 없이 가장 빠르게'
        : cut
          ? rapid
            ? `블록 끝에서 ${fmtNum(cut)} ${u} 안(급속은 ${fmtNum(rapid)})`
            : `블록 끝에서 ${fmtNum(cut)} ${u} 안(급속은 넣은 폭)`
          : rapid
            ? `급속만 블록 끝에서 ${fmtNum(rapid)} ${u} 안`
            : dev < 0
              ? `넣은 폭 ${fmtNum(d.nc!.pace!.corner)} ${u}`
              : `폭 ${fmtNum(dev)} ${u}`;
  return line < 0 ? [name] : mix`${name} · ${lineAtLabel(d, line)}`;
}

/** 608차: 폭이나 정밀도를 적었지만 쓰지 않은 첫 줄 */
export const unreadNote = (d: NcDoc): Mixed => mix`${lineAtLabel(d, d.nc!.pace!.unread[0]!)}: ${'이 프로그램이 적은 폭이나 정밀도의 뜻을 정하지 못해 쓰지 않고, 그 앞의 폭으로 셈했습니다.'}`;

/**
 * 609차: 회전축이 이송을 묶는 줄을 이어진 것끼리 [처음 줄, 줄 수, 적힌 이송의 몇 배(0 ~ 1)로 가장 느린 곳, 그 줄]. 처음 지난 차례
 */
export function heldRuns(nc: NcPayload): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  const { slow = [] } = nc.turning ?? {};
  for (let k = 0; k < slow.length; k += 2) {
    const [line, part] = [slow[k]!, slow[k + 1]!];
    const last = out[out.length - 1];
    if (last && line === last[0] + last[1]) {
      last[1]++;
      if (part < last[2]) [last[2], last[3]] = [part, line];
    } else out.push([line, 1, part, line]);
  }
  return out;
}

/** 609차: 적힌 이송의 몇 %인지(0.1 ~ 99.9 — 묶였으니 100은 아니다) */
export const heldPart = (part: number): string => fmtNum(Math.min(99.9, Math.max(0.1, Math.round(part * 1000) / 10)));

/** 609차: 작업 시트의 두 줄 — 회전축이 이송을 묶는 첫 줄과 가장 느린 줄 */
export function heldNotes(d: NcDoc): Mixed[] {
  const runs = heldRuns(d.nc!);
  let low = runs[0]!;
  for (const r of runs) if (r[2] < low[2]) low = r;
  return [
    mix`${lineAtLabel(d, runs[0]![0])}: ${`회전축 급속에 묶여 적힌 이송으로 가지 못하는 블록 ${fmtInt(d.nc!.turning!.held)}개의 처음입니다.`}`,
    mix`${lineAtLabel(d, low[3])}: ${`그 가운데 가장 느린 곳으로, 적힌 이송의 ${heldPart(low[2])}%로 갑니다.`}`,
  ];
}

/** 608차: 시간에 넣지 못한 회전 */
export function turnNotes(nc: NcPayload): string[] {
  const { fast = 0, dim = 0 } = nc.turning ?? {};
  return [
    ...(fast ? [`급속으로 도는 블록 ${fmtInt(fast)}개는 도는 시간을 뺐습니다. 기계·읽기 설정에 회전축 급속을 넣으면 셈합니다.`] : []),
    ...(dim ? [`도는 각이나 이송의 뜻을 모르는 블록 ${fmtInt(dim)}개는 도는 시간을 다 넣지 못했습니다.`] : []),
  ];
}

/** 574차: 내보내기 조각(export-data.ts — 누를 때 받는다, 첫 화면 JS 밖)을 받아 run. 받지 못하면 공유용 HTML과 같은 실패 알림(다시 시도) */
export function withExport(label: string, run: (m: typeof import('./export-data')) => void): void {
  oneShot();
  void import('./export-data').then(
    (m) => {
      loadDone(label);
      run(m);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(label, () => withExport(label, run));
    },
  );
}

/**
 * 518차: 코드 찾기가 견주는 글 — 보이지 않는 글자(Unicode Default_Ignorable_Code_Point — U+200B·U+00AD·U+2060·U+FEFF·방향 글자 등)를 빼고 조합(NFC)을 맞춘다.
 * 복사해 붙인 주석에 그런 글자가 끼거나 macOS에서 온 풀어쓴 한글(NFD)이면 보이는 글로 찾아도 「없음」이었다(W3C Character Model: String Matching — SKP 501·STEP 506차와 같게).
 * 줄 글·고른 줄·저장은 원문 그대로다
 */
const seen = (s: string): string => s.normalize('NFC').replace(/\p{Default_Ignorable_Code_Point}/gu, '');

/**
 * 찾기 칸 글. 249차: NFKC로 「:줄 번호」·N 번호 꼴이면 그 글 — 일본어 입력기 전각 모드의 ：１２０·Ｎ１００·전각 공백(전에는 \d·:에 맞지 않아 글 찾기로 가 「없음」).
 * 글 찾기는 친 글자로(주석의 한글 호환 자모 등을 NFKC가 바꾸지 않게 — 518차: 보이지 않는 글자만 빼고 조합만 맞춤, seen)
 */
export function findQuery(value: string): string {
  const q = seen(value).trim();
  const n = q.normalize('NFKC');
  return /^(:\s*|N0*)\d+$/i.test(n) ? n : q;
}

/** 610차: 코드 탭에서 글 q(대소문자 무시, N 번호면 그 번호)가 든 줄(panel.ts findScan의 몸통을 옮김). ":줄"이면 없음. n = 줄 수, text = 줄 → 글, source = G-code · Heidenhain의 글 */
export function findLines(q: string, n: number, source: NcSource | undefined, text: (i: number) => string): number[] {
  const out: number[] = [];
  if (/^:\s*\d+$/.test(q)) return out;
  const nm = /^N0*(\d+)$/i.exec(q);
  const re = nm ? new RegExp(`^\\s*(?:/\\d?\\s*)?N0*${nm[1]}(?!\\d)`, 'i') : null;
  const needle = q.toUpperCase();
  // 288차(큰 파일 — 줄마다 글로 풀어 50만 줄 약 0.36초 메인을 막았다): G-code·Heidenhain의 ASCII 줄은 바이트로 본다(text.ts asciiHas — 같은 답, 비ASCII 줄만 글로).
  // N 번호는 그 번호 숫자가 없는 ASCII 줄만 건너뛰고 나머지는 정규식 그대로
  const src = source && /^[ -~]+$/.test(needle) ? source : null;
  // 338차(2026-11-02 사용자 「자르지 말 것」): 찾은 줄을 200,000에서 멈춰 셈 글이 「200,000개」(틀린 수)이고 Enter·Ctrl/⌘+G가 그 뒤 찾은 줄로 가지 못했다 — 끝까지 센다
  for (let i = 0; i < n; i++) {
    const a = src && asciiHas(src, i, nm ? nm[1]! : needle);
    if (a === false) continue;
    if (a && !re) out.push(i);
    else {
      const t = seen(text(i));
      if (re ? re.test(t) : t.toUpperCase().includes(needle)) out.push(i);
    }
  }
  return out;
}
