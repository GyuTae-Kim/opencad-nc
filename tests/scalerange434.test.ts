/**
 * 434차 — Heidenhain 배율이 설명서 입력 범위(0~99.999999)를 넘으면 그 값만 무시하고 알림(380차 음수 배율과 같은 꼴).
 * 근거: iTNC 530 사이클 설명서(670388-25) 11.7절 293쪽(늘리기는 SCL 1보다 크게 99.999999까지)·294쪽(SCL 입력 범위
 * 0~99.999999), 11.8절 296쪽 축별 배율(Cycle 26)도 입력 범위 0~99.999999.
 * 고치기 전: `SCL150`·`SCL+Q1`(Q1 = 100)·축별 `X150`이 경고 없이 ×150·×100으로 그려졌다(음수는 380차부터 무시·알림).
 * 고친 뒤: 범위를 넘는 값은 앞 배율 그대로 두고 이미 있는 틀 「CYCL DEF {0}은(는) 지원하지 않음」으로 알림(새 원문 0).
 * 그대로 두는 것: 경계 99.999999는 그대로 씀. `SCL 0`은 그때 경고 없이 앞 배율(판단 거리)이었고, 490차(사용자 결정 12-10)부터
 * 같은 틀로 알리고 앞 배율 그대로(아래 기대를 바꿈 — 진짜 앱 꼴은 tests/app/decisions490.test.ts).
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
  return { warns: texts(r.nc?.warnItems), box: [...b.min, ...b.max].map((n) => Number(n.toFixed(6))) };
};
const BASE = [0, 0, -1, 10, 10, 5];

describe('434차 Heidenhain 사이클 11 배율 — 99.999999를 넘으면 알리고 앞 배율 그대로', () => {
  it('SCL 150(글자)은 ×150으로 그리지 않고 알린다', () => {
    expect(view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 150'])).toEqual({ warns: ['CYCL DEF 11.1 SCL150은(는) 지원하지 않음'], box: BASE });
  });

  it('Q 변수로 준 100도 같다', () => {
    expect(view(['Q1 = 100', 'CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL+Q1'])).toEqual({ warns: ['CYCL DEF 11.1 SCL+Q1은(는) 지원하지 않음'], box: BASE });
  });

  it('앞서 건 배율 2는 범위 밖 값 뒤에도 남는다', () => {
    expect(view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 2', 'CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 100'])).toEqual({
      warns: ['CYCL DEF 11.1 SCL100은(는) 지원하지 않음'],
      box: [0, 0, -2, 20, 20, 10],
    });
  });

  it('경계 99.999999는 그대로 쓰고, SCL 0은 앞 배율 그대로 두되 알림(490차 — 전에는 경고 없음)', () => {
    const edge = view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 99.999999']);
    expect(edge.warns).toEqual([]);
    expect(edge.box[3]).toBeCloseTo(999.99999, 4);
    expect(view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 0'])).toEqual({ warns: ['CYCL DEF 11.1 SCL0은(는) 지원하지 않음'], box: BASE });
  });
});

describe('434차 Heidenhain 사이클 26 축별 배율 — 99.999999를 넘는 축만 1로 두고 알림', () => {
  it('X150은 그 축만 1(Y0.6은 그대로)', () => {
    expect(view(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X150 Y0.6 CCX+0 CCY+0'])).toEqual({
      warns: ['CYCL DEF 26.1 X150은(는) 지원하지 않음'],
      box: [0, 0, -1, 10, 6, 5],
    });
  });

  it('두 축 모두 넘으면 축마다 알리고 그림은 배율 없음', () => {
    expect(view(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X100 Y120'])).toEqual({
      warns: ['CYCL DEF 26.1 X100은(는) 지원하지 않음', 'CYCL DEF 26.1 Y120은(는) 지원하지 않음'],
      box: BASE,
    });
  });
});

describe('434차 새 경고는 이미 있는 틀만 — 네 언어 한글 0', () => {
  it('범위 밖 배율 경고를 옮기면 한글이 남지 않는다', () => {
    const msgs = [
      ...view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 150']).warns,
      ...view(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X150']).warns,
    ];
    expect(msgs).toHaveLength(2);
    for (const l of LANGS) for (const m of msgs) expect(translate(m, l), `${l}: ${m}`).not.toMatch(/[가-힣]/);
    expect(translate('CYCL DEF 11.1 SCL150은(는) 지원하지 않음', 'en')).toBe('CYCL DEF 11.1 SCL150 is not supported');
  });
});
