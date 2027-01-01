/**
 * 646차: 파일의 첫 급속이 온 자리가 소재 안인가, 소재의 바닥보다 아래로 내린 날의 물린 단면. 답은 손셈이다.
 * 무작위로 지은 프로그램과 공구를 정의에서 바로 낸 답과 견준 것은 README 646차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { chainNcFiles } from '../src';
import { parseForView } from '../src/app/payload';
import { measureBites, type Bites } from '../src/sim/bite';
import { SimEngine, type SimMoves } from '../src/sim/engine';
import { HeightGrid, gridFor } from '../src/sim/grid';
import { looseRapid, sureBox } from '../src/sim/guess';
import { rapidEventRows } from '../src/sim/setup';
import { prepareTool } from '../src/sim/tool';
import { sourceLine } from '../src/text';

const enc = new TextEncoder();
type Nc = NonNullable<ReturnType<typeof parseForView>['nc']>;
const read = (t: string | Uint8Array, name = 'a.nc', over: object = { dialect: 'fanuc', lathe: false }): Nc => parseForView(name, typeof t === 'string' ? enc.encode(t) : t, over as never).nc!;
const HEAD = 'G21 G17 G90 G54\nT1 M6\nS1000 M3\n';
const TAIL = 'G1 X30. F200.\nY30.\nX10.\nG0 Z80.\nM30\n';
const cutter = prepareTool({ kind: 'flat', diameter: 10, corner: 0, angle: 118 });
/** 소재는 40 × 40, 윗면 0, 두께 10. guess면 소재를 어림했다고 한다 */
function engine(nc: Nc, guess = false): SimEngine {
  const { moves: m, arcs } = nc;
  const moves: SimMoves = { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep, entry: nc.entry !== undefined, ...(guess ? { guess: sureBox(m, () => 5) } : {}) };
  return new SimEngine(moves, new HeightGrid(gridFor({ min: [0, 0, -10], max: [40, 40, 0] }, 160)), () => cutter);
}
/** [줄(1부터), 깊이]: 급속이 소재를 지난 줄 */
function hits(text: string, guess = false): [number, number][] {
  const nc = read(text);
  const e = engine(nc, guess);
  e.advance({ move: nc.moves.count, frac: 0 });
  return rapidEventRows(e.events, nc.moves.line, [], undefined, Infinity, nc.entry, (i) => looseRapid(e.moves, i, 5, 0, 0.01)).rows.map((r) => [r.line + 1, Math.round(r.depth * 1e3) / 1e3]);
}

describe('파일의 첫 급속', () => {
  it('온 자리가 소재 안이면 그 줄을 말한다: 두 줄로 · 한 줄로 · Z를 먼저 · 사이클의 R점으로', () => {
    const list = ['G0 X20. Y20.\nG43 H1 Z-3.\n', 'G0 G43 H1 X20. Y20. Z-3.\n', 'G0 G43 H1 Z-3.\nX20. Y20.\n', 'G0 X20. Y20.\nG98 G81 Z-8. R-3. F100.\nG80\n'];
    expect(list.map((t) => hits(HEAD + t + TAIL))).toEqual([[[5, 3]], [[4, 3]], [[5, 3]], [[5, 3]]]);
  });
  it('밖에서 내려와 옆으로 들어가는 것, 옆면에 꼭 맞닿은 것, 이송으로 내려간 것, 높이를 적지 않은 것은 걸지 않는다', () => {
    const list = ['G0 X-20. Y20.\nG43 H1 Z-3.\n', 'G0 X-5. Y20.\nG43 H1 Z-3.\n', 'G0 X20. Y20.\nG1 Z-3. F90.\n', 'G0 X20. Y20.\n', 'G0 X20. Y20.\nG43 H1 Z0.\n', 'G0 X20. Y20.\nG43 H1 Z50.\nG1 Z-3. F90.\n'];
    expect(list.map((t) => hits(HEAD + t + TAIL))).toEqual(list.map(() => []));
    // 겉모습이 같은 진짜: 소재의 가장자리에 1 mm 걸침, G28 뒤에 같은 자리로, 둘째 급속이 같은 자리로
    expect(['G0 X-4. Y20.\nG43 H1 Z-3.\n', 'G91 G28 Z0.\nG90 G0 X-4. Y20.\nG43 H1 Z-3.\n', 'G0 X-4. Y20.\nG43 H1 Z50.\nZ-3.\n'].map((t) => hits(HEAD + t + TAIL))).toEqual([[[5, 3]], [[6, 3]], [[6, 3]]]);
  });
  it('소재를 어림했으면 틀림없이 깎는 데로 내려온 것만 말한다: 어림한 소재는 밖에서 들어가는 길까지 담는다', () => {
    const at = (x: number, head = '', shut = 'Y20.\n'): string => `${HEAD}${head}G90 G0 X${x}. Y20.\nG43 H1 Z-3.\nG1 X30. F200.\nY30.\nX5.\nY5.\nX30.\n${shut}G0 Z80.\nM30\n`;
    expect([hits(at(5), true), hits(at(15), true), hits(at(5), false), hits(at(5, 'G91 G28 Z0.\n'), true), hits(at(15, 'G91 G28 Z0.\n'), true)]).toEqual([[], [[5, 3]], [[5, 3]], [], [[6, 3]]]);
    // 655차: 고리를 닫지 않은 길은 밖에서 ㄱ자로 꺾어 들어왔다 나간 것일 수 있다(소재가 Y25 위에만 있어도 이 길이 된다): 틀림없다고 하지 않는다
    expect(hits(at(15, '', ''), true)).toEqual([]);
  });
  it('되감아 다시 깎아도 한 번이고, 급속의 색으로 표시한다', () => {
    const nc = read(`${HEAD}G0 X20. Y20.\nG43 H1 Z-3.\n${TAIL}`);
    const e = engine(nc);
    e.advance({ move: 0, frac: 0.5 });
    e.advance({ move: 2, frac: 0 });
    e.advance({ move: 0, frac: 0 });
    expect([e.events, e.grid.mark.some((v) => v)]).toEqual([[], false]);
    e.advance({ move: 0, frac: 0.1 });
    e.advance({ move: nc.moves.count, frac: 0 });
    expect([e.events, e.grid.mark[e.grid.spec.nx * 80 + 80]]).toEqual([[{ move: -1, depth: 3 }], 1]);
  });
  it('해석기가 적는 줄: Heidenhain과 Sinumerik도 같고, 이은 작업은 처음 프로그램의 것이며, 자리를 끝내 모르면 적지 않는다', () => {
    const hei = 'BEGIN PGM A MM\nTOOL CALL 1 Z S1000\nL X+20 Y+20 R0 FMAX\nL Z-3 R0 FMAX M3\nL X+30 R0 F200\nM30\nEND PGM A MM\n';
    const own = `${HEAD}G0 X20. Y20.\nG43 H1 Z-3.\n${TAIL}`;
    expect([read(hei, 'a.h', {}).entry, read(own.replace('T1 M6', 'T1 D1 M6').replace('G43 H1 ', ''), 'a.mpf', { dialect: 'siemens', lathe: false }).entry, read(`${HEAD}G0 X20.\nG43 H1 Z-3.\n${TAIL}`).entry]).toEqual([3, 4, undefined]);
    const two = read(chainNcFiles([[{ name: 'a.nc', bytes: enc.encode(own) }], [{ name: 'b.nc', bytes: enc.encode(own) }]]));
    expect(sourceLine(two.source, two.entry!)).toBe('G43 H1 Z-3.');
  });
});

describe('소재의 바닥보다 아래로 내린 날', () => {
  const run = (kind: string, diameter: number, pts: number[][], extra: object = {}): Bites => {
    const n = pts.length - 1;
    const g = measureBites({ moves: { count: n, kind: new Uint8Array(n).fill(1), points: Float64Array.from(pts.flat()), tool: new Int32Array(n), flags: new Uint16Array(n), arc: new Int32Array(n).fill(-1), arcCenter: new Float64Array(0), arcPlane: new Uint8Array(0), arcSweep: new Float64Array(0) }, grid: gridFor({ min: [0, 0, -10], max: [40, 40, 0] }, 320), tools: [], defaultTool: { kind, diameter, corner: 0, angle: 90, ...extra } as never });
    for (;;) {
      const r = g.next();
      if (r.done) return r.value;
    }
  };
  /** 소재 한가운데를 지나는 토막 */
  const middle = (b: Bites): number => Array.from(b.from).findIndex((_, k) => b.from[k]! <= 0.5 && b.to[k]! > 0.5);
  it('두께 10을 12까지 내려도 단면과 깊이는 10까지 내린 것과 같다. 둥근 날은 바닥 위의 몫만 센다', () => {
    const slot = (z: number, kind = 'flat', extra = {}): number[] => ((b, k) => [b.area[k]!, b.depth[k]!, b.high[k]!, b.skin[k]!].map((v) => Math.round(v * 100) / 100))(...((b): [Bites, number] => [b, middle(b)])(run(kind, 8, [[-6, 20, z], [46, 20, z]], extra)));
    expect([slot(-10), slot(-12), slot(-14)]).toEqual([[80, 10, 10, 125.66], [80, 10, 12, 125.66], [80, 10, 14, 125.66]]);
    // 볼 지름 8이 반지름만큼 더 내려가면 소재 안에서는 온 폭의 옆날이다. 2만큼 내려가면 끝의 둥근 데 가운데 2가 바닥 밑이다
    expect(slot(-14, 'ball', { corner: 4 }).slice(0, 3)).toEqual([80, 10, 14]);
    const [area] = slot(-12, 'ball', { corner: 4 });
    // 참: 날의 옆모습(z ≥ −12 + 4 − √(16 − s²))과 −10 ~ 0이 겹친 넓이
    let truth = 0;
    for (let s = -4 + 5e-4; s < 4; s += 1e-3) truth += Math.min(10, 12 - 4 + Math.sqrt(16 - s * s)) * 1e-3;
    expect([Math.abs(area! - truth) < 0.6, truth < 79.5]).toEqual([true, true]);
  });
  it('뚫고 나간 뒤에는 바닥이 누르지 않는다', () => {
    const b = run('flat', 8, [[20, 20, -9], [20, 20, -13]]);
    const at = (z: number): number => Math.round(b.push[Array.from(b.to).findIndex((v) => -9 - 4 * v < z)]! * 10) / 10;
    expect([at(-9.1) > 49 && at(-9.1) < 52, at(-11.5), at(-12.9)]).toEqual([true, 0, 0]);
  });
});
