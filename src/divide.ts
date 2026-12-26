/**
 * 627차: 프로그램을 여러 파일로 나눈다(순수 셈 — 화면은 src/app/unfold-ui.ts). 기억 장치가 작은 기계에 나눠 보내거나, 공구마다 따로 돌릴 때 쓴다.
 *
 * 토막 = 처음 파일의 머리(%, 프로그램 번호, 주석) + **되살리는 줄**(restart.ts — 616차 「이 줄부터 다시 시작」이 짓는 것: 상태 · 공구 · 안전한 접근) + 처음 줄들 그대로 + **끝내는 줄**(공구를 올리고 절삭유와 주축을 멈춤) + 그 토막이 부르는 부프로그램.
 *
 * **자르는 자리**: 다시 시작해도 되는 줄에서만 자른다. 보정 · 사이클 · 좌표 회전을 켠 동안과 재료 속은 그런 줄이 아니다(restart.ts walk). 한도 안에 그런 줄이 하나도 없으면 어디부터 어디까지인지 말하고 짓지 않는다.
 *
 * **지은 뒤에 다시 읽어 견준다**(samePart): 토막마다의 이동이 처음 파일의 그 구간과 하나하나 같을 때만 낸다. 구간들은 빈틈없이 이어지므로 토막을 차례로 돌린 것이 처음 파일과 같다.
 *
 * 일의 양: 한 번 훑는 것(줄의 수) × 한도를 맞추는 몇 번. 머리와 끝이 몇 줄인지는 지어 봐야 알기 때문이다.
 */
import { editBase, editedBytes, type Piece } from './edit';
import { FLAG_MACHINE } from './model';
import { bare, headLines, sameAfter, survey, type Foreign, type Kept, type Plan, type RestartDoc, type Why } from './restart';
import { sourceLine } from './text';

export interface DivideAsk {
  by: 'tool' | 'lines' | 'bytes';
  /** 줄 수나 바이트의 한도(by가 tool이면 보지 않는다) */
  most: number;
  /** 새 번호로 쓰지 않을 프로그램 번호가 적힌 글: 펼친 파일을 나누면 처음 파일의 부프로그램이 기계에 남아 있을 수 있다 */
  avoid?: RestartDoc['source'];
}
export interface Part {
  bytes: Uint8Array<ArrayBuffer>;
  /** 처음 파일의 줄 [from, to)와 이동 [move, last) */
  from: number;
  to: number;
  move: number;
  last: number;
  /** 새 파일에서 from이 놓인 줄 */
  at: number;
  loose: number;
  /** 새 줄 → 처음 줄(더한 줄은 -1) */
  source: Int32Array;
  lines: number;
  /** 이 토막에서 쓰는 공구 */
  tools: number[];
  notes: Why[];
}
interface Divided {
  parts: Part[];
  notes: Why[];
  took: Foreign[];
}
type DivideResult = { ok: true; made: Divided } | { ok: false; whys: Why[]; asks: Foreign[] };

const LATHE = '선반 프로그램은 나누지 않습니다. 바깥지름과 안지름에서 공구를 데려가는 길이 달라 정할 수 없습니다.';
const NO_END = '프로그램이 끝나는 줄(M30 · M2)을 찾지 못했습니다.';
const WHOLE = '나눌 자리가 없습니다. 이미 한도 안이거나 공구를 하나만 씁니다.';
const TIGHT = (to: number): string => `이 줄부터 ${to}번 줄까지는 안전하게 자를 자리가 없어 한도를 넘습니다. 한도를 늘리십시오.`;
const SUBS_BIG = '부프로그램만으로 한도에 가깝습니다. 부프로그램을 먼저 펼치거나 한도를 늘리십시오.';
const N_SKIPPED = '이 공구 앞에서는 나누지 않았습니다. 보정이나 사이클을 켠 채이거나, 공구가 어디에 있는지 알 수 없습니다.';
const N_NUMBER = (l: string): string => `한 기계에 함께 넣을 수 있게 프로그램 번호를 나눴습니다: ${l}`;
const N_LIFT = '프로그램에 공구를 기계 끝까지 올리는 줄이 없어, 토막의 끝에서는 이 공구가 가는 가장 높은 데까지만 올립니다.';
const DIFFERS = '지은 파일을 다시 읽으니 이 줄의 이동이 처음 파일과 다릅니다.';

const ENDS = /(?:^|[^A-Z])M0*(?:2|30|17)(?!\d)/;
const semi = (d: RestartDoc): boolean => d.kind === 'heidenhain' || d.dialect === 'siemens';

interface Cut {
  line: number;
  kept: Kept | null;
}
/** 토막 하나의 자리: 줄 [from, to)와 부르기가 있는지 */
interface Span extends Cut {
  to: number;
  last: number;
  calls: boolean;
}

export function* makeDivided(d: RestartDoc & { source: RestartDoc['source'] }, bytes: Uint8Array, ask: DivideAsk, known: ReadonlySet<string> = new Set()): Generator<void, DivideResult> {
  const no = (text: string, line = -1): DivideResult => ({ ok: false, whys: [{ text, line }], asks: [] });
  if (d.lathe) return no(LATHE);
  const src = d.source;
  const count = src.lineCount;
  const hei = d.kind === 'heidenhain';
  const base = editBase(bytes);
  const size = (from: number, to: number): number => (ask.by === 'bytes' ? base.start[Math.max(from, to)]! - base.start[from]! : to - from);
  /** 머리와 끝이 차지하는 몫: 지어 보고 넘치면 늘린다 */
  let extra = ask.by === 'bytes' ? 200 : 8;
  /** 끝나는 줄 뒤의 부프로그램(부르는 토막마다 든다): 한 번 훑어야 안다 */
  let subs = 0;
  for (let turn = 0; ; turn++) {
    const spans: Span[] = [];
    const skipped: number[] = [];
    let now: Cut = { line: 0, kept: null };
    /** 지금 토막에서 마지막으로 본, 잘라도 되는 줄 */
    let spare: (Cut & { calls: number }) | null = null;
    /** 여기까지 부른 수와, 지금 토막이 시작할 때의 수 */
    let [calls, before, end] = [0, 0, -1];
    const found: { tight: Why | null } = { tight: null };
    const close = (at: Cut, called: number): void => {
      spans.push({ ...now, to: at.line, last: at.kept!.move, calls: called > before });
      [now, before] = [at, called];
    };
    /** 줄 i까지 넣으면 한도를 넘는가 */
    const over = (i: number): boolean => size(now.line, i) + extra + (calls > before ? subs : 0) > ask.most;
    const scan = yield* survey(d, known, {
      spot(i, good, swap, keep) {
        if (end >= 0) return;
        const moved = now.kept ? now.kept.move : 0;
        if (ask.by === 'tool') {
          if (!swap) return;
          const k = keep();
          if (k.move <= moved) return;
          if (!good) skipped.push(i);
          else {
            close({ line: i, kept: k }, calls);
          }
          return;
        }
        if (over(i) && spare) {
          close(spare, spare.calls);
          spare = null;
        }
        if (!good) return;
        if (over(i)) found.tight ??= { text: TIGHT(i + 1), line: now.line };
        const k = keep();
        if (k.move > (now.kept?.move ?? 0)) spare = { line: i, kept: k, calls };
      },
      read(_, last, call, stops) {
        if (call) calls++;
        if (stops && end < 0) end = last;
      },
    });
    if (scan.lost || scan.asks.length) return { ok: false, whys: scan.lost ? [scan.lost] : [], asks: scan.asks };
    if (end < 0) return no(NO_END);
    const cut = spare as (Cut & { calls: number }) | null;
    if (ask.by !== 'tool' && over(end + 1)) {
      if (cut) close(cut, cut.calls);
      if (over(end + 1)) found.tight ??= { text: TIGHT(end + 1), line: now.line };
    }
    spans.push({ ...now, to: end, last: d.moves.count, calls: calls > before });
    // ── 끝나는 줄 뒤: 부프로그램과 파일의 꼬리 ──
    let tail = count;
    while (tail > end + 1 && /^\s*(?:%|\d*\s*END PGM.*)?\s*$/i.test(sourceLine(src, tail - 1))) tail--;
    const rest = size(end + 1, tail);
    if (ask.by !== 'tool' && rest !== subs && spans.some((x) => x.calls)) {
      subs = rest;
      if (rest + extra >= ask.most) return no(SUBS_BIG);
      continue;
    }
    if (found.tight) return { ok: false, whys: [found.tight], asks: [] };
    if (spans.length < 2) return no(WHOLE);

    // ── 짓기 ──
    const numbers = names(src, d, spans.length, ask.avoid);
    const parts: Part[] = [];
    const notes: Why[] = [];
    for (const [k, x] of spans.entries()) {
      yield;
      const plan: Plan | Why | null = x.kept ? scan.head(x.line, x.kept) : null;
      if (plan && 'text' in plan) return { ok: false, whys: [plan], asks: [] };
      parts.push(build(k, x, plan));
    }
    const big = ask.by === 'tool' ? 0 : parts.reduce((n, p) => Math.max(n, (ask.by === 'bytes' ? p.bytes.length : p.lines) - ask.most), 0);
    if (big > 0 && turn < 8) {
      extra += big;
      continue;
    }
    if (big > 0) return no(TIGHT(end + 1), 0);
    if (!scan.lift && d.dialect !== 'grbl') notes.push({ text: N_LIFT, line: -1 });
    for (const line of skipped) notes.push({ text: N_SKIPPED, line });
    if (numbers) notes.push({ text: N_NUMBER(numbers.map((x) => (semi(d) ? x : `O${x}`)).join(' · ')), line: -1 });
    return { ok: true, made: { parts, notes, took: scan.took } };

    function build(k: number, x: Span, plan: Plan | null): Part {
      const pieces: Piece[] = [];
      const source: number[] = [];
      const keep = (from: number, to: number): void => {
        if (to <= from) return;
        pieces.push({ at: from, n: to - from });
        for (let i = from; i < to; i++) source.push(i);
      };
      let number = 0;
      let numbered = false;
      const block = (t: string): string => (numbered ? `${number++} ${t}` : t);
      const add = (text: string): void => {
        pieces.push({ text, from: -1 });
        source.push(-1);
      };
      const say = (t: string): string => (semi(d) ? `; ${t}` : `(${t})`);
      /** 머리와 꼬리에 적힌 프로그램의 번호나 이름을 토막의 것으로 */
      const own = (i: number): void => {
        const src2 = sourceLine(src, i);
        const n = /^\s*(\d+)\s/.exec(src2);
        if (hei && n) [number, numbered] = [Number(n[1]) + 1, true];
        const to = k && numbers ? renamed(src2, numbers[0]!, numbers[k]!, d) : src2;
        if (to === src2) return keep(i, i + 1);
        pieces.push({ text: to, from: i });
        source.push(i);
      };
      let at = 0;
      if (plan) {
        for (const i of headLines(src, d, x.line)) own(i);
        add(block(say(`PART ${k + 1} OF ${spans.length}, FROM LINE ${x.line + 1}`)));
        for (const h of plan.head) {
          const rows = h.text.split('\n');
          if (rows.length > 1) add(block(say(h.note)));
          rows.forEach((t, q) => add(q ? t : rows.length > 1 ? block(t) : `${block(t)} ${say(h.note)}`));
        }
        add(block(say('ORIGINAL PROGRAM')));
        at = source.length;
      } else numbered = hei && /^\s*\d+\s/.test(sourceLine(src, 0));
      keep(x.line, x.to);
      if (k === spans.length - 1) keep(end, end + 1);
      else {
        if (numbered) number = Number(/^\s*(\d+)\s/.exec(sourceLine(src, x.to - 1))?.[1] ?? number - 1) + 1;
        const tool = d.moves.tool[Math.max(0, x.last - 1)]!;
        const lift = scan.lift ?? scan.high(tool);
        for (const t of [lift, ...(lift.startsWith('G91') ? ['G90'] : []), 'M9', 'M5']) add(block(t));
        const was = bare(sourceLine(src, end), semi(d));
        if (/^(?:N?\d+\s*)?M0*(?:2|30)$/.test(was)) keep(end, end + 1);
        else {
          add(block(/M0*2(?!\d)/.exec(was) ? 'M2' : 'M30'));
          if (hei && !ENDS.test(was)) own(end);
        }
      }
      if (x.calls) keep(end + 1, tail);
      for (let i = Math.max(tail, end + 1); i < count; i++) own(i);
      const got = editedBytes(base, pieces).bytes;
      const move = x.kept?.move ?? 0;
      const tools = [...new Set(d.moves.tool.subarray(move, x.last))].filter((t) => t >= 0);
      return { bytes: got, from: x.line, to: x.to, move, last: x.last, at, loose: plan?.loose ?? 0, source: Int32Array.from(source), lines: source.length, tools, notes: plan?.notes ?? [] };
    }
  }
}

/** 토막마다의 프로그램 번호(O1000 → O1001 …)나 이름(BEGIN PGM A MM → A_2). 적혀 있지 않으면 null */
const PROGRAM = /^\s*(?:O|:)(\d+)/i;
function names(src: RestartDoc['source'], d: RestartDoc, n: number, avoid = src): string[] | null {
  const used = new Set<number>();
  if (!semi(d)) for (let i = 0; i < avoid.lineCount; i++) used.add(Number(PROGRAM.exec(sourceLine(avoid, i))?.[1] ?? 0));
  let first: string | null = null;
  for (let i = 0; i < src.lineCount; i++) {
    const t = sourceLine(src, i);
    const m = d.kind === 'heidenhain' ? /BEGIN PGM\s+(\S+)/i.exec(t) : d.dialect === 'siemens' ? /^\s*%_N_(\S+?)_MPF/i.exec(t) : PROGRAM.exec(t);
    if (!m) continue;
    first ??= m[1]!;
    if (semi(d)) break;
    used.add(Number(m[1]));
  }
  if (first === null) return null;
  if (semi(d)) return Array.from({ length: n }, (_, k) => (k ? `${first}_${k + 1}` : first!));
  const out = [first];
  for (let v = Number(first); out.length < n; ) if (!used.has(++v)) out.push(String(v).padStart(first.length, '0'));
  return out;
}
const renamed = (t: string, was: string, to: string, d: RestartDoc): string =>
  d.kind === 'heidenhain' ? t.replace(/((?:BEGIN|END) PGM\s+)(\S+)/i, (all, a: string, n: string) => (n === was ? a + to : all)) : d.dialect === 'siemens' ? t.replace(/^(\s*%_N_)(\S+?)(_MPF)/i, (_, a: string, _n, z: string) => a + to + z) : t.replace(/^(\s*(?:O|:))(\d+)/i, (all, a: string, n: string) => (n === was ? a + to : all));

/** 지은 토막의 이동이 처음 파일의 그 구간과 하나하나 같은가. 다르면 그 줄과 무엇이 다른지 */
export function samePart(was: RestartDoc, now: RestartDoc, p: Part): (Why & { what: string }) | null {
  const b = now.moves;
  const line = new Uint32Array(b.count);
  let count = b.count;
  // 끝내는 줄(공구를 올리고 멈춤)은 처음 파일에 없다
  const over = (i: number): boolean => p.source[b.line[i]!]! < 0 && b.line[i]! >= p.at;
  while (count && over(count - 1)) count--;
  for (let i = 0; i < count; i++) {
    const from = p.source[b.line[i]!]!;
    line[i] = from < 0 || b.line[i]! < p.at ? b.line[i]! : from - p.from + p.at;
  }
  const first = { ...was, moves: { ...was.moves, count: p.last } };
  const bad = sameAfter(first, { ...now, moves: { ...b, count, line } }, { line: p.from, at: p.at, move: p.move, loose: p.loose });
  if (bad) return bad.text === DIFFERS ? bad : { ...bad, text: DIFFERS };
  // 끝내는 줄은 곧장 올라가기만 해야 한다
  for (let i = count; i < b.count; i++) {
    const [x, y, z] = [0, 1, 2].map((a) => b.points[i * 3 + 3 + a]! - b.points[i * 3 + a]!) as [number, number, number];
    if (b.flags[i]! & FLAG_MACHINE) continue;
    if (Math.hypot(x, y) > 1e-6 || z < -1e-6) return { text: DIFFERS, what: '끝내는 줄', line: p.to - 1 };
  }
  return null;
}
