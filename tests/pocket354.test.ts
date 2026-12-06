// Haas G150 범용 포켓의 K 다듬질 여유(354차) — Haas G 코드 설명: K를 주면 마지막 패스에 포켓 윤곽 안쪽을 K만큼 다듬는 패스를 마지막 Z 깊이에서 한다
// (바닥 다듬질은 없음 — 벽만). 353차는 K를 알림만 하고 층마다 프로그램 윤곽(벽)까지 깎았다. 354차는 부프로그램 윤곽을 미리 읽어 층마다 벽에서 K 떨어진
// 거친 윤곽 + 그 안 I·J 패스를 그리고, 마지막 깊이에서만 부프로그램(프로그램 윤곽)을 다듬질로 한 바퀴 돈다. 정한 것: 거친 윤곽은 첫 이동 끝(가장자리 점)에
// 가장 가까운 자리에서 부프로그램과 같은 방향으로, 패스 자리는 안쪽 곡선의 가장 작은 X(J면 Y) + 간격 × k, 고리가 여럿이면 가까운 것부터, 잇는 길이 윤곽 밖이면
// R 평면. 부프로그램을 미리 읽지 못하거나 안쪽 곡선이 없으면 353차 그대로 알림. 합성 프로그램으로만 시험한다
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { MOVE_FEED, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

type Mv = [number, number, number, number, number];
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (text: string, maxMoves?: number): NcProgram => parseGcode(text, { dialect: 'haas', initialPosition: [0, 0, 50], maxMoves });
/** 이동마다 [종류, X, Y, Z, 줄(0부터)] */
const moves = (p: NcProgram): Mv[] => {
  const out: Mv[] = [];
  for (let i = 0; i < p.moves.count; i++) {
    const e = moveEnd(p.moves, i);
    out.push([p.moves.kind[i]!, r3(e[0]), r3(e[1]), r3(e[2]), p.moves.line[i]!]);
  }
  return out;
};
/** 반올림하지 않은 이동 끝 [종류, X, Y, Z, 줄] */
const raw = (p: NcProgram): Mv[] => {
  const out: Mv[] = [];
  for (let i = 0; i < p.moves.count; i++) {
    const e = moveEnd(p.moves, i);
    out.push([p.moves.kind[i]!, e[0], e[1], e[2], p.moves.line[i]!]);
  }
  return out;
};
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const R = MOVE_RAPID;
const F = MOVE_FEED;
const K_NOTE = 'G150 범용 포켓: K 다듬질 여유는 그리지 않고 층마다 프로그램 윤곽까지 깎음';

/** 20 × 20 사각 포켓(0~20, 반시계), 시작 구멍 (10, 10) — 부프로그램 첫 이동은 구멍 → 가장자리 (10, 20)(353차 시험과 같은 윤곽) */
const SUB = 'N100 G1 Y20\nX0\nY0\nX20\nY20\nX10\nM99';
const prog = (g150: string, sub = SUB, start = 'X10 Y10'): string => `G21 G17 G90\nG0 ${start} Z5\n${g150}\nG0 Z20\nM30\n${sub}`;
/** 사각 포켓의 프로그램 윤곽 한 바퀴(부프로그램 줄 5~10) — 마지막 깊이의 다듬질 */
const outline = (z: number): Mv[] => [
  [F, 10, 20, z, 5],
  [F, 0, 20, z, 6],
  [F, 0, 0, z, 7],
  [F, 20, 0, z, 8],
  [F, 20, 20, z, 9],
  [F, 10, 20, z, 10],
];
/** 사각 포켓 J2 K0.2 한 층(G150 줄): 구멍 → (10, 19.8) → 안쪽 사각(0.2~19.8)을 반시계로 한 바퀴 → Y = 2.2, 4.2, …, 18.2에서 X 0.2~19.8을 오감 → 구멍 */
const roughJ = (z: number): Mv[] => {
  const out: Mv[] = [
    [F, 10, 19.8, z, 2],
    [F, 0.2, 19.8, z, 2],
    [F, 0.2, 0.2, z, 2],
    [F, 19.8, 0.2, z, 2],
    [F, 19.8, 19.8, z, 2],
    [F, 10, 19.8, z, 2],
  ];
  for (let j = 1; j <= 9; j++) {
    const y = r3(0.2 + 2 * j);
    const [a, b] = j % 2 ? [0.2, 19.8] : [19.8, 0.2];
    out.push([F, a, y, z, 2], [F, b, y, z, 2]);
  }
  out.push([F, 10, 10, z, 2]);
  return out;
};

/** 점 (x, y)에서 선분 AB까지 거리 */
const segDist = (x: number, y: number, ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};
/** 닫힌 다각형 벽까지 거리와 안(짝홀 또는 벽 위) */
const wallOf = (pts: readonly (readonly [number, number])[]) => {
  const dist = (x: number, y: number): number => {
    let d = Infinity;
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length]!;
      d = Math.min(d, segDist(x, y, a[0], a[1], b[0], b[1]));
    });
    return d;
  };
  const inside = (x: number, y: number): boolean => {
    if (dist(x, y) < 1e-6) return true;
    let c = false;
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length]!;
      if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) c = !c;
    });
    return c;
  };
  return { dist, inside };
};
/** 깊이(z < 0)에서 이송한 곧은 길이 모두 벽 안인지 — 벽 밖으로 나간 길 목록 */
const outside = (ms: readonly Mv[], wall: ReturnType<typeof wallOf>): string[] => {
  const bad: string[] = [];
  for (let i = 1; i < ms.length; i++) {
    const [k, x, y, z] = ms[i]!;
    const [, px, py, pz] = ms[i - 1]!;
    if (k !== F || z >= 0 || pz !== z) continue;
    for (let s = 0; s <= 8; s++) {
      const u = px + ((x - px) * s) / 8;
      const v = py + ((y - py) * s) / 8;
      if (!wall.inside(u, v)) {
        bad.push(`${i}: (${px}, ${py}) → (${x}, ${y})`);
        break;
      }
    }
  }
  return bad;
};

describe('Haas G150 K 다듬질 여유', () => {
  it('J·K: 층마다 벽에서 K 떨어진 거친 윤곽 한 바퀴와 그 안 패스, 마지막 깊이에서만 프로그램 윤곽 다듬질 — 알림 없음', () => {
    const p = run(prog('G150 X10 Y10 Z-3 Q2 R1 J2 K0.2 P100 F200'));
    expect(moves(p)).toEqual([
      [R, 10, 10, 5, 1],
      [R, 10, 10, 1, 2],
      [F, 10, 10, -1, 2],
      ...roughJ(-1),
      [F, 10, 10, -3, 2],
      ...roughJ(-3),
      ...outline(-3),
      [F, 10, 10, -3, 2],
      [R, 10, 10, 1, 2],
      [R, 10, 10, 20, 3],
    ]);
    expect(warns(p)).toEqual([]);
  });

  it('I·K: 패스는 X = 0.5 + 4·k에서 Y 0.5~19.5를 오감(벽에서 K) — 다듬질은 프로그램 윤곽', () => {
    const p = run(prog('G150 X10 Y10 Z-1 Q2 R1 I4 K0.5 P100 F200'));
    const z = -1;
    expect(moves(p)).toEqual([
      [R, 10, 10, 5, 1],
      [R, 10, 10, 1, 2],
      [F, 10, 10, z, 2],
      [F, 10, 19.5, z, 2],
      [F, 0.5, 19.5, z, 2],
      [F, 0.5, 0.5, z, 2],
      [F, 19.5, 0.5, z, 2],
      [F, 19.5, 19.5, z, 2],
      [F, 10, 19.5, z, 2],
      [F, 4.5, 0.5, z, 2],
      [F, 4.5, 19.5, z, 2],
      [F, 8.5, 19.5, z, 2],
      [F, 8.5, 0.5, z, 2],
      [F, 12.5, 0.5, z, 2],
      [F, 12.5, 19.5, z, 2],
      [F, 16.5, 19.5, z, 2],
      [F, 16.5, 0.5, z, 2],
      [F, 10, 10, z, 2],
      ...outline(z),
      [F, 10, 10, z, 2],
      [R, 10, 10, 1, 2],
      [R, 10, 10, 20, 3],
    ]);
    expect(warns(p)).toEqual([]);
  });

  it('시계 방향 윤곽이면 거친 윤곽도 시계 방향(부프로그램과 같게)', () => {
    const cw = 'N100 G1 Y20\nX20\nY0\nX0\nY20\nX10\nM99';
    const p = moves(run(prog('G150 X10 Y10 Z-1 Q2 R1 J2 K0.2 P100 F200', cw)));
    expect(p.slice(3, 9)).toEqual([
      [F, 10, 19.8, -1, 2],
      [F, 19.8, 19.8, -1, 2],
      [F, 19.8, 0.2, -1, 2],
      [F, 0.2, 0.2, -1, 2],
      [F, 0.2, 19.8, -1, 2],
      [F, 10, 19.8, -1, 2],
    ]);
    // 패스는 윤곽 방향과 상관없이 353차 차례
    expect(p.slice(9, 28)).toEqual(roughJ(-1).slice(6));
    expect(p.filter((m) => m[4] >= 5).map((m) => [m[1], m[2]])).toEqual([
      [10, 20],
      [20, 20],
      [20, 0],
      [0, 0],
      [0, 20],
      [10, 20],
    ]);
  });

  it('원호 윤곽(G03 반원 둘, 반지름 10) K1 J5: 거친 윤곽은 반지름 9, 패스 끝도 반지름 9 위, 다듬질은 반지름 10 원호', () => {
    const sub = 'N100 G1 X10\nG3 X-10 Y0 I-10 J0\nG3 X10 Y0 I10 J0\nM99';
    const p = run(prog('G150 X0 Y0 Z-1 Q2 R1 J5 K1 P100 F200', sub, 'X0 Y0'));
    const ms = raw(p);
    const rough = ms.filter((m) => m[4] === 2 && m[0] === F && m[3] === -1 && Math.hypot(m[1], m[2]) > 1e-9);
    // 첫 자리는 첫 이동 끝 (10, 0)에 가장 가까운 (9, 0)
    expect(rough[0]![1]).toBeCloseTo(9, 9);
    expect(rough[0]![2]).toBeCloseTo(0, 9);
    for (const m of rough) expect(Math.hypot(m[1], m[2])).toBeLessThan(9 + 1e-6);
    // 거친 윤곽(한 바퀴 — 2°로 나눔 — (9, 0)으로 돌아올 때까지)의 점은 모두 반지름 9
    const close = rough.findIndex((m, i) => i > 0 && Math.hypot(m[1] - 9, m[2]) < 1e-9);
    expect(close).toBeGreaterThanOrEqual(180);
    const lap = rough.slice(0, close + 1);
    for (const m of lap) expect(Math.hypot(m[1], m[2])).toBeCloseTo(9, 6);
    // 패스(Y = −4, 1, 6 — 안쪽 곡선의 가장 작은 Y −9 + 5·k)의 끝은 반지름 9 원 위(나눈 다각형이라 0.01 안)
    const pass = rough.slice(close + 1);
    expect(pass.map((m) => r3(m[2]))).toEqual([-4, -4, 1, 1, 6, 6].map((v) => expect.closeTo(v, 2)));
    for (const m of pass) expect(Math.abs(Math.hypot(m[1], m[2]) - 9)).toBeLessThan(0.01);
    // 다듬질: 부프로그램 원호 둘(줄 6·7) 끝 = (−10, 0)·(10, 0), 마지막 깊이
    const fin = moves(p).filter((m) => m[4] >= 6);
    expect(fin.map((m) => m.slice(1))).toEqual([
      [-10, 0, -1, 6],
      [10, 0, -1, 7],
    ]);
    expect(warns(p)).toEqual([]);
  });

  it('G91 증분 부프로그램도 같은 윤곽으로 미리 읽음 — 절대 꼴과 같은 길', () => {
    const inc = 'N100 G1 Y10\nX-10\nY-20\nX20\nY20\nX-10\nM99';
    const p = run(`G21 G17 G90\nG0 X10 Y10 Z5\nG91 G150 X0 Y0 Z-6 Q2 R-4 J2 K0.2 P100 F200\nG90 G0 Z20\nM30\n${inc}`);
    expect(moves(p)).toEqual(moves(run(prog('G150 X10 Y10 Z-5 Q2 R1 J2 K0.2 P100 F200'))));
    expect(warns(p)).toEqual([]);
  });

  it('좁은 목(폭 1 < 2K)으로 이은 두 방: 거친 윤곽 고리 둘(가까운 것부터, 사이는 R 평면), 거친 길은 벽에서 K 밖으로 안 나가고 벽을 뚫지 않음', () => {
    const pts: [number, number][] = [
      [5, 0],
      [10, 0],
      [10, 4.5],
      [20, 4.5],
      [20, 0],
      [30, 0],
      [30, 10],
      [20, 10],
      [20, 5.5],
      [10, 5.5],
      [10, 10],
      [0, 10],
      [0, 0],
    ];
    const sub = `N100 G1 Y0\n${pts
      .slice(1)
      .map(([x, y]) => `X${x} Y${y}`)
      .join('\n')}\nX5 Y0\nM99`;
    const p = run(prog('G150 X5 Y5 Z-3 Q2 R1 J2 K1 P100 F200', sub, 'X5 Y5'));
    const ms = moves(p);
    const wall = wallOf(pts);
    expect(outside(ms, wall)).toEqual([]);
    const rough = ms.filter((m) => m[4] === 2 && m[0] === F && m[3] < 0 && !(m[1] === 5 && m[2] === 5));
    // 거친 길의 자리는 모두 벽에서 K(1) 이상
    expect(rough.filter((m) => wall.dist(m[1], m[2]) < 1 - 1e-3)).toEqual([]);
    // 왼쪽 방 고리부터(첫 이동 끝 (5, 0)에 가까운 (5, 1)), 오른쪽 방 고리로는 R 평면을 거쳐 감
    expect(rough[0]!.slice(1, 3)).toEqual([5, 1]);
    const hops = ms.filter((m) => m[4] === 2 && m[0] === R && m[3] === 1);
    expect(hops.length).toBeGreaterThan(4);
    expect(rough.some((m) => m[1] > 20 && wall.dist(m[1], m[2]) < 1 + 1e-3)).toBe(true);
    // 다듬질(부프로그램 줄)은 마지막 깊이에만 — 한 바퀴(14 이동)
    const fin = ms.filter((m) => m[4] >= 5);
    expect(fin.length).toBe(14);
    expect(new Set(fin.map((m) => m[3]))).toEqual(new Set([-3]));
    expect(warns(p)).toEqual([]);
  });

  it('K가 포켓 폭의 절반 이상이거나 부프로그램에 미리 읽지 못하는 블록(G04·변수 대입)이 있으면 353차 그대로 — 있는 K 알림', () => {
    const plain = moves(run(prog('G150 X10 Y10 Z-1 Q2 R1 J2 P100 F200')));
    const big = run(prog('G150 X10 Y10 Z-1 Q2 R1 J2 K12 P100 F200'));
    expect(moves(big)).toEqual(plain);
    expect(warns(big)).toEqual([K_NOTE]);
    for (const extra of ['G4 P0.1', '#100=1']) {
      const sub = `N100 G1 Y20\nX0\n${extra}\nY0\nX20\nY20\nX10\nM99`;
      const p = run(prog('G150 X10 Y10 Z-1 Q2 R1 J2 K0.2 P100 F200', sub));
      expect(moves(p), extra).toEqual(moves(run(prog('G150 X10 Y10 Z-1 Q2 R1 J2 P100 F200', sub))));
      expect(warns(p), extra).toEqual([K_NOTE]);
    }
  });

  it('패스가 아주 많으면 이동 한도까지 그리고 있는 이동 한도 경고', () => {
    const p = run(prog('G150 X10 Y10 Z-1 Q2 R1 I0.0001 K0.2 P100 F200'), 3000);
    expect(p.moves.count).toBe(3000);
    expect(warns(p)).toEqual(['이동이 3000개를 넘어 나머지는 읽지 않음']);
  });
});
