/**
 * 424차: Heidenhain DIN/ISO `G73`(회전 — 평문 사이클 10)에 H 낱말이 없거나 `G72`(배율 — 사이클 11)에 F 낱말이 없으면
 * 평문으로 옮길 때 `ROT+0`·`SCL1`을 만들어 앞서 건 회전·배율을 말없이 풀었다(README 남은 일 402차 후보 줄).
 * 「풂」으로 읽을지 앞 변환을 둘지는 설명서 근거가 없는 결정 거리라 그림(풂)은 그대로 두고, 말없음만 없앤다 —
 * Fanuc `G68`「G68에 각도 R이 없어 0도로 봄」·`G51`「…이 없어 1로 봄」 꼴의 알림 둘.
 * 값만 빈 낱말(`G73 H`·`G72 F`)은 지금도 앞 변환 그대로 그리며 알리므로 그대로(가드).
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const ROT0 = 'G73(회전)에 H가 없어 0도로 봄';
const SCL1 = 'G72(배율)에 F가 없어 1로 봄';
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
const ROT90 = [-10, 0, -1, 0, 10, 5];
const HALF = [0, 0, -0.5, 5, 5, 5];

describe('424차 DIN/ISO G73·G72의 값 낱말 없음 — 그림(풂)은 그대로, 말없이 풀지 않고 알림', () => {
  it('G90 G73에 H가 없으면 회전 0으로 그리고(앞 90° 풂 — 그대로) 알린다', () => {
    expect(view(['G73 G90 H+90', 'G73 G90'])).toEqual({ warns: [ROT0], box: BASE });
  });

  it('G72에 F가 없으면 배율 1로 그리고(앞 0.5 풂 — 그대로) 알린다', () => {
    expect(view(['G72 F0.5', 'G72'])).toEqual({ warns: [SCL1], box: BASE });
  });

  it('G91 G73에 H가 없으면(더하기 0 — 그림은 앞 회전) 알린다', () => {
    expect(view(['G73 G90 H+90', 'G91 G73'])).toEqual({ warns: [ROT0], box: ROT90 });
  });

  it('앞 변환이 없을 때 값 낱말 없는 G73·G72는 변환 없이 그리고 둘 다 알린다', () => {
    expect(view(['G73 G90', 'G72'])).toEqual({ warns: [ROT0, SCL1], box: BASE });
  });

  it('값이 있는 꼴은 알림 0·변환 그대로(H+0·F1은 앞 변환을 풂)', () => {
    expect(view(['G73 G90 H+90'])).toEqual({ warns: [], box: ROT90 });
    expect(view(['G72 F0.5'])).toEqual({ warns: [], box: HALF });
    expect(view(['G73 G90 H+90', 'G73 G90 H+0'])).toEqual({ warns: [], box: BASE });
    expect(view(['G72 F0.5', 'G72 F1'])).toEqual({ warns: [], box: BASE });
  });

  it('값만 빈 낱말(G73 H·G72 F)은 앞 변환 그대로 그리고 지금 알림 그대로', () => {
    expect(view(['G73 G90 H+90', 'G73 G90 H'])).toEqual({ warns: ['읽을 수 없는 블록 — 식이 끝났다'], box: ROT90 });
    expect(view(['G72 F0.5', 'G72 F'])).toEqual({ warns: ['CYCL DEF 11.1 SCL은(는) 지원하지 않음'], box: HALF });
  });

  it('새 알림 둘은 네 언어로 옮겨진다(한글 0)', () => {
    const msgs = view(['G73 G90', 'G72']).warns;
    expect(msgs).toEqual([ROT0, SCL1]);
    for (const l of LANGS) for (const m of msgs) expect(translate(m, l), `${l}: ${m}`).not.toMatch(/[가-힣]/);
    expect(translate(ROT0, 'en')).toBe('There is no H in G73 (rotation), so it is assumed to be 0 degrees.');
    expect(translate(SCL1, 'en')).toBe('There is no F in G72 (scaling), so it is assumed to be 1.');
  });
});
