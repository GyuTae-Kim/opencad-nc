/**
 * 607차: 가속과 감속을 넣은 시간. 기계의 가속도와 귀 허용 폭을 준 때만 셈하고(NcMachineOptions.accelMm · cornerMm), 주지 않으면 시간은 적힌 속도로 길이를 나눈 것 그대로다.
 *
 * 정한 것(식은 스스로 끌어냈다 — README 「가속과 감속을 넣은 예상 시간」):
 * - 축마다 가속도가 a_k인 기계다. 방향 u로 곧게 갈 때의 가속도는 가장 모자란 축이 정한다: min a_k / |u_k|. 가속도는 곧바로 바뀐다고 본다(저크 없음).
 * - 이동과 이동 사이(귀)를 지나는 속도 v는 두 이동에 접하고 귀에서 허용 폭 δ보다 떨어지지 않는 원호를 v² / r의 구심 가속도로 도는 것이다.
 *   꺾인 각이 θ면 귀에서 그 원호까지는 r (1 / cos(θ/2) − 1)이라 r = δ cos(θ/2) / (1 − cos(θ/2)). 접하는 점은 귀에서 r tan(θ/2)이고, 이웃한 귀와 이동을 나눠 쓰므로 짧은 이동의 반을 넘지 못한다.
 *   그래서 곡선을 잘게 나눈 길에서 r은 그 곡선의 반지름으로 간다.
 *   구심 가속도는 도는 평면 안에서 가장 모자란 축의 것이다(도는 동안 안쪽이 그 평면의 모든 방향을 지날 수 있다). 꺾인 쪽만 보면 원을 잘게 나눈 길이 원보다 빨라진다.
 * - 원호 이동은 반지름 R에서 v² ≤ a R. 나선은 평면 안의 속도만 돌므로 v² cos²γ ≤ a R.
 * - 멈춤 · 휴지 · 공구 교환 · 정확한 정지, 프로그램의 처음과 끝에서는 0이다.
 * - 귀마다의 속도를 정한 뒤 뒤에서 앞으로, 앞에서 뒤로 한 번씩 훑어 가속도 안에서 닿는 만큼으로 낮추고(v² 의 차 ≤ 2 a L), 이동마다 사다리꼴(닿지 못하면 세모)로 시간을 낸다.
 *
 * 넣지 않는 것: 회전축이 함께 도는 이동(회전축의 가속도를 모른다 — 그 이웃도 그쪽으로는 줄이지 않는다), 이송을 모르는 이동, 둥글려서 짧아진 길.
 * 좌표가 기계의 축과 같은 방향인지 모르는 이동(기울인 평면, 감아서 그린 각)에는 어느 쪽으로든 가장 작은 축의 가속도를 쓴다.
 * 608차: 폭은 프로그램이 적은 것이 앞선다(PaceLog.width — 적은 블록의 끝부터). Sinumerik의 ADIS처럼 블록의 끝에서 잰 거리면 접하는 점까지의 r tan(θ/2)가 그 안이다.
 * 회전축만 도는 동안에는 직선 축이 서 있으므로 그 앞뒤에서 0이다.
 * 여러 축 급속을 축마다 따로 가는 꺾인 길(도그레그)로 읽었으면 축마다 셈해 가장 늦은 축의 시간이고 두 끝에서 멈춘다.
 * 609차: 적힌 좌표는 마지막 자리에서 반올림한 것이라, 곧은 선을 나눠 적으면 이은 자리가 아주 조금 꺾인다. 반올림만으로 생길 수 있는 꺾임(blur)은 귀가 아니다: 폭이 0이어도 멈추지 않는다.
 * 그런 자리가 이어지면 넓게 본다(Bends) — 곡선을 아주 잘게 나눈 길은 한 자리씩 보면 곧은 선과 가를 수 없지만, 여러 조각을 모아 보면 도는 것이 드러나므로 그 반지름으로 묶는다.
 * 610차: 반올림의 열두 배까지 꺾인 자리도 함께 넓게 본다 — 매끈한 곡선의 한 자리면 그 자리만 본 각에 반올림이 얹혀 반지름이 절반까지 작아지고, 그런 자리 하나가 앞뒤까지 늦춘다.
 *
 * 611차: 곧은 선에서 원호로 들어가는 자리는 창의 반만 굽어 반지름이 두 배로 보인다. 굽은 정도가 갑자기 바뀌는 자리를 가려 굽은 쪽의 반지름으로 묶는다. 굵게 나눈 곡선(한 자리가 30도까지)도 함께 본다(Bends).
 *
 * 일의 양: 이동 수에 비례(세 번 훑음). 조금만 꺾인 자리가 이어지면 자리마다, 그 자리가 적힌 속도를 묶지 못한다고 드러날 때까지 창을 두 배씩 넓혀 본다(많아야 이은 길이의 로그). 메모리는 셈하는 동안 이동마다 29바이트, 남는 것은 4바이트(extra).
 */
import { FLAG_INVERSE_TIME, FLAG_PER_REV, MOVE_ARC, MOVE_FEED, MOVE_RAPID, PLANE_AXES, type NcPace, type NcProgram, type NcWidth } from './model';
import type { NcSource } from './text';

/** 한 블록이 나눈 조각들은 이보다 덜 꺾이면 한 곡선이다(원호는 5도까지로 나눈다) */
const SMOOTH = Math.cos((15 * Math.PI) / 180);

const size = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);

/** PaceLog.widths의 한 줄에 든 수 */
const WIDTH_ROW = 5;
/** PaceLog.grids의 한 줄에 든 수 */
const GRID_ROW = 4;

/** 해석하며 적어 두는 것(이동 번호 k는 「이동 k 바로 앞」) */
export class PaceLog {
  /** 반드시 멈추는 자리 */
  readonly stops: number[] = [];
  /** 608차: 프로그램이 적은 폭 [그것을 적은 때까지의 이동 수 n, 줄, 폭, 블록 끝에서 잰 거리(이송), 같은 것(급속)] — 이동 n의 끝부터 듣는다. 폭은 Infinity = 묶지 않음, -1 = 넣은 폭, -2 = 블록마다 멈춤(멈추는 자리는 stops에) */
  readonly widths: number[] = [];
  /** 폭이나 정밀도를 적었지만 쓰지 않은 줄 */
  readonly unread = new Set<number>();
  /** 한 블록이 만든 이동들 [첫 이동, 수] */
  readonly joined: number[] = [];
  /** 축마다 따로 가는 급속 [첫 이동, 수] */
  readonly dogs: number[] = [];
  /** 감긴 회전축 [첫 이동, 수, 1 = 도는 중 · 0 = 돌려 세운 채] */
  readonly turned: number[] = [];
  /** 609차: 좌표 변환 [그 앞까지의 이동 수, 프로그램 좌표의 반올림 1이 쌓은 점의 X · Y · Z에서 가장 크게 되는 만큼] — 돌린 좌표계에서는 한 축의 반올림이 두 축에 나뉜다 */
  readonly grids: number[] = [];
  /** 지금 블록과 그 첫 이동 */
  block = -1;
  private first = 0;

  constructor(
    readonly accel: readonly [number, number, number],
    readonly corner: number,
  ) {}

  /** 폭을 적었다. 고리 안에서 같은 것을 되풀이하면 처음 것 하나로 */
  width(n: number, line: number, dev: number, cut: number, rapid: number): void {
    const w = this.widths;
    const k = w.length - WIDTH_ROW;
    if (k >= 0 ? w[k + 2] === dev && w[k + 3] === cut && w[k + 4] === rapid : dev === -1 && !cut && !rapid) return;
    // 사이에 이동이 없으면 앞의 것은 쓰이지 않았다
    if (k >= 0 && w[k] === n) w.length = k;
    w.push(n, line, dev, cut, rapid);
  }

  /** 좌표 변환이 바뀌었다(m = 행 우선 3×3 + 이동, null = 없음) */
  grid(n: number, m: ArrayLike<number> | null): void {
    const g = this.grids;
    const by = [0, 3, 6].map((k) => (m ? Math.abs(m[k]!) + Math.abs(m[k + 1]!) + Math.abs(m[k + 2]!) : 1));
    const k = g.length - GRID_ROW;
    if (by.every((v, j) => Math.abs(v - (k >= 0 ? g[k + 1 + j]! : 1)) < 1e-9)) return;
    if (k >= 0 && g[k] === n) g.length = k;
    g.push(n, by[0]!, by[1]!, by[2]!);
  }

  /** 이동 i를 쌓았다 */
  push(i: number, block: number): void {
    const j = this.joined;
    if (block !== this.block) {
      // 모서리를 다듬느라 앞 블록의 마지막 조각들을 버렸으면 그만큼 줄인다
      if (j.length && j[j.length - 2]! + j[j.length - 1]! > i) j[j.length - 1] = Math.max(0, i - j[j.length - 2]!);
      this.block = block;
      this.first = i;
    } else if (j.length && j[j.length - 2] === this.first) j[j.length - 1] = i - this.first + 1;
    else j.push(this.first, i - this.first + 1);
  }
}

/** 앞뒤 블록이 이송인지 급속인지에 따른 블록 끝에서의 거리(둘이 다르면 짧은 쪽). 한쪽이라도 적지 않았으면 0 */
const nearOf = (w: readonly number[], k: number, a: boolean, b: boolean): number => Math.min(w[k + (a ? 4 : 3)]!, w[k + (b ? 4 : 3)]!);

/** 단위 벡터 was로 가다 from으로 꺾을 때, 그 둘이 놓인 평면 안에서 가장 모자란 축의 가속도(도는 동안 안쪽이 그 평면의 모든 쪽을 지날 수 있다) */
function inwardOf(a: ArrayLike<number>, was: ArrayLike<number>, from: ArrayLike<number>, i = 0, j = 0): number {
  const s = size(from[j]! - was[i]!, from[j + 1]! - was[i + 1]!, from[j + 2]! - was[i + 2]!) || 1;
  // 0 = 꼭 되돌아온다(반올림만 한 두 조각)
  const c = size(from[j]! + was[i]!, from[j + 1]! + was[i + 1]!, from[j + 2]! + was[i + 2]!) || 1;
  let least = Infinity;
  for (let k = 0; k < 3; k++) least = Math.min(least, a[k]! / size((from[j + k]! - was[i + k]!) / s, (from[j + k]! + was[i + k]!) / c, 0));
  return least;
}

/** 폭이 허락하는 원호의 반지름(c · s = 꺾인 각의 반의 cos · sin, wide = PaceLog.widths의 줄 자리, before · after = 앞뒤가 급속인가) */
function widthRadius(pace: NcPace, wide: number, before: boolean, after: boolean, c: number, s: number): number {
  const w = pace.marks!.widths;
  const dev = wide < 0 ? -1 : w[wide + 2]!;
  const near = wide < 0 ? 0 : nearOf(w, wide, before, after);
  // 1 − c = s² / (1 + c): 거의 곧은 귀에서도 자리를 잃지 않게
  return near ? (near * c) / s : ((dev < 0 ? pace.corner : dev) * c * (1 + c)) / (s * s);
}

/** 꺾인 각이 반올림의 이 배를 넘으면 그 각으로 잰 반지름이 반올림에 12분의 1까지만 흔들린다: 귀와 곡선을 가를 수 있다 */
const CLEAR = 12;
/** 곡선인 것이 정해진 자리는 여기까지만 넓힌다(창이 넓을수록 곡선이 시작되고 끝나는 데가 무뎌진다) */
const STEADY = 8;
/** 이보다 덜 꺾인 자리는 굵게 나눈 곡선의 한 자리일 수 있어 앞뒤를 함께 본다(원의 열두 조각) */
const GENTLE = 2 * Math.sin(Math.PI / 12);
/** 창의 크기는 길이 2^j(표시 단위)이고 j는 -LOW부터 */
const LOW = 30;
/** 창의 이 배보다 긴 이동은 곡선의 조각이 아니라 곧은 선으로 보고 창의 길이에서 자른다 */
const LONG = 4;
const LEVELS = 64;

/**
 * 609차: 조금만 꺾인 직선 이동 first … end − 1이 이어진 길에서 자리마다 지나는 속도를 묶는다. 자리의 앞뒤로 같은 길이씩 모아 두 현이 이루는 각이 반올림보다 커지면 도는 길이고, 그 반지름(현의 평균 ÷ 각)으로 묶는다.
 * 끝까지 넓혀도 드러나지 않으면 곧은 선이다. 반올림의 STEADY배를 넘을 때까지 넓혀 반지름이 반올림에 흔들리지 않게 한다.
 * 610차: 반올림보다 더 꺾인 자리는 그 자리의 각을 믿되(귀), 매끈한 곡선의 한 자리면 넓게 본 반지름을 쓴다. 한 자리의 각은 반올림이 얹혀 두 배까지 크게 보인다. 곡선은 둘을 모두 채운다:
 * - 창을 두 배로 넓히면 각도 커진다. 한 자리에서 꺾인 귀는 넓혀도 그대로다(반올림이 가장 나쁘게 얹혀도 귀는 1.3배까지, 고르게 굽은 곡선은 1.375배부터).
 * - 그 자리의 각이, 넓게 본 반지름으로 한 조각이 도는 각에 반올림을 더한 것을 넘지 않는다.
 * 611차: 창을 이동의 수가 아니라 길이로 센다(한 번에 적은 긴 직선 다음에 잘게 나눈 원호가 오면 수로 센 창은 두 쪽의 길이가 다르다). 긴 이동은 가운데를 자르고, 짧은 이동은 끝점에 맞춘다.
 * 곧은 선에서 원호로 들어가는 자리는 창의 반만 굽어 반지름이 두 배로 보인다. 창 하나씩 옆으로 옮긴 두 창(K−, K+)이 뚜렷이 다르고 그 너머에서 더 굽지 않으면 굽은 정도가 바뀌는 자리이고, 굽은 쪽에 닿은 자리부터 그쪽의 반지름으로 묶는다.
 * 고르게 굽어 가는 곡선은 그 너머도 같은 만큼 더 굽으므로 걸리지 않는다.
 */
class Bends {
  /** 창마다(j · 앞뒤) 마지막으로 찾은 이동: 자리가 앞으로만 가므로 창 하나에 드는 일은 이동 수만큼이다. 귀를 가를 때와 반지름을 잴 때 따로 */
  private readonly holds = [new Int32Array(LEVELS * 2), new Int32Array(LEVELS * 2)] as const;
  private hold: Int32Array = this.holds[0];
  /** 현의 방향: 0 ~ 5 = 자리 둘레의 현 여섯(4 · 2 · 1칸 앞, 1 · 2 · 4칸 뒤까지), 6 · 7 = 보고 있는 두 현 */
  private readonly dirs = new Float64Array(24);
  private readonly lens = new Float64Array(8);
  /** 이웃한 두 현이 이루는 굽음(벡터) 다섯과 그 크기, 반올림만으로 흔들릴 수 있는 만큼: 두 칸 앞, 한 칸 앞, 그 자리, 한 칸 뒤, 두 칸 뒤 */
  private readonly curl = new Float64Array(15);
  private readonly bend = new Float64Array(5);
  private readonly haze = new Float64Array(5);
  /** 보고 있는 두 현의 반올림과 길이의 평균 */
  private mist = 0;
  private long = 0;
  /** 지금 보는 길의 처음과 창이 넘지 못하는 두 끝, 축마다 끝점의 반올림 */
  private first = 0;
  private lo = 0;
  private hi = 0;
  private far: ArrayLike<number> = [];

  constructor(
    private readonly p: NcProgram,
    private readonly way: Float64Array,
    private readonly at: Float64Array,
    private readonly top: Float32Array,
    private readonly ends: Uint8Array,
    private readonly least: number,
  ) {}

  /** 자리 k에서 앞(side -1)이나 뒤(1)로 2^j쯤 떨어진 자리. 소수부는 긴 이동의 가운데를 자른 것 */
  private spot(k: number, j: number, side: -1 | 1): number {
    const { way, hold } = this;
    const d = 2 ** j;
    const t = way[k]! + side * d;
    if (side < 0 ? t <= way[this.lo]! : t >= way[this.hi]!) return side < 0 ? this.lo : this.hi;
    const h = (j + LOW) * 2 + (side > 0 ? 1 : 0);
    let q = Math.max(hold[h]!, this.first);
    while (way[q + 1]! <= t) q++;
    hold[h] = q;
    const span = way[q + 1]! - way[q]!;
    if (span > LONG * d) return q + (t - way[q]!) / span;
    if (side > 0) return way[q]! - way[k]! >= d / 2 ? q : q + 1;
    return way[k]! - way[q + 1]! >= d / 2 ? q + 1 : q;
  }

  /** 자리 a에서 b까지의 현 */
  private chord(n: number, a: number, b: number): void {
    const { dirs, lens } = this;
    const { points } = this.p.moves;
    const i = Math.floor(a) * 3;
    const j = Math.floor(b) * 3;
    const f = a - Math.floor(a);
    const g = b - Math.floor(b);
    let x = points[j]! - points[i]!;
    let y = points[j + 1]! - points[i + 1]!;
    let z = points[j + 2]! - points[i + 2]!;
    if (f) {
      x -= (points[i + 3]! - points[i]!) * f;
      y -= (points[i + 4]! - points[i + 1]!) * f;
      z -= (points[i + 5]! - points[i + 2]!) * f;
    }
    if (g) {
      x += (points[j + 3]! - points[j]!) * g;
      y += (points[j + 4]! - points[j + 1]!) * g;
      z += (points[j + 5]! - points[j + 2]!) * g;
    }
    const l = size(x, y, z);
    lens[n] = l;
    dirs[n * 3] = l && x / l;
    dirs[n * 3 + 1] = l && y / l;
    dirs[n * 3 + 2] = l && z / l;
  }

  /** 자리 a → k → b의 두 현이 이루는 각. 반올림(mist)과 길이의 평균(long)도 */
  private look(a: number, k: number, b: number): number {
    const { dirs, lens, far } = this;
    this.chord(6, a, k);
    this.chord(7, k, b);
    const x = dirs[21]! - dirs[18]!;
    const y = dirs[22]! - dirs[19]!;
    const z = dirs[23]! - dirs[20]!;
    const turn = size(x, y, z);
    const la = lens[6]!;
    const lb = lens[7]!;
    this.long = (la + lb) / 2;
    // 아주 잘게 나눠 되돌아온 두 점은 방향이 없고, 곧게 보이는 두 현은 어느 쪽으로든 반올림만큼 꺾여 있을 수 있다
    this.mist = !(la > 0 && lb > 0) ? Infinity : turn ? blur(far, x, y, z, la, lb) : 2 * size(far[0]!, far[1]!, far[2]!) * (1 / la + 1 / lb);
    return turn;
  }

  /** 자리 k의 창 2^j와 그 양옆의 창으로 굽음 다섯을 잰다 */
  private around(k: number, j: number): void {
    const { dirs, lens, curl, bend, haze, lo, hi } = this;
    let a = k;
    let b = k;
    for (let i = 0; i < 3; i++) {
      let c = a;
      let d = b;
      if (a > lo && (c = this.spot(k, j + i, -1)) >= a) c = Math.max(lo, Math.ceil(a) - 1);
      if (b < hi && (d = this.spot(k, j + i, 1)) <= b) d = Math.min(hi, Math.floor(b) + 1);
      this.chord(2 - i, c, a);
      this.chord(3 + i, b, d);
      a = c;
      b = d;
    }
    for (let i = 0; i < 5; i++) {
      const l = (lens[i]! + lens[i + 1]!) / 2;
      const o = i * 3;
      const has = lens[i]! > 0 && lens[i + 1]! > 0;
      const x = has ? (dirs[o + 3]! - dirs[o]!) / l : 0;
      const y = has ? (dirs[o + 4]! - dirs[o + 1]!) / l : 0;
      const z = has ? (dirs[o + 5]! - dirs[o + 2]!) / l : 0;
      curl[o] = x;
      curl[o + 1] = y;
      curl[o + 2] = z;
      bend[i] = size(x, y, z);
      haze[i] = bend[i] ? blur(this.far, x, y, z, lens[i]!, lens[i + 1]!) / l : 0;
    }
  }

  /** 굽음 i − j를 덜 굽은 쪽(2 − s)에서 더 굽은 쪽(2 + s)으로 잰 것 */
  private by(i: number, j: number, s: number): number {
    const { curl } = this;
    let sum = 0;
    for (let q = 0; q < 3; q++) sum += (curl[i * 3 + q]! - curl[j * 3 + q]!) * (curl[(2 + s) * 3 + q]! - curl[(2 - s) * 3 + q]!);
    return sum;
  }

  /**
   * 굽은 정도가 갑자기 바뀌는 자리의 굽은 쪽에 닿아 있는가: 뒤쪽이 굽었으면 3, 앞쪽이면 1, 아니면 2(그 자리의 굽음), 반올림에 가려 모르면 0.
   * most = 반올림을 모두 얹어도 그 자리가 이보다는 굽지 않았다
   */
  private side(most: number): 0 | 1 | 2 | 3 {
    const { curl, lens, bend, haze } = this;
    const over = most / bend[2]!;
    if (over < 1) {
      for (let q = 6; q < 9; q++) curl[q]! *= over;
      bend[2] = most;
    }
    const own = bend[2]!;
    const s = bend[3]! >= bend[1]! ? 1 : -1;
    if (bend[2 + s]! <= own) return 2;
    const all = this.by(2 + s, 2 - s, s);
    if (!(all > Math.max(0.5 * own, haze[1]! + haze[3]!) ** 2) || this.by(2, 2 - s, s) < 0.4 * all) return 2;
    // 그 너머에서 더 굽으면 고르게 굽어 가는 곡선이다. 반올림을 모두 얹어도 덜 굽어야 바뀌는 자리로 본다(둘레의 여러 자리 가운데 하나만 걸려도 그 둘레가 함께 묶인다)
    if (lens[s > 0 ? 5 : 0]! > 0) {
      const more = this.by(2 + 2 * s, 2 + s, s);
      const gap = this.by(2 + s, 2, s);
      if (more > 0.15 * gap) return 2;
      if (more + (haze[2 + s]! + haze[2 + 2 * s]!) * Math.sqrt(all) > 0.35 * gap) return 0;
    }
    return s > 0 ? 3 : 1;
  }

  /** 자리 k(창 2^j에서 도는 것이 드러났다)가 굽은 정도가 갑자기 바뀌는 데인가(side). 옆 창의 굽음이 반올림에 흔들리지 않는 가장 작은 창에서 본다 */
  private edge(k: number, j: number, most: number): 1 | 2 | 3 {
    const { curl, bend, haze, dirs } = this;
    for (let i = Math.max(-LOW, j - 2); i <= j; i++) {
      this.around(k, i);
      const near = bend[3]! >= bend[1]! ? 3 : 1;
      if (!(bend[near]! > STEADY * haze[near]!)) continue;
      const found = this.side(most);
      if (!found) continue;
      if (found === 2) return 2;
      // 굽은 쪽의 현이 그 안에서도 그만큼 굽었는가: 두 원호 사이의 곧은 선 가운데에서는 옆 창만 굽고 그 자리에 닿은 현은 곧다
      const s = near === 3 ? 1 : -1;
      const e = this.spot(k, i, s);
      if (Math.abs(e - k) <= 1) return near;
      let mid = this.spot(k, i - 1, s);
      if (Math.abs(mid - k) >= Math.abs(e - k)) mid = e - s;
      const turn = s > 0 ? this.look(k, mid, e) : this.look(e, mid, k);
      let sum = 0;
      for (let q = 0; q < 3; q++) sum += (dirs[21 + q]! - dirs[18 + q]!) * curl[near * 3 + q]!;
      return turn && sum + this.mist * bend[near]! > 0.9 * this.long * bend[near]! ** 2 ? near : 2;
    }
    return 2;
  }

  /** 자리 k의 앞뒤 이동의 평균. 창 2^j보다 훨씬 긴 이동은 곧은 선이라 line으로 센다 */
  private mean(k: number, j: number, line: number): number {
    const { way } = this;
    const l = way[k]! - way[k - 1]!;
    const m = way[k + 1]! - way[k]!;
    const most = LONG * 2 ** j;
    return ((l > most ? line : l) + (m > most ? line : m)) / 2;
  }

  /** 현 n과 n + 1이 놓인 평면 안에서 가장 모자란 축의 가속도(a가 없으면 가장 작은 축) */
  private pull(a: ArrayLike<number> | null, n: number): number {
    return a ? inwardOf(a, this.dirs, this.dirs, n * 3, n * 3 + 3) : this.least;
  }

  /** 반올림보다 더 꺾인 자리에서 귀를 가른다(ends) */
  private corners(end: number): void {
    const { way, ends, bend, first } = this;
    this.hold = this.holds[0];
    this.lo = first;
    this.hi = end;
    for (let k = first + 1; k < end; k++) {
      const one = this.look(k - 1, k, k + 1);
      const own = this.mist;
      // 2e-7 = 셈의 끝자리(곧은 선)
      if (!(one > Math.max(own, 2e-7))) continue;
      const small = Math.min(way[k]! - way[k - 1]!, way[k + 1]! - way[k]!);
      const low = (one - own) / this.long;
      ends[k] = 1;
      let high = Infinity;
      /** 견줄 앞 창의 각과 길이 */
      let was = one;
      let wide = 0;
      for (let j = level(2 * small); j < LEVELS - LOW - 2; j++) {
        wide ||= this.mean(k, j, small);
        const o = this.spot(k, j, -1);
        const e = this.spot(k, j, 1);
        const turn = this.look(o, k, e);
        const l = this.long;
        const whole = o === first && e === end;
        if (this.mist < Infinity) high = Math.min(high, (turn + this.mist) / l);
        // 조각의 길이가 들쭉날쭉하면 창이 두 배로 넓어지지 않는다: 넓어질 때까지 더 본다
        if (l >= 1.8 * wide || whole) {
          if (turn > CLEAR * this.mist) {
            if (turn > 1.35 * was && low < 1.5 * high) {
              this.around(k, j);
              if (one <= Math.max(bend[1]!, bend[2]!, bend[3]!) * this.mean(k, j, small) * 1.3 + own) ends[k] = 0;
            }
            break;
          }
          was = turn;
          wide = l;
        }
        if (whole) break;
      }
    }
  }

  /** wide = 이 길이 시작할 때의 PaceLog.widths 줄, far = 축마다 끝점의 반올림, a = 축마다의 가속(null = 축을 모름) */
  run(first: number, end: number, wide: number, far: ArrayLike<number>, a: ArrayLike<number> | null): void {
    const { p, way, at, top, ends, bend, least, lens } = this;
    const { kind } = p.moves;
    const pace = p.pace!;
    const w = pace.marks!.widths;
    this.first = first;
    this.far = far;
    this.corners(end);
    // 그다음 자리마다의 반지름. 창이 귀를 넘으면 곧은 선도 도는 것으로 보이므로 귀와 귀 사이에서만
    this.hold = this.holds[1];
    this.lo = this.hi = first;
    /** 앞 자리에서 이 자리까지의 이동이 앞 자리의 곡선에 든다 */
    let on = false;
    /** 굽은 정도가 바뀌는 자리인지 다시 볼 데까지의 길이 */
    let again = 0;
    for (let k = first + 1; k < end; k++) {
      while (wide + WIDTH_ROW < w.length && w[wide + WIDTH_ROW]! < k) wide += WIDTH_ROW;
      const before = kind[k - 1] === MOVE_RAPID;
      const after = kind[k] === MOVE_RAPID;
      const one = this.look(k - 1, k, k + 1);
      const own = this.mist;
      if (ends[k]) {
        const c = Math.sqrt(1 - (one * one) / 4);
        at[k] = Math.min(at[k]!, Math.min((Math.min(lens[6]!, lens[7]!) * c) / one, widthRadius(pace, wide, before, after, c, one / 2)) * this.pull(a, 6));
        this.lo = k;
        on = false;
        again = 0;
        continue;
      }
      if (this.hi <= k) for (this.hi = k + 1; this.hi < end && !ends[this.hi]; ) this.hi++;
      const past = one > Math.max(own, 2e-7);
      const l = way[k]! - way[k - 1]!;
      const m = way[k + 1]! - way[k]!;
      let bow = 0;
      let sure = 0;
      let most = Infinity;
      let pull = least;
      let near: 1 | 2 | 3 = 2;
      let free = false;
      let j = level(0.75 * (Math.max(l, m) > LONG * Math.min(l, m) ? Math.min(l, m) : Math.max(l, m)));
      for (; j < LEVELS - LOW - 2; j++) {
        const o = this.spot(k, j, -1);
        const e = this.spot(k, j, 1);
        const turn = this.look(o, k, e);
        // 반올림을 모두 얹어도 이보다 굽지 않았다: 곧은 선의 가운데는 창이 두 끝의 원호에 닿아야 도는 것이 보인다
        if (this.mist < Infinity) most = Math.min(most, (turn + this.mist) / this.long);
        // 그만큼 굽었어도 적힌 속도로 지난다(반올림보다 더 꺾인 자리는 폭이 묶을 수 있어 한 조각이 도는 각을 끝까지 잰다)
        free = least >= at[k]! * most;
        if (free && !past) break;
        if (turn > this.mist) {
          bow = turn / this.long;
          // 반올림을 모두 빼도 남는 굽음: 창보다 짧은 원호는 넓힐수록 묽어진다
          sure = Math.max(sure, (turn - this.mist) / this.long);
          pull = this.pull(a, 6);
        }
        if (turn > (past ? CLEAR : STEADY) * this.mist) {
          if (free || way[k]! < again) break;
          near = this.edge(k, j, most);
          if (near === 2) again = way[k]! + 2 ** (j - 2);
          else {
            bow = bend[near]!;
            pull = this.pull(a, near);
          }
          break;
        }
        if (o === this.lo && e === this.hi) break;
      }
      const was = on;
      on = false;
      if (!(bow > 0) || (free && !past)) continue;
      const r = 1 / (near === 2 ? Math.min(most, Math.max(bow, sure)) : Math.max(bow, sure));
      // 한 조각이 도는 각이 반올림 안이면 609차의 곧은 선처럼 폭을 보지 않는다
      const each = Math.min(1, this.mean(k, j, 0) / r) / 2;
      const tight = past && 2 * each > own ? widthRadius(pace, wide, before, after, Math.sqrt(1 - each * each), each) : Infinity;
      at[k] = Math.min(at[k]!, Math.min(r, tight) * pull);
      if (tight < r) continue;
      // 곡선의 한 조각은 두 끝보다 빨리 가지 않는다(펴진 조각이 아니라 곡선이다). 창보다 훨씬 긴 이동은 곧은 선이다
      const reach = LONG * 2 ** j;
      if (was && near !== 3 && l <= reach) top[k - 1] = Math.min(top[k - 1]!, Math.max(at[k - 1]!, at[k]!));
      on = near !== 1 && m <= reach;
    }
  }
}

/** 길이 l을 덮는 창의 번호 */
const level = (l: number): number => Math.max(-LOW, Math.min(LEVELS - LOW - 3, Math.ceil(Math.log2(l))));

/** 단위 벡터가 (p, q) 자리에서 양쪽으로 h만큼 도는 동안(c = cos h, s = sin h) 그 축 성분의 가장 큰 값 */
const reach = (p: number, q: number, c: number, s: number): number => (q * c <= p * s ? Math.sqrt(p * p + q * q) : p * c + q * s);

/**
 * 609차: X · Y · Z 낱말을 몇째 자리까지 적는 글인가(주석은 빼고). 뒤의 0을 떼고 적는 글이 많아 낱말 하나로는 모르고, 가장 긴 것이 그 글의 자릿수다.
 * 한두 낱말만 더 길게 적은 것(원점을 옮기는 줄의 긴 값)에 끌려가지 않게, 소수가 있는 낱말의 백에 하나는 넘는 것 가운데서 고른다
 */
function decimals(src: NcSource): number {
  const b = src.bytes;
  const seen = new Float64Array(16);
  let all = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i]!;
    if (c === 59) while (i + 1 < b.length && b[i + 1] !== 10 && b[i + 1] !== 13) i++;
    else if (c === 40) while (i + 1 < b.length && b[i + 1] !== 41 && b[i + 1] !== 10 && b[i + 1] !== 13) i++;
    else if ((c | 32) >= 120 && (c | 32) <= 122) {
      while (b[i + 1] === 32 || b[i + 1] === 43 || b[i + 1] === 45 || b[i + 1] === 61) i++;
      while (b[i + 1]! >= 48 && b[i + 1]! <= 57) i++;
      if (b[i + 1] !== 46) continue;
      const dot = ++i;
      while (b[i + 1]! >= 48 && b[i + 1]! <= 57) i++;
      seen[Math.min(15, i - dot)]!++;
      all++;
    }
  }
  for (let d = 15; d > 0; d--) if (seen[d]! * 100 > all) return d;
  return 0;
}

/**
 * 609차: 길이가 a와 b인 두 이동의 방향이 끝점의 반올림만으로 e 쪽으로 틀어질 수 있는 가장 큰 각(라디안). far = 축마다 끝점 하나가 어긋날 수 있는 거리.
 * 세 점이 저마다 far까지 어긋나므로 가운데 점은 두 끝을 이은 선에서 축마다 far의 두 배까지 벗어나고, e 쪽으로는 그 상자가 그쪽으로 닿는 만큼이다
 */
const blur = (far: ArrayLike<number>, x: number, y: number, z: number, a: number, b: number): number =>
  (2 * (Math.abs(x) * far[0]! + Math.abs(y) * far[1]! + Math.abs(z) * far[2]!) * (1 / a + 1 / b)) / size(x, y, z);

/** 적힌 속도(표시 단위/초). 모르면 0 */
function speedOf(p: NcProgram, i: number, len: number, joined: boolean): number {
  const m = p.moves;
  if (m.kind[i] === MOVE_RAPID) return p.stats.rapidFeed / 60;
  const f = m.feed[i]!;
  const fl = m.flags[i]!;
  if (f > 0) {
    if (!(fl & (FLAG_INVERSE_TIME | FLAG_PER_REV))) return f / 60;
    if (fl & FLAG_PER_REV && m.spindle[i]) return (f * Math.abs(m.spindle[i]!)) / 60;
  }
  // 역시간은 블록에 걸린 시간에서(마지막 조각에는 뒤의 휴지도 들어 있다)
  let sec = m.time[i]!;
  if (joined) sec = Math.min(sec, m.time[i - 1]!);
  if (f > 0 && fl & FLAG_INVERSE_TIME) sec = Math.min(sec, 60 / f);
  return sec > 0 ? len / sec : 0;
}

/** 가속도 a, 속도 v로 거리 d를 서서 출발해 서는 시간 */
const alone = (d: number, v: number, a: number): number => (d >= (v * v) / a ? d / v + v / a : 2 * Math.sqrt(d / a));

/** 늘어난 시간(p.pace.extra)을 이동 · 공구 · 합에 더한다(sign = -1이면 뺀다) */
function spread(p: NcProgram, sign: 1 | -1): void {
  const { moves: m, stats } = p;
  const { extra } = p.pace!;
  p.pace!.added = 0;
  const tools = new Map(p.tools.map((t) => [t.number, t]));
  let tool = tools.get(m.tool[0]!);
  for (let i = 0; i < m.count; i++) {
    const t = sign * extra[i]!;
    if (m.tool[i] !== tool?.number) tool = tools.get(m.tool[i]!);
    if (!t) continue;
    m.time[i]! += t;
    stats[m.kind[i] === MOVE_RAPID ? 'rapidTime' : 'feedTime'] += t;
    stats.time += t;
    if (tool) tool.time += t;
    if (sign > 0) p.pace!.added += t;
  }
}

/** 넣었던 것을 뺀다(길이를 고치기 앞에 — chain.ts) */
export function undoPace(p: NcProgram): void {
  if (!p.pace) return;
  spread(p, -1);
  p.pace.extra.fill(0);
}

/** 가속과 감속으로 늘어난 시간을 셈해 이동 · 공구 · 합에 더한다 */
export function applyPace(p: NcProgram): void {
  const pace = p.pace;
  const n = p.moves.count;
  if (!pace?.marks || !n) return;
  slowdowns(p, pace, pace.marks);
  spread(p, 1);
  pace.widths = widthTimes(p, pace.marks.widths);
}

/** 608차: 폭마다 그 폭으로 지난 시간(처음 쓰인 차례). 프로그램이 폭을 적지 않았으면 빈 목록 */
function widthTimes(p: NcProgram, w: readonly number[]): NcWidth[] {
  if (!w.length) return [];
  const all = new Map<string, NcWidth>();
  const { time, count } = p.moves;
  let k = -WIDTH_ROW;
  let cur: NcWidth | undefined;
  for (let i = 0; i < count; i++) {
    while (k + WIDTH_ROW < w.length && w[k + WIDTH_ROW]! <= i) {
      k += WIDTH_ROW;
      cur = undefined;
    }
    if (!cur) {
      const [line, dev, cut, rapid] = k < 0 ? [-1, -1, 0, 0] : [w[k + 1]!, w[k + 2]!, w[k + 3]!, w[k + 4]!];
      const key = `${dev} ${cut} ${rapid}`;
      cur = all.get(key);
      if (!cur) all.set(key, (cur = { line, dev, cut, rapid, time: 0 }));
    }
    cur.time += time[i]!;
  }
  return [...all.values()];
}

function slowdowns(p: NcProgram, pace: NcPace, log: PaceLog): void {
  const { moves: m, arcs, faces } = p;
  const pts = m.points;
  const n = m.count;
  const [ax, ay, az] = pace.accel;
  const a = pace.accel;
  const least = Math.min(ax, ay, az);
  /** 이동 앞(k = 이동 수면 끝)에서의 v², 이동 안에서의 v² 한도, 2 × 가속도 × 길이, 길이, 적힌 속도 */
  const at = new Float64Array(n + 1);
  const top = new Float32Array(n);
  const gain = new Float32Array(n);
  /** 자리까지의 길이 */
  const way = new Float64Array(n + 1);
  const said = new Float32Array(n);
  const bends = new Bends(p, way, at, top, new Uint8Array(n + 1), least);
  pace.left = 0;
  // 소수가 한 자리(인치는 두 자리)까지인 글은 손으로 적은 꼭 맞는 값이라 반올림이 없다
  const digits = decimals(p.source);
  const half = digits >= (p.units === 'inch' ? 3 : 2) ? 0.5 * 10 ** -digits : 0;

  /** 이동 i의 처음과 끝에서 가는 쪽, 앞 이동의 끝에서 가던 쪽 */
  const from = [0, 0, 0];
  const to = [0, 0, 0];
  const was = [0, 0, 0];
  let stop = 0;
  let wide = -WIDTH_ROW;
  let join = 0;
  let turn = 0;
  let dog = 0;
  let face = 0;
  let free = true;
  let bent = false;
  /** 축마다 끝점의 반올림(쌓은 좌표에서) */
  let far = [half, half, half];
  let grid = -GRID_ROW;
  /** 앞 이동의 방향을 끝점의 반올림이 얼마나 틀 수 있는지를 직선의 길이로(원호는 그만한 직선) */
  let sure = 0;
  /** 조금만(mild) 꺾인 직선이 이어진 첫 이동(-1 = 없음)과 그때의 폭 */
  let run = -1;
  let wideAt = wide;
  /** 그 구간의 좌표가 기계의 축을 따르는지 모르는가 */
  let wild = false;
  let edge = far;
  for (let i = 0; i < n; i++) {
    let halt = i === 0;
    while (stop < log.stops.length && log.stops[stop]! <= i) if (log.stops[stop++] === i) halt = true;
    while (wide + WIDTH_ROW < log.widths.length && log.widths[wide + WIDTH_ROW]! < i) wide += WIDTH_ROW;
    while (join < log.joined.length && log.joined[join]! + log.joined[join + 1]! <= i) join += 2;
    while (turn < log.turned.length && log.turned[turn]! + log.turned[turn + 1]! <= i) turn += 3;
    while (dog < log.dogs.length && log.dogs[dog]! + log.dogs[dog + 1]! <= i) dog += 2;
    while (faces && face + 1 < faces.move.length && faces.move[face + 1]! <= i) face++;
    let turned = false;
    while (grid + GRID_ROW < log.grids.length && log.grids[grid + GRID_ROW]! <= i) {
      grid += GRID_ROW;
      far = [1, 2, 3].map((k) => half * log.grids[grid + k]!);
      turned = true;
    }
    const joined = join < log.joined.length && log.joined[join]! < i;
    const wound = turn < log.turned.length && log.turned[turn]! <= i ? log.turned[turn + 2]! : -1;
    const side = faces ? faces.face[face]! : 0;
    const inDog = dog < log.dogs.length && log.dogs[dog]! <= i;
    if (inDog && log.dogs[dog] === i) halt = true;
    // 좌표가 기계의 축을 따르는지 모르면 어느 쪽으로든 가장 작은 축으로
    // 608차: 회전축만 돌려 세운 면은 적힌 좌표가 그대로 기계의 축이다(감지 않은 때 — 변환이 없다)
    const f = side > 0 ? faces!.list[side] : undefined;
    const any = wound >= 0 || (side !== 0 && (!f?.turn || !!f.frame));

    const o = i * 3;
    const g = m.arc[i]!;
    let l: number;
    let pull: number;
    let cap = Infinity;
    let own: number;
    if (m.kind[i] === MOVE_ARC && g >= 0) {
      const [u, v, w] = PLANE_AXES[arcs.plane[g]!] ?? PLANE_AXES[0]!;
      const [cu, cv] = [arcs.center[g * 3 + u]!, arcs.center[g * 3 + v]!];
      const [su, sv] = [pts[o + u]! - cu, pts[o + v]! - cv];
      const sweep = arcs.sweep[g]!;
      const r0 = Math.sqrt(su * su + sv * sv);
      const r1 = Math.hypot(pts[o + 3 + u]! - cu, pts[o + 3 + v]! - cv);
      const flat = ((r0 + r1) / 2) * Math.abs(sweep);
      const rise = pts[o + 3 + w]! - pts[o + w]!;
      l = Math.sqrt(flat * flat + rise * rise);
      const turnBy = Math.sign(sweep);
      const [cg, sg] = [flat / l, rise / l];
      const th = Math.atan2(sv, su);
      for (const [d, q] of [[from, th], [to, th + sweep]] as const) {
        d[u] = -Math.sin(q) * turnBy * cg;
        d[v] = Math.cos(q) * turnBy * cg;
        d[w] = sg;
      }
      const bow = Math.min(Math.PI / 2, Math.abs(sweep) / 2);
      const [c, s] = [Math.cos(bow), Math.sin(bow)];
      const mu = Math.abs(Math.cos(th + sweep / 2));
      const mv = Math.abs(Math.sin(th + sweep / 2));
      pull = any ? least : Math.min(a[u]! / (reach(mv, mu, c, s) * cg), a[v]! / (reach(mu, mv, c, s) * cg), a[w]! / Math.abs(sg));
      const inward = any ? least : Math.min(a[u]!, a[v]!);
      const r = Math.min(r0, r1) || (r0 + r1) / 2;
      cap = (inward * r) / (cg * cg);
      // 중심(I · J)의 반올림이 접선을 트는 각은 3 half ÷ r까지, 반지름(R)으로 적었으면 현의 방향과 현에서 접선까지의 각을 더한 것이다(반원 가까이는 I · J로 본다)
      own = (2 * r) / (bow < 1.4 ? Math.max(3, 1 / s + (1 + s) / c) : 3);
    } else {
      const dx = pts[o + 3]! - pts[o]!;
      const dy = pts[o + 4]! - pts[o + 1]!;
      const dz = pts[o + 5]! - pts[o + 2]!;
      own = l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      from[0] = to[0] = dx / l;
      from[1] = to[1] = dy / l;
      from[2] = to[2] = dz / l;
      pull = any ? least : l / Math.max(Math.abs(dx) / ax, Math.abs(dy) / ay, Math.abs(dz) / az);
    }

    const v = speedOf(p, i, l, joined);
    const skip = inDog || side < 0 || wound === 1 || !(v > 0) || !(l > 0);
    if (skip && !inDog && v > 0) pace.left++;
    way[i + 1] = way[i]! + l;
    said[i] = v;
    top[i] = Math.min(v * v, cap);
    gain[i] = skip ? Infinity : 2 * pull * l;

    // 앞 이동과 이 이동 사이
    let lim = halt ? 0 : Math.min(free ? Infinity : top[i - 1]!, skip ? Infinity : top[i]!);
    let curve = false;
    /** 반올림의 CLEAR배나 30도까지만 꺾인 두 직선: 앞뒤로 넓혀 본다(Bends) */
    let mild = false;
    if (lim > 0 && !free && !skip) {
      const [ex, ey, ez] = [from[0]! - was[0]!, from[1]! - was[1]!, from[2]! - was[2]!];
      const s = Math.sqrt(ex * ex + ey * ey + ez * ez) / 2;
      mild = !joined && m.kind[i] !== MOVE_ARC && m.kind[i - 1] !== MOVE_ARC;
      if (s > 1e-7) {
        const [tx, ty, tz] = [from[0]! + was[0]!, from[1]! + was[1]!, from[2]! + was[2]!];
        const c = Math.sqrt(tx * tx + ty * ty + tz * tz) / 2;
        curve = joined && m.kind[i] === MOVE_FEED && m.kind[i - 1] === MOVE_FEED && c * c - s * s > SMOOTH;
        const mist = blur(far, ex, ey, ez, own, sure) * (wound >= 0 ? Math.sqrt(3) : 1);
        mild &&= 2 * s <= mist || (2 * s <= Math.max(GENTLE, CLEAR * mist) && c > 0.5);
        if (c < 1e-7) lim = 0;
        else if (!mild && (joined || 2 * s > mist)) {
          const room = (Math.min(l, way[i]! - way[i - 1]!) / 2) * (c / s);
          const r = curve ? room : Math.min(room, widthRadius(pace, wide, m.kind[i - 1] === MOVE_RAPID, m.kind[i] === MOVE_RAPID, c, s));
          lim = Math.min(lim, r * (any ? least : inwardOf(a, was, from)));
        }
      }
    }
    at[i] = lim;
    if (run >= 0 && (!mild || turned || any !== wild)) {
      bends.run(run, i, wideAt, edge, wild ? null : a);
      run = -1;
    }
    if (mild && run < 0) [run, wideAt, wild, edge] = [i - 1, wide, any, wound < 0 ? far : far.map((v) => v * Math.sqrt(3))];
    sure = own;
    // 곡선의 가운데 조각은 두 끝보다 빨리 가지 않는다(펴진 조각이 아니라 곡선이다)
    if (curve && bent) top[i - 1] = Math.min(top[i - 1]!, Math.max(at[i - 1]!, lim));
    bent = curve;
    free = skip;
    for (let k = 0; k < 3; k++) was[k] = to[k]!;
  }
  at[n] = 0;
  if (run >= 0) bends.run(run, n, wideAt, edge, wild ? null : a);

  for (let i = n - 1; i >= 0; i--) at[i] = Math.min(at[i]!, at[i + 1]! + gain[i]!);
  for (let i = 0; i < n; i++) {
    if (gain[i] === Infinity) continue;
    at[i + 1] = Math.min(at[i + 1]!, at[i]! + gain[i]!);
    const l = way[i + 1]! - way[i]!;
    const per = l / gain[i]!;
    const v0 = Math.sqrt(at[i]!);
    const v1 = Math.sqrt(at[i + 1]!);
    const peak = (at[i]! + at[i + 1]! + gain[i]!) / 2;
    const v = Math.sqrt(Math.min(peak, top[i]!));
    // 닿은 속도 v로 줄곧 간 것보다 느린 만큼 + v가 적힌 속도보다 느린 만큼
    const t = (peak >= top[i]! ? (((v - v0) ** 2 + (v - v1) ** 2) * per) / v : (2 * v - v0 - v1) * 2 * per - l / v) + (l / v - l / said[i]!);
    pace.extra[i] = Math.max(0, t);
  }

  for (let d = 0; d < log.dogs.length; d += 2) {
    const [first, count] = [log.dogs[d]!, Math.min(log.dogs[d + 1]!, n - log.dogs[d]!)];
    const v = p.stats.rapidFeed / 60;
    let slow = 0;
    let far = 0;
    for (let k = 0; k < 3; k++) {
      const way = Math.abs(pts[(first + count) * 3 + k]! - pts[first * 3 + k]!);
      far = Math.max(far, way);
      if (way > 0) slow = Math.max(slow, alone(way, v, a[k]!));
    }
    // 조각마다 가장 긴 축이 간 만큼 나눈다
    for (let i = first; i < first + count && far > 0; i++) {
      const part = Math.max(Math.abs(pts[i * 3 + 3]! - pts[i * 3]!), Math.abs(pts[i * 3 + 4]! - pts[i * 3 + 1]!), Math.abs(pts[i * 3 + 5]! - pts[i * 3 + 2]!));
      pace.extra[i] = Math.max(0, ((slow - far / v) * part) / far);
    }
  }
}
