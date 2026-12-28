/**
 * 617차: 깎기 탭 · 작업 시트 · CSV의 「이송으로 허공을 지난 시간」(셈은 src/sim/air.ts — 밀링과 선반이 같은 꼴로 준다).
 * 급속으로 바꾸라고 하지 않는다: 가까스로 지나는 곳일 수 있다. 소재까지의 가장 가까운 거리와, 기계의 급속으로 갔다면 걸릴 시간만 적는다.
 */
import { AIR_LEAD, type AirSpan, type AirTool, type SimAir } from '../sim/air';
import { ownAt } from '../seats';
import { formatDuration, totalTime } from '../view/playback';
import { docLate } from './core';
import { lineAtLabel, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { fmtInt, fmtNum } from './format';
import type { LoadCell } from './load-ui';

/** 허공의 시간과, 그것을 잰 조건 */
export interface AirHost {
  d: NcDoc;
  air: SimAir;
  /** 공구 이름과, 파일 글이면 한 번 더 */
  name(tool: number): [string, string?];
  /** 그 줄과 이동으로(at = 허공의 길이 시작하는 자리) */
  go(move: number, at: AirSpan['from']): void;
  /** 공구가 여러 가공을 했을 때 그 가공을 부르는 말 */
  part?(tool: number, down: boolean, kind: number): string;
  /** 여러 면에서 깎는 프로그램이면 그 이동을 깎은 면의 이름 */
  face: ((move: number) => string) | null;
  /** 잰 조건에 달린 말 */
  notes: readonly string[];
}

const TOP = 30;
const PRINTED = 10;
const sum = (l: readonly { sec: number }[]): number => l.reduce((n, s) => n + s.sec, 0);
const total = (air: SimAir, of: (t: AirTool) => number): number => air.tools.reduce((n, t) => n + of(t), 0);

/** 문서 단위로 적는 말: 단위, 1 mm, 거리 */
function units(d: NcDoc): { u: string; mm: number; size(v: number): string; rapid(len: number): number } {
  const inch = d.nc!.units === 'inch';
  const { rapidFeed } = d.nc!.stats;
  return { u: inch ? 'in' : 'mm', mm: inch ? 1 / 25.4 : 1, size: (v) => fmtNum(v, inch ? 2 : 1), rapid: (len) => (len / rapidFeed) * 60 };
}

export const AIR = '이송으로 허공을 지난 시간';
const NONE = '이송으로 허공을 지난 곳을 찾지 못했습니다.';
const WAY = ['옆으로', '내려감', '올라감'] as const;
const AGAIN = '이미 지나간 길을 그대로 다시 지남';
/** air.ts AIR_FAR */
const FAR = '소재까지 25 mm(1 inch) 넘게 떨어짐';

const share = (part: number, all: number): string => `${fmtNum((part / Math.max(1e-9, all)) * 100, 1)}%`;
const toolSpan = (o: AirHost, tool: number): HTMLElement => {
  const [text, named] = o.name(tool);
  return h('span', { translate: named !== undefined ? 'no' : null }, text);
};
/** 이송을 아는 데가 하나라도 있어 시간을 셈했나 */
export const airKnown = (air: SimAir | undefined): air is SimAir => !!air?.tools.some((t) => t.feed > 0);
const totalText = (o: AirHost): string => {
  const [sec, all] = [total(o.air, (t) => t.air), totalTime(o.d.nc!.timeline)];
  return `모두 ${formatDuration(sec)}(프로그램 전체 시간 ${formatDuration(all)}의 ${share(sec, all)})`;
};

/** 공구마다의 표. 여러 가공을 한 공구는 가공마다의 허공을 그 밑에 */
function table(o: AirHost, look: string | null): HTMLElement {
  const { rapid } = units(o.d);
  const num = (text: string): HTMLElement => h('th', { class: 'num' }, text);
  const cell = (text: string): HTMLElement => h('td', { class: 'num' }, text);
  return h(
    'table',
    { class: look, 'aria-label': '공구마다 이송으로 허공을 지난 시간' },
    h('thead', {}, h('tr', {}, h('th', {}, '번호'), num('이송 시간'), num('허공'), num('허공의 몫'), num('급속이면'))),
    h(
      'tbody',
      {},
      ...o.air.tools
        .filter((t) => t.feed > 0)
        .flatMap((t) => [
          h('tr', {}, h('td', { class: 'wrap' }, toolSpan(o, t.tool)), cell(formatDuration(t.feed)), cell(formatDuration(t.air)), cell(share(t.air, t.feed)), cell(t.air > 0 ? formatDuration(rapid(t.len)) : '—')),
          ...(o.part && (t.parts?.length ?? 0) > 1 ? t.parts!.map((p) => h('tr', {}, h('td', { class: 'wrap', style: 'padding-left:1.4em' }, o.part!(t.tool, p.down, p.kind)), cell(''), cell(formatDuration(p.sec)), cell(share(p.sec, t.feed)), cell(''))) : []),
        ]),
    ),
  );
}

/** 허공의 길 하나를 말하는 조각들. all = 비슷한 길까지 모두(되풀이가 있을 때) */
function says(o: AirHost, s: AirSpan, all: readonly AirSpan[]): Node[] {
  const { u, size, rapid } = units(o.d);
  const more = all.length - 1;
  const list = [
    toolSpan(o, s.tool),
    ...(o.face ? [h('span', {}, o.face(s.move))] : []),
    h('b', {}, more > 0 ? `합쳐 ${formatDuration(sum(all))}` : formatDuration(s.sec)),
    ...(more > 0 ? [h('span', {}, `비슷한 곳 ${fmtInt(more + 1)}번, 한 번에 ${formatDuration(s.sec)}`)] : []),
    h('span', {}, s.way === 1 ? `내려감 ${size(s.len)} ${u}` : s.way ? `올라감 ${size(s.len)} ${u}` : `옆으로 ${size(s.len)} ${u}`),
    h('span', {}, `급속이면 ${formatDuration(rapid(more > 0 ? all.reduce((n, x) => n + x.len, 0) : s.len))}`),
    h('span', {}, s.gap === null ? FAR : s.gap > 0 ? `소재까지 적어도 ${size(s.gap)} ${u}` : '소재에 닿은 채 지남'),
    ...(s.again ? [h('span', {}, AGAIN)] : []),
    h('span', { translate: 'no' }, place(o.d, s).flatMap((v, k) => (v === null ? [] : [`${'XYZ'[k]}${fmtNum(v)}`])).join(' ')),
  ];
  return list.flatMap((x, i) => (i ? [document.createTextNode(' · '), x] : [x]));
}

/** 적을 자리(그 작업 좌표계의 값): 선반이면 X는 지름이고 Y는 없다 */
const place = (d: NcDoc, { from, move }: AirSpan): (number | null)[] => (d.nc!.lathe ? [2 * from[0], null, from[2]] : ownAt(d.nc!, move, from));

/** 가장 가까운 거리가 가장 작은 것을 앞에: 되풀이된 것 가운데 하나만 보이면 가까운 것을 보인다 */
const closest = (l: readonly AirSpan[]): AirSpan => l.reduce((a, b) => ((b.gap ?? Infinity) < (a.gap ?? Infinity) ? b : a));

/** 무엇을 세고 무엇을 세지 않았는지 */
function about(o: AirHost): string[] {
  const { air, d } = o;
  const { u, mm } = units(d);
  const [short, touch, blind] = [total(air, (t) => t.short), total(air, (t) => t.touch), total(air, (t) => t.blind)];
  return [
    '깎는 이송으로 움직이면서 소재를 깎지 않은 시간입니다. 급속으로 바꿔도 되는지는 앱이 정하지 않습니다. 소재까지의 거리, 고정구, 실제 소재의 크기를 보고 정하십시오.',
    `닿기 바로 앞과 깎고 나온 바로 뒤의 ${fmtNum(AIR_LEAD * mm, 2)} ${u}까지는 접근과 이탈로 보아 넣지 않았습니다(모두 ${formatDuration(short)}).`,
    ...(touch > 0 ? [`깎는지 알 수 없는 ${formatDuration(touch)}도 넣지 않았습니다. 벽이나 바닥에 칸 하나보다 가까이 지나는 데, 칸보다 얇은 벽이 남았을 수 있는 데, 소재의 옆면에 두께 0으로 닿아 지나는 데입니다. 해상도를 높이면 더 가려집니다.`] : []),
    ...(blind > 0 ? ['이송을 모르는 이동은 시간을 셈하지 못해 넣지 않았습니다.'] : []),
    `「급속이면」은 급속 속도 ${fmtNum(d.nc!.stats.rapidFeed)} ${u}/min으로 같은 길을 갈 때 걸리는 시간입니다. 가속과 감속은 넣지 않았습니다.`,
    ...o.notes,
  ];
}

/** 깎기 탭의 마디들 */
export function renderAir(o: AirHost): (Node | null)[] {
  const { d, air } = o;
  const item = (s: AirSpan, all: readonly AirSpan[]): HTMLElement => {
    const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, d.nc!.moves.line[s.move]!), 'ln'), h('span', { class: 'msg' }, ...says(o, s, all)));
    b.addEventListener('click', () => o.go(s.move, s.from));
    return h('li', {}, b);
  };
  const list = (i: number): HTMLElement => {
    const all = air.spans[i]!;
    const top = closest(all);
    const li = item(top, all);
    const rest = all.filter((s) => s !== top);
    if (rest.length) for (const el of docLate().moreList(d, `air${i}`, h('ul', { class: 'warn-list' }), rest.length, 0, (k) => item(rest[k]!, [rest[k]!]))) if (el) li.append(el);
    return li;
  };
  return [
    ...(air.spans.length ? [h('p', { class: 'hint' }, h('b', {}, totalText(o))), h('div', { class: 'table-wrap' }, table(o, 'grid')), ...docLate().moreList(d, 'air', h('ul', { class: 'warn-list' }), air.spans.length, TOP, list)] : [h('p', { class: 'hint' }, NONE)]),
    ...[...about(o), '허공을 지난 길은 「깎는 양 CSV로 저장」에 모두 들어 있습니다.'].map((t) => h('p', { class: 'hint' }, t)),
  ];
}

/** 작업 시트에 싣는 것 */
export function printAir(o: AirHost): HTMLElement[] {
  const { d, air } = o;
  const more = air.spans.length - PRINTED;
  const at = (move: number): Node => mixSpan(lineAtLabel(d, d.nc!.moves.line[move]!));
  return [
    h('h2', {}, AIR),
    ...(air.spans.length
      ? [
          h('p', { class: 'sheet-note' }, h('b', {}, totalText(o))),
          table(o, null),
          h('ul', {}, ...air.spans.slice(0, PRINTED).map((l) => h('li', {}, at(closest(l).move), ' · ', ...says(o, closest(l), l))), more > 0 ? h('li', {}, `… ${fmtInt(more)}개 더`) : null),
          ...(more > 0 ? [h('p', { class: 'sheet-note' }, '모든 곳은 깎기 탭의 「깎는 양 CSV로 저장」에 있습니다.')] : []),
        ]
      : [h('p', { class: 'sheet-note' }, NONE)]),
    ...about(o).map((t) => h('p', { class: 'sheet-note' }, t)),
  ];
}

/** CSV의 두 표: 공구마다, 허공의 길 모두 */
export function airTables(o: AirHost, tool: (n: number) => LoadCell[]): LoadCell[][][] {
  const { d, air } = o;
  const { u, rapid } = units(d);
  const m = d.nc!.moves;
  const digits = u === 'in' ? 4 : 3;
  const sec = (v: number): LoadCell => [v, 1];
  const at = (move: number): LoadCell => (move < 0 ? '' : { line: m.line[move]! });
  const face = (title: string | null, move = 0): LoadCell[] => (o.face ? [title ?? o.face(move)] : []);
  return [
    [
      ['번호', '이름', '이송 시간(초)', '허공(초)', `허공의 길이(${u})`, '급속이면(초)', '짧은 접근과 이탈(초)', '닿아 있지만 깎는지 모름(초)', '가장 오래 닿아 있던 줄'],
      ...air.tools.map((t): LoadCell[] => [...tool(t.tool), sec(t.feed), sec(t.air), [t.len, 1], sec(rapid(t.len)), sec(t.short), sec(t.touch), at(t.touchAt)]),
    ],
    [
      ['번호', '이름', ...face('면'), '줄', '끝나는 줄', '허공(초)', `길이(${u})`, '급속이면(초)', `소재까지 적어도(${u})`, '방향', '이미 지나간 길', 'X', 'Y', 'Z', '되풀이 번호'],
      ...air.spans.flatMap((l, k) =>
        l.map((s): LoadCell[] => [...tool(s.tool), ...face(null, s.move), at(s.move), at(s.last), sec(s.sec), [s.len, 1], sec(rapid(s.len)), s.gap === null ? FAR : [s.gap, digits - 1], WAY[s.way], s.again ? AGAIN : '', ...place(d, s).map((v): LoadCell => (v === null ? '' : [v, digits])), [k + 1, 0]]),
      ),
    ],
  ];
}
