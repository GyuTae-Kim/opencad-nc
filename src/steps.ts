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

/** 고정 사이클이 간 점: 급속 · 이송 · 머무름(초) · 기계 끝의 높이(프로그램의 좌표로 적을 수 없음) */
export const HOLE_RAPID = 0;
export const HOLE_FEED = 1;
export const HOLE_DWELL = 2;
export const HOLE_HIGH = 3;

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
  /** 고정 사이클로 구멍을 낸 블록 → [코드, 갈래, x, y, z, 갈래, x, y, z, …](프로그램의 좌표) */
  holes: Map<number, number[]>;
  frames: NcStepFrame[];
  /** 돈 차례대로의 [줄, 코드]: G는 열 배, M은 100000을, 바꾼 공구는 1000000을, 머무름(밀리초)은 2000000000을 더함 */
  codes: Uint32Array;
  /** 펼칠 수 없는 까닭과 그 줄(처음 나온 것) */
  fault: { text: string; line: number } | null;
}
export const CODE_M = 100_000;
export const CODE_T = 1_000_000;
export const CODE_DWELL = 2_000_000_000;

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
    return { count: this.line.n, line: this.line.done(), depth: this.depth.done(), flags: this.flags.done(), motion: this.motion.done(), move: this.move.done(), words: this.words, holes: this.holes, frames: this.frames, codes: this.codes.done(), fault: this.fault };
  }
}
