// @vitest-environment node
/**
 * 589차: 부품이 달라도 좌표가 같은 줄(고정 구멍)을 어느 부품의 것으로 볼까(src/pairing.ts partsOf). 가르는 근거마다 손으로 답을 아는 폴더 하나와, 근거를 섞은 무작위 폴더.
 * 답을 만들 때 적어 두고 견준다 — 다른 부품의 파일이 한 묶음에 들면 안 된다
 */
import { describe, expect, it } from 'vitest';
import { pairSides, type SetSide } from '../../src/app/compare-set';

let seed = 5891;
const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const int = (a: number, b: number): number => a + Math.floor(roll() * (b - a + 1));
const of = <T>(l: readonly T[]): T => l[int(0, l.length - 1)]!;
const shuffle = <T>(l: readonly T[]): T[] => l.map((v) => [roll(), v] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

type Files = Record<string, readonly string[]>;
const side = (files: Files): SetSide => ({ files: shuffle(Object.entries(files)).map(([path, l]) => ({ name: path.split('/').pop()!, path, arrayBuffer: async () => new TextEncoder().encode(l.join('\n') + '\n').buffer as ArrayBuffer })), folder: ['f'] });
/** 지은 짝과 묶음. 혼자 남은 것은 적지 않는다 */
async function ask(a: Files, b: Files): Promise<string[]> {
  const s = [side(a), side(b)] as const;
  const r = (await pairSides(...s, true, () => true))!;
  const name = (k: 0 | 1, l: readonly number[]): string => l.map((i) => s[k].files[i]!.path!).join(' + ');
  return [...r.pairs.map(([i, j]) => `${name(0, [i])} = ${name(1, [j])}`), ...(r.many ?? []).map((t) => `${name(0, t[0])} = ${name(1, t[1])}`)].sort();
}
/** 공정 하나: 구멍 뚫기(자리들, 깊이) */
type Op = readonly [at: readonly string[], depth: number];
const program = (ops: readonly Op[], note = ''): string[] => ['%', 'O1', ...(note ? [note] : []), 'G21 G90 G17', ...ops.flatMap(([at, z]) => ['T1 M6', 'S900 M3', `G0 ${at[0]!}`, 'G43 H1 Z50.', `G81 ${at[0]!} Z-${z}. R2. F100`, ...at.slice(1), 'G80']), 'M30', '%'];
const spots = (n: number, round = false): string[] => Array.from({ length: n }, () => (round ? `X${int(0, 15)}0. Y${int(0, 12)}0.` : `X${int(0, 15999) / 100} Y${int(0, 12999) / 100}`));

describe('다른 부품의 같은 좌표(589차)', () => {
  // 고정 구멍 넷: 두 부품 모두 둘째 공정이 이것이다
  const holes = ['X10. Y10.', 'X10. Y90.', 'X140. Y10.', 'X140. Y90.'];
  const [p, q] = [spots(7), spots(6)];

  it('근거마다: 폴더 · 이름의 앞 낱말 · 머리글의 부품 번호 · 그 자리의 깊이. 근거가 없으면 짓지 않는다', async () => {
    const made = (n: (part: 1 | 2, op: string) => string, deep = 12, head: (part: 1 | 2) => string = () => ''): [Files, Files] => [
      { [n(1, 'OP10')]: program([[p, 5]], head(1)), [n(1, 'OP20')]: program([[holes, 12]], head(1)), [n(2, 'OP10')]: program([[q, 7]], head(2)), [n(2, 'OP20')]: program([[holes, deep]], head(2)) },
      { [n(1, 'ALL')]: program([[p, 5], [holes, 12]], head(1)), [n(2, 'ALL')]: program([[q, 7], [holes, deep]], head(2)) },
    ];
    const list = {
      폴더: await ask(...made((k, op) => `P${k}/${op}.nc`)),
      // 폴더 안의 폴더가 공정이면 그 위가 부품이다
      '공정마다의 폴더': await ask(...made((k, op) => `P${k}/${op}/main${op}${k}.nc`)),
      이름: await ask(...made((k, op) => `P${k}-${op}.nc`)),
      머리글: await ask(...made((k, op) => `${op}x${k * 7}.nc`, 12, (k) => `(PART NO 40${k})`)),
      깊이: await ask(...made((k, op) => `${op}x${k * 7}.nc`, 20)),
      없음: await ask(...made((k, op) => `${op}x${k * 7}.nc`)),
    };
    expect(list).toEqual({
      폴더: ['P1/OP10.nc + P1/OP20.nc = P1/ALL.nc', 'P2/OP10.nc + P2/OP20.nc = P2/ALL.nc'],
      '공정마다의 폴더': ['P1/OP10/mainOP101.nc + P1/OP20/mainOP201.nc = P1/ALL/mainALL1.nc', 'P2/OP10/mainOP102.nc + P2/OP20/mainOP202.nc = P2/ALL/mainALL2.nc'],
      이름: ['P1-OP10.nc + P1-OP20.nc = P1-ALL.nc', 'P2-OP10.nc + P2-OP20.nc = P2-ALL.nc'],
      머리글: ['OP10x7.nc + OP20x7.nc = ALLx7.nc', 'OP10x14.nc + OP20x14.nc = ALLx14.nc'].sort(),
      깊이: ['OP10x7.nc + OP20x7.nc = ALLx7.nc', 'OP10x14.nc + OP20x14.nc = ALLx14.nc'].sort(),
      // 고정 구멍 파일 둘은 어느 부품의 것인지 모르니 혼자 남는다
      없음: ['OP10x14.nc = ALLx14.nc', 'OP10x7.nc = ALLx7.nc'],
    });
  });

  it('부품 하나가 사라지고 하나가 생기면 고정 구멍만으로 다른 부품과 묶지 않는다', async () => {
    const old = { 'P1/OP10.nc': program([[p, 5]]), 'P1/OP20.nc': program([[holes, 12]]), 'P2/OP10.nc': program([[q, 7]]), 'P2/OP20.nc': program([[holes, 12]]) };
    const now = { 'P2/ALL.nc': program([[q, 7], [holes, 12]]), 'P3/A1.nc': program([[spots(5), 4]]), 'P3/A2.nc': program([[holes, 12]]) };
    // 남은 P1/OP20과 P3/A2는 글까지 같지만 두 부품의 다른 파일은 하나도 맞지 않는다: 583차에는 이름이 바뀐 것으로 보았고, 598차부터 짓지 않고 까닭을 적는다
    expect(await ask(old, now)).toEqual(['P2/OP10.nc + P2/OP20.nc = P2/ALL.nc']);
    // 두 폴더가 양쪽에 다 있는데 이름만 같은 것은 옮긴 것이 아니다. 내용까지 같아도 598차부터 짓지 않고 까닭을 적는다(다른 부품의 공정을 베낀 것일 수 있다)
    const [far, near] = [program([[spots(8), 3]]), program([[spots(8), 6]])];
    const both = (more: Files, x: Files): Files => ({ 'P1/OP10.nc': program([[p, 5]]), 'P2/OP10.nc': program([[q, 7]]), ...more, ...x });
    expect(await ask(both({ 'P1/OP30.nc': far }, {}), both({ 'P2/OP30.nc': near }, {}))).toEqual(['P1/OP10.nc = P1/OP10.nc', 'P2/OP10.nc = P2/OP10.nc']);
    expect(await ask(both({ 'P1/OP30.nc': far }, {}), both({ 'P2/OP30.nc': far }, {}))).toEqual(['P1/OP10.nc = P1/OP10.nc', 'P2/OP10.nc = P2/OP10.nc']);
  });

  it('무작위 폴더: 부품이 섞인 묶음이 없고, 앞뒤를 바꿔도 같다', async () => {
    const seen = { folders: 0, sets: 0, once: 0, right: 0, part: 0, missed: 0 };
    const mixed: string[] = [];
    const lost: string[] = [];
    const turned: string[] = [];
    for (let run = 0; run < 40; run++) {
      const round = run % 3 > 0;
      const [one, two]: [Files, Files] = [{}, {}];
      const home = new Map<string, number>();
      const want: string[] = [];
      // 그 부품에 고정 구멍이 많아야 한 번인 것: 어느 파일의 것인지 늘 가려진다
      const once: string[] = [];
      const naming = of(['폴더', '이름', '머리글'] as const);
      const fixed = spots(4, true);
      for (let k = 0; k < 3; k++) {
        const ops: Op[] = Array.from({ length: int(2, 5) }, (): Op => (roll() < 0.4 ? [fixed, 12] : [spots(int(4, 9), round), int(3, 25)]));
        const cut = (n: number): Op[][] => {
          const at = shuffle(ops.map((_, i) => i).slice(1)).slice(0, n - 1).sort((a, b) => a - b);
          return [0, ...at].map((x, i) => ops.slice(x, at[i] ?? ops.length));
        };
        // 답: 한 가공이라도 함께 든 파일끼리 이어지는 덩이(차례대로 나누었으므로 양쪽이 함께 끊긴 자리마다 갈린다)
        const cuts = [cut(int(1, ops.length)), cut(int(1, ops.length))] as const;
        const names = ([one, two] as const).map((files, s) =>
          cuts[s as 0 | 1].map((l, i, all) => {
            const n = naming === '폴더' ? `P${k}/${s ? 'B' : 'A'}${i}.nc` : naming === '이름' ? `P${k}-${s ? 'B' : 'A'}${i}.nc` : `${s ? 'B' : 'A'}${(k * 7 + 3) % 5}${i}${all.length}.nc`;
            files[n] = program(l, naming === '머리글' ? `(DWG NO A-${k}1)` : '');
            home.set(`${s}${n}`, k);
            return n;
          }),
        );
        const ends = cuts.map((c) => c.reduce<number[]>((l, x) => [...l, (l[l.length - 1] ?? 0) + x.length], []));
        const from = [0, 0];
        const list = ops.filter(([at]) => at === fixed).length > 1 ? want : once;
        for (const end of ends[0]!.filter((e) => ends[1]!.includes(e))) list.push(names.map((l, s) => l.slice(from[s], (from[s] = ends[s]!.indexOf(end) + 1)).join(' + ')).join(' = '));
      }
      const got = await ask(one, two);
      const back = (await ask(two, one)).map((t) => t.split(' = ').reverse().join(' = ')).sort();
      if (String(back) !== String(got)) turned.push(`${run}: ${got} ↔ ${back}`);
      for (const g of got) {
        const of2 = new Set(g.split(' = ').flatMap((t, s) => t.split(' + ').map((n) => home.get(`${s}${n}`))));
        if (of2.size > 1) mixed.push(`${run}: ${g}`);
        else seen[want.includes(g) || once.includes(g) ? 'right' : 'part']++;
      }
      seen.folders++;
      seen.sets += want.length;
      seen.once += once.length;
      lost.push(...once.filter((w) => !got.includes(w)).map((w) => `${run}: ${w}`));
      seen.missed += want.filter((w) => !got.includes(w)).length;
    }
    // 하나는 두 파일씩이 저마다 절반 넘게 같아 내용의 짝 둘로 남는다(586차의 규칙 — 내용으로 지은 짝은 풀지 않는다)
    expect({ mixed, turned, lost }).toEqual({ mixed: [], turned: [], lost: ['14: A002.nc + A012.nc = B002.nc + B012.nc'] });
    // 놓친 것은 모두 한 부품에서 고정 구멍을 두 번 넘게 도는 것(사본처럼 어느 것이 저쪽의 어느 것인지 모른다)
    // (598차: 이름이 다른 부품끼리 좌표 몇 개로 붙지 않아, 사본인 공정 하나만 빼고 이은 것이 둘 는다)
    expect(seen).toEqual({ folders: 40, sets: 94, once: 98, right: 140, part: 23, missed: 51 });
  });

  it('공정이나 면의 이름으로 나눈 폴더는 부품의 폴더가 아니다', async () => {
    const two = (n: (k: 1 | 2, op: 0 | 1) => string, all: (k: 1 | 2) => string): Promise<string[]> =>
      ask(
        { [n(1, 0)]: program([[p, 5]]), [n(1, 1)]: program([[holes, 12]]), [n(2, 0)]: program([[q, 7]]), [n(2, 1)]: program([[holes, 12]]) },
        { [all(1)]: program([[p, 5], [holes, 12]]), [all(2)]: program([[q, 7], [holes, 12]]) },
      );
    const split = [
      ['SIDE A', 'Side B'],
      ['TOP', 'BOTTOM'],
      ['OP-10', 'OP 20'],
      ['1차', '2차'],
      ['앞면', '뒷면'],
    ];
    const want = (k: number, d: readonly string[]): string => `${[`${d[0]}/P${k}-x.nc`, `${d[1]}/P${k}-y.nc`].sort().join(' + ')} = ALL/P${k}-z.nc`;
    const got = await Promise.all(split.map((d) => two((k, op) => `${d[op]}/P${k}-${'xy'[op]}.nc`, (k) => `ALL/P${k}-z.nc`)));
    expect(got.map((l) => l.map((t) => t.replace(/^(.*) = /, (_, a: string) => `${a.split(' + ').sort().join(' + ')} = `)))).toEqual(split.map((d) => [want(1, d), want(2, d)]));
  });
});
