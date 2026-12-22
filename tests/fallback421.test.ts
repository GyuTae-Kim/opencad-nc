// NC 421차 — 420차가 남긴 Siemens CIP 두 알림(「세 점이 한 직선 위」·「중간점이 없음」)과 같은 갈래의
// 「원호 시작·끝 반지름이 다름(나선형으로 이어 그림)」을 넘쳐 그리지 않을 이동에서 뺀다.
// 그리지 않는 이동에는 417차 원문 「좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음」 하나만 남아야 한다.
// 같은 꼴의 한도 안 입력은 그대로 알림(대조). 곁에 다른 대신 그리기 알림(프로브·나사·APPR) 셈 — 다음 차수 거리로 지금 셈을 적어 둔다.
// 고치기 전 코드(420차 머리 e859f591)로 13 가운데 5 실패(넘침 CIP 셋·Fanuc G2 나선·Heidenhain C 나선 — 알림과 그리지 않음이 함께 1·1).
// 고침: CIP은 알림 자리에서 화면 끝점(toDisplay)으로 emitter `lineFits`, 나선 알림은 「반원으로 그림」과 같은 자리에서 `arcFits`일 때만.
// NC 낱말에는 지수 꼴이 없어 큰 수는 자릿수로 쓴다(1e16은 화면 좌표 한도 COORD_MAX 1e15 밖 — 날 값은 유한).
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseHeidenhain } from '../src/heidenhain';
import type { NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

/** head 뒤에 0을 n개 붙인 수 글 */
const zeros = (n: number, head = '1'): string => head + '0'.repeat(n);
const E16 = zeros(16);
const SKIP = '좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음';

const CIP_NO_MID = 'CIP에 중간점(I1·J1·K1)이 없음 — 직선으로 그림';
const CIP_LINE = 'CIP 세 점이 한 직선 위 — 직선으로 그림';
const SPIRAL = '원호 시작·끝 반지름이 다름(나선형으로 이어 그림)';
const PROBE = '프로브(G38·G31) 이동은 끝점까지 직선으로 그림';
const THREAD = '나사 깎기(G33)는 끝점까지 이송 직선으로 그림';
const APPR = 'APPR·DEP(접근·이탈)는 끝점까지 직선으로 그림';

const fanuc = (lines: string[]): NcProgram => parseGcode(makeSource(lines.join('\n')));
const siemens = (lines: string[]): NcProgram => parseSiemens(makeSource(lines.join('\n')), {});
const heid = (lines: string[]): NcProgram =>
  parseHeidenhain(makeSource(['0 BEGIN PGM T MM', ...lines.map((l, i) => `${i + 1} ${l}`), `${lines.length + 1} END PGM T MM`].join('\n')));

const count = (p: NcProgram, text: string): number => p.warnings.filter((w) => w.includes(text)).length;
const badText = (p: NcProgram): string[] => p.warnings.filter((w) => /NaN|Infinity/.test(w));

interface Case {
  name: string;
  /** 그 자리의 대신 그리기 알림 */
  note: string;
  /** 끝점이 넘쳐 그리지 않을 입력 */
  over: () => NcProgram;
  /** 같은 꼴의 한도 안 입력(대조) */
  ok: () => NcProgram;
}

const SIE = ['G90 G17 G71', 'G0 X0 Y0 Z10', 'G1 F100'];

const fixed: Case[] = [
  {
    name: 'Siemens CIP 중간점 없음',
    note: CIP_NO_MID,
    over: () => siemens([...SIE, `CIP X${E16} Y0`, 'G1 X0 Y10', 'M30']),
    ok: () => siemens([...SIE, 'CIP X10 Y0', 'G1 X0 Y10', 'M30']),
  },
  {
    name: 'Siemens CIP 세 점이 한 직선',
    note: CIP_LINE,
    over: () => siemens([...SIE, `CIP X${E16} Y0 I1=${zeros(15, '5')} J1=0`, 'G1 X0 Y10', 'M30']),
    ok: () => siemens([...SIE, 'CIP X10 Y0 I1=5 J1=0', 'G1 X0 Y10', 'M30']),
  },
  {
    // 프로그램 끝점(2e14)은 한도 안, TRANS(9e14)를 더한 화면 끝점이 넘침 — 알림 자리에서 화면 끝점으로 셈해야 잡힘
    name: 'Siemens CIP 중간점 없음(TRANS를 더해 넘침)',
    note: CIP_NO_MID,
    over: () => siemens(['G90 G17 G71', `TRANS X${zeros(14, '9')}`, 'G0 X0 Y0 Z10', 'G1 F100', `CIP X${zeros(14, '2')} Y0`, 'G1 X0 Y10', 'M30']),
    ok: () => siemens(['G90 G17 G71', 'TRANS X10', 'G0 X0 Y0 Z10', 'G1 F100', 'CIP X10 Y0', 'G1 X0 Y10', 'M30']),
  },
  {
    name: 'Fanuc G2 시작·끝 반지름이 다름',
    note: SPIRAL,
    over: () => fanuc(['G90 G17 G21', 'G0 X0 Y0 Z10', `G2 X${E16} Y0 I5 J0 F100`, 'G1 X0 Y10', 'M30']),
    ok: () => fanuc(['G90 G17 G21', 'G0 X0 Y0 Z10', 'G2 X11 Y0 I5 J0 F100', 'G1 X0 Y10', 'M30']),
  },
  {
    name: 'Heidenhain C 시작·끝 반지름이 다름',
    note: SPIRAL,
    over: () => heid(['L X+0 Y+0 R0 FMAX', 'CC X+5 Y+0', `C X+${E16} Y+0 DR+ F100`, 'L X+0 Y+10']),
    ok: () => heid(['L X+0 Y+0 R0 FMAX', 'CC X+5 Y+0', 'C X+11 Y+0 DR+ F100', 'L X+0 Y+10']),
  },
];

describe('넘쳐 그리지 않을 이동에는 CIP·나선 알림을 내지 않음(421차)', () => {
  it.each(fixed)('$name', ({ over, note }) => {
    const p = over();
    expect({ note: count(p, note), skip: count(p, SKIP), bad: badText(p) }).toEqual({ note: 0, skip: 1, bad: [] });
  });
});

describe('한도 안의 같은 꼴은 그대로 알림(대조)', () => {
  it.each(fixed)('$name', ({ ok, note }) => {
    const p = ok();
    expect({ note: count(p, note), skip: count(p, SKIP) }).toEqual({ note: 1, skip: 0 });
  });
});

/** 셈(421차는 셋 모두 1 — 넘친 이동에 함께 나옴). 423차가 끝점을 셈한 뒤 lineFits일 때만 내게 고쳐 0(tests/fallback423.test.ts) */
const later: Array<Case & { now: number }> = [
  {
    name: 'Fanuc G31 프로브',
    note: PROBE,
    now: 0,
    over: () => fanuc(['G90 G17 G21', 'G0 X0 Y0 Z10', `G31 X${E16} Y0 F100`, 'G1 X0 Y10', 'M30']),
    ok: () => fanuc(['G90 G17 G21', 'G0 X0 Y0 Z10', 'G31 X10 Y0 F100', 'G1 X0 Y10', 'M30']),
  },
  {
    name: 'Fanuc G33 나사',
    note: THREAD,
    now: 0,
    over: () => fanuc(['G90 G17 G21', 'G0 X0 Y0 Z10', `G33 Z-${E16} F1`, 'G1 X0 Y10', 'M30']),
    ok: () => fanuc(['G90 G17 G21', 'G0 X0 Y0 Z10', 'G33 Z-10 F1', 'G1 X0 Y10', 'M30']),
  },
  {
    name: 'Heidenhain APPR LT',
    note: APPR,
    now: 0,
    over: () => heid(['L X+0 Y+0 R0 FMAX', `APPR LT X+${E16} Y+0 LEN5 RL F100`, 'L X+0 Y+10']),
    ok: () => heid(['L X+0 Y+0 R0 FMAX', 'APPR LT X+10 Y+0 LEN5 RL F100']) /* 568차: 뒤에 윤곽 요소가 없어야 전처럼 곧게 그리고 알린다 */,
  },
];

describe('다른 대신 그리기 알림 셈(421차 — 다음 차수 거리)', () => {
  it.each(later)('$name', ({ over, ok, note, now }) => {
    const p = over();
    const q = ok();
    expect({ note: count(p, note), skip: count(p, SKIP), bad: badText(p), okNote: count(q, note), okSkip: count(q, SKIP) }).toEqual({
      note: now,
      skip: 1,
      bad: [],
      okNote: 1,
      okSkip: 0,
    });
  });
});
