import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { moveEnd, type NcProgram } from '../src/model';

// 462차: Fanuc 꼴 매크로 GOTO의 이동 번호가 빈 변수(값 없는 #변수)면 0으로 바꾸지 않는다.
// 고치기 전에는 번호를 `ex.unary() ?? 0`으로 읽어 빈 값이 0이 되었다 — 프로그램에 N0이 없으면
// 「GOTO 0: N0 블록이 없음 — 멈춤」(쓰지 않은 번호를 말함), N0이 있으면 알림 없이 N0으로 뛰었다(그림 틀림).
// 이제 「GOTO: 이동할 블록 번호가 빈 값 — 멈춤」으로 알리고, 없는 번호로 멈추는 길과 같이 멈춘다.
// IF가 거짓이면 번호를 쓰지 않으므로 빈 번호여도 지금처럼 뛰지 않고 알리지 않는다(헛알림을 내지 않음).
const VACANT = 'GOTO: 이동할 블록 번호가 빈 값 — 멈춤';
const run = (text: string): NcProgram => parseGcode(text, { initialPosition: [0, 0, 0], dialect: 'fanuc' });
const xs = (p: NcProgram): number[] => {
  const out: number[] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(Math.round(moveEnd(p.moves, i)[0] * 1000) / 1000);
  return out;
};
/** 빈 번호 알림 수 */
const vacant = (p: NcProgram): number => p.warnings.filter((w) => w.includes(VACANT)).length;
/** 쓰지 않은 번호 0·N0을 말하는 알림이 있는지 */
const saysZero = (p: NcProgram): boolean => p.warnings.some((w) => /GOTO 0|\bN0\b/.test(w));
/** N0이 맨 앞에 있고, 두 번째로 지나가면 N20으로 빠지는 틀(N0으로 뛰면 X5가 한 번 더 그려짐) */
const withN0 = (gotoLine: string): string => `N0 G0 X5\n#3=#3+1\nIF[#3GT1]GOTO20\nG0 X6\n${gotoLine}\nN20 G0 X7\n`;

describe('462차 매크로 GOTO 번호가 빈 값', () => {
  it('① 빈 변수 번호(맨 GOTO) — N0이 없으면 0을 말하지 않고 빈 값으로 알리고 멈춤', () => {
    for (const text of ['G0 X1\nGOTO#1\nG0 X2\nN10 G0 X3\n', '#1=#0\nG0 X1\nGOTO#1\nG0 X2\nN10 G0 X3\n']) {
      const p = run(text);
      expect(xs(p), text).toEqual([1]);
      expect(vacant(p), text).toBe(1);
      expect(saysZero(p), text).toBe(false);
    }
  });

  it('① 빈 변수 번호(IF 참) — N0이 없으면 0을 말하지 않고 빈 값으로 알리고 멈춤', () => {
    const p = run('G0 X1\nIF[2GT1]GOTO#1\nG0 X2\nN10 G0 X3\n');
    expect(xs(p)).toEqual([1]);
    expect(vacant(p)).toBe(1);
    expect(saysZero(p)).toBe(false);
  });

  it('① 빈 변수 번호 — N0이 있어도 알림 없이 N0으로 뛰지 않고 알리고 멈춤', () => {
    for (const line of ['GOTO#1', 'IF[2GT1]GOTO#1']) {
      const p = run(withN0(line));
      expect(xs(p), line).toEqual([5, 6]);
      expect(vacant(p), line).toBe(1);
    }
  });

  it('② 번호 없는 GOTO — 0으로 읽어 N0으로 뛰거나 쓰지 않은 N0을 말하지 않음', () => {
    for (const line of ['GOTO', 'IF[2GT1]GOTO']) {
      const p = run(withN0(line));
      expect(xs(p), line).not.toEqual([5, 6, 5, 7]);
      expect(saysZero(p), line).toBe(false);
    }
    // IF 꼴은 매크로 길로 읽히므로 번호가 없으면 어떤 알림이든 하나는 남아야 한다
    expect(run(withN0('IF[2GT1]GOTO')).warnings.length).toBeGreaterThan(0);
  });

  it('③ 대조 — 읽히는 번호는 N0이 있든 없든 그 블록으로 뛰고 빈 값 알림 없음', () => {
    for (const [text, want] of [
      ['G0 X1\nGOTO10\nG0 X2\nN10 G0 X3\n', [1, 3]],
      ['#1=10\nG0 X1\nGOTO#1\nG0 X2\nN10 G0 X3\n', [1, 3]],
      ['N0 G0 X5\nG0 X1\nGOTO10\nG0 X2\nN10 G0 X3\n', [5, 1, 3]],
      ['N0 G0 X5\n#1=10\nG0 X1\nIF[2GT1]GOTO#1\nG0 X2\nN10 G0 X3\n', [5, 1, 3]],
    ] as const) {
      const p = run(text);
      expect(xs(p), text).toEqual(want);
      expect(vacant(p), text).toBe(0);
      expect(saysZero(p), text).toBe(false);
    }
    // 글자 그대로 쓴 GOTO0은 빈 값이 아니라 번호 0 — N0이 없으면 지금 알림 그대로
    const zero = run('G0 X1\nGOTO0\nG0 X2\n');
    expect(xs(zero)).toEqual([1]);
    expect(zero.warnings.some((w) => w.includes('GOTO 0: N0 블록이 없음 — 멈춤'))).toBe(true);
    expect(vacant(zero)).toBe(0);
  });

  it('③ 대조 — IF가 거짓이면 빈 번호여도 뛰지 않고 알림 없음(N0 있음·없음)', () => {
    for (const [text, want] of [
      ['G0 X1\nIF[1GT2]GOTO#1\nG0 X2\nN10 G0 X3\n', [1, 2, 3]],
      ['N0 G0 X5\nIF[1GT2]GOTO#1\nG0 X6\n', [5, 6]],
    ] as const) {
      const p = run(text);
      expect(xs(p), text).toEqual(want);
      expect(vacant(p), text).toBe(0);
      expect(saysZero(p), text).toBe(false);
    }
  });
});
