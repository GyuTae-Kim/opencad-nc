/**
 * 621차: 줄 고치기의 찾아 바꾸기 — 줄 하나에서 바꿀 자리를 찾고 바꾼 글을 짓는다(순수 셈 — 화면은 src/app/replace-ui.ts, 줄을 얹는 것은 src/edit.ts setLines).
 *
 * - **낱말로 찾기**가 기본이다: `X1`은 `X10` · `X1.5` · `X1.`과 다른 낱말이다(소수점 없는 수는 기계에 따라 1/1000이다). 붙여 쓴 `G1X1Y2`의 `X1`은 찾는다.
 *   글자 하나와 정수는 앞자리 0을 같은 것으로 본다(`G1` = `G01`, `M6` = `M06`). 글자 하나(`X`)는 그 주소를 모두 찾는다.
 * - 낱말이 달라 뺀 것은 버리지 않고 세어 돌려준다(near): 무엇을 놓쳤는지 화면에서 알 수 있어야 한다.
 * - 주석 안은 따로 고를 때만 바꾼다. 무엇이 주석인지는 해석기와 같다: 괄호(짝을 맞춤)와 `;` 뒤. Sinumerik의 괄호는 인수라 `;`만이고 따옴표 안의 `;`는 글이다. Heidenhain은 `;`만.
 *
 * 일의 양: 줄마다 글자 수에 비례한다.
 */
import type { NcDialect } from './model';

export interface ReplaceAsk {
  find: string;
  to: string;
  /** 낱말로 찾는다 */
  word: boolean;
  /** 주석 안도 */
  notes: boolean;
  dialect: NcDialect;
}
interface ReplaceSpots {
  /** 바꿀 자리 [처음, 끝)이 차례로 */
  at: number[];
  /** 글은 같지만 낱말이 다른 것 */
  near: string[];
  /** 주석 안이라 뺀 자리의 수 */
  noted: number;
}

const digit = (c: string | undefined): boolean => c !== undefined && c >= '0' && c <= '9';
/** 영문 대문자 · _ · $ (이름을 이루는 글자) */
const letter = (c: string | undefined): boolean => c !== undefined && ((c >= 'A' && c <= 'Z') || c === '_' || c === '$');

/** 대문자로. 글자 수가 달라지는 글자(ß 등)는 자리가 어긋나지 않게 그대로 */
const upper = (t: string): string => {
  const u = t.toUpperCase();
  return u.length === t.length ? u : Array.from(t, (c) => (c.toUpperCase().length === c.length ? c.toUpperCase() : c)).join('');
};

/** 주석의 자리 [처음, 끝)이 차례로(괄호와 쌍반점까지) */
function notesOf(t: string, dialect: NcDialect): number[] {
  const out: number[] = [];
  const paren = dialect !== 'siemens' && dialect !== 'heidenhain';
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (c === '"' && !paren) {
      const e = t.indexOf('"', i + 1);
      if (e < 0) break;
      i = e;
    } else if (c === ';') {
      out.push(i, t.length);
      break;
    } else if (c === '(' && paren) {
      const from = i;
      let depth = 1;
      while (++i < t.length && (depth += t[i] === '(' ? 1 : t[i] === ')' ? -1 : 0));
      out.push(from, Math.min(t.length, i + 1));
    }
  }
  return out;
}

/** 찾는 글. 낱말로 찾으면 앞뒤 빈칸은 뺀다 */
const wanted = (a: ReplaceAsk): string => upper(a.word ? a.find.trim() : a.find);

/** 글자 하나와 정수(`G01`)면 [글자, 앞자리 0을 뺀 수] */
function address(q: string): [string, string] | null {
  if (q.length < 2 || !letter(q[0]) || q[0] === '_' || q[0] === '$') return null;
  for (let i = 1; i < q.length; i++) if (!digit(q[i])) return null;
  let i = 1;
  while (i < q.length - 1 && q[i] === '0') i++;
  return [q[0]!, q.slice(i)];
}

/** 줄 하나에서 바꿀 자리들. 찾는 글이 비었으면 없음 */
export function replaceSpots(text: string, ask: ReplaceAsk): ReplaceSpots {
  const out: ReplaceSpots = { at: [], near: [], noted: 0 };
  const q = wanted(ask);
  if (!q) return out;
  const t = upper(text);
  const pair = ask.word ? address(q) : null;
  const [first, last] = [q[0]!, q[q.length - 1]!];
  // 끝의 수에 소수점이 있으면(X1.5) 뒤에 숫자만 없으면 된다. 없으면(X1) 소수점도 없어야 한다
  let tail = q.length - 1;
  while (digit(q[tail])) tail--;
  const point = q[tail] === '.';
  let notes: number[] | null = null;
  for (let i = t.indexOf(pair ? pair[0] : q); i >= 0; ) {
    let end = i + q.length;
    let same = true;
    if (pair) {
      let j = i + 1;
      while (t[j] === '0' && digit(t[j + 1])) j++;
      // 앞자리 0만 다른 것이거나, 적은 글 그대로 시작하는 것(낱말이 다르면 아래에서 뺀다)
      if (t.startsWith(pair[1], j)) end = j + pair[1].length;
      else same = false;
    }
    if (!same) {
      i = t.indexOf(pair![0], i + 1);
      continue;
    }
    let whole = true;
    if (ask.word) {
      const [was, next] = [t[i - 1], t[end]];
      if (letter(first)) whole = !letter(was);
      else if (digit(first) || first === '.') whole = !digit(was) && was !== '.';
      if (digit(last)) whole &&= !digit(next) && (next !== '.' || point);
      else if (last === '.') whole &&= !digit(next);
      else if (letter(last)) whole &&= !letter(next) && (q.length === 1 || !digit(next));
    }
    if (whole) {
      notes ??= ask.notes ? [] : notesOf(text, ask.dialect);
      let inside = false;
      for (let k = 0; k < notes.length; k += 2) inside ||= i < notes[k + 1]! && end > notes[k]!;
      if (inside) out.noted++;
      else out.at.push(i, end);
    } else {
      let [a, b] = [i, end];
      if (letter(first)) while (letter(t[a - 1])) a--;
      else if (digit(first) || first === '.') {
        while (digit(t[a - 1]) || t[a - 1] === '.') a--;
        if (letter(t[a - 1])) a--;
      }
      while (digit(t[b]) || t[b] === '.' || (letter(last) && letter(t[b]))) b++;
      out.near.push(t.slice(a, b));
    }
    i = t.indexOf(pair ? pair[0] : q, whole ? end : i + 1);
  }
  return out;
}

/** 자리들을 바꾼 글 */
export function replaceText(text: string, at: readonly number[], to: string): string {
  let out = '';
  let from = 0;
  for (let k = 0; k < at.length; k += 2) {
    out += text.slice(from, at[k]) + to;
    from = at[k + 1]!;
  }
  return out + text.slice(from);
}
