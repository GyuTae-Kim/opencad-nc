/**
 * 655차: 봉을 선반에 물린 채 하나씩 잘라 떨굴 때의 수(src/buy.ts hold)와, 선반 프로그램이 잘라 떨구는 부품 하나를 읽는 것(src/bar-work.ts). 답은 손셈이다.
 * 표에서 지은 무작위 주문과 프로그램을 봉을 처음부터 하나씩 잘라 본 것과 견준 것은 README 655차 문단에 있다.
 */
import { expect, it } from 'vitest';
import { askOf, type PartValues, type SawValues } from '../src/app/buy-doc';
import { parseForView } from '../src/app/payload';
import { spanOf } from '../src/app/span';
import { buyOf, volumeOf, type Buy } from '../src/buy';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
/** 지름 30, 길이 43, 앞면의 살 1, 절단 폭 3 → 한 개에 47. 물려 남는 길이 60 */
const PART: PartValues = { shape: 'round', basis: 'part', size: [30, 43], side: null, top: 1, bottom: null, hold: 25, grain: null, count: 50, spare: null, way: 'bar', cut: 3, rest: 60 };
const SAW: SawValues = { kerf: 9, end: 8, edge: 7, keep: null };
const rod = (length: number, price: number | null = null) => ({ name: '', shape: 'round' as const, size: [30], length, price, by: 'piece' as const });
const buy = (lengths: number[], part: Partial<PartValues> = {}, saw: Partial<SawValues> = {}): Buy => run(buyOf(askOf({ ...PART, ...part }, { ...SAW, ...saw }, lengths.map((l, k) => rod(l, 100 + k)), [], null, volumeOf)!.ask));

it('봉 하나에서: 마지막 부품에도 절단 폭이 들고, 척에 물려 남는 길이를 뺀다. 톱날 폭 · 못 쓰는 끝 · 토막마다 물리는 몫은 쓰지 않는다', () => {
  // 60 + 20 × 47 = 1000에서 꼭 20개. 0.01 모자라면 19개다. 톱으로 자를 때처럼 마지막 폭을 빼 주면 997에서도 20개라고 하게 된다
  expect(buy([1000, 999.99, 997, 107, 106.9]).shop.map((f) => f.n)).toEqual([20, 19, 19, 1, 0]);
  expect(buy([106]).shop[0]!.lack).toEqual({ what: 'length', by: 1 });
  // 뒷면에 1을 남기면 한 개에 48
  expect(buy([1020, 1019], { bottom: 1 }).shop.map((f) => f.n)).toEqual([20, 19]);
});
it('남는 것은 척에 물렸던 데까지 한 덩어리다. 물리고도 하나를 더 낼 수 있어야 남긴다', () => {
  const uses = (b: Buy): (number | boolean)[][] => b.best!.uses.map((u) => [u.bars, u.cut, Number(u.left!.length.toFixed(6)), u.kept]);
  // 1000에서 20개씩 둘과 10개: 남는 것 60 · 60 · 530
  expect(uses(buy([1000]))).toEqual([[2, 20, 60, false], [1, 10, 530, true]]);
  expect(uses(buy([1000], { count: 59 }))).toEqual([[2, 20, 60, false], [1, 19, 107, true]]);
  expect(uses(buy([1000], { count: 40 }, { keep: 50 }))).toEqual([[2, 20, 60, true]]);
});
it('판에서는 나지 않고, 절단 폭이나 물려 남는 길이가 비면 셈하지 않는다. 네모난 부품에는 쓰지 않는다', () => {
  const sheet = { name: '', shape: 'sheet' as const, size: [60, 1000], length: 2000, price: 1, by: 'piece' as const };
  const ask = askOf(PART, SAW, [sheet], [], null, volumeOf)!.ask;
  expect(run(buyOf(ask)).shop[0]).toMatchObject({ n: 0, lack: { what: 'chuck' } });
  expect([askOf({ ...PART, rest: null }, SAW, [rod(1000)], [], null, volumeOf), askOf({ ...PART, cut: null }, SAW, [rod(1000)], [], null, volumeOf)]).toEqual([null, null]);
  expect(askOf({ ...PART, shape: 'box', size: [10, 20, 30] }, SAW, [rod(1000)], [], null, volumeOf)!.ask).toMatchObject({ kerf: 9, grain: null });
});

const turned = (body: string, o: object = {}) => spanOf(parseForView('a.nc', new TextEncoder().encode(`G21 G18 G40 G99\nT0101 (OD TURN R0.)\nG97 S800 M3\n${body}M30\n`), { dialect: 'fanuc', lathe: true, ...o } as never).nc!)!;
const FACE = 'G0 X34. Z2.\nG0 Z0.\nG1 X-1.6 F0.1\nG0 Z2.\nX34.\n';
const OD = 'G0 X28. Z2.\nG1 Z-30. F0.2\nX34.\nG0 Z2.\n';
const OFF = 'T0505 (CUT OFF W=3)\nG0 X34. Z-46.\nG1 X0. F0.05\nG0 X40.\n';
it('선반 프로그램에서 잘라 떨구는 부품 하나를 읽는다: 다 깎은 앞면에서 날의 앞쪽 귀까지', () => {
  // 척 쪽 귀가 Z-46이고 폭이 3이라 뒷면은 Z-43이다
  expect(turned(FACE + OD + OFF).bar).toEqual({ line: 14, tool: 5, cut: 3, length: 43, front: null, outer: null, inner: 0 });
  // 소재를 알면 봉의 지름과 앞면에서 깎는 살까지. 파일이 적은 소재의 크기도 준다
  const known = turned(FACE + OD + OFF, { stock: { min: [-15, -15, -79], max: [15, 15, 1] } });
  expect([known.bar, known.stock]).toEqual([expect.objectContaining({ length: 43, front: 1, outer: 30 }), [30, 80]]);
  // 12의 구멍이 지나면 지름 11까지만 들어가도 잘린 것이다
  expect(turned(`${FACE.replace('X-1.6', 'X10.')}T0303 (DRILL_12)\nG0 X0. Z2.\nG1 Z-50. F0.1\nG0 Z2.\n${OFF.replace('X0.', 'X11.')}`).bar).toMatchObject({ cut: 3, length: 43 });
});
it('모르는 것은 말하지 않는다: 날의 폭 · 앞면 · 여러 개를 자르는 글 · 잘라 떨구지 않는 글', () => {
  expect(turned(FACE + OD + OFF.replace(' W=3', '')).bar).toMatchObject({ cut: null, length: null });
  expect(turned(OD + OFF).bar).toMatchObject({ cut: 3, length: null });
  const second = (FACE + OD + OFF).replace(/Z(-?\d+)\./g, (_, z: string) => `Z${Number(z) - 47}.`);
  expect([turned(`${FACE}${OD}${OFF}T0101\n${second}`).bar, turned(FACE + OD).bar, turned(FACE + OD + OFF.replace('X0.', 'X20.')).bar]).toEqual(['many', null, null]);
});
