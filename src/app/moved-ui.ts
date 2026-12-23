/**
 * 587차: 「여러 프로그램 견주기」에서 다른 파일로 옮겨 간 가공의 줄(찾기는 src/moved.ts). 화면 목록과 결과 CSV가 같은 글을 쓴다.
 * 짝마다의 차이 수에서 빼지 않는다 — 옮긴 가공도 그 파일에서는 빠졌거나 더해진 것이다.
 * 589차: 짝이 없는 파일(없어지거나 새로 생긴 파일)로 옮긴 것도 — 그 파일은 한쪽이 빈 짝이다
 * 593차: 판재 가공 파일의 것은 compare-panel.ts가 같은 꼴의 줄(MovedLine)로 짓는다 — 화면·CSV·인쇄는 하나다
 */
import { angleText, DIFF_TURN } from '../compare';
import { DIFF_RAPID, DIFF_TOOL, findMoved, type Doubt, type Found, type Loose, type LoosePair, type LooseRow, type Shift, type Spot } from '../moved';
import { nameKey } from '../pairing';
import type { PanelLoosePair } from '../panel-moved';
import { valueParts } from './compare-ui';
import type { SetFile } from './compare-set';
import { jobLineOf, toolLabel } from './doc';
import { fileText, joinMixed, mix, type Mixed } from './filetext';
import { pathOf } from './folder';
import { fmtInt, fmtNum } from './format';
import type { NcJobInfo } from './protocol';

/** 견준 짝 하나에서 쓰는 것(compare-set.ts SetRow). 짝이 없는 파일은 저쪽이 빈 목록이다(589차) */
interface MovedSource {
  a: readonly SetFile[];
  b: readonly SetFile[];
  loose?: LoosePair;
  /** 593차: 판재 파일이면 짝이 없는 가공 */
  panels?: PanelLoosePair;
  jobs?: readonly [NcJobInfo | null, NcJobInfo | null];
}
/** 줄 하나: 양쪽의 파일들(CSV의 이름 칸), 자리의 글, 무엇인가. from·to = 빠진 쪽과 더해진 쪽의 짝과 그 줄(여럿이면 처음 것), rows = 빠지거나 더해진 짝 모두(588차 — 짝마다의 인쇄) */
export interface MovedLine<R> {
  sure: boolean;
  names: readonly [string, string];
  where: Mixed;
  text: Mixed;
  from: readonly [R, number];
  to: readonly [R, number];
  rows: ReadonlySet<R>;
}
export interface MovedResult<R> {
  lines: MovedLine<R>[];
  sure: number;
  /** 옮긴 것을 빼고 남은 빠진 절삭·더해진 절삭 */
  left: readonly [number, number];
  /** 589차: 짝마다 다른 파일로 옮겨 갔거나 옮겨 온 절삭의 수(옮긴 것이 있는 짝만) */
  counts: ReadonlyMap<R, number>;
}

const folderOf = (f: SetFile): string => pathOf(f.parts?.[0] ?? f).replace(/[^/]*$/, '');

/**
 * 짝마다 남은 절삭을 잇는다. 이을 것이 없으면 null. all = 견준 짝과 짝이 없는 파일. apart = 짝이 없는 바꾸기 전 파일마다, 사용자가 짝을 끊어 잇지 않을 바뀐 뒤 파일들
 */
export function* movedOf<R extends MovedSource>(all: readonly R[], apart: ReadonlyMap<R, readonly R[]> = new Map()): Generator<void, MovedResult<R> | null> {
  // 짝이 없는 파일의 폴더: 그 폴더의 짝들이 모두 한 폴더로 갔으면 그 짝들과 같은 폴더의 것이다
  const went = [new Map<string, string | null>(), new Map<string, string | null>()] as const;
  const both = (r: R): string => `${folderOf(r.a[0]!)}\n${folderOf(r.b[0]!)}`;
  for (const r of all)
    if (r.a.length && r.b.length)
      for (const [s, m] of went.entries()) {
        const f = folderOf((s ? r.b : r.a)[0]!);
        m.set(f, m.has(f) && m.get(f) !== both(r) ? null : both(r));
      }
  const place = (r: R): string => {
    if (r.a.length && r.b.length) return both(r);
    const f = folderOf((r.a[0] ?? r.b[0])!);
    return went[r.a.length ? 0 : 1].get(f) ?? `${f}\n${f}`;
  };
  const rows = all.flatMap((r) => (r.loose && r.loose !== 'lost' ? [{ row: r, loose: r.loose, folder: place(r) }] : []));
  const at = new Map(rows.map((r, k) => [r.row, k]));
  const found = yield* findMoved(rows.map((r): LooseRow => ({ ...r, ...(apart.has(r.row) ? { not: new Set(apart.get(r.row)!.flatMap((o) => at.get(o) ?? [])) } : {}) })));
  if (!found) return null;
  const counts = new Map<R, number>();
  for (const { from, to, n } of found.moved) for (const [k] of [from, to]) counts.set(rows[k]!.row, (counts.get(rows[k]!.row) ?? 0) + n);
  return { lines: linesOf(rows, found), sure: found.moved.length, left: found.left, counts };
}

/** 줄 하나를 짓는 함수. lineOf = 자리의 파일 줄(이은 글의 줄) */
export function liner<R extends MovedSource>(rows: readonly { row: R }[], lineOf: (s: 0 | 1, at: Spot) => number): (from: readonly Spot[], to: readonly Spot[], sure: boolean, text: Mixed) => MovedLine<R> {
  /** 자리의 파일(폴더째면 경로)과 그 파일 안의 줄 */
  const place = (s: 0 | 1, at: Spot): [string, number] => {
    const { row } = rows[at[0]]!;
    const line = lineOf(s, at);
    const files = (s ? row.b : row.a).flatMap((f) => f.parts ?? [f]);
    const j = jobLineOf(row.jobs?.[s], line);
    if (!j) return [pathOf(files[0]!), line + 1];
    const own = files.filter((f) => nameKey(f.name) === nameKey(j.file));
    return [own.length === 1 ? pathOf(own[0]!) : j.file, j.local];
  };
  // 옮길 때는 「 · 」마다 끊으므로 「줄 24 → 이름」·「줄 24, 이름」·「외 3곳 → 이름」이 한 조각이다(사전에 그 꼴이 있다 — 줄 번호를 뒤에서 닫는 언어)
  const spots = (l: readonly [string, number][]): Mixed => mix`${joinMixed(l.slice(0, 4).map(([f, n]) => mix`${fileText(f)} · 줄 ${fmtInt(n)}`), ', ')}${l.length > 4 ? ` · 외 ${fmtInt(l.length - 4)}곳` : ''}`;
  return (from, to, sure, text) => {
    const [p, q] = [from.map((x) => place(0, x)), to.map((x) => place(1, x))];
    const names = (l: readonly [string, number][]): string => [...new Set(l.map((x) => x[0]))].join(', ');
    const first = (s: 0 | 1, x: Spot): readonly [R, number] => [rows[x[0]]!.row, lineOf(s, x)];
    return { sure, names: [names(p), names(q)], where: mix`${spots(p)} → ${spots(q)}`, text, from: first(0, from[0]!), to: first(1, to[0]!), rows: new Set([...from, ...to].map((x) => rows[x[0]]!.row)) };
  };
}
/** 갈 수 있는 곳이 여럿이라 정하지 못한 것의 글 */
export const manyText = (from: number, to: number): string => `같은 가공이 여럿이라 정하지 못함(빠진 곳 ${fmtInt(from)}, 더해진 곳 ${fmtInt(to)})`;

function linesOf<R extends MovedSource>(rows: readonly { row: R; loose: readonly [Loose | null, Loose | null] }[], { moved, changed, doubt }: Found): MovedLine<R>[] {
  const loose = (s: 0 | 1, [r]: Spot): Loose => rows[r]!.loose[s]!;
  const make = liner(rows, (s, at) => loose(s, at).line[at[1]]!);
  const tool = (l: Loose, i: number): Mixed => [l.tool[i]! < 0 ? 'T?' : toolLabel({ tools: [...l.tools] }, l.tool[i]!)];
  const cuts = (n: number): Mixed => [`절삭 이동 ${fmtInt(n)}`];
  const shift = ({ from, to, n, bits, places, parts: list }: Shift): MovedLine<R> => {
    const [l, m] = [loose(0, from), loose(1, to)];
    const parts: Mixed[] = [];
    if (bits & DIFF_TOOL) {
      const [x, y] = [from[1], to[1]];
      const [t, u] = [l.tools.find((q) => q.number === l.tool[x]), m.tools.find((q) => q.number === m.tool[y])];
      const wide = (q: typeof t, p: Loose): string => (q?.diameter === undefined ? '' : ` Ø${fmtNum(q.diameter)}${l.units === m.units ? '' : p.units === 'inch' ? ' in' : ' mm'}`);
      parts.push(mix`${tool(l, x)}${fileText(wide(t, l))} → ${tool(m, y)}${fileText(wide(u, m))}`);
    } else if (l.tool[from[1]]! >= 0) parts.push(tool(l, from[1]));
    parts.push(cuts(n));
    // 값이 가공 안에서 여러 번 달라지면 같은 글은 한 번만
    const said = new Set<string>();
    const say = (t: Mixed): void => {
      const key = JSON.stringify(t);
      if (!said.has(key)) parts.push(t);
      said.add(key);
    };
    for (const { bits, at: [x, y] } of list) {
      valueParts(l, m, bits, x, y).forEach(say);
      if (!(bits & DIFF_TURN)) continue;
      const axes = l.axes | m.axes;
      const [p, q] = ([[l, x], [m, y]] as const).map(([o, i]) => (o.turn ? angleText(o.angles, o.dirs, axes, o.turn[i]!) : angleText([0, 0, 0], [], axes, 0))) as [string, string];
      say(p === q ? ['그 앞에 회전축이 거친 각이 다름'] : [fileText(`${p} → ${q}`)]);
    }
    if (places > list.length) parts.push([`외 ${fmtInt(places - list.length)}곳`]);
    if (bits & DIFF_RAPID) parts.push(['사이의 급속이 다름']);
    return make([from], [to], !bits, joinMixed(parts));
  };
  const unsure = ({ from, to, n }: Doubt): MovedLine<R> => {
    const [l, i] = [loose(0, from[0]!), from[0]![1]];
    return make(from, to, false, joinMixed([...(l.tool[i]! >= 0 ? [tool(l, i)] : []), cuts(n), [manyText(from.length, to.length)]]));
  };
  return [...moved.map(shift), ...changed.map(shift), ...doubt.map(unsure)];
}
