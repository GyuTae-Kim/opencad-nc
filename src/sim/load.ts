/**
 * 605차: 공구가 한꺼번에 얼마나 깎는지 — 깎는 동안 낮아진 마디에서 이동마다 걷어 낸 부피를 재고, 공구마다 보통 값과 그보다 뚜렷이 큰 곳을 찾는다.
 *
 * 높이 지도의 셈에는 손대지 않는다(엔진이 켤 때만 grid.trace로 낮아진 마디를 듣는다). 프로그램을 처음 끝까지 깎을 때 한 번만 적는다: 되감아 다시 깎는 이동은 이미 적은 것이다.
 *
 * - 부피 = 낮아진 높이 × 마디의 몫(가장자리 마디는 반, 귀는 반의 반). 모두 더하면 소재에서 깎은 모양을 뺀 부피와 같다(급속이 걷어 낸 것까지).
 * - 부피율 = 부피 ÷ 시간(적힌 이송). Sandvik Coromant의 밀링 공식 쪽(읽음): 「1분에 걷어 낸 부피, Q = ap · ae · vf」, ap = 깎기 전 면과 깎은 면의 축 방향 차이, ae = 물린 폭.
 * - 이동이 아니라 **길**로 잰다. 급속 없이 이어 깎는 길을 토막(창의 1/4)으로 나누고, 토막 넷(창 = 공구 지름, 적어도 칸 여덟)만큼 나아가는 동안의 평균을 토막마다 낸다.
 *   짧은 이동으로 잘게 나눈 길도 길게 적은 길도 같은 토막에 담긴다. 칸 하나의 몫이 큰 짧은 이동에서 값이 튀지도 않는다. 창보다 짧은 길은 창만큼 나아간 것으로 나눈다.
 * - 긴 이동에서 마디가 어느 토막에서 깎였는지는 날이 그 마디에 처음 닿는 때로 정한다. 둥근 날과 내려가는 길은 닿은 때부터 다 깎을 때까지로 나눈다.
 * - 절입 = 그 자리에서 창 하나를 가는 동안 걷어 낸 살의 높이. 둥근 날과 기운 길은 한 마디를 여러 번에 나눠 낮추므로 마디마다 낮아지기 전 높이를 적어 두고 잰다.
 *   앞 이동이 남긴 실오라기(부피의 1할이 안 되는 마디들)와 폭이 칸 반 개가 안 되게 스친 것은 절입으로 세지 않는다.
 * - 곧장 내려가는 이동(드릴 · 플런지)은 옆으로 깎는 이동과 나눠 잰다. 온 바닥으로 깎아 본래 다르기 때문이다. 램프와 나선은 옆으로 깎는 길이다.
 * - 보통 값 = 그 공구가 살을 걷어 내는 시간의 가운뎃값(거의 깎지 않는 때는 뺀다). 큰 곳 = 칸 때문에 생기는 어림(폭으로 칸 하나)을 양쪽에서 모두 빼고도 보통 값의 SPOT배가 넘는 창들(이웃한 것은 한 곳).
 *   잰 값과 비만 말한다: 날 수 · 재질 · 기계의 힘은 파일에 없다.
 *
 * 612차: 여러 면에서 깎는 프로그램이면 그 이동의 앞까지 다른 면에서 비운 데를 빼고 잰다(flesh.ts). 높이 지도는 이 면이 깎은 것 그대로이고, 낮아진 마디에서 걷어 낸 높이만 남은 살의 길이로 바꾼다.
 * 면마다 잰 부피를 더하면 합친 모양에서 없어진 부피다. 합친 모양을 볼 때는 모든 면의 줄을 프로그램의 차례로 한 표(LoadBook)에 모은다.
 * - 다른 면의 벽은 그 면의 칸 반 개까지 어긋나 있어, 이미 끝낸 벽을 지나는 날이 그만큼 깎는 것으로 나올 수 있다. 부피에는 그대로 두고(모두의 합이 맞다), 절입에는 넣지 않고(flesh.ts sure),
 *   큰 곳을 찾을 때는 그 높이까지 칸의 어림으로 뺀다(rim). 그래서 다른 면이 깎은 벽을 칸 하나보다 얇게 다시 깎는 것의 절입은 말하지 않는다.
 *
 * 613차: 합친 모양의 한 표에서는 줄(가공)마다 어느 면에서 얼마나 깎았는지도 낸다(LoadStat의 faces). 보통 값과 큰 곳을 찾는 것은 그대로 그 공구의 모든 면으로 한다: 한 면에서만 유난히 많이 깎는 것이 찾는 것이다.
 *
 * 일의 양: 바뀐 덩어리(8×8 마디)마다 덧셈 64번과 고른 마디 여덟의 절입 셈(여러 토막에 걸친 긴 선분만 마디마다 토막 찾기) + 토막 수(깎는 길이 ÷ 토막)에 비례. 이동 수의 제곱으로 느는 고리는 없다.
 * 다른 면도 볼 때는 다른 면이 비운 데나 소재의 겉이 있는 덩어리에서만 낮아진 마디마다 다른 면의 수 × 낮아진 높이가 지나는 칸 수.
 */
import { BREAK_ROW, BREAK_WCS, FLAG_INVERSE_TIME, FLAG_MACHINE_EST, FLAG_PER_REV, MOVE_ARC, MOVE_RAPID, PLANE_AXES } from '../model';
import { AirBook, type SimAir } from './air';
import { MillAir } from './air-mill';
import { CondKeys, diaAt, gauge, surface, thinAt, type CutCond, type CutRow } from './cond';
import type { SimMoves } from './engine';
import { toFacePoint } from './face';
import { EMPTY, MIXED, WHOLE, type CutFlesh } from './flesh';
import { BLOCK, type HeightGrid, type NodeTrace } from './grid';
import { kindsOf, PARTS, Rows, SCRAP, SPOT, type Kind, type Row } from './kinds';
import { profileAt, type PreparedTool } from './tool';

export { SPOT } from './kinds';
/** 절입 높이의 갈래(반 옥타브마다 하나) */
const SLOTS = 32;
/** 길이 끊긴 자리의 토막 번호 틈(창이 이어지지 않게) */
const GAP = PARTS + 1;
/** 원호의 벽에 닿은 날 끝이 공구의 중심보다 이만큼 빠르면 적는다 */
const BRIM = 1.1;
/** 비슷한 크기(RANGE배 안)가 이 토막 수 안에서 이어 나오고 REPEAT번부터 되풀이되면 한 줄로 묶는다: 갈비를 지날 때마다, 트로코이드의 고리마다 */
const NEAR = 20 * PARTS;
const REPEAT = 4;
const RANGE = 1.25;

/** LoadInput.stages의 한 줄에 든 수 */
const STAGE = 3;
/** 이동 하나에 두는 토막 수의 한도. 이보다 많으면 직선은 소재에 닿는 데만, 그 밖(수십 m를 도는 나선 등)은 부피만 센다 */
const MANY = 16384;
const SOME = 256;

/** 화면이 워커에 주는 것 */
export interface LoadInput {
  /** 이동마다 이송 속도(길이 단위/분, 모르면 0 — 급속도 0) */
  speed: Float32Array;
  /** 그래프 칸의 경계(이동 + 비율, 칸 수 + 1개 — 재생 막대를 고르게 나눈 것) */
  marks: Float64Array;
  /** 606차: 회전수나 멈춤으로 가공이 바뀔 수 있는 자리(cutStages) */
  stages?: Int32Array;
  /** 617차: 문서 단위로 1 mm. 있으면 이송으로 허공을 지난 시간도 잰다 */
  mm?: number;
  /** 619차: 이동마다 회전수(부호는 도는 쪽, 모르면 0). mm과 함께 있으면 절삭 조건도 모은다(cond.ts) */
  spindle?: Float32Array;
}

/** 가장 큰 곳 하나 */
export interface LoadPeak {
  move: number;
  value: number;
}

interface LoadStat {
  volume: number;
  /** 보통 부피율(단위³/분). 이송을 모르면 null */
  usual: number | null;
  peak: LoadPeak | null;
  /** 가장 깊은 절입 */
  depth: LoadPeak | null;
  /** 619차: 절삭 조건(가공을 나눴으면 가공마다, 아니면 갈래마다) */
  cut?: CutRow;
}
/** 613차: 그 가운데 한 면에서 깎은 것. move = 그 면에서 살을 걷어 내기 시작한 이동(어느 면인지도 이것으로 안다) */
export type LoadFace = LoadStat & { move: number };
/** 606차: 공구 하나가 한 가공(황삭 · 다듬기 …). move = 살을 걷어 내기 시작한 이동 */
export type LoadKind = LoadStat & Kind & { move: number; faces?: LoadFace[] };
/** 공구 하나의 한 갈래(옆으로 깎기 · 곧장 내려가기) */
export interface LoadSide extends LoadStat {
  /** 모든 면을 한 표에 모았을 때, 깎기 시작한 차례로 */
  faces?: LoadFace[];
  /** 보통 값이 다른 가공이 둘 이상일 때만, 깎기 시작한 차례로 */
  kinds?: LoadKind[];
}

interface LoadTool {
  tool: number;
  side: LoadSide | null;
  down: LoadSide | null;
  /** 급속이 걷어 낸 부피 */
  rapid: number;
  /** 살을 걷어 냈지만 이송을 몰라 부피율을 셈하지 못한 부피 */
  blind: number;
}

/** 보통보다 뚜렷이 많이 깎는 곳 */
export interface LoadSpot {
  tool: number;
  /** 곧장 내려가는 이동 */
  down: boolean;
  move: number;
  /** 보통 값(가공이 여럿이면 그 가공의 것)의 몇 배 */
  times: number;
  /** 가공이 여럿이면 그 가공의 보통 값 */
  usual?: number;
  /** 이송이 그 가공의 보통 이송의 SPOT배가 넘고, 단면이 커진 몫보다 이송이 빠른 몫이 크면 [이 자리의 이송, 보통 이송] */
  feed?: [number, number];
  rate: number;
  depth: number;
  /** 물린 폭 = 단면 넓이 ÷ 절입(곧장 내려가면 0) */
  width: number;
  /** 공구 끝의 자리(프로그램의 화면 좌표) */
  at: [number, number, number];
}

export interface SimLoad {
  tools: LoadTool[];
  /** 큰 것부터. 되풀이되는 것은 한 묶음(그 안에서도 큰 것부터) */
  spots: LoadSpot[][];
  /** 재생 막대를 고르게 나눈 칸마다 가장 큰 부피율 */
  graph: Float32Array;
  /** 걷어 낸 부피의 합(급속까지) */
  volume: number;
  /** 부피율을 평균한 길이가 지름이 아니라 칸 여덟인 공구가 있음 */
  coarse: boolean;
  /** 606차: 보통보다 많이 깎지만 SPOT배가 넘는지는 칸이 커서 알 수 없어 spots에 넣지 않은 곳의 수 */
  unsure: number;
  /** 617차: 이송으로 허공을 지난 시간(air.ts) */
  air?: SimAir;
  /** 619차: 옆으로 물린 폭의 어림(칸)과, 닿아 지나지만 칸보다 얇아 걷어 낸 것이 보이지 않는 공구의 절삭 조건 */
  cell?: number;
  faint?: { tool: number; cut: CutRow }[];
}

interface Entry {
  tool: number;
  t: PreparedTool;
  /** 토막 길이 */
  part: number;
  rows: [Rows, Rows];
  rapid: number;
  blind: number;
}

/** 다 지나간 토막 */
interface Part {
  vol: number;
  /** 초 → 분(이송을 모르는 조각이 있으면 NaN) */
  min: number;
  len: number;
  /** 가장 큰 살의 높이(칸의 어림에 쓴다)와, 실오라기를 뺀 절입 */
  raw: number;
  depth: number;
  /** 619차: 공구 끝에서 살에 닿은 가장 높은 데까지 */
  rise: number;
  move: number;
  along: number;
  /** 토막이 끝난 자리의 이송 · 가공 번호 · 공구 끝 높이 */
  feed: number;
  stage: number;
  z: number;
}

/** 612차: 공구마다의 줄을 모으는 표. 면마다 따로 재는 CutLoad들이 하나를 나눠 쓴다. cell = 창의 길이를 정할 칸(면들의 가장 큰 칸) */
export class LoadBook {
  readonly entries = new Map<number, Entry>();
  /** 가공 번호마다의 회전수 */
  readonly spins: number[] = [0];
  /** 길의 첫 토막 번호, 급속이나 공구 교환마다 오르는 번호 */
  gid = 0;
  run = 0;
  readonly air = new AirBook();
  /** 619차: 이동마다 살을 걷어 낸 부피, 그러면서 간 거리, 갈래(1 옆으로, 2 곧장 내려가기) */
  readonly took: { vol: Float32Array; len: Float32Array; how: Uint8Array } | null;
  /** 620차: 원호 이동마다, 바깥쪽 살을 깎는 날 끝이 공구의 중심보다 몇 배 빠른가(1.1배가 안 되면 없음) */
  readonly brims = new Map<number, number>();
  constructor(
    readonly cell: number,
    moves = 0,
  ) {
    this.took = moves ? { vol: new Float32Array(moves), len: new Float32Array(moves), how: new Uint8Array(moves) } : null;
    if (moves) this.air.rubs = new Float32Array(moves);
  }
}

/** 토막마다 높이의 갈래(반 옥타브마다)에 모은 부피. 부피의 1할이 넘는 마디들이 닿은 높이를 묻는다 */
class Heights {
  bit = new Int32Array(16);
  private v = new Float64Array(16 * SLOTS);
  private m = new Float64Array(16 * SLOTS);
  /** 열린 토막(곧장 내려가면 길 전체) */
  private readonly sum = new Float64Array(SLOTS);
  private readonly top = new Float64Array(SLOTS);
  bits = 0;
  constructor(private readonly scale: number) {}
  size(n: number): void {
    this.bit = new Int32Array(n);
    this.v = new Float64Array(n * SLOTS);
    this.m = new Float64Array(n * SLOTS);
  }
  /** 높이 high를 부피 v만큼 토막 b에. v가 음수면 앞서 넣은 것을 뺀다(같은 마디가 더 낮아졌을 때) */
  put(b: number, v: number, high: number): void {
    const q = (high * this.scale) | 0;
    const s = q > 0 ? 31 - Math.clz32(q * q) : 0;
    this.bit[b]! |= 1 << s;
    const e = b * SLOTS + s;
    this.v[e]! += v;
    if (v > 0 && high > this.m[e]!) this.m[e] = high;
  }
  /** 토막 t의 것을 a에 f만큼, b에 나머지를 */
  halve(t: number, a: number, b: number, f: number): void {
    const bit = this.bit[t]!;
    this.bit[a]! |= bit;
    this.bit[b]! |= bit;
    const { v, m } = this;
    for (let bits = bit; bits; bits &= bits - 1) {
      const o = 31 - Math.clz32(bits & -bits);
      const e = t * SLOTS + o;
      const [ea, eb] = [a * SLOTS + o, b * SLOTS + o];
      const top = m[e]!;
      v[ea]! += v[e]! * f;
      v[eb]! += v[e]! * (1 - f);
      if (top > m[ea]!) m[ea] = top;
      if (top > m[eb]!) m[eb] = top;
      v[e] = m[e] = 0;
    }
    this.bit[t] = 0;
  }
  /** 토막 b의 것을 열린 토막에 더하고 비운다 */
  pour(b: number): void {
    for (let bits = this.bit[b]!; bits; bits &= bits - 1) {
      const s = 31 - Math.clz32(bits & -bits);
      const k = b * SLOTS + s;
      this.sum[s]! += this.v[k]!;
      if (this.m[k]! > this.top[s]!) this.top[s] = this.m[k]!;
      this.v[k] = this.m[k] = 0;
    }
    this.bits |= this.bit[b]!;
    this.bit[b] = 0;
  }
  /** 모인 갈래에서 가장 큰 높이와, 부피의 1할이 넘는 마디들이 닿은 높이 */
  read(): [raw: number, depth: number] {
    const vol = this.sum.reduce((a, b) => a + b, 0);
    let raw = 0;
    let depth = 0;
    let got = 0;
    for (let s = SLOTS - 1; s >= 0 && !depth; s--) {
      if (!(this.bits & (1 << s))) continue;
      raw ||= this.top[s]!;
      got += this.sum[s]!;
      if (got >= 0.1 * vol) depth = this.top[s]!;
    }
    return [raw, depth];
  }
  forget(): void {
    this.sum.fill(0);
    this.top.fill(0);
    this.bits = 0;
  }
  clear(): void {
    this.bit.fill(0);
    this.v.fill(0);
    this.m.fill(0);
  }
}

export class CutLoad implements NodeTrace {
  every = false;
  mixed = false;
  readonly asks: boolean;
  readonly late: Uint8Array;
  /** 이동 [0, known)을 다 적었다 */
  known = 0;
  /** 길이 끊긴 채 건너뛴 이동의 수 */
  private idle = 0;
  private readonly cell: number;
  private readonly unit: number;
  private readonly nx: number;
  private readonly ny: number;
  /** 덩어리 수(가로)와, 덩어리마다 지금 높이의 합(가장자리 마디는 반) */
  private readonly wide: number;
  private readonly heap: Float64Array;
  /** 덩어리 하나를 보기 전의 높이 */
  private readonly old = new Float32Array(BLOCK * BLOCK);
  /** 되감아서 앞의 두 표를 다시 재야 함 */
  private stale = true;
  /** 고른 마디(가로세로 어느 줄에서도 여덟에 하나)마다: 지금 높이, 지금 낮추는 창이 시작한 토막 번호와 그때 높이 */
  private readonly seen: Float32Array;
  private readonly passAt: Int32Array;
  /** 619차: 마지막으로 낮춘 토막 번호 */
  private readonly lastAt: Int32Array;
  private readonly passTop: Float32Array;

  // ── 이어 깎는 길 ──
  private entry: Entry | null = null;
  /** 0 옆으로, 1 곧장 내려가기, 2 급속, 3 토막으로 나눌 수 없이 긴 이동(부피만) */
  private how = 2;
  /** 길에서 온 거리 */
  private s = 0;
  private open: Part = this.blank();
  /** 열린 토막의 번호(길 안에서) */
  private part = 0;
  private last: Part[] = [];
  /** 공구마다, 갈래마다 줄이 든 가공의 번호(나누지 않았으면 null) */
  private readonly splits = new Map<number, [Int32Array | null, Int32Array | null]>();
  /** 칸이 커서 말하지 않은 곳(result) */
  private unsure = 0;
  /** 가장 큰 몫을 준 이동의 부피 */
  private best = 0;
  /** 걷어 낸 살의 높이와, 619차: 둥근 날과 원뿔이 살에 닿은 높이(공구 끝에서) */
  private readonly dep: Heights;
  private readonly lift: Heights;
  /** 곧장 내려가는 길의 첫 줄, 공구 축에 가장 가까운 마디(-1 = 아직)와 그 처음 높이 · 축에서의 거리 */
  private rowFrom = 0;
  private axis = -1;
  private axisTop = 0;
  private axisOff = 0;
  /** 지금 가공 번호와 다음에 볼 자리(stages), 아직 줄에 적지 않은 부피 */
  private stage = 0;
  private stageAt = 0;
  private due = 0;
  /** 하고 있는 이동의 처음과 끝에서 공구 끝의 높이(공구 축으로) */
  private z0 = 0;
  private z1 = 0;

  // ── 하고 있는 이동(다 하기 전에 되감으면 버린다) ──
  private going = -1;
  private vol = new Float64Array(16);
  /** 토막마다 다른 면의 벽 곁까지 센 살의 높이(칸의 어림에만 쓴다) */
  private rim = new Float64Array(16);
  /** 부피를 적는 첫 토막과 그 수, 이동이 끝나는 토막 */
  private first = 0;
  private count = 0;
  private tail = 0;
  private length = 0;

  // ── 하고 있는 선분 ──
  private off = 0;
  private slot = 0;
  private segLen = 0;
  private ax = 0;
  private ay = 0;
  private az = 0;
  private dx = 0;
  private dy = 0;
  private dz = 0;
  private l2 = 0;
  /** 보고 있는 덩어리에 남은 살(flesh.ts survey) */
  private state = WHOLE;
  /** 선분의 가장 낮은 끝 */
  private deep = 0;

  // ── 다른 면이 비운 데를 뺀 것(612차) ──
  /** 덩어리의 마디마다 걷어 낸 살의 길이와 그 위 · 아래 끝 */
  private readonly cuts = new Float64Array(BLOCK * BLOCK);
  private readonly roof = new Float64Array(BLOCK * BLOCK);
  private readonly bed = new Float64Array(BLOCK * BLOCK);
  /** 고른 마디마다 지금 창에서 지나온 빈 데: 벽 곁의 칸까지 빈 것으로 본 것과 아닌 것 */
  private readonly gone: Float32Array | null;
  /** 617차: 허공의 길. 이동마다 깎기 바로 앞에 같은 높이 지도를 본다 */
  private readonly air: MillAir | null;
  private readonly lost: Float32Array | null;

  /** flesh = 다른 면에서도 깎인 소재, book = 여러 면을 한 표에 모을 때, zero = 공구 끝 높이를 잴 데(면이 다르면 저마다의 소재 윗면), face = 모든 면을 한 표에 모을 때 이 면의 번호 */
  constructor(
    private readonly moves: SimMoves,
    private readonly grid: HeightGrid,
    private readonly toolFor: (tool: number) => PreparedTool,
    private readonly input: LoadInput,
    private readonly flesh: CutFlesh | null = null,
    private readonly book = new LoadBook(Math.max(grid.spec.dx, grid.spec.dy), input.spindle && moves.count),
    private readonly zero = 0,
    private readonly face = -1,
  ) {
    const { spec } = grid;
    this.asks = !!flesh;
    this.cell = Math.max(spec.dx, spec.dy);
    this.unit = spec.dx * spec.dy;
    this.nx = spec.nx - 1;
    this.ny = spec.ny - 1;
    this.wide = Math.ceil(spec.nx / BLOCK);
    this.heap = new Float64Array(this.wide * Math.ceil(spec.ny / BLOCK));
    this.late = new Uint8Array(this.heap.length);
    this.seen = new Float32Array(this.wide * spec.ny);
    /** 살의 높이 → 갈래 셈의 배율 */
    const scale = 32767 / Math.max(1e-9, spec.top - spec.bottom);
    this.dep = new Heights(scale);
    this.lift = new Heights(scale);
    this.passAt = new Int32Array(this.wide * spec.ny).fill(-GAP);
    this.lastAt = new Int32Array(this.wide * spec.ny).fill(-GAP);
    this.passTop = new Float32Array(this.wide * spec.ny);
    this.gone = flesh && new Float32Array(this.wide * spec.ny);
    this.lost = flesh && new Float32Array(this.wide * spec.ny);
    this.air = input.mm ? new MillAir(moves, grid, toolFor, input.speed, input.mm, flesh, book.air, (i, along) => pointOf(moves, i, along)) : null;
  }

  private blank(): Part {
    return { vol: 0, min: 0, len: 0, raw: 0, depth: 0, rise: 0, move: -1, along: 0, feed: 0, stage: 0, z: 0 };
  }

  /** 이동 i(= known)를 깎기 바로 앞에. 나눠 깎던 이동이면 앞서 적은 것에 이어 적는다 */
  begin(i: number): void {
    this.off = 0;
    this.air?.begin(i);
    if (this.stale) this.look();
    if (this.going === i) return;
    this.going = i;
    const m = this.moves;
    const p = m.points;
    const arc = arcOf(m, i) >= 0;
    let how = 2;
    if (m.kind[i] !== MOVE_RAPID) {
      const dx = p[i * 3 + 3]! - p[i * 3]!;
      const dy = p[i * 3 + 4]! - p[i * 3 + 1]!;
      const dz = p[i * 3 + 5]! - p[i * 3 + 2]!;
      // 면을 골라 깎으면(back) 공구 축은 그 면의 Z다
      const b = m.back;
      const up = b ? b[6]! * dx + b[7]! * dy + b[8]! * dz : dz;
      const all = dx * dx + dy * dy + dz * dz;
      how = !arc && all - up * up < 4e-4 * all ? 1 : 0;
    }
    this.length = lengthOf(m, i);
    const tool = m.tool[i]!;
    const { stages } = this.input;
    for (; stages && this.stageAt < stages.length && stages[this.stageAt]! <= i; this.stageAt += STAGE) this.book.spins[(this.stage = stages[this.stageAt + 1]!)] = stages[this.stageAt + 2]!;
    if (how === 2 || tool !== this.entry?.tool) this.book.run++;
    const at = how === this.how && tool === this.entry?.tool ? this.s : 0;
    const wide = (at + this.length) / this.entryOf(tool).part - Math.floor(at / this.entryOf(tool).part);
    if (how < 2 && !(wide < (arc ? MANY : 1e9))) how = 3;
    if (how !== this.how || tool !== this.entry?.tool) {
      this.cut();
      this.how = how;
      this.entry = this.entryOf(tool);
      this.rowFrom = this.entry.rows[how & 1]!.n;
    }
    if (arc && this.book.took && how !== 2) this.brim(i, this.entryOf(tool).t);
    this.first = this.part;
    this.count = 1;
    if (how < 2) {
      const { part } = this.entry!;
      this.tail = Math.max(this.part, Math.floor((this.s + this.length) / part));
      this.count = this.tail - this.part + 1;
      if (this.count > SOME && !arc) this.clip(i);
    }
    // 마지막 한 칸은 두 토막에 걸친 짧은 선분이 잠깐 쓴다
    const n = this.count + 2;
    if (n > this.vol.length) {
      this.vol = new Float64Array(n * 2);
      this.dep.size(n * 2);
      this.lift.size(n * 2);
      this.rim = new Float64Array(n * 2);
    }
  }

  /**
   * 620차: 원호의 바깥쪽에 살이 있으면 거기에 닿은 날 끝은 공구의 중심보다 (중심의 반지름 + 날의 반지름) ÷ 중심의 반지름 배 빠르게 간다(원호의 중심 둘레로 함께 돌므로).
   * 깎기 바로 앞의 높이 지도에서, 길을 따라 고른 자리의 반 넘게 살이 있는 가장 먼 데를 날의 반지름을 넷으로 나눠 찾는다. 벽으로 다가가는 원호는 끝에서만 닿으므로 세지 않는다.
   * 일의 양: 원호마다 읽는 마디 64개까지
   */
  private brim(i: number, t: PreparedTool): void {
    const { moves: m, cell, length } = this;
    const { spec, h } = this.grid;
    const a = arcOf(m, i) * 3;
    const n = Math.max(2, Math.min(16, Math.ceil(length / (2 * cell))));
    const at = Array.from({ length: n }, (_, k) => pointOf(m, i, ((k + 0.5) / n) * length));
    const [u, v] = PLANE_AXES[m.arcPlane[a / 3]!] ?? PLANE_AXES[0]!;
    const turn = Math.hypot(at[0]![u]! - m.arcCenter[a + u]!, at[0]![v]! - m.arcCenter[a + v]!);
    if (!(turn > 0) || t.r < 0.1 * turn) return;
    const p = [0, 0, 0, 0, 0, 0];
    const put = (w: readonly number[], k: number): void => {
      if (m.back) toFacePoint(m.back, w[0]!, w[1]!, w[2]!, p, k);
      else for (const v of [0, 1, 2]) p[k + v] = w[v]!;
    };
    for (let q = 4; q; q--) {
      const out = Math.min(t.r - 0.75 * cell, (t.r * q) / 4);
      if (!(out > 0)) return;
      let hits = 0;
      for (const c of at) {
        const e = [...c];
        for (const k of [u, v]) e[k] = c[k]! + ((c[k]! - m.arcCenter[a + k]!) / turn) * out;
        put(c, 0);
        put(e, 3);
        // 누운 원호(공구 축을 지나는 평면의 것)는 옆으로 도는 것이 아니다
        if (Math.abs(p[5]! - p[2]!) > 1e-6 * out) return;
        const [x, y] = [Math.round((p[3]! - spec.x0) / spec.dx), Math.round((p[4]! - spec.y0) / spec.dy)];
        if (x >= 0 && y >= 0 && x <= this.nx && y <= this.ny && h[y * spec.nx + x]! > p[2]! + profileAt(t, out) + 1e-4 * t.r) hits++;
      }
      if (hits * 2 < n) continue;
      const times = 1 + (q === 4 ? t.r : out) / turn;
      if (times >= BRIM) this.book.brims.set(i, times);
      return;
    }
  }

  /** 아주 긴 직선(소수점을 빠뜨린 좌표 등)은 날이 소재에 닿을 수 있는 데의 토막만 적는다 */
  private clip(i: number): void {
    const { spec } = this.grid;
    const { part, t } = this.entry!;
    const p = this.moves.points;
    const { back } = this.moves;
    const ends = [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!, p[i * 3 + 3]!, p[i * 3 + 4]!, p[i * 3 + 5]!];
    if (back) for (const k of [0, 3]) toFacePoint(back, ends[k]!, ends[k + 1]!, ends[k + 2]!, ends, k);
    let f = 0;
    let g = 1;
    const far = [spec.x0 + this.nx * spec.dx + t.r, spec.y0 + this.ny * spec.dy + t.r];
    for (const k of [0, 1]) {
      const d = ends[k + 3]! - ends[k]!;
      const [lo, hi] = [(k ? spec.y0 : spec.x0) - t.r - ends[k]!, far[k]! - ends[k]!];
      if (Math.abs(d) < 1e-12) continue;
      f = Math.max(f, Math.min(lo / d, hi / d));
      g = Math.min(g, Math.max(lo / d, hi / d));
    }
    const at = (q: number): number => Math.max(this.part, Math.min(this.tail, Math.floor((this.s + q * this.length) / part)));
    this.first = at(Math.min(f, g));
    this.count = Math.min(at(Math.max(f, g)) - this.first + 1, MANY);
  }

  private entryOf(tool: number): Entry {
    const { entries, cell } = this.book;
    let e = entries.get(tool);
    if (!e) {
      const t = this.toolFor(tool);
      entries.set(tool, (e = { tool, t, part: Math.max(2 * t.r, 2 * PARTS * cell) / PARTS, rows: [new Rows(), new Rows()], rapid: 0, blind: 0 }));
    }
    return e;
  }

  /** 선분 하나를 내리기 바로 앞에(격자의 좌표) */
  segment(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    this.air?.segment(ax, ay, az, bx, by, bz);
    this.every = this.mixed = false;
    this.slot = 0;
    this.deep = Math.min(az, bz);
    if (this.how > 1) return;
    if (!this.off) this.z0 = az - this.zero;
    this.z1 = bz - this.zero;
    this.ax = ax;
    this.ay = ay;
    this.az = az;
    this.dx = bx - ax;
    this.dy = by - ay;
    this.dz = bz - az;
    if (this.how === 1 && this.axis < 0) this.center(ax, ay);
    this.l2 = this.dx * this.dx + this.dy * this.dy;
    const len = (this.segLen = Math.sqrt(this.l2 + this.dz * this.dz));
    const a = this.slotOf(this.s + this.off);
    const b = this.slotOf(this.s + this.off + len);
    this.every = a !== b && len > this.entry!.part;
    // 두 토막에 걸친 짧은 선분은 마지막 칸에 모았다가 길이의 몫으로 나눈다
    this.slot = a === b ? a : this.count;
  }

  private center(x: number, y: number): void {
    const { spec, h } = this.grid;
    const i = Math.max(0, Math.min(this.nx, Math.round((x - spec.x0) / spec.dx)));
    const j = Math.max(0, Math.min(this.ny, Math.round((y - spec.y0) / spec.dy)));
    this.axis = j * spec.nx + i;
    this.axisTop = h[this.axis]!;
    this.axisOff = Math.hypot(spec.x0 + i * spec.dx - x, spec.y0 + j * spec.dy - y);
  }

  /** 곧장 내려간 길의 깊이: 고른 마디 가운데 가장 큰 것과, 공구 끝이 지나간 축의 깊이(원뿔 끝은 고른 마디 사이에 든다) */
  private sunk(): number {
    const { h, spec } = this.grid;
    const now = this.axis < 0 ? 0 : h[this.axis]!;
    const { t } = this.entry!;
    let tip = 0;
    if (this.axis >= 0 && now < this.axisTop && this.axisOff <= t.r) {
      const low = Math.max(this.grid.floors?.[this.axis] ?? spec.bottom, now - profileAt(t, this.axisOff));
      tip = this.axisTop - low;
      if (this.flesh) {
        const [x, y] = [this.xOf(this.axis % spec.nx), this.yOf(Math.floor(this.axis / spec.nx))];
        this.flesh.survey(x, x, y, y, low, this.axisTop);
        tip = this.flesh.sure(x, y, low, this.axisTop);
      }
    }
    this.axis = -1;
    return Math.max(tip, this.dep.read()[0]);
  }

  private slotOf(s: number): number {
    return Math.max(0, Math.min(this.count - 1, Math.floor(s / this.entry!.part) - this.first));
  }

  /** 선분 하나를 내린 바로 뒤에 */
  done(): void {
    if (this.how > 1) return;
    if (this.slot === this.count && this.vol[this.slot]) this.halve();
    this.off += this.segLen;
  }

  private xOf(i: number): number {
    return this.grid.spec.x0 + i * this.grid.spec.dx;
  }
  private yOf(j: number): number {
    return this.grid.spec.y0 + j * this.grid.spec.dy;
  }

  before(bx: number, by: number, high: number): void {
    const { h } = this.grid;
    const w = this.nx + 1;
    if (this.late[by * this.wide + bx]) {
      this.late[by * this.wide + bx] = 0;
      for (let j = by * BLOCK; j < by * BLOCK + BLOCK && j <= this.ny; j++) this.seen[j * this.wide + bx] = h[j * w + bx * BLOCK + ((3 * j) & 7)]!;
    }
    if (this.flesh) {
      this.state = this.flesh.survey(this.xOf(bx * BLOCK), this.xOf(Math.min(this.nx, bx * BLOCK + BLOCK - 1)), this.yOf(by * BLOCK), this.yOf(Math.min(this.ny, by * BLOCK + BLOCK - 1)), Math.max(this.grid.spec.bottom, this.deep), high);
      this.mixed = this.state !== WHOLE;
    }
    if (!this.every && !this.mixed) return;
    for (let j = 0; j < BLOCK; j++) {
      const at = (by * BLOCK + j) * w + bx * BLOCK;
      for (let i = 0; i < BLOCK; i++) this.old[j * BLOCK + i] = h[at + i]!;
    }
  }

  /** 걷어 낸 부피(덩어리의 높이를 다시 더해)와 고른 마디의 절입 */
  after(bx: number, by: number): number {
    this.air?.lowered(bx, by);
    const { h } = this.grid;
    const w = this.nx + 1;
    const i0 = bx * BLOCK;
    const j0 = by * BLOCK;
    const i1 = Math.min(this.nx, i0 + BLOCK - 1);
    const j1 = Math.min(this.ny, j0 + BLOCK - 1);
    const b = by * this.wide + bx;
    let max = -Infinity;
    let sum = 0;
    for (let j = j0; j <= j1; j++) {
      const base = j * w;
      for (let i = i0; i <= i1; i++) {
        const v = h[base + i]!;
        if (v > max) max = v;
        sum += v;
      }
    }
    if (i0 === 0 || j0 === 0 || i1 === this.nx || j1 === this.ny) sum = this.level(i0, i1, j0, j1);
    const got = this.mixed ? this.flay(i0, i1, j0, j1) : (this.heap[b]! - sum) * this.unit;
    if (this.every) this.along(i0, i1, j0, j1, got);
    else this.vol[this.slot]! += got;
    this.heap[b] = sum;
    for (let j = j0; j <= j1; j++) {
      const i = i0 + ((3 * j) & 7);
      if (i > i1) continue;
      const o = j * this.wide + bx;
      const now = h[j * w + i]!;
      const cur = this.seen[o]!;
      if (now === cur) continue;
      this.seen[o] = now;
      if (!this.every && this.how < 2) this.high(this.slot, o, cur, now, i, j);
    }
    return max;
  }

  /** 612차: 낮아진 마디마다 걷어 낸 살의 길이를 cuts에(위 · 아래 끝은 roof · bed). 모두의 부피를 돌려준다 */
  private flay(i0: number, i1: number, j0: number, j1: number): number {
    const { h } = this.grid;
    const flesh = this.flesh!;
    if (this.state === EMPTY) {
      this.cuts.fill(0);
      return 0;
    }
    let all = 0;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const n = (j - j0) * BLOCK + i - i0;
        const now = h[j * (this.nx + 1) + i]!;
        const got = now === this.old[n]! ? 0 : flesh.left(this.xOf(i), this.yOf(j), now, this.old[n]!);
        this.cuts[n] = got;
        if (!(got > 0)) continue;
        this.roof[n] = flesh.upper[0]!;
        this.bed[n] = flesh.lower[flesh.count - 1]!;
        all += got * this.share(i, j);
      }
    return all * this.unit;
  }

  /** 평 끝의 수평 이동: 마디가 한 번에 내려가므로 덩어리마다 그 평균이 절입이다 */
  flat(bx: number, by: number, low: number, nodes: number): void {
    this.air?.lowered(bx, by);
    const b = by * this.wide + bx;
    this.heap[b]! -= low;
    this.late[b] = 1;
    if (this.every) {
      if (nodes < BLOCK * BLOCK) this.along(bx * BLOCK, bx * BLOCK + BLOCK - 1, by * BLOCK, by * BLOCK + BLOCK - 1, low * this.unit);
      else this.whole(bx * BLOCK, by * BLOCK, low);
    } else {
      this.vol[this.slot]! += low * this.unit;
      if (this.how < 2) this.dep.put(this.slot, low, low / nodes);
    }
  }

  /** 긴 선분이 통째로 내린 덩어리: 줄마다 두 끝에 날이 닿은 때 사이에 고르게 편다(마디마다 찾는 것보다 빠르고 칸의 몫이 뭉치지 않는다) */
  private whole(i0: number, j0: number, low: number): void {
    const { x0, y0, dx: gx, dy: gy } = this.grid.spec;
    const { dx, dy, l2, vol } = this;
    const { t, part } = this.entry!;
    const end = this.count - 1;
    const from = (this.s + this.off) / part - this.first;
    const len = this.segLen / part;
    const v = (low / BLOCK) * this.unit;
    const ax = x0 + i0 * gx - this.ax;
    const bx = ax + (BLOCK - 1) * gx;
    let lo = end;
    let hi = 0;
    for (let j = 0; j < BLOCK; j++) {
      const wy = y0 + (j0 + j) * gy - this.ay;
      // 날의 가장자리가 닿는 때: 선분까지의 거리(cross)만큼 뒤로 물러난다
      const ca = ax * dy - wy * dx;
      const cb = bx * dy - wy * dx;
      const f = (ax * dx + wy * dy - Math.sqrt(Math.max(0, l2 * t.r * t.r - ca * ca))) / l2;
      const g = (bx * dx + wy * dy - Math.sqrt(Math.max(0, l2 * t.r * t.r - cb * cb))) / l2;
      const half = Math.abs(g - f) / (2 * BLOCK - 2);
      const p = from + Math.max(0, Math.min(1, Math.min(f, g) - half)) * len;
      const q = Math.max(p + 1e-12, from + Math.max(0, Math.min(1, Math.max(f, g) + half)) * len);
      const a = Math.max(0, Math.min(end, Math.floor(p)));
      const b = Math.max(0, Math.min(end, Math.floor(q)));
      if (a === b) vol[a]! += v;
      else for (let k = a; k <= b; k++) vol[k]! += (v * ((k === b ? q : k + 1) - (k === a ? p : k))) / (q - p);
      if (a < lo) lo = a;
      if (b > hi) hi = b;
    }
    for (let k = lo; k <= hi; k++) this.dep.put(k, low / (hi - lo + 1), low / (BLOCK * BLOCK));
  }

  /** 가장자리에 닿은 덩어리의 높이 합 */
  private level(i0: number, i1: number, j0: number, j1: number): number {
    const { h } = this.grid;
    let sum = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) sum += h[j * (this.nx + 1) + i]! * this.share(i, j);
    return sum;
  }

  /** 마디의 몫 */
  private share(i: number, j: number): number {
    return (i === 0 || i === this.nx ? 0.5 : 1) * (j === 0 || j === this.ny ? 0.5 : 1);
  }

  /** 지금 높이에서 다시 시작한다(처음과, 되감은 뒤) */
  private look(): void {
    this.stale = false;
    this.late.fill(0);
    const { h } = this.grid;
    for (let j0 = 0, b = 0; j0 <= this.ny; j0 += BLOCK) for (let i0 = 0; i0 <= this.nx; i0 += BLOCK) this.heap[b++] = this.level(i0, Math.min(this.nx, i0 + BLOCK - 1), j0, Math.min(this.ny, j0 + BLOCK - 1));
    for (let j = 0; j <= this.ny; j++) for (let i = (3 * j) & 7; i <= this.nx; i += BLOCK) this.seen[j * this.wide + (i >> 3)] = h[j * (this.nx + 1) + i]!;
  }

  /**
   * 여러 토막에 걸친 긴 선분: 낮아진 마디가 깎인 때를 찾아 덩어리가 걷어 낸 부피 v를 지나간 토막들에 나눈다.
   * 반 넘게 낮아진 덩어리는 고른 마디(가로세로 어느 줄에서도 하나씩인 여덟)가 이웃을 대신하고, 가장자리처럼 조금만 낮아진 덩어리는 마디마다 본다
   */
  private along(i0: number, i1: number, j0: number, j1: number, v: number): void {
    const { h, spec } = this.grid;
    const { mixed, cuts } = this;
    const w = this.nx + 1;
    const edge = i0 === 0 || j0 === 0 || i1 === this.nx || j1 === this.ny;
    let nodes = 0;
    let all = 0;
    let some = 0;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const low = mixed ? cuts[(j - j0) * BLOCK + i - i0]! : this.old[(j - j0) * BLOCK + i - i0]! - h[j * w + i]!;
        if (low === 0) continue;
        nodes++;
        const x = edge ? low * this.share(i, j) : low;
        all += x;
        if (((i - 3 * j) & 7) === 0) some += x;
      }
    if (!nodes) return;
    const few = mixed || nodes < (BLOCK * BLOCK) / 2 || !(some > 0);
    const scale = v / (few ? all : some);
    for (let j = j0; j <= j1; j++) {
      const wy = spec.y0 + j * spec.dy - this.ay;
      for (let i = few ? i0 : i0 + ((3 * j) & 7); i <= i1; i += few ? 1 : BLOCK) {
        const n = (j - j0) * BLOCK + i - i0;
        const cur = this.old[n]!;
        const now = h[j * w + i]!;
        if (now === cur || (mixed && !cuts[n])) continue;
        const got = (mixed ? cuts[n]! : cur - now) * (edge ? this.share(i, j) : 1) * scale;
        const o = ((i - 3 * j) & 7) === 0 ? j * this.wide + (i >> 3) : -1;
        const wx = spec.x0 + i * spec.dx - this.ax;
        if (this.how === 1) this.sink(o, cur, now, wx, wy, got, i, j);
        else {
          // 빈 데를 사이에 둔 살은 위 끝에서 아래 끝까지 이어진 것으로 보고 깎인 때를 찾는다
          const [a, z] = mixed ? [this.roof[n]!, this.bed[n]!] : [cur, now];
          const b = this.entry!.t.code === 0 ? this.edge(a, z, wx, wy, got) : this.round(a, z, wx, wy, got);
          if (o >= 0) this.high(b, o, cur, now, i, j);
        }
      }
    }
  }

  /** 긴 선분에서 평 끝이 깎은 마디: 가장자리가 닿을 때 한꺼번에, 내려가는 길이면 그 뒤 날 밑에 든 채 떠날 때까지 고르게 */
  private edge(cur: number, now: number, wx: number, wy: number, v: number): number {
    const { l2 } = this;
    const { r } = this.entry!.t;
    const kk = wx * this.dx + wy * this.dy;
    const e = Math.sqrt(Math.max(0, kk * kk - l2 * (wx * wx + wy * wy - r * r)));
    const drop = -this.dz;
    // 위에서 비스듬히 내려오면 날이 살의 윗면까지 내려온 뒤에 닿는다
    const f = Math.min(1, Math.max(0, (kk - e) / l2, drop > 0 ? (this.az - cur) / drop : 0));
    const got = drop > 0 ? (v * Math.max(0, cur - Math.max(now, this.az - drop * f))) / (cur - now) : v;
    const b = this.slotOf(this.s + this.off + f * this.segLen);
    this.vol[b]! += got;
    return v > got ? this.over(f, Math.max(f, Math.min(1, (kk + e) / l2)), v - got) : b;
  }

  /** 긴 선분에서 둥근 날 · 원뿔이 깎은 마디: 닿을 때 이미 깎인 몫, 그 뒤 가운데까지와 끝까지의 몫을 저마다 고르게 */
  private round(cur: number, now: number, wx: number, wy: number, v: number): number {
    const { l2, az, dz } = this;
    const { t } = this.entry!;
    const kk = wx * this.dx + wy * this.dy;
    const ww = wx * wx + wy * wy;
    const all = cur - now;
    /** 선분의 비율 q에서 깎인 높이 */
    const gone = (q: number): number => {
      const d = Math.sqrt(Math.max(0, l2 * q * q - 2 * kk * q + ww));
      return d > t.r * (1 + 1e-9) ? 0 : Math.max(0, Math.min(all, cur - az - dz * q - profileAt(t, d)));
    };
    // 가장 낮게 깎는 때: 가장 가까울 때이거나, 가파르게 내려가면 끝
    let g = Math.max(0, Math.min(1, kk / l2));
    if (dz < 0 && gone(1) > gone(g)) g = 1;
    const e = kk * kk - l2 * (ww - t.r * t.r);
    let f = Math.min(g, e > 0 ? Math.max(0, (kk - Math.sqrt(e)) / l2) : g);
    if (dz < 0) f = Math.max(f, g + all / dz);
    // 날의 비탈이 살에 닿기 전은 뺀다
    for (let k = 0; k < 4 && gone((f + g) / 2) <= 0; k++) f = (f + g) / 2;
    const m = (f + g) / 2;
    const [a, b] = [gone(f) / all, gone(m) / all];
    this.vol[this.slotOf(this.s + this.off + f * this.segLen)]! += v * a;
    this.over(f, m, v * Math.max(0, b - a));
    return this.over(m, g, v * (1 - Math.max(a, b)));
  }

  /** 고른 마디 o(가로 i, 세로 j)의 절입을 토막 b의 갈래에: 이 창이 낮추기 전 높이에서 지금까지 */
  private high(b: number, o: number, cur: number, now: number, i: number, j: number): void {
    const { gid } = this.book;
    const { gone, lost } = this;
    const at = this.how === 1 ? gid : gid + this.first + (b < this.count ? b : 0);
    if (at - this.passAt[o]! > (this.how === 1 ? 0 : PARTS)) {
      this.passAt[o] = at;
      this.passTop[o] = cur;
      if (gone) gone[o] = lost![o] = 0;
    }
    const all = this.passTop[o]! - now;
    /** 이 토막에서 앞서 낮춘 만큼. 짧은 이동이 한 마디를 여러 번에 낮추면 낮춘 만큼씩 나눠 적히므로, 앞의 것을 빼고 모두 더한 높이로 다시 적는다(안 그러면 둥근 날의 절입이 얕게 나왔다) */
    const was = this.lastAt[o] === at ? this.passTop[o]! - cur - (gone ? gone[o]! : 0) : 0;
    let got = cur - now;
    if (this.mixed) {
      const cut = this.cuts[(j & 7) * BLOCK + (i & 7)]!;
      got = cut > 0 && this.state === MIXED ? this.flesh!.sure(this.xOf(i), this.yOf(j), now, cur) : cut;
      gone![o] = gone![o]! + cur - now - got;
      lost![o] = lost![o]! + cur - now - cut;
      if (cut > 0 && this.state === MIXED) this.rim[b] = Math.max(this.rim[b]!, (all - lost![o]!) * Math.max(1, this.flesh!.grain() / this.cell));
    }
    // 하나가 이웃 여덟을 대신한다
    if (!(got > 0)) return;
    const deep = gone ? all - gone[o]! : all;
    if (was > 0) this.dep.put(b, -BLOCK * was, was);
    this.dep.put(b, BLOCK * deep, deep);
    this.lastAt[o] = at;
    if (this.how || !this.entry!.t.code) return;
    // 날의 겉이 그 마디의 살 꼭대기에 닿은 높이: 가장 가까이 지날 때의 공구 끝에서 잰다
    const { spec } = this.grid;
    const f = this.l2 > 0 ? Math.max(0, Math.min(1, ((spec.x0 + i * spec.dx - this.ax) * this.dx + (spec.y0 + j * spec.dy - this.ay) * this.dy) / this.l2)) : 0;
    const rise = cur - this.az - this.dz * f;
    if (rise > 0) this.lift.put(b, BLOCK * got, rise);
  }

  /** 곧장 내려가며 여러 토막에 걸쳐 깎은 마디: 공구와 같은 빠르기로 낮아졌다 */
  private sink(o: number, cur: number, now: number, wx: number, wy: number, v: number, i: number, j: number): void {
    const { t } = this.entry!;
    const { spec, floors } = this.grid;
    const bottom = floors ? floors[j * spec.nx + i]! : spec.bottom;
    const drop = Math.abs(this.dz);
    const tip = this.az + Math.min(0, this.dz);
    let end = 1;
    // 소재 바닥에서 멈춘 마디는 공구가 더 내려가도 그대로다
    if (now <= bottom + 1e-6 * Math.max(1, Math.abs(bottom))) end = Math.max(0, Math.min(1, 1 - (now - tip - profileAt(t, Math.min(t.r, Math.sqrt(wx * wx + wy * wy)))) / drop));
    let b = 0;
    if (!this.mixed) b = this.over(Math.max(0, end - (cur - now) / drop), end, v);
    else {
      const flesh = this.flesh!;
      const all = flesh.left(this.xOf(i), this.yOf(j), now, cur);
      for (let k = 0; k < flesh.count; k++) {
        const [a, z] = [flesh.upper[k]!, flesh.lower[k]!];
        b = this.over(Math.max(0, end - (a - now) / drop), Math.max(0, end - (z - now) / drop), (v * (a - z)) / all);
      }
    }
    if (o >= 0) this.high(b, o, cur, now, i, j);
  }

  /** 선분의 비율 f에서 g까지 고르게 깎은 부피를 지나간 토막들에. 마지막 토막을 돌려준다 */
  private over(f: number, g: number, v: number): number {
    const { part } = this.entry!;
    const from = this.s + this.off + f * this.segLen;
    const to = Math.max(from + 1e-12, this.s + this.off + g * this.segLen);
    const a = this.slotOf(from);
    const b = this.slotOf(to);
    for (let q = a; q <= b; q++) this.vol[q]! += (v * ((q === b ? to : (this.first + q + 1) * part) - (q === a ? from : (this.first + q) * part))) / (to - from);
    return b;
  }

  /** 두 토막에 걸친 짧은 선분: 길이의 몫만큼 */
  private halve(): void {
    const t = this.count;
    const s = this.s + this.off;
    const a = this.slotOf(s);
    const b = Math.min(t - 1, a + 1);
    const f = Math.max(0, Math.min(1, ((this.first + a + 1) * this.entry!.part - s) / this.segLen));
    const v = this.vol[t]!;
    this.vol[a]! += v * f;
    this.vol[b]! += v * (1 - f);
    this.dep.halve(t, a, b, f);
    this.lift.halve(t, a, b, f);
    const { rim } = this;
    rim[a] = Math.max(rim[a]!, rim[t]!);
    rim[b] = Math.max(rim[b]!, rim[t]!);
    this.vol[t] = rim[t] = 0;
  }

  /** 이동을 끝까지 깎았다 */
  end(): void {
    this.air?.end();
    const i = this.going;
    // 구멍 안을 오르내리며 벽에 닿아 있는 것은 옆으로 깎는 조건이 아니다
    if (this.how === 1 && this.book.air.rubs) this.book.air.rubs[i] = 0;
    this.going = -1;
    this.known = i + 1;
    const e = this.entry!;
    if (this.how > 1) {
      if (this.how === 2) e.rapid += this.vol[0]!;
      else {
        this.took(e.rows[0], this.vol[0]!, i);
        e.blind += this.vol[0]!;
      }
      this.vol[0] = 0;
      return;
    }
    const v = this.input.speed[i]!;
    const { part } = e;
    const rows = e.rows[this.how]!;
    for (let q = this.part; q <= this.tail; q++) {
      let b = q - this.first;
      if ((b < 0 || b >= this.count) && this.open.vol + this.last.reduce((n, p) => n + p.vol, 0) === 0 && this.last.length > PARTS) {
        // 소재에 닿지 않는 먼 길: 빈 창만 이어지므로 다음에 볼 토막 앞까지 건너뛴다
        const to = (b < 0 ? this.first : this.tail) - PARTS;
        if (to > q) {
          this.part = q = to;
          this.open = this.blank();
          b = q - this.first;
        }
      }
      // 이 이동이 이 토막에서 간 거리
      const lo = Math.max(this.s, q * part);
      const hi = q === this.tail ? this.s + this.length : (q + 1) * part;
      const len = Math.max(0, hi - lo);
      const o = this.open;
      o.len += len;
      o.min += v > 0 ? len / v : len > 0 ? NaN : 0;
      o.feed = v;
      o.stage = this.stage;
      o.z = this.z0 + ((this.z1 - this.z0) * (hi - this.s)) / Math.max(1e-12, this.length);
      if (b >= 0 && b < this.count) this.take(b, i, (lo + hi) / 2 - this.s, len, rows, v > 0);
      if (q < this.tail) this.shut();
    }
    this.s += this.length;
  }

  /** 이동 i가 걷어 낸 부피를 모두의 것과 이 면의 것에 */
  private took(rows: Rows, v: number, i: number): void {
    rows.volume += v;
    if (this.face < 0 || !(v > 0)) return;
    const of = rows.faces.get(this.face);
    if (of) of.volume += v;
    else rows.faces.set(this.face, { volume: v, move: i });
  }

  /** 이동 i가 토막 b에서 깎은 것을 열린 토막에 더하고 비운다 */
  private take(b: number, i: number, along: number, len: number, rows: Rows, known: boolean): void {
    const got = this.vol[b]!;
    if (got > 0) {
      this.took(rows, got, i);
      if (!known) this.entry!.blind += got;
      this.open.vol += got;
      const { took } = this.book;
      if (took) {
        took.vol[i]! += got;
        took.len[i]! += len;
        took.how[i] = this.how + 1;
      }
      if (got > this.best) {
        this.best = got;
        this.open.move = i;
        this.open.along = along;
      }
    }
    this.dep.pour(b);
    this.lift.pour(b);
    this.open.raw = Math.max(this.open.raw, this.rim[b]!);
    this.vol[b] = this.rim[b] = 0;
  }

  /** 깎지 않는 이동(안전 높이로 짐작한 이동 등): 길이 끊긴다 */
  skip(): void {
    this.air?.skip();
    if (this.entry) this.idle = 0;
    // 이만큼 떨어지면 어느 셈에서도 이어진 것으로 보지 않는다(건너뛰는 이동이 몇백만이어도 번호가 넘치지 않게)
    if (this.idle++ < NEAR) this.cut();
    this.known++;
  }

  /** 612차: 다른 면으로 넘어간다 — 열린 길을 여기서 끝내, 한 표의 줄이 프로그램의 차례가 되게 한다 */
  rest(): void {
    this.air?.rest();
    this.cut();
  }

  /** 되감았다: 다 하지 않은 이동이 적은 것을 버린다 */
  drop(): void {
    this.air?.drop();
    this.stale = true;
    if (this.going < 0) return;
    this.going = -1;
    this.vol.fill(0);
    this.dep.clear();
    this.lift.clear();
    this.rim.fill(0);
  }

  /** 열린 토막을 닫고 창 하나를 적는다 */
  private shut(): void {
    const o = this.open;
    const e = this.entry!;
    const g = this.book.gid + this.part++;
    this.best = 0;
    this.open = this.blank();
    this.due += o.vol;
    if (this.how === 1) {
      // 곧장 내려가면 토막 하나가 창이다(온 바닥이 함께 내려가 칸의 몫이 튀지 않는다). 깊이는 길이 끝난 뒤에 채운다
      if (o.vol > 0 && o.min > 0) this.row(1, o, { gid: g, move: o.move, along: o.along, rate: o.vol / o.min, err: (this.cell * e.t.r * o.len) / o.min, area: o.vol / o.len, depth: 0, rise: 0, sec: o.min });
      return;
    }
    if (this.dep.bits) {
      const [raw, depth] = this.dep.read();
      o.raw = Math.max(o.raw, raw);
      o.depth = depth;
      this.dep.forget();
      if (this.lift.bits) {
        [, o.rise] = this.lift.read();
        this.lift.forget();
      }
      if (o.vol < o.len * o.depth * this.cell * 0.5) o.depth = 0;
    }
    this.last.push(o);
    if (this.last.length > PARTS + 1) this.last.shift();
    if (this.last.length >= PARTS) this.window(g);
  }

  /** 마지막 토막들을 창 하나로(창보다 짧은 길은 창만큼 나아간 것으로 나눈다) */
  private window(g: number): void {
    const win = PARTS * this.entry!.part;
    let vol = 0;
    let min = 0;
    let len = 0;
    let raw = 0;
    let depth = 0;
    let rise = 0;
    let most: Part | null = null;
    for (let k = this.last.length - 1; k >= 0 && win - len > 1e-9 * win; k--) {
      const p = this.last[k]!;
      // 길의 끝에서 마지막 토막이 짧으면 가장 앞의 토막은 창에 드는 만큼만
      const f = Math.min(1, (win - len) / Math.max(1e-12, p.len));
      vol += p.vol * f;
      min += p.min * f;
      len += p.len * f;
      raw = Math.max(raw, p.raw);
      depth = Math.max(depth, p.depth);
      rise = Math.max(rise, p.rise);
      if (p.vol > (most?.vol ?? 0)) most = p;
    }
    if (!most || !(len > 0)) return;
    // 고른 마디가 하나도 없이 스쳤으면 얼마나 큰지 모른다(어림이 값보다 크게)
    raw ||= vol / this.unit;
    if (len < win) {
      min *= win / len;
      len = win;
    }
    const known = min > 0;
    const end = this.last[this.last.length - 1]!;
    this.row(0, end, { gid: g, move: most.move, along: most.along, rate: known ? vol / min : 0, err: known ? (this.cell * raw * len) / min : 0, area: vol / len, depth, rise, sec: known ? end.min : 0 });
  }

  private row(how: 0 | 1, { feed, stage, z }: Part, r: Omit<Row, 'feed' | 'stage' | 'z' | 'run' | 'face' | 'vol'>): void {
    this.entry!.rows[how].add({ ...r, feed, stage, z, run: this.book.run, face: this.face, vol: this.due });
    this.due = 0;
  }

  /** 길을 끝낸다 */
  private cut(): void {
    const e = this.entry;
    if (e && this.how < 2) {
      if (this.open.len > 0) this.shut();
      if (this.how === 1) {
        const r = e.rows[1];
        const deep = this.sunk();
        r.depth.fill(deep, this.rowFrom, r.n);
        r.rise.fill(deep, this.rowFrom, r.n);
        this.dep.forget();
      } else if (this.last.length && this.last.length < PARTS) this.window(this.book.gid + this.part - 1);
    }
    // 623차: 길이 토막의 경계에서 꼭 끝나면 끝점에서 닿은 살은 길이가 0인 토막에 남는다. 다음 길의 절입으로 넘어가지 않게 비운다(곧장 내려가는 다음 공구의 절입이 앞 공구의 것으로 나왔다)
    this.dep.forget();
    this.lift.forget();
    this.last = [];
    this.open = this.blank();
    this.best = 0;
    this.due = 0;
    this.s = 0;
    this.book.gid += this.part + GAP;
    this.part = 0;
    this.entry = null;
    this.how = 2;
  }

  /** 끝까지 깎은 뒤에 한 번 */
  result(): SimLoad {
    this.rest();
    const tools: LoadTool[] = [];
    const spots: LoadSpot[][] = [];
    const graph = new Float32Array(Math.max(0, this.input.marks.length - 1));
    let volume = 0;
    let coarse = false;
    this.unsure = 0;
    this.sortMoves();
    for (const e of this.book.entries.values()) {
      const [side, down] = e.rows;
      const all = side.volume + down.volume + e.rapid;
      if (!(all > 0)) continue;
      volume += all;
      coarse ||= side.volume > 0 && 2 * e.t.r < 2 * PARTS * this.cell * (1 - 1e-9);
      tools.push({ tool: e.tool, side: this.sideOf(e, 0, spots), down: this.sideOf(e, 1, spots), rapid: e.rapid, blind: e.blind });
      for (const r of e.rows) this.draw(r, graph);
    }
    spots.sort((a, b) => b[0]!.times - a[0]!.times || a[0]!.move - b[0]!.move);
    return { tools, spots, graph, volume, coarse, unsure: this.unsure, ...(this.air ? { air: this.airOf() } : {}), ...(this.book.took ? { cell: this.book.cell, faint: this.faint() } : {}) };
  }

  /** 617차: 공구 하나가 여러 가공을 했으면 허공의 시간을, 그 뒤에 처음 깎는 가공(없으면 마지막 가공)에 나눈다 */
  private airOf(): SimAir {
    const air = this.book.air.result();
    const at = new Map(air.tools.map((t) => [t.tool, t]));
    for (const g of air.spans)
      for (const s of g) {
        const e = this.book.entries.get(s.tool);
        if (!e || !this.splits.get(s.tool)?.some((x) => x) && !e.rows.every((r) => r.n)) continue;
        // 갈래마다 그 이동부터의 첫 줄과, 없으면 마지막 줄
        const next = e.rows.map((r) => {
          let [lo, hi] = [0, r.n];
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (r.move[mid]! < s.move) lo = mid + 1;
            else hi = mid;
          }
          return lo;
        });
        const on = e.rows.map((r, k) => (next[k]! < r.n ? r.move[next[k]!]! : Infinity));
        const how = on[0] !== on[1] ? (on[1]! < on[0]! ? 1 : 0) : (e.rows[1].move[e.rows[1].n - 1] ?? -1) > (e.rows[0].move[e.rows[0].n - 1] ?? -1) ? 1 : 0;
        const kind = this.splits.get(s.tool)?.[how]?.[Math.min(next[how]!, e.rows[how]!.n - 1)] ?? 0;
        const t = at.get(s.tool)!;
        const part = (t.parts ??= []).find((p) => p.down === !!how && p.kind === kind);
        if (part) part.sec += s.sec;
        else t.parts.push({ down: !!how, kind, sec: s.sec });
      }
    for (const t of air.tools) t.parts?.sort((a, b) => +a.down - +b.down || a.kind - b.kind);
    return air;
  }

  private sideOf(e: Entry, how: 0 | 1, spots: LoadSpot[][]): LoadSide | null {
    const r = e.rows[how];
    if (!(r.volume > 0)) return null;
    const all = this.statOf(r, r.volume, () => true);
    const split = kindsOf(r, how === 1, e.part, (stage) => this.book.spins[stage] ?? 0);
    const cuts = this.cutsOf(e, how, split?.of ?? null, split?.kinds.length ?? 1);
    if (!split) {
      if (cuts) all.cut = cuts[0]!;
      this.findSpots(e, how, all, () => true, spots);
      if (this.face < 0) return all;
      // 이송을 몰라 줄에 적히지 않은 부피도 그 면의 것이다
      const [by] = this.byFace(r, null, 1);
      return { ...all, faces: [...r.faces].map(([face, { volume, move }]) => ({ ...this.statOf(by!.get(face) ?? new Rows(), volume, () => true), move })) };
    }
    const { of, kinds } = split;
    const mine: [Int32Array | null, Int32Array | null] = this.splits.get(e.tool) ?? [null, null];
    mine[how] = of;
    this.splits.set(e.tool, mine);
    // 이송을 몰라 줄에 적히지 않은 부피는 어느 가공의 것도 아니다
    const vol = kinds.map(() => 0);
    const from = kinds.map(() => -1);
    for (let i = 0; i < r.n; i++) {
      vol[of[i]!]! += r.vol[i]!;
      if (from[of[i]!]! < 0) from[of[i]!] = r.move[i]!;
    }
    const by = this.face < 0 ? null : this.byFace(r, of, kinds.length);
    return {
      ...all,
      kinds: kinds.map((kind, k) => {
        const on = (i: number): boolean => of[i] === k;
        const stat = this.statOf(r, vol[k]!, on);
        this.findSpots(e, how, stat, on, spots, true);
        return { ...kind, ...stat, ...(cuts ? { cut: cuts[k]! } : {}), move: from[k]!, ...(by ? { faces: [...by[k]!.values()].map((b) => ({ ...this.statOf(b, b.volume, () => true), move: b.move[0]! })) } : {}) };
      }),
    };
  }

  /** 619차: 살을 걷어 낸 이동들(공구와 갈래마다)과, 걷어 낸 것 없이 닿아만 있던 이동들(갈래 -1) */
  private mine = new Map<string, number[]>();
  private sortMoves(): void {
    this.mine = new Map();
    const { took } = this.book;
    if (!took) return;
    for (let i = 0; i < took.how.length; i++) {
      if (!took.how[i] && !this.book.air.rubs![i]) continue;
      const key = `${this.moves.tool[i]} ${took.how[i]! - 1}`;
      const list = this.mine.get(key);
      if (list) list.push(i);
      else this.mine.set(key, [i]);
    }
  }

  /** 회전수와 이송만 아는 조건 */
  private bare(e: Entry, move: number, sec: number, full: boolean): CutCond {
    const [s, f] = [Math.abs(this.input.spindle![move]!), this.input.speed[move]!];
    const v = surface(2 * e.t.r, s, this.input.mm !== 1);
    return { spin: s, feed: f, rev: s > 0 ? f / s : 0, sec, move, vc: full && v > 0 ? { usual: v, high: v, at: move } : null, ap: null, ae: null };
  }

  /** 옆으로 깎은 것이 하나도 보이지 않는 공구가 닿아 지난 것. 비운 데를 옮겨 가는 빠른 이송은 가장 오래 간 이송에 견주어 뺀다 */
  private faint(): NonNullable<SimLoad['faint']> {
    const out: NonNullable<SimLoad['faint']> = [];
    for (const [key, list] of this.mine) {
      const [tool, how] = key.split(' ').map(Number) as [number, number];
      const e = this.book.entries.get(tool);
      if (how >= 0 || !e || e.rows[0].volume > 0) continue;
      const by = new Map<string, CutCond>();
      const same = new CondKeys();
      for (const i of list) {
        const sec = this.book.air.rubs![i]!;
        const k = same.of(Math.abs(this.input.spindle![i]!), this.input.speed[i]!);
        const at = by.get(k);
        if (at) at.sec += sec;
        else by.set(k, { ...this.bare(e, i, sec, !e.t.code), faint: true });
      }
      const all = [...by.values()].sort((a, b) => b.sec - a.sec || a.move - b.move);
      const conds = all.filter((c) => c.feed <= SPOT * all[0]!.feed);
      const vc = conds.reduce<CutCond['vc']>((g, c) => (c.vc && !(g && g.high >= c.vc.high) ? { usual: g?.usual ?? c.vc.usual, high: c.vc.high, at: c.move } : g), null);
      out.push({ tool, cut: { vc, ap: null, ae: null, dia: null, thin: null, sec: conds.reduce((n, c) => n + c.sec, 0), conds } });
    }
    return out;
  }

  /**
   * 619차: 가공마다의 절삭 조건. 회전수와 이송은 살을 걷어 낸 이동마다의 것이고(창보다 짧은 줄 하나만 이송이 달라도 드러나게), 절입과 닿은 지름은 창마다 잰 것을 그 창에서 가장 많이 깎은 이동의 것으로 본다.
   * 비운 데를 빠르게 옮겨 가며 벽의 부스러기를 스친 이동은 그 이송으로 깎는 것이 아니다: 단면이 그 가공의 보통의 1할이 안 되고 이송이 보통의 SPOT배보다 빠르면 뺀다(느리게 얇게 깎는 것은 다듬기다)
   */
  private cutsOf(e: Entry, how: 0 | 1, of: Int32Array | null, kinds: number): CutRow[] | null {
    const { took } = this.book;
    const { spindle, speed, mm } = this.input;
    if (!took || !spindle) return null;
    const r = e.rows[how];
    const inch = mm !== 1;
    const spin = (i: number): number => Math.abs(spindle[i]!);
    const keys = new Map<number, string>();
    const same = new CondKeys();
    const keyOf = (i: number): string => {
      const got = keys.get(i) ?? same.of(spin(i), speed[i]!);
      keys.set(i, got);
      return got;
    };
    // ── 창을 가공과 조건마다 ──
    const own = Array.from({ length: kinds }, () => ({ all: [] as number[], by: new Map<string, number[]>(), moves: new Map<string, { move: number; sec: number; brim?: CutCond['brim'] }>(), area: 0, feed: 0 }));
    own.forEach((k, n) => {
      const on = (i: number): boolean => !of || of[i] === n;
      const scrap = scrapOf(r, on);
      k.area = part(r, on, (i) => r.area[i]!, 0.5, scrap) ?? 0;
      k.feed = part(r, on, (i) => speed[r.move[i]!]!, 0.5, scrap) ?? 0;
      for (let i = 0; i < r.n; i++) {
        if (!on(i) || !(r.rate[i]! > 0)) continue;
        const key = keyOf(r.move[i]!);
        const list = k.by.get(key);
        if (list) list.push(i);
        else k.by.set(key, [i]);
      }
      // 들어가고 나오며 거의 깎지 않는 창은 조건마다 뺀다
      for (const [key, list] of k.by) {
        const top = SCRAP * list.reduce((m, i) => Math.max(m, r.rate[i]!), 0);
        const good = list.filter((i) => r.rate[i]! > top);
        k.by.set(key, good);
      }
    });
    // ── 걷어 낸 이동을 조건마다 ──
    let p = 0;
    const rubs = how ? [] : (this.mine.get(`${e.tool} -1`) ?? []);
    for (const i of [...(this.mine.get(`${e.tool} ${how}`) ?? []), ...rubs].sort((a, b) => a - b)) {
      while (p < r.n && r.move[p]! < i) p++;
      const [next, last] = [p < r.n ? p : p - 1, Math.max(0, p - 1)];
      if (next < 0) continue;
      const key = keyOf(i);
      let k = own[of ? of[next]! : 0]!;
      const was = own[of ? of[last]! : 0]!;
      if (!k.by.has(key) && was.by.has(key)) k = was;
      if (speed[i]! > SPOT * k.feed && !(took.vol[i]! > 0.1 * k.area * took.len[i]!)) continue;
      const sec = !took.how[i] ? this.book.air.rubs![i]! : speed[i]! > 0 ? (took.len[i]! / speed[i]!) * 60 : 0;
      let at = k.moves.get(key);
      if (at) at.sec += sec;
      else k.moves.set(key, (at = { move: i, sec }));
      const times = took.how[i] ? (this.book.brims.get(i) ?? 0) : 0;
      if (times > (at.brim?.times ?? 0) * (1 + 1e-9)) at.brim = { times, at: i };
    }
    for (const k of own) for (const [key, list] of k.by) if (k.moves.has(key)) k.all = k.all.concat(list);
    const sec = (i: number): number => r.sec[i]!;
    const move = (i: number): number => r.move[i]!;
    const wide = (i: number): number => (how || !(r.depth[i]! > 0) ? 0 : Math.min(2 * e.t.r, r.area[i]! / r.depth[i]!));
    const measure = (list: readonly number[]): Pick<CutRow, 'vc' | 'ap' | 'ae'> => ({
      vc: gauge(list, (i) => surface(e.t.code && !(r.rise[i]! > 0) ? 0 : diaAt(e.t, r.rise[i]!), spin(r.move[i]!), inch), sec, move),
      ap: gauge(list, (i) => r.depth[i]!, sec, move),
      ae: gauge(list, wide, sec, move),
    });
    return own.map((k) => {
      const conds = [...k.moves].map(([key, c]): CutCond => {
        const list = k.by.get(key);
        const one = { ...this.bare(e, c.move, c.sec, !e.t.code || how === 1), ...(c.brim ? { brim: c.brim } : {}) };
        return list ? { ...one, ...measure(list) } : took.how[c.move] ? one : { ...one, faint: true };
      });
      conds.sort((a, b) => b.sec - a.sec || a.move - b.move);
      const row = measure(k.all);
      for (const { vc } of conds) if (vc && row.vc && vc.high > row.vc.high) row.vc = { ...row.vc, high: vc.high, at: vc.at };
      const bent = (i: number): boolean => !e.t.code || r.rise[i]! > 0;
      return {
        ...row,
        dia: gauge(k.all, (i) => (bent(i) ? diaAt(e.t, r.rise[i]!) : 0), sec, move),
        thin: how ? null : gauge(k.all, (i) => (bent(i) && r.depth[i]! > 0 ? thinAt(e.t, r.rise[i]!, wide(i)) : 0), sec, move),
        sec: conds.reduce((n, c) => n + c.sec, 0),
        conds,
      };
    });
  }

  /** 613차: 가공 of마다(null = 하나) 면마다의 줄. 옮겨 모으므로 면과 가공이 몇이든 줄 수만큼이다 */
  private byFace(r: Rows, of: Int32Array | null, kinds: number): Map<number, Rows>[] {
    const out = Array.from({ length: kinds }, () => new Map<number, Rows>());
    for (let i = 0; i < r.n; i++) {
      const at = out[of ? of[i]! : 0]!;
      const face = r.face[i]!;
      let b = at.get(face);
      if (!b) at.set(face, (b = new Rows()));
      const row = r.at(i);
      b.add(row);
      b.volume += row.vol;
    }
    return out;
  }

  private statOf(r: Rows, volume: number, on: (i: number) => boolean): LoadStat {
    let peak: LoadPeak | null = null;
    let depth: LoadPeak | null = null;
    let sure = 0;
    for (let i = 0; i < r.n; i++) {
      if (!on(i)) continue;
      if (r.depth[i]! > (depth?.value ?? 0)) depth = { move: r.move[i]!, value: r.depth[i]! };
      // 칸의 어림을 뺀 것이 가장 큰 곳(모두 칸보다 얇으면 잰 값이 큰 곳)
      const low = r.rate[i]! - r.err[i]!;
      if (r.rate[i]! > 0 && (!peak || (low > 0 ? low > sure : !sure && r.rate[i]! > peak.value))) {
        peak = { move: r.move[i]!, value: r.rate[i]! };
        sure = Math.max(0, low);
      }
    }
    return { volume, usual: part(r, on, (i) => r.rate[i]!, 0.5, scrapOf(r, on)), peak, depth };
  }

  /** 그 줄들에서 보통보다 뚜렷이 많이 깎는 곳 */
  private findSpots(e: Entry, how: 0 | 1, { usual }: LoadStat, on: (i: number) => boolean, spots: LoadSpot[][], split = false): void {
    if (!usual) return;
    const r = e.rows[how];
    const scrap = scrapOf(r, on);
    const line = SPOT * part(r, on, (i) => r.rate[i]! + r.err[i]!, 0.5, scrap)!;
    const feed = part(r, on, (i) => r.feed[i]!, 0.5, scrap)!;
    let top = -1;
    let to = -Infinity;
    let row: LoadSpot[] = [];
    let was = -Infinity;
    /** 보통보다 많이 깎는 데를 지나는 중: 1 = 칸이 커서 SPOT배가 넘는지 모름, 2 = 넘음 */
    let more = 0;
    const leave = (): void => {
      if (more === 1) this.unsure++;
      more = 0;
    };
    const flush = (): void => {
      row.sort((a, b) => b.times - a.times || a.move - b.move);
      if (row.length >= REPEAT) spots.push(row);
      else for (const s of row) spots.push([s]);
      row = [];
    };
    const close = (): void => {
      if (top < 0) return;
      const depth = r.depth[top]!;
      const move = r.move[top]!;
      const rate = r.rate[top]!;
      if (r.gid[top]! - was > NEAR || row.some((s) => s.rate > RANGE * rate || rate > RANGE * s.rate)) flush();
      was = r.gid[top]!;
      row.push({ tool: e.tool, down: how === 1, move, times: rate / usual, ...(split ? { usual } : {}), ...(r.feed[top]! > SPOT * feed && (r.feed[top]! / feed) ** 2 >= rate / usual ? { feed: [r.feed[top]!, feed] } : {}), rate, depth, width: how || !depth ? 0 : r.area[top]! / depth, at: pointOf(this.moves, move, r.along[top]!) });
      top = -1;
    };
    for (let i = 0; i < r.n; i++) {
      if (!on(i)) continue;
      // 문턱을 조금 오르내리는 고른 홈이 여러 곳으로 갈리지 않게, 문턱의 1/RANGE 밑으로 내려가야 끝난 것으로 본다
      const sure = r.rate[i]! - r.err[i]!;
      const cut = r.gid[i]! - to > PARTS;
      if (cut || sure < line / RANGE) close();
      if (cut || sure <= usual) leave();
      to = r.gid[i]!;
      if (sure >= line && (top < 0 || r.rate[i]! > r.rate[top]!)) top = i;
      if (sure >= line) more = 2;
      else if (!more && sure > usual && r.rate[i]! >= SPOT * usual) more = 1;
    }
    close();
    leave();
    flush();
  }

  /** 그래프: 창마다 앞 창에서 여기까지의 칸에 가장 큰 값 */
  private draw(r: Rows, graph: Float32Array): void {
    const { marks } = this.input;
    let c = 0;
    for (let i = 0; i < r.n; i++) {
      const move = r.move[i]!;
      const p = move + Math.min(1, r.along[i]! / Math.max(1e-12, lengthOf(this.moves, move)));
      const from = c;
      while (c < graph.length - 1 && marks[c + 1]! <= p) c++;
      const on = i > 0 && r.gid[i]! - r.gid[i - 1]! <= PARTS;
      for (let k = on ? from : c; k <= c && k < graph.length; k++) if (r.rate[i]! > graph[k]!) graph[k] = r.rate[i]!;
    }
  }
}

/** 되돌아가며 거의 깎지 않는 때(실오라기)는 「깎는 시간」에 넣지 않는다. 잠깐 큰 값에 끌리지 않게 위에서 1할째 값에 견준다 */
const scrapOf = (r: Rows, on: (i: number) => boolean): number => SCRAP * (part(r, on, (i) => r.rate[i]!, 0.9, 0) ?? 0);

/** 시간으로 무게를 준 값의 아래에서 to만큼 되는 자리(살을 least보다 많이 걷어 내는 창만). 1%마다의 갈래에 모아 그 갈래의 평균으로 — 창이 몇백만이어도 줄 세우지 않는다 */
function part(r: Rows, on: (i: number) => boolean, value: (i: number) => number, to: number, least: number): number | null {
  const n = 4096;
  const w = new Float64Array(n);
  const s = new Float64Array(n);
  let all = 0;
  for (let i = 0; i < r.n; i++) {
    if (!on(i)) continue;
    const v = value(i);
    const t = r.sec[i]!;
    if (!(r.rate[i]! > least) || !(t > 0)) continue;
    const k = Math.max(0, Math.min(n - 1, Math.round(n / 2 + 64 * Math.log2(v))));
    w[k]! += t;
    s[k]! += t * v;
    all += t;
  }
  let got = 0;
  for (let k = 0; k < n; k++) if ((got += w[k]!) >= all * to && w[k]!) return s[k]! / w[k]!;
  return null;
}

type ArcMoves = Pick<SimMoves, 'kind' | 'points' | 'arc' | 'arcCenter' | 'arcPlane' | 'arcSweep'>;
const arcOf = (m: ArcMoves, i: number): number => (m.kind[i] === MOVE_ARC && m.arc[i]! >= 0 && m.arc[i]! < m.arcPlane.length ? m.arc[i]! : -1);

/** 이동의 길이(원호 · 나선은 따라간 길이) */
export function lengthOf(m: ArcMoves, i: number): number {
  const p = m.points;
  const a = arcOf(m, i);
  if (a < 0) {
    const dx = p[i * 3 + 3]! - p[i * 3]!;
    const dy = p[i * 3 + 4]! - p[i * 3 + 1]!;
    const dz = p[i * 3 + 5]! - p[i * 3 + 2]!;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  const [u, v, w] = PLANE_AXES[m.arcPlane[a]!] ?? PLANE_AXES[0]!;
  const r = (k: number): number => Math.hypot(p[k * 3 + u]! - m.arcCenter[a * 3 + u]!, p[k * 3 + v]! - m.arcCenter[a * 3 + v]!);
  return Math.hypot(((r(i) + r(i + 1)) / 2) * m.arcSweep[a]!, p[i * 3 + 3 + w]! - p[i * 3 + w]!);
}

/**
 * 가공이 바뀔 수 있는 자리마다 [그 뒤의 첫 이동, 번호, 회전수]. 멈춤(이어 붙인 다음 프로그램도)과 멈춤 사이에서 회전수가 같으면 번호가 같다.
 * at = 해석기가 적은 자리들(model.ts NcBreaks.at)
 */
export function cutStages(m: { count: number; spindle: ArrayLike<number> }, at: readonly number[] = []): Int32Array {
  const stops: number[] = [];
  for (let k = 0; k < at.length; k += BREAK_ROW) if (at[k] !== BREAK_WCS) stops.push(at[k + 2]!);
  const out: number[] = [];
  const ids = new Map<string, number>();
  let stop = 0;
  for (let i = 0; i < m.count; i++) {
    const from = stop;
    while (stop < stops.length && stops[stop]! <= i) stop++;
    if (i && stop === from && m.spindle[i] === m.spindle[i - 1]) continue;
    const key = `${stop} ${m.spindle[i]!}`;
    if (!ids.has(key)) ids.set(key, ids.size);
    out.push(i, ids.get(key)!, Math.round(Math.abs(m.spindle[i]!)));
  }
  return Int32Array.from(out);
}

/** 이동 i를 along만큼 간 공구 끝의 자리 */
export function pointOf(m: SimMoves, i: number, along: number): [number, number, number] {
  const f = Math.max(0, Math.min(1, along / Math.max(1e-12, lengthOf(m, i))));
  const p = m.points;
  const q = [0, 1, 2].map((k) => p[i * 3 + k]! + (p[i * 3 + 3 + k]! - p[i * 3 + k]!) * f) as [number, number, number];
  const a = arcOf(m, i);
  if (a < 0) return q;
  const [u, v] = PLANE_AXES[m.arcPlane[a]!] ?? PLANE_AXES[0]!;
  const [cu, cv] = [m.arcCenter[a * 3 + u]!, m.arcCenter[a * 3 + v]!];
  const g = Math.atan2(p[i * 3 + v]! - cv, p[i * 3 + u]! - cu) + m.arcSweep[a]! * f;
  const r = (k: number): number => Math.hypot(p[k * 3 + u]! - cu, p[k * 3 + v]! - cv);
  const at = r(i) + (r(i + 1) - r(i)) * f;
  q[u] = cu + at * Math.cos(g);
  q[v] = cv + at * Math.sin(g);
  return q;
}

/**
 * 이동마다 이송 속도(길이 단위/분). G95(회전당)는 F × 회전수, G93(역시간)은 그 이동에 걸린 시간에서 — 조각으로 나눈 블록은 시간도 나뉘어 있다.
 * timeline에는 이동 뒤의 휴지와 공구 교환도 들어 있어, 역시간은 F가 말한 시간보다 길게 보지 않는다.
 * 607차: 시간에 가속과 감속을 넣었으면(extra — pace.ts) 그만큼 뺀다. 부피율은 늘 적힌 이송의 것이다: 기계의 값을 바꿔도 같은 프로그램의 부피율과 많이 깎는 곳은 그대로다
 */
export function cutSpeeds(
  m: Pick<SimMoves, 'count' | 'kind' | 'points' | 'flags' | 'arc'> & { feed: ArrayLike<number>; spindle: ArrayLike<number> },
  arcs: { center: Float64Array; plane: Uint8Array; sweep: Float64Array },
  timeline: ArrayLike<number>,
  extra?: ArrayLike<number>,
): Float32Array {
  const out = new Float32Array(m.count);
  const g = { kind: m.kind, points: m.points, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep };
  for (let i = 0; i < m.count; i++) {
    const f = m.feed[i]!;
    const fl = m.flags[i]!;
    if (m.kind[i] === MOVE_RAPID || fl & FLAG_MACHINE_EST || !(f > 0)) continue;
    if (!(fl & (FLAG_PER_REV | FLAG_INVERSE_TIME))) out[i] = f;
    else if (fl & FLAG_PER_REV && m.spindle[i]) out[i] = f * Math.abs(m.spindle[i]!);
    else {
      const sec = Math.min(timeline[i]! - (i ? timeline[i - 1]! : 0) - (extra?.[i] ?? 0), fl & FLAG_INVERSE_TIME ? 60 / f : Infinity);
      if (sec > 0) out[i] = (lengthOf(g, i) / sec) * 60;
    }
  }
  return out;
}
