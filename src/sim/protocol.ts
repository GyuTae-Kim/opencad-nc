/**
 * 깎기 시뮬레이션 워커(src/worker/sim.worker.ts)와 화면(src/app/sim.ts) 사이의 메시지 꼴.
 * 화면 → 워커: 처음(이동·격자·공구), 목표 자리(재생 막대), 색 바꾸기. 워커 → 화면: 바뀐 조각 그물·옆면·바닥, 급속 사건, 계산 통계.
 * gen은 설정을 바꿔 새로 시작할 때마다 늘린다(옛 결과는 화면이 버린다).
 */
import type { SimEvent, SimMoves, SimPosition } from './engine';
import type { NcFaces } from '../model';
import type { BiteInput, Bites } from './bite';
import type { FixtureInput, FixtureResult } from './fixture';
import type { GridSpec } from './grid';
import type { LoadInput, SimLoad } from './load';
import type { PlainArrays, SimColorMode, TileArrays } from './mesh';
import type { SimBox } from './setup';
import type { TargetUnit } from './target';
import type { SimTool } from './tool';
import type { TurnFacts, TurnInput } from './turn';
import type { TurnLoop } from './turn-shape';
import type { CompVia } from './via';
import type { WholeInput, WholeResult } from './whole';

/** 621차: 있으면 반경 보정으로 옮긴 길을 깎는다(via.ts). 요청의 나머지와 답의 이동 번호는 모두 프로그램의 것이다 */
interface Shifted {
  via?: CompVia;
}

export interface SimInitRequest extends Shifted {
  type: 'init';
  gen: number;
  moves: SimMoves;
  grid: GridSpec;
  /** 공구 번호별 값(없는 번호는 defaultTool) */
  tools: { number: number; tool: SimTool }[];
  defaultTool: SimTool;
  mode: SimColorMode;
  /** 급속 사건으로 볼 깊이 */
  rapidTol: number;
  /** 저장점에 쓸 메모리(바이트) */
  checkpointBytes: number;
  target: SimPosition;
  /** 605차: 있으면 공구가 한꺼번에 깎는 양을 잰다(판재는 이송을 모르므로 없음) */
  load?: LoadInput;
  /** 607차: 깎는 양만 잰다(작업 시트) — 그물을 만들지 않고, 결과의 tiles는 늘 비어 있다 */
  quiet?: true;
  /** 611차: 있으면 급속 · 자루 · 홀더가 닿는지를(612차: 한꺼번에 깎는 양도) 다른 면에서도 깎인 소재로 본다(flesh.ts) */
  others?: SimOthers;
  /** 매끈한 음영의 벽 문턱(칸 크기에 곱할 값, 없으면 WALL_SLOPE — 판재는 panelWallSlope) */
  wallSlope?: number;
}

/** 611차: 자리를 아는 다른 면들 */
export interface SimOthers {
  faces: NcFaces;
  ids: number[];
  /** 해석기의 이동 표시 그대로(init의 것은 고른 면만 남긴 것) */
  flags: Uint16Array;
  /** 소재 상자(화면의 좌표)와 칸의 크기 */
  box: SimBox;
  cell: number;
  /** 상자 밖은 살이 아닌가 — 고른 면의 소재를 직접 정했으면 거짓 */
  clip: boolean;
  /** 다른 면이 처음 깎는 이동 */
  first: number;
}

/** 610차: 모든 면을 합친 모양(whole.ts). 끝까지 깎은 것 하나뿐이라 목표 자리를 보내지 않는다 */
export interface SimWholeRequest extends WholeInput, Shifted {
  type: 'whole';
  gen: number;
}

/** 613차: 고정구에 닿는 줄(fixture.ts). 소재를 깎는 것과 따로, 저마다의 워커가 한 번 셈한다 */
interface SimFixtureRequest extends FixtureInput, Shifted {
  type: 'fixture';
  gen: number;
}

/** 613차: 고정구 파일(STL · 3MF · OBJ)의 삼각형 */
export interface SimSolidRequest {
  type: 'solid';
  gen: number;
  file: Blob;
}

/** 614차: 선반(turn.ts). 처음에 프로그램을 끝까지 깎아 안 것을 모두 보내고, 그 뒤로는 목표 자리의 단면을 보낸다 */
export interface SimTurnRequest extends TurnInput {
  type: 'turn';
  gen: number;
  inch: boolean;
  target: SimPosition;
}

/** 632차: 길의 토막마다 무는 양(bite.ts). 한 번 셈하고 끝난다. 토막의 이동 번호는 프로그램의 것이라 답을 바꾸지 않는다 */
export interface SimBiteRequest extends BiteInput {
  type: 'bite';
  gen: number;
}

export type SimRequest = SimBiteRequest | SimTurnRequest | SimInitRequest | SimWholeRequest | SimFixtureRequest | SimSolidRequest | { type: 'target'; gen: number; target: SimPosition } | { type: 'mode'; gen: number; mode: SimColorMode };

export interface SimStats {
  /** 계산에 쓴 시간 합(ms, 그물 만들기 빼고) */
  computeMs: number;
  /** 그물 만들기 시간 합(ms) */
  meshMs: number;
  /** 살펴본 마디 수 합 */
  work: number;
  checkpoints: number;
  checkpointBytes: number;
  rewinds: number;
}

/** 576차: SimHit 목록을 칸마다 형식 배열로(옮겨 넘김) */
export interface SimHits {
  move: Int32Array;
  part: Uint8Array;
  depth: Float64Array;
  at: Float64Array;
}

export interface SimUpdate {
  type: 'update';
  gen: number;
  /** 지금 계산한 자리 */
  at: SimPosition;
  target: SimPosition;
  reached: boolean;
  tiles: TileArrays[];
  walls?: PlainArrays;
  bottom?: PlainArrays;
  /** 지금 자리까지 급속이 소재를 깎은 이동(처음 2,000개 — 그 뒤는 moreEvents) */
  events: SimEvent[];
  /** 576차: 자루·홀더가 닿은 이동 전부(앞서 보낸 것과 같으면 없음) — at은 자리 xyz씩 */
  hits?: SimHits;
  /** 131차: 2,000개 뒤 사건(같은 차례의 이동 번호·깊이 — 넘을 때만, 옮겨 넘김). 깎기 탭 제목·「그 밖 N곳」이 모든 사건의 줄 수를 센다 */
  moreEvents?: { move: Int32Array; depth: Float64Array };
  /** 655차: 사건 가운데, 어림한 소재에서만 닿은 급속(engine.ts SimEngine.loose). 없으면 적지 않는다 */
  loose?: Int32Array;
  /** 605차: 프로그램을 처음 끝까지 깎았을 때 한 번 */
  load?: SimLoad;
  stats: SimStats;
}

/** 610차: 합치는 중(at = 0 … 1)이거나 다 됐다(result) */
export interface SimWholeUpdate {
  type: 'whole';
  gen: number;
  at: number;
  /** 셈한 시간(ms) */
  ms: number;
  result?: WholeResult;
}

/** 613차: 보는 중(at = 0 … 1)이거나 다 봤다(result) */
interface SimFixtureUpdate {
  type: 'fixture';
  gen: number;
  at: number;
  result?: FixtureResult;
}

/** 613차: 파일의 수 그대로인 삼각형(꼭짓점 아홉 수씩)과, 적힌 단위(없으면 null) · 빠진 것이 있나 */
interface SimSolidUpdate {
  type: 'solid';
  gen: number;
  mesh: Float64Array;
  unit: TargetUnit | null;
  short: boolean;
}

/** 614차: 끝까지 깎는 중(at = 0 … 1)이거나, 다 깎아 안 것(facts — 한 번), 목표 자리의 단면(loops) */
export interface SimTurnUpdate {
  type: 'turn';
  gen: number;
  at: number;
  /** 셈한 시간(ms) */
  ms: number;
  facts?: TurnFacts;
  loops?: TurnLoop[];
  pos?: SimPosition;
}

/** 632차: 재는 중(at = 0 … 1)이거나 다 쟀다(result) */
interface SimBiteUpdate {
  type: 'bite';
  gen: number;
  at: number;
  result?: Bites;
}

export type SimResponse = SimBiteUpdate | SimTurnUpdate | SimUpdate | SimWholeUpdate | SimFixtureUpdate | SimSolidUpdate | { type: 'error'; gen: number; message: string };
