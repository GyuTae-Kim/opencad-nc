/**
 * NC 식 계산기 두 가지.
 *
 * - G-code(Fanuc 매크로 B·LinuxCNC 꼴): 대괄호 묶음 `[ ]`, 변수 `#1`·`#[식]`·`#<이름>`, 낱말 연산자
 *   (MOD, EQ NE GT GE LT LE, AND OR XOR), `**`, 함수 `SIN[..]`(각도는 도), `ATAN[a]/[b]`.
 *   글은 대문자로 바꾸고 공백을 뺀 뒤 넘긴다(주석 제외).
 * - MPR(woodWOP 변수 식): 소괄호, 이름 변수, `+ - * / ^`, 비교(`= <> < > <= >=`), AND OR NOT,
 *   `IF 조건 THEN 값 ELSE 값`, 함수 SIN·COS·TAN·ARCSIN·ARCCOS·ARCTAN·SQRT·ABS 등(각도는 도).
 *
 * 두 쪽 모두 값은 number, 참·거짓은 1·0이다. 모르는 변수는 undefined(빈 값)로 돌려 부르는 쪽이 정한다.
 */
import { maxOf, minOf } from './arrays';

const DEG = Math.PI / 180;

/** 도 단위 삼각·수 함수(두 문법 공용) */
const FUNCS: Record<string, (x: number) => number> = {
  SIN: (x) => Math.sin(x * DEG),
  COS: (x) => Math.cos(x * DEG),
  TAN: (x) => Math.tan(x * DEG),
  ASIN: (x) => Math.asin(x) / DEG,
  ACOS: (x) => Math.acos(x) / DEG,
  ATAN: (x) => Math.atan(x) / DEG,
  ARCSIN: (x) => Math.asin(x) / DEG,
  ARCCOS: (x) => Math.acos(x) / DEG,
  ARCTAN: (x) => Math.atan(x) / DEG,
  SQRT: Math.sqrt,
  SQR: Math.sqrt,
  ABS: Math.abs,
  EXP: Math.exp,
  LN: Math.log,
  LOG: Math.log10,
  LOG10: Math.log10,
  ROUND: (x) => Math.sign(x) * Math.round(Math.abs(x)),
  FIX: Math.floor,
  FUP: Math.ceil,
  INT: Math.trunc,
  TRUNC: Math.trunc,
  FLOOR: Math.floor,
  CEIL: Math.ceil,
  FRAC: (x) => x - Math.trunc(x),
  SGN: Math.sign,
  SIGN: Math.sign,
  SQ: (x) => x * x,
  NEG: (x) => -x,
};

/**
 * 522차: Heidenhain 식 함수(TNC 410 사용 설명서 10.8절 232~233쪽 — `Q22 = SQRT 25`·`Q44 = SIN 45`·`Q4 = ABS Q22`처럼 괄호 없이 쓴다).
 * SGN은 같은 쪽대로 0 이상이면 1
 */
export const TNC_FUNCS = new Map<string, (x: number) => number>(
  ['SQ', 'SQRT', 'SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'LN', 'LOG', 'EXP', 'NEG', 'INT', 'ABS', 'FRAC'].map((k) => [k, FUNCS[k]!] as const),
).set('SGN', (x) => (x < 0 ? -1 : 1));

export class ExprError extends Error {}

/**
 * 53차: 식 겹침 한도 — 괄호·함수 인수·변수 참조(G-code는 부호도)가 이보다 깊게 겹치면 ExprError(읽을 수 없는 블록·계산할 수 없는 식으로 알림).
 * 셈은 겹칠 때마다 함수를 다시 불러 겹침이 1천 겹쯤이면 호출 쌓기가 넘쳐(RangeError) 파일을 통째로 열지 못했다(퍼징에서 찾음).
 * 실제 프로그램의 식은 몇 겹이라 200겹이면 넉넉하고, 한 겹이 함수 여덟 개 안팎이라 브라우저 워커의 쌓기 안에 든다
 */
export const EXPR_DEPTH_MAX = 200;
export const EXPR_TOO_DEEP = `식이 ${EXPR_DEPTH_MAX}겹보다 깊게 겹침`;

/**
 * 판재 파일(MPR·PGI·KDT XML) 값의 크기 한도(10⁷ — 판 크기·좌표·지름 mm). WangShi 식 값은 전부터 이 한도였고(wangs.ts),
 * 53차에 글자 그대로 쓴 수와 MPR 값에도 같게 했다 — 1e308 같은 값이 화면 좌표(32비트 실수)에서 무한이 되었다(퍼징에서 찾음).
 * MPR 구멍 개수 AN은 파일 전체 구멍 한도(mpr.ts HOLE_MAX)가 따로 막아 이 한도를 쓰지 않는다
 */
export const PANEL_VALUE_MAX = 1e7;
export const PANEL_TOO_BIG = '값이 너무 큼(판재 값 한도 넘음)';

// ───────────────────────── G-code 식 ─────────────────────────

/** G-code 변수 참조: 번호 또는 이름(#<name>) */
export type GVarRef = number | string;

export interface GExprEnv {
  /** 변수 값(빈 변수는 undefined) */
  get(ref: GVarRef): number | undefined;
  /** 변수가 있는지(EXISTS[#…] — 없으면 get으로 본다). get과 달리 읽기 경고를 내지 않는다 */
  has?(ref: GVarRef): boolean;
  /**
   * Fanuc 매크로 B의 FIX·FUP(Fanuc·ISO·Haas): FIX = 소수 버림(0 쪽, FIX[-1.2] = -1), FUP = 소수 올림(0에서 먼 쪽, FUP[-1.2] = -2).
   * 없거나 false면 LinuxCNC처럼 FIX = floor, FUP = ceil
   */
  readonly fanucRounding?: boolean;
  /** 570차: LinuxCNC — 이어진 `**`를 왼쪽부터 */
  readonly linuxcnc?: boolean;
}

/** Fanuc FIX·FUP(음수도 절댓값 기준) */
const FANUC_ROUND: Record<string, (x: number) => number> = {
  FIX: Math.trunc,
  FUP: (x) => Math.sign(x) * Math.ceil(Math.abs(x)),
};

/**
 * G-code 식을 읽는다. s는 대문자·공백 없는 글, pos부터 읽어 [값, 다음 위치]를 돌려준다.
 * 빈 변수(#0·정의 안 된 변수)는 산술에서 0으로 본다. 단일 변수 값 그대로면 undefined를 돌려줄 수 있다(낱말 생략용).
 */
export class GExpr {
  /** 53차: 지금 겹침(unary·varRef에 들어갈 때 하나씩 — 괄호·함수 인수는 unary에서 다시 들어온다, EXPR_DEPTH_MAX) */
  private depth = 0;

  constructor(
    private s: string,
    public pos: number,
    private env: GExprEnv,
  ) {}

  /** 한 겹 들어간다(넘으면 ExprError — 나올 때는 finally에서 depth--) */
  private enter(): void {
    if (++this.depth > EXPR_DEPTH_MAX) {
      this.depth--;
      throw new ExprError(EXPR_TOO_DEEP);
    }
  }

  private eat(t: string): boolean {
    if (this.s.startsWith(t, this.pos)) {
      this.pos += t.length;
      return true;
    }
    return false;
  }

  /** 전체 식(논리 연산까지) */
  expr(): number {
    let v = this.compare();
    for (;;) {
      const op = this.eat('AND') ? 1 : this.eat('OR') ? 2 : this.eat('XOR') ? 3 : 0;
      if (!op) return v;
      // 569차: 앞이 거짓이어도 뒤를 읽는다 — 전에는 AND 앞이 거짓이면 뒤 조건을 읽지 않고 남겨 `IF [[거짓] AND [조건]]`이 「읽을 수 없는 블록 — ] 없음」이었다
      v = this.logic(op, v, this.compare());
    }
  }

  /**
   * AND(1)·OR(2)·XOR(3). 569차: Fanuc 계열은 32비트 이진수의 비트마다 셈한다(MachMotion 「Macro B Reference Guide」 3.2절 — `12 AND 10` = 8).
   * 비교 결과(1·0)끼리는 참·거짓 셈과 같은 값이고, LinuxCNC는 전처럼 0이 아니면 참
   */
  private logic(op: number, a: number, b: number): number {
    if (this.env.fanucRounding && Number.isFinite(a) && Number.isFinite(b)) return op === 1 ? a & b : op === 2 ? a | b : a ^ b;
    const x = a !== 0;
    const y = b !== 0;
    return (op === 1 ? x && y : op === 2 ? x || y : x !== y) ? 1 : 0;
  }

  /** 569차: 마지막으로 읽은 빈 매크로 변수의 글 자리([처음, 끝)) */
  private vacS = -1;
  private vacE = -1;
  /** 569차: p부터 지금 자리까지가 빈 변수(#0 포함) 하나뿐인가 — Fanuc 계열만. 시스템 변수(#1000~)는 앱이 모를 뿐 빈 값이 아니다 */
  vacant(p: number): boolean {
    return !!this.env.fanucRounding && this.vacS === p && this.vacE === this.pos;
  }

  private compare(): number {
    const p = this.pos;
    let v = this.additive();
    let va = this.vacant(p);
    for (;;) {
      const op = this.s.slice(this.pos, this.pos + 2);
      if (op === 'EQ' || op === 'NE' || op === 'GT' || op === 'GE' || op === 'LT' || op === 'LE') {
        // GOTO·GE 낱말과 겹치지 않게: 뒤에 식이 와야 한다
        const c = this.s[this.pos + 2];
        if (c === undefined || c === ']') return v;
        this.pos += 2;
        const q = this.pos;
        const b = this.additive();
        const e = Math.abs(v - b) < 1e-9;
        // 569차: Fanuc 매크로 B는 EQ·NE에서만 빈 값과 0을 가른다(#1 = 0이면 `#1 EQ #0`은 거짓 — 설명서 표, 검색 요지). 크고 작음은 빈 값 = 0
        const same = e && va === this.vacant(q);
        va = false;
        v = (op === 'EQ' ? same : op === 'NE' ? !same : op === 'GT' ? v > b : op === 'GE' ? v >= b || e : op === 'LT' ? v < b : v <= b || e) ? 1 : 0;
      } else return v;
    }
  }

  private additive(): number {
    let v = this.multiplicative();
    for (;;) {
      if (this.eat('+')) v += this.multiplicative();
      else if (this.eat('-')) v -= this.multiplicative();
      else return v;
    }
  }

  private multiplicative(): number {
    let v = this.power();
    for (;;) {
      if (this.eat('*')) v *= this.power();
      else if (this.eat('/')) {
        const b = this.power();
        v = b === 0 ? NaN : v / b;
      } else if (this.eat('MOD')) {
        const b = this.power();
        v = b === 0 ? NaN : v - Math.floor(v / b) * b;
      } else return v;
    }
  }

  /**
   * a ** b ** c = a ** (b ** c)(오른쪽부터). 53차: 되부름 대신 값을 모아 오른쪽부터 — 같은 차례로 읽고 같은 값(긴 ** 사슬도 쌓기를 넘지 않음).
   * 570차: LinuxCNC는 왼쪽부터(설명서 「Binary Operators」 — 같은 무리의 셈이 이어지면 왼쪽 것을 먼저) — 전에는 `[2 ** 3 ** 2]`가 64가 아니라 512
   */
  private power(): number {
    const v = this.unaryNum();
    if (!this.s.startsWith('**', this.pos)) return v;
    const vs = [v];
    while (this.eat('**')) vs.push(this.unaryNum());
    if (this.env.linuxcnc) return vs.reduce((x, y) => Math.pow(x, y));
    let r = vs[vs.length - 1]!;
    for (let k = vs.length - 2; k >= 0; k--) r = Math.pow(vs[k]!, r);
    return r;
  }

  private unaryNum(): number {
    return this.unary() ?? 0;
  }

  /**
   * 낱말 값 하나(이항 연산 없이): 수, #변수, [식], 함수[식], 부호.
   * 빈 변수 하나면 undefined.
   */
  unary(): number | undefined {
    this.enter();
    try {
      return this.unaryIn();
    } finally {
      this.depth--;
    }
  }

  private unaryIn(): number | undefined {
    if (this.eat('-')) {
      const v = this.unary();
      return v === undefined ? undefined : -v;
    }
    if (this.eat('+')) return this.unary();
    const c = this.s[this.pos];
    if (c === undefined) throw new ExprError('식이 끝났다');
    if (c === '[') {
      this.pos++;
      const v = this.expr();
      if (!this.eat(']')) throw new ExprError('] 없음');
      return v;
    }
    if (c === '#') {
      const p = this.pos++;
      const ref = this.varRef();
      const v = this.env.get(ref);
      if (v === undefined && typeof ref === 'number' && ref < 1000) {
        this.vacS = p;
        this.vacE = this.pos;
      }
      return v;
    }
    if ((c >= '0' && c <= '9') || c === '.') return this.number();
    // 함수
    const m = /^[A-Z][A-Z0-9]*/.exec(this.s.slice(this.pos, this.pos + 8));
    if (m) {
      const name = m[0];
      for (let k = name.length; k >= 2; k--) {
        const f = name.slice(0, k);
        if (f === 'EXISTS' && this.s[this.pos + k] === '[') {
          this.pos += k + 1;
          let v = 0;
          if (this.eat('#')) {
            const ref = this.varRef();
            v = (this.env.has ? this.env.has(ref) : this.env.get(ref) !== undefined) ? 1 : 0;
          }
          if (!this.eat(']')) throw new ExprError('] 없음');
          return v;
        }
        const fn = (this.env.fanucRounding && FANUC_ROUND[f]) || FUNCS[f];
        if (fn && this.s[this.pos + k] === '[') {
          this.pos += k + 1;
          const a = this.expr();
          if (!this.eat(']')) throw new ExprError('] 없음');
          // ATAN[y]/[x]
          if ((f === 'ATAN' || f === 'ARCTAN') && this.s.startsWith('/[', this.pos)) {
            this.pos += 2;
            const b = this.expr();
            if (!this.eat(']')) throw new ExprError('] 없음');
            return Math.atan2(a, b) / DEG;
          }
          return fn(a);
        }
      }
    }
    throw new ExprError(`알 수 없는 식 '${this.s.slice(this.pos, this.pos + 8)}'`);
  }

  /** # 뒤의 변수 참조 */
  varRef(): GVarRef {
    this.enter();
    try {
      return this.varRefIn();
    } finally {
      this.depth--;
    }
  }

  private varRefIn(): GVarRef {
    const c = this.s[this.pos];
    if (c === '<') {
      const e = this.s.indexOf('>', this.pos);
      if (e < 0) throw new ExprError('> 없음');
      const name = this.s.slice(this.pos + 1, e).toLowerCase();
      this.pos = e + 1;
      return name;
    }
    if (c === '[') {
      this.pos++;
      const v = this.expr();
      if (!this.eat(']')) throw new ExprError('] 없음');
      return Math.round(v);
    }
    if (c === '#') {
      this.pos++;
      return Math.round(this.env.get(this.varRef()) ?? 0);
    }
    if (c !== undefined && c >= '0' && c <= '9') return Math.round(this.number());
    throw new ExprError('변수 번호 없음');
  }

  number(): number {
    const m = /^[0-9]*\.?[0-9]*/.exec(this.s.slice(this.pos, this.pos + 40));
    const t = m ? m[0] : '';
    if (!t || t === '.') throw new ExprError('수가 아님');
    this.pos += t.length;
    return parseFloat(t);
  }
}

// ───────────────────────── MPR(woodWOP) 식 ─────────────────────────

export interface MprExprEnv {
  /** 이름 변수 값(없으면 undefined) */
  get(name: string): number | undefined;
  /** 522차: 괄호 없이 바로 뒤 값 하나에 쓰는 함수(Heidenhain `SIN 45`·`SQRT Q1`) */
  prefix?: ReadonlyMap<string, (x: number) => number>;
}

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

function tokenizeMpr(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const n = s.length;
  while (i < n) {
    const c = s[i]!;
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    if ((c >= '0' && c <= '9') || (c === '.' && /[0-9]/.test(s[i + 1] ?? ''))) {
      const m = /^(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/.exec(s.slice(i))!;
      out.push({ t: 'num', v: parseFloat(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      const m = /^[A-Za-z_$][A-Za-z0-9_$.]*/.exec(s.slice(i))!;
      out.push({ t: 'id', v: m[0] });
      i += m[0].length;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>' || two === '==' || two === '!=' || two === '**') {
      out.push({ t: 'op', v: two === '**' ? '^' : two === '!=' ? '<>' : two === '==' ? '=' : two });
      i += 2;
      continue;
    }
    if ('+-*/^()=<>,%;'.includes(c)) {
      // 함수 인수 구분은 , 또는 ;
      out.push({ t: 'op', v: c === ';' ? ',' : c });
      i++;
      continue;
    }
    throw new ExprError(`알 수 없는 글자 '${c}'`);
  }
  return out;
}

const KW = new Set(['AND', 'OR', 'NOT', 'IF', 'THEN', 'ELSE', 'MOD', 'XOR']);

/** MPR 식을 계산한다. 계산할 수 없으면 ExprError */
export function evalMprExpr(src: string, env: MprExprEnv): number {
  const toks = tokenizeMpr(src);
  let p = 0;
  // 53차: 겹침(expr에 들어갈 때 하나씩 — 괄호·함수 인수·IF 갈래가 모두 expr로 들어온다. NOT·부호·^ 사슬은 되부르지 않고 돈다)
  let depth = 0;
  const peekKw = (k: string): boolean => {
    const t = toks[p];
    return !!t && t.t === 'id' && t.v.toUpperCase() === k;
  };
  const peekOp = (o: string): boolean => {
    const t = toks[p];
    return !!t && t.t === 'op' && t.v === o;
  };
  const expr = (): number => {
    if (++depth > EXPR_DEPTH_MAX) throw new ExprError(EXPR_TOO_DEEP);
    try {
      return exprIn();
    } finally {
      depth--;
    }
  };
  const exprIn = (): number => {
    if (peekKw('IF')) {
      p++;
      const c = orE();
      if (!peekKw('THEN')) throw new ExprError('THEN 없음');
      p++;
      const a = expr();
      let b = 0;
      if (peekKw('ELSE')) {
        p++;
        b = expr();
      }
      return c !== 0 ? a : b;
    }
    return orE();
  };
  const orE = (): number => {
    let v = andE();
    for (;;) {
      if (peekKw('OR')) {
        p++;
        const b = andE();
        v = v !== 0 || b !== 0 ? 1 : 0;
      } else if (peekKw('XOR')) {
        p++;
        const b = andE();
        v = (v !== 0) !== (b !== 0) ? 1 : 0;
      } else return v;
    }
  };
  const andE = (): number => {
    let v = notE();
    while (peekKw('AND')) {
      p++;
      const b = notE();
      v = v !== 0 && b !== 0 ? 1 : 0;
    }
    return v;
  };
  const notE = (): number => {
    // NOT NOT … x: 뒤집기 수만큼(되부르지 않고 — 같은 값)
    let n = 0;
    while (peekKw('NOT')) {
      p++;
      n++;
    }
    let v = cmp();
    for (let k = 0; k < n; k++) v = v === 0 ? 1 : 0;
    return v;
  };
  const cmp = (): number => {
    const v = add();
    const t = toks[p];
    if (t && t.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(t.v)) {
      p++;
      const b = add();
      const e = Math.abs(v - b) < 1e-9;
      switch (t.v) {
        case '=':
          return e ? 1 : 0;
        case '<>':
          return e ? 0 : 1;
        case '<':
          return v < b && !e ? 1 : 0;
        case '>':
          return v > b && !e ? 1 : 0;
        case '<=':
          return v <= b || e ? 1 : 0;
        default:
          return v >= b || e ? 1 : 0;
      }
    }
    return v;
  };
  const add = (): number => {
    let v = mul();
    for (;;) {
      if (peekOp('+')) {
        p++;
        v += mul();
      } else if (peekOp('-')) {
        p++;
        v -= mul();
      } else return v;
    }
  };
  const mul = (): number => {
    let v = pow();
    for (;;) {
      if (peekOp('*')) {
        p++;
        v *= pow();
      } else if (peekOp('/')) {
        p++;
        const b = pow();
        if (b === 0) throw new ExprError('0으로 나눔');
        v /= b;
      } else if (peekOp('%') || peekKw('MOD')) {
        p++;
        const b = pow();
        if (b === 0) throw new ExprError('0으로 나눔');
        v = v - Math.floor(v / b) * b;
      } else return v;
    }
  };
  // a ^ b ^ c = a ^ (b ^ c): 값을 모아 오른쪽부터(되부르지 않고 — 같은 차례로 읽고 같은 값)
  const pow = (): number => {
    const v = unary();
    if (!peekOp('^')) return v;
    const vs = [v];
    while (peekOp('^')) {
      p++;
      vs.push(unary());
    }
    let r = vs[vs.length - 1]!;
    for (let k = vs.length - 2; k >= 0; k--) r = Math.pow(vs[k]!, r);
    return r;
  };
  // 부호 사슬: - 수만큼 뒤집는다(되부르지 않고 — 같은 값)
  const unary = (): number => {
    let neg = false;
    for (;;) {
      if (peekOp('-')) neg = !neg;
      else if (!peekOp('+')) break;
      p++;
    }
    const v = primary();
    return neg ? -v : v;
  };
  const primary = (): number => {
    const t = toks[p++];
    if (!t) throw new ExprError('식이 끝났다');
    if (t.t === 'num') return t.v;
    if (t.t === 'op') {
      if (t.v === '(') {
        const v = expr();
        if (!peekOp(')')) throw new ExprError(') 없음');
        p++;
        return v;
      }
      throw new ExprError(`'${t.v}' 자리가 아님`);
    }
    const name = t.v;
    const up = name.toUpperCase();
    const pre = env.prefix?.get(up);
    if (pre) {
      // 잇따른 함수(SIN ABS Q1)도 되불러 읽으므로 겹침으로 센다
      if (++depth > EXPR_DEPTH_MAX) throw new ExprError(EXPR_TOO_DEEP);
      const v = pre(unary());
      depth--;
      return v;
    }
    if (peekOp('(')) {
      p++;
      const args: number[] = [];
      if (!peekOp(')')) {
        args.push(expr());
        while (peekOp(',')) {
          p++;
          args.push(expr());
        }
      }
      if (!peekOp(')')) throw new ExprError(') 없음');
      p++;
      if ((up === 'ATAN2' || up === 'ARCTAN2') && args.length === 2) return Math.atan2(args[0]!, args[1]!) / DEG;
      if ((up === 'ATAN' || up === 'ARCTAN') && args.length === 2) return Math.atan2(args[0]!, args[1]!) / DEG;
      // 390차: 인자 수는 프로그램 글이 정한다 — 펼침 인자(Safari 65,536개 한도)로 넘기지 않음
      if (up === 'MIN' && args.length) return minOf(args);
      if (up === 'MAX' && args.length) return maxOf(args);
      if (up === 'POW' && args.length === 2) return Math.pow(args[0]!, args[1]!);
      if (up === 'MOD' && args.length === 2) return args[1] ? args[0]! - Math.floor(args[0]! / args[1]!) * args[1]! : NaN;
      if (up === 'IF' && args.length === 3) return args[0] !== 0 ? args[1]! : args[2]!;
      const f = FUNCS[up];
      if (f && args.length === 1) return f(args[0]!);
      throw new ExprError(`알 수 없는 함수 ${name}`);
    }
    if (KW.has(up)) throw new ExprError(`'${name}' 자리가 아님`);
    const v = env.get(name);
    if (v !== undefined) return v;
    if (up === 'PI') return Math.PI;
    if (up === 'TRUE') return 1;
    if (up === 'FALSE') return 0;
    throw new ExprError(`모르는 변수 ${name}`);
  };
  const v = expr();
  if (p < toks.length) throw new ExprError(`남은 글 '${toks.slice(p).map((t) => String(t.v)).join(' ')}'`);
  return v;
}
