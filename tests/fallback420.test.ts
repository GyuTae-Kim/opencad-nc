// 넘쳐 그리지 않을 요소에 다른 「~로 그림」 알림이 먼저 나오던 자리(420차 — 리드 첫 후보, 418차 「반원으로 그림」을 잇는 꼴).
// 그리지 않는 이동에는 417차 원문 「좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음」 하나만 남아야 한다.
// 같은 꼴의 한도 안 입력은 그대로 「~로 그림」(대조). 곁에 Heidenhain·Okuma 넘침 셈(417차 꼴 — 셈 0, 가드).
// 고치기 전 코드(419차 머리 98e9c4f2)로 넘침 13 가운데 12 실패(Fanuc 5·Siemens CIP 2·Heidenhain 5 — 「~로 그림」과 그리지 않음이 함께).
// Heidenhain 회전 뒤 다른 평면 원호(emitter 직선 조각)는 emitArc가 프로그램 중심을 먼저 막아 고치기 전에도 0 — 가드.
// 고침: 직선으로 그리는 꼴은 emitter `lineFits`(emit과 같은 문턱), 호로 그리는 꼴은 `arcFits`, 직선 조각은 조각 하나라도 그려질 때만 알림.
// Siemens CIP 둘은 블록을 G1 러너 블록으로 넘긴 뒤 그려 알림 자리에서 화면 끝점을 몰라 남은 일이었다(420차 셈: 두 알림 함께 1·1).
// 421차가 알림 자리에서 화면 끝점(toDisplay)으로 lineFits를 보게 고쳐 셈을 0·1로 바꿨다(자세한 시험은 tests/fallback421.test.ts).
// NC 낱말에는 지수 꼴이 없어 큰 수는 자릿수로 쓴다(1e16은 화면 좌표 한도 COORD_MAX 1e15 밖 — 날 값은 유한).
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseHeidenhain } from '../src/heidenhain';
import { moveEnd, type NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

/** head 뒤에 0을 n개 붙인 수 글 */
const zeros = (n: number, head = '1'): string => head + '0'.repeat(n);
const BIG = zeros(308);
const BIG17 = zeros(307, '17');
const E16 = zeros(16);
const E17 = zeros(17);
const E17x2 = zeros(17, '2');
const SKIP = '좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음';

const NO_IJK = '원호에 I·J·K·R이 없음 — 직선으로 그림';
const R0 = '원호 반지름이 0 — 직선으로 그림';
const FULL_R = 'R 방식으로는 완전한 원을 만들 수 없음 — 직선으로 그림';
const ROT_PLANE = '좌표 회전 평면과 다른 평면의 원호는 직선 조각으로 그림';
const AXIS_SCALE = '축마다 다른 배율의 원호는 타원 대신 반지름이 바뀌는 호로 그림';
const CIP_NO_MID = 'CIP에 중간점(I1·J1·K1)이 없음 — 직선으로 그림';
const CIP_LINE = 'CIP 세 점이 한 직선 위 — 직선으로 그림';
const C_NO_CC = 'C(원호)에 극(CC)이 없음 — 직선으로 그림';
const CR_NO_R = 'CR에 반지름 R이 없음 — 직선으로 그림';
const CT_NO_DIR = 'CT 앞에 방향을 정할 요소가 없음 — 직선으로 그림';
const OUT_PLANE = '좌표 변환 평면과 다른 평면의 원호는 직선 조각으로 그림';

const fanuc = (lines: string[]): NcProgram => parseGcode(makeSource(lines.join('\n')));
const siemens = (lines: string[]): NcProgram => parseSiemens(makeSource(lines.join('\n')), {});
const heid = (lines: string[]): NcProgram =>
  parseHeidenhain(makeSource(['0 BEGIN PGM T MM', ...lines.map((l, i) => `${i + 1} ${l}`), `${lines.length + 1} END PGM T MM`].join('\n')));

const count = (p: NcProgram, text: string): number => p.warnings.filter((w) => w.includes(text)).length;
const badText = (p: NcProgram): string[] => p.warnings.filter((w) => /NaN|Infinity/.test(w));

interface Case {
  name: string;
  /** 그 자리의 「~로 그림」 알림 */
  note: string;
  /** 끝점·중심이 넘쳐 그리지 않을 입력 */
  over: () => NcProgram;
  /** 같은 꼴의 한도 안 입력(대조) */
  ok: () => NcProgram;
  /** 420차가 남긴 일(Siemens CIP — 421차가 고침, 아래 describe에서 따로 셈) */
  later?: true;
}

const cases: Case[] = [
  {
    name: 'Fanuc G2 I·J·K·R 없음',
    note: NO_IJK,
    over: () => fanuc(['G90 G17 G0 X0 Y0', `G2 X${E16} Y0 F100`, 'G1 X0 Y10']),
    ok: () => fanuc(['G90 G17 G0 X0 Y0', 'G2 X10 Y0 F100', 'G1 X0 Y10']),
  },
  {
    name: 'Fanuc G2 반지름 0(I0 J0)',
    note: R0,
    over: () => fanuc(['G90 G17 G0 X0 Y0', `G2 X${E16} Y0 I0 J0 F100`, 'G1 X0 Y10']),
    ok: () => fanuc(['G90 G17 G0 X0 Y0', 'G2 X10 Y0 I0 J0 F100', 'G1 X0 Y10']),
  },
  {
    name: 'Fanuc 나선 R 완전한 원(평면 두 점 같음·Z만 넘침)',
    note: FULL_R,
    over: () => fanuc(['G90 G17 G0 X0 Y0 Z0', `G2 X0 Y0 Z${E16} R5. F100`, 'G1 X0 Y10 Z0']),
    ok: () => fanuc(['G90 G17 G0 X0 Y0 Z0', 'G2 X0 Y0 Z10 R5. F100', 'G1 X0 Y10 Z0']),
  },
  {
    name: 'Fanuc G68 회전 뒤 G18 원호',
    note: ROT_PLANE,
    over: () => fanuc(['G90 G17 G0 X0 Y0 Z0', 'G68 X0 Y0 R45.', `G18 G2 X${E17x2} Z0 I${E17} K0 F100`, 'G69', 'G17 G1 X0 Y10']),
    ok: () => fanuc(['G90 G17 G0 X0 Y0 Z0', 'G68 X0 Y0 R45.', 'G18 G2 X20 Z0 I10 K0 F100', 'G69', 'G17 G1 X0 Y10']),
  },
  {
    name: 'Fanuc G51 축마다 다른 배율 원호',
    note: AXIS_SCALE,
    over: () => fanuc(['G90 G17 G0 X0 Y0', 'G51 X0 Y0 I2. J1.', `G2 X${zeros(14, '12')} Y0 I${zeros(14, '6')} J0 F100`, 'G50', 'G1 X0 Y10']),
    ok: () => fanuc(['G90 G17 G0 X0 Y0', 'G51 X0 Y0 I2. J1.', 'G2 X20 Y0 I10 J0 F100', 'G50', 'G1 X0 Y10']),
  },
  {
    name: 'Siemens CIP 중간점 없음',
    note: CIP_NO_MID,
    over: () => siemens(['G90 G17 G71', 'G0 X0 Y0 Z10', 'G1 F100', `CIP X${E16} Y0`, 'G1 X0 Y10', 'M30']),
    ok: () => siemens(['G90 G17 G71', 'G0 X0 Y0 Z10', 'G1 F100', 'CIP X10 Y0', 'G1 X0 Y10', 'M30']),
    later: true,
  },
  {
    name: 'Siemens CIP 세 점이 한 직선',
    note: CIP_LINE,
    over: () => siemens(['G90 G17 G71', 'G0 X0 Y0 Z10', 'G1 F100', `CIP X${E16} Y0 I1=${zeros(15, '5')} J1=0`, 'G1 X0 Y10', 'M30']),
    ok: () => siemens(['G90 G17 G71', 'G0 X0 Y0 Z10', 'G1 F100', 'CIP X10 Y0 I1=5 J1=0', 'G1 X0 Y10', 'M30']),
    later: true,
  },
  {
    name: 'Heidenhain C 극 없음',
    note: C_NO_CC,
    over: () => heid(['L X+0 Y+0 R0 FMAX', `C X+${E16} Y+0 DR+ F100`, 'L X+0 Y+10']),
    ok: () => heid(['L X+0 Y+0 R0 FMAX', 'C X+10 Y+0 DR+ F100', 'L X+0 Y+10']),
  },
  {
    name: 'Heidenhain C 반지름 0',
    note: R0,
    over: () => heid(['L X+0 Y+0 R0 FMAX', 'CC X+0 Y+0', `C X+${E16} Y+0 DR+ F100`, 'L X+0 Y+10']),
    ok: () => heid(['L X+0 Y+0 R0 FMAX', 'CC X+0 Y+0', 'C X+10 Y+0 DR+ F100', 'L X+0 Y+10']),
  },
  {
    name: 'Heidenhain CR 반지름 없음',
    note: CR_NO_R,
    over: () => heid(['L X+0 Y+0 R0 FMAX', `CR X+${E16} Y+0 DR+ F100`, 'L X+0 Y+10']),
    ok: () => heid(['L X+0 Y+0 R0 FMAX', 'CR X+10 Y+0 DR+ F100', 'L X+0 Y+10']),
  },
  {
    name: 'Heidenhain CT 방향 없음',
    note: CT_NO_DIR,
    over: () => heid([`CT X+${E16} Y+0 F100`, 'L X+0 Y+10']),
    ok: () => heid(['CT X+10 Y+0 F100', 'L X+0 Y+10']),
  },
  {
    name: 'Heidenhain CYCL DEF 26 축마다 다른 배율 원호',
    note: AXIS_SCALE,
    over: () =>
      heid(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X1.5 CCX+0 CCY+0', 'L X+0 Y+0 R0 FMAX', `CC X+${zeros(14, '9')} Y+0`, `C X+${zeros(14, '18')} Y+0 DR+ F100`, 'L X+0 Y+10']),
    ok: () => heid(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X1.5 CCX+0 CCY+0', 'L X+0 Y+0 R0 FMAX', 'CC X+10 Y+0', 'C X+20 Y+0 DR+ F100', 'L X+0 Y+10']),
  },
  {
    name: 'Heidenhain 회전 뒤 다른 평면 원호(고치기 전에도 0 — 가드)',
    note: OUT_PLANE,
    over: () =>
      heid(['TOOL CALL 1 Z S1000', 'CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+45', 'TOOL CALL 1 Y S1000', 'L X+0 Y+0 Z+0 R0 FMAX', `CC X+${E17} Z+0`, `C X+${E17x2} Z+0 DR+ F100`, 'L X+0 Z+10']),
    ok: () =>
      heid(['TOOL CALL 1 Z S1000', 'CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+45', 'TOOL CALL 1 Y S1000', 'L X+0 Y+0 Z+0 R0 FMAX', 'CC X+10 Z+0', 'C X+20 Z+0 DR+ F100', 'L X+0 Z+10']),
  },
];

describe('넘쳐 그리지 않을 요소에는 다른 「~로 그림」 알림을 내지 않음(420차)', () => {
  it.each(cases.filter((c) => !c.later))('$name', ({ over, note }) => {
    const p = over();
    expect({ note: count(p, note), skip: count(p, SKIP), bad: badText(p) }).toEqual({ note: 0, skip: 1, bad: [] });
  });
});

describe('한도 안의 같은 꼴은 그대로 「~로 그림」(대조)', () => {
  it.each(cases)('$name', ({ ok, note }) => {
    const p = ok();
    expect({ note: count(p, note), skip: count(p, SKIP) }).toEqual({ note: 1, skip: 0 });
  });
});

describe('Siemens CIP도 넘친 이동에는 「직선으로 그림」을 내지 않음(420차 셈 1·1 → 421차 고침 0·1)', () => {
  it.each(cases.filter((c) => c.later))('$name', ({ over, note }) => {
    const p = over();
    expect({ note: count(p, note), skip: count(p, SKIP), bad: badText(p) }).toEqual({ note: 0, skip: 1, bad: [] });
  });
});

/** 이동 끝점 좌표 가운데 유한하지 않은 값 수 */
const badEnds = (p: NcProgram): number => {
  let n = 0;
  for (let i = 0; i < p.moves.count; i++) {
    const e = moveEnd(p.moves, i);
    for (let j = 0; j < 3; j++) if (!Number.isFinite(e[j])) n++;
  }
  return n;
};
/** 값 안의 유한하지 않은 수(배열·형식 배열·객체를 따라 내려감) */
const nonFinite = (v: unknown, depth = 0): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? 0 : 1;
  if (v === null || typeof v !== 'object' || depth > 6) return 0;
  if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<number>).filter((x) => !Number.isFinite(x)).length;
  let n = 0;
  for (const x of Object.values(v as Record<string, unknown>)) n += nonFinite(x, depth + 1);
  return n;
};

describe('Heidenhain·Okuma 넘침 셈(417차 꼴)', () => {
  const runs: [string, () => NcProgram][] = [
    ['Heidenhain CYCL DEF 7 큰 원점 + 큰 좌표', () => heid(['L X+0 Y+0 Z+10 R0 FMAX', 'CYCL DEF 7.0 DATUM SHIFT', `CYCL DEF 7.1 X+${BIG}`, `L X+${BIG} F100`, 'L Y+10'])],
    // 434차: 99.999999를 넘는 SCL(옛 꼴 SCL 1e300 × X 1e10)은 이제 설명서 입력 범위 밖이라 그 값만 무시·알림(tests/scalerange434) —
    // 배율 × 좌표 넘침은 범위 안 큰 배율 99 × X 1e14 = 9.9e15(좌표 한도 1e15 넘음)로 본다
    ['Heidenhain CYCL DEF 11 큰 배율 + 좌표', () => heid(['L X+0 Y+0 Z+10 R0 FMAX', 'CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 99', `L X+${zeros(14)} F100`, 'L Y+10'])],
    ['Heidenhain CYCL DEF 10 45도 + 큰 좌표', () => heid(['L X+0 Y+0 Z+10 R0 FMAX', 'CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+45', `L X+${BIG17} Y+${BIG17} F100`, 'L X+10 Y+10'])],
    ['Okuma(G15 H1) G92 큰 좌표계 + 큰 좌표', () => fanuc(['G15 H1', 'G90 G17 G21', 'G0 X0 Y0 Z10', `G92 X-${BIG}`, `G1 X${BIG} F100`, 'G1 Y10', 'M30'])],
  ];

  it('놓은 이동 끝점·원호·구멍·그림 상자·통계가 모두 유한하고 경고 글에 NaN·Infinity가 없음', () => {
    const got = runs.map(([name, run]) => {
      const p = run();
      return [name, badEnds(p), nonFinite([p.arcs, p.holes, p.bounds, p.feedBounds, p.stats]), badText(p).length];
    });
    expect(got).toEqual(runs.map(([name]) => [name, 0, 0, 0]));
  });

  it('넘친 이동마다 「그리지 않음」 알림이 있음', () => {
    expect(runs.map(([name, run]) => [name, count(run(), SKIP) > 0])).toEqual(runs.map(([name]) => [name, true]));
  });
});
