/**
 * 428차: Heidenhain DIN/ISO `G04`의 값만 빈 F(`G04 F` — F 낱말은 있고 값 없음)가 경고 없이 휴지 0초가 됐다(427차 남은 일).
 * 427차는 F 낱말이 아예 없을 때만 「G04(휴지)에 F가 없어 0초로 봄」을 알렸고, 값만 빈 F는 낱말이 있어 그 검사를 지나
 * 평문 `DWELL `(빈 값)로 옮겨진 뒤 0초로 읽혔다. 휴지는 그림을 바꾸지 않으므로 그림은 그대로 두고 427차와 같은 알림을 단다.
 * 값이 있는 F(0·소수·부호)는 알림 0(가드).
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';

const DWELL = 'G04(휴지)에 F가 없어 0초로 봄';
type Warn = { text: string };
const texts = (items: readonly Warn[] | undefined): string[] => (items ?? []).map((w) => w.text);
const iso = (v: string[]): string =>
  [
    '%P G71 *',
    'N10 G00 G40 G90 X+0 Y+0 Z+5 *',
    ...v.map((s, i) => `N${20 + i} ${s} *`),
    'N80 G01 G90 Z-1 F100 *',
    'N81 X+10 *',
    'N82 Y+10 *',
    'N83 X+0 *',
    'N84 Y+0 *',
    'N85 G00 Z+5 *',
    'N99999999 %P G71 *',
  ].join('\n') + '\n';
const view = (src: string) => {
  const r = parseForView('v.h', new TextEncoder().encode(src), {});
  const b = r.scene.bounds!;
  return { warns: texts(r.nc?.warnItems), box: [...b.min, ...b.max].map((n) => Number(n.toFixed(6)) + 0) };
};

describe('428차 DIN/ISO G04의 값만 빈 F — 그림은 그대로, 말없이 0초로 보지 않고 알림', () => {
  it('G04 F — F 없는 G04와 같이 0초로 보고 알린다(그림 같음)', () => {
    const ref = view(iso(['G04 F0']));
    const got = view(iso(['G04 F']));
    expect(got.box).toEqual(ref.box);
    expect(got.warns).toEqual([...ref.warns, DWELL]);
  });

  it('부호만 있는 F·소문자 꼴도 값이 빈 F로 알린다(그림 같음)', () => {
    const ref = view(iso(['G04 F0']));
    for (const v of ['G04 F+', 'g04 f']) {
      const got = view(iso([v]));
      expect(got.box, v).toEqual(ref.box);
      expect(got.warns, v).toEqual([...ref.warns, DWELL]);
    }
  });

  it('값이 있는 F(0·정수·소수·부호)는 알림 0(가드)', () => {
    for (const v of ['G04 F0', 'G04 F2', 'G04 F0.5', 'G04 F+1']) expect(view(iso([v])).warns, v).toEqual([]);
  });
});
