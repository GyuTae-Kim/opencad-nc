// NC 475차 — 474차가 남긴 대신 그리기 알림 둘: Siemens 부드러운 접근·이탈(G140~G143·G147·G148·G247·G248·G347·G348)과
// Heidenhain DIN/ISO G26·G27(APPR·DEP). 둘 다 끝점을 셈하기 전(G 낱말 자리·평문으로 옮길 때) 알려, 끝점이 넘쳐 그리지 않을 이동에도
// 「끝점까지 … 직선으로 그림」이 417차 원문 「좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음」과 함께 나왔다(틀린 글).
// Siemens는 warnOnce라 넘친 첫 블록이 「한 번」을 써 버려 뒤의 한도 안 같은 G 블록에는 알림이 빠졌다.
// 고침: 끝점을 안 뒤 그 직선이 한도 안일 때만(emitter `lineFits` — 421·423·474차와 같은 문턱), 「한 번」은 실제로 낸 때만.
// NC 낱말에는 지수 꼴이 없어 큰 수는 자릿수로 쓴다(1e16은 화면 좌표 한도 COORD_MAX 1e15 밖 — 날 값은 유한).
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import type { NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

const E16 = '1' + '0'.repeat(16);
const SKIP = '좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음';
const smooth = (g: string): string => `${g}(부드러운 접근·이탈)은 끝점까지 이송 직선으로 그림`;
const APPR = 'APPR·DEP(접근·이탈)는 끝점까지 직선으로 그림';

/** 머리 줄이 0번 줄 — 넘긴 줄은 1번 줄부터 */
const siemens = (lines: string[]): NcProgram => parseSiemens(makeSource(['G90 G17 G71', ...lines, 'M30'].join('\n')), {});
/** 머리 둘(0·1번 줄) 뒤 넘긴 줄은 2번 줄부터 */
const iso = (lines: string[]): NcProgram =>
  parseHeidenhain(
    ['%P G71 *', 'N10 G00 G40 G90 X+0 Y+0 Z+5 *', ...lines.map((s, i) => `N${20 + i * 10} ${s} *`), 'N99999999 %P G71 *'].join('\n') + '\n',
  );

const count = (p: NcProgram, text: string): number => p.warnings.filter((w) => w.includes(text)).length;
const badText = (p: NcProgram): string[] => p.warnings.filter((w) => /NaN|Infinity/.test(w));
/** 그 글 알림이 난 줄(0부터) */
const linesOf = (p: NcProgram, text: string): number[] => (p.warningItems ?? []).filter((w) => w.text === text).flatMap((w) => w.lines);

interface Case {
  name: string;
  note: string;
  /** 끝점이 넘쳐 그리지 않을 블록 하나 */
  over: () => NcProgram;
  /** 같은 꼴의 한도 안 블록 하나(대조) */
  ok: () => NcProgram;
  /** 넘친 블록 → 제자리로 급속 → 한도 안 같은 블록 */
  order: () => NcProgram;
  /** order에서 한도 안 블록의 줄(0부터) */
  okLine: number;
}

const siemensCase = (g: string): Case => ({
  name: `Siemens ${g}`,
  note: smooth(g),
  over: () => siemens([`${g} X${E16} Y0 F100`]),
  ok: () => siemens([`${g} X10 Y0 F100`]),
  order: () => siemens([`${g} X${E16} Y0 F100`, 'G0 X0 Y0', `${g} X10 Y0 F100`]),
  okLine: 3,
});
const isoCase = (g: string): Case => ({
  name: `Heidenhain DIN/ISO ${g}`,
  note: APPR,
  over: () => iso([`G01 ${g} X+${E16} Y+0 F100`]),
  ok: () => iso([`G01 ${g} X+10 Y+0 F100`]),
  order: () => iso([`G01 ${g} X+${E16} Y+0 F100`, 'G00 X+0 Y+0', `G01 ${g} X+10 Y+0 F100`]),
  okLine: 4,
});

const cases: Case[] = [
  siemensCase('G147'),
  siemensCase('G247'),
  siemensCase('G347'),
  siemensCase('G148'),
  siemensCase('G140'),
  siemensCase('G348'),
  isoCase('G26'),
  isoCase('G27'),
];

describe('475차: 끝점이 넘친 이동에는 부드러운 접근·이탈 「그림」 알림을 내지 않음', () => {
  it.each(cases)('$name — 넘친 블록은 「그리지 않음」 하나만', (c) => {
    const p = c.over();
    expect(count(p, SKIP)).toBeGreaterThanOrEqual(1);
    expect(count(p, c.note)).toBe(0);
    expect(badText(p)).toEqual([]);
  });

  it.each(cases)('$name — 한도 안 같은 블록은 알림 그대로(대조)', (c) => {
    const p = c.ok();
    expect(count(p, c.note)).toBe(1);
    expect(count(p, SKIP)).toBe(0);
    expect(badText(p)).toEqual([]);
  });

  it.each(cases)('$name — 넘친 블록 뒤 한도 안 같은 블록에 알림(넘친 줄에는 없음)', (c) => {
    const p = c.order();
    expect(linesOf(p, c.note)).toEqual([c.okLine]);
    expect(count(p, SKIP)).toBeGreaterThanOrEqual(1);
  });
});

describe('475차 가드: 끝점 없는 블록은 전과 같이 알림', () => {
  it('Siemens 축 없는 G147(끝점 = 지금 자리)', () => {
    const p = siemens(['G147 F100']);
    expect(count(p, smooth('G147'))).toBe(1);
    expect(count(p, SKIP)).toBe(0);
  });

  it('Heidenhain DIN/ISO 축 없는 G26(이송만)', () => {
    const p = iso(['G26 F100']);
    expect(count(p, APPR)).toBe(1);
    expect(count(p, SKIP)).toBe(0);
  });
});
