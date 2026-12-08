/**
 * 427차: Heidenhain 대칭(사이클 8)의 X·Y·Z 아닌 축 낱말이 경고 없이 빠졌다(README 남은 일 425차 줄 — 426차 코드 읽기).
 * - DIN/ISO `G28`은 X·Y·Z 낱말만 평문 `CYCL DEF 8.1`로 옮겨, 회전축 A·B·C·평행축 U·V·W 낱말(`G28 X A`)은 글에서 사라졌다.
 * - 평문 `CYCL DEF 8.1 X A`는 축 이름(X·Y·Z)에 없는 낱말을 그냥 넘겼다.
 * 이 뷰어는 그 축의 대칭을 그리지 않으므로 425차 `G54` 꼴대로 그림은 그대로 두고 낱말마다 알린다.
 * 426차가 셈만 한 DIN/ISO `G04`의 빠진 F(휴지 0 — 그림 같음)도 426차 꼴(「…가 없어 …로 봄」)로 알린다.
 * X·Y·Z만 적은 꼴·대칭 끄기·F가 있는 G04는 알림 0(가드).
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const ISO = (w: string): string => `DIN/ISO G28(대칭)의 낱말 '${w}'은(는) 무시함`;
const PLAIN = (w: string): string => `CYCL DEF 8.1(대칭)의 낱말 '${w}'은(는) 무시함`;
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
const plain = (v: string[]): string =>
  [
    'BEGIN PGM P MM',
    'L X+0 Y+0 Z+5 R0 FMAX',
    ...v,
    'L Z-1 R0 F100',
    'L X+10',
    'L Y+10',
    'L X+0',
    'L Y+0',
    'L Z+5 FMAX',
    'END PGM P MM',
  ]
    .map((s, i) => `${i} ${s}`)
    .join('\n') + '\n';
const view = (src: string) => {
  const r = parseForView('v.h', new TextEncoder().encode(src), {});
  const b = r.scene.bounds!;
  return { warns: texts(r.nc?.warnItems), box: [...b.min, ...b.max].map((n) => Number(n.toFixed(6)) + 0) };
};
const MIRX = [-10, 0, -1, 0, 10, 5];

describe('427차 대칭(사이클 8)의 X·Y·Z 아닌 축 낱말 — 그림은 그대로, 말없이 빼지 않고 알림', () => {
  it('DIN/ISO G28 X A — X 대칭은 그대로 그리고 A는 빼되 알린다', () => {
    const ref = view(iso(['G28 X']));
    expect(ref.box).toEqual(MIRX);
    expect(view(iso(['G28 X A']))).toEqual({ warns: [...ref.warns, ISO('A')], box: ref.box });
  });

  it('DIN/ISO G28의 여러 낱말(B·C·U·V·W)도 낱말마다 알리고, A뿐이면 대칭 없이 그린다', () => {
    const off = view(iso(['G28']));
    expect(view(iso(['G28 Y B C']))).toEqual({ warns: [...off.warns, ISO('B'), ISO('C')], box: view(iso(['G28 Y'])).box });
    expect(view(iso(['G28 U V W'])).warns).toEqual([...off.warns, ISO('U'), ISO('V'), ISO('W')]);
    expect(view(iso(['G28 A']))).toEqual({ warns: [...off.warns, ISO('A')], box: off.box });
  });

  it('평문 CYCL DEF 8.1 X A — X 대칭은 그대로 그리고 A는 빼되 알린다', () => {
    const ref = view(plain(['CYCL DEF 8.0 MIRROR IMAGE', 'CYCL DEF 8.1 X']));
    expect(ref.box).toEqual(MIRX);
    expect(view(plain(['CYCL DEF 8.0 MIRROR IMAGE', 'CYCL DEF 8.1 X A']))).toEqual({ warns: [...ref.warns, PLAIN('A')], box: ref.box });
    expect(view(plain(['CYCL DEF 8.0 MIRROR IMAGE', 'CYCL DEF 8.1 U V'])).warns).toEqual([...ref.warns, PLAIN('U'), PLAIN('V')]);
  });

  it('DIN/ISO G04에 F가 없으면 0초로 보고 알린다(그림 같음)', () => {
    const ref = view(iso(['G04 F2']));
    expect(view(iso(['G04']))).toEqual({ warns: [...ref.warns, DWELL], box: ref.box });
  });

  it('X·Y·Z만 적은 꼴·대칭 끄기·F가 있는 G04는 알림 0(가드)', () => {
    // Z 대칭(`G28 X Y Z`)은 Z+5 급속이 Z-5로 뒤집혀 「급속 이동이 가장 깊은 절삭(Z1)보다 아래로 내려감」이 원래 뜨므로 가드에서 뺌
    for (const v of [['G28 X Y'], ['G28 Y'], ['G28'], ['G04 F2'], ['G04 F0']]) expect(view(iso(v)).warns, v[0]).toEqual([]);
    for (const v of [['CYCL DEF 8.1 X Y'], ['CYCL DEF 8.1 Y'], ['CYCL DEF 8.1']]) expect(view(plain(['CYCL DEF 8.0 MIRROR IMAGE', ...v])).warns, v[0]).toEqual([]);
  });

  it('새 알림은 네 언어로 옮겨진다(한글 0)', () => {
    const msgs = [ISO('A'), PLAIN('A'), DWELL];
    for (const l of LANGS) for (const m of msgs) expect(translate(m, l), `${l}: ${m}`).not.toMatch(/[가-힣]/);
    expect(translate(ISO('A'), 'en')).toBe("Word 'A' in DIN/ISO G28 (mirror image) is ignored");
    expect(translate(PLAIN('A'), 'en')).toBe("Word 'A' in CYCL DEF 8.1 (mirror image) is ignored");
    expect(translate(DWELL, 'en')).toBe('There is no F in G04 (dwell), so it is assumed to be 0 seconds.');
  });
});
