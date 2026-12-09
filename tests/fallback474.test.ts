// NC 474차 — 423차가 「같은 꼴로 셈하지 않은 자리」로 남긴 대신 그리기 알림 가운데 끝점을 그 자리에서 아는 둘:
// LinuxCNC G5·G5.1 스플라인 규칙 어김(「G5: … — 끝점까지 직선으로 그림」)과 Siemens CT 앞 요소 없음(「CT 앞에 방향을 정할 요소가 없음 — 직선으로 그림」).
// 끝점이 넘쳐 그리지 않을 이동에도 이 「그림」 알림이 417차 원문 「좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음」과 함께 나왔다(틀린 글).
// 고침: 알림을 420·421·423차와 같이 emitter `lineFits`(emit과 같은 문턱)일 때만 — 한도 안의 같은 꼴은 그대로 알림(대조).
// NC 낱말에는 지수 꼴이 없어 큰 수는 자릿수로 쓴다(1e16은 화면 좌표 한도 COORD_MAX 1e15 밖 — 날 값은 유한).
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import type { NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

/** head 뒤에 0을 n개 붙인 수 글 */
const zeros = (n: number, head = '1'): string => head + '0'.repeat(n);
const E16 = zeros(16);
const SKIP = '좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음';

const G5_Z = 'G5: 스플라인 블록에 Z가 있음 — 끝점까지 직선으로 그림';
const G51_Z = 'G5.1: 스플라인 블록에 Z가 있음 — 끝점까지 직선으로 그림';
const G51_PLANE = 'G5.1: 스플라인은 G17(XY) 평면에서만 읽음 — 끝점까지 직선으로 그림';
/** 앞머리(CT 이름)는 방언이 붙이는 조각이라 뒤 조각으로 센다 */
const CT_NONE = '앞에 방향을 정할 요소가 없음 — 직선으로 그림';

const linuxcnc = (lines: string[]): NcProgram =>
  parseGcode(['G21 G17 G90 G54', 'G0 X0 Y0 Z0', ...lines, 'M2'].join('\n'), { dialect: 'linuxcnc', initialPosition: [0, 0, 0] });
const siemens = (lines: string[]): NcProgram => parseSiemens(makeSource(['G90 G17 G71', ...lines, 'M30'].join('\n')), {});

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

const cases: Case[] = [
  {
    name: 'LinuxCNC G5 블록에 Z',
    note: G5_Z,
    over: () => linuxcnc([`G5 X${E16} Y0 Z1 I0 J5 P0 Q5 F300`]),
    ok: () => linuxcnc(['G5 X10 Y0 Z1 I0 J5 P0 Q5 F300']),
  },
  {
    name: 'LinuxCNC G5.1 블록에 Z',
    note: G51_Z,
    over: () => linuxcnc([`G5.1 X${E16} Y0 Z1 I5 J5 F300`]),
    ok: () => linuxcnc(['G5.1 X10 Y0 Z1 I5 J5 F300']),
  },
  {
    name: 'LinuxCNC G18 평면의 G5.1',
    note: G51_PLANE,
    over: () => linuxcnc(['G18', `G5.1 X${E16} Y0 I5 J5 F300`]),
    ok: () => linuxcnc(['G18', 'G5.1 X10 Y0 I5 J5 F300']),
  },
  {
    name: 'Siemens 앞 이동 없는 첫 CT',
    note: CT_NONE,
    over: () => siemens([`CT X${E16} Y0 F100`]),
    ok: () => siemens(['CT X10 Y0 F100']),
  },
];

describe('넘쳐 그리지 않을 이동에는 스플라인·CT 대신 그리기 알림을 내지 않음(474차)', () => {
  it.each(cases)('$name', ({ over, note }) => {
    const p = over();
    expect({ note: count(p, note), skip: count(p, SKIP), bad: badText(p) }).toEqual({ note: 0, skip: 1, bad: [] });
  });
});

describe('한도 안의 같은 꼴은 그대로 알림(대조)', () => {
  it.each(cases)('$name', ({ ok, note }) => {
    const p = ok();
    expect({ note: count(p, note), skip: count(p, SKIP) }).toEqual({ note: 1, skip: 0 });
  });
});
