/**
 * 583차: 두 폴더의 파일을 짝짓는다(폴더째 견주기 — app/compare-set.ts). 확실한 것부터 떼고, 남은 것끼리만 다음 규칙을 본다. 확실하지 않으면 짝짓지 않는다.
 *
 * 1. 상대 경로가 같은 것(맨 위 폴더 이름은 뺀 경로 — 대소문자와 한글의 풀어쓴 꼴만 다른 것도)
 * 2. 이름이 같고 폴더만 다른 것(옮긴 파일): 경로의 뒷부분이 길게 같은 것부터. 남은 파일 가운데 그 뒷부분이 양쪽에 하나씩일 때만
 * 3. 이름이 다른 것(이름을 바꾼 파일): 주석·줄 번호·빈칸·프로그램 이름을 뺀 글이 같고 그런 것이 양쪽에 하나씩이면 짝이다.
 *    아니면 좌표가 든 줄이 절반 넘게 같고 둘째 후보보다 뚜렷이 가까운 것
 *
 * 3은 파일마다 손자국(Sketch — 크기가 정해져 있다) 하나로 본다. 양쪽에 드문 줄이 겹치는 것만 후보라 남은 파일이 많아도 모든 짝을 견주지 않는다.
 * 여러 파일에 함께 나오는 줄(안전 높이·원점 자리·같은 부품의 구멍)은 그 파일 수만큼 가볍게 센다.
 *
 * 585차 하나와 여럿: 공정마다 나눈 프로그램 여럿을 이으면 저쪽의 한 프로그램과 거의 같은 것(guessChains → chainOrder → pickChains). 손자국은 고르는 데만 쓰고 글을 다시 읽어 확인한다.
 * 586차 여럿과 여럿: 공정 셋을 둘로 다시 나눈 것처럼 양쪽 다 여럿인 것(regroup). 묶음을 이것저것 지어 보지 않는다: 이미 지은 덩이마다 짝을 찾지 못하고
 * 남은 줄이 저쪽 어느 덩이의 남은 줄인지를 따라 이어지는 것끼리 한 번 묶고, 그 묶음 하나만 글로 확인한다
 *
 * 598차 이름과 내용: 2와 3은 이름이 말하는 부품과 공정(part-name.ts)과 견줘 둘이 어긋나면 짝짓지 않고 까닭(Doubt)을 남긴다. 1은 그대로다
 */
import { guessEncoding } from './encoding';
import { MPR_EXTENSIONS, PGI_EXTENSIONS, XML_EXTENSIONS } from './extensions';
import { fromName, nameKey, namesOf, numbersOf, type Told } from './part-name';

export { nameKey };

/** 이름이 같은 짝(차례 번호 — 대소문자만 다른 것도, 같은 이름이 먼저)과 짝이 없는 것. 두 묶음을 한 번씩만 훑는다(578차) */
export function pairNames(a: readonly string[], b: readonly string[]): { pairs: [number, number][]; a: number[]; b: number[] } {
  const pairs: [number, number][] = [];
  let left = a.map((_, i) => i);
  let right = b.map((_, i) => i);
  for (const key of [(n: string) => n, nameKey]) {
    const at = new Map(right.map((i) => [key(b[i]!), i]));
    const used = new Set<number>();
    left = left.filter((i) => {
      const j = at.get(key(a[i]!));
      if (j === undefined || used.has(j)) return true;
      used.add(j);
      pairs.push([i, j]);
      return false;
    });
    right = right.filter((i) => !used.has(i));
  }
  return { pairs: pairs.sort((x, y) => x[0] - y[0]), a: left, b: right };
}

/** 이름은 같고 폴더만 다른 짝(a·b = 남은 파일의 차례 번호). 뒷부분이 여럿이면 짝짓지 않는다 */
export function pairMoved(names: readonly [readonly string[], readonly string[]], a: readonly number[], b: readonly number[]): [number, number][] {
  const parts = [a.map((i) => nameKey(names[0][i]!).split('/')), b.map((i) => nameKey(names[1][i]!).split('/'))] as const;
  // 뒷부분마다 그것으로 끝나는 파일(둘부터는 -1)
  const at = parts.map((list) => {
    const m = new Map<string, number>();
    list.forEach((p, k) => {
      for (let n = 1; n <= p.length; n++) {
        const tail = p.slice(-n).join('/');
        m.set(tail, m.has(tail) ? -1 : k);
      }
    });
    return m;
  });
  const out: [number, number][] = [];
  parts[0].forEach((p, k) => {
    for (let n = p.length; n; n--) {
      const tail = p.slice(-n).join('/');
      const j = at[1]!.get(tail);
      if (j === undefined) continue;
      if (j >= 0 && at[0]!.get(tail) === k) out.push([a[k]!, b[j]!]);
      // 더 짧은 뒷부분은 더 많은 파일에 든다
      break;
    }
  });
  return out;
}

/** 손자국에 두는 줄의 수: 해시가 작은 것부터라 두 파일이 같은 줄을 고른다. 이보다 짧은 파일은 모두 */
const KEEP = 512;
/** 이보다 여러 파일에 나오는 줄로는 후보를 찾지 않는다 */
const RARE = 8;

/** 줄의 해시들(높이나 부품을 붙인 것도 — markOf) */
type Hashes = Uint32Array | Float64Array;

/** 파일 하나의 손자국 */
export interface Sketch {
  /** 좌표가 든 줄(판재는 가공 하나)의 해시, 작은 것부터 */
  lines: Uint32Array;
  /** lines에 다 담지 못했으면 마지막 해시(이보다 큰 해시는 있는지 모른다) */
  top: number;
  /** 589차: 줄에 그때의 높이(마지막으로 적힌 Z)까지 붙인 것(markOf), 작은 것부터. 한 줄의 높이는 여덟까지 가르고 나머지는 높이 없이 한데 센다 */
  marks: Float64Array;
  /** marks마다 몇 번 나오는가 */
  times: Uint32Array;
  /** 주석·줄 번호·빈칸·프로그램 이름을 뺀 글의 해시(빈 글은 '') */
  same: string;
  /** 판재 가공 파일인가(프로그램과는 짝짓지 않는다) */
  panel: boolean;
  /** 괄호가 주석인가(다시 읽을 때 같은 줄을 얻는다) */
  parens?: boolean;
  /** 머리글에 적힌 부품·도면 번호(589차) */
  part?: string;
  /** 598차: 프로그램이 스스로 적은 이름(O 번호 · BEGIN PGM · %_N_ · 판재 가공 파일의 이름 칸) */
  title?: string;
}

const PANEL = new Set([...MPR_EXTENSIONS, ...PGI_EXTENSIONS, ...XML_EXTENSIONS]);
export const isPanelName = (name: string): boolean => PANEL.has(/\.([^./\\]*)$/.exec(name)?.[1]?.toLowerCase() ?? '');

/** 해시의 낱자를 고루 섞는다(작은 것부터 고르는 데 쓴다) */
const mixBits = (h: number): number => {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/** 해시 뒤에 높이나 부품을 붙이는 자리. 붙여도 해시의 차례는 그대로다 */
const ROOM = 2 ** 20;
/** 줄의 해시와 높이의 해시(0 = 높이 없음) */
const markOf = (h: number, z: number): number => h * ROOM + z;
const lineOf = (mark: number): number => Math.floor(mark / ROOM);
/** 자리에 들어가는 해시(0이 아님) */
const small = (h: number): number => (mixBits(h) % (ROOM - 1)) + 1;
/** 한 줄에서 가르는 높이의 수 */
const LEVELS = 8;

/** 작은 해시부터 KEEP개를 모은다 */
class Lowest {
  /** 줄마다 [높이, 나온 수, 높이, 나온 수 …] */
  private set = new Map<number, number[]>();
  private top = Infinity;
  add(h: number, z = 0): void {
    if (h > this.top) return;
    const v = this.set.get(h);
    if (v) {
      let k = 0;
      while (k < v.length && v[k] !== z) k += 2;
      if (k < v.length) v[k + 1]!++;
      else if (k < LEVELS * 2) v.push(z, 1);
      else if (v[k - 2]) v.push(0, 1);
      else v[k - 1]!++;
      return;
    }
    this.set.set(h, [z, 1]);
    if (this.set.size >= KEEP * 4) this.trim();
  }
  private trim(): void {
    const s = Uint32Array.from(this.set.keys()).sort();
    this.top = s[KEEP - 1]!;
    for (const h of s.subarray(KEEP)) this.set.delete(h);
  }
  done(): Pick<Sketch, 'lines' | 'top' | 'marks' | 'times'> {
    if (this.set.size > KEEP) this.trim();
    const lines = Uint32Array.from(this.set.keys()).sort();
    const all: [number, number][] = [];
    for (const h of lines) {
      const v = this.set.get(h)!;
      for (let k = 0; k < v.length; k += 2) all.push([markOf(h, v[k]!), v[k + 1]!]);
    }
    all.sort((x, y) => x[0] - y[0]);
    return { lines, top: this.top, marks: Float64Array.from(all, (m) => m[0]), times: Uint32Array.from(all, (m) => m[1]) };
  }
}

/** 두 해시를 이은 글의 열쇠 */
class TextHash {
  private a = 0x811c9dc5;
  private b = 0x9e3779b9;
  private n = 0;
  add(h: number): void {
    this.a = Math.imul(this.a ^ h, 0x01000193);
    this.b = Math.imul((this.b << 5) ^ (this.b >>> 27) ^ h, 0x5bd1e995);
    this.n++;
  }
  key(): string {
    return this.n ? `${this.a >>> 0}/${this.b >>> 0}/${this.n}` : '';
  }
}

/** 글 하나의 해시 */
const hashOf = (t: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193);
  return h;
};
/** 한 번에 보는 바이트(줄 끝에서 자른다) */
const CHUNK = 1 << 18;
/** 줄 첫머리의 건너뛰기 표시와 순번(N10 · Heidenhain의 12). 이은 빈칸은 하나로 줄인 글에 쓴다(아래 WORD도) */
const NUMBER = /^ ?(\/?) ?(?:N ?\d+|\d+(?= ))? ?/;
/** 줄째 빼는 프로그램 이름(빈칸을 뺀 글): O1234 · :1234 · % · %_N_이름_MPF · %이름 G71 · $이름% · BEGIN PGM · END PGM */
const TITLE = /^(?:[O:]\d+|%(?:O?\d*|_N_.*|.*G7[01]\*?)|\$.*%|(?:BEGIN|END)PGM.*)$/;
/** 좌표 낱말: 수이거나 변수·식(X#101 · X[#1+5] · X+Q5 · X=R1). 앞이 글자면(MAX1 · CYCLE83) 낱말이 아니다 — wordsOf가 가린다 */
const WORD = /([XYZUVWABCIJKRPQ]) ?=? ?(?:([+-]?) ?(\d+\.?\d*|\.\d+)|([+-]? ?[#[QR][^ ]*))/g;

/** 급속(G0)과 절삭·사이클(G1~G3 · G73~G89) */
const MOTION = /G0?([0-3]|7[3-9]|8[1-9])(?!\d)/g;

/** 줄의 좌표 낱말들. 정규식 뒤돌아보기는 쓰지 않는다(iOS Safari 16.3까지는 조각이 통째로 읽히지 않는다) */
export function wordsOf(line: string): RegExpExecArray[] {
  const out: RegExpExecArray[] = [];
  WORD.lastIndex = 0;
  for (let m = WORD.exec(line); m; m = WORD.exec(line)) {
    if (m.index && /[A-Z_]/.test(line[m.index - 1]!)) WORD.lastIndex = m.index + 1;
    else out.push(m);
  }
  return out;
}

/**
 * 손자국 만들기. 조각마다 쉰다(파일 크기로 자르지 않는다). parens = 괄호가 주석인가(Siemens는 인수).
 * 좌표 줄은 X·Y·U·V가 든 줄이고(높이만 적은 줄은 어느 프로그램에나 있다), 좌표 낱말만 수의 값으로 담는다 — 수의 꼴(X10. = X+10.000)이나 이송·회전수만 바꿔
 * 다시 뽑은 프로그램도 같은 줄이다. 글의 해시(same)에는 모두 넣는다
 */
export function* sketchOf(name: string, bytes: Uint8Array, parens = true): Generator<void, Sketch> {
  const low = new Lowest();
  const text = new TextHash();
  if (isPanelName(name)) {
    // 가공 하나가 기록 하나: MPR은 「<102 \\BohrVert\\」부터 다음 「<」까지, XML·PGI는 닫는 태그가 이어지는 곳(묶음의 끝)과 「/>」까지
    let n = 0;
    for (const r of new TextDecoder('latin1').decode(bytes).split(/\.mpr$/i.test(name) ? /^(?=[<[\]])/m : /\/>|<\/[\w:]+>\s*(?=<\/)/)) {
      const t = r.replace(/\s+/g, '');
      if (!t) continue;
      const h = hashOf(t);
      text.add(h);
      low.add(mixBits(h));
      if (!(++n % 1024)) yield;
    }
    const title = titleIn(bytes);
    return { ...low.done(), same: text.key(), panel: true, ...(title ? { title } : {}) };
  }
  yield* eachLine(bytes, parens, (h) => text.add(h), (h, z) => low.add(h, z));
  const [part, title] = [partIn(bytes), titleIn(bytes)];
  return { ...low.done(), same: text.key(), panel: false, parens, ...(part ? { part } : {}), ...(title ? { title } : {}) };
}

/** 좌표 줄의 해시를 나오는 차례대로(손자국의 lines와 같은 해시) */
export function* cutLines(bytes: Uint8Array, parens = true): Generator<void, Uint32Array> {
  const out: number[] = [];
  yield* eachLine(bytes, parens, () => {}, (h) => out.push(h));
  return Uint32Array.from(out);
}

/** 589차: 좌표 줄에 높이까지 붙인 것을 나오는 차례대로(손자국의 marks와 같은 값 — 여덟을 넘는 높이도 그대로) */
export function* cutMarks(bytes: Uint8Array, parens = true): Generator<void, Float64Array> {
  const out: number[] = [];
  yield* eachLine(bytes, parens, () => {}, (h, z) => out.push(markOf(h, z)));
  return Float64Array.from(out);
}

/** 프로그램의 줄마다 글의 해시(text)와, 좌표 줄이면 좌표의 해시와 그때의 높이의 해시(cut — 높이를 아직 적지 않았으면 0). 조각마다 쉰다 */
function* eachLine(bytes: Uint8Array, parens: boolean, text: (h: number) => void, cut: (h: number, z: number) => void): Generator<void, void> {
  const latin = new TextDecoder('latin1');
  let depth = 0;
  // 급속으로 건너가는 줄은 앞 공정의 높이라 붙이지 않는다
  let rapid = false;
  for (let from = 0; from < bytes.length; ) {
    let to = Math.min(bytes.length, from + CHUNK);
    if (to < bytes.length) {
      const nl = bytes.subarray(from, to).lastIndexOf(10);
      if (nl >= 0) to = from + nl + 1;
    }
    for (const raw of latin.decode(bytes.subarray(from, to)).replace(parens ? /\([^()\r\n]*\)|;.*/g : /;.*/g, ' ').toUpperCase().split(/[\r\n]+/)) {
      const line = raw.replace(/\s+/g, ' ').replace(NUMBER, '$1');
      const t = line.replaceAll(' ', '').replace(/^PROC[A-Z_]\w*/, 'PROC');
      if (!t || TITLE.test(t)) continue;
      text(hashOf(t));
      if (line.includes('G')) for (const [, g] of line.matchAll(MOTION)) rapid = +g! === 0;
      let h = 0x811c9dc5;
      let plane = false;
      for (const [, letter, sign, value, other] of wordsOf(line)) {
        plane ||= 'XYUV'.includes(letter!);
        h = Math.imul(h ^ letter!.charCodeAt(0), 0x01000193);
        const v = value === undefined ? hashOf(other!.replace(' ', '')) : Math.round(+value * 1e5) * (sign === '-' ? -1 : 1);
        if (letter === 'Z') depth = small(v);
        h = Math.imul(h ^ v, 0x01000193);
      }
      if (plane) cut(mixBits(h), rapid || line.includes('FMAX') ? 0 : depth);
    }
    from = to;
    yield;
  }
}

/** 부품·도면 번호를 적는 말(머리글의 주석 안) 뒤의 값. 숫자가 든 세 글자부터(PART OFF · PART 1 OF 2는 번호가 아니다) */
const PART = /(?:^|[^A-Z])(?:P\/N|PART|DWG|DRAWING|품번|도번|부품|도면|品番|図番|部品|図面|零件|图号)\s*(?:NO|NUMBER|NR|번호|番号|号)?[\s.:=#-]*([^\s,;()]{3,})/;
/** 머리글(처음 4 KB)의 글 */
function headOf(bytes: Uint8Array): string {
  const cap = bytes.subarray(0, 4096);
  const head = cap.subarray(0, bytes.length > cap.length ? cap.lastIndexOf(10) + 1 || cap.length : cap.length);
  return new TextDecoder(guessEncoding(head)).decode(head).toUpperCase();
}
/** 프로그램이 스스로 적은 이름: O1234 · :1234 · BEGIN PGM 이름 · %_N_이름_MPF, 판재는 첫 설명(MPR의 KM) · PanelName(KDT XML) · frontID(PGI) */
const OWN = /^\s*(?:N\d+\s*)?(?:([O:]\d+)|(?:\d+\s+)?BEGIN PGM (\S+)|%_N_(\w+?)_[MS]PF)|<101 [^\n]*\r?\n(?:[A-Z]+="[^"\n]*"\r?\n)*?KM="([^"\n]+)"|<PANELNAME>([^<\n]+)<|\bFRONTID="([^"\n]+)"/m;
const titleIn = (bytes: Uint8Array): string | undefined => OWN.exec(headOf(bytes))?.slice(1).find((t) => t?.trim());
/** 머리글의 주석에 적힌 부품·도면 번호 */
function partIn(bytes: Uint8Array): string | undefined {
  for (const [, a, b] of headOf(bytes).matchAll(/\(([^()\r\n]*)\)|;(.*)/g)) {
    const v = PART.exec(a ?? b!)?.[1];
    if (v && /\d/.test(v)) return v;
  }
  return undefined;
}

/** 짝짓는 데 쓰는 손자국(partsOf를 지난 것도) */
type Marked = Pick<Sketch, 'top' | 'same' | 'panel'> & { lines: Hashes };
type Both<T> = readonly [readonly T[], readonly T[]];

/** 이름이 다른 짝: [a, b, 같은 좌표 줄의 몫(글이 같으면 null, 이름과 부품으로 정했으면 'name')] */
type ContentPair = [number, number, number | null | 'name'];

/** 두 폴더의 모든 파일에서 줄마다 그것이 든 파일의 수(두 폴더 가운데 큰 쪽)를 세어, 흔한 줄일수록 가볍게 겹침을 잰다 */
export function shares(sketches: Both<Marked>): { weight(h: number): number; share(x: Marked, y: Marked): number } {
  const [ca, cb] = sketches.map((all) => {
    const m = new Map<number, number>();
    for (const s of all) for (const h of s.lines) m.set(h, (m.get(h) ?? 0) + 1);
    return m;
  }) as [Map<number, number>, Map<number, number>];
  const weight = (h: number): number => 1 / Math.max(ca.get(h) ?? 1, cb.get(h) ?? 1);
  return {
    weight,
    /** 같은 줄의 무게 ÷ 어느 한쪽에라도 있는 줄의 무게 */
    share(x, y) {
      const top = Math.min(x.top, y.top);
      const [p, q] = [x.lines, y.lines];
      let [i, j, both, all, n] = [0, 0, 0, 0, 0];
      while (i < p.length || j < q.length) {
        const h = Math.min(p[i] ?? Infinity, q[j] ?? Infinity);
        if (h > top) break;
        const w = weight(h);
        const [inX, inY] = [p[i] === h, q[j] === h];
        all += w;
        if (inX && inY) (both += w), n++;
        if (inX) i++;
        if (inY) j++;
      }
      // 같은 줄이 셋보다 적으면 우연일 수 있다
      return n < 3 ? 0 : both / all;
    },
  };
}

/** 이만큼 많은 줄이 겹치면 우연히 같은 좌표가 아니라 같은 가공이다(사본 · 고친 판) */
const MANY = 12;
/** partsOf를 지난 손자국: 줄에 높이와 부품을 붙인 것(작은 것부터)과 저마다 나온 수 */
interface PartSketch extends Pick<Sketch, 'top' | 'same' | 'panel'> {
  lines: Float64Array;
  count: ReadonlyMap<number, number>;
}
/** partsOf의 결과 */
export interface Parts {
  sketches: [PartSketch[], PartSketch[]];
  /** 나오는 차례대로 읽은 그 파일의 줄(cutMarks)을 sketches와 같은 값으로 */
  mark(side: 0 | 1, i: number, marks: Float64Array): Float64Array;
  /** 그 파일의 부품(양쪽에 다 있는 것만, 아니면 -1) */
  home(side: 0 | 1, i: number): number;
  /** 폴더를 뺀 이름(nameKey) */
  name(side: 0 | 1, i: number): string;
  /** 두 파일이 저마다 양쪽에 다 있는 다른 부품의 것인가 */
  apart(i: number, j: number): boolean;
  /** 598차: 이름과 적힌 번호가 말하는 두 파일의 사이(Tie) */
  tie(i: number, j: number): Bond;
  /** 이름이 말하는 것(part-name.ts) */
  told: Told;
  /** 이름은 같은 부품인데 머리글의 부품 번호가 다른가(번호를 다시 쓴 다른 부품일 수 있다) */
  odd(i: number, j: number): boolean;
  /** 두 파일에 함께 있고 저마다 그 부품에만 있는 줄의 수 */
  proof(i: number, j: number): number;
  /** 이름 말고도 같은 부품이라고 하는 것: 머리글의 부품 번호나, 저마다 하나뿐인 프로그램 이름 */
  sworn(i: number, j: number): boolean;
}
/**
 * 두 파일의 이름과 적힌 번호가 말하는 것: 'same' 같은 부품, 'clash' 다른 부품(어느 하나는 양쪽에 다 있는 부품이거나, 이름과 번호가 서로 다르게 말한다),
 * 'free' 이름이 다르지만 둘 다 한쪽에만 있음(이름을 바꾼 부품일 수 있다), '' 모름
 */
type Bond = 'same' | 'clash' | 'free' | '';
/**
 * 589차: 어느 파일들이 한 부품의 것인가. 부품이 달라도 좌표가 같은 줄(고정 구멍·면취처럼 한쪽에서 두 부품 넘게 걸친 줄)은 그 부품 안에서만 같은 줄로 본다 — 전에는 그런 줄 서넛이
 * 작은 파일의 절반을 넘으면 다른 부품이 한 묶음으로 붙거나, 어느 것인지 몰라 바른 짝까지 짓지 못했다.
 *
 * - 한쪽의 여러 파일에 나오는 줄은 먼저 그때의 높이로 가른다(센터 드릴과 드릴, 두께가 다른 판). 같은 높이가 두 쪽에 다 있을 때만 — 깊이를 고친 것은 좌표로 본다
 * - 한 부품으로 보는 것: ① 이름이나 머리글의 번호가 같은 부품이라고 하는 파일들(part-name.ts — 두 쪽을 함께. 한 부품에 번호가 둘 이상 섞였으면 이름은 보지 않는다) ② 양쪽에 하나씩만 있는 줄이 셋 이상, 짧은 쪽의 열에 셋 이상 겹치는 두 파일 ③ 어느 쪽에 있든 줄이 열둘 이상, 짧은 쪽의 절반 넘게 겹치는 두 파일(둥근 수의 자리 몇은 우연히도 겹친다).
 *   ②와 ③은 이름이 다른 부품이라고 하면 하지 않는다(598차 — 다른 부품을 베껴 고친 새 부품)
 * - 그래도 저쪽이 없는 덩이는, 그 줄이 저쪽에 더 많이 나오는 부품이 하나뿐이고 그것을 바라는 덩이가 모두 들어가도 남지 않으면 그 부품의 것이다. 아니면 그런 덩이끼리만 견준다
 *
 * 적힌 것이 없고 걸친 줄도 없으면 전과 같다. 줄마다 그것이 든 파일의 수만큼만 본다
 */
export function partsOf(names: Both<string>, sketches: Both<Sketch>): Parts {
  const n = sketches[0].length;
  const all = [...sketches[0], ...sketches[1]];
  /** 어느 쪽인가 */
  const sideOf = (k: number): 0 | 1 => (k < n ? 0 : 1);
  // 한쪽의 두 파일 넘게 든 줄
  const crowd = new Set<number>();
  for (const list of sketches) {
    const seen = new Set<number>();
    for (const x of list) for (const h of x.lines) (seen.has(h) ? crowd : seen).add(h);
  }
  // 그 줄의 높이 가운데 두 쪽에 다 있는 것
  const deep = (list: readonly Sketch[], keep?: ReadonlySet<number>): Set<number> => {
    const l = new Set<number>();
    for (const x of list) for (const m of x.marks) if (m % ROOM && crowd.has(lineOf(m)) && (!keep || keep.has(m))) l.add(m);
    return l;
  };
  const both = deep(sketches[1], deep(sketches[0]));
  const plain = (m: number): number => (both.has(m) ? m : lineOf(m) * ROOM);
  /** 파일마다 줄과 나온 수 */
  const own = all.map((x) => {
    const c = new Map<number, number>();
    x.marks.forEach((m, q) => c.set(plain(m), (c.get(plain(m)) ?? 0) + x.times[q]!));
    return c;
  });

  const root = all.map((_, k) => k);
  const find = (k: number): number => {
    while (root[k] !== k) k = root[k] = root[root[k]!]!;
    return k;
  };
  const join = (x: number, y: number): void => {
    root[find(x)] = find(y);
  };
  // 이름과 번호가 말하는 부품(두 쪽에서 같은 부품이면 같은 글, 모르면 '')과 그것이 두 쪽에 다 있는가
  const told = namesOf(names);
  const number = numbersOf([0, 1].map((s) => [...new Set(sketches[s as 0 | 1].flatMap((x) => x.part ?? []))]) as [string[], string[]]);
  const noted = all.map((x, k) => (x.part === undefined ? '' : number(sideOf(k), x.part)));
  const said = all.map((_, k) => told.part(sideOf(k), k - sideOf(k) * n));
  const twoSided = (list: readonly string[]): Set<string> => {
    const old = new Set(list.slice(0, n));
    return new Set(list.slice(n).filter((t) => t && old.has(t)));
  };
  const [bothNoted, bothSaid] = [twoSided(noted), twoSided(said)];
  const differ = (list: readonly string[], both: ReadonlySet<string>, x: number, y: number): boolean => !!list[x] && !!list[y] && list[x] !== list[y] && (both.has(list[x]!) || both.has(list[y]!));
  const clash = (x: number, y: number): boolean => differ(noted, bothNoted, x, y) || differ(said, bothSaid, x, y);
  const inside = new Map<string, string | null>();
  said.forEach((t, k) => {
    if (t && noted[k]) inside.set(t, inside.has(t) && inside.get(t) !== noted[k] ? null : noted[k]!);
  });
  const named = new Map<string, number>();
  all.forEach((_, k) => {
    // 이름이 한쪽에만 있으면 둔 폴더로 묶는다(이름이 다른 부품이라고 하지는 않는다)
    const folder = !noted[k] && !bothSaid.has(said[k]!) && told.folder(sideOf(k), k - sideOf(k) * n);
    for (const t of [noted[k] && `h/${noted[k]}`, said[k] && inside.get(said[k]!) !== null && `p/${said[k]}`, folder && `d/${folder}`]) {
      if (!t) continue;
      const o = named.get(t);
      if (o === undefined) named.set(t, k);
      else join(k, o);
    }
  });
  // 좌표가 많이 겹치는 것: 사본이 두 폴더에 있어도 다른 부품이 아니다(어느 것인지는 pairContents가 전처럼 가린다)
  const near = new Map<number, number>();
  const where = new Map<number, number[]>();
  all.forEach((x, k) => {
    for (const h of x.lines) {
      const v = where.get(h);
      if (v) v.push(k);
      else where.set(h, [k]);
    }
  });
  for (const v of where.values())
    if (v.length <= RARE)
      v.forEach((x, k) => {
        for (const y of v.slice(k + 1)) near.set(x * all.length + y, (near.get(x * all.length + y) ?? 0) + 1);
      });
  const least = (pair: number): number => Math.min(all[Math.floor(pair / all.length)]!.lines.length, all[pair % all.length]!.lines.length);
  const joinLike = (pair: number): void => {
    const [x, y] = [Math.floor(pair / all.length), pair % all.length];
    if (!clash(x, y)) join(x, y);
  };
  for (const [pair, c] of near) if (c >= MANY && c >= least(pair) / 2) joinLike(pair);
  // 줄 → 그 줄이 든 파일들
  const at = new Map<number, number[]>();
  own.forEach((c, k) => {
    for (const h of c.keys()) {
      const v = at.get(h);
      if (v) v.push(k);
      else at.set(h, [k]);
    }
  });
  const votes = new Map<number, number>();
  for (const [x, y] of [...at.values()].filter((v) => v.length === 2 && v[0]! < n && v[1]! >= n) as [number, number][]) {
    const pair = x * all.length + y;
    votes.set(pair, (votes.get(pair) ?? 0) + 1);
  }
  for (const [pair, c] of votes) if (c >= 3 && c >= least(pair) * 0.3) joinLike(pair);

  /** 양쪽에 다 있는 덩이 */
  const living = (): Set<number> => {
    const seen = [new Set<number>(), new Set<number>()] as const;
    all.forEach((_, k) => seen[sideOf(k)].add(find(k)));
    return new Set([...seen[0]].filter((r) => seen[1].has(r)));
  };
  let alive = living();
  /** 줄마다: 덩이마다 두 쪽에 나온 수 */
  const spread = function* (): Generator<Map<number, [number, number]>> {
    for (const [h, v] of at) {
      const m = new Map<number, [number, number]>();
      for (const k of v) {
        const c = m.get(find(k)) ?? [0, 0];
        c[sideOf(k)] += own[k]!.get(h)!;
        m.set(find(k), c);
      }
      yield m;
    }
  };
  // 저쪽이 없는 덩이마다: 줄의 수와, 그 줄이 모자란 부품들
  const lone = new Map<number, { lines: number; short: Map<number, number> }>();
  for (const m of spread())
    for (const [r, c] of m) {
      if (alive.has(r)) continue;
      const s = c[0] ? 0 : 1;
      const l = lone.get(r) ?? { lines: 0, short: new Map<number, number>() };
      lone.set(r, l);
      l.lines++;
      for (const [q, d] of m) if (alive.has(q) && d[1 - s]! - d[s]! >= c[s]!) l.short.set(q, (l.short.get(q) ?? 0) + 1);
    }
  const into = new Map<number, number>();
  for (const [r, { lines, short }] of lone) {
    const l = [...short].filter(([, c]) => c >= 3 && c >= lines / 2);
    if (l.length === 1) into.set(r, l[0]![0]);
  }
  /** 부품마다: 그런 덩이들이 바라는 줄의 수, 그 가운데 모자란 만큼을 넘지 않는 것 */
  const room = new Map<number, [number, number]>();
  for (const m of spread()) {
    const wants = new Map<number, [number, number]>();
    for (const [r, c] of m) {
      const q = into.get(r);
      if (q === undefined || !m.has(q)) continue;
      const w = wants.get(q) ?? [0, 0];
      wants.set(q, [w[0] + c[0], w[1] + c[1]]);
    }
    for (const [q, w] of wants) {
      const c = m.get(q)!;
      const f = room.get(q) ?? [0, 0];
      room.set(q, [f[0] + 1, f[1] + ([0, 1].every((s) => !w[s] || w[s]! + c[s]! <= c[1 - s]!) ? 1 : 0)]);
    }
  }
  for (const [r, q] of into) if (room.get(q)![1] >= room.get(q)![0] * 0.7) join(r, q);
  alive = living();

  // 한쪽에서 두 덩이 넘게 걸친 줄
  const common = new Set<number>();
  for (const [h, v] of at) {
    const seen: (number | undefined)[] = [];
    for (const k of v) {
      const r = find(k);
      if ((seen[sideOf(k)] ??= r) === r) continue;
      common.add(h);
      break;
    }
  }
  const home = (side: 0 | 1, i: number): number => {
    const r = find(i + side * n);
    return alive.has(r) ? r : -1;
  };
  // 줄마다 그 쪽에서 그것이 든 부품(여러 부품이면 null), 프로그램 이름마다 그 쪽에 나온 수
  const owners = sketches.map((l, s) => {
    const m = new Map<number, string | null>();
    l.forEach((x, i) => {
      const t = said[i + s * n]!;
      for (const h of x.lines) m.set(h, m.has(h) && m.get(h) !== t ? null : t);
    });
    return m;
  });
  const titles = sketches.map((l) => {
    const m = new Map<string, number>();
    for (const { title } of l) if (title) m.set(title, (m.get(title) ?? 0) + 1);
    return m;
  });
  const tag = (r: number, h: number): number => (r >= 0 && common.has(h) ? lineOf(h) * ROOM + small(Math.imul(h % ROOM, 31) + r) : h);
  return {
    sketches: ([0, 1] as const).map((s) =>
      sketches[s].map(({ top, same, panel }, i): PartSketch => {
        const count = new Map([...own[i + s * n]!].map(([h, c]) => [tag(home(s, i), h), c]));
        return { lines: Float64Array.from(count.keys()).sort(), count, top: top * ROOM + ROOM - 1, same, panel };
      }),
    ) as [PartSketch[], PartSketch[]],
    mark: (side, i, marks) => marks.map((m) => tag(home(side, i), plain(m))),
    home,
    name: (side, i) => nameKey(names[side][i]!).split('/').pop()!,
    apart: (i, j) => clash(i, j + n) || (home(0, i) >= 0 && home(1, j) >= 0 && home(0, i) !== home(1, j)),
    tie: (i, j) => {
      const [x, y] = [i, j + n];
      if (clash(x, y)) return 'clash';
      if (told.mate(0, i) === j || (said[x] && said[x] === said[y]) || (noted[x] && noted[x] === noted[y])) return 'same';
      return said[x] && said[y] ? 'free' : '';
    },
    told,
    odd: (i, j) => !!noted[i] && !!noted[j + n] && noted[i] !== noted[j + n],
    proof: (i, j) => {
      const l = new Set(sketches[1][j]!.lines);
      return sketches[0][i]!.lines.reduce((c, h) => c + (l.has(h) && owners[0]!.get(h) !== null && owners[1]!.get(h) !== null ? 1 : 0), 0);
    },
    sworn: (i, j) => {
      const [x, y] = [i, j + n];
      const alone = (t: string): boolean => !fromName(t, names[0][i]!) && !fromName(t, names[1][j]!);
      if (noted[x] && noted[y]) return noted[x] === noted[y] && alone(all[x]!.part!);
      const t = all[x]!.title;
      return t !== undefined && t === all[y]!.title && titles[0]!.get(t) === 1 && titles[1]!.get(t) === 1 && alone(t);
    },
  };
}

/** 둘째 후보보다 뚜렷이 가까운가(똑같이 가까운 사본 둘이면 아니다) */
const clear = (best: number, next: number): boolean => next <= 0.6 * best || 1 - best < 0.5 * (1 - next);

/** 짝을 정하지 못한 까닭(598차): 저쪽의 어느 파일들(to) 때문인가 */
export interface Doubt {
  /**
   * 'name' 이름은 맞지만 내용이 다르거나 어느 부품에나 있는 줄만 같음 · 'near' 이름은 맞지만 이미 짝지은 다른 파일과 뚜렷이 더 가까움 · 'number' 이름은 맞지만 머리글의 부품 번호가 다름 ·
   * 'content' 내용은 같지만 이름이 다른 부품 ·
   * 'split' 이름은 앞엣것에 맞지만 내용은 뒤엣것에 더 가까움 · 'twin' 비슷하게 가까운 것이 둘 · 'rival' 저쪽 파일에 비슷하게 가까운 것이 또 있거나 절반보다 덜 같음
   */
  why: 'name' | 'near' | 'number' | 'content' | 'split' | 'twin' | 'rival';
  to: readonly number[];
  /** to마다 같은 좌표 줄의 몫(글이 같으면 null) */
  shares: readonly (number | null)[];
}
/** 이름까지 맞으면 이만큼만 같아도 짝이다(그 파일을 많이 고침). 그 부품에만 있는 줄이 셋 넘을 때 */
const SOME = 0.2;
/** 이름이 다른 부품이 이보다 덜 같으면 다른 부품끼리도 그만큼 닮지 않았는지 본다(비슷한 부품은 절반쯤 같다) */
const ALIKE = 0.75;
/** 이보다 덜 같으면 내용이 아무 말도 하지 않는다 */
const FAR = 0.1;
/** 이름 쪽에서 짝짓기에 주는 것(598차) */
export interface Names {
  parts: Omit<Parts, 'sketches' | 'mark'>;
  /** 이미 지은 짝 */
  known: readonly (readonly [number, number])[];
  /** 파일 이름은 같은데 내용이 거의 다른 짝(583차의 「이름만 같음」)과, 이름이 부품을 가리켜 그래도 짝으로 볼 수 있는가. 다른 파일이 내용으로 나서지 않을 때만 짝이다 */
  weak: ReadonlyMap<number, readonly [to: number, sure: boolean]>;
  /** 정하지 못한 까닭을 적을 곳(쪽마다) */
  doubt: readonly [Map<number, Doubt>, Map<number, Doubt>];
}

/**
 * 내용으로 짝짓기. sketches = 두 폴더의 모든 파일(이름이 같은 짝도 — 어느 줄이 흔한지 세는 데 쓴다), a·b = 짝이 없는 파일의 차례 번호.
 *
 * 598차: names가 있으면 이름이 말하는 것(Bond · Told.mate)과 견줘 둘이 어긋나지 않을 때만 짝짓고, 정하지 못한 것은 까닭을 적는다
 * - 이름이 다른 부품이라고 하거나 머리글의 부품 번호가 다르면 내용이 같아도 짝짓지 않는다(베껴 고친 새 부품, 어느 부품에나 있는 고정 구멍)
 * - 부품과 공정의 이름이 모두 맞으면 열에 아홉, 그 부품에만 있는 줄이나 머리글의 번호·프로그램 이름까지 맞으면 절반(둘 다면 다섯에 하나)만 같아도 짝이다.
 *   다른 공정이 뚜렷이 가까우면(공정 번호가 밀림) 이름을 따르지 않는다. 같은 부품의 다른 파일이 이미 짝이면(settled) 나머지는 절반만 같아도 된다
 * - 이름만 바뀐 부품이면 그 부품에만 있는 줄이 셋 넘게 같고, 다른 부품끼리의 닮음(kin)보다 뚜렷이 가깝고, 그 부품의 파일 둘 넘게가(또는 하나뿐인 파일이) 함께 옮겨 가야 한다
 * - 이름만 맞고 내용이 다르면(다시 짠 공정) 짝짓지 않는다. 파일 이름이 부품을 가리키고 두 폴더에 하나씩일 때만(weak) 「이름만 같음」이다
 */
export function pairContents(sketches: Both<Marked>, a: readonly number[], b: readonly number[], names?: Names): ContentPair[] {
  const out: ContentPair[] = [];
  const done = [new Set<number>(), new Set<number>()] as const;
  const parts = names?.parts;
  const { weight, share } = shares(sketches);
  const seen = new Map<number, number>();
  /** 두 파일의 겹친 몫(한 번만 센다) */
  const close = (i: number, j: number): number => {
    const k = i * sketches[1].length + j;
    let v = seen.get(k);
    if (v === undefined) seen.set(k, (v = share(sketches[0][i]!, sketches[1][j]!)));
    return v;
  };
  const free = [new Set(a), new Set(b)] as const;
  const weak = [new Map([...(names?.weak ?? [])].map(([i, [j]]) => [i, j])), new Map([...(names?.weak ?? [])].map(([i, [j]]) => [j, i]))] as const;
  /** 이름이 맞는 저쪽 파일(이미 다른 짝에 든 것은 빼고) */
  const mateOf = (s: 0 | 1, i: number): number => {
    const m = parts?.told.mate(s, i) ?? -1;
    const k = m >= 0 ? m : (weak[s].get(i) ?? -1);
    return free[s ? 0 : 1].has(k) ? k : -1;
  };
  const take = (i: number, j: number, s: ContentPair[2]): void => {
    out.push([i, j, s]);
    done[0].add(i);
    done[1].add(j);
  };
  const open = (i: number, j: number): boolean => !done[0].has(i) && !done[1].has(j);
  const equal = (i: number, j: number): boolean => !!sketches[0][i]!.same && sketches[0][i]!.same === sketches[1][j]!.same && sketches[0][i]!.panel === sketches[1][j]!.panel;
  /** 줄마다 그것이 든 두 쪽의 파일들(열여섯까지) */
  let held: Map<number, [side: 0 | 1, i: number][]> | null = null;
  const holders = (): ReadonlyMap<number, readonly [side: 0 | 1, i: number][]> => {
    if (held) return held;
    held = new Map();
    for (const k of [0, 1] as const)
      sketches[k].forEach((x, q) => {
        for (const h of x.lines) {
          const v = held!.get(h);
          if (!v) held!.set(h, [[k, q]]);
          else if (v.length <= 2 * RARE) v.push([k, q]);
        }
      });
    return held;
  };
  /** 그 파일(짝이 될 to 말고)이 두 쪽의 다른 부품과 가장 많이 겹치는 몫 */
  const kin = (s: 0 | 1, i: number, to: number): number => {
    const where = holders();
    const n = sketches[0].length;
    const [mine, theirs] = [parts!.told.part(s, i), parts!.told.part(s ? 0 : 1, to)];
    const votes = new Map<number, number>();
    for (const h of sketches[s][i]!.lines) {
      const v = where.get(h)!;
      if (v.length <= 2 * RARE) for (const [k, q] of v) if (parts!.told.part(k, q) !== mine && parts!.told.part(k, q) !== theirs) votes.set(k * n + q, (votes.get(k * n + q) ?? 0) + weight(h));
    }
    const top = [...votes].sort((p, q) => q[1] - p[1] || p[0] - q[0]).slice(0, RARE);
    return top.reduce((m, [k]) => Math.max(m, share(sketches[s][i]!, k < n ? sketches[0][k]! : sketches[1][k - n]!)), 0);
  };
  /** 이름이 내용의 짝을 막는가 */
  const barred = (i: number, j: number): boolean => {
    if (!parts || (sketches[0][i]!.lines.length < 3 && equal(i, j))) return false;
    const tie = parts.tie(i, j);
    if (tie === 'clash' || parts.odd(i, j)) return true;
    // 같은 줄이 어느 부품에나 있는 줄(고정 구멍 · 비슷한 부품들의 같은 자리)뿐이면 거의 다 같아야 한다. 이름이 다르면 그래도 아니다
    if (parts.proof(i, j) < 3 && !parts.sworn(i, j) && (tie === 'free' || close(i, j) < 0.9)) return true;
    if (tie === 'free' && close(i, j) < ALIKE && !clear(close(i, j), Math.max(kin(0, i, j), kin(1, j, i)))) return true;
    // 이름이 맞는 파일이 따로 있고 그것과도 닮았거나, 이름의 남은 말도 부품일 수 있다
    const [m, k] = [mateOf(0, i), mateOf(1, j)];
    const loose = parts.told.loose(0, i) || parts.told.loose(1, j);
    const split = (m >= 0 && m !== j) || (k >= 0 && k !== i);
    return split && (loose || (tie === 'same' && parts.proof(i, j) < 3) || (m >= 0 && m !== j && close(i, m) >= FAR) || (k >= 0 && k !== i && close(k, j) >= FAR));
  };
  // 글이 같은 것: 양쪽에 하나씩일 때만(사본이 여럿이면 어느 것인지 모른다). 같은 부품 안에서 이름까지 같은 것, 같은 부품 안의 것, 통틀어의 차례로 — 고정 구멍뿐인 파일은 부품이 달라도 글이 같을 수 있다
  for (const turn of parts ? [2, 1, 0] : [0]) {
    const same = [a, b].map((list, k) => {
      const m = new Map<string, number>();
      for (const i of list) {
        const s = sketches[k]![i]!;
        const home = turn ? parts!.home(k as 0 | 1, i) : 0;
        const key = `${home} ${s.panel}${s.same}${turn > 1 ? parts!.name(k as 0 | 1, i) : ''}`;
        if (s.same && home >= 0 && !done[k]!.has(i)) m.set(key, m.has(key) ? -1 : i);
      }
      return m;
    });
    for (const [key, i] of same[0]!) {
      const j = same[1]!.get(key);
      if (i < 0 || j === undefined || j < 0 || (sketches[0][i]!.lines.length > 2 && parts?.apart(i, j)) || barred(i, j)) continue;
      take(i, j, null);
    }
  }
  const at = new Map<number, number[]>();
  for (const j of b)
    if (!done[1].has(j))
      for (const h of sketches[1][j]!.lines) {
        const v = at.get(h);
        if (!v) at.set(h, [j]);
        else if (v.length <= RARE) v.push(j);
      }
  type Best = [to: number, top: number, next: number, second: number];
  // 이름이 다른 부품이라고 하지 않는 것과, 하는 것(까닭을 적는 데만)
  const best = [new Map<number, Best>(), new Map<number, Best>()] as const;
  const other = [new Map<number, Best>(), new Map<number, Best>()] as const;
  const note = (to: Map<number, Best>, i: number, j: number, s: number): void => {
    const [k, top, next, second] = to.get(i) ?? [-1, 0, 0, -1];
    to.set(i, s > top ? [j, s, top, k] : s > next ? [k, top, s, j] : [k, top, next, second]);
  };
  for (const i of a) {
    if (done[0].has(i)) continue;
    const votes = new Map<number, number>();
    for (const h of sketches[0][i]!.lines) {
      const v = at.get(h);
      if (v && v.length <= RARE) for (const j of v) votes.set(j, (votes.get(j) ?? 0) + weight(h));
    }
    // 판과 프로그램은 같은 줄(가공 하나와 좌표 줄)이 없어 후보가 되지 않는다
    const list = [...votes].sort((p, q) => q[1] - p[1] || p[0] - q[0]);
    for (const [j] of list.slice(0, RARE)) {
      const s = close(i, j);
      const to = parts?.tie(i, j) === 'clash' ? other : best;
      note(to[0], i, j, s);
      note(to[1], j, i, s);
    }
  }
  // 이름이 다른 부품이라도 그것의 이름이 맞는 파일이 따로 있으면 이름이 서로 바뀐 것일 수 있다(베낀 새 부품에는 그런 파일이 없다)
  const beaten = (side: 0 | 1, i: number, s: number): boolean =>
    [best, other].some((to) => {
      const [k, top] = to[side].get(i) ?? [-1, 0];
      return top > s && top >= 0.5 && clear(top, s) && (to === best || mateOf(side ? 0 : 1, k) >= 0);
    });
  if (parts) {
    // 부품과 공정의 이름이 맞는 것. 같은 부품의 다른 공정이 뚜렷이 가까우면 아래에서 내용으로 가린다
    for (const i of a) {
      const j = mateOf(0, i);
      if (j < 0 || !open(i, j) || parts.tie(i, j) !== 'same') continue;
      const s = close(i, j);
      if (!parts.odd(i, j) && (s >= 0.9 || (s >= 0.5 && (parts.sworn(i, j) || parts.proof(i, j) > 2)) || (s >= SOME && parts.sworn(i, j) && parts.proof(i, j) > 2)) && !beaten(0, i, s) && !beaten(1, j, s)) take(i, j, s);
    }
  }
  for (const [i, [j, s, next]] of best[0]) {
    if (!open(i, j)) continue;
    const [k, , far] = best[1].get(j) ?? [-1, 0, 0];
    if (k === i && s >= 0.5 && clear(s, Math.max(next, far)) && !barred(i, j)) take(i, j, s);
  }
  if (!names || !parts) return out;
  // 그 부품의 다른 파일이 그 부품에만 있는 줄로 이미 짝이면, 이름이 맞는 나머지는 어느 부품에나 있는 줄이 절반만 같아도 짝이다
  const settled = new Set([...names.known, ...out].flatMap(([i, j]) => (parts.tie(i, j) === 'same' && parts.proof(i, j) > 2 && close(i, j) >= 0.5 && parts.told.part(0, i) ? [parts.told.part(0, i)] : [])));
  for (const i of a) {
    const j = mateOf(0, i);
    if (j < 0 || !open(i, j) || parts.tie(i, j) !== 'same' || parts.odd(i, j) || !settled.has(parts.told.part(0, i))) continue;
    const s = close(i, j);
    if ((s >= 0.5 || (s >= SOME && parts.proof(i, j) > 2)) && !beaten(0, i, s) && !beaten(1, j, s)) take(i, j, s);
  }
  const count = (l: readonly string[]): Map<string, number> => l.reduce((m, t) => m.set(t, (m.get(t) ?? 0) + 1), new Map<string, number>());
  const partOf = (s: 0 | 1, i: number): string => parts.told.part(s, i);
  const files = ([0, 1] as const).map((s) => count(sketches[s].map((_, i) => partOf(s, i))));
  /** 그 부품의 파일이 그것 하나뿐인가 */
  const single = (s: 0 | 1, i: number): boolean => !partOf(s, i) || files[s]!.get(partOf(s, i)) === 1;
  // 폴더 안에 사본이 있던 낱개 파일: 그 줄이 든 다른 파일이 모두 짝을 찾았으면 남은 것끼리다
  const placed = [new Set(names.known.map(([i]) => i)), new Set(names.known.map(([, j]) => j))] as const;
  const left = (i: number, j: number): number => {
    const l = new Set(sketches[1][j]!.lines);
    return sketches[0][i]!.lines.filter((h) => l.has(h) && holders().get(h)!.every(([k, q]) => q === (k ? j : i) || done[k].has(q) || placed[k].has(q))).length;
  };
  for (const [i, [j, s, next]] of best[0]) {
    const back = best[1].get(j);
    if (open(i, j) && back?.[0] === i && (s >= ALIKE || (s >= 0.5 && single(0, i) && single(1, j))) && clear(s, Math.max(next, back[2])) && parts.tie(i, j) !== 'same' && !parts.odd(i, j) && mateOf(0, i) < 0 && mateOf(1, j) < 0 && left(i, j) > 2) take(i, j, s);
  }
  // 양쪽에 다 있는 부품의 폴더에서 다른 곳으로 옮기며 이름까지 바꾼 파일: 이름이 맞는 파일이 어느 쪽에도 없고 거의 다 같을 때만(베껴 고친 새 부품은 덜 같다)
  for (const [i, [j, s, next]] of other[0]) {
    const back = other[1].get(j);
    const rest = Math.max(next, back?.[2] ?? 0, best[0].get(i)?.[1] ?? 0, best[1].get(j)?.[1] ?? 0);
    if (open(i, j) && back?.[0] === i && (s >= 0.9 || equal(i, j)) && clear(s, rest) && !parts.odd(i, j) && (single(0, i) || single(1, j)) && parts.told.mate(0, i) < 0 && parts.told.mate(1, j) < 0 && parts.proof(i, j) > 2) take(i, j, equal(i, j) ? null : s);
  }
  // 이름이 바뀐 부품이면 그 파일들이 한 부품으로 옮겨 간다. 파일 여럿 가운데 하나만 맞거나 두 부품으로 갈리면 베낀 파일일 수 있다
  const renamed = out.filter((t): t is [number, number, number | null] => parts.tie(t[0], t[1]) === 'free' && !parts.sworn(t[0], t[1]));
  // 부품은 정하지 못했어도 경로의 말이 모두 맞는 짝(P1과 P1A가 다 부품일 때의 P1B/OP30 → P1C/OP30)도 함께 옮겨 간 것으로 센다
  const along = [...names.known, ...out].filter(([i, j]) => parts.told.mate(0, i) === j && partOf(0, i) && partOf(1, j) && partOf(0, i) !== partOf(1, j));
  const moves = count([...renamed, ...along].map(([i, j]) => `${partOf(0, i)}\n${partOf(1, j)}`));
  const rival = (s: 0 | 1, p: string, q: string): number => [...moves].reduce((m, [k, c]) => (k.split('\n')[s] === p && k.split('\n')[s ? 0 : 1] !== q ? Math.max(m, c) : m), 0);
  for (const pair of renamed) {
    const [i, j, share] = pair;
    const [p, q] = [partOf(0, i), partOf(1, j)];
    const c = moves.get(`${p}\n${q}`)!;
    if ((c > 1 || (single(0, i) && single(1, j))) && c > rival(0, p, q) && c > rival(1, q, p)) continue;
    out.splice(out.indexOf(pair), 1);
    done[0].delete(i);
    done[1].delete(j);
    names.doubt[0].set(i, { why: 'content', to: [j], shares: [share] });
    names.doubt[1].set(j, { why: 'content', to: [i], shares: [share] });
  }
  // 부품을 가리키는 파일 이름이 두 폴더에 하나씩이면, 내용이 거의 달라도 짝이 없는 다른 파일이 내용으로 나서지 않는 한 그 짝이다
  const claimed = (s: 0 | 1, i: number, not: number): boolean =>
    [best[s].get(i), other[s].get(i)].some((l) => !!l && [[l[0], l[1]], [l[3], l[2]]].some(([k, v]) => k! >= 0 && k !== not && v! >= FAR && !done[s ? 0 : 1].has(k!) && (v! >= 0.5 || parts.proof(s ? k! : i, s ? i : k!) > 2)));
  for (const [i, [j, sure]] of names.weak) if (sure && open(i, j) && free[0].has(i) && free[1].has(j) && !names.doubt[0].has(i) && !names.doubt[1].has(j) && !claimed(0, i, j) && !claimed(1, j, i)) take(i, j, 'name');
  for (const s of [0, 1] as const) {
    const o = s ? 0 : 1;
    for (const i of s ? b : a) {
      if (done[s].has(i) || names.doubt[s].has(i)) continue;
      const m = mateOf(s, i);
      const pair = (j: number): [number, number] => (s ? [j, i] : [i, j]);
      const name = m >= 0 && !done[o].has(m) ? m : -1;
      const l = [best[s].get(i), other[s].get(i)]
        .flatMap((v): [number, number][] => (v ? [[v[0], v[1]], [v[3], v[2]]] : []))
        // 절반보다 덜 같으면 그 부품에만 있는 줄이 셋 넘을 때만(많이 고친 것일 수 있다)
        .filter(([k, v]) => k >= 0 && !done[o].has(k) && (v >= 0.5 || (v >= SOME && parts.proof(...pair(k)) > 2)))
        .sort((x, y) => y[1] - x[1]);
      const [k, top] = l[0] ?? [-1, 0];
      const same = (j: number): number | null => (equal(...pair(j)) ? null : close(...pair(j)));
      const tell = (why: Doubt['why'], ...to: number[]): void => void names.doubt[s].set(i, { why, to, shares: to.map(same) });
      if (name >= 0 && k >= 0 && k !== name) tell('split', name, k);
      else if (name >= 0) tell(parts.odd(...pair(name)) ? 'number' : close(...pair(name)) >= 0.5 && (parts.proof(...pair(name)) > 2 || parts.sworn(...pair(name))) ? 'near' : 'name', name);
      else if (l.length > 1 && !clear(top, l[1]![1])) tell('twin', k, l[1]![0]);
      else if (k >= 0) tell(['clash', 'free'].includes(parts.tie(...pair(k))) ? 'content' : 'rival', k);
    }
  }
  return out;
}

/** 하나와 여럿(585차): 한쪽(side)의 프로그램 하나 whole과 저쪽의 프로그램들 parts */
export interface Chain {
  side: 0 | 1;
  whole: number;
  parts: number[];
}

/**
 * 하나로 합친 것으로 보이는 프로그램과 그 조각의 후보. free = 짝이 없는 프로그램, pairs = 이미 지은 짝(합친 프로그램이 조각 하나와 짝지어졌을 수 있다 — 이름을 물려받거나 가장 큰 조각과
 * 닮아서). 양쪽에 드문 줄이 겹치는 것만 보므로 모든 짝을 견주지 않는다
 */
export function guessChains(sketches: Both<Marked>, free: readonly [readonly number[], readonly number[]], pairs: readonly (readonly [number, number])[]): Chain[] {
  const out: Chain[] = [];
  for (const side of [0, 1] as const) {
    const other = side ? 0 : 1;
    const [mine, theirs] = [sketches[side], sketches[other]];
    const at = new Map<number, number[]>();
    for (const j of free[other])
      for (const h of theirs[j]!.lines) {
        const v = at.get(h);
        if (!v) at.set(h, [j]);
        else if (v.length <= RARE) v.push(j);
      }
    if (!at.size) continue;
    const mate = new Map(pairs.map((p) => [p[side], p[other]]));
    for (const i of [...free[side], ...mate.keys()]) {
      const w = mine[i]!;
      const m = mate.get(i);
      if (w.panel || (m !== undefined && theirs[m]!.same === w.same)) continue;
      const votes = new Map<number, number>();
      for (const h of w.lines) for (const j of at.get(h) ?? []) votes.set(j, (votes.get(j) ?? 0) + 1);
      // 두 손자국이 함께 아는 해시 가운데 겹치는 몫(긴 파일에서는 몇 줄뿐이라 넉넉히 본다)
      const parts = [...votes].filter(([j, n]) => {
        const s = theirs[j]!;
        const top = Math.min(w.top, s.top);
        let all = 0;
        while (all < s.lines.length && s.lines[all]! <= top) all++;
        return n >= all * 0.3;
      });
      const list = parts.map(([j]) => j);
      if (m !== undefined) list.push(m);
      if (list.length > 1) out.push({ side, whole: i, parts: list });
    }
  }
  return out;
}

/** 줄마다의 수 */
const countOf = (list: readonly Hashes[]): Map<number, number> => {
  const m = new Map<number, number>();
  for (const l of list) for (const h of l) m.set(h, (m.get(h) ?? 0) + 1);
  return m;
};

/** 거의 줄지 않는 차례인가: 어긋난 몫 = 1 − (가장 길게 줄지 않는 부분 차례 ÷ 전체)이 열에 하나까지 */
function climbs(seen: readonly number[]): boolean {
  const ends: number[] = [];
  for (const r of seen) {
    let [lo, hi] = [0, ends.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid]! > r) hi = mid;
      else lo = mid + 1;
    }
    ends[lo] = r;
  }
  return ends.length >= seen.length * 0.9;
}

/**
 * 조각들을 차례로 이으면 합친 프로그램과 거의 같은가: 이을 차례(parts의 차례 번호 — 들지 않는 조각은 뺀다)와 겹친 몫, 아니면 null. 인수는 좌표 줄(cutMarks → partsOf). 아주 다르거나 분명하지 않으면 잇지 않는다:
 * - 조각마다 줄의 절반 넘게(셋 이상) 합친 것에 있고, 합친 것과 조각 모두의 줄이 저마다 열에 일곱 넘게 서로 있다(같은 줄은 수만큼만 센다)
 * - 조각을 하나라도 빼면 그 조각의 줄 절반 넘게가 합친 것에서 짝을 잃는다(같은 조각의 사본이 둘이면 어느 것인지 모른다)
 * - 한 조각에만 있는 줄들이 합친 것에서 조각의 차례대로 나온다(열에 하나까지 어긋남. 합친 것에 더 여러 번 나오는 줄은 어느 것이 남았는지 몰라 보지 않는다 — 589차). parts의 차례(이름의 차례)가 맞으면 그대로, 아니면 그 줄들이 있는 자리의 차례
 */
export function chainOrder(whole: Hashes, parts: readonly Hashes[]): { order: number[]; score: number } | null {
  const w = countOf([whole]);
  const inside = (p: Hashes): number => {
    let n = 0;
    for (const [h, k] of countOf([p])) n += Math.min(k, w.get(h) ?? 0);
    return n;
  };
  const take = parts.flatMap((p, k) => {
    const n = inside(p);
    return n >= 3 && n >= p.length / 2 ? [k] : [];
  });
  if (take.length < 2) return null;
  const all = countOf(take.map((k) => parts[k]!));
  let both = 0;
  for (const [h, n] of all) both += Math.min(n, w.get(h) ?? 0);
  const total = take.reduce((n, k) => n + parts[k]!.length, 0);
  if (both < whole.length * 0.7 || both < total * 0.7) return null;
  for (const k of take) {
    let own = 0;
    for (const [h, n] of countOf([parts[k]!])) {
      const [x, y] = [w.get(h) ?? 0, all.get(h)!];
      own += Math.min(x, y) - Math.min(x, y - n);
    }
    if (own < parts[k]!.length / 2) return null;
  }
  // 한 조각에만 있는 줄 → 그 조각
  const owner = new Map<number, number>();
  for (const k of take) for (const h of new Set(parts[k]!)) owner.set(h, owner.has(h) ? -1 : k);
  const seen = [...whole].map((h) => (w.get(h)! > (all.get(h) ?? 0) ? -1 : (owner.get(h) ?? -1))).filter((k) => k >= 0);
  const fits = (order: readonly number[]): boolean => {
    const rank = new Map(order.map((k, r) => [k, r]));
    return climbs(seen.map((k) => rank.get(k)!));
  };
  const score = (2 * both) / (whole.length + total);
  if (fits(take)) return { order: take, score };
  const spots = new Map<number, number[]>(take.map((k) => [k, []]));
  seen.forEach((k, i) => spots.get(k)!.push(i));
  if ([...spots.values()].some((s) => s.length < 3)) return null;
  const mid = (k: number): number => spots.get(k)![spots.get(k)!.length >> 1]!;
  const order = [...take].sort((x, y) => mid(x) - mid(y));
  return fits(order) ? { order, score } : null;
}

/** 확인한 것 가운데 분명한 것: 드는 파일마다 가장 가깝고 둘째보다 뚜렷이 가까운 것(비슷하게 합친 것이 둘이면 어느 것인지 모른다) */
export function pickChains(list: readonly (Chain & { score: number })[]): Chain[] {
  const best = new Map<string, [number, number]>();
  const keys = (c: Chain): string[] => [`${c.side}/${c.whole}`, ...c.parts.map((j) => `${c.side ? 0 : 1}/${j}`)];
  for (const c of list)
    for (const k of keys(c)) {
      const [top, next] = best.get(k) ?? [0, 0];
      best.set(k, c.score > top ? [c.score, top] : [top, Math.max(next, c.score)]);
    }
  return list.filter((c) =>
    keys(c).every((k) => {
      const [top, next] = best.get(k)!;
      return c.score === top && (!next || clear(top, next));
    }),
  );
}

/** 덩이(586차): 짝 하나, 585차의 하나와 여럿, 또는 짝이 없는 프로그램 하나 — [바꾸기 전 차례 번호들, 바뀐 뒤 차례 번호들] */
export type Block = readonly [readonly number[], readonly number[]];
/** 파일의 좌표 줄: 다른 해시를 작은 것부터, 다 담지 못했으면 마지막 해시(Sketch와 같다) */
type Lines = Pick<PartSketch, 'lines' | 'top' | 'count'>;

/** 정렬한 해시에서 top까지의 수 */
const upTo = (l: Hashes, top: number): number => {
  let [lo, hi] = [0, l.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (l[mid]! <= top) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/** 쪽과 차례 번호로 파일의 좌표 줄(cutLines)을 준다 */
type Cuts = (side: 0 | 1, i: number) => Hashes;

/**
 * 여럿과 여럿의 후보: 덩이 안에서 짝을 찾지 못한 줄이 저쪽 어느 덩이의 짝을 찾지 못한 줄인지를 따라 덩이를 묶는다. 한 덩이는 많아야 한 묶음에 든다 — 묶음의 조합을 지어 보지 않으므로 파일이 늘어도
 * 줄의 수만큼만 본다. 줄마다 그 줄이 있는 저쪽 덩이 가운데 가장 많이 겹치는 것 하나로 세어(비슷한 부품이 여럿인 폴더에서 부품끼리 묶이지 않게), 셋 이상이고 두 덩이의 남은 줄 가운데 적은 쪽의
 * 열에 셋 이상이면 잇는다. 양쪽 다 둘 이상이고, 이름·내용으로 짝지은 것만으로 된 묶음이 아닌 것만 준다(그런 묶음은 사용자가 이름으로 정한 짝이라 풀지 않는다)
 */
function linkBlocks(blocks: readonly Block[], of: (side: 0 | 1, i: number) => Lines): Block[][] {
  const rests = blocks.map((b) => {
    const files = [0, 1].map((s) => b[s as 0 | 1].map((i) => of(s as 0 | 1, i)));
    const top = files.flat().reduce((t, f) => Math.min(t, f.top), Infinity);
    const all = files.map((l) => {
      const m = new Map<number, number>();
      for (const f of l) for (const h of f.lines.subarray(0, upTo(f.lines, top))) m.set(h, (m.get(h) ?? 0) + f.count.get(h)!);
      return m;
    });
    return { top, side: all.map((x, s) => Float64Array.from([...x].filter(([h, c]) => c > (all[1 - s]!.get(h) ?? 0)).map(([h]) => h)).sort()) };
  });
  // 줄 → 그 줄이 남은 덩이들
  const at = [0, 1].map((s) => {
    const m = new Map<number, number[]>();
    rests.forEach((r, k) => {
      for (const h of r.side[s]!) {
        const v = m.get(h);
        if (!v) m.set(h, [k]);
        else if (v.length <= RARE) v.push(k);
      }
    });
    return m;
  });
  const root = blocks.map((_, k) => k);
  const find = (k: number): number => {
    while (root[k] !== k) k = root[k] = root[root[k]!]!;
    return k;
  };
  rests.forEach((r, k) => {
    for (const s of [0, 1]) {
      const who = (h: number): readonly number[] => {
        const v = at[1 - s]!.get(h);
        return v && v.length <= RARE ? v : [];
      };
      const votes = new Map<number, number>();
      for (const h of r.side[s]!) for (const c of who(h)) votes.set(c, (votes.get(c) ?? 0) + 1);
      const won = new Map<number, number>();
      for (const h of r.side[s]!) {
        const v = who(h);
        if (!v.length) continue;
        // 똑같이 겹치는 것이 여럿이면 어느 것인지 모르므로 세지 않는다(앞엣것을 고르면 앞뒤를 바꿨을 때 다른 답이 나온다)
        const most = v.reduce((n, c) => Math.max(n, votes.get(c)!), 0);
        const top = v.filter((c) => votes.get(c) === most);
        if (top.length === 1) won.set(top[0]!, (won.get(top[0]!) ?? 0) + 1);
      }
      for (const [c, n] of won) {
        const top = Math.min(r.top, rests[c]!.top);
        if (n >= 3 && n >= 0.3 * Math.min(upTo(r.side[s]!, top), upTo(rests[c]!.side[1 - s]!, top))) root[find(k)] = find(c);
      }
    }
  });
  const out = new Map<number, Block[]>();
  blocks.forEach((b, k) => {
    const g = out.get(find(k));
    if (g) g.push(b);
    else out.set(find(k), [b]);
  });
  const size = (g: readonly Block[], s: 0 | 1): number => g.reduce((n, b) => n + b[s].length, 0);
  return [...out.values()].filter((g) => g.length > 1 && size(g, 0) > 1 && size(g, 1) > 1 && g.some((b) => b[0].length !== 1 || b[1].length !== 1));
}

/** 묶음의 줄: 쪽마다 줄마다의 수 */
const sums = (group: readonly Block[], cut: Cuts): [Map<number, number>, Map<number, number>] => [countOf(group.flatMap((b) => b[0].map((i) => cut(0, i)))), countOf(group.flatMap((b) => b[1].map((j) => cut(1, j))))];

/** 묶음에서 덩이 하나를 빼면 서로 짝을 잃는 줄의 수(그 덩이 안의 짝은 빼고) */
function held(b: Block, [x, y]: readonly [Map<number, number>, Map<number, number>], cut: Cuts): number {
  const [p, q] = sums([b], cut);
  let n = 0;
  for (const h of new Set([...p.keys(), ...q.keys()])) {
    const [a, c, u, v] = [x.get(h) ?? 0, y.get(h) ?? 0, p.get(h) ?? 0, q.get(h) ?? 0];
    n += Math.min(a, c) - Math.min(a - u, c - v) - Math.min(u, v);
  }
  return n;
}

/** 그 파일의 줄 가운데 저쪽에 있는 것이 셋 이상이고 절반 이상인가 */
const inside = (p: Hashes, other: ReadonlyMap<number, number>): boolean => {
  let n = 0;
  for (const [h, k] of countOf([p])) n += Math.min(k, other.get(h) ?? 0);
  return n >= 3 && n >= p.length / 2;
};

/** 손자국으로 묶은 것에서 우연히 딸려 온 덩이를 뺀 나머지: 줄의 절반이 저쪽에 없는 파일이 있거나, 빼도 다른 덩이가 잃는 줄이 셋이 안 되는 짝. 글 전부(cut — 쪽과 차례 번호의 좌표 줄)로 본다 */
function loosen(group: readonly Block[], cut: Cuts): Block[] {
  const all = sums(group, cut);
  return group.filter((b) => ([0, 1] as const).every((s) => b[s].every((i) => inside(cut(s, i), all[1 - s]!))) && (!b[0].length || !b[1].length || held(b, all, cut) >= 3));
}

/** 같은 쪽에 거의 같은 파일이 둘인가(서로 다른 줄의 열에 일곱이 같음 — 사본, 같은 구멍을 두 번 도는 두 공정). 어느 것이 저쪽의 어느 것인지 모른다. 파일의 쌍을 모두 대보지 않고 드문 줄로만 센다 */
function twins(texts: readonly Hashes[]): boolean {
  const sets = texts.map((t) => new Set(t));
  const at = new Map<number, number[]>();
  sets.forEach((l, k) => {
    for (const h of l) {
      const v = at.get(h);
      if (!v) at.set(h, [k]);
      else if (v.length <= RARE) v.push(k);
    }
  });
  return sets.some((l, k) => {
    const votes = new Map<number, number>();
    for (const h of l) {
      const v = at.get(h)!;
      if (v.length > 1 && v.length <= RARE) for (const o of v) if (o !== k) votes.set(o, (votes.get(o) ?? 0) + 1);
    }
    return [...votes].some(([o, n]) => n >= 0.7 * Math.max(l.size, sets[o]!.size));
  });
}

/**
 * 양쪽을 저마다 차례로 이으면 거의 같은가: 이을 차례, 아니면 null. names = 이름의 차례(그 쪽 파일의 차례 번호들). 문턱은 하나와 여럿(chainOrder)의 것과 같다 —
 * 모든 파일의 줄 절반이 저쪽에 있고, 양쪽 모두 줄의 열에 일곱이 서로 있고, 어느 파일을 빼도 그 줄 절반이 짝을 잃는다. 같은 쪽에 사본이 있으면 짓지 않는다(양쪽에 둘씩이면 줄의 수로는 가릴 수 없다).
 * 차례는 이름의 차례가 맞으면 그대로, 아니면 저쪽의 한 파일 안에 함께 나오는 것끼리의 앞뒤를 이어 하나로 정해질 때만
 */
function groupOrder(group: readonly Block[], names: Block, cut: Cuts): Block | null {
  const all = sums(group, cut);
  if (loosen(group, cut).length < group.length) return null;
  const files = names.map((l) => l.map((_, k) => k));
  const text = names.map((l, s) => l.map((i) => cut(s as 0 | 1, i)));
  if (text.some(twins)) return null;
  const total = text.map((l) => l.reduce((n, t) => n + t.length, 0));
  let both = 0;
  for (const [h, n] of all[0]) both += Math.min(n, all[1].get(h) ?? 0);
  if (total.some((n) => both < n * 0.7)) return null;
  for (const s of [0, 1])
    for (const t of text[s]!) {
      let own = 0;
      for (const [h, n] of countOf([t])) {
        const [x, y] = [all[1 - s]!.get(h) ?? 0, all[s]!.get(h)!];
        own += Math.min(x, y) - Math.min(x, y - n);
      }
      if (own < t.length / 2) return null;
    }
  // 한 파일에만 있는 줄 → 그 파일
  const owner = text.map((l) => {
    const m = new Map<number, number>();
    l.forEach((t, k) => {
      for (const h of new Set(t)) m.set(h, m.has(h) ? -1 : k);
    });
    return m;
  });
  const fits = (order: readonly number[][]): boolean =>
    order.every((mine, s) => {
      const rank = new Map(order[1 - s]!.map((k, r) => [k, r]));
      const seen: number[] = [];
      for (const k of mine)
        for (const h of text[s]![k]!) {
          const r = rank.get(owner[1 - s]!.get(h) ?? -1);
          if (r !== undefined && all[s]!.get(h)! <= all[1 - s]!.get(h)!) seen.push(r);
        }
      return climbs(seen);
    });
  const give = (order: readonly number[][]): Block => [order[0]!.map((k) => names[0][k]!), order[1]!.map((k) => names[1][k]!)];
  if (fits(files)) return give(files);
  const order = files.map((l, s) => threaded(l.length, text[1 - s]!, owner[s]!) ?? l);
  return fits(order) ? give(order) : null;
}

/** 저쪽 파일(theirs)마다 그 안에 줄이 셋 이상 나오는 이쪽 파일들의 앞뒤(가운데 줄의 자리)를 이어 이쪽 n개의 차례를 정한다. 하나로 정해지지 않으면 null */
function threaded(n: number, theirs: readonly Hashes[], owner: ReadonlyMap<number, number>): number[] | null {
  const next: Set<number>[] = Array.from({ length: n }, () => new Set());
  const before = new Array<number>(n).fill(0);
  for (const t of theirs) {
    const spots = new Map<number, number[]>();
    t.forEach((h, i) => {
      const k = owner.get(h) ?? -1;
      if (k < 0) return;
      const v = spots.get(k);
      if (v) v.push(i);
      else spots.set(k, [i]);
    });
    const line = [...spots].filter(([, v]) => v.length > 2).map(([k, v]) => [k, v[v.length >> 1]!] as const).sort((x, y) => x[1] - y[1]);
    line.slice(1).forEach(([k], i) => {
      const from = next[line[i]![0]]!;
      if (from.has(k)) return;
      from.add(k);
      before[k]!++;
    });
  }
  const out: number[] = [];
  let free = before.flatMap((v, k) => (v ? [] : [k]));
  while (free.length === 1) {
    const k = free[0]!;
    out.push(k);
    free = [...next[k]!].filter((j) => !--before[j]!);
  }
  return out.length === n ? out : null;
}

/**
 * 이미 지은 덩이들(blocks — 짝, 하나와 여럿, 짝이 없는 프로그램)에서 양쪽 다 여럿인 짝을 짓는다. 지은 것이 든 덩이는 그것으로 바뀌고 나머지는 그대로 준다. load = 그 파일의 좌표 줄을 읽는다(그만두었으면 null),
 * named = 이름의 차례로. 손자국에 다 담지 못한 긴 파일은 읽고 나서야 짧은 파일과 이어질 수 있어 한 번 더 본다
 */
export async function regroup(
  blocks: readonly Block[],
  sketch: (side: 0 | 1, i: number) => Lines,
  load: (side: 0 | 1, i: number) => Promise<Hashes | null>,
  named: (side: 0 | 1, files: readonly number[]) => number[],
): Promise<Block[] | null> {
  const read = [new Map<number, Hashes>(), new Map<number, Hashes>()] as const;
  const cut: Cuts = (s, i) => read[s].get(i)!;
  const full = (s: 0 | 1, i: number): Lines => {
    const count = countOf([cut(s, i)]);
    return { lines: Float64Array.from(count.keys()).sort(), top: Infinity, count };
  };
  let now = blocks.slice();
  for (let turn = 0; turn < 2; turn++) {
    const made: Block[] = [];
    for (const g of linkBlocks(now, (s, i) => (read[s].has(i) ? full(s, i) : sketch(s, i)))) {
      for (const s of [0, 1] as const)
        for (const i of g.flatMap((b) => b[s])) {
          const c = read[s].get(i) ?? (await load(s, i));
          if (!c) return null;
          read[s].set(i, c);
        }
      const sure = loosen(g, cut);
      for (const h of sure.length === g.length ? [g] : linkBlocks(sure, full)) {
        const t = groupOrder(h, [named(0, h.flatMap((b) => b[0])), named(1, h.flatMap((b) => b[1]))], cut);
        if (t) made.push(t);
      }
    }
    if (!made.length) break;
    const into = [0, 1].map((s) => new Set(made.flatMap((t) => t[s as 0 | 1])));
    now = [...now.filter((b) => !b[0].some((i) => into[0]!.has(i)) && !b[1].some((j) => into[1]!.has(j))), ...made];
  }
  return now;
}

/**
 * 폴더만 바뀐 것으로 본 짝 가운데 내용이 서로 거의 다른 것의 차례(586차): 다시 나눈 두 부품의 폴더에서 OP40이 저마다 하나씩만 남으면 다른 부품끼리 이름으로 짝지어진다. 나눈 것을 이을 때는 짝이 없는 파일로 본다
 */
export function strangers(sketches: Both<Marked>, pairs: readonly (readonly [number, number])[]): boolean[] {
  const { share } = shares(sketches);
  return pairs.map(([i, j]) => sketches[0][i]!.same !== sketches[1][j]!.same && share(sketches[0][i]!, sketches[1][j]!) < 0.1);
}

/** 이름이 같은 옮긴 짝에 같은 좌표 줄이 거의 없는가(무게로 열에 하나도 안 됨. 둘 다 좌표 줄이 넉넉할 때 — 다른 부품의 같은 이름일 수 있다) */
export function hardlyShared(sketches: Both<Marked>, pairs: readonly (readonly [number, number])[]): boolean[] {
  const { share } = shares(sketches);
  return pairs.map(([i, j]) => {
    const [x, y] = [sketches[0][i]!, sketches[1][j]!];
    return x.panel !== y.panel || (x.same !== y.same && x.lines.length > 4 && y.lines.length > 4 && share(x, y) < 0.1);
  });
}
