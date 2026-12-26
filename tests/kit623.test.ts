/** 623차: 공구 준비표와 수명(src/kit.ts). 답은 이송과 좌표에서 손으로 셈한 것이다 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { idOf, needsOf, passOf, planOf, pocketsOf, slid, spent, toolsFor, usesOf } from '../src/kit';
import { gridFor } from '../src/sim/grid';
import { cutSpeeds, cutStages } from '../src/sim/load';
import type { SimHits, SimResponse } from '../src/sim/protocol';
import { SimRunner } from '../src/sim/runner';
import type { SimTool, SimToolRow } from '../src/sim/tool';
import { compPlan, viaOf } from '../src/sim/via';

const read = (text: string): NonNullable<ReturnType<typeof parseForView>['nc']> => parseForView('a.nc', new TextEncoder().encode(text), { dialect: 'fanuc' }).nc!;
/** 토막마다 [갈 줄(프로그램의 첫 이동은 자리를 다 안 뒤의 것이다), 좋은 정도, 초, 구멍] */
const pieces = (text: string, tool = 1): number[][] => {
  const nc = read(text);
  return usesOf(nc).find((u) => u.tool === tool)!.pieces.map((p) => [nc.moves.line[p.at]! + 1, p.rank, Math.round(p.sec * 100) / 100, p.holes]);
};

describe('공구마다 쓰는 양과 갈 자리', () => {
  it('급속으로 소재에서 나온 데마다 나누고, 휴지와 급속은 세지 않으며, 같은 높이에서 옮기는 급속에서는 나누지 않는다', () => {
    // 7 mm를 F100으로(4.2초), 100 mm를 F600으로(10초)
    expect(pieces('G21 G90\nT1 M6\nS1000 M3\nG0 X0 Y0 Z50.\nZ2.\nG1 Z-5. F100\nX100. F600\nG4 P5000\nG0 Z2.\nY20.\nG1 Z-5. F100\nX0 F600\nG0 Z50.\nM30')).toEqual([[5, 2, 14.2, 0], [10, 1, 14.2, 0]]);
    // 끝까지 내린 채 옆으로 급속: 한 토막. 이송으로 올라와도 급속으로 옮기면 나뉜다
    expect(pieces('G21 G90\nT1 M6\nG0 X0 Y0 Z2.\nG1 Z-3. F300\nX50.\nG0 Y5.\nG1 X0\nG1 Z5. F1000\nG0 X100.\nG1 Z-3. F300\nX150.\nG0 Z5.\nM30')).toEqual([[4, 2, 21.48, 0], [9, 1, 11.6, 0]]);
  });

  it('구멍은 쪼아 뚫어도 하나가 한 토막이고, 사이클의 가운데와 되풀이하는 줄은 갈기 나쁜 자리다. 다시 부르면 이어서 센다', () => {
    const text = 'G21 G90\nT2 M6\nG0 X0 Y0 Z50.\nG99 G83 Z-20. R2. Q5. F100\nX10.\nG80\nT1 M6\nG0 X0 Y0 Z2.\nG1 Z-1. F60\nT2 M6\nG0 X50. Y0 Z2.\nG81 Z-10. R2. F120\nG80\nG0 Z50.\nM30';
    expect(pieces(text, 2).map(([line, rank, , holes]) => [line, rank, holes])).toEqual([[4, 2, 1], [5, 0, 1], [11, 2, 1]]);
    const sub = 'O1\nG21 G90\nT1 M6\nG0 X0 Y0 Z2.\nM98 P2 L3\nM30\nO2\nG91 G0 X10.\nG90 G1 Z-3. F300\nG0 Z2.\nM99';
    expect(pieces(sub)).toEqual([[8, 2, 1, 0], [8, 0, 1, 0], [8, 0, 1, 0]]);
    const nc = read(sub);
    expect(usesOf(nc)[0]!.pieces.map((p) => passOf(nc.moves, p.at))).toEqual([1, 2, 3]);
  });

  it('반경 보정을 켠 이동은 옮긴 길의 길이와 시간이다. 역시간은 블록의 시간 그대로다', () => {
    const nc = read('G21 G90\nT1 M6 (D10 END MILL)\nG0 X-20. Y-20. Z-1.\nG41 D1 G1 X0 Y-10. F600\nY40.\nX60.\nY0\nX-10.\nG40 X-20. Y-20.\nG0 Z50.\nM30');
    const { via } = viaOf(nc, compPlan(nc, { tool: () => ({ radius: 5, kind: 'flat', sure: true }), machine: () => null, as: 'outline' }))!;
    const [u] = usesOf(nc, via);
    // 네모 60 × 40의 바깥을 5만큼 떨어져 돈다: 귀 셋을 둥글게, 들어가고 나오는 길
    const len = Math.hypot(15, 10) + 50 + 60 + 40 + 70 + 3 * (Math.PI / 2) * 5 + Math.hypot(10, 15);
    expect(u!.len).toBeCloseTo(len, 2);
    expect(u!.sec).toBeCloseTo(len / 10, 3);
    expect(usesOf(read('G21 G90\nT1 M6\nG0 X0 Y0 Z0\nG93 G1 X10. F2.\nX20. F4.\nG94 X30. F100\nM30'))[0]!.sec).toBeCloseTo(51, 3);
  });

  it('수명이 길면 부품 몇 개마다, 짧으면 가장 적은 공구로 되는 좋은 자리에서 간다', () => {
    expect(planOf([3, 2], [2, 1], 10)).toEqual({ share: 0.5, every: 2, per: 1, cuts: [], over: [] });
    expect(planOf([5, 5], [2, 1], 10)).toMatchObject({ every: 1, per: 1 });
    // 둘째 공구는 2나 3에서 시작할 수 있다: 공구를 부르는 자리(2)를 고른다
    expect(planOf([3, 3, 3, 3], [2, 1, 2, 1], 9)).toMatchObject({ every: 0, per: 2, cuts: [2] });
    expect(planOf([3, 3, 3, 3], [2, 1, 1, 1], 9)).toMatchObject({ per: 2, cuts: [3] });
    // 혼자서 수명을 넘는 길은 새 공구로 시작하고 그 뒤에도 새 공구다
    expect(planOf([1, 25, 1], [2, 1, 1], 10)).toMatchObject({ per: 5, cuts: [1, 2], over: [1] });
    expect(planOf([0, 0], [2, 0], 10)).toBeNull();
    expect(spent({ sec: 90, len: 2, holes: 3 }, 'min', true)).toBe(1.5);
    expect(spent({ sec: 90, len: 2, holes: 3 }, 'len', true)).toBeCloseTo(50.8, 9);
  });

  it('만들 개수에 드는 공구: 앞 프로그램에서 남은 몫을 이어 쓴다', () => {
    expect(toolsFor([[10, 0.3, 1]])).toBe(4);
    // 셋째 공구에 0.1이 남아 둘째 프로그램의 첫 부품을 만든다
    expect(toolsFor([[3, 0.9, 1], [2, 0.1, 1]])).toBe(4);
    expect(toolsFor([[2, 1.5, 2], [1, 0.1, 1]])).toBe(5);
    expect(toolsFor([[7, 0, 0]])).toBe(0);
  });

  it('이름과 지름으로 같은 공구를 알아본다. 단위가 달라도 같고, 번호만 아는 것은 번호뿐이다', () => {
    const row = (number: number, diameter: number, more: Partial<SimToolRow> = {}): SimToolRow => ({ number, tool: { kind: 'flat', diameter, corner: 0, angle: 118 }, diameterFrom: 'file', kindFrom: 'file', teeth: 0, file: {}, ...more });
    expect(idOf(row(1, 25.4), 'End  Mill', 'mm')).toEqual(idOf(row(7, 1), 'END MILL', 'inch'));
    expect(idOf(row(1, 10), 'END MILL', 'mm').id).not.toBe(idOf(row(1, 12), 'END MILL', 'mm').id);
    expect(idOf(row(1, 10), undefined, 'mm').by).toBe('size');
    expect(idOf(row(3, 6, { diameterFrom: 'default', kindFrom: 'default' }), 'T3', 'mm')).toEqual({ id: 'T3', by: 'number' });
    // 한 프로그램이 같은 공구를 두 번호로 부르면 자리도 둘
    expect(pocketsOf([['a', 'a', 'b'], ['a', 'c']])).toBe(4);
  });
});

describe('필요한 날 길이와 나온 길이', () => {
  const cut = (text: string, tools: Record<number, SimTool>): ReturnType<typeof needsOf> => {
    const nc = read(text);
    const m = nc.moves;
    const grid = gridFor({ min: [0, 0, -20], max: [60, 40, 0] }, 120);
    const cell = Math.max(grid.dx, grid.dy);
    const rows = Object.entries(tools).map(([n, tool]) => ({ number: Number(n), tool: slid(tool, cell, tool.kind === 'drill') }));
    const out: SimResponse[] = [];
    const queue: (() => void)[] = [];
    new SimRunner((x) => void out.push(x), (run) => void queue.push(run), 1e9).handle({
      type: 'init', gen: 1, grid, mode: 'depth', rapidTol: 0.01, checkpointBytes: 0, quiet: true, target: { move: m.count, frac: 0 },
      moves: { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep },
      tools: rows, defaultTool: rows[0]!.tool,
      load: { speed: cutSpeeds(m, nc.arcs, nc.timeline), marks: Float64Array.of(0, m.count), stages: cutStages(m), mm: 1, spindle: m.spindle.slice() },
    });
    while (queue.length) queue.shift()!();
    let hits: SimHits | null = null;
    for (const x of out) if (x.type === 'update') hits = x.hits ?? hits;
    const load = out.flatMap((x) => (x.type === 'update' && x.load ? [x.load] : []))[0]!;
    return needsOf(load, [...(hits?.move ?? [])].map((mv, k) => [m.tool[mv]!, hits!.part[k]!, hits!.depth[k]!] as const), rows, cell);
  };
  const mill = (more: Partial<SimTool> = {}): SimTool => ({ kind: 'flat', diameter: 8, corner: 0, angle: 118, ...more });

  it('두 층으로 판 홈은 한 층만큼의 날과 홈 깊이만큼 나온 길이가 든다. 굵은 자루는 홈 깊이만큼의 날이 든다', () => {
    const groove = 'G21 G90\nT1 M6\nS1000 M3\nG0 X10. Y20. Z5.\nG1 Z-3. F200.\nX50. F600.\nG0 Z5.\nX10.\nG1 Z-6. F200.\nX50. F600.\nG0 Z20.\nM30';
    const got = cut(groove, { 1: mill({ holderDia: 30, fluteLen: 40, holderAt: 50 }) }).get(1)!;
    expect(got.flute).toBeCloseTo(3, 3);
    expect(got.reach).toBeCloseTo(6, 3);
    const thick = cut(groove, { 1: mill({ shankDia: 12 }) }).get(1)!;
    expect(thick.flute).toBeCloseTo(6, 3);
    // 홀더의 지름을 모르면 재지 못한다
    expect(thick.reach).toBeNull();
  });

  it('쪼아 뚫는 드릴은 한 번에 내려가는 깊이가 아니라 구멍 깊이만큼의 날이 든다', () => {
    const got = cut('G21 G90\nT1 M6\nS1000 M3\nG0 X30. Y20. Z5.\nG99 G83 Z-15. R2. Q4. F100.\nG80\nG0 Z20.\nM30', { 1: { kind: 'drill', diameter: 8, corner: 0, angle: 118 } }).get(1)!;
    expect(got.flute).toBeCloseTo(15, 2);
  });

  it('곧장 내려가는 절입에 앞 공구의 절입이 넘어오지 않는다', () => {
    // T2의 길 36 mm는 토막(지름 12의 1/4)의 경계에서 꼭 끝난다
    const got = cut('G21 G90\nT2 M6\nS1000 M3\nG0 X10. Y10. Z5.\nG1 Z-6. F200.\nX46. F600.\nG0 Z5.\nT1 M6\nG0 X10. Y30.\nG1 Z-1.5 F200.\nX50. F600.\nG0 Z20.\nM30', { 1: mill(), 2: mill({ diameter: 12 }) });
    expect(got.get(2)!.flute).toBeCloseTo(6, 3);
    expect(got.get(1)!.flute).toBeCloseTo(1.5, 3);
  });
});
