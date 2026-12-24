/**
 * 592차: STL을 돌려 놓고, 뒤집어 두 번 물려 깎는 두 프로그램을 목표 모양과 견주는 셈(src/sim/flip.ts)과 준비(src/app/shape-setup.ts).
 *
 * 부품은 STL의 좌표(x · y · z)로 적고, 두 프로그램은 저마다의 좌표로 손으로 옮겨 적는다 — 앱의 돌림 함수로 답을 만들지 않는다.
 * X축을 축으로 뒤집은 물림은 (x, 40 − y, −z − 20), Y축을 축으로 뒤집은 물림은 (60 − x, y, −z − 20)이다. 뒤집는 축을 헷갈려도 부피는 같으므로 부품은 어느 쪽으로도 대칭이 아니다.
 */
import { describe, expect, it } from 'vitest';
import { plainText } from '../src/app/filetext';
import { parseForView } from '../src/app/payload';
import { UPS, flipped, goalSetup, goalTurns, poseOf, type GoalPlace, type GoalSeat, type Pose, type ShapeDoc, type ShapeOptions, type ShapeReady } from '../src/app/shape-setup';
import { compareFlip } from '../src/sim/flip';
import { MAX_GRID_NODES, type HeightGrid } from '../src/sim/grid';
import type { SimBox } from '../src/sim/setup';
import { compareShapes, type ShapeResult } from '../src/sim/shape';
import { boxOf, lookStl, readStl } from '../src/sim/target';
import { binary, bored, boxes, moved, type Tri } from './stl-parts';

const read = (t: string): ShapeDoc => {
  const r = parseForView('a.nc', new TextEncoder().encode(t), { turns: true, part: true });
  return { nc: r.nc ?? null, mpr: null, scene: r.scene } as ShapeDoc;
};
interface Got extends ShapeResult {
  block?: string;
  ready: ShapeReady;
  doubts: string[];
  notes: string[];
  grid: HeightGrid | null;
  under?: HeightGrid;
  first: GoalSeat;
  second?: GoalSeat;
}
type Options = Partial<Omit<GoalPlace, 'more'>> & Partial<Omit<ShapeOptions, 'stock'>> & { stock?: SimBox; below?: { nc: string; pose?: Pose; shift?: number[] } };
function compare(nc: string, tris: readonly Tri[], o: Options = {}): Got {
  const { unit = 'mm', pose, shift = [0, 0, 0], tol = 0.05, stock, below, ...rest } = o;
  const d = read(nc);
  const at: GoalPlace = { unit, shift, tol, ...(pose ? { pose } : {}), ...(below ? { more: [{ doc: read(below.nc), pose: below.pose ?? { up: 1, turn: 0 }, shift: below.shift ?? BACK }] } : {}) };
  const stl = readStl(binary(tris));
  const { turn, more } = goalTurns(d, at, rest.face);
  const g = goalSetup(d, { ...lookStl(stl, turn, MAX_GRID_NODES), ...(more ? { more: more.map((m) => boxOf(stl, m)) } : {}) }, at, { tools: {}, stock: () => stock ?? null, wcs: (v) => `G${54 + v}`, phone: false, cells: 40, ...rest });
  if (!('input' in g.ready)) return { block: plainText(g.ready), first: g, second: g.more?.[0] } as unknown as Got;
  const run = (g.ready.input.flip ? compareFlip : compareShapes)(g.ready.input, stl);
  for (;;) {
    const r = run.next();
    if (r.done) return { ...r.value.result, grid: r.value.grid, under: r.value.under, ready: g.ready, doubts: g.ready.doubts.map((x) => plainText(x.text)), notes: g.ready.notes.map(plainText), first: g, second: g.more?.[0] };
  }
}
const box = (...v: number[]): SimBox => ({ min: v.slice(0, 3), max: v.slice(3) }) as unknown as SimBox;
/** 자리마다 [남음(+) · 파먹음(−)과 쪽(위 · 아래 · 뚫을 곳), 부피, 깊이] */
const says = (r: Got): (string | number)[][] => (r.block ? [[r.block]] : r.places.map((p) => [`${p.more ? '+' : '-'}${['위', '아래', '뚫을 곳'][p.side ?? 0]}`, Math.round(p.volume * 10) / 10, Math.round(p.depth * 100) / 100]));

const TOOLS = '(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\n(T3 D=6. CR=0. - FLAT END MILL)\n';
const HEAD = `%\nO1\n${TOOLS}G21 G90 G17 G54\n`;
const line = (t: number, z: number, ...p: [number, number][]): string => `T${t} M6\nG0 X${p[0]![0]} Y${p[0]![1]}\nZ5\nG1 Z${z} F200\n${p.slice(1).map(([x, y]) => `G1 X${x} Y${y}\n`).join('')}G0 Z5\n`;
/** X축을 축으로 뒤집어 물린 자리: 뒤집은 STL(x, −y, −z)을 옮긴 값 */
const BACK = [0, 40, -20];

/** 60 × 40 × 20 판: 위에 X로 가로지른 홈(y 8~12, 깊이 3), 아래에 Y로 가로지른 홈(x 18~22, 깊이 4)과 y 34 너머의 단(깊이 2) */
const PART = boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0], [18, 0, -20, 22, 40, -16, 0], [0, 34, -20, 60, 40, -18, 0]]);
const STOCK = box(0, 0, -20, 60, 40, 0);
/** 소재 윗면을 스치기만 한다 */
const AIR = HEAD + line(2, 0, [-5, 20], [45, 20]);
const TOP = HEAD + line(2, -3, [-5, 10], [65, 10]);
/** 아래쪽(X축 뒤집기): y' = 40 − y라 단은 y' 0~6 */
const under = (o: { slot?: number; step?: number; x?: number } = {}): string => HEAD + line(2, o.slot ?? -4, [o.x ?? 20, -5], [o.x ?? 20, 45]) + line(1, o.step ?? -2, [-8, 1], [68, 1]);

describe('방향', () => {
  it('스물네 방향이 모두 다른 회전이고, 고른 축이 위로 오고, 돌림은 위에서 보아 반시계다', () => {
    const all = UPS.flatMap((name, up) => [0, 1, 2, 3].map((turn) => ({ name, turn, m: poseOf({ up, turn }) })));
    const at = (m: number[], p: number[]): number[] => [0, 1, 2].map((r) => m[r * 3]! * p[0]! + m[r * 3 + 1]! * p[1]! + m[r * 3 + 2]! * p[2]! + 0);
    const bad = all.filter(({ name, turn, m }) => {
      const axis = [0, 0, 0];
      axis['XYZ'.indexOf(name[1]!)] = name[0] === '-' ? -1 : 1;
      const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((p) => at(m, p)) as [number[], number[], number[]];
      const cross = [x[1]! * y[2]! - x[2]! * y[1]!, x[2]! * y[0]! - x[0]! * y[2]!, x[0]! * y[1]! - x[1]! * y[0]!].map((v) => v + 0);
      // 돌리지 않은 것의 +X가 가는 쪽을 반시계로 turn번: (1, 0) → (0, 1) → (−1, 0) → (0, −1)
      const flat = at(poseOf({ up: UPS.indexOf(name as never), turn: 0 }), [0, 1, 2].map((k) => poseOf({ up: UPS.indexOf(name as never), turn: 0 })[k]!));
      const want = [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]][turn]!;
      const went = at(m, poseOf({ up: UPS.indexOf(name as never), turn: 0 }).slice(0, 3));
      return at(m, axis).join() !== '0,0,1' || cross.join() !== z.join() || flat.join() !== '1,0,0' || went.join() !== want.join();
    });
    expect([bad, new Set(all.map((p) => p.m.join())).size]).toEqual([[], 24]);
    expect([poseOf(flipped({ up: 0, turn: 0 })), poseOf(flipped({ up: 4, turn: 3 }))]).toEqual([[1, 0, 0, 0, -1, 0, 0, 0, -1], poseOf({ up: 4, turn: 3 }).map((v, k) => (k < 3 ? v : 0 - v))]);
  });

  it('눕혀서 저장한 STL은 그 방향으로 세우고 옮기면 맞게 깎은 부품이고, 다른 방향이면 다르다', () => {
    // 위에서 X로 가로지른 홈과 y 36 너머의 얕은 단: 어느 90°로 돌려도 제자리와 다르다
    const flat = boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0], [0, 36, -1, 60, 40, 0, 0]]);
    const nc = TOP + line(1, -1, [-8, 41], [68, 41]);
    // STL의 +Y가 위: 부품의 (x, y, z)를 (x, z, −y)로 저장했다
    const lying = flat.map((t) => t.flatMap((_, k) => (k % 3 ? [] : [t[k]!, t[k + 2]!, -t[k + 1]!])));
    expect(says(compare(nc, lying, { stock: STOCK, pose: { up: 4, turn: 0 } }))).toEqual([]);
    // 위에서 보아 시계로 90° 돌려 저장했다: (x, y) → (y, −x). 반시계로 한 번 돌리면 돌아온다
    const turned = flat.map((t) => t.flatMap((_, k) => (k % 3 ? [] : [t[k + 1]! + 7, -t[k]!, t[k + 2]! + 3])));
    expect(says(compare(nc, turned, { stock: STOCK, pose: { up: 0, turn: 1 }, shift: [0, -7, -3] }))).toEqual([]);
    const off = [compare(nc, turned, { stock: STOCK, pose: { up: 0, turn: 3 }, shift: [60, 47, -3] }), compare(nc, lying, { stock: STOCK, pose: { up: 5, turn: 0 }, shift: [0, 40, -20] })];
    expect(off.map((r) => r.places.length > 0)).toEqual([true, true]);
    // 크기로 알 수 있는 것은 어느 축이 위아래인지까지다
    expect([compare(nc, lying, { stock: STOCK, shift: [0, 20, 0] }).notes, compare(nc, turned, { stock: STOCK, shift: [0, 60, -3] }).notes, compare(nc, flat, { stock: STOCK }).notes]).toEqual([
      ['목표 모양이 소재보다 크지만, 목표 모양의 Y축을 위아래로 세우면 들어갑니다. 어느 쪽이 위인지는 크기로 알 수 없습니다.'],
      ['목표 모양이 소재보다 크지만, 위에서 보아 90° 돌리면 들어갑니다.'],
      [],
    ]);
  });
});

describe('뒤집어 두 번 물려 깎는 부품', () => {
  it('두 쪽 모두 맞게 깎으면 다른 곳도 모르는 것도 없다 — 어느 축으로 뒤집어 물려도', () => {
    const x = compare(TOP, PART, { stock: STOCK, below: { nc: under() } });
    expect([says(x), x.doubts, x.notes, x.film, x.hidden, x.rest]).toEqual([[], [], [], undefined, undefined, 0]);
    // Y축을 축으로: x' = 60 − x라 홈은 38~42, 단은 y 34 너머 그대로
    const nc = HEAD + line(2, -4, [40, -5], [40, 45]) + line(1, -2, [-8, 39], [68, 39]);
    const y = compare(TOP, PART, { stock: STOCK, below: { nc, pose: { up: 1, turn: 2 }, shift: [60, 0, -20] } });
    expect([says(y), y.doubts]).toEqual([[], []]);
    // 뒤집은 축을 헷갈리면 부피는 같아도 자리가 다르다
    const wrong = compare(TOP, PART, { stock: STOCK, below: { nc } });
    expect(new Set(wrong.places.map((p) => [p.more, p.side].join()))).toEqual(new Set(['true,1', 'false,1']));
    expect(wrong.more).toBeCloseTo(wrong.less, -1);
  });

  it('어느 프로그램이 얼마를 덜 깎고 더 깎았는지: 깊이 0.1, 옆으로 0.2, 빠진 홈', () => {
    const see = (top: string, below: string): (string | number)[][] => says(compare(top, PART, { stock: STOCK, below: { nc: below } }));
    const near = (n: number): number => expect.closeTo(n, 0) as never;
    // 홈 60 × 4, 아래 홈 4 × 34(단 밖) · 단 60 × 6
    expect(see(HEAD + line(2, -3.1, [-5, 10], [65, 10]), under())).toEqual([['-위', near(24), 0.1]]);
    expect(see(HEAD + line(2, -2.9, [-5, 10], [65, 10]), under())).toEqual([['+위', near(24), 0.1]]);
    expect(see(TOP, under({ slot: -4.1 }))).toEqual([['-아래', near(16), 0.1]]);
    expect(see(TOP, under({ slot: -3.9 }))).toEqual([['+아래', near(16), 0.1]]);
    // 단은 더 깊은 홈(x 18~22)이 둘로 가른다: 6 × 38과 6 × 18
    expect(see(TOP, under({ step: -2.1 }))).toEqual([['-아래', near(22.8), 0.1], ['-아래', near(10.8), 0.1]]);
    // 0.2 옮긴 홈: 왼쪽 벽에 0.2 × (4 × 34 + 2 × 6), 오른쪽도 같다
    expect(see(TOP, under({ x: 20.2 })).sort()).toEqual([['+아래', near(29.6), 4], ['-아래', near(29.6), 4]]);
    const gone = compare(TOP, PART, { stock: STOCK, below: { nc: HEAD + line(1, -2, [-8, 1], [68, 1]) } });
    expect(says(gone)).toEqual([['+아래', expect.closeTo(4 * (4 * 34 + 2 * 6), -1), 4]]);
    // 자리는 격자(위에서 깎는 프로그램)의 좌표: 소재가 Z −20부터 남았고 목표는 −16이다
    // 595차: 파일이 면을 어떻게 나눴는지에 달린 점은 적을 자리로 쓰지 않는다 — 폭 4인 홈의 한가운데(20)에서 반 칸 안의 마디
    expect(gone.places[0]!.at).toEqual([19.5, expect.any(Number), -20, -16]);
    expect(gone.grid!.spec.dx).toBe(1.5);
    // 허용치 안의 어긋남은 다르다고 하지 않는다
    expect(see(TOP, under({ slot: -4.04, x: 20.04 }))).toEqual([]);
  });

  /** 40 × 40 × 10 판의 한가운데 구멍 */
  const HOLE = (wall: [number, number][] = [[3, 0], [3, -10]]): Tri[] => bored(20, 20, 20, wall, 48);
  const S = box(0, 0, -10, 40, 40, 0);
  const drill = (z: number, x = 20, t = 3): string => HEAD + line(t, z, [x, 20]);
  const hole = (a: string, b: string, o: Options = {}): Got => compare(a, HOLE(), { stock: S, cells: 24, ...o, below: { nc: b, shift: [0, 40, -10] } });

  it('두 쪽에서 반씩 뚫은 구멍은 같고, 얇게 남은 막과 어긋난 중심은 같다고 하지 않는다', () => {
    const half = hole(drill(-6), drill(-5));
    expect([says(half), half.doubts, half.film]).toEqual([[], [], undefined]);
    // 꼭 맞닿은 깊이
    const met = hole(drill(-6), drill(-4));
    expect([says(met), met.film]).toEqual([[], undefined]);
    // 0.06 두께의 막은 뚫을 곳에 남은 살, 0.03은 허용치보다 얇아 모르는 것
    expect(says(hole(drill(-6), drill(-3.94)))).toEqual([['+뚫을 곳', expect.closeTo(Math.PI * 9 * 0.06, 0), 0.06]]);
    const thin = hole(drill(-6), drill(-3.97));
    expect([says(thin), thin.film?.thick]).toEqual([[], expect.closeTo(0.03, 3)]);
    // 어긋난 0.2: 아래쪽 반(깊이 4)에서 초승달 둘 = 지름 6 × 0.2 × 4
    const off = hole(drill(-6), drill(-5, 20.2));
    expect(says(off)).toEqual([['-아래', expect.closeTo(6 * 0.2 * 5, 0), 5], ['+뚫을 곳', expect.closeTo(6 * 0.2 * 4, 0), 4]]);
    // 아래에서 뚫지 않았다
    expect(says(hole(drill(-6), AIR))).toEqual([['+뚫을 곳', expect.closeTo(Math.PI * 9 * 4, -1), 4]]);
  });

  it('아래만 모따기한 구멍은 아래에서 모따기해야 같고, 0.1 더 깊으면 아래에서 파먹은 곳이다', () => {
    // 지름 6 구멍의 아랫면 쪽 2 mm를 45°로 지름 10까지. 날끝이 아랫면에서 5 들어가면 꼭 맞는다
    const sink = HOLE([[3, 0], [3, -8], [5, -10]]);
    const at = (z: number): Got => compare(drill(-9), sink, { stock: S, cells: 24, below: { nc: drill(z, 20, 2).replace('T2 D=4. CR=0. - FLAT END MILL', 'T2 D=12. CR=0. TAPER=45deg - CHAMFER MILL'), shift: [0, 40, -10] } });
    const fit = at(-5);
    expect([says(fit), fit.doubts, fit.hidden]).toEqual([[], [], undefined]);
    // 고리 π(5² − 3²) × 0.1
    expect(says(at(-5.1))).toEqual([['-아래', expect.closeTo(Math.PI * 16 * 0.1, 0), expect.closeTo(0.1, 1)]]);
    expect(says(at(-4.9))).toEqual([['+아래', expect.closeTo(Math.PI * 16 * 0.1, 0), expect.closeTo(0.1, 1)]]);
  });

  it('같은 살을 두 프로그램이 함께 파먹으면 줄마다 적고 합에서는 한 번만 센다', () => {
    const solid = boxes([[0, 0, -10, 40, 40, 0, 1]]);
    const r = compare(drill(-7), solid, { stock: S, below: { nc: drill(-6), shift: [0, 40, -10] } });
    // 위에서 7, 아래에서 6: 겹친 3을 한 번만 — 뚫려서 온 두께 10
    expect(says(r)).toEqual([['-위', expect.closeTo(Math.PI * 9 * 7, -1), 7], ['-아래', expect.closeTo(Math.PI * 9 * 6, -1), 6]]);
    expect(r.less).toBeCloseTo(Math.PI * 9 * 10, -1);
  });

  it('둘레를 두 쪽에서 반씩 따내면 떨어진 틀은 세지 않고, 막이 남아 붙어 있으면 남은 살이다', () => {
    const solid = moved(boxes([[0, 0, -10, 40, 30, 0, 1]]), 1);
    const W = box(-15, -15, -10, 55, 45, 0);
    const around = (z: number): string => HEAD + line(3, z, [-3, -3], [43, -3], [43, 33], [-3, 33], [-3, -3]);
    const cut = (a: number, b: number): Got => compare(around(a), solid, { stock: W, below: { nc: around(b), shift: [0, 30, -10] } });
    const free = cut(-6, -5);
    expect([says(free), free.doubts]).toEqual([[], []]);
    // 틀 = 소재 70 × 60 − 길이 지나간 52 × 42
    expect(free.rest).toBeCloseTo((70 * 60 - 52 * 42) * 10, -3);
    const held = cut(-6, -3.5);
    expect([says(held).map((v) => v[0]), held.rest]).toEqual([['+뚫을 곳'], 0]);
  });

  it('둘째가 적은 소재가 더 작아도 첫째 소재로 견주고, 첫째 소재 밖으로 나가면 말한다', () => {
    const blk = (z0: number, x1 = 60): string => `0 BEGIN PGM U MM\n1 BLK FORM 0.1 Z X+0 Y+0 Z${z0}\n2 BLK FORM 0.2 X+${x1} Y+40 Z+0\n3 TOOL CALL 2 Z S2000\n4 L X+20 Y-5 R0 FMAX\n5 L Z+5 R0 FMAX\n6 L Z-4 F200\n7 L Y+45 R0 F200\n8 L Z+5 R0 FMAX\n9 TOOL CALL 1 Z S2000\n10 L X-8 Y+1 R0 FMAX\n11 L Z-2 F200\n12 L X+68 R0 F200\n13 L Z+50 R0 FMAX M30\n14 END PGM U MM\n`;
    const tools = { '1': { kind: 'flat', diameter: 10 }, '2': { kind: 'flat', diameter: 4 } } as never;
    const small = compare(TOP, PART, { stock: STOCK, tools, below: { nc: blk(-17) } });
    expect([says(small), small.doubts]).toEqual([[], []]);
    expect(small.second).toMatchObject({ given: true, stock: box(0, 0, -17, 60, 40, 0), box: box(0, 0, -20, 60, 40, 0) });
    const big = compare(TOP, PART, { stock: STOCK, tools, below: { nc: blk(-17, 63) } });
    expect([says(big), big.doubts]).toEqual([[], ['아래에서 깎는 프로그램에 적은 소재가 위에서 깎는 프로그램의 소재 밖으로 3 mm 나갑니다. 위에서 깎는 프로그램의 소재로 견줬습니다.']]);
  });

  it('inch로 적은 둘째 프로그램과 inch STL', () => {
    const inch = (t: string): string => t.replace(/([XYZ])(-?[\d.]+)/g, (_, a: string, v: string) => `${a}${(Number(v) / 25.4).toFixed(5)}`).replace(/D=([\d.]+)/g, (_, v: string) => `D=${(Number(v) / 25.4).toFixed(5)}`).replace('G21', 'G20');
    const at = BACK.map((v) => v / 25.4);
    const r = compare(TOP, moved(PART, 1 / 25.4), { unit: 'inch', stock: STOCK, below: { nc: inch(under()), shift: at } });
    expect([says(r), r.doubts, r.second!.box.max.map((v) => Math.round(v * 1e4) / 1e4 + 0)]).toEqual([[], [], [2.3622, 1.5748, 0]]);
    const deep = compare(TOP, moved(PART, 1 / 25.4), { unit: 'inch', stock: STOCK, below: { nc: inch(under({ slot: -4.1 })), shift: at } });
    expect(says(deep)).toEqual([['-아래', expect.closeTo(16, 0), 0.1]]);
    // 아래쪽 자리는 그 파일의 좌표와 단위로 옮길 수 있다
    const { to, units } = deep.ready.flip!;
    const [x, y, z] = deep.places[0]!.at;
    expect([units, to[0]! * x + to[9]!, to[4]! * y + to[10]!, to[8]! * z + to[11]!].map((v) => (typeof v === 'number' ? Math.round(v * 25.4 * 100) / 100 : v))).toEqual(['inch', expect.closeTo(20, 0), Math.round((40 - y) * 100) / 100, -4.1]);
  });

  it('첫째 소재를 모르면 바닥은 둘째가 윗면으로 본 곳까지다', () => {
    const r = compare(TOP, PART, { below: { nc: under() } });
    expect([r.ready.box.min[2], r.ready.box.max[2], r.ready.from, r.first.given]).toEqual([-20, 0, '두 프로그램의 절삭 범위와 목표 모양을 모두 담는 상자', false]);
    // 옆을 따내지 않았으니 어림한 소재의 남는 옆만 부품에 붙어 있다
    expect([r.places.map((p) => [p.more, p.side]), r.doubts]).toEqual([[[true, 2], [true, 2]], []]);
  });

  it('위에서도 아래에서도 보이지 않는 면은 모르는 것이고, 닿기만 한 두 덩어리는 아니다', () => {
    const hid = (...more: number[][]): ShapeResult['hidden'] => compare(HEAD + line(2, -3, [-5, 10], [65, 10]), boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0], ...more]), { stock: STOCK, below: { nc: AIR } }).hidden;
    // 칸(1.5 mm)보다 작은 옆 구멍 1 × 1, 옆에서 판 홈, 속의 빈 곳
    expect([hid(), hid([30, -1, -10, 31, 41, -9, 0]), hid([50, 0, -12, 60, 40, -8, 0]), hid([40, 20, -12, 41, 21, -11, 0])].map((h) => h && [h.overlap, h.at.map(Math.round)])).toEqual([undefined, [false, expect.any(Array)], [false, expect.any(Array)], [false, expect.any(Array)]]);
    const two = (z: number): Tri[] => [...boxes([[0, 0, -20, 60, 40, -9, 1]]), ...boxes([[0, 0, z, 60, 40, 0, 1]])];
    const both = (z: number): Got => compare(AIR, two(z), { stock: STOCK, below: { nc: AIR } });
    expect([both(-9).hidden, both(-10).hidden?.overlap, says(both(-9))]).toEqual([undefined, true, []]);
  });

  it('부품을 꿰뚫어 지나가기만 하는 둘째 프로그램도 놓을 수 있다', () => {
    // 원점이 바닥인 둘째(부품은 Z 0~20)가 x 30을 따라 한 번에 자른다: 절삭 Z가 모두 바닥 밑이라 어림한 소재가 부품과 겹치지 않는다
    const part = boxes([[0, 0, -20, 60, 40, 0, 1], [28, 0, -20, 32, 40, 0, 0]]);
    const through = (z: number): Got => compare(AIR, part, { stock: STOCK, below: { nc: `${HEAD}T2 M6\nG0 X30 Y-5\nZ25\nG1 Z${z} F200\nG1 Y45\nG0 Z25\n`, shift: [0, 40, 0] } });
    const r = through(-1);
    expect([says(r), r.doubts, r.second!.stock!.max[2], r.second!.given]).toEqual([[], [], 0, false]);
    expect(says(through(0.1))).toEqual([['+뚫을 곳', expect.closeTo(4 * 40 * 0.1, 0), 0.1]]);
  });

  it('두 공구 방향이 서로 반대일 때만 합친다', () => {
    const with2 = (pose: Pose, nc = under(), shift = BACK): string | undefined => compare(TOP, PART, { stock: STOCK, below: { nc, pose, shift } }).block;
    expect([with2({ up: 0, turn: 0 }), with2({ up: 2, turn: 0 }), with2({ up: 1, turn: 0 })]).toEqual([
      '더한 프로그램도 위에서 깎습니다. 두 프로그램이 서로 반대쪽에서 깎을 때만 함께 견줍니다. 위로 올 면을 고치거나 따로 견주십시오.',
      '더한 프로그램은 아래가 아니라 다른 쪽에서 깎습니다. 두 프로그램이 서로 반대쪽에서 깎을 때만 함께 견줍니다. 위로 올 면을 고치거나 따로 견주십시오.',
      undefined,
    ]);
    expect(with2({ up: 1, turn: 0 }, under(), [0, 140, -20])).toBe('목표 모양이 아래에서 깎는 프로그램의 소재와 겹치지 않습니다. 그 프로그램에서 놓는 자리를 고치십시오.');
  });

  it('둘째 프로그램이 기울인 면에서 아래를 깎는 것도 그 면으로 합친다', () => {
    // 부품을 뒤집지 않고 X축 둘레로 180° 기울인 면(원점은 아랫면의 y 40 모서리): 면의 좌표는 (x, 40 − y, −z − 20)
    const tilted = HEAD.replace('G54\n', 'G54\nG68.2 X0 Y40 Z-20 I0 J180 K0\nG53.1\n') + line(2, -4, [20, -5], [20, 45]) + line(1, -2, [-8, 1], [68, 1]) + 'G69\n';
    const r = compare(TOP, PART, { stock: STOCK, below: { nc: tilted, pose: { up: 0, turn: 0 }, shift: [0, 0, 0] } });
    expect([says(r), r.doubts]).toEqual([[], []]);
    // 위와 아래를 모두 깎는 한 프로그램이면 그 파일을 둘째로 한 번 더 골라 같은 자리에 놓는다
    const all = TOP + tilted.slice(HEAD.length - 4);
    const twice = compare(all, PART, { stock: STOCK, below: { nc: all, pose: { up: 0, turn: 0 }, shift: [0, 0, 0] } });
    // 다른 곳은 없지만, 저마다 반대쪽을 깎는 절삭은 견주지 않은 것으로 남아 같다고 하지는 않는다
    expect([says(twice), twice.doubts.map((t) => t.replace(/\d+개/, 'n개'))]).toEqual([[], ['위에서', '아래에서'].map((w) => `${w} 깎는 프로그램 · 고른 면 밖에서 깎거나 방향을 모르는 절삭 n개는 견주지 않았습니다.`)]);
    // 첫째도 기울인 면: 부품을 옆으로 세워 물려(+Y가 위) 윗면을 X축 둘레 −90° 기울인 면에서 깎는다. 면의 원점은 STL의 원점
    const side = HEAD.replace('G54\n', 'G54\nG0 X0 Y200 Z0\nG68.2 X0 Y0 Z0 I0 J-90 K0\nG53.1\n') + line(2, -3, [-5, 10], [65, 10]) + 'G69\n';
    const both = compare(side, PART, { stock: STOCK, pose: { up: 5, turn: 0 }, below: { nc: under() } });
    expect([says(both), both.doubts, both.ready.frame !== null]).toEqual([[], [], true]);
  });

  it('깎아 볼 수 없는 프로그램이면 어느 쪽에서 깎는지보다 그 까닭을 먼저 말한다', () => {
    const none = HEAD + 'G0 X0 Y0 Z5\nM30\n';
    const [a, b] = [compare(none, PART, { stock: STOCK, below: { nc: under() } }).block, compare(TOP, PART, { stock: STOCK, below: { nc: none } }).block];
    expect([a?.split(' · ')[0], b?.split(' · ')[0], a?.split(' · ')[1] === b?.split(' · ')[1]]).toEqual(['위에서 깎는 프로그램', '아래에서 깎는 프로그램', true]);
  });

  it('둘째 프로그램에서 읽지 못한 것과 찾지 못한 부프로그램은 그 프로그램의 이름으로 말한다', () => {
    const r = compare(TOP, PART, { stock: STOCK, below: { nc: under().replace('G0 Z5\n', 'G0 Z5\nM98 P4321\n') } });
    expect([says(r), r.doubts.some((t) => /^아래에서 깎는 프로그램 · 부르는 프로그램을 찾지 못해 빼고 깎았습니다: .*4321/.test(t))]).toEqual([[], true]);
    // 하나만 견줄 때도
    const one = compare(TOP.replace('G0 Z5\n', 'G0 Z5\nM98 P4321\n'), boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0]]), { stock: STOCK });
    expect([says(one), one.doubts]).toEqual([[], [expect.stringMatching(/부르는 프로그램을 찾지 못해 빼고 깎았습니다: .*4321/)]]);
  });
});
