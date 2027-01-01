/**
 * 623차: 공구 탭의 「공구 준비표와 수명」 — 누를 때 받는 조각(셈은 src/kit.ts, 필요한 길이는 깎기 조각 sim.ts needs).
 *
 * - 파일이 적은 것, 사용자가 깎기 탭의 공구 표에 넣은 것, 끝까지 깎아 잰 것을 가른다. 모르는 것은 비운다.
 * - 앱이 권하는 수명은 없다. 재질마다 이름을 붙여 공구마다의 수명을 이 브라우저에 기억하고 파일로 주고받는다.
 * - 624차: 더한 프로그램의 길이도 잰다(그 파일을 다시 읽어 그 프로그램의 소재로 깎는다). 공구 하나는 모든 프로그램에 닿아야 하므로 가장 긴 것을 적는다.
 * - 값을 고치면 답만 다시 그린다(칸을 다시 만들면 옮겨 가던 초점이 사라진다).
 * - 화면 · 종이(printKit) · CSV(kitTables)가 같은 줄과 같은 말을 쓴다.
 */
import './edit.css';
import { LIFE_BY, idOf, passOf, planOf, pocketsOf, spent, toolsFor, usesOf, type IdBy, type KitPiece, type KitPlan, type KitUse, type Life, type LifeBy } from '../kit';
import { simToolRows, usedTools } from '../sim/setup';
import type { TurnToolTable } from '../sim/turn-setup';
import type { SimToolRow, SimToolTable } from '../sim/tool';
import { sourceLine } from '../text';
import { formatDuration, totalTime } from '../view/playback';
import { bookBar, readBook, type Book } from './book-ui';
import { lineOf as checkLine, type CheckLine } from './check-doc';
import { ParseWorkerClient } from './client';
import { compLost, compOf, lineIn, type Comp } from './comp-ui';
import { docLate } from './core';
import { createDoc, lineAtLabel, unitLabel, type NcDoc } from './doc';
import { h, loadDone, loadFailed, mixSpan, putLive, toast } from './dom';
import { TOOLS_KEY, TURN_KEY, readJson } from './faces';
import { fileList, mix, type Mixed } from './filetext';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import type { LoadCell } from './load-ui';
import { pickFiles, readNum, type InfoPanel } from './panel-info';
import { errorParts, type NcPayload } from './protocol';
import { plain, saveValue, settingsOpenOptions, type NcSettings } from './settings';
import type { KitCut } from './sim';
import { spanOf, type Span } from './span';

const SAVE = '공구 준비표 CSV로 저장';
const POSITIVE = '0보다 큰 수를 넣으십시오.';
const VALUE = [0.01, 1e5, '0.01~100,000 사이의 수를 넣으십시오.'] as const;
const COUNT = [1, 1e6, '1~1,000,000 사이의 수를 넣으십시오.'] as const;
/** 작업 시트에 적는, 부품 가운데서 가는 자리의 수(공구마다) */
const PRINTED = 12;
const SHOWN = 8;

// ───────────────────────── 기억하는 수명 ─────────────────────────

const KEY = 'opencad-nc.toollife';
type Lives = Record<string, Life>;
const lifeOf = (v: unknown): Life | null => (plain(v) && LIFE_BY.includes(v.by as LifeBy) && typeof v.value === 'number' && v.value > 0 && v.value < 1e9 ? { by: v.by as LifeBy, value: v.value } : null);
const livesOf = (v: unknown): Lives =>
  plain(v)
    ? Object.fromEntries(
        Object.entries(v).flatMap(([k, x]) => {
          const l = lifeOf(x);
          return l ? [[k, l]] : [];
        }),
      )
    : {};
interface Store extends Book<Lives> {
  /** 기계의 공구 자리 수(모르면 null) */
  slots: number | null;
}
function read(): Store {
  const { use, list, stored } = readBook(KEY, livesOf);
  const n = stored.slots;
  return { use, list, slots: typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= COUNT[1] ? n : null };
}
let store: Store | null = null;
const lives = (): Store => {
  store ??= read();
  if (!store.use) {
    const use = `${uiText('재질')} 1`;
    store = { ...store, use, list: { [use]: {} } };
  }
  return store;
};
function put(next: Partial<Store>): void {
  const was = lives();
  store = { ...was, ...next };
  saveValue(KEY, store, was, read);
}
// 다른 탭이 바꾼 것을 다음에 그릴 때 읽는다
window.addEventListener('storage', (e) => {
  if (e.key === KEY || e.key === null) store = null;
});

// ───────────────────────── 프로그램마다의 공구 ─────────────────────────

export interface KitTool {
  number: number;
  /** 파일이 적은 이름(없으면 빈 글) */
  name: string;
  row: SimToolRow;
  id: string;
  by: IdBy;
  /** 모든 프로그램에서 하나로 세는 이름: 한 프로그램이 같은 공구를 두 번호로 부르면 저마다 */
  key: string;
  use: KitUse;
  /** 공구 끝이 깎으며 가장 깊이 간 높이 */
  low?: number;
}
export interface Program {
  name: string;
  /** 638차: 부품 하나의 예상 시간(초). 이동 한도에서 멈춰 뒤를 읽지 않았으면 cut 알림이 notices에 있다 */
  sec: number;
  nc: Pick<NcPayload, 'units' | 'lathe' | 'notices'>;
  tools: KitTool[];
  parts: number | null;
  /** 639차: 공구를 바꾸는 수와, 그 가운데 예상 시간에 든 초(기계의 교환 시간을 넣지 않았으면 0) */
  swaps: [count: number, sec: number];
  /** 보정 값을 몰라 적힌 길로 잰 데가 있음 */
  lost: boolean;
  /** 642차: 깎는 범위와 파일이 적은 소재(모르면 null) */
  span: Span | null;
  /** 잰 길이. 글이면 재지 못한 까닭, 아직 재지 않았으면 null */
  cut: KitCut | string | null;
  /** 624차: 길이를 잴 때 다시 읽을 파일(더한 프로그램) */
  file?: File;
}
function toolsIn(nc: NcPayload, rows: readonly SimToolRow[], comp: Comp | null): KitTool[] {
  const uses = new Map(usesOf(nc, comp?.via ?? null).map((u) => [u.tool, u]));
  const same = new Map<string, number>();
  return rows.flatMap((row): KitTool[] => {
    const use = uses.get(row.number);
    if (!use) return [];
    const name = nc.tools.find((t) => t.number === row.number)?.name ?? '';
    const { id, by } = idOf(row, name, nc.units);
    const n = (same.get(id) ?? 0) + 1;
    same.set(id, n);
    return [{ number: row.number, name, row, id, by, key: n > 1 ? `${id}#${n}` : id, use, low: nc.tools.find((t) => t.number === row.number)?.cutMin?.[2] }];
  });
}
const rowsOf = (nc: NcPayload): SimToolRow[] => simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(nc.moves.tool, nc.moves.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, readJson<SimToolTable>(TOOLS_KEY, {}));

/** 625차: 합치기가 쓰는 공구의 이름표 · 치수(파일이 적은 것과 이 브라우저에 넣은 것) */
export const toolsOf = (nc: NcPayload): KitTool[] => toolsIn(nc, rowsOf(nc), null);
/** 넣어 둔 기계의 공구 자리 수 */
export const kitSlots = (): number | null => lives().slots;

interface Open {
  /** main을 지은 해석과 공구 표 · 보정 */
  nc: NcPayload;
  sig: string;
  main: Program;
  others: Program[];
  paper: boolean;
  job: { percent: number; stop: AbortController } | null;
  /** 지금 화면의 표와 재는 상태를 다시 그린다 */
  show(): void;
  /** 모든 프로그램의 표를 다시 그린다 */
  paint(): void;
  /** 묶음을 다시 그린다(파일을 읽는 사이 탭을 옮겼다 왔으면 새 묶음을) */
  again(): void;
  /** 다른 프로그램을 읽는 중 */
  adding: boolean;
}
const open = new WeakMap<NcDoc, Open>();
export const kitOn = (d: NcDoc): boolean => open.has(d);
export const kitPaper = (d: NcDoc): boolean => !!open.get(d)?.paper;

/** 655차: 깎기 탭의 선반 공구에 넣어 둔 값(절단 바이트의 폭) */
function turningOf(name: string): TurnToolTable {
  const all = readJson<unknown>(TURN_KEY, {});
  const mine = plain(all) && Object.hasOwn(all, name) ? all[name] : null;
  return plain(mine) ? (Object.fromEntries(Object.entries(mine).filter(([k, v]) => k !== 'hold' && plain(v))) as TurnToolTable) : {};
}
/** 지금 해석 · 공구 표 · 반경 보정으로 */
function current(d: NcDoc): Open {
  const nc = d.nc!;
  const rows = rowsOf(nc);
  const comp = compOf(nc, rows, d.compAs ?? null, lineIn(d));
  const turning = turningOf(d.name);
  const sig = JSON.stringify([rows, comp?.key, nc.lathe && turning]);
  const was = open.get(d);
  if (was?.nc === nc && was.sig === sig) return was;
  const main: Program = { name: d.name, sec: totalTime(nc.timeline), nc, tools: toolsIn(nc, rows, comp), swaps: [nc.stats.toolChanges, nc.stats.toolChangeTime], parts: was?.main.parts ?? null, lost: compLost(comp), span: spanOf(nc, turning), cut: null };
  const now: Open = { nc, sig, main, others: was?.others ?? [], paper: was?.paper ?? false, job: null, show: () => {}, paint: () => {}, again: () => {}, adding: false };
  was?.job?.stop.abort();
  // 공구 표가 바뀌었으면 더한 프로그램도 다시 재야 한다(자루와 홀더의 치수가 든 값이다)
  for (const x of now.others) x.cut = null;
  open.set(d, now);
  return now;
}
export function startKit(d: NcDoc): void {
  current(d);
}

// ───────────────────────── 말 ─────────────────────────

interface Words {
  u: string;
  inch: boolean;
  /** 수명의 단위마다의 이름과, 화면의 1이 셈의 몇인가 */
  by: Record<LifeBy, [text: string, unit: number]>;
  /** 셈한 양을 화면의 말로 */
  much(v: number, by: LifeBy): string;
}
const words = (d: NcDoc): Words => {
  const inch = d.nc!.units === 'inch';
  return { u: unitLabel(d.scene.units), inch, by: { min: ['분', 1], len: inch ? ['ft', 304.8] : ['m', 1000], holes: ['구멍 수', 1] }, much: (v, by) => (by === 'min' ? `${sig(v)}분` : by === 'holes' ? `구멍 ${fmtNum(v)}개` : inch ? `${sig(v / 304.8)} ft` : `${sig(v / 1000)} m`) };
};
const size = (v: number, w: Words): string => fmtNum(v, w.inch ? 3 : 2);
/** 유효 숫자 셋 */
const sig = (v: number): string => fmtNum(v, Math.max(0, 2 - Math.floor(Math.log10(Math.max(v, 1e-6)))));
const file = (s: string): HTMLElement => h('span', { translate: 'no' }, s);
const numberOf = (t: KitTool): Node => (t.number >= 100000 ? file(t.name || '—') : file(`T${t.number}`));
const KIND = { flat: '평 엔드밀', ball: '볼 엔드밀', bull: '불 노즈', drill: '드릴·V 날' } as const;
type Says = (Node | string)[];
const join = (l: Readonly<Says>): Node[] => l.flatMap((x, i) => [...(i ? [document.createTextNode(' · ')] : []), typeof x === 'string' ? h('span', {}, x) : x]);
const small = (...c: (Node | string)[]): HTMLElement => h('div', { class: 'ce-note' }, ...c);

/** 공구 하나의 지름 · 모서리 · 날 수. 파일에 없던 것은 그렇다고 */
function shapeOf(t: KitTool): Node[] {
  const { tool, diameterFrom, kindFrom, teeth, file: own } = t.row;
  if (diameterFrom === 'default') return [document.createTextNode('—')];
  const user = diameterFrom === 'user' || kindFrom === 'user' || (teeth > 0 && !own.teeth);
  return [
    file(`Ø${fmtNum(tool.diameter)}`),
    ...(kindFrom === 'default' ? [] : [' ', h('span', {}, KIND[tool.kind])].map((x) => (typeof x === 'string' ? document.createTextNode(x) : x))),
    ...(tool.kind === 'bull' ? [small(file(`R${fmtNum(tool.corner)}`))] : tool.kind === 'drill' && kindFrom !== 'default' ? [small(file(`${fmtNum(tool.angle)}°`)), ...(tool.tip ? [small(`끝 지름 ${fmtNum(tool.tip)}`)] : [])] : []),
    ...(teeth ? [small(h('span', {}, `날 ${fmtInt(teeth)}개`))] : []),
    ...(user ? [small(h('span', {}, '직접 넣음'))] : []),
  ];
}

/** 필요한 길이: 잰 값, 재지 못했으면 이만큼이면 되는 값(소재 윗면에서 공구 끝이 가장 깊이 간 데까지) */
interface Need {
  value: number;
  /** 잰 것이 아니라 이만큼이면 넉넉한 값 */
  most: boolean;
}
function needOf({ cut: got }: Program, t: KitTool, what: 'flute' | 'reach'): Need | null {
  if (!got || typeof got === 'string') return null;
  const v = got.needs.get(t.number)?.[what];
  if (v) return { value: v, most: false };
  const { low } = t;
  return got.top !== null && low !== undefined && got.top - low > 0 ? { value: got.top - low, most: true } : null;
}
const haveOf = (t: KitTool, what: 'flute' | 'reach'): number | undefined => (what === 'flute' ? t.row.tool.fluteLen : t.row.tool.holderAt);
const EPS = 0.005;
/** 모자란 길이(넉넉한 값밖에 모르면 모자란다고 하지 않는다) */
const shortBy = (p: Program, t: KitTool, what: 'flute' | 'reach'): number => {
  const [need, have] = [needOf(p, t, what), haveOf(t, what)];
  return need && !need.most && have !== undefined && need.value - have > EPS * (p.nc.units === 'inch' ? 1 / 25.4 : 1) ? need.value - have : 0;
};

/** 준비표. at = 그 이동의 줄을 적는 마디(화면은 누르는 것, 종이는 글) */
function prepTable(d: NcDoc, o: Open, at: (move: number) => Node, look: string | null): HTMLElement {
  const w = words(d);
  const { lathe } = o.nc;
  const length = (t: KitTool, what: 'flute' | 'reach'): HTMLElement => {
    const [need, have, miss] = [needOf(o.main, t, what), haveOf(t, what), shortBy(o.main, t, what)];
    return h(
      'td',
      { class: 'num' },
      need ? file(`${need.most ? '≤ ' : ''}${size(need.value, w)}`) : '—',
      ...(have === undefined ? [] : [small(h('span', {}, `있음 ${size(have, w)}`))]),
      ...(miss ? [small(h('b', {}, `${size(miss, w)} 모자람`))] : []),
    );
  };
  const heads = ['번호', '이름', `지름(${w.u})`, ...(lathe ? [] : [`필요한 날 길이(${w.u})`, `필요한 나온 길이(${w.u})`, 'H · D']), '쓰는 데', '깎는 시간', `깎는 길이(${w.by.len[0]})`, '구멍'];
  const nums = new Set(['H · D', '깎는 시간', '구멍', heads[2], ...heads.filter((x) => x.includes('길이'))]);
  const list = (v: number[]): string => (v.length ? v.join(', ') : '—');
  return h(
    'table',
    { class: look, 'aria-label': '공구 준비표' },
    h('thead', {}, h('tr', {}, ...heads.map((x) => h('th', { class: nums.has(x) ? 'num' : null }, x)))),
    h(
      'tbody',
      {},
      ...o.main.tools.map((t) => {
        const { use } = t;
        return h(
          'tr',
          {},
          h('td', {}, numberOf(t)),
          h('td', { class: 'wrap', translate: 'no', style: 'min-width:7.5em' }, t.number >= 100000 ? '' : t.name),
          h('td', { class: 'num' }, ...shapeOf(t)),
          ...(lathe ? [] : [length(t, 'flute'), length(t, 'reach'), h('td', { class: 'num', translate: 'no' }, `${list(use.h)} · ${list(use.d)}`)]),
          h('td', {}, at(use.calls[0]!), ...(use.calls.length > 1 ? [small(h('span', {}, `모두 ${fmtInt(use.calls.length)}번 부름`))] : [])),
          h('td', { class: 'num' }, use.sec > 0 ? timeText(use.sec) : '—', ...(use.blind > 0 ? [small(h('span', {}, '이송을 모르는 길은 뺌'))] : [])),
          h('td', { class: 'num' }, sig(spent(use, 'len', w.inch) / w.by.len[1])),
          h('td', { class: 'num' }, use.holes ? fmtInt(use.holes) : '—'),
        );
      }),
    ),
  );
}
const timeText = (sec: number): string => (sec < 0.05 ? `0:0${sec.toFixed(3)}` : formatDuration(sec));

// ───────────────────────── 수명과 교체 ─────────────────────────

/** 공구 하나가 한 프로그램에서 */
interface Wear {
  prog: Program;
  tool: KitTool;
  life: Life | null;
  used: number;
  plan: KitPlan | null;
}
const programs = (o: Open): Program[] => [o.main, ...o.others];
function wearOf(prog: Program, tool: KitTool): Wear {
  const { use, list } = lives();
  const life = list[use]![tool.id] ?? null;
  const inch = prog.nc.units === 'inch';
  const cost = life ? tool.use.pieces.map((q) => spent(q, life.by, inch)) : [];
  return { prog, tool, life, used: life ? spent(tool.use, life.by, inch) : 0, plan: life && planOf(cost, tool.use.pieces.map((q) => q.rank), life.value) };
}
/** 공구를 부른 줄을 이만큼 앞까지 찾는다 */
const BACK = 20;
const [CALL, TOOL] = [/(?:^|[^A-Z])(?:M0*6(?!\d)|TOOL CALL)/i, /(?:^|[^A-Z])T\s*=?\s*["\d]/i];
/** 이동 at이 시작하는 줄. 거기서 공구를 부르면 부르는 줄(M6 · TOOL CALL, 없으면 T): 공구를 바꾼 뒤의 줄에서 멈추면 늦다 */
function lineOf(nc: NcPayload, at: number): number {
  const { line, tool } = nc.moves;
  const own = line[at]!;
  if (at && tool[at - 1] === tool[at]) return own;
  const text = (l: number): string => sourceLine(nc.source, l).replace(/\([^)]*\)?/g, ' ');
  const was = at ? line[at - 1]! : -1;
  let least = Math.max(was + 1, own - BACK);
  // 637차: 글의 차례가 아니라 도는 차례로 찾는다. 부프로그램의 머리를 넘으면 다른 프로그램의 글이다: M30 뒤의 부프로그램에서 거슬러 가면 주 프로그램의 마지막 공구를 부르는 줄이 나왔다
  let head = own;
  while (head > least && !HEAD.test(text(head - 1))) head--;
  const jumped = own < was || head > least;
  if (jumped) least = head;
  for (const re of [CALL, TOOL]) for (let l = own; l >= least; l--) if (re.test(text(l))) return l;
  // 부르기 앞의 줄에서 공구를 바꿨다: 앞의 이동 뒤에서 부르는 줄까지
  if (jumped) {
    const calls: number[] = [];
    for (let l = was + 1; l <= was + BACK && l < nc.source.lineCount && !HEAD.test(text(l)); l++) {
      calls.push(l);
      if (SUB.test(text(l))) break;
    }
    for (const re of [CALL, TOOL]) for (const l of [...calls].reverse()) if (re.test(text(l))) return l;
    // 앞의 이동도 부프로그램의 것이면 부르는 줄을 모른다. 이 공구를 적은 줄이 하나뿐이면 그 줄이다
    const all: number[] = [];
    for (let l = 0; all.length < 2 && l < nc.source.lineCount; l++) {
      const n = Number(NAMED.exec(text(l))?.[1] ?? NaN);
      if (n === tool[at] || (nc.lathe && Math.floor(n / 100) === tool[at])) all.push(l);
    }
    if (all.length === 1) return all[0]!;
  }
  return own;
}
/** 프로그램과 부프로그램의 머리나 끝, 부프로그램을 부르는 줄 */
const HEAD = /^\s*(?:%|(?:N\d+\s*)?(?:O\d|:\d|PROC\b|M0*(?:2|17|30|99)(?!\d)|RET\b)|(?:\d+\s+)?(?:LBL|BEGIN|END)\b)|\bM0*(?:30|99)\s*$/i;
/** 공구의 번호를 적은 데(T3 · T0303 · TOOL CALL 3) */
const NAMED = /(?:^|[^A-Z])(?:T\s*=?\s*|TOOL CALL\s+)(\d{1,6})(?!\d)/i;
const SUB = /(?:^|[^A-Z])(?:M\s*0*9[78]|G\s*65)(?!\d)|CALL\s+(?:LBL|PGM)|^\s*(?:N\d+\s*)?L\d+/i;
const pieceAt = (x: Wear, k: number): KitPiece => x.tool.use.pieces[k]!;

/** 공구 하나의 답: 드는 몫, 몇 개마다 가는지 */
function wearSays({ used, life, plan }: Wear, w: Words): Says {
  if (!plan) return [life!.by === 'holes' ? '고정 사이클로 뚫은 구멍이 없어 이 수명으로는 셀 수 없음' : '깎는 양이 없거나 이송을 몰라 셀 수 없음'];
  return [
    h('span', {}, h('span', {}, '부품 하나에'), ' ', h('span', {}, w.much(used, life!.by)), ` (${fmtNum(plan.share * 100, plan.share < 0.1 ? 1 : 0)}%)`),
    h('b', {}, plan.every ? `부품 ${fmtInt(plan.every)}개마다 교체` : plan.over.length ? `부품 하나에 공구 ${fmtInt(plan.per)}개 넘게` : `부품 하나에 공구 ${fmtInt(plan.per)}개`),
  ];
}
/** 갈 자리 하나 */
function cutSays(o: Open, x: Wear, k: number): Says {
  const p = pieceAt(x, k);
  const pass = passOf(o.nc.moves, p.at);
  return [
    '이 줄 앞에서 교체',
    ...(pass > 1 ? [`이 줄을 ${fmtInt(pass)}번째 지날 때`] : []),
    ...(p.rank === 2 ? ['프로그램이 이 공구를 부르는 자리'] : p.rank === 0 ? ['되풀이나 고정 사이클의 가운데라, 이 줄부터 바로 다시 시작할 수 없음'] : []),
  ];
}
const overSays = (x: Wear, k: number): string => `여기서 시작하는 길 하나가 수명의 ${fmtNum(spent(pieceAt(x, k), x.life!.by, x.prog.nc.units === 'inch') / x.life!.value, 2)}배. 공구를 소재에서 빼는 데가 없어 갈 자리를 찾지 못함`;

/** 모든 프로그램에서 하나로 세는 공구 */
interface Joined {
  key: string;
  tool: KitTool;
  units: 'mm' | 'inch';
  wears: Wear[];
  /** 만들 개수를 모두 넣었고 수명을 알면 드는 공구 수 */
  count: number | null;
  /** 수명을 넘는 길이 있어 적어도 이만큼 */
  least: boolean;
}
function joined(o: Open): Joined[] {
  const by = new Map<string, Joined>();
  for (const prog of programs(o))
    for (const tool of prog.tools) {
      const x = wearOf(prog, tool);
      // 번호뿐인 공구는 다른 프로그램의 것과 같은지 모른다
      const key = tool.by === 'number' ? `${programs(o).indexOf(prog)} ${tool.key}` : tool.key;
      const at = by.get(key);
      if (at) at.wears.push(x);
      else by.set(key, { key, tool, units: prog.nc.units, wears: [x], count: null, least: false });
    }
  for (const j of by.values()) {
    const ok = j.wears.every((x) => x.life && x.prog.parts);
    j.count = ok ? toolsFor(j.wears.map((x) => [x.prog.parts!, x.plan?.share ?? 0, x.plan?.per ?? 0])) : null;
    j.least = j.wears.some((x) => x.plan?.over.length);
  }
  return [...by.values()];
}
const countText = (j: Joined): string => (j.count === null ? '—' : `${j.least ? '≥ ' : ''}${fmtInt(j.count)}`);

/** 한 프로그램에서 같은 공구를 두 번호로 부르는 것 */
function twins(prog: Program): KitTool[][] {
  const by = new Map<string, KitTool[]>();
  for (const t of prog.tools) if (t.by !== 'number') by.set(t.id, [...(by.get(t.id) ?? []), t]);
  return [...by.values()].filter((l) => l.length > 1);
}
/** 프로그램마다 다른 공구인 번호 */
function clashes(o: Open): { number: number; on: [Program, KitTool][] }[] {
  const by = new Map<number, [Program, KitTool][]>();
  for (const p of programs(o)) for (const t of p.tools) if (t.number < 100000 && t.by !== 'number') by.set(t.number, [...(by.get(t.number) ?? []), [p, t]]);
  return [...by].filter(([, l]) => new Set(l.map(([, t]) => t.id)).size > 1).map(([number, on]) => ({ number, on }));
}
const pockets = (o: Open): number => pocketsOf(programs(o).map((p, i) => p.tools.map((t) => (t.by === 'number' ? `${i} ${t.id}` : t.id))));

/** 두 번호의 같은 공구, 갈리는 번호, 자리 수 */
function setupNotes(o: Open): Node[][] {
  const { slots } = lives();
  const out: Node[][] = [];
  for (const p of programs(o))
    for (const l of twins(p)) out.push(join([...(o.others.length ? [file(p.name)] : []), h('span', {}, ...l.flatMap((t, i) => [i ? ', ' : '', numberOf(t)])), l[0]!.by === 'name' ? '이름과 지름이 같은 공구를 번호 여럿으로 부름' : '이름은 없고 종류와 치수가 같은 공구를 번호 여럿으로 부름']));
  for (const c of clashes(o)) out.push(join([h('b', {}, file(`T${c.number}`)), '프로그램마다 다른 공구임', ...c.on.map(([p, t]) => h('span', {}, file(p.name), ': ', file(t.name || `Ø${fmtNum(t.row.tool.diameter)}`)))]));
  const n = pockets(o);
  out.push(join([`공구 자리 ${fmtInt(n)}개가 듦`, ...(slots ? [n > slots ? h('b', {}, `기계의 자리 ${fmtInt(slots)}개를 ${fmtInt(n - slots)}개 넘음`) : `기계의 자리는 ${fmtInt(slots)}개`] : [])]));
  return out;
}
const idText: Record<IdBy, string> = { name: '이름과 지름', size: '종류와 치수', number: '번호뿐' };

/** 624차: 모든 프로그램에 닿는 길이 하나. from = 그 길이가 드는 프로그램, left = 길이를 모르는 프로그램의 수. 길이는 mm */
interface Longest extends Need {
  from: Wear;
  left: number;
  short: number;
}
function longest(j: Joined, what: 'flute' | 'reach'): Longest | null {
  let best: Longest | null = null;
  let [left, short] = [0, 0];
  for (const x of j.wears) {
    const k = x.prog.nc.units === 'inch' ? 25.4 : 1;
    const need = needOf(x.prog, x.tool, what);
    if (!need) left++;
    else if (!best || need.value * k > best.value) best = { value: need.value * k, most: need.most, from: x, left: 0, short: 0 };
    short = Math.max(short, shortBy(x.prog, x.tool, what) * k);
  }
  return best && { ...best, left, short };
}
/** 길이를 하나라도 쟀나 */
const measured = (o: Open): boolean => programs(o).some((p) => p.cut && typeof p.cut !== 'string');

/** 모든 프로그램의 공구를 한 표로 */
function joinedTable(d: NcDoc, o: Open, list: readonly Joined[], look: string | null): HTMLElement {
  const w = words(d);
  const all = programs(o);
  const lengths = measured(o);
  const mm = w.inch ? 25.4 : 1;
  const length = (j: Joined, what: 'flute' | 'reach'): HTMLElement => {
    const x = longest(j, what);
    if (!x) return h('td', { class: 'num' }, '—');
    return h(
      'td',
      { class: 'num' },
      file(`${x.most ? '≤ ' : ''}${size(x.value / mm, w)}`),
      ...(j.wears.length > 1 ? [small(file(x.from.prog.name))] : []),
      ...(x.left ? [small(h('span', {}, `재지 못한 프로그램 ${fmtInt(x.left)}개`))] : []),
      ...(x.short ? [small(h('b', {}, `${size(x.short / mm, w)} 모자람`))] : []),
    );
  };
  return h(
    'table',
    { class: look, 'aria-label': '모든 프로그램의 공구' },
    h('thead', {}, h('tr', {}, h('th', {}, '이름'), h('th', { class: 'num' }, `지름(${w.u})`), h('th', {}, '프로그램과 번호'), ...(lengths ? [`필요한 날 길이(${w.u})`, `필요한 나온 길이(${w.u})`].map((x) => h('th', { class: 'num' }, x)) : []), h('th', { class: 'num' }, '부품마다 깎는 시간'), h('th', { class: 'num' }, '공구 수'))),
    h(
      'tbody',
      {},
      ...list.map((j) => {
        const { row, name, by } = j.tool;
        const k = (j.units === 'inch' ? 25.4 : 1) / (w.inch ? 25.4 : 1);
        return h(
          'tr',
          {},
          h('td', { class: 'wrap', style: 'min-width:6.5em' }, name ? file(name) : h('span', {}, row.kindFrom === 'default' ? '이름 없음' : KIND[row.tool.kind]), small(h('span', {}, idText[by]))),
          h('td', { class: 'num' }, row.diameterFrom === 'default' ? '—' : fmtNum(row.tool.diameter * k)),
          h('td', { class: 'wrap' }, ...j.wears.map((x) => h('div', {}, ...(all.length > 1 ? [file(x.prog.name), ' · '] : []), numberOf(x.tool)))),
          ...(lengths ? [length(j, 'flute'), length(j, 'reach')] : []),
          h('td', { class: 'num' }, ...j.wears.map((x) => h('div', {}, x.tool.use.sec > 0 ? timeText(x.tool.use.sec) : '—'))),
          h('td', { class: 'num' }, countText(j)),
        );
      }),
    ),
  );
}

/** 무엇을 어떻게 셈했는지 */
function about(o: Open): string[] {
  const all = programs(o);
  const cuts = all.flatMap((p) => (p.cut && typeof p.cut !== 'string' ? [{ p, cut: p.cut }] : []));
  const most = cuts.some(({ p }) => p.tools.some((t) => needOf(p, t, 'flute')?.most || needOf(p, t, 'reach')?.most));
  return [
    '깎는 시간은 깎는 이송으로 움직인 길이를 적힌 이송으로 나눈 것입니다. 다가가고 물러나는 이송과 허공을 지난 이송도 들고, 급속 · 휴지 · 공구 교환 · 가속은 들지 않습니다. 구멍은 고정 사이클로 뚫은 것만 셉니다.',
    ...(all.some((p) => p.lost) ? ['반경 보정 값을 몰라, 보정을 켠 이동은 적힌 길로 쟀습니다.'] : []),
    ...(all.some((p) => p.nc.notices.some((n) => n.kind === 'missing-program')) ? ['찾지 못한 부프로그램이 있습니다. 거기서 쓰는 공구와 시간은 들지 않았습니다.'] : []),
    ...(cuts.length ? ['필요한 길이는 깎기 탭의 소재와 공구로 끝까지 깎아, 자루와 홀더가 소재에 닿지 않는 가장 짧은 길이를 공구 끝에서 잰 것입니다. 여유는 더하지 않았고, 고정구에 닿는지는 보지 않았습니다. 자루 지름을 넣지 않았으면 날과 같은 굵기로 봅니다.'] : []),
    ...(most ? ['「≤」는 잰 값이 아닙니다. 홀더의 지름을 모르거나 칸보다 얇게 깎아 재지 못해, 소재 윗면에서 공구 끝이 가장 깊이 간 데까지를 적었습니다. 그만큼이면 소재에 닿지 않습니다.'] : []),
    ...(cuts.some(({ p }) => p !== o.main) ? ['더한 프로그램은 그 프로그램에 적힌 공작물을, 없으면 절삭 범위를 소재로 보고 쟀습니다. 한 공구에 프로그램이 여럿이면 가장 긴 길이입니다.'] : []),
    ...(cuts.some(({ p }) => p.tools.some((t) => !needOf(p, t, 'flute'))) ? ['필요한 날 길이를 비운 공구는 이 소재에서 깎는 것이 보이지 않았습니다. 깎기 탭에서 소재 상자와 고른 면을 확인하십시오.'] : []),
    ...(cuts.some(({ cut }) => cut.from === '절삭 범위에서 추정') ? ['소재 상자를 절삭 범위에서 추정했습니다. 실제 소재가 더 높으면 길이도 더 있어야 합니다.'] : []),
    ...(cuts.some(({ cut }) => cut.left) ? ['깎지 않은 이동이 있어, 그 뒤의 이동은 필요한 길이에 넣지 않았습니다.'] : []),
  ];
}
const RULE = '수명이 부품 하나보다 길면 부품 사이에서만 갑니다. 짧으면 부품마다 새 공구로 시작해, 가장 적은 공구로 되는 자리에서 갑니다. 갈 자리는 공구가 급속으로 소재에서 나온 데이고, 프로그램이 그 공구를 부르는 자리를 먼저 고릅니다.';

// ───────────────────────── 화면 ─────────────────────────

let client: ParseWorkerClient | null = null;
/** 624차: 더한 프로그램을 다시 읽은 문서(글과 이동은 셈하는 동안만 든다) */
async function reread({ name, file: f }: Program, settings: NcSettings): Promise<NcDoc> {
  client ??= new ParseWorkerClient();
  const opts = settingsOpenOptions(settings);
  return createDoc(name, f!.size, await client.open(name, await f!.arrayBuffer(), opts), opts);
}
/** 다른 프로그램을 골라 더한다. 638차: 걸 차례 상자(queue-ui.ts)도 같은 목록에 더한다. done = 다 읽은 뒤 */
export function addPrograms(p: InfoPanel, d: NcDoc, done: () => void = () => {}): void {
  const o = current(d);
  // 워커 하나로 차례로 읽는다
  if (o.adding) return;
  pickFiles(p, (files) => {
    void (async () => {
      o.adding = true;
      client ??= new ParseWorkerClient();
      const opts = settingsOpenOptions(p.host.settings);
      for (const f of files) {
        try {
          const { nc: got } = await client.open(f.name, await f.arrayBuffer(), opts);
          if (!got) throw new Error('공구 경로가 있는 프로그램이 아닙니다.');
          const comp = compOf(got, rowsOf(got), null);
          // 글과 이동은 놓고 공구마다 센 것만 든다(갈 줄은 이 문서의 것만 적는다)
          o.others.push({ name: f.name, sec: totalTime(got.timeline), nc: { units: got.units, lathe: got.lathe, notices: got.notices }, tools: toolsIn(got, rowsOf(got), comp), swaps: [got.stats.toolChanges, got.stats.toolChangeTime], parts: null, lost: compLost(comp), span: spanOf(got, turningOf(f.name)), cut: null, file: f });
        } catch (e) {
          toast([mixSpan(mix`${{ file: f.name }}을(를) 더하지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error', 8000);
        }
      }
      o.adding = false;
      open.get(d)?.again();
      done();
    })();
  });
}
/** 연 프로그램과 더한 프로그램들 */
export const kitPrograms = (d: NcDoc): readonly Program[] => programs(current(d));
export function dropProgram(d: NcDoc, x: Program): void {
  const o = current(d);
  const at = o.others.indexOf(x);
  if (at >= 0) o.others.splice(at, 1);
}
/** 값을 고친 뒤 공구 탭의 묶음을 다시 그린다 */
export const kitAgain = (d: NcDoc): void => open.get(d)?.again();
/** 공구 하나를 가리키는 글(파일 글): T3 D10 END MILL ø10 */
export const toolText = (t: KitTool, bare = false): string => [...(t.number < 100000 && !bare ? [`T${t.number}`] : []), ...(t.name ? [t.name] : []), ...(t.row.diameterFrom === 'default' ? [] : [`ø${fmtNum(t.row.tool.diameter, 3)}`])].join(' ') || `T${t.number}`;

/** 639차: 지금 고른 재질의 이름과 공구마다의 수명(가공비 견적이 함께 쓴다). 고치면 공구 탭의 묶음도 바뀐다 */
export const kitStuff = (): string => lives().use;
export const kitLife = (t: KitTool): Life | null => lives().list[lives().use]![t.id] ?? null;
export function setKitLife(t: KitTool, life: Life | null): void {
  const { use, list } = lives();
  const { [t.id]: _, ...rest } = list[use]!;
  put({ list: { ...list, [use]: life ? { ...rest, [t.id]: life } : rest } });
}
/** 640차: 재질의 이름들. 견적에서 고르고, 받은 파일의 재질을 더한다 */
export const kitStuffs = (): string[] => Object.keys(lives().list);
export function useKitStuff(name: string, more: readonly string[] = []): void {
  const { use, list } = lives();
  const next = { ...Object.fromEntries(more.map((n) => [n, {}])), ...list };
  put({ use: Object.hasOwn(next, name) ? name : use, list: next });
}
/** 수명의 단위마다의 이름과, 화면의 1이 셈의 몇인가 */
export const lifeUnits = (d: NcDoc): Words['by'] => words(d).by;

export const QUEUE = '기계에 걸 차례 짜기…';
export const COST = '가공비 견적 내기…';
export const BUY = '소재 고르기…';
export const SWAP = '공구 바꿔 보기…';
export const REST = '남은 살 깎기…';
/** 641차: 큰 공구가 귀에 남긴 살을 마저 깎는 프로그램을 짓는 상자(누를 때 받는 조각) */
export function openRest(p: Pick<InfoPanel, 'host' | 'doc'>, d: NcDoc): void {
  void import('./rest-ui').then(
    (m) => {
      loadDone(REST);
      if (p.doc === d) m.startRest(p, d);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(REST, () => openRest(p, d));
    },
  );
}
/** 640차: 공구를 다른 것으로 바꿔 보는 상자(누를 때 받는 조각) */
export function openSwap(p: InfoPanel, d: NcDoc): void {
  void import('./swap-ui').then(
    (m) => {
      loadDone(SWAP);
      if (p.doc === d) m.startSwap(p, d);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(SWAP, () => openSwap(p, d));
    },
  );
}
/** 642차: 소재 고르기 상자(누를 때 받는 조각) */
export function openBuy(p: InfoPanel, d: NcDoc): void {
  void import('./buy-ui').then(
    (m) => {
      loadDone(BUY);
      if (p.doc === d) m.startBuy(p, d);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(BUY, () => openBuy(p, d));
    },
  );
}
/** 639차: 견적 상자(누를 때 받는 조각) */
export function openCost(p: InfoPanel, d: NcDoc): void {
  void import('./cost-ui').then(
    (m) => {
      loadDone(COST);
      if (p.doc === d) m.startCost(p, d);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(COST, () => openCost(p, d));
    },
  );
}
/** 638차: 걸 차례 상자(누를 때 받는 조각) */
export function openQueue(p: InfoPanel, d: NcDoc): void {
  void import('./queue-ui').then(
    (m) => {
      loadDone(QUEUE);
      if (p.doc === d) m.startQueue(p, d);
    },
    (e: unknown) => {
      console.error(e);
      loadFailed(QUEUE, () => openQueue(p, d));
    },
  );
}

/** 길이를 재지 못한 프로그램과 까닭 */
const failed = (o: Open): (Node | string)[][] =>
  programs(o).flatMap((p) => (typeof p.cut === 'string' ? [[h('b', {}, '재지 못함'), ' ', ...(o.others.length ? [file(p.name), ' '] : []), h('span', {}, p.cut)]] : []));

/** 묶음의 제목 밑을 채운다 */
export function renderKit(p: InfoPanel, d: NcDoc, box: HTMLElement): void {
  const o = current(d);
  const { nc } = o;
  const w = words(d);
  const again = (): void => {
    if (!box.isConnected || p.doc !== d) return;
    renderKit(p, d, box);
  };
  o.again = again;
  /** 누르면 그 줄로. 탭을 다시 그리므로, 재거나 값을 넣은 뒤에 그린 단추에도 제 열쇠가 있어야 초점이 돌아온다(627차 — panel.ts render, hole-ui.ts와 같다) */
  const go = (key: string, move: number, label?: Node[]): HTMLButtonElement => {
    const line = lineOf(nc, move);
    const b = h('button', { class: label ? 'warn-item' : 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, line), label && 'ln'), ...(label ? [h('span', { class: 'msg' }, ...label)] : []));
    b.dataset.key = `kit ${key}`;
    b.addEventListener('click', () => p.host.selectLine(line, [move], true));
    return b;
  };
  const hint = (...c: (Node | string)[]): HTMLElement => h('p', { class: 'hint' }, ...c);
  const num = (v: number | null, label: string, range: typeof VALUE | typeof COUNT, set: (n: number | null) => void, holder = ''): HTMLInputElement => {
    const whole = range === COUNT;
    const el = h('input', { type: 'number', step: whole ? 1 : 'any', min: 0, inputmode: whole ? 'numeric' : 'decimal', class: 'num-input', 'aria-label': label, placeholder: holder });
    el.value = v === null ? '' : String(Number(v.toPrecision(8)));
    el.addEventListener('change', () => {
      const n = readNum(el, whole ? range[2] : POSITIVE, (x) => x > 0 && (!whole || Number.isInteger(x)), range);
      if (n !== undefined) set(n);
    });
    return el;
  };

  // ── 답 ──
  const out = h('div', { class: 'reach-out' });
  const said = h('p', { class: 'reach-state', role: 'status' });
  const paint = (): void => {
    const main = o.main.tools.map((t) => wearOf(o.main, t)).filter((x) => x.life);
    const list = joined(o);
    const item = (x: Wear): HTMLElement => {
      const { plan } = x;
      const cuts = plan?.cuts ?? [];
      return h(
        'li',
        {},
        h('div', { class: 'kit-item' }, ...join([h('span', {}, numberOf(x.tool), ...(x.tool.name && x.tool.number < 100000 ? [' ', file(x.tool.name)] : [])), ...wearSays(x, w)])),
        ...(plan?.over ?? []).map((k) => go(`over ${x.tool.number} ${k}`, pieceAt(x, k).at, join([h('b', {}, overSays(x, k))]))),
        ...docLate().moreList(d, `kit ${x.tool.number}`, h('ul', { class: 'warn-list' }), cuts.length, SHOWN, (i) => h('li', {}, go(`cut ${x.tool.number} ${i}`, pieceAt(x, cuts[i]!).at, join(cutSays(o, x, cuts[i]!))))),
      );
    };
    const counted = list.filter((j) => j.count !== null);
    const totals = counted.length ? `만들 개수에 드는 공구 ${fmtInt(counted.reduce((n, j) => n + j.count!, 0))}개` : main.length ? '만들 개수를 넣으면 공구가 몇 개 드는지 셉니다.' : '공구마다의 수명을 넣으면 언제 갈지 셉니다.';
    const left = counted.length ? list.length - counted.length : 0;
    putLive(said, h('b', {}, totals), ...(left ? [' · ', h('span', {}, `수명이나 개수를 넣지 않은 공구 ${fmtInt(left)}개는 세지 않음`)] : []));
    out.replaceChildren(
      ...(main.length ? [h('ul', { class: 'warn-list' }, ...main.map(item)), hint(RULE)] : []),
      ...(o.others.length || counted.length ? [h('h4', {}, o.others.length ? '모든 프로그램의 공구' : '드는 공구'), h('div', { class: 'table-wrap' }, joinedTable(d, o, list, 'grid'))] : []),
      ...(o.others.length ? [hint('이름과 지름이 같으면 같은 공구로 봤습니다. 이름이 없으면 종류와 치수가 모두 같을 때만 그렇게 보고, 번호밖에 모르는 공구는 프로그램마다 따로 셉니다. 부품은 「만들 개수」의 차례로 만든다고 봤습니다.')] : []),
      ...setupNotes(o).map((n) => hint(...n)),
    );
  };

  // ── 길이 재기 ──
  const measure = h('button', { class: 'btn small', type: 'button' }, '필요한 길이 재기');
  const stop = h('button', { class: 'btn small', type: 'button' }, '그만두기');
  stop.addEventListener('click', () => o.job?.stop.abort());
  const done = h('span', { 'aria-hidden': 'true' });
  const doing = h('p', { class: 'hint', role: 'status' });
  const tool = h('div', { class: 'table-wrap' });
  const notes = h('div');
  /** 표와 말, 재는 중인지. 다시 그려도(탭을 옮겼다 오면) 이어서 보인다 */
  o.show = (): void => {
    const { job } = o;
    // 재는 동안에도 누른 버튼에 초점이 남게 막지 않고 흐리게만
    measure.setAttribute('aria-disabled', String(!!job));
    if (!job && document.activeElement === stop) measure.focus({ preventScroll: true });
    stop.hidden = !job;
    done.textContent = job ? ` ${job.percent}%` : '';
    if (!!job !== !!doing.childNodes.length) doing.replaceChildren(...(job ? [h('span', {}, '깎아 보는 중입니다.'), done] : []));
    if (job) return;
    tool.replaceChildren(prepTable(d, o, (move) => go(`call ${move}`, move), 'grid'));
    notes.replaceChildren(...failed(o).map((x) => hint(...x)), ...about(o).map((t) => hint(t)));
  };
  o.paint = paint;
  measure.addEventListener('click', () => {
    if (o.job) return;
    const job = (o.job = { percent: 0, stop: new AbortController() });
    o.show();
    const say = (percent: number): void => {
      if (p.doc !== d || open.get(d) !== o) return job.stop.abort();
      job.percent = percent;
      o.show();
    };
    const { signal } = job.stop;
    void (async () => {
      const sim = await p.host.simLoader!();
      // 624차: 이미 잰 더한 프로그램은 다시 읽지 않는다
      const list = programs(o).filter((x) => x === o.main || (!x.cut && !x.nc.lathe));
      for (const [k, prog] of list.entries()) {
        const part = (percent: number): void => say(Math.floor((k * 100 + percent) / list.length));
        const got = prog === o.main ? await sim.needs!(d, part, signal) : await sim.needsApart!(await reread(prog, p.host.settings), part, signal);
        if (!got || signal.aborted) return;
        prog.cut = got;
      }
    })()
      .catch((e: unknown) => toast([mixSpan(mix`필요한 길이를 재지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error'))
      .finally(() => {
        o.job = null;
        o.show();
        o.paint();
      });
  });
  const lengths = nc.lathe || !p.host.simLoader ? [] : [h('div', { class: 'share-actions' }, measure, stop), doing, hint('누르면 끝까지 한 번 깎아, 공구마다 필요한 날 길이와 홀더 밖으로 나와야 하는 길이를 잽니다. 더한 프로그램도 함께 잽니다. 자루와 홀더의 치수는 깎기 탭의 공구 표에 넣습니다.')];

  // ── 수명 칸 ──
  const ids = new Map<string, { tool: KitTool; numbers: Node[] }>();
  for (const prog of programs(o))
    for (const tool of prog.tools) {
      const at = ids.get(tool.id) ?? { tool, numbers: [] };
      ids.set(tool.id, at);
      if (prog === o.main) at.numbers.push(numberOf(tool));
    }
  const setLife = (tool: KitTool, life: Life | null): void => {
    setKitLife(tool, life);
    paint();
  };
  const lifeRow = ([id, { tool, numbers }]: [string, { tool: KitTool; numbers: Node[] }]): HTMLElement => {
    const now = lives().list[lives().use]![id] ?? null;
    const by = h('select', { class: 'select', 'aria-label': '수명의 단위' }, ...LIFE_BY.map((k) => h('option', { value: k }, w.by[k][0])));
    // 구멍만 뚫는 공구는 구멍 수로 세는 일이 많다
    by.value = now?.by ?? (tool.row.tool.kind === 'drill' && tool.use.holes ? 'holes' : 'min');
    const unit = (): number => w.by[by.value as LifeBy][1];
    const label = tool.name && tool.number < 100000 ? tool.name : tool.number >= 100000 ? tool.name : `T${tool.number}`;
    const value = num(now ? now.value / unit() : null, label, VALUE, (n) => setLife(tool, n === null ? null : { by: by.value as LifeBy, value: n * unit() }), '수명');
    value.dataset.i18nKeep = 'aria-label';
    by.addEventListener('change', () => {
      const n = Number(value.value);
      if (value.value.trim() && n > 0) setLife(tool, { by: by.value as LifeBy, value: n * unit() });
    });
    return h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, ...numbers.flatMap((n, i) => [i ? ', ' : '', n]), ...(numbers.length ? [' '] : []), ...(tool.name && tool.number < 100000 ? [file(tool.name)] : [])), h('span', { class: 'sim-pair' }, value, by));
  };
  const bar = bookBar<Lives>({
    word: '재질',
    say: { name: '재질의 이름', add: '재질 더하기', drop: '재질 지우기', dropped: '재질과 그 수명을 지웠습니다.', save: '수명 파일로 저장', saved: '공구 수명을 파일로 저장했습니다.', load: '수명 파일 열기…', alien: '이 앱에서 저장한 공구 수명 파일이 아닙니다.' },
    mark: 'opencad-nc-toollife',
    tail: '.toollife.json',
    field: 'lives',
    get: lives,
    put: ({ use, list }) => put({ use, list }),
    one: livesOf,
    again: () => {
      again();
      box.querySelector('select')?.focus({ preventScroll: true });
    },
    alive: () => box.isConnected,
    touch: p.host.touch,
  });

  // ── 만들 개수와 다른 프로그램 ──
  const parts = (prog: Program, i: number): HTMLElement => {
    const many = o.others.length > 0;
    const el = num(prog.parts, many ? prog.name : '만들 개수', COUNT, (n) => {
      prog.parts = n;
      paint();
    }, '개수');
    if (many) el.dataset.i18nKeep = 'aria-label';
    const off = h('button', { class: 'btn small', type: 'button' }, '빼기');
    off.addEventListener('click', () => {
      o.others.splice(i - 1, 1);
      again();
      box.querySelector<HTMLElement>('.kit-more')?.focus({ preventScroll: true });
    });
    return h('div', { class: 'prop-row edit' }, many ? h('span', { class: 'k', translate: 'no', title: prog.name }, prog.name) : h('span', { class: 'k' }, '만들 개수'), h('span', { class: 'sim-pair' }, el, i ? off : null));
  };
  const more = h('button', { class: 'btn small kit-more', type: 'button' }, '다른 프로그램 더하기…');
  more.addEventListener('click', () => addPrograms(p, d));
  const queue = h('button', { class: 'btn small kit-queue', type: 'button' }, QUEUE);
  queue.addEventListener('click', () => openQueue(p, d));
  const cost = h('button', { class: 'btn small kit-cost', type: 'button' }, COST);
  cost.addEventListener('click', () => openCost(p, d));
  const buy = h('button', { class: 'btn small kit-buy', type: 'button' }, BUY);
  buy.addEventListener('click', () => openBuy(p, d));
  const swap = h('button', { class: 'btn small kit-swap', type: 'button' }, SWAP);
  swap.addEventListener('click', () => openSwap(p, d));
  const rest = h('button', { class: 'btn small kit-rest', type: 'button' }, REST);
  rest.addEventListener('click', () => openRest(p, d));
  const paper = h('input', { type: 'checkbox' });
  paper.checked = o.paper;
  paper.addEventListener('change', () => (o.paper = paper.checked));
  const csv = h('button', { class: 'btn small', type: 'button' }, SAVE);
  csv.addEventListener('click', () => docLate().withExport(SAVE, (m) => m.saveKit(d, kitTables(d, o))));

  box.replaceChildren(
    tool,
    ...lengths,
    h('h4', {}, '공구 수명'),
    ...bar,
    ...[...ids].map(lifeRow),
    hint('앱이 권하는 수명은 없습니다. 공구 회사의 표나 쓰던 값을 재질마다 이름을 붙여 넣으십시오. 이 브라우저에 기억하고, 파일로 저장해 다른 PC에서 열 수 있습니다.'),
    h('h4', {}, '만들 개수'),
    ...programs(o).map(parts),
    h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, '기계의 공구 자리'), num(lives().slots, '기계의 공구 자리', COUNT, (n) => {
      put({ slots: n });
      paint();
    }, '개수')),
    h('div', { class: 'share-actions' }, more, queue, cost, buy, ...(nc.lathe || !p.host.simLoader ? [] : [swap, rest])),
    said,
    out,
    h('label', { class: 'group-item opt' }, paper, h('span', { class: 'name' }, '이 표를 작업 시트에도 싣기')),
    h('div', { class: 'share-actions' }, csv),
    notes,
  );
  o.show();
  paint();
}

// ───────────────────────── 종이와 표 ─────────────────────────

/** 작업 시트에 싣는 것(고른 문서만 — panel-info.ts) */
export function printKit(d: NcDoc): HTMLElement[] {
  const o = current(d);
  const w = words(d);
  const at = (move: number): Node => mixSpan(lineAtLabel(d, lineOf(o.nc, move)));
  const note = (...c: (Node | string)[]): HTMLElement => h('p', { class: 'sheet-note' }, ...c);
  const main = o.main.tools.map((t) => wearOf(o.main, t)).filter((x) => x.life);
  const list = joined(o);
  return [
    h('h2', {}, '공구 준비표'),
    prepTable(d, o, at, null),
    ...failed(o).map((x) => note(...x)),
    ...(main.length
      ? [
          h('h2', {}, '공구 수명과 교체'),
          note(h('span', {}, '넣은 수명'), ' ', file(lives().use), ': ', ...join(main.map((x) => h('span', {}, numberOf(x.tool), ' ', h('span', {}, w.much(x.life!.value, x.life!.by)))))),
          h(
            'ul',
            {},
            ...main.flatMap((x) => {
              const { cuts = [], over = [] } = x.plan ?? {};
              const left = cuts.length - PRINTED;
              return [
                h('li', {}, ...join([numberOf(x.tool), ...wearSays(x, w)])),
                ...over.map((k) => h('li', {}, ...join([numberOf(x.tool), at(pieceAt(x, k).at), h('b', {}, overSays(x, k))]))),
                ...cuts.slice(0, PRINTED).map((k) => h('li', {}, ...join([numberOf(x.tool), at(pieceAt(x, k).at), ...cutSays(o, x, k)]))),
                ...(left > 0 ? [h('li', {}, `… ${fmtInt(left)}개 더`)] : []),
              ];
            }),
          ),
          note(RULE),
        ]
      : []),
    ...(o.others.length || list.some((j) => j.count !== null)
      ? [
          h('h2', {}, o.others.length ? '모든 프로그램의 공구' : '드는 공구'),
          note(...join(programs(o).map((p) => h('span', {}, file(p.name), ' ', p.parts ? h('span', {}, `${fmtInt(p.parts)}개`) : h('span', {}, '개수를 넣지 않음'))))),
          joinedTable(d, o, list, null),
        ]
      : []),
    ...setupNotes(o).map((n) => note(...n)),
    ...about(o).map((t) => note(t)),
  ];
}

/** CSV의 세 표: 준비표와 수명, 부품 가운데서 가는 자리, 모든 프로그램의 공구 */
function kitTables(d: NcDoc, o: Open): LoadCell[][][] {
  const w = words(d);
  const digits = w.inch ? 4 : 3;
  const len = (v: number | null | undefined): LoadCell => (v ? [v, digits] : '');
  const at = (move: number): LoadCell => ({ line: lineOf(o.nc, move) });
  const tool = (t: KitTool): LoadCell[] => [{ file: t.number >= 100000 ? '' : `T${t.number}` }, { file: t.name }];
  const from = (t: KitTool): LoadCell => (t.row.diameterFrom === 'user' ? '직접 넣음' : t.row.diameterFrom === 'file' ? '파일' : '모름');
  const need = (t: KitTool, what: 'flute' | 'reach'): LoadCell[] => {
    const n = needOf(o.main, t, what);
    return [n && !n.most ? len(n.value) : '', n?.most ? len(n.value) : '', len(haveOf(t, what)), len(shortBy(o.main, t, what))];
  };
  /** 다른 프로그램의 단위가 달라도 이 표의 단위로 */
  const theirs = (x: Wear, what: 'flute' | 'reach'): LoadCell[] => {
    const n = needOf(x.prog, x.tool, what);
    const v = n && len((n.value * (x.prog.nc.units === 'inch' ? 25.4 : 1)) / (w.inch ? 25.4 : 1));
    return [n && !n.most ? v! : '', n?.most ? v! : ''];
  };
  const life = (x: Wear): LoadCell[] => (x.life ? [[x.life.value / w.by[x.life.by][1], 3], w.by[x.life.by][0], x.plan ? [x.plan.share * 100, 2] : '', x.plan?.every ? [x.plan.every, 0] : '', x.plan ? [x.plan.per, 0] : ''] : ['', '', '', '', '']);
  const u = w.u;
  const mine = { file: lives().use };
  const wears = o.main.tools.map((t) => wearOf(o.main, t));
  return [
    [
      ['번호', '이름', `지름(${u})`, '지름의 출처', `모서리 R(${u})`, '날 수', `필요한 날 길이(${u})`, `이만큼이면 되는 날 길이(${u})`, `있는 날 길이(${u})`, `모자란 날 길이(${u})`, `필요한 나온 길이(${u})`, `이만큼이면 되는 나온 길이(${u})`, `있는 나온 길이(${u})`, `모자란 나온 길이(${u})`, 'H', 'D', '부르는 수', '처음 줄', '깎는 시간(초)', `깎는 길이(${u})`, '구멍 수', '재질', '수명', '단위', '부품 하나의 몫(%)', '교체하는 부품 수', '부품 하나의 공구 수'],
      ...wears.map((x): LoadCell[] => {
        const { tool: t } = x;
        const { row, use } = t;
        return [
          ...tool(t),
          row.diameterFrom === 'default' ? '' : len(row.tool.diameter),
          from(t),
          row.tool.kind === 'bull' ? len(row.tool.corner) : '',
          row.teeth ? [row.teeth, 0] : '',
          ...need(t, 'flute'),
          ...need(t, 'reach'),
          { file: use.h.join(' ') },
          { file: use.d.join(' ') },
          [use.calls.length, 0],
          at(use.calls[0]!),
          [use.sec, 1],
          [use.len, digits],
          [use.holes, 0],
          mine,
          ...life(x),
        ];
      }),
    ],
    [
      ['번호', '이름', '교체하는 줄', '몇 번째 지날 때', '자리'],
      ...wears.flatMap((x) =>
        (x.plan?.cuts ?? []).map((k): LoadCell[] => {
          const p = pieceAt(x, k);
          return [...tool(x.tool), at(p.at), [passOf(o.nc.moves, p.at), 0], p.rank === 2 ? '프로그램이 이 공구를 부르는 자리' : p.rank ? '' : '되풀이나 고정 사이클의 가운데라, 이 줄부터 바로 다시 시작할 수 없음'];
        }),
      ),
    ],
    [
      ['번호', '이름', '프로그램', '알아본 것', '만들 개수', '깎는 시간(초)', '부품 하나의 몫(%)', '공구 수', `필요한 날 길이(${u})`, `이만큼이면 되는 날 길이(${u})`, `필요한 나온 길이(${u})`, `이만큼이면 되는 나온 길이(${u})`],
      ...joined(o).flatMap((j) => j.wears.map((x): LoadCell[] => [...tool(x.tool), { file: x.prog.name }, idText[x.tool.by], x.prog.parts ? [x.prog.parts, 0] : '', [x.tool.use.sec, 1], x.plan ? [x.plan.share * 100, 2] : '', j.count === null ? '' : { file: countText(j) }, ...theirs(x, 'flute'), ...theirs(x, 'reach')])),
    ],
  ];
}

/** 643차: 돌리기 전 확인의 한 줄(check-ui.ts): 잰 길이를 있는 길이와 견준다. 준비표를 만든 문서면 잰 것을 그 표에도 둔다(두 화면이 다른 답을 하지 않게) */
export function lengthCheck(d: NcDoc, cut: KitCut | string): CheckLine {
  const nc = d.nc!;
  if (typeof cut === 'string') return checkLine('length', { looked: false, count: 0, seen: [], gaps: [[cut]] });
  const had = open.get(d);
  if (had?.nc === nc) {
    current(d).main.cut = cut;
    had.show();
  }
  const rows = rowsOf(nc);
  const comp = compOf(nc, rows, d.compAs ?? null, lineIn(d));
  const p = { nc, tools: toolsIn(nc, rows, comp), cut } as unknown as Program;
  const w = words(d);
  const text = (t: KitTool): string => (t.number >= 100000 ? t.name : `T${t.number}`);
  const bare: Record<'flute' | 'reach', string[]> = { flute: [], reach: [] };
  const dim: string[] = [];
  let [looked, count] = [0, 0];
  let worst: { by: number; line: number; text: Mixed } | null = null;
  for (const t of p.tools)
    for (const what of ['flute', 'reach'] as const) {
      const [need, have] = [needOf(p, t, what), haveOf(t, what)];
      if (have === undefined) bare[what].push(text(t));
      // 재지 못해 「이만큼이면 됨」뿐이면, 그보다 짧을 때 모자란지 모른다
      else if (!need || (need.most && need.value - have > EPS)) dim.push(text(t));
      else looked++;
      const by = shortBy(p, t, what);
      if (!by) continue;
      count++;
      if (!worst || by > worst.by) worst = { by, line: lineOf(nc, t.use.calls[0]!), text: what === 'flute' ? mix`${{ file: text(t) }} 날 길이 ${size(by, w)} ${w.u} 모자람` : mix`${{ file: text(t) }} 나온 길이 ${size(by, w)} ${w.u} 모자람` };
    }
  return checkLine('length', {
    there: p.tools.length > 0,
    looked: looked > 0,
    count,
    seen: [[`공구 ${fmtInt(p.tools.length)}개의 날 길이와 나온 길이를 끝까지 깎아 견줬습니다.`]],
    worst,
    gaps: [
      ...(bare.flute.length ? [mix`날 길이를 넣지 않은 공구: ${fileList(bare.flute)}. 깎기 탭의 공구 표에 넣으십시오.`] : []),
      ...(bare.reach.length ? [mix`홀더 밖으로 나온 길이를 넣지 않은 공구: ${fileList(bare.reach)}. 깎기 탭의 공구 표에 넣으십시오.`] : []),
      ...(dim.length ? [mix`필요한 길이를 재지 못한 공구: ${fileList([...new Set(dim)])}`] : []),
      ...(cut.from === '절삭 범위에서 추정' ? [['소재의 크기를 절삭 범위에서 어림했습니다. 깎기 탭의 「소재 상자」에 실제 크기를 넣으십시오.']] : []),
      ...(cut.left ? [['부품의 어디를 깎는지 모르는 이동이 있어, 그 뒤는 재지 않았습니다.']] : []),
      ...(compLost(comp) ? [['반경 보정 값을 몰라 적힌 길로 잰 공구가 있습니다.']] : []),
    ],
  });
}
