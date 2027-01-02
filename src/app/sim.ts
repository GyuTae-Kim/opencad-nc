/**
 * 소재 깎기 시뮬레이션 화면(켤 때 나눠 받는다 — 첫 화면 JS에 넣지 않는다).
 *
 * - 계산은 웹 워커(src/worker/sim.worker.ts)가 한다. 재생 막대의 자리(이동·비율)를 목표로 보내면 워커가 거기까지 깎고 바뀐 조각 그물만 돌려준다.
 * - 장면은 소재가 처음 다 모였을 때(켜기·다시 계산·공구 경로 보이기를 바꿀 때) 한 번만 문서 장면 + 소재 그물로 만들어 카메라를 지킨 채 올린다
 *   (측정 점을 찍었거나 정밀 조준 중이면 기다린다 — 장면을 바꾸면 측정이 지워진다).
 *   그 뒤 워커가 보낸 조각·옆면·바닥은 코어 0.11.0 setMesh로 그 그물만 바꾼다: 공구 경로 버퍼·고르기 BVH·측정 점·강조·숨김·단면은 그대로다.
 * - 패널 "깎기" 탭: 켜고 끄기, 공구 경로 함께 보이기, 계산 상태, 급속이 소재를 지난 줄, 소재 상자, 해상도·색, 공구 표.
 * - 3축(공구 방향 Z) 높이 지도 근사다. 선반·회전축·기울인 평면은 그리지 않고 까닭을 보인다(src/sim/setup.ts).
 * - 판재 파일(MPR·PGI·XML)은 해석 워커가 만든 재료(MprPayload.sim)로 판 윗면 가공만 깎는다(src/sim/panel.ts). 재생 막대가 없어 기본은 끝까지,
 *   시뮬레이션하지 않은 가공(옆면·아랫면·엣지 밴딩 등)은 까닭별 목록으로 보인다. 판 그물(mpr-board)은 소재가 보이면 뺀다.
 * - 판재 가공 하나씩 따라가기(13차): 깎기 탭의 처음·이전 가공·다음 가공·끝까지·막대로 가공 목록 차례대로 k개까지만 깎는다
 *   (G-code 재생과 같은 길 — 목표 자리를 워커에 보내고 바뀐 조각만 setMesh). 지금 가공(k번째)은 가공 고르기로 강조하고,
 *   패널을 닫으면 3D 보기 아래에 같은 단추의 띠(재생 띠 자리)를 보인다.
 */
import type { Mesh3d, Scene3d, Viewer3d } from 'opencad-viewer3d';
import { docLate } from './core';
import { timeDoc } from './comp-time';
import type { FinishSide } from '../finish-faces';
import type { MillParts } from './gauge-doc';
import { COMP_TOAST, compGroup, compLost, compOf, compPrint, lineIn, wideNc, type Comp } from './comp-ui';
import { MPR_KIND, lineAtLabel, mprOps, opLabel, playPosition, sceneFeatures, unitLabel, type NcDoc } from './doc';
import { calm, fileSpan, h, mixSpan, toast, toastGone, undoToast } from './dom';
import { mix, type FileText } from './filetext';
import { FixtureDesk, spanOf, type FixtureReport, type FixtureSeat } from './fixture-ui';
import { TurnDesk, canTurn } from './turn-ui';
import { LOOSE, LOOSE_HEAD, SAVE_TOUCH, printTouch, touchTables, type TouchHost, type TouchRow } from './touch-ui';
import { fmtInt, fmtNum, fmtPt, setLengthUnits } from './format';
import { mixText, uiText } from './i18n';
import { icon, type IconName } from './icons';
import { AIR } from './air-ui';
import { CUT_LIMITS, forgetLimits, millLines, printCond, renderCond, type CondHost, type CondKit } from './cond-ui';
import { graphMarks, printLoad, renderLoad, renderLoadAir, type LoadHost } from './load-ui';
import { composing } from './keys';
import { errorParts, errorText, rawParts, workerFault } from './protocol';
import { TOOLS_KEY, faceKey, faceName, faceStock, manyWcs, powerSaved, readJson, toolName } from './faces';
import { plain, saveValue, type NcSettings } from './settings';
import { wholeArea, wholeLeft, wholeMeshes, wholeNodes, wholePlan, wholeStock, wholeTitle, type WholePlan } from './whole';
import { sourceLine, sourceText } from '../text';
import { MAX_GRID_NODES, gridFor, type GridSpec } from '../sim/grid';
import { STOCK_RGB, fanIndices, gridIndices, hitPins, panelWallSlope, type SimColorMode, type TileArrays } from '../sim/mesh';
import type { SimEvent, SimMoves, SimPosition } from '../sim/engine';
import {
  PANEL_SKIP_TEXT,
  panelOpSteps,
  panelSimMoves,
  panelStepTarget,
  panelStock,
  type PanelOpStep,
  type PanelSimMoves,
  type PanelSimSkip,
  type PanelSimSource,
  type PanelSimTool,
  type PanelSkipCode,
} from '../sim/panel';
import { BITE_AIR, biteCoarse, joinBites, type Bites } from '../sim/bite';
import type { SimBiteRequest, SimHits, SimInitRequest, SimOthers, SimRequest, SimResponse, SimStats, SimUpdate, SimWholeRequest, SimWholeUpdate } from '../sim/protocol';
import { FLAG_MACHINE_EST, MOVE_RAPID } from '../model';
import type { FixtureRow } from '../sim/fixture';
import { millCuts, type PowerCuts, type PowerTool } from '../power';
import { diaAt } from '../sim/cond';
import { cutSpeeds, cutStages, lengthOf, pointOf, type LoadInput, type LoadSpot, type SimLoad } from '../sim/load';
import { viaPoint, widenMoves, type CompAs, type CompVia } from '../sim/via';
import type { TurnToolRow } from '../sim/turn-setup';
import type { TurnLoop } from '../sim/turn-shape';
import type { WholeResult } from '../sim/whole';
import { applyAffine, rotAxis } from '../affine';
import { firstSeat, oneSeat, ownAt, seatsOf, type Seats } from '../seats';
import { rampColor } from '../mesh';
import { faceAt, faceBack, faceMatrix, faceRows, firstCut, firstFace, toFacePoint, type FaceRow } from '../sim/face';
import {
  SIM_BLOCK_TEXT,
  SIM_RESOLUTIONS,
  autoLongCells,
  bodyCoverage,
  bodyHitRows,
  defaultStock,
  hasCutMoves,
  longCellsFor,
  panelBlocker,
  panelToolRows,
  rapidEventRows,
  simBlocker,
  simToolRows,
  sweepArea,
  usedTools,
  type BodyHitRow,
  type SimBlock,
  type SimBox,
  type SimResolution,
  type SimSkip,
} from '../sim/setup';
import { looseRapid, sureBox } from '../sim/guess';
import { needsOf, slid, type KitNeed } from '../kit';
import { BODY_KEYS, SIM_TOOL_KINDS, prepareTool, type SimTool, type SimToolKind, type SimToolRow, type SimToolTable } from '../sim/tool';

/** 623차: 공구마다 필요한 길이와 그것을 잰 조건. top = 소재 윗면(면이 여럿이면 null), from = 소재 상자를 정한 곳, left = 깎지 않은 이동이 있어 그 뒤는 보지 않음 */
export interface KitCut {
  needs: Map<number, KitNeed>;
  top: number | null;
  from: string;
  left: boolean;
}

/** 640차: 공구 하나로 깎는 면 하나 */
export interface SwapPart {
  req: SimInitRequest;
  comp: Comp | null;
  rows: SimToolRow[];
  /** 소재의 크기를 어림했다 */
  guessed: boolean;
}
/** 날만 남긴 공구(자루와 홀더는 보지 않는다) */
const prepared = ({ kind, diameter, corner, angle }: SimTool): SimTool => ({ kind, diameter, corner, angle });

/** 앱이 시뮬레이션 화면에 주는 것 */
export interface SimHost {
  readonly viewer: Viewer3d | null;
  readonly doc: NcDoc | null;
  /** 632차: 지은 파일을 다시 읽을 설정(feeds-ui.ts) */
  readonly settings: NcSettings;
  /** 3D 보기 요소(계산 중 표시를 붙인다) */
  readonly viewLayer: HTMLElement;
  /** 장면을 다시 올린다(카메라 지킴) */
  refreshScene(): void;
  /** 측정 점을 찍었거나 정밀 조준 중이면 true(장면 전체는 바꾸지 않는다 — 그물 하나 바꾸기는 측정을 지키므로 기다리지 않는다) */
  holdScene(): boolean;
  selectLine(line: number, moves?: number[], reveal?: boolean): void;
  /** 판재 가공 고르기(시뮬레이션하지 않은 가공 목록에서, 가공 하나씩 따라가기의 지금 가공 — 음수면 고른 것 지우기) */
  selectMprOp(i: number, reveal?: boolean): void;
  /** 패널이 열려 있는지(닫혔으면 가공 하나씩 따라가기 띠를 3D 보기에) */
  panelOpen?(): boolean;
  /** 측정 중인지(측정 띠와 자리가 겹쳐 따라가기 띠를 숨긴다) */
  measuring?(): boolean;
  /** 181차: 읽는 동안 덮개가 떠 있는지(덮개 밑에 띠가 비쳐 Tab으로 닿지 않게 숨긴다 — 재생 띠와 같은 조건) */
  busy?(): boolean;
  /** 189차: 3D 보기 아래 따라가기 띠를 붙였다(한 번 — 앱이 재생 띠처럼 크기를 보고 재어 해석 판단 띠·알림을 그 위로 비킨다) */
  stripAdded?(el: HTMLElement): void;
  /** 패널을 다시 그린다(깎기 탭을 보고 있으면) */
  refreshPanel(): void;
  /** 도구 막대 단추 상태를 맞춘다 */
  renderToolbar(): void;
}

/** 자동 확인용 상태 */
export interface SimState {
  on: boolean;
  paths: boolean;
  /** 시뮬레이션하지 않는 까닭(되면 null) */
  blocked: string | null;
  computing: boolean;
  /** 계산한 자리(이동·비율) */
  at: SimPosition | null;
  target: SimPosition | null;
  /** 격자 마디 수(가로·세로) */
  grid: [number, number] | null;
  /** 소재 그물이 장면에 올라갔는지 */
  shown: boolean;
  /** 급속이 소재를 지난 이동 수 */
  rapidEvents: number;
  /** 576차: 자루·홀더가 소재에 닿은 줄 수(치수를 적은 공구만) */
  bodyHits: number;
  /** 605차: 걷어 낸 부피(문서 단위의 세제곱)와 보통보다 뚜렷이 많이 깎는 곳의 수. 끝까지 한 번 깎기 전이면 null */
  load: { volume: number; spots: number } | null;
  /** 581차: 깎지 않은 절삭 이동 수(고른 면이 아니거나 방향·자리를 모르는 이동) */
  skipped: number;
  /** 613차: 놓은 고정구의 조각 수와 닿은 줄 · 가까운 줄(셈하는 중이면 -1). 놓지 않았으면 null */
  fixtures: { pieces: number; touches: number; near: number } | null;
  /** 582차: 절삭이 있는 면마다의 이름(faceKey)과 절삭 이동 수, 고른 면. 면을 나누지 않는 프로그램이면 null */
  faces: { list: [string, number][]; at: string } | null;
  stats: SimStats | null;
  /** 판재 파일: 시뮬레이션하는 가공 수와 하지 않는 가공(까닭별 수). G-code·Heidenhain이면 null */
  panel: { items: number; skipped: Partial<Record<PanelSkipCode, number>>; disabled: number } | null;
  /** 이번 계산에서 뷰어에 올린 횟수: 장면 전체(setScene)와 그물 하나 바꾸기(setMesh) */
  uploads: { scenes: number; meshes: number };
  /** 614차: 선반 프로그램이면 회전체로 깎은 것(turn-ui.ts) */
  turn: ReturnType<TurnDesk['state']> | null;
  /** 판재 가공 하나씩 따라가기: 깎은 가공 수·걸음 수·지금 가공 번호(깎기 전이면 null)·띠가 보이는지. 끝까지(기본)면 null */
  step: { at: number; count: number; op: number | null; strip: boolean } | null;
}

/** 가공 하나씩 따라가기 단추·막대(깎기 탭과 3D 보기 띠가 같은 꼴) */
interface StepEls {
  el: HTMLElement;
  count: HTMLElement;
  name: HTMLElement;
  first: HTMLButtonElement;
  prev: HTMLButtonElement;
  next: HTMLButtonElement;
  all: HTMLButtonElement;
  range: HTMLInputElement;
}

const PREF_KEY = 'opencad-nc.sim';
const SAVE_DXF = '단면의 윤곽 DXF로 저장';
/** 소재 그물 이름·묶음 */
export const SIM_GROUP = '깎인 소재';
/** 654차: 이 앱이 지은 둘째 물림의 글인가(craft-flip-ui.ts flipHead). 머리의 말로 보므로 저장했다 다시 열어도 같다 */
function turnedOver({ source }: NonNullable<NcDoc['nc']>): boolean {
  for (let i = 0; i < Math.min(12, source.lineCount); i++) if (sourceLine(source, i).includes('SETUP 2 OF 2 TURNED OVER')) return true;
  return false;
}
const KIND_LABEL: Record<SimToolKind, string> = { flat: '평 엔드밀', ball: '볼 엔드밀', bull: '불 노즈', drill: '드릴·V 날' };
const FROM_LABEL = { file: '파일 값', user: '사용자 값', default: '기본값' } as const;
/** 576차: 자루·홀더 치수 칸 이름(BODY_KEYS 차례) · 닿은 쪽 */
const BODY_LABEL = { fluteLen: '날 길이', shankDia: '자루 지름', holderAt: '홀더까지', holderDia: '홀더 지름' } as const;
const PART_LABEL = ['자루', '홀더'] as const;
/** 576차: 닿은 자리 표시의 색 — 깊이 색(하늘~남색)·급속(빨강)·소재(회색)와 다른 자홍 */
const PIN_RGBA: Mesh3d['color'] = [0.9, 0.1, 0.72, 1];
const PIN_ID = 'sim-hits';
/** 605차: 누른 「뚜렷이 많이 깎는 곳」의 표시 — 닿은 자리의 자홍과 다른 주황 */
const SPOT_RGBA: Mesh3d['color'] = [1, 0.55, 0, 1];
const SPOT_ID = 'sim-spot';
/** 582차: 깎을 면 목록에 담는 수 */
const FACE_MAX = 200;

interface Prefs {
  res: SimResolution;
  color: SimColorMode;
  paths: boolean;
}

/**
 * 242차: 기억한 깎기 보기 설정 — 깎기 탭에서 고를 수 있는 값만 쓴다(그 밖은 기본값). 전에는 저장한 값을 거르지 않아, 깨진 해상도가 무한대(JSON 1e999)면
 * 깎기를 켤 때 격자 고르기(gridFor — 칸 = 긴 변 / ∞ = 0)가 끝나지 않았고, 수가 아니면 격자 배열을 만들다 RangeError였다
 */
function readPrefs(): Prefs {
  const p = readJson<Record<string, unknown>>(PREF_KEY, {});
  return { res: SIM_RESOLUTIONS.includes(p.res as SimResolution) ? (p.res as SimResolution) : 'auto', color: p.color === 'stock' ? 'stock' : 'depth', paths: p.paths !== false };
}

/**
 * 169차: 깎기 탭 숫자 칸 값 — 받는 수(유한하고 ok)면 그 수, 빈 칸·읽지 못한 글(validity.badInput — 쉼표 소수 등, 브라우저가 빈 값으로 돌림)·받지 않는 수는 undefined.
 * 전처럼 걸지 않고(계산·기억·탭 다시 그리기는 앞 값 그대로) 칸 글을 친 그대로 둔 채 aria-invalid="true"를 둔다(받는 값이면 거둠 — WCAG 3.3.1, 보이는 표시는 styles.css).
 * 정보 탭 readNum(168차)과 같은 꼴 — 이 칸들은 빈 칸에 기본값이 없어 빈 칸도 받지 않는 값(그 함수를 가져오면 정보 탭 조각을 끌어와 여기 둔다).
 * 229차(WCAG 3.3.1·3.3.3): 받지 않는 값이면 받는 꼴 글(msg — ok와 같은 말)을 칸에 잇는다(fieldError)
 */
function readNum(el: HTMLInputElement, msg: string, ok: (n: number) => boolean = () => true, range?: NumRange): number | undefined {
  const t = el.value.trim();
  const n = Number(t);
  const bad = el.validity.badInput || t === '' || !(Number.isFinite(n) && ok(n));
  // 503차: ok는 받아도 칸의 뜻 있는 범위 밖이면 범위 글(정보 탭 502차 꼴 — 0 이하는 msg 그대로)
  const why = bad ? msg : range && (n < range[0] || n > range[1]) ? range[2] : null;
  fieldError(el, why);
  const k = numName.get(el);
  if (k && why && !el.validity.badInput) typed.set(k, [el.value, why]);
  else if (k) typed.delete(k);
  return why ? undefined : n;
}

/** 비울 수 있는 수 칸: 빈 칸이면 null */
function readBlank(el: HTMLInputElement, msg: string, ok: (n: number) => boolean, range: NumRange): number | null | undefined {
  if (el.value.trim() || el.validity.badInput) return readNum(el, msg, ok, range);
  fieldError(el, null);
  typed.delete(numName.get(el) ?? '');
  return null;
}

/** 229차: 받는 꼴 글(readNum ok와 같은 말 — 정보 탭 조각 panel-info.ts에 같은 원문) */
const NUM_POS = '0보다 큰 수를 넣으십시오.';
const NUM_ANY = '-12.5처럼 수를 넣으십시오.';
/**
 * 503차: 칸의 뜻 있는 범위(최소·최대·범위 글 — 정보 탭 panel-info.ts 502차 꼴, 그 조각을 끌어오지 않게 여기 따로) — HTML number의 min·max와
 * 밖이면 틀림 표시·범위 글(WCAG 3.3.1·3.3.3). 공구 지름은 문서 단위 0~1,000(페이스 밀 수백 mm보다 넉넉): 전에는 약 2.7e154를 넘으면
 * 볼·불 노즈 아랫면 셈이 넘쳐 소재가 바닥까지 깎인 모양, 1e39면 자동 소재가 float32 밖이라 소재 상자 오류 글이었다
 */
type NumRange = readonly [min: number, max: number, msg: string];
const NUM_DIA = '0~1,000 사이의 수를 넣으십시오.';
const DIA_RANGE: NumRange = [0, 1000, NUM_DIA];
/** 634차: 줄 번호 */
const LINE_MSG = '이 프로그램의 줄 번호를 넣으십시오.';
/** 619차: 날 수 */
const TEETH_RANGE: NumRange = [1, 40, '1~40 사이의 정수를 넣으십시오.'];
/** 619차: 절삭 조건의 한계 칸(칸의 가장 큰 값마다) */
const LIMIT_RANGE = (max: number): NumRange => [0, max, max > 1000 ? '0~10,000 사이의 수를 넣으십시오.' : max > 100 ? NUM_DIA : max > 1 ? '0~100 사이의 수를 넣으십시오.' : '0~1 사이의 수를 넣으십시오.'];
/** 613차: 고정구의 자리와 크기(정보 탭의 좌표 칸과 같은 범위) */
const COORD_RANGE: NumRange = [-1e5, 1e5, '-100,000~100,000 사이의 수를 넣으십시오.'];
/**
 * 322차(WCAG 3.3.5 문맥 도움): 공구 표 모서리 R(불 노즈)·끝 각(드릴·V 날) 칸은 받는 범위가 화면 어디에도 없었고, 넘는 값은 오류 없이 끝 값으로 깎았다
 * (src/sim/tool.ts simTool — 모서리 R은 공구 반지름까지, 끝 각은 1~179; 다시 그린 칸이 끝 값으로 바뀜). 모서리 R은 보이는 열 머리에 단위도 없었다 —
 * 그 칸 자신의 title(화면 읽기 설명·마우스 풍선 글 — 142차 꼴)과 표 밑 손가락 기기 안내 줄(127차 꼴)에 단위·범위를 둔다
 */
const CORNER_TIP = '모서리 반지름입니다. 지름과 같은 단위로, 공구 반지름까지 씁니다.';
const ANGLE_TIP = '끝 꼭지각(도)입니다. 1~179 사이로, 드릴은 보통 118입니다.';
/** 650차: 끝이 잘린 원뿔(모따기 공구)의 평평한 끝. 모르면 뾰족한 날이라, 모따기가 끝의 반지름만큼 좁게 보인다 */
const POINT_TIP = '평평한 끝의 지름입니다. 지름과 같은 단위로, 빈칸이나 0이면 뾰족한 날입니다.';
const NUM_POINT = '0부터 공구의 지름까지의 수를 넣으십시오.';

/**
 * 306차(WCAG 1.3.1): el의 이름을 보이는 글 칸 by로 잇는다(by에 id가 없으면 붙임) — 깎기 탭 이름-값 줄의 값 칸·칸 묶음·공구 표.
 * 정보 탭 panel-info.ts nameBy와 같은 꼴(그 함수를 가져오면 정보 탭 조각을 끌어와 여기 둔다 — readNum과 같은 까닭)
 */
let byN = 0;
function nameBy(el: Element, by: Element): void {
  if (!by.id) by.id = `sim-by-${++byN}`;
  el.setAttribute('aria-labelledby', by.id);
}

/** 깎기 탭의 묶음과, 이름이 그 제목인 칸 묶음 */
const group = (title: string, ...children: (Node | null)[]): HTMLElement => h('section', { class: 'prop-group', 'data-group': title }, h('h3', {}, title), ...children);
const fields = (title: string, ...children: (Node | null)[]): HTMLElement => {
  const sec = group(title, ...children);
  sec.setAttribute('role', 'group');
  nameBy(sec, sec.firstElementChild!);
  return sec;
};

/**
 * 255차: 소재 상자 한 축을 깎기 격자에 쓸 수 있는지 — 최대가 최소보다 크고 두 끝과 그 차가 float32(높이 격자·메시 꼭짓점)에 든다.
 * 전에는 크기만 견줘, 받는 수 둘(최소 -1e308·최대 1e308)의 차가 무한대면 격자 칸 수가 NaN이라 배열을 만들다 RangeError(「메모리가 모자랍니다」로 알림),
 * float32 밖(Z 1e39)이면 높이가 무한대였다 — 이제 이미 있는 소재 상자 오류 글과 그 축 칸 틀림(begin·axisRow가 함께)
 */
const axisOk = (b: SimBox, a: number): boolean => b.max[a]! > b.min[a]! && [b.min[a]!, b.max[a]!, b.max[a]! - b.min[a]!].every((v) => Math.abs(Math.fround(v)) < Infinity);
/** 229차: 오류 글을 단 칸 → 그 원문(196차 keepTyped가 다시 그린 칸에 옮긴다) */
const longSide = ({ min, max }: SimBox): number => Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
const errOf = new WeakMap<HTMLInputElement, string>();
let errN = 0;
/** 503차: 풀이 줄(num-err)이 지금 보이는 원문 */
const errMsg = new WeakMap<Element, string>();

/**
 * 307차(WCAG 3.3.7 — 받지 않은 글, 정보 탭 panel-info.ts와 같은 꼴): 숫자 칸 → 칸 열쇠(renderTab이 tabEls에서 — 번역층이 옮기기 전 원문), 열쇠 → [받지 않은 친 글, 받는 꼴 글].
 * 위 값 읽기가 적고(받는 값·읽지 못한 글이면 지움) renderTab이 다시 그린 같은 열쇠 칸에 오류 글과 함께 되놓는다(걸지 않음) — 전에는 다른 칸을 바꿔 다시 계산하거나
 * 탭을 바꿨다 오거나 언어를 바꿔 다시 그리면 앞 값으로 돌아가고 오류 글도 사라졌다(196차 keepTyped는 초점 칸의 앱 쪽 다시 그림만).
 * 소재 범위와 함께 비운다(새 문서·좌표 꼴이 바뀐 다시 읽기 — docChanged), 「자동으로」·「기억 지우기」는 그 묶음 칸만, 새 SimView(앱)도 빈 채로
 */
const numName = new WeakMap<Element, string>();
const typed = new Map<string, [string, string]>();
/** 307차: 묶음 sec 안 숫자 칸의 받지 않은 글을 잊는다 */
function forgetTyped(sec: Element): void {
  for (const el of sec.querySelectorAll('input')) typed.delete(numName.get(el) ?? '');
}

/**
 * 229차: 칸의 오류 글 줄(정보 탭 fieldError와 같은 꼴) — msg면 aria-invalid와 함께 보이는 풀이 줄(원문 — 화면 번역층이 옮긴다)을 소재 범위는 그 줄 바로 밑,
 * 공구 표는 그 칸 안에 두고 aria-describedby로 잇는다(최소·최대 짝은 한 줄). 받는 값이면 거두고, 줄·칸의 칸이 모두 받는 값이면 글 줄도 거둔다. 알림 역할은 두지 않는다
 * (원문을 넣은 뒤 번역층이 옮기면 한국어가 먼저 읽히고, 앱 쪽 다시 그리기마다 거듭 읽힌다 — 221차)
 */
function fieldError(el: HTMLInputElement, msg: string | null): void {
  const cell = el.closest('td');
  const row = cell ?? el.closest('.prop-row')!;
  const at = cell ? cell.lastElementChild : row.nextElementSibling;
  let p = at?.classList.contains('num-err') ? at : null;
  if (msg) {
    errOf.set(el, msg);
    el.setAttribute('aria-invalid', 'true');
    if (!p) {
      p = h('p', { class: 'hint num-err', id: `sim-err-${++errN}` }, msg);
      if (cell) cell.append(p);
      else row.after(p);
    }
    // 503차: 한 칸에 글이 둘(받는 꼴·범위)이 되어 남은 풀이 줄의 글도 바꾼다(정보 탭 502차 꼴 — 번역층은 원문으로 다시 옮김)
    else if (errMsg.get(p) !== msg) p.textContent = msg;
    errMsg.set(p, msg);
    el.setAttribute('aria-describedby', p.id);
    return;
  }
  errOf.delete(el);
  el.removeAttribute('aria-invalid');
  el.removeAttribute('aria-describedby');
  if (p && !row.querySelector('[aria-invalid]')) p.remove();
}

/** 판재 공구 이름: 구멍은 지름, 경로와 지름 없이 공구 번호로 뚫는 구멍(555차)은 공구 번호(MPR TNO), 그 밖 경로는 공구 폭 */
export function panelToolLabel(t: PanelSimTool | undefined): string {
  if (!t) return '—';
  const d = t.diameter !== undefined ? fmtNum(t.diameter) : '';
  if (t.tno !== undefined) return d ? `T${t.tno} Ø${d}` : `T${t.tno}`;
  if (t.type === 'drill') return `구멍 Ø${d}`;
  return d ? `경로 Ø${d}` : '경로(지름 모름)';
}

/** 시뮬레이션하지 않은 가공 → 까닭별 수 */
function skipCounts(list: readonly PanelSimSkip[]): Partial<Record<PanelSkipCode, number>> {
  const out: Partial<Record<PanelSkipCode, number>> = {};
  for (const s of list) out[s.code] = (out[s.code] ?? 0) + 1;
  return out;
}

/** 묶음들(그물·선분·점)의 배열 바이트 합(GPU에 올리는 양 어림 — 함께 쓰는 색인도 묶음마다 센다) */
export function sumBytes(items: readonly object[]): number {
  let n = 0;
  for (const it of items) for (const v of Object.values(it)) if (ArrayBuffer.isView(v)) n += v.byteLength;
  return n;
}

/**
 * 바뀐 소재 그물을 하나씩 바꾸기(setMesh)보다 장면 전체를 다시 올리기(setScene)가 싼지. 같은 바이트를 올릴 때 기존 버퍼를 채우는 setMesh가
 * 새 버퍼를 만드는 setScene보다 느렸다(헤드리스 Chrome Metal, 944² 격자 조각 225개 모두: setMesh 12~16 ms, setScene 8~9 ms) — 바뀐 양이
 * 장면 전체의 반을 넘으면 장면 전체로
 */
export function fullSceneCheaper(changed: number, rest: number, sim: number): boolean {
  return changed * 2 > rest + sim;
}

/** 두 격자가 같은지(조각 나누기·그물 원점이 같다) */
function sameGrid(a: GridSpec, b: GridSpec): boolean {
  return a.x0 === b.x0 && a.y0 === b.y0 && a.nx === b.nx && a.ny === b.ny && a.dx === b.dx && a.dy === b.dy && a.top === b.top && a.bottom === b.bottom;
}

export function isPhone(): boolean {
  try {
    return window.matchMedia('(max-width: 759.98px), (pointer: coarse) and (max-height: 499.98px)').matches;
  } catch {
    return window.innerWidth < 760;
  }
}

/** 645차: 상자를 by만큼 옮긴 것 */
const shiftBox = (b: { min: readonly number[]; max: readonly number[] }, by: readonly number[]): SimBox => ({ min: b.min.map((v, k) => v + by[k]!) as SimBox['min'], max: b.max.map((v, k) => v + by[k]!) as SimBox['max'] });
/** 프로그램이 적은 소재의 이름. 646차: G-code에는 소재가 없고, 가공 짓기(craft-ui.ts)가 문서를 열며 함께 준 것이다 */
const blankFrom = (d: NcDoc): string => (d.nc!.kind === 'heidenhain' ? '프로그램의 공작물(BLK FORM)' : '가공 짓기에 넣은 소재');
/** 645차: 자리마다의 소재와 고정구를 기억하는 열쇠(처음 자리는 자리가 하나인 프로그램과 같다)와, 자리들이 한 소재에 있을 때의 것 */
const bayKey = (l: Seats, k: number): string => (k ? `seat ${l.list[k]!.n}` : 'up');
const SLAB = 'slab';
/** 위에서 본 선분 a b가 상자를 r만큼 넓힌 네모를 지나는가 */
function passes(a: ArrayLike<number>, b: ArrayLike<number>, r: number, { min, max }: SimBox): boolean {
  let [f, g] = [0, 1];
  for (const k of [0, 1]) {
    const d = b[k]! - a[k]!;
    const [lo, hi] = [min[k]! - r - a[k]!, max[k]! + r - a[k]!];
    if (Math.abs(d) < 1e-12) {
      if (lo > 0 || hi < 0) return false;
      continue;
    }
    [f, g] = [Math.max(f, Math.min(lo / d, hi / d)), Math.min(g, Math.max(lo / d, hi / d))];
  }
  return f <= g;
}

/**
 * 문서 장면 + 소재 그물(공구 경로를 빼면 선분·점 묶음 없이 — 판재면 가공 그물(구멍 기둥·홈·포켓 상자 mpr-op-*)도 뺀다).
 * 소재가 있으면 공작물 상자 그물(nc-stock)·판 그물(mpr-board)은 뺀다
 */
export function composeSimScene(base: Scene3d, sim: Mesh3d[], paths: boolean, box: SimBox | null): Scene3d {
  const meshes = [...base.meshes.filter((m) => m.id !== 'nc-stock' && m.id !== 'mpr-board' && (paths || !m.id.startsWith('mpr-op-'))), ...sim];
  let bounds = base.bounds;
  if (box) {
    const b = bounds ?? { min: [...box.min] as [number, number, number], max: [...box.max] as [number, number, number] };
    bounds = { min: [Math.min(b.min[0], box.min[0]), Math.min(b.min[1], box.min[1]), Math.min(b.min[2], box.min[2])], max: [Math.max(b.max[0], box.max[0]), Math.max(b.max[1], box.max[1]), Math.max(b.max[2], box.max[2])] };
  }
  return { ...base, meshes, lines: paths ? base.lines : [], points: paths ? (base.points ?? []) : [], ...(bounds ? { bounds } : {}) };
}

/**
 * 135차: 깎기 탭 상태 글 칸의 알림 꼴 — 계산하지 못했으면(켜져 있고 오류: 소재 상자가 올바르지 않음·워커 실패) role=alert, 아니면 aria-live=polite.
 * 오류는 탭을 통째로 다시 그린 새 칸(redrawTab)의 처음 글로만 나오는데, polite 영역은 이미 있던 영역의 글이 바뀌어야 화면 읽기 프로그램이 읽어
 * (117차 측정 띠 위 알림과 같은 까닭) 친 값이 막힌 것을 듣지 못했다. alert는 새로 붙어도 읽는다(알림 상자의 오류 — dom.ts toast와 같다). 진행·끝·꺼짐 글은 polite 그대로.
 * 221차: 앱이 같은 탭을 다시 그린 같은 오류 글은 polite(fillTab — 새로 붙은 alert로 거듭 읽히지 않게)
 * 231차(WCAG 4.1.3): 오류가 아닌 글은 aria-live=off(패널 재생 상태 칸 꼴). polite였을 때 진행 글은 워커 결과마다(계산하는 중… N%)·재생 따라가기 목표마다(follow — 이동 N / M까지
 * 깎았습니다) 바뀌어 재생 위치만큼 잦게 읽혔고, 끝 글은 깎기 계산 알림 영역(.sim-live — 197차 새 계산의 시작·끝 한 번)과 같은 글이라 두 칸이 함께 읽혔다.
 * 시작·끝은 그 영역이 알리고, 꺼짐 글은 사용자가 누른 상자의 상태, 같은 오류를 다시 그린 칸(221차)은 새로 붙은 칸이라 읽히지 않던 것 그대로
 */
function statusLive(el: HTMLElement, alert: boolean): void {
  if (alert) {
    el.setAttribute('role', 'alert');
    el.removeAttribute('aria-live');
  } else {
    el.removeAttribute('role');
    el.setAttribute('aria-live', 'off');
  }
}

/**
 * 197차: 깎기 계산 알림 영역의 모습 — 늘 화면에서만 1화소로 잘라 감추고 숨김 속성은 두지 않는다(keysnap.ts .key-live·measure-lock.ts FLASH_EMPTY와 같은 값, 보이는 쪽은 진행 칩).
 * 알림 영역은 글을 바꾸기 전에 접근성 트리에 있어야 화면 읽기 프로그램이 바뀐 글을 읽는다(117·156차)
 */
const LIVE_HIDDEN = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';

/** 121차: 깎기 탭에서 초점을 받는 칸 */
type TabControl = HTMLButtonElement | HTMLInputElement | HTMLSelectElement;
const TAB_CONTROLS = 'button, input, select';

/**
 * 121차: 다 그린 깎기 탭의 칸마다 열쇠(태그 · 이름 — aria-label, 없으면 감싼 label이나 버튼의 글). 그린 바로 뒤라 화면 번역층(MutationObserver)이 옮기기 전
 * 한국어 원문이어서 언어와 상관없이 다시 그린 탭의 같은 칸과 맞는다(이름 공구 칸은 앱이 지금 언어로 옮겨 넣은 이름 — 123차, 같은 언어로 다시 그리면 같은 글). 같은 열쇠가 둘이면 앞의 것
 */
function tabControls(body: ParentNode): Map<string, TabControl> {
  const m = new Map<string, TabControl>();
  for (const el of body.querySelectorAll<TabControl>(TAB_CONTROLS)) {
    const k = `${el.tagName}|${el.getAttribute('aria-label') ?? el.closest('label')?.textContent ?? el.textContent}`;
    if (!m.has(k)) m.set(k, el);
  }
  return m;
}

/**
 * 121차: 패널 깎기 탭을 다시 그린다(host.refreshPanel — panel.ts render가 탭 내용을 통째로 새로 만든다). 초점이 있던 칸이 떼어지면 HTML focus fixup이
 * 초점을 문서로 옮겨 제자리를 잃었다(키보드로 바꾼 상자·고르기·숫자 칸·버튼마다, 계산이 끝나 급속 목록이 바뀌거나 계산 오류일 때도) —
 * 다시 그린 탭의 같은 열쇠 칸으로 옮기고, 그 칸이 막혔으면(누른 자동으로·기억 지우기) 같은 묶음에서 그 앞의 막히지 않은 칸으로.
 * 초점이 탭 밖이거나 칸이 그대로 있으면(다른 탭을 보는 중) 아무것도 하지 않는다. 시험의 가짜 this(tabEls 없음)는 다시 그리기만.
 * 196차: keep(사용자 change가 아닌 앱 쪽 까닭 — 계산 결과의 급속 목록·계산 오류)이면 같은 칸으로 간 때 친 글도 되살린다(keepTyped — 읽지 못한 글 badInput은 빼고)
 * 576차: 숫자 칸에서 나가는 중(leave — SimView.leaving)이면 초점이 옮겨 간 뒤로 미룬다(later = 미룬 것의 keep). 전에는 값을 치고 Tab·다른 칸 누름으로 나가면
 * 브라우저가 change를 낸 자리에서 탭을 새로 그려, 옮겨 가려던 칸이 떼어지고 초점이 문서로 빠졌다(칸마다 다시 눌러야 했다)
 */
function redrawTab(host: Pick<SimHost, 'refreshPanel'>, sim: { tabEls?: Map<string, TabControl>; leave?: boolean; later?: boolean; settle?: () => void }, keep = false): void {
  if (sim.leave) {
    sim.later = keep && sim.later !== false;
    sim.settle!();
    return;
  }
  const had = document.activeElement;
  let key: string | undefined;
  if (sim.tabEls) for (const [k, el] of sim.tabEls) if (el === had) key = k;
  host.refreshPanel();
  if (key === undefined || had?.isConnected) return;
  const same = sim.tabEls?.get(key);
  let to = same;
  if (to?.disabled) {
    const all = [...(to.closest('section')?.querySelectorAll<TabControl>(TAB_CONTROLS) ?? [])];
    to = all.slice(0, all.indexOf(to)).reverse().find((el) => !el.disabled);
  }
  to?.focus({ preventScroll: true });
  if (keep && to === same && had instanceof HTMLInputElement && to instanceof HTMLInputElement && !had.validity.badInput && had.value !== to.value) keepTyped(had, to);
}

/**
 * 196차: 앱 쪽 까닭으로 다시 그린 깎기 탭에서 초점이 있던 숫자 칸에 쳐 넣고 아직 바꾸지(change) 않은 글(169차 받지 않은 값이면 aria-invalid도)과
 * 커서·고른 범위(number 칸은 브라우저가 내주지 않아 건너뜀)를 새로 그린 같은 칸에 옮긴다 — 121차는 초점만 옮겨 글이 새 칸의 값으로 돌아갔다(사용자가 친 글을 앱이 지움).
 * 모델에는 넣지 않는다. 스크립트가 넣은 글은 사용자 편집이 아니어서 브라우저가 Enter·blur에 change를 내지 않으므로(사용자가 더 고치지 않으면)
 * 사용자가 끝낼 때(Enter·blur) 다음 차례에 그 칸에 change가 없었고 글이 그린 값과 다르면 한 번 낸다 — 전처럼 건다(브라우저 change가 먼저 오면 그것만)
 */
function keepTyped(had: HTMLInputElement, to: HTMLInputElement): void {
  const shown = to.value;
  to.value = had.value;
  // 229차: 받지 않은 값 표시와 그 오류 글 줄도(새 칸 자리에 — 소재 짝 오류 표시는 fillTab이 새 칸에 다시 둔다)
  const bad = errOf.get(had);
  if (bad) fieldError(to, bad);
  const s = had.selectionStart;
  if (s !== null) to.setSelectionRange(s, had.selectionEnd, had.selectionDirection ?? undefined);
  let fired = false;
  to.addEventListener('change', () => {
    fired = true;
  });
  const end = (e: Event): void => {
    // 249차: 입력기 조합을 끝내는 Enter(composing)는 조합 몫 — 그 Enter에 값을 걸지 않는다(브라우저도 조합 Enter에는 change를 내지 않는다)
    if (e instanceof KeyboardEvent && (e.key !== 'Enter' || composing(e))) return;
    window.setTimeout(() => {
      if (!fired && to.isConnected && to.value !== shown) to.dispatchEvent(new Event('change', { bubbles: true }));
    });
  };
  to.addEventListener('keydown', end);
  to.addEventListener('blur', end);
}

/** 급속 · 몸통이 소재에 닿은 것으로 보지 않는 깊이 */
const rapidTolFor = (units: string | undefined): number => (units === 'inch' ? 0.0005 : 0.01);

/** 581차: 깎지 않은 절삭 이동 알림(깎기 탭과 켤 때) */
const skipText = (s: SimSkip): string => `공구가 기울었거나 방향·자리를 모르는 절삭 이동 ${fmtInt(s.count)}개는 깎지 않았습니다.`;

const simWorker = (): Worker => new Worker(new URL('../worker/sim.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-sim' });
/** 이송과 칸의 경계 · 가공이 바뀔 자리는 이 셈에만 쓰는 새 배열이라 옮긴다(이동 배열은 문서가 계속 써서 복제) */
const transferOf = ({ load }: SimInitRequest | SimWholeRequest): Transferable[] => (load ? [load.speed.buffer, load.marks.buffer, load.stages!.buffer, load.spindle!.buffer] : []);

/** 614차: 프로그램을 끝까지 깎아 안 것: 깎는 양과, 급속 · 자루 · 홀더가 소재에 닿은 이동 모두 */
interface CutFacts {
  load: SimLoad;
  events: { move: ArrayLike<number>; depth: ArrayLike<number>; loose?: ArrayLike<number> };
  hits: SimHits | null;
}
const eventsOf = (u: SimUpdate): CutFacts['events'] => {
  const more = u.moreEvents;
  return { move: [...u.events.map((e) => e.move), ...(more?.move ?? [])], depth: [...u.events.map((e) => e.depth), ...(more?.depth ?? [])], ...(u.loose ? { loose: u.loose } : {}) };
};

/** 워커 하나로 한 번 셈한다. take = 답에서 결과나 온 만큼(0 … 1)을 꺼낸다(다른 답이면 null). 그만두면 null */
function once<T>(req: SimRequest, take: (m: SimResponse) => { got: T } | number | null, say: (percent: number) => void, signal: AbortSignal, transfer: Transferable[]): Promise<T | null> {
  return new Promise((done, fail) => {
    const w = simWorker();
    let over = false;
    const end = (run: () => void): void => {
      if (over) return;
      over = true;
      w.terminate();
      signal.removeEventListener('abort', stop);
      run();
    };
    const stop = (): void => end(() => done(null));
    signal.addEventListener('abort', stop);
    w.onmessage = ({ data: m }: MessageEvent<SimResponse>) => {
      if (m.type === 'error') return end(() => fail(new Error(m.message)));
      const r = take(m);
      if (r === null) return;
      if (typeof r !== 'number') return end(() => done(r.got));
      if (!over) say(Math.min(99, Math.floor(r * 100)));
    };
    w.onerror = w.onmessageerror = (ev: Event) => {
      ev.preventDefault();
      end(() => fail(new Error(workerFault(ev, '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)'))));
    };
    w.postMessage(req, transfer);
  });
}
/** 607차: 끝까지 한 번 깎아 양만 잰다. 그만두면 null */
function measure(req: SimInitRequest | SimWholeRequest, say: (percent: number) => void, signal: AbortSignal): Promise<CutFacts | null> {
  /** 닿은 이동은 바뀔 때만 온다 */
  let hits: SimHits | null = null;
  const take = (m: SimResponse): { got: CutFacts } | number | null => {
    if (m.type !== 'whole' && m.type !== 'update') return null;
    if (m.type === 'update') hits = m.hits ?? hits;
    const got = m.type === 'update' ? m.load && { load: m.load, events: eventsOf(m), hits } : m.result?.load && { load: m.result.load, events: m.result.events, hits: m.result.hits };
    return got ? { got } : m.type === 'whole' ? m.at : m.at.move / Math.max(1, req.moves.count);
  };
  return once(req, take, say, signal, transferOf(req));
}
/** 632차: 길의 토막마다 무는 양 */
const measureBite = (req: SimBiteRequest, say: (percent: number) => void, signal: AbortSignal): Promise<Bites | null> => once(req, (m) => (m.type !== 'bite' ? null : m.result ? { got: m.result } : m.at), say, signal, []);
/** 632차: 길에 칠하는 색(feeds-ui.ts)에서 허공 */
export const AIR_RGBA: Mesh3d['color'] = [0.6, 0.6, 0.65, 1];
/** 길에 칠한 색의 눈금: 0에서 가장 큰 부피율까지와 허공 */
function rampKey(top: string, says = '길의 색은 부피율입니다.', none = '허공'): HTMLElement {
  const css = (c: readonly number[]): string => `rgb(${c.slice(0, 3).map((v) => Math.round(v * 255)).join(' ')})`;
  const bar = (width: string, fill: string): HTMLElement => h('span', { 'aria-hidden': 'true', style: `flex:0 1 ${width};height:10px;border:1px solid var(--border);background:${fill};forced-color-adjust:none;-webkit-print-color-adjust:exact;print-color-adjust:exact` });
  return h('p', { class: 'hint', style: 'display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px' }, h('span', {}, says), ' ', h('span', { translate: 'no' }, '0'), bar('90px', `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((t) => css(rampColor(t))).join(', ')})`), h('span', { translate: 'no' }, top), bar('14px', css(AIR_RGBA)), h('span', {}, none));
}
/** 칠한 색의 뜻 */
const keyOf = ({ top, force, finish }: Ribbon): HTMLElement => (finish ? rampKey(top, '길의 색은 이론 거칠기입니다.', '셈하지 않음') : force ? rampKey(top, '길의 색은 깎는 데 드는 동력입니다.') : rampKey(top));
/** 길에 색을 칠한 띠와 가장 짙은 색의 값. force = 동력, finish = 이론 거칠기, 둘 다 아니면 부피율 */
interface Ribbon {
  mesh: Mesh3d;
  top: string;
  force?: boolean;
  finish?: boolean;
}
/** 632차: 이송을 고쳐 쓰는 상자(feeds-ui.ts)가 받는 것 */
export interface BiteFacts {
  bites: Bites;
  /** 소재의 크기를 절삭 범위에서 어림했다 */
  guessed: boolean;
  /** 손대지 않을 공구와 까닭 */
  skip: Map<number, string>;
  /** 반경 보정으로 옮긴 길이면 그 자리에서 공구의 끝 */
  tip(move: number, frac: number): [number, number, number];
  /** 635차: 여러 면에서 깎으면 면의 수, 어느 면에도 넣지 못한 절삭 이동의 수, 다른 면이 걷어 낸 살을 빼지 못한 면의 수, 그 이동에서 공구가 선 쪽 */
  sides: { faces: number; loose: number; alone: number; up(move: number): readonly number[] } | null;
}

/** 635차: 길의 토막마다 처음과 끝, 살을 걷어 내지 않는 허공인가, 띠를 세우는 쪽(폭은 길과 이것에 모두 직교한다) */
interface PowerStrip {
  count: number;
  at(p: number): [readonly number[], readonly number[]];
  air(p: number): boolean;
  ups(p: number): readonly (readonly number[])[];
  /** 띠를 그 쪽으로 폭의 반의 몇 배 띄우나(밀링: 깎인 바닥 위에 놓인다. 합친 모양의 옆면은 칸이 굵어 더 띄운다) */
  lift: number;
  cell: number;
}
const MILL_UP = [[0, 0, 1]];
/** 상자를 그 틀에서 본 것(비스듬한 틀이면 담는 상자) */
function boxIn(m: ArrayLike<number>, b: SimBox): SimBox {
  const out: SimBox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const p = [0, 0, 0];
  for (let k = 0; k < 8; k++) {
    applyAffine(m as Float64Array, [k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]], p);
    for (const a of [0, 1, 2]) [out.min[a], out.max[a]] = [Math.min(out.min[a]!, p[a]!), Math.max(out.max[a]!, p[a]!)];
  }
  return out;
}
export const stripOf = ({ bites: b, tip, sides }: BiteFacts): PowerStrip => ({ count: b.count, at: (p) => [tip(b.move[p]!, b.from[p]!), tip(b.move[p]!, b.to[p]!)], air: (p) => b.state[p] === BITE_AIR, ups: sides ? (p) => [sides.up(b.move[p]!)] : () => MILL_UP, lift: sides ? 3 : 1, cell: b.cell });
/** 635차: 프로그램을 끝까지 깎아 보아 닿은(닿을 수 있는 · 가까운) 줄과 걷어 낸 부피(tour-ui.ts) */
export interface Meets {
  rows: { move: number; line: number; what: string }[];
  volume: number;
  /** 놓은 고정구의 조각 수 */
  fixtures: number;
  /** 소재의 크기를 어림했다 */
  guessed: boolean;
  /** 여러 면 가운데 하나만 봤다 */
  partial: boolean;
}
/** 634차: 깎는 힘과 동력의 상자(power-ui.ts)가 받는 것 */
export interface PowerFacts {
  lathe: boolean;
  /** 소재의 크기를 어림했다 */
  guessed: boolean;
  tools: { number: number; dia: number; teeth: number; drill: number; wide(high: number): number }[];
  /** 밀링이면 잰 무는 양 */
  bites: BiteFacts | null;
  /** 635차: 3D의 길에 색을 칠할 토막들 */
  strip: PowerStrip;
  /** 토막마다 잰 것. thin = 칩의 두께까지 보아야 하나(지수를 넣었음) */
  cuts(thin: boolean, toolOf: (n: number) => PowerTool): PowerCuts;
}

export class SimView {
  on = false;
  private prefs: Prefs = readPrefs();
  private userTools: SimToolTable = readJson<SimToolTable>(TOOLS_KEY, {});
  // ── 문서마다 ──
  private key: object | null = null;
  private block: SimBlock | null = null;
  /** 3축 확인 결과(문서 자료마다 한 번 — 큰 파일은 글 훑기에 시간이 든다) */
  private readonly blocks = new WeakMap<object, SimBlock | null>();
  /** 581차: 깎지 않는 절삭 이동(없으면 null)과, 그 이동을 건너뛰게 한 표시 */
  private skip: SimSkip | null = null;
  private flags: Uint16Array | null = null;
  /** 621차: 반경 보정으로 옮긴 길(보정을 켠 데가 없으면 null)과, 그 길로 바꾼 해석 결과(소재와 계산량을 어림할 때) */
  private comp: Comp | null = null;
  private wide: NonNullable<NcDoc['nc']> | null = null;
  /** 582차: 절삭이 있는 면들(어느 면에도 넣지 못한 절삭 이동 수), 고른 면, 사용자가 고른 이름(null = 처음 고르는 면), 화면 → 면 변환 */
  private faces: { rows: FaceRow[]; loose: number; many: boolean } | null = null;
  private face: FaceRow | null = null;
  want: string | null = null;
  /** 610차: 합칠 수 있는 면들(없으면 null)과 그 소재, 지금 합친 모양을 보나 — 고른 면(face)은 그대로 두어 작업 시트와 견주기가 쓴다 */
  private plan: (WholePlan & { stock: SimBox | null; doubt: number }) | null = null;
  private merged = false;
  /** 합친 그물(셈하는 중이면 null), 그 셈, 어디까지 왔는지(0 … 1)와 걸린 시간 */
  private parts: Mesh3d[] | null = null;
  private joined: WholeResult | null = null;
  private joining: Pick<SimWholeUpdate, 'at' | 'ms'> = { at: 0, ms: 0 };
  private back: Float64Array | null = null;
  private rows: SimToolRow[] = [];
  private auto: SimBox | null = null;
  /** 직접 넣은 소재 상자(582차: 면마다 — 좌표가 다르다) */
  private readonly stocks = new Map<string, SimBox>();
  private area = 0;
  /** 645차: 여러 자리에 놓고 깎는 파일이면 그 자리들과, 절삭 범위에서 어림한 자리마다의 소재(화면 좌표). 소재 상자와 고정구를 고칠 자리 */
  private lay: Seats | null = null;
  private guess: (SimBox | null)[] = [];
  private bay = 0;
  /** 645차: 자리들이 한 소재에 있는가(판 하나). 고르지 않았으면(null) 어림한 소재끼리 겹칠 때만 */
  private slab: boolean | null = null;
  /** 판재 파일: 재료와 지금 공구로 만든 이동(공구·소재를 바꾸면 다시 만든다) */
  private panel: PanelSimSource | null = null;
  private panelMoves: PanelSimMoves | null = null;
  /** 판재 가공 하나씩 따라가기: 깎은 가공 수(null = 끝까지 — 기본)와 가공 차례(판재 이동마다 다시) */
  private step: number | null = null;
  private steps: { of: PanelSimMoves; list: PanelOpStep[] } | null = null;
  private stepTab: StepEls | null = null;
  private stepStrip: StepEls | null = null;
  /** 121차: 지금 깎기 탭의 칸(열쇠 → 칸 — renderTab이 다 그린 뒤 정하고 redrawTab이 다시 그린 뒤 초점을 옮길 때 쓴다) */
  tabEls = new Map<string, TabControl>();
  /** 576차: 깎기 탭 숫자 칸에서 Tab·누름으로 나가는 중(redrawTab이 기다린다)과 기다리는 다시 그리기 */
  leave = false;
  later: boolean | undefined;
  /** 누르고 있는 중(주 단추·손가락·펜) */
  private press = false;
  // ── 계산 ──
  private worker: Worker | null = null;
  private gen = 0;
  private spec: GridSpec | null = null;
  /** 547차: 그 격자를 고를 때 바란 긴 변 칸 수(해상도·자동) — 마디 한도로 칸을 키웠으면 깎기 탭이 까닭을 적는다 */
  private specCells = 0;
  private origin: [number, number, number] = [0, 0, 0];
  private tiles: (Mesh3d | null)[] = [];
  private tilesX = 0;
  private walls: Mesh3d | null = null;
  private bottom: Mesh3d | null = null;
  private sent: SimPosition | null = null;
  private last: SimUpdate | null = null;
  /** 576차: 자루·홀더가 닿은 줄(워커가 바뀔 때만 보낸다)과 그 자리 표시 그물 */
  private hits: BodyHitRow[] = [];
  /** 581차: 깎지 않은 이동 뒤에 닿은 줄(확실하지 않다). 611차: 다른 면도 함께 보면 어디를 깎는지 모르는 이동 뒤의 것만 */
  private unsure: BodyHitRow[] = [];
  private pins: Mesh3d | null = null;
  /** 611차: 합친 모양에서 닿은 곳(면마다 하나 — 뿔이 그 면의 공구 쪽을 가리킨다) */
  private marks: Mesh3d[] = [];
  /** 605차: 한꺼번에 깎는 양(끝까지 한 번 깎으면 온다), 누른 곳의 표시, 그래프의 재생 자리 옮기기 */
  private load: SimLoad | null = null;
  private spot: Mesh3d | null = null;
  private playHead: ((sec: number | null) => void) | null = null;
  /** 607차: 마지막으로 잰 깎는 양과, 무엇을 잰 것인지(이동과 소재 · 공구 · 면 · 격자의 글) — 같은 것을 작업 시트가 물으면 다시 깎지 않는다 */
  private known: ({ of: object; sig: string } & CutFacts) | null = null;
  /** 워커가 마지막으로 보낸 닿은 이동 */
  private raw: SimHits | null = null;
  /** 614차: 닿은 줄을 저장하려고 끝까지 보는 중 */
  private saving: AbortController | null = null;
  private sig = '';
  private error: string | null = null;
  /** 221차: 이 차례에 새로 난 오류(showError가 세우고 마이크로태스크에서 거둔다 — fillTab이 같은 글이어도 alert로 그린다) */
  private errorNew = false;
  private readonly indexCache = new Map<string, Uint32Array>();
  // ── 장면 올리기 ──
  private composed: Scene3d | null = null;
  private composedFor: object | null = null;
  private dirtyScene = false;
  private shown = false;
  private refreshTimer = 0;
  /** 271차: 숨은 탭에서 미룬 장면 올리기 기다림을 보일 때 다시 본다(scheduleRefresh — 같은 함수라 문서 듣기가 겹치지 않는다) */
  private readonly resume = (): void => this.scheduleRefresh(true);
  /** 254차: 장면 올리기가 멈춰 계산 오류로 끝낸 뒤 문서 장면을 되살리는 올리기가 기다리는 중(그것도 멈추면 다시 되살리지 않는다 — scheduleRefresh) */
  private reviving = false;
  /** 소재 그물이 든 장면이 뷰어에 올라가 있으면 그 장면 객체(setMesh마다 코어가 새 객체로 바꾼다 — 다르면 누가 장면을 바꾼 것) */
  private live: Scene3d | null = null;
  /** 장면에서 소재 그물 밖(공구 경로·가공 그림 등)의 배열 바이트 */
  private restBytes = 0;
  private uploads = { scenes: 0, meshes: 0 };
  /** 561차: 이 문서(다시 읽은 결과)의 소재가 아직 3D 보기에 올라온 적 없음 — 처음 올라올 때 한 번만 다시 맞춘다(scheduleRefresh) */
  private fresh = true;
  // ── 화면 ──
  private chip: HTMLDivElement | null = null;
  /** 197차: 계산 알림 영역(진행 칩과 뗀 빈 칸 — 계산 시작·끝만) */
  private readonly said: HTMLDivElement;
  /** 197차: 알릴 차례 — 0 없음, 1 새 계산을 시작함(첫 결과에 시작 글), 2 시작을 알림(닿으면 끝 글) */
  private saying: 0 | 1 | 2 = 0;
  private statusEl: HTMLElement | null = null;
  /** 613차: 바이스 · 클램프 · 고정구 파일과, 거기에 닿는 줄. 소재를 깎는 워커와 따로 셈한다 */
  private readonly desk = new FixtureDesk({
    doc: () => this.host.doc,
    on: () => this.on && !this.block,
    seats: (d) => this.seats(d),
    look: () => (this.merged ? this.plan!.rows.map((r) => r.id) : [this.face?.id ?? 0]),
    here: () => (this.lay ? (this.single() ? 'up' : bayKey(this.lay, this.bay)) : this.viewKey()),
    box: (key) => this.seatBox(key),
    guessed: () => this.stockFrom(this.host.doc!, this.merged) === '절삭 범위에서 추정',
    rows: () => this.rows,
    base: (d) => ({ moves: this.allMoves(d.nc!), line: d.nc!.moves.line, faces: this.faces ? d.nc!.faces! : null, tools: this.rows.map((r) => ({ number: r.number, tool: r.tool })), defaultTool: this.toolOf(-1), tol: rapidTolFor(d.nc!.units), ...this.shifted() }),
    worker: simWorker,
    fault: (ev) => workerFault(ev, '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)'),
    changed: (scene, keep, to) => {
      if (scene) {
        this.dirtyScene = true;
        this.scheduleRefresh(true);
      }
      const had = [...this.tabEls.values()].includes(document.activeElement as TabControl);
      redrawTab(this.host, this, keep);
      if (had && to && !document.activeElement?.closest('section')) this.tabEls.get(to)?.focus({ preventScroll: true });
    },
    select: (line, moves) => this.host.selectLine(line, moves, true),
  });
  private eventsKey = '';
  /** 614차: 선반 프로그램이면 높이 지도 대신 회전체로 깎는다 */
  private turning = false;
  private readonly turn = new TurnDesk({
    doc: () => this.host.doc,
    worker: simWorker,
    fault: (ev) => workerFault(ev, '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)'),
    target: (d) => this.targetOf(d),
    fail: (message) => this.fail(message, true),
    changed: (what) => {
      if (what === 'mesh') {
        this.dirtyScene = true;
        const m = this.turn.mesh(this.prefs.color);
        if (!m || !this.patch([m])) this.scheduleRefresh();
      }
      this.updateStatus();
      if (what === 'facts') redrawTab(this.host, this, true);
      else if (what === 'mesh') this.redrawSection();
    },
    select: (line, moves) => this.host.selectLine(line, moves, true),
  });

  /** aside: 화면에 손대지 않고 셈만 한다(615차 — SimView.aside) */
  constructor(
    private readonly host: SimHost,
    aside = false,
  ) {
    // 197차: 첫 계산 글보다 먼저 있게 조각을 처음 쓸 때 3D 보기(앱이 한 번 만들고 지우지 않음)에 빈 채로 붙여 둔다
    host.viewLayer.append((this.said = h('div', { class: 'sim-live', role: 'status', 'aria-live': 'polite', style: LIVE_HIDDEN })));
    if (aside) return;
    typed.clear();
    for (const t of ['keydown', 'pointerdown', 'pointerup', 'pointercancel']) document.addEventListener(t, this.leaving, true);
  }

  /** 576차: 숫자 칸에 초점을 둔 채 Tab을 치거나 그 칸 밖을 눌렀으면 나가는 중 — 초점이 옮겨 간 다음 차례에, 누르고 있으면 뗀(그 버튼·상자의 click까지) 다음 차례에 다시 그린다.
   * 손가락은 뗀 뒤에야 초점이 옮겨지고 change가 오므로 떼어도 나가는 중으로 두고, 다음 누름·키가 새로 정한다 */
  private readonly leaving = (e: Event): void => {
    const key = e.type === 'keydown';
    this.press = e.type === 'pointerdown' && !(e as PointerEvent).button;
    if (key || e.type === 'pointerdown') {
      const el = document.activeElement;
      this.leave = (key ? (e as KeyboardEvent).key === 'Tab' : e.target !== el) && el instanceof HTMLInputElement && el.type === 'number' && [...this.tabEls.values()].includes(el);
    }
    this.settle();
  };
  /** 미룬 다시 그리기를 다음 차례에(누르고 있으면 뗄 때) */
  settle(): void {
    if (this.press || this.later === undefined) return;
    window.setTimeout(() => {
      const keep = this.later;
      if (this.press || keep === undefined) return;
      this.leave = false;
      this.later = undefined;
      redrawTab(this.host, this, keep);
    });
  }

  get paths(): boolean {
    return this.prefs.paths;
  }

  // ───────────────────────── 앱이 부르는 것 ─────────────────────────

  /** 켜고 끄기 */
  setOn(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    const d = this.host.doc;
    if (on && d) this.start(d);
    else {
      this.step = null;
      this.stop();
      this.hush();
      // 559차: 고른 것이 깎인 소재였으면 함께 지운다 — 소재가 사라진 뒤에도 상태 막대·패널 아래 띠에 「깎인 소재 · 좌표」가 남았다
      if (d?.pick?.id.startsWith('sim-')) {
        d.pick = null;
        this.host.selectLine(-1, []);
      }
    }
    this.host.renderToolbar();
    redrawTab(this.host, this);
    this.refreshStrip();
  }

  /**
   * 새 문서·다시 읽은 결과: 문서마다 값을 새로 정하고 켜져 있으면 다시 계산.
   * 265차(WCAG 3.3.7): keepStock = 같은 문서를 좌표 꼴 그대로 다시 읽음(app.ts reparse — 단위·선반·회전축·주 프로그램이 같음) — 직접 넣은 소재 범위가 그대로 맞으니 둔다
   * (전에는 정보 탭 「G-code 형식」·기계·읽기 설정을 바꿀 때마다 자동으로 돌아가 다시 넣어야 했다). 새 문서·좌표 꼴이 바뀐 다시 읽기는 전처럼 자동으로
   */
  docChanged(d: NcDoc | null, keepStock = false): void {
    this.stop(false);
    this.turn.reset(keepStock);
    this.saving?.abort();
    this.hush();
    this.key = null;
    this.fresh = true;
    if (!keepStock) {
      this.stocks.clear();
      this.want = null;
      this.slab = null;
      this.bay = 0;
      this.merged = false;
      typed.clear();
    }
    this.panel = null;
    this.panelMoves = null;
    // 246차: 가공 하나씩 따라가기 차례도 — 전에는 옛 판재 이동(점·공구·꼴 배열)을 쥔 채 남았다(다음 판재 깎기의 opSteps가 바꿀 때까지)
    this.steps = null;
    this.step = null;
    this.known = null;
    // 272차: 조각 삼각형 번호(소재 크기별 — 조각 하나 최대 약 98 KB)도 놓는다 — 전에는 문서마다 그 소재 크기의 배열이 늘었다(다음 장면은 stop이 live를 비워 어차피 통째로 올린다)
    this.indexCache.clear();
    // 550차: 켜진 채 새 문서·다시 읽은 결과도 켜기(setOn)와 같은 start(d) — 시뮬레이션하지 않는 문서(선반·회전축·기울인 평면·깎기 없음·판 윗면 가공 없음)면
    // 「시뮬레이션하지 않음 — 까닭」 알림. 전에는 메뉴 체크만 남고 깎은 모양도 알림도 없었다(까닭은 깎기 탭에만). 문서 값 정하기(prepare)도 start의 try 안(274차 setOn 꼴)
    if (d && this.on) this.start(d);
    this.refreshStrip();
  }

  /** 재생 자리(전체 경로면 프로그램 끝)를 워커에 알린다 */
  follow(d: NcDoc): void {
    this.playHead?.(d.playSec);
    if (this.on && this.turning && this.key === d.nc) {
      this.turn.follow(this.targetOf(d));
      return this.updateStatus();
    }
    if (!this.on || !this.worker || !d.nc || this.key !== d.nc || this.merged) return;
    const t = this.targetOf(d);
    if (this.sent && this.sent.move === t.move && this.sent.frac === t.frac) return;
    this.sent = t;
    this.post({ type: 'target', gen: this.gen, target: t });
    this.updateStatus();
  }

  /** 뷰어에 올릴 장면(꺼져 있거나 아직이면 문서 장면 그대로). 앱은 이것을 setScene으로 올린다 */
  sceneFor(d: NcDoc): Scene3d {
    const key = d.nc ?? d.mpr;
    if (!this.on || !key || this.key !== key || !this.ready()) {
      this.shown = false;
      this.live = null;
      return d.scene;
    }
    if (!this.composed || this.dirtyScene || this.composedFor !== d.scene) {
      const lathe = this.turning && this.turn.mesh(this.prefs.color);
      const meshes = this.turning ? [...(lathe ? [lathe] : []), ...(this.ribbon ? [this.ribbon.mesh] : [])] : [...(this.parts ? [...this.parts, ...this.marks] : [...(this.tiles as Mesh3d[]), this.walls!, this.bottom!, ...(this.pins ? [this.pins] : [])]), ...(this.spot ? [this.spot] : []), ...(this.ribbon ? [this.ribbon.mesh] : []), ...this.desk.meshes(longSide(this.viewBox()!) / 60)];
      // 637차: 거칠기의 색 위에 공구마다의 색으로 그린 길이 섞이면 붉은 공구의 길이 거친 데로 읽힌다
      const paths = this.prefs.paths && !this.ribbon?.finish;
      this.composed = composeSimScene(d.scene, meshes, paths, this.sceneBox());
      const far = this.turning ? null : this.desk.bounds();
      if (far) this.composed = composeSimScene(this.composed, [], paths, far);
      this.composedFor = d.scene;
      this.dirtyScene = false;
      this.restBytes = sumBytes([...this.composed.meshes.filter((m) => !m.id.startsWith('sim-')), ...this.composed.lines, ...(this.composed.points ?? [])]);
    }
    this.shown = true;
    this.live = this.composed;
    this.uploads.scenes++;
    return this.composed;
  }

  state(): SimState {
    const u = this.last;
    return {
      on: this.on,
      paths: this.prefs.paths,
      blocked: this.block ? SIM_BLOCK_TEXT[this.block.code] : null,
      computing: this.computing(),
      at: this.turning ? this.turn.pos : u ? { ...u.at } : null,
      target: this.sent ? { ...this.sent } : null,
      grid: this.spec ? [this.spec.nx, this.spec.ny] : null,
      shown: this.shown,
      rapidEvents: this.merged ? (this.joined?.events.move.length ?? 0) : u ? u.events.length + (u.moreEvents?.move.length ?? 0) : 0,
      bodyHits: this.hits.length,
      load: this.load && { volume: this.load.volume, spots: this.load.spots.reduce((n, g) => n + g.length, 0) },
      skipped: this.skip?.count ?? 0,
      fixtures: this.desk.state(),
      faces: this.face && { list: this.faces!.rows.map((r) => [faceKey(r.face), r.cuts]), at: this.merged ? 'whole' : faceKey(this.face.face) },
      stats: u ? { ...u.stats } : null,
      panel: this.panel ? { items: this.panel.items.length, skipped: skipCounts(this.panel.skipped), disabled: this.panel.disabled } : null,
      uploads: { ...this.uploads },
      turn: this.turning ? this.turn.state() : null,
      step: this.stepState(),
    };
  }

  /** 자동 확인·설정 바꾸기(step = 판재 가공 하나씩 따라가기의 깎은 가공 수, null = 끝까지). 277차: keep = 쓰지 않고 따라가기만(다른 탭 — reread) */
  setOptions(o: Partial<{ paths: boolean; color: SimColorMode; res: SimResolution; stock: SimBox | null; step: number | null; face: string; bay: number; slab: boolean }>, keep = false): void {
    if (o.step !== undefined) this.setStep(o.step);
    // 252차: 바꾸기 전 값 — 기억은 바꾼 칸만(다른 탭이 그 사이 바꾼 칸을 지우지 않게 — settings.ts mergeChanged)
    const was = { ...this.prefs };
    let restart = false;
    if (o.paths !== undefined && o.paths !== this.prefs.paths) {
      this.prefs.paths = o.paths;
      this.dirtyScene = true;
      this.scheduleRefresh(true);
    }
    if (o.color && o.color !== this.prefs.color) {
      this.prefs.color = o.color;
      if (this.joined) {
        this.parts = wholeMeshes(this.joined, SIM_GROUP, o.color === 'depth');
        this.dirtyScene = true;
        this.scheduleRefresh(true);
      } else if (this.turning) {
        this.dirtyScene = true;
        this.scheduleRefresh(true);
      } else if (this.worker && !this.merged) this.post({ type: 'mode', gen: this.gen, mode: o.color });
    }
    if (o.res !== undefined && o.res !== this.prefs.res) {
      this.prefs.res = o.res;
      restart = true;
    }
    const d = this.host.doc;
    if (o.face !== undefined && this.plan && (o.face === 'whole') !== this.merged) {
      // 610차: 합친 모양과 면 하나를 오간다 — 소재 상자의 좌표가 다를 수 있다
      this.merged = !this.merged;
      typed.clear();
      restart = true;
    }
    if (o.face !== undefined && o.face !== 'whole' && this.face && d && o.face !== faceKey(this.face.face)) {
      // 582차: 면이 바뀌면 소재 상자·격자가 다른 좌표에 있다 — 문서 값을 다시 정하고 처음부터. 받지 않은 소재 범위 글도 앞 면의 것이다
      this.want = o.face;
      this.key = null;
      typed.clear();
      this.prepare(d);
      restart = true;
    }
    if (o.bay !== undefined && this.lay?.list[o.bay]) {
      // 645차: 고칠 자리만 바꾼다. 받지 않은 소재 범위 글은 앞 자리의 것이다
      this.bay = o.bay;
      typed.clear();
    }
    if (o.slab !== undefined && this.lay && o.slab !== this.single()) {
      this.slab = o.slab;
      typed.clear();
      this.area = 0;
      restart = true;
    }
    if (o.stock !== undefined) {
      const k = this.viewKey();
      if (o.stock) this.stocks.set(k, o.stock);
      else this.stocks.delete(k);
      // 계산량 어림은 소재 윗면에 따라, 판재 이동의 안전 높이·판 밖 영역은 소재 상자에 따라 달라진다
      this.area = 0;
      this.panelMoves = null;
      restart = true;
    }
    // 277차: 바꾼 칸만·못 쓰면 다음에 함께·한 번 알림(settings.ts saveValue), 보기 설정이 그대로면 쓰지 않는다.
    // 287차: 저장소의 지금 값은 묶음 위에 고른 값(readPrefs) — 새 판 탭이 쓴 모르는 칸을 지우지 않는다(전에는 걸러 읽은 값만이라 바꿀 때 지웠다)
    if (!keep) saveValue(PREF_KEY, this.prefs, was, () => ({ ...readJson(PREF_KEY, {}), ...readPrefs() }));
    if (restart && this.on) this.start();
    redrawTab(this.host, this);
  }

  // ───────────────────────── 준비·계산 ─────────────────────────

  /** 문서마다 한 번: 3축 확인, 공구 표, 소재 기본값 */
  private prepare(d: NcDoc): void {
    const nc = d.nc;
    if (!nc) {
      this.preparePanel(d);
      return;
    }
    if (this.key === nc) return;
    this.key = nc;
    this.lay = null;
    this.panel = null;
    this.panelMoves = null;
    const f = sceneFeatures(d.scene);
    const m = nc.moves;
    let block = this.blocks.get(nc);
    if (block === undefined) this.blocks.set(nc, (block = simBlocker({ kind: nc.kind, lathe: f.lathe, rotaryAxes: f.rotaryAxes, text: sourceText(nc.source), hasCut: hasCutMoves(m), dirs: nc.dirs, faces: nc.faces, moves: m })));
    this.turning = block?.code === 'lathe' && canTurn(d);
    this.block = this.turning ? null : block;
    if (this.turning) {
      this.rows = [];
      this.comp = this.wide = null;
      this.faces = this.face = this.skip = this.back = this.plan = this.auto = null;
      this.merged = false;
      this.flags = m.flags;
      return this.turn.open(d);
    }
    this.rows = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(m.tool, m.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, this.userTools);
    const maxR = this.rows.reduce((r, x) => Math.max(r, x.tool.diameter / 2), 0);
    this.comp = block ? null : compOf(nc, this.rows, d.compAs ?? null, lineIn(d));
    if (!compLost(this.comp)) toastGone(COMP_TOAST);
    // 622차: 깎는 양의 그래프가 재생 시계의 눈금을 쓰므로 여기서 먼저 잰다
    timeDoc(d, this.comp ?? undefined);
    const { via } = this.comp ?? {};
    const wide = (this.wide = via ? wideNc(nc, via) : nc);
    this.faces = this.face = this.skip = this.back = this.plan = null;
    this.flags = m.flags;
    if (nc.faces && !block) {
      const { rows, loose } = faceRows(m, nc.faces);
      this.faces = { rows, loose, many: manyWcs(rows) };
      this.face = rows.find((r) => faceKey(r.face) === this.want) ?? firstFace(rows)!;
      ({ flags: this.flags, skip: this.skip, back: this.back, stock: this.auto } = faceStock({ ...nc, faces: nc.faces }, this.face, maxR));
      if (via) this.auto = faceStock({ ...wide, faces: wide.faces! }, this.face, maxR).stock;
      const plan = wholePlan(nc, rows);
      const ids = new Set(plan?.rows.map((r) => r.id));
      this.plan = plan && { ...plan, stock: wholeStock(wide, plan, maxR), doubt: firstCut(m, nc.faces, (id) => !ids.has(id)) };
    } else this.auto = defaultStock({ stock: nc.stock ?? null, cutBounds: wide.cutBounds ?? null, units: nc.units, moves: wide.moves }, maxR);
    this.lay = block || this.faces ? null : seatsOf(wide);
    this.guess = (this.lay?.list ?? []).map((s, k) => (s.box ? (nc.stock ? shiftBox(nc.stock, s.at) : defaultStock({ cutBounds: s.box, units: nc.units, moves: oneSeat(wide, k).moves, z0: s.at[2] }, maxR)) : null));
    if (this.lay && !this.guess[this.bay]) this.bay = firstSeat(this.lay);
    this.merged &&= !!this.plan;
    this.area = 0;
  }

  private stockKey(): string {
    if (this.lay) return this.single() ? SLAB : bayKey(this.lay, this.bay);
    return this.face ? faceKey(this.face.face) : 'up';
  }

  // ───────────────────────── 여러 자리(645차) ─────────────────────────
  /** 자리들이 한 소재에 있는가 */
  private single(): boolean {
    if (this.slab !== null) return this.slab;
    const l = this.guess.filter((b) => b !== null);
    return l.some((a, i) => l.some((b, j) => i < j && [0, 1].every((k) => a.min[k]! < b.max[k]! - 1e-6 && b.min[k]! < a.max[k]! - 1e-6)));
  }
  /** 처음 자리와 같은 데를 깎는가(같은 부품을 한 번 더 놓은 자리). 그러면 처음 자리에 넣은 소재와 고정구를 함께 쓴다 */
  private twin(k: number): boolean {
    const [a, b] = [this.lay!.list[0]!, this.lay!.list[k]!];
    const tol = this.host.doc?.nc?.units === 'inch' ? 0.0005 : 0.01;
    return !!a.box && !!b.box && [0, 1, 2].every((c) => Math.abs(a.box!.min[c]! - a.at[c]! - b.box!.min[c]! + b.at[c]!) < tol && Math.abs(a.box!.max[c]! - a.at[c]! - b.box!.max[c]! + b.at[c]!) < tol);
  }
  /** 자리 k에 넣은 소재(그 자리의 좌표). 넣지 않았으면 undefined */
  private bayOwn(k: number): SimBox | undefined {
    return this.stocks.get(bayKey(this.lay!, k)) ?? (k && this.twin(k) ? this.stocks.get('up') : undefined);
  }
  /** 자리 k의 소재(화면 좌표) */
  private bayBox(k: number): SimBox | null {
    const own = this.bayOwn(k);
    return own ? shiftBox(own, this.lay!.list[k]!.at) : this.guess[k]!;
  }
  /** 자리마다의 소재. 자리가 하나거나 한 소재에 있으면 null */
  private bays(): SimBox[] | null {
    return this.lay && !this.single() ? this.lay.list.flatMap((_, k) => this.bayBox(k) ?? []) : null;
  }
  /** 탭의 칸에 보이고 고치는 소재: 여러 자리면 고른 자리의 것을 그 자리의 좌표로 */
  private editBox(): SimBox | null {
    if (!this.lay || this.single()) return this.viewBox();
    const b = this.bayBox(this.bay);
    return b && shiftBox(b, this.lay.list[this.bay]!.at.map((v) => -v));
  }
  /** 소재 상자가 모두 쓸 수 있는 것인가 */
  private boxOk(box: SimBox | null): box is SimBox {
    return !!box && [box, ...(this.bays() ?? [])].every((b) => axisOk(b, 0) && axisOk(b, 1) && axisOk(b, 2));
  }
  private gridOf(box: SimBox, cells: number): GridSpec {
    const blocks = this.bays();
    return { ...gridFor(box, cells), ...(blocks ? { blocks } : {}) };
  }
  /** 자리의 이름: 좌표계나, 옮겨 적은 자리면 번호 */
  private bayName(k: number): string {
    const s = this.lay!.list[k]!;
    return s.name ?? `${fmtInt(s.n)}번 자리`;
  }
  /** 이동이 지난 소재가 제 자리의 것이 아니면 그 자리의 이름. at = 닿은 데(모르면 이동의 길로 본다) */
  private astray(d: NcDoc, move: number, at?: readonly number[]): string | null {
    const l = this.lay;
    if (!l || this.single()) return null;
    const m = d.nc!.moves;
    const own = seatsOf(d.nc!)?.of[move] ?? 0;
    const r = this.toolOf(m.tool[move]!).diameter / 2;
    const [a, b] = [0, 3].map((k) => m.points.subarray(move * 3 + k, move * 3 + k + 3)) as [Float64Array, Float64Array];
    const low = Math.min(a[2]!, b[2]!);
    for (const [k] of l.list.entries()) {
      const box = k === own ? null : this.bayBox(k);
      if (!box || (at ? at[0]! < box.min[0] - r || at[0]! > box.max[0] + r || at[1]! < box.min[1] - r || at[1]! > box.max[1] + r : low >= box.max[2] || !passes(a, b, r, box))) continue;
      return this.bayName(k);
    }
    return null;
  }
  /** 자리들의 소재를 고르는 줄: 자리마다인가 한 소재인가, 어느 자리를 고칠까 */
  private bayRows(lined: boolean): HTMLElement[] {
    const pick = (label: string, value: string, options: readonly (readonly [string, string, boolean?])[], set: (v: string) => void): HTMLElement => {
      const el = h('select', { class: 'select', 'aria-label': label }, ...options.map(([v, t, code]) => h('option', { value: v, translate: code ? 'no' : null }, t)));
      el.value = value;
      el.addEventListener('change', () => set(el.value));
      return h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, label), el);
    };
    const { list } = this.lay!;
    return [
      h('p', { class: 'hint' }, `자리 ${fmtInt(list.filter((s) => s.box).length)}개를 놓은 대로 한 번에 깎습니다. 원점은 정보 탭의 「자리마다의 원점」에서 고칩니다.`),
      pick('자리들의 소재', lined ? '' : 'one', [['', '자리마다 따로'], ['one', '한 소재에 모두']], (v) => this.setOptions({ slab: !!v })),
      ...(lined ? [pick('고칠 자리', String(this.bay), list.flatMap((s, k) => (s.box ? [[String(k), this.bayName(k), !!s.name] as const] : [])), (v) => this.setOptions({ bay: Number(v) }))] : []),
    ];
  }
  /** 정한 소재와 고른 자리까지 곁의 것에 넘긴다 */
  private lend(v: SimView): void {
    for (const [k, b] of this.stocks) v.stocks.set(k, b);
    v.slab = this.slab;
    v.bay = this.bay;
  }

  /** 화면 좌표에서 소재가 차지하는 범위(면의 좌표로 정한 상자의 여덟 모서리) */
  private sceneBox(): SimBox | null {
    const b = this.viewBox();
    const f = !this.merged && this.face?.face.frame;
    if (!b || !f) return b;
    return boxIn(Float64Array.from(f), b);
  }

  /** 판재 파일: 재료 확인, 공구 표, 소재 기본값(판 크기) */
  private preparePanel(d: NcDoc): void {
    this.comp = this.wide = this.lay = null;
    this.skip = this.flags = this.faces = this.face = this.back = this.plan = null;
    this.merged = this.turning = false;
    const mpr = d.mpr;
    if (!mpr) {
      this.key = null;
      this.panel = null;
      this.panelMoves = null;
      this.block = { code: 'panel', line: -1 };
      return;
    }
    if (this.key === mpr) return;
    this.key = mpr;
    const src = mpr.sim ?? null;
    this.panel = src;
    this.panelMoves = null;
    this.block = panelBlocker(src);
    this.rows = src ? panelToolRows(src, this.userTools) : [];
    this.auto = src ? panelStock(src, (t) => (this.rows[t]?.tool.diameter ?? 0) / 2) : null;
    this.area = 0;
  }

  /** 590차: 사용자가 정한 소재(깎은 모양 견주기가 같은 소재를 쓴다 — shape-setup.ts) */
  ownStock(face: string): SimBox | null {
    // 645차: 여러 자리의 파일은 자리마다의 소재라, 깎은 모양끼리 견줄 때 쓸 한 상자가 아니다
    return this.stocks.get(this.lay ? SLAB : face) ?? null;
  }

  private stockBox(): SimBox | null {
    const l = this.bays();
    if (l) return l.length ? { min: [0, 1, 2].map((a) => l.reduce((v, b) => Math.min(v, b.min[a]!), Infinity)) as SimBox['min'], max: [0, 1, 2].map((a) => l.reduce((v, b) => Math.max(v, b.max[a]!), -Infinity)) as SimBox['max'] } : null;
    return this.stocks.get(this.stockKey()) ?? this.auto;
  }

  /** 610차: 지금 보는 모양의 소재 상자. 합친 모양은 공작물의 좌표라 똑바로 선 면과 같은 상자다 */
  private viewKey(): string {
    return this.merged ? 'up' : this.stockKey();
  }
  private viewBox(): SimBox | null {
    if (this.turning) return this.turn.box();
    return this.merged ? (this.stocks.get('up') ?? this.plan!.stock) : this.stockBox();
  }

  /** 613차: 고정구를 놓을 수 있는 면들. 똑바로 선 공구로 깎지 않아도 합친 모양에서는 공작물의 좌표(up)에 놓는다 */
  private seats(d: NcDoc): FixtureSeat[] {
    if (this.lay && !this.single())
      return this.lay.list.map((s, k): FixtureSeat => {
        const frame = rotAxis(2, 0);
        [frame[9], frame[10], frame[11]] = s.at;
        return { key: bayKey(this.lay!, k), id: k, name: this.bayName(k), back: null, frame: k ? Float64Array.from(frame) : null, joined: true, spot: true };
      });
    const rows = this.faces?.rows ?? [];
    const out = rows.map((r): FixtureSeat => ({ key: faceKey(r.face), id: r.id, name: rows.length > 1 ? this.nameOf(d, r) : null, back: faceBack(r.face), frame: r.face.frame ? Float64Array.from(r.face.frame) : null, joined: !!this.plan?.rows.includes(r) }));
    if (!rows.length || (this.plan && rows.every((r) => r.id))) out.push({ key: 'up', id: rows.length ? -1 : 0, name: rows.length ? '공작물의 좌표' : null, back: null, frame: null, joined: true });
    return out;
  }

  /** 613차: 그 면의 소재 상자(바이스가 무는 것). 지금 보는 면이면 화면의 것 */
  private seatBox(key: string): SimBox | null {
    if (this.lay) {
      const k = this.single() ? -1 : this.lay.list.map((_, i) => bayKey(this.lay!, i)).indexOf(key);
      const own = k < 0 ? this.viewBox() : this.bayBox(k);
      const box = own && k >= 0 ? shiftBox(own, this.lay.list[k]!.at.map((v) => -v)) : own;
      return box && axisOk(box, 0) && axisOk(box, 1) && axisOk(box, 2) ? box : null;
    }
    const nc = this.wide ?? this.host.doc!.nc!;
    const row = this.faces?.rows.find((r) => faceKey(r.face) === key);
    const auto = (): SimBox | null => (key === 'up' && this.plan ? this.plan.stock : row ? faceStock({ ...nc, faces: nc.faces! }, row, this.rows.reduce((n, r) => Math.max(n, r.tool.diameter / 2), 0)).stock : null);
    const b = key === this.viewKey() ? this.viewBox() : (this.stocks.get(key) ?? auto());
    return b && axisOk(b, 0) && axisOk(b, 1) && axisOk(b, 2) ? b : null;
  }

  /** 해석기의 이동 그대로(면을 가르지 않은 것) */
  private allMoves({ moves: m, arcs }: NonNullable<NcDoc['nc']>): SimMoves {
    return { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep };
  }

  /** 621차: 워커가 옮긴 길을 깎게 하는 것(요청의 나머지와 답은 프로그램의 이동 번호 그대로다) */
  private shifted(): { via?: CompVia } {
    const { via } = this.comp ?? {};
    return via ? { via } : {};
  }

  /** 621차: 재생 자리에서 공구가 있는 데 — 깎기를 켰고 옮긴 길을 깎을 때만(아니면 null: 적힌 길 위) */
  tipAt(d: NcDoc, move: number, frac: number): [number, number, number] | null {
    const { via } = this.comp ?? {};
    return this.on && via && this.key === d.nc ? viaPoint(via, { move, frac }) : null;
  }

  /** 621차: 기계에 넣은 보정 값이나 고른 것이 바뀌었으면 다시 깎는다 */
  compChanged(): void {
    const d = this.host.doc;
    if (!d?.nc?.compRuns || this.turning || this.key !== d.nc || this.block || compOf(d.nc, this.rows, d.compAs ?? null, lineIn(d)) === this.comp) return;
    this.retool();
    redrawTab(this.host, this);
  }

  /** 611차: 어디를 깎는지 모르는 첫 절삭 이동(없으면 Infinity). 그 뒤의 닿음은 이미 없는 살일 수 있어 확실하지 않다 */
  private doubt(): number {
    return this.joins() ? this.plan!.doubt : (this.skip?.move ?? Infinity);
  }
  /** 611차: 닿음을 다른 면에서도 깎인 소재로 보는가 — 합친 모양이거나, 고른 면이 합칠 수 있는 면이다 */
  private joins(): boolean {
    return !!this.plan && (this.merged || this.plan.rows.includes(this.face!));
  }

  /** 611차: 고른 면의 워커가 함께 깎을 다른 면들. 칸은 해상도와 상관없이 자동으로(면이 많을수록 크게) */
  private others(d: NcDoc): SimOthers | null {
    const box = this.joins() ? (this.stocks.get('up') ?? this.plan!.stock) : null;
    if (!box || !(axisOk(box, 0) && axisOk(box, 1) && axisOk(box, 2))) return null;
    const { moves, faces } = d.nc!;
    const ids = this.plan!.rows.filter((r) => r !== this.face).map((r) => r.id);
    return { faces: faces!, ids, flags: moves.flags, box, cell: longSide(box) / this.wholeCells(d, box, 'auto'), clip: !this.stocks.has(this.stockKey()), first: firstCut(moves, faces!, (id) => ids.includes(id)) };
  }

  /** 610차: 합친 모양의 긴 변 칸 수. 자동은 면이 둘을 넘으면 마디의 합이 늘지 않게 칸을 키운다 */
  private wholeCells(d: NcDoc, box: SimBox, res = this.prefs.res): number {
    const base = longCellsFor(res, isPhone(), (navigator as Navigator & { deviceMemory?: number }).deviceMemory);
    if (res !== 'auto') return base;
    return autoLongCells(Math.max(Math.min(256, base), Math.round(base * Math.min(1, Math.sqrt(2 / this.plan!.rows.length)))), longSide(box), wholeArea((this.wide ?? d.nc!).moves, (t) => this.toolOf(t).diameter / 2), isPhone());
  }

  /** 공구 번호의 값(표에 없으면 기본 평 엔드밀) */
  private toolOf(n: number): SimTool {
    const units = this.host.doc?.nc?.units ?? this.panel?.units;
    return this.rows.find((r) => r.number === n)?.tool ?? { kind: 'flat', diameter: units === 'inch' ? 0.25 : 6, corner: 0, angle: 118 };
  }

  /** 판재 이동(공구 반지름·소재 상자로 만든다 — 바뀌면 다시) */
  private panelMovesFor(box: SimBox): PanelSimMoves | null {
    if (!this.panel) return null;
    if (!this.panelMoves) this.panelMoves = panelSimMoves(this.panel, (t) => this.toolOf(t).diameter / 2, box);
    return this.panelMoves;
  }

  /** 엔진에 줄 이동(G-code·Heidenhain은 해석 자료 그대로, 판재는 만든 이동) */
  private simMoves(d: NcDoc, box: SimBox): SimMoves | null {
    const nc = d.nc;
    if (nc) {
      const m = nc.moves;
      const doubt = this.doubt();
      return { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: this.flags!, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep, ...(doubt < Infinity ? { doubt } : {}), ...(this.back ? { back: this.back } : {}), ...(nc.entry === undefined ? {} : { entry: true }), ...this.guessing(d) };
    }
    return this.panelMovesFor(box);
  }
  /** 647차: 소재를 어림했으면 틀림없이 소재인 데(guess.ts sureBox). 자리가 여럿이면 저마다의 것 — 소재를 넣은 자리는 그 소재 */
  private guessing(d: NcDoc): { guess?: number[] } {
    if (this.stockFrom(d) !== '절삭 범위에서 추정') return {};
    const m = { ...d.nc!.moves, flags: this.flags!, ...(this.back ? { back: this.back } : {}) };
    const r = (n: number): number => this.toolOf(n).diameter / 2;
    const { lay } = this;
    const flat = (b: SimBox | null | undefined): number[] => (b ? [b.min[0], b.max[0], b.min[1], b.max[1]] : []);
    return { guess: lay && !this.single() ? lay.list.flatMap((_, k) => (this.bayOwn(k) ? flat(this.bayBox(k)) : sureBox(m, r, (i) => lay.of[i] === k))) : sureBox(m, r) };
  }
  /** 647차: 어림한 소재에서만 닿은 급속인가. 셈할 때와 같은 이동 · 상자로 본다. 655차: met = 깎으면서 그렇게 안 것(길이 지나는 데의 살이 이미 깎여 나간 것까지) */
  private loose(d: NcDoc, met?: ArrayLike<number>): (move: number) => boolean {
    const box = this.viewBox();
    const m = this.merged || !box ? null : this.simMoves(d, box);
    if (!m?.guess) return () => false;
    const air = new Set(Array.from(met ?? []));
    return (i) => air.has(i) || looseRapid(m, i, this.toolOf(m.tool[Math.max(0, i)]!).diameter / 2, box!.max[2], rapidTolFor(d.nc!.units));
  }

  /** 이동 수(재생 막대 끝) */
  private moveCount(d: NcDoc): number {
    return d.nc?.moves.count ?? this.panelMoves?.count ?? 0;
  }

  /** 지금 설정으로 긴 변 칸 수 */
  private longCells(d: NcDoc, box: SimBox): number {
    const phone = isPhone();
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    // 645차: 옆으로 늘어놓은 자리는 마디의 수가 네모난 소재와 같은 만큼 칸을 잘게(긴 변에 맞추면 자리마다 칸이 굵어진다)
    const wide = this.bays() ? Math.sqrt(Math.max(1, Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1]) / Math.min(box.max[0] - box.min[0], box.max[1] - box.min[1]))) : 1;
    const base = Math.min(2048, Math.round(longCellsFor(this.prefs.res, phone, mem) * (this.prefs.res === 'auto' ? wide : 1)));
    if (this.prefs.res !== 'auto') return base;
    if (!this.area) {
      if (d.nc) {
        const { via } = this.comp ?? {};
        const m = via ? widenMoves({ ...this.allMoves(d.nc), flags: this.flags! }, via) : { ...d.nc.moves, flags: this.flags! };
        const radius = new Map(this.rows.map((r) => [r.number, r.tool.diameter / 2]));
        this.area = sweepArea(m, (i) => radius.get(m.tool[i]!) ?? 3, box.max[2], this.back);
      } else this.area = this.panelMovesFor(box)?.area ?? 0;
    }
    return autoLongCells(base, Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1]), this.area, phone);
  }

  /**
   * 253차: 계산 준비(메인 — 격자 칸 수·계산량 어림·판재 이동·처음 요청)가 던지면(아주 큰 프로그램·판재는 메모리가 모자랄 수 있다) 계산 오류로 — 전에는 켜기·새 문서 열기(setDoc 안)가
   * 그 예외로 끊겨 알림이 없었고, 워커를 만든 뒤면 계산 중 표시가 남았다
   */
  private start(d?: NcDoc): void {
    try {
      // 274차: 켜기(setOn — d)의 문서 값 정하기(prepare — 막음 판정이 프로그램 글 전체를 한 글로 푼다: 아주 큰 파일은 글 길이 한도·메모리를 넘는다)도 이 안 —
      // 전에는 켜기가 그 예외로 끊겨(메뉴의 거절은 버려짐) 켜짐만 남고 알림·메뉴 맞춤이 없었다
      if (d) {
        this.prepare(d);
        if (this.block) toast(`시뮬레이션하지 않음 — ${SIM_BLOCK_TEXT[this.block.code]}`, 'info', 5000, undefined, true);
        // 581차: 일부만 깎은 모양이라는 것은 패널을 열지 않아도 알아야 한다
        else if (this.merged) for (const t of wholeLeft(this.plan!)) toast([t], 'info', 8000, undefined, true);
        else if (this.face && (this.skip || this.face.id)) toast([mixSpan([this.oneFace(d) ?? skipText(this.skip!)], undefined, true)], 'info', 5000, undefined, true);
        else if (compLost(this.comp)) toast(COMP_TOAST, 'info', 8000, undefined, true);
      }
      this.begin();
    } catch (e) {
      // 274차: 정하다 멈춘 문서는 다음 켜기가 다시 정한다(열쇠만 남으면 정하지 않은 소재·공구 표로 계산했다)
      if (d) this.key = null;
      this.fail(e);
    }
  }

  private begin(): void {
    const d = this.host.doc;
    // 같은 격자로 다시 계산하면(공구·같은 소재) 조각 id·크기가 같으니 올라가 있는 소재 장면에서 그물만 바꾼다
    const prev = { live: this.live, spec: this.spec };
    this.stop(false);
    this.error = null;
    if (!d || (!d.nc && !this.panel) || this.block) return;
    if (this.turning) return this.beginTurn(d);
    const box = this.viewBox();
    if (!this.boxOk(box)) {
      this.error = '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).';
      this.showError();
      return;
    }
    if (this.merged) return this.join(d, box);
    const cells = this.longCells(d, box);
    const spec = this.gridOf(box, cells);
    this.spec = spec;
    this.specCells = cells;
    if (prev.live && prev.spec && sameGrid(prev.spec, spec)) this.live = prev.live;
    this.origin = [spec.x0 + ((spec.nx - 1) * spec.dx) / 2, spec.y0 + ((spec.ny - 1) * spec.dy) / 2, spec.top];
    this.tilesX = Math.ceil((spec.nx - 1) / 64);
    this.tiles = new Array(this.tilesX * Math.ceil((spec.ny - 1) / 64)).fill(null);
    this.uploads = { scenes: 0, meshes: 0 };
    this.gen++;
    if (!this.open()) return;
    const target = this.targetOf(d);
    const req = this.request(d, box, spec, target);
    if (!req) return;
    // 197차: 새 계산 — 시작 글은 첫 결과에(이미 시작을 알린 계산을 끝나기 전 다시 시작하면 그대로 — 같은 글을 되풀이하지 않음)
    if (!this.saying) this.saying = 1;
    this.sent = target;
    this.sig = this.signature(req);
    this.post(req, transferOf(req));
    this.desk.start();
    this.updateStatus();
  }

  /** 614차: 선반 */
  private beginTurn(d: NcDoc): void {
    this.uploads = { scenes: 0, meshes: 0 };
    const why = this.turn.why();
    if (why) {
      this.error = why;
      return this.showError();
    }
    if (!this.saying) this.saying = 1;
    this.turn.start(d);
    this.updateStatus();
  }

  /** 재생 자리를 따라 단면 그림만 바꾼다(탭을 통째로 다시 그리지 않는다) */
  private redrawSection(): void {
    const was = this.sectionEl;
    if (!was?.isConnected || !this.host.doc) return;
    const [next] = this.turn.head(this.host.doc, true);
    was.replaceWith(next!);
    this.sectionEl = next!;
  }
  private sectionEl: HTMLElement | null = null;

  /** 워커를 세운다(있으면 그대로). 세우지 못하면 거짓 */
  private open(): boolean {
    let w = this.worker;
    if (!w) {
      try {
        w = simWorker();
      } catch (e) {
        // 146차: 다른 계산 오류처럼 fail로 — 앞머리 붙은 글, 반쯤 정한 격자 비움, 탭 다시 그리기·탭이 보이지 않으면 알림 상자(144차 showError).
        // 예전에는 브라우저 글만 넣고 돌아가 알림이 없었다. 워커가 아직 없어 stop은 끝낼 것이 없고, 이번 gen으로 보낸 요청도 없다
        this.fail(e instanceof Error ? e.message : String(e));
        return false;
      }
      w.onmessage = (ev: MessageEvent<SimResponse>) => this.onMessage(ev.data);
      // 240차: 결과를 풀지 못해도(messageerror — 받을 메모리가 모자람 등) 워커가 멈춘 것과 같은 길로(fail → stop이 워커를 끝내고 비움) — 전에는 받는 자리가 없어
      // 닿은 결과를 잃으면 계산 중 표시가 남았다. 새 계산의 워커가 있으면 앞에 끝낸 워커의 늦은 사건은 버린다(새 계산을 멈추지 않게 — 결과 메시지는 onMessage가 gen으로)
      w.onerror = w.onmessageerror = (ev: Event) => {
        ev.preventDefault();
        // 327차: 끝낸 워커의 늦은 사건은 새 워커가 없어도 버린다(client.ts 꼴) — 전에는 깎기를 끈 뒤·새 문서에서 새 워커가 서지 않은 뒤(stop이 비움) 늦은 error가
        // fail로 「시뮬레이션을 계산하지 못했습니다」 알림·탭 글을 띄웠고(error·messageerror 둘이면 두 번), 지금 워커가 실패한 뒤 둘째 사건도 다시 알렸다
        if (this.worker !== w) return;
        // 289차: 워커 파일을 받지 못함(글 없는 error — 새 판 배포 뒤 옛 탭)은 새로 고침 안내(workerFault)
        this.fail(workerFault(ev, '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)'), true);
      };
      this.worker = w;
    }
    return true;
  }

  /** 610차: 모든 면을 합친 모양을 셈하게 한다(재생 자리와 상관없이 끝까지) */
  private join(d: NcDoc, box: SimBox): void {
    this.uploads = { scenes: 0, meshes: 0 };
    this.gen++;
    if (!this.open()) return;
    if (!this.saying) this.saying = 1;
    const req = this.wholeRequest(d, box);
    this.sig = this.signature(req);
    this.post(req, transferOf(req));
    this.desk.start();
    this.updateStatus();
  }

  /** 모든 면을 합쳐 깎는 요청(깎기와, 612차 깎는 양만 재기가 같은 값을 쓴다) */
  private wholeRequest(d: NcDoc, box: SimBox): SimWholeRequest {
    const nc = d.nc!;
    return {
      type: 'whole',
      gen: this.gen,
      moves: this.allMoves(nc),
      faces: nc.faces!,
      ids: this.plan!.rows.map((r) => r.id),
      box,
      cell: longSide(box) / this.wholeCells(d, box),
      tools: this.rows.map((r) => ({ number: r.number, tool: r.tool })),
      defaultTool: this.toolOf(-1),
      rapidTol: rapidTolFor(nc.units),
      load: this.loadInput(nc),
      ...this.shifted(),
    };
  }

  /** 605차: 깎는 양을 재는 데 드는 이송 · 그림의 칸 · 가공이 바뀔 자리 */
  private loadInput(nc: NonNullable<NcDoc['nc']>): LoadInput {
    return { speed: cutSpeeds(nc.moves, nc.arcs, nc.timeline, nc.pace?.extra), marks: graphMarks(nc.timeline), stages: cutStages(nc.moves, nc.breaks?.at), mm: nc.units === 'inch' ? 1 / 25.4 : 1, spindle: nc.moves.spindle.slice() };
  }

  private keepLoad(facts: CutFacts): void {
    this.load = facts.load;
    this.known = { of: this.key!, sig: this.sig, ...facts };
  }

  /** 610차: 합치는 중이거나 다 합쳤다 */
  private onJoined(msg: SimWholeUpdate): void {
    this.joining = msg;
    if (msg.result) {
      this.joined = msg.result;
      const { load, events, hits } = msg.result;
      if (load) this.keepLoad({ load, events, hits });
      this.parts = wholeMeshes(msg.result, SIM_GROUP, this.prefs.color === 'depth');
      this.sortHits(msg.result.hits);
      this.marks = this.faceMarks();
      this.dirtyScene = true;
      this.scheduleRefresh();
      redrawTab(this.host, this, true);
    }
    this.updateStatus();
  }

  /** 워커의 처음 요청(깎기와, 607차 깎는 양만 재기가 같은 값을 쓴다) */
  private request(d: NcDoc, box: SimBox, grid: GridSpec, target: SimPosition): SimInitRequest | null {
    const moves = this.simMoves(d, box);
    if (!moves) return null;
    const tools = [...new Set(this.rows.map((r) => r.number))].map((n) => ({ number: n, tool: this.toolOf(n) }));
    const others = d.nc ? this.others(d) : null;
    return {
      type: 'init',
      gen: this.gen,
      moves,
      grid,
      tools,
      // 판재: 평 끝 공구뿐이면 기울어진 면이 없어 문턱 0(칸이 굵어도 얕은 구멍·홈의 벽이 날카롭게)
      ...(this.panel ? { wallSlope: panelWallSlope(tools.map((t) => t.tool)) } : {}),
      defaultTool: this.toolOf(-1),
      mode: this.prefs.color,
      rapidTol: rapidTolFor(d.nc?.units ?? this.panel?.units),
      checkpointBytes: isPhone() ? 24 * 1048576 : 96 * 1048576,
      target,
      ...(others ? { others } : {}),
      ...(d.nc ? { load: this.loadInput(d.nc), ...this.shifted() } : {}),
    };
  }

  /** 깎는 양을 바꾸는 것들의 글 */
  private signature(r: SimInitRequest | SimWholeRequest): string {
    if (r.type === 'whole') return JSON.stringify(['whole', r.box, r.cell, r.tools, r.defaultTool, this.comp?.key]);
    const o = r.others;
    return JSON.stringify([this.stockKey(), r.grid, r.moves.guess, r.tools, r.defaultTool, o && [o.box, o.cell, o.clip], this.comp?.key]);
  }

  /** 끝까지 깎아 안 것과 깎은 소재 상자. 깎을 수 없으면 까닭, 그만두면 null. 재는 사이에 소재 · 공구 · 면을 바꾸면 새 값으로 다시 잰다 */
  private async facts(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<SimBox | string | null> {
    for (;;) {
      if (signal.aborted || !d.nc) return null;
      this.prepare(d);
      if (this.block) return SIM_BLOCK_TEXT[this.block.code];
      const box = this.viewBox();
      if (!this.boxOk(box)) return '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).';
      const req = this.merged ? this.wholeRequest(d, box) : this.request(d, box, this.gridOf(box, this.longCells(d, box)), { move: d.nc.moves.count, frac: 0 })!;
      const sig = this.signature(req);
      if (this.known?.of === d.nc && this.known.sig === sig) return box;
      const got = await measure({ ...req, quiet: true, ...(req.type === 'init' ? { checkpointBytes: 0 } : {}) }, say, signal);
      if (got) this.known = { of: d.nc, sig, ...got };
    }
  }

  /**
   * 607차: 작업 시트의 「한꺼번에 깎는 양」과, 614차: 공구가 닿는 줄. 깎기를 켜지 않았어도 깎기 탭의 값(소재 · 공구 · 면 · 해상도 · 고정구) 그대로 끝까지 한 번 깎아 잰다(이미 쟀으면 그 값).
   * 612차: 합친 모양을 골랐으면 모든 면의 것. 그만두면 null
   */
  async printedLoad(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<HTMLElement[] | null> {
    const title = h('h2', {}, '한꺼번에 깎는 양');
    this.prepare(d);
    if (this.turning) {
      const facts = await this.turn.whole(d, say, signal);
      if (typeof facts === 'string') return [title, h('p', { class: 'sheet-note' }, h('b', {}, '시뮬레이션하지 않음'), ' ', h('span', {}, facts))];
      if (!facts) return null;
      const power = await this.printedPower(d, say, signal);
      return power && [title, ...this.turn.print(d, facts), ...printCond(this.turn.condHost(d, facts)), ...power, ...printTouch(this.turn.touch(d, facts))];
    }
    for (;;) {
      const box = await this.facts(d, say, signal);
      if (typeof box === 'string') return [title, h('p', { class: 'sheet-note' }, h('b', {}, '시뮬레이션하지 않음'), ' ', h('span', {}, box))];
      const { known } = this;
      const touch = box && (await this.contacts(d, signal));
      const power = touch && (await this.printedPower(d, say, signal));
      if (!power) return null;
      // 고정구를 보는 사이에 소재나 공구를 바꿨으면 처음부터
      if (this.known === known) return [title, ...printLoad(this.loadHost(d, known!.load), this.cutWith(d, box)), ...printCond(this.condHost(d, known!.load)), ...power, ...printTouch(touch)];
    }
  }
  /** 634차: 이 문서에 재료를 넣어 두었으면 시트에 싣는 동력과 토크. 넣지 않았으면 빈 것, 그만두면 null */
  private async printedPower(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<HTMLElement[] | null> {
    if (!powerSaved(d.name)) return [];
    const { printPower } = await import('./power-ui');
    return printPower(this, d, say, signal);
  }

  /**
   * 623차: 공구 준비표(kit-ui.ts)의 필요한 날 길이와 나온 길이. 깎기 탭의 값(소재 · 공구 · 면 · 해상도) 그대로, 자루와 홀더만 공구 끝까지 내려 끝까지 한 번 깎아 잰다.
   * 깎을 수 없으면 까닭, 그만두면 null
   */
  async needs(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<KitCut | string | null> {
    for (;;) {
      if (signal.aborted || !d.nc) return null;
      this.prepare(d);
      if (this.turning) return '선반은 필요한 길이를 재지 않습니다.';
      if (this.block) return SIM_BLOCK_TEXT[this.block.code];
      const box = this.viewBox();
      if (!this.boxOk(box)) return '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).';
      const base = this.merged ? this.wholeRequest(d, box) : this.request(d, box, this.gridOf(box, this.longCells(d, box)), { move: d.nc.moves.count, frac: 0 })!;
      const cell = this.cellOf(d);
      const { count, tool: by = [] } = d.nc.holes ?? { count: 0 };
      const drills = new Set(Array.from({ length: count }, (_, k) => by[k]!));
      const tools = base.tools.map((t) => ({ ...t, tool: slid(t.tool, cell, t.tool.kind === 'drill' || drills.has(t.number)) }));
      const req = { ...base, tools };
      const sig = this.signature(req);
      if (this.kit?.of === d.nc && this.kit.sig === sig) return this.kit.cut;
      const got = await measure({ ...req, quiet: true, ...(req.type === 'init' ? { checkpointBytes: 0 } : {}) }, say, signal);
      if (!got) continue;
      const { hits, load } = got;
      const [doubt, { tool }] = [this.doubt(), d.nc.moves];
      const rows = [...(hits?.move ?? [])].flatMap((mv, k): [number, number, number][] => (mv < doubt ? [[tool[mv]!, hits!.part[k]!, hits!.depth[k]!]] : []));
      // 똑바로 선 면 하나뿐이면 소재 윗면까지의 깊이도 안다
      const top = this.merged || this.skip || (this.faces?.rows.length ?? 0) > 1 || this.bays()?.some((b) => b.max[2] !== box.max[2]) ? null : box.max[2];
      this.kit = { of: d.nc, sig, cut: { needs: needsOf(load, rows, tools, cell), top, from: this.stockFrom(d, this.merged), left: doubt < Infinity } };
    }
  }
  private kit: { of: object; sig: string; cut: KitCut } | null = null;

  /** 632차: 길의 토막마다 무는 양(이송 고쳐 쓰기 — feeds-ui.ts). 깎기 탭의 소재 · 공구 · 해상도 그대로. 잴 수 없으면 까닭, 그만두면 null */
  async bites(d: NcDoc, say: (percent: number) => void, signal: AbortSignal, write = true): Promise<BiteFacts | string | null> {
    if (signal.aborted || !d.nc) return null;
    this.prepare(d);
    if (this.turning) return '선반의 이송은 고쳐 쓰지 않습니다.';
    if (write && d.job) return '여러 파일을 함께 연 작업의 이송은 고쳐 쓰지 않습니다. 부프로그램을 부르는 프로그램이면 한 파일로 펼쳐 저장한 뒤 그 파일을 여십시오.';
    if (this.block) return SIM_BLOCK_TEXT[this.block.code];
    const sides = this.faces?.rows ?? [];
    if (sides.length > 1 || this.face?.face.frame || this.face?.face.turn || this.skip) return this.sideBites(d, say, signal, write);
    const box = this.viewBox();
    if (!this.boxOk(box)) return '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).';
    const { moves, grid, tools, defaultTool, via } = this.request(d, box, this.gridOf(box, this.longCells(d, box)), { move: d.nc.moves.count, frac: 0 })!;
    const bites = await measureBite({ type: 'bite', gen: this.gen, moves, grid, tools, defaultTool, ...(via ? { via } : {}) }, say, signal);
    if (!bites || (write && this.host.doc !== d)) return null;
    const skip = new Map<number, string>();
    for (const r of this.rows) {
      if (r.diameterFrom === 'default') skip.set(r.number, '지름을 모르는 공구');
      else if (biteCoarse(r.tool.diameter, bites.cell)) skip.set(r.number, '칸에 견주어 가는 공구(해상도를 높이십시오)');
    }
    return { bites, guessed: this.stockFrom(d) === '절삭 범위에서 추정', skip, sides: null, tip: (move, frac) => (via ? viaPoint(via, { move, frac }) : pointOf(moves, move, frac * lengthOf(moves, move))) };
  }

  /**
   * 635차: 여러 면에서 깎는 프로그램의 무는 양(636차부터 이송 고치기도). 면마다 그 면의 소재로 재어 이동의 차례로 잇는다.
   * 합칠 수 있는 면끼리는 그때까지 다른 면이 걷어 낸 살을 빼고, 나머지는 살이 그대로 있는 것으로 본다(값이 실제보다 클 수 있다)
   */
  private async sideBites(d: NcDoc, say: (percent: number) => void, signal: AbortSignal, write: boolean): Promise<BiteFacts | string | null> {
    const nc = d.nc!;
    const { rows, loose } = this.faces!;
    const parts: { row: FaceRow; bites: Bites; guessed: boolean; cell: number }[] = [];
    let alone = 0;
    for (const [k, row] of rows.entries()) {
      const v = this.faced(d, row);
      v.prepare(d);
      const box = v.viewBox();
      if (v.face!.id !== row.id || !box || !(axisOk(box, 0) && axisOk(box, 1) && axisOk(box, 2))) return '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).';
      const { moves, grid, tools, defaultTool, via, others } = v.request(d, box, gridFor(box, v.longCells(d, box)), { move: nc.moves.count, frac: 0 })!;
      const bites = await measureBite({ type: 'bite', gen: this.gen, moves, grid, tools, defaultTool, ...(via ? { via } : {}), ...(others ? { others } : {}) }, (n) => say(Math.floor((k * 100 + n) / rows.length)), signal);
      if (!bites || (write && this.host.doc !== d)) return null;
      if (!others && rows.length > 1) alone++;
      parts.push({ row, bites, guessed: v.stockFrom(d) === '절삭 범위에서 추정', cell: bites.cell });
    }
    const cell = parts.reduce((n, p) => Math.max(n, p.cell), 0);
    const skip = new Map<number, string>();
    for (const r of this.rows) {
      if (r.diameterFrom === 'default') skip.set(r.number, '지름을 모르는 공구');
      else if (biteCoarse(r.tool.diameter, cell)) skip.set(r.number, '칸에 견주어 가는 공구(해상도를 높이십시오)');
    }
    const { via } = this.comp ?? {};
    const m = this.allMoves(nc);
    const axis = new Map(parts.map(({ row }) => [row.id, row.face.dir]));
    return {
      bites: joinBites(parts.map((p) => p.bites)),
      guessed: parts.some((p) => p.guessed),
      skip,
      sides: { faces: rows.length, loose, alone, up: (move) => axis.get(faceAt(nc.faces!, move)) ?? [0, 0, 1] },
      tip: (move, frac) => (via ? viaPoint(via, { move, frac }) : pointOf(m, move, frac * lengthOf(m, move))),
    };
  }

  /** 면 하나를 그 면의 소재로 볼 곁의 것(준비하기 앞) */
  private faced(d: NcDoc, row: FaceRow): SimView {
    const v = this.apart(d);
    v.want = faceKey(row.face);
    for (const [key, b] of this.stocks) v.stocks.set(key, b);
    // 636차: 공작물의 소재를 정했으면 합칠 수 있는 면의 소재도 그 상자다. 어림으로 두면 정한 뒤에도 F를 올리지 못했다
    const up = this.stocks.get('up') ?? (d.nc!.stock ? this.plan?.stock : null);
    const back = row.id ? faceBack(row.face) : null;
    if (up && back && this.plan?.rows.includes(row) && !v.stocks.has(v.want)) v.stocks.set(v.want, boxIn(back, up));
    return v;
  }

  /**
   * 640차: 공구 number를 다른 것으로 바꿔 깎아 볼 것(swap-ui.ts): 그 공구로 깎는 면마다 이동 · 격자 · 공구 · 보정. fix = 지금 공구의 값 가운데 직접 넣은 것. 깎을 수 없으면 까닭
   */
  swapParts(d: NcDoc, number: number, fix: Partial<SimTool>): SwapPart[] | string {
    this.prepare(d);
    if (this.turning) return '선반의 공구는 바꿔 보지 않습니다.';
    if (this.block) return SIM_BLOCK_TEXT[this.block.code];
    const key = this.rows.find((r) => r.number === number)?.key ?? String(number);
    const out: SwapPart[] = [];
    for (const row of this.faces?.rows ?? [null]) {
      const v = row ? this.faced(d, row) : this.apart(d);
      if (!row) this.lend(v);
      if (Object.keys(fix).length) v.userTools = { ...this.userTools, [key]: { ...this.userTools[key], ...fix } };
      v.prepare(d);
      const box = v.viewBox();
      if (!v.boxOk(box)) return '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).';
      const { others: _, ...req } = v.request(d, box, v.gridOf(box, v.longCells(d, box)), { move: d.nc!.moves.count, frac: 0 })!;
      const { kind, tool, flags, count } = req.moves;
      let own = false;
      for (let i = 0; i < count && !own; i++) own = tool[i] === number && kind[i] !== MOVE_RAPID && !(flags[i]! & FLAG_MACHINE_EST);
      if (own) out.push({ req, comp: v.comp, rows: v.rows, guessed: v.stockFrom(d) === '절삭 범위에서 추정' });
    }
    return out;
  }
  /** 640차: 그 면을 바꾼 공구로 끝까지 깎아 필요한 날 길이와 홀더 밖 길이를 잰다. via = 보정 값까지 바꾼 길. 그만두면 null */
  async swapNeed({ req }: SwapPart, number: number, next: SimTool, via: CompVia | null, drills: boolean, say: (percent: number) => void, signal: AbortSignal): Promise<KitNeed | null> {
    const cell = Math.max(req.grid.dx, req.grid.dy);
    const tools = req.tools.map((t) => ({ number: t.number, tool: t.number === number ? slid(next, cell, drills) : prepared(t.tool) }));
    const { via: _, load, ...rest } = req;
    const got = await measure({ ...rest, tools, ...(via ? { via } : {}), load: { ...load!, speed: load!.speed.slice(), marks: load!.marks.slice(), stages: load!.stages!.slice(), spindle: load!.spindle!.slice() }, quiet: true, checkpointBytes: 0 }, say, signal);
    if (!got) return null;
    const { tool } = req.moves;
    const { hits } = got;
    const rows = [...(hits?.move ?? [])].flatMap((mv, k): [number, number, number][] => (tool[mv] === number ? [[number, hits!.part[k]!, hits!.depth[k]!]] : []));
    return needsOf(got.load, rows, tools.filter((t) => t.number === number), cell).get(number)!;
  }

  /** 634차: 깎는 힘과 동력을 셈할 것(power-ui.ts). 깎을 수 없으면 까닭, 그만두면 null */
  async power(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<PowerFacts | string | null> {
    if (signal.aborted || !d.nc) return null;
    this.prepare(d);
    if (this.turning) return this.turn.power(d, say, signal);
    const f = await this.bites(d, say, signal, false);
    return f && typeof f !== 'string' ? this.powered(d, f) : f;
  }
  /** 이미 잰 무는 양으로(feeds-ui.ts) */
  powered(d: NcDoc, f: BiteFacts): PowerFacts {
    const nc = d.nc!;
    const speed = cutSpeeds(nc.moves, nc.arcs, nc.timeline, nc.pace?.extra);
    const blind = new Set(this.rows.filter((r) => r.diameterFrom === 'default').map((r) => r.number));
    const tools = this.rows.map((r) => {
      const shape = prepareTool(r.tool);
      return { number: r.number, dia: r.tool.diameter, teeth: r.teeth, drill: r.tool.kind === 'drill' ? r.tool.angle / 2 : 0, wide: (high: number) => diaAt(shape, high) };
    });
    return {
      lathe: false,
      guessed: f.guessed,
      tools,
      bites: f,
      strip: stripOf(f),
      // 가는 드릴로 곧장 내려가는 것은 칸이 굵어도 바닥의 넓이로 잰다
      cuts: (thin, toolOf) => millCuts(f.bites, nc.moves, speed, nc.units === 'inch' ? 25.4 : 1, toolOf, { taps: nc.taps ?? [], thin, skip: (n, down) => (blind.has(n) ? 'size' : f.skip.has(n) && !(down && toolOf(n).dia >= 3 * f.bites.cell) ? 'thin' : null) }),
    };
  }

  /** 632차: 길을 무는 양의 색으로 칠한 그물(null이면 지운다)과 가장 큰 부피율 */
  private ribbon: Ribbon | null = null;
  paint(ribbon: Ribbon | null): void {
    if (!ribbon && this.ribbon) this.host.viewer?.removeMesh(this.ribbon.mesh.id);
    this.ribbon = ribbon;
    // 637차: 인쇄한 그림에도 이 색이 나오므로 시트가 그 밑에 뜻을 적는다
    const d = this.host.doc;
    if (d) d.hue = () => (this.on && this.ribbon && this.host.doc === d ? keyOf(this.ribbon) : null);
    this.dirtyScene = true;
    if (this.ready()) this.scheduleRefresh(true);
    redrawTab(this.host, this, true);
  }

  /** 615차: 프로그램 전체에서 공구가 닿은 줄의 수(고치기 전과 뒤를 견줌 — edit-ui.ts). 깎을 수 없으면 까닭, 그만두면 null */
  async touched(d: NcDoc, signal: AbortSignal): Promise<number | string | null> {
    this.prepare(d);
    const quiet = (): void => {};
    let rows: readonly TouchRow[] | null | undefined;
    if (this.turning) {
      const facts = await this.turn.whole(d, quiet, signal);
      if (typeof facts === 'string') return facts;
      if (facts) ({ rows } = this.turn.touch(d, facts));
    } else {
      const box = await this.facts(d, quiet, signal);
      if (typeof box === 'string') return box;
      rows = box && (await this.contacts(d, signal))?.rows;
    }
    return rows ? new Set(rows.filter((r) => r.state === '닿음').map((r) => r.line)).size : null;
  }

  /** 643차: 깎아 본 답에 드는 값들(소재 · 공구 · 면 · 해상도 · 고정구 · 보정)을 알아보는 글. 다르면 다시 보아야 한다 */
  stamp(d: NcDoc): string {
    this.prepare(d);
    return this.turning ? this.turn.stamp(d) : JSON.stringify([this.rows.map((r) => [r.number, r.tool, r.teeth, r.diameterFrom]), [...this.stocks], this.viewKey(), this.merged, this.lay && this.single(), this.prefs.res, this.comp?.key, this.desk.stamp(d)]);
  }
  /** 643차: 돌리기 전 확인(check-ui.ts): 닿는 줄과 절삭 조건. printedLoad와 같은 답이다. 깎을 수 없으면 까닭, 그만두면 null */
  async precheck(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<{ touch: TouchHost; cond: CondHost } | string | null> {
    this.prepare(d);
    if (this.turning) {
      const facts = await this.turn.whole(d, say, signal);
      return !facts || typeof facts === 'string' ? facts : { touch: this.turn.touch(d, facts), cond: this.turn.condHost(d, facts) };
    }
    const box = await this.facts(d, say, signal);
    if (typeof box === 'string') return box;
    const touch = box && (await this.contacts(d, signal));
    return touch && { touch, cond: this.condHost(d, this.known!.load) };
  }
  /** 643차: 더한 프로그램을 곁에서(소재는 그 프로그램의 것, 면이 여럿이면 합칠 수 있을 때 모두) */
  other(d: NcDoc): SimView {
    const v = this.apart(d);
    v.prepare(d);
    if ((v.faces?.rows.length ?? 0) > 1) v.merged = !!v.plan;
    return v;
  }

  /** 635차: 프로그램 전체에서 닿은 데. 지금 깎기 탭의 소재 · 면 · 공구 · 고정구로 곁에서 깎아 본다(aside와 달리 어림한 소재는 어림한 채 둔다). 여러 면이면 합칠 수 있을 때 모두. 깎을 수 없으면 까닭, 그만두면 null */
  meets(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<Meets | string | null> {
    const v = this.apart(d);
    v.want = this.want;
    this.lend(v);
    this.desk.share(v.desk);
    return v.met(d, say, signal);
  }
  private async met(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<Meets | string | null> {
    this.prepare(d);
    if ((this.faces?.rows.length ?? 0) > 1) this.merged = !!this.plan;
    const box = await this.facts(d, say, signal);
    if (typeof box === 'string') return box;
    const got = box && (await this.contacts(d, signal));
    if (!got) return null;
    return {
      rows: got.rows.map((r) => ({ move: r.move, line: r.line, what: `${r.state} ${r.part} ${JSON.stringify(r.on)}` })),
      volume: this.known!.load.volume,
      fixtures: got.fixtures.length,
      guessed: this.stockFrom(d, this.merged) === '절삭 범위에서 추정',
      partial: !this.merged && (this.faces?.rows.length ?? 0) > 1,
    };
  }
  /** 636차: 첫 제품의 치수를 찾을 것(gauge-ui.ts): 선반이면 끝까지 깎은 옆 모습, 밀링이면 깎는 길 · 공구 · 소재. 깎을 수 없으면 까닭, 그만두면 null */
  async gauge(d: NcDoc, signal: AbortSignal): Promise<{ turn: { loops: TurnLoop[]; sure: boolean; rows: readonly TurnToolRow[] } } | { mill: MillParts; lost: boolean; seat?: string } | string | null> {
    if (signal.aborted || !d.nc) return null;
    this.prepare(d);
    if (this.turning) {
      const got = await this.turn.profile(d, signal);
      return got && typeof got !== 'string' ? { turn: { ...got, rows: this.turn.rows } } : got;
    }
    if (this.block) return SIM_BLOCK_TEXT[this.block.code];
    const up = this.faces?.rows.find((r) => r.id === 0);
    if (this.faces && !up) return '똑바로 선 공구로 깎는 면이 없습니다. 기울인 면의 치수는 찾지 않습니다.';
    const plan = this.comp?.plan ?? null;
    // 645차: 여러 자리에 놓은 파일이면 고른 자리의 부품 하나를 본다(옆 자리의 부품과의 거리는 부품의 치수가 아니다)
    const one = this.lay && !this.single() ? this.bay : -1;
    const box = this.faces ? this.seatBox('up') : one >= 0 ? this.bayBox(one) : this.viewBox();
    if (!box) return '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).';
    const part = (nc: NonNullable<NcDoc['nc']>): NonNullable<NcDoc['nc']> => (one < 0 ? nc : oneSeat(nc, one));
    return { mill: { nc: part(d.nc), wide: part(this.wide ?? d.nc), via: this.comp?.via ?? null, plan, rows: this.rows, stock: { min: box.min, max: box.max, sure: (one < 0 ? this.stocks.has(this.lay ? SLAB : 'up') : !!this.bayOwn(one)) || !!d.nc.stock } }, lost: compLost(this.comp), ...(one < 0 ? {} : { seat: this.bayName(one) }) };
  }
  /** 639차: 이론 거칠기를 셈할 것(finish-ui.ts). gauge와 같고, 여러 면에서 깎으면 면마다의 소재와 자리도(solid = 정한 소재, 어림이면 null). 깎을 수 없으면 까닭, 그만두면 null */
  async finish(d: NcDoc, signal: AbortSignal): Promise<Exclude<Awaited<ReturnType<SimView['gauge']>>, { mill: MillParts }> | { mill: MillParts; lost: boolean; seat?: string; faces?: { sides: FinishSide[]; solid: SimBox | null } }> {
    if (signal.aborted || !d.nc) return null;
    this.prepare(d);
    if (this.turning || this.block || !this.faces) return this.gauge(d, signal);
    const joined = this.plan?.rows ?? [];
    const up = this.stocks.get('up') ?? (d.nc.stock ? (this.plan?.stock ?? null) : null);
    const sides: FinishSide[] = [];
    let sure = true;
    for (const row of this.faces.rows) {
      const key = faceKey(row.face);
      const back = row.id ? faceBack(row.face) : null;
      const shared = joined.includes(row);
      const own = this.stocks.get(key) ?? (up && back && shared ? boxIn(back, up) : null);
      const box = own ?? this.seatBox(row.id ? key : 'up');
      if (!box) return '소재 상자가 올바르지 않습니다(최대가 최소보다 커야 합니다).';
      sure &&= !!own || (!row.id && !!d.nc.stock);
      sides.push({ id: row.id, back, frame: row.face.frame ? Float64Array.from(row.face.frame) : null, stock: box, joined: shared });
    }
    const { stock } = sides[0]!;
    return { mill: { nc: d.nc, wide: this.wide ?? d.nc, via: this.comp?.via ?? null, plan: this.comp?.plan ?? null, rows: this.rows, stock: { min: stock.min, max: stock.max, sure } }, lost: compLost(this.comp), faces: { sides, solid: up } };
  }
  /** 반경 보정을 켠 줄에 적힌 길을 고른다 */
  setComp(d: NcDoc, as: CompAs | undefined): void {
    if (as) d.compAs = as;
    else delete d.compAs;
    this.compChanged();
  }

  /** 635차: 깎기 탭의 공구 표에서 아는 지름(모르면 0) */
  sizes(d: NcDoc): (tool: number) => number {
    this.prepare(d);
    const by = new Map(this.rows.filter((r) => r.diameterFrom !== 'default').map((r) => [r.number, r.tool.diameter]));
    return (tool) => by.get(tool) ?? 0;
  }

  /** 화면 없이 다른 문서를 깎아 보는 것: 해상도와 공구 표만 같다 */
  private apart(d: NcDoc): SimView {
    const quiet = (): void => {};
    const v = new SimView({ viewer: null, doc: d, settings: this.host.settings, viewLayer: document.createElement('div'), refreshScene: quiet, holdScene: () => true, selectLine: quiet, selectMprOp: quiet, refreshPanel: quiet, renderToolbar: quiet }, true);
    v.prefs = this.prefs;
    v.userTools = this.userTools;
    return v;
  }

  /** 624차: 준비표에 더한 프로그램의 필요한 길이. 소재는 그 프로그램의 것(적힌 공작물이나 절삭 범위)이고, 면이 여럿이면 합친 모양으로 모두 본다 */
  needsApart(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<KitCut | string | null> {
    const v = this.apart(d);
    v.merged = true;
    return v.needs(d, say, signal);
  }

  /** 633차: 폴더째 견준 짝마다의 작업 시트에 싣는 깎는 양과 닿은 줄(set-sheet.ts). 그 파일을 막 열고 인쇄한 것과 같다: 소재는 그 프로그램의 것, 면은 처음 고르는 면 */
  async loadApart(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<HTMLElement[] | null> {
    const v = this.apart(d);
    const got = await v.printedLoad(d, say, signal);
    const shown = this.host.doc?.scene.units;
    if (!got || d.scene.units === shown) return got;
    // 인치와 mm가 섞인 폴더: 잰 것으로 그 문서의 자리(인치 넷째)에 맞춰 다시 적는다
    setLengthUnits(d.scene.units);
    try {
      return await v.printedLoad(d, say, signal);
    } finally {
      setLengthUnits(this.host.doc?.scene.units);
    }
  }

  /** 615차: 다른 글을 지금 깎기 탭의 소재 · 면 · 공구 · 고정구로 재는 곁의 것. 화면의 것은 그대로다(touched를 부른 바로 뒤에) */
  aside(d: NcDoc): SimView {
    const v = this.apart(d);
    v.want = this.want;
    v.merged = this.merged;
    this.lend(v);
    const box = !this.turning && this.key ? this.viewBox() : null;
    if (box && this.lay && !this.single())
      for (const [k, s] of this.lay.list.entries()) {
        const b = this.bayBox(k);
        if (b) v.stocks.set(bayKey(this.lay, k), shiftBox(b, s.at.map((x) => -x)));
      }
    else if (box) v.stocks.set(this.viewKey(), box);
    if (this.lay) v.slab = this.single();
    if (this.turning) v.turn.setStock(this.turn.stock());
    this.desk.share(v.desk);
    return v;
  }

  /** 614차: 프로그램 전체에서 닿은 줄 모두(facts를 부른 바로 뒤에). 그만두면 null */
  private async contacts(d: NcDoc, signal: AbortSignal): Promise<TouchHost | null> {
    const fix = await this.desk.report(d, signal);
    if (fix === 'stopped' || this.known?.of !== d.nc) return null;
    const { kind, line, tool } = d.nc!.moves;
    const { events, hits } = this.known!;
    const doubt = this.doubt();
    const faces = this.faces?.rows ?? [];
    /** 합친 모양에서는 자리가 화면의 좌표로 온다: 그 이동을 깎은 면의 좌표로 */
    const place = (move: number, at: readonly number[]): readonly number[] => {
      const face = this.merged && faces.find((r) => r.id === faceAt(d.nc!.faces!, move));
      const back = face && faceBack(face.face);
      const q = [...at];
      if (back) toFacePoint(back, at[0]!, at[1]!, at[2]!, q);
      return ownAt(d.nc!, move, q);
    };
    const base = { on: '소재', side: 0, gap: null };
    /** 645차: 옆 자리의 소재면 그 자리까지 */
    const onOf = (move: number, at?: readonly number[]): string => ((name) => (name ? `옆 자리의 소재 · ${name}` : '소재'))(this.astray(d, move, at));
    const { rows, unsure, loose } = rapidEventRows([], line, [], events, doubt, d.nc!.entry, this.loose(d, events.loose));
    const rapids = (list: typeof rows, state: string): TouchRow[] => list.map((r) => ({ ...base, ...r, on: onOf(r.move), tool: tool[r.move]!, part: '날', state, rapid: true, at: null }));
    const bodies = (state: string, pick: (move: number) => boolean): TouchRow[] => bodyHitRows(hits, line, tool, pick).map((r) => ({ ...base, ...r, on: onOf(r.move, r.at), part: PART_LABEL[r.part], state, rapid: kind[r.move] === MOVE_RAPID, at: place(r.move, r.at) }));
    const sure = [...rapids(rows, '닿음'), ...bodies('닿음', (i) => i < doubt)];
    const had = new Set(sure.map((r) => `${r.line} ${r.tool} ${r.part}`));
    const later = [...rapids([...loose, ...unsure], '확실하지 않음'), ...(doubt < Infinity ? bodies('확실하지 않음', (i) => i > doubt) : [])].filter((r) => !had.has(`${r.line} ${r.tool} ${r.part}`));
    const { seen, blank, coarse } = bodyCoverage(this.rows, this.cellOf(d));
    const n = (v: number, text: string): string[] => (v ? [text] : []);
    return {
      d,
      rows: [
        ...sure,
        ...(fix?.rows ?? []).filter((r) => r.touch).map((r) => this.fixtureRow(d, r, fix!)),
        ...later,
        ...(fix?.rows ?? []).filter((r) => !r.touch).map((r) => this.fixtureRow(d, r, fix!)),
      ],
      fixtures: (fix?.pieces ?? []).map((p) => {
        const { name, seat } = fix!.items[p.item]!;
        const twins = fix!.pieces.filter((x) => x.item === p.item);
        return { name: seat.spot && typeof name === 'string' ? `${name} · ${seat.name}` : name, more: twins.length > 1 ? `조 ${twins.indexOf(p) + 1}` : null, face: seat.name, box: spanOf([p], false) };
      }),
      seen: [
        '급속이 소재를 지나는지는 프로그램 전체를 소재 상자에 대고 봤습니다. 소재 상자가 실제와 같아야 맞습니다.',
        ...(this.skip || this.merged || this.oneFace(d) ? (this.merged ? wholeLeft(this.plan!) : [this.oneFace(d) ?? skipText(this.skip!)]) : []),
        ...n(seen[0], `공구 ${fmtInt(seen[0])}개의 자루가 소재에 닿는지 봤습니다.`),
        ...n(seen[1], `공구 ${fmtInt(seen[1])}개의 홀더가 소재에 닿는지 봤습니다.`),
        ...(fix?.pieces.length ? [] : [...n(blank[0], `자루 치수를 적지 않은 공구 ${fmtInt(blank[0])}개는 자루를 보지 않았습니다.`), ...n(blank[1], `홀더 치수를 적지 않은 공구 ${fmtInt(blank[1])}개는 홀더를 보지 않았습니다.`)]),
        ...n(coarse[0], `공구 ${fmtInt(coarse[0])}개는 자루가 칸에 견주어 가늘어 보지 못했습니다. 해상도를 높이십시오.`),
        ...n(coarse[1], `공구 ${fmtInt(coarse[1])}개는 홀더가 칸에 견주어 가늘어 보지 못했습니다. 해상도를 높이십시오.`),
        ...(later.length > loose.length ? ['「확실하지 않음」은 부품의 어디를 깎는지 모르는 이동보다 뒤의 것이라, 이미 없는 살일 수 있습니다.'] : []),
        ...(loose.length ? [LOOSE(loose.length)] : []),
        ...(fix ? fix.says : ['고정구를 놓지 않아 바이스와 클램프에 닿는지는 보지 않았습니다. 깎기 탭의 「고정구」에 놓으면 함께 봅니다.']),
      ],
      missed: {
        stock: [
          ...(this.stockFrom(d, this.merged) === '절삭 범위에서 추정' ? ['소재의 크기를 절삭 범위에서 어림했습니다. 깎기 탭의 「소재 상자」에 실제 크기를 넣으십시오.'] : []),
          ...(this.skip || this.merged || this.oneFace(d) ? (this.merged ? wholeLeft(this.plan!) : [this.oneFace(d) ?? skipText(this.skip!)]) : []),
          ...((k) => n(k, `지름을 모르는 공구 ${fmtInt(k)}개는 기본값으로 봤습니다.`))(this.rows.filter((r) => r.diameterFrom === 'default').length),
          ...n(blank[0], `자루 치수를 적지 않은 공구 ${fmtInt(blank[0])}개는 자루를 보지 않았습니다.`),
          ...n(blank[1], `홀더 치수를 적지 않은 공구 ${fmtInt(blank[1])}개는 홀더를 보지 않았습니다.`),
          ...n(coarse[0], `공구 ${fmtInt(coarse[0])}개는 자루가 칸에 견주어 가늘어 보지 못했습니다. 해상도를 높이십시오.`),
          ...n(coarse[1], `공구 ${fmtInt(coarse[1])}개는 홀더가 칸에 견주어 가늘어 보지 못했습니다. 해상도를 높이십시오.`),
          ...(doubt < Infinity ? ['부품의 어디를 깎는지 모르는 이동이 있어, 그 뒤에 닿는 데는 확실하지 않습니다.'] : []),
        ],
        fixture: fix?.pieces.length ? fix.missed : fix?.lost ? fix.missed : null,
      },
      face: this.faceSays(d),
      name: (t) => toolName(d, t),
    };
  }

  private fixtureRow(d: NcDoc, r: FixtureRow, { items, clear }: FixtureReport): TouchRow {
    const { name, seat, named } = items[r.item]!;
    return {
      move: r.move,
      line: r.line,
      tool: r.tool,
      part: ['날', ...PART_LABEL][r.part]!,
      on: named && typeof name === 'string' ? `${name} · ${seat.name}` : name,
      state: r.touch ? '닿음' : clear > 0 ? '가까움' : '닿을 수 있음',
      rapid: r.rapid,
      depth: r.depth,
      side: r.side,
      gap: r.touch ? null : [r.gap, r.gap + r.slack],
      at: ownAt(d.nc!, r.move, r.at),
    };
  }

  /** 지금 설정의 칸 크기 */
  private cellOf(d: NcDoc): number {
    const box = this.viewBox()!;
    if (this.merged) return longSide(box) / this.wholeCells(d, box);
    const g = this.gridOf(box, this.longCells(d, box));
    return Math.max(g.dx, g.dy);
  }

  /** 614차: 닿은 줄을 CSV로. 아직 끝까지 보지 않았으면 끝까지 한 번 깎아 본다 */
  private async saveTouches(d: NcDoc): Promise<void> {
    if (this.saving) return;
    const job = (this.saving = new AbortController());
    const alive = (): void => {
      if (this.host.doc !== d) job.abort();
    };
    try {
      if (this.turning) {
        const facts = await this.turn.whole(d, alive, job.signal);
        alive();
        if (facts && typeof facts !== 'string' && !job.signal.aborted) docLate().withExport(SAVE_TOUCH, (m) => m.saveTouch(d, touchTables(this.turn.touch(d, facts))));
        return;
      }
      const quick = this.known?.of === d.nc && this.known?.sig === this.sig;
      if (!quick) toast('프로그램 끝까지 깎아 보는 중입니다. 다 보면 저장합니다.', 'info', 4000);
      const box = await this.facts(d, alive, job.signal);
      alive();
      const touch = box && typeof box !== 'string' ? await this.contacts(d, job.signal) : null;
      alive();
      if (touch && !job.signal.aborted) docLate().withExport(SAVE_TOUCH, (m) => m.saveTouch(d, touchTables(touch)));
    } catch (e) {
      toast([mixSpan(mix`닿은 줄을 저장하지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error');
    } finally {
      this.saving = null;
    }
  }

  /** 무엇을 깎은 값인지: 소재 상자, 고른 면, 파일의 값이 아닌 공구 */
  private cutWith(d: NcDoc, box: SimBox): Node[] {
    const u = unitLabel(d.scene.units);
    const cut = new Set(this.known!.load.tools.map((t) => t.tool));
    const own = this.rows.filter((r) => cut.has(r.number) && (r.diameterFrom !== 'file' || r.kindFrom === 'user'));
    const face = this.merged ? [wholeTitle(this.plan!), ...wholeLeft(this.plan!)] : [this.oneFace(d) ?? (this.skip && skipText(this.skip))].filter((t) => t !== null);
    return [
      ...(this.lay && !this.single() ? this.lay.list.flatMap((_, k) => { const b = this.bayBox(k); return b ? [h('span', {}, h('span', {}, this.bayName(k)), ' ', h('span', {}, `소재 ${b.max.map((v, a) => fmtNum(v - b.min[a]!)).join(' × ')} ${u}, 윗면 Z${fmtNum(b.max[2] - this.lay!.list[k]!.at[2])}`))] : []; }) : []),
      h('span', {}, h('span', {}, `깎은 소재 상자: ${box.max.map((v, k) => fmtNum(v - box.min[k]!)).join(' × ')} ${u}, 최소 / 최대 ${fmtPt(box.min)} / ${fmtPt(box.max)}`), ' (', h('span', {}, this.stockFrom(d, this.merged)), ')'),
      ...face.map((t) => document.createTextNode(t)),
      ...compPrint(d, this.comp),
      ...(own.length
        ? [
            h(
              'span',
              {},
              h('span', {}, '파일에 지름이 없거나 깎기 탭에서 바꾼 공구는 이 값으로 깎았습니다:'),
              ...own.flatMap((r, i) => {
                const [name, named] = toolName(d, r.number);
                return [i ? ' · ' : ' ', h('span', { translate: named !== undefined ? 'no' : null }, name), ' ', h('span', {}, KIND_LABEL[r.tool.kind]), ` Ø${fmtNum(r.tool.diameter)} `, h('span', {}, FROM_LABEL[r.diameterFrom === 'user' || r.kindFrom === 'user' ? 'user' : 'default'])];
              }),
            ),
          ]
        : []),
    ];
  }

  /** 소재 상자를 정한 곳(G-code · Heidenhain) */
  private stockFrom(d: NcDoc, merged = false): string {
    if (this.lay && !this.single()) return this.lay.list.every((x, k) => !x.box || this.bayOwn(k)) ? '직접 정함' : d.nc!.stock ? blankFrom(d) : '절삭 범위에서 추정';
    return this.stocks.has(merged ? 'up' : this.stockKey()) ? '직접 정함' : d.nc!.stock && (merged || !this.face?.id) ? blankFrom(d) : '절삭 범위에서 추정';
  }

  /** 613차: 이동 → 그것을 깎은 면의 이름. 합친 모양이면 이동마다, 아니면 고른 면. 면이 하나뿐인 프로그램이면 null */
  private faceSays(d: NcDoc): LoadHost['face'] {
    if ((this.faces?.rows.length ?? 0) < 2) return null;
    if (!this.merged) {
      const own = this.nameOf(d, this.face!);
      return () => own;
    }
    const names = new Map(this.plan!.rows.map((r) => [r.id, this.nameOf(d, r)]));
    return (move) => names.get(faceAt(d.nc!.faces!, move))!;
  }

  private loadHost(d: NcDoc, load: SimLoad): LoadHost {
    const b = this.viewBox()!;
    const from = this.stockFrom(d, this.merged);
    return {
      d,
      load,
      stock: (this.bays() ?? [b]).reduce((n, x) => n + (x.max[0] - x.min[0]) * (x.max[1] - x.min[1]) * (x.max[2] - x.min[2]), 0),
      guessed: from === '절삭 범위에서 추정',
      from,
      skipped: this.doubt() < Infinity,
      across: this.merged ? 'all' : this.joins() ? 'others' : (this.faces?.rows.length ?? 0) > 1 ? 'alone' : null,
      face: this.faceSays(d),
      name: (n) => toolName(d, n),
      go: (move, s) => this.showSpot(d, move, s),
    };
  }

  /** 619차: 절삭 조건(cond-ui.ts) */
  private condHost(d: NcDoc, load: SimLoad): CondHost {
    return {
      d,
      lines: millLines(d, load),
      lathe: false,
      cell: load.cell ?? 0,
      name: (n) => toolName(d, n),
      tool: (n) => {
        const r = this.rows.find((x) => x.number === n);
        return { dia: r?.tool.diameter ?? 0, teeth: r?.teeth ?? 0, drill: r?.tool.kind === 'drill', key: r?.key ?? String(n) };
      },
      go: (move) => this.host.selectLine(d.nc!.moves.line[move]!, [move], true),
      face: this.merged ? this.faceSays(d) : null,
    };
  }
  private condKit(): CondKit {
    return {
      group,
      fields,
      num: (v, label, max, set, hint = '') => {
        const el = h('input', { type: 'number', step: 'any', min: 0, max, inputmode: 'decimal', class: 'num-input', 'aria-label': label, placeholder: hint });
        el.value = v === null ? '' : String(v);
        el.addEventListener('change', () => {
          const n = readBlank(el, NUM_POS, (x) => x > 0, LIMIT_RANGE(max));
          if (n !== undefined) set(n);
        });
        return el;
      },
      redraw: () => redrawTab(this.host, this),
      alive: () => !!this.statusEl?.isConnected,
      touch: isPhone(),
      teeth: (tool) => {
        const el = this.teethEls.get(tool);
        if (!el) return;
        el.scrollIntoView?.({ block: 'center' });
        el.focus({ preventScroll: true });
      },
    };
  }
  /** 619차: 공구 표의 날 수 칸 */
  private readonly teethEls = new Map<number, HTMLInputElement>();

  /** 계산을 멈추고 그물을 버린다(장면에서 빼려면 refresh) */
  private stop(refresh = true): void {
    this.gen++;
    this.worker?.terminate();
    this.worker = null;
    this.turn.stop();
    this.desk.stop();
    this.tiles = [];
    this.walls = null;
    this.bottom = null;
    this.parts = this.joined = null;
    this.joining = { at: 0, ms: 0 };
    this.spec = null;
    this.last = null;
    this.hits = [];
    this.raw = null;
    this.unsure = [];
    this.pins = null;
    this.marks = [];
    this.ribbon = null;
    this.load = null;
    this.spot = null;
    this.sent = null;
    this.composed = null;
    // 246차: 소재 장면을 지은 문서 장면도 놓는다 — 전에는 끄거나 새 문서를 열어도 다음 소재 장면을 지을 때까지(깎기를 끈 채·막힌 문서·계산 실패면 끝까지)
    // 옛 문서 장면(공구 경로 배열)을 쥐었다. composed가 비어 다음 sceneFor는 어차피 다시 짓는다
    this.composedFor = null;
    this.live = null;
    this.eventsKey = '';
    this.updateChip();
    if (refresh && this.shown) this.scheduleRefresh(true);
  }

  /** keep(196차): 워커가 알린 오류(앱 쪽 까닭)면 탭을 다시 그릴 때 친 글을 되살린다 — 사용자 change 길 안의 오류는 121차 그대로 */
  private fail(message: unknown, keep = false): void {
    // 253차: 까닭이 메모리 부족이면(실행기가 넘긴 「Array buffer allocation failed」·워커 error의 「Uncaught RangeError: …」·복제 「out of memory」 — 이름을 잃은 글도)
    // 「메모리가 모자랍니다.」(errorText 읽기 밖) — 전에는 브라우저 영어 글 그대로였다
    this.error = `시뮬레이션을 계산하지 못했습니다: ${errorText(message, false)}`;
    this.stop();
    this.showError(keep);
  }

  /**
   * 144차: 계산하지 못한 오류를 깎기 탭에 다시 그리고, 그 상태 글 칸이 보이지 않으면 — 패널을 닫았거나(칸은 닫힌 패널 안 — 휴대폰은 처음부터 닫혀 메뉴로 켜고
   * 재생 띠로 재생) 다른 탭이라 칸을 그리지 않음 — 시뮬레이션을 불러오지 못한 오류(app.ts setSim)와 같은 알림 상자(오류 — role=alert)로 같은 글을 알린다.
   * 진행 칩은 멈추며 거두고 장면은 문서 장면으로 돌아가 그 밖에 알릴 곳이 없었다. 탭이 보이면 탭 글(135차 alert)만 — 두 번 읽지 않게
   */
  private showError(keep = false): void {
    // 221차: 새로 난 오류 — 이 차례(사용자 동작·워커 알림 하나) 안의 탭 그리기는 같은 글이어도 alert(fillTab). 다음 차례부터는 거둔다(마이크로태스크)
    this.errorNew = true;
    queueMicrotask(() => (this.errorNew = false));
    // 197차: 오류는 탭 글·알림 상자(alert)가 읽어 알림 영역은 비운다(두 번 읽지 않게)
    this.hush();
    redrawTab(this.host, this, keep);
    const el = this.statusEl;
    // 325차: 까닭의 날 글(워커·실행기가 넘긴 영어)은 lang="en" 자리(protocol.ts rawParts — 상태 줄 statusNodes와 같음)
    if (this.error && !(el?.isConnected && !el.closest('[hidden]'))) toast([mixSpan(rawParts(this.error), undefined, true)], 'error', undefined, undefined, true);
  }

  private post(msg: SimRequest, transfer: Transferable[] = []): void {
    try {
      this.worker?.postMessage(msg, transfer);
    } catch (e) {
      this.fail(e instanceof Error ? e.message : String(e));
    }
  }

  /** 재생 자리(판재는 가공 하나씩 따라가기의 자리, 아니면 끝) */
  private targetOf(d: NcDoc): SimPosition {
    const count = this.moveCount(d);
    if (!d.nc) {
      const k = this.stepAt();
      return k === null ? { move: count, frac: 0 } : panelStepTarget(this.opSteps(), k, count);
    }
    const p = d.playSec === null ? null : playPosition(d);
    return p && p.move >= 0 ? { move: p.move, frac: p.frac } : { move: count, frac: 0 };
  }

  private ready(): boolean {
    if (this.turning) return !!this.turn.loops;
    return this.merged ? !!this.parts : !!this.walls && !!this.bottom && this.tiles.length > 0 && this.tiles.every((t) => !!t);
  }

  private computing(): boolean {
    if (this.turning) return this.on && this.turn.computing();
    if (this.merged) return this.on && !!this.worker && !this.parts;
    return this.on && !!this.worker && (!this.last || !this.last.reached || !this.sent || this.last.target.move !== this.sent.move || this.last.target.frac !== this.sent.frac);
  }

  /** 조각 삼각형 번호(같은 크기 조각끼리 한 배열을 함께 쓴다 — 뷰어도 GPU에 한 번만 올린다) */
  private indices(cols: number, rows: number, flat: boolean): Uint32Array {
    const k = `${flat ? 'f' : 'g'}${cols}x${rows}`;
    let a = this.indexCache.get(k);
    if (!a) this.indexCache.set(k, (a = flat ? fanIndices(cols, rows) : gridIndices(cols, rows)));
    return a;
  }

  private mesh(id: string, a: { positions: Float32Array; colors: Float32Array; normals?: Float32Array }, indices: Uint32Array): Mesh3d {
    return {
      id,
      name: SIM_GROUP,
      group: SIM_GROUP,
      positions: a.positions,
      colors: a.colors,
      ...(a.normals ? { normals: a.normals } : {}),
      indices,
      color: [STOCK_RGB[0], STOCK_RGB[1], STOCK_RGB[2], 1],
      origin: this.origin,
      ...this.placed(),
      doubleSided: false,
      triangleEdges: false,
      capGroup: 'sim-stock',
    };
  }

  /** 582차: 고른 면의 좌표에서 만든 그물을 공작물 자리로 돌려 놓는다(경로와 겹친다) */
  private placed(): { matrix?: Float64Array } {
    const f = this.face?.face.frame;
    return f ? { matrix: faceMatrix(f) } : {};
  }

  /** 582차: 면 하나만 깎았다는 글(면이 하나뿐이고 똑바로 섰으면 null — skipText가 말한다) */
  private oneFace(d: NcDoc): string | null {
    const f = this.face;
    if (!f || (this.faces!.rows.length === 1 && !f.id)) return null;
    return `고른 면 하나만 깎은 모양입니다: ${this.nameOf(d, f)}`;
  }

  private nameOf(d: NcDoc, r: FaceRow): string {
    return faceName(r.face, this.faces!.many && r.face.wcs >= 0 ? docLate().wcsLabel(r.face.wcs, d.nc!.dialect) : null);
  }

  private onMessage(msg: SimResponse): void {
    if (msg.gen !== this.gen) return;
    if (msg.type === 'error') {
      this.fail(msg.message, true);
      return;
    }
    if (msg.type === 'whole') {
      this.onJoined(msg);
      return;
    }
    if (msg.type !== 'update') return;
    const changed: Mesh3d[] = [];
    for (const t of msg.tiles as TileArrays[]) {
      // 관통한 칸이 있는 조각은 제 삼각형 번호(그 칸을 뺀 것), 아니면 같은 크기 조각끼리 함께 쓰는 번호
      const m = this.mesh(`sim-tile-${t.tx}-${t.ty}`, t, t.indices ?? this.indices(t.cols, t.rows, t.flat));
      this.tiles[t.ty * this.tilesX + t.tx] = m;
      changed.push(m);
    }
    if (msg.walls) changed.push((this.walls = this.mesh('sim-walls', msg.walls, msg.walls.indices)));
    if (msg.bottom) changed.push((this.bottom = this.mesh('sim-bottom', msg.bottom, msg.bottom.indices)));
    this.last = msg;
    if (msg.hits) this.setHits((this.raw = msg.hits), changed);
    // 처음 끝까지 깎은 결과라 사건과 닿은 이동도 프로그램 전체의 것이다
    if (msg.load) this.keepLoad({ load: msg.load, events: eventsOf(msg), hits: this.raw });
    if (changed.length || msg.hits) {
      // 다음에 장면 전체를 만들 일이 있으면(공구 경로 보이기 등) 지금 그물로
      this.dirtyScene = true;
      // 소재 장면이 이미 올라가 있으면 바뀐 그물만, 아니면(처음 다 모였을 때) 장면 전체를 한 번
      if (!this.patch(changed) && this.ready()) this.scheduleRefresh();
    }
    this.updateStatus();
    // 131차: 2,000개 뒤 사건(moreEvents)까지 — 예전에는 2,000개에서 수·마지막 이동이 멈춰 더 온 사건에 탭을 다시 그리지 않았다
    const more = msg.moreEvents?.move;
    const ek = more?.length ? `${msg.events.length + more.length}:${more[more.length - 1]}` : `${msg.events.length}:${msg.events[msg.events.length - 1]?.move ?? -1}`;
    // 576차: 닿은 줄이 바뀌어도(워커가 바뀔 때만 보낸다)
    if (ek !== this.eventsKey || msg.hits || msg.load) {
      this.eventsKey = ek;
      // 196차: 계산이 보낸 결과로 다시 그린다(사용자 change가 아님) — 숫자 칸에 쳐 넣던 글은 남긴다
      redrawTab(this.host, this, true);
    }
  }

  /** 576차: 닿은 줄을 묶는다 */
  private sortHits(h: SimHits): void {
    const m = this.host.doc?.nc?.moves;
    const doubt = this.doubt();
    this.hits = m ? bodyHitRows(h, m.line, m.tool, (i) => i < doubt) : [];
    // 581차: 깎지 않은 기운 구간(611차: 자리를 모르는 것만) 뒤의 닿음은 확실하지 않다 — 3D에 표시하지 않고 따로 적는다(같은 줄·공구·쪽이 앞에서 이미 닿았으면 그쪽만)
    const key = (r: BodyHitRow): string => `${r.line} ${r.tool} ${r.part}`;
    const sure = new Set(this.hits.map(key));
    this.unsure = m && doubt < Infinity ? bodyHitRows(h, m.line, m.tool, (i) => i > doubt).filter((r) => !sure.has(key(r))) : [];
  }

  /** 611차: 합친 모양에서 닿은 곳의 표시 — 워커가 준 화면의 자리를 그 면의 좌표로 되돌려 면마다 짓고, 면의 행렬로 놓는다 */
  private faceMarks(): Mesh3d[] {
    const { faces } = this.host.doc!.nc!;
    const size = longSide(this.viewBox()!) / 60;
    return this.plan!.rows.flatMap((r) => {
      const { frame } = r.face;
      const back = faceBack(r.face);
      const at = this.hits
        .filter((o) => faceAt(faces!, o.move) === r.id)
        .map((o) => {
          const q: [number, number, number] = [...o.at];
          if (back) toFacePoint(back, ...o.at, q);
          return { at: q, depth: o.depth };
        });
      const origin = at[0]?.at;
      return origin ? [{ id: `${PIN_ID}-${r.id}`, name: '자루·홀더가 닿은 곳', group: SIM_GROUP, ...hitPins(at, origin, size), color: PIN_RGBA, origin, ...(frame ? { matrix: faceMatrix(frame) } : {}) }] : [];
    });
  }

  /** 576차: 닿은 줄과 그 자리 표시 그물(없어졌으면 patch가 장면에서 뺀다) */
  private setHits(h: SimHits, changed: Mesh3d[]): void {
    this.sortHits(h);
    const s = this.spec!;
    this.pins = this.hits.length
      ? { id: PIN_ID, name: '자루·홀더가 닿은 곳', group: SIM_GROUP, ...hitPins(this.hits, this.origin, Math.max((s.nx - 1) * s.dx, (s.ny - 1) * s.dy) / 60), color: PIN_RGBA, origin: this.origin, ...this.placed() }
      : null;
    if (this.pins) changed.push(this.pins);
  }

  /** 605차: 그 이동의 줄로 가고, 자리를 주었으면 3D의 그 자리에 뿔 하나(다시 계산하거나 다른 곳을 누를 때까지) */
  private showSpot(d: NcDoc, move: number, s?: Pick<LoadSpot, 'move' | 'at'>): void {
    this.host.selectLine(d.nc!.moves.line[move]!, [move], true);
    const g = this.spec;
    if (!s || !(g || this.joined)) return;
    // 612차: 합친 모양에서는 그 이동의 면에 수직으로 세운다
    const face = this.merged ? this.plan!.rows.find((r) => r.id === faceAt(d.nc!.faces!, s.move))!.face : (this.face?.face ?? null);
    const back = face && faceBack(face);
    const at: [number, number, number] = [...s.at];
    if (back) toFacePoint(back, s.at[0], s.at[1], s.at[2], at);
    const origin = g ? this.origin : at;
    const size = (g ? Math.max((g.nx - 1) * g.dx, (g.ny - 1) * g.dy) : longSide(this.viewBox()!)) / 60;
    this.spot = { id: SPOT_ID, name: '고른 자리', group: SIM_GROUP, ...hitPins([{ at, depth: 1 }], origin, size), color: SPOT_RGBA, origin, ...(face?.frame ? { matrix: faceMatrix(face.frame) } : {}) };
    this.dirtyScene = true;
    if (!this.patch([this.spot]) && this.ready()) this.scheduleRefresh(true);
  }

  /**
   * 소재 장면이 뷰어에 올라가 있으면 바뀐 그물만 코어 setMesh로 바꾼다(같은 id 자리에서 — 워커가 넘긴 새 배열이 앞 배열과 크기가 같으면
   * 코어가 그 GPU 버퍼에 채우고, 같은 크기 조각의 색인은 indexCache의 같은 배열이라 다시 올리지 않는다). 올라가 있지 않으면 false
   */
  private patch(changed: readonly Mesh3d[]): boolean {
    const v = this.host.viewer;
    if (!v || !this.live || v.scene !== this.live) {
      this.live = null;
      return false;
    }
    // 조각 거의 모두가 바뀌었고(색·공구를 바꿔 다시 계산) 공구 경로가 작으면 장면 전체 한 번이 더 싸다 — 측정 중이면 그래도 그물만(측정을 지킨다)
    // 614차: 회전체는 그물이 하나라 늘 그것만 바꾼다
    if (!this.turning && !this.host.holdScene() && fullSceneCheaper(sumBytes(changed), this.restBytes, sumBytes([...(this.parts ?? []), ...this.tiles, this.walls, this.bottom].filter((m): m is Mesh3d => !!m)))) return false;
    // 576차: 닿은 곳이 없어졌으면(되감기·치수를 지우고 다시 계산) 앞 표시를 뺀다
    if (!this.pins && this.live.meshes.some((m) => m.id === PIN_ID)) v.removeMesh(PIN_ID);
    if (!this.spot && this.live.meshes.some((m) => m.id === SPOT_ID)) v.removeMesh(SPOT_ID);
    for (const m of changed) {
      if (!v.setMesh(m)) {
        this.live = null;
        return false;
      }
      this.uploads.meshes++;
    }
    this.live = v.scene;
    // 측정 중이면 코어가 다음 그림에서 마지막 커서 자리의 측정 미리 보기를 바뀐 메시로 다시 구하고(0.11.0), 값이 바뀌면 그 그림 뒤 알린다
    // (0.103.0 onMeasureHoverChange — measure-lock.ts가 듣고 붙잡기 툴팁·방향 잠금 안내를 맞춘다, 99차. 97차의 3D 보기 층 사건은 걷었다)
    return true;
  }

  /** 장면 전체 다시 올리기(처음 다 모였을 때·공구 경로 보이기·끄기). 측정 점을 찍었거나 정밀 조준 중이면 기다린다 */
  private scheduleRefresh(soon = false): void {
    if (this.refreshTimer) return;
    this.refreshTimer = window.setTimeout(
      () => {
        this.refreshTimer = 0;
        if (this.host.holdScene()) {
          // 271차: 탭이 숨었으면 400 ms 되풀이를 걸지 않고 보일 때 곧바로 다시 본다(측정·정밀 조준은 사용자가 돌아와야 바뀐다 — 숨은 탭에서 깰 까닭이 없다)
          if (document.hidden) return void document.addEventListener('visibilitychange', this.resume, { once: true });
          this.refreshTimer = window.setTimeout(() => {
            this.refreshTimer = 0;
            this.scheduleRefresh(true);
          }, 400);
          return;
        }
        // 253차: 소재 장면을 3D 보기에 올리다 멈추면(setScene — 메모리) 시계 안에서 잡히지 않은 채 끝나 깎기 탭은 「깎았습니다」·알림 없음이었다 —
        // 계산 오류로(fail → stop이 소재 메시를 버리고 shown이면 문서 장면으로 다시 올린다).
        // 254차: 되살리기는 한 번만 — 되살리는 올리기도 멈추면 그대로 둔다(오류 글은 첫 실패의 것). 전에는 장면을 고르기(sceneFor) 앞에서 던지면 shown이 켜진 채라
        // fail → stop → 0 ms 다시 올리기 → 또 fail을 끝없이 되풀이했다
        const revive = this.reviving;
        this.reviving = false;
        try {
          // 561차: 깎기를 켠 채 새 문서를 열면 경로만으로 전체 보기를 맞춘 뒤 소재가 올라와 소재 모서리가 화면 밖이었다 — 처음 올라온 소재에 한 번만,
          // 지금 화면이 전체 보기 그대로일 때만(사용자가 돌리거나 당겨 봤으면 그 카메라 그대로) 같은 방향으로 소재까지 다시 맞춘다
          const v = this.host.viewer;
          const whole = this.fresh && this.on && !!v && docLate().atFit(v);
          this.host.refreshScene();
          if (this.fresh && this.shown) {
            this.fresh = false;
            if (whole) v.fit(false);
          }
        } catch (e) {
          if (revive) return;
          this.fail(e);
          this.reviving = !!this.refreshTimer;
        }
      },
      soon ? 0 : 16,
    );
  }

  // ───────────────────────── 계산 중 표시 ─────────────────────────

  /** 계산 중이면 목표까지 온 비율(%), 아니면 null */
  private progress(): number | null {
    const u = this.last;
    const t = this.sent;
    // 처음 끝까지 깎는 동안만 보인다: 그 뒤 재생 자리로 가는 것은 저장점에서 잠깐이다
    if (this.turning) return this.computing() && !this.turn.facts ? Math.min(99, Math.floor(this.turn.at * 100)) : null;
    if (this.merged) return this.computing() ? Math.min(99, Math.floor(this.joining.at * 100)) : null;
    if (!this.computing() || !t) return null;
    // 559차: 재생·막대 끌기는 프레임마다 목표를 조금씩 옮겨 늘 「계산 중」이었다 — 소재가 한 프레임 뒤로 따라가는데도 재생 내내 「소재 계산 중 99%」 칩이 떠 있고 깎기 탭 상태 줄은
    // 「이동 N / M까지 깎았습니다」 대신 「계산하는 중… 99%」였다. 마지막 결과가 그때 목표에 닿았으면 따라가는 중이라 진행을 보이지 않는다. 계산이 밀리면 워커가 닿지 못한 결과를
    // 0.25초마다 보내므로(runner.ts — reached 거짓) 그때부터 보인다
    if (u?.reached) return null;
    const goal = t.move + t.frac;
    // 339차(진행 표시): 재생 자리를 앞 계산 자리보다 뒤로 옮기면(뒤로 감기) 워커가 앞 저장점으로 되감아 다시 깎는다 — 옛 결과 자리(새 목표 너머)로 세면 99%를
    // 보였다가 새 첫 결과(저장점부터)에 내려갔다. 새 목표 너머의 옛 자리는 0부터
    const at = u && u.at.move + u.at.frac <= goal ? u.at.move + u.at.frac : 0;
    return Math.max(0, Math.min(99, Math.floor((at / Math.max(1e-9, goal)) * 100)));
  }

  private updateChip(): void {
    const p = this.on ? this.progress() : null;
    this.announce(p);
    if (p === null) {
      this.chip?.remove();
      this.chip = null;
      return;
    }
    if (!this.chip) {
      // 197차: 칩은 보이는 글만(퍼센트는 잦아 알리지 않음 — 화면 읽기는 알림 영역의 시작·끝)
      this.chip = h('div', { class: 'sim-chip', 'aria-hidden': 'true' });
      this.host.viewLayer.append(this.chip);
    }
    this.chip.textContent = `소재 계산 중 ${p}%`;
  }

  /**
   * 197차: 계산 시작·끝을 알림 영역에 한 번씩. 120차까지는 진행 칩(role=status)이 계산마다 첫 글과 함께 새로 붙어 첫 진행 글을 읽지 않을 수 있었고
   * 붙은 동안은 퍼센트가 바뀔 때마다 알렸다. 시작은 새 계산(start)의 첫 결과에(칩 글 — 워커 결과는 늘 뒤 차례라 조각을 처음 받아 영역을 붙인 차례와 떨어진다),
   * 끝은 그 계산이 목표에 닿을 때 상태 글 한 줄(첫 결과에 닿았으면 시작 없이 끝만). 재생·따라가기로 목표만 바뀐 계산(follow·setStep)은 알리지 않는다
   */
  private announce(p: number | null): void {
    if (!this.saying || !(this.last || (this.merged && this.worker) || this.turn.at > 0)) return;
    if (p === null) {
      this.said.textContent = this.statusText();
      this.saying = 0;
    } else if (this.saying === 1) {
      this.said.textContent = `소재 계산 중 ${p}%`;
      this.saying = 2;
    }
  }

  /** 197차: 알릴 차례를 버리고 알림 영역을 비운다(오류·끄기·새 문서 — 빈 글은 읽지 않는다) */
  private hush(): void {
    this.saying = 0;
    this.quiet();
  }

  /**
   * 202차: 알림 영역의 지난 글만 비운다(앱이 화면 언어가 바뀔 때 부른다 — 글 마디라 번역층이 지난 끝 글을 새 언어로 다시 옮겨 화면 읽기 프로그램이 또 읽을 수 있었다;
   * 201차 첫 화면 알림 영역과 같은 꼴). 알릴 차례는 그대로라 계산 중이면 끝 글은 새 언어로 알린다. 보이는 깎기 탭 상태 글·진행 칩은 그대로(새 언어로 다시 그림)
   */
  quiet(): void {
    if (this.said.textContent) this.said.textContent = '';
  }

  private statusText(): string {
    // 129차: 판재(MPR·PGI·XML)는 재생 막대가 없어 켜면 끝까지 깎는다(가공 하나씩 따라가기는 켠 뒤) — 상자 풀이처럼 판재 글로
    if (!this.on) return this.host.doc && !this.host.doc.nc ? '꺼져 있습니다 — 켜면 판 윗면 가공으로 판을 끝까지 깎아 보입니다.' : '꺼져 있습니다 — 켜면 재생 막대를 따라 소재를 깎아 보입니다.';
    // 108차: "시뮬레이션을 계산하지 못했습니다: {0}"에 끼운 까닭(「워커가 멈췄습니다(…)」 같은 앱 글)까지 화면 언어로 — 그릴 때 옮겨
    // 언어를 바꾸면 패널을 다시 그릴 때 따라간다(번역층은 {0} 자리 값을 그대로 둔다)
    if (this.error) return uiText(this.error);
    if (this.block) return '시뮬레이션하지 않음';
    const u = this.last;
    const count = this.host.doc ? this.moveCount(this.host.doc) : 0;
    const p = this.progress();
    if (p !== null) return `계산하는 중… ${p}%`;
    if (this.parts) return this.parts.length ? `면 ${fmtInt(this.plan!.rows.length)}개에서 깎은 모양을 합쳤습니다 · ${fmtNum(this.joining.ms / 1000, 2)}초` : '모든 면을 합치면 남는 소재가 없습니다.';
    if (this.turning) {
      const { pos, ms } = this.turn;
      const took = `${fmtNum(ms / 1000, 2)}초`;
      if (!pos) return '계산하는 중… 0%';
      return pos.move >= count ? `전체 프로그램을 깎았습니다 · ${took}` : `이동 ${fmtInt(pos.move + (pos.frac > 0 ? 1 : 0))} / ${fmtInt(count)}까지 깎았습니다 · ${took}`;
    }
    if (!u) return '계산하는 중… 0%';
    const secs = `${fmtNum((u.stats.computeMs + u.stats.meshMs) / 1000, 2)}초`;
    const k = this.panel ? this.stepAt() : null;
    if (k !== null) return `가공 ${fmtInt(k)} / ${fmtInt(this.opSteps().length)}개까지 깎았습니다 · ${secs}`;
    if (u.at.move >= count) return this.skip ? `고른 면의 이동을 끝까지 깎았습니다 · ${secs}` : `전체 프로그램을 깎았습니다 · ${secs}`;
    return `이동 ${fmtInt(u.at.move + (u.at.frac > 0 ? 1 : 0))} / ${fmtInt(count)}까지 깎았습니다 · ${secs}`;
  }

  private updateStatus(): void {
    this.updateChip();
    const el = this.statusEl;
    if (!el?.isConnected) return;
    // 221차: 같은 오류 글을 든 칸(data-fail — fillTab이 role 없이 그린 칸도)은 꼴·글을 그대로(같은 글을 다시 써 다시 읽히지 않게)
    const err = this.on ? this.error : null;
    if (err && el.dataset.fail === err) return;
    // 135차: 오류였던 칸에 진행 글이 들어가면 alert로 거듭 읽지 않게(또 그 반대) 꼴을 먼저 바꾼다
    if (!!err !== (el.getAttribute('role') === 'alert')) statusLive(el, !!err);
    if (err) el.dataset.fail = err;
    else el.removeAttribute('data-fail');
    el.replaceChildren(...this.statusNodes());
  }

  /** 325차(WCAG 3.1.2): 상태 줄 마디 — 오류 까닭에 날 글(워커·실행기가 넘긴 영어)이 들면 lang="en" 자리를 든 섞은 글(그릴 때 언어로 — mixSpan ui), 아니면 상태 글 그대로 */
  private statusNodes(): (string | Node)[] {
    const m = this.on && this.error ? rawParts(this.error) : [];
    return m.some((p) => typeof p !== 'string') ? [mixSpan(m, undefined, true)] : [this.statusText()];
  }

  // ───────────────────────── 패널 "깎기" 탭 ─────────────────────────

  /**
   * 221차: was = 같은 탭을 다시 그릴 때 그리기 전 몸통의 오류 글 열쇠(panel.ts render 220차 failWas — 탭을 바꿔 그리면 없음).
   * 307차: 받지 않은 글(typed)을 다시 그린 같은 열쇠 숫자 칸에 오류 글과 함께 되놓는다(걸지 않음 — 값 읽기를 부르지 않는다)
   */
  renderTab(body: HTMLElement, d: NcDoc, was?: string): void {
    this.fillTab(body, d, was);
    this.tabEls = tabControls(body);
    for (const [k, el] of this.tabEls) {
      numName.set(el, k);
      const t = typed.get(k);
      if (t && el instanceof HTMLInputElement) {
        el.value = t[0];
        fieldError(el, t[1]);
      }
    }
  }

  private fillTab(body: HTMLElement, d: NcDoc, was?: string): void {
    const key = d.nc ?? d.mpr;
    if (key && this.key !== key) this.prepare(d);
    const panel = !d.nc ? this.panel : null;
    const u = unitLabel(d.scene.units);
    // 306차(WCAG 1.3.1): 이름·값 줄(단위·정한 곳·격자)은 이름 칸 term·값 칸 definition(이름 = 이름 칸 — dt·dd 짝, 정보 탭 pair와 같은 꼴), 칸 여럿 묶음(fields)은
    // role=group(이름 = 보이는 묶음 제목) — 화면 읽기에 이름과 값이 따로 놓인 글·묶음 이름 없는 칸이었다. 모양·글 그대로
    const row = (k: string, ...v: (Node | string)[]): HTMLElement => {
      const key = h('span', { class: 'k', role: 'term' }, k);
      const val = h('span', { class: 'v sim-v', role: 'definition' }, ...v);
      nameBy(val, key);
      return h('div', { class: 'prop-row edit' }, key, val);
    };
    // 127차: 풀이(title — 마우스를 올려야 뜨는 풍선 글)는 휴대폰·태블릿에서 볼 수 없어 같은 글을 상자 바로 밑의 손가락 기기 안내 줄로도 둔다
    // (styles.css coarse-only — 마우스 기기는 감춘다, panel-info.ts withTips와 같은 길). 풀이가 없으면 줄도 없다
    // 142차: 풀이는 상자 자신의 title에도 — 화면 읽기의 설명은 상자 자신의 title 차례이고(HTML-AAM) 감싼 label의 title은 쓰지 않는다
    const check = (label: string, on: boolean, run: (on: boolean) => void, hint = ''): (HTMLElement | null)[] => {
      const cb = h('input', { type: 'checkbox', title: hint || null });
      cb.checked = on;
      cb.addEventListener('change', () => run(cb.checked));
      return [h('label', { class: 'group-item opt', title: hint || null }, cb, h('span', { class: 'name' }, label)), hint ? h('p', { class: 'hint coarse-only' }, hint) : null];
    };
    // 221차(WCAG 4.1.3 — 220차 탭 몸통 실패 글과 같은 꼴): 오류 글 칸은 오류 원문을 data-fail에 두고, 새로 난 오류가 아니고(errorNew) 그리기 전 같은 탭 칸과 같은 글이면(was)
    // role 없이(231차부터 aria-live=off — statusLive) 그린다 — 앱이 같은 탭을 다시 그릴 때마다(언어 바꿈·같은 탭 다시 보이기·장면 경고·오류와 상관없는 칸 바꿈) 같은 글이 새 alert로 거듭 읽혔다.
    // 새로 난 오류·같은 오류를 또 낸 동작·탭을 바꿔 처음 보인 오류는 alert 그대로
    const err = this.on ? this.error : null;
    this.statusEl = h('p', { class: 'hint sim-status', id: 'sim-status', 'data-fail': err }, ...this.statusNodes());
    statusLive(this.statusEl, !!err && (this.errorNew || err !== was));
    // 165차: 켜고 끄는 상자는 같은 일을 하는 도구 막대 메뉴 항목(app.ts — 넓은 화면 「그리기」·휴대폰 「보기 설정」)과 같은 이름 「소재 깎기」(WCAG 3.2.4).
    // 예전 「깎인 소재 보이기」는 정보 탭 「깎인 소재」 묶음 상자(SIM_GROUP — 소재 메시 보이기, 다른 일)와도 거의 같았다
    const head: (Node | null)[] = [
      ...(panel
        ? check('소재 깎기', this.on, (on) => this.setOn(on), '판 윗면 가공으로 판을 깎은 모양을 그립니다.')
        : check('소재 깎기', this.on, (on) => this.setOn(on), '재생 막대를 따라 공구가 소재를 깎은 모양을 그립니다(앞으로 감기는 이어서, 되감기는 저장점에서 다시 계산).')),
      ...(panel
        ? check('가공 그림도 보이기', this.prefs.paths, (on) => this.setOptions({ paths: on }), '해석한 구멍·홈·포켓·윤곽 그림을 함께 그립니다.')
        : check('공구 경로도 보이기', this.prefs.paths, (on) => this.setOptions({ paths: on }))),
      this.statusEl,
    ];
    if (this.block) {
      const b = this.block;
      const p = h('p', { class: 'sim-block' }, h('b', {}, '시뮬레이션하지 않음'), ' ', SIM_BLOCK_TEXT[b.code]);
      if (b.line >= 0) {
        p.append(' ', this.lineButton(d, b.line), b.token ? h('span', { class: 'dim', translate: 'no' }, ` ${b.token}`) : '');
      }
      head.push(p, b.tilted ? h('p', { class: 'hint' }, `공구가 기운 절삭 이동 ${fmtInt(b.tilted)}개`) : null);
    } else if (this.turning) {
      const own = this.turn.head(d, this.on && !err);
      this.sectionEl = this.on && !err && this.turn.loops ? own[0]! : null;
      for (const e of own) head.push(e);
    } else if (panel)
      head.push(
        h(
          'p',
          { class: 'hint' },
          '판 윗면에서 위→아래로 하는 가공(수직 구멍·홈·포켓·자유 형상 포켓·윤곽)을 3축 높이 지도로 깎은 근사 결과입니다. 구멍은 구멍 지름의 평 끝 공구로, 홈·포켓은 파일이 정한 모양 그대로(공구 모서리 R 없이), 윤곽은 공구 보정(왼쪽·오른쪽)을 넣어 깎습니다. 칸보다 작은 모양은 보지 않습니다.',
        ),
      );
    else {
      if (this.merged || this.oneFace(d)) {
        for (const e of this.renderFace(d)) head.push(e);
      } else if (this.skip)
        head.push(
          h('p', { class: 'sim-block' }, skipText(this.skip), ' ', this.lineButton(d, this.skip.line, this.skip.move)),
          h('p', { class: 'hint' }, '똑바로 선 공구로 깎는 이동만 셈했습니다. 깎지 않은 자리에는 소재가 그대로 남아 보이고, 그 이동의 급속과 자루·홀더 닿음도 보지 않습니다.'),
        );
      // 654차: 이 앱이 지은 둘째 물림의 글(craft-flip-ui.ts flipHead가 머리에 적음)
      if (d.nc && turnedOver(d.nc)) head.push(h('p', { class: 'sim-block' }, '뒤집어 물려 뒷면을 깎는 둘째 글입니다. 이 탭은 깎지 않은 소재에서 시작하므로, 첫 물림에서 깎은 데도 살로 보입니다.'));
      // 657차: 나사 밀은 높이 지도에서 골의 지름까지 깎는 엔드밀과 같다
      const mills = this.rows.filter((r) => r.file.thread);
      if (d.nc && mills.length) head.push(h('p', { class: 'sim-block' }, h('span', {}, '나사 밀'), ' ', h('span', { translate: 'no' }, mills.map((r) => toolName(d, r.number)[0]).join(', ')), ': ', h('span', {}, '나사의 산은 보이지 않습니다. 위에서 본 높이로 깎으므로 안 나사는 골의 지름까지 뚫린 구멍으로, 바깥 나사는 골의 지름까지 가늘어진 기둥으로 보이고, 걷어 낸 부피도 산만큼 크게 나옵니다.')));
      const tees = this.rows.filter((r) => r.file.tee);
      if (d.nc && tees.length) head.push(h('p', { class: 'sim-block' }, h('span', {}, '밑이 넓은 홈의 커터'), ' ', h('span', { translate: 'no' }, tees.map((r) => toolName(d, r.number)[0]).join(', ')), ': ', h('span', {}, 'T홈의 머리와 더브테일의 옆면은 보이지 않습니다. 위에서 본 높이로 깎으므로 가장 넓은 폭만큼 위까지 트인 홈으로 보이고, 걷어 낸 부피도 그만큼 크게 나옵니다.')));
      head.push(h('p', { class: 'hint' }, '3축(공구 방향 Z) 높이 지도로 깎은 근사 결과입니다. 칸보다 작은 모양과 공구 아래로 파인 곳(언더컷)은 보지 않습니다. 공구 자루·홀더가 소재에 닿는지는 아래 「자루·홀더 치수」를 적은 공구만 봅니다.'));
    }
    if (this.on && !this.block && !err) {
      // 574차: 지금까지 깎은 모양(재생 자리·따라가기 가공까지)을 STL로 — 3D 보기에 올린 그물 그대로(다시 깎지 않음)
      const save = h('button', { class: 'btn small', type: 'button' }, '깎은 모양 STL로 저장');
      save.addEventListener('click', () => {
        if (this.turning) {
          const { loops } = this.turn;
          if (!loops || this.computing()) toast('소재를 깎는 중입니다. 계산이 끝난 뒤 저장하십시오.');
          else docLate().withExport('깎은 모양 STL로 저장', (m) => m.saveTurn(d, loops, 'stl'));
          return;
        }
        const [tiles, walls, parts, plan] = [this.tiles.slice() as Mesh3d[], this.walls, this.parts, this.plan];
        if (parts && !parts.length) toast('모든 면을 합치면 남는 소재가 없습니다.');
        else if (parts) docLate().withExport('깎은 모양 STL로 저장', (m) => m.saveWhole(d, parts, plan!.rows.length, wholeLeft(plan!)));
        else if (!walls || !this.ready() || this.computing()) toast('소재를 깎는 중입니다. 계산이 끝난 뒤 저장하십시오.');
        else docLate().withExport('깎은 모양 STL로 저장', (m) => m.saveStock(d, tiles, walls, !!this.face && (!!this.skip || this.face.id > 0)));
      });
      const dxf = this.turning ? h('button', { class: 'btn small', type: 'button' }, SAVE_DXF) : null;
      dxf?.addEventListener('click', () => {
        const { loops } = this.turn;
        if (!loops || this.computing()) toast('소재를 깎는 중입니다. 계산이 끝난 뒤 저장하십시오.');
        else docLate().withExport(SAVE_DXF, (m) => m.saveTurn(d, loops, 'dxf'));
      });
      head.push(h('div', { class: 'share-actions' }, save, dxf));
    }
    body.append(fields('소재 깎기 시뮬레이션', ...head));
    if (panel && this.on && !this.block && this.opSteps().length) {
      this.stepTab = this.buildSteps(false);
      this.fillSteps(this.stepTab);
      body.append(
        group(
          '가공 하나씩 따라가기',
          this.stepTab.el,
          h('p', { class: 'hint' }, '가공 목록 차례대로 한 가공씩 깎아 봅니다. 지금 가공은 가공 그림(가공 그림도 보이기)과 가공 탭에서 강조합니다. 패널을 닫으면 3D 보기 아래에 같은 버튼이 남습니다.'),
        ),
      );
    } else this.stepTab = null;
    if (panel) this.renderSkipped(body, panel);
    if (this.block || (!d.nc && !panel)) return;
    // 621차: 옮긴 길인지 적힌 길인지에 따라 깎은 모양이 공구 반지름만큼 다르므로 맨 앞에 둔다
    if (d.nc && this.comp)
      body.append(
        compGroup(
          d,
          this.comp,
          (as) => this.setComp(d, as),
          (line) => this.lineButton(d, line),
        ),
      );

    // 119차: 범위는 음수(원점 아래·왼쪽)를 쳐 넣으므로 소수 자판(inputmode="decimal" — 음수 기호를 약속하지 않음)을 두지 않는다(공구 표 칸은 0보다 큰 값이라 그대로)
    // 613차: 고정구의 칸도 이것으로 — of를 주면 자리(coord) · 크기(size, 0보다 큼) · 여유(gap, 0부터)의 범위를 본다
    const num = (v: number, label: string, set: (n: number) => void, of?: 'coord' | 'size' | 'gap'): HTMLInputElement => {
      const el = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': label });
      if (of && of !== 'coord') {
        el.min = '0';
        el.setAttribute('inputmode', 'decimal');
      }
      // 255차: |v| ≥ 약 1.8e302면 반올림 셈(v × 1e6)이 무한대라 「-Infinity」를 넣어 type=number가 칸을 비웠다 — 그때는 v 그대로(실수 글)
      const r = Math.round(v * 1e6) / 1e6;
      // 614차: 모르는 값(NaN)은 빈칸
      el.value = Number.isNaN(v) ? '' : String(Number.isFinite(r) ? r : v);
      el.addEventListener('change', () => {
        const n = of === 'size' ? readNum(el, NUM_POS, (x) => x > 0, COORD_RANGE) : readNum(el, NUM_ANY, undefined, of && (of === 'gap' ? DIA_RANGE : COORD_RANGE));
        if (n !== undefined) set(n);
      });
      return el;
    };

    if (this.turning) {
      const blank = (v: number | null, label: string, set: (n: number | null) => void, of: 'coord' | 'size' | 'line'): HTMLInputElement => {
        const own = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': label, min: of === 'coord' ? null : 0, inputmode: of === 'coord' ? null : 'decimal' });
        own.value = v === null ? '' : String(Math.round(v * 1e6) / 1e6);
        own.addEventListener('change', () => {
          const n = of === 'coord' ? readBlank(own, NUM_ANY, () => true, COORD_RANGE) : readBlank(own, NUM_POS, (x) => x > 0 && (of === 'size' || Number.isInteger(x)), of === 'size' ? DIA_RANGE : [1, Math.max(1, d.nc!.source.lineCount), LINE_MSG]);
          if (n !== undefined) set(n);
        });
        return own;
      };
      this.turn.fill(body, d, this.on && !err, { group, fields, row, num, blank, forget: forgetTyped, cond: this.condKit() }, () => {
        if (this.on) this.start();
        redrawTab(this.host, this);
      });
      if (this.on && !err && this.turn.facts) body.append(this.powerGroup(d), this.finishGroup(d), this.gaugeGroup(d), this.touchGroup(d));
      const color = h('select', { class: 'select', 'aria-label': '색' }, h('option', { value: 'depth' }, '깊이로'), h('option', { value: 'stock' }, '소재 색'));
      color.value = this.prefs.color;
      color.addEventListener('change', () => this.setOptions({ color: color.value as SimColorMode }));
      body.append(fields('색', h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, '색'), color)));
      return;
    }

    // 급속이 소재를 지난 줄
    const ev: SimEvent[] = this.last?.events ?? [];
    const doubt = this.doubt();
    // 130차: 묶음 제목은 온 줄 수. 131차: 워커가 2,000개 뒤에 이어 보낸 사건(moreEvents)도 센다. 520차: 200줄 밖은 「… n개 더 보기」로(doc-late.ts moreList)
    const { rows, skipped, unsure, loose } = rapidEventRows(ev, d.nc?.moves.line ?? [], d.nc?.warnItems ?? [], this.merged ? this.joined?.events : this.last?.moreEvents, doubt, d.nc?.entry, this.on && d.nc ? this.loose(d, this.last?.loose) : undefined);
    if (this.on && d.nc && rows.length + skipped) {
      const li = (i: number): HTMLElement => {
        const r = rows[i]!;
        const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, r.line), 'ln'), h('span', { class: 'msg' }, [`깊이 ${fmtNum(r.depth)} ${u}`, ...((name) => (name ? ['옆 자리의 소재', name] : []))(this.astray(d, r.move))].join(' · ')));
        b.addEventListener('click', () => this.host.selectLine(r.line, [r.move], true));
        return h('li', {}, b);
      };
      body.append(
        group(
          `급속 이동이 소재를 지남 ${fmtInt(rows.length)}곳`,
          ...(rows.length ? docLate().moreList(d, 'rapid', h('ul', { class: 'warn-list' }), rows.length, 200, li) : []),
          skipped ? h('p', { class: 'hint' }, `해석 경고에 이미 있는 줄 ${fmtInt(skipped)}곳은 뺐습니다.`) : null,
          this.merged ? null : h('p', { class: 'hint' }, '급속이 깎은 자리는 빨갛게 그립니다(지금 재생 자리까지).'),
        ),
      );
    }

    if (this.on && d.nc && loose.length) body.append(group(LOOSE_HEAD(loose.length), ...docLate().moreList(d, 'loose', h('ul', { class: 'warn-list' }), loose.length, 200, (i) => this.hitItem(d, loose[i]!, u)), h('p', { class: 'hint' }, '어림한 소재에는 밖에서 들어가는 길까지 담깁니다. 소재 옆으로 내려온 급속일 수 있어 따로 적고, 3D에는 표시하지 않습니다. 아래 「소재」에 실제 크기를 넣으면 확실해집니다.')));

    const cell = this.merged ? this.joined?.cell : this.last && Math.max(this.spec!.dx, this.spec!.dy);
    if (this.on && cell && !this.block && !err && d.nc) this.renderHits(body, d, u, cell);
    if (this.on && !err && d.nc && doubt < Infinity) this.renderUnsure(body, d, u, unsure);
    if (!err && d.nc) body.append(...this.desk.results(d, (n) => toolName(d, n)));
    if (this.on && !err && d.nc && (this.last || this.joined)) body.append(this.touchGroup(d));
    this.playHead = null;
    if (this.on && (this.last || this.joined) && !err && d.nc) body.append(group('한꺼번에 깎는 양', ...this.renderLoad(d)));
    if (this.on && !err && d.nc && this.load) body.append(...renderCond(this.condHost(d, this.load), this.condKit()));
    if (this.on && !err && d.nc && this.load) body.append(this.feedGroup(d), this.powerGroup(d), this.finishGroup(d), ...(d.nc.holes?.count ? [this.tourGroup(d)] : []), this.gaugeGroup(d));
    const air = this.on && !err && d.nc && this.load ? renderLoadAir(this.loadHost(d, this.load)) : null;
    if (air) body.append(group(AIR, ...air));

    // 소재 상자
    const box = this.viewBox();
    /** 645차: 칸에 보이는 것(여러 자리면 고른 자리의 것) */
    const own = this.editBox();
    if (box && own) {
      const lined = !!this.lay && !this.single();
      const edit = (axis: number, which: 'min' | 'max', n: number): void => {
        const b = this.editBox()!;
        const next: SimBox = { min: [...b.min] as SimBox['min'], max: [...b.max] as SimBox['max'] };
        next[which][axis] = n;
        this.setOptions({ stock: next });
      };
      // 229차(WCAG 3.3.1): 소재 상자 오류(그 축 최대 ≤ 최소 — start)는 탭 맨 위 상태 글에만 있어 칸에 이어지지 않았다 — 그 축 최소·최대 칸을 틀림으로, 설명은 상태 글 칸
      const axisRow = (label: string, axis: number): HTMLElement => {
        const pair = [num(own.min[axis]!, `${label} — 최소`, (n) => edit(axis, 'min', n)), num(own.max[axis]!, `${label} — 최대`, (n) => edit(axis, 'max', n))];
        if (err && !axisOk(own, axis))
          for (const el of pair) {
            el.setAttribute('aria-invalid', 'true');
            el.setAttribute('aria-describedby', 'sim-status');
          }
        return h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, label), h('span', { class: 'sim-pair' }, ...pair));
      };
      const mine = this.stocks.has(this.viewKey());
      const reset = h('button', { class: 'btn small', type: 'button', disabled: !mine }, '자동으로');
      reset.addEventListener('click', () => {
        forgetTyped(reset.parentElement!);
        this.setOptions({ stock: null });
      });
      const from = lined ? (this.bayOwn(this.bay) ? '직접 정함' : d.nc!.stock ? blankFrom(d) : '절삭 범위에서 추정') : !panel ? this.stockFrom(d, this.merged) : mine ? '직접 정함' : panel.board ? (d.kind === 'mpr' ? '판 크기(LA·BR·DI)' : '판 정보(길이·폭·두께)') : '가공 범위에서 추정';
      body.append(
        fields(
          '소재',
          ...(this.lay ? this.bayRows(lined) : []),
          axisRow('X 범위', 0),
          axisRow('Y 범위', 1),
          axisRow('Z 범위(바닥 ~ 윗면)', 2),
          // 234차(WCAG 3.3.2): 범위 값은 문서 단위(mm·inch)인데 소재 묶음 어디에도 단위가 없어 넣기 전에 알 수 없었다(공구 표는 머리 「지름(mm)」) —
          // 정보 탭 문서 묶음과 같은 「단위」 줄을 범위 줄 바로 밑에(있는 원문)
          row('단위', u || '모름'),
          row('정한 곳', from),
          panel
            ? h('p', { class: 'hint' }, '자동은 판 크기(원점 = 판 왼쪽 앞 아래 모서리)입니다. 직사각형이 아닌 판은 외곽선 밖을 바닥 색으로 그립니다. 바꾸면 처음부터 다시 계산합니다.')
            : h('p', { class: 'hint' }, '자동은 절삭 범위(공구 중심)에 공구 반지름과 여유를 더하고, Z0 아래를 깎으면 Z0을 윗면으로 봅니다. 바꾸면 처음부터 다시 계산합니다.'),
          !this.merged && this.face?.face.frame ? h('p', { class: 'hint' }, '소재 상자의 X·Y·Z는 고른 면의 좌표입니다(Z가 공구 쪽).') : null,
          lined ? h('p', { class: 'hint' }, '소재 상자의 X·Y·Z는 고른 자리의 작업 좌표입니다. 처음 자리와 같은 데를 깎는 자리는 처음 자리에 넣은 소재를 함께 쓰고, 다르면 그 자리에 따로 넣습니다.') : null,
          reset,
        ),
      );
    }

    if (d.nc) body.append(this.desk.group(d, { fields, num }));

    // 격자·색
    const res = h('select', { class: 'select', 'aria-label': '해상도(긴 변 칸)' });
    const autoN = box && this.merged ? this.wholeCells(d, box) : box ? this.longCells(d, box) : longCellsFor('auto', isPhone());
    for (const r of SIM_RESOLUTIONS) res.append(h('option', { value: String(r) }, r === 'auto' ? `자동 (${autoN})` : String(r)));
    res.value = String(this.prefs.res);
    res.addEventListener('change', () => this.setOptions({ res: (res.value === 'auto' ? 'auto' : Number(res.value)) as SimResolution }));
    const color = h('select', { class: 'select', 'aria-label': '색' });
    color.append(h('option', { value: 'depth' }, this.merged ? '면마다' : '깊이로'), h('option', { value: 'stock' }, '소재 색'));
    color.value = this.prefs.color;
    color.addEventListener('change', () => this.setOptions({ color: color.value as SimColorMode }));
    const s = this.spec;
    body.append(
      fields(
        '격자·색',
        h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, '해상도(긴 변 칸)'), res),
        s ? row('격자', `${fmtInt(s.nx - 1)} × ${fmtInt(s.ny - 1)}칸 · 칸 ${fmtNum(Math.max(s.dx, s.dy))} ${u}`) : null,
        // 547차: 바란 칸 수(고른 2048 등)로는 마디가 한도(gridFor MAX_GRID_NODES — 메모리)를 넘어 칸을 키웠으면 그 까닭과 실제 긴 변 칸 수 — 전에는 줄였다는 글이 없었다
        s && this.specCells > Math.max(s.nx, s.ny) - 1
          ? h('p', { class: 'hint' }, `해상도 ${fmtInt(this.specCells)}칸은 격자 마디 한도(${fmtInt(MAX_GRID_NODES)}개 — 메모리)를 넘어 긴 변을 ${fmtInt(Math.max(s.nx, s.ny) - 1)}칸으로 계산합니다.`)
          : null,
        h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, '색'), color),
        h('p', { class: 'hint' }, '자동은 기기(휴대폰은 낮게)와 프로그램 크기로 정합니다. 칸이 많을수록 또렷하지만 계산과 메모리가 늘어납니다.'),
      ),
    );

    // 공구 표(322차: tips = 표에 든 모서리 R·끝 각 칸의 풀이 — 표 밑 손가락 기기 안내 줄)
    const tbody = h('tbody');
    const bodies = h('tbody');
    const tips = new Set<string>();
    const points = !panel && this.rows.some((r) => r.tool.kind === 'drill');
    for (const r of this.rows) {
      // 123차: 이름으로 부른 공구(Heidenhain TOOL CALL "이름"·Siemens T="이름" — 해석기가 번호 100000부터 붙임)는 정보 탭·재생 띠·3D 묶음처럼 그 이름(파일 글).
      // 이름이 비었거나 없으면 「—」 그대로
      const [name, named] = panel ? [panelToolLabel(panel.tools[r.number])] : toolName(d, r.number);
      // 칸 이름: 이름이 든 것은 지금 언어 틀에 이름을 그대로 끼워 넣고 번역층은 건너뛴다(54차 mixText — 날 글로 이으면 이름의 「 · 」·사전 낱말까지 옮겨졌다).
      // 121차 초점 열쇠도 공구마다 갈린다(전에는 이름 공구 칸이 모두 「— 지름」 꼴). 섞은 글은 mix`${fileText(이름)} 지름`과 같은 꼴을 글자 그대로 쓴다 —
      // fileText를 가져오면 첫 화면 조각이 그 함수를 새로 내보내 커졌다(+13바이트)
      const label = (what: string): Record<string, string> =>
        named !== undefined ? { 'aria-label': mixText([{ file: named }, ` ${what}`]), 'data-i18n-keep': 'aria-label' } : { 'aria-label': `${name} ${what}` };
      const kind = h('select', { class: 'select small', ...label('종류') });
      for (const k of SIM_TOOL_KINDS) kind.append(h('option', { value: k }, KIND_LABEL[k]));
      kind.value = r.tool.kind;
      kind.addEventListener('change', () => this.setTool(r, { kind: kind.value as SimToolKind }));
      const dia = h('input', { type: 'number', step: 'any', min: 0, max: DIA_RANGE[1], inputmode: 'decimal', class: 'num-input', ...label('지름') });
      dia.value = String(r.tool.diameter);
      dia.addEventListener('change', () => {
        const n = readNum(dia, NUM_POS, (x) => x > 0, DIA_RANGE);
        if (n !== undefined) this.setTool(r, { diameter: n });
      });
      let extra: HTMLElement | string = '';
      if (r.tool.kind === 'bull' || r.tool.kind === 'drill') {
        const isBull = r.tool.kind === 'bull';
        const tip = isBull ? CORNER_TIP : ANGLE_TIP;
        tips.add(tip);
        const el = h('input', { type: 'number', step: 'any', min: 0, inputmode: 'decimal', class: 'num-input', title: tip, ...label(isBull ? '모서리 R' : '끝 각(도)') });
        el.value = String(isBull ? r.tool.corner : r.tool.angle);
        el.addEventListener('change', () => {
          const n = readNum(el, NUM_POS, (x) => x > 0);
          if (n !== undefined) this.setTool(r, isBull ? { corner: n } : { angle: n });
        });
        extra = el;
      }
      // 650차: 드릴 · V 날의 평평한 끝. 지우면 파일이 적은 값으로 돌아간다
      const put = this.userTools[r.key ?? String(r.number)]?.tip;
      const point = points && r.tool.kind === 'drill' ? h('input', { type: 'number', step: 'any', min: 0, max: DIA_RANGE[1], inputmode: 'decimal', class: 'num-input', title: POINT_TIP, ...label('끝 지름') }) : null;
      if (point) {
        tips.add(POINT_TIP);
        point.value = r.tool.tip || put === 0 ? String(r.tool.tip ?? 0) : '';
        point.addEventListener('change', () => {
          const n = readBlank(point, NUM_POINT, (x) => x >= 0 && x <= r.tool.diameter, DIA_RANGE);
          if (n !== undefined) this.setTool(r, { tip: n ?? undefined });
        });
      }
      const other = point && put !== undefined && r.file.tip && r.file.tip !== (r.tool.tip ?? 0) ? `파일에 적힌 끝 지름 ${fmtNum(r.file.tip)} 대신 넣은 ${fmtNum(r.tool.tip ?? 0)}(으)로 깎습니다.` : '';
      // 619차: 날 수(판재에는 없음). 깎는 셈에는 쓰지 않아 다시 깎지 않는다
      const teeth = panel ? null : h('input', { type: 'number', step: 1, min: 1, max: TEETH_RANGE[1], inputmode: 'numeric', class: 'num-input', ...label('날 수') });
      if (teeth) {
        this.teethEls.set(r.number, teeth);
        teeth.value = r.teeth ? String(r.teeth) : '';
        teeth.addEventListener('change', () => {
          const n = readBlank(teeth, TEETH_RANGE[2], Number.isInteger, TEETH_RANGE);
          if (n !== undefined) this.setTeeth(r, n);
        });
      }
      const from = r.kindFrom === 'user' || r.diameterFrom === 'user' ? 'user' : r.diameterFrom === 'file' || r.kindFrom === 'file' ? 'file' : 'default';
      // 128차: 바꾼 공구의 원래 파일 지름(풍선 글)은 휴대폰·태블릿에서 볼 수 없어 같은 글을 출처 칸 안 손가락 기기 안내 줄로도 둔다
      // (127차 상자 풀이와 같은 coarse-only — 표라 칸 밑 줄 대신 칸 안 작은 줄). 파일 지름이 없으면 풍선 글·줄 모두 없다
      const fileNote = from === 'user' && r.file.diameter ? `파일 값 Ø${fmtNum(r.file.diameter)}` : '';
      tbody.append(
        h(
          'tr',
          {},
          // 260차(WCAG 1.4.10): 이름 칸은 정보 탭 공구 표처럼 감는다 — 긴 공구 이름이 열을 넓혀 종류·지름 칸이 굴림 상자 밖으로 밀렸다
          h('td', { class: 'wrap', translate: named !== undefined ? 'no' : null }, name),
          h('td', {}, kind),
          h('td', { class: 'sim-num' }, dia),
          h('td', { class: 'sim-num' }, extra),
          points ? h('td', { class: 'sim-num' }, point) : null,
          teeth && h('td', { class: 'sim-num' }, teeth),
          h('td', { class: 'dim', title: fileNote || null }, FROM_LABEL[from], fileNote ? h('p', { class: 'hint coarse-only' }, fileNote) : null, other ? h('p', { class: 'hint' }, other) : null),
        ),
      );
      // 576차: 자루·홀더 치수(G-code·Heidenhain만) — 짐작한 기본값 없이 빈 칸이면 보지 않는다. 화면은 문서 단위, 기억은 mm(같은 번호의 공구를 인치 프로그램에서 열어도 같은 길이)
      const mm = d.nc?.units === 'inch' ? 25.4 : 1;
      bodies.append(
        h(
          'tr',
          {},
          h('td', { class: 'wrap', translate: named !== undefined ? 'no' : null }, name),
          ...BODY_KEYS.map((k) => {
            const v = r.tool[k];
            const file = v !== undefined && v === r.file[k];
            const el = h('input', { type: 'number', step: 'any', min: 0, max: DIA_RANGE[1], inputmode: 'decimal', class: 'num-input', title: file ? FROM_LABEL.file : null, ...label(BODY_LABEL[k]) });
            el.value = v === undefined ? '' : String(Math.round(v * 1e6) / 1e6);
            el.addEventListener('change', () => {
              // 빈 칸은 받는 값 — 그 치수를 지운다(파일이 적은 값이 있으면 그 값으로 돌아간다)
              const n = readBlank(el, NUM_POS, (x) => x > 0, DIA_RANGE);
              if (n !== undefined) this.setTool(r, { [k]: n === null ? undefined : n * mm });
            });
            return h('td', { class: 'sim-num' }, el);
          }),
        ),
      );
    }
    const forget = h('button', { class: 'btn small', type: 'button', disabled: !Object.keys(this.userTools).length }, '기억 지우기');
    // 303차(실수 회복): 잘못 누른 한 번이 공구마다 넣어 둔 값(모든 파일에 쓰는 기억)을 말없이 지웠다 — 「되돌리기」(dom.ts undoToast)는 지운 공구를
    // 지금 표 위에 다시 얹는다(setTool과 같은 바꾼 칸만 기억 — 그 사이 다른 탭이 더한 공구는 둠)
    forget.addEventListener('click', () => {
      forgetTyped(forget.parentElement!);
      const was = this.userTools;
      this.userTools = {};
      saveValue(TOOLS_KEY, {});
      this.retool();
      undoToast('기억한 공구 값을 지웠습니다.', () => {
        const now = this.userTools;
        this.userTools = { ...now, ...was };
        saveValue(TOOLS_KEY, this.userTools, now, () => readJson(TOOLS_KEY, {}));
        this.retool();
      });
    });
    body.append(
      group(
        '공구',
        h('div', { class: 'table-wrap' }, h('table', { class: 'grid sim-tools' }, h('thead', {}, h('tr', {}, h('th', {}, panel ? '공구' : '번호'), h('th', {}, '종류'), h('th', {}, `지름(${u || '단위'})`), h('th', {}, '모서리 R · 끝 각'), points ? h('th', {}, `끝 지름(${u || '단위'})`) : null, panel ? null : h('th', {}, '날 수'), h('th', {}, '출처'))), tbody)),
        // 322차: 모서리 R·끝 각 칸 풀이(칸 title — 마우스를 올려야 뜨는 풍선 글)를 휴대폰·태블릿에도 — 표라 칸 밑 줄 대신 표 밑(칸이 있는 것만, 차례 고정)
        ...[CORNER_TIP, ANGLE_TIP, POINT_TIP].filter((t) => tips.has(t)).map((t) => h('p', { class: 'hint coarse-only' }, t)),
        panel
          ? h(
              'p',
              { class: 'hint' },
              '구멍은 파일의 구멍 지름, 경로는 파일의 공구 폭(PGI·XML)을 씁니다. 공구 번호만 있는 MPR 윤곽·드릴처럼 지름을 모르면 기본값(평 엔드밀 Ø6 mm · 0.25 inch)이니 지름을 넣으십시오. 홈·포켓은 공구 없이 파일의 모양 그대로 깎습니다. 바꾼 값은 이 브라우저에 기억합니다.',
            )
          : h('p', { class: 'hint' }, '파일(공구 주석·공구 정의)에서 알 수 없는 값은 기본값(평 엔드밀 Ø6 mm · 0.25 inch)입니다. 바꾼 값은 공구 번호별로 이 브라우저에 기억하고 파일 값보다 먼저 씁니다.'),
        panel ? null : h('p', { class: 'hint' }, '날 수는 「절삭 조건」의 날 하나의 이송에만 씁니다. 모르면 비워 두십시오.'),
        forget,
      ),
    );
    // 306차(WCAG 1.3.1): 공구 표 이름 = 방금 붙인 묶음의 제목 「공구」(칸 이름은 공구마다 aria-label이고 표가 그 칸들의 묶음 — 묶음 역할은 두지 않는다)
    const nameTable = (): void => {
      const sec = body.lastElementChild!;
      nameBy(sec.querySelector('table')!, sec.firstElementChild!);
    };
    nameTable();
    if (panel) return;
    body.append(
      group(
        '자루·홀더 치수',
        h('div', { class: 'table-wrap' }, h('table', { class: 'grid sim-bodies' }, h('thead', {}, h('tr', {}, h('th', {}, '번호'), ...BODY_KEYS.map((k) => h('th', {}, `${BODY_LABEL[k]}(${u || '단위'})`)))), bodies)),
        h('p', { class: 'hint' }, '적은 공구만 자루와 홀더가 남은 소재에 닿는지 봅니다(급속 포함). 자루는 날 길이와 자루 지름, 홀더는 공구 끝에서 홀더 아랫면까지의 길이와 홀더 지름을 둘 다 적어야 봅니다. 빈칸이면 보지 않습니다. 공구 번호별로 이 브라우저에 기억합니다.'),
      ),
    );
    nameTable();
  }

  /** 614차: 닿은 줄을 CSV로 저장하는 묶음 */
  private touchGroup(d: NcDoc): HTMLElement {
    const save = h('button', { class: 'btn small', type: 'button' }, SAVE_TOUCH);
    save.addEventListener('click', () => void this.saveTouches(d));
    return h('section', { class: 'prop-group' }, h('h3', {}, '닿은 줄을 표로'), h('p', { class: 'hint' }, '소재와 고정구에 닿은 줄, 확실하지 않거나 가까운 줄을 무엇을 보고 무엇을 보지 않았는지와 함께 저장합니다. 재생 자리와 상관없이 프로그램 전체의 것입니다.'), h('div', { class: 'share-actions' }, save));
  }

  /** 605차: 공구마다 걷어 낸 부피 · 절입 · 부피율과 보통보다 뚜렷이 많이 깎는 곳 */
  private renderLoad(d: NcDoc): (Node | null)[] {
    const { load } = this;
    if (!load) return [h('p', { class: 'hint' }, '프로그램을 끝까지 한 번 깎으면 공구마다 걷어 낸 부피와 부피율, 보통보다 많이 깎는 곳을 여기에 적습니다. 재생 중이면 전체 경로로 돌아가면 됩니다.')];
    if (!(load.volume > 0)) return [h('p', { class: 'hint' }, '이 프로그램은 소재를 걷어 내지 않았습니다.')];
    const r = renderLoad(this.loadHost(d, load));
    this.playHead = r.follow;
    r.follow(d.playSec);
    return r.nodes;
  }

  /** 632차: 깎는 양에 맞춰 이송을 고쳐 쓰는 상자의 단추와, 길에 칠한 색의 뜻 */
  private feedGroup(d: NcDoc): HTMLElement {
    const go = h('button', { class: 'btn small', type: 'button' }, docLate().FEEDS);
    go.addEventListener('click', () => docLate().openFeeds(this, this.host, d));
    const off = h('button', { class: 'btn small', type: 'button' }, '길의 색 지우기');
    off.addEventListener('click', () => this.paint(null));
    return group('깎는 양에 맞춘 이송', h('p', { class: 'hint' }, '귀처럼 많이 깎는 데는 F를 줄이고, 얕게 깎거나 허공을 지나는 데는 넣은 한도 안에서 올린 새 파일을 짓습니다. 길은 그대로 두고 F만 바꿉니다.'), h('p', {}, go), ...(this.ribbon && !this.ribbon.force && !this.ribbon.finish ? [keyOf(this.ribbon), h('p', {}, off)] : []));
  }

  /** 635차: 구멍을 도는 차례와 물러나는 높이를 고치는 상자의 단추 */
  private tourGroup(d: NcDoc): HTMLElement {
    const go = h('button', { class: 'btn small', type: 'button' }, docLate().TOUR);
    go.addEventListener('click', () => docLate().openTour(this, this.host, d));
    return group('빈 이동 줄이기', h('p', { class: 'hint' }, '구멍을 도는 차례와 구멍 사이에서 물러나는 높이를 고쳐 급속을 줄인 새 파일을 짓습니다. 구멍의 자리와 깊이는 그대로입니다.'), h('p', {}, go));
  }

  /** 636차: 첫 제품을 재고 고칠 보정을 셈하는 상자의 단추 */
  private gaugeGroup(d: NcDoc): HTMLElement {
    const go = h('button', { class: 'btn small', type: 'button' }, docLate().GAUGE);
    go.addEventListener('click', () => docLate().openGauge(this, this.host, d));
    return group('첫 제품 재고 보정 고치기', h('p', { class: 'hint' }, '첫 제품에서 잰 치수를 넣으면, 그 면을 마지막으로 깎은 공구의 어느 보정을 얼마나 고칠지 셈합니다.'), h('p', {}, go));
  }

  /** 637차: 깎은 면의 이론 거칠기를 보는 상자의 단추 */
  private finishGroup(d: NcDoc): HTMLElement {
    const go = h('button', { class: 'btn small', type: 'button' }, docLate().FINISH);
    go.addEventListener('click', () => docLate().openFinish(this, this.host, d));
    const off = h('button', { class: 'btn small', type: 'button' }, '길의 색 지우기');
    off.addEventListener('click', () => this.paint(null));
    return group('깎은 면의 거칠기', h('p', { class: 'hint' }, '이송과 옆 폭, 날 끝의 반지름에서 이론 거칠기를 셈해, 도면의 Rz나 Ra보다 거친 줄과 고칠 이송을 찾습니다.'), h('p', {}, go), ...(this.ribbon?.finish ? [keyOf(this.ribbon), h('p', {}, off)] : []));
  }

  /** 634차: 깎는 힘과 동력의 상자를 여는 단추 */
  private powerGroup(d: NcDoc): HTMLElement {
    const go = h('button', { class: 'btn small', type: 'button' }, docLate().POWER);
    go.addEventListener('click', () => docLate().openPower(this, this.host, d));
    const off = h('button', { class: 'btn small', type: 'button' }, '길의 색 지우기');
    off.addEventListener('click', () => this.paint(null));
    return group('깎는 힘과 동력', h('p', { class: 'hint' }, '재료의 비절삭 저항과 기계의 동력 · 토크를 넣으면, 주축과 공구에 무리가 되는 줄을 찾습니다.'), h('p', {}, go), ...(this.ribbon?.force ? [keyOf(this.ribbon), h('p', {}, off)] : []));
  }

  /** 582차: 깎을 면 고르기와, 고른 면 하나만 깎았다는 글 */
  private renderFace(d: NcDoc): HTMLElement[] {
    const { rows, loose } = this.faces!;
    const at = this.face!;
    // 면이 아주 많으면(동시 5축에서 잠깐씩 멈춘 자리마다) 절삭이 많은 것부터 담고 나머지는 센다 — 고른 면은 늘 담는다
    const top = new Set([...rows].sort((a, b) => b.cuts - a.cuts).slice(0, FACE_MAX)).add(at);
    const list = rows.filter((r) => top.has(r));
    // 이름이 길어(각과 방향, 이동 수, 줄) 이름표 아래 온 폭으로 둔다
    const pick = h('select', { class: 'select', 'aria-label': '깎을 면' });
    for (const r of list) pick.append(h('option', { value: faceKey(r.face), 'data-i18n-skip': true }, uiText(`${this.nameOf(d, r)} · 절삭 이동 ${fmtInt(r.cuts)}개 · ${fmtInt(d.nc!.moves.line[r.move]! + 1)}번 줄`)));
    if (this.plan) pick.prepend(h('option', { value: 'whole', 'data-i18n-skip': true }, uiText(`모든 면을 합친 모양 · 면 ${fmtInt(this.plan.rows.length)}개`)));
    pick.value = this.merged ? 'whole' : faceKey(at.face);
    pick.addEventListener('change', () => this.setOptions({ face: pick.value }));
    const others = rows.reduce((n, r) => n + r.cuts, 0) - at.cuts;
    const p = (cls: string, ...c: (string | Node)[]): HTMLElement => h('p', { class: cls }, ...c);
    const label = h('label', { class: 'prop-row edit', style: 'grid-template-columns: minmax(0, 1fr)' }, h('span', { class: 'k' }, '깎을 면'), pick);
    const lost = loose ? [p('hint', `어느 면에도 넣지 못한 절삭 이동 ${fmtInt(loose)}개도 깎지 않았습니다. 회전축과 함께 도는 이동, 방향을 모르는 이동, 면이 바뀐 뒤 출발점을 모르는 이동입니다.`)] : [];
    if (this.merged) return [label, ...wholeNodes(this.plan!, (r) => this.nameOf(d, r), this.prefs.color === 'depth', this.joined?.cell ?? null, unitLabel(d.scene.units) || '단위'), ...lost];
    return [
      label,
      ...(rows.length > list.length ? [p('hint', `절삭이 적은 면 ${fmtInt(rows.length - list.length)}개는 목록에 넣지 않았습니다.`)] : []),
      p('sim-block', '고른 면 하나만 깎은 모양입니다.', ' ', this.lineButton(d, d.nc!.moves.line[at.move]!, at.move), ...(others ? [' ', h('span', {}, `다른 면의 절삭 이동 ${fmtInt(others)}개는 깎지 않았습니다.`)] : [])),
      ...lost,
      ...(this.plan ? [p('hint', '다 깎은 부품의 모양은 「깎을 면」에서 「모든 면을 합친 모양」을 고르면 보입니다.')] : []),
      p('hint', '면마다 공구가 그 면에 수직이라고 보고 셈합니다. 여러 면에서 깎은 모양을 합치지 않아 다른 면에서 깎인 자리에도 소재가 남아 보입니다.'),
      ...(this.joins() ? [p('hint', '급속과 자루·홀더가 소재에 닿는지는 다른 면에서 그때까지 깎아 낸 살을 빼고 봅니다. 이 면의 소재 상자 밖에서 닿는 곳은 「모든 면을 합친 모양」에 나옵니다.')] : []),
      ...(at.face.turn && !at.face.frame ? [p('hint', '회전축을 돌린 면은 적힌 X·Y·Z 그대로 그립니다(테이블이 도는 기계).')] : []),
    ];
  }

  /** 닿은 줄 하나: 공구와 자루·홀더(급속이면 part 없음) · 깊이. 누르면 그 줄로 */
  private hitItem(d: NcDoc, r: { move: number; line: number; depth: number; tool?: number; part?: 0 | 1 }, u: string): HTMLElement {
    const [name, named] = r.part === undefined ? ['급속'] : toolName(d, r.tool!);
    const b = h(
      'button',
      { class: 'warn-item', type: 'button', title: '누르면 그 줄로' },
      mixSpan(lineAtLabel(d, r.line), 'ln'),
      h('span', { class: 'msg' }, h('span', { translate: named !== undefined ? 'no' : null }, name), ...(r.part === undefined ? [] : [' ', h('b', {}, PART_LABEL[r.part])]), ' · ', h('span', {}, `깊이 ${fmtNum(r.depth)} ${u}`)),
    );
    b.addEventListener('click', () => this.host.selectLine(r.line, [r.move], true));
    return h('li', {}, b);
  }

  /** 581차: 깎지 않은 기운 구간 뒤에 급속·자루·홀더가 소재에 닿은 줄 — 기운 공구가 이미 없앤 살일 수 있다 */
  private renderUnsure(body: HTMLElement, d: NcDoc, u: string, rapids: readonly { move: number; line: number; depth: number }[]): void {
    const rows = [...rapids, ...this.unsure];
    if (!rows.length) return;
    body.append(
      h(
        'section',
        { class: 'prop-group' },
        h('h3', {}, `확실하지 않은 닿음 ${fmtInt(rows.length)}곳`),
        ...docLate().moreList(d, 'unsure', h('ul', { class: 'warn-list' }), rows.length, 200, (i) => this.hitItem(d, rows[i]!, u)),
        h('p', { class: 'hint' }, this.joins() ? '부품의 어디를 깎는지 모르는 이동보다 뒤에서 급속이나 자루·홀더가 소재에 닿은 줄입니다. 그 이동이 이미 깎아 낸 자리일 수 있어 따로 적고, 3D에는 표시하지 않습니다.' : '깎지 않은 이동보다 뒤에서 급속이나 자루·홀더가 소재에 닿은 줄입니다. 그 이동이 이미 깎아 낸 자리일 수 있어 따로 적고, 3D에는 표시하지 않습니다.'),
      ),
    );
  }

  /** 576차: 자루·홀더가 소재에 닿은 줄(치수를 적은 공구가 있을 때만) — 닿은 곳이 없어도 무엇을 보았고 무엇을 보지 않았는지 적는다 */
  private renderHits(body: HTMLElement, d: NcDoc, u: string, cell: number): void {
    const { seen, blank, coarse } = bodyCoverage(this.rows, cell);
    if (!(seen[0] + seen[1] + coarse[0] + coarse[1])) return;
    const rows = this.hits;
    const li = (i: number): HTMLElement => this.hitItem(d, rows[i]!, u);
    const note = (n: number, text: string): HTMLElement[] => (n ? [h('p', { class: 'hint' }, text)] : []);
    body.append(
      h(
        'section',
        { class: 'prop-group' },
        h('h3', {}, `자루·홀더가 소재에 닿음 ${fmtInt(rows.length)}곳`),
        ...(rows.length
          ? [...docLate().moreList(d, 'body', h('ul', { class: 'warn-list' }), rows.length, 200, li), h('p', { class: 'hint' }, this.merged ? '깊이는 그 순간의 소재에 파고든 길이로, 그만큼 길이가 모자랍니다. 닿은 자리는 3D에 자홍색 뿔로 표시합니다.' : '깊이는 그 순간의 소재에 파고든 길이로, 그만큼 길이가 모자랍니다. 닿은 자리는 3D에 자홍색 뿔로 표시합니다(지금 재생 자리까지).')]
          : [h('p', { class: 'hint' }, this.merged ? '닿는 곳을 찾지 못했습니다.' : '지금 재생 자리까지 닿는 곳을 찾지 못했습니다.')]),
        ...note(blank[0], `자루 치수를 적지 않은 공구 ${fmtInt(blank[0])}개는 자루를 보지 않았습니다.`),
        ...note(blank[1], `홀더 치수를 적지 않은 공구 ${fmtInt(blank[1])}개는 홀더를 보지 않았습니다.`),
        ...note(coarse[0], `공구 ${fmtInt(coarse[0])}개는 자루가 칸에 견주어 가늘어 보지 못했습니다. 해상도를 높이십시오.`),
        ...note(coarse[1], `공구 ${fmtInt(coarse[1])}개는 홀더가 칸에 견주어 가늘어 보지 못했습니다. 해상도를 높이십시오.`),
        h('p', { class: 'hint' }, `닿지 않는데 알리지 않도록 옆으로 ${fmtNum(2 * cell)} ${u}(칸 두 개)보다 얕게 닿는 곳은 놓칠 수 있습니다. 소재 상자가 실제와 같아야 맞고, 바이스와 고정구는 아래 「고정구」에 놓은 것만 따로 봅니다.`),
      ),
    );
  }

  /** 그 줄로 가는 단추(문장 안) */
  private lineButton(d: NcDoc, line: number, move?: number): HTMLElement {
    const go = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, line)));
    go.addEventListener('click', () => this.host.selectLine(line, move === undefined ? undefined : [move], true));
    return go;
  }

  // ───────────────────────── 판재 가공 하나씩 따라가기 ─────────────────────────

  /** 판재 이동의 가공 차례(이동을 아직 만들지 않았으면 빈 목록) */
  private opSteps(): PanelOpStep[] {
    const m = this.panelMoves;
    if (!m) return [];
    if (this.steps?.of !== m) this.steps = { of: m, list: panelOpSteps(m) };
    return this.steps.list;
  }

  /** 지금 깎은 가공 수(따라가기 중이 아니면 null — 걸음 수를 넘으면 끝) */
  private stepAt(): number | null {
    if (this.step === null) return null;
    return Math.min(this.step, this.opSteps().length || this.step);
  }

  private stepState(): SimState['step'] {
    const k = this.panel ? this.stepAt() : null;
    if (k === null) return null;
    const list = this.opSteps();
    return { at: k, count: list.length, op: k > 0 ? (list[k - 1]?.op ?? null) : null, strip: !!this.stepStrip && !this.stepStrip.el.hidden };
  }

  /**
   * 판재 가공 하나씩 따라가기: 가공 k개까지 깎는다(0 = 깎기 전, null = 끝까지 — 따라가기를 끝냄). 워커에 목표를 보내고(G-code 재생과 같은 길),
   * 지금 가공(k번째)을 고른다(가공 그림·가공 탭 강조 — 깎기 전이면 고른 것을 지운다)
   */
  setStep(k: number | null, drag = false): void {
    const n = this.opSteps().length;
    const next = k === null || !Number.isFinite(k) ? null : Math.max(0, n ? Math.min(n, Math.round(k)) : Math.round(k));
    if (next === this.step) return;
    // 276차: 끌기가 아닌 걸음(단추·←→·막대 키·API·끝까지)은 끄는 동안 미룬 고르기를 버리고 곧바로 고른다(같은 걸음이면 미룬 것이 그대로 그 가공을 고른다)
    if (!drag) calm(this);
    this.step = next;
    const d = this.host.doc;
    if (d && !d.nc && this.worker && this.panelMoves) {
      const t = this.targetOf(d);
      if (!this.sent || this.sent.move !== t.move || this.sent.frac !== t.frac) {
        this.sent = t;
        this.post({ type: 'target', gen: this.gen, target: t });
      }
    }
    const list = this.opSteps();
    // 276차(화면 낭독기 알림 홍수): 막대를 누른 채 끄는 동안(drag — buildSteps)은 지금 가공 고르기(상태 막대·패널 아래 띠 알림 칸)를 1초에 한 번(dom.ts calm — 미룬 것은
    // 마지막 가공, 그새 다른 문서면 버림). 가공마다 「가공 k · 이름」이 줄에 쌓여 끌기를 멈춘 뒤까지 읽혔다. 깎는 자리(목표)·띠의 걸음 수와 이름은 곧바로
    const pick = (): void => {
      if (this.host.doc === d) this.host.selectMprOp(next! > 0 ? list[Math.min(next!, list.length) - 1]!.op : -1, false);
    };
    if (next !== null && list.length) {
      if (drag) calm(this, pick);
      else pick();
    }
    this.updateStatus();
    if (this.stepTab?.el.isConnected) this.fillSteps(this.stepTab);
    this.refreshStrip();
  }

  /** 판재를 깎아 보는 중이라 가공 하나씩 따라갈 수 있는지(← → 키) */
  get canStepOps(): boolean {
    return this.on && !!this.panel && !this.block && this.opSteps().length > 0;
  }

  /** 한 가공 앞·뒤로. 끝까지 보고 있으면(따라가기 전) 앞으로는 첫 가공부터, 뒤로는 마지막 가공 앞으로(G-code 한 이동씩과 같은 차례) */
  stepBy(delta: number): void {
    const n = this.opSteps().length;
    if (!n || !delta) return;
    const k = this.stepAt();
    this.setStep(k === null ? (delta > 0 ? Math.min(n, delta) : Math.max(0, n + delta)) : k + delta);
  }

  /** 3D 보기 아래 따라가기 띠: 켜져 있고 판재를 하나씩 따라가는 중이며 패널이 닫혔고 측정 중·읽는 중(덮개)이 아닐 때 */
  refreshStrip(): void {
    const show = this.canStepOps && this.step !== null && !(this.host.panelOpen?.() ?? false) && !(this.host.measuring?.() ?? false) && !(this.host.busy?.() ?? false);
    if (!show) {
      // 178차: ✕(하나씩 따라가기 끝내기)를 키보드로 눌러 띠가 숨으면 초점이 문서로 빠진다 — 띠 안이었을 때만 3D 보기로
      // (연 버튼이 도구 막대에 없다 — ←→로 다시 따라가는 곳). 초점이 띠 밖이면 그대로
      const s = this.stepStrip;
      if (s) {
        const had = document.activeElement;
        docLate().showStrip(this.host.viewer, s.el, false);
        if (s.el.contains(had)) this.host.viewer?.canvas.focus({ preventScroll: true });
      }
      return;
    }
    if (!this.stepStrip) {
      this.stepStrip = this.buildSteps(true);
      this.stepStrip.el.hidden = true;
      this.host.viewLayer.append(this.stepStrip.el);
      this.host.stripAdded?.(this.stepStrip.el);
    }
    docLate().showStrip(this.host.viewer, this.stepStrip.el, true);
    this.fillSteps(this.stepStrip);
  }

  /** 단추·막대(strip = 3D 보기 띠 — 재생 띠와 같은 꼴, ✕가 끝까지) */
  private buildSteps(strip: boolean): StepEls {
    const btn = (ic: IconName, label: string, run: () => void, text = ''): HTMLButtonElement => {
      const b = h('button', { class: `mb-btn${text ? '' : ' icon'}`, type: 'button', title: label, 'aria-label': label, html: `${icon(ic)}${text ? `<span>${text}</span>` : ''}` });
      // 279차: 이전·다음 가공은 걸음 버튼(walk — Enter를 누르고 있으면 되풀이마다 한 걸음, app.ts onKey). 처음으로·끝까지는 한 번
      if (ic.startsWith('step')) b.classList.add('walk');
      b.addEventListener('click', run);
      return b;
    };
    const count = h('span', { class: 'ss-count' });
    const name = h('span', { class: 'ss-name' });
    const first = btn('first', '처음으로(깎기 전)', () => this.setStep(0));
    const prev = btn('stepBack', '이전 가공', () => this.stepBy(-1));
    const next = btn('stepFwd', '다음 가공', () => this.stepBy(1));
    const all = strip ? btn('close', '하나씩 따라가기 끝내기(모든 가공)', () => this.setStep(null)) : btn('all', '모든 가공 깎기(끝까지)', () => this.setStep(null), '끝까지');
    const range = h('input', { type: 'range', min: 0, max: 1, step: 1, value: 1, 'aria-label': '깎은 가공 수' });
    // 276차: 누른 채 끄는 동안(누름부터 놓아 값이 정해질 때까지 — change)은 끌기(setStep drag — 지금 가공 고르기를 1초에 한 번), 키보드는 걸음마다 input·change라 그대로
    let drag = false;
    // 286차: 주 단추만 끌기(막대는 주 단추로만 움직인다) — 오른쪽 누름의 문맥 메뉴가 뗌을 삼키면(macOS·Linux) 깃발이 남아 다음 키 걸음이 끌기 꼴로 갔다
    range.addEventListener('pointerdown', (e) => (drag = !e.button));
    range.addEventListener('change', () => (drag = false));
    // 277차: 값 그대로 놓거나(같은 칸)·끌기가 취소되면 change가 오지 않아 깃발이 남아 다음 키 걸음의 첫 고르기가 1초 미뤄졌다 — 놓기·취소에서도 푼다
    // (놓은 뒤 미룬 고르기는 calm이 그대로 마지막 가공을 고른다. lostpointercapture는 두지 않는다 — 손가락·펜은 range가 붙잡아 놓기·취소가 늘 여기로 온 뒤에 오고,
    // 마우스는 포인터 붙잡기가 없어 오지 않는다(놓기는 브라우저의 range 끌기가 range로 준다))
    range.addEventListener('pointerup', () => (drag = false));
    range.addEventListener('pointercancel', () => (drag = false));
    range.addEventListener('input', () => this.setStep(Number(range.value), drag));
    const el = h(
      'div',
      { class: strip ? 'play-strip sim-steps' : 'sim-steps', role: 'group', 'aria-label': '가공 하나씩 따라가기', ...(strip ? { hidden: true } : {}) },
      h('div', { class: 'ps-info' }, count, name),
      h('div', { class: 'ps-acts' }, first, prev, next, all),
      range,
    );
    return { el, count, name, first, prev, next, all, range };
  }

  /** 가공 이름 칸(파일 글 — MPR 가공 이름 — 이면 번역하지 않는다) */
  private opName(label: string | FileText, cls?: string): HTMLElement {
    return typeof label === 'string' ? h('span', { class: cls }, label) : fileSpan(label.file, cls);
  }

  /** 단추·막대를 지금 자리로: "k / 걸음 수", 지금 가공(가공 번호 · 이름), 끝에서 막힌 단추 */
  private fillSteps(s: StepEls): void {
    const list = this.opSteps();
    const n = list.length;
    const k = this.stepAt() ?? n;
    s.count.textContent = `${fmtInt(k)} / ${fmtInt(n)}`;
    const op = k > 0 ? list[k - 1]?.op : undefined;
    const row = op !== undefined ? mprOps(this.host.doc?.scene ?? { name: '', units: 'mm', meshes: [], lines: [] }).find((o) => o.index === op) : undefined;
    if (this.step === null) s.name.replaceChildren(h('span', {}, '모든 가공'));
    else if (k === 0) s.name.replaceChildren(h('span', {}, '깎기 전'));
    // 가공 이름: MPR은 파일 글(번역하지 않는다), PGI·XML은 앱이 지은 이름
    else s.name.replaceChildren(h('span', {}, `가공 ${(op ?? 0) + 1}`), ...(row ? [' · ', this.opName(row.label ? opLabel(this.host.doc!, row) : MPR_KIND[row.kind] || row.kind)] : []));
    const had = document.activeElement;
    s.first.disabled = this.step === 0;
    s.prev.disabled = k === 0;
    // 모든 가공(따라가기 전)에서 다음 가공은 첫 가공부터 — → 키·G-code 재생 띠의 다음 이동과 같은 차례(stepBy)
    s.next.disabled = this.step !== null && k >= n;
    if (s.all.closest('.play-strip') === null) s.all.disabled = this.step === null;
    // 120차: 초점이 있던 버튼이 막히면(키보드로 누른 처음으로·끝까지, 끝에 닿은 이전·다음) HTML focus fixup이 초점을 문서로 옮겨 제자리를 잃는다 —
    // 반대쪽으로 가는 버튼으로 옮긴다(초점이 이 묶음 버튼에 없거나 막히지 않았으면 그대로)
    if (had instanceof HTMLButtonElement && had.disabled && [s.first, s.prev, s.next, s.all].includes(had)) {
      const to = had === s.next || had === s.all ? s.prev : s.next;
      if (!to.disabled) to.focus({ preventScroll: true });
    }
    s.range.max = String(n);
    s.range.value = String(k);
    // 342차: 값 글은 보이는 칸 글 그대로(fmtInt — 전에는 화면 「1,234 / 2,000」 ↔ 화면 낭독기 「1234 / 2000」)
    s.range.setAttribute('aria-valuetext', s.count.textContent!);
  }

  /** 판재: 시뮬레이션하지 않은 가공(까닭별 수와 가공 — 누르면 그 가공을 고른다), 꺼진 가공 수 */
  private renderSkipped(body: HTMLElement, src: PanelSimSource): void {
    if (!src.skipped.length && !src.disabled) return;
    const sec = h('section', { class: 'prop-group' }, h('h3', {}, `시뮬레이션하지 않은 가공 ${fmtInt(src.skipped.length)}개`));
    const byCode = new Map<PanelSkipCode, PanelSimSkip[]>();
    for (const s of src.skipped) byCode.set(s.code, [...(byCode.get(s.code) ?? []), s]);
    for (const code of Object.keys(PANEL_SKIP_TEXT) as PanelSkipCode[]) {
      const list = byCode.get(code);
      if (!list) continue;
      // 163차: 까닭 머리는 그 밑 가공 목록의 제목 — 굵은 글 모양만이 아니라 제목 요소로(묶음 제목 h3 밑 단계 4 — 화면 읽기의 제목 이동·목록에 든다, WCAG 1.3.1)
      sec.append(h('h4', { class: 'sim-skip-head' }, h('b', {}, PANEL_SKIP_TEXT[code]), ' ', h('span', { class: 'dim' }, `${fmtInt(list.length)}개`)));
      const li = (i: number): HTMLElement => {
        const s = list[i]!;
        const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 그 가공을 고릅니다' }, h('span', { class: 'ln' }, `가공 ${s.op + 1}`), this.opName(this.host.doc?.kind === 'mpr' ? { file: s.label } : s.label, 'msg'));
        b.addEventListener('click', () => this.host.selectMprOp(s.op, true));
        return h('li', {}, b);
      };
      // 520차: 50개 밖은 「그 밖 N개는 가공 탭에서」였는데 가공 탭에는 까닭이 없어 어느 가공인지 알 수 없었다 — 이 목록에서 끝까지
      for (const el of docLate().moreList(this.host.doc!, code, h('ul', { class: 'warn-list' }), list.length, 50, li)) if (el) sec.append(el);
    }
    if (src.disabled) sec.append(h('p', { class: 'hint' }, `꺼진 가공 ${fmtInt(src.disabled)}개는 깎지 않습니다.`));
    body.append(sec);
  }

  /** 619차: 날 수를 바꾼다(기억). 깎은 모양은 그대로라 다시 셈하지 않는다 */
  private setTeeth(r: SimToolRow, n: number | null): void {
    const k = r.key ?? String(r.number);
    const was = this.userTools;
    this.userTools = { ...was, [k]: { ...(plain(was[k]) ? was[k] : {}), teeth: n ?? undefined } };
    saveValue(TOOLS_KEY, this.userTools, was, () => readJson(TOOLS_KEY, {}));
    this.rows = this.rows.map((x) => (x.number === r.number ? { ...x, teeth: n ?? x.file.teeth ?? 0 } : x));
    redrawTab(this.host, this);
  }

  /** 공구 하나를 바꾼다(기억 — 판재 공구는 'panel:', 이름으로 부른 공구는 'name:' 열쇠로 — 124차 simToolRows) */
  private setTool(r: SimToolRow, patch: Partial<SimTool>): void {
    const k = r.key ?? String(r.number);
    const was = this.userTools;
    // 287차: 칸 묶음인 공구만 펼친다 — 저장소의 망가진 공구(글·배열)를 펼치면 글자·차례 칸({"0":"j",…})이 생겨 그대로 다시 썼다
    this.userTools = { ...was, [k]: { ...(plain(was[k]) ? was[k] : {}), ...patch } };
    // 252차: 기억은 바꾼 공구·칸만(다른 탭이 그 사이 바꾼 공구를 지우지 않게). 277차: 못 쓰면 다음 쓰기에 함께·한 번 알림(saveValue)
    saveValue(TOOLS_KEY, this.userTools, was, () => readJson(TOOLS_KEY, {}));
    this.retool();
  }

  /**
   * 273차(같은 앱 두 탭): 다른 탭이 바꾼 공구 표·보기 설정을 따라간다(앱의 storage 듣개가 그 열쇠로 부른다) — 이 탭에서 바꿀 때와 같은 길로 다시 정하고 다시 계산.
   * 277차: 보기 설정은 따라가기만 하고 쓰지 않는다(keep) — 전에는 걸러 읽은 값을 다시 써, 다른 판 탭이 쓴 이 판이 모르는 값(해상도·칸)을 덮었다
   */
  reread(key: string | null): void {
    if (key === TOOLS_KEY) {
      this.userTools = readJson<SimToolTable>(TOOLS_KEY, {});
      this.retool();
    } else if (key === PREF_KEY) this.setOptions(readPrefs(), true);
    else if (key === CUT_LIMITS) {
      forgetLimits();
      if (this.on) redrawTab(this.host, this, true);
    }
  }

  /** 공구 표를 다시 정하고 다시 계산 */
  private retool(): void {
    this.key = null;
    const d = this.host.doc;
    const was = d?.nc?.timeline;
    if (d) this.prepare(d);
    if (d?.nc && d.nc.timeline !== was) docLate().timeSaid(this.host, d);
    if (this.on) this.start();
    redrawTab(this.host, this);
  }
}
