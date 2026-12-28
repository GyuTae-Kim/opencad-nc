/**
 * 614차: 닿은 줄을 작업 시트와 CSV로 — 급속 · 자루 · 홀더가 소재에 닿은 줄과, 고정구에 닿거나 가까운 줄(sim.ts · turn-ui.ts가 모아 준다).
 *
 * - 화면의 목록은 재생 자리까지의 것이지만 종이와 표는 늘 **프로그램 전체**의 것이다(현장에 건네는 것이라 어디까지 재생했는지에 달리면 안 된다).
 * - 화면에서는 해석 경고에 이미 있는 줄을 목록에서 빼지만, 시트는 경고를 처음 몇 개만 적으므로 여기서는 모두 적는다.
 * - 닿은 줄이 없으면 「없음」이라고만 하지 않고 무엇을 보았는지와 보지 않은 것을 함께 적는다.
 */
import { lineAtLabel, unitLabel, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { fmtInt, fmtNum, fmtPt } from './format';
import type { LoadCell } from './load-ui';
import type { SimBox } from '../sim/setup';

/** 이름: 파일이 적은 글이거나 앱의 말 */
export type TouchName = string | { file: string };

/** 닿은 줄 하나 */
export interface TouchRow {
  move: number;
  line: number;
  tool: number;
  /** 무엇이: 날 · 자루 · 홀더 */
  part: string;
  /** 어디에(소재거나 고정구의 이름) */
  on: TouchName;
  /** 닿음 · 확실하지 않음 · 가까움 · 닿을 수 있음 */
  state: string;
  rapid: boolean;
  /** 파고든 깊이와 옆으로 겹친 폭(없으면 0) */
  depth: number;
  side: number;
  /** 닿지 않았으면 틈의 가장 작은 값과 큰 값 */
  gap: readonly [number, number] | null;
  /** 닿은 자리(그 면의 좌표). 모르면 null */
  at: readonly number[] | null;
}

export interface TouchHost {
  d: NcDoc;
  rows: TouchRow[];
  /** 놓은 고정구의 조각마다: 이름, 놓은 면의 이름(면이 하나면 null), 차지하는 상자(그 면의 좌표) */
  fixtures: { name: TouchName; more: string | null; face: string | null; box: SimBox }[];
  /** 무엇을 보았나 · 보지 않았나 */
  seen: string[];
  /** 643차: 그 가운데 보지 못한 것만(돌리기 전 확인 — check-ui.ts): 소재에 닿는지에서, 고정구에 닿는지에서. fixture가 null이면 놓은 것이 없어 고정구를 하나도 보지 않았다 */
  missed: { stock: string[]; fixture: string[] | null };
  /** 그 이동을 깎은 면의 이름. 면이 하나뿐인 프로그램이면 null */
  face: ((move: number) => string) | null;
  name(tool: number): [string, string?];
}

/** 시트에 적는 줄 수. 모두는 CSV에 */
const PRINTED = 40;
const TITLE = '공구가 닿는 줄';
export const SAVE_TOUCH = '닿은 줄 CSV로 저장';

/** 647차: 어림한 소재에서만 닿은 급속(밀링과 선반이 같은 말로) */
export const LOOSE_HEAD = (n: number): string => `소재를 어림해 확실하지 않은 급속 ${fmtInt(n)}곳`;
export const LOOSE = (n: number): string => `소재의 크기를 어림해, 급속이 소재를 지나는지 확실하지 않은 ${fmtInt(n)}곳은 「확실하지 않음」으로 적었습니다. 소재의 크기를 넣으면 확실해집니다.`;

type Cell = string | Node | null;
/** 시트의 표(sheet.ts table과 같은 꼴 — 그 조각을 끌어오면 인쇄 모양까지 깎기 조각에 든다) */
const table = (head: [string, string?][], rows: Cell[][]): HTMLElement =>
  h('table', {}, h('thead', {}, h('tr', {}, ...head.map(([t, c]) => h('th', { class: c ?? null }, t)))), h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) => h('td', { class: head[i]![1] ?? null }, c))))));
const nameSpan = (n: TouchName): HTMLElement => (typeof n === 'string' ? h('span', {}, n) : h('span', { translate: 'no' }, n.file));
const moving = (r: TouchRow): string => (r.rapid ? '급속' : '이송');
const gapText = (g: TouchRow['gap']): string => (g ? (g[0] === g[1] ? fmtNum(g[0]) : `${fmtNum(g[0])} ~ ${fmtNum(g[1])}`) : '');

/** 작업 시트에 싣는 것 */
export function printTouch(o: TouchHost): HTMLElement[] {
  const { d, rows, fixtures } = o;
  const u = unitLabel(d.scene.units);
  const note = (t: string): HTMLElement => h('p', { class: 'sheet-note' }, t);
  const count = (state: string): number => rows.reduce((n, r) => n + Number(r.state === state), 0);
  const hit = count('닿음');
  const face = (move: number): Cell[] => (o.face ? [h('span', {}, o.face(move))] : []);
  const more = rows.length - PRINTED;
  const out: HTMLElement[] = [h('h2', {}, `${TITLE} ${fmtInt(hit)}곳`)];
  if (rows.length)
    out.push(
      table(
        [['줄'], ['공구'], ...(o.face ? [['면'] as [string]] : []), ['움직임'], ['무엇이'], ['어디에'], ['판정'], [`깊이(${u})`, 'num'], [`옆으로(${u})`, 'num'], [`틈(${u})`, 'num']],
        rows.slice(0, PRINTED).map((r): Cell[] => {
          const [name, named] = o.name(r.tool);
          return [mixSpan(lineAtLabel(d, r.line)), h('span', { translate: named !== undefined ? 'no' : null }, name), ...face(r.move), moving(r), r.part, nameSpan(r.on), r.state, r.depth ? fmtNum(r.depth) : '', r.side ? fmtNum(r.side) : '', gapText(r.gap)];
        }),
      ),
    );
  else out.push(note('본 것 가운데 닿는 곳을 찾지 못했습니다.'));
  if (more > 0) out.push(note(`… ${fmtInt(more)}개 더`), note('모든 줄은 깎기 탭의 「닿은 줄 CSV로 저장」에 있습니다.'));
  if (fixtures.length)
    out.push(
      h('h2', {}, '놓은 고정구'),
      table(
        [['고정구'], ...(o.face ? [['면'] as [string]] : []), [`최소(${u})`, 'nb'], [`최대(${u})`, 'nb']],
        fixtures.map((f): Cell[] => [h('span', {}, nameSpan(f.name), ...(f.more ? [' · ', h('span', {}, f.more)] : [])), ...(o.face ? [f.face ?? ''] : []), fmtPt(f.box.min), fmtPt(f.box.max)]),
      ),
    );
  return [...out, ...o.seen.map(note)];
}

/** CSV의 세 표: 닿은 줄, 놓은 고정구, 본 것과 보지 않은 것 */
export function touchTables(o: TouchHost): LoadCell[][][] {
  const { d, rows, fixtures } = o;
  const u = unitLabel(d.scene.units);
  const digits = u === 'in' ? 4 : 3;
  const num = (v: number): LoadCell => [v, digits];
  const name = (n: TouchName): LoadCell => n;
  const tool = (n: number): LoadCell[] => {
    const [text, named] = o.name(n);
    return named === undefined ? [n >= 0 && n < 100000 ? { file: text } : text, { file: d.nc!.tools.find((t) => t.number === n)?.name ?? '' }] : ['', { file: named }];
  };
  return [
    [
      ['줄', '번호', '이름', ...(o.face ? ['면'] : []), '움직임', '무엇이', '어디에', '판정', `깊이(${u})`, `옆으로(${u})`, `틈 최소(${u})`, `틈 최대(${u})`, 'X', 'Y', 'Z'],
      ...rows.map((r): LoadCell[] => [
        { line: r.line },
        ...tool(r.tool),
        ...(o.face ? [o.face(r.move)] : []),
        moving(r),
        r.part,
        name(r.on),
        r.state,
        r.depth ? num(r.depth) : '',
        r.side ? num(r.side) : '',
        r.gap ? num(r.gap[0]) : '',
        r.gap ? num(r.gap[1]) : '',
        ...(r.at ? r.at.map(num) : ['', '', '']),
      ]),
    ],
    ...(fixtures.length
      ? [
          [
            ['고정구', '조각', ...(o.face ? ['면'] : []), 'X 최소', 'Y 최소', 'Z 최소', 'X 최대', 'Y 최대', 'Z 최대'],
            ...fixtures.map((f): LoadCell[] => [name(f.name), f.more ?? '', ...(o.face ? [f.face ?? ''] : []), ...f.box.min.map(num), ...f.box.max.map(num)]),
          ],
        ]
      : []),
    [['본 것과 보지 않은 것'], ...o.seen.map((t) => [t])],
  ];
}
