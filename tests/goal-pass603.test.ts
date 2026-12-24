/**
 * 603차: 깎은 모양과 목표 모양을 견주는 셈을 빠르게(src/sim/target.ts · shape.ts · flip.ts · frame.ts · grid.ts). 줄인 셈이 줄이지 않은 셈과 비트까지 같은지를 작은 것으로 본다 —
 * 견주는 쪽은 여기서 자리마다 · 선분마다 따로 셈한다.
 */
import { describe, expect, it } from 'vitest';
import { MOVE_FEED, MOVE_RAPID } from '../src/model';
import { compareFlip } from '../src/sim/flip';
import { HeightGrid, gridFor } from '../src/sim/grid';
import { Points, bandCutter, compareShapes, lowAt, runner, sinker, type ShapeInput, type ShapeSide } from '../src/sim/shape';
import { compareSides } from '../src/sim/sides';
import { kept, nodeHeights, peakOf, pointHeights, reachOf, readStl, ringOf, turned, upturned, type Goal, type Stl } from '../src/sim/target';
import type { PreparedTool } from '../src/sim/tool';
import { binary, boxes, prism, round, type Tri } from './stl-parts';

const BOX = { min: [0, 0, 0], max: [40, 30, 12] };
/** 평평한 단과 홈 · 비탈 · 둥근 구멍이 든 것(닫히지 않아도 된다 — 높이만 본다) */
const TRIS: Tri[] = [...boxes([[0, 0, 0, 24, 30, 9, 1], [6, 4, 5, 18, 9, 9, 0], [3, 20, 0, 12, 24, 9, 0], [14, 12, 0, 22, 18, 3, 0]]), ...prism([[24, 1], [38, 0], [38, 4], [24, 11]], 3, 27), ...round(31, 15, 4, 0, [[0, 2], [1.5, 6], [3, 12]], 24)];
const PART = readStl(binary(TRIS));
const M = Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
const drain = <T>(g: Generator<number, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
let seed = 7;
const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const TOOLS: PreparedTool[] = [
  { code: 0, r: 2, rc: 0, flat: 2, slope: 0 },
  { code: 1, r: 3, rc: 3, flat: 0, slope: 0 },
  { code: 2, r: 3, rc: 1, flat: 2, slope: 0 },
  { code: 3, r: 2.5, rc: 0, flat: 0, slope: 0.7 },
];
/** 이어진 짧은 선분들(기울고, 곧고, 제자리인 것)과 그 날 */
const trail = (n: number): { a: number[]; b: number[]; t: number }[] => {
  let p = [5, 5, 9];
  return Array.from({ length: n }, (_, k) => {
    const [a, form] = [p, k % 7];
    p = form === 6 ? [rnd() * 40, rnd() * 30, 4 + rnd() * 6] : [a[0]! + rnd() * 2 - 0.7, a[1]! + (form % 2 ? 0 : rnd() - 0.4), form === 3 ? a[2]! : Math.max(1, a[2]! + rnd() * 0.8 - 0.42)];
    if (p[0]! > 41 || p[1]! > 31) p = [rnd() * 20, rnd() * 10, 8];
    return { a, b: p, t: Math.floor(k / 40) % 4 };
  });
};
const side = (path: readonly { a: number[]; b: number[]; t: number }[], kind: (k: number) => number = () => MOVE_FEED): ShapeSide => {
  const points = [path[0]!.a, ...path.map((s) => s.b)].flat();
  const n = path.length;
  return { scale: 1, tools: TOOLS.map((tool, number) => ({ number, tool, key: String(number) })), moves: { count: n, kind: Uint8Array.from({ length: n }, (_, k) => kind(k)), points: Float64Array.from(points), tool: Int32Array.from(path, (s) => s.t), flags: new Uint16Array(n), arc: new Int32Array(n).fill(-1), arcCenter: new Float64Array(0), arcPlane: new Uint8Array(0), arcSweep: new Float64Array(0) } };
};

describe('목표 모양을 훑는 수(603차)', () => {
  it('어느 견주기든 삼각형은 파일에서 한 번씩만 읽는다', () => {
    let reads = 0;
    const seen: Stl = { ...PART, at: (i, out) => (reads++, PART.at(i, out)) };
    const spec = gridFor(BOX, 24);
    const cut = side([{ a: [-5, 15, 8], b: [45, 15, 8], t: 0 }]);
    const base = { spec, tol: 0.05, goal: { m: M, own: false, whole: false } };
    const low = { ...side([{ a: [-5, 15, -3], b: [45, 15, -3], t: 0 }]), under: true };
    const front = gridFor({ min: [0, 0, 0], max: [30, 12, 40] }, 24);
    const got = (
      [
        [compareShapes, { ...base, sides: [cut] }],
        [compareFlip, { ...base, sides: [cut, low], flip: true }],
        [compareSides, { ...base, sides: [cut, { ...side([{ a: [15, -5, 38], b: [15, 20, 38], t: 0 }]), across: 0 }], across: [front, null] }],
      ] as [typeof compareShapes, ShapeInput][]
    ).map(([run, input]) => {
      reads = 0;
      const { result } = drain(run(input, seen));
      return [reads / PART.count, result.places.length > 0];
    });
    expect(got).toEqual([1, 1, 1].map((n) => [n, true]));
  });

  it('두 쪽을 함께 잰 높이와, 옮겨 둔 삼각형으로 잰 높이가 저마다 따로 잰 것과 같다', () => {
    const goal: Goal = { stl: PART, m: M };
    const spec = gridFor(BOX, 37);
    const xy = Float64Array.from({ length: 1600 }, (_, k) => (k % 2 ? rnd() * 30 : rnd() * 40));
    const off: string[] = [];
    for (const a of [2, 0, 1]) {
      const size = [40, 30, 12];
      const own = a === 2 ? spec : gridFor({ min: [0, 0, 0], max: [size[(a + 1) % 3]!, size[(a + 2) % 3]!, size[a]!] }, 30);
      const below = { ...own, top: -own.bottom, bottom: -own.top };
      const [w, d] = [(own.nx - 1) * own.dx, (own.ny - 1) * own.dy];
      const pts = new Points(own, xy.map((v, k) => (k % 2 ? Math.min(v, d) : Math.min(v, w))), 800);
      const [plain, fast] = [turned(goal, a), turned(kept(goal), a)];
      for (const [ox, oy] of [[0, 0], [0.3, -0.2]] as const) {
        const [n1, n2, m1, m2] = [0, 1, 2, 3].map(() => new Float32Array(own.nx * own.ny)) as [Float32Array, Float32Array, Float32Array, Float32Array];
        drain(nodeHeights(fast, own, ox, oy, n1, n2));
        drain(nodeHeights(plain, own, ox, oy, m1));
        drain(nodeHeights(upturned(plain), below, ox, oy, m2));
        const [p1, p2, q1, q2] = [0, 1, 2, 3].map(() => new Float32Array(800)) as [Float32Array, Float32Array, Float32Array, Float32Array];
        drain(pointHeights(fast, pts, ox, oy, p1, p2));
        drain(pointHeights(plain, pts, ox, oy, q1));
        drain(pointHeights(upturned(plain), pts.seen(below), ox, oy, q2));
        for (const [what, u, v] of [['마디 위', n1, m1], ['마디 아래', n2, m2], ['점 위', p1, q1], ['점 아래', p2, q2]] as const) if (u.some((z, k) => z !== v[k]) || new Set(u).size < 3) off.push(`${a} ${ox} ${what}`);
      }
    }
    expect(off).toEqual([]);
  });

  it('둘레를 재지 않아도 된다고 한 자리는 여덟 자리가 모두 가운데와 같고, 가장 높은 값은 온 둘레의 것이다', () => {
    const goal = kept({ stl: PART, m: M });
    const spec = gridFor(BOX, 61);
    // 벽과 모서리 바로 안팎의 점, 마디에 놓인 점, 흩은 점
    const walls = [0, 6, 18, 24, 3, 12, 38].flatMap((x) => [-0.026, 0, 0.02, 0.05].flatMap((e) => [0.01, 4.02, 8.97, 15, 20, 29.99].flatMap((y) => [Math.max(0, x + e), y])));
    const xy = Float64Array.from([...walls, ...Array.from({ length: 600 }, (_, k) => (k % 2 ? rnd() * 30 : rnd() * 40))]);
    const pts = new Points(spec, xy, xy.length / 2);
    const ring = ringOf(0.025);
    const nodes = spec.nx * spec.ny;
    const got = [
      [nodes, (o: readonly [number, number], z: Float32Array, w: Float32Array, near?: Uint8Array) => nodeHeights(goal, spec, o[0], o[1], z, w, near ? { r: reachOf(ring), at: near } : null)],
      [pts.count, (o: readonly [number, number], z: Float32Array, w: Float32Array, near?: Uint8Array) => pointHeights(goal, pts, o[0], o[1], z, w, near ? { r: reachOf(ring), at: near } : null)],
    ] as const;
    let best = -Infinity;
    const said = got.map(([n, run]) => {
      const [z, w, near, z1, w1] = [new Float32Array(n), new Float32Array(n), new Uint8Array(n), new Float32Array(n), new Float32Array(n)];
      drain(run([0, 0], z, w, near));
      const differ = new Uint8Array(n);
      for (const o of ring) {
        drain(run(o, z1, w1));
        for (let k = 0; k < n; k++) if (z1[k] !== z[k] || w1[k] !== w[k]) differ[k] = 1;
        if (n === nodes) best = z1.reduce((a, v) => Math.max(a, v), best);
      }
      return { missed: differ.filter((v, k) => v && !near[k]).length, some: differ.some(Boolean), few: near.filter(Boolean).length < n * 0.8 };
    });
    expect(said).toEqual([0, 1].map(() => ({ missed: 0, some: true, few: true })));
    expect(drain(peakOf(goal, spec, ring))).toBe(best);
  });
});

describe('선분을 찍는 셈(603차)', () => {
  const path = trail(360);
  const spec = gridFor({ min: [0, 0, 0], max: [40, 30, 10] }, 40);

  it('성긴 것부터 모아 찍은 점의 높이가 점마다 모든 선분을 따로 잰 가장 낮은 것과 같다', () => {
    const xy = Float64Array.from({ length: 1200 }, (_, k) => (k % 2 ? rnd() * 30 : rnd() * 40));
    const pts = new Points(spec, xy, 600);
    const h = pts.fresh();
    const r = runner([side(path)], 0.05, 0.025);
    drain(r.all([0], sinker(spec, (ax, ay, az, bx, by, bz, t) => pts.stamp(ax, ay, az, bx, by, bz, t, h), () => {}), 1));
    const want = Float32Array.from(pts.x, (x, i) => path.reduce((z, { a, b, t }) => Math.min(z, Math.max(0, lowAt(TOOLS[t]!, a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!, x, pts.y[i]!))), 10));
    expect(Array.from(h.z)).toEqual(Array.from(want));
    expect(want.some((v) => v < 9) && want.some((v) => v === 10)).toBe(true);
  });

  it('격자에 이어 찍은 높이가, 선분마다 새 격자에 따로 찍은 것의 가장 낮은 것과 같다', () => {
    const all = new HeightGrid(spec);
    const want = all.h.slice();
    for (const { a, b, t } of path) {
      const one = new HeightGrid(spec);
      for (const g of [all, one]) g.stampSegment(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!, TOOLS[t]!);
      one.h.forEach((v, k) => (want[k] = Math.min(want[k]!, v)));
    }
    expect(all.h.findIndex((v, k) => v !== want[k])).toBe(-1);
  });

  it('모아 둔 선분이 있어도 급속이 깎은 깊이는 그때의 소재에서 잰다', () => {
    // 1번이 판 홈을 2번 급속이 그대로 지나고(깎지 않는다), 3번 급속은 옆의 살을 지난다
    const moves = side([{ a: [-5, 10, 4], b: [45, 10, 4], t: 0 }, { a: [45, 10, 4], b: [-5, 10, 4], t: 0 }, { a: [-5, 10, 4], b: [45, 16, 4], t: 0 }], (k) => (k ? MOVE_RAPID : MOVE_FEED));
    const [up, low] = [new HeightGrid(spec), new HeightGrid(spec)];
    const pts = new Points(spec, Float64Array.from([20, 10]), 1);
    const [zu, zl] = [pts.fresh(), pts.fresh()];
    const [eng] = drain(runner([moves], 0.05, 0.025).all([0], bandCutter(0.05, 0.025, up, low, pts, zu, zl), 1));
    expect(eng!.events.map((e) => [e.move, e.depth])).toEqual([[2, 6]]);
    expect([zu.z[0], zl.z[0]]).toEqual([4, 4]);
  });
});
