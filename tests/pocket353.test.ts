// Haas G150 범용 포켓의 I·J 거친 깎기(353차) — Haas G 코드 설명: I 또는 J = 거친 깎기 패스마다 옮기는 양(I면 X 방향, J면 Y 방향 증분 깎기),
// 둘 중 하나만. 352차는 층마다 P 부프로그램 윤곽 한 바퀴만 그려 포켓 안(실제로 깎이는 곳)이 비어 보였다.
// 353차는 층마다 윤곽을 돈 뒤 윤곽 안을 패스로 채운다. 정한 것: 패스 자리는 윤곽의 가장 작은 X(J면 Y) + 간격 × k, 패스는 Y(J면 X)와 나란히
// 작은 쪽부터 오가며(첫 패스는 + 쪽), 다음 시작까지 곧은 길이 윤곽 밖으로 나가면 R 평면으로 올라 옮겨 내려감, 끝은 시작 구멍.
// K 다듬질 여유는 그리지 않고 알린다(354차부터 벽에서 K 떨어진 거친 길과 마지막 깊이 다듬질을 그림 — tests/pocket354.test.ts; 여기서는 안쪽 곡선이 없는 K만). I와 J를 함께 주거나 둘 다 없거나 윤곽이 닫히지 않으면 352차처럼 윤곽만. 합성 프로그램으로만 시험한다
import { describe, expect, it } from 'vitest';
import { languages, translate } from '../site/i18n.mjs';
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
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const R = MOVE_RAPID;
const F = MOVE_FEED;
const NOTE = 'G150 범용 포켓: I·J 거친 깎기와 K 다듬질 여유는 그리지 않고 층마다 포켓 윤곽만 그림';
const K_NOTE = 'G150 범용 포켓: K 다듬질 여유는 그리지 않고 층마다 프로그램 윤곽까지 깎음';

/** 20 × 20 사각 포켓(0~20), 시작 구멍 (10, 10) — 부프로그램 첫 이동은 구멍 → 가장자리 (10, 20), 마지막 이동은 그 점(352차 시험과 같은 윤곽) */
const SUB = 'N100 G1 Y20\nX0\nY0\nX20\nY20\nX10\nM99';
const prog = (g150: string, sub = SUB, start = 'X10 Y10'): string => `G21 G17 G90\nG0 ${start} Z5\n${g150}\nG0 Z20\nM30\n${sub}`;
/** 사각 포켓 한 층의 윤곽(부프로그램 줄 5~10) */
const outline = (z: number): Mv[] => [
  [F, 10, 20, z, 5],
  [F, 0, 20, z, 6],
  [F, 0, 0, z, 7],
  [F, 20, 0, z, 8],
  [F, 20, 20, z, 9],
  [F, 10, 20, z, 10],
];
/** 사각 포켓 J2: Y = 2, 4, …, 18에서 X와 나란히 오가고(첫 패스는 +X) 시작 구멍으로 */
const zigJ2 = (z: number): Mv[] => {
  const out: Mv[] = [];
  for (let j = 1; j <= 9; j++) {
    const [a, b] = j % 2 ? [0, 20] : [20, 0];
    out.push([F, a, 2 * j, z, 2], [F, b, 2 * j, z, 2]);
  }
  out.push([F, 10, 10, z, 2]);
  return out;
};

describe('Haas G150 I·J 거친 깎기', () => {
  it('J: 층마다 윤곽을 돈 뒤 Y = 최소 Y + J·k에서 X와 나란히 오가며 윤곽 안을 채우고 시작 구멍으로 — 다음 층도 같게', () => {
    const p = run(prog('G150 X10 Y10 Z-3 Q2 R1 J2 P100 F200'));
    expect(moves(p)).toEqual([
      [R, 10, 10, 5, 1],
      [R, 10, 10, 1, 2],
      [F, 10, 10, -1, 2],
      ...outline(-1),
      ...zigJ2(-1),
      [F, 10, 10, -3, 2],
      ...outline(-3),
      ...zigJ2(-3),
      [R, 10, 10, 1, 2],
      [R, 10, 10, 20, 3],
    ]);
    expect(warns(p)).toEqual([]);
  });

  it('I: X = 최소 X + I·k에서 Y와 나란히(첫 패스는 +Y) — 가장 큰 X에 닿는 패스는 없음', () => {
    const p = run(prog('G150 X10 Y10 Z-1 Q2 R1 I4 P100 F200'));
    expect(moves(p)).toEqual([
      [R, 10, 10, 5, 1],
      [R, 10, 10, 1, 2],
      [F, 10, 10, -1, 2],
      ...outline(-1),
      [F, 4, 0, -1, 2],
      [F, 4, 20, -1, 2],
      [F, 8, 20, -1, 2],
      [F, 8, 0, -1, 2],
      [F, 12, 0, -1, 2],
      [F, 12, 20, -1, 2],
      [F, 16, 20, -1, 2],
      [F, 16, 0, -1, 2],
      [F, 10, 10, -1, 2],
      [R, 10, 10, 1, 2],
      [R, 10, 10, 20, 3],
    ]);
    expect(warns(p)).toEqual([]);
  });

  it('오목한(U 꼴) 포켓: 한 패스가 두 구간이면 구간마다 깎고, 사이의 곧은 길이 윤곽 밖이면 R 평면으로 올라 옮겨 내려감', () => {
    // 0~30 × 0~20에서 위쪽 가운데(10~20 × 10~20)를 뺀 U 꼴, 시작 구멍 (5, 5) — 첫 이동은 구멍 → 가장자리 (5, 0)
    const sub = 'N100 G1 Y0\nX30\nY20\nX20\nY10\nX10\nY20\nX0\nY0\nX5\nM99';
    const p = run(prog('G150 X5 Y5 Z-1 Q2 R1 J4 P100 F200', sub, 'X5 Y5'));
    const z = -1;
    expect(moves(p)).toEqual([
      [R, 5, 5, 5, 1],
      [R, 5, 5, 1, 2],
      [F, 5, 5, z, 2],
      [F, 5, 0, z, 5],
      [F, 30, 0, z, 6],
      [F, 30, 20, z, 7],
      [F, 20, 20, z, 8],
      [F, 20, 10, z, 9],
      [F, 10, 10, z, 10],
      [F, 10, 20, z, 11],
      [F, 0, 20, z, 12],
      [F, 0, 0, z, 13],
      [F, 5, 0, z, 14],
      [F, 0, 4, z, 2],
      [F, 30, 4, z, 2],
      [F, 30, 8, z, 2],
      [F, 0, 8, z, 2],
      [F, 0, 12, z, 2],
      [F, 10, 12, z, 2],
      [R, 10, 12, 1, 2],
      [R, 20, 12, 1, 2],
      [F, 20, 12, z, 2],
      [F, 30, 12, z, 2],
      [F, 30, 16, z, 2],
      [F, 20, 16, z, 2],
      [R, 20, 16, 1, 2],
      [R, 10, 16, 1, 2],
      [F, 10, 16, z, 2],
      [F, 0, 16, z, 2],
      [F, 5, 5, z, 2],
      [R, 5, 5, 1, 2],
      [R, 5, 5, 20, 3],
    ]);
    expect(warns(p)).toEqual([]);
  });

  it('원호 윤곽(G03 반원 둘): 패스 끝이 원 위 — 호는 잘게 나눈 다각형으로 자름', () => {
    const sub = 'N100 G1 X10\nG3 X-10 Y0 I-10 J0\nG3 X10 Y0 I10 J0\nM99';
    const p = run(prog('G150 X0 Y0 Z-1 Q2 R1 J5 P100 F200', sub, 'X0 Y0'));
    const zig = moves(p).filter((m) => m[4] === 2 && m[0] === F && m[3] === -1);
    // 내려가기 하나 + 패스 셋(Y = −5, 0, 5 — 둘째는 −X 쪽으로) + 시작 구멍
    expect(zig.length).toBe(8);
    const h = Math.sqrt(75);
    const want = [
      [0, 0],
      [-h, -5],
      [h, -5],
      [10, 0],
      [-10, 0],
      [-h, 5],
      [h, 5],
      [0, 0],
    ];
    zig.forEach((m, i) => {
      expect(m[1]).toBeCloseTo(want[i]![0]!, 2);
      expect(m[2]).toBeCloseTo(want[i]![1]!, 2);
    });
    expect(warns(p)).toEqual([]);
  });

  it('K가 있어도 안쪽 곡선이 없으면(K가 포켓 폭의 절반 이상) 거친 깎기는 그리고 K 다듬질 여유는 그리지 않는다고 알림 — 354차부터 K는 tests/pocket354.test.ts', () => {
    const p = run(prog('G150 X10 Y10 Z-1 Q2 R1 J2 K12 P100 F200'));
    expect(moves(p).slice(9, 28)).toEqual(zigJ2(-1));
    expect(warns(p)).toEqual([K_NOTE]);
  });

  it('I와 J를 함께 주거나(Haas는 하나만) 둘 다 없거나 0이거나 윤곽이 닫히지 않으면 352차처럼 층마다 윤곽만 — 그 줄에 알림', () => {
    const plain = run(prog('G150 X10 Y10 Z-1 Q2 R1 P100 F200'));
    expect(moves(plain)).toEqual([[R, 10, 10, 5, 1], [R, 10, 10, 1, 2], [F, 10, 10, -1, 2], ...outline(-1), [F, 10, 10, -1, 2], [R, 10, 10, 1, 2], [R, 10, 10, 20, 3]]);
    expect(warns(plain)).toEqual([NOTE]);
    for (const w of ['I2 J2', 'J0', 'I0 K0.2']) {
      const p = run(prog(`G150 X10 Y10 Z-1 Q2 R1 ${w} P100 F200`));
      expect(moves(p), w).toEqual(moves(plain));
      expect(warns(p), w).toEqual([NOTE]);
    }
    // 마지막 이동이 첫 이동 끝(가장자리 점)으로 돌아오지 않는 윤곽
    const open = run(prog('G150 X10 Y10 Z-1 Q2 R1 J2 P100 F200', 'N100 G1 Y20\nX0\nY0\nX20\nY20\nM99'));
    expect(moves(open).filter((m) => m[4] === 2 && m[3] === -1)).toEqual([
      [F, 10, 10, -1, 2],
      [F, 10, 10, -1, 2],
    ]);
    expect(warns(open)).toEqual([NOTE]);
  });

  it('패스가 아주 많으면 이동 한도까지 그리고 있는 이동 한도 경고(길은 남은 한도까지만 만든다)', () => {
    const p = run(prog('G150 X10 Y10 Z-1 Q2 R1 I0.0001 P100 F200'), 3000);
    expect(p.moves.count).toBe(3000);
    expect(warns(p)).toEqual(['이동이 3000개를 넘어 나머지는 읽지 않음']);
  });

  it('Haas가 아닌 방언은 그대로 — 지원하지 않는 G150', () => {
    const p = parseGcode(prog('G150 X10 Y10 Z-1 Q2 R1 J2 P100 F200'), { dialect: 'fanuc', initialPosition: [0, 0, 50] });
    expect(moves(p)).toEqual([
      [R, 10, 10, 5, 1],
      [R, 10, 10, 20, 3],
    ]);
  });

  it('새 알림이 네 언어에서 한국어 없이 옮겨진다', () => {
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) expect(translate(K_NOTE, code), code).not.toMatch(/[가-힣]/);
    expect(translate(K_NOTE, 'en')).toBe('G150 general-purpose pocket: the K finishing allowance is not drawn — each depth level is cut out to the programmed contour');
  });
});
