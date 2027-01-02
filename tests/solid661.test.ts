/**
 * 661차: 3D 모형에서 황삭(src/craft-reach.ts · craft-solid.ts · craft-solid-check.ts · craft-solid-mesh.ts). 답은 모형을 지은 표에서 손으로 낸 것이다.
 * 상자의 화면은 tests/app/solid661.test.ts에, 무작위 모형을 앱 밖에서 푼 견줌은 README의 661차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { makeCraft, solidAsk, type CraftJob, type CraftPart } from '../src/craft';
import { checkCraft, type CraftDoc } from '../src/craft-check';
import { jobIn, jobText } from '../src/craft-job';
import { Reach, rise, tipOf, wider } from '../src/craft-reach';
import { makeSolid, type SolidAsk, type SolidMade } from '../src/craft-solid';
import { pressed, seeSolid, type SolidSeen } from '../src/craft-solid-check';
import { placeTriangles, solidFacts } from '../src/craft-solid-mesh';
import { writeCraft, type CraftHead } from '../src/craft-write';
import { seatSolid, turnRows } from '../src/app/craft-solid-place';
import { parseForView } from '../src/app/payload';
import { lookStl, nodeHeights, readStl } from '../src/sim/target';
import { block, flat, prism, stl, type Tri } from './solids';

const end = <T,>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const r3 = (v: number): number => Math.round(v * 1e3) / 1e3 + 0;
const ROOT = Math.SQRT2;

describe('공구와 세모가 닿는 높이', () => {
  /** 45도로 기운 넓은 면: z = x(x 0 ~ 20, y −10 ~ 10) */
  const slope = new Reach(flat([[[0, -10, 0], [20, -10, 20], [20, 10, 20]], [[0, -10, 0], [20, 10, 20], [0, 10, 0]]]), 1);
  it('기운 면에서 평 바닥은 가장자리가, 볼은 옆구리가, 둥근 귀는 그 사이가 닿는다. 꼭짓점이 공구 밑에 없어도 안다', () => {
    // 반지름 3: 평 = 10 + 3, 볼 = 10 + 3(√2 − 1), 귀 R1 = 10 + 2 + (√2 − 1)
    expect([tipOf(6, 0), tipOf(6, 3), tipOf(6, 1)].map((t) => r3(slope.over(t, 10, 0, -99)))).toEqual([13, r3(10 + 3 * (ROOT - 1)), r3(12 + ROOT - 1)]);
    // 뾰족한 날(온 각 90도는 이 면과 나란하고, 120도는 더 누워 있어 가장자리가 먼저 닿는다)
    const cone = (half: number) => ({ flat: 0, nose: 0, slope: 1 / Math.tan((half * Math.PI) / 180), r: 3 });
    expect([r3(slope.over(cone(40), 10, 0, -99)), r3(slope.over(cone(60), 10, 0, -99))]).toEqual([10, r3(13 - 3 / Math.tan(Math.PI / 3))]);
    // 면의 끝을 지난 데에서는 위의 모서리가 닿고, 더 가면 닿지 않는다
    expect([r3(slope.over(tipOf(6, 3), 21, 0, -99)), slope.over(tipOf(6, 0), 23, 0, -99), slope.over(tipOf(6, 0), 22.9, 0, -99)]).toEqual([r3(20 + Math.sqrt(8) - 3), -99, 20]);
  });
  it('모서리의 가운데와 꼭짓점 하나에도 닿고, 볼은 모서리를 따라 오르는 쪽에서 닿는다', () => {
    // 밑이 아래에 있는 얇은 날: 위의 모서리는 (0, −8, 2) → (0, 8, 10)
    const fin = new Reach(flat([[[0, -8, -9], [0, 8, -9], [0, 8, 10]], [[0, -8, -9], [0, 8, 10], [0, -8, 2]]]), 1);
    // 옆으로 1.8 떨어진 반지름 3의 볼: ρ = 2.4, 모서리의 기울기 0.5 → 6 + 2.4 × √1.25 − 3
    expect(r3(fin.over(tipOf(6, 3), 1.8, 0, -99))).toBe(r3(6 + 2.4 * Math.sqrt(1.25) - 3));
    expect([r3(fin.over(tipOf(6, 0), 1.8, 0, -99)), fin.over(tipOf(6, 0), 3, 0, -99)]).toEqual([r3(6 + 2.4 * 0.5), -99]);
    // 가로지르는 이동: 두 끝은 멀지만 가운데에서 파먹는다. 0.01 비켜 지나면 닿지 않는다
    const dig = fin.dig(tipOf(6, 0), -20, 0, 5, 20, 0, 5)!;
    expect([r3(dig.deep), fin.dig(tipOf(6, 0), 3.01, -20, 5, 3.01, 20, 5)]).toEqual([r3(7.5 - 5), null]);
    // 제자리에서 내려가면 낮은 끝이 가장 깊다
    expect(r3(fin.dig(tipOf(6, 0), 0, 0, 30, 0, 0, 4)!.deep)).toBe(3.5);
    expect(r3(fin.far(4, 0, 6, 99))).toBe(4);
  });
  it('굵게 보고 가늘게 본 공구의 밑', () => {
    const t = wider(tipOf(10, 2), 0.5);
    expect([t.flat, t.nose, t.r, r3(rise(t, 3.5)), r3(rise(t, 4.5)), rise(t, 5.5)]).toEqual([3.5, 2, 5.5, 0, r3(2 - Math.sqrt(3)), 2]);
    expect(wider(tipOf(6, 3), -0.5)).toMatchObject({ flat: 0, nose: 2.5, r: 2.5 });
  });
});

type SolidStep = SolidMade['steps'][number];
const base: Omit<SolidAsk, 'tri'> = { stock: { x0: 0, y0: 0, x1: 40, y1: 16 }, top: 0, floor: -10, dia: 8, nose: 0, down: 3, side: 5, leave: 0.3, under: 0.2, tan: Math.tan(Math.PI / 36), up: false, along: 'x', safe: 10, gap: 1, clear: 2, mm: 1 };
const rough = (tris: readonly Tri[], more: Partial<SolidAsk> = {}): SolidMade => {
  const got = end(makeSolid({ ...base, ...more, tri: flat(tris) }));
  if ('fault' in got) throw new Error(got.fault);
  return got;
};
/** 그 높이에서 옆으로 깎은 곧은 이동들 */
const cutsAt = (m: SolidMade, z: number): [SolidStep, SolidStep][] => m.steps.flatMap((q, k, l): [SolidStep, SolidStep][] => (k && q.how === 2 && Math.abs(q.z - z) < 1e-9 ? [[l[k - 1]!, q]] : []));

describe('황삭의 길', () => {
  /** 두께 2의 판 위 가운데에 높이 6의 덩어리 */
  const step = [...block(0, 0, -10, 40, 16, -8), ...block(14, 0, -9, 26, 16, -2)];
  it('평평한 높이마다 층을 더하고 사이는 넣은 깊이를 넘지 않는다. 벽에서 반지름과 남길 살만큼 떨어져 걷는다', () => {
    const m = rough(step);
    // 덩어리의 윗면 −2 + 0.2, 판의 윗면 −8 + 0.2. 판은 소재를 덮어 그 밑으로는 갈 데가 없다
    expect([m.levels, r3(m.deep), m.dead]).toEqual([[-1.8, -4.8, -7.8], 3, []]);
    const low = cutsAt(m, -7.8);
    const near = Math.min(...low.flatMap(([, b]) => (b.y > 0 && b.y < 16 ? [Math.abs(b.x - 20) - 6] : [])));
    // 4 + 0.3에, 현과 반올림을 담는 0.01
    expect([near >= 4.3, near < 4.32]).toEqual([true, true]);
    // 급속은 안전 높이에서만 옆으로 간다
    expect(m.steps.every((q, k, l) => q.how || !k || q.z === 10 || (q.x === l[k - 1]!.x && q.y === l[k - 1]!.y))).toBe(true);
  });
  it('막힌 포켓에는 줄을 따라 넣은 각으로 비스듬히 내려가고, 너무 좁으면 들어가지 않고 그 자리를 준다', () => {
    const pit = (half: number): Tri[] => [...block(0, 0, -10, 40, 16, -9), ...block(0, 0, -10, 20 - half, 16, 0), ...block(20 + half, 0, -10, 40, 16, 0), ...block(0, 0, -10, 40, 2, 0), ...block(0, 14, -10, 40, 16, 0)];
    const m = rough(pit(10), { floor: -9 });
    const slopes = m.steps.flatMap((q, k, l) => (k && q.how === 1 && (q.x !== l[k - 1]!.x || q.y !== l[k - 1]!.y) ? [(l[k - 1]!.z - q.z) / Math.hypot(q.x - l[k - 1]!.x, q.y - l[k - 1]!.y)] : []));
    expect([slopes.length > 2, slopes.every((v) => v <= base.tan + 1e-9), m.dead]).toEqual([true, true, []]);
    // 곧게 내려가는 이송은 그 층이나 위층에서 이미 지나간 자리로만
    const straight = m.steps.flatMap((q, k, l) => (k && q.how === 1 && q.x === l[k - 1]!.x && q.y === l[k - 1]!.y ? [k] : []));
    expect(straight.every((k) => m.steps[k]!.z === 0 || m.steps.slice(0, k).some((q, n) => n && q.how && q.z <= m.steps[k]!.z + 3 + 1e-9 && Math.abs(q.y - m.steps[k]!.y) < 1e-9))).toBe(true);
    // 폭 10.2: 공구의 가운데가 옆으로 1.6, 앞뒤로 3.4밖에 가지 못한다
    const tight = rough([...pit(5.1)], { floor: -9, top: 2, stock: { x0: -9, y0: 0, x1: 40, y1: 16 } });
    expect([tight.dead.length, Math.abs(tight.dead[0]!.x - 20) < 0.5, Math.abs(tight.dead[0]!.y - 8) < 0.5]).toEqual([1, true, true]);
    expect(tight.steps.every((q) => q.how === 0 || q.z > -0.01 || Math.abs(q.x - 20) > 5)).toBe(true);
  });
  it('둥근 귀는 줄 사이의 골만큼 층을 얕게 나누고, 골이 깊이에 가까우면 짓지 않는다. 바닥까지 모형이면 깎을 것이 없다', () => {
    // 지름 8 R2, 줄의 사이 16 ÷ 3: 골 = 2 − √(4 − (2.667 − 2)²)
    const m = rough(step, { nose: 2, side: 6 });
    const cusp = 2 - Math.sqrt(4 - (16 / 3 / 2 - 2) ** 2);
    expect([r3(m.cusp), m.levels.every((z, k) => (k ? m.levels[k - 1]! : 0) - z <= 3 - cusp + 1e-3)]).toEqual([r3(cusp), true]);
    expect(end(makeSolid({ ...base, tri: flat(step), nose: 4, side: 8, down: 1 }))).toEqual({ fault: 'cusp' });
    expect(end(makeSolid({ ...base, tri: flat(block(0, 0, -10, 40, 16, 0)) }))).toEqual({ fault: 'miss' });
  });
  /** 윗면 −3인 덩어리에 판 골: 공구의 가운데가 옆으로 0.6씩만 가고, 그 자리는 두 줄(2.667과 8)의 가운데다 */
  const slit = [...block(0, 0, -10, 40, 16, -9), ...block(0, 0, -10, 40, 16 / 3 - 4.9, -3), ...block(0, 16 / 3 + 4.9, -10, 40, 16, -3), ...block(0, 0, -10, 6, 16, -3), ...block(34, 0, -10, 40, 16, -3)];
  it('둥근 귀로 줄이 없는 좁은 골에 벽을 따라 들어갈 때는, 위층의 줄 사이에 남은 골의 높이에서부터 비스듬히 내려간다', () => {
    const m = rough(slit, { nose: 4, side: 6, down: 4, floor: -8.8 });
    // 골 = 4 − √(16 − 2.667²) = 1.019. 위층 −2.8의 그 위에서부터
    const cusp = 4 - Math.sqrt(16 - (8 / 3) ** 2);
    const first = m.steps.find((q, k, l) => k && q.how === 1 && q.x === l[k - 1]!.x && q.y === l[k - 1]!.y && q.x > 9 && q.x < 31)!;
    expect([m.levels[0], m.dead, r3(first.z)]).toEqual([-2.8, [], r3(-2.8 + cusp + 0.01)]);
    expect(through(slit, { floor: -8.8, down: 4, side: 6, tool: { call: '4', h: null, dia: 8, nose: 4, spin: 3000, feed: 800, plunge: 200 } }).seen).toMatchObject({ ok: true });
  });
  it('비스듬한 골에서 짧은 줄로 들어갈 때도 급속은 앞서 꼭 지나간 점의 위로만 내려간다', () => {
    // 소재의 가운데에서 35도 돌린 16 × 10의 골. 줄 하나가 골을 2.4밖에 지나지 않아, 벽을 돈 길에서 들어간다
    const [c, s] = [Math.cos((35 * Math.PI) / 180), Math.sin((35 * Math.PI) / 180)];
    const walls = [...block(-60, 5, -10, 60, 60, 0), ...block(-60, -60, -10, 60, -5, 0), ...block(8, -6, -10, 60, 6, 0), ...block(-60, -6, -10, -8, 6, 0)];
    const m = rough([...block(0, 0, -10, 40, 16, -9), ...walls.map((t) => t.map(([x, y, z]) => [20 + c * x - s * y, 8 + s * x + c * y, z]) as unknown as Tri)], { floor: -8.8 });
    const spots = m.steps.flatMap((q, k, l) => (q.how === 0 && q.z < 1 ? [l.slice(0, k).some((p) => p.how && p.x === q.x && p.y === q.y && p.z <= q.z)] : []));
    expect([m.dead, spots.length > 2, spots.every(Boolean)]).toEqual([[], true, true]);
  });
  it('세모의 차례를 뒤집어도, 줄을 Y로 놓아도 같은 벽을 지킨다', () => {
    const turned = rough(step.map((t, k): Tri => (k % 3 ? t : [t[0], t[2], t[1]])), { along: 'y', up: true });
    const near = Math.min(...cutsAt(turned, -7.8).flatMap(([, b]) => (b.y > 0 && b.y < 16 ? [Math.abs(b.x - 20) - 6] : [])));
    expect([turned.levels, near >= 4.3, near < 4.32]).toEqual([[-1.8, -4.8, -7.8], true, true]);
  });
});

/** 상자가 하는 차례대로 짓고 다시 읽는다 */
function through(tris: readonly Tri[], more: Partial<CraftPart> = {}, head: Partial<CraftHead> = {}, spoil = (t: string): string => t): { text: string; made: SolidMade; seen: ReturnType<typeof end<ReturnType<typeof checkCraft> extends Generator<void, infer T> ? T : never>>; see(): SolidSeen } {
  const tri = flat(tris);
  const part: CraftPart = { kind: 'solid', tool: { call: '4', h: null, dia: 8, spin: 3000, feed: 800, plunge: 200 }, top: null, floor: -10, down: 3, side: 5, leave: 0.3, under: 0.2, way: 'climb', enter: 'ramp', angle: 5, cycle: 'drill', x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0, solid: { along: 'x', name: 'a', min: [0, 0, -10], max: [40, 16, -2] }, ...more };
  const job: CraftJob = { stock: { x: 40, y: 16, top: 0, bottom: -12 }, origin: 'corner', safe: 10, gap: 1, clear: 2, mm: 1, parts: [part] };
  const made = end(makeSolid({ ...solidAsk(job, 0)!, tri })) as SolidMade;
  part.solid!.made = made;
  const got = end(makeCraft(job));
  if (!got.ok) throw new Error(JSON.stringify(got.whys));
  const h: CraftHead = { dialect: 'haas', inch: false, wcs: 'G54', cool: false, ...head };
  const out = writeCraft(job, got.cuts, h);
  const text = spoil(out.text);
  const nc = parseForView(h.dialect === 'heidenhain' ? 'a.h' : 'a.nc', new TextEncoder().encode(text), (h.dialect === 'heidenhain' ? undefined : { dialect: h.dialect, lathe: false }) as never).nc as unknown as CraftDoc;
  const seen = end(checkCraft(job, got.cuts, out, h, nc)) as never;
  return {
    text, made, seen,
    see: () => {
      const { spec, h: left } = (seen as { grid: { spec: never; h: Float32Array } }).grid;
      const top = new Float32Array(left.length);
      end(nodeHeights({ stl: { count: tris.length, at: (i, o) => o.set(tri.subarray(i * 9, i * 9 + 9)), text: false, cut: false, bad: 0, own: null }, m: Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]) }, spec, 0, 0, top));
      const m = nc.moves;
      return end(seeSolid(new Reach(tri, 2), top, { moves: { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep, line: m.line }, tool: new Uint8Array(m.count), tips: [tipOf(8, part.tool.nose ?? 0)], spec, left, floor: part.floor, deep: made.deep, leave: part.leave, under: part.under, rough: tipOf(8, part.tool.nose ?? 0), mm: 1 }));
    },
  };
}
describe('지은 글을 다시 읽어 모형과 견주기', () => {
  /** 판 위에 폭 4의 좁은 골을 사이에 둔 두 벽 */
  const walls = [...block(0, 0, -10, 40, 16, -8), ...block(10, 0, -9, 16, 16, -2), ...block(20, 0, -9, 26, 16, -2)];
  it('코너 R을 공구의 주석에 적고, 공구보다 좁은 골에 남은 살의 자리와 두께를 말한다', () => {
    const g = through(walls, { tool: { call: '4', h: null, dia: 8, spin: 3000, feed: 800, plunge: 200, nose: 1 } });
    expect([g.seen.ok, g.text.includes('(T4 D8 BULL NOSE END MILL CR=1)'), g.text.includes('(LEAVES 0.3 ON WALLS AND 0.2 ON FLOORS - FINISH WITH ANOTHER PROGRAM)')]).toEqual([true, true, true]);
    const see = g.see();
    if (!see.ok) throw new Error(JSON.stringify(see));
    const [one] = see.rest.left;
    // 골의 가운데(X18)에서 벽까지 2. 위에서 잰 높이는 벽의 윗면의 층(−1.8)에서 판의 윗면(−8)까지 6.2
    expect([see.rest.left.length, Math.abs(one!.x - 18) < 0.2, Math.abs(one!.thick - 2) < 0.1, r3(one!.high)]).toEqual([1, true, true, 6.2]);
    expect(see.rest.most <= see.rest.step).toBe(true);
  });
  it('글의 한 줄이 벽 쪽으로 옮겨지면 앱의 첫 확인이 막고, 그 길을 그대로 믿어도 모형과 견준 것이 막는다', () => {
    const moved = through(walls, {}, {}, (t) => t.replace(/X5\.69 /, 'X6.69 '));
    expect(moved.text).toContain('X6.69 ');
    expect(moved.seen).toMatchObject({ ok: false, fault: 'path' });
    const tri = flat(walls);
    const reach = new Reach(tri, 2);
    // 벽(X10)에서 반지름 4보다 가까이: X6.1은 0.1 파고든다
    expect([reach.dig(wider(tipOf(8, 0), -0.003), 6.1, -5, -5, 6.1, 20, -5) !== null, reach.dig(wider(tipOf(8, 0), -0.003), 6.002, -5, -5, 6.002, 20, -5)]).toEqual([true, null]);
  });
  it('살 위로 곧게 누르면 안다', () => {
    const spec = { x0: 0, y0: 0, nx: 41, ny: 17, dx: 1, dy: 1, top: 0, bottom: -12 };
    const h = new Float32Array(41 * 17).fill(-3);
    h[8 * 41 + 22] = -2.9;
    expect([pressed(tipOf(8, 0), spec, h, 20, 8, -3, 0.01), pressed(tipOf(8, 0), spec, h, 10, 8, -3, 0.01), pressed(tipOf(8, 4), spec, h, 20, 8, -3.5, 0.01), pressed(tipOf(8, 0), spec, h, 20, 8, -2.9, 0.01)]).toEqual([true, false, true, false]);
  });
  it('모형이 소재 밖으로 나가면 쪽마다 말하고, 다른 가공은 윗면 깎기만 함께 넣는다', () => {
    const solid = { along: 'x', name: 'a', min: [-1, 0, -13], max: [40, 16.5, 0.4] } as const;
    const bad: CraftJob = { stock: { x: 40, y: 16, top: 0, bottom: -12 }, origin: 'corner', safe: 10, gap: 1, clear: 2, mm: 1, parts: [{ ...({ kind: 'solid', tool: { call: '4', h: null, dia: 8, nose: 5, spin: 1, feed: 1, plunge: 1 }, top: null, floor: -10, down: 3, side: 9, leave: 0, under: 0, way: 'climb', enter: 'ramp', angle: 5, cycle: 'drill' } as unknown as CraftPart), solid }, { ...({ kind: 'bolt', tool: { call: '5', h: null, dia: 3, spin: 1, feed: 1, plunge: 1 }, top: null, floor: -5, x: 20, y: 8, w: 6, n: 2, start: 0, cycle: 'drill' } as unknown as CraftPart) }] };
    const got = end(makeCraft(bad));
    expect(got.ok ? [] : got.whys.map((w) => [w.part, w.text, ...w.at.map(r3)])).toEqual([[0, 'side', 9, 8], [0, 'nose', 5, 4], [0, 'solid-out', 0, 1], [0, 'solid-out', 3, 0.5], [0, 'solid-out', 4, 1], [0, 'solid-out', 5, 0.4], [1, 'solid-mix']]);
    expect(solidAsk(bad, 0)).toBeNull();
  });
});

describe('모형을 놓고 알아 둘 것', () => {
  it('위로 올 면을 바꾸고 돌려도 거울에 비치지 않고, 왼쪽 앞 귀와 가장 높은 데가 넣은 자리에 온다', () => {
    const file = readStl(stl(block(5, 6, 7, 15, 26, 37)));
    for (let up = 0; up < 6; up++)
      for (let spin = 0; spin < 4; spin++) {
        const rows = turnRows(up, spin);
        const look = lookStl(file, rows, 1);
        const at = seatSolid(look, rows, 2, [1, -3, 50]);
        const t = placeTriangles(file, at.m);
        const [min, max] = [0, 1, 2].map((a) => [Math.min(...t.filter((_, k) => k % 3 === a)), Math.max(...t.filter((_, k) => k % 3 === a))]).reduce<[number[], number[]]>(([p, q], [x, y]) => [[...p, x!], [...q, y!]], [[], []]);
        expect([min.map(r3), max.map(r3)]).toEqual([at.min.map(r3), at.max.map(r3)]);
        expect([at.min[0], at.min[1], at.max[2]]).toEqual([1, -3, 50]);
        // 행렬식이 +: 좌우가 바뀌지 않는다
        const [a, b, c, d, e, f, g, h, i] = at.m as [number, number, number, number, number, number, number, number, number];
        expect(r3(a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g))).toBe(8);
      }
  });
  it('굽은 면을 나눈 꺾임과 벗어난 거리, 위에서 보이지 않는 밑을 안다', () => {
    // 꺾임 20도, 폭 10의 두 면으로 나눈 지붕과 그 밑의 챙
    const a = (10 * Math.PI) / 180;
    const [w, up] = [10 * Math.cos(a), 10 * Math.sin(a)];
    const roof: [number, number][] = [[0, 0], [w, 0], [w, 5 + up], [0, 5]];
    const other: [number, number][] = [[w, 0], [2 * w, 0], [2 * w, 5], [w, 5 + up]];
    // 두 기둥이 맞닿은 안쪽 벽은 뺀다: 한 덩어리의 겉만
    const tris = [...prism(roof, 0, 30), ...prism(other, 0, 30)].filter((t) => t.some((v) => v[0] !== w));
    const f = solidFacts(flat(tris), 0, 1);
    expect([r3(f.bend!.angle), r3(f.bend!.off), f.under]).toEqual([20, r3(5 * Math.tan(a / 2)), null]);
    // 목(0 ~ 10)의 위로 나온 챙(10 ~ 20)의 밑. 목 속에 묻힌 밑면과, 판에 박아 세운 벽의 밑면은 보이지 않는 밑이 아니다
    const neck = block(0, 0, 0, 10, 10, 8);
    const lip = solidFacts(flat([...neck, ...block(10, 0, 6, 20, 10, 8)]), 0, 1);
    expect([lip.bend, lip.under && { ...lip.under, x: lip.under.x > 10 }]).toEqual([null, { x: true, y: expect.any(Number) as number, z: 6 }]);
    expect(solidFacts(flat([...neck, ...block(2, 2, 7, 6, 6, 20)]), 0, 1).under).toBeNull();
    // 묻힌 밑면이 아무리 많아도 끝까지 본다
    expect(solidFacts(flat([...neck, ...Array.from({ length: 80 }, (_, k) => block(1 + k / 20, 1, 7, 1.5 + k / 20, 9, 9 + k / 40)).flat()]), 0, 1).under).toBeNull();
  });
  it('일감 파일이 모형의 바이트를 담고, 모형이 없는 옛 일감도 연다', () => {
    const job = { name: 'a', lathe: false, inch: false, head: {}, values: {}, drawing: null };
    const model = { name: 'part.stl', bytes: new Uint8Array(stl(block(0, 0, 0, 1, 1, 1))) };
    expect(jobIn(jobText({ ...job, model }))).toEqual({ ok: true, job: { ...job, model }, odd: [] });
    expect(jobIn(jobText(job))).toEqual({ ok: true, job, odd: [] });
    expect(jobIn(jobText({ ...job, model }).replace('"size": 684', '"size": 5'))).toEqual({ ok: false, fault: 'broken' });
  });
});
