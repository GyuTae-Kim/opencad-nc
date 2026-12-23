// @vitest-environment jsdom
/**
 * 584차: 사용자가 고친 짝을 자동 짝에 얹기(src/app/compare-set.ts mendPairs). 사람이 하는 대로 — 짝이 없는 둘을 잇기, 있는 짝을 끊기, 한쪽을 다시 고르기, 앞뒤 바꾸기 — 를
 * 무작위로 되풀이하며, 짝을 표 하나로 들고 있는 작은 모형과 견준다.
 */
import { describe, expect, it } from 'vitest';
import { mendPairs, type Fixes, type SetSide } from '../../src/app/compare-set';

let seed = 584;
const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const int = (a: number, b: number): number => a + Math.floor(roll() * (b - a + 1));
const of = <T>(l: readonly T[]): T => l[int(0, l.length - 1)]!;
type Auto = Parameters<typeof mendPairs>[0];

describe('584차 고친 짝', () => {
  it('잇고 끊고 앞뒤를 바꾼 짝이 모형과 같고, 고치지 않은 짝은 그대로다', () => {
    const seen = { link: 0, cut: 0, swap: 0, relink: 0, twin: 0 };
    for (let run = 0; run < 400; run++) {
      const make = (n: number): SetSide => ({
        // 이름 셋 가운데 하나꼴로 같은 이름이 겹친다(여러 폴더에서 골라 경로를 모르는 파일)
        files: Array.from({ length: n }, (_, i) => ({ name: roll() < 0.3 ? 'same.nc' : `f${i}.nc`, arrayBuffer: async () => new ArrayBuffer(0) })),
      });
      let [x, y] = [make(int(1, 7)), make(int(1, 7))];
      if (x.files.filter((f) => f.name === 'same.nc').length > 1) seen.twin++;
      // 자동 짝: 아무렇게나 지은 것
      const free = y.files.map((_, j) => j);
      const made = x.files.flatMap((_, i): [number, number][] => (free.length && roll() < 0.6 ? [[i, free.splice(int(0, free.length - 1), 1)[0]!]] : []));
      const wrap = (some: [number, number][], a: SetSide, b: SetSide): Auto => {
        const pairs = [...some].sort((u, v) => u[0] - v[0]);
        return {
          pairs,
          a: a.files.flatMap((_, i) => (pairs.some((p) => p[0] === i) ? [] : [i])),
          b: b.files.flatMap((_, j) => (pairs.some((p) => p[1] === j) ? [] : [j])),
          renamed: pairs.map(([i, j]) => ({ a: a.files[i]!, b: b.files[j]!, text: '자동' })),
        };
      };
      let auto = wrap(made, x, y);
      let fix: Fixes = { link: [], cut: [] };
      let want = new Map(made);
      const key = (s: SetSide, i: number): string => {
        const n = s.files.slice(0, i).filter((f) => f.name === s.files[i]!.name).length;
        return n ? `${s.files[i]!.name}\0${n}` : s.files[i]!.name;
      };
      const drop = (l: Fixes['link'], k: readonly [string, string]): Fixes['link'] => l.filter((c) => c[0] !== k[0] || c[1] !== k[1]);
      for (let step = int(1, 8); step; step--) {
        const alone = [x.files.flatMap((_, i) => (want.has(i) ? [] : [i])), y.files.flatMap((_, j) => ([...want.values()].includes(j) ? [] : [j]))] as const;
        const c = int(0, 4);
        if (c < 2 && alone[0].length && alone[1].length) {
          const [i, j] = [of(alone[0]), of(alone[1])];
          const k = [key(x, i), key(y, j)] as const;
          if (auto.pairs.some((p) => p[0] === i && p[1] === j)) seen.relink++;
          fix = { link: [...fix.link, k], cut: drop(fix.cut, k) };
          want.set(i, j);
          seen.link++;
        } else if (c < 4 && want.size) {
          const [i, j] = of([...want]);
          const k = [key(x, i), key(y, j)] as const;
          fix = { link: drop(fix.link, k), cut: [...drop(fix.cut, k), k] };
          want.delete(i);
          seen.cut++;
        } else if (c === 4) {
          fix = { link: fix.link.map(([a, b]) => [b, a]), cut: fix.cut.map(([a, b]) => [b, a]) };
          want = new Map([...want].map(([i, j]) => [j, i]));
          auto = wrap(auto.pairs.map(([i, j]) => [j, i]), y, x);
          [x, y] = [y, x];
          seen.swap++;
        }
        const got = mendPairs(auto, x, y, fix);
        const sorted = [...want].sort((u, v) => u[0] - v[0]);
        const first = new Map(auto.pairs);
        expect([run, got.pairs, got.a, got.b]).toEqual([run, sorted, x.files.flatMap((_, i) => (want.has(i) ? [] : [i])), y.files.flatMap((_, j) => ([...want.values()].includes(j) ? [] : [j]))]);
        expect(got.renamed.map((r) => [x.files.indexOf(r.a), y.files.indexOf(r.b), r.text])).toEqual(sorted.map(([i, j]) => [i, j, first.get(i) === j ? '자동' : '직접 이은 짝']));
      }
    }
    for (const [k, n] of Object.entries(seen)) expect([k, n > 30]).toEqual([k, true]);
  });

  it('다시 고른 쪽에 없는 파일의 고침은 쉬고, 이은 짝은 자동 짝보다 앞선다(그 자동 짝의 다른 쪽은 짝이 없는 파일로)', () => {
    const side = (...names: string[]): SetSide => ({ files: names.map((name) => ({ name, arrayBuffer: async () => new ArrayBuffer(0) })) });
    const [x, y] = [side('a', 'b'), side('a', 'c')];
    const auto: Auto = { pairs: [[0, 0]], a: [1], b: [1], renamed: [] };
    const got = mendPairs(auto, x, y, { link: [['a', 'c'], ['b', 'zz']], cut: [['q', 'a']] });
    expect([got.pairs, got.a, got.b]).toEqual([[[0, 1]], [1], [0]]);
    // 자동 짝의 앞 파일이 아니라 뒤 파일을 가져가도 앞 파일은 짝이 없는 파일로
    const back = mendPairs(auto, x, y, { link: [['b', 'a']], cut: [] });
    expect([back.pairs, back.a, back.b]).toEqual([[[1, 0]], [0], [1]]);
    expect(mendPairs(auto, x, y, { link: [], cut: [] })).toBe(auto);
  });
});
