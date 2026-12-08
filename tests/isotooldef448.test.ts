/**
 * 448차: Heidenhain DIN/ISO `G99`(공구 정의)의 값만 빈 L·R(`G99 T1 L R5`·`G99 T1 L+0 R`·`R+`).
 * 426차는 낱말이 아예 없을 때만 「G99(공구 정의)에 … 값이 없어 0으로 봄」을 냈다 — 값만 빈 낱말은
 * 낱말 정규식 값이 ''라 「있음」으로 지나 경고 없이 `L+`·`R+`로 옮겨졌다(README 남은 일 425차 줄 끝 — 결정 표시 없음, 다음 후보).
 * 428차 「값만 빈 `G04 F`」와 같은 꼴: 빠진 값과 같게 0으로 옮기고 같은 알림. 다 적은 꼴은 알림 0(가드).
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { parseHeidenhain } from '../src/heidenhain';
import { moveEnd } from '../src/model';

const TMISS = (w: string): string => `G99(공구 정의)에 ${w} 값이 없어 0으로 봄`;
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const iso = (v: string[]): string =>
  [
    '%P G71 *',
    'N10 G00 G40 G90 X+0 Y+0 Z+5 *',
    ...v.map((s, i) => `N${20 + i} ${s} *`),
    'N80 G90 G01 X+10 F100 *',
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

describe('448차 DIN/ISO G99의 값만 빈 L·R — 빠진 값과 같게 0으로 옮기고 알림', () => {
  it('값만 빈 R(`R`)은 반지름 0으로 알린다', () => {
    expect(run(['G99 T1 L+0 R', 'T1 G17 S1000'])).toEqual({ warns: [TMISS('R')], x: 10, tools: [[1, 0]] });
  });

  it('부호만 있는 R(`R+`)도 반지름 0으로 알린다', () => {
    expect(run(['G99 T1 L+0 R+', 'T1 G17 S1000'])).toEqual({ warns: [TMISS('R')], x: 10, tools: [[1, 0]] });
  });

  it('값만 빈 L(`G99 T1 L R5`)은 L만 알리고 반지름은 그대로', () => {
    expect(run(['G99 T1 L R+5', 'T1 G17 S1000'])).toEqual({ warns: [TMISS('L')], x: 10, tools: [[1, 10]] });
  });

  it('L·R이 모두 값만 비면 한 줄로 알린다', () => {
    expect(run(['G99 T1 L R', 'T1 G17 S1000'])).toEqual({ warns: [TMISS('L·R')], x: 10, tools: [[1, 0]] });
  });

  it('없는 낱말과 값만 빈 낱말이 섞여도 한 줄(426차 꼴 그대로)', () => {
    expect(run(['G99 T1 R', 'T1 G17 S1000'])).toEqual({ warns: [TMISS('L·R')], x: 10, tools: [[1, 0]] });
  });

  it('다 적은 G99(부호 있는 값·부호 없는 값)는 알림 0·반지름 그대로(가드)', () => {
    expect(run(['G99 T1 L+0 R+5', 'T1 G17 S1000'])).toEqual({ warns: [], x: 10, tools: [[1, 10]] });
    expect(run(['G99 T1 L-2.5 R3', 'T1 G17 S1000'])).toEqual({ warns: [], x: 10, tools: [[1, 6]] });
  });
});
