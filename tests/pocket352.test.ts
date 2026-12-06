// Haas G150 범용 포켓(352차) — 「G150 X Y Z Q R P I/J K D F」: P = 포켓 윤곽 부프로그램(N 번호, 없으면 O 프로그램 — G01·G02·G03 XY,
// 첫 이동 = 시작 구멍 → 가장자리, 마지막 이동 = 그 가장자리 점), X·Y = 시작 구멍, R = 급속 R 평면, Z = 마지막 깊이, Q = R 평면부터 층 절입
// (Haas G 코드 설명). 351차까지는 「지원하지 않는 G150」 경고만 하고 포켓을 그리지 않았다(공구가 시작 구멍에 머묾).
// 352차는 층마다 시작 구멍에서 곧게 내려가 부프로그램 윤곽을 한 바퀴 돌고 시작 구멍으로 돌아온다(층 사이 길·끝난 뒤 R 평면은 정한 것).
// I·J 거친 깎기(지그재그)와 K 다듬질 여유는 그리지 않고 알린다 — 353차부터 I·J 하나만 있으면 층마다 윤곽 안을 패스로 채운다(tests/pocket353.test.ts),
// 그래서 첫 시험(윤곽 차례 그대로)은 I·J 없는 블록으로 본다. 합성 프로그램으로만 시험한다
import { describe, expect, it } from 'vitest';
import { languages, translate } from '../site/i18n.mjs';
import { parseGcode } from '../src/gcode';
import { MOVE_FEED, MOVE_RAPID, moveEnd, type NcDialect, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (text: string, dialect: NcDialect = 'haas'): NcProgram => parseGcode(text, { dialect, initialPosition: [0, 0, 50] });
/** 이동마다 [종류, X, Y, Z, 줄(0부터)] */
const moves = (p: NcProgram): [number, number, number, number, number][] => {
  const out: [number, number, number, number, number][] = [];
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
const NO_Q = 'G150 범용 포켓에 Q이(가) 없음 — 그리지 않음';

/** 20 × 20 사각 포켓(0~20), 시작 구멍 (10, 10) — 부프로그램 첫 이동은 구멍 → 가장자리 (10, 20) */
const SUB = 'G1 Y20\nX0\nY0\nX20\nY20\nX10\nM99';
const prog = (g150: string, sub = `N100 ${SUB}`): string => `G21 G17 G90\nG0 X10 Y10 Z5\n${g150}\nG0 Z20\nM30\n${sub}`;
const BASE = 'G150 X10 Y10 Z-5 Q2 R1 J2 K0.2 P100 F200';
/** 한 층(깊이 z): 부프로그램 줄 5~10(O 프로그램이면 한 줄 뒤) */
const layer = (z: number, first = 5): [number, number, number, number, number][] => [
  [F, 10, 20, z, first],
  [F, 0, 20, z, first + 1],
  [F, 0, 0, z, first + 2],
  [F, 20, 0, z, first + 3],
  [F, 20, 20, z, first + 4],
  [F, 10, 20, z, first + 5],
];

describe('Haas G150 범용 포켓', () => {
  it('R 평면부터 Q씩 층마다 시작 구멍에서 내려가 P 부프로그램(N 번호) 윤곽을 한 바퀴 — 끝나면 R 평면으로', () => {
    const p = run(prog('G150 X10 Y10 Z-5 Q2 R1 K0.2 P100 F200'));
    expect(moves(p)).toEqual([
      [R, 10, 10, 5, 1],
      [R, 10, 10, 1, 2],
      [F, 10, 10, -1, 2],
      ...layer(-1),
      [F, 10, 10, -1, 2],
      [F, 10, 10, -3, 2],
      ...layer(-3),
      [F, 10, 10, -3, 2],
      [F, 10, 10, -5, 2],
      ...layer(-5),
      [F, 10, 10, -5, 2],
      [R, 10, 10, 1, 2],
      [R, 10, 10, 20, 3],
    ]);
    expect(warns(p)).toEqual([NOTE]);
  });

  it('R − Q·n이 Z를 넘으면 마지막 층은 Z(나머지 깊이)', () => {
    const p = run(prog('G150 X10 Y10 Z-4.5 Q2 R1 J2 P100 F200'));
    const zs = moves(p).filter((m) => m[4] === 2 && m[0] === F && m[3] < 0).map((m) => m[3]);
    expect([...new Set(zs)]).toEqual([-1, -3, -4.5]);
    expect(moves(p).filter((m) => m[4] === 6).map((m) => m[3])).toEqual([-1, -3, -4.5]);
  });

  it('N 번호가 없으면 O 프로그램을 부른다', () => {
    const n = moves(run(prog(BASE)));
    const o = moves(run(prog('G150 X10 Y10 Z-5 Q2 R1 J2 K0.2 P200 F200', `O200\n${SUB}`)));
    // O 줄 하나만큼 부프로그램 줄이 뒤로
    expect(o).toEqual(n.map((m) => (m[4] >= 5 ? [m[0], m[1], m[2], m[3], m[4] + 1] : m)));
  });

  it('G91: R은 처음 높이부터, Z는 R부터 증분 — 증분 부프로그램도 층마다 같은 윤곽', () => {
    const inc = 'N100 G1 Y10\nX-10\nY-20\nX20\nY20\nX-10\nM99';
    const p = run(`G21 G17 G90\nG0 X10 Y10 Z5\nG91 G150 X0 Y0 Z-6 Q2 R-4 J2 P100 F200\nG90 G0 Z20\nM30\n${inc}`);
    // 354차: BASE의 K0.2는 이제 층마다 K 안쪽 거친 길을 그리므로(부프로그램은 마지막 깊이에만) K 없는 같은 블록과 견준다
    expect(moves(p)).toEqual(moves(run(prog('G150 X10 Y10 Z-5 Q2 R1 J2 P100 F200'))));
  });

  it('P·Q·Z가 없거나 부프로그램을 찾지 못하면 그리지 않고 그 줄에 경고', () => {
    const noQ = run(prog('G150 X10 Y10 Z-5 R1 J2 P100 F200'));
    expect(moves(noQ)).toEqual([
      [R, 10, 10, 5, 1],
      [R, 10, 10, 20, 3],
    ]);
    expect(warns(noQ)).toEqual([NO_Q]);
    expect(warns(run(prog('G150 X10 Y10 Z-5 Q0 R1 J2 P100 F200')))).toEqual([NO_Q]);
    expect(warns(run(prog('G150 X10 Y10 Q2 R1 J2 P100 F200')))).toEqual(['G150 범용 포켓에 Z이(가) 없음 — 그리지 않음']);
    expect(warns(run(prog('G150 X10 Y10 Z-5 Q2 R1 J2 F200')))).toEqual(['G150 범용 포켓에 P이(가) 없음 — 그리지 않음']);
    const lost = run(prog('G150 X10 Y10 Z-5 Q2 R1 J2 P300 F200'));
    expect(moves(lost)).toEqual(moves(noQ));
    expect(warns(lost)).toEqual(['부프로그램 O300을(를) 찾지 못함 — 다른 파일이면 함께 열어야 읽음']);
    expect(lost.notices).toContainEqual({ kind: 'missing-program', programs: ['O300'] });
  });

  it('층 수 안전장치: 아주 작은 Q로 층이 9,999개를 넘으면 그 뒤 층은 건너뛰고 바닥 층(Z)으로 — 그 줄에 경고', () => {
    const p = run(prog('G150 X10 Y10 Z-20 Q0.001 R1 J2 P100 F200'));
    const outline = moves(p).filter((m) => m[4] === 6);
    expect(outline.length).toBe(10000);
    expect(outline[9998]![3]).toBe(r3(1 - 9999 * 0.001));
    expect(outline[9999]![3]).toBe(-20);
    // J가 있어 353차부터 층마다 거친 깎기도 그리므로 「윤곽만」 알림은 없다
    expect(warns(p)).toEqual(['G150: 층이 9999개를 넘어 그 뒤 층은 건너뛰고 바닥 층으로 감']);
    expect(moves(p).slice(-2)).toEqual([
      [R, 10, 10, 1, 2],
      [R, 10, 10, 20, 3],
    ]);
  });

  it('Haas가 아닌 방언은 그대로 — 지원하지 않는 G150, 그 블록의 좌표는 이동이 아님', () => {
    const p = run(prog(BASE), 'fanuc');
    expect(moves(p)).toEqual([
      [R, 10, 10, 5, 1],
      [R, 10, 10, 20, 3],
    ]);
    expect(warns(p)).toEqual(['지원하지 않는 G150', 'G150 블록의 좌표는 이동으로 그리지 않음']);
  });

  it('새 경고가 네 언어에서 한국어 없이 옮겨진다', () => {
    const t = [NOTE, NO_Q];
    for (const s of t) for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) expect(translate(s, code), `${code}: ${s}`).not.toMatch(/[가-힣]/);
    expect(translate(NOTE, 'en')).toBe('G150 general-purpose pocket: I/J roughing and the K finishing allowance are not drawn — only the pocket contour at each depth level');
    expect(translate(NO_Q, 'en')).toBe('G150 general-purpose pocket has no Q — not drawn');
  });
});
