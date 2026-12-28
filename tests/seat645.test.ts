/**
 * 645차: 여러 자리에 놓고 깎는 파일(머리의 `(SEAT …)`)을 놓은 대로 그리고 깎아 보기. 답은 손으로 적은 자리다: 둘째 자리는 X95 Y70 Z8.
 * 무작위로 지은 합친 파일을 따로 짠 작은 기계로 돌려 견준 것은 README 645차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { chainNcFiles } from '../src';
import { moveState } from '../src/app/doc-late';
import { parseForView } from '../src/app/payload';
import { spanOf } from '../src/app/span';
import { driftOf, filled, measured, seatCheck, seatRows, tableOf } from '../src/app/seat-doc';
import { boxOf, joinNotice, makeJoined, type JoinPart } from '../src/join';
import { checkPlaced } from '../src/place';
import { makeRestart, sameAfter } from '../src/restart';
import { oneSeat, onto, plainNc, seatOpts, seatsOf } from '../src/seats';
import { BITE_AIR, BITE_CUT, measureBites } from '../src/sim/bite';
import { SimEngine } from '../src/sim/engine';
import { HeightGrid, gridFor, heightAt } from '../src/sim/grid';
import { buildBottom, buildTile, buildWalls, fanIndices, gridIndices } from '../src/sim/mesh';
import { prepareTool } from '../src/sim/tool';
import { sourceLine } from '../src/text';

const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
type Nc = NonNullable<ReturnType<typeof parseForView>['nc']>;
const enc = new TextEncoder();
const read = (t: string | Uint8Array, over: object = {}): Nc => parseForView('a.nc', typeof t === 'string' ? enc.encode(t) : t.slice(), { dialect: 'fanuc', lathe: false, ...over } as never).nc!;
/** 이동마다의 끝점 */
const ends = (nc: Nc): number[][] => Array.from({ length: nc.moves.count }, (_, i) => [...nc.moves.points.slice(i * 3 + 3, i * 3 + 6)]);
const cuts = (nc: Nc): number[][] => ends(nc).filter((_, i) => nc.moves.kind[i] !== 0);
const texts = (nc: Nc): string[] => nc.warnItems.map((w) => w.text);
const NOTE = '(SEAT 1 G54)\n(SEAT 2 G55 X95. Y70. Z8.)\n';
const TWO = `%\nO1000\n${NOTE}G21 G17 G40 G49 G80 G90\nT1 M6\nS2000 M3\nG54 G0 X10. Y10.\nG43 Z50. H1\nG0 Z2.\nG1 Z-3. F200\nX50.\nG0 Z60.\nG55\nX50. Y10.\nZ2.\nG1 Z-3. F200\nX10.\nG3 X10. Y10. I5. J0.\nG0 Z50.\nG91 G28 Z0.\nM30\n%\n`;

describe('머리에 적힌 원점', () => {
  it('둘째 자리를 놓은 데 그리고, 적지 않았거나 겹쳐 읽으면 전처럼 한 자리에 그리고 말한다', () => {
    const nc = read(TWO);
    expect(cuts(nc)).toEqual([[10, 10, -3], [50, 10, -3], [145, 80, 5], [105, 80, 5], [105, 80, 5]]);
    // X50에서 끝나고 X50에서 시작해도 자리를 건너가는 이동이 남는다. 원호의 가운데도 함께 간다
    expect([ends(nc).some((p) => p.join() === '145,80,60'), [...nc.arcs.center]]).toEqual([true, [110, 80, 5]]);
    expect([nc.seats, texts(nc).filter((t) => t.includes('오프셋'))]).toEqual([[{ wcs: 0, name: 'G54', at: [0, 0, 0], own: 0 }, { wcs: 1, name: 'G55', at: [95, 70, 8], own: 0 }], []]);
    for (const [t, over] of [[TWO.replace(NOTE, ''), {}], [TWO, { seats: false }]] as const) expect([cuts(read(t, over)).at(-1), texts(read(t, over)).filter((x) => x.includes('오프셋')).length]).toEqual([[10, 10, -3], 1]);
  });

  it('둘째 자리부터 깎아도 처음 자리에서 잰다. 처음 자리를 쓰지 않는 파일은 프로그램의 값 그대로다', () => {
    const swap = TWO.replace('G54 G0 X10.', 'G55 G0 X10.').replace('\nG55\nX50.', '\nG54\nX50.');
    expect(cuts(read(swap)).slice(0, 3)).toEqual([[105, 80, 5], [145, 80, 5], [50, 10, -3]]);
    expect(cuts(read(TWO.replace('G54 G0', 'G55 G0'))).slice(0, 2)).toEqual([[10, 10, -3], [50, 10, -3]]);
  });

  it('G10이 적은 값이 먼저고, 고친 표는 머리보다 먼저다. 모르는 축은 겹쳐 두고 말한다', () => {
    const g10 = read(TWO.replace('\nT1 M6', '\nG10 L2 P1 X-300. Y-200. Z-400.\nG10 L2 P2 X-180. Y-200. Z-400.\nT1 M6'));
    expect([cuts(g10)[2], g10.seats![1]!.own, seatsOf(g10 as never)]).toEqual([[170, 10, -3], 7, null]);
    const own = read(TWO, { seats: { G54: [0, 0, 0], G55: [100, null, 8] } });
    expect([cuts(own)[2], texts(own).filter((t) => t.includes('오프셋'))]).toEqual([[150, 10, 5], ['G55 Y 오프셋 값을 몰라 G54와(과) 같은 원점으로 그림']]);
  });

  it.each([
    ['haas', 'G154 P2'],
    ['fanuc', 'G54.1 P2'],
    ['linuxcnc', 'G59.1'],
  ])('%s의 %s도 이름으로 찾고, 인치 파일은 인치로 읽는다', (dialect, w) => {
    const t = TWO.replace('(SEAT 2 G55 ', `(SEAT 2 ${w} `).replace('\nG55\n', `\n${w}\n`).replace('G21', 'G20');
    expect(cuts(read(t, { dialect }))[2]).toEqual([145, 80, 5]);
  });
});

describe('자리를 가르고 되돌리기', () => {
  it('자리마다 깎는 범위를 말하고, 하나만 보면 다른 자리의 이동은 깎지 않는다', () => {
    const nc = read(TWO);
    const l = seatsOf(nc as never)!;
    expect(l.list).toEqual([{ n: 1, name: 'G54', at: [0, 0, 0], box: { min: [10, 10, -3], max: [50, 10, 2] } }, { n: 2, name: 'G55', at: [95, 70, 8], box: { min: [105, 75, 5], max: [145, 85, 10] } }]);
    expect([oneSeat(nc as never, 1) as Nc].map((x) => [x.cutBounds, x.moves.flags.filter((f) => f & 256).length > nc.moves.flags.filter((f) => f & 256).length])).toEqual([[l.list[1]!.box, true]]);
    // 소재 고르기는 부품 하나의 크기다(테이블의 폭 135가 아니다)
    expect(spanOf(nc)!.size.slice(0, 2)).toEqual([40, 10]);
  });

  it('좌표를 옮겨 적은 자리는 합친 파일의 표지로 가르고, 끝난 뒤의 부프로그램은 부른 자리의 것이다', () => {
    const t = 'O1\n(SEAT 1 G54)\n(SEAT 2 SHIFTED X80. Y0. Z0.)\nG21 G90 G54\nT1 M6\nS900 M3\nG0 X0. Y0.\nG43 H1 Z9.\nG1 Z-1. F90.\nX9.\nM98 P9\nG0 Z9.\n(PROGRAM 2 T1)\nG90 G0 Z20.\nX80. Y0.\nG1 Z-1. F90.\nX89.\nM98 P9\nG0 Z9.\nM30\nO9\nG91 G1 Y3. F50.\nG90\nM99\n';
    const nc = read(t);
    const l = seatsOf(nc as never)!;
    const of = [...l.of].filter((_, i) => nc.moves.kind[i] !== 0);
    expect([l.list.map((s) => [s.n, s.name, s.at[0], s.box!.max[0]]), of]).toEqual([[[1, 'G54', 0, 9], [2, null, 80, 89]], [0, 0, 0, 1, 1, 1]]);
  });

  it('고쳐 쓰는 도구는 제 좌표계의 값으로 돌아가 적는다: 둘째 자리의 가운데에서 다시 시작해도 G55의 X10이다', () => {
    const nc = read(TWO);
    const own = plainNc(nc as never) as Nc;
    expect([cuts(own), [...own.arcs.center], own.moves.count, plainNc(read(TWO, { seats: false }) as never)]).toEqual([[[10, 10, -3], [50, 10, -3], [50, 10, -3], [10, 10, -3], [10, 10, -3]], [15, 10, -3], nc.moves.count, expect.objectContaining({ kind: 'gcode' })]);
    const line = TWO.split('\n').indexOf('X10.');
    const r = run(makeRestart(own as never, enc.encode(TWO), line));
    if (!r.ok) throw new Error(r.whys[0]!.text);
    const text = new TextDecoder().decode(r.made.bytes);
    const now = read(r.made.bytes, seatOpts(nc as never));
    expect([/G55 \(WORK OFFSET\)[^]*G0 X50\. Y10\. /.test(text), text.includes('(SEAT 2 G55 X95. Y70. Z8.)'), sameAfter(own as never, plainNc(now as never) as never, r.made), cuts(onto(now as never, nc as never) as Nc).at(-1)]).toEqual([true, true, null, [105, 80, 5]]);
  });
});

describe('기계에 넣은 원점과 견주기', () => {
  const rows = seatRows(read(TWO))!;
  const O = { G54: [-300, -200, -400], G55: [-205, -130, -392] };
  it('다르면 축마다 얼마나 다른지 말하고, 끝자리만 다르면 같은 것으로 본다. 넣지 않은 것은 이름을 말한다', () => {
    const off = (o: object): unknown => ((d) => [d.off.map((x) => [x.row.name, ...x.by]), d.blank])(driftOf(rows, o as never, false));
    expect([off(O), off({ ...O, G55: [-205.01, -130, -392] }), off({ ...O, G55: [-205, -130, -397] }), off({ G54: O.G54 }), off({})]).toEqual([[[], []], [[], []], [[['G55', 0, 0, -5]], []], [[], ['G55']], [[], ['G54', 'G55']]]);
    expect([measured(rows, { ...O, G55: [-200, -130, -392.5] }, false), measured(rows, { G54: O.G54 }, false)]).toEqual([[[0, 0, 0], [100, 70, 7.5]], null]);
    // 인치 문서: 기계의 값은 mm로 기억한다
    expect(driftOf(rows, { G54: [0, 0, 0], G55: [95 * 25.4, 70 * 25.4, 8 * 25.4 + 1] }, true).off.map((x) => x.by.map((v) => Math.round(v * 1e4) / 1e4))).toEqual([[0, 0, 0.0394]]);
  });
  it('넣지 않은 원점은 넣은 자리에서 셈한다(처음 자리를 비웠으면 거꾸로)', () => {
    expect([filled(rows, { G54: [-300, -200, -400] }, false), filled(rows, { G55: [-205, null, -392] }, false)]).toEqual([
      { origins: { G54: [-300, -200, -400], G55: [-205, -130, -392] }, from: ['G55'] },
      { origins: { G54: [-300, null, -400], G55: [-205, null, -392] }, from: ['G54'] },
    ]);
  });
  it('확인의 한 줄: 다르면 걸림, 넣지 않았으면 보지 않은 것이다. 자리를 모르는 파일도 기계의 원점이 다르면 걸림이고, 좌표계가 하나면 없음', () => {
    const line = (nc: Nc, o: object): unknown => ((x) => [x.state, x.count, x.worst?.line ?? null, x.gaps.length])(seatCheck(nc, o as never, 'mm'));
    const nc = read(TWO);
    expect([line(nc, O), line(nc, { ...O, G55: [-205, -130, -397] }), line(nc, {}), line(read(TWO.replace(NOTE, '')), O), line(nc, { G54: O.G54 }), line(read(TWO.replace('\nG55\n', '\n')), O), line(read(TWO.replace(NOTE, '')), {})]).toEqual([['clear', 0, null, 0], ['hit', 1, 13, 0], ['blind', 0, null, 1], ['hit', 1, 11, 1], ['part', 0, null, 1], ['none', 0, null, 0], ['blind', 0, null, 2]]);
    // 정보 탭에서 고친 자리로 보았으면 머리의 값과 다르다고 적는다
    expect(line(read(TWO, { seats: tableOf(rows, [[0, 0, 0], [95, 70, 3]]) }), { ...O, G55: [-205, -130, -397] })).toEqual(['part', 0, null, 1]);
    expect(tableOf(rows, [[0, 0, 0], [null, null, null]])).toBe(false);
  });
});

it('화면에 적는 자리는 그 작업 좌표계의 값이다: 이동의 끝점과 원호의 가운데, 공구 표의 가장 깊은 절삭. 이은 프로그램은 옮기지 않는다', () => {
  // 둘째 자리의 원점이 12 낮으면 테이블에서는 -15까지 내려가지만 프로그램에 적힌 값은 -3이다. 첫째 자리는 -3보다 얕게
  const text = TWO.replace('Z8.)', 'Z-12.)').replace('Z-3. F200\nX50.', 'Z-2.5 F200\nX50.');
  const nc = read(text);
  const arc = nc.moves.kind.findLastIndex((k) => k === 2);
  const state = moveState(nc, arc, 'mm')!;
  expect([state.pos, state.arc, nc.cutBounds!.min[2], nc.tools.map((t) => [t.cutMin, t.cutMax, sourceLine(nc.source, t.minZLine!)])]).toEqual(['X 10 · Y 10 · Z -3 mm · 처음 자리에서 105, 80, -15', '중심 15, 10, -3 · R 5 · 반시계 360°', -15, [[[10, 5, -3], [50, 15, 2], 'G1 Z-3. F200']]]);
  expect(read(new TextDecoder().decode(chainNcFiles([[{ name: 'a.nc', bytes: enc.encode(text) }], [{ name: 'b.nc', bytes: enc.encode(text) }]])))).not.toHaveProperty('seats');
});

describe('자리마다의 소재', () => {
  const blocks = [{ min: [0, 0, -10], max: [20, 20, 0] }, { min: [40, 0, 0], max: [60, 20, 12] }];
  const box = { min: [0, 0, -10], max: [60, 20, 12] };
  const cutter = prepareTool({ kind: 'flat', diameter: 4, corner: 0, angle: 118 });
  const engine = (points: number[][], kind: number[], flags = kind.map(() => 0)): SimEngine =>
    new SimEngine({ count: kind.length, kind: Uint8Array.from(kind), points: Float64Array.from(points.flat()), tool: new Int32Array(kind.length), flags: Uint16Array.from(flags), arc: new Int32Array(kind.length).fill(-1), arcCenter: new Float64Array(0), arcPlane: new Uint8Array(0), arcSweep: new Float64Array(0) }, new HeightGrid({ ...gridFor(box, 60), blocks }), () => cutter);
  const at = (e: SimEngine, x: number, y: number): number => heightAt(e.grid, x, y);
  it('원점이 높은 자리의 소재는 그물도 제 바닥에서 끝난다: 부피와 뚫린 구멍이 같은 높이에 놓은 것과 같다', () => {
    const shape = (up: number): { volume: number; low: number; holes: boolean } => {
      const g = new HeightGrid({ ...gridFor({ min: [0, 0, -10], max: [60, 20, 2 + up] }, 60), blocks: [blocks[0]!, { min: [40, 0, up - 10], max: [60, 20, up + 2] }] });
      // 둘째 소재를 뚫고 지나간다
      g.stampSegment(46, 10, up - 12, 54, 10, up - 12, cutter);
      let [volume, low] = [0, Infinity];
      const add = (p: Float32Array, t: Uint32Array): void => {
        for (let k = 0; k < t.length; k += 3) {
          const [a, b, c] = [0, 1, 2].map((q) => p.subarray(t[k + q]! * 3, t[k + q]! * 3 + 3)) as [Float32Array, Float32Array, Float32Array];
          volume += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6;
          if (Math.min(a[0]!, b[0]!, c[0]!) > 41) low = Math.min(low, a[2]!, b[2]!, c[2]!);
        }
      };
      let holes = false;
      for (let ty = 0; ty < g.tilesY; ty++)
        for (let tx = 0; tx < g.tilesX; tx++) {
          const t = buildTile(g, tx, ty, [0, 0, 0], 'stock');
          holes ||= !!t.holes;
          add(t.positions, t.indices ?? (t.flat ? fanIndices : gridIndices)(t.cols, t.rows));
        }
      for (const m of [buildWalls(g, [0, 0, 0], 'stock'), buildBottom(g, [0, 0, 0])]) add(m.positions, m.indices);
      return { volume: Math.round(volume * 100) / 100, low, holes };
    };
    const [flat, raised] = [shape(0), shape(10)];
    expect([flat.low, raised.low, raised.holes, raised.volume, flat.volume > 8000 && flat.volume < 9000]).toEqual([-10, 0, true, flat.volume, true]);
  });
  it('상자마다 제 윗면에서 시작하고 사이는 비었으며, 제 바닥까지만 깎이고 되감으면 돌아온다', () => {
    const e = engine([[10, 10, 20], [10, 10, -4], [30, 10, -4], [50, 10, -4], [50, 10, 30]], [1, 1, 1, 0]);
    const seen = (): number[] => [at(e, 10, 10), at(e, 30, 10), at(e, 50, 10), at(e, 58, 18)];
    expect(seen()).toEqual([0, -10, 12, 12]);
    e.advance({ move: 4, frac: 0 });
    // 둘째 소재의 바닥은 0이라 그 아래로는 깎을 것이 없다
    expect(seen()).toEqual([-4, -10, 0, 12]);
    e.advance({ move: 0, frac: 0 });
    expect(seen()).toEqual([0, -10, 12, 12]);
  });
  it('바닥보다 아래로 내려간 날이 소재와 소재의 사이나 이미 뚫은 홈을 지나면 물린 살이 없다', () => {
    const [first, again] = [[-6, 66], [66, -6]].map(([a, b]) => [[a!, 10, -12], [b!, 10, -12]]);
    const flat = new Float64Array([...first!, ...again!].flat());
    const b = run(measureBites({ moves: { count: 3, kind: Uint8Array.of(1, 1, 1), points: flat, tool: new Int32Array(3), flags: new Uint16Array(3), arc: new Int32Array(3).fill(-1), arcCenter: new Float64Array(0), arcPlane: new Uint8Array(0), arcSweep: new Float64Array(0) }, grid: { ...gridFor(box, 120), blocks }, tools: [], defaultTool: { kind: 'flat', diameter: 6, corner: 0, angle: 118 } })) as ReturnType<typeof measureBites> extends Generator<number, infer B> ? B : never;
    /** 이동 i의 X가 lo ~ hi인 토막의 답들 */
    const states = (i: number, lo: number, hi: number): number[] => [...new Set(Array.from({ length: b.count }, (_, k) => k).filter((k) => b.move[k] === i && [b.from[k]!, b.to[k]!].every((f) => ((x) => x >= lo && x <= hi)(i ? 66 - 72 * f : 72 * f - 6))).map((k) => b.state[k]!))];
    expect([states(0, 4, 14), states(0, 26, 34), states(0, 46, 54), states(2, -2, 62).includes(BITE_CUT)]).toEqual([[BITE_CUT], [BITE_AIR], [BITE_CUT], false]);
  });
  it('급속이 높은 옆 소재를 지나면 찾고, 그 사이의 빈 데는 지나도 된다', () => {
    const hit = (z: number): number[] => ((e) => (e.advance({ move: 2, frac: 0 }), e.events.map((x) => x.depth)))(engine([[10, 10, z], [30, 10, z], [50, 10, z]], [0, 0]));
    expect([hit(5), hit(13)]).toEqual([[7], []]);
  });
  it('기계 끝에서 내려온 급속의 끝이 소재 안이면 말한다', () => {
    // 256 · 512: 어림한 높이에서 떠난 이동
    const hit = (z: number, x = 50): unknown[] => ((e) => (e.advance({ move: 2, frac: 0 }), e.events))(engine([[x, 10, 99], [x, 10, z], [x, 10, z]], [0, 0], [768, 0]));
    expect([hit(9), hit(12), hit(9, 30)]).toEqual([[{ move: 0, depth: 3 }], [], []]);
  });
});

it('머리에서 G28로 물리고 X · Y · Z를 한 줄에 적은 프로그램도 앞 부품 뒤에 붙이고, 비스듬히 내려온다고 말한다', () => {
  const at = (x: number, first: string): string => `O${x}\nG21 G90 G17\nG91 G28 Z0.\nG90\nT1 M6\nS900 M3\n${first}\nG0 Z2.\nG1 Z-1. F90.\nX${x + 9}.\nG0 Z20.\nG91 G28 Z0.\nG90\nM30\n`;
  const join = (first: string, spoil = (t: string): string => t): unknown => {
    const all = [at(0, 'G54 G0 G43 H1 X0. Y0. Z20.'), at(5, first)];
    const docs = all.map((t) => read(t));
    const r = run(makeJoined(docs.map((doc, i): JoinPart => ({ doc: doc as never, bytes: enc.encode(all[i]!), box: boxOf(doc as never, () => 5, [i * 90, 0]) })), { order: 'tool', wcs: ['G54', 'G55'], same: new Map([['1:1', '0:1']]) }));
    if (!r.ok) return r.whys[0]!.text;
    const now = read(spoil(new TextDecoder().decode(r.made.bytes)), { seats: false });
    const said = run(checkPlaced(docs[0]! as never, now as never, r.made, joinNotice));
    return ['text' in said ? said.what : '같음', r.made.notes.filter((n) => n.text.includes('비스듬히')).map((n) => [n.part, n.line])];
  };
  expect([join('G54 G0 G43 H1 X5. Y5. Z20.'), join('G54 G0 X5. Y5.\nG43 H1 Z20.')]).toEqual([['같음', [[1, 6]]], ['같음', []]]);
  // 다가가는 줄이 망가졌으면 전처럼 잡는다
  expect([join('G54 G0 G43 H1 X5. Y5. Z20.', (t) => t.replace('X5. Y5. Z20.', 'X5. Y6. Z20.')), join('G54 G0 X5. Y5.\nG43 H1 Z20.', (t) => t.replace('\nG55 G0 X5. Y5.\n', '\nG55 G0\n'))].map((x) => (x as unknown[])[0])).toEqual(['끝점', '출발점']);
});

it('물러날 때만 고르는 좌표계는 자리가 아니다', () => {
  const t = 'G71 G90 G17 G54\nT1 D1 M6\nS900 M3\nG0 X0 Y0 Z50\nG1 Z-1 F90\nX9\nG0 Z50\nG55 G0 Z60\nM30\n';
  const nc = parseForView('a.mpf', enc.encode(t), { dialect: 'siemens', lathe: false }).nc!;
  expect([nc.seats?.length, seatRows(nc)]).toEqual([2, null]);
  // 칸에 넣은 값은 Sinumerik도 받는다
  const two = parseForView('a.mpf', enc.encode(t.replace('G55 G0 Z60', 'G55 G0 X0\nG1 Z-1\nX9\nG0 Z60')), { dialect: 'siemens', lathe: false, seats: { G54: [0, 0, 0], G55: [80, 0, 5] } } as never).nc!;
  expect([cuts(two).at(-1), seatRows(two)!.map((r) => [r.name, ...r.at])]).toEqual([[89, 0, 4], [['G54', 0, 0, 0], ['G55', 80, 0, 5]]]);
});
