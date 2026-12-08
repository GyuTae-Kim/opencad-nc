/**
 * 426차: Heidenhain DIN/ISO D 함수(D00~D13 — 평문 FN으로 옮김)의 빠진 P 값·매개와 `G99` 공구 정의의 빠진 L·R을
 * 평문으로 옮길 때 말없이 0으로 넣었다(README 남은 일 425차 줄 — `?? '0'` 자리, 결정 표시 없음).
 * 빠진 P는 Q 값·건너뛰기 표지를 바꾸고(뒤 이동이 달라짐), 빠진 R은 공구 반지름 0이 된다.
 * 옮기는 글(그림)은 그대로 두고 424차 꼴(「…가 없어 …로 봄」)로 알린다. 다 적은 꼴은 알림 0(가드).
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { parseHeidenhain } from '../src/heidenhain';
import { moveEnd } from '../src/model';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const DMISS = (d: string, p: string): string => `D${d} 함수에 ${p} 값이 없어 0으로 봄`;
const TMISS = (w: string): string => `G99(공구 정의)에 ${w} 값이 없어 0으로 봄`;
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
// 마지막 이동 끝 X = 10 + Q1(Q1이 0이면 길이 0 이동이라 X+10 끝 그대로)
const iso = (v: string[]): string =>
  [
    '%P G71 *',
    'N10 G00 G40 G90 X+0 Y+0 Z+5 *',
    ...v.map((s, i) => `N${20 + i} ${s} *`),
    'N80 G90 G01 X+10 F100 *',
    'N81 G91 X+Q1 *',
    'N90 G90 *',
    'N99999999 %P G71 *',
  ].join('\n') + '\n';
const run = (v: string[]) => {
  const src = iso(v);
  const r = parseForView('v.h', new TextEncoder().encode(src), {});
  const p = parseHeidenhain(src);
  return {
    warns: texts(r.nc?.warnItems),
    x: Number(moveEnd(p.moves, p.moves.count - 1)[0]!.toFixed(6)) + 0,
    tools: p.tools.map((t) => [t.number, t.diameter]),
  };
};
const runD = (v: string[]) => {
  const { warns, x } = run(v);
  return { warns, x };
};

describe('426차 DIN/ISO D 함수의 빠진 P·G99의 빠진 L·R — 그림(0)은 그대로, 말없이 넣지 않고 알림', () => {
  it('D01에 P02가 없으면 0을 더해(Q1 = 20 — 그대로) 알린다', () => {
    expect(runD(['D01 Q1 P01 +20'])).toEqual({ warns: [DMISS('01', 'P02')], x: 30 });
  });

  it('D00의 P01 뒤 값이 없으면 0으로(Q1 = 0 — 그대로) 알린다', () => {
    expect(runD(['D00 Q1 P01'])).toEqual({ warns: [DMISS('00', 'P01')], x: 10 });
  });

  it('D03에 P01·P02가 모두 없으면 둘 다 알린다', () => {
    expect(runD(['D03 Q1'])).toEqual({ warns: [DMISS('03', 'P01'), DMISS('03', 'P02')], x: 10 });
  });

  it('D09(같으면 건너뜀)에 P03(표지)이 없으면 알린다', () => {
    expect(runD(['D09 P01 +1 P02 +1']).warns).toContain(DMISS('09', 'P03'));
  });

  it('다 적은 D 함수는 알림 0·값 그대로', () => {
    expect(runD(['D01 Q1 P01 +20 P02 +5'])).toEqual({ warns: [], x: 35 });
    expect(runD(['D00 Q1 P01 +7'])).toEqual({ warns: [], x: 17 });
    expect(runD(['D05 Q1 P01 +16'])).toEqual({ warns: [], x: 14 });
    expect(runD(['D00 Q1 P01 +3', 'D09 P01 +1 P02 +2 P03 +5', 'D00 Q1 P01 +9', 'G98 L5'])).toEqual({ warns: [], x: 19 });
  });

  it('G99에 R이 없으면 반지름 0으로(그대로) 알린다', () => {
    expect(run(['G99 T1 L+0', 'T1 G17 S1000'])).toEqual({ warns: [TMISS('R')], x: 10, tools: [[1, 0]] });
  });

  it('G99에 L·R이 모두 없으면 한 줄로 알린다', () => {
    expect(run(['G99 T1', 'T1 G17 S1000'])).toEqual({ warns: [TMISS('L·R')], x: 10, tools: [[1, 0]] });
  });

  it('다 적은 G99는 알림 0·반지름 그대로', () => {
    expect(run(['G99 T1 L+0 R+5', 'T1 G17 S1000'])).toEqual({ warns: [], x: 10, tools: [[1, 10]] });
  });

  it('새 알림 둘은 네 언어로 옮겨진다(한글 0)', () => {
    const msgs = [DMISS('01', 'P02'), TMISS('L·R')];
    for (const l of LANGS) for (const m of msgs) expect(translate(m, l), `${l}: ${m}`).not.toMatch(/[가-힣]/);
    expect(translate(DMISS('01', 'P02'), 'en')).toBe('There is no P02 value in function D01, so it is assumed to be 0.');
    expect(translate(TMISS('R'), 'en')).toBe('There is no R value in G99 (tool definition), so it is assumed to be 0.');
  });
});
