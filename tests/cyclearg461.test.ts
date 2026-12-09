// 461차: Siemens 사이클 인자 글이 있는데 값을 읽지 못하면(정의 안 된 이름·깨진 식·닫히지 않은 괄호) 그 자리를 0으로 그리지 않는지 — 가드.
// 사이클 인자 값은 모두 args() → expr() 한 길로 만들어지고, expr()은 모르는 변수·끊긴 식·짝 없는 괄호를 ExprError로 던져
// 블록 단위 잡기가 「읽을 수 없는 블록 — …」로 알리고 그 블록을 건너뛴다(사이클의 `a[k] ?? 0`까지 가지 않음).
// 빈 자리(`10, 0, 2, , 12` 꼴 생략)는 Siemens 규칙상 기본값이라 알리지 않는다(tests/siemens-depth.test.ts 머리 주석).
import { describe, expect, it } from 'vitest';
import { parseSiemens } from '../src/siemens';
import { FLAG_CYCLE, moveEnd, type NcProgram } from '../src/model';
import { makeSource } from '../src/text';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (text: string): NcProgram => parseSiemens(makeSource(text), { initialPosition: [0, 0, 50], toolTable: { 1: { diameter: 10 } } });
const head = 'G71 G17 G90 T1 D1 S1000 M3 F100\nG0 X0 Y0 Z50\n';
const tail = '\nG1 X7 Y3 Z40';
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const holes = (p: NcProgram): number[][] => Array.from({ length: p.holes.count }, (_, h) => [r3(p.holes.top[h * 3 + 2]!), r3(p.holes.bottom[h * 3 + 2]!)]);
const cycleMoves = (p: NcProgram): number => {
  let n = 0;
  for (let i = 0; i < p.moves.count; i++) if (p.moves.flags[i]! & FLAG_CYCLE) n++;
  return n;
};
const last = (p: NcProgram): number[] => moveEnd(p.moves, p.moves.count - 1).map(r3);
/** 못 읽는 줄이 든 프로그램이 그 줄을 뺀 프로그램과 같은 그림이고 알림이 「읽을 수 없는 블록」 하나 더인지 */
const sameAsWithout = (label: string, bad: string, base: string, token: string): void => {
  const p = run(bad);
  const q = run(base);
  expect(holes(p), label).toEqual(holes(q));
  expect(p.moves.count, label).toBe(q.moves.count);
  expect(cycleMoves(p), label).toBe(cycleMoves(q));
  expect(last(p), label).toEqual([7, 3, 40]);
  const extra = warns(p).filter((w) => !warns(q).includes(w));
  expect(extra, label).toHaveLength(1);
  expect(extra[0], label).toContain('읽을 수 없는 블록');
  expect(extra[0], label).toContain(token);
};

/** [사이클 줄, 알림에 보일 조각] — 못 읽는 인자를 여러 자리(후퇴 면·깊이·개수 등)에 */
const BAD: [string, string][] = [
  ['CYCLE81(10, 0, 2, ABC)', 'ABC'],
  ['CYCLE81(ABC, 0, 2, , 12)', 'ABC'],
  ['CYCLE81(10, 0, 2, 2*)', '읽을 수 없는 블록'],
  ['CYCLE82(10, 0, 2, (, , 1)', '읽을 수 없는 블록'],
  ['CYCLE83(10, 0, 2, , 12, DEPTH1, , 3)', 'DEPTH1'],
  ['CYCLE90(10, 0, 2, ABC)', 'ABC'],
  ['CYCLE76(10, 0, 2, ABC)', 'ABC'],
  ['POCKET3(10, 0, 2, ABC)', 'ABC'],
  ['SLOT1(10, 0, 2, ABC)', 'ABC'],
];

describe('Siemens 사이클 인자 글을 못 읽으면 0으로 그리지 않음(461차 가드)', () => {
  it('드릴·나사·돌기·포켓·홈 사이클 — 인자 글을 못 읽으면 블록을 알리고 건너뜀', () => {
    for (const [line, token] of BAD) sameAsWithout(line, head + line + tail, head.trimEnd() + tail, token);
  });

  it('MCALL 안 HOLES1·HOLES2 — 개수·간격을 못 읽으면 알리고 구멍을 만들지 않음, 읽히면 그 수만큼', () => {
    const on = 'MCALL CYCLE81(-10, 0, 2, , 12)\n';
    sameAsWithout('HOLES1', head + on + 'HOLES1(0, 0, 0, 10, 10, ABC)\nMCALL' + tail, head + on + 'MCALL' + tail, 'ABC');
    sameAsWithout('HOLES1 간격', head + on + 'HOLES1(0, 0, 0, 10, 2*, 3)\nMCALL' + tail, head + on + 'MCALL' + tail, '읽을 수 없는 블록');
    sameAsWithout('HOLES2', head + on + 'HOLES2(0, 0, 20, 0, 45, ABC)\nMCALL' + tail, head + on + 'MCALL' + tail, 'ABC');
    // 대조: 개수가 읽히면 그 수만큼 구멍(tests/siemens-depth.test.ts 38줄과 같은 줄)
    const ok = run(head + on + 'HOLES1(0, 0, 0, 10, 10, 3)\nMCALL' + tail);
    expect(holes(ok)).toEqual([
      [-2, 12],
      [-2, 12],
      [-2, 12],
    ]);
    expect(warns(ok).filter((w) => w.includes('읽을 수 없는 블록'))).toEqual([]);
  });

  it('MCALL 사이클 인자를 못 읽으면 알리고 뒤 자리에서 드릴하지 않음', () => {
    sameAsWithout('MCALL', head + 'MCALL CYCLE81(10, 0, 2, ABC)\nX10 Y10\nMCALL' + tail, head + 'X10 Y10\nMCALL' + tail, 'ABC');
  });

  it('빈 자리(생략)는 기본값 — 알림 없이 그림', () => {
    const p = run(head + 'CYCLE81(10, 0, 2, , 12)' + tail);
    expect(holes(p)).toEqual([[2, -12]]);
    expect(warns(p)).toEqual([]);
  });
});
