// NC 477차 — LinuxCNC G5.2 … G5.3 뒤 이동 꼴(G0·G1 등) 없이 좌표만 온 블록의 대신 그리기 알림
// 「G5.3 뒤에 이동 꼴(G0·G1 등) 없이 좌표가 옴 — 이송 직선으로 그림」은 끝점을 셈하기 전(블록 G를 고른 바로 뒤) 나가,
// 끝점이 넘쳐 그리지 않을 블록에서도 417차 원문 「좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음」과 함께 나왔다(틀린 글).
// 고침: 423차 lineNotes 길로 — 끝점을 안 뒤 그 직선이 한도 안일 때만(emitter `lineFits` — 421·423·474·475차와 같은 문턱).
// 이 알림은 warnOnce가 아니라 줄마다라, 넘친 블록 뒤 한도 안 블록에도 그대로 나온다(차례 대조).
// NC 낱말에는 지수 꼴이 없어 큰 수는 자릿수로 쓴다(1e16은 화면 좌표 한도 COORD_MAX 1e15 밖 — 날 값은 유한).
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import type { NcProgram } from '../src/model';

const E16 = '1' + '0'.repeat(16);
const SKIP = '좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음';
const NOTE = 'G5.3 뒤에 이동 꼴(G0·G1 등) 없이 좌표가 옴 — 이송 직선으로 그림';

/** 0번 줄 머리·1번 줄 시작 급속·2번 줄 G5.2·3번 줄 G5.3 — 넘긴 줄은 4번 줄부터 */
const run = (body: string[]): NcProgram =>
  parseGcode(`G21 G17 G90 G54\nG0 X0 Y0 Z0\nG5.2 L2 X10 Y0 F300\nG5.3\n${body.join('\n')}\nM2\n`, {
    dialect: 'linuxcnc',
    initialPosition: [0, 0, 0],
  });

/** 그 글 알림이 난 줄(0부터) */
const linesOf = (p: NcProgram, text: string): number[] =>
  (p.warningItems ?? []).filter((w) => w.text.includes(text)).flatMap((w) => w.lines);
const badText = (p: NcProgram): string[] => p.warnings.filter((w) => /NaN|Infinity/.test(w));

describe('G5.3 뒤 좌표만 온 블록 — 「이송 직선으로 그림」은 그 직선을 그릴 때만', () => {
  it.each([
    ['X 넘침', `X${E16} Y0`],
    ['Y 넘침', `Y${E16}`],
    ['Z 넘침', `Z-${E16}`],
    ['X·Y 함께 넘침', `X-${E16} Y${E16}`],
  ])('%s: 「그리지 않음」 하나만, 대신 그리기 알림 0', (_name, blk) => {
    const p = run([blk]);
    expect(linesOf(p, SKIP)).toEqual([4]);
    expect(linesOf(p, NOTE)).toEqual([]);
    expect(badText(p)).toEqual([]);
  });

  it('대조 — 한도 안 좌표만 블록은 알림 그대로(그 줄에 하나), 「그리지 않음」 0', () => {
    const p = run(['X10 Y5']);
    expect(linesOf(p, NOTE)).toEqual([4]);
    expect(linesOf(p, SKIP)).toEqual([]);
    expect(badText(p)).toEqual([]);
  });

  it.each([
    ['좌표 없는 블록(F만)', 'F200'],
    ['G1이 든 블록', 'G1 X10 Y5'],
    ['G0이 든 블록', 'G0 X10 Y5'],
  ])('대조 — %s은 알림 0(전과 같음)', (_name, blk) => {
    const p = run([blk]);
    expect(linesOf(p, NOTE)).toEqual([]);
    expect(linesOf(p, SKIP)).toEqual([]);
  });

  it.each([
    ['넘침 → 한도 안', [`X${E16} Y0`, 'X10 Y5'], [5], [4]],
    ['한도 안 → 넘침 → 한도 안', ['X10 Y5', `Y${E16}`, 'X20 Y5'], [4, 6], [5]],
  ])('차례 — %s: 알림은 한도 안 줄마다, 넘친 줄에는 「그리지 않음」만', (_name, body, noteLines, skipLines) => {
    const p = run(body as string[]);
    expect(linesOf(p, NOTE)).toEqual(noteLines);
    expect(linesOf(p, SKIP)).toEqual(skipLines);
    expect(badText(p)).toEqual([]);
  });
});
