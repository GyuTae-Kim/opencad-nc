/**
 * 382차 — 이동 설명·상태 줄의 이송 글 자리(README 남은 일 「251차에 보고 둔 것」 — 회당 이송 F0.15가 「F0.2」).
 * 이송은 해석 결과에 float32(moves.feed)로 담긴다. 전에는 이송 글 두 자리(doc.ts moveSummary — 고른 것·가상 커서 글, doc-late.ts moveState —
 * 패널 아래 띠·재생 칸·재생 띠)가 소수 1자리 글(fmtNum(feed, 1))이라 회당 이송(G95)·역시간(G93)처럼 소수 둘째 자리가 흔한 이송이 다른 값으로 보였다
 * (F0.15 → F0.2, F0.12 → F0.1, F0.25 → F0.3 — 0으로 뭉개지는 것만 251차가 길이 자리로 막음). 이제 그 float32로 돌아가는 가장 짧은 십진(프로그램 글의 F 값)을
 * 길이 자리(mm 셋째·인치 넷째, 끝 0 없이)까지 — float32 찌꺼기(F50000.3 → 50000.30078…)는 보이지 않고, F1e12는 프로그램 값 그대로.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { moveSummary } from '../src/app/doc';
import { moveState } from '../src/app/doc-late';
import { plainText } from '../src/app/filetext';
import { setLengthUnits } from '../src/app/format';

type Nc = NonNullable<ReturnType<typeof parseForView>['nc']>;

const open = (text: string): Nc => parseForView('f.nc', new TextEncoder().encode(text)).nc!;
/** 그 줄(1부터 — 편집기 줄 번호)이 만든 첫 이동(moves.line은 0부터) */
const lineMove = (nc: Nc, line: number): number => {
  for (let i = 0; i < nc.moves.count; i++) if (nc.moves.line[i] === line - 1) return i;
  return -1;
};
/** 글에서 이송 낱말(「F…」 — 뒤 꼬리 (G93)·(G95) 포함) */
const feedWord = (s: string | undefined): string | undefined => s?.match(/ · (F\S+)/)?.[1];

const PER_REV = 'G21 G90 G95\nG0 X0 Y0 Z5\nS1000 M3\nG1 Z-1 F0.15\nG1 X10 F0.12\nG1 X20 F0.25\nM30\n';
const PER_MIN = 'G21 G90 G94\nG0 X0 Y0 Z5\nS1000 M3\nG1 Z-1 F1500.75\nG1 X10 F50000.3\nG1 X20 F1200\nG1 X30 F1000000000000\nM30\n';
const INV_TIME = 'G21 G90\nG0 X0 Y0 Z5\nS1000 M3\nG1 Z-1 F300\nG93 G1 X10 F0.125\nM30\n';
const INCH_REV = 'G20 G90 G95\nG0 X0 Y0 Z0.2\nS1000 M3\nG1 Z-0.1 F0.0045\nG1 X1 F0.012\nM30\n';

/** [이름, 프로그램, 단위, 줄, 상태 줄 이송 낱말, 이동 설명 이송 낱말] */
const CASES: readonly (readonly [string, string, 'mm' | 'inch', number, string, string])[] = [
  ['회당 이송 F0.15', PER_REV, 'mm', 4, 'F0.15(G95)', 'F0.15'],
  ['회당 이송 F0.12', PER_REV, 'mm', 5, 'F0.12(G95)', 'F0.12'],
  ['회당 이송 F0.25', PER_REV, 'mm', 6, 'F0.25(G95)', 'F0.25'],
  ['분당 이송 F1500.75', PER_MIN, 'mm', 4, 'F1,500.75', 'F1,500.75'],
  ['분당 이송 F50000.3(float32 찌꺼기 없음)', PER_MIN, 'mm', 5, 'F50,000.3', 'F50,000.3'],
  ['정수 이송 F1200(그대로)', PER_MIN, 'mm', 6, 'F1,200', 'F1,200'],
  ['터무니없는 이송 F1e12(프로그램 값)', PER_MIN, 'mm', 7, 'F1,000,000,000,000', 'F1,000,000,000,000'],
  ['정수 이송 F300(그대로)', INV_TIME, 'mm', 4, 'F300', 'F300'],
  ['역시간 F0.125', INV_TIME, 'mm', 5, 'F0.125(G93)', 'F0.125'],
  ['인치 회당 이송 F0.0045', INCH_REV, 'inch', 4, 'F0.0045(G95)', 'F0.0045'],
  ['인치 회당 이송 F0.012', INCH_REV, 'inch', 5, 'F0.012(G95)', 'F0.012'],
];

describe('382차 이송 글 자리 — 프로그램 F 값 그대로(소수 1자리로 반올림하지 않음)', () => {
  afterEach(() => setLengthUnits(undefined));

  it.each(CASES)('%s', (_name, text, units, line, wantState, wantSummary) => {
    const nc = open(text);
    setLengthUnits(units);
    const i = lineMove(nc, line);
    expect(i, `줄 ${line}의 이동`).toBeGreaterThanOrEqual(0);
    const st = moveState(nc, i, units);
    expect([feedWord(st?.motion), feedWord(plainText(moveSummary(nc, i)))]).toEqual([wantState, wantSummary]);
  });
});
