/**
 * 403차: Siemens 프레임 명령(TRANS·ATRANS·ROT·AROT·SCALE·ASCALE·MIRROR·AMIRROR)의 축 낱말 뒤 값을 읽지 못하면
 * `sc.number() ?? 0`으로 경고 없이 0을 넣었다 — SCALE·ASCALE은 그 축 배율 0으로 그림이 납작해지고(`SCALE X Y2`),
 * `XR1`처럼 = 없이 붙은 글자는 말없이 먹혔다(401차 판단: 840D에서 이 꼴이 쓰이는 근거 없음 — `X=R1`은 읽음).
 * 고침: 같은 함수가 알 수 없는 글자를 다루듯 그 블록을 읽을 수 없는 블록으로 알리고 프레임을 바꾸지 않는다(있는 원문 — 사전 바꿈 0).
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const prog = (v: string[]): string =>
  ['G90 G17 G71', 'G0 X0 Y0 Z5', ...v, 'G1 Z-1 F100', 'G1 X10', 'G1 Y10', 'G1 X0', 'G1 Y0', 'G0 Z5', 'M30'].join('\n') + '\n';
const view = (v: string[]) => {
  const r = parseForView('v.mpf', new TextEncoder().encode(prog(v)), { dialect: 'siemens' });
  const b = r.scene.bounds!;
  return { warns: texts(r.nc?.warnItems), box: [...b.min, ...b.max].map((n) => Number(n.toFixed(6)) + 0) };
};
const BASE = [0, 0, -1, 10, 10, 5];
const BAD = '읽을 수 없는 블록 — 수가 아님';

describe('403차 Siemens 프레임 축 낱말의 읽지 못한 값 — 0으로 바꾸지 않고 알림(프레임 그대로)', () => {
  it('값 없는 배율 축(SCALE X·ASCALE Y)은 납작하게 그리지 않고 알린다', () => {
    expect(view(['SCALE X Y2'])).toEqual({ warns: [BAD], box: BASE });
    expect(view(['ASCALE Y X2'])).toEqual({ warns: [BAD], box: BASE });
  });

  it('값 없는 이동 축·= 없이 붙은 글자(XR1)도 말없이 0으로 읽지 않고 알린다', () => {
    expect(view(['TRANS X Y10'])).toEqual({ warns: [BAD], box: BASE });
    expect(view(['R1=5', 'TRANS XR1 Y5'])).toEqual({ warns: [BAD], box: BASE });
  });

  it('읽는 꼴은 경고 0·변환 그대로', () => {
    expect(view(['SCALE X2 Y2'])).toEqual({ warns: [], box: [0, 0, -1, 20, 20, 5] });
    expect(view(['SCALE X=2'])).toEqual({ warns: [], box: [0, 0, -1, 20, 10, 5] });
    expect(view(['R1=10', 'TRANS X=R1'])).toEqual({ warns: [], box: [0, 0, -1, 20, 10, 5] });
    expect(view(['MIRROR X0'])).toEqual({ warns: [], box: [-10, 0, -1, 0, 10, 5] });
    // 리드: MIRROR·AMIRROR는 값을 쓰지 않으므로 값 없는 축 낱말도 옛 동작 그대로 그 축 대칭(경고 0)
    expect(view(['MIRROR X'])).toEqual({ warns: [], box: [-10, 0, -1, 0, 10, 5] });
    expect(view(['AMIRROR Y'])).toEqual({ warns: [], box: [0, -10, -1, 10, 0, 5] });
    expect(view(['SCALE X2 Y2', 'SCALE'])).toEqual({ warns: [], box: BASE });
  });

  it('알림 글은 네 언어로 옮겨진다(사전 바꿈 0)', () => {
    const msgs = view(['SCALE X Y2']).warns;
    expect(msgs).toHaveLength(1);
    for (const l of LANGS) for (const m of msgs) expect(translate(m, l), `${l}: ${m}`).not.toMatch(/[가-힣]/);
  });
});
