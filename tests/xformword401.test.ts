/**
 * 401차: Heidenhain 좌표 변환 사이클(7 원점 이동·10 회전·11 배율·26 축별 배율)의 값 낱말이 꼴에 맞지 않으면
 * 그 낱말을 경고 없이 건너뛰어 변환 없이(또는 앞 변환 그대로) 그리던 것 — STEP 403·405차 꼴(자리 변환을 읽지 못하면
 * 단위 변환으로 놓아 틀린 자리에 말없이 그림)의 NC 자리.
 * 대표: 원점 표 줄 번호로 원점을 옮기는 `CYCL DEF 7.1 #5`(iTNC 530 사이클 설명서 「원점 표로 원점 이동(Cycle 7, DIN/ISO G53)」
 * 예제 꼴) — 같은 뜻의 DIN/ISO G53·TRANS DATUM TABLE은 「(원점 표)는 읽지 않음」으로 알리는데 평문 꼴만 말없이 원점 그대로 그렸다.
 * 고침: 그 낱말만 빼고 그림은 그대로 두되, 380차 꼴의 있는 틀 「CYCL DEF {0}은(는) 지원하지 않음」({0} = 「7.1 #5」)으로 알림 — 사전 바꿈 0.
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

describe('401차 Heidenhain 좌표 변환 사이클의 읽지 못한 값 낱말 — 말없이 건너뛰지 않고 알림(그림은 그대로)', () => {
  it('CYCL DEF 7.1 #5(원점 표 줄 번호)는 원점 그대로 그리되 알린다', () => {
    expect(view(['CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 #5'])).toEqual({ warns: ['CYCL DEF 7.1 #5은(는) 지원하지 않음'], box: BASE });
    // 값 없는 축 낱말도
    expect(view(['CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X'])).toEqual({ warns: ['CYCL DEF 7.1 X은(는) 지원하지 않음'], box: BASE });
  });

  it('CYCL DEF 10.1·11.1에 값이 없으면 앞 회전·배율 그대로 그리되 알린다', () => {
    expect(view(['CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT'])).toEqual({ warns: ['CYCL DEF 10.1 ROT은(는) 지원하지 않음'], box: BASE });
    expect(view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL'])).toEqual({ warns: ['CYCL DEF 11.1 SCL은(는) 지원하지 않음'], box: BASE });
  });

  it('CYCL DEF 26.1의 읽지 못한 낱말만 알리고 읽은 축 배율은 그대로', () => {
    expect(view(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X1.4 CCX'])).toEqual({ warns: ['CYCL DEF 26.1 CCX은(는) 지원하지 않음'], box: [0, 0, -1, 14, 10, 5] });
  });

  it('읽는 꼴은 경고 0·변환 그대로(머리 줄 7.0·10.0의 이름 낱말도 알리지 않음), DIN/ISO G53은 앞 원문 그대로', () => {
    expect(view(['CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+20'])).toEqual({ warns: [], box: [0, 0, -1, 30, 10, 5] });
    expect(view(['CYCL DEF 7.0 NULLPUNKT', 'CYCL DEF 7.1 IX+20', 'CYCL DEF 7.2 Y+0'])).toEqual({ warns: [], box: [0, 0, -1, 30, 10, 5] });
    expect(view(['CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+90'])).toEqual({ warns: [], box: [-10, 0, -1, 0, 10, 5] });
    expect(view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 0.5'])).toEqual({ warns: [], box: [0, 0, -0.5, 5, 5, 5] });
    expect(view(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X1.4 CCX+0'])).toEqual({ warns: [], box: [0, 0, -1, 14, 10, 5] });
    const iso = parseForView('v.h', new TextEncoder().encode('%P G71 *\nN10 G00 G40 G90 X+0 Y+0 Z+5 *\nN20 G53 P01 5 *\nN30 G01 Z-1 F100 *\nN40 X+10 *\nN99999 %P G71 *\n'), {});
    expect(texts(iso.nc?.warnItems)).toContain('DIN/ISO G53(원점 표)는 읽지 않음');
  });

  it('새 경고는 있는 틀로 네 언어에 옮겨진다(한글 0)', () => {
    const msgs = [
      ...view(['CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 #5']).warns,
      ...view(['CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT']).warns,
      ...view(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X1.4 CCX']).warns,
    ];
    expect(msgs).toHaveLength(3);
    for (const l of LANGS) for (const m of msgs) expect(translate(m, l), `${l}: ${m}`).not.toMatch(/[가-힣]/);
    expect(translate('CYCL DEF 7.1 #5은(는) 지원하지 않음', 'en')).toBe('CYCL DEF 7.1 #5 is not supported');
  });
});
