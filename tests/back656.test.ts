/**
 * 656차: 도면의 숨은선이 어느 면의 것인가(src/back-lines.ts)와, 실선과 숨은선이 한 귀에서 만나거나 겹친 도면의 잇기(src/outline.ts). 답은 손으로 그린 도면에서 바로 안다.
 */
import { expect, it } from 'vitest';
import { backLines, sidesOf } from '../src/back-lines';
import { outlinesOf, type Outlines, type Run } from '../src/outline';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
type Pt = readonly [number, number];
const poly = (pts: readonly Pt[], dash?: Run['dash'], closed = true): Run => ({ layer: 'CUT', closed, single: false, segs: pts.slice(closed ? 0 : 1).map((b, k) => ((a) => ({ ax: a[0], ay: a[1], bx: b[0], by: b[1], bulge: 0 }))(closed ? pts[(k + pts.length - 1) % pts.length]! : pts[k]!)), ...(dash ? { dash } : {}) });
const rect = (x: number, y: number, w: number, h: number, dash?: Run['dash']): Run => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], dash);
/** 낱개의 선 넷 */
const sides = (r: Run): Run[] => r.segs.map((s) => ({ ...r, closed: false, single: true, segs: [s] }));
const read = (...l: Run[]): Outlines => run(outlinesOf(l, 0.01));
const back = (o: Outlines): unknown[] => run(backLines(o, 0.01)).map((b) => [b.no, b.why, b.at, b.isles.length, b.over]);
const PART = rect(0, 0, 100, 60);

it('부품의 귀에서 시작한 숨은선이 있어도 부품의 둘레를 잃지 않는다. 그 숨은선은 겹친 변이 빠진 것이라고 말한다', () => {
  const o = read(...sides(PART), ...sides(poly([[0, 0], [20, 20], [40, 0]], 'hidden', false)));
  expect([o.loops.map((l) => [l.area, l.dash]), o.open.map((l) => l.dash), back(o)]).toEqual([[[6000, undefined]], ['hidden'], [[2, 'touch', [1], 0, []]]]);
  // 실선만 셋이 모이면 전처럼 잇지 않는다
  expect(read(...sides(PART), ...sides(poly([[0, 0], [20, 20]], undefined, false))).loops).toEqual([]);
});
it('안팎은 같은 면의 선끼리만 센다: 앞 포켓 밑의 뒤 포켓은 섬이 아니고, 겹치면 알린다', () => {
  const o = read(PART, rect(10, 10, 50, 40), rect(20, 20, 20, 20, 'hidden'), rect(25, 25, 5, 5, 'hidden'), rect(70, 10, 20, 20, 'hidden'));
  expect(o.loops.map((l, k) => [l.dash ?? '', sidesOf(o.loops)[k]!.depth])).toEqual([['', 0], ['', 1], ['hidden', 1], ['hidden', 1], ['hidden', 2]]);
  expect(back(o)).toEqual([[3, null, [], 1, [2]], [4, null, [], 0, []], [5, null, [], 0, [2]]]);
  // 실선이 하나도 없는 도면의 숨은선은 뒷면이라는 뜻이 아니다
  expect(sidesOf(read(rect(0, 0, 100, 60, 'hidden'), rect(10, 10, 50, 40, 'hidden')).loops).map((q) => [q.depth, q.back])).toEqual([[0, false], [1, false]]);
});
it('앞면과 똑같이 겹친 것 · 실선과 이어진 것 · 닫히지 않은 것은 까닭을 준다', () => {
  const o = read(PART, rect(10, 10, 20, 20, 'hidden'), rect(10, 10, 20, 20), ...sides(rect(50, 10, 20, 20)).map((r, k) => (k ? r : { ...r, dash: 'hidden' as const })), poly([[80, 10], [90, 10], [90, 20]], 'hidden', false));
  // 똑같이 겹친 것은 어느 것을 먼저 그렸든 실선이다
  expect([o.loops.map((l) => l.dash), back(o)]).toEqual([[undefined, undefined, undefined], [[2, 'same', [], 0, []], [3, 'mix', [], 0, []], [4, 'open', [80, 10], 0, []]]]);
});
