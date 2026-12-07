/**
 * 402차: Heidenhain 평문 원점 이동 `TRANS DATUM AXIS`의 값 낱말이 꼴(`[I]X·Y·Z값`)에 맞지 않으면 그 낱말을
 * 경고 없이 건너뛰어 그 축 이동 없이 그리던 것 — 401차가 고친 같은 뜻의 사이클 7(`CYCL DEF 7.1 #5`)과 같은 꼴의 남은 자리.
 * 대표: 원점 표 줄 번호 낱말(`#5` — 원점 표는 TRANS DATUM TABLE·DIN/ISO G53처럼 읽지 않음)·값 없는 축 낱말(`Y`)·
 * 회전축 낱말(`A+90`).
 * 고침: 그 낱말만 빼고 읽은 축 이동은 그대로 두되 「TRANS DATUM AXIS {0}은(는) 지원하지 않음」({0} = 그 낱말)으로 알림.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const heid = (v: string[]): string =>
  ['BEGIN PGM P MM', 'L X+0 Y+0 Z+5 FMAX', ...v, 'L Z-1 F100', 'L X+10', 'L Y+10', 'L X+0', 'L Y+0', 'L Z+5 FMAX', 'END PGM P MM'].map((s, i) => `${i} ${s}`).join('\n') + '\n';
const view = (v: string[]) => {
  const r = parseForView('v.h', new TextEncoder().encode(heid(v)), {});
  const b = r.scene.bounds!;
  return { warns: texts(r.nc?.warnItems), box: [...b.min, ...b.max].map((n) => Number(n.toFixed(6)) + 0) };
};
const BASE = [0, 0, -1, 10, 10, 5];
const SHIFT_X10 = [0, 0, -1, 20, 10, 5];

describe('402차 Heidenhain TRANS DATUM AXIS의 읽지 못한 값 낱말 — 말없이 건너뛰지 않고 알림(읽은 축 이동은 그대로)', () => {
  it('원점 표 줄 번호 낱말(#5)은 원점 그대로 그리되 알린다', () => {
    expect(view(['TRANS DATUM AXIS #5'])).toEqual({ warns: ['TRANS DATUM AXIS #5은(는) 지원하지 않음'], box: BASE });
  });

  it('값 없는 축 낱말·회전축 낱말은 그 낱말만 빼고 알리며 읽은 X 이동은 그대로', () => {
    expect(view(['TRANS DATUM AXIS X+10 Y'])).toEqual({ warns: ['TRANS DATUM AXIS Y은(는) 지원하지 않음'], box: SHIFT_X10 });
    expect(view(['TRANS DATUM AXIS X+10 A+90'])).toEqual({ warns: ['TRANS DATUM AXIS A+90은(는) 지원하지 않음'], box: SHIFT_X10 });
  });

  it('읽는 꼴은 경고 0·이동 그대로, RESET은 원점으로, TABLE은 앞 원문 그대로', () => {
    expect(view(['TRANS DATUM AXIS X+20'])).toEqual({ warns: [], box: [0, 0, -1, 30, 10, 5] });
    expect(view(['TRANS DATUM AXIS IX+20 Y+0 Z+0'])).toEqual({ warns: [], box: [0, 0, -1, 30, 10, 5] });
    expect(view(['TRANS DATUM AXIS X+20', 'TRANS DATUM RESET'])).toEqual({ warns: [], box: BASE });
    expect(view(['TRANS DATUM TABLE TABLINE5']).warns).toEqual(['TRANS DATUM TABLE(원점 표)는 읽지 않음']);
  });

  it('새 경고는 네 언어에 옮겨진다(한글 0)', () => {
    const msgs = [...view(['TRANS DATUM AXIS #5']).warns, ...view(['TRANS DATUM AXIS X+10 A+90']).warns];
    expect(msgs).toHaveLength(2);
    for (const l of LANGS) for (const m of msgs) expect(translate(m, l), `${l}: ${m}`).not.toMatch(/[가-힣]/);
    expect(translate('TRANS DATUM AXIS #5은(는) 지원하지 않음', 'en')).toBe('TRANS DATUM AXIS #5 is not supported');
  });
});
