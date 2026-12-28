/**
 * 618차: 정보 탭의 「기계의 이동 범위」 — 누를 때 받는 조각(셈은 src/reach.ts, 해석은 워커).
 *
 * - 기계마다 이름을 붙여 축의 범위 · G28 기준점 · 작업 원점 · 공구 길이를 이 브라우저에 기억하고(mm), 파일로 주고받는다. 앱이 정해 둔 수는 없다. 칸에는 문서의 단위로 보인다.
 * - 원점과 공구 길이는 이 프로그램이 쓰는 것만 칸을 둔다(프로그램이 스스로 값을 적은 것은 빼고).
 * - 값을 고치면 답만 다시 그린다: 칸을 다시 만들면 옮겨 가던 초점이 사라진다. 쓰는 원점이 달라졌을 때만 칸도 새로 만든다.
 * - 619차: 점검을 켠 문서면 같은 표와 말을 작업 시트(printReach)에도 싣고, CSV로 저장한다(reachTables).
 */
import './edit.css';
import { reachRanges, type ReachRange, type ReachResult, type ReachSetup } from '../reach';
import { bookBar } from './book-ui';
import { ParseWorkerClient } from './client';
import { centered } from './comp-ui';
import { lineOf as checkLine, type CheckLine } from './check-doc';
import { docLate } from './core';
import { lineAtLabel, unitLabel, type NcDoc } from './doc';
import { h, mixSpan, putLive } from './dom';
import { fileText, joinMixed, mix, type Mixed } from './filetext';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import type { LoadCell } from './load-ui';
import { machine, none, shop } from './machine';
import { COORD_RANGE, NUM_ANY, readNum, type InfoPanel } from './panel-info';
import { errorParts } from './protocol';
import { seatWcs, type SeatNote } from '../seat-note';
import { driftOf, driftText, filled, seatRows } from './seat-doc';
import { settingsOpenOptions, type NcSettings, type Xyz } from './settings';

/** 저장한 파일의 표지 */
const FILE = 'opencad-nc-machine';
const AXES = ['X', 'Y', 'Z'] as const;
const TOP = 20;

interface Seen {
  /** 이 결과를 낸 해석(고쳐 읽으면 다시 본다)과 값 */
  nc: NcDoc['nc'];
  key: string;
  result: ReachResult | null;
  error: unknown;
  /** 셈하는 중(619차: 화면과 작업 시트가 같은 것을 함께 물으면 하나를 기다린다 — 둘째가 첫째를 멈추면 첫째의 거절이 오류로 남는다) */
  busy: { nc: NcDoc['nc']; key: string; done: Promise<boolean> } | null;
}
/** 켠 문서와 마지막 답 */
const open = new WeakMap<NcDoc, Seen>();
export const reachOn = (d: NcDoc): boolean => open.has(d);
export function startReach(d: NcDoc): void {
  open.set(d, { nc: null, key: '', result: null, error: null, busy: null });
}

let client: ParseWorkerClient | null = null;
const current = (): ReachSetup => shop.book!.list[shop.book!.use]!;
/** 지금 값으로 이미 셈했나(셈하는 동안 result는 앞의 답이다) */
const keyOf = (d: NcDoc): string => JSON.stringify(setupFor(d));
/** 621차: 공구 중심의 길로 본 프로그램이면(고른 것이나 길의 꼴 — comp-ui.ts) 주석의 지름만큼 옮기지 않는다 */
/** 645차: 원점을 넣지 않은 자리는, 넣은 자리의 원점과 자리마다의 거리(정보 탭)에서 셈한다 */
const setupFor = (d: NcDoc): ReachSetup => ({ ...current(), origins: fill(d).origins, ...(centered(d) ? { center: true } : {}) });
const fill = (d: NcDoc): ReturnType<typeof filled> => filled(seatRows(d.nc!), current().origins, d.nc!.units === 'inch');
/** 지금 고른 기계에 넣은 원점들(mm) */
export const machineOrigins = (): ReachSetup['origins'] => {
  const { use, list } = shop.get();
  return list[use]?.origins ?? {};
};
const fresh = (d: NcDoc, seen: Seen): boolean => !seen.busy && seen.nc === d.nc && seen.key === keyOf(d) && !!(seen.result || seen.error);
/** 지금 고른 기계의 값으로 셈한다. 그 사이 값이나 문서가 바뀌었으면 거짓(뒤의 답을 기다린다) */
function settle(d: NcDoc, seen: Seen, settings: NcSettings): Promise<boolean> {
  const key = keyOf(d);
  if (seen.busy?.nc !== d.nc || seen.busy!.key !== key) {
    const run = { nc: d.nc, key, done: ask(d, seen, settings, key).finally(() => seen.busy === run && (seen.busy = null)) };
    seen.busy = run;
  }
  return seen.busy!.done;
}
async function ask(d: NcDoc, seen: Seen, settings: NcSettings, key: string): Promise<boolean> {
  const nc = d.nc!;
  const setup = setupFor(d);
  Object.assign(seen, { nc, key, error: null });
  client ??= new ParseWorkerClient();
  const opts = { ...d.ncOptions, ...settingsOpenOptions(settings), ...(nc.kind === 'gcode' ? { dialect: nc.dialect, lathe: !!nc.lathe, ...(nc.latheSystem ? { latheSystem: nc.latheSystem } : {}) } : {}), jobMain: undefined, reach: setup };
  const same = (): boolean => seen.key === key && seen.nc === nc;
  try {
    const { reach } = await client.open(d.name, nc.source.bytes.slice().buffer, opts);
    if (same()) seen.result = reach!;
  } catch (e) {
    // 새 값으로 다시 보려고 멈춘 것이면 뒤의 답을 기다린다
    if (same()) Object.assign(seen, { error: e, result: null });
  }
  return same();
}

/** 643차: 이동 범위의 점검을 켜지 않은 문서(돌리기 전 확인에 더한 프로그램)의 답 */
const beside = new WeakMap<NcDoc, Seen>();
/** 643차: 돌리기 전 확인의 한 줄(check-ui.ts). 화면과 같은 답을 쓰고, 셈하는 중이면 함께 기다린다 */
export async function reachCheck(d: NcDoc, settings: NcSettings): Promise<CheckLine> {
  const { use, list } = shop.get();
  const axes = axesOf(d);
  const setup = list[use] && setupFor(d);
  if (!setup || axes.every((a) => setup.min[a] === null && setup.max[a] === null)) return checkLine('reach', { looked: false, count: 0, seen: [], gaps: [['기계가 움직이는 범위를 넣지 않았습니다. 정보 탭의 「기계의 이동 범위」에 넣으십시오.']] });
  let seen = open.get(d) ?? beside.get(d);
  if (!seen) beside.set(d, (seen = { nc: null, key: '', result: null, error: null, busy: null }));
  while (!fresh(d, seen)) if (!(await settle(d, seen, settings))) await Promise.resolve();
  const { result: r, error } = seen;
  if (!r) return checkLine('reach', { looked: false, count: 0, seen: [], gaps: [errorParts(error, false)] });
  if (r.odd) return checkLine('reach', { looked: false, count: 0, seen: [], gaps: [[verdict(d, setup, r)]] });
  const inch = d.nc!.units === 'inch';
  const u = unitLabel(d.scene.units);
  const size = (v: number): string => fmtNum(v / (inch ? 25.4 : 1), inch ? 4 : 3);
  const blank = missing(d, setup, r);
  const open_ = axes.flatMap((a) => [...(setup.min[a] === null ? [`${AXES[a]} 최소`] : []), ...(setup.max[a] === null ? [`${AXES[a]} 최대`] : [])]);
  const lost = axes.filter((a) => r.unknown[a]);
  const near = axes.flatMap((a) => ([0, 1] as const).flatMap((s) => (r.near[a]![s] ? [{ a, s, ...r.near[a]![s]! }] : []))).reduce<{ a: number; s: 0 | 1; room: number; line: number } | null>((p, q) => (!p || q.room < p.room ? q : p), null);
  const top = r.overs.reduce<ReachResult['overs'][0] | null>((p, q) => (!p || q.by > p.by ? q : p), null);
  const gaps: Mixed[] = [
    ...(seatNotes(d).length ? seatNotes(d) : []),
    ...(open_.length ? [mix`넣지 않아 견주지 않은 끝: ${joinMixed(open_.map((x) => [x]))}`] : []),
    ...(blank.length ? [mix`넣지 않은 값이 든 자리는 보지 않았습니다: ${joinMixed(blank.map((x) => [x]))}`] : []),
    ...(lost.length && !blank.length ? [mix`자리를 모르는 이동이 있습니다: ${joinMixed(lost.map((a) => [AXES[a]!]))}`] : []),
    ...(r.blind ? [[`기울인 평면이나 공구 끝점 제어로 가는 자리 ${fmtInt(r.blind)}개는 보지 않았습니다. 회전축의 중심을 몰라 직선 축의 자리를 알 수 없습니다.`]] : []),
    ...(r.loose ? [[`얼마나 옮기는지 모르는 반경 보정의 이동 ${fmtInt(r.loose)}개는 적힌 자리로 봤습니다.`]] : []),
  ];
  return checkLine('reach', {
    looked: axes.some((a) => r.seen[a] && (setup.min[a] !== null || setup.max[a] !== null)),
    count: new Set(r.overs.map((v) => v.line)).size,
    seen: [
      joinMixed([[fileText(use)], ...axes.map((a): Mixed => [{ file: `${AXES[a]} ${setup.min[a] === null ? '—' : size(setup.min[a]!)} ~ ${setup.max[a] === null ? '—' : size(setup.max[a]!)} ${u}` }])]),
      ...(near && near.room >= 0 && !top ? [joinMixed([[`가장 좁은 여유 ${size(near.room)} ${u}`], [near.s ? `${AXES[near.a]} 최대` : `${AXES[near.a]} 최소`], [`줄 ${fmtInt(near.line + 1)}`]])] : []),
    ],
    worst: top && { line: top.line, text: [top.side ? `${AXES[top.axis]} 최대를 ${size(top.by)} ${u} 넘음` : `${AXES[top.axis]} 최소를 ${size(top.by)} ${u} 넘음`] },
    gaps,
  });
}

/** 624차: 지은 글이 지금 고른 기계의 이동 범위에 드는지 [기계 이름, 한 줄]. 범위를 넣지 않았으면 null. 644차: seats = 처음 자리의 원점에서 잰 자리들 — 원점을 넣지 않은 좌표계는 처음 것에서 셈한다 */
export async function reachOnce(d: NcDoc, bytes: Uint8Array<ArrayBuffer>, settings: NcSettings, seats: readonly SeatNote[] = []): Promise<[string, string] | null> {
  const { use, list } = shop.get();
  const setup = list[use];
  if (!setup || [...setup.min, ...setup.max].every((v) => v === null)) return null;
  const nc = d.nc!;
  const own = new ParseWorkerClient();
  const reach0 = setupFor(d);
  const { origins } = filled(seats.flatMap((s) => (s.wcs && s.at ? [{ wcs: -1, name: seatWcs(s.wcs), n: s.n, at: s.at, own: 0, note: null }] : [])), current().origins, nc.units === 'inch');
  const opts = { ...d.ncOptions, ...settingsOpenOptions(settings), dialect: nc.dialect, lathe: !!nc.lathe, jobMain: undefined, reach: { ...reach0, origins } };
  const { reach } = await own.open(d.name, bytes.slice().buffer, opts).finally(() => own.dispose());
  return reach ? [use, verdict(d, setup, reach)] : null;
}

// ───────────────────────── 답을 적는 말(화면 · 작업 시트 · CSV가 같은 것을 쓴다) ─────────────────────────

const SAVE = '이동 범위 CSV로 저장';
const PLACE = '프로그램이 다 들어가게 두는 범위';
const LOOSE = '보정 값만큼 더 갈 수 있음';
/** 작업 시트에 적는 넘는 줄의 수. 모두는 CSV에 */
const PRINTED = 40;
const axesOf = (d: NcDoc): number[] => (d.nc!.lathe ? [0, 2] : [0, 1, 2]);

/** 645차: 넣지 않은 원점을 어디서 셈했는지와, 넣은 원점이 그린 자리와 다른 좌표계 */
function seatNotes(d: NcDoc): Mixed[] {
  const rows = seatRows(d.nc!);
  if (!rows) return [];
  const inch = d.nc!.units === 'inch';
  const { from } = fill(d);
  const { off } = driftOf(rows, current().origins, inch);
  return [
    ...(from.length ? [mix`넣지 않은 원점은, 넣은 원점과 자리마다의 거리에서 셈했습니다: ${joinMixed(from.map((n): Mixed => [{ file: n }]))}`] : []),
    ...off.map((x) => driftText(x, unitLabel(d.scene.units), inch ? 4 : 3)),
  ];
}

/** 몇 줄이 넘는지 한 줄 */
function verdict(d: NcDoc, { min, max }: ReachSetup, r: ReachResult): string {
  const axes = axesOf(d);
  if (r.odd) return '이 프로그램은 매크로가 자리를 읽어 길을 바꾸므로 볼 수 없습니다.';
  if (axes.every((a) => min[a] === null && max[a] === null)) return '최소나 최대를 넣으면 범위를 넘는 줄을 찾습니다.';
  // 한 줄이 두 축에서 넘으면 목록에는 둘이지만 줄은 하나다
  if (r.overs.length) return `범위를 넘는 줄 ${fmtInt(new Set(r.overs.map((v) => v.line)).size)}개`;
  // 619차: 얼마나 옮기는지 모르는 보정이 있으면 「모두 범위 안」이라고 하지 않는다
  return r.blind || r.loose || axes.some((a) => r.unknown[a]) ? '값을 아는 자리는 모두 범위 안입니다.' : '모두 범위 안입니다.';
}

/** 프로그램이 쓰는데 넣지 않은 원점과 길이 */
function missing(d: NcDoc, setup: ReachSetup, r: ReachResult): string[] {
  const axes = axesOf(d);
  const of = (names: string[], values: Record<string, (number | null)[]>, use: 'origin' | 'length'): string[] =>
    names.flatMap((n) => axes.filter((a) => r.uses.some((x) => x[use] === n && x.axis === a) && (values[n]?.[a] ?? null) === null).map((a) => (use === 'length' && !d.nc!.lathe ? n : `${n} ${AXES[a]}`)));
  return [...of(r.origins, setup.origins, 'origin'), ...of(r.lengths, setup.lengths, 'length'), ...axes.filter((a) => r.homeless[a] && r.unknown[a]).map((a) => `G28 ${AXES[a]}`)];
}

const rangesOf = (setup: ReachSetup, r: ReachResult): ReachRange[] => [...reachRanges(setup, r, 'origin'), ...reachRanges(setup, r, 'length')].filter((x) => Number.isFinite(x.lo) || Number.isFinite(x.hi) || x.without.length);
const ownOf = (setup: ReachSetup, x: ReachRange): number | null => (x.name in setup.origins ? setup.origins : setup.lengths)[x.name]?.[x.axis] ?? null;

interface Teller {
  /** 넘는 줄 하나(at을 주면 그 줄부터) */
  over(v: ReachResult['overs'][0], at?: Node): Node[];
  /** 축마다 가는 데와 여유 */
  far(look: string | null): HTMLElement;
  /** 값마다 둘 수 있는 범위(셈한 것이 없으면 null) */
  ranges(look: string | null): HTMLElement | null;
  /** 무엇을 보고 무엇을 보지 않았는지 */
  notes(): (Node | string)[][];
}
/** at = 그 줄을 적는 마디(화면은 누르는 것, 종이는 글) */
function teller(d: NcDoc, setup: ReachSetup, r: ReachResult, at: (line: number) => Node): Teller {
  const nc = d.nc!;
  const inch = nc.units === 'inch';
  const u = unitLabel(d.scene.units);
  const axes = axesOf(d);
  const size = (v: number): string => fmtNum(v / (inch ? 25.4 : 1), inch ? 4 : 3);
  const dia = (a: number): string => (nc.lathe && !a ? 'Ø' : '');
  const loose = (v: { loose?: true } | null | undefined): Node[] => (v?.loose ? [h('div', { class: 'ce-note' }, LOOSE)] : []);
  const num = (...c: (string | Node)[]): HTMLElement => h('td', { class: 'num' }, ...c);
  const cell = (v: { line: number; loose?: true } | null | undefined, text: string | Node = ''): HTMLElement => num(...(v ? [text, ' ', at(v.line), ...loose(v)] : ['—']));
  const end = (a: number, s: 0 | 1): HTMLElement => cell(r.ends[a]?.[s], `${dia(a)}${size(r.ends[a]?.[s].at ?? 0)}`);
  /** 넘었으면 음수를 굵게 */
  const room = (a: number, s: 0 | 1): HTMLElement => {
    const v = r.near[a]![s];
    return cell(v, v && v.room < 0 ? h('b', {}, size(v.room)) : size(v?.room ?? 0));
  };
  const table = (look: string | null, label: string, head: string[], rows: HTMLElement[]): HTMLElement =>
    h('table', { class: look, 'aria-label': label }, h('thead', {}, h('tr', {}, ...head.map((x, i) => h('th', { class: i ? 'num' : null }, x)))), h('tbody', {}, ...rows));
  const place = (x: ReachRange): HTMLElement => {
    const without = x.without.length ? [' ', h('span', { class: 'ce-note' }, `${x.without.join(' · ')} 값을 몰라 뺌`)] : [];
    const own = ownOf(setup, x);
    const bad = own !== null && (own < x.lo - 0.005 || own > x.hi + 0.005);
    const edge = (v: number, l: number): HTMLElement => num(...(Number.isFinite(v) ? [`${dia(x.axis)}${size(v)} `, at(l)] : ['—']));
    return h(
      'tr',
      {},
      h('td', { class: 'wrap' }, h('span', { translate: 'no' }, `${x.name} ${AXES[x.axis]}`), ...without),
      ...(x.hi < x.lo - 0.005 ? [h('td', { colspan: 2, class: 'wrap' }, h('b', {}, `어디에 두어도 ${size(x.lo - x.hi)} ${u} 넘음`))] : [edge(x.lo, x.loLine), edge(x.hi, x.hiLine)]),
      num(own === null ? '—' : bad ? h('b', {}, `${dia(x.axis)}${size(own)}`) : `${dia(x.axis)}${size(own)}`),
    );
  };
  return {
    over: (v, line) =>
      [
        ...(line ? [line] : []),
        h('b', {}, v.side ? `${AXES[v.axis]} 최대를 ${size(v.by)} ${u} 넘음` : `${AXES[v.axis]} 최소를 ${size(v.by)} ${u} 넘음`),
        h('span', {}, `기계 좌표 ${AXES[v.axis]} ${dia(v.axis)}${size(v.at)}`),
        ...(v.loose ? [h('span', {}, LOOSE)] : []),
      ].flatMap((x, i) => (i ? [document.createTextNode(' · '), x] : [x])),
    far: (look) => table(look, '축마다 가는 데와 여유', ['축', '가장 작은 자리', '가장 큰 자리', '최소까지 여유', '최대까지 여유'], axes.map((a) => h('tr', {}, h('td', {}, AXES[a]!), end(a, 0), end(a, 1), room(a, 0), room(a, 1)))),
    ranges: (look) => {
      const list = rangesOf(setup, r);
      return list.length ? table(look, PLACE, ['값', '최소', '최대', '지금'], list.map(place)) : null;
    },
    notes: () => {
      const blank = missing(d, setup, r);
      return [
        ...(rangesOf(setup, r).length ? [['한 값만 옮기고 나머지는 지금 값 그대로일 때입니다.']] : []),
        ...(axes.some((a) => r.mixed[a]) ? [[`${axes.filter((a) => r.mixed[a]).map((a) => AXES[a]).join(' · ')}은(는) G92로 원점을 옮긴 채 좌표계를 바꿔 어디에 두면 되는지 셈하지 않았습니다.`]] : []),
        ...seatNotes(d).map((t) => [mixSpan(t)]),
        ...(blank.length ? [[`넣지 않은 값이 든 자리는 보지 않았습니다: ${blank.join(' · ')}`]] : []),
        ...(r.blind ? [[`기울인 평면이나 공구 끝점 제어로 가는 자리 ${fmtInt(r.blind)}개는 보지 않았습니다. 회전축의 중심을 몰라 직선 축의 자리를 알 수 없습니다.`, ' ', at(r.blindLine)]] : []),
        ...(r.comp.length
          ? [
              [
                h('span', {}, r.radii.every((n) => typeof setup.radii?.[n]?.[2] === 'number') && r.radii.length ? '반경 보정을 켠 이동은 보정 값만큼 옮긴 길로 봤습니다:' : '반경 보정을 켠 이동은 공구의 반지름만큼 옮긴 길로 봤습니다. 기계에 넣은 보정 값이 다르면 그만큼 다릅니다:'),
                ...r.comp.slice(0, 8).flatMap((c, i) => [i ? ' · ' : ' ', h('span', {}, `반지름 ${fmtNum(c.radius)} ${u}`), ...(c.source ? [' (', h('span', {}, c.source), ')'] : [])]),
                ...(r.comp.length > 8 ? [' ', h('span', {}, `… ${fmtInt(r.comp.length - 8)}개 더`)] : []),
              ],
            ]
          : []),
        ...(centered(d) ? [['적힌 길이 이미 옮겨 둔 공구 중심의 길이라고 보고(깎기 탭), 반경 보정을 켠 이동을 옮기지 않았습니다.']] : []),
        ...(r.loose ? [[nc.lathe ? `노즈 반지름이나 날이 향한 쪽을 몰라, 반경 보정을 켠 이동 ${fmtInt(r.loose)}개는 적힌 자리로 봤습니다. 보정 값만큼 더 갈 수 있습니다.` : `공구의 반지름을 몰라, 반경 보정을 켠 이동 ${fmtInt(r.loose)}개는 적힌 자리로 봤습니다. 보정 값만큼 더 갈 수 있습니다.`, ' ', at(r.looseLine)]] : []),
        ['여유에는 기계 좌표로 적은 줄(G53 · G28 · SUPA · M91)을 넣지 않습니다. 공구를 바꾸는 팔과 고정구, 회전축의 범위는 보지 않습니다. 기계에서 처음 돌릴 때는 공운전으로 다시 확인하십시오.'],
      ];
    },
  };
}

/** 619차: 작업 시트에 싣는 것(점검을 켠 문서만 — panel-info.ts). 셈하지 못했으면 까닭 */
export async function printReach(d: NcDoc, settings: NcSettings): Promise<HTMLElement[]> {
  const seen = open.get(d)!;
  if (!shop.get().use) return [];
  // 재는 사이에 값을 고쳤으면 그 값으로 다시
  while (!fresh(d, seen)) if (!(await settle(d, seen, settings))) await Promise.resolve();
  const setup = setupFor(d);
  const note = (...c: (Node | string)[]): HTMLElement => h('p', { class: 'sheet-note' }, ...c);
  const title = h('h2', {}, '기계의 이동 범위');
  const { result: r, error } = seen;
  if (!r) return [title, note(mixSpan(errorParts(error, false)))];
  const at = (l: number): Node => mixSpan(lineAtLabel(d, l));
  const t = teller(d, setup, r, at);
  const head = note(h('b', {}, verdict(d, setup, r)), ' (', h('span', { translate: 'no' }, shop.get().use), ')');
  if (r.odd) return [title, head];
  const more = r.overs.length - PRINTED;
  const ranges = t.ranges(null);
  return [
    title,
    head,
    ...(r.overs.length ? [h('ul', {}, ...r.overs.slice(0, PRINTED).map((v) => h('li', {}, ...t.over(v, at(v.line)))), more > 0 ? h('li', {}, `… ${fmtInt(more)}개 더`) : null)] : []),
    ...(more > 0 ? [note('모든 줄은 정보 탭의 「이동 범위 CSV로 저장」에 있습니다.')] : []),
    t.far(null),
    ...(ranges ? [h('h2', {}, PLACE), ranges] : []),
    ...t.notes().map((n) => note(...n)),
  ];
}

/** 619차: CSV의 네 표: 넘는 줄, 축마다, 값마다 둘 범위, 본 것과 보지 않은 것. 길이는 문서의 단위 */
function reachTables(d: NcDoc, setup: ReachSetup, r: ReachResult): LoadCell[][][] {
  const nc = d.nc!;
  const inch = nc.units === 'inch';
  const u = unitLabel(d.scene.units);
  const axes = axesOf(d);
  const num = (v: number | null | undefined): LoadCell => (v === null || v === undefined || !Number.isFinite(v) ? '' : [v / (inch ? 25.4 : 1), inch ? 4 : 3]);
  const line = (l: number | undefined): LoadCell => (l === undefined || l < 0 ? '' : { line: l });
  const soft = (v: { loose?: true } | null | undefined): LoadCell => (v?.loose ? LOOSE : '');
  const own = { file: shop.get().use };
  const blank = missing(d, setup, r);
  return [
    [
      ['기계', '줄', '축', '최소/최대', `넘은 값(${u})`, `기계 좌표(${u})`, '횟수', '반경 보정'],
      ...r.overs.map((v): LoadCell[] => [own, line(v.line), AXES[v.axis]!, v.side ? '최대' : '최소', num(v.by), num(v.at), [v.count, 0], soft(v)]),
    ],
    [
      ['축', `최소(${u})`, `최대(${u})`, `가장 작은 자리(${u})`, '줄', `가장 큰 자리(${u})`, '줄', `최소까지 여유(${u})`, '줄', `최대까지 여유(${u})`, '줄', '반경 보정'],
      ...axes.map((a): LoadCell[] => {
        const [e, n] = [r.ends[a], r.near[a]!];
        return [AXES[a]!, num(setup.min[a]), num(setup.max[a]), num(e?.[0].at), line(e?.[0].line), num(e?.[1].at), line(e?.[1].line), num(n[0]?.room), line(n[0]?.line), num(n[1]?.room), line(n[1]?.line), soft([e?.[0], e?.[1], n[0], n[1]].find((v) => v?.loose))];
      }),
    ],
    [
      ['값', '축', `지금(${u})`, `최소(${u})`, '줄', `최대(${u})`, '줄', '몰라서 뺀 값'],
      ...rangesOf(setup, r).map((x): LoadCell[] => [{ file: x.name }, AXES[x.axis]!, num(ownOf(setup, x)), num(x.lo), line(x.loLine), num(x.hi), line(x.hiLine), x.without.length ? { file: x.without.join(' ') } : '']),
    ],
    [
      ['본 것과 보지 않은 것'],
      [verdict(d, setup, r)],
      ...seatNotes(d).map((t): LoadCell[] => [{ file: mixSpan(t, undefined, true).textContent ?? '' }]),
      ...(blank.length ? [[`넣지 않은 값이 든 자리는 보지 않았습니다: ${blank.join(' · ')}`]] : []),
      ...(r.blind ? [[`기울인 평면이나 공구 끝점 제어로 가는 자리 ${fmtInt(r.blind)}개는 보지 않았습니다. 회전축의 중심을 몰라 직선 축의 자리를 알 수 없습니다.`]] : []),
      ...r.comp.map((c): LoadCell[] => ['반경 보정', `반지름 ${fmtNum(c.radius)} ${u}`, c.source]),
    ],
  ];
}

/** 묶음의 제목 밑을 채운다 */
export function renderReach(p: InfoPanel, d: NcDoc, box: HTMLElement): void {
  const nc = d.nc!;
  const seen = open.get(d)!;
  const inch = nc.units === 'inch';
  const k = inch ? 25.4 : 1;
  const u = unitLabel(d.scene.units);
  const axes = nc.lathe ? [0, 2] : [0, 1, 2];
  const { settings } = p.host;
  if (!shop.get().use) {
    // 「기계·읽기 설정」에 넣어 둔 원점과 기준점이 있으면 거기서 시작한다
    const name = `${uiText('기계')} 1`;
    shop.book = { use: name, list: { [name]: { ...machine({}), home: [...settings.referenceMm], origins: { G54: [...settings.offsetMm] } } } };
  }
  const now = current;
  /** 621차: 반경 보정 값은 깎기도 쓴다 */
  const follow = (): void => {
    (p.host as { simPick?(): { compChanged(): void } | null }).simPick?.()?.compChanged();
    docLate().followTime(p.host as never, d);
  };
  const edit = (change: (m: ReachSetup) => void): void => {
    const m = structuredClone(now());
    change(m);
    const { use, list } = shop.get();
    shop.save({ use, list: { ...list, [use]: m } });
    follow();
    void look();
  };

  // ── 기계 고르기 ──
  const bar = bookBar<ReachSetup>({
    word: '기계',
    say: { name: '기계의 이름', add: '기계 더하기', drop: '기계 지우기', dropped: '기계를 지웠습니다.', save: '기계 파일로 저장', saved: '기계를 파일로 저장했습니다.', load: '기계 파일 열기…', alien: '이 앱에서 저장한 기계 파일이 아닙니다.' },
    mark: FILE,
    tail: '.machine.json',
    field: 'machines',
    get: shop.get,
    put: (next) => {
      shop.save(next);
      if (!next.use) shop.book = null;
      follow();
    },
    one: machine,
    again: () => {
      renderReach(p, d, box);
      box.querySelector('select')?.focus({ preventScroll: true });
    },
    alive: () => box.isConnected,
    touch: p.host.touch,
  });

  // ── 수 칸 ──
  const show = (v: number | null | undefined): string => (typeof v === 'number' ? String(Number((v / k).toFixed(inch ? 5 : 4))) : '');
  const line = (label: string, about: HTMLElement | string, get: (m: ReachSetup) => (number | null)[] | undefined, set: (m: ReachSetup, v: Xyz) => void, on = axes, sign = ''): HTMLElement =>
    h(
      'div',
      { class: 'prop-row edit' },
      typeof about === 'string' ? h('span', { class: 'k' }, about) : about,
      h(
        'span',
        { class: 'xyz-input' },
        ...on.map((a) => {
          const el = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': `${label} — ${AXES[a]}`, placeholder: AXES[a]! });
          // 620차: 보정 값은 축이 아니라 반지름이다
          if (sign) {
            el.placeholder = sign;
            el.setAttribute('aria-label', `${label} 반경 보정 값`);
          }
          el.value = show(get(now())?.[a]);
          el.addEventListener('change', () => {
            const n = readNum(el, NUM_ANY, undefined, [COORD_RANGE[0] / k, COORD_RANGE[1] / k, COORD_RANGE[2]]);
            if (n === undefined) return;
            edit((m) => {
              const v = [...(get(m) ?? none())] as Xyz;
              v[a] = n === null ? null : n * k;
              set(m, v);
            });
          });
          return el;
        }),
      ),
    );
  const own = (text: string): HTMLElement => h('span', { class: 'k', translate: 'no' }, text);
  const fixed = [
    line('최소', `최소(${u})`, (m) => m.min, (m, v) => (m.min = v)),
    line('최대', `최대(${u})`, (m) => m.max, (m, v) => (m.max = v)),
    line('G28 기준점', `G28 기준점(${u})`, (m) => m.home, (m, v) => (m.home = v)),
  ];
  const used = h('div');
  /** 칸을 만든 원점과 길이 */
  let made = '';
  const names = (r: ReachResult): void => {
    const key = JSON.stringify([r.origins, r.lengths, r.radii]);
    if (key === made) return;
    made = key;
    used.replaceChildren(
      ...(r.origins.length ? [h('h4', {}, `작업 원점의 기계 좌표(${u})`), ...r.origins.map((n) => line(n, own(n), (m) => m.origins[n], (m, v) => (m.origins[n] = v)))] : []),
      ...(r.lengths.length ? [h('h4', {}, `공구 길이 보정(${u})`), ...r.lengths.map((n) => line(n, own(n), (m) => m.lengths[n], (m, v) => (m.lengths[n] = v), nc.lathe ? axes : [2]))] : []),
      ...(r.radii.length
        ? [
            h('h4', {}, `반경 보정 값 — 반지름(${u})`),
            ...r.radii.map((n) => line(n, own(n), (m) => m.radii?.[n], (m, v) => ((m.radii ??= {})[n] = v), [2], 'R')),
            h('p', { class: 'hint' }, '보정 화면의 값을 반지름으로 넣으십시오(지름으로 받는 기계면 그 반, 마모 값이 따로 있으면 더해서). 공구 중심의 길로 낸 프로그램이면 0이나 마모 값뿐입니다. 비워 두면 공구 주석의 지름으로 봅니다.'),
          ]
        : []),
      h('p', { class: 'hint' }, '기계의 원점 화면과 공구 보정 화면에 있는 지금 값을 부호까지 그대로 넣으십시오. 밖(공통) 원점이 0이 아니면 원점에 더하십시오. 비워 두면 그 자리는 모름입니다.'),
    );
  };

  // ── 답 ──
  /** 몇 줄이 넘는지 한 줄(값을 고칠 때마다 읽어 준다)과 그 밑의 표들 */
  const state = h('p', { class: 'reach-state', role: 'status' });
  const says = h('div', { class: 'reach-out' });
  const go = (l: number): HTMLButtonElement => {
    const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, l)));
    b.addEventListener('click', () => p.gotoWarning({ text: `reach ${l}`, line: l, lines: [l] }));
    return b;
  };
  const csv = h('button', { class: 'btn small', type: 'button' }, SAVE);
  csv.addEventListener('click', () => docLate().withExport(SAVE, (m) => m.saveReach(d, reachTables(d, setupFor(d), seen.result!))));
  const answer = (r: ReachResult): (Node | null)[] => {
    const t = teller(d, setupFor(d), r, go);
    const item = (i: number): HTMLElement => {
      const v = r.overs[i]!;
      const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, v.line), 'ln'), h('span', { class: 'msg' }, ...t.over(v)), v.count > 1 ? h('span', { class: 'cnt' }, `모두 ${fmtInt(v.count)}번`) : null);
      b.addEventListener('click', () => p.gotoWarning({ text: `reach ${v.line}`, line: v.line, lines: [v.line] }));
      return h('li', {}, b);
    };
    const ranges = t.ranges('grid');
    return [
      ...(r.overs.length ? docLate().moreList(d, 'reach', h('ul', { class: 'warn-list' }), r.overs.length, TOP, item) : []),
      h('div', { class: 'table-wrap' }, t.far('grid')),
      ...(ranges ? [h('h4', {}, PLACE), h('div', { class: 'table-wrap' }, ranges)] : []),
      ...t.notes().map((n) => h('p', { class: 'hint' }, ...n)),
      h('div', { class: 'share-actions' }, csv),
      h('p', { class: 'hint' }, '점검을 켠 동안 인쇄하는 작업 시트에도 이 답이 실립니다.'),
    ];
  };
  const paint = (busy = false): void => {
    if (seen.result) names(seen.result);
    const { result: r, error } = seen;
    putLive(state, error ? mixSpan(errorParts(error, false)) : h('b', {}, r && !busy ? verdict(d, now(), r) : '셈하는 중입니다.'));
    says.replaceChildren(...(r && !error && !r.odd ? answer(r).filter((n) => n !== null) : []));
  };
  const look = async (): Promise<void> => {
    if (fresh(d, seen)) return paint();
    paint(true);
    if ((await settle(d, seen, settings)) && says.isConnected) paint();
  };

  box.replaceChildren(
    ...bar,
    h('h4', {}, '움직이는 범위(기계 좌표)'),
    ...(nc.lathe ? [h('p', { class: 'hint' }, 'X는 모두 지름입니다.')] : []),
    ...fixed,
    used,
    state,
    says,
  );
  void look();
}
