import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';

// 464차: Fanuc 계열 G10 L13(공구 반지름 마모)만 있고 L12(형상)가 없는 번호로 반지름을 찾으면 형상을 0으로 보고 마모 값만으로
// 반지름을 정한다 — 그 값(그림)은 그대로 두고, 형상 없이 마모 값만으로 봤다는 알림 하나를 낸다. 반경 보정 자리(G41/G42)와
// toolRadiusFor를 쓰는 원형 포켓(G12/G13 D)이 같은 알림을 쓰고, 같은 줄·같은 번호면 한 번만.

type Prog = ReturnType<typeof parseGcode>;
const fanuc = (text: string): Prog => parseGcode(text, { dialect: 'fanuc', initialPosition: [0, 0, 0] });
const plain = (text: string): Prog => parseGcode(text, { initialPosition: [0, 0, 0] });
/** 「마모 값만으로」 알림(warningItems — 줄 번호 앞머리 없는 글) */
const wearOnly = (p: Prog) => (p.warningItems ?? []).filter((w) => w.text.includes('마모 값(L13)만으로'));
/** 시작점과 이동 끝점 가운데 가장 큰 X — 중심 (0,0) 원형 포켓의 바깥 원 반지름(포켓 반지름 - 공구 반지름) */
const maxX = (p: Prog): number => {
  let m = -Infinity;
  for (let i = 0; i <= p.moves.count; i++) m = Math.max(m, p.moves.points[i * 3]!);
  return m;
};

describe('464차 G10 형상(L12) 없이 마모(L13)만 있는 공구 반지름', () => {
  it('마모만 있는 D로 G41·G42: 반지름은 마모 값 그대로(그림 그대로), 「형상 없이 마모 값만」 알림 하나', () => {
    for (const g of ['G41', 'G42']) {
      const p = fanuc(`G10 L13 P1 R0.1\n${g} D1 G1 X10 F100\nY10\nG40 X0`);
      expect(p.compRuns![0]!.radius).toBeCloseTo(0.1);
      expect(p.compRuns![0]!.source).toBe('G10 D1 반지름');
      const w = wearOnly(p);
      expect(w).toHaveLength(1);
      expect(w[0]!.text).toContain('D1');
      expect([w[0]!.line, w[0]!.count]).toEqual([1, 1]);
    }
  });

  it('대조: 형상만·형상+마모·둘 다 없음은 이 알림 0(반지름 4·4.1·모름 = NaN)', () => {
    const geo = fanuc(`G10 L12 P1 R4.\nG41 D1 G1 X10 F100\nY10\nG40 X0`);
    expect(geo.compRuns![0]!.radius).toBeCloseTo(4);
    expect(wearOnly(geo)).toEqual([]);
    const both = fanuc(`G10 L12 P1 R4.\nG10 L13 P1 R0.1\nG41 D1 G1 X10 F100\nY10\nG40 X0`);
    expect(both.compRuns![0]!.radius).toBeCloseTo(4.1);
    expect(wearOnly(both)).toEqual([]);
    const none = fanuc(`G41 D1 G1 X10 F100\nY10\nG40 X0`);
    // 둘 다 없으면 보정 구간 반지름은 NaN(모름 — 경로 계산 쪽이 따로 알림)
    expect(none.compRuns![0]!.radius).toBeNaN();
    expect(wearOnly(none)).toEqual([]);
  });

  it('같은 D를 다른 줄에서 다시 걸면 한 알림에 줄만 더하고, 다른 D는 따로', () => {
    const p = fanuc(`G10 L13 P1 R0.1\nG10 L13 P2 R0.2\nG41 D1 G1 X10 F100\nY10 D2\nX0 D1\nG40 Y0`);
    const w = wearOnly(p);
    expect(w.map((x) => [x.text.includes('D1') ? 1 : 2, x.lines])).toEqual([
      [1, [2, 4]],
      [2, [3]],
    ]);
  });

  it('toolRadiusFor 쪽 — 원형 포켓 G13 D: 마모만이면 원 반지름 I - 마모(그림 그대로)·알림 하나, 형상만이면 알림 0', () => {
    const w = plain(`G10 L13 P2 R0.1\nG0 X0 Y0 Z1\nG13 I10 Z-2 D2 F100`);
    expect(maxX(w)).toBeCloseTo(9.9);
    const ww = wearOnly(w);
    expect(ww).toHaveLength(1);
    expect(ww[0]!.text).toContain('D2');
    expect([ww[0]!.line, ww[0]!.count]).toEqual([2, 1]);
    const g = plain(`G10 L12 P2 R2.\nG0 X0 Y0 Z1\nG13 I10 Z-2 D2 F100`);
    expect(maxX(g)).toBeCloseTo(8);
    expect(wearOnly(g)).toEqual([]);
  });

  it('같은 줄에서 보정(G41 D2)과 원형 포켓(G13 D2)이 함께 마모만 D를 봐도 알림은 한 번', () => {
    const p = plain(`G10 L13 P2 R0.1\nG0 X0 Y0 Z1\nG41 G13 I10 Z-2 D2 F100\nG40`);
    const w = wearOnly(p);
    expect(w).toHaveLength(1);
    expect([w[0]!.line, w[0]!.count, w[0]!.lines]).toEqual([2, 1, [2]]);
  });

  it('셈만 — 두 자리 차례: 기본 해석기에서는 지금 공구 주석 지름이 있어도 보정·원형 포켓 모두 D의 G10을 먼저 씀', () => {
    // 고치지 않음 — 지금 값을 굳힘: 보정 반지름 4(G10 D1 — 주석 지름 10은 G10이 없을 때만), 포켓 공구 반지름 4(G10 L12 → 원 6).
    // 보정 자리가 G10보다 먼저 보는 프로그램 반지름(programRadius)은 기본 해석기에서 늘 없음 — 덮어쓰는 방언에서만 두 길이 갈릴 수 있음
    const head = `(T1 D=10.)\nT1 M6\nG10 L12 P1 R4.\nG0 X0 Y0 Z1\n`;
    const comp = plain(`${head}G41 D1 G1 X10 F100\nY10\nG40 X0`);
    expect([comp.compRuns![0]!.radius, comp.compRuns![0]!.source]).toEqual([4, 'G10 D1 반지름']);
    const pocket = plain(`${head}G13 I10 Z-2 D1 F100`);
    expect(maxX(pocket)).toBeCloseTo(6);
  });
});
