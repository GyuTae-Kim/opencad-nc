/**
 * 594차: 탭(브리지)으로 붙은 바깥 틀 가르기(src/sim/frame.ts) — 한쪽만 깎는 부품과 뒤집어 두 번 물려 깎는 부품.
 * 부품은 60 × 40 × 10(윗면 Z0), 소재는 사방으로 30 크고, 지름 10 날이 둘레를 한 바퀴 돈다. 홈의 폭은 10이고, 부피는 손으로 센다. 격자는 긴 변 48칸(한 칸 2.5 mm).
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { goalSetup, goalTurns, type GoalPlace, type ShapeDoc } from '../src/app/shape-setup';
import { compareFlip } from '../src/sim/flip';
import { MARK_MORE, MAX_GRID_NODES, type HeightGrid } from '../src/sim/grid';
import type { SimBox } from '../src/sim/setup';
import { compareShapes, type ShapeResult } from '../src/sim/shape';
import { boxOf, lookStl, readStl } from '../src/sim/target';
import { binary, boxes, type Tri } from './stl-parts';

const read = (t: string): ShapeDoc => {
  const r = parseForView('a.nc', new TextEncoder().encode(t), { turns: true, part: true });
  return { nc: r.nc ?? null, mpr: null, scene: r.scene } as ShapeDoc;
};
const box = (...v: number[]): SimBox => ({ min: v.slice(0, 3), max: v.slice(3) }) as unknown as SimBox;
type Got = ShapeResult & { grid: HeightGrid | null };
function compare(nc: string, tris: readonly Tri[], stock: SimBox | null, o: { cells?: number; below?: string } = {}): Got {
  const d = read(nc);
  // 아래에서 깎는 프로그램은 X축을 축으로 뒤집은 물림: (x, 40 − y, −z − 10)
  const at: GoalPlace = { unit: 'mm', shift: [0, 0, 0], tol: 0.05, ...(o.below ? { more: [{ doc: read(o.below), pose: { up: 1, turn: 0 }, shift: [0, 40, -10] }] } : {}) };
  const stl = readStl(binary(tris));
  const { turn, more } = goalTurns(d, at);
  const g = goalSetup(d, { ...lookStl(stl, turn, MAX_GRID_NODES), ...(more ? { more: more.map((m) => boxOf(stl, m)) } : {}) }, at, { tools: {}, stock: () => stock, wcs: String, phone: false, cells: o.cells ?? 48 });
  if (!('input' in g.ready)) throw new Error(JSON.stringify(g.ready));
  const run = (g.ready.input.flip ? compareFlip : compareShapes)(g.ready.input, stl);
  for (;;) {
    const r = run.next();
    if (r.done) return { ...r.value.result, grid: r.value.grid };
  }
}
/** 자리마다 [탭 · 남은 살(+) · 파먹은 곳(−), 부피, 깊이]를 부피가 큰 것부터. */
const says = (r: Got): (string | number)[][] => r.places.map((p) => [p.tab ? '탭' : p.more ? '+' : '-', p.volume, Math.round(p.depth * 100) / 100]);
const near = (what: string, volume: number, depth: number, by = 0.05): unknown[] => [what, expect.closeTo(volume, -Math.log10(2 * by * volume)), depth];

const HEAD = '%\nO1\n(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=6. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\nT1 M6\n';
/** 날을 드는 곳: 변(0 앞 · 1 오른쪽 · 2 뒤 · 3 왼쪽)의 자리 at을 가운데로 한 목 폭 neck, 높이 z(ramp면 거기까지 비스듬히 올랐다 내려온다) */
interface Lift {
  side: number;
  at: number;
  neck: number;
  z: number;
  ramp?: boolean;
}
/** 네모 [x0, y0, x1, y1]의 둘레를 off만큼 밖에서 한 바퀴(안쪽이면 음수). skin = 그 변만 이만큼 더 밖 */
function ring([x0, y0, x1, y1]: readonly number[], off: number, deep: number, lifts: readonly Lift[] = [], skin: readonly number[] = [0, 0, 0, 0]): string {
  const [l, f, r, b] = [x0! - off - skin[3]!, y0! - off - skin[0]!, x1! + off + skin[1]!, y1! + off + skin[2]!];
  const ends = [r, b, l, f];
  let s = `G0 Z20\nG0 X${l} Y${f}\nG1 Z${deep} F200\n`;
  ends.forEach((end, side) => {
    const [ax, dir] = [side % 2 ? 'Y' : 'X', side < 2 ? 1 : -1];
    for (const q of lifts.filter((v) => v.side === side).sort((p, v) => dir * (p.at - v.at))) {
      const h = q.neck / 2 + Math.min(5, Math.abs(off));
      s += `G1 ${ax}${q.at - dir * h}\n${q.ramp ? `G1 ${ax}${q.at} Z${q.z}\nG1 ${ax}${q.at + dir * h} Z${deep}\n` : `G1 Z${q.z}\nG1 ${ax}${q.at + dir * h}\nG1 Z${deep}\n`}`;
    }
    s += `G1 ${ax}${end}\n`;
  });
  return `${s}G0 Z20\n`;
}
const P = [0, 0, 60, 40];
const PART = boxes([[0, 0, -10, 60, 40, 0, 1]]);
const STOCK = box(-30, -30, -10, 90, 70, 0);
const DEEP = -10.2;
const OPEN = 5;
/** 둥근 날이 양옆에 남긴 탭의 넓이: 목 폭 × 10 + (4 − π) · 25 */
const flat = (neck: number): number => neck * 10 + (4 - Math.PI) * 25;
/** 홈 밖의 소재: 120 × 100에서 80 × 60(바깥 모서리는 반지름 5)을 뺀 것 × 두께 10 */
const FRAME = (120 * 100 - (80 * 60 - (4 - Math.PI) * 25)) * 10;
const cut = (lifts: readonly Lift[], skin?: readonly number[], deep = DEEP): string => HEAD + ring(P, 5, deep, lifts, skin);

/** 비스듬히 오르내린 탭의 부피: 날이 지나는 동안의 가장 낮은 높이를 0.1 mm 칸으로 센다(홈의 가운데에서 잰 x, y) */
function ramp(neck: number, z: number): number {
  let v = 0;
  const half = neck / 2 + 5;
  for (let y = -4.95; y < 5; y += 0.1)
    for (let x = -half + 0.05; x < half; x += 0.1) {
      const far = Math.min(half, Math.abs(x) + Math.sqrt(25 - y * y));
      v += Math.max(0, z + ((DEEP - z) * far) / half + 10) * 0.01;
    }
  return v;
}

describe('탭으로 붙은 틀', () => {
  it('탭마다 한 줄이고 틀은 부피만 따로 적는다: 낮은 탭 · 판 두께만큼 높은 탭 · 삼각 탭. 틀은 칠하지 않는다', () => {
    const r = compare(cut([{ side: 0, at: 30, neck: 4, z: -7 }, { side: 1, at: 20, neck: 6, z: OPEN }, { side: 2, at: 30, neck: 8, z: -4, ramp: true }]), PART, STOCK);
    expect(says(r)).toEqual([near('탭', flat(6) * 10, 10), near('탭', flat(4) * 3, 3), near('탭', ramp(8, -4), expect.any(Number) as never)]);
    expect([r.held, r.rest, r.less]).toEqual([expect.closeTo(FRAME, -3), 0, 0]);
    const g = r.grid!;
    const at = (x: number, y: number): number => g.mark[Math.round((y - g.spec.y0) / g.spec.dy) * g.spec.nx + Math.round((x - g.spec.x0) / g.spec.dx)]!;
    expect([at(30, -5), at(65, 20), at(-20, -20), at(80, 60)]).toEqual([MARK_MORE, MARK_MORE, 0, 0]);
  });

  it('탭이 하나여도, 모서리에 걸려도, 홈을 두 번 지나가도', () => {
    expect(says(compare(cut([{ side: 3, at: 20, neck: 4, z: -7 }]), PART, STOCK))).toEqual([near('탭', flat(4) * 3, 3)]);
    // 앞 오른쪽 모서리: 앞 변을 x 57에서 들어 오른쪽 변의 y 3에서 내린다 — 홈의 가운데 길로 잰 목의 길이는 6
    const corner = HEAD + `G0 X-5 Y-5\nG1 Z${DEEP} F200\nG1 X57\nG1 Z-6\nG1 X65\nG1 Y3\nG1 Z${DEEP}\nG1 Y45\nG1 X-5\nG1 Y-5\nG0 Z20\n`;
    // 65 − 57 + 3 + 5 = 16에서 날 하나를 뺀 6. 모서리의 바깥은 날의 둥근 만큼(1 − π/4) · 25가 더 깎이지 않아 틀이다
    expect(says(compare(corner, PART, STOCK))).toEqual([['탭', expect.any(Number), 4]]);
    const twice = HEAD + ring(P, 11, DEEP, [{ side: 0, at: 30, neck: 4, z: -7 }]) + ring(P, 5, DEEP, [{ side: 0, at: 30, neck: 4, z: -7 }]);
    const r = compare(twice, PART, STOCK);
    expect(says(r)).toEqual([['탭', expect.any(Number), 3]]);
    // 목 4 × 홈 16에 두 날의 둥근 틈
    expect(r.more).toBeGreaterThan(4 * 16 * 3);
    expect(r.more).toBeLessThan((4 * 16 + 2 * (4 - Math.PI) * 25) * 3);
    expect(r.held).toBeCloseTo((120 * 100 - (92 * 72 - (4 - Math.PI) * 25)) * 10, -3);
  });

  it('탭 말고 덜 깎은 곳은 그대로 남은 살이다: 깎지 않은 변 · 벽의 얇은 살 · 부품 위의 살 · 넓은 곳. 부피의 합은 가르기 전과 같다', () => {
    const tab: Lift = { side: 2, at: 30, neck: 4, z: -7 };
    // 오른쪽 변을 통째로 깎지 않음: 길이 40에 날의 둥근 끝 둘
    const side = compare(cut([tab, { side: 1, at: 20, neck: 30, z: OPEN }]), PART, STOCK);
    expect(says(side)).toEqual([near('+', flat(30) * 10, 10), near('탭', flat(4) * 3, 3)]);
    // 뒤쪽 벽에 0.4가 남고 탭이 거기에 이어짐: 탭의 밑동(목 4에 날의 둥근 만큼 벌어진 곳)은 탭에 들고, 그 양옆이 얇은 살이다
    const skin = compare(cut([tab], [0, 0, 0.4, 0]), PART, STOCK);
    expect(says(skin)).toEqual([['탭', expect.any(Number), 10], near('+', 25 * 0.4 * 10, 10, 0.08), near('+', 25 * 0.4 * 10, 10, 0.08)]);
    expect([skin.places[0]!.volume > flat(4) * 3, skin.places[0]!.volume < flat(4) * 3 + 14 * 0.4 * 10]).toEqual([true, true]);
    // 부품의 앞쪽 단(깊이 4, 폭 8)을 깎지 않았고 탭이 그 밑에 있다
    const step = boxes([[0, 0, -10, 60, 40, 0, 1], [0, 0, -4, 60, 8, 0, 0]]);
    const over = compare(cut([{ ...tab, side: 0 }]), step, STOCK);
    expect(says(over)).toEqual([near('+', 60 * 8 * 4, 4), near('탭', flat(4) * 3, 3, 0.1)]);
    // 날 지름의 두 배가 넘는 폭은 낮아도 탭이라 하지 않는다
    const wide = compare(cut([{ side: 0, at: 30, neck: 22, z: -7 }]), PART, STOCK);
    expect(says(wide)).toEqual([near('+', flat(22) * 3, 3)]);
    expect([side, skin, over, wide].map((r) => Math.round(r.held! / FRAME * 100))).toEqual([100, 100, 100, 100]);
  });

  it('둘레의 절반이 붙었거나, 바닥에 얇게 남았거나, 둘레를 깎지 않았으면 가르지 않는다', () => {
    const many = [0, 2].flatMap((side) => [10, 30, 50].map((at) => ({ side, at, neck: 12, z: OPEN }))).concat([1, 3].flatMap((side) => [8, 32].map((at) => ({ side, at, neck: 12, z: OPEN }))));
    const lots = [compare(cut(many), PART, STOCK), compare(cut([], undefined, -9.7), PART, STOCK), compare(HEAD + 'G0 X30 Y20\nG1 Z-0.01 F200\nG1 X31\nG0 Z20\n', PART, STOCK)];
    expect(lots.map((r) => [r.places.filter((p) => p.volume > 50).map((p) => p.tab ?? p.more), r.held, r.rest])).toEqual([[[true], undefined, 0], [[true], undefined, 0], [[true], undefined, 0]]);
    expect(lots[1]!.more).toBeCloseTo(FRAME + (4800 - (4 - Math.PI) * 25 - 2400) * 0.3, -3);
  });

  it('부품 여럿을 문 틀, 두 부품을 잇는 탭, 구멍의 심, 소재 끝에 닿지 않는 고리', () => {
    const Q = [90, 0, 150, 40];
    const two = boxes([[0, 0, -10, 60, 40, 0, 1], [90, 0, -10, 150, 40, 0, 1]]);
    const nest = compare(HEAD + ring(P, 5, DEEP, [{ side: 1, at: 20, neck: 4, z: -7 }]) + ring(Q, 5, DEEP, [{ side: 3, at: 20, neck: 4, z: -6 }, { side: 0, at: 120, neck: 4, z: -7 }]), two, box(-30, -30, -10, 180, 70, 0), { cells: 84 });
    expect(says(nest)).toEqual([near('탭', flat(4) * 4, 4), near('탭', flat(4) * 3, 3), near('탭', flat(4) * 3, 3)]);
    expect(nest.held).toBeCloseTo((210 * 100 - 2 * (4800 - (4 - Math.PI) * 25)) * 10, -3);
    // 홈 하나를 나눠 쓰는 두 부품: 사이의 탭은 틀에 닿지 않는다
    const share = boxes([[0, 0, -10, 60, 40, 0, 1], [70, 0, -10, 130, 40, 0, 1]]);
    const pair = compare(HEAD + ring(P, 5, DEEP, [{ side: 1, at: 20, neck: 4, z: -7 }]) + ring([70, 0, 130, 40], 5, DEEP, [{ side: 3, at: 20, neck: 4, z: -7 }]), share, box(-30, -30, -10, 160, 70, 0), { cells: 76 });
    expect([says(pair), pair.held, pair.rest > 0]).toEqual([[near('탭', flat(4) * 3, 3)], undefined, true]);
    // 40 × 20 구멍(안쪽 모서리마다 날이 닿지 않는 살)의 심을 탭 하나가 문다
    const hole = boxes([[0, 0, -10, 80, 60, 0, 1], [20, 15, -10, 60, 45, 0, 0]]);
    const plug = compare(HEAD.replace('T1 M6', 'T2 M6') + ring([20, 15, 60, 45], -3, DEEP, [{ side: 0, at: 40, neck: 4, z: -7 }]), hole, box(0, 0, -10, 80, 60, 0), { cells: 60 });
    const small = (1 - Math.PI / 4) * 9 * 10;
    expect(says(plug)).toEqual([near('+', 28 * 18 * 10, 10), near('탭', (4 * 6 + (4 - Math.PI) * 9) * 3, 3, 0.1), ...Array.from({ length: 4 }, () => near('+', small, 10, 0.1))]);
    // 둘레 밖에 한 바퀴를 더 돌아 고리를 떼어 두었다: 고리는 소재 끝에 닿지 않으므로 남은 살이고, 그 바깥은 떨어진 틀이다
    const loop = compare(HEAD + ring(P, 23, DEEP) + ring(P, 5, DEEP, [{ side: 0, at: 30, neck: 4, z: -7 }]), PART, box(-40, -40, -10, 100, 80, 0), { cells: 56 });
    expect(says(loop)).toEqual([near('+', (96 * 76 - 4800 + (4 - Math.PI) * 25) * 10, 10), near('탭', flat(4) * 3, 3)]);
    expect([loop.held, loop.rest]).toEqual([undefined, expect.closeTo((140 * 120 - 116 * 96 + (4 - Math.PI) * 25) * 10, -3)]);
  });

  it('탭의 폭은 그 둘레를 따라간 날로 본다: 창을 가는 날로 딴 부품, 거친 날이 0.5 남긴 뒤 가는 날로 다듬은 둘레', () => {
    // 창 20 × 20을 지름 6으로 땄고(심은 소재 끝에 닿지 않아 남은 살) 바깥은 지름 10으로 땄다: 목 14는 지름 10의 두 배 안이다
    const holed = boxes([[0, 0, -10, 60, 40, 0, 1], [20, 10, -10, 40, 30, 0, 0]]);
    const fine = HEAD.replace('T1 M6', 'T2 M6') + ring([20, 10, 40, 30], -3, DEEP) + 'T1 M6\n' + ring(P, 5, DEEP, [{ side: 0, at: 30, neck: 14, z: -7 }]);
    const small = (1 - Math.PI / 4) * 9 * 10;
    const r = compare(fine, holed, STOCK, { cells: 72 });
    expect(says(r)).toEqual([near('+', 8 * 8 * 10, 10), near('탭', flat(14) * 3, 3), ...Array.from({ length: 4 }, () => near('+', small, 10, 0.1))]);
    expect([r.held, r.rest]).toEqual([expect.closeTo(FRAME, -3), 0]);
    // 소재를 몰라도: 소재의 끝은 거친 날의 바깥 끝(10.5)이다
    const lift: Lift[] = [{ side: 0, at: 30, neck: 6, z: -7 }];
    const rough = HEAD + ring(P, 5.5, DEEP, lift) + 'T2 M6\n' + ring(P, 3, DEEP, lift);
    const guess = compare(rough, PART, null);
    expect(says(guess)).toEqual([['탭', expect.any(Number), 3]]);
    // 목 6 × 홈 10.5에 두 날의 둥근 틈
    expect([guess.more > 6 * 10.5 * 3, guess.more < (6 * 10.5 + (4 - Math.PI) * 25) * 3]).toEqual([true, true]);
  });

  it('소재를 몰라 절삭 범위로 어림하면 탭이 소재 끝에서 끝난다. 칸이 홈의 폭의 2/5보다 크면 가르지 않는다', () => {
    const nc = cut([{ side: 0, at: 30, neck: 4, z: -7 }, { side: 2, at: 20, neck: 4, z: -7 }]);
    const guess = compare(nc, PART, null);
    expect(says(guess)).toEqual([near('탭', flat(4) * 3, 3), near('탭', flat(4) * 3, 3)]);
    const rough = compare(nc, PART, STOCK, { cells: 26 });
    expect(rough.places.map((p) => p.tab)).toEqual([undefined]);
    expect([rough.held, rough.more]).toEqual([undefined, expect.closeTo(FRAME + 2 * flat(4) * 3, -3)]);
  });

  it('삼각형의 차례와 시작 꼭짓점을 바꿔도, 거울로 뒤집어도 같은 답이다', () => {
    const lifts: Lift[] = [{ side: 0, at: 30, neck: 4, z: -7 }, { side: 1, at: 20, neck: 30, z: OPEN }];
    const want = says(compare(cut(lifts), PART, STOCK));
    const mixed = PART.map((t, i) => [...t.slice((i % 3) * 3), ...t.slice(0, (i % 3) * 3)]).reverse();
    const flipX = cut(lifts).replace(/X(-?[\d.]+)/g, (_m, x) => `X${60 - Number(x)}`);
    const same = want.map(([a, v, d]) => near(a as string, v as number, d as number, 0.02));
    expect([says(compare(cut(lifts), mixed, STOCK)), says(compare(flipX, PART, STOCK))]).toEqual([same, same]);
  });
});

describe('뒤집어 두 번 물려 깎는 부품', () => {
  const back = (lifts: readonly Lift[], deep: number): string => HEAD + ring(P, 5, deep, lifts);
  it('두 쪽에서 반씩 딴 둘레에 탭이 남으면 뚫을 곳의 탭이고, 둘째 물림이 탭을 깎아 떼면 떨어진 틀만 남는다', () => {
    // 위에서 5.1, 아래에서 5.1. 아래쪽의 앞 변(그 프로그램의 y 0)은 부품의 뒤쪽이다
    const top = HEAD + ring(P, 5, -5.1);
    const kept = compare(top, PART, STOCK, { below: back([{ side: 0, at: 30, neck: 4, z: -2 }], -5.1) });
    // 위에서 5.1까지 깎였고 아래에서 2까지: 두께 2.9
    expect([says(kept), kept.places[0]!.side, kept.places[0]!.at[1] > 40]).toEqual([[near('탭', flat(4) * 2.9, 2.9)], 2, true]);
    expect([kept.held, kept.rest]).toEqual([expect.closeTo(FRAME, -3), 0]);
    const freed = compare(HEAD + ring(P, 5, DEEP, [{ side: 0, at: 30, neck: 4, z: -7 }]), PART, STOCK, { below: HEAD + 'G0 X10 Y45\nG1 Z-3.2 F200\nG1 X50\nG0 Z20\n' });
    expect([says(freed), freed.held, freed.rest]).toEqual([[], undefined, expect.closeTo(FRAME, -3)]);
  });
});
