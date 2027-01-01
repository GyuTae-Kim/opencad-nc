/**
 * 653차: 도면에서 구멍에 붙은 글 하나의 뜻(순수 셈) — 「4-⌀9 THRU ⌴⌀15 ↧9」, 「2-M8X1.25 DP 15」, 「#10-24 UNC-2B」. 글을 구멍에 잇는 것은 hole-sets.ts다.
 *
 * **모르는 것은 짐작하지 않는다.** 읽지 못한 낱말(odd)과, 읽었지만 짓지 않는 것(stop: 관용 나사 · 왼나사 · 인서트 · 지름을 모르는 리머)을 그대로 준다.
 *
 * | 헷갈리는 글 | 읽는 법 |
 * |---|---|
 * | `1/4-20` · `#10-24` · `10-32 UNF` | 앞의 수는 개수가 아니라 나사의 크기다 |
 * | `4-1/4-20` | 4개, 1/4-20 |
 * | `M8X20` | 20은 거친 나사의 피치보다 커서 피치가 아니다. 깊이인지도 적혀 있지 않으므로 읽지 못한 것으로 둔다 |
 * | `Rc1/4` · `PT1/4-19` · `NPT 1/4-18` · `1 1/4-11.5 NPT` · `G1/4A` (656차) | 관용 나사다. 앞의 수는 개수도 1/4 나사도 아니다. 호칭과 산 수를 pipe에 주고, 그 뒤의 깊이와 관통은 나사의 것이다. 탭으로는 짓지 않으므로 stop에도 든다 |
 * | `⌀60 PCD` · `BCD 60` | 구멍의 지름이 아니라 볼트 원이다 |
 * | `⌀.375 [9.53]` | 네모 괄호 안은 다른 단위로 다시 적은 것이라 보지 않는다 |
 * | `⌀15 C'BORE` · `C'BORE ⌀15` | 낱말의 바로 뒤가 지름이면 그것, 아니면 바로 앞의 것 |
 * | `⌀9.8 DRILL ⌀10H7` (654차) | 10은 리머의 지름, 9.8은 그 앞 드릴의 지름이다. 리머의 낱말이 지름에 붙어 있지 않으면(`⌀9.8 THRU, REAM TO SUIT`) 어느 지름인지 모른다 |
 * | `⌵⌀11 X 90°` (654차) | 접시에 붙은 각만 접시의 각이다. 모따기의 45°는 보지 않는다 |
 * | `⌀10 DP 8 FROM BOTTOM` · `바닥에서` · `裏から` · `VON UNTEN` (654차) | 아랫면에서 파라는 글이다. 윗면의 구멍이 아니다 |
 *
 * 일의 양: 글의 길이.
 */
import { COARSE, NUMBERED } from './holes';
import { pipeText, type PipeText } from './pipe-thread';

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
/** pipe = 관용 나사, left = 왼나사, insert = 인서트 자리, ream = 지름을 모르는 리머 */
export type CalloutStop = 'pipe' | 'left' | 'insert' | 'ream';
export interface Callout {
  count: number | null;
  /** 구멍의 지름과 깊이(도면의 단위) */
  dia: number | null;
  depth: number | null;
  thru: boolean;
  thread: Thread | null;
  /** 656차: 관용 나사의 호칭과, 나사에 붙은 깊이와 관통 */
  pipe: (PipeText & { depth: number | null; thru: boolean }) | null;
  bore: { dia: number | null; depth: number | null } | null;
  /** 654차: 접시의 지름과 온 각(도) */
  sink: { dia: number | null; angle: number | null } | null;
  /** 654차: 리머나 끼워 맞춤의 지름과 깊이. 그러면 dia와 depth는 그 앞 드릴의 것이다 */
  ream: { dia: number; depth: number | null } | null;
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
type Token = { t: 'dia' | 'depth' | 'thread' | 'count' | 'skip' | 'thru' | 'bore' | 'sink' | 'hole' | 'stop' | 'side' | 'ream' | 'angle' | 'reamer'; v?: number; thread?: Thread; pipe?: PipeText; stop?: CalloutStop; side?: 'far' | 'both' };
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
/** 656차: 관용 나사. 「4-PT1/8」의 4는 크기가 아니다(뒤의 부호에 분수가 붙음) */
const MARK = '(?:NPTF?|PT|PF|PS|BSP[PT]?)';
const PIPES: readonly Rule[] = [
  [at(String.raw`(NPTF?|RC|RP|PT|PF|PS|BSP[PT]?|G)\s*(${NUM})(?:\s*-\s*(\d+(?:\.5)?))?(?![\d.])(?:\s?[AB]${END})?`), (m) => ({ t: 'stop', stop: 'pipe', pipe: pipeText(m[1]!, m[2]!, m[3], true) })],
  [at(String.raw`(${NUM})(?:\s*-\s*(\d+(?:\.5)?))?\s*-?\s*(${MARK})${END}(?!\d|\s*\d+/\d)`), (m) => ({ t: 'stop', stop: 'pipe', pipe: pipeText(m[3]!, m[1]!, m[2]) })],
];
/** 차례대로 대어 본다: 앞의 것이 이긴다 */
const RULES: readonly Rule[] = [
  // ── 관용 나사: 1/4 나사로 읽으면 안 된다 ──
  ...PIPES,
  ...THREADS,
  // ── 구멍이 아닌 지름과 모따기 ──
  [at(String.raw`(?:P\.?C\.?D\.?|B\.?C\.?D?\.?|BOLT\s*CIRCLE)\s*[:=]?\s*\u2300?\s*${NUM}`), () => ({ t: 'skip' })],
  [at(String.raw`\u2300?\s*${NUM}\s*(?:P\.?C\.?D\.?|B\.?C\.?D?\.?|BOLT\s*CIRCLE)${END}`), () => ({ t: 'skip' })],
  [at(String.raw`(?:\d+\s*[-X]\s*)?C\s?\d+(?:[.,]\d+)?(?![\d.])`), () => ({ t: 'skip' })],
  [at(String.raw`(?:X\s*)?(\d+(?:[.,]\d+)?)\s*(?:\u00b0|DEG${END})`), (m) => ({ t: 'angle', v: value(m[1]!) })],
  // ── 깊이 ──
  [at(String.raw`(?:\u21a7|DEPTH|DEEP|DP(?:\.(?!\d))?|깊이|深さ?|TIEFE?)\s*[:=]?\s*(${NUM})(?:\s*MM|")?`), (m) => ({ t: 'depth', v: value(m[1]!) })],
  [at(String.raw`(${NUM})\s*(?:MM|")?\s*(?:DEEP|DEPTH|DP\.?|깊이|TIEF)${END}`), (m) => ({ t: 'depth', v: value(m[1]!) })],
  // ── 지름. 끼워 맞춤(H7)이면 리머의 것이다 ──
  [at(String.raw`\u2300\s*(${NUM})\s*(?:MM|")?\s*(?:[FGHJKMNPS]S?\d{1,2})(?![\dA-Z])`), (m) => ({ t: 'ream', v: value(m[1]!) })],
  [at(String.raw`\u2300\s*(${NUM})(?:\s*MM|")?(?:\s*\u00b1\s*${NUM}|\s*\+\s*${NUM}\s*/?\s*-?\s*${NUM})?`), (m) => ({ t: 'dia', v: value(m[1]!) })],
  [at(String.raw`(${NUM})\s*(?:MM|")?\s*(?:DRILL|DR\.?|드릴|キリ|钻)${END}`), (m) => ({ t: 'dia', v: value(m[1]!) })],
  // 「DRILL 20 DEEP」의 20은 깊이다
  [at(String.raw`(?:DRILL|드릴)\s*\u2300?\s*(${NUM})(?![\d.,/]|\s*(?:MM|")?\s*(?:DEEP|DEPTH|DP|깊이|TIEF))`), (m) => ({ t: 'dia', v: value(m[1]!) })],
  [at(String.raw`(?:REAM(?:ED|ER|ING)?|RM\.?|리머|リーマ|铰)\s*(?:\u2300\s*(${NUM})(?:\s*[FGHJKMNPS]S?\d{1,2}(?![\dA-Z]))?|(${NUM})\s*[FGHJKMNPS]S?\d{1,2}(?![\dA-Z]))`), (m) => ({ t: 'ream', v: value(m[1] ?? m[2]!) })],
  [at(String.raw`(${NUM})\s*(?:MM|")?\s*(?=(?:REAM|RM\.?${END}|리머|リーマ|铰))`), (m) => ({ t: 'ream', v: value(m[1]!) })],
  [at(String.raw`(${NUM})\s*(?=(?:C\s*['/.-]?\s*BORE|CBORE|深?座ぐり|ザグリ|자리\s*파기|沉孔))`), (m) => ({ t: 'dia', v: value(m[1]!) })],
  // ── 개수 ──
  [at(String.raw`(\d{1,3})\s*(?:PLCS?\.?|PLACES|PL\.?|EA\.?|HOLES|OFF|개소|개|ヶ所|箇所|か所|处)${END}`), (m) => ({ t: 'count', v: Number(m[1]) })],
  // ── 낱말 ──
  [at(String.raw`(?:THRU|THROUGH|THR\.?)(?:\s*ALL)?${END}|관통|통공|貫通|通し|通孔|DURCH(?:GEHEND|GANG)?${END}`), () => ({ t: 'thru' })],
  [at(String.raw`\u2334|COUNTER\s*-?\s*BORED?${END}|C\s*['/.-]?\s*BORED?${END}|CBORE${END}|C\.?B\.?${END}|SPOT\s*-?\s*FACED?${END}|S\.?F\.?${END}|자리\s*파기|카운터\s*보어|深?座ぐり|ザグリ|沉孔|FLACHSENK\w*`), () => ({ t: 'bore' })],
  [at(String.raw`\u2335|COUNTER\s*-?\s*SINK${END}|C\s*['/.-]?\s*SINK${END}|CSK${END}|접시|皿|KEGELSENK\w*|SENKUNG`), () => ({ t: 'sink' })],
  [at(String.raw`REAM(?:ED|ER|ING)?${END}|RM\.?${END}|리머|リーマ|铰`), () => ({ t: 'reamer' })],
  [at(String.raw`(?:HELI\s*-?\s*COIL|HELICAL\s*INSERT|STI|E-?SERT|INSERT)${END}|인서트|헬리\s*코일|ヘリサート`), () => ({ t: 'stop', stop: 'insert' })],
  [at(String.raw`(?:LH|L\.H\.?|LEFT\s*-?\s*HAND)${END}|왼\s*나사|左ねじ`), () => ({ t: 'stop', stop: 'left' })],
  // ── 어느 면에서: 654차에 바닥 · 밑 · 裏 · VON UNTEN까지. 전에는 읽지 못한 낱말로 두고 윗면의 막힌 구멍으로 권했다 ──
  [at(String.raw`(?:FROM\s+(?:THE\s+)?)?(?:FAR|BACK|OPP(?:OSITE)?\.?|REAR|OTHER|UNDER|BOTTOM)\s*-?\s*SIDE${END}|FROM\s+(?:THE\s+)?(?:BOTTOM|BACK|REAR|BELOW|BEHIND|UNDERNEATH)${END}|(?:뒷|배|이|후|밑|아랫)\s*면(?:\s*쪽)?(?:\s*에서?)?|하면\s*에서|(?:바닥|아래|밑|뒤)(?:\s*[면쪽])?\s*에서|아래쪽|반대\s*[면쪽](?:\s*에서?)?|(?:裏|背)[面側]?(?:から|より)?|[下反]面(?:から|より)?|反対側(?:から|より)?|VON\s+(?:UNTEN|HINTEN)${END}|(?:R(?:\u00dc|UE?)CK|UNTER|GEGEN)SEITE${END}`), () => ({ t: 'side', side: 'far' })],
  [at(String.raw`BOTH\s*SIDES?${END}|양\s*면|양쪽|両面|两面|BEIDSEITIG${END}`), () => ({ t: 'side', side: 'both' })],
  [at(String.raw`FROM\s+(?:THE\s+)?(?:TOP|FRONT|ABOVE)${END}|(?:TOP|FRONT|THIS)\s*SIDE${END}|(?:윗|앞)\s*면(?:\s*에서?)?|위\s*에서|(?:上面|表[面側]?|正面)(?:から|より)?|VON\s+(?:OBEN|VORN)${END}|(?:VORDER|OBER)SEITE${END}`), () => ({ t: 'skip' })],
  [at(String.raw`(?:TAP\s*-?\s*DRILL|DRILL|PILOT|드릴|キリ|钻孔?|밑\s*구멍|하혈|下穴)${END}`), () => ({ t: 'hole' })],
  [at(String.raw`(?:TAP(?:PED|S)?|THREAD|TYP|HOLES?|NEAR\s*SIDE|EQ(?:UALLY)?\.?\s*(?:SP(?:ACED|\.)?)?|ON|OF|AND|FOR|REF|FULL|X)${END}|탭|나사|구멍|タップ|[()/&,;:.+-]`), () => ({ t: 'skip' })],
];
/** 맨 앞의 개수: 뒤에 구멍이나 나사의 크기가 와야 한다 */
const COUNT = at(String.raw`\(?\s*(\d{1,3})\s*[-X]\s*\)?\s*(?=\u2300|M\s?\d|#|${NUM}\s*-\s*\d|${NUM}\s*(?:DRILL|DR${END}|드릴|キリ|TAP|탭|REAM|RM|리머|リーマ|铰)|(?:RC|RP|G|${MARK})\s*\d|${NUM}(?:\s*-\s*\d+(?:\.5)?)?\s*-?\s*${MARK}|TAP|탭|REAM|리머|DRILL|드릴|C\s*['/.-]?\s*BORE|\u2334|(?:FROM|VON|FAR|BACK|REAR)\s|[뒷배]\s*면|바닥|아랫|밑|裏|背面|下面)`);

/** 글의 꼴을 하나로: 대문자, 지름 기호, 곱하기 기호, 네모 괄호 안의 다른 단위 */
const plain = (t: string): string => t.normalize('NFKC').toUpperCase().replace(/[\u00d8\u03a6\u2205\u2300\u29b0]/g, '\u2300').replace(/[\u00d7\u2715\u2716*]/g, 'X').replace(/[\u2019\u2018`\u00b4]/g, "'").replace(/[\u2013\u2014\u2212\u2010\u2011]/g, '-').replace(/\[[^\]]*\]/g, ' ');

/** 구멍의 글일 수 있는가: 도면의 글은 거의 다 아니므로 먼저 가볍게 거른다 */
const MAYBE = /[\u2300\u2334]|M\s?\d|#\s?\d|\d\s*-\s*\d|\d\s*(?:UN|NPT|PT|PF|PS|BSP|REAM|RM|C\.?\s?B|DR)|(?:NPTF?|PT|PF|PS|RC|RP|G|BSP[PT]?)\s*\d|BORE|DRILL|드릴|리머|자리\s*파기|카운터|キリ|座ぐり|ザグリ|リーマ|钻|铰|沉孔|FACE|FLACHSENK/;
/** 글 하나. 구멍의 글이 아니면(지름도 나사도 자리파기도 없으면) null. 한 문단이 넘는 글(주기 사항)은 구멍의 글이 아니다 */
export function readCallout(text: string): Callout | null {
  if (text.length > 400) return null;
  const s = plain(text);
  if (!MAYBE.test(s)) return null;
  const out: Callout = { count: null, dia: null, depth: null, thru: false, thread: null, pipe: null, bore: null, sink: null, ream: null, side: null, stop: [], twice: false, odd: [] };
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
        const read = ([re, make]: Rule): Token | null => { re.lastIndex = k; const m = re.exec(s); return m && make(m); };
        const pipe = own && read(PIPES[1]!)?.pipe;
        const size = pipe ? pipe.sized : own && THREADS.some(read);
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
  let on = 'hole' as 'hole' | 'thread' | 'pipe' | 'bore' | 'sink' | 'ream';
  const hole = (v: number): void => {
    if (out.dia !== null && Math.abs(out.dia - v) > 1e-9) out.twice = true;
    out.dia ??= v;
    on = 'hole';
  };
  const stop = (x: CalloutStop): void => void (out.stop.includes(x) || out.stop.push(x));
  const ream = (v: number): void => {
    if (out.ream && Math.abs(out.ream.dia - v) > 1e-9) out.twice = true;
    out.ream ??= { dia: v, depth: null };
    on = 'ream';
  };
  for (let i = 0; i < list.length; i++) {
    const q = list[i]!;
    const [was, next] = [list[i - 1], list[i + 1]];
    if (q.t === 'dia') {
      // 자리파기나 접시의 낱말이 바로 뒤에 오고 그 뒤가 지름이 아니면 그것의 지름이다
      const after = list[i + 2];
      if (next && (next.t === 'bore' || next.t === 'sink' || next.t === 'reamer') && after?.t !== 'dia') {
        if (next.t === 'reamer') ream(q.v!);
        continue;
      }
      // ⌀11 X 82° CSK
      if (next?.t === 'angle' && after?.t === 'sink' && list[i + 3]?.t !== 'dia') continue;
      if (was?.t === 'bore' && out.bore && out.bore.dia === null) out.bore.dia = q.v!;
      else if (out.sink && out.sink.dia === null && (was?.t === 'sink' || (was?.t === 'angle' && list[i - 2]?.t === 'sink'))) out.sink.dia = q.v!;
      else hole(q.v!);
    } else if (q.t === 'ream') {
      ream(q.v!);
    } else if (q.t === 'reamer') {
      // 리머의 지름이 낱말에 붙어 있지 않으면 어느 지름인지 모른다
      if (!out.ream && next?.t !== 'ream') stop('ream');
    } else if (q.t === 'angle') {
      if (on === 'sink') out.sink!.angle ??= q.v!;
    } else if (q.t === 'bore') {
      if (out.bore) out.twice = true;
      out.bore ??= { dia: was?.t === 'dia' && next?.t !== 'dia' ? was.v! : null, depth: null };
      on = 'bore';
    } else if (q.t === 'sink') {
      // 지름은 바로 앞이나(각이 사이에 들 수 있다) 바로 뒤에 온다
      const lead = was?.t === 'angle' ? list[i - 2] : was;
      if (out.sink) out.twice = true;
      out.sink ??= { dia: lead?.t === 'dia' && next?.t !== 'dia' ? lead.v! : null, angle: was?.t === 'angle' ? was.v! : null };
      on = 'sink';
    } else if (q.t === 'thread') {
      if (out.thread) out.twice = true;
      out.thread ??= q.thread!;
      on = 'thread';
    } else if (q.t === 'depth') {
      if (on === 'bore') out.bore!.depth ??= q.v!;
      else if (on === 'thread') out.thread!.depth ??= q.v!;
      else if (on === 'pipe') out.pipe!.depth ??= q.v!;
      else if (on === 'ream') out.ream!.depth ??= q.v!;
      else if (on === 'hole') out.depth ??= q.v!;
      // 접시에 적은 깊이는 지름과 각에서 나온 것과 다를 수 있다: 사람이 본다
      else out.odd.push(String(q.v));
    } else if (q.t === 'thru') {
      if (on === 'thread') out.thread!.thru = true;
      else if (on === 'pipe') out.pipe!.thru = true;
      else out.thru = true;
    } else if (q.t === 'hole') on = 'hole';
    else if (q.t === 'stop') {
      stop(q.stop!);
      if (q.pipe) {
        if (out.pipe && out.pipe.name !== q.pipe.name) out.twice = true;
        out.pipe ??= { ...q.pipe, depth: null, thru: false };
        on = 'pipe';
      }
    }
    else if (q.t === 'side') out.side = q.side!;
  }
  // 「⌀10 REAM ⌀9.8 DRILL」처럼 어느 것이 리머인지 차례로 알 수 없는 글: 리머는 앞 드릴보다 굵다
  if (out.ream && out.dia !== null && out.dia >= out.ream.dia) out.twice = true;
  return out.dia !== null || out.thread || out.bore || out.ream || out.stop.includes('pipe') || out.stop.includes('ream') ? out : null;
}
