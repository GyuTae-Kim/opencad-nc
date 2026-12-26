/**
 * 628차: Sinumerik과 Heidenhain 한 줄의 낱말과 그 자리 — 합치기(join-words.ts)와 펼치기(unfold-words.ts)가 줄을 고칠 때 쓴다(순수 셈).
 *
 * 뜻은 읽지 않는다(그것은 siemens.ts · heidenhain.ts의 일이다). 어디부터 어디까지가 어느 주소의 값인지만 가려, 나머지 글자는 처음 그대로 남기게 한다.
 */

export interface Token {
  /** 주소나 이름(대문자): X · G · CR · TRANS · CYCLE81. 표지는 이름만 */
  c: string;
  at: number;
  /** 값의 자리 [from, end). 값이 없으면 from = end */
  from: number;
  end: number;
  /** 수로 적은 값. 식 · 글 · 없음이면 null */
  v: number | null;
  /** 글자와 수(X10) · 이름=값(X=R1) · 홀로 적은 이름(SUPA) · 이름(…) · 표지(LOOP:) · 따옴표 글 */
  as: 'word' | 'set' | 'name' | 'call' | 'label' | 'text';
}
export interface SieLine {
  tokens: Token[];
  /** 줄 머리의 N과 건너뛰기 표시까지의 끝, 주석이 시작하는 자리(없으면 줄의 길이) */
  head: number;
  note: number;
  number: number | null;
  skip: boolean;
  /** 읽지 못한 글 */
  odd: string | null;
}

const NUMBER = /[-+]?\s*(?:\d+\.?\d*|\.\d+)(?:EX[-+]?\d+)?/iy;
const NAME = /\$?[A-Z_$][A-Z0-9_$]*/iy;
const OPERATOR = /\s*(?:[*/+-]|(?:DIV|MOD|AND|OR|XOR|B_AND|B_OR|B_XOR)\b|==|<>|>=|<=|<|>)/iy;
const at = (re: RegExp, t: string, i: number): string | null => {
  re.lastIndex = i;
  return re.exec(t)?.[0] ?? null;
};
const blank = (t: string, i: number): number => {
  while (t[i] === ' ' || t[i] === '\t') i++;
  return i;
};
/** 여는 괄호의 짝 다음 자리(없으면 -1) */
function closing(t: string, i: number): number {
  const [open, close] = [t[i], t[i] === '[' ? ']' : ')'];
  let deep = 0;
  for (; i < t.length; i++) {
    if (t[i] === '"') {
      i = t.indexOf('"', i + 1);
      if (i < 0) return -1;
    } else if (t[i] === open) deep++;
    else if (t[i] === close && !--deep) return i + 1;
  }
  return -1;
}
/** 식이 끝나는 자리(없으면 -1) */
function exprEnd(t: string, from: number): number {
  let i = from;
  for (;;) {
    i = blank(t, i);
    while (t[i] === '+' || t[i] === '-') i = blank(t, i + 1);
    if (t[i] === '(') i = closing(t, i);
    else if (t[i] === '"') i = t.indexOf('"', i + 1) + 1 || -1;
    else {
      const n = at(NUMBER, t, i) ?? at(NAME, t, i);
      if (!n) return -1;
      i += n.length;
      for (let k = blank(t, i); t[k] === '[' || t[k] === '('; k = blank(t, i)) if ((i = closing(t, k)) < 0) return -1;
    }
    if (i < 0) return -1;
    const op = at(OPERATOR, t, i);
    if (!op) return i;
    i += op.length;
  }
}

/** 갈래와 되풀이로 시작하는 줄: 낱말로 나누지 않는다 */
export const SIE_FLOW = /^(?:IF|ELSE|ENDIF|LOOP|ENDLOOP|WHILE|ENDWHILE|FOR|ENDFOR|UNTIL|REPEATB?|GOTO[FBC]?|CASE|DEF|PROC|RET|EXTERN)\b/i;

export function sieLine(t: string): SieLine {
  const m = /^\s*(\/\d?)?\s*(?:N(\d+)\s*)?/i.exec(t)!;
  const out: SieLine = { tokens: [], head: m[0].length, note: t.length, number: m[2] === undefined ? null : Number(m[2]), skip: m[1] !== undefined, odd: null };
  let i = out.head;
  const put = (c: string, a: number, from: number, end: number, as: Token['as'], v: number | null = null): void => {
    out.tokens.push({ c: c.toUpperCase(), at: a, from, end, v, as });
    i = end;
  };
  const label = /^([A-Z_][A-Z0-9_]*)\s*:(?!=)/i.exec(t.slice(i));
  if (label) put(label[1]!, i, i, i + label[0].length, 'label');
  const flows = SIE_FLOW.test(t.slice(blank(t, i)));
  for (;;) {
    i = blank(t, i);
    if (i >= t.length) return out;
    if (t[i] === ';') {
      out.note = i;
      return out;
    }
    if (t[i] === '"') {
      const e = t.indexOf('"', i + 1);
      if (e < 0) break;
      put('', i, i, e + 1, 'text');
      continue;
    }
    if (flows) {
      i++;
      continue;
    }
    const name = at(NAME, t, i);
    if (!name) break;
    // 글자 하나와 바로 붙은 수(X10 · G01 · X-5.5). 뒤에 =이 오면 이름이다(R1=5 · X1=0)
    const letter = /^[A-Z]$/i.test(name[0]!) && /[-+.\d]/.test(t[i + 1] ?? '') ? at(NUMBER, t, i + 1) : null;
    if (letter !== null && !/^[A-Z]\d+\s*=(?!=)/i.test(t.slice(i))) {
      put(name[0]!, i, i + 1, i + 1 + letter.length, 'word', Number(letter.replace(/\s/g, '').replace(/EX/i, 'e')));
      continue;
    }
    let k = blank(t, i + name.length);
    if (t[k] === '[') k = blank(t, closing(t, k));
    if (k < 1) break;
    if (t[k] === '=' && t[k + 1] !== '=') {
      const from = blank(t, k + 1);
      const end = exprEnd(t, from);
      if (end < 0) break;
      const v = t.slice(from, end).trim();
      put(name, i, from, end, 'set', /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(v) ? Number(v) : null);
    } else if (t[k] === '(') {
      const end = closing(t, k);
      if (end < 0) break;
      put(name, i, k, end, 'call');
    } else put(name, i, i + name.length, i + name.length, 'name');
  }
  out.odd = t.slice(i).trim().split(/\s/)[0]!.slice(0, 20);
  return out;
}

interface HeiWord {
  /** 대문자로 바꾼 글 */
  t: string;
  at: number;
  end: number;
}
export interface HeiLine {
  words: HeiWord[];
  /** 블록 번호의 자리 [처음, 끝)(없으면 null) */
  number: [number, number] | null;
  skip: boolean;
  /** 주석이 시작하는 자리(없으면 줄의 길이) */
  note: number;
  /** 다음 줄로 이어 쓴다(~) */
  more: boolean;
}
/** follow = 앞줄에서 이어 쓴 줄(블록 번호가 없다) */
export function heiLine(t: string, follow = false): HeiLine {
  const m = /^\s*(\/(?!\s*POS)\s*)?(?:(\d+)(?=\s|$)\s*)?(\/(?!\s*POS)\s*)?/i.exec(follow ? '' : t)!;
  const out: HeiLine = { words: [], number: null, skip: !!(m[1] || m[3]), note: t.length, more: /~\s*$/.test(t) };
  if (m[2] !== undefined) {
    const from = t.indexOf(m[2], m[1]?.length ?? 0);
    out.number = [from, from + m[2].length];
  }
  const re = /"[^"]*"|;.*|[^\s"]+/g;
  re.lastIndex = m[0].length;
  for (let q = re.exec(t); q; q = re.exec(t)) {
    const semi = q[0][0] === '"' ? -1 : q[0].indexOf(';');
    const w = semi >= 0 ? q[0].slice(0, semi) : q[0];
    if (w && !(w === '~' && out.more)) out.words.push({ t: w[0] === '"' ? w : w.toUpperCase(), at: q.index, end: q.index + w.length });
    if (semi >= 0) {
      out.note = q.index + semi;
      break;
    }
  }
  return out;
}
/** 블록이 차지하는 줄: [처음, 다음 블록의 처음) */
export function heiEnd(text: (line: number) => string, line: number, count: number): number {
  let i = line;
  while (i + 1 < count && /~\s*$/.test(text(i))) i++;
  return i + 1;
}

/** Heidenhain의 글이 읽는 Q의 자리(왼쪽에 적은 것은 빼고): 앞의 글자(F · X · DR …), 부호, 이름과 그 자리 */
interface QRef {
  head: string;
  sign: string;
  name: string;
  at: number;
  end: number;
}
const Q_REF = /(^|[^A-Z"])((?:F[UZ]?|S|R|D[RL]|I?[XYZABC]|I?P[RA]|ROT|SCL|DWELL)?)([-+]?)(Q[LR]?\d+)(?!\d|\s*=)/gi;
export function qRefs(t: string): QRef[] {
  const note = t.indexOf(';');
  const code = note < 0 ? t : t.slice(0, note);
  return [...code.matchAll(Q_REF)].map((m) => {
    const from = m.index + m[1]!.length + m[2]!.length;
    return { head: m[2]!.toUpperCase(), sign: m[3]!, name: m[4]!.toUpperCase(), at: from, end: m.index + m[0].length };
  });
}
