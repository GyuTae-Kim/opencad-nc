/**
 * 598차: 판 번호가 붙은 부품 폴더와 기계 이름 폴더의 짝짓기(src/part-name.ts · pairing.ts pairContents · app/compare-set.ts pairSides).
 * 손으로 답을 적은 폴더와, 어느 파일에 어느 가공이 들었는지 아는 작은 무작위 폴더. 틀린 짝은 하나도 없어야 하고, 짓지 않은 짝은 까닭이 있어야 한다.
 * 큰 무작위(589벌 · 1,171벌)의 수는 README 598차에 있다. 까닭을 보이는 화면은 folder583.test.ts
 */
import { describe, expect, it } from 'vitest';
import { mendPairs, pairSides, whyText, type Fixes, type SetSide } from '../../src/app/compare-set';

let seed = 598;
const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const int = (a: number, b: number): number => a + Math.floor(roll() * (b - a + 1));
const of = <T>(l: readonly T[]): T => l[int(0, l.length - 1)]!;
const shuffle = <T>(l: readonly T[]): T[] => l.map((v) => [roll(), v] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

type Files = Record<string, string[]>;
const side = (files: Files): SetSide => ({
  files: Object.entries(files).map(([path, l]) => ({ name: path.split('/').pop()!, path, arrayBuffer: async () => new TextEncoder().encode(l.join('\n')).buffer as ArrayBuffer })),
  folder: ['x'],
});
const spots = (n: number): string[] => Array.from({ length: n }, () => `X${int(0, 9999) / 10} Y${int(0, 9999) / 10}`);
/** 공정 하나의 프로그램(head = 머리글의 주석) */
const nc = (at: readonly string[], head = ''): string[] => ['%', 'O1', ...(head ? [head] : []), 'G90 G54', 'T1 M6', 'G0 Z50.', ...at.map((p, i) => (i ? p : `G81 ${p} Z-9. R2. F200`)), 'G80', 'G0 Z50.', 'M30', '%'];
const mixed = (t: unknown): string => JSON.stringify(t);

interface Got {
  pairs: string[];
  /** 짓지 않은 파일마다의 까닭: 'why → 저쪽 파일' */
  doubt: Record<string, string>;
  left: string[];
}
async function ask(a: Files, b: Files, fix: Fixes = { link: [], cut: [] }): Promise<Got> {
  const s = [side(a), side(b)] as const;
  const r = mendPairs((await pairSides(...s, true, () => true))!, ...s, fix);
  const name = (k: 0 | 1, i: number): string => s[k].files[i]!.path!;
  return {
    pairs: [...r.pairs.map(([i, j]) => `${name(0, i)} = ${name(1, j)}`), ...(r.many ?? []).map((t) => t.map((l, k) => l.map((i) => name(k as 0 | 1, i)).join(' + ')).join(' = '))].sort(),
    doubt: Object.fromEntries(([0, 1] as const).flatMap((k) => [...(r.doubt?.[k] ?? [])].map(([i, d]) => [name(k, i), `${d.why} → ${d.to.map((j) => name(k ? 0 : 1, j)).join(' · ')}`]))),
    left: [...r.a.map((i) => name(0, i)), ...r.b.map((j) => name(1, j))],
  };
}
/** 그 폴더 아래로 */
const under = (dir: string, files: Files): Files => Object.fromEntries(Object.entries(files).map(([p, l]) => [`${dir}/${p}`, l]));

describe('598차 판 번호가 붙은 부품과 기계의 폴더', () => {
  const [a1, a2, b1, b2] = [spots(12), spots(9), spots(14), spots(8)];
  const old: Files = { 'P1/OP10.nc': nc(a1), 'P1/OP20.nc': nc(a2), 'P2/OP10.nc': nc(b1), 'P2/OP20.nc': nc(b2) };

  it('새 판의 폴더와 기계의 폴더로 옮긴 부품을 저마다의 공정끼리 짝짓는다(몇 줄을 고쳤어도)', async () => {
    const edit = (l: string[]): string[] => l.map((p, i) => (i % 4 === 1 ? spots(1)[0]! : p));
    const now: Files = { 'Weeke/P1_RevB/OP10.nc': nc(edit(a1)), 'Weeke/P1_RevB/OP20.nc': nc(a2), 'Homag/P2_RevC/OP10.nc': nc(b1), 'Homag/P2_RevC/OP20.nc': nc(edit(b2)) };
    const want = ['P1/OP10.nc = Weeke/P1_RevB/OP10.nc', 'P1/OP20.nc = Weeke/P1_RevB/OP20.nc', 'P2/OP10.nc = Homag/P2_RevC/OP10.nc', 'P2/OP20.nc = Homag/P2_RevC/OP20.nc'];
    expect(await ask(old, now)).toEqual({ pairs: want, doubt: {}, left: [] });
    expect((await ask(now, old)).pairs).toEqual(want.map((t) => t.split(' = ').reverse().join(' = ')).sort());
  });

  it('다른 부품을 베껴 고친 새 부품은 그 부품의 새 판이 아니다. 이름과 내용이 어긋난다고 적는다', async () => {
    // P1은 없어지고, P1의 1차를 베낀 P3이 새로 생겼다. P2는 그대로
    const got = await ask(old, { 'P2_RevB/OP10.nc': nc(b1), 'P2_RevB/OP20.nc': nc(b2), 'P3_RevA/OP10.nc': nc(a1), 'P3_RevA/OP20.nc': nc(spots(11)) });
    expect(got).toEqual({
      pairs: ['P2/OP10.nc = P2_RevB/OP10.nc', 'P2/OP20.nc = P2_RevB/OP20.nc'],
      doubt: { 'P1/OP10.nc': 'content → P3_RevA/OP10.nc', 'P3_RevA/OP10.nc': 'content → P1/OP10.nc' },
      left: ['P1/OP10.nc', 'P1/OP20.nc', 'P3_RevA/OP10.nc', 'P3_RevA/OP20.nc'],
    });
    // 두 파일이 다 옮겨 갔으면 이름을 바꾼 부품이다
    expect((await ask(old, { 'P2_RevB/OP10.nc': nc(b1), 'P2_RevB/OP20.nc': nc(b2), 'P3_RevA/OP10.nc': nc(a1), 'P3_RevA/OP20.nc': nc(a2) })).pairs).toContain('P1/OP20.nc = P3_RevA/OP20.nc');
  });

  it('이름은 맞는데 내용이 다르면 짓지 않고 까닭을 적는다: 다시 짠 공정 · 이름과 내용이 두 파일로 갈림 · 머리글의 번호가 다름', async () => {
    const got = await ask(old, { 'P1_RevB/OP10.nc': nc(spots(12)), 'P1_RevB/OP20.nc': nc(a2), 'P2_RevB/OP10.nc': nc(spots(10)), 'P2_RevB/OP20.nc': nc(spots(10)), 'P9/OP10.nc': nc(b1), 'P9/OP20.nc': nc(spots(6)) });
    expect(got).toEqual({
      pairs: ['P1/OP20.nc = P1_RevB/OP20.nc'],
      doubt: {
        'P1/OP10.nc': 'name → P1_RevB/OP10.nc',
        'P2/OP10.nc': 'split → P2_RevB/OP10.nc · P9/OP10.nc',
        'P2/OP20.nc': 'name → P2_RevB/OP20.nc',
        'P1_RevB/OP10.nc': 'name → P1/OP10.nc',
        'P2_RevB/OP10.nc': 'name → P2/OP10.nc',
        'P2_RevB/OP20.nc': 'name → P2/OP20.nc',
        'P9/OP10.nc': 'content → P2/OP10.nc',
      },
      left: ['P1/OP10.nc', 'P2/OP10.nc', 'P2/OP20.nc', 'P1_RevB/OP10.nc', 'P2_RevB/OP10.nc', 'P2_RevB/OP20.nc', 'P9/OP10.nc', 'P9/OP20.nc'],
    });
    const part = (no: string): string => `(PART NO ${no})`;
    const num = await ask({ 'P1/OP10.nc': nc(a1, part('A-1001')), 'P2/OP10.nc': nc(b1, part('A-1002')) }, { 'P1_RevB/OP10.nc': nc(a1, part('A-7005')), 'P2_RevB/OP10.nc': nc(b1, part('A-1002')) });
    expect([num.pairs, num.doubt['P1/OP10.nc']]).toEqual([['P2/OP10.nc = P2_RevB/OP10.nc'], 'number → P1_RevB/OP10.nc']);
  });

  it('파일 이름이 공정뿐이면 이름이 같아도 어느 부품의 것인지 모른다. 부품을 가리키는 이름이 하나씩이면 이름의 짝이다', async () => {
    const [u, w, z] = [nc(spots(20)), nc(spots(20)), nc(spots(9))];
    expect(await ask({ 'A/OP10.nc': u, 'z.nc': z }, { 'B/OP10.nc': w })).toEqual({ pairs: [], doubt: { 'A/OP10.nc': 'name → B/OP10.nc', 'B/OP10.nc': 'name → A/OP10.nc' }, left: ['A/OP10.nc', 'z.nc', 'B/OP10.nc'] });
    expect((await ask({ 'A/브라켓.nc': u, 'z.nc': z }, { 'B/브라켓.nc': w })).pairs).toEqual(['A/브라켓.nc = B/브라켓.nc']);
  });

  it('고친 짝: 이은 짝과 끊은 짝의 까닭은 없어지고, 갈린 까닭은 남은 하나로 줄고, 다른 폴더를 더해도 남는다', async () => {
    const now: Files = { 'P1_RevB/OP10.nc': nc(spots(12)), 'P1_RevB/OP20.nc': nc(a2), 'P2_RevB/OP10.nc': nc(spots(10)), 'P2_RevB/OP20.nc': nc(spots(10)), 'P9/OP10.nc': nc(b1), 'P9/OP20.nc': nc(spots(6)) };
    const fix: Fixes = { link: [['P1/OP10.nc', 'P1_RevB/OP10.nc'], ['P2/OP20.nc', 'P9/OP10.nc']], cut: [['P2/OP20.nc', 'P2_RevB/OP20.nc']] };
    const want = { 'P2/OP10.nc': 'name → P2_RevB/OP10.nc', 'P2_RevB/OP10.nc': 'name → P2/OP10.nc' };
    const got = await ask(old, now, fix);
    expect([got.pairs, got.doubt]).toEqual([['P1/OP10.nc = P1_RevB/OP10.nc', 'P1/OP20.nc = P1_RevB/OP20.nc', 'P2/OP20.nc = P9/OP10.nc'], want]);
    // 이름이 맞는 쪽이 짝을 찾으면 내용이 맞는 쪽만 남는다
    expect((await ask(old, now, { link: [['P1/OP10.nc', 'P2_RevB/OP10.nc']], cut: [] })).doubt['P2/OP10.nc']).toBe('content → P9/OP10.nc');
    // 폴더에 다른 부품이 더 들어도 고친 짝은 그대로다
    const more = await ask({ ...old, ...under('더', { 'P7/OP10.nc': nc(spots(9)) }) }, { ...now, 'P7_RevB/OP10.nc': nc(spots(9)) }, fix);
    expect(more.pairs.filter((t) => got.pairs.includes(t))).toEqual(got.pairs);
  });
});

describe('598차 까닭의 글', () => {
  it('갈래와 같은 좌표 줄의 몫마다 한 가지로 적는다(README의 표)', () => {
    const text = (...[why, to, shares]: [Parameters<typeof whyText>[0]['why'], number[], (number | null)[]]): string =>
      whyText({ why, to, shares }, (i) => [`‹${i}›`]).join('');
    expect([
      text('name', [0], [0.04]),
      text('name', [0], [0.329]),
      text('name', [0], [0.62]),
      text('near', [0], [0.55]),
      text('number', [0], [1]),
      text('split', [0, 1], [0.04, 0.914]),
      text('split', [0, 1], [0, null]),
      text('twin', [0, 1], [0.8, 0.78]),
      text('content', [0], [0.92]),
      text('content', [0], [null]),
      text('rival', [0], [0.92]),
      text('rival', [0], [null]),
      text('rival', [0], [0.43]),
    ]).toEqual([
      '이름은 맞지만 같은 좌표 줄이 거의 없음',
      '이름은 맞지만 좌표 줄이 32%만 같음',
      '이름은 맞지만 같은 좌표 줄이 다른 부품에도 있는 것뿐임',
      '이름은 맞지만 이미 짝지은 다른 파일과 더 비슷함',
      '이름은 맞지만 머리글의 부품 번호가 다름',
      '이름은 ‹0›에 맞지만 내용은 ‹1›에 더 가까움 · 좌표 줄 91% 같음',
      '이름은 ‹0›에 맞지만 내용은 ‹1›에 더 가까움 · 내용이 같음',
      '‹0›, ‹1› 가운데 어느 것인지 알 수 없음 · 좌표 줄 78% 같음',
      '좌표 줄은 92% 같지만 이름이 다른 부품임',
      '내용은 같지만 이름이 다른 부품임',
      '좌표 줄은 92% 같지만 그만큼 비슷한 파일이 또 있음',
      '내용은 같지만 그만큼 비슷한 파일이 또 있음',
      '좌표 줄이 43%만 같음',
    ]);
  });
});

/** 무작위 폴더 쌍 하나. truth = 같은 부품의 같은 공정(앞 → 뒤), fresh = 그 가운데 처음부터 다시 짠 것(앞) */
function shop(): { one: Files; two: Files; truth: Map<string, string>; fresh: Set<string>; mark: string; place: string } {
  const mark = of(['없음', '앞', '가운데', '뒤', '글자', '괄호', '최종']);
  const place = of(['없음', '위', '아래', '모르는 이름']);
  const names = shuffle(['P1', 'P11', 'P1A', 'P2', 'P21', 'P3']).slice(0, int(2, 4));
  const revised = (n: string, r: string): string => ({ 없음: n, 앞: `${r}_${n}`, 가운데: `JOB7_${r}_${n}`, 뒤: `${n}_Rev${r}`, 글자: n === 'P1A' ? n : `${n}${r}`, 괄호: r === 'B' ? n : `${n} (2)`, 최종: r === 'B' ? n : `${n}_최종` })[mark]!;
  const machines = place === '모르는 이름' ? ['북쪽', '남쪽'] : ['Weeke', 'VMC1'];
  const fixture = spots(5);
  const jobs = names.map((name) => ({ name, m: int(0, 1), ops: Array.from({ length: int(1, 3) }, () => (roll() < 0.25 ? fixture : spots(int(6, 14)))) }));
  const path = (j: { name: string; m: number }, r: string, k: number, machine: boolean): string => {
    const dir = revised(j.name, r);
    const file = `OP${(k + 1) * 10}.nc`;
    if (!machine || place === '없음') return `${dir}/${file}`;
    return place === '아래' ? `${dir}/${machines[j.m]}/${file}` : `${machines[j.m]}/${dir}/${file}`;
  };
  const [one, two, truth]: [Files, Files, Map<string, string>] = [{}, {}, new Map()];
  const fresh = new Set<string>();
  const gone = roll() < 0.3 ? 0 : -1;
  const where = roll() < 0.5;
  jobs.forEach((j, q) =>
    j.ops.forEach((at, k) => {
      one[path(j, 'B', k, where)] = nc(at);
      if (q === gone) return;
      const anew = roll() < 0.1;
      if (anew) fresh.add(path(j, 'B', k, where));
      const now = anew ? spots(int(6, 14)) : roll() < 0.4 ? at.map((p) => (roll() < 0.2 ? spots(1)[0]! : p)) : at;
      two[path(j, 'C', k, true)] = nc(now);
      truth.set(path(j, 'B', k, where), path(j, 'C', k, true));
    }),
  );
  // 새 부품: 남아 있는 부품의 한 공정을 베껴 고친 것(없어진 부품을 베낀 것은 이름을 바꾼 것과 가려지지 않는다)
  if (roll() < 0.4) {
    const from = of(jobs.slice(gone + 1));
    const j = { name: 'P5', m: from.m };
    from.ops.forEach((at, k) => (two[path(j, 'B', k, true)] = nc(k ? spots(9) : at.map((p) => (roll() < 0.3 ? spots(1)[0]! : p)))));
  }
  const mix = (f: Files): Files => Object.fromEntries(shuffle(Object.entries(f)));
  return { one: mix(one), two: mix(two), truth, fresh, mark, place };
}

describe('598차 무작위 폴더', () => {
  it('틀린 짝이 없고, 앞뒤를 바꿔도 같으며, 짓지 않은 참짝에는 까닭이 있다', async () => {
    const [wrong, turned, silent]: string[][] = [[], [], []];
    // anew = 처음부터 다시 짜 같은 줄이 없고 이름으로도 가릴 수 없는 것(P1과 P1A가 다 부품일 때의 P1B): 짝이 없는 파일로만 남는다
    const seen = { folders: 0, right: 0, unsure: 0, anew: 0 };
    const kinds = new Set<string>();
    for (let run = 0; run < 60; run++) {
      const { one, two, truth, fresh, mark, place } = shop();
      const got = await ask(one, two);
      const back = await ask(two, one);
      if (mixed(back.pairs.map((t) => t.split(' = ').reverse().join(' = ')).sort()) !== mixed(got.pairs)) turned!.push(`${run}: ${got.pairs} ↔ ${back.pairs}`);
      const has = new Map(got.pairs.map((t) => t.split(' = ') as [string, string]));
      for (const [a, b] of has) if (truth.get(a) !== b) wrong!.push(`${run} ${mark}·${place}: ${a} = ${b}`);
      for (const [a, b] of truth) {
        if (has.get(a) === b) seen.right++;
        else if (got.doubt[a] ?? got.doubt[b]) seen.unsure++;
        else if (fresh.has(a)) seen.anew++;
        else silent!.push(`${run} ${mark}·${place}: ${a} = ${b}`);
      }
      seen.folders++;
      kinds.add(mark).add(place);
    }
    expect({ wrong, turned, silent }).toEqual({ wrong: [], turned: [], silent: [] });
    expect([seen, kinds.size]).toEqual([{ folders: 60, right: 278, unsure: 56, anew: 1 }, 10]);
  });
});

// 난수의 차례를 바꾸지 않게 무작위 폴더 뒤에 둔다
describe('598차 검토: 공정이나 판 번호처럼 생긴 이름의 부품', () => {
  it('이름과 내용으로 가린다. 한쪽에 판이 둘이면 고르지 않고 까닭을 적는다', async () => {
    // 두 부품의 같은 공정은 줄 하나만 다르고, 새 판에서는 서로 상대 부품의 그 줄 쪽으로 고쳤다
    const base = spots(12);
    const like = (p: string): string[] => [...base.slice(0, 11), p];
    const wrong: string[] = [];
    for (const [p, q] of [['Top', 'Bottom'], ['Ring-R10', 'Ring-R12'], ['101', '102'], ['A-101', 'B-101'], ['두산-1234', '화천-1234']]) {
      const got = await ask({ [`${p}/OP10.nc`]: nc(like('X1. Y1.')), [`${q}/OP10.nc`]: nc(like('X2. Y2.')) }, { [`${p}_RevB/OP10.nc`]: nc(like('X2. Y2.')), [`${q}_RevB/OP10.nc`]: nc(like('X1. Y1.')) });
      if (got.pairs.some((t) => t.split('/')[0] !== t.split(' = ')[1]!.split('_RevB')[0]) || got.left.length !== 4 - got.pairs.length * 2) wrong.push(mixed(got));
      if (!got.pairs.length && Object.keys(got.doubt).length < 4) wrong.push(mixed(got));
    }
    expect(wrong).toEqual([]);
    const two = await ask({ 'P1_v1/OP10.nc': nc(like('X1. Y1.')), 'P1_v2/OP10.nc': nc(like('X2. Y2.')) }, { 'P1_v3/OP10.nc': nc(like('X3. Y3.')) });
    expect([two.pairs, Object.keys(two.doubt).includes('P1_v3/OP10.nc')]).toEqual([[], true]);
  });
});
