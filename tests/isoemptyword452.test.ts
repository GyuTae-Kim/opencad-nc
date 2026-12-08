/**
 * 452차: Heidenhain DIN/ISO 옮기기의 나머지 「값만 빈 낱말」 셋(451차 남은 일).
 * 낱말 정규식은 값만 빈 낱말(`S`·`F`·`DL`·`DR`·`X`)을 값 ''로 읽어 `has` 검사를 지났다.
 * 옮긴 평문 글은 밖으로 나오지 않으므로 그림(이동 끝점)과 알림으로 센다.
 * - TOOL CALL의 빈 S·F·DL·DR과 G24·G25의 빈 F는 평문이 ` S`·` F` 꼴을 말없이 버려 알림이 없었다 — 451차 꼴로 옮기지 않고
 *   「…을 읽지 못해」 알림(그림 그대로).
 * - 이동 축의 빈 값(`X+`로 옮겨짐)과 G24·G25의 빈 R은 평문 길에서 이미 알림 — 가드.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { parseHeidenhain } from '../src/heidenhain';
import { moveEnd } from '../src/model';

const EMPTY = (w: string): string => `DIN/ISO 낱말 '${w}'의 값을 읽지 못해 무시함`;
const BAD = /^읽을 수 없는 블록 — /;
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const iso = (v: string[]): string =>
  [
    '%P G71 *',
    'N10 G00 G40 G90 X+0 Y+0 Z+5 *',
    ...v.map((s, i) => `N${20 + i} ${s} *`),
    'N80 G90 G01 X+10 F100 *',
    'N90 G90 *',
    'N99999999 %P G71 *',
  ].join('\n') + '\n';
const run = (v: string[]) => {
  const src = iso(v);
  const r = parseForView('v.h', new TextEncoder().encode(src), {});
  const p = parseHeidenhain(src);
  const ends: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) ends.push(Array.from(moveEnd(p.moves, i), (n) => Number(n.toFixed(6)) + 0));
  return { warns: texts(r.nc?.warnItems), ends };
};
type Run = ReturnType<typeof run>;
/** b에 없는 a의 알림 */
const extra = (a: Run, b: Run): string[] => a.warns.filter((w) => !b.warns.includes(w));
const finite = (a: Run): boolean => a.ends.every((e) => e.every(Number.isFinite));
/** 모서리(G24·G25)를 끼울 두 직선 */
const corner = (c: string[]): string[] => ['G01 X+5 Y+0 F100', ...c, 'G01 X+5 Y+5'];

describe('452차 DIN/ISO 값만 빈 TOOL CALL S·F·DL·DR, G24·G25 F — 옮기지 않고 알림(그림 그대로)', () => {
  it.each(['S', 'F', 'DL', 'DR'])('TOOL CALL의 값만 빈 %s(값 없음·부호만)는 그 낱말 없는 블록과 같은 그림에 알림 하나', (k) => {
    const b = run(['T1 G17', 'G01 X+3 F100']);
    for (const w of [k, `${k}+`]) {
      const a = run([`T1 G17 ${w}`, 'G01 X+3 F100']);
      expect(a.ends).toEqual(b.ends);
      expect(extra(a, b)).toEqual([EMPTY(k)]);
    }
  });

  it.each([24, 25])('G%i의 값만 빈 F는 F 없는 모서리와 같은 그림에 알림 하나', (n) => {
    const b = run(corner([`G${n} R1`]));
    for (const f of ['F', 'F+']) {
      const a = run(corner([`G${n} R1 ${f}`]));
      expect(a.ends).toEqual(b.ends);
      expect(extra(a, b)).toEqual([EMPTY('F')]);
    }
  });

  it('다 적은 TOOL CALL S·F·DL·DR와 G24·G25 F는 알림 0(가드)', () => {
    expect(extra(run(['T1 G17 S2000 F300 DL+0.1 DR-0.05']), run(['T1 G17']))).toEqual([]);
    for (const n of [24, 25]) expect(extra(run(corner([`G${n} R1 F150`])), run(corner([`G${n} R1`])))).toEqual([]);
  });
});

describe('452차 DIN/ISO 값만 빈 이동 축·G24·G25 R — 평문 길에서 이미 알림(가드)', () => {
  it('이동 축의 값만 빈 낱말(`X`·`Y+`·`IX`)은 `X+` 꼴로 옮겨져 그 블록을 빼고 「읽을 수 없는 블록」 하나', () => {
    const b = run([]);
    for (const s of ['G01 X Y+5 F100', 'G00 X+5 Y+', 'G91 G01 X F100', 'G02 X Y+5 R+5 F100']) {
      const a = run([s]);
      expect(finite(a)).toBe(true);
      expect(a.ends).toEqual(b.ends);
      const x = extra(a, b);
      expect(x).toHaveLength(1);
      expect(x[0]).toMatch(BAD);
    }
  });

  it('G24·G25의 값만 빈 R(`R`·`R+`)은 모서리 그대로에 평문 알림 하나', () => {
    const b = run(corner([]));
    for (const n of [24, 25])
      for (const r of ['R', 'R+']) {
        const a = run(corner([`G${n} ${r}`]));
        expect(a.ends).toEqual(b.ends);
        const x = extra(a, b);
        expect(x).toHaveLength(1);
        expect(x[0]).toMatch(/모서리 그대로 그림$/);
      }
  });
});
