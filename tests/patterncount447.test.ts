/**
 * 447차 — Heidenhain 사이클 220(원 패턴)의 점 수 Q241이 설명서 입력 범위 밖(1 밑·소수)이면 경고 없이
 * 반올림하고 1 밑은 1로 올려 그리던 것에 알림을 더함(그림은 그대로 — 440차 꼴).
 * 근거: iTNC 530 사이클 설명서(글 판) 6.2절 Circular Pattern(Cycle 220) 174쪽 — 「Q241: Number of machining
 * operations on a pitch circle. Input range 1 to 99999」(같은 쪽 Q244는 0~99999.9999 — Q241은 소수 자리 없는 정수 꼴).
 * 그대로 두는 것: 1 이상 정수는 바뀜 없음·경고 없음. 사이클 221 Q242·Q243은 같은 판 177쪽에 입력 범위 줄이 없어 그대로.
 * 99999 넘음은 이동 한도 시험(block-limit)이 아주 큰 점 수로 한도를 넘기는 길이라 그대로.
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const pgm = (cnt: string): string => `0 BEGIN PGM P MM
1
2 TOOL CALL 1 Z S2000 F100
3 CYCL DEF 200 DRILLING ~
    Q200=+2 ;SET-UP CLEARANCE ~
    Q201=-5 ;DEPTH ~
    Q206=+100 ;FEED RATE FOR PLNGNG ~
    Q202=+5 ;PLUNGING DEPTH ~
    Q203=+0 ;SURFACE COORDINATE ~
    Q204=+20 ;2ND SET-UP CLEARANCE
4 CYCL DEF 220 POLAR PATTERN ~
    Q216=+50 ;CENTER IN 1ST AXIS ~
    Q217=+50 ;CENTER IN 2ND AXIS ~
    Q244=+40 ;PITCH CIRCLE DIA. ~
    Q245=+0 ;STARTING ANGLE ~
    Q246=+360 ;STOPPING ANGLE ~
    Q247=+0 ;STEPPING ANGLE ~
    Q241=${cnt} ;NR OF REPETITIONS
5 L X+0 Y+0 FMAX
6 END PGM P MM
`;
const run = (cnt: string) => {
  const q = parseHeidenhain(pgm(cnt));
  const tops: number[][] = [];
  for (let i = 0; i < q.holes.count; i++) tops.push([q.holes.top[i * 3]!, q.holes.top[i * 3 + 1]!].map((v) => Math.round(v * 1000) / 1000));
  return { warns: (q.warningItems ?? []).map((w) => w.text), tops };
};
const ONE = [[70, 50]];
const THREE = [
  [70, 50],
  [40, 67.321],
  [40, 32.679],
];
const low = (v: string): string => `CYCL DEF 220: 점 수 Q241이 1보다 작아(${v}) 1로 읽음`;
const frac = (v: string): string => `CYCL DEF 220: 점 수 Q241이 정수가 아니어서(${v}) 반올림해 읽음`;

describe('447차 사이클 220 — 설명서 입력 범위 밖 점 수 Q241은 알림', () => {
  it('1 밑(0·음수·0.4)은 한 점으로 읽고 알림', () => {
    expect(run('+0')).toEqual({ warns: [low('0')], tops: ONE });
    expect(run('-3')).toEqual({ warns: [low('-3')], tops: ONE });
    expect(run('+0.4')).toEqual({ warns: [low('0.4')], tops: ONE });
  });

  it('소수(2.6)는 반올림한 세 점으로 읽고 알림', () => {
    expect(run('+2.6')).toEqual({ warns: [frac('2.6')], tops: THREE });
  });

  it('그림은 전과 같음 — 1 밑은 한 점, 소수는 반올림', () => {
    expect(run('+0').tops).toEqual(ONE);
    expect(run('-3').tops).toEqual(ONE);
    expect(run('+0.4').tops).toEqual(ONE);
    expect(run('+2.6').tops).toEqual(THREE);
  });

  it('1 이상 정수는 바뀜 없음·경고 없음(가드)', () => {
    expect(run('+1')).toEqual({ warns: [], tops: ONE });
    expect(run('+3')).toEqual({ warns: [], tops: THREE });
  });
});

describe('447차 새 알림 — 네 언어 한글 0', () => {
  it('알림을 옮기면 한글이 남지 않는다', () => {
    for (const w of [low('-3'), frac('2.6')]) for (const l of LANGS) expect(translate(w, l), `${l} ${w}`).not.toMatch(/[가-힣]/);
    expect(translate(low('-3'), 'en')).toBe('CYCL DEF 220: number of operations Q241 (-3) below 1, read as 1');
    expect(translate(frac('2.6'), 'en')).toBe('CYCL DEF 220: number of operations Q241 (2.6) not a whole number, rounded');
  });
});
