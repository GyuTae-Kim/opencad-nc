/**
 * 627차: 해석기가 실제로 돈 블록의 차례 — 프로그램 펼치기(src/unfold.ts)가 이것을 따라 새 글을 짓는다. GcodeOptions.steps일 때만 적는다(보통 열기에서는 메모리를 쓰지 않는다).
 *
 * 되풀이와 갈래, 부프로그램은 해석기가 이미 풀어 돌린다. 글을 다시 풀어 보는 대신 돈 차례를 그대로 받으면, 그림과 펼친 글이 다른 길로 갈 수 없다.
 * 일의 양: 돈 블록의 수(되풀이한 만큼).
 */
export const STEP_CTRL = 1; // 갈래 · 되풀이 · 돌아오기
export const STEP_SET = 2; // 변수에 값만 넣음
export const STEP_CYCLE = 4; // 고정 사이클이 켜진 채 들어옴
export const STEP_INC = 8; // G91인 채 들어옴
// 628차: Sinumerik과 Heidenhain
export const STEP_CALL = 16; // 부프로그램 · 표지 · 다른 프로그램을 부름
export const STEP_BACK = 32; // 부른 데로 돌아감(RET · LBL 0) · 프로그램의 머리
export const STEP_LOOP = 64; // 구간 되풀이(REPEAT 표지 · CALL LBL REP)
export const STEP_FAST = 128; // 급속(FMAX)으로 적은 블록

/** 고정 사이클이 간 점: 급속 · 이송 · 머무름(초) · 기계 끝의 높이(프로그램의 좌표로 적을 수 없음) */
export const HOLE_RAPID = 0;
export const HOLE_FEED = 1;
export const HOLE_DWELL = 2;
export const HOLE_HIGH = 3;
/** 628차: 뒤의 이송이 이 빠르기다(프로그램의 이송과 다를 수 있을 때) */
export const HOLE_F = 4;
/** 628차: 사이클을 부를 때 있던 자리(모르는 축은 NaN) */
export const HOLE_FROM = 5;

/** 629차: 선반 사이클이 간 길의 갈래: 급속 · 이송 · 원호(G2 · G3) · 나사(주축과 맞물림) */
export const TURN_RAPID = 0;
export const TURN_FEED = 1;
export const TURN_CW = 2;
export const TURN_CCW = 3;
export const TURN_THREAD = 4;
/** 632차: 머무름(X 자리에 초) */
export const TURN_DWELL = 5;
export interface NcTurnStep {
  /** A 체계로 바꿔 읽은 코드(G71이면 710, 단순 사이클 G90 · G92 · G94면 900 · 920 · 940). 0 = G70이 끝나고 시작점으로 돌아오는 길뿐 */
  code: number;
  /** 사이클을 부른 자리(프로그램의 X · Z). 적은 적이 없으면 null */
  from: [number, number] | null;
  /** X에 적은 값 1이 반지름으로 몇인가(지름 프로그램이면 0.5) */
  wide: number;
  /** 여섯씩 [그 길이 든 줄, 갈래, X, Z, 원호의 I · 나사의 리드, 원호의 K](X는 프로그램에 적는 값, I · K는 시작점에서 가운데까지) */
  path: number[];
  /** 631차: Sinumerik — path의 하나마다 셋씩 [적은 F(없으면 0), 켜고 끄는 보정(40 · 41 · 42, 없으면 0), 나사의 시작 각] */
  more?: number[];
  /** 631차: Sinumerik — 이름과, 사이클 앞에 켜져 있던 F(적은 적이 없으면 0) */
  name?: string;
  feed?: number;
}

/** 628차: 펼칠 수 있는 구멍 사이클(Heidenhain). 나머지는 주축과 맞물리거나(탭 · 202 정밀 보링 · 241) 옆으로 깎는다 */
export const HEI_DRILLS: ReadonlySet<number> = new Set([1, 200, 201, 203, 205, 240]);

/** 켜진 틀이 바뀐 자리 */
export interface NcStepFrame {
  step: number;
  /** 회전 · 거울 · 배율(affine.ts의 차례), 없으면 null */
  xf: number[] | null;
  /** 프로그램의 원점이 놓인 화면 좌표(G92 · G52까지)와 그 가운데 G52의 몫 */
  off: [number, number, number];
  g52: [number, number, number];
  /** 적은 값 1이 화면에서 몇인가(inch와 mm를 바꿔 적은 프로그램) */
  scale: number;
}
export interface NcSteps {
  count: number;
  line: Uint32Array;
  /** 부프로그램의 깊이(주 프로그램 0) */
  depth: Uint8Array;
  flags: Uint8Array;
  /** 들어올 때의 G0 ~ G3 */
  motion: Uint8Array;
  /** 그 블록 앞까지의 이동 수 */
  move: Uint32Array;
  /** 식을 셈해 읽은 블록 → 낱말의 차례대로 [글자, 값, …](글자는 A = 0, 모서리의 R과 C는 26을 더함. 빈 변수는 NaN). 줄 머리의 N은 들지 않는다 */
  words: Map<number, number[]>;
  /** 628차: Sinumerik — 식이 있던 자리와 그 값 [처음, 끝, 값, …](줄의 글자. 값이 NaN이면 변수에 넣는 글이라 뺀다) */
  cuts: Map<number, number[]>;
  /** 628차: Heidenhain — 블록의 글에 나오는 차례대로의 Q의 값(왼쪽에 적은 것은 빼고) */
  asked: Map<number, number[]>;
  /** 628차: 넣은 적이 없는데 읽은 변수 → 처음 읽은 줄 */
  unset: Map<string, number>;
  /** 628차: 프로그램이 쓰는 변수 → 처음 닿은 줄, 그때 값을 넣었는가, 넣은 적이 있는가 */
  uses: Map<string, { line: number; first: boolean; sets: boolean }>;
  /** 628차: 틀이 켜진 동안 블록이 끝난 자리(틀을 거친 좌표) */
  ends: Map<number, [number, number, number]>;
  /** 634차: Heidenhain — CC가 놓은 극(틀을 거친 좌표) */
  poles: Map<number, [number, number, number]>;
  /** 634차: Sinumerik — 사이클(CYCLE95 · 72)이 부른 윤곽이 든 줄 [처음, 끝](끝까지 듦), 부른 이름(표지로 적었으면 빈 글), 사이클 */
  contours: Map<string, [from: number, to: number, name: string, cycle: string]>;
  /** 650차: Sinumerik — 주도 주축을 고른 블록 → SETMS(n)의 n(식이면 셈한 값), 번호 없는 SETMS는 0(기계가 정한 주축) */
  mains: Map<number, number>;
  /** 고정 사이클로 구멍을 낸 블록 → [코드, 갈래, x, y, z, 갈래, x, y, z, …](프로그램의 좌표) */
  holes: Map<number, number[]>;
  /** 629차: 선반 사이클(G70 ~ G76 · G90 · G92 · G94)의 블록 */
  turns: Map<number, NcTurnStep>;
  /** 628차: 극좌표(G16)로 적은 블록 → [평면의 첫 축, 둘째 축, 떠난 자리 x, y, z, 가는 자리 x, y, z, …](프로그램의 직교 좌표. 되풀이하는 사이클이면 가는 자리가 여럿) */
  polar: Map<number, number[]>;
  frames: NcStepFrame[];
  /** 돈 차례대로의 [줄, 코드]: G는 열 배, M은 100000을, 바꾼 공구는 1000000을, 머무름(밀리초)은 2000000000을 더함 */
  codes: Uint32Array;
  /** 펼칠 수 없는 까닭과 그 줄(처음 나온 것) */
  fault: { text: string; line: number } | null;
}
export const CODE_M = 100_000;
export const CODE_T = 1_000_000;
export const CODE_DWELL = 2_000_000_000;
/** 628차: 수가 아닌 말(FFWON · CYCL DEF 32.1 T0.02)의 지문 */
const CODE_WORD = 3_100_000_000;
export function wordCode(t: string): number {
  let n = 7;
  for (let i = 0; i < t.length; i++) n = (Math.imul(n, 31) + t.charCodeAt(i)) >>> 0;
  return CODE_WORD + (n % 1_000_000_000);
}

export const NO_VALUE = (n: string): string => `값을 넣지 않은 변수 ${n}을(를) 읽습니다. 기계에서 넣는 값이면 앱이 알 수 없습니다.`;
export const SYSTEM = (n: string): string => `기계의 상태를 읽거나 바꾸는 변수 ${n}을(를) 씁니다. 돌릴 때마다 달라질 수 있어 펼치지 않습니다.`;
export const BAD_BLOCK = '읽지 못한 블록입니다.';
export const NOT_FOUND = (n: string): string => `부프로그램 ${n}을(를) 이 파일에서 찾지 못했습니다. 다른 파일이면 함께 여십시오.`;
export const ENDLESS = '끝나지 않는 되풀이라 어디까지 펼칠지 정할 수 없습니다.';
export const POCKET = '포켓 사이클이 부프로그램을 윤곽으로 부릅니다. 펼치지 않습니다.';

/** 넘치면 두 배로 늘리는 배열 */
class Grow<A extends Uint8Array | Uint32Array> {
  n = 0;
  constructor(public a: A) {}
  push(v: number): void {
    if (this.n === this.a.length) {
      const b = new (this.a.constructor as new (n: number) => A)(this.a.length * 2);
      b.set(this.a);
      this.a = b;
    }
    this.a[this.n++] = v;
  }
  done(): A {
    return this.a.slice(0, this.n) as A;
  }
}

export class StepLog {
  private readonly line = new Grow(new Uint32Array(1024));
  private readonly depth = new Grow(new Uint8Array(1024));
  private readonly flags = new Grow(new Uint8Array(1024));
  private readonly motion = new Grow(new Uint8Array(1024));
  private readonly move = new Grow(new Uint32Array(1024));
  private readonly codes = new Grow(new Uint32Array(1024));
  private readonly words: NcSteps['words'] = new Map();
  private readonly holes: NcSteps['holes'] = new Map();
  private readonly polar: NcSteps['polar'] = new Map();
  private readonly turns: NcSteps['turns'] = new Map();
  private readonly cuts: NcSteps['cuts'] = new Map();
  private readonly asked: NcSteps['asked'] = new Map();
  private readonly unset: NcSteps['unset'] = new Map();
  private readonly uses: NcSteps['uses'] = new Map();
  private readonly ends: NcSteps['ends'] = new Map();
  private readonly poles: NcSteps['poles'] = new Map();
  private readonly contours: NcSteps['contours'] = new Map();
  private readonly mains: NcSteps['mains'] = new Map();
  private readonly frames: NcStepFrame[] = [];
  private xf: ArrayLike<number> | null = null;
  /** 이 블록이 낸 구멍의 점(고정 사이클 안에서만) */
  hole: number[] | null = null;
  fault: NcSteps['fault'] = null;

  begin(line: number, depth: number, flags: number, motion: number, move: number): void {
    this.line.push(line);
    this.depth.push(Math.min(255, depth));
    this.flags.push(flags);
    this.motion.push(motion);
    this.move.push(move);
  }
  flag(bit: number): void {
    this.flags.a[this.line.n - 1]! |= bit;
  }
  bad(text: string, line: number): void {
    this.fault ??= { text, line };
  }
  read(w: number[]): void {
    if (w.length) this.words.set(this.line.n - 1, w);
  }
  code(line: number, v: number): void {
    this.codes.push(line);
    this.codes.push(v);
  }
  /** 구멍 하나를 내기 시작한다(한 블록이 여럿을 낼 수 있다) */
  drill(code: number): number[] {
    const k = this.line.n - 1;
    let l = this.holes.get(k);
    if (!l) this.holes.set(k, (l = [code]));
    return (this.hole = l);
  }
  /** 선반 사이클의 블록이다 */
  turn(code: number, from: NcTurnStep['from'], wide: number): void {
    this.turns.set(this.line.n - 1, { code, from, wide, path: [] });
  }
  /** 선반 사이클이 간 길 하나 */
  trace(line: number, kind: number, x: number, z: number, i: number, k: number): void {
    const at = this.line.n - 1;
    let t = this.turns.get(at);
    if (!t) this.turns.set(at, (t = { code: 0, from: null, wide: 1, path: [] }));
    t.path.push(line, kind, x, z, i, k);
  }
  /** 631차: Sinumerik의 선반 사이클 */
  lathe(name: string, from: NcTurnStep['from'], wide: number, feed: number): void {
    this.turns.set(this.line.n - 1, { code: Number(name.slice(5)) * 10, from, wide, path: [], more: [], name, feed });
  }
  step(line: number, kind: number, x: number, z: number, i: number, k: number, feed: number, comp: number, angle: number): void {
    const t = this.turns.get(this.line.n - 1);
    t?.path.push(line, kind, x, z, i, k);
    t?.more?.push(feed, comp, angle);
  }
  /** 식 하나(줄의 글자 [from, to)) */
  cut(from: number, to: number, v: number): void {
    const k = this.line.n - 1;
    const l = this.cuts.get(k);
    if (l) l.push(from, to, v);
    else this.cuts.set(k, [from, to, v]);
  }
  ask(l: number[]): void {
    if (l.length) this.asked.set(this.line.n - 1, l);
  }
  /** 변수에 닿음 */
  use(name: string, sets: boolean, line: number, known = true): void {
    const had = this.uses.get(name);
    if (had) had.sets ||= sets;
    else this.uses.set(name, { line, first: sets, sets });
    if (!sets && !known && !this.unset.has(name)) this.unset.set(name, line);
  }
  end(at: readonly number[]): void {
    // 사이클까지 도는 블록이면 사이클 앞의 자리다
    const k = this.line.n - 1;
    if (!this.ends.has(k)) this.ends.set(k, [at[0]!, at[1]!, at[2]!]);
  }
  pole(at: readonly number[]): void {
    this.poles.set(this.line.n - 1, [at[0]!, at[1]!, at[2]!]);
  }
  contour(from: number, to: number, name: string, cycle: string): void {
    this.contours.set(`${from} ${to} ${cycle}`, [from, to, name, cycle]);
  }
  main(n: number): void {
    this.mains.set(this.line.n - 1, n);
  }
  word(line: number, t: string): void {
    this.code(line, wordCode(t));
  }
  /** 극좌표가 가리키는 자리(되풀이마다 한 번) */
  point(a0: number, a1: number, from: readonly number[], to: readonly number[]): void {
    const k = this.line.n - 1;
    const l = this.polar.get(k) ?? [a0, a1, ...from];
    l.push(to[0]!, to[1]!, to[2]!);
    this.polar.set(k, l);
  }
  /** 고정 사이클의 머무름 */
  wait(sec: number): void {
    this.hole?.push(HOLE_DWELL, sec, 0, 0);
  }
  /** 켜진 틀이 달라졌으면 적는다 */
  frame(xf: ArrayLike<number> | null, off: ArrayLike<number>, g52: ArrayLike<number>, scale: number): void {
    const was = this.frames[this.frames.length - 1];
    if (was && xf === this.xf && was.scale === scale && [0, 1, 2].every((a) => was.off[a] === off[a] && was.g52[a] === g52[a])) return;
    this.xf = xf;
    this.frames.push({ step: this.line.n - 1, xf: xf && Array.from(xf), off: [off[0]!, off[1]!, off[2]!], g52: [g52[0]!, g52[1]!, g52[2]!], scale });
  }
  done(): NcSteps {
    return { count: this.line.n, line: this.line.done(), depth: this.depth.done(), flags: this.flags.done(), motion: this.motion.done(), move: this.move.done(), words: this.words, cuts: this.cuts, asked: this.asked, unset: this.unset, uses: this.uses, ends: this.ends, poles: this.poles, contours: this.contours, mains: this.mains, holes: this.holes, turns: this.turns, polar: this.polar, frames: this.frames, codes: this.codes.done(), fault: this.fault };
  }
}
