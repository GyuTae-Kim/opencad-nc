/**
 * 348차: 판재 깎기에서 구멍을 드릴 끝으로 바꾸면 칸보다 얕은 홈·포켓 벽도 매끈한 오목으로 그리던 것(README 남은 일 「판재 구멍을 드릴 끝으로 바꾸면
 * 칸보다 얕은 홈도 매끈하게 그립니다(높이 차만으로는 원뿔 비탈과 구별하지 못함 — 마디마다 깎은 공구를 기억해야 함)」).
 * 전: 벽 문턱(panelWallSlope — 드릴 118°면 칸 × 약 1.02)이 칸 네 마디의 높이 차만 보아, 평평하게 내린 홈(영역 내리기)의 벽이 문턱보다 얕으면 원뿔 비탈처럼 매끈했다.
 * 이제 판재 격자(softMarks — 실행기가 wallSlope를 받으면 켬)는 비탈 날(볼·불 노즈·원뿔 끝·기울어진 이동)이 내린 마디에 표시(MARK_SOFT 비트)를 두고,
 * 네 마디 모두 그 표시가 없는 칸의 높이 차는 문턱과 상관없이 벽(날카롭게)으로 본다. 원뿔 비탈은 그대로 매끈하고, G-code 격자(softMarks 꺼짐)는 예전 그대로다.
 * 격자 21 × 21 마디, 간격 1, 윗면 0.
 */
import { describe, expect, it } from 'vitest';
import { HeightGrid, MARK_OUTSIDE, MARK_RAPID, type GridSpec, type SimRegions } from '../../src/sim/grid';
import { panelWallSlope, takeDirtyTiles, gridOrigin, tileNormals } from '../../src/sim/mesh';
import { SIM_MOVE_REGION, type SimMoves } from '../../src/sim/engine';
import type { SimUpdate } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';
import { prepareTool, type SimTool } from '../../src/sim/tool';

const SPEC: GridSpec = { x0: 0, y0: 0, nx: 21, ny: 21, dx: 1, dy: 1, top: 0, bottom: -20 };
const DRILL: SimTool = { kind: 'drill', diameter: 8, corner: 0, angle: 118 };
const SLOPE = panelWallSlope([DRILL]);
/** 얕은 홈: x 2~18, y 2~6, 바닥 −0.5(칸 1보다 얕고 드릴 문턱 약 1.02보다도 얕음) */
const GROOVE: SimRegions = {
  ringStart: Uint32Array.of(0, 1),
  pointStart: Uint32Array.of(0, 4),
  xy: Float64Array.of(2, 2, 18, 2, 18, 6, 2, 6),
  z: Float64Array.of(-0.5),
  outside: Uint8Array.of(0),
};
/** 드릴 구멍 가운데(10, 13) — 반지름 4, 끝 −4 */
const HOLE = [10, 13] as const;

const at = (i: number, j: number): number => j * SPEC.nx + i;
/** 마디 법선(−0은 0으로) — cols는 조각 마디 열 수 */
const normalAt = (n: Float32Array, i: number, j: number, cols = SPEC.nx): number[] => [...n.subarray((j * cols + i) * 3, (j * cols + i) * 3 + 3)].map((v) => v + 0);

function panelGrid(soft: boolean): HeightGrid {
  const g = new HeightGrid(SPEC);
  g.softMarks = soft;
  g.stampRegion(GROOVE, 0);
  g.stampSegment(HOLE[0], HOLE[1], 1, HOLE[0], HOLE[1], -4, prepareTool(DRILL));
  return g;
}

/** 실행기 길: 영역 내리기 하나 + 드릴 내려가기·올라오기(공구 1) */
function panelMoves(): SimMoves {
  const [x, y] = HOLE;
  return {
    count: 3,
    kind: Uint8Array.of(SIM_MOVE_REGION, 1, 1),
    points: Float64Array.of(x, y, 1, x, y, 1, x, y, -4, x, y, 1),
    tool: Int32Array.of(1, 1, 1),
    flags: new Uint16Array(3),
    arc: Int32Array.of(0, -1, -1),
    arcCenter: new Float64Array(0),
    arcPlane: new Uint8Array(0),
    arcSweep: new Float64Array(0),
    regions: GROOVE,
  };
}

function runTo(wallSlope: number | undefined): SimUpdate {
  const sent: SimUpdate[] = [];
  const runs: (() => void)[] = [];
  const r = new SimRunner((m) => sent.push(m as SimUpdate), (run) => runs.push(run), 1e9);
  r.handle({
    type: 'init',
    gen: 1,
    moves: panelMoves(),
    grid: SPEC,
    tools: [{ number: 1, tool: DRILL }],
    defaultTool: DRILL,
    mode: 'depth',
    rapidTol: 0.01,
    checkpointBytes: 1 << 20,
    target: { move: 3, frac: 0 },
    ...(wallSlope === undefined ? {} : { wallSlope }),
  });
  while (runs.length) runs.shift()!();
  return sent.at(-1)!;
}

describe('348차 판재 드릴 끝: 칸보다 얕은 홈 벽은 날카롭게, 원뿔 비탈은 매끈하게', () => {
  it('판재 격자(softMarks): 얕은 홈(−0.5) 벽 마디는 법선 0, 드릴 원뿔 비탈(가운데에서 2칸)은 기울어진 법선, 홈 바닥 가운데는 위로', () => {
    expect(SLOPE).toBeGreaterThan(0.5);
    expect(SLOPE).toBeLessThan(1.1);
    const g = panelGrid(true);
    const n = tileNormals(g, 0, 20, 0, 20, SLOPE)!;
    expect(n).not.toBeNull();
    // 홈 벽: 위 변(j 6 ↔ 7)·왼 변(i 2 ↔ 1) — 높이 차 0.5 ≤ 문턱이지만 평평하게 내린 벽
    const wall = [normalAt(n, 10, 6), normalAt(n, 10, 7), normalAt(n, 2, 4), normalAt(n, 1, 4)];
    expect(wall, `얕은 홈 벽 마디 법선: ${JSON.stringify(wall)}`).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]);
    // 원뿔 비탈(비탈 약 0.6): 가운데에서 +x로 2칸이면 법선 x가 음수로 기울어짐
    expect(normalAt(n, HOLE[0] + 2, HOLE[1])[0]).toBeLessThan(-0.3);
    // 홈 바닥 가운데(벽에서 떨어짐)는 평평 — 위로
    expect(normalAt(n, 10, 4)).toEqual([0, 0, 1]);
  });

  it('표시: 원뿔이 내린 마디에만 비탈 표시(4), 영역 내리기·내리지 않은 마디는 0 — 표시의 종류 비트(급속 1·판 밖 2)는 그대로', () => {
    const g = panelGrid(true);
    expect(g.mark[at(HOLE[0] + 2, HOLE[1])]! & 4).toBe(4);
    expect(g.mark[at(HOLE[0] + 2, HOLE[1])]! & 3).toBe(0);
    expect(g.mark[at(10, 4)]).toBe(0);
    expect(g.mark[at(0, 0)]).toBe(0);
    // 판재가 아닌 격자(softMarks 꺼짐)는 표시를 두지 않는다(예전 그대로)
    const plain = panelGrid(false);
    expect(plain.mark.some((m) => m !== 0)).toBe(false);
    // 영역이 다시 평평하게 내린 마디는 비탈 표시를 걷는다(뒤 가공이 바닥을 평평하게 만듦)
    const deep: SimRegions = { ...GROOVE, xy: Float64Array.of(8, 11, 12, 11, 12, 15, 8, 15), z: Float64Array.of(-5) };
    g.stampRegion(deep, 0);
    expect(g.mark[at(HOLE[0] + 2, HOLE[1])]).toBe(0);
    expect(g.h[at(HOLE[0] + 2, HOLE[1])]).toBe(-5);
  });

  it('급속·판 밖 색은 비탈 표시와 함께여도 그대로(급속 빨강·바닥 색) — 판 밖은 비탈 표시 없이 2', () => {
    const g = new HeightGrid(SPEC);
    g.softMarks = true;
    g.rapidTol = 0.01;
    g.stampSegment(5, 15, -1, 15, 15, -1, prepareTool({ kind: 'ball', diameter: 4, corner: 2, angle: 118 }), true);
    const k = at(10, 15);
    expect(g.mark[k]! & 3).toBe(MARK_RAPID);
    const t = takeDirtyTiles(g, gridOrigin(g), 'depth', SLOPE)[0]!;
    expect([...t.colors.subarray(k * 4, k * 4 + 3)].map((v) => Math.round(v * 100) / 100)).toEqual([0.9, 0.22, 0.18]);
    const outside: SimRegions = { ...GROOVE, outside: Uint8Array.of(1) };
    g.stampRegion(outside, 0);
    expect(g.mark[at(0, 0)]).toBe(MARK_OUTSIDE);
  });

  it('실행기: 판재(wallSlope를 받음)는 얕은 홈 벽을 날카롭게 보내고 원뿔은 매끈하게 — G-code(wallSlope 없음)는 예전처럼 문턱 WALL_SLOPE 안을 매끈하게', () => {
    const panel = runTo(SLOPE);
    const tp = panel.tiles.find((t) => t.tx === 0 && t.ty === 0)!;
    expect(tp.normals).toBeDefined();
    expect(normalAt(tp.normals!, 10, 6, tp.cols)).toEqual([0, 0, 0]);
    expect(normalAt(tp.normals!, 10, 7, tp.cols)).toEqual([0, 0, 0]);
    expect(normalAt(tp.normals!, HOLE[0] + 2, HOLE[1], tp.cols)[0]).toBeLessThan(-0.3);
    // 같은 이동을 G-code 격자로(softMarks 꺼짐): 높이 차 0.5 ≤ 2.5라 홈 벽도 매끈(이 차수는 판재만 — G-code 평 끝 얕은 단은 남은 일)
    const gcode = runTo(undefined);
    const tg = gcode.tiles.find((t) => t.tx === 0 && t.ty === 0)!;
    expect(normalAt(tg.normals!, 10, 6, tg.cols)[1]).toBeLessThan(-0.1);
  });
});
