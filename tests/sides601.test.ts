/**
 * 601차: 떼어 낸 틀(탭으로만 붙은 틀)의 바깥을 옆 물림이 얕게 지날 때(src/sim/sides.ts frame), 점에 닿는 이동만 훑기(shape.ts Runner.near).
 *
 * 부품은 60 × 40 × 20이고 앞면(y 0)에 X로 가로지른 홈(z −12 ~ −8, 깊이 6)이 있다. 소재는 네 옆으로 15씩 크고, 위에서 날 4로 둘레를 따라 틀을 떼어 낸다.
 * 앞면을 위로 세운 물림의 좌표는 (x, z + 20, −y)이다. 앞면에서 8 떨어져 지나는 이동은 틀(앞면에서 4 ~ 15)을 8까지만 깎는다 — 남은 4 × 4 × 90은 틀이지 부품에 남은 살이 아니다
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { goalSetup, goalTurns, type GoalPlace, type ShapeDoc } from '../src/app/shape-setup';
import { MAX_GRID_NODES, gridFor } from '../src/sim/grid';
import { Points, cutter, runner, type ShapePlace, type ShapeResult } from '../src/sim/shape';
import { compareSides } from '../src/sim/sides';
import { boxOf, lookStl, readStl } from '../src/sim/target';
import { prepareTool } from '../src/sim/tool';
import { binary, boxes } from './stl-parts';

const read = (body: string): ShapeDoc => {
  const r = parseForView('a.nc', new TextEncoder().encode(`%\nO1\n(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\n${body}M30\n%\n`), {});
  return { nc: r.nc!, mpr: null, scene: r.scene };
};
const line = (t: number, pts: readonly (readonly number[])[]): string => `T${t} M6\nG0 X${pts[0]![0]} Y${pts[0]![1]}\nZ50\n${pts.map((p) => `G1 X${p[0]} Y${p[1]} Z${p[2]} F200\n`).join('')}G0 Z50\n`;
const PART = readStl(binary(boxes([[0, 0, -20, 60, 40, 0, 1], [0, 0, -12, 60, 6, -8, 0]])));
/** 둘레를 날 4로. y0 = 앞쪽 길의 자리(−2면 앞면에 닿는다), tab = 앞에 남긴 탭의 높이 */
const ring = (y0 = -2, tab = 0): string => line(2, [[-2, y0, -20.5], ...(tab ? [[25, y0, -20.5], [25, y0, tab - 20], [35, y0, tab - 20], [35, y0, -20.5]] : []), [62, y0, -20.5], [62, 42, -20.5], [-2, 42, -20.5], [-2, y0, -20.5]]);
const SLOT = line(2, [[-30, 10, -6], [90, 10, -6]]);
/** 앞면에서 z만큼 떨어져 홈의 옆(y 4)을 지난다 */
const pass = (z: number): string => line(2, [[-30, 4, z], [90, 4, z]]);

function judge(top: string, front: string, cells = 60): ShapeResult {
  const place: GoalPlace = { unit: 'mm', tol: 0.05, pose: { up: 0, turn: 0 }, shift: [0, 0, 0], more: [{ doc: read(front), pose: { up: 5, turn: 0 }, shift: [0, 20, 0], across: true }] };
  const d = read(top);
  const { turn, more } = goalTurns(d, place);
  const g = goalSetup(d, { ...lookStl(PART, turn, MAX_GRID_NODES), more: more!.map((m) => boxOf(PART, m)) }, place, { tools: {}, stock: () => ({ min: [-15, -15, -20], max: [75, 55, 0] }) as never, wcs: (v) => `G${54 + v}`, phone: false, cells });
  if (!('input' in g.ready)) throw new Error(JSON.stringify(g.ready));
  const run = compareSides(g.ready.input, PART);
  let r = run.next();
  while (!r.done) r = run.next();
  return r.value.result;
}
const says = (r: ShapeResult, has: (p: ShapePlace) => boolean = () => true): string[] => r.places.filter(has).map((p) => `${p.more ? '+' : '-'}${p.across === undefined ? '' : '옆'}${p.side}${p.tab ? ' 탭' : ''} ${Math.round(p.volume)}`);

describe('옆 물림이 틀의 바깥을 지날 때', () => {
  it('떼어 낸 틀에 남은 것은 부품에 남은 살이 아니고, 지나지 않은 것과 답이 같다', () => {
    const [far, near] = [judge(ring(), SLOT), judge(ring(), pass(8) + SLOT)];
    expect([says(far), says(near), near.hidden]).toEqual([[], [], undefined]);
    // 옆 물림이 걷어 낸 만큼만 틀이 준다: 앞쪽의 틀을 90 × 7 × 4만큼
    expect(far.rest - near.rest).toBeGreaterThan(2300);
    expect(far.rest - near.rest).toBeLessThan(2700);
  });

  it('탭으로 붙은 틀도 같고, 탭은 그대로 말한다', () => {
    const r = judge(ring(-2, 3), pass(8) + SLOT);
    expect([says(r).length, r.places[0]!.across, r.held! > 40_000]).toEqual([1, undefined, true]);
    // 탭은 10 − 4 + 4 × (4 / π − 1)쯤의 폭으로 4 × 3
    expect(r.places[0]!.volume).toBeGreaterThan(65);
    expect(r.places[0]!.volume).toBeLessThan(95);
  });

  it('부품에 정말로 남은 살은 전처럼 옆이 맡는다', () => {
    // 앞면을 1 덜 깎고 옆 물림이 0.5까지 지난다: 홈의 옆 60 × 4 × 0.5. 틀은 앞면에서 5부터다
    const thin = judge(ring(-3), pass(0.5) + SLOT);
    expect(says(thin, (p) => p.across !== undefined)).toEqual(['+옆1 120']);
    // 틀을 떼지 않았으면 소재는 부품에 붙어 있다
    const whole = judge(line(2, [[10, 20, 0.5], [50, 20, 0.5]]), pass(8) + SLOT);
    expect(whole.rest).toBe(0);
    expect(whole.places.some((p) => p.more && p.across !== undefined && p.volume > 1900)).toBe(true);
  });
});

describe('점에 닿는 이동만 훑기', () => {
  it('모두 훑은 것과 점의 높이가 같고, 맡기는 토막은 훨씬 적다', () => {
    // 100 × 100을 줄마다 지나는 이동 4,000개(원호와 물러남도 있다)
    const rows = Array.from({ length: 80 }, (_, j) => `G0 X0 Y${j}\nG1 Z-1 F200\n${Array.from({ length: 48 }, (_, i) => (i % 12 === 5 ? `G2 X${(i + 1) * 2} Y${j} I1 J0\n` : `G1 X${(i + 1) * 2} Y${j} Z${-1 - ((i * 7 + j * 3) % 11) / 10}\n`)).join('')}G0 Z5\n`).join('');
    const { nc } = read(`T2 M6\n${rows}`);
    const m = nc!.moves;
    const spec = gridFor({ min: [0, 0, -5], max: [100, 100, 0] }, 50);
    const moves = { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: nc!.arcs.center, arcPlane: nc!.arcs.plane, arcSweep: nc!.arcs.sweep };
    const r = runner([{ moves, scale: 1, tools: [{ number: 2, key: 'a', tool: prepareTool({ kind: 'flat', diameter: 4, corner: 0, angle: 118 }) }] }], 0.05, 0.025);
    const lists: [string, number[]][] = [
      ['한곳에 모인 점', Array.from({ length: 200 }, (_, k) => [40 + (k % 14) / 3, 30 + k / 50]).flat()],
      ['흩은 점', Array.from({ length: 200 }, (_, k) => [(k * 37.7) % 100, (k * 13.3) % 100]).flat()],
    ];
    const got = lists.map(([name, xy]) => {
      const [all, some] = [false, true].map((near) => {
        const pts = new Points(spec, Float64Array.from(xy), xy.length / 2);
        const h = pts.fresh();
        let seen = 0;
        const cut = cutter(spec, (ax, ay, az, bx, by, bz, t) => (seen++, pts.stamp(ax, ay, az, bx, by, bz, t, h)), () => {});
        for (const _ of near ? r.near([0], cut, pts, 0) : r.all([0], cut, 0));
        return { z: h.z, seen };
      }) as [{ z: Float32Array; seen: number }, { z: Float32Array; seen: number }];
      return [name, all.z.every((v, k) => v === some.z[k]) && all.z.some((v) => v < 0), name === '흩은 점' || some.seen < all.seen / 4];
    });
    expect(got).toEqual(lists.map(([name]) => [name, true, true]));
  });
});
