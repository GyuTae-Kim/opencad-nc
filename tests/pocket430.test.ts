// Haas G150 범용 포켓의 반경 보정(430차) — Haas G 코드 설명: D = 공구 반지름/지름 보정 번호, G150 줄에 G41(또는 G42)과 D를 함께 써 포켓 윤곽(부프로그램)을
// 보정한다(D00이면 보정 없음). 429차까지는 G150이 D를 읽지 않아 그린 길의 I·J 패스 끝이 벽 위(공구 중심 — 벽 밖을 깎는 그림)였고, 같은 줄의 G41이 켠
// 보정 구간이 패스까지 진행 방향 왼쪽으로 옮겨 보정 경로가 포켓 밖으로 나갔다(X −1·20.447, 끝 자리도 구멍이 아님). 430차는 보정 중이고 반지름을 알면
// G150 이동을 공구 중심 길(벽에서 반지름 안쪽 고리 + 그 안 패스, K면 반지름 + K 거친 길과 마지막 깊이의 반지름 고리)로 그리고 그동안 보정 구간을 끈다.
// 정한 것: 패스도 보정한 경계 안, 보정 쪽이 윤곽 밖이거나 미리 읽지 못하면 알리고 그대로. 합성 프로그램으로만 시험한다
import { describe, expect, it } from 'vitest';
import { ncCompPath } from '../src/comp';
import { parseGcode } from '../src/gcode';
import { MOVE_FEED, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

type Mv = [number, number, number, number, number];
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (text: string, dia = 2): NcProgram => parseGcode(text, { dialect: 'haas', initialPosition: [0, 0, 50], toolTable: { 1: { diameter: dia } } });
/** 이동마다 [종류, X, Y, Z, 줄(0부터)] */
const moves = (p: NcProgram): Mv[] => {
  const out: Mv[] = [];
  for (let i = 0; i < p.moves.count; i++) {
    const e = moveEnd(p.moves, i);
    out.push([p.moves.kind[i]!, r3(e[0]), r3(e[1]), r3(e[2]), p.moves.line[i]!]);
  }
  return out;
};
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const runs = (p: NcProgram): number => p.compRuns?.length ?? 0;
const R = MOVE_RAPID;
const F = MOVE_FEED;
const SIDE = 'G150 범용 포켓: 반경 보정 쪽(G41/G42)이 포켓 윤곽 밖 — 공구 중심 길로 옮기지 않음';
const NONE = 'G150 범용 포켓: 반경 보정 중이나 공구 중심 길을 만들지 못해 패스는 프로그램 윤곽 기준으로 그림';
const IJ_NOTE = 'G150 범용 포켓: I·J 거친 깎기와 K 다듬질 여유는 그리지 않고 층마다 포켓 윤곽만 그림';

/** 20 × 20 사각 포켓(0~20, 반시계 — G41이면 안쪽), 시작 구멍 (10, 10) — 부프로그램 첫 이동은 구멍 → 가장자리 (10, 20)(352~354차 시험과 같은 윤곽) */
const SUB = 'N100 G1 Y20\nX0\nY0\nX20\nY20\nX10\nM99';
/** 같은 사각을 시계로(G42이면 안쪽) */
const SUB_CW = 'N100 G1 Y20\nX20\nY0\nX0\nY20\nX10\nM99';
/** Haas 보기 꼴: G150 다음 줄에서 G40(보정 끔) — 그래서 고친 뒤 보정 구간이 남지 않는다 */
const prog = (g150: string, sub = SUB): string => `G21 G17 G90\nG0 X10 Y10 Z5\n${g150}\nG40 G0 Z20\nM30\n${sub}`;
/** 벽에서 o 안쪽 사각 고리(반시계, (10, 20 − o)에서 시작) */
const lap = (o: number, z: number): Mv[] => [
  [F, 10, 20 - o, z, 2],
  [F, o, 20 - o, z, 2],
  [F, o, o, z, 2],
  [F, 20 - o, o, z, 2],
  [F, 20 - o, 20 - o, z, 2],
  [F, 10, 20 - o, z, 2],
];
/** 고리 안 J5 패스: Y = o + 5, o + 10, …에서 X o ~ 20 − o를 오감(첫 패스 +X) */
const passes = (o: number, z: number): Mv[] => {
  const out: Mv[] = [];
  let j = 0;
  for (let y = o + 5; y < 20 - o - 1e-9; y += 5, j++) {
    const [a, b] = j % 2 ? [20 - o, o] : [o, 20 - o];
    out.push([F, a, r3(y), z, 2], [F, b, r3(y), z, 2]);
  }
  return out;
};
const hole = (z: number): Mv => [F, 10, 10, z, 2];
const layer = (o: number, z: number): Mv[] => [...lap(o, z), ...passes(o, z), hole(z)];
const HEAD: Mv[] = [[R, 10, 10, 5, 1], [R, 10, 10, 1, 2], hole(0)];
const TAIL: Mv[] = [[R, 10, 10, 1, 2], [R, 10, 10, 20, 3]];
/** G150 줄 이동 가운데 바닥 쪽(Z ≤ 0)이 모두 벽에서 o 이상 안쪽인지 */
const inside = (p: NcProgram, o: number): boolean =>
  moves(p)
    .filter((m) => m[4] === 2 && m[3] <= 0)
    .every((m) => m[1] >= o - 1e-6 && m[1] <= 20 - o + 1e-6 && m[2] >= o - 1e-6 && m[2] <= 20 - o + 1e-6);

describe('G150 반경 보정 — 공구 중심 길(430차)', () => {
  it('G41 D1(지름 2) + J5: 층마다 벽에서 1 안쪽 고리와 그 안 패스, 보정 구간은 끔(두 번 옮기지 않음)', () => {
    const p = run(prog('G150 X10 Y10 P100 Z-1 Q1 R1 J5 G41 D1 F100'));
    expect(moves(p)).toEqual([...HEAD, ...layer(1, 0), hole(-1), ...layer(1, -1), ...TAIL]);
    expect(runs(p)).toBe(0);
    expect(ncCompPath(p).count).toBe(0);
    expect(warns(p)).toEqual([]);
  });

  it('K0.5: 층마다 벽에서 1.5(반지름 + K) 거친 길, 마지막 깊이에서 벽에서 1 안쪽 다듬질 고리', () => {
    const p = run(prog('G150 X10 Y10 P100 Z-1 Q1 R1 J5 K0.5 G41 D1 F100'));
    expect(moves(p)).toEqual([...HEAD, ...layer(1.5, 0), hole(-1), ...layer(1.5, -1), ...lap(1, -1), hole(-1), ...TAIL]);
    expect(runs(p)).toBe(0);
    expect(warns(p)).toEqual([]);
  });

  it('I·J 없음: 층마다 벽에서 1 안쪽 고리만(353차 알림 그대로)', () => {
    const p = run(prog('G150 X10 Y10 P100 Z-1 Q1 R1 G41 D1 F100'));
    expect(moves(p)).toEqual([...HEAD, ...lap(1, 0), hole(0), hole(-1), ...lap(1, -1), hole(-1), ...TAIL].filter((m, i, a) => i === 0 || m.join() !== a[i - 1]!.join()));
    expect(runs(p)).toBe(0);
    expect(warns(p)).toEqual([IJ_NOTE]);
  });

  it('지름 4 + I3: G150 바닥 이동이 모두 벽에서 2 이상 안쪽', () => {
    const p = run(prog('G150 X10 Y10 P100 Z-2 Q1 R1 I3 G41 D1 F100'), 4);
    expect(inside(p, 2)).toBe(true);
    expect(moves(p).filter((m) => m[4] === 2 && m[3] <= 0 && (m[1] === 2 || m[1] === 18)).length).toBeGreaterThan(0);
    expect(runs(p)).toBe(0);
  });

  it('G42 + 시계 윤곽도 안쪽이라 옮김', () => {
    const p = run(prog('G150 X10 Y10 P100 Z-1 Q1 R1 J5 G42 D1 F100', SUB_CW));
    expect(inside(p, 1)).toBe(true);
    expect(runs(p)).toBe(0);
    expect(warns(p)).toEqual([]);
  });

  it('G150 뒤 이동부터 보정 구간을 다시 켬', () => {
    const p = run(`G21 G17 G90\nG0 X10 Y10 Z5\nG150 X10 Y10 P100 Z-1 Q1 R1 J5 G41 D1 F100\nG1 X15 Y12\nG40 G0 X10 Y10\nM30\n${SUB}`);
    const at = moves(p).findIndex((m) => m[4] === 3);
    expect(at).toBeGreaterThan(0);
    expect(p.compRuns?.map((r) => [r.first, r.side, r.radius])).toEqual([[at, 1, 1]]);
  });
});

describe('G150 반경 보정 — 옮기지 않는 꼴(그대로)', () => {
  const plain = moves(run(prog('G150 X10 Y10 P100 Z-1 Q1 R1 J5 F100')));

  it('G42 + 반시계 윤곽(보정 쪽이 밖): 알리고 그대로', () => {
    const p = run(prog('G150 X10 Y10 P100 Z-1 Q1 R1 J5 G42 D1 F100'));
    expect(moves(p)).toEqual(plain);
    expect(warns(p)).toContain(SIDE);
    expect(runs(p)).toBe(1);
  });

  it('G41 + 시계 윤곽(보정 쪽이 밖): 알리고 그대로', () => {
    const cw = moves(run(prog('G150 X10 Y10 P100 Z-1 Q1 R1 J5 F100', SUB_CW)));
    const p = run(prog('G150 X10 Y10 P100 Z-1 Q1 R1 J5 G41 D1 F100', SUB_CW));
    expect(moves(p)).toEqual(cw);
    expect(warns(p)).toContain(SIDE);
  });

  it('공구가 포켓보다 큼(지름 22): 알리고 그대로', () => {
    const p = run(prog('G150 X10 Y10 P100 Z-1 Q1 R1 J5 G41 D1 F100'), 22);
    expect(moves(p)).toEqual(plain);
    expect(warns(p)).toContain(NONE);
  });

  it('미리 읽지 못하는 부프로그램(G04): 알리고 그대로', () => {
    const sub = 'N100 G1 Y20\nX0\nG04 P1\nY0\nX20\nY20\nX10\nM99';
    const base = moves(run(prog('G150 X10 Y10 P100 Z-1 Q1 R1 J5 F100', sub)));
    const p = run(prog('G150 X10 Y10 P100 Z-1 Q1 R1 J5 G41 D1 F100', sub));
    expect(moves(p)).toEqual(base);
    expect(warns(p)).toContain(NONE);
  });

  it('D0(보정 없음)·G41 없는 D1: 그대로, 알림 없음', () => {
    for (const w of ['G41 D0', 'D1']) {
      const p = run(prog(`G150 X10 Y10 P100 Z-1 Q1 R1 J5 ${w} F100`));
      expect(moves(p)).toEqual(plain);
      expect(warns(p)).toEqual([]);
    }
  });
});
