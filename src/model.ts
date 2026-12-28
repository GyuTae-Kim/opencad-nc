/**
 * NC 프로그램 모델(G-code·Heidenhain 공용).
 *
 * 이동은 객체 배열이 아니라 형식 배열(구조 배열)로 담는다 — 줄 수백만 개 파일도 메모리를 아끼고,
 * 워커에서 만든 뒤 버퍼를 그대로 옮길 수 있다. 위치는 "표시 좌표"다: 첫 작업 좌표계를 원점으로 보고
 * G92·G52·알려진 좌표계 오프셋을 더한 값(단위는 NcProgram.units).
 *
 * 이동 i는 points[i]에서 points[i+1]로 간다(점 xyz를 이어 붙인 배열, 길이 3*(count+1)).
 */
import type { Box3 } from 'opencad-viewer3d/types';
import type { PaceLog } from './pace';
import type { NcSteps } from './steps';
import type { NcSource } from './text';

/** 이동 수의 한도(README 253차 한도 표). 638차부터 앱은 기기에 맞춰 이보다 낮은 데서 먼저 멈추고 띠로 알린다(client.ts moveLimit) */
export const MAX_MOVES = 8_000_000;

/** 급속 이송(G0) */
export const MOVE_RAPID = 0;
/** 직선 이송(G1) */
export const MOVE_FEED = 1;
/** 원호·나선 이송(G2/G3) */
export const MOVE_ARC = 2;
/** 드릴 사이클의 내려가는 이송 */
export const MOVE_DRILL = 3;

export type NcMoveKindName = 'rapid' | 'feed' | 'arc' | 'drill';
export const MOVE_KIND_NAMES: readonly NcMoveKindName[] = ['rapid', 'feed', 'arc', 'drill'];

/** flags 비트 */
export const FLAG_COMP_LEFT = 1; // G41
export const FLAG_COMP_RIGHT = 2; // G42
export const FLAG_TOOL_LENGTH = 4; // G43/G44 켜짐
export const FLAG_MACHINE = 8; // G53 기계 좌표 이동
export const FLAG_CYCLE = 16; // 고정 사이클이 만든 이동
export const FLAG_INVERSE_TIME = 32; // G93
export const FLAG_PER_REV = 64; // G95
export const FLAG_COOLANT = 128; // M7/M8 켜짐
/**
 * 기계 좌표 쪽 추정 이동(G53·G28·G30·M91·SUPA 등): 작업 원점의 기계 위치를 몰라 공구 축을 "안전 높이"(경로 맨 위 + 여유)로
 * 정해 그린 이동, 그 높이에 머무는 이동, 그 높이에서 출발한 급속. 장면은 따로 점선 묶음으로 그리고 범위 계산에서 뺀다
 */
export const FLAG_MACHINE_EST = 256;
/**
 * 출발점만 추정 안전 높이이고 끝점은 실제인 이동. 이송·호·드릴(예: G28 Z0 뒤의 G1 Z-5 진입)은 보통 묶음으로 그리고 안전 확인도 하며
 * 범위·공구별 절삭 범위·최저 Z에는 끝점만 넣는다. FLAG_MACHINE_EST와 함께면 추정 높이에서 출발한 급속(추정 묶음) — 끝점은 범위와
 * 급속 깊이 확인에 넣는다
 */
export const FLAG_START_EST = 512;
/** 581차: 이 이동 동안 공구가 기울었거나(도는 블록도) 그 방향을 모른다 — 3축 깎기가 깎지 않는다(emitter.ts setPose) */
export const FLAG_TOOL_TILT = 1024;
/** 581차: 회전축이 돌았는데 좌표계가 따라가지 않아(끝점 제어·기울인 평면·감기가 없음) 이 이동의 X·Y·Z가 공작물 위의 자리가 아니거나 모른다 */
export const FLAG_OFF_WORK = 2048;

/**
 * 여러 파일을 한 작업으로 열 때(주 프로그램 + 부프로그램 파일) 이어 붙인 글에서 파일이 시작하는 줄의 표지.
 * G-code는 "(OPENCAD-JOB-FILE 이름)", Siemens·Heidenhain은 "; OPENCAD-JOB-FILE 이름" 꼴 주석 줄이다
 */
export const JOB_FILE_MARK = 'OPENCAD-JOB-FILE';
/** 585차: 차례로 돌리는 프로그램들을 이은 글(chain.ts)에서 다음 프로그램이 시작하는 줄의 표지와, 그런 글임을 알리는 마지막 줄의 표지(첫 프로그램의 이름) */
export const JOB_NEXT_MARK = 'OPENCAD-JOB-NEXT';
export const JOB_CHAIN_MARK = 'OPENCAD-JOB-CHAIN';
/**
 * 520차: 표지 줄에 적은 이름 → 파일 이름(job.ts markLine이 괄호·줄 바꿈·%를 %XX로 적는다). 전에는 그 글자를 「_」로 바꿔 적어, 다시 이을 때 「O1001 (1).nc」가 「O1001 _1_.nc」가 되어
 * 그 파일을 주 프로그램으로 고를 수 없었고 같은 이름을 다시 더하면 바꾸지 않고 하나 더 이었다. 우리가 적는 다섯 글자만 되돌린다(그 밖의 %는 이름 그대로)
 */
export const jobMarkName = (s: string): string => s.replace(/%(0A|0D|25|28|29)/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

/** 평면: 0 XY(G17), 1 ZX(G18), 2 YZ(G19) */
export type NcPlane = 0 | 1 | 2;

export type NcDialect = 'iso' | 'fanuc' | 'haas' | 'siemens' | 'linuxcnc' | 'grbl' | 'mach3' | 'heidenhain';
/**
 * 566차: 선반 공구 끝 방향 번호 — Fanuc·Haas 번호(1 X+Z+ · 2 X+Z− · 3 X−Z− · 4 X−Z+ · 5 Z+ · 6 X+ · 7 Z− · 8 X−)와 LinuxCNC 번호(comp.ts LATHE_TIP)를 서로 바꾼다
 * (같은 표로 두 쪽 다). Haas 선반 프로그래밍 설명서의 공구 끝 방향표(읽음). 해석기·설정은 LinuxCNC 번호로 두고, 파일의 값을 읽을 때와 화면에 보일 때 바꾼다
 */
export const fanucTip = (n: number): number => [0, 2, 1, 4, 3, 7, 6, 5][n] ?? n;

/** Fanuc 공구 끝 방향 번호를 쓰는 방언(표지 없는 ISO 선반도 — U·W 증분·G71 P Q를 Fanuc처럼 읽는다) */
export const usesFanucTip = (d: NcDialect): boolean => d === 'fanuc' || d === 'haas' || d === 'iso';

export const NC_DIALECT_NAMES: Record<NcDialect, string> = {
  iso: '일반 ISO',
  fanuc: 'Fanuc',
  haas: 'Haas',
  siemens: 'Siemens Sinumerik',
  linuxcnc: 'LinuxCNC',
  grbl: 'GRBL',
  mach3: 'Mach3/Mach4',
  heidenhain: 'Heidenhain 대화식',
};

/** 이동 목록(구조 배열) */
export interface NcMoves {
  count: number;
  /** 종류 MOVE_* */
  kind: Uint8Array;
  /** 점 xyz(길이 3*(count+1)) — 이동 i는 점 i → 점 i+1 */
  points: Float64Array;
  /** 원본 줄 번호(0부터) */
  line: Uint32Array;
  /** 공구 번호(-1 = 모름) */
  tool: Int32Array;
  /** 이송 F(표시 단위/분, G93·G95면 원래 값) */
  feed: Float32Array;
  /** 주축 S(rpm, 부호: M4면 음수, M5면 0) */
  spindle: Float32Array;
  /** 호 표 번호(호가 아니면 -1) */
  arc: Int32Array;
  /** FLAG_* 비트 */
  flags: Uint16Array;
  /** 작업 좌표계(0 = G54 … 5 = G59, 6~ = G54.1 P1~ 또는 G59.1~, 255 = 기계 좌표) */
  wcs: Uint8Array;
  /** 걸린 시간(초, 이동 뒤 휴지 포함) */
  time: Float32Array;
  /** 모달 상태 비트(MODAL_*): 평면·증분·극좌표·좌표 변환, 위 8비트 = 고정 사이클 G 번호(81 …, 0 = 없음) */
  modal: Uint16Array;
  /** 켜진 공구 길이 보정 H 번호(-1 = 없음) */
  hNum: Int16Array;
  /** 켜진 반경 보정 D 번호(-1 = 없음) */
  dNum: Int16Array;
}

/** 모달 상태 비트: 평면(0 G17·1 G18·2 G19) */
export const MODAL_PLANE = 3;
/** G91 증분 */
export const MODAL_INC = 4;
/** G16 극좌표 */
export const MODAL_POLAR = 8;
/** 좌표 변환(회전·배율·거울·프레임·기울인 평면)이 켜짐 */
export const MODAL_XF = 16;
/** 383차: 회전수(spindle)가 G96 주속 일정이 셈한 값(프로그램 S가 아님 — G97로 끈 뒤 S 없이 이어지는 이동도) */
export const MODAL_CSS = 32;

/** 호 표(호 이동만) */
export interface NcArcs {
  count: number;
  /** 중심 xyz(직선 축 값은 시작점과 같다) */
  center: Float64Array;
  /** 평면 NcPlane */
  plane: Uint8Array;
  /** 부호 있는 중심각(라디안). 평면 법선(+Z, +Y, +X) 기준 반시계가 + — 여러 바퀴면 2π 넘음 */
  sweep: Float64Array;
}

/**
 * 스플라인 표(LinuxCNC G5 3차·G5.1 2차 베지어, G5.2/G5.3 NURBS — 곡선이 있을 때만 NcProgram.splines): 곡선마다 그 곡선을 나눈
 * 이송 직선 조각(이동 move … move + moves − 1)과 곡선 정의(유리 B-스플라인 — 차수·매듭·조정점(표시 좌표)·가중치), 조각 끝의 매개변수.
 * 이동·장면은 이 표와 상관없이 그대로이고, 측정(접선 잠금·붙잡기 다듬기)이 나눈 조각이 아닌 곡선 위를 쓰려고 남긴다.
 * 조각을 그대로 쌓지 못한 곡선(회전축 감기·좌표 변환 사이클·모서리 다듬기·기계 좌표 쪽 추정 높이)은 넣지 않는다
 */
export interface NcSplines {
  count: number;
  /** 곡선마다 첫 이동 번호(오름차순)와 이동 수 */
  move: Uint32Array;
  moves: Uint32Array;
  /** 차수(G5.1 = 2, G5 = 3, NURBS = 계수 L − 1) */
  degree: Uint8Array;
  /** 곡선마다 조정점(점 번호)·매듭·매개변수가 시작하는 자리 — 길이 count + 1 */
  ctrlStart: Uint32Array;
  knotStart: Uint32Array;
  paramStart: Uint32Array;
  /** 조정점 xyz(표시 좌표 — 좌표계·변환을 거친 값) */
  ctrl: Float64Array;
  /** 조정점마다 가중치(베지어는 1) */
  weight: Float64Array;
  /** 매듭(베지어는 0과 1을 차수 + 1개씩) */
  knots: Float64Array;
  /** 조각 끝 매개변수(곡선마다 이동 수 + 1개 — 첫 값은 곡선 시작) */
  param: Float64Array;
}

/** 스플라인 표 쌓기(곡선이 드물어 보통 배열에 모았다가 끝에 형식 배열로) */
export class SplineBuilder {
  private move: number[] = [];
  private moves: number[] = [];
  private degree: number[] = [];
  private ctrlStart = [0];
  private knotStart = [0];
  private paramStart = [0];
  private ctrl: number[] = [];
  private weight: number[] = [];
  private knots: number[] = [];
  private param: number[] = [];

  /** 곡선 하나: 첫 이동 번호, 차수, 매듭, 조정점 xyz, 가중치, 조각 끝 매개변수(이동 수 + 1개) */
  add(move: number, degree: number, knots: readonly number[], ctrl: readonly number[], weight: readonly number[], param: readonly number[]): void {
    this.move.push(move);
    this.moves.push(param.length - 1);
    this.degree.push(degree);
    // 큰 NURBS도 되게(펼쳐 넣기는 인수 수 한도에 걸린다)
    for (const v of ctrl) this.ctrl.push(v);
    for (const v of weight) this.weight.push(v);
    for (const v of knots) this.knots.push(v);
    for (const v of param) this.param.push(v);
    this.ctrlStart.push(this.weight.length);
    this.knotStart.push(this.knots.length);
    this.paramStart.push(this.param.length);
  }

  finish(): NcSplines | null {
    if (!this.move.length) return null;
    return {
      count: this.move.length,
      move: Uint32Array.from(this.move),
      moves: Uint32Array.from(this.moves),
      degree: Uint8Array.from(this.degree),
      ctrlStart: Uint32Array.from(this.ctrlStart),
      knotStart: Uint32Array.from(this.knotStart),
      paramStart: Uint32Array.from(this.paramStart),
      ctrl: Float64Array.from(this.ctrl),
      weight: Float64Array.from(this.weight),
      knots: Float64Array.from(this.knots),
      param: Float64Array.from(this.param),
    };
  }
}

/**
 * 574차: 직선 조각으로 나눠 쌓은 원호의 처음 모습(감긴 회전축·기울인 작업 평면 — 화면 평면의 호가 아니라 호 표에 넣지 못함). 이동 move … move + moves − 1이 그 조각이다.
 * 반경 보정은 조각이 아니라 이 호 하나로 셈하고(comp.ts), 이동 상태의 「중심 · R · 방향」과 측정의 중심도 여기서 읽는다. 도는 동안 각이 바뀌거나 축마다 배율이 다르면 호가 아니라 넣지 않는다
 */
export interface NcBentArcs {
  count: number;
  /** 호마다 첫 이동 번호(오름차순)와 이동 수 */
  move: Uint32Array;
  moves: Uint32Array;
  /** 중심 xyz(표시 좌표 — 시작점의 높이)와 법선 xyz(길이 1) */
  center: Float64Array;
  normal: Float64Array;
  /** 법선 둘레 부호 있는 중심각(라디안, 반시계 +) */
  sweep: Float64Array;
}

/** 이동 i가 든 호의 번호(없으면 -1) */
export function bentArcOf(t: NcBentArcs | undefined, i: number): number {
  let lo = 0;
  let hi = t ? t.count : 0;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t!.move[mid]! <= i) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && i < t!.move[lo - 1]! + t!.moves[lo - 1]! ? lo - 1 : -1;
}

/** 드릴 구멍(고정 사이클 한 번 = 구멍 하나) */
export interface NcHoles {
  count: number;
  /** 구멍 위 시작점 xyz(R 점) */
  top: Float64Array;
  /** 구멍 바닥 xyz */
  bottom: Float64Array;
  line: Uint32Array;
  tool: Int32Array;
  /** 사이클 G 코드(81, 83, 73…) */
  cycle: Uint16Array;
  /** 첫 내려가기 이동 번호 */
  move: Uint32Array;
}

export interface NcTool {
  number: number;
  /** 주석·공구 정의에서 읽은 지름(표시 단위) */
  diameter?: number;
  /** 주석에서 읽은 이름 */
  name?: string;
  /** 처음 나온 줄(0부터) */
  firstLine: number;
  moveCount: number;
  /** 이송 길이(호·드릴 포함) */
  feedLength: number;
  rapidLength: number;
  /** 예상 시간(초) */
  time: number;
  /** 이 공구의 절삭(이송·호·드릴) 이동이 지난 범위(표시 좌표 — 급속·기계 좌표 쪽 추정 이동 빼고, 없으면 undefined) */
  cutMin?: [number, number, number];
  cutMax?: [number, number, number];
  /** 가장 깊은(Z 최저) 절삭 이동의 줄(0부터) */
  minZLine?: number;
}

export interface NcStats {
  moveCount: number;
  rapidLength: number;
  /** 이송 길이(직선+호+드릴) */
  feedLength: number;
  arcCount: number;
  holeCount: number;
  toolChanges: number;
  /** 예상 시간(초) — 급속은 rapidFeed로, 이송은 F로 */
  time: number;
  rapidTime: number;
  feedTime: number;
  dwellTime: number;
  /** 공구 교환 시간 합(초, 기계 설정 toolChangeSec이 있을 때) */
  toolChangeTime: number;
  /** 실행한 블록 수(반복·부프로그램 포함) */
  blocks: number;
  /** 계산에 쓴 급속 속도(표시 단위/분) */
  rapidFeed: number;
}

/**
 * 반경 보정 구간(G41/G42 … G40, Heidenhain RL/RR … R0). 이동 [first, end)가 보정이 켜진 채 만든 이동이고,
 * first가 들어가기(보정을 켠 뒤 첫 이동), end번 이동(있으면)이 나오기 이동이다. 보정 경로 계산(comp.ts)에 쓴다.
 */
export interface NcCompRun {
  first: number;
  end: number;
  /** 1 왼쪽(G41·RL), 2 오른쪽(G42·RR) — 프로그램에 쓴 쪽 */
  side: 1 | 2;
  /**
   * 47차: 한 축 대칭(Siemens MIRROR·AMIRROR, Heidenhain 사이클 8 — 보정 평면 안 방향이 바뀐 좌표 변환) 아래라 컨트롤러가 보정 쪽을 바꿈.
   * 표시 좌표의 이동은 이미 대칭된 것이라 보정 경로는 side의 반대쪽으로 계산한다(프로그램 좌표에서 계산해 대칭한 것과 같음)
   */
  mirror?: true;
  /**
   * 572차: 기울인 작업 평면(G68.2·CYCLE800·ROT X/Y·PLANE) 아래의 구간 — 그 평면의 축(3×3 행 우선, 열 = 프로그램 x·y·z 축이 화면에서 가는 쪽).
   * 보정 경로를 이 축으로 읽은 좌표에서 셈한다(없으면 화면 평면)
   */
  frame?: number[];
  plane: NcPlane;
  /** 공구 반지름(표시 단위, 모르면 NaN) */
  radius: number;
  /** 반지름을 어디서 얻었는지(사람이 읽는 글, 모르면 '') */
  source: string;
  /** 621차: 프로그램이 값을 적지 않은 번호 — 그 값이 든 기계의 칸 이름(「D1」 · 「T1」 · 「T1 D1」 — reach.ts ReachSetup.radii의 열쇠) */
  slot?: string;
  /** 621차: 그 값에 프로그램이 더하는 것(Heidenhain TOOL CALL DR) */
  delta?: number;
  /** 621차: 반지름을 공구 주석의 지름에서 어림했다(기계의 보정 값은 아닐 수 있다) */
  noted?: true;
  /** 보정을 켠 줄(0부터) */
  line: number;
  /**
   * 선반 모드만: 공구 방향(LinuxCNC 공구 방향 0~9 — G41.1 L·옵션 toolTable·G10 L1 Q·앱 선반 공구 표 차례). 1~8이면 보정 경로를
   * 노즈 반지름 중심에서 가상 공구 끝으로 옮기고, 9는 노즈 중심 그대로, 0·없음은 정하지 않음(노즈 중심 — 경고)
   */
  orientation?: number;
  /** 공구 방향을 어디서 얻었는지(사람이 읽는 글) */
  orientationSource?: string;
  /** 선반 모드만: 앱 선반 공구 표(machine.latheToolsMm)의 열쇠 — D 번호(LinuxCNC는 공구 번호), 없으면 지금 공구 */
  tool?: number;
}

/**
 * 회전축 감기 설정. 회전축이 공작물을 돌리는(또는 공구가 공작물 둘레를 도는) 기계에서, 프로그램의 직선 축 위치를
 * 지금 각만큼 축 둘레로 돌려 공작물 기준의 공구 끝 경로를 만든다(각이 바뀌는 이동은 잘게 나눈다).
 * 회전축 중심선은 center를 지나고, 공구 끝점 제어(G43.4·G43.5·TRAORI)와 기울인 작업 평면(G68.2·G268·CYCLE800)이 켜진 동안은 감지 않는다(프로그램 좌표가 곧 공구 끝).
 * 여러 축은 A → B → C 차례로 감는다(C 회전 판이 기우는 A·B 판 위에 있는 기계 — 571차).
 */
export interface NcRotaryOptions {
  /** A·B·C가 도는 직선 축(기본 A→x, B→y, C→z. null이면 그 회전축은 무시) */
  A?: 'x' | 'y' | 'z' | null;
  B?: 'x' | 'y' | 'z' | null;
  C?: 'x' | 'y' | 'z' | null;
  /** 회전 중심(표시 좌표, 기본 원점) */
  center?: [number, number, number];
  /** 도는 방향 뒤집기(기본 false: + 각 = 공작물에 대한 공구의 오른손 법칙 방향) */
  reverse?: boolean;
  /** 나누는 각(도, 기본 2) */
  stepDeg?: number;
}

/**
 * 화면이 띠로 알릴 해석 판단(경고와 따로 — 사용자가 바로 바꿀 수 있는 것):
 * 'lathe-auto' 선반 프로그램으로 보여 선반 모드로 읽음, 'lathe-maybe' 밀링으로 읽었지만 선반일 수도 있음(568차), 'integer-units' 소수점 없는 큰 좌표가 많음(최소 입력 단위일 수 있음),
 * 'dialect' 글로 판별한 방언(dialect)으로 읽음, 'lathe-system' Fanuc 선반 G 코드 체계를 B·C로 판별함(system) 또는
 * A로 읽었지만 B·C 체계일 수 있음(system 'A' + hints)
 */
export interface NcNotice {
  /** missing-program = 다른 파일에 있을 프로그램을 찾지 못함(programs에 이름) */
  kind: 'lathe-auto' | 'lathe-maybe' | 'integer-units' | 'dialect' | 'missing-program' | 'lathe-system' | 'haas-calls' | 'cut' | 'dialect-maybe' | 'mach-dwell';
  /** cut(638차): 이동 한도에 닿아 읽기를 멈춘 줄(0부터)과 그때까지의 이동 수 · 글의 줄 수 */
  cut?: { moves: number; line: number; lines: number };
  /**
   * haas-calls(623차): 처음 나온 다섯 자리 넘는 `M98 P…`의 P와, 그것을 읽은 뜻(true = P 전체가 프로그램 번호). asked = 사용자가 고른 뜻이다.
   * mach-dwell(644차): 처음 나온 소수점 없는 휴지의 P와, 그것을 읽은 뜻(true = 1/1000초). asked = 사용자가 골랐거나 머리의 이름으로 알았다
   */
  call?: number;
  whole?: boolean;
  asked?: boolean;
  dialect?: NcDialect | 'heidenhain-iso' | 'okuma';
  /** 찾지 못한 프로그램 이름·번호(O1001·SUB1·L100 — 처음 나온 차례, 520차부터 모두) */
  programs?: string[];
  /** lathe-system: 읽은 체계 */
  system?: NcLatheSystem;
  /** lathe-system(A): B·C 체계일 수 있는 표지 코드(G91·G77·G78·G79 등). dialect-maybe(643차): ISO로 읽었지만 LinuxCNC나 Mach3의 것일 수 있는 코드(G91.1 · G90.1) */
  hints?: string[];
}

/** Fanuc 선반 G 코드 체계(A: G90/G92/G94 단순 사이클·U/W 증분, B: G77/G78/G79·G90/G91 절대/증분, C: B + G20/G21/G24·G70/G71 inch/mm) */
export type NcLatheSystem = 'A' | 'B' | 'C';

/**
 * 기계 설정(화면의 "기계·읽기 설정" — 값은 mm, 해석기가 프로그램 단위로 바꾼다)
 */
export interface NcMachineOptions {
  /** 급속 속도(mm/분, 시간 계산) */
  rapidFeedMm?: number;
  /** 608차: 회전축의 급속(도/분). 급속으로 도는 시간은 이것을 준 때만 넣는다 */
  rotaryRapid?: number;
  /** 609차: A · B · C 둘레에서 깎는 자리의 지름(mm — Haas 설정 34 · 79). Haas의 F는 늘 mm/분이라 이것을 알아야 도는 시간을 셈한다 */
  rotaryDiaMm?: (number | null)[];
  /** 공구 교환 한 번에 걸리는 시간(초, 두 번째 공구부터) */
  toolChangeSec?: number;
  /** 607차: X·Y·Z의 가속도(mm/초², 빈 Y·Z는 X와 같음). cornerMm과 함께 주면 시간에 가속과 감속을 넣는다(pace.ts) */
  accelMm?: (number | null)[];
  /** 607차: 꺾인 자리를 멈추지 않고 지날 때 길에서 벗어나도 되는 거리(mm, 0이면 꺾인 자리마다 멈춤) */
  cornerMm?: number;
  /** 첫 작업 좌표계 원점의 기계 좌표(mm) — 주면 G53·M91 값과 G28 기준점을 실제 위치로. 선반의 X는 지름(referenceMm·limitsMm도 — 562·563차) */
  offsetMm?: [number, number, number];
  /** G28·G30 기준점의 기계 좌표(mm, 기본 0,0,0 — offsetMm과 함께) */
  referenceMm?: [number, number, number];
  /** 작업 좌표로 허용하는 범위(mm, 축마다 null이면 보지 않음) — 넘으면 경고(원호는 지나는 곳까지) */
  limitsMm?: { min: (number | null)[]; max: (number | null)[] };
  /** 급속을 축마다 따로 움직이는 꺾인 길(도그레그)로 그리고 시간도 가장 긴 축으로 */
  dogleg?: boolean;
  /**
   * 선반 공구 표(공구 번호 → 노즈 반지름 mm·LinuxCNC 공구 방향 0~9). 선반 모드의 반경 보정(G41/G42)에서 파일에 그 값이 없을 때만
   * (G41.1 D·L, 옵션 toolTable, G10 L1 R·Q 다음, 공구 주석 지름 앞) 쓴다. 밀링에는 쓰지 않는다
   */
  latheToolsMm?: Record<number, { radiusMm?: number; orientation?: number }>;
  /**
   * 5축 기계 구조(579차 — 밀링만): 공구 끝점 제어 동안의 회전축 각에서 공구 방향(NcProgram.dirs)을 셈한다. 'table-AC'(테이블 둘, A가 C를 싣음)·'head-CA'(머리 둘, C가 A를 싣음)·
   * 'mixed-BC'(머리 B, 테이블 C) 꼴이고, + 쪽이 반대로 도는 축은 뒤에 붙인다('table-AC-C'). 없거나 모르는 글이면 셈하지 않는다(tooldir.ts kinOf)
   */
  axes5?: string;
  /**
   * 623차: Haas의 `M98 P31001`(되풀이 L도 K도 없고 O31001이 글에 없을 때). 'whole' = P 전체가 프로그램 번호, 'front' = 앞자리는 되풀이.
   * 없으면 앞자리를 되풀이로 읽고 알린다(NcNotice 'haas-calls')
   */
  haasCalls?: string;
}

/** 해석 결과 */
/** 645차: 작업 좌표계 하나와, 그 원점이 기준 좌표계의 원점에서 떨어진 거리(표시 단위). 모르는 축은 null이고 기준과 같은 자리로 그린다 */
export interface NcSeat {
  wcs: number;
  name: string;
  at: [number | null, number | null, number | null];
  /** 글이 값을 적은 축(비트 — G10 L2 등). 나머지는 머리의 주석이나 사용자가 넣은 값이다 */
  own: number;
}

export interface NcProgram {
  name: string;
  /** 'gcode' | 'heidenhain' */
  format: 'gcode' | 'heidenhain';
  dialect: NcDialect;
  units: 'mm' | 'inch';
  /** 원본 글(줄 글은 sourceLine(program.source, i)) */
  source: NcSource;
  moves: NcMoves;
  arcs: NcArcs;
  holes: NcHoles;
  tools: NcTool[];
  stats: NcStats;
  /** 모든 이동의 범위(이동이 없으면 undefined) */
  bounds?: Box3;
  /** 이송(절삭) 이동만의 범위 */
  feedBounds?: Box3;
  /** 공작물(프로그램에 정의가 있으면 — Heidenhain BLK FORM 등) */
  stock?: Box3;
  /** 반경 보정 구간(보정 코드가 있을 때만) */
  compRuns?: NcCompRun[];
  /** 스플라인(G5·G5.1·G5.2/G5.3) 곡선 정의와 그것을 나눈 이동(곡선이 있을 때만 — 측정이 쓴다) */
  splines?: NcSplines;
  /** 직선 조각으로 나눈 원호(감긴 각·기울인 평면에 원호가 있을 때만 — 574차) */
  bentArcs?: NcBentArcs;
  /** 선반 모드로 읽었으면 true(X = 반지름 값, XZ 평면 단면 경로, 회전축 = Z) */
  lathe?: boolean;
  /** Fanuc 계열 선반으로 읽었으면 그 G 코드 체계 */
  latheSystem?: NcLatheSystem;
  /** 회전축(A·B·C) 낱말이 있었는지 */
  rotaryAxes?: boolean;
  /** 프로그램이 G10으로 값을 준 공구 길이 보정을 켠 자리: [이동 번호, H 번호, 길이(표시 단위)]를 이어 적음(567차) */
  hLengths?: number[];
  /**
   * 636차: 도는 동안 켜진 공구 보정이 바뀔 때마다 [그 뒤의 첫 이동, 번호] — 부프로그램 · 되풀이 · GOTO를 지난 차례다. 0 = 끔, -1 = 글에서 알 수 없음.
   * 선반(Fanuc 갈래)은 T에 적은 수(T0111 → 111, T0100 → 100), Sinumerik은 날 D, LinuxCNC는 길이를 읽은 공구 표의 줄, 그 밖의 밀링은 길이의 H(G43이 켜진 채 H만 바꾼 것도). 반경의 D는 이동마다의 dNum에 있다
   */
  offs?: number[];
  /** 614차: 선반 모드에서 나사 · 탭을 깎는 이동 [처음, 끝) 짝(오름차순 — 하나라도 있을 때만) */
  threads?: number[];
  /**
   * 631차: 선반 모드에서 홈 날의 두 귀를 바꿔 쓰는 사이클(CYCLE93)의 구간마다 여섯씩 [처음 이동, 끝, 축(0 X · 2 Z), 바닥의 두 끝(표시 좌표, 작은 것부터), 큰 쪽 귀로 깎으면 1].
   * 이동은 홈의 윤곽이다(sim/turn-setup.ts turnPoints가 날의 한 귀가 가는 길로 바꾼다)
   */
  grooves?: number[];
  /** 619차: 선반의 주속 일정(G96) — 값이 바뀔 때마다 [그 뒤의 첫 이동, 적은 주속(m/분 · ft/분), 최고 회전수(적지 않았으면 0)]. 어느 이동이 주속 일정인지는 MODAL_CSS가 말한다 */
  css?: number[];
  /** 619차: 탭을 내는 구멍마다 [처음 내려가는 이동, 회전수(모르면 0), 한 바퀴에 나아가는 거리(모르면 0)]. M3 없이 M29나 사이클이 주축을 돌리는 강성 탭도 S를 적는다(이동의 회전수는 0이다) */
  taps?: number[];
  /**
   * 회전축 낱말이 있는 블록마다 [이동 번호, A, B, C, 코드]를 이어 적음(576차 — 옵션 turns로 읽을 때만, 견주기가 쓴다). 각은 증분을 더한 프로그램 값(도, 적지 않은 축은 NaN),
   * 이동 번호는 그 블록이 만들 이동(이동이 없으면 다음 이동), 코드는 0 = 그 각으로 돎 · 3 = 각이 아니라 공구 방향 벡터(577차 — 길이 1로, 578차부터 공작물 좌표로: Sinumerik A3= B3= C3=, Heidenhain LN의 TX TY TZ) · 그 밖은 돌지 않고
   * 값만 바꾸는 G 코드(92·52·10 …)
   */
  turns?: Float64Array;
  /**
   * 이동마다의 공구 방향(578·579차, tooldir.ts) — 공구 방향 벡터(A3= B3= C3=, LN의 TX TY TZ)가 있거나, 5축 기계 구조(machine.axes5)를 고르고 회전축으로 기울였거나,
   * 기울인 작업 평면에 공구를 맞췄을 때만(580차 — G53.1·CYCLE800·PLANE … TURN)
   */
  dirs?: NcDirs;
  /** 645차: 고른 작업 좌표계가 둘 이상이면, 저마다 원점을 어디에 그렸는지(처음 고른 차례 — 첫째가 화면 좌표의 기준) */
  seats?: NcSeat[];
  /** 582차: 이동마다의 면(faces.ts) — 공구가 기울거나 좌표가 공작물의 것이 아닌 이동이 하나라도 있을 때만 */
  faces?: NcFaces;
  /** 627차: 실제로 돈 블록의 차례(옵션 steps로 읽을 때만 — 프로그램 펼치기가 쓴다) */
  steps?: NcSteps;
  /** 630차: 끝에서 처음으로 이어 한 번 더 돌렸으면(옵션 again) 둘째로 돈 것의 첫 이동. 그 바로 앞의 이동 하나는 둘을 가르는 빈 것이다 */
  again?: number;
  /** 646차: 첫 이동이 떠나는 자리로 급속으로 온 줄(0부터). 어디서 오는지 몰라 이동이 되지 않는 급속이다. 이송으로 왔거나 높이를 어림한 데서 시작하면 없다 */
  entry?: number;
  /** 585차: 차례로 돌리는 프로그램들을 이었으면(chain.ts) 둘째 프로그램부터 저마다의 첫 이동 번호 */
  seams?: number[];
  /** 596차: 한 글에 이어 적은 두 물림을 나눌 만한 자리(하나라도 있을 때만) */
  breaks?: NcBreaks;
  /** 607차: 시간에 넣은 가속과 감속(machine.accelMm · cornerMm을 준 때만) */
  pace?: NcPace;
  /** 608차: 회전축이 도는 시간(회전축이 도는 블록이 있을 때만) */
  turning?: NcTurning;
  /** 화면이 띠로 알릴 해석 판단(있을 때만) */
  notices?: NcNotice[];
  /** 해석 경고(사람이 읽는 글 — "N번 줄: …" 꼴) */
  warnings: string[];
  /** 같은 경고를 줄 번호와 따로(화면이 누르면 그 줄로 가게) — warnings와 같은 차례 */
  warningItems?: NcWarningItem[];
}

/** 607차: 시간에 넣은 가속과 감속(pace.ts). moves.time · 공구와 합의 시간에는 이미 들어 있다 */
export interface NcPace {
  /** 축마다의 가속도(표시 단위/초²)와 귀 허용 폭(표시 단위) */
  accel: readonly [number, number, number];
  corner: number;
  /** 이동마다 가속과 감속으로 늘어난 시간(초) */
  extra: Float32Array;
  /** 그 합(초) */
  added: number;
  /** 회전축과 함께 돌거나 면을 모르는 자리라 가속을 넣지 않은 이동 수 */
  left: number;
  /** 608차: 프로그램이 스스로 폭을 적었으면 폭마다의 시간(처음 쓰인 차례 — 적기 앞의 넣은 폭도) */
  widths: NcWidth[];
  /** 608차: 폭이나 정밀도를 적었지만 뜻을 읽지 못해 쓰지 않은 줄 */
  unread: number[];
  /** 해석하며 적은 멈추는 자리들(프로그램 하나를 읽는 동안만) */
  marks?: PaceLog;
}

/** 608차: 모서리를 둥글리는 폭 하나와 그 폭으로 지난 시간 */
export interface NcWidth {
  /** 처음 적은 줄(넣은 폭으로 시작한 자리는 -1) */
  line: number;
  /** 길에서 벗어나도 되는 거리(표시 단위). Infinity = 묶지 않음, -1 = 넣은 폭, -2 = 블록마다 멈춤 */
  dev: number;
  /** 블록의 끝에서 이만큼 안에서만 둥글림(표시 단위, 이송 · 급속 — Sinumerik ADIS · ADISPOS). 0 = 적지 않음 */
  cut: number;
  rapid: number;
  /** 휴지까지 든 시간(초) */
  time: number;
}

/** 608차: 회전축이 도는 시간. 한 값도 없으면(도는 블록이 없거나 직선 축이 더 오래 걸림) 두지 않는다 */
export interface NcTurning {
  /** 셈에 쓴 회전축의 급속(도/분, 0 = 넣지 않음) */
  rapid: number;
  /** 회전축이 직선 축보다 오래 돌아 시간에 넣은 만큼(초). 시간의 합과 이동 · 공구의 시간에 이미 들어 있다 */
  time: number;
  /** 급속으로 돌지만 회전축의 급속을 몰라 도는 시간을 넣지 못한 블록 수 */
  fast: number;
  /** 이송의 뜻이나 지금 각을 몰라 도는 시간을 셈하지 못한 블록 수 */
  dim: number;
  /** 609차: 직선 축과 함께 도는 이송 가운데, 적힌 이송으로 가려면 회전축이 급속보다 빨리 돌아야 해서 느려진 블록 수(회전축의 급속을 준 때만) */
  held: number;
  /** 609차: 그 줄과, 적힌 이송의 몇 배로 가는지(0 ~ 1 — 같은 줄을 되풀이하면 가장 낮은 것) [줄, 몫]… 처음 지난 차례 */
  slow: number[];
  /** 609차: 직선 축과 함께 도는 이송 가운데 적힌 이송대로면 회전축이 가장 빨리 도는 속도(도/분)와 그 줄. 없으면 0과 -1 */
  peak: number;
  peakLine: number;
}

/**
 * 643차: 앞 공구의 길이 보정을 켠 채 옆으로만 옮기는 급속인가. 흔한 CAM 글은 `T2 M6` 뒤 `G0 X Y`로 자리를 잡고 나서야 `G43 H2 Z`로 새 길이를 켠다: 그 급속의 H는 앞 공구의 것이라 이 공구가 쓰는 번호가 아니다
 * (전에는 작업 시트와 공구 준비표가 T2의 H를 「1, 2」로 적었다). 기계 좌표로 간 자리(추정)도 세지 않는다
 */
export const carried = (m: { kind: ArrayLike<number>; flags: ArrayLike<number>; points: ArrayLike<number> }, i: number): boolean =>
  m.kind[i] === MOVE_RAPID && (m.points[i * 3 + 2] === m.points[i * 3 + 5] || (m.flags[i]! & (FLAG_MACHINE_EST | FLAG_START_EST)) === FLAG_MACHINE_EST);

/** 멈춤(M0 · M1 · STOP · #3006) · 작업 좌표계가 바뀜 · 차례로 이은 다음 프로그램(NcBreaks.at의 첫 칸) */
export const BREAK_STOP = 0;
export const BREAK_WCS = 1;
export const BREAK_PROGRAM = 2;
/** NcBreaks.at · base의 한 줄에 든 수 */
export const BREAK_ROW = 5;

/** 596차: 나눌 만한 자리. 해석기는 자리만 적고 뒤집어 물렸다고 보지 않는다 — 고르는 것은 사용자다(app/split.ts) */
export interface NcBreaks {
  /**
   * 실행한 차례대로 [종류 BREAK_*, 줄, 그 뒤의 첫 이동 번호, 주 프로그램에서 부른 줄(주 프로그램 안이면 -1), 그 뒤로 X · Y · Z를 모두 적은 다음의 첫 이동(다 적지 않았으면 -1)].
   * 부프로그램이나 고리 안의 멈춤은 지날 때마다 하나다
   */
  at: number[];
  /** 고른 작업 좌표계의 원점이나 단위가 바뀐 때마다 [그 뒤의 첫 이동 번호, 원점의 화면 좌표 xyz, 단위(0 mm · 1 inch)]. 첫 줄 앞은 0, 0, 0과 문서의 단위다. 원점은 아는 만큼만(G92 · G52는 넣지 않음) */
  base: number[];
  /** 주 프로그램이 끝난(M30 · M2 · %) 뒤에 남은, 저마다 끝나는 프로그램이 시작하는 줄 */
  next: number[];
  /** 공작물을 두 번 적었거나 이동 뒤에 적었을 때만(Heidenhain BLK FORM) 적은 차례대로 [그 뒤의 첫 이동 번호, 최소 xyz, 최대 xyz] */
  stock?: number[];
}

/** 578차: 공구 방향이 바뀐 블록마다 하나(이동 차례). 첫 칸은 프로그램 처음의 방향(똑바로)이고, 벡터 앞에서 A·B를 0도 밖으로 돌린 자리도 적는다 */
export interface NcDirs {
  count: number;
  /** 그 블록의 첫 이동 번호(이동이 없는 블록이면 다음 이동) */
  move: Uint32Array;
  /** 그 블록의 이동이 끝나는 번호(그 이동은 들지 않음). move와 같으면 제자리에서 돈 것 */
  end: Uint32Array;
  /** 블록이 끝났을 때의 방향 xyz(공작물 좌표, 공구 끝 → 자루, 길이 1). 모르면 0, 0, 0 */
  dir: Float32Array;
  /** 579차: 5축 기계 구조를 고른 때만 — 그 구조와 블록이 끝났을 때의 각 A·B·C(도, 벡터나 평면으로 정했거나 모르면 NaN) */
  kin?: string;
  ang?: Float64Array;
  /** 구조를 골랐거나 기울인 작업 평면에 공구를 맞춘 때만(580차) — 기록마다의 상태(tooldir.ts DirWhy) */
  why?: Uint8Array;
}

/** 582차: 이동 → 면. move[i] 이상 move[i+1] 미만인 이동의 면이 face[i]다(0 = 똑바로 선 면, -1 = 어느 면도 아님 — 회전축과 함께 도는 이동, 방향이나 출발점을 모르는 이동) */
export interface NcFaces {
  move: Int32Array;
  face: Int32Array;
  list: NcFace[];
  /**
   * 587차: 기울인 평면에 들어온 뒤 평면의 X·Y·Z 가운데 아직 적지 않은 축이 있는 점마다 [점 번호, 적은 축의 비트, 평면의 법선 xyz]를 이어 적음(있을 때만). 적지 않은 축의 자리는 들어오기 전의 자리에서
   * 온 것이라, 추정 안전 높이(G28)에서 들어왔으면 그 값도 추정이다
   */
  loose?: Float64Array;
}

/** 582차: 공구가 한 방향으로 선 면 */
export interface NcFace {
  /** 공구 방향(화면 좌표, 공구 끝 → 자루, 길이 1). 회전축만 돌린 면은 좌표가 따라 돌지 않아 0, 0, 1이다 */
  dir: number[];
  /** 회전축을 돌려 세운 면의 각 A·B·C(도, 0 이상 360 미만) */
  turn?: number[];
  /** 작업 좌표계 번호(NcMoves.wcs와 같음). 똑바로 선 면은 나누지 않아 -1 */
  wcs: number;
  /** 화면 ← 면 변환(affine.ts 꼴 12개). 없으면 적힌 좌표가 그대로 면의 좌표다 */
  frame?: number[];
  /** 이 면에 쓴 원점들 가운데 가장 높은 것의 면 좌표 Z(첫 원점이 0) */
  top: number;
}

/** 경고 하나: 글(줄 번호 없이)·첫 줄(0부터, -1 = 줄 없음)·횟수·난 줄들(처음 난 차례) */
export interface NcWarningItem {
  text: string;
  line: number;
  count: number;
  lines: number[];
}

/** 평면(XY) 윤곽 점열의 점 — MPR 윤곽·공구 경로 */
export interface PathPoint {
  x: number;
  y: number;
  z: number;
  /** 앞 점에서 이 점까지 호로 왔으면 호 중심과 중심각(XY 평면, 반시계 +, 라디안) */
  arc?: { cx: number; cy: number; sweep: number };
}

// ───────────────────────── 경고 모음 ─────────────────────────

/**
 * 같은 경고를 묶어 첫 줄 번호·횟수·난 줄들을 남긴다.
 * 520차(사용자 원칙 2026-11-02 「자르지 말 것」): 서로 다른 글 300·글마다 줄 200 한도를 거뒀다 — 301번째 글부터는 말없이 버려 머리 수도 틀렸고(「이동이 …개를 넘어 나머지는 읽지 않음」
 * 같은 끝 경고까지 사라짐), 201번째 줄부터는 코드 줄 표시·「다음 줄로」가 없었다. max는 도는 프로그램이 돌 때마다 다른 글을 낼 때 메모리를 다 쓰지 않게 하는 안전장치이고,
 * 닿으면 그 사실과 버린 횟수를 경고 하나로 남긴다
 */
export class NcWarnings {
  private map = new Map<string, { line: number; count: number; lines: Set<number> }>();
  constructor(private max = 100_000) {}
  add(msg: string, line = -1): void {
    // 248차: 파일 조각(표지·공구·가공 이름 등)을 끼운 경고에서 글자 방향을 바꾸거나 가두는 글자(U+202A~U+202E·U+2066~U+2069)가 그 뒤 앱 글
    // (「: 표지가 없음」·「모두 N번」)까지 뒤집어 보였다 — 조각은 글 안이라 화면에서 가둘 수 없어 모을 때 U+FFFD로(정보 탭·코드 줄 풍선 글·알림이 같은 글)
    msg = msg.replace(/[\u202A-\u202E\u2066-\u2069]/g, '\uFFFD');
    let w = this.map.get(msg);
    if (!w && this.map.size >= this.max) w = this.map.get((msg = `서로 다른 경고가 ${this.max}개를 넘어 그 뒤 경고는 싣지 않음`));
    if (!w) this.map.set(msg, (w = { line, count: 0, lines: new Set() }));
    w.count++;
    // 같은 경고가 난 줄(줄 앞 표시·다시 누르면 다음 자리로). 엔진의 Set은 2^24개를 넘으면 던진다
    if (line >= 0 && w.lines.size < 1 << 24) w.lines.add(line);
  }
  /** 경고마다 글·첫 줄(-1 = 줄 없음)·횟수·난 줄들 */
  items(): NcWarningItem[] {
    const out: NcWarningItem[] = [];
    for (const [text, w] of this.map) out.push({ text, line: w.line, count: w.count, lines: [...w.lines] });
    return out;
  }
  list(): string[] {
    const out: string[] = [];
    for (const [msg, w] of this.map) {
      const at = w.line >= 0 ? `${w.line + 1}번 줄: ` : '';
      out.push(w.count > 1 ? `${at}${msg} (모두 ${w.count}번)` : at + msg);
    }
    return out;
  }
}

// ───────────────────────── 이동 쌓기 ─────────────────────────

/** ES2024 `ArrayBuffer.prototype.transfer`(tsconfig lib가 ES2023이라 형을 따로 — 2024년 3월 앞의 브라우저에는 없다, MDN Baseline) */
type MovableBuffer = ArrayBuffer & { transfer?: (byteLength: number) => ArrayBuffer };

/**
 * 형식 배열을 길이 n으로(늘리면 뒤는 0, 줄이면 앞 n개). 548차: 버퍼를 혼자 차지한 배열(쌓는 배열)은 옛 버퍼를 `transfer`로 떼어(길이 0)
 * 그 자리에서 놓아준다 — 줄이면 앞 n개를 옮기고, 늘리면 새 배열에 복사한 뒤 `transfer(0)`(늘리기를 transfer로 하면 0으로 채운 뒤쪽까지
 * 메모리를 실제로 잡는다). 전에는 복사한 옛 배열이 쓰레기 수거까지 남아, 마무리(finish)에서 쌓던 배열과 자른 사본이 함께 있었다. `transfer`가 없으면 전처럼 복사
 */
function grow<T extends Float64Array | Float32Array | Uint32Array | Int32Array | Uint8Array | Uint16Array | Int16Array>(a: T, n: number): T {
  const buf = a.buffer as MovableBuffer;
  const C = a.constructor as { new (n: number): T; new (b: ArrayBuffer): T };
  const own = typeof buf.transfer === 'function' && a.byteOffset === 0 && a.byteLength === buf.byteLength;
  if (n <= a.length) return own ? new C(buf.transfer!(n * a.BYTES_PER_ELEMENT)) : (a.slice(0, n) as T);
  const b = new C(n);
  b.set(a);
  if (own) buf.transfer!(0);
  return b;
}

/** 이동·호·구멍을 형식 배열에 쌓는다(두 배씩 늘린다) */
export class MoveBuilder {
  count = 0;
  /**
   * 이동 한도에 막혔는지: 넣지 못한 이동이 있거나 한 블록 안 반복이 남은 이동 수를 넘어 멈췄다. 해석기는 이것을 보고 그 줄에서 읽기를 멈추고 한 번 경고한다.
   * 이동은 push로만 쌓이므로 한도는 push에서 지킨다 — 한 이동이 여러 이동이 되는 어떤 길(모서리, 회전축 감기, 도그레그, 조각으로 나눈 곡선)도 넘지 못한다
   */
  overflow = false;
  private cap: number;
  kind: Uint8Array;
  points: Float64Array;
  line: Uint32Array;
  tool: Int32Array;
  feed: Float32Array;
  spindle: Float32Array;
  arc: Int32Array;
  flags: Uint16Array;
  wcs: Uint8Array;
  time: Float32Array;
  modal: Uint16Array;
  hNum: Int16Array;
  dNum: Int16Array;

  arcCount = 0;
  private arcCap = 64;
  arcCenter = new Float64Array(64 * 3);
  arcPlane = new Uint8Array(64);
  arcSweep = new Float64Array(64);

  holeCount = 0;
  private holeCap = 64;
  holeTop = new Float64Array(64 * 3);
  holeBottom = new Float64Array(64 * 3);
  holeLine = new Uint32Array(64);
  holeTool = new Int32Array(64);
  holeCycle = new Uint16Array(64);
  holeMove = new Uint32Array(64);

  constructor(
    start: ArrayLike<number> = [0, 0, 0],
    cap = 1024,
    /** 이동 수 한도 */
    readonly limit = Infinity,
  ) {
    this.cap = cap;
    this.kind = new Uint8Array(cap);
    this.points = new Float64Array((cap + 1) * 3);
    this.line = new Uint32Array(cap);
    this.tool = new Int32Array(cap);
    this.feed = new Float32Array(cap);
    this.spindle = new Float32Array(cap);
    this.arc = new Int32Array(cap);
    this.flags = new Uint16Array(cap);
    this.wcs = new Uint8Array(cap);
    this.time = new Float32Array(cap);
    this.modal = new Uint16Array(cap);
    this.hNum = new Int16Array(cap);
    this.dNum = new Int16Array(cap);
    this.points[0] = start[0]!;
    this.points[1] = start[1]!;
    this.points[2] = start[2]!;
  }

  /** 마지막 점 */
  lastX(): number {
    return this.points[this.count * 3]!;
  }
  lastY(): number {
    return this.points[this.count * 3 + 1]!;
  }
  lastZ(): number {
    return this.points[this.count * 3 + 2]!;
  }

  /** 첫 이동 전 시작점을 바꾼다(위치를 모르다가 알게 됐을 때) */
  setLast(x: number, y: number, z: number): void {
    const k = this.count * 3;
    this.points[k] = x;
    this.points[k + 1] = y;
    this.points[k + 2] = z;
  }

  private ensure(): void {
    if (this.count < this.cap) return;
    const n = this.cap * 2;
    this.kind = grow(this.kind, n);
    this.points = grow(this.points, (n + 1) * 3);
    this.line = grow(this.line, n);
    this.tool = grow(this.tool, n);
    this.feed = grow(this.feed, n);
    this.spindle = grow(this.spindle, n);
    this.arc = grow(this.arc, n);
    this.flags = grow(this.flags, n);
    this.wcs = grow(this.wcs, n);
    this.time = grow(this.time, n);
    this.modal = grow(this.modal, n);
    this.hNum = grow(this.hNum, n);
    this.dNum = grow(this.dNum, n);
    this.cap = n;
  }

  /** 더 쌓을 수 없는지(한도에 닿았으면 overflow를 켠다) */
  full(): boolean {
    if (this.count >= this.limit) this.overflow = true;
    return this.overflow;
  }

  /** 이동 하나를 더한다(시작점은 마지막 점). 이동 번호를 돌려준다. 더 쌓을 수 없으면 넣지 않고 -1 */
  push(kind: number, x: number, y: number, z: number, line: number, tool: number, feed: number, spindle: number, flags: number, wcs: number, arc = -1, modal = 0, h = -1, d = -1): number {
    if (this.full()) return -1;
    this.ensure();
    const i = this.count;
    this.modal[i] = modal;
    this.hNum[i] = h;
    this.dNum[i] = d;
    this.kind[i] = kind;
    this.line[i] = line;
    this.tool[i] = tool;
    this.feed[i] = feed;
    this.spindle[i] = spindle;
    this.arc[i] = arc;
    this.flags[i] = flags;
    this.wcs[i] = wcs;
    const k = (i + 1) * 3;
    this.points[k] = x;
    this.points[k + 1] = y;
    this.points[k + 2] = z;
    this.count = i + 1;
    return i;
  }

  /** 호를 표에 더하고 번호를 돌려준다 */
  pushArc(cx: number, cy: number, cz: number, plane: number, sweep: number): number {
    if (this.arcCount >= this.arcCap) {
      const n = this.arcCap * 2;
      this.arcCenter = grow(this.arcCenter, n * 3);
      this.arcPlane = grow(this.arcPlane, n);
      this.arcSweep = grow(this.arcSweep, n);
      this.arcCap = n;
    }
    const i = this.arcCount++;
    this.arcCenter[i * 3] = cx;
    this.arcCenter[i * 3 + 1] = cy;
    this.arcCenter[i * 3 + 2] = cz;
    this.arcPlane[i] = plane;
    this.arcSweep[i] = sweep;
    return i;
  }

  /**
   * 이동으로 넣지 못한 호 a를 표에서 뺀다. a 뒤의 호는 이 호를 넣는 사이 앞에 끼운 모서리 둥글리기뿐이고 마지막 이동이 그 호다 —
   * 맨 뒤 호만 지우면 그 호가 지워지므로 한 칸 당기고 이동의 호 번호를 고친다
   */
  dropArc(a: number): void {
    const n = --this.arcCount;
    if (a >= n) return;
    this.arcCenter.copyWithin(a * 3, (a + 1) * 3, (n + 1) * 3);
    this.arcPlane.copyWithin(a, a + 1, n + 1);
    this.arcSweep.copyWithin(a, a + 1, n + 1);
    const m = this.count - 1;
    if (m >= 0 && this.arc[m]! > a) this.arc[m] = this.arc[m]! - 1;
  }

  pushHole(top: ArrayLike<number>, bottom: ArrayLike<number>, line: number, tool: number, cycle: number, move: number): void {
    if (this.holeCount >= this.holeCap) {
      const n = this.holeCap * 2;
      this.holeTop = grow(this.holeTop, n * 3);
      this.holeBottom = grow(this.holeBottom, n * 3);
      this.holeLine = grow(this.holeLine, n);
      this.holeTool = grow(this.holeTool, n);
      this.holeCycle = grow(this.holeCycle, n);
      this.holeMove = grow(this.holeMove, n);
      this.holeCap = n;
    }
    const i = this.holeCount++;
    for (let a = 0; a < 3; a++) {
      this.holeTop[i * 3 + a] = top[a]!;
      this.holeBottom[i * 3 + a] = bottom[a]!;
    }
    this.holeLine[i] = line;
    this.holeTool[i] = tool;
    this.holeCycle[i] = cycle;
    this.holeMove[i] = move;
  }

  /**
   * 꼭 맞는 크기로 잘라 모델 배열로. 548차: 쌓던 배열을 grow로 옮겨(옛 버퍼는 그 자리에서 놓아줌) 빌더도 그 배열을 그대로 든다 —
   * 마무리 뒤에는 쌓지 않는다(쌓으면 결과 배열이 옮겨져 빈다)
   */
  finish(): { moves: NcMoves; arcs: NcArcs; holes: NcHoles } {
    const n = this.count;
    const a = this.arcCount;
    const h = this.holeCount;
    this.cap = n;
    this.arcCap = a;
    this.holeCap = h;
    return {
      moves: {
        count: n,
        kind: (this.kind = grow(this.kind, n)),
        points: (this.points = grow(this.points, (n + 1) * 3)),
        line: (this.line = grow(this.line, n)),
        tool: (this.tool = grow(this.tool, n)),
        feed: (this.feed = grow(this.feed, n)),
        spindle: (this.spindle = grow(this.spindle, n)),
        arc: (this.arc = grow(this.arc, n)),
        flags: (this.flags = grow(this.flags, n)),
        wcs: (this.wcs = grow(this.wcs, n)),
        time: (this.time = grow(this.time, n)),
        modal: (this.modal = grow(this.modal, n)),
        hNum: (this.hNum = grow(this.hNum, n)),
        dNum: (this.dNum = grow(this.dNum, n)),
      },
      arcs: { count: a, center: (this.arcCenter = grow(this.arcCenter, a * 3)), plane: (this.arcPlane = grow(this.arcPlane, a)), sweep: (this.arcSweep = grow(this.arcSweep, a)) },
      holes: {
        count: h,
        top: (this.holeTop = grow(this.holeTop, h * 3)),
        bottom: (this.holeBottom = grow(this.holeBottom, h * 3)),
        line: (this.holeLine = grow(this.holeLine, h)),
        tool: (this.holeTool = grow(this.holeTool, h)),
        cycle: (this.holeCycle = grow(this.holeCycle, h)),
        move: (this.holeMove = grow(this.holeMove, h)),
      },
    };
  }
}

// ───────────────────────── 화면 패널 도움 ─────────────────────────

/**
 * 줄 → 이동 목록(CSR): 줄 i의 이동 번호는 moves[offsets[i]..offsets[i+1]).
 * 부프로그램·반복으로 한 줄이 여러 이동을 만들 수 있다. 코드 보기에서 줄을 고르면 이동을 강조할 때 쓴다.
 * 549차: 이동의 줄 번호가 차례대로 늘기만 하면(부프로그램·되풀이·뒤로 가는 줄이 없는 글) 목록은 0, 1, 2, …라 만들지 않는다(전에는 이동당 4 B를 워커와 메인에 한 벌씩 더 들었다).
 * 550차: 그런 글은 자리 표(offsets — 줄당 4 B)도 만들지 않는다(둘 다 없음) — 줄 i의 이동은 이동 표의 줄 번호(moves.line — 차례대로 늘기만 함)를 이분 탐색한
 * [i의 첫 자리, i+1의 첫 자리) 그대로(doc.ts lineMoveRange·lineMoveAt). 549차는 자리 표를 남겨 8,000,000줄 글이면 32 MB를 워커와 메인에 한 벌씩 들었다
 */
export function ncLineMoves(p: NcProgram): { offsets?: Uint32Array; moves?: Uint32Array } {
  const lc = p.source.lineCount;
  const m = p.moves;
  let ordered = !m.count || m.line[m.count - 1]! < lc;
  for (let i = 1; ordered && i < m.count; i++) if (m.line[i]! < m.line[i - 1]!) ordered = false;
  if (ordered) return {};
  const offsets = new Uint32Array(lc + 1);
  for (let i = 0; i < m.count; i++) offsets[m.line[i]! + 1]!++;
  for (let i = 0; i < lc; i++) offsets[i + 1]! += offsets[i]!;
  const fill = offsets.slice(0, lc);
  const moves = new Uint32Array(m.count);
  for (let i = 0; i < m.count; i++) moves[fill[m.line[i]!]!++] = i;
  return { offsets, moves };
}

/**
 * 이동마다 끝난 시각(초, 누적) — 재생 막대·남은 시간에.
 * 280차: 이동 시간은 Float32Array라 float32 밖 시간(정보 탭 급속 속도 1e-39·공구 교환 시간 1e39처럼 받는 수, 프로그램의 아주 작은 F)이 무한대로 들어와
 * 시간표가 무한대였다 — 재생 막대 처음(0 × 무한대)이 NaN 시각·공구 표시 NaN, 재생은 그 이동에서 끝나지 않았다. 유한하지 않은 이동 시간은 float32 가장 큰 수(+무한대)·0(NaN)으로 센다
 */
export function ncTimeline(p: NcProgram): Float64Array {
  const t = new Float64Array(p.moves.count);
  let acc = 0;
  for (let i = 0; i < p.moves.count; i++) {
    const s = p.moves.time[i]!;
    acc += Number.isFinite(s) ? s : s > 0 ? 3.4028234663852886e38 : 0;
    t[i] = acc;
  }
  return t;
}

/** 시각(초)에 하고 있는 이동 번호(재생용, 이분 탐색) */
export function ncMoveAtTime(timeline: Float64Array, sec: number): number {
  let lo = 0;
  let hi = timeline.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (timeline[mid]! < sec) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * 이동이 그려지는 선분 묶음 id(ncToScene과 같은 규칙): 기계 좌표 쪽 추정 이동 'nc-machine', 급속 'nc-rapid',
 * 드릴 사이클의 내려가는 이송 'nc-drill-<공구>', 그 밖의 이송·호 'nc-cut-<공구>'(공구 없음은 'none').
 * 장면(scene.ts)과 측정 붙잡기 점(app/snap.ts)이 함께 쓴다 — 붙잡기 점이 그 묶음의 숨김·단면을 따르게
 */
export function ncPathSetId(kind: number, flags: number, tool: number): string {
  if (flags & FLAG_MACHINE_EST) return 'nc-machine';
  if (kind === MOVE_RAPID) return 'nc-rapid';
  const key = tool < 0 ? 'none' : String(tool);
  return kind === MOVE_DRILL ? `nc-drill-${key}` : `nc-cut-${key}`;
}

// ───────────────────────── 기하 도움 ─────────────────────────

/** 평면의 두 축과 직선 축 번호(0 x, 1 y, 2 z) */
export const PLANE_AXES: readonly (readonly [number, number, number])[] = [
  [0, 1, 2], // G17 XY, 법선 Z
  [2, 0, 1], // G18 ZX, 법선 Y
  [1, 2, 0], // G19 YZ, 법선 X
];

/** 이동 i의 시작·끝 */
export function moveStart(m: NcMoves, i: number): [number, number, number] {
  const k = i * 3;
  return [m.points[k]!, m.points[k + 1]!, m.points[k + 2]!];
}
export function moveEnd(m: NcMoves, i: number): [number, number, number] {
  const k = (i + 1) * 3;
  return [m.points[k]!, m.points[k + 1]!, m.points[k + 2]!];
}

/** 호 길이(나선 포함) */
export function arcLength(s: ArrayLike<number>, e: ArrayLike<number>, center: ArrayLike<number>, plane: number, sweep: number): number {
  const [a0, a1, a2] = PLANE_AXES[plane] ?? PLANE_AXES[0]!;
  const r0 = Math.hypot(s[a0]! - center[a0]!, s[a1]! - center[a1]!);
  const r1 = Math.hypot(e[a0]! - center[a0]!, e[a1]! - center[a1]!);
  const planar = ((r0 + r1) / 2) * Math.abs(sweep);
  return Math.hypot(planar, e[a2]! - s[a2]!);
}

/** 공구 종류 낱말(수 바로 뒤에 오면 그 수가 공구 지름) */
const TOOL_KIND = String.raw`(?:FLAT|BALL|BULL|END|E\/?M\b|DRILL|TAP|REAM|MILL|SPOT|CHAMF|CENTER|BORE|CUTTER|BIT|SLOT|FACE)`;
/** 날 수("4 FLUTE" · "4FL" · "3-FLUTE") */
const FLUTES = String.raw`\d+\s*-?\s*(?:FL|FLT|FLUTES?|Z|TEETH|TOOTH)\b`;
/** 유니파이 나사의 산 수와 계열("-20 UNC", "-28 UNF 2B") */
const UNIFIED = String.raw`-\d+\s*(?:UN[CFS]?|UNEF|N[CF])\b(?:[\s-]*\d[AB]\b)?`;
const re = (s: string): RegExp => new RegExp(s, 'i');
const KIND_NEXT = re(`^[\\s-]*(?:${FLUTES}[\\s.-]*)?(?:DIA|Ø|⌀|${TOOL_KIND})`);
/** 인치 프로그램의 단위 없는 분수 뒤 공구 이름("1/2 ENDMILL" · "1/4-20 TAP") */
const FRACTION_NEXT = re(`^[\\s-]*(?:${FLUTES}[\\s.-]*|\\d+\\s+)?${TOOL_KIND}`);
const UNIFIED_NEXT = re(`^${UNIFIED}`);
const FLUTES_LEFT = re(`^${FLUTES}`);
const HAS_KIND = re(TOOL_KIND);
const DIA_KEY = /(?:^|[^A-Z])(?:D|DIA|DIAM|DIAMETER|Ø|⌀)\s*[=:]?\s*$/i;
/** "DIA. 10 ENDMILL" — 공구 낱말이 함께 있을 때만(프로그램 제목 "FLANGE DIA. 100"은 전처럼) */
const DIA_DOT = /(?:^|[^A-Z])DIA\.\s+$/i;
/** "TOOL - 1 DIA. OFF. - 41 LEN. - 1 DIA. - 10." — 칸마다 「이름 - 값」으로 적는 꼴의 지름(공구라는 글이 있을 때만) */
const DIA_DASH = /(?:^|[^A-Z])DIA(?:M|METER)?\.?\s+-\s+$/i;

/** 공구 주석 속 길이 하나: 값(적힌 단위), 단위, 분수인지, 자리와 앞·뒤 글(가까운 60자 — 수가 아주 많은 긴 주석도 한 번 훑는 일로) */
interface CommentLength {
  at: number;
  end: number;
  v: number;
  unit?: 'mm' | 'inch';
  frac: boolean;
  before: string;
  after: string;
}

/**
 * 576차: 주석 속 수를 모두 — 대분수(1-1/2 · 1 1/2: 분모가 2·4·8…64이고 앞 수가 공구 번호가 아닐 때), 분수, 쉼표 소수(8,5 — 글자 바로 뒤(T1,5MM)나 날 수 앞(10,3 FLUTE)은
 * 쉼표로 나눈 두 수)를 한 수로 읽고 바로 뒤 단위를 붙인다. 빈칸 뒤 따옴표가 이름을 열면("DRILL") 인치 표시가 아니다 — 분수 뒤와 인치 프로그램은 어느 쪽이든 인치라 그대로 둔다
 */
function commentLengths(t: string, mm: boolean): CommentLength[] {
  const out: CommentLength[] = [];
  const near = (i: number): string => t.slice(Math.max(0, i - 60), i);
  const num = /(?:(\d+)(-|\s+))?(\d+)\s*\/\s*(\d+)|\d+(?:\.\d*)?|\.\d+/g;
  for (let m = num.exec(t); m; m = num.exec(t)) {
    let at = m.index;
    let v: number;
    const frac = m[4] !== undefined;
    if (frac) {
      v = +m[3]! / +m[4]!;
      const whole = +(m[1] ?? 0);
      const mixed = whole > 0 && v < 1 && [2, 4, 8, 16, 32, 64].includes(+m[4]!) && (m[2] === '-' || whole < 5) && !/(?:[A-Z#.]|\bNO\.?\s*|\bTOOL\s*|\d[-/])$/i.test(near(at));
      if (mixed) v += whole;
      else if (m[1]) at += m[1].length + m[2]!.length;
      // 날짜(12/23/2026)·0으로 나누기
      if (!Number.isFinite(v) || /[\d./]$/.test(near(at)) || t[num.lastIndex] === '/') continue;
    } else {
      v = parseFloat(m[0]);
      const comma = /^,\d+/.exec(t.slice(num.lastIndex, num.lastIndex + 60));
      const before = near(at);
      if (comma && !m[0].includes('.') && (!/[A-Z#]\s*$/i.test(before) || DIA_KEY.test(before)) && !FLUTES_LEFT.test(t.slice(num.lastIndex + 1, num.lastIndex + 61))) {
        v = parseFloat(`${m[0]}.${comma[0].slice(1)}`);
        num.lastIndex += comma[0].length;
      }
    }
    const rest = t.slice(num.lastIndex, num.lastIndex + 80);
    const u = /^\s*(mm|in(?:ch(?:es)?)?(?![A-Z])|")/i.exec(rest);
    const opens = mm && !!u && !frac && /^\s+"[A-Z가-힣][^"]*[A-Z가-힣][^"]*"/i.test(rest);
    const unit = !u || opens ? undefined : u[1]!.toLowerCase() === 'mm' ? 'mm' : 'inch';
    const skip = unit ? u![0].length : 0;
    out.push({ at, end: num.lastIndex + skip, v, ...(unit ? { unit } : {}), frac, before: near(at), after: rest.slice(skip) });
  }
  return out;
}

/**
 * 576차: 지름이 아닌 길이의 이름 — 2 = 지름일 수 없음(전체 길이 OAL · 날 길이 LOC · 모서리 CR …), 1 = 다른 길이가 지름으로 분명할 때만 물러남
 * ("75MM LONG 10MM DRILL"의 75. "10MM LONG DRILL"은 10이 지름), 0 = 이름 없음. 이름이 두 수 사이에 있으면("1" LOC 1/2" EM") 어느 쪽 것인지 몰라 0
 */
function lengthName(c: CommentLength): 0 | 1 | 2 {
  const b = /(?:^|[^A-Z])(OAL|LOC|LENGTH|LEN|L|STICK\s*-?\s*OUT|DEPTH|CR|CRAD|RAD|RADIUS|R|SHANK|SHK)(\s*[=:]\s*|\s*)$/i.exec(c.before);
  if (b && (/[=:]/.test(b[2]!) || !/(?:\d|MM|IN|")\s*$/i.test(c.before.slice(0, b.index + b[0].indexOf(b[1]!))))) return /^SH/i.test(b[1]!) ? 1 : 2;
  const a = /^\s*-?\s*(?:(LONG|LG|DEEP(?!\s*HOLE))\b|(REACH|SHANK|SHK)\b|(OAL|LOC|LENGTH|FLUTE\s+LENGTH)\b)(\s*[=:]?\s*[\d.])?/i.exec(c.after);
  if (!a || (a[4] && !a[1])) return 0;
  return a[3] ? 2 : 1;
}

/**
 * 주석에서 공구 지름·이름을 읽는다(예: "T1 D=6. CR=0. - FLAT END MILL", "6mm endmill", "1/4\" DRILL").
 * 576차: 지름은 차례로 — D=·DIA가 붙은 수 → 미터 나사 탭의 호칭(M8x1.25) → 볼의 R(지름의 반) → 인치 분수 → (인치 프로그램) 단위 없는 분수 + 공구 이름 →
 * 단위가 붙은 첫 길이(전체 길이·자루처럼 다른 이름이 붙은 것은 뺀다) → "10.2 DIA DRILL". 뜻이 둘인 꼴은 전 답을 둔다
 */
export function toolInfoFromComment(text: string, units: 'mm' | 'inch'): { diameter?: number; name?: string } {
  const t = text.trim();
  if (!t) return {};
  const all = commentLengths(t, units === 'mm');
  const conv = (c: CommentLength): number => {
    const u = c.frac ? 'inch' : c.unit;
    return u === 'mm' && units === 'inch' ? c.v / 25.4 : u === 'inch' && units === 'mm' ? c.v * 25.4 : c.v;
  };
  let diameter: number | undefined;
  const tool = HAS_KIND.test(t);
  // T5 H5 D5의 D5는 보정 번호(셋이 같은 수이고 다른 길이가 있을 때만)
  const offset = /(?:^|[^A-Z])T0*(\d+)\s*[,;]?\s*H0*\1\s*[,;]?\s*D0*\1(?![\d.,/])/i.exec(t);
  const isOffset = (c: CommentLength): boolean => !!offset && c.at >= offset.index && c.at < offset.index + offset[0].length;
  const keyed = all.findIndex((c) => (DIA_KEY.test(c.before) || (tool && DIA_DOT.test(c.before)) || ((tool || /\bTOOL\b/i.test(t)) && DIA_DASH.test(c.before))) && !isOffset(c));
  if (keyed >= 0) {
    const c = all[keyed]!;
    const prev = all[keyed - 1];
    // "10.2 DIA 3 FLUTE"의 지름은 앞 수, 뒤 수는 날 수(뒤가 날 수가 아니면 뒤 수 — "TOOL 1 DIA 10")
    const flip = prev && !c.unit && !c.frac && FLUTES_LEFT.test(`${c.v}${c.after}`) && /^\s*(?:DIA(?:M|METER)?\.?|Ø|⌀)\s*$/i.test(t.slice(prev.end, Math.min(c.at, prev.end + 60)));
    diameter = conv(flip ? prev : c);
  }
  const tap = /\bTAP\b|GEWINDEBOHR/i.test(t) && !/DRILL|MILL|KERNLOCH/i.test(t);
  if (diameter === undefined && tap) {
    // T5 M6 TAP의 M6은 공구 교환일 수 있어 읽지 않는다
    const m = /(?:^|[^A-Z0-9])M(\d+(?:[.,]\d+)?)(?![\d.])/i.exec(t.replace(/T\d+\s+M0?6(?![\d.,]|\s*[X×*])/gi, ''));
    if (m) diameter = parseFloat(m[1]!.replace(',', '.')) / (units === 'inch' ? 25.4 : 1);
  }
  if (diameter === undefined && /BALL|KUGEL|SPHER|볼/i.test(t)) {
    const c = all.find((x) => /(?:^|[^A-Z])R\s*[=:]?\s*$/i.test(x.before));
    if (c) diameter = 2 * conv(c);
  }
  if (diameter === undefined) {
    const inch = all.filter((c) => c.frac && (c.unit === 'inch' || (tap && UNIFIED_NEXT.test(c.after))));
    const bare = units === 'inch' ? all.find((c) => c.frac && !c.unit && FRACTION_NEXT.test(c.after)) : undefined;
    const list = [...inch, ...(bare && !inch.includes(bare) ? [bare] : []), ...all.filter((c) => !c.frac && c.unit)].map((c) => ({ c, name: lengthName(c) })).filter((x) => x.name < 2);
    const first = list[0];
    // "T3 | 6. BALL ENDMILL | H3" — 칸 처음의 소수점 있는 수 바로 뒤가 공구 이름이면 프로그램 단위의 지름
    const cell = first ? undefined : all.find((x) => /\|\s*$/.test(x.before) && t.slice(x.at, x.end).includes('.') && KIND_NEXT.test(x.after));
    const sure = first && (first.name || /^\s*-?\s*(?:SHANK|SHK)\b/i.test(first.c.after)) ? list.find((x) => !x.name && KIND_NEXT.test(x.c.after)) : undefined;
    const c = (sure ?? first)?.c ?? cell ?? (tool ? all.find((x) => /^\s*(?:DIA(?:M|METER)?|Ø|⌀)(?![A-Z]|\.?\s*-?\s*OFF)/i.test(x.after) && !/(?:[A-Z#=]|\bNO\.?\s*|\bTOOL\s*-?\s*)$/i.test(x.before)) : undefined) ?? all.find((x) => DIA_KEY.test(x.before));
    if (c) diameter = conv(c);
  }
  // 이름: 공구 번호·'키=값' 표기(D=6. CR=0. ZMIN=-5.)를 빼고 남은 글
  let name = t
    .replace(/^\s*(?:T|TOOL)\s*#?\s*\d+\s*[:=\-|]?\s*/i, '')
    .replace(/\b[A-Z][A-Z0-9]{0,7}\s*=\s*[-+]?(?:\d+\.?\d*|\.\d+)\S*/gi, ' ')
    .replace(/(?:^|\s)[-|:,;]+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (name.length > 80) name = name.slice(0, 80);
  // "T13 : 3.0"(CamBam)처럼 수만 남으면 지름으로 본다
  if (/^(?:\d+(?:[.,]\d*)?|\.\d+)$/.test(name)) {
    if (diameter === undefined) diameter = parseFloat(name.replace(',', '.'));
    name = '';
  }
  const out: { diameter?: number; name?: string } = {};
  if (diameter !== undefined && diameter > 0 && diameter < 1e4) out.diameter = diameter;
  if (name) out.name = name;
  return out;
}
