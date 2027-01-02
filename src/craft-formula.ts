/**
 * 661차: 치수표의 칸에 적는 식 — 다른 열의 이름과 수, 더하기 · 빼기 · 곱하기 · 나누기 · 괄호(순수 셈). 한 줄(규격)의 칸을 모두 값으로 바꾼다. 화면은 src/app/craft-sizes-ui.ts다.
 *
 * - **식이 읽히지 않으면 값을 내지 않는다.** 없는 이름, 빈 칸을 부른 것, 서로 물고 도는 것, 0으로 나눈 것은 까닭을 준다. 뜻이 둘로 읽히는 것도 고르지 않는다:
 *   열의 이름이 「W」와 「W-1」인데 `W-1`이라고 적은 것, 1과 2분의 1인지 1 빼기 0.5인지 모르는 `1-1/2`(인치에서는 흔히 1.5다. 띄어 쓴 `1 - 1/2`은 빼기로 읽는다).
 * - 이름은 대소문자와 전각, 띄어쓰기의 수만 다르면 같은 이름이다. 이름의 뒤에는 연산이나 닫는 괄호, 끝만 올 수 있다(「폭」이 있다고 `폭2`를 읽지 않는다).
 * - 부른 열의 값은 반올림하지 않은 것이다. 상자에 넣을 값만 소수 여섯째 자리에서 반올림한다(지은 글은 셋째나 넷째 자리까지 적는다).
 */
import { cellIn, colKey, type CellFault, type SizeCol } from './craft-sizes';

/** shape 읽을 수 없는 식, name 없는 이름, vague 이름이 둘로 읽힘, mixed 1-1/2, loop 물고 돎, zero 0으로 나눔, ask-empty · ask-bad · ask-text 부른 열이 비었음 · 읽히지 않음 · 수의 열이 아님 */
export type FormulaFault = 'shape' | 'name' | 'vague' | 'mixed' | 'loop' | 'zero' | 'ask-empty' | 'ask-bad' | 'ask-text';
/** by = 식이면 그 식, name = 까닭에 나오는 이름 */
export type Cell = { ok: true; text: string; by?: string } | { ok: false; fault: CellFault | FormulaFault; name?: string };
type Bad = { fault: FormulaFault; name?: string };

/** what: 수, 열의 번호, 연산이나 괄호 */
type Token = ({ what: 'num'; v: number; whole: boolean } | { what: 'col'; k: number } | { what: 'op'; c: string }) & { from: number; to: number };
const spaced = (t: string): string => t.normalize('NFKC').replace(/[\u2212\u2013\u2012]/g, '-').replace(/\s+/g, ' ').trim();
const MOST = 500;
const OPS = '+-*/×÷)';

/** 이름의 길이가 다른 둘이 함께 맞으면 고르지 않는다. 일의 양: 글자 수 × 열 수 */
function tokens(s: string, names: readonly string[]): Token[] | Bad {
  const out: Token[] = [];
  const low = s.toLowerCase();
  let i = 0;
  /** 값이 와야 하는 자리인가 */
  let want = true;
  /** 열린 괄호의 수 */
  let depth = 0;
  const ends = (k: number): boolean => ((j) => j >= s.length || OPS.includes(s[j]!))(s[k] === ' ' ? k + 1 : k);
  while (i < s.length) {
    if (s[i] === ' ') {
      i++;
      continue;
    }
    const c = s[i]!;
    const from = i;
    if (!want) {
      if (!OPS.includes(c) || (c === ')' && !depth--)) return { fault: 'shape' };
      out.push({ what: 'op', c: c === '×' ? '*' : c === '÷' ? '/' : c, from, to: ++i });
      want = c !== ')';
      continue;
    }
    const num = /^(?:\d+\.?\d*|\.\d+)/.exec(s.slice(i, i + 40))?.[0] ?? '';
    const hits = names.flatMap((n, k) => (n && low.startsWith(n, i) && ends(i + n.length) ? [{ k, to: i + n.length }] : []));
    if (num && ends(i + num.length)) hits.push({ k: -1, to: i + num.length });
    if (hits.length > 1) return { fault: 'vague', name: s.slice(i, hits.reduce((q, h) => Math.max(q, h.to), 0)) };
    const [hit] = hits;
    if (hit) {
      out.push(hit.k < 0 ? { what: 'num', v: Number(num), whole: /^\d+$/.test(num), from, to: hit.to } : { what: 'col', k: hit.k, from, to: hit.to });
      i = hit.to;
      want = false;
    } else if (c === '(' || c === '-' || c === '+') {
      depth += +(c === '(');
      out.push({ what: 'op', c: c === '(' ? c : `${c}1`, from, to: ++i });
    } else {
      let to = i;
      while (to < s.length && !OPS.includes(s[to]!) && s[to] !== '(') to++;
      const name = s.slice(i, to).trim();
      return /\p{L}/u.test(name) ? { fault: 'name', name } : { fault: 'shape' };
    }
  }
  return want || depth ? { fault: 'shape' } : out;
}
/** 1-1/2처럼 정수 빼기 분수를 붙여 적었나 */
const mixed = (l: readonly Token[]): boolean =>
  l.some((t, k) => {
    const [a, b, c, d] = [l[k + 1], l[k + 2], l[k + 3], l[k + 4]];
    const before = l[k - 1];
    return t.what === 'num' && t.whole && a?.what === 'op' && a.c === '-' && b?.what === 'num' && b.whole && c?.what === 'op' && c.c === '/' && d?.what === 'num' && d.whole && t.to === a.from && a.to === b.from && !(before?.what === 'op' && '*/'.includes(before.c));
  });

/** 식을 셈한다(값과 연산이 번갈아 있고 괄호가 맞는 것만 온다). 곱하기와 나누기가 먼저, 같은 것끼리는 왼쪽부터 */
function solve(l: readonly Token[], col: (k: number) => number): number {
  let i = 0;
  const op = (c: string): boolean => ((t) => (t?.what === 'op' && c.includes(t.c) ? !!++i : false))(l[i]);
  const last = (): string => (l[i - 1] as { c: string }).c;
  const atom = (): number => {
    let sign = 1;
    while (op('-1 +1')) if (last() === '-1') sign = -sign;
    if (op('(')) {
      const v = sum();
      i++;
      return sign * v;
    }
    const t = l[i++] as Exclude<Token, { what: 'op' }>;
    return sign * (t.what === 'num' ? t.v : col(t.k));
  };
  const product = (): number => {
    let v = atom();
    while (op('*/')) {
      if (last() === '*') v *= atom();
      else {
        const by = atom();
        if (!by) throw ZERO;
        v /= by;
      }
    }
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (op('+-')) v += last() === '+' ? product() : -product();
    return v;
  };
  return sum();
}
const ZERO: Bad = { fault: 'zero' };

const namesOf = (cols: readonly Pick<SizeCol, 'name'>[]): string[] => cols.map((c) => colKey(spaced(c.name)));
/** 식으로 적은 칸이면 그 글(앞의 =는 떼고), 수나 읽지 않을 것이면 null */
function formula(cell: string): string | null {
  const s = spaced(cell);
  const own = s.startsWith('=') ? s.slice(1).trim() : s;
  return own && own.length <= MOST ? own : null;
}

/** 한 줄의 칸을 모두 값으로. number = 그 열의 칸이 수를 받는가. 일의 양: 칸마다 글자 수 × 열 수 */
export function rowIn(cells: readonly string[], cols: readonly SizeCol[], number: (k: number) => boolean, inch: boolean): Cell[] {
  const names = namesOf(cols);
  const out: (Cell | undefined)[] = [];
  /** 반올림하지 않은 값 */
  const exact: number[] = [];
  const open: number[] = [];
  const loop = new Set<number>();
  const visit = (k: number): Cell => {
    const was = out[k];
    if (was) return was;
    const plain = cellIn(cells[k] ?? '', number(k), inch);
    const bad = (b: Bad): Cell => ({ ok: false, ...b });
    const own = plain.ok || plain.fault !== 'word' ? null : formula(cells[k]!);
    let got: Cell = plain;
    if (plain.ok && number(k)) exact[k] = Number(plain.text);
    if (own) {
      const l = tokens(own, names);
      // 연산도 열의 이름도 없는 글은 식이 아니라 수가 아닌 것이다
      if (!Array.isArray(l)) got = l.fault === 'vague' || /[-+*/×÷()=]/.test(spaced(cells[k]!)) ? bad(l) : plain;
      else if (mixed(l)) got = bad({ fault: 'mixed' });
      else {
        open.push(k);
        try {
          const v = solve(l, (j) => {
            const name = cols[j]!.name;
            if (!number(j)) throw { fault: 'ask-text', name } satisfies Bad;
            const at = open.indexOf(j);
            if (at >= 0) {
              for (const q of open.slice(at)) loop.add(q);
              throw { fault: 'loop' } satisfies Bad;
            }
            const q = visit(j);
            if (!q.ok) throw { fault: loop.has(k) ? 'loop' : q.fault === 'empty' ? 'ask-empty' : 'ask-bad', name } satisfies Bad;
            return exact[j]!;
          });
          exact[k] = v;
          got = Number.isFinite(v) ? { ok: true, text: String(Number(v.toFixed(6)) + 0), by: own } : bad({ fault: 'shape' });
        } catch (e) {
          if (!(e as Bad).fault) throw e;
          got = bad((e as Bad).fault === 'loop' ? { fault: 'loop' } : (e as Bad));
        }
        open.pop();
      }
    }
    return (out[k] = got);
  };
  return cols.map((_, k) => visit(k));
}

/** k번 열의 이름을 to로 바꿀 때, 그 이름을 부르던 칸의 글. 부르지 않거나 식으로 읽히지 않으면 그대로다 */
export function renamed(cell: string, cols: readonly SizeCol[], k: number, to: string): string {
  const own = formula(cell);
  const l = own === null || /^[-+]?[\d.,]+$/.test(own) ? null : tokens(own, namesOf(cols));
  if (!Array.isArray(l) || !l.some((t) => t.what === 'col' && t.k === k)) return cell;
  let [out, at] = ['', 0];
  for (const t of l) {
    if (t.what !== 'col' || t.k !== k) continue;
    out += own!.slice(at, t.from) + to;
    at = t.to;
  }
  return out + own!.slice(at);
}
