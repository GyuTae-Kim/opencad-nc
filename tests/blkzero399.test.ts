/**
 * 399차: 398차가 남긴 「두께 0·같은 점 공작물 상자」. Heidenhain BLK FORM 0.1/0.2의 한 축이 같거나(두께 0) 두 점이 같으면,
 * CYLINDER의 R(D)·L이 0이면 좌표 한도(387차)만 보던 공작물 상자 검사가 경고 없이 그 상자를 썼다. 깎기 탭 자동 소재가 프로그램 상자
 * 그대로라 축 검사(app/sim.ts axisOk — 최대가 최소보다 커야)에서 「소재 상자가 올바르지 않습니다」로 멈췄고(「자동으로」를 눌러도 같은 상자),
 * 까닭을 알리는 해석 경고는 없었다. 이제 그런 상자는 쓰지 않고 해석 경고 하나로 알린다 — 깎기 탭은 절삭 범위로 추정한 소재로 돈다.
 * CYLINDER의 음수 R·L(최소가 최대보다 큰 상자)은 절댓값으로 받을지 알릴지 뜻 결정 거리라 이 시험이 다루지 않는다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { defaultStock } from '../src/sim/setup';
import { translate } from '../site/i18n.mjs';

const MSG = '공작물 상자(BLK FORM) 크기가 0인 축이 있어 쓰지 않음';
const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const dict = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url), 'utf8'));
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);

const heid = (v: string[]): string =>
  ['BEGIN PGM P MM', ...v, 'L X+0 Y+0 Z+5 FMAX', 'L Z-1 F100', 'L X+10', 'L Y+10', 'L X+0', 'L Y+0', 'L Z+5 FMAX', 'END PGM P MM'].map((s, i) => `${i} ${s}`).join('\n') + '\n';
const view = (v: string[]) => {
  const r = parseForView('v.h', new TextEncoder().encode(heid(v)), {});
  const nc = r.nc!;
  const b = r.scene.bounds!;
  // 깎기 탭 자동 소재(app/sim.ts prepare와 같은 부름) — begin의 axisOk처럼 세 축 모두 최대가 최소보다 커야 깎기가 돈다
  const auto = defaultStock({ stock: nc.stock ?? null, cutBounds: nc.cutBounds ?? null, units: nc.units }, 0);
  return {
    warns: texts(nc.warnItems),
    stock: r.scene.meshes.some((m) => m.id === 'nc-stock'),
    box: [...b.min, ...b.max],
    simOk: !!auto && [0, 1, 2].every((a) => auto.max[a]! > auto.min[a]!),
  };
};
const PATH_BOX = [0, 0, -1, 10, 10, 5];
const BLK1 = 'BLK FORM 0.1 Z X+0 Y+0 Z-40';

/** 크기가 0인 축이 있는 공작물 상자 여덟 — 고치기 전에는 모두 경고 없이 상자로 쓰여 깎기 탭 자동 소재가 멈췄다 */
const ZERO: [string, string[]][] = [
  ['0.2 X 두께 0', [BLK1, 'BLK FORM 0.2 X+0 Y+100 Z+0']],
  ['0.2 Y 두께 0', [BLK1, 'BLK FORM 0.2 X+100 Y+0 Z+0']],
  ['0.2 Z 두께 0', [BLK1, 'BLK FORM 0.2 X+100 Y+100 Z-40']],
  ['0.2 증분 IZ+0', [BLK1, 'BLK FORM 0.2 X+100 Y+100 IZ+0']],
  ['0.1과 0.2가 같은 점', ['BLK FORM 0.1 Z X+0 Y+0 Z+0', 'BLK FORM 0.2 X+0 Y+0 Z+0']],
  ['CYLINDER R0', ['BLK FORM CYLINDER Z R0 L40']],
  ['CYLINDER D0', ['BLK FORM CYLINDER Z D0 L40']],
  ['CYLINDER L0', ['BLK FORM CYLINDER Z R50 L0']],
];

describe('399차 크기가 0인 축이 있는 공작물 상자(BLK FORM)', () => {
  it('크기 0 축이 있는 상자 여덟은 쓰지 않고 해석 경고 하나로 알린다 — 장면 범위는 경로 그대로, 깎기 탭은 추정 소재로 돈다(고치기 전 여덟 모두 경고 0)', () => {
    const silent = ZERO.filter(([, v]) => !view(v).warns.includes(MSG)).map(([name]) => name);
    expect(silent).toEqual([]);
    for (const [name, v] of ZERO) expect(view(v), name).toEqual({ warns: [MSG], stock: false, box: PATH_BOX, simOk: true });
  });

  it('크기가 있는 상자는 앞 그대로(새 경고 0 — 얇은 상자·CYLINDER 둘레 상자 경고·한도 밖 387차·읽지 못함 388차 경고)', () => {
    expect(view([BLK1, 'BLK FORM 0.2 X+100 Y+100 Z+0'])).toEqual({ warns: [], stock: true, box: [0, 0, -40, 100, 100, 5], simOk: true });
    expect(view([BLK1, 'BLK FORM 0.2 X+100 Y+100 Z-39.999'])).toEqual({ warns: [], stock: true, box: [0, 0, -40, 100, 100, 5], simOk: true });
    expect(view(['BLK FORM CYLINDER Z R50 L40'])).toEqual({ warns: ['BLK FORM CYLINDER는 둘레 상자로 그림'], stock: true, box: [-50, -50, -40, 50, 50, 5], simOk: true });
    expect(view([BLK1, 'BLK FORM 0.2 X+2E15 Y+100 Z+0'])).toEqual({ warns: ['공작물 상자(BLK FORM) 좌표가 너무 커서 쓰지 않음'], stock: false, box: PATH_BOX, simOk: true });
    expect(view([BLK1, 'BLK FORM 0.2 X+100 Y+100'])).toEqual({ warns: ['공작물 상자(BLK FORM) 값을 읽지 못해 쓰지 않음'], stock: false, box: PATH_BOX, simOk: true });
    expect(view([])).toEqual({ warns: [], stock: false, box: PATH_BOX, simOk: true });
  });

  it('새 경고는 네 사전에 있고 옮기면 한글이 남지 않는다', () => {
    for (const l of LANGS) expect(dict(l)[MSG], l).toBeTruthy();
    for (const l of LANGS) expect(translate(MSG, l), l).not.toMatch(/[가-힣]/);
    expect(translate(MSG, 'en')).toBe('Workpiece box (BLK FORM) has an axis with zero size — not used');
  });
});
