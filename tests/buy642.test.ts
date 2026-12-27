/**
 * 642차: 소재 고르기의 셈(src/buy.ts)과 넣은 값 · 붙여 넣은 표(src/app/buy-doc.ts) · 프로그램이 깎는 범위(src/app/span.ts). 답은 모두 손셈이다.
 * 무작위 주문을 하나씩 잘라 보고 모든 섞음을 대어 본 것과 견준 것은 README 642차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { pastedRows, pieceOf, plainNumber, priceOf, type PartValues } from '../src/app/buy-doc';
import { parseForView } from '../src/app/payload';
import { spanOf, tightOf } from '../src/app/span';
import { buyOf, cover, fitOf, Nester, smallest, volumeOf, type Bar, type BuyAsk } from '../src/buy';

const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const round = (d: number, length: number): Bar => ({ shape: 'round', size: [d], length });
const RULES = { grain: null, kerf: 3, end: 0, edge: 0 };
const fit = (bar: Bar, size: number[], o: object = {}) => run(fitOf(bar, { ...RULES, piece: { shape: size.length === 3 ? 'box' : 'round', size }, ...o }));
const ASK: BuyAsk = { ...RULES, piece: { shape: 'round', size: [50, 97] }, count: 10, shop: [], have: [], keep: null };

describe('하나에서 몇 토막', () => {
  it('토막 사이마다 톱날 하나, 마지막 뒤에는 없다. 봉의 끝을 먼저 뺀다', () => {
    // 10 × 97 + 9 × 3 = 997. 1 mm만 짧아도 9개, 톱날을 뒤에도 세면 9개라고 하게 된다
    expect([997, 996, 1000].map((l) => fit(round(50, l), [50, 97]).n)).toEqual([10, 9, 10]);
    expect([fit(round(50, 1001), [50, 97], { end: 5 }).n, fit(round(50, 1002), [50, 97], { end: 5 }).n]).toEqual([9, 10]);
    // 12 ft 봉에서 5.875 inch + 톱날 0.125 = 6 inch: (144 + 0.125) ÷ 6 = 24. 셈의 끝수에 흔들리지 않는다
    expect(fit(round(25.4, 144 * 25.4), [25.4, 5.875 * 25.4], { kerf: 0.125 * 25.4 }).n).toBe(24);
  });
  it('들어가는 단면: 네모의 대각선, 육각의 맞변, 비스듬히 돌린 육각. 모자라면 얼마인지', () => {
    // 30 × 40의 대각선 50
    expect([fit(round(50, 100), [30, 40, 90]).n, fit(round(49.9, 100), [30, 40, 90]).lack]).toEqual([1, { what: 'cross', by: expect.closeTo(0.1, 6) }]);
    // 눕히면 100 mm 봉에도 들어가지만 길이 쪽으로 30을 놓아야 한다: 40 × 90의 대각선 98.5
    expect(fit(round(98.5, 40), [30, 40, 90])).toMatchObject({ n: 1, axis: 0, len: 30 });
    const s = smallest({ shape: 'box', size: [30, 40, 90] }, null);
    expect([s.round, s.sheet]).toEqual([[50, 90], 30]);
    // 맞변 20의 육각은 귀 너비 23.094: 15도 돌리면 22.31 × 22.31 각재에도 들어간다
    const hex = (w: number, h: number) => run(fitOf({ shape: 'flat', size: [w, h], length: 50 }, { ...RULES, grain: 0, piece: { shape: 'hex', size: [20, 50] } })).n;
    expect([hex(22.31, 22.31), hex(22.3, 22.3), hex(20, 23.1), hex(20, 23)]).toEqual([1, 0, 1, 0]);
  });
  it('판: 돌려 놓으면 더 나오고, 결을 정하면 돌리지 않는다. 배치는 톱날만큼 떨어지고 끝에서 끝까지 잘린다', () => {
    const plate: Bar = { shape: 'sheet', size: [10, 70], length: 100 };
    const free = fit(plate, [40, 30, 10], { kerf: 0 });
    // 70 × 100에 30 × 40: 세워서 2 × 2에 눕혀서 하나씩 더. 넓이로는 5.8
    expect([free.n, free.sure, fit(plate, [40, 30, 10], { kerf: 0, grain: 0 }).n, fit(plate, [40, 30, 10], { kerf: 0, grain: 1 }).n]).toEqual([5, true, 4, 3]);
    expect(free.nest!.blocks.reduce((n, b) => n + b.nx * b.ny, 0)).toBe(5);
    expect([fit(plate, [40, 30, 11]).lack, fit(plate, [40, 30, 10], { edge: 21 }).lack]).toEqual([{ what: 'thick', by: 1 }, { what: 'plane', by: null }]);
    // 자리가 너무 많으면 모두 대지 않고, 위 한계보다 적으면 가장 많다고 하지 않는다
    const wide = new Nester(601, 900, 11, 17, true, 2);
    const n = run(wide.solve());
    expect([n <= wide.most, wide.sure === (n === wide.most), run(wide.whole()).blocks.reduce((v, b) => v + b.nx * b.ny, 0)]).toEqual([true, true, n]);
  });
});

describe('무엇을 몇 개', () => {
  it('하나에 가장 싼 봉만 사지 않고 섞는다. 가진 토막을 먼저 쓰고, 한 봉에만 토막을 남긴다', () => {
    // 1 m 봉 10토막에 100, 3 m 봉 30토막에 240: 31개면 3 m 하나와 짧은 것(1토막에 15)이 가장 싸다
    const shop = [{ bar: round(50, 1000), price: 100 }, { bar: round(50, 3000), price: 240 }, { bar: round(50, 100), price: 15 }];
    const got = run(buyOf({ ...ASK, count: 31, shop }));
    expect([got.best!.buy, got.best!.price, got.alone.map((x) => x!.price)]).toEqual([[0, 1, 1], 255, [400, 480, 465]]);
    // 가진 210 mm(2토막) 둘과 90 mm(0토막): 27개만 더 산다. 3 m 봉에서 27토막을 자르고 300이 남는다
    const own = run(buyOf({ ...ASK, count: 31, shop, have: [{ bar: round(50, 210), count: 2 }, { bar: round(50, 90), count: 5 }] }));
    expect([own.own, own.best!.buy, own.best!.uses.map((x) => [x.of, x.i, x.bars, x.cut, x.left?.length ?? 0, x.kept])]).toEqual([4, [0, 1, 0], [['have', 0, 2, 2, 10, false], ['shop', 1, 1, 27, 300, true]]]);
    // 가진 것으로 되면 부피를 적게 쓰는 것부터, 있는 수까지만
    const enough = run(buyOf({ ...ASK, count: 3, have: [{ bar: round(50, 3000), count: 1 }, { bar: round(50, 210), count: 2 }] }));
    expect([enough.best!.price, enough.best!.uses.map((x) => [x.i, x.bars, x.cut])]).toEqual([0, [[1, 1, 2], [1, 1, 1]]]);
    expect(run(buyOf({ ...ASK, count: 5, have: [{ bar: round(50, 210), count: 2 }] })).best).toBeNull();
  });
  it('값을 모르는 것은 0원으로 보지 않고 섞음에서 뺀다. 모두 모르면 부피로 고른다. 부피의 합이 맞는다', () => {
    const [a, b] = [round(50, 1000), round(60, 1000)];
    const some = run(buyOf({ ...ASK, shop: [{ bar: a, price: null }, { bar: b, price: 90 }] }));
    const none = run(buyOf({ ...ASK, shop: [{ bar: b, price: null }, { bar: a, price: null }] }));
    expect([some.byPrice, some.best!.buy, some.alone[0]!.price, none.byPrice, none.best!.buy, none.best!.price]).toEqual([true, [0, 1], null, false, [0, 1], null]);
    const { used, kept, waste } = none.best!;
    expect([used, kept, waste / used]).toEqual([volumeOf(a), 0, expect.closeTo(0.03, 9)]);
  });
  it('많은 개수도 줄이지 않은 표와 같고, 너무 크면 모두 대지 않았다고 한다', () => {
    // 7개에 10, 3개에 5: 100만 개 = 7개짜리 142 857(999 999개)과 3개짜리 하나
    expect(run(cover([{ n: 7, price: 10, volume: 1 }, { n: 3, price: 5, volume: 1 }], 1_000_000))).toMatchObject({ counts: [142_857, 1], sure: true });
    const many = Array.from({ length: 60 }, (_, i) => ({ n: 5000 + i, price: 100 + 0.021 * i, volume: 1 }));
    const got = run(cover(many, 990_001));
    const sum = (k: 'n' | 'price'): number => got.counts.reduce((n, c, i) => n + c * many[i]![k], 0);
    expect([got.sure, sum('n') >= 990_001, sum('price') >= got.least]).toEqual([false, true, true]);
  });
});

describe('넣은 값과 프로그램', () => {
  const part = (o: Partial<PartValues>): PartValues => ({ shape: 'box', basis: 'part', size: [60, 40, 15], side: 2, top: 1, bottom: 0.5, hold: 5, grain: null, count: 1, spare: null, ...o });
  it('여유는 면마다 더하고, 소재의 크기로 넣으면 더하지 않는다', () => {
    expect([part({}), part({ basis: 'blank' }), part({ shape: 'round', size: [48, 90] }), part({ shape: 'hex', size: [24, 30], hold: null }), part({ size: [1, null, 2] })].map((v) => pieceOf(v)?.size ?? null)).toEqual([[64, 44, 21.5], [60, 40, 15], [52, 97], [24, 32], null]);
    const row = { name: '', shape: 'round' as const, size: [50], length: 1000, price: 2 };
    // ø50 × 1000의 강철은 15.413 kg = 33.981 lb
    expect((['kg', 'lb', 'piece'] as const).map((by) => priceOf({ ...row, by }, volumeOf(round(50, 1000)), 7.85))).toEqual([expect.closeTo(30.827, 3), expect.closeTo(67.962, 3), 2]);
    expect(priceOf({ ...row, by: 'kg' }, 1, null)).toBeNull();
  });
  it('카탈로그의 줄: 꼴 · 크기 · 길이 · 값 · 이름. 분수와 단위와 묶음 쉼표', () => {
    const one = (t: string, inch = false, comma = false): unknown => ((g) => (g.shop[0] ? [g.shop[0].shape, ...g.shop[0].size, g.shop[0].length, g.shop[0].price, g.shop[0].name] : (g.bad[0]?.why.slice(0, 8) ?? null)))(pastedRows(t, inch, comma, false));
    expect([one('둥근 봉\t50\t3000\t125000\tS45C'), one('S45C 환봉\tØ50\t3,000\t₩125,000'), one('각재 100 x 20 x 4000 88000'), one('철판 2438x1219x10T 90000'), one('Rundstahl\t1.4301\t50\t3.000\t1.250,50', false, true)]).toEqual([['round', 50, 3000, 125000, 'S45C'], ['round', 50, 3000, 125000, 'S45C'], ['flat', 100, 20, 4000, 88000, ''], ['sheet', 10, 1219, 2438, 90000, ''], ['round', 50, 3000, 1250.5, '1.4301']]);
    expect([one('round 1 1/2 144 35.50', true), one("round 15/16 12' 22", true), one('hex 7/8 in 72 in 14.2')]).toEqual([['round', expect.closeTo(38.1, 9), expect.closeTo(3657.6, 9), 35.5, ''], ['round', expect.closeTo(23.8125, 9), expect.closeTo(3657.6, 9), 22, ''], ['hex', expect.closeTo(22.225, 9), expect.closeTo(1828.8, 9), 14.2, '']]);
    // 재질의 번호가 크기로 들어가 칸이 밀린 줄은 짐작하지 않는다
    expect([one('6061 환봉 50 3000 9'), one('환봉\t304\t50\t3000'), one('환봉\t304\t50\t3000\t9'), one('50\t3000\t9'), one('환봉 50 1,2345 9'), one('꼴\t지름\t길이')]).toEqual([['round', 50, 3000, 9, '6061'], '길이가 지름이나', '수가 너무 많아', '소재의 꼴(둥근', '읽지 못한 수가', null]);
    expect([pastedRows('환봉 50 320 4\n환봉 50 40', false, false, true).have.map((x) => x.count), plainNumber('1,219', false), plainNumber('1,219', true), plainNumber('1,21', false)]).toEqual([[4, 1], 1219, 1.219, null]);
  });
  it('프로그램이 깎는 범위가 토막보다 크면 말한다. 뚫는 깊이 · 구멍의 자리 · 파일이 적은 소재 · 선반의 길이', () => {
    const span = (text: string, name: string, o: object = {}) => {
      const nc = parseForView(name, new TextEncoder().encode(text), o).nc!;
      return spanOf(nc)!;
    };
    const mill = span('G21 G90\nT1 M6 (T1 D10 END MILL)\nG0 X-5. Y-5. Z2.\nG1 Z-5. F100\nX105.\nY55.\nX-5.\nY-5.\nG1 Z-20.5\nX105.\nG0 Z50.\nG81 X10. Y8. Z-22. R2. F100\nX90.\nG80\nM30\n', 'a.nc', { dialect: 'fanuc' });
    const box = (...size: number[]) => tightOf({ shape: 'box', size }, mill).map((t) => [t.what, t.axis, t.need]);
    // 옆으로 가는 길은 소재 밖까지 나가므로 폭은 구멍의 자리로 본다. 깊이는 −5에서 −22까지
    expect([mill, box(100, 50, 20), box(79, 50, 16)]).toEqual([{ lathe: false, size: [110, 60, 17], holes: [80, 0], stock: null }, [], [['deep', 2, 17], ['holes', 0, 80]]]);
    const hei = span('BEGIN PGM A MM\nBLK FORM 0.1 Z X+0 Y+0 Z-20\nBLK FORM 0.2 X+100 Y+50 Z+0\nTOOL CALL 1 Z S1000 ; D10 END MILL\nL X+0 Y+0 Z+5 R0 FMAX M3\nL Z-5 F400\nL X+100\nL Z+50 R0 FMAX M30\nEND PGM A MM\n', 'a.h');
    expect(tightOf({ shape: 'box', size: [100, 50, 18] }, hei).map((t) => [t.what, t.axis, t.need])).toEqual([['stock', 2, 20]]);
    const turn = span('G21 G18 G90\nT0101\nG97 S800 M3\nG0 X52. Z2.\nG1 Z0. F0.2\nX-1.6\nG0 X40. Z2.\nG1 Z-30.\nX50.\nG0 Z2.\nM30\n', 'a.nc', { dialect: 'fanuc', lathe: true });
    expect([turn.size, tightOf({ shape: 'round', size: [50, 28] }, turn).map((t) => t.what)]).toEqual([[52, 30], ['long']]);
  });
});
