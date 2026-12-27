/**
 * 634차: 깎는 힘과 동력 — 깎기 탭의 단추를 누를 때 받는 조각(셈은 src/power.ts, 무는 양은 워커).
 *
 * - 재료의 비절삭 저항, 기계의 동력과 토크, 공구가 견딜 힘은 모두 사용자가 넣는다. 앱이 아는 값은 없고, 비운 것은 견주지 않는다.
 * - 재료와 기계는 이름을 붙여 이 브라우저에 기억하고 파일로 주고받는다(book-ui.ts). 문서마다 어느 것을 골랐는지도 기억해, 작업 시트와 짝마다의 시트가 같은 값을 쓴다.
 * - 한 번 잰 무는 양으로 셈하므로, 값을 고치면 다시 재지 않고 바로 다시 보인다.
 * - 기억하는 값은 늘 kW · N·m · N이다. 마력으로 보는 것은 화면의 일이다.
 */
import './edit.css';
import { feedFor, limitAt, loadOf, powerOf, type Power, type PowerCut, type PowerCuts, type PowerLack, type PowerTool, type Spindle, type Stuff } from '../power';
import { rampColor } from '../mesh';
import { bookBar, readBook, type Book } from './book-ui';
import { lineOf as checkLine, type CheckLine } from './check-doc';
import { ParseWorkerClient } from './client';
import { createDoc, lineAtLabel, type NcDoc } from './doc';
import { withExport } from './doc-late';
import { h, mixSpan } from './dom';
import { POWER_KEY, readJson, toolName } from './faces';
import { fileList, joinMixed, mix, type Mixed } from './filetext';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import type { LoadCell } from './load-ui';
import { readNum } from './panel-info';
import { errorParts } from './protocol';
import { plain, saveValue, settingsOpenOptions } from './settings';
import { AIR_RGBA, isPhone, type BiteFacts, type PowerFacts, type SimHost, type SimView } from './sim';
import { openModal } from './url-dialog';

const [STUFF_KEY, SPINDLE_KEY] = [`${POWER_KEY}-stuff`, `${POWER_KEY}-spindle`];
/** 기억하는 문서의 수(오래 쓰지 않은 것부터 잊는다) */
const FILES = 200;
const TOP = 10;
const COLUMNS = 300;
const HIGH = 72;

// ───────────────────────── 기억하는 것 ─────────────────────────

const num = (v: unknown, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : null);
const stuffOf = (v: unknown): Stuff => {
  const o = plain(v) ? v : {};
  return { kc: num(o.kc, 1e5), mc: num(o.mc, 0.9) };
};
const spindleOf = (v: unknown): Spindle => {
  const o = plain(v) ? v : {};
  const table = Array.isArray(o.table) ? o.table.flatMap((x): [number, number][] => (Array.isArray(x) && num(x[0], 1e6) && num(x[1], 1e6) ? [[x[0] as number, x[1] as number]] : [])) : [];
  return { kw: num(o.kw, 1e5), eff: num(o.eff, 100), nm: num(o.nm, 1e6), table };
};
/** 문서마다: 고른 재료와 기계의 이름, 공구마다 견딜 힘과 절입각 */
interface Chosen {
  stuff: string;
  spindle: string;
  tools: Record<string, { force?: number; kappa?: number }>;
}
interface Saved {
  hp?: boolean;
  docs: Record<string, Chosen>;
}
const saved = (): Saved => {
  const v = readJson<Record<string, unknown>>(POWER_KEY, {});
  const docs = Object.entries(plain(v.docs) ? v.docs : {}).flatMap(([k, x]): [string, Chosen][] =>
    plain(x) && typeof x.stuff === 'string' && typeof x.spindle === 'string'
      ? [[k, { stuff: x.stuff, spindle: x.spindle, tools: Object.fromEntries(Object.entries(plain(x.tools) ? x.tools : {}).flatMap(([t, o]) => (plain(o) ? [[t, { ...(num(o.force, 1e7) ? { force: o.force as number } : {}), ...(num(o.kappa, 90) ? { kappa: o.kappa as number } : {}) }]] : []))) }]]
      : [],
  );
  return { ...(typeof v.hp === 'boolean' ? { hp: v.hp } : {}), docs: Object.fromEntries(docs) };
};
/** 이름을 붙인 값들. 하나도 없으면 빈 것 하나를 만든다 */
function bookOf<T>(key: string, one: (v: unknown) => T, word: string): Book<T> {
  const { use, list } = readBook(key, one);
  if (use) return { use, list };
  const name = `${uiText(word)} 1`;
  return { use: name, list: { [name]: one({}) } };
}
const stuffs = (): Book<Stuff> => bookOf(STUFF_KEY, stuffOf, '재료');
const spindles = (): Book<Spindle> => bookOf(SPINDLE_KEY, spindleOf, '기계');
/** 이 문서가 쓰는 값 */
function chosen(name: string): { stuff: string; spindle: string; s: Stuff; m: Spindle; tools: Chosen['tools'] } {
  const mine = saved().docs[name];
  const [a, b] = [stuffs(), spindles()];
  const stuff = mine && Object.hasOwn(a.list, mine.stuff) ? mine.stuff : a.use;
  const spindle = mine && Object.hasOwn(b.list, mine.spindle) ? mine.spindle : b.use;
  return { stuff, spindle, s: a.list[stuff]!, m: b.list[spindle]!, tools: mine?.tools ?? {} };
}
function keep(name: string, patch: Partial<Chosen>, hp?: boolean): void {
  const was = saved();
  const now = chosen(name);
  const { [name]: _, ...rest } = was.docs;
  const old = Object.entries(rest);
  saveValue(POWER_KEY, { ...was, ...(hp === undefined ? {} : { hp }), docs: { ...Object.fromEntries(old.slice(Math.max(0, old.length - FILES + 1))), [name]: { stuff: now.stuff, spindle: now.spindle, tools: now.tools, ...patch } } });
}

// ───────────────────────── 셈 ─────────────────────────

/** 가장 큰 값 하나와 그 이동 */
interface Peak extends Power {
  cut: PowerCut;
  times: number;
}
interface ToolPeak {
  tool: number;
  /** 동력 · 토크 · 힘의 가장 큰 것. 토크는 동력이 가장 큰 데와 다른 줄일 수 있다 */
  kw: Peak;
  nm: Peak;
  newton: Peak;
  /** 축으로 미는 힘(드릴)인가 */
  drill: boolean;
  most: Peak | null;
}
/** 줄 하나에서 한도를 가장 많이 쓰는 것 */
interface LinePeak extends Peak {
  tool: number;
  what: 'kw' | 'nm' | 'newton';
  /** 그 한도 */
  limit: number;
}
interface Solved {
  cuts: PowerCuts;
  power: Power[];
  tools: ToolPeak[];
  /** 한도가 있으면 많이 쓰는 줄부터, 없으면 동력이 큰 줄부터 */
  lines: LinePeak[];
  over: number;
  fast: number;
  limited: boolean;
}
const hasLimit = (m: Spindle): boolean => !!(m.kw || m.nm || m.table.length);

function toolOf(f: PowerFacts, tools: Chosen['tools']): (n: number) => PowerTool {
  const by = new Map(f.tools.map((t) => [t.number, t]));
  return (n) => {
    const t = by.get(n) ?? by.get(-1) ?? { number: n, dia: 0, teeth: 0, drill: 0, wide: () => 0 };
    const own = tools[n];
    return { teeth: t.teeth, drill: t.drill, kappa: own?.kappa ?? 90, force: own?.force ?? null, dia: t.dia, wide: t.wide };
  };
}
function solve(d: NcDoc, f: PowerFacts, s: Stuff, m: Spindle, tools: Chosen['tools']): Solved {
  const of = toolOf(f, tools);
  const cuts = f.cuts(!!s.mc, of);
  const moves = d.nc!.moves;
  const power: Power[] = [];
  const by = new Map<number, ToolPeak>();
  const lines = new Map<string, LinePeak>();
  let fast = 0;
  let limited = hasLimit(m);
  for (const cut of cuts.cuts) {
    const p = powerOf(cut, s);
    power.push(p);
    const tool = moves.tool[cut.move]!;
    const limit = limitAt(m, cut.spin);
    if (limit.fast) fast++;
    const { force } = of(tool);
    limited ||= !!force;
    const load = loadOf(p, limit, force);
    const peak: Peak = { ...p, cut, times: load?.times ?? 0 };
    const t = by.get(tool);
    if (!t) by.set(tool, { tool, kw: peak, nm: peak, newton: peak, drill: cut.dia < 0, most: load ? peak : null });
    else {
      for (const k of ['kw', 'nm', 'newton'] as const) if (p[k] > t[k][k]) t[k] = peak;
      if (load && load.times > (t.most?.times ?? 0)) t.most = peak;
      t.drill &&= cut.dia < 0;
    }
    const key = `${moves.line[cut.move]} ${tool}`;
    const had = lines.get(key);
    const what = load?.what ?? 'kw';
    if (!had || (peak.times || peak.kw) > (had.times || had.kw)) lines.set(key, { ...peak, tool, what, limit: what === 'newton' ? force! : limit[what] });
  }
  const list = [...lines.values()].sort((a, b) => b.times - a.times || b.kw - a.kw);
  return { cuts, power, tools: [...by.values()], lines: list, over: list.filter((x) => x.times > 1).length, fast, limited };
}
/** 이송 고치기에 거는 한도(feeds-ui.ts): 토막마다 처음 F의 몇 배까지 되나. 재료나 한도를 넣지 않았으면 null */
export function powerCap(view: SimView, d: NcDoc, bites: BiteFacts): { cap: Float32Array; names: string } | null {
  const { s, m, tools, stuff, spindle } = chosen(d.name);
  if (!s.kc) return null;
  const f = view.powered(d, bites);
  const of = toolOf(f, tools);
  const { of: at, cuts } = f.cuts(!!s.mc, of);
  const cap = new Float32Array(bites.bites.count).fill(Infinity);
  let any = false;
  for (let p = 0; p < cap.length; p++) {
    const c = cuts[at[p]!];
    if (!c) continue;
    const load = loadOf(powerOf(c, s), limitAt(m, c.spin), of(d.nc!.moves.tool[c.move]!).force);
    if (!load) continue;
    any = true;
    // 칸의 어림을 빼고도 넘는 데만 줄이고, 줄이거나 올릴 때는 어림을 더한 값으로 본다
    const r = feedFor(load.times * c.over, s);
    cap[p] = load.times > 1 ? Math.min(1, r) : Math.max(1, r);
  }
  return any ? { cap, names: `${stuff} · ${spindle}` } : null;
}

// ───────────────────────── 말 ─────────────────────────

const places = (v: number): number => Math.max(0, 2 - Math.floor(Math.log10(Math.max(v, 1e-6))));
const sig = (v: number): string => fmtNum(v, places(v));
type What = 'kw' | 'nm' | 'newton';
interface Units {
  name: Record<What, string>;
  /** 1 kW · 1 N·m · 1 N이 얼마인가 */
  of: Record<What, number>;
}
const METRIC: Units = { name: { kw: 'kW', nm: 'N·m', newton: 'N' }, of: { kw: 1, nm: 1, newton: 1 } };
/** 1 hp = 550 ft·lbf/s = 0.745 699 87 kW, 1 lbf = 4.448 221 6 N */
const HORSE: Units = { name: { kw: 'hp', nm: 'lbf·ft', newton: 'lbf' }, of: { kw: 1 / 0.74569987, nm: 1 / 1.3558179, newton: 1 / 4.4482216 } };
const unitsOf = (d: NcDoc): Units => ((saved().hp ?? d.nc!.units === 'inch') ? HORSE : METRIC);
const say = (u: Units, k: What, v: number): string => `${sig(v * u.of[k])} ${u.name[k]}`;
const WHAT: Record<What, string> = { kw: '동력', nm: '토크', newton: '힘' };
const LACK: Record<PowerLack, string> = {
  spin: '회전수를 모르는 이동',
  feed: '이송을 모르는 이동',
  teeth: '날 수를 모르는 공구. 지수 mc를 쓰려면 칩의 두께를 알아야 합니다. 깎기 탭의 공구 표에 날 수를 넣으십시오',
  tap: '탭. 확인한 식이 없어 셈하지 않습니다',
  thread: '나사',
  size: '지름이나 폭을 모르는 공구',
  thin: '칸에 견주어 가는 공구. 해상도를 높이십시오',
};
const ABOUT = [
  '동력은 걷어 내는 부피율 × 비절삭 저항, 토크는 동력을 그 회전수의 각속도로 나눈 값, 힘은 토크를 날이 닿은 반지름으로 나눈 접선 방향의 평균입니다. 드릴의 힘은 축으로 미는 힘입니다.',
  '무디지 않은 날과 앞각 0도의 값입니다. 날이 닳으면 더 들고, 떨림과 공구의 휨, 소재의 물림은 보지 않습니다. 한도 안이라는 것이 안전하다는 뜻은 아닙니다.',
];
const GUESSED = '소재의 크기를 어림했습니다. 처음 깎는 층의 값은 소재의 크기에 달려 있습니다.';

/** 635차: 여러 면에서 깎는 프로그램에서 무엇을 어떻게 봤는지 */
export const sideSays = ({ bites }: Pick<PowerFacts, 'bites'>): string[] => {
  const s = bites?.sides;
  if (!s) return [];
  return [
    `면 ${fmtInt(s.faces)}개를 면마다 공구가 그 면에 수직이라고 보고 쟀습니다.`,
    ...(s.alone ? [`면 ${fmtInt(s.alone)}개는 다른 면에서 이미 걷어 낸 살을 빼지 못했습니다. 거기서는 값이 실제보다 클 수 있습니다.`] : s.faces > 1 ? ['다른 면에서 그때까지 걷어 낸 살은 빼고 쟀습니다.'] : []),
    ...(s.loose ? [`어느 면에도 넣지 못한 절삭 이동 ${fmtInt(s.loose)}개는 재지 않았습니다. 회전축과 함께 도는 이동, 방향을 모르는 이동입니다.`] : []),
  ];
};

const toolSpan = (d: NcDoc, tool: number): HTMLElement => {
  const [text, named] = toolName(d, tool);
  return h('span', { translate: named !== undefined ? 'no' : null }, text);
};
/** F의 글. down = 한도에 맞는 값이라 올림하지 않는다 */
const fText = (v: number, down = false): string => {
  const digits = v >= 100 ? 0 : v >= 1 ? 1 : 3;
  return fmtNum(down ? Math.floor(v * 10 ** digits + 1e-9) / 10 ** digits : v, digits).replaceAll(',', '');
};
/** 줄 하나를 말하는 조각들 */
function lineSays(d: NcDoc, u: Units, s: Stuff, x: LinePeak): Node[] {
  const f = d.nc!.moves.feed[x.cut.move]!;
  // 드릴 사이클의 이송은 그 줄이 아니라 사이클의 값이지만, 몇 배로 할지는 같다
  const to = f * feedFor(x.times * x.cut.over, s);
  const says: Node[] = [
    toolSpan(d, x.tool),
    x.times ? h(x.times > 1 ? 'b' : 'span', {}, h('span', {}, WHAT[x.what]), ' ', h('span', { translate: 'no' }, say(u, x.what, x[x.what])), ' · ', h('span', {}, `한도 ${say(u, x.what, x.limit)}의 ${fmtNum(x.times * 100, 0)}%`)) : h('span', {}, h('span', {}, WHAT.kw), ' ', h('span', { translate: 'no' }, say(u, 'kw', x.kw))),
    h('span', { translate: 'no' }, `S${fmtNum(x.cut.spin, 0).replaceAll(',', '')} F${fText(f)}`),
    ...(x.times > 1 && f > 0 ? [h('span', {}, `F ${fText(to, true)} 아래면 한도 안`)] : []),
  ];
  return says.flatMap((n, i) => (i ? [document.createTextNode(' · '), n] : [n]));
}
/** 공구마다의 표 */
function toolTable(d: NcDoc, u: Units, r: Solved, at: (move: number) => Node, look: string | null): HTMLElement {
  const th = (t: string): HTMLElement => h('th', { class: 'num' }, t);
  const cell = (k: What, p: Peak): HTMLElement => h('td', { class: 'num' }, h('div', { translate: 'no' }, sig(p[k] * u.of[k])), at(p.cut.move));
  return h(
    'table',
    { class: look, 'aria-label': '공구마다 가장 큰 동력과 토크' },
    h('thead', {}, h('tr', {}, h('th', {}, '공구'), th(`동력(${u.name.kw})`), th(`토크(${u.name.nm})`), th(`힘(${u.name.newton})`), th('한도의 몇 %'))),
    h('tbody', {}, ...r.tools.map((t) => h('tr', {}, h('td', { class: 'wrap' }, toolSpan(d, t.tool)), cell('kw', t.kw), cell('nm', t.nm), cell('newton', t.newton), h('td', { class: 'num' }, ...(t.most ? [h(t.most.times > 1 ? 'b' : 'div', {}, `${fmtNum(t.most.times * 100, 0)}%`), ' ', at(t.most.cut.move)] : ['—']))))),
  );
}
const lackSays = (d: NcDoc, r: Solved): HTMLElement[] =>
  [...r.cuts.lack].map(([k, v]) => h('span', {}, h('span', {}, LACK[k]), ': ', ...[...v.tools].flatMap((t, i) => [i ? ', ' : '', toolSpan(d, t)]), ' · ', mixSpan(lineAtLabel(d, d.nc!.moves.line[v.move]!))));
/** 넣은 값을 한 줄로 */
function given(name: string, s: Stuff, spindle: string, m: Spindle, u: Units): Node[] {
  const file = (t: string): Node => h('span', { translate: 'no' }, t);
  const text = [s.kc ? `kc1 ${fmtNum(s.kc, 0)} N/mm²` : '', s.mc ? `mc ${fmtNum(s.mc, 3)}` : ''].filter(Boolean).join(', ');
  const has = [m.kw ? `${say(u, 'kw', m.kw)}${m.eff ? ` × ${fmtNum(m.eff, 1)}%` : ''}` : '', m.nm ? say(u, 'nm', m.nm) : '', ...m.table.map(([n, t]) => `S${fmtNum(n, 0).replaceAll(',', '')} ${say(u, 'nm', t)}`)].filter(Boolean).join(', ');
  const gap = (t: string): Node => document.createTextNode(t);
  return [h('span', {}, '재료'), gap(' '), file(`${name} (${text})`), gap(' · '), h('span', {}, '기계'), gap(' '), file(`${spindle}${has ? ` (${has})` : ''}`)];
}
const headline = (r: Solved): string => (r.limited ? (r.over ? `한도를 넘는 줄 ${fmtInt(r.over)}개` : '넣은 한도를 넘는 줄을 찾지 못했습니다.') : '한도를 넣지 않아 견주지 않았습니다.');

// ───────────────────────── 상자 ─────────────────────────

export function startPower(view: SimView, app: SimHost, d: NcDoc): void {
  const nc = d.nc!;
  const { moves: m } = nc;
  let job: AbortController | null = null;
  let facts: PowerFacts | null = null;
  const about = h('p', {}, '재료의 비절삭 저항과 기계의 한도를 넣으면, 길의 토막마다 드는 동력과 토크를 셈해 견줍니다. 값은 공구 회사의 재료 표와 기계의 사양에서 찾아 넣으십시오. 앱이 권하는 값은 없습니다.');
  const form = h('div', { class: 'pl-form' });
  const told = h('p', { class: 'hint', role: 'status' });
  /** 재는 중: 몇 %인지는 읽어 주지 않는다 */
  const busy = (text: string): ((n: number) => void) => {
    const at = h('span', { 'aria-hidden': 'true' });
    told.replaceChildren(h('span', {}, text), at);
    return (n) => void (at.textContent = ` ${n}%`);
  };
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const versus = h('div', {});
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const csv = h('button', { class: 'tbtn outline', type: 'button', disabled: true }, '동력과 토크 CSV로 저장');
  const close = openModal({ parent: document.getElementById('app')!, title: '깎는 힘과 동력', body: [about, form, told, out, versus], buttons: [csv, no], describe: about, first: no, onCancel: () => job?.abort() });
  const leave = (): void => {
    job?.abort();
    close();
  };
  no.addEventListener('click', leave);
  const go = (move: number): HTMLElement => {
    const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, m.line[move]!)));
    b.addEventListener('click', () => {
      leave();
      app.selectLine(m.line[move]!, [move], true);
    });
    return b;
  };

  // ── 칸 ──
  const row = (label: string | HTMLElement, ...c: Node[]): HTMLElement => h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': typeof label === 'string' ? label : label.textContent }, h('span', { class: 'k' }, label), h('div', { class: 'pl-cells' }, ...c));
  const field = (label: string, shown: string, value: number | null, range: readonly [number, number, string], set: (v: number | null) => void): HTMLElement => {
    const el = h('input', { type: 'number', step: 'any', inputmode: 'decimal', class: 'num-input', 'aria-label': label });
    el.value = value === null ? '' : String(Number(value.toPrecision(6)));
    el.addEventListener('change', () => {
      const n = readNum(el, range[2], (x) => x >= 0, range);
      if (n !== undefined) set(n || null);
    });
    return h('span', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, shown), el);
  };
  function fill(focus?: string): void {
    const u = unitsOf(d);
    const now = chosen(d.name);
    const POSITIVE = (max: number): readonly [number, number, string] => [0, max, '0보다 큰 수를 넣으십시오.'];
    const alive = (): boolean => form.isConnected;
    const putStuff = (patch: Partial<Stuff>): void => {
      const { list } = stuffs();
      saveValue(STUFF_KEY, { use: now.stuff, list: { ...list, [now.stuff]: { ...list[now.stuff]!, ...patch } } });
      keep(d.name, {});
      show();
    };
    const putSpindle = (patch: Partial<Spindle>): void => {
      const { list } = spindles();
      saveValue(SPINDLE_KEY, { use: now.spindle, list: { ...list, [now.spindle]: { ...list[now.spindle]!, ...patch } } });
      keep(d.name, {});
      show();
    };
    const bar = <T>(kind: 'stuff' | 'spindle', word: string, sayings: Parameters<typeof bookBar<T>>[0]['say'], get: () => Book<T>, one: (v: unknown) => T, key: string, mark: string): HTMLElement[] =>
      bookBar<T>({
        word,
        say: sayings,
        mark,
        tail: `.${kind === 'stuff' ? 'material' : 'spindle'}.json`,
        field: 'values',
        get: () => ({ ...get(), use: chosen(d.name)[kind] }),
        put: (next) => {
          saveValue(key, next);
          keep(d.name, { [kind]: next.use });
        },
        one,
        again: () => {
          fill(word);
          show();
        },
        alive,
        touch: isPhone(),
      });
    const table = h('textarea', { class: 'num-input pw-table', rows: 3, 'aria-label': `회전수마다의 토크(한 줄에 회전수와 ${u.name.nm})`, spellcheck: 'false' });
    table.value = now.m.table.map(([n, t]) => `${Number(n.toPrecision(6))} ${Number((t * u.of.nm).toPrecision(5))}`).join('\n');
    const wrong = h('p', { class: 'hint num-err', id: 'pw-table-err', hidden: true });
    table.addEventListener('change', () => {
      const got: [number, number][] = [];
      let bad = 0;
      table.value.split('\n').forEach((t, i) => {
        if (!t.trim()) return;
        const [a, b, ...rest] = t.trim().split(/[\s,;:]+/).map(Number);
        if (!rest.length && a! > 0 && b! > 0 && a! <= 1e6 && b! <= 1e6) got.push([a!, b! / u.of.nm]);
        else bad ||= i + 1;
      });
      wrong.hidden = !bad;
      wrong.textContent = bad ? `${fmtInt(bad)}번째 줄을 읽지 못했습니다. 「1000 95」처럼 회전수와 토크를 적으십시오.` : '';
      if (bad) {
        table.setAttribute('aria-invalid', 'true');
        table.setAttribute('aria-describedby', wrong.id);
        return;
      }
      table.removeAttribute('aria-invalid');
      table.removeAttribute('aria-describedby');
      putSpindle({ table: got });
    });
    const unit = h('select', { class: 'select', 'aria-label': '단위' }, h('option', { value: '', translate: 'no' }, 'kW · N·m · N'), h('option', { value: 'hp', translate: 'no' }, 'hp · lbf·ft · lbf'));
    unit.value = u === HORSE ? 'hp' : '';
    unit.addEventListener('change', () => {
      keep(d.name, {}, unit.value === 'hp');
      fill('단위');
      show();
    });
    const tools = (facts?.tools ?? []).filter((t) => m.tool.includes(t.number));
    form.replaceChildren(
      ...bar<Stuff>('stuff', '재료', { name: '재료의 이름', add: '재료 더하기', drop: '재료 지우기', dropped: '재료를 지웠습니다.', save: '재료 파일로 저장', saved: '재료의 값을 파일로 저장했습니다.', load: '재료 파일 열기…', alien: '이 앱에서 저장한 재료 파일이 아닙니다.' }, stuffs, stuffOf, STUFF_KEY, 'opencad-nc-material'),
      row('비절삭 저항', field('비절삭 저항 kc1(N/mm²)', 'kc1(N/mm²)', now.s.kc, POSITIVE(1e5), (v) => putStuff({ kc: v })), field('칩이 얇아질 때의 지수 mc', 'mc', now.s.mc, [0, 0.9, '0~0.9 사이의 수를 넣으십시오.'], (v) => putStuff({ mc: v }))),
      h('p', { class: 'ce-note' }, 'kc1은 칩의 두께와 폭이 1 mm일 때의 값(kc1.1)이고, 실제 칩의 두께에서는 kc1 × 두께^(−mc)로 셈합니다. mc를 비우면 넣은 값을 그대로 씁니다.'),
      ...bar<Spindle>('spindle', '기계', { name: '기계의 이름', add: '기계 더하기', drop: '기계 지우기', dropped: '기계를 지웠습니다.', save: '기계 파일로 저장', saved: '기계의 동력과 토크를 파일로 저장했습니다.', load: '기계 파일 열기…', alien: '이 앱에서 저장한 기계의 동력 파일이 아닙니다.' }, spindles, spindleOf, SPINDLE_KEY, 'opencad-nc-spindle'),
      row('주축', field(`주축 동력(${u.name.kw})`, `동력(${u.name.kw})`, now.m.kw && now.m.kw * u.of.kw, POSITIVE(1e5), (v) => putSpindle({ kw: v && v / u.of.kw })), field('효율(%)', '효율(%)', now.m.eff, [0, 100, '0~100 사이의 수를 넣으십시오.'], (v) => putSpindle({ eff: v })), field(`가장 큰 토크(${u.name.nm})`, `토크(${u.name.nm})`, now.m.nm && now.m.nm * u.of.nm, POSITIVE(1e6), (v) => putSpindle({ nm: v && v / u.of.nm }))),
      row('회전수마다의 토크', h('div', { class: 'pw-wide' }, table, wrong)),
      h('p', { class: 'ce-note' }, '효율을 비우면 100%로 봅니다. 낮은 회전에서 동력이 줄어드는 기계는 가장 큰 토크나 회전수마다의 토크(한 줄에 「1000 95」처럼)를 넣으십시오. 표의 사이는 동력을 곧게 이어 읽고, 표보다 느리면 첫 줄의 토크, 빠르면 마지막 줄의 동력으로 봅니다.'),
      ...tools.map((t) => {
        const name = toolName(d, t.number)[0];
        const own = now.tools[t.number] ?? {};
        const put = (patch: { force?: number; kappa?: number }, gone: 'force' | 'kappa'): void => {
          const { [gone]: _, ...rest } = chosen(d.name).tools[t.number] ?? {};
          keep(d.name, { tools: { ...chosen(d.name).tools, [t.number]: { ...rest, ...patch } } });
          show();
        };
        return row(toolSpan(d, t.number), field(`견딜 힘(${u.name.newton}) ${name}`, `견딜 힘(${u.name.newton})`, own.force ? own.force * u.of.newton : null, POSITIVE(1e7), (v) => put(v ? { force: v / u.of.newton } : {}, 'force')), ...(facts!.lathe && !t.drill ? [field(`절입각(도) ${name}`, '절입각(도)', own.kappa ?? null, [0, 90, '0~90 사이의 수를 넣으십시오.'], (v) => put(v ? { kappa: v } : {}, 'kappa'))] : []));
      }),
      row('단위', unit),
    );
    if (focus) form.querySelector<HTMLElement>(`[aria-label="${focus}"]`)?.focus({ preventScroll: true });
  }

  // ── 답 ──
  function graph(r: Solved, u: Units, k: 'kw' | 'nm'): HTMLElement {
    const { m: spindle } = chosen(d.name);
    const total = r.cuts.cuts.reduce((n, c) => n + c.sec, 0);
    const [bars, most] = [new Float32Array(COLUMNS), new Float32Array(COLUMNS).fill(Infinity)];
    let t = 0;
    r.cuts.cuts.forEach((c, i) => {
      const e = t + c.sec;
      const at = (x: number): number => Math.min(COLUMNS - 1, Math.floor((x / Math.max(1e-9, total)) * COLUMNS));
      const limit = limitAt(spindle, c.spin)[k];
      for (let q = at(t); q <= at(e); q++) [bars[q], most[q]] = [Math.max(bars[q]!, r.power[i]![k]), Math.min(most[q]!, limit)];
      t = e;
    });
    const high = bars.reduce((n, v) => Math.max(n, v), 0);
    const limit = most.reduce((n, v) => (v < Infinity ? Math.max(n, v) : n), 0);
    // 한도가 아주 높으면 그림이 납작해지지 않게 세 배까지만 넓힌다
    const top = Math.max(high, Math.min(limit, 3 * high)) * 1.04;
    const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, String(v));
      return e;
    };
    const y = (v: number): number => Math.round((HIGH - (v / Math.max(1e-12, top)) * HIGH) * 100) / 100;
    let path = `M0 ${HIGH}`;
    let line = '';
    for (let q = 0; q < COLUMNS; q++) {
      path += `L${q} ${y(bars[q]!)}L${q + 1} ${y(bars[q]!)}`;
      if (most[q]! < Infinity) line += `${line && most[q - 1]! < Infinity ? 'L' : 'M'}${q} ${y(most[q]!)}L${q + 1} ${y(most[q]!)}`;
    }
    const svg = el('svg', { viewBox: `0 0 ${COLUMNS} ${HIGH}`, preserveAspectRatio: 'none', style: `display:block;width:100%;height:${HIGH}px;overflow:hidden` });
    svg.append(el('path', { d: `${path}L${COLUMNS} ${HIGH}Z`, style: 'fill:var(--accent-soft);stroke:var(--accent);stroke-width:1.2', 'vector-effect': 'non-scaling-stroke' }));
    if (line) svg.append(el('path', { d: line, style: 'fill:none;stroke:var(--danger);stroke-width:1.6;stroke-dasharray:6 3', 'vector-effect': 'non-scaling-stroke' }));
    const [a, b] = [say(u, k, high), say(u, k, limit)];
    const text = k === 'kw' ? (limit ? `깎는 시간에 따른 동력(가장 큰 값 ${a}). 끊은 선은 기계의 한도(${b}까지)` : `깎는 시간에 따른 동력(가장 큰 값 ${a})`) : limit ? `깎는 시간에 따른 토크(가장 큰 값 ${a}). 끊은 선은 기계의 한도(${b}까지)` : `깎는 시간에 따른 토크(가장 큰 값 ${a})`;
    return h('div', {}, h('div', { role: 'img', 'aria-label': text }, svg), h('p', { class: 'hint', 'aria-hidden': 'true' }, text));
  }

  let solved: Solved | null = null;
  function show(): void {
    if (!facts) return;
    versus.replaceChildren();
    const { s, m: spindle, tools } = chosen(d.name);
    csv.disabled = true;
    solved = null;
    if (!s.kc) {
      told.textContent = '재료의 비절삭 저항 kc1을 넣으면 셈합니다.';
      return out.replaceChildren();
    }
    const r = (solved = solve(d, facts, s, spindle, tools));
    const u = unitsOf(d);
    const lacks = lackSays(d, r);
    const notes = [...(lacks.length ? [h('h3', { class: 'ce-head' }, '셈하지 못한 것'), h('ul', { class: 'rs-why' }, ...lacks.map((x) => h('li', {}, x)))] : [])];
    if (!r.tools.length) {
      told.textContent = '셈할 수 있는 절삭 이동이 없습니다.';
      return out.replaceChildren(...notes);
    }
    told.textContent = headline(r);
    const top = r.lines.slice(0, TOP);
    const color = h('button', { class: 'btn small', type: 'button' }, '3D의 길에 색으로 보기');
    color.addEventListener('click', () => {
      const f = facts!;
      leave();
      // 635차: 여러 면이면 다 깎은 모양에 칠한다. 면 하나만 깎은 소재는 다른 면의 길을 가린다(합칠 수 없으면 그대로)
      if ((f.bites?.sides?.faces ?? 0) > 1) view.setOptions({ face: 'whole' });
      view.paint(ribbon(f, r, u));
    });
    const other = h('button', { class: 'btn small', type: 'button' }, '앞 판과 견주기…');
    other.addEventListener('click', () => pick((f) => void against(f)));
    out.replaceChildren(
      h('h3', { class: 'ce-head' }, r.limited ? '한도를 가장 많이 쓰는 줄' : '동력이 가장 많이 드는 줄'),
      h('ul', { class: 'rs-why' }, ...top.map((x) => h('li', {}, go(x.cut.move), ' ', ...lineSays(d, u, s, x)))),
      ...(r.over > top.length ? [h('p', { class: 'hint' }, `… ${fmtInt(r.over - top.length)}개 더`, ' ', h('span', {}, '모든 줄은 CSV에 있습니다.'))] : []),
      graph(r, u, 'kw'),
      graph(r, u, 'nm'),
      h('div', { class: 'table-wrap' }, toolTable(d, u, r, go, 'grid ce-table')),
      h('p', { class: 'share-actions' }, ...(facts.strip.count ? [color] : []), other),
      ...(facts.guessed ? [h('p', { class: 'ce-note' }, GUESSED)] : []),
      ...(r.fast ? [h('p', { class: 'ce-note' }, '토크 표보다 빠른 회전수가 있습니다. 거기서는 표의 마지막 줄의 동력이 이어지는 것으로 봤습니다.')] : []),
      ...notes,
      ...ABOUT.map((t) => h('p', { class: 'ce-note' }, t)),
      ...sideSays(facts).map((t) => h('p', { class: 'ce-note' }, t)),
      ...(facts.bites ? [h('p', { class: 'ce-note' }, '한도에 맞춰 F를 고친 파일은 「깎는 양에 맞춰 이송 고치기」에서 짓습니다.')] : []),
    );
    csv.disabled = false;
  }
  csv.addEventListener('click', () => solved && withExport('동력과 토크 CSV로 저장', (x) => x.savePower(d, powerTables(d, solved!, unitsOf(d), chosen(d.name).s))));

  // ── 앞 판과 ──
  async function against(file: File): Promise<void> {
    job?.abort();
    const { signal } = (job = new AbortController());
    versus.replaceChildren();
    const again = (): void => void (told.textContent = solved ? headline(solved) : '');
    const tell = busy('깎아 보는 중입니다.');
    try {
      const client = new ParseWorkerClient();
      signal.addEventListener('abort', () => client.dispose());
      const opts = { ...settingsOpenOptions(app.settings), ...(nc.kind === 'gcode' ? { dialect: nc.dialect, lathe: !!nc.lathe } : {}) };
      // 선반의 공구 표와 척은 문서의 이름마다 기억한다: 앞 판도 지금 문서의 것으로 깎는다
      const old = createDoc(d.name, file.size, await client.open(file.name, await file.arrayBuffer(), opts).finally(() => client.dispose()), opts);
      if (signal.aborted) return;
      const got = old.nc ? await view.aside(old).power(old, tell, signal) : null;
      if (signal.aborted) return;
      again();
      if (!got || typeof got === 'string') return versus.replaceChildren(h('p', { class: 'ud-error' }, got || 'G-code · Heidenhain 프로그램만 견줍니다.'));
      const now = chosen(d.name);
      if (!solved || !now.s.kc) return;
      const [was, is, u] = [solve(old, got, now.s, now.m, now.tools), solved, unitsOf(d)];
      const th = (t: string): HTMLElement => h('th', { class: 'num' }, t);
      const cell = (t: ToolPeak | undefined, k: 'kw' | 'nm'): HTMLElement => h('td', { class: 'num', translate: 'no' }, t ? sig(t[k][k] * u.of[k]) : '—');
      const of = (r: Solved, n: number): ToolPeak | undefined => r.tools.find((t) => t.tool === n);
      const list = [...new Set([...was.tools, ...is.tools].map((t) => t.tool))];
      versus.replaceChildren(
        h('h3', { class: 'ce-head' }, h('span', {}, '앞 판'), ' ', h('span', { translate: 'no' }, file.name), ' → ', h('span', {}, '이 프로그램')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'grid ce-table', 'aria-label': '앞 판과 이 프로그램의 가장 큰 동력과 토크' }, h('thead', {}, h('tr', {}, h('th', {}, '공구'), th(`동력(${u.name.kw}): 앞 판`), th('지금'), th(`토크(${u.name.nm}): 앞 판`), th('지금'))), h('tbody', {}, ...list.map((n) => h('tr', {}, h('td', { class: 'wrap' }, toolSpan(of(is, n) ? d : old, n)), cell(of(was, n), 'kw'), cell(of(is, n), 'kw'), cell(of(was, n), 'nm'), cell(of(is, n), 'nm')))))),
        h('p', { class: 'ce-note' }, h('span', {}, `한도를 넘는 줄: 앞 판 ${fmtInt(was.over)}개, 지금 ${fmtInt(is.over)}개.`), ' ', h('span', {}, '앞 판도 지금의 소재 상자와 공구 표로 쟀습니다. 번호가 같은 공구끼리 견줍니다.')),
      );
      versus.scrollIntoView?.({ block: 'nearest' });
    } catch (e) {
      if (signal.aborted) return;
      again();
      console.error(e);
      versus.replaceChildren(h('p', { class: 'ud-error' }, mixSpan(mix`앞 판을 재지 못했습니다: ${errorParts(e)}`)));
    }
  }

  // ── 재기 ──
  void (async () => {
    const { signal } = (job = new AbortController());
    try {
      const got = await view.power(d, busy('길을 따라 무는 양을 재는 중입니다.'), signal);
      if (signal.aborted) return;
      if (!got) return leave();
      if (typeof got === 'string') return void (told.textContent = got);
      facts = got;
      job = null;
      fill();
      show();
      if (document.activeElement === no) form.querySelector<HTMLInputElement>('input[aria-label^="비절삭"]')?.focus({ preventScroll: true });
    } catch (e) {
      if (signal.aborted) return;
      console.error(e);
      told.replaceChildren(mixSpan(mix`무는 양을 재지 못했습니다: ${errorParts(e)}`));
    }
  })();
}

function pick(run: (f: File) => void): void {
  const input = h('input', { type: 'file', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.remove();
    if (f) run(f);
  });
  document.body.append(input);
  input.click();
}

/** 길을 동력의 색으로 칠한 띠. 두 쪽으로 세우면(선반) 토막마다 띠가 둘이다 */
function ribbon({ strip: t }: PowerFacts, r: Solved, u: Units): Parameters<SimView['paint']>[0] {
  const top = r.power.reduce((n, p) => Math.max(n, p.kw), 0);
  const mesh = stripMesh(t, '동력으로 칠한 길', (p) => {
    const at = r.cuts.of[p]!;
    return at < 0 || t.air(p) ? AIR_RGBA : rampColor(r.power[at]!.kw / Math.max(1e-12, top));
  });
  return { force: true, mesh, top: say(u, 'kw', top) };
}
/** 길의 토막마다 그 면에 놓인 색 띠 */
export function stripMesh(t: PowerFacts['strip'], name: string, color: (p: number) => readonly number[]): NonNullable<Parameters<SimView['paint']>[0]>['mesh'] {
  const [lo, hi] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (let p = 0; p < t.count; p++)
    for (const q of t.at(p))
      for (const a of [0, 1, 2]) [lo[a], hi[a]] = [Math.min(lo[a]!, q[a]!), Math.max(hi[a]!, q[a]!)];
  const origin = [...t.at(0)[0]] as [number, number, number];
  const half = [0, 1, 2].reduce((n, a) => Math.max(n, (hi[a]! - lo[a]!) / 160), t.cell / 2);
  const each = t.ups(0).length;
  const [positions, colors, indices] = [new Float32Array(t.count * each * 12), new Float32Array(t.count * each * 16), new Uint32Array(t.count * each * 6)];
  const cross = (a: readonly number[], b: readonly number[]): number[] => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const size = (v: readonly number[]): number => Math.hypot(v[0]!, v[1]!, v[2]!);
  for (let p = 0, n = 0; p < t.count; p++) {
    const [s, e] = t.at(p);
    const c = color(p);
    const go = [0, 1, 2].map((a) => e[a]! - s[a]!);
    for (const up of t.ups(p)) {
      // 세우는 쪽을 따라 가면(곧장 내려감) 거기에 직교한 아무 쪽
      let w = cross(up, go);
      if (!(size(w) > 1e-9 * Math.max(1, size(go)))) w = cross(up, Math.abs(up[1]!) < 0.9 ? [0, -1, 0] : [0, 0, 1]);
      const k = half / size(w);
      for (const [i, [q, side]] of ([[s, 1], [s, -1], [e, -1], [e, 1]] as const).entries()) {
        positions.set([0, 1, 2].map((a) => q[a]! + w[a]! * k * side + up[a]! * half * t.lift - origin[a]!), n * 12 + i * 3);
        colors.set(c, n * 16 + i * 4);
      }
      indices.set([0, 1, 2, 0, 2, 3].map((i) => i + n * 4), n * 6);
      n++;
    }
  }
  return { id: 'sim-feed', name, group: '깎인 소재', positions, colors, indices, color: [1, 1, 1, 1], origin, triangleEdges: false };
}

// ───────────────────────── 종이와 표 ─────────────────────────

/** 작업 시트에 싣는 것(이 문서에 재료를 넣어 둔 때만). 그만두면 null */
export async function printPower(view: SimView, d: NcDoc, tell: (percent: number) => void, signal: AbortSignal): Promise<HTMLElement[] | null> {
  const { s, m, tools, stuff, spindle } = chosen(d.name);
  if (!s.kc) return [];
  const title = h('h2', {}, '깎는 힘과 동력');
  const note = (...c: (Node | string)[]): HTMLElement => h('p', { class: 'sheet-note' }, ...c);
  const f = await view.power(d, tell, signal);
  if (!f) return null;
  if (typeof f === 'string') return [title, note(f)];
  const r = solve(d, f, s, m, tools);
  const u = unitsOf(d);
  const at = (move: number): Node => mixSpan(lineAtLabel(d, d.nc!.moves.line[move]!));
  const top = r.lines.filter((x) => x.times > 1).slice(0, TOP);
  return [
    title,
    ...(r.tools.length ? [toolTable(d, u, r, at, null), note(h('b', {}, headline(r)))] : [note('셈할 수 있는 절삭 이동이 없습니다.')]),
    ...(top.length ? [h('ul', {}, ...top.map((x) => h('li', {}, at(x.cut.move), ' · ', ...lineSays(d, u, s, x))), r.over > top.length ? h('li', {}, `… ${fmtInt(r.over - top.length)}개 더`) : null)] : []),
    note(...given(stuff, s, spindle, m, u)),
    ...(f.guessed ? [note(GUESSED)] : []),
    ...sideSays(f).map((t) => note(t)),
    ...lackSays(d, r).map((x) => note(h('span', {}, '셈하지 못한 것'), ' — ', x)),
    ...ABOUT.map((t) => note(t)),
  ];
}

/** CSV의 표들: 공구마다, 줄마다 */
function powerTables(d: NcDoc, r: Solved, u: Units, s: Stuff): LoadCell[][][] {
  const m = d.nc!.moves;
  const three = (v: number): LoadCell => [v, places(v)];
  const at = (move: number): LoadCell => ({ line: m.line[move]! });
  const tool = (n: number): LoadCell[] => {
    const [text, named] = toolName(d, n);
    return named === undefined ? [{ file: text }, { file: d.nc!.tools.find((t) => t.number === n)?.name ?? '' }] : ['', { file: named }];
  };
  return [
    [
      ['번호', '이름', `동력(${u.name.kw})`, '동력 줄', `토크(${u.name.nm})`, '토크 줄', `힘(${u.name.newton})`, '힘 줄', '한도의 몇 %', '한도 줄'],
      ...r.tools.map((t): LoadCell[] => [...tool(t.tool), ...(['kw', 'nm', 'newton'] as const).flatMap((k) => [three(t[k][k] * u.of[k]), at(t[k].cut.move)]), t.most ? [t.most.times * 100, 0] : '', t.most ? at(t.most.cut.move) : '']),
    ],
    [
      ['줄', '번호', '이름', '회전수', `동력(${u.name.kw})`, `토크(${u.name.nm})`, `힘(${u.name.newton})`, '걸린 한도', '한도의 몇 %', '한도에 맞는 F'],
      ...r.lines.map((x): LoadCell[] => [at(x.cut.move), ...tool(x.tool), [x.cut.spin, 0], ...(['kw', 'nm', 'newton'] as const).map((k) => three(x[k] * u.of[k])), x.times ? WHAT[x.what] : '', x.times ? [x.times * 100, 0] : '', x.times > 1 ? three(m.feed[x.cut.move]! * feedFor(x.times * x.cut.over, s)) : '']),
    ],
    [['셈하지 못한 것', '토막 수', '처음 줄'], ...[...r.cuts.lack].map(([k, v]): LoadCell[] => [LACK[k], [v.count, 0], at(v.move)])],
  ];
}

/** 643차: 돌리기 전 확인의 한 줄(check-ui.ts). 재료나 한도를 넣지 않았으면 재지 않아도 답이 나온다(facts = null로 묻고, null을 돌려주면 재야 한다) */
export function powerCheck(d: NcDoc, facts: PowerFacts | string | null): CheckLine | null {
  const { s, m, tools, stuff, spindle } = chosen(d.name);
  const blind = (t: string): CheckLine => checkLine('power', { looked: false, count: 0, seen: [], gaps: [[t]] });
  if (!s.kc) return blind('재료의 비절삭 저항(kc)을 넣지 않았습니다. 깎기 탭의 「깎는 힘과 동력」에 넣으십시오.');
  if (!hasLimit(m) && !Object.values(tools).some((t) => t.force)) return blind('견줄 한도가 없습니다. 깎기 탭의 「깎는 힘과 동력」에 기계의 동력과 토크, 또는 공구가 견딜 힘을 넣으십시오.');
  if (!facts) return null;
  if (typeof facts === 'string') return blind(facts);
  const r = solve(d, facts, s, m, tools);
  const u = unitsOf(d);
  const name = (t: number): string => toolName(d, t)[0];
  const free = r.tools.filter((t) => !t.most).map((t) => name(t.tool));
  const top = r.lines[0];
  const full = m.table.length > 0;
  const gaps: Mixed[] = [
    ...(free.length ? [mix`한도를 넣지 않아 견주지 않은 공구: ${fileList(free)}`] : []),
    ...(hasLimit(m) && !m.kw && !full ? [['기계의 동력을 넣지 않아 토크로만 견줬습니다.']] : []),
    ...(hasLimit(m) && !m.nm && !full ? [['기계의 토크를 넣지 않아 동력으로만 견줬습니다. 회전수가 낮으면 토크가 먼저 모자랍니다.']] : []),
    ...[...r.cuts.lack].map(([k, v]) => joinMixed([['셈하지 못한 것'], [LACK[k]], fileList([...v.tools].map(name))])),
    ...(facts.guessed ? [[GUESSED]] : []),
    ...(facts.bites?.sides?.loose ? [[`어느 면에도 넣지 못한 절삭 이동 ${fmtInt(facts.bites.sides.loose)}개는 재지 않았습니다. 회전축과 함께 도는 이동, 방향을 모르는 이동입니다.`]] : []),
    ...(r.fast ? [['회전수가 토크 표의 마지막 줄보다 빠른 데가 있어, 그 뒤는 같은 동력으로 봤습니다.']] : []),
  ];
  return checkLine('power', {
    there: r.tools.length + r.cuts.lack.size > 0,
    looked: r.tools.some((t) => t.most),
    count: r.over,
    seen: [
      joinMixed([[{ file: stuff }], [{ file: spindle }]]),
      ...(top && !r.over && top.times ? [joinMixed([[`한도를 가장 많이 쓰는 데 ${fmtNum(top.times * 100, 0)}%`], [WHAT[top.what]], [`줄 ${fmtInt(d.nc!.moves.line[top.cut.move]! + 1)}`]])] : []),
    ],
    worst: top && r.over ? { line: d.nc!.moves.line[top.cut.move]!, text: joinMixed([[{ file: name(top.tool) }], [WHAT[top.what]], [{ file: say(u, top.what, top[top.what]) }], [`한도 ${say(u, top.what, top.limit)}의 ${fmtNum(top.times * 100, 0)}%`]]) } : null,
    gaps,
  });
}