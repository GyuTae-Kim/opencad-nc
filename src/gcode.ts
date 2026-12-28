/**
 * G-code(ISO 6983 / RS-274 계열) 해석기 — 블록을 읽고 모달 상태 기계로 실행해 이동 목록을 만든다.
 *
 * 블록 읽기: N 번호, 주석 `( )`·`;`, 블록 건너뛰기 `/`, `%`, 대소문자, 공백 없는 꼴(`G01X10Y5`).
 * 흔한 줄은 바이트에서 바로 읽고(빠른 길), `#`·`[`·`=`·낱말(IF·WHILE·GOTO·o-코드)이 있는 줄만 글로 바꿔 읽는다.
 *
 * 지원: G0 G1 G2 G3(IJK·R·나선·완전한 원·LinuxCNC P 바퀴 수) G5·G5.1(LinuxCNC 스플라인) G5.2/G5.3(LinuxCNC NURBS) G4 G10(L2/L20 좌표계 값) G17 G18 G19 G20 G21
 * G28 G30 G40 G41 G42 G43 G44 G49 G52 G53 G54~G59(G54.1 P·G59.1~3) G61 G64 G73 G74 G76 G80~G89 G90 G91
 * G90.1 G91.1 G92(.1/.2) G93 G94 G95 G98 G99, T M6 M3 M4 M5 M7 M8 M9 M0 M1 M2 M30 M98 M99 M97 G65,
 * 변수(#n, #[식], #<이름>)·식, Fanuc IF/GOTO/WHILE/DO/END, LinuxCNC o-코드(sub/call/if/while/do/repeat).
 * 좌표계 오프셋 값은 프로그램 안 G10이나 선택 사항으로 주어진 것만 알고, 모르면 0으로 본다(경고).
 *
 * 좌표 변환: G68/G69 회전(Mach3는 G68 A·B = 중심), G51/G50 배율(Fanuc: X·Y·Z 중심 + P 또는 I·J·K, Mach3: 축별 배율),
 * G51.1/G50.1 거울, LinuxCNC G10 L2 R(좌표계 회전). 변환은 프로그램 좌표에 거울 → 배율 → 회전 차례로 건다.
 * 반경 보정: G41/G42(D 번호 → 선택 공구 표·G10 L12/L13(Fanuc)·G10 L1 R(LinuxCNC·Mach3)·공구 주석 지름), G41.1/G42.1 D 지름.
 * 선반 모드는 공구 방향도 기록한다(G41.1/G42.1 L·공구 표·LinuxCNC G10 L1 Q, 없으면 앱 선반 공구 표 — 노즈 반지름도 파일에 없으면 그 표).
 * 프로그램 경로는 그대로 두고 구간만 기록한다(NcProgram.compRuns → comp.ts가 공구 중심·선반 가상 공구 끝 경로를 계산).
 * 선택: 선반 모드(lathe — G18, X 지름/반지름 G7/G8, U·W 증분, G96/G97, G90/G92/G94 단순 사이클, G70~G76 복합 사이클,
 * Fanuc G 코드 체계 B·C는 latheSysCode가 A 체계 코드로 바꿔 읽음, LinuxCNC G70·G71·G72(.1·.2)는 o-코드 윤곽 Q — lathe-g7x.ts),
 * 회전축 감기(rotary — A·B·C를 축 둘레로 감아 공구 끝 경로).
 */
import { affinePlane, applyAffine, composeAffine, diagAbout, invertAffine, planeFrame, rotAbout, rotAxis, translateAffine, ZERO3, type Affine } from './affine';
import { arcPoints } from './bounds';
import type { ReachPass } from './reach';
import { BAD_BLOCK, CODE_DWELL, CODE_M, CODE_T, ENDLESS, HOLE_F, HOLE_FEED, HOLE_HIGH, HOLE_RAPID, NOT_FOUND, NO_VALUE, POCKET, STEP_CTRL, STEP_CYCLE, STEP_INC, STEP_SET, SYSTEM, StepLog, TURN_CCW, TURN_CW, TURN_FEED, TURN_RAPID, TURN_THREAD } from './steps';
import { ExprError, GExpr, type GVarRef } from './expr';
import { NcEmitter, type CompTip, type NcCarry, type NcEnd } from './emitter';
import {
  BREAK_STOP,
  BREAK_WCS,
  FLAG_CYCLE,
  FLAG_MACHINE,
  JOB_FILE_MARK,
  jobMarkName,
  MODAL_CSS,
  MODAL_INC,
  MODAL_POLAR,
  MODAL_XF,
  MOVE_DRILL,
  MOVE_FEED,
  MOVE_RAPID,
  PLANE_AXES,
  fanucTip,
  toolInfoFromComment,
  type NcDialect,
  type NcMachineOptions,
  type NcPlane,
  type NcProgram,
  type NcRotaryOptions,
  type NcSeat,
} from './model';
import { G7X_MAX_LEVELS, G7X_MAX_RUNS, g71Type2, g7xCorners, g7xCross, g7xLine, g7xMonotonic, g7xOffset, g7xPolyline, g7xRidge, g7xRough, g7xSide, g7xSplit, polyMonotonic, type G7xCorner, type G7xEl } from './lathe-g7x';
import { seatNotesIn, seatTable, type SeatTable } from './seat-note';
import { ownTools, placed } from './seats';
import { slArea, slAt, slContains, slLoopDist, slNearestIn, slOffset, slRegion, slReverse, slStartNear, type SlEl, type SlLoop } from './sl';
import { decodeRange, detectionHead, lineRange, makeSource, sourceLine, type NcSource } from './text';

export interface GcodeOptions {
  /** 585차: 차례로 돌리는 프로그램 가운데 하나(chain.ts) — 판별할 글과 앞 프로그램이 끝난 상태 */
  carry?: NcCarry;
  /** 596차: 이 줄에서 시작하는 프로그램을 읽는다(NcBreaks.next의 줄). 앞 프로그램을 먼저 읽어 그 끝을 이어받는다(index.ts parseNcFile) */
  from?: number;
  /** 프로그램 이름(보통 파일 이름) */
  name?: string;
  /** 방언(기본 'auto' — 글에서 판별) */
  dialect?: NcDialect | 'auto';
  /** 단위 코드(G20/G21)가 없을 때의 단위(기본 mm) */
  units?: 'mm' | 'inch';
  /** 급속 속도(표시 단위/분, 기본 mm 10000 · inch 400) — 시간 계산용 */
  rapidFeed?: number;
  /** '/' 블록을 건너뛸지(기본 false: 블록 건너뛰기 스위치 꺼짐 = 실행) */
  blockDelete?: boolean;
  /** 이동 수 한도(기본 800만) */
  maxMoves?: number;
  /** 실행 블록 수 한도(기본 max(줄 수 × 20, 500만)) — 끝없는 반복 막기 */
  maxBlocks?: number;
  /** 시작 위치(주면 첫 이동부터 그린다. 없으면 처음 지정되는 좌표부터) */
  initialPosition?: [number, number, number];
  /** G28·G30 기준점(표시 좌표). 없고 machineOffset도 없으면 공구 축만 안전 높이(추정)로 옮긴다 */
  homePosition?: [number, number, number];
  /**
   * 첫 작업 좌표계 원점의 기계 좌표(표시 단위). 주면 G53 값과 G28·G30 기준점(referencePoint)을 실제 위치로 그린다.
   * 없으면 기계 좌표 쪽 이동은 공구 축을 "안전 높이"(경로 맨 위 + 여유)로 그리고 FLAG_MACHINE_EST를 단다
   */
  machineOffset?: [number, number, number];
  /** G28 기준점의 기계 좌표(machineOffset과 함께, 기본 0,0,0) */
  referencePoint?: [number, number, number];
  /** IJK를 절대값으로 볼지(G90.1 기본, 일부 Mach3 설정) */
  arcCenterAbsolute?: boolean;
  /** 작업 좌표계 오프셋(기계 좌표, 표시 단위). 키: 'G54'…'G59', 'G54.1P1'… */
  workOffsets?: Record<string, [number, number, number]>;
  /**
   * 645차: 작업 좌표계마다의 원점이 한 자리에서 얼마나 떨어졌는지(표시 단위, 모르는 축은 null. 키는 경고 글의 이름 — 'G55' · 'G54.1 P1' · 'G59.1' · 'G505').
   * 없으면 머리의 `(SEAT …)`(seat-note.ts)에서 읽고, false면 읽지 않는다(값을 모르는 좌표계는 기준과 같은 원점). 글이 G10 등으로 적은 값이 먼저다.
   * 좌표계끼리의 거리일 뿐이라 기계 좌표(G53 · G28)에는 쓰지 않는다
   */
  seats?: SeatTable | false;
  /** G83 되돌아 들어갈 때 남기는 틈·G73 물러나는 양(표시 단위, 기본 mm 0.5 · inch 0.02) */
  peckClearance?: number;
  /**
   * 반경 보정용 공구 표(표시 단위). 키 = D 번호(LinuxCNC는 공구 번호). 선반 모드에서 radius·diameter는 노즈 반지름·지름이고,
   * orientation은 LinuxCNC 공구 방향(0~9 — 1~8이면 보정 경로를 가상 공구 끝으로, 9는 노즈 중심)
   */
  toolTable?: Record<number, { diameter?: number; radius?: number; orientation?: number }>;
  /**
   * 선반 모드(기본 false). true면 G18 평면, X를 지름으로(LinuxCNC·GRBL은 G7 전까지 반지름), U·W 증분(Fanuc 계열),
   * G90/G92/G94·G70~G76 선반 사이클로 읽고, 경로는 XZ 단면(X = 반지름)으로 만든다. 'auto'면 글 앞부분으로 판별
   */
  lathe?: boolean | 'auto';
  /** 선반 모드에서 처음부터 X를 지름으로 볼지(기본: LinuxCNC·GRBL은 반지름, 그 밖은 지름) */
  latheDiameter?: boolean;
  /**
   * Fanuc 계열 선반의 G 코드 체계(기본 'auto' — 글로 판별, 정할 수 없으면 A). A: G90/G92/G94 단순 사이클·U/W 증분·G98/G99 이송 단위,
   * B: G77/G78/G79 단순 사이클·G90/G91 절대/증분·G94/G95 이송 단위·G98/G99 복귀 높이·G92 좌표 설정,
   * C: B에 더해 G20/G21/G24 단순 사이클·G70/G71 inch/mm·G72~G78 복합 사이클(A의 G70~G76)
   */
  latheSystem?: 'A' | 'B' | 'C' | 'auto';
  /** 회전축 감기(기본 꺼짐 — A·B·C는 무시하고 경고). true면 A→X, B→Y, C→Z 축 둘레 */
  rotary?: boolean | NcRotaryOptions;
  /** 회전축 낱말을 NcProgram.turns에 적기(기본 false — 576차) */
  turns?: boolean;
  /** 돈 블록의 차례를 NcProgram.steps에 적기(기본 false — 627차. 629차부터 선반도) */
  steps?: boolean;
  /** 630차: 끝난 프로그램을 끝난 상태에서 한 번 더 돌린다(합친 파일을 되풀이해 돌려도 같은지 — again.ts) */
  again?: boolean;
  /**
   * 소수점 없는 좌표 값을 최소 입력 단위로(Fanuc 매개변수 3401#0 DPI = 0 꼴, 기본 false): X·Y·Z·U·V·W·I·J·K·R·Q는
   * mm 0.001·inch 0.0001, A·B·C는 0.001도. 끄면 소수점 없는 큰 좌표가 많을 때 notices에 'integer-units'를 단다
   */
  integerUnits?: boolean;
  /**
   * 644차: Mach3/Mach4의 소수점 없는 휴지(`G4 P2` · 사이클의 P)가 1/1000초인가. 없으면 머리의 이름으로 읽고(Mach4만 적혔으면 1/1000초, Mach3만이면 초),
   * 이름으로 가를 수 없으면 초로 읽고 묻는다(NcNotice 'mach-dwell')
   */
  machMilli?: boolean;
  /** 공구 길이 보정 H·반경 보정 D 번호가 공구 번호와 다르면 경고(기본 true) */
  checkToolNumbers?: boolean;
  /**
   * 기계·읽기 설정(mm 기준, 앱 설정): 급속 속도·공구 교환 시간·도그레그 급속·축별 허용 범위, 기계 오프셋·기준점.
   * 프로그램 단위가 inch면 바꿔 쓴다. rapidFeed·machineOffset·referencePoint를 따로 주면 그쪽이 먼저
   */
  machine?: NcMachineOptions;
  /** 618차: 기계의 범위를 본다(reach.ts) — 자리가 화면 좌표가 아니라 기계 좌표가 된다 */
  reach?: ReachPass;
}

/** 618차: 기계 좌표 자체를 기준 좌표계로 쓸 때의 번호와, Sinumerik G500(설정 원점 끔)의 번호 */
const REACH_BASE = -99;
export const WCS_OFF = 5000;

/** 소수점 없으면 최소 입력 단위로 읽는 낱말(X Y Z U V W I J K R Q A B C) */
const INT_LETTERS = [23, 24, 25, 20, 21, 22, 8, 9, 10, 17, 16, 0, 1, 2];

// ───────────────────────── 블록 ─────────────────────────

const A = 65;
const LX = 23,
  LY = 24,
  LZ = 25,
  LI = 8,
  LJ = 9,
  LK = 10,
  LR = 17,
  LP = 15,
  LQ = 16,
  LL = 11,
  LF = 5,
  LS = 18,
  LT = 19,
  LO = 14,
  LN = 13,
  LD = 3,
  LH = 7,
  LU = 20,
  LV = 21,
  LW = 22,
  LA = 0,
  LB = 1,
  LC = 2,
  LE = 4;
const AXIS_LETTER = [LX, LY, LZ];
const OFFSET_LETTER = [LI, LJ, LK];

type Ctrl =
  | { k: 'goto'; n: number | undefined; name?: string } // 462차: 번호가 빈 변수면 undefined(0으로 바꾸지 않음 — 실행 칸이 알리고 멈춤). 532차: name = Okuma 글자 블록 이름(GOTO NEND)
  | { k: 'while'; ok: boolean; m: number }
  | { k: 'end'; m: number }
  | { k: 'do'; m: number }
  | { k: 'o'; label: string; kw: string; val: number | undefined; args: number[] }
  // 530차: Okuma OSP 부프로그램 부르기 CALL O이름 Q되풀이와 부프로그램 끝 RTS. 532차: reps = 실행 수(Q + 1), args = 인수(LA=1 — 부르는 쪽에서 셈한 값).
  // 533차: modal = MODIN(모달 부르기 — MODOUT까지 이동 블록마다)
  | { k: 'call'; name: string; reps: number; args: [GVarRef, number | undefined][]; modal?: boolean }
  | { k: 'rts' }
  | { k: 'modout' };

export class Block {
  has = new Uint8Array(26);
  val = new Float64Array(26);
  dot = new Uint8Array(26);
  g = new Int32Array(24);
  gCount = 0;
  m = new Int32Array(12);
  mCount = 0;
  comments: string[] = [];
  /** 522차: 블록 끝의 `,R`(둥글리기 반지름)·`,C`(모서리에서 자르는 길이) — 값과 소수점이 있었는지 */
  corner: { r: boolean; v: number; dot: boolean } | null = null;
  /** 543차: LinuxCNC 주축 고르기 `$n`의 n(없으면 NaN — 주축 0) */
  spindleSel = NaN;
  /** 546차: 줄 첫 Siemens 시스템 변수 대입(`$A_OUT[1]=1`)의 변수 이름 — 읽지 않고 알린다(없으면 '') */
  sysVar = '';
  blockDelete = false;
  percent = false;
  /** 571차: GRBL 조그 `$J=…` 줄(jogBlock) */
  jog = false;
  words = 0;
  /** 569차: G65·G66·G66.1 블록의 G 뒤 낱말 차례 [글자, 값, 소수점, …] — 인수 지정 II(되풀이한 I·J·K)와 M 인수(macroArgs). 다른 블록은 비어 있다 */
  args: number[] = [];
  private macro = false;
  assigns: [GVarRef, number | undefined][] = [];
  ctrl: Ctrl | null = null;
  // ── Siemens 꼴(siemens.ts가 채운다. G-code 해석은 늘 0·null) ──
  /** 축별 절대(AC)·증분(IC) 덮어쓰기 비트(1 x, 2 y, 4 z) */
  axAbs = 0;
  axInc = 0;
  /** 원호 중심 I·J·K 절대(AC) 비트(1 I, 2 J, 4 K) */
  cAbs = 0;
  /** 557차: 식이 모르는 원점 변수(#5221~)를 읽은 낱말(글자 비트 — `G10 L2 P1 Z[#5223-5.]`) */
  unsure = 0;
  /** 627차: 변수나 식으로 적은 P(소수점이 있는지 글로는 모른다 — dwellSeconds) */
  loose = false;
  /** 낱말이 아닌 것만 있는 줄(빈 줄·주석) */
  reset(): void {
    this.has.fill(0);
    this.gCount = 0;
    this.mCount = 0;
    if (this.comments.length) this.comments = [];
    this.corner = null;
    this.spindleSel = NaN;
    this.sysVar = '';
    this.blockDelete = false;
    this.percent = false;
    this.jog = false;
    this.words = 0;
    if (this.macro) this.args = [];
    this.macro = false;
    if (this.assigns.length) this.assigns = [];
    this.ctrl = null;
    this.axAbs = this.axInc = this.cAbs = this.unsure = 0;
    this.loose = false;
  }
  set(letter: number, v: number, dot: boolean): void {
    if (this.macro) this.args.push(letter, v, dot ? 1 : 0);
    if (letter === 6) {
      if (v === 65 || v === 66 || v === 66.1) this.macro = true;
      if (this.gCount < this.g.length) this.g[this.gCount++] = Math.round(v * 10);
    } else if (letter === 12) {
      if (this.mCount < this.m.length) this.m[this.mCount++] = Math.round(v);
    } else {
      this.has[letter] = 1;
      this.val[letter] = v;
      this.dot[letter] = dot ? 1 : 0;
    }
    this.words++;
  }
  hasG(code: number): boolean {
    for (let i = 0; i < this.gCount; i++) if (this.g[i] === code) return true;
    return false;
  }
  hasM(code: number): boolean {
    for (let i = 0; i < this.mCount; i++) if (this.m[i] === code) return true;
    return false;
  }
}

const POW10 = [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15];

const blank = (c: number | undefined): boolean => c === 32 || c === 9;

/**
 * 522차: 블록 머리 — 빈칸·건너뛰기 표시(`/`, 스위치 번호가 붙은 `/1`~`/9`)·블록 번호 N을 읽는다. 실행(parseFast)과 줄 번호·프로그램 번호·o-코드를 찾는 자리가
 * 이 규칙 하나를 쓴다. 전에는 찾는 쪽이 `/`만 지나고 `/1`의 1을 지나지 못해 `/1 N99`로 가는 GOTO·G71 P Q·M97이 「블록이 없음」으로 멈췄고, 프로그램 번호·o-코드는 앞에
 * `/`나 N이 있으면 찾지 못했다(`N5 o1 repeat [3]`이 알림 없이 한 번만 돎). [N 값(없으면 -1), N 자리, 그 뒤 낱말 자리]
 */
function blockHead(b: Uint8Array, k: number, e: number): [n: number, at: number, next: number] {
  while (k < e && blank(b[k])) k++;
  if (k < e && b[k] === 47) {
    k++;
    if (k < e && b[k]! >= 49 && b[k]! <= 57) k++;
    while (k < e && blank(b[k])) k++;
  }
  if (b[k] !== 78 && b[k] !== 110) return [-1, k, k];
  let j = k + 1;
  while (j < e && blank(b[j])) j++;
  const d0 = j;
  let n = 0;
  while (j < e && b[j]! >= 48 && b[j]! <= 57) n = n * 10 + (b[j++]! - 48);
  if (j === d0) return [-1, k, k];
  const at = k;
  while (j < e && blank(b[j])) j++;
  return [n, at, j];
}

/**
 * 빠른 길: 바이트에서 바로 낱말을 읽는다. 식·변수·낱말 연산이 있으면 false(글로 다시 읽는다).
 * 주석 글은 cb로 돌려준다.
 */
function parseFast(b: Uint8Array, s: number, e: number, blk: Block, onComment: (cs: number, ce: number) => void): boolean {
  let i = s;
  while (i < e && (b[i] === 32 || b[i] === 9)) i++;
  if (i < e && b[i] === 47) {
    // 블록 건너뛰기 / (Fanuc /1~/9 스위치 번호 포함)
    blk.blockDelete = true;
    i = blockHead(b, i, e)[1];
  }
  if (i < e && b[i] === 37) {
    // '%' 줄
    let j = i + 1;
    while (j < e && (b[j] === 32 || b[j] === 9)) j++;
    if (j >= e || b[j] === 40 || b[j] === 59) {
      blk.percent = true;
      return true;
    }
  }
  while (i < e) {
    let c = b[i]!;
    if (c === 32 || c === 9 || c === 13) {
      i++;
      continue;
    }
    if (c === 40) {
      // ( 주석 ) — 안에 괄호가 있어도 짝을 맞춘다
      let j = i + 1;
      let depth = 1;
      while (j < e) {
        if (b[j] === 40) depth++;
        else if (b[j] === 41 && --depth === 0) break;
        j++;
      }
      onComment(i + 1, j);
      i = j + 1;
      continue;
    }
    if (c === 59) {
      onComment(i + 1, e);
      return true;
    }
    if (c >= 97 && c <= 122) c -= 32;
    else if (c === 58) c = 79; // ':' 프로그램 번호 = O
    if (c < 65 || c > 90) {
      if (c === 37) return true; // 줄 끝의 %
      return false;
    }
    const letter = c - A;
    i++;
    while (i < e && (b[i] === 32 || b[i] === 9)) i++;
    // 수
    let neg = false;
    let d = b[i];
    if (d === 45 || d === 43) {
      neg = d === 45;
      i++;
      while (i < e && (b[i] === 32 || b[i] === 9)) i++;
      d = b[i];
    }
    const n0 = i;
    let mant = 0;
    let digits = 0;
    let dec = -1;
    while (i < e) {
      d = b[i]!;
      if (d >= 48 && d <= 57) {
        mant = mant * 10 + (d - 48);
        digits++;
        if (dec >= 0) dec++;
        i++;
      } else if (d === 46 && dec < 0) {
        dec = 0;
        i++;
      } else break;
    }
    if (digits === 0) return false; // 글자 뒤에 수가 없다(낱말·식)
    let v: number;
    if (digits > 15) v = parseFloat(String.fromCharCode(...b.subarray(n0, Math.min(i, n0 + 64))));
    else v = dec > 0 ? mant / POW10[dec]! : mant;
    blk.set(letter, neg ? -v : v, dec >= 0);
  }
  return true;
}

/** 느린 길에서 쓰는 변수 저장소 연결 */
interface SlowEnv {
  get(ref: GVarRef): number | undefined;
  has?(ref: GVarRef): boolean;
  readonly fanucRounding?: boolean;
  /** 532차: Okuma OSP 프로그램(looksOkuma) — 변수 이름·글자 블록 이름을 읽는다(okumaNames) */
  readonly okuma?: boolean;
  /** 543차: LinuxCNC 방언 — 주축 고르기 낱말 `$n`을 읽는다(Block.spindleSel) */
  readonly linuxcnc?: boolean;
  /** 557차: 식이 모르는 원점 변수를 읽으면 켜진다(Block.unsure) */
  zeroUnsure: boolean;
  /** 627차: 낱말마다의 값을 적을 데(steps.ts NcSteps.words) */
  said?: number[] | null;
}

/** 소수점 없는 수 낱말 값(부호 + 숫자, 뒤에 숫자·소수점이 더 없음) — lastIndex에서 맞춘다 */
const INT_LITERAL = /[-+]?\d+(?![\d.])/y;

const O_KEYWORDS = ['ENDSUB', 'SUB', 'CALL', 'RETURN', 'ELSEIF', 'ELSE', 'ENDIF', 'IF', 'ENDWHILE', 'WHILE', 'DO', 'ENDREPEAT', 'REPEAT', 'BREAK', 'CONTINUE'];

/** 주석을 떼고 대문자·공백 없는 글로 */
function splitComments(text: string, comments: string[] | null): string {
  let code = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i]!;
    if (c === '(') {
      let j = i + 1;
      let depth = 1;
      while (j < n) {
        if (text[j] === '(') depth++;
        else if (text[j] === ')' && --depth === 0) break;
        j++;
      }
      if (comments) comments.push(text.slice(i + 1, j));
      i = j + 1;
      continue;
    }
    if (c === ';') {
      if (comments) comments.push(text.slice(i + 1));
      break;
    }
    if (c !== ' ' && c !== '\t' && c !== '\r') code += c;
    i++;
  }
  return code.toUpperCase();
}

/** 532차: Okuma 이름 바꾸기에서 변수로 보지 않는 낱말 — 식 함수·비교·논리 연산·제어 낱말(Fanuc 꼴로 붙여 쓴 GOTO5·DO1·END1·LT10도) */
const OKUMA_WORD =
  /^(?:A?SIN|A?COS|A?TAN|ATAN2|ARC(?:SIN|COS|TAN)|SQRT?|SQ|ABS|EXP|LN|LOG(?:10)?|D?ROUND|D?FIX|D?FUP|INT|TRUNC|FLOOR|CEIL|FRAC|SIGN?|SGN|NEG|MOD|BIN|BCD|EXISTS|AND|X?OR|EOR|NOT|EQ|NE|GT|GE|LT|LE|IF|THEN|GOTO|WHILE|DO|END|CALL|RTS|MODIN|MODOUT|NLAP|MSG)\d*$/;

/**
 * 532차: Okuma OSP 변수를 Fanuc 꼴 이름 변수로 바꿔 쓴다 — 공통 변수 VC1(밀링)·V1(선반)은 `#<_VC1>`(모든 부르기가 함께 쓰는 값), 지역 변수(두 글자로 시작하는 이름
 * LA·XDIM1)는 `#<LA>`(부르기마다 따로 — CALL의 인수가 채움). 줄 머리의 글자 블록 이름(NAL06 — 뒤가 `=`가 아니면)은 뺀다(findLabel이 따로 찾음).
 * 빈칸을 빼기 전에 바꾼다 — 빈칸이 이름의 끝이다(`X=XDIM1 F.01`). 그대로 두는 것: 한 글자 낱말(G1·X10), V 뒤 글자인 시스템 변수(VZOFZ — 그대로 읽을 수 없는 블록),
 * 줄 머리·GOTO·CALL·MODIN·IF의 `]` 뒤에서 N·O로 시작하는 블록·프로그램 이름(GOTO NEND·CALL OSUB1 — 뒤가 `=`면 지역 변수 대입), 함수·연산·제어 낱말(OKUMA_WORD),
 * 붙여 쓴 부르기(CALLO1000Q2), 주석·따옴표 글·`#<…>`.
 * G80~G83이 든 줄의 머리 이름(`NLAP1 G81`)도 그대로 둔다 — 선반 LAP(G85 NLAP1 — 읽지 않음)의 윤곽 표지라 이름을 빼면 드릴 사이클로 읽힌다(전과 같이 읽을 수 없는 블록).
 * 근거: hartwiginc 「Do you have variables in your manufacturing operation?」(VC10=VC10+1, 선반은 V10, XDIM1=1.0, G0 X=XDIM1, G1 Z=-ZDIM1 F.010, GOTO NEND,
 * IF [VORD[00023]EQ 1] NAL06 — 지역 변수 이름은 앞 두 글자가 영문), ICAM 「Okuma Pre-Processor Syntax」(VC1=5, LA=5, CALL O1 Q2 LA=1 LB=LB, IF [VC1 LT 5] N100)
 */
function okumaNames(text: string): string {
  let out = '';
  let i = 0;
  let head = true;
  /** 앞 낱말(이름이면 대문자 글, 아니면 그 글자) — N·O 이름이 블록·프로그램 이름인 자리(GOTO·CALL·MODIN·IF의 `]` 뒤)를 가린다 */
  let prev = '';
  const n = text.length;
  while (i < n) {
    const c = text[i]!;
    if (c === '(' || c === ';' || c === "'" || (c === '#' && text[i + 1] === '<')) {
      const close = c === '(' ? ')' : c === "'" ? "'" : c === '#' ? '>' : '';
      const e = close ? text.indexOf(close, i + 1) : -1;
      const j = e < 0 ? n : e + 1;
      out += text.slice(i, j);
      if (c !== '(') prev = c;
      i = j;
      continue;
    }
    if (!/[A-Za-z]/.test(c)) {
      if (!(c === ' ' || c === '\t' || (c === '/' && head) || (/[0-9]/.test(c) && head && text[i - 1] === '/'))) head = false;
      if (c !== ' ' && c !== '\t') prev = c;
      out += c;
      i++;
      continue;
    }
    let j = i + 1;
    while (j < n && /[A-Za-z0-9_]/.test(text[j]!)) j++;
    const w = text.slice(i, j).toUpperCase();
    let k = j;
    while (text[k] === ' ' || text[k] === '\t') k++;
    const assign = text[k] === '=';
    const label = (w[0] === 'N' || w[0] === 'O') && !assign && (head || prev === ']' || prev === 'GOTO' || prev === 'CALL' || prev === 'MODIN');
    // 533차: 작업 원점 시스템 변수 VZOFX·VZOFY·VZOFZ는 `#<_VZOFZ>`(지금 좌표계)·`#<_VZOFZ[2]>`(2번 — G15 H2)로(okumaZero). 번호가 식이면 그대로(읽을 수 없는 블록)
    const zo = /^VZOF[XYZ]$/.test(w) ? /^[ \t]*\[[ \t]*(0*[1-9]\d*)[ \t]*\]|^(?![ \t]*\[)/.exec(text.slice(j)) : null;
    if (zo) {
      out += `#<_${w}${zo[1] ? `[${+zo[1]}]` : ''}>`;
      j += zo[0].length;
    } else if (/^V(?:C)?\d+$/.test(w)) out += `#<_${w}>`;
    else if (label && head && /^N[A-Z]/.test(w) && !/G\s*0*8[0-3](?![\d.])/i.test(stripParenComments(text.slice(j)))) out += '';
    else if (label || w.length < 2 || /^[A-Z][^A-Z]/.test(w) || w[0] === 'V' || OKUMA_WORD.test(w) || /^(?:CALL|MODIN)O/.test(w)) out += text.slice(i, j);
    else out += `#<${w}>`;
    head = false;
    prev = w;
    i = j;
  }
  return out;
}

/**
 * 느린 길: 식·변수·제어 낱말이 있는 줄. 식은 읽을 때 바로 계산한다(반복마다 다시 읽는다).
 * 실패하면 ExprError.
 */
function parseSlow(text: string, blk: Block, env: SlowEnv): void {
  if (env.okuma) text = okumaNames(text);
  let code = splitComments(text, blk.comments);
  if (code.startsWith('/')) {
    blk.blockDelete = true;
    code = code.slice(/^\/[1-9]/.test(code) ? 2 : 1);
  }
  if (code.startsWith(':')) code = 'O' + code.slice(1);
  // 546차: Siemens 시스템 변수 대입($ + 글자 한둘 + _ — 542차 표지 꼴, GRBL 명령에는 없는 꼴)은 O 번호 줄·o-코드 표지로 Fanuc·LinuxCNC로 읽힌 글에서도
  // Siemens 해석기처럼 읽지 않고 「시스템 변수 … 대입은 무시함」으로 알린다(exec). 전에는 줄 첫 $면 GRBL 명령처럼 말없이 건너뛰고(출력·타이머 대입이 빠진 줄 모름),
  // 블록 번호가 앞에 있으면 「읽을 수 없는 블록 — 알 수 없는 글자 '$'」였다
  const sysVar = /^(?:N\d+)?(\$\$?[A-Z]{1,2}_[A-Z][A-Z0-9_]*)(?:\[[^\]]*\])?=/.exec(code);
  if (sysVar) {
    blk.sysVar = sysVar[1]!;
    return;
  }
  // 571차: GRBL 조그 `$J=X10 F500`은 G1처럼 움직인다(jogBlock — 이동 꼴·G90/G91·단위·F는 그 줄에만). 전에는 말없이 빠져 뒤의 한 축 이동이 다른 자리에서 나갔다
  if (/^\$J=/.test(code)) {
    code = code.slice(3);
    blk.jog = true;
  }
  // GRBL 설정·명령($H, $X 등)은 이동이 아니다. 544차: LinuxCNC의 줄 첫 주축 고르기 `$0 M3 S1000`(LINUXCNC_SPINDLE)은 읽는다 — 전에는 줄째 말없이 빠졌다
  if (code.startsWith('$') && !(env.linuxcnc && /^\$\s*-?\d/.test(code))) return;
  if (code === '%' || code === '') {
    if (code === '%') blk.percent = true;
    return;
  }
  const ex = new GExpr(code, 0, env);
  const s = code;
  // N 번호
  if (s[0] === 'N' && /[0-9]/.test(s[1] ?? '')) {
    ex.pos = 1;
    blk.set(LN, ex.number(), false);
  }
  /** 변수 대입 하나 — ex.pos는 '#' 다음. 532차: Okuma CALL의 인수도 같은 꼴(okumaNames가 `LA=1`을 `#<LA>=1`로 바꿈) */
  const readAssign = (): [GVarRef, number | undefined] => {
    const ref = ex.varRef();
    if (s[ex.pos] !== '=') throw new ExprError('= 없음');
    ex.pos++;
    let v: number | undefined;
    if (/^#0(?![-+*/0-9])/.test(s.slice(ex.pos, ex.pos + 3))) ex.pos += 2;
    else {
      const p = ex.pos;
      v = finite(ex.expr());
      // 569차: 빈 변수 하나만 대입하면 빈 값 그대로(Fanuc 계열 — #0 대입과 같은 꼴). 전에는 0이 되어 `F#12`가 F0이었다
      if (ex.vacant(p)) v = undefined;
    }
    return [ref, v];
  };
  // 530차: Okuma OSP 부프로그램 부르기 `CALL O이름 Q되풀이`와 끝 `RTS`(CALL 다음 줄로 돌아감).
  // 이름은 O 뒤 숫자(O 번호 줄) 또는 글자·숫자(OSUB1 줄). 전에는 C 축 + 「알 수 없는 식 'ALLO1000'」이라 부프로그램 경로가 모두 빠졌다.
  // 532차: Q는 되풀이(더 부르는 수) — Q1이면 두 번 실행(ICAM 「Okuma Pre-Processor Syntax」 — 「Q1 means 1 repeat (2 execution)」, 530차는 Q번 실행이었다).
  // 인수 `LA=1 LB=LB`는 부르는 쪽 값으로 셈해 부프로그램의 지역 변수로 넘긴다(okumaCall).
  // 533차: `MODIN O이름 Q되풀이 인수`(모달 부르기 — MODOUT까지 이동 블록마다, okumaModal)도 같은 꼴(ICAM 글의 `MODIN O1 Q2 LA=1 LB=LB`)
  const modal = s.startsWith('MODINO', ex.pos);
  if (modal || s.startsWith('CALLO', ex.pos)) {
    const raw = stripParenComments(text.replace(/;.*/, '')).toUpperCase();
    const m = /(?:CALL|MODIN)\s*O(\d+(?=Q|\s|$)|[0-9A-Z]+)/.exec(raw);
    if (!m) throw new ExprError(modal ? 'MODIN 뒤 O 이름 없음' : 'CALL 뒤 O 이름 없음');
    const q = /(?:^|\s)Q\s*(\d+)/.exec(raw.slice(m.index + m[0].length));
    const args: [GVarRef, number | undefined][] = [];
    const at = s.indexOf('#', ex.pos);
    if (env.okuma && at >= 0) {
      ex.pos = at;
      while (ex.pos < s.length) {
        if (s[ex.pos] === '#') {
          ex.pos++;
          args.push(readAssign());
        } else if (s[ex.pos] === 'Q') {
          ex.pos++;
          ex.number();
        } else throw new ExprError(`알 수 없는 글자 '${s[ex.pos]}'`);
      }
    }
    blk.ctrl = { k: 'call', name: m[1]!, reps: q ? +q[1]! + 1 : 1, args, ...(modal ? { modal } : {}) };
    return;
  }
  if (s.slice(ex.pos) === 'RTS') {
    blk.ctrl = { k: 'rts' };
    return;
  }
  // 533차: Okuma 모달 부르기 끄기(ICAM 「Cancel the last MODIN coded」)
  if (s.slice(ex.pos) === 'MODOUT') {
    blk.ctrl = { k: 'modout' };
    return;
  }
  // o-코드(LinuxCNC)·프로그램 번호
  if (s[ex.pos] === 'O' && /[0-9<]/.test(s[ex.pos + 1] ?? '')) {
    const p0 = ex.pos + 1;
    let label: string;
    let p = p0;
    if (s[p] === '<') {
      const e = s.indexOf('>', p);
      if (e < 0) throw new ExprError('> 없음');
      label = s.slice(p + 1, e).toLowerCase();
      p = e + 1;
    } else {
      while (p < s.length && /[0-9]/.test(s[p]!)) p++;
      label = String(parseInt(s.slice(p0, p), 10));
    }
    const kw = O_KEYWORDS.find((k) => s.startsWith(k, p));
    if (!kw) {
      if (p >= s.length && /^[0-9]+$/.test(label)) {
        blk.set(LO, +label, false);
        return;
      }
      throw new ExprError(`알 수 없는 o-코드 '${s.slice(p, p + 10)}'`);
    }
    p += kw.length;
    ex.pos = p;
    let val: number | undefined;
    const args: number[] = [];
    if (kw === 'CALL') {
      while (s[ex.pos] === '[') {
        ex.pos++;
        args.push(ex.expr());
        if (s[ex.pos] !== ']') throw new ExprError('] 없음');
        ex.pos++;
      }
    } else if (s[ex.pos] === '[') {
      ex.pos++;
      val = ex.expr();
      if (s[ex.pos] !== ']') throw new ExprError('] 없음');
      ex.pos++;
    }
    blk.ctrl = { k: 'o', label, kw, val, args };
    return;
  }
  const assign = (): void => {
    // ex.pos는 '#' 다음
    blk.assigns.push(readAssign());
  };
  /** 532차: Okuma 블록 이름으로 가기 — `N10`(번호)·`NEND`(글자 이름, findLabel). ex.pos는 N */
  const okumaGoto = (): Ctrl => {
    const m = /^N([0-9A-Z]+)$/.exec(s.slice(ex.pos));
    if (!m) throw new ExprError('N 뒤 블록 이름 없음');
    return /^\d+$/.test(m[1]!) ? { k: 'goto', n: +m[1]! } : { k: 'goto', n: undefined, name: m[1]! };
  };
  while (ex.pos < s.length) {
    const c = s[ex.pos]!;
    if (c === '#') {
      ex.pos++;
      assign();
      continue;
    }
    if (s.startsWith('IF', ex.pos) && s[ex.pos + 2] === '[') {
      ex.pos += 3;
      const cond = ex.expr();
      if (s[ex.pos] !== ']') throw new ExprError('] 없음');
      ex.pos++;
      // 532차: Okuma `IF [조건] N10`·`IF [조건] NEND` — 참이면 그 블록으로(GOTO 없이 블록 이름)
      if (env.okuma && s[ex.pos] === 'N') {
        const t = okumaGoto();
        if (cond !== 0) blk.ctrl = t;
        return;
      }
      if (s.startsWith('GOTO', ex.pos)) {
        ex.pos += 4;
        // 462차: 빈 변수 번호를 0으로 바꾸지 않는다(N0으로 말없이 뛰거나 쓰지 않은 N0을 말함). 거짓이면 번호를 쓰지 않음
        const n = ex.unary();
        if (cond !== 0) blk.ctrl = { k: 'goto', n: n === undefined ? undefined : Math.round(n) };
        return;
      }
      if (s.startsWith('THEN', ex.pos)) {
        ex.pos += 4;
        const before = blk.assigns.length;
        while (s[ex.pos] === '#') {
          ex.pos++;
          assign();
        }
        if (cond === 0) blk.assigns.length = before;
        return;
      }
      throw new ExprError('IF 뒤에 GOTO·THEN 없음');
    }
    if (s.startsWith('WHILE', ex.pos) && s[ex.pos + 5] === '[') {
      ex.pos += 6;
      const cond = ex.expr();
      if (s[ex.pos] !== ']') throw new ExprError('] 없음');
      ex.pos++;
      if (!s.startsWith('DO', ex.pos)) throw new ExprError('WHILE 뒤에 DO 없음');
      ex.pos += 2;
      blk.ctrl = { k: 'while', ok: cond !== 0, m: Math.round(ex.number()) };
      return;
    }
    if (s.startsWith('GOTO', ex.pos)) {
      ex.pos += 4;
      // 532차: Okuma `GOTO N10`·`GOTO NEND`
      if (env.okuma && s[ex.pos] === 'N') {
        blk.ctrl = okumaGoto();
        return;
      }
      const n = ex.unary(); // 462차: 빈 변수 번호는 undefined 그대로
      blk.ctrl = { k: 'goto', n: n === undefined ? undefined : Math.round(n) };
      return;
    }
    if (s.startsWith('END', ex.pos) && /[0-9]/.test(s[ex.pos + 3] ?? '')) {
      ex.pos += 3;
      blk.ctrl = { k: 'end', m: Math.round(ex.number()) };
      return;
    }
    if (s.startsWith('DO', ex.pos) && /[0-9]/.test(s[ex.pos + 2] ?? '')) {
      ex.pos += 2;
      blk.ctrl = { k: 'do', m: Math.round(ex.number()) };
      return;
    }
    if (c >= 'A' && c <= 'Z') {
      ex.pos++;
      // Siemens 꼴 X=식
      let v: number | undefined;
      const seen = env.zeroUnsure;
      env.zeroUnsure = false;
      // 소수점 없는 수 그대로(X20000)인지 — 최소 입력 단위 읽기에 쓴다. 변수·식 값은 소수점이 있는 것으로 본다
      let dot = true;
      if (s[ex.pos] === '=') {
        ex.pos++;
        v = ex.expr();
      } else {
        INT_LITERAL.lastIndex = ex.pos;
        dot = !INT_LITERAL.test(s);
        if (c === 'P') blk.loose = s[ex.pos] === '#' || s[ex.pos] === '[';
        v = ex.unary();
      }
      env.said?.push(c.charCodeAt(0) - A, v ?? NaN);
      if (v !== undefined) blk.set(c.charCodeAt(0) - A, finite(v), dot);
      if (env.zeroUnsure) blk.unsure |= 1 << (c.charCodeAt(0) - A);
      else env.zeroUnsure = seen;
      continue;
    }
    // 522차: 모서리 낱말 `,R2.`·`,C3.`(Fanuc·Haas — cornerOf). 전에는 쉼표에서 블록 전체를 읽지 못해 그 이동이 빠졌다
    if (c === ',' && env.fanucRounding && /[CR]/.test(s[ex.pos + 1] ?? '')) {
      const r = s[ex.pos + 1] === 'R';
      ex.pos += 2;
      INT_LITERAL.lastIndex = ex.pos;
      const dot = !INT_LITERAL.test(s);
      const v = ex.unary();
      env.said?.push(r ? 43 : 28, v ?? NaN);
      if (v !== undefined) blk.corner = { r, v: finite(v), dot };
      continue;
    }
    // 543차: LinuxCNC 주축 고르기 `$n`(LINUXCNC_SPINDLE) — 낱말 수에 넣지 않는다(이 낱말만 있는 블록은 하는 일이 없다)
    if (c === '$' && env.linuxcnc) {
      ex.pos++;
      const v = ex.unary();
      if (v !== undefined) blk.spindleSel = Math.round(finite(v));
      continue;
    }
    if (c === '%') return;
    throw new ExprError(`알 수 없는 글자 '${c}'`);
  }
}

/**
 * 53차: 식 값이 유한한 수인지(아니면 ExprError — 그 블록은 읽을 수 없는 블록으로 알리고 건너뛴다). 0으로 나눔(NaN)·넘침(1e300 × 1e300)이
 * 무한·NaN 좌표가 되어 경로와 화면 좌표에 그대로 들어갔다(퍼징에서 찾음). 컨트롤러도 0으로 나눔·범위 밖 값은 알람으로 멈춘다
 */
function finite(v: number): number {
  if (!Number.isFinite(v)) throw new ExprError('값이 유한한 수가 아님(0으로 나눔·넘침)');
  return v;
}

// ───────────────────────── 방언 판별 ─────────────────────────

/** Fanuc 제어 낱말(이 뒤의 괄호는 식이 아니라 주석): GOTO10(…)·DO1(…)·END1(…)·THEN(…) */
const FANUC_WORD_BEFORE_PAREN = /^(?:GOTO|DO|END|THEN|EQ|NE|GT|LT|GE|LE|AND|OR|XOR)\d*$/i;

/** 563차: 이 해석기가 읽지만 GRBL 1.1 표에는 없는 G 코드(×10 — grblMissing) */
const GRBL_MISSING_G = [50, 51, 52, 53, 120, 130, 150, 160, 330, 331, 410, 411, 420, 421, 430, 432, 440, 500, 510, 520, 611, 640, 650, 680, 690, 730, 740, 760, 810, 820, 830, 840, 850, 860, 870, 880, 890, 950, 960, 970, 980, 990];

/**
 * 469차: 고정 사이클 시작·끄기 G(×10 — G73·G74·G76·G80~G89·G84.2·G84.3, Haas 밀링이면 G77 뒤 보링도). 블록의 G 낱말을 고르는 자리와
 * 읽을 수 없는 블록 잡기(그 줄이 이 G를 들면 앞 모달 사이클을 끔)가 같이 쓴다
 */
const CYCLE_G = new Set([730, 740, 760, 800, 810, 820, 830, 840, 842, 843, 850, 860, 870, 880, 890]);
function cycleWord(g: number, haasMill: boolean): boolean {
  return CYCLE_G.has(g) || (g === 770 && haasMill);
}

/**
 * 470차: 블록의 G 낱말을 그대로 이동 꼴(모달)로 삼는 G(×10 — G0·G1·G2·G3, LinuxCNC G5.2 NURBS 조정점 블록(X·Y·P 가중치·L 계수) … G5.3 끝 —
 * 조정점을 모아 G5.3에서 곡선으로 그린다). 블록의 G 낱말을 고르는 자리(motionG)와 읽을 수 없는 블록 잡기(그 줄이 이 G를 들면 앞 모달
 * 사이클을 끔 — 바른 블록이면 이 G가 사이클을 껐을 것)가 같이 쓴다. 끝점까지 직선으로 바꿔 그리는 프로브(G31·G38.x)·밀링 G33은
 * straightWord, 좌표가 있을 때만 이동 꼴인 G5·G5.1은 splineWord(471차)
 */
const MOTION_G = new Set([0, 10, 20, 30, 52, 53]);
function motionWord(g: number): boolean {
  return MOTION_G.has(g);
}

/**
 * 471차: 블록 G 고르기에서 좌표와 상관없이 끝점까지 이송 직선(motionG = G1)으로 바꿔 그리는 G(×10 — 프로브 G31·G38.2~G38.5, 밀링 G33
 * 나사 깎기). 바른 블록이면 이동 꼴이 되어 앞 모달 사이클을 끈다 — 블록 G 고르기와 읽을 수 없는 블록 잡기가 같이 쓴다
 */
const STRAIGHT_G = new Set([310, 330, 382, 383, 384, 385]);
function straightWord(g: number): boolean {
  return STRAIGHT_G.has(g);
}

/**
 * 471차: 블록에 좌표(X·Y·Z)가 있을 때만 이동 꼴(모달)이 되는 G(×10 — LinuxCNC 스플라인 G5 3차·G5.1 2차; 좌표가 없으면 Fanuc 고속·AI 모드
 * 켜기라 무시). 블록 G 고르기(blk.has)와 읽을 수 없는 블록 잡기(줄 글의 좌표 낱말 — axisWordIn)가 같이 쓴다
 */
function splineWord(g: number): boolean {
  return g === 50 || g === 51;
}

/** 471차: 주석 뺀 줄 글에 좌표 낱말(X·Y·Z 뒤 값 — 숫자·부호·`.`·`[`·`#`)이 있는지. 앞 글자가 영문·`_`면 이름의 일부(뒤돌아보기 정규식 0) */
function axisWordIn(code: string): boolean {
  for (const m of code.matchAll(/[XYZ]\s*[-+.\d[#]/gi)) {
    const i = m.index ?? 0;
    if (i === 0 || !/[A-Z_]/i.test(code[i - 1]!)) return true;
  }
  return false;
}

/**
 * 469·470·471차: 읽지 못한 블록 글(주석 `( … )`·`;` 뒤는 뺌)에 바른 블록이었다면 앞 모달 사이클을 바꾸거나 껐을 G 낱말 —
 * 고정 사이클 시작·끄기(cycleWord)·이동 꼴(motionWord·straightWord, 좌표 낱말과 함께인 splineWord) — 이 있는지
 */
function cycleCancelWordIn(text: string, haasMill: boolean): boolean {
  const code = text.replace(/\([^)]*\)?/g, ' ').replace(/;.*/, '');
  for (const m of code.matchAll(/G\s*(\d+(?:\.\d*)?)/gi)) {
    // 앞 글자가 영문·`_`면 이름의 일부 — 뒤돌아보기 정규식은 쓰지 않는다(292차 — 옛 Safari에서 모듈이 통째로 읽히지 않음)
    const i = m.index ?? 0;
    if (i > 0 && /[A-Z_]/i.test(code[i - 1]!)) continue;
    const g = Math.round(Number(m[1]) * 10);
    if (cycleWord(g, haasMill) || motionWord(g) || straightWord(g)) return true;
    if (splineWord(g) && axisWordIn(code)) return true;
  }
  return false;
}

/** text[i]의 "("가 Siemens 함수 인수·식 괄호인지: 두 글자 넘는 이름 바로 뒤(CYCLE81(·AC(·SIN(), = 또는 연산자·쉼표 뒤 */
function codeParen(text: string, i: number): boolean {
  const before = text.charCodeAt(i - 1);
  // 이름(글자·숫자·_)이 바로 붙어 있으면: 앞의 두 글자가 글자여야 함수 이름(N1(…)·T1M6(…)·X0(…)은 주석)
  if ((before >= 48 && before <= 57) || (before >= 65 && before <= 90) || (before >= 97 && before <= 122) || before === 95) {
    let k = i - 1;
    while (k > 0) {
      const c = text.charCodeAt(k - 1);
      if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95) k--;
      else break;
    }
    const name = text.slice(k, i);
    return /^[A-Z_][A-Z_]/i.test(name) && !FANUC_WORD_BEFORE_PAREN.test(name);
  }
  // 빈칸을 건너 바로 앞 글자: = 와 연산자·쉼표는 식 괄호(Siemens X=(R1+2)·R3=R1*(R2+1)). 줄 앞 '/'는 블록 건너뛰기
  let k = i - 1;
  while (k >= 0 && (text.charCodeAt(k) === 32 || text.charCodeAt(k) === 9)) k--;
  if (k < 0) return false;
  const c = text[k]!;
  if (c === '=' || c === '*' || c === '+' || c === '-' || c === ',') return true;
  if (c === '/') {
    let j = k - 1;
    while (j >= 0 && (text.charCodeAt(j) === 32 || text.charCodeAt(j) === 9)) j--;
    return j >= 0 && text.charCodeAt(j) !== 10;
  }
  // 536차: Siemens 사이클 이름 뒤 빈칸 + 괄호(설명서 예 `N30 LONGHOLE (5, 0, 1, …)`·`CYCLE81 (…)`)도 인수 — 전에는 주석으로 떼어 표지가 사라져, 다른 표지 없는
  // 사이클 프로그램이 ISO로 읽히고 그 블록은 「읽을 수 없는 블록」(구멍·홈을 그리지 않음)이었다
  if (k >= 4 && /(?:^|[^A-Z0-9_])(?:CYCLE\d{2,3}|HOLES[12]|POCKET[1-4]|SLOT[12]|LONGHOLE)$/i.test(text.slice(Math.max(0, k - 8), k + 1))) return true;
  // 537차: Siemens 알림 MSG 뒤 빈칸 + 괄호 + 따옴표 글·빈 괄호(`MSG ("First line of program")`·지우는 `MSG ()` — 빈칸 없는 MSG("…")와 같은 인수).
  // 따옴표가 없는 Okuma `MSG (글)`은 그대로 주석
  return k >= 2 && /(?:^|[^A-Z0-9_])MSG$/i.test(text.slice(Math.max(0, k - 3), k + 1)) && /^\(\s*[")]/.test(text.slice(i, i + 64));
}

let stripCache: { text: string; out: string } | null = null;

/**
 * 괄호 주석 "( … )"을 떼고 빈칸으로 바꾼다(판별용). 낱말에 붙은 주석(N1(…)·T1M6(…)·G0X0(…))과 겹친 주석 "((…))"도 뗀다.
 * Siemens 함수 인수(CYCLE81(…)·=AC(…)·SIN(…))와 식 괄호(= ·연산자 뒤)는 남긴다. 닫히지 않은 주석은 줄 끝까지
 */
export function stripParenComments(text: string): string {
  if (stripCache && stripCache.text === text) return stripCache.out;
  if (text.indexOf('(') < 0) return text;
  const parts: string[] = [];
  let last = 0;
  let keep = 0; // 남긴(식) 괄호 깊이
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    if (c === 10) {
      keep = 0;
      continue;
    }
    if (c === 41) {
      if (keep > 0) keep--;
      continue;
    }
    if (c !== 40) continue;
    if (keep > 0 || codeParen(text, i)) {
      keep++;
      continue;
    }
    let j = i + 1;
    let depth = 1;
    while (j < n) {
      const cj = text.charCodeAt(j);
      if (cj === 10) break;
      if (cj === 40) depth++;
      else if (cj === 41 && --depth === 0) break;
      j++;
    }
    parts.push(text.slice(last, i), ' ');
    last = j < n && text.charCodeAt(j) === 41 ? j + 1 : j;
    i = last - 1;
  }
  parts.push(text.slice(last));
  const out = parts.join('');
  stripCache = { text, out };
  return out;
}

/** Siemens 표지(주석을 뗀 글에서): 맞은 표지 종류 수 */
const SIEMENS_MARKS: RegExp[] = [
  /\bMCALL\b/i,
  /\b(?:CYCLE\d{2,3}|HOLES[12]|POCKET[1-4]|SLOT[12]|LONGHOLE)\s*\(/i,
  /\bT\s*=\s*"/i,
  /\bCR\s*=\s*[-+.\dR(]/i,
  // 537차: 블록만의 지름·반지름 X=DAC·DIC·RAC·RIC(…)도 — 다른 표지가 없는 선반 프로그램이 ISO로 읽혀 그 블록이 「읽을 수 없는 블록」이었다
  /=\s*(?:AC|IC|[DR]AC|[DR]IC)\s*\(/i,
  /\bGOTO[FB]\b/i,
  /\bDEF\s+(?:REAL|INT|BOOL|CHAR|STRING|AXIS|FRAME)\b/i,
  /\b(?:SUPA|ATRANS|AROT|AMIRROR|ASCALE)\b/i,
  /^\s*(?:N\d+\s+)?(?:TRANS|ROT|MIRROR|SCALE)\s+(?:[XYZ][-+.\d]|RPL\s*=)/im,
  /(?:^|\s)G(?:64[1-5]|700|710|500|50[5-9]|5[1-9]\d)(?![\d.])/im,
  /^\s*(?:N\d+\s+)?R\d+\s*=/im,
  // 47차: 공구 데이터 시스템 변수 대입 $TC_DP6[1,1]= 꼴(설명서 예는 프로그램 머리에 이것만 둔다)
  /\$TC_[A-Z]+\d*\s*\[/i,
  // 542차: 그 밖의 시스템 변수 — $(본 실행이면 $$) + 접두 글자 한둘 + _ + 이름($A_OUT[1]=1·$AC_TIMER[1]=0·$$SA_…, $TC_…[는 위 표지라 뺌). 전에는 이 줄만 있는 글이
  // 줄 첫 $를 GRBL 명령으로 보아(.MPF도) GRBL로 읽혀 「지원하지 않는 G71」, G70 인치를 mm로, G4 F 휴지를 0초로 셌다(GRBL 명령은 밑줄이 없다 — 아래 detectGcodeDialect)
  /\$\$?(?!TC_)[A-Z]{1,2}_[A-Z]/i,
  // 523차: 극좌표 AP=·RP= — 다른 표지가 없는 글은 G111을 Haas 좌표계(G154 P2)로 읽어 AP=·RP= 블록이 모두 「읽을 수 없는 블록」이었다
  /\b[AR]P\s*=/i,
  // 524차: 선반의 지름·반지름 지정 DIAMON·DIAM90·DIAMOF·DIAMCYCOF와 G96 최고 회전수 LIMS= — 다른 표지가 없는 선반 프로그램이 ISO 밀링으로 읽혀
  // 그 블록이 「읽을 수 없는 블록」(G96 S … LIMS=가 든 블록은 G96·S·M3까지 빠짐), X 지름을 반지름으로 그렸다
  /\b(?:DIAMON|DIAM90|DIAMOF|DIAMCYCOF)\b|\bLIMS\s*[=[]/i,
  // 538차: 알림 MSG("…")·MSG ("…")(괄호 안이 따옴표 글 — 다른 제어기의 알림은 Okuma `MSG (글)`·LinuxCNC `(MSG, 글)`·Beckhoff `#MSG ["글"]`·MASSO `MSG 글`이라
  // 이 꼴이 아님). 537차까지는 .MPF·.SPF에서만 보아 다른 확장자는 ISO로 읽혀 그 줄마다 「읽을 수 없는 블록 — 알 수 없는 식 'SG'」였다
  /\bMSG\s*\(\s*"/i,
  // 539차: 주축 위치 SPOS=·SPOSA=·SPOS[n]=(537차에 .MPF·.SPF만 보던 SIEMENS_MODE_FORM에서 옮김) — 다른 제어기의 주축 정위치는 M19(Fanuc·Haas·LinuxCNC)·
  // Beckhoff `M19 S.POS=180`(주축 이름 뒤 점)이라 이 꼴이 아니다. 전에는 .nc·.txt에서 ISO로 읽혀 그 블록이 「읽을 수 없는 블록」이라 같은 블록의 이동까지 빠졌다(`G0 Z100 SPOS=0`)
  /\bSPOSA?\s*(?:\[\s*\d+\s*\]\s*)?=/i,
];

/**
 * 543차: LinuxCNC 주축 고르기 낱말 `$n` — 앞 낱말 뒤(같은 줄)의 $ + 정수(M3 $0 S1000·S1000 M3 $0·M5 $-1). LinuxCNC 설명서 M-code 「M3, M4, M5 Spindle Control」:
 * 「Use $ to operate on specific spindles」, $가 없으면 주축 0, $-1은 켜진 주축 모두(M19도 `[$-]`). 다른 방언의 $는 줄 첫 GRBL 명령($H·$0=10 — 줄 처음)과
 * Siemens 시스템 변수($A_OUT·$AA_IM[X] — $ 뒤 글자)뿐이라 이 꼴이 아니다. 전에는 ISO로 읽혀 그 블록이 「읽을 수 없는 블록 — 알 수 없는 글자 '$'」라 M3·S가 빠졌다(이동의 회전수 0).
 * 544차: 줄 첫 `$0 M3 S1000`도 — LinuxCNC 설명서 G-code 개요 10절 — 줄의 낱말은 「may be reordered in any way without changing the meaning of the line」.
 * $ + 정수 뒤에 = 없이 낱말(글자 + 수)이 오는 꼴이라 GRBL 설정($0=10·$100=250)·명령($H·$J=…·$N0=…)과 다르다. 전에는 줄 첫 $라 GRBL로 읽혀 그 줄이 말없이 빠졌다
 */
const LINUXCNC_SPINDLE = /[A-Z0-9.\]][ \t]*\$[ \t]*-?\d|^[ \t]*\$[ \t]*-?\d+[ \t]*[A-Z][ \t]*[-+.\d#[]/im;

/**
 * 536차: 표지는 아니지만 ISO로 읽으면 틀리는 Siemens 꼴(.MPF·.SPF 파일에서만 본다 — detectGcodeDialect): 낱말 없는 G70·G71(인치·mm — Fanuc 선반 사이클은 P·Q·U·W·R이 붙는다),
 * G4 F(초)·S(회전) 휴지(Fanuc 계열은 X·P·U), 줄에 홀로 선 L 번호 부르기(L10·L10 P3).
 * 537차: 알림 MSG("…")·MSG ("…")와 주축 위치 SPOS=·SPOS[n]=·SPOSA=(ISO로 읽으면 그 블록이 「읽을 수 없는 블록」 — Siemens 해석기는 둘 다 그리지 않고 넘김).
 * 538차: MSG("…")는 표지(SIEMENS_MARKS — 확장자와 상관없이)로 옮겼다. 539차: SPOS=도
 */
const SIEMENS_MODE_FORM: RegExp[] = [
  /(?:^|[^A-Z0-9.])G\s*7[01](?![\d.])(?![^\n]*\s[IJKLPQRUW]\s*[-+.\d#[])/im,
  /(?:^|[^A-Z0-9.])G\s*0?4(?![\d.])[^\n]*\s[FS]\s*[-+.\d]/im,
  /^\s*(?:N\d+\s+)?L\s*\d+(?:\s+P\s*\d+)?\s*$/im,
];

/** 643차: 모서리를 벗어나도 되는 거리를 적은 G64(LinuxCNC) */
const TOLERANCE = /(?:^|[^A-Z0-9.#])G\s*64(?![\d.])[ \t]*P\s*[-+.\d]/im;
/**
 * 643차: 어느 컨트롤러의 것인지 이름이 없는 CAM 파일. 원호의 중심을 재는 법(G91.1 · G90.1)은 LinuxCNC · Mach3 · GRBL에 있고 Fanuc과 Haas에는 없다. 셋 가운데 어느 것인지는 글로 모르므로 판별은 그대로 두고 묻는다.
 * 그림이 같은 파일까지 묻지 않게, ISO와 다르게 읽는 것이 든 글만이다: 소수점 없는 휴지(G4 P2 · G82 … P1 — 2초를 0.002초로), G73 · G83(되돌아가는 틈), G10, 변수
 */
const CENTERS = /(?:^|[^A-Z0-9.#])G\s*(9[01]\.1)(?!\d)/im;
const READ_APART = /(?:^|[^A-Z0-9.#])G\s*(?:(?:0?4|8[1-9])(?![\d.])[^\n]*\sP\s*\d+(?![\d.])|(?:10|73|83)(?![\d.]))|#\d/im;
const whichCam = (head: string): string | null => {
  const code = detectCode(head);
  return READ_APART.test(code) ? (CENTERS.exec(code)?.[1] ?? null) : null;
};

/**
 * 644차: 머리에 적힌 Mach의 판(「Mach3」 · 「Mach2/3」 → 3, 「Mach4」 → 4). 둘 다 적혔거나(FreeCAD 「mach3_mach4_post」) 하나도 없으면 null — 두 판은 소수점 없는 휴지를 다르게 읽는다:
 * Mach4의 코드 설명은 「in milliseconds with no decimal point」, 소수점이 있으면 초(읽음)이고 Mach3은 초다
 */
function machNamed(head: string): 3 | 4 | null {
  const seen = new Set<string>();
  for (const m of head.matchAll(/(?:^|[^a-z0-9])mach\s*([234](?:\s*\/\s*[34])?)(?:mill|turn)?(?![a-z0-9])/gi)) for (const v of m[1]!) if (v === '3' || v === '4') seen.add(v);
  return seen.size === 1 ? (seen.has('4') ? 4 : 3) : null;
}

/** 판별용 코드 글: 괄호 주석과 ; 주석을 뗀다 */
let codeCache: { head: string; code: string } | null = null;
function detectCode(head: string): string {
  if (codeCache && codeCache.head === head) return codeCache.code;
  // 521차: 빈칸 없이 붙여 쓴 글(N60G71P70Q120U0.4 — Fanuc 조작반이 내보내는 꼴)도 띄어 쓴 글과 같게 — 숫자 뒤 글자 앞에 빈칸을 넣는다. 판별 정규식은 낱말 앞이
  // 줄 처음·빈칸이거나 `\b`라서, 붙여 쓴 선반 프로그램이 G96·G71 P Q·G18을 잃고 밀링으로 읽혔다(X 지름을 반지름으로 — 두 배, 선반 사이클 없음)
  const code = stripParenComments(head).replace(/;[^\n]*/g, ' ').replace(/([\d.])(?=[A-Z])/gi, '$1 ');
  codeCache = { head, code };
  return code;
}

function siemensHeader(head: string): boolean {
  return /^\s*%_N_\w+_(?:MPF|SPF)\b/im.test(head) || /\$PATH\s*=\s*\/_N_/i.test(head);
}

/** Siemens 표지 종류 수(%_N_ 머리·$PATH는 따로) */
function siemensMarks(code: string): number {
  let n = 0;
  for (const re of SIEMENS_MARKS) if (re.test(code)) n++;
  return n;
}

/**
 * Siemens Sinumerik 표지: %_N_…_MPF/SPF 머리·$PATH, MCALL, CYCLE8x(…)·HOLES·CYCLE800, T="이름", CR=, =AC(…)·=IC(…)·=DAC(…) 등(537차),
 * GOTOF/GOTOB, DEF REAL/INT, SUPA, TRANS/ATRANS/AROT/AMIRROR, G64x, G700/G710, R 변수 대입, $TC_…[…] 공구 데이터 대입, 극좌표 AP=·RP=,
 * 선반의 DIAMON 등·LIMS=(524차), 알림 MSG("…")(538차), 주축 위치 SPOS=(539차), 시스템 변수 $A_…·$AC_… 등(542차). 주석(; …·괄호 주석)은 떼고 본다
 */
export function looksSiemens(head: string): boolean {
  return siemensHeader(head) || siemensMarks(detectCode(head)) > 0;
}

/** Okuma OSP 표지: CALL O…·MODIN O…(533차), VC 변수 대입, G15 H, NLAP, RTS(부프로그램 끝) */
export function looksOkuma(head: string): boolean {
  const code = stripParenComments(head);
  return /\b(?:CALL|MODIN)\s+O\w+/i.test(code) || /(?:^|\s)VC\d+\s*=/im.test(code) || /\bG15\s*H\d/i.test(code) || /\bNLAP\b/i.test(code) || /^\s*(?:N\d+\s+)?RTS\b/im.test(code) || /\bokuma\b/i.test(head);
}

/**
 * 566차: LinuxCNC 선반 사이클 꼴 — 나사 `G76 P Z I J K`(X·Y·F 없이 — LinuxCNC 설명서 「G76 P- Z- I- J- R- K- Q- H- E- L-」, 이름이 「Multi-pass Threading Cycle (Lathe)」)와
 * o-코드 부프로그램 윤곽을 부르는 `G70`~`G72 Q번호`(P 없이). Fanuc·Haas 선반의 G76은 X(U)·Z와 F·K·D나 P Q R이고, 밀링 G76은 X Y Z R Q(I J) F라 이 꼴이 아니다.
 * 전에는 G96·T 네 자리 없는 LinuxCNC 선반 글이 ISO 밀링으로 읽혀 「고정 사이클에 깊이(Z)가 없음」이고 그림이 없었다
 */
function linuxLathe(code: string): boolean {
  const has = (t: string, L: string): boolean => new RegExp(`(?:^|\\s)${L}\\s*[-+.\\d#[]`, 'i').test(t);
  for (const m of code.matchAll(/(?:^|[^A-Z0-9.])G\s*76(?![\d.])([^\n]*)/gim)) if ([...'PZIJK'].every((L) => has(m[1]!, L)) && ![...'XYFUW'].some((L) => has(m[1]!, L))) return true;
  if (/^\s*o\d+\s*sub\b/im.test(code))
    for (const m of code.matchAll(/(?:^|[^A-Z0-9.])G\s*7[0-2](?:\.[12])?(?![\d.])([^\n]*)/gim)) if (has(m[1]!, 'Q') && !has(m[1]!, 'P')) return true;
  return false;
}

/**
 * 글 앞부분으로 방언을 판별한다.
 * Siemens 표지가 하나뿐이면 Fanuc·LinuxCNC의 뚜렷한 표지(O 번호 줄, # 변수, M98·G65 P 부르기, o-코드 부프로그램)가 없을 때만
 * Siemens로 본다(표지가 둘 넘으면 Siemens). Haas는 주석의 HAAS나 Haas만 쓰는 코드로 본다.
 * name(파일 이름)은 어느 방언 표지도 없을 때만 본다(536차 — .MPF·.SPF면 Siemens)
 */
export function detectGcodeDialect(head: string, name?: string): NcDialect {
  // 53차: \s*\d*\s*를 \s*(?:\d+\s*)?로(같은 뜻) — 숫자가 없을 때 두 \s*가 공백을 나눠 갖는 길을 모두 되짚어 공백이 긴 글에서 아주 느렸다
  if (/^\s*(?:\d+\s*)?BEGIN\s+PGM\b/im.test(head) || /^\s*\d+\s+(?:L|CC|CR|CT|LP|CP|TOOL\s+CALL|CYCL\s+DEF|BLK\s+FORM)\b[^\n]*$/m.test(head))
    return 'heidenhain';
  // Heidenhain DIN/ISO: "%이름 G71 *" 머리(한 줄 — 536차: 이름 뒤 빈칸이 줄을 넘어, Sinumerik 머리 %_N_PART_MPF 바로 다음 줄이 G71로 시작하면 Heidenhain으로 읽혀
  // 블록마다 「알 수 없는 블록」·그림 0이었다), 블록 끝 * 과 G30/G31 공작물
  if (/^\s*%[^\s*;(]+[ \t]+G7[01]\b/im.test(head) || /^\s*N\d+\s+G3[01]\b[^\n]*\*\s*$/im.test(head)) return 'heidenhain';
  if (siemensHeader(head)) return 'siemens';
  const code = detectCode(head);
  // 569차: O 번호와 낱말은 한 줄에 — \s*가 줄을 넘어, `O9100` 바로 다음 줄이 `IF [`·`WHILE [`인 Fanuc 매크로가 LinuxCNC로 읽혔다
  const linuxSub = /^\s*o(?:\d+|<[^>]+>)[ \t]*(?:sub|call|if|while|do|repeat)\b/im.test(code) || /#<[_a-z]/i.test(code);
  const fanucStrong = /^\s*(?:N\d+\s*)?O\d{1,8}(?!\d)/im.test(code) || /#\d/.test(code) || /(?:^|[^A-Z0-9.#])(?:M\s*98|G\s*65)\s*P/im.test(code);
  const sm = siemensMarks(code);
  if (sm >= 2 || (sm === 1 && !linuxSub && !fanucStrong)) return 'siemens';
  // 543차: 블록 가운데의 주축 고르기 낱말 `$n`(M3 $0 S1000·M5 $-1 — LINUXCNC_SPINDLE)도 LinuxCNC(544차: 줄 첫 `$0 M3 S1000`도). Siemens 판단 뒤라 Siemens 알림 글 안의 $는 보지 않는다
  if (linuxSub || /linuxcnc|\bemc2?(?![a-z0-9])/i.test(head) || LINUXCNC_SPINDLE.test(code) || linuxLathe(code)) return 'linuxcnc';
  // 542차: 줄 첫 $라도 Siemens 시스템 변수 꼴($ + 글자 한둘 + _ — SIEMENS_MARKS)은 GRBL 명령이 아니다(O 번호 줄이 있어 Siemens로 보지 않은 글도)
  // 643차: CAM이 머리에 적는 이름은 밑줄이나 빗금으로 이어진다 — FreeCAD 「(Post Processor: grbl_post)」 · 「mach3_mach4_post」, Vectric 「(for Mach2/3 from Vectric)」.
  // `\b`는 밑줄 앞에서 맞지 않아, 이름을 적어 놓은 파일이 ISO로 읽혔다(G4 P2가 2초가 아니라 0.002초)
  if (/\bgrbl(?![a-z0-9])/i.test(head) || /^\s*\$(?!\$?[A-Z]{1,2}_[A-Z])[A-Z0-9$#]/m.test(head)) return 'grbl';
  if (/\bmach\s*(?:2\s*\/\s*)?[34](?:mill|turn)?(?![a-z0-9])/i.test(head)) return 'mach3';
  // Haas: 주석의 "HAAS"(Fusion·Mastercam 포스트 머리), Haas만 쓰는 코드 G187·G103·G154·G110~G129·G150·M130.
  // 선반 프로그램의 G112·G113(극좌표 보간)은 빼고, M97(Haas 지역 부프로그램)은 다른 기계도 쓸 수 있어 표지로 보지 않는다(어느 방언이든 읽는다)
  // 53차: 괄호 안에 '('를 받지 않는다 — 같은 뜻(haas 앞 마지막 '('부터 맞춤)이고, '('가 수만 개 이어진 글에서 자리마다 줄 끝까지 다시 훑던 것(수십 초)을 없앤다
  if (/\(\s*[^()\n]*\bhaas\b/i.test(head)) return 'haas';
  {
    // 415차: G112·G113을 Haas 좌표계(#9·#10)로 쓰는 것은 밀링뿐이다 — Y 낱말이 없는 프로그램(선반 꼴 X·Z·C)이면 선반 점수가 모자라도
    // 극좌표 보간으로 보아 표지에서 뺀다(전에는 G18·T0101 꼴이 Haas 밀링으로 읽혀 G113 줄에 「G54.1 P4 오프셋 값을 몰라 …」가 나왔다)
    let lathe: boolean | undefined;
    const re = /(?:^|[^A-Z0-9.#])G\s*(187|103|154|1[12]\d|150)(?![\d.])/gim;
    for (let m = re.exec(code); m; m = re.exec(code))
      if (!((m[1] === '112' || m[1] === '113') && (lathe ??= detectLathe(head) || !/(?:^|[\s\d.])Y\s*[-+]?\.?\d/im.test(code)))) return 'haas';
    if (/(?:^|[^A-Z0-9.#])M\s*130(?!\d)/im.test(code)) return 'haas';
  }
  if (/^\s*[O:]\d{1,8}\b/im.test(code) || /\b(?:G65|WHILE\s*\[|IF\s*\[|GOTO\s*\d)/i.test(code) || /#[1-9]\d{2,3}\s*=/.test(code) || /\bfanuc(?![a-z0-9])/i.test(head))
    return 'fanuc';
  // 643차: G64에 P(벗어나도 되는 거리)를 적는 것은 LinuxCNC다 — 설명서 「G64 <P- <Q->>」. Fanuc · Haas · Mach3 · Mach4의 G64에는 P가 없고, Sinumerik은 위에서 골랐다
  if (TOLERANCE.test(code)) return 'linuxcnc';
  // 536차: 표지가 없는 글은 파일 이름도 본다 — Sinumerik은 주 프로그램을 _MPF, 부프로그램을 _SPF 꼴로 두고 그 확장자로 내보낸다(검색 요지). 전에는 `G71`·`T1 D1`·`G4 F2`만 쓴
  // .MPF가 ISO로 읽혀 「지원하지 않는 G71」(G70 인치 프로그램은 mm로 — 25.4분의 1)이었고 G4 F2 휴지를 세지 않았으며, 함께 연 L10.SPF를 `L10`으로 부르지 않았다(경고 없이
  // 부프로그램 경로가 빠짐). ISO로 잘못 읽히는 Siemens 꼴(SIEMENS_MODE_FORM)이 있을 때만 — 없으면 ISO와 같은 그림이라 전처럼 둔다. 괄호 주석·# 변수·M98/G65 P·
  // P·Q·R·U·W가 든 Fanuc 고정·선반 사이클(G70~G79·G81~G89)처럼 Siemens 꼴에 없는 글이 있어도 ISO 방언 꼴로 쓴 프로그램이라 전처럼 ISO
  if (
    name !== undefined &&
    /\.[ms]pf$/i.test(name) &&
    SIEMENS_MODE_FORM.some((re) => re.test(code)) &&
    !fanucStrong &&
    stripParenComments(head) === head &&
    !/(?:^|[^A-Z0-9.])G\s*(?:7\d|8[1-9])(?![\d.])[^\n]*\s[PQRUW]\s*[-+.\d#[]/im.test(code)
  )
    return 'siemens';
  return 'iso';
}

/**
 * 567차: Fanuc 계열 선반만의 꼴에 더하는 점수. 전에는 G96~G99·G18·U·W·G71 P Q가 없는 짧은 선반 글(T0101과 G76·G92·G90·G94·G74·G75·G32만)이 밀링으로 읽혀 X 지름이
 * 두 배였고, 나사가 보링 구멍으로 그려지거나 빠졌다. 공구 교환 M6·길이 보정 G43·G44가 있으면 밀링이라 0(Y 낱말·G17은 부른 쪽이 빼고, G90·G94·G74·G75의 뜻이 다른 Sinumerik 글은 부른 쪽이 보지 않는다). 이동 G0~G3이 함께 있는 줄은 보지 않는다
 * - 4: 좌표 없는 G76 P######(두 블록 꼴 첫 블록)·R 없는 G76 X Z K D(한 블록 꼴 — 밀링 G76은 R 점을 적고 D가 없다), G75와 P·Q·I·K, G32 Z F, R 없는 G74 Z Q·K(소수점)나
 *   좌표 없는 G74 R 뒤의 G74 Z, G92 X Z F(리드 25까지 — 좌표 설정에는 F가 없다), G90·G94 X Z F(1 밑 — 회전당 이송)
 * - 2: 공구대 자리와 보정 번호를 함께 적은 T0101·T0303·T0100(T 네 자리의 2에 더해 그것만으로 선반 — 밀링 드릴 사이클 G73·G81~G89가 있으면 아님), 최고 회전수 G50 S
 */
function turningMarks(code: string): number {
  if (/(?:^|[^A-Z0-9.#])(?:M\s*0?6|G\s*4[34])(?![\d.])/im.test(code)) return 0;
  let score = 0;
  let peckR = false;
  for (const [t] of code.matchAll(/^.*G\s*(?:32|50|7[456]|9[024])(?![\d.]).*$/gim)) {
    const codes = new Set(Array.from(t.matchAll(/(?:^|[^A-Z0-9.#])G\s*(\d+)(?![\d.])/gi), (m) => +m[1]!));
    const g = (n: number): boolean => codes.has(n);
    if (g(0) || g(1) || g(2) || g(3)) continue;
    // 낱말 → 값(같은 글자는 처음 것, 변수·식은 없는 것으로)
    const words = new Map(Array.from(t.matchAll(/(?:^|\s)([A-Z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/gi), (m) => [m[1]!.toUpperCase(), +m[2]!] as const).reverse());
    const has = (L: string): boolean => words.has(L);
    const x = has('X') || has('U');
    const z = has('Z') || has('W');
    const f = words.get('F') ?? 0;
    if (g(50) && has('S')) score = Math.max(score, 2);
    if (g(74) && !x && !z && has('R')) peckR = true;
    if (
      (g(76) && (x || z ? x && z && has('K') && has('D') && !has('R') : (words.get('P') ?? 0) >= 10000)) ||
      (g(75) && (x || z) && ['P', 'Q', 'I', 'K'].some(has)) ||
      (g(74) && z && (peckR || (!has('R') && (has('Q') || /\sK\s*[-+]?\d*\.\d*/i.test(t))))) ||
      (g(32) && z && f > 0) ||
      (g(92) && x && z && words.get('X') !== 0 && f > 0 && f <= 25) ||
      ((g(90) || g(94)) && x && z && f > 0 && f < 1)
    )
      return 4;
  }
  if (/(?:^|[^A-Z])T\s*(?:0[1-9]\d\d|(?!00)(\d\d)(?:\1|00))(?!\d)/im.test(code) && !/(?:^|[^A-Z0-9.])G\s*(?:73|8[1-9])(?![\d.])/im.test(code)) score = 2;
  return score;
}

/**
 * 선반(턴닝) 프로그램처럼 보이는지 점수로 판별한다(Y 낱말이 없고 T0101·G96·G71 P Q·U/W·G18 같은 표지).
 * 선택(lathe: 'auto')과 밀링으로 읽을 때의 안내 경고에 쓴다.
 */
export function detectLathe(head: string): boolean {
  return latheScore(head, detectCode(head)) >= LATHE_MIN;
}

/**
 * 568차: 밀링으로 읽었지만 선반일 수도 있는 글 — 선반 점수가 문턱 바로 밑(2·3 — T0101 꼴 공구에 드릴 사이클만 있는 센터 작업 등)이고, 밀링이라 말하는 낱말(Y·G17·공구 교환 M6·
 * 길이 보정 G43·G44)이 없으며 X·Z를 쓴다. 판별은 바꾸지 않고 화면이 「선반으로 읽기」 띠만 보인다
 */
function maybeLathe(head: string): boolean {
  const code = detectCode(head);
  if (/(?:^|[^A-Z#_])(?:Y\s*[-+=[#]?\.?\d|(?:G\s*17|M\s*0?6|G\s*4[34])(?![\d.]))/im.test(code)) return false;
  if (!/(?:^|[^A-Z#_])X\s*[-+=[#]?\.?\d/im.test(code) || !/(?:^|[^A-Z#_])Z\s*[-+=[#]?\.?\d/im.test(code)) return false;
  const n = latheScore(head, code);
  return n >= 2 && n < LATHE_MIN;
}

/** 선반으로 읽는 점수 문턱 */
const LATHE_MIN = 4;

/** 선반 표지 점수(code = detectCode(head)) */
function latheScore(head: string, code: string): number {
  let score = 0;
  if (/(?:^|[^A-Z])T\s*\d{4}(?!\d)/im.test(code)) score += 2;
  // 528차: Sinumerik의 같은 무리 G961·G962(주속 일정 + 분당·그대로 이송)·G971~G973(끄기)도 — 전에는 G961만 쓴 선반이 밀링으로 읽혀 X 지름이 두 배였다
  if (/(?:^|[^A-Z0-9.])G\s*0?9(?:6[12]?|7[1-3]?)(?!\d)/im.test(code)) score += 2;
  // 527차: G96(주속 일정)은 지름을 재는 가로 축이 있어야 하는 선반 기능이다(Sinumerik은 가로 축 MD20100·SCC[축] 없이 고르면 알람 10870 — 검색 요지) —
  // G97보다 2 더(Y 낱말 -4·G17 -2가 있는 밀링은 그대로). 전에는 LIMS=·DIAMON·T 네 자리가 없는 Sinumerik 선반(`G18 … G96 S200 M4`, 점수 3)이 밀링으로 읽혀
  // X 지름을 반지름으로(두 배) 그리고 G96 S200을 200rpm으로 셌다(지름 50 → 22 mm를 F0.2로 5.2초 — 33초)
  if (/(?:^|[^A-Z0-9.])G\s*0?96[12]?(?![\d.])/im.test(code)) score += 2;
  if (/(?:^|[^A-Z0-9.])G\s*7[0-3](?![\d.])[^\n]*\bP\s*\d+[^\n]*\bQ\s*\d+/im.test(code)) score += 3;
  if (linuxLathe(code)) score += 4;
  if (!siemensHeader(head) && !siemensMarks(code)) score += turningMarks(code);
  if (/(?:^|[^A-Z0-9.])G\s*0?7(?![\d.])/im.test(code)) score += 1;
  if (/(?:^|[^A-Z0-9.])G\s*18(?!\d)/im.test(code)) score += 1;
  if (/(?:^|[\s\d.])[UW]\s*[-+]?\.?\d/im.test(code)) score += 1;
  if (/\b(?:lathe|turning|drehen|torno)\b/i.test(head)) score += 2;
  // 524차: Sinumerik 선반의 지름 지정·G96 최고 회전수(T 네 자리·G71 P Q 같은 Fanuc 표지가 없다)
  if (/\bLIMS\s*[=[]/i.test(code)) score += 2;
  // 537차: 지름·반지름 지정 DIAMON 등과 블록만의 X=DAC·DIC·RAC·RIC(…)는 선반의 가로 축(MD20100으로 정한 축)에 거는 명령이라 그것만으로 선반(4) — Siemens 설명서
  // 9.3.6절 「During turning, the dimensions for the transverse axis can be specified in the diameter」. 전에는 2라 G96·G97 없는 `G18 … DIAMON`·`X=RAC(30)` 선반이
  // 밀링으로 읽혀 DIAMON을 버려 X 지름을 반지름으로(두 배) 그리고, DAC 등이 든 블록은 「함수 RAC은 읽지 않음」(이동이 빠짐)이었다
  if (/\b(?:DIAMON|DIAM90|DIAMOF|DIAMCYCOF)\b|=\s*[DR][AI]C\s*\(/i.test(code)) score += 4;
  // 525차: G98·G99는 선반이면 분당·회전당 이송, 밀링이면 고정 사이클의 복귀 높이(CNCCookbook 「On a mill, G98 and G99 control the return point after a canned cycle」) —
  // 밀링 드릴 사이클(G73·G81~G89)이 없는데 G98·G99가 있으면 이송 방식이다(전에는 G96·G97·G50 없는 `G18 G99`·`T0101` 선반 프로그램이 밀링으로 읽혀 F0.2가 mm/분)
  if (/(?:^|[^A-Z0-9.])G\s*9[89](?![\d.])/im.test(code) && !/(?:^|[^A-Z0-9.])G\s*(?:73|8[1-9])(?![\d.])/im.test(code)) score += 2;
  if (/(?:^|[\s\d.])Y\s*[-+]?\.?\d/im.test(code)) score -= 4;
  if (/(?:^|[^A-Z0-9.])G\s*17(?!\d)/im.test(code)) score -= 2;
  return score;
}

/** detectLatheSystem 결과: 체계와(정하지 못했을 때) B·C 체계일 수 있는 표지 코드 */
export interface LatheSystemGuess {
  system: 'A' | 'B' | 'C';
  /** A로 읽지만 B·C 체계일 수 있는 표지(G91, G77·G78·G79 사이클, G20·G21·G24 사이클, 낱말 없는 G70·G71) */
  hints: string[];
}

/**
 * Fanuc 선반 G 코드 체계(A·B·C — Fanuc 선반 설명서의 G 코드 표)를 글로 판별한다. 단순 사이클이 쓰인 꼴로만 정한다:
 * B = G79(끝면) 또는 P·Q 없는 G77·G78(바깥지름·나사)이 좌표와 함께, C = G20·G21·G24가 좌표와 함께(같은 블록에 G0~G3·G32·G33 없이).
 * A 체계 사이클 꼴(G90·G94·G92가 F·좌표와 함께, 다른 이동 G 없이)이 함께 있거나 B·C 꼴이 엇갈리면 정하지 않는다(A + hints)
 */
export function detectLatheSystem(head: string): LatheSystemGuess {
  const code = detectCode(head);
  const coord = /(?:^|[^A-Z])[XZUW]\s*[-+]?(?:\d|\.\d|#|\[)/i;
  const pq = /(?:^|[^A-Z])[PQ]\s*[-+]?(?:\d|\.\d|#|\[)/i;
  const feed = /(?:^|[^A-Z])F\s*[-+]?(?:\d|\.\d|#|\[)/i;
  let b79 = 0;
  let b78 = 0;
  let c = 0;
  let a = 0;
  let inc = 0;
  let cUnits = 0;
  for (const raw of code.split('\n')) {
    if (!/G/i.test(raw)) continue;
    const gs = new Set<number>();
    // 292차: 앞 글자(글자·_·#) 검사를 정규식 뒤돌아보기로 하지 않는다 — iOS Safari 15.4~16.3·Safari 16.0~16.3은 그 꼴을 몰라 이 글이 든 해석 워커가
    // 통째로 읽히지 않았다(SyntaxError — 모든 파일 열기가 「워커를 받지 못했습니다」). 같은 차례·같은 결과: 앞 글자가 걸리면 그 G는 건너뛰고 한 글자 뒤부터 다시 찾는다
    const re = /G\s*(\d{1,3})(\.\d)?(?![\d.])/gi;
    for (let m = re.exec(raw); m; m = re.exec(raw))
      if (/[A-Z_#]/i.test(raw[m.index - 1] ?? '')) re.lastIndex = m.index + 1;
      else if (!m[2]) gs.add(+m[1]!);
    if (!gs.size) continue;
    const xz = coord.test(raw);
    const motion = gs.has(0) || gs.has(1) || gs.has(2) || gs.has(3) || gs.has(32) || gs.has(33);
    if (gs.has(91)) inc++;
    if (gs.has(79) && xz) b79++;
    if ((gs.has(77) || gs.has(78)) && xz && !pq.test(raw)) b78++;
    if ((gs.has(20) || gs.has(21) || gs.has(24)) && xz && !motion) c++;
    if ((gs.has(90) || gs.has(94) || gs.has(92)) && xz && !motion && feed.test(raw)) a++;
    // 낱말 없는 G70·G71(C 체계의 inch·mm — A·B 체계의 G70·G71은 P·Q·U·R 낱말이 있는 사이클)
    if ((gs.has(70) || gs.has(71)) && !/[A-FH-MO-Z]/i.test(raw.replace(/^\s*N\d+/i, ''))) cUnits++;
  }
  if (a === 0) {
    if (c > 0 && b79 === 0) return { system: 'C', hints: [] };
    if (b79 + b78 > 0 && c === 0) return { system: 'B', hints: [] };
  }
  const hints: string[] = [];
  if (inc) hints.push('G91');
  if (b79 + b78) hints.push('G77·G78·G79');
  if (c) hints.push('G20·G21·G24');
  if (cUnits) hints.push('G70·G71');
  return { system: 'A', hints };
}

// ───────────────────────── 실행 ─────────────────────────

interface Frame {
  kind: 'main' | 'm98' | 'g65' | 'ocall' | 'm97';
  ret: number;
  start: number;
  reps: number;
  locals: Map<number, number> | null;
  named: Map<string, number> | null;
  label?: string;
  /** 줄 범위 실행(G70): 이 줄을 실행하면 돌아간다 */
  endLine?: number;
  /** 범위 실행이 끝나면 급속으로 돌아갈 점(G70 시작점)과 그 줄 */
  back?: [number, number, number];
  backLine?: number;
  /**
   * Haas G150 범용 포켓: 층마다 부프로그램을 다시 부른다(프로그램 좌표 — 시작 구멍 x·y, R 평면 r, 마지막 깊이 z, 층 절입 q, 지금 층 깊이 at·층 수 n, G150 줄).
   * 353차 I·J 거친 깎기: step = 패스 간격(0이면 그리지 않음), axis = 패스 자리 축(0 = I — X 자리마다 Y와 나란히, 1 = J), m0 = 첫 층 부프로그램의 첫 이동 번호,
   * plan = 층마다 되풀이할 길(pocketPlan — 아직 만들지 않았으면 undefined, 만들 수 없으면 null),
   * sub = 490차: 부프로그램을 처음 돌리기 시작한 이동 번호(그 층 끝에서 이동 수를 한 번 센 뒤 지움 — pocketLayerEnd)
   */
  pocket?: { x: number; y: number; r: number; z: number; q: number; at: number; n: number; line: number; step: number; axis: number; m0: number; plan?: Float64Array | null; sub?: number };
}

export { affine, applyAffine, composeAffine, diagAbout, invertAffine, rotAbout, ZERO3, type Affine } from './affine';

const MAX_CALL_DEPTH = 64;
/**
 * 사이클 하나 안의 고정 횟수 안전장치(아주 작은 절입·간격이 끝나지 않게): 쪼기는 구멍(G74·G75는 자리)마다, 층은 사이클마다,
 * G12·G13 원과 G76 절입은 블록마다. 닿으면 거기까지 그린 그대로 두고 그 줄에 경고한다(guardStop)
 */
export const PECK_MAX = 10000;
export const LATHE_LAYER_MAX = 9999;
/** 490차: Haas G150 포켓 부프로그램의 이동 한도 — 넘으면 알리고 그림은 그대로(사용자 결정 12-10; 467차가 셈 — 전에는 말없이 다 그림) */
export const G150_MOVE_MAX = 40;
export const RING_MAX = 1000;
export const THREAD_PASS_MAX = 499;
/** 629차: 펼치려고 읽을 때 선반 윤곽의 원호와 그것을 나눈 선분 사이의 가장 먼 거리(mm) */
const TRACE = 0.002;

/** Siemens: 앞쪽 줄에서 처음 나오는 G70/G700(inch)·G71/G710(mm) */
function prescanSiemensUnits(src: NcSource): boolean | undefined {
  const n = Math.min(src.lineCount, 5000);
  for (let i = 0; i < n; i++) {
    const t = sourceLine(src, i);
    const c = t.indexOf(';');
    // 521차: 붙여 쓴 N10G71도(앞 낱말이 글자 하나 + 수일 때만 — 이름 속 글자는 그대로 뺌)
    const m = /(?:^|[^A-Z0-9_]|(?:^|[^A-Z0-9_]|[\d.])[A-Z][-+]?[\d.]+)G0*7(00|0|10|1)(?![0-9])/i.exec(c >= 0 ? t.slice(0, c) : t);
    if (m) return m[1] === '0' || m[1] === '00';
  }
  return undefined;
}

/** 공구를 적은 주석인지(지름 또는 공구 종류 낱말): 프로그램 이름 주석과 가른다 */
const TOOL_WORDS = /(?:END\s*MILL|ENDMILL|\bE\/?M\b|\bFLAT\b|\bBALL|\bBULL|DRILL|\bTAP\b|REAM|\bMILL\b|SPOT|CHAMF|CENTER|\bBOR(?:E|ING)\b|CUTTER|\bSLOT|INSERT|\bTOOL\b)/i;
export function looksLikeTool(text: string): boolean {
  return TOOL_WORDS.test(text) || toolInfoFromComment(text, 'mm').diameter !== undefined;
}

/**
 * 함께 연 파일이 시작하는 줄: "(OPENCAD-JOB-FILE 이름)" 또는 "; OPENCAD-JOB-FILE 이름"(앱이 여러 파일을 한 작업으로 이을 때 넣는다).
 * 줄 번호 → 파일 이름, 없으면 null
 */
export function jobFileLines(src: NcSource, mark = JOB_FILE_MARK): Map<number, string> | null {
  const b = src.bytes;
  let out: Map<number, string> | null = null;
  for (let i = 0; i < src.lineCount; i++) {
    const [s, e] = lineRange(src, i);
    let k = s;
    while (k < e && (b[k] === 32 || b[k] === 9)) k++;
    if (b[k] !== 40 && b[k] !== 59) continue;
    k++;
    while (k < e && b[k] === 32) k++;
    if (e - k < mark.length) continue;
    let ok = true;
    for (let j = 0; j < mark.length && ok; j++) ok = b[k + j] === mark.charCodeAt(j);
    if (!ok) continue;
    const name = jobMarkName(decodeRange(src, k + mark.length, e).replace(/\)\s*$/, '').trim());
    (out ??= new Map()).set(i, name);
  }
  return out;
}

/** 앞쪽 줄에서 처음 나오는 G20/G21(Fanuc 선반 C 체계는 G70/G71)로 표시 단위를 정한다(true = inch) */
function prescanUnits(src: NcSource, systemC = false, from = 0): boolean | undefined {
  const b = new Block();
  const n = Math.min(src.lineCount, from + 5000);
  const inch = systemC ? 700 : 200;
  const mm = systemC ? 710 : 210;
  for (let i = from; i < n; i++) {
    b.reset();
    const [s, e] = lineRange(src, i);
    if (!parseFast(src.bytes, s, e, b, () => {})) continue;
    for (let k = 0; k < b.gCount; k++) {
      const g = b.g[k];
      if (g === inch) return true;
      if (g === mm) return false;
    }
  }
  return undefined;
}

export class Runner extends NcEmitter {
  protected blk = new Block();
  protected dialect: NcDialect;
  protected o: GcodeOptions;

  // 상태
  protected motion = 0; // ×10: 0, 10, 20, 30
  /** 579차: 켜진 공구 끝점 제어가 방향을 I J K로 적는 G43.5인가 */
  private tcpIjk = false;
  protected cycle = 0; // ×10: 0 = 없음, 810…
  protected cycleFresh = true;
  protected initLevel = 0;
  /** 고정 사이클 처음 높이가 추정 안전 높이인지 */
  protected initEst = false;
  protected cz: number | undefined;
  protected cr: number | undefined;
  /** cz·cr를 적은 블록이 G91이었는지(521차 — 뒤 블록이 G90·G91을 바꿔도 적은 때의 뜻 그대로) */
  protected czInc = false;
  protected crInc = false;
  protected cq = 0;
  protected cp = 0;
  /** Haas 쪼기: 첫 절입 I·줄이는 양 J·최소 절입 K(표시 단위) */
  protected cqI = 0;
  protected cqJ = 0;
  protected cqK = 0;
  /** 첫 절입에 더할 길이(Siemens CYCLE83은 첫 깊이를 기준면에서 잰다 — R 점까지의 안전 거리) */
  protected peckFirstExtra = 0;
  /** Siemens 드릴 사이클 이름(sCycle이 부르는 동안만 — 쪼기 안전장치 경고, CYCLE85·86의 바닥 휴지. 없으면 G 코드 사이클) */
  protected peckName: string | undefined;
  /**
   * 565차: Siemens CYCLE83의 쪼기 값 — 깊이마다의 휴지 DTB·물러난 자리의 휴지 DTS·마지막 깊이의 휴지 _DTD(초), 첫 깊이 이송 계수 FRF,
   * 감소량 DAM(음수면 계수 factor와 가장 작은 절입 min), 칩 끊기 물러남 back, 다시 들어갈 때의 틈 gap
   */
  protected peckSie: { every: number; top: number; last: number; frf: number; dam: number; factor: number; min: number; back: number; gap: number } | undefined;
  /** 휴지 P를 적은 사이클(565차 — G82 P 뒤의 G83이 그 휴지를 이어받지 않게) */
  protected cpCode = 0;
  /** 565차: 소수점 없이 적은 큰 Q(100 이상)를 최소 입력 단위로 읽을 때의 나눗수(1이면 적힌 그대로) */
  protected cqDiv = 1;
  /** 569차: 쪼기 I·J·K도 같게(Haas) — 소수점 없는 큰 I가 적힌 그대로면 구멍보다 깊을 때 쓰는 나눗수 셋 */
  protected cqDivs = [1, 1, 1];
  // ── 소수점 없는 좌표(최소 입력 단위) ──
  /** 0이 아닌 X·Y·Z 낱말 수와 그 가운데 소수점 없이 100 이상인 것 */
  protected axisWords = 0;
  protected intBig = 0;

  /** integerUnits면 소수점 없는 좌표 값을 최소 입력 단위로 바꾸고, 아니면 안내용으로 센다 */
  protected integerWords(blk: Block): void {
    const opt = this.o.integerUnits;
    if (opt && blk.corner && !blk.corner.dot) blk.corner = { ...blk.corner, v: blk.corner.v / (this.blockInch ? 10000 : 1000), dot: true };
    for (const L of INT_LETTERS) {
      if (!blk.has[L]) continue;
      if (opt) {
        // 반복 횟수 K(Fanuc 계열 고정 사이클·M98)는 길이가 아니다
        if (L === LK && this.kIsCount(blk)) continue;
        if (!blk.dot[L]) {
          blk.val[L] = blk.val[L]! / (L <= 2 || this.notLength(blk, L) ? 1000 : this.blockInch ? 10000 : 1000);
          blk.dot[L] = 1;
        }
        continue;
      }
      if (L >= LX && L <= LZ) {
        const v = blk.val[L]!;
        if (v !== 0 && !this.notLength(blk, L)) {
          this.axisWords++;
          if (!blk.dot[L] && Math.abs(v) >= 100) this.intBig++;
        }
      }
    }
  }

  /**
   * 569차: 길이가 아닌 낱말(각·배율·시간) — 인치 프로그램에서도 최소 단위가 0.001이다: G4 X·U(초), G68 R·G68.2 I·J·K(도), G51 I·J·K(배율), G16의 각(평면 둘째 축).
   * 전에는 길이처럼 0.0001이라 인치에서 `G4 X1500`이 0.15초, `G68 R45000`이 4.5도, `G51 I2000`이 0.2배였다
   */
  private notLength(blk: Block, L: number): boolean {
    if (L === LX || L === LU) return blk.hasG(40);
    if (L === LR) return blk.hasG(680);
    if (L >= LI && L <= LK) return blk.hasG(682) || blk.hasG(510);
    if (L !== LY && L !== LZ) return false;
    const plane = blk.hasG(170) ? 0 : blk.hasG(180) ? 1 : blk.hasG(190) ? 2 : this.plane;
    return L === AXIS_LETTER[PLANE_AXES[plane]![1]] && (blk.hasG(160) || (this.polar && !blk.hasG(150)));
  }

  /**
   * 이 블록의 K가 반복 횟수인지: M98·M97 블록, 또는 Fanuc 계열(LinuxCNC·Haas가 아닌) 고정 사이클 블록(이 블록에서 켜거나 켜져 있는 사이클 —
   * G80·G0~G3이 같은 블록에 있으면 끈다). 선반 모드는 정면·측면 드릴 G81~G89만(G76 나사의 K는 높이)
   */
  protected kIsCount(blk: Block): boolean {
    if (blk.hasM(98) || blk.hasM(97)) return true;
    if (this.dialect === 'linuxcnc' || this.dialect === 'haas') return false;
    let cyc = this.cycle;
    for (let k = 0; k < blk.gCount; k++) {
      const g = blk.g[k]!;
      if (g === 0 || g === 10 || g === 20 || g === 30 || g === 800) cyc = 0;
      else if (g >= 810 && g <= 890) cyc = g;
      else if (g === 730 || g === 740 || g === 760) cyc = g;
    }
    return this.lathe ? cyc >= 810 && cyc <= 890 : cyc > 0;
  }

  // ── 극좌표(G16) ──
  protected polar = false;
  /** 극 원점(평면 두 축, 프로그램 좌표)·반지름·각(도) */
  protected polarO: [number, number] = [0, 0];
  /** 571차: G90 반지름의 극 중심(작업 원점, Mach3은 G16을 켠 자리) */
  private polarC: [number, number] = [0, 0];
  protected polarR = 0;
  protected polarA = 0;

  /**
   * G16 블록: 반지름(평면 첫 축 낱말)을 G90으로 주면 극 원점 = 작업 원점, G91로 주면 지금 자리.
   * 각(둘째 축 낱말)은 G90이면 그 값, G91이면 앞 각에 더한다. 빠진 값은 앞 값. 결과를 절대 직교 좌표 낱말로 바꾼다
   */
  protected polarBlock(blk: Block): void {
    this.polarAgain = null;
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const L0 = AXIS_LETTER[a0]!;
    const L1 = AXIS_LETTER[a1]!;
    if (!blk.has[L0] && !blk.has[L1]) return;
    const hasR = !!blk.has[L0];
    const hasA = !!blk.has[L1];
    const rv = blk.val[L0]!;
    const av = blk.val[L1]!;
    const abs = this.absolute;
    const apply = (): void => {
      const q = this.progPos();
      if (hasR) {
        this.polarR = rv * this.axScale[a0]!;
        this.polarO = abs ? this.polarC : [q[a0]!, q[a1]!];
      }
      if (hasA) this.polarA = abs ? av : this.polarA + av;
      const t = (this.polarA * Math.PI) / 180;
      blk.has[L0] = blk.has[L1] = 1;
      blk.val[L0] = (this.polarO[0] + this.polarR * Math.cos(t)) / this.axScale[a0]!;
      blk.val[L1] = (this.polarO[1] + this.polarR * Math.sin(t)) / this.axScale[a1]!;
      blk.dot[L0] = blk.dot[L1] = 1;
      blk.axAbs |= (1 << a0) | (1 << a1);
      if (this.log) {
        const from = [0, 1, 2].map((a) => q[a]! / this.axScale[a]!);
        this.log.point(a0, a1, from, from.map((v, a) => (a === a0 ? blk.val[L0]! : a === a1 ? blk.val[L1]! : v)));
      }
    };
    apply();
    // 고정 사이클 반복(K·L)은 같은 낱말을 다시 준 것처럼(G91 각이면 반복마다 더 돈다)
    this.polarAgain = apply;
  }
  /** 이 블록의 극좌표 바꾸기를 한 번 더(고정 사이클 반복용) */
  protected polarAgain: (() => void) | null = null;
  /**
   * 423차: 이 블록의 「끝점까지 직선으로 그림」 알림(프로브 G31·G38.x, 밀링 G33) — G 낱말 자리에서는 끝점을 몰라 모아 두고,
   * 끝점을 셈한 뒤 그 직선이 한도 안일 때만(lineFits — emit과 같은 문턱) 낸다. 넘쳐 그리지 않을 이동에는 BAD_COORD 하나만
   */
  private lineNotes: string[] = [];

  /** 423차: 모아 둔 lineNotes를 낸다(fits가 거짓이면 버림) */
  private flushLineNotes(line: number, fits: boolean): void {
    if (fits) for (const n of this.lineNotes) this.w.add(n, line);
    this.lineNotes.length = 0;
  }

  /** 낱말이 증분인지(블록의 축별 AC/IC 덮어쓰기 → G90/G91) */
  protected incAxis(blk: Block, a: number): boolean {
    return blk.axInc & (1 << a) ? true : blk.axAbs & (1 << a) ? false : !this.absolute;
  }

  /** 보링 시프트(G76·G87·Haas G77): 평면 두 축(프로그램 좌표)과 표시 좌표, Q로 정했는지 */
  protected cShift: [number, number] = [0, 0];
  protected cShiftD: [number, number] = [0, 0];
  protected cShiftQ = false;

  /** 566차: 보링 뒤 비키기(Siemens CYCLE86 RPA·RPO·RPAP) — 평면 두 축·공구 축의 증분, 프로그램 좌표(p)와 표시 좌표(d) */
  protected boreOut: { p: number[]; d: number[] } | null = null;

  /** 프로그램 좌표의 증분 xyz → 표시 좌표 방향(좌표 회전·거울이 있으면 함께 돌린다) */
  protected shownShift(v: number[]): number[] {
    if (!this.xf) return v;
    const o = [0, 0, 0];
    const z = [0, 0, 0];
    applyAffine(this.xf, v, o);
    applyAffine(this.xf, ZERO3, z);
    return o.map((n, a) => n - z[a]!);
  }

  /** 보링 시프트 안내(한 번) */
  protected noteShift(line: number): void {
    if (this.cShiftQ) this.w.add('보링 사이클 시프트 Q는 평면 첫 축 + 방향으로 봄(기계 매개변수에 따라 다름)', line);
    else if (!this.cShift[0] && !this.cShift[1]) this.w.add('보링 사이클에 시프트 양(Q 또는 I·J)이 없음 — 시프트 없이 그림', line);
  }
  protected plane: NcPlane = 0;
  protected blockInch = false;
  protected scale = 1;
  protected absolute = true;
  protected arcAbs = false;
  protected retractR = false;
  protected selTool = -1;
  protected seenM6 = false;
  protected baseWcs = -1;
  /** 작업 좌표계 번호 → 원점의 기계 좌표(표시 단위). 557차: 적지 않은 축은 NaN(모름 — 0으로 지어내지 않는다). -1 = Fanuc·Haas의 밖(공통) 원점 G10 L2 P0·#5201~ */
  protected wcsOff = new Map<number, [number, number, number]>();
  /** 557차: 모르는 값에서 잰 축(비트) — `G91 G10 L2`의 증분, 기준을 모르는 L20. 좌표계끼리의 차이에는 쓰고 기계 자리(G53)에는 쓰지 않는다 */
  private wcsSoft = new Map<number, number>();
  /** 523차: G10 L20으로 지금 자리에서 잰 축(비트 — 557차) — 기준 좌표계 값을 몰라도 둘의 차이는 안다 */
  private wcsRel = new Map<number, number>();
  /** 557차: 이 블록의 식이 모르는 원점 변수를 읽음(#5221=#5221+10 — 증분과 같게). 느린 길로 읽는 블록에서만 새로 시작하므로 낱말은 Block.unsure로 본다 */
  zeroUnsure = false;
  /** 523차: 작업 좌표계를 고르기 전에 절대 좌표로 자리를 잡았는지(전원을 켠 그대로의 G54) */
  private placed = false;
  /** 523차: 지금 모달 이동이 나사 이동(G32·G33, Siemens G34·G35·G331·G332)인지와 K로 받은 리드(표시 단위) */
  private leadMove = false;
  private leadK = 0;
  /** 523차: 이 블록의 이송 직선이 나사 이동(Siemens G331·G332 — siemens.ts가 블록마다 켠다) */
  protected rigidTap = false;
  /** 523차: 탭 사이클이 올라올 때의 회전수(Siemens CYCLE84 SST1, 0 = 내려갈 때와 같음) */
  protected tapOut = 0;
  /** 525차: 보링·리밍 사이클이 올라올 때의 이송(Siemens CYCLE85 RFF, 표시 단위 — 0 = 내려갈 때와 같음) */
  protected outFeed = 0;
  protected g92 = [0, 0, 0];
  protected g52 = [0, 0, 0];
  /** 570차: G92가 적어 둔 값(LinuxCNC 변수 5211~5213 — G92.2는 끄기만 하고 값은 남아 G92.3이 다시 건다)과 켜짐(5210) */
  private g92Par = [0, 0, 0];
  private g92On = false;
  /** 571차: 회전축 A·B·C의 원점 옮김(도) — G92(적어 둔 값과 함께)·G52 */
  private rot92 = [0, 0, 0];
  private rot92Par = [0, 0, 0];
  private rot52 = [0, 0, 0];
  /** 571차: LinuxCNC G28.1·G30.1이 적어 둔 회전 각 */
  private rotHome: Record<number, number[]> = {};
  protected off = [0, 0, 0];
  protected stored28: [number, number, number] | null = null;
  protected stored30: [number, number, number] | null = null;
  protected peck: number;

  // 반경 보정
  protected dReg: number | undefined;
  protected dDirect: number | undefined;
  protected radiusGeo = new Map<number, number>();
  protected radiusWear = new Map<number, number>();
  /** 567차: 프로그램이 G10으로 적은 공구 길이 값(H 번호 → 형상, 마모) — 그림은 바뀌지 않고 이동 상태의 「G43 H1(120.5)」에만 */
  protected lenGeo = new Map<number, number>();
  protected lenWear = new Map<number, number>();
  /** LinuxCNC G10 L1·L10·L11 Q: 공구 번호 → 선반 공구 방향(0~9) */
  protected orientGeo = new Map<number, number>();
  /** LinuxCNC G41.1/G42.1 L: 선반 공구 방향(없으면 0) */
  protected lDirect = 0;

  // 좌표 변환(거울·배율·회전) — 없으면 null(빠른 길)
  protected mirrorXf: { c: number[]; s: number[] } | null = null;
  protected scaleXf: { c: number[]; f: number[] } | null = null;
  protected rotXf: { c: number[]; deg: number; plane: NcPlane } | null = null;
  protected wcsRot = new Map<number, number>();
  /** 가장 바깥 변환(Siemens 프레임) — 프로그램 좌표 → 작업 좌표 */
  protected progXf: Affine | null = null;
  /** G68.2·Haas G268 기울인 작업 평면(G68 회전 등 바깥) */
  protected tiltXf: Affine | null = null;
  protected xf: Affine | null = null;
  protected xfInv: Affine | null = null;
  protected pp = new Float64Array(3);
  protected ppT = new Float64Array(3);
  protected initLevelProg = 0;
  /** 축 낱말 값 → 표시 단위(단위 배율 × 선반 지름이면 X에 0.5) */
  protected axScale = new Float64Array([1, 1, 1]);
  protected tt = new Float64Array(3);

  // 선반
  protected lathe = false;
  /** Fanuc 계열 선반(A 체계): U·W 증분, G90/G92/G94 사이클, G98/G99 이송 단위, G50 좌표 설정 */
  protected fanucLathe = false;
  /** Fanuc 선반 G 코드 체계(B·C는 latheSysCode가 A 체계 뜻으로 바꾼다) */
  protected latheSys: 'A' | 'B' | 'C' = 'A';
  protected css = false;
  protected cssV = 0;
  /** 383차: this.speed가 G96 주속 일정이 셈한 회전수인지(G96 밖에서 S를 받으면 끔) — 이동의 MODAL_CSS(상태 줄은 셈 회전수만 정수 글) */
  protected cssRpm = false;
  protected maxRpm = 0;
  protected lcmd = 0;
  protected rangeEnd = -1;
  protected boxX = NaN;
  protected boxZ = NaN;
  protected roughD = 0;
  protected roughE = 0;
  /** LinuxCNC G70~G72 블록의 D(보정 번호로 읽기 전에 떼어 둔 값, 없으면 NaN) */
  protected g7xD = NaN;
  protected g73: [number, number, number] = [0, 0, 1];
  /** 566차: 한 블록 꼴 G73(Haas·Fanuc 10/11)의 D = 패스 수(0 = 두 블록 꼴) */
  protected g73D = 0;
  protected peckE = 0;
  /** 567차: 한 블록 꼴 G74·G75(Haas·Fanuc 10/11)의 D = 바닥에서 비키는 양(보정 번호로 읽기 전에 떼어 둔 값) */
  protected peckD = 0;
  protected thread: { m: number; dmin: number; d: number; r: number; a: number } = { m: 1, dmin: 0, d: 0, r: 0, a: 0 };
  /** 한 블록 꼴 G76(Haas·Fanuc 10/11)의 D = 첫 절입(보정 번호로 읽기 전에 떼어 둔 값, 없으면 NaN — 351차) */
  protected threadD = NaN;

  // 프로그램 흐름
  protected pc = 0;
  protected ended = false;
  protected started = false;
  protected stack: Frame[] = [];
  /** 529차: G66 모달 매크로(부를 O 줄·되풀이 L·G66 블록의 인수, 건 부르기 깊이 — G67이 끈다). 530차: each = G66.1(블록마다 부르기). 533차: named = Okuma MODIN의 인수(okumaModal) */
  protected g66: { start: number; reps: number; locals: Map<number, number>; depth: number; each?: boolean; named?: Map<string, number> } | null = null;
  protected globals = new Map<number, number>();
  protected namedGlobals = new Map<string, number>();
  protected loops: { m: number; line: number }[] = [];
  protected oIndex: Map<number, number> | null = null;
  /** 530차: 글자가 든 Okuma 부프로그램 이름 → 줄(oNameIndex) */
  protected oNames: Map<string, number> | null = null;
  /** 532차: Okuma OSP 프로그램(looksOkuma) — 변수 이름·글자 블록 이름을 읽는다(parseSlow의 okumaNames) */
  okuma = false;
  /** 532차: Okuma 글자 블록 이름(NEND·NAL06) → 줄들(findLabel) */
  protected okLabels: Map<string, number[]> | null = null;
  /** 함께 연 파일이 시작하는 줄(JOB_FILE_MARK 주석 줄) → 파일 이름. 없으면 null */
  protected jobLines: Map<number, string> | null = null;
  protected nIndex: Map<number, number[]> | null = null;
  protected oCodes: Map<string, { line: number; kw: string }[]> | null = null;
  protected ifTaken = new Map<string, boolean>();
  protected repeatLeft = new Map<string, number>();
  protected maxBlocks: number;
  protected hitLimit = false;

  constructor(src: NcSource, opts: GcodeOptions, dialect: NcDialect, private readonly headOf: () => string) {
    super(src, opts.initialPosition, opts.maxMoves);
    const head = headOf;
    this.o = opts;
    this.dialect = dialect;
    this.tiltView(null, null, this.off);
    // Okuma OSP: 시스템 변수·NLAP 등은 읽지 않으므로 띠와 경고로 알린다(G15 H는 작업 좌표계로, 530차: CALL O… Q…·RTS는 부프로그램 부르기로,
    // 532차: VC·지역 변수, CALL의 인수, IF [조건] N…·GOTO N…은 읽음, 533차: MODIN·MODOUT과 작업 원점 VZOFX·VZOFY·VZOFZ도 읽음)
    if ((dialect === 'fanuc' || dialect === 'iso') && src.lineCount > 0 && looksOkuma(head())) {
      this.okuma = true;
      this.notices.push({ kind: 'dialect', dialect: 'okuma' });
      this.w.add('Okuma OSP 프로그램으로 보임 — 작업 원점(VZOF…) 밖의 시스템 변수·NLAP은 읽지 않아 경로가 모자랄 수 있음');
    }
    const latheAuto = opts.lathe === 'auto' && detectLathe(head());
    if (latheAuto) this.notices.push({ kind: 'lathe-auto' });
    else if (opts.lathe === 'auto' && src.lineCount > 0 && maybeLathe(head())) this.notices.push({ kind: 'lathe-maybe' });
    if (opts.lathe === true || latheAuto) {
      this.lathe = true;
      this.latheMode = true;
      // 44차: Siemens는 Fanuc 선반 코드(G90·G94·G92 단순 사이클, U·W 증분, G 코드 체계)가 없다 — G90 X Z가 단순 사이클로 그려지던 것을 고침.
      // 지름 지정(DIAMON)·회전당 이송(G95)은 Siemens 선반의 흔한 기본이라 Fanuc 선반과 같게 둔다
      this.fanucLathe = dialect !== 'linuxcnc' && dialect !== 'grbl' && dialect !== 'siemens';
      const turnDefaults = this.fanucLathe || dialect === 'siemens';
      this.plane = 1;
      this.xMul = (opts.latheDiameter ?? turnDefaults) ? 0.5 : 1;
      // Fanuc 선반은 켜질 때 회전당 이송(G99)이 흔하다
      if (turnDefaults) this.feedMode = 95;
      // 선반의 기계 원점은 +X·+Z 쪽(공구대가 멀리 물러난다)
      this.machSafeAxes = 5;
      // Fanuc 선반 G 코드 체계: 고르지 않았으면 단순 사이클 꼴로 판별(정할 수 없으면 A — B·C 표지가 있으면 띠·경고)
      if (this.fanucLathe) {
        const want = opts.latheSystem && opts.latheSystem !== 'auto' ? opts.latheSystem : null;
        if (want) this.latheSys = want;
        else if (src.lineCount > 0) {
          const guess = detectLatheSystem(head());
          this.latheSys = guess.system;
          if (guess.system !== 'A') this.notices.push({ kind: 'lathe-system', system: guess.system });
          else if (guess.hints.length) {
            this.notices.push({ kind: 'lathe-system', system: 'A', hints: guess.hints });
            this.w.add(`Fanuc 선반 G 코드 B·C 체계일 수 있음(${guess.hints.join(' · ')}) — A 체계로 읽음`);
          }
        }
      }
    } else if (opts.lathe === undefined && src.lineCount > 0 && detectLathe(head()))
      this.w.add('선반 프로그램으로 보임 — 선반 모드로 읽으면 X를 지름으로 보고 선반 사이클을 그림');
    // 608차: Fanuc의 G00은 블록 끝에서 선다(30i 사용자 설명서 4.1절 「is decelerated at the end of a block」 · 「after confirming the in-position」)
    this.rapidStops = dialect === 'fanuc';
    if (opts.rotary) this.setRotary(opts.rotary === true ? {} : opts.rotary);
    if (opts.turns) this.turnLog = [];
    // C 체계 선반은 G70/G71이 inch/mm(G20/G21은 단순 사이클)
    const unitsC = dialect === 'siemens' || this.latheSys === 'C';
    const pre = dialect === 'siemens' ? prescanSiemensUnits(src) : prescanUnits(src, this.latheSys === 'C', opts.from);
    // 585차: 이어 돌리는 프로그램은 첫 프로그램의 단위로 그리고, 단위 코드가 없으면 앞 프로그램이 끝난 단위 그대로다
    const was = opts.carry?.end;
    this.displayInch = was?.inch ?? pre ?? opts.units === 'inch';
    if (pre === undefined && src.lineCount > 0 && !was)
      this.w.add(unitsC ? `단위 코드(G70/G71)가 없어 ${this.displayInch ? 'inch' : 'mm'}로 봄` : `단위 코드(G20/G21)가 없어 ${this.displayInch ? 'inch' : 'mm'}로 봄`);
    this.blockInch = was ? (pre ?? (was.more as GcodeEnd).blockInch) : this.displayInch;
    this.noteInch = this.blockInch;
    this.updateScale();
    this.tol = this.displayInch ? 0.0001 : 0.002;
    this.rapidFeed = this.displayInch ? 400 : 10000;
    if (opts.machine) {
      const mc = this.applyMachine(opts.machine);
      this.haasCalls = opts.machine.haasCalls;
      // 562차: 앱 설정의 G54 원점·G28 기준점 X도 선반은 지름으로 — 전에는 프로그램의 `G10 L2 P1 X`와 같은 값을 넣어도 설정만 두 배 먼 곳이었다.
      // 563차: 반지름으로 시작하는 방언(LinuxCNC G8)·옵션도 — 앱에 기억하는 설정은 어느 파일에서든 한 뜻(칸 밑 글 「선반의 X는 지름」)
      if (this.lathe) for (const v of [mc.offset, mc.reference]) if (v) v[0] /= 2;
      this.o = { ...opts, machineOffset: opts.machineOffset ?? mc.offset, referencePoint: opts.referencePoint ?? mc.reference };
    }
    if (opts.rapidFeed) this.rapidFeed = opts.rapidFeed;
    // 안전 확인: 공구 길이 보정(G43)은 밀링 Fanuc 계열에서, 주축은 GRBL(레이저 M3 S0)이 아니면
    this.checkNumbers = opts.checkToolNumbers !== false;
    this.checkTlc = !this.lathe && dialect !== 'grbl' && dialect !== 'siemens';
    this.h0Zero = dialect === 'fanuc' || dialect === 'haas' || dialect === 'iso';
    this.checkSpindle = dialect !== 'grbl';
    this.grbl11 = dialect === 'grbl' && !this.lathe && (src.lineCount === 0 || !/grblhal/i.test(head()));
    // 566차: LinuxCNC G73·G83의 틈은 0.010 inch(0.254 mm) — 설명서 G83 「Rapid move back down to the current hole bottom, less .010 of an inch or 0.254 mm」,
    // G73 「Rapid up .010 of an inch or 0.254 mm」(전에는 다른 방언처럼 정한 값 0.5 mm)
    this.peck = opts.peckClearance ?? (dialect === 'linuxcnc' ? (this.displayInch ? 0.01 : 0.254) : this.displayInch ? 0.02 : 0.5);
    this.arcAbs = !!opts.arcCenterAbsolute;
    this.maxBlocks = opts.maxBlocks ?? Math.max(src.lineCount * 20, 5_000_000);
    if (opts.workOffsets)
      for (const [k, v] of Object.entries(opts.workOffsets)) {
        const idx = wcsIndexFromName(k);
        if (idx >= 0) {
          this.wcsOff.set(idx, [v[0], v[1], v[2]]);
        }
      }
    if (opts.seats !== false && !this.lathe && !opts.reach) this.seats = opts.seats ?? seatTable(seatNotesIn(src));
    if (opts.reach) {
      this.reach = opts.reach;
      opts.reach.start(this.displayInch, this.lathe);
      this.wcsOff.set(REACH_BASE, [0, 0, 0]);
      if (!was) {
        // 모르는 자리도 표가 든 자리다
        this.known = 7;
        this.pos.fill(opts.reach.lost);
        this.mb.setLast(this.pos[0]!, this.pos[1]!, this.pos[2]!);
      }
      this.updateOff();
    }
    this.jobLines = jobFileLines(src);
    this.stack.push({ kind: 'main', ret: -1, start: 0, reps: 1, locals: new Map(), named: new Map() });
    if (opts.steps) this.log = new StepLog();
    if (was) this.resume(was);
    if (opts.from) {
      // 뒤집어 물렸으면 앞 프로그램이 끝난 자리는 공작물에서 본 자리가 아니고, 기준 좌표계도 이 프로그램이 처음 고르는 것이다
      this.pc = opts.from;
      this.known = this.reach ? 7 : 0;
      this.baseWcs = -1;
      this.updateOff();
    }
    if (this.seats) this.firstSeat(this.seats);
  }

  /**
   * 645차: 처음 자리의 좌표계를 쓰는 글이면 그것이 기준이다 — 공구 차례에 따라 둘째 자리부터 깎는 파일도 처음 자리에서 잰 값으로 그린다.
   * 쓰지 않는 글(다시 시작하려고 뒤만 남긴 파일)은 전처럼 처음 고른 것이 기준이다: 좌표계가 하나뿐이면 화면의 값이 프로그램의 값과 같아야 한다. 일의 양: 그 낱말이 처음 나오는 줄까지
   */
  private firstSeat(seats: SeatTable): void {
    const name = Object.keys(seats)[0]!;
    const words = [name, name.replace(/^G54\.1 /, 'G154 ')].map((w) => w.replace(' ', ''));
    const says = (line: number): boolean => {
      const t = splitComments(sourceLine(this.src, line), null).toUpperCase().replace(/\s/g, '');
      return words.some((w) => {
        for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) if (!/[\d.]/.test(t[i + w.length] ?? '')) return true;
        return false;
      });
    };
    let at = 0;
    while (at < this.src.lineCount && !says(at)) at++;
    if (at === this.src.lineCount) return;
    for (let i = 0; i < 400; i++)
      if (this.wcsLabel(i) === name) {
        this.baseWcs = i;
        return this.updateOff();
      }
  }

  /** 585차: 프로그램이 끝나도 컨트롤러의 표에 남는 것(작업 원점·공구 보정·공통 변수) */
  private kept(): Map<unknown, unknown>[] {
    return [this.wcsOff, this.wcsSoft, this.wcsRel, this.wcsAng, this.wcsRot, this.globals, this.radiusGeo, this.radiusWear, this.lenGeo, this.lenWear, this.orientGeo];
  }

  protected override resume(s: NcEnd): void {
    super.resume(s);
    const m = s.more as GcodeEnd;
    this.kept().forEach((to, k) => {
      for (const [key, v] of m.kept[k]!) to.set(key, Array.isArray(v) ? v.slice() : v);
    });
    this.baseWcs = m.baseWcs;
    this.selTool = m.selTool;
    this.seenM6 = m.seenM6;
    this.updateOff();
  }

  protected override leave(): NcEnd {
    const more: GcodeEnd = {
      kept: this.kept(),
      // 좌표계를 고르지 않고 자리를 잡았으면 그 좌표가 기준이다(selectWcs와 같게)
      baseWcs: this.baseWcs < 0 && this.placed && this.dialect !== 'siemens' ? this.wcs : this.baseWcs,
      blockInch: this.blockInch,
      selTool: this.selTool,
      seenM6: this.seenM6,
    };
    return { ...super.leave(), more };
  }

  /** 함께 연 파일 경계에 닿음: 주 프로그램이면 끝(true), 부프로그램이 M99 없이 파일 끝에 닿았으면 M99처럼 돌아간다 */
  protected jobFileEnd(): boolean {
    const f = this.stack[this.stack.length - 1]!;
    if (f.kind === 'main') {
      this.ended = true;
      return true;
    }
    if (f.pocket && this.pocketLayerEnd(f)) return false;
    if (f.reps > 1) {
      f.reps--;
      this.pc = f.start;
      return false;
    }
    this.stack.pop();
    this.pc = f.ret;
    return false;
  }

  // ── 627차: 돈 블록의 차례(steps.ts) ──
  protected log: StepLog | null = null;
  said: number[] | null = null;
  /** 프로그램의 좌표로(적은 단위) */
  protected told(p: readonly number[]): [number, number, number] {
    const q = [p[0]! - this.off[0]!, p[1]! - this.off[1]!, p[2]! - this.off[2]!];
    if (this.xfInv) applyAffine(this.xfInv, q, q);
    return [q[0]! / this.axScale[0]!, q[1]! / this.axScale[1]!, q[2]! / this.axScale[2]!];
  }
  /** 블록을 돈 뒤: 갈래였나, 어떤 코드를 적었나, 켜진 틀이 달라졌나 */
  private logged(log: StepLog, blk: Block, line: number, tools: number): void {
    if (blk.ctrl) log.flag(STEP_CTRL);
    else if (!blk.words && blk.assigns.length) log.flag(STEP_SET);
    for (let k = 0; k < blk.gCount; k++) log.code(line, blk.g[k]!);
    for (let k = 0; k < blk.mCount; k++) log.code(line, CODE_M + blk.m[k]!);
    if (this.toolChanges !== tools) log.code(line, CODE_T + this.tool);
    if (this.stack[this.stack.length - 1]!.pocket) log.bad(POCKET, line);
    log.hole = null;
    // LinuxCNC의 G52는 G92와 같은 값을 쓴다(설명서 「Numbered Parameters」 #5211 ~)
    log.frame(this.xf, this.off, this.linuxcnc ? this.g92 : this.g52, this.scale);
  }
  protected override missingProgram(name: string, msg: string, line: number): void {
    super.missingProgram(name, msg, line);
    this.log?.bad(NOT_FOUND(name), line);
  }
  protected override dwell(sec: number): void {
    if (sec > 0 && this.log) {
      this.log.wait(sec);
      this.log.code(this.pc - 1, CODE_DWELL + Math.min(1e9, Math.round(sec * 1000)));
    }
    super.dwell(sec);
  }
  /** 식이 읽은 변수: 넣은 적이 없는 값과 기계의 상태는 프로그램의 글만으로 모른다. 매크로가 받지 않은 인수(빈 값)는 안다 */
  private readVar(log: StepLog, ref: GVarRef, v: number | undefined): void {
    if (ref === 0) return;
    const line = this.pc - 1;
    if (typeof ref === 'number' && ref >= 1000 && !(this.linuxcnc && ref <= 5000)) {
      const at = ref > 5040 ? ref - 5041 : ref - 5001;
      const known = v !== undefined && ((ref >= 4001 && ref <= 4320) || (at >= 0 && at < 3 && (this.known & (1 << at)) !== 0 && this.machHigh === 0));
      if (!known) log.bad(SYSTEM(`#${ref}`), line);
      return;
    }
    if (v !== undefined) return;
    if (typeof ref === 'number' && ref <= 33 && !this.linuxcnc && this.stack.some((f) => f.kind === 'g65')) return;
    log.bad(NO_VALUE(typeof ref === 'number' ? `#${ref}` : `#<${ref}>`), line);
  }

  run(): void {
    const src = this.src;
    const blk = this.blk;
    const { log } = this;
    const bytes = src.bytes;
    const cm: number[] = [];
    const onComment = (cs: number, ce: number): void => {
      cm.push(cs, ce);
    };
    while (!this.ended) {
      // 글 끝: 여러 파일 작업이면 마지막 파일의 부프로그램이 M99 없이 끝에 닿은 것이니 돌아간다
      if (this.pc >= src.lineCount) {
        if (!this.jobLines || this.jobFileEnd()) break;
        continue;
      }
      const line = this.pc++;
      if (++this.blocks > this.maxBlocks) {
        this.w.add(`실행 블록이 ${this.maxBlocks}개를 넘어 멈춤(끝없는 반복일 수 있음)`, line);
        this.hitLimit = true;
        break;
      }
      // 53차: 이동 없이 도는 끝없는 고리
      if (this.idleStop(line)) {
        this.hitLimit = true;
        break;
      }
      // 함께 연 다음 파일: 주 프로그램은 여기서 끝, 부프로그램이 M99 없이 파일 끝에 닿으면 돌아간다
      if (this.jobLines?.has(line)) {
        if (this.jobFileEnd()) break;
        continue;
      }
      blk.reset();
      cm.length = 0;
      log?.begin(line, this.stack.length - 1, (this.cycle ? STEP_CYCLE : 0) | (this.absolute ? 0 : STEP_INC), this.motion / 10, this.mb.count);
      const [s, e] = lineRange(src, line);
      if (s === e) continue;
      let ok = parseFast(bytes, s, e, blk, onComment);
      if (ok) for (let k = 0; k < cm.length; k += 2) blk.comments.push(decodeRange(src, cm[k]!, cm[k + 1]!));
      if (!ok) {
        blk.reset();
        this.zeroUnsure = false;
        if (log) this.said = [];
        try {
          parseSlow(decodeRange(src, s, e), blk, this);
          log?.read(this.said!);
          ok = true;
        } catch (err) {
          if (!(err instanceof ExprError)) throw err;
          this.w.add(`읽을 수 없는 블록 — ${err.message}`, line);
          log?.bad(BAD_BLOCK, line);
          // 469차: 고정 사이클 시작·끄기 G를 든 줄은 앞 모달 사이클을 대신하려던 것 — 못 읽었으면 끈다(G80과 같음 — 앞 사이클로 뒤 자리 구멍을 그리지 않게).
          // 470차: 이동 꼴 G(G0~G3 등)를 든 줄도 바른 블록이면 그 G가 사이클을 껐을 것 — 같이 끈다. 이동 모달은 그대로 둔다
          // (깨진 줄의 이동 꼴을 뒤 줄에 물려줄지는 결정 거리). 그런 G 없는 깨진 이동은 앞 사이클이 그대로 남는다. 선반은 latheCode가 따로 읽어 뺀다
          if (this.cycle && !this.lathe && cycleCancelWordIn(decodeRange(src, s, e), this.dialect === 'haas')) this.cancelCycle();
          // 53차: 깨진 블록이 든 끝없는 고리
          if (this.badBlockStop(line)) {
            this.hitLimit = true;
            break;
          }
          continue;
        }
      }
      if (blk.blockDelete && this.o.blockDelete) {
        if (line === this.rangeEnd) {
          // G70의 범위가 지우는 블록에서 끝남: 시작점으로 돌아오는 이동은 G70 줄의 것이다
          this.endRange();
          if (this.limitReached(this.pc - 1)) break;
        }
        continue;
      }
      const tools = this.toolChanges;
      this.exec(blk, line);
      if (log) this.logged(log, blk, line, tools);
      this.blockDone();
      if (line === this.rangeEnd) this.endRange();
      if (this.limitReached(line)) break;
      // 54차: 같은 상태로 되돌아오는 끝없는 고리(증분 이동을 되풀이하는 WHILE·GOTO·o-코드)
      if (this.pc <= line && this.repeatStop(line, this.pc, this.blocks, () => this.loopSig())) {
        this.hitLimit = true;
        break;
      }
    }
    if (this.hitLimit) log?.bad(ENDLESS, this.pc - 1);
  }

  /** 54차: 고리 상태 서명 — 부르기 틀(번호·남은 횟수), WHILE·DO 틀, o-코드 반복 남은 횟수·조건 갈래, G70 범위 끝(repeatStop) */
  protected loopSig(): string {
    // G150 포켓 틀은 층 수도 반복 상태(층마다 같은 부프로그램 줄로 되돌아간다 — 352차)
    return `${this.stack.map((f) => `${this.frameId(f)}.${f.reps}${f.pocket ? `.${f.pocket.n}` : ''}`).join(',')}|${this.loops.map((l) => `${l.m}.${l.line}`).join(',')}|${[...this.repeatLeft].join(';')}|${[...this.ifTaken].join(';')}|${this.rangeEnd}`;
  }

  /** 이동 한도에 닿았으면(또는 G7x 구간 상한으로 멈췄으면) 그 줄에 한 번 경고하고 true(읽기를 멈춘다) */
  protected limitReached(line: number): boolean {
    if (!this.mb.full()) return false;
    if (!this.hitLimit) {
      this.w.add(`이동이 ${this.maxMoves}개를 넘어 나머지는 읽지 않음`, line);
      this.noteCut(line);
    }
    this.hitLimit = true;
    return true;
  }

  /** 식의 FIX·FUP를 Fanuc 매크로 B처럼(소수 버림·올림 — 음수도 절댓값 기준). LinuxCNC 등은 floor·ceil */
  get fanucRounding(): boolean {
    return this.dialect === 'fanuc' || this.dialect === 'iso' || this.dialect === 'haas';
  }
  /** 543차: 주축 고르기 낱말 `$n`을 읽는 방언(SlowEnv) */
  get linuxcnc(): boolean {
    return this.dialect === 'linuxcnc';
  }

  // ── 변수 ──
  /**
   * 변수 값. LinuxCNC에서 이 범위(주 프로그램·o-코드 부프로그램마다 따로)에 없는 지역 이름 변수(#<이름>)를 읽으면 LinuxCNC는
   * "Named parameter not defined" 오류로 멈추므로 경고한다(여기서는 빈 값 — 낱말을 빼거나 식에서 0). 전역(#<_이름>)은
   * LinuxCNC가 미리 정한 것(#<_x> 등)이 많아 보지 않는다
   */
  get(ref: GVarRef): number | undefined {
    const v = this.lookup(ref);
    if (this.log) this.readVar(this.log, ref, v);
    if (v === undefined && typeof ref === 'string' && this.dialect === 'linuxcnc' && !ref.startsWith('_'))
      this.w.add(`지역 이름 변수 #<${ref}>가 이 범위에서 정해지지 않음 — LinuxCNC는 오류(빈 값으로 읽음)`, this.pc - 1);
    return v;
  }
  /** 변수가 있는지(EXISTS — 경고 없이) */
  has(ref: GVarRef): boolean {
    return this.lookup(ref) !== undefined;
  }
  protected lookup(ref: GVarRef): number | undefined {
    const f = this.stack[this.stack.length - 1]!;
    const zo = this.zeroRef(ref);
    if (zo) {
      this.stateVer++;
      const o = this.wcsOff.get(zo[1])?.[zo[0]] ?? NaN;
      if (!this.wcsSure(zo[1], zo[0])) this.zeroUnsure = true;
      return Number.isNaN(o) ? undefined : o / this.axScale[zo[0]]!;
    }
    if (typeof ref === 'string') {
      if (ref.startsWith('_')) return this.namedGlobals.get(ref);
      return f.named?.get(ref) ?? this.namedGlobals.get(ref);
    }
    if (ref === 0) return undefined;
    if (ref >= 1 && ref <= 33) return f.locals?.get(ref);
    // 54차: 시스템 변수(위치·모달·공구 등 — 이동으로 바뀐다)를 읽으면 고리 상태가 바뀐 것으로 본다(repeatStop)
    if (ref >= 1000) this.stateVer++;
    if (ref >= 5001 && ref <= 5003) return this.progCoord(ref - 5001);
    if (ref >= 5021 && ref <= 5023) return this.pos[ref - 5021];
    if (ref >= 5041 && ref <= 5043) return this.progCoord(ref - 5041);
    // 570차: LinuxCNC G92·G52의 켜짐과 값(설명서 「Numbered Parameters」) — 전에는 늘 0
    if (ref >= 5210 && ref <= 5213 && this.linuxcnc) return ref === 5210 ? +this.g92On : this.g92Par[ref - 5211]! / this.axScale[ref - 5211]!;
    if (ref >= 5214 && ref <= 5425 && this.linuxcnc) {
      const v = this.lcncVar(ref);
      if (v !== undefined) return v;
    }
    // 569차: Fanuc의 모달 정보(시스템 변수 표 — #4001 이동·#4002 평면·#4007 보정·#4009 고정 사이클·#4010 복귀·#4107 D·#4109 F·#4111 H·#4119 S). 다른 매크로 판은 지금 블록 값이 200 뒤다.
    // 전에는 #4109·#4119가 빈 값이라 매크로가 되돌리는 `F#12`가 F0이 되었고, 고정 사이클 중의 #4001이 81이었다. G 묶음 번호는 밀링 표라 선반에서는 F·S만
    if (this.dialect === 'fanuc' || this.dialect === 'iso') {
      if (ref >= 4201 && ref <= 4320) ref -= 200;
      if (ref === 4109) return this.feedMode === 93 ? this.feed : this.feed / this.scale;
      if (ref === 4119) return this.css ? this.cssV : this.speed;
      if (!this.lathe) {
        if (ref === 4001) return this.motion / 10;
        if (ref === 4002) return 17 + this.plane;
        if (ref === 4007) return 40 + this.comp;
        if (ref === 4009) return this.cycle ? this.cycle / 10 : 80;
        if (ref === 4010) return this.retractR ? 99 : 98;
        if (ref === 4107) return Math.max(0, this.dNum);
        if (ref === 4111) return Math.max(0, this.hNum);
      }
    }
    if (ref === 4001) return this.cycle ? this.cycle / 10 : this.motion / 10;
    if (ref === 4003) return this.absolute ? 90 : 91;
    if (ref === 4006) return this.blockInch ? 20 : 21;
    if (ref === 4120) return this.tool;
    if (ref === 5400 || ref === 4014) return 54 + this.wcs;
    return this.globals.get(ref);
  }
  protected setVar(ref: GVarRef, v: number | undefined): void {
    // 596차: #3006 = n(글)은 글을 보이고 멈춘다
    if (typeof ref === 'number' && ref >= 1000 && !(this.linuxcnc && ref <= 5000)) this.log?.bad(SYSTEM(`#${ref}`), this.pc - 1);
    if (ref === 3006 && this.fanucRounding) this.noteBreak(BREAK_STOP, this.pc - 1);
    // 569차: #3000 = n(글)은 알람으로 멈춘다(MachMotion 「Generates alarm. Gcode will be stop」 — Fanuc·Haas 매크로) — 전에는 말없이 지나갔다. 앱이 모르는 값 때문에 온 자리일 수 있어 그리기는 잇는다
    if (ref === 3000 && v && this.fanucRounding) this.w.add('#3000 알람 — 기계는 여기서 멈춤, 뒤는 이어서 그림', this.pc - 1);
    // 54차: 변수 대입은 고리 상태를 바꾼다(repeatStop)
    this.stateVer++;
    const f = this.stack[this.stack.length - 1]!;
    const zo = this.zeroRef(ref);
    if (zo) {
      // 533차: Okuma VZOFX·VZOFY·VZOFZ, 557차: #5221~ = 그 좌표계의 G10 L2 그 축(빈 값은 그대로)
      if (v !== undefined) {
        const cur = this.wcsCopy(zo[1]);
        const bit = 1 << zo[0];
        cur[zo[0]] = v * this.axScale[zo[0]]!;
        this.putWcs(zo[1], cur, this.pc - 1, bit, this.zeroUnsure ? bit : 0);
      }
      return;
    }
    if (typeof ref === 'string') {
      const m = ref.startsWith('_') ? this.namedGlobals : (f.named ??= new Map());
      if (v === undefined) m.delete(ref);
      else m.set(ref, v);
      return;
    }
    if (ref <= 0) return;
    if (ref >= 5211 && ref <= 5213 && this.linuxcnc) this.g92Par[ref - 5211] = (v ?? 0) * this.axScale[ref - 5211]!;
    // 574차: #5230= … 은 원점 변수 #5221=처럼 그 좌표계의 G10 L2 R과 같게(전에는 보통 변수라 회전 없이 그렸다)
    const rr = v === undefined ? -1 : this.rotRef(ref);
    if (rr >= 0) return this.putRot(rr, v!);
    const ar = v === undefined ? null : this.angRef(ref);
    if (ar) return this.putAng(ar[1], ar[0], v!, this.pc - 1);
    const m = ref <= 33 ? (f.locals ??= new Map()) : this.globals;
    if (v === undefined) m.delete(ref);
    else m.set(ref, v);
  }

  /**
   * 573차: LinuxCNC 번호 변수(설명서 「Numbered Parameters」 — 읽음, 축 차례 X Y Z A B C) — #5420~#5425 지금 좌표계의 지금 자리, #5214~#5216 G92·G52의 회전축 몫,
   * #5224~#5226(G55 #5244~ …) 작업 좌표계의 회전축 원점. 회전축 값은 감는 동안만 안다. 전에는 빈 값이라 `#1=#5422` 뒤 `G0 Z#1`이 0으로 갔다
   */
  private lcncVar(ref: number): number | undefined {
    if (ref >= 5420 && ref <= 5422) return this.progCoord(ref - 5420);
    const rr = this.rotRef(ref);
    if (rr >= 0) return this.wcsRot.get(rr) ?? 0;
    if (!this.rotAxis) return undefined;
    if (ref >= 5423) return this.ang[ref - 5423]! - this.angOff(ref - 5423);
    if (ref <= 5216) return this.rot92Par[ref - 5214];
    const ar = this.angRef(ref);
    if (!ar) return undefined;
    // 적지 않은 축은 기준 좌표계와 같다(NaN)
    const v = this.wcsAng.get(ar[1])?.[ar[0]] ?? NaN;
    return Number.isNaN(v) ? this.angBase(ar[0]) : v;
  }

  /** 574차: LinuxCNC 좌표계 회전 변수 #5230(G54 — G55 #5250 … G59.3 #5390) → 좌표계 번호, 아니면 -1(설명서 「Numbered Parameters」 — 읽음, 「R denotes the XY rotation angle around the Z axis」) */
  private rotRef(ref: number): number {
    return this.linuxcnc && ref >= 5230 && ref <= 5390 && ref % 20 === 10 ? (ref - 5230) / 20 : -1;
  }

  /** 작업 좌표계 idx의 XY 회전(LinuxCNC G10 L2 R·#5230) */
  private putRot(idx: number, deg: number): void {
    this.wcsRot.set(idx, deg);
    if (idx !== this.wcs) return;
    this.updateOff();
    this.rebuildXf();
  }

  /** 573차: 작업 좌표계의 회전축 원점 변수 → [A·B·C 차례, 좌표계 번호](LinuxCNC에서 감는 동안만), 아니면 null */
  private angRef(ref: number): [number, number] | null {
    if (!this.rotAxis || !this.linuxcnc || ref < 5221 || ref > 5390) return null;
    const k = ((ref - 5221) % 20) - 3;
    return k >= 0 && k < 3 ? [k, Math.floor((ref - 5221) / 20)] : null;
  }

  /** 작업 좌표계 idx의 회전축 k 원점을 deg로. 기준 좌표계의 각은 X·Y·Z처럼(putWcs) 첫 이동 뒤에 바뀌면 옮기지 않고 알린다 */
  private putAng(idx: number, k: number, deg: number, line: number): void {
    const at = this.wcsAng.get(idx)?.slice() ?? [NaN, NaN, NaN];
    if (idx === this.baseIdx() && this.mb.count > 0 && deg !== (at[k]! || 0)) this.w.add(`${this.wcsLabel(idx)} 오프셋 값이 첫 이동 뒤에 바뀜 — 바뀐 몫만큼 옮기지 않고 그림`, line);
    at[k] = deg;
    this.wcsAng.set(idx, at);
  }

  /** 582차: 이 블록에 절대값으로 적은 X·Y·Z의 비트 */
  private setAxes(blk: Block): number {
    return (blk.has[LX] && !this.incAxis(blk, 0) ? 1 : 0) | (blk.has[LY] && !this.incAxis(blk, 1) ? 2 : 0) | (blk.has[LZ] && !this.incAxis(blk, 2) ? 4 : 0);
  }

  protected progCoord(a: number): number {
    if (this.xfInv) return this.progPos()[a]! / this.scale;
    return (this.pos[a]! - this.off[a]!) / this.scale;
  }

  // ── 좌표 ──
  protected updateScale(): void {
    this.scale = this.blockInch === this.displayInch ? 1 : this.blockInch ? 25.4 : 1 / 25.4;
    this.axScale[0] = this.scale * this.xMul;
    this.axScale[1] = this.scale;
    this.axScale[2] = this.scale;
    this.noteBase(this.origin, this.blockInch);
  }
  /** 596차: 고른 작업 좌표계의 원점이 놓인 화면 좌표 */
  private origin: readonly number[] = ZERO3;
  protected updateOff(): void {
    // 523차: 값을 모르는 좌표계는 기준과 같은 원점(selectWcs 알림 글 그대로) — 전에는 0으로 봐, 기준 값만 적힌 프로그램이 그 값만큼 거꾸로 옮겨졌다.
    // 557차: 축마다 — 적지 않은 축은 기준과 같은 원점, 모르는 값에서 잰 축은 기준 값을 알아도 잰 몫만큼만(G54를 모두 적고 G55는 X만 적은 글이 Y·Z까지 G54 값만큼 옮겨졌다)
    const w = this.wcs === this.baseIdx() ? undefined : this.wcsOff.get(this.wcs);
    const at = [0, 0, 0];
    const { reach } = this;
    for (let a = 0; a < 3; a++) {
      const v = w?.[a] ?? NaN;
      // 618차: 글이 값을 적은 원점은 그 값, 아니면 사용자가 넣은 원점(에 적은 증분을 더한 것). 밖(공통) 원점과 켜진 공구 길이도 든다
      const shift = reach ? (this.wcsSure(this.wcs, a) ? v : (v || 0) + reach.origin(this.wcsLabel(this.wcs), a)) + (this.wcsOff.get(-1)?.[a] || 0) + this.reachLen[a]! : Number.isNaN(v) ? (this.seatGap(this.wcs, a) ?? 0) : !this.wcsSure(this.wcs, a) && this.baseSure(a) ? v : v - (this.baseOff(a) ?? 0);
      this.off[a] = shift + this.g92[a]! + this.g52[a]!;
      at[a] = shift;
    }
    this.origin = at;
    this.noteBase(at, this.blockInch);
    if (this.used.size) this.noteSeat();
    // 570차: 돌린 작업 좌표계(LinuxCNC G10 L2 R)에서 G92·G52는 돌린 축을 따른다(설명서 「When programming a coordinate system with R, any G52 or G92 will be applied after the rotation」).
    // 전에는 돌리지 않은 축으로 옮겨 `G10 L2 P1 R90` 뒤 `G52 X10`이 Y가 아니라 X로 갔다
    const wr = this.wcsRot.get(this.wcs);
    if (wr) {
      const l = [this.g92[0]! + this.g52[0]!, this.g92[1]! + this.g52[1]!, 0];
      const d = [0, 0, 0];
      applyAffine(rotAbout(ZERO3, wr, 0), l, d);
      for (let a = 0; a < 2; a++) this.off[a] = this.off[a]! - l[a]! + d[a]!;
    }
    if (this.xf) this.tiltView(this.xf, this.xfInv, this.off);
  }

  /** 645차: 사용자가 넣었거나 머리에 적힌 자리마다의 원점 */
  private seats: SeatTable | null = null;
  /** 645차: 고른 작업 좌표계(처음 고른 차례)마다 그린 원점 */
  private used = new Map<number, NcSeat>();
  /** 645차: 좌표계 idx의 원점이 기준 좌표계의 원점에서 떨어진 거리(둘 다 알 때만) */
  private seatGap(idx: number, a: number): number | null {
    const [here, base] = this.seats ? [this.seats[this.wcsLabel(idx)]?.[a], this.seats[this.wcsLabel(this.baseIdx())]?.[a]] : [];
    return typeof here === 'number' && typeof base === 'number' ? here - base : null;
  }
  /** 645차: 지금 좌표계를 어디에 그리는지 적는다. own = 글이 값을 적은 축(비트) */
  private noteSeat(): void {
    const { wcs } = this;
    if (this.reach || wcs < 0) return;
    let own = 0;
    const at = [0, 1, 2].map((a) => {
      if (wcs === this.baseIdx()) return 0;
      if (Number.isNaN(this.wcsOff.get(wcs)?.[a] ?? NaN)) return this.seatGap(wcs, a);
      own |= 1 << a;
      return this.origin[a]!;
    }) as NcSeat['at'];
    this.used.set(wcs, { wcs, name: this.wcsLabel(wcs), at, own });
  }

  /**
   * 572차: 작업 좌표계마다의 회전축 원점(도 — `G10 L2 P2 A90`). LinuxCNC 설명서(G10 L2 — 모든 축 낱말)와 같이 X·Y·Z처럼 기준 좌표계와의 차이만큼 돌린다 —
   * 전에는 A 낱말을 버려 G55에서 90도를 0으로 쓰는 글이 G54와 같은 각에 겹쳐 감겼다. 적지 않은 축은 기준과 같다(NaN)
   */
  private wcsAng = new Map<number, number[]>();
  private angBase(k: number): number {
    return this.wcsAng.get(this.baseIdx())?.[k] || 0;
  }
  /** 프로그램 각 → 감는 각에 더할 값(좌표계·G92·G52) */
  private angOff(k: number): number {
    const v = this.wcsAng.get(this.wcs)?.[k] ?? NaN;
    return (Number.isNaN(v) ? 0 : v - this.angBase(k)) + this.rot92[k]! + this.rot52[k]!;
  }

  /**
   * 지금 자리의 프로그램 좌표가 블록에 적은 값이 되게(G92, 선반 G50). 570차: 돌린 작업 좌표계(LinuxCNC G10 L2 R)에서는 변환을 거친 자리끼리 견준다 —
   * 전에는 적은 값을 변환 없이 빼 `G10 L2 P1 R90` 뒤 (10, 0)에서 `G92 X5 Y0`을 주면 뒤 경로가 (-5, 5) 어긋났다. 다른 방언의 회전·배율·거울 아래 G92는 글을 읽지 못해 전과 같다
   */
  private preset(blk: Block, axes: readonly number[]): void {
    this.rotPreset(blk);
    const given = axes.filter((a) => blk.has[AXIS_LETTER[a]!]);
    if (this.xf && this.linuxcnc) {
      const q = Array.from(this.progPos());
      for (const a of given) q[a] = blk.val[AXIS_LETTER[a]!]! * this.axScale[a]!;
      const d = [0, 0, 0];
      this.toDisplay(q, d);
      for (let a = 0; a < 3; a++) d[a] = this.pos[a]! - d[a]!;
      const wr = this.wcsRot.get(this.wcs);
      if (wr) applyAffine(rotAbout(ZERO3, -wr, 0), d, d);
      for (let a = 0; a < 3; a++) this.g92[a]! += d[a]!;
    } else
      for (const a of given) {
        this.g92[a] = 0;
        this.updateOff();
        this.g92[a] = this.pos[a]! - blk.val[AXIS_LETTER[a]!]! * this.axScale[a]! - this.off[a]!;
      }
    this.g92Par = this.g92.slice();
    this.g92On = true;
    this.updateOff();
  }

  /** 631차: 선반의 G50 X Z가 앞에서 잡은 자리 — 적은 X(적지 않았으면 빈 글) → 그때의 Z와 원점(표시 단위) */
  private datums = new Map<string, [number, number]>();
  /**
   * 631차: 선반의 원점 잡기(A 체계 G50 X Z, B · C 체계와 LinuxCNC G92). 소재가 도는 축은 움직이지 않으므로 프로그램의 X0은 늘 회전 중심이다: X는 원점을 옮기지 않고
   * 공구 끝이 그 자리에 있다고 본다. 전에는 밀링의 G92처럼 시작한 자리를 화면의 0으로 보아, G50 X200. Z150.으로 시작하는 프로그램이 회전 중심에서 100 mm 벗어나 그려졌다.
   *
   * | Z를 적은 때 | 원점(Z0) |
   * |---|---|
   * | 어디 있는지 모름(처음) | 그대로 두고 공구 끝이 거기 있다고 봄 |
   * | 앞에서 같은 X로 잡은 적이 있고, 지금 자리가 그 X가 아니거나 기준점(G28)임 | 같은 자리에 돌아와 다시 잡은 것: Z의 차이만큼 옮김 |
   * | 지금 자리의 X와 다른 X(처음 보는 X)를 적음 | 공구를 바꿔 잰 것: 그대로 두고 공구 끝만 옮김 |
   * | 지금 자리의 X와 같거나 X를 적지 않음 | 지금 자리의 Z가 그 값이 되게 옮김(다음 부품) |
   *
   * U · W는 지금 좌표에 더한 값으로 다시 잡는다(원점은 거꾸로 옮겨 감 — G50 W33.이면 척 쪽으로 33). 전에는 말없이 지나갔다
   */
  private latheDatum(blk: Block, line: number): void {
    const now = this.pos.slice();
    const bits = (blk.has[LX] ? 1 : 0) | (blk.has[LZ] ? 4 : 0);
    const sure = this.known & ~this.machHigh;
    if (blk.has[LX]) this.g92[0] = 0;
    // 어디 있는지 모른 채 처음 잡는다(다시 돌릴 때도 — again)
    if (blk.has[LZ] && !(sure & 4) && !this.datums.size) this.g92[2] = 0;
    this.updateOff();
    const x = blk.has[LX] ? blk.val[LX]! * this.axScale[0]! + this.off[0]! : now[0]!;
    if (blk.has[LX]) now[0] = x;
    if (blk.has[LZ]) {
      const z = blk.val[LZ]! * this.scale;
      const key = blk.has[LX] ? x.toFixed(4) : '';
      const was = this.datums.get(key);
      const here = !!(sure & 4) && (!blk.has[LX] || (!!(sure & 1) && Math.abs(x - this.pos[0]!) < 1e-6));
      const free = this.off[2]! - this.g92[2]!;
      if (here) this.g92[2] = this.pos[2]! - z - free;
      else if (was && this.known & 4) this.g92[2] = was[1] + was[0] - z;
      else if (sure & 4 && Math.abs(z + this.off[2]! - this.pos[2]!) > 1e-6) this.w.add('지금 자리와 다른 X로 원점을 다시 잡은 것은 공구를 바꿔 잰 것으로 보고 Z0을 그대로 둠', line);
      this.updateOff();
      now[2] = z + this.off[2]!;
      this.datums.set(key, [z, this.g92[2]!]);
    }
    if (bits) this.tipAt(bits, now);
    const [u, w] = [blk.has[LU] && !blk.has[LX], blk.has[LW] && !blk.has[LZ]];
    if (u || w) this.w.add('원점을 잡는 블록의 U·W는 지금 좌표에 더한 값으로 다시 잡는 것으로 읽음', line);
    if (u && sure & 1) this.tipAt(1, [this.pos[0]! + blk.val[LU]! * this.axScale[0]!, 0, 0]);
    if (w) this.g92[2]! -= blk.val[LW]! * this.scale;
    this.g92Par = this.g92.slice();
    this.g92On = true;
    this.updateOff();
  }

  /** 571차: G92 A0 — 지금 회전 각이 그 값이 되도록 회전축 원점을 옮긴다(감는 동안). 전에는 건너뛰어 A720 뒤 `G92 A0`·`A90`이 720에서 90으로 되감겼다 */
  private rotPreset(blk: Block): void {
    if (this.rotAxis) for (let k = 0; k < 3; k++) if (blk.has[k]) this.rot92[k]! += this.ang[k]! - this.angOff(k) - blk.val[k]!;
    this.rot92Par = this.rot92.slice();
  }

  /** 기준 작업 좌표계: 처음 고른 것 — 아직 없으면 지금 것 */
  private baseIdx(): number {
    if (this.reach) return REACH_BASE;
    return this.baseWcs < 0 ? this.wcs : this.baseWcs;
  }

  /** 523차: 기준 작업 좌표계의 a축 값: 프로그램이 적은 값, 없으면 앱 설정 G54 원점(machineOffset — 557차부터 축마다). 모르면 undefined */
  private baseOff(a: number): number | undefined {
    const v = this.wcsOff.get(this.baseIdx())?.[a] ?? NaN;
    return Number.isNaN(v) ? this.o.machineOffset?.[a] : v;
  }

  /** 557차: 좌표계 idx의 a축 원점(기계 좌표)을 아는가 — 글이 적었고, 모르는 값에서 잰 것이 아님 */
  private wcsSure(idx: number, a: number): boolean {
    return !Number.isNaN(this.wcsOff.get(idx)?.[a] ?? NaN) && !((this.wcsSoft.get(idx) ?? 0) & (1 << a));
  }

  /** 557차: 기준 좌표계의 a축 값을 아는가(글이 적었거나, 적지 않은 축이면 앱 설정) */
  private baseSure(a: number): boolean {
    const b = this.baseIdx();
    return this.wcsSure(b, a) || (!!this.o.machineOffset && Number.isNaN(this.wcsOff.get(b)?.[a] ?? NaN));
  }

  /** 낱말 값을 표시 좌표로(절대·증분, G53) */
  protected target(blk: Block, a: number, machine: boolean, inc = !this.absolute): number {
    const L = AXIS_LETTER[a]!;
    if (!blk.has[L]) return this.pos[a]!;
    const v = blk.val[L]! * this.axScale[a]!;
    if (blk.axInc & (1 << a)) inc = true;
    else if (blk.axAbs & (1 << a)) inc = false;
    if (machine) return v - (this.machineBase(a) ?? 0);
    return inc ? this.pos[a]! + v : v + this.off[a]!;
  }

  /**
   * 첫 작업 좌표계 원점의 기계 좌표 a축(모르면 undefined). 557차: 축마다 — `G10 L2 P1 X-300`만 적은 글의 Z를 0으로 지어내면 `G53 G0 Z0`이 작업물 Z0까지
   * 급속으로 내려 그려진다(알림도 없이). 프로그램이 적은 값에는 밖(공통) 원점을 더한다
   */
  protected machineBase(a: number): number | undefined {
    // 618차: 자리가 이미 기계 좌표다. Sinumerik의 SUPA · G53은 D0을 함께 적지 않으면 공구 길이가 남는다
    if (this.reach) return this.dialect === 'siemens' ? -this.reachLen[a]! : 0;
    return this.o.machineOffset?.[a] ?? (this.baseSure(a) ? this.baseOff(a)! + (this.wcsOff.get(-1)?.[a] || 0) : undefined);
  }

  /** G28·G30 기준점(표시 좌표, 모르면 null) */
  protected homeFor(g: number): readonly number[] | null {
    const stored = g === 280 ? this.stored28 : this.stored30;
    if (stored) return stored;
    // 618차: G30은 다른 기준점이라 자리를 모른다
    const { reach } = this;
    if (reach) return [0, 1, 2].map((a) => (g === 280 ? reach.home(a) : reach.lost));
    if (this.o.homePosition) return this.o.homePosition;
    const mo = this.o.machineOffset;
    if (mo) {
      const r = this.o.referencePoint ?? [0, 0, 0];
      return [r[0] - mo[0], r[1] - mo[1], r[2] - mo[2]];
    }
    return null;
  }

  /**
   * 기계 위치를 모르는 기계 좌표 쪽 이동(G53·G28·G30 기준점): 공구 축(선반은 X·Z)을 안전 높이로, 나머지 축은 제자리에 두고 경고
   * mask = 주어진 축 비트. what = 경고에 쓰는 코드 이름. 557차: who = 모르는 축 이름(X·Y 가운데 하나만 모르면 그 축만), to = 아는 축이 가는 자리
   */
  protected machineEstimate(mask: number, line: number, what: string, kind = MOVE_RAPID, who = 'X·Y', to?: readonly number[]): void {
    // 545차: 공구 축이 든 블록만 — X·Y만 준 줄(포스트 끝 「G28 G91 X0. Y0.」)은 공구 축을 옮기지 않는다(전에는 그 줄에도 이 글이 나 그리지 않은 일을 말했다)
    if (mask & this.machSafeAxes)
      this.w.add(`${what} 기계 좌표 쪽 이동 — 작업 원점의 기계 위치를 몰라 공구 축을 안전 높이(경로 맨 위 + 여유)로 그림`, line);
    const rest = this.machineRetract(mask, line, kind, to);
    if (rest) this.w.add(`${what} ${who} 기계 위치를 몰라 그 축은 제자리에 둠`, line);
  }

  /** 블록의 끝점(표시 좌표) — 좌표 변환·선반 U/W를 함께 본다. 돌려주는 배열은 다음 부름에서 다시 쓴다 */
  protected targets(blk: Block, machine: boolean): Float64Array {
    const t = this.tt;
    if (this.xf !== null && !machine) {
      this.targetXf(blk, t);
      return t;
    }
    t[0] = this.target(blk, 0, machine);
    t[1] = this.target(blk, 1, machine);
    t[2] = this.target(blk, 2, machine);
    if (this.fanucLathe) {
      if (blk.has[LU] && !blk.has[LX]) t[0] = this.pos[0]! + blk.val[LU]! * this.axScale[0]!;
      if (blk.has[LW] && !blk.has[LZ]) t[2] = this.pos[2]! + blk.val[LW]! * this.axScale[2]!;
    }
    return t;
  }

  /** 지금 위치의 프로그램 좌표(변환 전, 표시 단위). 돌려주는 배열은 다음 부름에서 다시 쓴다 */
  protected progPos(): Float64Array {
    const q = this.pp;
    q[0] = this.pos[0]! - this.off[0]!;
    q[1] = this.pos[1]! - this.off[1]!;
    q[2] = this.pos[2]! - this.off[2]!;
    if (this.xfInv) applyAffine(this.xfInv, q, q);
    return q;
  }

  /** 프로그램 좌표 → 표시 좌표(변환 + 오프셋) */
  protected toDisplay(p: ArrayLike<number>, out: number[] | Float64Array): void {
    if (this.xf) applyAffine(this.xf, p, out);
    else {
      out[0] = p[0]!;
      out[1] = p[1]!;
      out[2] = p[2]!;
    }
    out[0] += this.off[0]!;
    out[1] += this.off[1]!;
    out[2] += this.off[2]!;
  }

  /** 변환이 켜진 동안의 끝점: 프로그램 좌표에서 정하고(this.ppT) 변환한다 */
  protected targetXf(blk: Block, out: Float64Array): void {
    const q = this.progPos();
    for (let a = 0; a < 3; a++) {
      const L = AXIS_LETTER[a]!;
      if (!blk.has[L]) continue;
      const v = blk.val[L]! * this.axScale[a]!;
      const inc = blk.axInc & (1 << a) ? true : blk.axAbs & (1 << a) ? false : !this.absolute;
      q[a] = inc ? q[a]! + v : v;
    }
    if (this.fanucLathe) {
      if (blk.has[LU] && !blk.has[LX]) q[0] = q[0]! + blk.val[LU]! * this.axScale[0]!;
      if (blk.has[LW] && !blk.has[LZ]) q[2] = q[2]! + blk.val[LW]! * this.axScale[2]!;
    }
    this.ppT.set(q);
    this.toDisplay(q, out);
  }

  /** 거울·배율·회전을 하나의 변환으로 */
  protected rebuildXf(): void {
    let m: Affine | null = null;
    const put = (n: Affine): void => {
      m = m ? composeAffine(n, m) : n;
    };
    if (this.mirrorXf) put(diagAbout(this.mirrorXf.c, this.mirrorXf.s));
    if (this.scaleXf) put(diagAbout(this.scaleXf.c, this.scaleXf.f));
    if (this.rotXf) put(rotAbout(this.rotXf.c, this.rotXf.deg, this.rotXf.plane));
    const wr = this.wcsRot.get(this.wcs);
    if (wr) put(rotAbout(ZERO3, wr, 0));
    // 가장 바깥: Siemens 프로그램 프레임(TRANS·ROT·SCALE·MIRROR)·G68.2 기울인 평면
    if (this.tiltXf) put(this.tiltXf);
    if (this.progXf) put(this.progXf);
    this.xf = m;
    this.xfInv = m ? invertAffine(m) : null;
    if (m && !this.xfInv) {
      this.w.add('배율이 0인 좌표 변환 — 변환을 끔');
      this.xf = null;
    }
    this.tiltView(this.xf, this.xfInv, this.off);
    this.compXfChanged();
  }

  protected override tiltFrame(plane: number): number[] | null {
    return planeFrame(this.xf, plane);
  }

  protected override compFrame(plane: number): number[] | null {
    return super.compFrame(plane, this.xf);
  }

  /**
   * 47차: 한 축 대칭(보정 평면 안 방향이 바뀐 변환) 아래의 반경 보정 쪽. Siemens는 설명서(Fundamentals 6FC5398-1BP40-3BA1, 03/2013, 12.7절 349~350쪽 —
   * 대칭이면 컨트롤러가 G41/G42와 G2/G3을 새 가공 방향에 맞게 바꿈)대로 뒤집는다. 다른 방언(G51.1·음수 배율)은 공개 설명서 근거를 찾지 못해
   * 프로그램 쪽 그대로 두고 알린다.
   * 534차: Haas 거울(G101·G51.1)도 뒤집는다 — Haas G 코드 설명(G101·G100 쪽)의 검색 요지: X·Y 가운데 한 축만 거울이면 컨트롤러가 G41/G42와 G02/G03을
   * 스스로 바꾸고(climb G41 → conventional G42), 공구는 자른 면의 반대쪽을 따라감. 거울 없이 음수 배율만이면 근거가 없어 그대로 알린다.
   * 535차: Fanuc 계열의 G51.1 거울도 Haas처럼 뒤집는다 — 검색 요지(Fanuc 프로그래밍 안내 글): 평면의 한 축만 거울이면 원호 보간·공구 지름 보정·좌표 회전의
   * 도는 방향과 보정 방향이 바뀜. Fanuc 설명서 글은 근거 한도 안에서 읽지 못해 결정(12-17 — 원칙: 같은 뜻 같은 길 — 거울 아래 G41 = 손으로 뒤집어 쓴 G42,
   * Siemens·Heidenhain·Haas와 같은 동작). 거울 없는 음수 배율은 그대로 알린다
   */
  protected override compMirrored(plane: number, line: number): boolean {
    if (!this.xf || affinePlane(this.xf, plane).sign > 0) return false;
    if (this.dialect === 'siemens' || this.mirrorXf) return true;
    this.w.add('한 축 대칭(G51.1·음수 배율) 아래의 반경 보정(G41/G42) — 보정 쪽은 프로그램 그대로 셈(뒤집는 근거를 찾지 못함)', line);
    return false;
  }

  /** 변환이 평면 plane을 그대로 두는지(원호를 원호로 옮길 수 있는지), 평면 안 방향 부호(거울이면 -1), 평면 안 배율이 고른지 */
  /** 이동마다 남기는 모달 상태: 평면·G91·G16·좌표 변환·셈 회전수(383차)·고정 사이클 번호 */
  protected override modalState(): number {
    return this.plane | (this.absolute ? 0 : MODAL_INC) | (this.polar ? MODAL_POLAR : 0) | (this.xf ? MODAL_XF : 0) | (this.cssRpm ? MODAL_CSS : 0) | (Math.round(this.cycle / 10) << 8);
  }

  protected xfPlane(plane: number): { keeps: boolean; sign: number; uniform: boolean } {
    return affinePlane(this.xf, plane);
  }

  /** G51(배율) — Fanuc: X·Y·Z 중심(없으면 지금 위치), P 모든 축 또는 I·J·K 축별. Mach3: X·Y·Z가 축별 배율 */
  protected g51(blk: Block, line: number): void {
    const cur = Array.from(this.progPos());
    let c = [0, 1, 2].map((a) => (blk.has[AXIS_LETTER[a]!] ? blk.val[AXIS_LETTER[a]!]! * this.axScale[a]! : cur[a]!));
    const factor = (L: number): number => {
      const v = blk.val[L]!;
      // 소수점 없는 큰 정수는 0.001 단위(Fanuc 기본 설정)로 본다
      return blk.dot[L] || Math.abs(v) < 100 ? v : v / 1000;
    };
    let f = [1, 1, 1];
    if (this.dialect === 'mach3') {
      f = [0, 1, 2].map((a) => (blk.has[AXIS_LETTER[a]!] ? blk.val[AXIS_LETTER[a]!]! : 1));
      c = [0, 0, 0];
    } else if (blk.has[LP]) {
      const p = factor(LP);
      f = [p, p, p];
    } else if (blk.has[LI] || blk.has[LJ] || blk.has[LK]) f = [LI, LJ, LK].map((L) => (blk.has[L] ? factor(L) : 1));
    else this.w.add('G51에 배율(P 또는 I·J·K)이 없어 1로 봄', line);
    if (f.some((v) => !Number.isFinite(v) || v === 0)) {
      this.w.add('G51 배율이 0 — 무시함', line);
      return;
    }
    this.scaleXf = f.every((v) => v === 1) ? null : { c, f };
    this.rebuildXf();
  }

  /** G51.1(거울): 주어진 축을 그 값의 축선에 대해 뒤집는다 */
  protected g511(blk: Block, line: number): void {
    const m = this.mirrorXf ?? { c: [0, 0, 0], s: [1, 1, 1] };
    for (let a = 0; a < 3; a++) {
      const L = AXIS_LETTER[a]!;
      if (!blk.has[L]) continue;
      m.s[a] = -1;
      m.c[a] = blk.val[L]! * this.axScale[a]!;
    }
    this.mirrorXf = m.s.every((v) => v === 1) ? null : m;
    this.rebuildXf();
    this.mirrorTurn(line);
  }

  /**
   * 625차: 평면의 한 축만 거울이면 원호와 보정뿐 아니라 좌표 회전의 도는 쪽도 반대가 된다는 안내 글이 있다(검색 요지 — 설명서의 글은 읽지 못함).
   * 어느 컨트롤러가 그런지 확인하지 못해 적힌 쪽으로 돌려 그리고 알린다. 반 바퀴는 어느 쪽으로 돌아도 같다
   */
  private mirrorTurn(line: number): void {
    const [m, r] = [this.mirrorXf, this.rotXf];
    if (!m || !r || r.deg % 180 === 0) return;
    const [a0, a1] = PLANE_AXES[r.plane]!;
    if (m.s[a0]! * m.s[a1]! < 0) this.w.add('한 축 거울(G51.1 · G101)을 켠 채 좌표를 돌림(G68) — 적힌 쪽으로 돌려 그림. 기계에서는 도는 방향이 반대일 수 있음', line);
  }

  /** G50.1: 주어진 축(없으면 모두)의 거울을 끈다 */
  protected g501(blk: Block, line: number): void {
    const m = this.mirrorXf;
    if (!m) return;
    const any = blk.has[LX] || blk.has[LY] || blk.has[LZ];
    for (let a = 0; a < 3; a++) if (!any || blk.has[AXIS_LETTER[a]!]) m.s[a] = 1;
    this.mirrorXf = m.s.every((v) => v === 1) ? null : m;
    this.rebuildXf();
    this.mirrorTurn(line);
  }

  /** G68(좌표 회전): 지금 평면에서 중심(평면 두 축 낱말, Mach3는 A·B도) 둘레로 R도. G91이면 R은 앞 각에 더한다 */
  protected g68(blk: Block, line: number): void {
    const plane = this.plane;
    const [a0, a1] = PLANE_AXES[plane]!;
    const cur = Array.from(this.progPos());
    const c = [cur[0]!, cur[1]!, cur[2]!];
    for (const [a, L, alt] of [
      [a0, AXIS_LETTER[a0]!, LA],
      [a1, AXIS_LETTER[a1]!, LB],
    ] as const) {
      if (blk.has[L]) c[a] = blk.val[L]! * this.axScale[a]!;
      else if (this.dialect === 'mach3' && blk.has[alt]) c[a] = blk.val[alt]! * this.axScale[a]!;
    }
    let deg = 0;
    if (blk.has[LR]) {
      deg = blk.val[LR]!;
      // 569차: 소수점 없이 한 바퀴를 넘는 각은 0.001도 단위다(568차 R과 같은 원칙) — 전에는 `R45000`·`R-90000`이 125바퀴·250바퀴라 회전이 없었다
      if (this.fanucRounding && !blk.dot[LR] && Math.abs(deg) > 360) deg /= 1000;
    } else this.w.add('G68에 각도 R이 없어 0도로 봄', line);
    // 571차: Mach3은 G90·G91이 아니라 I 낱말이 있을 때 앞 회전에 더한다(설명서 G68 「If I~ is present it causes the given R value to be added to any existing rotation set by G68」)
    if ((this.dialect === 'mach3' ? !!blk.has[LI] : !this.absolute) && this.rotXf && this.rotXf.plane === plane) deg += this.rotXf.deg;
    this.rotXf = deg === 0 ? null : { c, deg, plane };
    this.rebuildXf();
    this.mirrorTurn(line);
  }

  /**
   * G68.2(Fanuc)·G268(Haas) 기울인 작업 평면: X·Y·Z = 피처 좌표계 원점(지금 프로그램 좌표), I·J·K = 오일러 각(도).
   * P0(기본)·Haas Q313 = Z-X-Z, Fanuc P1·Haas Q123 = X-Y-Z(고정 축 롤·피치·요). 그 밖은 경고하고 변환 없이.
   * 이후 블록의 좌표(원호·고정 사이클 포함)는 이 평면에서 읽는다. G69로 끈다.
   * 580차: 이 블록은 회전축을 돌리지 않는다 — 공구는 G53.1·G53.6(Haas G253)에서 평면에 맞춰 선다
   */
  protected g682(blk: Block, line: number): void {
    const align = blk.hasG(531) || blk.hasG(536) || (blk.hasG(2530) && this.dialect === 'haas');
    const o = [0, 1, 2].map((a) => (blk.has[AXIS_LETTER[a]!] ? blk.val[AXIS_LETTER[a]!]! * this.axScale[a]! : 0));
    const ang = [LI, LJ, LK].map((L) => (blk.has[L] ? blk.val[L]! : 0));
    const haas = this.dialect === 'haas';
    const p = blk.has[LP] ? Math.round(blk.val[LP]!) : 0;
    const q = blk.has[LQ] ? Math.round(blk.val[LQ]!) : haas ? 313 : 0;
    let r: Affine;
    if ((!haas && p === 0) || (haas && q === 313)) r = composeAffine(composeAffine(rotAxis(2, ang[0]!), rotAxis(0, ang[1]!)), rotAxis(2, ang[2]!));
    else if ((!haas && p === 1) || (haas && q === 123)) r = composeAffine(composeAffine(rotAxis(2, ang[2]!), rotAxis(1, ang[1]!)), rotAxis(0, ang[0]!));
    else {
      this.w.add(`G68.2 꼴(P${p}${haas ? ` Q${q}` : ''})은 지원하지 않음 — 변환 없이 그림`, line);
      this.setPlane(undefined, align ? null : false);
      return;
    }
    this.tiltXf = composeAffine(translateAffine(o), r);
    // 571차: 좌표가 이미 기운 면 위라 회전축 각으로 또 감지 않는다 — 전에는 A30에서 J30 평면의 구멍이 두 배로 기울었다
    this.holdRot(2, true);
    // 580차: 각을 적지 않은 G268은 그때 주축이 보는 쪽의 평면이라 여기서 그린 평면의 법선이 아닐 수 있다
    this.setPlane(haas && ![LI, LJ, LK].some((L) => blk.has[L]) && !this.stands ? undefined : this.tiltXf, align);
    this.rebuildXf();
  }

  /** P 낱말을 초로(Fanuc·ISO: 소수점 없는 P는 ms) */
  protected dwellSeconds(blk: Block, letter: number): number {
    const v = blk.val[letter]!;
    // 569차: X·U도 소수점 없이 100 이상이면 0.001초 단위(568차와 같은 원칙) — 전에는 `G4 X1500`이 1500초(P1500은 1.5초)
    if (letter !== LP) return this.fanucRounding && !blk.dot[letter] && v >= 100 ? v / 1000 : v;
    // 627차: Fanuc의 P에는 소수점을 적을 수 없다. 변수로 적은 P(`#1=500` 뒤의 `G4 P#1`)도 밀리초인데, 변수의 값은 소수점이 있는 것으로 봐서 500초였다
    if (blk.loose && Number.isInteger(v) && (this.dialect === 'fanuc' || this.dialect === 'iso')) return v / 1000;
    if ((this.dialect === 'fanuc' || this.dialect === 'iso' || this.dialect === 'haas') && !blk.dot[letter]) return v / 1000;
    // 644차: Mach4는 소수점 없는 P가 1/1000초, Mach3은 초다. 전에는 둘을 묶어 늘 초로 읽어, Mach4의 `G4 P2000`(2초)이 33분이었다. 변수로 적은 P는 소수점이 있는 것으로 본다(글로 확인하지 못함)
    if (this.dialect === 'mach3' && !blk.dot[letter] && v > 0 && this.machMilli(v)) return v / 1000;
    return v;
  }
  private milli: boolean | undefined;
  private machMilli(p: number): boolean {
    if (this.milli === undefined) {
      const picked = this.o.machMilli;
      const named = machNamed(this.headOf());
      this.milli = picked ?? named === 4;
      this.notices.push({ kind: 'mach-dwell', call: p, whole: this.milli, asked: picked !== undefined || named !== null });
    }
    return this.milli;
  }

  /** 563차: GRBL 1.1로 보아 그 표에 없는 코드를 알리는지(grblMissing) */
  private grbl11 = false;
  /**
   * 563차: GRBL로 읽는 글에서 GRBL 1.1이 받지 않는 코드(공개 저장소 README의 「Supported G-Codes in v1.1」 표에 없는 것 — 읽음). 그리기는 전처럼 하고 알리기만 한다 —
   * 전에는 G43 H1·G81·G41이 든 글도 아무 말 없이 그려 기계에서야 오류를 만났다. M6은 보내는 프로그램이 받아 공구를 바꾸게 하는 일이 흔해(표에는 없음) 알리지 않고,
   * 사이클·공구 길이를 받는 grblHAL(글에 적혔거나 선반)도 보지 않는다
   */
  private grblMissing(blk: Block, line: number): void {
    const add = (c: string): void => this.w.add(`GRBL 1.1이 받지 않는 ${c}`, line);
    for (const g of GRBL_MISSING_G) if (blk.hasG(g)) add(`G${g / 10}`);
    for (const m of [98, 99]) if (blk.hasM(m)) add(`M${m}`);
  }

  // ── 블록 실행 ──
  protected exec(blk: Block, line: number): void {
    if (blk.percent) {
      // 부프로그램 안의 % (함께 연 부프로그램 파일의 머리·꼬리)는 프로그램 끝이 아니다
      if (this.started && this.stack[this.stack.length - 1]!.kind === 'main') this.ended = true;
      return;
    }
    if (blk.comments.length) this.onComments(blk, line);
    if (blk.sysVar) this.w.add(`시스템 변수 ${blk.sysVar} 대입은 무시함`, line);
    if (blk.ctrl) {
      for (const [r, v] of blk.assigns) this.setVar(r, v);
      this.control(blk.ctrl, line);
      return;
    }
    if (blk.words === 0) {
      for (const [r, v] of blk.assigns) this.setVar(r, v);
      return;
    }
    // 프로그램 번호만 있는 줄
    if (blk.has[LO] && blk.words === 1) {
      if (!this.started && !this.name) this.name = `O${Math.round(blk.val[LO]!)}`;
      return;
    }
    this.started = true;
    // 543차: 이 해석기의 주축은 하나 — 주축 0($가 없을 때와 같음)·켜진 주축 모두($-1) 밖의 주축을 고른 S·M3·M4·M5도 그 주축으로 센다
    if (!Number.isNaN(blk.spindleSel) && blk.spindleSel !== 0 && blk.spindleSel !== -1) {
      const sel = `$${blk.spindleSel}`;
      this.w.add(`주축 고르기 ${sel}은(는) 무시함 — S·M3·M4·M5를 한 주축으로 셈`, line);
    }
    // 537차: 줄에 L(N·P와)만 있는 블록은 Siemens 부프로그램 부르기 꼴(L10·L10 P3) — 이 방언에는 하는 일이 없어 전에는 경고 없이 넘어가 부프로그램 경로가 말없이 빠졌다.
    // 부르지는 않고 알린다(.MPF·.SPF면 detectGcodeDialect가 이 꼴로 Siemens로 읽음 — 536차)
    if (blk.has[LL] && blk.words === 1 + blk.has[LN]! + blk.has[LP]!)
      this.w.add(`L${fmtWord(blk.val[LL]!)}만 있는 블록은 읽지 않음 — Siemens 부프로그램 부르기 꼴(Siemens 글이면 G-code 형식을 Siemens로 바꿔 읽음)`, line);
    this.integerWords(blk);
    if (blk.hasG(650) || blk.hasG(660) || blk.hasG(661)) {
      // G65·G66·G66.1 블록의 낱말은 모두 인수(이송·공구로 보지 않는다)
      this.endBlock(blk, line, true);
      return blk.hasG(650) ? this.macroCall(blk, line) : this.modalMacro(blk, line);
    }
    // 530차: G66.1 모드에서는 같은 부르기 깊이의 블록마다 그 블록의 낱말을 인수로 매크로를 부른다(블록 자체의 이동은 하지 않음).
    // G67 블록은 끄기만, 끝 M2·M30 블록은 그대로 끝낸다(G67 없이 끝나는 글이 부프로그램으로 흘러들지 않게 — 결정 12-17)
    if (this.g66?.each && this.stack.length === this.g66.depth && !blk.hasG(670) && !blk.hasM(2) && !blk.hasM(30)) {
      this.endBlock(blk, line, true);
      return this.modalMacroCall(line, this.macroArgs(blk));
    }
    // 566차: Haas 선반의 E는 F와 같은 이송이다(Haas 선반 프로그래밍 설명서의 주소 낱말 「E FEED RATE, 6 PLACE PRECISION (SAME AS F)」·「Code E and F are equivalent」) —
    // 전에는 `G92 X Z E.0625`가 F 없는 좌표 설정으로 읽혀 나사가 빠지고 뒤 좌표가 밀렸고, `G32`·`G76 … E`는 앞 이송으로 세거나 시간 0이었다.
    // 매크로 인수(G65·G66·G66.1 — 위)와 G187의 E(모서리 둥글기 한도)는 이송이 아니다
    if (blk.has[LE] && !blk.has[LF] && this.lathe && this.dialect === 'haas' && !blk.hasG(1870)) {
      blk.has[LF] = 1;
      blk.val[LF] = blk.val[LE]!;
      blk.has[LE] = 0;
    }

    if (blk.jog) return this.jogBlock(blk, line);

    let motionG = -1;
    let cycleG = -1;
    let nonModal = -1;
    let machine = false;
    const compBefore = this.comp;
    let compDirect = false;
    /** 그리지 않는(모르거나 매개변수만 받는) G — 이 블록의 좌표 낱말은 이동이 아니다 */
    let unknownG = -1;
    /** 한 블록만 급속 위치 결정(G60 한 방향 위치 결정·G27·G29) */
    let oneShot = false;
    /** Haas·Mach3 원형 포켓 G12(시계)·G13(반시계) */
    let pocket = -1;
    /** LinuxCNC G33.1 강성 탭(들어갔다 나온다) */
    let tapOneShot = false;
    /** 563차: 프로브 이동(G31·G38.x) 블록인지 */
    let probe = false;
    if (this.grbl11) this.grblMissing(blk, line);
    /** 이 블록에 G43·G44·G43.4/5(공구 길이 보정)가 있음 */
    let tlcOn = false;
    /** Haas 볼트 구멍 패턴(G70·G71·G72) */
    let boltG = -1;
    /** Haas G150 범용 포켓 */
    let g150 = false;
    this.lineNotes.length = 0;
    for (let k = 0; k < blk.gCount; k++) {
      let g = blk.g[k]!;
      if (this.lathe) {
        // Fanuc 선반 B·C 체계: A 체계와 뜻이 다른 코드는 여기서 처리하거나(-1) A 체계 코드로 바꾼다
        if (this.latheSys !== 'A') {
          g = this.latheSysCode(g);
          if (g < 0) continue;
        }
        const lr = this.latheCode(g, blk, line);
        if (lr >= 0) {
          if (lr > 0) {
            motionG = lr;
            this.leadMove = lr === 10;
          }
          continue;
        }
      }
      // 469차: 고정 사이클 시작·끄기 G는 표 하나(cycleWord — 읽을 수 없는 블록 잡기도 같이 씀). 이 switch 뒤 고리 몸은 없다
      if (cycleWord(g, this.dialect === 'haas' && !this.lathe)) {
        cycleG = g;
        continue;
      }
      // 470차: 그대로 이동 꼴이 되는 G(G0~G3·G5.2·G5.3)도 표 하나(motionWord — 읽을 수 없는 블록 잡기도 같이 씀)
      if (motionWord(g)) {
        motionG = g;
        this.leadMove = this.rigidTap;
        continue;
      }
      // 471차: 끝점까지 이송 직선으로 바꿔 그리는 G(프로브 G31·G38.x, 밀링 G33 — 나사 이송은 리드 F)도 표 하나(straightWord — 읽을 수 없는 블록 잡기도 같이 씀)
      if (straightWord(g)) {
        if (g === 330) this.lineNotes.push('나사 깎기(G33)는 끝점까지 이송 직선으로 그림');
        else {
          this.lineNotes.push('프로브(G38·G31) 이동은 끝점까지 직선으로 그림');
          probe = true;
        }
        motionG = 10;
        this.leadMove = g === 330;
        continue;
      }
      // 471차: 좌표가 있으면 LinuxCNC 스플라인(G5 3차 — I·J·P·Q, G5.1 2차 — I·J, 모달 이동 꼴), 없으면 Fanuc 고속·AI 모드 켜기(무시) —
      // splineWord(읽을 수 없는 블록 잡기는 줄 글의 좌표 낱말로 같이 씀)
      if (splineWord(g)) {
        if (blk.has[LX] || blk.has[LY] || blk.has[LZ]) motionG = g;
        continue;
      }
      switch (g) {
        case 770:
          // Haas G77 뒤 보링(밀링)은 위 cycleWord. 그 밖에서는 모르는 G
          this.w.add('지원하지 않는 G77', line);
          if (unknownG < 0) unknownG = g;
          break;
        case 40:
        case 100:
        case 280:
        case 281:
        case 300:
        case 301:
        case 520:
        case 920:
        case 921:
        case 922:
        case 923:
        case 110:
        case 510:
        case 511:
        case 680:
          nonModal = g;
          break;
        case 501:
          // G50.1 X… : 그 축의 거울만 끈다(축 낱말은 이동이 아니다)
          if (blk.has[LX] || blk.has[LY] || blk.has[LZ]) nonModal = g;
          else if (this.mirrorXf) {
            this.mirrorXf = null;
            this.rebuildXf();
          }
          break;
        case 500:
          if (this.scaleXf) {
            this.scaleXf = null;
            this.rebuildXf();
          }
          break;
        case 690:
          // G69: 좌표 회전과 기울인 평면(G68.2·Haas G268 대신 G269)을 끈다
          if (this.rotXf || this.tiltXf) {
            this.rotXf = null;
            this.tiltXf = null;
            this.holdRot(2, false);
            this.rebuildXf();
          }
          this.setPlane(null, false);
          break;
        case 2690:
          if (this.dialect === 'haas' && this.tiltXf) {
            this.tiltXf = null;
            this.holdRot(2, false);
            this.rebuildXf();
          }
          this.setPlane(null, false);
          break;
        case 2530:
          // 580차: Haas G253 = 주축을 G268 평면에 수직으로(G53.1과 같음 — 전에는 「지원하지 않는 G253」)
          if (this.dialect !== 'haas') {
            this.w.add('지원하지 않는 G253', line);
            if (unknownG < 0) unknownG = g;
            break;
          }
          this.alignTool();
          break;
        case 532:
          break;
        case 531:
        case 536:
          // G53.1·G53.6 공구 축을 기울인 평면에 맞춤 — 공구 끝 경로는 그대로이고 공구가 평면의 법선으로 선다(580차. 같은 블록의 G68.2는 g682가 함께)
          this.alignTool();
          break;
        case 530:
          machine = true;
          break;
        case 170:
          this.plane = 0;
          break;
        case 180:
          this.plane = 1;
          break;
        case 190:
          this.plane = 2;
          break;
        case 200:
          this.blockInch = true;
          this.updateScale();
          break;
        case 210:
          this.blockInch = false;
          this.updateScale();
          break;
        case 400:
          this.comp = 0;
          break;
        case 410:
        case 411:
          this.comp = 1;
          compDirect = g === 411;
          break;
        case 420:
        case 421:
          this.comp = 2;
          compDirect = g === 421;
          break;
        case 430:
        case 431:
        case 440:
        case 434:
        case 435:
          this.tlc = true;
          tlcOn = true;
          this.setTcp(g === 434 || g === 435);
          this.tcpIjk = g === 435;
          if (this.kin) {
            if (this.tcp) this.holdRot(1, true);
          } else if (g === 434 || g === 435) {
            if (this.rotAxis) {
              this.holdRot(1, true);
              this.w.add(`G${g / 10} 공구 끝점 제어: 프로그램 좌표를 공구 끝 경로로 그대로 그림(공구 방향은 그리지 않음)`, line);
            } else if (g === 434) this.w.add('G43.4 공구 끝점 제어는 위치만 그림(회전축 무시)', line);
          }
          break;
        case 1430:
        case 2340:
          // Haas G143(5축 공구 길이 보정)·G234(공구 중심점 제어 TCPC): G43·G43.4처럼 공구 길이 보정을 켜고, 블록의 좌표는 이동
          if (this.dialect !== 'haas') {
            this.w.add(`지원하지 않는 G${g / 10}`, line);
            if (unknownG < 0) unknownG = g;
            break;
          }
          this.tlc = true;
          tlcOn = true;
          this.setTcp(g === 2340);
          if (g === 2340 && this.rotAxis) {
            this.holdRot(1, true);
            if (!this.kin) this.w.add(`G${g / 10} 공구 끝점 제어: 프로그램 좌표를 공구 끝 경로로 그대로 그림(공구 방향은 그리지 않음)`, line);
          }
          break;
        case 490:
          this.tlc = false;
          this.holdRot(1, false);
          this.setTcp(false);
          this.hNum = -1;
          this.noteToolLengthOff();
          break;
        case 540:
        case 550:
        case 560:
        case 570:
        case 580:
        case 590:
          this.selectWcs((g - 540) / 10, line);
          break;
        case 541: {
          const p = blk.has[LP] ? Math.round(blk.val[LP]!) : 1;
          blk.has[LP] = 0;
          this.selectWcs(5 + p, line);
          break;
        }
        case 591:
        case 592:
        case 593:
          this.selectWcs(6 + (g - 591), line);
          break;
        case 1540: {
          // Haas G154 P1~P99 = 추가 작업 좌표계(G54.1 P와 같은 번호)
          const p = blk.has[LP] ? Math.round(blk.val[LP]!) : 1;
          blk.has[LP] = 0;
          this.selectWcs(5 + p, line);
          break;
        }
        case 150:
          // G15 극좌표 끝. Okuma G15 Hn은 작업 좌표계 n 고르기
          if (blk.has[7]) {
            this.selectWcs(Math.max(0, Math.round(blk.val[7]!) - 1), line);
            blk.has[7] = 0;
          } else this.polar = false;
          break;
        case 1500:
          // Haas G150 범용 포켓(밀링). 그 밖에서는 모르는 G(블록의 좌표는 이동이 아니다)
          if (this.dialect === 'haas' && !this.lathe) g150 = true;
          else {
            this.w.add('지원하지 않는 G150', line);
            if (unknownG < 0) unknownG = g;
          }
          break;
        case 700:
        case 710:
        case 720:
          // Haas 밀링 볼트 구멍 패턴 G70(원)·G71(호)·G72(직선) — 선반 모드의 G70~G72는 latheCode가 먼저 받는다
          if (this.dialect === 'haas') boltG = g;
          else {
            this.w.add(`지원하지 않는 G${g / 10}`, line);
            if (unknownG < 0) unknownG = g;
          }
          break;
        case 960:
          // 527차: 밀링 모드의 G96(주속 일정)은 지름을 몰라 회전수를 셈하지 못한다(선반 모드는 latheCode) — 전에는 말없이 S를 회전수로 셌다(G96 S200 = 200rpm)
          this.w.add('G96 주속 일정은 선반 모드에서만 셈 — S를 회전수로 봄', line);
          break;
        case 610:
        case 611:
        case 640:
        case 970:
        case 1030:
        case 1870:
        case 940:
          if (g === 940) this.feedMode = 94;
          // 607차: G61은 블록마다 멈춤. LinuxCNC의 G61은 꺾인 자리만이고(폭 0 — modeWords) G61.1이 블록마다, GRBL의 G61은 여느 때의 상태라 뜻이 없다.
          // 608차: 다른 제어기의 G61.1은 멈춤이 아니라 정밀 제어를 켜는 것이다
          else if (g === 610 || g === 611 || g === 640) this.setExact(this.dialect === 'linuxcnc' ? g === 611 : g === 610 && this.dialect !== 'grbl', line);
          break;
        case 930:
          this.feedMode = 93;
          break;
        case 950:
          this.feedMode = 95;
          break;
        case 900:
          this.absolute = true;
          break;
        case 910:
          this.absolute = false;
          break;
        case 901:
          this.arcAbs = true;
          break;
        case 911:
          this.arcAbs = false;
          break;
        case 980:
          this.retractR = false;
          break;
        case 990:
          this.retractR = true;
          break;
        case 160:
          // G16 극좌표: 평면 첫 축 = 반지름, 둘째 축 = 각(도). 처음 반지름·각은 지금 자리(원점 기준)
          if (!this.polar) {
            const q = this.progPos();
            const [u0, u1] = PLANE_AXES[this.plane]!;
            this.polar = true;
            // 571차: Mach3의 극 중심은 G16을 켤 때의 자리다(설명서 「The current coordinates of the controlled point are the temporary center」) — 전에는 작업 원점이었다
            // 572차: 그래서 켤 때의 반지름은 0이다 — 전에는 작업 원점에서 잰 거리라, 각만 적은 첫 이동(`G16`·`Y90`)이 있지도 않은 반지름만큼 뛰었다
            const here = this.dialect === 'mach3';
            this.polarC = here ? [q[u0]!, q[u1]!] : [0, 0];
            this.polarO = this.polarC;
            this.polarR = here ? 0 : Math.hypot(q[u0]!, q[u1]!);
            this.polarA = (Math.atan2(q[u1]!, q[u0]!) * 180) / Math.PI;
          }
          break;
        case 682:
          // G68.2 기울인 작업 평면: 이 블록의 X·Y·Z·I·J·K는 원점과 각(이동이 아니다)
          nonModal = 682;
          break;
        case 2680:
          // Haas G268(기울인 평면 — G68.2와 같은 꼴, Q는 오일러 차례)
          if (this.dialect === 'haas') nonModal = 682;
          else {
            this.setPlane(undefined, false);
            this.w.add('지원하지 않는 G268', line);
            if (unknownG < 0) unknownG = g;
          }
          break;
        case 683:
        case 684:
          // 581차: 읽지 않는 기울인 평면(G68.3 공구 축에 맞춘 평면·G68.4 더하기) — 그 뒤 좌표는 어느 평면의 것인지 모른다(G69까지)
          this.setPlane(undefined, false);
          this.w.add(`지원하지 않는 G${g / 10}`, line);
          if (unknownG < 0) unknownG = g;
          break;
        case 90:
        case 620:
        case 630:
          // G9 정확 정지(한 블록)·G62 모서리 이송 조정·G63 태핑 모드: 이동은 그대로
          if (g === 90) this.exactOnce = true;
          break;
        case 670:
          // 529차: G66 모달 매크로 끄기
          this.g66 = null;
          break;
        case 600:
        case 270:
        case 290:
          // G60 한 방향 위치 결정·G27 기준점 확인·G29 기준점에서 복귀: 끝점까지 급속 한 번
          oneShot = true;
          if (g === 600) this.exactOnce = true;
          break;
        case 331:
          // LinuxCNC G33.1 강성 탭: 끝점까지 이송으로 들어갔다 같은 길로 나온다
          tapOneShot = true;
          break;
        case 120:
        case 130:
          if (this.dialect === 'linuxcnc') {
            this.w.add(`지원하지 않는 G${g / 10}`, line);
            unknownG = g;
          } else pocket = g;
          break;
        case 70:
        case 80:
          // LinuxCNC 선반 지름·반지름 모드(선반 모드에서만 읽는다). Fanuc G08은 미리 읽기(무시)
          if (this.dialect === 'linuxcnc') this.w.add('G7/G8 선반 지름·반지름 모드는 선반 모드에서만 읽음', line);
          break;
        default:
          // 533차: Haas G101(거울 켜기)·G100(끄기) — 블록의 축 낱말은 이동이 아니다(아래 nonModal)
          if ((g === 1010 || g === 1000) && this.dialect === 'haas') {
            nonModal = g;
            break;
          }
          if (g >= 1100 && g <= 1290 && g % 10 === 0 && this.dialect === 'haas' && !(this.lathe && (g === 1120 || g === 1130))) {
            // Haas G110~G129 = G154 P1~P20(Fanuc 계열에서는 사용자 매크로 G일 수 있고, 선반 G112·G113은 극좌표 보간)
            this.selectWcs(5 + (g / 10 - 109), line);
            break;
          }
          this.w.add(`지원하지 않는 G${(g / 10).toFixed(g % 10 ? 1 : 0)}`, line);
          if (unknownG < 0) unknownG = g;
      }
    }
    if (blk.gCount) this.modeWords(blk, line);
    // 반경 보정 구간 기록(보정 경로 계산용 — 프로그램 경로는 그대로)
    if (blk.has[LD] && !compDirect && this.comp === compBefore && !this.comp) this.dReg = Math.round(blk.val[LD]!);
    else if (this.comp !== compBefore || compDirect || (blk.has[LD] && this.comp)) this.compChange(blk, line, compDirect);

    // 이송·주축·공구
    if (blk.has[LF]) this.feed = this.feedMode === 93 ? blk.val[LF]! : blk.val[LF]! * this.scale;
    if (blk.has[LS]) {
      if (this.css) this.cssV = Math.abs(blk.val[LS]!);
      else {
        this.speed = Math.abs(blk.val[LS]!);
        this.cssRpm = false;
      }
    }
    let m6 = false;
    let spinOn = false;
    for (let k = 0; k < blk.mCount; k++) {
      const m = blk.m[k]!;
      if (m === 6) m6 = true;
      else if (m === 3 || m === 4) {
        this.spindleDir = m;
        spinOn = true;
      }
      else if (m === 5) this.spindleDir = 0;
      else if (m === 7 || m === 8) this.coolant = true;
      else if (m === 9) this.coolant = false;
    }
    if (blk.has[LT]) {
      this.selTool = this.toolOf(Math.round(blk.val[LT]!));
      const tInfo = blk.comments.length ? blk.comments.join(' ') : '';
      if (tInfo) this.addToolInfo(this.selTool, tInfo);
      if (!this.seenM6 && !m6) this.changeTool(this.selTool, line);
    }
    if (m6) {
      this.seenM6 = true;
      // 563차: 교환이 주축을 세운다(같은 블록의 M3는 교환 뒤에). 선반 공구대의 M6은 주축을 두고 돈다
      if (!this.lathe && !spinOn && this.selTool >= 0 && this.selTool !== this.tool) this.spindleStopAtChange();
      if (this.selTool >= 0) this.changeTool(this.selTool, line);
    }
    // 안전 확인: 공구 길이 보정 번호(H)·반경 보정 번호(D)가 공구 번호와 다른지(공구 교환 뒤에 본다)
    // 566차: 혼자 적은 H0도 길이 보정을 푼다(Haas 「H0, M30, and RESET will also cancel G43 or G44」 — 검색 요지)
    if (tlcOn || (this.tlc && this.h0Zero && blk.has[7] && blk.val[7] === 0)) this.noteToolLength(blk.has[7] ? Math.round(blk.val[7]!) : undefined, line);
    if (tlcOn && blk.has[7] && (this.lenGeo.size || this.lenWear.size)) {
      const h = Math.round(blk.val[7]!);
      if (this.lenGeo.has(h) || this.lenWear.has(h)) this.hLengths.push(this.mb.count, h, (this.lenGeo.get(h) ?? 0) + (this.lenWear.get(h) ?? 0));
    }
    if ((this.comp === 1 || this.comp === 2) && blk.has[LD] && !compDirect && this.dialect !== 'siemens') this.checkToolNumber('D', Math.round(blk.val[LD]!), line);
    // 현재 블록 표시용 D 번호(Siemens는 날 번호 그대로)
    if (blk.has[LD] && !compDirect) this.dNum = Math.round(blk.val[LD]!);
    this.offsetLog(blk, tlcOn);

    if (this.reach) this.reachLength(blk, tlcOn);

    // 휴지
    if (nonModal === 40) {
      if (blk.has[LP]) this.dwell(this.dwellSeconds(blk, LP));
      else if (blk.has[LX]) this.dwell(this.dwellSeconds(blk, LX));
      else if (blk.has[LU]) this.dwell(this.dwellSeconds(blk, LU));
      return this.endBlock(blk, line);
    }

    if (this.fanucLathe) {
      const on = blk.hasG(121) || blk.hasG(1120) || blk.hasG(71) || blk.hasG(1070);
      if (on) this.cLength = !(blk.has[LC] && blk.val[LC] === 0 && (blk.hasG(71) || blk.hasG(1070)));
      else if (blk.hasG(131) || blk.hasG(1130)) this.cLength = false;
      // 다른 G 코드에 딸린 H는 그 코드의 뜻이다
      if (blk.has[LH] && !((nonModal >= 0 && nonModal !== 280 && nonModal !== 300) || unknownG >= 0 || tlcOn || this.lcmd || (motionG >= 0 ? motionG : this.motion) >= 900 || [97, 98, 198].some((m) => blk.hasM(m)))) this.latheH(blk, line);
    }
    const uw = this.fanucLathe && (blk.has[LU] || blk.has[LW]);
    const axisGiven = blk.has[LX] || blk.has[LY] || blk.has[LZ] || uw;
    const corner = this.cornerOf(blk, motionG >= 0 ? motionG : this.motion);
    if (corner?.label === 'C') blk.has[LC] = 0;
    // 566차: 선반 한 블록 꼴 G76의 A는 공구 끝 각이다(oneBlockThread — 전에는 「회전축(A·B·C)은 무시함」이 함께 나왔다)
    const rotGiven = (blk.has[0] && !(this.fanucLathe && this.lcmd === 760)) || blk.has[1] || blk.has[2];
    if (rotGiven) {
      this.sawRotary = true;
      if (!this.rotAxis && !(this.kin && this.tcp) && !(nonModal === 680 && this.dialect === 'mach3')) this.w.add('회전축(A·B·C)은 무시함', line);
    }
    // 578차: 각은 늘 적어 둔다(회전축 낱말이 있는 블록만) — 뒤에 공구 방향 벡터가 나오면 앞 방향을 알아야 한다
    if (rotGiven || this.turnLog || this.dirLog) {
      const home = nonModal === 280 || nonModal === 300;
      const code = home || nonModal < 0 || nonModal === 530 ? 0 : Math.floor(nonModal / 10);
      if (rotGiven) this.logTurn(this.turnWords(blk, code > 0 || nonModal === 530), line, code);
      if (this.curved) this.spinLost();
      if (blk.hasG(71) || blk.hasG(1070)) this.spinOff();
      // 기준점으로: 적은 축은 중간점 각을 거쳐 0도로, 축을 하나도 적지 않으면 모든 축이
      if (home && (rotGiven || (!axisGiven && (this.dirLog || this.turnAt.some((v) => v))))) this.logTurn([0, 1, 2].map((k) => (!rotGiven || blk.has[k] ? 0 : undefined)), line);
      if (home || oneShot) this.spinRapid();
    }
    // 579차: G43.5는 직선 이동의 I J K가 공구 방향이다(검색 요지 — 빠진 칸의 뜻을 몰라 읽지 않음). 똑바로 선 것처럼 보이지 않게 모른다고 적는다
    if (this.tcp && this.tcpIjk && (motionG >= 0 ? motionG : this.motion) <= 10 && (blk.has[8] || blk.has[9] || blk.has[10])) {
      if (this.kin || this.dirLog) this.loseDir(line);
      else this.losePose(line);
    }
    if ((this.fanucLathe ? blk.has[21] : blk.has[20] || blk.has[21] || blk.has[22]) && nonModal !== 40) this.w.add('U·V·W 축은 무시함', line);

    // 571차: GRBL·LinuxCNC의 G43.1은 적은 축만큼 공구 길이를 바꾸는 것이고 이동이 아니다(「Dynamic Tool length offset, offsets Z end of tool position for subsequent moves」).
    // 전에는 `G43.1 Z-5`를 Z-5까지 내려가는 이동으로 그렸다. Fanuc의 G43.1은 이동과 함께 적는 다른 기능이라 그대로다
    if (blk.hasG(431) && (this.dialect === 'grbl' || this.dialect === 'linuxcnc')) {
      this.modalOnly(motionG, cycleG);
      return this.endBlock(blk, line);
    }

    // 523차: 작업 좌표의 절대 값으로 자리를 잡음(증분·G53·G28은 아님) — 작업 좌표계를 고르기 전이면 G54의 자리다(selectWcs)
    if (nonModal < 0 && this.absolute && !machine && (blk.has[LX] || blk.has[LY] || blk.has[LZ])) this.placed = true;

    // 비모달
    switch (nonModal) {
      case 100:
        this.g10(blk, line);
        return this.endBlock(blk, line);
      case 110:
        return this.endBlock(blk, line);
      case 920:
        // 631차: 선반에서 아직 움직이지 않았으면 회전 중심이 X0이다
        if (this.lathe && !this.reach && !this.xf && !(this.known & 5)) this.latheDatum(blk, line);
        else this.preset(blk, [0, 1, 2]);
        return this.endBlock(blk, line);
      // 570차: G92.1은 값을 0으로, G92.2는 끄기만, G92.3은 적어 둔 값을 다시 건다(LinuxCNC 설명서 「suspends but does not zero out the G92 variables」·
      // 「applies offset values that have been suspended」). 전에는 G92.3이 아무 일도 하지 않아 뒤 경로가 G92 앞 원점에 그려졌다
      case 921:
      case 922:
      case 923:
        if (nonModal === 921) this.g92Par = this.rot92Par = [0, 0, 0];
        this.g92On = nonModal === 923;
        this.g92 = this.g92On ? this.g92Par.slice() : [0, 0, 0];
        this.rot92 = this.g92On ? this.rot92Par.slice() : [0, 0, 0];
        this.updateOff();
        return this.endBlock(blk, line);
      case 520: {
        // 570차: LinuxCNC의 G52는 G92와 같은 칸이다(「G52 and G92 share the same offset registers. Therefore, setting G52 will override any earlier G92 setting」) — 전에는 둘을 더했다
        const shared = this.dialect === 'linuxcnc';
        const to = shared ? this.g92 : this.g52;
        for (let a = 0; a < 3; a++) {
          const L = AXIS_LETTER[a]!;
          if (blk.has[L]) to[a] = blk.val[L]! * this.axScale[a]!;
          if (blk.has[a]) (shared ? this.rot92 : this.rot52)[a] = blk.val[a]!;
        }
        if (shared) {
          this.g92Par = to.slice();
          this.rot92Par = this.rot92.slice();
          this.g92On = true;
        }
        this.updateOff();
        return this.endBlock(blk, line);
      }
      case 510:
        this.g51(blk, line);
        return this.endBlock(blk, line);
      case 511:
        this.g511(blk, line);
        return this.endBlock(blk, line);
      case 501:
        this.g501(blk, line);
        return this.endBlock(blk, line);
      case 1010:
      case 1000:
        // 533차: Haas G101 X0.(그 축 거울 켜기)·G100 X0.(끄기) — 적은 축을 작업 원점에서 뒤집는다. 축 값은 뜻이 없고 축 없는 G100·G101은 아무것도 하지 않는다
        // (G51.1 X0·G50.1 X0과 같은 길 — 원호 방향도 뒤집힘). 근거는 Haas G 코드 설명의 검색 요지(쪽은 403): 「G101 X0. (turns on mirror imaging for the X-Axis)」,
        // 「axis motion may be mirrored (or reversed) around the work zero point」, 선반 쪽 「the actual value given for the X or Z code has no effect; G100 or G101 by itself has no effect」.
        // 전에는 「지원하지 않는 G101」이라 대칭 없이 그렸다
        if (blk.has[LX] || blk.has[LY] || blk.has[LZ]) {
          for (const L of AXIS_LETTER) if (blk.has[L]) blk.val[L] = 0;
          if (nonModal === 1010) this.g511(blk, line);
          else this.g501(blk, line);
        }
        return this.endBlock(blk, line);
      case 680:
        this.g68(blk, line);
        return this.endBlock(blk, line);
      case 682:
        this.g682(blk, line);
        return this.endBlock(blk, line);
      case 280:
      case 300: {
        // 중간점 → 기준점
        const mid = this.targets(blk, false);
        this.angTo = this.angOf(blk, false);
        this.emit(MOVE_RAPID, mid[0]!, mid[1]!, mid[2]!, line);
        this.finishAng();
        const home = this.homeFor(nonModal);
        // 545차: 회전축만 준 G28 A0. C0.은 그 축만(LinuxCNC G28 「Any axis not specified will not move.」) — 전에는 축 낱말이 없는 G28처럼 X·Y·Z 모두로 보아
        // 공구 축을 안전 높이로 올렸고 뒤 절삭이 공중에 그려졌다
        const all = !axisGiven && !rotGiven;
        const given = (a: number): boolean => all || !!blk.has[AXIS_LETTER[a]!] || (a === 0 && !!uw && !!blk.has[LU]) || (a === 2 && !!uw && !!blk.has[LW]);
        // 571차: 회전축도 중간점을 거쳐 기준점(0도, G28.1이 적어 둔 각)으로 돈다 — 전에는 G28 A0 뒤에도 앞 각으로 계속 감겼다
        if (this.rotAxis) this.angTo = this.ang.map((v, k) => (all || blk.has[k] ? (this.rotHome[nonModal]?.[k] ?? -this.angBase(k)) : v));
        if (home) {
          const t = [0, 1, 2].map((a) => (given(a) ? home[a]! : this.pos[a]!));
          this.emit(MOVE_RAPID, t[0]!, t[1]!, t[2]!, line, FLAG_MACHINE);
        } else this.machineEstimate((given(0) ? 1 : 0) | (given(1) ? 2 : 0) | (given(2) ? 4 : 0), line, `G${nonModal / 10}`);
        // 직선 축이 움직이지 않았으면 회전만
        if (this.angTo) this.emit(MOVE_RAPID, this.pos[0]!, this.pos[1]!, this.pos[2]!, line);
        this.finishAng();
        return this.endBlock(blk, line);
      }
      case 281:
        this.stored28 = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
        this.rotHome[280] = [...this.ang];
        return this.endBlock(blk, line);
      case 301:
        this.stored30 = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
        this.rotHome[300] = [...this.ang];
        return this.endBlock(blk, line);
    }

    // 극좌표(G16): 평면 두 축 낱말(반지름·각)을 절대 직교 좌표로 바꿔 둔다(이동·고정 사이클 모두)
    this.polarAgain = null;
    if (this.polar && !this.lathe) this.polarBlock(blk);

    // Haas 볼트 구멍 패턴: 지금 고정 사이클을 패턴 자리마다
    if (boltG >= 0) {
      this.boltPattern(boltG, blk, line);
      return this.endBlock(blk, line);
    }
    // 원형 포켓(G12·G13): 지금 자리를 중심으로
    if (pocket >= 0) {
      this.circPocket(blk, line, pocket === 130);
      return this.endBlock(blk, line);
    }
    // Haas G150 범용 포켓: 같은 블록의 모달 낱말(G80 취소·이동 꼴)은 남기고, 층마다 P 부프로그램을 부른다
    if (g150) {
      this.modalOnly(motionG, cycleG);
      this.g150(blk, line);
      return this.endBlock(blk, line);
    }
    // 모르는(또는 매개변수만 받는) G가 있는 블록의 좌표는 이동이 아니다 — 그리지 않는다
    if (unknownG >= 0 && (axisGiven || rotGiven)) {
      this.w.add(`G${(unknownG / 10).toFixed(unknownG % 10 ? 1 : 0)} 블록의 좌표는 이동으로 그리지 않음`, line);
      this.spinOff();
      // 이동은 그리지 않아도 같은 블록의 모달 낱말(G0~G3 이동 꼴, G80 취소·고정 사이클 고르기)은 다음 블록에 남는다
      this.modalOnly(motionG, cycleG);
      return this.endBlock(blk, line);
    }

    // 회전축 각(감기를 켰을 때) — 이번 블록의 이동이 이 각까지 고르게 돈다
    if (rotGiven) this.angTo = this.angOf(blk, machine);

    // 선반 복합 사이클·좌표 설정
    if (this.lcmd) {
      const c = this.lcmd;
      this.lcmd = 0;
      this.latheCmd(c, blk, line);
      this.finishAng();
      return this.endBlock(blk, line);
    }

    if (tapOneShot && axisGiven) {
      const s = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
      const t = this.targets(blk, false);
      // 525차: I = 나올 때의 회전수 배수(LinuxCNC 설명서 G33.1 「optional spindle speed multiplier for faster return move」 — 전에는 읽지 않아 나오는 시간이 들어가는 시간과 같았다)
      const back = blk.has[LI] && blk.val[LI]! > 0 ? blk.val[LI]! : 1;
      this.atLead(blk.has[LK] ? Math.abs(blk.val[LK]!) * this.scale : 0, () => {
        this.noteTap();
        this.emit(MOVE_DRILL, t[0]!, t[1]!, t[2]!, line, FLAG_CYCLE);
        const sp = this.speed;
        this.speed = sp * back;
        this.emit(MOVE_FEED, s[0]!, s[1]!, s[2]!, line, FLAG_CYCLE);
        this.speed = sp;
      });
      this.finishAng();
      return this.endBlock(blk, line);
    }
    // 한 블록 위치 결정(G60·G27·G29): 모달 이동은 그대로 두고 끝점까지 급속
    if (oneShot && axisGiven) {
      const t = this.targets(blk, false);
      this.emit(MOVE_RAPID, t[0]!, t[1]!, t[2]!, line);
      this.give((blk.has[LX] ? 1 : 0) | (blk.has[LY] ? 2 : 0) | (blk.has[LZ] ? 4 : 0));
      this.finishAng();
      return this.endBlock(blk, line);
    }

    // LinuxCNC NURBS(G5.2 … G5.3): 다른 이동 꼴·고정 사이클이 끼면 모은 조정점은 G5.3 없이 끝난다
    if (this.nurbs && ((motionG >= 0 && motionG !== 52 && motionG !== 53) || cycleG > 0)) this.nurbsFallback('G5.3 없이 다른 이동 꼴이 옴', line);
    if (motionG === 52 || motionG === 53 || (motionG < 0 && cycleG <= 0 && this.motion === 52)) {
      if (motionG >= 0) {
        this.motion = motionG;
        if (this.cycle) this.cancelCycle();
      }
      this.splinePQ = null;
      this.nurbsBlock(blk, line, motionG === 53, machine);
      this.finishAng();
      return this.endBlock(blk, line);
    }
    // 477차: 끝점을 셈하기 전이라 lineNotes에 모아 두고, 그 직선이 한도 안일 때만 낸다(423차 꼴 — 넘친 이동에는 「그리지 않음」 하나만)
    if (motionG < 0 && cycleG <= 0 && this.motion === 53 && axisGiven && !this.cycle) this.lineNotes.push('G5.3 뒤에 이동 꼴(G0·G1 등) 없이 좌표가 옴 — 이송 직선으로 그림');

    // 이동
    if (motionG >= 0) {
      if (motionG !== this.motion && motionG < 900) this.boxX = this.boxZ = NaN;
      this.motion = motionG;
      if (this.cycle) this.cancelCycle();
    }
    if (cycleG === 800) this.cancelCycle();
    else if (cycleG > 0) {
      if (this.cycle !== cycleG) {
        if (!this.cycle) this.cycleFresh = true;
        this.cycle = cycleG;
      }
    }
    // 529차: G66이 건 깊이에서 축을 움직이는 블록이면 이동 뒤 매크로를 부른다.
    // 531차: 고정 사이클 블록(G81 X… 뒤 X·Y만 있는 블록)도 구멍을 뚫은 뒤 부른다 — 「a macro is called after a block specifying movement along axes is executed」
    // (mfgrobots 「Create a Custom G81 Drilling Cycle Using Fanuc Macro and G66 Modal Call」)에 고정 사이클 블록을 빼는 말이 없다. 되풀이 0(K0·L0)으로 움직이지 않은 블록은 빼고.
    // 전에는 529차가 근거 없이(검색 요지) 고정 사이클 블록을 빼 매크로가 말없이 빠졌다
    // 625차: 끝점 없이 I·J·K만 적은 원호는 제자리에서 도는 온 원이다. G2·G3을 켠 채 다음 줄에 `I5.`만 적어도 같다(Beckhoff TwinCAT CNC 설명서 G02·G03 — 「If under active G02/G03 the
    // interpolation parameters are programmed without the circle ending point …, a full circle is traversed」, 예 `N30 I10 J10 (Full circle)`). 전에는 G2·G3을 다시 적은 줄만 그리고 나머지는 말없이 건너뛰었다.
    // 보정을 켜고 끄는 줄의 I J는 방향이라 원으로 읽지 않는다
    const arcOn = this.motion === 20 || this.motion === 30;
    const noEnd =
      arcOn && !this.cycle && !axisGiven && (motionG >= 0 ? !!(blk.has[LI] || blk.has[LJ] || blk.has[LK]) : !rotGiven && unknownG < 0 && !this.tcpIjk && !(blk.hasG(400) || blk.hasG(410) || blk.hasG(420)) && PLANE_AXES[this.plane]!.slice(0, 2).some((a) => blk.has[OFFSET_LETTER[a]!]));
    let callG66 = !!this.g66 && this.stack.length === this.g66.depth && (axisGiven || rotGiven || noEnd);
    if (this.cycle && motionG < 0) {
      // 571차: 회전축만 적은 블록도 구멍이다(Fanuc 계열은 축 낱말이 하나라도 있으면 뚫는다, 검색 요지). LinuxCNC·Mach3은 사이클 중 회전축을 받지 않아 전과 같다.
      // 584차: 회전축을 감지 않는 보통의 화면에서도 뚫는다 — 전에는 구멍 수·시간·구멍 표·고른 면 깎기에서 돌린 면의 첫 구멍이 빠졌다
      const turn = rotGiven && this.dialect !== 'linuxcnc' && this.dialect !== 'mach3';
      if (axisGiven || blk.has[LR] || cycleG > 0 || turn) {
        this.axSet |= this.setAxes(blk) & 3;
        if (!this.doCycle(blk, line) || !(axisGiven || turn)) callG66 = false;
      } else callG66 = false;
    } else if (axisGiven && machine && !this.g53Sure(blk)) {
      this.g53Unsure(blk, line);
    } else if (axisGiven) {
      if (machine && this.motion > 10) this.w.add('G53과 원호는 함께 쓸 수 없음', line);
      this.axSet |= this.setAxes(blk);
      const t = this.targets(blk, machine);
      const x = t[0]!;
      const y = t[1]!;
      const z = t[2]!;
      // 423차: 프로브·G33 「끝점까지 직선으로 그림」은 그 직선이 한도 안일 때만(lineFits — 아래 emit과 같은 문턱)
      if (this.lineNotes.length) this.flushLineNotes(line, this.lineFits(x, y, z));
      // G5가 I·J 없이 앞 스플라인을 이어 쓰는 것은 G5끼리만(다른 이동이 끼면 끊긴다)
      if (this.motion !== 50) this.splinePQ = null;
      if (this.css) this.cssSpeed(this.pos[0]!, x);
      // 563차: 역시간 이송은 F가 그 이동 하나의 시간이라 블록마다 적는다(LinuxCNC 설명서 G93 — 「an F word must appear on every line which has a G1, G2, or G3 motion」).
      // 전에는 앞 F로 말없이 셌다. Siemens는 F가 이어져 보지 않는다
      if (this.feedMode === 93 && !blk.has[LF] && this.motion !== 0 && this.motion < 900 && this.feed > 0 && this.dialect !== 'siemens')
        this.w.add('G93(역시간 이송)에서 F가 없는 이동 — 앞 F로 셈(LinuxCNC는 오류)', line);
      if (this.motion >= 900) this.latheBox(this.motion, x, z, blk, line);
      else if (this.motion === 20 || this.motion === 30) this.arc(blk, line, x, y, z);
      else if ((this.motion === 50 || this.motion === 51) && !machine) this.spline(blk, line, x, y, z);
      else if (this.tangentArc && this.motion === 10 && !machine) this.emitTangentArc(this.plane, x, y, z, line, 'CT');
      else {
        // 563차: 프로브(G31·G38)는 주축을 세우고 하고, Siemens G331·G332 강성 탭은 제어기가 주축을 돌린다 — 「주축이 멈춘 채」로 세지 않는다
        if (probe && this.tool >= 0) this.probeTools.add(this.tool);
        this.noSpin = probe || (this.leadMove && this.rigidTap);
        if (this.leadMove && this.motion === 10) this.atLead(this.threadLead(blk), () => this.emit(MOVE_FEED, x, y, z, line, machine ? FLAG_MACHINE : 0));
        else this.emit(this.motion === 0 ? MOVE_RAPID : MOVE_FEED, x, y, z, line, machine ? FLAG_MACHINE : 0);
        this.noSpin = false;
      }
      if (corner) this.requestCorner(corner.kind, corner.size, line, this.plane, corner.label, undefined, false, corner.alt);
      else if (blk.corner) this.w.add(`,${blk.corner.r ? 'R' : 'C'}: 급속·구멍 이동 뒤 모서리는 그대로 그림`, line);
      this.give((blk.has[LX] || (uw && blk.has[LU]) ? 1 : 0) | (blk.has[LY] ? 2 : 0) | (blk.has[LZ] || (uw && blk.has[LW]) ? 4 : 0));
    } else if (noEnd) {
      // 끝점 없이 IJK만: 제자리 완전한 원
      this.arc(blk, line, this.pos[0]!, this.pos[1]!, this.pos[2]!, true);
    } else if (this.angTo && !this.cycle) {
      // 회전축만 움직이는 블록
      this.emit(this.motion === 0 ? MOVE_RAPID : MOVE_FEED, this.pos[0]!, this.pos[1]!, this.pos[2]!, line);
    }
    this.finishAng();
    this.endBlock(blk, line);
    if (callG66 && !this.ended && this.stack.length === this.g66!.depth) this.modalMacroCall(line);
  }

  // ───────────── 618차: 기계의 범위(reach.ts) ─────────────

  /** 켜진 공구 길이가 축마다 옮기는 만큼. 새 길이는 그 축을 절대값으로 적을 때부터 듣는다(원점과 같은 길) */
  protected reachLen: readonly number[] = ZERO3;
  private reachTool = -1;
  /** Sinumerik: 이 공구에서 D0을 적었다 */
  private reachD0 = false;
  /** Sinumerik: 이 블록에서만 공구 보정을 누른다(SUPD) */
  protected reachSupd = false;
  private reachMinus = false;
  protected override reachBlind(): boolean {
    return this.tcp || !!this.tiltXf || this.curved;
  }
  private offsetLog(blk: Block, tlcOn: boolean): void {
    if (this.dialect === 'siemens') this.noteOff(this.edgeNow());
    else if (this.dialect === 'linuxcnc') {
      // G43.1은 값을 글에 적고 G43.2는 둘을 더해, 공구 표의 한 줄이 아니다
      if (blk.hasG(431) || blk.hasG(432)) this.noteOff(-1);
      else if (tlcOn) this.noteOff(blk.has[LH] ? Math.round(blk.val[LH]!) : this.tool);
      else if (!this.tlc) this.noteOff(0);
    } else if (this.lathe) {
      if (blk.has[LT]) this.selOff = Math.round(blk.val[LT]!);
      // M6을 기다리는 T는 아직 켜지지 않았다
      if (this.selTool === this.tool) this.noteOff(this.selOff);
    } else {
      // G43이 켜진 동안 H만 적어도 그 번호로 바뀐다(reachLength와 같은 조건). G41에 딸린 H는 반경의 번호다
      if (blk.has[LH] && (tlcOn || !(blk.mCount || blk.hasG(410) || blk.hasG(420)))) this.selOff = Math.round(blk.val[LH]!);
      else if (blk.hasG(490) || (this.dialect === 'grbl' && blk.hasG(431))) this.selOff = -1;
      this.noteOff(this.tlc ? this.selOff : 0);
    }
  }
  /** 636차: Sinumerik에서 지금 켜진 날(적지 않았으면 1) */
  protected edgeNow(): number {
    return this.dNum < 0 ? 1 : this.dNum;
  }
  /** 636차: 마지막으로 적은 보정 번호(선반의 T · 밀링의 H) */
  private selOff = -1;

  private reachLength(blk: Block, tlcOn: boolean): void {
    const reach = this.reach!;
    const was = this.reachLen;
    if (this.dialect === 'siemens') {
      if (this.tool !== this.reachTool) [this.reachTool, this.reachD0] = [this.tool, false];
      if (blk.has[LD]) this.reachD0 = blk.val[LD] === 0;
      const on = this.tool >= 0 && !this.reachD0 && !this.reachSupd;
      const up = PLANE_AXES[this.plane]![2];
      this.reachLen = [0, 1, 2].map((a) => (on && (this.lathe ? a !== 1 : a === up) ? reach.length(`T${this.tool}`, this.lathe ? a : 2) : 0));
    } else if (this.lathe && this.dialect !== 'linuxcnc' && this.dialect !== 'grbl') {
      if (!blk.has[LT]) return;
      // T0101의 뒤 두 자리가 보정 번호이고, 00이면 보정을 끈다
      const t = Math.round(blk.val[LT]!);
      const n = t >= 100 ? t % 100 : t;
      this.reachLen = n ? [reach.length(`T${n}`, 0), 0, reach.length(`T${n}`, 2)] : ZERO3;
    } else if (blk.hasG(490)) this.reachLen = ZERO3;
    // LinuxCNC G43.2: 켜진 길이에 하나 더
    else if (blk.hasG(432) && this.dialect === 'linuxcnc' && blk.has[LH]) this.reachLen = [was[0]!, was[1]!, was[2]! + reach.length(`H${Math.round(blk.val[LH]!)}`, 2)];
    else if (blk.hasG(431) && (this.dialect === 'grbl' || this.dialect === 'linuxcnc')) this.reachLen = was.map((v, a) => (blk.has[AXIS_LETTER[a]!] ? blk.val[AXIS_LETTER[a]!]! * this.axScale[a]! : v));
    else if (tlcOn || (this.tlc && blk.has[LH] && !blk.mCount && this.dialect !== 'linuxcnc')) {
      const h = blk.has[LH] ? Math.round(blk.val[LH]!) : this.dialect === 'linuxcnc' || this.hNum < 0 ? this.tool : this.hNum;
      // 글이 G10으로 값을 적은 길이는 그 값이다
      const own = this.lenGeo.has(h) || this.lenWear.has(h) ? (this.lenGeo.get(h) ?? 0) + (this.lenWear.get(h) ?? 0) : null;
      if (tlcOn) this.reachMinus = blk.hasG(440);
      const s = this.reachMinus ? -1 : 1;
      this.reachLen = h === 0 ? ZERO3 : [this.lathe ? s * reach.length(`H${h}`, 0) : 0, 0, s * (own ?? reach.length(`H${h}`, 2))];
    }
    if (this.reachLen.some((v, a) => v !== was[a])) this.updateOff();
  }

  /**
   * 571차: GRBL 조그 `$J=X10 F500` — G1처럼 분당 이송으로 움직이고 그 줄의 G20·G21·G90·G91·F는 남지 않는다(GRBL 위키 Jogging 「works like a normal G1 command」·F는 꼭 적음).
   * F 없는 조그는 GRBL이 받지 않아 움직이지 않는다
   */
  private jogBlock(blk: Block, line: number): void {
    blk.jog = false;
    if (!blk.has[LF]) return;
    const { motion, absolute, blockInch, feed, feedMode, cycle, retractR } = this;
    blk.set(6, 1, false);
    this.feedMode = 94;
    this.exec(blk, line);
    Object.assign(this, { motion, absolute, blockInch, feed, feedMode, cycle, retractR });
    this.updateScale();
  }

  /**
   * 522차: 이 블록 끝 모서리에 넣을 둥글리기·모따기(없으면 null) — 다음 이송 블록과의 사이에 호·직선이 저절로 들어간다(emitter.ts requestCorner).
   * - `,R`(두 요소에 접하는 반지름)·`,C`(모서리에서 앞뒤로 자르는 길이): Fanuc·Haas의 G01~G03
   * - Fanuc 계열 선반의 쉼표 없는 꼴: 한 축 G01의 R·C와, X로 갈 때 K·Z로 갈 때 I(값은 늘 반지름 값, 부호는 다음 블록의 방향이라 크기만 — 다음 블록이 정함).
   *   C는 C축(회전)을 쓰는 프로그램이면 축이다(cIsAxis)
   * 569차: 소수점 없는 큰 값(`,R2000`)이 적힌 그대로면 앞뒤 요소보다 클 때는 최소 입력 단위로 본다(alt)
   */
  protected cornerOf(blk: Block, mot: number): { kind: 'round' | 'chamferLeg'; size: number; label: string; alt?: number } | null {
    if (mot !== 10 && mot !== 20 && mot !== 30) return null;
    const c = blk.corner;
    const of = (v: number, dot: boolean): { size: number; alt?: number } => {
      const size = Math.abs(v) * this.scale;
      return dot || Math.abs(v) < 100 ? { size } : { size, alt: size / (this.blockInch ? 10000 : 1000) };
    };
    if (c) return { kind: c.r ? 'round' : 'chamferLeg', ...of(c.v, c.dot), label: c.r ? ',R' : ',C' };
    if (!this.fanucLathe || mot !== 10 || blk.hasG(320) || blk.hasG(330)) return null;
    const x = !!(blk.has[LX] || blk.has[LU]);
    if (x === !!(blk.has[LZ] || blk.has[LW])) return null;
    const L = blk.has[LR] ? LR : blk.has[x ? LK : LI] ? (x ? LK : LI) : blk.has[LC] && !this.rotAxis && !this.cIsAxis() ? LC : -1;
    return L < 0 ? null : { kind: L === LR ? 'round' : 'chamferLeg', ...of(blk.val[L]!, !!blk.dot[L]), label: String.fromCharCode(A + L) };
  }

  /** 585차: 극좌표·원통 보간(G12.1·G112·G7.1·G107) 안 — C와 H가 각이 아니라 길이다 */
  private cLength = false;
  /**
   * 585차: Fanuc 선반의 H = C축 증분. G 코드 체계 A는 절대·증분을 G90·G91이 아니라 낱말로 가른다(Fanuc 0i-TD 사용자 설명서 G 코드 표의 설명 6 — 「an address word (X/U, Z/W, C/H, Y/V)」,
   * 직접 읽음). 전에는 읽지 않아 `G83 … H90.`이나 `H90. K3`의 구멍이 말없이 빠졌다. C의 증분으로 바꿔 두면 사이클·되풀이·감기·면·이동 상태가 모두 C와 같은 길로 간다.
   * H의 뜻은 자리마다 다르다: 밀링은 길이 보정 번호, G65·G66은 인수, M98은 순서 번호, G43·G10·G15와 복합 사이클은 그 코드의 값(부른 쪽이 거른다). 뜻을 정하지 못하는 자리는 읽지 않고 알린다:
   * B·C 체계(증분은 G91), Haas·Mach3·Okuma 선반(근거를 찾지 못함), 보간 안(각이 아니라 길이), C와 함께 적은 블록, 사이클이 아닐 때 M 코드와만 적은 블록(기계 제작사 M 코드의 인수일 수 있다)
   */
  private latheH(blk: Block, line: number): void {
    const other = [LX, LY, LZ, LU, LV, LW, LA, LB].some((l) => blk.has[l]);
    if (this.latheSys !== 'A' || this.dialect === 'haas' || this.dialect === 'mach3' || this.okuma || this.cLength || blk.has[LC] || (blk.mCount > 0 && !other && !blk.gCount && !this.cycle)) {
      this.w.add('선반의 H를 C축 증분으로 읽지 않음 — 이 제어기나 이 블록에서는 다른 뜻일 수 있음', line);
      return;
    }
    blk.set(LC, this.o.integerUnits && !blk.dot[LH] ? blk.val[LH]! / 1000 : blk.val[LH]!, true);
    blk.axInc |= 8 << LC;
    blk.has[LH] = 0;
  }

  /** 522차: 선반 프로그램이 C를 축(회전)으로 쓰는지 — X·Z 없이 C만 있거나 두 축과 함께 있는 블록, G0·G28·G30의 C, 극좌표·원통 보간(G12.1·G112·G7.1·G107)이 있으면 축 */
  private cAxis: boolean | undefined;
  private cIsAxis(): boolean {
    if (this.cAxis !== undefined) return this.cAxis;
    for (let i = 0; i < this.src.lineCount; i++) {
      const t = sourceLine(this.src, i);
      if (!/[CG]/i.test(t)) continue;
      const s = splitComments(t, null);
      if (/G(?:12\.1|112|0?7\.1|107)(?![\d.])/.test(s)) return (this.cAxis = true);
      if (/(?:^|[\d.\]])C[-+]?[\d.#[]/.test(s) && (/[XU][-+]?[\d.#[]/.test(s) === /[ZW][-+]?[\d.#[]/.test(s) || /G(?:0?0|28|30)(?![\d.])/.test(s))) return (this.cAxis = true);
    }
    return (this.cAxis = false);
  }

  /** 이동 없이 모달만: 이동 꼴(G0~G3이 고정 사이클을 끈다)과 G80 취소·고정 사이클 고르기(구멍은 다음 블록부터) */
  protected modalOnly(motionG: number, cycleG: number): void {
    if (motionG >= 0) {
      if (motionG !== this.motion && motionG < 900) this.boxX = this.boxZ = NaN;
      this.motion = motionG;
      if (this.cycle) this.cancelCycle();
    }
    if (cycleG === 800) this.cancelCycle();
    else if (cycleG > 0 && this.cycle !== cycleG) {
      if (!this.cycle) this.cycleFresh = true;
      this.cycle = cycleG;
    }
  }

  /**
   * 608차: 모서리를 둥글리는 폭을 적은 블록. 설명서에서 읽은 것만 쓴다 — LinuxCNC G64 P 「the actual path will be no more than P- away from the programmed endpoint」,
   * P 없는 G64 「the best speed possible, no matter how far away」, Haas G187 E 「Sets the max corner rounding value, temporarily overriding Setting 85」.
   * 폭이 아니라 정밀도를 고르는 것(Fanuc G05.1 Q · G05 P · G08 P, Haas G187 P, 다른 제어기의 G61.1)은 적은 줄을 센다
   */
  private modeWords(blk: Block, line: number): void {
    const on = (l: number): boolean => !!blk.has[l] && blk.val[l] !== 0;
    if (blk.hasG(121) || blk.hasG(1120)) this.curved = true;
    else if (blk.hasG(131) || blk.hasG(1130)) this.curved = false;
    else if (blk.hasG(71) || blk.hasG(1070)) this.curved = on(LA) || on(LB) || on(LC);
    if (this.dialect === 'linuxcnc') {
      if (blk.hasG(640)) this.setWidth(line, blk.has[LP] ? Math.abs(blk.val[LP]!) * this.scale : Infinity);
      else if (blk.hasG(610)) this.setWidth(line, 0);
    } else if (this.dialect === 'haas' && blk.hasG(1870) && (blk.has[LE] || !blk.has[LP])) this.setWidth(line, blk.has[LE] ? Math.abs(blk.val[LE]!) * this.scale : -1);
    else if (blk.hasG(1870) || blk.hasG(611) || ((blk.hasG(51) || blk.hasG(50) || blk.hasG(80)) && (on(LP) || on(LQ)))) this.skipWidth(line);
  }

  /** 608차: 극좌표 보간(G12.1 — 회전축 낱말이 길이)과 원통 보간(G7.1 — F가 원통 면 위의 것) 동안에 도는 시간은 모른다. G7.1 블록의 값은 각이 아니라 원통의 반지름이다 */
  private curved = false;

  protected override isRapid(): boolean {
    return this.motion === 0 || !!this.cycle;
  }
  protected override rawFeed(): number {
    return this.feed / (this.feedMode === 93 ? 1 : this.scale);
  }
  /**
   * 608차: 도는 이송 블록에서 F가 재는 길이(emitter.ts). 읽은 것만 —
   * LinuxCNC: 직선 축이 움직이면 그 길이만, 회전축만이면 「rotary units in the ABC pseudo-cartesian system」.
   * Fanuc(30i 사용자 설명서 4.3절): 회전축만이면 도/분(「G91G01C-90.0 F300.0」이 300도/분), 직선 축과 함께면 1도를 1 mm(인치 입력이면 1 inch)로 본 합성 길이. 원호와 함께 도는 것은 적혀 있지 않다.
   * Mach3: 회전축 하나만이면 도/분, 직선 축과 함께면 기계 설정(보정 지름)에 달림. Sinumerik: 회전축만이면 도/분이고, 함께면 기계 자료(FGROUP의 처음 값)에 달림.
   * Haas(밀링 설명서의 설정 34 · 79): 「The feedrate in a program is always inches per minute (or mm per minute), therefore, the control must know the diameter of the part being machined in the A-axis
   * in order to compute angular feedrate」 — 그 지름을 준 축 하나만 돌면 둘레의 길이. 직선 축과 함께 도는 것은 적혀 있지 않다. 어느 제어기인지 모르는 글(ISO)은 읽은 설명서가 모두 같게 적은 것만: 회전축 하나만이면 도/분
   */
  protected override turnWay(way: number, sum: number, axes: number, by: readonly number[]): number {
    const alone = !(way > 1e-9);
    if (this.dialect === 'linuxcnc') return alone ? sum : way / this.scale;
    if (this.dialect === 'fanuc') return alone || this.motion === 10 ? Math.hypot(way / this.scale, sum) : NaN;
    const one = (axes & (axes - 1)) === 0;
    if (this.dialect === 'haas') {
      const dia = this.rotDia[Math.log2(axes)] ?? 0;
      return alone && one && dia > 0 ? this.rim(by[Math.log2(axes)]!, dia / 2) : NaN;
    }
    return alone && one && this.dialect !== 'grbl' ? sum : NaN;
  }

  /** 609차: 반지름 r(mm)에서 deg도를 도는 둘레의 길이(블록의 단위로) */
  protected rim(deg: number, r: number): number {
    return ((deg * Math.PI) / 180) * (r / (this.blockInch ? 25.4 : 1));
  }

  /**
   * 571차: 이 블록의 회전축 낱말이 가리키는 각(감기를 껐거나 낱말이 없으면 null). 절대 값에는 G92·G52로 옮긴 원점을 더하고(기계 좌표 G53은 빼고),
   * axAbs의 비트 3~5는 G91이어도 절대인 낱말이다(Siemens AC·DC·ACP·ACN — siemens.ts). axInc의 비트 3~5는 늘 증분(585차 선반의 H — latheH)
   */
  protected angOf(blk: Block, machine: boolean): Float64Array | null {
    if (!this.rotAxis || !(blk.has[0] || blk.has[1] || blk.has[2])) return null;
    return this.ang.map((v, k) => {
      if (!blk.has[k]) return v;
      if (machine) return blk.val[k]! - this.angBase(k);
      return blk.val[k]! + (!(blk.axInc & (8 << k)) && (this.absolute || blk.axAbs & (8 << k)) ? this.angOff(k) : v);
    });
  }

  /** 블록에서 쓰지 않은 회전 각을 지금 각으로 */
  protected finishAng(): void {
    if (this.angTo) {
      this.ang.set(this.angTo);
      this.angTo = null;
    }
  }

  /** 47차: 프로그램 안 공구 데이터가 준 지금 공구·날 d의 반지름(Siemens $TC_DP — siemens.ts). 옵션 공구 표 다음, G10 앞에 본다 */
  protected programRadius(_d: number | undefined): { r: number; src: string } | undefined {
    return undefined;
  }

  /** 620차: 보정 번호 d의 값이 든 기계의 칸 이름. LinuxCNC는 공구, Sinumerik은 공구와 날 */
  private radiusName(d: number): string {
    return this.dialect === 'siemens' ? `T${this.tool} D${Math.max(1, this.dNum)}` : this.dialect === 'linuxcnc' ? `T${d < 0 ? this.tool : d}` : `D${d}`;
  }
  /** 620차: 이동 범위를 볼 때, 프로그램이 값을 적지 않은 번호의 기계 값(reach.ts). 번호를 모르거나 넣지 않았으면 undefined */
  private reachRadius(d: number): number | undefined {
    const lone = this.dialect === 'siemens' || this.dialect === 'linuxcnc';
    return this.reach && (lone ? this.tool > 0 : d > 0) ? this.reach.radius(this.radiusName(d)) : undefined;
  }
  /** 621차: 그 번호의 기계 칸 이름(번호를 모르면 없음) */
  private slotOf(d: number): string | undefined {
    return (this.dialect === 'siemens' || this.dialect === 'linuxcnc' ? this.tool > 0 : d > 0) ? this.radiusName(d) : undefined;
  }

  /** 반경 보정 상태·반지름 바뀜 기록. D: Fanuc 계열은 보정 번호, LinuxCNC는 공구 번호(없으면 지금 공구), G41.1/G42.1은 지름 */
  protected compChange(blk: Block, line: number, direct: boolean): void {
    if (blk.has[LD]) {
      if (direct) this.dDirect = Math.abs(blk.val[LD]!) * this.scale;
      else this.dReg = Math.round(blk.val[LD]!);
    }
    // LinuxCNC G41.1/G42.1 L: 선반 공구 방향(0~9, 없으면 0 — XZ 평면에서만). 범위 밖은 LinuxCNC 오류라 경고하고 0으로
    if (direct) {
      const l = blk.has[LL] ? blk.val[LL]! : 0;
      const ok = Number.isInteger(l) && l >= 0 && l <= 9;
      if (!ok && this.lathe) this.w.add('G41.1/G42.1 L(선반 공구 방향)이 0~9의 정수가 아님 — LinuxCNC는 오류, 방향 없이 그림', line);
      this.lDirect = ok ? l : 0;
    }
    if (this.comp === 0) return this.noteComp(this.plane, line);
    const tag = `G4${this.comp === 1 ? 1 : 2}.1`;
    const linux = this.dialect === 'linuxcnc' || this.dialect === 'siemens';
    const d = this.dialect === 'siemens' ? this.tool : (this.dReg ?? (linux ? this.tool : -1));
    const latheXZ = this.lathe && this.plane === 1;
    // 선반(XZ)은 D가 없으면(Fanuc 선반 — 노즈 R은 T의 보정 번호 쪽) 지금 공구 번호로 공구 표를 찾는다
    const key = latheXZ && d < 0 ? this.tool : d;
    const name = `${linux || key !== d ? 'T' : 'D'}${key}`;
    const dynamic = direct && this.dDirect !== undefined;
    let radius: number | undefined;
    let source = '';
    let slot: string | undefined;
    let dd = d;
    const tt = !dynamic && key >= 0 ? this.o.toolTable?.[key] : undefined;
    if (dynamic) {
      radius = this.dDirect! / 2;
      source = `${tag} D 지름`;
      dd = -1;
    } else {
      const g = this.radiusGeo.get(key);
      const wear = this.radiusWear.get(key);
      const pr = tt && (tt.radius !== undefined || tt.diameter !== undefined) ? undefined : this.programRadius(blk.has[LD] ? Math.round(blk.val[LD]!) : this.dNum >= 0 ? this.dNum : undefined);
      if (tt && (tt.radius !== undefined || tt.diameter !== undefined)) {
        radius = tt.radius ?? tt.diameter! / 2;
        source = `공구 표 ${name}`;
      } else if (pr) {
        radius = pr.r;
        source = pr.src;
      } else if (g !== undefined || wear !== undefined) {
        radius = (g ?? 0) + (wear ?? 0);
        source = `G10 ${name} 반지름`;
        // 464차: 형상(L12) 없이 마모(L13)만이면 형상 0으로 보고(그림 그대로) 알림
        if (g === undefined) this.wearOnlyRadius(name, key, line);
      } else if (d === 0 && !linux) {
        radius = 0;
        source = 'D0';
      } else if (!latheXZ) {
        slot = this.slotOf(d);
        if ((radius = this.reachRadius(d)) !== undefined) source = `기계에 넣은 ${this.radiusName(d)}`;
      }
    }
    if (!latheXZ) return this.noteComp(this.plane, line, radius, source, dd, undefined, slot);
    // 선반(XZ): 노즈 반지름과 공구 방향(LinuxCNC Lathe User Information "Tool Positions") — 파일 값(G41.1/G42.1 L, 옵션 공구 표,
    // G10 L1 Q)이 먼저이고 없으면 앱 선반 공구 표(machine.latheToolsMm). 방향 0은 정하지 않은 것으로 보고 다음 출처를 본다(G41.1 L만은 그대로)
    const app = key >= 0 ? this.latheTools?.get(key) : undefined;
    const appName = `선반 공구 표 T${key}`;
    if (radius === undefined && app?.radius !== undefined) {
      radius = app.radius;
      source = appName;
    }
    const tip: CompTip = { tool: key };
    const g10q = this.orientGeo.get(key);
    if (dynamic) {
      tip.orientation = this.lDirect;
      tip.source = `${tag} L`;
    } else if (tt?.orientation) {
      tip.orientation = tt.orientation;
      tip.source = `공구 표 ${name}`;
    } else if (g10q) {
      tip.orientation = g10q;
      tip.source = `G10 ${name} Q`;
    } else if (app?.orientation !== undefined) {
      tip.orientation = app.orientation;
      tip.source = appName;
    }
    this.noteComp(this.plane, line, radius, source, dd, tip);
  }

  /** 블록 끝: 프로그램 흐름 M 코드와 변수 대입 */
  protected endBlock(blk: Block, line: number, assignsOnly = false): void {
    // 423차: 끝점까지 그리는 길을 타지 않은 블록(끝점 없음·이른 return)의 lineNotes는 전과 같이 낸다
    if (this.lineNotes.length) this.flushLineNotes(line, true);
    for (const [r, v] of blk.assigns) this.setVar(r, v);
    if (assignsOnly) return;
    for (let k = 0; k < blk.mCount; k++) {
      const m = blk.m[k]!;
      if (m === 2 || m === 30) {
        this.ended = true;
        return;
      }
      // 596차: LinuxCNC의 M60은 팔레트를 바꾸고 멈춘다
      if (m === 0 || m === 1 || (m === 60 && this.linuxcnc)) this.noteBreak(BREAK_STOP, line);
      if (m === 98) return this.m98(blk, line);
      // 530차: M198(외부 기억 장치의 부프로그램 부르기)도 같은 글·함께 연 파일의 O 번호를 M98처럼 부른다(못 찾으면 알림 — 전에는 알림 없이 건너뜀)
      if (m === 198) return this.m98(blk, line, true);
      if (m === 97) return this.m97(blk, line);
      if (m === 99) return this.m99(blk, line);
    }
  }

  /** 선반 T0101 = 공구 01·보정 01. 559차: 주석의 공구 번호도 같은 셈으로(onComments) */
  private toolOf(t: number): number {
    // 631차: Sinumerik의 T는 공구 번호뿐이다(보정은 D). 이름으로 부른 공구는 100000번부터라, 전에는 나눈 몫이 모두 1000이 되어 온 프로그램이 한 공구로 깎였다
    return this.lathe && t >= 100 && this.dialect !== 'siemens' ? Math.floor(t / 100) : t;
  }

  protected onComments(blk: Block, line: number): void {
    const text = blk.comments.join(' ').trim();
    if (!text) return;
    // 프로그램 머리 주석(O 번호 줄의 주석, 시작 전 첫 주석이라 프로그램 이름이 된 것 — 공구처럼 보이지 않으면)은
    // 바로 뒤 공구 교환의 공구 이름으로 쓰지 않는다("O1000 (ARC TEST)" 다음 줄 T1 M6)
    let header = !!blk.has[LO];
    if (!this.started && !this.name && line < 5 && !/^\s*T\s*\d/i.test(text)) {
      this.name = text.slice(0, 80);
      if (!looksLikeTool(text)) header = true;
    }
    // 머리말의 공구 목록: (T1 D=6 ...) (TOOL 2 - ...)
    const m = /^\s*(?:T|TOOL)\s*#?\s*(\d+)\b/i.exec(text);
    // 559차: 선반 글의 (T0101 - OD ROUGHING)은 공구 1 — 전에는 T1 옆에 쓰이지 않은 T101이 하나 더 공구 표에 들었다
    if (m && !blk.has[LT]) this.addToolInfo(this.toolOf(+m[1]!), text);
    this.lastComment = header ? null : { text, line, ...(m ? { tool: this.toolOf(+m[1]!) } : {}) };
  }

  /** 작업 좌표계 번호 → 이름(경고 글) */
  protected wcsLabel(idx: number): string {
    // 557차: LinuxCNC의 일곱째~아홉째는 G59.1~G59.3(전에는 「G54.1 P1 오프셋 값을 몰라 …」 — 글에 없는 이름)
    return this.dialect === 'linuxcnc' && idx > 5 ? `G59.${idx - 5}` : wcsName(idx);
  }

  protected override callLine(): number {
    return this.stack.length > 1 ? this.stack[1]!.ret - 1 : -1;
  }

  protected selectWcs(idx: number, line: number): void {
    // 523차: 고르기 전에 자리를 잡은 좌표는 전원을 켠 그대로의 G54 좌표라 기준은 G54다(LinuxCNC 설명서 「Coordinate Systems」 — 변수 5220의 기본 1, 켜면 첫 좌표계가 기본).
    // 전에는 처음 고른 G55를 기준으로 봐, 두 값을 G10 L2로 적었어도 겹쳐 그렸다. Siemens는 켠 그대로가 G54라는 근거를 읽지 못해 전처럼 처음 고른 것이 기준
    if (this.baseWcs < 0) this.baseWcs = this.placed && this.dialect !== 'siemens' ? this.wcs : idx;
    if (idx !== this.wcs || this.baseWcs === idx) this.noteWcs(idx, line);
    const rotChanged = (this.wcsRot.get(this.wcs) ?? 0) !== (this.wcsRot.get(idx) ?? 0);
    if (idx !== this.wcs) {
      this.wcsTurned();
      this.noteBreak(BREAK_WCS, line);
    }
    this.wcs = idx;
    // 645차: 고르기 전에 자리를 잡은 좌표도 기준 좌표계의 것이다
    if (!this.used.size && this.baseWcs !== idx) this.used.set(this.baseWcs, { wcs: this.baseWcs, name: this.wcsLabel(this.baseWcs), at: [0, 0, 0], own: 0 });
    this.updateOff();
    this.noteSeat();
    if (rotChanged) this.rebuildXf();
  }

  /**
   * 기준이 아닌 좌표계를 고를 때 값을 모르는 쪽을 알린다(updateOff — 고른 쪽을 모르면 기준과 같은 원점, 523차: 기준을 모르면 0).
   * 557차: 축마다 — 일부 축만 모르면 그 축 이름과 함께(556차 Sinumerik $P_UIFR의 글과 같은 꼴). 모르는 값에서 잰 축은 잰 몫만큼 옮긴 것을 알린다. 선반은 Y를 보지 않는다
   */
  private noteWcs(idx: number, line: number): void {
    const base = this.baseWcs;
    if (idx === base) return;
    const axes = this.lathe ? [0, 2] : [0, 1, 2];
    const miss: number[] = [];
    const step: number[] = [];
    const from: number[] = [];
    for (const a of axes) {
      if ((this.wcsRel.get(idx) ?? 0) & (1 << a)) continue;
      const none = Number.isNaN(this.wcsOff.get(idx)?.[a] ?? NaN);
      if (none && this.seatGap(idx, a) !== null) continue;
      if (!this.wcsSure(idx, a)) (none ? miss : step).push(a);
      else if (!this.baseSure(a)) from.push(a);
    }
    const names = (m: number[], all = m.length === axes.length): string => (all ? '' : ` ${m.map((a) => 'XYZ'[a]).join('·')}`);
    const here = this.wcsLabel(idx);
    const there = this.wcsLabel(base);
    const n = names(from, !axes.some((a) => this.baseSure(a)));
    if (miss.length) this.w.add(`${here}${names(miss)} 오프셋 값을 몰라 ${there}와(과) 같은 원점으로 그림`, line);
    if (step.length) this.w.add(`${here}${names(step)} 오프셋 값을 몰라 ${there} 원점에서 적은 증분만큼 옮겨 그림`, line);
    if (from.length) this.w.add(`${there}${n} 오프셋 값을 몰라 0으로 보고 ${here}${n} 값만큼 옮겨 그림`, line);
  }

  /** 557차: G53 블록을 적은 그대로 그릴 수 있는가 — 적은 X·Y·Z의 기계 위치를 모두 안다. X·Y·Z 없이 선반 U·W만 적은 블록은 전과 같다(원점을 하나도 모르면 그리지 않음) */
  private g53Sure(blk: Block): boolean {
    const sure = (a: number): boolean => this.machineBase(a) !== undefined;
    const given = [0, 1, 2].filter((a) => blk.has[AXIS_LETTER[a]!]);
    return given.length ? given.every(sure) : [0, 1, 2].some(sure);
  }

  /** 557차: 적은 축 가운데 기계 위치를 모르는 축이 든 G53 — 모르는 축은 전처럼 안전 높이 추정(공구 축)·제자리(X·Y), 아는 축은 그 자리로(한 이동) */
  private g53Unsure(blk: Block, line: number): void {
    const kind = this.motion === 0 ? MOVE_RAPID : MOVE_FEED;
    const gone = (a: number): boolean => this.machineBase(a) === undefined;
    const has = (a: number): boolean => !!blk.has[AXIS_LETTER[a]!];
    const to = Array.from(this.targets(blk, true), (v, a) => (has(a) && !gone(a) ? v : this.pos[a]!));
    const bits = (f: (a: number) => boolean): number => (f(0) ? 1 : 0) | (f(1) ? 2 : 0) | (f(2) ? 4 : 0);
    const who = gone(0) === gone(1) ? 'X·Y' : gone(0) ? 'X' : 'Y';
    this.machineEstimate(bits((a) => has(a) && gone(a)), line, 'G53', kind, who, to);
    // 공구 축을 옮기지 않은 블록(또는 첫 이동 전)이면 아는 축의 이동이 남아 있다
    const own = bits((a) => has(a) && !gone(a));
    if (own) {
      const t = to.map((v, a) => (own & (1 << a) ? v : this.pos[a]!));
      if (t.some((v, a) => v !== this.pos[a]) || (this.known & own) !== own) this.emit(kind, t[0]!, t[1]!, t[2]!, line, FLAG_MACHINE);
      this.give(own);
    }
  }

  protected g10(blk: Block, line: number): void {
    const l = blk.has[LL] ? Math.round(blk.val[LL]!) : -1;
    if (l !== 2 && l !== 20) {
      const haasLathe = this.lathe && this.dialect === 'haas';
      // 566차: L이 없는 G10(Fanuc 선반의 공구 보정 `G10 P X Z R Q`)은 전에 「G10 L-1은(는) 무시함」이라는 없는 낱말로 알렸다. P의 형상·마모 나눔은 글을 찾지 못해 읽지 않는다
      if (l < 0) this.w.add('L이 없는 G10(공구 보정 값)은 읽지 않음', line);
      else if (l !== 1 && l !== 10 && l !== 11 && l !== 12 && l !== 13) this.w.add(`G10 L${l}은(는) 무시함`, line);
      else if (blk.has[LR]) {
        // 공구 반지름: Fanuc 계열 L12(형상)·L13(마모), LinuxCNC·Mach3 L1·L10·L11
        const p = blk.has[LP] ? Math.round(blk.val[LP]!) : -1;
        // 569차: 소수점 없는 큰 반지름(L12·L13 `R5000`)은 최소 입력 단위. 길이(L10·L11)는 100이 넘는 공구가 흔해 적힌 그대로 둔다
        const v = this.fanucRounding && (l === 12 || l === 13) ? Math.sign(blk.val[LR]!) * this.stepVal(blk, LR) : blk.val[LR]! * this.scale;
        const nist = this.dialect === 'linuxcnc' || this.dialect === 'mach3';
        // 566차: Haas 선반은 L10(형상)·L11(마모)의 R이 노즈 반지름이다(검색 요지 — 전에는 말없이 버려 「반지름 모름」이었다)
        const map = nist ? (l === 13 ? null : this.radiusGeo) : l === 12 || (haasLathe && l === 10) ? this.radiusGeo : l === 13 || (haasLathe && l === 11) ? this.radiusWear : null;
        if (map && p >= 0) map.set(p, this.absolute ? v : (map.get(p) ?? 0) + v);
        // 567차: 밀링 Fanuc 계열 L10(형상)·L11(마모)의 R = 공구 길이(H)
        const len = nist || this.lathe ? null : l === 10 ? this.lenGeo : l === 11 ? this.lenWear : null;
        if (len && p >= 0) len.set(p, this.absolute ? v : (len.get(p) ?? 0) + v);
      }
      // LinuxCNC G10 L1 P Z = 공구 표의 길이
      if (l === 1 && blk.has[LZ] && blk.has[LP] && this.dialect === 'linuxcnc' && !this.lathe) this.lenGeo.set(Math.round(blk.val[LP]!), blk.val[LZ]! * this.scale);
      // LinuxCNC 선반 공구 방향 Q(설명서 "G10 L1 Set Tool Table" — 0~9, 예 G10 L1 P2 R0.015 Q3). 선반 반경 보정이 쓴다
      // 566차: Haas 선반 G10 L10·L11의 Q(공구 끝 방향)도 — 번호가 달라 LinuxCNC 번호로 바꿔 둔다(fanucTip)
      if (blk.has[LQ] && ((this.dialect === 'linuxcnc' && l >= 1 && l <= 11) || (haasLathe && (l === 10 || l === 11)))) {
        const p = blk.has[LP] ? Math.round(blk.val[LP]!) : -1;
        const q = blk.val[LQ]!;
        if (p >= 0 && Number.isInteger(q) && q >= 0 && q <= 9) this.orientGeo.set(p, haasLathe ? fanucTip(q) : q);
        else this.w.add('G10 공구 방향 Q는 0~9의 정수 — 무시함', line);
      }
      return;
    }
    const p = blk.has[LP] ? Math.round(blk.val[LP]!) : 0;
    const far = l === 20 && this.farL20();
    const idx = p === 0 ? (l === 2 && blk.has[LP] && (this.dialect === 'fanuc' || this.dialect === 'haas') ? -1 : this.wcs) : far ? 5 + p : p - 1;
    if (blk.has[LR]) {
      // LinuxCNC: 좌표계 회전(XY, 도)
      this.putRot(idx, blk.val[LR]!);
    }
    const cur = this.wcsCopy(idx);
    let set = 0;
    let soft = 0;
    let rel = 0;
    const isBase = idx === this.baseIdx();
    // 570차: LinuxCNC의 G10 L2는 G91에서도 절대 값이다(「Being in incremental distance mode (G91) has no effect on G10 L2」) — 전에는 앞 값에 더했다
    // 571차: GRBL(「Sets the offset for a saved origin using absolute machine coordinates」)·Mach3도 같다
    const flat = this.absolute || this.dialect === 'linuxcnc' || this.dialect === 'grbl' || this.dialect === 'mach3';
    if (this.rotAxis)
      for (let k = 0; k < 3; k++) {
        if (!blk.has[k]) continue;
        const was = this.wcsAng.get(idx)?.[k] || 0;
        this.putAng(idx, k, l === 2 || far ? blk.val[k]! + (flat ? 0 : was) : this.ang[k]! + this.angBase(k) - this.rot92[k]! - this.rot52[k]! - blk.val[k]!, line);
      }
    for (let a = 0; a < 3; a++) {
      const L = AXIS_LETTER[a]!;
      if (!blk.has[L]) continue;
      const v = blk.val[L]! * this.axScale[a]!;
      const bit = 1 << a;
      set |= bit;
      // 식이 모르는 원점 변수를 읽은 낱말(`Z[#5223-5.]` — 빈 값이라 -5)은 증분처럼 모르는 값에서 잰 것이다. 그런 축의 값은 기준 값을 알면 기준에서 잰 몫이라(updateOff)
      // 아는 값에 더해 셈한 것(L20·앞 값을 아는 G91)에서는 기준 값을 뺀다
      const unsure = !!(blk.unsure & (1 << L));
      const cut = unsure && !isBase && this.baseSure(a) ? this.baseOff(a)! : 0;
      if (unsure) soft |= bit;
      if (l === 2 || far) {
        // 557차: 증분(G91)은 앞 값을 모르면 바뀐 값도 모른다(0에서 잰 것으로 지어내지 않음 — 좌표계끼리의 차이에만 쓴다)
        if (flat) cur[a] = v;
        else if (isBase ? this.baseSure(a) : this.wcsSure(idx, a)) cur[a] = (isBase ? this.baseOff(a)! : cur[a]!) + v - cut;
        else {
          soft |= bit;
          cur[a] = ((isBase ? this.baseOff(a) : cur[a]) || 0) + v;
        }
      } else {
        // L20: 지금 위치가 v가 되게
        const machinePos = this.pos[a]! + (this.baseOff(a) ?? 0) - this.g92[a]! - this.g52[a]! - (this.reach ? this.reachLen[a]! + (this.wcsOff.get(-1)?.[a] || 0) : 0);
        cur[a] = machinePos - v - cut;
        if (!this.baseSure(a)) soft |= bit;
        if (!unsure) rel |= bit;
      }
    }
    // LinuxCNC의 R만 적은 `G10 L2 P1 R30`은 원점을 적은 것이 아니다
    if (set) this.putWcs(idx, cur, line, set, soft, rel);
  }

  /** 557차: 좌표계 idx의 지금 값(고칠 사본) — 적지 않은 축은 NaN */
  protected wcsCopy(idx: number): [number, number, number] {
    const v = this.wcsOff.get(idx);
    return v ? [v[0], v[1], v[2]] : [NaN, NaN, NaN];
  }

  /**
   * 557차: 이 글의 `G10 L20 Pn`이 확장 작업 좌표계 G54.1 Pn(Haas G154 Pn)의 값인지. Fanuc 계열은 L20이 확장 원점에 쓰는 것이고(cnccookbook 「G10 L20 P.. X.. Y.. Z..」 —
   * 「P can be used to select G54.1P1 through G54.1 P48」, 읽음), LinuxCNC·GRBL·Mach3은 지금 위치가 값이 되게 하는 것이다. 표지 없는 글은 LinuxCNC 글일 수 있어
   * Haas이거나 글이 G54.1·G154를 고를 때만(LinuxCNC에는 없는 G) — 전에는 늘 LinuxCNC 뜻이라 G54.1 P1에 적은 값이 G54를 지금 자리에서 잰 값으로 바꿨다
   */
  private farL20(): boolean {
    if (this.dialect !== 'fanuc' && this.dialect !== 'iso') return this.dialect === 'haas';
    if (this.farWcs === undefined) {
      this.farWcs = false;
      for (let i = 0; i < this.src.lineCount && !this.farWcs; i++) {
        const t = sourceLine(this.src, i);
        if (/G *(?:0?54\.1|154)(?!\d)/i.test(t)) this.farWcs = /G(?:0?54\.1|154)(?!\d)/.test(splitComments(t, null));
      }
    }
    return this.farWcs;
  }
  private farWcs: boolean | undefined;

  /**
   * 작업 좌표계 idx의 값을 cur로(G10 L2·L20, 533차: Okuma VZOFX·VZOFY·VZOFZ, 557차: #5221~).
   * 557차: set = 이번에 적은 축, soft = 그 가운데 모르는 값에서 잰 축, rel = L20(지금 위치 기준)으로 잰 축(비트)
   */
  protected putWcs(idx: number, cur: [number, number, number], line: number, set: number, soft = 0, rel = 0): void {
    const old = this.wcsOff.get(idx);
    // 410차: 그림 좌표는 기준 좌표계(처음 고른 것 — 아직 없으면 지금 것)의 좌표라(updateOff — 지금 값 − 기준 값), 첫 이동 뒤 기준 값을
    // 바꾸면 바뀐 몫이 그림에 들지 않아 뒤 길이 옛 원점에 그려진다. 옮길지는 사용자 결정 거리라 그림은 그대로 두고 알리기만 한다
    // (첫 이동 전 값 정하기·기준이 아닌 좌표계·같은 값은 옛 동작이 맞아 알리지 않음)
    // 557차: 밖(공통) 원점은 모든 좌표계를 함께 옮기므로 기준과 같다(모르는 앞 값은 전처럼 0으로 견줌)
    if (this.mb.count > 0 && (idx < 0 || idx === this.baseIdx()) && cur.some((v, a) => (v || 0) !== (old?.[a] || 0)))
      this.w.add(`${idx < 0 ? 'EXT' : this.wcsLabel(idx)} 오프셋 값이 첫 이동 뒤에 바뀜 — 바뀐 몫만큼 옮기지 않고 그림`, line);
    this.wcsOff.set(idx, cur);
    this.wcsSoft.set(idx, ((this.wcsSoft.get(idx) ?? 0) & ~set) | soft);
    this.wcsRel.set(idx, ((this.wcsRel.get(idx) ?? 0) & ~set) | rel);
    if (idx === this.wcs && this.baseWcs >= 0) this.noteWcs(idx, line);
    this.updateOff();
  }

  /**
   * 533차: Okuma 작업 원점 시스템 변수(okumaNames가 바꾼 `#<_VZOFZ>`·`#<_VZOFZ[2]>`) → [축, 좌표계 번호], 아니면 null. 번호가 없으면 지금 좌표계,
   * `[n]`이면 n번(G15 Hn과 같은 번호). 값은 그 좌표계 원점의 기계 좌표라 G10 L2 P… 그 축과 같다 — 근거: hartwiginc 「Do you have variables in your manufacturing
   * operation?」(읽음) — VZOFZ는 「the Z zero offset from the zero set mode」, 「When the machine reads the line containing VZOFZ, the Z zero offset would be set or updated」,
   * 예 `VZOFZ=652.9658`, Fanuc에서는 「#2601 … [#_WKSFTZ]」. `VZOFZ[n]` 꼴(n번 작업 원점)은 검색 요지. 전에는 「읽을 수 없는 블록」이라 다른 좌표계 값을 적고 고르면 경로가 옮겨지지 않았다
   */
  private okumaZeroRef(ref: string): [number, number] | null {
    if (!ref.startsWith('_vzof')) return null;
    const m = this.okuma ? /^_vzof([xyz])(?:\[(\d+)\])?$/.exec(ref) : null;
    return m ? ['xyz'.indexOf(m[1]!), m[2] ? +m[2] - 1 : this.wcs] : null;
  }

  /**
   * 557차: 작업 원점을 읽고 쓰는 변수 → [축, 좌표계 번호], 아니면 null. #5221~#5223 = G54의 X·Y·Z이고 좌표계마다 20씩(G55 #5241~ … G59 #5321~, LinuxCNC G59.1~G59.3 #5341~) —
   * LinuxCNC 설명서 「Numbered Parameters」(읽음), Fanuc 계열도 같은 번호(「G10 L2 P1 X13.2726」 = 「#5221 = 13.2726」 — 검색 요지). Fanuc·Haas의 밖(공통) 원점은 #5201~,
   * G54.1 P1~P48은 #7001~#7948(20씩 — 검색 요지의 범위). Fanuc 계열 선반은 둘째 축이 Z다(#5222 — 검색 요지, 셋째 축은 기계마다 달라 보지 않음).
   * 전에는 보통 변수로만 두어 `#5221=-300.`·`#5241=-180.`으로 두 자리를 적은 글을 「G55 오프셋 값을 몰라 G54와(과) 같은 원점으로 그림」으로 겹쳐 그렸다
   */
  private zeroRef(ref: GVarRef): [number, number] | null {
    if (typeof ref === 'string') return this.okumaZeroRef(ref);
    if (ref < 5201 || ref > 7960 || this.dialect === 'siemens') return null;
    const nist = this.dialect === 'linuxcnc' || this.dialect === 'mach3' || this.dialect === 'grbl';
    const far = ref >= 7001;
    const k = ref - (far ? 7001 : 5221);
    const a = [0, 1, 2][k < 0 ? k + 20 : k % 20];
    const idx = Math.floor(k / 20) + (far ? 6 : 0);
    if (a === undefined || (nist && (far || k < 0)) || (!far && idx > (this.dialect === 'linuxcnc' ? 8 : 5))) return null;
    return !this.fanucLathe || a === 0 ? [a, idx] : a === 1 ? [2, idx] : null;
  }

  /** 이 블록의 이송 직선을 앞 요소에 접하는 원호로(Siemens CT — 방언이 블록마다 켠다) */
  protected tangentArc = false;
  /** 앞 G5의 끝 쪽 조정점 오프셋 P·Q(프로그램 좌표) — 다음 G5가 I·J 없이 이어 쓴다 */
  protected splinePQ: [number, number] | null = null;

  /**
   * LinuxCNC 스플라인(G17 평면 X·Y만): G5 = 3차 베지어(I·J = 시작점에서 첫 조정점까지, P·Q = 끝점에서 둘째 조정점까지 — 증분,
   * 이어지는 G5가 I·J를 빼면 앞 G5의 -P·-Q로 접선을 잇는다), G5.1 = 2차(I·J = 시작점에서 조정점까지).
   * 휘는 정도에 맞춰 이송 직선 조각으로 나눈다(조각과 곡선의 차이 0.005 mm 안팎). 규칙에 어긋나면 끝점까지 직선으로 그리고 알린다
   */
  protected spline(blk: Block, line: number, x: number, y: number, z: number): void {
    const name = this.motion === 50 ? 'G5' : 'G5.1';
    const straight = (why: string): void => {
      // 474차: 「끝점까지 직선으로 그림」은 그 직선이 한도 안일 때만(lineFits — 아래 emit과 같은 문턱) — 넘쳐 그리지 않으면 BAD_COORD 하나만
      if (this.lineFits(x, y, z)) this.w.add(`${name}: ${why} — 끝점까지 직선으로 그림`, line);
      this.splinePQ = null;
      this.emit(MOVE_FEED, x, y, z, line);
    };
    if (this.plane !== 0) return straight('스플라인은 G17(XY) 평면에서만 읽음');
    if (blk.has[LZ]) return straight('스플라인 블록에 Z가 있음');
    const s = Array.from(this.progPos());
    const e = this.xf ? Array.from(this.ppT) : [x - this.off[0]!, y - this.off[1]!, z - this.off[2]!];
    const kx = this.axScale[0]!;
    const ky = this.axScale[1]!;
    const hasI = blk.has[LI];
    const hasJ = blk.has[LJ];
    const ctrl: number[][] = [];
    if (this.motion === 51) {
      const i = hasI ? blk.val[LI]! * kx : 0;
      const j = hasJ ? blk.val[LJ]! * ky : 0;
      if (i === 0 && j === 0) return straight('조정점 I·J가 없음');
      ctrl.push([s[0]! + i, s[1]! + j]);
      this.splinePQ = null;
    } else {
      if (!blk.has[LP] || !blk.has[LQ]) return straight('끝 쪽 조정점 P·Q가 없음');
      if (hasI !== hasJ) return straight('I·J 가운데 하나만 있음');
      let i: number;
      let j: number;
      if (hasI) {
        i = blk.val[LI]! * kx;
        j = blk.val[LJ]! * ky;
      } else if (this.splinePQ) {
        i = -this.splinePQ[0];
        j = -this.splinePQ[1];
      } else return straight('이어 쓸 앞 G5가 없는데 I·J가 없음');
      const pq: [number, number] = [blk.val[LP]! * kx, blk.val[LQ]! * ky];
      ctrl.push([s[0]! + i, s[1]! + j], [e[0]! + pq[0], e[1]! + pq[1]]);
      this.splinePQ = pq;
    }
    // 조각 수: 2차 미분 크기 M으로 줄 차이 ≤ M/(8n²)
    const pts = [[s[0]!, s[1]!], ...ctrl, [e[0]!, e[1]!]];
    const deg = pts.length - 1;
    let m = 0;
    for (let k = 0; k + 2 < pts.length; k++) m = Math.max(m, Math.hypot(pts[k]![0]! - 2 * pts[k + 1]![0]! + pts[k + 2]![0]!, pts[k]![1]! - 2 * pts[k + 1]![1]! + pts[k + 2]![1]!));
    const tol = this.displayInch ? 0.0002 : 0.005;
    const n = Math.max(2, Math.min(2000, Math.ceil(Math.sqrt((deg * (deg - 1) * m) / (8 * tol)))));
    const q = [0, 0, s[2]!];
    const out = [0, 0, 0];
    // 측정용 곡선 정의(베지어 = 매듭 0·1이 차수 + 1개씩인 B-스플라인, 조정점은 표시 좌표): 조각 끝 매개변수 k/n과 함께 남긴다
    const rec = this.splineBegin(0);
    for (let k = 1; k < n; k++) {
      const t = k / n;
      const u = 1 - t;
      if (deg === 2) {
        q[0] = u * u * pts[0]![0]! + 2 * u * t * pts[1]![0]! + t * t * pts[2]![0]!;
        q[1] = u * u * pts[0]![1]! + 2 * u * t * pts[1]![1]! + t * t * pts[2]![1]!;
      } else {
        q[0] = u * u * u * pts[0]![0]! + 3 * u * u * t * pts[1]![0]! + 3 * u * t * t * pts[2]![0]! + t * t * t * pts[3]![0]!;
        q[1] = u * u * u * pts[0]![1]! + 3 * u * u * t * pts[1]![1]! + 3 * u * t * t * pts[2]![1]! + t * t * t * pts[3]![1]!;
      }
      this.toDisplay(q, out);
      this.emit(MOVE_FEED, out[0]!, out[1]!, out[2]!, line);
      this.splineStep(rec, t);
    }
    this.emit(MOVE_FEED, x, y, z, line);
    this.splineStep(rec, 1);
    if (rec) {
      const ctrl: number[] = [];
      for (const c of pts) {
        q[0] = c[0]!;
        q[1] = c[1]!;
        this.toDisplay(q, out);
        ctrl.push(out[0]!, out[1]!, out[2]!);
      }
      const knots = [...Array<number>(deg + 1).fill(0), ...Array<number>(deg + 1).fill(1)];
      this.splineEnd(rec, deg, knots, ctrl, Array<number>(deg + 1).fill(1));
    }
  }

  /**
   * LinuxCNC G5.2 NURBS로 모은 조정점(프로그램 좌표 x·y)·가중치 w·그 블록 줄, 계수(order) L. 첫 조정점은 G5.2 앞의 지금 자리이고,
   * G5.3에서 곡선으로 그린다. bad = 규칙에 어긋난 까닭(있으면 조정점을 직선으로 잇는다)
   */
  protected nurbs: { x: number[]; y: number[]; w: number[]; lines: number[]; order: number; bad: string | null; zWarned: boolean } | null = null;

  /**
   * G5.2 블록(조정점 X·Y + 가중치 P, 계수 L)과 G5.3(끝) — LinuxCNC 설명서 "G5.2 G5.3 NURBS Block"대로:
   * G17 평면만, X·Y는 둘 다, P(기본 1)는 0보다 커야, L(기본 3)은 조정점 수 이하. 첫 G5.2 블록의 P는 첫 조정점(지금 자리)의 가중치도 된다.
   * LinuxCNC는 G5.3까지 지금 자리를 바꾸지 않으므로 G91 조정점은 모두 곡선 시작점(G5.2 앞 자리)에서 잰다. Z는 쓰지 않는다(높이 그대로)
   */
  protected nurbsBlock(blk: Block, line: number, end: boolean, machine: boolean): void {
    const hx = !!blk.has[LX];
    const hy = !!blk.has[LY];
    if (end) {
      if (!this.nurbs) {
        this.w.add('G5.3 앞에 G5.2가 없음', line);
        return;
      }
      if (hx || hy || blk.has[LZ]) this.w.add('G5.3 블록의 좌표는 쓰지 않음', line);
      return this.nurbsFinish(line);
    }
    const p = blk.has[LP] ? blk.val[LP]! : 1;
    let n = this.nurbs;
    if (!n) {
      const q = this.progPos();
      n = this.nurbs = { x: [q[0]!], y: [q[1]!], w: [p], lines: [line], order: 3, bad: null, zWarned: false };
      if (this.plane !== 0) n.bad = 'NURBS는 G17(XY) 평면에서만 읽음';
    }
    if (blk.has[LL]) {
      const l = blk.val[LL]!;
      if (Number.isInteger(l) && l >= 2) n.order = l;
      else n.bad ??= `계수 L${fmtWord(l)}이(가) 2 이상의 정수가 아님`;
    }
    if (!(p > 0)) n.bad ??= `가중치 P${fmtWord(p)}이(가) 0보다 크지 않음`;
    if (blk.has[LZ] && !n.zWarned) {
      n.zWarned = true;
      this.w.add('G5.2 조정점의 Z는 쓰지 않음(높이는 그대로)', line);
    }
    if (!hx && !hy) return;
    if (hx !== hy) n.bad ??= 'X·Y 가운데 하나만 있는 조정점';
    if (machine) n.bad ??= 'G53과 함께 쓸 수 없음';
    // G91: LinuxCNC는 G5.3까지 지금 자리를 바꾸지 않아 증분은 첫 조정점(곡선 시작점)에서 잰다
    const k = n.x.length - 1;
    const coord = (has: boolean, letter: number, bit: number, scale: number, start: number, prev: number): number => {
      if (!has) return prev;
      const v = blk.val[letter]! * scale;
      const inc = blk.axInc & bit ? true : blk.axAbs & bit ? false : !this.absolute;
      return inc ? start + v : v;
    };
    n.x.push(coord(hx, LX, 1, this.axScale[0]!, n.x[0]!, n.x[k]!));
    n.y.push(coord(hy, LY, 2, this.axScale[1]!, n.y[0]!, n.y[k]!));
    n.w.push(p);
    n.lines.push(line);
  }

  /** G5.3: 모은 조정점을 NURBS 곡선으로(열린 균일 매듭 — LinuxCNC와 같음) 이송 직선 조각으로 나눠 그린다 */
  protected nurbsFinish(line: number): void {
    const n = this.nurbs!;
    const cnt = n.x.length;
    if (!n.bad && cnt < 2) n.bad = '조정점이 없음';
    if (!n.bad && cnt < n.order) n.bad = `조정점 ${cnt}개가 계수 L${n.order}보다 적음`;
    if (n.bad) return this.nurbsFallback(n.bad, line);
    this.nurbs = null;
    const z = this.progPos()[2]!;
    const tol = this.displayInch ? 0.0002 : 0.005;
    const q = [0, 0, z];
    const out = [0, 0, 0];
    // 측정용 곡선 정의(조정점은 표시 좌표, 매듭은 LinuxCNC 열린 균일): 조각 끝 매개변수와 함께 남긴다
    const rec = this.splineBegin(0);
    // 조각 수는 조정점 하나에 4,096개까지라 G5.3 한 블록이 이동 한도를 넘게 만들 수 있다
    const more = this.blockLoop();
    nurbsSegments(n.x, n.y, n.w, n.order, tol, (x, y, k, u) => {
      q[0] = x;
      q[1] = y;
      this.toDisplay(q, out);
      this.emit(MOVE_FEED, out[0]!, out[1]!, out[2]!, n.lines[k]!);
      this.splineStep(rec, u);
      return more();
    });
    if (rec) {
      const ctrl: number[] = [];
      for (let i = 0; i < cnt; i++) {
        q[0] = n.x[i]!;
        q[1] = n.y[i]!;
        this.toDisplay(q, out);
        ctrl.push(out[0]!, out[1]!, out[2]!);
      }
      this.splineEnd(rec, n.order - 1, nurbsKnots(cnt - 1, n.order), ctrl, n.w);
    }
    this.known |= 3;
  }

  /** 규칙에 어긋난(또는 G5.3 없이 끝난) NURBS: 경고하고 조정점을 차례로 이송 직선으로 잇는다(예전처럼) */
  protected nurbsFallback(why: string, line: number): void {
    const n = this.nurbs;
    if (!n) return;
    this.nurbs = null;
    this.w.add(`G5.2 NURBS: ${why} — 조정점을 직선으로 이음`, line);
    const q = [0, 0, this.progPos()[2]!];
    const out = [0, 0, 0];
    for (let k = 1; k < n.x.length; k++) {
      q[0] = n.x[k]!;
      q[1] = n.y[k]!;
      this.toDisplay(q, out);
      this.emit(MOVE_FEED, out[0]!, out[1]!, out[2]!, n.lines[k]!);
    }
    if (n.x.length > 1) this.known |= 3;
  }

  protected cancelCycle(): void {
    this.cycle = 0;
    this.cycleFresh = true;
    this.cz = undefined;
    this.cr = undefined;
    this.cq = 0;
    this.cqDiv = 1;
    this.cqDivs = [1, 1, 1];
    this.cp = 0;
    this.cpCode = 0;
    this.cqI = 0;
    this.cqJ = 0;
    this.cqK = 0;
    this.cShift = [0, 0];
    this.cShiftD = [0, 0];
    this.cShiftQ = false;
  }

  // ── 원호 ──
  protected arc(blk: Block, line: number, x: number, y: number, z: number, noEnd = false): void {
    if (this.xf) return this.arcXf(blk, line, noEnd);
    const g = this.arcGeom(blk, line, this.pos, [x, y, z], this.off);
    if (!g) {
      this.emit(MOVE_FEED, x, y, z, line);
      return;
    }
    // 418차·421차: 「반원으로 그림」·「나선형으로 이어 그림」은 그릴 호에만 — 넘치거나 한도 밖이라 그리지 않을 호에는 BAD_COORD 하나만
    if ((g.half || g.spiral) && this.arcFits(this.plane, g.c, g.sweep, x, y, z)) this.arcNotes(g, line);
    this.emitArc(this.plane, g.c, g.sweep, x, y, z, line);
  }

  /** 좌표 변환이 켜진 원호: 프로그램 좌표에서 중심을 구하고 옮긴다(거울이면 방향을 바꾼다) */
  protected arcXf(blk: Block, line: number, noEnd: boolean): void {
    const sP = Array.from(this.progPos());
    const eP = noEnd ? sP.slice() : Array.from(this.ppT);
    const e = [0, 0, 0];
    this.toDisplay(eP, e);
    const g = this.arcGeom(blk, line, sP, eP, ZERO3, e);
    if (!g) {
      this.emit(MOVE_FEED, e[0]!, e[1]!, e[2]!, line);
      return;
    }
    this.arcProg(this.plane, sP, eP, g.c, g.sweep, line, 0, g);
  }

  /**
   * 좌표 변환이 켜진 동안 프로그램 좌표의 호(시작 sP·끝 eP·중심 cP·중심각 sweep)를 옮겨 그린다(거울이면 방향을 바꾼다). g를 주면 그 호의 기하 알림도.
   * 534차: arcXf에서 떼어 G12·G13 원형 포켓도 쓴다
   */
  protected arcProg(plane: number, sP: number[], eP: number[], cP: readonly number[], sweep: number, line: number, flags = 0, g?: { half: boolean; spiral: boolean }): void {
    const e = [0, 0, 0];
    this.toDisplay(eP, e);
    const info = this.xfPlane(plane);
    const c = [0, 0, 0];
    this.toDisplay(cP, c);
    // 418차·421차: 옮긴 중심·끝점으로 셈 — 돌리거나 키운 뒤 한도를 넘어 그리지 않을 호에는 「반원으로 그림」·「나선형으로 이어 그림」을 내지 않는다
    if (g && (g.half || g.spiral) && this.arcFits(plane, c, sweep * info.sign, e[0]!, e[1]!, e[2]!)) this.arcNotes(g, line);
    if (!info.keeps) {
      // 회전 평면과 원호 평면이 다르면 원호가 기울어진다 — 잘게 나눈 직선으로
      const rest = this.cornerBefore(e, c, plane, sweep, flags);
      if (rest !== sweep) sP = Array.from(this.progPos());
      sweep = rest;
      const pts: number[] = [];
      const n = arcPoints(sP, eP, cP, plane, sweep, Math.PI / 36, pts);
      const q: number[] = [];
      const d = [0, 0, 0];
      for (let k = 0; k < n; k++) {
        this.toDisplay([pts[k * 3]!, pts[k * 3 + 1]!, pts[k * 3 + 2]!], d);
        q.push(d[0]!, d[1]!, d[2]!);
      }
      // 420차: 조각이 하나라도 그려질 때만 알림(emit과 같은 문턱) — 모두 넘쳐 그리지 않으면 BAD_COORD 하나만
      let fits = false;
      for (let k = 0; k < n && !fits; k++) fits = this.lineFits(q[k * 3]!, q[k * 3 + 1]!, q[k * 3 + 2]!);
      if (fits) this.w.add('좌표 회전 평면과 다른 평면의 원호는 직선 조각으로 그림', line);
      const done = this.bentArc(c, this.xf, plane, sweep, info.uniform);
      for (let k = 0; k < n; k++) this.emit(MOVE_FEED, q[k * 3]!, q[k * 3 + 1]!, q[k * 3 + 2]!, line, flags);
      done();
      return;
    }
    // 420차: 그릴 호(arcFits)에만 — 넘쳐 그리지 않을 호에는 BAD_COORD 하나만
    if (!info.uniform && this.arcFits(plane, c, sweep * info.sign, e[0]!, e[1]!, e[2]!)) this.w.add('축마다 다른 배율의 원호는 타원 대신 반지름이 바뀌는 호로 그림', line);
    this.emitArc(plane, c, sweep * info.sign, e[0]!, e[1]!, e[2]!, line, flags);
  }

  /** 418·421차: 그릴 호(부르는 쪽이 arcFits로 본 것)의 기하 알림 — 차례는 전과 같이 나선 → 반원 */
  private arcNotes(g: { half: boolean; spiral: boolean }, line: number): void {
    if (g.spiral) this.w.add('원호 시작·끝 반지름이 다름(나선형으로 이어 그림)', line);
    if (g.half) this.w.add('호 반지름 R이 두 점 거리의 절반보다 작음 — 반원으로 그림', line);
  }

  /**
   * 원호 중심(c, 직선 축은 시작점)과 부호 있는 중심각. 만들 수 없으면 경고를 남기고 null(직선으로 그린다).
   * half: R이 두 점 거리의 절반보다 작아 반원으로 키움 — 그 알림은 부르는 쪽이 그릴 호(arcFits)일 때만 낸다(418차)
   * spiral: 시작·끝 반지름이 달라 나선형으로 이어 그림 — 그 알림도 같은 자리에서 그릴 호일 때만(421차)
   */
  protected arcGeom(
    blk: Block,
    line: number,
    s: ArrayLike<number>,
    e: ArrayLike<number>,
    absOff: ArrayLike<number>,
    lineEnd: ArrayLike<number> = e,
  ): { c: number[]; sweep: number; half: boolean; spiral: boolean } | null {
    // 420차: 원호를 못 만들어 부르는 쪽이 lineEnd(화면 끝점)까지 직선으로 그릴 때, 그 직선이 한도 안일 때만 「직선으로 그림」 알림
    // — 넘쳐 그리지 않는 이동에는 emit의 BAD_COORD 하나만 남게
    const fall = (text: string): null => {
      if (this.lineFits(lineEnd[0]!, lineEnd[1]!, lineEnd[2]!)) this.w.add(text, line);
      return null;
    };
    const ccw = this.motion === 30;
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    let c0: number;
    let c1: number;
    let half = false;
    if (blk.has[LR]) {
      const R = blk.val[LR]! * this.scale;
      const dx = e[a0]! - s[a0]!;
      const dy = e[a1]! - s[a1]!;
      const d = Math.hypot(dx, dy);
      if (d < 1e-9) {
        return fall('R 방식으로는 완전한 원을 만들 수 없음 — 직선으로 그림');
      }
      let r = Math.abs(R);
      if (d / 2 > r) {
        half = d / 2 - r > this.tol;
        r = d / 2;
      }
      const h = Math.sqrt(Math.max(0, r * r - (d * d) / 4));
      const side = (ccw ? 1 : -1) * (R < 0 ? -1 : 1);
      c0 = s[a0]! + dx / 2 - (side * h * dy) / d;
      c1 = s[a1]! + dy / 2 + (side * h * dx) / d;
    } else {
      const hasOff = blk.has[OFFSET_LETTER[a0]!] || blk.has[OFFSET_LETTER[a1]!];
      if (!hasOff) {
        return fall('원호에 I·J·K·R이 없음 — 직선으로 그림');
      }
      const o0 = blk.has[OFFSET_LETTER[a0]!] ? blk.val[OFFSET_LETTER[a0]!]! * this.scale : 0;
      const o1 = blk.has[OFFSET_LETTER[a1]!] ? blk.val[OFFSET_LETTER[a1]!]! * this.scale : 0;
      // 절대 중심: G90.1(arcAbs) 또는 Siemens I=AC(…)(축별)
      const abs0 = this.arcAbs || (blk.cAbs & (1 << a0)) !== 0;
      const abs1 = this.arcAbs || (blk.cAbs & (1 << a1)) !== 0;
      c0 = abs0 ? (blk.has[OFFSET_LETTER[a0]!] ? o0 + absOff[a0]! : s[a0]!) : s[a0]! + o0;
      c1 = abs1 ? (blk.has[OFFSET_LETTER[a1]!] ? o1 + absOff[a1]! : s[a1]!) : s[a1]! + o1;
    }
    const u0 = s[a0]! - c0;
    const v0 = s[a1]! - c1;
    const u1 = e[a0]! - c0;
    const v1 = e[a1]! - c1;
    const r0 = Math.hypot(u0, v0);
    const r1 = Math.hypot(u1, v1);
    if (r0 < 1e-9) {
      return fall('원호 반지름이 0 — 직선으로 그림');
    }
    const spiral = Math.abs(r0 - r1) > Math.max(this.tol, r0 * 1e-3);
    const same = Math.hypot(e[a0]! - s[a0]!, e[a1]! - s[a1]!) <= Math.max(1e-7, r0 * 1e-9);
    let sweep = Math.atan2(v1, u1) - Math.atan2(v0, u0);
    const TAU = Math.PI * 2;
    if (ccw) {
      if (same) sweep = TAU;
      else while (sweep <= 0) sweep += TAU;
    } else {
      if (same) sweep = -TAU;
      else while (sweep >= 0) sweep -= TAU;
    }
    if (blk.has[LP] && !blk.has[LR]) {
      const turns = Math.round(blk.val[LP]!);
      if (turns > 1) sweep += (ccw ? 1 : -1) * TAU * (turns - 1);
    }
    const c = [0, 0, 0];
    c[a0] = c0;
    c[a1] = c1;
    c[a2] = s[a2]!;
    return { c, sweep, half, spiral };
  }

  // ── 고정 사이클 ──
  /**
   * 531차: 구멍 자리를 돌았는지 — 깊이가 없거나 되풀이 0(K0·L0)이면 false(G66 모달 매크로를 부르지 않음).
   * 532차: 되풀이 0은 구멍 없이 그 자리로 옮겨 가기만 한다(G91이면 한 번만큼) — industrialmonitordirect 「FANUC 21M K0 in G80 Canned Cycles: Skip Drilling」
   * (「K0 blocks: Spindle should NOT descend; XY positioning still occurs」, G91 K0은 「move the specified increment distance without executing the canned cycle」),
   * MMS 「A few tricks with machining center canned cycles」의 L0(구멍 없이 자리를 옮겨 장애물을 피함)은 검색 요지. 전에는 옮겨 가지도 않았다. LinuxCNC는 전과 같이 둔다
   */
  protected doCycle(blk: Block, line: number): boolean {
    const code = this.cycle;
    // 선반 모드: 정면 드릴(G81~G86, Z 방향)·측면(G87~G89, X 방향)
    const cp = this.lathe ? (code >= 870 && code <= 890 ? 2 : 0) : this.plane;
    const [p0, p1, da] = PLANE_AXES[cp]!;
    if (this.cycleFresh) {
      this.initLevel = this.pos[da]!;
      this.initLevelProg = this.progPos()[da]!;
      // 처음 높이가 기계 좌표 쪽 추정 안전 높이면 그리로 돌아가는 이동도 추정(G53 Z0 뒤의 G98 사이클)
      this.initEst = (this.machHigh & (1 << da)) !== 0;
      this.cycleFresh = false;
    }
    const sc = this.scale;
    const DL = AXIS_LETTER[da]!;
    const dsc = this.axScale[da]!;
    // 521차: 적지 않은 Z·R은 바뀌지 않은 값이라 높이가 그대로다 — 전에는 앞 블록의 수를 지금 G90/G91로 다시 읽어, 첫 구멍 뒤 「G91 X10. K5」로 잇는 흔한 꼴의
    // 구멍이 모두 공중(처음 높이 + R)에 찍혔다(SINUMERIK 840D sl 설명서 G73~G89 절 — 「The complete parameter assignment of the drilling cycles must be programmed only during
    // the selection」, 간격이 같은 구멍은 K와 G91). LinuxCNC(interp_cycles.cc)·같은 뿌리인 Mach3은 남은 수를 그 블록의 거리 방식으로 다시 읽으므로 전과 같이 둔다
    const sticky = this.dialect === 'linuxcnc' || this.dialect === 'mach3';
    if (blk.has[DL] || sticky) this.czInc = !this.absolute;
    if (blk.has[LR] || sticky) this.crInc = !this.absolute;
    if (blk.has[DL]) this.cz = blk.val[DL]! * dsc;
    if (blk.has[LR]) this.cr = blk.val[LR]! * sc;
    const fanucIso = this.dialect === 'fanuc' || this.dialect === 'iso';
    // 565차: Fanuc 선반 드릴 사이클의 R은 처음 높이에서 R 점까지의 증분 거리다 — 16i·18i·21i-TA의 G87 안내 글 「Incremental distance from starting point of cycle to
    // starting point of hole」(G83 등 같은 묶음에도 넓힘, 측면 R은 전처럼 반지름 값 — 결정). 전에는 G90처럼 절대 좌표로 읽어 `Z5.`에서 `G83 Z-20. R-3.`이 급속으로 Z-3까지 파고들었고, 측면 `R-5.`는 회전축을 넘어갔다.
    // 바닥 쪽이 아닌 R(절대로 적은 `R2.`)은 증분이면 멀어지기만 하므로 전처럼 절대 좌표다
    if (this.lathe && fanucIso && blk.has[LR] && !this.crInc && this.cz !== undefined && !this.czInc && this.cr! * Math.sign(this.cz + this.off[da]! - this.initLevel) >= 0) this.crInc = true;
    if (blk.has[LQ]) {
      const v = Math.abs(blk.val[LQ]!);
      this.cq = v * sc;
      // 소수점 없는 Q3000은 3 mm(최소 입력 단위) — 선반 G74·G75와 같게. 적힌 그대로도 쪼기가 되는 값은 그대로 둔다(drillAt)
      this.cqDiv = !blk.dot[LQ] && v >= 100 && (fanucIso || this.dialect === 'haas') ? (this.blockInch ? 10000 : 1000) : 1;
    }
    if (blk.has[LP]) {
      this.cp = this.dwellSeconds(blk, LP);
      this.cpCode = code;
    }
    // 쪼기 사이클(G73·G83)의 I·J·K: Haas는 첫 절입·줄이는 양·최소 절입(반복은 L). Fanuc 계열도 I·J가 있거나
    // K가 정수가 아니면 Haas 꼴로 본다(K .05를 반복 0번으로 읽어 구멍이 사라지지 않게)
    const peck = code === 730 || code === 830;
    const kFrac = blk.has[LK] && !Number.isInteger(blk.val[LK]!);
    const haasPeck = peck && (this.dialect === 'haas' || blk.has[LI] || blk.has[LJ] || kFrac);
    if (haasPeck) {
      if (this.dialect !== 'haas' && (blk.has[LI] || blk.has[LJ] || blk.has[LK])) this.w.add(`G${code / 10}의 I·J·K를 Haas 쪼기(첫 절입·줄이는 양·최소 절입)로 봄 — 반복은 L`, line);
      if (blk.has[LI]) this.cqI = Math.abs(blk.val[LI]!) * sc;
      if (blk.has[LJ]) this.cqJ = Math.abs(blk.val[LJ]!) * sc;
      if (blk.has[LK]) this.cqK = Math.abs(blk.val[LK]!) * sc;
      for (const [k, L] of [LI, LJ, LK].entries()) if (blk.has[L]) this.cqDivs[k] = blk.dot[L] || (L === LI && Math.abs(blk.val[L]!) < 100) ? 1 : this.blockInch ? 10000 : 1000;
    }
    // 보링 시프트: Haas는 I·J(방향과 양), Fanuc은 Q(양, 소수점 없으면 최소 입력 단위)를 평면 첫 축 + 방향으로
    if (!this.lathe && (code === 760 || code === 870 || code === 770)) {
      const O0 = OFFSET_LETTER[p0]!;
      const O1 = OFFSET_LETTER[p1]!;
      if (blk.has[O0] || blk.has[O1]) {
        this.cShift = [(blk.has[O0] ? blk.val[O0]! : 0) * sc, (blk.has[O1] ? blk.val[O1]! : 0) * sc];
        this.cShiftQ = false;
      } else if (blk.has[LQ]) {
        const v = Math.abs(blk.val[LQ]!);
        const fanucInt = (this.dialect === 'fanuc' || this.dialect === 'iso') && !blk.dot[LQ];
        this.cShift = [(fanucInt ? v / (this.blockInch ? 10000 : 1000) : v) * sc, 0];
        this.cShiftQ = true;
      }
      const v3 = [0, 0, 0];
      v3[p0] = this.cShift[0];
      v3[p1] = this.cShift[1];
      const o = this.shownShift(v3);
      this.cShiftD = [o[p0]!, o[p1]!];
    }
    let reps = 1;
    if (blk.has[LL]) reps = Math.round(blk.val[LL]!);
    else if (blk.has[LK] && cp === 0 && this.dialect !== 'linuxcnc' && this.dialect !== 'haas' && !haasPeck) {
      if (kFrac) {
        this.w.add(`고정 사이클 반복 횟수 K${blk.val[LK]}이(가) 정수가 아님 — 한 번으로 봄`, line);
        reps = 1;
      } else reps = Math.round(blk.val[LK]!);
    }
    if (this.cr === undefined) {
      this.crInc = !this.absolute;
      this.cr = this.absolute ? (this.xf ? this.progPos()[da]! : this.pos[da]! - this.off[da]!) : 0;
    }
    if (this.cz === undefined) {
      this.w.add('고정 사이클에 깊이(Z)가 없음', line);
      return false;
    }
    const L0 = AXIS_LETTER[p0]!;
    const L1 = AXIS_LETTER[p1]!;
    let posOnly = false;
    if (reps <= 0) {
      const lu = this.fanucLathe && ((p0 === 0 && blk.has[LU]) || (p1 === 2 && blk.has[LW]));
      if (this.dialect === 'linuxcnc' || !(blk.has[L0] || blk.has[L1] || lu || this.angTo)) return false;
      posOnly = true;
      reps = 1;
    }
    const s0 = this.axScale[p0]!;
    const s1 = this.axScale[p1]!;
    const more = this.blockLoop();
    if (this.xf) {
      // 좌표 변환: 프로그램 좌표에서 구멍 자리·높이를 정하고 옮긴다
      const rP = this.crInc ? this.initLevelProg + this.cr : this.cr;
      const zP = this.czInc ? rP + this.cz : this.cz;
      const top = [0, 0, 0];
      const bot = [0, 0, 0];
      // 공구 축이 기울면(G68.2·Siemens ROT X/Y) 프로그램 좌표에서 구멍 길을 만들고 점마다 옮긴다
      const tilted = !this.xfPlane(cp).keeps;
      const map = (v: number[]): void => this.toDisplay(v, v);
      for (let k = 0; k < reps && more(); k++) {
        if (k > 0) this.cycleAgain(blk, line);
        const q = Array.from(this.progPos());
        if (blk.has[L0]) q[p0] = this.incAxis(blk, p0) ? q[p0]! + blk.val[L0]! * s0 : blk.val[L0]! * s0;
        if (blk.has[L1]) q[p1] = this.incAxis(blk, p1) ? q[p1]! + blk.val[L1]! * s1 : blk.val[L1]! * s1;
        if (tilted) {
          this.drillAt(code, p0, p1, da, q[p0]!, q[p1]!, rP, zP, line, map, posOnly);
          continue;
        }
        q[da] = rP;
        this.toDisplay(q, top);
        q[da] = zP;
        this.toDisplay(q, bot);
        this.drillAt(code, p0, p1, da, top[p0]!, top[p1]!, top[da]!, bot[da]!, line, undefined, posOnly);
      }
      this.known = 7;
      return !posOnly;
    }
    const rD = this.crInc ? this.initLevel + this.cr : this.cr + this.off[da]!;
    const zD = this.czInc ? rD + this.cz : this.cz + this.off[da]!;
    for (let k = 0; k < reps && more(); k++) {
      if (k > 0) this.cycleAgain(blk, line);
      let x = this.pos[p0]!;
      let y = this.pos[p1]!;
      if (blk.has[L0]) x = this.incAxis(blk, p0) ? x + blk.val[L0]! * s0 : blk.val[L0]! * s0 + this.off[p0]!;
      if (blk.has[L1]) y = this.incAxis(blk, p1) ? y + blk.val[L1]! * s1 : blk.val[L1]! * s1 + this.off[p1]!;
      if (this.fanucLathe) {
        if (p0 === 0 && blk.has[LU] && !blk.has[LX]) x = this.pos[0]! + blk.val[LU]! * s0;
        if (p1 === 2 && blk.has[LW] && !blk.has[LZ]) y = this.pos[2]! + blk.val[LW]! * s1;
      }
      this.drillAt(code, p0, p1, da, x, y, rD, zD, line, undefined, posOnly);
    }
    this.known = 7;
    return !posOnly;
  }

  /** 고정 사이클 되풀이(K·L)는 같은 낱말을 다시 준 것 — 극좌표 각과, 571차: 회전축 증분(`G91 A30. K11`은 30도마다 하나. 전에는 구멍 하나만 뚫었다) */
  private cycleAgain(blk: Block, line: number): void {
    this.polarAgain?.();
    this.finishAng();
    this.angTo = this.angOf(blk, false);
    // 584차: 각의 기록도 되풀이마다 — 전에는 `G91 B30. K11`이 끝나도 30도로 적혀 이동 상태와 면이 하나였다
    if ((!this.absolute || blk.axInc & 56) && (blk.has[0] || blk.has[1] || blk.has[2])) this.logTurn(this.turnWords(blk, false), line);
  }

  /** 이 블록의 회전축 낱말이 가리키는 프로그램 각(적지 않은 축은 undefined). 증분은 지금 각에 더하고 turnRel에 적는다 */
  private turnWords(blk: Block, asIs: boolean): (number | undefined)[] {
    return [0, 1, 2].map((k) => {
      if (!blk.has[k]) return undefined;
      if (asIs || (!(blk.axInc & (8 << k)) && (this.absolute || blk.axAbs & (8 << k)))) return blk.val[k]!;
      this.turnRel |= 1 << k;
      return blk.val[k]! + this.turnAt[k]!;
    });
  }

  /**
   * 구멍 하나(고정 사이클 몸통). 위치·높이는 표시 좌표, map을 주면 프로그램 좌표(기울인 평면 — 점마다 map으로 표시 좌표로 옮긴다)
   */
  protected drillAt(code: number, p0: number, p1: number, da: number, x: number, y: number, rD: number, zD: number, line: number, map?: (q: number[]) => void, posOnly = false): void {
    const up = rD >= zD ? 1 : -1;
    const init = map ? this.initLevelProg : this.initLevel;
    const clear = this.retractR ? rD : up * (init - rD) > 0 ? init : rD;
    // 지금 자리(작업 공간 — map이 있으면 프로그램 좌표)
    const cur = map ? Array.from(this.progPos()) : [this.pos[0]!, this.pos[1]!, this.pos[2]!];
    const pt = [0, 0, 0];
    // 처음 높이가 추정 안전 높이면 그리로 돌아가는 이동의 끝도 추정(build에서 안전 높이 값으로 고친다)
    const estInit = this.initEst && !map;
    const log = this.log?.drill(code / 10);
    // 628차: 사이클이 스스로 바꾸는 이송(CYCLE83의 첫 깊이)
    const feed0 = this.feed;
    let fed = feed0;
    const go = (kind: number, depth: number, px = cur[p0]!, py = cur[p1]!): void => {
      cur[p0] = px;
      cur[p1] = py;
      cur[da] = depth;
      pt[0] = cur[0]!;
      pt[1] = cur[1]!;
      pt[2] = cur[2]!;
      if (map) map(pt);
      if (log) {
        const q = this.told(pt);
        if (kind !== MOVE_RAPID && this.feed !== fed) log.push(HOLE_F, (fed = this.feed) / this.scale, feed0 / this.scale, 0);
        log.push(estInit && depth === init ? HOLE_HIGH : kind === MOVE_RAPID ? HOLE_RAPID : HOLE_FEED, q[0], q[1], q[2]);
      }
      if (estInit && depth === init) this.emitToEstimated(1 << da, kind, pt[0]!, pt[1]!, pt[2]!, line, FLAG_CYCLE);
      else this.emit(kind, pt[0]!, pt[1]!, pt[2]!, line, FLAG_CYCLE);
    };
    // 컨트롤러처럼: 지금 높이에서 구멍 자리로 옮긴 뒤 R 점으로(지금 높이가 R보다 낮으면 낮은 채 옮겨 간다 — 실제 위험을 숨기지 않게)
    go(MOVE_RAPID, cur[da]!, x, y);
    this.turnDone(line);
    // 532차: 되풀이 0(K0·L0) — 옮겨 가기만(doCycle)
    if (posOnly) return;
    // 뒤 보링(Fanuc 밀링 G87·Haas G77): 시프트한 자리에서 구멍 아래(R)로 내려간다
    const backBore = !this.lathe && ((code === 870 && this.dialect !== 'haas') || (code === 770 && this.dialect === 'haas'));
    const [sx, sy] = map ? this.cShift : this.cShiftD;
    if (backBore) {
      this.noteShift(line);
      go(MOVE_RAPID, cur[da]!, x + sx, y + sy);
      go(MOVE_RAPID, rD, x + sx, y + sy);
      go(MOVE_RAPID, rD, x, y);
    } else go(MOVE_RAPID, rD);
    // 626차: R 점에 왔으면 자리를 모두 안다. 전에는 앞에 Z를 적지 않은 프로그램의 첫 구멍에서 내려가는 이동까지 「처음 다가가는 급속」처럼 빠져, 구멍이 하나 모자랐다
    this.known = 7;
    const first = this.mb.count;
    const top = [0, 0, 0];
    top[p0] = x;
    top[p1] = y;
    top[da] = rD;
    const bottom = [top[0]!, top[1]!, top[2]!];
    bottom[da] = zD;
    // Haas I·J·K 쪼기(첫 절입 I, 매번 J만큼 줄여 K까지)가 있으면 그것을, 없으면 일정한 Q
    const haasPeck = this.cqI > 0;
    // 569차: 소수점 없는 `I8000 J2000 K4000`도 565차 Q와 같게 — 적힌 그대로면 첫 절입이 구멍보다 깊을 때만 최소 입력 단위로. 전에는 쪼기 없이 한 번에 내려갔다
    const big = this.cqDivs[0]! > 1 && this.cqI >= Math.abs(rD - zD);
    const [cqI, cqJ, cqK] = big ? [this.cqI / this.cqDivs[0]!, this.cqJ / this.cqDivs[1]!, this.cqK / this.cqDivs[2]!] : [this.cqI, this.cqJ, this.cqK];
    // 565차: Fanuc 선반의 측면 사이클은 정면 사이클과 같은 움직임이다 — G87 측면 드릴 = G83, G88 측면 탭 = G84(0i-TD 설명서의 G 코드 표와 차례 4.3.1·4.3.2절 — 본문은 읽지 못함).
    // 전에는 밀링의 수동 복귀 보링으로 읽어 쪼기가 없고 탭이 급속으로 빠졌다. Haas 선반의 G87·G88은 수동 복귀 그대로
    const as = this.lathe && (this.dialect === 'fanuc' || this.dialect === 'iso') ? (code === 870 ? 830 : code === 880 ? 840 : code) : code;
    // 565차: 소수점 없는 큰 Q가 적힌 그대로면 구멍보다 깊어 쪼기가 아니게 될 때만 최소 입력 단위로 읽는다
    const qv = this.cqDiv > 1 && this.cq >= Math.abs(rD - zD) ? this.cq / this.cqDiv : this.cq;
    const sie = this.peckSie;
    // 565차: 쪼기 끝의 바닥 휴지 — Haas G73·G83 P, 선반 G83·G87 P. Fanuc 밀링 G73·G83은 P가 있는 꼴의 글을 찾지 못해 전처럼 세지 않는다
    const lastDwell = sie ? sie.last : (this.dialect === 'haas' || this.fanucLathe) && this.cpCode === code ? this.cp : 0;
    let qb = haasPeck ? cqI : qv;
    // 첫 절입은 R 점이 아니라 기준면에서 재는 꼴(Siemens CYCLE83)이면 그만큼 더
    let q = haasPeck ? qb + this.peckFirstExtra : qb;
    const qMin = haasPeck ? (cqK > 0 ? cqK : cqJ > 0 ? Math.min(cqI, cqJ) : cqI) : q;
    switch (as) {
      case 830:
      case 730:
        if (q > 0) {
          let d = rD;
          let guard = 0;
          const feed = this.feed;
          if (sie) this.feed = feed * sie.frf;
          while (up * (d - zD) > 1e-9 && guard++ < PECK_MAX) {
            const next = up > 0 ? Math.max(zD, d - q) : Math.min(zD, d + q);
            if (as === 830 && d !== rD) go(MOVE_RAPID, d + up * (sie ? sie.gap : this.peck));
            go(MOVE_DRILL, next);
            this.feed = feed;
            if (next !== zD) {
              if (sie) this.dwell(sie.every);
              // CYCLE83 칩 끊기는 이송으로 물러난다(「Retraction by 1 mm from the current drilling depth with G1」)
              if (sie && as === 730) go(MOVE_FEED, next + up * sie.back);
              else go(MOVE_RAPID, as === 830 ? rD : next + up * this.peck);
              if (sie && as === 830) this.dwell(sie.top);
            }
            d = next;
            if (sie && sie.factor > 0) q = qb = Math.max(sie.min, qb * sie.factor);
            else if (haasPeck) {
              qb = Math.max(qMin, qb - cqJ);
              q = qb;
              // CYCLE83: 남은 깊이가 감소량의 두 배 안이면 마지막 두 절입을 똑같이 나눈다
              const rest = up * (d - zD);
              if (sie && sie.dam > 0 && q <= sie.dam && rest > sie.dam + 1e-9 && rest <= 2 * sie.dam + 1e-9) q = rest / 2;
            }
          }
          // 안전장치에 닿아 바닥 앞에서 멈췄다(그 깊이에서 물러나는 그대로 그린다)
          if (up * (d - zD) > 1e-9) this.guardStop(`${this.peckName ?? `G${code / 10}`}: 쪼기가 ${PECK_MAX}번을 넘어 바닥에 닿기 전에 멈춤`, line);
          else this.dwell(lastDwell);
          go(MOVE_RAPID, clear);
          break;
        }
        go(MOVE_DRILL, zD);
        this.dwell(lastDwell);
        go(MOVE_RAPID, clear);
        break;
      case 810:
        go(MOVE_DRILL, zD);
        go(MOVE_RAPID, clear);
        break;
      case 820:
        go(MOVE_DRILL, zD);
        this.dwell(this.cp);
        go(MOVE_RAPID, clear);
        break;
      case 840:
      case 842:
      case 843:
      case 740:
      case 850:
      case 890:
        // 563차: 강성 탭은 제어기가 주축을 돌린다(M3 없이 M29 S500 → G84, CYCLE84 — 전에는 「주축이 멈춘 채 절삭 이동」). LinuxCNC·Mach3 G84는 M3가 있어야 한다
        this.noSpin = as < 850 && this.dialect !== 'linuxcnc' && this.dialect !== 'mach3';
        if (as < 850) this.noteTap();
        go(MOVE_DRILL, zD);
        // 565차: Siemens CYCLE85의 DTB도(전에는 G85처럼 세지 않음)
        if (as === 890 || as === 840 || as === 740 || this.peckName) this.dwell(this.cp);
        if (this.tapOut > 0) this.speed = this.tapOut;
        if (this.outFeed > 0) this.feed = this.outFeed;
        go(MOVE_FEED, rD);
        this.noSpin = false;
        if (clear !== rD) go(MOVE_RAPID, clear);
        break;
      case 760:
        if (this.lathe) {
          go(MOVE_DRILL, zD);
          go(MOVE_RAPID, clear);
          break;
        }
        // 정밀 보링: 바닥에서 휴지 → 주축 정위치 → 시프트(벽에서 떨어짐) → 급속 복귀 → 시프트 되돌림
        this.noteShift(line);
        go(MOVE_DRILL, zD);
        this.dwell(this.cp);
        go(MOVE_RAPID, zD, x + sx, y + sy);
        go(MOVE_RAPID, clear, x + sx, y + sy);
        go(MOVE_RAPID, clear, x, y);
        break;
      case 870:
      case 770:
        if (backBore) {
          // 뒤 보링: 아래(R)에서 위(Z)로 이송 → 휴지 → 시프트 → 늘 처음 높이로 급속 → 시프트 되돌림
          go(MOVE_DRILL, zD);
          this.dwell(this.cp);
          go(MOVE_RAPID, zD, x + sx, y + sy);
          go(MOVE_RAPID, init, x + sx, y + sy);
          go(MOVE_RAPID, init, x, y);
          break;
        }
        this.w.add(`G${code / 10} 사이클(수동 복귀)은 내려가서 급속 복귀로 그림`, line);
        go(MOVE_DRILL, zD);
        go(MOVE_RAPID, clear);
        break;
      case 860:
      case 880:
        if (code === 880) this.w.add('G88 사이클(바닥 휴지 뒤 수동 복귀)은 급속 복귀로 그림', line);
        go(MOVE_DRILL, zD);
        // 565차: Siemens CYCLE86의 DTB와 LinuxCNC G86의 P도(「Dwell for the P number of seconds」 — 같은 뿌리인 Mach3도)
        if (code === 880 || this.peckName || this.dialect === 'linuxcnc' || this.dialect === 'mach3') this.dwell(this.cp);
        if (this.boreOut) {
          const b = map ? this.boreOut.p : this.boreOut.d;
          go(MOVE_RAPID, zD + b[da]!, x + b[p0]!, y + b[p1]!);
          go(MOVE_RAPID, clear, x + b[p0]!, y + b[p1]!);
          go(MOVE_RAPID, clear, x, y);
        } else go(MOVE_RAPID, clear);
        break;
      default:
        go(MOVE_DRILL, zD);
        go(MOVE_RAPID, clear);
    }
    if (this.mb.count > first) {
      if (map) {
        map(top);
        map(bottom);
      }
      if (this.rotAxis && !this.rotOff && (this.ang[0] || this.ang[1] || this.ang[2])) {
        const w = [0, 0, 0];
        this.wrapPoint(top[0]!, top[1]!, top[2]!, this.ang, w);
        top[0] = w[0]!;
        top[1] = w[1]!;
        top[2] = w[2]!;
        this.wrapPoint(bottom[0]!, bottom[1]!, bottom[2]!, this.ang, w);
        bottom[0] = w[0]!;
        bottom[1] = w[1]!;
        bottom[2] = w[2]!;
      }
      // 이동 한도에 막혀 바닥에 닿지 못한 구멍은 구멍 표에 넣지 않는다(뚫린 깊이가 다르다)
      if (this.holeDrawn(first, bottom)) this.mb.pushHole(top, bottom, line, this.tool, code / 10, first);
    }
  }

  /**
   * Haas 볼트 구멍 패턴(지금 자리가 기준, 지금 고정 사이클을 자리마다):
   * G70 I 반지름 J 시작 각 L 개수(원 둘레에 고르게), G71 I 반지름 J 시작 각 K 각 간격 L 개수(호),
   * G72 I 간격 J 각 L 개수(지금 자리에서 그 방향으로 I씩 — 첫 구멍은 I만큼 떨어진 곳). 끝나면 마지막 구멍 자리에 있다
   */
  private boltPattern(g: number, blk: Block, line: number): void {
    const name = `G${g / 10}`;
    if (!this.cycle) {
      this.w.add(`${name} 볼트 구멍 패턴 앞에 고정 사이클이 없음 — 그리지 않음`, line);
      return;
    }
    const sc = this.scale;
    const I = blk.has[LI] ? blk.val[LI]! * sc : 0;
    const J = blk.has[LJ] ? blk.val[LJ]! : 0;
    const K = blk.has[LK] ? blk.val[LK]! : 0;
    const L = blk.has[LL] ? Math.max(0, Math.round(blk.val[LL]!)) : 0;
    if (!L) {
      this.w.add(`${name} 볼트 구멍 패턴에 구멍 수 L이 없음`, line);
      return;
    }
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const c = this.progPos();
    const cu = c[a0]!;
    const cv = c[a1]!;
    // 자리마다 절대 좌표 블록으로 고정 사이클을 부른다(R·Z·Q 등은 사이클의 모달 값). L이 아주 크면 이동 한도에서 멈추도록 자리를 모아 두지 않는다
    const b = new Block();
    const more = this.blockLoop();
    for (let k = 0; k < L && more(); k++) {
      let u: number;
      let v: number;
      if (g === 720) {
        const t = (J * Math.PI) / 180;
        u = cu + (k + 1) * I * Math.cos(t);
        v = cv + (k + 1) * I * Math.sin(t);
      } else {
        const ang = ((J + k * (g === 700 ? 360 / L : K)) * Math.PI) / 180;
        u = cu + I * Math.cos(ang);
        v = cv + I * Math.sin(ang);
      }
      b.reset();
      b.set(AXIS_LETTER[a0]!, u / this.axScale[a0]!, true);
      b.set(AXIS_LETTER[a1]!, v / this.axScale[a1]!, true);
      b.axAbs = (1 << a0) | (1 << a1);
      this.doCycle(b, line);
    }
  }

  /** 464차: G10 L13(마모)만 있고 L12(형상)가 없는 번호를 반지름으로 쓴 줄 — 같은 줄·같은 번호면 알림 한 번(보정 자리와 원형 포켓이 겹쳐도) */
  private wearOnlySeen = new Set<string>();

  /** 464차: 형상 반지름 없이 마모 값만으로 공구 반지름을 봤다는 알림(반지름은 형상 0 + 마모 그대로 — 그림을 바꾸지 않음) */
  protected wearOnlyRadius(name: string, key: number, line: number): void {
    const k = `${line}:${key}`;
    if (this.wearOnlySeen.has(k)) return;
    this.wearOnlySeen.add(k);
    // 566차: Haas 선반의 노즈 반지름은 L10·L11
    if (this.lathe && this.dialect === 'haas') this.w.add(`${name}: G10 형상 반지름(L10)이 없어 마모 값(L11)만으로 공구 반지름을 봄`, line);
    else this.w.add(`${name}: G10 형상 반지름(L12)이 없어 마모 값(L13)만으로 공구 반지름을 봄`, line);
  }

  /** 지금 공구 반지름(D 번호 → G10 L12/L13·공구 표, 없으면 지금 공구의 공구 표·주석 지름). 모르면 undefined. line을 주면 마모만 꼴을 알림(464차) */
  protected toolRadiusFor(d: number | undefined, line = -1): number | undefined {
    if (d !== undefined && d >= 0) {
      const tt = this.o.toolTable?.[d];
      if (tt && (tt.radius !== undefined || tt.diameter !== undefined)) return tt.radius ?? tt.diameter! / 2;
      const g = this.radiusGeo.get(d);
      const w = this.radiusWear.get(d);
      if (g !== undefined || w !== undefined) {
        if (g === undefined && line >= 0) this.wearOnlyRadius(`D${d}`, d, line);
        return (g ?? 0) + (w ?? 0);
      }
    }
    const own = this.lathe || d === 0 ? undefined : this.reachRadius(d ?? -1);
    if (own !== undefined) return own;
    const t = this.tool;
    const tt = this.o.toolTable?.[t];
    if (tt && (tt.radius !== undefined || tt.diameter !== undefined)) return tt.radius ?? tt.diameter! / 2;
    const dia = this.toolInfo.get(t)?.diameter;
    return dia !== undefined ? dia / 2 : undefined;
  }

  /**
   * Haas·Mach3 원형 포켓 G12(시계)·G13(반시계): 지금 자리가 중심. I = 첫 원 반지름(K 없으면 마무리), K = 마무리 반지름,
   * Q = 반지름 증분(K와 함께), Z = 깊이(G91이면 증분, L번 반복하며 더 깊게), D = 공구 반지름 번호.
   * 공구 중심은 포켓 반지름 - 공구 반지름. 원마다 중심에서 직선으로 나가 한 바퀴 돌고, 끝나면 중심으로 돌아온다.
   */
  protected circPocket(blk: Block, line: number, ccw: boolean): void {
    const name = ccw ? 'G13' : 'G12';
    const sc = this.scale;
    if (!blk.has[LI]) {
      this.w.add(`${name} 원형 포켓에 반지름 I가 없음 — 그리지 않음`, line);
      return;
    }
    let tr = this.toolRadiusFor(blk.has[LD] ? Math.round(blk.val[LD]!) : undefined, line);
    if (tr === undefined) {
      this.w.add(`${name} 원형 포켓: 공구 반지름을 몰라 포켓 반지름 그대로 그림`, line);
      tr = 0;
    }
    const r1 = Math.abs(blk.val[LI]!) * sc;
    const rk = blk.has[LK] ? Math.abs(blk.val[LK]!) * sc : r1;
    const q = blk.has[LQ] ? Math.abs(blk.val[LQ]!) * sc : 0;
    const radii: number[] = [];
    // 원 수 안전장치: 아주 작은 Q로 원이 RING_MAX개를 넘으면 그 뒤 원은 건너뛰고 마무리 원으로 간다(그대로 그리고, 그린 뒤 알린다)
    let ringCap = false;
    if (blk.has[LK] && q > 0) {
      let r = r1;
      for (; r < rk - 1e-9 && radii.length < RING_MAX; r += q) radii.push(r);
      ringCap = r < rk - 1e-9;
    } else if (blk.has[LK]) radii.push(r1);
    radii.push(rk);
    // 534차: 좌표 변환(거울·배율·회전) 아래에서는 원을 프로그램 좌표에서 정해 옮긴다(arcProg — 풀어 쓴 G1·G2/G3과 같은 길). 전에는 중심 자리만 옮기고
    // 들어가는 직선은 표시 +X, 도는 방향·포켓 반지름은 그대로였다. 공구 반지름은 G41/G42 보정처럼 배율을 받지 않는다(표시 반지름 = 포켓 반지름 × 배율 − 공구 반지름)
    const xf = this.xf;
    const k = xf ? affinePlane(xf, 0).scale : 1;
    const path = radii.map((r) => r * k - tr!).filter((r) => r > 1e-9).map((r) => r / k);
    if (!path.length) {
      this.w.add(`${name} 원형 포켓: 공구가 포켓보다 큼 — 그리지 않음`, line);
      return;
    }
    const loops = Math.max(1, blk.has[LL] ? Math.round(blk.val[LL]!) : 1);
    const c0 = xf ? this.progPos() : this.pos;
    const cx = c0[0]!;
    const cy = c0[1]!;
    let z = c0[2]!;
    const zStep = blk.has[LZ] ? blk.val[LZ]! * this.axScale[2]! : 0;
    const sweep = ccw ? Math.PI * 2 : -Math.PI * 2;
    const at = [0, 0, 0];
    const go = (x: number, y: number): void => {
      at[0] = x;
      at[1] = y;
      at[2] = z;
      if (xf) this.toDisplay(at, at);
      this.emit(MOVE_FEED, at[0]!, at[1]!, at[2]!, line, FLAG_CYCLE);
    };
    const more = this.blockLoop();
    for (let n = 0; n < loops && more(); n++) {
      if (blk.has[LZ]) z = this.absolute ? zStep + (xf ? 0 : this.off[2]!) : z + zStep;
      go(cx, cy);
      for (const r of path) {
        go(cx + r, cy);
        if (xf) this.arcProg(0, [cx + r, cy, z], [cx + r, cy, z], [cx, cy, z], sweep, line, FLAG_CYCLE);
        else this.emitArc(0, [cx, cy, z], sweep, cx + r, cy, z, line, FLAG_CYCLE);
      }
      go(cx, cy);
    }
    if (ringCap) this.guardStop(`${name}: 원이 ${RING_MAX}개를 넘어 그 뒤 원은 건너뛰고 마무리 원으로 감`, line);
    this.known = 7;
  }

  /**
   * Haas G150 범용 포켓(352차): P = 포켓 윤곽 부프로그램(N 번호를 먼저, 없으면 O 프로그램 — G01·G02·G03 XY, 첫 이동 = 시작 구멍에서 가장자리로,
   * 마지막 이동 = 그 가장자리 점), X·Y = 시작 구멍, R = 급속 R 평면, Z = 마지막 깊이, Q = R 평면부터 층 절입(Haas G 코드 설명 — G91이면 R은
   * 처음 높이부터·Z는 R부터 증분, 고정 사이클과 같게). 시작 구멍 위 R 평면에서 층마다 곧게 내려가 부프로그램을 한 번 돌고 시작 구멍으로
   * 돌아온다(pocketLayerEnd). 층 사이 길·끝난 뒤 R 평면·R이 없을 때 지금 높이는 정한 것.
   * 353차: I 또는 J 하나만 있으면(Haas G 코드 설명 — 거친 깎기 패스마다 옮기는 양, I면 X 방향·J면 Y 방향 증분 깎기) 층마다 윤곽 뒤에 윤곽 안을
   * 그 간격 패스로 채운다(pocketFill). I와 J를 함께 주거나 둘 다 없거나 0이면 352차처럼 윤곽만 그리고 알린다.
   * 354차: K(다듬질 여유)도 있으면 층마다 부프로그램 대신 벽에서 K 떨어진 거친 윤곽과 그 안 패스(pocketRough)를 그리고, 마지막 깊이(Z)에서만
   * 부프로그램을 돌려 프로그램 윤곽을 다듬는다. 부프로그램을 미리 읽지 못하거나 안쪽 곡선이 없으면 353차처럼 층마다 프로그램 윤곽까지 깎고 알린다
   */
  protected g150(blk: Block, line: number): void {
    const miss = !blk.has[LP] ? 'P' : !blk.has[LZ] ? 'Z' : !blk.has[LQ] || !blk.val[LQ] ? 'Q' : '';
    if (miss) {
      this.w.add(`G150 범용 포켓에 ${miss}이(가) 없음 — 그리지 않음`, line);
      return;
    }
    const p = Math.round(blk.val[LP]!);
    let kind: Frame['kind'] = 'm97';
    let start = this.findN(p);
    if (start < 0) {
      const o = this.buildOIndex().get(p);
      if (o === undefined) {
        this.missingProgram(`O${p}`, `부프로그램 O${p}을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음`, line);
        return;
      }
      kind = 'm98';
      start = o + 1;
    }
    if (this.stack.length >= MAX_CALL_DEPTH) {
      this.w.add('부프로그램 호출이 너무 깊음 — 멈춤', line);
      this.ended = true;
      return;
    }
    const c = this.progPos();
    const top = c[2]!;
    const x = blk.has[LX] ? (this.incAxis(blk, 0) ? c[0]! : 0) + blk.val[LX]! * this.axScale[0]! : c[0]!;
    const y = blk.has[LY] ? (this.incAxis(blk, 1) ? c[1]! : 0) + blk.val[LY]! * this.axScale[1]! : c[1]!;
    const sc = this.axScale[2]!;
    const r = blk.has[LR] ? (this.absolute ? 0 : top) + blk.val[LR]! * sc : top;
    const z = (this.absolute ? 0 : r) + blk.val[LZ]! * sc;
    const q = Math.abs(blk.val[LQ]!) * sc;
    const at = Math.max(r - q, z);
    const hasI = !!blk.has[LI] && blk.val[LI] !== 0;
    const hasJ = !!blk.has[LJ] && blk.val[LJ] !== 0;
    const axis = hasI ? 0 : 1;
    const step = hasI !== hasJ ? Math.abs(blk.val[hasI ? LI : LJ]! * this.axScale[axis]!) : 0;
    // 354차: K 다듬질 여유 — 부프로그램 윤곽을 미리 읽어 K만큼 안쪽 거친 길을 만든다(pocketRough — 못 만들면 353차 그대로 알림)
    const fin = step && blk.has[LK] ? Math.abs(blk.val[LK]!) * this.scale : 0;
    // 430차: 반경 보정(G41/G42 — Haas는 G150 줄에 G41·D를 함께 씀) 중이면 벽에서 공구 반지름만큼 안쪽 공구 중심 길(pocketCenter — D0·모르면 0이라 그대로)
    // 535차: 길은 프로그램 좌표에서 만들어 옮기므로(pocketGo) 공구 반지름은 좌표 변환 배율로 나눈다 — G41/G42 보정 경로·G12·G13(534차)처럼 배율을 받지 않는다.
    // 전에는 G51 P2 아래 벽에서 반지름의 두 배 안쪽이었다
    const ev = this.comp === 1 || this.comp === 2 ? this.compEvents[this.compEvents.length - 1] : undefined;
    const tr = ev ? (ev.radius ?? this.toolRadiusFor(this.dReg, line) ?? 0) / (this.xf ? affinePlane(this.xf, 0).scale : 1) : 0;
    const tail: PocketTail = { mot: -1, abs: null, g94: false, feed: NaN, ef: [], f0: NaN };
    const wall = (fin > 0 || tr > 0) && !this.outXf && (this.rotAxis === null || this.rotOff) ? this.pocketRead(start, x, y, tail) : null;
    const center = ev && tr > 0 ? this.pocketCenter(wall, x, y, tr, fin, axis, step, line, tail) : null;
    const rough = !center && fin > 0 && wall ? this.pocketRough(wall, x, y, fin, axis, step) : null;
    if (!step) this.w.add('G150 범용 포켓: I·J 거친 깎기와 K 다듬질 여유는 그리지 않고 층마다 포켓 윤곽만 그림', line);
    else if (fin > 0 && !rough && !center) this.w.add('G150 범용 포켓: K 다듬질 여유는 그리지 않고 층마다 프로그램 윤곽까지 깎음', line);
    // 공구 중심 길을 그리는 동안은 보정 구간을 끈다(이미 옮긴 길 — 보정 경로가 두 번 옮기지 않게). 끝나면 같은 보정을 다시 켠다
    const side = this.comp;
    if (center) {
      this.comp = 0;
      this.noteComp(this.plane, line);
    }
    this.pocketGo(MOVE_RAPID, x, y, top, line);
    this.pocketGo(MOVE_RAPID, x, y, r, line);
    this.pocketGo(MOVE_FEED, x, y, at, line);
    this.known = 7;
    const k: NonNullable<Frame['pocket']> = { x, y, r, z, q, at, n: 1, line, step, axis, m0: this.mb.count };
    if (center && ev) {
      // 층마다 공구 중심 길(부프로그램은 돌리지 않음), K면 마지막 깊이에서 반지름 고리 다듬질 한 바퀴, 끝나면 R 평면.
      // 432차: 부프로그램의 모달은 보정 없는 길이 부프로그램을 돌리는 때에 쓴다 — K 없으면 첫 층 길부터(층마다 돌림), K면 마지막 다듬질 고리부터(거친 층은
      // 돌리지 않음). 이송은 부프로그램의 마지막 F(정한 것 — 한 번 돌린 뒤 남는 값, 보정 없는 길의 패스와 같음), 끝나면 이동 꼴·G90/G91도 남는다
      k.step = 0;
      // 446차: 고리 구간은 그 블록의 F, F 없는 블록은 그 층을 시작할 때의 F — 첫 층·다듬질 고리는 G150 때 F(pre), 다음 층은 앞 층이 남긴 F
      const pre = this.feed;
      if (!center[1]) this.pocketModal(tail, false);
      let begin = pre;
      do {
        this.pocketRun(k, center[0], center[2] ? { fo: center[2], start: begin } : undefined);
        begin = this.feed;
      } while (!this.mb.full() && this.pocketNext(k));
      if (!this.mb.full()) {
        if (center[1]) {
          this.pocketModal(tail, false);
          this.pocketRun(k, center[1], { fo: center[3], start: pre });
        }
        this.pocketGo(MOVE_RAPID, x, y, r, line);
      }
      this.pocketModal(tail, true);
      this.comp = side;
      this.noteComp(ev.plane, ev.line, ev.radius, ev.source, ev.d, ev.tip, ev.slot);
      return;
    }
    if (rough) {
      // 층마다 벽에 K를 남긴 거친 길(부프로그램은 돌리지 않음), 마지막 깊이(Z)에서만 부프로그램을 돌려 프로그램 윤곽 다듬질 한 바퀴
      k.step = 0;
      do this.pocketRun(k, rough);
      while (!this.mb.full() && this.pocketNext(k));
      if (this.mb.full()) return;
    }
    const f = this.stack[this.stack.length - 1]!;
    k.sub = this.mb.count;
    this.stack.push({ kind, ret: line + 1, start, reps: 1, locals: f.locals, named: f.named, pocket: k });
    this.pc = start;
  }

  /**
   * G150 층 하나(부프로그램 한 번)가 끝남(M99·파일 끝): I·J가 있으면 그 깊이에서 거친 깎기(353차 pocketFill) 뒤 시작 구멍으로 돌아와, 남은 층이 있으면 다음 깊이(R − Q·n, 마지막은 Z)로 내려가
   * 부프로그램 처음으로 가고 true. 마지막 층이면 R 평면으로 올라가고 false(부른 곳으로 돌아감). 층 수 안전장치(LATHE_LAYER_MAX)에 닿으면 바닥 층으로
   */
  protected pocketLayerEnd(f: Frame): boolean {
    const k = f.pocket!;
    // 490차: 처음 돈 부프로그램의 이동이 한도를 넘으면 한 번 알린다(층마다 되풀이 0 — 거친 깎기 길을 더하기 전에 셈). 그림은 그대로
    if (k.sub !== undefined) {
      if (this.mb.count - k.sub > G150_MOVE_MAX) this.w.add(`G150 범용 포켓: 부프로그램 이동이 ${G150_MOVE_MAX}개를 넘음 — 제어기 한도 밖, 이동은 모두 그림`, k.line);
      k.sub = undefined;
    }
    if (k.step > 0) this.pocketFill(k);
    this.pocketGo(MOVE_FEED, k.x, k.y, k.at, k.line);
    if (this.pocketNext(k)) {
      this.pc = f.start;
      return true;
    }
    this.pocketGo(MOVE_RAPID, k.x, k.y, k.r, k.line);
    return false;
  }

  /** G150 다음 층(R − Q·n, 마지막은 Z): 남았으면 시작 구멍에서 그 깊이로 내려가고 true, 마지막 층이었으면 false. 층 수 안전장치(LATHE_LAYER_MAX)에 닿으면 바닥 층으로 */
  private pocketNext(k: NonNullable<Frame['pocket']>): boolean {
    if (!(k.at > k.z + 1e-9)) return false;
    let next = k.r - (k.n + 1) * k.q;
    if (k.n >= LATHE_LAYER_MAX && next > k.z) {
      this.guardStop(`G150: 층이 ${LATHE_LAYER_MAX}개를 넘어 그 뒤 층은 건너뛰고 바닥 층으로 감`, k.line);
      next = k.z;
    }
    k.at = next > k.z + 1e-9 ? next : k.z;
    k.n++;
    this.pocketGo(MOVE_FEED, k.x, k.y, k.at, k.line);
    return true;
  }

  /** 353차: G150 한 층의 I·J 거친 깎기 — 윤곽을 다 돈 가장자리 점에서 패스들을 지나 시작 구멍까지. 길은 첫 층 끝에 한 번 만든다(pocketPlan) */
  private pocketFill(k: NonNullable<Frame['pocket']>): void {
    if (k.plan === undefined) {
      k.plan = this.pocketPlan(k);
      if (!k.plan && !this.mb.overflow) this.w.add('G150 범용 포켓: I·J 거친 깎기와 K 다듬질 여유는 그리지 않고 층마다 포켓 윤곽만 그림', k.line);
    }
    if (k.plan) this.pocketRun(k, k.plan);
  }

  /** G150 한 층의 길 plan([0|1, t, s] — pocketPlan·pocketRough)을 지금 층 깊이에서 그린다. 1이면 R 평면으로 올라 옮겨 내려간다(정한 것) */
  private pocketRun(k: NonNullable<Frame['pocket']>, plan: Float64Array, fe?: { fo: readonly number[]; start: number }): void {
    const a = k.axis;
    // 446차: fe면 앞 fo.length 구간(공구 중심 고리 — pocketRough)은 그 블록의 F(NaN이면 이 층을 시작할 때의 F start — 보정 없는 길이 부프로그램을
    // 돌리기 시작할 때의 모달 F), 그 뒤(패스·구멍으로 돌아가는 길)와 끝난 뒤는 지금 F(432차 — 부프로그램의 마지막 F)
    const after = this.feed;
    for (let i = 0; i < plan.length && !this.mb.full(); i += 3) {
      const x = a ? plan[i + 2]! : plan[i + 1]!;
      const y = a ? plan[i + 1]! : plan[i + 2]!;
      if (plan[i] === 1) {
        // 곧은 길이 윤곽 밖으로 나감: R 평면으로 올라 옮겨 내려간다(정한 것)
        const c = this.progPos();
        this.pocketGo(MOVE_RAPID, c[0]!, c[1]!, k.r, k.line);
        this.pocketGo(MOVE_RAPID, x, y, k.r, k.line);
      }
      if (fe) {
        const f = i / 3 < fe.fo.length ? fe.fo[i / 3]! : after;
        this.feed = Number.isNaN(f) ? fe.start : f;
      }
      this.pocketGo(MOVE_FEED, x, y, k.at, k.line);
    }
    if (fe) this.feed = after;
  }

  /**
   * 353차 G150 I·J 거친 깎기 길(첫 층 끝에 한 번 — 층마다 깊이만 바꿔 되풀이). 첫 층에 그린 부프로그램 이동(첫 이동 = 시작 구멍 → 가장자리는 뺌)을
   * 프로그램 좌표 XY 다각형으로 되돌린다(호는 2°로 나눔). 패스 자리 t = I면 X·J면 Y, 패스 방향 s = 다른 축. 정한 것(설명서가 적지 않음):
   * 패스 자리는 윤곽의 가장 작은 t + 간격 × k(가장 큰 t 앞까지), 작은 쪽부터 오가며(첫 패스는 +s 쪽), 한 패스가 윤곽과 여러 구간으로 만나면(오목) 구간마다.
   * 다음 시작까지 곧은 길이 윤곽 안이면 이송(0), 아니면 R 평면을 거쳐(1). 끝은 시작 구멍. 기록 = [0|1, t, s].
   * 윤곽 안 판정은 그 길이 지나는 t 범위의 변만으로(쓸기 — 패스마다 모든 변을 보지 않음) sl.ts slContains(짝홀)·slLoopDist(윤곽 위).
   * 닫히지 않은 윤곽(마지막 점 ≠ 첫 이동 끝)·잘린 이동·출력 변환·회전축 감기면 null. 길은 남은 이동 한도까지만(넘으면 그리는 쪽이 이동 한도 경고)
   */
  private pocketPlan(k: NonNullable<Frame['pocket']>): Float64Array | null {
    const mb = this.mb;
    const n = mb.count;
    if (mb.overflow || this.outXf || (this.rotAxis !== null && !this.rotOff) || n - k.m0 < 2) return null;
    const a = k.axis;
    const P = mb.points;
    // 다각형 꼭짓점(프로그램 좌표 — 패스 자리 t, 패스 방향 s)
    const ts: number[] = [];
    const ss: number[] = [];
    const q = [0, 0, 0];
    const add = (x: number, y: number, z: number): void => {
      q[0] = x - this.off[0]!;
      q[1] = y - this.off[1]!;
      q[2] = z - this.off[2]!;
      if (this.xfInv) applyAffine(this.xfInv, q, q);
      const m = ts.length;
      if (m && Math.abs(q[a]! - ts[m - 1]!) < 1e-9 && Math.abs(q[1 - a]! - ss[m - 1]!) < 1e-9) return;
      ts.push(q[a]!);
      ss.push(q[1 - a]!);
    };
    const e0 = (k.m0 + 1) * 3;
    add(P[e0]!, P[e0 + 1]!, P[e0 + 2]!);
    const seg: number[] = [];
    for (let j = k.m0 + 1; j < n; j++) {
      const c = mb.arc[j]!;
      seg.length = 0;
      if (c >= 0 && mb.arcPlane[c] === 0) arcPoints(P.subarray(j * 3, j * 3 + 3), P.subarray(j * 3 + 3, j * 3 + 6), mb.arcCenter.subarray(c * 3, c * 3 + 3), 0, mb.arcSweep[c]!, Math.PI / 90, seg);
      else seg.push(P[j * 3 + 3]!, P[j * 3 + 4]!, P[j * 3 + 5]!);
      for (let h = 0; h < seg.length; h += 3) add(seg[h]!, seg[h + 1]!, seg[h + 2]!);
    }
    let m = ts.length;
    if (m < 4 || Math.hypot(ts[m - 1]! - ts[0]!, ss[m - 1]! - ss[0]!) > 1e-3) return null;
    m--;
    // 변(su·eu = s, sv·ev = t — slContains가 +s 쪽 반직선을 긋는다)
    const els: G7xEl[] = [];
    let tmin = Infinity;
    let tmax = -Infinity;
    for (let j = 0; j < m; j++) {
      const j2 = (j + 1) % m;
      els.push(g7xLine(ss[j]!, ts[j]!, ss[j2]!, ts[j2]!));
      tmin = Math.min(tmin, ts[j]!);
      tmax = Math.max(tmax, ts[j]!);
    }
    const out: number[] = [];
    const [cs, ct] = pocketPasses(els, tmin, tmax, ss[0]!, ts[0]!, k.step, (this.maxMoves - n) * 3, out);
    const hs = a ? k.x : k.y;
    const ht = a ? k.y : k.x;
    out.push(segInside(els, cs, ct, hs, ht) ? 0 : 1, ht, hs);
    return new Float64Array(out);
  }

  /**
   * 354차 G150 K 다듬질 여유의 한 층 거친 길([0|1, t, s] — pocketPlan과 같은 꼴, 층마다 깊이만 바꿔 되풀이). Haas G 코드 설명: K를 주면 마지막 패스에
   * 포켓 윤곽 안쪽을 K만큼 다듬는 패스를 마지막 Z 깊이에서 한다(바닥 다듬질은 없음) — 그래서 거친 깎기는 벽에 K를 남긴다. 부프로그램 윤곽을 미리 읽어(pocketRead)
   * 그 안에서 K 떨어진 곡선(sl.ts slOffset)을 거친 윤곽으로 한 바퀴 돌고 그 안을 I·J 패스(pocketPasses — 패스 끝이 벽에서 K)로 채운 뒤 시작 구멍으로.
   * 정한 것(설명서가 적지 않음): 안쪽 곡선은 지금 자리(처음은 첫 이동 끝 가장자리 점)에 가장 가까운 고리부터 그 가장 가까운 자리에서 시작해 부프로그램과 같은
   * 방향으로 돌고(좁은 목이 K의 두 배보다 좁아 고리가 여럿이면 고리마다), 패스 자리는 안쪽 곡선의 가장 작은 t + 간격 × k, 호는 2°로 나눈다.
   * 시작 구멍·고리 사이를 잇는 곧은 길이 윤곽 안이면 이송, 아니면 R 평면. 안쪽 곡선이 없으면(K가 포켓 폭의 절반 이상) null(벽 wall은 부르는 쪽이
   * pocketRead로 읽음 — 출력 변환·회전축 감기 중이면 읽지 않음). 430차: 반경 보정이면 fin = 공구 반지름(+ K), step 0이면 패스 없이 고리만(pocketCenter)
   */
  private pocketRough(wall: SlEl[], hx: number, hy: number, fin: number, a: number, step: number, fe?: { t: PocketTail; fo: number[] }): Float64Array | null {
    const R = slRegion([{ els: wall, pocket: true }]);
    if (R.open || !R.loops.length) return null;
    const loops = slOffset(R, fin);
    if (!loops.length) return null;
    const cw = slArea(wall) < 0;
    // 고리들의 변(su·eu = s, sv·ev = t — pocketPlan과 같게)
    const edges = (ls: readonly SlLoop[]): G7xEl[] => {
      const es: G7xEl[] = [];
      for (const l of ls) {
        const p = loopPts(l);
        for (let j = 2; j < p.length; j += 2) es.push(g7xLine(p[j - 1 - a]!, p[j - 2 + a]!, p[j + 1 - a]!, p[j + a]!));
      }
      return es;
    };
    const walls = edges([wall]);
    const out: number[] = [];
    let cx = hx;
    let cy = hy;
    let rx = wall[0]!.su;
    let ry = wall[0]!.sv;
    const left = loops.slice();
    while (left.length) {
      let bi = 0;
      let bd = Infinity;
      left.forEach((l, i) => {
        const d = slLoopDist(l, rx, ry);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      const lead = left.length === loops.length;
      const l = left.splice(bi, 1)[0]!;
      const p = loopPts(slStartNear(cw ? slReverse(l) : l, rx, ry, R.eps));
      for (let j = 0; j < p.length; j += 2) {
        const hop = j === 0 && !segInside(walls, a ? cx : cy, a ? cy : cx, p[j + 1 - a]!, p[j + a]!);
        out.push(hop ? 1 : 0, p[j + a]!, p[j + 1 - a]!);
        // 446차: 공구 중심 고리 구간마다 가운데 점에 가장 가까운 벽 요소(부프로그램 블록)의 F(p는 프로그램 X·Y 쌍 — 벽과 같은 좌표). 첫 고리로 가는 길은
        // 첫 이동(구멍 → 가장자리)의 F, 다음 고리로 가는 길은 그 고리 시작 자리의 블록(정한 것 — 보정 없는 길에는 없는 길)
        if (fe) {
          const u = j ? (p[j - 2]! + p[j]!) / 2 : p[0]!;
          const v = j ? (p[j - 1]! + p[j + 1]!) / 2 : p[1]!;
          fe.fo.push(j === 0 && lead ? fe.t.f0 : (fe.t.ef[slNearestIn(wall, u, v, 0, wall.length).i] ?? NaN));
        }
      }
      // 다음 고리는 이 고리를 다 돈 자리에서 가장 가까운 것부터
      cx = p[p.length - 2]!;
      cy = p[p.length - 1]!;
      rx = cx;
      ry = cy;
    }
    let cs = a ? cx : cy;
    let ct = a ? cy : cx;
    // 430차: step 0이면 고리만(G150 반경 보정의 I·J 없는 층·마지막 깊이 다듬질 고리)
    if (step > 0) {
      const inner = edges(loops);
      let tmin = Infinity;
      let tmax = -Infinity;
      for (const e of inner) {
        tmin = Math.min(tmin, e.sv);
        tmax = Math.max(tmax, e.sv);
      }
      [cs, ct] = pocketPasses(inner, tmin, tmax, cs, ct, step, (this.maxMoves - this.mb.count) * 3, out);
    }
    out.push(segInside(walls, cs, ct, a ? hx : hy, a ? hy : hx) ? 0 : 1, a ? hy : hx, a ? hx : hy);
    return new Float64Array(out);
  }

  /**
   * 430차: 반경 보정(G41/G42) 중 G150의 공구 중심 길 [층마다의 길, K면 마지막 깊이 다듬질 고리] — Haas G 코드 설명: D = 공구 반지름/지름 보정 번호,
   * G150 줄에 G41(또는 G42)과 D를 함께 써 부프로그램의 포켓 윤곽을 보정한다(D00이면 보정 없음). 층마다 벽에서 tr(K가 있으면 tr + K) 안쪽 고리와 그 안
   * I·J 패스(I·J 없으면 고리만), K면 마지막 깊이에서 tr 안쪽 고리 한 바퀴(pocketRough 꼴). 정한 것(설명서가 적지 않음): 패스도 보정한 경계 안(패스 끝이 벽에서 tr).
   * 보정 쪽이 윤곽 밖(G41인데 시계·G42인데 반시계 윤곽)이거나, 미리 읽지 못했거나 안쪽 곡선이 없으면(공구가 포켓보다 큼) 알리고 null(지금 그대로 — 보정 구간이 옮김)
   */
  private pocketCenter(
    wall: SlEl[] | null,
    hx: number,
    hy: number,
    tr: number,
    fin: number,
    a: number,
    step: number,
    line: number,
    t: PocketTail,
  ): [Float64Array, Float64Array | null, number[] | null, number[]] | null {
    if (wall && slArea(wall) < 0 !== (this.comp === 2)) {
      this.w.add('G150 범용 포켓: 반경 보정 쪽(G41/G42)이 포켓 윤곽 밖 — 공구 중심 길로 옮기지 않음', line);
      return null;
    }
    // 446차: 보정한 부프로그램 윤곽 고리(K 없으면 층 길, K면 다듬질 고리)는 구간마다 그 블록의 이송(셋째·넷째 값 — pocketRun) —
    // K 거친 층은 보정 없는 그림처럼 부프로그램을 돌리지 않는 길이라 G150 때 F 그대로(null)
    const lf: number[] = [];
    const ff: number[] = [];
    const layer = wall ? this.pocketRough(wall, hx, hy, tr + fin, a, step, fin > 0 ? undefined : { t, fo: lf }) : null;
    const finish = wall && layer && fin > 0 ? this.pocketRough(wall, hx, hy, tr, a, 0, { t, fo: ff }) : null;
    if (!layer || (fin > 0 && !finish)) {
      this.w.add('G150 범용 포켓: 반경 보정 중이나 공구 중심 길을 만들지 못해 패스는 프로그램 윤곽 기준으로 그림', line);
      return null;
    }
    return [layer, finish, fin > 0 ? null : lf, ff];
  }

  /**
   * 354차: G150 P 부프로그램 윤곽을 상태를 건드리지 않고 미리 읽는다(선반 profile 꼴) — 줄 start부터 M99(또는 함께 연 다음 파일·글 끝)까지, 시작 구멍 (hx, hy)에서
   * 출발해 G00·G01은 직선, G02·G03은 원호(I·J = 시작점부터 증분 중심, 또는 R — arcGeom과 같은 셈)로, 프로그램 좌표 XY 요소 열(첫 이동 = 구멍 → 가장자리는 뺌).
   * 해석기로 돌릴 윤곽과 다를 수 있는 블록(흐름·변수 대입·읽을 수 없는 블록, G00~G03·G17·G40·G90·G91·G94 밖의 G, X·Y 밖의 축 낱말, M97·M98·M198·M30·M02)이 있거나
   * G17이 아니거나 G90.1(절대 중심)이거나 닫히지 않으면(마지막 끝 ≠ 첫 이동 끝) null.
   * 432차: tail을 주면 읽어 낸 때 부프로그램을 한 번 돌린 뒤 남는 모달(이동 꼴·G90/G91·G94·마지막 F)을 담는다(pocketModal)
   */
  private pocketRead(start: number, hx: number, hy: number, tail?: PocketTail): SlEl[] | null {
    if (this.plane !== 0 || this.arcAbs) return null;
    const src = this.src;
    const b = new Block();
    let mot = this.motion;
    let abs = this.absolute;
    let motG = -1;
    let absG: boolean | null = null;
    let g94 = false;
    let feed = NaN;
    let u = hx;
    let v = hy;
    let first = true;
    const els: SlEl[] = [];
    const ef: number[] = [];
    let f0 = NaN;
    for (let i = start; i < src.lineCount && !(i > start && this.jobLines?.has(i)); i++) {
      b.reset();
      const [s0, e0] = lineRange(src, i);
      if (s0 === e0) continue;
      if (!parseFast(src.bytes, s0, e0, b, () => {})) {
        b.reset();
        try {
          parseSlow(decodeRange(src, s0, e0), b, this);
        } catch {
          return null;
        }
      }
      if (b.blockDelete && this.o.blockDelete) continue;
      if (b.ctrl || b.assigns.length || b.corner) return null;
      if (this.o.integerUnits) this.integerWords(b);
      let end = false;
      for (let k = 0; k < b.mCount; k++) {
        const m = b.m[k]!;
        if (m === 99) end = true;
        else if (m === 97 || m === 98 || m === 198 || m === 30 || m === 2) return null;
      }
      for (let k = 0; k < b.gCount; k++) {
        const g = b.g[k]!;
        if (g === 0 || g === 10 || g === 20 || g === 30) mot = motG = g;
        else if (g === 900 || g === 910) abs = absG = g === 900;
        else if (g === 940) g94 = true;
        else if (g !== 170 && g !== 400) return null;
      }
      // F는 같은 블록의 G94 뒤에 읽는다(해석기와 같은 차례 — G93이면 그대로, 아니면 단위 배율)
      if (b.has[LF]) feed = !g94 && this.feedMode === 93 ? b.val[LF]! : b.val[LF]! * this.scale;
      for (const L of [LZ, LA, LB, LC, LU, LV, LW]) if (b.has[L]) return null;
      if (b.has[LX] || b.has[LY]) {
        if (mot !== 0 && mot !== 10 && mot !== 20 && mot !== 30) return null;
        const nu = b.has[LX] ? (abs ? 0 : u) + b.val[LX]! * this.axScale[0]! : u;
        const nv = b.has[LY] ? (abs ? 0 : v) + b.val[LY]! * this.axScale[1]! : v;
        if (!first) {
          const arc = mot >= 20 ? this.pocketArc(b, mot === 30, u, v, nu, nv) : null;
          if (mot >= 20 && !arc) return null;
          if (arc) els.push(...arc);
          else if (Math.hypot(nu - u, nv - v) > 1e-9) els.push(g7xLine(u, v, nu, nv));
          while (ef.length < els.length) ef.push(feed);
        } else f0 = feed;
        first = false;
        u = nu;
        v = nv;
      }
      if (end) break;
    }
    if (!els.length || Math.hypot(u - els[0]!.su, v - els[0]!.sv) > 1e-3) return null;
    if (tail) {
      tail.mot = motG;
      tail.abs = absG;
      tail.g94 = g94;
      tail.feed = feed;
      // 446차: 요소마다 그 블록의 F와 첫 이동의 F — 공구 중심 고리가 구간마다 보정 없는 길(부프로그램을 돌림)과 같은 이송을 쓴다
      tail.ef = ef;
      tail.f0 = f0;
    }
    return els;
  }

  /** 432차: 부프로그램을 돌리지 않는 G150 공구 중심 길에 그 부프로그램이 남기는 모달(pocketRead tail)을 쓴다 — G94·F, all이면 이동 꼴과 G90/G91도 */
  private pocketModal(t: PocketTail, all: boolean): void {
    if (t.g94) this.feedMode = 94;
    if (!Number.isNaN(t.feed)) this.feed = t.feed;
    if (!all) return;
    if (t.mot >= 0) this.modalOnly(t.mot, -1);
    if (t.abs !== null) this.absolute = t.abs;
  }

  /** pocketRead의 G17 원호 하나(I·J 증분 중심 또는 R — arcGeom과 같은 셈). 완전한 원은 반원 둘로. 반지름이 0이거나 시작·끝 반지름이 다르면(나선) null */
  private pocketArc(b: Block, ccw: boolean, u: number, v: number, nu: number, nv: number): SlEl[] | null {
    const du = nu - u;
    const dv = nv - v;
    const d = Math.hypot(du, dv);
    let cu: number;
    let cv: number;
    if (b.has[LR]) {
      const rv = b.val[LR]! * this.scale;
      if (d < 1e-9) return null;
      const r = Math.max(Math.abs(rv), d / 2);
      const h = Math.sqrt(Math.max(0, r * r - (d * d) / 4));
      const side = (ccw ? 1 : -1) * (rv < 0 ? -1 : 1);
      cu = u + du / 2 - (side * h * dv) / d;
      cv = v + dv / 2 + (side * h * du) / d;
    } else {
      if (!b.has[LI] && !b.has[LJ]) return null;
      cu = u + (b.has[LI] ? b.val[LI]! * this.scale : 0);
      cv = v + (b.has[LJ] ? b.val[LJ]! * this.scale : 0);
    }
    const r0 = Math.hypot(u - cu, v - cv);
    if (r0 < 1e-9 || Math.abs(Math.hypot(nu - cu, nv - cv) - r0) > Math.max(this.tol, r0 * 1e-3)) return null;
    if (d <= Math.max(1e-7, r0 * 1e-9)) {
      // 완전한 원: 반원 둘
      const mu = 2 * cu - u;
      const mv = 2 * cv - v;
      const half = ccw ? Math.PI : -Math.PI;
      return [
        { arc: true, su: u, sv: v, eu: mu, ev: mv, cu, cv, sweep: half },
        { arc: true, su: mu, sv: mv, eu: nu, ev: nv, cu, cv, sweep: half },
      ];
    }
    let sw = Math.atan2(nv - cv, nu - cu) - Math.atan2(v - cv, u - cu);
    if (ccw) while (sw <= 0) sw += Math.PI * 2;
    else while (sw >= 0) sw -= Math.PI * 2;
    return [{ arc: true, su: u, sv: v, eu: nu, ev: nv, cu, cv, sweep: sw }];
  }

  /** G150 층 사이 이동 하나(프로그램 좌표 → 표시 좌표) */
  private pocketGo(kind: number, x: number, y: number, z: number, line: number): void {
    const t = [x, y, z];
    this.toDisplay(t, t);
    this.emit(kind, t[0]!, t[1]!, t[2]!, line, FLAG_CYCLE);
  }

  // ── 선반 ──

  /** 선반 모드의 G 코드. -1 = 선반 코드가 아님(보통 처리), 0 = 처리함, 그 밖 = 이동 모드(×10) */
  protected latheCode(g: number, blk: Block, line: number): number {
    switch (g) {
      case 70:
      case 80:
        this.xMul = g === 70 ? 0.5 : 1;
        this.updateScale();
        return 0;
      case 960:
        this.css = true;
        if (blk.has[LD]) {
          // LinuxCNC G96 D = 최고 회전수
          this.maxRpm = Math.abs(blk.val[LD]!);
          blk.has[LD] = 0;
        }
        return 0;
      case 970:
        this.css = false;
        return 0;
      case 331:
        // 524차: LinuxCNC G33.1은 선반 모드에서도 강성 탭(들어갔다 같은 길로 나옴 — 밀링 모드와 같은 길). 전에는 나사 깎기 직선으로 들어가기만 했다
        if (this.dialect === 'linuxcnc') return -1;
        return 10;
      case 320:
      case 330:
        // 나사 깎기 이동(G32·G33)은 이송 직선으로
        return 10;
    }
    const xz = blk.has[LX] || blk.has[LU] || blk.has[LZ] || blk.has[LW];
    if (!this.fanucLathe) {
      if (g === 760) {
        this.lcmd = 760;
        return 0;
      }
      if (this.dialect === 'linuxcnc' && (g === 700 || g === 710 || g === 711 || g === 712 || g === 720 || g === 721 || g === 722)) {
        // LinuxCNC G70·G71·G72(.1·.2): D는 윤곽까지 남길 거리(보정 번호가 아니다)
        this.lcmd = g;
        this.g7xD = blk.has[LD] ? blk.val[LD]! : NaN;
        blk.has[LD] = 0;
        return 0;
      }
      if (g === 700 || g === 710 || g === 720 || g === 730) {
        this.w.add(`G${g / 10}(LinuxCNC 선반 사이클)은 지원하지 않음`, line);
        return 0;
      }
      return -1;
    }
    // B·C 체계에서 바꿔 온 단순 사이클(G77/G78/G79·G20/G21/G24)은 좌표가 없어도 사이클(모달)
    const sys = this.latheSys !== 'A';
    switch (g) {
      case 900:
        // A 체계: 바깥·안지름 단순 사이클. 좌표가 없으면 절대 지령(B 체계)으로 본다
        if (xz || sys) return 900;
        this.absolute = true;
        return 0;
      case 920:
        // 나사 단순 사이클(리드 F가 있을 때). 아니면 좌표 설정(G92)으로
        return (xz && blk.has[LF]) || sys ? 920 : -1;
      case 940:
        if (xz || sys) return 940;
        this.feedMode = 94;
        return 0;
      case 980:
        this.feedMode = 94;
        return 0;
      case 990:
        this.feedMode = 95;
        return 0;
      case 500:
        if (blk.has[LS]) {
          this.maxRpm = Math.abs(blk.val[LS]!);
          blk.has[LS] = 0;
        }
        if (xz) this.lcmd = 500;
        return 0;
      case 700:
      case 710:
      case 720:
      case 730:
      case 740:
      case 750:
      case 760:
        this.lcmd = g;
        // 한 블록 꼴 G71/G72 … D(절입)는 보정 번호가 아니다
        if (blk.has[LD] && (g === 710 || g === 720)) this.roughD = this.incVal(blk, LD);
        // 566차: 한 블록 꼴 G73 … D는 패스 수(Haas 「In G73 D indicates the number of passes to remove a set amount of stock」)
        this.g73D = blk.has[LD] && g === 730 ? Math.max(1, Math.round(blk.val[LD]!)) : 0;
        this.peckD = blk.has[LD] && (g === 740 || g === 750) ? this.incVal(blk, LD) : 0;
        // 한 블록 꼴 G76 … D(첫 절입)도 같다
        this.threadD = blk.has[LD] && g === 760 ? this.incVal(blk, LD) : NaN;
        blk.has[LD] = 0;
        return 0;
    }
    return -1;
  }

  /**
   * Fanuc 선반 B·C 체계 코드(×10) → A 체계 코드(Fanuc 선반 설명서의 G 코드 표). A와 뜻이 다른 G90/G91(절대·증분)·G94/G95(분당·회전당 이송)·
   * G98/G99(고정 사이클 복귀 높이)와 C 체계의 G70/G71(inch·mm)은 여기서 처리하고 -1. B: G77→G90·G78→G92·G79→G94·G92→G50,
   * C: G20→G90·G21→G92·G24→G94·G72~G78→G70~G76·G92→G50. U·W는 A처럼 증분으로도 읽는다
   */
  protected latheSysCode(g: number): number {
    switch (g) {
      case 900:
      case 910:
        this.absolute = g === 900;
        return -1;
      case 940:
      case 950:
        this.feedMode = g === 940 ? 94 : 95;
        return -1;
      case 980:
      case 990:
        this.retractR = g === 990;
        return -1;
      case 920:
        return 500;
    }
    if (this.latheSys === 'B') return g === 770 ? 900 : g === 780 ? 920 : g === 790 ? 940 : g;
    switch (g) {
      case 200:
        return 900;
      case 210:
        return 920;
      case 240:
        return 940;
      case 700:
      case 710:
        this.blockInch = g === 700;
        this.updateScale();
        return -1;
      case 720:
      case 730:
      case 740:
      case 750:
      case 760:
      case 770:
      case 780:
        return g - 20;
    }
    return g;
  }

  /**
   * 주속 일정(G96): 가로 축 자리 a → b(표시 단위, 부호 그대로)를 가는 이동의 회전수로 this.speed를 맞춘다 — 시간이 맞는 평균
   * (회전수 = 주속 ÷ 둘레를 최고 회전수로 자름, 이동 시간 = 길이 ÷ (F × 회전수)를 이동을 따라 더한 값).
   * 524차: 전에는 평균 반지름 하나의 회전수였다. 자르지 않는 구간은 1/회전수가 반지름에 비례해 그대로 맞지만, 이동 가운데서 최고 회전수에 닿으면
   * 그 안쪽도 평균 반지름의 회전수로 셌다(G50 S2000·G96 S200·X50 → X0·F0.2가 4.14초가 아니라 3.75초)
   */
  protected cssSpeed(a: number, b: number): void {
    if (!(this.cssV > 0)) return;
    const k = ((this.displayInch ? 12 : 1000) * this.cssV) / (2 * Math.PI);
    const cap = Math.min(this.maxRpm > 0 ? this.maxRpm : 10000, k / (this.displayInch ? 0.02 : 0.5));
    // 이 반지름 안쪽은 최고 회전수: 1/회전수 = max(반지름, rc) / k
    const rc = k / cap;
    /** |반지름|이 u → v로 곧게 바뀌는 구간의 max(반지름, rc) 평균 */
    const mean = (u: number, v: number): number => {
      const lo = Math.min(u, v);
      const hi = Math.max(u, v);
      if (lo >= rc) return (lo + hi) / 2;
      if (hi <= rc) return rc;
      const f = (rc - lo) / (hi - lo);
      return f * rc + ((1 - f) * (rc + hi)) / 2;
    };
    const ua = Math.abs(a);
    const ub = Math.abs(b);
    // 가운데(0)를 지나는 이동은 두 쪽으로 나눈다
    const cross = a * b < 0;
    const m = cross ? (ua * mean(ua, 0) + ub * mean(0, ub)) / (ua + ub) : mean(ua, ub);
    if (!(this.maxRpm > 0) && k / Math.max(cross ? 0 : Math.min(ua, ub), this.displayInch ? 0.02 : 0.5) > 10000)
      this.w.add('G96 주속 일정에 최고 회전수(G50 S·G96 D·LIMS)가 없어 10000rpm으로 자름');
    this.speed = k / m;
    this.cssRpm = true;
    const log = this.cssLog;
    if (log[log.length - 2] !== this.cssV || log[log.length - 1] !== this.maxRpm) log.push(this.mb.count, this.cssV, this.maxRpm);
  }

  /** 523차: 나사 이동의 리드(표시 단위) — LinuxCNC·Mach3·Siemens는 K(빠지면 앞 K), Fanuc 계열은 F */
  private threadLead(blk: Block): number {
    if (this.dialect !== 'linuxcnc' && this.dialect !== 'mach3' && this.dialect !== 'siemens') return this.feed;
    if (blk.has[LK]) this.leadK = Math.abs(blk.val[LK]!) * this.scale;
    return this.leadK;
  }

  /** 523차: 나사 사이클의 깎는 이동(XZ) — 이송은 리드(Fanuc 계열 F, LinuxCNC G76은 P) */
  private tgo(x: number, z: number, line: number, lead = this.feed): void {
    this.lead = lead;
    this.atLead(lead, () => this.lgo(MOVE_FEED, x, z, line));
    this.lead = -1;
  }
  /** 629차: 나사 사이클의 리드(표시 단위). 나사를 깎는 길이 아니면 -1 */
  private lead = -1;
  /** 629차: 선반 사이클을 부른 자리(프로그램의 X · Z). 적은 적이 없는 축이 있으면 null */
  private turnFrom(): [number, number] | null {
    if ((this.known & 5) !== 5) return null;
    const p = this.told([this.pos[0]!, this.pos[1]!, this.pos[2]!]);
    return [p[0], p[2]];
  }
  /** 629차: 선반 사이클이 가는 길을 적는다. c = 원호의 가운데 [X, Z](표시 단위) */
  private traced(kind: number, x: number, z: number, line: number, c?: readonly [number, number]): void {
    const p = this.told([x, this.pos[1]!, z]);
    if (c) this.log!.trace(line, kind, p[0], p[2], (c[0] - this.pos[0]!) / this.scale, (c[1] - this.pos[2]!) / this.scale);
    else this.log!.trace(line, this.lead < 0 ? kind : TURN_THREAD, p[0], p[2], this.lead < 0 ? 0 : this.lead / this.scale, 0);
  }

  /** 선반 이동(XZ, Y는 그대로) */
  protected lgo(kind: number, x: number, z: number, line: number): void {
    if (this.log) this.traced(kind === MOVE_RAPID ? TURN_RAPID : TURN_FEED, x, z, line);
    if (this.css) this.cssSpeed(this.pos[0]!, x);
    this.emit(kind, x, this.pos[1]!, z, line, FLAG_CYCLE);
  }

  /** G90(바깥·안지름)·G92(나사)·G94(단면) 단순 사이클: 시작점으로 돌아오는 네 이동. R = 테이퍼 */
  protected latheBox(code: number, xt: number, zt: number, blk: Block, line: number): void {
    this.log?.turn(code, this.turnFrom(), this.xMul);
    const xs = this.pos[0]!;
    const zs = this.pos[2]!;
    // 사이클 값은 모달: 다음 블록에서 빠진 X·Z는 앞 사이클 값
    if (blk.has[LX] || blk.has[LU]) this.boxX = xt;
    else if (Number.isFinite(this.boxX)) xt = this.boxX;
    if (blk.has[LZ] || blk.has[LW]) this.boxZ = zt;
    else if (Number.isFinite(this.boxZ)) zt = this.boxZ;
    // 569차: 테이퍼 R도 stepVal(소수점 없는 `R-500`은 0.5 mm)
    const r = blk.has[LR] ? Math.sign(blk.val[LR]!) * this.stepVal(blk, LR) : 0;
    if (code === 940) {
      this.lgo(MOVE_RAPID, xs, zt + r, line);
      this.lgo(MOVE_FEED, xt, zt, line);
      this.lgo(MOVE_FEED, xt, zs, line);
      this.lgo(MOVE_RAPID, xs, zs, line);
    } else {
      this.lgo(MOVE_RAPID, xt + r, zs, line);
      if (code === 920) this.tgo(xt, zt, line);
      else this.lgo(MOVE_FEED, xt, zt, line);
      this.lgo(code === 920 ? MOVE_RAPID : MOVE_FEED, xs, zt, line);
      this.lgo(MOVE_RAPID, xs, zs, line);
    }
    this.known = 7;
  }

  /** P·Q 같은 소수점 없는 거리(최소 입력 단위 0.001 mm · 0.0001 inch) */
  protected incVal(blk: Block, L: number): number {
    const v = Math.abs(blk.val[L]!);
    return (blk.dot[L] ? v : v / (this.blockInch ? 10000 : 1000)) * this.scale;
  }

  /**
   * 568차: 선반 복합 사이클의 절입·비키기·테이퍼(G71·G72 첫 블록 U/W·R, G74·G75 R, G76 둘째 블록 R)의 크기 — 소수점 없이 100 이상이면 P·Q처럼 최소 입력 단위다
   * (100 mm를 비키는 일은 없다). 전에는 `G74 R1000`이 1000 mm를 물러났다
   */
  protected stepVal(blk: Block, L: number): number {
    const v = Math.abs(blk.val[L]!);
    return !blk.dot[L] && v >= 100 ? this.incVal(blk, L) : v * this.scale;
  }

  /** 선반 복합 사이클·좌표 설정 */
  protected latheCmd(c: number, blk: Block, line: number): void {
    if (c !== 500) this.log?.turn(c, this.turnFrom(), this.xMul);
    if (!this.fanucLathe && c >= 700 && c < 730) return this.linuxG7x(c, blk, line);
    switch (c) {
      case 500: {
        // G50 X Z: 지금 위치의 좌표를 주어진 값으로. 기계 좌표로 셈할 때(618차)와 좌표를 돌리거나 뒤집는 동안에는 G92처럼
        if (this.reach || this.xf) this.preset(blk, [0, 2]);
        else this.latheDatum(blk, line);
        return;
      }
      case 700:
        return this.g70(blk, line);
      case 710:
      case 720:
      case 730:
        return this.roughCycle(c, blk, line);
      case 740:
      case 750:
        return this.peckCycle(c, blk, line);
      case 760:
        return this.threadCycle(blk, line);
    }
  }

  /** o-코드 서브루틴 label의 몸통 줄 범위(sub 다음 줄 ~ endsub 앞 줄). 없으면 null */
  protected oSubBody(label: string): [number, number] | null {
    const list = this.buildOCodes().get(label);
    const def = list?.find((x) => x.kw === 'SUB');
    const end = def && list!.find((x) => x.line > def.line && x.kw === 'ENDSUB');
    return def && end ? [def.line + 1, end.line - 1] : null;
  }

  /**
   * LinuxCNC G70·G71·G72 윤곽: 서브루틴 몸통(줄 s~e)의 G0(G1로 봄)·G1·G2·G3을 상태를 건드리지 않고 요소로(u = Z, v = X 반지름).
   * 첫 이동의 끝이 윤곽 시작이다(사이클은 그 점까지 급속으로 간다). U·W는 증분, A·C는 그 이동 끝 모서리의 둥글리기·모따기 크기.
   * 그 밖의 낱말(이송·주축 등)과 o-코드 흐름 줄은 읽지 않는다
   */
  protected linuxProfile(s: number, e: number): { els: G7xEl[]; corners: G7xCorner[] } {
    const b = new Block();
    const bytes = this.src.bytes;
    let u = this.pos[2]!;
    let v = this.pos[0]!;
    let mot = 10;
    let abs = this.absolute;
    let first = true;
    const els: G7xEl[] = [];
    const corners: G7xCorner[] = [];
    for (let i = s; i <= e; i++) {
      b.reset();
      const [s0, e0] = lineRange(this.src, i);
      if (!parseFast(bytes, s0, e0, b, () => {})) {
        b.reset();
        try {
          parseSlow(decodeRange(this.src, s0, e0), b, this);
        } catch {
          continue;
        }
      }
      if (b.ctrl) continue;
      if (this.o.integerUnits) this.integerWords(b);
      for (let k = 0; k < b.gCount; k++) {
        const g = b.g[k]!;
        if (g === 0 || g === 10) mot = 10;
        else if (g === 20 || g === 30) mot = g;
        else if (g === 900 || g === 910) abs = g === 900;
      }
      if (!b.has[LX] && !b.has[LU] && !b.has[LZ] && !b.has[LW]) continue;
      let nv = v;
      let nu = u;
      if (b.has[LX]) nv = abs ? b.val[LX]! * this.axScale[0]! + this.off[0]! : v + b.val[LX]! * this.axScale[0]!;
      else if (b.has[LU]) nv = v + b.val[LU]! * this.axScale[0]!;
      if (b.has[LZ]) nu = abs ? b.val[LZ]! * this.axScale[2]! + this.off[2]! : u + b.val[LZ]! * this.axScale[2]!;
      else if (b.has[LW]) nu = u + b.val[LW]! * this.axScale[2]!;
      if (!first && Math.hypot(nu - u, nv - v) > 1e-9) {
        if (mot === 20 || mot === 30) {
          // G18 원호(I = X, K = Z 증분 중심, 또는 R)
          const ccw = mot === 30;
          let cu: number;
          let cv: number;
          if (b.has[LR]) {
            const R = b.val[LR]! * this.scale;
            const du = nu - u;
            const dv = nv - v;
            const d = Math.hypot(du, dv);
            const r = Math.max(Math.abs(R), d / 2);
            const h = Math.sqrt(Math.max(0, r * r - (d * d) / 4));
            const side = (ccw ? 1 : -1) * (R < 0 ? -1 : 1);
            cu = u + du / 2 - (side * h * dv) / d;
            cv = v + dv / 2 + (side * h * du) / d;
          } else {
            cu = u + (b.has[LK] ? b.val[LK]! * this.scale : 0);
            cv = v + (b.has[LI] ? b.val[LI]! * this.scale : 0);
          }
          let sw = Math.atan2(nv - cv, nu - cu) - Math.atan2(v - cv, u - cu);
          if (ccw) while (sw <= 0) sw += Math.PI * 2;
          else while (sw >= 0) sw -= Math.PI * 2;
          els.push({ arc: true, su: u, sv: v, eu: nu, ev: nv, cu, cv, sweep: sw });
        } else els.push(g7xLine(u, v, nu, nv));
        const fa = b.has[LA] ? b.val[LA]! : 0;
        const fc = b.has[LC] ? b.val[LC]! : 0;
        if (fa > 0 || fc > 0) corners.push({ at: els.length - 1, kind: fa > 0 ? 'round' : 'chamfer', size: (fa > 0 ? fa : fc) * this.scale });
      }
      first = false;
      u = nu;
      v = nv;
    }
    return { els, corners };
  }

  /**
   * LinuxCNC 선반 G70(다듬질)·G71/G72(거친 깎기 — G7x.1은 포켓을 빼고, G7x.2는 포켓만): 윤곽은 o-코드 서브루틴 Q
   * (LinuxCNC 설명서 G-code 절 "G70 Lathe finishing cycle"·"G71 G72 Lathe roughing cycles"). X·Z가 있으면 먼저 그 자리로 급속(시작점).
   * G71·G72는 윤곽에서 시작점 쪽으로 D(기본 0)만큼 떨어진 곡선까지 I(절입, 기본 1)씩 층으로 깎고 R(물러남, 기본 0.5)만큼 물러나며,
   * 끝나면 떨어진 윤곽을 따라가 그 끝에 선다. G70은 P(횟수, 기본 1)번, 차례마다 윤곽에서 (차례 - 1)(D - E)/P + E 떨어진 곡선을 따라가고
   * (마지막 차례가 E), 차례 사이에 시작점으로 급속. 그리는 꼴과 설명서가 정하지 않은 자리는 lathe-g7x.ts
   */
  protected linuxG7x(c: number, blk: Block, line: number): void {
    const name = `G${(c / 10).toFixed(c % 10 ? 1 : 0)}`;
    const finish = c === 700;
    const facing = c >= 720;
    const part = (c % 10) as 0 | 1 | 2;
    const D = Number.isNaN(this.g7xD) ? 0 : this.g7xD * this.scale;
    this.g7xD = NaN;
    const known = finish ? 'QXZDEP' : 'QXZDIR';
    const extra: string[] = [];
    for (const ch of 'ABCEHIJKLPRUVWY') if (blk.has[ch.charCodeAt(0) - A] && !known.includes(ch)) extra.push(ch);
    if (extra.length) this.w.add(`${name}: LinuxCNC 설명서에 없는 낱말 ${extra.join('·')} — 읽지 않음`, line);
    if (!blk.has[LQ]) {
      this.w.add(`${name}에 윤곽 서브루틴 번호 Q가 없음 — LinuxCNC는 오류`, line);
      return;
    }
    const q = Math.round(blk.val[LQ]!);
    const body = this.oSubBody(String(q));
    if (!body) {
      this.w.add(`${name}: 윤곽 서브루틴 o${q} sub를 찾지 못함 — LinuxCNC는 오류`, line);
      return;
    }
    if (this.plane !== 1) this.w.add(`${name}: G18(ZX) 평면이 아님 — LinuxCNC는 오류(ZX 단면으로 그림)`, line);
    if (!finish && this.comp) this.w.add(`${name}: 반경 보정(G41/G42) 중 — LinuxCNC는 오류`, line);
    if (blk.has[LX] || blk.has[LZ]) this.lgo(MOVE_RAPID, this.target(blk, 0, false), this.target(blk, 2, false), line);
    const S: [number, number] = [this.pos[2]!, this.pos[0]!];
    const prof = this.linuxProfile(body[0], body[1]);
    const cut = g7xCorners(prof.els, prof.corners);
    if (cut.failed) this.w.add(`${name}: 모서리 둥글리기·모따기(A·C)를 넣을 수 없음 — 모서리 그대로 그림`, line);
    const els = cut.els;
    if (!els.length) {
      this.w.add(`${name}: 윤곽 점이 모자람`, line);
      return;
    }
    let ext = Math.max(1, Math.abs(S[0]), Math.abs(S[1]));
    for (const e of els) ext = Math.max(ext, Math.abs(e.su), Math.abs(e.sv), Math.abs(e.eu), Math.abs(e.ev));
    const tol = 1e-7 * ext;
    // 한 방향으로만 바뀌어야 하는 축: G71 = Z(u), G72 = X(v), G70 = 둘 가운데 하나
    let m: 0 | 1 = facing ? 1 : 0;
    let sg = g7xMonotonic(els, m, tol);
    if (!sg && finish) {
      m = 1;
      sg = g7xMonotonic(els, 1, tol);
    }
    if (!sg) {
      this.w.add(`${name}: 윤곽의 ${finish ? 'Z·X' : facing ? 'X' : 'Z'}가 한 방향으로만 바뀌지 않음 — LinuxCNC는 오류(사이클을 그리지 않음)`, line);
      return;
    }
    const { side, k } = g7xSide(els, S, m);
    const dia = this.xMul !== 1;
    if (finish) {
      const E = blk.has[LE] ? blk.val[LE]! * this.scale : 0;
      const P = Math.max(1, Math.round(blk.has[LP] ? blk.val[LP]! : 1));
      if (dia && (D !== 0 || E !== 0)) this.w.add(`${name}: 지름 모드(G7)에서 D·E는 반지름 거리로 봄(설명서에 정해지지 않음)`, line);
      const mid = [this.pos[0]!, this.pos[2]!];
      const more = this.blockLoop();
      for (let pass = P; pass >= 1 && more(); pass--) {
        if (pass < P) this.lgo(MOVE_RAPID, mid[0]!, mid[1]!, line);
        this.followG7x(g7xOffset(els, ((pass - 1) * (D - E)) / P + E, k), line);
      }
    } else {
      const I = blk.has[LI] ? Math.abs(blk.val[LI]!) * this.scale : this.scale;
      const R = blk.has[LR] ? Math.abs(blk.val[LR]!) * this.scale : 0.5 * this.scale;
      if (dia) this.w.add(`${name}: 지름 모드(G7)에서 D·I·R는 반지름 거리로 봄(설명서에 정해지지 않음)`, line);
      if (!(I > 0)) this.w.add(`${name}: 절입 I가 0임 — 다듬질 윤곽만 그림`, line);
      const off = g7xOffset(els, D, k);
      const poly = g7xPolyline(off, Math.PI / 90);
      const s = (1 - m) as 0 | 1;
      const dir = -side;
      // 층마다 쌓으면서 간다: 길이 0 이동은 쌓이지 않으므로 넘침은 쌓은 결과로만 안다. 계획을 끝까지 만들지 못했으면(구간 상한) 그 뒤는 읽지 않는다
      const plan = g7xRough(
        poly.pts,
        S,
        s,
        dir,
        I,
        R,
        part,
        undefined,
        (rapid, u, v) => {
          this.lgo(rapid ? MOVE_RAPID : MOVE_FEED, v, u, line);
          return !this.mb.full();
        },
        G7X_MAX_RUNS,
      );
      if (plan.capped && !this.mb.full()) {
        this.w.add(`구간이 ${G7X_MAX_RUNS}개를 넘어 나머지는 읽지 않음`, line);
        this.hitLimit = true;
        this.mb.overflow = true;
      }
      // 층 안전장치: 그 뒤 층은 깎지 않고 다듬질 윤곽으로 간다(그대로 그리고 알린다)
      if (plan.levelCap) this.guardStop(`${name}: 층이 ${G7X_MAX_LEVELS}개를 넘어 그 뒤 층은 건너뛰고 다듬질 윤곽으로 감`, line);
      if (plan.pockets) this.w.add(`${name}: 오목한 곳(포켓)에 들어가는 차례는 설명서에 없어 위 층을 따라 내려가게 그림`, line);
      let path = off;
      if (part) {
        // G7x.1은 윤곽이 처음 다시 깊어지는 꼭짓점에서 멈추고, G7x.2는 거기서 이어 끝까지
        const ridge = g7xRidge(poly.pts, s, dir, tol);
        if (ridge >= 0) {
          this.w.add(`${name}: 멈추고 이어 깎는 자리는 설명서에 자세히 없어 윤곽이 처음 다시 깊어지는 꼭짓점으로 봄`, line);
          const el = poly.el[ridge]!;
          const [a, b] = el < 0 ? [[], off] : g7xSplit(off, el, poly.frac[ridge]!);
          path = part === 1 ? a : b;
        } else if (part === 2) path = [];
      }
      this.followG7x(path, line);
    }
    this.known = 7;
  }

  /** G70·G71·G72 윤곽 따라가기: 시작까지 급속, 직선은 이송, 원호는 G18 원호로 */
  protected followG7x(els: readonly G7xEl[], line: number): void {
    if (!els.length) return;
    this.lgo(MOVE_RAPID, els[0]!.sv, els[0]!.su, line);
    for (const e of els) {
      if (!e.arc) {
        this.lgo(MOVE_FEED, e.ev, e.eu, line);
        continue;
      }
      if (this.log) this.traced(e.sweep > 0 ? TURN_CCW : TURN_CW, e.ev, e.eu, line, [e.cv, e.cu]);
      if (this.css) this.cssSpeed(this.pos[0]!, e.ev);
      this.emitArc(1, [e.cv, this.pos[1]!, e.cu], e.sweep, e.ev, this.pos[1]!, e.eu, line, FLAG_CYCLE);
    }
  }

  /** N 번호 P·Q로 윤곽 줄 범위 */
  protected profileRange(blk: Block, line: number, what: string): [number, number] | null {
    if (!blk.has[LP] || !blk.has[LQ]) {
      this.w.add(`${what}에 윤곽 범위 P·Q가 없음`, line);
      return null;
    }
    const ns = Math.round(blk.val[LP]!);
    const nf = Math.round(blk.val[LQ]!);
    const s = this.findN(ns);
    const e = this.findN(nf);
    if (s < 0 || e < 0 || e < s) {
      this.w.add(`${what}: 윤곽 N${ns}~N${nf}을(를) 찾지 못함`, line);
      return null;
    }
    return [s, e];
  }

  /**
   * G70 P Q: 윤곽 블록을 그대로 실행하고 시작점으로 돌아온다. 범위 실행은 호출 단을 하나 쓰므로 부프로그램이 호출 한도(MAX_CALL_DEPTH —
   * 이 해석기의 안전장치, 실제 컨트롤러의 겹 한도는 훨씬 작다)까지 겹쳤거나 G70이 제 범위 안에서 다시 불리면 그 줄에 알리고 건너뛴다(읽기는 이어 간다)
   */
  protected g70(blk: Block, line: number): void {
    const r = this.profileRange(blk, line, 'G70');
    if (!r) return;
    if (this.stack.length >= MAX_CALL_DEPTH) {
      this.w.add('G70: 부프로그램 호출이 너무 깊어 다듬질을 건너뜀', line);
      return;
    }
    const f = this.stack[this.stack.length - 1]!;
    this.stack.push({
      kind: 'm97',
      ret: line + 1,
      start: r[0],
      reps: 1,
      locals: f.locals,
      named: f.named,
      endLine: r[1],
      back: [this.pos[0]!, this.pos[1]!, this.pos[2]!],
      backLine: line,
    });
    this.rangeEnd = r[1];
    this.pc = r[0];
  }

  /** 줄 범위 실행(G70)이 끝남 */
  protected endRange(): void {
    const f = this.stack[this.stack.length - 1]!;
    if (f.endLine === undefined) {
      this.rangeEnd = -1;
      return;
    }
    this.stack.pop();
    this.pc = f.ret;
    this.rangeEnd = this.stack[this.stack.length - 1]?.endLine ?? -1;
    if (f.back) {
      const b = f.back;
      const ln = f.backLine ?? 0;
      this.lgo(MOVE_RAPID, b[0], this.pos[2]!, ln);
      this.lgo(MOVE_RAPID, b[0], b[2], ln);
    }
  }

  /**
   * 윤곽 블록(줄 s~e)을 상태를 건드리지 않고 읽어 XZ 점열(표시 좌표, X = 반지름)로. 원호는 5도로 나눈다.
   * first를 주면 첫 블록(줄 s — 윤곽 시작 블록 ns)에 X(U)·Z(W)가 있는지 적는다(Fanuc G71·G72 I형·II형 고르기, 43차).
   * 629차: 펼치려고 돈 차례를 적을 때는 원호를 TRACE(mm) 안에서 나누고, 윤곽의 요소를 shape에 담는다(여유만큼 옮긴 윤곽을 원호 그대로 따라가게). 5도로 나눈 선분은 반지름 50에서 0.048 mm 안으로 든다
   */
  protected profile(s: number, e: number, first?: { x: boolean; z: boolean; feed: boolean }, shape?: G7xEl[]): number[] {
    const fine = (r: number): number => (this.log && r > 0 ? Math.min(Math.PI / 36, 2 * Math.acos(Math.max(0, 1 - TRACE / (this.displayInch ? 25.4 : 1) / r))) : Math.PI / 36);
    const b = new Block();
    const bytes = this.src.bytes;
    let x = this.pos[0]!;
    let z = this.pos[2]!;
    let mot = this.motion < 900 ? this.motion : 0;
    let abs = this.absolute;
    const pts: number[] = [];
    // 522차: 모서리 낱말(`,R`·`R`·`C` 등 — cornerOf)이 있으면 요소로 모아 다듬은 뒤 점열로. 없으면 전과 같은 점열
    const els: G7xEl[] = [];
    const corners: (G7xCorner & { label: string; line: number })[] = [];
    for (let i = s; i <= e; i++) {
      b.reset();
      const [s0, e0] = lineRange(this.src, i);
      if (!parseFast(bytes, s0, e0, b, () => {})) {
        b.reset();
        try {
          parseSlow(decodeRange(this.src, s0, e0), b, this);
        } catch {
          continue;
        }
      }
      // 윤곽 블록도 소수점 없는 값을 최소 입력 단위로(켰을 때만 — 끄면 세기는 실행할 때 한다)
      if (this.o.integerUnits) this.integerWords(b);
      for (let k = 0; k < b.gCount; k++) {
        const g = b.g[k]!;
        if (g === 0 || g === 10 || g === 20 || g === 30) mot = g;
        else if ((!this.fanucLathe || this.latheSys !== 'A') && (g === 900 || g === 910)) abs = g === 900;
      }
      const hx = b.has[LX] || (this.fanucLathe && b.has[LU]);
      const hz = b.has[LZ] || (this.fanucLathe && b.has[LW]);
      if (first && i === s) {
        first.x = !!hx;
        first.z = !!hz;
        first.feed = mot !== 0;
      }
      if (!hx && !hz) continue;
      const started = pts.length > 0;
      let nx = x;
      let nz = z;
      if (b.has[LX]) nx = abs ? b.val[LX]! * this.axScale[0]! + this.off[0]! : x + b.val[LX]! * this.axScale[0]!;
      else if (this.fanucLathe && b.has[LU]) nx = x + b.val[LU]! * this.axScale[0]!;
      if (b.has[LZ]) nz = abs ? b.val[LZ]! * this.axScale[2]! + this.off[2]! : z + b.val[LZ]! * this.axScale[2]!;
      else if (this.fanucLathe && b.has[LW]) nz = z + b.val[LW]! * this.axScale[2]!;
      if (mot === 20 || mot === 30) {
        // G18: 평면 축 (Z, X)
        const ccw = mot === 30;
        let cu: number;
        let cv: number;
        if (b.has[LR]) {
          const R = b.val[LR]! * this.scale;
          const du = nz - z;
          const dv = nx - x;
          const d = Math.hypot(du, dv);
          const r = Math.max(Math.abs(R), d / 2);
          const h = Math.sqrt(Math.max(0, r * r - (d * d) / 4));
          const side = (ccw ? 1 : -1) * (R < 0 ? -1 : 1);
          cu = d > 0 ? z + du / 2 - (side * h * dv) / d : z;
          cv = d > 0 ? x + dv / 2 + (side * h * du) / d : x;
        } else {
          cu = z + (b.has[LK] ? b.val[LK]! * this.scale : 0);
          cv = x + (b.has[LI] ? b.val[LI]! * this.scale : 0);
        }
        let sw = Math.atan2(nx - cv, nz - cu) - Math.atan2(x - cv, z - cu);
        if (ccw) while (sw <= 0) sw += Math.PI * 2;
        else while (sw >= 0) sw -= Math.PI * 2;
        const tmp: number[] = [];
        arcPoints([x, 0, z], [nx, 0, nz], [cv, 0, cu], 1, sw, fine(Math.hypot(x - cv, z - cu)), tmp);
        for (let k = 0; k < tmp.length; k += 3) pts.push(tmp[k]!, tmp[k + 2]!);
        if (started) els.push({ arc: true, su: z, sv: x, eu: nz, ev: nx, cu, cv, sweep: sw });
      } else {
        pts.push(nx, nz);
        if (started) els.push(g7xLine(z, x, nz, nx));
      }
      const cn = started ? this.cornerOf(b, mot) : null;
      if (cn) corners.push({ at: els.length - 1, kind: cn.kind, size: cn.size, label: cn.label, line: i });
      x = nx;
      z = nz;
    }
    if (!corners.length) {
      for (const q of els) shape?.push(q);
      return pts;
    }
    const last = corners[corners.length - 1]!;
    if (last.at === els.length - 1) {
      corners.pop();
      this.w.add(`${last.label}: 뒤 요소가 직선·원호 이송이 아닌 모서리는 그대로 그림`, last.line);
    }
    const cut = g7xCorners(els, corners);
    if (cut.failed) this.w.add(`${corners[0]!.label}: 값이 앞뒤 요소보다 커서 모서리 그대로 그림`, corners[0]!.line);
    for (const q of cut.els) shape?.push(q);
    const poly = g7xPolyline(cut.els, fine(cut.els.reduce((r, q) => (q.arc ? Math.max(r, Math.hypot(q.su - q.cu, q.sv - q.cv)) : r), 0))).pts;
    const out = pts.slice(0, 2);
    for (let k = 2; k < poly.length; k += 2) out.push(poly[k + 1]!, poly[k]!);
    return out;
  }

  /**
   * G71(바깥·안지름 거친 깎기, Z 방향 절삭)·G72(단면 거친 깎기, X 방향 절삭)·G73(형상 반복).
   * 첫 블록(G71 U R · G72 W R · G73 U W R)은 절입·물러남을 정하고, P·Q가 있는 블록이 윤곽(다듬질 여유 U·W만큼 옮김)을 따라 깎는다.
   * 끝나면 시작점으로 돌아오고 윤곽 블록 다음 줄부터 이어 읽는다.
   */
  protected roughCycle(code: number, blk: Block, line: number): void {
    const name = `G${code / 10}`;
    if (!blk.has[LP] || !blk.has[LQ]) {
      // 첫 블록
      if (code === 730) {
        this.g73 = [blk.has[LU] ? blk.val[LU]! * this.scale : this.g73[0], blk.has[LW] ? blk.val[LW]! * this.scale : this.g73[1], blk.has[LR] ? Math.max(1, Math.round(blk.val[LR]!)) : this.g73[2]];
      } else {
        const dL = code === 710 ? LU : LW;
        if (blk.has[dL]) this.roughD = this.stepVal(blk, dL);
        if (blk.has[LR]) this.roughE = this.stepVal(blk, LR);
      }
      return;
    }
    const r = this.profileRange(blk, line, name);
    if (!r) return;
    const first = { x: false, z: false, feed: false };
    const shape: G7xEl[] = [];
    const prof = this.profile(r[0], r[1], first, shape);
    if (prof.length < 4) {
      this.w.add(`${name}: 윤곽 점이 모자람`, line);
      return;
    }
    // 다듬질 여유: U는 지름 값(X), W는 Z
    const du = blk.has[LU] ? (blk.val[LU]! * this.scale) / 2 : 0;
    const dw = blk.has[LW] ? blk.val[LW]! * this.scale : 0;
    const sh = prof.map((v, i) => (i % 2 === 0 ? v + du : v + dw));
    const xs = this.pos[0]!;
    const zs = this.pos[2]!;
    const n = sh.length / 2;
    const F = MOVE_FEED;
    const R = MOVE_RAPID;
    const back = (): void => {
      this.lgo(R, xs, this.pos[2]!, line);
      this.lgo(R, xs, zs, line);
    };
    const follow = (ox: number, oz: number): void => {
      if (this.log && shape.some((q) => q.arc)) return this.followG7x(shape.map((q) => ({ ...q, su: q.su + dw + oz, eu: q.eu + dw + oz, cu: q.cu + dw + oz, sv: q.sv + du + ox, ev: q.ev + du + ox, cv: q.cv + du + ox })), line);
      this.lgo(R, sh[0]! + ox, sh[1]! + oz, line);
      for (let k = 1; k < n; k++) this.lgo(F, sh[k * 2]! + ox, sh[k * 2 + 1]! + oz, line);
    };
    if (code === 730) {
      // 566차: 한 블록 꼴은 I·K가 첫 패스에서 마지막 패스까지의 X(반지름)·Z 거리, D가 패스 수 — 전에는 셋 다 말없이 버려 다듬질 윤곽만 한 번 그렸다.
      // I·K의 뜻은 두 블록 꼴 첫 블록의 U·W와 같게 정함(566차 — 원칙: 같은 사이클의 두 꼴은 같은 그림. Haas 설명서의 I·K 글은 읽지 못함)
      const val = (L: number): number => (blk.has[L] ? blk.val[L]! * this.scale : 0);
      const [ri, rk, nd] = this.g73D ? [val(LI), val(LK), this.g73D] : this.g73;
      const more = this.blockLoop();
      for (let k = 1; k <= nd && more(); k++) {
        const f = nd > 1 ? (nd - k) / (nd - 1) : 0;
        follow(ri * f, rk * f);
        back();
      }
    } else {
      const d = this.roughD;
      const e = this.roughE;
      // II형(43차 — FANUC Series 0i-F 선반 조작 설명서 B-64604EN-1/01 4.2.1절 55쪽·4.2.2절 69쪽): 윤곽 첫 블록(ns)에 두 축 X(U)·Z(W)를 지령하면 II형
      // (움직이지 않는 축은 W0·U0), 한 축만이면 I형(지금까지의 그림). II형 윤곽은 절삭 축(G71 = Z, G72 = X)으로 한 방향으로만 바뀌어야 하고(54·68쪽 —
      // 아니면 알람), 단계 축으로는 오목해도(포켓) 된다. 점열은 [u = Z, v = X] 짝으로 바꿔 g71Type2(lathe-g7x.ts)에 준다
      const type2 = first.x && first.z;
      const ax = code === 710 ? 'X' : 'Z';
      let pts: number[] = [];
      if (type2) {
        pts = new Array<number>(sh.length);
        let ext = Math.max(1, Math.abs(xs), Math.abs(zs));
        for (let k = 0; k < n; k++) {
          pts[k * 2] = sh[k * 2 + 1]!;
          pts[k * 2 + 1] = sh[k * 2]!;
          ext = Math.max(ext, Math.abs(sh[k * 2]!), Math.abs(sh[k * 2 + 1]!));
        }
        if (!polyMonotonic(pts, code === 710 ? 0 : 1, 1e-7 * ext)) {
          this.w.add(`${name}: II형 윤곽의 ${code === 710 ? 'Z' : 'X'}가 한 방향으로만 바뀌지 않음(알람 ${code === 710 ? 'PS0064' : 'PS0329'}) — 그리지 않음`, line);
          if (r[1] >= line && r[0] > line) this.pc = r[1] + 1;
          return;
        }
      }
      if (!(d > 0)) {
        this.w.add(`${name}: 절입 깊이(첫 블록 ${code === 710 ? 'U' : 'W'})가 없어 다듬질 윤곽만 그림`, line);
      } else if (type2) {
        // 단계 축 s(G71 = X → v, G72 = Z → u), 시작점에서 윤곽 시작(A')으로 가는 단계 방향 — I형과 같은 셈
        const s = code === 710 ? 1 : 0;
        // 층은 I형과 같이 다듬질 여유만큼 옮긴 점에서 잰다(566차)
        const S: [number, number] = [zs + dw, xs + du];
        const dir = Math.sign(pts[s]! - S[s]) || -1;
        const plan = g71Type2(pts, S, s, dir, d, e, LATHE_LAYER_MAX, (rapid, u, v) => {
          this.lgo(rapid ? R : F, v, u, line);
          return !this.mb.full();
        });
        if (plan.capped && !this.mb.full()) {
          this.w.add(`구간이 ${G7X_MAX_RUNS}개를 넘어 나머지는 읽지 않음`, line);
          this.hitLimit = true;
          this.mb.overflow = true;
        }
        if (plan.levelCap) this.guardStop(`${name}: 층이 ${LATHE_LAYER_MAX}개를 넘어 그 뒤 층은 건너뛰고 다듬질 윤곽으로 감`, line);
        this.w.add(`${name}: 윤곽 첫 블록에 X·Z가 있어 II형으로 그림 — 층 끝에서 윤곽을 따라 앞 층 높이까지 깎고 ${ax}로 물러나는 길은 설명서 그림으로 정함`, line);
        if (plan.pockets) {
          this.w.add(`${name}: II형 포켓에 들어가는 길은 설명서에 그림으로만 있어 위 층에서 곧게 내려가게 그림`, line);
          // 설명서 4.2.1절 60쪽 주의 2: 포켓이 있으면 Z 다듬질 여유는 보통 0(아니면 한쪽 벽을 팔 수 있음)
          if (code === 710 && dw !== 0) this.w.add(`${name}: II형 포켓이 있는데 Z 다듬질 여유 W가 0이 아님 — 설명서는 한쪽 벽을 팔 수 있다고 함`, line);
        }
      } else {
        // 단계 축 s(G71 = X, G72 = Z)와 절삭 축 c
        const si = code === 710 ? 0 : 1;
        const ci = 1 - si;
        // 566차: 층은 시작점 A가 아니라 다듬질 여유(ΔU/2, ΔW)만큼 옮긴 A'에서 잰다 — GSK 988TA 설명서(Fanuc 호환) 95쪽 「Rapidly traverses to A' from A point, the travel in X
        // direction is Δu/2, and the travel in Z direction is Δw」. 전에는 A에서 재서 U0.4면 층마다 지름이 0.4 작았다(X42·U1.0(절입)·U0.4 → 첫 층 Ø40이 아니라 Ø40.4).
        // 절입 이동은 ns 블록을 따라 G0이면 급속, G1이면 이송(같은 쪽)
        const start = [xs + du, zs + dw];
        const sv = start[si]!;
        const cv0 = start[ci]!;
        const A = [sh[0]!, sh[1]!];
        const dir = Math.sign(A[si]! - sv) || -1;
        const at = (sVal: number, cVal: number): [number, number] => (si === 0 ? [sVal, cVal] : [cVal, sVal]);
        const infeed = first.feed ? F : R;
        if ((du || dw) && dir * (sv + dir * d - A[si]!) < -1e-9) this.lgo(R, start[0]!, start[1]!, line);
        for (let k = 1; k <= LATHE_LAYER_MAX; k++) {
          const lev = sv + dir * k * d;
          if (dir * (lev - A[si]!) >= -1e-9) break;
          // 윤곽과 만나는 절삭 끝
          let cEnd = sh[(n - 1) * 2 + ci]!;
          for (let j = 0; j + 1 < n; j++) {
            const ps = sh[j * 2 + si]!;
            const qs = sh[(j + 1) * 2 + si]!;
            if ((ps - lev) * (qs - lev) <= 0 && ps !== qs) {
              cEnd = sh[j * 2 + ci]! + ((lev - ps) / (qs - ps)) * (sh[(j + 1) * 2 + ci]! - sh[j * 2 + ci]!);
              break;
            }
          }
          // 629차: 펼치려고 읽을 때는 원호를 나누지 않고 꼭 맞는 끝(원호를 스치는 층은 나눈 선분에서 멀리 어긋난다)
          const exact = this.log && g7xCross(shape, si ? 0 : 1, lev - (si ? dw : du));
          if (typeof exact === 'number') cEnd = exact + (si ? du : dw);
          const bk = Math.sign(cv0 - cEnd) || 1;
          let p = at(lev, cv0);
          this.lgo(infeed, p[0], p[1], line);
          p = at(lev, cEnd);
          this.lgo(F, p[0], p[1], line);
          p = at(lev - dir * e, cEnd + bk * e);
          this.lgo(F, p[0], p[1], line);
          p = at(lev - dir * e, cv0);
          this.lgo(R, p[0], p[1], line);
        }
        // 안전장치: 층이 더 남았으면 그 뒤 층은 건너뛰고 다듬질 윤곽으로 간다(그대로 그리고 알린다). 층은 k마다 단조라 다음 층 하나만 본다
        if (dir * (sv + dir * (LATHE_LAYER_MAX + 1) * d - A[si]!) < -1e-9) this.guardStop(`${name}: 층이 ${LATHE_LAYER_MAX}개를 넘어 그 뒤 층은 건너뛰고 다듬질 윤곽으로 감`, line);
      }
      follow(0, 0);
      back();
    }
    this.known = 7;
    // 윤곽 블록은 건너뛴다(사이클 뒤 Q 블록 다음부터)
    if (r[1] >= line && r[0] > line) this.pc = r[1] + 1;
  }

  /**
   * G74(Z 방향 쪼아 드릴·정면 홈)·G75(X 방향 홈). 두 블록 꼴: 첫 블록 R = 물러남, 둘째 블록 X(U) Z(W) P(X 쪽 양, 반지름) Q(Z 쪽 양) R(바닥에서 비키는 양).
   * 한 블록 꼴(Haas·Fanuc 10/11): X Z I(= P) K(= Q) D(= 둘째 블록 R). 566차까지는 I·K·D를 말없이 버려 끝 자리 한 곳만 한 번에 깎았다.
   * 물러남은 두 블록 꼴이면 적은 R(없으면 물러나지 않음), 한 블록 꼴이면 기계 설정(Haas Setting 22)이라 G73과 같은 틈.
   * 바닥 비키기는 쪼는 축 끝에서 옮겨 가는 쪽의 반대로 급속(옮기는 축을 적지 않았으면 음의 쪽), 비킨 채 처음 높이로 — GSK 988TA 설명서(Fanuc 호환) 111·113~115쪽
   */
  protected peckCycle(code: number, blk: Block, line: number): void {
    const hasT = blk.has[LX] || blk.has[LU] || blk.has[LZ] || blk.has[LW];
    if (!hasT) {
      if (blk.has[LR]) this.peckE = this.stepVal(blk, LR);
      return;
    }
    const t = this.targets(blk, false);
    const xs = this.pos[0]!;
    const zs = this.pos[2]!;
    const xt = t[0]!;
    const zt = t[2]!;
    const one = !blk.has[LP] && !blk.has[LQ] && !!(blk.has[LI] || blk.has[LK]);
    const pL = one ? LI : LP;
    const qL = one ? LK : LQ;
    const pD = blk.has[pL] ? this.incVal(blk, pL) : 0;
    const qD = blk.has[qL] ? this.incVal(blk, qL) : 0;
    const e = one ? this.peckE || this.peck : this.peckE;
    const relief = one ? this.peckD : blk.has[LR] ? this.stepVal(blk, LR) : 0;
    // 쪼는 축(G74 = Z, G75 = X)과 옮기는 축
    const zPeck = code === 740;
    const step = zPeck ? qD : pD;
    const shift = zPeck ? pD : qD;
    const s0 = zPeck ? zs : xs;
    const s1 = zPeck ? zt : xt;
    const m0 = zPeck ? xs : zs;
    const m1 = zPeck ? xt : zt;
    const at = (peck: number, move: number): [number, number] => (zPeck ? [move, peck] : [peck, move]);
    const dir = Math.sign(s1 - s0) || -1;
    const aside = relief * (m1 < m0 ? 1 : -1);
    /** 옮긴 자리 mv 하나를 쫀다 */
    const peckAt = (mv: number): void => {
      let p = at(s0, mv);
      this.lgo(MOVE_RAPID, p[0], p[1], line);
      let d = s0;
      let guard = 0;
      while (dir * (s1 - d) > 1e-9 && guard++ < PECK_MAX) {
        const next = step > 0 ? (dir > 0 ? Math.min(s1, d + step) : Math.max(s1, d - step)) : s1;
        p = at(next, mv);
        this.lgo(MOVE_FEED, p[0], p[1], line);
        if (next !== s1 && e > 0) {
          p = at(next - dir * e, mv);
          this.lgo(MOVE_RAPID, p[0], p[1], line);
        }
        d = next;
      }
      // 안전장치에 닿아 끝 앞에서 멈췄다(그 자리에서 시작 쪽으로 물러나는 그대로 그린다)
      if (dir * (s1 - d) > 1e-9) this.guardStop(`G${code / 10}: 쪼기가 ${PECK_MAX}번을 넘어 바닥에 닿기 전에 멈춤`, line);
      else if (aside) {
        mv += aside;
        p = at(s1, mv);
        this.lgo(MOVE_RAPID, p[0], p[1], line);
      }
      p = at(s0, mv);
      this.lgo(MOVE_RAPID, p[0], p[1], line);
    };
    if (shift > 0 && Math.abs(m1 - m0) > 1e-9) {
      // 옮기는 양이 아주 작으면 자리가 매우 많다(좌표에 더해도 값이 안 바뀌면 끝나지 않는다) — 자리를 모아 두지 않고 쪼면서 한도를 본다.
      // 첫 자리는 지금 자리라 그리로 옮기는 급속이 길이 0이다: 반복 문지기는 둘째 자리부터 센다(쪼는 길이가 0이면 첫 자리가 이동을 하나도
      // 만들지 않아, 첫 자리부터 세면 한도보다 하나 적게 쌓고 멈췄다)
      const sg = Math.sign(m1 - m0);
      peckAt(m0);
      let last = m0;
      const more = this.blockLoop();
      for (let v = m0 + sg * shift; sg * (v - m1) < 1e-9 && more(); v += sg * shift) {
        peckAt(v);
        last = v;
      }
      if (Math.abs(last - m1) > 1e-9) peckAt(m1);
    } else peckAt(m1);
    const home = at(s0, m0);
    this.lgo(MOVE_RAPID, home[0], home[1], line);
    this.known = 7;
  }

  /** G76 나사 사이클: 깊이를 나눠 여러 번 깎는다(Fanuc 두 블록 꼴, Haas·Fanuc 10/11 한 블록 꼴(351차), LinuxCNC P·Z·I·J·K 꼴) */
  protected threadCycle(blk: Block, line: number): void {
    const xs = this.pos[0]!;
    const zs = this.pos[2]!;
    const depths: number[] = [];
    // 절입 수 안전장치(THREAD_PASS_MAX)에 닿았는지 — 아주 작은 첫 절입이면 나사 높이에 닿기 전에 멈춘다
    let passCap = false;
    // 절입이 끝난 뒤 같은 깊이로 되풀이하는 다듬질 횟수(Fanuc 첫 블록 P의 m)
    let again = 0;
    let xt: number;
    let zt: number;
    let taper = 0;
    let sg = 1;
    let k = 0;
    if (!this.fanucLathe) {
      if (!blk.has[LZ]) {
        this.w.add('G76에 끝 Z가 없음', line);
        return;
      }
      return this.linuxThread(blk, line, xs, zs);
    } else {
      const hasT = blk.has[LX] || blk.has[LU] || blk.has[LZ] || blk.has[LW];
      if (!hasT) {
        // 첫 블록: P(다듬질 횟수 m·모따기 r·공구 끝 각 a 두 자리씩) Q(최소 절입) R(다듬질 여유)
        if (blk.has[LP]) {
          const p = Math.round(Math.abs(blk.val[LP]!));
          this.thread.m = Math.max(1, Math.floor(p / 10000));
          this.thread.r = (Math.floor(p / 100) % 100) / 10;
          this.thread.a = p % 100;
        }
        if (blk.has[LQ]) this.thread.dmin = this.incVal(blk, LQ);
        // 568차: 소수점 없는 R도 Q처럼 최소 입력 단위(R50 = 0.05) — 전에는 50 mm로 읽어 거친 절입이 모두 사라지고 끝 깊이를 한 번에 깎았다
        if (blk.has[LR]) this.thread.d = this.incVal(blk, LR);
        return;
      }
      // 한 블록 꼴(Haas·Fanuc 10/11): 좌표 블록에 K(나사 높이)나 D(첫 절입) — 두 블록 꼴 둘째 블록은 K·D를 쓰지 않는다
      if (blk.has[LK] || Number.isFinite(this.threadD)) return this.oneBlockThread(blk, line, xs, zs);
      const t = this.targets(blk, false);
      xt = t[0]!;
      zt = t[2]!;
      taper = blk.has[LR] ? Math.sign(blk.val[LR]!) * this.stepVal(blk, LR) : 0;
      k = blk.has[LP] ? this.incVal(blk, LP) : 0;
      const d1 = blk.has[LQ] ? this.incVal(blk, LQ) : k;
      sg = xt < xs ? 1 : -1; // 바깥나사면 산(xt + k)에서 안쪽으로
      // 566차: 거친 절입은 k − d(첫 블록 R = 다듬질 여유)까지, 그 뒤 k에서 다듬질 m번(첫 번째가 d를 깎고 나머지는 0) — GSK 988TA 설명서(Fanuc 호환) 124~126쪽. n번째 깊이는
      // Δd√n이고 앞 깊이에서 는 양이 Δdmin보다 작으면 Δdmin. 전에는 k까지 거칠게 깎아 여유가 없었고, Δdmin을 n번째 절입의 하한이 아니라 깊이 Δdmin × n의 하한으로 봐
      // 절입이 거의 줄지 않는 끝 쪽의 횟수가 많았다(k 2·Δd 0.5·Δdmin 0.1 → 16번이 아니라 14번)
      const kr = Math.max(0, k - this.thread.d);
      let d = 0;
      for (let n = 1; n <= THREAD_PASS_MAX && d1 > 0 && d < kr; n++) {
        d = Math.min(kr, Math.max(d1 * Math.sqrt(n), n > 1 ? d + this.thread.dmin : 0));
        depths.push(d);
      }
      passCap = depths.length >= THREAD_PASS_MAX && d < kr;
      // 여유가 0이면 마지막 거친 절입이 첫 다듬질이다(결정 566차 — 기계의 매개변수 5141은 글에 없다)
      again = this.thread.d > 0 ? this.thread.m : Math.max(0, this.thread.m - 1);
      if (!depths.length && !again) depths.push(k);
    }
    // 566차: 첫 블록 P 가운데 두 자리(0.1 × 리드)는 나사 빠짐 폭 — 끝 Z 앞 그만큼에서 나사를 깎으며 물러나 끝 Z에서 끝난다(같은 설명서). 45°는 정한 것. 전에는 읽지 않아
    // 끝 Z까지 골 깊이로 깎았다
    const len = Math.abs(zt - zs);
    const out = Math.min(this.thread.r * this.feed, len);
    // 568차: 첫 블록 P 끝 두 자리 = 공구 끝 각 a — 한쪽 날로 깎게 깊이 d의 절입은 시작 Z에서 깎는 방향으로 d × tan(a/2)만큼 가서 시작한다(깊이 0이 시작 Z; GSK 988TA
    // 설명서(Fanuc 호환) 125·128쪽 — a = 0이면 X로만, 아니면 X·Z로 함께 들어감). 테이퍼면 시작 X도 같은 빗면 위. 전에는 각을 버려 모든 절입이 같은 Z에서 곧게 들어갔다
    const lean = Math.tan((Math.min(this.thread.a, 99) * Math.PI) / 360);
    const pass = (d: number): void => {
      const x = xt + sg * (k - d);
      const off = Math.min(d * lean, len - out);
      this.lgo(MOVE_RAPID, x + (len > 0 ? taper * (1 - off / len) : taper), zs + (zt < zs ? -off : off), line);
      if (out > 0) {
        const x1 = x + (taper * out) / len;
        this.tgo(x1, zt + (zt < zs ? out : -out), line);
        this.tgo(sg > 0 ? Math.min(xs, x1 + out) : Math.max(xs, x1 - out), zt, line);
      } else this.tgo(x, zt, line);
      this.lgo(MOVE_RAPID, xs, zt, line);
      this.lgo(MOVE_RAPID, xs, zs, line);
    };
    for (const d of depths) pass(d);
    if (passCap) this.guardStop(`G76: 나사 절입이 ${THREAD_PASS_MAX}번을 넘어 그 뒤 절입은 건너뜀`, line);
    const more = this.blockLoop();
    for (let m = 0; m < again && more(); m++) pass(k);
    this.known = 7;
  }

  /**
   * 한 블록 꼴 G76(Haas 선반 G 코드 설명·Fanuc 10/11 테이프 꼴 — 351차): X·Z = 골 끝, K = 나사 높이(반지름), D = 첫 절입,
   * I = 테이퍼(두 블록 꼴 R과 같은 꼴 — 시작 반지름 − 끝 반지름), A = 공구 끝 각(0~120),
   * P = 절입 방식(1 한 날·같은 넓이 — 없으면 1, 2 두 날·같은 넓이, 3 한 날·같은 깊이, 4 두 날·같은 깊이).
   * 같은 넓이는 n번째 깊이 D·√n, 같은 깊이는 D·n(K에서 멈춤). 소수점 없는 K·D는 최소 입력 단위(두 블록 꼴 P·Q와 같게).
   * 한 날은 패스 시작 Z를 (깊이 − K) × tan(A/2)만큼 깎는 방향으로 옮기고(LinuxCNC Q와 같은 기준 — 나사 높이 패스가 시작 Z, 정한 것),
   * 두 날은 패스마다 옮기는 쪽을 번갈아(정한 것). 기계 설정(다듬질 여유·모따기·최소 절입)과 Q(시작 각)는 보지 않는다. 끝나면 시작점으로
   */
  protected oneBlockThread(blk: Block, line: number, xs: number, zs: number): void {
    const t = this.targets(blk, false);
    const xt = t[0]!;
    const zt = t[2]!;
    const k = blk.has[LK] ? this.incVal(blk, LK) : 0;
    const d1 = Number.isFinite(this.threadD) ? this.threadD : k;
    const taper = blk.has[LI] ? blk.val[LI]! * this.scale : 0;
    let way = blk.has[LP] ? blk.val[LP]! : 1;
    if (!(way === 1 || way === 2 || way === 3 || way === 4)) {
      this.w.add('G76: P(절입 방식)는 1~4 — P1로 그림', line);
      way = 1;
    }
    const ang = blk.has[LA] ? blk.val[LA]! : 0;
    let ta = 0;
    if (ang < 0 || ang > 120) this.w.add('G76: A(공구 끝 각)는 0~120 — 패스를 옮기지 않음', line);
    else ta = Math.tan((ang * Math.PI) / 360);
    const sg = xt < xs ? 1 : -1; // 바깥나사면 산(xt + k)에서 안쪽으로
    const dirZ = zt < zs ? -1 : 1;
    const tol = 1e-9 * Math.max(1, Math.abs(zs), Math.abs(zt));
    const depths: number[] = [];
    let d = 0;
    for (let n = 1; n <= THREAD_PASS_MAX && d1 > 0; n++) {
      d = Math.min(k, way <= 2 ? d1 * Math.sqrt(n) : d1 * n);
      depths.push(d);
      if (d >= k) break;
    }
    const passCap = depths.length >= THREAD_PASS_MAX && d < k;
    if (!depths.length) depths.push(k);
    for (let n = 0; n < depths.length; n++) {
      const dn = depths[n]!;
      const x = xt + sg * (k - dn);
      // 두 날(P2·P4)은 짝수째 패스를 반대쪽으로
      const side = (way === 2 || way === 4) && n % 2 ? -1 : 1;
      const z0 = zs + dirZ * side * (dn - k) * ta;
      if (Math.abs(z0 - zs) > tol) this.lgo(MOVE_RAPID, xs, z0, line);
      this.lgo(MOVE_RAPID, x + taper, z0, line);
      this.tgo(x, zt, line);
      this.lgo(MOVE_RAPID, xs, zt, line);
      this.lgo(MOVE_RAPID, xs, zs, line);
    }
    if (passCap) this.guardStop(`G76: 나사 절입이 ${THREAD_PASS_MAX}번을 넘어 그 뒤 절입은 건너뜀`, line);
    this.known = 7;
  }

  /**
   * LinuxCNC G76(설명서 G-code 절 "G76 Threading Cycle"): 구동선(시작 X와 나란한 Z 직선)과 시작 Z에서, I = 산 위치(구동선에서, 음수 = 바깥나사),
   * J = 첫 절입, K = 나사 높이(G7 지름 모드면 I·J·K는 지름 — 46차), R = 절입 감소(n번째 깊이 J·n^(1/R), 1 = 같은 깊이, 2 = 같은 넓이).
   * 46차에 더한 것(설명서 글):
   * - H = 스프링 패스(나사 높이에서 더 깎는 횟수)
   * - Q = 복합 각: 패스마다 구동선을 따라 옮겨 한쪽 날이 더 깎게 한다(양수면 앞 날 — 깊이가 늘수록 깎는 방향으로 tan Q만큼).
   *   설명서가 어느 깊이에서 옮기지 않는지 적지 않아 나사 높이 K의 패스가 시작 Z에서 시작하도록 정했다(경고)
   * - E·L = 끝 테이퍼: L1 들어가는 쪽, L2 나오는 쪽, L3 둘 다(L0·없음 = 없음). 마지막 패스가 E 거리에서 산까지 테이퍼지는 각이고(얕은 패스는 같은 각으로 짧게),
   *   들어가는 테이퍼는 구동선에서 테이퍼 시작(산)으로 이송한 뒤 테이퍼, 나오는 테이퍼는 산까지 이송한 뒤 구동선으로 급속.
   *   E가 구동선 길이의 반보다 크면 LinuxCNC는 오류(경고하고 테이퍼 없이 그림)
   * - 끝 자리: 구동선 끝(설명서 — 마지막 패스 뒤 시작 Z로 돌아가지 않음)
   */
  protected linuxThread(blk: Block, line: number, xs: number, zs: number): void {
    const zt = this.target(blk, 2, false);
    // G7(지름)이면 I·J·K도 지름 값(설명서) — X와 같은 배율
    const xk = this.axScale[0]!;
    const I = blk.has[LI] ? blk.val[LI]! * xk : 0;
    const J = blk.has[LJ] ? Math.abs(blk.val[LJ]!) * xk : 0;
    const K = blk.has[LK] ? Math.abs(blk.val[LK]!) * xk : 0;
    // 523차: 이송은 P(회전당 나사 피치 — 설명서 「The thread pitch in distance per revolution」)
    const lead = blk.has[LP] ? Math.abs(blk.val[LP]!) * this.scale : 0;
    const deg = blk.has[LR] && blk.val[LR]! > 0 ? blk.val[LR]! : 1;
    const sg = I < 0 ? -1 : 1;
    const crest = xs + I;
    const depths: number[] = [];
    let d = 0;
    for (let n = 1; n <= THREAD_PASS_MAX && J > 0; n++) {
      d = Math.min(K, J * Math.pow(n, 1 / deg));
      depths.push(d);
      if (d >= K) break;
    }
    // 절입 안전장치: 나사 높이에 닿기 전에 횟수가 다 찼다(그 뒤 절입은 그리지 않는다 — 그린 뒤 알린다)
    const passCap = depths.length >= THREAD_PASS_MAX && d < K;
    if (!depths.length) depths.push(K);
    const spring = blk.has[7] ? Math.min(THREAD_PASS_MAX, Math.max(0, Math.round(blk.val[7]!))) : 0;
    const len = Math.abs(zt - zs);
    const tol = 1e-9 * Math.max(1, Math.abs(zs), Math.abs(zt));
    const dirZ = zt < zs ? -1 : 1;
    // Q: 깊이가 늘수록 깎는 방향으로 tan Q(마지막 패스 K가 시작 Z)
    const q = blk.has[LQ] ? blk.val[LQ]! : 0;
    let tq = 0;
    if (q) {
      if (Math.abs(q) >= 90) this.w.add('G76: Q(복합 각)가 90도 이상 — 패스를 옮기지 않음', line);
      else {
        tq = Math.tan((q * Math.PI) / 180);
        this.w.add('G76: Q(복합 각)는 패스 시작 Z를 (깊이 − K) × tan Q만큼 깎는 방향으로 옮겨 그림(나사 높이 패스가 시작 Z — 정한 것)', line);
      }
    }
    // E·L: 끝 테이퍼
    const E = blk.has[LE] ? Math.abs(blk.val[LE]!) * this.scale : 0;
    let L = blk.has[LL] ? blk.val[LL]! : 0;
    if (!(Number.isInteger(L) && L >= 0 && L <= 3)) {
      this.w.add('G76: L(테이퍼 고르기)은 0~3 — 테이퍼 없이 그림', line);
      L = 0;
    }
    if (L && E > len / 2 + tol) {
      this.w.add('G76: E(테이퍼 거리)가 구동선 길이의 반보다 큼 — LinuxCNC는 오류(테이퍼 없이 그림)', line);
      L = 0;
    }
    const slope = L && E > 0 && K > 0 ? E / K : 0;
    const entry = slope > 0 && (L === 1 || L === 3);
    const exit = slope > 0 && (L === 2 || L === 3);
    const more = this.blockLoop();
    const all = depths.concat(new Array<number>(spring).fill(K));
    for (let k = 0; k < all.length; k++) {
      if (k >= depths.length && !more()) break;
      const dk = all[k]!;
      const x = crest + sg * dk;
      const z0 = tq ? zs + dirZ * (dk - K) * tq : zs;
      if (Math.abs(z0 - zs) > tol) this.lgo(MOVE_RAPID, xs, z0, line);
      if (entry) {
        // 구동선에서 테이퍼 시작(산)으로 이송 → 같은 각으로 이 패스 깊이까지
        this.tgo(crest, z0, line, lead);
        this.tgo(x, z0 + dirZ * dk * slope, line, lead);
      } else this.lgo(MOVE_RAPID, x, z0, line);
      this.tgo(x, exit ? zt - dirZ * dk * slope : zt, line, lead);
      if (exit) this.tgo(crest, zt, line, lead);
      this.lgo(MOVE_RAPID, xs, zt, line);
      // 마지막 패스 뒤는 구동선 끝에 머문다(설명서)
      if (k < all.length - 1) this.lgo(MOVE_RAPID, xs, zs, line);
    }
    if (passCap) this.guardStop(`G76: 나사 절입이 ${THREAD_PASS_MAX}번을 넘어 그 뒤 절입은 건너뜀`, line);
    this.known = 7;
  }

  // ── 프로그램 흐름 ──
  protected buildOIndex(): Map<number, number> {
    if (this.oIndex) return this.oIndex;
    const map = new Map<number, number>();
    const b = this.src.bytes;
    for (let i = 0; i < this.src.lineCount; i++) {
      const [s, e] = lineRange(this.src, i);
      let k = blockHead(b, s, e)[2];
      const c = b[k];
      if (c !== 79 && c !== 111 && c !== 58) continue;
      k++;
      const d0 = k;
      let n = 0;
      while (k < e && b[k]! >= 48 && b[k]! <= 57) n = n * 10 + (b[k++]! - 48);
      if (k === d0) continue;
      while (k < e && (b[k] === 32 || b[k] === 9)) k++;
      // 뒤에 낱말(sub·call…)이 오면 LinuxCNC o-코드
      const nx = b[k];
      if (k < e && nx !== 40 && nx !== 59 && ((nx! >= 65 && nx! <= 90) || (nx! >= 97 && nx! <= 122))) {
        if (c === 111 || c === 79) {
          const rest = decodeRange(this.src, k, Math.min(e, k + 10)).toUpperCase();
          if (O_KEYWORDS.some((w) => rest.startsWith(w))) continue;
        }
      }
      if (!map.has(n)) map.set(n, i);
    }
    // 함께 연 파일: O 번호 줄이 없으면 파일 이름(O1001.nc·1001.nc)을 프로그램 번호로
    if (this.jobLines)
      for (const [i, name] of this.jobLines) {
        const m = /^O?(\d+)(?:\.[^.]*)?$/i.exec(name.replace(/^.*[\\/]/, ''));
        // 값 = 표지 줄(부르기는 그다음 줄, 곧 파일 첫 줄부터 실행한다 — O 줄과 같은 꼴)
        if (m && !map.has(+m[1]!)) map.set(+m[1]!, i);
      }
    return (this.oIndex = map);
  }

  protected buildNIndex(): Map<number, number[]> {
    if (this.nIndex) return this.nIndex;
    const map = new Map<number, number[]>();
    const b = this.src.bytes;
    for (let i = 0; i < this.src.lineCount; i++) {
      const [s, e] = lineRange(this.src, i);
      const n = blockHead(b, s, e)[0];
      if (n < 0) continue;
      const list = map.get(n);
      if (list) list.push(i);
      else map.set(n, [i]);
    }
    return (this.nIndex = map);
  }

  protected findN(n: number): number {
    return this.pickLine(this.buildNIndex().get(n));
  }

  /** 같은 이름의 줄이 여럿이면 지금 프로그램(부르기 틀의 시작) 뒤의 첫 줄, 없으면 처음 줄 */
  protected pickLine(list: number[] | undefined): number {
    if (!list) return -1;
    const start = this.stack[this.stack.length - 1]!.start;
    for (const l of list) if (l >= start) return l;
    return list[0]!;
  }

  /** 532차: Okuma 글자 블록 이름(줄 머리의 N 뒤 글자로 시작하는 이름 — 뒤가 `=`면 지역 변수 대입이라 뺌)의 줄 */
  protected findLabel(name: string): number {
    if (!this.okLabels) {
      const map = new Map<string, number[]>();
      const b = this.src.bytes;
      for (let i = 0; i < this.src.lineCount; i++) {
        const [s, e] = lineRange(this.src, i);
        const k = blockHead(b, s, e)[2];
        if ((b[k] !== 78 && b[k] !== 110) || !/[A-Za-z]/.test(String.fromCharCode(b[k + 1] ?? 0))) continue;
        const m = /^N([0-9A-Z_]+)\s*(=?)/i.exec(decodeRange(this.src, k, Math.min(e, k + 40)));
        if (!m || m[2]) continue;
        const key = m[1]!.toUpperCase();
        const list = map.get(key);
        if (list) list.push(i);
        else map.set(key, [i]);
      }
      this.okLabels = map;
    }
    return this.pickLine(this.okLabels.get(name));
  }

  protected buildOCodes(): Map<string, { line: number; kw: string }[]> {
    if (this.oCodes) return this.oCodes;
    const map = new Map<string, { line: number; kw: string }[]>();
    const b = this.src.bytes;
    for (let i = 0; i < this.src.lineCount; i++) {
      const [s, e] = lineRange(this.src, i);
      const k = blockHead(b, s, e)[2];
      if (b[k] !== 79 && b[k] !== 111) continue;
      const code = splitComments(decodeRange(this.src, k, e), null);
      const m = /^O(\d+|<[^>]*>)([A-Z]+)/.exec(code);
      if (!m) continue;
      const kw = O_KEYWORDS.find((w) => m[2]!.startsWith(w));
      if (!kw) continue;
      const label = m[1]!.startsWith('<') ? m[1]!.slice(1, -1).toLowerCase() : String(parseInt(m[1]!, 10));
      const list = map.get(label);
      if (list) list.push({ line: i, kw });
      else map.set(label, [{ line: i, kw }]);
    }
    return (this.oCodes = map);
  }

  /** label의 kws 중 line 뒤에 처음 나오는 것 */
  protected nextO(label: string, line: number, kws: string[]): { line: number; kw: string } | undefined {
    const list = this.buildOCodes().get(label);
    if (!list) return undefined;
    return list.find((x) => x.line > line && kws.includes(x.kw));
  }
  protected prevO(label: string, line: number, kws: string[]): { line: number; kw: string } | undefined {
    const list = this.buildOCodes().get(label);
    if (!list) return undefined;
    let r: { line: number; kw: string } | undefined;
    for (const x of list) if (x.line < line && kws.includes(x.kw)) r = x;
    return r;
  }

  protected control(c: Ctrl, line: number): void {
    switch (c.k) {
      case 'goto': {
        if (c.name !== undefined) {
          // 532차: Okuma 글자 블록 이름(GOTO NEND·IF [조건] NAL06)
          const t = this.findLabel(c.name);
          if (t < 0) {
            this.w.add(`GOTO N${c.name}: N${c.name} 블록이 없음 — 멈춤`, line);
            this.ended = true;
          } else this.pc = t;
          return;
        }
        if (c.n === undefined) {
          // 462차: 이동할 번호가 빈 값 — 없는 번호로 멈추는 길과 같이 알리고 멈춘다(0으로 읽어 N0으로 뛰지 않음)
          this.w.add('GOTO: 이동할 블록 번호가 빈 값 — 멈춤', line);
          this.ended = true;
          return;
        }
        const t = this.findN(c.n);
        if (t < 0) {
          this.w.add(`GOTO ${c.n}: N${c.n} 블록이 없음 — 멈춤`, line);
          this.ended = true;
        } else this.pc = t;
        return;
      }
      case 'while': {
        if (c.ok) {
          const top = this.loops[this.loops.length - 1];
          if (!top || top.m !== c.m || top.line !== line) this.loops.push({ m: c.m, line });
          return;
        }
        while (this.loops.length && this.loops[this.loops.length - 1]!.m !== c.m) this.loops.pop();
        if (this.loops.length) this.loops.pop();
        const end = this.findEnd(c.m, line);
        if (end < 0) {
          this.w.add(`WHILE … DO${c.m}에 맞는 END${c.m}이(가) 없음 — 멈춤`, line);
          this.ended = true;
        } else this.pc = end + 1;
        return;
      }
      case 'do':
        this.loops.push({ m: c.m, line: line + 1 });
        return;
      case 'end': {
        // WHILE은 조건 줄로, DO 단독(끝없는 반복)은 몸통 첫 줄로 돌아간다
        for (let i = this.loops.length - 1; i >= 0; i--)
          if (this.loops[i]!.m === c.m) {
            this.loops.length = i + 1;
            this.pc = this.loops[i]!.line;
            return;
          }
        this.w.add(`END${c.m}에 맞는 WHILE·DO가 없음`, line);
        return;
      }
      case 'o':
        return this.oControl(c, line);
      case 'call':
        return c.modal ? this.okumaModal(c, line) : this.okumaCall(c, line);
      case 'modout':
        // 533차: MODIN 끄기(G67과 같은 길)
        this.g66 = null;
        return;
      case 'rts':
        // 530차: Okuma 부프로그램 끝 — M99처럼 CALL 다음 줄로(Q 되풀이가 남았으면 부프로그램 처음으로), 주 프로그램이면 끝(함께 연 파일 경계와 같은 길)
        this.jobFileEnd();
        return;
    }
  }

  /**
   * 530차: Okuma OSP `CALL O이름 Q되풀이` — 같은 글(주 프로그램 M02·M30 뒤)이나 함께 연 파일의 O이름 줄 다음부터 RTS까지를 Q번(없으면 한 번) 부른다.
   * 근거: mastercamforums 「OSP Internal Subprograms」 — 주 프로그램은 M02로 끝나고 그 아래 O3064 … `N1390 RTS`가 CALL 다음 첫 줄로 돌아간다,
   * industrialmonitordirect 「Okuma OSP-P200L: Calling Multiple Subprograms via .SSB」 — 부프로그램은 O 이름(OCUT1 등)으로 시작해 RTS로 끝나고
   * 한 프로그램에서만 쓰면 같은 파일 M30 뒤에 붙인다.
   * 532차: Q는 더 부르는 수(c.reps = Q + 1 — ICAM 「Okuma Pre-Processor Syntax」 「Q1 means 1 repeat (2 execution)」). 인수(`LA=1 LB=LB`)는 부르는 쪽에서 셈한 값으로
   * 부프로그램의 지역 변수를 새로 채운다 — 지역 변수는 프로그램마다 따로(같은 글의 `LB=LB`가 부르는 쪽 LB를 부프로그램 LB로 넘김). 공통 변수(VC) 인수는 그대로 대입
   */
  protected okumaCall(c: Extract<Ctrl, { k: 'call' }>, line: number): void {
    const start = /^\d+$/.test(c.name) ? this.buildOIndex().get(+c.name) : this.oNameIndex().get(c.name);
    if (start === undefined) {
      this.missingProgram(`O${c.name}`, `CALL O${c.name}: O${c.name}을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음`, line);
      return;
    }
    if (c.reps <= 0) return;
    if (this.stack.length >= MAX_CALL_DEPTH) {
      this.w.add('부프로그램 호출이 너무 깊음 — 멈춤', line);
      this.ended = true;
      return;
    }
    const f = this.stack[this.stack.length - 1]!;
    this.stack.push({ kind: 'm98', ret: line + 1, start: start + 1, reps: c.reps, locals: f.locals, named: this.okumaArgs(c) });
    this.pc = start + 1;
  }

  /** 532차: Okuma 부르기의 인수 — 지역 변수(이름)는 부프로그램의 새 지역 변수로 돌려주고, 공통 변수(VC)는 바로 대입 */
  protected okumaArgs(c: Extract<Ctrl, { k: 'call' }>): Map<string, number> {
    const named = new Map<string, number>();
    for (const [ref, v] of c.args) {
      if (typeof ref === 'string' && !ref.startsWith('_')) {
        if (v !== undefined) named.set(ref, v);
      } else this.setVar(ref, v);
    }
    return named;
  }

  /**
   * 533차: Okuma OSP `MODIN O이름 Q되풀이 인수` — 모달 부르기. 이 블록은 부르지 않고, MODOUT까지 같은 부르기 깊이에서 축을 움직이는 블록마다
   * 이동한 뒤 O이름을 Q + 1번 부른다(G66과 같은 길 — 부를 때마다 MODIN 블록의 인수로 새 지역 변수). 근거: ICAM 「Okuma Pre-Processor Syntax」(읽음) —
   * MODIN 「Call subprogram modal (will repeat on every motion block until a MODOUT is encountered)」, MODOUT 「Cancel the last MODIN coded」,
   * 예 `MODIN O1 Q2 LA=1 LB=LB`(CALL과 같은 꼴, Q는 「Q1 means 1 repeat (2 execution)」). MODIN 블록에서 부르지 않는 것은 Okuma 블로그 「"Hidden" CNC Control
   * Functions Simplify Procedures (Part 2)」의 검색 요지(MODIN 뒤 X 이동마다 무늬를 되풀이하고 MODOUT이 끝). 전에는 「읽을 수 없는 블록」이라 부프로그램 경로가 모두 빠졌다
   */
  protected okumaModal(c: Extract<Ctrl, { k: 'call' }>, line: number): void {
    this.g66 = null;
    const start = /^\d+$/.test(c.name) ? this.buildOIndex().get(+c.name) : this.oNameIndex().get(c.name);
    if (start === undefined) {
      this.missingProgram(`O${c.name}`, `MODIN O${c.name}: O${c.name}을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음`, line);
      return;
    }
    this.g66 = { start, reps: c.reps, locals: new Map(), depth: this.stack.length, named: this.okumaArgs(c) };
  }

  /** 530차: 글자가 든 Okuma 부프로그램 이름(O 뒤 글자·숫자 — OCUT1) → 그 줄(먼저 나온 것). 숫자뿐인 이름은 buildOIndex */
  protected oNameIndex(): Map<string, number> {
    if (this.oNames) return this.oNames;
    const map = new Map<string, number>();
    const b = this.src.bytes;
    for (let i = 0; i < this.src.lineCount; i++) {
      const [s, e] = lineRange(this.src, i);
      const k = blockHead(b, s, e)[2];
      if (b[k] !== 79 && b[k] !== 111) continue;
      const m = /^O([0-9A-Z]+)/i.exec(decodeRange(this.src, k, Math.min(e, k + 40)));
      const name = m?.[1]!.toUpperCase();
      if (name && !map.has(name)) map.set(name, i);
    }
    return (this.oNames = map);
  }

  /** line 뒤에서 END m 줄을 찾는다 */
  protected findEnd(m: number, line: number): number {
    const re = new RegExp(`(^|[^A-Z])END${m}(?![0-9])`);
    for (let i = line + 1; i < this.src.lineCount; i++) {
      const t = sourceLine(this.src, i);
      if (!/end/i.test(t)) continue;
      if (re.test(splitComments(t, null))) return i;
    }
    return -1;
  }

  protected oControl(c: Extract<Ctrl, { k: 'o' }>, line: number): void {
    const { label, kw } = c;
    const jumpPast = (kws: string[]): void => {
      const t = this.nextO(label, line, kws);
      if (!t) {
        this.w.add(`o${label}: 짝이 되는 ${kws.join('/').toLowerCase()}이 없음 — 멈춤`, line);
        this.ended = true;
      } else this.pc = t.line + 1;
    };
    const jumpTo = (kws: string[]): void => {
      const t = this.nextO(label, line, kws);
      if (!t) {
        this.w.add(`o${label}: 짝이 되는 ${kws.join('/').toLowerCase()}이 없음 — 멈춤`, line);
        this.ended = true;
      } else this.pc = t.line;
    };
    // 463차: if·elseif·while·repeat 줄에 식([…])이 아예 없으면 지금처럼 0(거짓)으로 보되 알린다 — 블록이 통째로 빠지거나
    // (if·while·repeat) do … while이 되돌지 않는 까닭(그림은 그대로). 식이 있는데 깨졌으면 파서가 이미 읽을 수 없는 블록으로 알린다
    const noExpr = (): void => {
      if (c.val === undefined) this.w.add(`o${label} ${kw.toLowerCase()}: 식이 없어 0(거짓)으로 봄`, line);
    };
    switch (kw) {
      case 'SUB':
        // 정의는 건너뛴다(부를 때만 들어간다)
        return jumpPast(['ENDSUB']);
      case 'ENDSUB':
      case 'RETURN': {
        if (c.val !== undefined) {
          this.namedGlobals.set('_value', c.val);
          this.stateVer++;
        }
        const f = this.stack[this.stack.length - 1]!;
        if (f.kind === 'ocall') {
          this.stack.pop();
          this.pc = f.ret;
        }
        return;
      }
      case 'CALL': {
        const def = this.buildOCodes()
          .get(label)
          ?.find((x) => x.kw === 'SUB');
        if (!def) {
          this.missingProgram(`o<${label}>`, `o${label} call: sub 정의를 찾지 못함 — 다른 파일이면 함께 열어야 읽음`, line);
          return;
        }
        if (this.stack.length >= MAX_CALL_DEPTH) {
          this.w.add('부프로그램 호출이 너무 깊음 — 멈춤', line);
          this.ended = true;
          return;
        }
        const locals = new Map<number, number>();
        c.args.forEach((v, i) => locals.set(i + 1, v));
        this.stack.push({ kind: 'ocall', ret: line + 1, start: def.line, reps: 1, locals, named: new Map(), label });
        this.pc = def.line + 1;
        return;
      }
      case 'IF':
        noExpr();
        if (c.val) this.ifTaken.set(label, true);
        else {
          this.ifTaken.set(label, false);
          jumpTo(['ELSEIF', 'ELSE', 'ENDIF']);
        }
        return;
      case 'ELSEIF':
        // 앞 갈래를 탔으면 식을 보지 않는다(알림도 없음)
        if (this.ifTaken.get(label)) return jumpTo(['ENDIF']);
        noExpr();
        if (c.val) this.ifTaken.set(label, true);
        else jumpTo(['ELSEIF', 'ELSE', 'ENDIF']);
        return;
      case 'ELSE':
        if (this.ifTaken.get(label)) return jumpTo(['ENDIF']);
        this.ifTaken.set(label, true);
        return;
      case 'ENDIF':
        this.ifTaken.delete(label);
        return;
      case 'DO':
        return;
      case 'WHILE': {
        noExpr();
        // do … while(끝)인지 while … endwhile(처음)인지
        const doLine = this.prevO(label, line, ['DO']);
        const endW = this.nextO(label, line, ['ENDWHILE']);
        if (doLine && !endW) {
          if (c.val) this.pc = doLine.line + 1;
          return;
        }
        if (!c.val) jumpPast(['ENDWHILE']);
        return;
      }
      case 'ENDWHILE': {
        const w = this.prevO(label, line, ['WHILE']);
        if (w) this.pc = w.line;
        return;
      }
      case 'REPEAT': {
        noExpr();
        const n = Math.round(c.val ?? 0);
        if (n <= 0) return jumpPast(['ENDREPEAT']);
        this.repeatLeft.set(label, n);
        return;
      }
      case 'ENDREPEAT': {
        const left = (this.repeatLeft.get(label) ?? 1) - 1;
        if (left > 0) {
          this.repeatLeft.set(label, left);
          const r = this.prevO(label, line, ['REPEAT']);
          if (r) this.pc = r.line + 1;
        } else this.repeatLeft.delete(label);
        return;
      }
      case 'BREAK': {
        const t = this.nextO(label, line, ['ENDWHILE', 'ENDREPEAT', 'WHILE']);
        if (t) this.pc = t.line + 1;
        this.repeatLeft.delete(label);
        return;
      }
      case 'CONTINUE': {
        // 반복 끝 줄(endwhile·endrepeat·do-while의 while)로 가서 다음 차례를 정한다
        const t = this.nextO(label, line, ['ENDWHILE', 'ENDREPEAT', 'WHILE']);
        if (t) this.pc = t.line;
        return;
      }
    }
  }

  /**
   * M98 P… L…(또는 K, P 앞자리 되풀이). 530차: ext = M198(외부 기억 장치 — 메모리 카드의 부프로그램 부르기) — P는 프로그램 번호로 보고(설정에 따라 파일 번호),
   * L만 되풀이(P 앞자리를 나누지 않음 — 카드 검색 모드의 P1xxxx가 파일 번호 꼴). 근거: industrialmonitordirect 「Configuring FANUC M198 Subprogram Calls from
   * Memory Card」 — 「The P address specifies the file number on the memory card or the program number」(No.3404#2 SBP = 1이면 프로그램 번호),
   * L은 검색 요지(M98과 같은 P·L). 같은 번호의 O를 함께 열었으면 그것을 부른다 — 결정(12-17 — 원칙: 끝까지 볼 길, 못 찾으면 알림)
   * 623차: Haas는 P에 프로그램 번호만 적고 되풀이는 L이다(Haas의 M98 쪽 — 검색 요지). 그래도 Fanuc처럼 적은 파일이 있어 앞자리를 되풀이로 두고 묻는다(haasCalls)
   */
  private haasCalls: string | undefined;
  protected m98(blk: Block, line: number, ext = false): void {
    if (!blk.has[LP]) {
      this.w.add(ext ? 'M198에 P가 없음' : 'M98에 P(프로그램 번호)가 없음', line);
      return;
    }
    let prog = Math.round(blk.val[LP]!);
    let reps = blk.has[LL] ? Math.round(blk.val[LL]!) : blk.has[LK] && !ext ? Math.round(blk.val[LK]!) : 1;
    const idx = this.buildOIndex();
    if (!ext && !idx.has(prog) && prog > 9999 && !blk.has[LL] && !blk.has[LK]) {
      // 624차: LinuxCNC는 되풀이를 L로만 적고 P는 `o100`의 번호다(O 코드 설명서 — 읽음). Sinumerik의 ISO 모드는 `M98 P30021`이 0021을 세 번이라(검색 요지) Fanuc과 같다
      const form = this.dialect === 'linuxcnc' ? 'whole' : this.dialect === 'haas' ? this.haasCalls : 'front';
      const whole = form === 'whole';
      if (this.dialect === 'haas' && !this.notices.some((n) => n.kind === 'haas-calls')) this.notices.push({ kind: 'haas-calls', call: prog, whole, asked: !!form });
      if (!whole) {
        reps = Math.floor(prog / 10000);
        prog = prog % 10000;
      }
    }
    const start = idx.get(prog);
    if (start === undefined) {
      if (ext) this.missingProgram(`O${prog}`, `M198 P${prog}: O${prog}을(를) 찾지 못함 — 외부 기억 장치(메모리 카드)의 프로그램이면 함께 열어야 읽음`, line);
      else this.missingProgram(`O${prog}`, `M98 P${prog}: O${prog}을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음`, line);
      return;
    }
    if (reps <= 0) return;
    if (this.stack.length >= MAX_CALL_DEPTH) {
      this.w.add('부프로그램 호출이 너무 깊음 — 멈춤', line);
      this.ended = true;
      return;
    }
    const f = this.stack[this.stack.length - 1]!;
    this.stack.push({ kind: 'm98', ret: line + 1, start: start + 1, reps, locals: f.locals, named: f.named });
    this.pc = start + 1;
  }

  protected m97(blk: Block, line: number): void {
    const n = blk.has[LP] ? Math.round(blk.val[LP]!) : -1;
    const t = n >= 0 ? this.findN(n) : -1;
    if (t < 0) {
      this.w.add(`M97 P${n}: N${n} 블록이 없음`, line);
      return;
    }
    const f = this.stack[this.stack.length - 1]!;
    const reps = blk.has[LL] ? Math.round(blk.val[LL]!) : 1;
    this.stack.push({ kind: 'm97', ret: line + 1, start: t, reps, locals: f.locals, named: f.named });
    this.pc = t;
  }

  protected m99(blk: Block, line: number): void {
    const f = this.stack[this.stack.length - 1]!;
    if (f.kind === 'main') {
      // 571차: 주 프로그램의 M99 P…는 그 N으로 뛴다(검색 요지 — Haas·Fanuc). 뒤쪽 줄이면 이어 그리고, 앞쪽이면 되풀이라 한 번만 그린다 —
      // 전에는 뒤쪽이어도 거기서 멈춰 나머지 경로가 말없이 빠졌다
      const t = blk.has[LP] ? this.findN(Math.round(blk.val[LP]!)) : -1;
      if (t > line) {
        this.pc = t;
        return;
      }
      if (this.started) this.w.add('주 프로그램의 M99(처음부터 반복) — 한 번만 그림', line);
      this.ended = true;
      return;
    }
    // G150 포켓 윤곽: 다음 층이 남았으면 다시 부른다
    if (f.pocket && this.pocketLayerEnd(f)) return;
    if (f.reps > 1) {
      f.reps--;
      this.pc = f.start;
      return;
    }
    this.stack.pop();
    this.pc = f.ret;
    if (blk.has[LP]) {
      const t = this.findN(Math.round(blk.val[LP]!));
      if (t >= 0) this.pc = t;
    }
  }

  /**
   * 529차: G66 P… L… A… B…: 모달 매크로 — 이 블록은 인수만 받아 두고(부르지 않음), 뒤에 같은 깊이에서 축을 움직이는 블록마다 이동한 뒤 P를 부른다(G67까지).
   * 인수는 부를 때마다 G66 블록의 것 그대로, L은 부를 때마다의 되풀이 수. 근거: G66은 지역 변수만 정하고 다음 이동 블록부터 「move to the commanded position and then call」
   * (mfgrobots 「Efficiently Invoking Custom Macros via G65 Modal Commands」), 꼴 G66 P__ L__ <인수>는 검색 요지. L은 검색 요지가 엇갈려(이동마다·첫 부르기만)
   * G65처럼 부를 때마다 — 결정(12-17). 전에는 「지원하지 않는 G66」이라 자리만 그렸다.
   * 530차: G66.1 P… L… <인수>(블록마다 부르기)는 이 블록에서 바로 부르고, 그 뒤 G67까지 같은 깊이의 블록마다 그 블록의 낱말만 인수로 다시 부른다
   * (mfgrobots 같은 글 — G66.1 줄 N050이 첫 포켓을 깎고 「In line N055, the value of local variable #24 (X) becomes 10.0」, 지역 변수는 M99에서 비워진다.
   * 블록의 O·N·G만 처리하고 나머지 낱말은 G65 인수처럼 본다는 것은 검색 요지 — 블록의 G는 G67만 읽는다). 전에는 「지원하지 않는 G66.1」
   */
  protected modalMacro(blk: Block, line: number): void {
    this.g66 = null;
    const each = blk.hasG(661);
    if (!blk.has[LP]) {
      this.w.add(each ? 'G66.1에 P가 없음' : 'G66에 P가 없음', line);
      return;
    }
    const prog = Math.round(blk.val[LP]!);
    const start = this.buildOIndex().get(prog);
    if (start === undefined) {
      const mac = prog >= 9000 && prog <= 9999;
      this.missingProgram(
        `O${prog}`,
        each
          ? mac
            ? `G66.1 P${prog}: O${prog}을(를) 찾지 못해 건너뜀 — 기계에 든 매크로(O9000번대)로 보임, 파일이 있으면 함께 열어야 읽음`
            : `G66.1 P${prog}: O${prog}을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음`
          : mac
            ? `G66 P${prog}: O${prog}을(를) 찾지 못해 건너뜀 — 기계에 든 매크로(O9000번대)로 보임, 파일이 있으면 함께 열어야 읽음`
            : `G66 P${prog}: O${prog}을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음`,
        line,
      );
      return;
    }
    this.g66 = { start, reps: blk.has[LL] ? Math.round(blk.val[LL]!) : 1, locals: this.macroArgs(blk), depth: this.stack.length, each };
    if (each) this.modalMacroCall(line);
  }

  /** 529차: G66이 건 매크로를 부른다(이동 블록 뒤 — 돌아오는 곳은 다음 블록). 530차: G66.1은 그 블록의 인수(locals)로 */
  protected modalMacroCall(line: number, locals = this.g66!.locals): void {
    const m = this.g66!;
    if (this.stack.length >= MAX_CALL_DEPTH) {
      this.w.add('부프로그램 호출이 너무 깊음 — 멈춤', line);
      this.ended = true;
      return;
    }
    // 533차: Okuma MODIN은 CALL처럼 번호 지역 변수를 함께 쓰고 이름 지역 변수는 인수로 새로
    if (m.named) this.stack.push({ kind: 'm98', ret: this.pc, start: m.start + 1, reps: m.reps, locals: this.stack[this.stack.length - 1]!.locals, named: new Map(m.named) });
    else this.stack.push({ kind: 'g65', ret: this.pc, start: m.start + 1, reps: m.reps, locals: new Map(locals), named: new Map() });
    this.pc = m.start + 1;
  }

  /**
   * G65·G66 인수 지정 I: A=1 B=2 C=3 I=4 J=5 K=6 D=7 E=8 F=9 H=11 M=13 Q=17 R=18 S=19 T=20 U=21 V=22 W=23 X=24 Y=25 Z=26.
   * 569차: I·J·K를 되풀이하면 인수 지정 II — 둘째 묶음이 #7·#8·#9, 셋째가 #10~#12(열 묶음, MMS 글·설명서 조각 검색 요지)이고 같은 변수에 온 두 인수는
   * 뒤의 것이 남는다(`I-3. I4. D5.`면 #7 = 5). 묶음은 I·J·K 차례가 되돌아갈 때 바뀐다. 전에는 마지막 I·J·K가 #4~#6을 덮었고, M 인수(#13)는 빠졌다
   */
  protected macroArgs(blk: Block): Map<number, number> {
    const map: Record<number, number> = { 0: 1, 1: 2, 2: 3, 8: 4, 9: 5, 10: 6, 3: 7, 4: 8, 5: 9, 7: 11, 12: 13, 16: 17, 17: 18, 18: 19, 19: 20, 20: 21, 21: 22, 22: 23, 23: 24, 24: 25, 25: 26 };
    const locals = new Map<number, number>();
    const w = blk.args;
    // G66.1 모드의 블록에는 G65·G66이 없다
    if (!w.length) {
      for (const [l, v] of Object.entries(map)) if (blk.has[+l]) locals.set(v, blk.val[+l]!);
      if (blk.mCount) locals.set(13, blk.m[blk.mCount - 1]!);
      return locals;
    }
    const ijk: number[] = [];
    for (let i = 0; i < w.length; i += 3) if (w[i]! >= LI && w[i]! <= LK) ijk.push(w[i]!);
    const second = new Set(ijk).size < ijk.length;
    let group = 0;
    let last = -1;
    for (let i = 0; i < w.length; i += 3) {
      const L = w[i]!;
      let to = map[L];
      if (to === undefined) continue;
      if (second && L >= LI && L <= LK) {
        if (L <= last) group++;
        last = L;
        to += group * 3;
      }
      if (to > 33) continue;
      const least = this.o.integerUnits && !w[i + 2] && INT_LETTERS.includes(L);
      locals.set(to, least ? w[i + 1]! / (L <= 2 || !this.blockInch ? 1000 : 10000) : w[i + 1]!);
    }
    return locals;
  }

  /** G65 P… A… B…: 매크로 호출(인수 → 지역 변수) */
  protected macroCall(blk: Block, line: number): void {
    if (!blk.has[LP]) {
      this.w.add('G65에 P가 없음', line);
      return;
    }
    const prog = Math.round(blk.val[LP]!);
    const start = this.buildOIndex().get(prog);
    if (start === undefined) {
      // O9000번대는 대개 기계에 든 매크로(프로브·공구 측정 등)
      this.missingProgram(
        `O${prog}`,
        prog >= 9000 && prog <= 9999 ? `G65 P${prog}: O${prog}을(를) 찾지 못해 건너뜀 — 기계에 든 매크로(O9000번대)로 보임, 파일이 있으면 함께 열어야 읽음` : `G65 P${prog}: O${prog}을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음`,
        line,
      );
      return;
    }
    if (this.stack.length >= MAX_CALL_DEPTH) {
      this.w.add('부프로그램 호출이 너무 깊음 — 멈춤', line);
      this.ended = true;
      return;
    }
    const locals = this.macroArgs(blk);
    const reps = blk.has[LL] ? Math.round(blk.val[LL]!) : 1;
    this.stack.push({ kind: 'g65', ret: line + 1, start: start + 1, reps, locals, named: new Map() });
    this.pc = start + 1;
  }

  /** 630차: 끝난 상태에서 처음부터 한 번 더(emitter.ts rewind) */
  again(): void {
    if (this.hitLimit) return;
    this.rewind(this.o.initialPosition);
    this.pc = this.o.from ?? 0;
    this.ended = this.started = this.seenM6 = false;
    this.selTool = -1;
    this.stack.length = 1;
    this.loops = [];
    this.ifTaken.clear();
    this.repeatLeft.clear();
    this.datums.clear();
    this.maxBlocks += this.blocks;
    this.run();
  }

  finish(opts: GcodeOptions): NcProgram {
    if (this.nurbs) this.nurbsFallback('G5.3 없이 프로그램이 끝남', this.nurbs.lines[this.nurbs.lines.length - 1]!);
    // 블록 사이 검사가 닿지 않는 위 끝맺음에서 한도에 막히거나 정확히 닿아도 경고는 남긴다
    this.limitReached(this.mb.count ? this.mb.line[this.mb.count - 1]! : -1);
    if (this.stack.length > 1 && !this.hitLimit && !this.ended) this.w.add('부프로그램 안에서 프로그램이 끝남(M99 없음)');
    // 소수점 없는 큰 좌표가 절반 넘으면 최소 입력 단위(0.001)로 쓴 프로그램일 수 있다고 알린다
    if (!opts.integerUnits && (this.dialect === 'fanuc' || this.dialect === 'iso' || this.dialect === 'haas') && this.intBig >= 3 && this.intBig * 2 >= this.axisWords) {
      this.w.add(`소수점 없는 큰 좌표가 많음(${this.intBig}개) — Fanuc 최소 입력 단위(0.001)로 쓴 프로그램이면 "소수점 없는 값 = 최소 단위"를 켜십시오`);
      this.notices.push({ kind: 'integer-units' });
    }
    this.breaks.next = this.nextPrograms();
    const prog = this.build({ name: opts.name ?? (this.name || 'G-code'), format: 'gcode', dialect: this.dialect, blocks: Math.min(this.blocks, this.maxBlocks) });
    if (this.fanucLathe) prog.latheSystem = this.latheSys;
    if (this.used.size > 1) prog.seats = [...this.used.values()];
    if (placed(prog)) ownTools(prog);
    if (this.log) prog.steps = this.log.done();
    if (opts.carry) opts.carry.end = this.leave();
    return prog;
  }

  /**
   * 596차: 주 프로그램이 끝난 뒤에 남은 글에서 저마다 끝나는(M30 · M2가 있고 M99가 없는) 프로그램이 시작하는 줄. 컨트롤러는 그 프로그램을 따로 골라 돌린다.
   * O 번호 줄과 % 줄에서 새로 시작하고, 번호가 없으면 끝난 다음의 첫 글이다. 이름으로 부르는 방언(Siemens)과 함께 연 파일은 보지 않는다
   */
  private nextPrograms(): number[] {
    const out: number[] = [];
    if (!this.ended || this.hitLimit || this.stack.length !== 1 || this.jobLines || this.dialect === 'siemens') return out;
    const { bytes } = this.src;
    let [from, ends, returns] = [-1, false, false];
    const close = (): void => {
      if (from >= 0 && ends && !returns) out.push(from);
      [from, ends, returns] = [-1, false, false];
    };
    const digit = (i: number): boolean => bytes[i]! >= 48 && bytes[i]! <= 57;
    for (let line = this.pc; line < this.src.lineCount; line++) {
      const [s, e] = lineRange(this.src, line);
      let i = s;
      while (i < e && bytes[i]! <= 32) i++;
      if (i === e) continue;
      const head = bytes[i]!;
      if (head === 37) {
        close();
        continue;
      }
      if ((head | 32) === 111 || head === 58) {
        // LinuxCNC의 o-코드는 프로그램 번호가 아니라 부프로그램과 고리다
        if (this.linuxcnc) returns = true;
        else if (digit(i + 1)) close();
      }
      if (from < 0) from = line;
      // 괄호와 세미콜론 주석 밖의 M 낱말
      for (let depth = 0; i < e && bytes[i] !== 59; i++) {
        const c = bytes[i]!;
        if (c === 40) depth++;
        else if (c === 41) depth--;
        if (depth > 0 || (c | 32) !== 109 || !digit(i + 1)) continue;
        let n = 0;
        while (digit(i + 1)) n = n * 10 + bytes[++i]! - 48;
        if (n === 30 || n === 2) ends = true;
        else if (n === 99) returns = true;
      }
    }
    close();
    return out;
  }
}

/** 585차: 다음 프로그램이 이어 받는 해석기의 상태 */
interface GcodeEnd {
  kept: Map<unknown, unknown>[];
  baseWcs: number;
  blockInch: boolean;
  selTool: number;
  seenM6: boolean;
}

/** 낱말 값을 경고 글로(소수 6자리까지) */
function fmtWord(v: number): string {
  return String(Math.round(v * 1e6) / 1e6);
}

/** LinuxCNC G5.2 매듭(열린 균일): 조정점 n+1개·계수 k → 앞 k개는 0, 사이는 1씩, 뒤 k개는 n-k+2 */
export function nurbsKnots(n: number, k: number): number[] {
  const t: number[] = [];
  for (let i = 0; i <= n + k; i++) t.push(i < k ? 0 : i <= n ? i - k + 1 : n - k + 2);
  return t;
}

/**
 * NURBS 곡선(조정점 xs·ys, 가중치 ws, 계수 order = 차수 + 1, 매듭은 nurbsKnots)을 직선 조각으로 나눈다.
 * 매듭 구간마다 조각의 1/4·1/2·3/4 점이 현에서 tol보다 멀면 반으로 나눈다(12번까지 — 4차 이상은 한 번은 나눔).
 * emit(x, y, k, u): 조각 끝점과 그 조각 가운데에 가장 가까운 그레빌 점의 조정점 번호(줄 번호를 고르는 데 쓴다 — 같으면 뒤 점), 조각 끝 매개변수(측정용 곡선 정의).
 * 마지막 끝점은 마지막 조정점 그대로. emit이 false를 돌려주면 거기서 멈춘다(이동 한도)
 */
export function nurbsSegments(xs: readonly number[], ys: readonly number[], ws: readonly number[], order: number, tol: number, emit: (x: number, y: number, k: number, u: number) => boolean | void): void {
  const n = xs.length - 1;
  const p = order - 1;
  if (n < 1 || p < 1 || n < p) return;
  const knots = nurbsKnots(n, order);
  const grev: number[] = [];
  for (let i = 0; i <= n; i++) {
    let s = 0;
    for (let j = 1; j <= p; j++) s += knots[i + j]!;
    grev.push(s / p);
  }
  const dx = new Float64Array(order);
  const dy = new Float64Array(order);
  const dw = new Float64Array(order);
  // 구간 s(knots[s] ≤ u ≤ knots[s+1]) 위의 점 — 동차 좌표의 de Boor
  const at = (s: number, u: number, out: number[]): void => {
    for (let j = 0; j <= p; j++) {
      const i = s - p + j;
      const w = ws[i]!;
      dx[j] = xs[i]! * w;
      dy[j] = ys[i]! * w;
      dw[j] = w;
    }
    for (let r = 1; r <= p; r++)
      for (let j = p; j >= r; j--) {
        const t0 = knots[j + s - p]!;
        const t1 = knots[j + 1 + s - r]!;
        const a = t1 > t0 ? (u - t0) / (t1 - t0) : 0;
        dx[j] = (1 - a) * dx[j - 1]! + a * dx[j]!;
        dy[j] = (1 - a) * dy[j - 1]! + a * dy[j]!;
        dw[j] = (1 - a) * dw[j - 1]! + a * dw[j]!;
      }
    out[0] = dx[p]! / dw[p]!;
    out[1] = dy[p]! / dw[p]!;
  };
  const tol2 = tol * tol;
  const q = [0, 0];
  // 점 q와 선분 a-b 사이 거리의 제곱
  const off2 = (ax: number, ay: number, bx: number, by: number): number => {
    const vx = bx - ax;
    const vy = by - ay;
    const l2 = vx * vx + vy * vy;
    let t = l2 > 0 ? ((q[0]! - ax) * vx + (q[1]! - ay) * vy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + vx * t - q[0]!;
    const ey = ay + vy * t - q[1]!;
    return ex * ex + ey * ey;
  };
  let gi = 0;
  const minDepth = p >= 4 ? 1 : 0;
  const last = knots[n + 1]!;
  let stopped = false;
  const piece = (s: number, a: number, ax: number, ay: number, b: number, bx: number, by: number, depth: number): void => {
    if (stopped) return;
    let worst = 0;
    let mx = 0;
    let my = 0;
    for (const f of [0.5, 0.25, 0.75]) {
      at(s, a + (b - a) * f, q);
      if (f === 0.5) {
        mx = q[0]!;
        my = q[1]!;
      }
      worst = Math.max(worst, off2(ax, ay, bx, by));
    }
    if (depth < 12 && (depth < minDepth || worst > tol2)) {
      const m = (a + b) / 2;
      piece(s, a, ax, ay, m, mx, my, depth + 1);
      piece(s, m, mx, my, b, bx, by, depth + 1);
      return;
    }
    const mid = (a + b) / 2;
    while (gi < n && Math.abs(grev[gi + 1]! - mid) <= Math.abs(grev[gi]! - mid)) gi++;
    if (emit(bx, by, gi, b) === false) stopped = true;
  };
  const pa = [xs[0]!, ys[0]!];
  const pb = [0, 0];
  for (let s = p; s <= n && !stopped; s++) {
    const u0 = knots[s]!;
    const u1 = knots[s + 1]!;
    if (!(u1 > u0)) continue;
    if (u1 >= last) {
      pb[0] = xs[n]!;
      pb[1] = ys[n]!;
    } else at(s, u1, pb);
    piece(s, u0, pa[0]!, pa[1]!, u1, pb[0]!, pb[1]!, 0);
    pa[0] = pb[0]!;
    pa[1] = pb[1]!;
  }
}

function wcsName(idx: number): string {
  if (idx < 0) return 'G54';
  return idx <= 5 ? `G${54 + idx}` : `G54.1 P${idx - 5}`;
}

function wcsIndexFromName(k: string): number {
  const s = k.toUpperCase().replace(/\s+/g, '');
  let m = /^G5([4-9])$/.exec(s);
  if (m) return +m[1]! - 4;
  m = /^G54\.1P(\d+)$/.exec(s);
  if (m) return 5 + +m[1]!;
  return -1;
}

/** 원본 글 앞부분(판별용 — 53차: 긴 공백은 줄임, detectionHead) */
function headText(src: NcSource): string {
  const n = Math.min(src.bytes.length, 256 * 1024);
  return detectionHead(decodeRange(src, 0, n));
}

/**
 * G-code를 해석한다. input은 바이트(권장 — 큰 파일)나 글.
 * Heidenhain 평문이면 parseHeidenhain을 쓴다(parseNc가 골라 준다).
 */
export function parseGcode(input: Uint8Array | ArrayBuffer | string | NcSource, opts: GcodeOptions = {}): NcProgram {
  const src = isSource(input) ? input : makeSource(input);
  let head: string | undefined;
  const getHead = (): string => (head ??= headText(opts.carry?.whole ?? src));
  let dialect = opts.dialect && opts.dialect !== 'auto' ? opts.dialect : detectGcodeDialect(getHead(), opts.name);
  if (dialect === 'heidenhain') dialect = 'iso';
  const special = DIALECT_PARSERS[dialect];
  if (special) {
    const p = special(src, opts, getHead);
    // 글로 판별해 따로 된 해석기(Siemens)로 읽었으면 알린다
    if (!opts.dialect || opts.dialect === 'auto') (p.notices ??= []).unshift({ kind: 'dialect', dialect });
    return p;
  }
  if (dialect === 'siemens') {
    // Siemens 해석기(siemens.ts)를 불러오지 않은 채 부르면 ISO로 읽고 알린다
    const r = new Runner(src, opts, 'iso', getHead);
    r.run();
    const p = r.finish(opts);
    p.warnings.unshift('Siemens 해석기를 불러오지 않아 ISO로 읽음');
    p.warningItems?.unshift({ text: 'Siemens 해석기를 불러오지 않아 ISO로 읽음', line: -1, count: 1, lines: [] });
    return p;
  }
  const r = new Runner(src, opts, dialect, getHead);
  r.run();
  if (opts.again) r.again();
  const p = r.finish(opts);
  // Haas로 판별했으면 알린다(G73·G83의 K = 최소 절입, G70~G72 = 볼트 구멍 패턴처럼 뜻이 바뀌는 코드가 있다)
  if (!opts.dialect || opts.dialect === 'auto') {
    if (dialect === 'haas') (p.notices ??= []).unshift({ kind: 'dialect', dialect });
    const mark = dialect === 'iso' && whichCam(getHead());
    if (mark) (p.notices ??= []).unshift({ kind: 'dialect-maybe', hints: [`G${mark}`] });
  }
  return p;
}

/** 따로 된 방언 해석기(siemens.ts가 등록한다 — gcode.ts가 그것을 불러오면 순환 참조가 되므로) */
const DIALECT_PARSERS: Partial<Record<NcDialect, (src: NcSource, opts: GcodeOptions, head: () => string) => NcProgram>> = {};
export function registerDialectParser(d: NcDialect, fn: (src: NcSource, opts: GcodeOptions, head: () => string) => NcProgram): void {
  DIALECT_PARSERS[d] = fn;
}

export function isSource(x: unknown): x is NcSource {
  return !!x && typeof x === 'object' && 'lineStart' in x && 'bytes' in x;
}

const orient = (s1: number, t1: number, s2: number, t2: number, s3: number, t3: number): number => (s2 - s1) * (t3 - t1) - (t2 - t1) * (s3 - s1);

/** 432차: G150 부프로그램을 한 번 돌린 뒤 남는 모달(pocketRead) — 이동 꼴(×10, 없으면 -1)·G90이면 true·G91이면 false(없으면 null)·G94·마지막 F(이송 단위, 없으면 NaN) */
interface PocketTail {
  mot: number;
  abs: boolean | null;
  g94: boolean;
  feed: number;
  /** 446차: 요소마다 그 블록의 F(이송 단위 — 부프로그램에서 아직 F가 없으면 NaN), 첫 이동(구멍 → 가장자리)의 F */
  ef: number[];
  f0: number;
}

/** G150 거친 깎기(353차): (sa, ta) → (sb, tb) 곧은 길이 윤곽 안인지 — 변을 바로 지나지 않고(끝이 닿는 것은 됨) 가운데 점이 안이거나 윤곽 위. cand = 그 t 범위를 지나는 변을 모두 품은 변들 */
function segInside(cand: readonly G7xEl[], sa: number, ta: number, sb: number, tb: number): boolean {
  const L = Math.hypot(sb - sa, tb - ta);
  if (L < 1e-9) return true;
  for (const e of cand) {
    const eps = 1e-9 * L * Math.hypot(e.eu - e.su, e.ev - e.sv);
    const d1 = orient(e.su, e.sv, e.eu, e.ev, sa, ta);
    const d2 = orient(e.su, e.sv, e.eu, e.ev, sb, tb);
    const d3 = orient(sa, ta, sb, tb, e.su, e.sv);
    const d4 = orient(sa, ta, sb, tb, e.eu, e.ev);
    if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) return false;
  }
  const ms = (sa + sb) / 2;
  const mt = (ta + tb) / 2;
  return slContains(cand, ms, mt) || slLoopDist(cand, ms, mt) < 1e-6;
}

/**
 * G150 I·J 거친 깎기 패스(353차 — 354차에 pocketPlan에서 떼어 K 안쪽 곡선에도 씀): 다각형 변 els(su·eu = s, sv·ev = t) 안을 t = tmin + 간격 × k(tmax 앞까지)
 * 패스로 작은 쪽부터 오가며(첫 패스는 +s 쪽) 구간마다 깎는 길을 out에 [0|1, t, s]로 더한다(1 = 곧은 길이 윤곽 밖 — R 평면으로). 윤곽 안 판정은 그 길이 지나는
 * t 범위의 변만으로(쓸기). out이 budget에 닿으면 멈춘다. 돌려줌 = 마지막 자리 [s, t]
 */
function pocketPasses(els: readonly G7xEl[], tmin: number, tmax: number, curS: number, curT: number, step: number, budget: number, out: number[]): [number, number] {
  const lo = (e: G7xEl): number => Math.min(e.sv, e.ev);
  const hi = (e: G7xEl): number => Math.max(e.sv, e.ev);
  const order = els.slice().sort((e1, e2) => lo(e1) - lo(e2));
  const act: G7xEl[] = [];
  const cuts: number[] = [];
  let next = 0;
  let prev = -Infinity;
  let first = true;
  for (let j = 1; out.length < budget; j++) {
    const c = tmin + j * step;
    if (!(c < tmax - 1e-9)) break;
    while (next < order.length && lo(order[next]!) <= c) act.push(order[next++]!);
    // 앞 패스 자리 앞에서 끝난 변은 뺀다(남은 변 = 앞 패스 자리 ~ 이 패스 자리를 지나는 변 모두)
    let w = 0;
    for (const e of act) if (hi(e) >= prev) act[w++] = e;
    act.length = w;
    cuts.length = 0;
    for (const e of act) if (lo(e) <= c && c < hi(e)) cuts.push(e.su + ((c - e.sv) * (e.eu - e.su)) / (e.ev - e.sv));
    cuts.sort((u, v) => u - v);
    const pairs = cuts.length >> 1;
    const fwd = j % 2 === 1;
    for (let h = 0; h < pairs; h++) {
      const g = fwd ? h : pairs - 1 - h;
      const s0 = cuts[fwd ? 2 * g : 2 * g + 1]!;
      const s1 = cuts[fwd ? 2 * g + 1 : 2 * g]!;
      if (Math.abs(s1 - s0) < 1e-9) continue;
      // 같은 패스의 다음 구간 사이는 윤곽 밖(짝홀) — R 평면으로
      const feed = h === 0 && segInside(first ? els : act, curS, curT, s0, c);
      out.push(feed ? 0 : 1, c, s0, 0, c, s1);
      curS = s1;
      curT = c;
      first = false;
    }
    prev = c;
  }
  return [curS, curT];
}

/** 354차: 고리(직선·원호 — 프로그램 좌표 XY)의 꼭짓점 [x0, y0, x1, y1, …] — 첫 시작부터 요소 끝마다(호는 2°로 나눔, pocketPlan과 같게), 마지막 = 처음 */
function loopPts(l: readonly SlEl[]): number[] {
  const out = l.length ? [l[0]!.su, l[0]!.sv] : [];
  for (const e of l) {
    const n = e.arc ? Math.max(1, Math.ceil(Math.abs(e.sweep) / (Math.PI / 90) - 1e-9)) : 1;
    for (let k = 1; k < n; k++) out.push(...slAt(e, k / n));
    out.push(e.eu, e.ev);
  }
  return out;
}

export { headText };
