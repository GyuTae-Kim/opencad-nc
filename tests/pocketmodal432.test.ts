// Haas G150 반경 보정 중 부프로그램이 남기는 모달 낱말(432차) — 보정 없는 G150은 층마다 P 부프로그램을 돌려 그 안의 F·이동 꼴(G00~G03)·G90/G91이
// 그 뒤 이동에도 남는다(부프로그램의 모달은 M99 뒤에도 남음). 430차가 G41/G42 + D 중 G150을 공구 중심 길로 그리면서 부프로그램을 돌리지 않아,
// 같은 프로그램이 D만 달라도 층 길의 이송·G150 뒤 이동의 이송·꼴·자리가 보정 없는 그림과 달랐다. 기대 값은 모두 보정 없는 같은 프로그램의 그림(그대로 — 가드).
// 합성 프로그램으로만 시험한다
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { MOVE_FEED, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

/** [종류, X, Y, Z, 줄(0부터), 이송] */
type Mv = [number, number, number, number, number, number];
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (text: string): NcProgram => parseGcode(text, { dialect: 'haas', initialPosition: [0, 0, 50], toolTable: { 1: { diameter: 2 } } });
const moves = (p: NcProgram): Mv[] => {
  const out: Mv[] = [];
  for (let i = 0; i < p.moves.count; i++) {
    const e = moveEnd(p.moves, i);
    out.push([p.moves.kind[i]!, r3(e[0]), r3(e[1]), r3(e[2]), p.moves.line[i]!, r3(p.moves.feed[i]!)]);
  }
  return out;
};
const F = MOVE_FEED;
const feeds = (p: NcProgram): number[] => moves(p).filter((m) => m[0] === F).map((m) => m[5]);
const uniq = (a: readonly number[]): number[] => [...new Set(a)];
/** 줄 3(G150 다음 줄)의 이동들 */
const after = (p: NcProgram): Mv[] => moves(p).filter((m) => m[4] === 3);

/** 20 × 20 사각 포켓(반시계 — G41이면 안쪽), 시작 구멍 (10, 10), 첫 줄에 F50 */
const SUB_F = 'N100 G1 Y20 F50\nX0\nY0\nX20\nY20\nX10\nM99';
/** 같은 사각, F 없음 */
const SUB = 'N100 G1 Y20\nX0\nY0\nX20\nY20\nX10\nM99';
/** 같은 사각을 G91 증분으로(끝까지 G91 — G150 뒤에도 증분) */
const SUB_INC = 'N100 G91 G1 Y10\nX-10\nY-20\nX20\nY20\nX-10\nM99';
const prog = (g150: string, next: string, sub: string): string => `G21 G17 G90\nG0 X10 Y10 Z5\n${g150}\n${next}\nM30\n${sub}`;
const G150 = 'G150 X10 Y10 P100 Z-1 Q1 R1 J5';
const pair = (extra: string, next: string, sub: string): [NcProgram, NcProgram] => [
  run(prog(`${G150}${extra} F100`, next, sub)),
  run(prog(`${G150}${extra} G41 D1 F100`, next, sub)),
];

describe('G150 반경 보정 — 부프로그램 모달 낱말(432차)', () => {
  it('부프로그램 F50: 첫 층으로 내려가는 이동만 G150의 F100, 공구 중심 길은 F50(보정 없는 그림과 같음)', () => {
    for (const p of pair('', 'G40 G0 Z20', SUB_F)) {
      const f = feeds(p);
      expect(f[0]).toBe(100);
      expect(uniq(f.slice(1))).toEqual([50]);
      expect(p.warnings).toEqual([]);
    }
  });

  it('K0.5 + 부프로그램 F50: 거친 길은 F100, 마지막 깊이 다듬질 고리(구멍 → 가장자리 · 한 바퀴 · 구멍)만 F50', () => {
    for (const p of pair(' K0.5', 'G40 G0 Z20', SUB_F)) {
      const f = feeds(p);
      expect(f.slice(-7)).toEqual(Array(7).fill(50));
      expect(uniq(f.slice(0, -7))).toEqual([100]);
      expect(p.warnings).toEqual([]);
    }
  });

  it('G150 뒤 G1 이동의 이송은 부프로그램의 F50', () => {
    const [plain, comp] = pair('', 'G40 G1 X15 Y12', SUB_F);
    expect(after(plain).map((m) => m[5])).toEqual([50]);
    expect(after(comp)).toEqual(after(plain));
  });

  it('G150 뒤 G 없는 이동은 부프로그램의 G1(앞 줄의 G0이 아님)', () => {
    const [plain, comp] = pair('', 'G40 X15 Y12', SUB);
    expect(after(plain).map((m) => m[0])).toEqual([F]);
    expect(after(comp)).toEqual(after(plain));
  });

  it('부프로그램이 G91로 끝나면 G150 뒤 이동도 증분(R 평면 구멍 (10, 10)에서 X5 → (15, 10))', () => {
    const [plain, comp] = pair('', 'G40 G1 X5 Y0', SUB_INC);
    expect(after(plain).map((m) => m.slice(1, 4))).toEqual([[15, 10, 1]]);
    expect(after(comp)).toEqual(after(plain));
    expect(comp.warnings).toEqual([]);
  });

  it('부프로그램에 F가 없으면 G150의 F100 그대로(층 길·G150 뒤 이동)', () => {
    const [plain, comp] = pair('', 'G40 G1 X15 Y12', SUB);
    for (const p of [plain, comp]) expect(uniq(feeds(p))).toEqual([100]);
    expect(after(comp)).toEqual(after(plain));
  });

  it('공구 중심 길 자체는 430차 그대로(첫 층 고리가 벽에서 1 안쪽, 급속은 R 평면 오르내림뿐)', () => {
    const [, comp] = pair('', 'G40 G0 Z20', SUB_F);
    const m = moves(comp).filter((x) => x[4] === 2);
    expect(m.slice(2, 8).map((x) => x.slice(1, 4))).toEqual([[10, 19, 0], [1, 19, 0], [1, 1, 0], [19, 1, 0], [19, 19, 0], [10, 19, 0]]);
    expect(m.filter((x) => x[0] === MOVE_RAPID).map((x) => x[3])).toEqual([1, 1]);
  });
});
