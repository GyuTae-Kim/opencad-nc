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
 * 그런 자리가 이어지면 넓게 본다(bends) — 곡선을 아주 잘게 나눈 길은 한 자리씩 보면 곧은 선과 가를 수 없지만, 여러 조각을 모아 보면 도는 것이 드러나므로 그 반지름으로 묶는다.
 * 610차: 반올림의 열두 배까지 꺾인 자리도 함께 넓게 본다 — 매끈한 곡선의 한 자리면 그 자리만 본 각에 반올림이 얹혀 반지름이 절반까지 작아지고, 그런 자리 하나가 앞뒤까지 늦춘다.
 *
 * 일의 양: 이동 수에 비례(세 번 훑음). 조금만 꺾인 자리가 이어지면 자리마다 이은 수의 로그만큼 더 본다. 메모리는 셈하는 동안 이동마다 25바이트, 남는 것은 4바이트(extra).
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
function inwardOf(a: ArrayLike<number>, was: ArrayLike<number>, from: ArrayLike<number>): number {
  const s = size(from[0]! - was[0]!, from[1]! - was[1]!, from[2]! - was[2]!);
  const c = size(from[0]! + was[0]!, from[1]! + was[1]!, from[2]! + was[2]!);
  let least = Infinity;
  for (let k = 0; k < 3; k++) least = Math.min(least, a[k]! / size((from[k]! - was[k]!) / s, (from[k]! + was[k]!) / c, 0));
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

/**
 * 609차: 반올림의 CLEAR배까지만 꺾인 직선 이동 first … end − 1. 자리마다 앞뒤로 같은 수씩(2, 4, 8 …) 모아 두 현이 이루는 각이 반올림보다 커지면 도는 길이고, 그 반지름(짧은 현 ÷ 각)으로 지나는 속도를 묶는다.
 * 끝까지 넓혀도 드러나지 않으면 곧은 선이다. 반올림의 STEADY배를 넘을 때까지 넓혀 반지름이 반올림에 흔들리지 않게 한다.
 * 610차: 반올림보다 더 꺾인 자리는 그 자리의 각을 믿되(귀), 매끈한 곡선의 한 자리면 넓게 본 반지름을 쓴다. 한 자리의 각은 반올림이 얹혀 두 배까지 크게 보인다. 곡선은 둘을 모두 채운다:
 * - 창을 두 배로 넓히면 각도 커진다. 한 자리에서 꺾인 귀는 넓혀도 그대로다(반올림이 가장 나쁘게 얹혀도 귀는 1.3배까지, 고르게 굽은 곡선은 1.375배부터).
 * - 그 자리의 각이, 넓게 본 반지름으로 한 조각이 도는 각에 반올림을 더한 것을 넘지 않는다.
 */
function bends(p: NcProgram, first: number, end: number, wide: number, far: ArrayLike<number>, a: ArrayLike<number> | null, least: number, at: Float64Array, ends: Uint8Array): void {
  const { points: pts, kind } = p.moves;
  const w = p.pace!.marks!.widths;
  const u = [0, 0, 0];
  const v = [0, 0, 0];
  let la = 0;
  let lb = 0;
  let mist = 0;
  /** 자리 k의 앞뒤로 이동 m개씩을 모은 두 현이 이루는 각 */
  const look = (k: number, m: number): number => {
    const [o, q, e] = [(k - m) * 3, k * 3, (k + m) * 3];
    la = size(pts[q]! - pts[o]!, pts[q + 1]! - pts[o + 1]!, pts[q + 2]! - pts[o + 2]!);
    lb = size(pts[e]! - pts[q]!, pts[e + 1]! - pts[q + 1]!, pts[e + 2]! - pts[q + 2]!);
    for (let j = 0; j < 3; j++) {
      u[j] = (pts[q + j]! - pts[o + j]!) / la;
      v[j] = (pts[e + j]! - pts[q + j]!) / lb;
    }
    const [x, y, z] = [v[0]! - u[0]!, v[1]! - u[1]!, v[2]! - u[2]!];
    const turn = size(x, y, z);
    mist = turn ? blur(far, x, y, z, la, lb) : 0;
    return turn;
  };
  // 먼저 반올림보다 더 꺾인 자리
  for (let k = first + 1; k < end; k++) {
    while (wide + WIDTH_ROW < w.length && w[wide + WIDTH_ROW]! < k) wide += WIDTH_ROW;
    const one = look(k, 1);
    const own = mist;
    // 2e-7 = 셈의 끝자리(곧은 선)
    if (!(one > Math.max(own, 2e-7))) continue;
    const mid = (la + lb) / 2;
    const pull = a ? inwardOf(a, u, v) : least;
    const width = (s: number): number => widthRadius(p.pace!, wide, kind[k - 1] === MOVE_RAPID, kind[k] === MOVE_RAPID, Math.sqrt(1 - s * s), s);
    let lim = Math.min((Math.min(la, lb) * Math.sqrt(1 - (one * one) / 4)) / one, width(one / 2)) * pull;
    ends[k] = 1;
    let was = one;
    for (let m = 2; m <= Math.min(k - first, end - k); m *= 2) {
      const turn = look(k, m);
      const r = Math.min(la, lb) / turn;
      if (turn > CLEAR * mist) {
        if (turn > 1.35 * was && one <= (mid / r) * (1 + 1 / CLEAR) + own) {
          // 한 조각이 도는 각이 반올림 안이면 609차의 곧은 선처럼 폭을 보지 않는다
          lim = Math.min(r, mid / r > own ? width(mid / r / 2) : Infinity) * pull;
          ends[k] = 0;
        }
        break;
      }
      was = turn;
    }
    at[k] = Math.min(at[k]!, lim);
  }
  // 그다음 반올림 안에서 꺾인 자리: 창이 귀를 넘으면 곧은 선도 도는 것으로 보이므로 귀와 귀 사이에서만
  let from = first;
  let to = first;
  for (let k = first + 1; k < end; k++) {
    if (ends[k]) from = k;
    if (to <= k) for (to = k + 1; to < end && !ends[to]; ) to++;
    if (!(look(k, 1) <= Math.max(mist, 2e-7))) continue;
    let r = Infinity;
    for (let m = 1; m < Math.min(k - from, to - k); ) {
      m = Math.min(m * 2, k - from, to - k);
      const turn = look(k, m);
      if (turn > mist) r = (Math.min(la, lb) / turn) * (a ? inwardOf(a, u, v) : least);
      if (turn > STEADY * mist) break;
    }
    at[k] = Math.min(at[k]!, r);
  }
}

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
  /** bends가 귀로 본 자리 */
  const ends = new Uint8Array(n + 1);
  const top = new Float32Array(n);
  const gain = new Float32Array(n);
  const len = new Float32Array(n);
  const said = new Float32Array(n);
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
    len[i] = l;
    said[i] = v;
    top[i] = Math.min(v * v, cap);
    gain[i] = skip ? Infinity : 2 * pull * l;

    // 앞 이동과 이 이동 사이
    let lim = halt ? 0 : Math.min(free ? Infinity : top[i - 1]!, skip ? Infinity : top[i]!);
    let curve = false;
    /** 반올림의 CLEAR배까지만 꺾인 두 직선: 앞뒤로 넓혀 본다(bends) */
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
        mild &&= 2 * s <= mist || (2 * s <= CLEAR * mist && c > 0.5);
        if (c < 1e-7) lim = 0;
        else if (!mild && (joined || 2 * s > mist)) {
          const room = (Math.min(l, len[i - 1]!) / 2) * (c / s);
          const r = curve ? room : Math.min(room, widthRadius(pace, wide, m.kind[i - 1] === MOVE_RAPID, m.kind[i] === MOVE_RAPID, c, s));
          lim = Math.min(lim, r * (any ? least : inwardOf(a, was, from)));
        }
      }
    }
    at[i] = lim;
    if (run >= 0 && (!mild || turned || any !== wild)) {
      bends(p, run, i, wideAt, edge, wild ? null : a, least, at, ends);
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
  if (run >= 0) bends(p, run, n, wideAt, edge, wild ? null : a, least, at, ends);

  for (let i = n - 1; i >= 0; i--) at[i] = Math.min(at[i]!, at[i + 1]! + gain[i]!);
  for (let i = 0; i < n; i++) {
    if (gain[i] === Infinity) continue;
    at[i + 1] = Math.min(at[i + 1]!, at[i]! + gain[i]!);
    const l = len[i]!;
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
