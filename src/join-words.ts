/**
 * 628차: Sinumerik과 Heidenhain 프로그램을 한 파일로 합친다(순수 셈 — 화면은 src/app/join-ui.ts, 차례 찾기와 바이트 잇기는 join.ts).
 *
 * G-code와 다른 것:
 *
 * - **공구**: D는 공구마다의 날 번호라 그대로 둔다. 이름으로 부르는 공구는 이름이 곧 공구다: 이름이 같으면 기계는 같은 공구를 꽂는다. Heidenhain의 TOOL CALL에는 회전수 · 이송 · DL · DR이 함께 있어,
 *   같은 공구를 이어 쓸 때도 그 줄을 남긴다.
 * - **겹치는 이름**: 표지(LOOP: · LBL 1) · 가리키는 줄 번호(GOTOF N100) · 부프로그램(L10 · %_N_…_SPF)을 뒤 프로그램에서 빈 이름으로 옮기고, 부르는 줄도 고친다.
 * - **변수**(R · Q · 이름 변수)는 옮기지 않는다. 변수를 쓰는 프로그램은 가운데의 상태를 되살릴 수 없어 공구마다 모으지 않고, 부품마다 끝까지 깎을 때는 뒤에 오는 프로그램이 값을 먼저 넣을 때만 짓는다.
 * - **이음**: 공구를 올리는 줄은 프로그램이 스스로 쓰는 것(SUPA … · … M91)을 그대로 쓴다. 가운데에서 이을 때의 상태는 「이 줄부터 다시 시작」의 머리(restart.ts survey)가 되살린다.
 *   앞 프로그램이 켜 둔 모달 사이클 · 틀은 끝(M30)이 지우던 것이라 이음에서 끈다.
 *
 * 돌아가는 차례와 변수는 글을 다시 풀지 않고 해석기가 돈 차례(steps.ts)에서 얻는다. 지은 파일은 다시 읽어 이동 · 공구 교환 · 프리셋이 모두 짝대로일 때만 낸다(checkWords).
 *
 * 일의 양: 줄 수의 합 + 돈 블록의 수 + 프로그램 수 × 이동 수.
 */
import { EMPTY, LEFT, Leaning, MANY_WCS, NO_TOOL, NUMBER_VAR, N_CHAINED, N_CHARS, N_GREEDY, N_LEFT_ON, N_STAGED, N_STOP, OTHER, ONE, SAME_TWICE, SUB_TOOL, UNITS, WCS_FULL, WCS_TAKEN, COMP, apply, assemble, crosses, free, joinNotice, leanWhy, orderOf, putTop, type Fix, type Item, type JoinAsk, type JoinMap, type JoinPart, type JoinResult, type JoinWhy, type Joined } from './join';
import { pushAll } from './arrays';
import { MOVE_RAPID } from './model';
import { FLOW, NO_END, SAME, SKIP, STEP, Stop, VAR, samePlaced, stop, type Change, type Chunk, type PlaceDoc, type Side } from './place';
import { NO_OWN_FEED, NO_OWN_PLACE, NO_OWN_SPEED, N_OPENED, N_STAYS, Rely, opened } from './opening';
import { liftOf, survey, type Kept, type Plan, type RestartDoc } from './restart';
import { CODE_DWELL, CODE_M, CODE_T, STEP_CALL, STEP_CYCLE, wordCode, type NcSteps } from './steps';
import { sourceLine } from './text';
import { SIE_FLOW, heiEnd, heiLine, sieLine, type HeiLine, type SieLine } from './words';

export type WordsDoc = PlaceDoc & RestartDoc & { steps?: NcSteps; tools: readonly { number: number; name?: string }[] };

const LATHE = '선반 프로그램입니다. 선반 프로그램끼리만 합칩니다.';
const ROTARY = '회전축이나 기울인 평면을 쓰는 프로그램은 합치지 않습니다. 부품마다 도는 중심이 다릅니다.';
const NO_LIFT = '공구를 기계 끝까지 올리는 줄(SUPA · G75 · M91)이 어느 프로그램에도 없습니다. 이 기계에서 안전하게 올리는 방법을 알 수 없습니다.';
export const NO_WCS = '작업 좌표계를 부르는 줄(G54 …)이 없는 프로그램입니다. 기계에 켜져 있는 좌표계를 알 수 없습니다.';
const NO_PRESET = '프리셋을 부르는 줄(CYCL DEF 247)이 없는 프로그램입니다. 다른 프로그램 뒤에서 어느 프리셋으로 돌아가야 하는지 알 수 없습니다.';
const EARLY = '작업 좌표계를 부르기 앞에 움직입니다. 그때 켜져 있는 좌표계를 알 수 없습니다.';
export const DEF_LATE = '변수를 만드는 줄(DEF · EXTERN)은 프로그램의 맨 앞에 있어야 합니다. 이어 붙이면 가운데에 와 알람이 납니다.';
export const SYSTEM_SET = '기계의 표(원점 · 공구 자료)에 값을 적습니다. 다른 프로그램의 값을 덮을 수 있습니다.';
export const STALE_VAR = (l: string): string => `변수 ${l}에 값을 넣기 앞에 읽는데, 앞 프로그램이 그 변수에 값을 넣습니다. 홀로 돌릴 때와 다른 값을 읽게 됩니다.`;
export const PART_ONLY = '이 프로그램의 가운데 상태를 되살릴 수 없어 공구마다 모을 수 없습니다. 「부품마다 끝까지」를 고르십시오.';
export const STALE_AGAIN = (l: string): string => `변수 ${l}에 값을 넣기 앞에 읽는데, 뒤 프로그램이 그 변수에 값을 넣습니다. 파일을 다시 돌리면 홀로 돌릴 때와 다른 값을 읽게 됩니다.`;
const PRESET_AGAIN = '프리셋을 부르는 줄(CYCL DEF 247) 앞에서 움직입니다. 뒤 프로그램이 프리셋을 부르므로, 파일을 다시 돌리면 이 줄이 그 프리셋의 자리에서 움직입니다. 이 줄 앞에 CYCL DEF 247을 넣은 뒤에 합치십시오.';
const SAME_NAME = (n: string): string => `이름이 다른 공구를 같은 공구로 골랐습니다. 새 파일은 「${n}」으로 부릅니다.`;
const DIFFERS = '지은 파일을 다시 읽으니 이 줄의 움직임이 처음 파일과 다릅니다.';

export const N_NAMED = (l: string): string => `이름으로 부르는 공구는 이름이 같으면 한 공구입니다(기계가 이름으로 찾습니다): ${l}`;
const N_CALLS = '같은 공구를 이어 쓰는 자리에도 공구를 부르는 줄은 남겼습니다. 회전수와 보정(D · DL · DR)이 그 줄에서 정해집니다.';
const N_FOREIGN = (l: string): string => `뜻을 모르는 M 코드가 있습니다(${l}). 이음에서는 다시 켜거나 끄지 않습니다.`;
export const N_BLANK = '소재를 적은 줄(BLK FORM · WORKPIECE)은 처음 프로그램의 것만 남겼습니다.';
export const N_RENAMED = (l: string): string => `다른 프로그램과 겹치는 이름을 바꿨습니다: ${l}`;

/** 630차: 부르기와 변수를 풀어 적으면 풀리는 까닭인가(합치기 상자가 바로 펼쳐 다시 짓는다) */
const STALE = STALE_VAR('§').split('§')[1]!;
export const byFlat = (t: string): boolean => [FLOW, VAR, SUB_TOOL, NUMBER_VAR, PART_ONLY].includes(t) || t.endsWith(STALE);

/** 고를 수 있는 작업 좌표계(차례대로) */
export const wordsWcs = (hei: boolean): string[] => (hei ? Array.from({ length: 99 }, (_, k) => `PRESET ${k + 1}`) : [...[54, 55, 56, 57].map((n) => `G${n}`), ...Array.from({ length: 95 }, (_, k) => `G${505 + k}`)]);
/** 이름 → 해석기가 이동마다 적는 번호. Heidenhain의 프리셋은 이동에 나타나지 않는다(checkWords가 따로 본다) */
const wcsIndex = (name: string): number => {
  const n = Number(name.slice(1));
  return name[0] === 'P' ? 0 : n < 60 ? n - 54 : n - 499;
};

interface Seg {
  from: number;
  to: number;
  move: number;
  last: number;
  /** 처음 부르는 공구(해석기의 번호) */
  tool: number;
  plan: Plan | null;
}
interface Read {
  k: number;
  doc: WordsDoc;
  hei: boolean;
  count: number;
  /** 주 프로그램이 끝나는 줄 */
  end: number;
  segs: Seg[];
  lift: string | null;
  wcs: string[];
  /** 좌표계를 부르기 앞에 움직였으면 그 부르는 줄(아니면 -1) */
  early: number;
  /** 공구를 부르는 줄: [줄, 해석기의 번호, 주 프로그램의 줄] */
  changes: Change[];
  tools: number[];
  /** 끝난 뒤에 남는 것을 끄는 줄 */
  off: string[];
  /** 정의한 표지 · 부프로그램 · 가리키는 줄 번호, 적힌 줄 번호 */
  labels: Set<string>;
  subs: Set<string>;
  targets: Set<number>;
  numbers: Set<number>;
  /** 켠 정밀 제어의 갈래 → 줄 */
  modes: Map<string, number>;
  foreign: string[];
  /** 630차: 적기 앞에 쓰는 갈래와 적은 코드들(opening.ts) */
  rely: Rely;
}
/** 정의한 표지 · 부프로그램, 가리키는 줄 번호, 적힌 줄 번호 */
export type Said = Pick<Read, 'labels' | 'subs' | 'targets' | 'numbers'>;
export interface Names {
  labels: Map<string, string>;
  subs: Map<string, string>;
  numbers: Map<number, number>;
}

const run2 = <T>(m: Map<string, T>, key: string, make: () => T): T => {
  const had = m.get(key);
  if (had !== undefined) return had;
  const v = make();
  m.set(key, v);
  return v;
};
const hollow = (t: string): boolean => /^\s*(?:N?\d+\s*)?$/i.test(t);
export const SIE_MODES: readonly [RegExp, string][] = [[/^G(?:64\d?|60)$/, 'G64'], [/^(?:SOFT|BRISK|DRIVE)/, 'SOFT'], [/^FFW/, 'FFWON'], [/^COMP(?:ON|CURV|CAD|SURF)$/, 'COMPCAD'], [/^CYCLE832$/, 'CYCLE832'], [/^DYN/, 'DYNFINISH'], [/^CF(?:C|TCP|IN)$/, 'CFTCP'], [/^G45[01]$/, 'G451']];
const HEI_ENDS = /^M(?:2|02|30)$/;

// ── 630차: 첫 프로그램이 적지 않고 기대는 것 ──
/** 켜져 있던 틀을 끄는 줄(Heidenhain) */
const HEI_OFF: Record<number, string[]> = { 7: ['CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+0', 'CYCL DEF 7.2 Y+0', 'CYCL DEF 7.3 Z+0'], 8: ['CYCL DEF 8.0 MIRROR IMAGE', 'CYCL DEF 8.1'], 10: ['CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+0'], 11: ['CYCL DEF 11.0 SCALING FACTOR', 'CYCL DEF 11.1 SCL 1'] };
/** 한 블록이 적은 모달 */
function heiSaid(rely: Rely, x: HeiLine): void {
  const code = x.words.map((w) => w.t).join(' ');
  const def = /^CYCL DEF (7|8|10|11)\.([1-9])(.*)$/.exec(code);
  if (def) {
    // 원점은 적은 축만 옮긴다
    if (def[1] === '7') for (const [, a, v] of def[3]!.matchAll(/ I?([XYZ])([-+\dQ.]+)/g)) rely.say(`7${a}`, Number(v) === 0 ? 'off' : 'on', x.skip);
    else rely.say(def[1]!, (def[1] === '8' ? !def[3]!.trim() : Number(/[-+]?[\d.]+/.exec(def[3]!)?.[0]) === (def[1] === '11' ? 1 : 0)) ? 'off' : 'on', x.skip);
  } else if (/^TRANS DATUM/.test(code)) for (const a of 'XYZ') if (/ RESET\b/.test(code) || code.includes(` ${a}`)) rely.say(`7${a}`, / RESET\b/.test(code) ? 'off' : 'on', x.skip);
  if (/^CYCL DEF 247\b/.test(code)) rely.say('wcs', 'on', x.skip);
  for (const w of x.words) if (/^F(?:[-+.\dQ]|AUTO|U|Z)/.test(w.t)) rely.say('feed', 'F', x.skip);
}
function heiUses(rely: Rely, x: HeiLine, line: number, cuts: boolean): void {
  const [w] = x.words;
  // 사이클은 정의에 적은 이송으로 간다. FMAX로 가서 사이클을 부르는 줄도 그렇다
  if (cuts && /^(?:L|C|CR|CT|LP|CP|CTP|APPR|DEP)$/.test(w?.t ?? '') && !x.words.some((q) => q.t === 'FMAX')) rely.use(line, 'feed');
  if (!/^(?:L|C|CR|CT|LP|CP|CTP|APPR|DEP|CYCL|CALL)$/.test(w?.t ?? '') || (w!.t === 'CYCL' && x.words[1]?.t === 'DEF') || x.words.some((q) => /^M9[12]$/.test(q.t))) return;
  if (cuts || x.words.some((q) => /^I?[XYZ][-+Q\d.]/.test(q.t))) rely.use(line, 'wcs', '7X', '7Y', '7Z', '8', '10', '11');
}
const SIE_FRAMES = /^A?(?:TRANS|ROT|ROTS|SCALE|MIRROR)$/;
function sieSaid(rely: Rely, { tokens, skip }: SieLine, line = -1): void {
  const say = (group: string, code: string): void => rely.say(group, code, skip);
  for (const x of tokens) {
    const code = x.c === 'G' ? `G${x.v}` : x.c;
    if (/^(?:G[0123]|G33|CIP|CT)$/.test(code)) say('motion', code);
    else if (/^G1[789]$/.test(code)) say('plane', code);
    else if (/^G7(?:00|10|0|1)$/.test(code)) say('unit', code);
    else if (/^G4[012]$/.test(code)) say('comp', code);
    else if (/^G9[01]$/.test(code)) say('abs', code);
    else if (/^G(?:9[345]|96\d?|97\d?)$/.test(code)) say('per', code);
    else if (/^G(?:5[4-7]|5\d\d)$/.test(code)) say('wcs', code);
    else if (code === 'MCALL') say('cycle', tokens.length > 1 ? 'on' : 'MCALL');
    else if (code === 'F') say('feed', 'F');
    else if (/^S\d?$/.test(code)) say('speed', 'S');
    else if (SIE_FRAMES.test(code)) {
      // 앞의 틀에 더하는 것(ATRANS)은 앞의 것에 기댄다
      if (code[0] === 'A') rely.use(line, 'frame');
      say('frame', tokens.length > 1 ? 'on' : 'TRANS');
    }
  }
}
function sieUses(rely: Rely, { tokens }: SieLine, line: number, moved: boolean, cuts: boolean, motion: string): void {
  const on = (re: RegExp): boolean => tokens.some((x) => re.test(x.c === 'G' || x.c === 'M' ? `${x.c}${x.v}` : x.c));
  if (on(/^M[34]$/)) rely.use(line, 'speed');
  const axis = on(/^(?:[XYZ]|AP|RP)$/) && !on(/^(?:G4|G11[012]|A?(?:TRANS|ROT|ROTS|SCALE|MIRROR)|WORKPIECE|DEF)$/);
  if (!axis && !moved) return;
  rely.use(line, 'unit', 'abs', 'cycle');
  if (axis && !on(/^(?:G[0123]|G33|CIP|CT)$/)) rely.use(line, 'motion');
  if (on(/^(?:SUPA|G153|G53|G74|G75)$/)) return;
  rely.use(line, 'wcs', 'frame', 'comp');
  if (cuts || (axis && motion !== 'G0')) rely.use(line, 'plane', 'per', 'feed');
}

/** 뒤 프로그램의 겹치는 표지 · 부프로그램 · 가리키는 줄 번호에 새 이름을 준다. told = 무엇을 바꿨는지 */
export function renames(reads: readonly Said[], hei: boolean): { rename: Names[]; told: string[] } {
  const rename: Names[] = reads.map(() => ({ labels: new Map(), subs: new Map(), numbers: new Map() }));
  const [labels, subs] = [new Set<string>(), new Set<string>()];
  const all = new Set(reads.flatMap((r) => [...r.labels, ...r.subs]));
  const every = new Set(reads.flatMap((r) => [...r.numbers]));
  let fresh = 1000;
  const next = (used2: { has(n: string): boolean }): number => {
    while (used2.has(String(++fresh)) || used2.has(`L${fresh}`) || every.has(fresh));
    return fresh;
  };
  const other = (n: string, k: number): string => {
    if (/^\d+$/.test(n)) return String(next(all));
    if (/^L\d+$/.test(n)) return `L${next(all)}`;
    const text = n.replace(/^"|"$/g, '');
    const quote = n[0] === '"' ? '"' : '';
    let to = '';
    for (let i = k + 1; ; i++) if (!all.has((to = `${quote}${text}_${i}${quote}`))) break;
    all.add(to);
    return to;
  };
  const told: string[] = [];
  reads.forEach((r, k) => {
    const n = rename[k]!;
    for (const l of r.labels) if (labels.has(l)) n.labels.set(l, other(l, k));
    for (const l of r.subs) if (subs.has(l)) n.subs.set(l, other(l, k));
    for (const t of r.targets) if (reads.some((q, j) => j !== k && q.numbers.has(t))) n.numbers.set(t, next(all));
    for (const l of r.labels) labels.add(n.labels.get(l) ?? l);
    for (const l of r.subs) subs.add(n.subs.get(l) ?? l);
    for (const [a, b] of [...n.labels, ...n.subs]) told.push(`${hei ? 'LBL ' : ''}${a} → ${b}`);
    for (const [a, b] of n.numbers) told.push(`N${a} → N${b}`);
  });
  return { rename, told };
}

/** 가운데의 상태를 되살리지 못한 까닭. 다른 차례로는 합칠 수 있다고 함께 말한다 */
class Middle extends Stop {}
/** 줄을 낱말로 나눈 것을 담아 둔다 */
export class Lines {
  private readonly sie: (SieLine | undefined)[] = [];
  private readonly hei: (HeiLine | undefined)[] = [];
  constructor(private readonly doc: WordsDoc) {}
  text(i: number): string {
    return sourceLine(this.doc.source, i);
  }
  s(i: number): SieLine {
    return (this.sie[i] ??= sieLine(this.text(i)));
  }
  h(i: number): HeiLine {
    return (this.hei[i] ??= heiLine(this.text(i), i > 0 && /~\s*$/.test(this.text(i - 1))));
  }
}

/** 한 줄이 정의한 표지 · 부프로그램 · 줄 번호와, 갈래가 가리키는 줄 번호(Sinumerik) */
export function sieNames(out: Said, L: { text(i: number): string; s(i: number): SieLine }, i: number): void {
  const x = L.s(i);
  if (x.number !== null) out.numbers.add(x.number);
  if (x.tokens[0]?.as === 'label' && x.tokens[0].c !== 'ENDLABEL') out.labels.add(x.tokens[0].c);
  const t = L.text(i);
  const sec = SECTION.exec(t);
  if (sec && i > 0) out.subs.add((sec[1] ?? sec[2]!).toUpperCase());
  for (const m of t.slice(0, x.note).matchAll(/\b(?:GOTO[FBC]?|REPEATB?)\s+(?:N(\d+)\b)?(?:\s*N(\d+)\b)?/gi)) for (const n of [m[1], m[2]]) if (n) out.targets.add(Number(n));
}
/** 부프로그램의 머리 줄 */
export const SECTION = /^\s*(?:%_N_(\w+?)_SPF\b|(?:N\d+\s+)?PROC\s+([A-Z_]\w*))/i;

function* read(k: number, doc: WordsDoc, byTool: boolean, L: Lines, lift: string | null): Generator<void, Read> {
  const hei = doc.kind === 'heidenhain';
  const s = doc.steps!;
  const count = doc.source.lineCount;
  if (doc.lathe) stop(LATHE, -1);
  if (s.fault) throw new Stop(s.fault);
  const out: Read = { k, doc, hei, count, end: -1, segs: [], lift: null, wcs: [], early: -1, changes: [], tools: [], off: [], labels: new Set(), subs: new Set(), targets: new Set(), numbers: new Set(), modes: new Map(), foreign: [], rely: new Rely() };

  // ── 끝나는 줄 ──
  const last = s.count - 1;
  if (last < 0 || s.depth[last] || !endsAt(doc, L, s.line[last]!)) stop(NO_END, -1);
  out.end = s.line[last]!;

  // ── 온 글에서: 이름과 줄 번호 ──
  for (let i = 0; i < count; i++) {
    if (i % STEP === STEP - 1) yield;
    if (hei) {
      const w = L.h(i).words;
      if (w[0]?.t === 'LBL' && w[1] && !/^"?0"?$/.test(w[1].t)) out.labels.add(w[1].t.toUpperCase());
    } else sieNames(out, L, i);
  }

  // ── 돈 차례에서: 공구 · 좌표계 · 상태 ──
  let main = 0;
  const wcs = (name: string, q: number): void => {
    if (!out.wcs.length && s.move[q]) out.early = s.line[q]!;
    if (!out.wcs.includes(name)) out.wcs.push(name);
  };
  const m6 = !hei && Array.from({ length: count }, (_, i) => i).some((i) => L.s(i).tokens.some((x) => x.c === 'M' && x.v === 6));
  let ready = -1;
  const number = (t: string): number => (/^\d+$/.test(t) ? Number(t) : (doc.tools.find((x) => x.number >= 100000 && x.name === t.replace(/^"|"$/g, ''))?.number ?? -1));
  const framed = new Set<number>();
  let comp = false;
  let motion = 'G0';
  for (let q = 0; q < s.count; q++) {
    if (q % STEP === STEP - 1) yield;
    const i = s.line[q]!;
    if (!s.depth[q]) main = i;
    // 630차: 무엇을 적기 앞에 쓰는가
    const [from, to] = [s.move[q]!, s.move[q + 1] ?? doc.moves.count];
    let cuts = false;
    for (let j = from; j < to && !cuts; j++) cuts = doc.moves.kind[j] !== MOVE_RAPID;
    if (hei) {
      heiSaid(out.rely, L.h(i));
      heiUses(out.rely, L.h(i), i, cuts);
    } else {
      const x = L.s(i);
      sieSaid(out.rely, x, i);
      for (const t of x.tokens) if (t.c === 'CIP' || t.c === 'CT' || (t.c === 'G' && t.v !== null && t.v <= 3)) motion = t.c === 'G' ? `G${t.v}` : t.c;
      sieUses(out.rely, x, i, to > from, cuts, motion);
    }
    if (hei) {
      const w = L.h(i).words;
      const code = w.map((x) => x.t).join(' ');
      if (L.h(i).skip && /^(?:TOOL|CYCL DEF|CALL|LBL|L .*M(?:2|30)\b)/.test(code)) stop(SKIP, i);
      if (w[0]?.t === 'TOOL' && w[1]?.t === 'CALL' && w[2] && !/^[XYZ]$/.test(w[2].t) && !/^[SF]\d/.test(w[2].t)) {
        const t = number(sourceLine(doc.source, i).slice(w[2].at, w[2].end));
        if (t < 0) stop(NUMBER_VAR, i);
        out.changes.push([i, t, main]);
      }
      const def = /^CYCL DEF (\d+)(?:\.\d)?/.exec(code);
      if (def?.[1] === '247') {
        const text = Array.from({ length: heiEnd((l) => L.text(l), i, count) - i }, (_, a) => L.text(i + a)).join(' ');
        const n = /Q339\s*=\s*\+?(\d+)(?![\d.])/i.exec(text);
        if (!n) stop(NUMBER_VAR, i);
        const name = `PRESET ${Number(n![1])}`;
        wcs(name, q);
      } else if (def && ['7', '8', '10', '11', '26'].includes(def[1]!)) framed.add(Number(def[1]));
      else if (def?.[1] === '32' && !out.modes.has('CYCL DEF 32')) out.modes.set('CYCL DEF 32', i);
      if (/^TRANS DATUM/.test(code)) framed.add(7);
      if (/^PLANE\b|^CYCL DEF 19\b|\bM12[89]\b|^FUNCTION TCPM/.test(code) || w.some((x) => /^I?[ABC][-+]/.test(x.t))) stop(ROTARY, i);
      for (const x of w) if (/^R[0LR]$/.test(x.t)) comp = x.t !== 'R0';
      continue;
    }
    const { tokens, skip } = L.s(i);
    if (skip && (s.flags[q]! & STEP_CALL || tokens.some((x) => x.c === 'T' || (x.c === 'M' && (x.v === 6 || x.v === 30)) || (x.c === 'G' && x.v !== null && x.v >= 54)))) stop(SKIP, i);
    for (const x of tokens) {
      if (x.c === 'T' && (x.as === 'word' || x.as === 'set')) {
        const text = sourceLine(doc.source, i).slice(x.from, x.end).trim();
        ready = x.v !== null || text[0] === '"' ? number(x.v !== null ? String(x.v) : text) : -1;
        if (ready < 0) stop(NUMBER_VAR, i);
        if (!m6 && ready) out.changes.push([i, ready, main]);
      } else if (x.c === 'M' && x.v === 6) {
        if (ready < 0) stop(NUMBER_VAR, i);
        out.changes.push([i, ready, main]);
      } else if (x.c === 'G' && x.v !== null && ((x.v >= 54 && x.v <= 57) || (x.v >= 505 && x.v <= 599))) {
        const name = `G${x.v}`;
        wcs(name, q);
      } else if (x.c === 'G' && (x.v === 40 || x.v === 41 || x.v === 42)) comp = x.v !== 40;
      else if (x.c === 'G' && x.v === 500) stop(NO_WCS, i);
      else if (/^\$(?:P_UIFR|TC_)/.test(x.c) && x.as === 'set') stop(SYSTEM_SET, i);
      else if (/^(?:CYCLE800|TRAORI|TRANSMIT|TRACYL|TRAANG)$/.test(x.c) || (/^[ABC]$/.test(x.c) && x.as !== 'name')) stop(ROTARY, i);
      const mode = SIE_MODES.find(([re]) => re.test(x.c === 'G' ? `G${x.v}` : x.c));
      if (mode && !out.modes.has(mode[1])) out.modes.set(mode[1], i);
    }
    if (/^\s*(?:N\d+\s*)?(?:DEF|EXTERN)\b/i.test(sourceLine(doc.source, i)) && !s.depth[q] && k) stop(DEF_LATE, i);
  }
  if (!out.changes.length) stop(NO_TOOL, -1);
  out.tools = [...new Set(out.changes.map((x) => x[1]))].filter((t) => t > 0);
  // ── 끝난 뒤에 남는 것 ──
  if (comp) stop(COMP, out.end);
  const f = s.frames[s.frames.length - 1];
  if (hei) {
    if (f && (f.xf || f.off.some((v) => v))) {
      if (framed.has(26)) stop(LEFT('CYCL DEF 26'), out.end);
      for (const n of [7, 8, 10, 11]) if (framed.has(n)) pushAll(out.off, HEI_OFF[n]!);
    }
  } else {
    if (s.flags[last]! & STEP_CYCLE) out.off.push('MCALL');
    if (f?.xf) out.off.push('TRANS');
  }

  // ── 토막 ──
  const cuts: { line: number; kept: Kept }[] = [];
  const known = new Set<string>();
  let skipped = -1;
  for (let turn = 0; ; turn++) {
    cuts.length = 0;
    skipped = -1;
    const scan = yield* survey(doc, known, {
      spot(i, good, swap, keep) {
        if (!byTool || !swap || i > out.end) return;
        const kept = keep();
        if (kept.move <= (cuts.at(-1)?.kept.move ?? 0)) return;
        if (good) cuts.push({ line: i, kept });
        else if (skipped < 0) skipped = i;
      },
      read() {},
    }, lift);
    out.lift = scan.lift;
    if (scan.asks.length && !turn) {
      for (const x of scan.asks) known.add(x.code);
      out.foreign = scan.asks.map((x) => x.code);
      continue;
    }
    const inner = out.changes.find((x) => x[0] !== x[2]);
    if (byTool && out.changes.length > 1) {
      if (inner) stop(SUB_TOOL, inner[0]);
      if (scan.lost && scan.lost.line <= out.end) throw new Middle(scan.lost);
      if (skipped >= 0) stop(PART_ONLY, skipped);
    }
    const all = [{ line: 0, kept: null as Kept | null }, ...(byTool ? cuts : [])];
    out.segs = all.map((c, q): Seg => {
      const next = all[q + 1];
      const [move, last2] = [c.kept?.move ?? 0, next?.kept?.move ?? doc.moves.count];
      const plan = c.kept ? scan.head(c.line, c.kept) : null;
      if (plan && 'text' in plan) throw new Middle(plan);
      // 처음 부르는 공구: 토막 안에서 처음 바꾸는 것
      const to = next?.line ?? out.end;
      const tool = out.changes.find((x) => x[2] >= c.line && x[2] < Math.max(to, c.line + 1))?.[1] ?? doc.moves.tool[Math.min(move, doc.moves.count - 1)]!;
      return { from: c.line, to, move, last: last2, tool, plan };
    });
    return out;
  }
}

/** 프로그램이 처음 공구를 부른 뒤 첫 절삭까지 X · Y를 적지 않았으면 그 축과 줄. 돈 차례대로 본다 */
function leanOf(doc: WordsDoc): Leaning['lean'] {
  const s = doc.steps!;
  const lean = new Leaning(doc, { abs: true });
  for (let q = 0; q < s.count && !lean.done; q++) lean.line(s.line[q]!, sourceLine(doc.source, s.line[q]!), s.move[q]!, s.move[q + 1] ?? doc.moves.count);
  return lean.lean;
}

/** 새 파일에서 공구를 부르는 글: 번호 또는 "이름" */
export const literal = (doc: WordsDoc, t: number): string => (t >= 100000 ? `"${doc.tools.find((x) => x.number === t)?.name ?? t}"` : String(t));

export function* makeJoinedWords(parts: readonly JoinPart[], ask: JoinAsk): Generator<void, JoinResult> {
  let part = 0;
  try {
    if (parts.length < 2) stop(ONE, -1);
    const docs = parts.map((p) => p.doc as WordsDoc);
    const [first] = docs as [WordsDoc];
    const hei = first.kind === 'heidenhain';
    const lines = docs.map((d) => new Lines(d));
    const reads: Read[] = [];
    const up = docs.filter((d) => d.kind === first.kind && d.dialect === first.dialect).map(liftOf).find(Boolean) ?? null;
    for (const [k, d] of docs.entries()) {
      part = k;
      if (d.dialect !== first.dialect || d.kind !== first.kind) stop(OTHER, -1);
      if (d.units !== first.units) stop(UNITS, -1);
      reads.push(yield* read(k, d, ask.order === 'tool', lines[k]!, up));
    }
    part = -1;
    const notes: Joined['notes'] = [];
    const no = (text: string, line: number, k: number): never => {
      throw new Stop({ text, line, part: k } as JoinWhy);
    };
    // ── T0으로 비우기만 하는 토막은 뺀다 ──
    const zeros: [number, Seg][] = [];
    for (const r of reads) {
      const zero = r.segs.filter((x) => !x.tool);
      for (const x of zero) zeros.push([r.k, x]);
      for (const x of zero) if (x.last > x.move && Array.from({ length: x.last - x.move }, (_, q) => x.move + q).some((i) => r.doc.moves.kind[i])) no(EMPTY, x.from, r.k);
      r.segs = r.segs.filter((x) => x.tool);
      if (!r.segs.length) no(NO_TOOL, -1, r.k);
    }

    // ── 공구 ──
    const maps = reads.map((): JoinMap => ({ t: new Map([[0, 0]]), h: new Map(), d: new Map(), wcs: new Map() }));
    /** 프로그램의 공구 → 새 파일에서 부르는 글 */
    const called: Map<number, string>[] = [];
    const written = new Set(reads.flatMap((r) => r.tools.filter((t) => t < 100000)));
    const taken = new Map<string, number>();
    const named = new Set<string>();
    reads.forEach((r, k) => {
      const mine = new Map<number, string>();
      const roots = new Set<string>();
      for (const t of r.tools) {
        const own = literal(r.doc, t);
        const root = ask.same.get(`${k}:${t}`);
        let to = own;
        if (root) {
          if (roots.has(root)) no(SAME_TWICE, r.changes.find((x) => x[1] === t)?.[0] ?? -1, k);
          roots.add(root);
          const [rk, rt] = root.split(':').map(Number) as [number, number];
          to = called[rk]!.get(rt)!;
          if (own[0] === '"' && to !== own) notes.push({ text: SAME_NAME(to.replace(/"/g, '')), line: r.changes.find((x) => x[1] === t)?.[0] ?? -1, part: k });
        } else if (taken.has(own) && own[0] === '"') named.add(own);
        else if (taken.has(own)) {
          const n = free(written);
          written.add(n);
          to = String(n);
        }
        mine.set(t, to);
        maps[k]!.t.set(t, to[0] === '"' ? t : Number(to));
      }
      called.push(mine);
      for (const v of mine.values()) taken.set(v, k);
    });
    if (named.size) notes.push({ text: N_NAMED([...named].join(' ')), line: -1 });

    // ── 작업 좌표계 ──
    const names = wordsWcs(hei);
    const base = ask.wcs.map((x) => x);
    const used = new Set(reads[0]!.wcs);
    for (const n of reads[0]!.wcs) maps[0]!.wcs.set(n, n);
    /** 프로그램이 좌표계를 부르지 않을 때 이음에서 부를 것(모르면 null) */
    const starts0: (string | null)[] = reads.map((r) => (r.early < 0 ? (r.wcs[0] ?? null) : null));
    reads.forEach((r, k) => {
      if (!k) return;
      const to = base[k] ?? null;
      if (r.early >= 0) no(EARLY, r.early, k);
      if (to === null) {
        if (r.wcs.length > 1) no(MANY_WCS, -1, k);
        const at = reads[0]!.wcs[0] ?? null;
        if (at === null !== !r.wcs.length) no(hei ? NO_PRESET : NO_WCS, -1, at === null ? 0 : k);
        for (const n of r.wcs) maps[k]!.wcs.set(n, at!);
        starts0[k] = at;
        return;
      }
      const from = Math.max(0, names.indexOf(to));
      if (used.has(to)) no(WCS_TAKEN(to), -1, k);
      const mine: string[] = [];
      (r.wcs.length ? r.wcs : ['']).forEach((n, i) => {
        const v = i ? names.slice(from).find((x) => !used.has(x) && !mine.includes(x)) : to;
        if (!v) return no(WCS_FULL, -1, k);
        mine.push(v);
        if (n) maps[k]!.wcs.set(n, v);
      });
      for (const v of mine) used.add(v);
      starts0[k] = mine[0]!;
      if (!hei && !r.wcs.length) no(NO_WCS, -1, k);
    });
    if (!hei) reads.forEach((r, k) => void (r.wcs.length || no(NO_WCS, -1, k)));

    // ── 올리는 줄 ──
    const lift = reads.map((r) => r.lift).find(Boolean) ?? null;
    if (!lift) no(NO_LIFT, -1, 0);
    const lifts = reads.map((r) => {
      const t = r.lift ?? lift!;
      return hei || /\bG0?[01]\b/.test(t) ? t : `G0 ${t}`;
    });

    // ── 차례 ──
    let list = reads.flatMap((r, k) => r.segs.map((s) => ({ k, s })));
    if (ask.order === 'tool') {
      const line = parts.map((_, k) => k);
      let chained = false;
      parts.forEach((p, k) => {
        for (let j = 0; j < k; j++)
          if (crosses(parts[j]!.box, p.box)) {
            const [a, b] = [line[j]!, line[k]!];
            line.forEach((v, i) => (line[i] = v === a || v === b ? Math.min(a, b) : v));
            chained = true;
          }
      });
      if (chained) notes.push({ text: N_CHAINED, line: -1 });
      const rows = [...new Set(line)].map((id) => list.filter((x) => line[x.k] === id));
      const ids = new Map<string, number>();
      const { list: best, exact } = yield* orderOf(rows.map((l) => l.map((x) => run2(ids, called[x.k]!.get(x.s.tool)!, () => ids.size + 1))));
      if (!exact) notes.push({ text: N_GREEDY, line: -1 });
      list = best.map(([p, i]) => rows[p]![i]!);
    }
    // ── 변수: 새 차례에서 앞에 온 프로그램이 값을 넣는데, 뒤의 것이 넣기 앞에 읽는가 ──
    const seq = [...new Set(list.map((x) => x.k))];
    seq.forEach((b, i) => {
      for (const a of seq.slice(0, i)) {
        const [had, now] = [docs[a]!.steps!.uses, docs[b]!.steps!.uses];
        const stale = [...now].filter(([n, x]) => !x.first && had.get(n)?.sets);
        if (stale.length) no(STALE_VAR(stale.map(([n]) => n).slice(0, 6).join(' · ')), stale[0]![1].line, b);
      }
      // 630차: 다시 돌리면 뒤의 것이 넣은 값이 남아 있다
      for (const a of seq.slice(i + 1)) {
        const [had, now] = [docs[a]!.steps!.uses, docs[b]!.steps!.uses];
        const stale = [...now].filter(([n, x]) => !x.first && had.get(n)?.sets);
        if (stale.length) no(STALE_AGAIN(stale.map(([n]) => n).slice(0, 6).join(' · ')), stale[0]![1].line, b);
      }
    });
    if (hei && starts0.includes(null)) {
      // 지금 켜진 프리셋으로 도는 프로그램은 맨 앞에서만 그대로다
      let set = false;
      for (const { k } of list) {
        if (set && starts0[k] === null) no(NO_PRESET, -1, k);
        set ||= starts0[k] !== null;
      }
      // 630차: 다시 돌리면 뒤에서 켠 프리셋이 남아 있다(어느 것이었는지는 글에 없다)
      const { rely } = reads[list[0]!.k]!;
      if (set && rely.used.has('wcs')) no(PRESET_AGAIN, rely.used.get('wcs')!, list[0]!.k);
    }
    if (!hei) {
      const d = docs[0]!.steps!;
      for (let q = 0; q < d.count; q++) if (!d.depth[q] && /^\s*(?:N\d+\s*)?(?:DEF|EXTERN)\b/i.test(lines[0]!.text(d.line[q]!)) && (list[0]!.k || list[0]!.s !== reads[0]!.segs[0])) no(DEF_LATE, d.line[q]!, 0);
    }

    // ── 겹치는 이름 ──
    const { rename, told } = renames(reads, hei);
    if (told.length) notes.push({ text: N_RENAMED(told.slice(0, 12).join(', ')), line: -1 });

    // ── 늘어놓기 ──
    const out: Item[] = [];
    const order: Joined['order'] = [];
    const changes: Change[] = [];
    const chunks: Chunk[] = [];
    const starts: number[] = [];
    const gone0: number[] = [];
    reads.reduce((n, r) => (starts.push(n), n + r.count), 0);
    const sides = reads.map((r, k): Side => {
      const wcs = new Map([...maps[k]!.wcs].map(([a, b]) => [wcsIndex(a), wcsIndex(b)]));
      return { doc: r.doc, base: starts[k]!, tool: (n) => n, h: (n) => n, d: (n) => n, wcs: (n) => wcs.get(n) ?? n };
    });
    for (const [k, x] of zeros) for (let i = x.from; i < x.to; i++) gone0.push(starts[k]! + i);
    /** 630차: 끼운 줄이 적은 모달 */
    const added = new Rely();
    const say = (k: number, ...l: string[]): void => {
      for (const text of l) {
        out.push({ k, from: -1, text });
        if (hei) heiSaid(added, heiLine(text));
        else sieSaid(added, sieLine(text));
      }
    };
    let staged = false;
    let blank = false;
    let inHand = '';
    /** 일부러 뺀 줄: 견주기가 이 줄의 코드는 찾지 않는다 */
    const gone = new Set(gone0);
    /** 번호와 이름을 옮긴 줄. drop = 끝내는 낱말(M30)을 뺀다. null이면 줄을 뺀다 */
    const edited = (k: number, src: string, x: SieLine | HeiLine, o: { drop?: boolean; reorder?: boolean; bare?: string | null } = {}): string => (hei ? heiEdit(src, x as HeiLine, called[k]!, reads[k]!, rename[k]!, maps[k]!, o) : sieEdit(src, x as SieLine, called[k]!, reads[k]!, rename[k]!, maps[k]!, o));
    const wcsLine = (name: string): string[] => (hei ? [`CYCL DEF 247 DATUM SETTING ~`, `Q339=+${Number(name.slice(7))} ;DATUM NUMBER`] : [name]);
    const [r0] = reads as [Read];
    // 처음 프로그램의 머리는 어느 토막으로 시작하든 파일의 처음에 있어야 한다
    let head = 0;
    const heads = (i: number): boolean => {
      const t = lines[0]!.text(i);
      return !t.trim() || /^\s*(?:%|;)/.test(t) || (hei && /^\s*(?:\d+\s+)?(?:BEGIN PGM|BLK FORM|;|\*)/i.test(t));
    };
    while (head < r0.end && heads(head)) head++;
    for (let i = 0; i < head; i++) out.push({ k: 0, from: i, text: null });
    const reorder = ask.order === 'tool' && list.length > reads.length;
    list.forEach(({ k, s }, at) => {
      const r = reads[k]!;
      const before = list[at - 1];
      const natural = before?.k === k && r.segs.indexOf(before.s) === r.segs.indexOf(s) - 1;
      const tool = called[k]!.get(s.tool)!;
      if (before ? !natural : k > 0 || s !== r.segs[0]) {
        // 630차: 머리가 자리를 되살리지 않는 토막(프로그램의 처음)이 앞의 자리에 기대면, 우연히 같은 자리에서 끝났어도 말한다
        const lean = before && !s.plan ? leanOf(r.doc) : null;
        if (lean) throw new Stop({ ...leanWhy(lean), part: k } as JoinWhy);
        const note = hei ? `; PROGRAM ${k + 1} T${tool.replace(/"/g, '')}` : `; PROGRAM ${k + 1} T${tool.replace(/"/g, '')}`;
        const word = (t: string): string => (hei ? `L ${t}` : t);
        const left = before && before.s === reads[before.k]!.segs.at(-1) ? reads[before.k]!.off : [];
        // 모달 사이클은 올리는 줄보다 먼저 끈다: 켠 채로는 축을 적은 줄마다(올리는 줄에서도) 구멍을 뚫는다
        const [modal, off] = [left.filter((t) => t === 'MCALL'), left.filter((t) => t !== 'MCALL')];
        // 앞 토막이 이미 올리는 줄로 끝났으면 다시 올리지 않는다
        const high = !!before && bared(out, lines, hei) === lifts[before.k]!.toUpperCase().trim();
        const up = high ? [] : [lifts[before?.k ?? k]!];
        const plan = s.plan;
        // 좌표계를 부르지 않는 프로그램은 머리에도 없다
        const own = starts0[k];
        if (plan) {
          // 되살리는 머리: 상태를 끄고 올리는 줄 뒤에, 앞 프로그램이 남긴 것을 끈다
          const cut = plan.head.map((x) => x.note).indexOf('TOOL UP') + 1;
          const row = (x: Plan['head'][number]): string[] => x.text.split('\n').map((t) => edited(k, t, hei ? heiLine(t) : sieLine(t)));
          say(k, note, ...modal, ...plan.head.slice(0, cut).flatMap(row), ...(cut ? [] : up), word('M9'), word('M5'), ...off, ...(own && !plan.head.some((x) => /^(?:WORK OFFSET|DATUM)/.test(x.note)) ? wcsLine(own) : []), ...plan.head.slice(cut).flatMap(row));
        } else {
          say(k, note, ...modal, ...(hei ? [] : ['G90 G40']), ...up, word('M9'), word('M5'), ...off, ...(hei ? [] : ['G17 G94']), ...(own ? wcsLine(own) : []));
        }
      }
      for (let i = k ? s.from : Math.max(s.from, head); i < s.to; i++) {
        const src = lines[k]!.text(i);
        const x = hei ? lines[k]!.h(i) : lines[k]!.s(i);
        if (k && s.from === 0 && drops(hei, src)) {
          if (/BLK FORM|WORKPIECE/i.test(src)) blank = true;
          gone.add(starts[k]! + i);
          continue;
        }
        const text = edited(k, src, x, { reorder });
        if (reorder && text !== src && isStaged(hei, src)) {
          staged = true;
          gone.add(starts[k]! + i);
        }
        if (text === src) out.push({ k, from: i, text: null });
        else if (!hollow(text)) out.push({ k, from: i, text });
        else gone.add(starts[k]! + i);
      }
      if (s === r.segs.at(-1)) {
        // 끝 줄에 함께 적은 것(L Z+100 R0 FMAX M30)은 그 부품의 마지막 토막에 든다
        const src = lines[k]!.text(r.end);
        if (!/^\s*(?:\d+\s+)?END\s+PGM/i.test(src) && !/^\s*(?:N\d+\s*)?RET\b/i.test(src)) {
          const text = edited(k, src, hei ? lines[k]!.h(r.end) : lines[k]!.s(r.end), { drop: true });
          if (!hollow(text) && !/^\s*(?:N?\d+\s*)?(?:L|STOP)?\s*(?:;.*)?$/i.test(text)) out.push({ k, from: r.end, text });
        }
      }
      // 든 공구가 바뀌는 것만 교환이다: 회전수만 바꾸려고 같은 공구를 다시 부르는 줄이 있고, 부품마다 끝까지면 토막 하나에 공구가 여럿이다
      const calls = r.changes.filter((x) => x[2] >= s.from && x[2] < s.to).map((x) => x[1]);
      for (const t of calls.length ? calls : [s.tool]) {
        const name = called[k]!.get(t) ?? literal(r.doc, t);
        if (name === inHand && order.at(-1)?.part === k) continue;
        order.push({ part: k, tool: maps[k]!.t.get(t) ?? t, swap: name !== inHand, ...(name[0] === '"' ? { name: name.slice(1, -1) } : {}) });
        inHand = name;
      }
      for (const [l, t, main] of r.changes) if (main >= s.from && main < s.to) changes.push([starts[k]! + l, t, k]);
      if (natural) chunks[chunks.length - 1]!.to = s.last;
      else chunks.push({ from: s.move, to: s.last, t: SAME, link: true, side: sides[k]!, apart: s !== r.segs[0], ...(s.plan ? {} : { line: s.from }) });
    });

    // ── 끝과 부프로그램 ──
    const tails = reads.map((r, k) => {
      const l: number[] = [];
      for (let i = r.end + 1; i < r.count; i++) if (lines[k]!.text(i).trim() && !/^\s*(?:\d+\s+)?END\s+PGM/i.test(lines[k]!.text(i))) l.push(i);
      return l;
    });
    const src = lines[0]!.text(r0.end);
    const plain = hei ? /^\s*(?:\d+\s+)?M0?(?:2|30)\s*(?:;.*)?$/i.test(src) : /^\s*(?:N\d+\s*)?M0?(?:2|30)\s*(?:;.*)?$/i.test(src);
    if (plain) out.push({ k: 0, from: r0.end, text: null });
    else if (!hei || tails.some((l) => l.length) || !/END\s+PGM/i.test(src)) say(0, 'M30');
    // 633차: 표지 사이에 둔 윤곽은 주 프로그램의 줄이라, 앞 프로그램의 부프로그램 머리보다 앞에 모은다. 뒤에 두면 그 부프로그램의 줄이 되어 사이클이 윤곽을 찾지 못한다
    const heads2 = tails.map((l, k) => {
      let n = 0;
      while (n < l.length && (hei || !SECTION.test(lines[k]!.text(l[n]!)))) n++;
      return n;
    });
    for (const [k, l] of [...tails.map((x, k) => [k, x.slice(0, heads2[k])] as const), ...tails.map((x, k) => [k, x.slice(heads2[k])] as const)]) {
      for (const i of l) {
        const t = lines[k]!.text(i);
        const text = edited(k, t, hei ? lines[k]!.h(i) : lines[k]!.s(i));
        out.push({ k, from: i, text: text === t ? null : text });
      }
    }
    if (hei) {
      let i = r0.end;
      while (i < r0.count && !/^\s*(?:\d+\s+)?END\s+PGM/i.test(lines[0]!.text(i))) i++;
      if (i < r0.count) out.push({ k: 0, from: i, text: null });
    }

    // ── 끝 → 처음(630차) ──
    const relies = [...reads.map((r) => r.rely), added];
    const { rely } = r0;
    /** 첫 프로그램의 머리로 시작하는가. 아니면 이음이 틀 말고는 모두 적었다 */
    const own = list[0]!.k === 0 && list[0]!.s === r0.segs[0];
    const codes = (g: string): string[] => relies.flatMap((r) => [...(r.said.get(g) ?? [])]);
    if (own) for (const [g, text] of [['feed', NO_OWN_FEED], ['speed', NO_OWN_SPEED]] as const) if (rely.used.has(g) && codes(g).length) no(text, rely.used.get(g)!, 0);
    const lean = own ? leanOf(r0.doc) : null;
    if (lean) no(NO_OWN_PLACE(lean.axes.map((a) => 'XY'[a]).join(' · ')), lean.line, 0);
    const top: string[] = [];
    if (hei) {
      const lost = (g: string): boolean => (!own || rely.used.has(g)) && codes(g).includes('on');
      if (['7X', '7Y', '7Z'].some(lost)) pushAll(top, HEI_OFF[7]!);
      for (const n of [8, 10, 11]) if (lost(String(n))) pushAll(top, HEI_OFF[n]!);
    } else {
      const [unit] = codes('unit');
      if (own && unit && rely.used.has('unit')) top.push(unit);
      const modal = own ? opened(rely, relies, [['cycle', 'MCALL'], ['abs', 'G90'], ['plane', 'G17'], ['comp', 'G40'], ['per', 'G94'], ['motion', 'G0']]) : codes('cycle').includes('on') ? ['MCALL'] : [];
      if (modal[0] === 'MCALL') top.push(modal.shift()!);
      if (modal.length) top.push(modal.join(' '));
      if (own && rely.used.has('wcs') && maps.some((m) => [...m.wcs.values()].some((v) => v !== 'G54'))) top.push('G54');
      if ((!own || rely.used.has('frame')) && codes('frame').includes('on')) top.push('TRANS');
    }
    if (top.length) {
      // 변수를 만드는 줄(DEF)은 프로그램의 맨 앞에 있어야 한다
      let to = head;
      if (!hei) for (let i = head; i < out.length && out[i]!.k === 0 && out[i]!.from >= 0 && out[i]!.from < (r0.changes[0]?.[0] ?? 0); i++) if (/^\s*(?:N\d+\s*)?(?:DEF|EXTERN|PROC|WORKPIECE)\b/i.test(lines[0]!.text(out[i]!.from))) to = i + 1;
      putTop(out, to, top);
      notes.push({ text: N_OPENED(top.join(hei ? ' / ' : ' ')), line: -1, part: 0 });
    }

    // ── 조심할 것 ──
    if (staged) notes.push({ text: N_STAGED, line: -1 });
    if (blank) notes.push({ text: N_BLANK, line: -1 });
    if (order.some((x) => !x.swap)) notes.push({ text: N_CALLS, line: -1 });
    for (const [k, r] of reads.entries()) {
      if (r.foreign.length) notes.push({ text: N_FOREIGN(r.foreign.slice(0, 8).join(' ')), line: -1, part: k });
      const d = r.doc.steps!;
      for (let q = 0; q < d.count; q++) {
        const l = d.line[q]!;
        if (hei ? lines[k]!.h(l).words.some((w) => /^M0?0$/.test(w.t) || w.t === 'STOP') : lines[k]!.s(l).tokens.some((x) => x.c === 'M' && x.v === 0)) {
          notes.push({ text: N_STOP, line: l, part: k });
          break;
        }
      }
      const last = k === reads.length - 1 && ask.order === 'part';
      for (const [mode, line] of r.modes) if ((last ? reads.slice(0, 1) : reads).some((q) => !q.modes.has(mode))) notes.push({ text: (last ? N_STAYS : N_LEFT_ON)(mode), line, part: k });
    }

    // ── 블록 번호(Heidenhain) ──
    const textAt = (x: Item): string => x.text ?? lines[x.k]!.text(x.from);
    if (hei) {
      const numbered = /^\s*\d+(?:\s|$)/.test(lines[0]!.text(0));
      let n = 0;
      let more = false;
      for (const x of out) {
        const t = textAt(x);
        const follow = more;
        more = /~\s*$/.test(t);
        if (follow || !t.trim()) continue;
        const m = /^(\s*(?:\/\s*)?)(\d+)(?:\s+|$)/.exec(t);
        const body = m ? m[1]! + t.slice(m[0].length) : t.trimStart();
        const to = numbered ? (m ? `${m[1]}${n}${t.slice(m[1]!.length + m[2]!.length)}` : `${n} ${body}`) : body;
        n++;
        if (to !== t) x.text = to;
      }
    }
    const { bytes, source, rows, lost } = yield* assemble(parts, out, starts, (k, i) => lines[k]!.text(i));
    if (lost) notes.push({ text: N_CHARS, line: -1 });
    /** 번호만 바뀐 줄은 바뀐 줄로 보이지 않는다 */
    const unnumbered = (t: string): string => t.replace(/^\s*\d+\s+/, '');
    const shown = hei ? rows.filter((x) => x.from < 0 || unnumbered(x.text) !== unnumbered(lines[x.copy]!.text(x.from))) : rows;
    const swaps: Joined['swaps'] = [reads.reduce((n, r) => n + r.changes.filter((x, i) => x[1] !== r.changes[i - 1]?.[1]).length, 0), order.filter((x) => x.swap).length];
    return { ok: true, made: { bytes, rows: shown, source, starts, chunks, notes, maps, regs: reads.map(() => new Map()), order, swaps, changes, digits: first.units === 'inch' ? 5 : 4, words: { called, gone, presets: reads.map((_, k) => ({ first: starts0[k] ?? '', to: maps[k]!.wcs })) } } };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [{ part, ...e.why } as JoinWhy, ...(e instanceof Middle ? [{ part, text: PART_ONLY, line: -1 }] : [])] };
    throw e;
  }
}
/** 지금까지 적은 글의 마지막 블록(주석과 번호는 빼고) */
function bared(out: readonly Item[], lines: readonly Lines[], hei: boolean): string {
  for (let i = out.length - 1; i >= 0; i--) {
    const x = out[i]!;
    const t = (x.text ?? lines[x.k]!.text(x.from)).replace(/;.*$/, '').replace(hei ? /^\s*\d+\s+/ : /^\s*N\d+\s*/i, '').trim();
    if (t) return t.toUpperCase();
  }
  return '';
}
/** 뒤 프로그램의 머리에서 빼는 줄 */
export const drops = (hei: boolean, t: string): boolean => (hei ? /^\s*(?:\d+\s+)?(?:BEGIN PGM|BLK FORM|END PGM)/i.test(t) : /^\s*(?:%|;\s*\$PATH|(?:N\d+\s*)?WORKPIECE\s*\()/i.test(t));
/** 다음 공구를 미리 부르기만 하는 줄 */
const isStaged = (hei: boolean, t: string): boolean => hei && /^\s*(?:\d+\s+)?TOOL\s+DEF\s+(?:\d+|"[^"]*")\s*(?:;.*)?$/i.test(t);

/** 주석 맨 앞에 적은 공구 번호(; T1 D10 END MILL) */
function relabel(t: string, note: number, called: ReadonlyMap<number, string>): string {
  const m = /^(;\s*T(?:OOL)?\s*#?\s*)(\d+)(?![\d.])/i.exec(t.slice(note));
  const to = m && called.get(Number(m[2]));
  return !to || to === String(Number(m[2])) ? t : t.slice(0, note) + m[1]! + to.replace(/"/g, '') + t.slice(note + m[0].length);
}

type EditOpts = { drop?: boolean; reorder?: boolean };
export function sieEdit(src: string, x: SieLine, called: ReadonlyMap<number, string>, r: { doc: Pick<WordsDoc, 'tools'> }, n: Names, map: Pick<JoinMap, 'wcs'>, o: EditOpts): string {
  const fixes: Fix[] = [];
  const put = (at: number, end: number, text: string): void => void (src.slice(at, end) !== text && fixes.push({ at, end, text }));
  if (x.number !== null && n.numbers.has(x.number)) {
    const at = src.search(/N\d/i);
    put(at, at + 1 + /^\d+/.exec(src.slice(at + 1))![0].length, `N${n.numbers.get(x.number)}`);
  }
  // ── 머리와 갈래 ──
  const sec = /^(\s*%_N_)(\w+?)(_SPF\b)/i.exec(src) ?? /^(\s*(?:N\d+\s+)?PROC\s+)([A-Z_]\w*)()/i.exec(src);
  if (sec) {
    const to = n.subs.get(sec[2]!.toUpperCase());
    if (to) put(sec[1]!.length, sec[1]!.length + sec[2]!.length, to);
  }
  const code = src.slice(0, x.note);
  for (const m of code.matchAll(/\b(GOTO[FBC]?|REPEATB?)(\s+)([A-Z_]\w*)(?:(\s+)(?!P\s*=|P\d)([A-Z_]\w*))?/gi))
    for (const [text, lead] of [[m[3]!, m[1]!.length + m[2]!.length], [m[5], m[1]!.length + m[2]!.length + m[3]!.length + (m[4]?.length ?? 0)]] as const) {
      if (!text) continue;
      const line = /^N(\d+)$/i.exec(text);
      const to = line ? (n.numbers.has(Number(line[1])) ? `N${n.numbers.get(Number(line[1]))}` : undefined) : n.labels.get(text.toUpperCase());
      if (to) put(m.index + lead, m.index + lead + text.length, to);
    }
  /** 따옴표 안의 이름(CALL "SUB" · CYCLE72("LAB1:LAB2")) */
  const quoted = (at: number, end: number): void => {
    for (const m of src.slice(at, end).matchAll(/"([^"]*)"/g)) {
      const to = m[1]!.split(':').map((p) => n.subs.get(p.toUpperCase()) ?? n.labels.get(p.toUpperCase()) ?? p).join(':');
      if (to !== m[1]) put(at + m.index + 1, at + m.index + 1 + m[1]!.length, to);
    }
  };
  for (const t of x.tokens) {
    if (t.as === 'label') {
      const to = n.labels.get(t.c);
      if (to) put(t.at, t.at + t.c.length, to);
    } else if (t.c === 'T' && (t.as === 'word' || t.as === 'set')) {
      const text = src.slice(t.from, t.end).trim();
      const key = t.v !== null ? t.v : (r.doc.tools.find((q) => q.number >= 100000 && `"${q.name}"` === text)?.number ?? -1);
      const to = called.get(key);
      if (to && to !== (t.v !== null ? String(t.v) : text)) put(t.at, t.end, to[0] === '"' ? `T=${to}` : t.as === 'set' ? `T=${to}` : `T${to}`);
    } else if (t.c === 'G' && t.v !== null && t.as === 'word') {
      const to = map.wcs.get(`G${t.v}`);
      if (to) put(t.at, t.end, to);
    } else if (t.c === 'M' && o.drop && (t.v === 30 || t.v === 2 || t.v === 17)) put(t.at, t.end, '');
    else if (t.c === 'L' && t.as === 'word') {
      const to = n.subs.get(`L${src.slice(t.from, t.end).trim()}`.toUpperCase());
      if (to) put(t.at, t.end, to);
    } else if (t.as === 'name' || t.as === 'call') {
      const to = n.subs.get(t.c);
      if (to) put(t.at, t.at + t.c.length, to);
      if (t.as === 'call' && !SIE_FLOW.test(t.c)) quoted(t.from, t.end);
    } else if (t.as === 'text') quoted(t.at, t.end);
  }
  const from = x.note < src.length ? relabel(src, x.note, called) : src;
  return fixes.length ? apply(from, fixes) : from;
}
function heiEdit(src: string, x: HeiLine, called: ReadonlyMap<number, string>, r: Read, n: Names, map: JoinMap, o: EditOpts): string {
  const w = x.words;
  const fixes: Fix[] = [];
  const put = (q: { at: number; end: number }, text: string): void => void (src.slice(q.at, q.end) !== text && fixes.push({ at: q.at, end: q.end, text }));
  const label = (q: HeiLine['words'][number] | undefined): void => {
    const to = q && n.labels.get(q.t.toUpperCase());
    if (to) put(q, to);
  };
  if (w[0]?.t === 'TOOL' && (w[1]?.t === 'CALL' || w[1]?.t === 'DEF') && w[2]) {
    if (o.reorder && w[1].t === 'DEF' && isStaged(true, src)) return '';
    const text = src.slice(w[2].at, w[2].end);
    const key = /^\d+$/.test(text) ? Number(text) : (r.doc.tools.find((q) => q.number >= 100000 && `"${q.name}"` === text)?.number ?? -1);
    const to = called.get(key);
    if (to) put(w[2], to);
  } else if (w[0]?.t === 'LBL') label(w[1]);
  else if (w[0]?.t === 'CALL' && w[1]?.t === 'LBL') label(w[2]);
  else if (w[0]?.t === 'FN') {
    const at = w.map((q) => q.t).indexOf('GOTO');
    if (at > 0 && w[at + 1]?.t === 'LBL') label(w[at + 2]);
  } else if (w[0]?.t === 'CYCL' && w[1]?.t === 'DEF' && /^14(?:\.|$)/.test(w[2]?.t ?? '') && n.labels.size) {
    // 윤곽의 표지: CONTOUR LABEL 1 /2 /3
    const from = src.search(/LABEL/i);
    if (from >= 0) for (const m of src.slice(from, x.note).matchAll(/\d+/g)) {
      const to = n.labels.get(m[0]);
      if (to) fixes.push({ at: from + m.index, end: from + m.index + m[0].length, text: to });
    }
  }
  const datum = /(Q339\s*=\s*\+?)(\d+)/i.exec(src.slice(0, x.note));
  if (datum) {
    const to = map.wcs.get(`PRESET ${Number(datum[2])}`);
    if (to) fixes.push({ at: datum.index + datum[1]!.length, end: datum.index + datum[0].length, text: to.slice(7) });
  }
  if (o.drop) for (const q of w) if (HEI_ENDS.test(q.t)) put(q, '');
  const from = x.note < src.length ? relabel(src, x.note, called) : src;
  return fixes.length ? apply(from, fixes) : from;
}

// ───────────────────────── 다시 읽어 견주기 ─────────────────────────

/** 돈 차례대로 [주 프로그램의 줄, 그때 켜진 프리셋] */
function* presets(d: WordsDoc): Generator<[line: number, name: string]> {
  const s = d.steps!;
  let name = '';
  for (let q = 0; q < s.count; q++) {
    const i = s.line[q]!;
    const t = sourceLine(d.source, i);
    if (/CYCL\s+DEF\s+247\b/i.test(t)) {
      const n = /Q339\s*=\s*\+?(\d+)/i.exec(t + (/~\s*$/.test(t) ? sourceLine(d.source, i + 1) : ''));
      name = `PRESET ${Number(n?.[1] ?? 0)}`;
    }
    if (!s.depth[q]) yield [i, name];
  }
}

/** 소재는 처음 프로그램의 것만 남으므로 그 윗면에 견주는 말이, 프리셋을 부르는 줄을 더했으므로 그 원점을 모른다는 말이 새로 나올 수 있다(이동과 프리셋은 하나하나 견준다) */
const notice = (t: string): boolean => joinNotice(t) || /^공작물 윗면\(.*급속|^CYCL DEF 247은/.test(t);
type Compared = ReturnType<typeof samePlaced>;
/** 이동마다의 견주기(samePlaced)에 공구를 부르는 차례와 프리셋까지 */
/** 새 파일에서 부르는 글 → 해석기의 번호(이름으로 부르는 공구의 번호는 파일마다 다르다) */
export const calledTool = (now: Pick<WordsDoc, 'tools'>, t: string): number => (t[0] === '"' ? (now.tools.find((x) => x.number >= 100000 && `"${x.name}"` === t)?.number ?? -1) : Number(t));
export function* checkWords(now: PlaceDoc, made: Joined): Generator<void, Compared> {
  const d = now as WordsDoc;
  const { called, presets: want } = made.words!;
  const at = (t: string): number => calledTool(d, t);
  const sides = new Map<Side, Side>();
  const chunks = made.chunks.map((c) => {
    const side = c.side!;
    let to = sides.get(side);
    if (!to) {
      const names = called[made.starts.indexOf(side.base)]!;
      sides.set(side, (to = { ...side, tool: (n) => (names.has(n) ? at(names.get(n)!) : n) }));
    }
    return { ...c, side: to };
  });
  const said = samePlaced(chunks[0]!.side.doc, now, { chunks, source: made.source, digits: made.digits }, notice);
  if ('text' in said) return { ...said, side: made.chunks.find((c) => c.side!.base === said.side?.base)?.side };
  yield;
  const other = (what: string, line: number): Compared => {
    const side = made.chunks.reduce<Side | undefined>((s, c) => (c.side!.base <= line && c.side!.base >= (s?.base ?? 0) ? c.side : s), undefined);
    return { text: DIFFERS, what, line: line < 0 ? -1 : line - (side?.base ?? 0), side };
  };
  // ── 공구를 부르는 줄 ──
  const L = new Lines(d);
  const got = yield* callsOf(d, L);
  for (let k = 0; k < Math.max(got.length, made.changes.length); k++) {
    const [a, b] = [made.changes[k], got[k]];
    if (!a || !b || made.source[b[0]] !== a[0] || b[1] !== (a[1] ? at(called[a[2]]!.get(a[1])!) : 0)) return other('공구 교환', a?.[0] ?? made.source[b?.[0] ?? 0] ?? -1);
  }
  // ── 끝나는 줄 ──
  const s = d.steps!;
  if (!endsAt(d, L, s.line[s.count - 1]!)) return other('끝나는 줄', -1);
  // ── 줄마다 꼭 한 번: 사이클의 값 하나가 빠져도 해석기가 정한 값이 우연히 같으면 이동으로는 모른다 ──
  const seen = new Uint8Array(made.starts.at(-1)! + chunksDocs(made).at(-1)!.source.lineCount);
  for (const x of made.source) if (x >= 0 && seen[x]! < 2) seen[x]!++;
  for (const [k, doc] of chunksDocs(made).entries()) {
    yield;
    const end = doc.steps!.line[doc.steps!.count - 1]!;
    for (let i = 0; i < doc.source.lineCount; i++) {
      const at = made.starts[k]! + i;
      if (seen[at] === 1 || i === end || (!seen[at] && made.words!.gone.has(at))) continue;
      const t = sourceLine(doc.source, i).trim();
      if (t && !/^(?:\d+\s+)?END\s+PGM/i.test(t)) return other('줄', at);
    }
  }
  // ── 이동에 나타나지 않는 것: 멈춤 · 머무름 · 절삭유 · 날 번호 · 정밀 제어. 프로그램마다의 차례는 새 파일에서도 그대로다 ──
  const now2 = chunksDocs(made);
  const lists = now2.map((): [number, number][] => []);
  const { starts } = made;
  for (let q = 0; q < s.codes.length; q += 2) {
    const from = made.source[s.codes[q]!]!;
    if (from >= 0 && kept(s.codes[q + 1]!)) lists[starts.reduce((n, x, k) => (x <= from ? k : n), 0)]!.push([from, s.codes[q + 1]!]);
  }
  for (const [k, doc] of now2.entries()) {
    yield;
    const c = doc.steps!.codes;
    const moved = new Map([...want[k]!.to, ...made.maps[k]!.wcs].map(([a, b]) => (a[0] === 'P' ? [wordCode(a), wordCode(b)] : [Number(a.slice(1)) * 10, Number(b.slice(1)) * 10]) as [number, number]));
    let j = 0;
    for (let q = 0; q < c.length; q += 2) {
      const [line, code] = [starts[k]! + c[q]!, c[q + 1]!];
      if (!kept(code) || made.words!.gone.has(line)) continue;
      const got = lists[k]![j++];
      if (!got || got[0] !== line || got[1] !== (moved.get(code) ?? code)) return other('코드', line);
    }
    if (j < lists[k]!.length) return other('코드', lists[k]![j]![0]);
  }
  // ── 프리셋 ──
  if (d.kind === 'heidenhain') {
    // 630차: 다시 돌린 첫 이동이 앞 번에 켠 프리셋에서 돌지 않는가(프리셋은 이동에 나타나지 않아 again으로는 모른다)
    const rely = new Rely();
    for (let q = 0; q < s.count; q++) {
      const x = L.h(s.line[q]!);
      heiSaid(rely, x);
      heiUses(rely, x, s.line[q]!, false);
    }
    if (rely.used.has('wcs') && rely.said.has('wcs')) return other('프리셋', made.source[rely.used.get('wcs')!] ?? -1);
    const before = new Map<number, string>();
    const seen = new Set<PlaceDoc>();
    for (const c of made.chunks) {
      const { doc, base } = c.side!;
      if (seen.has(doc)) continue;
      seen.add(doc);
      const k = made.starts.indexOf(base);
      for (const [i, n] of presets(doc as WordsDoc)) if (!before.has(base + i)) before.set(base + i, n ? (want[k]!.to.get(n) ?? n) : want[k]!.first);
    }
    let q = 0;
    for (const [i, n] of presets(d)) {
      if (++q % STEP === 0) yield;
      const from = made.source[i]!;
      if (from >= 0 && before.has(from) && before.get(from) !== n && moves(L.h(i))) return other('프리셋', from);
    }
  }
  return said;
}
/** 합쳐도 그대로여야 하는 코드(끝내는 M과, 따로 견준 공구는 빼고) */
const kept = (c: number): boolean => !(c >= CODE_T && c < CODE_DWELL) && c !== CODE_M + 30 && c !== CODE_M + 2 && c !== CODE_M + 17;
const chunksDocs = (made: Joined): WordsDoc[] => made.starts.map((base) => made.chunks.find((c) => c.side!.base === base)!.side!.doc as WordsDoc);
/** 프로그램을 끝내는 줄인가 */
const endsAt = (doc: WordsDoc, L: Lines, i: number): boolean => (doc.kind === 'heidenhain' ? L.h(i).words.some((w) => HEI_ENDS.test(w.t)) || /^END PGM/.test(L.h(i).words.map((w) => w.t).join(' ')) : L.s(i).tokens.some((x) => x.c === 'M' && (x.v === 30 || x.v === 2 || x.v === 17)) || /^\s*(?:N\d+\s*)?RET\b/i.test(L.text(i)));
const moves = (x: HeiLine): boolean => /^(?:L|C|CR|CT|LP|CP|CYCL CALL|CALL LBL)\b/.test(x.words.map((w) => w.t).join(' ')) && !x.words.some((w) => /^M9[12]$/.test(w.t));
/** 돈 차례대로 공구를 부르는 줄과 그 공구 */
function* callsOf(d: WordsDoc, L: Lines): Generator<void, [number, number][]> {
  const s = d.steps!;
  const out: [number, number][] = [];
  const m6 = d.kind !== 'heidenhain' && Array.from({ length: d.source.lineCount }, (_, i) => i).some((i) => L.s(i).tokens.some((x) => x.c === 'M' && x.v === 6));
  let ready = -1;
  const number = (t: string): number => (/^\d+$/.test(t) ? Number(t) : (d.tools.find((x) => x.number >= 100000 && `"${x.name}"` === t)?.number ?? -1));
  for (let q = 0; q < s.count; q++) {
    if (q % STEP === STEP - 1) yield;
    const i = s.line[q]!;
    if (d.kind === 'heidenhain') {
      const w = L.h(i).words;
      if (w[0]?.t === 'TOOL' && w[1]?.t === 'CALL' && w[2] && !/^[XYZ]$/.test(w[2].t) && !/^[SF]\d/.test(w[2].t)) out.push([i, number(L.text(i).slice(w[2].at, w[2].end))]);
      continue;
    }
    for (const x of L.s(i).tokens)
      if (x.c === 'T' && (x.as === 'word' || x.as === 'set')) {
        ready = number(x.v !== null ? String(x.v) : L.text(i).slice(x.from, x.end).trim());
        if (!m6 && ready) out.push([i, ready]);
      } else if (x.c === 'M' && x.v === 6) out.push([i, ready]);
  }
  return out;
}
