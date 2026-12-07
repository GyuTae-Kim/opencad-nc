/**
 * 394차: Heidenhain 평문 `CALL LBL n REP m`의 반복 수를 읽지 못하면 말없이 0이 되던 것.
 * `callLbl()`이 반복 수를 `parseInt(v) || 0`으로 읽어 `REP abc`·`REP Q1`·`REP`(값 빠짐)·`REP -2`는 경고 없이 0
 * (뒤쪽 표지 = 구간을 더 돌지 않음, 앞쪽 표지 = 한 번만 부름), `REP 2.5`·`REP 1E400`은 앞 자릿수(2·1)만 반복했다.
 * 이제 392차 꼴로 「받지 않고 알린다」 — 반복 수가 수 글(설명서 꼴 `REP n`, 프로그램 화면 꼴 `REP n/n`)일 때만 읽고,
 * 그 밖은 반복하지 않되 해석 경고 하나. 지시문 grep(`Number(…) || 0`·`parseFloat(…) || 0`·`|| 0;`)의 파일 값 자리는 이 하나뿐이라
 * 해석기 파일에 그 꼴이 다시 생기지 않게 정적 셈으로 굳힌다.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { translate } from '../site/i18n.mjs';

const KEY = 'CALL LBL {0}: REP 값을 읽지 못해 반복하지 않음';
const msg = (name: string): string => KEY.replace('{0}', name);
const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const dict = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url), 'utf8'));
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const round = (v: number): number => Math.round(v * 1000) / 1000 + 0;

const view = (src: string) => {
  const r = parseForView('v.h', new TextEncoder().encode(src), {});
  const b = r.scene.bounds;
  return { warns: texts(r.nc?.warnItems), box: b ? [...b.min, ...b.max].map(round) : null };
};
const h = (v: string[]) =>
  view(['BEGIN PGM P MM', 'L X+0 Y+0 Z+5 FMAX', 'L Z-1 F100', ...v, 'L Z+5 FMAX', 'END PGM P MM'].map((s, i) => `${i} ${s}`).join('\n') + '\n');
/** 뒤쪽 표지(구간 반복): LBL 1과 CALL 사이를 REP번 더 돈다 */
const section = (rep: string | null) => h(['LBL 1', 'L IX+10', ...(rep === null ? [] : [`CALL LBL 1 ${rep}`.trim()])]);
/** 앞쪽 표지(부프로그램): REP번 더 부른다 */
const sub = (rep: string) => h([`CALL LBL 2 ${rep}`.trim(), 'L Z+5 FMAX M30', 'LBL 2', 'L IX+10', 'LBL 0']);

/** 읽지 못하는 반복 수 — 고치기 전에는 모두 경고 0(앞 넷은 0번, 뒤 둘은 앞 자릿수만큼 반복) */
const UNREAD = ['REP abc', 'REP Q1', 'REP', 'REPabc', 'REP -2', 'REP 2.5', 'REP 1E400'];

describe('394차 읽지 못한 CALL LBL 반복 수(Heidenhain 평문)', () => {
  it('뒤쪽 표지 구간 반복: 읽지 못한 반복 수 일곱은 반복하지 않되 해석 경고 하나 — 그림은 CALL 줄이 없는 것과 같다(고치기 전 일곱 모두 경고 0)', () => {
    const silent = UNREAD.filter((r) => !section(r).warns.includes(msg('1')));
    expect(silent).toEqual([]);
    const clean = section(null);
    for (const r of UNREAD) {
      const b = section(r);
      expect(b.warns, r).toEqual([...clean.warns, msg('1')]);
      expect(b.box, r).toEqual(clean.box);
    }
    expect(clean.box?.[3]).toBe(10);
  });

  it('앞쪽 표지 부프로그램: 읽지 못한 반복 수는 한 번만 부르되 해석 경고 하나(고치기 전 경고 0)', () => {
    const once = sub('');
    for (const r of UNREAD) {
      const b = sub(r);
      expect(b.warns, r).toEqual([...once.warns, msg('2')]);
      expect(b.box, r).toEqual(once.box);
    }
    expect(once.box?.[3]).toBe(10);
  });

  it('읽는 꼴(REP 2·REP2·REP2/2·REP 2/2)은 앞 그대로 두 번 더 돈다(새 경고 0)', () => {
    const two = section('REP 2');
    expect(two.box?.[3]).toBe(30);
    expect(two.warns).not.toContain(msg('1'));
    for (const r of ['REP2', 'REP2/2', 'REP 2/2']) expect(section(r), r).toEqual(two);
    // 앞쪽 표지 REP 2 = 한 번 + 두 번 더(세 번 부름)
    const subTwo = sub('REP 2');
    expect(subTwo.box?.[3]).toBe(30);
    expect(subTwo.warns).not.toContain(msg('2'));
    // REP 없는 앞쪽 표지는 앞 그대로 「REP 없는 앞쪽 표지」 경고(새 경고 아님)
    expect(section('').warns).toContain('CALL LBL 1: REP 없는 앞쪽 표지(구간 반복 0번) — 아무것도 하지 않음');
    expect(section('').warns).not.toContain(msg('1'));
  });

  it('새 경고는 네 사전에 있고 옮기면 한글이 남지 않는다(표지 이름은 그대로)', () => {
    for (const l of LANGS) expect(dict(l)[KEY], l).toBeTruthy();
    for (const l of LANGS) expect(translate(msg('7'), l), l).not.toMatch(/[가-힣]/);
    for (const l of LANGS) expect(translate(msg('7'), l), l).toContain('CALL LBL 7');
    expect(translate(msg('7'), 'en')).toBe('CALL LBL 7: could not read the REP value — not repeated');
  });
});

describe('394차 정적 가드 — 해석기 파일에 `… || 0`으로 파일 값을 읽는 꼴이 없다(지시문 grep 셈을 굳힘)', () => {
  it('src 바로 밑 .ts 파일에 `Number(…) || 0`·`parseFloat(…) || 0`·`parseInt(…) || 0` 꼴 0', () => {
    const dir = new URL('../src/', import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(files).toContain('heidenhain.ts');
    const hits = files.flatMap((f) =>
      readFileSync(new URL(f, dir), 'utf8')
        .split('\n')
        .map((s, i) => [`${f}:${i + 1}`, s] as const)
        .filter(([, s]) => /\b(?:Number|parseFloat|parseInt)\(.*\)\s*\|\|\s*0\b/.test(s))
        .map(([at]) => at),
    );
    expect(hits).toEqual([]);
  });
});
