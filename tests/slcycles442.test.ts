// README 남은 일 「Siemens」 줄(375차 후보 표의 남은 것 — 442차 셈): sl 새 사이클(CYCLE92 자르기·CYCLE801·802 점 패턴·
// CYCLE930·940·951·952·99·61~64·70·73~75·78·79·899)은 04.00판 사이클 설명서에 절이 없어 그리지 않는다. 그리지 않는 대신
// 사이클 이름을 품은 알림이 나와야 한다(말없이 빠지면 사용자는 가공이 빠진 줄 모른다). 바로 부르기와 MCALL 모달 부르기를 함께 센다.
// 442차 셈(앱 코드는 바꾸지 않음): MCALL 모달은 세 자리 CYCLE8xx(801·802·899)도 드릴 모달로 받고(src/siemens.ts
// `/^CYCLE8\d+$|^CYCLE840$/`), 자리를 옮길 때마다 드릴 사이클 그리기를 불러 알림 없이 이동을 더 그린다 — README 남은 일에 적은 다음 후보.
// 569차: CYCLE801(격자·틀)은 그린다(tests/siemens.test.ts) — 열아홉에서 빼 열여덟.
// 그 셋은 아래 「남은 셋」 시험이 지금 상태를 세어 두고(고치면 그 기대를 []로), 나머지 열여섯은 가드로 굳힌다.
import { describe, expect, it } from 'vitest';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';
import type { NcProgram } from '../src/model';

const run = (text: string): NcProgram => parseSiemens(makeSource(text), { initialPosition: [0, 0, 50], toolTable: { 1: { diameter: 6 } } });
const head = 'G71 G17 G90 T1 D1 S1000 M3 F100\nG0 X0 Y0 Z50\n';
const SL = ['CYCLE92', 'CYCLE802', 'CYCLE930', 'CYCLE940', 'CYCLE951', 'CYCLE952', 'CYCLE99', 'CYCLE61', 'CYCLE62', 'CYCLE63', 'CYCLE64', 'CYCLE70', 'CYCLE73', 'CYCLE74', 'CYCLE75', 'CYCLE78', 'CYCLE79', 'CYCLE899'];
/** 442차 셈의 남은 셋: MCALL 모달이 드릴 사이클로 받는 세 자리 CYCLE8xx */
const GAP = ['CYCLE802', 'CYCLE899'];
const named = (p: NcProgram, name: string): boolean => p.warnings.some((w) => new RegExp(`\\b${name}\\b`).test(w));
const direct = (n: string): NcProgram => run(head + `${n}(10, 0, 2, -5)\nM30`);
const modal = (n: string): NcProgram => run(head + `MCALL ${n}(10, 0, 2, -5)\nX10 Y10\nX20\nMCALL\nM30`);
const silentModal = (): string[] => SL.filter((n) => !named(modal(n), n));
const drawnModal = (): string[] => {
  const base = run(head + 'X10 Y10\nX20\nM30').moves.count;
  return SL.filter((n) => modal(n).moves.count !== base);
};

describe('sl 새 사이클 — 그리지 않는 대신 알림(442차 셈)', () => {
  it('README 줄의 열아홉에서 569차에 그린 CYCLE801을 뺀 열여덟', () => {
    expect(SL).toHaveLength(18);
  });

  it('바로 부르면 모두 사이클 이름을 품은 알림 — 말없이 빠지는 사이클 0', () => {
    expect(SL.filter((n) => !named(direct(n), n))).toEqual([]);
  });

  it('바로 부른 줄은 공구를 움직이지 않는다(그리지 않음)', () => {
    const base = run(head + 'M30').moves.count;
    expect(SL.filter((n) => direct(n).moves.count !== base)).toEqual([]);
  });

  it('MCALL 모달로 불러도 남은 셋 밖 열여섯은 사이클 이름을 품은 알림이고 자리 옮김 말고 더 그리지 않는다', () => {
    expect(silentModal().filter((n) => !GAP.includes(n))).toEqual([]);
    expect(drawnModal().filter((n) => !GAP.includes(n))).toEqual([]);
  });

  it('남은 셋(442차 셈 → 443차 고침 — tests/mcall443.test.ts): MCALL CYCLE801·CYCLE802·CYCLE899도 알림을 내고 더 그리지 않는다', () => {
    // 443차: MCALL 모달 이름을 sCycle의 G 번호 표(CYCLE81~89·CYCLE840)로 좁혀 셋도 「MCALL …(…)은 지원하지 않음」 알림 길로 감 — 기대 GAP → []
    expect(silentModal()).toEqual([]);
    expect(drawnModal()).toEqual([]);
  });
});
