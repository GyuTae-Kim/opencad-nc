// @vitest-environment jsdom
/**
 * 586차: 저장한 결과 CSV에서 고친 짝만 되살리기(src/app/fix-csv.ts readFixes, export-data.ts setCsv, compare-set.ts mended·mendPairs).
 * 무작위로 고친 짝을 다섯 언어의 표로 적고 다시 읽어, 처음부터 같은 고침을 한 것과 같은 짝인지 본다. 이름은 표를 깨뜨리기 쉬운 것(쉼표·따옴표·수식 글머리·이은 이름의 「 + 」·풀어쓴 한글).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const ui = vi.hoisted(() => ({ dict: {} as Record<string, string> }));
vi.mock('../../src/app/i18n', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../src/app/i18n')>()), uiText: (s: string) => ui.dict[s] ?? s }));

import { mended, mendPairs, type Fixes, type SetSide } from '../../src/app/compare-set';
import { setCsv } from '../../src/app/export-data';
import { MENDED, readFixes } from '../../src/app/fix-csv';

const LANGS = ['ko', 'en', 'de', 'ja', 'zh-CN'] as const;
const dict = (l: string): Record<string, string> => (l === 'ko' ? {} : (JSON.parse(readFileSync(`site/locales/${l}.json`, 'utf8')) as Record<string, string>));
const DICTS = Object.fromEntries(LANGS.map((l) => [l, dict(l)]));

let seed = 5862;
const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const int = (a: number, b: number): number => a + Math.floor(roll() * (b - a + 1));
const shuffle = <T>(l: readonly T[]): T[] => l.map((v) => [roll(), v] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
type Auto = Parameters<typeof mendPairs>[0];
const side = (names: readonly string[]): SetSide => ({ files: names.map((path) => ({ name: path.split('/').pop()!, path, arrayBuffer: async () => new ArrayBuffer(0) })), folder: ['f'] });
const utf8 = (t: string): Uint8Array => new TextEncoder().encode(t);
const NAMES = ['OP10.nc', 'OP20.nc', 'A/OP10.nc', 'A/OP20.nc', 'a, b.nc', 'x;y.nc', 'say "2".nc', '=1.nc', '-2.nc', "'q.nc", '@R/3.nc', 'L + R.nc', 'L.nc', '부품/앞.nc', '부품/뒤.nc', '治具.mpf', 'O1001', 'Größe.h'];
const auto = (a: SetSide, b: SetSide, pairs: [number, number][]): Auto => ({ pairs, a: a.files.flatMap((_, i) => (pairs.some((p) => p[0] === i) ? [] : [i])), b: b.files.flatMap((_, j) => (pairs.some((p) => p[1] === j) ? [] : [j])), renamed: [] });
/** 표로 적었다가 읽은 고침 */
const csvOf = (a: SetSide, b: SetSide, first: Auto, fix: Fixes, lang: string): string => {
  ui.dict = DICTS[lang]!;
  const now = mendPairs(first, a, b, fix);
  const rows = now.pairs.map(([i, j]) => ({ a: [a.files[i]!], b: [b.files[j]!], text: null, count: 0 }));
  return setCsv({ rows, only: [now.a.map((i) => a.files[i]!.path!), now.b.map((j) => b.files[j]!.path!)] }, lang, mended({ before: a, after: b, fix, pairs: now.pairs, many: now.many } as unknown as Parameters<typeof mended>[0]));
};
const keys = (a: SetSide, b: SetSide): [string[], string[]] => [a.files.map((f) => f.path!), b.files.map((f) => f.path!)];

describe('결과 CSV의 고친 짝', () => {
  it('상태 칸의 낱말은 사전의 것이고, 언어마다 서로 다르다', () => {
    expect(MENDED).toEqual(LANGS.map((l) => ['직접 이은 짝', '직접 끊은 짝'].map((w) => DICTS[l]![w] ?? w)));
    expect(new Set(MENDED.flat()).size).toBe(10);
    // 다른 상태 낱말과 섞이지 않는다
    for (const l of LANGS) for (const w of ['같음', '다름', '견주지 못함', '바꾸기 전에만', '바뀐 뒤에만', '상태']) expect(MENDED.flat() as string[]).not.toContain(DICTS[l]![w] ?? w);
  });

  it('무작위로 잇고 끊은 뒤 다섯 언어의 표로 적었다가 읽으면 짝이 처음과 같다', () => {
    const seen = { runs: 0, link: 0, cut: 0, chain: 0, none: 0 };
    for (let run = 0; run < 150; run++) {
      const [a, b] = [side(shuffle(NAMES).slice(0, int(3, 9))), side(shuffle(NAMES).slice(0, int(3, 9)))];
      const free = shuffle(b.files.map((_, j) => j));
      const first = auto(a, b, a.files.flatMap((_, i): [number, number][] => (free.length && roll() < 0.5 ? [[i, free.pop()!]] : [])));
      let fix: Fixes = { link: [], cut: [] };
      const [x, y] = keys(a, b);
      for (let n = int(0, 5); n; n--) {
        const now = mendPairs(first, a, b, fix);
        if (roll() < 0.6 && now.a.length && now.b.length) {
          const some = (l: readonly number[]): number[] => shuffle(l).slice(0, roll() < 0.5 ? 1 : int(1, 3));
          const k = [some(now.a).map((i) => x[i]!).join('\n'), some(now.b).map((j) => y[j]!).join('\n')] as [string, string];
          fix = { link: [...fix.link, k], cut: fix.cut.filter((c) => c.join() !== k.join()) };
          seen.link++;
          if (k.some((n) => n.includes('\n'))) seen.chain++;
        } else {
          const ties = [...now.pairs.map(([i, j]) => [[i], [j]]), ...(now.many ?? [])];
          if (!ties.length) continue;
          const t = ties[int(0, ties.length - 1)]!;
          const k = [t[0]!.map((i) => x[i]!).join('\n'), t[1]!.map((j) => y[j]!).join('\n')] as [string, string];
          fix = { link: fix.link.filter((c) => c.join() !== k.join()), cut: [...fix.cut, k] };
          seen.cut++;
        }
      }
      const lang = LANGS[run % 5]!;
      const text = csvOf(a, b, first, fix, lang);
      const got = readFixes(utf8(text), [x, y]);
      seen.runs++;
      if (!got) {
        // 고친 것이 없으면 전과 같은 표다
        seen.none++;
        expect([run, fix.link.length + fix.cut.length]).toEqual([run, 0]);
        continue;
      }
      // 「L + R.nc」와 「L.nc」가 함께 있어도 나누는 길은 하나다(「R.nc」가 없다). 적은 차례 그대로
      expect([run, lang, got.left], text).toEqual([run, lang, []]);
      expect([run, mendPairs(first, a, b, got)], text).toEqual([run, mendPairs(first, a, b, fix)]);
    }
    expect([seen.runs, seen.link > 100, seen.cut > 60, seen.chain > 40, seen.none > 5]).toEqual([150, true, true, true, true]);
  });

  const [a, b] = [side(['OP10.nc', 'OP20.nc', 'arm.nc', '=1.nc']), side(['P1.nc', 'P2.nc', 'P3.nc', 'arm.nc'])];
  const none = auto(a, b, [[2, 3]]);
  const FIX: Fixes = { link: [['OP10.nc\nOP20.nc', 'P1.nc\nP2.nc\nP3.nc']], cut: [['arm.nc', 'arm.nc']] };

  it('없어졌거나 이름이 바뀐 파일의 짝은 얹지 않고 이름을 돌려준다. 이름의 대소문자·한글 꼴만 다르면 그 파일이다', () => {
    const text = csvOf(a, b, none, FIX, 'ko');
    const to = (...l: string[]): string[] => l;
    const lost: [string, string] = ['OP10.nc + OP20.nc', 'P1.nc + P2.nc + P3.nc'];
    expect(readFixes(utf8(text), [to('OP10.nc', 'OP20.nc'), to('P1.nc', 'P2.nc', 'P3.nc', 'arm.nc')])).toEqual({ link: [...FIX.link], cut: [], left: [['arm.nc', 'arm.nc']] });
    expect(readFixes(utf8(text), [to('OP10.nc', 'OP21.nc', 'arm.nc'), to('P1.nc', 'P2.nc', 'P3.nc', 'arm.nc')])).toEqual({ link: [], cut: [...FIX.cut], left: [lost] });
    expect(readFixes(utf8(text), [to('op10.NC', 'OP20.nc', 'arm.nc'), to('P1.nc', 'P2.nc', 'P3.nc', 'ARM.nc')])).toEqual({ link: [['op10.NC\nOP20.nc', FIX.link[0]![1]]], cut: [['arm.nc', 'ARM.nc']], left: [] });
    // 같은 이름이 여럿이면(폴더를 모르는 파일) 어느 것인지 모른다
    expect(readFixes(utf8(text), [to('OP10.nc', 'OP20.nc', 'arm.nc', 'arm.nc\u00001'), to('P1.nc', 'P2.nc', 'P3.nc', 'arm.nc')])!.left).toEqual([['arm.nc', 'arm.nc']]);
    // 이은 이름을 나누는 길이 둘이면 어느 것인지 모른다
    expect(readFixes(utf8(text), [to('OP10.nc', 'OP20.nc', 'OP10.nc + OP20.nc', 'arm.nc'), to('P1.nc', 'P2.nc', 'P3.nc', 'arm.nc')])!.left).toEqual([lost]);
    // 앞뒤를 바꿔 골랐으면 뒤집는다. 이름이 같은 짝(arm.nc)은 뒤집지 않아도 맞지만 나머지를 「파일이 없음」으로 두지 않는다
    expect(readFixes(utf8(text), [to('P1.nc', 'P2.nc', 'P3.nc', 'arm.nc'), to('OP10.nc', 'OP20.nc', 'arm.nc')])).toEqual({ link: [[FIX.link[0]![1], FIX.link[0]![0]]], cut: [...FIX.cut], left: [] });
    expect(readFixes(utf8(text), [to('P1.nc', 'P2.nc', 'P3.nc'), to('OP10.nc', 'OP20.nc')])).toEqual({ link: [[FIX.link[0]![1], FIX.link[0]![0]]], cut: [], left: [['arm.nc', 'arm.nc']] });
  });

  it('표 계산 프로그램으로 다시 저장한 꼴도 읽는다: 탭·세미콜론, 따옴표 없음, UTF-16, 옛 부호화, LF·CR', () => {
    const names: [string[], string[]] = [a.files.map((f) => f.path!), b.files.map((f) => f.path!)];
    const text = csvOf(a, b, none, { ...FIX, link: [...FIX.link, ['=1.nc', 'P9.nc']] }, 'ko');
    const want = { link: [...FIX.link], cut: [...FIX.cut], left: [] };
    const bare = text.replaceAll('"', '').slice(1);
    expect(readFixes(utf8(text), names)).toEqual(want);
    for (const t of [bare, bare.replaceAll(',', ';'), bare.replaceAll(',', '\t'), bare.replaceAll('\r\n', '\n'), bare.replaceAll('\r\n', '\r'), bare.trimEnd()]) expect(readFixes(utf8(t), names)).toEqual(want);
    const wide = `\ufeff${bare.replaceAll(',', '\t')}`;
    expect(readFixes(new Uint8Array(Uint16Array.from(wide, (c) => c.charCodeAt(0)).buffer), names)).toEqual(want);
    // 독일어 표를 windows-1252로: 이름의 ö까지 맞는 부호화를 고른다
    const latin = csvOf(a, side(['Größe.h']), auto(a, side(['Größe.h']), []), { link: [['arm.nc', 'Größe.h']], cut: [] }, 'de').slice(1);
    expect(readFixes(Uint8Array.from(latin, (c) => c.charCodeAt(0)), [names[0], ['Größe.h']])).toEqual({ link: [['arm.nc', 'Größe.h']], cut: [], left: [] });
    // CP949 「직접 이은 짝」, Shift_JIS 「手動で対にしたもの」, GBK 「手动配对」
    const old = (word: number[]): Uint8Array => new Uint8Array([...utf8('OP10.nc,P1.nc,'), ...word, ...utf8(',,,\r\n')]);
    for (const w of [
      [0xc1, 0xf7, 0xc1, 0xa2, 0x20, 0xc0, 0xcc, 0xc0, 0xba, 0x20, 0xc2, 0xa6],
      [0x8e, 0xe8, 0x93, 0xae, 0x82, 0xc5, 0x91, 0xce, 0x82, 0xc9, 0x82, 0xb5, 0x82, 0xbd, 0x82, 0xe0, 0x82, 0xcc],
      [0xca, 0xd6, 0xb6, 0xaf, 0xc5, 0xe4, 0xb6, 0xd4],
    ])
      expect(readFixes(old(w), names)).toEqual({ link: [['OP10.nc', 'P1.nc']], cut: [], left: [] });
  });

  it('고친 짝이 적혀 있지 않은 파일은 null: 고치지 않은 결과, NC 프로그램, 낱말이 상태 칸 밖에만 있는 표', () => {
    const names: [string[], string[]] = [a.files.map((f) => f.path!), b.files.map((f) => f.path!)];
    const plain = csvOf(a, b, none, { link: [], cut: [] }, 'ko');
    expect(plain).toBe(csvOf(a, b, none, { link: [['nowhere.nc', 'P1.nc']], cut: [['nowhere.nc', 'P1.nc']] }, 'ko'));
    for (const t of [plain, '%\nO1\nG1 X1\nM30\n%', '"직접 이은 짝.nc",,"같음",0,,\r\n', '직접 이은 짝', '', '"직접 이은 짝']) expect(readFixes(utf8(t), names)).toBeNull();
  });
});
