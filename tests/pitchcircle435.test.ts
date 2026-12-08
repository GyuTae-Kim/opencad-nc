/**
 * 435차 — Heidenhain 사이클 220(원 패턴)의 피치원 지름 Q244가 음수면 부호 그대로 반지름으로 써서
 * 점이 가운데를 지나 반대쪽(180° 돌아간 자리)에 찍히던 것을, 절댓값으로 읽고 알림(PGI 깊이 음수와 같은 꼴).
 * 근거: iTNC 530 사이클 설명서(670388-25) 6.2절 POLAR PATTERN(Cycle 220) 176쪽 — Q244 입력 범위 0~99999.9999
 * (가운데 Q216·Q217은 −99999.9999~99999.9999, 시작 각 Q245는 −360~360 — 음수 허용).
 * 그대로 두는 것: Q244=0은 입력 범위 안이라 지금처럼 점이 모두 가운데·경고 없음, 양수는 바뀜 없음.
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const pgm = (q244: string, a1 = '+360', cnt = '+3'): string => `0 BEGIN PGM P MM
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
    Q244=${q244} ;PITCH CIRCLE DIA. ~
    Q245=+0 ;STARTING ANGLE ~
    Q246=${a1} ;STOPPING ANGLE ~
    Q247=+0 ;STEPPING ANGLE ~
    Q241=${cnt} ;NR OF REPETITIONS
5 L X+0 Y+0 FMAX
6 END PGM P MM
`;
const run = (q244: string, a1?: string, cnt?: string) => {
  const q = parseHeidenhain(pgm(q244, a1, cnt));
  const tops: number[][] = [];
  for (let i = 0; i < q.holes.count; i++) tops.push([q.holes.top[i * 3]!, q.holes.top[i * 3 + 1]!].map((v) => Math.round(v * 1000) / 1000));
  return { warns: (q.warningItems ?? []).map((w) => w.text), tops };
};
const THREE = [
  [70, 50],
  [40, 67.321],
  [40, 32.679],
];
const WARN40 = 'CYCL DEF 220: 피치원 지름이 음수(-40)여서 절댓값으로 읽음';

describe('435차 사이클 220 — 음수 피치원 지름은 절댓값으로 읽고 알림', () => {
  it('온 원 세 점: Q244=-40도 +40과 같은 자리(전에는 가운데 건너편)', () => {
    expect(run('-40')).toEqual({ warns: [WARN40], tops: THREE });
  });

  it('부분 원(0°~90° 두 점)도 같은 자리', () => {
    expect(run('-40', '+90', '+2')).toEqual({
      warns: [WARN40],
      tops: [
        [70, 50],
        [50, 70],
      ],
    });
  });

  it('양수와 0은 바뀜 없음·경고 없음(가드)', () => {
    expect(run('+40')).toEqual({ warns: [], tops: THREE });
    expect(run('+0')).toEqual({
      warns: [],
      tops: [
        [50, 50],
        [50, 50],
        [50, 50],
      ],
    });
  });
});

describe('435차 새 알림 — 네 언어 한글 0', () => {
  it('알림을 옮기면 한글이 남지 않는다', () => {
    for (const l of LANGS) expect(translate(WARN40, l), l).not.toMatch(/[가-힣]/);
    expect(translate(WARN40, 'en')).toBe('CYCL DEF 220: negative pitch circle diameter (-40) read as its absolute value');
  });
});
