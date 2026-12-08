/**
 * 431차: 판재 격자 한 칸 안에서 드릴 원뿔과 평 끝 벽이 만나면 벽도 매끈하게 그리던 것(README 남은 일 「한 칸 안에서 원뿔과 평 끝 벽이 만나는
 * 자리(드릴 구멍 테두리가 얕은 홈에 걸침)는 매끈하게 그리고」).
 * 전: tileNormals가 네 마디 모두 비탈 표시(MARK_SOFT)가 없을 때만 칸 높이 차를 벽으로 보아, 원뿔이 내린 마디 하나가 섞인 칸은 얕은 홈 벽(0.5)도
 * 문턱(드릴 118° — 칸 × 약 1.02) 안이라 매끈한 비탈로 그렸다.
 * 이제 표시 없는 마디(영역 내리기·깎지 않은 윗면)끼리 높이가 다르면 원뿔 마디가 섞여도 벽이다. 원뿔 비탈과 원뿔이 홈 벽을 깎아 낸 칸은 그대로 매끈하고,
 * G-code 격자(softMarks 꺼짐)는 예전 그대로다. 격자 21 × 21 마디, 간격 1, 윗면 0(348차 시험과 같은 판).
 */
import { describe, expect, it } from 'vitest';
import { HeightGrid, MARK_SOFT, type GridSpec, type SimRegions } from '../src/sim/grid';
import { panelWallSlope, tileNormals } from '../src/sim/mesh';
import { prepareTool, type SimTool } from '../src/sim/tool';

const SPEC: GridSpec = { x0: 0, y0: 0, nx: 21, ny: 21, dx: 1, dy: 1, top: 0, bottom: -20 };
const DRILL: SimTool = { kind: 'drill', diameter: 8, corner: 0, angle: 118 };
const SLOPE = panelWallSlope([DRILL]);
/** 얕은 홈: x 2~18, y 2~6, 바닥 −0.5(칸 1·드릴 문턱 약 1.02보다 얕음) */
const GROOVE: SimRegions = {
  ringStart: Uint32Array.of(0, 1),
  pointStart: Uint32Array.of(0, 4),
  xy: Float64Array.of(2, 2, 18, 2, 18, 6, 2, 6),
  z: Float64Array.of(-0.5),
  outside: Uint8Array.of(0),
};
/** 얕은 드릴 자국: 가운데 (10, 7) — 홈 위 변(y 6) 바로 밖, 끝 −1(원뿔만 — 윗면 반지름 약 1.7)이라 테두리가 홈 벽에 걸친다 */
const HOLE = [10, 7] as const;

const at = (i: number, j: number): number => j * SPEC.nx + i;
/** 마디 법선(−0은 0으로) */
const normalAt = (n: Float32Array, i: number, j: number): number[] => [...n.subarray(at(i, j) * 3, at(i, j) * 3 + 3)].map((v) => v + 0);

function grid(soft: boolean): HeightGrid {
  const g = new HeightGrid(SPEC);
  g.softMarks = soft;
  g.stampRegion(GROOVE, 0);
  g.stampSegment(HOLE[0], HOLE[1], 1, HOLE[0], HOLE[1], -1, prepareTool(DRILL));
  return g;
}

/** 원뿔 표시 마디가 섞였는데 표시 없는 마디(둘 이상)끼리 높이가 다른 칸 — 평 끝 벽이 남은 칸(격자 높이·표시만으로 셈) */
function mixedWallCells(g: HeightGrid): [number, number][] {
  const out: [number, number][] = [];
  for (let j = 0; j < SPEC.ny - 1; j++)
    for (let i = 0; i < SPEC.nx - 1; i++) {
      const ks = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
      const plain = ks.filter((k) => !(g.mark[k]! & MARK_SOFT)).map((k) => g.h[k]!);
      if (plain.length >= 2 && plain.length < 4 && Math.max(...plain) > Math.min(...plain)) out.push([i, j]);
    }
  return out;
}

/** 그런 칸의 모서리 마디 가운데 법선이 0이 아닌(매끈하게 그린) 마디 — 'i,j' 글 */
function smoothCorners(g: HeightGrid, n: Float32Array): string[] {
  const out = new Set<string>();
  for (const [i, j] of mixedWallCells(g))
    for (const [di, dj] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const)
      if (normalAt(n, i + di, j + dj).some((v) => v !== 0)) out.add(`${i + di},${j + dj}`);
  return [...out].sort();
}

describe('431차 판재 격자: 원뿔 마디가 섞인 칸이라도 평 끝 벽은 날카롭게', () => {
  it('얕은 드릴 자국 테두리가 얕은 홈 벽에 걸친 칸(8,6)·(11,6)의 모서리 마디 법선은 0(벽)', () => {
    expect(SLOPE).toBeGreaterThan(0.5);
    expect(SLOPE).toBeLessThan(1.1);
    const g = grid(true);
    // 판 확인: 원뿔이 내린 마디에 표시, 홈 바닥은 표시 없음
    expect(g.mark[at(HOLE[0], HOLE[1])]! & MARK_SOFT).toBe(MARK_SOFT);
    expect(g.h[at(HOLE[0], HOLE[1])]).toBeCloseTo(-1, 5);
    expect(g.mark[at(10, 4)]! & MARK_SOFT).toBe(0);
    expect(mixedWallCells(g)).toEqual([
      [8, 6],
      [11, 6],
    ]);
    const n = tileNormals(g, 0, 20, 0, 20, SLOPE)!;
    expect(n).not.toBeNull();
    expect(smoothCorners(g, n), '평 끝 벽이 남은 섞인 칸인데 매끈하게 그린 마디').toEqual([]);
  });

  it('원뿔 비탈과 원뿔이 홈 벽을 깎아 낸 칸은 그대로 매끈 — 네 마디 모두 표시 없는 홈 벽은 348차대로 벽', () => {
    const g = grid(true);
    const n = tileNormals(g, 0, 20, 0, 20, SLOPE)!;
    // 원뿔 비탈: 가운데에서 +y로 한 칸 — 위로 갈수록 높아져 법선 y가 음수
    expect(normalAt(n, HOLE[0], HOLE[1] + 1)[1]).toBeLessThan(-0.2);
    // 원뿔이 홈 벽을 깎아 낸 자리(홈 바닥 (10,6) — 이웃 칸의 표시 없는 마디는 모두 바닥 높이): 매끈, 원뿔 쪽(+y)이 더 깊어 법선 y가 양수
    expect(normalAt(n, 10, 6)[1]).toBeGreaterThan(0.1);
    // 드릴 자국에서 먼 홈 벽(네 마디 모두 표시 없음)은 348차대로 법선 0
    expect(normalAt(n, 5, 6)).toEqual([0, 0, 0]);
    expect(normalAt(n, 5, 7)).toEqual([0, 0, 0]);
  });

  it('G-code 격자(softMarks 꺼짐)는 표시가 없어 예전처럼 높이 차만 본다 — 같은 자리 (11,6)도 문턱 WALL_SLOPE 안이라 매끈', () => {
    const g = grid(false);
    expect(g.mark.some((m) => m !== 0)).toBe(false);
    const n = tileNormals(g, 0, 20, 0, 20)!;
    expect(normalAt(n, 11, 6).some((v) => v !== 0)).toBe(true);
    expect(normalAt(n, 5, 6).some((v) => v !== 0)).toBe(true);
  });
});
