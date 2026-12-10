/**
 * 494차 — README 「근거 못 찾음」 두 줄을 설명서 근거로 풂.
 * A. Heidenhain 사이클 221(직교 패턴)의 열 수 Q242·줄 수 Q243이 1 밑·소수이면 경고 없이 1로 올리거나 반올림해 그리던 것에
 *    알림을 더함(그림은 그대로 — 447차 Q241 꼴). 근거: 글로 읽히는 판(TNC 410 사용 설명서 인쇄 161쪽)은 「Number of columns Q242:
 *    Number of machining operations on a line」·「Number of lines Q243: Number of passes」뿐이고 입력 범위 줄이 없어, 같은 「가공 수」
 *    셈 값인 자매 사이클 220의 Q241(「Input range 1 to 99999」 — iTNC 530 사이클 설명서 글 판 6.2절 174쪽)과 같게 봄(결정 12-11 — 원칙).
 *    99999 넘음은 Q241처럼 이동 한도 시험 길이라 그대로.
 * B. 평문 번호 없는 `TOOL CALL Z S…`의 축을 넷째 낱말에서만 읽어 작업 평면이 바뀌지 않던 것. 근거: TNC 410 사용 설명서 5.1절
 *    「Programmed change」(인쇄 44쪽) — 공구 번호 물음(「Tool number ?」)을 NO ENT로 건너뛰고 축 물음(「Working spindle axis X/Y/Z ?」)·
 *    회전수 물음을 따로 받는다. 번호를 건너뛴 블록의 셋째 낱말 X·Y·Z는 주축 축 — 공구는 그대로, 평면만 그 축으로.
 * 그림은 구멍 자리(A)·이동 끝점·이동마다 공구·원호 평면·중심(B — 번호 든 같은 프로그램과 견줌)으로 센다.
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../../src/heidenhain';
import { moveEnd } from '../../src/model';
import { translate } from '../../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const round = (n: number): number => Number(n.toFixed(6)) + 0;

const pgm221 = (cols: string, rows: string): string => `0 BEGIN PGM P MM
1 TOOL CALL 1 Z S2000 F100
2 CYCL DEF 200 DRILLING ~
    Q200=+2 ;SET-UP CLEARANCE ~
    Q201=-5 ;DEPTH ~
    Q206=+100 ;FEED RATE FOR PLNGNG ~
    Q202=+5 ;PLUNGING DEPTH ~
    Q203=+0 ;SURFACE COORDINATE ~
    Q204=+20 ;2ND SET-UP CLEARANCE
3 CYCL DEF 221 CARTESIAN PATTERN ~
    Q225=+10 ;STARTNG PNT 1ST AXIS ~
    Q226=+5 ;STARTNG PNT 2ND AXIS ~
    Q237=+30 ;SPACING IN 1ST AXIS ~
    Q238=+20 ;SPACING IN 2ND AXIS ~
    Q242=${cols} ;NUMBER OF COLUMNS ~
    Q243=${rows} ;NUMBER OF LINES ~
    Q224=+0 ;ANGLE OF ROTATION
4 L X+0 Y+0 FMAX
5 END PGM P MM
`;
const runA = (cols: string, rows: string) => {
  const q = parseHeidenhain(pgm221(cols, rows));
  const tops: number[][] = [];
  for (let i = 0; i < q.holes.count; i++) tops.push([q.holes.top[i * 3]!, q.holes.top[i * 3 + 1]!].map((v) => Math.round(v * 1000) / 1000));
  return { warns: texts(q.warningItems), tops };
};
const colLow = (v: string): string => `CYCL DEF 221: 열 수 Q242가 1보다 작아(${v}) 1로 읽음`;
const colFrac = (v: string): string => `CYCL DEF 221: 열 수 Q242가 정수가 아니어서(${v}) 반올림해 읽음`;
const rowLow = (v: string): string => `CYCL DEF 221: 줄 수 Q243이 1보다 작아(${v}) 1로 읽음`;
const rowFrac = (v: string): string => `CYCL DEF 221: 줄 수 Q243이 정수가 아니어서(${v}) 반올림해 읽음`;
const ONE = [[10, 5]];
const THREE_COLS = [
  [10, 5],
  [40, 5],
  [70, 5],
];
const TWO_ROWS = [
  [10, 5],
  [10, 25],
];

describe('494차 A — 사이클 221 열 수 Q242·줄 수 Q243의 1 밑·소수는 알림(그림 그대로)', () => {
  it('A1 Q242=0은 한 열로 읽고 알림', () => {
    expect(runA('+0', '+1')).toEqual({ warns: [colLow('0')], tops: ONE });
  });

  it('A2 Q242=2.6은 반올림한 세 열로 읽고 알림', () => {
    expect(runA('+2.6', '+1')).toEqual({ warns: [colFrac('2.6')], tops: THREE_COLS });
  });

  it('A3 Q243=-2는 한 줄로 읽고 알림', () => {
    expect(runA('+1', '-2')).toEqual({ warns: [rowLow('-2')], tops: ONE });
  });

  it('A4 Q243=1.5는 반올림한 두 줄로 읽고 알림', () => {
    expect(runA('+1', '+1.5')).toEqual({ warns: [rowFrac('1.5')], tops: TWO_ROWS });
  });

  it('A5 그림은 전과 같음 — 1 밑은 하나, 소수는 반올림', () => {
    expect(runA('+0', '+1').tops).toEqual(ONE);
    expect(runA('+2.6', '+1').tops).toEqual(THREE_COLS);
    expect(runA('+1', '-2').tops).toEqual(ONE);
    expect(runA('+1', '+1.5').tops).toEqual(TWO_ROWS);
  });

  it('A6 1 이상 정수는 바뀜 없음·알림 없음(가드)', () => {
    const r = runA('+3', '+2');
    expect(r.warns).toEqual([]);
    expect(r.tops).toEqual([...THREE_COLS, [10, 25], [40, 25], [70, 25]]);
  });

  it('A7 새 알림을 옮기면 네 언어 모두 한글 0', () => {
    for (const w of [colLow('0'), colFrac('2.6'), rowLow('-2'), rowFrac('1.5')]) for (const l of LANGS) expect(translate(w, l), `${l} ${w}`).not.toMatch(/[가-힣]/);
    expect(translate(colLow('0'), 'en')).toBe('CYCL DEF 221: number of columns Q242 (0) below 1, read as 1');
    expect(translate(colFrac('2.6'), 'en')).toBe('CYCL DEF 221: number of columns Q242 (2.6) not a whole number, rounded');
    expect(translate(rowLow('-2'), 'en')).toBe('CYCL DEF 221: number of lines Q243 (-2) below 1, read as 1');
    expect(translate(rowFrac('1.5'), 'en')).toBe('CYCL DEF 221: number of lines Q243 (1.5) not a whole number, rounded');
  });
});

/** 축마다 그 평면의 원호 셋(앞 자리 → 중심 → 반원) */
const ARC: Record<string, string[]> = {
  Z: ['L X+10 Y+0 F100', 'CC X+0 Y+0', 'C X-10 Y+0 DR+'],
  Y: ['L X+10 Z+0 F100', 'CC X+0 Z+0', 'C X-10 Z+0 DR+'],
  X: ['L Y+10 Z+0 F100', 'CC Y+0 Z+0', 'C Y-10 Z+0 DR+'],
};
const pgmB = (first: string, second: string, arc: string[]): string =>
  ['0 BEGIN PGM P MM', `1 ${first}`, '2 L X+0 Y+0 Z+0 FMAX', `3 ${second}`, ...arc.map((s, i) => `${4 + i} ${s}`), `${4 + arc.length} END PGM P MM`].join('\n') + '\n';
const runB = (first: string, second: string, arc: string[]) => {
  const p = parseHeidenhain(pgmB(first, second, arc));
  const ends: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) ends.push(Array.from(moveEnd(p.moves, i), round));
  return {
    warns: texts(p.warningItems),
    ends,
    tools: Array.from(p.moves.tool),
    planes: Array.from(p.arcs.plane),
    centers: Array.from(p.arcs.center, round),
  };
};
type RunB = ReturnType<typeof runB>;
const onPlane = (r: RunB, plane: number): boolean => r.planes.length > 0 && r.planes.every((v) => v === plane);

describe('494차 B — 번호 없는 TOOL CALL의 셋째 낱말 X·Y·Z는 주축 축', () => {
  it('B1 `TOOL CALL Y S500`(앞 Z)은 번호 든 `TOOL CALL 1 Y S500`과 같은 그림(평면 1·공구 그대로)', () => {
    const r = runB('TOOL CALL 1 Z S2000', 'TOOL CALL Y S500', ARC.Y!);
    expect(r).toEqual(runB('TOOL CALL 1 Z S2000', 'TOOL CALL 1 Y S500', ARC.Y!));
    expect(onPlane(r, 1)).toBe(true);
    expect(r.tools.every((t) => t === 1)).toBe(true);
  });

  it('B2 `TOOL CALL X S500`(앞 Z)은 번호 든 짝과 같은 그림(평면 2)', () => {
    const r = runB('TOOL CALL 1 Z S2000', 'TOOL CALL X S500', ARC.X!);
    expect(r).toEqual(runB('TOOL CALL 1 Z S2000', 'TOOL CALL 1 X S500', ARC.X!));
    expect(onPlane(r, 2)).toBe(true);
  });

  it('B3 `TOOL CALL Z S800`(앞 Y)은 평면 0으로 돌아옴', () => {
    const r = runB('TOOL CALL 1 Y S2000', 'TOOL CALL Z S800', ARC.Z!);
    expect(r).toEqual(runB('TOOL CALL 1 Y S2000', 'TOOL CALL 1 Z S800', ARC.Z!));
    expect(onPlane(r, 0)).toBe(true);
  });

  it('B4 번호·축을 모두 건너뛴 `TOOL CALL S500`은 평면 그대로(가드)', () => {
    const r = runB('TOOL CALL 1 Z S2000', 'TOOL CALL S500', ARC.Z!);
    expect(onPlane(r, 0)).toBe(true);
    expect(r.tools.every((t) => t === 1)).toBe(true);
  });

  it('B5 번호 든 `TOOL CALL 2 Y S500`은 전과 같이 평면 1·공구 2(가드)', () => {
    const r = runB('TOOL CALL 1 Z S2000', 'TOOL CALL 2 Y S500', ARC.Y!);
    expect(onPlane(r, 1)).toBe(true);
    expect(r.tools.at(-1)).toBe(2);
  });
});
