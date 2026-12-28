/**
 * 626차: 공구 탭의 「구멍마다의 공정 점검」 — 누를 때 받는 조각(셈은 src/holes.ts).
 *
 * - 자리마다 들어간 공구를 차례대로 모아, 말할 것(빠진 공정 · 얕은 드릴 · 어긋난 차례)을 위에, 같은 차례인 자리의 묶음을 밑에 보인다. 자리를 누르면 화면의 그 구멍과 코드의 그 줄로 간다.
 * - 공구의 갈래를 짐작했으면 그렇다고 적고 고칠 수 있다. 고른 갈래는 공구의 이름표(이름과 지름 — kit.ts idOf)마다 이 브라우저에 기억한다. 번호밖에 모르는 공구는 이 문서에서만.
 * - 되고 안 되는 한계를 앱이 정하지 않는다: 탭 드릴의 지름은 「바깥지름 − 피치」와의 차를 적기만 하고, 한계는 사용자가 넣었을 때만 견준다.
 * - 1차와 2차로 나눠 돌리는 파일은 더해서 함께 본다. 작업 원점이 같다고 본다.
 * - 화면 · 종이(printHoles) · CSV(holeTables)가 같은 말을 쓴다.
 */
import './edit.css';
import { plainNc } from '../seats';
import { HOLE_KINDS, holeTools, holesOf, type HoleAsk, type HoleCode, type HoleFinding, type HoleGroup, type HoleKind, type HoleProgram, type HoleReport, type HoleSite, type HoleStep, type HoleTool, type KindBy } from '../holes';
import { lineOf as checkLine, type CheckLine } from './check-doc';
import { sliced } from './compare-ui';
import { docLate } from './core';
import { ParseWorkerClient } from './client';
import { lineAtLabel, type NcDoc } from './doc';
import { h, mixSpan, putLive, toast } from './dom';
import { faceName, readJson } from './faces';
import { fileList, joinMixed, mix, type Mixed } from './filetext';
import { fmtInt, fmtNum } from './format';
import { toolsOf, type KitTool } from './kit-ui';
import type { LoadCell } from './load-ui';
import { COORD_RANGE, NUM_ANY, pickFiles, readNum, type InfoPanel } from './panel-info';
import { errorParts, type NcPayload } from './protocol';
import { plain, saveValue, settingsOpenOptions } from './settings';

const SAVE = '구멍 공정 CSV로 저장';
const POSITIVE = '0보다 큰 수를 넣으십시오.';
const NONNEG = '0 이상의 수를 넣으십시오.';
const LEN = [0, 1000, '0~1,000 사이의 수를 넣으십시오.'] as const;
const SPOTS = 6;
const SHOWN = 30;
const PRINTED = 12;

const KIND_TEXT: Readonly<Record<HoleKind, string>> = { center: '센터 · 스폿', drill: '드릴', ream: '리머', bore: '보링', cbore: '카운터보어', csink: '접시 · 모따기', tap: '탭 가공', circle: '원호로 넓힘', thread: '나사 밀링' };
const NO_KIND = '모르는 갈래';
const BY_TEXT: Readonly<Record<KindBy, string>> = { user: '직접 고름', name: '이름에서', cycle: '사이클에서', shape: '공구 표에서', guess: '짐작' };
const HEAD: Readonly<Record<HoleCode, string>> = {
  order: '구멍이 나기 전에 들어감',
  nodrill: '앞에 뚫은 공구가 없음',
  shallow: '앞의 구멍이 얕음',
  narrow: '닿지 않는 공구',
  twice: '두 번 들어감',
  offset: '자리가 어긋남',
  cone: '드릴의 끝만 나감',
  size: '탭 드릴의 지름이 다름',
  missing: '빠진 공정',
  swapped: '차례가 다름',
  other: '앞 공구가 다름',
  uneven: '깊이가 다름',
};

// ───────────────────────── 기억 ─────────────────────────

const KEY = 'opencad-nc.holes';
interface Store {
  kinds: Record<string, HoleKind>;
  /** mm */
  same: number;
  spare: number;
  limit: number | null;
}
const length = (v: unknown): number | null => (typeof v === 'number' && v >= 0 && v <= LEN[1] ? v : null);
function read(): Store {
  const v = readJson<Record<string, unknown>>(KEY, {});
  const kinds = plain(v.kinds) ? Object.fromEntries(Object.entries(v.kinds).filter((x): x is [string, HoleKind] => HOLE_KINDS.includes(x[1] as HoleKind))) : {};
  return { kinds, same: length(v.same) || 0.02, spare: length(v.spare) ?? 0, limit: length(v.limit) };
}
let store: Store | null = null;
const kept = (): Store => (store ??= read());
function put(next: Partial<Store>): void {
  const was = kept();
  store = { ...was, ...next };
  saveValue(KEY, store, was, read);
}
// 다른 탭이 바꾼 것을 다음에 그릴 때 읽는다
window.addEventListener('storage', (e) => {
  if (e.key === KEY || e.key === null) store = null;
});

// ───────────────────────── 문서마다 ─────────────────────────

interface Program {
  /** 더해도 바뀌지 않는 번호(연 파일 0): 번호밖에 모르는 공구에 고른 갈래의 열쇠 */
  id: number;
  name: string;
  nc: NcPayload;
  tools: KitTool[];
}
interface Open {
  nc: NcPayload;
  main: Program;
  /** 더한 프로그램. first = 연 파일보다 먼저 돌림 */
  others: (Program & { first: boolean })[];
  /** 번호밖에 모르는 공구의 고른 갈래(이 문서에서만) */
  own: Map<string, HoleKind>;
  bottom: number | null;
  paper: boolean;
  /** 지금 답과, 그 답을 낸 프로그램들(돌리는 차례대로) */
  got: { report: HoleReport; list: Program[]; tools: Map<number, HoleTool>[] } | null;
  job: AbortController | null;
  adding: boolean;
  again(): void;
}
const open = new WeakMap<NcDoc, Open>();
export const holesOn = (d: NcDoc): boolean => open.has(d);
export const holesPaper = (d: NcDoc): boolean => !!open.get(d)?.paper;

function current(d: NcDoc): Open {
  const nc = d.nc!;
  const was = open.get(d);
  if (was?.nc === nc) {
    // 깎기 탭에서 공구의 치수를 고쳤을 수 있다
    was.main.tools = toolsOf(nc);
    return was;
  }
  was?.job?.abort();
  const now: Open = { nc, main: { id: 0, name: d.name, nc, tools: toolsOf(nc) }, others: was?.others ?? [], own: was?.own ?? new Map(), bottom: was?.bottom ?? nc.stock?.min[2] ?? null, paper: was?.paper ?? false, got: null, job: null, adding: false, again: () => {} };
  open.set(d, now);
  return now;
}
export function startHoles(d: NcDoc): void {
  current(d);
}
/** 돌리는 차례대로 */
const programs = (o: Open): Program[] => [...o.others.filter((x) => x.first), o.main, ...o.others.filter((x) => !x.first)];
const keyOf = (p: Program, t: KitTool): string => (t.by === 'number' ? `${p.id} ${t.id}` : t.id);
let added = 0;
const inch = (o: Open): boolean => programs(o)[0]!.nc.units === 'inch';
function askOf(o: Open): HoleAsk {
  const { same, spare, limit } = kept();
  const f = inch(o) ? 1 / 25.4 : 1;
  return { same: same * f, spare: spare * f, limit: limit === null ? null : limit * f, bottom: o.bottom };
}
async function work(o: Open, alive: () => boolean): Promise<Open['got']> {
  const list = programs(o);
  const { kinds } = kept();
  const tools = list.map((p) => {
    const by = new Map(p.tools.map((t) => [t.number, keyOf(p, t)]));
    return holeTools(p.nc, p.tools.map((t) => t.row), (row) => {
      const k = by.get(row.number)!;
      return o.own.get(k) ?? (Object.hasOwn(kinds, k) ? kinds[k] : undefined);
    });
  });
  // 645차: 자리는 저마다 제 작업 좌표계의 값으로 말한다(같은 부품의 구멍이 한 묶음이 된다)
  const report = await sliced(holesOf(list.map((p, k): HoleProgram => ({ nc: plainNc(p.nc), tools: tools[k]! })), askOf(o)), alive);
  return report && { report, list, tools };
}

// ───────────────────────── 말 ─────────────────────────

type Got = NonNullable<Open['got']>;
type Says = (Node | string)[];
const file = (s: string): HTMLElement => h('span', { translate: 'no' }, s);
const join = (l: Readonly<Says>): Node[] => l.flatMap((x, i) => [...(i ? [document.createTextNode(' · ')] : []), typeof x === 'string' ? h('span', {}, x) : x]);
const letter = (s: Pick<HoleSite, 'axis'>): string => 'XYZ'[s.axis]!;
interface Words {
  u: string;
  digits: number;
}
const wordsOf = (o: Open): Words => (inch(o) ? { u: 'in', digits: 4 } : { u: 'mm', digits: 3 });
const at = (s: HoleSite, v: number, w: Words): string => `${letter(s)}${fmtNum(v * s.sign, w.digits)}`;
const dia = (v: number, w: Words): string => `ø${fmtNum(v, w.digits)}`;
/** 「T3 M8X1.25 TAP」. 프로그램이 여럿이면 앞에 몇 번째 프로그램인지 */
function toolText(g: Got, prog: number, n: number): string {
  const name = g.tools[prog]!.get(n)?.name ?? '';
  return [...(g.list.length > 1 ? [`${prog + 1}:`] : []), ...(n >= 100000 ? [] : [n < 0 ? '—' : `T${n}`]), ...(name ? [name] : [])].join(' ');
}
const spotText = (g: Got, s: HoleSite, w: Words): string => {
  const [a, b] = s.axis === 2 ? 'XY' : s.axis === 1 ? 'XZ' : 'YZ';
  return `${a}${fmtNum(s.u, w.digits)} ${b}${fmtNum(s.v, w.digits)}${many(g, 'wcs') ? ` ${docLate().wcsLabel(s.wcs, g.list[0]!.nc.dialect)}` : ''}`;
};
const many = (g: Got, key: 'wcs' | 'face'): boolean => g.report.sites.some((s) => s[key] !== g.report.sites[0]![key]);
const faceText = (g: Got, s: HoleSite): string | null => {
  const f = many(g, 'face') ? g.list[0]!.nc.faces?.list[s.face] : undefined;
  return f ? faceName(f, null) : null;
};

/** 말할 것 하나의 글(자리는 따로) */
function findingSays(g: Got, f: HoleFinding, w: Words): Says {
  const s = g.report.sites[f.sites[0]!]!;
  const tool = file(toolText(g, f.prog, f.tool));
  const mate = f.mate >= 0 ? file(toolText(g, f.mateProg, f.mate)) : null;
  const [a = 0, b = 0, c = 0] = f.values;
  const pair = (word: string, value: string): HTMLElement => h('span', {}, h('span', {}, word), ' ', file(value));
  const size = (v: number): string => `${fmtNum(v, w.digits)} ${w.u}`;
  const many = g.report.groups[f.group]?.sites.length ?? 0;
  switch (f.code) {
    case 'order':
      return [tool, h('span', {}, h('span', {}, '구멍을 내는 공구가 뒤에 옴:'), ' ', mate!)];
    case 'nodrill':
      return [tool, '다른 프로그램에서 뚫었으면 그 파일을 더하십시오'];
    case 'shallow':
      return [tool, pair('끝', at(s, a, w)), mate!, pair('온 지름의 끝', at(s, b, w)), `${size(c)} 모자람`, ...(f.open ? ['통하는 구멍이면 괜찮음'] : [])];
    case 'narrow':
      return [tool, file(dia(a, w)), h('span', {}, h('span', {}, '앞 공구가 이미 더 크고 깊게 뚫음:'), ' ', mate!, ' ', file(dia(b, w)))];
    case 'twice':
      return [tool, mate ? h('span', {}, h('span', {}, '지름이 같은 드릴이 이미 뚫음:'), ' ', mate) : '더 깊지 않게 다시 들어감'];
    case 'offset':
      return [tool, `구멍의 중심에서 ${size(a)} 벗어남`];
    case 'cone':
      return [tool, pair('온 지름의 끝', at(s, a, w)), `아랫면까지 ${size(b)} 모자람`];
    case 'size':
      return [mate!, file(dia(a, w)), tool, pair('바깥지름 − 피치', fmtNum(b, w.digits)), pair('차', signed(c, w))];
    case 'missing':
      return [...f.gone.map((x) => file(toolText(g, x.prog, x.tool))), `묶음 ${fmtInt(f.group + 1)}(자리 ${fmtInt(many)}곳)에는 들어감`];
    case 'swapped':
      return [`묶음 ${fmtInt(f.group + 1)}(자리 ${fmtInt(many)}곳)과 공구는 같은데 차례가 다름`];
    case 'other':
      return [tool, h('span', {}, h('span', {}, `묶음 ${fmtInt(f.group + 1)}(자리 ${fmtInt(many)}곳)에서는`), ' ', mate!)];
    default:
      return [tool, pair('끝', at(s, a, w)), pair('묶음의 다른 자리', at(s, b, w))];
  }
}
const signed = (v: number, w: Words): string => `${v > 0 ? '+' : ''}${fmtNum(v, w.digits)}`;

/** 묶음의 단계 하나. 자리마다 다르면 가장 얕은 것 ~ 가장 깊은 것 */
function stepSays(o: Open, g: Got, group: HoleGroup, k: number, w: Words): Says {
  const steps = group.sites.map((n) => [g.report.sites[n]!, g.report.sites[n]!.steps[k]!] as const);
  const [s, one] = steps[0]!;
  const t = g.tools[one.prog]!.get(one.tool);
  const span = (of: (x: HoleStep) => number): string => {
    const [lo, hi] = steps.reduce(([a, b], [, x]) => [Math.min(a, of(x)), Math.max(b, of(x))], [Infinity, -Infinity]);
    return hi - lo > (inch(o) ? 5e-5 : 1e-3) ? `${at(s, hi, w)} ~ ${at(s, lo, w)}` : at(s, lo, w);
  };
  const full = one.kind === 'drill' ? (one.full === null ? '지름을 몰라 온 지름의 끝을 모름' : h('span', {}, h('span', {}, '온 지름의 끝'), ' ', file(span((x) => x.full!)))) : null;
  const again = steps.reduce((n, [, x]) => Math.max(n, x.dives.length), 0);
  const tap = one.dives[0]!.tap;
  const drill = tap ? drillFor(s, k) : 0;
  return [
    file(toolText(g, one.prog, one.tool)),
    h('span', {}, h('b', {}, one.kind ? KIND_TEXT[one.kind] : NO_KIND), ...(one.kind && t?.by === 'guess' ? [' ', h('span', { class: 'ce-at' }, BY_TEXT.guess)] : [])),
    ...(one.dia ? [file(dia(one.dia, w))] : []),
    h('span', {}, h('span', {}, '끝'), ' ', file(span((x) => x.tip))),
    ...(full ? [full] : []),
    ...(o.bottom !== null && s.face === 0 && s.axis === 2 && steps.every(([, x]) => (x.full ?? Infinity) <= o.bottom! + 1e-6) && one.kind !== 'center' ? ['통함'] : []),
    ...(tap?.dia && tap.pitch
      ? [h('span', {}, h('span', {}, '바깥지름 − 피치'), ' ', file(fmtNum(tap.dia - tap.pitch, w.digits)), ...(tap.from === 'name' ? [] : [' ', h('span', { class: 'ce-at' }, tap.from === 'coarse' ? '거친 나사로 봄' : '프로그램의 이송에서')])), ...(drill ? [h('span', {}, h('span', {}, '드릴과의 차'), ' ', file(signed(drill - tap.dia + tap.pitch, w)))] : [])]
      : []),
    ...(again > 1 && one.kind !== 'circle' ? [`많게는 ${fmtInt(again)}번 들어감`] : []),
  ];
}
/** 탭 앞의 드릴 가운데 탭보다 작은 가장 큰 지름(모르면 0) */
const drillFor = (s: HoleSite, k: number): number => {
  const size = s.steps[k]!.dives[0]!.tap?.dia ?? 0;
  return s.steps.slice(0, k).reduce((n, x) => (x.kind === 'drill' && x.dia < size ? Math.max(n, x.dia) : n), 0);
};

/** 무엇을 어떻게 셈했는지 */
function about(o: Open, g: Got): string[] {
  const { sites, lost } = g.report;
  const steps = sites.flatMap((s) => s.steps);
  return [
    '고정 사이클로 뚫은 구멍과, 드릴 · 탭 같은 구멍 공구가 G1로 곧장 내려간 것, 한 바퀴를 도는 원호를 봅니다. 온 지름의 끝은 드릴 끝의 원뿔을 뺀 데이고, 끝 각이 적히지 않은 드릴은 118°로 봤습니다.',
    ...(steps.some((x) => x.kind === 'tap') ? ['탭 드릴의 지름은 「바깥지름 − 피치」와의 차를 적기만 합니다. 전조 탭처럼 다르게 뚫는 탭도 있으니, 되고 안 되는 한계는 직접 넣으십시오.'] : []),
    ...(o.bottom === null ? ['소재의 아랫면을 몰라 통하는 구멍인지는 가리지 않았습니다. 넣으면 드릴의 끝만 나간 구멍도 찾습니다.'] : []),
    ...(o.others.length ? ['더한 프로그램은 연 파일과 작업 원점이 같다고 봤습니다. 부품을 뒤집거나 원점을 바꿔 돌리는 프로그램이면 자리가 맞지 않습니다.'] : []),
    ...(many(g, 'wcs') ? ['작업 좌표계가 다르면 수가 같아도 다른 자리로 봅니다. 원점을 프로그램이 G10으로 정한 좌표계끼리는 실제 자리로 견줍니다.'] : []),
    ...(lost ? [`비스듬히 뚫거나 면을 몰라 넣지 않은 구멍이 ${fmtInt(lost)}개 있습니다.`] : []),
    ...(g.list.some((p) => p.nc.notices.some((n) => n.kind === 'missing-program')) ? ['찾지 못한 부프로그램이 있습니다. 거기서 뚫는 구멍은 들지 않았습니다.'] : []),
  ];
}
const summary = (g: Got): string => {
  const { sites, groups, findings } = g.report;
  return findings.length ? `구멍 자리 ${fmtInt(sites.length)}곳 · 묶음 ${fmtInt(groups.length)}개 · 확인할 것 ${fmtInt(findings.length)}개` : `구멍 자리 ${fmtInt(sites.length)}곳 · 묶음 ${fmtInt(groups.length)}개 · 빠지거나 어긋난 공정을 찾지 못함`;
};

// ───────────────────────── 화면 ─────────────────────────

let client: ParseWorkerClient | null = null;

export function renderHoles(p: InfoPanel, d: NcDoc, box: HTMLElement): void {
  const o = current(d);
  const w = wordsOf(o);
  const said = h('p', { class: 'reach-state', role: 'status' });
  const out = h('div', { class: 'reach-out' });
  const notes = h('div');
  const again = (): void => {
    if (box.isConnected && p.doc === d) renderHoles(p, d, box);
  };
  o.again = again;

  /** 자리들: 누르면 그 구멍과 그 줄로 */
  const spots = (g: Got, key: string, sites: readonly number[], hit: (k: number) => { prog: number; move: number }): HTMLElement[] =>
    docLate()
      .moreList(d, `hole ${key}`, h('ul', { class: 'hole-spots' }), sites.length, SPOTS, (i) => {
        const s = g.report.sites[sites[i]!]!;
        const { prog, move } = hit(i);
        const { nc, name } = g.list[prog]!;
        const line = nc.moves.line[move]!;
        const text = [file(spotText(g, s, w)), ...(faceText(g, s) ? [' ', h('span', {}, faceText(g, s)!)] : [])];
        if (nc !== o.nc) return h('li', {}, ...text, ' ', h('span', { class: 'ce-at' }, file(name), ' ', h('span', {}, `${fmtInt(line + 1)}번 줄`)));
        const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 구멍과 그 줄로' }, ...text, ' ', h('span', { class: 'ce-at' }, mixSpan(lineAtLabel(d, line))));
        // 누르면 탭을 다시 그린다. 셈이 끝난 뒤에 그린 단추라 제 열쇠가 있어야 초점이 돌아온다(panel.ts render). 같은 자리가 확인할 것과 묶음에 함께 있어 글로는 갈리지 않는다
        b.dataset.key = `hole ${key} ${i}`;
        b.addEventListener('click', () => p.host.selectLine(line, [move], true));
        return h('li', {}, b);
      })
      .filter((x) => x !== null);
  const paint = (): void => {
    const g = o.got;
    if (!g) return;
    const { sites, groups, findings } = g.report;
    putLive(said, h('b', {}, sites.length ? summary(g) : '구멍을 찾지 못했습니다.'));
    out.replaceChildren(
      ...(findings.length ? [h('h4', {}, '확인할 것'), ...docLate().moreList(d, 'hole says', h('ul', { class: 'hole-says' }), findings.length, SHOWN, (i) => {
        const f = findings[i]!;
        return h('li', {}, h('div', { class: 'kit-item' }, ...join([h('b', { class: f.level === 1 ? 'hole-bad' : null }, HEAD[f.code]), ...findingSays(g, f, w), ...(f.sites.length > 1 ? [`자리 ${fmtInt(f.sites.length)}곳`] : [])])), ...spots(g, `f${i}`, f.sites, (k) => f.moves[k]!));
      }).filter((x) => x !== null)] : []),
      ...groups.flatMap((group, k) => {
        return [
          h('h4', {}, `묶음 ${fmtInt(k + 1)} · 자리 ${fmtInt(group.sites.length)}곳`),
          h('ol', { class: 'hole-steps' }, ...group.steps.map((_, i) => h('li', {}, ...join(stepSays(o, g, group, i, w))))),
          ...spots(g, `g${k}`, group.sites, (i) => {
            const [x] = sites[group.sites[i]!]!.steps;
            return { prog: x!.prog, move: x!.dives[0]!.move };
          }),
        ];
      }),
    );
    notes.replaceChildren(...about(o, g).map((t) => h('p', { class: 'hint' }, t)));
  };
  const run = (): void => {
    o.job?.abort();
    const { signal } = (o.job = new AbortController());
    if (!o.got) putLive(said, h('span', {}, '구멍을 모으는 중입니다.'));
    void work(o, () => !signal.aborted)
      .then((got) => {
        if (!got || signal.aborted || open.get(d) !== o) return;
        o.got = got;
        o.job = null;
        for (const k of Object.keys(d.shown ?? {})) if (k.startsWith('hole ')) delete d.shown![k];
        paint();
        fill();
      })
      .catch((e: unknown) => toast([mixSpan(mix`구멍을 모으지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error'));
  };

  // ── 갈래 고르기 ──
  const list = programs(o);
  const seen = new Set<string>();
  const kinds = h('div');
  const pickKind = (prog: Program, t: KitTool, now: HoleTool | undefined): HTMLElement => {
    const key = keyOf(prog, t);
    const label = `${list.length > 1 ? `${list.indexOf(prog) + 1}: ` : ''}${t.number >= 100000 ? t.name : `T${t.number}${t.name ? ` ${t.name}` : ''}`}`;
    const picked = o.own.get(key) ?? kept().kinds[key];
    const el = h('select', { class: 'select', 'aria-label': label }, h('option', { value: '' }, picked ? '앱이 알아본 대로' : now?.kind ? KIND_TEXT[now.kind] : NO_KIND), ...HOLE_KINDS.map((k) => h('option', { value: k }, KIND_TEXT[k])));
    el.dataset.i18nKeep = 'aria-label';
    el.value = picked ?? '';
    el.addEventListener('change', () => {
      const v = el.value as HoleKind | '';
      if (t.by === 'number') {
        if (v) o.own.set(key, v);
        else o.own.delete(key);
      } else {
        const { [key]: _, ...rest } = kept().kinds;
        put({ kinds: v ? { ...rest, [key]: v } : rest });
      }
      run();
      fill();
    });
    return h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, h('span', { translate: 'no' }, label), ...(picked || now?.kind ? [' ', h('span', { class: 'ce-at' }, BY_TEXT[picked ? 'user' : now!.by])] : [])), el);
  };
  /** 갈래의 줄들. 구멍을 뚫지 않는 공구는 셈이 끝난 뒤에야 가려지므로 그때 다시 채운다(줄이 그대로면 두고, 고르던 칸의 초점은 지킨다) */
  let filled = '';
  function fill(): void {
    seen.clear();
    const byKey = kept().kinds;
    const rows = list.flatMap((prog) => {
        // 이름에서 알아본 것까지 보이도록 고른 것을 뺀 갈래를 함께 준다
        const own = holeTools(prog.nc, prog.tools.map((t) => t.row), () => undefined);
        return prog.tools.flatMap((t) => {
          const key = keyOf(prog, t);
          if (seen.has(key)) return [];
          seen.add(key);
          const used = own.get(t.number)?.kind !== null && (!o.got || o.got.report.sites.some((s) => s.steps.some((x) => list[x.prog] === prog && x.tool === t.number)));
          return used || byKey[key] || o.own.has(key) ? [pickKind(prog, t, own.get(t.number))] : [];
        });
      });
    const now = JSON.stringify([rows.map((x) => x.textContent), byKey, [...o.own]]);
    if (now === filled) return;
    filled = now;
    const had = kinds.contains(document.activeElement) ? document.activeElement!.getAttribute('aria-label') : null;
    kinds.replaceChildren(...rows);
    if (had === null) return;
    const picks = [...kinds.querySelectorAll('select')];
    (picks.find((x) => x.getAttribute('aria-label') === had) ?? picks[0])?.focus({ preventScroll: true });
  }

  // ── 값 ──
  const num = (label: string, v: number | null, zero: boolean, set: (n: number | null) => void, range: readonly [number, number, string] = LEN, holder = ''): HTMLElement => {
    const el = h('input', { type: 'number', step: 'any', inputmode: 'decimal', class: 'num-input', 'aria-label': label, placeholder: holder });
    el.value = v === null ? '' : String(Number(v.toPrecision(8)));
    el.addEventListener('change', () => {
      const n = readNum(el, range === LEN ? (zero ? NONNEG : POSITIVE) : NUM_ANY, (x) => range !== LEN || (zero ? x >= 0 : x > 0), range as never);
      if (n === undefined) return;
      set(n);
      run();
    });
    return h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, label), el);
  };
  const f = inch(o) ? 25.4 : 1;
  const { same, spare, limit } = kept();
  const values = [
    num(`같은 자리로 볼 거리(${w.u})`, same / f, false, (n) => put({ same: n === null ? 0.02 : n * f })),
    num(`소재 아랫면의 Z(${w.u})`, o.bottom, true, (n) => (o.bottom = n), COORD_RANGE as never, '모름'),
    num(`탭 끝 밑에 남길 길이(${w.u})`, spare / f, true, (n) => put({ spare: (n ?? 0) * f })),
    num(`탭 드릴 지름의 차의 한계(${w.u})`, limit === null ? null : limit / f, true, (n) => put({ limit: n === null ? null : n * f }), LEN, '보지 않음'),
  ];

  // ── 다른 프로그램 ──
  const rows = o.others.map((x) => {
    const when = h('select', { class: 'select', 'aria-label': x.name }, h('option', { value: '1' }, '이 파일보다 먼저'), h('option', { value: '' }, '이 파일보다 나중에'));
    when.dataset.i18nKeep = 'aria-label';
    when.value = x.first ? '1' : '';
    when.addEventListener('change', () => {
      x.first = !!when.value;
      o.got = null;
      again();
      [...box.querySelectorAll('select')].find((s) => s.getAttribute('aria-label') === x.name)?.focus({ preventScroll: true });
    });
    const off = h('button', { class: 'btn small', type: 'button' }, '빼기');
    off.addEventListener('click', () => {
      o.others.splice(o.others.indexOf(x), 1);
      o.got = null;
      again();
      box.querySelector<HTMLElement>('.kit-more')?.focus({ preventScroll: true });
    });
    return h('div', { class: 'prop-row edit' }, h('span', { class: 'k', translate: 'no', title: x.name }, x.name), h('span', { class: 'sim-pair' }, when, off));
  });
  const more = h('button', { class: 'btn small kit-more', type: 'button' }, '다른 프로그램 더하기…');
  more.addEventListener('click', () => {
    if (o.adding) return;
    pickFiles(p, (files) => {
      void (async () => {
        o.adding = true;
        client ??= new ParseWorkerClient();
        const opts = settingsOpenOptions(p.host.settings);
        for (const x of files) {
          try {
            const { nc } = await client.open(x.name, await x.arrayBuffer(), opts);
            if (!nc || nc.lathe) throw new Error('구멍을 볼 수 있는 밀링 프로그램이 아닙니다.');
            o.others.push({ id: ++added, name: x.name, nc, tools: toolsOf(nc), first: true });
          } catch (e) {
            toast([mixSpan(mix`${{ file: x.name }}을(를) 더하지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error', 8000);
          }
        }
        o.adding = false;
        const now = open.get(d);
        if (!now) return;
        now.got = null;
        now.again();
      })();
    });
  });
  const paper = h('input', { type: 'checkbox' });
  paper.checked = o.paper;
  paper.addEventListener('change', () => (o.paper = paper.checked));
  const csv = h('button', { class: 'btn small', type: 'button' }, SAVE);
  csv.addEventListener('click', () => {
    const g = o.got;
    if (g) docLate().withExport(SAVE, (m) => m.saveHoles(d, holeTables(o, g)));
  });
  fill();
  box.replaceChildren(
    said,
    out,
    h('h4', {}, '공구의 갈래'),
    kinds,
    h('p', { class: 'hint' }, '공구의 이름과 사이클에서 알아본 갈래입니다. 다르면 고르십시오. 이름이 있는 공구에 고른 것은 이 브라우저에 기억합니다.'),
    h('h4', {}, '점검의 값'),
    ...values,
    h('h4', {}, '나눠 돌리는 프로그램'),
    ...rows,
    h('div', { class: 'share-actions' }, more),
    h('p', { class: 'hint' }, '1차와 2차로 나눠 돌리면 다른 파일도 더하십시오. 자리마다의 공정을 모두 이어서 봅니다.'),
    h('label', { class: 'group-item opt' }, paper, h('span', { class: 'name' }, '이 점검을 작업 시트에도 싣기')),
    h('div', { class: 'share-actions' }, csv),
    notes,
  );
  if (o.got) paint();
  else run();
}

// ───────────────────────── 종이와 표 ─────────────────────────

/** 작업 시트에 싣는 것(고른 문서만 — panel-info.ts) */
export async function printHoles(d: NcDoc): Promise<HTMLElement[]> {
  const o = current(d);
  const g = (o.got ??= await work(o, () => true));
  if (!g?.report.sites.length) return [];
  const w = wordsOf(o);
  const note = (...c: (Node | string)[]): HTMLElement => h('p', { class: 'sheet-note' }, ...c);
  const places = (sites: readonly number[]): Says => [...sites.slice(0, PRINTED).map((k) => file(spotText(g, g.report.sites[k]!, w))), ...(sites.length > PRINTED ? [`… ${fmtInt(sites.length - PRINTED)}개 더`] : [])];
  return [
    h('h2', {}, '구멍마다의 공정'),
    note(h('b', {}, summary(g))),
    ...(g.report.findings.length ? [h('ul', {}, ...g.report.findings.map((f) => h('li', {}, ...join([h('b', {}, HEAD[f.code]), ...findingSays(g, f, w), ...places(f.sites)]))))] : []),
    ...g.report.groups.flatMap((group, k) => {
      return [h('h3', {}, `묶음 ${fmtInt(k + 1)} · 자리 ${fmtInt(group.sites.length)}곳`), h('ol', {}, ...group.steps.map((_, i) => h('li', {}, ...join(stepSays(o, g, group, i, w))))), note(...join(places(group.sites)))];
    }),
    ...about(o, g).map((t) => note(t)),
  ];
}

/** CSV의 두 표: 자리마다의 공정(단계마다 한 줄)과 확인할 것(자리마다 한 줄) */
function holeTables(o: Open, g: Got): LoadCell[][][] {
  const w = wordsOf(o);
  const { u } = w;
  const n = (v: number): LoadCell => [v, w.digits];
  const line = (prog: number, move: number): LoadCell => {
    const { nc } = g.list[prog]!;
    const l = nc.moves.line[move]!;
    return nc === o.nc ? { line: l } : [l + 1, 0];
  };
  const name = (prog: number): LoadCell => ({ file: g.list[prog]!.name });
  const spot = (s: HoleSite): LoadCell[] => [n(s.u), n(s.v), { file: letter(s) }, { file: docLate().wcsLabel(s.wcs, g.list[0]!.nc.dialect) }, faceText(g, s) ?? ''];
  const { sites, findings } = g.report;
  return [
    [
      ['자리', '묶음', `중심 1(${u})`, `중심 2(${u})`, '축', '작업 좌표계', '면', '차례', '번호', '이름', '갈래', '알아본 것', `지름(${u})`, `끝(${u})`, `온 지름의 끝(${u})`, '들어간 수', `중심에서 벗어남(${u})`, '줄', '프로그램'],
      ...sites.flatMap((s, k) =>
        s.steps.map((x, i): LoadCell[] => {
          const t = g.tools[x.prog]!.get(x.tool);
          return [[k + 1, 0], [s.group + 1, 0], ...spot(s), [i + 1, 0], { file: x.tool >= 100000 || x.tool < 0 ? '' : `T${x.tool}` }, { file: t?.name ?? '' }, x.kind ? KIND_TEXT[x.kind] : NO_KIND, x.kind && t ? BY_TEXT[t.by] : '', x.dia ? n(x.dia) : '', n(x.tip * s.sign), x.full === null ? '' : n(x.full * s.sign), [x.dives.length, 0], n(x.dives.reduce((a, y) => Math.max(a, y.off), 0)), line(x.prog, x.dives[0]!.move), name(x.prog)];
        }),
      ),
    ],
    [
      ['확인할 것', '자리', `중심 1(${u})`, `중심 2(${u})`, '축', '작업 좌표계', '면', '공구', '견준 공구', '빠진 공구', '줄', '프로그램'],
      ...findings.flatMap((f) => f.sites.map((k, i): LoadCell[] => [HEAD[f.code], [k + 1, 0], ...spot(sites[k]!), { file: f.code === 'missing' || f.code === 'swapped' ? '' : toolText(g, f.prog, f.tool) }, { file: f.mate >= 0 ? toolText(g, f.mateProg, f.mate) : '' }, { file: f.gone.map((x) => toolText(g, x.prog, x.tool)).join(', ') }, line(f.moves[i]!.prog, f.moves[i]!.move), name(f.moves[i]!.prog)])),
    ],
  ];
}

/** 643차: 돌리기 전 확인의 한 줄(check-ui.ts). 점검을 켠 문서면 그 화면과 같은 답(더한 프로그램까지), 아니면 이 문서만. 그만두면 null */
export async function holeCheck(d: NcDoc, alive: () => boolean): Promise<CheckLine | null> {
  const nc = d.nc!;
  if (nc.lathe) return checkLine('holes', { there: !!nc.holes?.count, looked: false, count: 0, seen: [], gaps: [['선반의 구멍은 앱이 보지 않습니다.']] });
  const o: Open = open.get(d)?.nc === nc ? current(d) : { nc, main: { id: 0, name: d.name, nc, tools: toolsOf(nc) }, others: [], own: new Map(), bottom: nc.stock?.min[2] ?? null, paper: false, got: null, job: null, adding: false, again: () => {} };
  const g = await work(o, alive);
  if (!g) return null;
  const { sites, findings, lost } = g.report;
  const kinds = new Map<string, KindBy | null>();
  for (const s of sites) for (const x of s.steps) kinds.set(toolText(g, x.prog, x.tool), x.kind ? (g.tools[x.prog]!.get(x.tool)?.by ?? null) : null);
  const named = (by: KindBy | null): string[] => [...kinds].flatMap(([t, k]) => (k === by ? [t] : []));
  const [dim, guess] = [named(null), named('guess')];
  const first = findings.reduce<HoleFinding | null>((p, q) => (!p || q.level < p.level ? q : p), null);
  const at = first?.moves.find((m) => g.list[m.prog] === o.main);
  const gaps: Mixed[] = [
    ...(lost ? [[`비스듬히 뚫거나 면을 몰라 넣지 않은 구멍이 ${fmtInt(lost)}개 있습니다.`]] : []),
    ...(dim.length ? [mix`갈래를 모르는 공구: ${fileList(dim)}. 공구 탭의 「구멍마다의 공정 점검」에서 고르십시오.`] : []),
    ...(guess.length ? [mix`갈래를 짐작한 공구: ${fileList(guess)}. 맞는지 공구 탭의 「구멍마다의 공정 점검」에서 보십시오.`] : []),
    ...(o.bottom === null && sites.length ? [['소재의 아랫면을 몰라 통하는 구멍인지는 가리지 않았습니다. 넣으면 드릴의 끝만 나간 구멍도 찾습니다.']] : []),
  ];
  return checkLine('holes', {
    there: sites.length + lost > 0,
    looked: sites.length > 0,
    count: findings.length,
    seen: [[`구멍 자리 ${fmtInt(sites.length)}곳 · 묶음 ${fmtInt(g.report.groups.length)}개`]],
    worst: first && { line: at ? nc.moves.line[at.move]! : -1, text: joinMixed([[HEAD[first.code]], [{ file: toolText(g, first.prog, first.tool) }]]) },
    gaps,
  });
}
