// Haas G150 범용 포켓의 부프로그램 이동 수(467차 — 가드). README 남은 일 「Haas G47」 줄의 G150 남은 몫 「부프로그램 이동 40개 한도·I와 J를 함께 준 알람」을
// 고치기 전 코드로 셈: 이동이 41개인 포켓 윤곽 부프로그램도 층마다 이동을 모두 그리고, 40개 한도 알림은 없다(이동 수를 세는 자리가 없음).
// 40이라는 한도의 근거 쪽(설명서 쪽 주소)을 README에서 찾지 못해(352차는 검색 결과 글, 442차는 설명서 쪽 HTTP 403) 알림을 더할지는 사용자 결정 거리였다.
// 490차(사용자 결정 12-10 — 41개 이상이면 알림, 그림은 그대로): 41개 윤곽은 이동을 그대로 다 그리고 한도 알림 LIMIT가 더해진다(진짜 앱 꼴은
// tests/app/decisions490.test.ts). I와 J를 함께 준 꼴은 이미 윤곽만 그리고 알린다(대조 — 41개라 한도 알림도). 합성 프로그램으로만 시험한다
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { MOVE_FEED, moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (text: string): NcProgram => parseGcode(text, { dialect: 'haas', initialPosition: [0, 0, 50] });
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const NOTE = 'G150 범용 포켓: I·J 거친 깎기와 K 다듬질 여유는 그리지 않고 층마다 포켓 윤곽만 그림';
/** 490차 한도 알림(G150_MOVE_MAX 40) */
const LIMIT = 'G150 범용 포켓: 부프로그램 이동이 40개를 넘음 — 제어기 한도 밖, 이동은 모두 그림';
/** 부프로그램 첫 줄(0부터) — 본 프로그램 다섯 줄 뒤 */
const SUB_LINE = 5;

/** 이동 n개 윤곽 부프로그램: 첫 이동 = 시작 구멍 (0, 0) → 가장자리 (10, 0), 그 뒤 반지름 10 정(n − 1)각형을 반시계로 돌아 (10, 0)에서 끝 */
const sub = (n: number): string => {
  const k = n - 1;
  const f = (v: number): string => String(r3(v));
  const rows = ['N100 G1 X10 Y0'];
  for (let j = 1; j < k; j++) rows.push(`X${f(10 * Math.cos((2 * Math.PI * j) / k))} Y${f(10 * Math.sin((2 * Math.PI * j) / k))}`);
  rows.push('X10 Y0', 'M99');
  return rows.join('\n');
};
/** 층 하나(R1 − Q3 = −2 = Z) */
const prog = (n: number, ij = ''): string => `G21 G17 G90\nG0 X0 Y0 Z5\nG150 X0 Y0 Z-2 Q3 R1${ij} P100 F200\nG0 Z20\nM30\n${sub(n)}`;
/** 부프로그램 줄의 이송 이동 끝점 [X, Y, Z] */
const subMoves = (p: NcProgram): [number, number, number][] => {
  const out: [number, number, number][] = [];
  for (let i = 0; i < p.moves.count; i++) {
    if (p.moves.line[i]! < SUB_LINE || p.moves.kind[i] !== MOVE_FEED) continue;
    const e = moveEnd(p.moves, i);
    out.push([r3(e[0]), r3(e[1]), r3(e[2])]);
  }
  return out;
};

describe('Haas G150 부프로그램 이동 수(467차 가드)', () => {
  it('이동 40개 윤곽 — 층마다 40 이동을 다 그리고 (10, 0)에서 끝, 알림은 I·J 없음 하나', () => {
    const p = run(prog(40));
    const m = subMoves(p);
    expect(m).toHaveLength(40);
    expect(m.every((e) => e[2] === -2)).toBe(true);
    expect(m[0]).toEqual([10, 0, -2]);
    expect(m[m.length - 1]).toEqual([10, 0, -2]);
    expect(warns(p)).toEqual([NOTE]);
  });

  it('이동 41개 윤곽도 잘리지 않고 41 이동을 다 그림 — 490차부터 40개 한도 알림 하나(사용자 결정 12-10)', () => {
    const p = run(prog(41));
    const m = subMoves(p);
    expect(m).toHaveLength(41);
    expect(m.every((e) => e[2] === -2)).toBe(true);
    expect(m[m.length - 1]).toEqual([10, 0, -2]);
    expect(warns(p)).toEqual([NOTE, LIMIT]);
  });

  it('대조: I와 J를 함께 준 41개 윤곽 — 이미 윤곽만 그리고 알림(I·J 없을 때와 같은 그림, 490차부터 한도 알림도)', () => {
    const p = run(prog(41, ' I1 J1'));
    expect(subMoves(p)).toEqual(subMoves(run(prog(41))));
    expect(warns(p)).toEqual([NOTE, LIMIT]);
  });
});
