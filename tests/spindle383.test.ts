/**
 * 383차 — 이동 상태 줄의 회전수 글 자리(382차 이송 글과 같은 float32 꼴, NC 다른 자리).
 * 회전수는 해석 결과에 float32(moves.spindle)로 담긴다. 전에는 상태 줄(doc-late.ts moveState — 패널 아래 띠·재생 칸·재생 띠)이
 * 회전수를 정수 글(fmtNum(sp, 0))로 써서 소수 회전수를 받는 프로그램(Heidenhain TOOL CALL S·Siemens·G-code S)의 S1500.5가 「S1501」로 보였다.
 * 이제 프로그램 S는 그 float32로 돌아가는 가장 짧은 십진(프로그램 글의 S 값 — 382차 fmtFeed)으로, G96 주속 일정이 셈한 회전수만 정수 그대로
 * (셈 값을 가장 짧은 십진으로 쓰면 「S1591.549」처럼 이동마다 소수가 섞임 — 이동의 모달 비트로 가름). G97로 끈 뒤 S 없이 이어지는 셈 회전수도 정수.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { moveState } from '../src/app/doc-late';
import { setLengthUnits } from '../src/app/format';

type Nc = NonNullable<ReturnType<typeof parseForView>['nc']>;

const open = (name: string, text: string): Nc => parseForView(name, new TextEncoder().encode(text)).nc!;
/** 그 줄(1부터 — 편집기 줄 번호)이 만든 첫 이동(moves.line은 0부터) */
const lineMove = (nc: Nc, line: number): number => {
  for (let i = 0; i < nc.moves.count; i++) if (nc.moves.line[i] === line - 1) return i;
  return -1;
};
/** 상태 줄에서 회전수 낱말과 방향(「S1500.5 M3」) */
const spindleWord = (s: string | undefined): string | undefined => s?.match(/ · (S\S+ M[34])/)?.[1];

const MILL = (s: string, m = 'M3'): string => `G21 G90 G17\nG0 X0 Y0 Z5\nS${s} ${m}\nG1 Z-1 F100\nG1 X10\nM30\n`;
const INCH = 'G20 G90 G17\nG0 X0 Y0 Z0.2\nS1500.5 M3\nG1 Z-0.1 F10\nG1 X1\nM30\n';
const HEID = '0 BEGIN PGM S383 MM\n1 BLK FORM 0.1 Z X+0 Y+0 Z-20\n2 BLK FORM 0.2 X+100 Y+100 Z+0\n3 TOOL CALL 1 Z S1500.5\n4 L X+0 Y+0 Z+5 R0 FMAX M3\n5 L Z-1 F100\n6 L X+10\n7 END PGM S383 MM\n';
const SIE = 'G71 G90 G17\nG0 X0 Y0 Z5\nS1500.5 M3\nG1 Z-1 F100\nX10\nM30\n';
/** 선반 G96(주속 200 m/분): 7~10줄은 셈 회전수, 11줄 G97(S 없음) 뒤 12줄도 셈 회전수 그대로, 13줄 G97 S1500.5 뒤 14줄은 프로그램 S */
const LATHE = 'O1\nG21 G18 G99\nT0101\nG0 X80 Z50\nG96 S200 M3\nG0 X40 Z2\nG1 Z-20 F0.2\nG1 X43.7 Z-21\nG1 X51.3 Z-23\nG1 X66.9 Z-25\nG97\nG1 Z-30\nG97 S1500.5 M3\nG1 Z-35\nM30\n';

/** [이름, 파일 이름, 프로그램, 단위, 줄, 상태 줄 회전수 낱말] */
const CASES: readonly (readonly [string, string, string, 'mm' | 'inch', number, string])[] = [
  ['G-code S1500.5', 'a.nc', MILL('1500.5'), 'mm', 4, 'S1500.5 M3'],
  ['G-code S2387.25', 'a.nc', MILL('2387.25'), 'mm', 4, 'S2387.25 M3'],
  ['G-code S12345.6(float32 찌꺼기 없음)', 'a.nc', MILL('12345.6'), 'mm', 4, 'S12345.6 M3'],
  ['G-code S800.5 M4(역회전)', 'a.nc', MILL('800.5', 'M4'), 'mm', 4, 'S800.5 M4'],
  ['정수 S12000(그대로)', 'a.nc', MILL('12000'), 'mm', 4, 'S12000 M3'],
  ['작은 S0.4(그대로 — 251차)', 'a.nc', MILL('0.4'), 'mm', 4, 'S0.4 M3'],
  ['인치 문서 S1500.5', 'a.nc', INCH, 'inch', 4, 'S1500.5 M3'],
  ['Heidenhain TOOL CALL S1500.5', 'a.h', HEID, 'mm', 6, 'S1500.5 M3'],
  ['Siemens S1500.5', 'a.mpf', SIE, 'mm', 4, 'S1500.5 M3'],
  ['선반 G97 S1500.5', 'l.nc', LATHE, 'mm', 14, 'S1500.5 M3'],
];

describe('383차 회전수 글 자리 — 프로그램 S 값 그대로(정수로 반올림하지 않음)', () => {
  afterEach(() => setLengthUnits(undefined));

  it.each(CASES)('%s', (_name, file, text, units, line, want) => {
    const nc = open(file, text);
    setLengthUnits(units);
    const i = lineMove(nc, line);
    expect(i, `줄 ${line}의 이동(이동 줄 ${[...nc.moves.line.slice(0, nc.moves.count)].join(',')} · 방언 ${nc.dialect})`).toBeGreaterThanOrEqual(0);
    expect(spindleWord(moveState(nc, i, units)?.motion)).toBe(want);
  });

  it('G96 주속 일정이 셈한 회전수는 정수 그대로(G97로 끈 뒤 S 없이 이어지는 이동도)', () => {
    const nc = open('l.nc', LATHE);
    setLengthUnits('mm');
    const seen: string[] = [];
    for (const line of [7, 8, 9, 10, 12]) {
      const i = lineMove(nc, line);
      expect(i, `줄 ${line}의 이동`).toBeGreaterThanOrEqual(0);
      seen.push(`${line}: ${spindleWord(moveState(nc, i, 'mm')?.motion)}`);
    }
    expect(seen.filter((s) => !/^\d+: S\d+ M3$/.test(s)), seen.join(' / ')).toEqual([]);
    // 셈 회전수가 실제로 이동마다 다름(정수 글이 같은 값 하나로 굳지 않음)
    expect(new Set(seen.slice(0, 4).map((s) => s.replace(/^\d+: /, ''))).size).toBeGreaterThan(1);
  });
});
