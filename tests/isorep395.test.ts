/**
 * 395차: Heidenhain DIN/ISO `L n,m`(= 평문 CALL LBL n REP m)의 반복 수 m을 읽지 못하면 말없이 빠지거나 앞 자릿수가 되던 것.
 * ISO 블록 낱말 정규식이 L 값 뒤 `,\d+`만 붙여 읽어 `L1,abc`·`L1,Q5`·`L1,`(값 빠짐)·`L1,-2`는 L 값에 쉼표가 없어
 * 부르기 블록 통째가 경고 없이 빠졌고(뒤쪽 표지 = 구간을 더 돌지 않음, 앞쪽 표지 = 한 번도 부르지 않음),
 * `L1,2.5`·`L1,1E400`은 앞 자릿수(2·1)만큼 반복했다.
 * 이제 쉼표 뒤 글을 그대로 `CALL LBL n REP m`으로 넘겨 394차 평문 꼴과 같이 수 글만 읽고, 그 밖은 반복하지 않되
 * 394차 해석 경고 「CALL LBL {0}: REP 값을 읽지 못해 반복하지 않음」 하나로 알린다(새 원문 0 — 같은 틀).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';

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
/** DIN/ISO 프로그램: %P G71 … N99999999 %P G71 */
const iso = (v: string[]) =>
  view(
    ['%P G71 *', ...['G90 G00 X+0 Y+0 Z+5', 'G01 Z-1 F100', ...v, 'G90 G00 Z+5'].map((s, i) => `N${(i + 1) * 10} ${s} *`), 'N99999999 %P G71 *'].join('\n') + '\n',
  );
/** 뒤쪽 표지(구간 반복): G98 L1과 L1,m 사이를 m번 더 돈다 */
const section = (call: string | null) => iso(['G98 L1', 'G91 G01 X+10', 'G90', ...(call === null ? [] : [call])]);
/** 앞쪽 표지(부프로그램): L2,m = 한 번 + m번 더 부른다 */
const sub = (call: string) => iso([call, 'G00 Z+5 M30', 'G98 L2', 'G91 G01 X+10', 'G90', 'G98 L0']);

/** 읽지 못하는 반복 수 — 고치기 전에는 모두 경고 0(앞 넷은 부르기가 빠지고, 뒤 둘은 앞 자릿수만큼 반복) */
const UNREAD = ['abc', 'Q5', '', '-2', '2.5', '1E400'];

describe('395차 읽지 못한 DIN/ISO L n,m 반복 수(Heidenhain ISO)', () => {
  it('뒤쪽 표지 구간 반복: 읽지 못한 반복 수 여섯은 반복하지 않되 해석 경고 하나 — 그림은 부르기 줄이 없는 것과 같다(고치기 전 여섯 모두 경고 0)', () => {
    const silent = UNREAD.filter((r) => !section(`L1,${r}`).warns.includes(msg('1')));
    expect(silent).toEqual([]);
    const clean = section(null);
    for (const r of UNREAD) {
      const b = section(`L1,${r}`);
      expect(b.warns, r).toEqual([...clean.warns, msg('1')]);
      expect(b.box, r).toEqual(clean.box);
    }
    expect(clean.box?.[3]).toBe(10);
  });

  it('앞쪽 표지 부프로그램: 읽지 못한 반복 수는 한 번만 부르되 해석 경고 하나(고치기 전 앞 넷은 한 번도 부르지 않음·경고 0)', () => {
    const once = sub('L2,0');
    expect(once.box?.[3]).toBe(10);
    for (const r of UNREAD) {
      const b = sub(`L2,${r}`);
      expect(b.warns, r).toEqual([...once.warns, msg('2')]);
      expect(b.box, r).toEqual(once.box);
    }
  });

  it('읽는 꼴(L1,2·L 1,2·L2,0·L2,2)은 앞 그대로(새 경고 0)', () => {
    const two = section('L1,2');
    expect(two.box?.[3]).toBe(30);
    expect(two.warns).not.toContain(msg('1'));
    expect(section('L 1,2')).toEqual(two);
    // 앞쪽 표지 L2,2 = 한 번 + 두 번 더(세 번 부름)
    const subTwo = sub('L2,2');
    expect(subTwo.box?.[3]).toBe(30);
    expect(subTwo.warns).not.toContain(msg('2'));
    // L1,0(뒤쪽 표지) = 반복 없는 CALL LBL 1 — 앞 그대로 「REP 없는 앞쪽 표지」 경고(새 경고 아님)
    expect(section('L1,0').warns).toContain('CALL LBL 1: REP 없는 앞쪽 표지(구간 반복 0번) — 아무것도 하지 않음');
    expect(section('L1,0').warns).not.toContain(msg('1'));
  });

  it('394차 경고 틀을 그대로 쓴다 — 네 사전에 이미 있다(새 열쇠 0)', () => {
    for (const l of LANGS) expect(dict(l)[KEY], l).toBeTruthy();
  });
});
