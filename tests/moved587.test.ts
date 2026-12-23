/**
 * 587차: 짝마다의 결과에서 다른 파일로 옮겨 간 가공 찾기(src/moved.ts). 가공 하나씩의 폴더를 만들어 옮기고·빼고·바꾸고·겹쳐 넣은 뒤 그것만 나오는지, 앞뒤를 바꾸면 답도 앞뒤만 바뀌는지 본다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { comparePaths, DIFF_FEED, DIFF_TURN, DIFF_WCS, runAll, turnText, type PathCompare } from '../src/compare';
import { DIFF_RAPID, DIFF_TOOL, findMoved, looseOf, type Found, type Loose, type Spot } from '../src/moved';

type Nc = NonNullable<ReturnType<typeof parseForView>['nc']>;
const read = (l: readonly string[]): Nc => parseForView('a.nc', new TextEncoder().encode(l.join('\n') + '\n'), { turns: true }).nc!;
interface Row {
  c: PathCompare;
  a: Nc;
  b: Nc;
  loose: [Loose | null, Loose | null];
  folder: string;
}
const row = (a: Nc, b: Nc, folder = ''): Row => {
  const c = runAll(comparePaths(a, b));
  return { c, a, b, folder, loose: [runAll(looseOf(c, a, 0)), runAll(looseOf(c, b, 1))] };
};
const text = (nc: Nc, line: number): string => new TextDecoder().decode(nc.source.bytes.subarray(nc.source.lineStart[line], nc.source.lineStart[line + 1])).trim();
/** 자리의 글: 「짝:그 줄」 */
const at = (rows: readonly Row[], s: 0 | 1, [r, k]: Spot): string => `${r}:${text(s ? rows[r]!.b : rows[r]!.a, rows[r]!.loose[s]!.line[k]!)}`;
const told = (rows: readonly Row[], f: Found | null): string[] =>
  f
    ? [
        ...f.moved.map((m) => `옮김 ${at(rows, 0, m.from)} → ${at(rows, 1, m.to)} ×${m.n}`),
        ...f.changed.map((m) => `살핌${m.bits} ${at(rows, 0, m.from)} → ${at(rows, 1, m.to)} ×${m.n}`),
        ...f.doubt.map((d) => `모름 ${d.from.map((x) => at(rows, 0, x)).join(' · ')} → ${d.to.map((x) => at(rows, 1, x)).join(' · ')} ×${d.n}`),
        `남음 ${f.left}`,
      ]
    : [];

interface Op {
  tool: number;
  wcs: string;
  id: string;
  lines: string[];
}
const SUBS = ['O9001', 'G91', 'G1 Z-4. F200', 'X12.', 'Y7.', 'G0 Z4.', 'G90', 'M99', '%'];
const program = (o: number, ops: readonly Op[]): string[] => {
  const out = ['%', `O${o}`, 'G21 G90 G17 G40 G49 G80 G94'];
  let was = '';
  for (const s of ops) {
    const head = `${s.tool} ${s.wcs}`;
    if (head !== was) out.push(`T${s.tool} M6`, `${s.wcs} G0 X0 Y0`, `S${s.tool}000 M3`, 'G43 H1 Z50.');
    was = head;
    out.push(...s.lines.map((l) => `${l} (${s.id})`));
  }
  return [...out, 'G91 G28 Z0', 'G90', 'M30', ...SUBS];
};
const folder = (a: readonly (readonly Op[])[], b: readonly (readonly Op[])[]): Row[] => a.map((l, i) => row(read(program(i + 1, l)), read(program(i + 1, b[i]!))));

const drill = (id: string, x: number, o: Partial<Op> = {}): Op => ({ tool: 1, wcs: 'G54', id, lines: [`G0 X${x}. Y5.`, 'Z2.', 'G1 Z-9. F150', 'G0 Z50.'], ...o });
const mill = (id: string, x: number, o: Partial<Op> = {}): Op => ({ tool: 2, wcs: 'G54', id, lines: [`G0 X${x}. Y5.`, 'Z2.', 'G1 Z-3. F300', `X${x + 30}. F700`, 'Y40.', 'G0 Z50.'], ...o });
const [A, B, C, D] = [mill('A', 0), drill('B', 7), mill('C', 11), mill('D', 23)];
const like = (o: Op, id: string, change: Partial<Op> = {}): Op => ({ ...o, id, ...change });

describe('다른 파일로 옮긴 가공', () => {
  const cases: [string, Op[][], Op[][], string[]][] = [
    ['드릴 하나를 옮김', [[A, B], [C]], [[A], [C, B]], ['옮김 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (B) ×1', '남음 0,0']],
    ['정말 빠짐', [[A, B], [C]], [[A], [C]], []],
    ['빠지고 다른 것이 더해짐', [[A, B], [C]], [[A], [C, D]], []],
    ['옮긴 것과 정말 빠진 것', [[A, B, D], [C]], [[A], [C, B]], ['옮김 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (B) ×1', '남음 3,0']],
    ['차례만 바꿈', [[A, B, D], [C]], [[B, A, D], [C]], []],
    ['작업 좌표계가 바뀐 채', [[A, B], [C]], [[A], [C, like(B, 'E', { wcs: 'G55' })]], [`살핌${DIFF_WCS} 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (E) ×1`, '남음 1,1']],
    ['공구 번호가 바뀐 채', [[A, B], [C]], [[A], [C, like(B, 'E', { tool: 4 })]], ['공구', '남음 1,1']],
    ['이송이 바뀐 채', [[A, B], [C]], [[A], [C, like(B, 'E', { lines: B.lines.map((l) => l.replace('F150', 'F180')) })]], [`살핌${DIFF_FEED} 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F180 (E) ×1`, '남음 1,1']],
    ['같은 가공이 두 짝에서 빠지고 한 곳에 더해짐', [[A, B], [D, like(B, 'E')], [C]], [[A], [D], [C, like(B, 'F')]], ['모름 0:G1 Z-9. F150 (B) · 1:G1 Z-9. F150 (E) → 2:G1 Z-9. F150 (F) ×1', '남음 2,1']],
    ['한 곳에서 빠지고 두 짝에 더해짐', [[A, B], [D], [C]], [[A], [D, like(B, 'E')], [C, like(B, 'F')]], ['모름 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (E) · 2:G1 Z-9. F150 (F) ×1', '남음 1,2']],
    ['같은 가공이 두 짝에서 빠지고 두 짝에 더해짐', [[A, B], [D, like(B, 'E')], [C], [mill('G', 31)]], [[A], [D], [C, like(B, 'F')], [mill('G', 31), like(B, 'H')]], ['모름 0:G1 Z-9. F150 (B) · 1:G1 Z-9. F150 (E) → 2:G1 Z-9. F150 (F) · 3:G1 Z-9. F150 (H) ×1', '남음 2,2']],
    ['한 파일의 되풀이를 통째로', [[A, B, like(B, 'E', { lines: ['G0 X60.', ...B.lines] })], [C]], [[A], [C, B, like(B, 'E', { lines: ['G0 X60.', ...B.lines] })]], ['옮김 0:G1 Z-9. F150 (B) → 1:G1 Z-9. F150 (B) ×2', '남음 0,0']],
  ];

  it('옮긴 것·빠진 것·바뀐 것·모르는 것을 가른다', () => {
    const got = cases.map(([name, a, b, want]) => {
      const rows = folder(a, b);
      const l = told(rows, runAll(findMoved(rows)));
      // 공구가 바뀌면 회전수도 바뀐다(program)
      return [name, want[0] === '공구' ? [l.length === 2 && l[0]!.startsWith('살핌') && +/\d+/.exec(l[0]!)![0] & DIFF_TOOL ? '공구' : l[0], ...l.slice(1)] : l];
    });
    expect(got).toEqual(cases.map((c) => [c[0], c[3]]));
  });

  it('앞뒤를 바꾸면 답도 앞뒤만 바뀐다', () => {
    const flip = (s: string): string => s.replace(/^(옮김|살핌\d+|모름) (.*) → (.*) ×/, '$1 $3 → $2 ×').replace(/^남음 (\d+),(\d+)/, '남음 $2,$1');
    const got = cases.map(([, a, b]) => [folder(a, b), folder(b, a)].map((rows) => told(rows, runAll(findMoved(rows)))));
    expect(got.map((x) => x[1])).toEqual(got.map((x) => x[0]!.map(flip)));
  });

  it('사이의 급속이 낮아졌거나 앞의 회전축 각이 다르면 옮긴 것이 아니라 살필 것이다', () => {
    const two = (z: string): Op => drill('E', 7, { lines: ['G0 X7. Y5.', 'Z2.', 'G1 Z-9. F150', `G0 Z${z}`, 'X60.', 'Z2.', 'G1 Z-9. F150', 'G0 Z50.'] });
    const bits = (a: Op, b: Op): number[] => {
      const f = runAll(findMoved(folder([[A, a], [C]], [[A], [C, b]])))!;
      return [f.moved.length, ...f.changed.map((x) => x.bits)];
    };
    expect(bits(two('50.'), two('50.'))).toEqual([1]);
    expect(bits(two('50.'), two('2.'))).toEqual([0, DIFF_RAPID]);
    const turn = (b: string): Op => drill('E', 7, { lines: [`G0 B${b}`, ...B.lines, 'B0'] });
    expect(bits(turn('90.'), turn('90.'))).toEqual([1]);
    expect(bits(turn('90.'), turn('60.'))).toEqual([0, DIFF_TURN]);
  });

  it('무작위 폴더: 옮겼다고 한 걸음은 글이 같은 다른 짝의 것이고, 하나씩뿐인 것은 놓치지 않는다', () => {
    let seed = 587;
    const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const int = (a: number, b: number): number => a + Math.floor(roll() * (b - a + 1));
    const kinds: (() => string[])[] = [
      () => [`G0 X${int(0, 60)}. Y${int(0, 60)}.`, 'Z2.', `G1 Z-${int(1, 9)}. F300`, `X${int(61, 90)}. F700`, `Y${int(61, 90)}.`, 'G0 Z50.'],
      () => [`G0 X${int(0, 60)}. Y${int(0, 60)}.`, 'Z2.', 'G91', 'G1 Z-5. F200', `X${int(2, 9)}.5`, 'G3 X6. Y0 I3. J0', 'G90', 'G0 Z50.'],
      () => [`G0 X${int(0, 60)}. Y5.`, `G99 G${[81, 83, 73][int(0, 2)]} Z-9. R2. Q3. F150`, `X${int(61, 70)}.`, `G91 X8. K${int(2, 4)}`, 'G90 G80', 'G0 Z50.'],
      () => [`G0 X${int(0, 60)}. Y5.`, 'Z3.', `M98 P9001 L${int(1, 3)}`, 'G90 G1 F200 X99.', 'G0 Z50.'],
      () => [`G0 X5. Y${int(0, 40)}.`, 'Z2.', 'G1 Z-3. F300', 'G41 D1 X20. F600', 'Y80.', `X${int(50, 70)}.`, 'G40 Y3.', 'G0 Z50.'],
      () => [`G52 X${int(1, 9)}. Y3.`, 'G0 X5. Y5.', 'Z2.', 'G1 Z-3. F300', `X${int(20, 60)}.`, 'G0 Z50.', 'G52 X0 Y0'],
      () => [`#101=${int(3, 9)}.`, 'G0 X5. Y5.', 'Z2.', 'G1 Z-#101 F300', `X[${int(20, 60)}+#101]`, 'G0 Z50.'],
      () => [`G0 B${int(1, 11) * 30}.`, 'X9. Y5.', 'Z12.', 'G1 Z3. F300', `X${int(20, 60)}.`, 'G0 Z50.', 'B0'],
      () => ['G0 X0 Y0', `G68.2 X5. Y5. Z0 I${int(1, 8)}0. J30. K0`, 'G53.1', 'G0 X5. Y5.', 'Z8.', 'G1 Z-2. F200', `X${int(15, 25)}.`, 'G0 Z50.', 'G69', 'G0 A0 B0 C0'],
      () => ['G49', 'G43.4 H1', `G0 X10. Y10. Z20. B${int(1, 4)}0. C0`, 'G1 X40. Z10. B60. F400', `X${int(50, 70)}. B70.`, 'G0 Z60.', 'G49', 'G0 B0 C0', 'G43 H1 Z50.'],
    ];
    const bad: string[] = [];
    const n = { folders: 0, moved: 0, single: 0, back: 0 };
    const r4 = (v: number): string => (Math.round(v * 1e4) / 1e4 + 0).toFixed(4);
    for (let run = 0; run < 30; run++) {
      let id = 0;
      const make = (): Op => ({ tool: int(1, 3), wcs: `G${int(54, 55)}`, id: `N${id++}`, lines: kinds[int(0, kinds.length - 1)]!() });
      const files = int(2, 4);
      const a = Array.from({ length: files }, () => Array.from({ length: int(2, 3) }, make));
      if (roll() < 0.25) a[0]!.unshift(like(a[files - 1]![0]!, 'TW'));
      const b = a.map((l) => l.slice());
      for (let q = int(1, 3); q; q--) {
        const i = int(0, files - 1);
        if (b[i]!.length < 2) continue;
        const [op] = b[i]!.splice(int(0, b[i]!.length - 1), 1);
        const how = roll();
        const to = b[(i + int(1, files - 1)) % files]!;
        if (how < 0.6) to.splice(int(0, to.length), 0, op!);
        else if (how < 0.8) to.push(like(op!, 'CH', { wcs: op!.wcs === 'G54' ? 'G55' : 'G54' }));
      }
      const rows = folder(a, b);
      const f = runAll(findMoved(rows));
      n.folders++;
      /** 걸음의 글(공구·점·호·값·각) — 찾기가 쓰는 해시와 따로 센다 */
      const say = (r: Row, s: 0 | 1, i: number): string => {
        const [p, nc] = s ? [r.c.b, r.b] : [r.c.a, r.a];
        const [m, x] = [nc.moves, p.first[i]!];
        const arc = p.arc[i]! < 0 ? '' : [...p.arcs.subarray(p.arc[i]! * 7, p.arc[i]! * 7 + 7)].map(r4).join();
        const fl = m.flags[x]!;
        return [m.tool[x], [...p.ends.subarray(i * 6, i * 6 + 6)].map(r4).join(), arc, m.feed[x], m.spindle[x], fl & 231, fl & 3 ? m.dNum[x] : '', fl & 4 ? m.hNum[x] : '', m.wcs[x], p.turn ? turnText(r.c, s, i, true).replace(/\b[ABC]0\b/g, '').trim() : ''].join('|');
      };
      const spots = ([0, 1] as const).map((s) => rows.map((r) => { const [p, st] = s ? [r.c.b, r.c.stateB] : [r.c.a, r.c.stateA]; return Array.from({ length: p.n }, (_, i) => i).filter((i) => p.cut[i] && st[i] === 1).map((i) => say(r, s, i)); }));
      const pair = new Map<string, string>();
      for (const [l, sure] of [[f?.moved ?? [], true], [f?.changed ?? [], false]] as const)
        for (const { from, to, n: len } of l)
          for (let k = 0; k < len; k++) {
            pair.set(`${from[0]}:${from[1] + k}`, `${to[0]}:${to[1] + k}`);
            if (sure) n.moved++;
            if (sure && (from[0] === to[0] || spots[0]![from[0]]![from[1] + k] !== spots[1]![to[0]]![to[1] + k])) bad.push(`${run} 다른 가공 ${from} ${to}`);
          }
      const where = (s: 0 | 1): Map<string, string[]> => {
        const m = new Map<string, string[]>();
        spots[s]!.forEach((l, r) => l.forEach((t, k) => m.set(t, [...(m.get(t) ?? []), `${r}:${k}`])));
        return m;
      };
      const [wa, wb] = [where(0), where(1)];
      for (const [t, l] of wa) {
        const m = wb.get(t);
        if (l.length !== 1 || m?.length !== 1 || l[0]!.split(':')[0] === m[0]!.split(':')[0]) continue;
        n.single++;
        if (pair.get(l[0]!) !== m[0]) bad.push(`${run} 놓침 ${l} ${m} ${t}`);
      }
      const back = rows.map((r) => row(r.b, r.a));
      const other = runAll(findMoved(back));
      const list = (g: Found | null, turn: boolean): string => JSON.stringify([...(g?.moved ?? []), ...(g?.changed ?? [])].map((m) => (turn ? [m.to, m.from, m.n] : [m.from, m.to, m.n])).map((m) => JSON.stringify(m)).sort());
      if (back.every((r, i) => JSON.stringify(r.c.stateA) === JSON.stringify(rows[i]!.c.stateB))) {
        n.back++;
        if (list(f, false) !== list(other, true)) bad.push(`${run} 앞뒤`);
      }
    }
    expect([bad, n.folders, n.moved > 60, n.single > 60, n.back > 20]).toEqual([[], 30, true, true, true]);
  });
});
