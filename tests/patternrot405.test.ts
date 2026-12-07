/**
 * 405차: Heidenhain PATTERN DEF의 고를 값(ROW·PAT의 ROT·ROTX·ROTY, CIRC·PITCHCIRC의 START, 요소의 Z, POS의 IZ)을
 * 적었는데 값을 읽지 못하면(`ROT`·`ROT+` 꼴) `?? 0`으로 말없이 0이 되어, 그 요소가 0도·0 높이 자리에 경고 없이 그려졌다.
 * 꼭 있는 값(X·Y·D·NUM 등)을 읽지 못한 때처럼 그 요소를 빼고 있는 경고로 알린다(사전 바꿈 0).
 * 안 적은 고를 값은 0(뜻이 정해진 기본 — 옛 동작), ROTX·ROTY만 적은 것은 ROT을 적은 것이 아니다.
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const DRILL = `CYCL DEF 200 DRILLING ~
  Q200=+2 ;SET-UP CLEARANCE ~
  Q201=-5 ;DEPTH ~
  Q206=+150 ;FEED RATE FOR PLNGNG ~
  Q202=+5 ;PLUNGING DEPTH ~
  Q210=+0 ;DWELL TIME AT TOP ~
  Q203=+0 ;SURFACE COORDINATE ~
  Q204=+10 ;2ND SET-UP CLEARANCE ~
  Q211=+0 ;DWELL TIME AT DEPTH`;

/** 요소 하나 뒤에 POS1(X+5 Y+5 Z+0)을 둔 패턴을 부른 결과 — 구멍 윗점의 X·Y와 경고(줄 번호 뺌) */
const run = (el: string): { xy: number[][]; warns: string[] } => {
  const p = parseHeidenhain(
    `0 BEGIN PGM PAT MM\n1 TOOL CALL 1 Z S5000\n2 L X+0 Y+0 Z+50 R0 FMAX\n3 ${DRILL}\n4 PATTERN DEF ~\n  ${el} ~\n  POS1( X+5 Y+5 Z+0 )\n5 CYCL CALL PAT F1000\n99 END PGM PAT MM\n`,
  );
  const xy: number[][] = [];
  for (let i = 0; i < p.holes.count; i++) xy.push([0, 1].map((a) => r3(p.holes.top[i * 3 + a]!)));
  return { xy, warns: p.warnings.map((w) => w.replace(/^\d+번 줄: /, '')) };
};
const SKIP = (kind: string): string => `PATTERN DEF ${kind}: 값이 모자라거나 맞지 않아 그 자리는 빼고 그림`;
/** 그 요소는 빼고(뒤 POS 하나만) 있는 경고 하나 */
const skipped = (el: string, kind: string): void => {
  expect(run(el)).toEqual({ xy: [[5, 5]], warns: [SKIP(kind)] });
};

describe('405차 PATTERN DEF 고를 값을 적었는데 읽지 못하면 — 말없이 0으로 그리지 않고 그 요소를 빼고 알림', () => {
  it('ROW·PAT의 ROT·ROTX·ROTY: 값 없는 낱말·부호만 있는 낱말', () => {
    skipped('ROW1( X+10 Y+5 D+8 NUM3 ROT Z+0 )', 'ROW');
    skipped('ROW1( X+10 Y+5 D+8 NUM3 ROT+ Z+0 )', 'ROW');
    skipped('PAT1( X+0 Y+0 DX+10 DY+20 NUMX2 NUMY2 ROT ROTX+0 ROTY+0 Z+0 )', 'PAT');
    skipped('PAT1( X+0 Y+0 DX+10 DY+20 NUMX2 NUMY2 ROT+0 ROTX ROTY+0 Z+0 )', 'PAT');
    skipped('PAT1( X+0 Y+0 DX+10 DY+20 NUMX2 NUMY2 ROT+0 ROTX+0 ROTY- Z+0 )', 'PAT');
  });

  it('CIRC·PITCHCIRC의 START, 요소의 Z, POS의 IZ도 같은 꼴', () => {
    skipped('CIRC1( X+50 Y+50 D40 START NUM4 Z+0 )', 'CIRC');
    skipped('PITCHCIRC1( X+0 Y+0 D20 START+ STEP+30 NUM3 Z+0 )', 'PITCHCIRC');
    skipped('ROW1( X+10 Y+5 D+8 NUM3 ROT+90 Z )', 'ROW');
    skipped('POS1( X+1 Y+1 Z )', 'POS');
    expect(run('POS1( X+1 Y+1 Z+0 ) ~\n  POS1( IX+1 IY+1 IZ )')).toEqual({ xy: [[1, 1], [5, 5]], warns: [SKIP('POS')] });
  });

  it('안 적은 고를 값은 0(옛 동작), 읽은 값은 그대로 — ROTX·ROTY만 적은 것은 ROT 없음', () => {
    expect(run('ROW1( X+10 Y+5 D+8 NUM3 Z+0 )')).toEqual({ xy: [[10, 5], [18, 5], [26, 5], [5, 5]], warns: [] });
    expect(run('ROW1( X+10 Y+5 D+8 NUM3 ROT+90 Z+0 )')).toEqual({ xy: [[10, 5], [10, 13], [10, 21], [5, 5]], warns: [] });
    expect(run('PAT1( X+0 Y+0 DX+10 DY+10 NUMX2 NUMY1 ROTX+90 Z+0 )')).toEqual({ xy: [[0, 0], [0, 10], [5, 5]], warns: [] });
    expect(run('CIRC1( X+0 Y+0 D20 NUM2 Z+0 )')).toEqual({ xy: [[10, 0], [-10, 0], [5, 5]], warns: [] });
    expect(run('POS1( X+1 Y+1 ) ~\n  POS1( IX+1 IY+1 )')).toEqual({ xy: [[1, 1], [2, 2], [5, 5]], warns: [] });
  });
});
