/**
 * 415차 가드.
 * (가) Fanuc 선반 극좌표 보간 G112·G113: Y 낱말 없는 선반 꼴(G18·T0101·X·Z·C)이 선반 점수 3이면 G112가 Haas 표지로 잡혀
 * Haas 밀링으로 읽히고, G113이 `G154 P4`(좌표계 #10)로 읽혀 「G54.1 P4 오프셋 값을 몰라 G54.1 P3와(과) 같은 원점으로 그림」이라는
 * 엉뚱한 알림이 나왔다(그림은 같음). 415차부터 Y 낱말이 없으면 G112·G113을 Haas 표지로 보지 않아, 같은 뜻 G12.1·G13.1과
 * 선반 모드의 G112·G113처럼 「지원하지 않는 G112」·「지원하지 않는 G113」으로 알린다(극좌표 보간은 X·C 이동의 모양을 바꾸는데 그리지 못함).
 * Haas 밀링(Y 있음·HAAS 머리)의 G112·G113 = 좌표계 #9·#10, `G154 P4`·`G54.1 P4`·`G54.1 P48` 알림은 그대로.
 * (나) Siemens `skipValue`: 무시하는 낱말·대입의 값을 못 읽으면(`(1,2)`·`CTRANS(X,10)` 등) 줄 끝까지 건너뛰어 같은 블록의
 * 뒤 낱말을 말없이 잃었다(경고는 「낱말/대입 무시함」 하나). 415차부터 그 값만 건너뛰고 뒤 낱말을 그린다(경고 글 그대로),
 * 닫히지 않은 괄호는 「읽을 수 없는 블록」(414차 PO와 같은 `) 없음`).
 */
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

type P = {
  moves: { points: ArrayLike<number>; count: number };
  warnings?: string[];
  warnItems?: { text: string }[];
  notices?: { kind: string; dialect?: string }[];
};
const strip = (w: string): string => w.replace(/^\d+번 줄: /, '');
const look = (p: P) => ({
  pts: Array.from(p.moves.points, (v) => Math.round(v * 1e4) / 1e4 + 0).slice(0, p.moves.count * 3 + 3),
  warns: (p.warnings ?? (p.warnItems ?? []).map((w) => w.text)).map(strip),
  haas: (p.notices ?? []).some((n) => n.kind === 'dialect' && n.dialect === 'haas'),
});
const gc = (lines: string[], opts?: Record<string, unknown>) =>
  look(parseGcode(makeSource([...lines, 'M30'].join('\n') + '\n'), opts as never) as unknown as P);
const UNKNOWN = (g: string): string => `지원하지 않는 ${g}`;
const WCS = (a: string, b: string): string => `${a} 오프셋 값을 몰라 ${b}와(과) 같은 원점으로 그림`;

const TURN_HEAD = ['G18 G21 G99', 'T0101'];
const TURN_MID = ['G1 X20 C0 F0.1', 'C10', 'X0 C10'];
const turn = (head: string[], a: string, b: string) => ({
  with: [...head, 'G0 X40 Z2', a, ...TURN_MID, b, 'G0 X50 Z50'],
  without: [...head, 'G0 X40 Z2', ...TURN_MID, 'G0 X50 Z50'],
});
const MILL_BODY = (head: string[], a: string, b: string) => [...head, 'G0 X0 Y0 Z5', 'G1 Z0 F100', a, 'G1 X10 Y10', b, 'G1 X20 Y0'];
const wcsBody = (head: string[], a: string, b: string) => [...head, 'G0 X0 Y0 Z5', 'G1 Z0 F100', 'G1 X10', a, 'G1 X20', b, 'G1 X30'];

describe('415차 (가) Fanuc 선반 G112·G113 — 엉뚱한 좌표계 알림 대신 「지원하지 않는 G…」', () => {
  const t = turn(TURN_HEAD, 'G112', 'G113');
  it.each([
    ['선택 없음', undefined],
    ["lathe 'auto'(앱 길)", { lathe: 'auto' }],
  ])('Y 없는 선반 꼴(선반 점수 3) — %s', (_n, o) => {
    const r = gc(t.with, o);
    expect(r.warns).toContain(UNKNOWN('G112'));
    expect(r.warns).toContain(UNKNOWN('G113'));
    expect(r.warns.filter((w) => w.includes('오프셋 값을 몰라'))).toEqual([]);
    expect(r.haas).toBe(false);
    expect(r.pts).toEqual(gc(t.without, o).pts);
  });
  it('선반 모드를 고르면 방언 띠도 Haas가 아니다(알림은 전처럼 「지원하지 않는 G…」)', () => {
    const r = gc(t.with, { lathe: true });
    expect(r.haas).toBe(false);
    expect(r.warns).toEqual([UNKNOWN('G112'), '회전축(A·B·C)은 무시함 (모두 3번)', UNKNOWN('G113')]);
  });
  it('같은 뜻 G12.1·G13.1과 선반 점수 4 이상 꼴은 전과 같다', () => {
    const g12 = turn(TURN_HEAD, 'G12.1', 'G13.1');
    expect(gc(g12.with, { lathe: 'auto' }).warns).toEqual([UNKNOWN('G12.1'), '회전축(A·B·C)은 무시함 (모두 3번)', UNKNOWN('G13.1')]);
    const css = turn([...TURN_HEAD, 'G96 S200'], 'G112', 'G113');
    // 524차: X0까지 오가는 이동은 가운데서 10000rpm에 닿아(최고 회전수 G50 S 없음) 알린다 — 전에는 평균 지름의 회전수만 봤다
    const cap = 'G96 주속 일정에 최고 회전수(G50 S·G96 D·LIMS)가 없어 10000rpm으로 자름 (모두 3번)';
    expect(gc(css.with, { lathe: 'auto' }).warns).toEqual([cap, UNKNOWN('G112'), '회전축(A·B·C)은 무시함 (모두 3번)', UNKNOWN('G113')]);
    const haasLathe = turn(['(HAAS ST10)', ...TURN_HEAD, 'G96 S200'], 'G112', 'G113');
    const h = gc(haasLathe.with, { lathe: 'auto' });
    expect(h.haas).toBe(true);
    expect(h.warns).toEqual([cap, UNKNOWN('G112'), '회전축(A·B·C)은 무시함 (모두 3번)', UNKNOWN('G113')]);
  });
});

describe('415차 (가) 대조 — 진짜 Haas 좌표계 알림은 그대로', () => {
  it.each([
    ['Y 있는 밀링 꼴 G112·G113(Haas 밀링 좌표계 #9·#10)', MILL_BODY(['G17 G21 G90'], 'G112', 'G113'), WCS('G54.1 P3', 'G54'), WCS('G54.1 P4', 'G54')],
    ['(HAAS VF2) 밀링 G112·G113', MILL_BODY(['(HAAS VF2)', 'G17 G21 G90'], 'G112', 'G113'), WCS('G54.1 P3', 'G54'), WCS('G54.1 P4', 'G54')],
    ['G154 P3 → G154 P4', wcsBody(['G17 G21 G90', 'G154 P3'], 'G154 P4', 'G154 P3'), WCS('G54.1 P4', 'G54.1 P3')],
    ['G54 → G54.1 P4', wcsBody(['G17 G21 G90', 'G54'], 'G54.1 P4', 'G54'), WCS('G54.1 P4', 'G54')],
    ['G54 → G54.1 P48', wcsBody(['G17 G21 G90', 'G54'], 'G54.1 P48', 'G54'), WCS('G54.1 P48', 'G54')],
  ] as [string, string[], ...string[]][])('%s', (_n, lines, ...warn) => {
    // 523차: G112 앞에 절대 좌표로 자리를 잡은 두 꼴은 기준이 전원을 켠 그대로의 G54
    for (const o of [undefined, { lathe: 'auto' }]) expect(gc(lines, o).warns).toEqual(warn);
  });
  it('다른 Haas 표지(G110)가 있는 선반 꼴은 전처럼 Haas 좌표계로 읽는다', () => {
    const r = gc(turn(TURN_HEAD, 'G110', 'G111').with, { lathe: 'auto' });
    expect(r.haas).toBe(true);
    expect(r.warns).toEqual([WCS('G54.1 P1', 'G54'), '회전축(A·B·C)은 무시함 (모두 3번)', WCS('G54.1 P2', 'G54')]);
  });
});

const sie = (line: string) =>
  look(
    parseSiemens(
      makeSource(['G17 G90 G71', 'G0 X0 Y0 Z5', 'G1 Z0 F100', line, 'G1 X40 Y10', 'M30'].join('\n') + '\n'),
    ) as unknown as P,
  );
const HEAD_PTS = [0, 0, 5, 0, 0, 0];
const DRAWN = [...HEAD_PTS, 10, 20, 0, 40, 10, 0];
const FA = "Siemens 낱말 'FA'은(는) 무시함";
const TCDP = '$TC_DP6: 첨자가 [공구 번호, 날 번호] 꼴이 아님 — 무시함';
// 542차: 배열 꼴 시스템 변수 대입도 $MN_FOO=와 같은 글(전에는 「Siemens 낱말 '$P_UIFR'은(는) 무시함」)
const UIFR = '시스템 변수 $P_UIFR 대입은 무시함';
const MN = '시스템 변수 $MN_FOO 대입은 무시함';

describe('415차 (나) Siemens 무시하는 값을 못 읽어도 같은 블록의 뒤 낱말을 그린다', () => {
  it.each([
    ['FA[X]=(1,2) X10 Y20', FA],
    ['FA[X]=FOO(3) X10 Y20', FA],
    ['X10 FA[X]=(1,2) Y20', FA],
    ['$TC_DP6[1]=(1,2) X10 Y20', TCDP],
    // 556차: 이동만 적은 `$P_UIFR[1]=CTRANS(X,10)`은 읽게 되어(tests/siemens.test.ts) 회전이 든 꼴로
    ['$P_UIFR[1]=CTRANS(X,10):CROT(Z,45) X10 Y20', UIFR],
    ['$P_UIFR[1]=CTRANS(X, 10):CROT(Z, 45) X10 Y20', UIFR],
    ['$MN_FOO=(1,2) X10 Y20', MN],
    ['$MN_FOO=CTRANS(X,10) X10 Y20', MN],
    ['$MN_FOO=CTRANS(X,10):CROT(Z,45) X10 Y20', MN],
    ['X10 $MN_FOO=CTRANS(X,10) Y20', MN],
  ])('%s', (line, warn) => {
    const r = sie(line);
    expect(r.pts).toEqual(DRAWN);
    expect(r.warns).toEqual([warn]);
  });
  it.each([
    ['FA[X]=100 X10 Y20', FA],
    ['$TC_DP6[1]=5 X10 Y20', TCDP],
    ['$MN_FOO=1 X10 Y20', MN],
    ['X10 Y20 $MN_FOO=CTRANS(X,10)', MN],
  ])('값을 읽는 꼴·뒤에 낱말 없는 꼴은 전과 같다 — %s', (line, warn) => {
    const r = sie(line);
    expect(r.pts).toEqual(DRAWN);
    expect(r.warns).toEqual([warn]);
  });
  it.each(['FA[X]=(1,2 X10 Y20', '$MN_FOO=CTRANS(X,10 X10 Y20'])('닫히지 않은 괄호는 읽을 수 없는 블록 — %s', (line) => {
    const r = sie(line);
    expect(r.pts).toEqual([...HEAD_PTS, 40, 10, 0]);
    expect(r.warns.filter((w) => w.startsWith('읽을 수 없는 블록') && w.includes(') 없음')).length).toBe(1);
  });
  it('정말 읽을 수 없는 글자는 전처럼 블록을 뺀다', () => {
    const r = sie('X10 Y20 )(');
    expect(r.pts).toEqual([...HEAD_PTS, 40, 10, 0]);
    expect(r.warns).toEqual(["읽을 수 없는 블록 — 알 수 없는 글자 ')'"]);
  });
});
