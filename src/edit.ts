/**
 * 615차: 프로그램의 줄을 고친다 — 처음 파일의 바이트 위에 고친 줄만 얹어 두고, 저장할 바이트를 짓는다(순수 셈 — 화면은 src/app/edit-ui.ts).
 *
 * 글 전체를 문자열로 풀었다가 다시 적으면 고치지 않은 줄도 달라질 수 있다(부호화가 둘 섞인 주석, 줄 끝 CR · CRLF, 줄 끝의 빈칸, 끝의 `%`와 0x1A).
 * 그래서 처음 바이트는 손대지 않는다. 고친 글은 조각(Piece)의 차례다: 처음 줄이 이어진 데(Run)와 고치거나 더한 줄(EditLine).
 * 저장할 때 Run은 처음 바이트를 그대로 베끼고, 고친 줄만 그 파일의 부호화로 적는다. 고친 줄도 앞뒤의 바뀌지 않은 글자는 처음 바이트 그대로다.
 *
 * 줄 끝: 고친 줄은 제 것을, 더한 줄은 바로 앞줄의 것을 쓴다. 마지막 줄에 줄 끝이 없는 파일은 저장한 것에도 없다.
 * UTF-16 파일은 해석기에 UTF-8로 바꿔 넘기지만(text.ts fromUtf16) 여기서는 처음 바이트로 다룬다.
 *
 * 일의 양: 조각의 수는 고친 자리의 수를 따른다(파일의 크기가 아니라). 저장할 바이트를 짓는 것만 파일의 크기에 비례한다(베끼기).
 */
import { guessEncoding } from './encoding';
import { splitLines, type NcSource } from './text';

type Encoding = NcSource['encoding'] | 'utf-16le' | 'utf-16be';

/** 처음 파일 */
export interface EditBase {
  bytes: Uint8Array;
  /** 줄 i의 처음 바이트(줄 수 + 1개). 첫 줄 앞에는 BOM이 있을 수 있다 */
  start: Uint32Array;
  lines: number;
  encoding: Encoding;
  /** 0x80이 넘는 바이트가 하나도 없다: 부호화를 알 데가 없는 파일이다 */
  ascii: boolean;
}

/** 처음 줄 at부터 n개 그대로 */
export interface Run {
  at: number;
  n: number;
}
/** 고친 줄(from = 처음 줄)이나 더한 줄(from = -1) */
interface EditLine {
  text: string;
  from: number;
}
export type Piece = Run | EditLine;
export type Pieces = readonly Piece[];

const isRun = (p: Piece): p is Run => 'n' in p;
const size = (p: Piece): number => (isRun(p) ? p.n : 1);

/** UTF-16은 두 바이트가 한 글자다 */
function wideLines(b: Uint8Array, le: boolean): Uint32Array {
  const at = (i: number): number => (le ? b[i]! | (b[i + 1]! << 8) : (b[i]! << 8) | b[i + 1]!);
  const end = b.length - (b.length % 2);
  let sep = 13;
  for (let i = 2; i < end; i += 2) if (at(i) === 10) sep = 10;
  const out = [2];
  for (let i = 2; i < end; i += 2) if (at(i) === sep) out.push(i + 2);
  if (out[out.length - 1] !== end || out.length === 1) out.push(end);
  // 짝이 맞지 않는 끝 바이트는 마지막 줄의 것으로 둔다
  out[out.length - 1] = b.length;
  return Uint32Array.from(out);
}

export function editBase(bytes: Uint8Array): EditBase {
  const le = bytes[0] === 0xff && bytes[1] === 0xfe;
  if (le || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    const start = wideLines(bytes, le);
    return { bytes, start, lines: start.length - 1, encoding: le ? 'utf-16le' : 'utf-16be', ascii: false };
  }
  const start = splitLines(bytes);
  let ascii = true;
  for (let i = start[0]!; ascii && i < bytes.length; i++) ascii = bytes[i]! < 0x80;
  return { bytes, start, lines: start.length - 1, encoding: guessEncoding(bytes), ascii };
}

const wide = (b: EditBase): boolean => b.encoding.startsWith('utf-16');

/** 처음 줄 i의 글이 있는 바이트 [처음, 끝)과 줄 끝까지의 끝 */
function rangeOf(b: EditBase, i: number): [number, number, number] {
  const { bytes } = b;
  const s = b.start[i]!;
  const end = b.start[i + 1]!;
  let e = end;
  if (wide(b)) {
    const [hi, lo] = b.encoding === 'utf-16le' ? [1, 0] : [0, 1];
    e -= (e - s) % 2;
    while (e > s && !bytes[e - 2 + hi] && (bytes[e - 2 + lo] === 10 || bytes[e - 2 + lo] === 13)) e -= 2;
  } else while (e > s && (bytes[e - 1] === 10 || bytes[e - 1] === 13)) e--;
  return [s, e, end];
}

const decoders = new Map<Encoding, TextDecoder>();
function decode(b: EditBase, s: number, e: number): string {
  let d = decoders.get(b.encoding);
  // ignoreBOM: 줄 앞에 낀 BOM도 글자로 남긴다(몇째 글자가 어느 바이트인지 어긋나지 않게)
  if (!d) decoders.set(b.encoding, (d = new TextDecoder(b.encoding, { ignoreBOM: true })));
  return d.decode(b.bytes.subarray(s, e));
}

/** 줄 가운데에 낀 CR · LF는 한 줄 칸에 넣을 수 없어 감춘다(바이트는 그대로 둔다) */
const shown = (t: string): string => t.replace(/[\r\n]/g, '');

/** 처음 줄 i의 글 */
function baseText(b: EditBase, i: number): string {
  const [s, e] = rangeOf(b, i);
  return shown(decode(b, s, e));
}

// ───────────────────────── 고치기 ─────────────────────────

export const untouched = (b: EditBase): Pieces => [{ at: 0, n: b.lines }];

/**
 * 조각마다 [지금 줄의 처음, 거기까지 지나온 처음 줄의 끝]. 621차: 찾아 바꾸기는 조각을 줄 수만큼 만들 수 있다. 목록은 줄을 그릴 때마다 자리를 물으므로 앞에서부터 세지 않게 둔다
 */
const indexes = new WeakMap<Pieces, [Uint32Array, Uint32Array]>();
function indexOf(p: Pieces): [Uint32Array, Uint32Array] {
  let x = indexes.get(p);
  if (x) return x;
  x = [new Uint32Array(p.length + 1), new Uint32Array(p.length + 1)];
  p.forEach((y, k) => {
    x![0][k + 1] = x![0][k]! + size(y);
    x![1][k + 1] = isRun(y) ? y.at + y.n : y.from >= 0 ? y.from + 1 : x![1][k]!;
  });
  indexes.set(p, x);
  return x;
}
/** 오름차순 a에서 v보다 큰 첫 자리의 앞 */
function before(a: Uint32Array, v: number): number {
  let [lo, hi] = [0, a.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid]! <= v) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
export const lineCount = (p: Pieces): number => indexOf(p)[0][p.length]!;

/** 지금 줄 i가 든 조각과 그 안의 차례. 없으면 null */
function find(p: Pieces, i: number): [number, number] | null {
  if (!(i >= 0 && i < lineCount(p))) return null;
  const [start] = indexOf(p);
  const k = before(start, i);
  return [k, i - start[k]!];
}

/** 이웃한 처음 줄들을 잇는다 */
function tidy(p: readonly Piece[]): Pieces {
  const out: Piece[] = [];
  for (const x of p) {
    if (isRun(x) && !x.n) continue;
    const last = out[out.length - 1];
    if (last && isRun(last) && isRun(x) && last.at + last.n === x.at) out[out.length - 1] = { at: last.at, n: last.n + x.n };
    else out.push(x);
  }
  return out;
}

/** 지금 줄 i의 자리에 with를 놓는다(del = 그 줄을 뺀다) */
function put(p: Pieces, i: number, add: readonly Piece[], del: 0 | 1): Pieces {
  const at = find(p, i);
  if (!at) return tidy([...p, ...add]);
  const [k, j] = at;
  const x = p[k]!;
  const parts: Piece[] = isRun(x) ? [{ at: x.at, n: j }, ...add, { at: x.at + j + del, n: x.n - j - del }] : [...add, ...(del ? [] : [x])];
  return tidy([...p.slice(0, k), ...parts, ...p.slice(k + 1)]);
}

export function lineText(b: EditBase, p: Pieces, i: number): string {
  const at = find(p, i);
  if (!at) return '';
  const x = p[at[0]]!;
  return isRun(x) ? baseText(b, x.at + at[1]) : x.text;
}

/** 지금 줄 i가 처음 파일의 어느 줄에서 왔나(더한 줄은 -1) */
function fromLine(p: Pieces, i: number): number {
  const at = find(p, i);
  if (!at) return -1;
  const x = p[at[0]]!;
  return isRun(x) ? x.at + at[1] : x.from;
}

/** 글이 처음과 같아지면 고친 줄이 아니다 */
export function setLine(b: EditBase, p: Pieces, i: number, text: string): Pieces {
  if (!find(p, i) || lineText(b, p, i) === text) return p;
  const from = fromLine(p, i);
  return put(p, i, [from >= 0 && baseText(b, from) === text ? { at: from, n: 1 } : { text, from }], 1);
}
/** 줄 i의 앞에(줄 수면 끝에) 더한다 */
export const insertLine = (p: Pieces, i: number, text: string): Pieces => put(p, i, [{ text, from: -1 }], 0);
export const deleteLine = (p: Pieces, i: number): Pieces => (find(p, i) ? put(p, i, [], 1) : p);

/** 줄 i의 표시: 고친 줄 · 더한 줄, 바로 앞에서 처음 줄이 지워졌나, 마지막 줄이면 뒤에서도 */
export interface Mark {
  kind: 'same' | 'changed' | 'added';
  cut: boolean;
  after: boolean;
}
export function markOf(b: EditBase, p: Pieces, i: number): Mark {
  const at = find(p, i);
  if (!at) return { kind: 'same', cut: false, after: false };
  const [k, j] = at;
  const x = p[k]!;
  /** 조각 k의 앞(뒤)에서 가장 가까운 처음 줄 */
  const near = (step: 1 | -1): number => {
    for (let q = k + step; q >= 0 && q < p.length; q += step) {
      const y = p[q]!;
      if (isRun(y)) return step < 0 ? y.at + y.n - 1 : y.at;
      if (y.from >= 0) return y.from;
    }
    return step < 0 ? -1 : b.lines;
  };
  const from = isRun(x) ? x.at + j : x.from;
  const last = k === p.length - 1 && j === size(x) - 1;
  return {
    kind: isRun(x) ? 'same' : from >= 0 ? 'changed' : 'added',
    cut: from >= 0 && !(isRun(x) && j) && near(-1) + 1 < from,
    after: last && (from >= 0 ? from : near(-1)) + 1 < b.lines,
  };
}

/** 621차: 줄들(오름차순)을 한 번에 make로 바꾼다. 조각을 한 번 지나며 새로 짓는다(줄마다 setLine을 부르면 조각 수의 제곱이 된다) */
export function* setLines(b: EditBase, p: Pieces, lines: ArrayLike<number>, make: (text: string) => string): Generator<void, Pieces> {
  const out: Piece[] = [];
  const fresh = (text: string, from: number): Piece => (from >= 0 && baseText(b, from) === text ? { at: from, n: 1 } : { text, from });
  let line = 0;
  let k = 0;
  for (const x of p) {
    const end = line + size(x);
    if (isRun(x)) {
      let at = x.at;
      for (; k < lines.length && lines[k]! < end; k++) {
        if (!(k % 1024)) yield;
        const i = x.at + lines[k]! - line;
        const was = baseText(b, i);
        const text = make(was);
        if (text === was) continue;
        out.push({ at, n: i - at }, { text, from: i });
        at = i + 1;
      }
      out.push({ at, n: x.at + x.n - at });
    } else if (lines[k] === line) {
      if (!(k++ % 1024)) yield;
      const text = make(x.text);
      out.push(text === x.text ? x : fresh(text, x.from));
    } else out.push(x);
    line = end;
  }
  return tidy(out);
}

/** 621차: 지금 줄마다의 글을 차례로 본다 */
export function* eachText(b: EditBase, p: Pieces, see: (line: number, text: string) => void): Generator<void, void> {
  let line = 0;
  for (const x of p)
    for (let j = 0; j < size(x); j++, line++) {
      if (!(line % 1024)) yield;
      see(line, isRun(x) ? baseText(b, x.at + j) : x.text);
    }
}

/** changes의 수(글을 풀지 않고 센다) */
export function changeCount(b: EditBase, p: Pieces): number {
  let [kept, more] = [0, 0];
  for (const x of p)
    if (isRun(x)) kept += x.n;
    else more += x.from < 0 ? 1 : 0;
  return b.lines - kept + more;
}

/** 달라진 줄 하나: line = 지금 줄(지운 줄이면 그 자리에 온 줄), from = 처음 줄(더한 줄은 -1) */
export interface Change {
  line: number;
  from: number;
  was: string | null;
  now: string | null;
}
export function changes(b: EditBase, p: Pieces): Change[] {
  const out: Change[] = [];
  let line = 0;
  let next = 0;
  const gone = (to: number): void => {
    for (; next < to; next++) out.push({ line, from: next, was: baseText(b, next), now: null });
  };
  for (const x of p) {
    if (isRun(x)) {
      gone(x.at);
      next = x.at + x.n;
    } else {
      if (x.from >= 0) {
        gone(x.from);
        next = x.from + 1;
      }
      out.push({ line, from: x.from, was: x.from < 0 ? null : baseText(b, x.from), now: x.text });
    }
    line += size(x);
  }
  gone(b.lines);
  return out;
}

/** 앞서 읽은 글(was)에서 지금 줄 i의 자리. 그 뒤에 고치거나 더한 줄이면 -1. loose = 고쳤어도 처음 파일의 같은 줄이면 그 자리 */
export function placeIn(was: Pieces, now: Pieces, i: number, loose = false): number {
  if (was === now) return i;
  const at = find(now, i);
  if (!at) return -1;
  const x = now[at[0]]!;
  const base = isRun(x) ? x.at + at[1] : x.from;
  const [start, end] = indexOf(was);
  // 더한 줄은 처음 줄의 번호가 없다
  if (base < 0) return was.includes(x) ? start[was.indexOf(x)]! : -1;
  // 처음 줄은 차례를 지키므로 그 줄을 지난 첫 조각에 있다
  const k = before(end, base);
  const y = was[k];
  if (!y || (isRun(y) ? base < y.at || !(isRun(x) || loose) : y !== x && !(loose && y.from === base))) return -1;
  return start[k]! + (isRun(y) ? base - y.at : 0);
}

/** 두 글이 처음 갈리는 줄 */
export function splitAt(a: Pieces, b: Pieces): number {
  let line = 0;
  let [i, j, x, y] = [0, 0, 0, 0];
  for (;;) {
    const [p, q] = [a[i], b[j]];
    if (!p || !q || (isRun(p) && isRun(q) ? p.at + x !== q.at + y : p !== q)) return line;
    const n = Math.min(size(p) - x, size(q) - y);
    line += n;
    if ((x += n) === size(p)) [i, x] = [i + 1, 0];
    if ((y += n) === size(q)) [j, y] = [j + 1, 0];
  }
}

// ───────────────────────── 적기 ─────────────────────────

const tables = new Map<Encoding, Map<string, number>>();
/** 글자 → 바이트(한 바이트면 0 ~ 255, 두 바이트면 앞 × 256 + 뒤). 브라우저는 UTF-8로만 적어 주므로 풀이의 표를 뒤집는다 */
function tableOf(encoding: Encoding): Map<string, number> {
  let t = tables.get(encoding);
  if (t) return t;
  tables.set(encoding, (t = new Map()));
  const d = new TextDecoder(encoding);
  const one = (code: number): void => {
    const s = d.decode(code > 255 ? Uint8Array.of(code >> 8, code & 255) : Uint8Array.of(code));
    if ([...s].length === 1 && s !== '\ufffd' && !t!.has(s)) t!.set(s, code);
  };
  for (let c = 0x80; c < 0x100; c++) if (encoding !== 'euc-kr') one(c);
  if (encoding !== 'windows-1252')
    for (let hi = 0x81; hi < 0xff; hi++)
      for (let lo = 0x40; lo < 0xff; lo++) {
        // Shift_JIS에는 같은 글자가 두 번 든 데가 있다. WHATWG Encoding은 0xED · 0xEE 줄(NEC가 고른 IBM 확장)을 적을 때 쓰지 않는다
        if (encoding !== 'shift_jis' || (hi !== 0xed && hi !== 0xee)) one(hi * 256 + lo);
      }
  if (encoding === 'shift_jis') for (const [s, c] of [['\u00a5', 0x5c], ['\u203e', 0x7e]] as const) t.set(s, c);
  return t;
}

const utf8 = new TextEncoder();
/** 글을 그 부호화로. 적을 수 없는 글자는 lost에 담고 ?로 */
function encode(text: string, encoding: Encoding, lost: Set<string>): Uint8Array {
  if (encoding === 'utf-8') {
    for (const c of text) if (/^[\ud800-\udfff]$/.test(c)) lost.add(c);
    return utf8.encode(text);
  }
  const out: number[] = [];
  if (encoding.startsWith('utf-16')) {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (encoding === 'utf-16le') out.push(c & 255, c >> 8);
      else out.push(c >> 8, c & 255);
    }
    return Uint8Array.from(out);
  }
  const table = tableOf(encoding);
  for (const c of text) {
    const code = c < '\x80' ? c.charCodeAt(0) : table.get(c);
    if (code === undefined) lost.add(c);
    if (code !== undefined && code > 255) out.push(code >> 8, code & 255);
    else out.push(code ?? 0x3f);
  }
  return Uint8Array.from(out);
}

/** 보이는 글자(UTF-16 단위)마다의 첫 바이트와 끝. 풀이와 글자 수가 맞지 않으면 null */
function offsets(b: EditBase, s: number, e: number, length: number): number[] | null {
  const { bytes, encoding } = b;
  const out: number[] = [];
  for (let i = s; i < e; ) {
    const c = bytes[i]!;
    let n = 1;
    let units = 1;
    if (wide(b)) n = 2;
    else if (encoding === 'utf-8') [n, units] = c < 0xc0 ? [1, 1] : c < 0xe0 ? [2, 1] : c < 0xf0 ? [3, 1] : [4, 2];
    else if (encoding === 'euc-kr') n = c > 0x80 && c < 0xff ? 2 : 1;
    else if (encoding === 'shift_jis') n = (c > 0x80 && c < 0xa0) || (c > 0xdf && c < 0xfd) ? 2 : 1;
    const code = wide(b) ? (encoding === 'utf-16le' ? c | (bytes[i + 1]! << 8) : (c << 8) | bytes[i + 1]!) : c;
    if (code !== 10 && code !== 13) for (let k = 0; k < units; k++) out.push(i);
    i += n;
  }
  if (out.length !== length) return null;
  out.push(e);
  return out;
}

const low = (s: string, i: number): boolean => i > 0 && i < s.length && s.charCodeAt(i) >> 10 === 0x37 && s.charCodeAt(i - 1) >> 10 === 0x36;

/** 고친 줄 하나의 바이트(줄 끝 없이): 앞뒤의 바뀌지 않은 글자는 처음 바이트 그대로 */
function lineBytes(b: EditBase, x: EditLine, lost: Set<string>): Uint8Array[] {
  if (x.from < 0) return [encode(x.text, b.encoding, lost)];
  const [s, e] = rangeOf(b, x.from);
  const was = shown(decode(b, s, e));
  const at = offsets(b, s, e, was.length);
  if (!at) return [encode(x.text, b.encoding, lost)];
  const now = x.text;
  const least = Math.min(was.length, now.length);
  let head = 0;
  while (head < least && was[head] === now[head]) head++;
  while (low(was, head) || low(now, head)) head--;
  let tail = 0;
  while (tail < least - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  while (tail && (low(was, was.length - tail) || low(now, now.length - tail))) tail--;
  return [b.bytes.subarray(s, at[head]), encode(now.slice(head, now.length - tail), b.encoding, lost), b.bytes.subarray(at[was.length - tail]!, e)];
}

/** 적을 수 없는 글자가 든 줄 */
interface Lost {
  line: number;
  chars: string[];
}

/** 저장할 바이트. lost가 있으면 그 글자는 ?로 적혀 있다(읽어 보는 데만 쓰고 저장하지 않는다) */
export function editedBytes(b: EditBase, p: Pieces): { bytes: Uint8Array<ArrayBuffer>; lost: Lost[] } {
  const { bytes, start, lines } = b;
  const out: Uint8Array[] = [bytes.subarray(0, start[0])];
  const lost: Lost[] = [];
  /** 줄 끝: 처음 줄 i의 것 */
  const endOf = (i: number): Uint8Array => {
    const [, e, end] = rangeOf(b, i);
    return bytes.subarray(e, end);
  };
  const lf = encode('\n', b.encoding, new Set());
  /** 더한 줄이 따를 줄 끝(바로 앞줄의 것) */
  let like = lines ? endOf(0) : lf;
  if (!like.length) like = lf;
  /** 처음 파일의 마지막 줄에 줄 끝이 없다 */
  const bare = lines > 0 && !endOf(lines - 1).length;
  let line = 0;
  p.forEach((x, k) => {
    const more = k < p.length - 1;
    if (isRun(x)) {
      out.push(bytes.subarray(start[x.at], start[x.at + x.n]));
      const end = endOf(x.at + x.n - 1);
      if (end.length) like = end;
      else {
        if (x.n > 1) like = endOf(x.at + x.n - 2);
        if (more) out.push(like);
      }
    } else {
      const bad = new Set<string>();
      for (const part of lineBytes(b, x, bad)) out.push(part);
      if (bad.size) lost.push({ line, chars: [...bad] });
      const own = x.from >= 0 ? endOf(x.from) : bare && !more ? new Uint8Array(0) : like;
      if (own.length) like = own;
      out.push(own.length || !more ? own : like);
    }
    line += size(x);
  });
  const all = new Uint8Array(out.reduce((n, x) => n + x.length, 0));
  let n = 0;
  for (const x of out) {
    all.set(x, n);
    n += x.length;
  }
  return { bytes: all, lost };
}

// ───────────────────────── 남겨 두기 ─────────────────────────

/** 브라우저에 남기는 꼴: 처음 바이트의 표식과 조각들 */
export interface SavedEdit {
  size: number;
  hash: number;
  /** [처음 줄, 줄 수]나 [글, 처음 줄] */
  pieces: ([number, number] | [string, number])[];
}

export const packEdit = (b: EditBase, hash: number, p: Pieces): SavedEdit => ({ size: b.bytes.length, hash, pieces: p.map((x) => (isRun(x) ? [x.at, x.n] : [x.text, x.from])) });

/** 남긴 것을 되살린다. 처음 파일이 다르거나 꼴이 맞지 않으면 null */
export function unpackEdit(b: EditBase, hash: number, s: unknown): Pieces | null {
  const v = s as SavedEdit | null | undefined;
  if (!v || v.size !== b.bytes.length || v.hash !== hash || !Array.isArray(v.pieces)) return null;
  const out: Piece[] = [];
  let next = 0;
  const whole = (n: unknown): n is number => Number.isInteger(n);
  for (const x of v.pieces as unknown[]) {
    if (!Array.isArray(x) || !whole(x[1])) return null;
    const [a, n] = x as [unknown, number];
    if (typeof a === 'string') {
      if (n >= 0 ? n < next || n >= b.lines : n !== -1) return null;
      if (n >= 0) next = n + 1;
      out.push({ text: shown(a), from: n });
    } else {
      if (!whole(a) || a < next || n < 1 || a + n > b.lines) return null;
      next = a + n;
      out.push({ at: a, n });
    }
  }
  return tidy(out);
}
