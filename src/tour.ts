/**
 * 635차: 빈 이동 줄이기 — 구멍을 도는 차례와 물러나는 높이만 고친 새 파일(순수 셈 — 화면은 src/app/tour-ui.ts, 짧은 차례는 src/tour-path.ts).
 *
 * **묶음**(readTour): 잇달아 뚫는 구멍 가운데 공구 · 사이클과 그 값 · 좌표계가 모두 같은 것. 차례는 묶음 안에서만 바꾼다. 줄에 자리 말고 다른 말(다른 Z, M8, S …)이 있으면 거기서 새 묶음이 시작하고, 그 말은 그 줄에 남는다.
 * 그래서 첫 구멍의 줄에 적힌 사이클과 Z · R · F는 어느 구멍이 먼저 와도 묶음 전체의 것이다. 줄마다 Z · R · F · Q를 적는 프로그램이면 그 값도 자리와 함께 옮긴다.
 * 이어진 묶음들(사슬)은 앞 묶음의 끝에서 다음 묶음의 처음까지의 길도 함께 본다.
 *
 * | 바꾸지 않는 것(KEEP) | 까닭 |
 * |---|---|
 * | 부프로그램 · 되풀이 안의 자리 목록 | 여러 공구가 함께 쓴다. 펼친 뒤에는 된다 |
 * | 한 줄이 구멍을 여럿 뚫음(K · L · 볼트 구멍 · HOLES1 · PATTERN) | 줄 안의 차례는 컨트롤러의 것이다 |
 * | 같은 자리를 다시 뚫거나 겹쳐 뚫음 | 차례가 뜻을 가진다(얕게 → 깊게, 줄지어 뚫기) |
 * | R점으로만 물러나는데 R이 구멍마다 다르거나, 소재의 크기를 모름 | 사이에 더 높은 데가 있을 수 있다 |
 *
 * **마지막 구멍**: 뒤의 줄이 그 자리에 기대면(X만 적음 · G91 · 그 자리에서 깎음) 그대로 마지막에 둔다(after). 첫 구멍은 그 줄에 자리가 없으면(앞의 G0이 데려다 놓음) 처음에 둔다.
 *
 * **물러나는 높이**: 구멍마다 고를 수 있으면(G-code의 G98 · G99, Sinumerik의 자리마다 부르는 CYCLE8x) 다음 구멍까지만 R점으로 간다. 사슬의 마지막 구멍은 처음 높이로 나온다. 다음 구멍의 R이 더 높으면 낮추지 않는다.
 * 사이클의 값 하나가 모든 구멍의 것이면(MCALL CYCLE8x · Q204 · 부프로그램의 자리 목록) 그 줄을 고친다(636차 — tour-low.ts).
 *
 * **글**: 구멍 줄의 X · Y(와 옮기는 값)만 바꾼다. 줄을 더하거나 빼지 않으므로 줄 번호를 가리키는 말도 그대로다. 절대로 적은 값은 처음 글자 그대로 옮긴다.
 *
 * **지은 뒤에 다시 읽어 견준다**(sameHoles): 구멍마다 자리 · 깊이 · 간 길 · 이송 · 회전 · 드웰이 짝지은 처음 구멍과 같고, 나머지 이동과 코드의 차례가 모두 처음과 같을 때만 낸다.
 * 새 길에서 공구가 소재와 고정구에 닿는지는 화면이 앱의 깎기로 다시 보고, 닿은 짝을 blocked로 돌려준다.
 *
 * 일의 양: 돈 블록의 수 + 구멍의 수 + 차례 찾기(tour-path.ts).
 */
import { editBase, editedBytes, type Piece } from './edit';
import { FLAG_CYCLE, FLAG_MACHINE_EST, FLAG_START_EST, MODAL_INC, MOVE_RAPID, type NcHoles } from './model';
import { STEP, Stop, readRow, writeNum } from './place';
import type { Why } from './restart';
import { STEP_BACK, STEP_CALL, STEP_CTRL, STEP_INC, STEP_LOOP, STEP_SET } from './steps';
import { makeSource, sourceLine } from './text';
import { AROUND, exitsOf, lowText, q204Of, rtpOf, type LowKeep, type TourDef } from './tour-low';
import { SMALL, WALL, everyEnd, lengthOfOrder, shortOrder, type Spots } from './tour-path';
import { DIFFERS, bareText, codesOf, framesOf, gap3, pack, type Out, type UnfoldDoc } from './unfold';
import { renumbered } from './unfold-words';
import { heiEnd, heiLine, sieLine } from './words';

export interface TourDoc extends UnfoldDoc {
  holes?: NcHoles;
}

const KEEP = {
  many: '한 줄이 구멍을 여럿 뚫는 줄(K · L의 되풀이, 볼트 구멍 · 점 패턴)',
  sub: '부프로그램과 되풀이 안의 구멍. 「프로그램 펼치기와 나누기」로 부르기를 푼 파일에서는 됩니다',
  skip: '건너뛰기 표시(/)가 있는 줄',
  value: '자리를 변수나 식으로 적은 줄',
  axis: '앞의 자리를 물려받는데 그 값을 알 수 없는 줄, XY 평면이 아닌 구멍',
  back: '아래에서 위로 깎는 보링',
  twice: '같은 자리를 다시 뚫거나 겹쳐 뚫습니다. 차례가 뜻을 가질 수 있습니다',
  level: 'R점으로만 물러나는데 R이 구멍마다 다릅니다. 낮은 데서 높은 데로 지나갈 수 있습니다',
  low: 'R점 높이로만 물러납니다. 사이에 더 높은 데가 있는지 보려면 깎기 탭의 「소재 상자」에 실제 크기를 넣으십시오',
  touch: '차례를 바꾸면 공구가 소재나 고정구에 닿는 길뿐입니다',
  short: '이미 짧습니다',
  off: '끔',
} as const;
export type TourKeep = keyof typeof KEEP;
export const keepText = (k: TourKeep): string => KEEP[k];
const NO_GAIN = '더 짧아지는 차례가 없습니다.';
const WARNED = '지은 파일을 읽으니 처음 파일에 없던 경고가 나옵니다.';
const NOT_SAME = '지은 파일을 다시 읽으니 뚫은 구멍이 처음 파일과 다릅니다.';

/** 구멍 하나와 그 줄 */
interface Hole {
  /** 구멍을 낸 블록과, 자리를 적은 블록(이 줄에 자리를 적지 않았으면 -1) */
  step: number;
  at: number;
  /** nc.holes에서의 번호 */
  hole: number;
  group: number;
  /** 절대로 적은 자리의 글(앞 줄에서 물려받은 것까지). 모르면 null */
  x: string | null;
  y: string | null;
  /** 자리를 적은 줄이 X와 Y를 모두 적는가(앞의 자리에 기대지 않는다) */
  full: boolean;
  /** 증분: 사슬의 증분 묶음들이 시작한 자리에서 잰 값 */
  dx: number;
  dy: number;
  /** 자리와 함께 옮기는 값의 글(Z · R · F · Q) */
  more: Map<string, string>;
  note: string;
  /** 축에 직교한 자리, R점과 나온 높이(축을 따라) */
  u: number;
  v: number;
  top: number;
  out: number;
}
interface TourGroup {
  id: number;
  holes: Hole[];
  tool: number;
  cycle: number;
  inc: boolean;
  /** 줄마다 함께 적은 글자 */
  extra: readonly string[];
  /** 물러나는 높이: 98 처음 높이 · 99 R점 · 0 사이클의 값 */
  ret: 0 | 98 | 99;
  /** 바꿀 수 없는 까닭 */
  why: TourKeep | null;
  /** 첫 구멍은 옮길 수 없다 */
  pinned: boolean;
  /** 636차: 물러나는 높이를 적은 줄(구멍마다 적으면 each) */
  def: TourDef | null;
  each: boolean;
}
interface Chain {
  groups: TourGroup[];
  /** 사슬 앞의 자리 */
  from: [number, number];
  px: string | null;
  py: string | null;
  /** 뒤의 줄이 마지막 구멍의 자리에 기대지 않는다. exit = 그 뒤에 처음 가는 자리(모르면 null) */
  free: boolean;
  exit: [number, number] | null;
}
export interface TourPlan {
  chains: Chain[];
  groups: TourGroup[];
  /** 묶지 않은 구멍 줄: 까닭 → 줄의 수와 처음 줄 */
  kept: Map<TourKeep, { count: number; line: number }>;
  /** 636차: 물러나는 높이를 적은 줄마다, 구멍마다 나온 높이 */
  defs: TourDef[];
  exits: ReturnType<typeof exitsOf>;
  /** 한 줄이 여럿을 뚫는 줄마다: 구멍 사이로 간 길과, 자리를 풀어 적고 차례를 고르면 되는 가장 짧은 길 */
  many: { line: number; tool: number; holes: number; was: number; best: number }[];
}

// ───────────────────────── 줄 읽기 ─────────────────────────

type Kind = 'g' | 's' | 'h';
interface Item {
  /** 글자나 이름(부르기 · 말이면 앞에 :) */
  c: string;
  at: number;
  from: number;
  end: number;
  v: number | null;
  /** 증분으로 적은 자리(IX) */
  inc: boolean;
}
interface Line {
  items: Item[];
  skip: boolean;
  odd: boolean;
  /** 줄 끝의 주석이 시작하는 자리(앞의 빈칸은 빼고), 줄 가운데의 주석이 있나 */
  note: number;
  inside: boolean;
}
export const kindOf = (d: Pick<UnfoldDoc, 'kind' | 'dialect'>): Kind => (d.kind === 'heidenhain' ? 'h' : d.dialect === 'siemens' ? 's' : 'g');
function read(t: string, kind: Kind): Line {
  const items: Item[] = [];
  if (kind === 'g') {
    const r = readRow(t);
    for (const w of r.words) items.push({ c: w.comma ? `,${w.c}` : w.c, at: w.at, from: w.from, end: w.end, v: w.v, inc: false });
    const end = items[items.length - 1]?.end ?? 0;
    const note = /[(;]/.exec(t.slice(end));
    return { items, skip: r.skip, odd: r.flow || r.set || r.odd !== null, note: note ? end + note.index : t.length, inside: /[(;]/.test(t.slice(0, end)) };
  }
  if (kind === 's') {
    const r = sieLine(t);
    for (const w of r.tokens) items.push({ c: w.as === 'word' || w.as === 'set' ? w.c : `:${w.c}`, at: w.at, from: w.from, end: w.end, v: w.v, inc: false });
    return { items, skip: r.skip, odd: r.odd !== null || r.tokens.some((w) => w.as === 'label'), note: r.note, inside: false };
  }
  const r = heiLine(t);
  for (const w of r.words) {
    const m = /^(I?)([XYZ])([-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+))$/.exec(w.t);
    if (m) items.push({ c: m[2]!, at: w.at, from: w.at + m[1]!.length + 1, end: w.end, v: Number(m[3]!.replace(',', '.')), inc: !!m[1] });
    else if (/^I?[XYZ]/.test(w.t)) items.push({ c: /[XYZ]/.exec(w.t)![0], at: w.at, from: w.end, end: w.end, v: null, inc: w.t[0] === 'I' });
    else items.push({ c: `:${w.t}`, at: w.at, from: w.at, end: w.end, v: null, inc: false });
  }
  return { items, skip: r.skip, odd: r.more, note: r.note, inside: false };
}
const EXTRA = 'ZRFQ';
/** 자리를 적는 말도, 값을 바꾸는 말도 아닌 것 */
const QUIET_H = new Set([':L', ':R0', ':FMAX']);
/** 그 줄에서 적은 자리가 모두 모달의 자리가 되지는 않는 코드(기계 좌표 · 원점 · 틀) */
const LOSE_G = (g: number): boolean => g === 4 || g === 10 || g === 28 || g === 30 || (g >= 50 && g < 60) || (g >= 65 && g < 70) || g === 92 || g === 154 || g === 15 || g === 16 || (g >= 17 && g <= 21);
const MACHINE_G = new Set([28, 30, 53]);
/** 뒤의 줄에 있어도 앞의 자리에 기대지 않는 코드 */
const CALM_G = (g: number): boolean => g === 0 || g === 40 || g === 49 || g === 43 || g === 44 || g === 80 || g === 90 || g === 91 || g === 98 || g === 99 || g === 94 || g === 95 || g === 97 || g === 69 || g === 15 || g === 17 || g === 9 || g === 61 || g === 64 || (g >= 54 && g < 60) || g === 154 || MACHINE_G.has(g) || (g >= 73 && g < 90);
const CODES_S = (g: number): boolean => CALM_G(g) || g === 60 || g === 601 || g === 602 || g === 603 || g === 500 || (g >= 505 && g < 600) || g === 153;

export function* readTour(d: TourDoc, dia: (tool: number) => number): Generator<void, TourPlan | { ok: false; whys: Why[] }> {
  try {
    const { moves: m, source, holes } = d;
    const s = d.steps!;
    if (s.fault) throw new Stop(s.fault);
    const kind = kindOf(d);
    const plan: TourPlan = { chains: [], groups: [], kept: new Map(), defs: [], exits: [], many: [] };
    if (!holes?.count) return plan;
    // ── 물러나는 높이를 적은 줄(636차) ──
    const defs = new Map<number, TourDef>();
    /** 자리마다 따로 부르는 CYCLE8x의 줄들 */
    const eachLine = new Set<number>();
    let def: TourDef | null = null;
    const defAt = (l: number, make: () => { at?: number; from: number; end: number; text: string } | null): TourDef => {
      let x = defs.get(l);
      if (!x) {
        const e = make();
        defs.set(l, (x = { line: l, at: l, from: 0, end: 0, text: '', ...e, holes: [], loose: 0, tool: 0, cycle: 0, why: e ? null : 'value', then: -1, pats: [], lift: false }));
        plan.defs.push(x);
      }
      return x;
    };
    /** G-code: G98 · G99를 적었거나 사이클을 시작한 줄(돈 차례) */
    const modes: { step: number; own: boolean; def: TourDef | null }[] = [];
    /** 한 블록이 낸 구멍들 */
    const packs: { line: number; from: number; n: number }[] = [];
    const keep = (k: TourKeep, line: number): void => {
      const had = plan.kept.get(k);
      if (had) had.count++;
      else plan.kept.set(k, { count: 1, line });
    };
    const times = new Uint32Array(source.lineCount);
    for (let k = 0; k < s.count; k++) times[s.line[k]!]!++;
    const frame = framesOf(s);
    const end = (k: number): number => (k + 1 < s.count ? s.move[k + 1]! : m.count);
    const rapid = (k: number): boolean => {
      for (let i = s.move[k]!; i < end(k); i++) if (m.kind[i] !== MOVE_RAPID) return false;
      return true;
    };
    // ── 모달로 남은 것 ──
    let [lx, ly]: (string | null)[] = [null, null];
    let ret: 98 | 99 = 98;
    let chain: Chain | null = null;
    let group: TourGroup | null = null;
    /** 묶음이 여기서 끊긴다(주석 줄) */
    let fresh = false;
    /** 다음 블록이 부르기면 짝이 될 자리 줄 */
    let pend = -1;
    let sig = '';
    let state = '';
    /** 증분의 자리 */
    let [rx, ry] = [0, 0];
    let next = 0;
    const close = (k: number): void => {
      if (chain) Object.assign(chain, after(k));
      chain = group = null;
    };

    for (let k = 0; k < s.count; k++) {
      if (k % STEP === STEP - 1) yield;
      const f = frame.next().value;
      const l = s.line[k]!;
      const t = sourceLine(source, l);
      const r = read(t, kind);
      const [a, b] = [s.move[k]!, end(k)];
      const h0 = next;
      while (next < holes.count && holes.move[next]! < b) next++;
      const n = next - h0;
      if (!r.items.length && !r.odd && !n) {
        // 빈 줄은 없는 것과 같다. 주석 줄은 뒤의 구멍들에 붙인 말일 수 있어, 그 앞뒤를 섞지 않는다
        if (r.note < t.length) fresh = true;
        continue;
      }
      const gs = r.items.flatMap((w) => (w.c === 'G' && w.v !== null ? [w.v] : []));
      const inc = kind === 'h' ? r.items.some((w) => w.inc) : s.flags[k]! & STEP_INC ? !gs.includes(90) : gs.includes(91);
      const spots = r.items.filter((w) => w.c === 'X' || w.c === 'Y');
      const of = (c: string): Item | undefined => spots.find((w) => w.c === c);
      const was = [lx, ly];
      track(r, gs, inc, t);
      if (kind === 'g') for (const g of gs) if (g === 98 || g === 99) ret = g;
      const owner = defOf(r, gs, l, t);
      const busy = !!s.depth[k] || times[l]! > 1 || !!(s.flags[k]! & (STEP_CTRL | STEP_SET | STEP_CALL | STEP_LOOP | STEP_BACK));
      /** 되풀이(K · L)는 그 줄에서만 듣는다. 쪼기의 K(Haas의 I · J · K)는 되풀이가 아니다 */
      const again = kind === 'g' && r.items.some((w) => (w.c === 'L' && w.v !== 1) || (w.c === 'K' && w.v !== 1 && d.dialect !== 'haas' && Number.isInteger(w.v) && !r.items.some((q) => q.c === 'I' || q.c === 'J')));
      const why: TourKeep | null = busy ? 'sub' : r.skip ? 'skip' : spots.some((w) => w.v === null) ? 'value' : n && again ? 'many' : null;
      if (n !== 1 || why) {
        // ── 구멍을 하나 내는 줄이 아니다 ──
        if (n) {
          for (let q = 0; q < n; q++) {
            keep(why ?? 'many', l);
            owner?.holes.push(h0 + q);
          }
          if (owner && (!why || why === 'sub' || why === 'many')) owner.loose += n;
          if (n > 2 && !busy) packs.push({ line: l, from: h0, n });
        }
        if (pend >= 0) close(pend);
        const alone = kind !== 'g' && !n && !why && !r.odd && spots.length > 0 && !inc && r.items.every((w) => w.c === 'X' || w.c === 'Y' || (kind === 'h' ? QUIET_H.has(w.c) : w.c === 'G' && w.v === 0)) && b > a && rapid(k);
        pend = alone ? k : -1;
        if (!alone) close(k);
        continue;
      }
      // ── 자리를 적은 줄 ──
      const pair = pend >= 0 && !spots.length ? pend : -1;
      if (pend >= 0 && pair < 0) close(pend);
      pend = -1;
      const i0 = holes.move[h0]!;
      const p = (l0: Float64Array, i: number): number[] => [l0[i * 3]!, l0[i * 3 + 1]!, l0[i * 3 + 2]!];
      const [top, bottom] = [p(holes.top, h0), p(holes.bottom, h0)];
      const deep = gap3((q) => top[q]! - bottom[q]!);
      const axis = deep > 0 ? top.map((v, q) => (v - bottom[q]!) / deep) : [0, 0, 1];
      // 축에 직교한 두 쪽. 똑바로 서면 X · Y 그대로다
      const u = Math.abs(axis[2]!) > 1 - 1e-12 ? [1, 0, 0] : unit([axis[2]!, 0, -axis[0]!], [0, 1, 0]);
      const v = [axis[1]! * u[2]! - axis[2]! * u[1]!, axis[2]! * u[0]! - axis[0]! * u[2]!, axis[0]! * u[1]! - axis[1]! * u[0]!];
      const dot = (x: readonly number[], y: readonly number[]): number => x[0]! * y[0]! + x[1]! * y[1]! + x[2]! * y[2]!;
      const cycle = holes.cycle[h0]!;
      /** 자리와 사이클 말고 다른 말: 새 묶음이 시작한다 */
      const extra = kind === 'g' ? [...new Set(r.items.filter((w) => EXTRA.includes(w.c)).map((w) => w.c))].sort() : [];
      const calls = kind === 'h' ? (r.items.some((w) => w.c === ':M99') ? 'M99' : r.items.some((w) => w.c === ':POS') ? 'POS' : '') : '';
      const quiet = (w: Item): boolean => {
        if (w.c === 'X' || w.c === 'Y' || (w.c === 'N' && w === r.items[0])) return true;
        if (kind === 'g') return EXTRA.includes(w.c) || (w.c === 'G' && (w.v === cycle || w.v === ret || w.v === (inc ? 91 : 90)));
        if (kind === 's') return w.c === 'G' && (w.v === 0 || w.v === (inc ? 91 : 90));
        return QUIET_H.has(w.c) || w.c === ':M99' || (calls === 'POS' && (w.c === ':CYCL' || w.c === ':CALL' || w.c === ':POS' || w.c === 'Z'));
      };
      const only = pair >= 0 || r.items.every(quiet);
      // 자리와 함께 다른 축도 가는 줄은(Sinumerik · Heidenhain의 L X Y Z) 고쳐 적지 않는다
      const mixed = pair < 0 && kind !== 'g' && calls !== 'POS' && r.items.some((w) => /^(?:Z|A|B|C|I|J|K|AP|RP|CR|[UVW])$/.test(w.c) || /^:(?:LP|C|CT|CR|CP|CTP|PR|PA|IPR|IPA|[ABC][-+\d])/.test(w.c) || w.c === ':CYCL');
      const at = pair >= 0 ? pair : !spots.length || mixed || r.inside ? -1 : k;
      const words = pair >= 0 ? read(sourceLine(source, s.line[pair]!), kind).items.filter((w) => w.c === 'X' || w.c === 'Y') : spots;
      const modal = m.modal[i0]!;
      const mine = `${m.tool[i0]} ${cycle} ${kind === 'g' ? ret : 0} ${m.wcs[i0]} ${modal & 0xff & ~MODAL_INC} ${f.step} ${inc} ${pair >= 0 ? r.items.map((w) => t.slice(w.at, w.end)).join(' ') : calls} ${axis.map((x) => x.toFixed(9))}`;
      const flat = (modal & 3) === 0;
      owner?.holes.push(h0);
      let g = group as TourGroup | null;
      const alike = !!g && !fresh && only && mine === state && flat;
      if (g && alike && g.holes.length === 2 && g.extra.length && !extra.length) {
        // 둘째 줄의 Z는 그 구멍만의 값이 아니라 거기서 시작하는 묶음의 것이었다
        const head = g.holes.pop()!;
        [head.group, g.extra, sig] = [plan.groups.length, [], ''];
        g.pinned = g.holes[0]!.at < 0;
        group = { ...g, id: head.group, holes: [head], pinned: head.at < 0, extra: [] };
        head.note = '';
        plan.groups.push(group);
        (chain as Chain | null)!.groups.push(group);
        g = group;
      }
      const fits = g && alike && (g.holes.length === 1 ? extra.every((c) => g.holes[0]!.more.has(c)) : extra.join() === sig);
      const [dx, dy] = [of('X')?.v ?? 0, of('Y')?.v ?? 0];
      if (!fits && !(inc && g?.inc)) [rx, ry] = [0, 0];
      [rx, ry] = [rx + (inc ? dx : 0), ry + (inc ? dy : 0)];
      const start = pair >= 0 ? s.move[pair]! : a;
      const hole: Hole = {
        step: k,
        at,
        hole: h0,
        group: 0,
        x: inc ? '' : lx,
        y: inc ? '' : ly,
        full: !inc && words.some((w) => w.c === 'X') && words.some((w) => w.c === 'Y'),
        dx: rx,
        dy: ry,
        more: new Map(extra.map((c) => [c, valueText(t, r.items.find((w) => w.c === c)!)])),
        note: fits && r.note < t.length ? t.slice(r.note).trim() : '',
        u: dot(bottom, u),
        v: dot(bottom, v),
        top: dot(top, axis),
        out: dot(p(m.points, b), axis),
      };
      if (fits && g) {
        if (g.holes.length === 1) [g.extra, sig] = [extra, extra.join()];
        hole.group = g.id;
        g.holes.push(hole);
        // 묶음의 첫 줄 말고는 주석이 그 구멍의 것이다(첫 줄의 주석은 가공의 이름일 수 있어 그 구멍을 옮기지 않는다)
        if (hole.note) g.pinned = true;
        if (at < 0 || hole.x === null || hole.y === null) g.why ??= 'axis';
        continue;
      }
      group = { id: plan.groups.length, holes: [hole], tool: m.tool[i0]!, cycle, inc, extra: [], ret: kind === 'g' ? ret : 0, def: owner, each: eachLine.has(l), why: !flat || hole.x === null || hole.y === null ? 'axis' : kind === 'g' && ((cycle === 87 && d.dialect !== 'haas') || (cycle === 77 && d.dialect === 'haas')) ? 'back' : null, pinned: at < 0 };
      hole.group = group.id;
      [state, sig, fresh] = [mine, '', false];
      plan.groups.push(group);
      if (chain) (chain as Chain).groups.push(group);
      else plan.chains.push((chain = { groups: [group], from: [dot(p(m.points, start), u), dot(p(m.points, start), v)], px: was[0]!, py: was[1]!, free: false, exit: null }));
    }
    close(s.count);
    yield* levels();

    // ── 차례가 뜻을 가지는 묶음 ──
    for (const g of plan.groups) {
      yield;
      if (g.why || g.holes.length < 2) continue;
      // 지름을 모르면 2 mm로 본다: 그보다 가까운 구멍은 겹쳐 뚫는 것일 수 있다
      if (crowded(g.holes, dia(g.tool) || (d.units === 'inch' ? 0.08 : 2))) g.why = 'twice';
      else if (g.holes.some((h) => h.out - h.top <= near(d) && Math.abs(h.top - g.holes[0]!.top) > near(d))) g.why = 'level';
    }
    yield* patterns();
    return plan;

    /** 636차: 이 블록의 구멍이 물러나는 높이를 적은 줄 */
    function defOf(r: Line, gs: readonly number[], l: number, t: string): TourDef | null {
      if (kind === 'g') {
        const own = gs.some((g) => g === 98 || g === 99);
        const cycle = gs.some((g) => g === 73 || g === 74 || g === 76 || (g > 80 && g < 90));
        if (gs.includes(80)) def = null;
        if (cycle) def = defAt(l, () => ({ at: l, from: 0, end: 0, text: '' }));
        if (own || cycle) modes.push({ step: modes.length, own, def: cycle ? def : null });
        if (def && own && !cycle) def.why ??= 'own';
        return def;
      }
      if (kind === 'h') {
        if (r.items[0]?.c === ':CYCL' && r.items[1]?.c === ':DEF') {
          const text = (q: number): string => sourceLine(source, q);
          const e = q204Of(text, l, heiEnd(text, l, source.lineCount));
          if (e !== undefined) def = defAt(l, () => e);
        }
        if (def && r.items[0]?.c === ':CYCL' && r.items[2]?.c === ':PAT' && !def.pats.includes(l)) def.pats.push(l);
        return def;
      }
      const call = r.items.some((w) => /^:CYCLE8/.test(w.c));
      if (r.items.some((w) => w.c === ':MCALL')) return (def = call ? defAt(l, () => rtpOf(t)) : null);
      if (!call) return def;
      eachLine.add(l);
      return defAt(l, () => rtpOf(t));
    }
    /** 뚫고 나온 높이와 그 뒤의 길을 보고, 낮출 수 없는 줄을 가린다 */
    function* levels(): Generator<void> {
      plan.exits = exitsOf(m, holes!, near(d), (i) => end(stepAt(i)));
      yield;
      for (const x of plan.defs) for (const q of x.holes) if (plan.exits[q]!.go === 'bad' && stated(q)) plan.exits[q]!.go = 'free';
      for (const x of plan.defs) {
        if (!x.holes.length) continue;
        [x.tool, x.cycle] = [m.tool[holes!.move[x.holes[0]!]!]!, holes!.cycle[x.holes[0]!]!];
        const l = x.holes.map((q) => plan.exits[q]!);
        if (l.some((e) => Math.abs(e.top - l[0]!.top) > near(d))) x.why ??= 'level';
        if (l.some((e) => e.go === 'bad' && e.out - e.top > near(d))) x.why ??= 'tail';
        if (x.pats.length) {
          // 부를 때의 높이로 오갔나(그보다 낮게 오갔으면 Q345=1이 이미 켜져 있다)
          const calls = new Set(x.pats);
          for (const [q, e] of l.entries()) {
            const k = stepAt(holes!.move[x.holes[q]!]!);
            if (!calls.has(s.line[k]!)) continue;
            const high = m.points[s.move[k]! * 3 + 2]!;
            if (e.out < high - near(d)) continue;
            if (e.out > high + near(d) || forced()) x.why ??= 'pat';
            else x.lift = true;
          }
        }
        if (kind !== 'g') continue;
        // 뒤에서 G98을 물려받는 첫 줄
        const after = modes.slice(modes.findLastIndex((q) => q.def === x) + 1).find((q) => q.own || q.def);
        if (!after || after.own) continue;
        if (times[after.def!.line] !== 1) x.why ??= 'own';
        else x.then = after.def!.line;
      }
      // 한 부르기를 여러 사이클이 함께 쓰면(LBL) 모두 낮출 때만
      for (let go = true; go; ) {
        go = false;
        for (const x of plan.defs) if (!x.why && x.pats.some((l) => plan.defs.some((o) => o.why && o.pats.includes(l)))) [x.why, go] = ['pat', true];
      }
    }
    /** 637차: 구멍 뒤의 줄이 옆으로 가기 앞에 급속으로 Z만 적었나. 이미 그 높이라 이동이 없던 줄도, 낮게 끝나면 거기로 올라간다 */
    function stated(q: number): boolean {
      // 한 블록이 여럿을 뚫으면 그 안에서 벌써 옆으로 갔다
      if (q + 1 < holes!.count && stepAt(holes!.move[q + 1]!) === stepAt(holes!.move[q]!)) return false;
      for (let k = stepAt(holes!.move[q]!) + 1; k < s.count; k++) {
        const i = s.move[k]!;
        const items = read(sourceLine(source, s.line[k]!), kind).items;
        if (end(k) > i || items.some((w) => w.c === 'X' || w.c === 'Y')) return false;
        const z = items.find((w) => w.c === 'Z');
        if (z) return z.v !== null && !z.inc && !(i < m.count && m.modal[i]! & MODAL_INC) && (kind === 'h' ? items.some((w) => w.c === ':FMAX') : (items.find((w) => w.c === 'G' && w.v !== null && w.v < 4)?.v ?? s.motion[k]) === 0) && !items.some((w) => w.c === 'G' && w.v !== null && w.v > 3 && w.v !== 80 && w.v !== 90);
      }
      return false;
    }
    /** 프로그램이 CYCL CALL PAT의 높이를 스스로 정하나 */
    function forced(): boolean {
      for (let l = 0; l < source.lineCount; l++) if (/Q345\s*=/i.test(sourceLine(source, l))) return true;
      return false;
    }
    /** 이동 i를 낸 블록 */
    function stepAt(i: number): number {
      let [lo, hi] = [0, s.count - 1];
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (s.move[mid]! <= i) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    }
    /** 볼트 구멍 · 점 패턴처럼 한 줄이 여럿을 뚫는 줄: 풀어 적으면 얼마나 짧아지나 */
    function* patterns(): Generator<void> {
      const at = (i: number): number[] => [holes!.bottom[i * 3]!, holes!.bottom[i * 3 + 1]!, holes!.bottom[i * 3 + 2]!];
      for (const { line, from, n } of packs) {
        yield;
        const all = Array.from({ length: n }, (_, k) => at(from + k));
        const flat = (a: readonly number[], b: readonly number[]): number => gap3((q) => a[q]! - b[q]!);
        const before = from && m.tool[holes!.move[from - 1]!] === m.tool[holes!.move[from]!] ? at(from - 1) : null;
        const spots: Spots = { n, cost: (a, b) => flat(all[a]!, all[b]!), from: (a) => (before ? flat(before, all[a]!) : 0), to: () => 0 };
        const first = all.map((_, k) => k);
        const best = yield* shortOrder(spots, first);
        plan.many.push({ line, tool: m.tool[holes!.move[from]!]!, holes: n, was: lengthOfOrder(spots, first), best: Math.min(lengthOfOrder(spots, first), lengthOfOrder(spots, best)) });
      }
    }

    /** 절대로 적은 X · Y의 글을 이어 받는다 */
    function track(r: Line, gs: readonly number[], inc: boolean, t: string): void {
      const lost = r.odd || (kind === 'g' ? gs.some(LOSE_G) || r.items.some((w) => w.c === 'M' && (w.v === 98 || w.v === 97)) : kind === 's' ? gs.some((g) => LOSE_G(g) || g === 53 || g === 74 || g === 75 || (g >= 110 && g <= 112) || g === 153 || g >= 500) || r.items.some((w) => w.c[0] === ':' && !/^:(?:MCALL|CYCLE8\d)$/.test(w.c)) : r.items.some((w) => /^:M9[12]$/.test(w.c)) || /^:(?:LBL|CALL|PLANE|TRANS|FUNCTION|FN)$/.test(r.items[0]?.c ?? '') || (r.items[0]?.c === ':CYCL' && r.items[1]?.c === ':DEF' && /^:(?:7|8|10|11|19|26|32)(?:\.|$)/.test(r.items[2]?.c ?? '')));
      if (lost) lx = ly = null;
      // 좌표계를 바꾸는 줄에 함께 적은 자리는 새 좌표계의 것이다
      const real = !r.odd && !(kind === 'h' ? r.items.some((w) => /^:M9[12]$/.test(w.c)) : gs.some((g) => g === 4 || g === 10 || MACHINE_G.has(g) || g === 52 || g === 92 || (kind === 's' && (g === 74 || g === 75 || g === 153))));
      for (const w of r.items) {
        if (w.c !== 'X' && w.c !== 'Y') continue;
        const text = real && !inc && w.v !== null ? valueText(t, w) : null;
        if (w.c === 'X') lx = text;
        else ly = text;
      }
      // 극좌표나 원호로 간 자리는 글로 적혀 있지 않다
      if (kind !== 'g' && r.items.some((w) => /^(?:AP|RP|I|J|CR)$/.test(w.c) || /^:(?:LP|CP|CTP|RND|CHF)/.test(w.c))) lx = ly = null;
    }

    /** 사슬이 블록 k에서 끊긴 뒤, 마지막 구멍의 자리에 기대는 줄이 있는가 */
    function after(k0: number): Pick<Chain, 'free' | 'exit'> {
      const last = plan.groups[plan.groups.length - 1]!;
      const no = { free: false, exit: null };
      const ends = (i: number): number[] => [m.points[i * 3]!, m.points[i * 3 + 1]!, m.points[i * 3 + 2]!];
      const vary = last.extra.some((c) => new Set(last.holes.map((h) => h.more.get(c))).size > 1);
      let first = true;
      for (let k = k0; k < s.count; k++) {
        const t = sourceLine(source, s.line[k]!);
        const r = read(t, kind);
        if (!r.items.length && !r.odd) continue;
        if (r.skip || r.odd || s.depth[k]) return no;
        const gs = r.items.flatMap((w) => (w.c === 'G' && w.v !== null ? [w.v] : []));
        // 줄마다 다른 Z · R · F · Q를 적었으면 마지막 값이 남는다: 사이클을 끄고 F를 다시 적기 전에는 모른다
        if (vary && ((first && !gs.includes(80)) || last.extra.includes('F'))) return no;
        first = false;
        if (r.items.some((w) => (w.c === 'M' && (w.v === 30 || w.v === 2)) || /^:M(?:30|2|02)$/.test(w.c) || (kind === 'h' && w.c === ':END'))) return { free: rapid(k), exit: null };
        if (s.flags[k]! & (STEP_CTRL | STEP_SET | STEP_CALL | STEP_LOOP | STEP_BACK)) return no;
        if (s.holes.has(k)) return no;
        const machine = kind === 'h' ? r.items.some((w) => /^:M9[12]$/.test(w.c)) : gs.some((g) => MACHINE_G.has(g) || (kind === 's' && (g === 153 || g === 74 || g === 75))) || r.items.some((w) => w.c === ':SUPA');
        if (kind === 'g' ? !gs.every(CALM_G) : kind === 's' ? !gs.every((g) => CODES_S(g) || g === 74 || g === 75) : false) return no;
        const known = (w: Item): boolean =>
          kind === 'h'
            ? /^:(?:L|R0|FMAX|TOOL|CALL|DEF|CYCL|STOP|M\d+|Z|S\d.*|F\d.*|D[LR].*|".*"|\d.*|Q\d+=.*)$/.test(w.c) || /^[XYZ]$/.test(w.c)
            : /^[GMSFTNDHZXYLRQPOE]$/.test(w.c) || (kind === 's' && (w.c === ':MCALL' || w.c === ':SUPA'));
        if (!r.items.every(known) || (kind === 'g' && r.items.some((w) => w.c === 'M' && (w.v === 98 || w.v === 97 || w.v === 99 || w.v === 198)))) return no;
        if (kind === 's' && r.items.some((w) => (w.c === 'L' || w.c === 'P' || w.c === 'R') && !gs.length)) return no;
        const inc = kind === 'h' ? r.items.some((w) => w.inc) : s.flags[k]! & STEP_INC ? !gs.includes(90) : gs.includes(91);
        const [x, y] = ['X', 'Y'].map((c) => r.items.some((w) => w.c === c));
        const [a, b] = [s.move[k]!, end(k)];
        if (machine) {
          if (x && y) return { free: true, exit: null };
          continue;
        }
        if (x || y) {
          if (!x || !y || inc || b <= a || m.kind[a] !== MOVE_RAPID) return b <= a && x && y && !inc ? { free: true, exit: null } : no;
          return { free: true, exit: flatOf(ends(a + 1)) };
        }
        // 자리를 적지 않은 줄: 위로 물러나는 급속만
        for (let i = a; i < b; i++) if (m.kind[i] !== MOVE_RAPID || heightOf(ends(i + 1)) < heightOf(ends(i)) - near(d)) return no;
      }
      return { free: true, exit: null };
    }
    function basis(): [number[], number[], number[]] {
      const h = plan.groups[plan.groups.length - 1]!.holes[0]!.hole;
      const [top, bottom] = [0, 1].map((e) => [0, 1, 2].map((q) => (e ? holes!.bottom : holes!.top)[h * 3 + q]!)) as [number[], number[]];
      const deep = gap3((q) => top[q]! - bottom[q]!);
      const w = deep > 0 ? top.map((x, q) => (x - bottom[q]!) / deep) : [0, 0, 1];
      const u = Math.abs(w[2]!) > 1 - 1e-12 ? [1, 0, 0] : unit([w[2]!, 0, -w[0]!], [0, 1, 0]);
      return [u, [w[1]! * u[2]! - w[2]! * u[1]!, w[2]! * u[0]! - w[0]! * u[2]!, w[0]! * u[1]! - w[1]! * u[0]!], w];
    }
    function flatOf(p: readonly number[]): [number, number] {
      const [u, v] = basis();
      return [gapDot(p, u), gapDot(p, v)];
    }
    function heightOf(p: readonly number[]): number {
      return gapDot(p, basis()[2]);
    }
  } catch (e) {
    if (e instanceof Stop) return { ok: false, whys: [e.why] };
    throw e;
  }
}
const gapDot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const unit = (v: number[], or: number[]): number[] => {
  const l = Math.hypot(v[0]!, v[1]!, v[2]!);
  return l > 1e-9 ? v.map((x) => x / l) : or;
};
/** 같은 높이나 같은 자리로 보는 거리 */
const near = (d: Pick<UnfoldDoc, 'units'>): number => (d.units === 'inch' ? 4e-5 : 1e-3);
const valueText = (t: string, w: Item): string => t.slice(w.from, w.end).replace(/\s+/g, '');
/** 공구가 앞의 구멍에 겹쳐 드는 자리가 있는가(칸으로 나눠 이웃만 본다) */
function crowded(holes: readonly Hole[], dia: number): boolean {
  const far = Math.max(1e-6, dia * 0.999);
  const cells = new Map<string, Hole[]>();
  for (const h of holes) {
    const [i, j] = [Math.floor(h.u / far), Math.floor(h.v / far)];
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const o of cells.get(`${a} ${b}`) ?? []) if (Math.hypot(o.u - h.u, o.v - h.v) < far) return true;
    const key = `${i} ${j}`;
    const had = cells.get(key);
    if (had) had.push(h);
    else cells.set(key, [h]);
  }
  return false;
}

// ───────────────────────── 차례 정하고 짓기 ─────────────────────────

export interface TourAsk {
  order: boolean;
  /** 다음 구멍까지 R점 높이로 */
  low: boolean;
  /** 묶음의 처음과 마지막 자리는 그대로 */
  ends: boolean;
  off: ReadonlySet<number>;
  /** 소재의 크기를 안다(어림이 아니다) */
  known: boolean;
  /** 닿은 짝(구멍 번호 둘, pairKey) → high = R점 높이로 지나지 않는다, never = 잇달아 가지 않는다 */
  blocked: ReadonlyMap<string, 'high' | 'never'>;
}
export const pairKey = (a: number, b: number): string => (a < b ? `${a} ${b}` : `${b} ${a}`);
/** 새 글에서 k번째 자리에 온 구멍 */
interface TourSpot {
  /** 그 줄에서 구멍을 낸 블록 */
  step: number;
  at: number;
  /** 거기 오는 구멍과 그 구멍의 처음 블록 */
  hole: number;
  from: number;
  /** 다음 구멍까지 R점 높이로 간다(처음에는 아니었다). 636차: 높이를 적은 줄을 고쳤으면 마지막 구멍도 */
  low: boolean;
  /** 앞에 뚫는 구멍(사슬의 처음이면 -1) */
  before: number;
  group: number;
}
export interface TourMade {
  bytes: Uint8Array<ArrayBuffer>;
  /** 구멍을 낸 블록 → 거기 오는 구멍 */
  spots: Map<number, TourSpot>;
  /** 바뀐 줄 */
  lines: number[];
  /** 묶음마다: 차례를 바꾸지 않은 까닭(바꿨으면 null), 구멍 사이로 간 길의 처음과 뒤, 높이를 낮춘 짝의 수 */
  groups: { id: number; why: TourKeep | null; was: number; now: number; low: number }[];
  /** 636차: 새 차례에서 그 구멍의 자리에 온 구멍(바뀌지 않았으면 없다) */
  came: Map<number, number>;
  /** 637차: 더한 줄이 있으면 새 파일의 줄 → 처음 줄(더한 줄은 -1), 앞뒤로 줄을 더한 처음 줄들, 더한 줄을 뺀 글 */
  added: { from: Int32Array; at: number[]; plain: Uint8Array } | null;
  /** 물러나는 높이를 낮춘 구멍(처음 번호)과, 줄마다 낮춘 짝의 수(낮추지 않았으면 까닭) */
  flat: Set<number>;
  defs: { def: TourDef; low: number; why: LowKeep | null }[];
}

const dist = (a: Pick<Hole, 'u' | 'v'>, b: Pick<Hole, 'u' | 'v'>): number => Math.hypot(a.u - b.u, a.v - b.v);

export function* makeTour(d: TourDoc, bytes: Uint8Array, plan: TourPlan, ask: TourAsk): Generator<void, { ok: true; made: TourMade } | { ok: false; whys: Why[] }> {
  const { source } = d;
  const s = d.steps!;
  const kind = kindOf(d);
  const least = near(d);
  const texts = new Map<number, string>();
  const spots: TourMade['spots'] = new Map();
  const groups: TourMade['groups'] = [];
  let changes = 0;
  /** 닿아서 잇달아 갈 수 없는 짝이 있는 묶음 */
  const walls = new Set<number>();
  if (ask.blocked.size) for (const g of plan.groups) for (const h of g.holes) for (const [key, v] of ask.blocked) if (v === 'never' && key.split(' ').includes(String(h.hole))) walls.add(g.id);
  const spaced = spacing(plan, (l) => sourceLine(source, l), s, kind);
  const flat: TourMade['flat'] = new Set();
  const defs: TourMade['defs'] = [];
  const around = new Set<number>();
  const slotHole = new Map<number, number>();
  for (const c of plan.chains) {
    yield;
    const reason = (g: TourGroup): TourKeep | null => (ask.off.has(g.id) ? 'off' : !ask.order ? 'off' : (g.why ?? (g.holes.length < 2 ? 'short' : !ask.known && g.holes.some((h) => h.out - h.top <= least) ? 'low' : null)));
    // ── 묶음마다 처음과 마지막에 놓을 수 있는 구멍 ──
    const sets = c.groups.map((g, k) => {
      const why = reason(g);
      const next = c.groups[k + 1];
      const head = next?.holes[0];
      const vary = g.extra.some((e) => new Set(g.holes.map((h) => h.more.get(e))).size > 1);
      // 다음 묶음의 첫 줄이 이 끝의 자리에 기대거나, 줄마다 다른 값을 물려받으면 마지막은 그대로 둔다
      const loose = next ? !(next.inc !== g.inc || (!head!.full && (head!.at < 0 || head!.x === null || head!.y === null)) || (vary && !g.extra.every((e) => head!.more.has(e)))) : c.free;
      return { g, why, first: why !== null || g.pinned || ask.ends, last: why !== null || ask.ends || !loose };
    });
    const cost = (a: Hole, b: Hole): number => (ask.blocked.get(pairKey(a.hole, b.hole)) === 'never' ? WALL : dist(a, b));
    const start = { u: c.from[0], v: c.from[1] };
    const exit = c.exit && { u: c.exit[0], v: c.exit[1] };
    const orders = yield* arrange(sets, cost, (h) => dist(start, h), (h) => (exit ? dist(h, exit) : 0));
    const whole = (list: readonly (readonly Hole[])[], by: typeof cost): number => {
      const all = list.flat();
      return lengthOfOrder({ n: all.length, cost: (a, b) => by(all[a]!, all[b]!), from: (a) => dist(start, all[a]!), to: (a) => (exit ? dist(all[a]!, exit) : 0) }, all.map((_, k) => k));
    };
    const first = c.groups.map((g) => g.holes);
    const used = whole(first, dist) - whole(orders, cost) > least ? orders : first;

    // ── 줄마다 ──
    const line = used.flat();
    const slots = first.flat();
    let [px, py] = [c.px, c.py];
    let [ix, iy] = [0, 0];
    let state: number = c.groups[0]!.ret;
    let begin = 0;
    for (const [k, g] of c.groups.entries()) {
      const { why } = sets[k]!;
      const same = used[k]!.every((h, q) => h === g.holes[q]);
      const row = { id: g.id, why: why ?? (same ? (walls.has(g.id) ? 'touch' : 'short') : null), was: 0, now: 0, low: 0 };
      if (!c.groups[k - 1]?.inc) [ix, iy] = [0, 0];
      for (let q = 0; q < g.holes.length; q++) {
        const n = begin + q;
        const [slot, h] = [slots[n]!, line[n]!];
        const [next, back] = [line[n + 1], line[n - 1]];
        row.was += n ? dist(slots[n - 1]!, slot) : dist(start, slot);
        row.now += n ? dist(back!, h) : dist(start, h);
        const low = ask.low && ask.known && (g.ret === 98 ? !g.def?.loose : g.each) && !ask.off.has(g.id) && g.why !== 'back' && !!next && h.out - h.top > least && next.top <= h.top + least && !ask.blocked.has(pairKey(h.hole, next.hole));
        if (low) row.low++;
        slotHole.set(slot.hole, h.hole);
        spots.set(slot.step, { step: slot.step, at: slot.at < 0 ? slot.step : slot.at, hole: h.hole, from: h.step, low, before: back ? back.hole : -1, group: g.id });
        // ── 자리 ──
        // 그 줄의 구멍도 앞의 구멍도 처음과 같으면 손대지 않는다
        if (slot.at >= 0 && (h !== slot || back !== slots[n - 1])) {
          const l = s.line[slot.at]!;
          const src = sourceLine(source, l);
          texts.set(l, g.inc ? place(src, slot, h, step(g, h.dx - ix), step(g, h.dy - iy), Math.abs(h.dx - ix) > 1e-9, Math.abs(h.dy - iy) > 1e-9, true) : place(src, slot, h, h.x!, h.y!, !sameValue(px, h.x), !sameValue(py, h.y), false));
        }
        if (g.inc) [ix, iy, px, py] = [h.dx, h.dy, null, null];
        else [px, py] = [h.x, h.y];
        // ── 물러나는 높이 ──
        if (kind === 'g') {
          const l = s.line[slot.step]!;
          const src = texts.get(l) ?? sourceLine(source, l);
          const want = low ? 99 : g.ret;
          const words = readRow(src).words;
          const own = words.filter((w) => w.c === 'G' && (w.v === 98 || w.v === 99));
          if (own.length) {
            const w = own[own.length - 1]!;
            if (w.v !== want) texts.set(l, `${src.slice(0, w.from)}${want}${src.slice(w.end)}`);
          } else if (state !== want) {
            const at = words.find((w) => w.c !== 'N')!.at;
            texts.set(l, `${src.slice(0, at)}G${want}${spaced}${src.slice(at)}`);
          }
          state = want;
        } else if (low) {
          // 자리마다 부르는 CYCLE8x: 그 줄의 RTP만
          const l = s.line[slot.step]!;
          const src = texts.get(l) ?? sourceLine(source, l);
          const e = rtpOf(src);
          if (!e) {
            row.low--;
            spots.get(slot.step)!.low = false;
          } else texts.set(l, `${src.slice(0, e.from)}${e.text}${src.slice(e.end)}`);
        }
      }
      begin += g.holes.length;
      changes += +!same + row.low;
      groups.push(row);
    }
    if (exit) {
      const tail = groups[groups.length - 1]!;
      tail.was += dist(slots[slots.length - 1]!, exit);
      tail.now += dist(line[line.length - 1]!, exit);
    }
  }
  if (ask.low && ask.known) levels();
  const lines: number[] = [];
  const pieces: Piece[] = [];
  for (let l = 0; l < source.lineCount; l++) {
    if (l % STEP === STEP - 1) yield;
    const t = texts.get(l);
    const last = pieces[pieces.length - 1];
    if (t !== undefined && t !== sourceLine(source, l)) {
      pieces.push({ text: t, from: l });
      lines.push(l);
    } else if (last && 'n' in last && last.at + last.n === l) last.n++;
    else pieces.push({ at: l, n: 1 });
  }
  if (!changes || !(lines.length + around.size)) return { ok: false, whys: [{ text: NO_GAIN, line: -1 }, ...defs.flatMap((x) => (x.why ? [{ text: lowText(x.why), line: x.def.line }] : []))] };
  const plain = editedBytes(editBase(bytes), pieces).bytes;
  const made = { spots, lines, groups, came: slotHole, flat, defs };
  if (!around.size) return { ok: true, made: { ...made, bytes: plain, added: null } };
  const all: Out[] = [];
  const textOf = (l: number): string => sourceLine(source, l);
  for (let l = 0; l < source.lineCount; l++) {
    if (l % STEP === STEP - 1) yield;
    const own = around.has(l);
    if (own) all.push({ from: l, text: AROUND[0], slack: -1 });
    const t = texts.get(l);
    all.push({ from: l, text: t !== undefined && t !== textOf(l) ? t : null, slack: 0 });
    if (own) all.push({ from: l, text: AROUND[1], slack: -1 });
  }
  if (/^\s*\d+(?:\s|$)/.test(textOf(0))) renumbered(all, textOf);
  const whole = yield* pack(bytes, all, { digits: 0, loose: 0, notes: [], counts: { calls: 0, values: 0, holes: 0, arcs: 0, segments: 0, frames: 0 } });
  return { ok: true, made: { ...made, lines: [...new Set([...lines, ...around])].sort((a, b) => a - b), bytes: whole.bytes, added: { from: Int32Array.from(all, (x) => (x.slack < 0 ? -1 : x.from)), at: [...around], plain } } };

  /** 636차: 사이클의 값 하나가 모든 구멍의 것인 줄. 구멍마다 고를 수 있는 묶음은 위에서 이미 낮췄다 */
  function levels(): void {
    const now = (h: number): number => slotHole.get(h) ?? h;
    /** 닿은 짝 */
    const barred = (h: number): boolean => ask.blocked.has(pairKey(now(h), now(h + 1)));
    const own = new Map(plan.groups.flatMap((g) => g.holes.map((h) => [h.hole, g] as const)));
    for (const def of plan.defs) {
      const mine = def.holes;
      if (!mine.length || own.get(mine[0]!)?.each || (kind === 'g' && !def.loose)) continue;
      const pairs = mine.filter((h) => plan.exits[h]!.go === 'next' && plan.exits[h]!.out - plan.exits[h]!.top > least);
      if (!pairs.length) continue;
      const off = mine.some((h) => own.has(h) && ask.off.has(own.get(h)!.id));
      const why = def.why ?? (pairs.some(barred) ? 'hit' : null);
      defs.push({ def, low: why || off ? 0 : pairs.length, why });
      if (why || off) continue;
      changes += pairs.length;
      const src = texts.get(def.at) ?? sourceLine(source, def.at);
      if (kind !== 'g') {
        const e = kind === 's' ? rtpOf(src)! : def;
        texts.set(def.at, `${src.slice(0, e.from)}${e.text}${src.slice(e.end)}`);
      } else {
        retract(def.line, 99);
        if (def.then >= 0) retract(def.then, 98);
      }
      if (def.lift) for (const l of def.pats) around.add(l);
      for (const h of mine) {
        flat.add(now(h));
        const g = own.get(h);
        if (g && pairs.includes(h)) groups.find((x) => x.id === g.id)!.low++;
      }
      for (const x of spots.values()) if (flat.has(x.hole)) x.low = true;
    }
  }
  /** G98 · G99를 적거나 바꾼다. 이미 적힌 G98 앞에서는 그대로 둔다 */
  function retract(l: number, want: 98 | 99): void {
    const src = texts.get(l) ?? sourceLine(source, l);
    const { words } = readRow(src);
    const own = words.findLast((w) => w.c === 'G' && (w.v === 98 || w.v === 99));
    if (own && want === 98) return;
    if (own) texts.set(l, `${src.slice(0, own.from)}${want}${src.slice(own.end)}`);
    else {
      const at = words.find((w) => w.c !== 'N')!.at;
      texts.set(l, `${src.slice(0, at)}G${want}${spaced}${src.slice(at)}`);
    }
  }

  /** 증분 하나: 묶음에 소수점이 있으면 소수점을 붙인다 */
  function step(g: TourGroup, v: number): string {
    const dotted = g.holes.some((h) => h.at >= 0 && read(sourceLine(source, s.line[h.at]!), kind).items.some((w) => (w.c === 'X' || w.c === 'Y') && /[.,]/.test(sourceLine(source, s.line[h.at]!).slice(w.from, w.end))));
    const t = writeNum(v, dotted ? '0.' : '0', 6, kind !== 'g' || !dotted);
    return kind === 'h' && v >= 0 ? `+${t}` : t;
  }
  /** 줄에 자리와 함께 옮기는 값과 주석을 적는다. needX · needY = 앞의 구멍과 달라 꼭 적어야 한다 */
  function place(src: string, slot: Hole, h: Hole, x: string, y: string, needX: boolean, needY: boolean, inc: boolean): string {
    const r = read(src, kind);
    const cuts: { at: number; end: number; text: string }[] = [];
    const [wx, wy] = ['X', 'Y'].map((c) => r.items.find((w) => w.c === c));
    const lower = (w: Item): boolean => /[a-z]/.test(src[w.at]!);
    const gap = r.items.length < 2 ? spaced : r.items.some((w, k) => k > 0 && w.at > r.items[k - 1]!.end) ? ' ' : '';
    const name = (c: string, w: Item): string => `${inc && kind === 'h' ? 'I' : ''}${lower(w) ? c.toLowerCase() : c}`;
    if (wx) cuts.push({ at: wx.from, end: wx.end, text: x });
    if (wy) cuts.push({ at: wy.from, end: wy.end, text: y });
    if (!wx && needX) cuts.push({ at: wy!.at, end: wy!.at, text: `${name('X', wy!)}${x}${gap}` });
    if (!wy && needY) cuts.push({ at: wx!.end, end: wx!.end, text: `${gap}${name('Y', wx!)}${y}` });
    for (const [c, v] of h.more) {
      const w = r.items.find((q) => q.c === c);
      if (w && plan.groups[h.group]!.extra.includes(c)) cuts.push({ at: w.from, end: w.end, text: v });
    }
    // 증분은 글을 새로 셈하므로, 같은 값이면 처음 글자 그대로 둔다
    const real = cuts.filter((q) => q.at === q.end || (src.slice(q.at, q.end).replace(/\s+/g, '') !== q.text && !(inc && Number(src.slice(q.at, q.end).replace(/\s+/g, '').replace(',', '.')) === Number(q.text))));
    let out = src;
    for (const q of real.sort((a, b) => b.at - a.at || b.end - a.end)) out = out.slice(0, q.at) + q.text + out.slice(q.end);
    if (slot.note !== h.note) {
      const cut = read(out, kind).note;
      out = `${out.slice(0, cut).trimEnd()}${h.note ? ` ${h.note}` : ''}`;
    }
    return out;
  }
}
/** 낱말 사이를 띄어 적는 프로그램인가 */
function spacing(plan: TourPlan, text: (line: number) => string, s: { line: ArrayLike<number> }, kind: Kind): string {
  let n = 0;
  for (const g of plan.groups)
    for (const h of g.holes) {
      const { items } = read(text(s.line[h.step]!), kind);
      if (items.length > 1) n += items[1]!.at > items[0]!.end ? 1 : -1;
    }
  return n >= 0 ? ' ' : '';
}
const sameValue = (a: string | null, b: string | null): boolean => a !== null && b !== null && Number(a.replace(',', '.')) === Number(b.replace(',', '.')) && /[.,]/.test(a) === /[.,]/.test(b);

/** 사슬의 묶음마다 차례. 묶음이 모두 작으면 이어지는 길까지 가장 짧고, 큰 묶음이 있으면 앞에서부터 하나씩 정한다 */
function* arrange(sets: readonly { g: TourGroup; first: boolean; last: boolean; why: TourKeep | null }[], cost: (a: Hole, b: Hole) => number, from: (h: Hole) => number, to: (h: Hole) => number): Generator<void, Hole[][]> {
  const tables: { holes: Hole[]; heads: number[]; tails: number[]; long(a: number, b: number): number; pick(a: number, b: number): number[] }[] = [];
  const ends = ({ g, first, last }: (typeof sets)[number]): [number[], number[]] => {
    const all = g.holes.map((_, k) => k);
    return [first ? [0] : all, last ? [all.length - 1] : all];
  };
  const stay = (g: TourGroup): (typeof tables)[number] => {
    const all = g.holes.map((_, k) => k);
    const sum = all.reduce((n, k) => (k ? n + dist(g.holes[k - 1]!, g.holes[k]!) : 0), 0);
    return { holes: g.holes, heads: [0], tails: [all.length - 1], long: () => sum, pick: () => all };
  };
  const small = sets.every((x) => x.why !== null || x.g.holes.length <= SMALL);
  if (small) {
    for (const x of sets) {
      if (x.why !== null || x.g.holes.length < 2) {
        tables.push(stay(x.g));
        continue;
      }
      const [heads, tails] = ends(x);
      const { holes } = x.g;
      const e = yield* everyEnd({ n: holes.length, cost: (a, b) => cost(holes[a]!, holes[b]!) });
      tables.push({ holes, heads, tails, ...e });
    }
    // 묶음의 마지막 자리마다 여기까지의 가장 짧은 길
    let best: number[] = [];
    const back: [head: number, tail: number][][] = [];
    tables.forEach((t, k) => {
      const mine = t.holes.map(() => Infinity);
      const how: [number, number][] = [];
      for (const a of t.heads) {
        let [came, by] = [k ? Infinity : from(t.holes[a]!), -1];
        if (k) {
          const p = tables[k - 1]!;
          for (const b of p.tails) {
            const v = best[b]! + cost(p.holes[b]!, t.holes[a]!);
            if (v < came) [came, by] = [v, b];
          }
        }
        for (const b of t.tails) {
          if (a === b && t.holes.length > 1) continue;
          const v = came + t.long(a, b);
          if (v < mine[b]! - 1e-9) [mine[b], how[b]] = [v, [a, by]];
        }
      }
      best = mine;
      back.push(how);
    });
    const out: Hole[][] = [];
    let tail = -1;
    // 길이가 같으면(거꾸로 돈 길) 처음의 끝을 지킨다
    const end = tables[tables.length - 1]!;
    for (const b of [...end.tails].reverse()) if (tail < 0 || best[b]! + to(end.holes[b]!) < best[tail]! + to(end.holes[tail]!) - 1e-9) tail = b;
    if (!back[tables.length - 1]![tail]) return sets.map((x) => x.g.holes);
    for (let k = tables.length - 1; k >= 0; k--) {
      const [head, was] = back[k]![tail]!;
      const t = tables[k]!;
      out.unshift((t.holes.length > 1 ? t.pick(head, tail) : [0]).map((q) => t.holes[q]!));
      tail = was;
    }
    return out;
  }
  const out: Hole[][] = [];
  for (const [k, x] of sets.entries()) {
    const { holes } = x.g;
    if (x.why !== null || holes.length < 2) {
      out.push(holes);
      continue;
    }
    const n = holes.length;
    const back = out[k - 1]?.at(-1);
    const next = sets[k + 1];
    const goals = next ? (next.first ? [next.g.holes[0]!] : next.g.holes) : null;
    const s: Spots = {
      n,
      cost: (a, b) => cost(holes[a]!, holes[b]!),
      from: (a) => (x.first && a ? WALL : back ? cost(back, holes[a]!) : from(holes[a]!)),
      to: (a) => (x.last && a !== n - 1 ? WALL : goals ? goals.reduce((v, h) => Math.min(v, cost(holes[a]!, h)), Infinity) : to(holes[a]!)),
    };
    const first = holes.map((_, q) => q);
    if (n <= SMALL) {
      const e = yield* everyEnd(s);
      let [best, v] = [first, lengthOfOrder(s, first)];
      for (const a of first)
        for (const b of first) {
          if (a === b) continue;
          const w = s.from(a) + e.long(a, b) + s.to(b);
          if (w < v - 1e-9) [best, v] = [e.pick(a, b), w];
        }
      out.push(best.map((q) => holes[q]!));
    } else out.push((yield* shortOrder(s, first)).map((q) => holes[q]!));
  }
  return out;
}

// ───────────────────────── 다시 읽어 견주기 ─────────────────────────

type TourSame = { holes: number; moves: number } | (Why & { what: string; more?: string });
/** 637차: 다시 읽은 새 파일에서 더한 줄을 뺀 것. 줄과 블록의 번호가 처음 파일과 맞는다. 더한 줄이 움직였으면 그대로 둔다(견주기가 거절한다) */
export function folded(now: TourDoc, { added }: Pick<TourMade, 'added'>): TourDoc {
  const s = now.steps;
  if (!added || !s) return now;
  const { from } = added;
  const old = (l: number): number => from[l] ?? -1;
  const keep: number[] = [];
  for (let k = 0; k < s.count; k++) {
    if (old(s.line[k]!) >= 0) keep.push(k);
    else if (s.move[k] !== (k + 1 < s.count ? s.move[k + 1]! : now.moves.count)) return now;
  }
  const codes: number[] = [];
  for (let i = 0; i < s.codes.length; i += 2) if (old(s.codes[i]!) >= 0) codes.push(old(s.codes[i]!), s.codes[i + 1]!);
  return {
    ...now,
    source: makeSource(added.plain),
    warnItems: now.warnItems.flatMap((x) => (x.line >= 0 && old(x.line) < 0 ? [] : [{ ...x, line: x.line < 0 ? x.line : old(x.line) }])),
    steps: { ...s, count: keep.length, line: Uint32Array.from(keep, (k) => old(s.line[k]!)), depth: Uint8Array.from(keep, (k) => s.depth[k]!), move: Uint32Array.from(keep, (k) => s.move[k]!), codes: Uint32Array.from(codes) },
  };
}
export function* sameHoles(first: TourDoc, again: TourDoc, made: Pick<TourMade, 'spots' | 'flat' | 'defs' | 'added'>): Generator<void, TourSame> {
  const now = folded(again, made);
  const [m, w] = [first.moves, now.moves];
  const [s, z] = [first.steps!, now.steps!];
  const bad = (what: string, k: number, text = DIFFERS): Why & { what: string } => ({ text, what, line: s.count ? s.line[Math.min(s.count - 1, k)]! : -1 });
  const known = new Set(first.warnItems.map((x) => bareText(x.text)));
  for (const x of now.warnItems) if (!known.has(bareText(x.text))) return { text: WARNED, more: x.text, what: '경고', line: x.line };
  if (s.count !== z.count || now.source.lineCount !== first.source.lineCount) return bad('줄', 0);
  const [ha, hb] = [first.holes!, now.holes];
  if (!hb || ha.count !== hb.count) return bad('구멍의 수', 0, NOT_SAME);
  const tol = first.units === 'inch' ? 4e-6 : 1e-4;
  const point = (l: Float64Array, i: number): number[] => [l[i * 3]!, l[i * 3 + 1]!, l[i * 3 + 2]!];
  const same = (a: readonly number[], b: readonly number[]): boolean => gap3((q) => a[q]! - b[q]!) <= tol;
  const to = (d: TourDoc, k: number): number => (k + 1 < d.steps!.count ? d.steps!.move[k + 1]! : d.moves.count);
  /** 자리를 적은 줄이 따로면 그 블록 → 구멍을 내는 블록 */
  const places = new Map<number, TourSpot>();
  for (const x of made.spots.values()) if (x.at !== x.step) places.set(x.at, x);
  const holeAt = new Map<number, number>();
  for (let k = 0, h = 0; k < s.count; k++) for (; h < ha.count && ha.move[h]! < to(first, k); h++) if (!holeAt.has(k)) holeAt.set(k, h);
  /** 지금 있는 자리가 처음보다 얼마나 떨어졌나 */
  let off = [0, 0, 0];
  const still = (): boolean => gap3((q) => off[q]!) <= tol;
  const status = (i: number, j: number, loose = 0): boolean => m.kind[i] === w.kind[j] && m.tool[i] === w.tool[j] && Math.abs(m.spindle[i]! - w.spindle[j]!) <= 0.5 && m.wcs[i] === w.wcs[j] && m.hNum[i] === w.hNum[j] && m.dNum[i] === w.dNum[j] && m.modal[i] === w.modal[j] && (m.flags[i]! & ~loose) === (w.flags[j]! & ~loose) && (m.kind[i] === MOVE_RAPID || Math.abs(m.feed[i]! - w.feed[j]!) <= 1e-5 * Math.max(1, m.feed[i]!));
  /** 처음에도 그 줄에서 들른 높이인가(자리와 함께 높이도 적은 줄 — 그 구멍은 옮기지 않는다) */
  const leads = (k: number, i0: number, high: (p: readonly number[]) => number, v: number): boolean => {
    for (let i = s.move[k]!; i < i0; i++) if (Math.abs(high(point(m.points, i + 1)) - v) <= tol) return true;
    return false;
  };
  // 구멍 줄 말고는 글자까지 같다
  const mine = new Set<number>();
  for (const x of made.spots.values()) mine.add(s.line[x.at]!).add(s.line[x.step]!);
  for (const { def, low } of made.defs) if (low) for (const l of [def.at, def.then]) mine.add(l);
  for (let l = 0; l < first.source.lineCount; l++) {
    if (l % STEP === STEP - 1) yield;
    if (!mine.has(l) && sourceLine(first.source, l) !== sourceLine(now.source, l)) return { text: DIFFERS, what: '글', line: l };
  }
  /** 636차: 낮게 끝난 구멍에서 아직 올라가지 않았다. 처음 길의 높이 out은 새 길에서 top이다 */
  let sunk: { axis: number[]; top: number; out: number; crossed: boolean; tool: number } | null = null;
  let h = 0;
  for (let k = 0; k < s.count; k++) {
    if (k % STEP === STEP - 1) yield;
    if (s.line[k] !== z.line[k] || s.depth[k] !== z.depth[k]) return bad('차례', k);
    const [a, b, c, e] = [s.move[k]!, to(first, k), z.move[k]!, to(now, k)];
    const spot = made.spots.get(k);
    const lead = places.get(k);
    if (lead) {
      // 구멍으로 옮겨 가는 급속만
      for (let j = c; j < e; j++) if (w.kind[j] !== MOVE_RAPID) return bad('자리로 가는 길', k);
      if (e > c && !above(point(w.points, e), ha, lead.hole)) return bad('자리', k, NOT_SAME);
      if (sunk && e > c) sunk.crossed = true;
      off = pointGap(w.points, e, b);
      continue;
    }
    if (spot) {
      const own = spot.hole;
      const j0 = hb.move[h]!;
      const i0 = ha.move[own]!;
      if (j0 < c || j0 >= e) return bad('구멍의 줄', k, NOT_SAME);
      for (const q of ['top', 'bottom'] as const) if (!same(point(ha[q], own), point(hb[q], h))) return bad('구멍의 자리와 깊이', k, NOT_SAME);
      if (ha.tool[own] !== hb.tool[h] || ha.cycle[own] !== hb.cycle[h]) return bad('공구와 사이클', k, NOT_SAME);
      const [top, bottom] = [point(ha.top, own), point(ha.bottom, own)];
      const deep = gap3((q) => top[q]! - bottom[q]!);
      const axis = deep > 0 ? top.map((v, q) => (v - bottom[q]!) / deep) : [0, 0, 1];
      const high = (p: readonly number[]): number => gapDot(p, axis);
      if (sunk && (sunk.tool !== ha.tool[own] || high(top) > sunk.top + tol || sunk.axis.some((v, q) => Math.abs(v - axis[q]!) > 1e-6))) return bad('물러나는 높이', k);
      // 다가가는 길: 급속으로 구멍 위에 와서 R점까지
      const from = high(point(w.points, c));
      for (let j = c; j < j0; j++) {
        const p = point(w.points, j + 1);
        if (w.kind[j] !== MOVE_RAPID || !above(p, ha, own) || (Math.abs(high(p) - from) > tol && Math.abs(high(p) - high(top)) > tol && !leads(k, i0, high, high(p)))) return bad('다가가는 길', k);
      }
      // 뚫고 나오는 길: 처음 구멍의 것과 하나씩. 낮춘 것이면 처음 높이까지 물러나던 자리가 R점이 된다
      const end = to(first, spot.from);
      const out = high(point(m.points, end));
      const drop = (p: number[]): number[] => (spot.low && Math.abs(high(p) - out) <= tol ? p.map((v, q) => v - axis[q]! * (out - high(top))) : p);
      let j = j0;
      let at = point(w.points, j0);
      if (!same(at, point(m.points, i0))) return bad('R점', k);
      for (let i = i0; i < end; i++) {
        const p = drop(point(m.points, i + 1));
        // 낮추면 물러나는 급속의 길이가 0이 되어 사라질 수 있다
        if (spot.low && same(p, at) && (j >= e || !same(p, point(w.points, j + 1)) || !status(i, j, FLAG_MACHINE_EST | FLAG_START_EST))) continue;
        if (j >= e || !same(p, point(w.points, j + 1)) || !status(i, j, spot.low ? FLAG_MACHINE_EST | FLAG_START_EST : 0)) return bad('뚫는 길', k);
        at = p;
        j++;
      }
      if (j !== e) return bad('이동 수', k);
      const up = high(point(m.points, b));
      sunk = spot.low ? { axis, top: high(top), out: up, crossed: false, tool: ha.tool[own]! } : null;
      off = pointGap(w.points, e, b);
      h++;
      continue;
    }
    if (sunk || (h < ha.count && ha.move[h]! < b && made.flat.has(h))) {
      const said = lowered(k, a, b, c, e);
      if (said) return said;
      continue;
    }
    // ── 나머지 블록: 이동 하나하나가 같다. 마지막 구멍이 바뀐 뒤에는 다음 자리로 가기까지 옆으로만 옮겨져 있다 ──
    for (; h < ha.count && ha.move[h]! < b; h++) {
      for (const q of ['top', 'bottom'] as const) if (!same(point(ha[q], h), point(hb[q], h))) return bad('구멍의 자리와 깊이', k, NOT_SAME);
      if (ha.tool[h] !== hb.tool[h] || ha.cycle[h] !== hb.cycle[h]) return bad('공구와 사이클', k, NOT_SAME);
    }
    if (still()) {
      if (b - a !== e - c) return bad('이동 수', k);
      for (let i = a, j = c; i < b; i++, j++) {
        if (!same(point(m.points, i + 1), point(w.points, j + 1)) || !status(i, j)) return bad('이동', k);
        const [g, q] = [m.arc[i]!, w.arc[j]!];
        if (g >= 0 !== q >= 0 || (g >= 0 && (!same(point(first.arcs.center, g), point(now.arcs.center, q)) || Math.abs(first.arcs.sweep[g]! - now.arcs.sweep[q]!) > 1e-6))) return bad('원호', k);
      }
      continue;
    }
    if (e === c && b === a) continue;
    if (hasCut(m, a, b) || hasCut(w, c, e)) return bad('이동', k);
    // 새로 적은 자리면 처음과 같은 자리에서 끝나고, 아니면 떨어진 만큼 떨어진 채 오르내린다
    const gap = pointGap(w.points, e, b);
    if (gap3((q) => gap[q]!) <= tol) {
      off = [0, 0, 0];
      continue;
    }
    if (b - a !== e - c) return bad('이동 수', k);
    for (let i = a, j = c; i < b; i++, j++) {
      const go = [0, 1, 2].map((q) => w.points[j * 3 + 3 + q]! - w.points[j * 3 + q]!);
      const old = [0, 1, 2].map((q) => m.points[i * 3 + 3 + q]! - m.points[i * 3 + q]!);
      if (!status(i, j) || m.kind[i] !== MOVE_RAPID || !same(go, old) || Math.abs(gapDot(go, off)) > tol * Math.max(1, gap3((q) => off[q]!))) return bad('이동', k);
    }
  }
  if (sunk?.crossed) return bad('물러나는 높이', s.count);
  if (h !== ha.count) return bad('구멍의 수', s.count, NOT_SAME);
  const none = { subs: false, macros: false, cycles: false, arcs: 0, frames: false };
  const [ca, cb] = [codesOf(first, none), codesOf(now, none)];
  for (;;) {
    const [x, y] = [ca.next(), cb.next()];
    if (x.done && y.done) break;
    if (x.done || y.done || x.value[1] !== y.value[1] || x.value[0] !== y.value[0]) return { text: DIFFERS, what: '코드', line: x.done ? (y.value?.[0] ?? -1) : x.value[0] };
  }
  return { holes: ha.count, moves: m.count };

  /** 새 길의 점 i와 처음 길의 점 j의 차. 낮춘 높이에 있으면 처음 길도 낮춘 것으로 본다 */
  function pointGap(p: Float64Array, i: number, j: number): number[] {
    const q = sink(point(m.points, j));
    return [0, 1, 2].map((a) => p[i * 3 + a]! - q[a]!);
  }
  function sink(p: number[]): number[] {
    if (!sunk) return p;
    const { axis, top, out } = sunk;
    const up = gapDot(p, axis);
    // 637차: CYCL CALL PAT은 2차 안전 거리에 들렀다가 부른 높이로 더 올라간다. 새 길에는 둘 다 없다
    return up > top + tol && up <= out + tol ? p.map((v, q) => v - axis[q]! * (up - top)) : p;
  }
  /**
   * 636차: 낮춘 구멍이 든 블록과, 거기서 올라가기까지의 블록. 처음 길에서 나온 높이를 R점으로 바꾸고 길이가 0이 된 급속을 빼면 새 길과 하나씩 같다.
   * 낮은 채로 옆으로 간 길은 같은 공구의 다음 구멍에서만 끝난다
   */
  function lowered(k: number, a: number, b: number, c: number, e: number): (Why & { what: string }) | null {
    const flown = (l: Float64Array, i: number): number[] => [0, 1, 2].map((q) => l[i * 3 + 3 + q]! - l[i * 3 + q]!);
    let j = c;
    let at = point(w.points, c);
    const skip = (): void => {
      while (j < e && w.kind[j] === MOVE_RAPID && gap3((q) => flown(w.points, j)[q]!) <= tol) j++;
    };
    for (let i = a; i < b; i++) {
      while (h < ha.count && ha.move[h] === i) {
        const [top, bottom] = [point(ha.top, h), point(ha.bottom, h)];
        for (const q of ['top', 'bottom'] as const) if (!same(point(ha[q], h), point(hb![q], h))) return bad('구멍의 자리와 깊이', k, NOT_SAME);
        if (ha.tool[h] !== hb!.tool[h] || ha.cycle[h] !== hb!.cycle[h]) return bad('공구와 사이클', k, NOT_SAME);
        const deep = gap3((q) => top[q]! - bottom[q]!) || 1;
        const axis = top.map((v, q) => (v - bottom[q]!) / deep);
        if (sunk && (sunk.tool !== ha.tool[h] || gapDot(top, axis) > sunk.top + tol || sunk.axis.some((v, q) => Math.abs(v - axis[q]!) > 1e-6))) return bad('물러나는 높이', k);
        // 이 구멍에서 나온 높이: 같은 블록의 다음 구멍 앞까지 가장 높은 데
        let out = -Infinity;
        for (let q = i; q < b && !(h + 1 < ha.count && ha.move[h + 1] === q); q++) out = Math.max(out, gapDot(point(m.points, q + 1), axis));
        sunk = made.flat.has(h) ? { axis, top: gapDot(top, axis), out, crossed: false, tool: ha.tool[h]! } : null;
        h++;
      }
      const goal = sink(point(m.points, i + 1));
      let p = goal.map((v, q) => v + off[q]!);
      const est = !!(m.flags[i]! & FLAG_MACHINE_EST);
      if (sunk) {
        const { axis } = sunk;
        const go = p.map((v, q) => v - at[q]!);
        const rise = gapDot(go, axis);
        const side = gap3((q) => go[q]! - axis[q]! * rise);
        if (side > tol && (Math.abs(rise) > tol || est)) return bad('물러나는 높이', k);
        if (side > tol) sunk.crossed ||= Math.abs(gapDot(at, axis) - sunk.top) <= tol;
        else if (gapDot(p, axis) > sunk.top + tol || est) {
          if (sunk.crossed) return bad('물러나는 높이', k);
          sunk = null;
        }
      }
      if (m.kind[i] === MOVE_RAPID && same(p, at)) continue;
      skip();
      if (j >= e) return bad('이동 수', k);
      const q = point(w.points, j + 1);
      if (!still() && !same(p, q) && same(goal, q)) [p, off] = [goal, [0, 0, 0]];
      // 기계 쪽으로 가는 이동의 높이는 길의 맨 위에서 어림한 것이라, 길이 낮아지면 함께 달라진다
      if (!(est && w.flags[j]! & FLAG_MACHINE_EST && Math.abs(q[0]! - p[0]!) <= tol && Math.abs(q[1]! - p[1]!) <= tol) && !same(p, q)) return bad('뚫는 길', k);
      if (!status(i, j, FLAG_MACHINE_EST | FLAG_START_EST)) return bad('뚫는 길', k);
      const [g, z] = [m.arc[i]!, w.arc[j]!];
      if (g >= 0 !== z >= 0 || (g >= 0 && (!same(point(first.arcs.center, g), point(now.arcs.center, z)) || Math.abs(first.arcs.sweep[g]! - now.arcs.sweep[z]!) > 1e-6))) return bad('원호', k);
      at = q;
      j++;
    }
    skip();
    // 637차: 처음 길은 이미 그 높이에 있어 이동이 없던 줄이, 낮게 끝난 새 길에서는 올라간다
    if (sunk && !sunk.crossed && j + 1 === e && w.kind[j] === MOVE_RAPID && still() && same(point(w.points, e), point(m.points, b))) {
      sunk = null;
      j = e;
    }
    return j === e ? null : bad('이동 수', k);
  }
  function hasCut(x: TourDoc['moves'], i: number, end: number): boolean {
    for (; i < end; i++) if (x.kind[i] !== MOVE_RAPID) return true;
    return false;
  }
  /** 점 p가 그 구멍의 축 위에 있는가 */
  function above(p: readonly number[], l: NcHoles, i: number): boolean {
    const [top, bottom] = [point(l.top, i), point(l.bottom, i)];
    const deep = gap3((q) => top[q]! - bottom[q]!);
    const axis = deep > 0 ? top.map((v, q) => (v - bottom[q]!) / deep) : [0, 0, 1];
    const d = [0, 1, 2].map((q) => p[q]! - bottom[q]!);
    const t = gapDot(d, axis);
    return gap3((q) => d[q]! - axis[q]! * t) <= tol;
  }
}
/** 급속으로 간 길이. 기계 끝(G28 Z0)의 높이는 모르므로 거기서 오가는 이동은 X · Y로 간 만큼만 세고, X · Y까지 기계 끝으로 가면 세지 않는다 */
export function rapidLength(d: Pick<UnfoldDoc, 'moves'>): number {
  const { moves: m } = d;
  let [sum, lost] = [0, false];
  for (let i = 0; i < m.count; i++) {
    const go = [0, 1, 2].map((q) => m.points[i * 3 + 3 + q]! - m.points[i * 3 + q]!);
    const flat = Math.hypot(go[0]!, go[1]!);
    const f = m.flags[i]!;
    if (f & FLAG_MACHINE_EST) {
      lost ||= flat > 1e-9 && !(f & FLAG_CYCLE);
      if (!lost && m.kind[i] === MOVE_RAPID) sum += flat;
      continue;
    }
    if (m.kind[i] === MOVE_RAPID && !lost) sum += f & FLAG_START_EST ? flat : gap3((q) => go[q]!);
    lost = false;
  }
  return sum;
}
