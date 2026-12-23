/**
 * 587차: 「여러 프로그램 견주기」에서 다른 파일로 옮겨 간 가공의 줄(찾기는 src/moved.ts). 화면 목록과 결과 CSV가 같은 글을 쓴다.
 * 짝마다의 차이 수에서 빼지 않는다 — 옮긴 가공도 그 파일에서는 빠졌거나 더해진 것이다
 */
import { angleText, DIFF_TURN } from '../compare';
import { DIFF_RAPID, DIFF_TOOL, findMoved, type Doubt, type Found, type Loose, type LoosePair, type LooseRow, type Shift, type Spot } from '../moved';
import { nameKey } from '../pairing';
import { valueParts } from './compare-ui';
import type { SetFile } from './compare-set';
import { jobLineOf, toolLabel } from './doc';
import { fileText, joinMixed, mix, type Mixed } from './filetext';
import { pathOf } from './folder';
import { fmtInt, fmtNum } from './format';
import type { NcJobInfo } from './protocol';

/** 견준 짝 하나에서 쓰는 것(compare-set.ts SetRow) */
interface MovedSource {
  a: readonly SetFile[];
  b: readonly SetFile[];
  loose?: LoosePair;
  jobs?: readonly [NcJobInfo | null, NcJobInfo | null];
}
/** 줄 하나: 양쪽의 파일들(CSV의 이름 칸), 자리의 글, 무엇인가. row = 빠진 쪽의 짝, line = 그 줄, rows = 빠지거나 더해진 짝 모두(588차 — 짝마다의 인쇄) */
export interface MovedLine<R> {
  sure: boolean;
  names: readonly [string, string];
  where: Mixed;
  text: Mixed;
  row: R;
  line: number;
  rows: ReadonlySet<R>;
}
export interface MovedResult<R> {
  lines: MovedLine<R>[];
  sure: number;
  /** 옮긴 것을 빼고 남은 빠진 절삭·더해진 절삭 */
  left: readonly [number, number];
}

const folderOf = (f: SetFile): string => pathOf(f.parts?.[0] ?? f).replace(/[^/]*$/, '');

/** 짝마다 남은 절삭을 잇는다. 이을 것이 없으면 null */
export function* movedOf<R extends MovedSource>(all: readonly R[]): Generator<void, MovedResult<R> | null> {
  const rows = all.flatMap((r) => (r.loose && r.loose !== 'lost' ? [{ row: r, loose: r.loose, folder: `${folderOf(r.a[0]!)}\n${folderOf(r.b[0]!)}` }] : []));
  const found = yield* findMoved(rows satisfies LooseRow[]);
  return found && { lines: linesOf(rows, found), sure: found.moved.length, left: found.left };
}

function linesOf<R extends MovedSource>(rows: readonly { row: R; loose: readonly [Loose | null, Loose | null] }[], { moved, changed, doubt }: Found): MovedLine<R>[] {
  const loose = (s: 0 | 1, [r]: Spot): Loose => rows[r]!.loose[s]!;
  /** 자리의 파일(폴더째면 경로)과 그 파일 안의 줄 */
  const place = (s: 0 | 1, at: Spot): [string, number] => {
    const { row } = rows[at[0]]!;
    const line = loose(s, at).line[at[1]]!;
    const files = (s ? row.b : row.a).flatMap((f) => f.parts ?? [f]);
    const j = jobLineOf(row.jobs?.[s], line);
    if (!j) return [pathOf(files[0]!), line + 1];
    const own = files.filter((f) => nameKey(f.name) === nameKey(j.file));
    return [own.length === 1 ? pathOf(own[0]!) : j.file, j.local];
  };
  // 옮길 때는 「 · 」마다 끊으므로 「줄 24 → 이름」·「줄 24, 이름」·「외 3곳 → 이름」이 한 조각이다(사전에 그 꼴이 있다 — 줄 번호를 뒤에서 닫는 언어)
  const spots = (l: readonly [string, number][]): Mixed => mix`${joinMixed(l.slice(0, 4).map(([f, n]) => mix`${fileText(f)} · 줄 ${fmtInt(n)}`), ', ')}${l.length > 4 ? ` · 외 ${fmtInt(l.length - 4)}곳` : ''}`;
  const make = (from: readonly Spot[], to: readonly Spot[], sure: boolean, text: Mixed): MovedLine<R> => {
    const [p, q] = [from.map((x) => place(0, x)), to.map((x) => place(1, x))];
    const names = (l: readonly [string, number][]): string => [...new Set(l.map((x) => x[0]))].join(', ');
    const row = rows[from[0]![0]]!.row;
    return { sure, names: [names(p), names(q)], where: mix`${spots(p)} → ${spots(q)}`, text, row, line: loose(0, from[0]!).line[from[0]![1]]!, rows: new Set([...from, ...to].map((x) => rows[x[0]]!.row)) };
  };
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
    return make(from, to, false, joinMixed([...(l.tool[i]! >= 0 ? [tool(l, i)] : []), cuts(n), [`같은 가공이 여럿이라 정하지 못함(빠진 곳 ${fmtInt(from.length)}, 더해진 곳 ${fmtInt(to.length)})`]]));
  };
  return [...moved.map(shift), ...changed.map(shift), ...doubt.map(unsure)];
}
