/**
 * 586차: 양쪽을 저마다 다르게 나눈 프로그램.
 * - 짝(src/pairing.ts regroup, src/app/compare-set.ts pairSides): 한 부품을 양쪽에서 저마다 나눈 무작위 폴더에서 만들 때 적어 둔 답과 견준다. 답이 하나로 정해지지 않으면 짓지 않아야 한다
 * - 견주기(src/compare.ts seamsOf): 한 프로그램을 양쪽에서 저마다 나누고 한 가공만 빼거나 바꾼다
 */
import { describe, expect, it } from 'vitest';
import { pairSides, type SetSide } from '../../src/app/compare-set';
import { parseForView } from '../../src/app/payload';
import { comparePaths, runAll, type PathCompare } from '../../src/compare';
import { chainNcFiles } from '../../src/index';

let seed = 5861;
const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const int = (a: number, b: number): number => a + Math.floor(roll() * (b - a + 1));
const of = <T>(l: readonly T[]): T => l[int(0, l.length - 1)]!;
const shuffle = <T>(l: readonly T[]): T[] => l.map((v) => [roll(), v] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
const bytes = (l: readonly string[]): Uint8Array<ArrayBuffer> => new TextEncoder().encode(l.join('\n') + '\n');

type Files = Record<string, readonly string[]>;
const side = (files: Files): SetSide => ({ files: shuffle(Object.entries(files)).map(([path, l]) => ({ name: path.split('/').pop()!, path, arrayBuffer: async () => bytes(l).buffer })), folder: ['f'] });
const HEAD = ['G21 G90 G17', 'T1 M6', 'S900 M3', 'G54 G0 X0 Y0', 'G43 H1 Z50.'];
const wrap = (l: readonly string[]): string[] => ['%', 'O1', ...HEAD, ...l, 'G0 Z50.', 'G91 G28 Z0', 'M30', '%'];
const cuts = (n: number): string[] => Array.from({ length: n }, () => `X${int(0, 9999) / 10} Y${int(0, 9999) / 10}`);
/** 자리마다 끊는다 */
const slice = <T>(l: readonly T[], at: readonly number[]): T[][] => [0, ...at].map((x, i) => l.slice(x, at[i] ?? l.length));
async function ask(a: Files, b: Files): Promise<{ many: string[]; pairs: string[]; left: string[][] }> {
  const s = [side(a), side(b)] as const;
  const r = (await pairSides(...s, true, () => true))!;
  const name = (k: 0 | 1, l: readonly number[]): string => l.map((i) => s[k].files[i]!.path!).join(' + ');
  return { many: (r.many ?? []).map((t) => `${name(0, t[0])} = ${name(1, t[1])}`).sort(), pairs: r.pairs.map(([i, j]) => `${name(0, [i])}=${name(1, [j])}`).sort(), left: [r.a.map((i) => name(0, [i])).sort(), r.b.map((j) => name(1, [j])).sort()] };
}

describe('다르게 나눈 것끼리 저절로 짝짓기', () => {
  it('무작위 폴더: 양쪽 저마다 돌리는 차례대로 한 짝이고, 곁의 다른 짝은 그대로다', async () => {
    const seen = { many: 0, turned: 0, long: 0, numbered: 0, moved: 0 };
    for (let run = 0; run < 24; run++) {
      const [one, two]: Files[] = [{}, {}];
      const many: string[] = [];
      const pairs: string[] = [];
      for (let k = 0, parts = int(1, 2); k < parts; k++) {
        const [n, m] = of([[2, 3], [3, 2], [3, 4], [4, 3], [2, 4], [5, 3]] as const);
        // 손자국의 한도(512줄)를 넘는 부품도. 두 쪽이 같은 자리에서 끊기지 않게 단위를 엇갈린다
        const unit = run % 6 === 0 && !k ? 80 : int(5, 9);
        seen.long += unit === 80 ? 1 : 0;
        const l = cuts(unit * 12);
        const spots = (c: number, odd: number): number[] => shuffle([1, 2, 3, 4, 5]).slice(0, c - 1).sort((x, y) => x - y).map((x) => unit * (x * 2 - odd));
        const [x, y] = [slice(l, spots(n, 0)), slice(l, spots(m, 1))];
        // 이름: 번호(폴더째 옮긴 것도), 아니면 돌리는 차례와 다른 이름
        const how = of(['번호', '옮김', '뒤섞임'] as const);
        const names = (c: string, list: string[][]): string[] => (how === '뒤섞임' ? shuffle(list.map((_, i) => `P${k}/${c}-${'pqrstu'[i]}.nc`)) : list.map((_, i) => `${how === '옮김' ? c : ''}P${k}/OP${(i + 1) * 10}.nc`));
        const [p, q] = [names('u', x), names('v', y)];
        if (how === '뒤섞임') seen.turned++;
        else seen[how === '번호' ? 'numbered' : 'moved']++;
        // 다시 나누며 한 줄이 빠지거나 바뀌었어도 잇는다
        const last = y[int(0, y.length - 1)]!;
        last.splice(int(0, last.length - 1), 1, ...(roll() < 0.5 ? [] : cuts(1)));
        x.forEach((t, i) => (one[p[i]!] = wrap(t)));
        y.forEach((t, i) => (two[q[i]!] = wrap(t)));
        many.push(`${p.join(' + ')} = ${q.join(' + ')}`);
      }
      for (let k = 0; k < int(0, 3); k++) {
        const l = cuts(int(5, 20));
        one[`S${k}.nc`] = wrap(l);
        two[`S${k}.nc`] = wrap([...l, 'X1. Y1.']);
        pairs.push(`S${k}.nc=S${k}.nc`);
      }
      one['gone.nc'] = wrap(cuts(12));
      seen.many += many.length;
      expect([run, await ask(one, two)]).toEqual([run, { many: many.sort(), pairs: pairs.sort(), left: [['gone.nc'], []] }]);
    }
    expect([seen.many > 30, seen.turned > 5, seen.long, seen.numbered > 5, seen.moved > 5]).toEqual([true, true, 4, true, true]);
  });

  it('두 공정이 같은 구멍 자리를 돌아 어느 파일과 겹치는지 똑같아도, 앞뒤를 바꾸면 같은 짝이 앞뒤만 바뀐다', async () => {
    let many = 0;
    for (let run = 0; run < 90; run++) {
      const [one, two]: Files[] = [{}, {}];
      const holes = cuts(int(3, 6));
      for (let k = int(1, 3); k; k--) {
        const l = [...cuts(int(6, 14)), ...holes, ...cuts(int(6, 14)), ...holes, ...cuts(int(4, 9))];
        for (const [f, c] of [[one, 'u'], [two, 'v']] as const) {
          const at = shuffle(Array.from({ length: l.length - 7 }, (_, i) => i + 4)).slice(0, int(1, 3)).sort((x, y) => x - y);
          slice(l, at).forEach((t, i) => (f[`${c}${k}/OP${i + 1}0.nc`] = wrap(t)));
        }
      }
      const [r, back] = [await ask(one, two), await ask(two, one)];
      const turn = (t: string, by: string): string => t.split(by).reverse().join(by);
      expect([run, back.many.map((t) => turn(t, ' = ')).sort(), back.pairs.map((t) => turn(t, '=')).sort(), back.left]).toEqual([run, r.many, r.pairs, r.left.slice().reverse()]);
      many += r.many.length;
    }
    expect(many).toBeGreaterThan(60);
  });

  it('답이 하나로 정해지지 않으면 짓지 않는다', async () => {
    const l = cuts(60);
    const [x, y] = [slice(l, [20, 40]).map(wrap), slice(l, [30]).map(wrap)];
    const made = { many: ['a1.nc + a2.nc + a3.nc = b1.nc + b2.nc'], pairs: [], left: [[], []] };
    const [one, two] = [{ 'a1.nc': x[0]!, 'a2.nc': x[1]!, 'a3.nc': x[2]! }, { 'b1.nc': y[0]!, 'b2.nc': y[1]! }];
    expect(await ask(one, two)).toEqual(made);
    // 사본: 양쪽에 둘씩이어도 어느 것이 어느 것인지 모른다
    const twice = (f: Files): Files => Object.fromEntries(Object.entries(f).flatMap(([n, t]) => [[n, t], [`old/${n}`, t]]));
    expect((await ask(twice(one), twice(two))).many).toEqual([]);
    const near = wrap([...l, 'X1. Y1.']);
    expect(await ask({ 'k1.nc': wrap(l), 'k2.nc': wrap(l) }, { 'm1.nc': near, 'm2.nc': near })).toEqual({ many: [], pairs: [], left: [['k1.nc', 'k2.nc'], ['m1.nc', 'm2.nc']] });
    // 어느 부분이 앞인지 줄로도 이름으로도 알 수 없다(양쪽의 이름 차례가 서로 어긋나고, 두 덩이를 잇는 파일이 없다)
    const [p, q] = [cuts(30), cuts(30)];
    const cross = await ask({ 'a1.nc': wrap(p.slice(0, 10)), 'a2.nc': wrap(p.slice(10)), 'a3.nc': wrap(q) }, { 'b1.nc': wrap(q.slice(0, 15)), 'b2.nc': wrap(q.slice(15)), 'b3.nc': wrap(p) });
    expect(cross).toEqual({ many: ['a1.nc + a2.nc = b3.nc', 'a3.nc = b1.nc + b2.nc'], pairs: [], left: [[], []] });
    // 절반이 다른 것
    expect((await ask(one, { 'b1.nc': wrap([...l.slice(0, 15), ...cuts(20)]), 'b2.nc': wrap([...l.slice(45), ...cuts(20)]) })).many).toEqual([]);
    // 이름으로 모두 짝지어졌으면 사용자가 정한 짝이라 풀지 않는다
    expect(await ask({ 'OP10.nc': wrap(l.slice(0, 20)), 'OP20.nc': wrap(l.slice(20)) }, { 'OP10.nc': y[0]!, 'OP20.nc': y[1]! })).toEqual({ many: [], pairs: ['OP10.nc=OP10.nc', 'OP20.nc=OP20.nc'], left: [[], []] });
  });

  it('다시 나누며 이름만 남은 파일은 폴더만 바뀐 짝으로 두지 않는다. 이어지지 않으면 이름이 부품을 가리킬 때만 이름의 짝이다', async () => {
    const l = cuts(90);
    const [x, y] = [slice(l, [30, 60]), slice(l, [15, 45])];
    const files = (dir: string, list: string[][]): Files => Object.fromEntries(list.map((t, i) => [`${dir}/OP${(i + 1) * 10}.nc`, wrap(t)]));
    // 셋째끼리는 겹치는 줄이 없지만 이름이 같다
    const parts = [...y.slice(0, 2), l.slice(45, 50), l.slice(50)];
    expect((await ask(files('A', x), files('B', parts))).many).toEqual(['A/OP10.nc + A/OP20.nc + A/OP30.nc = B/OP10.nc + B/OP20.nc + B/OP30.nc + B/OP40.nc']);
    // 하나와 여럿도: 부품 둘을 저마다 나누고 합친 폴더에서 다른 부품의 OP20끼리 맞붙어 한 공정이 빠진 채 이어지거나 아예 이어지지 않던 것
    const [p, q] = [cuts(40), cuts(48)];
    const ops = (dir: string, t: string[]): Files => files(dir, slice(t, [15, 28]));
    expect(await ask({ ...ops('P1', p), 'P2/ALL.nc': wrap(q) }, { 'P1/ALL.nc': wrap(p), ...ops('P2', q) })).toEqual({ many: ['P1/OP10.nc + P1/OP20.nc + P1/OP30.nc = P1/ALL.nc', 'P2/ALL.nc = P2/OP10.nc + P2/OP20.nc + P2/OP30.nc'], pairs: [], left: [[], []] });
    // 598차: 파일 이름이 공정뿐이면(A/OP10.nc와 B/OP10.nc) 어느 부품의 것인지 몰라 짓지 않는다(parts598.test.ts)
    expect(await ask({ 'A/lid.nc': wrap(cuts(20)), 'z.nc': wrap(cuts(9)) }, { 'B/lid.nc': wrap(cuts(20)) })).toEqual({ many: [], pairs: ['A/lid.nc=B/lid.nc'], left: [['z.nc'], []] });
  });
});

// ───────────────────────── 견주기 ─────────────────────────

const SUBS = ['O9001', 'G91', 'G1 Z-4. F200', 'X12.', 'Y7.', 'G0 Z4.', 'G90', 'M99', '%'];
/** 가공 하나(G90 · Z50에서 시작하고 끝난다)와 그 안의 고칠 절삭 줄 */
type Bit = [string[], number[]];
const bits: Record<string, () => Bit> = {
  직선: () => [[`G0 X${int(0, 60)}. Y${int(0, 60)}.`, 'Z2.', `G1 Z-${int(1, 9)}. F300`, `X${int(61, 90)}. F700`, `Y${int(61, 90)}.`, 'G0 Z50.'], [3, 4]],
  증분: () => [[`G0 X${int(0, 60)}. Y${int(0, 60)}.`, 'Z2.', 'G91', 'G1 Z-5. F200', `X${int(2, 9)}.5`, 'G3 X6. Y0 I3. J0', 'G90', 'G0 Z50.'], [4]],
  사이클: () => [[`G0 X${int(0, 60)}. Y5.`, `G99 G${of([81, 83, 73])} Z-9. R2. Q3. F150`, `X${int(61, 70)}.`, `G91 X8. K${int(2, 4)}`, 'G90 G80', 'G0 Z50.'], [2, 3]],
  부프로그램: () => [[`G0 X${int(0, 60)}. Y5.`, 'Z3.', `M98 P9001 L${int(1, 3)}`, 'G90 G1 F200 X99.', 'G0 Z50.'], [3]],
  보정: () => [[`G0 X5. Y${int(0, 40)}.`, 'Z2.', 'G1 Z-3. F300', 'G41 D1 X20. F600', 'Y80.', `X${int(50, 70)}.`, 'G40 Y3.', 'G0 Z50.'], [5]],
  원점: () => [[`G52 X${int(1, 9)}. Y3.`, 'G0 X5. Y5.', 'Z2.', 'G1 Z-3. F300', `X${int(20, 60)}.`, 'G0 Z50.', 'G52 X0 Y0'], [4]],
  변수: () => [[`#101=${int(3, 9)}.`, 'G0 X5. Y5.', 'Z2.', 'G1 Z-#101 F300', `X[${int(20, 60)}+#101]`, 'G0 Z50.'], [4]],
  회전: () => [['G0 X5. Y5.', `G68 X5. Y5. R${int(1, 8)}0.`, 'X8. Y5.', 'Z2.', 'G1 Z-3. F300', `X${int(20, 60)}.`, 'G0 Z50.', 'G69'], [5]],
  테이블: () => [[`G0 B${int(1, 11) * 30}.`, 'X9. Y5.', 'Z12.', 'G1 Z3. F300', `X${int(20, 60)}.`, 'G0 Z50.', 'B0'], [4]],
  기울임: () => [['G0 X0 Y0', `G68.2 X5. Y5. Z0 I${int(1, 8)}0. J30. K0`, 'G53.1', 'G0 X5. Y5.', 'Z8.', 'G1 Z-2. F200', `X${int(15, 25)}.`, 'G0 Z50.', 'G69', 'G0 A0 B0 C0'], [6]],
  끝점: () => [['G49', 'G43.4 H1', `G0 X10. Y10. Z20. B${int(1, 4)}0. C0`, 'G1 X40. Z10. B60. F400', `X${int(50, 70)}. B70.`, 'G0 Z60.', 'G49', 'G0 B0 C0', 'G43 H1 Z50.'], [4]],
};
interface Step {
  lines: string[];
  cuts: number[];
  tool: number;
  /** 물러나는 꼬리(프로그램이 여기서 끝나면) */
  id: number;
}
const program = (steps: readonly Step[], away: readonly string[]): string[] => {
  const out = ['%', 'O1', 'G21 G90 G17 G40 G49 G80 G94'];
  let t = 0;
  for (const s of steps) {
    if (s.tool !== t) out.push(`T${(t = s.tool)} M6`, `${s.tool % 2 ? 'G54' : 'G55'} G0 X0 Y0`, `S${s.tool}000 M3`, 'G43 H1 Z50.');
    out.push(...s.lines.map((l) => `${l} (B${s.id})`));
  }
  return [...out, ...away, 'M30', ...SUBS];
};
const read = (parts: readonly string[][]) => {
  const files = parts.map((l, k) => [{ name: `OP${(k + 1) * 10}.nc`, bytes: bytes(l) }]);
  return parseForView('a.nc', files.length > 1 ? chainNcFiles(files) : files[0]![0]!.bytes, { turns: true }).nc!;
};
type Nc = ReturnType<typeof read>;
const against = (a: Nc, b: Nc): PathCompare => runAll(comparePaths(a, b));

describe('다르게 나눈 것끼리 견주기', () => {
  it('무작위: 같은 가공이면 다른 절삭이 없고, 한 가공만 빼거나 바꾸면 그 가공만 나온다', () => {
    const seen = { runs: 0, steps: 0, cut: 0, edit: 0, seams: 0, calm: 0 };
    const kinds = new Map<string, number>();
    for (let run = 0; run < 36; run++) {
      let tool = 1;
      const plan = Array.from({ length: int(4, 7) }, (_, id): Step => {
        const kind = of(Object.keys(bits));
        kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
        const [lines, cuts] = bits[kind]!();
        if (id && roll() < 0.4) tool++;
        return { lines, cuts, tool, id };
      });
      const places = (): number[] => shuffle(plan.slice(1).map((_, i) => i + 1)).slice(0, int(1, 3)).sort((x, y) => x - y);
      const [p, q] = [places(), places()];
      const away = of([['G91 G28 Z0', 'G90'], ['G53 G0 Z0'], ['M9', 'M5']]);
      const parts = (at: readonly number[], l: readonly Step[]): string[][] => slice(l, at).map((s) => program(s, away));
      const [a, b] = [read(parts(p, plan)), read(parts(q, plan))];
      const same = against(a, b);
      const cutting = (r: PathCompare): number => [...r.stateA].filter((v, i) => v && r.a.cut[i]).length + [...r.stateB].filter((v, i) => v && r.b.cut[i]).length;
      expect([run, cutting(same)], parts(q, plan).flat().join('\n')).toEqual([run, 0]);
      seen.runs++;
      seen.steps += same.a.n;
      seen.seams += same.seams.length / 4;
      seen.calm += same.count ? 0 : 1;
      const k = int(0, plan.length - 1);
      const line = of(plan[k]!.cuts);
      const lines = plan[k]!.lines.slice();
      const drop = roll() < 0.5;
      if (drop) lines.splice(line, 1);
      else lines[line] = lines[line]!.replace(/([XY]\[?)(\d+)/, (_, w: string, v: string) => `${w}${+v + 1}`);
      const c = read(parts(q, plan.map((s) => (s.id === k ? { ...s, lines } : s))));
      const [r, back] = [against(a, c), against(c, a)];
      const told = `${plan[k]!.lines[line]} → ${drop ? '없음' : lines[line]}`;
      expect([run, r.count > 0, r.count, r.removed, r.added], told).toEqual([run, true, back.count, back.added, back.removed]);
      // 뺀 줄이 테이블을 돌렸으면 다음 절삭까지 돌아온 길이 다르다(576차) — 이은 것과 상관없다
      const turned = drop && / B\d/.test(plan[k]!.lines[line]!);
      const text = new TextDecoder().decode(a.source.bytes).split('\n');
      const other = Array.from({ length: r.a.n }, (_, i) => i).filter((i) => r.stateA[i] && r.a.cut[i]).map((i) => /\(B(\d+)\)/.exec(text[a.moves.line[r.a.first[i]!]!]!)?.[1]).filter((id) => id !== undefined && +id !== k);
      if (!turned) expect([run, other], told).toEqual([run, []]);
      seen[drop ? 'cut' : 'edit']++;
    }
    expect([seen.runs, seen.steps > 1500, seen.cut > 8, seen.edit > 8, seen.seams > 25, [...kinds.keys()].sort()]).toEqual([36, true, true, true, true, Object.keys(bits).sort()]);
  });

  const step = (id: number, x: number, end = 'G0 Z50.'): Step => ({ id, tool: 1, cuts: [], lines: [`G0 X${x}. Y5.`, 'Z2.', 'G1 Z-3. F100', `X${x + 9}.`, end] });
  const three = [step(0, 10), step(1, 30), step(2, 50)];
  const low = [three[0]!, step(1, 30, 'G0 Z2.'), three[2]!];
  const split = (l: readonly Step[], ...at: number[]): Nc => read(slice(l, at).map((s) => program(s, ['M5'])));

  it('이은 자리: 어느 쪽이든 더 낮게 건너가면 차이이고, 같은 자리에서 바뀌면 한 번만 적는다', () => {
    const [one, two, both] = [split(three, 1), split(three, 2), split(three, 1, 2)];
    expect([against(one, two), against(one, both), against(both, both)].map((r) => [r.count, r.seams.length / 4])).toEqual([[0, 2], [0, 1], [0, 0]]);
    // 둘째 가공 뒤에 물러나지 않고 다음 프로그램으로: 앞이든 뒤든, 저쪽이 거기서 나뉘었든 아니든
    for (const other of [one, two, both]) {
      const bad = split(low, 2);
      expect([against(other, bad).count > 0, against(bad, other).count > 0]).toEqual([true, true]);
    }
    // 같은 자리에서 나뉘었지만 한쪽만 원점 쪽으로 물러난다
    const home = read(slice(three, [2]).map((s, k) => program(s, k ? ['M5'] : ['G91 G28 Z0', 'G90'])));
    expect([against(two, home), against(home, two)].map((r) => [r.count, r.seams.length / 4])).toEqual([[0, 1], [0, 1]]);
  });

  it('다른 곳은 양쪽 모두 제 파일의 줄이다', () => {
    const files = (l: readonly Step[], at: number[]) => slice(l, at).map((s, k) => [{ name: `OP${(k + 1) * 10}.nc`, bytes: bytes(program(s, ['M5'])) }]);
    const [a, b] = [files(three, [1]), files([three[0]!, three[1]!, step(2, 51)], [2])].map((f) => parseForView('a.nc', chainNcFiles(f), { turns: true }));
    const r = against(a!.nc!, b!.nc!);
    const where = ([a, b] as const).map((d, s) => {
      const [state, steps] = s ? [r.stateB, r.b] : [r.stateA, r.a];
      const i = Array.from(state).findIndex((v, k) => v && steps.cut[k]);
      const line = d!.nc!.moves.line[steps.first[i]!]!;
      const k = d!.job!.starts.findLastIndex((v) => v <= line);
      return [d!.job!.files[k], new TextDecoder().decode(d!.nc!.source.bytes).split('\n')[line]];
    });
    // 앞은 둘째 파일(가공 둘째·셋째), 뒤도 둘째 파일(가공 셋째)의 줄
    expect(where).toEqual([['OP20.nc', 'G1 Z-3. F100 (B2)'], ['OP20.nc', 'G1 Z-3. F100 (B2)']]);
  });
});
