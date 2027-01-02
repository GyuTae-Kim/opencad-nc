/**
 * 662차: 3D 모형을 볼과 코너 R로 다듬는 길(src/craft-scan.ts)과 줄 사이에 남는 골(src/craft-scan-check.ts). 답은 모형을 지은 치수에서 손으로 낸 것이다.
 * 상자의 화면은 tests/app/scan662.test.ts에, 무작위 모형을 앱 밖에서 푼 견줌은 README의 662차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { makeCraft, scanAsk, solidAsk, type CraftCut, type CraftJob, type CraftPart } from '../src/craft';
import { checkCraft, type CraftDoc } from '../src/craft-check';
import { Reach, rise, scallopOf, stepFor, tipOf } from '../src/craft-reach';
import { makeScan, type ScanAsk, type ScanMade } from '../src/craft-scan';
import { seeScan, sweptAt, type ScanPass } from '../src/craft-scan-check';
import { makeSolid } from '../src/craft-solid';
import { seeGouge } from '../src/craft-solid-check';
import { writeCraft, type CraftHead } from '../src/craft-write';
import { parseForView } from '../src/app/payload';
import { block, flat, prism, type Tri } from './solids';

const end = <T,>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const base: Omit<ScanAsk, 'tri' | 'min' | 'max'> = { top: 0, floor: -9, dia: 6, nose: 3, leave: 0, step: 1, tol: 0.02, most: 3, along: 'x', way: 'zig', link: true, box: null, tan: 1, safe: 10, gap: 1, mm: 1, left: null };
const boxOf = (t: readonly Tri[], k: 'min' | 'max'): number[] => [0, 1, 2].map((a) => Math[k](...t.flat().map((p) => p[a]!)));
const scan = (tris: readonly Tri[], more: Partial<ScanAsk> = {}): ScanMade => {
  const got = end(makeScan({ ...base, tri: flat(tris), min: boxOf(tris, 'min'), max: boxOf(tris, 'max'), ...more }));
  if ('fault' in got) throw new Error(got.fault);
  return got;
};
type At = readonly [x: number, y: number, z: number];
/** 이송으로 간 이동들을 잘게 나눈 자리들 */
const ways = (m: ScanMade, each = 0.02): At[] =>
  m.steps.flatMap((q, k, l): At[] => {
    const p = l[k - 1];
    if (!p || !q.how) return [];
    const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) / each));
    return Array.from({ length: n + 1 }, (_, i) => [p.x + ((q.x - p.x) * i) / n, p.y + ((q.y - p.y) * i) / n, p.z + ((q.z - p.z) * i) / n] as const);
  });
const span = (l: readonly number[]): [number, number] => [l.reduce((a, b) => Math.min(a, b), Infinity), l.reduce((a, b) => Math.max(a, b), -Infinity)];
/** 단면(x, z)에서 점과 선분의 거리 */
const gap = (x: number, z: number, [ax, az]: readonly number[], [bx, bz]: readonly number[]): number => {
  const [u, v] = [bx! - ax!, bz! - az!];
  const s = Math.max(0, Math.min(1, ((x - ax!) * u + (z - az!) * v) / (u * u + v * v)));
  return Math.hypot(x - ax! - s * u, z - az! - s * v);
};

describe('줄을 따라가는 길', () => {
  it('줄의 사이와 골의 높이는 서로를 정한다. 코너 R은 평평한 데만큼 넓게 간다', () => {
    const [ball, bull] = [tipOf(6, 3), tipOf(10, 1)];
    expect([scallopOf(ball, 1), stepFor(ball, 0.1), scallopOf(bull, 8), stepFor(bull, 0.1)]).toEqual([3 - Math.sqrt(9 - 0.25), 2 * Math.sqrt(9 - 2.9 ** 2), 0, 2 * (4 + Math.sqrt(1 - 0.81))].map((v) => expect.closeTo(v, 9)));
  });
  it('뾰족한 능선을 가로지르고 바닥으로 곧게 떨어지는 벽을 지나도, 볼은 면에 꼭 닿은 데와 넣은 벗어남 사이에만 있다. 남길 살은 면에 수직으로 남는다', () => {
    // 단면: (0, −8) → (8, −1) → (16, −8)의 지붕. 그 밑은 −10까지 곧은 벽이고 공구의 바닥은 −9다
    const roof = prism([[0, -10], [16, -10], [16, -8], [8, -1]], 0, 2).concat(prism([[0, -10], [16, -10], [8, -1], [0, -8]], 0, 2));
    const sides = [[[0, -12], [0, -8]], [[0, -8], [8, -1]], [[8, -1], [16, -8]], [[16, -8], [16, -12]]] as const;
    for (const leave of [0, 0.3]) {
      const m = scan(roof, { leave });
      const all = ways(m).filter(([, y]) => y >= 0 && y <= 2);
      const off = all.map(([x, , z]) => sides.reduce((d, [a, b]) => Math.min(d, gap(x, z + 3, a, b)), Infinity) - 3 - leave);
      // 바닥을 달리는 데와 그리로 내려가는 데는 모형에서 멀어도 된다
      const near = off.filter((_, k) => all[k]![2] > -9 + 0.02 && all[k]![0] > -2.9 && all[k]![0] < 18.9);
      expect([all.length > 1000, span(off)[0] > 0.0005, span(near)[1] < 0.02]).toEqual([true, true, true]);
      // 줄은 모형을 담는 네모의 밖까지: 옆면도 꼭 닿아 깎는다
      expect([m.rows[0]! < -3 - leave, m.rows[0]! > -3 - leave - 0.02, m.step <= 1]).toEqual([true, true, true]);
    }
  });
  it('볼과 반지름이 거의 같은 골에서 벽으로 오르는 데(높이가 S자로 굽음)에서도 넣은 벗어남보다 멀리 떨어지지 않는다', () => {
    // 반지름 3.2의 반원을 열여섯으로 나눈 골. 볼은 반지름 3이다
    const ring = Array.from({ length: 17 }, (_, k) => [3.2 * Math.cos(Math.PI + (Math.PI * k) / 16), 3.2 * Math.sin(Math.PI + (Math.PI * k) / 16)] as const);
    const part = ring.slice(1).flatMap((b, k) => ((a) => prism([[a[0], -5], [b[0], -5], [b[0], b[1]], [a[0], a[1]]], 0, 2))(ring[k]!)).concat(prism([[-6, -5], [-3.2, -5], [-3.2, 0], [-6, 0]], 0, 2), prism([[3.2, -5], [6, -5], [6, 0], [3.2, 0]], 0, 2));
    const top = [[-6, 0], ...ring, [6, 0]];
    for (const leave of [0, 0.1, 0.15]) {
      const off = ways(scan(part, { floor: -4, leave }), 0.01).filter(([x, y]) => y >= 0 && y <= 2 && Math.abs(x) < 6).map(([x, , z]) => top.slice(1).reduce((d, b, k) => Math.min(d, gap(x, z + 3, top[k]!, b)), Infinity) - 3 - leave);
      expect([off.length > 1000, span(off)[0] > 0.0005, span(off)[1] < 0.02]).toEqual([true, true, true]);
    }
  });
  it('급속은 안전 높이에서만 옆으로 가고, 다음 줄로는 면을 따라 가거나 들어 올린다. 한쪽으로만 깎으면 하향은 깎지 않은 살을 오른쪽에 둔다', () => {
    const plate = block(0, 0, -9, 12, 4, -6);
    const sideways = (m: ScanMade): boolean => m.steps.every((q, k, l) => q.how || !k || q.z === 10 || (q.x === l[k - 1]!.x && q.y === l[k - 1]!.y));
    const [along, lift, climb, up] = [{}, { link: false }, { way: 'climb' as const }, { way: 'up' as const }].map((o) => scan(plate, o));
    expect([along!, lift!, climb!, up!].map((m) => [sideways(m), m.lifts])).toEqual([[true, 1], [true, lift!.rows.length], [true, climb!.rows.length], [true, up!.rows.length]]);
    // 판의 위(Z −6)를 지나는 이동이 가는 쪽
    const ways2 = (m: ScanMade): number[] => [...new Set(m.steps.flatMap((q, k, l) => (k && q.how === 2 && q.z > -6.001 && Math.abs(q.x - l[k - 1]!.x) > 1 ? [Math.sign(q.x - l[k - 1]!.x)] : [])))];
    // 줄이 Y+로 늘어나므로 깎지 않은 살은 Y+에 있다: X−로 가면 그것이 오른쪽이다
    expect([ways2(climb!), ways2(up!), ways2(along!).length]).toEqual([[-1], [1], 2]);
  });
  it('바닥 Z보다 낮은 데로 이어지는 비탈에서는 공구가 닿지 않는 첫 줄까지 바닥을 지난다: 그 줄이 없으면 줄의 사이보다 넓게 살이 남는다. 그보다 먼 데는 지나지 않는다', () => {
    // 45도로 내려가는 비탈: x 0에서 −2, x 10에서 −12. 바닥 −6의 볼(반지름 3)은 가운데가 x 4 + 3 × tan(22.5도) = 5.243보다 왼쪽일 때 닿는다
    const hill = prism([[0, -14], [10, -14], [10, -12], [0, -2]], 0, 4).concat(block(10, 0, -14, 30, 4, -12));
    const rows = (step: number): number[] => {
      const m = scan(hill, { floor: -6, along: 'y', step });
      return [...new Set(m.steps.filter((q) => q.how).map((q) => q.x))].sort((a, b) => b - a);
    };
    for (const step of [1, 2.5]) {
      const own = rows(step);
      expect([own[0]! > 5.243, own[0]! < 5.243 + step + 0.1, own[1]! < 5.243 + 0.1]).toEqual([true, true, true]);
    }
  });
  it('벽을 내려가는 이동은 내려가는 이송으로 적고, 네모를 넣으면 공구의 가운데가 그 밖으로 가지 않는다. 모형이 없는 데와 한 줄도 닿지 않는 데는 짓지 않는다', () => {
    const plate = block(0, 0, -9, 12, 4, -4);
    const m = scan(plate);
    const falls = m.steps.flatMap((q, k, l) => (k && q.how && l[k - 1]!.z - q.z > 0.5 && Math.hypot(q.x - l[k - 1]!.x, q.y - l[k - 1]!.y) < 0.1 ? [q.how] : []));
    expect([falls.length > 4, falls.every((h) => h === 1)]).toEqual([true, true]);
    const own = scan(plate, { box: [2, 1, 9, 3] });
    expect([span(own.steps.map((q) => q.x)), span(own.steps.map((q) => q.y))]).toEqual([[2, 9], [1, 3]]);
    expect(end(makeScan({ ...base, tri: flat(plate), min: [0, 0, -9], max: [12, 4, -4], box: [40, 40, 50, 50] }))).toEqual({ fault: 'miss' });
  });
  it('모형까지 재어 넣은 것보다 두껍게 남은 골에는 들어가지 않는다. 벽에 선 얇은 살은 높아도 깎는다. 급속은 남은 소재의 위에서 그친다', () => {
    // 폭 8의 골(x 6 ~ 14, 바닥 −8)을 황삭이 걷지 못해 −1까지 차 있다. 그 밖에는 0.4씩 남았다
    const part = [...block(0, 0, -9, 20, 4, -8), ...block(0, 0, -9, 6, 4, -2), ...block(14, 0, -9, 20, 4, -2)];
    const spec = { x0: 0, y0: 0, nx: 81, ny: 17, dx: 0.25, dy: 0.25, top: 0, bottom: -10 };
    const fill = (deep: number): Float32Array => Float32Array.from({ length: spec.nx * spec.ny }, (_, k) => ((x) => (x > 6 && x < 14 ? (x < 6.4 || x > 13.6 ? -1.6 : deep) : -1.6))((k % spec.nx) * spec.dx));
    const into = (m: ScanMade): number => span(ways(m, 0.1).map(([x, y, z]) => (x > 9.1 && x < 10.9 && y > 0 && y < 4 ? z : 0)))[0];
    const [full, thin] = [-1, -7.6].map((deep) => scan(part, { most: 2, left: { spec, h: fill(deep), more: 0.4 } }));
    expect([into(full!) > -3, full!.skips.length > 0, Math.abs(into(thin!) + 8) < 0.02, thin!.skips]).toEqual([true, true, true, []]);
    // 처음 내려가는 급속은 공구의 둘레에 남은 소재의 꼭대기(−1.6)에서 1 위까지다(길이 면에서 떨어진 0.4 × 0.02까지)
    const inside = scan(part, { most: 2, left: { spec, h: fill(-7.6), more: 0.4 }, box: [1, 1, 19, 3] });
    const down = inside.steps.find((q, k, l) => k && !q.how && q.z < l[k - 1]!.z) ?? inside.steps[0]!;
    expect([down.z, full!.lifts > thin!.lifts]).toEqual([expect.closeTo(-1.6 + 1 + 0.008, 6), true]);
    expect(end(makeScan({ ...base, most: 0.1, tri: flat(part), min: [0, 0, -9], max: [20, 4, -2], box: [8, 1, 12, 3], left: { spec, h: fill(-1), more: 0.4 } }))).toEqual({ fault: 'heavy' });
  });
});

describe('다시 읽은 이동에서 잰 골', () => {
  it('비스듬히 달린 볼과 코너 R이 점에 남기는 높이는, 이동을 잘게 나눠 대어 본 가장 낮은 높이다', () => {
    const worst = [[6, 3], [10, 1.5], [8, 0]].flatMap(([d, n]) => {
      const t = tipOf(d!, n!);
      return [[0, 0, 0, 4, 2, 3], [0, 0, 0, 4, 2, 0], [1, 1, 2, 1, 1, -2], [0, 0, 5, 0.3, 0.1, -5]].flatMap(([ax, ay, az, bx, by, bz]) =>
        [[1, 1.7], [3.9, 0.2], [-1.2, 0.4], [0.2, -2.4], [20, 0]].map(([x, y]) => {
          let low = Infinity;
          for (let i = 0; i <= 2000; i++) {
            const [u, v, w] = [ax! + ((bx! - ax!) * i) / 2000, ay! + ((by! - ay!) * i) / 2000, az! + ((bz! - az!) * i) / 2000];
            const r = Math.hypot(u - x!, v - y!);
            if (r < t.r) low = Math.min(low, w + rise(t, r));
          }
          const got = sweptAt(t, ax!, ay!, az!, bx!, by!, bz!, x!, y!);
          return low === Infinity ? +(got !== Infinity) : Math.abs(got - low);
        }),
      );
    });
    expect([worst.length, span(worst)[1] < 0.01]).toEqual([60, true]);
  });

  /** 다듬기만 한 글로 보고 재기: 마디의 높이는 줄들이 남긴 것 그대로 */
  const see = (tris: readonly Tri[], m: ScanMade, more: Partial<ScanAsk> = {}) => {
    const q = { ...base, ...more };
    const reach = new Reach(flat(tris), 1);
    const spec = { x0: 0, y0: 0, nx: 41, ny: 31, dx: 0.5, dy: 0.4, top: 0, bottom: -10 };
    const tip = tipOf(q.dia, q.nose);
    const points = Float64Array.from([m.steps[0]!, ...m.steps].flatMap((p) => [p.x, p.y, p.z]));
    const moves = { count: m.steps.length, kind: m.steps.map((p) => +(p.how > 0)), points };
    const node = (f: (x: number, y: number) => number): Float32Array => Float32Array.from({ length: spec.nx * spec.ny }, (_, k) => f((k % spec.nx) * spec.dx, Math.floor(k / spec.nx) * spec.dy));
    const left = node((x, y) => m.steps.reduce((z, p, k) => (p.how && k ? Math.min(z, sweptAt(tip, m.steps[k - 1]!.x, m.steps[k - 1]!.y, m.steps[k - 1]!.z, p.x, p.y, p.z, x, y)) : z), 0));
    const top = node((x, y) => reach.over({ flat: 0, nose: 0, slope: 0, r: 1e-7 }, x, y, -10));
    const pass: ScanPass = { block: 0, tip, leave: q.leave, tol: q.tol, along: q.along, rows: m.rows, skips: m.skips, step: m.step, flat: m.flat, box: q.box, floor: q.floor, rough: 1.4 };
    return end(seeScan(reach, top, { moves, tool: new Uint8Array(moves.count), tips: [tip], passes: [pass], spec, left, known: false, mm: 1 }));
  };
  it('평평한 데에는 넣은 골이, 줄과 나란한 벽 곁에는 줄의 사이까지의 살이, 벽의 밑 귀에는 볼이 들어가지 못한 살이 남는다고 말한다', () => {
    // 판(−6) 위의 y 5.3 ~ 12에 높이 −1의 덩어리: 벽이 X와 나란하다
    const part = [...block(0, 0, -9, 20, 12, -6), ...block(0, 5.3, -8, 20, 12, -1)];
    const m = scan(part, { step: 1.5 });
    const got = see(part, m, { step: 1.5 });
    // 벽에 꼭 닿는 자리는 y 2.3이다. 그 안쪽의 가장 가까운 줄이 모자란 만큼 벽에 살이 남고, 볼의 가운데보다 조금 아래까지는 더 두껍다
    const last = Math.max(...m.rows.filter((y) => y < 2.3));
    expect([got.high!.h > 2.3 - last, got.high!.h < 2.3 - last + 0.3, got.high!.y < 5.3 && got.high!.y > 3.7]).toEqual([true, true, true]);
    expect([got.high!.h > m.flat, got.high!.h < 1.5, got.flats.map((f) => [f.z, Math.round(f.area / 10)])]).toEqual([true, true, [[-1, 14], [-6, 11]]]);
    // 황삭을 따로 한 글이면 다듬기 앞의 소재는 모형을 모든 쪽으로 1.4 부풀린 것이다: 판의 위, 벽에서 1.3 떨어진 데(모서리의 둘레), 소재의 윗면에서 잘린 덩어리의 위
    expect([5, 10, 20].map((j) => got.before![j * 41 + 20])).toEqual([-4.6, -1 + Math.sqrt(1.96 - 1.69), 0].map((v) => expect.closeTo(v, 5)));
    // 방향을 바꾸면 벽을 오르내리므로 벽 곁의 살이 없어진다. 밑의 귀에는 볼이 들어가지 못해 두 면에서 3 − c ÷ √2까지 남는다(c = 두 줄의 가운데에서 본 볼의 반지름 √(9 − (사이 ÷ 2)²)). 길의 벗어남 0.02가 더해진다
    const turned = see(part, scan(part, { step: 1.5, along: 'y' }), { step: 1.5, along: 'y' });
    const over = turned.left.reduce((w, l) => Math.max(w, l.thick), 0) - (3 - Math.sqrt(9 - (m.step / 2) ** 2) * Math.SQRT1_2);
    expect([turned.high!.h < 0.3, over > 0, over < 0.04, turned.left.every((l) => l.narrow && Math.abs(l.y - 5.3) < 3)]).toEqual([true, true, true, true]);
  });
  it('길을 모형 쪽으로 옮긴 글은 파먹는다고, 남길 살 안으로만 들어간 글은 얇게 깎는다고 한다', () => {
    const plate = block(0, 0, -9, 12, 4, -6);
    const reach = new Reach(flat(plate), 1);
    const m = scan(plate, { leave: 0.2 });
    const spec = { x0: 20, y0: 20, nx: 2, ny: 2, dx: 1, dy: 1, top: 0, bottom: -10 };
    const look = (down: number): unknown => {
      const points = Float64Array.from([m.steps[0]!, ...m.steps].flatMap((p) => [p.x, p.y, p.z - (p.how === 2 ? down : 0)]));
      const moves = { count: m.steps.length, kind: new Uint8Array(m.steps.length).fill(1), points, tool: new Int32Array(m.steps.length), flags: new Uint16Array(m.steps.length), arc: new Int32Array(m.steps.length).fill(-1), arcCenter: new Float64Array(0), arcPlane: new Uint8Array(0), arcSweep: new Float64Array(0), line: new Uint32Array(m.steps.length) };
      const bad = end(seeGouge(reach, new Float32Array(4), { moves, tool: new Uint8Array(moves.count), tips: [tipOf(6, 3)], keep: [0.2], spec, left: new Float32Array(4), mm: 1 }));
      return bad && bad.fault;
    };
    expect([0, 0.05, 0.3].map(look)).toEqual([null, 'keep', 'gouge']);
  });
});

describe('황삭과 한 글로', () => {
  const zero = { leave: 0, under: 0, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0, cycle: 'drill', enter: 'ramp', top: null, down: 0, side: 0 } as const;
  const part = [...block(0, 0, -9, 20, 6, -6), ...prism([[4, -7], [14, -7], [14, -1], [4, -4]], 0, 6)];
  const model = { name: 'm', min: [0, 0, -9], max: [20, 6, -1] };
  const rough: CraftPart = { ...zero, kind: 'solid', tool: { call: '1', h: null, dia: 8, spin: 3000, feed: 900, plunge: 300 }, floor: -9, down: 2, side: 5, leave: 0.3, under: 0.2, angle: 5, way: 'climb', solid: { along: 'x', ...model } };
  const fine = (more: Partial<NonNullable<CraftPart['scan']>> = {}, tool: Partial<CraftPart['tool']> = {}): CraftPart => ({ ...zero, kind: 'scan', tool: { call: '2', h: null, dia: 6, nose: 3, ball: true, spin: 8000, feed: 1200, plunge: 400, ...tool }, floor: -9, way: 'zig', angle: 45, scan: { along: 'x', ...model, step: 1, high: null, tol: 0.02, most: 2.5, rough: null, link: true, box: null, ...more } });
  const job = (parts: CraftPart[]): CraftJob => ({ stock: { x: 20, y: 6, top: 0, bottom: -9 }, origin: 'corner', safe: 10, gap: 1, clear: 2, mm: 1, parts });
  const why = (parts: CraftPart[]): string[] => ((r) => (r.ok ? [] : r.whys.map((w) => `${w.part} ${w.text}`)))(end(makeCraft(job(parts))));
  it('지을 수 없는 값과 차례를 말한다', () => {
    const dummy = { fault: 'miss' } as const;
    const made = (p: CraftPart): CraftPart => ({ ...p, scan: { ...p.scan!, made: dummy } });
    expect([fine({}, { nose: 0, ball: false }), fine({ tol: 0.004 }), fine({ step: 5.95 }), fine({ step: null, high: 2.5 }), fine({ most: 3.1 }), fine({ rough: 2.6 }), fine({ box: [3, 0, 2, 4] }), fine({ rough: 1 })].map((p) => why([made(p)]))).toEqual([['0 scan-flat'], ['0 scan-tol'], ['0 scan-wide'], ['0 scan-high'], ['0 scan-most'], ['0 scan-rough'], ['0 scan-box'], ['0 scan-miss']]);
    const done: CraftPart = { ...rough, solid: { ...rough.solid!, made: { fault: 'miss' } } };
    expect([why([fine(), done]), why([done, { ...zero, kind: 'bolt', tool: rough.tool, floor: -5, angle: 3, way: 'climb' }])]).toEqual([['0 scan-order', '1 solid-miss'], ['0 solid-miss', '1 solid-mix']]);
  });
  it('윗면을 깎고 황삭한 뒤 볼로 바꿔 다듬는 글은 확인을 모두 지나고, 한 줄의 Z를 고치면 잡힌다', () => {
    const tri = flat(part);
    const j = job([rough, fine()]);
    rough.solid!.made = end(makeSolid({ ...solidAsk(j, 0)!, tri }));
    const before = end(makeCraft(job([rough]))) as { cuts: CraftCut[] };
    const { ask, before: was } = scanAsk(j, 1, before.cuts)!;
    // 황삭의 가장 깊은 층(2까지)과 바닥에 남긴 살(0.2)까지는 면보다 높이 남아 있을 수 있다
    expect([was!.more, was!.cuts.length, was!.cuts[0]!.dia]).toEqual([expect.closeTo((rough.solid!.made as { deep: number }).deep + 0.2, 9), 1, 8]);
    j.parts[1]!.scan!.made = end(makeScan({ ...ask, tri, left: null }));
    const cuts = end(makeCraft(j)) as { ok: boolean; cuts: CraftCut[] };
    const head: CraftHead = { dialect: 'fanuc', inch: false, wcs: 'G54', cool: false };
    const made = writeCraft(j, cuts.cuts, head);
    const check = (text: string): unknown => ((s) => (s.ok ? s.facts.map((f) => f.floor) : s.fault))(end(checkCraft(j, cuts.cuts, made, head, parseForView('a.nc', new TextEncoder().encode(text), { dialect: 'fanuc', lathe: false } as never).nc as unknown as CraftDoc)));
    expect(['(1 ROUGHING FROM 3D MODEL', 'ON FLOORS - FINISHED BELOW)', 'T2 M6 (T2 D6 BALL END MILL)', '(2 FINISHING FROM 3D MODEL Z-9)', '(LINES ALONG X EVERY 0.925 - LEAVES 0)'].filter((t) => !made.text.includes(t))).toEqual([]);
    // 소재와 같은 판의 둘레에는 황삭이 내려갈 데가 없어 판의 위(−6 + 0.2)에서 그치고, 다듬기는 옆면까지 −9로 내려간다
    expect(check(made.text)).toEqual([-5.8, -9]);
    const at = made.text.lastIndexOf('Z-9. F400.');
    expect(at > made.text.indexOf('FINISHING') && check(`${made.text.slice(0, at)}Z-9.1 F400.${made.text.slice(at + 10)}`)).toBe('path');
  });
});
