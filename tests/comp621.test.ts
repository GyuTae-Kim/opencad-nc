/**
 * 621차: 밀링의 깎기가 반경 보정으로 옮긴 길을 깎는다(src/sim/via.ts · src/comp.ts). 답은 도면의 윤곽과, 공구 반지름만큼 옮긴 길을 손으로 적어 보정 없이 깎은 것이다.
 * 표에서 지은 무작위 윤곽으로 견준 것은 README 621차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { splitNc } from '../src/app/split';
import { ncCompPath } from '../src/comp';
import type { NcProgram } from '../src/model';
import { moveMapped } from '../src/restart';
import { gridFor, type HeightGrid } from '../src/sim/grid';
import { cutSpeeds, cutStages, type SimLoad } from '../src/sim/load';
import type { SimRequest, SimUpdate } from '../src/sim/protocol';
import { SimRunner } from '../src/sim/runner';
import { compPlan, fromVia, toVia, viaOf, viaPoint, widenMoves, type CompAs, type CompPlan } from '../src/sim/via';

const read = (text: string, dialect = 'fanuc', name = 'a.nc'): NcPayload => parseForView(name, new TextEncoder().encode(text), (name === 'a.nc' ? { dialect } : {}) as never).nc!;
interface With {
  as?: CompAs;
  machine?: Record<string, number>;
  kind?: 'flat' | 'ball' | 'drill';
}
const planOf = (nc: NcPayload, o: With = {}): CompPlan => compPlan(nc, { tool: () => ({ radius: 5, kind: o.kind ?? 'flat', sure: true }), machine: (s) => o.machine?.[s] ?? null, as: o.as ?? null });
const why = (text: string, o: With = {}, dialect?: string, name?: string): string => planOf(read(text, dialect, name), o).steps.map((s) => `${s.why} ${s.radius}`).join(', ');

const BOX = { min: [-30, -30, -10], max: [60, 40, 0] } as const;
/** 워커에게 끝까지 깎게 한다. 자루가 날보다 굵어 벽을 따라가면 닿는다 */
function cut(nc: NcPayload, o: With = {}): { height(x: number, y: number): number; h: Float32Array; load: SimLoad; last: SimUpdate; hits: number[] } {
  const m = nc.moves;
  const via = viaOf(nc, planOf(nc, o))?.via;
  const moves = { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep };
  const spec = gridFor({ min: [...BOX.min], max: [...BOX.max] }, 180);
  const tool = { kind: 'flat', diameter: 10, corner: 0, angle: 118, fluteLen: 2, shankDia: 13 } as const;
  const steps: (() => void)[] = [];
  const got: SimUpdate[] = [];
  const runner = new SimRunner((r) => void (r.type === 'update' && got.push(r)), (run) => steps.push(run), 1e9);
  runner.handle({ type: 'init', gen: 1, moves, grid: spec, tools: [{ number: 1, tool }], defaultTool: tool, mode: 'stock', rapidTol: 0.01, checkpointBytes: 0, quiet: true, target: { move: m.count, frac: 0 }, load: { speed: cutSpeeds(m, nc.arcs, nc.timeline), marks: Float64Array.of(0, m.count / 2, m.count), stages: cutStages(m), mm: 1, spindle: m.spindle.slice() }, ...(via ? { via } : {}) } satisfies SimRequest);
  while (steps.length) steps.shift()!();
  const { h } = (runner as unknown as { st: { grid: HeightGrid } }).st.grid;
  return { h, height: (x, y) => h[Math.round((y - spec.y0) / spec.dy) * spec.nx + Math.round((x - spec.x0) / spec.dx)]!, load: got.find((r) => r.load)!.load!, last: got[got.length - 1]!, hits: [...(got.findLast((r) => r.hits)?.hits?.move ?? [])] };
}

const HEAD = 'G21 G90 G17 G54\n(T1 D10 FLAT END MILL)\nT1 M6\nS3000 M3\n';
/** 네모 40 × 20의 바깥: 도면의 윤곽과, 공구 반지름 5만큼 옮긴 길(귀는 반지름 5의 원호) */
const OUTLINE = 'G0 X-20. Y-20. Z5.\nG1 Z-3. F300.\nG41 D1 X0. Y-10. F500.\nY20.\nX40.\nY0.\nX10.\nG40\nG0 Z5.\nX-20. Y-20.\nM30\n';
const CENTER = 'G0 X-20. Y-20. Z5.\nG1 Z-3. F300.\nX-5. Y-10. F500.\nY20.\nG2 X0. Y25. R5.\nG1 X40.\nG2 X45. Y20. R5.\nG1 Y0.\nG2 X40. Y-5. R5.\nG1 X10.\nG0 Z5.\nX-20. Y-20.\nM30\n';

describe('621차: 보정을 켠 길로 깎기', () => {
  it('윤곽을 적고 G41을 켠 것과 옮긴 길을 적은 것은 같은 모양 · 같은 양이고, 벽은 도면의 윤곽에 있다', () => {
    const nc = read(`${HEAD}G10 L12 P1 R5.\n${OUTLINE}`);
    const [a, b] = [cut(nc), cut(read(HEAD + CENTER))];
    expect(a.h.reduce((n, v, i) => Math.max(n, Math.abs(v - b.h[i]!)), 0)).toBeLessThan(0.001);
    expect([[-0.6, 10], [0.6, 10], [20, 19.4], [20, 20.6], [39.4, 1], [10, 0.6], [10, -0.6]].map(([x, y]) => a.height(x!, y!))).toEqual([-3, 0, 0, -3, 0, 0, -3]);
    const [p, q] = [a.load, b.load];
    expect([p.volume, p.tools[0]!.side!.usual!, p.tools[0]!.side!.depth!.value].map((v, k) => v / [q.volume, q.tools[0]!.side!.usual!, q.tools[0]!.side!.depth!.value][k]!).every((r) => Math.abs(r - 1) < 0.01)).toBe(true);
    // G40 다음의 Z만 움직이는 급속은 옮긴 자리에서 곧게 올라가므로 벽을 긁지 않는다
    expect([a.last.events, a.last.at, a.last.target]).toEqual([[], { move: nc.moves.count, frac: 0 }, { move: nc.moves.count, frac: 0 }]);
    // 이동 번호는 프로그램의 것이다: 자루가 닿은 줄은 내려가는 줄, 들어가는 줄, 윤곽을 도는 넷
    expect([...new Set(a.hits.map((i) => nc.moves.line[i]! + 1))]).toEqual([7, 8, 9, 10, 11, 12]);
    expect([p.tools[0]!.side!.peak!.move, p.tools[0]!.side!.depth!.move].every((i) => i < nc.moves.count)).toBe(true);
  });

  it('얼마를 옮길지: 적은 값 · 기계에 넣은 값 · 고른 것 · 길의 꼴의 차례이고, 모르면 옮기지 않는다', () => {
    const round = (x: string): string => HEAD + OUTLINE.replace('Y20.\nX40.', x);
    const convex = 'Y18.\nG2 X2. Y20. R2.\nG1 X40.';
    const concave = 'Y17.\nG3 X-3. Y20. R3.\nG1 Y30.\nX40.';
    expect([
      why(`${HEAD}G10 L12 P1 R4.9\n${OUTLINE}`, { machine: { D1: 1 }, as: 'center' }),
      why(HEAD + OUTLINE.replace('D1', 'D0')),
      why(HEAD + OUTLINE, { machine: { D1: 0.05 } }),
      why(HEAD + OUTLINE, { machine: { D1: 0.05 }, as: 'outline' }),
      why(HEAD + OUTLINE, { as: 'center' }),
      why(HEAD + OUTLINE),
      why(round(convex)),
      why(round(concave)),
      // 바깥도 안쪽도 작으면 어긋나므로 모른다. 원뿔 끝의 공구는 원호로도 모른다
      why(round(`${convex.replace('X40.', 'X30.')}\nG3 X33. Y23. R3.\nG1 X40. Y23.`)),
      why(round(convex), { kind: 'drill' }),
      why(HEAD + OUTLINE, { kind: 'drill', as: 'outline' }),
    ]).toEqual(['given 4.9', 'given 0', 'machine 0.05', 'chosen 5', 'chosen 0', 'ask 0', 'convex 5', 'concave 0', 'ask 0', 'cone 0', 'cone 0']);
    // Heidenhain: 공구 표의 반지름은 공구의 반지름이다. DR은 더한다
    const h = 'BEGIN PGM A MM\nTOOL CALL 1 Z S1000 DR+0.5\nL X-20 Y-20 Z-3 R0 F500\nL X+0 RL\nL Y+20\nL Z+50 R0 FMAX\nEND PGM A MM';
    expect([why(h, {}, '', 'a.h'), why(h, { machine: { T1: 6 } }, '', 'a.h'), why(h.replace('TOOL CALL 1', 'TOOL DEF 1 L+0 R+4\nTOOL CALL 1'), {}, '', 'a.h')]).toEqual(['table 5.5', 'machine 6.5', 'given 4.5']);
  });

  it('고정 사이클의 구멍은 옮기지 않고, 옮기지 않는 프로그램은 목록을 만들지 않는다', () => {
    const nc = read(`${HEAD}G10 L12 P1 R5.\n${OUTLINE.replace('G40\nG0 Z5.\n', 'G0 Z5.\nG81 X20. Y10. Z-5. R2. F100.\nG80\nG40\n')}`);
    const plan = planOf(nc);
    const v = viaOf(nc, plan)!.via;
    const hole = [...nc.moves.kind].lastIndexOf(3);
    expect([plan.steps.map((s) => s.radius), viaPoint(v, { move: hole, frac: 1 }).map((x) => Math.round(x))]).toEqual([[5], [20, 10, -5]]);
    const bare = read(HEAD + CENTER);
    expect([viaOf(bare, planOf(bare)), viaOf(read(HEAD + OUTLINE), planOf(read(HEAD + OUTLINE)))]).toEqual([null, null]);
  });

  it('프로그램을 자르거나 이어도 보정 구간은 같은 줄에 있고, 단위가 바뀐 토막에서는 반지름도 바뀐다', () => {
    const nc = read(`${HEAD}G10 L12 P1 R5.\n${OUTLINE.replace('M30\n', '')}M0\n${OUTLINE}`);
    const lines = (of: NcPayload): [number, number][] => of.compRuns!.map((r) => [of.moves.line[r.first]! + 1, of.moves.line[r.end - 1]! + 1]);
    const stop = [...nc.moves.line].findIndex((l) => l >= 16);
    const [head, tail] = splitNc(nc, { move: stop, clear: -1 });
    expect([lines(nc), lines(head), lines(tail)]).toEqual([[[8, 12], [19, 23]], [[8, 12]], [[19, 23]]]);
    expect([viaOf(tail, planOf(tail))!.via.at.length - 1, cut(tail).height(0.6, 10), cut(tail).height(-0.6, 10)]).toEqual([tail.moves.count, 0, -3]);
    // 앞 토막은 자른 데까지, 뒤에 붙인 것은 붙인 자리부터
    const joined = moveMapped(nc, tail, { line: 16, at: 16, move: stop } as never);
    expect([joined.compRuns!.map((r) => r.first), joined.compRuns!.map((r) => r.end)]).toEqual([nc.compRuns!.map((r) => r.first), nc.compRuns!.map((r) => r.end)]);
    const inch = read(`G21 G90 G17\n(T1 D10 FLAT END MILL)\nT1 M6\nG0 X0. Y0. Z5.\nG1 Z-1. F300.\nX10.\nM0\nG20\nG55\nG10 L12 P1 R.2\nG0 X0. Y0. Z1.\nG1 Z-.1 F10.\nG41 D1 X1. Y0.\nY1.\nG40 X2.\nM30\n`);
    const at = [...inch.moves.line].findIndex((l) => l > 6);
    expect(splitNc(inch, { move: at, clear: -1 })[1].compRuns!.map((r) => [Math.round(r.radius * 1e6) / 1e6, r.first])).toEqual([[splitNc(inch, { move: at, clear: -1 })[1].units === 'inch' ? 0.2 : 5.08, inch.compRuns![0]!.first - at]]);
  });

  it('재생 자리는 이동을 간 몫으로 바꾸고, 급속은 원호로 돌지 않으며, 역시간의 이송은 옮긴 길의 길이를 따른다', () => {
    const nc = read(`${HEAD}G10 L12 P1 R5.\n${OUTLINE}`);
    const v = viaOf(nc, planOf(nc))!.via;
    const up = [...nc.moves.line].indexOf(8);
    // Y20 줄: X-5에서 30을 올라가 귀를 도는 원호(반지름 5의 1/4)까지
    const all = 30 + (5 * Math.PI) / 2;
    const at = (frac: number): string => viaPoint(v, { move: up, frac }).map((x) => x.toFixed(2)).join(' ');
    expect([at(0), at(30 / all), at((30 + (5 * Math.PI) / 4) / all)]).toEqual(['-5.00 -10.00 -3.00', '-5.00 20.00 -3.00', `${(-5 * Math.SQRT1_2).toFixed(2)} ${(20 + 5 * Math.SQRT1_2).toFixed(2)} -3.00`]);
    const back = [0.1, 0.5, 0.95].map((frac) => fromVia(v, toVia(v, { move: up, frac })));
    expect(back.map((p) => [p.move, +p.frac.toFixed(9)])).toEqual([[up, 0.1], [up, 0.5], [up, 0.95]]);
    const quick = read(`${HEAD}G10 L12 P1 R5.\n${OUTLINE.replaceAll('G1 ', 'G0 ')}`);
    const w = viaOf(quick, planOf(quick))!.via;
    expect([[...w.kind].every((k) => !k), w.of.length > quick.moves.count, widenMoves({ ...quick.moves, arcCenter: quick.arcs.center, arcPlane: quick.arcs.plane, arcSweep: quick.arcs.sweep }, w).flags.length]).toEqual([true, true, w.of.length]);
    // Y20의 20 mm를 1분에: 귀까지 도는 길은 더 길다
    const inverse = cut(read(`${HEAD}G10 L12 P1 R5.\nG0 X-20. Y-20. Z5.\nG1 Z-3. F300.\nG41 D1 X0. Y0. F500.\nG93 Y20. F1.\nG94 X40. F500.\nG40 X60. Y40.\nM30\n`)).load;
    expect(inverse.tools[0]!.side!.cut!.conds.map((c) => Math.round(c.feed * 10) / 10)).toContain(Math.round((20 + (5 * Math.PI) / 2) * 10) / 10);
  });

  it('보정 경로: 끈 뒤와 켠 뒤의 Z는 곧게 오르내린다. LinuxCNC는 전처럼 끈 다음 이동에서 나온다', () => {
    const path = (text: string, dialect: string): string[] => {
      const nc = read(text, dialect);
      const c = ncCompPath({ ...nc, arcs: nc.arcs, compRuns: nc.compRuns!.map((r) => ({ ...r, radius: 5 })) } as unknown as NcProgram);
      return Array.from({ length: c.count }, (_, k) => [...c.points.subarray(k * 6, k * 6 + 6)].map((x) => +x.toFixed(3)).join(' '));
    };
    const text = `${HEAD}G0 X-20. Y0. Z5.\nG41 D1\nG1 Z-3. F300.\nX0. Y0.\nY20.\nG40\nG0 Z50.\nX-20.\nM30\n`;
    expect(path(text, 'fanuc')).toEqual(['-20 0 5 -20 0 -3', '-20 0 -3 -5 0 -3', '-5 0 -3 -5 20 -3', '-5 20 -3 -5 20 50', '-5 20 50 -20 20 50']);
    expect(path(text, 'linuxcnc').at(-1)).toBe('-5 20 -3 0 20 50');
    // 끄고 Z만 움직인 뒤 다시 켜면 옮긴 자리에서 이어 들어간다
    expect(path(text.replace('X-20.\nM30', 'G41 D1 X-30. Y0.\nY10.\nG40 X-50.\nM30'), 'fanuc').slice(3, 6)).toEqual(['-5 20 -3 -5 20 50', '-5 20 50 -35 0 50', '-35 0 50 -35 10 50']);
  });
});
