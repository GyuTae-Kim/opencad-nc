/**
 * G-code·Heidenhain 해석기가 함께 쓰는 이동 쌓기: 위치·공구·이송 상태, 이동 더하기(시간·길이 통계),
 * 공구 목록, 범위 계산, NcProgram 만들기.
 *
 * 선택 기능(기본은 꺼짐 — 켜지 않으면 이동·시간은 예전과 같다):
 * - 반경 보정 구간 기록(noteComp): 보정 코드가 나올 때만 사건을 쌓고, build()에서 NcProgram.compRuns로 만든다.
 * - 회전축 감기(setRotary): A·B·C 각을 축 둘레로 감아 공작물 기준 공구 끝 경로를 만든다(각이 바뀌는 이동은 잘게 나눈다).
 */
import type { Box3 } from 'opencad-viewer3d/types';
import { affinePlane, applyAffine, invertAffine, isIdentityAffine, planeFrame, toFrame, ZERO3, type Affine } from './affine';
import {
  MAX_MOVES,
  BREAK_ROW,
  BREAK_WCS,
  FLAG_COMP_LEFT,
  FLAG_COMP_RIGHT,
  FLAG_COOLANT,
  FLAG_CYCLE,
  FLAG_INVERSE_TIME,
  FLAG_MACHINE,
  FLAG_MACHINE_EST,
  FLAG_PER_REV,
  FLAG_START_EST,
  FLAG_OFF_WORK,
  FLAG_TOOL_LENGTH,
  FLAG_TOOL_TILT,
  MODAL_PLANE,
  MOVE_ARC,
  MOVE_FEED,
  MOVE_RAPID,
  MoveBuilder,
  NcWarnings,
  SplineBuilder,
  PLANE_AXES,
  bentArcOf,
  arcLength,
  toolInfoFromComment,
  type NcBentArcs,
  type NcBreaks,
  type NcCompRun,
  type NcDialect,
  type NcMachineOptions,
  type NcMoves,
  type NcNotice,
  type NcPlane,
  type NcProgram,
  type NcRotaryOptions,
  type NcTool,
} from './model';
import { arcExtend, arcPoints, boxOf, emptyBox, extendBox } from './bounds';
import { applyPace, PaceLog } from './pace';
import { AXES_FRAME, AXES_RAW, AXES_TIP, FaceLog, STAND_DIR, STAND_LOST, STAND_TURN, STAND_UP, UP_STANCE, faceFrame, sameStand, wholeTurn, type Stance } from './faces';

/** 쌓는 중인 스플라인 곡선: 첫 이동 번호, 지금까지 쌓은 조각 끝 매개변수(첫 값 = 곡선 시작), 조각을 그대로 쌓지 못했는지 */
export interface SplineRec {
  move: number;
  params: number[];
  bad: boolean;
}

/** 반경 보정 사건(보정이 켜지거나 꺼지거나 반지름이 바뀐 곳) */
interface CompEvent {
  move: number;
  side: number;
  plane: number;
  radius: number | undefined;
  source: string;
  d: number;
  tool: number;
  line: number;
  /** 선반 모드만: 공구 방향과 그 출처, 앱 선반 공구 표 열쇠 */
  tip?: CompTip;
  /** 47차: 한 축 대칭(평면 안 방향이 바뀐 변환)이라 표시 좌표에서 프로그램의 반대쪽으로 보정(compMirrored) */
  mirror?: true;
  /** 572차: 기울인 작업 평면의 축(planeFrame) */
  frame?: number[];
  /** 621차: 프로그램이 값을 적지 않은 번호의 기계 칸 이름과, 프로그램이 거기에 더하는 것 */
  slot?: string;
  delta?: number;
}

/** 선반 반경 보정의 공구 끝: 앱 선반 공구 표 열쇠(공구 번호)와 공구 방향(LinuxCNC 0~9, 모르면 없음) */
export interface CompTip {
  tool: number;
  orientation?: number;
  source?: string;
}

const AXIS_INDEX: Record<string, number> = { x: 0, y: 1, z: 2 };

/** 618차: 원호가 지나는 상자(reach.ts) */
const reachBox = (s: ArrayLike<number>, e: ArrayLike<number>, c: ArrayLike<number>, plane: number, sweep: number): ArrayLike<number> => {
  const b = emptyBox();
  arcExtend(s, e, c, plane, sweep, b);
  return b;
};

/**
 * 53차: 이동 좌표 한도 — 넘거나 수가 아닌(NaN·무한) 끝점·호 중심의 이동은 그리지 않고 알린다.
 * 0으로 나눈 변수·1e300 같은 값·아주 긴 수 글이 경로와 화면 좌표에 무한·NaN으로 들어가 보기 범위·길이·시간 셈을 깨뜨렸다(퍼징에서 찾음).
 * 379차: 32비트 실수 최댓값(3.4e38)에서 코어 좌표 한도(opencad-viewer3d COORD_LIMIT — 같은 값, 해석 워커에 코어를 끌어오지 않게 수로 둠)로 낮춤.
 * 그 사이 값(깨진 파일·변수·배율·원점 이동·극좌표 반지름의 1e17~1e37)이 경로에 들어가면 장면 원점(scene.ts farOrigin — 범위 가운데)이 끌려가
 * 코어가 한도 밖 정점을 모두 빼서 멀쩡한 이동까지 해석 경고 없이 화면에서 사라졌다. 1e15 mm(지구–태양 거리의 6.7배)는 기계가 낼 수 없는 값이다
 */
export const COORD_MAX = 1e15;
const BAD_COORD = '좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음';

/**
 * 381차: 호가 지나는 범위(시작·끝점 + 각 범위 안의 사분점 — arcExtend)가 COORD_MAX 안인지. 중심·끝점이 한도 안이어도 반지름이 크면
 * 호의 바깥 점이 한도 밖이라, 코어가 그 정점을 빼서 호가 해석 경고 없이 잘려 보였다(3D 보기 경고만)
 */
function arcInLimit(s: ArrayLike<number>, e: ArrayLike<number>, c: ArrayLike<number>, plane: number, sweep: number): boolean {
  const b = emptyBox();
  arcExtend(s, e, c, plane, sweep, b);
  for (let k = 0; k < 6; k++) if (!(Math.abs(b[k]!) <= COORD_MAX)) return false;
  return true;
}

/**
 * 53차: 이동 없이 실행한 블록 수 한도(프로그램 줄 수 + 이 값) — 넘으면 끝없는 반복으로 보고 멈춘다(idleStop). 실행 블록 한도(수백만)까지
 * 이동 없이 도는 고리는 해석에 수십 초가 걸려 화면이 멈춘 듯했다(퍼징 — 깨진 WHILE·GOTO·LOOP). 고리 없이 내려가는 프로그램은 줄 수를 넘지 못하므로
 * 이 한도에 닿는 것은 이동 없이 같은 줄을 10만 번 넘게 되풀이하는 고리뿐이다
 */
export const IDLE_BLOCK_MAX = 100_000;
/**
 * 53차: 읽을 수 없는 블록을 실행한 수 한도(프로그램 줄 수 + 이 값). 컨트롤러는 첫 블록에서 알람으로 멈추지만 이 뷰어는 건너뛰고 읽으므로,
 * 깨진 블록이 든 고리가 실행 블록 한도까지 경고만 쌓으며 돌았다(퍼징). 고리 없이는 줄 수를 넘지 못한다
 */
export const BAD_BLOCK_MAX = 10_000;
/**
 * 54차: 같은 상태로 되돌아오는 고리(repeatStop)를 보기 시작하는 블록 수(프로그램 줄 수 + 이 값). 고리 없이 내려가는 프로그램은 줄 수를 넘지 못하므로
 * 보통 프로그램에서는 셈하지 않는다
 */
export const REPEAT_MIN = 10_000;

/** 54차: 값을 넣거나 지울 때마다 해석기의 고리 상태 판(stateVer)을 올리는 Map — 변수 저장소(repeatStop) */
export class VerMap<K, V> extends Map<K, V> {
  constructor(private readonly bump: () => void) {
    super();
  }
  override set(k: K, v: V): this {
    this.bump();
    return super.set(k, v);
  }
  override delete(k: K): boolean {
    this.bump();
    return super.delete(k);
  }
  override clear(): void {
    this.bump();
    super.clear();
  }
}

export type { CornerKind } from './corner';

/** 53차: 상자 a(min xyz, max xyz)를 상자 b에 합친다 — a를 이룬 점들로 b를 하나씩 넓힌 것과 같은 값(extendBox와 같은 엄격한 견줌) */
function mergeBox(b: Float64Array, a: Float64Array): void {
  for (let k = 0; k < 3; k++) {
    if (a[k]! < b[k]!) b[k] = a[k]!;
    if (a[k + 3]! > b[k + 3]!) b[k + 3] = a[k + 3]!;
  }
}

/** 마지막으로 넣은 이동(출력 좌표) — 모서리 다듬기·접선 원호가 쓴다 */
interface LastSeg {
  i: number;
  kind: number;
  s: [number, number, number];
  e: [number, number, number];
  arc: number;
  /** 이 이동의 움직임 시간(공구 교환 시간 빼고) */
  t: number;
  /** 574차: 조각으로 나눈 원호면 그 호와 조각 수·표 자리(이때 i = 마지막 조각, s = 원호의 시작) */
  curve: (FlatArc & { n: number; row: number }) | null;
  /** 574차: 이 이동에서 회전축이 돌았는지(s·e는 감기 앞 좌표) */
  turn: boolean;
}

/** 평면 위의 호 하나(감기 앞 화면 좌표의 중심, 중심각). tilted = 좌표 변환으로 기운 평면의 호(중심각은 프로그램 평면 기준) */
interface FlatArc {
  c: readonly number[];
  plane: number;
  sweep: number;
  tilted: boolean;
}
import type { ReachPass } from './reach';
import type { NcSource } from './text';
import { cornerCut, cornerElem, type CornerKind } from './corner';
import { DirLog, isUpright, kinDir, kinOf, planeNormal, sameDir, type DirWhy, type NcKin } from './tooldir';

const UNIT3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/**
 * 585차: 차례로 돌리는 프로그램(chain.ts) 사이에 남는 기계의 상태. 이어 받는 것은 공구의 자리·주축의 공구·회전축의 각·작업 원점 값·변수이고,
 * G90/G91·평면·이송·보정·사이클·G52·G68 같은 모달은 프로그램마다 새로 시작한다(정한 것 — 컨트롤러마다 다르다)
 */
export interface NcEnd {
  inch: boolean;
  pos: number[];
  last: number[];
  known: number;
  high: number;
  seenMax: number[];
  tool: number;
  turn: number[];
  ang: number[];
  /** 공구가 똑바로 섰는가, 0도의 자리를 옮긴 축, 각을 모르는 축, C를 본 적이 있는가 */
  pose: readonly [boolean, number, number, boolean];
  /** 해석기마다의 것 */
  more?: unknown;
}
export interface NcCarry {
  /** 방언·선반을 판별할 글: 이은 글 전체(프로그램마다 따로 판별하면 갈릴 수 있다) */
  whole: NcSource;
  /** 앞 프로그램이 끝난 상태(첫 프로그램이면 없음) */
  end?: NcEnd;
}

/** 578차: 똑바로 선 공구와 모르는 방향(DirLog) */
const UPRIGHT = [0, 0, 1];
const NO_DIR = [0, 0, 0];
const NO_ANGLES = [NaN, NaN, NaN];

export class NcEmitter {
  protected src: NcSource;
  protected w = new NcWarnings();
  protected mb: MoveBuilder;

  /** 지금 위치(표시 좌표) */
  protected pos = new Float64Array(3);
  /** 알려진 축 비트(1 x, 2 y, 4 z) — 첫 이동 전 모르는 축은 끝점과 같게 둔다 */
  protected known = 0;
  protected tool = -1;
  protected feed = 0;
  /** 522차: F 값을 표시 단위/분으로 바꿀 나눗수(Heidenhain 인치 프로그램의 F는 1/10 inch/min — 10) */
  protected feedDiv = 1;
  protected speed = 0;
  protected spindleDir = 0;
  protected feedMode = 94;
  protected comp = 0;
  protected tlc = false;
  protected coolant = false;
  protected wcs = 0;
  protected displayInch = false;
  protected rapidFeed = 10000;
  protected tol = 0.002;
  /** 이동 수 한도: mb가 이 수를 넘게 쌓지 않고(mb.overflow), 해석기는 그 줄에서 "이동이 …개를 넘어 나머지는 읽지 않음"을 남기고 읽기를 멈춘다 */
  protected maxMoves: number;
  /** 이동 한도에 막혀 길이 있는 이동을 버렸는지(mb.overflow는 길이 0 이동이 막혀도 켜진다) */
  private movesLost = false;

  protected tools = new Map<number, NcTool>();
  protected toolInfo = new Map<number, { diameter?: number; name?: string }>();
  /** tool = 주석이 스스로 적은 공구 번호(「T2 D=6. - DRILL」) */
  protected lastComment: { text: string; line: number; tool?: number } | null = null;
  protected toolChanges = 0;
  protected rapidLen = 0;
  protected feedLen = 0;
  protected rapidTime = 0;
  protected feedTime = 0;
  protected dwellTime = 0;
  protected name = '';
  private warnedNoFeed = false;

  /** 반경 보정 사건(보정 코드가 있을 때만 쌓인다) */
  protected compEvents: CompEvent[] = [];
  /** 화면이 띠로 알릴 해석 판단 */
  protected notices: NcNotice[] = [];
  /** 찾지 못한 프로그램(다른 파일에 있을 부프로그램 — 함께 열면 읽는다) */
  private missingPrograms = new Set<string>();
  /** 아래에서 위로 가공한 사이클의 이동 번호 구간([처음, 끝) 짝 — markFromBelow, 43차) */
  private fromBelow: number[] = [];
  /**
   * 47차: 공구 축이 작업 평면을 따르는지(Siemens — G17 진입 Z·G18 진입 Y·G19 진입 X, Heidenhain — TOOL CALL 축). 그러면 평면이 G18·G19(공구 축 Y·X)인
   * 이동은 표시 Z가 평면 안 좌표라 급속 안전 검사(가장 깊은 절삭·공작물 윗면)를 하지 않는다. Fanuc 계열은 평면과 상관없이 공구 축 Z(false)
   */
  protected toolAxisByPlane = false;

  /**
   * 이동 first부터 지금까지를 아래에서 위로(표시 좌표 +Z 쪽으로) 가공한 사이클의 몫으로 적는다(43차). 급속 안전 검사
   * ("급속 이동이 가장 깊은 절삭보다 아래로 내려감")는 공구가 위에서 내려온다고 보므로, 이 이동들은 검사하지 않고 가장 깊은 절삭도 이들을 빼고 잰다
   */
  protected markFromBelow(first: number): void {
    const end = this.mb.count;
    if (end <= first) return;
    const n = this.fromBelow.length;
    // 바로 앞 구간에 이어지면 늘린다(MCALL·HOLES로 구멍마다 부를 때)
    if (n && this.fromBelow[n - 1] === first) this.fromBelow[n - 1] = end;
    else this.fromBelow.push(first, end);
  }

  /**
   * 572차: 공구 축이 화면 Z가 아닌 이동(감긴 각·기울인 작업 평면)의 급속 안전 검사. 위 markFromBelow로 화면 Z 검사에서는 빼고, 같은 각(같은 평면)에서
   * 가공한 것끼리만 프로그램 Z로 견준다 — 전에는 감긴 자리는 아예 보지 않았고(571차), 기운 평면은 화면 Z로 재어 멀쩡한 급속에도 알렸다.
   * sideCut = 자리 번호 → 가장 낮은 절삭 Z, sideRapid = [번호, 시작 Z, 끝 Z, 옆으로 가는지, 줄]의 나열
   */
  private sideIds = new Map<string, number>();
  private sideCut: number[] = [];
  private sideRapid: number[] = [];
  /** 마지막으로 본 각과 그 번호(이동마다 글자를 만들지 않게) */
  private sideAng = [0, 0, 0, -1];
  /** 기울인 평면이면 화면 좌표 → 프로그램 Z(넷째는 상수)와 그 번호 */
  private tiltZ: number[] | null = null;
  private tiltId = 0;

  private sideId(key: string): number {
    let id = this.sideIds.get(key);
    if (id === undefined) this.sideIds.set(key, (id = this.sideIds.size));
    return id;
  }

  private sideMove(id: number, kind: number, z0: number, z1: number, across: boolean, line: number): void {
    const cut = this.sideCut[id] ?? Infinity;
    if (kind !== MOVE_RAPID) this.sideCut[id] = Math.min(cut, z0, z1);
    // 지금까지의 가장 낮은 절삭보다 높으면 끝까지 걸리지 않는다
    else if (z1 < cut || (across && z0 < cut)) this.sideRapid.push(id, z0, z1, across ? 1 : 0, line);
  }

  /** 572차: 좌표 변환이 바뀔 때 해석기가 부른다 — inv = 화면(off만큼 뺀) → 프로그램 좌표(원점은 at). 공구 축(Z)이 화면 Z에서 벗어나면 그 평면의 높이로 급속을 본다 */
  protected tiltView(m: Affine | null, inv: Affine | null, off: ArrayLike<number> = ZERO3, at: ArrayLike<number> = ZERO3): void {
    this.tiltZ = null;
    const o = this.view.m;
    if ((this.faceLog || this.axSet !== 7) && [0, 1, 2, 3, 4, 5, 6, 7, 8].some((k) => Math.abs((m ?? UNIT3)[k]! - (o ?? UNIT3)[k]!) > 1e-9)) {
      if (this.faceLog) this.faceLog.turned();
      else this.axSet = 0;
    }
    this.view = { m, off, at };
    this.viewVer++;
    this.pace?.grid(this.mb.count, m);
    // 581차: Z를 뒤집는 회전(ROT X180)도 기운 것이다. 거울(MIRROR Z)은 공구가 그대로 서 있다
    const tilt = !!m && (!affinePlane(m, 0).keeps || planeNormal(m)[2]! < 0);
    if (tilt !== this.frameTilt) {
      this.frameTilt = tilt;
      this.setPose();
    }
    if (!m || !inv || affinePlane(m, 0).keeps) return;
    this.tiltZ = [inv[6]!, inv[7]!, inv[8]!, inv[11]! - inv[6]! * off[0]! - inv[7]! * off[1]! - inv[8]! * off[2]! - at[2]!];
    this.tiltId = this.sideId(Array.from(m, (v) => v.toFixed(6)).join());
  }

  /** 638차: 이동 한도에 닿아 이 줄에서 읽기를 멈췄다. 경고와 함께 어디까지 읽었는지 띠로도 알린다 */
  protected noteCut(line: number): void {
    this.notices.push({ kind: 'cut', cut: { moves: this.maxMoves, line, lines: this.src.lineCount } });
  }

  /** 부른 프로그램을 찾지 못함: 경고(줄과 함께)를 남기고 이름을 모아 화면 띠로 알린다 */
  protected missingProgram(name: string, msg: string, line: number): void {
    this.w.add(msg, line);
    // 520차: 20개에서 멈춰 정보 탭 「찾지 못한 프로그램」이 나머지를 말없이 뺐다 — 모두
    this.missingPrograms.add(name);
  }

  // ── 안전 확인(공구 길이 보정·주축·급속 깊이) ──
  /** H·D 번호가 공구 번호와 다르면 경고(기본 켬) */
  protected checkNumbers = true;
  /** 공구 길이 보정을 확인할지(G-code 밀링만) */
  protected checkTlc = false;
  /** 프로그램 어디선가 공구 길이 보정을 썼는지 */
  private tlcAny = false;
  /** 지금 공구로 바꾼 뒤 공구 길이 보정을 했는지 */
  private tlcTool = false;
  /** 공구 길이 보정 없이 절삭한 공구(첫 줄) — 끝에 tlcAny면 경고 */
  private noTlcCut = new Map<number, number>();
  /** 주축이 멈춘 채 절삭한 공구(첫 줄) — 끝에 주축을 돌린 적이 있으면 경고 */
  private stoppedCut = new Map<number, number>();
  private spindleSeen = false;
  /** 주축 확인을 할지(GRBL 레이저 M3 S0 등은 끔) */
  protected checkSpindle = true;
  /** 563차: 지금 그리는 이동이 주축을 켜지 않아도 되는 것인지 — 제어기가 주축을 직접 돌리는 강성 탭(M29 G84·CYCLE84·207)과 멈춘 채 하는 프로브(G31·G38) */
  protected noSpin = false;
  /** 563차: 프로브 이동을 한 공구(주축 확인을 하지 않는다) */
  protected probeTools = new Set<number>();
  /** 563차: 제어기가 주축을 돌리는 강성 탭을 한 공구(그 사이클의 이동은 주축이 도는 것으로 본다 — stoppedCutLines) */
  private tapTools = new Set<number>();
  /** 563차: 지금 공구가 공구 길이 보정을 했다가 G49로 껐는지 */
  private tlcOff = false;
  /** 563차: 공구 길이 보정을 끈 채 절삭한 공구(첫 줄) */
  private tlcOffCut = new Map<number, number>();
  /** 566차: 길이 보정 번호 H0이 보정값 0인지(Fanuc 계열 — LinuxCNC는 주축에 있는 공구의 값) */
  protected h0Zero = false;
  /** 566차: 지금 공구가 H0으로 길이 보정을 풀었는지·그 채 절삭한 공구(첫 줄)·0 아닌 H를 쓴 글인지 */
  private tlcH0 = false;
  private h0Cut = new Map<number, number>();
  private hUsed = false;
  private warnedNumber = new Set<string>();

  // ── 가속과 감속(607차 — pace.ts) ──
  /** 실행한 블록 수(한 블록이 만든 이동인지도 이것으로 안다) */
  protected blocks = 0;
  private pace: PaceLog | null = null;
  /** 블록마다 멈춤(정확한 정지) · 이 블록만 */
  private exact = false;
  protected exactOnce = false;
  /** 608차: 급속 블록의 끝마다 멈춤(Fanuc G00) */
  protected rapidStops = false;
  /** 여기서 멈춘다 */
  private halt(): void {
    this.pace?.stops.push(this.mb.count);
  }
  /** 블록 하나를 다 실행했다 */
  protected blockDone(): void {
    this.spun();
    const { pace, mb } = this;
    if (pace && pace.block === this.blocks) {
      const i = mb.count - 1;
      if (this.exactOnce || this.exact || (this.rapidStops && mb.kind[i] === MOVE_RAPID && !(mb.flags[i]! & FLAG_CYCLE))) this.halt();
    }
    this.exactOnce = false;
  }

  /**
   * 608차: 프로그램이 모서리를 둥글리는 폭을 적었다. 이 블록의 끝부터 듣는다.
   * dev = 길에서 벗어나도 되는 거리(Infinity = 묶지 않음, -1 = 넣은 폭으로 돌아감), cut · rapid = 블록의 끝에서 이만큼 안에서만 둥글림(Sinumerik ADIS · ADISPOS, 0 = 적지 않음)
   */
  protected setWidth(line: number, dev: number, cut = 0, rapid = 0): void {
    this.wide = [line, dev, cut, rapid];
    if (!this.exact) this.pace?.width(this.mb.count, ...this.wide);
  }
  private wide: [number, number, number, number] = [-1, -1, 0, 0];
  /** 블록마다 멈춤을 켜거나 끈다. 끄면 그 앞에 적은 폭으로 돌아간다 */
  protected setExact(on: boolean, line: number): void {
    if (on === this.exact) return;
    this.exact = on;
    if (on) this.pace?.width(this.mb.count, line, -2, 0, 0);
    else this.pace?.width(this.mb.count, ...this.wide);
  }
  /** 608차: 폭이나 정밀도를 적었지만 뜻을 읽지 못해 쓰지 않는 줄 */
  protected skipWidth(line: number): void {
    this.pace?.unread.add(line);
  }

  // ── 회전축이 도는 시간(608차) ──
  /** 회전축의 급속(도/분, 0 = 모름) */
  private rotRapid = 0;
  /** 시간에 넣은 만큼(초) · 급속을 몰라 뺀 블록 · 이송의 뜻이나 지금 각을 몰라 뺀 블록 */
  private rotTime = 0;
  private rotFast = 0;
  private rotDim = 0;
  /** 도는 중인 블록: 도는 각(축마다의 가장 큰 것 · 함께 도는 것의 합성), 도는 축의 비트, 모르는 각이 있는가, 첫 이동, 그동안 직선 축이 간 길이와 시간, 이동 한도에 막히기 전에 쌓은 몫, 줄 */
  private readonly spin = { on: false, far: 0, sum: 0, axes: 0, by: [0, 0, 0], from: [0, 0, 0], lost: false, rapid: false, at: 0, way: 0, sec: 0, part: 1, line: 0 };
  /** 609차: 회전축의 급속에 묶여 적힌 이송으로 가지 못한 블록 수와 줄마다 가장 낮은 몫(0 ~ 1), 적힌 이송대로면 가장 빨리 도는 이송 블록(도/분)과 그 줄 */
  private heldBlocks = 0;
  private readonly heldAt = new Map<number, number>();
  private spinPeak = 0;
  private spinPeakLine = -1;
  /** 609차: A · B · C의 지름(mm, 0 = 모름 — Haas 설정 34 · 79) */
  protected readonly rotDia = [0, 0, 0];
  /** 추정한 안전 높이로 가며 돈 블록 [첫 이동, 끝, 더한 시간, 급속인가] — 높이를 정하면 직선 축이 더 오래 간다(fixMachine) */
  private readonly spinFix: [number, number, number, boolean][] = [];
  /** 다음에 도는 것은 이송 꼴과 상관없이 급속이다(G28 · G30 · 한 블록 위치 결정) */
  protected spinRapid(): void {
    this.spin.rapid = true;
  }
  /** 좌표를 이동으로 그리지 않는 블록이라 돌지 않는다 */
  protected spinOff(): void {
    this.spin.on = false;
  }
  /** 이 블록에서 얼마나 도는지, 또는 이송이 무엇을 재는지 모른다 */
  protected spinLost(): void {
    this.spin.lost = true;
  }
  /** 지금 이송 꼴이 급속인가 */
  protected isRapid(): boolean {
    return false;
  }
  /** 적힌 그대로의 F(회전축만 돌 때는 도/분) */
  protected rawFeed(): number {
    return this.feed / this.feedDiv;
  }
  /**
   * 도는 이송 블록에서 F가 재는 길이(F와 같은 단위). way = 직선 축이 간 길이, sum = 도는 각의 합성, axes = 도는 축의 비트, by = 축마다 도는 각. 설명서에서 읽은 것만 정하고, 모르면 NaN
   */
  protected turnWay(_way: number, _sum: number, _axes: number, _by: readonly number[]): number {
    return NaN;
  }
  /** 609차: 직선 축과 함께 도는 이 블록의 F가 공구 끝의 속도인가(axes = 도는 축의 비트) */
  protected tipFeed(_axes: number): boolean {
    return this.tcp;
  }
  /** 609차: 도는 동안 자리가 바뀐 직선 축의 비트 */
  protected spinMoved(): number {
    return [0, 1, 2].reduce((b, k) => (Math.abs(this.pos[k]! - this.spin.from[k]!) > 1e-9 ? b | (1 << k) : b), 0);
  }
  /**
   * 회전축이 다 돌았다: 직선 축보다 오래 걸린 만큼 시간에 더한다(함께 움직인 이동에 고르게, 없으면 앞 이동 뒤에). 직선 축이 서 있었으면 그 앞뒤에서 멈춘다.
   * 도는 데는 어느 제어기에서나 회전축의 급속보다 짧게 걸리지 않는다
   */
  protected spun(rapid = this.isRapid()): void {
    const s = this.spin;
    if (!s.on) return;
    s.on = false;
    const { mb } = this;
    const n = mb.count - s.at;
    if (!(s.far > 1e-9 || s.lost) || (mb.overflow && !n)) return;
    rapid ||= s.rapid;
    const alone = !(s.way > 1e-9);
    const floor = this.rotRapid > 0 && !s.lost ? (s.far / this.rotRapid) * 60 : 0;
    let need = 0;
    /** 적힌 이송대로 걸릴 시간(모르면 0) */
    let said = 0;
    if (s.lost) this.rotDim++;
    else if (rapid) this.rotFast += floor ? 0 : 1;
    else {
      const f = this.rawFeed();
      if (!(f > 0)) this.noFeed(s.line);
      else if (this.feedMode === 93) said = need = 60 / f;
      else {
        const way = this.feedMode === 94 && !this.tcp ? this.turnWay(s.way, s.sum, s.axes, s.by) : NaN;
        if (way >= 0) said = need = (way / f) * 60;
        // 공구 끝점 제어의 F는 공구 끝이 간 길이의 것이라, 직선 축이 함께 가면 이미 센 시간이다
        else if (alone || !this.tipFeed(s.axes)) this.rotDim++;
        else said = s.sec;
      }
    }
    // 609차: 함께 가는 이송이 회전축에 묶이는가. 회전축만 돌면 공구는 가지 않으니 떨어질 이송이 없다
    if (!alone && said > 0) {
      const rate = (s.far / said) * 60;
      if (rate > this.spinPeak) [this.spinPeak, this.spinPeakLine] = [rate, s.line];
      if (floor > said * (1 + 1e-6)) {
        this.heldBlocks++;
        this.heldAt.set(s.line, Math.min(said / floor, this.heldAt.get(s.line) ?? 1));
      }
    }
    if (this.pace) {
      if (alone) this.pace.stops.push(s.at, mb.count);
      else if (n && !this.rotAxis) this.pace.turned.push(s.at, n, 1);
    }
    const more = (Math.max(need, floor) - s.sec) * s.part;
    if (!(more > 1e-9)) return;
    this.rotTime += more;
    if (n && mb.flags[mb.count - 1]! & FLAG_MACHINE_EST) this.spinFix.push([s.at, mb.count, more, rapid]);
    if (rapid) this.rapidTime += more;
    else this.feedTime += more;
    this.toolAcc().time += more;
    if (n) for (let i = s.at; i < mb.count; i++) mb.time[i] = mb.time[i]! + more / n;
    else if (mb.count) mb.time[mb.count - 1] = mb.time[mb.count - 1]! + more;
    else this.pendingTime += more;
  }

  // ── 기계 설정(급속 속도·공구 교환 시간·도그레그·허용 범위) ──
  protected toolChangeSec = 0;
  private changeTime = 0;
  /** 아직 이동이 없어 넣지 못한 공구 교환 시간 */
  private pendingTime = 0;
  protected dogleg = false;
  private inDogleg = false;
  /** 시간 계산에 쓸 길이(도그레그: 가장 긴 축 이동, -1 = 이동 길이) */
  private timeLen = -1;
  private limits: { min: (number | null)[]; max: (number | null)[] } | null = null;
  /** 프로그램 X에 곱해 표시 좌표로(선반의 지름 X = 0.5 — gcode.ts, Siemens DIAMON·LinuxCNC G7이 바꿈) */
  protected xMul = 1;
  /** 앱 선반 공구 표(표시 단위 — 공구 번호 → 노즈 반지름·공구 방향). 선반 반경 보정에서 파일에 값이 없을 때만 */
  protected latheTools: Map<number, { radius?: number; orientation?: number }> | null = null;

  /**
   * 기계 설정을 지금 표시 단위로(해석기가 단위를 정한 뒤 부른다): 급속 속도·공구 교환 시간·도그레그·허용 범위.
   * 기계 오프셋·기준점은 표시 단위로 돌려준다(해석기가 기계 좌표 쪽 이동에 쓴다)
   */
  protected applyMachine(m: NcMachineOptions | undefined): { offset?: [number, number, number]; reference?: [number, number, number] } {
    if (!m) return {};
    const k = this.displayInch ? 1 / 25.4 : 1;
    if (m.rapidFeedMm && m.rapidFeedMm > 0) this.rapidFeed = m.rapidFeedMm * k;
    if (m.toolChangeSec && m.toolChangeSec > 0) this.toolChangeSec = m.toolChangeSec;
    this.dogleg = !!m.dogleg;
    if (m.rotaryRapid && m.rotaryRapid > 0) this.rotRapid = m.rotaryRapid;
    for (let i = 0; i < 3; i++) this.rotDia[i] = Math.max(0, m.rotaryDiaMm?.[i] ?? 0);
    const [x, y, z] = m.accelMm ?? [];
    const a = [x ?? 0, y ?? x ?? 0, z ?? x ?? 0] as const;
    const c = m.cornerMm ?? -1;
    if (c >= 0 && a.every((v) => v > 0 && v < Infinity)) this.pace = new PaceLog([a[0] * k, a[1] * k, a[2] * k], c * k);
    // 579차: 선반의 공구 축은 Z가 아니라 셈하지 않는다
    this.kin = this.latheMode ? null : kinOf(m.axes5);
    this.kinCode = m.axes5 ?? '';
    const head = /^(?:head-([ABC])([ABC])|mixed-([ABC]))/.exec(this.kinCode);
    this.headAxes = head ? head.slice(1).reduce((b, c) => (c ? b | (1 << 'ABC'.indexOf(c)) : b), 0) : 0;
    if (m.limitsMm) {
      const f = (v: number | null | undefined): number | null => (v === null || v === undefined || !Number.isFinite(v) ? null : v * k);
      this.limits = { min: [0, 1, 2].map((a) => f(m.limitsMm!.min[a])), max: [0, 1, 2].map((a) => f(m.limitsMm!.max[a])) };
    }
    if (m.latheToolsMm) {
      for (const [key, t] of Object.entries(m.latheToolsMm)) {
        const n = Number(key);
        if (!Number.isInteger(n) || n < 0 || !t) continue;
        const e: { radius?: number; orientation?: number } = {};
        if (typeof t.radiusMm === 'number' && Number.isFinite(t.radiusMm)) e.radius = t.radiusMm * k;
        if (typeof t.orientation === 'number' && Number.isInteger(t.orientation) && t.orientation >= 0 && t.orientation <= 9) e.orientation = t.orientation;
        if (e.radius !== undefined || e.orientation !== undefined) (this.latheTools ??= new Map()).set(n, e);
      }
    }
    const conv = (v: [number, number, number] | undefined): [number, number, number] | undefined => (v ? [v[0] * k, v[1] * k, v[2] * k] : undefined);
    return { offset: conv(m.offsetMm), reference: conv(m.referenceMm) };
  }

  /**
   * 축별 허용 범위(작업 좌표) 밖으로 가는 이동을 경고(축·방향마다 한 문구, 줄은 모두 남긴다). 기계 좌표 쪽 추정 이동은 빼고.
   * 563차: 원호는 끝점만이 아니라 지나는 곳까지(arcIdx) — 전에는 끝점만 보아 최댓값 30에서 X40까지 도는 온 원이 경고 없이 지나갔다.
   * 564차: 첫 위치 결정은 값이 정해진 축(axes)만 — 전에는 그리지 않는 이동이라 첫 `G0 X600`이 최댓값 500을 넘어도 그 줄에서 알리지 않고 그 자리에 머무는 다음 줄에서 알렸다
   */
  private checkLimits(x: number, y: number, z: number, line: number, extraFlags: number, arcIdx: number, axes = 7): void {
    const lim = this.limits!;
    if (this.machHigh !== 0 || extraFlags & FLAG_MACHINE_EST) return;
    const e = [x, y, z];
    const box = emptyBox();
    if (arcIdx >= 0) {
      const mb = this.mb;
      arcExtend(this.lastSeg!.s, e, mb.arcCenter.subarray(arcIdx * 3, arcIdx * 3 + 3), mb.arcPlane[arcIdx]!, mb.arcSweep[arcIdx]!, box);
    }
    // 지나는 곳은 중심 반올림(소수 셋째 자리)만큼은 넘은 것으로 보지 않는다
    const tol = this.displayInch ? 0.0005 : 0.01;
    const k = this.displayInch ? 25.4 : 1;
    for (let a = 0; a < 3; a++) {
      if (!(axes & (1 << a))) continue;
      // 562차: 선반의 X는 지름끼리(전에는 반지름과 견줘 최댓값 100에서 X150이 경고 없이 지나갔다). 563차: 늘 지름으로 — 프로그램 가운데의 DIAMOF·G8로 설정 값의 뜻이 바뀌지 않게.
      // 글에도 지름 기호를 붙이고(좌표 글 「25(Ø50)」과 같은 꼴), 인치 문서는 칸에 넣은 mm 값을 함께 적는다
      const dia = this.latheMode && a === 0;
      const m = dia ? 2 : 1;
      const at = (n: number): string => (dia ? 'Ø' : '') + String(Number(n.toFixed(k > 1 ? 4 : 3))) + (k > 1 ? `(${Number((n * k).toFixed(3))} mm)` : '');
      const lo = lim.min[a] ?? -Infinity;
      const hi = lim.max[a] ?? Infinity;
      const ax = 'XYZ'[a]!;
      if (e[a]! * m < lo - 1e-9 || box[a]! * m < lo - tol) this.w.add(`${ax}가 허용 범위 최솟값 ${at(lo)}보다 작은 곳으로 이동`, line);
      if (e[a]! * m > hi + 1e-9 || box[a + 3]! * m > hi + tol) this.w.add(`${ax}가 허용 범위 최댓값 ${at(hi)}보다 큰 곳으로 이동`, line);
    }
  }

  /** 급속을 도그레그로: 모든 축이 같은 속도로 함께 가다 짧은 축부터 멈춘다(조각마다 가장 긴 축 이동으로 시간) */
  private emitDogleg(x: number, y: number, z: number, line: number, extraFlags: number): boolean {
    const p = this.pos;
    const target = [x, y, z];
    const rem = [x - p[0]!, y - p[1]!, z - p[2]!];
    const cur = [p[0]!, p[1]!, p[2]!];
    const from = cur.slice();
    const first = this.mb.count;
    let any = false;
    this.inDogleg = true;
    for (let guard = 0; guard < 3; guard++) {
      const mags = rem.map(Math.abs).filter((v) => v > 1e-9);
      if (!mags.length) break;
      const m = Math.min(...mags);
      const last = mags.every((v) => v - m <= 1e-9);
      const next = cur.map((c, a) => (last ? target[a]! : Math.abs(rem[a]!) > 1e-9 ? c + Math.sign(rem[a]!) * m : c));
      this.timeLen = m;
      any = this.emit(MOVE_RAPID, next[0]!, next[1]!, next[2]!, line, extraFlags) || any;
      for (let a = 0; a < 3; a++) {
        if (Math.abs(rem[a]!) > 1e-9) rem[a] = rem[a]! - Math.sign(rem[a]!) * m;
        cur[a] = next[a]!;
      }
      if (last) break;
    }
    this.timeLen = -1;
    this.inDogleg = false;
    if (this.mb.count > first) {
      this.pace?.dogs.push(first, this.mb.count - first);
      this.halt();
    }
    this.faceLog?.settle(this.written(x - from[0]!, y - from[1]!, z - from[2]!), this.axSet);
    this.axSet = 0;
    return any;
  }

  // ── 이동마다 남기는 모달 상태(화면의 현재 블록 표시) ──
  /** 켜진 공구 길이 보정 H 번호(-1 = 없음) */
  protected hNum = -1;
  /** 켜진 반경 보정 D 번호(-1 = 없음) */
  protected dNum = -1;
  /** 567차: 글이 값을 준 H를 켠 자리마다 [그때까지의 이동 수, H 번호, 길이] */
  protected hLengths: number[] = [];
  /** 636차: 켜진 공구 보정이 바뀐 자리(model.ts offs) */
  private readonly offs: number[] = [];
  protected noteOff(n: number): void {
    const l = this.offs;
    if (l.length && l[l.length - 1] === n) return;
    if (l.length && l[l.length - 2] === this.mb.count) l[l.length - 1] = n;
    else l.push(this.mb.count, n);
  }
  /** 614차: 선반에서 나사 · 탭을 깎는 이동 [처음, 끝) 짝 */
  private readonly threads: number[] = [];
  /** 631차: 두 날을 바꿔 쓰는 홈 사이클의 구간(model.ts grooves) */
  protected readonly grooves: number[] = [];
  /** 619차: 주속 일정의 값(model.ts css) */
  protected readonly cssLog: number[] = [];
  /** 619차: 탭(model.ts taps). 이제 들어가는 이동을 넣는다 */
  private readonly taps: number[] = [];
  protected noteTap(): void {
    const f = this.feed / this.feedDiv;
    this.taps.push(this.mb.count, this.speed, this.feedMode === 95 ? f : this.feedMode === 94 && this.speed > 0 ? f / this.speed : 0);
  }
  /** 모달 상태 비트(MODAL_* + 위 8비트 사이클 G 번호) — 해석기가 덮어쓴다 */
  protected modalState(): number {
    return 0;
  }

  /** G43/G44(h = H 번호) — 공구 바꾼 뒤 보정 했음, H≠T면 경고 */
  protected noteToolLength(h: number | undefined, line: number): void {
    this.tlcAny = true;
    this.tlcTool = true;
    this.tlcOff = false;
    if (h !== undefined) {
      this.hNum = h;
      this.tlcH0 = h === 0 && this.h0Zero;
      if (h > 0) this.hUsed = true;
    }
    if (h !== undefined && h !== 0) this.checkToolNumber('H', h, line);
  }

  /** 563차: G49 — 그 공구가 다시 G43을 하기 전의 절삭을 알린다(전에는 공구 교환 뒤 한 번 했으면 끈 뒤의 절삭이 말없이 지나갔다) */
  protected noteToolLengthOff(): void {
    if (this.tlcTool) this.tlcOff = true;
    this.tlcH0 = false;
  }

  /**
   * 563차: M6 공구 교환은 주축을 세운다(LinuxCNC 설명서 M6 「The spindle will be stopped」, Haas M06도 같음 — 검색 요지). 전에는 앞 공구의 M3가 이어진다고 보아
   * 교환 뒤 M3를 빠뜨린 절삭이 경고 없이 지나갔고 이동 상태에도 앞 회전수가 보였다
   */
  protected spindleStopAtChange(): void {
    if (this.spindleDir === 0) return;
    this.spindleSeen = true;
    this.spindleDir = 0;
  }

  /** H·D 번호 ≠ 공구 번호면 경고(공구마다 한 번) */
  protected checkToolNumber(letter: 'H' | 'D', n: number, line: number): void {
    const t = this.tool;
    if (!this.checkNumbers || t < 0 || t >= 100000 || n === t) return;
    const key = `${letter}${n}T${t}`;
    if (this.warnedNumber.has(key)) return;
    this.warnedNumber.add(key);
    this.w.add(`T${t}인데 ${letter === 'H' ? '공구 길이 보정' : '반경 보정'}이 ${letter}${n} — 번호가 맞는지 확인하십시오`, line);
  }

  /** 절삭 이동 하나의 안전 확인(공구 길이 보정·주축) */
  private safetyCut(line: number): void {
    const t = this.tool;
    if (this.checkTlc && !this.tlcTool && t >= 0 && !this.noTlcCut.has(t)) this.noTlcCut.set(t, line);
    if (this.checkTlc && this.tlcOff && t >= 0 && !this.tlcOffCut.has(t)) this.tlcOffCut.set(t, line);
    if (this.checkTlc && this.tlcH0 && t >= 0 && !this.h0Cut.has(t)) this.h0Cut.set(t, line);
    if (this.noSpin) this.tapTools.add(t);
    else if (this.checkSpindle && (this.spindleDir === 0 || !(this.speed > 0)) && !this.stoppedCut.has(t)) this.stoppedCut.set(t, line);
  }

  /** 끝에서: 모아 둔 안전 확인 경고 */
  private safetyFinish(moves: NcMoves): void {
    if (this.tlcAny) for (const [t, line] of this.noTlcCut) this.w.add(`T${t}: 공구 교환 뒤 공구 길이 보정(G43 H) 없이 절삭`, line);
    for (const [t, line] of this.tlcOffCut) this.w.add(`T${t}: 공구 길이 보정을 끈(G49) 뒤 다시 켜지 않고 절삭`, line);
    // 566차: H0만 쓰는 글(보정값을 작업 원점에 넣어 쓰는 기계)은 알리지 않는다
    if (this.hUsed) for (const [t, line] of this.h0Cut) this.w.add(`T${t}: 공구 길이 보정이 H0(보정값 0)인 채 절삭`, line);
    if (this.spindleSeen)
      for (const [t, line] of this.stoppedCutLines(moves)) if (line >= 0) this.w.add(`${t >= 0 && t < 100000 ? `T${t}: ` : ''}주축이 멈춘 채(M5·M6·S0) 절삭 이동`, line);
  }

  /**
   * 544차: 주축이 멈춘 채 한 이송 가운데 공중 접근은 빼고 공구마다 경고할 줄을 고른다(-1 = 모두 공중이라 경고 없음). 실제 CAM 출력 넷이 공구 교환 뒤
   * 주축을 켜기(S… M03) 전에 공구 길이 보정 이송 `G01 F3000 G43 Z50. H02`로 공구를 내려 그 줄에 「주축이 멈춘 채 절삭 이동」이 났다 — 그 공구의 절삭은 모두
   * Z6 아래라 아무것도 깎지 않는다. 공중 접근 = 직선 이송(G1)이 평면 G17(공구 축 Z)에서 그 공구가 주축을 켜고 한 이송이 지나는 가장 높은 곳(출발점 포함 — 보통
   * 접근 높이) 이상이고, 주축을 켜고 이송해 닿는 가장 높은 끝점보다 위에 머무는 것. 같은 높이에서 깎는 이송(Z-1까지 내린 뒤 M3로 Z-1 절삭)·주축을 켠 이송이
   * 없는 공구·선반·원호와 드릴은 전처럼 첫 이송에서 알린다
   */
  private stoppedCutLines(moves: NcMoves): Map<number, number> {
    const out = new Map(this.stoppedCut);
    for (const t of this.probeTools) out.delete(t);
    if (this.latheMode || !out.size) return out;
    const tol = this.displayInch ? 0.0005 : 0.01;
    const pts = moves.points;
    const real = (i: number): boolean => moves.kind[i] !== MOVE_RAPID && !(moves.flags[i]! & FLAG_MACHINE_EST);
    const on = (i: number): boolean => Math.abs(moves.spindle[i]!) > 0 || ((moves.flags[i]! & FLAG_CYCLE) !== 0 && this.tapTools.has(moves.tool[i]!));
    // 출발점이 추정 안전 높이인 이동은 끝점만 본다
    const z0 = (i: number): number => pts[i * 3 + (moves.flags[i]! & FLAG_START_EST ? 5 : 2)]!;
    // 공구마다 주축을 켜고 한 이송의 [가장 높은 점(출발점 포함), 가장 높은 끝점]
    const top = new Map<number, [number, number]>();
    for (let i = 0; i < moves.count; i++) {
      const t = moves.tool[i]!;
      if (!real(i) || !on(i) || !out.has(t)) continue;
      const z1 = pts[i * 3 + 5]!;
      const v = top.get(t);
      if (!v) top.set(t, [Math.max(z0(i), z1), z1]);
      else {
        v[0] = Math.max(v[0], z0(i), z1);
        v[1] = Math.max(v[1], z1);
      }
    }
    if (!top.size) return out;
    for (const t of top.keys()) out.set(t, -1);
    const left = new Set(top.keys());
    for (let i = 0; i < moves.count && left.size; i++) {
      const t = moves.tool[i]!;
      if (!real(i) || on(i) || !left.has(t)) continue;
      const v = top.get(t)!;
      const low = Math.min(z0(i), pts[i * 3 + 5]!);
      const plane = this.toolAxisByPlane && (moves.modal[i]! & MODAL_PLANE) !== 0;
      if (moves.kind[i] === MOVE_FEED && !plane && low >= v[0] - tol && low > v[1] + tol) continue;
      out.set(t, moves.line[i]!);
      left.delete(t);
    }
    return out;
  }
  /** 선반 모드로 읽음(build에서 NcProgram.lathe) */
  protected latheMode = false;
  /** 회전축 낱말을 보았음 */
  protected sawRotary = false;
  /** 576차: 회전축 낱말 기록(NcProgram.turns — 옵션 turns일 때만 배열)과 그 각. 감기를 켜지 않아도, 공구 끝점 제어 동안에도 적는다 */
  protected turnLog: number[] | null = null;
  protected readonly turnAt = [0, 0, 0];
  /** 578차: 공구 방향 기록(NcProgram.dirs — 벡터나 맞춘 평면이 나온 뒤에만 있다)과, 지금 방향을 각이 아닌 것으로 정했는지(각은 모른다)와 그 방향이 똑바른지 */
  protected dirLog: DirLog | null = null;
  private byDir = false;
  private dirUp = true;
  /** 578차: 벡터가 나오기 전에 A·B가 0도를 벗어나거나 돌아온 자리마다 [이동 번호, 줄, 0도면 1(580차: 평면에 맞춘 적이 있어 가운데를 모르면 7)] */
  private readonly tiltLog: number[] = [];

  // ── 5축 기계 구조(579차 — 고른 때만): 회전축 각 → 공구 방향 ──
  /** 고른 구조(null = 정하지 않음 — 위의 578차 규칙 그대로) */
  protected kin: NcKin | null = null;
  private kinCode = '';
  /** 공구 끝점 제어가 켜져 있는가(G43.4·G43.5·G234·TRAORI·M128) */
  protected tcp = false;
  /** 두 방향이 놓인 평면으로 잇는가(FUNCTION TCPM … PATHCTRL VECTOR) */
  private tcpPlane = false;
  /** 회전축 낱말이 기계 축의 각이 아닌가(AXIS SPAT) */
  private tcpSpatial = false;
  /** 방향을 벡터로 정했는가 */
  private byVector = false;
  /** 프로그램 각(A·B·C)과, 지금 각을 아는 축·0도의 자리를 옮긴 축의 비트 */
  private readonly kinAng = [0, 0, 0];
  private kinKnown = 7;
  private kinMoved = 0;
  /** 지금까지 줄곧 똑바로 서 있는 동안의 각(처음 기울 때 첫 칸이 된다) */
  private kinFlat = [0, 0, 0];
  /** 다음 logTurn의 각 가운데 증분으로 적은 축의 비트 */
  protected turnRel = 0;

  // ── 기울인 작업 평면에 맞춘 공구(580차 — 구조를 골랐든 아니든 같다) ──
  /** 켜진 평면의 법선(null = 꺼짐, 0 0 0 = 읽지 못한 평면) */
  private planeN: readonly number[] | null = null;
  /** 컨트롤러가 평면에 맞춰 돌린 공구의 방향(0 0 0 = 모름, null = 각이나 벡터가 정함). 평면을 꺼도 축은 그 자리라 회전축 낱말이나 벡터가 다시 나올 때까지 남는다 */
  private atPlane: readonly number[] | null = null;
  /** 평면에 맞춘 적이 있는가 */
  private planed = false;
  /** 평면이 셈한 각(Q120~Q122)으로 돌린 축의 비트 */
  private planeTurned = 0;
  /** 지금 적는 회전축 낱말이 평면에 맞춘(각을 모르는) 자리에서 떠나는가 */
  private leaving = false;

  // ── 이동마다 똑바로 선 공구로 공작물 좌표를 지나는가(581차 — setPose) ──
  /** 다음 이동의 표시(FLAG_TOOL_TILT | FLAG_OFF_WORK) */
  private pose = 0;
  /** 마지막으로 적은 공구 방향이 똑바른가 */
  private poseUp = true;
  /** 회전축마다의 비트: 0도의 자리를 옮긴 축 · 각을 모르는 축 */
  private axMoved = 0;
  private axLost = 0;
  /** C축의 각과, C 낱말을 본 적이 있는가 */
  private cAt = 0;
  private cSeen = false;
  /** 좌표계가 기울었는가(기울인 평면·ROT X)와, 읽지 않는 꼴로 공구를 따라 돌았는가(TOROT) */
  private frameTilt = false;
  private frameLost = false;
  /** 벡터로 방향을 정한 뒤 공구 끝점 제어를 껐는가 */
  private vecOff = false;
  /** 평면을 정한(공구를 맞춘) 뒤 C를 따로 돌려 그 평면의 좌표가 따라가지 않는가 */
  private planeLoose = false;
  /** 회전축이 도는 블록: 줄 · 그 앞까지의 이동 수 · 그 블록 이동의 표시 · 그 앞 이동의 표시 · 아직 그 블록의 이동이 없는가 */
  private readonly poseTurn = { line: -1, at: -1, during: 0, before: 0, fresh: false, turning: false, stand: UP_STANCE };

  // ── 면마다의 이동(582차 — faces.ts) ──
  /** 처음으로 똑바로 서지 않은 자리부터 적는다 */
  private faceLog: FaceLog | null = null;
  /** 지금 자세(같은 자세면 같은 객체) */
  private stand: Stance = UP_STANCE;
  /** 지금 좌표 변환(tiltView)과 바뀐 횟수 */
  private view: { m: Affine | null; off: ArrayLike<number>; at: ArrayLike<number> } = { m: null, off: ZERO3, at: ZERO3 };
  private viewVer = 0;
  /** 마지막 벡터, 고른 구조로 셈한 방향(0 0 0 = 모름), 머리 쪽 축(도는 만큼 공구가 적힌 Z에서 벗어난다)의 비트 */
  private lastVec: readonly number[] = NO_DIR;
  private kinV: readonly number[] = NO_DIR;
  private headAxes = 0;
  /** 이 블록에 절대값으로 적은 축의 비트(해석기가 이동을 내기 앞에 더한다). 면을 적기 시작하기 전에는 좌표계를 바꾼 뒤로 적은 축이 모인다 */
  protected axSet = 0;
  /** 작업 좌표계를 바꾼 적이 있는가 */
  private wcsMoved = false;
  /** 변환 안의 첫 이동이라 앞 자리를 모르는가(emitOut) · 지금 쌓는 것이 앞 블록의 모서리인가 */
  private axFresh = false;
  private inCorner = false;

  // ── 회전축 감기(선택) ──
  /** A·B·C → 도는 직선 축 번호(0 x, 1 y, 2 z, -1 무시). null이면 감기 꺼짐 */
  protected rotAxis: Int8Array | null = null;
  private rotSign = 1;
  private rotCenter = [0, 0, 0];
  private rotStep = 2;
  /** 감기를 잠시 끄는 까닭 비트(0 = 감음): 1 공구 끝점 제어(G43.4·TRAORI 등 — 프로그램 좌표가 이미 공구 끝), 2 기울인 작업 평면(G68.2·CYCLE800 — 좌표가 이미 기운 면 위). holdRot */
  protected rotOff = 0;
  /** 지금 회전 각(도, A·B·C) */
  protected ang = new Float64Array(3);
  /** 다음 이동이 끝날 때의 각(블록에서 정한다. 이동이 쓰면 지운다) */
  protected angTo: Float64Array | null = null;

  // ── 기계 좌표 쪽 추정 위치(G53·G28·M91 등, 작업 원점의 기계 위치를 모를 때) ──
  /** 지금 "안전 높이"(추정)에 있는 축 비트(1 x, 2 y, 4 z) */
  protected machHigh = 0;
  /** 안전 높이로 옮기는 축(밀링 = 공구 축 Z, 선반 = X·Z) */
  protected machSafeAxes = 4;
  /** 마지막 점이 안전 높이였던 축 */
  private machLast = 0;
  /** build에서 안전 높이 값을 넣을 점 [점 번호, 축 비트]… */
  private machFix: number[] = [];
  /** 지금까지 지난 점의 축별 최댓값(안전 높이 추정용) */
  private seenMax = [-Infinity, -Infinity, -Infinity];

  constructor(src: NcSource, start?: readonly number[], maxMoves?: number) {
    this.src = src;
    if (start) {
      this.pos[0] = start[0]!;
      this.pos[1] = start[1]!;
      this.pos[2] = start[2]!;
      this.known = 7;
    }
    this.maxMoves = maxMoves ?? MAX_MOVES;
    this.mb = new MoveBuilder(this.pos, 1024, this.maxMoves);
  }

  // ── 나눌 만한 자리(596차 — model.ts NcBreaks) ──
  protected readonly breaks: NcBreaks = { at: [], base: [], next: [] };
  /** 마지막 자리 뒤로 아직 적지 않은 축의 비트 */
  private ungiven = 0;

  /** 주 프로그램에서 지금 도는 부프로그램을 부른 줄(주 프로그램 안이면 -1) */
  protected callLine(): number {
    return -1;
  }

  /** 멈췄거나 작업 좌표계가 바뀌었다 */
  protected noteBreak(kind: number, line: number): void {
    if (kind !== BREAK_WCS) this.halt();
    this.breaks.at.push(kind, line, this.mb.count, this.callLine(), -1);
    this.ungiven = 7;
  }

  /** 이 블록에 적은 축(비트)의 자리를 안다(그 이동을 넣은 뒤에 부른다) */
  protected give(bits: number): void {
    this.known |= bits;
    if (!this.ungiven) return;
    this.ungiven &= ~bits;
    const { at } = this.breaks;
    if (!this.ungiven) for (let k = at.length - 1; k > 0 && at[k]! < 0; k -= BREAK_ROW) at[k] = this.mb.count;
  }

  /** 고른 작업 좌표계의 원점이 놓인 자리와 지금 단위 */
  protected noteBase(origin: readonly number[], inch: boolean): void {
    const { base } = this.breaks;
    const now = [...origin, inch ? 1 : 0];
    const was = base.length ? base.slice(-4) : [0, 0, 0, this.displayInch ? 1 : 0];
    if (was.every((v, k) => v === now[k])) return;
    if (base.length && base[base.length - BREAK_ROW] === this.mb.count) base.length -= BREAK_ROW;
    base.push(this.mb.count, now[0]!, now[1]!, now[2]!, now[3]!);
  }

  /** 585차: 앞 프로그램이 끝난 자리에서 이어 간다(해석기 생성자의 끝에서 부른다) */
  protected resume(s: NcEnd): void {
    this.pos.set(s.pos);
    this.known = s.known;
    this.mb.setLast(s.last[0]!, s.last[1]!, s.last[2]!);
    this.seenMax = s.seenMax.slice();
    if (s.high) {
      this.machHigh = this.machLast = s.high;
      this.machFix.push(0, s.high);
    }
    this.tool = s.tool;
    for (let k = 0; k < 3; k++) {
      this.turnAt[k] = s.turn[k]!;
      this.ang[k] = s.ang[k]!;
    }
    this.cAt = s.turn[2]!;
    // 돌아간 채 끝났으면 다음 프로그램도 그 자세에서 시작한다(각만 받으면 회전축을 적지 않은 프로그램의 이동이 똑바로 선 것이 된다)
    [this.poseUp, this.axMoved, this.axLost, this.cSeen] = s.pose;
    this.setPose();
  }

  /** 630차: 둘째로 돈 것의 첫 이동(rewind) */
  private second = 0;
  /** 646차: 첫 이동이 떠나는 자리로 급속으로 온 줄(-1 = 이송으로 왔거나, 높이를 어림한 데거나, 끝내 모르는 축이 있음). 어디서 오는지 몰라 이동이 되지 않는다 */
  private entry = -1;
  private enters(kind: number, line: number, extraFlags: number, way: number): void {
    // 647차: 선반은 X와 Z만 적는다. 둘을 알면 온 것이고, 끝내 모르는 Y를 기다리지 않는다
    const there = this.latheMode && (this.known | 2) === 7;
    const unknown = !!this.machHigh || !!this.machPending || !!(extraFlags & FLAG_MACHINE);
    if (!there || unknown) this.entry = kind === MOVE_RAPID && way < 1e-12 && !unknown ? line : -1;
  }
  /**
   * 630차: 끝난 프로그램을 처음부터 이어 다시 돌릴 채비. 켜 둔 코드 · 변수 · 표의 값은 그대로 둔다: 끝이나 리셋에서 무엇이 되돌아가는지는 기계마다 다르고, 도중에 멈춘 뒤에는 더욱 그렇다.
   * 공구의 자리와 쥔 공구는 처음처럼 모르고, 주축과 절삭유는 어느 기계에서나 선다
   */
  protected rewind(start?: readonly number[]): void {
    const { mb } = this;
    // 앞의 끝점이 다음의 출발점이라, 사이에 빈 이동 하나를 둔다
    mb.push(MOVE_RAPID, mb.lastX(), mb.lastY(), mb.lastZ(), 0, -1, 0, 0, 0, 0);
    this.second = mb.count;
    for (let k = 0; k < 3; k++) this.pos[k] = start?.[k] ?? 0;
    this.known = start ? 7 : 0;
    mb.setLast(this.pos[0]!, this.pos[1]!, this.pos[2]!);
    this.machHigh = this.machLast = this.machPending = this.spindleDir = 0;
    // 기준점의 어림한 자리도 처음과 같게(G28 뒤의 G50이 거기서 원점을 잡는다)
    this.seenMax.fill(-Infinity);
    this.lastSeg = null;
    this.tool = -1;
    this.coolant = false;
    this.idleMoves = -1;
    this.repeatSeen = null;
  }

  /** 585차: 프로그램이 끝난 기계의 상태(build 뒤에) */
  protected leave(): NcEnd {
    const { mb } = this;
    return {
      inch: this.displayInch,
      pos: this.outPoint(this.pos),
      last: [mb.lastX(), mb.lastY(), mb.lastZ()],
      known: this.known,
      high: this.machHigh,
      seenMax: this.seenMax.slice(),
      tool: this.tool,
      turn: this.turnAt.slice(),
      ang: Array.from(this.ang),
      pose: [this.poseUp, this.axMoved, this.axLost, this.cSeen],
    };
  }

  protected flags(): number {
    let f = 0;
    if (this.comp === 1) f |= FLAG_COMP_LEFT;
    else if (this.comp === 2) f |= FLAG_COMP_RIGHT;
    if (this.tlc) f |= FLAG_TOOL_LENGTH;
    if (this.feedMode === 93) f |= FLAG_INVERSE_TIME;
    else if (this.feedMode === 95) f |= FLAG_PER_REV;
    if (this.coolant) f |= FLAG_COOLANT;
    return f;
  }

  protected toolAcc(): NcTool {
    let t = this.tools.get(this.tool);
    if (!t) {
      t = { number: this.tool, firstLine: -1, moveCount: 0, feedLength: 0, rapidLength: 0, time: 0 };
      this.tools.set(this.tool, t);
    }
    return t;
  }

  // ── 출력 변환(Heidenhain 좌표 변환 사이클 8·10·11·26): this.pos는 변환 전 좌표, 쌓는 점은 변환 뒤 ──
  protected outXf: Affine | null = null;
  private outInv: Affine | null = null;

  /** 출력 변환을 바꾼다. 지금 공구 자리(화면)는 그대로 두고 변환 전 좌표를 새 변환으로 다시 셈한다 */
  protected setOutXf(m: Affine | null): void {
    const d = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
    if (this.outXf) applyAffine(this.outXf, this.pos, d);
    const inv = m && !isIdentityAffine(m) ? invertAffine(m) : null;
    this.outXf = inv ? m : null;
    this.outInv = inv;
    if (inv) applyAffine(inv, d, this.pos);
    else this.pos.set(d);
    this.compXfChanged();
  }

  /** 변환 전 좌표 → 쌓는(화면) 좌표 */
  protected outPoint(p: ArrayLike<number>): number[] {
    const d = [p[0]!, p[1]!, p[2]!];
    if (this.outXf) applyAffine(this.outXf, d, d);
    return d;
  }

  /** 출력 변환 중의 이동: 화면 좌표로 바꿔 보통 길로 쌓고, 지금 자리는 변환 전 좌표로 둔다 */
  private emitOut(kind: number, x: number, y: number, z: number, line: number, extraFlags: number, arcIdx: number, arcLen: number): boolean {
    const xf = this.outXf!;
    const prog = [x, y, z];
    const p = this.pos;
    const first = this.known !== 7 && this.mb.count === this.second;
    if (first) for (let a = 0; a < 3; a++) if (!(this.known & (1 << a))) p[a] = prog[a]!;
    const s = [0, 0, 0];
    const e = [0, 0, 0];
    applyAffine(xf, p, s);
    applyAffine(xf, prog, e);
    if (first) {
      this.mb.setLast(s[0]!, s[1]!, s[2]!);
      this.enters(kind, line, extraFlags, Math.hypot(e[0]! - s[0]!, e[1]! - s[1]!, e[2]! - s[2]!));
    }
    this.axFresh = first;
    const known = this.known;
    this.outXf = null;
    this.known = 7;
    p.set(s);
    const ok = this.emit(kind, e[0]!, e[1]!, e[2]!, line, extraFlags, arcIdx, arcLen);
    this.outXf = xf;
    this.known = known;
    p.set(prog);
    return ok;
  }

  /**
   * 구멍·사이클 하나 안의 고정 횟수 안전장치(쪼기·층·원·나사 절입 — 아주 작은 절입이 끝나지 않게 막는다)에 닿았을 때 그 줄에 경고를 남긴다.
   * 그린 자리는 그대로 둔다. 이동 한도에 이미 닿았으면 남기지 않는다(쌓지 못해 멈춘 것이라 한도 경고가 맡는다)
   */
  protected guardStop(msg: string, line: number): void {
    if (this.mb.overflow || this.mb.count >= this.mb.limit) return;
    this.w.add(msg, line);
  }

  /**
   * 한 블록 안에서 파일 값이 횟수를 정하는 반복(구멍·층·고리·조각)의 문지기: 돌 때마다 부르고 false면 멈춘다(38차 Siemens 포켓과 같은 꼴).
   * 블록 사이 검사는 그 블록이 끝나야 닿으므로, 아주 큰 반복 수나 아주 작은 절입·간격 한 줄이 한도를 넘게 만들지 않게 여기서 본다.
   * 이동 한도에 닿았거나, 돈 횟수가 남은 이동 수를 넘으면(길이 0 이동만 만드는 반복) mb.overflow를 켠다
   */
  protected blockLoop(): () => boolean {
    const budget = Math.max(0, this.maxMoves - this.mb.count);
    let steps = 0;
    return () => {
      if (!this.mb.full() && ++steps > budget) this.mb.overflow = true;
      return !this.mb.overflow;
    };
  }

  /** 53차: 마지막으로 이동이 늘어난 뒤 실행한 블록 수(idleStop)와 읽을 수 없는 블록 수(badBlockStop) */
  private idleMoves = -1;
  private idleBlocks = 0;
  private badBlocks = 0;

  /**
   * 53차: 블록 하나를 실행하기 전에 부른다 — 이동 없이 줄 수 + IDLE_BLOCK_MAX 블록을 넘게 돌았으면 경고하고 true(해석기는 멈춘다)
   */
  protected idleStop(line: number): boolean {
    if (this.mb.count !== this.idleMoves) {
      this.idleMoves = this.mb.count;
      this.idleBlocks = 0;
      return false;
    }
    const limit = this.src.lineCount + IDLE_BLOCK_MAX;
    if (++this.idleBlocks <= limit) return false;
    this.w.add(`이동 없이 ${limit}블록 넘게 실행해 멈춤(끝없는 반복일 수 있음)`, line);
    return true;
  }

  /** 53차: 읽을 수 없는 블록을 하나 건너뛸 때 부른다 — 줄 수 + BAD_BLOCK_MAX번을 넘으면 경고하고 true(해석기는 멈춘다) */
  protected badBlockStop(line: number): boolean {
    // 54차: 깨진 블록이 든 고리는 이 한도가 맡는다(같은 상태 고리 repeatStop은 보지 않게 상태 판을 올린다)
    this.stateVer++;
    const limit = this.src.lineCount + BAD_BLOCK_MAX;
    if (++this.badBlocks <= limit) return false;
    this.w.add(`읽을 수 없는 블록을 ${limit}번 넘게 실행해 멈춤(끝없는 반복일 수 있음)`, line);
    return true;
  }

  /**
   * 54차: 고리 상태 판. 해석기는 변수 대입·지움, 위치·모달처럼 이동으로 바뀌는 시스템 변수 읽기, 반복·조건 상태 바뀜마다 올린다(repeatStop)
   */
  protected stateVer = 0;
  /** 54차: 되돌아가는 뛰기(줄 → 줄)마다 마지막으로 본 상태 판·서명·이동 수 */
  private repeatSeen: Map<number, { ver: number; sig: string | null; moves: number }> | null = null;
  private frameIds: WeakMap<object, number> | null = null;
  private frameN = 0;

  /** 54차: 바꿀 때마다 고리 상태 판을 올리는 변수 저장소 */
  protected vmap<K, V>(): VerMap<K, V> {
    return new VerMap<K, V>(() => this.stateVer++);
  }

  /** 54차: 부르기·반복 틀의 번호(같은 틀이면 같은 번호 — 다시 만든 틀은 새 번호) — repeatStop 서명에 쓴다 */
  protected frameId(f: object): number {
    const m = (this.frameIds ??= new WeakMap());
    let id = m.get(f);
    if (id === undefined) m.set(f, (id = ++this.frameN));
    return id;
  }

  /**
   * 54차: 같은 상태로 되돌아오는 끝없는 고리. 블록을 실행한 뒤 다음 줄(to)이 그 줄(from)보다 앞이면 부른다. 해석기는 결정적이라, 같은 되돌아가는
   * 뛰기를 다시 할 때 그 사이에 상태 판(stateVer — 변수 대입·위치 같은 시스템 변수 읽기·반복 상태)과 서명(sig — 부르기·반복 틀과 그 남은 횟수 등)이
   * 그대로면 조건이 늘 같게 풀려 그 뒤로도 같은 블록을 끝없이 되풀이한다(증분 이동만 쌓인다 — 실행 블록 한도까지 돌던 것, Siemens 5~15초).
   * 이동이 늘지 않은 고리는 idleStop이 맡는다. 줄 수 + REPEAT_MIN 블록 전에는 보지 않는다(보통 프로그램은 셈하지 않는다). 멈추면 경고하고 true
   */
  protected repeatStop(from: number, to: number, blocks: number, sig: () => string): boolean {
    if (to > from || blocks <= this.src.lineCount + REPEAT_MIN) return false;
    const seen = (this.repeatSeen ??= new Map());
    const key = from * 16_777_216 + to;
    const e = seen.get(key);
    if (!e || e.ver !== this.stateVer) {
      seen.set(key, { ver: this.stateVer, sig: null, moves: this.mb.count });
      return false;
    }
    const s = sig();
    if (e.sig === s && this.mb.count > e.moves) {
      this.w.add('같은 상태(변수·반복 횟수·부르기)로 같은 줄을 되풀이하는 끝없는 반복이라 멈춤', from);
      return true;
    }
    e.sig = s;
    e.moves = this.mb.count;
    return false;
  }

  /**
   * 이동 하나(직선·급속·드릴, 호면 arcIdx·arcLen). 길이 0이면 넣지 않는다.
   * 한도는 mb.push가 지킨다(넣지 못하면 false). 머리의 검사는 막힌 뒤에 아무것도 바꾸지 않게 한다 — 자리가 없으면 예약한 모서리도 건드리지 않고(앞 이동을 줄이지 않는다)
   * 쌓지 않은 이동으로 경고를 남기지 않는다. 모서리의 호·모따기가 마지막 자리를 쓰면 이 이동은 push에서 막혀, 쌓인 경로는 전체 경로의 앞부분 그대로 그 접점에서 끝난다.
   * 막힌 뒤에는 run이 멈추므로 지금 자리를 읽는 블록이 없고, 시간·길이·범위는 쌓인 이동으로만 센다
   */
  protected emit(kind: number, x: number, y: number, z: number, line: number, extraFlags = 0, arcIdx = -1, arcLen = -1): boolean {
    if (this.mb.full()) {
      // 길이 0 이동은 막혀도 빠지는 것이 없다
      if (arcIdx >= 0 || Math.hypot(x - this.pos[0]!, y - this.pos[1]!, z - this.pos[2]!) >= 1e-12) this.movesLost = true;
      return false;
    }
    // 53차: 수가 아니거나 화면 좌표 한도를 넘는 끝점은 그리지 않는다(지금 자리는 그대로 — 다음 절대 이동부터 다시 그림)
    if (!(Math.abs(x) <= COORD_MAX && Math.abs(y) <= COORD_MAX && Math.abs(z) <= COORD_MAX)) {
      this.w.add(BAD_COORD, line);
      return false;
    }
    if (this.outXf) return this.emitOut(kind, x, y, z, line, extraFlags, arcIdx, arcLen);
    if (this.corner) {
      // 뒤 요소가 원호면 다듬은 만큼 줄어든 중심각이 돌아온다
      const mb = this.mb;
      const e = [x, y, z];
      const a = arcIdx < 0 ? null : { c: Array.from(mb.arcCenter.subarray(arcIdx * 3, arcIdx * 3 + 3)), plane: mb.arcPlane[arcIdx]!, sweep: mb.arcSweep[arcIdx]!, tilted: false };
      const rest = this.applyCorner(kind, e, extraFlags, a);
      if (a && rest !== a.sweep) {
        mb.arcSweep[arcIdx] = rest;
        arcLen = arcLength(this.pos, e, a.c, a.plane, rest);
      }
    }
    if (this.rotAxis !== null && !this.rotOff) {
      if (!this.angTo) this.compTurned();
      if (this.rotActive()) return this.emitRot(kind, x, y, z, line, extraFlags, arcIdx, arcLen);
    }
    // 도그레그 급속(여러 축이 함께 움직이는 급속, 위치를 알 때만)
    if (this.dogleg && !this.inDogleg && kind === MOVE_RAPID && arcIdx < 0 && this.known === 7 && this.machHigh === 0 && this.machPending === 0 && !(extraFlags & FLAG_MACHINE)) {
      const d = [x - this.pos[0]!, y - this.pos[1]!, z - this.pos[2]!].filter((v) => Math.abs(v) > 1e-9);
      if (d.length >= 2 && new Set(d.map((v) => Math.abs(v).toFixed(9))).size > 1) return this.emitDogleg(x, y, z, line, extraFlags);
    }
    const p = this.pos;
    // 564차: 첫 위치 결정에서 값이 정해진 축(앞 자리를 몰라 그리지 않는 이동도 끝점은 안다 — 아래에서 허용 범위를 본다)
    let set = 0;
    const first = this.known !== 7 && this.mb.count === this.second;
    if (first) {
      if (this.limits) set = ((x !== p[0] ? 1 : 0) | (y !== p[1] ? 2 : 0) | (z !== p[2] ? 4 : 0)) & ~this.known;
      if (!(this.known & 1)) p[0] = x;
      if (!(this.known & 2)) p[1] = y;
      if (!(this.known & 4)) p[2] = z;
      this.mb.setLast(p[0]!, p[1]!, p[2]!);
    }
    const len = arcLen >= 0 ? arcLen : Math.hypot(x - p[0]!, y - p[1]!, z - p[2]!);
    if (first) this.enters(kind, line, extraFlags, len);
    // 안전 높이(추정)에 있던 축이 다른 값으로 가면 그 축은 안전 높이를 떠난다
    if (this.machHigh !== 0) this.leaveMachHigh(x, y, z);
    if (this.machPending !== 0) this.machHigh |= this.machPending;
    const sx = p[0]!;
    const sy = p[1]!;
    const sz = p[2]!;
    p[0] = x;
    p[1] = y;
    p[2] = z;
    if (len < 1e-12) {
      this.reach?.at(this.mb, reachBox, this.blocks, -1, line, [sx, sy, sz], [x, y, z], this.reachBlind());
      if (set) this.checkLimits(x, y, z, line, extraFlags, arcIdx, set);
      // 582차: 이미 그 자리라 이동이 없어도 적은 축은 안다
      if (this.faceLog) {
        this.faceLog.enter(this.stand, this.wcs);
        this.faceLog.settle([0, 0, 0], this.axSet);
        this.axSet = 0;
      }
      return false;
    }
    const wcs = extraFlags & FLAG_MACHINE ? 255 : this.wcs;
    const sp = this.spindleDir === 4 ? -this.speed : this.spindleDir === 3 ? this.speed : 0;
    const i = this.mb.push(kind, x, y, z, line, this.tool, this.feed / this.feedDiv, sp, this.flags() | extraFlags | this.poseOf(line, kind, extraFlags), wcs, arcIdx, this.modalState(), this.tlc ? this.hNum : -1, this.comp ? this.dNum : -1);
    if (i < 0) {
      this.movesLost = true;
      return false;
    }
    this.pace?.push(i, this.blocks);
    this.reach?.at(this.mb, reachBox, this.blocks, i, line, [sx, sy, sz], [x, y, z], this.reachBlind());
    if (this.faceLog) this.faceNote(i, line, [x - sx, y - sy, z - sz]);
    const endHigh = this.machHigh;
    if (this.tiltZ) {
      this.markFromBelow(i);
      const q = this.tiltZ;
      const at = (u: number, v: number, n: number): number => q[0]! * u + q[1]! * v + q[2]! * n + q[3]!;
      const z0 = at(sx, sy, sz);
      const z1 = at(x, y, z);
      if (endHigh === 0 && this.machLast === 0 && !(this.toolAxisByPlane && this.modalState() & MODAL_PLANE)) this.sideMove(this.tiltId, kind, z0, z1, len - Math.abs(z1 - z0) > 1e-6 * Math.max(1, len), line);
    }
    let est = false;
    if (endHigh !== 0 || this.machLast !== 0) {
      // 추정 높이에 닿거나 머무는 이동·거기서 출발한 급속은 추정 이동. 거기서 출발한 이송·호·드릴은 보통 이동(출발점만 추정)
      est = endHigh !== 0 || kind === MOVE_RAPID;
      // FLAG_START_EST = 출발점만 추정(끝점은 실제) — 추정 높이에서 출발한 급속은 추정 묶음이지만 끝점은 범위·급속 깊이 확인에 넣는다
      this.mb.flags[i] = this.mb.flags[i]! | (est ? FLAG_MACHINE_EST : 0) | (endHigh === 0 ? FLAG_START_EST : 0);
      if (endHigh !== 0) this.machFix.push(i + 1, endHigh);
      this.machLast = endHigh;
    }
    if (!est && kind !== MOVE_RAPID) this.safetyCut(line);
    if (this.spindleDir !== 0) this.spindleSeen = true;
    const sm = this.seenMax;
    if (x > sm[0]! && !(endHigh & 1)) sm[0] = x;
    if (y > sm[1]! && !(endHigh & 2)) sm[1] = y;
    if (z > sm[2]! && !(endHigh & 4)) sm[2] = z;
    let t = 0;
    const acc = this.toolAcc();
    if (acc.firstLine < 0) acc.firstLine = line;
    acc.moveCount++;
    if (kind === MOVE_RAPID) {
      t = ((this.timeLen >= 0 ? this.timeLen : len) / this.rapidFeed) * 60;
      this.rapidLen += len;
      this.rapidTime += t;
      acc.rapidLength += len;
    } else {
      const f = this.feed / this.feedDiv;
      if (this.feedMode === 93) t = f > 0 ? 60 / f : 0;
      else if (this.feedMode === 95) t = f > 0 && this.speed > 0 ? (len / (f * this.speed)) * 60 : 0;
      else t = f > 0 ? (len / f) * 60 : 0;
      if (!(f > 0)) this.noFeed(line);
      this.feedLen += len;
      this.feedTime += t;
      acc.feedLength += len;
    }
    acc.time += t;
    if (this.spin.on) {
      this.spin.way += len;
      this.spin.sec += t;
    }
    this.mb.time[i] = t + this.pendingTime;
    this.pendingTime = 0;
    // 마지막 이동(모서리 다듬기·접선 원호용) — 이동마다 새 객체를 만들지 않는다(100만 줄도 빠르게)
    const ls = this.lastSeg ?? (this.lastSeg = { i, kind, s: [0, 0, 0], e: [0, 0, 0], arc: arcIdx, t, curve: null, turn: false });
    ls.i = i;
    ls.kind = kind;
    ls.s[0] = sx;
    ls.s[1] = sy;
    ls.s[2] = sz;
    ls.e[0] = x;
    ls.e[1] = y;
    ls.e[2] = z;
    ls.arc = arcIdx;
    ls.t = t;
    ls.curve = null;
    ls.turn = false;
    if (this.limits) this.checkLimits(x, y, z, line, extraFlags, arcIdx);
    return true;
  }

  // ───────────── 모서리 다듬기(Heidenhain RND·CHF, Siemens RND·RNDM·CHF·CHR)와 접선 원호(Siemens CT) ─────────────

  /** 마지막으로 넣은 이동(출력 좌표) */
  protected lastSeg: LastSeg | null = null;
  /** 예약한 모서리 다듬기: 앞 이동(i)의 끝 모서리를 다음 직선·원호 이송과 잇는다 */
  private corner: { kind: CornerKind; size: number; line: number; plane: number; frame: number[] | null; i: number; feed?: number; label: string; linesOnly: boolean; alt?: number } | null = null;

  /**
   * 바로 앞 이동(직선·원호 이송)의 끝 모서리를 다음 직선·원호 이송과 둥글리기·모따기로 잇게 예약한다. 다음 이동을 넣을 때 앞 이동 끝을
   * 접점까지 줄이고 둥근 호(또는 모따기 직선)를 넣은 뒤 다음 이동을 접점에서 시작한다(프로그램 위치는 모서리 그대로 —
   * 증분 좌표의 기준이 바뀌지 않는다. 원호의 중심도 그대로). size는 프로그램 단위(좌표 변환의 배율을 곱한다), 0이면 모서리 그대로.
   * linesOnly(Heidenhain CHF·DIN/ISO G24 — 두 직선 사이에만 쓰는 모따기)면 원호와 만나는 모서리는 그대로 둔다.
   * 작업 평면 밖으로 움직이는 모서리(나선 포함)·앞뒤 요소보다 큰 값은 경고하고 모서리 그대로 둔다.
   * alt(569차): size가 앞뒤 요소보다 클 때 대신 쓰는 값(소수점 없는 G-code 값의 최소 입력 단위)
   */
  protected requestCorner(kind: CornerKind, size: number, line: number, plane: number, label: string, feed?: number, linesOnly = false, alt?: number): void {
    this.corner = null;
    if (!(size > 0)) return;
    const seg = this.lastSeg;
    if (!seg || seg.i !== this.mb.count - 1) {
      this.w.add(`${label}: 앞에 이동이 없어 그리지 않음`, line);
      return;
    }
    const prevArc = seg.kind === MOVE_ARC && (seg.arc >= 0 || !!seg.curve);
    if (!prevArc && (seg.kind !== MOVE_FEED || seg.arc >= 0)) {
      this.w.add(`${label}: 급속·구멍 이동 뒤 모서리는 그대로 그림`, line);
      return;
    }
    if (prevArc && linesOnly) {
      this.w.add(`${label}: 두 직선 사이에만 쓰는 모따기라 원호와 만나는 모서리는 그대로 그림`, line);
      return;
    }
    const { scale } = affinePlane(this.outXf, plane);
    this.corner = { kind, size: size * scale, line, plane, frame: this.tiltFrame(plane), i: seg.i, label, linesOnly, ...(feed !== undefined && feed > 0 ? { feed } : {}), ...(alt !== undefined ? { alt: alt * scale } : {}) };
  }

  /** 574차: 지금 좌표 변환이 평면 plane을 기울이면 그 평면의 축(planeFrame) — G-code 해석기는 자기 변환으로 */
  protected tiltFrame(plane: number): number[] | null {
    return planeFrame(this.outXf, plane);
  }

  /**
   * 예약한 모서리를 다음 요소와 함께 그린다 — emit의 앞머리와 기운 평면의 원호를 나누기 앞(cornerBefore)에서 부른다. E = 다음 요소의 끝점, arc = 다음 요소가 원호면 그 호(감기 앞 화면 좌표).
   * 다음 원호는 시작점을 접점으로 옮기므로 남은 중심각을 돌려준다(그대로면 받은 값, 직선이면 0).
   * 574차: 기운 평면(c.frame)이면 그 평면의 좌표에서, 회전축이 감긴 각이면 감기 앞 좌표에서 다듬는다 — 전에는 G68.2·ROT X에서 「작업 평면 밖」, A30에서 「앞에 이동이 없어」라며
   * 모서리를 그대로 두었고, 기운 평면의 원호는 마지막 조각하고만 다듬었다
   */
  private applyCorner(kind: number, E: readonly number[], extraFlags: number, arc: FlatArc | null): number {
    const c = this.corner!;
    this.corner = null;
    const same = arc ? arc.sweep : 0;
    const seg = this.lastSeg;
    if (!seg || seg.i !== c.i || seg.i !== this.mb.count - 1 || this.mb.tool[seg.i] !== this.tool) return same;
    if (extraFlags & (FLAG_MACHINE | FLAG_CYCLE) || (!arc && kind !== MOVE_FEED)) {
      this.w.add(`${c.label}: 뒤 요소가 직선·원호 이송이 아닌 모서리는 그대로 그림`, c.line);
      return same;
    }
    if (arc && c.linesOnly) {
      this.w.add(`${c.label}: 두 직선 사이에만 쓰는 모따기라 원호와 만나는 모서리는 그대로 그림`, c.line);
      return same;
    }
    if (seg.turn || (this.rotAxis !== null && !this.rotOff && this.angTo?.some((v, k) => v !== this.ang[k]))) {
      this.w.add(`${c.label}: 회전축을 감는 동안의 모서리는 그대로 그림`, c.line);
      return same;
    }
    const [a0, a1, a2] = PLANE_AXES[c.plane] ?? PLANE_AXES[0]!;
    const flat = (p: readonly number[]): readonly number[] => toFrame(c.frame, p, true);
    const S = flat(seg.s);
    const P = flat(seg.e);
    const T = flat(E);
    const prev = this.segArc(seg);
    const off = (a: FlatArc | null): boolean => !!a && (a.plane !== c.plane || a.tilted !== !!c.frame);
    const tol = 1e-7 * Math.max(1, Math.abs(P[a2]!));
    if (Math.abs(P[a2]! - S[a2]!) > tol || Math.abs(T[a2]! - P[a2]!) > tol || off(prev) || off(arc)) {
      this.w.add(`${c.label}: 작업 평면 밖으로 움직이는 모서리는 그대로 그림`, c.line);
      return same;
    }
    if (prev || arc) return this.arcCorner(c, S, P, T, prev, arc, a0, a1);
    const l1 = Math.hypot(P[a0]! - S[a0]!, P[a1]! - S[a1]!);
    const l2 = Math.hypot(T[a0]! - P[a0]!, T[a1]! - P[a1]!);
    if (l1 < 1e-9 || l2 < 1e-9) return same;
    const u1 = [(P[a0]! - S[a0]!) / l1, (P[a1]! - S[a1]!) / l1];
    const u2 = [(T[a0]! - P[a0]!) / l2, (T[a1]! - P[a1]!) / l2];
    const cr = u1[0]! * u2[1]! - u1[1]! * u2[0]!;
    const th = Math.atan2(Math.abs(cr), u1[0]! * u2[0]! + u1[1]! * u2[1]!);
    // 곧게 이어지면 다듬을 모서리가 없다
    if (th < 1e-6) return same;
    if (Math.PI - th < 1e-6) {
      this.w.add(`${c.label}: 되돌아가는 모서리는 그대로 그림`, c.line);
      return same;
    }
    // 모서리에서 접점까지 = 값 × 이 비율
    const per = c.kind === 'round' ? Math.tan(th / 2) : c.kind === 'chamferLeg' ? 1 : 1 / (2 * Math.cos(th / 2));
    const big = (q: number): boolean => q > l1 * (1 + 1e-9) + 1e-9 || q > l2 * (1 + 1e-9) + 1e-9;
    if (c.alt !== undefined && big(c.size * per)) c.size = c.alt;
    const d = c.size * per;
    if (big(d)) {
      this.w.add(`${c.label}: 값이 앞뒤 요소보다 커서 모서리 그대로 그림`, c.line);
      return same;
    }
    const t1 = [P[0]!, P[1]!, P[2]!];
    const t2 = [P[0]!, P[1]!, P[2]!];
    t1[a0] = P[a0]! - u1[0]! * d;
    t1[a1] = P[a1]! - u1[1]! * d;
    t2[a0] = P[a0]! + u2[0]! * d;
    t2[a1] = P[a1]! + u2[1]! * d;
    this.trimLast(t1, c.frame);
    let ctr: number[] | null = null;
    // 중심: 접점에서 도는 쪽(왼쪽으로 돌면 왼쪽 법선)으로 반지름만큼
    const sg = cr > 0 ? 1 : -1;
    if (c.kind === 'round') {
      ctr = [t1[0]!, t1[1]!, t1[2]!];
      ctr[a0] = t1[a0]! - u1[1]! * c.size * sg;
      ctr[a1] = t1[a1]! + u1[0]! * c.size * sg;
    }
    this.cornerPiece(c, t2, ctr, sg * th);
    return same;
  }

  /** 574차: 기운 평면의 원호를 조각으로 나누기 앞에 — 예약한 모서리가 있으면 그 원호와 다듬고(지금 자리는 접점으로) 남은 중심각을 돌려준다. E·c는 화면 좌표 */
  protected cornerBefore(E: readonly number[], c: readonly number[], plane: number, sweep: number, extraFlags: number): number {
    if (!this.corner || this.mb.full()) return sweep;
    return this.applyCorner(MOVE_ARC, E, extraFlags, { c, plane, sweep, tilted: true });
  }

  /** 마지막 요소가 원호면 그 호(감기 앞 화면 좌표) */
  private segArc(seg: LastSeg): FlatArc | null {
    const a = seg.arc;
    if (a < 0) return seg.curve;
    return { c: Array.from(this.mb.arcCenter.subarray(a * 3, a * 3 + 3)), plane: this.mb.arcPlane[a]!, sweep: this.mb.arcSweep[a]!, tilted: false };
  }

  /** 모서리의 호(ctr = 중심, sweep)나 모따기 직선을 t2까지(모서리 평면의 좌표) */
  private cornerPiece(c: NonNullable<NcEmitter['corner']>, t2: readonly number[], ctr: readonly number[] | null, sweep: number): void {
    const feed0 = this.feed;
    if (c.feed !== undefined) this.feed = c.feed;
    this.inCorner = true;
    if (ctr) this.emitFlatArc(c.frame, c.plane, ctr, sweep, t2, c.line);
    else {
      const e = toFrame(c.frame, t2, false);
      this.emit(MOVE_FEED, e[0]!, e[1]!, e[2]!, c.line);
    }
    this.inCorner = false;
    this.feed = feed0;
  }

  /** 평면 f(기운 평면의 축 — null이면 화면 평면)의 좌표로 적은 호를 쌓는다 */
  private emitFlatArc(f: number[] | null, plane: number, c: readonly number[], sweep: number, e: readonly number[], line: number): void {
    if (!f) return this.emitArc(plane, c, sweep, e[0]!, e[1]!, e[2]!, line);
    const pts: number[] = [];
    const n = arcPoints(toFrame(f, Array.from(this.pos), true), e, c, plane, sweep, Math.PI / 36, pts);
    const done = this.bentArc(toFrame(f, c, false), f, plane, sweep);
    for (let k = 0; k < n; k++) {
      const q = toFrame(f, pts.slice(k * 3, k * 3 + 3), false);
      this.emit(MOVE_FEED, q[0]!, q[1]!, q[2]!, line);
    }
    done();
  }

  /**
   * 원호가 낀 모서리(직선-원호·원호-직선·원호-원호, 작업 평면 안). Heidenhain RND·Siemens RND/RNDM은 두 요소에 접하는 원호,
   * Siemens CHR은 모서리에서 두 요소 위로 같은 거리(현 길이)인 두 점을 잇는 직선, CHF는 그 직선의 길이가 값이 되게 거리를 맞춘다.
   * 둥글리기 중심 = 두 요소를 도는 쪽으로 반지름만큼 옮긴 선·원의 교점 가운데 모서리에 가까운 것. 원호의 중심은 그대로 두고
   * 앞 원호는 끝을, 뒤 원호는 시작을 접점으로 옮긴다(기하는 corner.ts — MPR 윤곽 KR·KF와 함께 쓴다). S·P·T = 앞 요소 시작·모서리·뒤 요소 끝(모서리 평면의 좌표)
   */
  private arcCorner(c: NonNullable<NcEmitter['corner']>, S: readonly number[], P: readonly number[], T: readonly number[], prev: FlatArc | null, arc: FlatArc | null, a0: number, a1: number): number {
    const same = arc ? arc.sweep : 0;
    const arcOf = (a: FlatArc | null): { cx: number; cy: number; sweep: number } | null => {
      if (!a) return null;
      const q = toFrame(c.frame, a.c, true);
      return { cx: q[a0]!, cy: q[a1]!, sweep: a.sweep };
    };
    const A = cornerElem(S[a0]!, S[a1]!, P[a0]!, P[a1]!, arcOf(prev));
    const B = cornerElem(P[a0]!, P[a1]!, T[a0]!, T[a1]!, arcOf(arc));
    if (!A || !B) return same;
    let cut = cornerCut(A, B, P[a0]!, P[a1]!, c.kind, c.size);
    if (!cut.ok && cut.reason === 'too-big' && c.alt !== undefined) cut = cornerCut(A, B, P[a0]!, P[a1]!, c.kind, (c.size = c.alt));
    if (!cut.ok) {
      if (cut.reason === 'reverse') this.w.add(`${c.label}: 되돌아가는 모서리는 그대로 그림`, c.line);
      else if (cut.reason === 'too-big') this.w.add(`${c.label}: 값이 앞뒤 요소보다 커서 모서리 그대로 그림`, c.line);
      return same;
    }
    const to3 = (q: readonly [number, number]): number[] => {
      const v = [P[0]!, P[1]!, P[2]!];
      v[a0] = q[0];
      v[a1] = q[1];
      return v;
    };
    this.trimLast(to3(cut.t1), c.frame, A.arc ? A.dir * cut.angA : undefined);
    this.cornerPiece(c, to3(cut.t2), cut.fillet ? to3([cut.fillet.cx, cut.fillet.cy]) : null, cut.fillet?.sweep ?? 0);
    // 뒤 원호: 중심 그대로, 접점에서 끝까지
    return B.arc ? B.dir * (Math.abs(B.sweep) - cut.angB) : same;
  }

  /** 감기 앞 좌표 → 쌓는 점(회전축이 감겨 있으면 그 각만큼 돌린다) */
  private wound(p: readonly number[]): readonly number[] {
    if (!this.rotAxis || this.rotOff) return p;
    const w = [0, 0, 0];
    this.wrapPoint(p[0]!, p[1]!, p[2]!, this.ang, w);
    return w;
  }

  /**
   * 574차: 마지막 요소가 조각으로 나눈 원호일 때 끝을 t(모서리 평면 f의 좌표)로 줄인다 — 남은 중심각을 다시 5도 안쪽으로 나누고 남는 조각은 버린다.
   * 조각에 붙은 공구 교환·휴지 시간은 그대로 둔다. 줄인 길이를 돌려준다
   */
  private trimCurve(seg: LastSeg, t: readonly number[], f: number[] | null, sweep: number): number {
    const mb = this.mb;
    const cv = seg.curve!;
    const first = seg.i - cv.n + 1;
    const length = (n: number): number => {
      let l = 0;
      for (let k = first * 3; k < (first + n) * 3; k += 3) l += Math.hypot(mb.points[k + 3]! - mb.points[k]!, mb.points[k + 4]! - mb.points[k + 1]!, mb.points[k + 5]! - mb.points[k + 2]!);
      return l;
    };
    const was = length(cv.n);
    const n = Math.max(1, Math.min(cv.n, Math.ceil(Math.abs(sweep) / (Math.PI / 36) - 1e-9)));
    const pts: number[] = [];
    arcPoints(toFrame(f, seg.s, true), t, toFrame(f, cv.c, true), cv.plane, sweep, Math.abs(sweep) / n, pts);
    let extra = -seg.t;
    for (let k = 0; k < cv.n; k++) extra += mb.time[first + k]!;
    for (let k = 0; k < n; k++) {
      const q = this.wound(toFrame(f, pts.slice(k * 3, k * 3 + 3), false));
      for (let a = 0; a < 3; a++) mb.points[(first + k + 1) * 3 + a] = q[a]!;
      mb.time[first + k] = seg.t / n;
    }
    if (extra > 1e-4 * Math.max(1, seg.t)) mb.time[first] = mb.time[first]! + extra;
    mb.count = first + n;
    this.toolAcc().moveCount -= cv.n - n;
    seg.i = mb.count - 1;
    cv.n = n;
    this.bent[cv.row + 1] = n;
    this.bent[cv.row + 8] = cv.sweep = sweep;
    // 버린 조각을 가리키던 자리 번호
    for (const ev of this.compEvents) if (ev.move > mb.count) ev.move = mb.count;
    const fb = this.fromBelow;
    if (fb.length && fb[fb.length - 1]! > mb.count) fb[fb.length - 1] = mb.count;
    const hl = this.hLengths;
    if (hl.length && hl[hl.length - 3]! > mb.count) hl[hl.length - 3] = mb.count;
    return was - length(n);
  }

  /** 마지막 요소의 끝을 t(모서리 평면 f의 좌표)로 줄인다: 길이·시간도 줄인 만큼 덜고 지금 자리를 그 점으로. 원호면 새 중심각(sweep)도 */
  private trimLast(t: readonly number[], f: number[] | null, sweep?: number): void {
    const seg = this.lastSeg!;
    const n = toFrame(f, t, false);
    let oldLen: number;
    let newLen: number;
    let cutLen = -1;
    if (seg.arc >= 0 && sweep !== undefined) {
      const a = seg.arc;
      const ctr = [this.mb.arcCenter[a * 3]!, this.mb.arcCenter[a * 3 + 1]!, this.mb.arcCenter[a * 3 + 2]!];
      const plane = this.mb.arcPlane[a]!;
      oldLen = arcLength(seg.s, seg.e, ctr, plane, this.mb.arcSweep[a]!);
      newLen = arcLength(seg.s, n, ctr, plane, sweep);
      this.mb.arcSweep[a] = sweep;
    } else if (seg.curve && sweep !== undefined) {
      // 시간은 중심각의 비로
      oldLen = Math.abs(seg.curve.sweep);
      newLen = Math.abs(sweep);
      cutLen = this.trimCurve(seg, t, f, sweep);
    } else {
      oldLen = Math.hypot(seg.e[0] - seg.s[0], seg.e[1] - seg.s[1], seg.e[2] - seg.s[2]);
      newLen = Math.hypot(n[0]! - seg.s[0], n[1]! - seg.s[1], n[2]! - seg.s[2]);
    }
    const i = seg.i;
    const k = (i + 1) * 3;
    const w = this.wound(n);
    this.mb.points[k] = w[0]!;
    this.mb.points[k + 1] = w[1]!;
    this.mb.points[k + 2] = w[2]!;
    const dl = cutLen >= 0 ? cutLen : oldLen - newLen;
    const nt = this.feedMode === 93 || oldLen <= 0 ? seg.t : (seg.t * newLen) / oldLen;
    const dt = seg.t - nt;
    const acc = this.toolAcc();
    this.feedLen -= dl;
    this.feedTime -= dt;
    acc.feedLength -= dl;
    acc.time -= dt;
    const parts = seg.curve ? seg.curve.n : 1;
    for (let q = i - parts + 1; q <= i; q++) this.mb.time[q] = this.mb.time[q]! - dt / parts;
    seg.e[0] = n[0]!;
    seg.e[1] = n[1]!;
    seg.e[2] = n[2]!;
    seg.t = nt;
    this.pos[0] = n[0]!;
    this.pos[1] = n[1]!;
    this.pos[2] = n[2]!;
  }

  /** 마지막 요소 끝의 접선(작업 평면 plane의 두 축 — 단위 벡터). f = 기운 평면의 축(그 좌표로), 없으면 화면 좌표. 모르면 null */
  protected lastTangent(plane: number, f: number[] | null = null): [number, number] | null {
    const seg = this.lastSeg;
    if (!seg || seg.i !== this.mb.count - 1 || seg.turn) return null;
    const [a0, a1] = PLANE_AXES[plane] ?? PLANE_AXES[0]!;
    const e = toFrame(f, seg.e, true);
    const arc = this.segArc(seg);
    if (arc) {
      if (arc.plane !== plane || arc.tilted !== !!f) return null;
      const c = toFrame(f, arc.c, true);
      const du = e[a0]! - c[a0]!;
      const dv = e[a1]! - c[a1]!;
      const l = Math.hypot(du, dv);
      if (l < 1e-12) return null;
      return arc.sweep > 0 ? [-dv / l, du / l] : [dv / l, -du / l];
    }
    const s = toFrame(f, seg.s, true);
    const du = e[a0]! - s[a0]!;
    const dv = e[a1]! - s[a1]!;
    const l = Math.hypot(du, dv);
    return l < 1e-12 ? null : [du / l, dv / l];
  }

  /**
   * 접선 원호(Siemens CT): 지금 자리에서 앞 요소에 접하며 (x, y, z)(출력 좌표)로 가는 원호. 앞 요소가 없거나 끝점이 접선 위면 직선.
   * 공구 축 쪽 움직임은 나선처럼 함께 간다. 574차: 기운 평면이면 그 평면의 좌표에서 — 전에는 화면 XY에 비친 길로 셈해 원호가 평면을 벗어났다
   */
  protected emitTangentArc(plane: number, x: number, y: number, z: number, line: number, label: string): void {
    const [a0, a1, a2] = PLANE_AXES[plane] ?? PLANE_AXES[0]!;
    const f = this.tiltFrame(plane);
    const t = this.lastTangent(plane, f);
    const S = toFrame(f, Array.from(this.pos), true);
    const e = toFrame(f, [x, y, z], true);
    if (!t) {
      // 474차: 「직선으로 그림」은 그 직선이 한도 안일 때만(lineFits — 아래 emit과 같은 문턱) — 넘쳐 그리지 않으면 BAD_COORD 하나만
      if (this.lineFits(x, y, z)) this.w.add(`${label} 앞에 방향을 정할 요소가 없음 — 직선으로 그림`, line);
      this.emit(MOVE_FEED, x, y, z, line);
      return;
    }
    // 중심 = 시작 + n·k (n = 접선의 왼쪽 법선), |중심 - 끝| = |k|
    const wu = S[a0]! - e[a0]!;
    const wv = S[a1]! - e[a1]!;
    const dot = -t[1] * wu + t[0] * wv;
    if (Math.abs(dot) < 1e-12 * Math.max(1, Math.hypot(wu, wv))) {
      this.emit(MOVE_FEED, x, y, z, line);
      return;
    }
    const k = -(wu * wu + wv * wv) / (2 * dot);
    const cu = S[a0]! - t[1] * k;
    const cv = S[a1]! + t[0] * k;
    const ccw = k > 0;
    const TAU = Math.PI * 2;
    let sweep = Math.atan2(e[a1]! - cv, e[a0]! - cu) - Math.atan2(S[a1]! - cv, S[a0]! - cu);
    if (ccw) while (sweep <= 0) sweep += TAU;
    else while (sweep >= 0) sweep -= TAU;
    const c = [0, 0, 0];
    c[a0] = cu;
    c[a1] = cv;
    c[a2] = S[a2]!;
    this.emitFlatArc(f, plane, c, sweep, e, line);
  }

  private leaveMachHigh(x: number, y: number, z: number): void {
    const p = this.pos;
    if (this.machHigh & 1 && x !== p[0]) this.machHigh &= ~1;
    if (this.machHigh & 2 && y !== p[1]) this.machHigh &= ~2;
    if (this.machHigh & 4 && z !== p[2]) this.machHigh &= ~4;
  }

  /**
   * 기계 좌표 쪽 이동(G53·G28·G30·M91·SUPA·G74 등)인데 작업 원점의 기계 위치를 모를 때: mask 축 가운데 안전 높이 축
   * (machSafeAxes — 밀링 Z, 선반 X·Z)은 "안전 높이"(경로의 그 축 최댓값 + 여유, build에서 정한다)로 옮기고,
   * 나머지 축(밀링 X·Y — 기계 원점 방향을 알 수 없다)은 제자리에 둔다. 옮기지 않은 축 비트를 돌려준다.
   * 위치를 아직 모르는 첫 이동 전이면 이동 없이 시작점을 안전 높이로 둔다(뒤의 첫 진입이 위에서 내려오게).
   * to(557차) = 같은 블록에서 기계 위치를 아는 축이 가는 자리 — 안전 높이로 가는 이동의 끝점에 함께 쓴다(기본 제자리. 출력 변환 아래에서는 쓰지 않음)
   */
  protected machineRetract(mask: number, line: number, kind = MOVE_RAPID, to: ArrayLike<number> = this.pos): number {
    if (this.reach) {
      // 618차: 어디인지 모르는 자리다(기계 좌표로 셈하는 동안에는 안전 높이를 지어내지 않는다)
      const t = this.outPoint(this.pos).map((v, a) => (mask & (1 << a) ? this.reach!.lost : v));
      if (this.outXf) applyAffine(this.outInv!, t, t);
      this.emit(kind, t[0]!, t[1]!, t[2]!, line, FLAG_MACHINE);
      return 0;
    }
    const safe = mask & this.machSafeAxes;
    if (!safe) return mask;
    if (this.outXf) {
      // 기계 좌표는 좌표 변환 밖: 화면 좌표에서 물러나고 지금 자리를 변환 전 좌표로 되돌린다
      const xf = this.outXf;
      const inv = this.outInv!;
      applyAffine(xf, this.pos, this.pos);
      this.outXf = null;
      const r = this.machineRetract(mask, line, kind);
      this.outXf = xf;
      applyAffine(inv, this.pos, this.pos);
      return r;
    }
    const t = [to[0]!, to[1]!, to[2]!];
    const margin = this.displayInch ? 1 : 25;
    for (let a = 0; a < 3; a++) {
      if (!(safe & (1 << a))) continue;
      if (this.machHigh & (1 << a)) continue;
      const top = Number.isFinite(this.seenMax[a]!) ? this.seenMax[a]! : this.pos[a]!;
      // 프로그램 값과 우연히 같지 않게 조금 비튼 임시 값(build에서 고친다)
      t[a] = top + margin + 0.000123457;
    }
    if (this.mb.count === this.second && this.known !== 7) {
      // 첫 이동 전: 시작점을 안전 높이로
      for (let a = 0; a < 3; a++)
        if (safe & (1 << a)) {
          this.pos[a] = t[a]!;
          this.known |= 1 << a;
        }
      this.machHigh |= safe;
      this.machLast = this.machHigh;
      this.machFix.push(this.second, this.machHigh);
      return mask & ~safe;
    }
    // 이동 끝에서 안전 높이 비트를 켠다(emit이 leaveMachHigh 다음에 더한다)
    this.machPending = safe;
    this.emit(kind, t[0]!, t[1]!, t[2]!, line, FLAG_MACHINE);
    this.machPending = 0;
    return mask & ~safe;
  }
  /**
   * 631차: 축 bits의 지금 자리를 to로 안다(선반의 G50 X Z가 공구 끝이 선 자리를 적음). 이동은 없다. 아직 움직이지 않았으면 거기가 출발점이고,
   * 움직인 뒤면 다음 이동의 끝부터 새 자리에서 잰다(그려진 출발점은 앞 이동이 끝난 자리 그대로 — 공구 길이의 차이나 기준점의 어림한 자리만큼 다르다)
   */
  protected tipAt(bits: number, to: ArrayLike<number>): void {
    for (let a = 0; a < 3; a++) if (bits & (1 << a)) this.pos[a] = to[a]!;
    this.known |= bits;
    this.machHigh &= ~bits;
    if (this.mb.count !== this.second) return;
    this.machLast &= ~bits;
    for (let k = 0; k < this.machFix.length; k += 2) if (this.machFix[k] === this.second) this.machFix[k + 1]! &= ~bits;
    this.mb.setLast(this.pos[0]!, this.pos[1]!, this.pos[2]!);
  }
  /** machineRetract가 내는 이동이 끝날 때 켤 안전 높이 비트 */
  private machPending = 0;

  /** 끝에서 축 mask가 추정 안전 높이에 있는 이동(고정 사이클이 추정 높이였던 처음 높이로 돌아갈 때 — build에서 값을 고친다) */
  protected emitToEstimated(mask: number, kind: number, x: number, y: number, z: number, line: number, extraFlags = 0): boolean {
    this.machPending = mask;
    const ok = this.emit(kind, x, y, z, line, extraFlags);
    this.machPending = 0;
    return ok;
  }

  /** 호 이동: 중심 c(xyz, 직선 축 값은 시작점), 부호 있는 중심각 */
  protected emitArc(plane: number, c: readonly number[], sweep: number, x: number, y: number, z: number, line: number, extraFlags = 0): void {
    // 53차: 중심·중심각이 수가 아니거나 한도 밖이면 그리지 않는다(끝점은 emit이 본다)
    if (!(Math.abs(c[0]!) <= COORD_MAX && Math.abs(c[1]!) <= COORD_MAX && Math.abs(c[2]!) <= COORD_MAX && Number.isFinite(sweep))) {
      this.w.add(BAD_COORD, line);
      return;
    }
    if (this.outXf) return this.emitArcOut(plane, c, sweep, x, y, z, line, extraFlags);
    const s = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
    const e = [x, y, z];
    // 381차: 호의 바깥 점까지 한도 안이어야 그린다(넘으면 끝점·중심과 같은 경고 — 그 호만 빠지고 지금 자리는 그대로)
    if (!arcInLimit(s, e, c, plane, sweep)) {
      this.w.add(BAD_COORD, line);
      return;
    }
    const idx = this.mb.pushArc(c[0]!, c[1]!, c[2]!, plane, sweep);
    const len = arcLength(s, e, c, plane, sweep);
    if (!this.emit(MOVE_ARC, x, y, z, line, extraFlags, idx, len)) this.dropArc(idx);
  }

  /**
   * 418차: emitArc가 이 호를 한도 안이라 그리는지(중심·중심각, 끝점, 호가 지나는 범위 — emitArc·emitArcOut·emit과 같은 문턱).
   * 부르는 쪽은 「반원으로 그림」 같은 기하 알림을 이 셈이 참일 때만 낸다 — 넘쳐 그리지 않는 호에는 BAD_COORD 하나만 남게
   */
  protected arcFits(plane: number, c: readonly number[], sweep: number, x: number, y: number, z: number): boolean {
    if (!(Math.abs(c[0]!) <= COORD_MAX && Math.abs(c[1]!) <= COORD_MAX && Math.abs(c[2]!) <= COORD_MAX && Number.isFinite(sweep))) return false;
    if (!(Math.abs(x) <= COORD_MAX && Math.abs(y) <= COORD_MAX && Math.abs(z) <= COORD_MAX)) return false;
    const s = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
    const e = [x, y, z];
    const xf = this.outXf;
    if (!xf) return arcInLimit(s, e, c, plane, sweep);
    const info = affinePlane(xf, plane);
    // 평면을 벗어나는 출력 변환은 직선 조각으로 그린다(조각마다 emit이 본다)
    return !info.keeps || arcInLimit(this.outPoint(s), this.outPoint(e), this.outPoint(c), plane, sweep * info.sign);
  }

  /**
   * 420차: emit이 이 끝점까지의 직선을 한도 안이라 그리는지(프로그램 끝점, 출력 변환이면 화면 끝점도 — emit·emitOut과 같은 문턱).
   * 「~ 직선으로 그림」 같은 대신 그리기 알림은 이 셈이 참일 때만 낸다 — 넘쳐 그리지 않는 이동에는 BAD_COORD 하나만 남게
   */
  protected lineFits(x: number, y: number, z: number): boolean {
    if (!(Math.abs(x) <= COORD_MAX && Math.abs(y) <= COORD_MAX && Math.abs(z) <= COORD_MAX)) return false;
    if (!this.outXf) return true;
    const d = this.outPoint([x, y, z]);
    return Math.abs(d[0]!) <= COORD_MAX && Math.abs(d[1]!) <= COORD_MAX && Math.abs(d[2]!) <= COORD_MAX;
  }

  /** 이동으로 넣지 못한 호를 표에서 뺀다(앞에 끼운 모서리 둥글리기의 호는 남긴다) */
  private dropArc(idx: number): void {
    this.mb.dropArc(idx);
    const seg = this.lastSeg;
    if (seg && seg.arc > idx) seg.arc--;
  }

  /** 출력 변환 중의 호: 평면을 지키면 중심·방향을 옮긴 호로, 아니면 직선 조각으로 */
  private emitArcOut(plane: number, c: readonly number[], sweep: number, x: number, y: number, z: number, line: number, extraFlags: number): void {
    const xf = this.outXf!;
    const info = affinePlane(xf, plane);
    const s = [this.pos[0]!, this.pos[1]!, this.pos[2]!];
    const e = [x, y, z];
    if (!info.keeps) {
      this.w.add('좌표 변환 평면과 다른 평면의 원호는 직선 조각으로 그림', line);
      const cd = this.outPoint(c);
      if (this.corner) {
        const ed = this.outPoint(e);
        this.pos.set(this.outPoint(s));
        this.outXf = null;
        sweep = this.cornerBefore(ed, cd, plane, sweep, extraFlags);
        this.outXf = xf;
        applyAffine(this.outInv!, this.pos, this.pos);
        for (let a = 0; a < 3; a++) s[a] = this.pos[a]!;
      }
      const pts: number[] = [];
      const n = arcPoints(s, e, c, plane, sweep, Math.PI / 36, pts);
      const done = this.bentArc(cd, xf, plane, sweep, info.uniform);
      for (let k = 0; k < n; k++) this.emit(MOVE_FEED, pts[k * 3]!, pts[k * 3 + 1]!, pts[k * 3 + 2]!, line, extraFlags);
      done();
      return;
    }
    // 420차: 그릴 호(arcFits — 아래 arcInLimit·emit과 같은 문턱)에만 — 넘쳐 그리지 않을 호에는 BAD_COORD 하나만
    if (!info.uniform && this.arcFits(plane, c, sweep, x, y, z)) this.w.add('축마다 다른 배율의 원호는 타원 대신 반지름이 바뀌는 호로 그림', line);
    const sd = this.outPoint(s);
    const ed = this.outPoint(e);
    const cd = this.outPoint(c);
    const sw = sweep * info.sign;
    // 381차: 화면 좌표의 호(옮긴 시작·끝·중심과 방향)로 바깥 점을 본다 — 배율이면 프로그램 좌표에서는 안이어도 밖일 수 있다
    if (!arcInLimit(sd, ed, cd, plane, sw)) {
      this.w.add(BAD_COORD, line);
      return;
    }
    const idx = this.mb.pushArc(cd[0]!, cd[1]!, cd[2]!, plane, sw);
    const len = arcLength(sd, ed, cd, plane, sw);
    if (!this.emit(MOVE_ARC, x, y, z, line, extraFlags, idx, len)) this.dropArc(idx);
  }

  /**
   * 이동 first부터의 구멍을 구멍 표에 넣어도 되는지: 버린 이동이 없으면 그대로 넣고(길이 0 꼬리만 막혀도 다 그린 구멍이다), 버렸으면 쌓인 이동의 끝점이
   * 바닥 bottom(프로그램 좌표면 출력 변환을 걸어 본다)에 닿았을 때만 넣는다 — 복귀만 잘린 구멍은 남고 바닥 전에 잘린 구멍은 빠진다
   */
  protected holeDrawn(first: number, bottom: ArrayLike<number>): boolean {
    if (!this.movesLost) return true;
    const b = this.outPoint(bottom);
    const p = this.mb.points;
    for (let k = (first + 1) * 3; k <= this.mb.count * 3; k += 3) if (Math.hypot(p[k]! - b[0]!, p[k + 1]! - b[1]!, p[k + 2]! - b[2]!) < 1e-6) return true;
    return false;
  }

  /** 구멍(드릴 사이클) — 출력 변환 중이면 옮겨서 */
  protected pushHoleOut(top: ArrayLike<number>, bottom: ArrayLike<number>, line: number, cycle: number, first: number): void {
    this.mb.pushHole(this.outPoint(top), this.outPoint(bottom), line, this.tool, cycle, first);
  }

  /** 574차: 직선 조각으로 나눈 원호의 처음 모습(NcBentArcs) — [첫 이동, 이동 수, 중심 xyz, 법선 xyz, 중심각]을 이어 적음 */
  private bent: number[] = [];

  /**
   * 원호를 조각으로 쌓기 바로 앞에 부르고, 돌려준 함수를 다 쌓은 뒤에 부른다. c = 감기 앞 화면 좌표의 중심, m = 평면을 기울인 변환(없으면 화면 평면 그대로 — emitRot),
   * sweep = 변환 앞의 중심각, round = 축마다 배율이 같아 옮긴 뒤에도 호인지. 회전축이 감겨 있으면 그만큼 더 돌려 적는다. 이 원호에서 각이 바뀌면 호가 아니라 적지 않는다
   */
  protected bentArc(c: readonly number[], m: ArrayLike<number> | null, plane: number, sweep: number, round = true): () => void {
    const [a0, a1, a2] = PLANE_AXES[plane] ?? PLANE_AXES[0]!;
    const n = [0, 0, 0];
    n[a2] = 1;
    if (m) for (let i = 0; i < 3; i++) n[i] = m[((i + 1) % 3) * 3 + a0]! * m[((i + 2) % 3) * 3 + a1]! - m[((i + 2) % 3) * 3 + a0]! * m[((i + 1) % 3) * 3 + a1]!;
    const l = Math.hypot(n[0]!, n[1]!, n[2]!);
    const on = !!this.rotAxis && !this.rotOff;
    const flat = round && l > 0 && !(on && this.angTo?.some((v, k) => v !== this.ang[k]));
    const o = this.wound(ZERO3);
    const w = this.wound(n);
    const q = this.wound(c);
    const first = this.mb.count;
    const s = this.outPoint(this.pos);
    const time = this.feedTime;
    return () => {
      const mb = this.mb;
      const k = mb.count - first;
      const seg = this.lastSeg;
      if (k < 1 || !seg) return;
      let t = m ? this.feedTime - time : seg.t;
      if (m && this.feedMode === 93) {
        // G93의 F는 블록 하나의 시간이다 — 조각마다 세면 조각 수만큼 길어진다(감긴 각의 원호는 emitRot이 나눠 센다)
        const over = t - t / k;
        t /= k;
        this.feedTime -= over;
        this.toolAcc().time -= over;
        for (let i = first; i < mb.count; i++) mb.time[i] = mb.time[i]! - over / k;
      }
      if (!flat || mb.overflow) return;
      const row = this.bent.length;
      this.bent.push(first, k, q[0]!, q[1]!, q[2]!, (w[0]! - o[0]!) / l, (w[1]! - o[1]!) / l, (w[2]! - o[2]!) / l, sweep);
      seg.kind = MOVE_ARC;
      for (let a = 0; a < 3; a++) seg.s[a] = s[a]!;
      seg.t = t;
      seg.curve = { c: [c[0]!, c[1]!, c[2]!], plane, sweep, tilted: !!m, n: k, row };
    };
  }

  /** 모은 표(없으면 undefined) */
  private bentTable(): NcBentArcs | undefined {
    const b = this.bent;
    if (!b.length) return undefined;
    const pick = (at: number, w: number): number[] => b.filter((_, i) => i % 9 >= at && i % 9 < at + w);
    return { count: b.length / 9, move: Uint32Array.from(pick(0, 1)), moves: Uint32Array.from(pick(1, 1)), center: Float64Array.from(pick(2, 3)), normal: Float64Array.from(pick(5, 3)), sweep: Float64Array.from(pick(8, 1)) };
  }

  // ───────────────────────── 회전축 감기 ─────────────────────────

  /** 577차: 공구 방향 벡터(적지 않은 성분은 0)를 길이 1로 적는다. 길이가 없으면 방향이 아니다(false). 578차: 돌린 좌표계(xf) 안의 벡터는 좌표처럼 함께 돌린다 */
  protected logDir(v: readonly (number | undefined)[], line: number, xf: Affine | null): boolean {
    const [x = 0, y = 0, z = 0] = v;
    const w = xf ? [0, 1, 2].map((k) => xf[k * 3]! * x + xf[k * 3 + 1]! * y + xf[k * 3 + 2]! * z) : [x, y, z];
    const l = Math.hypot(w[0]!, w[1]!, w[2]!);
    if (!(l > 0 && l < Infinity)) return false;
    const u = w.map((k) => k / l);
    const up = isUpright(u);
    this.turnLog?.push(this.mb.count, u[0]!, u[1]!, u[2]!, 3);
    this.dirsSoFar().add(this.mb.count, line, u);
    this.byVector = true;
    this.lastVec = u;
    this.atPlane = null;
    this.vecOff = false;
    this.poseTo(u);
    this.setPose(line);
    if (this.kin) {
      // 똑바로 선 벡터면 기우는 축은 0도이고, 아니면 각을 모른다(같은 방향에 각이 두 짝이다)
      this.kinKnown = up ? (this.kinKnown & 4) | 3 : 0;
      if (up) this.kinAng[0] = this.kinAng[1] = 0;
      return true;
    }
    this.byDir = true;
    this.dirUp = up;
    return true;
  }

  /** 기록을 시작한다. 벡터나 맞춘 평면이 나오기 전: A·B가 0도인 동안(처음 각은 0도로 본다 — 576차)은 똑바로 서 있었고, 아닌 동안은 모른다 */
  private dirsSoFar(): DirLog {
    if (this.dirLog) return this.dirLog;
    const d = (this.dirLog = new DirLog(UPRIGHT, this.kin ? this.kinFlat : undefined));
    const t = this.tiltLog;
    for (let k = 0; k < t.length; k += 3) d.add(t[k]!, t[k + 1]!, t[k + 2] ? UPRIGHT : NO_DIR, NO_ANGLES, t[k + 2]! > 1 ? 6 : 0);
    return d;
  }

  /** 579차: 이 블록에서 공구가 기울지만 그 방향을 읽지 못한다(값이 모자란 A2= B2= C2=) — 다음 벡터나 각까지 모르는 방향이다 */
  protected loseDir(line: number): void {
    this.atPlane = null;
    this.byVector = false;
    this.losePose(line);
    if (this.kin) {
      this.kinKnown = 0;
      this.kinNote(line);
      return;
    }
    this.dirsSoFar().add(this.mb.count, line, NO_DIR);
    this.byDir = true;
    this.dirUp = false;
  }

  private zeroTilt(): boolean {
    return this.turnAt[0]! % 360 === 0 && this.turnAt[1]! % 360 === 0;
  }

  /** 방향을 읽지 못한다(다음 각·벡터·평면까지) */
  protected losePose(line: number): void {
    this.poseTo(NO_DIR);
    this.setPose(line);
  }

  /**
   * 581차: 공구가 각이 아닌 것(벡터·평면)으로 v를 본다. 비스듬히 기운 방향(X·Y 두 성분)에는 C축도 돌았을 것이라 C를 쓰는 프로그램이면 그 각을 모른다 —
   * 한 축만 기운 방향은 C가 그대로라고 본다(정한 것: 4축 기계와 `G69 G0 B0`으로 돌아오는 프로그램은 C를 적지 않는다)
   */
  private poseTo(v: readonly number[]): void {
    this.poseUp = isUpright(v);
    this.axLost &= ~3;
    const one = Math.abs(v[0]!) < 1e-6 || Math.abs(v[1]!) < 1e-6;
    if (this.cSeen && !this.poseUp && !(one && v.some((k) => k))) this.axLost |= 4;
  }

  /**
   * 581차: 상태가 바뀔 때마다 다음 이동의 표시를 정한다. 3축 깎기는 표시가 없는 이동만 깎는다.
   * - FLAG_TOOL_TILT: 공구가 기울었거나 모른다. 좌표계만 기울고 공구를 맞추지 않은 자리(G53.1이 없는 G68.2, ROT X)도 — 벡터로 방향을 정했으면 그 방향
   * - FLAG_OFF_WORK: 좌표가 공작물의 것이 아니다. 끝점 제어·기울인 평면·벡터·감기 가운데 하나가 있거나 A·B·C가 모두 0도일 때만 공작물의 것이다
   *   (평면을 켠 채 C만 따로 돌리면 그 좌표도 따라가지 않는다 — 0도 평면에서 `C90`으로 돌려 깎은 면이 0도의 면 위에 겹쳤다)
   * line·turned = 회전축이 도는 블록과 그 축(0도에서 360도로 가도 도는 동안은 기운다)
   */
  private setPose(line = -1, turned = 0): void {
    const lost = this.axMoved | this.axLost;
    const follow = this.tcp || (!!this.planeN && !this.planeLoose) || this.frameTilt || !!this.rotAxis || (this.byVector && !this.vecOff);
    const up = this.poseUp && !(lost & 3) && !this.frameLost && !((this.tilted || this.frameTilt) && !(this.byVector && this.frameTilt));
    const off = !!(this.axMoved & 4) || (!follow && !(up && !(lost & 4) && this.cAt % 360 === 0));
    const now = (up ? 0 : FLAG_TOOL_TILT) | (off ? FLAG_OFF_WORK : 0);
    const t = this.poseTurn;
    const at = this.mb.count;
    const was = this.stand;
    const stand = this.standOf(now);
    if (line >= 0) {
      if (line !== t.line || at !== t.at) Object.assign(t, { line, at, during: 0, before: this.pose, fresh: true, turning: false, stand: was });
      t.during |= t.before | now | (turned & 3 ? FLAG_TOOL_TILT : 0) | (turned && !follow ? FLAG_OFF_WORK : 0);
      t.turning ||= turned !== 0 || !sameStand(was, stand);
    } else if (at === t.at) t.during |= now;
    this.pose = now;
    if (!sameStand(was, stand) || was[4] !== stand[4]) this.stand = stand;
    if (!this.faceLog && !this.latheMode && (now || (line >= 0 && t.during))) {
      // 여기까지의 이동은 모두 똑바로 섰다
      this.faceLog = new FaceLog(was, this.wcs, this.wcsMoved ? this.axSet : this.known);
      this.axSet = 0;
    }
  }

  /**
   * 582차: 지금 자세(pose = setPose가 정한 표시). 같은 방향이면 같은 면이라 평면의 원점이나 평면 안의 회전은 보지 않는다(정한 것).
   * - 방향을 아는 공작물 좌표: 켜진 평면에 맞춘 공구, 벡터, 끝점 제어 동안의 각(기계 구조를 고른 때)
   * - 회전축이 멈춘 각: 평면·끝점 제어가 없는 A·B·C. 테이블이 도는 기계로 본다 — 머리가 도는 기계(구조를 고른 때)면 공구가 적힌 Z에서 벗어나 면이 아니다
   */
  private standOf(pose: number): Stance {
    const tip = this.tcp || (this.byVector && !this.vecOff) || (!!this.rotAxis && !this.rotOff);
    // 기울지 않은 평면은 원점과 Z 둘레만 달라 직선 축의 자리가 이어진다
    const axes = tip ? AXES_TIP : (this.planeN && !isUpright(this.planeN)) || this.frameTilt ? AXES_FRAME : AXES_RAW;
    if (!pose) return [STAND_UP, 0, 0, 1, axes];
    const lost: Stance = [STAND_LOST, 0, 0, 0, axes];
    // 공구가 그 평면에 수직이어도, 따라간다고 볼 수 없는 평면(planeLoose)이면 좌표를 모른다
    if (this.axMoved || this.frameLost || (this.planeN && this.planeLoose && !this.tcp)) return lost;
    const wound = !!this.rotAxis && !this.rotOff;
    if (!(pose & FLAG_OFF_WORK) && !wound) {
      const v = this.atPlane ? (this.tcp || (this.planeN && sameDir(this.atPlane, this.planeN)) ? this.atPlane : NO_DIR) : this.byVector ? this.lastVec : this.kin && (this.tcp || this.planeN) ? this.kinV : NO_DIR;
      return v.some((k) => k) && !isUpright(v) ? [STAND_DIR, v[0]!, v[1]!, v[2]!, axes] : lost;
    }
    if (this.axLost || this.atPlane || this.byVector || this.tcp || this.planeN || this.frameTilt) return lost;
    if (this.kin ? this.kinMoved || (this.kinKnown & ((1 << this.kin.outer) | (1 << this.kin.inner))) !== ((1 << this.kin.outer) | (1 << this.kin.inner)) : this.byDir && !this.dirUp) return lost;
    const at = (this.kin ? this.kinAng : [this.turnAt[0]!, this.turnAt[1]!, this.cAt]).map(wholeTurn);
    const free = this.kin ? this.headAxes | (7 & ~((1 << this.kin.outer) | (1 << this.kin.inner))) : 0;
    return at.some((v) => v) && !at.some((v, k) => v && free & (1 << k)) ? [STAND_TURN, at[0]!, at[1]!, at[2]!, axes] : lost;
  }

  /** 582차: 지금 면의 좌표계(화면 ← 면). 적힌 좌표가 그대로 면의 좌표면 null */
  private standFrame(): Affine | null {
    const at = [0, 0, 0];
    if (this.stand[0] === STAND_TURN) {
      if (!this.rotAxis) return null;
      // 감긴 각: 적힌 좌표를 그 각만큼 돌린 자리가 화면이다
      const col = [0, 1, 2].map((k) => {
        const w = [0, 0, 0];
        this.wrapPoint(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0, this.ang, w);
        return w;
      });
      this.wrapPoint(0, 0, 0, this.ang, at);
      return faceFrame(col[2]!.map((v, k) => v - at[k]!), at, col[0]!.map((v, k) => v - at[k]!));
    }
    const { m, off, at: from } = this.view;
    if (m) applyAffine(m, from, at);
    else for (let k = 0; k < 3; k++) at[k] = from[k]!;
    for (let k = 0; k < 3; k++) at[k] = at[k]! + off[k]!;
    // 평면이 켜져 있으면 그 평면의 X를 쓴다(면의 좌표 = 평면 안에 적은 좌표)
    const n = this.stand.slice(1, 4);
    return faceFrame(n, at, m && sameDir(planeNormal(m), n) ? [m[0]!, m[3]!, m[6]!] : undefined);
  }

  /** 582차: 작업 좌표계가 바뀌어 앞에 적은 축의 값은 새 좌표가 아니다 */
  protected wcsTurned(): void {
    this.axSet = 0;
    this.wcsMoved = true;
  }

  /** 582차: 화면 좌표로 옮긴 만큼 → 적는 좌표의 축마다 옮긴 만큼(0인지만 본다) */
  private written(x: number, y: number, z: number): [number, number, number] {
    const m = this.view.m;
    return m ? [m[0]! * x + m[3]! * y + m[6]! * z, m[1]! * x + m[4]! * y + m[7]! * z, m[2]! * x + m[5]! * y + m[8]! * z] : [x, y, z];
  }

  /** 582차: 쌓은 이동 i의 면을 적는다(d = 화면 좌표로 옮긴 만큼) */
  private faceNote(i: number, line: number, d: readonly [number, number, number]): void {
    const t = this.poseTurn;
    // 앞 블록의 모서리는 도는 블록을 읽을 때 들어가므로 돌기 앞의 자세다
    const back = this.inCorner && t.fresh;
    this.faceLog!.note(i, back ? t.stand : this.stand, this.wcs, !back && line === t.line && t.turning, this.written(...d), this.axSet, this.inDogleg, this.axFresh || (i === 0 && this.known !== 7), this.viewVer, () => this.standFrame());
    this.axFresh = false;
    if (!this.inDogleg) this.axSet = 0;
  }

  /** 581차: 이 줄의 다음 이동에 넣을 표시. 앞 블록의 모서리 호(RND)는 도는 블록의 이동을 넣을 때 먼저 들어가므로 앞 표시로 되돌린다 */
  private poseOf(line: number, kind: number, flags: number): number {
    const t = this.poseTurn;
    if (line !== t.line) return this.pose;
    // 582차: 고정 사이클 중에 회전축만 바꾼 블록(`B90.`)은 다 돈 뒤에 뚫는다 — 전에는 그 줄의 구멍까지 도는 중으로 보았다
    if (flags & FLAG_CYCLE && kind !== MOVE_RAPID) this.turnDone(line);
    if (t.fresh) {
      t.fresh = false;
      for (let i = t.at; i < this.mb.count; i++) this.mb.flags[i] = (this.mb.flags[i]! & ~(FLAG_TOOL_TILT | FLAG_OFF_WORK)) | t.before;
    }
    return t.during;
  }

  /** 584차: 사이클이 구멍 자리로 다 옮겼다 — 회전축도 다 돌았으니 이 줄의 뒤 이동(R 점으로 가는 급속부터)은 멈춘 각의 것이다 */
  protected turnDone(line: number): void {
    this.spun(true);
    const t = this.poseTurn;
    if (line !== t.line) return;
    t.during = this.pose;
    t.turning = false;
  }

  /** 581차: 좌표계를 공구에 맞춰 돌린다(Siemens TOROT·TOFRAME·PAROT — 읽지 않는다). 똑바로 선 공구면 기울지 않는다 */
  protected toolFrame(on: boolean): void {
    this.frameLost = on && this.pose !== 0;
    this.setPose();
  }

  /** 회전축 낱말 하나 이상을 적는다: v = 축마다 새 각(적지 않은 축은 undefined). 코드 10·52는 원점만 바꿔 지금 각은 그대로 */
  protected logTurn(v: readonly (number | undefined)[], line: number, code = 0): void {
    const was = [this.turnAt[0]!, this.turnAt[1]!, this.cAt];
    const rel = this.turnRel;
    // 608차: 평면에 맞춰 컨트롤러가 돌려 둔 축은 어디에서 도는지 모른다
    const lost = this.atPlane && !isUpright(this.atPlane) ? 7 : this.axLost;
    this.noteTurn(v, line, code);
    let turned = 0;
    for (let k = 0; k < 3; k++) {
      const x = v[k];
      const bit = 1 << k;
      if (x === undefined) continue;
      if (k === 2) this.cSeen = true;
      if (code === 92) {
        // 온 바퀴를 푸는 것(C720 → C0)이 아니면 그 뒤의 0도가 어느 쪽인지 모른다(kinTurn과 같음)
        if (!(Math.abs(Math.sin(((x - was[k]!) * Math.PI) / 360)) < 1e-6)) this.axMoved |= bit;
      } else if (code === 52) this.axMoved = x ? this.axMoved | bit : this.axMoved & ~bit;
      else if (code === 10) this.axMoved |= x ? bit : 0;
      if (code === 52 || code === 10) this.offMoved |= bit;
      if (code) continue;
      if (Math.abs(x - was[k]!) > 1e-9) turned |= bit;
      if (k === 2 && (turned | this.axLost) & 4) this.planeLoose = true;
      if (!(rel & bit)) this.axLost &= ~bit;
    }
    if (v[2] !== undefined && code !== 52 && code !== 10) this.cAt = v[2];
    if (!code) this.spinBy(v, was, (lost | this.offMoved) & ~rel, line);
    this.setPose(code ? -1 : line, turned);
  }

  /** 608차: 원점을 옮긴(G52 · G10) 뒤로 아직 각을 적지 않은 축의 비트 — 다음에 적는 각까지 얼마나 도는지 모른다 */
  private offMoved = 0;
  /** 608차: 회전축이 was에서 v로 돈다(lost = 지금 각을 모르는 축). 한 블록에 이어 적은 것(G28의 중간점과 기준점)은 차례로 돈 것이다 */
  private spinBy(v: readonly (number | undefined)[], was: readonly number[], lost: number, line: number): void {
    const s = this.spin;
    if (!s.on || s.line !== line || s.at !== this.mb.count) {
      this.spun();
      s.on = true;
      s.far = s.sum = s.axes = s.way = s.sec = 0;
      for (let k = 0; k < 3; k++) [s.by[k], s.from[k]] = [0, this.pos[k]!];
      s.lost = s.rapid = false;
      s.part = 1;
      s.at = this.mb.count;
      s.line = line;
    }
    let far = 0;
    let sum = 0;
    for (let k = 0; k < 3; k++) {
      if (v[k] === undefined) continue;
      if (lost & (1 << k)) s.lost = true;
      this.offMoved &= ~(1 << k);
      const d = Math.abs(v[k]! - was[k]!);
      if (!(d > 1e-9)) continue;
      s.axes |= 1 << k;
      s.by[k]! += d;
      far = Math.max(far, d);
      sum += d * d;
    }
    s.far += far;
    s.sum += Math.sqrt(sum);
  }

  private noteTurn(v: readonly (number | undefined)[], line: number, code: number): void {
    this.turnLog?.push(this.mb.count, v[0] ?? NaN, v[1] ?? NaN, v[2] ?? NaN, code);
    // 578차: 벡터로 정한 방향 뒤에 A·B 가운데 하나라도 적으면 적지 않은 축은 0도로 본다(정한 것 — 기우는 축이 둘인 기계는 드물다). C만 돌면 기울기는 그대로다
    const tilts = v[0] !== undefined || v[1] !== undefined;
    // 580차: 평면에 맞춰 돌린 축의 각은 모르므로 거기에 더한 증분도 모른다(똑바로 선 평면이면 0도부터)
    const off = !!this.atPlane && !isUpright(this.atPlane);
    const lost = off && !!(this.turnRel & 3);
    // 모르는 방향에서 돌아오는 블록의 가운데는 모른다(구조를 고른 때와 같은 답 — 평면이 없는 프로그램은 578차대로 바로 선다)
    const blind = off || (this.planed && (this.dirLog ? this.dirLog.lost : !(this.tiltLog[this.tiltLog.length - 1] ?? 1)));
    if (!code) {
      this.leaving = off;
      this.atPlane = null;
      for (let k = 0; k < 3; k++) if (v[k] !== undefined) this.planeTurned &= ~(1 << k);
    }
    if (this.kin) this.kinTurn(v, line, code);
    this.turnRel = 0;
    if (this.byDir && !code && tilts) this.turnAt[0] = this.turnAt[1] = 0;
    if (code !== 10 && code !== 52) for (let k = 0; k < 3; k++) this.turnAt[k] = v[k] ?? this.turnAt[k]!;
    if (code || this.kin) return;
    if (tilts) this.byDir = this.byVector = false;
    if (lost) {
      this.byDir = true;
      this.dirUp = false;
    }
    this.tiltNote(line, this.byDir ? this.dirUp : this.zeroTilt(), blind ? 6 : 0);
  }

  /** 구조를 고르지 않은 때: 이 블록에서 똑바로 섰거나(up) 모르는 방향이 됨 — 기록을 시작하지 않았으면 자리만 적어 둔다 */
  private tiltNote(line: number, up: boolean, why: DirWhy = 0): void {
    this.poseUp = up;
    if (!up && this.byDir) this.dirUp = false;
    if (this.dirLog) this.dirLog.add(this.mb.count, line, up ? UPRIGHT : NO_DIR, NO_ANGLES, up ? why : 0);
    else if (up !== !!(this.tiltLog[this.tiltLog.length - 1] ?? 1)) this.tiltLog.push(this.mb.count, line, up ? 1 + why : 0);
  }

  /** 579차: 기계 구조를 고른 때의 회전축 낱말(값은 logTurn과 같음). 증분은 지금 각을 아는 축만 */
  private kinTurn(v: readonly (number | undefined)[], line: number, code: number): void {
    for (let k = 0; k < 3; k++) {
      const x = v[k];
      const bit = 1 << k;
      if (x === undefined) continue;
      if (code === 92) {
        // G92 C0: 공구는 그대로이고 0도의 자리만 옮긴다 — 온 바퀴를 푸는 것(C720 → C0)이 아니면 그 뒤 각으로는 방향을 셈할 수 없다
        if (!(Math.abs(Math.sin(((x - this.kinAng[k]!) * Math.PI) / 360)) < 1e-6)) this.kinMoved |= bit;
        this.kinAng[k] = x;
      } else if (code === 52) this.kinMoved = x ? this.kinMoved | bit : this.kinMoved & ~bit;
      else if (!code) {
        const rel = this.turnRel & bit;
        this.kinAng[k] = rel ? this.kinAng[k]! + x - this.turnAt[k]! : x;
        if (!rel) this.kinKnown |= bit;
        this.byVector = false;
      }
    }
    this.kinNote(code ? -1 : line);
  }

  /** 579차: 지금 상태의 방향을 적는다. line = 이 블록이 도는 줄(-1 = 돌지 않고 상태만 바뀜) */
  private kinNote(line: number): void {
    const { outer, inner } = this.kin!;
    if (this.byVector) return;
    if (this.atPlane) return this.planeNote(line);
    const at = this.kinAng;
    const whole = (k: number): boolean => at[k]! % 360 === 0;
    const both = (1 << outer) | (1 << inner);
    const full = (this.kinKnown & both) === both;
    let why: DirWhy = 0;
    let ang = [NaN, NaN, NaN];
    let v: readonly number[] = NO_DIR;
    if (this.kinMoved || this.tcpSpatial || !whole(3 - outer - inner)) why = 3;
    else if (full) {
      ang = at.slice();
      const to = kinDir(this.kin!, at);
      why = !this.tcp ? 1 : this.tcpPlane ? 5 : 0;
      // 580차: 켜진 평면의 법선과 같은 각이면 끝점 제어가 없어도 좌표가 공구 끝이다(G53.1 대신 각을 손으로 적는 꼴)
      if (this.tcp || isUpright(to) || (this.planeN && sameDir(to, this.planeN))) v = to;
      else if (this.tilted) why = 2;
    } else if (outer === 2 && this.kinKnown & (1 << inner) && whole(inner)) v = UPRIGHT;
    else why = this.tilted ? 2 : 4;
    this.poseUp = isUpright(v);
    this.kinV = v;
    if (!this.dirLog && full && isUpright(v)) {
      this.kinFlat = ang;
      return;
    }
    if (this.leaving && line >= 0 && v !== NO_DIR) why = 6;
    this.leaving = false;
    (this.dirLog ??= new DirLog(UPRIGHT, this.kinFlat)).add(this.mb.count, line, v, ang, why);
  }

  /** 579차: 공구 끝점 제어를 켜고 끈다. plane = PATHCTRL VECTOR, spatial = AXIS SPAT(FUNCTION TCPM만) */
  protected setTcp(on: boolean, plane = false, spatial = false): void {
    if (this.tcp === on && this.tcpPlane === plane && this.tcpSpatial === spatial) return;
    this.tcp = on;
    this.tcpPlane = plane;
    this.tcpSpatial = spatial;
    this.stateNote();
    if (!on) this.vecOff = this.byVector;
    this.setPose();
  }

  /** 돌지 않고 상태(끝점 제어·평면)만 바뀐 자리 */
  private stateNote(): void {
    if (this.kin) this.kinNote(-1);
    else if (this.atPlane) this.planeNote(-1);
  }

  /** 켜진 평면이 기울었는가(읽지 못한 평면도) */
  private get tilted(): boolean {
    return !!this.planeN && !isUpright(this.planeN);
  }

  /** 기울인 작업 평면을 정해 두었거나 그 평면에 맞춘 채인가 */
  protected get planeSet(): boolean {
    return !!(this.planeN || this.atPlane);
  }

  /** 공구가 지금 똑바로 서 있다고 아는가 */
  protected get stands(): boolean {
    if (this.atPlane) return isUpright(this.atPlane);
    if (!this.kin) return this.byDir ? this.dirUp : this.zeroTilt();
    return (this.kinKnown & 3) === 3 && !(this.kinMoved & 3) && this.kinAng[0]! % 360 === 0 && this.kinAng[1]! % 360 === 0;
  }

  /**
   * 580차: 작업 평면을 r로 기울이거나(G68.2·CYCLE800·PLANE — undefined = 그리지 않는 꼴) 끈다(null). 끄기만 해서는 회전축이 돌지 않는다.
   * turn = 이 블록에서 컨트롤러가 회전축도 돌리는가: true면 공구가 평면의 법선으로(끄면 똑바로) 서고, false면 공구는 그대로, null이면 돌렸는지 알 수 없다.
   * 컨트롤러가 두 짝의 각 가운데 무엇을 고르든 방향은 법선 하나라 기계 구조가 필요 없다
   */
  protected setPlane(r: Affine | null | undefined, turn: boolean | null): void {
    if (this.latheMode || (r === null && !this.planeN && !turn)) return;
    if (this.faceLog) this.axSet = 0;
    this.planeN = r === null ? null : r ? planeNormal(r) : NO_DIR;
    this.planeTurned = 0;
    // 582차: C축의 각을 모를 때도(비스듬한 평면에서 돌아온 뒤) 맞추지 않은 평면은 따라간다고 볼 수 없다
    this.planeLoose = this.cAt % 360 !== 0 || (this.axLost & 4) > 0;
    if (turn) this.turnTool(this.planeN ?? UPRIGHT);
    else if (turn === null && !(this.stands && (!this.planeN || isUpright(this.planeN)))) this.turnTool(NO_DIR);
    else this.stateNote();
    // 581차: 끄면서 되돌리거나(PLANE RESET TURN) 각이 모두 0인 평면으로 돌리면(CYCLE800의 기본 자리) C축도 0도로 돌아온다
    if (turn && (!r || (Math.abs(r[0]! - 1) < 1e-9 && Math.abs(r[8]! - 1) < 1e-9)) && r !== undefined) {
      this.cAt = 0;
      this.axLost = 0;
    }
    this.setPose();
  }

  /** 580차: 켜진 평면에 공구를 맞춘다(G53.1·G53.6·Haas G253) */
  protected alignTool(): void {
    if (this.planeN) this.turnTool(this.planeN);
  }

  /** 컨트롤러가 회전축을 돌려 공구가 v(0 0 0 = 모름)로 선다. line = 이동과 함께 도는 줄(-1 = 제자리에서) */
  private turnTool(v: readonly number[], line = -1): void {
    const up = isUpright(v);
    // 608차: 몇 도를 도는지는 기계의 꼴에 달렸다
    if (this.atPlane ? !sameDir(v, this.atPlane) : !(up && this.zeroTilt())) this.rotDim++;
    this.atPlane = v;
    this.planed = true;
    this.byVector = false;
    this.poseTo(v);
    this.planeLoose = false;
    if (up) this.turnAt[0] = this.turnAt[1] = 0;
    if (v.some((k) => k)) this.turnLog?.push(this.mb.count, v[0]!, v[1]!, v[2]!, 3);
    if (this.kin) {
      this.kinKnown = up ? 3 : 0;
      if (up) this.kinAng[0] = this.kinAng[1] = 0;
    } else {
      this.byDir = true;
      this.dirUp = up;
    }
    this.planeNote(line);
    this.setPose(line);
  }

  /** 580차: 평면에 맞춰 선 공구를 적는다. 평면을 끄거나 다른 평면을 정하면(아직 맞추지 않음) 좌표가 공구 끝이 아닐 수 있어 끝점 제어 동안에만 안다(각으로 적은 5축과 같음) */
  private planeNote(line: number): void {
    const v = this.atPlane!;
    const up = isUpright(v);
    const known = v.some((k) => k);
    const seen = up || (known && (this.tcp || (!!this.planeN && sameDir(v, this.planeN))));
    if (!this.dirLog && (up || (!this.kin && !known))) {
      if (this.kin) this.kinFlat = [0, 0, NaN];
      else this.tiltNote(line, up);
      return;
    }
    this.dirsSoFar().add(this.mb.count, line, seen ? v : NO_DIR, NO_ANGLES, seen ? (up || line < 0 ? 0 : 6) : this.planeN || !known ? 2 : 1);
  }

  /** 580차: 회전축을 평면이 셈한 각(Q120~Q122)으로 돌린다(PLANE … STAY 뒤의 `L A+Q120 C+Q122`). bits = 그렇게 적은 축, bad = 맞지 않는 짝(`A+Q122`·`A-Q120`)이 섞임 */
  protected turnToPlane(bits: number, bad: boolean, line: number): void {
    const n = this.planeN;
    if (n && !bad && this.atPlane && sameDir(this.atPlane, n)) return;
    const b = (this.planeTurned |= bits);
    if (b === 4 && !bad && this.stands) return;
    // 두 축을 돌렸으면 평면에 맞는다. 하나만이면 그 축이 도는 원 위에 법선이 있을 때만(4축 기계의 `L A+Q120`)
    const one = b === 1 || b === 2 ? b - 1 : -1;
    const done = !!n && !bad && (one < 0 ? b !== 4 : Math.abs(n[one]!) < 1e-6 && this.turnAt[2]! % 180 === 0);
    this.turnTool(done ? n! : NO_DIR, line);
  }

  /** 579차: 회전축 k를 컨트롤러가 셈한 각으로 돌린다(이 글에 없는 PLANE의 `L A+Q120`) */
  protected loseTurn(k: number): void {
    this.axLost |= 1 << k;
    this.spin.lost = true;
    this.setPose();
    if (!this.kin) return;
    this.kinKnown &= ~(1 << k);
    this.byVector = false;
    this.kinNote(-1);
  }

  /** 회전축 감기를 켠다(해석 시작 전에) */
  protected setRotary(o: NcRotaryOptions): void {
    const ax = new Int8Array(3);
    const def = ['x', 'y', 'z'] as const;
    (['A', 'B', 'C'] as const).forEach((k, i) => {
      const v = o[k] === undefined ? def[i] : o[k];
      ax[i] = v === null ? -1 : (AXIS_INDEX[v] ?? -1);
    });
    this.rotAxis = ax;
    this.rotSign = o.reverse ? -1 : 1;
    if (o.center) this.rotCenter = [o.center[0], o.center[1], o.center[2]];
    this.rotStep = o.stepDeg && o.stepDeg > 0.01 ? o.stepDeg : 2;
    this.setPose();
  }

  /** 감아야 하는지(각이 0이 아니거나 이번 이동에서 바뀜) */
  private rotActive(): boolean {
    const a = this.ang;
    const t = this.angTo;
    if (t && (t[0] !== a[0] || t[1] !== a[1] || t[2] !== a[2])) return true;
    return a[0] !== 0 || a[1] !== 0 || a[2] !== 0;
  }

  /**
   * 571차: 감기를 끄거나(on) 다시 켠다. 감는 동안의 자리는 직선 축 값이고 끈 동안의 자리는 공작물 위의 점이라, 바뀌는 그때 지금 자리를 옮겨 적는다 —
   * 전에는 A90에서 G49를 지나면 뒤의 한 축만 적은 이동이 다른 곳으로 뛰었다. 공구는 움직이지 않으므로 이동은 없다
   */
  protected holdRot(bit: number, on: boolean): void {
    const was = this.rotOff;
    this.rotOff = on ? was | bit : was & ~bit;
    if (!was === !this.rotOff || !this.rotAxis) return;
    this.setPose();
    if (this.known !== 7) return;
    const w = [0, 0, 0];
    this.wrapPoint(this.pos[0]!, this.pos[1]!, this.pos[2]!, this.ang, w, !!was);
    for (let a = 0; a < 3; a++) this.pos[a] = w[a]!;
  }

  /**
   * 직선 축 좌표 p를 각 ang(도)만큼 감는다(out에). back이면 거꾸로 푼다.
   * 571차: A → B → C 차례로 돈다(R = R_C·R_B·R_A) — 두 축을 함께 쓰는 흔한 기계는 C 회전 판이 기우는 A(B) 판 위에 있고 공작물은 C 위에 있어, 공작물에서 본 공구는
   * 기울기가 먼저이고 회전이 나중이다. 전에는 거꾸로(C → B → A)라 A90 C90의 X10 Z10이 (0,-10,10)이었다(그 기계에서는 (10,10,0))
   */
  protected wrapPoint(px: number, py: number, pz: number, ang: ArrayLike<number>, out: number[], back = false): void {
    const c = this.rotCenter;
    const q = [px - c[0]!, py - c[1]!, pz - c[2]!];
    const axes = this.rotAxis;
    if (axes)
      for (let n = 0; n < 3; n++) {
        const k = back ? 2 - n : n;
        const ax = axes[k]!;
        const deg = back ? -ang[k]! : ang[k]!;
        if (ax < 0 || deg === 0) continue;
        const t = ((this.rotSign * deg) / 180) * Math.PI;
        const cs = Math.cos(t);
        const sn = Math.sin(t);
        const i = (ax + 1) % 3;
        const j = (ax + 2) % 3;
        const u = q[i]!;
        const v = q[j]!;
        q[i] = u * cs - v * sn;
        q[j] = u * sn + v * cs;
      }
    out[0] = q[0]! + c[0]!;
    out[1] = q[1]! + c[1]!;
    out[2] = q[2]! + c[2]!;
  }

  /**
   * 회전축이 감긴 이동: 직선 축·각을 함께 고르게 바꾸며 잘게 나눠 넣는다. 여기서는 직선 축이 간 시간만 넣고, 도는 시간은 블록이 끝날 때 더한다
   * (608차 spun — 감지 않아도 시간은 같다. 전에는 1도를 1 mm로 보아 급속으로 90도를 도는 것이 0.54초였다)
   */
  private emitRot(kind: number, x: number, y: number, z: number, line: number, extraFlags: number, arcIdx: number, arcLen: number): boolean {
    const p = this.pos;
    const a0 = [this.ang[0]!, this.ang[1]!, this.ang[2]!];
    const a1 = this.angTo ? [this.angTo[0]!, this.angTo[1]!, this.angTo[2]!] : a0;
    const bent = arcIdx < 0 ? null : this.bentArc(Array.from(this.mb.arcCenter.subarray(arcIdx * 3, arcIdx * 3 + 3)), null, this.mb.arcPlane[arcIdx]!, this.mb.arcSweep[arcIdx]!);
    this.angTo = null;
    const w = [0, 0, 0];
    if (this.known !== 7 && this.mb.count === this.second) {
      this.entry = -1;
      if (!(this.known & 1)) p[0] = x;
      if (!(this.known & 2)) p[1] = y;
      if (!(this.known & 4)) p[2] = z;
      this.wrapPoint(p[0]!, p[1]!, p[2]!, a0, w);
      this.mb.setLast(w[0]!, w[1]!, w[2]!);
    }
    const s = [p[0]!, p[1]!, p[2]!];
    const e = [x, y, z];
    // 회전축 감기 중의 안전 높이(추정)는 값을 고치지 않고 표시만 한다
    if (this.machHigh !== 0) this.leaveMachHigh(x, y, z);
    if (this.machPending !== 0) this.machHigh |= this.machPending;
    const startEst = this.machLast !== 0;
    const estFlag = this.machHigh !== 0 || (startEst && kind === MOVE_RAPID) ? FLAG_MACHINE_EST : 0;
    this.machLast = this.machHigh;
    const dA = [a1[0]! - a0[0]!, a1[1]! - a0[1]!, a1[2]! - a0[2]!];
    const dlin = arcLen >= 0 ? arcLen : Math.hypot(x - s[0]!, y - s[1]!, z - s[2]!);
    const combined = Math.hypot(dlin, dA[0]!, dA[1]!, dA[2]!);
    p[0] = x;
    p[1] = y;
    p[2] = z;
    this.ang[0] = a1[0]!;
    this.ang[1] = a1[1]!;
    this.ang[2] = a1[2]!;
    if (combined < 1e-12) return false;
    let n = Math.max(1, Math.ceil(Math.max(Math.abs(dA[0]!), Math.abs(dA[1]!), Math.abs(dA[2]!)) / this.rotStep - 1e-9));
    let pts: number[] | null = null;
    if (arcIdx >= 0) {
      // 호는 직선 축에서 나눈 점을 감는다(감긴 호는 더 이상 평면 호가 아니므로 직선 조각으로)
      const mb = this.mb;
      const c = [mb.arcCenter[arcIdx * 3]!, mb.arcCenter[arcIdx * 3 + 1]!, mb.arcCenter[arcIdx * 3 + 2]!];
      const sweep = mb.arcSweep[arcIdx]!;
      n = Math.max(n, Math.ceil(Math.abs(sweep) / (Math.PI / 36) - 1e-9));
      pts = [];
      n = arcPoints(s, e, c, mb.arcPlane[arcIdx]!, sweep, Math.abs(sweep) / n, pts);
      mb.arcCount--;
    }
    if (n > 100000) n = 100000;
    const pieceKind = kind === MOVE_ARC ? MOVE_FEED : kind;
    // 직선 축의 시간
    let t = 0;
    if (kind === MOVE_RAPID) t = (dlin / this.rapidFeed) * 60;
    else {
      const f = this.feed / this.feedDiv;
      if (this.feedMode === 93) t = f > 0 ? 60 / f : 0;
      else if (this.feedMode === 95) t = f > 0 && this.speed > 0 ? (dlin / (f * this.speed)) * 60 : 0;
      else t = f > 0 ? (dlin / f) * 60 : 0;
      if (!(f > 0)) this.noFeed(line);
    }
    if (this.spin.on) {
      this.spin.way += dlin;
      this.spin.sec += t;
    }
    const wcs = extraFlags & FLAG_MACHINE ? 255 : this.wcs;
    const sp = this.spindleDir === 4 ? -this.speed : this.spindleDir === 3 ? this.speed : 0;
    const flags = this.flags() | extraFlags | estFlag | this.poseOf(line, kind, extraFlags);
    const modal = this.modalState();
    const hN = this.tlc ? this.hNum : -1;
    const dN = this.comp ? this.dNum : -1;
    if (kind !== MOVE_RAPID && !estFlag) this.safetyCut(line);
    if (this.spindleDir !== 0) this.spindleSeen = true;
    const acc = this.toolAcc();
    if (acc.firstLine < 0) acc.firstLine = line;
    let lx = this.mb.lastX();
    let ly = this.mb.lastY();
    let lz = this.mb.lastZ();
    let len = 0;
    let done = 0;
    const first = this.mb.count;
    const ang = [0, 0, 0];
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      let qx: number;
      let qy: number;
      let qz: number;
      if (pts) {
        qx = pts[(k - 1) * 3]!;
        qy = pts[(k - 1) * 3 + 1]!;
        qz = pts[(k - 1) * 3 + 2]!;
      } else {
        qx = s[0]! + (e[0]! - s[0]!) * f;
        qy = s[1]! + (e[1]! - s[1]!) * f;
        qz = s[2]! + (e[2]! - s[2]!) * f;
      }
      ang[0] = a0[0]! + dA[0]! * f;
      ang[1] = a0[1]! + dA[1]! * f;
      ang[2] = a0[2]! + dA[2]! * f;
      this.wrapPoint(qx, qy, qz, ang, w);
      // 출발점만 추정: 이송은 첫 조각에, 추정 급속은 끝점이 실제인 마지막 조각에 FLAG_START_EST
      const startOnly = startEst && this.machHigh === 0 && (estFlag ? k === n : k === 1);
      const i = this.mb.push(pieceKind, w[0]!, w[1]!, w[2]!, line, this.tool, this.feed / this.feedDiv, sp, startOnly ? flags | FLAG_START_EST : flags, wcs, -1, modal, hN, dN);
      if (i < 0) {
        this.movesLost = true;
        break;
      }
      this.pace?.push(i, this.blocks);
      if (this.faceLog) this.faceNote(i, line, [w[0]! - lx, w[1]! - ly, w[2]! - lz]);
      len += Math.hypot(w[0]! - lx, w[1]! - ly, w[2]! - lz);
      lx = w[0]!;
      ly = w[1]!;
      lz = w[2]!;
      this.mb.time[i] = t / n + this.pendingTime;
      this.pendingTime = 0;
      acc.moveCount++;
      done = k;
    }
    if (done) this.pace?.turned.push(first, done, dA[0] || dA[1] || dA[2] ? 1 : 0);
    // 571차: 옆이나 밑에서 본 이동은 화면 Z가 공구 축이 아니라 급속 안전 검사에서 뺀다(43차와 같은 길) — 전에는 축 둘레를 도는 급속마다
    // 「가장 깊은 절삭보다 아래로 내려감」이 나왔다. Z 둘레만 도는 각은 높이가 그대로라 전처럼 본다
    if (this.rotAxis!.some((ax, k) => (ax === 0 || ax === 1) && (a0[k] !== 0 || a1[k] !== 0))) {
      this.markFromBelow(first);
      // 572차: 각이 그대로인 이동은 같은 각에서 깎은 것과 프로그램 Z로 견준다(도는 급속은 전처럼 보지 않음)
      if (!dA[0] && !dA[1] && !dA[2] && this.machHigh === 0 && !startEst && !(this.toolAxisByPlane && modal & MODAL_PLANE)) {
        const g = this.sideAng;
        if (g[3]! < 0 || g[0] !== a0[0] || g[1] !== a0[1] || g[2] !== a0[2]) this.sideAng = [a0[0]!, a0[1]!, a0[2]!, this.sideId(a0.map((v) => v.toFixed(6)).join())];
        this.sideMove(this.sideAng[3]!, kind, s[2]!, z, dlin - Math.abs(z - s[2]!) > 1e-6 * Math.max(1, dlin), line);
      }
    }
    // 이동 한도에 막혔으면 쌓은 조각만큼만 센다(그 뒤로는 이 자리를 읽는 블록이 없다)
    if (done < n) {
      t = (t * done) / n;
      this.spin.part = done / n;
    }
    if (kind === MOVE_RAPID) {
      this.rapidLen += len;
      this.rapidTime += t;
      acc.rapidLength += len;
    } else {
      this.feedLen += len;
      this.feedTime += t;
      acc.feedLength += len;
    }
    acc.time += t;
    // 574차: 마지막 요소(감기 앞 좌표 — 모서리 다듬기·접선 원호용). 도는 이동은 turn
    if (done) {
      this.lastSeg = { i: this.mb.count - 1, kind: pieceKind, s: [s[0]!, s[1]!, s[2]!], e: [x, y, z], arc: -1, t, curve: null, turn: !!(dA[0] || dA[1] || dA[2]) };
      bent?.();
    }
    return true;
  }

  // ───────────────────────── 반경 보정 기록 ─────────────────────────

  /**
   * 보정 상태(this.comp)나 반지름이 바뀌었을 때 부른다. radius를 모르면 build()에서 공구 지름(D 번호 → 공구 번호 차례)으로 찾는다.
   * 다음에 만드는 이동부터 적용된다.
   */
  protected noteComp(plane: number, line: number, radius?: number, source = '', d = -1, tip?: CompTip, slot?: string, delta = 0): void {
    const evs = this.compEvents;
    const last = evs[evs.length - 1];
    if (!last && this.comp === 0) return;
    const ev: CompEvent = { move: this.mb.count, side: this.comp, plane, radius, source, d, tool: this.tool, line, ...(tip ? { tip } : {}), ...(slot ? { slot } : {}), ...(delta ? { delta } : {}) };
    if (this.comp === 1 || this.comp === 2) {
      this.compAng = [this.ang[0]!, this.ang[1]!, this.ang[2]!];
      const f = this.compFrame(plane);
      if (f) ev.frame = f;
      else if (this.compMirrored(plane, line)) ev.mirror = true;
    }
    const sameTip = (a?: CompTip, b?: CompTip): boolean => a?.tool === b?.tool && a?.orientation === b?.orientation && a?.source === b?.source;
    if (last && last.side === ev.side && last.plane === ev.plane && last.radius === ev.radius && last.d === ev.d && last.tool === ev.tool && sameTip(last.tip, ev.tip) && last.mirror === ev.mirror && String(last.frame) === String(ev.frame)) return;
    if (last && last.move === ev.move) evs[evs.length - 1] = ev;
    else evs.push(ev);
  }

  /**
   * 47차: 보정 평면 plane에서 지금 좌표 변환이 평면 안 방향을 바꾸면(한 축 대칭 — 두 축 대칭·회전은 바꾸지 않음) 표시 좌표의 보정 쪽을
   * 프로그램의 G41/G42(RL/RR)와 반대로 셀지. 방언마다 설명서 근거가 있을 때만 true(해석기가 덮어쓴다 — 기본은 그대로)
   */
  protected compMirrored(_plane: number, _line: number): boolean {
    return false;
  }

  /** 572차: 보정 평면이 기울었으면 그 평면의 축(planeFrame) — G-code 해석기는 자기 변환으로 부른다. 573차: 회전축이 감겨 있으면 그 각만큼 더 돈 축 */
  protected compFrame(plane: number, xf: Affine | null = this.outXf): number[] | null {
    if (this.rotAxis === null || this.rotOff || !this.rotActive()) return planeFrame(xf, plane);
    const o = [0, 0, 0];
    this.wrapPoint(0, 0, 0, this.ang, o);
    const m = new Float64Array(12);
    for (let j = 0; j < 3; j++) {
      const q = [0, 0, 0];
      if (xf) this.wrapPoint(xf[j]!, xf[3 + j]!, xf[6 + j]!, this.ang, q);
      else this.wrapPoint(+(j === 0), +(j === 1), +(j === 2), this.ang, q);
      for (let i = 0; i < 3; i++) m[i * 3 + j] = q[i]! - o[i]!;
    }
    return planeFrame(m, plane, true);
  }

  /** 573차: 보정 축을 셈한 각 — 각이 달라진 뒤 각을 그대로 둔 첫 이동부터 보정 구간을 새로 잇는다(각이 바뀌는 동안은 앞 구간 그대로) */
  private compAng = [0, 0, 0];
  private compTurned(): void {
    const [a, g] = [this.ang, this.compAng];
    if ((this.comp !== 1 && this.comp !== 2) || (a[0] === g[0] && a[1] === g[1] && a[2] === g[2])) return;
    this.compAng = [a[0]!, a[1]!, a[2]!];
    this.compXfChanged();
  }

  /**
   * 47차: 좌표 변환을 바꾼 뒤 해석기가 부른다. 보정이 켜진 채 대칭 여부가 바뀌었으면 다음 이동부터 쪽을 바꾼 보정 구간을 잇는다
   * (보정 경로는 앞 구간이 끝난 자리에서 이어진다 — comp.ts의 이어지는 구간)
   */
  protected compXfChanged(): void {
    const evs = this.compEvents;
    const last = evs[evs.length - 1];
    if (!last || (last.side !== 1 && last.side !== 2)) return;
    const frame = this.compFrame(last.plane);
    const mirror = !frame && this.compMirrored(last.plane, last.line);
    if (!!last.mirror === mirror && String(last.frame ?? '') === String(frame ?? '')) return;
    const ev: CompEvent = { ...last, move: this.mb.count };
    if (mirror) ev.mirror = true;
    else delete ev.mirror;
    if (frame) ev.frame = frame;
    else delete ev.frame;
    if (last.move === ev.move) evs[evs.length - 1] = ev;
    else evs.push(ev);
  }

  /**
   * 563차: 급속(점 k부터의 직선)이 위에서 보아 공작물 상자를 지나는지 — 공구 지름을 알면 반지름만큼 넓혀, 모르면 공구 중심으로.
   * 전에는 높이만 보아, 공작물 옆(X-20)으로 나와 다음 줄로 옮기는 흔한 급속에도 「윗면보다 낮은 높이에서 급속 수평 이동」이 났다
   */
  private overStock(b: Box3, pts: ArrayLike<number>, k: number, tool: number): boolean {
    const r = (this.toolInfo.get(tool)?.diameter ?? 0) / 2;
    let t0 = 0;
    let t1 = 1;
    for (let a = 0; a < 2; a++) {
      const p = pts[k + a]!;
      const d = pts[k + 3 + a]! - p;
      const lo = b.min[a]! - r - p;
      const hi = b.max[a]! + r - p;
      if (Math.abs(d) < 1e-9) {
        if (lo >= 0 || hi <= 0) return false;
        continue;
      }
      t0 = Math.max(t0, Math.min(lo / d, hi / d));
      t1 = Math.min(t1, Math.max(lo / d, hi / d));
    }
    return t1 - t0 > 1e-9;
  }

  /**
   * 563차: 반경 보정을 켜는 첫 평면 이동이나 끄는 블록의 이동이 원호인 곳을 알린다. Fanuc 알람 034(「ONLY G00/G01 ALLOWED IN STUP/EXT BLK」 — 검색 요지)라
   * 그 줄에서 멈추는데, 전에는 보정 경로를 켜 보지 않으면 말이 없었다. LinuxCNC는 원호로 들어가기를 받고 Heidenhain은 APPR CT가 따로 있고 원호 블록을 막는다는 글을 못 찾아 보지 않는다.
   * 564차: Siemens도 — 기능 설명서 W1 「selection … only permitted in a program block with G0 … or G1」(직접 읽음), 해제도 같은 규칙(검색 요지). 접근 명령(G247 등)은 직선으로 그려 걸리지 않는다
   */
  private compArcEnds(moves: NcMoves, dialect: NcDialect, bent: NcBentArcs | undefined): void {
    const sie = dialect === 'siemens';
    if (!sie && dialect !== 'fanuc' && dialect !== 'haas' && dialect !== 'iso') return;
    const evs = this.compEvents;
    const on = (e: CompEvent | undefined): boolean => e?.side === 1 || e?.side === 2;
    const arc = (i: number): boolean => i < moves.count && (moves.kind[i] === MOVE_ARC || bentArcOf(bent, i) >= 0) && !(moves.flags[i]! & FLAG_CYCLE);
    for (let j = 0; j < evs.length; j++) {
      const ev = evs[j]!;
      let i = ev.move;
      if (!on(ev)) {
        if (on(evs[j - 1]) && arc(i) && moves.line[i] === ev.line) this.w.add(sie ? '반경 보정을 끄는(G40) 이동이 원호 — Siemens는 직선(G0·G1)이 아니면 알람' : '반경 보정을 끄는(G40) 이동이 원호 — Fanuc은 직선(G0·G1)이 아니면 알람', ev.line);
        continue;
      }
      if (on(evs[j - 1])) continue;
      const end = evs[j + 1]?.move ?? moves.count;
      const [a0, a1] = PLANE_AXES[ev.plane] ?? PLANE_AXES[0]!;
      const p = moves.points;
      // 평면 안에서 움직이지 않는 이동(Z만)은 건너뛴다
      while (i < end && moves.kind[i] !== MOVE_ARC && Math.hypot(p[i * 3 + 3 + a0]! - p[i * 3 + a0]!, p[i * 3 + 3 + a1]! - p[i * 3 + a1]!) < 1e-9) i++;
      if (i < end && arc(i)) this.w.add(sie ? '반경 보정을 켜는(G41·G42) 이동이 원호 — Siemens는 직선(G0·G1)이 아니면 알람' : '반경 보정을 켜는(G41·G42) 이동이 원호 — Fanuc은 직선(G0·G1)이 아니면 알람', moves.line[i]!);
    }
  }

  /** 보정 사건 → 구간 */
  private compRuns(moveCount: number): NcCompRun[] {
    const out: NcCompRun[] = [];
    const evs = this.compEvents;
    for (let k = 0; k < evs.length; k++) {
      const ev = evs[k]!;
      if (ev.side !== 1 && ev.side !== 2) continue;
      const end = k + 1 < evs.length ? evs[k + 1]!.move : moveCount;
      if (end <= ev.move) continue;
      let radius = ev.radius;
      let source = ev.source;
      let noted = false;
      if (radius === undefined) {
        for (const t of ev.d >= 0 && ev.d !== ev.tool ? [ev.d, ev.tool] : [ev.tool]) {
          const dia = this.toolInfo.get(t)?.diameter;
          if (dia !== undefined) {
            radius = dia / 2 + (ev.delta ?? 0);
            source = `${t < 0 ? '공구' : `T${t}`} 지름(주석·공구 정의)`;
            noted = true;
            break;
          }
        }
      }
      const run: NcCompRun = { first: ev.move, end, side: ev.side, plane: (ev.plane as NcPlane) ?? 0, radius: radius ?? NaN, source: radius === undefined ? '' : source, line: ev.line };
      if (ev.slot) run.slot = ev.slot;
      if (ev.delta) run.delta = ev.delta;
      if (noted) run.noted = true;
      if (ev.mirror) run.mirror = true;
      if (ev.frame) run.frame = ev.frame;
      if (ev.tip) {
        run.tool = ev.tip.tool;
        if (ev.tip.orientation !== undefined) {
          run.orientation = ev.tip.orientation;
          run.orientationSource = ev.tip.source ?? '';
        }
      }
      out.push(run);
    }
    return out;
  }

  protected dwell(sec: number): void {
    // 이동 한도에 막힌 뒤의 휴지는 쌓지 못한 이동의 것이다
    if (!(sec > 0) || this.mb.overflow) return;
    this.dwellTime += sec;
    this.halt();
    if (this.mb.count > 0) this.mb.time[this.mb.count - 1] = this.mb.time[this.mb.count - 1]! + sec;
    // 523차: 첫 이동 전 휴지(M3 뒤 G4)는 공구 교환 시간처럼 첫 이동에 — 전에는 예상 시간에만 들어 재생 시계가 그만큼 먼저 끝났다
    else this.pendingTime += sec;
    this.toolAcc().time += sec;
  }

  /** 이송을 모르는 절삭 이동: 시간에서 빼고 한 번 알린다(Heidenhain은 날당 이송 FZ를 따로 — heidenhain.ts) */
  protected noFeed(line: number): void {
    if (this.warnedNoFeed) return;
    this.warnedNoFeed = true;
    this.w.add('이송 속도(F) 없이 절삭 이동 — 시간 계산에서 뺌', line);
  }

  /**
   * 523차: 나사·탭 이송 — 리드(표시 단위, 회전당)와 회전수 rpm(없으면 지금 S)로 draw를 그리고 이송을 되돌린다. 리드를 모르면(0) 지금 이송 그대로.
   * 나사 깎기의 이송은 분당·회전당(G94·G95, 선반 G98·G99)과 상관없이 회전당 리드다. 전에는 그 블록의 F나 앞 이송을 지금 방식대로 써서,
   * 분당 이송이던 G32 F1.5가 1.5 mm/분(1.1초 → 880초)이었고 G33 K·CYCLE84·207은 앞 이동의 이송으로 셌다
   */
  protected atLead(lead: number, draw: () => void, rpm = 0): void {
    const from = this.mb.count;
    this.drawAtLead(lead, draw, rpm);
    this.threaded(from);
  }
  /** 614차: from부터 낸 이동은 나사나 탭이다(회전체로 깎을 수 없다 — turn.ts). 631차에 CYCLE97 · CYCLE98도 */
  protected threaded(from: number): void {
    if (this.latheMode && this.mb.count > from) this.threads.push(from, this.mb.count);
  }

  private drawAtLead(lead: number, draw: () => void, rpm: number): void {
    if (!(lead > 0)) return draw();
    const { feed, feedMode, speed } = this;
    this.feed = lead * this.feedDiv;
    this.feedMode = 95;
    if (rpm > 0) this.speed = rpm;
    draw();
    this.feed = feed;
    this.feedMode = feedMode;
    if (rpm > 0) this.speed = speed;
  }

  /** 공구를 적은 주석의 단위: 이 프로그램의 단위다(차례로 이은 프로그램은 문서의 단위와 다를 수 있다). 정하지 않았으면 문서의 단위 */
  protected noteInch: boolean | null = null;

  /** 공구 주석의 지름(문서의 단위로)과 이름 */
  private toolNote(text: string): ReturnType<typeof toolInfoFromComment> {
    const inch = this.noteInch ?? this.displayInch;
    const info = toolInfoFromComment(text, inch ? 'inch' : 'mm');
    if (inch !== this.displayInch && info.diameter !== undefined) info.diameter = inch ? info.diameter * 25.4 : info.diameter / 25.4;
    return info;
  }

  protected addToolInfo(n: number, text: string): void {
    this.setToolInfo(n, this.toolNote(text));
  }

  /**
   * 590차: 다른 공구를 말하는 주석인가 — 목록의 마지막 줄 「(T2 D=6. - DRILL)」 바로 뒤에서 목록에 없는 T1을 부르면 T1이 6 mm 드릴이 되었다.
   * 「(TOOL 10 MM ENDMILL)」의 10은 번호가 아니라 지름이고 「(TOOL 10 ENDMILL)」은 어느 쪽인지 모르므로, 번호와 다른 지름을 함께 적은 주석만
   */
  protected others(c: { text: string; tool?: number }, t: number): boolean {
    if (c.tool === undefined || c.tool === t) return false;
    const { diameter } = this.toolNote(c.text);
    return diameter !== undefined && diameter !== c.tool;
  }

  protected setToolInfo(n: number, info: { diameter?: number; name?: string }): void {
    const cur = this.toolInfo.get(n) ?? {};
    if (cur.diameter === undefined && info.diameter !== undefined) cur.diameter = info.diameter;
    if (cur.name === undefined && info.name !== undefined) cur.name = info.name;
    this.toolInfo.set(n, cur);
  }

  protected changeTool(t: number, line: number): void {
    if (t === this.tool) return;
    this.tool = t;
    this.tlcTool = false;
    this.tlcOff = false;
    this.tlcH0 = false;
    this.toolChanges++;
    this.halt();
    if (this.toolChangeSec > 0) {
      this.changeTime += this.toolChangeSec;
      // 공구 교환 시간은 바로 앞 이동 뒤에(재생 시간 축), 아직 이동이 없으면 첫 이동에 붙인다
      if (this.mb.count > 0) this.mb.time[this.mb.count - 1] = this.mb.time[this.mb.count - 1]! + this.toolChangeSec;
      else this.pendingTime += this.toolChangeSec;
    }
    const acc = this.toolAcc();
    if (acc.firstLine < 0) acc.firstLine = line;
    const lc = this.lastComment;
    if (!this.toolInfo.get(t)?.name && lc && line - lc.line <= 2 && line >= lc.line && !this.others(lc, t)) this.addToolInfo(t, lc.text);
  }

  /** 이동 i의 길이(호·나선 포함) */
  private moveLen(i: number): number {
    const mb = this.mb;
    const pts = mb.points;
    const k = i * 3;
    if (mb.kind[i] === MOVE_ARC && mb.arc[i]! >= 0) {
      const ai = mb.arc[i]!;
      const c = [mb.arcCenter[ai * 3]!, mb.arcCenter[ai * 3 + 1]!, mb.arcCenter[ai * 3 + 2]!];
      return arcLength(pts.subarray(k, k + 3), pts.subarray(k + 3, k + 6), c, mb.arcPlane[ai]!, mb.arcSweep[ai]!);
    }
    return Math.hypot(pts[k + 3]! - pts[k]!, pts[k + 4]! - pts[k + 1]!, pts[k + 5]! - pts[k + 2]!);
  }

  /**
   * 안전 높이(추정) 점에 값을 넣는다: 추정 이동이 아닌 이동이 지난 점의 축별 최댓값 + 여유(mm 25 · inch 1).
   * 바뀐 점에 닿는 이동의 길이·시간·통계를 다시 맞춘다. 회전축 감기 중이면 임시 값을 그대로 둔다.
   */
  private fixMachine(): void {
    const fix = this.machFix;
    if (!fix.length || this.rotAxis !== null) return;
    const mb = this.mb;
    const n = mb.count;
    const pts = mb.points;
    const box = emptyBox();
    const c = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      if (mb.flags[i]! & FLAG_START_EST) extendBox(box, pts[k + 3]!, pts[k + 4]!, pts[k + 5]!);
      else if (mb.flags[i]! & FLAG_MACHINE_EST) continue;
      else if (mb.kind[i] === MOVE_ARC && mb.arc[i]! >= 0) {
        const ai = mb.arc[i]!;
        c[0] = mb.arcCenter[ai * 3]!;
        c[1] = mb.arcCenter[ai * 3 + 1]!;
        c[2] = mb.arcCenter[ai * 3 + 2]!;
        arcExtend(pts.subarray(k, k + 3), pts.subarray(k + 3, k + 6), c, mb.arcPlane[ai]!, mb.arcSweep[ai]!, box);
      } else {
        extendBox(box, pts[k]!, pts[k + 1]!, pts[k + 2]!);
        extendBox(box, pts[k + 3]!, pts[k + 4]!, pts[k + 5]!);
      }
    }
    for (let h = 0; h < mb.holeCount; h++) extendBox(box, mb.holeTop[h * 3]!, mb.holeTop[h * 3 + 1]!, mb.holeTop[h * 3 + 2]!);
    const margin = this.displayInch ? 1 : 25;
    const safe = [0, 1, 2].map((a) => (Number.isFinite(box[3 + a]!) ? box[3 + a]! : 0) + margin);
    const changed = new Uint8Array(n + 1);
    for (let j = 0; j < fix.length; j += 2) changed[fix[j]!] = 1;
    const affected: number[] = [];
    const oldLen: number[] = [];
    for (let i = 0; i < n; i++)
      if (changed[i] || changed[i + 1]) {
        affected.push(i);
        oldLen.push(this.moveLen(i));
      }
    for (let j = 0; j < fix.length; j += 2) {
      const k = fix[j]! * 3;
      const m = fix[j + 1]!;
      for (let a = 0; a < 3; a++) if (m & (1 << a)) pts[k + a] = safe[a]!;
    }
    let turn = 0;
    affected.forEach((i, q) => {
      const dl = this.moveLen(i) - oldLen[q]!;
      if (Math.abs(dl) < 1e-12) return;
      const acc = this.tools.get(mb.tool[i]!);
      let dt = 0;
      if (mb.kind[i] === MOVE_RAPID) {
        dt = (dl / this.rapidFeed) * 60;
        this.rapidLen += dl;
        this.rapidTime += dt;
        if (acc) acc.rapidLength += dl;
      } else {
        const f = mb.feed[i]!;
        const fl = mb.flags[i]!;
        if (fl & FLAG_INVERSE_TIME) dt = 0;
        else if (fl & FLAG_PER_REV) {
          const s = Math.abs(mb.spindle[i]!);
          dt = f > 0 && s > 0 ? (dl / (f * s)) * 60 : 0;
        } else dt = f > 0 ? (dl / f) * 60 : 0;
        this.feedLen += dl;
        this.feedTime += dt;
        if (acc) acc.feedLength += dl;
      }
      mb.time[i] = mb.time[i]! + dt;
      if (acc) acc.time += dt;
      // 608차: 함께 돈 시간은 직선 축이 길어진 만큼 준다
      while (turn < this.spinFix.length && this.spinFix[turn]![1] <= i) turn++;
      const fix = this.spinFix[turn];
      const less = fix && fix[0] <= i ? Math.min(fix[2], Math.max(0, dt)) : 0;
      if (!fix || !less) return;
      fix[2] -= less;
      this.rotTime -= less;
      if (fix[3]) this.rapidTime -= less;
      else this.feedTime -= less;
      if (acc) acc.time -= less;
      for (let k = fix[0]; k < fix[1]; k++) mb.time[k] = mb.time[k]! - less / (fix[1] - fix[0]);
    });
    // 끝난 위치도 고친다(build 뒤에 쓰지 않지만 일관되게)
    for (let a = 0; a < 3; a++) if (this.machHigh & (1 << a)) this.pos[a] = safe[a]!;
  }

  // ── 스플라인 표(측정용 곡선 정의 — 이동·장면은 그대로) ──
  private splineTable = new SplineBuilder();

  /**
   * 스플라인 곡선을 이송 직선 조각으로 쌓기 전에(u0 = 곡선 시작 매개변수): 조각이 곡선 위 점 그대로 쌓이는 때만 기록을 시작한다.
   * 출력 변환(좌표 변환 사이클)·예약한 모서리 다듬기·회전축 감기·기계 좌표 쪽 추정 높이·첫 이동의 모르는 축이면 null(표에 넣지 않는다)
   */
  protected splineBegin(u0: number): SplineRec | null {
    if (this.outXf || this.corner || (this.rotAxis !== null && !this.rotOff && this.rotActive())) return null;
    if (this.machHigh !== 0 || this.machPending !== 0 || this.machLast !== 0 || (this.known !== 7 && this.mb.count === this.second)) return null;
    return { move: this.mb.count, params: [u0], bad: false };
  }

  /** 조각 하나를 emit한 뒤(u = 그 조각 끝 매개변수): 이동이 하나 늘었으면 매개변수를 남기고, 길이 0으로 빠졌으면 넘어가고, 그 밖이면 버린다 */
  protected splineStep(r: SplineRec | null, u: number): void {
    if (!r || r.bad) return;
    const n = r.move + r.params.length - 1;
    if (this.mb.count === n + 1) r.params.push(u);
    else if (this.mb.count !== n) r.bad = true;
  }

  /** 곡선을 다 쌓았다: 차수·매듭·조정점 xyz(표시 좌표)·가중치와 함께 표에 넣는다(조각이 하나도 없거나 버렸으면 넣지 않는다) */
  protected splineEnd(r: SplineRec | null, degree: number, knots: readonly number[], ctrl: readonly number[], weight: readonly number[]): void {
    if (!r || r.bad || r.params.length < 2) return;
    this.splineTable.add(r.move, degree, knots, ctrl, weight, r.params);
  }

  /** 618차: 기계의 범위를 보는 동안 자리를 받는 쪽(reach.ts). 여느 때의 해석에는 없다 */
  protected reach: ReachPass | null = null;
  /** 618차: 직선 축의 기계 좌표를 모르는 동안(기울인 평면 · 공구 끝점 제어) */
  protected reachBlind(): boolean {
    return this.tcp;
  }

  /** 모델로 마무리 */
  protected build(o: { name: string; format: NcProgram['format']; dialect: NcDialect; blocks: number; stock?: Box3 }): NcProgram {
    this.spun();
    this.reach?.flush(this.mb, reachBox);
    this.fixMachine();
    const { moves, arcs, holes } = this.mb.finish();
    const all = emptyBox();
    const cut = emptyBox();
    // 공구별 절삭 범위와 가장 깊은 절삭 줄
    const toolBox = new Map<number, { box: Float64Array; minZ: number; line: number }>();
    const pts = moves.points;
    const s = [0, 0, 0];
    const e = [0, 0, 0];
    const c = [0, 0, 0];
    // 아래에서 위로 가공한 사이클의 이동(markFromBelow): 급속 안전 검사에서 빼고, 그 검사의 가장 깊은 절삭(down)도 그것을 빼고 잰다(43차)
    let below: Uint8Array | undefined;
    if (this.fromBelow.length) {
      below = new Uint8Array(moves.count);
      for (let j = 0; j < this.fromBelow.length; j += 2) below.fill(1, Math.min(this.fromBelow[j]!, moves.count), Math.min(this.fromBelow[j + 1]!, moves.count));
    }
    const down = below ? emptyBox() : cut;
    const ab = emptyBox();
    for (let i = 0; i < moves.count; i++) {
      // 기계 좌표 쪽 추정 이동(안전 높이)은 범위에 넣지 않는다
      const k = i * 3;
      if (moves.flags[i]! & FLAG_MACHINE_EST) {
        // 추정 높이에서 출발한 급속: 끝점은 실제라 전체 범위에 넣는다
        if (moves.flags[i]! & FLAG_START_EST) extendBox(all, pts[k + 3]!, pts[k + 4]!, pts[k + 5]!);
        continue;
      }
      s[0] = pts[k]!;
      s[1] = pts[k + 1]!;
      s[2] = pts[k + 2]!;
      e[0] = pts[k + 3]!;
      e[1] = pts[k + 4]!;
      e[2] = pts[k + 5]!;
      const kind = moves.kind[i]!;
      // 출발점이 추정 안전 높이인 이동은 끝점만 범위에
      const startEst = (moves.flags[i]! & FLAG_START_EST) !== 0;
      if (startEst) {
        s[0] = e[0];
        s[1] = e[1];
        s[2] = e[2];
      }
      let tb: { box: Float64Array; minZ: number; line: number } | undefined;
      if (kind !== MOVE_RAPID) {
        const t = moves.tool[i]!;
        tb = toolBox.get(t);
        if (!tb) toolBox.set(t, (tb = { box: emptyBox(), minZ: Infinity, line: -1 }));
        const z = Math.min(s[2], e[2]);
        if (z < tb.minZ) {
          tb.minZ = z;
          tb.line = moves.line[i]!;
        }
      }
      if (kind === MOVE_ARC && !startEst) {
        const ai = moves.arc[i]!;
        c[0] = arcs.center[ai * 3]!;
        c[1] = arcs.center[ai * 3 + 1]!;
        c[2] = arcs.center[ai * 3 + 2]!;
        // 53차: 호가 지나는 범위를 한 번만 셈해 상자마다 합친다(같은 점들의 최소·최대라 같은 값 — 상자 넷에 호마다 다시 셈하던 것이
        // 원호가 많은 SL 프로그램 해석 시간의 열에 하나쯤이었다)
        ab.fill(Infinity, 0, 3).fill(-Infinity, 3, 6);
        arcExtend(s, e, c, arcs.plane[ai]!, arcs.sweep[ai]!, ab);
        mergeBox(all, ab);
        mergeBox(cut, ab);
        mergeBox(tb!.box, ab);
        if (down !== cut && !below![i]) mergeBox(down, ab);
      } else {
        extendBox(all, s[0], s[1], s[2]);
        extendBox(all, e[0], e[1], e[2]);
        if (tb) {
          extendBox(cut, s[0], s[1], s[2]);
          extendBox(cut, e[0], e[1], e[2]);
          extendBox(tb.box, s[0], s[1], s[2]);
          extendBox(tb.box, e[0], e[1], e[2]);
          if (down !== cut && !below![i]) {
            extendBox(down, s[0], s[1], s[2]);
            extendBox(down, e[0], e[1], e[2]);
          }
        }
      }
    }
    // 안전 확인: 공구 길이 보정·주축(모아 둔 것), 급속이 가장 깊은 절삭보다 아래로·공작물 윗면 아래 급속 수평 이동
    this.safetyFinish(moves);
    const bent = this.bentTable();
    if (o.format === 'gcode') this.compArcEnds(moves, o.dialect, bent);
    if (!this.latheMode && down[2]! <= down[5]!) {
      const tol = this.displayInch ? 0.0005 : 0.01;
      const minCut = down[2]!;
      const top = o.stock ? o.stock.max[2] : undefined;
      const fz = (v: number): string => String(Number(v.toFixed(this.displayInch ? 4 : 3)));
      // 47차: 공구 축이 평면을 따르는 해석기에서 평면 G18·G19(공구 축 Y·X)의 급속은 검사하지 않는다(가장 깊은 절삭은 그대로 모든 절삭으로 잰다 — G17 경고는 그대로)
      const sideAxis = this.toolAxisByPlane;
      for (let i = 0; i < moves.count; i++) {
        const fl = moves.flags[i]!;
        if (moves.kind[i] !== MOVE_RAPID || (fl & FLAG_MACHINE_EST && !(fl & FLAG_START_EST)) || below?.[i]) continue;
        if (sideAxis && (moves.modal[i]! & MODAL_PLANE) !== 0) continue;
        const k = i * 3;
        const z1 = pts[k + 5]!;
        const line = moves.line[i]!;
        // 추정 높이에서 출발한 급속은 끝점만 본다(출발 높이는 추정)
        if (fl & FLAG_MACHINE_EST) {
          if (z1 < minCut - tol) this.w.add(`급속 이동이 가장 깊은 절삭(Z${fz(minCut)})보다 아래로 내려감`, line);
          continue;
        }
        const z0 = pts[k + 2]!;
        const xy = Math.hypot(pts[k + 3]! - pts[k]!, pts[k + 4]! - pts[k + 1]!) > tol;
        // 끝이 가장 깊은 절삭보다 아래거나, 그 아래에서 옆으로 움직이는 급속(곧장 올라오는 것은 앞 이동의 결과라 세지 않음)
        if (z1 < minCut - tol || (z0 < minCut - tol && xy)) this.w.add(`급속 이동이 가장 깊은 절삭(Z${fz(minCut)})보다 아래로 내려감`, line);
        else if (top !== undefined && !(moves.flags[i]! & FLAG_CYCLE) && Math.max(z0, z1) < top - tol && xy && this.overStock(o.stock!, pts, k, moves.tool[i]!)) this.w.add(`공작물 윗면(Z${fz(top)})보다 낮은 높이에서 급속 수평 이동`, line);
      }
    }
    // 572차: 감긴 각·기울인 평면은 같은 자리에서 깎은 것끼리 프로그램 Z로(sideMove)
    if (!this.latheMode) {
      const tol = this.displayInch ? 0.0005 : 0.01;
      const sr = this.sideRapid;
      for (let j = 0; j < sr.length; j += 5) {
        const cutZ = this.sideCut[sr[j]!];
        if (cutZ === undefined || !(sr[j + 2]! < cutZ - tol || (sr[j + 3] && sr[j + 1]! < cutZ - tol))) continue;
        this.w.add(`급속 이동이 가장 깊은 절삭(Z${String(Number(cutZ.toFixed(this.displayInch ? 4 : 3)))})보다 아래로 내려감`, sr[j + 4]!);
      }
    }
    const tools: NcTool[] = [];
    for (const t of this.tools.values()) {
      // 535차: 공구를 부르기 전의 휴지(G4·사이클 9 — 「공구 없음」에 쌓임)는 이동이 없어도 공구 표에 남긴다. 전에는 빼서 공구 표 시간의 합이 예상 시간·재생 시계보다
      // 그 휴지만큼 짧았다
      if (t.number < 0 && t.moveCount === 0 && !(t.time > 0)) continue;
      const info = this.toolInfo.get(t.number);
      if (info?.diameter !== undefined) t.diameter = info.diameter;
      if (info?.name !== undefined) t.name = info.name;
      const tb = toolBox.get(t.number);
      if (tb && tb.box[0]! <= tb.box[3]!) {
        t.cutMin = [tb.box[0]!, tb.box[1]!, tb.box[2]!];
        t.cutMax = [tb.box[3]!, tb.box[4]!, tb.box[5]!];
        t.minZLine = tb.line;
      }
      tools.push(t);
    }
    // 주석·공구 정의에만 있고 쓰이지 않은 공구도 목록에(이동 0)
    for (const [n, info] of this.toolInfo)
      if (!this.tools.has(n)) tools.push({ number: n, ...info, firstLine: -1, moveCount: 0, feedLength: 0, rapidLength: 0, time: 0 });
    tools.sort((a, b) => (a.firstLine < 0 ? 1e15 : a.firstLine) - (b.firstLine < 0 ? 1e15 : b.firstLine) || a.number - b.number);
    const prog: NcProgram = {
      name: o.name,
      format: o.format,
      dialect: o.dialect,
      units: this.displayInch ? 'inch' : 'mm',
      source: this.src,
      moves,
      arcs,
      holes,
      tools,
      stats: {
        moveCount: moves.count,
        rapidLength: this.rapidLen,
        feedLength: this.feedLen,
        arcCount: arcs.count,
        holeCount: holes.count,
        toolChanges: this.toolChanges,
        time: this.rapidTime + this.feedTime + this.dwellTime + this.changeTime,
        rapidTime: this.rapidTime,
        feedTime: this.feedTime,
        dwellTime: this.dwellTime,
        toolChangeTime: this.changeTime,
        blocks: o.blocks,
        rapidFeed: this.rapidFeed,
      },
      warnings: this.w.list(),
      warningItems: this.w.items(),
    };
    if (this.second) prog.again = this.second;
    if (this.entry >= 0 && moves.count) prog.entry = this.entry;
    const b = boxOf(all);
    if (b) prog.bounds = b;
    const fb = boxOf(cut);
    if (fb) prog.feedBounds = fb;
    if (o.stock) prog.stock = o.stock;
    if (this.compEvents.length) {
      const runs = this.compRuns(moves.count);
      if (runs.length) prog.compRuns = runs;
    }
    if (this.hLengths.length) prog.hLengths = this.hLengths;
    if (this.offs.length) prog.offs = this.offs;
    if (this.latheMode) {
      prog.lathe = true;
      if (this.threads.length) prog.threads = this.threads;
      if (this.grooves.length) prog.grooves = this.grooves;
      if (this.cssLog.length) prog.css = this.cssLog;
    }
    if (this.taps.length) prog.taps = this.taps;
    if (this.sawRotary) prog.rotaryAxes = true;
    if (this.rotTime || this.rotFast || this.rotDim || this.spinPeak)
      prog.turning = { rapid: this.rotRapid, time: this.rotTime, fast: this.rotFast, dim: this.rotDim, held: this.heldBlocks, slow: [...this.heldAt].flat(), peak: this.spinPeak, peakLine: this.spinPeakLine };
    if (this.turnLog?.length) prog.turns = Float64Array.from(this.turnLog);
    const faces = this.faceLog?.finish(moves.count);
    if (faces) prog.faces = faces;
    if (this.breaks.at.length || this.breaks.base.length || this.breaks.next.length || this.breaks.stock) prog.breaks = this.breaks;
    if (this.pace) {
      prog.pace = { accel: this.pace.accel, corner: this.pace.corner, extra: new Float32Array(moves.count), added: 0, left: 0, widths: [], unread: [...this.pace.unread], marks: this.pace };
      applyPace(prog);
    }
    if (this.dirLog) prog.dirs = { ...this.dirLog.finish(moves.line, moves.count), ...(this.kin ? { kin: this.kinCode } : {}) };
    if (this.missingPrograms.size) this.notices.push({ kind: 'missing-program', programs: [...this.missingPrograms] });
    if (this.notices.length) prog.notices = this.notices.slice();
    const splines = this.splineTable.finish();
    if (splines) prog.splines = splines;
    if (bent) prog.bentArcs = bent;
    return prog;
  }
}
