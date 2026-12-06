/**
 * Heidenhain 싱글 립 깊은 구멍 드릴 사이클 241(SINGLE-LIP DEEP-HOLE DRILLING)(367차) — HEIDENHAIN iTNC 530 사이클 프로그래밍 설명서
 * (SW 60642x-04 SP8, 문서 670388-25) 3.10절 98~100쪽대로:
 * 98쪽 차례 — ① 공구 축으로 급속(FMAX) 공작물 윗면 위 안전 거리 Q200 ② 정한 위치 잡기 이송으로 「깊어진 시작점 위 안전 거리」
 * ③ 이송 F(Q206)로 깊이 ④ 바닥 머무름 Q211 ⑤ 물러남 이송으로 안전 거리, 2차 안전 거리까지 급속 / 깊이 부호가 가공 방향 /
 * 99쪽 매개변수 — Q379 깊어진 시작점(윗면 기준 증분)·Q253 위치 잡기 이송(Q379 ≠ 0일 때만)·Q208 물러남 이송(0이면 Q206으로) /
 * 100쪽 — Q426~Q430 회전 방향·속도·절삭유 M(길에 영향 없음)·Q435 머무름 깊이·예(아래 C241이 그 예의 값).
 * 정해 그린 것: Q208이 99999 이상이면 급속(다른 사이클의 Q208 꼴), Q253이 0·없음·99999 이상이면 급속, 깊어진 시작점이 바닥보다 깊으면 바닥에서 멈춤,
 * Q435 머무름 깊이는 같은 직선 위라 나누지 않음.
 * 모두 직접 만든 작은 합성 프로그램
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import { MOVE_DRILL, MOVE_KIND_NAMES, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
type Opt = { start?: number; pre?: number; ret?: number; depth?: number };
const C241 = (o: Opt = {}): string =>
  `CYCL DEF 241 SINGLE-LIP D.H.DRLNG ~\n Q200=2 ;SET-UP CLEARANCE ~\n Q201=${o.depth ?? -80} ;DEPTH ~\n Q206=150 ;FEED RATE FOR PLNGNG ~\n` +
  ` Q211=0.25 ;DWELL TIME AT DEPTH ~\n Q203=+100 ;SURFACE COORDINATE ~\n Q204=50 ;2ND SET-UP CLEARANCE ~\n Q379=${o.start ?? 7.5} ;STARTING POINT ~\n` +
  ` Q253=${o.pre ?? 750} ;F PRE-POSITIONING ~\n Q208=${o.ret ?? 1000} ;RETRACTION FEED RATE ~\n Q426=3 ;DIR. OF SPINDLE ROT. ~\n` +
  ` Q427=25 ;ROT. SPEED INFEED/OUT ~\n Q428=500 ;DRILLING SPEED ~\n Q429=8 ;COOLANT ON ~\n Q430=9 ;COOLANT OFF ~\n Q435=0 ;DWELL DEPTH`;
const prog = (cyc: string, call = '6 CYCL CALL'): NcProgram =>
  parseHeidenhain(`0 BEGIN PGM DEEP MM
1 TOOL DEF 1 L+0 R+4
2 TOOL CALL 1 Z S500 F500
3 L X+10 Y+20 Z+150 R0 FMAX
5 ${cyc}
${call}
9 L Z+200 FMAX
10 END PGM DEEP MM
`);
/** 첫 드릴 이동을 낸 블록(사이클을 부른 블록)의 이동: [꼴, 끝점 xyz, 이송(급속은 'FMAX')] */
const callMoves = (p: NcProgram): (string | number)[][] => {
  const m = p.moves;
  const at = [...Array(m.count).keys()].find((i) => m.kind[i] === MOVE_DRILL);
  if (at === undefined) return [];
  const out: (string | number)[][] = [];
  for (let i = 0; i < m.count; i++) {
    if (m.line[i] !== m.line[at]) continue;
    out.push([MOVE_KIND_NAMES[m.kind[i]!]!, ...moveEnd(m, i).map(r3), m.kind[i] === MOVE_RAPID ? 'FMAX' : r3(m.feed[i]!)]);
  }
  return out;
};
const holeAt = (p: NcProgram, k: number): number[][] => [
  [...p.holes.top.slice(k * 3, k * 3 + 3)].map(r3),
  [...p.holes.bottom.slice(k * 3, k * 3 + 3)].map(r3),
];

describe('Heidenhain 싱글 립 깊은 구멍 드릴 241(iTNC 530 사이클 설명서 3.10절)', () => {
  it('설명서 예(100쪽): 안전 거리까지 급속 → Q253으로 깊어진 시작점 위 안전 거리 → Q206으로 깊이 → Q211 머무름 → Q208로 안전 거리 → 2차 안전 거리', () => {
    const p = prog(C241());
    expect(p.warnings).toEqual([]);
    // 윗면 100 · 안전 거리 2 → 102, 깊어진 시작점 100 − 7.5 위 안전 거리 → 94.5, 바닥 100 − 80 = 20, 2차 안전 거리 100 + 50
    expect(callMoves(p)).toEqual([
      ['rapid', 10, 20, 102, 'FMAX'],
      ['feed', 10, 20, 94.5, 750],
      ['drill', 10, 20, 20, 150],
      ['feed', 10, 20, 102, 1000],
      ['rapid', 10, 20, 150, 'FMAX'],
    ]);
    expect(p.holes.count).toBe(1);
    expect(holeAt(p, 0)).toEqual([
      [10, 20, 102],
      [10, 20, 20],
    ]);
    expect(p.stats.dwellTime).toBeCloseTo(0.25, 6);
  });

  it('Q379 = 0이면 위치 잡기 이동 없이 안전 거리에서 바로 뚫음(99쪽 — Q253은 Q379 ≠ 0일 때만)', () => {
    expect(callMoves(prog(C241({ start: 0 })))).toEqual([
      ['rapid', 10, 20, 102, 'FMAX'],
      ['drill', 10, 20, 20, 150],
      ['feed', 10, 20, 102, 1000],
      ['rapid', 10, 20, 150, 'FMAX'],
    ]);
  });

  it('물러남: Q208 = 0이면 뚫는 이송 Q206(99쪽), 99999면 급속', () => {
    expect(callMoves(prog(C241({ ret: 0 })))[3]).toEqual(['feed', 10, 20, 102, 150]);
    expect(callMoves(prog(C241({ ret: 99999 })))[3]).toEqual(['rapid', 10, 20, 102, 'FMAX']);
    // 위치 잡기 이송이 99999 이상이면 급속
    expect(callMoves(prog(C241({ pre: 99999 })))[1]).toEqual(['rapid', 10, 20, 94.5, 'FMAX']);
  });

  it('M99로 두 자리에서 부르면 구멍 둘, 「지원하지 않음」 알림 없음', () => {
    const p = prog(C241(), '6 L X+10 Y+20 R0 FMAX M99\n7 L X+40 Y+20 R0 FMAX M99');
    expect(p.warnings).toEqual([]);
    expect(p.holes.count).toBe(2);
    expect(holeAt(p, 1)).toEqual([
      [40, 20, 102],
      [40, 20, 20],
    ]);
  });

  it('DIN/ISO G241 · G79도 평문과 같은 길', () => {
    const iso = parseHeidenhain(`%DEEP G71 *
N10 G99 T1 L+0 R+4 *
N20 T1 G17 S500 *
N30 G00 G40 G90 X+10 Y+20 Z+150 *
N40 G241 Q200=2 Q201=-80 Q206=150 Q211=0.25 Q203=+100 Q204=50 Q379=7.5 Q253=750 Q208=1000 Q435=0 *
N50 G79 *
N60 G00 Z+200 *
N99999999 %DEEP G71 *
`);
    expect(iso.warnings).toEqual([]);
    expect(callMoves(iso)).toEqual(callMoves(prog(C241())));
  });
});
