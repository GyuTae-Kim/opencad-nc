/**
 * 600차: 옆의 자리를 목표 모양의 면에 칠하기(src/sim/side-paint.ts)와, 옆 물림이 있을 때 목표 모양을 훑는 수(flip.ts widenBands).
 *
 * 부품은 60 × 40 × 20 판(X 0~60 · Y 0~40 · Z −20~0)이나 한 변 40인 덩어리다. 칠한 조각의 넓이 · 가운데 · 끝은 모두 손으로 셈한 것이다
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { UPS, goalSetup, goalTurns, poseOf, type GoalPlace, type ShapeDoc } from '../src/app/shape-setup';
import { MAX_GRID_NODES, gridFor } from '../src/sim/grid';
import { LESS_RGB, MORE_RGB } from '../src/sim/mesh';
import type { SimBox } from '../src/sim/setup';
import { Points, type ShapeResult } from '../src/sim/shape';
import { shapeReplies, type ShapeMesh } from '../src/sim/shape-protocol';
import { across, along } from '../src/sim/sides';
import { boxOf, lookStl, pointHeights, pointRing, readStl, ringOf, type Stl } from '../src/sim/target';
import { binary, bored, boxes } from './stl-parts';

type Three = [number, number, number];
const TOOLS = '(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\n(T3 D=8. CR=0. - FLAT END MILL)\n';
const nc = (body: string): ShapeDoc => {
  const r = parseForView('a.nc', new TextEncoder().encode(`%\nO1\n${TOOLS}G21 G90 G17 G54\n${body}M30\n%\n`), {});
  return { nc: r.nc!, mpr: null, scene: r.scene };
};
const cut = (t: number, z: number, x0: number, y0: number, x1: number, y1: number): string => `T${t} M6\nG0 X${x0} Y${y0}\nZ50\nG1 Z${z} F200\nX${x1} Y${y1}\nG0 Z50\n`;
const hole = (z: number, x: number, y: number): string => `T3 M6\nG0 X${x} Y${y}\nZ50\nG1 Z${z} F200\nG0 Z50\n`;
/** 소재 위를 지나기만 한다 */
const AIR = cut(1, 0, 5, 5, 6, 5);

const PLATE: [Three, Three] = [[0, 0, -20], [60, 40, 0]];
const CUBE: [Three, Three] = [[0, 0, -40], [40, 40, 0]];
const solid = (...cuts: number[][]): Stl => readStl(binary(boxes([[0, 0, -20, 60, 40, 0, 1], ...cuts.map((c) => [...c, 0])])));
/** 축 up이 위로 오게 놓고 돌린 상자의 왼쪽 앞 윗모서리를 원점으로 */
function seat([min, max]: [Three, Three], up: (typeof UPS)[number], body: string, turn = 0): GoalPlace['more'] extends readonly (infer T)[] | undefined ? T : never {
  const pose = { up: UPS.indexOf(up), turn };
  const m = poseOf(pose);
  const ends = [min, max].map((p) => [0, 1, 2].map((a) => m[a * 3]! * p[0] + m[a * 3 + 1]! * p[1] + m[a * 3 + 2]! * p[2]));
  return { doc: nc(body), pose, shift: [0, 1, 2].map((a) => 0 - (a === 2 ? Math.max : Math.min)(ends[0]![a]!, ends[1]![a]!)), across: true };
}
type Seat = ReturnType<typeof seat>;

function run(part: Stl, box: [Three, Three], first: Seat, more: Seat[], cells: number): { result: ShapeResult; mesh: ShapeMesh | null } {
  const place: GoalPlace = { unit: 'mm', tol: 0.05, pose: first.pose, shift: first.shift, more };
  const { turn, more: turns } = goalTurns(first.doc, place);
  const look = { ...lookStl(part, turn, MAX_GRID_NODES), ...(turns ? { more: turns.map((m) => boxOf(part, m)) } : {}) };
  const m = poseOf(first.pose);
  const ends = box.map((p) => [0, 1, 2].map((a) => m[a * 3]! * p[0] + m[a * 3 + 1]! * p[1] + m[a * 3 + 2]! * p[2] + first.shift[a]!));
  const stock = { min: [0, 1, 2].map((a) => Math.min(ends[0]![a]!, ends[1]![a]!)), max: [0, 1, 2].map((a) => Math.max(ends[0]![a]!, ends[1]![a]!)) } as unknown as SimBox;
  const { ready } = goalSetup(first.doc, look, place, { tools: {}, stock: () => stock, wcs: (v) => `G${54 + v}`, phone: false, cells });
  if (!('input' in ready)) throw new Error(JSON.stringify(ready));
  for (const r of shapeReplies(ready.input, part)) if (r.type === 'done') return r;
  throw new Error('답 없음');
}

const r1 = (v: number): number => Math.round(v * 10) / 10 + 0;
/** 면에서 띄운 거리(본 쪽마다. 덩어리는 띄우지 않는다) */
const LIFT = [0.05, -0.05, 0];
/** 옆의 자리마다 칠한 조각(본 쪽, 빛깔, 넓이, 가운데, 끝). 좌표는 첫 물림의 것이고 넓이는 그 축에서 본 것 */
function painted({ result, mesh }: { result: ShapeResult; mesh: ShapeMesh | null }): string[] {
  const { goal, origin } = mesh!;
  return result.places.flatMap((p, k) => {
    if (p.across === undefined) return [];
    const [lo, hi, mid] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity], [0, 0, 0]];
    let area = 0;
    let turned = 0;
    for (let t = goal!.starts[k]!; t < goal!.starts[k + 1]!; t++) {
      const q = [0, 1, 2].map((v) => [0, 1, 2].map((a) => goal!.spots[t * 9 + v * 3 + a]! + origin[a]! - (a === p.across ? LIFT[p.side!]! : 0)));
      const [a, b, c] = q.map((v) => across(p.across!, v)) as [Three, Three, Three];
      const s = ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
      // 덩어리(뚫을 곳)는 +쪽을 보는 면만 센다. 다른 조각은 모두 그 옆을 봐야 한다
      const seen = p.side === 1 ? -s : s;
      if (p.side !== 2 && seen < -1e-9) turned++;
      area += Math.max(0, seen);
      for (const v of q)
        v.forEach((x, i) => {
          [lo[i], hi[i]] = [Math.min(lo[i]!, x), Math.max(hi[i]!, x)];
          mid[i]! += (x * Math.max(0, seen)) / 3;
        });
    }
    const rgb = Array.from(goal!.colors.slice(goal!.starts[k]! * 12, goal!.starts[k]! * 12 + 3), (v) => Math.round(v * 100));
    const color = [MORE_RGB, LESS_RGB].findIndex((c) => c.every((v, i) => Math.round(v * 100) === rgb[i]));
    return [`${'XY'[p.across]}${['+', '-', ' 뚫을 곳'][p.side!]} ${['파랑', '주황'][color]} ${r1(area)} 가운데 ${mid.map((v) => r1(v / area)).join(' ')} 끝 ${lo.map(r1).join(' ')} ~ ${hi.map(r1).join(' ')}${turned ? ` 뒤집힘 ${turned}` : ''}`];
  });
}

/** 가운데 높이(z −12 ~ −8)의 홈: 앞 3 · 뒤 2 · 왼쪽 5 · 오른쪽 4 */
const FOUR = solid([0, 0, -12, 60, 3, -8], [0, 38, -12, 60, 40, -8], [0, 0, -12, 5, 40, -8], [56, 0, -12, 60, 40, -8]);
/** 앞은 1 얕고 왼쪽은 1 깊다. 뒤와 오른쪽은 맞는다 */
const SIDES = (): Seat[] => [seat(PLATE, '-Y', cut(2, -2, -5, 10, 65, 10)), seat(PLATE, '+Y', cut(2, -2, -5, 10, 65, 10)), seat(PLATE, '-X', cut(2, -6, 10, -5, 10, 45)), seat(PLATE, '+X', cut(2, -4, 10, -5, 10, 45))];

describe('옆의 자리를 목표 모양의 면에 칠한 넓이와 자리', () => {
  // 첫 물림을 90°(x' = 40 − y · y' = x)와 180°(x' = 60 − x · y' = 40 − y) 돌려 놓는다. 원점은 저마다 돌린 부품의 왼쪽 앞이다
  it('네 옆의 자리를 저마다 그 홈의 바닥에만 칠하고, 격자가 성기어도 홈의 모서리 밖으로 번지지 않는다', () => {
    // 부품의 좌표로 앞에 남은 것은 두 옆 홈의 사이(x 6 ~ 56), 왼쪽에서 파먹은 것은 앞 홈 뒤의 y 3 ~ 38
    expect(painted(run(FOUR, PLATE, seat(PLATE, '+Z', AIR, 2), SIDES(), 15))).toEqual(['Y+ 파랑 200 가운데 29 37 -10 끝 4 37 -12 ~ 54 37 -8', 'X+ 주황 140 가운데 55 19.5 -10 끝 55 2 -12 ~ 55 37 -8']);
  });

  it('첫 물림을 90° 돌려 놓으면 앞과 왼쪽이 저마다 오른쪽과 앞이다', () => {
    expect(painted(run(FOUR, PLATE, seat(PLATE, '+Z', AIR, 1), SIDES(), 30))).toEqual(['X+ 파랑 200 가운데 37 31 -10 끝 37 6 -12 ~ 37 56 -8', 'Y- 주황 140 가운데 19.5 5 -10 끝 2 5 -12 ~ 37 5 -8']);
  });

  it('앞벽의 창 뒤에 있는 구멍의 바닥에 칠한다', () => {
    // 창 x 20 ~ 40 · 깊이 10, 그 뒷벽의 4 × 4 자리(깊이 16)를 1 얕게. 창의 네 모퉁이도 둥근 날만큼 남는다
    const part = solid([20, 0, -20, 40, 10, 0], [28, 0, -12, 32, 16, -8]);
    const body = `${[2, 6, 10, 14, 18].map((y) => cut(2, -10, 22, y, 38, y)).join('')}${`T2 M6\nG0 X30 Y10\nZ50\nG1 Z-15 F200\nG0 Z50\n`}`;
    const [first] = painted(run(part, PLATE, seat(PLATE, '+Z', AIR), [seat(PLATE, '-Y', body)], 30));
    expect(first).toBe('Y- 파랑 16 가운데 30 16 -10 끝 28 16 -12 ~ 32 16 -8');
  });

  it('마주 뚫다 만난 데가 없는 구멍은 사이에 남은 덩어리를 그린다', () => {
    const tube = readStl(binary(bored(20, 20, 20, [[4, 0], [4, -40]])));
    const got = run(tube, CUBE, seat(CUBE, '+X', AIR), [seat(CUBE, '+Z', hole(-18, 20, 20)), seat(CUBE, '-Z', hole(-18, 20, 20))], 24);
    // 연 문서의 X는 STL의 −Z다. 반지름 4인 원의 넓이 50.3에 토막의 절반까지 어긋난다
    const [text, ...rest] = painted(got);
    expect([rest, text!.replace(/파랑 [\d.]+ /, '파랑 ').replace(/끝 ([\d.]+) .* ~ ([\d.]+) .*/, '끝 $1 ~ $2')]).toEqual([[], 'X 뚫을 곳 파랑 가운데 22 20 -20 끝 18 ~ 22']);
    expect(Math.abs(Number(/파랑 ([\d.]+)/.exec(text!)![1]) - 16 * Math.PI)).toBeLessThan(1.5);
  });

  it('옆의 자리가 없으면 목표 모양을 보내지 않고, 있으면 삼각형을 모두 연 문서의 좌표로 보낸다', () => {
    const groove = solid([0, 0, -12, 60, 6, -8]);
    const got = (z: number, top = AIR): ReturnType<typeof run> => run(groove, PLATE, seat(PLATE, '+Z', top), [seat(PLATE, '-Y', cut(2, z, -5, 10, 65, 10))], 20);
    // 위에서만 파먹었다
    expect(got(-6, cut(2, -1, 10, 20, 50, 20)).mesh!.goal).toBe(undefined);
    const { goal, origin } = got(-5).mesh!;
    expect(goal!.goal.length).toBe(groove.count * 9);
    const at = (of: (...v: number[]) => number): number[] => [0, 1, 2].map((a) => r1(goal!.goal.reduce((v, x, k) => (k % 3 === a ? of(v, x + origin[a]!) : v), of === Math.min ? Infinity : -Infinity)));
    expect([at(Math.min), at(Math.max)]).toEqual([[0, 0, -20], [60, 40, 0]]);
  });
});

describe('옆 물림이 있을 때 목표 모양을 훑는 수', () => {
  it('둘레 여덟 자리를 한 번에 잰 것은 자리마다 따로 잰 것과 같다', () => {
    const goal = { stl: solid([10, 10, -6, 50, 20, 0], [0, 0, -12, 60, 6, -8]), m: Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]) };
    const spec = gridFor({ min: PLATE[0], max: PLATE[1] }, 24);
    // 벽(x 10 · 50, y 10 · 20)과 소재 끝의 바로 안팎
    const xy = [0, 0.02, 9.98, 10, 10.02, 30, 49.98, 50.02, 60].flatMap((x) => [0, 0.02, 9.98, 10.01, 15, 20.02, 40].flatMap((y) => [x, y]));
    const pts = new Points(spec, Float64Array.from(xy), xy.length / 2);
    const ring = ringOf(0.025).slice(1);
    const [up, low, one] = [new Float32Array(pts.count).fill(-Infinity), new Float32Array(pts.count).fill(Infinity), new Float32Array(pts.count)];
    for (const _ of pointRing(goal, pts, ring, up, low));
    const [hi, lo] = [up.slice().fill(-Infinity), up.slice().fill(Infinity)];
    for (const [x, y] of ring) {
      for (const _ of pointHeights(goal, pts, x, y, one));
      one.forEach((v, i) => ([hi[i], lo[i]] = [Math.max(hi[i]!, v), Math.min(lo[i]!, v)]));
    }
    expect([up, low]).toEqual([hi, lo]);
    expect(up.some((v, i) => v !== low[i])).toBe(true);
  });

  it('물림 하나를 더해도 축 하나를 더 보는 만큼만 는다', () => {
    const part = solid([0, 0, -12, 60, 6, -8]);
    let passes = 0;
    const seen: Stl = { ...part, at: (i, out) => (i || passes++, part.at(i, out)) };
    run(seen, PLATE, seat(PLATE, '+Z', AIR), [seat(PLATE, '-Y', cut(2, -5, -5, 10, 65, 10))], 20);
    // 599차에는 여든 번이 넘었다. 물림 하나뿐이면 스물둘이다
    expect([passes, passes < 75]).toEqual([passes, true]);
  });

  it('축을 돌린 좌표는 되돌리면 제자리다', () => {
    for (const a of [0, 1, 2]) expect(across(a, along(a, 1, 2, 3))).toEqual([1, 2, 3]);
  });
});
