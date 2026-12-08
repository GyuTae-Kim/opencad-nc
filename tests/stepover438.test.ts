/**
 * 438차 — Heidenhain 포켓·보스 사이클(251·252·256·257)의 넘김 간격(고리 사이 거리)을 설명서대로 「Q370 × 공구 반지름」으로.
 * 앞 차수부터 「공구 지름 × Q370」(2 × r × Q370)으로 그려, 기본 Q370 = 1에서 고리 수가 설명서의 반이었고
 * 설명서 입력 범위 안 값(1~1.414)에서도 고리 간격이 공구 지름보다 커져 고리 사이에 깎지 않은 줄이 남은 그림이었다.
 * 근거: iTNC 530(340 49x-06) 사이클 프로그래밍 설명서 251 145쪽(252 149쪽·256 163쪽·257 167쪽 같은 글)
 * 「Q370 x tool radius = stepover factor k」 입력 범위 0.1~1.414 · iTNC 530(340 422) 사용자 설명서 332쪽(251) 같은 글.
 * 그대로 두는 것: 253·254·232(같은 판 설명서에 셈 근거 없음 — 253 154쪽에 Q370 없음)는 공구 지름 × Q370,
 * 437차 1.414 넘음 → 1·0 이하 → 1.
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import { moveEnd } from '../src/model';

const NAMES: Record<number, string> = {
  251: 'RECTANGULAR POCKET',
  252: 'CIRCULAR POCKET',
  253: 'SLOT MILLING',
  256: 'RECTANGULAR STUD',
  257: 'CIRCULAR STUD',
};
// 사각 60 × 40·모서리 5·원 지름 50·블랭크 90 × 60·지름 90, 가운데 X20 Y10, 깊이 -4 한 층, 여유 0 — 공구 반지름 3
const QS =
  'Q215=0 Q218=60 Q219=40 Q220=5 Q223=50 Q222=90 Q424=90 Q425=60 Q224=0 Q374=0 Q367=0 Q368=0 Q207=500 Q351=+1 Q201=-4 Q202=4 Q206=150 Q200=2 Q203=+0 Q204=10';
const pgm = (n: number, q370?: string): string => `0 BEGIN PGM SO MM
1 TOOL DEF 1 L+0 R+3
2 TOOL CALL 1 Z S3000 F500
3 L X+20 Y+10 Z+50 R0 FMAX
4 CYCL DEF ${n} ${NAMES[n]} ~
${[...QS.split(' '), ...(q370 === undefined ? [] : [`Q370=${q370}`])].map((s) => `    ${s}`).join(' ~\n')}
5 CYCL CALL
6 L Z+50 FMAX
7 END PGM SO MM
`;
const R = 3;
const CU = 20;
const CV = 10;
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const points = (n: number, q370?: string): number[][] => {
  const p = parseHeidenhain(pgm(n, q370));
  const out: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(Array.from(moveEnd(p.moves, i), r3));
  return out;
};
const sortedSet = (vs: number[]): number[] => [...new Set(vs)].sort((a, b) => a - b);
/** 바닥(-4)에서 가운데 오른쪽 가로줄(Y = 가운데) 위 고리 시작점의 가운데로부터 거리 — 고리마다 하나(보스는 다가가는 점 하나를 뺌) */
const rings = (n: number, q370?: string): number[] => {
  const xs = sortedSet(
    points(n, q370)
      .filter((m) => Math.abs(m[2]! + 4) < 1e-6 && Math.abs(m[1]! - CV) < 1e-6 && m[0]! - CU > 1e-6)
      .map((m) => r3(m[0]! - CU)),
  );
  return n === 256 || n === 257 ? xs.slice(0, -1) : xs;
};
const maxGap = (vs: number[]): number => Math.max(...vs.slice(1).map((v, i) => r3(v - vs[i]!)));

describe('438차 넘김 간격 = Q370 × 공구 반지름(251·252·256·257)', () => {
  for (const n of [251, 252, 256, 257]) {
    it(`${n}: 고리 간격이 Q370 × 반지름(Q370 1·1.414·0.5·없음 = 1) — 전에는 공구 지름 × Q370`, () => {
      for (const q of ['1', '1.414', '0.5', undefined]) {
        const ring = rings(n, q);
        expect(ring.length, `${n} ${q}`).toBeGreaterThan(2);
        expect(maxGap(ring), `${n} ${q}`).toBeCloseTo(R * Number(q ?? 1), 2);
      }
    });

    it(`${n}: 설명서 상한 Q370 = 1.414에서도 고리 사이가 공구 지름(6) 안 — 깎지 않은 줄 없음`, () => {
      expect(maxGap(rings(n, '1.414'))).toBeLessThanOrEqual(2 * R);
    });
  }

  it('253은 그대로 — 너비 고리 간격 = 공구 지름 × Q370(가드)', () => {
    for (const q of ['1', '0.5']) {
      const ys = sortedSet(
        points(253, q)
          .filter((m) => Math.abs(m[2]! + 4) < 1e-6 && Math.abs(m[0]! - (CU + 10)) < 1e-6 && m[1]! - CV > 1e-6)
          .map((m) => r3(m[1]! - CV)),
      );
      expect(ys.length, q).toBeGreaterThan(2);
      expect(maxGap(ys), q).toBeCloseTo(2 * R * Number(q), 2);
    }
  });
});
