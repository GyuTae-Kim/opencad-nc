/**
 * 602차: 옆에서 깎는 물림이 든 소재의 그림(src/sim/carved.ts).
 *
 * 소재는 60 × 40 × 20 판(X 0~60 · Y 0~40 · Z −20~0)이고 목표 모양도 그 판 그대로다 — 깎은 곳이 모두 파먹은 곳이 되어 그림이 나온다. 부피와 안팎은 깎은 날의 모양에서 손으로 셈한 것이다.
 * 칸은 1이고 높이 지도의 벽은 한 칸 안에서 비스듬하다. 곧은 벽을 칸의 가운데(0.5)에 두어 부피가 손셈과 같게 하고, 안팎은 벽에서 한 칸 넘게 떨어진 점에서 본다
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { UPS, goalSetup, goalTurns, poseOf, type GoalPlace, type ShapeDoc } from '../src/app/shape-setup';
import { MAX_GRID_NODES } from '../src/sim/grid';
import { LESS_RGB, STOCK_RGB, fanIndices, gridIndices } from '../src/sim/mesh';
import type { SimBox } from '../src/sim/setup';
import { shapeReplies, type ShapeMesh } from '../src/sim/shape-protocol';
import { boxOf, lookStl, readStl } from '../src/sim/target';
import { binary, boxes } from './stl-parts';

const PLATE = readStl(binary(boxes([[0, 0, -20, 60, 40, 0, 1]])));
const STOCK = { min: [0, 0, -20], max: [60, 40, 0] } as unknown as SimBox;
const CELLS = 60;
const nc = (body: string): ShapeDoc => {
  const r = parseForView('a.nc', new TextEncoder().encode(`%\nO1\n(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\n(T3 D=8. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\n${body}M30\n%\n`), {});
  return { nc: r.nc!, mpr: null, scene: r.scene };
};
const cut = (t: number, z: number, x0: number, y0: number, x1: number, y1: number): string => `T${t} M6\nG0 X${x0} Y${y0}\nZ50\nG1 Z${z} F200\nX${x1} Y${y1}\nG0 Z50\n`;
type Up = (typeof UPS)[number];
/** 면 up을 위로 놓고 깎는다. 원점은 돌린 판의 왼쪽 앞 윗모서리 */
function seat(up: Up, body: string): NonNullable<GoalPlace['more']>[number] {
  const pose = { up: UPS.indexOf(up), turn: 0 };
  const m = poseOf(pose);
  const ends = [STOCK.min, STOCK.max].map((p) => [0, 1, 2].map((a) => m[a * 3]! * p[0] + m[a * 3 + 1]! * p[1] + m[a * 3 + 2]! * p[2]));
  return { doc: nc(body), pose, shift: [0, 1, 2].map((a) => 0 - (a === 2 ? Math.max : Math.min)(ends[0]![a]!, ends[1]![a]!)), same: up === '+Z', ...(up.endsWith('Z') ? {} : { across: true }) };
}
type Seat = ReturnType<typeof seat>;
/** 그린 그물의 삼각형들(부품의 좌표 아홉 수씩)과 꼭짓점의 색 */
function drawn(top: string, more: Seat[]): { t: number[][]; rgb: number[][]; mesh: ShapeMesh } {
  const first = seat('+Z', top);
  const place: GoalPlace = { unit: 'mm', tol: 0.05, pose: first.pose, shift: first.shift, more };
  const { turn, more: turns } = goalTurns(first.doc, place);
  const { ready } = goalSetup(first.doc, { ...lookStl(PLATE, turn, MAX_GRID_NODES), more: turns!.map((m) => boxOf(PLATE, m)) }, place, { tools: {}, stock: () => STOCK, wcs: (v) => `G${54 + v}`, phone: false, cells: CELLS });
  if (!('input' in ready)) throw new Error(JSON.stringify(ready));
  let mesh: ShapeMesh | null = null;
  for (const r of shapeReplies(ready.input, PLATE)) if (r.type === 'done') mesh = r.mesh;
  const { origin, tiles, under, rest } = mesh!;
  const [t, rgb]: [number[][], number[][]] = [[], []];
  const add = (p: Float32Array, c: Float32Array, idx: Uint32Array, down = false): void => {
    for (let k = 0; k < idx.length; k += 3) {
      const at = [idx[k]!, idx[k + 1]!, idx[k + 2]!];
      if (down) at.reverse();
      t.push(at.flatMap((v) => [p[v * 3]! + origin[0], p[v * 3 + 1]! + origin[1], (down ? -1 : 1) * p[v * 3 + 2]! + origin[2]]));
      rgb.push(at.flatMap((v) => [...c.slice(v * 4, v * 4 + 3)]));
    }
  };
  for (const [list, down] of [[tiles, false], [under!, true]] as const) for (const x of list) add(x.positions, x.colors, x.indices ?? (x.flat ? fanIndices : gridIndices)(x.cols, x.rows), down);
  for (const x of rest) add(x.positions, x.colors, x.indices);
  return { t, rgb, mesh: mesh! };
}
const cross = ([ax, ay, az, bx, by, bz, cx, cy, cz]: number[]): [number, number, number] => {
  const [u, v] = [[bx! - ax!, by! - ay!, bz! - az!], [cx! - ax!, cy! - ay!, cz! - az!]] as [number[], number[]];
  return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
};
/** 부피와, 닫혔으면 0인 값(면마다 바깥을 보는 넓이의 합) */
function sums(t: number[][]): [number, number] {
  const n = t.map(cross);
  return [t.reduce((v, q, k) => v + (q[0]! * n[k]![0] + q[1]! * n[k]![1] + q[2]! * n[k]![2]) / 6, 0), Math.hypot(...([0, 1, 2].map((a) => n.reduce((s, v) => s + v[a]!, 0)) as [number, number, number]))];
}
/** 비스듬한 반직선이 지나는 면의 앞뒤를 세어 살 안인가 */
function solid(t: number[][], p: readonly number[]): boolean {
  const d = [0.5377, 0.2718, 0.7981];
  let n = 0;
  for (const q of t) {
    const c = cross(q);
    const slope = c[0] * d[0]! + c[1] * d[1]! + c[2] * d[2]!;
    if (Math.abs(slope) < 1e-12) continue;
    const far = (c[0] * (q[0]! - p[0]!) + c[1] * (q[1]! - p[1]!) + c[2] * (q[2]! - p[2]!)) / slope;
    if (far < 0) continue;
    const at = p.map((v, a) => v + far * d[a]!);
    // 세 변의 같은 쪽
    const side = [0, 3, 6].map((o) => {
      const e = cross([...q.slice(o, o + 3), ...q.slice((o + 3) % 9, ((o + 3) % 9) + 3), ...at]);
      return e[0] * c[0] + e[1] * c[1] + e[2] * c[2];
    });
    if (side.every((v) => v >= 0)) n += Math.sign(slope);
  }
  return n !== 0;
}
const inOut = (t: number[][], points: readonly (readonly number[])[]): string => points.map((p) => (solid(t, p) ? '살' : '빔')).join(' ');

/** 네모 안에 가운데가 든 삼각형의 색들 */
const colorsIn = ({ t, rgb }: Pick<ReturnType<typeof drawn>, 't' | 'rgb'>, lo: number[], hi: number[]): number[][] => [...new Set(t.flatMap((q, k) => ([0, 1, 2].every((a) => ((c) => c > lo[a]! && c < hi[a]!)((q[a]! + q[a + 3]! + q[a + 6]!) / 3)) ? [rgb[k]!.slice(0, 3).map((x) => Math.round(x * 100)).join()] : [])))].map((x) => x.split(',').map(Number));
const GOUGED = LESS_RGB.map((x) => Math.round(x * 100));

describe('602차 옆에서 판 홈과 구멍이 든 소재의 그림', () => {
  it('앞면의 홈과 왼쪽의 막힌 홈은 그 깊이까지 비어 있고, 그림은 닫혀 있다', () => {
    // 앞: y 0~6 · z −12.5~−8.5, X로 온 길이. 왼쪽: 지름 4 · 깊이 5인 구멍, y 20.5 · z −10.5
    const { t } = drawn(cut(1, 0, 5, 5, 6, 5), [seat('-Y', cut(2, -6, -5, 9.5, 65, 9.5)), seat('-X', cut(2, -5, 9.5, 20.5, 9.5, 20.5))]);
    const [v, open] = sums(t);
    expect(open).toBeLessThan(0.01);
    // 60 × 4 × 6 = 1,440과 π × 2² × 5 = 62.8
    expect(Math.abs(v - (48_000 - 1440 - 62.8))).toBeLessThan(15);
    expect(inOut(t, [[30, 3, -10], [30, 8, -10], [30, 3, -5], [30, 3, -15], [2.5, 20, -10], [7, 20, -10], [2.5, 25, -10], [30, 20, -10], [30, -1, -10], [-1, 20, -10]])).toBe('빔 살 살 살 빔 살 살 살 빔 빔');
  });

  it('앞뒤로 뚫린 창과 오른쪽에서 뚫은 구멍이 안에서 만나도 그대로 그린다', () => {
    // 창: 앞에서 뒤까지, x 20~40 · z −15.5~−5.5(지름 10의 날로 x 25에서 35까지). 구멍: 오른쪽에서 왼쪽까지, y 20.5 · z −10.5, 지름 8
    const { t, rgb } = drawn(cut(1, 0, 5, 5, 6, 5), [seat('-Y', cut(1, -41, 25, 9.5, 35, 9.5)), seat('+X', cut(3, -61, 10.5, 20.5, 10.5, 20.5))]);
    const [v, open] = sums(t);
    expect(open).toBeLessThan(0.01);
    // 창 (10 × 10 + 25π) × 40과, 구멍 16π × 60에서 창에 든 것을 뺀 것. 구멍의 단면 (y, w = z + 10.5)마다 창의 폭은 10 + 2√(25 − w²)
    const shared = Array.from({ length: 400 }, (_, k) => -4 + (k + 0.5) / 50).reduce((n, w) => n + (2 * Math.sqrt(16 - w * w) * (10 + 2 * Math.sqrt(25 - w * w))) / 50, 0);
    expect(Math.abs(v - (48_000 - (100 + 25 * Math.PI) * 40 - 16 * Math.PI * 60 + shared))).toBeLessThan(60);
    expect(inOut(t, [[30, 2, -10], [30, 38, -10], [30, 20, -10], [2, 20, -10], [58, 20, -10], [30, 10, -2], [30, 10, -18], [22, 5, -10], [38, 35, -10], [10, 28, -10], [50, 12, -10], [10, 20, -16]])).toBe('빔 빔 빔 빔 빔 살 살 빔 빔 살 살 살');
    // 뚫린 끝을 막지 않고, 창의 아래 벽(z −15.5)은 앞에서 뒤까지 파먹은 색이다
    expect(colorsIn({ t, rgb }, [26, 1, -16.1], [34, 39, -14.9])).toEqual([GOUGED]);
  });

  it('옆 홈이 위의 주머니로 뚫리면 위에서도 그 자리가 비고, 파먹은 옆면을 칠한다', () => {
    // 위: x 온 길이 · y 8.5~12.5 · 깊이 12. 앞: x 온 길이 · z −12.5~−8.5 · 깊이 9(위의 홈 안까지). 아래: y 28.5~32.5 · 깊이 4
    const { t, rgb } = drawn(cut(2, -12, -5, 10.5, 65, 10.5), [seat('-Y', cut(2, -9, -5, 9.5, 65, 9.5)), seat('-Z', cut(2, -4, -5, 9.5, 65, 9.5))]);
    const [v, open] = sums(t);
    expect(open).toBeLessThan(0.01);
    // (위 48 · 앞 36 − 겹친 0.5 × 3.5 · 아래 16의 단면) × 60
    expect(Math.abs(v - (800 - 48 - 36 + 1.75 - 16) * 60)).toBeLessThan(100);
    expect(inOut(t, [[30, 4, -10], [30, 10, -10], [30, 10, -4], [30, 4, -4], [30, 4, -16], [30, 14, -10], [30, 30, -18], [30, 30, -10]])).toBe('빔 빔 빔 살 살 살 빔 살');
    // 앞 홈의 윗벽(z −8.5)은 파먹은 색, 깎지 않은 뒷면은 소재의 색이다
    expect(colorsIn({ t, rgb }, [20, 2, -9.1], [40, 6, -7.9])).toContainEqual(GOUGED);
    expect(colorsIn({ t, rgb }, [-1, 39.9, -21], [61, 40.1, 1])).toEqual([STOCK_RGB.map((x) => Math.round(x * 100))]);
  });
});
