/**
 * Heidenhain 평문(Klartext, .h) 해석기 — 자주 쓰는 것만.
 *
 * 지원: BEGIN/END PGM(단위), BLK FORM 0.1/0.2(공작물 상자), TOOL DEF(반지름 → 지름), TOOL CALL(번호·이름, 축, S, F),
 * L(FMAX·F·R0/RL/RR·M), CC(극), C(DR±), CR(R±), CT(접선 호), LP·CP(극좌표, IPA 나선), Q 변수(Qn = 식, FN 0~8),
 * CYCL DEF 200·201·202·203·205·240·241(싱글 립 깊은 구멍 — 367차)·206·207·209·1(드릴 계열)과 CYCL CALL·M99·M89, CYCL DEF 7(원점 이동),
 * 밀링 사이클 208(보어 밀링 나선)·251(사각 포켓)·252(원 포켓)·253(홈)·254(원호 홈 — 366차)·256(사각 보스)·257(원 보스)·232(정면 밀링)·262(나사 밀링 — 368차)·263(나사 밀링/카운터싱킹 — 370차)·
 * 264(나사 드릴/밀링 — 371차)·265(나선 나사 드릴/밀링 — 372차)·267(바깥 나사 밀링 — 373차), 다듬질 사이클(365차) 212(사각 포켓)·213(사각 보스)·214(원 포켓)·215(원 보스),
 * 면 밀링 사이클(374차) 230(MULTIPASS MILLING — 평면 지그재그)·231(RULED SURFACE — 네 점 사이 기운 면),
 * SL 사이클(48차) 14 윤곽·20 윤곽 자료·21 예비 드릴·22 거친 깎기·23 바닥 다듬질·24 옆면 다듬질(윤곽 부프로그램을 읽어 포켓 − 섬 면을 깎는 길 — sl.ts),
 * 윤곽 트레인 25·270 자료(49차)·275 트로코이드 홈·276 3D 윤곽 트레인(50차),
 * FK 자유 윤곽(FPOL·FL·FLT·FC·FCT — 한 블록 안 자료로 정해지는 경우), RL/RR 반경 보정 구간 기록,
 * LBL·CALL LBL REP(구간 반복·부프로그램, 앞쪽 표지 + LBL 0이면 부프로그램), FN 9~12 조건 점프,
 * PATTERN DEF(POS·ROW·PAT·CIRC·PITCHCIRC — 34차, 숨긴 자리 /POS — 36차)와 CYCL CALL PAT(200번대 사이클을 가공 위치마다, GLOBAL DEF 125의 Q345).
 * 근사: RND는 작업 평면 안의 직선·원호 모서리를 접하는 호로, CHF는 두 직선 사이 모서리만 다듬고(원호와 만나면 모서리 그대로, 경고), APPR·DEP는 LT·LN·CT·LCT대로(568차 — 다음 윤곽 요소나 보정 쪽을 모르면 끝점까지 직선과 경고), 포켓 사이클은 동심 윤곽으로 깎는 길(공구 반지름은 TOOL DEF).
 * 좌표 변환: 7 원점 이동·TRANS DATUM AXIS/RESET, 8 대칭, 10 회전, 11 배율, 26 축별 배율(원점 둘레, 출력 변환 — 원호·사이클도 함께),
 * 기울인 작업 평면 PLANE SPATIAL·EULER·VECTOR·POINTS·RELATIVE·RESET과 19(DIN/ISO G80) — 작업 좌표만 기울임(572차, 회전축 움직임은 그리지 않음).
 * 지원하지 않음: PLANE AXIAL(기계 회전축 각)·PROJECTED, OCM(27x)·윤곽 공식 등 다른 윤곽 사이클, 다음 블록 자료가 필요한 FK, PATTERN DEF FRAME·SEL PATTERN 점 표(경고).
 */
import { affine, affinePlane, applyAffine, composeAffine, diagAbout, invertAffine, isIdentityAffine, rotAbout, rotAxis, translateAffine, ZERO3, type Affine } from './affine';
import { COORD_MAX, NcEmitter, type NcCarry, type NcEnd } from './emitter';
import { ExprError, TNC_FUNCS, evalMprExpr } from './expr';
import { BREAK_STOP, BREAK_WCS, FLAG_CYCLE, FLAG_MACHINE, MODAL_XF, MOVE_DRILL, MOVE_FEED, MOVE_RAPID, PLANE_AXES, NcWarnings, type NcMachineOptions, type NcPlane, type NcProgram } from './model';

const TAU = Math.PI * 2;
import type { Box3 } from 'opencad-viewer3d/types';
import type { ReachPass } from './reach';
import { BAD_BLOCK, CODE_DWELL, CODE_M, CODE_T, ENDLESS, HEI_DRILLS, HOLE_F, HOLE_FEED, HOLE_FROM, HOLE_RAPID, NOT_FOUND, STEP_BACK, STEP_CALL, STEP_CTRL, STEP_FAST, STEP_LOOP, STEP_SET, StepLog } from './steps';
import { makeSource, sourceLine, type NcSource } from './text';
import { qRefs } from './words';
import { isSource, jobFileLines, looksLikeTool, PECK_MAX } from './gcode';
import { g7xCorners, g7xLine, type G7xCorner } from './lathe-g7x';
import {
  slArea,
  slAt,
  slElLen,
  slInside,
  slIsPocket,
  slLevels,
  slNear,
  slNearestIn,
  slOffset,
  slOrder,
  slRegion,
  slResidual,
  slReverse,
  slRound,
  slSegmentFree,
  slStartLongest,
  slTanAt,
  slTrain,
  type SlLoop,
} from './sl';

export interface HeidenhainOptions {
  /** 585차: 차례로 돌리는 프로그램 가운데 하나(chain.ts) */
  carry?: NcCarry;
  name?: string;
  /** 급속 속도(표시 단위/분, 기본 mm 10000 · inch 400) */
  rapidFeed?: number;
  /** 시작 위치 */
  initialPosition?: [number, number, number];
  /** 실행 블록 수 한도 */
  maxBlocks?: number;
  maxMoves?: number;
  /** 반경 보정·포켓 사이클용 공구 표(표시 단위, 키 = 공구 번호). 없으면 TOOL DEF R + TOOL CALL DR */
  toolTable?: Record<number, { diameter?: number; radius?: number }>;
  /** 공작물 원점의 기계 좌표(표시 단위). 주면 M91 값을 실제 위치로 그린다. 없으면 공구 축을 안전 높이(추정)로 */
  machineOffset?: [number, number, number];
  /** 기계·읽기 설정(mm 기준, 앱 설정 — GcodeOptions.machine과 같음) */
  machine?: NcMachineOptions;
  /** '/' 블록을 건너뛸지(기본 false = 실행 — GcodeOptions.blockDelete와 같음) */
  blockDelete?: boolean;
  /** 회전축 낱말을 NcProgram.turns에 적기(기본 false — GcodeOptions.turns와 같음) */
  turns?: boolean;
  /** 618차: 기계의 범위를 본다(GcodeOptions.reach와 같음) */
  reach?: ReachPass;
  /** 628차: 돈 블록의 차례를 적는다(GcodeOptions.steps와 같음) */
  steps?: boolean;
  /** 630차: 끝난 프로그램을 한 번 더 돌린다(GcodeOptions.again과 같음) */
  again?: boolean;
}

/**
 * 522차: 블록 머리 — 건너뛰기 표시 `/`(블록 번호 앞이나 뒤)와 블록 번호(평문 10, DIN/ISO N10 — 소문자도). 실행과 LBL·G98·BEGIN PGM을 찾는 자리가 함께 쓴다.
 * `/POS1(…)`(PATTERN DEF의 숨긴 자리)의 `/`는 블록의 것이 아니다
 */
const HEAD = /^\s*(\/(?!\s*POS)\s*)?(?:N?\d+(?:\s+|$))?(\/(?!\s*POS)\s*)?/i;
const headless = (t: string): string => t.slice(HEAD.exec(t)![0].length);
/** 표지 블록의 이름: 평문 LBL 이름, DIN/ISO G98 L 번호 */
const LBL = /^LBL\s+("[^"]*"|[^"\s;]+)/i;
const LBL_ISO = /^G98\s+L\s*(\d+)\b/i;

/** 프로그램 이름 → 비교용(따옴표·경로·확장자를 떼고 대문자): "TNC:\\DIR\\SUB1.H" → SUB1 */
function pgmBase(s: string): string {
  return s
    .trim()
    .replace(/^"|"$/g, '')
    .replace(/^.*[\\/:]/, '')
    .replace(/\.[^.]*$/, '')
    .toUpperCase();
}

const AXES = 'XYZ';
/** 공구 번호로 시작하는 주석 */
const TOOL_NOTE = /^\s*(?:TOOL|T)\s*#?\s*(\d{1,6})\b(?!\.\d)/i;
/** PATTERN DEF 요소 낱말(요소 이름 + 번호, 괄호가 붙을 수 있음 — 숨긴 자리 /POS도) */
const PATTERN_ITEM = /^(?:\/?POS|ROW|PAT|FRAME|CIRC|PITCHCIRC)\d*(?:\(.*)?$/;
/** PATTERN DEF 한 패턴에서 그리는 가공 위치 수 한도 */
const PATTERN_MAX = 100_000;
/** LN을 그린 꼴(577차). 견주기는 이 줄에서 견주지 못한 것(법선)만 글로 견준다 — compare.ts unreadLines */
const LN_NOTE = 'LN의 3차원 공구 보정(법선·델타 값)은 셈하지 않고 끝점까지 직선으로 그림';
/** PATTERN DEF 요소의 낱말 이름(405차 — 긴 것부터: 낱말이 어느 이름인지 가장 긴 이름으로 가린다) */
const PATTERN_WORDS = ['NUMX', 'NUMY', 'START', 'STEP', 'ROTX', 'ROTY', 'NUM', 'ROT', 'IX', 'IY', 'IZ', 'DX', 'DY', 'D', 'X', 'Y', 'Z'];
/** CYCL CALL에서 밀링 길을 만드는 사이클 */
const MILL_CYCLES = new Set([208, 251, 252, 253, 254, 256, 257, 232, 212, 213, 214, 215, 262, 263, 264, 265, 267]);
/** 365차: 다듬질 사이클 212·213·214·215 — 가운데(Q216·Q217)를 사이클이 받아 점 패턴으로 부르지 않고, 늘 하향 */
const FINISH_CYCLES = new Set([212, 213, 214, 215]);
/** 밀링 사이클의 깊이 층 안전장치(아주 작은 Q202가 끝나지 않게): 마지막 깊이 앞 층은 이 수까지, 넘으면 그 뒤 층은 건너뛰고 바닥 층으로(경고) */
const MILL_LEVEL_MAX = 9999;
/** SL 사이클(48차): 윤곽 부프로그램 하나를 읽는 블록 수 한도(끝없는 FN 점프 막기)·윤곽 요소 수 한도(설명서 9.1절 266쪽 — 한 SL 사이클에 16384개) */
const SL_BLOCK_MAX = 200_000;
const SL_ELEMENT_MAX = 16384;
/** SL 거친 깎기의 옆 간격 고리 수 안전장치(아주 작은 공구 반지름·Q2) */
const SL_RING_MAX = 2000;
/**
 * 49차 SL 사이클 출력·셈 안전장치(41차 층·쪼기 상한과 같은 규칙 — 닿으면 그 줄에 경고하고 그린 것은 그대로):
 * - SL_MOVE_MAX: 사이클 한 번(CYCL CALL·M99)이 그리는 층 × 고리 이동 수. 층마다 같은 고리를 도는 22·24는 다 그리면 넘을 때 앞 층 몇 개와
 *   바닥 층만 그린다(9999층 안전장치처럼 그 뒤 층은 건너뛰고 바닥 층으로). 그래도 넘으면(층 하나가 너무 큼) 넘는 곳에서 멈춘다.
 *   프로그램 전체 이동 한도(기본 800만)의 1/8 — 사이클 하나가 한도를 다 쓰지 않게
 * - SL_EVAL_CALL·SL_EVAL_PGM: 옆 간격 고리 셈의 일(상자 나무에서 본 마디·요소 수와 교점 셈 수 — sl.ts R.work)을 사이클 한 번·프로그램 전체에서.
 *   넘으면 그 안쪽 고리는 셈하지 않고 바깥 고리까지만 그린다. 49차에는 원에 가까운 윤곽의 가운데 가까운 고리가 요소 수의 제곱으로 늘었다
 *   (500각형·간격 0.25면 1억 7천만 — 버려질 조각마다 거리 질의). 50차에 버려질 팔·고리띠 조각(sl.ts)으로 같은 답을 348만에 셈한다.
 *   일 하나가 이 기계에서 20~30 ns라 한 번 2~3초·전체 6~9초 안팎의 셈
 */
const SL_MOVE_MAX = 1_000_000;
const SL_EVAL_CALL = 100_000_000;
const SL_EVAL_PGM = 300_000_000;

/** 윤곽 부프로그램을 읽는 동안 모은 요소(작업 평면 두 축, 프로그램 좌표)와 RND·CHF, 처음 만난 보정(RL 1·RR 2) */
interface SlCapture {
  els: { arc: boolean; su: number; sv: number; eu: number; ev: number; cu: number; cv: number; sweep: number }[];
  corners: (G7xCorner & { chf: boolean; line: number })[];
  comp: number;
  start: [number, number] | null;
  axis: boolean;
  skipped: Set<string>;
  /**
   * 49차: 윤곽 부프로그램 안의 좌표 변환(설명서 9.1절 266쪽 — 허용, 뒤 부프로그램에도 듣고 사이클 뒤에는 되돌림):
   * xf0 = 사이클을 부를 때의 출력 변환, toCall = 지금 변환(mFor) 좌표를 xf0 좌표로 옮기는 변환(같으면 null)
   */
  xf0: Affine | null;
  mFor: Affine | null;
  toCall: Affine | null;
  /** 축별 배율로 원호가 타원이 되는 것을 알렸는지와 알릴 줄(사이클을 부른 줄) */
  oval: boolean;
  line: number;
  /**
   * 50차 사이클 276(3D 윤곽 트레인 — 설명서 9.12절 302쪽 "also processes tool axis coordinates"): use3d면 윤곽 부프로그램의 공구 축 좌표를 따라가며
   * (지금 자리의 공구 축 값도 바꿈) 요소마다 시작·끝 공구 축 좌표(사이클을 부를 때의 좌표)를 모은다
   */
  use3d: boolean;
  zs: number[];
  ze: number[];
}

/** 523차: 이송 낱말 FU(회전당, z = false)·FZ(날당, z = true)의 값(mm·inch) — F면 null */
type TncFeed = { z: boolean; v: number } | null;

/** 한 블록: 원본 첫 줄 번호와 낱말들 */
interface HBlock {
  line: number;
  /** 다음 블록이 시작하는 줄 */
  next: number;
  toks: string[];
  text: string;
  /** 627차: 블록 끝의 주석(; 뒤) */
  note?: string;
}

/**
 * 609차: M128 바로 뒤의 F는 경로의 이송이 아니다 — 「After M128 you can program another feed rate, at which the TNC will carry out the compensation movements in the linear axes」(iTNC 530 사용 설명서 284쪽,
 * 285쪽의 예 `L X+0 Y+38.5 IB-15 RL F125 M128 F1000`). 전에는 그 예를 1000으로 갔다
 */
const afterM128 = (T: readonly string[], i: number): boolean => /^M128$/i.test(T[i - 1] ?? '');

class HRunner extends NcEmitter {
  private o: HeidenhainOptions;
  private plane: NcPlane = 0;
  // 좌표 변환 사이클: 8 대칭(축별 ±1)·10 회전(도, 작업 평면)·11 배율·26 축별 배율(중심) — 원점(cycle 7) 둘레
  private mirror = [1, 1, 1];
  private rotDeg = 0;
  private scaleF = 1;
  private scale26 = [1, 1, 1];
  private center26 = [0, 0, 0];
  /**
   * 572차: 기울인 작업 평면(PLANE·사이클 19) — r = 기울기(기계 고정 축 기준), at = 기울일 때 활성 원점이 있던 화면 자리(그 둘레로 기운다),
   * was = 기울이기 전 원점 이동. 켜진 동안 shift·대칭·회전·배율은 기운 좌표계 안의 것이다
   */
  private tilt: { r: Affine; at: number[]; was: number[] } | null = null;
  private cc: [number, number] | null = null;
  private lastDir: [number, number] | null = null;
  private dr = 1;
  // 54차: Q 변수는 바꿀 때마다 고리 상태 판을 올린다(emitter.ts repeatStop)
  private q: Map<string, number> = this.vmap<string, number>();
  private shift = [0, 0, 0];
  private blkMin: number[] | null = null;
  private blkMax: number[] | null = null;
  private stock: Box3 | undefined;
  private autoFeed = 0;
  private cycle: { n: number; ok: boolean } | null = null;
  private modalCall = false;
  /** PATTERN DEF 가공 위치(34차): 작업 평면 X·Y(원점 이동은 CYCL CALL PAT 때 더한다)와 사이클 공작물 윗면(Q203)에 더할 높이. 새 PATTERN DEF·SEL PATTERN까지 남는다 */
  private pattern: { x: number; y: number; z: number }[] | null = null;
  /** 지금 패턴에서 마지막으로 정의한 자리(숨긴 /POS 포함 — 다음 POS 증분의 기준, 36차) */
  private patternLast: { x: number; y: number; z: number } | null = null;
  /** 바로 앞 블록이 PATTERN DEF(또는 그 이어 쓴 요소)였는지 */
  private patternOpen = false;
  /** SEL PATTERN(점 표)을 골랐는지 — 점 표는 읽지 않는다 */
  private patternTable = false;
  private labels: Map<string, number> | null = null;
  /** 부르기 쌓기: LBL 부프로그램과 CALL PGM(pgmEnd = 그 프로그램 구획 끝 줄) */
  private stack: { ret: number; reps: number; start: number; pgmEnd?: number }[] = [];
  /** 프로그램 구획(BEGIN PGM·%이름 G7x·함께 연 파일 줄마다): 이름들·머리 줄·본문 첫 줄·끝(다음 구획 머리) */
  private pgms: { names: string[]; head: number; body: number; end: number; job: boolean }[] | null = null;
  /** 여러 파일을 한 작업으로 열었는지(함께 연 파일 줄이 있음) — 주 프로그램은 자기 구획 끝에서 멈춘다 */
  private multi = false;
  /** SEL PGM으로 고른 프로그램(CALL SELECTED PGM) */
  private selPgm: string | null = null;
  private sectionReps = this.vmap<number, number>();
  private pc = 0;
  private ended = false;
  private toolNames = new Map<string, number>();
  /** FK 극(FPOL) */
  private fkPole: [number, number] | null = null;
  /** TOOL DEF 반지름 */
  private toolR = new Map<number, number>();
  /** TOOL CALL DR(반지름 덧값) */
  private toolDR = 0;
  private maxBlocks: number;
  // ── DIN/ISO(%이름 G71 * 꼴) ──
  private iso = false;
  private isoAbs = true;
  /** 이동 모드: 0 급속, 1 직선, 2 시계, 3 반시계, 5 방향 없는 원호, 6 접선 원호, 10/11 극 직선, 12/13/15 극 원호 */
  private isoMot = 1;
  private isoComp = 0;
  private isoSeenStart = false;
  /**
   * 475차: DIN/ISO G26·G27(APPR·DEP) 알림을 옮긴 직선(`L` 줄)에 넘김 — 그 줄의 linear가 끝점을 안 뒤 한도 안일 때만 낸다
   * (423차 평문 APPR·DEP와 같은 길). 블록마다 isoBlock 첫머리에서 비운다
   */
  private isoNote = '';
  /** 568차: 바로 앞 위치 결정 블록이 FMAX였는지 — 뒤 APPR LT·LN·CT가 보조점 PH까지 급속으로 간다(apprDep) */
  private fmaxLast = false;
  // ── SL 사이클(48차) ──
  /** 사이클 14의 윤곽 표지(정의 전이면 null) */
  private slLabels: string[] | null = null;
  /** 사이클 20(윤곽 자료)을 정의했는지 — Q1~Q9는 q 표에 있다 */
  private slData = false;
  /** 윤곽 부프로그램을 읽는 중이면 이동을 그리지 않고 모은다 */
  private cap: SlCapture | null = null;
  /** 마지막 거친 깎기(22)의 공구 반지름(24의 Q438 = -1) */
  private slRoughR: number | undefined;
  /** 49차: 이 프로그램에서 SL 고리 셈에 쓴 일(SL_EVAL_PGM까지) */
  private slEvals = 0;
  /** 49차: 사이클 270(윤곽 트레인 자료)을 정의했는지 — Q390~Q394는 q 표에 있다 */
  private ct270 = false;
  /** 579차: 이 블록 끝에서 공구 끝점 제어를 끈다(M129) */
  private tcpEnd = false;

  constructor(src: NcSource, opts: HeidenhainOptions) {
    super(src, opts.initialPosition, opts.maxMoves);
    this.o = opts;
    this.log = opts.steps ? new StepLog() : null;
    if (opts.turns) this.turnLog = [];
    // 47차: TOOL CALL 축이 공구 축(작업 평면) — 공구 축 Y·X 구간의 급속은 안전 검사에서 뺀다(emitter.ts)
    this.toolAxisByPlane = true;
    this.maxBlocks = opts.maxBlocks ?? Math.max(src.lineCount * 20, 2_000_000);
    this.multi = jobFileLines(src) !== null;
    // 단위: BEGIN PGM … MM|INCH, DIN/ISO는 %이름 G71(mm)·G70(inch)
    for (let i = 0; i < Math.min(src.lineCount, 50); i++) {
      const t = sourceLine(src, i);
      const m = /BEGIN\s+PGM\s+(\S+)\s+(MM|INCH)/i.exec(t);
      if (m) {
        this.name = m[1]!;
        this.displayInch = m[2]!.toUpperCase() === 'INCH';
        break;
      }
      const iso = /^\s*%([^\s*;]+)\s+G7([01])\b/i.exec(t);
      if (iso) {
        this.iso = true;
        this.name = iso[1]!;
        this.displayInch = iso[2] === '0';
        this.notices.push({ kind: 'dialect', dialect: 'heidenhain-iso' });
        break;
      }
    }
    this.tol = this.displayInch ? 0.0001 : 0.002;
    this.rapidFeed = this.displayInch ? 400 : 10000;
    // 522차: 인치 프로그램의 F는 1/10 inch/min(TNC 620 사용 설명서 81760x-02 5.1절 166쪽 「Feed rate F」). 사이클의 이송 값(Q206·Q207 등)도 같은 F라 함께
    if (this.displayInch) this.feedDiv = 10;
    if (opts.machine) {
      const mc = this.applyMachine(opts.machine);
      if (!opts.machineOffset && mc.offset) this.o = { ...opts, machineOffset: mc.offset };
    }
    if (opts.rapidFeed) this.rapidFeed = opts.rapidFeed;
    this.feedMode = 94;
    if (opts.reach) {
      this.reach = opts.reach;
      opts.reach.start(this.displayInch, false);
      this.o = { ...this.o, machineOffset: [0, 0, 0] };
      this.known = 7;
      this.pos.fill(opts.reach.lost);
      this.mb.setLast(this.pos[0]!, this.pos[1]!, this.pos[2]!);
      this.reachMove();
    }
    const was = opts.carry?.end;
    if (was) {
      if (was.inch !== this.displayInch) throw new Error('단위(MM·INCH)가 다른 Heidenhain 프로그램은 차례로 잇지 못합니다.');
      this.resume(was);
    }
  }

  protected override resume(s: NcEnd): void {
    super.resume(s);
    // 이름으로 부르는 공구는 프로그램마다 같은 번호로
    this.toolNames = new Map(s.more as Map<string, number>);
  }

  protected override leave(): NcEnd {
    return { ...super.leave(), more: this.toolNames };
  }

  /** 이동마다 남기는 모달 상태: 작업 평면·좌표 변환(사이클 번호는 200번대라 남기지 않는다) */
  protected override modalState(): number {
    return this.plane | (this.outXf ? MODAL_XF : 0);
  }

  /** 48차: 윤곽 부프로그램을 읽는 동안의 이동은 그리지 않고 윤곽 요소로 모은다 */
  protected override emit(kind: number, x: number, y: number, z: number, line: number, extraFlags = 0, arcIdx = -1, arcLen = -1): boolean {
    const hole = this.logInner ? null : this.log?.hole;
    if (hole && !this.cap) {
      if (kind !== MOVE_RAPID && this.feed !== this.logFed) hole.push(HOLE_F, (this.logFed = this.feed), this.logFeed, 0);
      hole.push(kind === MOVE_RAPID ? HOLE_RAPID : HOLE_FEED, x - this.logShift[0]!, y - this.logShift[1]!, z - this.logShift[2]!);
      // 좌표 변환이 켜져 있으면 옮긴 점으로 다시 들어온다
      this.logInner = true;
      try {
        return this.emit(kind, x, y, z, line, extraFlags, arcIdx, arcLen);
      } finally {
        this.logInner = false;
      }
    }
    if (this.cap) return this.capMove(null, x, y, z);
    return super.emit(kind, x, y, z, line, extraFlags, arcIdx, arcLen);
  }

  protected override emitArc(plane: number, c: readonly number[], sweep: number, x: number, y: number, z: number, line: number, extraFlags = 0): void {
    if (this.cap) {
      this.capMove({ c, sweep }, x, y, z);
      return;
    }
    super.emitArc(plane, c, sweep, x, y, z, line, extraFlags);
  }

  /**
   * 윤곽 요소 하나 모으기: 첫 이동은 윤곽 시작점만 정한다(설명서 9.1절 266쪽 — 첫 블록에 두 축을 다 씀). 공구 축 좌표는 쓰지 않는다
   * (50차: 사이클 276이면 쓴다 — cap.use3d)
   */
  private capMove(arc: { c: readonly number[]; sweep: number } | null, x: number, y: number, z: number): boolean {
    const cap = this.cap!;
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const p = this.pos;
    const e = [x, y, z];
    if (Math.abs(e[a2]! - p[a2]!) > this.tol) cap.axis = true;
    // 49차: 윤곽 안에서 좌표 변환을 바꿨으면 지금 좌표를 사이클을 부를 때의 좌표로 옮긴다(원호는 거울이면 돌아가는 방향이 바뀜)
    let M: Affine | null = null;
    let sign = 1;
    if (this.outXf !== cap.xf0) {
      if (cap.mFor !== this.outXf || !cap.toCall) {
        const inv0 = cap.xf0 ? invertAffine(cap.xf0) : null;
        const cur = this.outXf;
        cap.toCall = cur ? (inv0 ? composeAffine(inv0, cur) : cur) : inv0;
        cap.mFor = cur;
      }
      M = cap.toCall && !isIdentityAffine(cap.toCall) ? cap.toCall : null;
      if (M) {
        const ap = affinePlane(M, this.plane);
        sign = ap.sign;
        if (arc && !ap.uniform && !cap.oval) {
          cap.oval = true;
          this.w.add('CYCL DEF 14: 윤곽 안 축별 배율로 원호가 타원이 되어 끝점·중심만 옮긴 원호로 그림', cap.line);
        }
      }
    }
    const map = (u: number, v: number): [number, number] => {
      if (!M) return [u, v];
      const q = [0, 0, 0];
      q[a0] = u;
      q[a1] = v;
      q[a2] = p[a2]!;
      const o = [0, 0, 0];
      applyAffine(M, q, o);
      return [o[a0]!, o[a1]!];
    };
    const [su, sv] = map(p[a0]!, p[a1]!);
    const [eu, ev] = map(e[a0]!, e[a1]!);
    // 50차: 공구 축 좌표(사이클을 부를 때의 좌표) — use3d일 때만
    const axisAt = (q: readonly number[]): number => {
      if (!M) return q[a2]!;
      const o = [0, 0, 0];
      applyAffine(M, q, o);
      return o[a2]!;
    };
    const n0 = cap.els.length;
    // 보정 쪽도 사이클을 부를 때의 좌표에서(거울이면 RL·RR이 바뀜)
    if (cap.comp <= 0 && this.comp) cap.comp = sign < 0 ? 3 - this.comp : this.comp;
    if (!cap.start) cap.start = [eu, ev];
    else if (arc) {
      const sw = Math.max(-TAU, Math.min(TAU, arc.sweep)) * sign;
      const [cu, cv] = map(arc.c[a0]!, arc.c[a1]!);
      if (cap.els.length < SL_ELEMENT_MAX + 1) cap.els.push({ arc: true, su, sv, eu, ev, cu, cv, sweep: sw });
    } else if (Math.hypot(eu - su, ev - sv) > 1e-12 && cap.els.length < SL_ELEMENT_MAX + 1) cap.els.push(g7xLine(su, sv, eu, ev));
    if (cap.use3d) {
      // 평면에서 움직이지 않은 블록(공구 축만)은 요소를 만들지 않고 다음 요소의 시작 높이가 된다
      if (cap.els.length > n0) {
        cap.zs.push(axisAt([p[0]!, p[1]!, p[2]!]));
        cap.ze.push(axisAt(e));
      }
      p[a2] = e[a2]!;
    }
    p[a0] = e[a0]!;
    p[a1] = e[a1]!;
    this.known = 7;
    return true;
  }

  // ── 628차: 돈 블록의 차례(steps.ts) ──
  private readonly log: StepLog | null;
  private logged(log: StepLog, b: HBlock, tools: number): void {
    const { line } = b;
    if (this.toolChanges !== tools) log.code(line, CODE_T + this.tool);
    log.hole = null;
    log.frame(this.outXf, this.shift, ZERO3, 1);
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const pole = /^CC(?:\s|$)/i.test(b.text) && this.cc ? [0, 1, 2].map((a) => (a === a0 ? this.cc![0] : a === a1 ? this.cc![1] : this.pos[a]!)) : null;
    if (pole) log.pole(this.outPoint(pole));
    this.logEnd(pole ?? this.pos, /^(?:LP|CP|CTP)\s/i.test(b.text));
  }
  private logEnd(p: ArrayLike<number>, polar = false): void {
    if (this.log && (polar || this.outXf || this.shift.some((v) => v))) this.log.end(this.outPoint(p));
  }
  /** 블록을 돌기 앞: 갈래와 부르기, 코드, 식에 드는 Q의 값 */
  private logBegin(log: StepLog, b: HBlock): void {
    const { line } = b;
    const t = b.text.toUpperCase();
    log.begin(line, this.stack.length, 0, 0, this.mb.count);
    this.logShift = this.shift.slice();
    if (/^FN\s*(?:9|1[0-2])\s*:/.test(t)) log.flag(STEP_CTRL);
    else if (/^(?:FN\b|Q[LRS]?\d+\s*=|DECLARE\b)/.test(t)) log.flag(STEP_SET);
    else if (/^CALL\s+LBL\b/.test(t)) log.flag(/\bREP/.test(t) ? STEP_LOOP | STEP_CALL : STEP_CALL);
    else if (/^(?:CALL\s+PGM|CALL\s+SELECTED|SEL\s+PGM)\b/.test(t)) log.flag(STEP_CALL);
    else if (/^(?:LBL|END\s+PGM)\b/.test(t)) log.flag(STEP_BACK);
    if (/\bFMAX\b/.test(t)) log.flag(STEP_FAST);
    log.ask(qRefs(b.text).map((m) => this.q.get(m.name) ?? NaN));
    for (const m of t.matchAll(/(?:^|\s)M(\d+)(?=\s|$)/g)) log.code(line, CODE_M + Number(m[1]));
    const tool = /^TOOL\s+(?:CALL|DEF)\b/.exec(t);
    if (tool) log.word(line, tool[0]);
    const preset = /^CYCL\s+DEF\s+247\b.*Q339\s*=\s*\+?(\d+)/.exec(t);
    if (preset) log.word(line, `PRESET ${Number(preset[1])}`);
    if (/^(?:CYCL\s+DEF\s+32\.|FUNCTION|PLANE|TRANS|STOP)/.test(t)) log.word(line, t.replace(/\s+/g, ' '));
  }
  protected override missingProgram(name: string, msg: string, line: number): void {
    super.missingProgram(name, msg, line);
    this.log?.bad(NOT_FOUND(name), line);
  }
  protected override dwell(sec: number): void {
    if (sec > 0 && this.log) {
      this.log.wait(sec);
      this.log.code(this.logLine, CODE_DWELL + Math.min(1e9, Math.round(sec * 1000)));
    }
    super.dwell(sec);
  }
  private logLine = 0;
  private logInner = false;
  /** 블록에 들어설 때의 원점 이동(CYCL CALL POS는 도는 동안 바꾼다) */
  private logShift: readonly number[] = ZERO3;
  /** 사이클이 간 점을 적기 시작한다(여러 자리를 도는 블록은 이어서) */
  private logDrill(n: number): void {
    const { log } = this;
    if (!log) return;
    const fresh = !log.hole;
    if (fresh) this.logFeed = this.feed;
    const list = log.drill(n);
    if (fresh) {
      const at = (a: number): number => (this.known & (1 << a) ? this.pos[a]! - this.logShift[a]! : NaN);
      list.push(HOLE_FROM, at(0), at(1), at(2));
    }
    // 풀어 적지 않는 사이클의 점은 모으지 않는다
    if (!HEI_DRILLS.has(n)) log.hole = null;
    else [log.hole, this.logFed] = [list, NaN];
  }
  private logFed = NaN;
  /** 사이클을 부를 때의 이송: 사이클의 이송(Q206)은 그 안에서만 듣는다 */
  private logFeed = 0;

  /** 줄 i부터 블록 하나(~ 이어 쓰기 포함) */
  private readBlock(i: number): HBlock {
    let text = '';
    let note = '';
    let j = i;
    for (;;) {
      // 이어 쓰기 표시 ~는 주석(;) 뒤 줄 끝에 온다 — 주석을 떼기 전에 본다
      let t = sourceLine(this.src, j).trimEnd();
      const cont = t.endsWith('~');
      if (cont) t = t.slice(0, -1);
      const sc = indexOutsideQuotes(t, ';');
      if (sc >= 0) {
        note ||= t.slice(sc + 1).trim();
        t = t.slice(0, sc);
      }
      t = t.trim();
      text += (text ? ' ' : '') + t;
      j++;
      if (!cont || j >= this.src.lineCount) break;
    }
    // 블록 머리(건너뛰기 표시·번호) 떼기(DIN/ISO는 블록 끝 * 도)
    const hd = HEAD.exec(text)!;
    text = text.slice(hd[0].length).trim();
    if (this.iso) text = text.replace(/\s*\*\s*$/, '').trim();
    // 522차: 건너뛰기 스위치를 켰으면 `/` 블록을 실행하지 않는다 — 공구 정의(TOOL DEF·G99)만은 그대로(TNC 620 사용 설명서 81760x-02 16.7절 563쪽)
    if ((hd[1] || hd[2]) && this.o.blockDelete && !/^(?:TOOL\s+DEF|G99)\b/i.test(text)) text = '';
    return { line: i, next: j, toks: tokenize(text), text, note };
  }

  run(): void {
    // 여러 파일 작업이면 글 끝(마지막 파일 끝)에서도 불린 프로그램은 돌아간다(아래 구획 끝 확인)
    while (!this.ended && (this.pc < this.src.lineCount || this.multi)) {
      // 여러 파일을 함께 열었으면: 불린 프로그램은 자기 구획 끝에서 돌아가고, 주 프로그램은 다음 파일 앞에서 멈춘다
      if (this.multi) {
        const f = this.stack.findLast((x) => x.pgmEnd !== undefined);
        const end = f ? f.pgmEnd! : (this.pgmIndex()[0]?.end ?? this.src.lineCount);
        if (this.pc >= end) {
          if (this.returnPgm()) continue;
          break;
        }
      }
      if (++this.blocks > this.maxBlocks) {
        this.w.add(`실행 블록이 ${this.maxBlocks}개를 넘어 멈춤(끝없는 반복일 수 있음)`, this.pc);
        break;
      }
      // 53차: 이동 없이 도는 끝없는 고리
      if (this.idleStop(this.pc)) break;
      const b = this.readBlock(this.pc);
      this.pc = b.next;
      const { log } = this;
      const tools = this.toolChanges;
      if (log) {
        this.logLine = b.line;
        this.logBegin(log, b);
      }
      if (!b.toks.length) {
        if (b.note) this.listed(b.note);
        continue;
      }
      try {
        if (this.iso) {
          // DIN/ISO 블록을 평문 블록(하나 이상)으로 옮겨 같은 길로 실행
          for (const t of this.isoBlock(b.text, b.line)) {
            this.exec({ line: b.line, next: b.next, text: t, toks: tokenize(t), note: b.note });
            if (this.ended || this.pc !== b.next) break;
          }
        } else this.exec(b);
        // 596차: 멈춤은 그 블록의 이동 뒤다
        if (this.halted) this.noteBreak(BREAK_STOP, b.line);
        this.halted = false;
      } catch (err) {
        if (!(err instanceof ExprError)) throw err;
        this.w.add(`읽을 수 없는 블록 — ${err.message}`, b.line);
        log?.bad(BAD_BLOCK, b.line);
        // 53차: 깨진 블록이 든 끝없는 고리
        if (this.badBlockStop(b.line)) break;
      }
      if (log) this.logged(log, b, tools);
      if (this.mb.full()) {
        this.w.add(`이동이 ${this.maxMoves}개를 넘어 나머지는 읽지 않음`, b.line);
        this.noteCut(b.line);
        break;
      }
      // 54차: 같은 상태로 되돌아오는 끝없는 고리(증분 이동을 되풀이하는 CALL LBL·FN 9~12 뛰기)
      if (!this.ended && this.pc <= b.line && this.repeatStop(b.line, this.pc, this.blocks, () => this.hLoopSig())) {
        log?.bad(ENDLESS, b.line);
        break;
      }
    }
    if (this.blocks > this.maxBlocks || this.mb.full()) this.log?.bad(ENDLESS, this.logLine);
  }

  /** 54차: 고리 상태 서명 — 부르기 틀(번호·남은 횟수), 모달 사이클 부르기(M89), 고른 프로그램(SEL PGM)(repeatStop) */
  private hLoopSig(): string {
    return `${this.stack.map((f) => `${this.frameId(f)}.${f.reps}`).join(',')}|${this.modalCall}|${this.selPgm}`;
  }

  /** 54차: Q 변수 저장소 복사(고리 상태 판을 올리는 Map으로 — SL 윤곽을 읽고 되돌릴 때) */
  private copyQ(): Map<string, number> {
    const m = this.vmap<string, number>();
    for (const [k, v] of this.q) m.set(k, v);
    return m;
  }

  // ── DIN/ISO → 평문 ──
  /**
   * DIN/ISO 블록 하나를 평문 블록 글(하나 이상)로 옮긴다:
   * G00/G01 → L(FMAX), G02/G03 → C·CR(R), G05 → C(방향 그대로), G06 → CT, G10/G11 R H → LP, G12/G13/G15 H → CP, G16 R H → CTP(526차), I·J·K → CC(절대 원 중심),
   * G29 → CC(마지막 자리), G40/G41/G42 → R0/RL/RR, G90/G91 → I 붙임, G30/G31 → BLK FORM, G99 T L R → TOOL DEF, T G17 S → TOOL CALL,
   * G2xx → CYCL DEF, G79 → CYCL CALL, G83 P01… → 옛 쪼기 사이클 1, G54 → 사이클 7, G28 → 8, G73 H → 10, G72 F → 11, G80 A B C → 19,
   * G98 L n → LBL n, L n,m → CALL LBL n REP m, D00~D13 → FN, G04 F → 휴지, G38 → STOP, %이름 → 시작·끝(다른 이름이면 CALL PGM)
   */
  private isoBlock(text: string, line: number): string[] {
    this.isoNote = '';
    const t = text.trim();
    if (!t) return [];
    // %이름 G71: 처음이면 시작, 그다음(N99999999 %이름 …)은 끝, 다른 이름이면 프로그램 부르기
    let m = /^%([^\s*;]+)/.exec(t);
    if (m) {
      if (!this.isoSeenStart) {
        this.isoSeenStart = true;
        return [];
      }
      // 지금 프로그램 구획의 이름이면 끝(불린 프로그램이면 돌아간다)
      const nm = pgmBase(m[1]!);
      const here = this.pgmIndex()[this.sectionAt(line)];
      return (here ? here.names.includes(nm) : nm === pgmBase(this.name)) ? ['END PGM'] : [`CALL PGM ${m[1]}`];
    }
    // Q 공식(Q1 = …)·PLANE(572차 — 전에는 말없이 빠짐)은 그대로
    if (/^(?:Q[LRS]?\d+\s*=|PLANE\s)/i.test(t)) return [t];
    // D 함수: D00 Q1 P01 +5 / D01 Q1 P01 Q2 P02 +3 / D09 P01 +Q1 P02 +10 P03 5
    if ((m = /^D(\d+)\s+(.*)$/i.exec(t))) return [this.isoFn(+m[1]!, m[2]!, line)];
    // 낱말: 글자 + 값(+5·-2.5·Q3·+Q3), L n,m(부르기)
    const W: { k: string; v: string }[] = [];
    const re = /([A-Z]+)\s*((?:[-+]?(?:\d+\.?\d*|\.\d+)(?:,\d+)?)|[-+]?Q[LRS]?\d+)?/gi;
    let mm: RegExpExecArray | null;
    let rest = '';
    while ((mm = re.exec(t))) {
      const k = mm[1]!.toUpperCase();
      // 사이클 이름(BOHREN 등)·이름 뒤 Q 대입은 그대로 넘긴다
      if (/^Q[LRS]?$/.test(k) && t[re.lastIndex] === '=') {
        rest = t.slice(mm.index);
        break;
      }
      W.push({ k, v: mm[2] ?? '' });
    }
    const gs = W.filter((w) => w.k === 'G').map((w) => Math.round(parseFloat(w.v)));
    const word = (k: string): string | undefined => W.find((w) => w.k === k)?.v;
    const has = (k: string): boolean => W.some((w) => w.k === k);
    const out: string[] = [];
    // 모드
    for (const g of gs) {
      if (g === 90) this.isoAbs = true;
      else if (g === 91) this.isoAbs = false;
      else if (g === 40) this.isoComp = 0;
      else if (g === 41) this.isoComp = 1;
      else if (g === 42) this.isoComp = 2;
      else if ([0, 1, 2, 3, 5, 6, 7, 10, 11, 12, 13, 15, 16].includes(g)) this.isoMot = g;
    }
    const inc = this.isoAbs ? '' : 'I';
    const sgn = (v: string): string => (/^[-+]/.test(v) ? v : `+${v}`);
    const axes = (letters: string[]): string =>
      letters
        .filter((a) => has(a))
        .map((a) => `${inc}${a}${sgn(word(a)!)}`)
        .join(' ');
    const ms = W.filter((w) => w.k === 'M').map((w) => `M${w.v}`);
    // 451차: 값만 빈 F(`G01 X+10 F`·`F+` — 낱말 정규식 값 '')는 ` F`로 옮겨져 평문이 말없이 버렸다(앞 이송 그대로 — 그림은
    // F 없는 블록과 같음). 어떻게 옮길지 설명서 근거가 없어 빈 F는 옮기지 않고, 이송을 쓰는 블록(G79·이동)에서 391차 좌표 낱말 꼴로 알림
    const emptyWord = (k: string): void => this.w.add(`DIN/ISO 낱말 '${k}'의 값을 읽지 못해 무시함`, line);
    const fv = word('F');
    const feed = fv ? ` F${fv}` : '';
    const g = (n: number): boolean => gs.includes(n);
    // 블록 꼴
    if (g(30) || g(31)) {
      const ax = g(18) ? 'Y' : g(19) ? 'X' : 'Z';
      return [g(30) ? `BLK FORM 0.1 ${ax} ${axes(['X', 'Y', 'Z'])}` : `BLK FORM 0.2 ${axes(['X', 'Y', 'Z'])}`];
    }
    if (g(99) && has('T')) {
      // 426차: L·R 낱말이 없으면 말없이 L+0·R+0으로 옮겼다(R이 없으면 공구 반지름 0) — 옮기는 글은 그대로 두고 424차 꼴로 알림
      // 448차: 값만 빈 L·R(`G99 T1 L R5`·`R+` — 낱말 정규식이 값 '')는 낱말이 있어 위 검사를 지나 말없이 `L+`·`R+`로 옮겨졌고
      // 평문 TOOL DEF가 `R+`를 읽지 못해 공구 반지름을 모르게 됐다 — 428차 G04 꼴로 빠진 값과 같게 0으로 옮기고 같은 알림
      const miss = ['L', 'R'].filter((k) => !word(k));
      if (miss.length) this.w.add(`G99(공구 정의)에 ${miss.join('·')} 값이 없어 0으로 봄`, line);
      return [`TOOL DEF ${word('T')} L${sgn(word('L') || '0')} R${sgn(word('R') || '0')}`];
    }
    if (has('T')) {
      const ax = g(18) ? 'Y' : g(19) ? 'X' : 'Z';
      // 452차: 값만 빈 S·F·DL·DR(`T1 G17 S`·`F+`)은 ` S` 꼴로 옮겨져 평문 TOOL CALL이 말없이 버렸다(그림은 그 낱말 없는 블록과
      // 같음) — 451차 빈 F 꼴로 옮기지 않고 알림
      // 453차: 값만 빈 T(`T G18`·`T+`)는 `TOOL CALL  Y`(빈 칸 둘)로 옮겨져, 셋째 낱말을 공구 번호·넷째를 축으로 읽는 평문이
      // 축을 잃어 작업 평면이 바뀌지 않았다(그 뒤 원호가 앞 평면에) — 빈 값은 옮기지 않고 알림. 공구 번호 자리에는 평문이 번호 없는
      // TOOL CALL에 쓰는 지금 공구를 넣어(공구 그대로) 그 블록의 평면(G17/G18/G19)은 옮긴다
      let t = word('T');
      if (!t) {
        emptyWord('T');
        t = String(this.tool >= 0 ? this.tool : 0);
      }
      const keys = ['S', 'F', 'DL', 'DR'].filter(has);
      for (const k of keys) if (!word(k)) emptyWord(k);
      const extra = keys
        .filter((k) => word(k))
        .map((k) => ` ${k}${word(k)}`)
        .join('');
      out.push(`TOOL CALL ${t} ${ax}${extra}`);
      if (ms.length) out.push(ms.join(' '));
      return out;
    }
    if (g(98) && has('L')) {
      // 451차: 값만 빈 L(`G98 L`·`L+`)은 `LBL `(이름 없는 표지)로 옮겨져 평문이 말없이 넘겼다 — 어느 표지로 둘지 근거가 없어
      // 옮기지 않고(그림 그대로 — 이름 없는 LBL은 아무것도 하지 않았음) 빈 F와 같은 알림
      const lv = word('L');
      if (lv) return [`LBL ${lv}`];
      emptyWord('L');
      return [];
    }
    // 395차: L n,m의 m을 낱말 정규식의 `,\d+`로만 읽어 글자·Q 변수·빠진 값·음수(L1,abc·L1,Q5·L1,·L1,-2)는 부르기 블록이
    // 경고 없이 빠지고, 소수·지수 글(L1,2.5·L1,1E400)은 앞 자릿수만큼 반복했다 — 쉼표 뒤 글을 그대로 REP로 넘겨 394차 평문 꼴
    // (수 글만 읽고 그 밖은 반복하지 않되 알림)을 따른다. m이 수 글 0이면 앞 그대로 반복 없는 부르기
    const lc = has('L') ? /(?:^|[^A-Z])L\s*([-+]?(?:\d+\.?\d*|\.\d+)),([^\s*;]*)/i.exec(t) : null;
    if (lc) return [/^\d+$/.test(lc[2]!) && +lc[2]! === 0 ? `CALL LBL ${lc[1]}` : `CALL LBL ${lc[1]} REP ${lc[2]}`.trim()];
    if (g(38)) return ['STOP'];
    if (g(4)) {
      // 427차: F가 없으면 휴지 0으로 옮겨 경고 없이 넘겼다 — 그림은 같으므로 그대로 두고 426차 G99 꼴(「…가 없어 …로 봄」)로 알림
      // 428차: 값만 빈 F(`G04 F`·`G04 F+` — 낱말 정규식이 값 '')는 낱말이 있어 위 검사를 지나 말없이 0초가 됐다 — 같은 알림
      const f = word('F');
      if (!f) this.w.add('G04(휴지)에 F가 없어 0초로 봄', line);
      return [`DWELL ${f || '0'}`];
    }
    const big = gs.find((n) => n >= 200 && n <= 299);
    if (big !== undefined) return [`CYCL DEF ${big} ${rest || W.filter((w) => w.k !== 'G').map((w) => w.k + w.v).join(' ')}`.trim()];
    // 48차 SL 사이클: G120~G124 → 사이클 20~24(설명서 9.4~9.8절의 ISO 이름), G37 → 사이클 14(9.2절 — 표지 번호는 P01 1 P02 2 꼴의 P 값으로 읽음)
    // 49차: G125 → 사이클 25(9.10절 292쪽). G270은 위의 200번대로 사이클 270
    const sl = gs.find((n) => n >= 120 && n <= 125);
    if (sl !== undefined) return [`CYCL DEF ${sl - 100} ${rest || W.filter((w) => w.k !== 'G').map((w) => w.k + w.v).join(' ')}`.trim()];
    // 608차: G62 T0.05 = 사이클 32(TNC 410·426·430 DIN/ISO 설명서 「N78 G62 T0.05」)
    if (g(62)) return ['CYCL DEF 32.0', `CYCL DEF 32.1 ${/(T\s*[-+]?(?:\d+\.?\d*|\.\d+|Q\d+))/i.exec(t)?.[1] ?? ''}`.trim()];
    if (g(37)) return ['CYCL DEF 14.0', `CYCL DEF 14.1 ${[...t.matchAll(/P\d+\s*\+?(\d+)/gi)].map((m) => m[1]).join(' /')}`];
    if (g(79)) {
      if (fv === '') emptyWord('F');
      // 521차: G79:G01 X Y Z(평문 CYCL CALL POS) — 좌표가 있으면 그 자리에서 부른다(G79:G00이면 급속)
      const at = axes(['X', 'Y', 'Z']);
      return [`CYCL CALL${at && ` POS ${at}${g(0) ? ' FMAX' : ''}`}${feed}${ms.length ? ' ' + ms.join(' ') : ''}`];
    }
    if (g(83) || g(84)) {
      // 옛 사이클 1(쪼기)·2(탭): P01 안전 거리 P02 깊이 P03 절입(탭은 휴지) P04 휴지(탭은 이송) P05 이송
      const pv = (k: string): string => {
        const r = new RegExp(`P0?${k}\\s*([-+]?(?:\\d+\\.?\\d*|\\.\\d+|Q\\d+))`, 'i').exec(t);
        return r ? r[1]! : '0';
      };
      if (g(83)) return ['CYCL DEF 1.0', `CYCL DEF 1.1 SET UP ${pv('1')}`, `CYCL DEF 1.2 DEPTH ${pv('2')}`, `CYCL DEF 1.3 PECKG ${pv('3')}`, `CYCL DEF 1.4 DWELL ${pv('4')}`, `CYCL DEF 1.5 F${pv('5')}`];
      return ['CYCL DEF 2.0', `CYCL DEF 2.1 SET UP ${pv('1')}`, `CYCL DEF 2.2 DEPTH ${pv('2')}`, `CYCL DEF 2.3 DWELL ${pv('3')}`, `CYCL DEF 2.4 F${pv('4')}`];
    }
    // 425차: X·Y·Z 아닌 축 낱말(회전축 A·B·C·평행축 U·V·W — `G54 X+10 A+90`)은 옮기는 글에 들지 않아 경고 없이 빠졌다 —
    // 이 뷰어는 그 축의 원점 이동을 그리지 않으므로 그림은 그대로 두고 낱말마다 알림(평문 `CYCL DEF 7.1 A+90`은 401차부터 알림)
    if (g(54)) {
      for (const w of W) if (/^[ABCUVW]$/.test(w.k)) this.w.add(`DIN/ISO G54(원점 이동)의 낱말 '${w.k}${w.v}'은(는) 무시함`, line);
      return ['CYCL DEF 7.0', ...['X', 'Y', 'Z'].filter(has).map((a, k) => `CYCL DEF 7.${k + 1} ${inc}${a}${sgn(word(a)!)}`)];
    }
    // 427차: G28(대칭)도 X·Y·Z 낱말만 옮겨 회전축·평행축 낱말(`G28 X A`)이 경고 없이 빠졌다 — 그 축의 대칭은 그리지 않으므로
    // 425차 G54 꼴대로 그림은 그대로 두고 낱말마다 알림
    if (g(28)) {
      for (const w of W) if (/^[ABCUVW]$/.test(w.k)) this.w.add(`DIN/ISO G28(대칭)의 낱말 '${w.k}${w.v}'은(는) 무시함`, line);
      return ['CYCL DEF 8.0', `CYCL DEF 8.1 ${['X', 'Y', 'Z'].filter(has).join(' ')}`.trim()];
    }
    // 424차: H·F 낱말이 없으면 `ROT+0`·`SCL1`로 옮겨 앞서 건 회전·배율을 말없이 풀었다 — 「풂」으로 읽을지 앞 변환을 둘지는
    // 설명서 근거가 없는 결정 거리라 그림은 그대로 두고 Fanuc G68·G51 꼴(「…이 없어 0도로 봄」·「1로 봄」)로 알림.
    // 값만 빈 낱말(`G73 H`·`G72 F`)은 평문 길에서 이미 알리며 앞 변환 그대로라 그대로
    if (g(73)) {
      if (!has('H')) this.w.add('G73(회전)에 H가 없어 0도로 봄', line);
      return ['CYCL DEF 10.0', `CYCL DEF 10.1 ${inc}ROT${sgn(word('H') ?? '0')}`];
    }
    if (g(72)) {
      if (!has('F')) this.w.add('G72(배율)에 F가 없어 1로 봄', line);
      return ['CYCL DEF 11.0', `CYCL DEF 11.1 SCL${word('F') ?? '1'}`];
    }
    // 572차: G80 A B C = 사이클 19(각이 없으면 끔) — 전에는 「지원하지 않음」
    if (g(80)) return [`CYCL DEF 19.1 ${['A', 'B', 'C'].filter(word).map((a) => `${a}${sgn(word(a)!)}`).join(' ')}`.trim()];
    if (g(53)) {
      this.w.add('DIN/ISO G53(원점 표)는 읽지 않음', line);
      return [];
    }
    // G24 R = 모따기 길이, G25 R = 둥글리기 반지름(F = 이송) → 평문 CHF·RND
    if (g(24) || g(25)) {
      const r = word('R');
      const f = word('F');
      if (r === undefined) {
        this.w.add(`${g(24) ? 'G24(모따기)' : 'G25(둥글리기)'}에 R이 없어 모서리 그대로 그림`, line);
        return [];
      }
      // 452차: 값만 빈 F(`G25 R1 F`)는 ` F`로 옮겨져 평문 RND·CHF가 말없이 버렸다(그림은 F 없는 모서리와 같음) — 옮기지 않고 알림.
      // 값만 빈 R은 평문 RND·CHF가 이미 「…이 없어 모서리 그대로 그림」으로 알려 그대로
      if (f === '') emptyWord('F');
      return [`${g(24) ? `CHF ${r}` : `RND R${r}`}${f ? ` F${f}` : ''}`];
    }
    // 475차: 알림은 여기서 내지 않고 옮긴 직선(L)에 넘김 — 끝점을 셈하기 전이라 넘쳐 그리지 않을 이동에도 「그림」이 나왔다(아래 return 앞에서 L이 없으면 전과 같이)
    if (g(26) || g(27)) this.isoNote = 'APPR·DEP(접근·이탈)는 끝점까지 직선으로 그림';
    if (fv === '') emptyWord('F');
    // 원 중심(극) I·J·K, G29 = 마지막 자리
    const ijk = ['I', 'J', 'K'].filter(has);
    if (ijk.length) out.push(`CC ${ijk.map((k) => `${inc}${'XYZ'['IJK'.indexOf(k)]}${sgn(word(k)!)}`).join(' ')}`);
    if (g(29)) out.push('CC');
    // 이동
    let xyz = axes(['X', 'Y', 'Z']);
    // 580차: 기울인 평면 뒤의 회전축 낱말(`G01 F2000 A+Q120 C+Q122` — 340 49x-04, 504쪽)도 직선에 옮긴다.
    // 581차: 평면이 없어도(`G01 A+30` = `L A+30`), 원호·극좌표 이동에 함께 적어도 옮긴다 — 전에는 말없이 빠져 공구 방향·견주기·깎기가 그 회전을 몰랐다.
    // 이동이 되지 않는 블록(원호가 켜진 채 회전축만)은 평문에 같은 꼴이 없어 알린다
    const turn = axes(['A', 'B', 'C']);
    const rot = turn && ` ${turn}`;
    const comp = this.isoComp === 1 ? 'RL' : this.isoComp === 2 ? 'RR' : 'R0';
    const tail = `${feed}${ms.length ? ' ' + ms.join(' ') : ''}`;
    const mot = this.isoMot;
    // 526차: G16(극좌표 접선 원호 — 끝점 R·H, 검색 요지)은 평문 CTP. 전에는 G12~G15처럼 CP로 옮겨 R을 버리고 극 둘레로 돌았다
    const lpCtp = mot === 10 || mot === 11 || mot === 16;
    const hasPolar = has('H') || (has('R') && lpCtp);
    // 극좌표 직선(G10·G11)이 켜진 채 회전축만 적은 블록도 자리가 그대로인 직선이다
    const only = !!rot && !xyz && ([0, 1, 7].includes(mot) || ((mot === 10 || mot === 11) && !hasPolar));
    if (only || (lpCtp ? hasPolar : mot >= 12 && mot <= 15 ? has('H') : !!xyz)) {
      xyz = (xyz + rot).trim();
      if (only || mot === 0 || mot === 1 || mot === 7) out.push(`L ${xyz} ${comp}${mot === 0 || mot === 10 ? ' FMAX' : ''}${tail}`);
      else if (mot === 2 || mot === 3) out.push(has('R') ? `CR ${xyz} R${sgn(word('R')!)} DR${mot === 2 ? '-' : '+'}${tail}` : `C ${xyz} DR${mot === 2 ? '-' : '+'}${tail}`);
      else if (mot === 5) out.push(`C ${xyz}${tail}`);
      else if (mot === 6) out.push(`CT ${xyz}${tail}`);
      else if (lpCtp) {
        const pr = has('R') ? ` ${this.isoAbs ? '' : 'I'}PR${sgn(word('R')!)}` : '';
        const pa = has('H') ? ` ${this.isoAbs ? '' : 'I'}PA${sgn(word('H')!)}` : '';
        out.push(mot === 16 ? `CTP${pr}${pa}${has('Z') ? ` ${inc}Z${sgn(word('Z')!)}` : ''}${rot}${tail}` : `LP${pr}${pa}${rot} ${comp}${mot === 10 ? ' FMAX' : ''}${tail}`);
      } else {
        const pa = ` ${this.isoAbs ? '' : 'I'}PA${sgn(word('H')!)}`;
        const z = has('Z') ? ` ${inc}Z${sgn(word('Z')!)}` : '';
        out.push(`CP${pa}${z}${rot}${mot === 12 ? ' DR-' : mot === 13 ? ' DR+' : ''}${tail}`);
      }
    } else {
      for (const [k, a] of ['A', 'B', 'C'].entries()) {
        if (!has(a)) continue;
        this.w.add(`DIN/ISO 원호 블록에 혼자 적은 회전축 낱말 '${a}${word(a)}'은(는) 무시함`, line);
        this.loseTurn(k);
      }
      if (feed || ms.length || gs.some((n) => n >= 40 && n <= 42)) out.push(`L ${comp}${tail}`.trim());
    }
    // 475차: 옮긴 줄에 직선(L)이 없으면(원호·극좌표·이동 없음) G26·G27 알림은 전과 같이 여기서
    if (this.isoNote && !out.some((s) => s.startsWith('L '))) {
      this.w.add(this.isoNote, line);
      this.isoNote = '';
    }
    return out;
  }

  /** D 함수 → FN 글 */
  private isoFn(k: number, body: string, line: number): string {
    const toks = body.trim().split(/\s+/);
    const target = /^Q[LRS]?\d+$/i.test(toks[0] ?? '') ? toks.shift()! : '';
    // P01 값 P02 값 P03 값
    const p: string[] = [];
    for (let i = 0; i < toks.length; i++) {
      const m = /^P0?(\d)$/i.exec(toks[i]!);
      if (!m) continue;
      const val = toks[++i];
      if (val !== undefined) p[+m[1]! - 1] = val;
    }
    // 426차: 빠진 P 값·매개(줄 끝 `P01` 뒤 값 없음·적지 않은 P0n)를 말없이 0으로 옮겼다(Q 값·건너뛰기 표지가 바뀜) —
    // 옮기는 글(0)은 그대로 두고 424차 꼴로 알림. 쓰는 매개 수: D00·D05~D07 하나, D01~D04·D08·D13 둘, D09~D12 셋(셋째는 표지)
    const need = k === 0 || (k >= 5 && k <= 7) ? 1 : (k >= 1 && k <= 4) || k === 8 || k === 13 ? 2 : k >= 9 && k <= 12 ? 3 : 0;
    for (let i = 0; i < need; i++)
      if (p[i] === undefined) this.w.add(`D${String(k).padStart(2, '0')} 함수에 P${String(i + 1).padStart(2, '0')} 값이 없어 0으로 봄`, line);
    const v = (i: number): string => p[i] ?? '0';
    switch (k) {
      case 0:
        return `FN 0: ${target} = ${v(0)}`;
      case 1:
        return `FN 1: ${target} = ${v(0)} + ${v(1)}`;
      case 2:
        return `FN 2: ${target} = ${v(0)} - ${v(1)}`;
      case 3:
        return `FN 3: ${target} = ${v(0)} * ${v(1)}`;
      case 4:
        return `FN 4: ${target} = ${v(0)} DIV ${v(1)}`;
      case 5:
        return `FN 5: ${target} = SQRT ${v(0)}`;
      case 6:
        return `FN 6: ${target} = SIN ${v(0)}`;
      case 7:
        return `FN 7: ${target} = COS ${v(0)}`;
      case 8:
        return `FN 8: ${target} = ${v(0)} LEN ${v(1)}`;
      case 9:
      case 10:
      case 11:
      case 12:
        return `FN ${k}: IF ${v(0)} ${['EQU', 'NE', 'GT', 'LT'][k - 9]} ${v(1)} GOTO LBL ${v(2)}`;
      case 13:
        return `FN 13: ${target} = ${v(0)} ANG ${v(1)}`;
      case 14:
        return 'FN 14: ERROR';
    }
    this.w.add(`D${String(k).padStart(2, '0')} 함수는 지원하지 않음`, line);
    return '';
  }

  // ── 값 ──
  private value(s: string): number {
    const t = s.trim();
    if (t === '') throw new ExprError('값 없음');
    const n = Number(t);
    if (Number.isFinite(n)) return n;
    return this.expr(t);
  }
  private expr(e: string): number {
    const v = evalMprExpr(e.replace(/\bDIV\b/gi, '/'), {
      get: (name) => {
        const k = name.toUpperCase();
        if (/^Q[LRS]?\d+$/.test(k)) {
          this.log?.use(k, false, this.logLine, this.q.has(k));
          return this.q.get(k) ?? 0;
        }
        return undefined;
      },
      prefix: TNC_FUNCS,
    });
    // 53차: 넘침(1e300 * 1e300·1E999)·수가 아닌 값은 읽을 수 없는 블록으로(무한·NaN 좌표가 경로에 들어갔다 — 퍼징에서 찾음)
    if (!Number.isFinite(v)) throw new ExprError('값이 유한한 수가 아님(0으로 나눔·넘침)');
    return v;
  }

  // ── 이송 낱말 ──
  /** 523차: 지금 이송(F AUTO의 이송)이 FU(회전당)·FZ(날당)면 그 꼴과 값, F면 null */
  private fw: TncFeed = null;
  private autoFw: TncFeed = null;

  /** FU·FZ → F와 같은 단위의 이송: FU는 × 회전수(M136 회전당 이송이면 그대로), FZ는 날 수를 몰라 0 */
  private perRev(f: NonNullable<TncFeed>): number {
    return f.z ? 0 : f.v * this.feedDiv * (this.feedMode === 95 ? 1 : this.speed);
  }

  /**
   * 523차: 이송 낱말(F·FU·FZ)이면 F 단위 이송과 꼴, 아니면 null. FU = mm/회전, FZ = mm/날 — 전에는 둘을 경고 없이 버려 앞 이송 그대로 셌다.
   * 프로그램에는 날 수가 없어 FZ는 속도를 셈하지 못한다고 알리고 시간에서 뺀다
   */
  private feedWord(w: string, line: number): { feed: number; fw: TncFeed } | null {
    const m = /^F([UZ]?)([+-]?(?:[\d.]+|Q.+))$/i.exec(w);
    if (!m) return null;
    const v = this.value(m[2]!);
    if (!m[1]) return { feed: v, fw: null };
    const fw = { z: m[1].toUpperCase() === 'Z', v };
    if (fw.z) this.w.add('날당 이송 FZ는 날 수를 몰라 시간 계산에서 뺌', line);
    return { feed: this.perRev(fw), fw };
  }

  /** 블록의 이송 낱말로 모달 이송을 정한다(있으면 true) */
  private setFeed(T: readonly string[], line: number): boolean {
    let any = false;
    for (let i = 0; i < T.length; i++) {
      const f = afterM128(T, i) ? null : this.feedWord(T[i]!, line);
      if (f) [any, this.feed, this.fw] = [true, f.feed, f.fw];
    }
    return any;
  }

  /** F AUTO = TOOL CALL의 이송 */
  private auto(): number {
    return this.autoFw ? this.perRev(this.autoFw) : this.autoFeed;
  }

  /** 523차: 사이클 값 — 이송 자리의 낱말 꼴(FAUTO·FMAX = 99999·FU·FZ)도. 전에는 블록이 「읽을 수 없는 블록」으로 빠져 구멍이 없었다 */
  private cycleValue(s: string, line: number): number {
    const u = s.toUpperCase();
    return u === 'FAUTO' ? this.auto() : u === 'FMAX' ? 99999 : (this.feedWord(s, line)?.feed ?? this.value(s));
  }

  protected override noFeed(line: number): void {
    if (!this.fw?.z) super.noFeed(line);
  }

  // ── 실행 ──
  private exec(b: HBlock): void {
    const T = /\bM140\b/i.test(b.text) ? this.toolBack(b) : b.toks;
    if (!T.length) return;
    // 579차: M129는 그 블록의 이동 뒤에 끈다(정한 것 — 공구를 들어 올리며 함께 적는 꼴)
    if (this.tcpEnd) this.setTcp((this.tcpEnd = false));
    const t0 = T[0]!.toUpperCase();
    const t1 = (T[1] ?? '').toUpperCase();
    const line = b.line;
    // PATTERN DEF 요소를 이어 쓰기(~) 없이 다음 줄에 쓴 꼴(2018년 설명서 예처럼 블록 번호 없이 POS1( … )·ROW1( … ))도 그 패턴에 더한다
    if (this.patternOpen && PATTERN_ITEM.test(t0)) return this.patternDef(b.text, line, true);
    this.patternOpen = false;
    if (t0 === '*' || t0.startsWith('*')) return; // 구조 주석
    if (t0 === 'BEGIN') return;
    if (t0 === 'END' && t1 === 'PGM') {
      if (!this.returnPgm()) this.ended = true;
      return;
    }
    if (t0 === 'DWELL') {
      // DIN/ISO G04 F(초)
      this.dwell(this.value(t1 || '0'));
      return;
    }
    if (t0 === 'BLK' && t1 === 'FORM') return this.blkForm(T, line);
    if (t0 === 'TOOL' && t1 === 'DEF') {
      const n = parseInt(T[2] ?? '', 10);
      const r = findWord(T, 'R');
      if (Number.isFinite(n) && r !== undefined) {
        const rv = this.value(r);
        // 627차: 적은 반지름이 주석의 지름보다 먼저다(공구 목록을 앞에서 읽었을 수 있다)
        const had = this.toolInfo.get(n);
        if (had && !this.toolR.has(n)) delete had.diameter;
        this.toolR.set(n, rv);
        this.setToolInfo(n, { diameter: 2 * rv });
      }
      if (Number.isFinite(n) && b.note) this.named(n, b.note);
      return;
    }
    if (t0 === 'TOOL' && t1 === 'CALL') return this.toolCall(T, line, b.note);
    if (t0 === 'CYCL' && t1 === 'DEF') {
      const c = this.cycle;
      this.cyclDef(T, line);
      // 572차: 새 가공 사이클을 정의하면 M89가 꺼진다(afterMove)
      if (this.cycle !== c) this.modalCall = false;
      return;
    }
    if (t0 === 'PATTERN' && t1 === 'DEF') return this.patternDef(b.text, line, false);
    if (t0 === 'SEL' && t1 === 'PATTERN') {
      // 점 표를 고르면 PATTERN DEF 패턴은 끝난다(점 표 파일은 읽지 않는다 — 경고는 34차 전과 같다)
      this.pattern = null;
      this.patternTable = true;
      this.w.add('SEL 블록은 지원하지 않음', line);
      this.mWords(T, line, false);
      return;
    }
    if (t0 === 'CYCL' && t1 === 'CALL') {
      if ((T[2] ?? '').toUpperCase() === 'PAT') return this.cycleCallPat(T, line);
      if ((T[2] ?? '').toUpperCase() === 'POS') return this.cycleCallPos(T.slice(2), line);
      this.setFeed(T, line);
      this.mWords(T, line, true);
      return this.cycleCall(line);
    }
    if (t0 === 'GLOBAL' && t1 === 'DEF') {
      // GLOBAL DEF 125 POSITIONING의 Q345(CYCL CALL PAT 위치 높이 — 34차)만 읽는다. 다른 기본값은 읽지 않고 경고도 34차 전과 같다
      for (const w of T.slice(2)) {
        const m = /^Q345=(.+)$/i.exec(w);
        if (m) this.q.set('Q345', this.value(m[1]!));
      }
      // 637차: 읽은 것을 모른다고 하지 않는다(빈 이동 줄이기가 이 줄을 더한다)
      if (T[2] !== '125') this.w.add(`알 수 없는 블록 '${t0}'`, line);
      return;
    }
    if (t0 === 'LBL') {
      // LBL 0 = 부프로그램 끝(부른 곳으로 돌아간다). 다른 LBL은 표지일 뿐
      const f = this.stack[this.stack.length - 1];
      if ((T[1] === '0' || T[1] === '"0"') && f && f.pgmEnd === undefined) {
        if (f.reps > 1) {
          f.reps--;
          this.pc = f.start;
        } else {
          this.stack.pop();
          this.pc = f.ret;
        }
      }
      return;
    }
    if (t0 === 'CALL' && t1 === 'LBL') return this.callLbl(T, line);
    if (t0 === 'CALL' && t1 === 'PGM') return this.callPgm(/^CALL\s+PGM\s+("[^"]*"|\S+)/i.exec(b.text)?.[1] ?? '', line);
    // SEL PGM 이름 … CALL SELECTED PGM: 고른 프로그램 부르기
    if (t0 === 'SEL' && t1 === 'PGM') {
      this.selPgm = /^SEL\s+PGM\s+("[^"]*"|\S+)/i.exec(b.text)?.[1] ?? null;
      return;
    }
    if (t0 === 'CALL' && t1 === 'SELECTED') {
      if (this.selPgm) return this.callPgm(this.selPgm, line);
      this.w.add('CALL SELECTED PGM: 앞에 SEL PGM이 없음', line);
      return;
    }
    if (t0 === 'FN') return this.fn(b, line);
    if (/^Q[LRS]?\d+$/.test(t0) || /^Q[LRS]?\d+=/.test(t0)) return this.qAssign(b.text);
    if (t0 === 'L') {
      // 475차: DIN/ISO G26·G27을 옮긴 직선이면 그 알림을 linear에 — 끝점을 안 뒤 한도 안일 때만(423차 평문 APPR·DEP 꼴)
      const note = this.isoNote;
      this.isoNote = '';
      return this.linear(T, line, note);
    }
    // 577차: 3차원 공구 보정이 있는 직선 LN X Y Z NX NY NZ TX TY TZ — iTNC 530 사용 설명서(340 422, manualsdir 798663) 174쪽의 예
    // 「LN X+31.737 Y+21.954 Z+33.165 NX+0.2637581 … F1000 M128」, 델타 값의 합만큼 법선 쪽으로 옮긴다. 전에는 「알 수 없는 블록」으로 건너뛰어 그 길이 통째로 없었다
    if (t0 === 'LN') return this.linear(T, line, LN_NOTE);
    // 'L' 없이 좌표로 시작하는 블록(예: "8 A+180 R0 FMAX")도 직선으로
    if (/^I?[XYZABCUVW][+-]/.test(t0)) return this.linear(['L', ...T], line);
    if (t0 === 'CC') return this.pole(T);
    if (t0 === 'C') return this.circle(T, line);
    if (t0 === 'CR') return this.circleR(T, line);
    if (t0 === 'CT') return this.circleT(T, line);
    if (t0 === 'CTP') return this.circleT(T, line, true);
    if (t0 === 'LP') return this.linearPolar(T, line);
    if (t0 === 'CP') return this.circlePolar(T, line);
    if (t0 === 'FPOL' || t0 === 'FL' || t0 === 'FLT' || t0 === 'FC' || t0 === 'FCT') return this.fk(t0, T, line);
    if (t0 === 'FSELECT') {
      this.w.add('FSELECT(FK 해 고르기)는 무시함 — 한 블록으로 정해지는 해만 그림', line);
      return;
    }
    if (t0 === 'TRANS') return this.transDatum(T, line);
    if (t0 === 'PLANE') {
      this.planeDef(b.text, line);
      this.mWords(T, line, false);
      return;
    }
    if (t0 === 'RND' || t0 === 'CHF') return this.cornerBlock(t0, T, line);
    if (t0.startsWith('APPR') || t0.startsWith('DEP')) {
      if (this.apprDep(T, line)) return;
      // 423차: 알림은 linear가 끝점을 셈한 뒤 그 직선이 한도 안일 때만 — 넘쳐 그리지 않을 이동에는 BAD_COORD 하나만
      return this.linear(T, line, 'APPR·DEP(접근·이탈)는 끝점까지 직선으로 그림');
    }
    if (t0 === 'FUNCTION' && /^(?:RESET\s+)?TCPM\b/i.test(T.slice(1).join(' '))) {
      // 579차: FUNCTION TCPM … AXIS POS|SPAT PATHCTRL AXIS|VECTOR, FUNCTION RESET TCPM(iTNC 530 사용 설명서 340 49x-07, 491쪽)
      this.setTcp(t1 === 'TCPM', /PATHCTRL\s+VECTOR/i.test(b.text), /AXIS\s+SPAT/i.test(b.text));
      this.axisFeed = T.some((w, i) => /^CONT$/i.test(w) && /^F$/i.test(T[i - 1] ?? ''));
      if (this.kin) return;
    }
    if (t0 === 'STOP' || t0 === 'FUNCTION' || t0 === 'TCH' || t0 === 'PATTERN' || t0 === 'SEL' || t0 === 'DECLARE') {
      if (t0 !== 'STOP') this.w.add(`${t0} 블록은 지원하지 않음`, line);
      else this.halted = true;
      this.mWords(T, line, false);
      return;
    }
    if (/^M\d+$/.test(t0)) {
      this.mWords(T, line, false);
      return;
    }
    this.w.add(`알 수 없는 블록 '${t0}'`, line);
  }

  /**
   * 572차: M140 MB… F…(공구 축 방향 물러나기) — 블록 처음에 듣고 그 블록에만(iTNC 530 사용 설명서 253쪽 「M140 becomes effective at the start of the block」).
   * 이송은 MB 뒤의 F, 없으면 급속이고 기운 평면이면 그 공구 축으로, MB MAX는 이동 한계까지(M91처럼 안전 높이로 추정). 전에는 그리지 않은 채
   * 뒤의 F가 다음 이동의 이송까지 바꿨다. 읽은 낱말을 뺀 블록을 돌려준다 — 값을 읽지 못하면 그대로(mWords가 알림)
   */
  private toolBack(b: HBlock): string[] {
    const T = b.toks;
    const i = T.findIndex((w) => /^M140$/i.test(w));
    const mb = /^MB(.*)$/i.exec(T[i + 1] ?? '');
    let n = i + 2;
    const v = mb ? mb[1] || (T[n++] ?? '') : '';
    const max = /^MAX$/i.test(v);
    if (i < 0 || this.cap || !(max || /^[+-]?(?:[\d.]+|Q[LR]?\d+)$/i.test(v))) return T;
    const f = this.feedWord(T[n] ?? '', b.line);
    if (f || /^FMAX$/i.test(T[n] ?? '')) n++;
    const kind = f ? MOVE_FEED : MOVE_RAPID;
    const a = PLANE_AXES[this.plane]![2];
    const feed = this.feed;
    if (f) this.feed = f.feed;
    if (max) {
      this.machSafeAxes = 1 << a;
      this.w.add('M140 기계 좌표 쪽 이동 — 작업 원점의 기계 위치를 몰라 공구 축을 안전 높이(경로 맨 위 + 여유)로 그림', b.line);
      this.machineRetract(1 << a, b.line, kind);
    } else if (this.known & (1 << a)) {
      const to = Array.from(this.pos);
      to[a] = to[a]! + this.value(v);
      this.emit(kind, to[0]!, to[1]!, to[2]!, b.line);
    }
    this.feed = feed;
    return [...T.slice(0, i), ...T.slice(n)];
  }

  /**
   * RND R…(모서리 둥글리기, R = 반지름)·CHF …(모따기, 값 = 모서리에서 앞뒤 요소를 따라 자르는 길이), 둘 다 F = 그 부분의 이송(선택).
   * emitter의 requestCorner로 앞 요소 끝을 줄이고 호·직선을 넣는다. RND는 작업 평면 안의 직선·원호 어느 조합이든(앞뒤 요소에 접하는 호),
   * CHF는 Heidenhain 설명서대로 두 직선 사이 모서리에만(원호와 만나면 모서리 그대로, 경고)
   */
  private cornerBlock(t0: 'RND' | 'CHF', T: string[], line: number): void {
    let size: number | undefined;
    let feed: number | undefined;
    for (const w of T.slice(1)) {
      const u = w.toUpperCase();
      if (/^F[UZ]?[+-]?(?:[\d.]+|Q[LRS]?\d+)$/.test(u)) feed = this.feedWord(w, line)!.feed;
      else if (t0 === 'RND' && /^R[+-]?(?:[\d.]+|Q[LRS]?\d+)$/.test(u)) size = this.value(w.slice(1));
      else if (t0 === 'CHF' && /^L?[+-]?(?:[\d.]+|Q[LRS]?\d+)$/.test(u)) size = this.value(u.startsWith('L') ? w.slice(1) : w);
    }
    if (size === undefined) {
      this.w.add(t0 === 'RND' ? 'RND에 반지름 R이 없어 모서리 그대로 그림' : 'CHF에 길이가 없어 모서리 그대로 그림', line);
      return;
    }
    if (this.cap) {
      // 윤곽 부프로그램: 앞 요소 끝 모서리에 적어 두고 윤곽을 다 모은 뒤 다듬는다
      if (size !== 0) this.cap.corners.push({ at: this.cap.els.length - 1, kind: t0 === 'RND' ? 'round' : 'chamferLeg', size: Math.abs(size), chf: t0 === 'CHF', line });
      return;
    }
    this.requestCorner(t0 === 'RND' ? 'round' : 'chamferLeg', Math.abs(size), line, this.plane, t0, feed, t0 === 'CHF');
  }

  private blkForm(T: string[], line: number): void {
    const kind = T[2] ?? '';
    const pt = (): number[] => {
      const p = [NaN, NaN, NaN];
      for (const w of T.slice(3)) {
        const m = /^(I?)([XYZ])(.+)$/i.exec(w);
        if (!m) continue;
        const a = AXES.indexOf(m[2]!.toUpperCase());
        const v = this.value(m[3]!);
        p[a] = m[1] ? (this.blkMin?.[a] ?? 0) + v : v;
      }
      return p;
    };
    if (kind === '0.1') {
      this.blkMin = pt();
      const ax = (T[3] ?? 'Z').toUpperCase();
      this.plane = ax === 'Y' ? 1 : ax === 'X' ? 2 : 0;
    } else if (kind === '0.2') {
      const a = this.blkMin;
      if (a) this.blkMax = pt();
      const b = this.blkMax;
      if (a && b && [0, 1, 2].every((k) => Number.isFinite(a[k]!) && Number.isFinite(b[k]!)))
        this.setStock(
          {
            min: [Math.min(a[0]!, b[0]!), Math.min(a[1]!, b[1]!), Math.min(a[2]!, b[2]!)],
            max: [Math.max(a[0]!, b[0]!), Math.max(a[1]!, b[1]!), Math.max(a[2]!, b[2]!)],
          },
          line,
        );
      // 388차: 앞 0.1이 없거나 축이 빠져(NaN) 상자를 만들지 못하면 경고 없이 건너뛰던 것 — 읽지 못한 것은 알린다
      else this.w.add('공작물 상자(BLK FORM) 값을 읽지 못해 쓰지 않음', line);
    } else if (kind.toUpperCase() === 'CYLINDER') {
      // BLK FORM CYLINDER 축 R(또는 D) L — 축 방향으로 0에서 -L까지(추정), 둘레 상자로 그린다
      const r = findWord(T, 'R');
      const d = findWord(T, 'D');
      const l = findWord(T, 'L');
      const R = r !== undefined ? this.value(r) : d !== undefined ? this.value(d) / 2 : undefined;
      if (R !== undefined && l !== undefined) {
        const L = this.value(l);
        const ax = AXES.indexOf((T[3] ?? 'Z').toUpperCase());
        const min: [number, number, number] = [-R, -R, -R];
        const max: [number, number, number] = [R, R, R];
        const a = ax < 0 ? 2 : ax;
        min[a] = -L;
        max[a] = 0;
        if (this.setStock({ min, max }, line)) this.w.add('BLK FORM CYLINDER는 둘레 상자로 그림', line);
      }
      // 388차: R(D)·L을 읽지 못하면(지수 글 R2E15·빠짐 — findWord는 자릿수·Q 변수만) 줄 전체를 경고 없이 건너뛰던 것 — 알린다(지수를 받을지는 결정 거리)
      else this.w.add('공작물 상자(BLK FORM) 값을 읽지 못해 쓰지 않음', line);
    }
  }

  /**
   * 387차: 좌표 한도(COORD_MAX — 379차) 밖 공작물 상자는 쓰지 않고 알린다. 경고 없이 쓰여 장면 범위가 그 상자까지 늘고(맞춤에서 경로가 점)
   * 코어가 상자 꼭짓점을 빼 3D 보기 경고만 났다(이동 좌표 379차·호 381차와 같은 원칙). 쓰면 true
   */
  private setStock(box: Box3, line: number): boolean {
    if (![...box.min, ...box.max].every((v) => Math.abs(v) <= COORD_MAX)) {
      this.w.add('공작물 상자(BLK FORM) 좌표가 너무 커서 쓰지 않음', line);
      return false;
    }
    // 399차: 크기가 0인 축(0.1·0.2의 한 축이 같음·같은 점·CYLINDER R(D)·L 0)이 있으면 쓰지 않고 알린다 — 경고 없이 쓰여 깎기 탭 자동 소재가
    // 그 상자 그대로라 축 검사(app/sim.ts axisOk)에서 「소재 상자가 올바르지 않습니다」로 멈췄다(「자동으로」도 같은 상자). 음수 CYLINDER(최소 > 최대)는 뜻 결정 거리라 그대로
    if ([0, 1, 2].some((k) => box.max[k] === box.min[k])) {
      this.w.add('공작물 상자(BLK FORM) 크기가 0인 축이 있어 쓰지 않음', line);
      return false;
    }
    this.stock = box;
    const { min: p, max: q } = box;
    this.stocks.push(this.mb.count, p[0]!, p[1]!, p[2]!, q[0]!, q[1]!, q[2]!);
    if (this.stocks.length > 7 || this.mb.count) this.breaks.stock = this.stocks;
    return true;
  }

  /** 596차: 적은 공작물마다(model.ts NcBreaks.stock) */
  private readonly stocks: number[] = [];
  /** 이 블록에 멈춤(STOP · M0 · M1)이 있다 */
  private halted = false;
  protected override callLine(): number {
    return this.stack.length ? this.stack[0]!.ret - 1 : -1;
  }

  /**
   * 627차: 주석에 적은 공구의 이름과 지름. 같은 블록의 주석(`TOOL CALL 5 Z S900 ; DRILL D6.8`)은 그 공구의 것이고, 주석만 있는 줄은 번호를 적은 공구 목록
   * (`; T5 D6.8 DRILL` · `; TOOL 5 - …`)만 읽는다: 앞줄의 `; POCKET D20`은 깎을 모양의 이름일 수 있다. 적은 반지름(TOOL DEF R)과 이름으로 부른 공구의 이름이 먼저다
   */
  private named(n: number, note: string): void {
    const m = TOOL_NOTE.exec(note);
    if (!this.others({ text: note, ...(m && n < 100000 ? { tool: +m[1]! } : {}) }, n)) this.addToolInfo(n, note);
  }
  private listed(note: string): void {
    const m = TOOL_NOTE.exec(note);
    if (m && looksLikeTool(note.slice(m[0].length))) this.addToolInfo(+m[1]!, note);
  }

  private toolCall(T: string[], line: number, note = ''): void {
    const id = T[2] ?? '';
    let n: number;
    if (/^\d+$/.test(id)) n = +id;
    else if (/^".*"$/.test(id)) {
      const name = id.slice(1, -1);
      n = this.toolNames.get(name) ?? 100000 + this.toolNames.size;
      this.toolNames.set(name, n);
      this.setToolInfo(n, { name });
    } else n = this.tool >= 0 ? this.tool : 0;
    // 494차: 번호 없는 `TOOL CALL Z S…` — 대화식 물음은 공구 번호·주축 축·회전수가 따로이고 번호 물음은 NO ENT로 건너뛸 수 있다(TNC 410
    // 사용 설명서 5.1절 「Programmed change」 인쇄 44쪽). 번호를 건너뛴 블록은 셋째 낱말이 축 — X·Y·Z 하나면 그것을 축으로(공구는 그대로)
    const ax = (/^[XYZ]$/i.test(id) ? id : (T[3] ?? '')).toUpperCase();
    if (ax === 'Z') this.plane = 0;
    else if (ax === 'Y') this.plane = 1;
    else if (ax === 'X') this.plane = 2;
    const s = findWord(T, 'S');
    if (s !== undefined) this.speed = Math.abs(this.value(s));
    // 522차: TOOL CALL의 F는 F AUTO의 값이면서 다음 F까지 쓰는 이송이다(TNC 620 사용 설명서 81760x-02 5.2절 182쪽 「The feed rate is effective until you program a new
    // feed rate in a positioning or TOOL CALL block」). 전에는 F AUTO에만 써서, 이동에 F가 없는 프로그램은 이송 0으로 보고 시간에서 뺐다
    if (this.setFeed(T.slice(2), line)) [this.autoFeed, this.autoFw] = [this.feed, this.fw];
    // 523차: FU는 새 회전수로 다시
    else if (this.fw) this.feed = this.perRev(this.fw);
    const dr = findWord(T, 'DR');
    this.toolDR = dr !== undefined ? this.value(dr) : 0;
    this.changeTool(n, line);
    // 번호를 적지 않고 축과 회전수만 바꾼 블록의 주석은 공구의 이름이 아니다
    if (note && n > 0 && /^(?:\d+|".*")$/.test(id)) this.named(n, note);
    const dl = findWord(T, 'DL');
    this.reachDl = dl !== undefined ? this.value(dl) : 0;
    this.reachMove();
    if (this.comp) this.compNote(line);
  }

  // ── 618차: 기계의 범위(reach.ts) — 프리셋의 원점과 공구 길이가 원점 이동의 밑에 든다 ──
  private reachBase: readonly number[] = ZERO3;
  private reachPreset = 'PRESET';
  private reachDl = 0;
  private reachName(): string {
    return this.tool >= 100000 ? `T"${[...this.toolNames].find(([, n]) => n === this.tool)?.[0] ?? ''}"` : `T${this.tool}`;
  }
  private reachMove(): void {
    const { reach } = this;
    if (!reach) return;
    const up = PLANE_AXES[this.plane]![2];
    const name = this.reachName();
    const base = [0, 1, 2].map((a) => reach.origin(this.reachPreset, a) + (a === up && this.tool > 0 ? reach.length(name, 2) + this.reachDl : 0));
    const moved = (s: readonly number[]): number[] => s.map((v, a) => v + base[a]! - this.reachBase[a]!);
    if (this.tilt) this.tilt.was = moved(this.tilt.was);
    else this.shift = moved(this.shift);
    this.reachBase = base;
    this.updateXf();
  }
  protected override reachBlind(): boolean {
    return this.tcp || !!this.tilt;
  }

  /** 지금 공구의 반지름(공구 표 → TOOL DEF R, + TOOL CALL DR). 모르면 undefined */
  private toolRadius(): number | undefined {
    const t = this.tool;
    const tt = this.o.toolTable?.[t];
    const base = tt ? (tt.radius ?? (tt.diameter !== undefined ? tt.diameter / 2 : undefined)) : (this.toolR.get(t) ?? (t > 0 ? this.reach?.radius(this.reachName()) : undefined));
    return base === undefined ? undefined : base + this.toolDR;
  }

  /** 반경 보정 구간 기록 */
  private compNote(line: number): void {
    const r = this.comp ? this.toolRadius() : undefined;
    const own = !!this.reach && !this.o.toolTable?.[this.tool] && !this.toolR.has(this.tool);
    this.noteComp(this.plane, line, r, r === undefined ? '' : own ? `기계에 넣은 ${this.reachName()}${this.toolDR ? ' + DR' : ''}` : `T${this.tool} R${this.toolDR ? ' + DR' : ''}`, this.tool, undefined, (r === undefined || own) && this.tool > 0 ? this.reachName() : undefined, r === undefined ? this.toolDR : 0);
  }

  /**
   * 47차: 사이클 8(대칭)로 보정 평면 안 한 축이 뒤집혔으면 RL/RR을 표시 좌표에서 반대로 센다 — 설명서(TNC 310 사용 설명서 4/2003, 8.6절 140쪽
   * "MIRROR IMAGE (Cycle 8)")대로 한 축 대칭은 가공 방향이 바뀌고(공구 경로가 대칭된 모양 그대로) 두 축 대칭은 그대로. 회전·배율과 함께여도 평면 안 방향으로 정한다
   */
  protected override compMirrored(plane: number): boolean {
    return !!this.outXf && affinePlane(this.outXf, plane).sign < 0;
  }

  /**
   * 48차: 지금 작업 평면이 한 축 대칭(좌표 변환의 평면 안 행렬식 < 0)인지 — 고정·SL 사이클의 가공 방향을 지키는 데 쓴다.
   * 572차: 기울기는 공구에서 본 방향을 바꾸지 않으므로 기운 좌표계 안의 변환만 본다
   */
  private cycleMirrored(): boolean {
    return affinePlane(this.flatXf(), this.plane).sign < 0;
  }

  private cyclDef(T: string[], line: number): void {
    const num = T[2] ?? '';
    // Q 값 대입(새 꼴: 한 블록 안에 Q200=… 가 이어짐)
    for (const w of T.slice(3)) {
      const m = /^(Q[LR]?\d+)=(.+)$/i.exec(w);
      if (m && !m[2]!.startsWith('"')) this.q.set(m[1]!.toUpperCase(), this.cycleValue(m[2]!, line));
    }
    const major = parseInt(num, 10);
    // 예전 꼴: CYCL DEF 1.0 PECKING / 1.1 SET UP 2 / 1.2 DEPTH -20 / 1.3 PECKG 5 / 1.4 DWELL 0 / 1.5 F100
    if (/^\d+\.\d+$/.test(num)) {
      const sub = Math.round((parseFloat(num) - major) * 10);
      const last = T[T.length - 1] ?? '';
      const val = (): number | undefined => {
        const m = /^F?([+-]?[\d.]+)$/i.exec(last);
        return m ? parseFloat(m[1]!) : undefined;
      };
      if (major === 7) {
        // 원점 이동: 7.1 X+10 / 7.2 Y+5 / 7.3 Z…
        for (const w of T.slice(3)) {
          const m = /^(I?)([XYZ])(.+)$/i.exec(w);
          if (!m) {
            // 401차: 원점 표 줄 번호(7.1 #5 — 같은 뜻의 DIN/ISO G53·TRANS DATUM TABLE처럼 원점 표는 읽지 않음)·값 없는 축 낱말은
            // 경고 없이 빠져 원점 그대로 그렸다 — 그 낱말만 빼고 알림(머리 줄 7.0의 이름 낱말은 빼고)
            if (sub >= 1) this.w.add(`CYCL DEF ${major}.${sub} ${w}은(는) 지원하지 않음`, line);
            continue;
          }
          const a = AXES.indexOf(m[2]!.toUpperCase());
          const v = this.value(m[3]!);
          this.shift[a] = m[1] ? this.shift[a]! + v : v + this.reachBase[a]!;
        }
        this.updateXf();
        return;
      }
      if (major === 8) {
        // 대칭: 8.1 X Y(대칭할 축, 없으면 끔)
        if (sub === 1) {
          this.mirror = [1, 1, 1];
          // 427차: 축 이름(X·Y·Z)에 없는 낱말(`8.1 X A` — 회전축·평행축)은 경고 없이 넘겼다 — 그림은 그대로 두고 낱말마다 알림
          for (const w of T.slice(3)) {
            const a = AXES.indexOf(w.toUpperCase().replace(/^I/, ''));
            if (a >= 0) this.mirror[a] = -1;
            else this.w.add(`CYCL DEF 8.1(대칭)의 낱말 '${w}'은(는) 무시함`, line);
          }
          this.updateXf();
        }
        return;
      }
      if (major === 10) {
        // 회전: 10.1 ROT+45(IROT는 더하기). 지금 작업 평면에서 원점 둘레
        if (sub === 1) {
          const tok = T.slice(3).join('').toUpperCase();
          const m = /^(I?)ROT([-+]?.+)$/.exec(tok);
          if (m) {
            const v = this.value(m[2]!);
            this.rotDeg = m[1] ? this.rotDeg + v : v;
            this.updateXf();
          } else this.w.add(`CYCL DEF ${major}.${sub}${tok ? ` ${tok}` : ''}은(는) 지원하지 않음`, line); // 401차: 값 없는 ROT — 앞 회전 그대로 그리되 알림
        }
        return;
      }
      if (major === 11) {
        // 배율: 11.1 SCL 0.75
        if (sub === 1) {
          const tok = T.slice(3).join('').toUpperCase();
          const m = /^SCL([-+]?.+)$/.exec(tok);
          if (m) {
            const v = this.value(m[1]!);
            if (v > 0 && v <= 99.999999) this.scaleF = v;
            // 380차: 음수 배율은 설명서 입력 범위 밖(iTNC 530 사이클 설명서 670388-25 11.7절 293~294쪽 — SCL 0~99.999999, 거울은 Cycle 8) — 지금처럼 그 값만 무시하되 알림
            // 434차: 99.999999를 넘는 배율도 같은 입력 범위 밖(293쪽 — 늘리기는 99.999999까지) — ×150 그대로 그리던 것을 음수와 같이 무시·알림
            // 490차: SCL 0도 그 값만 무시하고 앞 배율 그대로 두되 알림(0배로는 그릴 수 없음 — 사용자 결정 12-10; 전에는 말없이 앞 배율)
            else if (v <= 0 || v > 99.999999) {
              const what = `${major}.${sub} ${tok}`;
              this.w.add(`CYCL DEF ${what}은(는) 지원하지 않음`, line);
            }
            this.updateXf();
          } else this.w.add(`CYCL DEF ${major}.${sub}${tok ? ` ${tok}` : ''}은(는) 지원하지 않음`, line); // 401차: 값 없는 SCL — 앞 배율 그대로 그리되 알림
        }
        return;
      }
      if (major === 26) {
        // 축별 배율: 26.1 X1.4 Y0.6 CCX+15 CCY+20
        if (sub === 1) {
          this.scale26 = [1, 1, 1];
          this.center26 = [0, 0, 0];
          for (const w of T.slice(3)) {
            let m = /^CC([XYZ])(.+)$/i.exec(w);
            if (m) {
              this.center26[AXES.indexOf(m[1]!.toUpperCase())] = this.value(m[2]!);
              continue;
            }
            m = /^([XYZ])(.+)$/i.exec(w);
            if (m) {
              const v = this.value(m[2]!);
              if (v > 0 && v <= 99.999999) this.scale26[AXES.indexOf(m[1]!.toUpperCase())] = v;
              // 380차: 축별 음수 배율도 입력 범위 밖(같은 설명서 11.8절 296쪽 — 0~99.999999) — 그 축만 1로 두되 알림
              // 434차: 99.999999를 넘는 축 값도 같은 범위 밖 — 음수와 같이 그 축만 1로 두되 알림
              else if (v < 0 || v > 99.999999) {
                const what = `${major}.${sub} ${w}`;
                this.w.add(`CYCL DEF ${what}은(는) 지원하지 않음`, line);
              }
            } else this.w.add(`CYCL DEF ${major}.${sub} ${w}은(는) 지원하지 않음`, line); // 401차: 꼴이 맞지 않는 낱말(값 없는 CCX 등) — 그 낱말만 빼고 알림
          }
          this.updateXf();
        }
        return;
      }
      if (major === 9) {
        // 527차: 휴지 시간 9.1 DWELL 초(TNC 410 사용 설명서 8.9절 190쪽 「DWELL TIME (Cycle 9)」 — 정의하면 바로, 다음 블록을 그 시간만큼 늦춤.
        // DIN/ISO는 같은 사이클이 G04 F — ISO 설명서 8.10절 311쪽). 전에는 「CYCL DEF 9은(는) 지원하지 않음」으로 그 시간이 예상 시간·재생 시계에서 빠졌다
        if (sub === 1) {
          const tok = T.slice(3).join('').toUpperCase();
          const m = /^DWELL(.+)$/.exec(tok);
          if (m) this.dwell(this.value(m[1]!));
          else this.w.add(`CYCL DEF ${major}.${sub}${tok ? ` ${tok}` : ''}은(는) 지원하지 않음`, line);
        }
        return;
      }
      if (major === 19) {
        // 572차: 기울인 작업 평면 19.1 A+0 B+45 C+0 — 활성 원점 둘레로 A → B → C(iTNC 530 사이클 설명서 296쪽), 각이 없으면(NO ENT) 끔(297쪽)
        if (sub === 1) {
          const a = [0, 0, 0];
          let given = false;
          for (const w of T.slice(3)) {
            const m = /^([ABC])(.+)$/i.exec(w);
            if (!m) continue;
            a['ABC'.indexOf(m[1]!.toUpperCase())] = this.value(m[2]!);
            given = true;
          }
          // 580차: 이 사이클이 회전축까지 돌리는지는 기계 설정이라 모른다(뒤의 `L A+Q120 C+Q122`는 맞춘다)
          this.setTilt(given ? spatial(a) : null, 'CYCL DEF 19', line, given ? null : false);
        }
        return;
      }
      if (major === 14) {
        // 윤곽: 14.0 CONTOUR / 14.1 CONTOUR LABEL1 /2 /3(설명서 9.2절 269쪽 — 12개까지). 정의하면 바로 쓴다
        if (sub === 0) this.slLabels = [];
        else this.slLabels = [...(this.slLabels ?? []), ...slLabelWords(T.slice(3))];
        return;
      }
      if (major >= 20 && major <= 25) {
        // 예전 꼴 머리(CYCL DEF 20.0 CONTOUR DATA …)도 같은 사이클로(49차: 25 윤곽 트레인도)
        if (sub === 0) this.slDef(major);
        return;
      }
      if (major === 32) {
        // 608차: 허용 폭 32.1 T0.05 — 정의하면 바로 듣고 그 폭 안에서 모서리를 둥글린다. 값이 없으면(NO ENT) 기계에 넣어 둔 폭으로 돌아간다. 단위는 프로그램의 것이다
        // (iTNC 530 사용 설명서 479·480쪽 「Permissible contour deviation in mm (or inches with inch programming)」). 32.2의 HSC-MODE · TA는 시간에 쓰지 않는다
        if (sub === 1) {
          const m = /^T\+?(.+)$/i.exec(T.slice(3).join(''));
          this.setWidth(line, m ? Math.abs(this.value(m[1]!)) : -1);
        }
        return;
      }
      if (major === 1 || major === 2 || major === 17) {
        if (sub === 0) this.cycle = { n: major, ok: true };
        // 565차: 이름과 값을 붙여 쓴 꼴도(`DEPTH-20`·`SET UP2`·`DWELL0.5` — 전에는 값을 읽지 못해 「깊이(Q201)가 0」으로 구멍이 빠졌다)
        const v = val() ?? (sub > 0 && /^[A-Z.]*[A-Z]([+-]?(?:\d+\.?\d*|\.\d+))$/i.test(last) ? parseFloat(last.replace(/^[A-Z.]*[A-Z]/i, '')) : undefined);
        if (v !== undefined) {
          const key = ['', 'O1', 'O2', 'O3', 'O4', 'O5'][sub];
          if (key) this.q.set('OLD' + key, v);
        }
        return;
      }
      if (sub === 0) this.w.add(`CYCL DEF ${major}은(는) 지원하지 않음`, line);
      return;
    }
    if ([200, 201, 202, 203, 205, 240, 241, 206, 207, 209, 204, 208, 251, 252, 253, 254, 256, 257, 232, 212, 213, 214, 215, 262, 263, 264, 265, 267, 230, 231].includes(major)) {
      this.cycle = { n: major, ok: true };
      if (major === 204) this.w.add(`CYCL DEF ${major}은(는) 드릴처럼(내려가서 올라옴) 그림`, line);
      return;
    }
    // 점 패턴(정의하면 바로 앞 가공 사이클을 점마다 부른다)
    if (major === 220 || major === 221) return this.patternCycle(major, line);
    if (major === 14) {
      this.slLabels = slLabelWords(T.slice(3));
      return;
    }
    if (major >= 20 && major <= 25) return this.slDef(major);
    if (major === 270) {
      // 49차: 사이클 270 윤곽 트레인 자료(설명서 9.9절 290쪽 — 정의하면 바로 쓰고 사이클 25의 접근·이탈·보정을 정함, 지금 가공 사이클은 그대로)
      this.ct270 = true;
      return;
    }
    // 50차: 사이클 275 트로코이드 홈(9.11절 296쪽)·276 3D 윤곽 트레인(9.12절 302쪽) — 사이클 14의 윤곽으로 CYCL CALL·M99에서 그린다
    if (major === 275 || major === 276) {
      this.cycle = { n: major, ok: true };
      return;
    }
    // 596차: 프리셋 번호를 바꾼다(다음 원점의 자리는 기계의 표에 있다)
    if (major === 247) {
      this.noteBreak(BREAK_WCS, line);
      this.reachPreset = `PRESET ${this.q.get('Q339') ?? 0}`;
      this.reachMove();
    }
    this.cycle = { n: major, ok: false };
    this.w.add(`CYCL DEF ${num}은(는) 지원하지 않음(호출해도 그리지 않음)`, line);
  }

  /** SL 사이클 정의: 20(윤곽 자료)은 정의하면 바로 쓰고(지금 가공 사이클은 그대로), 21~24는 CYCL CALL·M99로 부른다(설명서 9.4~9.8절) */
  private slDef(n: number): void {
    if (n === 20) this.slData = true;
    else this.cycle = { n, ok: true };
  }

  /**
   * 좌표 변환(8 대칭·10 회전·11/26 배율)을 원점 이동(7·TRANS DATUM) 둘레의 출력 변환으로:
   * 화면 = 원점 + M(R(S(p - 원점))) — 원점 이동 → 대칭 → 회전 → 배율 차례(Heidenhain)
   */
  private updateXf(): void {
    const sh = this.shift;
    const L = this.flatXf();
    let m = isIdentityAffine(L) ? null : composeAffine(composeAffine(translateAffine(sh), L), translateAffine([-sh[0]!, -sh[1]!, -sh[2]!]));
    // 572차: 가장 바깥 — 기울인 작업 평면(활성 원점의 화면 자리 둘레)
    const t = this.tilt;
    if (t) m = composeAffine(composeAffine(translateAffine(t.at), t.r), m ?? translateAffine(ZERO3));
    this.setOutXf(m);
    this.tiltView(this.outXf, m && invertAffine(m), ZERO3, sh);
  }

  /** 대칭·회전·배율(원점 둘레 — 원점 이동과 기울기는 빼고) */
  private flatXf(): Affine {
    const s = this.scaleF;
    return composeAffine(
      composeAffine(diagAbout(ZERO3, this.mirror), rotAbout(ZERO3, this.rotDeg, this.plane)),
      composeAffine(diagAbout(ZERO3, [s, s, s]), diagAbout(this.center26, this.scale26)),
    );
  }

  /**
   * 572차: 작업 평면을 r로 기울인다(null이나 기울기 없음 = 끔). 공구의 화면 자리와 활성 원점의 자리는 그대로이고(iTNC 530 사용 설명서 468쪽
   * 「The position of the active datum is not changed by the TNC」), 그 뒤 원점 이동은 기운 좌표계의 것이다(사이클 설명서 301쪽). 끄면 기울이기 전 원점 이동으로.
   * 이미 기운 채 다시 정의하면 앞 기울기를 대신한다(더하는 것은 RELATIVE뿐 — planeDef)
   */
  private setTilt(r: Affine | null, what: string, line: number, turn: boolean | null): void {
    const was = this.tilt;
    if (!r || isIdentityAffine(r, 1e-9)) {
      this.tilt = null;
      if (was) this.shift = was.was;
    } else {
      const at = this.shift.slice();
      if (was) {
        applyAffine(was.r, at, at);
        for (let a = 0; a < 3; a++) at[a] = at[a]! + was.at[a]!;
      }
      this.tilt = { r, at, was: was ? was.was : this.shift };
      this.shift = [0, 0, 0];
      this.w.add(`${what}: 작업 좌표만 기울여 그림 — 회전축이 도는 움직임(MOVE·TURN)은 그리지 않음`, line);
    }
    this.toolToPlane(r, turn);
    this.updateXf();
  }

  /** 580차: 평면의 법선이 공구 방향이다(emitter.ts setPlane). 공구 축이 Z가 아니면 읽지 않는다 */
  private toolToPlane(r: Affine | null | undefined, turn: boolean | null): void {
    if (this.plane && r !== null) this.setPlane(undefined, turn && null);
    else this.setPlane(r, turn);
  }

  /**
   * 572차: PLANE 블록 — iTNC 530 사용 설명서(340 422) 459~471쪽(읽음). 각은 기계 고정 축 기준이고 공구 축과 상관없다.
   * - SPATIAL SPA·SPB·SPC: A → B → C 차례, EULER EULPR·EULNU·EULROT: Z → 돌아간 X → 기운 Z, VECTOR B·N: 기운 X축과 법선,
   *   POINTS P1~P3: P1 → P2가 X축·P3이 +Y 쪽, RELATIVE: 지금 기운 평면에서 더.
   * PROJECTED(비친 각의 + 쪽이 그림에만 있음)·AXIAL(기계 회전축 각이라 기계 구조를 알아야 함)은 그리지 않고 알린다. 값이 빠지거나 평면이 서지 않아도 같다
   */
  private planeDef(text: string, line: number): void {
    const kind = /^PLANE\s+([A-Z]+)/i.exec(text)?.[1]?.toUpperCase() ?? '';
    // 580차: TURN·MOVE는 회전축을 평면에 맞춰 돌리고(RESET이면 0도로) STAY는 돌리지 않는다(같은 설명서 ISO판 340 49x-04, 488·502쪽). 적지 않았으면 모른다
    const how = /\s(MOVE|TURN|STAY)\b/i.exec(text)?.[1]?.toUpperCase();
    const turn = how ? how !== 'STAY' : null;
    if (kind === 'RESET') return this.setTilt(null, '', line, turn);
    const get = (k: string): number => {
      const m = new RegExp(`(?:^|\\s)${k}\\s*([+-]?(?:\\d+\\.?\\d*|\\.\\d+|Q[LR]?\\d+))(?=\\s|$)`, 'i').exec(text);
      return m ? this.value(m[1]!) : NaN;
    };
    const all = (keys: string[]): number[] => keys.map(get);
    let r: Affine | null = null;
    if (kind === 'SPATIAL') r = spatial(all(['SPA', 'SPB', 'SPC']));
    else if (kind === 'EULER') {
      const [pr, nu, rot] = all(['EULPR', 'EULNU', 'EULROT']);
      r = composeAffine(composeAffine(rotAxis(2, pr!), rotAxis(0, nu!)), rotAxis(2, rot!));
    } else if (/^RELATIVE?$/.test(kind)) {
      // 한 축만 적는다(예 `PLANE RELATIVE SPB-45`)
      const a = all(['SPA', 'SPB', 'SPC']);
      if (a.some((v) => !Number.isNaN(v))) r = spatial(a.map((v) => v || 0));
      if (r && this.tilt) r = composeAffine(this.tilt.r, r);
    } else if (kind === 'VECTOR') r = planeAxes(all(['BX', 'BY', 'BZ']), all(['NX', 'NY', 'NZ']));
    else if (kind === 'POINTS') {
      const [p1, p2, p3] = [1, 2, 3].map((k) => all(['X', 'Y', 'Z'].map((x) => `P${k}${x}`)));
      const u = p2!.map((v, i) => v - p1![i]!);
      r = planeAxes(u, cross(u, p3!.map((v, i) => v - p1![i]!)));
    }
    if (!r || r.some(Number.isNaN)) {
      this.w.add(`PLANE ${kind} 블록은 지원하지 않음`, line);
      this.toolToPlane(undefined, turn && null);
      return;
    }
    this.setTilt(r, `PLANE ${kind}`, line, turn);
  }

  /** TRANS DATUM AXIS X… Y…(원점 이동)·TRANS DATUM RESET */
  private transDatum(T: string[], line: number): void {
    const what = (T[2] ?? '').toUpperCase();
    if ((T[1] ?? '').toUpperCase() !== 'DATUM') {
      this.w.add(`${T.slice(0, 2).join(' ')} 블록은 지원하지 않음`, line);
      return;
    }
    if (what === 'RESET') this.shift = [...this.reachBase];
    else if (what === 'AXIS') {
      for (const w of T.slice(3)) {
        const m = /^(I?)([XYZ])(.+)$/i.exec(w);
        if (!m) {
          // 402차: 원점 표 줄 번호(#5)·값 없는 축·회전축 낱말이 경고 없이 빠져 그 축 이동 없이 그렸다(401차 사이클 7.1과 같은 꼴) — 그 낱말만 빼고 알림
          this.w.add(`TRANS DATUM AXIS ${w}은(는) 지원하지 않음`, line);
          continue;
        }
        const a = AXES.indexOf(m[2]!.toUpperCase());
        const v = this.value(m[3]!);
        this.shift[a] = m[1] ? this.shift[a]! + v : v + this.reachBase[a]!;
      }
    } else {
      this.w.add(`TRANS DATUM ${what}(원점 표)는 읽지 않음`, line);
      return;
    }
    this.updateXf();
  }

  /**
   * PATTERN DEF(34차): HEIDENHAIN 공식 설명서(TNC 640 가공 사이클 프로그래밍 34059x-17, 2022-10, 3.3절 — TNC 320 771851-06, 2018-10, 3.3절도 같음)의
   * 입력 값대로 블록 안 요소마다 가공 위치를 더한다(새 PATTERN DEF 블록이면 새 패턴). 위치는 작업 평면(공구 축 Z) X·Y이고 원점 이동은 CYCL CALL PAT 때 더한다.
   * 시작점·중심은 절대, 간격은 증분, 각은 작업 평면 첫 축(X)에서 잰다. Z는 사이클의 공작물 윗면(Q203)에 더하는 높이(없으면 0).
   * - POS(X Y Z): 그 자리 하나. 둘째부터는 IX·IY·IZ(앞 자리에서 증분)도 된다.
   *   /POS(36차 — TNC7 가공 사이클 설명서 81762x-19, 2024-09, 7.6.1절)는 정의한 자리를 숨긴 것이라 가공하지 않는다(다음 POS의 증분 기준으로는 남는다)
   * - ROW(X Y D NUM ROT Z): 시작점에서 ROT 방향으로 간격 D씩 NUM개
   * - PAT(X Y DX DY NUMX NUMY ROT ROTX ROTY Z): 시작점에서 열(첫 축 쪽, 간격 DX) NUMX개 × 줄(둘째 축 쪽, 간격 DY) NUMY개. 패턴 전체를 ROT만큼 시작점 둘레로 돌리고,
   *   ROTX·ROTY는 거기에 첫 축·둘째 축만 더 돌린다(일그러뜨린 패턴). 위치 차례는 설명서에 없어 줄마다 첫 열부터(정한 것 — 사이클 221과 같음)
   * - CIRC(X Y D START NUM Z): 중심·지름 D 원 위에 START 각에서 고르게 NUM개
   * - PITCHCIRC(X Y D START STEP NUM Z): 같은 원 위 START 각에서 STEP 각씩 NUM개(STEP 대신 끝 각으로 준 꼴은 낱말을 몰라 빼고 경고)
   * - FRAME: 설명서 글로는 어느 자리인지(테두리만인지) 정할 수 없어 빼고 경고
   * 값이 모자라거나 수가 0 이상 정수가 아니면 그 요소는 빼고 경고. 한 패턴에 PATTERN_MAX개까지
   */
  private patternDef(text: string, line: number, cont: boolean): void {
    if (!cont || !this.pattern) {
      this.pattern = [];
      this.patternLast = null;
    }
    this.patternOpen = true;
    this.patternTable = false;
    const out = this.pattern;
    const re = /(\/\s*)?\b(POS|ROW|PAT|FRAME|CIRC|PITCHCIRC)(\d*)\s*\(([^)]*)\)/gi;
    const deg = Math.PI / 180;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const kind = m[2]!.toUpperCase();
      if (kind === 'FRAME') {
        this.w.add('PATTERN DEF FRAME(테두리 꼴)은 지원하지 않음 — 그 자리는 빼고 그림', line);
        continue;
      }
      const W = tokenize(m[4]!);
      const get = (k: string): number | undefined => {
        const s = findWord(W, k);
        return s === undefined ? undefined : this.value(s);
      };
      let ok = true;
      const need = (k: string): number => {
        const v = get(k);
        if (v === undefined) ok = false;
        return v ?? 0;
      };
      const count = (k: string): number => {
        const v = get(k);
        if (v === undefined || !Number.isInteger(v) || v < 0) {
          ok = false;
          return 0;
        }
        return v;
      };
      // 405차: 고를 값(ROT·ROTX·ROTY·START·Z·IZ)을 적었는데 값을 읽지 못하면(`ROT`·`ROT+` 꼴) `?? 0`으로 말없이 0도·0 높이 자리에 그렸다 —
      // 꼭 있는 값처럼 그 요소를 빼고 알린다(안 적은 것은 0 — 뜻이 정해진 기본). 낱말은 가장 긴 이름으로 가린다(ROT과 ROTX)
      const opt = (k: string): number | undefined => {
        const v = get(k);
        if (v === undefined && W.some((w) => PATTERN_WORDS.find((n) => w.toUpperCase().startsWith(n)) === k)) ok = false;
        return v;
      };
      const room = PATTERN_MAX - out.length;
      const pts: [number, number][] = [];
      let z = opt('Z') ?? 0;
      let want = 0;
      if (kind === 'POS') {
        // 둘째 자리부터 증분(IX·IY·IZ)은 앞 자리에서(숨긴 /POS도 앞 자리)
        const prev = this.patternLast;
        const axis = (k: 'X' | 'Y' | 'Z', base: number | undefined): number | undefined => {
          const a = get(k);
          if (a !== undefined) return a;
          const i = opt('I' + k);
          return i === undefined || base === undefined ? undefined : base + i;
        };
        const x = axis('X', prev?.x);
        const y = axis('Y', prev?.y);
        z = axis('Z', prev?.z) ?? 0;
        if (x === undefined || y === undefined) ok = false;
        else if (m[1]) {
          // 숨긴 자리: 정의만 남기고 가공하지 않는다
          this.patternLast = { x, y, z };
          continue;
        } else {
          want = 1;
          if (room > 0) pts.push([x, y]);
        }
      } else if (kind === 'ROW') {
        const x = need('X');
        const y = need('Y');
        const d = need('D');
        const n = count('NUM');
        const rot = (opt('ROT') ?? 0) * deg;
        want = n;
        if (ok) for (let k = 0; k < n && k < room; k++) pts.push([x + k * d * Math.cos(rot), y + k * d * Math.sin(rot)]);
      } else if (kind === 'PAT') {
        const x = need('X');
        const y = need('Y');
        const dx = need('DX');
        const dy = need('DY');
        const nx = count('NUMX');
        const ny = count('NUMY');
        const rot = opt('ROT') ?? 0;
        const ax = (rot + (opt('ROTX') ?? 0)) * deg;
        const ay = (rot + (opt('ROTY') ?? 0)) * deg;
        want = nx * ny;
        if (ok)
          for (let j = 0; j < ny && pts.length < room; j++)
            for (let i = 0; i < nx && pts.length < room; i++)
              pts.push([x + i * dx * Math.cos(ax) - j * dy * Math.sin(ay), y + i * dx * Math.sin(ax) + j * dy * Math.cos(ay)]);
      } else {
        // CIRC·PITCHCIRC
        const x = need('X');
        const y = need('Y');
        const r = need('D') / 2;
        const start = opt('START') ?? 0;
        const n = count('NUM');
        const step = kind === 'CIRC' ? 360 / Math.max(1, n) : need('STEP');
        want = n;
        if (ok) for (let k = 0; k < n && k < room; k++) pts.push([x + r * Math.cos((start + k * step) * deg), y + r * Math.sin((start + k * step) * deg)]);
      }
      if (!ok) {
        this.w.add(`PATTERN DEF ${kind}: 값이 모자라거나 맞지 않아 그 자리는 빼고 그림`, line);
        continue;
      }
      if (want > pts.length) this.w.add(`PATTERN DEF ${kind}: 가공 위치가 ${PATTERN_MAX}개를 넘어 거기까지 그림`, line);
      for (const [u, v] of pts) out.push({ x: u, y: v, z });
      if (pts.length) this.patternLast = out[out.length - 1]!;
    }
  }

  /**
   * CYCL CALL PAT(34차): 마지막에 정의한 사이클을 PATTERN DEF의 가공 위치마다 부른다. 설명서(3.1·3.3·3.4절)대로
   * - 위치 사이의 안전 높이 = CYCL CALL PAT 자리의 공구 축 좌표와 2차 안전 거리(공작물 윗면 + Q204) 가운데 높은 쪽.
   *   GLOBAL DEF 125의 Q345=1이면 늘 2차 안전 거리. 윗면이 다른 위치가 섞이면 가장 높은 윗면으로(설명서: 점 패턴의 안전 높이는 패턴 안 모든 Z의 최댓값으로 셈)
   * - 공구 축은 급속(FMAX)으로 올리고, 작업 평면은 그 블록의 F(없으면 마지막 이송, FMAX면 급속)로 옮긴 뒤 사이클을 부른다. 위치마다 끝나면 안전 높이로 올린다
   * - 위치마다 공작물 윗면은 Q203 + 패턴의 Z(사이클이 읽는 Q203을 잠시 바꾸고 되돌린다). 원점 이동은 지금 것을 더한다
   * 200~209·240·241·251~257·262~265·267(지금 자리에서 하는 사이클)만 — 예전 꼴 사이클 1·2·17과 시작점을 따로 받는 232·230·231(374차)은 부르지 않고 경고.
   * PATTERN DEF는 공구 축 Z에서만 쓴다(다른 축이면 경고). 점 표(SEL PATTERN)는 읽지 않는다
   */
  private cycleCallPat(T: string[], line: number): void {
    const pts = this.pattern;
    if (!pts) {
      this.w.add(this.patternTable ? 'SEL PATTERN 점 표는 읽지 않아 CYCL CALL PAT를 그리지 않음' : 'PATTERN DEF 없이 CYCL CALL PAT — 그리지 않음', line);
      return;
    }
    const c = this.cycle;
    if (!c) {
      this.w.add('정의된 드릴 사이클 없이 CYCL CALL', line);
      return;
    }
    if (!c.ok) return;
    if (c.n < 200 || c.n === 232 || c.n === 230 || c.n === 231 || FINISH_CYCLES.has(c.n)) {
      this.w.add(`CYCL CALL PAT: 사이클 ${c.n}은(는) 가공 위치마다 부르지 않음 — 그리지 않음`, line);
      return;
    }
    if (this.plane !== 0) {
      this.w.add('PATTERN DEF는 공구 축 Z에서만 씀 — CYCL CALL PAT를 그리지 않음', line);
      return;
    }
    this.setFeed(T, line);
    const fmax = T.some((w) => w.toUpperCase() === 'FMAX');
    this.mWords(T, line, true);
    if (!pts.length) return;
    const q203 = this.q.get('Q203');
    const sh = this.shift;
    let top = -Infinity;
    for (const p of pts) top = Math.max(top, p.z);
    const clear = (q203 ?? 0) + top + sh[2]! + Math.abs(this.q.get('Q204') ?? 0);
    const h = this.q.get('Q345') === 1 ? clear : Math.max(this.pos[2]!, clear);
    this.logDrill(c.n);
    const lift = (): void => {
      if (this.pos[2]! < h - 1e-9) this.emit(MOVE_RAPID, this.pos[0]!, this.pos[1]!, h, line, FLAG_CYCLE);
    };
    try {
      for (const p of pts) {
        // 한 블록에서 이동 한도를 넘지 않게(넘으면 run이 경고하고 멈춘다)
        if (this.mb.full()) break;
        lift();
        this.emit(fmax ? MOVE_RAPID : MOVE_FEED, p.x + sh[0]!, p.y + sh[1]!, this.pos[2]!, line, FLAG_CYCLE);
        this.known = 7;
        this.q.set('Q203', (q203 ?? 0) + p.z);
        this.cycleCall(line);
      }
      lift();
    } finally {
      if (q203 === undefined) this.q.delete('Q203');
      else this.q.set('Q203', q203);
    }
  }

  /**
   * CYCL CALL POS X Y Z(521차 — 전에는 좌표를 경고 없이 버리고 지금 자리에 구멍을 그렸다). TNC 640 사이클 설명서(34059x-01) 45쪽:
   * - 「The starting point of the cycle is the position that you defined in the CYCL CALL POS block」
   * - 공구가 윗면(Q203)보다 위면 작업 평면 먼저, 아니면 공구 축을 안전 거리까지 먼저 올린 뒤 평면으로(공구 축 나머지는 사이클의 첫 급속이 간다)
   * - 공구 축 좌표는 덧붙는 원점 이동, 시작점을 따로 받는 사이클(212 등)은 그 시작점이 이 자리에 더해짐
   * - 그 블록의 F는 시작점까지만 — 뒤 블록의 이송은 그대로
   */
  private cycleCallPos(T: string[], line: number): void {
    const at = this.coords(T, line);
    const [p0, p1, da] = PLANE_AXES[this.plane]!;
    const sh = this.shift;
    const { feed, fw } = this;
    if (!feed) this.feed = this.autoFeed;
    const { rapid } = this.modal(T, line);
    const c = this.cycle;
    this.modalCall = false;
    if (c?.ok) this.logDrill(c.n);
    // 사이클이 없거나 그리지 않는 것이면 CYCL CALL과 같은 길(알림)
    if (!c?.ok) {
      this.feed = feed;
      this.fw = fw;
      return this.cycleCall(line);
    }
    const u = at[p0] ?? this.pos[p0]!;
    const v = at[p1] ?? this.pos[p1]!;
    const w = at[da] ?? sh[da]!;
    const go = (d: number, a: number, b: number): void => {
      const t = [0, 0, 0];
      t[p0] = a;
      t[p1] = b;
      t[da] = d;
      this.emit(rapid ? MOVE_RAPID : MOVE_FEED, t[0]!, t[1]!, t[2]!, line, FLAG_CYCLE);
    };
    if (c.n < 200) {
      // 예전 꼴(1·2·17)은 지금 자리가 안전 거리 위 — 시작점의 공구 축 좌표까지 간다
      go(Math.max(this.pos[da]!, w), this.pos[p0]!, this.pos[p1]!);
      go(this.pos[da]!, u, v);
      go(w, u, v);
    } else {
      const top = (this.q.get('Q203') ?? 0) + w;
      if (this.pos[da]! <= top) go(top + Math.abs(this.q.get('Q200') ?? 2), this.pos[p0]!, this.pos[p1]!);
      go(this.pos[da]!, u, v);
      this.shift = [...sh];
      this.shift[da] = w;
      if (c.n === 230 || c.n === 231 || c.n === 232 || FINISH_CYCLES.has(c.n)) {
        this.shift[p0] = u;
        this.shift[p1] = v;
      }
    }
    this.known = 7;
    this.feed = feed;
    this.fw = fw;
    try {
      this.cycleCall(line);
    } finally {
      this.shift = sh;
    }
  }

  /** 지금 위치에서 드릴 사이클 실행 */
  private cycleCall(line: number): void {
    const c = this.cycle;
    if (!c) {
      this.w.add('정의된 드릴 사이클 없이 CYCL CALL', line);
      return;
    }
    if (!c.ok) return;
    this.turnDone(line);
    if (MILL_CYCLES.has(c.n)) return this.millCycle(c.n, line);
    if (c.n === 230 || c.n === 231) return this.surfaceCycle(c.n, line);
    if (c.n >= 21 && c.n <= 24) return this.slCycle(c.n, line);
    if (c.n === 25 || c.n === 276) return this.slTrainCycle(line, c.n);
    if (c.n === 275) return this.trochoidSlot(line);
    this.logDrill(c.n);
    const [p0, p1, da] = PLANE_AXES[this.plane]!;
    const Q = (k: string, d: number): number => this.q.get(k) ?? d;
    let setup: number;
    let depth: number;
    let peck: number;
    let surface: number;
    let second: number;
    let feed: number;
    let dwellBottom = 0;
    // 565차: 200·203·205의 쪼기 값(iTNC 530 설명서 281·286~287·291~293쪽) — 물러난 자리의 휴지 Q210, 절입마다 줄이는 양 Q212와 가장 작은 절입 Q205, 물러나는 이송, 칩 끊기
    let dwellTop = 0;
    let less = 0;
    let least = 0;
    /** 칩 끊기: 이 깊이마다(0이면 절입마다) 이만큼 물러나고, 밖으로 나오기 전까지의 횟수 */
    let brk = 0;
    let brkBack = 0;
    let brkCount = 0;
    /** 물러나는 이송(0이면 급속) */
    let out = 0;
    // 523차: 동기(강성) 탭 207·209(Q239)·17(PITCH)은 이송 값이 없고 피치 × 회전수로 움직인다 — 전에는 앞 이송이나 앞 사이클의 Q206으로 셌다
    const lead = Math.abs(c.n === 207 || c.n === 209 ? Q('Q239', 0) : c.n === 17 ? Q('OLDO3', 0) : 0);
    if (c.n === 1 || c.n === 2 || c.n === 17) {
      // 예전 꼴: 지금 위치가 안전 거리 위
      setup = Math.abs(Q('OLDO1', 2));
      depth = Q('OLDO2', 0);
      peck = c.n === 1 ? Math.abs(Q('OLDO3', 0)) : 0;
      // 565차: 2(TAPPING)는 2.3이 휴지, 2.4가 이송이다 — 전에는 1(PECKING)의 자리(1.4 휴지·1.5 이송)로 읽어 F1000이 휴지 1,000초가 되었다. 17(강성 탭)은 둘 다 없음
      dwellBottom = c.n === 17 ? 0 : Q(c.n === 1 ? 'OLDO4' : 'OLDO3', 0);
      feed = Q(c.n === 1 ? 'OLDO5' : 'OLDO4', this.feed);
      surface = this.pos[da]! - setup;
      second = setup;
    } else {
      setup = Math.abs(Q('Q200', 2));
      depth = Q('Q201', 0);
      peck = c.n === 200 || c.n === 203 || c.n === 205 ? Math.abs(Q('Q202', 0)) : 0;
      surface = Q('Q203', 0) + this.shift[da]!;
      second = Math.abs(Q('Q204', 0));
      feed = Q('Q206', this.feed || this.autoFeed);
      dwellBottom = Q('Q211', 0);
      if (c.n === 240) depth = Q('Q201', depth);
      if (c.n === 200 || c.n === 203) dwellTop = Q('Q210', 0);
      if (c.n === 203 || c.n === 205) {
        less = Math.max(0, Q('Q212', 0));
        least = Math.abs(Q('Q205', 0));
      }
      if (c.n === 203) {
        // Q208 = 0이면 들어가는 이송(287쪽), 99999 이상이면 급속(201·241과 같음)
        const r = Q('Q208', 0);
        out = r >= 99999 ? 0 : r > 0 ? r : feed;
        // Q213번은 Q256만큼 물러나 칩을 끊고 그다음은 밖으로. Q256이 없는 옛 판(TNC 410 — 130쪽)은 안전 거리만큼
        brkCount = Math.max(0, Math.round(Q('Q213', 0)));
        brkBack = Math.abs(Q('Q256', setup));
      }
      if (c.n === 205 || c.n === 209) {
        // Q257 깊이마다 칩을 끊는다(0이면 끊지 않음). 209는 피치 × Q256만큼, 그 값이 0이면 밖으로(300·301쪽)
        brk = Math.abs(Q('Q257', 0));
        brkBack = Math.abs(Q('Q256', 0)) * (c.n === 209 ? lead : 1);
      }
    }
    if (depth === 0) {
      this.w.add('드릴 사이클 깊이(Q201)가 0', line);
      return;
    }
    const up = depth < 0 ? 1 : -1;
    const rD = surface + up * setup;
    const zD = surface + depth;
    const clear = surface + up * Math.max(setup, second);
    const saveFeed = this.feed;
    const pt = [0, 0, 0];
    const go = (kind: number, d: number): void => {
      pt[p0] = this.pos[p0]!;
      pt[p1] = this.pos[p1]!;
      pt[da] = d;
      this.emit(kind, pt[0]!, pt[1]!, pt[2]!, line, FLAG_CYCLE);
    };
    go(MOVE_RAPID, rD);
    // 626차: 안전 거리에 왔으면 자리를 모두 안다(gcode.ts drillAt과 같다)
    this.known = 7;
    /** 565차: 205의 깊어진 시작점(293쪽 Q379 — 절입은 거기서부터 재고 물러남은 윗면 기준 그대로) */
    let start = 0;
    if (c.n === 241 || c.n === 205) {
      // 367차 사이클 241(iTNC 530 사이클 설명서 670388-25 3.10절 98쪽 차례 2·99쪽 Q379·Q253): 깊어진 시작점 Q379(윗면 기준)가 있으면
      // 위치 잡기 이송 Q253(0·99999 이상이면 급속)으로 그 위 안전 거리까지 내려가 거기서 뚫는다 — 바닥보다 깊으면 바닥에서 멈춤
      const deep = Math.abs(Q('Q379', 0));
      if (deep > 0 && (c.n === 241 || deep < Math.abs(depth))) {
        if (c.n === 205) start = deep;
        const pre = Q('Q253', 0);
        const z = surface + up * (setup - deep);
        this.feed = pre;
        go(pre > 0 && pre < 99999 ? MOVE_FEED : MOVE_RAPID, up * (z - zD) > 0 ? z : zD);
      }
    }
    this.feed = lead ? lead * this.feedDiv : feed;
    const mode = this.feedMode;
    if (lead) this.feedMode = 95;
    // 563차: 동기 탭은 제어기가 주축을 돌린다(M3 없이 — 전에는 「주축이 멈춘 채 절삭 이동」)
    this.noSpin = lead > 0;
    if ([2, 17, 206, 207, 209].includes(c.n)) this.noteTap();
    const first = this.mb.count;
    const down = this.feed;
    /** 이송 f(0이면 급속)로 물러난다 */
    const leave = (d: number, f: number): void => {
      this.feed = f || down;
      go(f ? MOVE_FEED : MOVE_RAPID, d);
      this.feed = down;
    };
    if (peck > 0 || brk > 0) {
      // 절입 깊이는 공작물 윗면(Q203)부터 잰다
      let d = surface - up * start;
      let guard = 0;
      let p = peck || Math.abs(depth);
      const shrink = (v: number): number => (less > 0 ? Math.max(Math.min(least, v), v - less) || v : v);
      // 다시 들어갈 때 앞 깊이 위에서 멈추는 틈: 200·203은 안전 거리 Q200(차례 3), 205는 Q258(첫 절입)에서 Q259(마지막)까지 고르게(292쪽), 옛 1은 글을 읽지 못해 전처럼 0.5
      let gap = c.n === 1 ? Math.min(setup, 0.5) : setup;
      let gapStep = 0;
      if (c.n === 205) {
        gap = Math.abs(Q('Q258', Math.min(setup, 0.5)));
        let n = 0;
        for (let z = Math.abs(depth) - start, v = p; z > 1e-9 && n < PECK_MAX; n++) {
          z -= v;
          v = shrink(v);
        }
        if (n > 2) gapStep = (Math.abs(Q('Q259', gap)) - gap) / (n - 2);
      }
      let cuts = 0;
      let inside = true;
      while (up * (d - zD) > 1e-9 && guard++ < PECK_MAX) {
        const next = up > 0 ? Math.max(zD, d - p) : Math.min(zD, d + p);
        if (!inside) {
          go(MOVE_RAPID, d + up * gap);
          gap += gapStep;
        }
        // 205·209: 이 절입 안에서 Q257 깊이마다 칩을 끊는다. 물러나는 이송은 탭이면 피치대로, 드릴은 글이 없어 급속(264와 같음)
        for (let b = d - up * brk; brk > 0 && up * (b - next) > 1e-9 && guard++ < PECK_MAX; b -= up * brk) {
          go(MOVE_DRILL, b);
          if (brkBack > 0) leave(b + up * brkBack, lead ? down : 0);
          else if (lead) leave(rD, down);
        }
        go(MOVE_DRILL, next);
        if (next !== zD) {
          // 203: Q213번까지는 칩만 끊고, 그다음은 물러남 이송으로 밖에 나와 쉰다
          inside = cuts < brkCount;
          if (inside) {
            cuts++;
            leave(next + up * brkBack, 0);
          } else {
            cuts = 0;
            leave(rD, out);
            this.dwell(dwellTop);
          }
        }
        d = next;
        p = shrink(p);
      }
      // 안전장치에 닿아 바닥 앞에서 멈췄다(그 깊이에서 물러나는 그대로 그린다)
      if (up * (d - zD) > 1e-9) this.guardStop(`CYCL DEF ${c.n}: 쪼기가 ${PECK_MAX}번을 넘어 바닥에 닿기 전에 멈춤`, line);
    } else go(MOVE_DRILL, zD);
    this.dwell(dwellBottom);
    if (c.n === 203 && out > 0) leave(rD, out);
    // 구멍 가운데(202가 벽에서 비킨 뒤에도 구멍 표는 가운데)
    const hu = this.pos[p0]!;
    const hv = this.pos[p1]!;
    if (c.n === 202) {
      // 526차: 202 보링 — TNC 410 사용 설명서(manualsdir 798526) 128쪽 차례: 바닥 휴지 뒤 M19로 주축 정위치(길은 그대로 — 뒤 판의 각 Q336은 검색 요지),
      // 「If retraction is selected, the tool retracts in the programmed direction by 0.2 mm (fixed value)」, 그다음 Q208(0이면 Q206)로 안전 거리·FMAX로 2차 안전 거리.
      // Q214 방향 1·2 = 평면 첫 축·둘째 축의 -, 3·4 = +, 0 = 비키지 않음(검색 요지). 비키는 이동은 급속(설명서에 속도 없음 — gcode.ts G76 정밀 보링의 시프트 꼴).
      // 전에는 Q208·Q214를 읽지 않고 바닥에서 2차 안전 거리까지 급속으로 나왔다. 가운데로 돌아가는 차례는 그 쪽에 없어 그리지 않음(구멍 표는 가운데)
      const dir = Q('Q214', 0);
      if (dir === 1 || dir === 2 || dir === 3 || dir === 4) {
        pt[p0] = hu;
        pt[p1] = hv;
        const k = dir % 2 ? p0 : p1;
        pt[k] = pt[k]! + (dir < 3 ? -0.2 : 0.2) / (this.displayInch ? 25.4 : 1);
        pt[da] = zD;
        this.emit(MOVE_RAPID, pt[0]!, pt[1]!, pt[2]!, line, FLAG_CYCLE);
      }
    }
    if (c.n === 206 || c.n === 207 || c.n === 209 || c.n === 2 || c.n === 17) go(MOVE_FEED, rD);
    if (c.n === 201 || c.n === 202 || c.n === 241) {
      // 241 물러남(98쪽 차례 5·99쪽 Q208): 물러남 이송 Q208로 안전 거리까지(0이면 뚫는 이송 Q206, 99999 이상이면 급속).
      // 525차: 201 리밍도 같다 — TNC 410 사용 설명서 127쪽 Q208 「Traversing speed of the tool in mm/min when retracting from the hole. If you enter Q208 = 0,
      // the tool retracts at the reaming feed rate」(전에는 Q208을 읽지 않아 Q206으로 나왔다). 526차: 202 보링도 같다(위)
      const ret = Q('Q208', 0);
      if (ret > 0 && ret < 99999) this.feed = ret;
      go(ret >= 99999 ? MOVE_RAPID : MOVE_FEED, rD);
    }
    go(MOVE_RAPID, clear);
    if (this.mb.count > first) {
      const top = [0, 0, 0];
      top[p0] = hu;
      top[p1] = hv;
      top[da] = rD;
      const bottom = [top[0]!, top[1]!, top[2]!];
      bottom[da] = zD;
      // 이동 한도에 막혀 바닥에 닿지 못한 구멍은 구멍 표에 넣지 않는다(뚫린 깊이가 다르다)
      if (this.holeDrawn(first, bottom)) this.pushHoleOut(top, bottom, line, c.n, first);
    }
    this.feed = saveFeed;
    this.feedMode = mode;
    this.noSpin = false;
  }

  /** CYCL DEF 220(원 패턴)·221(격자 패턴): 점마다 두 번째 안전 높이로 옮겨 앞 사이클을 부른다 */
  private patternCycle(n: number, line: number): void {
    // 다듬질 사이클 212~215는 가운데를 사이클이 받아 점마다 부르지 않는다(365차 — 전처럼 알림)
    if (!this.cycle || !this.cycle.ok || FINISH_CYCLES.has(this.cycle.n)) {
      this.w.add(`CYCL DEF ${n}: 부를 드릴 사이클이 없음`, line);
      return;
    }
    this.logDrill(this.cycle.n);
    const Q = (k: string, d = 0): number => this.q.get(k) ?? d;
    const [p0, p1, da] = PLANE_AXES[this.plane]!;
    const clear = Q('Q203') + this.shift[da]! + Math.max(Math.abs(Q('Q200', 2)), Math.abs(Q('Q204')));
    const t = [0, 0, 0];
    const visit = (u: number, v: number): void => {
      t[p0] = this.pos[p0]!;
      t[p1] = this.pos[p1]!;
      t[da] = Math.max(this.pos[da]!, clear);
      this.emit(MOVE_RAPID, t[0]!, t[1]!, t[2]!, line, FLAG_CYCLE);
      t[p0] = u + this.shift[p0]!;
      t[p1] = v + this.shift[p1]!;
      this.emit(MOVE_RAPID, t[0]!, t[1]!, t[2]!, line, FLAG_CYCLE);
      this.known = 7;
      this.cycleCall(line);
    };
    // 점 수(Q241·Q242 × Q243)가 아주 크면 이동 한도에서 멈추도록 점을 모아 두지 않는다
    const more = this.blockLoop();
    if (n === 221) {
      // 494차: 열 수 Q242·줄 수 Q243의 입력 범위 줄은 글로 읽히는 판(TNC 410 사용 설명서 인쇄 161쪽 — 「Number of machining operations
      // on a line」·「Number of passes」)에 없어, 같은 「가공 수」 셈 값인 Q241(1~99999 정수 — 447차)과 같게 봄(결정 12-11 — 원칙).
      // 1 밑·소수는 그림 그대로(1 밑은 하나, 소수는 반올림) 두고 447차 꼴로 알림 — 99999 넘음은 Q241처럼 이동 한도 시험 길이라 그대로
      const colQ = Q('Q242', 1);
      const rowQ = Q('Q243', 1);
      const r3 = (v: number): number => Math.round(v * 1000) / 1000;
      if (colQ < 1) this.w.add(`CYCL DEF ${n}: 열 수 Q242가 1보다 작아(${r3(colQ)}) 1로 읽음`, line);
      else if (!Number.isInteger(colQ)) this.w.add(`CYCL DEF ${n}: 열 수 Q242가 정수가 아니어서(${r3(colQ)}) 반올림해 읽음`, line);
      if (rowQ < 1) this.w.add(`CYCL DEF ${n}: 줄 수 Q243이 1보다 작아(${r3(rowQ)}) 1로 읽음`, line);
      else if (!Number.isInteger(rowQ)) this.w.add(`CYCL DEF ${n}: 줄 수 Q243이 정수가 아니어서(${r3(rowQ)}) 반올림해 읽음`, line);
      const cols = Math.max(1, Math.round(colQ));
      const rows = Math.max(1, Math.round(rowQ));
      const rot = (Q('Q224') * Math.PI) / 180;
      const x0 = Q('Q225');
      const y0 = Q('Q226');
      for (let j = 0; j < rows && !this.mb.overflow; j++)
        for (let i = 0; i < cols && more(); i++) {
          const dx = i * Q('Q237');
          const dy = j * Q('Q238');
          visit(x0 + dx * Math.cos(rot) - dy * Math.sin(rot), y0 + dx * Math.sin(rot) + dy * Math.cos(rot));
        }
    } else {
      const cx = Q('Q216');
      const cy = Q('Q217');
      const dia = Q('Q244');
      // 435차: 피치원 지름 Q244는 설명서 입력 범위 0~99999.9999(iTNC 530 사이클 설명서 670388-25 6.2절 176쪽) — 음수를 부호 그대로
      // 반지름으로 쓰면 점이 가운데 건너편(180° 돌아간 자리)에 찍혔다. 같은 파일의 거리 값(Q200·Q204)처럼 절댓값으로 읽고 알림
      if (dia < 0) this.w.add(`CYCL DEF ${n}: 피치원 지름이 음수(${Math.round(dia * 1000) / 1000})여서 절댓값으로 읽음`, line);
      const r = Math.abs(dia) / 2;
      const a0 = Q('Q245');
      const a1 = Q('Q246', 360);
      // 447차: 점 수 Q241은 설명서 입력 범위 1~99999의 정수(iTNC 530 사이클 설명서 글 판 6.2절 174쪽 — 같은 쪽 Q244와 달리 소수 자리 없음)
      // — 1 밑·소수를 경고 없이 1로 올리거나 반올림했다. 그림은 그대로(1 밑은 한 점, 소수는 반올림) 두고 440차 꼴로 알림
      // (99999 넘음은 이동 한도 시험이 아주 큰 점 수로 한도를 넘기는 길이라 그대로)
      const cntQ = Q('Q241', 1);
      if (cntQ < 1) this.w.add(`CYCL DEF ${n}: 점 수 Q241이 1보다 작아(${Math.round(cntQ * 1000) / 1000}) 1로 읽음`, line);
      else if (!Number.isInteger(cntQ)) this.w.add(`CYCL DEF ${n}: 점 수 Q241이 정수가 아니어서(${Math.round(cntQ * 1000) / 1000}) 반올림해 읽음`, line);
      const cnt = Math.max(1, Math.round(cntQ));
      let step = Q('Q247');
      const full = Math.abs(Math.abs(a1 - a0) - 360) < 1e-9;
      if (!step) step = cnt > 1 ? (a1 - a0) / (full ? cnt : cnt - 1) : 0;
      for (let k = 0; k < cnt && more(); k++) {
        const a = ((a0 + k * step) * Math.PI) / 180;
        visit(cx + r * Math.cos(a), cy + r * Math.sin(a));
      }
    }
  }

  /** 표지 줄(여러 파일을 함께 열었으면 지금 줄이 든 프로그램 구획 안에서만 — 표지는 프로그램마다 따로) */
  private findLabel(name: string, at: number): number {
    if (!this.labels) {
      this.labels = new Map();
      const re = this.iso ? LBL_ISO : LBL;
      for (let i = 0; i < this.src.lineCount; i++) {
        const m = re.exec(headless(sourceLine(this.src, i)));
        if (!m) continue;
        const key = `${this.multi ? this.sectionAt(i) : 0}:${m[1]!.toUpperCase()}`;
        if (!this.labels.has(key)) this.labels.set(key, i);
      }
    }
    return this.labels.get(`${this.multi ? this.sectionAt(at) : 0}:${name.toUpperCase()}`) ?? -1;
  }

  // ── 다른 프로그램 부르기(CALL PGM, DIN/ISO %이름) — 함께 연 파일·같은 글의 BEGIN PGM 구획 ──
  private pgmIndex(): { names: string[]; head: number; body: number; end: number; job: boolean }[] {
    if (this.pgms) return this.pgms;
    const out: { names: string[]; head: number; body: number; end: number; job: boolean }[] = [];
    const reIso = /^\s*%([^\s*;]+)\s+G7[01]\b/i;
    const jobs = jobFileLines(this.src);
    let last: (typeof out)[number] | null = null;
    for (let i = 0; i < this.src.lineCount; i++) {
      const job = jobs?.get(i);
      if (job !== undefined) {
        last = { names: [pgmBase(job)], head: i, body: i + 1, end: this.src.lineCount, job: true };
        out.push(last);
        continue;
      }
      const t = sourceLine(this.src, i);
      const nm = (/^BEGIN\s+PGM\s+("[^"]*"|\S+)/i.exec(headless(t)) ?? reIso.exec(t))?.[1];
      if (!nm) continue;
      if (last?.job && last.names.length === 1) {
        // 함께 연 파일의 머리: 파일 이름과 프로그램 이름 모두로 부를 수 있다
        last.names.push(pgmBase(nm));
        last.body = i + 1;
      } else {
        last = { names: [pgmBase(nm)], head: i, body: i + 1, end: this.src.lineCount, job: false };
        out.push(last);
      }
    }
    // 주 프로그램에 머리가 없으면(조각) 맨 앞을 주 프로그램 구획으로
    if (!out.length || out[0]!.job) out.unshift({ names: [pgmBase(this.name)], head: 0, body: 0, end: this.src.lineCount, job: false });
    for (let k = 0; k < out.length - 1; k++) out[k]!.end = out[k + 1]!.head;
    return (this.pgms = out);
  }

  /** 줄 i가 든 프로그램 구획 번호(첫 머리 앞이면 0) */
  private sectionAt(i: number): number {
    const p = this.pgmIndex();
    let k = 0;
    while (k + 1 < p.length && p[k + 1]!.head <= i) k++;
    return k;
  }

  private callPgm(arg: string, line: number): void {
    const want = pgmBase(arg);
    const p = this.pgmIndex();
    const cur = this.sectionAt(line);
    const target = p.findIndex((s, k) => k !== cur && s.names.includes(want));
    if (target < 0) {
      this.missingProgram(want, `CALL PGM ${want}: 프로그램을 찾지 못함 — 다른 파일이면 함께 열어야 읽음`, line);
      return;
    }
    if (this.stack.length > 64) {
      this.w.add('부프로그램 호출이 너무 깊음 — 멈춤', line);
      this.ended = true;
      return;
    }
    const s = p[target]!;
    this.stack.push({ ret: this.pc, reps: 1, start: s.body, pgmEnd: s.end });
    this.pc = s.body;
  }

  /** 불린 프로그램의 끝(END PGM·구획 끝): 부른 곳으로 돌아간다. 불린 프로그램 안이 아니면 false */
  private returnPgm(): boolean {
    let k = this.stack.length - 1;
    while (k >= 0 && this.stack[k]!.pgmEnd === undefined) k--;
    if (k < 0) return false;
    this.pc = this.stack[k]!.ret;
    this.stack.length = k;
    return true;
  }

  private callLbl(T: string[], line: number): void {
    const name = T[2] ?? '';
    const target = this.findLabel(name, line);
    if (target < 0) {
      this.w.add(`CALL LBL ${name}: 표지가 없음`, line);
      return;
    }
    const repTok = T.findIndex((x) => /^REP/i.test(x));
    let rep = 0;
    if (repTok >= 0) {
      // 394차: 반복 수를 parseInt 뒤 `|| 0`으로 읽어 글자·Q 변수·빠진 값·음수는 경고 없이 0, 소수·지수 글은 앞 자릿수만 반복했다 —
      // 수 글(설명서 꼴 REP n, 프로그램 화면 꼴 REP n/n)만 읽고 그 밖은 지금처럼 반복하지 않되 알린다(392차 꼴 — 받지 않음)
      const v = T[repTok]!.slice(3) || T[repTok + 1] || '';
      if (/^\d+(?:\/\d+)?$/.test(v)) rep = parseInt(v, 10);
      else this.w.add(`CALL LBL ${name}: REP 값을 읽지 못해 반복하지 않음`, line);
    }
    if (target < line && repTok < 0 && this.lbl0Between(target, line)) {
      // REP 없이 앞쪽 표지를 부르고 그 사이에 LBL 0이 있으면 부프로그램 호출
      if (this.stack.length > 64) {
        this.w.add('부프로그램 호출이 너무 깊음 — 멈춤', line);
        this.ended = true;
        return;
      }
      this.stack.push({ ret: this.pc, reps: 1, start: target + 1 });
      this.pc = target + 1;
      return;
    }
    if (target < line) {
      // 구간 반복: LBL과 CALL 사이를 rep번 더
      if (repTok < 0) this.w.add(`CALL LBL ${name}: REP 없는 앞쪽 표지(구간 반복 0번) — 아무것도 하지 않음`, line);
      const left = this.sectionReps.get(line) ?? rep;
      if (left > 0) {
        this.sectionReps.set(line, left - 1);
        this.pc = target + 1;
      } else this.sectionReps.delete(line);
      return;
    }
    if (this.stack.length > 64) {
      this.w.add('부프로그램 호출이 너무 깊음 — 멈춤', line);
      this.ended = true;
      return;
    }
    this.stack.push({ ret: this.pc, reps: Math.max(1, rep + (rep > 0 ? 1 : 0)), start: target + 1 });
    this.pc = target + 1;
  }

  /** 줄 a와 b 사이에 LBL 0이 있는지 */
  private lbl0Between(a: number, b: number): boolean {
    const re = this.iso ? LBL_ISO : LBL;
    for (let i = a + 1; i < b; i++) if (/^"?0"?$/.test(re.exec(headless(sourceLine(this.src, i)))?.[1] ?? '')) return true;
    return false;
  }

  private fn(b: HBlock, line: number): void {
    const m = /^FN\s*(\d+)\s*:\s*(.*)$/i.exec(b.text);
    if (!m) return;
    const k = +m[1]!;
    const body = m[2]!.trim();
    if (k <= 8 || k === 13) {
      const a = /^(Q[LRS]?\d+)\s*=\s*(.+)$/i.exec(body);
      if (!a) return;
      let e = a[2]!;
      if (k === 4) e = e.replace(/\bDIV\b/gi, '/');
      if (k === 5) e = `SQRT(${e.replace(/^SQRT\s*/i, '')})`;
      if (k === 6) e = `SIN(${e.replace(/^SIN\s*/i, '')})`;
      if (k === 7) e = `COS(${e.replace(/^COS\s*/i, '')})`;
      if (k === 8) {
        const [x, y] = e.split(/\bLEN\b/i);
        e = `SQRT((${x})^2+(${y ?? 0})^2)`;
      }
      if (k === 13) {
        const [x, y] = e.split(/\bANG\b/i);
        e = `ATAN2(${y ?? 0},${x})`;
      }
      this.q.set(a[1]!.toUpperCase(), this.expr(e));
      this.log?.use(a[1]!.toUpperCase(), true, line);
      return;
    }
    if (k >= 9 && k <= 12) {
      const c = /^IF\s+(.+?)\s+(EQU|NE|GT|LT)\s+(.+?)\s+GOTO\s+LBL\s+(\S+)/i.exec(body);
      if (!c) return;
      const x = this.value(c[1]!);
      const y = this.value(c[3]!);
      const op = c[2]!.toUpperCase();
      const ok = op === 'EQU' ? Math.abs(x - y) < 1e-9 : op === 'NE' ? Math.abs(x - y) >= 1e-9 : op === 'GT' ? x > y : x < y;
      if (ok) {
        const t = this.findLabel(c[4]!, line);
        if (t >= 0) this.pc = t + 1;
        else this.w.add(`FN ${k}: LBL ${c[4]}이(가) 없음`, line);
      }
      return;
    }
    if (k === 14) {
      this.w.add('FN 14 오류 신호 — 멈춤', line);
      this.ended = true;
      return;
    }
    this.w.add(`FN ${k}은(는) 지원하지 않음`, line);
  }

  private qAssign(text: string): void {
    const a = /^(Q[LRS]?\d+)\s*=\s*(.+)$/i.exec(text);
    // QS(글 변수)는 좌표에 쓰이지 않는다
    if (!a || /^QS/i.test(a[1]!) || a[2]!.trim().startsWith('"')) return;
    this.q.set(a[1]!.toUpperCase(), this.value(a[2]!));
    this.log?.use(a[1]!.toUpperCase(), true, this.logLine);
  }

  /** M 낱말 처리. 블록 끝에서 할 일(M99 사이클 호출)은 afterMove로 */
  private mWords(T: string[], line: number, inCycleCall: boolean): { m99: boolean } {
    let m99 = false;
    for (const w of T) {
      const m = /^M(\d+)$/i.exec(w);
      if (!m) continue;
      const n = +m[1]!;
      if (n === 3 || n === 13) this.spindleDir = 3;
      else if (n === 4 || n === 14) this.spindleDir = 4;
      else if (n === 5 || n === 0) this.spindleDir = 0;
      if (n === 0 || n === 1) this.halted = true;
      if (n === 7 || n === 8 || n === 13 || n === 14) this.coolant = true;
      else if (n === 9) this.coolant = false;
      else if (n === 99) m99 = !inCycleCall;
      else if (n === 89) this.modalCall = true;
      else if (n === 128) {
        this.axisFeed = false;
        this.setTcp(true);
      } else if (n === 129) this.tcpEnd = true;
      else if (n === 116 || n === 117) this.m116 = n === 116;
      else if (n === 2 || n === 30) {
        // 부프로그램(LBL)이 M30 뒤에 오는 것이 흔하다 — 끝
        this.ended = true;
      } else if (n === 136 || n === 137) {
        // 523차: M136 = F를 mm/분이 아니라 주축 한 바퀴당 mm로, M137 = 되돌림(iTNC 530 사용 설명서 「Feed rate in millimeters per spindle revolution: M136」). 블록 처음부터 듣는다
        this.feedMode = n === 136 ? 95 : 94;
        if (this.fw) this.feed = this.perRev(this.fw);
      } else if (n === 140) this.w.add('M140(공구 축 방향 물러나기)은 그리지 않음', line);
    }
    return { m99 };
  }

  /** 낱말에서 좌표 읽기(I 증분, Q 변수, 원점 이동 반영). 주어지지 않은 축은 undefined */
  private coords(T: string[], line: number): (number | undefined)[] {
    const out: (number | undefined)[] = [undefined, undefined, undefined];
    let rot = false;
    // 579차: M128은 블록 처음부터 듣는다(mWords보다 먼저 — 이 블록의 각도 그 상태의 것이다)
    if (T.some((w) => /^M128$/i.test(w))) this.setTcp(true);
    for (const w of T.slice(1)) {
      const m = /^(I?)([XYZ])([+-]?[\d.]*Q?[LRS]?\d*[\d.]*)$/i.exec(w);
      if (!m || m[3] === '') {
        // 391차: 축 낱말 꼴(X+…·IY+…·Z1E1)인데 값을 읽지 못하면(지수 글·글자·쉼표 소수) 그 축만 경고 없이 빠졌다 — 지금처럼 빼고 그리되 알린다
        // (지수 글을 받을지는 388차 BLK FORM처럼 결정 거리). 축 글자만 있는 낱말(m[3] === '')은 그대로 둔다
        if (!m && /^I?[XYZ][-+\d.]/i.test(w)) this.w.add(`좌표 낱말 '${w}'을(를) 읽지 못해 그 축은 빼고 그림`, line);
        rot ||= !m && /^I?[ABC]/i.test(w);
        continue;
      }
      const a = AXES.indexOf(m[2]!.toUpperCase());
      const v = this.value(m[3]!);
      out[a] = m[1] ? this.pos[a]! + v : v + this.shift[a]!;
    }
    if (rot) {
      const t: (number | undefined)[] = [undefined, undefined, undefined];
      let bits = 0;
      let bad = false;
      let lost = 0;
      for (const w of T.slice(1)) {
        const m = /^(I?)([ABC])([+-]?[\d.]*Q?[LRS]?\d*[\d.]*)$/i.exec(w);
        // 581차: 값을 읽지 못한 회전축 낱말(A+1E1·A+30,5)도 X·Y·Z처럼 알린다. 그 각은 모른다
        const no = !m && /^I?([ABC])[-+\d.]/i.exec(w);
        if (no) {
          this.w.add(`좌표 낱말 '${w}'을(를) 읽지 못해 그 축은 빼고 그림`, line);
          this.loseTurn('ABC'.indexOf(no[1]!.toUpperCase()));
        }
        if (!m || m[3] === '') continue;
        const k = 'ABC'.indexOf(m[2]!.toUpperCase());
        // 579차: Q120~Q122는 PLANE이 셈해 둔 회전축 각이라 이 프로그램 글로는 모른다. 580차: 켜진 평면의 것이면 공구가 그 평면에 맞춰 선다
        const q = /^([+-]?)Q12([012])$/i.exec(m[3]!);
        if (q && this.planeSet) {
          bits |= 1 << k;
          bad ||= !!m[1] || q[1] === '-' || +q[2]! !== k;
          continue;
        }
        if (q && this.kin) {
          this.loseTurn(k);
          continue;
        }
        if (q) lost |= 1 << k;
        t[k] = this.value(m[3]!) + (m[1] ? this.turnAt[k]! : 0);
        if (m[1]) this.turnRel |= 1 << k;
      }
      if (t.some((v) => v !== undefined)) this.logTurn(t, line);
      for (let k = 0; k < 3; k++) if (lost & (1 << k)) this.loseTurn(k);
      if (bits) this.turnToPlane(bits, bad, line);
      // 578차: 0도가 아닌 각으로 돈 프로그램은 G-code처럼 회전축을 쓴 것이다 — 전에는 PLANE·M128 없이 `L A+90`으로 돌려 깎는 프로그램을 깎기가 똑바로 선 채 깎았다
      if (t.some((v) => v)) this.sawRotary = true;
    }
    if (T[0]!.toUpperCase() === 'LN') {
      const d = [0, 0, 0];
      for (const w of T.slice(1)) {
        const m = /^T([XYZ])([+-]?[\d.]*Q?[LRS]?\d*[\d.]*)$/i.exec(w);
        if (m?.[2]) d[AXES.indexOf(m[1]!.toUpperCase())] = this.value(m[2]);
      }
      this.logDir(d, line, this.outXf);
    }
    return out;
  }

  /** 반경 보정·이송·M 낱말 */
  private modal(T: string[], line: number): { rapid: boolean; m99: boolean; machine: number } {
    let rapid = false;
    /** 0 = 아님, 91 = M91(기계 원점 기준), 92 = M92(기계 고정점 기준) */
    let machine = 0;
    const compBefore = this.comp;
    for (let i = 1; i < T.length; i++) {
      const w = T[i]!.toUpperCase();
      if (w === 'R0') this.comp = 0;
      else if (w === 'RL') this.comp = 1;
      else if (w === 'RR') this.comp = 2;
      else if (w === 'FMAX') rapid = true;
      else if (w === 'FAUTO' || (w === 'F' && (T[i + 1] ?? '').toUpperCase() === 'AUTO')) [this.feed, this.fw] = [this.auto(), this.autoFw];
      else if (/^F[UZ]?[+-]?[\d.Q]/.test(w)) {
        if (!afterM128(T, i)) this.setFeed([w], line);
      } else if (w === 'M91') machine = 91;
      else if (w === 'M92') machine = 92;
    }
    // 윤곽 부프로그램(SL 사이클): 보정은 윤곽의 쪽을 정할 뿐이고 이송·M 기능은 읽지 않는다(설명서 9.1절 266쪽)
    if (this.cap) return { rapid, m99: false, machine: 0 };
    this.fmaxLast = rapid;
    if (this.comp !== compBefore) this.compNote(line);
    const { m99 } = this.mWords(T, line, false);
    return { rapid, m99, machine };
  }

  /** 608차: M116 = 회전축의 이송을 mm/분으로(iTNC 530 사용 설명서 280쪽) */
  private m116 = false;
  protected override isRapid(): boolean {
    return this.fmaxLast;
  }
  /** 같은 쪽: 「interprets the programmed feed rate in a rotary axis in degrees per minute」. 직선 축과 함께 도는 것과 인치 프로그램(F가 0.1 inch/분)은 적혀 있지 않다 */
  protected override turnWay(way: number, sum: number, axes: number): number {
    return way > 1e-9 || axes & (axes - 1) || this.m116 || this.displayInch ? NaN : sum;
  }
  /**
   * 609차: FUNCTION TCPM F TCP는 「the actual relative velocity between the tool point (tool center point) and the workpiece」, F CONT는 「the contouring feed rate of the axis programmed in the respective NC block」
   * (iTNC 530 사용 설명서 507쪽) — F CONT에서 직선 축과 회전축이 함께 가면 어떻게 합치는지는 적혀 있지 않다
   */
  private axisFeed = false;
  protected override tipFeed(): boolean {
    return this.tcp && !this.axisFeed;
  }

  private afterMove(m99: boolean, line: number): void {
    if (this.cap) return this.spinOff();
    this.logEnd(this.pos, true);
    this.spun();
    if (m99 || this.modalCall) this.cycleCall(line);
    // 572차: M89는 M99가 든 블록·CYCL CALL POS·새 가공 사이클 정의에서 꺼진다(iTNC 530 사이클 설명서 56쪽) — 전에는 M99 뒤의 이동마다 구멍이 더 생겼다
    if (m99) this.modalCall = false;
  }

  private setDir(x0: number, y0: number, x1: number, y1: number): void {
    const l = Math.hypot(x1 - x0, y1 - y0);
    if (l > 1e-12) this.lastDir = [(x1 - x0) / l, (y1 - y0) / l];
  }

  /** note: 대신 그리기 알림(423차 — APPR·DEP) — 끝점을 셈한 뒤 그 직선이 한도 안일 때만 낸다 */
  private linear(T: string[], line: number, note = ''): void {
    const c = this.coords(T, line);
    const { rapid, m99, machine } = this.modal(T, line);
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const s0 = this.pos[a0]!;
    const s1 = this.pos[a1]!;
    if (machine && c.some((v) => v !== undefined)) {
      const mo = this.o.machineOffset;
      if (machine === 91 && mo) {
        // M91 값은 기계 원점 기준: 공작물 원점의 기계 좌표를 알면 실제 위치로
        for (let a = 0; a < 3; a++) if (c[a] !== undefined) c[a] = c[a]! - this.shift[a]! - mo[a]!;
        // 572차: 기계 좌표는 좌표 변환·기울인 평면 밖이다 — 화면 자리에서 그 축만 바꾸고 변환 전 좌표로 되돌린다(전에는 기계 Z로 가는 이동도 함께 돌아 옆으로 갔다)
        const inv = this.outXf && invertAffine(this.outXf);
        if (inv) {
          const d = this.outPoint(this.pos).map((v, a) => c[a] ?? v);
          applyAffine(inv, d, d);
          for (let a = 0; a < 3; a++) c[a] = d[a]!;
        }
      } else {
        const mask = (c[0] !== undefined ? 1 : 0) | (c[1] !== undefined ? 2 : 0) | (c[2] !== undefined ? 4 : 0);
        this.machSafeAxes = 1 << PLANE_AXES[this.plane]![2];
        if (note) this.w.add(note, line);
        // 545차: 공구 축이 든 블록만(G-code machineEstimate와 같음 — X·Y만 준 M91은 공구 축을 옮기지 않는다)
        if (mask & this.machSafeAxes) this.w.add(`M${machine} 기계 좌표 쪽 이동 — 작업 원점의 기계 위치를 몰라 공구 축을 안전 높이(경로 맨 위 + 여유)로 그림`, line);
        if (this.machineRetract(mask, line, rapid ? MOVE_RAPID : MOVE_FEED)) this.w.add(`M${machine} X·Y 기계 위치를 몰라 그 축은 제자리에 둠`, line);
        return this.afterMove(m99, line);
      }
    }
    const x = c[0] ?? this.pos[0]!;
    const y = c[1] ?? this.pos[1]!;
    const z = c[2] ?? this.pos[2]!;
    // 423차: 「끝점까지 직선으로 그림」은 그 직선이 한도 안일 때만(lineFits — 아래 emit과 같은 문턱)
    if (note && this.lineFits(x, y, z)) this.w.add(note, line);
    if (c.some((v) => v !== undefined)) {
      const set = (c[0] !== undefined ? 1 : 0) | (c[1] !== undefined ? 2 : 0) | (c[2] !== undefined ? 4 : 0);
      this.axSet |= set;
      this.emit(rapid ? MOVE_RAPID : MOVE_FEED, x, y, z, line, machine ? FLAG_MACHINE : 0);
      this.give(set);
      this.setDir(s0, s1, this.pos[a0]!, this.pos[a1]!);
    }
    this.afterMove(m99, line);
  }

  /**
   * 568차: 윤곽 접근 APPR·이탈 DEP(LT 접선 직선·LN 수직 직선·CT 접선 원호·LCT 접선 원호와 직선, 극좌표 PLT·PLN·PCT·PLCT) — iTNC 530 사용 설명서
   * (340 422, manualsdir 798663) 191~197·207~208쪽. 전에는 끝점까지 곧게 이어, 길이·각만 적는 이탈(DEP LT·LN·CT)은 아예 그려지지 않았다.
   * - PA = 첫 윤곽점(적은 좌표), PH = 셈한 보조점: LT는 첫 요소의 접선 뒤로 LEN, LN은 보정 쪽 수직으로 LEN + 공구 반지름, CT는 반지름 R·중심각 CCA,
   *   LCT는 PS에서 곧게 와서 첫 요소에 접하는 반지름 R의 호로. 이탈은 마지막 요소에서 거꾸로. R은 공구 중심 길의 반지름이라(207쪽 프로그램이 공구 반지름 10에 R5)
   *   윤곽 좌표의 호는 R + 공구 반지름으로 그린다 — 보정 경로(comp.ts)가 반지름만큼 옮기면 R이 된다. CT의 R이 음수면 보정 반대쪽 호.
   * - 이송: LT·LN·CT는 PS → PH를 앞 이송으로(앞 위치 결정이 FMAX면 급속 — TNC 640 사용 설명서 291쪽), LCT는 블록의 F로. 공구 축 좌표가 있으면 평면으로 PH에 간 뒤 축으로.
   * - 보정은 APPR에서 켜지고 DEP에서 꺼진다.
   * 정하지 못하면(다음 요소 방향·보정 쪽·값·앞 자리를 모름, 윤곽 부프로그램 안, 셈이 서지 않는 반지름) false — 부르는 쪽이 전처럼 직선과 알림으로
   */
  private apprDep(T: string[], line: number): boolean {
    if (this.cap || this.iso) return false;
    const dep = /^DEP$/i.test(T[0]!);
    const m = /^(P?)(LT|LN|CT|LCT)$/i.exec(T[1] ?? '');
    if (!m || (!dep && !/^APPR$/i.test(T[0]!))) return false;
    const kind = m[2]!.toUpperCase();
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const both = (1 << a0) | (1 << a1);
    if ((this.known & both) !== both) return false;
    /** 'LEN15'·'LEN 15'·'CCA+180'·'R+8' 꼴의 값(R0은 보정 낱말) */
    const val = (key: string): number | undefined => {
      for (let i = 2; i < T.length; i++) {
        const u = T[i]!.toUpperCase();
        if (u === 'R0' || !u.startsWith(key)) continue;
        const v = u === key ? (T[i + 1] ?? '') : u.slice(key.length);
        if (/^[+-]?(?:[\d.]+|Q[LRS]?\d+)$/i.test(v)) return this.value(v);
      }
      return undefined;
    };
    let side = this.comp;
    if (!dep) for (const w of T) side = /^RL$/i.test(w) ? 1 : /^RR$/i.test(w) ? 2 : /^R0$/i.test(w) ? 0 : side;
    // 보정 쪽(왼쪽 +1·오른쪽 -1) — 곧은 접선(LT) 말고는 이것이 호·수직의 쪽을 정한다
    const sg = side === 1 ? 1 : side === 2 ? -1 : 0;
    if (!sg && kind !== 'LT') return false;
    const P = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
    let c = this.coords(T, line);
    if (m[1] && (!dep || kind === 'LCT')) {
      if (!this.cc) return false;
      c = this.polarEnd(T, c, this.cc);
    }
    const axis = c[a2] !== undefined && Math.abs(c[a2]! - P[a2]!) > 1e-12;
    const s: [number, number] = [P[a0]!, P[a1]!];
    /** 적은 끝점(APPR는 PA, DEP LCT는 PN) */
    const e: [number, number] = [c[a0] ?? s[0], c[a1] ?? s[1]];
    // 윤곽점과 그 자리의 윤곽 방향
    const A = dep ? s : e;
    const t = dep ? this.lastDir : this.nextDir(e, c[a2] ?? P[a2]!);
    if (!t) return false;
    const n: [number, number] = [-t[1] * sg, t[0] * sg];
    const dia = this.toolInfo.get(this.tool)?.diameter;
    const scale = this.outXf ? affinePlane(this.outXf, this.plane).scale : 1;
    const r = !sg ? 0 : (this.toolRadius() ?? (dia !== undefined ? dia / 2 : 0)) / (scale > 0 ? scale : 1);
    /** 보조점 PH(DEP LT·LN·CT는 끝점 PN)와 호 */
    let H: [number, number];
    let arc: { c: [number, number]; sweep: number } | null = null;
    if (kind === 'LT' || kind === 'LN') {
      const len = val('LEN');
      if (len === undefined || !(len >= 0)) return false;
      const d = kind === 'LN' ? n : dep ? t : [-t[0], -t[1]];
      const l = kind === 'LN' ? len + r : len;
      H = [A[0] + d[0]! * l, A[1] + d[1]! * l];
    } else {
      const R = kind === 'CT' ? val('R') : Math.abs(val('R') ?? 0);
      if (!R) return false;
      // 보정 쪽으로 잰 윤곽 좌표의 호 반지름(R이 음수면 반대쪽) — 공구 반지름보다 작은 반대쪽 호는 윤곽 좌표로 적을 수 없다
      const rho = R + r;
      if (!(rho * R > 0)) return false;
      const C: [number, number] = [A[0] + n[0] * rho, A[1] + n[1] * rho];
      const dir = sg * R > 0 ? 1 : -1;
      const spin = (a: number): [number, number] => {
        const x = A[0] - C[0];
        const y = A[1] - C[1];
        return [C[0] + x * Math.cos(a) - y * Math.sin(a), C[1] + x * Math.sin(a) + y * Math.cos(a)];
      };
      let ang: number;
      if (kind === 'CT') {
        const cca = val('CCA');
        if (cca === undefined || !(cca > 0)) return false;
        ang = (Math.min(cca, 360) * Math.PI) / 180;
      } else {
        // 공구 중심 원(반지름 R)에 PS(이탈은 PN)에서 그은 접선 — 도는 쪽으로 이어지는 하나
        const du = C[0] - (dep ? e[0] : s[0]);
        const dv = C[1] - (dep ? e[1] : s[1]);
        const D = Math.hypot(du, dv);
        if (!(D > R * (1 + 1e-9))) return false;
        const g = Math.atan2(dv, du) + (dep ? dir : -dir) * Math.asin(R / D);
        const l = Math.sqrt(D * D - R * R);
        const tu = (dep ? e[0] : s[0]) + Math.cos(g) * l;
        const tv = (dep ? e[1] : s[1]) + Math.sin(g) * l;
        ang = (Math.atan2(tv - C[1], tu - C[0]) - Math.atan2(A[1] - C[1], A[0] - C[0])) * (dep ? dir : -dir);
        ang = ((ang % TAU) + TAU) % TAU;
        if (ang > TAU - 1e-9) ang = 0;
      }
      H = spin((dep ? dir : -dir) * ang);
      if (ang > 1e-9) arc = { c: C, sweep: dir * ang };
      const b = Math.abs(rho);
      if (!this.lineFits(...this.at3(C[0] - b, C[1] - b, P[a2]!)) || !this.lineFits(...this.at3(C[0] + b, C[1] + b, P[a2]!))) return false;
    }
    const wEnd = c[a2] ?? P[a2]!;
    if (![A, H, e].every((q) => this.lineFits(...this.at3(q[0], q[1], wEnd)))) return false;
    const fast = this.fmaxLast;
    const fPrev = this.feed;
    const { rapid, m99 } = this.modal(
      T.filter((w) => !/^R[LR0]$/i.test(w)),
      line,
    );
    const feed = this.feed;
    const K = rapid ? MOVE_RAPID : MOVE_FEED;
    let w = P[a2]!;
    const go = (k: number, q: readonly [number, number]): void => {
      this.emit(k, ...this.at3(q[0], q[1], w), line);
    };
    const comp = (v: number): void => {
      if (this.comp === v) return;
      this.comp = v;
      this.compNote(line);
    };
    const down = (): void => {
      if (!axis) return;
      w = wEnd;
      this.emit(K, ...this.at3(this.pos[a0]!, this.pos[a1]!, w), line);
    };
    const turn = (q: readonly [number, number]): void => {
      if (arc) this.emitArc(this.plane, this.at3(arc.c[0], arc.c[1], w), arc.sweep, ...this.at3(q[0], q[1], w), line);
    };
    if (!dep) {
      if (kind !== 'LN') comp(side);
      if (kind !== 'LCT' && fPrev > 0) this.feed = fPrev;
      go(kind !== 'LCT' && fast ? MOVE_RAPID : K, H);
      this.feed = feed;
      down();
      comp(side);
      if (kind === 'LT' || kind === 'LN') go(K, A);
      else turn(A);
      this.lastDir = [t[0], t[1]];
    } else {
      if (kind === 'LN') comp(0);
      if (kind === 'LT' || kind === 'LN') {
        go(K, H);
        this.lastDir = kind === 'LN' ? n : [t[0], t[1]];
      } else {
        turn(H);
        const a = arc ? arc.sweep : 0;
        this.lastDir = [t[0] * Math.cos(a) - t[1] * Math.sin(a), t[0] * Math.sin(a) + t[1] * Math.cos(a)];
      }
      comp(0);
      down();
      if (kind === 'LCT') {
        go(K, e);
        this.setDir(H[0], H[1], e[0], e[1]);
      }
    }
    if (c[a2] !== undefined) this.give(1 << a2);
    this.afterMove(m99, line);
    return true;
  }

  /** 작업 평면 좌표(u, v)와 공구 축 w → X·Y·Z */
  private at3(u: number, v: number, w: number): [number, number, number] {
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const p: [number, number, number] = [0, 0, 0];
    p[a0] = u;
    p[a1] = v;
    p[a2] = w;
    return p;
  }

  /**
   * 568차: APPR 뒤 첫 윤곽 요소가 PA(at, 공구 축 w)에서 떠나는 방향 — 뒤 블록을 그리지 않고 미리 읽는다(윤곽 부프로그램을 모으는 capMove 길). 표지·주석·극(CC)·
   * M 기능·평면에서 움직이지 않는 이동은 지나가고, 그 밖의 블록(부르기·사이클·공구·Q 대입 등)을 만나거나 방향이 없으면 null
   */
  private nextDir(at: readonly [number, number], w: number): [number, number] | null {
    const { pc, blocks, known, comp, feed, fw, cc, lastDir, dr, fkPole, stateVer, w: warn } = this;
    const pos = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
    const cap: SlCapture = { els: [], corners: [], comp: 0, start: [at[0], at[1]], axis: false, skipped: new Set(), xf0: this.outXf, mFor: null, toCall: null, oval: false, line: pc, use3d: false, zs: [], ze: [] };
    try {
      this.cap = cap;
      this.w = new NcWarnings();
      this.lastDir = null;
      const p = this.at3(at[0], at[1], w);
      for (let a = 0; a < 3; a++) this.pos[a] = p[a]!;
      for (let i = 0; i < APPR_LOOK && this.pc < this.src.lineCount && !cap.els.length; i++) {
        const b = this.readBlock(this.pc);
        this.pc = b.next;
        const t0 = (b.toks[0] ?? '*').toUpperCase();
        if (t0.startsWith('*') || /^M\d+$/.test(t0) || (t0 === 'LBL' && !/^"?0"?$/.test(b.toks[1] ?? ''))) continue;
        if (!APPR_NEXT.has(t0)) return null;
        this.exec(b);
        // 다음 블록 자료가 있어야 풀리는 FK
        if (/^F[LC]$/.test(t0) && !cap.els.length) return null;
      }
    } catch (err) {
      if (!(err instanceof ExprError)) throw err;
      return null;
    } finally {
      this.cap = null;
      this.w = warn;
      for (let a = 0; a < 3; a++) this.pos[a] = pos[a]!;
      Object.assign(this, { pc, blocks, known, comp, feed, fw, cc, lastDir, dr, fkPole, stateVer });
    }
    const el = cap.els[0];
    if (!el) return null;
    const du = el.arc ? (el.sweep > 0 ? el.cv - el.sv : el.sv - el.cv) : el.eu - el.su;
    const dv = el.arc ? (el.sweep > 0 ? el.su - el.cu : el.cu - el.su) : el.ev - el.sv;
    const l = Math.hypot(du, dv);
    return l > 1e-12 ? [du / l, dv / l] : null;
  }

  private pole(T: string[]): void {
    const [a0, a1] = PLANE_AXES[this.plane]!;
    let u = this.pos[a0]!;
    let v = this.pos[a1]!;
    for (const w of T.slice(1)) {
      const m = /^(I?)([XYZ])(.+)$/i.exec(w);
      if (!m) continue;
      const a = AXES.indexOf(m[2]!.toUpperCase());
      const val = this.value(m[3]!);
      const abs = m[1] ? this.pos[a]! + val : val + this.shift[a]!;
      if (a === a0) u = abs;
      else if (a === a1) v = abs;
    }
    this.cc = [u, v];
  }

  private drWord(T: string[]): number {
    for (const w of T) {
      const u = w.toUpperCase();
      if (u === 'DR+') return 1;
      if (u === 'DR-') return -1;
    }
    return this.dr;
  }

  /** half: CR의 R이 현의 반보다 작아 반원으로 키움 — 그 알림은 그릴 호(arcFits)일 때만 emitArc 바로 앞에서 낸다(418차) */
  private arcTo(cu: number, cv: number, ccw: boolean, x: number, y: number, z: number, line: number, extraTurns = 0, half = false): void {
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const s = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
    const e = [x, y, z];
    const u0 = s[a0]! - cu;
    const v0 = s[a1]! - cv;
    const u1 = e[a0]! - cu;
    const v1 = e[a1]! - cv;
    const r0 = Math.hypot(u0, v0);
    if (r0 < 1e-9) {
      // 420차: 「직선으로 그림」은 그 직선이 한도 안일 때만(lineFits — emit과 같은 문턱) — 넘쳐 그리지 않으면 BAD_COORD 하나만
      if (this.lineFits(x, y, z)) this.w.add('원호 반지름이 0 — 직선으로 그림', line);
      this.emit(MOVE_FEED, x, y, z, line);
      return;
    }
    const spiral = Math.abs(r0 - Math.hypot(u1, v1)) > Math.max(this.tol, r0 * 1e-3);
    const TAU = Math.PI * 2;
    const same = Math.hypot(u1 - u0, v1 - v0) <= Math.max(1e-7, r0 * 1e-9);
    let sweep = Math.atan2(v1, u1) - Math.atan2(v0, u0);
    if (ccw) {
      if (same) sweep = TAU;
      else while (sweep <= 0) sweep += TAU;
    } else if (same) sweep = -TAU;
    else while (sweep >= 0) sweep -= TAU;
    sweep += (ccw ? 1 : -1) * TAU * extraTurns;
    const c = [0, 0, 0];
    c[a0] = cu;
    c[a1] = cv;
    c[a2] = s[a2]!;
    // 421차: 「나선형으로 이어 그림」도 「반원으로 그림」처럼 그릴 호(arcFits)에만 — 넘쳐 그리지 않을 호에는 BAD_COORD 하나만(차례는 전과 같이 나선 → 반원)
    if ((spiral || half) && this.arcFits(this.plane, c, sweep, x, y, z)) {
      if (spiral) this.w.add('원호 시작·끝 반지름이 다름(나선형으로 이어 그림)', line);
      if (half) this.w.add('호 반지름 R이 두 점 거리의 절반보다 작음 — 반원으로 그림', line);
    }
    this.emitArc(this.plane, c, sweep, x, y, z, line);
    // 끝 접선
    const t = Math.atan2(v1, u1) + (ccw ? Math.PI / 2 : -Math.PI / 2);
    this.lastDir = [Math.cos(t), Math.sin(t)];
  }

  private circle(T: string[], line: number): void {
    const c = this.coords(T, line);
    const { m99 } = this.modal(T, line);
    this.dr = this.drWord(T);
    if (!this.cc) {
      const x = c[0] ?? this.pos[0]!;
      const y = c[1] ?? this.pos[1]!;
      const z = c[2] ?? this.pos[2]!;
      // 420차: 그 직선이 한도 안일 때만 알림(넘쳐 그리지 않으면 BAD_COORD 하나만)
      if (this.lineFits(x, y, z)) this.w.add('C(원호)에 극(CC)이 없음 — 직선으로 그림', line);
      this.emit(MOVE_FEED, x, y, z, line);
    } else this.arcTo(this.cc[0], this.cc[1], this.dr > 0, c[0] ?? this.pos[0]!, c[1] ?? this.pos[1]!, c[2] ?? this.pos[2]!, line);
    this.afterMove(m99, line);
  }

  private circleR(T: string[], line: number): void {
    const c = this.coords(T, line);
    const { m99 } = this.modal(T, line);
    this.dr = this.drWord(T);
    const rTok = T.slice(1).find((w) => /^R[+-]?[\d.Q]/i.test(w) && !/^R[LR0]$/i.test(w));
    const x = c[0] ?? this.pos[0]!;
    const y = c[1] ?? this.pos[1]!;
    const z = c[2] ?? this.pos[2]!;
    if (!rTok) {
      if (this.lineFits(x, y, z)) this.w.add('CR에 반지름 R이 없음 — 직선으로 그림', line);
      this.emit(MOVE_FEED, x, y, z, line);
      return this.afterMove(m99, line);
    }
    const R = this.value(rTok.slice(1));
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const e = [x, y, z];
    const su = this.pos[a0]!;
    const sv = this.pos[a1]!;
    const du = e[a0]! - su;
    const dv = e[a1]! - sv;
    const d = Math.hypot(du, dv);
    if (d < 1e-9) {
      this.w.add('CR로는 완전한 원을 만들 수 없음', line);
      return this.afterMove(m99, line);
    }
    let r = Math.abs(R);
    // R이 현의 반보다 작으면(R+0 포함) 컨트롤러는 알람 — 반원으로 그리되 Fanuc 꼴(gcode.ts arcGeom)처럼 알린다(407차)
    // 알림은 arcTo가 그릴 호일 때만 낸다 — 넘쳐 그리지 않을 호에는 BAD_COORD 하나만(418차)
    let half = false;
    if (d / 2 > r) {
      half = d / 2 - r > this.tol;
      r = d / 2;
    }
    const h = Math.sqrt(Math.max(0, r * r - (d * d) / 4));
    const ccw = this.dr > 0;
    const side = (ccw ? 1 : -1) * (R < 0 ? -1 : 1);
    const cu = su + du / 2 - (side * h * dv) / d;
    const cv = sv + dv / 2 + (side * h * du) / d;
    this.arcTo(cu, cv, ccw, x, y, z, line, 0, half);
    this.afterMove(m99, line);
  }

  /**
   * CT: 앞 요소에 접하는 원호. polar = CTP(526차) — 끝점을 극 CC 기준 PR·PA(IPR·IPA)로 적은 같은 원호: TNC 410 사용 설명서(manualsdir 798526) 6.5절 88쪽
   * 「Distance from the arc end point to the pole CC」·「The pole CC is not the center of the contour arc!」. 전에는 「알 수 없는 블록」으로 건너뛰어 뒤 윤곽이 앞 끝점에서 이어졌다
   */
  private circleT(T: string[], line: number, polar = false): void {
    let c = this.coords(T, line);
    const { m99 } = this.modal(T, line);
    if (polar) {
      if (!this.cc) {
        this.w.add('CTP에 극(CC)이 없음', line);
        return this.afterMove(m99, line);
      }
      c = this.polarEnd(T, c, this.cc);
    }
    const x = c[0] ?? this.pos[0]!;
    const y = c[1] ?? this.pos[1]!;
    const z = c[2] ?? this.pos[2]!;
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const t = this.lastDir;
    const e = [x, y, z];
    const su = this.pos[a0]!;
    const sv = this.pos[a1]!;
    const wu = su - e[a0]!;
    const wv = sv - e[a1]!;
    if (!t) {
      if (this.lineFits(x, y, z)) this.w.add('CT 앞에 방향을 정할 요소가 없음 — 직선으로 그림', line);
      this.emit(MOVE_FEED, x, y, z, line);
      return this.afterMove(m99, line);
    }
    // 중심 = 시작 + n·k (n = 접선의 왼쪽 법선), |중심 - 끝| = |k|
    const nu = -t[1];
    const nv = t[0];
    const dot = nu * wu + nv * wv;
    if (Math.abs(dot) < 1e-12) {
      this.emit(MOVE_FEED, x, y, z, line);
      this.setDir(su, sv, e[a0]!, e[a1]!);
      return this.afterMove(m99, line);
    }
    const k = -(wu * wu + wv * wv) / (2 * dot);
    this.arcTo(su + nu * k, sv + nv * k, k > 0, x, y, z, line);
    this.afterMove(m99, line);
  }

  private polarParams(T: string[]): { pr?: number; ipr?: number; pa?: number; ipa?: number } {
    const o: { pr?: number; ipr?: number; pa?: number; ipa?: number } = {};
    for (const w of T.slice(1)) {
      const m = /^(I?)(PR|PA)(.+)$/i.exec(w);
      if (!m) continue;
      const v = this.value(m[3]!);
      const key = ((m[1] ? 'i' : '') + m[2]!.toLowerCase()) as 'pr' | 'ipr' | 'pa' | 'ipa';
      o[key] = v;
    }
    return o;
  }

  /** LP·CTP의 끝점: 극 cc에서 PR(IPR = 지금 극 반지름에 더함)·PA(IPA = 지금 극 각에 더함, 도), 공구 축은 적은 좌표 c 그대로 */
  private polarEnd(T: string[], c: (number | undefined)[], cc: [number, number]): number[] {
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const p = this.polarParams(T);
    const [cu, cv] = cc;
    const r0 = Math.hypot(this.pos[a0]! - cu, this.pos[a1]! - cv);
    const t0 = (Math.atan2(this.pos[a1]! - cv, this.pos[a0]! - cu) * 180) / Math.PI;
    const r = p.pr ?? r0 + (p.ipr ?? 0);
    const a = ((p.pa ?? t0 + (p.ipa ?? 0)) * Math.PI) / 180;
    const e = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
    e[a0] = cu + r * Math.cos(a);
    e[a1] = cv + r * Math.sin(a);
    if (c[a2] !== undefined) e[a2] = c[a2]!;
    return e;
  }

  private linearPolar(T: string[], line: number): void {
    const { rapid, m99 } = this.modal(T, line);
    if (!this.cc) {
      this.w.add('LP에 극(CC)이 없음', line);
      return this.afterMove(m99, line);
    }
    const [a0, a1] = PLANE_AXES[this.plane]!;
    const e = this.polarEnd(T, this.coords(T, line), this.cc);
    const su = this.pos[a0]!;
    const sv = this.pos[a1]!;
    this.axSet |= (1 << a0) | (1 << a1);
    this.emit(rapid ? MOVE_RAPID : MOVE_FEED, e[0]!, e[1]!, e[2]!, line);
    this.known = 7;
    this.setDir(su, sv, e[a0]!, e[a1]!);
    this.afterMove(m99, line);
  }

  private circlePolar(T: string[], line: number): void {
    const { m99 } = this.modal(T, line);
    this.dr = this.drWord(T);
    if (!this.cc) {
      this.w.add('CP에 극(CC)이 없음', line);
      return this.afterMove(m99, line);
    }
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const p = this.polarParams(T);
    const cu = this.cc[0];
    const cv = this.cc[1];
    const r = Math.hypot(this.pos[a0]! - cu, this.pos[a1]! - cv);
    const t0 = Math.atan2(this.pos[a1]! - cv, this.pos[a0]! - cu);
    const c = this.coords(T, line);
    const e = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
    if (c[a2] !== undefined) e[a2] = c[a2]!;
    if (p.ipa !== undefined) {
      // 증분 각: 여러 바퀴(나선) 가능. 637차: 「Always enter the same algebraic sign for the direction of rotation DR and the incremental total angle IPA. The tool may otherwise move in a wrong path」(TNC 410 사용 설명서 6.5절 89쪽)
      const sweep = (p.ipa * Math.PI) / 180;
      const t1 = t0 + sweep;
      e[a0] = cu + r * Math.cos(t1);
      e[a1] = cv + r * Math.sin(t1);
      const cc = [0, 0, 0];
      cc[a0] = cu;
      cc[a1] = cv;
      cc[a2] = this.pos[a2]!;
      if (sweep * this.dr < 0 && T.some((w) => /^DR[-+]$/i.test(w)) && this.arcFits(this.plane, cc, sweep, e[0]!, e[1]!, e[2]!)) this.w.add('CP의 IPA와 DR의 부호가 다름 — IPA 쪽으로 그림', line);
      this.emitArc(this.plane, cc, sweep, e[0]!, e[1]!, e[2]!, line);
      const tt = t1 + (sweep > 0 ? Math.PI / 2 : -Math.PI / 2);
      this.lastDir = [Math.cos(tt), Math.sin(tt)];
    } else {
      const a = p.pa !== undefined ? (p.pa * Math.PI) / 180 : t0;
      e[a0] = cu + r * Math.cos(a);
      e[a1] = cv + r * Math.sin(a);
      this.arcTo(cu, cv, this.dr > 0, e[0]!, e[1]!, e[2]!, line);
    }
    this.afterMove(m99, line);
  }

  // ───────────────────────── FK 자유 윤곽 ─────────────────────────

  /**
   * FK(FPOL·FL·FLT·FC·FCT): 한 블록 안의 자료로 끝점이 정해지는 경우만 그린다.
   * FL: 끝점 X·Y(I 증분), PR·PA(FPOL 기준 극좌표), 방향 AN(IAN = 앞 요소 방향에 더함, FLT = 앞 요소 접선) + LEN 또는 좌표 하나.
   * FC: 방향 DR±, 중심 CCX·CCY(ICC 증분, CCPR·CCPA 극좌표), 반지름 R, 끝점(좌표 둘 또는 하나), FCT = 앞 요소에 접함.
   */
  private fk(kind: string, T: string[], line: number): void {
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    if (kind === 'FPOL') {
      let u = this.fkPole?.[0] ?? this.pos[a0]!;
      let v = this.fkPole?.[1] ?? this.pos[a1]!;
      for (const w of T.slice(1)) {
        const m = /^(I?)([XYZ])(.+)$/i.exec(w);
        if (!m) continue;
        const a = AXES.indexOf(m[2]!.toUpperCase());
        const val = this.value(m[3]!);
        const abs = m[1] ? this.pos[a]! + val : val + this.shift[a]!;
        if (a === a0) u = abs;
        else if (a === a1) v = abs;
      }
      this.fkPole = [u, v];
      return;
    }
    const { rapid, m99 } = this.modal(T, line);
    const c = this.coords(T, line);
    const su = this.pos[a0]!;
    const sv = this.pos[a1]!;
    let eu = c[a0];
    let ev = c[a1];
    const ew = c[a2] ?? this.pos[a2]!;
    let an: number | undefined;
    let ian: number | undefined;
    let len: number | undefined;
    let rad: number | undefined;
    let ccu: number | undefined;
    let ccv: number | undefined;
    let pr: number | undefined;
    let pa: number | undefined;
    let ccpr: number | undefined;
    let ccpa: number | undefined;
    let rel = false;
    for (let i = 1; i < T.length; i++) {
      const w = T[i]!.toUpperCase();
      let m: RegExpExecArray | null;
      if ((m = /^(I?)AN([+-]?.+)$/.exec(w))) {
        const v = this.value(m[2]!);
        if (m[1]) ian = v;
        else an = v;
      } else if (w === 'LEN') len = this.value(T[++i] ?? '');
      else if ((m = /^LEN([+-]?.+)$/.exec(w))) len = this.value(m[1]!);
      else if ((m = /^(I?)CCP([RA])([+-]?.+)$/.exec(w))) {
        if (m[2] === 'R') ccpr = this.value(m[3]!);
        else ccpa = this.value(m[3]!);
      } else if ((m = /^(I?)CC([XYZ])([+-]?.+)$/.exec(w))) {
        const a = AXES.indexOf(m[2]!);
        const v = this.value(m[3]!);
        const abs = m[1] ? this.pos[a]! + v : v + this.shift[a]!;
        if (a === a0) ccu = abs;
        else if (a === a1) ccv = abs;
      } else if ((m = /^(I?)P([RA])([+-]?.+)$/.exec(w))) {
        if (m[2] === 'R') pr = this.value(m[3]!);
        else pa = this.value(m[3]!);
      } else if ((m = /^R([+-]?(?:[\d.]+|Q[LRS]?\d+))$/.exec(w))) rad = Math.abs(this.value(m[1]!));
      else if (/^(?:RX|RY|RZ|PDX|PDY|PDZ|RAN|RLEN|RCCX|RCCY|RPR|RPA|PAR|PDX\d|RX\d)/.test(w)) rel = true;
    }
    if (rel) this.w.add('FK 상대 자료(RX·PDX·PAR 등, 다른 블록 참조)는 지원하지 않음', line);
    const pole = this.fkPole ?? this.cc;
    if (pr !== undefined && pa !== undefined && pole && (eu === undefined || ev === undefined)) {
      const t = (pa * Math.PI) / 180;
      eu = pole[0] + pr * Math.cos(t);
      ev = pole[1] + pr * Math.sin(t);
    }
    const tangent = kind === 'FLT' || kind === 'FCT' ? this.lastDir : null;
    if ((kind === 'FLT' || kind === 'FCT') && !tangent) this.w.add(`${kind}: 앞에 접선을 정할 요소가 없음`, line);
    const put = (u: number, v: number): number[] => {
      const p = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
      p[a0] = u;
      p[a1] = v;
      p[a2] = ew;
      return p;
    };
    const fail = (why: string): void => {
      this.w.add(`${kind}: ${why} — 다음 블록 자료가 필요한 FK는 그리지 않음`, line);
      if (c[a2] !== undefined) {
        const p = put(su, sv);
        this.emit(MOVE_FEED, p[0]!, p[1]!, p[2]!, line);
      }
      this.afterMove(m99, line);
    };
    if (kind === 'FL' || kind === 'FLT') {
      // 방향
      let dir: [number, number] | null = null;
      if (an !== undefined) dir = [Math.cos((an * Math.PI) / 180), Math.sin((an * Math.PI) / 180)];
      else if (ian !== undefined && this.lastDir) {
        const t = Math.atan2(this.lastDir[1], this.lastDir[0]) + (ian * Math.PI) / 180;
        dir = [Math.cos(t), Math.sin(t)];
      } else if (tangent) dir = [tangent[0], tangent[1]];
      if (eu === undefined || ev === undefined) {
        if (dir && len !== undefined) {
          eu = su + dir[0] * len;
          ev = sv + dir[1] * len;
        } else if (dir && eu !== undefined && Math.abs(dir[0]) > 1e-12) {
          ev = sv + ((eu - su) / dir[0]) * dir[1];
        } else if (dir && ev !== undefined && Math.abs(dir[1]) > 1e-12) {
          eu = su + ((ev - sv) / dir[1]) * dir[0];
        } else if (eu === undefined && ev === undefined && len === undefined && dir === null && c[a2] !== undefined) {
          eu = su;
          ev = sv;
        }
      }
      if (eu === undefined || ev === undefined) return fail('끝점을 정할 자료가 모자람');
      const p = put(eu, ev);
      this.emit(rapid ? MOVE_RAPID : MOVE_FEED, p[0]!, p[1]!, p[2]!, line);
      this.known = 7;
      this.setDir(su, sv, eu, ev);
      return this.afterMove(m99, line);
    }
    // FC·FCT
    const ccw = this.drWord(T) > 0;
    this.dr = ccw ? 1 : -1;
    if (ccpr !== undefined && ccpa !== undefined && pole && (ccu === undefined || ccv === undefined)) {
      const t = (ccpa * Math.PI) / 180;
      ccu = pole[0] + ccpr * Math.cos(t);
      ccv = pole[1] + ccpr * Math.sin(t);
    }
    if ((ccu === undefined || ccv === undefined) && tangent && rad !== undefined) {
      // 접선 왼쪽(DR+) 또는 오른쪽(DR-)으로 R만큼
      const k = ccw ? 1 : -1;
      ccu = su - tangent[1] * rad * k;
      ccv = sv + tangent[0] * rad * k;
    }
    if (ccu !== undefined && ccv !== undefined) {
      const R = Math.hypot(su - ccu, sv - ccv);
      if (eu === undefined || ev === undefined) {
        // 좌표 하나: 원과 직선의 교점 중 진행 방향으로 먼저 닿는 것
        const known = eu !== undefined ? 0 : ev !== undefined ? 1 : -1;
        if (known < 0) return fail('원호 끝점이 없음');
        const kv = known === 0 ? eu! : ev!;
        const off = kv - (known === 0 ? ccu : ccv);
        if (Math.abs(off) > R + 1e-9) return fail('끝 좌표가 원 밖');
        const h = Math.sqrt(Math.max(0, R * R - off * off));
        const t0 = Math.atan2(sv - ccv, su - ccu);
        let best: [number, number] | null = null;
        let bestSweep = Infinity;
        for (const sg of [1, -1]) {
          const pu = known === 0 ? kv : ccu + sg * h;
          const pv = known === 0 ? ccv + sg * h : kv;
          let d = Math.atan2(pv - ccv, pu - ccu) - t0;
          d = ccw ? ((d % TAU) + TAU) % TAU : ((-d % TAU) + TAU) % TAU;
          if (d < 1e-9) d = TAU;
          if (d < bestSweep) {
            bestSweep = d;
            best = [pu, pv];
          }
        }
        eu = best![0];
        ev = best![1];
      } else if (Math.abs(Math.hypot(eu - ccu, ev - ccv) - R) > Math.max(this.tol, R * 1e-3)) this.w.add(`${kind}: 끝점이 원 위에 있지 않음(나선형으로 이어 그림)`, line);
      const p = put(eu, ev);
      this.arcTo(ccu, ccv, ccw, p[0]!, p[1]!, p[2]!, line);
      this.known = 7;
      return this.afterMove(m99, line);
    }
    if (eu === undefined || ev === undefined) return fail('원호 중심·끝점을 정할 자료가 모자람');
    if (tangent) {
      // FCT + 끝점: 앞 요소에 접하고 끝점을 지나는 원(CT와 같음)
      this.lastDir = tangent;
      return this.circleT(['CT', ...T.slice(1)], line);
    }
    if (rad !== undefined) {
      this.w.add(`${kind}: 반지름·끝점만으로는 해가 둘 — 짧은 호로 그림`, line);
      const du = eu - su;
      const dv = ev - sv;
      const d = Math.hypot(du, dv);
      if (d < 1e-9) return fail('시작점과 끝점이 같음');
      const r = Math.max(rad, d / 2);
      const h = Math.sqrt(Math.max(0, r * r - (d * d) / 4));
      const side = ccw ? 1 : -1;
      const p = put(eu, ev);
      this.arcTo(su + du / 2 - (side * h * dv) / d, sv + dv / 2 + (side * h * du) / d, ccw, p[0]!, p[1]!, p[2]!, line);
      this.known = 7;
      return this.afterMove(m99, line);
    }
    return fail('원호 중심·반지름이 없음');
  }

  // ───────────────────────── 밀링 사이클 ─────────────────────────

  /** 평면 좌표(u, v)와 공구 축 높이 w로 이동 */
  private go3(kind: number, u: number, v: number, w: number, line: number): void {
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const p = [0, 0, 0];
    p[a0] = u;
    p[a1] = v;
    p[a2] = w;
    this.emit(kind, p[0]!, p[1]!, p[2]!, line, FLAG_CYCLE);
  }

  /** 평면 원호(중심 cu, cv · 중심각 sweep)로 (u, v, w)까지. 높이가 바뀌면 나선 */
  private arc3(cu: number, cv: number, sweep: number, u: number, v: number, w: number, line: number): void {
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const c = [0, 0, 0];
    c[a0] = cu;
    c[a1] = cv;
    c[a2] = this.pos[a2]!;
    const e = [0, 0, 0];
    e[a0] = u;
    e[a1] = v;
    e[a2] = w;
    this.emitArc(this.plane, c, sweep, e[0]!, e[1]!, e[2]!, line, FLAG_CYCLE);
  }

  /**
   * 밀링 사이클(CYCL CALL 자리에서): 208 보어 밀링, 251 사각 포켓, 252 원 포켓, 253 홈, 254 원호 홈(366차), 256 사각 보스, 257 원 보스, 232 정면 밀링, 262 나사 밀링(368차), 263 나사 밀링/카운터싱킹(370차),
   * 264 나사 드릴/밀링(371차), 265 나선 나사 드릴/밀링(372차), 267 바깥 나사 밀링(373차). 깊이는 Q203(윗면)에서 Q202씩 Q201까지, 옆 간격은 251·252·256·257이 공구 반지름 × Q370(438차), 232가 공구 반지름 × Q370을 상한으로 너비에서 고르게(439차), 253·254가 공구 지름 × Q370. 공구 반지름은 공구 표 → TOOL DEF R(+DR).
   */
  private millCycle(n: number, line: number): void {
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const Q = (k: string, d = 0): number => this.q.get(k) ?? d;
    // 436차: 측면 다듬질 여유 Q368은 설명서 입력 범위 0~99999.9999(iTNC 530 340 49x-06 사이클 설명서 5.2절 143쪽) — 음수를 부호 그대로 쓰면
    // 포켓·홈(251·252·253·254)은 벽 밖까지, 보스(256·257)는 완성 크기보다 안쪽까지 깎은 그림이었다. 같은 파일 사이클 275처럼 0으로 읽고 알림
    const sideAllow = (): number => {
      const v = Q('Q368');
      if (v < 0) this.w.add(`CYCL DEF ${n}: 측면 여유 Q368이 음수(${Math.round(v * 1000) / 1000})여서 0으로 읽음`, line);
      return Math.max(0, v);
    };
    // 440차: 크기 Q218·Q219·지름 Q223도 설명서 입력 범위 0~99999.9999(같은 판 143쪽 251·148쪽 252) — 음수면 알림이 「…이 없음」이었다
    // (값은 있는데 「없음」은 틀린 글). 음수인 것마다 위 Q368 꼴로 알리고 참을 돌려준다 — 그리는 동작은 그대로(부르는 쪽이 0처럼 그리지 않음)
    const negSize = (...ks: ('Q218' | 'Q219' | 'Q223')[]): boolean => {
      let neg = false;
      for (const k of ks) {
        const v = Q(k);
        if (!(v < 0)) continue;
        const s = Math.round(v * 1000) / 1000;
        if (k === 'Q218') this.w.add(`CYCL DEF ${n}: 크기 Q218이 음수(${s})여서 그리지 않음`, line);
        else if (k === 'Q219') this.w.add(`CYCL DEF ${n}: 크기 Q219가 음수(${s})여서 그리지 않음`, line);
        else this.w.add(`CYCL DEF ${n}: 지름 Q223이 음수(${s})여서 그리지 않음`, line);
        neg = true;
      }
      return neg;
    };
    let r = this.toolRadius();
    if (r === undefined) {
      this.w.add(`CYCL DEF ${n}: 공구 반지름을 몰라(TOOL DEF R 없음) 반지름 0으로 그림`, line);
      r = 0;
    }
    const setup = Math.abs(Q('Q200', 2));
    const second = Math.abs(Q('Q204', 0));
    const surface = (n === 232 ? Q('Q227', 0) : Q('Q203', 0)) + this.shift[a2]!;
    // 370차: 263의 가공 방향은 나사 깊이 Q201 → 카운터싱킹 깊이 Q356 → 앞면 깊이 Q358 차례로 처음 0이 아닌 값의 부호(670388-25 4.7절 121쪽)
    // 371차: 264도 나사 깊이 Q201 → 전체 구멍 깊이 Q356 → 앞면 깊이 Q358 차례(같은 설명서 4.8절 125쪽)
    // 372차: 265는 나사 깊이 Q201 → 앞면 깊이 Q358 차례(같은 설명서 4.9절 129쪽 — 265에는 Q356이 없어 앞 사이클의 값은 읽지 않음)
    // 373차: 267도 나사 깊이 Q201 → 앞면 깊이 Q358 차례(같은 설명서 4.10절 133쪽)
    const depth =
      n === 232
        ? Q('Q386', 0) - Q('Q227', 0)
        : n === 263 || n === 264
          ? ([Q('Q201'), Q('Q356'), Q('Q358')].find((v) => v !== 0) ?? 0)
          : n === 265 || n === 267
            ? ([Q('Q201'), Q('Q358')].find((v) => v !== 0) ?? 0)
            : Q('Q201', 0);
    const plungeStep = Math.abs(Q('Q202', 0));
    const up = depth < 0 ? 1 : -1;
    const zEnd = surface + depth;
    const clear = surface + up * Math.max(setup, second);
    const safe = surface + up * setup;
    // 437차: 겹침 계수 Q370은 설명서 입력 범위 0.1~1.414(iTNC 530 340 49x-06 사이클 설명서 251 145쪽·252 149쪽·256 163쪽·257 167쪽) —
    // 1.414를 넘는 값을 그대로 쓰면 고리 간격이 공구 지름보다 커져 고리 사이에 깎지 않은 줄이 남은 그림이었다. 0 이하처럼 1로 읽고 알림.
    // 253·254(같은 판 설명서에 Q370 없음 — 253 154쪽)와 0.1 밑(이동 한도 시험이 쓰는 길)은 그대로.
    // 441차: 232의 Q370 입력 범위는 0.1~1.9999(같은 판 266쪽 232 Q370 「Input range 0.1 to 1.9999」) — 넘는 값을 그대로 쓰면 줄 간격 상한
    // (Q370 × 공구 반지름)이 공구 지름보다 커져 줄 사이에 깎지 않은 띠가 남은 그림이었다. 위 네 사이클처럼 1로 읽고 알림
    const pocket4 = n === 251 || n === 252 || n === 256 || n === 257;
    let overlap = Q('Q370', 1) > 0 ? Q('Q370', 1) : 1;
    if (overlap > 1.414 && pocket4) {
      this.w.add(`CYCL DEF ${n}: 겹침 계수 Q370이 1.414를 넘어(${Math.round(overlap * 1000) / 1000}) 1로 읽음`, line);
      overlap = 1;
    } else if (overlap > 1.9999 && n === 232) {
      this.w.add(`CYCL DEF ${n}: 겹침 계수 Q370이 1.9999를 넘어(${Math.round(overlap * 1000) / 1000}) 1로 읽음`, line);
      overlap = 1;
    }
    // 438차: 넘김 간격은 설명서대로 Q370 × 공구 반지름(위 같은 쪽들 「Q370 x tool radius = stepover factor k」, iTNC 530 340 422 사용자 설명서
    // 332쪽 251도 같은 글) — 앞 차수부터 공구 지름 × Q370이어서 범위 안 값(1~1.414)에서도 고리 사이에 깎지 않은 줄이 남은 그림이었다.
    // 439차: 232도 넘김 간격 상한 = Q370 × 공구 반지름(같은 판 266쪽 232 Q370 「Maximum stepover factor k」 — 실제 간격은 Q219에서 고르게, 아래 case 232).
    // 253·254(같은 판 설명서에 Q370 없음 — 253 154쪽·254 155쪽·158쪽)는 공구 지름 × Q370 그대로
    const step0 = r > 0 ? (pocket4 || n === 232 ? r : 2 * r) * overlap : Infinity;
    const saveFeed = this.feed;
    const fMill = Q('Q207', this.feed || this.autoFeed);
    const fPlunge = Q('Q206', fMill);
    // 48차: 한 축 대칭(사이클 8) 아래에서도 고정 사이클의 가공 방향(하향·상향)은 그대로(TNC 310 사용 설명서 8.6절 140쪽 "except in fixed cycles",
    // TNC 640 가공 사이클 설명서 34059x-17 사이클 208 절 104쪽 "대칭은 사이클의 밀링 꼴에 영향 없음") — 프로그램 좌표에서 방향을 바꿔 두면 대칭한 화면에서 원래 방향이 된다
    const climb = (FINISH_CYCLES.has(n) || Q('Q351', 1) >= 0) !== this.cycleMirrored();
    const cu0 = this.pos[a0]!;
    const cv0 = this.pos[a1]!;
    if (depth === 0) {
      this.w.add(`CYCL DEF ${n}: 깊이가 0`, line);
      return;
    }
    // 568차: 포켓·홈(251~254)의 가공 범위 Q215(0 거친 깎기 + 다듬질·1 거친 깎기만·2 다듬질만)와 바닥 여유 Q369 — 다듬질은 여유를 적은 벽(Q368)·바닥(Q369)만
    // (iTNC 530 사용 설명서 340 422, 251 330·331쪽). 거친 깎기는 바닥 여유만큼 위에서 멈춘다. 전에는 늘 끝 깊이까지 거칠게 깎고, 다듬질만(2)인데도 거친 깎기를 다 그렸다
    const inner = n >= 251 && n <= 254;
    const op = inner ? Math.round(Q('Q215')) : 0;
    const floorQ = inner ? Q('Q369') : 0;
    if (floorQ < 0) this.w.add(`CYCL DEF ${n}: 바닥 여유 Q369가 음수(${Math.round(floorQ * 1000) / 1000})여서 0으로 읽음`, line);
    const finFloor = floorQ > 0 && op !== 1;
    if (op === 2 && !finFloor && !(Q('Q368') > 0)) {
      this.w.add(`CYCL DEF ${n}: 다듬질 여유(Q368·Q369)가 없어 그리지 않음`, line);
      return;
    }
    const zRough = zEnd + up * Math.max(0, floorQ);
    const rough = op !== 2 && up * (surface - zRough) > 1e-9;
    // 깊이 단계(윗면부터)
    const levels: number[] = [];
    if (plungeStep > 0) {
      for (let k = 1; k <= MILL_LEVEL_MAX; k++) {
        const d = surface - up * k * plungeStep;
        if (up * (d - zRough) <= 1e-9) break;
        levels.push(d);
      }
    }
    // 안전장치: 층이 더 남았으면 그 뒤 층은 건너뛰고 바닥 층으로 간다(그대로 그리고, 그린 뒤 이동 한도에 닿지 않았으면 알린다). 층은 k마다 단조라 다음 층 하나만 본다
    const levelCap = plungeStep > 0 && up * (surface - up * (MILL_LEVEL_MAX + 1) * plungeStep - zRough) > 1e-9;
    levels.push(zRough);
    // 이동 한도: 층 × 고리는 한 블록 안에서 돌아 run의 블록 사이 검사가 닿지 않는다(겹침 Q370·공구 반지름이 아주 작으면 고리가 아주 많다).
    // 고리·줄 목록도 남은 이동 수까지만 모은다(고리 하나는 이동 하나 이상이라 그만큼이면 한도에 닿는다)
    const more = this.blockLoop();
    const room = Math.max(0, this.maxMoves - this.mb.count);
    const F = MOVE_FEED;
    const Rp = MOVE_RAPID;
    let w = this.pos[a2]!;
    const go = (kind: number, u: number, v: number, ww = w): void => {
      this.go3(kind, u, v, ww, line);
      w = ww;
    };
    // 지역 좌표(중심 c, 각 ang) → 평면
    let cu = cu0;
    let cv = cv0;
    let ca = 1;
    let sa = 0;
    const P = (lu: number, lv: number): [number, number] => [cu + lu * ca - lv * sa, cv + lu * sa + lv * ca];
    const goL = (kind: number, lu: number, lv: number): void => {
      const p = P(lu, lv);
      go(kind, p[0], p[1]);
    };
    const arcL = (lcu: number, lcv: number, sweep: number, lu: number, lv: number): void => {
      const c = P(lcu, lcv);
      const p = P(lu, lv);
      this.arc3(c[0], c[1], sweep, p[0], p[1], w, line);
    };
    /** 둥근 모서리 사각 고리(반너비 hx, hy, 모서리 rc), 오른쪽 가운데에서 시작해 ccw면 반시계 */
    const rectLoop = (hx: number, hy: number, rc: number, ccw: boolean): void => {
      rc = Math.max(0, Math.min(rc, hx, hy));
      const s = ccw ? 1 : -1;
      const q = (s * Math.PI) / 2;
      goL(F, hx, 0);
      if (hx < 1e-9 || hy < 1e-9) {
        // 폭 0인 고리: 긴 쪽으로 왕복
        goL(F, -hx, -s * hy);
        goL(F, hx, s * hy);
        goL(F, hx, 0);
        return;
      }
      goL(F, hx, s * (hy - rc));
      if (rc > 0) arcL(hx - rc, s * (hy - rc), q, hx - rc, s * hy);
      goL(F, -hx + rc, s * hy);
      if (rc > 0) arcL(-hx + rc, s * (hy - rc), q, -hx, s * (hy - rc));
      goL(F, -hx, -s * (hy - rc));
      if (rc > 0) arcL(-hx + rc, -s * (hy - rc), q, -hx + rc, -s * hy);
      goL(F, hx - rc, -s * hy);
      if (rc > 0) arcL(hx - rc, -s * (hy - rc), q, hx, -s * (hy - rc));
      goL(F, hx, 0);
    };
    const circleLoop = (rr: number, ccw: boolean): void => {
      goL(F, rr, 0);
      if (rr > 1e-9) arcL(0, 0, ccw ? TAU : -TAU, rr, 0);
    };
    /**
     * 568차: 포켓·홈의 다듬질 — 벽을 Q338씩(0이면 한 번에 — 331쪽) 끝 깊이까지, 그다음 바닥을 거친 깎기와 같은 고리로 한 번. 이송 Q385(없으면 Q207).
     * home = 거친 깎기가 끝난 자리(지역 좌표)로, 높이를 바꿀 때 돌아가 절입하는 곳. 벽을 바닥보다 먼저 하는 것과 절입 자리는 정해 그린 것(설명서 쪽에 셈이 없음)
     */
    const finish = (home: readonly [number, number], wall: (() => void) | null, floor: () => void): void => {
      const to = (z: number): void => {
        if (Math.abs(z - w) <= 1e-9) return;
        if (up * (z - w) > 0) {
          goL(F, home[0], home[1]);
          go(Rp, ...P(home[0], home[1]), z);
          return;
        }
        goL(F, home[0], home[1]);
        this.feed = fPlunge;
        go(F, ...P(home[0], home[1]), z);
      };
      const fFin = Q('Q385') > 0 ? Q('Q385') : fMill;
      if (!rough) {
        go(Rp, ...P(home[0], home[1]), clear);
        go(Rp, ...P(home[0], home[1]), safe);
      }
      if (wall)
        for (const z of this.slPasses(`CYCL DEF ${n}`, line, surface, up, zEnd, Math.abs(Q('Q338')), 12)) {
          if (!more()) return;
          to(z);
          this.feed = fFin;
          wall();
        }
      if (finFloor && more()) {
        to(zEnd);
        this.feed = fFin;
        floor();
      }
      this.feed = fMill;
    };
    this.feed = fMill;
    const drawnBefore = this.mb.count;
    switch (n) {
      case 251:
      case 256: {
        const Lx = Q('Q218');
        const Wy = Q('Q219');
        const rc = Q('Q220');
        const al = sideAllow();
        const ang = (Q(n === 251 ? 'Q224' : 'Q224') * Math.PI) / 180;
        ca = Math.cos(ang);
        sa = Math.sin(ang);
        const posK = Math.round(Q('Q367'));
        const off: [number, number] = posK === 1 ? [Lx / 2, Wy / 2] : posK === 2 ? [-Lx / 2, Wy / 2] : posK === 3 ? [-Lx / 2, -Wy / 2] : posK === 4 ? [Lx / 2, -Wy / 2] : [0, 0];
        cu = cu0 + off[0] * ca - off[1] * sa;
        cv = cv0 + off[0] * sa + off[1] * ca;
        if (!(Lx > 0 && Wy > 0)) {
          if (!negSize('Q218', 'Q219')) this.w.add(`CYCL DEF ${n}: 크기(Q218·Q219)가 없음`, line);
          break;
        }
        if (n === 251) {
          const hx = Lx / 2 - r - al;
          const hy = Wy / 2 - r - al;
          if (hx < -1e-9 || hy < -1e-9) {
            this.w.add('CYCL DEF 251: 공구가 포켓보다 큼', line);
            break;
          }
          const m = Math.min(hx, hy);
          const loops: number[] = [];
          for (let e = 0; e < m - 1e-9 && loops.length < room; e += step0) loops.push(e);
          loops.push(m);
          const rings = (): void => {
            for (let k = 0; k < loops.length && more(); k++) {
              const e = loops[k]!;
              const last = k === loops.length - 1;
              rectLoop(hx - m + e, hy - m + e, last ? rc - r - al : 0, climb);
            }
          };
          if (rough) {
            go(Rp, ...P(0, 0), clear);
            go(Rp, ...P(0, 0), safe);
            for (let l = 0; l < levels.length && more(); l++) {
              const d = levels[l]!;
              goL(F, 0, 0);
              this.feed = fPlunge;
              go(F, ...P(0, 0), d);
              this.feed = fMill;
              rings();
            }
          }
          if (op !== 1) finish([0, 0], al > 0 ? () => rectLoop(Lx / 2 - r, Wy / 2 - r, rc - r, climb) : null, rings);
          goL(F, 0, 0);
        } else {
          // 보스: 바깥에서 안쪽으로(블랭크 Q424·Q425 → 완성 크기 + 여유). 568차: 첫 바퀴는 블랭크를 넘김 간격만큼 문 자리부터 —
          // 전에는 블랭크에 닿기만 하는(공구 중심 = 블랭크 + 반지름) 아무것도 깎지 않는 바퀴를 층마다 하나 더 돌았다
          const hx = Lx / 2 + r + al;
          const hy = Wy / 2 + r + al;
          const bx = Math.max(Q('Q424', Lx), Lx) / 2 + r;
          const by = Math.max(Q('Q425', Wy), Wy) / 2 + r;
          const span = Math.max(bx - hx, by - hy, 0);
          const loops: number[] = [];
          for (let e = span - step0; e > 1e-9 && loops.length < room; e -= step0) loops.push(e);
          loops.push(0);
          go(Rp, ...P(bx + r + setup, 0), clear);
          go(Rp, ...P(bx + r + setup, 0), safe);
          for (let l = 0; l < levels.length && more(); l++) {
            const d = levels[l]!;
            this.feed = fPlunge;
            go(F, ...P(bx + r + setup, 0), d);
            this.feed = fMill;
            for (let k = 0; k < loops.length && more(); k++) {
              const e = loops[k]!;
              rectLoop(hx + e, hy + e, k === loops.length - 1 ? rc + r + al : 0, !climb);
            }
            goL(F, bx + r + setup, 0);
          }
        }
        break;
      }
      case 252:
      case 257:
      case 208: {
        if (n === 208) {
          // 보어 밀링: 나선으로 내려가 바닥에서 한 바퀴
          const D = Q('Q335');
          const pitch = Math.abs(Q('Q334', 0.25));
          const rp = D / 2 - r;
          if (!(rp > 1e-9)) {
            this.w.add('CYCL DEF 208: 공구가 구멍보다 큼(또는 지름 Q335 없음)', line);
            break;
          }
          go(Rp, cu, cv, clear);
          go(Rp, cu, cv, safe);
          this.feed = fMill;
          goL(F, rp, 0);
          const travel = Math.abs(safe - zEnd);
          const turns = pitch > 0 ? travel / pitch : 1;
          const s = climb ? 1 : -1;
          const sweep = s * TAU * Math.max(turns, 1e-3);
          const ea = sweep;
          this.arc3(cu, cv, sweep, cu + rp * Math.cos(ea), cv + rp * Math.sin(ea), zEnd, line);
          w = zEnd;
          const p = [this.pos[a0]!, this.pos[a1]!];
          this.arc3(cu, cv, s * TAU, p[0]!, p[1]!, zEnd, line);
          go(F, cu, cv);
          break;
        }
        const D = Q('Q223');
        const al = sideAllow();
        if (!(D > 0)) {
          if (!negSize('Q223')) this.w.add(`CYCL DEF ${n}: 지름(Q223)이 없음`, line);
          break;
        }
        if (n === 252) {
          const rr = D / 2 - r - al;
          if (rr < -1e-9) {
            this.w.add('CYCL DEF 252: 공구가 포켓보다 큼', line);
            break;
          }
          const radii: number[] = [];
          for (let e = step0; e < rr - 1e-9 && radii.length < room; e += step0) radii.push(e);
          radii.push(Math.max(0, rr));
          const rings = (): void => {
            for (let k = 0; k < radii.length && more(); k++) circleLoop(radii[k]!, climb);
          };
          if (rough) {
            go(Rp, cu, cv, clear);
            go(Rp, cu, cv, safe);
            for (let l = 0; l < levels.length && more(); l++) {
              const d = levels[l]!;
              goL(F, 0, 0);
              this.feed = fPlunge;
              go(F, cu, cv, d);
              this.feed = fMill;
              rings();
            }
          }
          if (op !== 1) finish([0, 0], al > 0 ? () => circleLoop(D / 2 - r, climb) : null, rings);
          goL(F, 0, 0);
        } else {
          const rf = D / 2 + r + al;
          const rb = Math.max(Q('Q222', D), D) / 2 + r;
          const radii: number[] = [];
          // 568차: 첫 바퀴는 블랭크를 넘김 간격만큼 문 자리부터(256과 같음)
          for (let e = rb - step0; e > rf + 1e-9 && radii.length < room; e -= step0) radii.push(e);
          radii.push(rf);
          const start = rb + r + setup;
          go(Rp, cu + start, cv, clear);
          go(Rp, cu + start, cv, safe);
          for (let l = 0; l < levels.length && more(); l++) {
            const d = levels[l]!;
            this.feed = fPlunge;
            go(F, cu + start, cv, d);
            this.feed = fMill;
            for (let k = 0; k < radii.length && more(); k++) circleLoop(radii[k]!, !climb);
            goL(F, start, 0);
          }
        }
        break;
      }
      case 253: {
        const Ls = Q('Q218');
        const Ws = Q('Q219');
        const al = sideAllow();
        const ang = (Q('Q374') * Math.PI) / 180;
        ca = Math.cos(ang);
        sa = Math.sin(ang);
        const half = Ls / 2 - Ws / 2;
        const posK = Math.round(Q('Q367'));
        const shiftL = posK === 1 ? Ls / 2 : posK === 2 ? half : posK === 3 ? -Ls / 2 : posK === 4 ? -half : 0;
        cu = cu0 + shiftL * ca;
        cv = cv0 + shiftL * sa;
        const rr = Ws / 2 - r - al;
        if (!(Ls > 0 && Ws > 0) || rr < -1e-9 || half < -1e-9) {
          if (!negSize('Q218', 'Q219')) this.w.add('CYCL DEF 253: 홈 크기(Q218·Q219)가 없거나 공구가 홈보다 큼', line);
          break;
        }
        const widths: number[] = [];
        for (let e = step0 / 2; e < rr - 1e-9 && widths.length < room; e += step0) widths.push(e);
        if (rr > 1e-9) widths.push(rr);
        const s = climb ? 1 : -1;
        const ring = (e: number): void => {
          // 경기장 꼴: 오른쪽 반원 → 위 직선 → 왼쪽 반원 → 아래 직선
          goL(F, half, -s * e);
          arcL(half, 0, s * Math.PI, half, s * e);
          goL(F, -half, s * e);
          arcL(-half, 0, s * Math.PI, -half, -s * e);
          goL(F, half, -s * e);
        };
        const rings = (): void => {
          goL(F, half, 0);
          for (let k = 0; k < widths.length && more(); k++) ring(widths[k]!);
          goL(F, half, 0);
        };
        if (rough) {
          go(Rp, ...P(-half, 0), clear);
          go(Rp, ...P(-half, 0), safe);
          for (let l = 0; l < levels.length && more(); l++) {
            const d = levels[l]!;
            goL(F, -half, 0);
            this.feed = fPlunge;
            go(F, ...P(-half, 0), d);
            this.feed = fMill;
            rings();
          }
        }
        // 568차: 옆 여유를 남기고 끝나 홈이 Q368만큼 좁게 남았다 — 벽 다듬질(Q215 ≠ 1)과 바닥 다듬질
        if (op !== 1) {
          const wall = (): void => {
            ring(Ws / 2 - r);
            goL(F, half, 0);
          };
          finish([half, 0], al > 0 && Ws / 2 - r > 1e-9 ? wall : null, () => {
            goL(F, -half, 0);
            rings();
          });
        }
        break;
      }
      case 254: {
        // 366차: 원호 홈 — iTNC 530 사이클 프로그래밍 설명서(SW 60642x-04 SP8, 670388-25) 5.5절 155~160쪽. 피치 원(지름 Q375) 위 시작 각 Q376에서
        // 각 길이 Q248(반시계)의 홈(너비 Q219)을 Q377번, Q378씩 피치 원 가운데 둘레로 돌려 가며. Q367 = 0이면 피치 원 가운데 Q216·Q217(절대),
        // 1·2·3이면 공구 자리가 왼쪽(시작) 끝 원·가운데 선 가운데·오른쪽(끝) 끝 원 가운데(158쪽 「시작 각은 그 자리 기준」 — 정해 그린 것: 그 자리의 피치 원 각 = Q376).
        // 거친 깎기는 253과 같은 꼴(시작 끝에서 곧게 절입 → 가운데 선 → 안에서 밖으로 반너비 고리, 옆 간격 = 공구 지름 × Q370 — 156쪽),
        // 여유 Q368이 있고 Q215 ≠ 1이면 마지막 층 뒤 벽 다듬질 한 바퀴(251·252 꼴). 끝은 Q367 = 0이면 피치 원 가운데 위(156쪽 — 아래 사이클 끝)
        const Ws = Q('Q219');
        const R = Q('Q375') / 2;
        const al = sideAllow();
        const len = Q('Q248');
        const posK = Math.round(Q('Q367'));
        if (!(Ws > 0 && R > 0) || Ws / 2 - r < -1e-9 || R < Ws / 2 - 1e-9) {
          this.w.add('CYCL DEF 254: 홈 크기(Q219·Q375)가 맞지 않음 — 그리지 않음', line);
          break;
        }
        let start = Q('Q376');
        if (posK === 0) {
          cu = Q('Q216') + this.shift[a0]!;
          cv = Q('Q217') + this.shift[a1]!;
        } else {
          const t = (start * Math.PI) / 180;
          cu = cu0 - R * Math.cos(t);
          cv = cv0 - R * Math.sin(t);
          if (posK === 2) start -= len / 2;
          else if (posK === 3) start -= len;
        }
        const rr = Ws / 2 - r - al;
        const widths: number[] = [];
        for (let e = step0 / 2; e < rr - 1e-9 && widths.length < room; e += step0) widths.push(e);
        if (rr > 1e-9) widths.push(rr);
        const s = climb ? 1 : -1;
        const sw = (len * Math.PI) / 180;
        const count = Math.max(1, Math.round(Q('Q377', 1)));
        const stepA = Q('Q378');
        /** 피치 원 가운데 둘레 각 ang·반지름 rad의 점(지역 좌표) */
        const on = (ang: number, rad: number): [number, number] => [rad * Math.cos(ang), rad * Math.sin(ang)];
        for (let k = 0; k < count && more(); k++) {
          const ta = ((start + k * stepA) * Math.PI) / 180;
          const tb = ta + sw;
          const A = on(ta, R);
          const B = on(tb, R);
          /** 끝 원 가운데 B에서 반너비 e 고리(하향이면 반시계): 끝 반원 → 안(상향은 바깥) 호로 시작 끝 → 시작 반원 → 바깥(상향은 안) 호로 끝 끝 */
          const loop = (e: number): void => {
            if (e <= 1e-9) return;
            goL(F, ...on(tb, R + s * e));
            arcL(B[0], B[1], s * Math.PI, ...on(tb, R - s * e));
            if (sw > 1e-12) arcL(0, 0, -sw, ...on(ta, R - s * e));
            arcL(A[0], A[1], s * Math.PI, ...on(ta, R + s * e));
            if (sw > 1e-12) arcL(0, 0, sw, ...on(tb, R + s * e));
          };
          go(Rp, this.pos[a0]!, this.pos[a1]!, clear);
          if (rough) {
            go(Rp, ...P(A[0], A[1]), clear);
            go(Rp, ...P(A[0], A[1]), safe);
          }
          for (let l = 0; rough && l < levels.length && more(); l++) {
            // 다음 층은 가운데 선으로 시작 끝에 돌아와 절입(253의 직선 되돌아옴과 같은 꼴)
            if (l > 0 && sw > 1e-12) arcL(0, 0, -sw, A[0], A[1]);
            this.feed = fPlunge;
            go(F, ...P(A[0], A[1]), levels[l]!);
            this.feed = fMill;
            if (sw > 1e-12) arcL(0, 0, sw, B[0], B[1]);
            for (let j = 0; j < widths.length && more(); j++) loop(widths[j]!);
            goL(F, B[0], B[1]);
          }
          if (op !== 1) {
            const wall = (): void => {
              loop(Ws / 2 - r);
              goL(F, B[0], B[1]);
            };
            // 568차: 바닥은 가운데 선으로 시작 끝에 갔다 돌아오며 거친 깎기와 같은 고리
            finish([B[0], B[1]], al > 0 ? wall : null, () => {
              if (sw > 1e-12) {
                arcL(0, 0, -sw, A[0], A[1]);
                arcL(0, 0, sw, B[0], B[1]);
              }
              for (let j = 0; j < widths.length && more(); j++) loop(widths[j]!);
              goL(F, B[0], B[1]);
            });
          }
        }
        break;
      }
      case 262:
      case 263:
      case 264:
      case 265:
      case 267: {
        // 368차: 나사 밀링 — iTNC 530 사이클 프로그래밍 설명서(SW 60642x-04 SP8, 670388-25) 4.6절 117~119쪽·4.5절 115~116쪽.
        // 117쪽 차례: 공구 축으로 급속 윗면 위 안전 거리 → 위치 잡기 이송 Q253으로 시작 면 → 접선 나선으로 나사 지름에 → Q355대로 나선 →
        // 접선으로 나와 작업 평면의 시작점(구멍 가운데) → 급속으로 2차 안전 거리(아래 사이클 끝). 119쪽 Q355: 0 = 360° 나선 하나로 나사 깊이까지,
        // 1 = 나사 길이 전체를 이어진 나선, >1 = 접근·이탈이 있는 나선 여럿(사이에 Q355 × 피치만큼 옮김). 가공 방향(115쪽 표 — 안 나사):
        // Q239 부호(+ 오른 나사)와 Q351(+1 하향 = 반시계, −1 상향 = 시계)이 같으면 골에서 윗면 쪽, 다르면 윗면에서 골 쪽.
        // 116쪽: 한 축 대칭(사이클 8)이면 나사 가공 방향이 바뀜 — 다른 밀링 사이클처럼 되돌리지 않고 변환 그대로(climb 대신 Q351).
        // 정해 그린 것(설명서에 셈이 없음): 나선 원 반지름 = Q335/2 − 공구 반지름; 접근·이탈은 구멍 가운데와 나선 시작·끝점(시작점은 첫 축 + 쪽)을
        // 지름으로 하는 반원(118쪽 「가운데에서 반원으로」 — 나선과 같은 돌기)에 공구 축으로 나선 기울기 그대로 피치/4; 시작 면 = 접근 반원 시작 높이
        // (118쪽 보정 이동·옆 위치 잡기는 따로 그리지 않음); Q355 = 0·>1의 나선 하나는 한 바퀴 — 0은 골 쪽 피치 하나, >1은 골에서 Q355 × 피치씩 쌓은 자리;
        // 접근 이송 Q512(없으면 Q207), 나선·이탈 Q207, 위치 잡기·나선 사이 Q253(0·99999 이상이면 급속 — 241 꼴)
        // 370차: 263 나사 밀링/카운터싱킹 — 같은 설명서 4.7절 120~123쪽. 120쪽 차례: 급속 안전 거리 → 카운터싱킹(Q356 ≠ 0 — Q357 = 0이면 Q253으로
        // 카운터싱킹 깊이 − 안전 거리, 그 뒤 Q254로 깊이 / Q357 > 0이면 Q253으로 깊이까지 바로 → 심 지름에 접선으로 다가가 원) → 앞면 카운터싱킹
        // (Q358 ≠ 0 — Q253으로 앞면 깊이 → 가운데에서 반원으로 Q359만큼 나가 Q254로 원 → 반원으로 가운데) → 나사(Q201 ≠ 0 — 위 262 길의 360° 나선
        // 하나) → 2차 안전 거리. 121쪽: 깊이를 0으로 두면 그 단계는 하지 않음. 정해 그린 것(설명서에 셈이 없음): 심 지름 = Q335 − |Q239|(공구 중심
        // 원 반지름 = 심 지름/2 − 공구 반지름, 0 이하이면 원 없이 내려갔다 옴); 두 원은 가운데와 원 위 첫 축 + 쪽 점을 지름으로 하는 반원으로 들고 남
        // (높이 그대로, 반원·원 모두 Q254); 「옆으로 미리 옮기는 꼴」은 거리 셈이 없어 그리지 않음; 돌기는 세 단계 모두 Q351; Q355는 읽지 않음(0)
        // 371차: 264 나사 드릴/밀링 — 같은 설명서 4.8절 124~127쪽. 124쪽 차례: 급속 안전 거리 → 드릴(Q356 ≠ 0 — Q206으로 절입 깊이 Q202씩, 사이마다
        // 칩 끊기(Q257 > 0)면 Q256만큼 물러나고 없으면 급속으로 안전 거리 → 급속으로 그 깊이 위 앞 멈춤 거리 Q258, 전체 구멍 깊이까지) → 앞면
        // 카운터싱킹(Q358 ≠ 0 — 263 길) → 나사(Q201 ≠ 0 — 360° 나선 하나) → 2차 안전 거리. 125쪽: 깊이를 0으로 두면 그 단계는 하지 않음.
        // 126쪽: Q202가 0이거나 깊이 이상이면 한 번에. 정해 그린 것(설명서에 셈이 없음): 절입 깊이는 윗면부터(드릴 사이클 꼴); Q257은 칩 끊기
        // 켬/끔으로만(124쪽 차례에 Q257 깊이마다 끊는 셈이 없음); 칩 끊기 물러남은 급속; 264에는 카운터싱킹 이송 Q254가 없어(126·127쪽) 앞면
        // 반원·원은 Q207; 드릴 바닥에서 앞면 깊이·나사 시작 면으로는 Q253(124쪽 6·9)
        // 372차: 265 나선 나사 드릴/밀링 — 같은 설명서 4.9절 128~131쪽. 128쪽 차례: 급속 안전 거리 → 앞면 카운터싱킹(Q358 ≠ 0 — 나사 앞이면
        // Q254로, 나사 뒤면 Q253으로 앞면 깊이 → 가운데에서 반원으로 Q359만큼 나가 Q254로 원 → 반원으로 가운데) → 나사(Q201 ≠ 0 — Q253으로 시작 면
        // → 접선 나선으로 나사 지름 → 나사 깊이까지 이어진 아래 방향 나선 → 접선으로 나와 가운데) → 2차 안전 거리. 129쪽: 깊이를 0으로 두면 그 단계는
        // 하지 않음, 밀링 꼴은 나사 방향과 공구 회전 방향으로 정함. 130쪽 Q360: 0 = 나사 앞·1 = 나사 뒤. 정해 그린 것(설명서에 셈이 없음): 나선은
        // 윗면에서 나사 깊이까지 이어진 한 줄(위 262 길의 Q355 = 1 꼴 — 129쪽 「나사 깊이를 바꾸면 시작점이 바뀜」의 셈은 없음); 265에는 Q351이 없어
        // (130·131쪽) 돌기는 나사 방향으로만 — 아래로 가므로 오른 나사 시계·왼 나사 반시계(115쪽 표를 뒤집음), 앞면 원도 같은 돌기; 265에는 Q512·
        // Q355·Q356·Q202가 없어 앞 사이클의 값은 읽지 않음(접근은 Q207, 드릴·층 안전장치 없음); 앞면 반원·원은 Q254(없으면 Q207)
        // 373차: 267 바깥 나사 밀링 — 같은 설명서 4.10절 132~135쪽. 132쪽 차례: 급속 안전 거리 → 기둥 가운데에서 첫 축으로 시작점 → 앞면 카운터싱킹
        // (Q358 ≠ 0 — Q253으로 앞면 깊이 → 반원으로 Q359(133·135쪽 — 기둥 가운데에서 공구 중심까지, 보정 없는 값) → Q254로 원 → 반원으로 시작점) →
        // 나사(Q201 ≠ 0 — 시작점에서 Q253으로 시작 면 → 접선 나선으로 나사 지름 → Q355대로 나선(134쪽 — 262와 같은 뜻) → 접선으로 나와 작업 평면의
        // 시작점) → 2차 안전 거리. 133쪽: 깊이를 0으로 두면 그 단계는 하지 않음. 115쪽 표: 바깥 나사는 같은 피치 부호·Q351에서 안 나사와 가공 방향이
        // 반대 — 하향(+1)이 기둥 둘레 시계라 toTop 셈은 그대로. 정해 그린 것(설명서에 셈이 없음): 나선 원 반지름 = Q335/2 + 공구 반지름; 시작점은
        // 첫 축 + 쪽 그 밖으로 피치만큼(132쪽 「나사 반지름·공구 반지름·피치로 정함」); 접근·이탈·앞면 반원은 시작점과 원 위 점을 지름으로(밖에서
        // 들어오므로 원과 반대 돌기 — 접선이 이어짐); Q355 = 1이면 이탈 끝 각에서 시작점 반지름 둘레 짧은 호로 시작점(Q207 — 기둥을 가로지르지
        // 않게); 267에는 Q356·Q357·Q360·Q202가 없어 앞 사이클의 값은 읽지 않음(층 안전장치 없음)
        const C =`CYCL DEF ${n}`;
        const missing = (k: string): void => this.w.add(`${C}: ${k} 값이 없어 해석하지 못함`, line);
        const D = Q('Q335');
        const pitch = Q('Q239');
        if (!(D > 0)) {
          missing('Q335');
          break;
        }
        if (pitch === 0) {
          missing('Q239');
          break;
        }
        // 267 바깥 나사: 나선 원은 나사 밖 공구 반지름(그러면 공구가 커도 그림)
        const rc = n === 267 ? D / 2 + r : D / 2 - r;
        if (!(rc > 1e-9)) {
          this.w.add(`${C}: 공구가 윤곽보다 커서 그리지 않음`, line);
          break;
        }
        const p = Math.abs(pitch);
        // 시작점 반지름(첫 축 + 쪽): 262~265는 구멍 가운데, 267은 나선 원 밖으로 피치만큼
        const st = n === 267 ? rc + p : 0;
        const ou = st > 0 ? cu + st : cu;
        const len = Math.abs(depth);
        // 265: 돌기는 나사 방향으로만(오른 나사 시계) — 그러면 toTop은 늘 거짓(윗면에서 골로)
        // 267: 바깥 나사의 하향(Q351 = +1)은 기둥 둘레 시계(115쪽 표 — 안 나사와 가공 방향이 반대)
        const ccw = n === 265 ? pitch < 0 : n === 267 ? Q('Q351', 1) < 0 : Q('Q351', 1) >= 0;
        const s = ccw ? 1 : -1;
        const toTop = pitch > 0 === ccw;
        // 가공 쪽(공구 축 부호): 골에서 윗면 쪽이면 up
        const dir = toTop ? up : -up;
        // 265: 윗면에서 나사 깊이까지 이어진 나선 한 줄(262의 Q355 = 1 꼴) · 267은 262와 같은 Q355(134쪽)
        const per = n === 262 || n === 267 ? Math.round(Q('Q355')) : n === 265 ? 1 : 0;
        // 나선 조각 [골에서 윗면 쪽으로 잰 아래 끝 거리, 바퀴 수]
        const runs: [number, number][] = [];
        if (per === 1) runs.push([0, len / p]);
        else if (per < 1) runs.push([0, 1]);
        else {
          const step = per * p;
          const cnt = Math.max(1, Math.ceil(len / step - 1e-9));
          for (let k = 0; k < cnt && runs.length < room; k++) runs.push([k * step, 1]);
        }
        if (!toTop) runs.reverse();
        const fPre = Q('Q253');
        const preKind = fPre > 0 && fPre < 99999 ? F : Rp;
        // 265에는 접근 이송 Q512가 없다(130·131쪽) — 앞 사이클의 값은 읽지 않고 Q207
        const fIn = n !== 265 && Q('Q512') > 0 ? Q('Q512') : fMill;
        const dz = p / 4;
        // 앞면·카운터싱킹 원 이송: 263·265·267은 Q254(없으면 Q207), 264는 Q254가 없어 Q207
        const fSink = (n === 263 || n === 265 || n === 267) && Q('Q254') > 0 ? Q('Q254') : fMill;
        /** 시작점 반지름 from(첫 축 + 쪽)과 반지름 to 사이 반원의 중심각 — 밖에서 들어오면 원과 반대 돌기(접선이 이어지게) */
        const half = (from: number, to: number): number => (to > from ? s : -s) * Math.PI;
        /** 한 바퀴 원(공구 중심 반지름 rr — 높이 그대로): 시작점(262~265는 가운데)에서 반원 → 원 → 반원으로 시작점, 모두 Q254 */
        const ring = (rr: number): void => {
          if (!(rr > 1e-9)) return;
          this.feed = fSink;
          const mid = cu + (rr + st) / 2;
          const turn = Math.abs(rr - st) > 1e-9;
          if (turn) this.arc3(mid, cv, half(st, rr), cu + rr, cv, w, line);
          this.arc3(cu, cv, s * TAU, cu + rr, cv, w, line);
          if (turn) this.arc3(mid, cv, half(st, rr), ou, cv, w, line);
        };
        const front = Q('Q358');
        // 265 Q360 = 1: 앞면 카운터싱킹은 나사 뒤에(128쪽 2 — 그때 앞면 깊이로는 Q253)
        const late = n === 265 && Math.round(Q('Q360')) === 1;
        go(Rp, cu, cv, safe);
        if (n === 267) {
          // 267(132쪽 2·3·6): 기둥 가운데에서 첫 축으로 시작점(급속) → 앞면이면 Q253으로 앞면 깊이 → 반원·원·반원(반지름 Q359)으로 시작점
          go(Rp, cu + st, cv, safe);
          if (front !== 0) {
            this.feed = fPre;
            go(preKind, cu + st, cv, surface + front);
            ring(Math.abs(Q('Q359')));
          }
        } else if (n !== 262) {
          const sink = n === 265 ? 0 : Q('Q356');
          if (n === 264 && sink !== 0) {
            // 264 드릴(124쪽 2~5): 윗면부터 Q202씩(0이면 한 번에) 전체 구멍 깊이까지
            const zH = surface + sink;
            const peck = Math.abs(Q('Q202'));
            const brk = Q('Q257') > 0;
            const back = Math.abs(Q('Q256'));
            const stop = Math.abs(Q('Q258'));
            this.feed = fPlunge;
            let d = surface;
            let k = 0;
            while (up * (d - zH) > 1e-9 && k < PECK_MAX && more()) {
              if (k++ > 0) {
                if (!brk) go(Rp, cu, cv, safe);
                if (!brk || back > 0) go(Rp, cu, cv, d + up * (brk ? back : stop));
              }
              d = peck > 0 ? (up > 0 ? Math.max(zH, d - peck) : Math.min(zH, d + peck)) : zH;
              go(MOVE_DRILL, cu, cv, d);
            }
            if (up * (d - zH) > 1e-9) this.guardStop(`${C}: 쪼기가 ${PECK_MAX}번을 넘어 바닥에 닿기 전에 멈춤`, line);
          } else if (sink !== 0) {
            const zs = surface + sink;
            this.feed = fPre;
            if (Q('Q357') > 0) go(preKind, cu, cv, zs);
            else {
              go(preKind, cu, cv, zs + up * setup);
              this.feed = fSink;
              go(F, cu, cv, zs);
            }
            ring((D - p) / 2 - r);
          }
          if (front !== 0 && !late) {
            // 263·264는 Q253으로, 265 나사 앞(Q360 = 0)은 카운터싱킹 이송 Q254로 앞면 깊이(128쪽 2)
            this.feed = n === 265 ? fSink : fPre;
            go(n === 265 ? F : preKind, cu, cv, surface + front);
            ring(Math.abs(Q('Q359')));
          }
        }
        // 나사 깊이 0이면 나사 단계는 하지 않음(121·125·129쪽 — 262는 깊이 0이면 위에서 끝남)
        const thread = Q('Q201') !== 0;
        for (let k = 0; thread && k < runs.length && more(); k++) {
          const [a, t] = runs[k]!;
          const z0 = zEnd + up * (toTop ? a : a + t * p);
          const z1 = z0 + dir * t * p;
          this.feed = fPre;
          go(preKind, ou, cv, z0 - dir * dz);
          this.feed = fIn;
          // 접근·이탈 반원: 시작점(262~265는 가운데, 267은 나선 원 밖)과 나선 끝점을 지름으로
          const hm = (rc + st) / 2;
          this.arc3(cu + hm, cv, half(st, rc), cu + rc, cv, z0, line);
          this.feed = fMill;
          const sw = s * TAU * t;
          const ce = Math.cos(sw);
          const se = Math.sin(sw);
          this.arc3(cu, cv, sw, cu + rc * ce, cv + rc * se, z1, line);
          const eu = st > 0 ? cu + st * ce : cu;
          const ev = st > 0 ? cv + st * se : cv;
          this.arc3(cu + hm * ce, cv + hm * se, half(st, rc), eu, ev, z1 + dir * dz, line);
          w = z1 + dir * dz;
          // 267 Q355 = 1: 끝 각이 첫 축이 아니면 시작점 반지름 둘레 짧은 호로 작업 평면의 시작점(132쪽 10 — 기둥을 가로지르지 않게)
          const back = Math.atan2(-se, ce);
          if (st > 0 && Math.abs(back) > 1e-9) this.arc3(cu, cv, back, ou, cv, w, line);
        }
        if (late && front !== 0) {
          // 265 나사 뒤(Q360 = 1 — 128쪽 2): Q253으로 앞면 깊이 → 원(Q254)
          this.feed = fPre;
          go(preKind, cu, cv, surface + front);
          ring(Math.abs(Q('Q359')));
        }
        break;
      }
      case 212:
      case 213:
      case 214:
      case 215: {
        // 365차: 다듬질 사이클 — TNC 310 사용 설명서(331 645-22) 8.3절: 212 사각 포켓 111쪽·213 사각 보스 113쪽·214 원 포켓 116쪽·215 원 보스 117쪽.
        // 가운데 Q216·Q217(절대) 위 → 시작점 → 층(Q202)마다 절입(Q206) → 완성 윤곽에 접선으로 들어가 하향 한 바퀴(Q207) → 접선으로 나와 시작점 → 끝나면 가운데 위.
        // 정해 그린 것(설명서에 셈이 없음): 시작점은 주축 + 쪽 — 포켓은 미리 깎인 벽(212 = Q218/2 − Q221, 214 = Q222/2)에서 공구 반지름 안(0보다 작으면 가운데),
        // 보스는 미리 깎인 벽(213 = Q218/2 + Q221, 215 = Q222/2) 밖 공구 반지름 × 3.5(「약 3.5배」); 접선 접근·물러남은 시작점과 닿는 점을 지름으로 하는 반원 둘
        cu = Q('Q216') + this.shift[a0]!;
        cv = Q('Q217') + this.shift[a1]!;
        const C = `CYCL DEF ${n}`;
        const round = n === 214 || n === 215;
        const pocket = n === 212 || n === 214;
        const side = pocket ? -r : r;
        let hx: number;
        let hy = 0;
        let rc = 0;
        let sx: number;
        if (round) {
          const D = Q('Q223');
          if (!(D > 0)) {
            if (!negSize('Q223')) this.w.add(`CYCL DEF ${n}: 지름(Q223)이 없음`, line);
            break;
          }
          hx = D / 2 + side;
          const blank = Q('Q222') / 2;
          sx = pocket ? blank - r : Math.max(blank, D / 2) + 3.5 * r;
        } else {
          const Lx = Q('Q218');
          const Wy = Q('Q219');
          if (!(Lx > 0 && Wy > 0)) {
            if (!negSize('Q218', 'Q219')) this.w.add(`CYCL DEF ${n}: 크기(Q218·Q219)가 없음`, line);
            break;
          }
          const al = Q('Q221');
          const q220 = Q('Q220');
          hx = Lx / 2 + side;
          hy = Wy / 2 + side;
          // 112쪽: 포켓 모서리 반지름 Q220을 넣지 않으면 공구 반지름(공구 중심 길은 날카로움). 보스 모서리는 공구 중심 길에서 Q220 + R
          rc = pocket ? Math.max(0, (q220 > 0 ? q220 : r) - r) : Math.max(0, q220) + r;
          sx = pocket ? Lx / 2 - al - r : Lx / 2 + al + 3.5 * r;
        }
        if (pocket && (hx < -1e-9 || (!round && hy < -1e-9))) {
          this.w.add(`${C}: 공구 반지름이 포켓보다 큼 — 그리지 않음`, line);
          break;
        }
        hx = Math.max(0, hx);
        hy = Math.max(0, hy);
        sx = pocket ? Math.min(Math.max(0, sx), hx) : Math.max(sx, hx);
        // 하향(M3): 포켓은 반시계, 보스는 시계. 반원은 닿는 점에서 윤곽과 같은 쪽으로 이어지게(포켓은 윤곽과 같은 돌기, 보스는 반대)
        const ccw = pocket ? climb : !climb;
        const sweep = (pocket === ccw ? 1 : -1) * Math.PI;
        const mid = (sx + hx) / 2;
        const tangent = Math.abs(hx - sx) > 1e-9;
        go(Rp, this.pos[a0]!, this.pos[a1]!, clear);
        go(Rp, cu, cv, clear);
        goL(Rp, sx, 0);
        go(Rp, ...P(sx, 0), safe);
        for (let l = 0; l < levels.length && more(); l++) {
          this.feed = fPlunge;
          go(F, ...P(sx, 0), levels[l]!);
          this.feed = fMill;
          if (tangent) arcL(mid, 0, sweep, hx, 0);
          if (round) circleLoop(hx, ccw);
          else rectLoop(hx, hy, rc, ccw);
          if (tangent) arcL(mid, 0, sweep, sx, 0);
        }
        break;
      }
      case 232: {
        const u0 = Q('Q225') + this.shift[a0]!;
        const v0 = Q('Q226') + this.shift[a1]!;
        const Lx = Q('Q218');
        const Wy = Q('Q219');
        const strategy = Math.round(Q('Q389'));
        if (strategy === 2) this.w.add('CYCL DEF 232: Q389=2(나선)는 지그재그로 그림', line);
        // 439차: 줄 간격은 상한(Q370 × 공구 반지름 — step0)을 넘지 않는 같은 간격으로 너비 Q219를 고르게 나눔(266쪽 「constant stepover」).
        // 전에는 공구 지름 × Q370 고정 간격에 마지막 간격만 남은 길이였다. 반지름 0이면 너비 / 10(또는 1)을 상한으로
        const stepMax = Number.isFinite(step0) ? step0 : Math.abs(Wy) / 10 || 1;
        const sgnW = Wy < 0 ? -1 : 1;
        const width = Math.abs(Wy);
        const cells = Math.ceil(width / stepMax - 1e-9);
        const rows: number[] = [];
        for (let k = 0; k < cells && rows.length < room; k++) rows.push(v0 + (sgnW * width * k) / cells);
        rows.push(v0 + Wy);
        const uA = u0 - r - setup;
        const uB = u0 + Lx + r + setup;
        go(Rp, uA, rows[0]!, clear);
        go(Rp, uA, rows[0]!, safe);
        for (let l = 0; l < levels.length && more(); l++) {
          const d = levels[l]!;
          go(Rp, uA, rows[0]!, safe);
          this.feed = fPlunge;
          go(F, uA, rows[0]!, d);
          this.feed = fMill;
          for (let k = 0; k < rows.length && more(); k++) {
            const v = rows[k]!;
            const fwd = strategy === 1 || k % 2 === 0;
            const [from, to] = fwd ? [uA, uB] : [uB, uA];
            if (strategy === 1 && k > 0) {
              go(Rp, this.pos[a0]!, this.pos[a1]!, safe);
              go(Rp, from, v, safe);
              go(F, from, v, d);
            } else go(F, from, v);
            go(F, to, v);
          }
        }
        break;
      }
    }
    // 층 안전장치: 층을 돈 사이클(208·262~265·267 나선은 층을 쓰지 않는다 — 264 드릴은 쪼기 안전장치)이 이동 한도 전에 바닥 층까지 그렸으면 알린다
    if (levelCap && n !== 208 && (n < 262 || n > 267) && this.mb.count > drawnBefore) this.guardStop(`CYCL DEF ${n}: 층이 ${MILL_LEVEL_MAX}개를 넘어 그 뒤 층은 건너뛰고 바닥 층으로 감`, line);
    go(Rp, this.pos[a0]!, this.pos[a1]!, clear);
    // 사이클 뒤 공구는 시작 자리 위(평면 위치는 CYCL CALL 자리)로 — 다듬질 212~215는 가운데 위(설명서 「끝 자리 = 시작 자리」, 365차)
    if (FINISH_CYCLES.has(n)) go(Rp, cu, cv, clear);
    else if (n === 254) {
      // 원호 홈(366차 — 156쪽): 끝나면 작업 평면에서 피치 원 가운데로, 홈 자리 기준 Q367 ≠ 0이면 공구 축으로 2차 안전 거리만
      if (Math.round(Q('Q367')) === 0) go(Rp, cu, cv, clear);
    } else if (n !== 232) go(Rp, cu0, cv0, clear);
    this.feed = saveFeed;
    this.known = 7;
  }

  /**
   * 면 밀링 사이클(374차 — CYCL CALL 자리와 상관없이 매개변수의 점으로, iTNC 530 사이클 프로그래밍 설명서 670388-25 10.3·10.4절):
   * 230 MULTIPASS MILLING(265쪽 차례) — 작업 평면 급속으로 시작점(첫 축 Q225 − 공구 반지름) → 공구 축 급속으로 Q227 + Q200 → Q206으로 Q227 →
   *   Q207로 끝점(Q225 + Q218 + 반지름) → Q209로 다음 줄 → 첫 축 − 방향으로 돌아옴 …(지그재그) → 급속으로 Q227 + Q200.
   * 231 RULED SURFACE(267쪽 차례) — 세 축 급속으로 점 1(Q225~Q227) → Q207의 절반으로 점 2(Q228~Q230 — 270쪽 「첫 걸음은 이송 절반」) →
   *   급속으로 공구 축 + 쪽 공구 지름만큼 올라 그 줄 시작 위로 → Q207로 그 줄 높이 → Q207로 점 4(Q234~Q236) 쪽 다음 줄 시작 →
   *   Q207로 점 3(Q231~Q233) 쪽 그 줄 끝 … → 끝에 급속으로 가장 높은 점 + 공구 지름. 보정 R0(268쪽).
   * 정해 그린 것(설명서에 셈이 없음): 줄은 첫 줄과 끝 줄(230 둘째 축 Q226·Q226 + Q219, 231 점 1·2와 점 4·3)을 넣어 Q240개로 고르게(Q240 ≤ 1이면 한 줄),
   * 230 「반지름만큼 왼쪽·위로」의 위로는 줄이 둘째 축 + 쪽으로 쌓이는 것으로 읽음, 끝나도 CYCL CALL 자리로 돌아가지 않음(232 꼴)
   */
  private surfaceCycle(n: number, line: number): void {
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const Q = (k: string, d = 0): number => this.q.get(k) ?? d;
    let r = this.toolRadius();
    if (r === undefined) {
      this.w.add(`CYCL DEF ${n}: 공구 반지름을 몰라(TOOL DEF R 없음) 반지름 0으로 그림`, line);
      r = 0;
    }
    const sh = this.shift;
    const cuts = Math.max(1, Math.round(Q('Q240', 1)));
    // 줄 수가 아주 크면 이동 한도에서 멈춘다(한 블록 안 고리라 run의 블록 사이 검사가 닿지 않는다)
    const more = this.blockLoop();
    const saveFeed = this.feed;
    const fMill = Q('Q207', this.feed || this.autoFeed);
    const F = MOVE_FEED;
    const Rp = MOVE_RAPID;
    const go = (kind: number, u: number, v: number, w: number): void => this.go3(kind, u, v, w, line);
    if (n === 230) {
      const u0 = Q('Q225') + sh[a0]!;
      const v0 = Q('Q226') + sh[a1]!;
      const w0 = Q('Q227') + sh[a2]!;
      const safe = w0 + Math.abs(Q('Q200', 2));
      const uA = u0 - r;
      const uB = u0 + Q('Q218') + r;
      const dv = cuts > 1 ? Q('Q219') / (cuts - 1) : 0;
      go(Rp, uA, v0, this.pos[a2]!);
      go(Rp, uA, v0, safe);
      this.feed = Q('Q206', fMill);
      go(F, uA, v0, w0);
      let u = uA;
      for (let k = 0; k < cuts && more(); k++) {
        const v = v0 + k * dv;
        if (k > 0) {
          this.feed = Q('Q209', fMill);
          go(F, u, v, w0);
        }
        this.feed = fMill;
        u = k % 2 === 0 ? uB : uA;
        go(F, u, v, w0);
      }
      go(Rp, this.pos[a0]!, this.pos[a1]!, safe);
    } else {
      const pt = (k: number): number[] => [Q(`Q${k}`) + sh[a0]!, Q(`Q${k + 1}`) + sh[a1]!, Q(`Q${k + 2}`) + sh[a2]!];
      const p1 = pt(225);
      const p2 = pt(228);
      const p3 = pt(231);
      const p4 = pt(234);
      const lerp = (a: number[], b: number[], t: number): number[] => a.map((x, i) => x + (b[i]! - x) * t);
      const dia = 2 * r;
      let s = p1;
      go(Rp, s[0]!, s[1]!, s[2]!);
      for (let k = 0; k < cuts && more(); k++) {
        const t = cuts > 1 ? k / (cuts - 1) : 0;
        if (k > 0) {
          // 267쪽 3~5: 지름만큼 올라 그 줄 시작 위로(급속) → 그 줄 높이(Q207) → 점 4 쪽 다음 줄 시작(세 축 함께, Q207)
          const top = this.pos[a2]! + dia;
          go(Rp, this.pos[a0]!, this.pos[a1]!, top);
          go(Rp, s[0]!, s[1]!, top);
          this.feed = fMill;
          go(F, s[0]!, s[1]!, s[2]!);
          s = lerp(p1, p4, t);
          go(F, s[0]!, s[1]!, s[2]!);
        }
        const e = lerp(p2, p3, t);
        this.feed = k === 0 ? fMill / 2 : fMill;
        go(F, e[0]!, e[1]!, e[2]!);
      }
      go(Rp, this.pos[a0]!, this.pos[a1]!, Math.max(p1[2]!, p2[2]!, p3[2]!, p4[2]!) + dia);
    }
    this.feed = saveFeed;
    this.known = 7;
  }

  // ───────────────────────── SL 사이클(48차) ─────────────────────────

  /**
   * SL 사이클의 깊이 층: 윗면에서 step씩, 마지막은 bottom(step 0이면 bottom 하나). per = 층 하나의 이동 수(어림 — 49차):
   * 층 수 × per가 SL_MOVE_MAX를 넘으면 앞 층 몇 개와 바닥 층만 남기고 알린다(넘지 않으면 9999층 안전장치만)
   */
  private slPasses(C: string, line: number, surface: number, up: number, bottom: number, step: number, per: number): number[] {
    const out: number[] = [];
    if (step > 0)
      for (let k = 1; k <= MILL_LEVEL_MAX; k++) {
        const d = surface - up * k * step;
        if (up * (d - bottom) <= 1e-9) break;
        out.push(d);
      }
    out.push(bottom);
    if (out.length * per > SL_MOVE_MAX) {
      const keep = Math.max(1, Math.floor(SL_MOVE_MAX / Math.max(per, 1)));
      if (keep < out.length) {
        this.guardStop(`${C}: 층 × 고리 이동이 ${SL_MOVE_MAX}개를 넘어 그 뒤 층은 건너뛰고 바닥 층으로 감`, line);
        return [...out.slice(0, keep - 1), bottom];
      }
    }
    if (step > 0 && up * (surface - up * (MILL_LEVEL_MAX + 1) * step - bottom) > 1e-9) this.guardStop(`${C}: 층이 ${MILL_LEVEL_MAX}개를 넘어 그 뒤 층은 건너뛰고 바닥 층으로 감`, line);
    return out;
  }

  /** 공구 반지름(공구 표 → TOOL DEF R, DR 없이) — 사이클 21 Q13·24 Q438의 거친 깎기 공구 */
  private toolBaseRadius(t: number): number | undefined {
    const tt = this.o.toolTable?.[t];
    return tt ? (tt.radius ?? (tt.diameter !== undefined ? tt.diameter / 2 : undefined)) : this.toolR.get(t);
  }

  /**
   * 사이클 14의 윤곽 부프로그램(LBL n … LBL 0)을 읽어 윤곽마다 닫힌 요소 열과 포켓·섬을 돌려준다. 블록을 실행하되 이동은 그리지 않고 모은다(capMove).
   * L·C·CR·CT·CC·LP·CP·FK·RND·CHF와 Q 계산·FN만 읽고 이송·M 기능·공구 축 좌표는 쓰지 않는다(설명서 9.1절 266쪽 — 다른 블록은 읽지 않고 알림).
   * 다 읽은 뒤 지금 자리·보정·극·Q 등은 되돌린다. 윤곽 끝이 시작점과 다르면 직선으로 닫는다(설명서 예제 310쪽 섬 윤곽도 닫는 변을 적지 않음).
   * 포켓·섬은 보정 쪽과 돌아가는 방향으로(sl.ts slIsPocket).
   * 49차: open이면 윤곽 트레인(사이클 25)용 — 닫지 않고 넓이·포켓을 보지 않으며 처음 만난 보정(comp: RL 1·RR 2·없음 0)을 함께 돌려준다
   */
  private slCapture(
    labels: readonly string[],
    line: number,
    open = false,
    use3d = false,
  ): { els: SlLoop; pocket: boolean; comp: number; path3?: { els: SlLoop; zs: number[]; ze: number[] } }[] | null {
    const save = {
      pc: this.pc,
      pos: [this.pos[0]!, this.pos[1]!, this.pos[2]!],
      known: this.known,
      comp: this.comp,
      feed: this.feed,
      fw: this.fw,
      cc: this.cc,
      lastDir: this.lastDir,
      dr: this.dr,
      fkPole: this.fkPole,
      q: this.copyQ(),
      isoAbs: this.isoAbs,
      isoMot: this.isoMot,
      isoComp: this.isoComp,
      // 49차: 좌표 변환(윤곽 안에서 바꿔도 사이클 뒤에는 되돌림 — 설명서 9.1절 266쪽)
      xf: this.outXf,
      shift: [...this.shift],
      mirror: [...this.mirror],
      rotDeg: this.rotDeg,
      scaleF: this.scaleF,
      scale26: [...this.scale26],
      center26: [...this.center26],
    };
    const out: { els: SlLoop; pocket: boolean; comp: number; path3?: { els: SlLoop; zs: number[]; ze: number[] } }[] = [];
    let total = 0;
    try {
      for (const lb of labels) {
        const target = this.findLabel(lb, line);
        if (target < 0) {
          this.w.add(`CYCL DEF 14: 윤곽 LBL ${lb}이(가) 없음`, line);
          continue;
        }
        const cap: SlCapture = { els: [], corners: [], comp: 0, start: null, axis: false, skipped: new Set(), xf0: save.xf, mFor: null, toCall: null, oval: false, line, use3d, zs: [], ze: [] };
        this.cap = cap;
        this.comp = 0;
        this.lastDir = null;
        this.pc = target + 1;
        let steps = 0;
        let end = false;
        let found0 = false;
        while (!end && !this.ended && this.pc < this.src.lineCount) {
          if (++steps > SL_BLOCK_MAX || ++this.blocks > this.maxBlocks) {
            this.w.add(`CYCL DEF 14: 윤곽 LBL ${lb}을(를) 읽는 블록이 너무 많아 멈춤`, line);
            break;
          }
          const b = this.readBlock(this.pc);
          this.pc = b.next;
          if (!b.toks.length) continue;
          try {
            for (const t of this.iso ? this.isoBlock(b.text, b.line) : [b.text]) {
              const T = tokenize(t);
              if (!T.length) continue;
              const t0 = T[0]!.toUpperCase();
              if (t0 === 'LBL' && /^"?0"?$/.test(T[1] ?? '')) {
                end = found0 = true;
                break;
              }
              if (t0 === 'END' || t0 === 'BEGIN') {
                end = true;
                break;
              }
              // 49차: 좌표 변환(사이클 7·8·10·11·26, TRANS DATUM)도 읽는다(설명서 9.1절 266쪽 — 윤곽 안에서 허용, 뒤 부프로그램에도 들음)
              const xfBlock = t0 === 'TRANS' || (t0 === 'CYCL' && (T[1] ?? '').toUpperCase() === 'DEF' && SL_CAP_XF.has(parseInt(T[2] ?? '', 10)));
              if (xfBlock || SL_CAP_WORDS.has(t0) || t0.startsWith('*') || t0.startsWith('APPR') || t0.startsWith('DEP') || /^Q[LRS]?\d+(=|$)/.test(t0) || /^I?[XYZ][+-]/.test(t0)) {
                this.exec({ line: b.line, next: b.next, text: t, toks: T });
              } else if (t0 !== 'LBL' && !/^M\d+$/.test(t0) && t0 !== 'STOP' && !cap.skipped.has(t0)) {
                cap.skipped.add(t0);
                this.w.add(`CYCL DEF 14: 윤곽 LBL ${lb}의 '${t0}' 블록은 읽지 않음`, b.line);
              }
              if (this.pc !== b.next) break;
            }
          } catch (err) {
            if (!(err instanceof ExprError)) throw err;
            this.w.add(`읽을 수 없는 블록 — ${err.message}`, b.line);
          }
        }
        this.cap = null;
        if (!found0) this.w.add(`CYCL DEF 14: 윤곽 LBL ${lb}에 끝(LBL 0)이 없음`, line);
        if (cap.axis && !use3d) this.w.add(`CYCL DEF 14: 윤곽 LBL ${lb}의 공구 축 좌표는 쓰지 않음(윤곽은 작업 평면 안)`, line);
        const els = cap.els;
        const path3 = use3d ? { els: els.slice(), zs: cap.zs, ze: cap.ze } : undefined;
        if (!cap.start || !els.length) {
          this.w.add(`CYCL DEF 14: 윤곽 LBL ${lb}에 윤곽 요소가 없음`, line);
          continue;
        }
        const last = els[els.length - 1]!;
        const closedAlready = Math.hypot(last.eu - cap.start[0], last.ev - cap.start[1]) <= Math.max(this.tol, 1e-9);
        if (closedAlready) {
          last.eu = cap.start[0];
          last.ev = cap.start[1];
        } else if (!open) els.push(g7xLine(last.eu, last.ev, cap.start[0], cap.start[1]));
        // RND·CHF(앞 요소 끝 모서리): CHF는 두 직선 사이에만(그리기와 같은 규칙), 윤곽 처음·끝 모서리는 그대로
        const corners: G7xCorner[] = [];
        for (const c of cap.corners) {
          const label = c.chf ? 'CHF' : 'RND';
          if (c.at < 0 || c.at + 1 >= els.length) this.w.add(`${label}: 윤곽 처음·끝 모서리는 그대로 그림`, c.line);
          else if (c.chf && (els[c.at]!.arc || els[c.at + 1]!.arc)) this.w.add(`${label}: 두 직선 사이에만 쓰는 모따기라 원호와 만나는 모서리는 그대로 그림`, c.line);
          else corners.push({ at: c.at, kind: c.kind, size: c.size });
        }
        const done = corners.length ? g7xCorners(els, corners) : { els, failed: 0 };
        if (done.failed) this.w.add(`CYCL DEF 14: 윤곽 LBL ${lb}의 RND·CHF ${done.failed}개는 값이 앞뒤 요소보다 커서 모서리 그대로 그림`, line);
        total += done.els.length;
        if (open) {
          out.push({ els: done.els, pocket: true, comp: cap.comp, ...(path3 ? { path3 } : {}) });
          continue;
        }
        if (Math.abs(slArea(done.els)) <= 1e-12 * Math.max(1, done.els.reduce((s, e) => s + slElLen(e), 0)) ** 2) {
          this.w.add(`CYCL DEF 14: 윤곽 LBL ${lb}이(가) 넓이 없는 윤곽이라 빼고 그림`, line);
          continue;
        }
        if (!cap.comp) this.w.add(`CYCL DEF 14: 윤곽 LBL ${lb}에 RL·RR이 없어 포켓으로 봄`, line);
        out.push({ els: done.els, pocket: slIsPocket(done.els, cap.comp), comp: cap.comp });
      }
    } finally {
      this.cap = null;
      this.pc = save.pc;
      // 49차: 윤곽 안에서 바꾼 좌표 변환은 사이클 뒤에 되돌린다(출력 변환을 먼저 되돌리고 자리는 아래에서 그대로)
      this.shift = save.shift;
      this.mirror = save.mirror;
      this.rotDeg = save.rotDeg;
      this.scaleF = save.scaleF;
      this.scale26 = save.scale26;
      this.center26 = save.center26;
      if (this.outXf !== save.xf) this.setOutXf(save.xf);
      this.pos[0] = save.pos[0]!;
      this.pos[1] = save.pos[1]!;
      this.pos[2] = save.pos[2]!;
      this.known = save.known;
      this.comp = save.comp;
      this.feed = save.feed;
      this.fw = save.fw;
      this.cc = save.cc;
      this.lastDir = save.lastDir;
      this.dr = save.dr;
      this.fkPole = save.fkPole;
      this.q = save.q;
      this.stateVer++;
      this.isoAbs = save.isoAbs;
      this.isoMot = save.isoMot;
      this.isoComp = save.isoComp;
    }
    if (total > SL_ELEMENT_MAX) {
      this.w.add(`CYCL DEF 14: 윤곽 요소가 ${SL_ELEMENT_MAX}개를 넘어 그리지 않음`, line);
      return null;
    }
    return out;
  }

  /**
   * SL 사이클 21·22·23·24를 부른다(설명서 9.5~9.8절). 사이클 14의 윤곽으로 가공 면(포켓 − 섬)을 만들고 사이클 20의 Q1~Q9로:
   * - 22 거친 깎기: 경계에서 공구 반지름 + Q3 떨어진 곡선부터 Q2 × 공구 반지름 간격으로 안쪽 고리들을 셈해, 깊이 Q10씩(바닥 = Q5 + Q1 + 바닥 여유 Q4)
   *   안쪽 고리에서 바깥으로 깎는다(278쪽 — 들어간 자리에서 바깥으로, 섬은 둘러 깎음). 가장 바깥 고리의 안쪽 모서리는 Q8로 둥글림(274쪽).
   *   고리 사이는 바깥 고리 안으로 곧게 갈 수 있으면 Q12 이송으로, 아니면 안전 거리(Q5 + Q6)로 올라 옮긴 뒤 Q11로 다시 들어간다
   * - 21 예비 드릴: 22와 같은 셈(공구 Q13 — 0이면 지금 공구, 반지름에 DR은 넣지 않음 — 277쪽)으로 들어가는 자리마다 Q10씩 쪼아 Q5 + Q1 + Q4까지,
   *   쪼기 사이는 안전 거리로 급속, 다시 들어갈 때 앞 깊이 − 앞당김 t(30 mm까지 0.6 mm, 넘으면 깊이/50, 많아야 7 mm — 276쪽)까지 급속
   * - 23 바닥 다듬질: Q7로 급속 → 공구 축 Q11 → 바닥(Q5 + Q1)에서 22와 같은 고리 한 층(Q12)(283쪽 — 세로 접선 호 접근은 곧게)
   * - 24 옆면 다듬질: 경계에서 공구 반지름 + Q14 떨어진 고리마다 따로(286쪽), Q10씩 층마다 접선 나선 호(높이 Q6/25, 많아야 층 간격)로 들어가 한 바퀴 돌고 나온다.
   *   사이클 20의 Q3 = 0이면 컨트롤러가 오류("Tool radius too large")로 멈추므로 그리지 않는다(287쪽)
   * 가공 방향: Q9 = +1(0도)이면 포켓 반시계·섬 시계(하향), -1이면 반대(274·289쪽). 한 축 대칭이어도 방향은 그대로(232쪽 — SL 사이클은 방향이 바뀌지 않음).
   * 끝나면 공구 축으로 Q7 높이(기계 매개변수 posAfterContPocket = ToolAxClearanceHeight로 정함 — 평면 자리는 그대로)
   */
  private slCycle(n: number, line: number): void {
    const C = `CYCL DEF ${n}`;
    const labels = this.slLabels;
    if (!labels?.length) {
      this.w.add(`${C}: 앞에 CYCL DEF 14(윤곽)가 없어 그리지 않음`, line);
      return;
    }
    if (!this.slData) {
      this.w.add(`${C}: 앞에 CYCL DEF 20(윤곽 자료)이 없어 그리지 않음`, line);
      return;
    }
    const cs = this.slCapture(labels, line);
    if (!cs?.length) return;
    const R = slRegion(cs);
    if (!R.loops.length) {
      this.w.add(`${C}: 윤곽이 가공할 면을 이루지 않아 그리지 않음`, line);
      return;
    }
    if (R.open) this.w.add(`${C}: 윤곽 경계 가운데 잇지 못한 조각 ${R.open}개는 빼고 그림`, line);
    if (!R.pockets.length && n !== 24) {
      this.w.add(`${C}: 포켓 없이 섬만 있어 그리지 않음`, line);
      return;
    }
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const Q = (k: string, d = 0): number => this.q.get(k) ?? d;
    const depth = Q('Q1');
    const up = depth > 0 ? -1 : 1;
    const surface = Q('Q5') + this.shift[a2]!;
    const setup = Math.abs(Q('Q6', 2));
    const safe = surface + up * setup;
    const q7 = this.q.get('Q7');
    let clear = q7 === undefined ? safe : q7 + this.shift[a2]!;
    if (up * (clear - safe) < -1e-9) {
      this.w.add(`${C}: 안전 높이(Q7)가 안전 거리(Q5 + Q6)보다 아래라 안전 거리로 셈`, line);
      clear = safe;
    }
    let r = this.toolRadius();
    if (r === undefined) {
      this.w.add(`${C}: 공구 반지름을 몰라(TOOL DEF R 없음) 반지름 0으로 그림`, line);
      r = 0;
    }
    const q8 = Math.max(0, Q('Q8'));
    // Q9 = -1이면 시계(상향), 0·+1은 반시계(하향). 대칭이면 프로그램 좌표에서 거꾸로 돌려 화면에서 같은 방향이 되게
    const flip = Q('Q9', 1) < 0 !== this.cycleMirrored();
    const fPlunge = Q('Q11', this.feed || this.autoFeed);
    const fMill = Q('Q12', this.feed || this.autoFeed);
    const saveFeed = this.feed;
    const loop = this.blockLoop();
    // 49차: 사이클 한 번이 그리는 이동 수 한도(SL_MOVE_MAX) — 닿으면 그 뒤는 그리지 않고 끝에 알린다
    const callStart = this.mb.count;
    let hardStop = false;
    const more = (): boolean => {
      if (!loop()) return false;
      if (this.mb.count - callStart < SL_MOVE_MAX) return true;
      hardStop = true;
      return false;
    };
    const F = MOVE_FEED;
    const Rp = MOVE_RAPID;
    let w = this.pos[a2]!;
    const here = (): [number, number] => [this.pos[a0]!, this.pos[a1]!];
    const go = (kind: number, u: number, v: number, ww = w): void => {
      this.go3(kind, u, v, ww, line);
      w = ww;
    };
    const toClear = (): void => {
      if (up * (w - clear) < 0) go(Rp, ...here(), clear);
    };
    const mill = (loop: SlLoop, ww: number): void => {
      for (const e of loop) {
        if (!more()) return;
        if (e.arc) {
          this.arc3(e.cu, e.cv, e.sweep, e.eu, e.ev, ww, line);
          w = ww;
        } else go(F, e.eu, e.ev, ww);
      }
    };
    const passes = (bottom: number, step: number, per: number): number[] => this.slPasses(C, line, surface, up, bottom, step, per);
    /** 거친 깎기·바닥 다듬질 고리 차례(반지름 rad, 첫 윤곽 시작점에서 셈 — 21과 22의 들어가는 자리가 같게) */
    const plan = (rad: number): { d0: number; outer: SlLoop[]; order: SlLoop[] } | null => {
      const d0 = Math.max(0, rad + Q('Q3'));
      // 49차: 고리 셈의 일 — 사이클 한 번 SL_EVAL_CALL, 프로그램 전체 SL_EVAL_PGM까지
      const w0 = R.work ?? 0;
      const L = slLevels(R, d0, Math.abs(Q('Q2', 1)) * rad, SL_RING_MAX, undefined, Math.max(0, Math.min(SL_EVAL_CALL, SL_EVAL_PGM - this.slEvals)));
      this.slEvals += (R.work ?? 0) - w0;
      if (!L.levels.length) {
        this.w.add(
          L.capped === 'work' ? `${C}: 옆 간격 고리 셈이 한도를 넘어 그리지 않음` : L.capped === 'open' ? `${C}: 옆 간격 고리를 잇지 못해 그리지 않음` : `${C}: 공구가 윤곽보다 커서 그리지 않음`,
          line,
        );
        return null;
      }
      if (L.capped === 'rings') this.guardStop(`${C}: 옆 간격 고리가 ${SL_RING_MAX}개를 넘어 그 안쪽은 그리지 않음`, line);
      else if (L.capped === 'work') this.guardStop(`${C}: 옆 간격 고리 셈이 한도를 넘어 바깥 고리 ${L.levels.length}겹까지만 그림`, line);
      // 50차: 남은 조각을 닫힌 고리로 잇지 못한 단계에서 멈춤(그 안쪽은 깎지 않은 채 남는다 — 49차까지는 알리지 않음)
      else if (L.capped === 'open') this.w.add(`${C}: 옆 간격 고리를 잇지 못해 바깥 고리 ${L.levels.length}겹까지만 그림`, line);
      const lv = L.levels.map((ls, k) => ls.map((l) => (k === 0 && q8 > 0 ? slRound(l, q8, R.eps) : l)));
      const s = cs[0]!.els[0]!;
      return { d0, outer: L.levels[0]!, order: slOrder(lv, [s.su, s.sv], R.eps, flip) };
    };
    /** 고리 시작마다 앞 고리 끝에서 곧게 갈 수 있는지(첫 고리는 들어가는 자리) */
    const plunges = (p: { d0: number; outer: SlLoop[]; order: SlLoop[] }): boolean[] =>
      p.order.map((l, i) => {
        if (i === 0) return true;
        const e = p.order[i - 1]![p.order[i - 1]!.length - 1]!;
        return !slSegmentFree(R, p.outer, p.d0, e.eu, e.ev, l[0]!.su, l[0]!.sv);
      });
    this.feed = fMill;
    switch (n) {
      case 21: {
        const q13 = Math.round(Q('Q13'));
        let rr = this.toolBaseRadius(q13 > 0 ? q13 : this.tool);
        if (rr === undefined) {
          this.w.add(`${C}: 거친 깎기 공구(Q13)의 반지름을 몰라 0으로 셈`, line);
          rr = 0;
        }
        const p = plan(rr);
        if (!p) break;
        const bottom = depth === 0 ? surface : surface + depth + up * Q('Q4');
        const total = Math.abs(bottom - surface);
        if (total <= 1e-9) {
          this.w.add(`${C}: 깊이가 0`, line);
          break;
        }
        const unit = this.displayInch ? 1 / 25.4 : 1;
        const adv = Math.min(7 * unit, total <= 30 * unit ? 0.6 * unit : total / 50);
        const peck = Math.abs(Q('Q10'));
        const pl = plunges(p);
        this.feed = fPlunge;
        p.order.forEach((l, i) => {
          if (!pl[i] || !more()) return;
          const u = l[0]!.su;
          const v = l[0]!.sv;
          toClear();
          go(Rp, u, v);
          go(Rp, u, v, safe);
          const first = this.mb.count;
          let d = surface;
          let guard = 0;
          while (up * (d - bottom) > 1e-9 && guard++ < PECK_MAX) {
            const next = peck > 0 ? (up > 0 ? Math.max(bottom, d - peck) : Math.min(bottom, d + peck)) : bottom;
            if (d !== surface) go(Rp, u, v, d + up * adv);
            go(MOVE_DRILL, u, v, next);
            if (next !== bottom) go(Rp, u, v, safe);
            d = next;
          }
          if (up * (d - bottom) > 1e-9) this.guardStop(`${C}: 쪼기가 ${PECK_MAX}번을 넘어 바닥에 닿기 전에 멈춤`, line);
          go(Rp, u, v, clear);
          const top = [0, 0, 0];
          top[a0] = u;
          top[a1] = v;
          top[a2] = safe;
          const bot = [top[0]!, top[1]!, top[2]!];
          bot[a2] = bottom;
          if (this.mb.count > first && this.holeDrawn(first, bot)) this.pushHoleOut(top, bot, line, 21, first);
        });
        break;
      }
      case 22:
      case 23: {
        if (n === 22) {
          if (Q('Q18') !== 0) this.w.add(`${C}: Q18(앞서 거친 깎기 한 공구)이 남긴 곳만 깎는 것은 그리지 않고 전체를 거친 깎기로 그림`, line);
          if (Q('Q19') > 0) this.w.add(`${C}: Q19(왕복 진입 이송)는 공구 표의 ANGLE을 몰라 곧게 들어가는 것으로 그림`, line);
        }
        const bottom = n === 23 || depth === 0 ? surface + depth : surface + depth + up * Q('Q4');
        if (n === 22 && depth !== 0 && up * (surface - bottom) <= 1e-9) {
          this.w.add(`${C}: 깊이(Q1)가 바닥 여유(Q4)보다 얕아 그리지 않음`, line);
          break;
        }
        const p = plan(r);
        if (!p) break;
        if (n === 22) this.slRoughR = r;
        const pl = plunges(p);
        // 층 하나의 이동(위 한계): 첫 고리로 잇기(들어 올려 옮기면 3)·내려가기 4 + 고리마다 요소 + 앞 고리에서 잇기(곧게 1, 들어 올려 옮기면 3)
        const zs = n === 22 ? passes(bottom, Math.abs(Q('Q10')), p.order.reduce((s, l, i) => s + l.length + (i === 0 ? 0 : pl[i] ? 3 : 1), 4)) : [bottom];
        const first = p.order[0]![0]!;
        toClear();
        go(Rp, first.su, first.sv);
        if (n === 22) go(Rp, first.su, first.sv, safe);
        const link = (l: SlLoop, z: number, lift: boolean): void => {
          const s = l[0]!;
          const [pu, pv] = here();
          if (Math.hypot(s.su - pu, s.sv - pv) <= 1e-9) return;
          if (!lift) {
            go(F, s.su, s.sv, z);
            return;
          }
          go(Rp, pu, pv, safe);
          go(Rp, s.su, s.sv, safe);
          this.feed = fPlunge;
          go(F, s.su, s.sv, z);
          this.feed = fMill;
        };
        for (let j = 0; j < zs.length && more(); j++) {
          const z = zs[j]!;
          if (j > 0) {
            const [pu, pv] = here();
            link(p.order[0]!, zs[j - 1]!, !slSegmentFree(R, p.outer, p.d0, pu, pv, first.su, first.sv));
          }
          this.feed = fPlunge;
          go(F, first.su, first.sv, z);
          this.feed = fMill;
          for (let i = 0; i < p.order.length && more(); i++) {
            if (i > 0) link(p.order[i]!, z, pl[i]!);
            mill(p.order[i]!, z);
          }
        }
        // 물러남: Q208(0이면 Q12, 99999 이상이면 급속)
        const q208 = this.q.get('Q208');
        if (q208 === undefined || q208 >= 99999) go(Rp, ...here(), clear);
        else {
          this.feed = q208 > 0 ? q208 : fMill;
          go(F, ...here(), clear);
        }
        break;
      }
      case 24: {
        if (Q('Q3') === 0) {
          this.w.add(`${C}: 사이클 20에 옆 여유(Q3)가 없어 그리지 않음 — 컨트롤러는 "Tool radius too large" 오류로 멈춤`, line);
          break;
        }
        const q14 = Q('Q14');
        const q438 = Math.round(Q('Q438', -1));
        const rRough = q438 < 0 ? (this.slRoughR ?? 0) : q438 === 0 ? 0 : (this.toolBaseRadius(q438) ?? 0);
        if (q14 + r >= Q('Q3') + rRough - 1e-9) this.w.add(`${C}: Q14 + 공구 반지름이 사이클 20의 Q3 + 거친 깎기 공구 반지름보다 작지 않음`, line);
        const d = Math.max(0, r + q14);
        let loops = slOffset(R, d);
        if (!loops.length) {
          this.w.add(`${C}: 공구가 윤곽보다 커서 그리지 않음`, line);
          break;
        }
        loops = loops.map((l) => slStartLongest(q8 > 0 ? slRound(l, q8, R.eps) : l, R.eps)).map((l) => (flip ? slReverse(l) : l));
        const bottom = surface + depth;
        // 층 하나의 이동(위 한계): 고리마다 요소 + 접근 자리로·내려가기·들어가는 호·나오는 호 4
        const zs = passes(bottom, Math.abs(Q('Q10')), loops.reduce((s, l) => s + l.length + 4, 0));
        const side = flip ? -1 : 1;
        const tolD = Math.max(R.scale, d) * 1e-7;
        const free = (u: number, v: number): boolean => slInside(R, u, v) && !slNear(R, u, v, d - tolD);
        const left = loops.slice();
        while (left.length && more()) {
          // 지금 자리에서 가장 가까운 시작점의 고리부터 하나씩(설명서 286쪽 — 윤곽마다 따로)
          const [hu, hv] = here();
          let bi = 0;
          left.forEach((l, i) => {
            if (Math.hypot(l[0]!.su - hu, l[0]!.sv - hv) < Math.hypot(left[bi]![0]!.su - hu, left[bi]![0]!.sv - hv)) bi = i;
          });
          const l = left.splice(bi, 1)[0]!;
          const s = l[0]!;
          const t = slTanAt(s, 0);
          const nl = [-t[1], t[0]];
          // 접선 접근 호: 반지름은 공구 반지름(없으면 1 mm)에서 가공 면 안에 들 때까지 반씩(네 번까지, 안 되면 곧게)
          let rho = r > 0 ? r : this.displayInch ? 0.04 : 1;
          let ok = false;
          for (let k = 0; k < 5 && !ok; k++, rho /= 2) {
            const cu = s.su + side * rho * nl[0]!;
            const cv = s.sv + side * rho * nl[1]!;
            ok = [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75].every((f) => {
              // 들어오는 호(f < 0)와 나가는 호(f > 0)의 점: 시작점에서 중심 둘레로 f·90°
              const a = Math.atan2(s.sv - cv, s.su - cu) + side * f * (Math.PI / 2);
              return free(cu + rho * Math.cos(a), cv + rho * Math.sin(a));
            });
            if (ok) break;
          }
          const A: [number, number] = ok ? [s.su + side * rho * nl[0]! - rho * t[0], s.sv + side * rho * nl[1]! - rho * t[1]] : [s.su, s.sv];
          const D: [number, number] = ok ? [s.su + side * rho * nl[0]! + rho * t[0], s.sv + side * rho * nl[1]! + rho * t[1]] : [s.su, s.sv];
          const cu = s.su + side * rho * nl[0]!;
          const cv = s.sv + side * rho * nl[1]!;
          toClear();
          go(Rp, A[0], A[1]);
          go(Rp, A[0], A[1], safe);
          for (let j = 0; j < zs.length && more(); j++) {
            const z = zs[j]!;
            const gap = Math.abs(z - (j > 0 ? zs[j - 1]! : surface));
            const zh = ok ? z + up * Math.min(setup / 25, gap) : z;
            if (j > 0 && ok) go(F, A[0], A[1]);
            this.feed = fPlunge;
            go(F, A[0], A[1], zh);
            this.feed = fMill;
            if (ok) {
              this.arc3(cu, cv, side * (Math.PI / 2), s.su, s.sv, z, line);
              w = z;
            }
            mill(l, z);
            if (ok) {
              this.arc3(cu, cv, side * (Math.PI / 2), D[0], D[1], zh, line);
              w = zh;
            }
          }
          go(Rp, ...here(), clear);
        }
        break;
      }
    }
    if (hardStop) this.guardStop(`${C}: 이동이 ${SL_MOVE_MAX}개를 넘어 그 뒤는 그리지 않음`, line);
    this.feed = saveFeed;
    this.known = 7;
  }

  /**
   * 사이클 25 윤곽 트레인(49차 — TNC 640 가공 사이클 설명서 34059x-17 9.10절 292~295쪽, 사이클 270은 9.9절 290~291쪽,
   * 진입을 되풀이하는 차례는 같은 장 9.12절 302쪽 사이클 276의 "Cycle sequence" — 276은 25에 공구 축 좌표를 더한 것):
   * - 사이클 14의 첫 윤곽 LBL만 쓰고(293쪽) 열린 윤곽은 닫지 않는다. 사이클 20은 쓰지 않는다(293쪽 — Q1·Q3·Q5·Q7·Q10·Q11·Q12·Q15는 이 사이클 값)
   * - 공구 중심: 윤곽 부프로그램의 RL·RR 쪽(사이클 270이 있으면 Q391 — 290쪽)으로 공구 반지름 + Q3, R0이면 윤곽 위.
   *   윤곽을 깎아 들어가지 않게(292쪽) 공구가 들어가지 못하는 곳은 빼고 그린다(sl.ts slTrain)
   * - 깊이: 윗면 Q5에서 Q10씩 Q5 + Q1까지(Q1 = 0이면 실행하지 않음 — 293쪽). 층마다 Q15 = +1 하향·-1 상향(M3 공구가 진행 방향 왼쪽이면 하향),
   *   한 축 대칭이어도 하향·상향은 그대로(292쪽). Q15 = 0이면 층마다 번갈아 왕복하고 끝과 시작에서 내려간다(302쪽), 아니면 안전 높이로 올라
   *   시작점으로 돌아가 다음 층(302쪽)
   * - 접근·이탈(사이클 270 Q390 — 290~291쪽): 1 접선 원호(반지름 Q392·중심각 Q393), 2 접선 직선(Q394), 3 수직(Q394), 0·4 없음. 접근 시작점에서 내려간다(302쪽)
   * - 정해 그린 것: 사이클 25에는 안전 거리(Q6)가 없어 안전 높이 Q7에서 Q11로 내려간다. Q15 = 0의 첫 층은 하향 쪽. R0이면 Q15는 프로그램 차례로.
   *   끝나면 공구 축으로 Q7(평면 자리는 그대로 — 293쪽 posAfterContPocket)
   * 50차 사이클 276 3D 윤곽 트레인(9.12절 302~306쪽): 25와 같은 길에 윤곽 부프로그램의 공구 축 좌표를 더한다("also processes tool axis coordinates").
   * Q5가 없고 Q1 = 0이면 윤곽의 공구 축 좌표 그대로 한 번(302쪽 "without infeed", 304쪽 "DEPTH = 0 … uses the tool axis coordinates"),
   * Q1 ≠ 0이면 그 좌표에서 Q10씩 Q1까지 내려가며 되풀이한다(기준면이 설명서에 없어 정함 — 알림). 공구 중심 경로의 점마다 윤곽 위 가장 가까운 자리의
   * 공구 축 좌표를 쓴다(직선은 곧게, 원호는 나선). 270을 앞에 두기를 권하지만 없어도 그린다(303쪽).
   * 50차 Q18·Q446~Q448(25는 295쪽, 276은 305~306쪽 — "only rough-out the portion that could not be machined with the coarse roughing tool"):
   * Q18 공구의 반지름(공구 표 → TOOL DEF)을 알고 보정 쪽이 있으면 그 공구가 남긴 두께가 Q446보다 두꺼운 곳만, 앞뒤로 Q448 늘이고 사이가 Q447 이하면
   * 이어 깎는다(sl.ts slResidual — 남은 두께의 셈은 설명서에 없어 정함, 알림). 옆에서 들어갈 수 없는 곳의 왕복 진입은 곧게 내려감으로 그린다.
   * 반지름을 모르거나 R0이면 예전처럼 전체를 그리고 알린다
   */
  private slTrainCycle(line: number, n = 25): void {
    const C = `CYCL DEF ${n}`;
    const three = n === 276;
    const labels = this.slLabels;
    if (!labels?.length) {
      this.w.add(`${C}: 앞에 CYCL DEF 14(윤곽)가 없어 그리지 않음`, line);
      return;
    }
    const Q = (k: string, d = 0): number => this.q.get(k) ?? d;
    const depth = Q('Q1');
    if (depth === 0 && !three) {
      this.w.add(`${C}: 깊이(Q1)가 0이라 그리지 않음`, line);
      return;
    }
    if (labels.length > 1) this.w.add(`${C}: 윤곽 LBL이 여럿이라 첫 LBL ${labels[0]}만 씀`, line);
    const cs = this.slCapture(labels.slice(0, 1), line, true, three);
    if (!cs?.length) return;
    const contour = cs[0]!;
    if (three && depth !== 0) this.w.add(`${C}: 깊이(Q1)는 윤곽 부프로그램의 공구 축 좌표에서부터 셈함(설명서에 기준면이 없어 정함)`, line);
    let side = contour.comp === 1 ? 1 : contour.comp === 2 ? -1 : 0;
    if (this.ct270) {
      if (contour.comp) this.w.add(`${C}: 사이클 270이 있어 윤곽 부프로그램의 RL·RR 대신 Q391로 그림`, line);
      const q391 = Math.round(Q('Q391'));
      side = q391 === 1 ? 1 : q391 === 2 ? -1 : 0;
    } else if (!side) this.w.add(`${C}: 윤곽에 RL·RR이 없어 공구 중심이 윤곽 위를 감(하향·상향 Q15는 프로그램 차례로)`, line);
    let r = this.toolRadius();
    if (r === undefined) {
      if (side) this.w.add(`${C}: 공구 반지름을 몰라(TOOL DEF R 없음) 반지름 0으로 그림`, line);
      r = 0;
    }
    // 50차: Q18(앞서 거친 깎기 한 공구 — 295·305쪽)의 반지름을 알고 보정 쪽이 있으면 남은 부분만(아래 slResidual), 아니면 예전처럼 전체를 그리고 알림
    const q18 = Math.round(Q('Q18'));
    const r18 = q18 > 0 && side ? this.toolBaseRadius(q18) : undefined;
    if (Q('Q18') !== 0 && r18 === undefined) this.w.add(`${C}: Q18(앞서 거친 깎기 한 공구)이 남긴 곳만 깎는 것은 그리지 않고 윤곽 전체를 그림`, line);
    const T = slTrain(contour.els, Math.max(0, r + Q('Q3')), side);
    if (!T.runs.length) {
      this.w.add(`${C}: 공구가 윤곽보다 커서 그리지 않음`, line);
      return;
    }
    if (T.cut) this.w.add(`${C}: 공구가 커서 윤곽 일부는 깎지 않음(윤곽을 깎아 들어가지 않게)`, line);
    let runs = T.runs;
    if (r18 !== undefined) {
      // 남은 두께 > Q446인 곳만, 앞뒤로 Q448 늘이고 사이가 Q447 이하면 이어서
      const res = slResidual(contour.els, T.runs, side, Math.max(0, r18 + Q('Q3')), Math.max(0, Q('Q446')), Math.max(0, Q('Q447')), Math.max(0, Q('Q448')));
      if (!res) this.w.add(`${C}: Q18(앞서 거친 깎기 한 공구)이 남긴 곳만 깎는 것은 그리지 않고 윤곽 전체를 그림`, line);
      else if (!res.length) {
        this.w.add(`${C}: Q18(앞서 거친 깎기 한 공구)이 남긴 곳이 없어 그리지 않음`, line);
        return;
      } else {
        this.w.add(`${C}: Q18(앞서 거친 깎기 한 공구)이 남긴 곳만 그림(남은 두께는 그 공구 반지름으로 셈해 정함)`, line);
        runs = res;
      }
    }
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const up = depth > 0 ? -1 : 1;
    // 276은 층을 윤곽의 공구 축 좌표에 더하는 값(0에서 Q1까지)으로 센다
    const surface = three ? 0 : Q('Q5') + this.shift[a2]!;
    const bottom = surface + depth;
    // 50차: 공구 중심 경로 점(u, v)의 공구 축 좌표 — 25는 층 높이 그대로, 276은 윤곽 위 가장 가까운 자리의 좌표 + 층(앞 자리 둘레를 먼저 본다)
    const p3 = three ? contour.path3 : undefined;
    const dOff = side ? Math.max(0, r + Q('Q3')) : 0;
    let size = 0;
    for (const e of contour.els) size = Math.max(size, Math.abs(e.su), Math.abs(e.sv), Math.abs(e.eu), Math.abs(e.ev));
    const zTol = (size + dOff + 1) * 1e-6;
    // 윤곽 위 자리(요소 번호 + 비율)를 도는 방향으로만 나아가게 고른다 — 닫힌 윤곽의 끝이 시작점과 겹쳐도(나선 등) 지나온 쪽 높이를 쓴다
    let hint = 0;
    let pos = -Infinity;
    let fwdNow = true;
    const W = (u: number, v: number, o: number): number => {
      if (!p3?.els.length) return o;
      const m = p3.els.length;
      const pick = (from: number, to: number): { i: number; t: number; key: number } | null => {
        let best: { i: number; t: number; key: number } | null = null;
        for (let i = Math.max(0, from); i < Math.min(m, to); i++) {
          const b = slNearestIn(p3.els, u, v, i, i + 1);
          if (!(b.d <= dOff + zTol)) continue;
          const key = i + b.t;
          if (fwdNow ? key < pos - 1e-9 : key > pos + 1e-9) continue;
          if (!best || (fwdNow ? key < best.key : key > best.key)) best = { i, t: b.t, key };
        }
        return best;
      };
      const b = (fwdNow ? pick(hint - 2, hint + 48) : pick(hint - 47, hint + 3)) ?? pick(0, m) ?? (() => {
        const n = slNearestIn(p3.els, u, v, 0, m);
        return { i: n.i, t: n.t, key: n.i + n.t };
      })();
      hint = b.i;
      pos = b.key;
      return p3.zs[b.i]! + (p3.ze[b.i]! - p3.zs[b.i]!) * b.t + o;
    };
    let w = this.pos[a2]!;
    const q7 = this.q.get('Q7');
    let clear: number;
    if (q7 === undefined) {
      this.w.add(`${C}: 안전 높이(Q7)가 없어 지금 공구 높이로 셈`, line);
      clear = three || up * (w - surface) < 0 ? w : surface;
    } else clear = q7 + this.shift[a2]!;
    const fPlunge = Q('Q11', this.feed || this.autoFeed);
    const fMill = Q('Q12', this.feed || this.autoFeed);
    const saveFeed = this.feed;
    const loop = this.blockLoop();
    const callStart = this.mb.count;
    let hardStop = false;
    const more = (): boolean => {
      if (!loop()) return false;
      if (this.mb.count - callStart < SL_MOVE_MAX) return true;
      hardStop = true;
      return false;
    };
    const F = MOVE_FEED;
    const Rp = MOVE_RAPID;
    const here = (): [number, number] => [this.pos[a0]!, this.pos[a1]!];
    const go = (kind: number, u: number, v: number, ww = w): void => {
      this.go3(kind, u, v, ww, line);
      w = ww;
    };
    const arc = (cu: number, cv: number, sweep: number, eu: number, ev: number): void => {
      this.arc3(cu, cv, sweep, eu, ev, w, line);
    };
    const toClear = (): void => {
      if (up * (w - clear) < 0) go(Rp, ...here(), clear);
    };
    const mill = (l: SlLoop, z: number): void => {
      for (const e of l) {
        if (!more()) return;
        const ww = W(e.eu, e.ev, z);
        if (e.arc) {
          this.arc3(e.cu, e.cv, e.sweep, e.eu, e.ev, ww, line);
          w = ww;
        } else go(F, e.eu, e.ev, ww);
      }
    };
    // 하향이 프로그램 차례인지(공구가 진행 방향 왼쪽 — RL). 한 축 대칭이면 화면에서 반대가 되므로 거꾸로 돌려 하향·상향을 지킨다
    const q15 = Math.round(Q('Q15', 1));
    const climbFwd = (side > 0) !== this.cycleMirrored();
    const firstFwd = side === 0 ? true : q15 < 0 ? !climbFwd : climbFwd;
    const fwdRuns = runs;
    const backRuns = runs
      .slice()
      .reverse()
      .map((l) => slReverse(l));
    // 접근·이탈(사이클 270)
    let kind = this.ct270 ? Math.round(Q('Q390')) : 0;
    if (kind >= 1 && kind <= 3 && !side) {
      this.w.add(`${C}: 보정 없이(R0) 접근·이탈(Q390)은 그리지 않음`, line);
      kind = 0;
    }
    const rho = Q('Q392');
    const beta = (Q('Q393') * Math.PI) / 180;
    const dist = Q('Q394');
    if ((kind === 1 && !(rho > 0 && beta > 0)) || ((kind === 2 || kind === 3) && !(dist > 0))) kind = 0;
    /** 접근 시작점과 접근 그리기(fwd = 프로그램 차례로 도는지 — 공구가 진행 방향의 어느 쪽에 비켜 있는지가 바뀐다) */
    const rot = (pu: number, pv: number, cu: number, cv: number, a: number): [number, number] => [cu + (pu - cu) * Math.cos(a) - (pv - cv) * Math.sin(a), cv + (pu - cu) * Math.sin(a) + (pv - cv) * Math.cos(a)];
    const ends = (runs: SlLoop[], fwd: boolean) => {
      // 비킨 쪽(윤곽에서 먼 쪽): 진행 방향 왼쪽이면 +1
      const fs = side > 0 === fwd ? 1 : -1;
      const s = runs[0]![0]!;
      const t = slTanAt(s, 0);
      const last = runs[runs.length - 1]!;
      const e = last[last.length - 1]!;
      const te = slTanAt(e, 1);
      let A: [number, number] = [s.su, s.sv];
      let D: [number, number] = [e.eu, e.ev];
      let into = (): void => {};
      let out = (): void => {};
      if (kind === 1) {
        const cu = s.su - fs * rho * t[1];
        const cv = s.sv + fs * rho * t[0];
        A = rot(s.su, s.sv, cu, cv, -fs * beta);
        into = () => arc(cu, cv, fs * beta, s.su, s.sv);
        const du = e.eu - fs * rho * te[1];
        const dv = e.ev + fs * rho * te[0];
        D = rot(e.eu, e.ev, du, dv, fs * beta);
        out = () => arc(du, dv, fs * beta, D[0], D[1]);
      } else if (kind === 2) {
        A = [s.su - dist * t[0], s.sv - dist * t[1]];
        into = () => go(F, s.su, s.sv);
        D = [e.eu + dist * te[0], e.ev + dist * te[1]];
        out = () => go(F, D[0], D[1]);
      } else if (kind === 3) {
        A = [s.su - fs * dist * t[1], s.sv + fs * dist * t[0]];
        into = () => go(F, s.su, s.sv);
        D = [e.eu - fs * dist * te[1], e.ev + fs * dist * te[0]];
        out = () => go(F, D[0], D[1]);
      }
      return { A, into, out };
    };
    /** 한 층: 들어가는 자리에서 z로 내려가(fromClear면 안전 높이에서 옮겨 와서) 고리 조각들을 차례로, 조각 사이는 올라 옮긴다 */
    const pass = (runs: SlLoop[], fwd: boolean, z: number, fromClear: boolean, approach: boolean, depart: boolean): void => {
      const E = ends(runs, fwd);
      // 276: 윤곽 위 자리를 이 층의 도는 방향으로 새로 센다(거꾸로 도는 층은 윤곽 끝에서)
      fwdNow = fwd;
      pos = fwd ? -Infinity : Infinity;
      if (!fwd) hint = p3 ? p3.els.length - 1 : 0;
      else hint = 0;
      runs.forEach((l, k) => {
        if (!more()) return;
        const s = l[0]!;
        const P: [number, number] = k === 0 && approach ? E.A : [s.su, s.sv];
        if (k > 0 || fromClear) {
          toClear();
          go(Rp, P[0], P[1]);
        }
        this.feed = fPlunge;
        go(F, P[0], P[1], W(s.su, s.sv, z));
        this.feed = fMill;
        if (k === 0 && approach) E.into();
        mill(l, z);
        if (k < runs.length - 1) toClear();
      });
      if (depart && more()) E.out();
    };
    // 층 하나의 이동(위 한계): 조각 요소 + 올라 옮겨 내려가기 4씩 + 접근·이탈·물러나기 4
    const per = runs.reduce((s, l) => s + l.length + 4, 4);
    const zs = this.slPasses(C, line, surface, up, bottom, Math.abs(Q('Q10')), per);
    this.feed = fMill;
    toClear();
    for (let j = 0; j < zs.length && more(); j++) {
      const z = zs[j]!;
      if (q15 === 0) {
        // 왕복: 층마다 방향을 바꾸고 끝 자리에서 그대로 내려간다(접근은 처음, 이탈은 마지막에만)
        const fwd = j % 2 === 0 ? firstFwd : !firstFwd;
        pass(fwd ? fwdRuns : backRuns, fwd, z, j === 0, j === 0 && kind > 0, j === zs.length - 1 && kind > 0);
      } else {
        pass(firstFwd ? fwdRuns : backRuns, firstFwd, z, true, kind > 0, kind > 0);
        go(Rp, ...here(), clear);
      }
    }
    go(Rp, ...here(), clear);
    if (hardStop) this.guardStop(`${C}: 이동이 ${SL_MOVE_MAX}개를 넘어 그 뒤는 그리지 않음`, line);
    this.feed = saveFeed;
    this.known = 7;
  }

  /**
   * 50차 사이클 275 트로코이드 홈(TNC 640 가공 사이클 설명서 34059x-17 9.11절 296~301쪽, DIN/ISO G275):
   * - 사이클 14의 첫 윤곽 LBL이 홈 가운데 선(298쪽 "Define the center line of the slot", 윤곽 부프로그램은 하나만). 끝이 시작점이면 닫힌 홈, 아니면 열린 홈(297쪽).
   *   사이클 20은 쓰지 않는다(298쪽). Q215 가공(0 거친 깎기 + 다듬질·1 거친 깎기만·2 다듬질만), Q219 홈 너비, Q368 옆 여유, Q436 한 바퀴에 나아감,
   *   Q207 밀링 이송, Q351 하향 +1(0도 하향)·상향 -1, Q201 깊이(0이면 실행하지 않음 — 298쪽), Q202 절입, Q206 들어가기 이송, Q338 다듬질 절입(0이면 한 번),
   *   Q385 다듬질 이송, Q200 안전 거리, Q203 윗면, Q204 2차 안전 거리, Q366 들어가기(0 곧게·2 왕복 — 공구 표 ANGLE), Q369 바닥 여유(299~301쪽)
   * - 거친 깎기(297쪽 1~4): 시작점에서 절입 깊이로 들어가 원 운동으로 윤곽 끝까지 — 원을 돌며 한 바퀴에 Q436씩 가공 방향(프로그램 차례)으로 나아간다.
   *   끝에서 안전 높이로 올라 시작점으로 돌아가 다음 깊이. 너비 = 공구 지름이면 긴 구멍(가운데 선을 곧게 — 299쪽), 너비가 공구 지름의 두 배를 넘으면
   *   거친 깎기는 하지 않는다(299쪽 "Maximum slot width for roughing: Twice the tool diameter").
   * - 옆면 다듬질(297쪽 5): 옆 여유가 있으면 홈 벽을 Q338씩(0이면 한 번) — 시작점에서 벽으로 접선으로 들어가 하향·상향대로. 바닥 다듬질은 바닥 여유가 있을 때만(299쪽)
   * - 정해 그린 것(설명서에 자세히 없음 — 알림): 원 운동은 반지름 (너비 − 2 × 옆 여유)/2 − 공구 반지름의 원을 가운데 선의 접선·법선 틀에서
   *   한 바퀴 32토막 직선으로, 하향(M3)이면 반시계(한 축 대칭이면 거꾸로 돌려 하향을 지킴). 가운데 선에서 원으로 곧게 나가 처음 자리에서 한 바퀴,
   *   나아가며 길이/Q436 바퀴, 끝 자리에서 한 바퀴 돈 뒤 가운데로.
   *   바닥 다듬질은 바닥에서 같은 원 운동 한 번(Q385). 옆면 다듬질은 가운데 선에서 너비/2 − 공구 반지름 떨어진 벽 길(열린 홈은 두 끝을 반원으로 이은
   *   한 바퀴, 닫힌 홈은 두 바퀴)을 시작점에서 반원 호로 들어가 돌고 시작점으로 곧게 돌아온다. 왕복 들어가기는 공구 표 ANGLE을 몰라 곧게.
   *   층 사이·돌아가기는 안전 거리 Q200, 처음과 끝은 2차 안전 거리 Q204. 열린 홈은 APPR 시작점 대신 윤곽 첫 점에서 내려간다(APPR는 끝점까지 직선)
   */
  private trochoidSlot(line: number): void {
    const C = 'CYCL DEF 275';
    const labels = this.slLabels;
    if (!labels?.length) {
      this.w.add(`${C}: 앞에 CYCL DEF 14(윤곽)가 없어 그리지 않음`, line);
      return;
    }
    const Q = (k: string, d = 0): number => this.q.get(k) ?? d;
    const depth = Q('Q201');
    if (depth === 0) {
      this.w.add(`${C}: 깊이(Q201)가 0이라 그리지 않음`, line);
      return;
    }
    if (labels.length > 1) this.w.add(`${C}: 윤곽 LBL이 여럿이라 첫 LBL ${labels[0]}만 씀`, line);
    const cs = this.slCapture(labels.slice(0, 1), line, true);
    if (!cs?.length) return;
    const path = cs[0]!.els.filter((e) => slElLen(e) > 1e-12);
    if (!path.length) return;
    let r = this.toolRadius();
    if (r === undefined) {
      this.w.add(`${C}: 공구 반지름을 몰라(TOOL DEF R 없음) 반지름 0으로 그림`, line);
      r = 0;
    }
    const width = Q('Q219');
    if (!(width > 0) || width < 2 * r - 1e-9) {
      this.w.add(`${C}: 홈 너비(Q219)가 없거나 공구보다 좁아 그리지 않음`, line);
      return;
    }
    const op = Math.round(Q('Q215'));
    // 440차: 측면 여유 Q368·바닥 여유 Q369가 음수면 경고 없이 0이었다 — 그림은 그대로(0으로 읽음) 두고 436차 포켓·홈·보스 사이클 꼴로 알림
    const sideQ = Q('Q368');
    const floorQ = Q('Q369');
    if (sideQ < 0) this.w.add(`${C}: 측면 여유 Q368이 음수(${Math.round(sideQ * 1000) / 1000})여서 0으로 읽음`, line);
    if (floorQ < 0) this.w.add(`${C}: 바닥 여유 Q369가 음수(${Math.round(floorQ * 1000) / 1000})여서 0으로 읽음`, line);
    const sideAllow = Math.max(0, sideQ);
    const floorAllow = Math.max(0, floorQ);
    const finSide = (op === 0 || op === 2) && sideAllow > 0;
    const finFloor = (op === 0 || op === 2) && floorAllow > 0;
    let rough = op !== 2;
    if (!rough && !finSide && !finFloor) {
      this.w.add(`${C}: 다듬질 여유(Q368·Q369)가 없어 그리지 않음`, line);
      return;
    }
    // 거친 깎기 원 반지름(옆 여유를 남김 — 여유 때문에 공구보다 좁으면 긴 구멍처럼 가운데 선만)
    const rho = Math.max(0, width / 2 - sideAllow - r);
    const adv = Q('Q436');
    if (rough && width > 4 * r + 1e-9) {
      this.w.add(`${C}: 홈 너비(Q219)가 공구 지름의 두 배를 넘어 거친 깎기는 그리지 않음`, line);
      rough = false;
    }
    if (rough && rho > 1e-9 && !(adv > 0)) {
      this.w.add(`${C}: 한 바퀴에 나아감(Q436)이 0이라 거친 깎기는 그리지 않음`, line);
      rough = false;
    }
    if (!rough && !finSide && !finFloor) return;
    if (Math.round(Q('Q366')) === 2) this.w.add(`${C}: 왕복 들어가기(Q366 = 2)는 공구 표 ANGLE을 몰라 곧게 내려감`, line);
    this.w.add(`${C}: 원 운동(트로코이드)의 반지름·나눔과 벽 다듬질의 들어가기·나가기는 설명서에 자세히 없어 정해 그림`, line);
    const [a0, a1, a2] = PLANE_AXES[this.plane]!;
    const up = depth > 0 ? -1 : 1;
    const surface = Q('Q203') + this.shift[a2]!;
    const bottom = surface + depth;
    const setup = Math.abs(Q('Q200', 2));
    const clear1 = surface + up * setup;
    const clear2 = surface + up * Math.max(setup, Math.abs(Q('Q204')));
    const auto = this.feed || this.autoFeed;
    const fPlunge = Q('Q206', auto);
    const fMill = Q('Q207', auto);
    const fFin = Q('Q385', fMill);
    const saveFeed = this.feed;
    const loop = this.blockLoop();
    const callStart = this.mb.count;
    let hardStop = false;
    const more = (): boolean => {
      if (!loop()) return false;
      if (this.mb.count - callStart < SL_MOVE_MAX) return true;
      hardStop = true;
      return false;
    };
    const F = MOVE_FEED;
    const Rp = MOVE_RAPID;
    let w = this.pos[a2]!;
    const here = (): [number, number] => [this.pos[a0]!, this.pos[a1]!];
    const go = (kind: number, u: number, v: number, ww = w): void => {
      this.go3(kind, u, v, ww, line);
      w = ww;
    };
    // 가운데 선: 길이 s의 점과 접선(앞 자리부터 찾음)
    const lens = path.map(slElLen);
    const total = lens.reduce((a, b) => a + b, 0);
    let k0 = 0;
    let s0 = 0;
    const center = (s: number): { p: [number, number]; t: [number, number] } => {
      if (s < s0) {
        k0 = 0;
        s0 = 0;
      }
      while (k0 < path.length - 1 && s - s0 > lens[k0]!) {
        s0 += lens[k0]!;
        k0++;
      }
      const f = Math.max(0, Math.min(1, (s - s0) / lens[k0]!));
      return { p: slAt(path[k0]!, f), t: slTanAt(path[k0]!, f) };
    };
    const S = center(0).p;
    const first = path[0]!;
    const last = path[path.length - 1]!;
    const closed = Math.hypot(last.eu - first.su, last.ev - first.sv) <= Math.max(this.tol, 1e-9);
    // 하향(Q351 = +1, 0도 하향 — 299쪽)은 M3 공구가 원을 반시계로(재료가 진행 방향 오른쪽). 한 축 대칭이면 화면에서 반대가 되므로 거꾸로
    const climb = Math.round(Q('Q351', 1)) >= 0;
    const ccw = climb !== this.cycleMirrored();
    const SEG = 32;
    /** 시작점 위로 옮겨 z까지 들어간다(처음이면 2차 안전 거리에서) */
    const enter = (z: number, firstTime: boolean): void => {
      const h = firstTime ? clear2 : clear1;
      if (up * (w - h) < 0) go(Rp, ...here(), h);
      go(Rp, S[0], S[1]);
      if (up * (w - clear1) > 0) go(Rp, S[0], S[1], clear1);
      this.feed = fPlunge;
      go(F, S[0], S[1], z);
    };
    /** 원 운동 한 번(가운데 선 시작 → 끝, 끝에서 한 바퀴 더) 또는 긴 구멍이면 가운데 선 */
    const troch = (z: number, feed: number): void => {
      this.feed = feed;
      if (!(rho > 1e-9) || !(adv > 0)) {
        for (const e of path) {
          if (!more()) return;
          if (e.arc) {
            this.arc3(e.cu, e.cv, e.sweep, e.eu, e.ev, z, line);
            w = z;
          } else go(F, e.eu, e.ev, z);
        }
        return;
      }
      // 처음 자리에서 한 바퀴, 나아가며 total/adv 바퀴, 끝 자리에서 한 바퀴
      const theta = TAU * (total / adv + 2);
      const n = Math.max(SEG, Math.ceil((theta / TAU) * SEG));
      const dir = ccw ? 1 : -1;
      const th0 = -dir * (Math.PI / 2);
      k0 = 0;
      s0 = 0;
      for (let i = 0; i <= n; i++) {
        if (!more()) return;
        const th = (theta * i) / n;
        const c = center(Math.max(0, Math.min(total, (th / TAU - 1) * adv)));
        const a = th0 + dir * th;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        go(F, c.p[0] + rho * (ca * c.t[0] - sa * c.t[1]), c.p[1] + rho * (ca * c.t[1] + sa * c.t[0]), z);
      }
      const e = center(total).p;
      if (more()) go(F, e[0], e[1], z);
    };
    // 거친 깎기: 층마다 시작점에서 들어가 끝까지, 안전 거리로 올라 시작점으로
    let firstTime = true;
    if (rough) {
      const roughBottom = bottom + up * floorAllow;
      const per = (rho > 1e-9 ? Math.ceil((total / adv + 2) * SEG) : path.length) + 8;
      for (const z of this.slPasses(C, line, surface, up, roughBottom, Math.abs(Q('Q202')), per)) {
        if (!more()) break;
        enter(z, firstTime);
        firstTime = false;
        troch(z, fMill);
        go(Rp, ...here(), clear1);
      }
    }
    // 바닥 다듬질: 바닥에서 원 운동 한 번(Q385)
    if (finFloor && more()) {
      enter(bottom, firstTime);
      firstTime = false;
      troch(bottom, fFin);
      go(Rp, ...here(), clear1);
    }
    // 옆면 다듬질: 벽 길(공구 중심) — 열린 홈은 두 끝을 반원으로 이은 한 바퀴, 닫힌 홈은 양쪽 벽 두 바퀴. 하향이면 벽이 진행 방향 오른쪽(반시계)
    if (finSide && more()) {
      const dw = width / 2 - r;
      const flat = (runs: SlLoop[]): SlLoop => runs.flat();
      let loops: SlLoop[];
      if (!(dw > 1e-9)) loops = [path];
      else {
        const right = flat(slTrain(path, dw, -1).runs);
        const left = flat(slTrain(path, dw, 1).runs);
        if (closed) loops = [right, slReverse(left)].filter((l) => l.length);
        else if (!right.length || !left.length) loops = [];
        else {
          // 끝 반원(오른쪽 벽 끝 → 왼쪽 벽 끝)과 처음 반원(왼쪽 벽 시작 → 오른쪽 벽 시작), 가운데는 가운데 선 끝·시작
          const re = right[right.length - 1]!;
          const ls = slReverse(left);
          const lsEnd = ls[ls.length - 1]!;
          const capE = { arc: true, su: re.eu, sv: re.ev, eu: ls[0]!.su, ev: ls[0]!.sv, cu: last.eu, cv: last.ev, sweep: Math.PI };
          const capS = { arc: true, su: lsEnd.eu, sv: lsEnd.ev, eu: right[0]!.su, ev: right[0]!.sv, cu: first.su, cv: first.sv, sweep: Math.PI };
          loops = [[...right, capE, ...ls, capS]];
        }
      }
      if (!ccw) loops = loops.map((l) => slReverse(l));
      if (!loops.length) this.w.add(`${C}: 공구가 커서 홈 벽 다듬질은 그리지 않음`, line);
      const fq = Math.abs(Q('Q338'));
      const per = loops.reduce((s, l) => s + l.length + 6, 4);
      for (const z of loops.length ? this.slPasses(C, line, surface, up, bottom, fq, per) : []) {
        if (!more()) break;
        enter(z, firstTime);
        firstTime = false;
        for (const l of loops) {
          if (!more()) break;
          // 시작점에서 벽 시작점으로 반원 호(끝 접선이 벽 진행 방향)
          const p0 = l[0]!;
          this.feed = fFin;
          const mu = (S[0] + p0.su) / 2;
          const mv = (S[1] + p0.sv) / 2;
          if (Math.hypot(p0.su - S[0], p0.sv - S[1]) > 1e-9) {
            this.arc3(mu, mv, ccw ? Math.PI : -Math.PI, p0.su, p0.sv, z, line);
            w = z;
          }
          for (const e of l) {
            if (!more()) break;
            if (e.arc) {
              this.arc3(e.cu, e.cv, e.sweep, e.eu, e.ev, z, line);
              w = z;
            } else go(F, e.eu, e.ev, z);
          }
          if (more()) go(F, S[0], S[1], z);
        }
        go(Rp, ...here(), clear1);
      }
    }
    go(Rp, ...here(), clear2);
    if (hardStop) this.guardStop(`${C}: 이동이 ${SL_MOVE_MAX}개를 넘어 그 뒤는 그리지 않음`, line);
    this.feed = saveFeed;
    this.known = 7;
  }

  /** 630차: 끝난 상태에서 처음부터 한 번 더(emitter.ts rewind) */
  again(): void {
    if (this.blocks > this.maxBlocks || this.mb.full()) return;
    this.rewind(this.o.initialPosition);
    this.pc = 0;
    this.ended = this.isoSeenStart = false;
    this.stack = [];
    this.sectionReps.clear();
    this.maxBlocks += this.blocks;
    this.run();
  }

  finish(): NcProgram {
    const prog = this.build({ name: this.o.name ?? (this.name || 'Heidenhain'), format: 'heidenhain', dialect: 'heidenhain', blocks: this.blocks, stock: this.stock });
    if (this.log) prog.steps = this.log.done();
    if (this.o.carry) this.o.carry.end = this.leave();
    return prog;
  }

}

function indexOutsideQuotes(s: string, ch: string): number {
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') q = !q;
    else if (c === ch && !q) return i;
  }
  return -1;
}

/** 윤곽 부프로그램(SL 사이클)에서 읽는 블록(경로 요소·모서리·Q 계산) — 48차 */
const SL_CAP_WORDS = new Set(['L', 'C', 'CR', 'CT', 'CTP', 'CC', 'LP', 'CP', 'FPOL', 'FL', 'FLT', 'FC', 'FCT', 'FSELECT', 'RND', 'CHF', 'FN']);
/** 568차: APPR 뒤 첫 윤곽 요소를 미리 읽을 때 실행하는 블록(앞 방향이 있어야 하는 CT·FLT·FCT는 뺀다)과 볼 블록 수 */
const APPR_NEXT = new Set(['L', 'C', 'CR', 'CC', 'LP', 'CP', 'FPOL', 'FL', 'FC']);
const APPR_LOOK = 20;
/** 윤곽 부프로그램에서 읽는 좌표 변환 사이클(49차): 7 원점 이동·8 대칭·10 회전·11 배율·26 축별 배율 */
const SL_CAP_XF = new Set([7, 8, 10, 11, 26]);

/** 사이클 14의 표지 낱말(CONTOUR LABEL1 /2 /3·KONTURLABEL1 /2·DIN/ISO G37 P01 1 P02 2를 옮긴 1 /2)에서 표지 번호 */
function slLabelWords(T: readonly string[]): string[] {
  return [...T.join(' ').matchAll(/\d+/g)].map((m) => String(+m[0]));
}

function tokenize(text: string): string[] {
  const out: string[] = [];
  const re = /"[^"]*"|\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m[0]);
  // "Q1 = 5" 꼴을 한 낱말로 붙이지는 않는다(qAssign은 글 전체를 본다)
  return out;
}

/** 572차: 공간각 A → B → C(기계 고정 축 둘레 차례) */
function spatial(a: number[]): Affine {
  return composeAffine(composeAffine(rotAxis(2, a[2]!), rotAxis(1, a[1]!)), rotAxis(0, a[0]!));
}

function cross(a: number[], b: number[]): number[] {
  return [0, 1, 2].map((i) => a[(i + 1) % 3]! * b[(i + 2) % 3]! - a[(i + 2) % 3]! * b[(i + 1) % 3]!);
}

/** 572차: X축 쪽 u와 법선 n의 평면(길이는 상관없음) — 서지 않으면 null */
function planeAxes(u: number[], n: number[]): Affine | null {
  const unit = (q: number[]): number[] => q.map((v) => v / Math.hypot(...q));
  const z = unit(n);
  const y = unit(cross(z, u));
  const x = cross(y, z);
  const m = [0, 1, 2].flatMap((i) => [x[i]!, y[i]!, z[i]!]);
  return m.every(Number.isFinite) ? affine(m, [0, 0, 0]) : null;
}

/** 'R+5', 'S3000' 꼴에서 글자 뒤 값 */
function findWord(T: string[], letter: string): string | undefined {
  const re = new RegExp(`^${letter}([+-]?(?:[\\d.]+|Q[LRS]?\\d+))$`, 'i');
  for (const w of T) {
    const m = re.exec(w);
    if (m) return m[1];
  }
  return undefined;
}

/** Heidenhain 평문을 해석한다 */
export function parseHeidenhain(input: Uint8Array | ArrayBuffer | string | NcSource, opts: HeidenhainOptions = {}): NcProgram {
  const src = isSource(input) ? input : makeSource(input);
  const r = new HRunner(src, opts);
  r.run();
  if (opts.again) r.again();
  return r.finish();
}
