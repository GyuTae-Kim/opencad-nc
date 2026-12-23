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
 */
import { MPR_EXTENSIONS, PGI_EXTENSIONS, XML_EXTENSIONS } from './extensions';

/** 이름 열쇠: 대소문자와 유니코드 꼴(맥에서 온 풀어쓴 한글)을 맞춘다 */
export const nameKey = (n: string): string => n.normalize('NFC').toLowerCase();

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

/** 파일 하나의 손자국 */
export interface Sketch {
  /** 좌표가 든 줄(판재는 가공 하나)의 해시, 작은 것부터 */
  lines: Uint32Array;
  /** lines에 다 담지 못했으면 마지막 해시(이보다 큰 해시는 있는지 모른다) */
  top: number;
  /** 주석·줄 번호·빈칸·프로그램 이름을 뺀 글의 해시(빈 글은 '') */
  same: string;
  /** 판재 가공 파일인가(프로그램과는 짝짓지 않는다) */
  panel: boolean;
}

const PANEL = new Set([...MPR_EXTENSIONS, ...PGI_EXTENSIONS, ...XML_EXTENSIONS]);
export const isPanelName = (name: string): boolean => PANEL.has(/\.([^./\\]*)$/.exec(name)?.[1]?.toLowerCase() ?? '');

/** 해시의 낱자를 고루 섞는다(작은 것부터 고르는 데 쓴다) */
const mixBits = (h: number): number => {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/** 작은 해시부터 KEEP개를 모은다 */
class Lowest {
  private set = new Set<number>();
  private top = Infinity;
  add(h: number): void {
    if (h >= this.top) return;
    this.set.add(h);
    if (this.set.size >= KEEP * 4) this.trim();
  }
  private trim(): void {
    const s = Uint32Array.from(this.set).sort();
    this.top = s[KEEP - 1]!;
    this.set = new Set(s.subarray(0, KEEP));
  }
  done(): Pick<Sketch, 'lines' | 'top'> {
    if (this.set.size > KEEP) this.trim();
    return { lines: Uint32Array.from(this.set).sort(), top: this.top };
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
  const latin = new TextDecoder('latin1');
  if (isPanelName(name)) {
    // 가공 하나가 기록 하나: MPR은 「<102 \\BohrVert\\」부터 다음 「<」까지, XML·PGI는 닫는 태그가 이어지는 곳(묶음의 끝)과 「/>」까지
    let n = 0;
    for (const r of latin.decode(bytes).split(/\.mpr$/i.test(name) ? /^(?=[<[\]])/m : /\/>|<\/[\w:]+>\s*(?=<\/)/)) {
      const t = r.replace(/\s+/g, '');
      if (!t) continue;
      const h = hashOf(t);
      text.add(h);
      low.add(mixBits(h));
      if (!(++n % 1024)) yield;
    }
    return { ...low.done(), same: text.key(), panel: true };
  }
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
      text.add(hashOf(t));
      let h = 0x811c9dc5;
      let plane = false;
      for (const [, letter, sign, value, other] of wordsOf(line)) {
        plane ||= 'XYUV'.includes(letter!);
        h = Math.imul(h ^ letter!.charCodeAt(0), 0x01000193);
        h = Math.imul(h ^ (value === undefined ? hashOf(other!.replace(' ', '')) : Math.round(+value * 1e5) * (sign === '-' ? -1 : 1)), 0x01000193);
      }
      if (plane) low.add(mixBits(h));
    }
    from = to;
    yield;
  }
  return { ...low.done(), same: text.key(), panel: false };
}

/** 이름이 다른 짝: [a, b, 같은 좌표 줄의 몫(글이 같으면 null)] */
type ContentPair = [number, number, number | null];

/** 두 폴더의 모든 파일에서 줄마다 그것이 든 파일의 수(두 폴더 가운데 큰 쪽)를 세어, 흔한 줄일수록 가볍게 겹침을 잰다 */
export function shares(sketches: readonly [readonly Sketch[], readonly Sketch[]]): { weight(h: number): number; share(x: Sketch, y: Sketch): number } {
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

/** 둘째 후보보다 뚜렷이 가까운가(똑같이 가까운 사본 둘이면 아니다) */
const clear = (best: number, next: number): boolean => next <= 0.6 * best || 1 - best < 0.5 * (1 - next);

/**
 * 내용으로 짝짓기. sketches = 두 폴더의 모든 파일(이름이 같은 짝도 — 어느 줄이 흔한지 세는 데 쓴다), a·b = 짝이 없는 파일의 차례 번호
 */
export function pairContents(sketches: readonly [readonly Sketch[], readonly Sketch[]], a: readonly number[], b: readonly number[]): ContentPair[] {
  const out: ContentPair[] = [];
  const done = [new Set<number>(), new Set<number>()] as const;
  // 글이 같은 것: 양쪽에 하나씩일 때만(사본이 여럿이면 어느 것인지 모른다)
  const same = [a, b].map((list, k) => {
    const m = new Map<string, number>();
    for (const i of list) {
      const s = sketches[k]![i]!;
      const key = `${s.panel}${s.same}`;
      if (s.same) m.set(key, m.has(key) ? -1 : i);
    }
    return m;
  });
  for (const [key, i] of same[0]!) {
    const j = same[1]!.get(key);
    if (i < 0 || j === undefined || j < 0) continue;
    out.push([i, j, null]);
    done[0].add(i);
    done[1].add(j);
  }
  const left = a.filter((i) => !done[0].has(i));
  const right = b.filter((j) => !done[1].has(j));
  if (!left.length || !right.length) return out;
  const { weight, share } = shares(sketches);
  const at = new Map<number, number[]>();
  for (const j of right)
    for (const h of sketches[1][j]!.lines) {
      const v = at.get(h);
      if (!v) at.set(h, [j]);
      else if (v.length <= RARE) v.push(j);
    }
  const best = [new Map<number, [number, number, number]>(), new Map<number, [number, number, number]>()] as const;
  const note = (side: 0 | 1, i: number, j: number, s: number): void => {
    const [k, top, next] = best[side].get(i) ?? [-1, 0, 0];
    best[side].set(i, s > top ? [j, s, top] : [k, top, Math.max(next, s)]);
  };
  for (const i of left) {
    const x = sketches[0][i]!;
    const votes = new Map<number, number>();
    for (const h of x.lines) {
      const v = at.get(h);
      if (v && v.length <= RARE) for (const j of v) votes.set(j, (votes.get(j) ?? 0) + weight(h));
    }
    // 판과 프로그램은 같은 줄(가공 하나와 좌표 줄)이 없어 후보가 되지 않는다
    const list = [...votes].sort((p, q) => q[1] - p[1] || p[0] - q[0]);
    for (const [j] of list.slice(0, RARE)) {
      const s = share(x, sketches[1][j]!);
      note(0, i, j, s);
      note(1, j, i, s);
    }
  }
  for (const [i, [j, s, next]] of best[0]) {
    const [k, , other] = best[1].get(j) ?? [-1, 0, 0];
    if (k === i && s >= 0.5 && clear(s, Math.max(next, other))) out.push([i, j, s]);
  }
  return out;
}

/** 이름이 같은 옮긴 짝에 같은 좌표 줄이 거의 없는가(무게로 열에 하나도 안 됨. 둘 다 좌표 줄이 넉넉할 때 — 다른 부품의 같은 이름일 수 있다) */
export function hardlyShared(sketches: readonly [readonly Sketch[], readonly Sketch[]], pairs: readonly (readonly [number, number])[]): boolean[] {
  const { share } = shares(sketches);
  return pairs.map(([i, j]) => {
    const [x, y] = [sketches[0][i]!, sketches[1][j]!];
    return x.panel !== y.panel || (x.same !== y.same && x.lines.length > 4 && y.lines.length > 4 && share(x, y) < 0.1);
  });
}
