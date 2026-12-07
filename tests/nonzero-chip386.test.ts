/**
 * 386차 — 0보다 클 때만 그리는 이송·회전수 칩의 글 자리(385차 꼴 — 0보다 클 때만 그리는 행인데 글이 고정 자리로 반올림돼 「0」, 상태 줄·이동 설명).
 * 이송 칩(doc.ts moveSummary·doc-late.ts moveState — 이송 > 0일 때만)과 회전수 칩(moveState — 주축이 돌 때만 「S… M3/M4」)은 382·383차 fmtFeed로
 * 그 float32로 돌아가는 가장 짧은 십진을 길이 자리(mm 셋째·인치 넷째)까지 썼다. 그래서 길이 자리 반 밑의 값(프로그램 F0.0002(G95)·S0.0003·
 * G50 S0.0003으로 자른 G96 셈 회전수)이 「F0(G95)」·「S0 M3」(돌고 있는데 0)이었다 — 251차가 소수 1자리 글을 길이 자리로 막은 그 밑.
 * 이제 그런 값만 첫 유효 자리까지(385차 nonZeroDuration 꼴), 아홉째 자리 밑은 그 자리 미만으로 적는다. 길이 자리에서 0이 아닌 값은 그대로.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { moveSummary } from '../src/app/doc';
import { moveState } from '../src/app/doc-late';
import { plainText } from '../src/app/filetext';
import { setLengthUnits } from '../src/app/format';

type Nc = NonNullable<ReturnType<typeof parseForView>['nc']>;

const open = (name: string, text: string): Nc => parseForView(name, new TextEncoder().encode(text)).nc!;
/** 그 줄(1부터 — 편집기 줄 번호)이 만든 첫 이동(moves.line은 0부터) */
const lineMove = (nc: Nc, line: number): number => {
  for (let i = 0; i < nc.moves.count; i++) if (nc.moves.line[i] === line - 1) return i;
  return -1;
};
/** 글에서 이송 낱말(「F…」 — 뒤 꼬리 (G93)·(G95) 포함) */
const feedWord = (s: string | undefined): string | undefined => s?.match(/ · (F\S+)/)?.[1];
/** 상태 줄에서 회전수 낱말과 방향(「S0.0003 M3」) */
const spindleWord = (s: string | undefined): string | undefined => s?.match(/ · (S\S+ M[34])/)?.[1];

const PER_REV = 'G21 G90 G95\nG0 X0 Y0 Z5\nS1000 M3\nG1 Z-1 F0.0002\nG1 X10 F0.00004\nG1 X20 F0.0000000000005\nG1 X30 F0.04\nM30\n';
const INCH_REV = 'G20 G90 G95\nG0 X0 Y0 Z0.2\nS1000 M3\nG1 Z-0.1 F0.00002\nG1 X1 F0.0045\nM30\n';
const MILL = (s: string, m = 'M3'): string => `G21 G90 G17\nG0 X0 Y0 Z5\nS${s} ${m}\nG1 Z-1 F100\nG1 X10\nM30\n`;
/** 선반 G96(주속 200 m/분)을 G50 S로 자름: 8줄 이동의 셈 회전수 = 최고 회전수 */
const LATHE = (cap: string): string => `O1\nG21 G18 G99\nT0101\nG50 S${cap}\nG0 X80 Z50\nG96 S200 M3\nG0 X40 Z2\nG1 Z-20 F0.2\nM30\n`;

/** [이름, 프로그램, 단위, 줄, 상태 줄 이송 낱말, 이동 설명 이송 낱말] */
const FEED: readonly (readonly [string, string, 'mm' | 'inch', number, string, string])[] = [
  ['회당 이송 F0.0002(mm 길이 자리 밑)', PER_REV, 'mm', 4, 'F0.0002(G95)', 'F0.0002'],
  ['회당 이송 F0.00004', PER_REV, 'mm', 5, 'F0.00004(G95)', 'F0.00004'],
  ['터무니없이 작은 F0.0000000000005(아홉째 자리 밑)', PER_REV, 'mm', 6, 'F<0.000000001(G95)', 'F<0.000000001'],
  ['회당 이송 F0.04(길이 자리 안 — 그대로)', PER_REV, 'mm', 7, 'F0.04(G95)', 'F0.04'],
  ['인치 회당 이송 F0.00002(인치 길이 자리 밑)', INCH_REV, 'inch', 4, 'F0.00002(G95)', 'F0.00002'],
  ['인치 회당 이송 F0.0045(그대로)', INCH_REV, 'inch', 5, 'F0.0045(G95)', 'F0.0045'],
];

/** [이름, 파일 이름, 프로그램, 줄, 상태 줄 회전수 낱말] */
const SPINDLE: readonly (readonly [string, string, string, number, string])[] = [
  ['프로그램 S0.0003(mm 길이 자리 밑)', 'a.nc', MILL('0.0003'), 4, 'S0.0003 M3'],
  ['프로그램 S0.00007 M4', 'a.nc', MILL('0.00007', 'M4'), 4, 'S0.00007 M4'],
  ['터무니없이 작은 S0.0000000000005', 'a.nc', MILL('0.0000000000005'), 4, 'S<0.000000001 M3'],
  ['프로그램 S0.4(그대로)', 'a.nc', MILL('0.4'), 4, 'S0.4 M3'],
  ['G96 셈 회전수를 G50 S0.0003으로 자름', 'l.nc', LATHE('0.0003'), 8, 'S0.0003 M3'],
  ['G96 셈 회전수를 G50 S0.3으로 자름(길이 자리 안 — 그대로)', 'l.nc', LATHE('0.3'), 8, 'S0.3 M3'],
];

describe('386차 0보다 클 때만 그리는 이송·회전수 칩 — 길이 자리 밑 값이 「0」으로 보이지 않음', () => {
  afterEach(() => setLengthUnits(undefined));

  it.each(FEED)('%s', (_name, text, units, line, wantState, wantSummary) => {
    const nc = open('f.nc', text);
    setLengthUnits(units);
    const i = lineMove(nc, line);
    expect(i, `줄 ${line}의 이동`).toBeGreaterThanOrEqual(0);
    expect(nc.moves.feed[i]!, '이송 > 0(칩을 그리는 갈래)').toBeGreaterThan(0);
    expect([feedWord(moveState(nc, i, units)?.motion), feedWord(plainText(moveSummary(nc, i)))]).toEqual([wantState, wantSummary]);
  });

  it.each(SPINDLE)('%s', (_name, file, text, line, want) => {
    const nc = open(file, text);
    setLengthUnits('mm');
    const i = lineMove(nc, line);
    expect(i, `줄 ${line}의 이동(방언 ${nc.dialect})`).toBeGreaterThanOrEqual(0);
    expect(nc.moves.spindle[i]!, '주축이 돎(칩을 그리는 갈래)').not.toBe(0);
    expect(spindleWord(moveState(nc, i, 'mm')?.motion)).toBe(want);
  });

  it('G96 셈 회전수 0.5 위는 정수 그대로(383차), 주축이 서면 「주축 정지」 그대로', () => {
    const nc = open('l.nc', LATHE('5000'));
    setLengthUnits('mm');
    const i = lineMove(nc, 8);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(spindleWord(moveState(nc, i, 'mm')?.motion)).toMatch(/^S\d+ M3$/);
    const stop = open('a.nc', 'G21 G90 G17\nG0 X0 Y0 Z5\nS1000 M3\nM5\nG1 Z-1 F100\nM30\n');
    const j = lineMove(stop, 5);
    expect(j).toBeGreaterThanOrEqual(0);
    expect(moveState(stop, j, 'mm')?.motion).toContain('주축 정지');
  });
});
