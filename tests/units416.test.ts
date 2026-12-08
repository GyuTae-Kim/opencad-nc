// inch 프로그램의 화면 글·아주 작은 길이(416차 — 작업자가 고름: STEP 418차·SKP 428·429차에서 온 꼴).
// (가) 화면 글이 단위를 버리거나 mm로 읽히는 자리: 앱 정보·통계·측정 글은 모두 문서 단위 글(unitLabel·코어 단위 글)을 붙이고, 설정 「급속 속도(mm/분)」은
// 설정 값이 늘 mm(해석기가 바꿔 씀)라 그대로다. 경고 글에 「수 + mm」가 박힌 것은 Siemens CYCLE94 알람 61601 「완성 지름이 3 mm보다 작음」 하나뿐 —
// 문턱을 프로그램 단위(inch)로 견주면 12.7 mm(0.5 in) 지름도 「3 mm보다 작음」으로 빠진다. 시험으로 보니 360차 코드가 완성 지름을 mm로 바꿔 견줘 첫 셈 0 —
// 같은 꼴의 mm·inch 프로그램이 같은 경고 글·같은 길(×25.4)이 됨을 가드로 굳힌다.
// (나) 절대 문턱(1e-9·1e-12): inch 최소 입력 단위(0.0001 in) 둘레의 짧은 원호가 mm 프로그램과 같은 꼴로 그려짐을 가드로 굳힌다(첫 셈 0).
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { FLAG_CYCLE, MOVE_ARC, moveEnd, type NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

const IN = 25.4;
const SMALL = 'CYCLE94: 완성 지름이 3 mm보다 작음(알람 61601) — 그리지 않음';
const lathe = (text: string): NcProgram => parseSiemens(makeSource(text), { lathe: true, latheDiameter: false, initialPosition: [100, 0, 100] });
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const cycle = (p: NcProgram): number[] => {
  const out: number[] = [];
  for (let i = 0; i < p.moves.count; i++) if (p.moves.flags[i]! & FLAG_CYCLE) out.push(i);
  return out;
};
/** 같은 꼴의 inch 프로그램(값 ÷ 25.4)과 mm 프로그램을 견줌: 경고 글이 같고, 이동 종류가 같고, 끝점이 25.4배 */
const sameShape = (inch: NcProgram, mm: NcProgram, pick: (p: NcProgram) => number[]): void => {
  expect(inch.units).toBe('inch');
  expect(mm.units).toBe('mm');
  expect(warns(inch)).toEqual(warns(mm));
  const a = pick(inch);
  const b = pick(mm);
  expect(a.length).toBe(b.length);
  expect(a.map((i) => inch.moves.kind[i])).toEqual(b.map((i) => mm.moves.kind[i]));
  a.forEach((ia, k) => {
    const ea = moveEnd(inch.moves, ia);
    const eb = moveEnd(mm.moves, b[k]!);
    for (let j = 0; j < 3; j++) expect(ea[j]! * IN).toBeCloseTo(eb[j]!, 6);
  });
};

describe('inch 프로그램의 Siemens CYCLE94 완성 지름 문턱(알람 61601 — 3 mm)', () => {
  const inchProg = (spd: number): string => `G70 G18 G90 G95 T1 D1 S400 M3 F0.01\nG0 X2 Z4\nCYCLE94(${spd}, 2, "E")\nM30`;
  const mmProg = (spd: number): string => `G71 G18 G90 G95 T1 D1 S400 M3 F0.254\nG0 X50.8 Z101.6\nCYCLE94(${spd}, 50.8, "E")\nM30`;

  it('완성 지름 0.5 in(12.7 mm — 3 mm 넘음)은 그리고, 같은 꼴 mm 프로그램(12.7)과 경고 글·길이 같음', () => {
    const inch = lathe(inchProg(0.25));
    const mm = lathe(mmProg(6.35));
    expect(warns(inch)).not.toContain(SMALL);
    expect(cycle(inch).length).toBeGreaterThan(0);
    expect(inch.moves.kind.slice(0, inch.moves.count)).toContain(MOVE_ARC);
    sameShape(inch, mm, cycle);
  });

  it('완성 지름 0.1 in(2.54 mm — 3 mm 밑)은 mm 프로그램(2.54)과 같이 알람 61601로 그리지 않음', () => {
    const inch = lathe(inchProg(0.05));
    const mm = lathe(mmProg(1.27));
    expect(warns(inch)).toEqual([SMALL]);
    expect(cycle(inch)).toEqual([]);
    sameShape(inch, mm, cycle);
  });

  it('문턱 둘레: 0.12 in(3.048 mm)는 그리고 0.115 in(2.921 mm)는 빠짐 — inch 수 그대로(0.12 < 3) 견주지 않음', () => {
    expect(warns(lathe(inchProg(0.06)))).not.toContain(SMALL);
    expect(cycle(lathe(inchProg(0.06))).length).toBeGreaterThan(0);
    expect(warns(lathe(inchProg(0.0575)))).toEqual([SMALL]);
  });
});

describe('inch 최소 입력 단위 둘레의 짧은 원호(절대 문턱 1e-9·1e-12)', () => {
  const all = (p: NcProgram): number[] => Array.from({ length: p.moves.count }, (_, i) => i);
  const prog = (g: 'G20' | 'G21', s: number): string =>
    `${g} G17 G90 G0 X0 Y0 Z0\nG1 X${0.001 * s} F${10 * s}\nG2 X${0.002 * s} Y0 I${0.0005 * s} J0\nG3 X${0.0022 * s} Y0 I${0.0001 * s} J0\nM30`;

  it('반지름 0.0005 in·0.0001 in 원호가 같은 꼴 mm 프로그램(0.0127·0.00254 mm)과 같이 원호로 그려짐', () => {
    const inch = parseGcode(makeSource(prog('G20', 1)));
    const mm = parseGcode(makeSource(prog('G21', IN)));
    const arcs = (p: NcProgram): number => all(p).filter((i) => p.moves.kind[i] === MOVE_ARC).length;
    expect(arcs(mm)).toBe(2);
    expect(arcs(inch)).toBe(2);
    sameShape(inch, mm, all);
  });
});
