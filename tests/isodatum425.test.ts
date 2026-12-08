/**
 * 425차: Heidenhain DIN/ISO `G54`(원점 이동 — 평문 사이클 7)는 X·Y·Z 낱말만 평문으로 옮겨, 그 밖의 축 낱말
 * (회전축 A·B·C·평행축 U·V·W — `G54 X+10 A+90`)은 경고 없이 빠졌다(README 남은 일 402차 후보 줄).
 * 평문 `CYCL DEF 7.1 A+90`은 401차부터 「… 지원하지 않음」으로 알리는데 DIN/ISO 길은 그 길에도 닿지 않았다.
 * 이 뷰어는 회전축·평행축 원점 이동을 그리지 않으므로 그림은 그대로 두고, 말없음만 없앤다 — 낱말마다 알림.
 * X·Y·Z만 적은 꼴은 알림 0(가드).
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const IGN = (w: string): string => `DIN/ISO G54(원점 이동)의 낱말 '${w}'은(는) 무시함`;
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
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
const view = (v: string[]) => {
  const r = parseForView('v.h', new TextEncoder().encode(iso(v)), {});
  const b = r.scene.bounds!;
  return { warns: texts(r.nc?.warnItems), box: [...b.min, ...b.max].map((n) => Number(n.toFixed(6)) + 0) };
};
const BASE = [0, 0, -1, 10, 10, 5];

describe('425차 DIN/ISO G54의 X·Y·Z 아닌 축 낱말 — 그림은 그대로, 말없이 빼지 않고 알림', () => {
  it('G54 X+10 A+90 — X 원점 이동은 그대로 그리고 A+90은 빼되 알린다', () => {
    const ref = view(['G54 X+10']);
    expect(ref.warns).toEqual([]);
    expect(ref.box[3]).toBe(20);
    expect(view(['G54 X+10 A+90'])).toEqual({ warns: [IGN('A+90')], box: ref.box });
  });

  it('축 낱말이 A뿐이면 원점 그대로 그리고 알린다', () => {
    expect(view(['G54 A+90'])).toEqual({ warns: [IGN('A+90')], box: BASE });
  });

  it('G91 증분·여러 낱말(B·C·U·V·W)·값 없는 낱말도 낱말마다 알린다', () => {
    expect(view(['G91 G54 B+5 C-30'])).toEqual({ warns: [IGN('B+5'), IGN('C-30')], box: BASE });
    expect(view(['G54 U+1 V+2 W+3'])).toEqual({ warns: [IGN('U+1'), IGN('V+2'), IGN('W+3')], box: BASE });
    expect(view(['G54 A']).warns).toEqual([IGN('A')]);
  });

  it('X·Y·Z만 적은 꼴은 알림 0(가드)', () => {
    expect(view(['G54 X+10 Y+5 Z+0']).warns).toEqual([]);
    expect(view(['G54 X+0 Y+0']).warns).toEqual([]);
  });

  it('새 알림은 네 언어로 옮겨진다(한글 0)', () => {
    const msgs = view(['G54 X+10 A+90']).warns;
    expect(msgs).toEqual([IGN('A+90')]);
    for (const l of LANGS) for (const m of msgs) expect(translate(m, l), `${l}: ${m}`).not.toMatch(/[가-힣]/);
    expect(translate(IGN('A+90'), 'en')).toBe("Word 'A+90' in DIN/ISO G54 (datum shift) is ignored");
  });
});
