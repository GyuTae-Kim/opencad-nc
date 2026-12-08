// 445차: Siemens 사이클 바로 부름도 sCycle이 그리는 드릴 사이클(sCycle 안 G 번호 표 — CYCLE81~89·CYCLE840)만 sCycle로 보낸다.
// 전에는 바로 부름 거르개 `/^CYCLE8\d$|^CYCLE840$/`가 표에 없는 CYCLE80도 받아, sCycle이 `code[name] ?? 810`으로
// 알림 없이 CYCLE81 드릴 이동을 그렸다(443차가 MCALL 거르개만 표와 같게 좁히고 남긴 일).
// 이제 CYCLE80은 이미 있는 「Siemens 사이클 …은(는) 지원하지 않음(그리지 않음)」 알림 길로 간다.
import { describe, expect, it } from 'vitest';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';
import type { NcProgram } from '../src/model';

const run = (text: string): NcProgram => parseSiemens(makeSource(text), { initialPosition: [0, 0, 50], toolTable: { 1: { diameter: 6 } } });
const head = 'G71 G17 G90 T1 D1 S1000 M3 F100\nG0 X0 Y0 Z50\n';
const args = '(10, 0, 2, -5)';
const warned = (p: NcProgram, n: string): boolean => p.warnings.some((w) => w.includes(`Siemens 사이클 ${n}은(는) 지원하지 않음`));
/** sCycle이 그리는 드릴 사이클(G 번호 표의 열 이름) */
const DRILL = ['CYCLE81', 'CYCLE82', 'CYCLE83', 'CYCLE84', 'CYCLE840', 'CYCLE85', 'CYCLE86', 'CYCLE87', 'CYCLE88', 'CYCLE89'];

describe('사이클 바로 부름 — sCycle이 그리는 드릴 사이클만 그림(445차)', () => {
  it('CYCLE80 바로 부름은 「Siemens 사이클 CYCLE80은(는) 지원하지 않음」 알림을 낸다(따로 쓴 줄·자리 옮김과 같은 줄)', () => {
    const alone = run(head + `X10 Y10\nCYCLE80${args}\nM30`);
    const same = run(head + `X10 Y10\nX20 CYCLE80${args}\nM30`);
    expect([warned(alone, 'CYCLE80'), warned(same, 'CYCLE80')]).toEqual([true, true]);
  });

  it('CYCLE80 바로 부름은 자리 옮김 말고 더 그리지 않는다', () => {
    const alone = run(head + `X10 Y10\nCYCLE80${args}\nM30`).moves.count;
    const same = run(head + `X10 Y10\nX20 CYCLE80${args}\nM30`).moves.count;
    expect([alone, same]).toEqual([run(head + 'X10 Y10\nM30').moves.count, run(head + 'X10 Y10\nX20\nM30').moves.count]);
  });

  it('가드: CYCLE81~89·CYCLE840 바로 부름은 그대로 드릴을 그리고 「지원하지 않음」 알림이 없다', () => {
    const b = run(head + 'X10 Y10\nM30').moves.count;
    const drawn = DRILL.map((n) => run(head + `X10 Y10\n${n}${args}\nM30`));
    expect(DRILL.filter((_, i) => drawn[i]!.moves.count <= b)).toEqual([]);
    expect(DRILL.filter((n, i) => warned(drawn[i]!, n))).toEqual([]);
  });
});
