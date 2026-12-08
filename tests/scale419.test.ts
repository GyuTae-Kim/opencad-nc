// G51 작은 배율(0.001 이하)에서 절대 문턱에 걸려 1배면 그리는 원호·짧은 모서리·구멍이 말없이 직선·빠짐이 되는지(419차 — 리드가 정한 첫 후보,
// 416·417·418차가 미룸). G51의 P·I·J·K는 소수점이 있거나 100 미만이면 그대로, 소수점 없는 100 이상 정수는 0.001 단위(src/gcode.ts g51).
// 같은 프로그램을 배율 1과 0.001·0.00001(P·I·J·K)로 읽어 이동 수·원호·구멍 수·경고·끝점·그림 상자 ÷ 배율을 견준다.
// 시험으로 보니 첫 셈 0: 배율 0.00001(1 µm 모서리 = 1e-8 mm)에서도 반원·온 원·짧은 모서리·반지름 0.01 원호·구멍이 1배와 같게 그려진다.
// 그 동작을 가드로 굳힌다.
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { moveEnd, type NcProgram } from '../src/model';
import { makeSource } from '../src/text';

/** 반원(R)·반원(I·J)·온 원(그림 상자 Y 아래 끝 -16)·1 µm 모서리 둘·반지름 0.01 원호·구멍 둘 */
const prog = (scale: string): NcProgram =>
  parseGcode(
    makeSource(
      [
        'G90 G17 G21',
        `G51 X0 Y0 Z0 ${scale}`,
        'G0 X0 Y0 Z5',
        'G1 Z-1 F100',
        'G2 X10 Y0 R5',
        'G3 X20 Y0 I5 J0',
        'G2 X20 Y0 I0 J-8',
        'G1 X20.001',
        'G1 Y0.001',
        'G3 X20.001 Y0.011 R0.01',
        'G0 Z5',
        'G81 X30 Y0 Z-2 R1 F100',
        'X31',
        'G80',
        'M30',
      ].join('\n'),
    ),
  );

/** 값 안의 수를 차례대로(배열·형식 배열·객체를 따라 내려감) */
const nums = (v: unknown): number[] =>
  typeof v === 'number' ? [v] : v !== null && typeof v === 'object' ? Object.values(v as Record<string, unknown>).flatMap(nums) : [];
/** 구조의 꼴(수 값·배열 길이) — 원호·구멍 수가 같은지 보려고 */
const shape = (v: object): unknown[] =>
  Object.entries(v).map(([k, x]) => [
    k,
    typeof x === 'number' ? x : ArrayBuffer.isView(x) ? (x as unknown as ArrayLike<number>).length : Array.isArray(x) ? x.length : typeof x,
  ]);
/** 배율 s로 읽은 수를 s로 나눠 1배 수와 견준 가장 큰 차이(mm) */
const gap = (a: number[], b: number[], s: number): number =>
  a.length !== b.length ? Infinity : a.reduce((g, x, i) => Math.max(g, Math.abs(b[i]! / s - x)), 0);
/** 이동 끝점을 차례대로 */
const ends = (p: NcProgram): number[] => {
  const out: number[] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(...moveEnd(p.moves, i));
  return out;
};

const cases: [string, string, number][] = [
  ['P0.001', 'P0.001', 0.001],
  ['P0.00001', 'P0.00001', 0.00001],
  ['I·J·K 0.001', 'I0.001 J0.001 K0.001', 0.001],
  ['I·J·K 0.00001', 'I0.00001 J0.00001 K0.00001', 0.00001],
];

describe('G51 작은 배율에서도 1배와 같은 그림(419차)', () => {
  const one = prog('P1');

  it('1배 프로그램은 반원·온 원을 그려 그림 상자가 Y -16~5(대조)', () => {
    expect(nums(one.bounds)).toEqual([0, -16, -2, 31, 5, 5]);
  });

  it.each(cases)('%s: 이동·원호·구멍 수·경고가 같고 끝점·그림 상자 ÷ 배율이 1배와 같음', (_name, word, s) => {
    const p = prog(word);
    expect([p.moves.count, shape(p.arcs), shape(p.holes), p.warnings]).toEqual([one.moves.count, shape(one.arcs), shape(one.holes), one.warnings]);
    expect(gap(ends(one), ends(p), s)).toBeLessThan(1e-6);
    expect(gap(nums(one.bounds), nums(p.bounds), s)).toBeLessThan(1e-6);
    expect(gap(nums(one.feedBounds), nums(p.feedBounds), s)).toBeLessThan(1e-6);
  });
});
