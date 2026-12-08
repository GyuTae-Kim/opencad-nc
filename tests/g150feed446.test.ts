// Haas G150 반경 보정 공구 중심 고리의 블록별 이송(446차) — 보정 없는 G150은 층마다 P 부프로그램을 돌려, 부프로그램 가운데서 F를 바꾸면
// 바뀐 블록부터 새 F로 윤곽을 깎는다(F는 모달 — 다음 층은 앞 층이 남긴 F부터). 430·432차 공구 중심 길은 부프로그램을 돌리지 않고 고리 전체를
// 부프로그램의 마지막 F 하나로 그려, F를 바꾸기 앞 블록의 공구 중심 구간 이송이 보정 없는 그림과 달랐다(README 남은 일 「Haas G150 반경 보정」 줄).
// 기대 값은 보정 없는 같은 프로그램의 블록별 이송. 패스·구멍으로 돌아가는 길·K 거친 층은 432차 그대로(가드). 합성 프로그램으로만 시험한다
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

/** [X, Y, Z, 줄(0부터), 이송] — 급속이 아닌 이동만 */
type Mv = [number, number, number, number, number];
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (text: string): NcProgram => parseGcode(text, { dialect: 'haas', initialPosition: [0, 0, 50], toolTable: { 1: { diameter: 2 } } });
const cuts = (p: NcProgram): Mv[] => {
  const out: Mv[] = [];
  for (let i = 0; i < p.moves.count; i++) {
    if (p.moves.kind[i] === MOVE_RAPID) continue;
    const e = moveEnd(p.moves, i);
    out.push([r3(e[0]), r3(e[1]), r3(e[2]), p.moves.line[i]!, r3(p.moves.feed[i]!)]);
  }
  return out;
};
/** 끝 깊이가 z인 깎는 이동 */
const at = (p: NcProgram, z: number): Mv[] => cuts(p).filter((m) => m[2] === z);
/** 부프로그램 줄(5부터)의 깎는 이동 이송 */
const subFeeds = (p: NcProgram, z: number): number[] => at(p, z).filter((m) => m[3] >= 5).map((m) => m[4]);
const uniq = (a: readonly number[]): number[] => [...new Set(a)];

/** 20 × 20 사각 포켓(반시계 — G41이면 안쪽), 시작 구멍 (10, 10), 첫 줄 F50, 셋째 이동(줄 7)에서 F30 */
const SUB = 'N100 G1 Y20 F50\nX0\nY0 F30\nX20\nY20\nX10\nM99';
/** 같은 사각의 오른쪽 변을 바깥으로 부푼 반원(G3 — 중심 (20, 10))으로, 반원 줄에서 F30 */
const SUB_ARC = 'N100 G1 Y20 F50\nX0\nY0\nX20\nG3 X20 Y20 I0 J10 F30\nG1 X10\nM99';
/** 앞 두 블록에는 F가 없고 셋째 이동에서 F30 — 첫 층의 앞 구간은 G150 줄의 F100, 다음 층은 앞 층이 남긴 F30 */
const SUB_LATE = 'N100 G1 Y20\nX0\nY0 F30\nX20\nY20\nX10\nM99';
const prog = (g150: string, sub: string): string => `G21 G17 G90\nG0 X10 Y10 Z5\n${g150}\nG40 G0 Z20\nM30\n${sub}`;
const pair = (g150: string, sub: string): [NcProgram, NcProgram] => [run(prog(`${g150} F100`, sub)), run(prog(`${g150} G41 D1 F100`, sub))];
const G150 = 'G150 X10 Y10 P100 Z-1 Q1 R1 J5';
/** 사각 공구 중심 고리(구멍 → 가장자리 · 네 변 · 처음 변 반) — 벽에서 1 안쪽 */
const RING = [[10, 19], [1, 19], [1, 1], [19, 1], [19, 19], [10, 19]];

describe('G150 반경 보정 — 공구 중심 고리의 블록별 이송(446차)', () => {
  it('보정 없는 그림: 층마다 부프로그램 블록이 F50 · F50 · F30 · F30 · F30 · F30(가드)', () => {
    const [plain] = pair(G150, SUB);
    for (const z of [0, -1]) expect(subFeeds(plain, z)).toEqual([50, 50, 30, 30, 30, 30]);
  });

  it('반경 보정: 층마다 공구 중심 고리가 같은 블록별 이송, 패스·구멍으로 돌아가는 길은 마지막 F30(보정 없는 그림과 같음)', () => {
    const [plain, comp] = pair(G150, SUB);
    for (const z of [0, -1]) {
      const m = at(comp, z);
      expect(m.slice(1, 7).map((x) => [x[0], x[1]])).toEqual(RING);
      expect(m.slice(1, 7).map((x) => x[4])).toEqual([50, 50, 30, 30, 30, 30]);
      expect(uniq(m.slice(7).map((x) => x[4]))).toEqual([30]);
      expect(uniq(at(plain, z).filter((x) => x[3] === 2).slice(1).map((x) => x[4]))).toEqual([30]);
    }
    expect(comp.warnings).toEqual([]);
  });

  it('K0.5: 거친 층은 G150의 F100 그대로, 마지막 깊이 다듬질 고리(구멍 → 가장자리 · 한 바퀴 · 구멍)만 블록별 이송', () => {
    for (const p of pair(`${G150} K0.5`, SUB)) {
      const f = cuts(p).map((m) => m[4]);
      expect(f.slice(-7)).toEqual([50, 50, 30, 30, 30, 30, 30]);
      expect(uniq(f.slice(0, -7))).toEqual([100]);
    }
  });

  it('원호 블록: 공구 중심 원호 조각은 모두 그 블록의 F30, 앞 네 블록은 F50(I·J 없음 — 고리만)', () => {
    const [plain, comp] = pair('G150 X10 Y10 P100 Z-1 Q1 R1', SUB_ARC);
    expect(uniq(at(plain, 0).filter((m) => m[3] >= 5).map((m) => m[3] * 1000 + m[4]))).toEqual([5050, 6050, 7050, 8050, 9030, 10030]);
    const m = at(comp, 0).slice(1);
    expect(m.slice(0, 4).map((x) => [x[0], x[1], x[4]])).toEqual([[10, 19, 50], [1, 19, 50], [1, 1, 50], [20, 1, 50]]);
    expect(m.length).toBeGreaterThan(10);
    expect(uniq(m.slice(4).map((x) => x[4]))).toEqual([30]);
    expect(Math.max(...m.map((x) => x[0]))).toBe(29);
  });

  it('앞 블록에 F가 없으면 첫 층은 G150 줄의 F100, 다음 층은 앞 층이 남긴 F30(보정 없는 그림과 같음)', () => {
    const [plain, comp] = pair(G150, SUB_LATE);
    const want: [number, number[]][] = [[0, [100, 100, 30, 30, 30, 30]], [-1, [30, 30, 30, 30, 30, 30]]];
    for (const [z, f] of want) {
      expect(subFeeds(plain, z)).toEqual(f);
      expect(at(comp, z).slice(1, 7).map((x) => x[4])).toEqual(f);
    }
  });
});
