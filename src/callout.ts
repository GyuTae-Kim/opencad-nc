/**
 * 653차: 도면에서 구멍에 붙은 글 하나의 뜻(순수 셈) — 「4-⌀9 THRU ⌴⌀15 ↧9」, 「2-M8X1.25 DP 15」, 「#10-24 UNC-2B」. 글을 구멍에 잇는 것은 hole-sets.ts다.
 *
 * **모르는 것은 짐작하지 않는다.** 읽지 못한 낱말(odd)과, 읽었지만 짓지 않는 것(stop: 관용 나사 · 왼나사 · 인서트 · 리머 · 접시)을 그대로 준다.
 *
 * | 헷갈리는 글 | 읽는 법 |
 * |---|---|
 * | `1/4-20` · `#10-24` · `10-32 UNF` | 앞의 수는 개수가 아니라 나사의 크기다 |
 * | `4-1/4-20` | 4개, 1/4-20 |
 * | `M8X20` | 20은 거친 나사의 피치보다 커서 피치가 아니다. 깊이인지도 적혀 있지 않으므로 읽지 못한 것으로 둔다 |
 * | `⌀60 PCD` · `BCD 60` | 구멍의 지름이 아니라 볼트 원이다 |
 * | `⌀.375 [9.53]` | 네모 괄호 안은 다른 단위로 다시 적은 것이라 보지 않는다 |
 * | `⌀15 C'BORE` · `C'BORE ⌀15` | 낱말의 바로 뒤가 지름이면 그것, 아니면 바로 앞의 것 |
 *
 * 일의 양: 글의 길이.
 */
import { COARSE, NUMBERED } from './holes';

interface Thread {
  /** 바깥지름과 피치와 그 단위. 피치를 적지 않았으면 null(거친 나사의 피치는 coarse에) */
  dia: number;
  pitch: number | null;
  coarse: number | null;
  unit: 'mm' | 'inch';
  /** 프로그램에 적을 이름(M8X1.25 · 1/4-20 UNC) */
  name: string;
  depth: number | null;
  thru: boolean;
}
/** pipe = 관용 나사, left = 왼나사, insert = 인서트 자리, ream = 끼워 맞춤이나 리머, sink = 접시 */
export type CalloutStop = 'pipe' | 'left' | 'insert' | 'ream' | 'sink';
export interface Callout {
  count: number | null;
  /** 구멍의 지름과 깊이(도면의 단위) */
  dia: number | null;
  depth: number | null;
  thru: boolean;
  thread: Thread | null;
  bore: { dia: number | null; depth: number | null } | null;
  /** 접시의 지름(그림의 원과 맞출 때만 쓴다) */
  sink: number | null;
  /** 뒷면에서 하라고 적었나 */
  side: 'far' | 'both' | null;
  stop: CalloutStop[];
  /** 한 글에 구멍의 지름이 둘 */
  twice: boolean;
  odd: string[];
}

const NUM = String.raw`(?:\d+\s+\d+/\d+|\d+-\d+/\d+|\d+/\d+|\d+(?:[.,]\d+)?|[.,]\d+)`;
const value = (t: string): number => {
  const m = /^(?:(\d+)[\s-]+)?(\d+)\/(\d+)$/.exec(t.trim());
  return m ? Number(m[1] ?? 0) + Number(m[2]) / Number(m[3]) : Number(t.replace(',', '.'));
};
type Token = { t: 'dia' | 'depth' | 'thread' | 'count' | 'skip' | 'thru' | 'bore' | 'sink' | 'hole' | 'stop' | 'side' | 'ream'; v?: number; thread?: Thread; stop?: CalloutStop; side?: 'far' | 'both' };
type Rule = [RegExp, (m: RegExpExecArray) => Token | null];
const at = (s: string): RegExp => new RegExp(s, 'y');
const thread = (dia: number, pitch: number | null, coarse: number | null, unit: Thread['unit'], name: string): Token => ({ t: 'thread', thread: { dia, pitch, coarse, unit, name, depth: null, thru: false } });
const inchThread = (dia: number, size: string, n: string, kind: string | undefined): Token | null => (Number(n) >= 3 && Number(n) <= 80 && dia > 0 && dia < 6 ? thread(dia, 1 / Number(n), null, 'inch', `${size}-${Number(n)}${kind ? ` ${kind}` : ''}`) : null);
/** 인치 나사의 표준 산 수. 「4-1/4-20」의 4가 개수인지 대분수의 앞 수인지 가린다 */
const UN: Readonly<Record<number, readonly number[]>> = { 0.25: [20, 28, 32], 0.3125: [18, 24, 32], 0.375: [16, 24, 32], 0.4375: [14, 20], 0.5: [13, 20], 0.5625: [12, 18], 0.625: [11, 18], 0.75: [10, 16], 0.875: [9, 14], 1: [8, 12, 14] };
const KIND = String.raw`(?:\s*-?\s*(UNC|UNF|UNEF|UNS|UN|NC|NF)(?![A-Z]))`;
/** 낱말 뒤에 이름이 이어지지 않게 */
const END = '(?![A-Z])';
/** 나사의 크기 */
const THREADS: readonly Rule[] = [
  [at(String.raw`M\s?(\d+(?:[.,]\d+)?)(?:\s*X\s*P?\s*(\d*[.,]?\d+)|\s*P\s*=?\s*(\d*[.,]?\d+))?(?:\s*-?\s*\d[GH](?:\d[GH])?${END})?(?![\d.])`), (m) => {
    const [dia, p] = [value(m[1]!), m[2] ?? m[3]];
    const coarse = COARSE[dia] ?? null;
    const pitch = p === undefined ? null : value(p);
    // 거친 나사의 피치보다 큰 것은 피치가 아니다(M8X20)
    if (pitch !== null && !(pitch > 0 && pitch <= (coarse ?? dia * 0.3) + 1e-9)) return null;
    return thread(dia, pitch, coarse, 'mm', pitch === null ? `M${dia}` : `M${dia}X${pitch}`);
  }],
  // 피치가 아닌 수가 이어지면 크기만 읽고, 그 수는 읽지 못한 것으로 둔다
  [at(String.raw`M\s?(\d+(?:[.,]\d+)?)(?=\s*X)`), (m) => ((dia) => thread(dia, null, COARSE[dia] ?? null, 'mm', `M${dia}`))(value(m[1]!))],
  [at(String.raw`#\s?(\d{1,2})\s*-\s*(\d{1,2})(?![\d./])${KIND}?(?:\s*-?\s*\d[AB]${END})?`), (m) => inchThread(NUMBERED(Number(m[1])), `#${Number(m[1])}`, m[2]!, m[3])],
  [at(String.raw`(\d{1,2})\s*-\s*(\d{1,2})${KIND}(?:\s*-?\s*\d[AB]${END})?`), (m) => (Number(m[1]) <= 12 && Number(m[2]) >= 24 ? inchThread(NUMBERED(Number(m[1])), `#${Number(m[1])}`, m[2]!, m[3]) : inchThread(Number(m[1]), m[1]!, m[2]!, m[3]))],
  [at(String.raw`((?:\d+[\s-]+)?\d+/\d+|\d*\.\d+)\s*-\s*(\d{1,2})(?![\d./])${KIND}?(?:\s*-?\s*\d[AB]${END})?`), (m) => {
    const split = /^\d+-(\d+\/\d+)$/.exec(m[1]!);
    return split && UN[value(split[1]!)]?.includes(Number(m[2])) ? null : inchThread(value(m[1]!), m[1]!.replace(/\s+/g, '-'), m[2]!, m[3]);
  }],
];
/** 차례대로 대어 본다: 앞의 것이 이긴다 */
const RULES: readonly Rule[] = [
  // ── 관용 나사: 1/4 나사로 읽으면 안 된다 ──
  [at(String.raw`(?:NPTF?|RC|RP|PT|PF|PS|BSPP?T?|G)\s*${NUM}(?:\s*-\s*\d+)?(?![\d.])`), () => ({ t: 'stop', stop: 'pipe' })],
  [at(String.raw`${NUM}(?:\s*-\s*\d+(?:\.5)?)?\s*-?\s*(?:NPTF?|PT|PF|PS|BSPP?T?)${END}`), () => ({ t: 'stop', stop: 'pipe' })],
  ...THREADS,
  // ── 구멍이 아닌 지름과 모따기 ──
  [at(String.raw`(?:P\.?C\.?D\.?|B\.?C\.?D?\.?|BOLT\s*CIRCLE)\s*[:=]?\s*\u2300?\s*${NUM}`), () => ({ t: 'skip' })],
  [at(String.raw`\u2300?\s*${NUM}\s*(?:P\.?C\.?D\.?|B\.?C\.?D?\.?|BOLT\s*CIRCLE)${END}`), () => ({ t: 'skip' })],
  [at(String.raw`(?:\d+\s*[-X]\s*)?C\s?\d+(?:[.,]\d+)?(?![\d.])`), () => ({ t: 'skip' })],
  [at(String.raw`(?:X\s*)?\d+(?:[.,]\d+)?\s*\u00b0`), () => ({ t: 'skip' })],
  // ── 깊이 ──
  [at(String.raw`(?:\u21a7|DEPTH|DEEP|DP(?:\.(?!\d))?|깊이|深さ?|TIEFE?)\s*[:=]?\s*(${NUM})(?:\s*MM|")?`), (m) => ({ t: 'depth', v: value(m[1]!) })],
  [at(String.raw`(${NUM})\s*(?:MM|")?\s*(?:DEEP|DEPTH|DP\.?|깊이|TIEF)${END}`), (m) => ({ t: 'depth', v: value(m[1]!) })],
  // ── 지름. 끼워 맞춤(H7)이면 리머의 것이다 ──
  [at(String.raw`\u2300\s*(${NUM})\s*(?:MM|")?\s*(?:[FGHJKMNPS]S?\d{1,2})(?![\dA-Z])`), (m) => ({ t: 'ream', v: value(m[1]!) })],
  [at(String.raw`\u2300\s*(${NUM})(?:\s*MM|")?(?:\s*\u00b1\s*${NUM}|\s*\+\s*${NUM}\s*/?\s*-?\s*${NUM})?`), (m) => ({ t: 'dia', v: value(m[1]!) })],
  [at(String.raw`(${NUM})\s*(?:MM|")?\s*(?:DRILL|DR\.?|드릴|キリ|钻)${END}`), (m) => ({ t: 'dia', v: value(m[1]!) })],
  [at(String.raw`(?:DRILL|드릴)\s*\u2300?\s*(${NUM})`), (m) => ({ t: 'dia', v: value(m[1]!) })],
  [at(String.raw`(${NUM})\s*(?:MM|")?\s*(?=(?:REAM|RM\.?${END}|리머|リーマ|铰))`), (m) => ({ t: 'ream', v: value(m[1]!) })],
  [at(String.raw`(${NUM})\s*(?=(?:C\s*['/.-]?\s*BORE|CBORE|深?座ぐり|ザグリ|자리\s*파기|沉孔))`), (m) => ({ t: 'dia', v: value(m[1]!) })],
  // ── 개수 ──
  [at(String.raw`(\d{1,3})\s*(?:PLCS?\.?|PLACES|PL\.?|EA\.?|HOLES|OFF|개소|개|ヶ所|箇所|か所|处)${END}`), (m) => ({ t: 'count', v: Number(m[1]) })],
  // ── 낱말 ──
  [at(String.raw`(?:THRU|THROUGH|THR\.?)(?:\s*ALL)?${END}|관통|통공|貫通|通し|通孔|DURCH(?:GEHEND|GANG)?${END}`), () => ({ t: 'thru' })],
  [at(String.raw`\u2334|COUNTER\s*-?\s*BORED?${END}|C\s*['/.-]?\s*BORED?${END}|CBORE${END}|C\.?B\.?${END}|SPOT\s*-?\s*FACED?${END}|S\.?F\.?${END}|자리\s*파기|카운터\s*보어|深?座ぐり|ザグリ|沉孔|FLACHSENK\w*`), () => ({ t: 'bore' })],
  [at(String.raw`\u2335|COUNTER\s*-?\s*SINK${END}|C\s*['/.-]?\s*SINK${END}|CSK${END}|접시|皿|KEGELSENK\w*|SENKUNG`), () => ({ t: 'sink', stop: 'sink' })],
  [at(String.raw`REAM(?:ED|ER|ING)?${END}|RM\.?${END}|리머|リーマ|铰`), () => ({ t: 'stop', stop: 'ream' })],
  [at(String.raw`(?:HELI\s*-?\s*COIL|HELICAL\s*INSERT|STI|E-?SERT|INSERT)${END}|인서트|헬리\s*코일|ヘリサート`), () => ({ t: 'stop', stop: 'insert' })],
  [at(String.raw`(?:LH|L\.H\.?|LEFT\s*-?\s*HAND)${END}|왼\s*나사|左ねじ`), () => ({ t: 'stop', stop: 'left' })],
  [at(String.raw`(?:FAR|BACK|OPP(?:OSITE)?\.?|REAR|OTHER)\s*SIDE${END}|뒷\s*면|배면|이면|반대\s*[면쪽]|裏面?|反対側`), () => ({ t: 'side', side: 'far' })],
  [at(String.raw`BOTH\s*SIDES?${END}|양\s*면|양쪽|両面`), () => ({ t: 'side', side: 'both' })],
  [at(String.raw`(?:TAP\s*-?\s*DRILL|DRILL|PILOT|드릴|キリ|钻孔?|밑\s*구멍|하혈|下穴)${END}`), () => ({ t: 'hole' })],
  [at(String.raw`(?:TAP(?:PED|S)?|THREAD|TYP|HOLES?|NEAR\s*SIDE|EQ(?:UALLY)?\.?\s*(?:SP(?:ACED|\.)?)?|ON|OF|AND|FOR|REF|FULL|X)${END}|탭|나사|구멍|タップ|[()/&,;:.+-]`), () => ({ t: 'skip' })],
];
/** 맨 앞의 개수: 뒤에 구멍이나 나사의 크기가 와야 한다 */
const COUNT = at(String.raw`\(?\s*(\d{1,3})\s*[-X]\s*\)?\s*(?=\u2300|M\s?\d|#|${NUM}\s*-\s*\d|${NUM}\s*(?:DRILL|DR${END}|드릴|キリ|TAP|탭)|TAP|탭|DRILL|드릴|C\s*['/.-]?\s*BORE|\u2334)`);

/** 글의 꼴을 하나로: 대문자, 지름 기호, 곱하기 기호, 네모 괄호 안의 다른 단위 */
const plain = (t: string): string => t.normalize('NFKC').toUpperCase().replace(/[\u00d8\u03a6\u2205\u2300\u29b0]/g, '\u2300').replace(/[\u00d7\u2715\u2716*]/g, 'X').replace(/[\u2019\u2018`\u00b4]/g, "'").replace(/[\u2013\u2014\u2212\u2010\u2011]/g, '-').replace(/\[[^\]]*\]/g, ' ');

/** 구멍의 글일 수 있는가: 도면의 글은 거의 다 아니므로 먼저 가볍게 거른다 */
const MAYBE = /[\u2300\u2334]|M\s?\d|#\s?\d|\d\s*-\s*\d|\d\s*(?:UN|NPT|PT|PF|PS|BSP|REAM|RM|C\.?\s?B|DR)|(?:PT|PF|PS|RC|RP|NPT|G|BSPP?T?)\s*\d|BORE|DRILL|드릴|리머|자리\s*파기|카운터|キリ|座ぐり|ザグリ|リーマ|钻|铰|沉孔|FACE|FLACHSENK/;
/** 글 하나. 구멍의 글이 아니면(지름도 나사도 자리파기도 없으면) null. 한 문단이 넘는 글(주기 사항)은 구멍의 글이 아니다 */
export function readCallout(text: string): Callout | null {
  if (text.length > 400) return null;
  const s = plain(text);
  if (!MAYBE.test(s)) return null;
  const out: Callout = { count: null, dia: null, depth: null, thru: false, thread: null, bore: null, sink: null, side: null, stop: [], twice: false, odd: [] };
  const list: (Token & { near: boolean })[] = [];
  let k = 0;
  let word = '';
  const flush = (): void => {
    if (word) out.odd.push(word);
    word = '';
  };
  /** 줄의 처음인가: 개수는 거기에만 온다 */
  let fresh = true;
  while (k < s.length) {
    const c = s[k]!;
    if (/\s/.test(c)) {
      flush();
      if (c === '\n') fresh = true;
      k++;
      continue;
    }
    let hit: Token | null = null;
    if (!word) {
      if (fresh) {
        COUNT.lastIndex = k;
        // 1/4-20이나 10-32 UNF의 앞 수는 개수가 아니다
        const own = COUNT.exec(s);
        const size = own && THREADS.some(([re, make]) => { re.lastIndex = k; const m = re.exec(s); return !!m && !!make(m); });
        if (own && !size) {
          out.count ??= Number(own[1]);
          k = COUNT.lastIndex;
          fresh = false;
          continue;
        }
      }
      for (const [re, make] of RULES) {
        re.lastIndex = k;
        const m = re.exec(s);
        hit = m && make(m);
        if (!hit) continue;
        k = re.lastIndex;
        break;
      }
    }
    fresh &&= hit?.t === 'skip' || hit?.t === 'hole';
    if (hit) {
      if (hit.t === 'count') out.count ??= hit.v!;
      else list.push({ ...hit, near: true });
      continue;
    }
    word += c;
    k++;
  }
  flush();

  // ── 뜻 ──
  /** 깊이와 관통이 붙을 데 */
  let on: 'hole' | 'thread' | 'bore' | 'sink' = 'hole';
  const hole = (v: number): void => {
    if (out.dia !== null && Math.abs(out.dia - v) > 1e-9) out.twice = true;
    out.dia ??= v;
    on = 'hole';
  };
  const stop = (x: CalloutStop): void => void (out.stop.includes(x) || out.stop.push(x));
  for (let i = 0; i < list.length; i++) {
    const q = list[i]!;
    const [was, next] = [list[i - 1], list[i + 1]];
    if (q.t === 'dia') {
      // 자리파기나 접시의 낱말이 바로 뒤에 오고 그 뒤가 지름이 아니면 그것의 지름이다
      const after = list[i + 2];
      if (next && (next.t === 'bore' || next.t === 'sink') && after?.t !== 'dia') continue;
      if (was?.t === 'bore' && out.bore && out.bore.dia === null) out.bore.dia = q.v!;
      else if (was?.t === 'sink') out.sink ??= q.v!;
      else hole(q.v!);
    } else if (q.t === 'ream') {
      hole(q.v!);
      stop('ream');
    } else if (q.t === 'bore') {
      if (out.bore) out.twice = true;
      out.bore ??= { dia: was?.t === 'dia' && next?.t !== 'dia' ? was.v! : null, depth: null };
      on = 'bore';
    } else if (q.t === 'sink') {
      stop('sink');
      if (was?.t === 'dia' && next?.t !== 'dia') out.sink ??= was.v!;
      on = 'sink';
    } else if (q.t === 'thread') {
      if (out.thread) out.twice = true;
      out.thread ??= q.thread!;
      on = 'thread';
    } else if (q.t === 'depth') {
      if (on === 'bore') out.bore!.depth ??= q.v!;
      else if (on === 'thread') out.thread!.depth ??= q.v!;
      else if (on === 'hole') out.depth ??= q.v!;
    } else if (q.t === 'thru') {
      if (on === 'thread') out.thread!.thru = true;
      else out.thru = true;
    } else if (q.t === 'hole') on = 'hole';
    else if (q.t === 'stop') stop(q.stop!);
    else if (q.t === 'side') out.side = q.side!;
  }
  return out.dia !== null || out.thread || out.bore || out.stop.includes('pipe') || out.stop.includes('ream') ? out : null;
}
