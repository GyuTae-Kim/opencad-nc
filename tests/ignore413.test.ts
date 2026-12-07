/**
 * 413차 — Siemens 「가공 모양에 영향 없는 낱말」 목록(`IGNORE_WORDS`)에 든 모양 쪽 낱말과 다른 방언의 보간 낱말이
 * 무엇을 그리는지 시험으로 본 결과(고치기 전 코드 — 셈 0이라 고치지 않고 가드로 굳힘):
 * - `POLY`(다항식 보간): 계수 `PO[축]=(…)`가 없으면 컨트롤러도 직선으로 가므로 무시가 맞다(그림이 POLY를 뺀 프로그램과 같고 경고 0).
 *   계수 꼴은 이미 「Siemens 낱말 'PO'은(는) 무시함」으로 알린다(414차부터 끝점·같은 블록의 뒤 낱말도 그림 — tests/poly414).
 * - `G642`(모서리 둥글리기)·`COMPCAD`(압축기): 허용 오차 안에서만 모양이 바뀌어 무시가 맞다(그림 같고 경고 0).
 * - 이미 알림: `TRANSMIT`·`INVCW`(「낱말 무시함」), `TRACYL(…)`(「부프로그램 … 찾지 못함」 — 414차부터 「낱말 무시함」),
 *   Fanuc `G12.1`·`G7.1`·`G2.4`·`G2.2`·`G3.1`(「지원하지 않는 G…」).
 * - 412차 남은 일: `G0` 뒤 `BSPLINE` 점은 빨리 감기로 이어진다(셈 3) — 「BSPLINE 무시함」 알림이 있어 고치지 않음.
 */
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

type P = { moves: { points: ArrayLike<number>; count: number; kind: ArrayLike<number> }; warnings?: string[]; warnItems?: { text: string }[] };
const strip = (w: string): string => w.replace(/^\d+번 줄: /, '');
const look = (p: P) => ({
  pts: Array.from(p.moves.points, (v) => Math.round(v * 1e4) / 1e4 + 0),
  kind: Array.from(p.moves.kind).slice(0, p.moves.count),
  n: p.moves.count,
  warns: (p.warnings ?? (p.warnItems ?? []).map((w) => w.text)).map(strip),
});
const siemens = (head: string, body: string[]) => look(parseSiemens(makeSource([head, ...body, 'M30'].join('\n') + '\n')) as unknown as P);
const fanuc = (body: string[]) => look(parseGcode(makeSource([...body, 'M30'].join('\n') + '\n')) as unknown as P);
const MILL = 'G17 G90 G71';
const TURN = 'G18 G90 G71';
const IGNORED = (w: string): string => `Siemens 낱말 '${w}'은(는) 무시함`;
const BASE = ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'X10 Y20', 'X30 Y10', 'G1 X40 Y10'];

describe('413차 — 모양을 바꾸지 않는 무시 낱말은 옛 동작(조용히)', () => {
  /** [이름, 낱말이 든 본문, 낱말을 뺀 본문] — 그림이 같고 경고 0 */
  const SAME: [string, string[], string[]][] = [
    ['POLY만(계수 없음 — 직선)', [...BASE.slice(0, 2), 'POLY', ...BASE.slice(2)], BASE],
    ['POLY를 이동 블록에', ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'POLY X10 Y20', 'X30 Y10', 'G1 X40 Y10'], BASE],
    ['G642 ADIS(모서리 둥글리기)', ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'G642 ADIS=0.5', 'X10', 'Y10', 'X0'], ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'X10', 'Y10', 'X0']],
    ['COMPCAD … COMPOF(압축기)', ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'COMPCAD', 'X10 Y1', 'X20 Y0', 'COMPOF'], ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'X10 Y1', 'X20 Y0']],
  ];
  it.each(SAME)('%s', (_name, withWord, without) => {
    const a = siemens(MILL, withWord);
    const b = siemens(MILL, without);
    expect(a.warns).toEqual([]);
    expect({ pts: a.pts, kind: a.kind, n: a.n }).toEqual({ pts: b.pts, kind: b.kind, n: b.n });
  });
});

describe('413차 — 모양을 바꾸는데 그리지 못하는 낱말은 이미 알림', () => {
  /** [이름, 실행, 경고에 든 글] */
  const ALERT: [string, () => ReturnType<typeof look>, string][] = [
    ['POLY PO[X]·PO[Y] 계수', () => siemens(MILL, ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'POLY PO[X]=(10,2,1) PO[Y]=(20,1.5) PL=1', 'PO[X]=(30,-1) PO[Y]=(10,0.5)', 'G1 X40 Y10']), IGNORED('PO')],
    ['POLY PO[X] 한 축 + Y', () => siemens(MILL, ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'POLY', 'PO[X]=(10,2) Y20', 'G1 X40 Y10']), IGNORED('PO')],
    ['POLY PO 끝점만', () => siemens(MILL, ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'POLY', 'PO[X]=(10) PO[Y]=(20)', 'G1 X40 Y10']), IGNORED('PO')],
    ['TRANSMIT', () => siemens(TURN, ['G0 X40 Z5', 'TRANSMIT', 'G1 X20 Y0 F100', 'Y10', 'X-20', 'TRAFOOF']), IGNORED('TRANSMIT')],
    ['TRACYL(40)', () => siemens(TURN, ['G0 X40 Z5', 'TRACYL(40)', 'G1 Y0 Z-10 F100', 'Y20', 'TRAFOOF']), 'TRACYL'],
    ['INVCW', () => siemens(MILL, ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'INVCW X10 Y5 I=AC(0) J=AC(0) CR=5', 'G1 X20']), IGNORED('INVCW')],
    ['G0 뒤 BSPLINE 점(빨리 감기로 이음)', () => siemens(MILL, ['G0 X0 Y0 Z5', 'BSPLINE', 'X10 Y20', 'X20 Y-10', 'X30 Y10']), IGNORED('BSPLINE')],
    ['Fanuc G12.1(극좌표 보간)', () => fanuc(['G18 G21 G40', 'T0101', 'G0 X40 Z5', 'G12.1', 'G1 X20 C0 F100', 'C10', 'X-20', 'G13.1']), '지원하지 않는 G12.1'],
    ['Fanuc G7.1(원통 보간)', () => fanuc(['G18 G21', 'T0101', 'G0 X40 Z5', 'G7.1 C20', 'G1 Z-10 C0 F100', 'C90', 'G7.1 C0']), '지원하지 않는 G7.1'],
    ['Fanuc G2.4(3차원 원호)', () => fanuc(['G17 G90 G21', 'G0 X0 Y0 Z0', 'G2.4 X5 Y5 Z5 F100', 'X10 Y0 Z0']), '지원하지 않는 G2.4'],
    ['Fanuc G2.2(인벌류트)', () => fanuc(['G17 G90 G21', 'G0 X0 Y0', 'G2.2 X10 Y5 I-5 J0 R2 F100']), '지원하지 않는 G2.2'],
    ['Fanuc G3.1',() => fanuc(['G17 G90 G21', 'G0 X0 Y0', 'G3.1 X10 Y0 R5 F100']), '지원하지 않는 G3.1'],
  ];
  it.each(ALERT)('%s', (_name, run, want) => {
    expect(run().warns.join('\n')).toContain(want);
  });
});
