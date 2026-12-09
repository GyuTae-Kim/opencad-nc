// 468차: Siemens 앞 MCALL 모달 사이클이 켜진 채 새 `MCALL 이름(…)` 줄의 인자를 읽지 못하면(모르는 변수·끊긴 식·짝 없는 괄호)
// 전에는 sMcall이 인자를 읽다 던져 모달을 바꾸지 않고 빠져나가 앞 사이클이 그대로 남았다 — 뒤 자리마다 앞 사이클(깊이)로 구멍을 그림.
// 이제 새 MCALL 줄은 앞 모달을 대신하려던 것이므로 인자를 못 읽으면 모달을 끈다(모르는 이름 갈래 「MCALL 이름(…)은 지원하지 않음」과 같은 뜻).
// 알림은 이미 있는 「읽을 수 없는 블록 — …」 그대로(새 원문 0).
import { describe, expect, it } from 'vitest';
import { parseSiemens } from '../src/siemens';
import { FLAG_CYCLE, moveEnd, type NcProgram } from '../src/model';
import { makeSource } from '../src/text';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (text: string): NcProgram => parseSiemens(makeSource(text), { initialPosition: [0, 0, 50], toolTable: { 1: { diameter: 10 } } });
const head = 'G71 G17 G90 T1 D1 S1000 M3 F100\nG0 X0 Y0 Z50\n';
const tail = '\nG1 X7 Y3 Z40';
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
/** 구멍마다 [x, 바닥 z] */
const holeXs = (p: NcProgram): number[][] => Array.from({ length: p.holes.count }, (_, h) => [r3(p.holes.top[h * 3]!), r3(p.holes.bottom[h * 3 + 2]!)]);
const cycleMoves = (p: NcProgram): number => {
  let n = 0;
  for (let i = 0; i < p.moves.count; i++) if (p.moves.flags[i]! & FLAG_CYCLE) n++;
  return n;
};
const last = (p: NcProgram): number[] => moveEnd(p.moves, p.moves.count - 1).map(r3);

const ON = 'MCALL CYCLE81(10, 0, 2, -5)\nX10 Y10\n';
const AFTER = 'X20 Y10\nX30 Y10\nMCALL' + tail;
/** [못 읽는 새 MCALL 줄, 알림에 보일 조각] */
const BAD: [string, string][] = [
  ['MCALL CYCLE82(10, 0, 2, ABC, , 1)', 'ABC'],
  ['MCALL CYCLE82(10, 0, 2, 2*, , 1)', '읽을 수 없는 블록'],
  ['MCALL CYCLE82(10, 0, 2, (, , 1)', '읽을 수 없는 블록'],
];

describe('앞 MCALL 뒤 새 MCALL 인자를 못 읽으면 모달을 끔(468차)', () => {
  it('① 세 꼴 모두 빈 MCALL(끔)과 같은 그림이고 알림은 「읽을 수 없는 블록」 하나 더', () => {
    for (const [bad, token] of BAD) {
      const p = run(head + ON + bad + '\n' + AFTER);
      const q = run(head + ON + 'MCALL\n' + AFTER);
      expect(holeXs(p), bad).toEqual(holeXs(q));
      expect(p.moves.count, bad).toBe(q.moves.count);
      expect(cycleMoves(p), bad).toBe(cycleMoves(q));
      expect(last(p), bad).toEqual([7, 3, 40]);
      const extra = warns(p).filter((w) => !warns(q).includes(w));
      expect(extra, bad).toHaveLength(1);
      expect(extra[0], bad).toContain('읽을 수 없는 블록');
      expect(extra[0], bad).toContain(token);
    }
  });

  it('① 뒤 자리(X20·X30)에 앞 사이클 깊이(-5)로 구멍을 그리지 않음 — 앞 MCALL 자리(X10) 구멍만', () => {
    for (const [bad] of BAD) expect(holeXs(run(head + ON + bad + '\n' + AFTER)), bad).toEqual([[10, -5]]);
  });

  it('② 대조: 앞 MCALL 없이 새 MCALL 인자를 못 읽으면 뒤 자리 구멍 0', () => {
    for (const [bad, token] of BAD) {
      const p = run(head + 'X10 Y10\n' + bad + '\n' + AFTER);
      expect(holeXs(p), bad).toEqual([]);
      expect(warns(p).filter((w) => w.includes('읽을 수 없는 블록') && w.includes(token)), bad).toHaveLength(1);
    }
  });

  it('③ 대조: 빈 MCALL은 끄고 새 알림 0, 모르는 이름 MCALL CYCLE801(…)은 끄고 「지원하지 않음」 알림', () => {
    const off = run(head + ON + 'MCALL\n' + AFTER);
    expect(holeXs(off)).toEqual([[10, -5]]);
    expect(warns(off).filter((w) => w.includes('MCALL') || w.includes('읽을 수 없는 블록'))).toEqual([]);
    const wide = run(head + ON + 'MCALL CYCLE801(10, 0, 2, -8)\n' + AFTER);
    expect(holeXs(wide)).toEqual([[10, -5]]);
    expect(warns(wide).filter((w) => w.includes('MCALL CYCLE801(') && w.includes('지원하지 않음'))).toHaveLength(1);
  });

  it('④ 대조: 못 읽은 MCALL 뒤 다시 바른 MCALL CYCLE83(…)이면 그 뒤 자리는 새 사이클 깊이(-12)로', () => {
    for (const [bad] of BAD) {
      const p = run(head + ON + bad + '\nX20 Y10\nMCALL CYCLE83(10, 0, 2, -12, , -4, , 2)\nX30 Y10\nX40 Y10\nMCALL' + tail);
      expect(holeXs(p), bad).toEqual([[10, -5], [30, -12], [40, -12]]);
    }
  });
});
