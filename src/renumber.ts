/**
 * 626차: 줄 번호(N)를 다시 매긴 새 파일을 짓는다(순수 셈 — 화면은 src/app/number-ui.ts, 합치기 상자도 쓴다).
 *
 * 줄 머리에 이미 N이 있는 줄만 파일의 차례대로 새 번호를 받는다. 번호가 없던 줄과 프로그램에는 넣지 않는다. 줄의 수와 차례는 그대로다.
 *
 * | N을 가리키는 것 | 어느 줄인가 |
 * |---|---|
 * | `GOTO n`(IF · WHILE 안의 것도) · `M97 P` · `M96 P` · 선반의 `G70 ~ G73 P Q`(체계 C는 `G72 ~ G75`) | 같은 프로그램(O에서 다음 O까지)의 N. 거기 없으면 파일에 하나뿐인 N |
 * | 부프로그램의 `M99 P` | 부르는 프로그램의 N이다. 파일에 하나뿐이거나 제 프로그램에만 있을 때만 정할 수 있다 |
 *
 * 짐작하지 않는다: 변수로 적은 번호, 같은 번호가 둘이라 어느 줄인지 모르는 것, N이 줄 번호가 아닌 것(G10 L50의 매개변수 번호)은 까닭을 말하고 짓지 않는다.
 * 지은 파일은 다시 읽어 이동과 공구 교환이 처음과 같을 때만 저장한다(place.ts checkPlaced). 일의 양: 줄 수.
 */
import { editBase, editedBytes, type Piece } from './edit';
import { SAME, STEP, Stop, Walker, changesOf, gsOf, stop, type PlaceDoc, type Placed, type Word } from './place';
import type { Why } from './restart';

export interface NumberAsk {
  start: number;
  step: number;
}
export interface Numbered extends Pick<Placed, 'chunks' | 'source' | 'digits' | 'changes'> {
  bytes: Uint8Array<ArrayBuffer>;
  /** 번호를 다시 매긴 줄의 수와 처음 · 마지막 번호 */
  count: number;
  first: number;
  last: number;
  /** 번호를 가리키는 값을 고친 줄: 줄, 새 글 */
  refs: { line: number; text: string }[];
  /** 줄마다의 새 글(바뀐 줄만) */
  texts: Map<number, string>;
  notes: Why[];
}
type NumberResult = { ok: true; made: Numbered } | { ok: false; whys: Why[] };

/** N은 다섯 자리까지다(RS274/NGC. 컨트롤러마다 더 받기도 한다) */
export const MOST_N = 99999;
export const NO_NUMBERS = '줄 번호(N)가 있는 줄이 없습니다. 번호가 없던 프로그램에는 넣지 않습니다.';
const DIALECT = '이 컨트롤러의 프로그램은 줄 번호를 다시 매기지 않습니다.';
const TOO_BIG = (n: number): string => `마지막 번호가 다섯 자리를 넘습니다(N${n}). 처음 번호나 간격을 줄이십시오.`;
const VAR = '번호를 변수나 식으로 적어, 어느 줄로 가는지 정할 수 없습니다.';
const TWICE = (n: number): string => `N${n}이(가) 여러 줄에 있어, 어느 줄을 가리키는지 정할 수 없습니다.`;
const LOST = (n: number): string => `가리키는 N${n}이(가) 이 파일에 없습니다.`;
const PARAM = 'G10으로 매개변수를 적는 줄이 있습니다. 거기의 N은 줄 번호가 아닙니다.';
const INNER = 'M98에 Q나 H가 있습니다. 부프로그램의 어느 줄부터인지를 가리킬 수 있어 고치지 않습니다.';
const MIDDLE = '줄 머리가 아닌 자리에 N이 있습니다.';
const N_NOTE = '주석에 적은 N 번호는 고치지 않았습니다.';

/** 프로그램이 시작하는 줄 */
const PROGRAM = /^\s*(?:\/\d?\s*)?(?:N\s*\d+\s*)?[O:]\s*\d/i;
/** 주석을 빈칸으로(자리는 그대로) */
const bare = (t: string): string => t.replace(/\([^)]*\)?|;.*$/g, (c) => ' '.repeat(c.length));

export function* makeNumbered(d: PlaceDoc & { latheSystem?: string }, bytes: Uint8Array, ask: NumberAsk): Generator<void, NumberResult> {
  try {
    if (d.kind !== 'gcode' || d.dialect === 'siemens') stop(DIALECT, -1);
    const w = new Walker(d, false);
    const count = d.source.lineCount;
    /** 줄마다 몇째 프로그램인가 */
    const block = new Int32Array(count);
    /** 머리에 번호가 있는 줄 → 새 번호, 처음 번호 → 그 줄들 */
    const fresh = new Map<number, number>();
    const at = new Map<number, number[]>();
    let blocks = 0;
    /** 주 프로그램(파일의 첫 코드가 있는 것) */
    let main = -1;
    let last = 0;
    /** 앞을 0으로 채워 적는 파일의 자릿수(N0010이면 4) */
    let width = 0;
    for (let i = 0; i < count; i++) {
      if (i % STEP === STEP - 1) yield;
      const row = w.row(i);
      if (PROGRAM.test(w.text(i))) blocks++;
      block[i] = blocks;
      if (main < 0 && row.words.length) main = blocks;
      const gs = gsOf(row);
      if (gs.includes(10) && row.words.some((x) => x.c === 'L' && (x.v === 50 || x.v === 52))) stop(PARAM, i);
      const [n] = row.words;
      // G65 · G66의 N은 매크로에 넘기는 값이다
      if (row.words.some((x, k) => k > 0 && x.c === 'N') && !gs.some((g) => g === 65 || g === 66 || g === 66.1)) stop(MIDDLE, i);
      if (n?.c !== 'N') continue;
      if (n.v === null) stop(VAR, i);
      last = ask.start + fresh.size * ask.step;
      fresh.set(i, last);
      at.set(n.v!, [...(at.get(n.v!) ?? []), i]);
      const digits = w.text(i).slice(n.from, n.end);
      if (/^0\d/.test(digits)) width = width ? Math.min(width, digits.length) : digits.length;
    }
    if (!fresh.size) stop(NO_NUMBERS, -1);
    if (last > MOST_N) stop(TOO_BIG(last), -1);

    /** 줄 i에서 N n으로 가는 줄의 새 번호 */
    const goes = (n: number, i: number, back = false): number => {
      const all = at.get(n) ?? [];
      const own = all.filter((l) => block[l] === block[i]);
      if (!all.length) stop(LOST(n), i);
      // 부프로그램의 M99 P는 부른 쪽의 줄이다: 번호가 두 군데에 있으면 모른다
      const list = back ? all : own.length ? own : all;
      if (list.length > 1) stop(TWICE(n), i);
      return fresh.get(list[0]!)!;
    };
    const system = d.latheSystem ?? 'A';
    const rough = new Set(d.lathe && d.dialect !== 'linuxcnc' && d.dialect !== 'mach3' ? (system === 'C' ? [72, 73, 74, 75] : [70, 71, 72, 73]) : []);
    const texts = new Map<number, string>();
    const refs: Numbered['refs'] = [];
    let noted = -1;
    for (let i = 0; i < count; i++) {
      if (i % STEP === STEP - 1) yield;
      const src = w.text(i);
      const row = w.row(i);
      const out: { at: number; end: number; v: number }[] = [];
      const [head] = row.words;
      if (fresh.has(i)) out.push({ at: head!.from, end: head!.end, v: fresh.get(i)! });
      const own = out.length;
      const point = (x: Word | undefined, back = false): void => {
        if (!x) return;
        if (x.v === null) stop(VAR, i);
        out.push({ at: x.from, end: x.end, v: goes(x.v!, i, back) });
      };
      const word = (c: string): Word | undefined => row.words.find((x) => x.c === c && !x.comma);
      const ms = row.words.flatMap((x) => (x.c === 'M' && x.v !== null ? [x.v] : []));
      if (ms.includes(97) || ms.includes(96)) point(word('P'));
      if (ms.includes(98) && (word('Q') || word('H'))) stop(INNER, i);
      if (ms.includes(99)) point(word('P'), block[i] !== main);
      if (rough.size && word('P') && word('Q') && gsOf(row).some((g) => rough.has(g))) for (const c of ['P', 'Q']) point(word(c));
      const code = bare(src);
      for (const m of code.matchAll(/GOTO\s*(\d+)?/gi)) {
        if (m[1] === undefined) stop(VAR, i);
        const end = m.index + m[0].length;
        // GOTO1[…]이나 소수처럼 수가 이어지면 식이다
        if (/^[\s]*[.[#+*/-]/.test(code.slice(end))) stop(VAR, i);
        out.push({ at: end - m[1]!.length, end, v: goes(Number(m[1]), i) });
      }
      if (noted < 0) for (const c of src.matchAll(/\([^)]*\)?/g)) for (const m of c[0].matchAll(/(?:^|[^A-Z])N\s*(\d+)/gi)) if (at.has(Number(m[1]))) noted = i;
      if (!out.length) continue;
      const lead = fresh.has(i) ? out[0] : null;
      let text = src;
      for (const e of out.sort((a, b) => b.at - a.at)) {
        const was = src.slice(e.at, e.end);
        text = text.slice(0, e.at) + String(e.v).padStart(e === lead ? width : /^0\d/.test(was) ? was.length : 0, '0') + text.slice(e.end);
      }
      if (text !== src) texts.set(i, text);
      if (out.length > own) refs.push({ line: i, text });
    }
    const pieces: Piece[] = [];
    for (let i = 0; i < count; i++) {
      const text = texts.get(i);
      const back = pieces[pieces.length - 1];
      if (text !== undefined) pieces.push({ text, from: i });
      else if (back && 'n' in back) back.n++;
      else pieces.push({ at: i, n: 1 });
    }
    const changes = yield* changesOf(d);
    return {
      ok: true,
      made: {
        bytes: editedBytes(editBase(bytes), pieces).bytes,
        count: fresh.size,
        first: ask.start,
        last,
        refs,
        texts,
        notes: noted < 0 ? [] : [{ text: N_NOTE, line: noted }],
        chunks: [{ from: 0, to: d.moves.count, t: SAME, link: false }],
        source: Int32Array.from({ length: count }, (_, i) => i),
        digits: 6,
        changes,
      },
    };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [e.why] };
    throw e;
  }
}
