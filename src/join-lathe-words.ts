/**
 * 633차: Sinumerik 선반 프로그램 여럿을 한 파일로 잇는다(순수 셈 — 화면은 src/app/join-turn-ui.ts). 봉에 놓기 · 토막의 앞뒤 · 깎은 모양은 G-code의 것(join-lathe.ts)을, 줄의 낱말과
 * 겹치는 이름은 밀링의 것(words.ts · join-words.ts)을 함께 쓴다.
 *
 * G-code의 선반과 다른 것:
 *
 * | 무엇 | 어떻게 |
 * |---|---|
 * | 놓는 데 | 작업 좌표계는 처음 것 그대로 두고 `TRANS Z-35`를 적는다. 기계에 넣을 값이 없다. 프로그램이 스스로 적은 TRANS는 그 Z에 더하고, 홀로 적은 TRANS(끄기)도 `TRANS Z-35`가 된다. ATRANS는 그대로다. 사용자가 작업 좌표계를 고르면 그 번호로 바꾸고 TRANS는 적지 않는다 |
 * | 공구 | 이름으로 부르면 이름이 곧 공구다. 번호는 부딪치면 빈 번호로 옮긴다. D는 공구마다의 날 번호라 그대로 둔다 |
 * | 상태 | 지름과 반지름(DIAMON · DIAMOF · DIAM90) · 회전수 한도(LIMS · G26) · 주도 주축(SETMS) · 이송 방식과 주속 일정(한 무리의 G93 ~ G97 · G961 · G971) · 주축 · 절삭유 · 평면 가운데 앞 토막과 다른 것만 다시 적는다 |
 * | 이름 | 표지와 부프로그램(사이클이 부르는 윤곽까지)이 겹치면 뒤의 것을 바꾼다. 윤곽을 표지 사이에 둔 줄은 부프로그램의 머리보다 앞에 모아 적는다 |
 *
 * 앱이 그리지 않는 사이클(CYCLE952 …)이 있으면 무엇을 깎는지 모르므로 공구마다 모으지 않고, 이어 붙이기만 한 뒤에 그렇다고 말한다.
 *
 * 일의 양: 줄 수의 합 + 돈 블록의 수 + 이동 수 × 2(모양) + 토막 수의 제곱(차례의 앞뒤).
 */
import { N_CHARS, N_GREEDY, N_LEFT_ON, NO_TOOL, NUMBER_VAR, ONE, OTHER, SAME_TWICE, SUB_TOOL, TOOK_INC, TOOK_NONE, UNITS, WCS_FULL, WCS_TAKEN, apply, assemble, free, joinNotice, putTop, type Fix, type Item } from './join';
import { BORROW, COMP, CYCLE_LEFT, DIFFERS, FOREIGN, INSIDE, LEFT, MANY, NO_FEED, NO_SPEED, NO_STOCK, NO_WIDTH, NOT_LATHE, N_CAP, N_LEFT, N_NOT_CUT, N_ORDER, N_SPOT, N_STOP, N_STOPPED, N_TURRET, N_UNKNOWN, SHORT, TOOL_SPAN, WARNED, idOf, needsOf, on, orderTurn, pieceOf, placed, referenceRun, sameShape, spotKey, type Alone, type GroupRun, type Lead, type Seg, type Shaped, type Spot, type Told, type TurnAsk, type TurnDoc, type TurnJoinResult, type TurnJoined, type TurnPart } from './join-lathe';
import { DEF_LATE, Lines, N_BLANK, N_NAMED, N_RENAMED, NO_WCS, SECTION, SIE_MODES, STALE_AGAIN, STALE_VAR, SYSTEM_SET, calledTool, drops, literal, renames, sieEdit, sieNames, wordsWcs, type Names, type Said, type WordsDoc } from './join-words';
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, FLAG_MACHINE, FLAG_START_EST, MODAL_CSS, MODAL_INC, MODAL_XF, MOVE_ARC, MOVE_DRILL, MOVE_RAPID } from './model';
import { NO_OWN_PLACE, N_OPENED, N_STAYS, Rely, opened } from './opening';
import { EST, FLOW, NO_END, SKIP, STEP, Stop, VAR, bareText, stop } from './place';
import type { Why } from './restart';
import { runPieces } from './sim/turn-line';
import { turnSpins } from './sim/turn-setup';
import { CODE_DWELL, CODE_M, CODE_T, STEP_CALL, STEP_CTRL, STEP_LOOP, STEP_SET, type NcSteps } from './steps';
import { sieLine, type SieLine, type Token } from './words';

type Doc = TurnDoc & WordsDoc;

const ODD_FRAME = (c: string): string => `${c}(으)로 좌표계를 바꿉니다. 부품마다 옮긴 원점과 겹쳐 어디를 깎는지 정할 수 없습니다. 선반에서는 TRANS와 ATRANS로 옮긴 것만 합칩니다.`;
const ON_FACE = (c: string): string => `${c}(으)로 회전축을 씁니다. 이 상태로 이어 붙인 뒤의 모양은 볼 수 없어 합치지 않습니다.`;
const FROM_HOME = '기계 좌표(SUPA · G53 · G75)로 물러난 자리에서 증분으로 잰 데를 깎습니다. 부품을 옮겨도 이 자리는 따라가지 않습니다. 이 줄 앞에 Z의 절대 좌표를 적은 뒤에 합치십시오.';
const STAGED = '공구를 바꾸는 줄(M6)과 떨어진 데에서 다음 공구를 미리 부릅니다. 차례를 바꾸면 다른 공구가 꽂힙니다. 「부품마다 끝까지」를 고르십시오.';
const BLIND = (c: string): string => `앱이 그리지 않는 사이클(${c})이 있어 무엇을 깎는지 모릅니다. 차례를 바꿀 수 없습니다. 「부품마다 끝까지」를 고르십시오.`;
const LOW_TOP = (c: string): string => `함께 돌리는 프로그램이 적은 ${c}이(가) 남아 이 프로그램의 회전수가 달라집니다. 이 프로그램에도 G25 · G26으로 회전수의 범위를 적은 뒤에 합치십시오.`;
const N_BLIND = (c: string): string => `앱이 그리지 않는 사이클(${c})이 있습니다. 글은 그대로 옮겼지만 그 사이클의 움직임과 깎은 모양은 견주지 못했습니다.`;
const N_SAID = (g: string): string => `프로그램이 적지 않아, 앱이 읽은 대로 ${g}을(를) 적었습니다.`;
const N_SLID = (l: string): string => `원점은 TRANS로 옮겼습니다: ${l}. 작업 좌표계의 값은 처음 프로그램의 것 하나만 쓰므로 기계에 새로 넣을 것이 없습니다.`;
const N_CAP_WRAP = (c: string): string => `뒤 프로그램의 최고 회전수 ${c}이(가) 파일을 다시 돌릴 때 이 프로그램에도 남습니다. 홀로 돌릴 때는 한도가 없었습니다.`;
const N_NO_LIMS = '최고 회전수(LIMS)를 적지 않고 주속 일정(G96)으로 가운데까지 깎습니다. 기계의 가장 높은 회전수까지 올라갑니다.';

// ───────────────────────── 읽기 ─────────────────────────

/** 켜져 있는 것. ''는 프로그램이 아직 적지 않음 */
interface State {
  /** 켜진 이동의 글(G0 · G1 · G33 · CIP …) */
  motion: string;
  plane: string;
  abs: string;
  unit: string;
  diam: string;
  comp: boolean;
  /** 이송 방식(G93 · G94 · G95)과 주속 일정(G96 · G97). 한 무리의 코드 하나가 둘을 함께 정한다: G961 = 주속 일정 + 분당 */
  mode: string;
  css: string;
  speed: string;
  lims: string;
  top: string;
  low: string;
  master: string;
  spin: string;
  cool: string;
  feed: string;
  wcs: string;
  /** 켜 둔 MCALL */
  cycle: boolean;
  /** 프로그램이 TRANS로 옮긴 거리(적은 값)와, 그때 X를 지름으로 적었는가 */
  frame: Slide;
}
interface Slide {
  x: number;
  y: number;
  z: number;
  diam: string;
}
const NO_SLIDE: Slide = { x: 0, y: 0, z: 0, diam: '' };
const begin = (): State => ({ motion: '', plane: '', abs: '', unit: '', diam: '', comp: false, mode: '', css: '', speed: '', lims: '', top: '', low: '', master: '', spin: '', cool: '', feed: '', wcs: '', cycle: false, frame: NO_SLIDE });
type Group = Exclude<keyof State, 'frame'>;
/** 이름의 갈래(토막이 첫 이동 앞에 스스로 적은 것): frame = TRANS로 새로 잡음 · bare = 첫 이동에 G가 없음 · borrow = 처음 깎는 줄까지 F가 없음 */
interface Piece extends Omit<Seg, 'was' | 'now' | 'station'> {
  was: State;
  now: State;
  /** 부르는 공구(해석기의 번호) */
  station: number;
}
interface Read extends Shaped, Said {
  k: number;
  doc: Doc;
  L: Lines;
  end: number;
  segs: Piece[];
  /** 부르는 공구의 차례와, 서로 다른 공구 */
  seq: number[];
  tools: number[];
  turnsAt: Set<string>;
  wcs: string[];
  /** 부르는 줄 → 해석기의 번호 */
  calls: Map<number, number>;
  foreign: Map<string, number>;
  modes: Map<string, number>;
  /** 갈래나 변수가 있는 줄 · 부프로그램 안에서 공구를 바꾸는 줄 · 미리 부르는 줄(없으면 -1) */
  flow: number;
  inner: number;
  staged: number;
  stopAt: number;
  hung: number;
  /** 스스로 처음 적은 한도(LIMS · G26 · G25)와, 회전수로 적은 S의 범위 */
  caps: Pick<State, 'lims' | 'top' | 'low'>;
  rpm: [least: number, most: number];
  /** 앱이 그리지 않는 사이클과 그 줄 */
  blind: [name: string, line: number] | null;
  /** 원점을 옮기는 줄 가운데 Z를 수로 적지 않은 것(없으면 -1) */
  odd: number;
  rely: Rely;
}
/** 적지 않았을 때 앱이 읽은 값(선반) */
const BASE: Partial<Record<Group, string>> = { plane: 'G18', abs: 'G90', mode: 'G95', css: 'G97' };
const baseOf = (wide: number): Partial<Record<Group, string>> => ({ ...BASE, diam: wide === 1 ? 'DIAMOF' : 'DIAMON' });

/** 무리 15의 코드 → [주속 일정, 이송 방식]. 비어 있으면 앞의 것 그대로 */
const PER = new Map<string, [css: string, mode: string]>([['G93', ['', 'G93']], ['G94', ['', 'G94']], ['G95', ['', 'G95']], ['G96', ['G96', 'G95']], ['G961', ['G96', 'G94']], ['G962', ['G96', '']], ['G97', ['G97', 'G95']], ['G971', ['G97', 'G94']], ['G972', ['G97', '']], ['G973', ['G97', 'G95']], ['G942', ['', 'G94']], ['G952', ['', 'G95']]]);
const codeOf = (t: Token): string => (t.c === 'G' && t.v !== null ? `G${t.v}` : t.c);
const KNOWN_M = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 17, 30]);
/** 모달이 아니거나 이어져도 모양을 바꾸지 않는 낱말. 나머지 이름은 기계마다 뜻이 다른 것으로 본다 */
const PLAIN_NAME = /^(?:MSG|STOPRE|SUPA|SUPD|DIAMON|DIAMOF|DIAM90|DIAMCYCOF|SETMS|WORKPIECE|MCALL|CIP|CT|TRANS|ATRANS|NORM|KONT|KONTC|KONTT|G\d+|CYCLE\d+|HOLES\d|GROUP_BEGIN|GROUP_END|RTLIOF|RTLION|ENDLABEL|M\d+|S\d+|SF|CR|AR|ANG|RND|RNDM|CHF|CHR|FRC|FRCM|TURN|LIMS|F|S|T|D|N|L|P|H|X|Y|Z|I|J|K|[XYZIJK]1|AP|RP)$/;
const CIRCULAR = /^(?:TRANSMIT|TRACYL|TRAANG|TRAORI|CYCLE800)$/;
const FRAME_WORD = /^(?:A?(?:ROT|ROTS|SCALE|MIRROR)|CTRANS|CROT|CMIRROR|CSCALE|\$P_[A-Z]*FRAME)$/;
const MACHINE = /^(?:SUPA|G153|G53|G74|G75)$/;
const NUM = /^(?:(?:AC|IC|DAC|DIC|RAC|RIC|DC|ACP|ACN)\s*\(\s*)?[-+]?\s*(?:\d+\.?\d*|\.\d+)\s*\)?$/i;

/** 프로그램 하나를 돈 차례대로 읽는다. whole = 온 프로그램을 토막 하나로 */
function* read(k: number, doc: Doc, wide: number, whole: boolean): Generator<void, Read> {
  const s = doc.steps!;
  const { moves: m, source } = doc;
  const L = new Lines(doc);
  if (s.fault) throw new Stop(s.fault);
  const last = s.count - 1;
  const ends = (i: number): boolean => L.s(i).tokens.some((x) => x.c === 'M' && (x.v === 30 || x.v === 2 || x.v === 17)) || /^\s*(?:N\d+\s*)?RET\b/i.test(L.text(i));
  if (last < 0 || s.depth[last] || !ends(s.line[last]!)) stop(NO_END, -1);
  const out: Read = { k, doc, L, off: new Float64Array(m.count * 2), end: s.line[last]!, segs: [], seq: [], tools: [], turnsAt: new Set(), wcs: [], calls: new Map(), foreign: new Map(), modes: new Map(), flow: -1, inner: -1, staged: -1, stopAt: -1, hung: -1, caps: { lims: '', top: '', low: '' }, rpm: [Infinity, 0], blind: null, odd: -1, rely: new Rely(), labels: new Set(), subs: new Set(), targets: new Set(), numbers: new Set() };
  let m6 = false;
  for (let i = 0; i < source.lineCount; i++) {
    if (i % STEP === STEP - 1) yield;
    sieNames(out, L, i);
    m6 ||= L.s(i).tokens.some((x) => x.c === 'M' && x.v === 6);
  }
  for (const w of doc.warnItems) {
    const c = /(?:사이클 |^)([A-Z]+\d+)(?:은\(는\) 지원하지 않음|:).*그리지 않/.exec(w.text)?.[1];
    if (c && !out.blind) out.blind = [c, w.line];
  }
  const number = (t: Token, i: number): number => {
    const text = L.text(i).slice(t.from, t.end).trim();
    return t.v !== null ? t.v : (doc.tools.find((x) => x.number >= 100000 && `"${x.name}"` === text)?.number ?? -1);
  };
  const base = baseOf(wide);
  const { rely } = out;
  let now = begin();
  let seg = null as Piece | null;
  let sets = new Set<string>();
  /** 이 토막에서: 첫 이동 앞인가 · F를 적었는가 · 깎았는가 */
  let [fresh, fed, cutting] = [true, false, false];
  let known: [boolean, boolean] = [false, false];
  /** 지금 기계 좌표로 물러난 축 */
  let home: [boolean, boolean] = [false, false];
  let hung = false;
  let station = -1;
  let ready: [tool: number, line: number] | null = null;
  const spot = (at: number): Spot => ({ x: at ? m.points[at * 3]! : NaN, z: at ? m.points[at * 3 + 2]! : NaN, home: [home[0], home[1]] });
  for (let q = 0; q < s.count; q++) {
    if (q % STEP === STEP - 1) yield;
    const line = s.line[q]!;
    const depth = s.depth[q]!;
    const { tokens, skip, odd } = L.s(line);
    const src = L.text(line);
    const [from, to] = [s.move[q]!, s.move[q + 1] ?? m.count];
    if (s.flags[q]! & (STEP_CTRL | STEP_SET | STEP_LOOP)) {
      if (out.flow < 0) out.flow = line;
    }
    if (/^\s*(?:N\d+\s*)?(?:DEF|EXTERN)\b/i.test(src) && !depth) {
      if (k) stop(DEF_LATE, line);
      continue;
    }
    // 프로그램과 부프로그램의 머리
    if (/^\s*%/.test(src)) continue;
    if (odd !== null) stop(`뜻을 읽지 못한 「${odd}」이(가) 있습니다.`, line);
    const codes = tokens.map(codeOf);
    const has = (re: RegExp): boolean => codes.some((c) => re.test(c));
    const text = (t: Token): string => src.slice(t.from, t.end).trim();
    for (const t of tokens) if (t.as === 'set' && t.v === null && !NUM.test(text(t)) && text(t)[0] !== '"' && out.flow < 0) out.flow = line;
    if (tokens.some((t) => t.as === 'set' && /^(?:R\d+|R|_ZSD)$/.test(t.c)) && out.flow < 0) out.flow = line;
    // ── 공구 ──
    let change = -1;
    for (const t of tokens) {
      if (t.c === 'T' && (t.as === 'word' || t.as === 'set')) {
        const n = number(t, line);
        if (n < 0) stop(NUMBER_VAR, line);
        out.calls.set(line, n);
        ready = [n, line];
        if (n && !out.tools.includes(n)) out.tools.push(n);
        if (!m6) change = n;
      } else if (t.c === 'M' && t.v === 6) {
        if (!ready) stop(NUMBER_VAR, line);
        change = ready![0];
        // 부르는 줄과 바꾸는 줄 사이에는 준비뿐이어야 한다
        for (let i = ready![1]; i < line; i++) if (i > ready![1] && !quiet(L.s(i)) && out.staged < 0) out.staged = ready![1];
      }
    }
    if (change > 0 && change !== station) {
      station = change;
      if (depth && out.inner < 0) out.inner = line;
      const p = spot(from);
      if (out.seq.length && !p.home[0] && !p.home[1]) out.turnsAt.add(spotKey(p));
      out.seq.push(change);
      if (!seg || (!whole && !depth)) {
        const call = m6 && !depth && ready![1] <= line ? ready![1] : line;
        if (skip) stop(SKIP, line);
        if (seg && call <= seg.call) stop(FLOW, line);
        let head = call;
        while (seg && head > seg.call + 1 && quiet(L.s(head - 1))) head--;
        let first = q;
        while (seg && first > seg.first && s.line[first - 1]! >= head && s.line[first - 1]! < line && !s.depth[first - 1]) first--;
        const had = seg;
        if (had) Object.assign(had, { end: first, last: from, now, spot: spot(from) });
        sets = had ? new Set() : sets;
        seg = { k, from: had ? head : 0, to: -1, call, station: change, first: had ? first : 0, end: s.count, move: had ? from : 0, last: m.count, was: had ? now : begin(), now, sets, lean: null, spot: spot(from), setAt: -1, own: false, origin: null };
        if (had) [fresh, fed, cutting, known] = [true, false, false, [false, false]];
        out.segs.push(seg);
      }
    }
    // ── 켜고 끄는 것 ──
    const next = { ...now };
    const put = (c: Group, v: string | boolean, group = c as string): void => {
      (next as Record<string, unknown>)[c] = v;
      if (fresh) sets.add(c);
      rely.say(group, String(v), skip);
      if ((c === 'lims' || c === 'top' || c === 'low') && !out.caps[c]) out.caps[c] = String(v);
    };
    const val = (t: Token): string => (t.v !== null ? String(t.v) : text(t).replace(/\s/g, ''));
    const stops = has(/^G25$|^G26$/);
    for (const [i, t] of tokens.entries()) {
      const c = codes[i]!;
      if (/^(?:G[0123]|G33|G34|G35|CIP|CT)$/.test(c)) put('motion', c);
      else if (/^G1[789]$/.test(c)) put('plane', c);
      else if (/^G(?:70|71|700|710)$/.test(c)) put('unit', c);
      else if (/^G4[012]$/.test(c)) {
        next.comp = c !== 'G40';
        if (fresh) sets.add('comp');
        rely.say('comp', c, skip);
      } else if (/^G9[01]$/.test(c)) put('abs', c);
      else if (PER.has(c)) {
        const [css, mode] = PER.get(c)!;
        if (css) put('css', css);
        if (mode) put('mode', mode);
      } else if (/^(?:DIAMON|DIAMOF|DIAM90|DIAMCYCOF)$/.test(c)) put('diam', c);
      else if (/^G(?:5[4-7]|5\d\d)$/.test(c)) {
        if (c === 'G500') stop(NO_WCS, line);
        put('wcs', c);
        if (!out.wcs.includes(c)) out.wcs.push(c);
      } else if (c === 'MCALL') put('cycle', tokens.length > i + 1 && tokens[i + 1]!.as !== 'text', 'cycle');
      else if (c === 'TRANS' || c === 'ATRANS') {
        const slide = slideOf(tokens.slice(i + 1), next.diam || base.diam!);
        if (!slide) {
          if (out.odd < 0) out.odd = line;
        } else {
          const { frame: f } = next;
          if (c === 'ATRANS') rely.use(line, 'frame');
          next.frame = c === 'TRANS' ? slide : { x: f.x + slide.x, y: f.y + slide.y, z: f.z + slide.z, diam: slide.diam };
          if (c === 'TRANS' && fresh) sets.add('frame');
        }
        rely.say('frame', tokens.length > i + 1 ? 'on' : 'TRANS', skip);
      } else if (FRAME_WORD.test(c) || c === 'G58' || c === 'G59') stop(ODD_FRAME(c), line);
      else if (CIRCULAR.test(c)) stop(ON_FACE(c), line);
      else if (/^\$(?:P_UIFR|TC_)/.test(c) && t.as === 'set') stop(SYSTEM_SET, line);
      else if (c === 'SETMS') {
        // 662차: 그 앞에 적은 LIMS는 그때의 주도 주축의 것이다. 번호를 붙여 두지 않으면 SETMS 뒤에 다시 적을 때 새 주도 주축의 한도가 된다
        const was = masterOf(next.master) || 1;
        if (was !== (s.mains.get(q) || 1) && next.lims.startsWith('LIMS=')) next.lims = `LIMS[${was}]${next.lims.slice(4)}`;
        put('master', s.mains.get(q) ? `SETMS(${s.mains.get(q)})` : 'SETMS');
      }
      else if (c === 'LIMS') put('lims', src.slice(t.at, t.end).replace(/\s/g, '').toUpperCase(), 'cap');
      else if (c === 'S' && t.as !== 'name') {
        if (stops) {
          put(has(/^G26$/) ? 'top' : 'low', `${has(/^G26$/) ? 'G26' : 'G25'} S${val(t)}`, 'cap');
        } else if (!has(/^G4$/)) put('speed', `S${/^[\d.]/.test(val(t)) ? '' : '='}${val(t)}`);
      } else if (/^S\d+$/.test(c)) {
        if ((masterOf(next.master) || 1) === Number(c.slice(1))) put('speed', `${c}=${val(t)}`);
        else if (!out.foreign.has(c)) out.foreign.set(c, line);
      } else if (/^M\d+$/.test(c)) {
        const own = (masterOf(next.master) || 1) === Number(c.slice(1));
        if (own && t.v !== null && t.v >= 3 && t.v <= 5) put('spin', `M${t.v}`);
        else if (!out.foreign.has(c)) out.foreign.set(c, line);
      } else if (c === 'M' && t.v !== null) {
        if (t.v >= 3 && t.v <= 5) put('spin', `M${t.v}`);
        else if (t.v >= 7 && t.v <= 9) put('cool', `M${t.v}`);
        else if (t.v === 0 && out.stopAt < 0) out.stopAt = line;
        else if (!KNOWN_M.has(t.v) && !out.foreign.has(`M${t.v}`)) out.foreign.set(`M${t.v}`, line);
      } else if (c === 'F' && !has(/^G4$/)) {
        put('feed', src.slice(t.at, t.end).toUpperCase().replace(/\s/g, ''));
        fed = true;
      }
      const mode = SIE_MODES.find(([re]) => re.test(c));
      if (mode && !out.modes.has(mode[1])) out.modes.set(mode[1], line);
      else if (!mode && (t.as === 'name' || t.as === 'call' || t.as === 'set') && !PLAIN_NAME.test(c) && !s.uses.has(c) && !out.subs.has(c) && !/^R\d+$/.test(c) && !(t.as === 'name' && s.flags[q]! & STEP_CALL) && !out.foreign.has(c)) out.foreign.set(c, line);
    }
    if (next.speed !== now.speed && (next.css || base.css) !== 'G96') {
      const v = valueOf(next.speed);
      if (v > 0) out.rpm = [Math.min(out.rpm[0], v), Math.max(out.rpm[1], v)];
    }
    // ── 쓰는 것(끝 → 처음의 이음) ──
    const xz: [boolean, boolean] = [has(/^X$/), has(/^Z$/)];
    const machine = has(MACHINE);
    const framing = has(/^A?TRANS$/) || has(/^WORKPIECE$/);
    let first = from;
    while (first < to && m.kind[first] === MOVE_RAPID) first++;
    const cuts = first < to;
    if ((xz[0] || xz[1] || to > from) && !framing) {
      rely.use(line, 'unit', 'abs', 'cycle', 'diam');
      if ((xz[0] || xz[1]) && !tokens.some((t) => t.as === 'call')) rely.use(line, 'motion');
      if (!machine) rely.use(line, 'wcs', 'frame', 'comp');
      if (cuts) rely.use(line, 'plane', 'mode', 'css', 'cap', 'master');
    }
    if (next.spin !== now.spin || has(/^S$/)) rely.use(line, 'master', 'css');
    if (has(/^LIMS$/)) rely.use(line, 'master');
    // ── 자리 ──
    if (machine) {
      const axes: [boolean, boolean] = [has(/^X1?$/), has(/^Z1?$/)];
      const all = !axes[0] && !axes[1];
      for (const a of [0, 1] as const) if (axes[a] || all) known[a] = home[a] = true;
      if (axes[1] || all) hung = true;
      if (seg && fresh && !has(/^(?:G[0123]|CIP|CT)$/) && !has(/^G7[45]$/)) sets.add('bare');
      fresh = false;
    } else if (!framing && !has(/^G4$|^G11[012]$/) && (xz[0] || xz[1] || to > from)) {
      /** 앞 자리에서 잰 축 */
      const inc = (a: 0 | 1): boolean => {
        const t = tokens.find((x) => x.c === 'XZ'[a]);
        if (!t) return false;
        const w = t.v === null ? text(t) : '';
        return /^(?:IC|DIC|RIC)\s*\(/i.test(w) || (next.abs === 'G91' && !/^(?:AC|DAC|RAC)\s*\(/i.test(w));
      };
      if (seg && !seg.lean) {
        const by = ([0, 1] as const).find((a) => xz[a] && !known[a] && inc(a));
        const drill = cuts && m.kind[first] === MOVE_DRILL;
        const left = ([0, 1] as const).flatMap((a) => (!known[a] && !(drill && xz[a]) ? ['XZ'[a]!] : [])).join(' · ');
        if (by !== undefined) seg.lean = { axes: left, inc: 'XZ'[by]!, line };
        else if ((cuts || (/^(?:G1|G2|G3)$/.test(next.motion) && to === from)) && left) seg.lean = { axes: left, inc: '', line };
      }
      const was = hung;
      for (const a of [0, 1] as const) if (xz[a]) known[a] = true;
      for (const a of [0, 1] as const) if (xz[a] || (to > from && !(m.flags[to - 1]! & FLAG_MACHINE) && Math.abs(m.points[to * 3 + a * 2]! - m.points[from * 3 + a * 2]!) > 1e-9)) home[a] = false;
      if (xz[1] && !inc(1)) hung = false;
      if (cuts && (first === from ? was : hung) && out.hung < 0) out.hung = line;
      if (seg && fresh && (xz[0] || xz[1]) && !has(/^(?:G[0123]|G33|G34|G35|CIP|CT)$/)) sets.add('bare');
      if (cuts && seg) {
        // 제 이송을 스스로 적는 사이클(CYCLE95)도, 켜진 F로 깎는 사이클(CYCLE93)도 있다
        let blank = false;
        for (let i = first; i < to && !blank; i++) blank = m.kind[i] !== MOVE_RAPID && !(m.feed[i]! > 0);
        if (!next.feed && blank) stop(NO_FEED, line);
        if (on(next.spin) && !next.speed) stop(NO_SPEED, line);
        if (!cutting && !fed) sets.add('borrow');
        cutting = true;
      }
      fresh = false;
    }
    if (skip && (s.flags[q]! & STEP_CALL || has(/^(?:T|G5\d|G5\d\d|TRANS|ATRANS)$/) || tokens.some((t) => t.c === 'M' && (t.v === 30 || t.v === 17 || t.v === 6)))) stop(SKIP, line);
    now = next;
  }
  if (!out.segs.length) stop(NO_TOOL, -1);
  Object.assign(out.segs[out.segs.length - 1]!, { end: s.count, last: m.count, now, spot: spot(m.count) });
  out.segs.forEach((x, i) => (x.to = out.segs[i + 1]?.from ?? out.end));
  return out;
}
/** 준비만 하는 줄(주석 · 빈 줄 · M0 · M1 · MSG) */
const quiet = (x: SieLine): boolean => x.odd === null && x.tokens.every((t) => (t.c === 'M' && (t.v === 0 || t.v === 1)) || (t.c === 'MSG' && t.as === 'call'));
/** LIMS=2500 · G26 S3000 · S1=900에 적은 수 */
const valueOf = (t: string): number => Number(/[-+]?[\d.]+$/.exec(t)?.[0] ?? NaN);
/** SETMS(3) → 3. 적지 않았거나 번호가 없으면 0: 기계가 정한 주축이고, 1번이 아닌 기계도 있다 */
const masterOf = (t: string): number => Number(/\((\d+)\)/.exec(t)?.[1] ?? 0);
/** TRANS 뒤에 적은 거리. 수가 아니면 null */
function slideOf(rest: readonly Token[], diam: string): Slide | null {
  const out = { ...NO_SLIDE, diam };
  for (const t of rest) {
    if (!/^[XYZ]$/.test(t.c) || t.v === null) return null;
    out[t.c.toLowerCase() as 'x' | 'y' | 'z'] = t.v;
  }
  return out;
}

const no = (text: string, line: number, k: number): never => {
  throw new Stop({ text, line, part: k } as Why & { part: number });
};
const trim = (v: number, digits: number): string => String(Number(v.toFixed(digits)) + 0);

/** 앞에서 남은 한도(n)가 스스로 그 한도를 적지 않은 프로그램에 미치는 것: 되돌릴 줄이 있으면 그 줄, 없으면 말할 것 */
function capped(n: Pick<State, 'lims' | 'top' | 'low'>, r: Read, line: number): { add: string | null; left: string } {
  const { caps, rpm } = r;
  if ((n.top && !caps.top && Math.max(rpm[1], caps.lims ? valueOf(caps.lims) : 0) > valueOf(n.top)) || (n.low && !caps.low && rpm[0] < valueOf(n.low))) no(LOW_TOP(n.top && !caps.top ? n.top : n.low), line, r.k);
  // LIMS를 끄는 코드는 없다. G26만 적은 프로그램이면 그 값까지 올려 같게 한다
  if (n.lims && !caps.lims && caps.top) return { add: valueOf(n.lims) < valueOf(caps.top) ? `LIMS=${valueOf(caps.top)}` : null, left: '' };
  return { add: null, left: caps.lims || caps.top ? '' : n.lims || n.top };
}

// ───────────────────────── 짓기 ─────────────────────────

/** 프로그램 하나를 홀로 깎은 것 */
export function* aloneWords(part: Omit<TurnPart, 'alone'>): Generator<void, (Alone & { unknown: number[] }) | Why> {
  try {
    if (!part.stock) return { text: NO_STOCK, line: -1 };
    const r = yield* read(0, part.doc as Doc, part.wide, true);
    const [x] = (yield* runPieces([pieceOf(part as TurnPart, r.off, { move: 0, last: r.segs[0]!.last }, 0, (t) => t, null)], part.stock, part.doc.units === 'inch')).pieces;
    return { front: x!.front, parted: x!.parted, unknown: x!.unknown };
  } catch (e) {
    if (e instanceof Stop) return e.why;
    throw e;
  }
}

/** 공구마다 새 파일에서 부를 글. 이름이 같으면 같은 공구이고, 부딪친 번호는 빈 번호로 */
function callsOf(reads: readonly Read[], same: TurnAsk['same'], notes: TurnJoined['notes']): Map<number, string>[] {
  const called: Map<number, string>[] = [];
  const written = new Set(reads.flatMap((r) => r.tools.filter((t) => t < 100000)));
  const taken = new Set<string>();
  const [named, moved] = [new Set<string>(), new Set<string>()];
  reads.forEach((r, k) => {
    const mine = new Map<number, string>([[0, '0']]);
    const roots = new Set<string>();
    for (const t of r.tools) {
      const own = literal(r.doc, t);
      const root = same.get(`${k}:${t}`);
      let to = own;
      if (root) {
        if (roots.has(root)) no(SAME_TWICE, r.segs.find((x) => x.station === t)?.call ?? -1, k);
        roots.add(root);
        const [rk, rt] = root.split(':').map(Number) as [number, number];
        to = called[rk]!.get(rt)!;
      } else if (taken.has(own)) {
        if (own[0] === '"') named.add(own);
        else {
          const n = free(written);
          written.add(n);
          to = String(n);
          moved.add(`T${to}`);
        }
      }
      mine.set(t, to);
    }
    called.push(mine);
    for (const v of mine.values()) taken.add(v);
  });
  if (named.size) notes.push({ text: N_NAMED([...named].join(' ')), line: -1 });
  if (moved.size) notes.push({ text: N_TURRET([...moved].join(' · ')), line: -1 });
  return called;
}

/** 처음 깎는 데의 프로그램 원점(TRANS로 옮긴 Z). 앞면은 대개 거기서 Z0이다 */
export function zeroOf({ steps: s, moves: m }: TurnDoc): number {
  let first = 0;
  while (first < m.count && m.kind[first] === MOVE_RAPID) first++;
  let z = 0;
  for (const f of s?.frames ?? []) {
    if ((s!.move[f.step] ?? 0) > first) break;
    z = f.xf?.[11] ?? 0;
  }
  return z;
}
/** 프로그램마다의 작업 좌표계의 짝과, TRANS로 옮길 거리 */
function framesOf(reads: readonly Read[], parts: readonly TurnPart[], shift: readonly number[], group: readonly number[]): { wcs: Map<string, string>[]; slid: number[] } {
  const names = wordsWcs(false);
  const used = new Map<string, number>();
  const wcs = reads.map(() => new Map<string, string>());
  const slid = reads.map(() => 0);
  reads.forEach((r, k) => {
    const own = r.wcs.length ? r.wcs : ['G54'];
    const lead = group.indexOf(group[k]!);
    const ask = k ? parts[k]!.wcs : null;
    if (!k) for (const n of own) wcs[k]!.set(n, n);
    else if (ask === null && k !== lead) {
      if (own.length > 1) no(MANY, -1, k);
      wcs[k]!.set(own[0]!, [...wcs[lead]!.values()][0]!);
      slid[k] = shift[k]!;
    } else {
      const mine: string[] = [];
      own.forEach((n, i) => {
        const to = i || ask === null ? names.slice(i ? names.indexOf(mine[0]!) : 0).find((x) => !used.has(x) && !mine.includes(x)) : ask;
        if (!to) return no(WCS_FULL, -1, k);
        const j = used.get(to);
        if (j !== undefined && (shift[j] !== shift[k] || group[j] !== group[k] || i > 0)) no(WCS_TAKEN(to), -1, k);
        mine.push(to);
        wcs[k]!.set(n, to);
      });
    }
    for (const n of wcs[k]!.values()) if (!used.has(n)) used.set(n, k);
  });
  return { wcs, slid };
}

const hollow = (t: string): boolean => /^\s*(?:\/\d?\s*)?(?:N\d+\s*)?$/i.test(t);
/** TRANS로 원점을 잡는 줄에 z를 더한다. 끄기만 하는 TRANS도 z만큼 옮긴 것이 된다 */
function slidLine(src: string, x: SieLine, z: number, digits: number): string {
  const at = x.tokens.findIndex((t) => t.c === 'TRANS');
  if (at < 0 || !z) return src;
  const own = x.tokens.slice(at + 1).find((t) => t.c === 'Z');
  const fix: Fix = own ? { at: own.at, end: own.end, text: `Z${trim(own.v! + z, digits)}` } : { at: x.tokens[x.tokens.length - 1]!.end, end: x.tokens[x.tokens.length - 1]!.end, text: ` Z${trim(z, digits)}` };
  return apply(src, [fix]);
}

/** 앞 토막(n)이 남긴 상태에서 토막 s가 처음에 있던 상태로: 다른 것만 적는다 */
function seam(n: State, s: Piece, to: { wcs: [string, string]; frame: [was: Slide, want: Slide]; base: Partial<Record<Group, string>> }, digits: number, notes: TurnJoined['notes']): string[] {
  const { was: w, sets, k } = s;
  const { base } = to;
  const out: string[] = [];
  const need = (c: string): boolean => !sets.has(c);
  if (on(n.spin) && need('spin') && w.spin !== n.spin) out.push('M5');
  if (on(n.cool) && !on(w.cool) && need('cool')) out.push('M9');
  const codes: string[] = [];
  for (const c of ['unit', 'plane', 'abs', 'diam'] as const) {
    const [want, had] = [(w[c] as string) || base[c] || '', (n[c] as string) || base[c] || ''];
    if (!need(c) || !want || want === had) continue;
    codes.push(want);
    if (!w[c]) notes.push({ text: N_SAID(want), line: -1, part: k });
  }
  if (to.wcs[0] !== to.wcs[1] && need('wcs')) codes.push(to.wcs[1]);
  if (codes.length) out.push(codes.join(' '));
  const [f0, f1] = to.frame;
  if (need('frame') && (f0.x !== f1.x || f0.y !== f1.y || Math.abs(f0.z - f1.z) > 1e-9 || (f1.x && f0.diam !== f1.diam))) out.push(['TRANS', ...(['x', 'y', 'z'] as const).flatMap((a) => (f1[a] ? [`${a.toUpperCase()}${trim(f1[a], digits)}`] : []))].join(' '));
  // 스스로 SETMS를 적는 프로그램도 그 앞의 LIMS와 S는 처음의 주도 주축의 것이다
  if (masterOf(w.master) !== masterOf(n.master)) out.push(w.master || 'SETMS');
  for (const c of ['low', 'top', 'lims'] as const) if (need(c) && w[c] && w[c] !== n[c]) out.push(w[c]);
  const of = (x: State, c: 'css' | 'mode'): string => x[c] || base[c]!;
  const spin: string[] = [];
  // 주속 일정을 바꾸는 코드는 이송 방식도 함께 정하므로 먼저 적는다
  const turned = need('css') && of(w, 'css') !== of(n, 'css');
  const fast = of(w, 'css') === 'G96';
  let mode = of(n, 'mode');
  if (turned || (need('speed') && w.speed && w.speed !== n.speed)) {
    if (turned) {
      const code = fast && of(w, 'mode') === 'G94' ? 'G961' : of(w, 'css');
      mode = code === 'G961' ? 'G94' : 'G95';
      spin.push(code);
      if (!w.css) notes.push({ text: N_SAID(code), line: -1, part: k });
    }
    if (w.speed) spin.push(w.speed);
  }
  const want = need('mode') ? of(w, 'mode') : mode;
  if (want !== mode) {
    if (spin.length) out.push(spin.splice(0).join(' '));
    out.push(want);
    if (!w.mode) notes.push({ text: N_SAID(want), line: -1, part: k });
  }
  if (on(w.spin) && need('spin') && w.spin !== n.spin) spin.push(w.spin);
  if (on(w.cool) && need('cool') && w.cool !== n.cool) spin.push(w.cool);
  if (spin.length) out.push(spin.join(' '));
  if (sets.has('bare')) {
    const g = w.motion || 'G0';
    if (g !== 'G0' && g !== 'G1') no(BORROW(g), s.call, k);
    if ((n.motion || '') !== g) out.push(g);
  }
  if (sets.has('borrow') && w.feed && w.feed !== n.feed) out.push(w.feed);
  return out;
}

/** 합친 파일을 짓는다. 다시 읽어 견주기(checkTurnWords) 전의 것이다 */
export function* makeTurnWords(parts: readonly TurnPart[], ask: TurnAsk): Generator<void, TurnJoinResult<Read>> {
  let part = 0;
  try {
    if (parts.length < 2) stop(ONE, -1);
    const whole = ask.order === 'part';
    const [{ doc: first }] = parts as [TurnPart];
    const reads: Read[] = [];
    for (const [k, p] of parts.entries()) {
      part = k;
      const doc = p.doc as Doc;
      if (!doc.lathe) stop(NOT_LATHE, -1);
      if (doc.dialect !== first.dialect) stop(OTHER, -1);
      if (doc.units !== first.units) stop(UNITS, -1);
      const r = yield* read(k, doc, p.wide, whole);
      if (!whole) {
        if (r.flow >= 0) stop(r.doc.steps!.uses.size ? VAR : FLOW, r.flow);
        if (r.inner >= 0) stop(SUB_TOOL, r.inner);
        if (r.staged >= 0) stop(STAGED, r.staged);
        if (r.blind) stop(BLIND(r.blind[0]), r.blind[1]);
        const [m] = r.foreign;
        if (m) stop(FOREIGN(m[0]), m[1]);
      }
      reads.push(r);
    }
    part = -1;
    const [r0] = reads as [Read];
    const notes: TurnJoined['notes'] = [];
    const inch = first.units === 'inch';
    const called = callsOf(reads, ask.same, notes);
    const { shift, group } = placed(parts);
    const { wcs, slid } = framesOf(reads, parts, shift, group);
    let digits = inch ? 4 : 3;
    reads.forEach((r, k) => {
      if (shift[k] && r.hung >= 0) no(FROM_HOME, r.hung, k);
      if (slid[k] && r.odd >= 0) no(NUMBER_VAR, r.odd, k);
      for (let i = 0; slid[k] && i < r.doc.source.lineCount; i++) for (const t of r.L.s(i).tokens) if (t.c === 'Z' && t.v !== null && r.L.s(i).tokens.some((x) => x.c === 'TRANS')) digits = Math.max(digits, r.L.text(i).slice(t.from, t.end).split('.')[1]?.trim().length ?? 0);
    });
    const num = (v: number): string => trim(v, digits);

    // ── 앞 부품을 자르는 날이 다음 앞면에 드는가 ──
    parts.forEach((p, k) => {
      if (!k || p.way !== 'bar') return;
      const [a, b] = [parts[k - 1]!.alone, p.alone];
      if (!a?.parted || !b) return void (a && notes.push({ text: N_NOT_CUT, line: -1, part: k - 1 }));
      const over = b.front + shift[k]! - (a.parted[0] + shift[k - 1]!);
      if (over > (inch ? 1e-4 : 2e-3)) no(SHORT(`${Number(over.toFixed(inch ? 4 : 3))} ${inch ? 'in' : 'mm'}`), -1, k);
    });

    // ── 차례 ──
    const segs = reads.flatMap((r) => r.segs);
    const plain = segs as unknown as Seg[];
    const runs: GroupRun[] = yield* referenceRun(parts, reads, plain, shift, group, ask.outer ?? null);
    const nameOf = (k: number, t: number): string => `T${literal(reads[k]!.doc, t).replace(/"/g, '')}`;
    const unknown = [...new Set(runs.flatMap((g) => g.segs.flatMap((i, n) => (g.cut?.run.pieces[n]!.unknown ?? []).map((t) => `${segs[i]!.k + 1} ${nameOf(segs[i]!.k, t - (segs[i]!.k + 1) * TOOL_SPAN)}`))))];
    let list = segs.map((_, i) => i);
    if (!whole) {
      const pieces = new Map(segs.map((x, i) => [i, pieceOf(parts[x.k]!, reads[x.k]!.off, plain[i]!, shift[x.k]!, idOf(x.k), null)]));
      const { need, tied } = needsOf(plain, runs, pieces);
      const kinds = new Map<string, number>();
      const got = yield* orderTurn(segs.map((x) => {
        const t = called[x.k]!.get(x.station)!;
        if (!kinds.has(t)) kinds.set(t, kinds.size);
        return kinds.get(t)!;
      }), need);
      list = got.list;
      if (!got.exact) notes.push({ text: N_GREEDY, line: -1 });
      if (tied) notes.push({ text: N_ORDER, line: -1 });
    }
    const moved = list.some((x, i) => x !== i);
    if (moved && unknown.length) no(NO_WIDTH(unknown.join(' · ')), -1, Number(unknown[0]!.split(' ')[0]) - 1);
    if (!moved && unknown.length) notes.push({ text: N_UNKNOWN(unknown.join(' · ')), line: -1 });

    // ── 변수: 값을 넣기 앞에 읽는 프로그램 앞(다시 돌리면 뒤)에서 그 변수에 값을 넣는가 ──
    reads.forEach((r, b) => {
      for (const [a, x] of reads.entries()) {
        if (a === b) continue;
        const stale = [...r.doc.steps!.uses].filter(([n, u]) => !u.first && x.doc.steps!.uses.get(n)?.sets);
        if (stale.length) no((a < b ? STALE_VAR : STALE_AGAIN)(stale.map(([n]) => n).slice(0, 6).join(' · ')), stale[0]![1].line, b);
      }
    });

    // ── 겹치는 이름 ──
    const { rename, told } = renames(reads, false);
    /** 끝난 뒤의 줄: 윤곽을 둔 표지 구간(주 프로그램의 것)과, 부프로그램들 */
    const tails = reads.map((r) => {
      const all: number[] = [];
      for (let i = r.end + 1; i < r.doc.source.lineCount; i++) if (r.L.text(i).trim()) all.push(i);
      const cut = all.findIndex((i) => SECTION.test(r.L.text(i)));
      return cut < 0 ? [all, []] : [all.slice(0, cut), all.slice(cut)];
    }) as [number[], number[]][];
    const edit = (k: number, i: number, n: Names, drop = false): string => {
      const r = reads[k]!;
      const src = r.L.text(i);
      const line = r.L.s(i);
      const was = slidLine(src, line, slid[k]!, digits);
      return sieEdit(was, was === src ? line : sieLine(was), called[k]!, r, n, { wcs: wcs[k]! }, { drop });
    };
    /** 같은 파일을 여러 번 넣은 것의 부프로그램이 같은 글이면 한 번만 적는다 */
    const share = reads.map(() => -1);
    reads.forEach((r, k) => {
      const twin = parts.map((p) => p.file).indexOf(parts[k]!.file);
      const own = tails[k]![1];
      if (twin >= k || !own.length) return;
      const inside = new Set(own.map((i) => r.L.s(i).tokens[0]).filter((t) => t?.as === 'label').map((t) => t!.c));
      const alike: Names = { ...rename[k]!, subs: rename[twin]!.subs, labels: new Map([...rename[k]!.labels].map(([a, b]) => [a, inside.has(a) ? (rename[twin]!.labels.get(a) ?? a) : b])) };
      if (!own.every((i) => edit(k, i, alike) === edit(twin, i, rename[twin]!))) return;
      rename[k] = alike;
      share[k] = share[twin]! < 0 ? twin : share[twin]!;
    });
    const kept = told.filter((t) => reads.some((_, k) => [...rename[k]!.labels, ...rename[k]!.subs].some(([a, b]) => a !== b && t === `${a} → ${b}`) || [...rename[k]!.numbers].some(([a, b]) => t === `N${a} → N${b}`)));
    if (kept.length) notes.push({ text: N_RENAMED(kept.slice(0, 12).join(', ')), line: -1 });

    // ── 늘어놓기 ──
    const out: Item[] = [];
    const order: TurnJoined['order'] = [];
    const starts: number[] = [];
    const gone = new Set<number>();
    reads.reduce((n, r) => (starts.push(n), n + r.doc.source.lineCount), 0);
    /** 끼운 줄이 켜는 것(파일의 처음에 되돌릴 것을 고르는 데) */
    const added = new Rely();
    const say = (k: number, ...l: string[]): void => {
      for (const text of l) {
        out.push({ k, from: -1, text });
        if (/^TRANS\b/.test(text)) added.say('frame', text === 'TRANS' ? 'TRANS' : 'on');
        for (const c of text.split(' ')) if (/^G5(?:[4-7]|\d\d)$/.test(c)) added.say('wcs', c);
      }
    };
    const put = (k: number, i: number, text: string): void => {
      if (text === reads[k]!.L.text(i)) out.push({ k, from: i, text: null });
      else if (hollow(text)) gone.add(starts[k]! + i);
      else out.push({ k, from: i, text });
    };
    const wcsAt = (k: number, name: string): string => wcs[k]!.get(name) ?? [...wcs[k]!.values()][0]!;
    const plus = (f: Slide, z: number): Slide => ({ ...f, z: f.z + z });
    const spots: string[] = [];
    /** 지금 켜진 한도(적지 않은 프로그램을 지나도 남는다). 되풀이해 돌리므로 파일의 끝에서 남는 것으로 시작한다. ran = 이번에 이미 적은 것 */
    const caps: Pick<State, 'lims' | 'top' | 'low'> = { lims: '', top: '', low: '' };
    const ran = new Set<string>();
    const keep = (x: State): void => {
      for (const c of ['lims', 'top', 'low'] as const) if (x[c]) ran.add((caps[c] = x[c]));
    };
    for (const at of list) keep(segs[at]!.now);
    ran.clear();
    let blank = false;
    let hand = '';
    list.forEach((at, n) => {
      const s = segs[at]!;
      const { k } = s;
      const r = reads[k]!;
      const prev = n ? segs[list[n - 1]!]! : null;
      const natural = !!prev && prev.k === k && list[n - 1] === at - 1;
      if (prev && !natural) {
        const j = prev.k;
        const q = reads[j]!;
        if (prev.now.comp) no(COMP, prev.to - 1, j);
        if (s.was.comp) no(COMP, s.call, k);
        if (prev.now.cycle) no(LEFT('MCALL'), prev.to - 1, j);
        if (s.was.cycle) no(LEFT('MCALL'), s.call, k);
        if (s.lean) no(s.lean.inc ? TOOK_INC(s.lean.inc) : TOOK_NONE(s.lean.axes), s.lean.line, k);
        const { spot } = prev;
        const bar = parts[j]!.stock;
        if (!spot.home[0] && !spot.home[1] && bar && !(Math.abs(spot.x) >= bar.outer - 1e-6 || spot.z >= bar.front - 1e-6)) no(INSIDE, prev.to - 1, j);
        if (!spot.home[0] && prev === q.segs[q.segs.length - 1] && !q.turnsAt.has(spotKey(spot))) spots.push(`${j + 1} X${num(spot.x / parts[j]!.wide)} Z${num(spot.z)}`);
        const by = called[k]!.get(s.station)!;
        say(k, `; PROGRAM ${k + 1} ${by[0] === '"' ? by.replace(/"/g, '') : `T${by}`}`);
        const left = { ...prev.now, ...caps };
        if (group[k] !== group[j]) {
          say(k, ...(on(left.spin) ? ['M5'] : []), ...(on(left.cool) ? ['M9'] : []), 'M0');
          [left.spin, left.cool] = ['M5', 'M9'];
          notes.push({ text: N_STOP, line: s.call, part: k });
        }
        say(k, ...seam(left, s, { wcs: [wcsAt(j, prev.now.wcs), wcsAt(k, s.was.wcs)], frame: [plus(prev.now.frame, slid[j]!), plus(s.was.frame, slid[k]!)], base: baseOf(parts[k]!.wide) }, digits, notes));
        const cap = capped(caps, r, s.call);
        if (cap.add) say(k, cap.add);
        if (cap.add) ran.add((caps.lims = cap.add));
        if (cap.left && r.rely.said.get('css')?.has('G96')) notes.push({ text: (ran.has(cap.left) ? N_CAP : N_CAP_WRAP)(cap.left), line: s.call, part: k });
      }
      for (let i = s.from; i < s.to; i++) {
        const src = r.L.text(i);
        if (k && s.from === 0 && drops(false, src)) {
          if (/WORKPIECE/i.test(src)) blank = true;
          gone.add(starts[k]! + i);
          continue;
        }
        put(k, i, edit(k, i, rename[k]!));
      }
      if (s === r.segs[r.segs.length - 1] && !/^\s*(?:N\d+\s*)?RET\b/i.test(r.L.text(r.end))) {
        // M30과 한 줄에 적은 것은 그 프로그램의 마지막 토막에 든다
        const text = edit(k, r.end, rename[k]!, true);
        if (!/^\s*(?:N\d+\s*)?(?:;.*)?$/i.test(text)) put(k, r.end, text);
      }
      keep(s.now);
      for (const t of whole ? r.seq : [s.station]) {
        const to = called[k]!.get(t)!;
        order.push({ part: k, tool: t, swap: to !== hand, name: to.replace(/"/g, '') });
        hand = to;
      }
    });
    // ── 끝 ──
    const only = /^\s*(?:N\d+\s*)?M0?(?:2|30)\s*(?:;.*)?$/i.test(r0.L.text(r0.end));
    if (only) out.push({ k: 0, from: r0.end, text: null });
    else say(0, 'M30');
    for (const half of [0, 1] as const)
      reads.forEach((_, k) => {
        for (const i of tails[k]![half]) {
          if (half && share[k]! >= 0) gone.add(starts[k]! + i);
          else put(k, i, edit(k, i, rename[k]!));
        }
      });

    // ── 끝 → 처음 ──
    const { lean } = r0.segs[0]!;
    if (lean) no(NO_OWN_PLACE(lean.axes || lean.inc), lean.line, 0);
    const { rely } = r0;
    const relies = [...reads.map((r) => r.rely), added];
    const codes = (g: string): string[] => relies.flatMap((r) => [...(r.said.get(g) ?? [])]);
    const b0 = baseOf(parts[0]!.wide);
    const unit = rely.used.has('unit') ? codes('unit').slice(0, 1) : [];
    const modal = opened(rely, relies, [['abs', 'G90'], ['plane', 'G18'], ['comp', 'G40'], ['diam', b0.diam!], ['mode', b0.mode!], ['motion', 'G0']]);
    const over = capped(caps, r0, -1);
    const top = [
      ...(rely.used.has('master') && codes('master').some(masterOf) ? ['SETMS'] : []),
      ...(over.add ? [over.add] : []),
      ...(rely.used.has('cycle') && codes('cycle').includes('true') ? ['MCALL'] : []),
      ...unit,
      ...opened(rely, relies, [['css', b0.css!]]),
      ...(modal.length ? [modal.join(' ')] : []),
      ...(rely.used.has('wcs') && wcs.some((m) => [...m.values()].some((v) => v !== 'G54')) ? ['G54'] : []),
      ...(rely.used.has('frame') && (slid.some(Boolean) || codes('frame').includes('on')) ? ['TRANS'] : []),
    ];
    if (top.length) {
      // 변수를 만드는 줄(DEF)은 프로그램의 맨 앞에 있어야 한다
      let head = 0;
      const text = (i: number): string => (out[i]!.k === 0 && out[i]!.from >= 0 ? r0.L.text(out[i]!.from) : 'X');
      while (/^\s*(?:%|;|$)/.test(text(head))) head++;
      for (let i = head; i < out.length && out[i]!.k === 0 && out[i]!.from >= 0 && out[i]!.from < r0.segs[0]!.call; i++) if (/^\s*(?:N\d+\s*)?(?:DEF|EXTERN|PROC|WORKPIECE)\b/i.test(text(i))) head = i + 1;
      putTop(out, head, top);
      notes.push({ text: N_OPENED(top.join(' ')), line: -1, part: 0 });
    }
    if (over.left && rely.said.get('css')?.has('G96')) notes.push({ text: N_CAP_WRAP(over.left), line: rely.used.get('cap') ?? -1, part: 0 });

    // ── 조심할 것 ──
    if (slid.some(Boolean)) notes.push({ text: N_SLID([...new Set(slid.map((z, k) => (z ? `${k + 1} TRANS Z${num(z)}` : '')).filter(Boolean))].slice(0, 12).join(' · ')), line: -1 });
    if (blank) notes.push({ text: N_BLANK, line: -1 });
    if (spots.length) notes.push({ text: N_SPOT(spots.join(' · ')), line: -1 });
    const fileFirst = (k: number): boolean => parts.map((p) => p.file).indexOf(parts[k]!.file) === k;
    reads.forEach((r, k) => {
      const { css, moves: m } = r.doc;
      const spins = css?.length ? turnSpins({ css, moves: m as never }) : null;
      let bare = -1;
      if (spins) for (let i = 0; i < m.count && bare < 0; i++) if (m.kind[i] !== MOVE_RAPID && spins.css[i]! > 0 && !spins.cap[i]! && Math.min(Math.abs(m.points[i * 3 + 3]!), Math.abs(m.points[i * 3]!)) < (inch ? 0.04 : 1)) bare = m.line[i]!;
      if (bare >= 0) notes.push({ text: N_NO_LIMS, line: bare, part: k });
      if (r.stopAt >= 0) notes.push({ text: N_STOPPED, line: r.stopAt, part: k });
      if (r.blind) notes.push({ text: N_BLIND(r.blind[0]), line: r.blind[1], part: k });
      if (!fileFirst(k)) return;
      const back = [...r.foreign.keys(), ...r.modes.keys()].filter((x) => k && !r0.foreign.has(x) && !r0.modes.has(x));
      if (back.length) notes.push({ text: N_STAYS(back.join(' · ')), line: r.foreign.get(back[0]!) ?? r.modes.get(back[0]!)!, part: k });
      for (let j = 0; j < k; j++) {
        if (!fileFirst(j)) continue;
        const gap = [...reads[j]!.foreign.keys()].filter((x) => !r.foreign.has(x));
        if (gap.length) notes.push({ text: N_LEFT(gap.join(' · ')), line: reads[j]!.foreign.get(gap[0]!)!, part: j });
        const mode = [...reads[j]!.modes.keys()].filter((x) => !r.modes.has(x));
        if (mode.length) notes.push({ text: N_LEFT_ON(mode.join(' · ')), line: reads[j]!.modes.get(mode[0]!)!, part: j });
      }
    });
    const offsets: TurnJoined['offsets'] = [];
    reads.forEach((r, k) => {
      if (!k || slid[k]) return;
      const lead = group.indexOf(group[k]!);
      const [name, from] = [wcsAt(k, r.wcs[0] ?? ''), wcsAt(lead, reads[lead]!.wcs[0] ?? '')];
      if (k !== lead && name !== from) offsets.push({ part: k, name, from, z: shift[k]! });
      else if (k === lead && name !== wcsAt(0, r0.wcs[0] ?? '')) offsets.push({ part: k, name, from: '', z: null });
    });
    const made = yield* assemble(parts.map((p) => ({ ...p, box: null })), out, starts, (k, i) => reads[k]!.L.text(i));
    if (made.lost) notes.push({ text: N_CHARS, line: -1 });
    const maps = reads.map((r, k) => ({ st: new Map(r.tools.map((t) => [t, t])), off: new Map<number, number>(), wcs: wcs[k]! }));
    return { ok: true, made: { bytes: made.bytes, rows: made.rows, source: made.source, starts, notes: [...new Map(notes.map((x) => [`${x.part} ${x.line} ${x.text}`, x])).values()], maps, tools: reads.map((r) => r.tools.map((t) => [t, 0] as [number, number])), shift, offsets, order, swaps: [reads.reduce((n, r) => n + r.seq.length, 0), order.filter((x) => x.swap).length], segs: plain, list, gone, share, style: 'wcs', called, slid, reads, runs } };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [{ part, ...e.why } as Why & { part: number }] };
    throw e;
  }
}

// ───────────────────────── 다시 읽어 견주기 ─────────────────────────

/** 합쳐도 그대로여야 하는 코드(끝내는 M과, 따로 견주는 공구는 빼고) */
const lasting = (c: number): boolean => !(c >= CODE_T && c < CODE_DWELL) && c !== CODE_M + 30 && c !== CODE_M + 2 && c !== CODE_M + 17;
/** 돈 블록마다의 코드(멈춤 · 머무름 · 절삭유 · 날 번호 …) */
function codesOf(d: TurnDoc): number[][] {
  const { count, line, codes } = d.steps!;
  const out: number[][] = [];
  let p = 0;
  for (let q = 0; q < count; q++) {
    const mine: number[] = [];
    while (p < codes.length && codes[p] === line[q]) {
      if (lasting(codes[p + 1]!)) mine.push(codes[p + 1]!);
      p += 2;
    }
    out.push(mine);
  }
  return out;
}
/** 고친 줄이 이름 · 공구 · 좌표계 · TRANS의 Z 말고는 처음과 같은가 */
function sameWords(r: Read, i: number, text: string, end: boolean, slid: boolean): boolean {
  const [src, a, b] = [r.L.text(i), r.L.s(i), sieLine(text)];
  const trans = slid && a.tokens.some((t) => t.c === 'TRANS');
  const keep = (l: SieLine): Token[] => l.tokens.filter((t) => !(end && t.c === 'M' && (t.v === 30 || t.v === 2 || t.v === 17)) && !(trans && t.c === 'Z'));
  const [x, y] = [keep(a), keep(b)];
  const bare = (t: string): string => t.replace(/"[^"]*"/g, '""').replace(/\s/g, '');
  if (a.skip !== b.skip || (a.number === null) !== (b.number === null) || x.length !== y.length) return false;
  return x.every((t, q) => {
    const u = y[q]!;
    if (t.c === 'T' && (t.as === 'word' || t.as === 'set')) return u.c === 'T';
    if (t.as === 'label' || t.c === 'L') return u.as === t.as;
    if (t.as === 'name' || t.as === 'call') return u.as === t.as && (t.c === u.c || r.subs.has(t.c)) && bare(src.slice(t.from, t.end)) === bare(text.slice(u.from, u.end));
    if (t.c === 'G' && t.v !== null && t.v >= 54 && (t.v < 60 || t.v >= 505) && t.v < 600) return u.c === 'G' && u.v !== null && u.v >= 54;
    return t.c === u.c && t.as === u.as && (t.as === 'text' || bare(src.slice(t.at, t.end)) === bare(text.slice(u.at, u.end)));
  });
}
/** 블록을 돈 뒤의 주도 주축(0 = 기계가 정한 것)과, 그때까지 고른 적이 있는가 */
function mainsOf(s: NcSteps): { at(q: number): number; said(q: number): boolean } {
  const on2 = new Uint8Array(s.count);
  const [first = Infinity] = s.mains.keys();
  for (const [q, n] of s.mains) on2.fill(n, q);
  return { at: (q) => (q < 0 ? 0 : on2[q]!), said: (q) => q >= first };
}
const wcsIndex = (n: string): number => (Number(n.slice(1)) < 60 ? Number(n.slice(1)) - 54 : Number(n.slice(1)) - 499);

/**
 * 지은 파일(now)을 다시 읽은 것이 처음 프로그램들과 같은가: 돈 줄의 차례 · 줄마다의 낱말 · 공구 · 주도 주축 · 좌표계 · 멈춤과 날 번호 · 이동과 상태를 하나하나 보고, 깎은 모양까지 견준다.
 * 봐주는 것은 셋이다: 이음 뒤 처음 깎기까지 다가가는 급속의 길, 기계 좌표의 어림한 자리, 처음에 없던 회전수 한도가 남은 것(말한다).
 */
export function* checkTurnWords(parts: readonly TurnPart[], now: TurnDoc, made: TurnJoined<Read>): Generator<void, Told> {
  const { starts, source, segs, list, reads, shift, gone, share, called, slid, maps } = made;
  const bad = (what: string, k: number, line: number, text = DIFFERS, more?: string): Told => ({ text, what, line, part: k, ...(more ? { more } : {}) });
  const partOf = (id: number): number => starts.reduce((n, s, k) => (s <= id ? k : n), 0);
  // ── 경고 ──
  const known = new Set(parts.flatMap((p) => p.doc.warnItems.map((w) => bareText(w.text))));
  for (const w of now.warnItems) if (!known.has(bareText(w.text)) && !joinNotice(w.text)) {
    const id = source[w.line] ?? -1;
    const k = id < 0 ? 0 : partOf(id);
    return bad('경고', k, id < 0 ? -1 : id - starts[k]!, WARNED, w.text);
  }
  const s = now.steps;
  if (!s || s.fault) return bad('돈 차례', 0, -1);
  // ── 낱말: 고치지 않은 줄은 글자까지, 고친 줄은 이름과 번호 말고 모두 같다 ──
  const text = new Lines(now as Doc);
  for (const [i, id] of source.entries()) {
    if (i % STEP === STEP - 1) yield;
    if (id < 0) continue;
    const k = partOf(id);
    const l = id - starts[k]!;
    if (text.text(i) !== reads[k]!.L.text(l) && !sameWords(reads[k]!, l, text.text(i), l === reads[k]!.end, !!slid![k])) return bad('낱말', k, l);
  }
  // ── 줄마다 꼭 한 번 ──
  const seen = new Uint8Array(starts[starts.length - 1]! + reads[reads.length - 1]!.doc.source.lineCount);
  for (const x of source) if (x >= 0 && seen[x]! < 2) seen[x]!++;
  for (const [k, r] of reads.entries()) {
    yield;
    for (let i = 0; i < r.doc.source.lineCount; i++) {
      const id = starts[k]! + i;
      if (seen[id] === 1 || i === r.end || (!seen[id] && gone.has(id)) || !r.L.text(i).trim()) continue;
      return bad('줄', k, i);
    }
  }
  // ── 돈 줄의 차례 ──
  let want: [k: number, q: number, seg: number][] = [];
  const tail: typeof want = [];
  for (const at of list) {
    const { k, first, end } = segs[at]!;
    const r = reads[k]!;
    const { line } = r.doc.steps!;
    const bare = /^\s*(?:N\d+\s*)?(?:M0?(?:2|30|17)|RET)\s*(?:;.*)?$/i.test(r.L.text(r.end));
    for (let q = first; q < end; q++) if (bare && line[q] === r.end && q === r.doc.steps!.count - 1) {
      if (!k && /M0?(?:2|30)/i.test(r.L.text(r.end))) tail.push([k, q, at]);
    } else if (!gone.has(starts[k]! + line[q]!) || (share[k]! >= 0 && line[q]! > r.end)) want.push([k, q, at]);
  }
  want = want.concat(tail);
  const b = now.moves;
  const a0 = parts.map((p) => p.doc.moves);
  const spinB = turnSpins(now as never);
  const spinA = parts.map((p) => turnSpins(p.doc as never));
  const threadsOf = (d: TurnDoc): ((i: number) => boolean) => {
    const on2 = new Uint8Array(d.moves.count);
    for (let q = 0; q < (d.threads?.length ?? 0); q += 2) on2.fill(1, d.threads![q]!, d.threads![q + 1]!);
    return (i) => !!on2[i];
  };
  const [threadB, threadA] = [threadsOf(now), parts.map((p) => threadsOf(p.doc))];
  const [codeB, codeA] = [codesOf(now), parts.map((p) => codesOf(p.doc))];
  const [mainB, mainA] = [mainsOf(s), parts.map((p) => mainsOf(p.doc.steps!))];
  /** 주도 주축을 고르기 앞에 그것을 쓴 줄: 파일의 끝에 다른 주축이 남으면 다음 번에는 그 주축이 돈다 */
  let bareMain = -1;
  const toolB = called!.map((l) => new Map([...l].map(([t, text]) => [t, t ? calledTool(now as Doc, text) : 0])));
  const tol = now.units === 'inch' ? 2e-6 : 5e-5;
  const L = text;
  let [n, moves] = [0, 0];
  let seg = -1;
  let loose = false;
  const leads = new Map<number, Lead>();
  let lead = null as Lead | null;
  /** 638차: 다음 블록까지 끼운 줄에서 멈춘 수. 다시 물리는 이음에서 꼭 한 번, 다른 데서는 없다 */
  let halts = 0;
  const lead0 = (k: number): number => made.runs.find((g) => g.of.includes(k))!.of[0]!;
  const at2 = (m: typeof b, i: number, end: boolean): [number, number] => [m.points[(i + (end ? 1 : 0)) * 3]!, m.points[(i + (end ? 1 : 0)) * 3 + 2]!];
  for (let q = 0; q < s.count; q++) {
    if (q % STEP === STEP - 1) yield;
    const [c, d] = [s.move[q]!, s.move[q + 1] ?? b.count];
    const line = s.line[q]!;
    const id = source[line]!;
    if (bareMain < 0 && id >= 0 && !mainB.said(q) && (b.kind.subarray(c, d).some((x) => x !== MOVE_RAPID) || L.s(line).tokens.some((t) => (t.c === 'M' ? t.v !== null && t.v >= 3 && t.v <= 5 : t.c === 'S' || t.c === 'LIMS')))) bareMain = id;
    if (id < 0) {
      if (L.s(line).tokens.some((t) => t.c === 'M' && t.v === 0)) halts++;
      if (d > c) return bad('끼운 줄', 0, -1);
      continue;
    }
    const w = want[n++];
    if (!w) return bad('차례', partOf(id), id - starts[partOf(id)]!);
    const [k, q0, at] = w;
    const r = reads[k]!;
    const s0 = r.doc.steps!;
    const l0 = s0.line[q0]!;
    if (id !== (share[k]! >= 0 && l0 > r.end && starts[k]! + l0 !== id ? starts[share[k]!]! : starts[k]!) + l0) return bad('차례', k, l0);
    if (at !== seg && n <= want.length - tail.length) {
      const before = list[list.indexOf(at) - 1];
      loose = before !== undefined && !(before === at - 1 && segs[before]!.k === k);
      [seg, lead] = [at, null];
      if (loose) {
        const { k: j, spot } = segs[before!]!;
        const est = spot.home[0] || spot.home[1] || Number.isNaN(spot.x);
        leads.set(at, (lead = { est, at: est ? [0, 0] : [spot.x, spot.z + shift[j]!] }));
        if (lead0(j) !== lead0(k)) halts--;
      }
    }
    if (halts) return bad('멈춤', k, l0);
    // ── 공구 · 코드 ──
    const [t0, t1] = [r.calls.get(l0), L.s(line).tokens.find((x) => x.c === 'T' && (x.as === 'word' || x.as === 'set'))];
    if (t0 !== undefined) {
      const name = t1 ? L.text(line).slice(t1.from, t1.end).trim() : '';
      if (!t1 || (t1.v !== null ? String(t1.v) : name) !== called![k]!.get(t0)) return bad('공구', k, l0);
    }
    // 첫 프로그램의 끝(M30)은 뒤 프로그램들 다음에 돈다
    if (n <= want.length - tail.length && (mainA[k]!.at(q0 - 1) !== mainB.at(q - 1) || mainA[k]!.at(q0) !== mainB.at(q))) return bad('주도 주축', k, l0);
    const [x0, x1] = [codeA[k]![q0]!, codeB[q]!];
    const moved = new Map([...maps[k]!.wcs].map(([u, v]) => [Number(u.slice(1)) * 10, Number(v.slice(1)) * 10]));
    if (x0.length !== x1.length || x0.some((v, i) => (moved.get(v) ?? v) !== x1[i])) return bad('코드', k, l0);
    // ── 이동 ──
    const m = a0[k]!;
    const [a, z] = [s0.move[q0]!, s0.move[q0 + 1] ?? m.count];
    const dz = slid![k]!;
    const parked = (doc: typeof b, i: number): boolean => !!(doc.flags[i]! & FLAG_MACHINE);
    const real = (doc: typeof b, i: number): boolean => !parked(doc, i) && (doc.kind[i] === MOVE_ARC || Math.hypot(doc.points[i * 3 + 3]! - doc.points[i * 3]!, doc.points[i * 3 + 5]! - doc.points[i * 3 + 2]!) > tol);
    const mine = Array.from({ length: z - a }, (_, i) => a + i).filter((i) => real(m, i));
    const got = Array.from({ length: d - c }, (_, i) => c + i).filter((i) => real(b, i));
    const cuts = mine.some((i) => m.kind[i] !== MOVE_RAPID);
    // 다가가는 길을 봉의 자리로: TRANS로 옮긴 몫은 이미 들어 있다
    if (loose && lead) for (let i = c; i < d && b.kind[i] === MOVE_RAPID; i++) {
      const [x, y] = at2(b, i, true);
      if (parked(b, i)) [lead.est, lead.at] = [true, [x, y + shift[k]! - dz]];
      else lead.at.push(x, y + shift[k]! - dz);
    }
    const cycle = !!s0.turns.get(q0)?.code;
    const off2 = (what: string): Told => bad(what, k, l0, cycle ? CYCLE_LEFT : DIFFERS);
    if (loose && !cuts) {
      if (got.some((i) => b.kind[i] !== MOVE_RAPID)) return bad('이동 종류', k, l0);
      const words = r.L.s(l0).tokens;
      if (mine.length && got.length && !words.some((t) => MACHINE.test(codeOf(t)))) {
        const [e0, e1] = [at2(m, mine[mine.length - 1]!, true), at2(b, got[got.length - 1]!, true)];
        if ((words.some((t) => t.c === 'X') && Math.abs(e0[0] - e1[0]) > tol) || (words.some((t) => t.c === 'Z') && Math.abs(e0[1] + dz - e1[1]) > tol)) return bad('끝점', k, l0);
      }
      continue;
    }
    if (mine.length !== got.length && !(loose && Math.abs(mine.length - got.length) === 1)) return off2('이동 수');
    const skip = [Math.max(0, mine.length - got.length), Math.max(0, got.length - mine.length)];
    if ((skip[0] && m.kind[mine[0]!] !== MOVE_RAPID) || (skip[1] && b.kind[got[0]!] !== MOVE_RAPID)) return off2('이동 수');
    for (let i = skip[0]!, j = skip[1]!; i < mine.length; i++, j++) {
      const [p, y] = [mine[i]!, got[j]!];
      const rapid = m.kind[p] === MOVE_RAPID;
      if (m.kind[p] !== b.kind[y]) return off2('이동 종류');
      if (toolB[k]!.get(m.tool[p]!) !== b.tool[y]) return bad('공구', k, l0);
      const [e0, e1, o0, o1] = [at2(m, p, true), at2(b, y, true), at2(m, p, false), at2(b, y, false)];
      // 기계 좌표에서 한 축만 데려오는 급속: 적지 않은 축은 아직 어림한 자리에 있다
      const est = rapid && !!((m.flags[p]! | b.flags[y]!) & EST);
      const wrote = (x: 0 | 1): boolean => r.L.s(l0).tokens.some((t) => t.c === 'XZ'[x]) && !(m.modal[p]! & MODAL_INC);
      if (([0, 1] as const).some((x) => Math.abs(e0[x] + (x ? dz : 0) - e1[x]) > tol && !(est && !wrote(x)))) return off2('끝점');
      if (!rapid && (Math.abs(o0[0] - o1[0]) > tol || Math.abs(o0[1] + dz - o1[1]) > tol)) return off2('출발점');
      const mask = ~(EST | FLAG_START_EST | (rapid ? FLAG_COMP_LEFT | FLAG_COMP_RIGHT : 0));
      if ((m.flags[p]! & mask) !== (b.flags[y]! & mask) || ((m.modal[p]! ^ b.modal[y]!) & ~MODAL_XF)) return bad('상태', k, l0);
      if (threadA[k]!(p) !== threadB(y)) return bad('나사', k, l0);
      if (!rapid) {
        const css = !!(m.modal[p]! & MODAL_CSS);
        const [u, v] = [spinA[k]!, spinB];
        if (css ? u.css[p] !== v.css[y] || (u.cap[p] ? u.cap[p] !== v.cap[y] : false) || Math.sign(m.spindle[p]!) !== Math.sign(b.spindle[y]!) : m.spindle[p] !== b.spindle[y]) return bad('주축', k, l0);
        if (Math.abs(m.feed[p]! - b.feed[y]!) > 1e-6 * Math.max(1, Math.abs(m.feed[p]!))) return bad('이송', k, l0);
        const to = maps[k]!.wcs.get([...maps[k]!.wcs.keys()].find((x) => wcsIndex(x) === m.wcs[p]) ?? '');
        if (to !== undefined && wcsIndex(to) !== b.wcs[y]) return bad('작업 좌표계', k, l0);
      }
      if (m.kind[p] === MOVE_ARC) {
        const [g, h] = [m.arc[p]!, b.arc[y]!];
        if ((g < 0) !== (h < 0)) return off2('원호');
        if (g >= 0) {
          const [A, B] = [r.doc.arcs, now.arcs];
          if (A.plane[g] !== B.plane[h] || Math.abs(A.sweep[g]! - B.sweep[h]!) > 1e-6 || Math.abs(A.center[g * 3]! - B.center[h * 3]!) > tol || Math.abs(A.center[g * 3 + 2]! + dz - B.center[h * 3 + 2]!) > tol) return off2('원호');
        }
      }
      moves++;
    }
    loose = false;
  }
  if (halts) return bad('멈춤', 0, -1);
  if (bareMain >= 0 && mainB.at(s.count - 1)) return bad('주도 주축', partOf(bareMain), bareMain - starts[partOf(bareMain)]!);
  if (n !== want.length) return bad('차례', want[n]![0], reads[want[n]![0]]!.doc.steps!.line[want[n]![1]]!);
  return yield* sameShape(parts, made, leads, moves);
}
