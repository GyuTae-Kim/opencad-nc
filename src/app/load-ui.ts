/**
 * 605차: 깎기 탭의 「한꺼번에 깎는 양」 — 재생 시간에 따른 부피율 그림, 공구마다의 표, 보통보다 뚜렷이 많이 깎는 곳(셈은 src/sim/load.ts).
 * 606차: 한 공구가 한 가공(황삭 · 다듬기)마다 보통 값이 다르면 표의 줄을 나눈다(src/sim/kinds.ts).
 * 잰 값과 같은 공구 안에서의 비만 적는다: 날 수 · 재질 · 기계의 힘이 파일에 없어 위험한지, 이송을 얼마로 할지는 말하지 않는다.
 * 612차: 여러 면에서 깎는 프로그램이면 그때까지 다른 면에서 깎아 낸 살을 빼고 잰 값이고, 합친 모양을 고르면 모든 면의 가공이 한 표에 있다.
 * 613차: 모든 면을 한 표로 볼 때는 줄마다 어느 면에서 깎은 것인지 나눠 적고, CSV에는 여러 면에서 깎는 프로그램이면 늘 면의 칸이 있다.
 * 617차: 이송으로 허공을 지난 시간(air-ui.ts)은 바로 밑의 제 묶음과, 같은 작업 시트 · 같은 CSV에 있다.
 * 607차: 같은 표와 목록을 작업 시트(printLoad)와 CSV(loadTables)에도 — 수를 글로 바꾸는 것은 loadText 한 곳이라 셋이 같다.
 */
import { airKnown, airTables, printAir, renderAir, type AirHost } from './air-ui';
import { docLate } from './core';
import { lineAtLabel, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { fmtInt, fmtNum } from './format';
import { ownAt } from '../seats';
import { formatDuration, playbackAt, totalTime } from '../view/playback';
import { AIR_LEAST } from '../sim/air';
import { SPOT, type LoadFace, type LoadKind, type LoadPeak, type LoadSide, type LoadSpot, type SimLoad } from '../sim/load';

/** 그래프의 칸 수 */
const GRAPH = 240;
const HIGH = 44;

/** 재생 막대를 고르게 나눈 경계의 자리(이동 + 비율) */
export function graphMarks(timeline: Float64Array): Float64Array {
  const total = totalTime(timeline);
  return Float64Array.from({ length: GRAPH + 1 }, (_, k) => {
    const p = playbackAt(timeline, (total * k) / GRAPH);
    return k < GRAPH ? p.move + p.frac : timeline.length;
  });
}

/** 깎는 양과, 그것을 잰 조건 */
export interface LoadHost {
  d: NcDoc;
  load: SimLoad;
  /** 소재 상자의 부피 */
  stock: number;
  /** 소재 상자를 절삭 범위에서 추정했음 */
  guessed: boolean;
  /** 소재 상자를 정한 곳(깎기 탭 「정한 곳」의 글) */
  from: string;
  /** 깎지 않은 절삭 이동이 있음(다른 면도 함께 보면 부품의 어디를 깎는지 모르는 것만) */
  skipped: boolean;
  /** 612차: 여러 면에서 깎는 프로그램이면 — 모든 면을 한 표로 / 이 면의 것을 다른 면도 보고 / 이 면의 소재로만 */
  across: 'all' | 'others' | 'alone' | null;
  /** 613차: 그 이동을 깎은 면의 이름(깎기 탭의 고르기와 같은 말). 면이 하나뿐인 프로그램이면 null */
  face: ((move: number) => string) | null;
  /** 공구 이름과, 파일 글이면 한 번 더 */
  name(tool: number): [string, string?];
  /** 그 줄과 이동으로(자리를 주면 3D에 표시) */
  go(move: number, at?: Pick<LoadSpot, 'move' | 'at'>): void;
}

/** 유효 숫자 셋이 되는 소수 자리 */
const places = (v: number): number => Math.max(0, 2 - Math.floor(Math.log10(Math.max(v, 1e-6))));
const sig = (v: number): string => fmtNum(v, places(v));

/** 문서 단위로 적는 말과 수 */
function loadText(d: NcDoc): { u: string; big: string; size(v: number): number; vol(v: number): string; feed(v: number): string; places: number } {
  const inch = d.nc!.units === 'inch';
  const size = (v: number): number => (inch ? v : v / 1000);
  return { u: inch ? 'in' : 'mm', big: inch ? 'in³' : 'cm³', size, vol: (v) => sig(size(v)), feed: (v) => fmtNum(v, inch ? 2 : 0), places: inch ? 2 : 0 };
}

/** 표의 줄: 공구마다 옆으로 깎은 것과 곧장 내려간 것, 가공을 나눴으면 가공마다, 모든 면을 모았으면 면마다 */
interface LoadRow {
  tool: number;
  down: boolean;
  s: LoadSide | LoadFace;
  kind: LoadKind | null;
  /** 그 가공(면마다면 그 면에서)이 깎기 시작한 이동 */
  move?: number;
}
function loadRows(load: SimLoad): LoadRow[] {
  const of = (tool: number, down: boolean, s: LoadSide | null): LoadRow[] =>
    !s ? [] : (s.kinds ?? [s]).flatMap((k): LoadRow[] => {
      const kind = 'feed' in k ? k : null;
      return k.faces ? k.faces.map((f) => ({ tool, down, s: f, kind, move: f.move })) : [{ tool, down, s: k, kind, ...(kind ? { move: kind.move } : {}) }];
    });
  return load.tools.flatMap((t) => [...of(t.tool, false, t.side), ...of(t.tool, true, t.down)]);
}

const toolSpan = (o: LoadHost, tool: number): HTMLElement => {
  const [text, named] = o.name(tool);
  return h('span', { translate: named !== undefined ? 'no' : null }, text);
};

/** 공구 표. line = 그 이동의 줄을 적는 마디(화면은 누르는 것, 종이는 글), look = 화면의 표 모양(종이는 sheet.css의 것) */
function loadTable(o: LoadHost, line: (move: number) => Node, look: string | null = null): HTMLElement {
  const { u, big, vol, feed } = loadText(o.d);
  const cell = (p: LoadPeak | null, value: (v: number) => string): HTMLElement => h('td', { class: 'num' }, ...(p ? [h('div', {}, value(p.value)), line(p.move)] : ['—']));
  const num = (text: string): HTMLElement => h('th', { class: 'num' }, text);
  return h(
    'table',
    { class: look, 'aria-label': '공구마다 한꺼번에 깎는 양' },
    h('thead', {}, h('tr', {}, h('th', {}, '번호'), num(`부피(${big})`), num(`가장 깊은 절입(${u})`), num(`보통 부피율(${big}/min)`), num(`가장 큰 부피율(${big}/min)`))),
    h(
      'tbody',
      {},
      ...loadRows(o.load).map(({ tool, down, s, kind: k, move }) =>
        h(
          'tr',
          {},
          h(
            'td',
            { class: 'wrap' },
            toolSpan(o, tool),
            ...(down ? [' ', h('span', {}, '곧장 내려감')] : []),
            // 깎은 면, 가공의 이송, 깎기 시작하는 줄
            ...(o.across === 'all' && move !== undefined ? [h('div', { style: 'min-width:6.5em' }, o.face!(move))] : []),
            ...(k ? [h('div', {}, h('span', {}, k.feed[0] === k.feed[1] ? `이송 ${feed(k.feed[0])} ${u}/min` : `이송 ${feed(k.feed[0])} ~ ${feed(k.feed[1])} ${u}/min`), ...(k.thin ? [' ', h('span', {}, '얇게 깎음')] : []))] : []),
            ...(move !== undefined ? [line(move)] : []),
          ),
          h('td', { class: 'num' }, vol(s.volume)),
          cell(s.depth, sig),
          h('td', { class: 'num' }, s.usual === null ? '—' : vol(s.usual)),
          cell(s.peak, vol),
        ),
      ),
    ),
  );
}

/** 그 공구를 두 면 넘게에서 썼나: 표의 보통 값은 면마다의 것이라, 견준 보통 값을 따로 적는다 */
const isSpread = (load: SimLoad, s?: LoadSpot): boolean => load.tools.some((t) => (!s || t.tool === s.tool) && [t.side, t.down].some((x) => (x?.kinds ?? [x]).some((k) => (k?.faces?.length ?? 0) > 1)));
/** 견준 보통 부피율 */
const usualOf = (load: SimLoad, s: LoadSpot): number | null | undefined => s.usual ?? load.tools.find((t) => t.tool === s.tool)?.[s.down ? 'down' : 'side']?.usual;

/** 뚜렷이 많이 깎는 곳 하나를 말하는 조각들(more = 비슷하게 되풀이된 수) */
function spotSays(o: LoadHost, s: LoadSpot, more: number): Node[] {
  const { u, big, vol, feed } = loadText(o.d);
  const usual = s.usual ?? (isSpread(o.load, s) ? usualOf(o.load, s) : null);
  const says = [
    toolSpan(o, s.tool),
    ...(o.across === 'all' ? [h('span', {}, o.face!(s.move))] : []),
    h('b', {}, `보통의 ${fmtNum(s.times, 1)}배`),
    ...(usual ? [h('span', {}, `보통 부피율 ${vol(usual)} ${big}/min`)] : []),
    ...(s.feed ? [h('span', {}, `이송 ${feed(s.feed[0])} ${u}/min(보통은 ${feed(s.feed[1])})`)] : []),
    ...(s.depth ? [h('span', {}, `깊이 ${sig(s.depth)} ${u}`)] : []),
    ...(s.down ? [h('span', {}, '곧장 내려감')] : s.width ? [h('span', {}, `폭 ${sig(s.width)} ${u}`)] : []),
    h('span', { translate: 'no' }, ownAt(o.d.nc!, s.move, s.at).map((v, k) => `${'XYZ'[k]}${fmtNum(v)}`).join(' ')),
    ...(more ? [h('span', {}, `비슷한 곳이 ${fmtInt(more)}번 더 되풀이됨`)] : []),
  ];
  return says.flatMap((x, i) => (i ? [document.createTextNode(' · '), x] : [x]));
}

/** 617차: 허공의 시간을 적는 데 드는 것. 재지 않았으면 null */
function airHost(o: LoadHost): AirHost | null {
  const { air, tools } = o.load;
  if (!airKnown(air)) return null;
  const { u, feed } = loadText(o.d);
  const part = (tool: number, down: boolean, kind: number): string => {
    const t = tools.find((x) => x.tool === tool);
    const k = (down ? t?.down : t?.side)?.kinds?.[kind];
    return k ? (k.feed[0] === k.feed[1] ? `이송 ${feed(k.feed[0])} ${u}/min` : `이송 ${feed(k.feed[0])} ~ ${feed(k.feed[1])} ${u}/min`) : down ? '곧장 내려감' : '옆으로 깎음';
  };
  const { cell } = o.load;
  const inch = o.d.nc!.units === 'inch';
  const notes = [
    // 629차: 짧은 허공이 목록에 없는 까닭과, 허공이라 적은 데에 들 수 있는 것
    ...(cell ? [`한 칸은 ${fmtNum(cell, inch ? 4 : 3)} ${u}입니다. 벽에 칸의 대각선보다 가까이 지나는 길과, 접근과 이탈을 빼면 ${fmtNum(inch ? AIR_LEAST / 25.4 : AIR_LEAST, 2)} ${u}보다 짧은 길은 허공으로 적지 않습니다. 칸 하나 안에 남은 작은 귀를 깎는 길은 허공에 들 수 있습니다.`] : []),
    ...(o.guessed ? ['소재 상자를 절삭 범위에서 추정했습니다. 실제 소재가 더 크면 허공이라고 적은 데서 깎고, 더 작으면 소재 밖을 도는 시간이 빠져 있습니다. 「소재」에서 크기를 정하고 다시 보십시오.'] : []),
    ...(o.across === 'others' || o.across === 'alone' ? ['이 면에서 깎는 이동만 봤습니다.'] : []),
  ];
  return { d: o.d, air, part, notes, face: o.across === 'all' ? o.face : null, name: o.name, go: (move, at) => o.go(move, { move, at }) };
}

/** 이송을 아는 데가 있어 부피율을 셈했는지 */
const isRated = (load: SimLoad): boolean => load.tools.some((t) => t.side?.usual || t.down?.usual);
const spotCount = (load: SimLoad): number => load.spots.reduce((n, g) => n + g.length, 0);
const totalText = (o: LoadHost): string => {
  const { big, vol } = loadText(o.d);
  return `걷어 낸 부피는 모두 ${vol(o.load.volume)} ${big}입니다(소재 상자의 ${fmtNum((o.load.volume / Math.max(1e-12, o.stock)) * 100, 1)}%).`;
};
const NONE = (): string => `부피율이 보통의 ${fmtNum(SPOT)}배를 넘는 곳을 찾지 못했습니다.`;
const RATE = '부피율은 걷어 낸 부피를 적힌 이송으로 걸리는 시간으로 나눈 값입니다. 공구가 제 지름만큼 나아가는 동안의 평균이고, 가속과 감속은 셈하지 않습니다.';
const NO_RATE = '이송을 알 수 없어 부피율은 셈하지 않았습니다.';

/** 잰 조건에 달린 말 */
function caveats(o: LoadHost): string[] {
  const { load } = o;
  const { big, vol } = loadText(o.d);
  const rapid = load.tools.reduce((n, t) => n + t.rapid, 0);
  const blind = load.tools.reduce((n, t) => n + t.blind, 0);
  return [
    ...(o.across === 'all' ? ['합친 면의 가공을 한 표에 모았고, 그때까지 어느 면에서든 깎아 낸 살은 빼고 쟀습니다.'] : o.across === 'others' ? ['다른 면에서 그때까지 깎아 낸 살은 빼고 쟀습니다.'] : []),
    ...(isRated(load) && isSpread(load) ? ['한 공구를 여러 면에서 쓰면 표에는 면마다 나눠 적습니다. 많이 깎는 곳은 그 공구가 모든 면에서 깎는 보통 값에 견준 것입니다.'] : []),
    ...(o.across === 'all' || o.across === 'others' ? ['다른 면이 깎은 벽을 칸 하나보다 얇게 다시 깎는 곳은 절입에 넣지 않았습니다.'] : []),
    ...(o.across === 'alone' ? ['이 면의 소재로만 쟀습니다. 다른 면과의 자리를 알 수 없어, 다른 면이 먼저 깎아 낸 살도 깎는 것으로 셉니다.'] : []),
    ...(o.guessed ? ['소재 상자를 절삭 범위에서 추정했습니다. 처음 깎는 층과 가장자리의 값은 소재 상자에 달려 있습니다.'] : []),
    ...(rapid > 0 ? [`급속 이동이 걷어 낸 ${vol(rapid)} ${big}도 모두의 부피에 들었습니다.`] : []),
    ...(isRated(load) && blind > 0 ? [`이송을 모르는 이동이 걷어 낸 부피(${vol(blind)} ${big})는 부피율에 넣지 않았습니다.`] : []),
    ...(load.coarse ? ['칸에 견주어 가는 공구는 지름 대신 칸 여덟 개만큼 나아가는 동안의 평균으로 쟀습니다.'] : []),
    ...(o.skipped && o.across !== 'alone' ? ['깎지 않은 이동이 없앴을 살까지 세어, 그 뒤의 값은 실제보다 클 수 있습니다.'] : []),
  ];
}

/** 617차: 「이송으로 허공을 지난 시간」 묶음의 마디들. 재지 않았거나 이송을 모르면 null */
export function renderLoadAir(o: LoadHost): (Node | null)[] | null {
  const air = airHost(o);
  return air && renderAir(air);
}

/** 묶음의 마디들과, 재생 자리가 바뀔 때 부를 것 */
export function renderLoad(o: LoadHost): { nodes: (Node | null)[]; follow(sec: number | null): void } {
  const { d, load } = o;
  const { big, vol } = loadText(d);
  const hint = (text: string | false): HTMLElement | null => (text ? h('p', { class: 'hint' }, text) : null);
  const line = (move: number): HTMLElement => {
    const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, d.nc!.moves.line[move]!)));
    b.addEventListener('click', () => o.go(move));
    return b;
  };

  // ── 뚜렷이 많이 깎는 곳 ──
  const item = (s: LoadSpot, more: number): HTMLElement => {
    const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, d.nc!.moves.line[s.move]!), 'ln'), h('span', { class: 'msg' }, ...spotSays(o, s, more)));
    b.addEventListener('click', () => o.go(s.move, s));
    return h('li', {}, b);
  };
  const list = (i: number): HTMLElement => {
    const [top, ...rest] = load.spots[i]!;
    const li = item(top!, rest.length);
    if (rest.length) for (const el of docLate().moreList(d, `load${i}`, h('ul', { class: 'warn-list' }), rest.length, 0, (k) => item(rest[k]!, 0))) if (el) li.append(el);
    return li;
  };
  const rated = isRated(load);
  const times = fmtNum(SPOT);
  const split = load.tools.some((t) => t.side?.kinds || t.down?.kinds);
  const graph = rated ? drawGraph(o, (v) => `${vol(v)} ${big}/min`) : null;
  const save = h('button', { class: 'btn small', type: 'button' }, SAVE);
  save.addEventListener('click', () => docLate().withExport(SAVE, (m) => m.saveLoad(d, loadTables(o))));
  return {
    nodes: [
      hint(totalText(o)),
      ...(graph?.nodes ?? []),
      h('div', { class: 'table-wrap' }, loadTable(o, line, 'grid')),
      ...(rated
        ? [
            h('h4', { class: 'sim-skip-head' }, h('b', {}, `보통보다 뚜렷이 많이 깎는 곳 ${fmtInt(spotCount(load))}곳`)),
            ...(load.spots.length ? docLate().moreList(d, 'load', h('ul', { class: 'warn-list' }), load.spots.length, 50, list) : [hint(NONE())]),
            hint(load.unsure > 0 && `보통보다 많이 깎지만 ${times}배가 넘는지는 칸이 커서 알 수 없는 곳이 ${fmtInt(load.unsure)}곳 있습니다. 해상도를 높이면 더 가려집니다.`),
            hint(RATE),
            hint(`보통 값은 그 공구가 소재를 깎는 시간의 가운뎃값입니다. 보통의 ${times}배가 넘는 곳만 적고, 칸이 커서 확실하지 않은 곳은 적지 않습니다. 폭은 걷어 낸 부피를 나아간 길이와 깊이로 나눈 값입니다.`),
            hint(split && '한 공구가 황삭과 다듬기처럼 깎는 양이 뚜렷이 다른 가공을 하면 나눠 적고, 보통 값도 가공마다 냅니다. 이송이나 회전수가 바뀌거나 멈춘 데, 굵게 깎은 데를 얇게 다시 따라가는 데서 나눕니다. 공구와 함께 적은 줄에서 그 가공이 깎기 시작합니다.'),
          ]
        : [hint(NO_RATE)]),
      ...caveats(o).map((t) => hint(t)),
      h('div', { class: 'share-actions' }, save),
    ],
    follow: graph?.follow ?? (() => {}),
  };
}

const SAVE = '깎는 양 CSV로 저장';
/** 작업 시트에 적는 곳의 수(되풀이는 하나로). 모두는 CSV에 */
const PRINTED = 10;

/** 607차: 작업 시트에 싣는 것(sheet.ts). lead = 무엇을 깎은 값인지(소재 상자 · 면 · 공구) */
export function printLoad(o: LoadHost, lead: readonly Node[]): HTMLElement[] {
  const { d, load } = o;
  const note = (...c: (Node | string)[]): HTMLElement => h('p', { class: 'sheet-note' }, ...c);
  const at = (move: number): Node => mixSpan(lineAtLabel(d, d.nc!.moves.line[move]!));
  if (!(load.volume > 0)) return [note('이 프로그램은 소재를 걷어 내지 않았습니다.'), ...lead.map((n) => note(n))];
  const rated = isRated(load);
  const more = load.spots.length - PRINTED;
  const air = airHost(o);
  return [
    loadTable(o, at),
    ...(rated
      ? [
          h('h2', {}, `보통보다 뚜렷이 많이 깎는 곳 ${fmtInt(spotCount(load))}곳`),
          ...(load.spots.length
            ? [h('ul', {}, ...load.spots.slice(0, PRINTED).map(([s, ...rest]) => h('li', {}, at(s!.move), ' · ', ...spotSays(o, s!, rest.length))), more > 0 ? h('li', {}, `… ${fmtInt(more)}개 더`) : null)]
            : [note(NONE())]),
          more > 0 ? note('모든 곳은 깎기 탭의 「깎는 양 CSV로 저장」에 있습니다.') : null,
        ]
      : []),
    note(totalText(o)),
    ...lead.map((n) => note(n)),
    note(rated ? RATE : NO_RATE),
    ...caveats(o).map((t) => note(t)),
    ...(air ? printAir(air) : []),
  ].filter((x) => x !== null);
}

/** 607차: CSV 칸 — 수(값과 소수 자리), 줄(0부터), 파일 글, 앱 글 */
export type LoadCell = readonly [value: number, places: number] | { line: number } | { file: string } | string;

/** 607차: CSV의 표(공구와 가공, 뚜렷이 많이 깎는 곳 모두, 617차: 허공의 시간 둘). 첫 줄은 칸 이름이고 수는 화면에 보이는 자리까지다 */
export function loadTables(o: LoadHost): LoadCell[][][] {
  const { d, load } = o;
  const { u, big, size, places: whole } = loadText(d);
  const m = d.nc!.moves;
  const three = (v: number): LoadCell => [v, places(v)];
  const vol = (v: number | null | undefined): LoadCell => (v === null || v === undefined ? '' : three(size(v)));
  const feed = (v: number | undefined): LoadCell => (v === undefined ? '' : [v, whole]);
  const at = (move: number | undefined): LoadCell => (move === undefined ? '' : { line: m.line[move]! });
  const tool = (n: number): LoadCell[] => {
    const [text, named] = o.name(n);
    return named === undefined ? [n >= 0 && n < 100000 ? { file: text } : text, { file: d.nc!.tools.find((t) => t.number === n)?.name ?? '' }] : ['', { file: named }];
  };
  const box = o.from;
  /** 여러 면에서 깎는 프로그램에만 있는 칸 */
  const face = (title: string | null, move = 0): LoadCell[] => (o.face ? [title ?? o.face(move)] : []);
  const air = airHost(o);
  return [
    [
      ['번호', '이름', ...face('면'), '가공', `이송 최소(${u}/min)`, `이송 최대(${u}/min)`, '시작 줄', `부피(${big})`, `가장 깊은 절입(${u})`, '절입 줄', `보통 부피율(${big}/min)`, `가장 큰 부피율(${big}/min)`, '부피율 줄', '소재 상자'],
      ...loadRows(load).map(({ tool: n, down, s, kind, move }) => [...tool(n), ...face(null, move), down ? '곧장 내려감' : kind?.thin ? '얇게 깎음' : '', feed(kind?.feed[0]), feed(kind?.feed[1]), at(move), vol(s.volume), s.depth ? three(s.depth.value) : '', at(s.depth?.move), vol(s.usual), vol(s.peak?.value), at(s.peak?.move), box]),
    ],
    [
      ['번호', '이름', ...face('면'), '가공', '줄', '보통의 몇 배', `부피율(${big}/min)`, `보통 부피율(${big}/min)`, `이송(${u}/min)`, `보통 이송(${u}/min)`, `깊이(${u})`, `폭(${u})`, 'X', 'Y', 'Z', '되풀이 번호'],
      ...load.spots.flatMap((g, k) =>
        g.map((s) => {
          const usual = usualOf(load, s);
          return [...tool(s.tool), ...face(null, s.move), s.down ? '곧장 내려감' : '', at(s.move), [s.times, 1], vol(s.rate), vol(usual), feed(s.feed?.[0]), feed(s.feed?.[1]), s.depth ? three(s.depth) : '', s.width ? three(s.width) : '', ...ownAt(d.nc!, s.move, s.at).map((v): LoadCell => [v, u === 'in' ? 4 : 3]), [k + 1, 0]] satisfies LoadCell[];
        }),
      ),
    ],
    ...(air ? airTables(air, tool) : []),
  ];
}

/** 재생 시간에 따른 부피율(한 가지 값이라 색도 하나). 짚으면 그 때의 값, 누르면 그 때의 줄 */
function drawGraph(o: LoadHost, rate: (v: number) => string): { nodes: Node[]; follow(sec: number | null): void } {
  const { d, load } = o;
  const g = load.graph;
  const { timeline } = d.nc!;
  const total = totalTime(timeline);
  let top = 0;
  for (const v of g) top = Math.max(top, v);
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
    const e = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  };
  const y = (v: number): number => Math.round((HIGH - (v / Math.max(1e-12, top)) * (HIGH - 2)) * 100) / 100;
  let path = `M0 ${HIGH}`;
  for (let k = 0; k < g.length; k++) path += `L${k} ${y(g[k]!)}L${k + 1} ${y(g[k]!)}`;
  const text = `재생 시간에 따른 부피율(가장 큰 값 ${rate(top)})`;
  const svg = el('svg', { viewBox: `0 0 ${GRAPH} ${HIGH}`, preserveAspectRatio: 'none', style: `display:block;width:100%;height:${HIGH}px;cursor:pointer;touch-action:pan-y` });
  const thin = { 'vector-effect': 'non-scaling-stroke', y1: 0, y2: HIGH };
  const now = el('line', { ...thin, style: 'stroke:var(--text);stroke-width:1.5', visibility: 'hidden' });
  const here = el('line', { ...thin, style: 'stroke:var(--text-dim);stroke-width:1', visibility: 'hidden' });
  svg.append(
    el('path', { d: `${path}L${GRAPH} ${HIGH}Z`, style: 'fill:var(--accent-soft);stroke:var(--accent);stroke-width:1.5', 'vector-effect': 'non-scaling-stroke' }),
    el('line', { x1: 0, x2: GRAPH, y1: HIGH, y2: HIGH, 'vector-effect': 'non-scaling-stroke', style: 'stroke:var(--border);stroke-width:1' }),
    here,
    now,
  );
  const say = h('p', { class: 'hint', style: 'margin:2px 0 6px' }, h('span', {}, text));
  const at = (e: MouseEvent): number => {
    const r = svg.getBoundingClientRect();
    return Math.max(0, Math.min(GRAPH - 1, Math.floor(((e.clientX - r.left) / Math.max(1, r.width)) * GRAPH)));
  };
  const place = (line: SVGElement, x: number | null): void => {
    line.setAttribute('visibility', x === null ? 'hidden' : 'visible');
    if (x === null) return;
    line.setAttribute('x1', String(x));
    line.setAttribute('x2', String(x));
  };
  svg.addEventListener('pointermove', (e) => {
    const k = at(e as PointerEvent);
    place(here, k + 0.5);
    say.replaceChildren(h('span', { translate: 'no' }, `${formatDuration((total * (k + 0.5)) / GRAPH)} / ${formatDuration(total)} · ${rate(g[k]!)}`));
  });
  svg.addEventListener('pointerleave', () => {
    place(here, null);
    say.replaceChildren(h('span', {}, text));
  });
  svg.addEventListener('click', (e) => o.go(playbackAt(timeline, (total * (at(e as MouseEvent) + 0.5)) / GRAPH).move));
  return {
    // 이름은 HTML 칸에 단다: 번역층은 SVG 요소의 이름을 옮기지 않는다
    nodes: [h('div', { role: 'img', 'aria-label': text }, svg), say],
    follow: (sec) => place(now, sec === null ? null : (sec / Math.max(1e-12, total)) * GRAPH),
  };
}
