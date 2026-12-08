/**
 * 454차: Siemens 「값만 빈 낱말」 셈·가드(453차 남은 일 (나)).
 * 453차가 본 `CR=`·`CHF=` 말고, 값을 적지 않은 축·원 중심·둥글기·이송 낱말(`X=`·값 없는 `Y`·`X=AC()`·`J=`·`RND=`·`F=`)이
 * 말없이 그림을 바꾸지 않는지 센다. Siemens 해석기의 관례(403차 — 값을 읽지 못한 블록은 「읽을 수 없는 블록」으로 알리고
 * 건너뜀)대로 그림은 「그 낱말을 뺀 블록」이거나 「그 블록을 통째로 뺀 것」과 같고 알림이 하나 이상이면 가드 — 그 밖의 셋째 그림·
 * 무한 값·알림 없음이 셈이다. 알림은 끝점과 같은 해석기(parseSiemens)에서 받는다(앱 묶음의 auto 길은 시험에서 Siemens 해석기를
 * 불러오지 않아 ISO로 읽는다).
 * (평문 Heidenhain 번호 없는 `TOOL CALL Z S…`의 축은 설명서 글에서 번호 없는 꼴의 근거를 찾지 못해 이번에 고르지 않음 — README 남은 일.)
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
  ['X=', ['G1 X10 F100', 'G1 X= Y10'], ['G1 X10 F100', 'G1 Y10'], ['G1 X10 F100']],
  ['값 없는 Y', ['G1 X10 F100', 'G1 X20 Y'], ['G1 X10 F100', 'G1 X20'], ['G1 X10 F100']],
  ['X=AC()', ['G1 X10 F100', 'G1 X=AC() Y10'], ['G1 X10 F100', 'G1 Y10'], ['G1 X10 F100']],
  ['원 중심 J=', ['G1 X10 F100', 'G2 X20 Y0 I5 J='], ['G1 X10 F100', 'G2 X20 Y0 I5'], ['G1 X10 F100']],
  ['RND=', ['G1 X10 RND= F100', 'G1 Y10'], ['G1 X10 F100', 'G1 Y10'], ['G1 Y10']],
  ['F=', ['G1 X10 F100', 'G1 Y10 F='], ['G1 X10 F100', 'G1 Y10'], ['G1 X10 F100']],
];

describe('454차 Siemens 값만 빈 낱말 — 말없이 그림을 바꾸지 않음(셈·가드)', () => {
  it.each(CASES)('Siemens 빈 %s는 낱말만 뺀 블록이나 블록을 뺀 것과 같은 그림에 알림 하나 이상', (_n, av, wordOut, blockOut) => {
    const a = runS(av);
    const w = runS(wordOut);
    expect(finite(a)).toBe(true);
    expect(samePic(a, w) || samePic(a, runS(blockOut))).toBe(true);
    expect(extra(a, w).length).toBeGreaterThan(0);
  });

  it('값을 적은 같은 낱말은 알림을 더하지 않음(가드)', () => {
    const a = runS(['G1 X10 RND=2 F100', 'G1 X20 Y10 F200']);
    const b = runS(['G1 X10 F100', 'G1 X20 Y10']);
    expect(finite(a)).toBe(true);
    expect(extra(a, b)).toEqual([]);
  });
});
