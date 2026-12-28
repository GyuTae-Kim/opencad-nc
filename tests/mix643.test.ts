/**
 * 643차: 크기가 다른 부품을 한 봉과 판(644차 — src/mix-sheet.ts)에 섞어 자르기(src/mix.ts)와 파이프(src/buy.ts · src/app/buy-doc.ts). 답은 모두 손셈이다.
 * 무작위 주문을 봉마다 토막을 하나하나 넣어 본 답과 견준 것은 README 643차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { mixAskOf, pastedRows, pieceOf, thinWall, type PartValues } from '../src/app/buy-doc';
import { tightOf } from '../src/app/span';
import { fitOf, pieceVolume, smallest, volumeOf, type Bar, type Piece } from '../src/buy';
import { mixOf, type Mix, type MixAsk } from '../src/mix';

const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const bar = (length: number, d = 50): Bar => ({ shape: 'round', size: [d], length });
const part = (length: number, count: number, d = 50): MixAsk['parts'][0] => ({ piece: { shape: 'round', size: [d, length] }, grain: 0, count });
const ASK: MixAsk = { parts: [], kerf: 0, end: 0, edge: 0, keep: null, shop: [], have: [] };
const cuts = (m: Mix): [number, number[], number][] => m.uses!.map((u) => [u.bars, u.cut, u.left]);

describe('644차: 판에서 섞어 자르기', () => {
  const plate = (w: number, l: number, t = 10): Bar => ({ shape: 'sheet', size: [t, w], length: l });
  const flat = (a: number, b: number, count: number, grain: number | null = null, t = 10): MixAsk['parts'][0] => ({ piece: { shape: 'box', size: [a, b, t] }, grain, count });
  const laid = (m: Mix): unknown => m.uses!.map((u) => [u.bars, u.cut, u.sheet!.blocks.length, u.sheet!.cuts.map((c) => [c.way, c.at, c.from, c.to]), u.sheet!.left, u.kept]);
  it('따로 자르면 두 장인데 섞으면 한 장이다. 톱질의 차례와 남는 띠까지', () => {
    // 100 × 100: 60 × 100 하나 옆에 톱날 2를 두고 38 × 49 둘
    const ask = { ...ASK, kerf: 2, parts: [flat(60, 100, 1), flat(38, 49, 2)], shop: [{ bar: plate(100, 100), price: 7 }] };
    const m = run(mixOf(ask));
    expect([m.price, m.sure, m.uses!.length, m.uses![0]!.cut]).toEqual([7, true, 1, [1, 2]]);
    expect(m.uses![0]!.sheet!.blocks.reduce((n, b) => n + b.nx * b.ny * b.w * b.h, 0)).toBe(6000 + 2 * 38 * 49);
    // 1 mm라도 크면 두 장
    expect(run(mixOf({ ...ask, parts: [flat(60, 100, 1), flat(38, 49.5, 2)] })).price).toBe(14);
    // 못 쓰는 둘레 1이면 60 × 100이 들지 않는다
    expect(run(mixOf({ ...ask, edge: 1 })).lost).toEqual([0]);
    // 하나만 자르면 남는 띠를 맨 먼저 떼어 낸다: 톱날 2, 남는 것 38 × 100
    const one = run(mixOf({ ...ask, parts: [flat(60, 50, 1), flat(60, 48, 1)] }));
    expect(laid(one)).toEqual([[1, [1, 1], 2, [['x', 60, 0, 100], ['y', one.uses![0]!.sheet!.cuts[1]!.at, 0, 60]], { width: 38, length: 100 }, false]]);
    expect(run(mixOf({ ...ask, keep: 30, parts: [flat(60, 50, 1), flat(60, 48, 1)] })).uses![0]!.kept).toBe(true);
  });
  it('톱으로 끝에서 끝까지 자를 수 없는 바람개비 배치는 되는 것으로 세지 않는다', () => {
    // 30 × 30에 17 × 13 넷은 바람개비로 둘러서면 들어가지만(가운데 4 × 4가 빔), 톱질로는 셋까지다
    const m = run(mixOf({ ...ASK, parts: [flat(17, 13, 3), flat(13, 17, 1)], shop: [{ bar: plate(30, 30), price: 1 }] }));
    expect([m.price, m.sure]).toEqual([2, true]);
  });
  it('결의 방향을 지키고, 봉과 판 · 가진 판을 함께 견준다', () => {
    // 결이 X면 X가 판의 길이 쪽이라 80 × 30을 폭 30의 판에 눕혀야 한다
    const grain = (g: number | null) => run(mixOf({ ...ASK, parts: [flat(80, 30, 1, g), flat(20, 30, 1, g)], shop: [{ bar: plate(100, 30), price: 1 }] })).lost;
    expect([grain(null), grain(0), grain(1)]).toEqual([[], [0], []]);
    const mixed = { ...ASK, parts: [flat(50, 10, 2, null, 10), flat(40, 40, 1)], shop: [{ bar: plate(100, 100), price: 20 }, { bar: { shape: 'flat' as const, size: [10, 10], length: 100 }, price: 3 }, { bar: plate(40, 40), price: 4 }] };
    expect([run(mixOf(mixed)).price, run(mixOf(mixed)).buy]).toEqual([7, [0, 1, 1]]);
    const own = run(mixOf({ ...mixed, have: [{ bar: plate(45, 45), count: 1 }] }));
    expect([own.price, own.uses!.map((u) => [u.of, u.bars])]).toEqual([3, [['have', 1], ['shop', 1]]]);
  });
  it('모두 대어 보지 못하면 가장 싸다고 하지 않는다. 그 배치도 톱질이 된다', () => {
    const ask = { ...ASK, kerf: 3, edge: 5, parts: [flat(300, 200, 12), flat(450, 380, 12), flat(120, 700, 12), flat(610, 240, 12)], shop: [{ bar: plate(1219, 2438), price: 90 }, { bar: plate(1000, 2000), price: 65 }] };
    const m = run(mixOf(ask, 1000));
    expect([m.sure, m.least <= m.price!, m.price! <= 245, [0, 1, 2, 3].map((j) => m.uses!.reduce((n, u) => n + u.bars * u.cut[j]!, 0)), m.uses!.map((u) => u.sheet!.blocks.reduce((n, b) => n + b.nx * b.ny, 0) === u.cut.reduce((a, b) => a + b))]).toEqual([false, true, true, [12, 12, 12, 12], m.uses!.map(() => true)]);
  });
});

describe('섞어 자르기', () => {
  it('따로 사면 봉이 다섯인데 섞으면 셋이다', () => {
    // 1 m 봉: 600 셋과 400 셋. 따로는 600에 셋과 400에 둘
    const ask = { ...ASK, parts: [part(600, 3), part(400, 3)], shop: [{ bar: bar(1000), price: 10 }] };
    const m = run(mixOf(ask));
    expect([cuts(m), m.price, m.sure]).toEqual([[[3, [1, 1], 0]], 30, true]);
    // 톱날이 있으면 600 + 400은 1 m에 들어가지 않는다: 600 셋에 셋, 400 둘과 하나에 둘
    expect(run(mixOf({ ...ask, kerf: 3 })).price).toBe(50);
    expect(run(mixOf({ ...ask, kerf: 3, shop: [{ bar: bar(1003), price: 10 }] })).price).toBe(30);
    expect(run(mixOf({ ...ask, end: 5, shop: [{ bar: bar(1004.9), price: 10 }] })).price).toBe(50);
  });
  it('긴 것부터 채우는 어림보다 싼 답을 찾는다', () => {
    // 길이 10의 봉에 5 · 4 · 3 셋씩(합 36, 봉 넷은 있어야 함): 5+5, 4+3+3, 4+4, 5+3 = 넷
    const m = run(mixOf({ ...ASK, parts: [part(5, 3), part(4, 3), part(3, 3)], shop: [{ bar: bar(10), price: 1 }] }));
    expect([m.price, m.uses!.every((u) => u.cut[0]! * 5 + u.cut[1]! * 4 + u.cut[2]! * 3 <= 10)]).toEqual([4, true]);
    // 짧고 싼 것과 긴 것을 섞는다: 2 m 하나(18) + 1 m 하나(10)
    const two = run(mixOf({ ...ASK, parts: [part(900, 2), part(1000, 1)], shop: [{ bar: bar(1000), price: 10 }, { bar: bar(2000), price: 18 }] }));
    expect([two.price, two.buy]).toEqual([28, [1, 1]]);
  });
  it('굵기가 다른 부품은 들어가는 봉에만 넣고, 가진 토막을 먼저 쓴다', () => {
    const ask = { ...ASK, parts: [part(300, 2, 50), part(300, 2, 20)], shop: [{ bar: bar(1000, 20), price: 1 }, { bar: bar(1000), price: 10 }] };
    expect(run(mixOf(ask)).buy).toEqual([1, 1]);
    // ø50 토막 하나를 가졌으면 ø50 둘과 ø20 하나까지 거기서 나고, 남은 하나 때문에 ø20 봉을 산다
    const own = run(mixOf({ ...ask, have: [{ bar: bar(1000), count: 1 }] }));
    expect([own.buy, own.price, own.uses![0]]).toEqual([[1, 0], 1, expect.objectContaining({ of: 'have', bars: 1 })]);
    expect(run(mixOf({ ...ask, parts: [part(300, 1, 60)] }))).toMatchObject({ uses: null, lost: [0] });
    // 남길 토막은 이 부품 가운데 하나라도 더 낼 수 있어야 한다
    expect(run(mixOf({ ...ASK, parts: [part(500, 1), part(300, 1)], shop: [{ bar: bar(1200), price: 1 }] })).uses![0]).toMatchObject({ left: 400, kept: true });
    expect(run(mixOf({ ...ASK, keep: 450, parts: [part(500, 1), part(300, 1)], shop: [{ bar: bar(1200), price: 1 }] })).uses![0]).toMatchObject({ left: 400, kept: false });
  });
  it('모두 대어 보지 못하면 아래 한계와 견줘, 가장 싼 답인지 아는 때만 그렇다고 한다', () => {
    const many = { ...ASK, parts: [part(600, 90), part(400, 90), part(250, 80)], shop: [{ bar: bar(1000), price: 10 }] };
    // 600 + 400이 90개, 250 넷이 20개: 버리는 것이 없으니 가장 싸다
    const m = run(mixOf(many, 1));
    expect([m.price, m.sure, m.least]).toEqual([1100, true, 1100]);
    expect(m.uses!.reduce((n, u) => n.map((v, j) => v + u.bars * u.cut[j]!), [0, 0, 0])).toEqual([90, 90, 80]);
    // 값이 0인 짧은 봉에서 400과 250이 모두 나면, 사는 것은 600의 봉 90개뿐이다
    expect(run(mixOf({ ...many, shop: [...many.shop, { bar: bar(500), price: 0 }] }, 1))).toMatchObject({ price: 900, sure: true, least: 900 });
  });
});

it('각재보다 긴 네모도 대각선 쪽으로 돌려 들어가면 난다', () => {
  // 37 × 4를 32 × 27에: 3-4-5의 각으로 돌리면 37 × 0.8 + 4 × 0.6 = 32, 다른 쪽은 37 × 0.6 + 4 × 0.8 = 25.4 mm
  const fit = (h: number): number => run(fitOf({ shape: 'flat', size: [32, h], length: 270 }, { piece: { shape: 'box', size: [37, 10, 4] }, grain: 1, kerf: 1, end: 0, edge: 0 })).n;
  expect([fit(27), fit(25.4), fit(25.3), fit(4)]).toEqual([24, 24, 0, 0]);
});

describe('파이프', () => {
  const pipe = (od: number, id: number, length = 1000): Bar => ({ shape: 'tube', size: [od, id], length });
  const ring: Piece = { shape: 'tube', size: [48, 32, 97] };
  const fit = (b: Bar, piece = ring) => run(fitOf(b, { piece, grain: null, kerf: 3, end: 0, edge: 0 }));
  it('바깥은 덮고 구멍은 부품의 구멍보다 작아야 한다. 속이 찬 부품은 나지 않는다', () => {
    expect([fit(pipe(50, 30)).n, fit(pipe(48, 32)).n, fit(bar(1000)).n]).toEqual([10, 10, 10]);
    expect([fit(pipe(50, 33)).lack, fit(pipe(47, 30)).lack, fit(pipe(50, 30), { shape: 'round', size: [48, 97] }).lack]).toEqual([{ what: 'bore', by: 1 }, { what: 'cross', by: 1 }, { what: 'solid', by: null }]);
    // 무게는 빈 속을 뺀다: ø50 / ø30은 속이 찬 것의 64%
    expect([volumeOf(pipe(50, 30)) / volumeOf(bar(1000)), pieceVolume(ring) / pieceVolume({ shape: 'round', size: [48, 97] })]).toEqual([expect.closeTo(0.64, 9), expect.closeTo(1 - (32 / 48) ** 2, 9)]);
    expect([smallest(ring, null).tube, smallest({ shape: 'round', size: [48, 97] }, null).tube]).toEqual([[48, 32], null]);
    // 길이는 셋째 값이다
    expect(tightOf(ring, { lathe: true, size: [40, 98], holes: null, stock: null })).toEqual([{ what: 'long', axis: 2, have: 97, need: 98 }]);
  });
  it('구멍의 여유는 두 쪽에서 빼고, 벽의 두께인지 안지름인지 모르면 묻는다', () => {
    const v: PartValues = { shape: 'tube', basis: 'part', size: [46, 34, 90], side: 1, top: 1, bottom: null, hold: 5, grain: null, count: 1, spare: null };
    expect([pieceOf(v), pieceOf({ ...v, size: [46, 46, 90] }), thinWall('tube', [46, 46])]).toEqual([ring, null, true]);
    const read = (t: string, own = false) => {
      const g = pastedRows(t, false, false, own);
      return g.bad.length ? g.bad[0]!.why.slice(0, 14) : (own ? g.have : g.shop).map((r) => [r.shape, ...r.size, r.length, 'price' in r ? r.price : r.count, r.name]).flat();
    };
    const ASKS = '둘째 수가 벽의 두께인지';
    expect(read('파이프 50 x 5T x 3000 12000 S45C')).toEqual(['tube', 50, 40, 3000, 12000, 'S45C']);
    expect(read('pipe\t60\tID 44\t2000\t90')).toEqual(['tube', 60, 44, 2000, 90, '']);
    expect(read('강관 50x40x1000 7')).toEqual(['tube', 50, 40, 1000, 7, '']);
    expect(read('Rohr 50 x 3 Wand x 6000')).toEqual(['tube', 50, 44, 6000, null, '']);
    expect(read('パイプ 肉厚 4 50 3000').slice(0, 5)).not.toBe(ASKS);
    expect(read('tube 50 x 3 x 6000 80')).toContain(ASKS);
    // T6은 두께가 아니라 재질의 조질이다
    expect(read('6061 T6 tube 50 x 20 x 3000')).toContain(ASKS);
    expect(read('파이프 50 x 25T x 3000')).toContain('안지름은 바깥지름보다');
    expect(read('파이프 50 40 300 2', true)).toEqual(['tube', 50, 40, 300, 2, '']);
  });
  it('섞음의 물음: 봉과 판을 함께 넣고, 줄 번호는 표의 것으로 돌려준다', () => {
    const row = { name: '', price: 5, by: 'piece' as const };
    const v: PartValues = { shape: 'round', basis: 'blank', size: [20, 100], side: null, top: null, bottom: null, hold: null, grain: null, count: 2, spare: 1, more: [{ name: 'b', shape: 'tube', size: [20, 10, 50], grain: null, count: 4 }] };
    const got = mixAskOf(v, { kerf: 2, end: null, edge: 4, keep: null }, [{ ...row, shape: 'round', size: [null], length: 1000 }, { ...row, shape: 'sheet', size: [20, 500], length: 1000 }, { ...row, shape: 'round', size: [20], length: 1000 }], [], null, volumeOf)!;
    expect([got.shop, got.ask.edge, got.ask.parts.map((p) => [p.piece.size, p.count])]).toEqual([[1, 2], 4, [[[20, 100], 3], [[20, 10, 50], 4]]]);
    expect(mixAskOf({ ...v, more: [{ ...v.more![0]!, count: null }] }, { kerf: 2, end: null, edge: null, keep: null }, [], [], null, volumeOf)).toBeNull();
  });
});
