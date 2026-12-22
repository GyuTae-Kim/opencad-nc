// NC 423차 — 421차가 셈한 남은 셋: Fanuc 프로브(G31·G38.2) 「끝점까지 직선으로 그림」·밀링 G33 나사 「끝점까지 이송 직선으로 그림」·
// Heidenhain APPR·DEP 「끝점까지 직선으로 그림」이 넘쳐 그리지 않을 이동에도 함께 나왔다(그리지 않는 이동에 「그림」 — 틀린 글).
// 그리지 않는 이동에는 417차 원문 「좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음」 하나만 남아야 한다. 한도 안의 같은 꼴은 그대로 알림(대조).
// 고침: 알림을 끝점을 셈한 뒤로 옮겨 420·421차 emitter `lineFits`(emit과 같은 문턱)일 때만 — 원점·좌표 이동을 더해 넘치는 끝점도 잡는다.
// NC 낱말에는 지수 꼴이 없어 큰 수는 자릿수로 쓴다(1e16은 화면 좌표 한도 COORD_MAX 1e15 밖 — 날 값은 유한).
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseHeidenhain } from '../src/heidenhain';
import type { NcProgram } from '../src/model';
import { makeSource } from '../src/text';

/** head 뒤에 0을 n개 붙인 수 글 */
const zeros = (n: number, head = '1'): string => head + '0'.repeat(n);
const E16 = zeros(16);
const SKIP = '좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음';

const PROBE = '프로브(G38·G31) 이동은 끝점까지 직선으로 그림';
const THREAD = '나사 깎기(G33)는 끝점까지 이송 직선으로 그림';
const APPR = 'APPR·DEP(접근·이탈)는 끝점까지 직선으로 그림';

const fanuc = (lines: string[]): NcProgram => parseGcode(makeSource(lines.join('\n')));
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

const HEAD = ['G90 G17 G21', 'G0 X0 Y0 Z10'];
const TAIL = ['G1 X0 Y10', 'M30'];
const H0 = 'L X+0 Y+0 R0 FMAX';

// 568차: APPR·DEP는 이제 꼴대로 그린다 — 대조는 전처럼 곧게 그리고 알리는 꼴(뒤에 윤곽 요소가 없는 접근, R이 없는 LCT)
const cases: Case[] = [
  {
    name: 'Fanuc G31 프로브',
    note: PROBE,
    over: () => fanuc([...HEAD, `G31 X${E16} Y0 F100`, ...TAIL]),
    ok: () => fanuc([...HEAD, 'G31 X10 Y0 F100', ...TAIL]),
  },
  {
    name: 'Fanuc G38.2 프로브',
    note: PROBE,
    over: () => fanuc([...HEAD, `G38.2 Z-${E16} F50`, ...TAIL]),
    ok: () => fanuc([...HEAD, 'G38.2 Z-10 F50', ...TAIL]),
  },
  {
    // 프로그램 끝점(2e14)은 한도 안, G52 원점(9e14)을 더한 끝점이 넘침 — 끝점을 셈한 뒤에 봐야 잡힘
    name: 'Fanuc G31 프로브(G52 원점을 더해 넘침)',
    note: PROBE,
    over: () => fanuc(['G90 G17 G21', `G52 X${zeros(14, '9')}`, 'G0 X0 Y0 Z10', `G31 X${zeros(14, '2')} Y0 F100`, ...TAIL]),
    ok: () => fanuc(['G90 G17 G21', 'G52 X10', 'G0 X0 Y0 Z10', 'G31 X10 Y0 F100', ...TAIL]),
  },
  {
    name: 'Fanuc G33 나사',
    note: THREAD,
    over: () => fanuc([...HEAD, `G33 Z-${E16} F1`, ...TAIL]),
    ok: () => fanuc([...HEAD, 'G33 Z-10 F1', ...TAIL]),
  },
  {
    name: 'Heidenhain APPR LT',
    note: APPR,
    over: () => heid([H0, `APPR LT X+${E16} Y+0 LEN5 RL F100`, 'L X+0 Y+10']),
    ok: () => heid([H0, 'APPR LT X+10 Y+0 LEN5 RL F100']),
  },
  {
    name: 'Heidenhain APPR LN',
    note: APPR,
    over: () => heid([H0, `APPR LN X+${E16} Y+0 LEN15 RL F100`, 'L X+0 Y+10']),
    ok: () => heid([H0, 'APPR LN X+10 Y+0 LEN15 RL F100']),
  },
  {
    name: 'Heidenhain DEP LCT',
    note: APPR,
    over: () => heid([H0, 'L X+10 Y+0 RL F100', `DEP LCT X+${E16} Y+0 R5 F100`, 'L X+0 Y+10 R0']),
    ok: () => heid([H0, 'L X+10 Y+0 RL F100', 'DEP LCT X+20 Y+0 F100', 'L X+0 Y+10 R0']),
  },
];

describe('넘쳐 그리지 않을 이동에는 프로브·나사·APPR·DEP 알림을 내지 않음(423차)', () => {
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

describe('끝점 없는 블록의 알림은 전과 같이(대조)', () => {
  it('Fanuc G31만 있는 블록', () => {
    const p = fanuc([...HEAD, 'G31', ...TAIL]);
    expect({ note: count(p, PROBE), skip: count(p, SKIP) }).toEqual({ note: 1, skip: 0 });
  });
});
