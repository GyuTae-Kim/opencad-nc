/**
 * 585차: 폴더째 견주기에서 하나와 여럿의 짝(src/pairing.ts guessChains·chainOrder·pickChains, src/app/compare-set.ts pairSides·mendPairs).
 * 무작위로 만든 작은 폴더에서 프로그램 몇을 공정마다 나누고, 만들 때 적어 둔 답과 견준다. 분명하지 않은 것(사본이 둘, 절반이 빠짐, 다른 부품)은 잇지 않아야 한다.
 */
import { describe, expect, it } from 'vitest';
import { mendPairs, pairSides, type SetSide } from '../../src/app/compare-set';
import { chainOrder, cutLines, sketchOf } from '../../src/pairing';

let seed = 5850;
const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const int = (a: number, b: number): number => a + Math.floor(roll() * (b - a + 1));
const shuffle = <T>(l: T[]): T[] => l.map((v) => [roll(), v] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

const side = (files: Record<string, string>): SetSide => ({ files: Object.entries(files).map(([path, t]) => ({ name: path.split('/').pop()!, path, arrayBuffer: async () => new TextEncoder().encode(t).buffer as ArrayBuffer })), folder: ['f'] });
const HEAD = ['G21 G90 G17', 'T1 M6', 'S900 M3', 'G54 G0 X0 Y0', 'G43 H1 Z50.'];
const wrap = (o: number, l: readonly string[]): string => ['%', `O${o}`, ...HEAD, ...l, 'G0 Z50.', 'G91 G28 Z0', 'M30', '%', ''].join('\n');
/** 한 공정의 줄들(좌표가 겹치지 않을 만큼 잘게) */
const cuts = (n: number): string[] => Array.from({ length: n }, () => `X${int(0, 9999) / 10} Y${int(0, 9999) / 10}`);
type Pick = [string[], string[]];
/** 짝을 이름으로 */
async function ask(a: SetSide, b: SetSide): Promise<{ many: Pick[]; pairs: string[]; left: string[][] }> {
  const r = (await pairSides(a, b, true, () => true))!;
  const name = (s: SetSide, i: number): string => s.files[i]!.path!;
  return { many: (r.many ?? []).map((t): Pick => [t[0].map((i) => name(a, i)), t[1].map((j) => name(b, j))]), pairs: r.pairs.map(([i, j]) => `${name(a, i)}=${name(b, j)}`), left: [r.a.map((i) => name(a, i)), r.b.map((j) => name(b, j))] };
}

describe('나눈 프로그램과 합친 프로그램을 저절로 잇기', () => {
  it('무작위 폴더: 나눈 것은 돌리는 차례대로 한 짝이고, 다른 짝은 그대로다', async () => {
    const seen = { many: 0, turned: 0, named: 0, long: 0, sum: 0 };
    for (let run = 0; run < 24; run++) {
      const [one, two]: Record<string, string>[] = [{}, {}];
      const want: Pick[] = [];
      const pairs: string[] = [];
      for (let k = 0; k < int(1, 3); k++) {
        const n = int(2, 4);
        // 손자국의 한도(512줄)를 넘는 부품도
        const size = run % 6 === 0 && !k ? 700 : int(8, 30);
        seen.long += size > 512 ? 1 : 0;
        const ops = Array.from({ length: n }, () => cuts(size + int(0, 6)));
        // 이름의 차례가 돌리는 차례와 다를 때는 줄이 있는 자리로 안다
        const names = roll() < 0.6 ? ops.map((_, i) => `P${k}/OP${(i + 1) * 10}.nc`) : shuffle(ops.map((_, i) => `P${k}/${'abcd'[i]}.nc`));
        seen.turned += names.join() === [...names].sort().join() ? 0 : 1;
        // 합친 쪽은 새 이름이거나 첫 조각의 이름을 물려받는다
        const own = roll() < 0.4;
        const whole = own ? names[0]! : `P${k}/ALL.nc`;
        seen.named += own ? 1 : 0;
        const parts = Object.fromEntries(ops.map((l, i): [string, string] => [names[i]!, wrap(i + 1, l)]));
        // 합치며 한 줄이 빠지거나 바뀌었어도 잇는다
        const merged = ops.flat();
        merged.splice(int(0, merged.length - 1), 1, ...(roll() < 0.5 ? [] : cuts(1)));
        Object.assign(one, parts);
        two[whole] = wrap(1, merged);
        want.push([names, [whole]]);
      }
      for (let k = 0; k < int(0, 3); k++) {
        const l = cuts(int(5, 20));
        one[`S${k}.nc`] = wrap(90, l);
        two[k ? `S${k}.nc` : `S${k}-r2.nc`] = wrap(90, [...l, 'X1. Y1.']);
        pairs.push(`S${k}.nc=${k ? `S${k}.nc` : `S${k}-r2.nc`}`);
      }
      const turn = run % 2 === 1;
      const mix = (f: Record<string, string>): SetSide => side(Object.fromEntries(shuffle(Object.entries(f))));
      const [a, b] = [mix(one), mix(two)];
      const got = await (turn ? ask(b, a) : ask(a, b));
      const sort = (l: Pick[]): string[] => l.map((p) => JSON.stringify(turn ? [p[1], p[0]] : p)).sort();
      expect([run, sort(got.many), got.left], JSON.stringify(want)).toEqual([run, want.map((p) => JSON.stringify(p)).sort(), [[], []]]);
      expect(got.pairs.map((p) => (turn ? p.split('=').reverse().join('=') : p)).sort()).toEqual(pairs.sort());
      seen.many += got.many.length;
      seen.sum += Object.keys(one).length;
    }
    expect([seen.many > 30, seen.turned > 5, seen.named > 5, seen.long, seen.sum > 80]).toEqual([true, true, true, 4, true]);
  });

  it('분명하지 않으면 잇지 않는다', async () => {
    const [p, q, r, s] = [cuts(20), cuts(20), cuts(20), cuts(20)];
    const both = wrap(1, [...p, ...q]);
    const none = async (a: Record<string, string>, b: Record<string, string>): Promise<Pick[]> => (await ask(side(a), side(b))).many;
    // 대조: 두 조각이면 잇는다
    expect(await none({ 'a.nc': wrap(1, p), 'b.nc': wrap(2, q) }, { 'all.nc': both })).toEqual([[['a.nc', 'b.nc'], ['all.nc']]]);
    // 한 조각의 사본이 둘
    expect(await none({ 'a.nc': wrap(1, p), 'b.nc': wrap(2, q), 'b2.nc': wrap(2, q) }, { 'all.nc': both })).toEqual([]);
    // 똑같이 합친 것이 둘
    expect(await none({ 'a.nc': wrap(1, p), 'b.nc': wrap(2, q) }, { 'all.nc': both, 'all2.nc': both })).toEqual([]);
    // 합친 것의 절반이 조각들에 없다
    expect(await none({ 'a.nc': wrap(1, p), 'b.nc': wrap(2, q) }, { 'all.nc': wrap(1, [...p, ...q, ...r, ...s]) })).toEqual([]);
    // 조각이 합친 것에 절반도 없다
    expect(await none({ 'a.nc': wrap(1, p), 'b.nc': wrap(2, [...q.slice(0, 5), ...r, ...s]) }, { 'all.nc': wrap(1, [...p, ...q.slice(0, 5)]) })).toEqual([]);
    // 뒤섞여 차례가 없다
    expect(await none({ 'a.nc': wrap(1, p), 'b.nc': wrap(2, q) }, { 'all.nc': wrap(1, p.flatMap((l, i) => [l, q[i]!])) })).toEqual([]);
    // 같은 이름의 짝이 조각이 아니면 그 짝을 깨지 않는다
    expect(await none({ 'a.nc': wrap(1, p), 'b.nc': wrap(2, q), 'all.nc': wrap(1, r) }, { 'all.nc': both })).toEqual([]);
    // 합친 것이 양쪽에 다 있으면 남은 조각은 지운 것일 뿐이다
    expect(await none({ 'a.nc': wrap(1, p), 'b.nc': wrap(2, q), 'all.nc': both }, { 'all.nc': both })).toEqual([]);
  });

  it('같은 구멍 자리를 되풀이하는 공정(센터 드릴과 드릴)은 줄이 있는 자리로 차례를 알 수 없어 이름의 차례로 잇는다', async () => {
    const spots = cuts(12);
    const [c, d] = [['G81 X1. Y1. Z-2. R2. F100', ...spots], ['G83 X1. Y1. Z-20. R2. Q3. F100', ...spots]];
    expect((await ask(side({ 'OP9.nc': wrap(1, c), 'OP10.nc': wrap(2, d) }), side({ 'all.nc': wrap(1, [...c, 'G80', ...d]) }))).many).toEqual([[['OP9.nc', 'OP10.nc'], ['all.nc']]]);
  });

  it('손자국과 좌표 줄은 같은 해시를 쓴다', () => {
    const run = <T>(g: Generator<void, T>): T => {
      for (;;) {
        const r = g.next();
        if (r.done) return r.value;
      }
    };
    const t = new TextEncoder().encode(wrap(1, [...cuts(30), 'N10 X1.0 Y+2.', 'X1 Y2 (SAME)']));
    const [s, l] = [run(sketchOf('a.nc', t)), run(cutLines(t))];
    expect([...new Set(l)].sort((x, y) => x - y)).toEqual([...s.lines]);
    expect([l.length, l[l.length - 1], chainOrder(l, [l.slice(0, 16), l.slice(16)])!.order]).toEqual([33, l[l.length - 2], [0, 1]]);
  });
});

describe('하나와 여럿의 짝을 직접 고치기', () => {
  const s = (...n: string[]): SetSide => side(Object.fromEntries(n.map((x) => [x, ''])));
  it('묶음째 잇고 끊는다. 그 가운데 하나를 다른 파일과 이으면 나머지는 짝이 없는 파일이 된다', () => {
    const [x, y] = [s('a', 'b', 'c', 'd'), s('all', 'e')];
    const auto = { pairs: [[3, 1]] as [number, number][], a: [], b: [], renamed: [], many: [[[0, 1, 2], [0]]] as [number[], number[]][] };
    const at = (link: [string, string][], cut: [string, string][] = []): unknown[] => {
      const r = mendPairs(auto, x, y, { link, cut });
      return [r.pairs, r.many ?? [], r.a, r.b];
    };
    expect(mendPairs(auto, x, y, { link: [], cut: [] })).toBe(auto);
    expect(at([], [['a\nb\nc', 'all']])).toEqual([[[3, 1]], [], [0, 1, 2], [0]]);
    // 차례를 바꿔 다시 잇기
    expect(at([['c\na\nb', 'all']], [['a\nb\nc', 'all']])).toEqual([[[3, 1]], [[[2, 0, 1], [0]]], [], []]);
    // 일부만, 하나만
    expect(at([['a\nb', 'all']])).toEqual([[[3, 1]], [[[0, 1], [0]]], [2], []]);
    expect(at([['a', 'e']])).toEqual([[[0, 1]], [], [1, 2, 3], [0]]);
    // 나중에 이은 것이 앞선다
    expect(at([['a\nb', 'e'], ['b', 'all']])).toEqual([[[1, 0], [3, 1]], [], [0, 2], []]);
    // 한 파일이라도 없으면 쉰다
    expect(at([['a\nzz', 'e']], [['a\nb', 'all']])).toEqual([[[3, 1]], [[[0, 1, 2], [0]]], [], []]);
  });
});
