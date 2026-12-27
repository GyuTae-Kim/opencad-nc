/**
 * 619차: 깎기 탭 · 작업 시트 · CSV의 「절삭 조건」 — 공구(가공을 나눴으면 가공)마다의 절삭 속도 · 날 하나의 이송 · 회전당 이송 · 절입 · 부피율과, 사용자가 넣은 한계를 벗어난 곳(셈은 src/sim/cond.ts).
 *
 * - 앱이 권하는 값은 없다. 한계는 이름을 붙여(재질이나 공구마다) 이 브라우저에 기억하고(m/분 · mm · 지름의 배수) 파일로 주고받는다. 공구마다 다른 한계를 고를 수 있다.
 * - 날 수는 공구 표의 칸이다. 모르면 날 하나의 이송은 비운다.
 * - 화면 · 종이 · CSV가 같은 줄(CondLine)과 같은 말을 쓴다.
 */
import { cutBads, pitchOf, type CutBad, type CutCond, type CutLimit, type CutRow, type CutWhat, type Gauge } from '../sim/cond';
import type { SimLoad } from '../sim/load';
import { formatDuration } from '../view/playback';
import { bookBar, readBook, type Book } from './book-ui';
import { lineOf as checkLine, type CheckLine } from './check-doc';
import { docLate } from './core';
import { lineAtLabel, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { fileList, joinMixed, mix, type Mixed } from './filetext';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import type { LoadCell } from './load-ui';
import { plain, saveValue } from './settings';

/** 표의 한 줄 */
interface CondLine {
  tool: number;
  down: boolean;
  /** 공구 하나가 여러 가공을 했을 때 그 가공을 부르는 말 */
  part: string;
  cut: CutRow;
  /** 부피율(단위³/분): 보통과 가장 큰 값, 그 이동 */
  rate: Gauge | null;
}
/** 공구에서 아는 것. key = 공구마다의 한계를 기억하는 이름 */
interface CondTool {
  dia: number;
  teeth: number;
  drill: boolean;
  key: string;
}
export interface CondHost {
  d: NcDoc;
  lines: CondLine[];
  lathe: boolean;
  /** 옆 방향 절입의 어림 */
  cell: number;
  name(tool: number): [string, string?];
  tool(tool: number): CondTool;
  /** 그 줄과 이동으로 */
  go(move: number): void;
  /** 여러 면에서 깎는 프로그램이면 그 이동을 깎은 면의 이름 */
  face: ((move: number) => string) | null;
}
/** 깎기 탭이 주는 칸 만들기 */
export interface CondKit {
  group(title: string, ...children: (Node | null)[]): HTMLElement;
  fields(title: string, ...children: (Node | null)[]): HTMLElement;
  /** 비울 수 있는 0보다 큰 수 칸 */
  num(v: number | null, label: string, max: number, set: (n: number | null) => void, hint?: string): HTMLInputElement;
  /** 한계를 바꿈: 탭을 다시 그린다 */
  redraw(): void;
  alive(): boolean;
  /** 휴대폰인가(파일 고르기 창이 확장자로 가리지 않게) */
  touch: boolean;
  /** 공구 표의 날 수 칸으로 */
  teeth(tool: number): void;
}

const TITLE = '절삭 조건';
const SAVE = '절삭 조건 CSV로 저장';
const TOP = 30;
const FEW = 5;
const PRINTED = 20;

// ───────────────────────── 기억하는 한계 ─────────────────────────

const KEY = 'opencad-nc.cutlimits';
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1e5 ? v : null);
const pair = (v: unknown): [number | null, number | null] => (Array.isArray(v) ? [num(v[0]), num(v[1])] : [null, null]);
const limitOf = (v: unknown): CutLimit => {
  const o = plain(v) ? v : {};
  return { vc: pair(o.vc), fz: pair(o.fz), ap: num(o.ap), ae: num(o.ae), drillVc: pair(o.drillVc), drillFn: pair(o.drillFn), turnVc: pair(o.turnVc), turnFn: pair(o.turnFn), doc: num(o.doc) };
};
/** 공구마다 고른 한계의 이름(없으면 모두 쓰는 것) */
interface Limits extends Book<CutLimit> {
  tools: Record<string, string>;
}
function read(): Limits {
  const { use, list, stored } = readBook(KEY, limitOf);
  const tools = plain(stored.tools) ? Object.fromEntries(Object.entries(stored.tools).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
  return { use, list, tools };
}
let book: Limits | null = null;
/** 다른 탭이 바꾼 한계를 다시 읽는다 */
export const CUT_LIMITS = KEY;
export function forgetLimits(): void {
  book = null;
}
const limits = (): Limits => {
  book ??= read();
  if (!book.use) {
    const use = `${uiText('기준')} 1`;
    book = { ...book, use, list: { [use]: limitOf({}) } };
  }
  return book;
};
function put(next: Partial<Limits>): void {
  const was = limits();
  book = { ...was, ...next };
  saveValue(KEY, book, was, read);
}
const nameFor = (key: string): string => {
  const { use, list, tools } = limits();
  return Object.hasOwn(tools, key) && Object.hasOwn(list, tools[key]!) ? tools[key]! : use;
};
/** 이 문서에 듣는 한계가 하나도 없나 */
const blank = (l: CutLimit, lathe: boolean): boolean => [l.drillVc, l.drillFn, ...(lathe ? [l.turnVc, l.turnFn, l.doc] : [l.vc, l.fz, l.ap, l.ae])].flat().every((v) => v === null);

// ───────────────────────── 말 ─────────────────────────

/** 유효 숫자 셋이 되는 소수 자리 */
const places = (v: number): number => Math.max(0, 2 - Math.floor(Math.log10(Math.max(v, 1e-6))));
const sig = (v: number): string => fmtNum(v, places(v));

interface Words {
  u: string;
  speed: string;
  big: string;
  vol(v: number): number;
  whole: number;
}
const words = (d: NcDoc): Words => {
  const inch = d.nc!.units === 'inch';
  return { u: inch ? 'in' : 'mm', speed: inch ? 'ft/min' : 'm/min', big: inch ? 'in³' : 'cm³', vol: (v) => (inch ? v : v / 1000), whole: inch ? 2 : 0 };
};
const WHAT: Record<CutWhat, string> = { vc: '절삭 속도', fz: '날 하나의 이송', fn: '회전당 이송', ap: '축 방향 절입', ae: '옆 방향 절입', doc: '절입' };

const spanOf = (o: CondHost, tool: number): HTMLElement => {
  const [text, named] = o.name(tool);
  return h('span', { translate: named !== undefined ? 'no' : null }, text);
};
/** 프로그램에 적는 수(천의 자리를 끊지 않는다) */
const code = (v: number, digits: number): string => fmtNum(v, digits).replaceAll(',', '');
/** 0.05초가 안 되어도 0으로 적지 않는다 */
const time = (sec: number): string => (sec < 0.05 ? `0:0${sec.toFixed(3)}` : formatDuration(sec));
/** 회전수와 이송을 프로그램의 말로 */
function wordsOf(o: CondHost, c: CutCond): string {
  const { whole } = words(o.d);
  const s = c.css ? `G96 S${code(c.css.speed, 1)}` : c.spin ? `S${code(c.spin, 0)}` : 'S ?';
  const f = o.lathe && c.rev ? code(c.rev, places(c.rev)) : c.feed ? code(c.feed, whole + (c.feed < 10 ? 2 : 0)) : c.rev ? code(c.rev, places(c.rev)) : '?';
  return `${s} F${f}`;
}
const badsOf = (o: CondHost, l: CondLine): CutBad[] => {
  const t = o.tool(l.tool);
  return cutBads(l.cut, limits().list[nameFor(t.key)]!, { ...t, down: l.down, lathe: o.lathe, inch: o.d.nc!.units === 'inch', cell: o.cell });
};

/** 공구마다의 표. at = 그 이동의 줄을 적는 마디(화면은 누르는 것, 종이는 글) */
function table(o: CondHost, at: (move: number) => Node, look: string | null, ask: ((tool: number) => Node) | null): HTMLElement {
  const { u, speed, big, vol } = words(o.d);
  const heads = o.lathe
    ? [`절삭 속도(${speed})`, `회전당 이송(${u})`, `절입(${u})`, `부피율(${big}/min)`]
    : [`절삭 속도(${speed})`, `날 하나의 이송(${u})`, `회전당 이송(${u})`, `축 방향 절입(${u})`, `옆 방향 절입(${u})`, `부피율(${big}/min)`];
  const small = (...c: (Node | string)[]): HTMLElement => h('div', { class: 'ce-note' }, ...c);
  const row = (l: CondLine): HTMLElement => {
    const { cut } = l;
    const t = o.tool(l.tool);
    const main = cut.conds[0]!;
    const bads = badsOf(o, l);
    /** 보통 값, 뚜렷이 크면 가장 큰 값과 그 줄. 한계를 벗어난 쪽을 굵게 */
    const cell = (what: CutWhat | null, g: Gauge | null, text: (v: number) => string = sig, ...more: Node[]): HTMLElement => {
      const unit = what === 'ap' || what === 'ae' ? t.dia : 1;
      const out = (v: number, low: boolean): 'b' | 'span' => (bads.some((b) => b.what === what && (b.side ? v > b.limit * unit : low)) ? 'b' : 'span');
      return h('td', { class: 'num' }, g ? h(out(g.usual, true), {}, text(g.usual)) : '—', ...(g && g.high > g.usual * 1.01 ? [small(h(out(g.high, false), {}, `최대 ${text(g.high)}`), ' ', at(g.at))] : []), ...more);
    };
    /** 조건마다 하나인 값(이송): 가장 오래 깎은 조건의 것과 가장 큰 것 */
    const each = (of: (c: CutCond) => number): Gauge | null => {
      const usual = of(main);
      const top = cut.conds.reduce((a, c) => (of(c) > of(a) ? c : a), main);
      return usual > 0 ? { usual, high: of(top), at: top.move } : null;
    };
    const chip = cut.thin && t.teeth && main.rev && cut.thin.usual < 0.97 ? [small(h('span', {}, `칩 두께 ${sig((main.rev / t.teeth) * cut.thin.usual)}`))] : [];
    // 620차: 안쪽 원호의 벽에서 날 끝이 가는 이송. 날 수를 알면 날 하나의 것으로
    const rim = cut.conds.reduce<CutCond | null>((a, c) => (c.brim && c.rev && !(a && a.brim!.times * a.rev >= c.brim.times * c.rev) ? c : a), null);
    const wall = rim ? [small(h('span', {}, `안쪽 원호의 벽에서 ${sig((rim.rev * rim.brim!.times) / (t.teeth || 1))}(${fmtNum(rim.brim!.times, 2)}배)`), ' ', at(rim.brim!.at))] : [];
    const thinner = cut.dia && cut.dia.usual < 0.99 * t.dia ? [small(h('span', {}, `닿은 지름 ${sig(cut.dia.usual)}`))] : [];
    const depth = (g: Gauge | null, what: CutWhat): HTMLElement => (!g && main.faint ? h('td', { class: 'num' }, h('span', {}, '칸보다 얇음')) : cell(what, g));
    return h(
      'tr',
      {},
      h(
        'td',
        { class: 'wrap', style: 'min-width:7.5em' },
        spanOf(o, l.tool),
        ...(l.part ? [h('div', {}, l.part)] : []),
        h('div', { translate: 'no' }, wordsOf(o, main)),
        ...(cut.conds.length > 1 ? [small(h('span', {}, `회전수와 이송의 조합 ${fmtInt(cut.conds.length)}개`))] : []),
        at(main.move),
      ),
      cell('vc', cut.vc, sig, ...thinner),
      ...(o.lathe ? [] : [t.teeth ? cell('fz', each((c) => c.rev / t.teeth), sig, ...chip, ...wall) : h('td', { class: 'num' }, '—', ...(ask ? [' ', ask(l.tool)] : []))]),
      cell('fn', each((c) => c.rev), sig, ...(t.teeth ? [] : wall)),
      depth(cut.ap, o.lathe ? 'doc' : 'ap'),
      ...(o.lathe ? [] : [l.down ? h('td', { class: 'num' }, '—') : depth(cut.ae, 'ae')]),
      cell(null, l.rate, (v) => sig(vol(v))),
    );
  };
  return h('table', { class: look, 'aria-label': '공구마다의 절삭 조건' }, h('thead', {}, h('tr', {}, h('th', {}, '번호'), ...heads.map((t) => h('th', { class: 'num' }, t)))), h('tbody', {}, ...o.lines.map(row)));
}

type Found = { line: CondLine; bad: CutBad };
/** 한계를 벗어난 곳: 많이 벗어난 것부터 */
const found = (o: CondHost): Found[] => {
  const far = ({ bad }: Found): number => (bad.side ? bad.value / bad.limit : bad.limit / bad.value);
  return o.lines.flatMap((line) => badsOf(o, line).map((bad): Found => ({ line, bad }))).sort((a, b) => far(b) - far(a) || a.bad.move - b.bad.move);
};
type Says = (Node | string)[];
/** 말의 조각들을 「 · 」로 */
const join = (l: Readonly<Says>): Node[] => l.flatMap((x, i) => [...(i ? [document.createTextNode(' · ')] : []), typeof x === 'string' ? h('span', {}, x) : x]);
const unitOf = (o: CondHost, what: CutWhat): string => (what === 'vc' ? words(o.d).speed : what === 'ap' || what === 'ae' ? 'D' : words(o.d).u);
const sideText = (o: CondHost, bad: CutBad): string => ((unit) => (bad.side ? `최대 ${sig(bad.limit)} ${unit}의 ${fmtNum(bad.value / bad.limit, 2)}배` : `최소 ${sig(bad.limit)} ${unit}의 ${fmtNum(bad.value / bad.limit, 2)}배`))(unitOf(o, bad.what));
function badSays(o: CondHost, { line, bad }: Found): Says {
  const unit = unitOf(o, bad.what);
  return [
    spanOf(o, line.tool),
    ...(o.face ? [o.face(bad.move)] : []),
    h('b', {}, h('span', {}, WHAT[bad.what]), ' ', h('span', { translate: 'no' }, `${sig(bad.value)} ${unit}`)),
    sideText(o, bad),
    h('span', { translate: 'no' }, wordsOf(o, bad.cond)),
    ...(bad.cond.sec > 0 ? [`깎은 시간 ${time(bad.cond.sec)}`] : []),
  ];
}

/** 가장 오래 깎은 조건과 다른 것들: 이송이나 회전수가 많이 다른 것부터 */
type Split = { line: CondLine; cond: CutCond; times: number };
const splits = (o: CondHost): Split[] =>
  o.lines
    .flatMap((line) => {
      const [main, ...rest] = line.cut.conds;
      const ratio = (a: number, b: number): number => (a > 0 && b > 0 ? Math.max(a / b, b / a) : 1);
      return rest.map((cond): Split => ({ line, cond, times: Math.max(ratio(cond.rev, main!.rev), ratio(cond.spin, main!.spin), ratio(cond.feed, main!.feed)) }));
    })
    .filter((s) => s.times > 1.01)
    .sort((a, b) => b.times - a.times || a.cond.move - b.cond.move);
const splitSays = (o: CondHost, { line, cond }: Split): Says => [
  spanOf(o, line.tool),
  h('b', { translate: 'no' }, wordsOf(o, cond)),
  h('span', {}, h('span', {}, '가장 오래 깎은 것은'), ' ', h('span', { translate: 'no' }, wordsOf(o, line.cut.conds[0]!))),
  `깎은 시간 ${time(cond.sec)}`,
];

/** 주속 일정이 최고 회전수에 걸려 적은 속도가 나지 않는 데: 공구와 값마다 하나 */
const held = (o: CondHost): { line: CondLine; cond: CutCond }[] => o.lines.flatMap((line) => line.cut.conds.filter((c) => c.css && c.css.low < c.css.speed * 0.99).map((cond) => ({ line, cond })));
function heldSays(o: CondHost, { line, cond }: { line: CondLine; cond: CutCond }): Says {
  const { u, speed } = words(o.d);
  const { cap, low, speed: v } = cond.css!;
  const top = cap || 10000;
  return [
    spanOf(o, line.tool),
    h('span', { translate: 'no' }, `G96 S${code(v, 1)}`),
    cap ? `지름 ${sig(((o.d.nc!.units === 'inch' ? 12 : 1000) * v) / (Math.PI * top))} ${u}보다 안쪽은 최고 회전수 ${fmtInt(cap)}에 걸림` : '최고 회전수가 없어 10,000으로 봄',
    `가장 느린 데 ${sig(low)} ${speed}`,
  ];
}

/** 탭: 공구와 회전수, 한 바퀴의 이송마다 하나 */
interface Tap {
  tool: number;
  move: number;
  spin: number;
  rev: number;
  holes: number;
  /** 공구 이름이 적은 피치(문서의 단위. 모르면 0) */
  pitch: number;
}
function tapsOf(o: CondHost): Tap[] {
  const nc = o.d.nc!;
  const by = new Map<string, Tap>();
  const log = nc.taps ?? [];
  for (let k = 0; k < log.length; k += 3) {
    const [move, spin, rev] = [log[k]!, log[k + 1]!, log[k + 2]!];
    if (move >= nc.moves.count) continue;
    const tool = nc.moves.tool[move]!;
    const key = `${tool} ${spin} ${rev.toPrecision(5)}`;
    const at = by.get(key);
    if (at) at.holes++;
    else by.set(key, { tool, move, spin, rev, holes: 1, pitch: pitchOf(nc.tools.find((t) => t.number === tool)?.name) / (nc.units === 'inch' ? 25.4 : 1) });
  }
  return [...by.values()];
}
/** 탭 홀더가 늘어나고 줄어드는 만큼은 일부러 다르게 적기도 하므로 틀렸다고 하지 않고 값과 비를 적는다 */
const tapOff = (t: Tap): number => (t.pitch && t.rev ? t.rev / t.pitch - 1 : 0);
function tapSays(o: CondHost, t: Tap): Says {
  const { u } = words(o.d);
  const off = tapOff(t);
  const far = Math.abs(off) > 0.001;
  return [
    spanOf(o, t.tool),
    t.rev ? h(far ? 'b' : 'span', {}, `한 바퀴에 ${fmtNum(t.rev, u === 'in' ? 5 : 4)} ${u}`) : '회전수나 이송을 몰라 한 바퀴의 이송을 셈하지 못함',
    ...(t.spin ? [h('span', { translate: 'no' }, `S${code(t.spin, 0)}`)] : []),
    ...(t.rev ? [!t.pitch ? '공구 이름에 피치가 없어 견주지 않음' : !far ? '공구 이름의 피치와 같음' : off > 0 ? `공구 이름의 피치 ${fmtNum(t.pitch, 4)}보다 ${fmtNum(off * 100, 1)}% 큼` : `공구 이름의 피치 ${fmtNum(t.pitch, 4)}보다 ${fmtNum(-off * 100, 1)}% 작음`] : []),
    `구멍 ${fmtInt(t.holes)}개`,
  ];
}

/** 무엇을 어떻게 셈했고 무엇을 보지 않았는지 */
function about(o: CondHost): string[] {
  const has = (l: CondLine): boolean => l.cut.conds.some((c) => c.faint);
  return o.lathe
    ? ['절삭 속도는 날 끝의 X에서 셈합니다. 주속 일정(G96)이면 적은 주속이고, 최고 회전수에 걸리는 안쪽은 그 회전수의 속도입니다. 보통 값은 깎은 시간의 가운뎃값입니다.', '나사와 도는 공구, 치수를 모르는 공구는 보지 않습니다.']
    : [
        '절삭 속도는 날이 소재에 닿은 가장 굵은 데의 지름으로 셈합니다. 볼과 불 노즈, 드릴의 끝으로 얕게 깎으면 지름이 작아 속도도 느립니다. 보통 값은 깎은 시간의 가운뎃값입니다.',
        '날 하나의 이송은 적힌 이송을 회전수와 날 수로 나눈 값입니다. 지름의 반보다 좁게 물리거나 둥근 날의 끝 가까이로 깎으면 칩은 그보다 얇습니다. 그 가장 두꺼운 데를 「칩 두께」로 적습니다.',
        '안쪽 원호에서는 벽에 닿은 날 끝이 공구의 중심보다 빠르게 갑니다. 1.1배부터 가장 빠른 데를 「안쪽 원호의 벽에서」로 적습니다. 칩의 두께는 중심의 이송과 물린 각으로 정해지므로 한계와는 견주지 않습니다.',
        ...(o.lines.some(has) ? ['「칸보다 얇음」은 소재에 닿아 지나지만 칸보다 얇게 깎아 절입을 재지 못한 것입니다. 해상도를 높이면 나올 수 있습니다.'] : []),
      ];
}
const RULE = '최대의 0.5% 안은 벗어난 것으로 보지 않습니다. 최소는 그 가공의 1할 넘게 깎은 조건만 보고, 날이 옆에 있는 공구로 곧장 내려가는 느린 이송은 보지 않습니다.';
const NO_LIMIT = '한계를 넣으면 벗어난 줄을 찾습니다. 앱이 권하는 값은 없으니 공구 회사의 표나 쓰던 값을 넣으십시오.';
const someLimit = (o: CondHost): boolean => o.lines.some((l) => !blank(limits().list[nameFor(o.tool(l.tool).key)]!, o.lathe));
/** 날 수를 몰라 한계의 날 이송과 견주지 못한 공구 */
const toothless = (o: CondHost): number[] => [...new Set(o.lines.filter((l) => !o.lathe && !o.tool(l.tool).teeth && !(l.down && o.tool(l.tool).drill) && limits().list[nameFor(o.tool(l.tool).key)]!.fz.some((v) => v !== null)).map((l) => l.tool))];
const count = (list: Found[]): string => `한계를 벗어난 곳 ${fmtInt(list.length)}곳`;

// ───────────────────────── 화면 ─────────────────────────

/** 「절삭 조건」과 「절삭 조건의 한계」 묶음 */
export function renderCond(o: CondHost, kit: CondKit): HTMLElement[] {
  const { d } = o;
  const taps = tapsOf(o);
  if (!o.lines.length && !taps.length) return [];
  const hint = (...c: (Node | string)[]): HTMLElement => h('p', { class: 'hint' }, ...c);
  const lineOf = (move: number): string[] | ReturnType<typeof lineAtLabel> => lineAtLabel(d, d.nc!.moves.line[move]!);
  const at = (move: number): HTMLElement => {
    const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineOf(move)));
    b.addEventListener('click', () => o.go(move));
    return b;
  };
  const item = (move: number, says: Says): HTMLElement => {
    const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineOf(move), 'ln'), h('span', { class: 'msg' }, ...join(says)));
    b.addEventListener('click', () => o.go(move));
    return h('li', {}, b);
  };
  const list = <T>(key: string, all: readonly T[], first: number, of: (x: T) => HTMLElement): (Node | null)[] => (all.length ? docLate().moreList(d, key, h('ul', { class: 'warn-list' }), all.length, first, (i) => of(all[i]!)) : []);
  const head = (t: string): HTMLElement => h('h4', { class: 'sim-skip-head' }, h('b', {}, t));
  const ask = (tool: number): Node => {
    const b = h('button', { class: 'linkish', type: 'button' }, '날 수 넣기');
    b.addEventListener('click', () => kit.teeth(tool));
    return b;
  };
  const bads = found(o);
  const on = someLimit(o);
  const [others, tops] = [splits(o), held(o)];
  const save = h('button', { class: 'btn small', type: 'button' }, SAVE);
  save.addEventListener('click', () => docLate().withExport(SAVE, (m) => m.saveCond(d, condTables(o))));
  return [
    kit.group(
      TITLE,
      ...(on ? [head(count(bads)), ...list('cond-bad', bads, TOP, (x) => item(x.bad.move, badSays(o, x)))] : [hint(NO_LIMIT)]),
      ...(on && toothless(o).length ? [hint(`날 수를 모르는 공구 ${fmtInt(toothless(o).length)}개는 날 하나의 이송을 견주지 못했습니다.`)] : []),
      ...(o.lines.length ? [h('div', { class: 'table-wrap' }, table(o, at, 'grid', ask))] : []),
      ...(taps.length ? [head('탭의 이송'), ...list('cond-tap', [...taps].sort((a, b) => Math.abs(tapOff(b)) - Math.abs(tapOff(a)) || a.move - b.move), TOP, (t) => item(t.move, tapSays(o, t))), hint('늘어나는 탭 홀더를 쓰면 이송을 피치보다 조금 작게 적기도 합니다. 강성 탭이면 피치와 같아야 합니다.')] : []),
      ...(tops.length ? [head('주속 일정이 최고 회전수에 걸리는 데'), ...list('cond-held', tops, TOP, (x) => item(x.cond.css!.at, heldSays(o, x)))] : []),
      ...(others.length ? [head('한 가공에서 회전수나 이송이 갈리는 데'), ...list('cond-split', others, FEW, (x) => item(x.cond.move, splitSays(o, x)))] : []),
      ...about(o).map((t) => hint(t)),
      h('div', { class: 'share-actions' }, save),
    ),
    limitGroup(o, kit),
  ];
}

function limitGroup(o: CondHost, kit: CondKit): HTMLElement {
  const { d, lathe } = o;
  const { u, speed } = words(d);
  const inch = d.nc!.units === 'inch';
  const now = (): CutLimit => limits().list[limits().use]!;
  const edit = (change: (l: CutLimit) => void): void => {
    const l = structuredClone(now());
    change(l);
    const { use, list } = limits();
    put({ list: { ...list, [use]: l } });
    kit.redraw();
  };
  const show = (v: number | null, unit: number): number | null => (v === null ? null : Number((v / unit).toPrecision(6)));
  const range = (label: string, unit: string, what: 'vc' | 'fz' | 'drillVc' | 'drillFn' | 'turnVc' | 'turnFn', k: number): HTMLElement => {
    const cell = (side: 0 | 1, name: string, hint: string): HTMLInputElement =>
      kit.num(
        show(now()[what][side], k),
        name,
        1e4,
        (n) =>
          edit((l) => {
            l[what][side] = n === null ? null : n * k;
          }),
        hint,
      );
    return h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, `${label}(${unit})`), h('span', { class: 'sim-pair' }, cell(0, `${label} — 최소`, '최소'), cell(1, `${label} — 최대`, '최대')));
  };
  const top = (label: string, what: 'ap' | 'ae' | 'doc', k: number, max: number): HTMLElement =>
    h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, label), kit.num(show(now()[what], k), label, max, (n) => edit((l) => {
      l[what] = n === null ? null : n * k;
    })));
  const [mm, ft] = inch ? [25.4, 0.3048] : [1, 1];
  const tools = [...new Set(o.lines.map((l) => l.tool))];
  const names = Object.keys(limits().list);
  const each =
    names.length > 1
      ? [
          h('h4', {}, '공구마다 쓰는 기준'),
          ...tools.map((t) => {
            const { key } = o.tool(t);
            const [text, named] = o.name(t);
            const pick = h('select', { class: 'select' }, h('option', { value: '' }, '위에서 고른 기준'), ...names.map((n) => h('option', { value: n, translate: 'no' }, n)));
            const mine = limits().tools[key];
            pick.value = mine !== undefined && Object.hasOwn(limits().list, mine) ? mine : '';
            pick.addEventListener('change', () => {
              const { [key]: _, ...rest } = limits().tools;
              put({ tools: pick.value ? { ...rest, [key]: pick.value } : rest });
              kit.redraw();
            });
            return h('label', { class: 'prop-row edit' }, h('span', { class: 'k', translate: named !== undefined ? 'no' : null }, text), pick);
          }),
        ]
      : [];
  const bar = bookBar<CutLimit>({
    word: '기준',
    say: { name: '기준의 이름', add: '기준 더하기', drop: '기준 지우기', dropped: '기준을 지웠습니다.', save: '기준 파일로 저장', saved: '절삭 조건의 기준을 파일로 저장했습니다.', load: '기준 파일 열기…', alien: '이 앱에서 저장한 절삭 조건의 기준 파일이 아닙니다.' },
    mark: 'opencad-nc-cutting',
    tail: '.cutting.json',
    field: 'limits',
    get: limits,
    put: (next) => {
      // 이름을 바꾸거나 지우면 공구마다 고른 것도 따라간다
      const was = limits();
      const gone = Object.keys(was.list).filter((n) => !Object.hasOwn(next.list, n));
      const to = gone.length === 1 && Object.keys(next.list).length === Object.keys(was.list).length ? Object.keys(next.list).find((n) => !Object.hasOwn(was.list, n)) : undefined;
      const tools = Object.fromEntries(Object.entries(was.tools).flatMap(([k, n]) => (n === gone[0] ? (to ? [[k, to]] : []) : [[k, n]])));
      put({ use: next.use, list: next.list, tools });
    },
    one: limitOf,
    again: kit.redraw,
    alive: kit.alive,
    touch: kit.touch,
  });
  return kit.fields(
    '절삭 조건의 한계',
    ...bar,
    ...(lathe
      ? [range('절삭 속도', speed, 'turnVc', ft), range('회전당 이송', u, 'turnFn', mm), top(`절입의 최대(${u})`, 'doc', mm, 1e3)]
      : [range('절삭 속도', speed, 'vc', ft), range('날 하나의 이송', u, 'fz', mm), top('축 방향 절입의 최대(지름의 배수)', 'ap', 1, 100), top('옆 방향 절입의 최대(지름의 배수)', 'ae', 1, 1)]),
    range('드릴의 절삭 속도', speed, 'drillVc', ft),
    range('드릴의 회전당 이송', u, 'drillFn', mm),
    ...each,
    h('p', { class: 'hint' }, '빈칸은 보지 않습니다.', ' ', h('span', {}, RULE)),
    h('p', { class: 'hint' }, '밀링과 선삭의 값은 한 기준 안에 따로 기억합니다.'),
    h('p', { class: 'hint' }, '재질이나 공구마다 이름을 붙여 기준을 여럿 둘 수 있습니다. 이 브라우저에 기억하고, 파일로 저장해 다른 PC에서 열 수 있습니다.'),
  );
}

// ───────────────────────── 종이와 표 ─────────────────────────

/** 한계를 한 줄로 */
function limitText(o: CondHost, l: CutLimit): Node[] {
  const { u, speed } = words(o.d);
  const inch = o.d.nc!.units === 'inch';
  const mm = inch ? 25.4 : 1;
  const ft = inch ? 0.3048 : 1;
  const one = (name: string, text: string): Node => h('span', {}, h('span', {}, name), ' ', h('span', { translate: 'no' }, text));
  const pair = (name: string, unit: string, v: CutLimit['vc'], k: number): Node[] => {
    const [lo, hi] = v.map((x) => (x === null ? '' : sig(x / k)));
    return lo || hi ? [one(name, lo && hi ? `${lo} – ${hi} ${unit}` : lo ? `≥ ${lo} ${unit}` : `≤ ${hi} ${unit}`)] : [];
  };
  const own = o.lathe
    ? [...pair(WHAT.vc, speed, l.turnVc, ft), ...pair(WHAT.fn, u, l.turnFn, mm), ...(l.doc ? [one(WHAT.doc, `≤ ${sig(l.doc / mm)} ${u}`)] : [])]
    : [...pair(WHAT.vc, speed, l.vc, ft), ...pair(WHAT.fz, u, l.fz, mm), ...(['ap', 'ae'] as const).flatMap((w) => (l[w] ? [one(WHAT[w], `≤ ${sig(l[w])} D`)] : []))];
  return [...own, ...pair('드릴의 절삭 속도', speed, l.drillVc, ft), ...pair('드릴의 회전당 이송', u, l.drillFn, mm)];
}

/** 작업 시트에 싣는 것 */
export function printCond(o: CondHost): HTMLElement[] {
  const { d } = o;
  const taps = tapsOf(o);
  if (!o.lines.length && !taps.length) return [];
  const note = (...c: (Node | string)[]): HTMLElement => h('p', { class: 'sheet-note' }, ...c);
  const at = (move: number): Node => mixSpan(lineAtLabel(d, d.nc!.moves.line[move]!));
  const bads = found(o);
  const tops = held(o);
  const rows = <T>(all: readonly T[], move: (x: T) => number, says: (x: T) => Says): HTMLElement => h('ul', {}, ...all.slice(0, PRINTED).map((x) => h('li', {}, ...join([at(move(x)), ...says(x)]))), all.length > PRINTED ? h('li', {}, `… ${fmtInt(all.length - PRINTED)}개 더`) : null);
  const used = new Map<string, number[]>();
  for (const t of new Set(o.lines.map((l) => l.tool))) {
    const n = nameFor(o.tool(t).key);
    used.set(n, [...(used.get(n) ?? []), t]);
  }
  return [
    h('h2', {}, TITLE),
    ...(o.lines.length ? [table(o, at, null, null)] : []),
    ...(someLimit(o)
      ? [
          h('h2', {}, count(bads)),
          ...(bads.length ? [rows(bads, (x) => x.bad.move, (x) => badSays(o, x))] : []),
          ...(bads.length > PRINTED ? [note('모든 곳은 깎기 탭의 「절삭 조건 CSV로 저장」에 있습니다.')] : []),
          ...[...used].flatMap(([n, tools]) => {
            const text = limitText(o, limits().list[n]!);
            return text.length ? [note(h('span', {}, '넣은 한계'), ' ', h('span', { translate: 'no' }, n), ' (', ...tools.flatMap((t, i) => [i ? ', ' : '', spanOf(o, t)]), '): ', ...join(text))] : [];
          }),
          ...(toothless(o).length ? [note(`날 수를 모르는 공구 ${fmtInt(toothless(o).length)}개는 날 하나의 이송을 견주지 못했습니다.`)] : []),
          note(RULE),
        ]
      : []),
    ...(taps.length ? [h('h2', {}, '탭의 이송'), rows(taps, (t) => t.move, (t) => tapSays(o, t))] : []),
    ...(tops.length ? [h('h2', {}, '주속 일정이 최고 회전수에 걸리는 데'), rows(tops, (x) => x.cond.css!.at, (x) => heldSays(o, x))] : []),
    ...about(o).map((t) => note(t)),
  ];
}

/** CSV의 표들: 조건마다, 한계를 벗어난 곳, 탭 */
function condTables(o: CondHost): LoadCell[][][] {
  const { d, lathe } = o;
  const { u, speed, whole } = words(d);
  const m = d.nc!.moves;
  const three = (v: number | null | undefined): LoadCell => (v ? [v, places(v)] : '');
  const at = (move: number | undefined): LoadCell => (move === undefined ? '' : { line: m.line[move]! });
  const tool = (n: number): LoadCell[] => {
    const [text, named] = o.name(n);
    return named === undefined ? [n >= 0 && n < 100000 ? { file: text } : text, { file: d.nc!.tools.find((t) => t.number === n)?.name ?? '' }] : ['', { file: named }];
  };
  const spin = (c: CutCond): LoadCell => (c.spin ? [c.spin, 0] : '');
  const gauge = (g: Gauge | null): LoadCell[] => [three(g?.usual), three(g?.high), at(g?.at)];
  const taps = tapsOf(o);
  return [
    [
      ['번호', '이름', '가공', '처음 줄', '깎은 시간(초)', '회전수(rpm)', ...(lathe ? [`주속(${speed})`, '최고 회전수(rpm)'] : []), `분당 이송(${u}/min)`, `회전당 이송(${u})`, ...(lathe ? [] : ['날 수', `날 하나의 이송(${u})`, `지름(${u})`]), `절삭 속도(${speed})`, `가장 빠른 절삭 속도(${speed})`, '줄', ...(lathe ? [`절입(${u})`, `가장 깊은 절입(${u})`, '줄'] : [`축 방향 절입(${u})`, `가장 깊은 축 방향 절입(${u})`, '줄', `옆 방향 절입(${u})`, `가장 넓은 옆 방향 절입(${u})`, '줄', '안쪽 원호의 벽에서 날 끝의 빠르기(배)', '줄']), '한계를 벗어난 것', '기준'],
      ...o.lines.flatMap((l) => {
        const t = o.tool(l.tool);
        const bads = badsOf(o, l);
        return l.cut.conds.map((c): LoadCell[] => [
          ...tool(l.tool),
          l.part || (l.down ? '곧장 내려감' : ''),
          at(c.move),
          [c.sec, 1],
          spin(c),
          ...(lathe ? [c.css ? ([c.css.speed, 1] as const) : '', c.css?.cap ? ([c.css.cap, 0] as const) : ''] : []),
          c.feed ? [c.feed, whole + 1] : '',
          three(c.rev),
          ...(lathe ? [] : [t.teeth ? ([t.teeth, 0] as const) : '', t.teeth ? three(c.rev / t.teeth) : '', three(t.dia)]),
          ...gauge(c.vc),
          ...gauge(c.ap),
          ...(lathe ? [] : [...gauge(c.ae), three(c.brim?.times), at(c.brim?.at)]),
          bads.filter((b) => b.cond === c).map((b) => WHAT[b.what]).join(' · '),
          { file: nameFor(t.key) },
        ]);
      }),
    ],
    [
      ['번호', '이름', '줄', '한계를 벗어난 것', '잰 값', '한계', '단위', '최소/최대', '기준'],
      ...found(o).map(({ line, bad }): LoadCell[] => [...tool(line.tool), at(bad.move), WHAT[bad.what], three(bad.value), three(bad.limit), unitOf(o, bad.what), bad.side ? '최대' : '최소', { file: nameFor(o.tool(line.tool).key) }]),
    ],
    ...(taps.length
      ? [[['번호', '이름', '줄', '회전수(rpm)', `한 바퀴에(${u})`, `공구 이름의 피치(${u})`, '구멍 수'], ...taps.map((t): LoadCell[] => [...tool(t.tool), at(t.move), t.spin ? [t.spin, 0] : '', t.rev ? [t.rev, 5] : '', t.pitch ? [t.pitch, 5] : '', [t.holes, 0]])]]
      : []),
  ];
}

/** 밀링: 깎는 양(load.ts)에서 표의 줄을 짓는다. partOf = 공구 하나가 여러 가공을 했을 때 그 가공을 부르는 말 */
export function millLines(d: NcDoc, load: SimLoad): CondLine[] {
  const { u, whole } = words(d);
  const drops = new Set<number>();
  const log = d.nc!.taps ?? [];
  for (let k = 0; k < log.length; k += 3) drops.add(log[k]!);
  const out: CondLine[] = [];
  for (const t of load.tools)
    for (const down of [false, true]) {
      const s = down ? t.down : t.side;
      const kinds = s?.kinds;
      for (const x of kinds ?? (s ? [s] : [])) {
        if (!x.cut) continue;
        // 탭은 따로 적는다
        const conds = down ? x.cut.conds.filter((c) => !drops.has(c.move)) : x.cut.conds;
        if (!conds.length) continue;
        const f = 'feed' in x ? x.feed : null;
        const part = f ? (f[0] === f[1] ? `이송 ${fmtNum(f[0], whole)} ${u}/min` : `이송 ${fmtNum(f[0], whole)} ~ ${fmtNum(f[1], whole)} ${u}/min`) : down ? '곧장 내려감' : '';
        out.push({ tool: t.tool, down, part, cut: { ...x.cut, conds }, rate: x.usual && x.peak ? { usual: x.usual, high: x.peak.value, at: x.peak.move } : null });
      }
    }
  for (const f of load.faint ?? []) if (f.cut.conds.length) out.push({ tool: f.tool, down: false, part: '', cut: f.cut, rate: null });
  return out;
}

/** 이 줄에 듣는 한계의 칸들(cutBads가 견주는 것) */
const heard = (o: CondHost, l: CondLine): [CutWhat, boolean][] => {
  const x = limits().list[nameFor(o.tool(l.tool).key)]!;
  const { drill } = o.tool(l.tool);
  const on = (v: readonly (number | null)[]): boolean => v.some((n) => n !== null);
  if (drill && (o.lathe || l.down)) return [['vc', on(x.drillVc)], ['fn', on(x.drillFn)], ...(o.lathe ? [['doc', x.doc !== null] as [CutWhat, boolean]] : [])];
  if (o.lathe) return [['vc', on(x.turnVc)], ['fn', on(x.turnFn)], ['doc', x.doc !== null]];
  return [['vc', on(x.vc)], ['fz', l.down ? x.fz[1] !== null : on(x.fz)], ...(l.down ? [] : ([['ap', x.ap !== null], ['ae', x.ae !== null]] as [CutWhat, boolean][]))];
};
const toolNames = (o: CondHost, list: Iterable<number>): string[] => [...new Set(list)].map((t) => o.name(t)[0]);
/** 643차: 돌리기 전 확인의 한 줄(check-ui.ts): 넣은 한계를 벗어난 곳. 표의 답과 같다 */
export function condCheck(o: CondHost): CheckLine {
  const { d } = o;
  const m = d.nc!.moves;
  const bads = found(o);
  const used = new Set(o.lines.flatMap((l) => heard(o, l).flatMap(([w, on]) => (on ? [w] : []))));
  const none = toolNames(o, o.lines.filter((l) => !heard(o, l).some(([, on]) => on)).map((l) => l.tool));
  const blunt = toothless(o);
  const first = bads[0];
  const some = someLimit(o) && used.size > 0;
  const gaps: Mixed[] = !some
    ? [['절삭 조건의 한계를 넣지 않았습니다. 깎기 탭의 「절삭 조건의 한계」에 넣으십시오.']]
    : [
        ...(none.length ? [mix`한계를 넣지 않은 공구: ${fileList(none)}`] : []),
        ...(blunt.length ? [mix`날 수를 몰라 날 하나의 이송을 견주지 못한 공구: ${fileList(toolNames(o, blunt))}. 깎기 탭의 공구 표에 넣으십시오.`] : []),
        ...(o.lines.some((l) => l.cut.conds.some((c) => c.faint)) ? [['칸보다 얇게 깎아 절입을 재지 못한 데가 있습니다. 해상도를 높이십시오.']] : []),
      ];
  return checkLine('cond', {
    there: o.lines.length > 0,
    looked: some,
    count: bads.length,
    seen: some ? [joinMixed([['견준 한계'], ...[...used].map((w): Mixed => [WHAT[w]])])] : [],
    worst: first ? { line: m.line[first.bad.move]!, text: joinMixed([[{ file: o.name(first.line.tool)[0] }], [WHAT[first.bad.what]], [{ file: `${sig(first.bad.value)} ${unitOf(o, first.bad.what)}` }], [sideText(o, first.bad)]]) } : null,
    gaps,
  });
}
/** 643차: 탭의 이송과 공구 이름의 피치. 깎아 보지 않아도 안다 */
export function tapCheck(d: NcDoc, name: CondHost['name']): CheckLine {
  const o = { d, name } as CondHost;
  const taps = tapsOf(o);
  const off = taps.filter((t) => Math.abs(tapOff(t)) > 0.001).sort((a, b) => Math.abs(tapOff(b)) - Math.abs(tapOff(a)));
  const [bare, dim] = [taps.filter((t) => !t.pitch), taps.filter((t) => !t.rev)];
  const u = words(d).u;
  return checkLine('tap', {
    there: taps.length > 0,
    looked: taps.some((t) => t.pitch && t.rev),
    count: off.length,
    seen: [[`탭으로 뚫는 구멍 ${fmtInt(taps.reduce((n, t) => n + t.holes, 0))}개의 이송을 공구 이름의 피치와 견줬습니다.`]],
    worst: off[0] ? { line: d.nc!.moves.line[off[0].move]!, text: mix`${{ file: o.name(off[0].tool)[0] }} 한 바퀴에 ${fmtNum(off[0].rev, 4)} ${u}, 피치 ${fmtNum(off[0].pitch, 4)} ${u}` } : null,
    gaps: [...(bare.length ? [mix`이름에 피치가 없는 탭: ${fileList(toolNames(o, bare.map((t) => t.tool)))}`] : []), ...(dim.length ? [mix`회전수나 이송을 모르는 탭: ${fileList(toolNames(o, dim.map((t) => t.tool)))}`] : [])],
  });
}
