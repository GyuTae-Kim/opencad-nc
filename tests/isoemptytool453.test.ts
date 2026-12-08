/**
 * 453차: Heidenhain DIN/ISO 값만 빈 T(`T G18`·`T+ G19`)의 작업 평면(452차 남은 일).
 * 낱말 정규식은 값만 빈 T를 값 ''로 읽어 `has('T')` 갈래를 지나 `TOOL CALL  Y`(빈 칸 둘)로 옮겼다. 평문 TOOL CALL은
 * 셋째 낱말을 공구 번호, 넷째 낱말을 축으로 읽으므로 축 낱말이 공구 번호 자리로 당겨져 작업 평면이 바뀌지 않았다 —
 * 그 뒤 원호가 앞 평면에 그려짐. 451차 꼴로 빈 T 값은 옮기지 않고(공구 그대로) 그 블록의 평면만 옮기며 알림.
 * 그림은 원호 평면·중심·이동 끝점·이동마다 공구로 센다.
 * 452차 남은 일 둘(G54·CC·BLK FORM의 빈 축 값, Siemens `CR=`·`CHF=` 빈 값)은 셈 — 그림이 유한하고 알림이 하나 이상이면 가드.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { parseHeidenhain } from '../src/heidenhain';
import { moveEnd } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

const EMPTY = (w: string): string => `DIN/ISO 낱말 '${w}'의 값을 읽지 못해 무시함`;
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const round = (n: number): number => Number(n.toFixed(6)) + 0;
const iso = (v: string[]): string =>
  [
    '%P G71 *',
    'N10 G00 G40 G90 X+0 Y+0 Z+5 *',
    ...v.map((s, i) => `N${20 + i} ${s} *`),
    'N80 G90 G01 X+10 F100 *',
    'N90 G90 *',
    'N99999999 %P G71 *',
  ].join('\n') + '\n';
const sie = (v: string[]): string => ['G17 G90 G0 X0 Y0 Z5', ...v, 'G1 X30 F100', 'M30'].join('\n') + '\n';
const measure = (warns: string[], p: ReturnType<typeof parseHeidenhain>) => {
  const ends: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) ends.push(Array.from(moveEnd(p.moves, i), round));
  return {
    warns,
    ends,
    tools: Array.from(p.moves.tool),
    planes: Array.from(p.arcs.plane),
    centers: Array.from(p.arcs.center, round),
  };
};
const run = (v: string[]) => {
  const src = iso(v);
  return measure(texts(parseForView('v.h', new TextEncoder().encode(src), {}).nc?.warnItems), parseHeidenhain(src));
};
/**
 * 456차: Siemens 알림도 끝점과 같은 해석기(parseSiemens)에서 직접 받는다. 전에는 알림을 앱 묶음의 auto 길(parseForView — 글로
 * 방언을 판별해 해석기를 고름)에서 받아, 빈 CR·CHF 가드의 알림이 끝점을 읽은 해석기의 것인지 시험이 정하지 않았다.
 */
const runS = (v: string[]) => {
  const p = parseSiemens(makeSource(sie(v)));
  return measure(texts(p.warningItems), p);
};
type Run = ReturnType<typeof run>;
/** b에 없는 a의 알림 */
const extra = (a: Run, b: Run): string[] => a.warns.filter((w) => !b.warns.includes(w));
const finite = (a: Run): boolean => a.ends.every((e) => e.every(Number.isFinite)) && a.centers.every(Number.isFinite);
/** [평면 G, 앞 평면 G, 그 평면의 원호, 기대 평면 번호] */
const CASES: [number, number, string, number][] = [
  [17, 18, 'G02 X+10 Y+0 R+6 F100', 0],
  [18, 17, 'G02 X+10 Z+5 R+6 F100', 1],
  [19, 17, 'G02 Y+10 Z+5 R+6 F100', 2],
];

describe('453차 DIN/ISO 값만 빈 T — 공구는 그대로, 그 블록의 평면은 옮기고 알림', () => {
  it.each(CASES)('값만 빈 T(값 없음·부호만)의 G%i는 T1과 같은 원호 평면·중심·끝점·공구에 알림 하나', (g, prev, arc, plane) => {
    const b = run([`T1 G${prev}`, `T1 G${g}`, arc]);
    expect(b.planes).toEqual([plane]);
    for (const t of ['T', 'T+']) {
      const a = run([`T1 G${prev}`, `${t} G${g}`, arc]);
      expect(a.planes).toEqual(b.planes);
      expect(a.centers).toEqual(b.centers);
      expect(a.ends).toEqual(b.ends);
      expect(a.tools).toEqual(b.tools);
      expect(extra(a, b)).toEqual([EMPTY('T')]);
    }
  });

  it('앞 공구 없이 값만 빈 T G18도 평면 G18(원호 평면 1)에 알림', () => {
    const a = run(['T G18', 'G02 X+10 Z+5 R+6 F100']);
    expect(a.planes).toEqual([1]);
    expect(a.warns).toContain(EMPTY('T'));
  });

  it('값을 적은 T는 알림 0(가드)', () => {
    expect(run(['T1 G18', 'G02 X+10 Z+5 R+6 F100']).warns).not.toContain(EMPTY('T'));
  });
});

describe('452차 남은 일 둘 — 빈 값 낱말이 말없이 그림을 틀리게 하지 않음(셈·가드)', () => {
  it.each([
    ['G54 빈 X', ['G54 X Y+5', 'G01 X+3 F100'], ['G54 Y+5', 'G01 X+3 F100']],
    ['원 중심 빈 J', ['G02 X+10 Y+0 I+5 J F100'], ['G02 X+10 Y+0 I+5 F100']],
    ['BLK FORM 빈 Y', ['G30 G17 X+0 Y Z-20', 'G31 G90 X+100 Y+100 Z+0'], ['G30 G17 X+0 Z-20', 'G31 G90 X+100 Y+100 Z+0']],
  ])('DIN/ISO %s는 그림이 유한하고 알림 하나 이상', (_n, av, bv) => {
    const a = run(av);
    expect(finite(a)).toBe(true);
    expect(extra(a, run(bv)).length).toBeGreaterThan(0);
  });

  it.each([
    ['CR=', ['G1 X10 F100', 'G2 X20 Y0 CR='], ['G1 X10 F100', 'G2 X20 Y0']],
    ['CHF=', ['G1 X10 CHF= F100', 'G1 Y10'], ['G1 X10 F100', 'G1 Y10']],
  ])('Siemens 빈 %s는 그림이 유한하고 알림 하나 이상', (_n, av, bv) => {
    const a = runS(av);
    expect(finite(a)).toBe(true);
    expect(extra(a, runS(bv)).length).toBeGreaterThan(0);
  });
});
