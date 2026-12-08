/**
 * 456차: Siemens 빈 `CR=`(원호 반지름)·빈 `CHF=`(모따기)를 진짜 Siemens 해석기(parseSiemens)로 센다.
 * 453차 가드는 끝점은 parseSiemens, 알림은 앱 묶음의 auto 길(parseForView — 글로 방언을 판별해 해석기를 고름)에서 받아,
 * 「알림 하나 이상」이 끝점을 읽은 Siemens 해석기의 알림인지 정하지 않았다(454차 발견 — 456차가 받는 길을 parseSiemens로 바꿈).
 * 454차 꼴(403차 관례 — 값을 읽지 못한 블록은 알리고 건너뜀)대로 그림은 「그 낱말을 뺀 블록」이거나 「그 블록을 통째로 뺀 것」과
 * 같고, 알림이 같은 해석기에서 하나 이상이면 가드. 같은 모서리 꼴 `CHR=`와 부호만 적은 `CR=-`도 함께 센다.
 */
import { describe, expect, it } from 'vitest';
import { moveEnd } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

const round = (n: number): number => Number(n.toFixed(6)) + 0;
const sie = (v: string[]): string => ['G17 G90 G0 X0 Y0 Z5', ...v, 'G1 X30 F100', 'M30'].join('\n') + '\n';
const runS = (v: string[]) => {
  const p = parseSiemens(makeSource(sie(v)));
  const ends: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) ends.push(Array.from(moveEnd(p.moves, i), round));
  return {
    warns: (p.warningItems ?? []).map((w) => w.text),
    pic: { ends, tools: Array.from(p.moves.tool), planes: Array.from(p.arcs.plane), centers: Array.from(p.arcs.center, round) },
  };
};
type Run = ReturnType<typeof runS>;
/** b에 없는 a의 알림 */
const extra = (a: Run, b: Run): string[] => a.warns.filter((w) => !b.warns.includes(w));
const finite = (a: Run): boolean => a.pic.ends.every((e) => e.every(Number.isFinite)) && a.pic.centers.every(Number.isFinite);
const samePic = (a: Run, b: Run): boolean => JSON.stringify(a.pic) === JSON.stringify(b.pic);

/** [이름, 빈 값 낱말이 든 블록들, 그 낱말만 뺀 블록들, 그 블록을 통째로 뺀 블록들] */
const CASES: [string, string[], string[], string[]][] = [
  ['G2 CR=', ['G1 X10 F100', 'G2 X20 Y0 CR='], ['G1 X10 F100', 'G2 X20 Y0'], ['G1 X10 F100']],
  ['G3 CR=', ['G1 X10 F100', 'G3 X20 Y0 CR='], ['G1 X10 F100', 'G3 X20 Y0'], ['G1 X10 F100']],
  ['부호만 CR=-', ['G1 X10 F100', 'G2 X20 Y0 CR=-'], ['G1 X10 F100', 'G2 X20 Y0'], ['G1 X10 F100']],
  ['CHF=', ['G1 X10 CHF= F100', 'G1 Y10'], ['G1 X10 F100', 'G1 Y10'], ['G1 Y10']],
  ['CHR=', ['G1 X10 CHR= F100', 'G1 Y10'], ['G1 X10 F100', 'G1 Y10'], ['G1 Y10']],
];

describe('456차 Siemens 빈 CR=·CHF= — 진짜 해석기에서 말없이 그림을 바꾸지 않음(셈·가드)', () => {
  it.each(CASES)('Siemens 빈 %s는 낱말만 뺀 블록이나 블록을 뺀 것과 같은 그림에 알림 하나 이상', (_n, av, wordOut, blockOut) => {
    const a = runS(av);
    const w = runS(wordOut);
    expect(finite(a)).toBe(true);
    expect(samePic(a, w) || samePic(a, runS(blockOut))).toBe(true);
    expect(extra(a, w).length).toBeGreaterThan(0);
  });

  it('값을 적은 CR은 원호 하나를 그리고 알림을 더하지 않음(가드)', () => {
    const a = runS(['G1 X10 F100', 'G2 X20 Y0 CR=6']);
    expect(finite(a)).toBe(true);
    expect(a.pic.planes).toHaveLength(1);
    expect(extra(a, runS(['G1 X10 F100', 'G1 X20 Y0']))).toEqual([]);
  });

  it('값을 적은 CHF는 모서리를 바꾸고 알림을 더하지 않음(가드)', () => {
    const a = runS(['G1 X10 CHF=2 F100', 'G1 Y10']);
    const b = runS(['G1 X10 F100', 'G1 Y10']);
    expect(finite(a)).toBe(true);
    expect(samePic(a, b)).toBe(false);
    expect(extra(a, b)).toEqual([]);
  });
});
