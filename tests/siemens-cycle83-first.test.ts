// Siemens CYCLE83 첫 드릴 깊이 FDEP·FDPR(42차): SINUMERIK 840D sl 사이클 프로그래밍 설명서(6FC5398-3BP20-0BA0, 2006-11)
// 2.1.5절 CYCLE83(52쪽) — "첫 드릴 깊이는 두 매개변수 가운데 하나로 준다. FDPR은 사이클에서 DPR과 같은 구실을 한다",
// 5.3절 사이클 알림(364쪽) — CYCLE83이 "1. drilling depth: according to the value for the relative depth"를 띄운다(DP·DPR의
// "Depth: according to the value for the relative depth"와 같은 꼴). 그래서 둘 다 있으면 상대 값 FDPR로 그리고, FDEP와 다르면 알린다.
// 빠진 매개변수는 0(1.2절 17쪽)이라 FDPR = 0은 적지 않은 것과 같다(FDEP)
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseSiemens } from '../src/siemens';
import { moveEnd, type NcProgram } from '../src/model';
import { makeSource } from '../src/text';
import { languages, translate } from '../site/i18n.mjs';

const r6 = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;
const run = (text: string): NcProgram => parseSiemens(makeSource(text), { initialPosition: [0, 0, 50], toolTable: { 1: { diameter: 6 } } });
const head = 'G71 G17 G90 T1 D1 S1000 M3 F100\nG0 X0 Y0 Z50\n';
const path = (p: NcProgram): number[][] => Array.from({ length: p.moves.count }, (_, i) => [p.moves.kind[i]!, ...moveEnd(p.moves, i).map(r6), p.moves.feed[i]!]);
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
/** 공구 축(Z) 이송 끝점 가운데 가장 높은 첫 바닥: 첫 쪼기 바닥 */
const firstPeck = (p: NcProgram): number => {
  let prev = Infinity;
  for (let i = 0; i < p.moves.count; i++) {
    const z = moveEnd(p.moves, i)[2]!;
    if (z > prev && prev < 0) return r6(prev);
    prev = z;
  }
  return r6(prev);
};
const call = (fdep: string, fdpr: string, rtp = '10', rfp = '0'): string => `CYCLE83(${rtp}, ${rfp}, 2, -30, , ${fdep}, ${fdpr}, 2, 0, 0, 1, 1)`;
const MSG = 'CYCLE83: FDEP와 FDPR이 달라 FDPR 첫 깊이로 그림';

describe('CYCLE83 첫 드릴 깊이 FDEP·FDPR', () => {
  it('하나만 주면 그대로(41차와 같음): FDEP -5는 첫 쪼기 바닥 -5, FDPR 12는 -12', () => {
    const a = run(head + call('-5', ''));
    expect(firstPeck(a)).toBe(-5);
    expect(warns(a)).toEqual([]);
    const b = run(head + call('', '12'));
    expect(firstPeck(b)).toBe(-12);
    expect(warns(b)).toEqual([]);
  });

  it('둘 다 다르면 FDPR(상대 값)로 그리고 알린다 — 전에는 FDEP', () => {
    const both = run(head + call('-5', '12'));
    expect(path(both)).toEqual(path(run(head + call('', '12'))));
    expect(firstPeck(both)).toBe(-12);
    expect(warns(both)).toEqual([MSG]);
  });

  it('둘 다 같으면 알리지 않고 경로도 FDEP만 준 것과 같다', () => {
    const same = run(head + call('-12', '12'));
    expect(path(same)).toEqual(path(run(head + call('-12', ''))));
    expect(warns(same)).toEqual([]);
  });

  it('FDPR = 0은 적지 않은 것(빠진 매개변수 = 0)이라 FDEP', () => {
    const zero = run(head + call('-5', '0'));
    expect(path(zero)).toEqual(path(run(head + call('-5', ''))));
    expect(warns(zero)).toEqual([]);
  });

  it('후퇴 면이 기준면보다 낮으면(위로 뚫음) 같은 규칙: FDEP와 FDPR이 같으면(기준면에서 후퇴 면 반대쪽) 알리지 않는다', () => {
    // 경고는 하나만 준 것과 견준다(위로 뚫는 사이클은 43차부터 급속 안전 검사에서 빠진다 — tests/siemens-plane-alarm.test.ts)
    const up = (fdep: string, fdpr: string) => `CYCLE83(-10, 0, 2, 30, , ${fdep}, ${fdpr}, 2, 0, 0, 1, 1)`;
    const fdepOnly = run(head + up('8', ''));
    const same = run(head + up('8', '8'));
    expect(warns(same)).toEqual(warns(fdepOnly));
    expect(warns(same)).not.toContain(MSG);
    expect(path(same)).toEqual(path(fdepOnly));
    const fdprOnly = run(head + up('', '8'));
    const diff = run(head + up('5', '8'));
    expect(path(diff)).toEqual(path(fdprOnly));
    expect(warns(diff).filter((w) => w !== MSG)).toEqual(warns(fdprOnly));
    expect(warns(diff).filter((w) => w === MSG)).toHaveLength(1);
    expect(path(diff)).not.toEqual(path(run(head + up('5', ''))));
  });

  it('MCALL·HOLES는 자리마다 같은 경고 하나로 묶이고, inch(G70)·DP·DPR 경고와 함께 나온다', () => {
    const m = run(head + `MCALL ${call('-5', '12')}\nHOLES1(0, 0, 0, 10, 10, 3)\nMCALL`);
    expect(m.warnings).toEqual([`4번 줄: ${MSG} (모두 3번)`]);
    // mm로 시작한 프로그램이 G70(inch)으로: 값마다 25.4배 — FDEP -0.2와 FDPR 0.5(12.7 mm)
    const inch = run(head + 'G70\nCYCLE83(0.4, 0, 0.1, -1, , -0.2, 0.5, 0.1, 0, 0, 1, 1)');
    expect(firstPeck(inch)).toBe(-12.7);
    expect(warns(inch)).toEqual([MSG]);
    const dp = run(head + 'CYCLE83(10, 0, 2, -20, 30, -5, 12, 2, 0, 0, 1, 1)');
    expect(warns(dp)).toEqual(['CYCLE83: DP와 DPR이 달라 DPR 깊이로 그림', MSG]);
  });
});

describe('번역', () => {
  it('새 경고 글은 네 언어 사전에 있다', () => {
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) expect(translate(MSG, code), code).not.toMatch(/[가-힣]/);
    expect(translate(MSG, 'en')).toBe('CYCLE83: FDEP and FDPR differ — first drilling depth drawn from FDPR');
  });
});

/** 이동 차례를 종류와 Z로(565차 손셈 견줌용) */
const down = (p: NcProgram): string => path(p).map(([k, , , z]) => `${'급절호드'[k!]}${z}`).join(' ');
const wait = (p: NcProgram): number => r6(p.stats.dwellTime);

describe('CYCLE83의 휴지·되돌림·감소량(565차 — 840D/840Di/810D 사이클 설명서 04.00판 57~63쪽)', () => {
  it('칩 빼기: DTB는 깊이마다, DTS는 물러난 자리마다, 마지막 두 절입은 똑같이 — 전에는 휴지 0초, 깊이 -8·-13·-16·-19·-20', () => {
    const p = run(head + 'CYCLE83(20, 0, 2, -20, , -8, , 3, 0.5, 1, 1, 1)');
    expect(down(p)).toBe('급2 드-8 급2 급-7.5 드-13 급2 급-12.5 드-16 급2 급-15.5 드-18 급2 급-17.5 드-20 급20');
    expect(wait(p)).toBe(6.5); // 0.5 × 5 + 1 × 4
    expect(wait(run(head + 'CYCLE83(20, 0, 2, -20, , -8, , 3, 0.5, 1, 1, 1, , , , 2)'))).toBe(8); // _DTD 2초가 마지막 DTB 대신
    expect(wait(run(head + 'CYCLE83(20, 0, 2, -20, , -8, , 3, -10, 0, 1, 1)'))).toBe(3); // 음수는 회전수: 10회전 ÷ 1000 × 60 × 5
  });

  it('칩 끊기: 1 mm(_VRT가 있으면 그만큼)를 이송으로 물러나고 DTS는 쓰지 않는다 — 전에는 0.5 mm 급속', () => {
    const p = run(head + 'CYCLE83(20, 0, 2, -20, , -8, , 3, 0.5, 1, 1, 0)');
    expect(down(p)).toBe('급2 드-8 절-7 드-13 절-12 드-16 절-15 드-18 절-17 드-20 급20');
    expect(wait(p)).toBe(2.5);
    expect(down(run(head + 'CYCLE83(20, 0, 2, -16, , -8, , 0, 0, 0, 1, 0, , , 0.3)'))).toBe('급2 드-8 절-7.7 드-16 급20');
  });

  it('첫 깊이만 FRF 배, 다시 들어가는 틈은 _DIS1, 음수 DAM은 앞 절입에 곱하는 계수(_MDEP보다 작아지지 않음)', () => {
    const p = run(head + 'CYCLE83(20, 0, 2, -20, , -8, , 0, 0, 0, 0.5, 1, , , , , 1.5)');
    expect(down(p)).toBe('급2 드-8 급2 급-6.5 드-16 급2 급-14.5 드-20 급20');
    expect(path(p).filter((m) => m[0] === 3).map((m) => m[4])).toEqual([50, 100, 100]);
    const f = run(head + 'CYCLE83(20, 0, 2, -20, , -8, , -0.5, 0, 0, 1, 1, , 3)');
    expect(path(f).filter((m) => m[0] === 3).map((m) => m[3])).toEqual([-8, -12, -15, -18, -20]);
  });

  it('CYCLE85·CYCLE86의 DTB도 바닥 휴지 — 전에는 0초. CYCLE87은 휴지가 없다', () => {
    expect(wait(run(head + 'CYCLE85(20, 0, 2, -10, , 0.5, 100, 300)'))).toBe(0.5);
    expect(wait(run(head + 'CYCLE86(20, 0, 2, -10, , 0.7, 3, -1, 0, 1, 0)'))).toBe(0.7);
    expect(wait(run(head + 'CYCLE87(20, 0, 2, -10, , 3)'))).toBe(0);
  });
});

describe('CYCLE86의 비키기와 LinuxCNC 쪼기 틈(566차)', () => {
  const at = (p: NcProgram): string => path(p).map((m) => `${'급절호드'[m[0]!]}${m[1]},${m[2]},${m[3]}`).join(' ');

  it('CYCLE86: 바닥 휴지 뒤 RPA·RPO·RPAP만큼 급속으로 비켜 올라간 뒤 구멍 자리로 — 전에는 구멍 가운데로 곧게', () => {
    expect(at(run(head + 'CYCLE86(20, 0, 2, -10, , 0.7, 3, -1, 0.5, 1, 0)'))).toBe('급0,0,2 드0,0,-10 급-1,0.5,-9 급-1,0.5,20 급0,0,20');
    // 프레임을 돌리면 비키는 쪽도, 값이 없으면 전과 같다. CYCLE87은 비키지 않는다
    expect(at(run(head + 'ROT RPL=90\nCYCLE86(20, 0, 2, -10, , 0, 3, -1, 0, 0, 0)'))).toContain('급0,-1,-10 급0,-1,20 급0,0,20');
    expect(at(run(head + 'CYCLE86(20, 0, 2, -10, , 0, 3)'))).toBe('급0,0,2 드0,0,-10 급0,0,20');
    expect(at(run(head + 'CYCLE87(20, 0, 2, -10, , 3)\nCYCLE86(20, 0, 2, -10, , 0, 3, -1)\nCYCLE81(20, 0, 2, -5)'))).toBe('급0,0,2 드0,0,-10 급0,0,20 급0,0,2 드0,0,-10 급-1,0,-10 급-1,0,20 급0,0,20 급0,0,2 드0,0,-5 급0,0,20');
  });

  it('LinuxCNC G83·G73의 틈은 0.254 mm(0.010 inch) — 전에는 0.5 mm. 다른 방언과 고른 값은 그대로', () => {
    const z = (dialect: string, unit: string, opts = {}): number[] => {
      const p = parseGcode(`${unit} G17 G90 G98\nS1000 M3\nG0 X0 Y0 Z1\nG83 Z-1 R0.1 Q0.6 F10\nG73 X1 Z-1 R0.1 Q0.6\nM2`, { dialect: dialect as 'iso', initialPosition: [0, 0, 1], ...opts });
      // 첫 바닥 -0.5 바로 위로 급속하는 자리(G83 다시 들어가기·G73 되돌리기)
      return path(p).filter((m) => m[0] === 0 && m[3]! < 0).map((m) => m[3]!);
    };
    expect(z('linuxcnc', 'G20')).toEqual([-0.49, -0.49]);
    expect(z('linuxcnc', 'G21')).toEqual([-0.246, -0.246]);
    expect(z('iso', 'G20')).toEqual([-0.48, -0.48]);
    expect(z('linuxcnc', 'G20', { peckClearance: 0.1 })).toEqual([-0.4, -0.4]);
  });
});
