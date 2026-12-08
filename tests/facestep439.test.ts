/**
 * 439차 — Heidenhain 정면 밀링 사이클 232의 줄 간격(넘김 간격)을 설명서대로.
 * 설명서: 넘김 간격 상한 = Q370 × 공구 반지름(「stepover factor k」 — 같은 판 145쪽이 「Q370 x tool radius = stepover factor k」로 정함),
 * 실제 간격은 둘째 변 길이 Q219와 공구 반지름에서 셈해 같은 간격으로 가공, 입력 범위 0.1~1.9999
 * (iTNC 530(340 49x-06) 사이클 프로그래밍 설명서 266쪽 232 Q370).
 * 앞 차수부터 「공구 지름 × Q370」 고정 간격에 마지막 간격만 남은 길이여서, 기본 Q370 = 1에서 줄이 맞닿기만 하고
 * 범위 안 값(1~1.9999)에서 줄 사이에 깎지 않은 띠가 남은 그림이었다.
 * 그대로 두는 것: 공구 반지름 0(너비 / 10 간격), 253·254(같은 판 설명서에 Q370 없음 — 154·155·158쪽), 공구 표 R2로 줄이기.
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import { moveEnd } from '../src/model';

const pgm = (q219: string, q370?: string, radius = 5): string => `0 BEGIN PGM FS MM
1 TOOL DEF 1 L+0 R+${radius}
2 TOOL CALL 1 Z S3000 F500
3 L Z+50 R0 FMAX
4 CYCL DEF 232 FACE MILLING ~
${[
  'Q389=0',
  'Q225=+0',
  'Q226=+0',
  'Q227=+0',
  'Q386=-1',
  'Q218=100',
  `Q219=${q219}`,
  'Q202=1',
  ...(q370 === undefined ? [] : [`Q370=${q370}`]),
  'Q200=2',
  'Q204=50',
]
  .map((s) => `    ${s}`)
  .join(' ~\n')}
5 CYCL CALL
6 END PGM FS MM
`;
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
/** 바닥(Z-1)에서 지나는 줄의 Y(작은 것부터) */
const rows = (q219: string, q370?: string, radius = 5): number[] => {
  const p = parseHeidenhain(pgm(q219, q370, radius));
  const ys = new Set<number>();
  for (let i = 0; i < p.moves.count; i++) {
    const e = moveEnd(p.moves, i);
    if (Math.abs(e[2]! + 1) < 1e-6) ys.add(r3(e[1]!));
  }
  return [...ys].sort((a, b) => a - b);
};
const gaps = (vs: number[]): number[] => vs.slice(1).map((v, i) => r3(v - vs[i]!));

describe('439차 232 정면 밀링 줄 간격 = Q370 × 공구 반지름 상한, 너비에서 같은 간격', () => {
  it('Q370 1·없음(= 1)·0.5: 줄 간격 = Q370 × 반지름 5 — 전에는 공구 지름 × Q370', () => {
    expect(rows('30', '1')).toEqual([0, 5, 10, 15, 20, 25, 30]);
    expect(rows('30')).toEqual([0, 5, 10, 15, 20, 25, 30]);
    expect(rows('30', '0.5')).toEqual([0, 2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 27.5, 30]);
  });

  it('설명서 범위 안 Q370 1.5·1.9999에서도 줄 사이가 공구 지름(10) 안 — 깎지 않은 띠 없음', () => {
    for (const q of ['1.5', '1.9999']) {
      const g = gaps(rows('30', q));
      expect(Math.max(...g), q).toBeLessThanOrEqual(10);
      expect(Math.max(...g), q).toBeLessThanOrEqual(5 * Number(q) + 1e-6);
    }
    expect(rows('30', '1.9999')).toEqual([0, 7.5, 15, 22.5, 30]);
  });

  it('너비가 상한으로 나눠떨어지지 않으면 같은 간격으로 고르게(Q219 32 → 7간격 32/7)', () => {
    const ys = rows('32', '1');
    expect(ys.length).toBe(8);
    expect(ys[0]).toBe(0);
    expect(ys[7]).toBe(32);
    const g = gaps(ys);
    expect(Math.max(...g) - Math.min(...g)).toBeLessThan(0.002);
    expect(Math.max(...g)).toBeLessThanOrEqual(5);
  });

  it('Q219 음수면 음의 쪽으로 같은 간격', () => {
    expect(rows('-30', '1')).toEqual([-30, -25, -20, -15, -10, -5, 0]);
  });

  it('공구 반지름 0이면 그대로 — 너비 / 10 간격(가드)', () => {
    expect(rows('30', '1', 0)).toEqual([0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30]);
  });
});
