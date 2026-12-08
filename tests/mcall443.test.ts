// 443차: Siemens MCALL 모달 부르기는 sCycle이 그리는 드릴 사이클(sCycle 안 G 번호 표 — CYCLE81~89·CYCLE840)만 모달로 받는다.
// 전에는 `/^CYCLE8\d+$|^CYCLE840$/`가 세 자리 CYCLE8xx(sl 새 사이클 CYCLE801·802·899, 기울인 평면 CYCLE800, 고속 설정 CYCLE832)도
// 드릴 모달로 받아, 자리를 옮길 때마다 드릴 사이클 이동을 알림 없이 더 그렸다(442차 셈 — tests/slcycles442.test.ts 「남은 셋」).
// 이제 그 밖 이름은 이미 있는 「MCALL 이름(…)은 지원하지 않음」 알림 길로 가고 모달을 지운다.
import { describe, expect, it } from 'vitest';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';
import type { NcProgram } from '../src/model';

const run = (text: string): NcProgram => parseSiemens(makeSource(text), { initialPosition: [0, 0, 50], toolTable: { 1: { diameter: 6 } } });
const head = 'G71 G17 G90 T1 D1 S1000 M3 F100\nG0 X0 Y0 Z50\n';
const modal = (n: string): NcProgram => run(head + `MCALL ${n}(10, 0, 2, -5)\nX10 Y10\nX20\nMCALL\nM30`);
const base = (): number => run(head + 'X10 Y10\nX20\nM30').moves.count;
const mcallWarned = (p: NcProgram, n: string): boolean => p.warnings.some((w) => w.includes(`MCALL ${n}(`) && w.includes('지원하지 않음'));
/** 세 자리 CYCLE8xx — sCycle의 G 번호 표 밖 */
const WIDE = ['CYCLE800', 'CYCLE801', 'CYCLE802', 'CYCLE832', 'CYCLE899'];
/** sCycle이 그리는 드릴 사이클(G 번호 표의 열 이름) */
const DRILL = ['CYCLE81', 'CYCLE82', 'CYCLE83', 'CYCLE84', 'CYCLE840', 'CYCLE85', 'CYCLE86', 'CYCLE87', 'CYCLE88', 'CYCLE89'];

describe('MCALL 모달 — sCycle이 그리는 드릴 사이클만 받음(443차)', () => {
  it('세 자리 CYCLE8xx 모달은 사이클 이름을 품은 「MCALL … 지원하지 않음」 알림을 낸다', () => {
    expect(WIDE.filter((n) => !mcallWarned(modal(n), n))).toEqual([]);
  });

  it('세 자리 CYCLE8xx 모달은 자리 옮김 말고 더 그리지 않는다', () => {
    const b = base();
    expect(WIDE.filter((n) => modal(n).moves.count !== b)).toEqual([]);
  });

  it('HOLES1 점 패턴 앞의 세 자리 MCALL도 점마다 드릴을 그리지 않는다', () => {
    const holes = 'HOLES1(0, 0, 0, 10, 10, 3)\n';
    const plain = run(head + holes + 'M30').moves.count;
    expect(WIDE.filter((n) => run(head + `MCALL ${n}(10, 0, 2, -5)\n` + holes + 'MCALL\nM30').moves.count !== plain)).toEqual([]);
  });

  it('가드: CYCLE81~89·CYCLE840 모달은 그대로 자리마다 드릴을 그리고 「MCALL … 지원하지 않음」 알림이 없다', () => {
    const b = base();
    expect(DRILL.filter((n) => modal(n).moves.count <= b)).toEqual([]);
    expect(DRILL.filter((n) => mcallWarned(modal(n), n))).toEqual([]);
  });
});
