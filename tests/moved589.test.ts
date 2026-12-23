/**
 * 589차: 짝이 없는 파일(없어지거나 새로 생긴 파일)로 옮긴 가공(src/moved.ts strayOf · thin · LooseRow.not). 짝끼리의 것은 tests/moved587.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { comparePaths, DIFF_WCS, runAll } from '../src/compare';
import { findMoved, looseOf, strayOf, thin, Ways, type Found, type Loose, type LooseRow, type Spot } from '../src/moved';

type Nc = NonNullable<ReturnType<typeof parseForView>['nc']>;
const read = (l: readonly string[]): Nc => parseForView('a.nc', new TextEncoder().encode(l.join('\n') + '\n'), { turns: true }).nc!;
interface Op {
  tool: number;
  wcs: string;
  id: string;
  lines: string[];
}
const program = (o: number, ops: readonly Op[], inch = false): string[] => {
  const mm = (l: string): string => (inch ? l.replace(/([XYZIJRQF])(-?[\d.]+)/g, (_, a: string, v: string) => `${a}${(+v / 25.4).toFixed(a === 'F' ? 7 : 6)}`) : l);
  return ['%', `O${o}`, `${inch ? 'G20' : 'G21'} G90 G17 G40 G49 G80 G94`, ...ops.flatMap((s) => [`T${s.tool} M6`, `${s.wcs} G0 X0 Y0`, `S${s.tool}000 M3`, mm('G43 H1 Z50.'), ...s.lines.map((l) => `${mm(l)} (${s.id})`)]), 'G91 G28 Z0', 'G90', 'M30', '%'];
};
interface Row extends LooseRow {
  a: Nc | null;
  b: Nc | null;
}
/** 한쪽이 비었으면 짝이 없는 파일 */
const row = (a: Nc | null, b: Nc | null, not?: readonly number[]): Row => {
  const c = a && b && runAll(comparePaths(a, b));
  const loose = c ? ([runAll(looseOf(c, a, 0)), runAll(looseOf(c, b, 1))] as const) : ([a && runAll(strayOf(a)), b && runAll(strayOf(b))] as const);
  return { a, b, folder: '', loose, ...(not ? { not: new Set(not) } : {}) };
};
const find = (rows: readonly LooseRow[]): Found | null => runAll(findMoved(rows));
/** 저쪽에 같은 길이 없는 걸음을 뺀 것(파일이 많을 때의 길) */
const lean = (rows: readonly Row[]): LooseRow[] => {
  const ways = [new Ways(), new Ways()] as const;
  for (const r of rows) r.loose.forEach((l, s) => l && ways[s]!.add(l));
  return rows.map((r) => (r.a && r.b ? r : { ...r, loose: r.loose.map((l, s) => l && thin(l, ways[s ? 0 : 1])) as [Loose | null, Loose | null] }));
};
const text = (nc: Nc, line: number): string => new TextDecoder().decode(nc.source.bytes.subarray(nc.source.lineStart[line], nc.source.lineStart[line + 1])).trim();
/** 자리를 글로: 「짝:그 줄」. 걸음의 번호는 뺀 것이 있으면 달라지므로 줄로 견준다 */
const told = (rows: readonly Row[], from: readonly LooseRow[], f: Found | null): string[] => {
  const at = (s: 0 | 1, [r, k]: Spot): string => `${r}:${text((s ? rows[r]!.b : rows[r]!.a)!, from[r]!.loose[s]!.line[k]!)}`;
  return f
    ? [
        ...f.moved.map((m) => `옮김 ${at(0, m.from)} → ${at(1, m.to)} ×${m.n}`),
        ...f.changed.map((m) => `살핌${m.bits} ${at(0, m.from)} → ${at(1, m.to)} ×${m.n}`),
        ...f.doubt.map((d) => `모름 ${d.from.map((x) => at(0, x)).join(' · ')} → ${d.to.map((x) => at(1, x)).join(' · ')} ×${d.n}`),
        `남음 ${f.left}`,
      ]
    : [];
};
const drill = (id: string, x: number, o: Partial<Op> = {}): Op => ({ tool: 1, wcs: 'G54', id, lines: [`G0 X${x}. Y5.`, 'Z2.', 'G1 Z-9. F150', 'G0 Z50.'], ...o });
const mill = (id: string, x: number): Op => ({ tool: 2, wcs: 'G54', id, lines: [`G0 X${x}. Y5.`, 'Z2.', 'G1 Z-3. F300', `X${x + 30}. F700`, 'Y40.', 'G0 Z50.'] });
const [A, B, C, D] = [mill('A', 0), drill('B', 7), mill('C', 11), mill('D', 23)];

const FOLDERS = 40;

describe('짝이 없는 파일로 옮긴 가공', () => {
  // [바꾸기 전, 바뀐 뒤, (끊은 짝)] — null이면 그 파일은 짝이 없다
  const cases: [string, [Op[] | null, Op[] | null, number[]?][], string[]][] = [
    ['새 파일로 옮김', [[[A, B], [A]], [null, [B]]], ['옮김 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (B) ×1', '남음 0,0']],
    ['새 파일의 나머지는 더해진 것', [[[A, B], [A]], [null, [D, B]]], ['옮김 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (B) ×1', '남음 0,3']],
    ['없어진 파일의 것이 두 파일로', [[[A, B], null], [[C], [C, B]], [[D], [D, A]]], ['옮김 0:G1 Z-3. F300 (A) → 2:G1 Z-3. F300 (A) ×3', '옮김 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (B) ×1', '남음 0,0']],
    ['없어진 파일에서 새 파일로', [[[A, B], null], [null, [C, B]], [[D], [D]]], ['옮김 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (B) ×1', '남음 3,3']],
    ['좌표계가 바뀐 채 새 파일로', [[[A, B], [A]], [null, [drill('E', 7, { wcs: 'G55' })]]], [`살핌${DIFF_WCS} 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (E) ×1`, '남음 1,1']],
    ['새 파일 둘에 같은 가공', [[[A, B], [A]], [null, [B]], [null, [C, B]]], ['모름 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (B) · 2:G1 Z-9. F150 (B) ×1', '남음 1,5']],
    ['새로 생긴 파일에 옮긴 것이 없음', [[[A, B], [A]], [null, [C, D]]], []],
    ['짝을 끊은 두 파일끼리는 잇지 않음', [[[A, B], null, [1]], [null, [A, B]], [[C], [C]]], []],
    ['끊은 두 파일이라도 다른 파일로 옮긴 것은', [[[A, B], null, [1]], [null, [A]], [[C], [C, B]]], ['옮김 0:G1 Z-9. F150 (B) → 2:G1 Z-9. F150 (B) ×1', '남음 3,3']],
    // 끊은 파일(1)에도 같은 가공이 있지만 그리로는 가지 않으므로 답은 하나다
    ['끊은 파일을 빼면 답이 하나', [[[A, B], null, [1]], [null, [A, B]], [[C], [C, B]]], ['옮김 0:G1 Z-9. F150 (B) → 2:G1 Z-9. F150 (B) ×1', '남음 3,4']],
    ['끊지 않은 파일에서는 그대로', [[[A, B], null, [1]], [null, [A, B]], [[C, B], [C]]], ['옮김 2:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (B) ×1', '남음 4,3']],
  ];

  it('새 파일·없어진 파일과도 잇고, 사용자가 끊은 두 파일끼리는 잇지 않는다. 저쪽에 없는 길을 빼고 보아도 답이 같다', () => {
    const got = cases.map(([name, files]) => {
      const rows = files.map(([a, b, not], i) => row(a && read(program(i + 1, a)), b && read(program(i + 1, b)), not));
      const small = lean(rows);
      return [name, told(rows, rows, find(rows)), told(rows, small, find(small))];
    });
    expect(got).toEqual(cases.map(([name, , want]) => [name, want, want]));
  });

  it('무작위 폴더: 하나씩뿐인 가공은 어느 파일로 옮겼든 찾고, 파일을 없애고 새로 만들고 끊어도 앞뒤가 바뀌어도 같다', () => {
    let seed = 589;
    const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const int = (a: number, b: number): number => a + Math.floor(roll() * (b - a + 1));
    const kinds: (() => string[])[] = [
      () => [`G0 X${int(0, 60)}. Y${int(0, 60)}.`, 'Z2.', `G1 Z-${int(1, 9)}. F300`, `X${int(61, 90)}. F700`, `Y${int(61, 90)}.`, 'G0 Z50.'],
      // 둥근 자리의 구멍(파일마다 겹친다)
      () => [`G0 X${int(0, 3)}0. Y${int(0, 2)}0.`, 'Z2.', 'G1 Z-9. F150', 'G0 Z50.'],
      () => [`G0 X${int(0, 60)}. Y5.`, `G99 G${[81, 83, 73][int(0, 2)]} Z-9. R2. Q3. F150`, `X${int(61, 70)}.`, 'G80', 'G0 Z50.'],
      () => [`G0 X5. Y${int(0, 40)}.`, 'Z2.', 'G1 Z-3. F300', 'G41 D1 X20. F600', 'Y80.', `X${int(50, 70)}.`, 'G40 Y3.', 'G0 Z50.'],
      () => [`G0 X${int(0, 40)}. Y0.`, 'Z2.', 'G1 Z-2. F200', `G3 X${int(41, 60)}. Y0. R40. F500`, 'G1 X90.', 'G0 Z50.'],
      () => [`G0 B${int(1, 11) * 30}`, 'X9. Y5.', 'Z12.', 'G1 Z3. F300', `X${int(20, 60)}.`, 'G0 Z50.', 'B0'],
    ];
    const bad: string[] = [];
    const n = { folders: 0, single: 0, stray: 0, cut: 0, found: 0, thinned: 0 };
    for (let run = 0; run < FOLDERS; run++) {
      let id = 0;
      const make = (): Op => ({ tool: int(1, 3), wcs: `G${int(54, 55)}`, id: `N${id++}`, lines: kinds[int(0, kinds.length - 1)]!() });
      const olds: Op[][] = Array.from({ length: int(2, 4) }, () => Array.from({ length: int(1, 3) }, make));
      const news: Op[][] = olds.map((l) => l.slice());
      // 새 파일 0~2개(제 가공이 있거나 없거나)
      for (let k = int(0, 2); k; k--) news.push(roll() < 0.5 ? [make()] : []);
      // 없어진 파일: 가공이 흩어지거나 함께 사라진다
      const gone = new Set<number>();
      if (roll() < 0.5) gone.add(int(0, olds.length - 1));
      const into = (i: number): Op[] => {
        const to = [...news.keys()].filter((k) => k !== i && !gone.has(k));
        return news[to[int(0, to.length - 1)] ?? i]!;
      };
      for (const i of gone) for (const op of news[i]!.splice(0)) if (roll() < 0.7) into(i).splice(int(0, 1), 0, op);
      for (let k = int(1, 3); k; k--) {
        const i = int(0, olds.length - 1);
        if (news[i]!.length) into(i).push(...news[i]!.splice(int(0, news[i]!.length - 1), 1));
      }
      // 짝 하나를 사용자가 끊는다: 두 파일이 저마다 짝이 없는 파일이 된다
      const files: [Op[] | null, Op[] | null, number[]?][] = news.map((l, i) => [olds[i] ?? null, gone.has(i) ? null : l]);
      const whole = files.findIndex((f) => f[0] && f[1]);
      if (whole >= 0 && roll() < 0.3) {
        files.push([null, files[whole]![1]]);
        files[whole] = [files[whole]![0], null, [files.length - 1]];
        n.cut++;
      }
      const inch = files.map(() => [roll() < 0.15, roll() < 0.15]);
      // 짝이 있으면 두 쪽의 단위가 같다
      const ncs = files.map(([a, b], i) => [a && read(program(i + 1, a, inch[i]![0])), b && read(program(i + 1, b, inch[i]![a ? 0 : 1]))] as const);
      const rows = files.map(([, , not], i) => row(ncs[i]![0], ncs[i]![1], not));
      const f = find(rows);
      n.folders++;
      // 저쪽에 없는 길을 빼고 보아도
      const small = lean(rows);
      if (small.some((r) => r.loose.some((l) => l?.gone))) n.thinned++;
      const [full, less] = [told(rows, rows, f), told(rows, small, find(small))];
      if (JSON.stringify(full) !== JSON.stringify(less)) bad.push(`${run} 뺀 것 ${full} / ${less}`);
      // 앞뒤를 바꾸면
      const cuts = rows.map((_, t) => rows.flatMap((r, i) => (r.not?.has(t) ? [i] : [])));
      const back = rows.map((r, i) => row(r.b, r.a, cuts[i]!));
      const g = find(back);
      const list = (x: Found | null, turn: boolean): string => JSON.stringify([...(x?.moved ?? []), ...(x?.changed ?? [])].map((m) => JSON.stringify(turn ? [m.to, m.from, m.n] : [m.from, m.to, m.n])).sort());
      if (rows.every((r, i) => ([0, 1] as const).every((s) => String(r.loose[s]?.line) === String(back[i]!.loose[s ? 0 : 1]?.line))) && list(f, false) !== list(g, true)) bad.push(`${run} 앞뒤`);
      // 옮긴 것은 저마다 같은 글(가공의 이름까지)이거나 우연히 같은 길이다. 끊은 두 파일 사이는 없다
      const hop = new Map<string, string>();
      for (const m of f?.moved ?? []) {
        if (m.from[0] === m.to[0] || rows[m.from[0]]!.not?.has(m.to[0])) bad.push(`${run} 잇지 말 것 ${m.from} ${m.to}`);
        for (let k = 0; k < m.n; k++) hop.set(`${m.from[0]}:${text(rows[m.from[0]]!.a!, rows[m.from[0]]!.loose[0]!.line[m.from[1] + k]!)}`, `${m.to[0]}:${text(rows[m.to[0]]!.b!, rows[m.to[0]]!.loose[1]!.line[m.to[1] + k]!)}`);
      }
      n.found += hop.size;
      // 앞뒤에 하나씩뿐인 가공이 다른 파일로 갔으면 반드시 찾는다(가공의 줄 글은 이름이 붙어 하나뿐이다)
      const way = (o: Op): string => o.lines.join('|') + o.tool + o.wcs;
      const where = (s: 0 | 1): Map<string, number[]> => {
        const m = new Map<string, number[]>();
        files.forEach((x, i) => x[s]?.forEach((o) => m.set(way(o), [...(m.get(way(o)) ?? []), i])));
        return m;
      };
      const [wa, wb] = [where(0), where(1)];
      files.forEach(([ops], i) =>
        ops?.forEach((o) => {
          const to = wb.get(way(o));
          if (wa.get(way(o))!.length !== 1 || to?.length !== 1 || to[0] === i || files[i]![2]?.includes(to[0]!)) return;
          // 같은 자리의 구멍이라도 겹치면(다른 파일의 같은 길) 하나뿐이 아니다: 절삭 줄마다 길까지 하나인 것만 — 끝 줄로 본다
          const last = [...hop].filter(([k]) => k.startsWith(`${i}:`) && k.endsWith(`(${o.id})`));
          n.single++;
          if (!files[i]![1] || !files[to[0]!]![0]) n.stray++;
          if (!last.length || last.some(([, v]) => !v.startsWith(`${to[0]}:`) || !v.endsWith(`(${o.id})`))) bad.push(`${run} 놓침 ${i} → ${to[0]} ${o.lines.join(' ')} [${last.join(' ; ')}] ${told(rows, rows, f).join(' / ')}`);
        }),
      );
    }
    expect([bad, n]).toEqual([[], n]);
    expect([n.folders, n.single > 50, n.stray > 30, n.cut > 5, n.thinned > 10]).toEqual([FOLDERS, true, true, true, true]);
  });
});
