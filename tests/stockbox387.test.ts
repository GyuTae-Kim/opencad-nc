/**
 * 387차: 379차가 남긴 「공작물 상자(BLK FORM 등)의 큰 값은 셈 밖」(README 남은 일 381차 줄).
 * Heidenhain BLK FORM 0.2(최소·최대 점)·BLK FORM CYLINDER(R·L)의 좌표가 좌표 한도(COORD_MAX 1e15 — 379차, 코어 COORD_LIMIT와 같은 값)를
 * 넘어도 해석 경고 없이 공작물 상자로 쓰여, 장면 범위가 그 상자까지 늘어(맞춤에서 경로가 점) 코어가 상자 꼭짓점을 빼고
 * 3D 보기 경고만 냈다. 이동 좌표(379차)·호(381차)처럼 한도 밖 상자는 쓰지 않고 해석 경고 하나로 알린다(경로 그림은 그대로).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { translate } from '../site/i18n.mjs';

const MSG = '공작물 상자(BLK FORM) 좌표가 너무 커서 쓰지 않음';
const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const dict = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url), 'utf8'));
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);

const heid = (v: string[]): string =>
  ['BEGIN PGM P MM', ...v, 'L X+0 Y+0 Z+5 FMAX', 'L Z-1 F100', 'L X+10', 'L Y+10', 'L X+0', 'L Y+0', 'L Z+5 FMAX', 'END PGM P MM'].map((s, i) => `${i} ${s}`).join('\n') + '\n';
const view = (v: string[]) => {
  const r = parseForView('v.h', new TextEncoder().encode(heid(v)), {});
  const b = r.scene.bounds!;
  return { warns: texts(r.nc?.warnItems), stock: r.scene.meshes.some((m) => m.id === 'nc-stock'), box: [...b.min, ...b.max] };
};
const PATH_BOX = [0, 0, -1, 10, 10, 5];
const BLK1 = 'BLK FORM 0.1 Z X+0 Y+0 Z-40';

/** 한도 밖 상자 여섯 — 고치기 전에는 모두 경고 없이 상자로 쓰였다 */
const BAD: [string, string[]][] = [
  ['0.2 최대 점 X+2E15', [BLK1, 'BLK FORM 0.2 X+2E15 Y+100 Z+0']],
  ['0.1 최소 점 X-2000000000000000', ['BLK FORM 0.1 Z X-2000000000000000 Y+0 Z-40', 'BLK FORM 0.2 X+100 Y+100 Z+0']],
  ['0.2 증분 IX+2E15', [BLK1, 'BLK FORM 0.2 IX+2E15 IY+100 IZ+40']],
  ['0.2 Q 변수 X+Q1(Q1 = 2E15)', ['Q1 = 2E15', BLK1, 'BLK FORM 0.2 X+Q1 Y+100 Z+0']],
  // CYLINDER의 R·L은 지수 글(2E15)을 읽지 않는다(findWord — 그 줄 전체를 경고 없이 건너뜀, README 남은 일) — 자릿수 글로
  ['CYLINDER 반지름 R2000000000000000', ['BLK FORM CYLINDER Z R2000000000000000 L40']],
  ['CYLINDER 길이 L2000000000000000', ['BLK FORM CYLINDER Z R50 L2000000000000000']],
];

describe('387차 공작물 상자(BLK FORM) 좌표 한도', () => {
  it('한도 밖 상자 여섯은 쓰지 않고 해석 경고 하나로 알린다 — 장면 범위는 경로 그대로(고치기 전 여섯 모두 경고 없이 상자)', () => {
    const silent = BAD.filter(([, v]) => {
      const r = view(v);
      return r.stock || !r.warns.includes(MSG);
    }).map(([name]) => name);
    expect(silent).toEqual([]);
    for (const [name, v] of BAD) expect(view(v), name).toEqual({ warns: [MSG], stock: false, box: PATH_BOX });
  });

  it('한도 안 상자는 앞 그대로(경고 0·상자 그림·범위에 상자 — 한도 1e15 바로 그 값도)', () => {
    expect(view([BLK1, 'BLK FORM 0.2 X+100 Y+100 Z+0'])).toEqual({ warns: [], stock: true, box: [0, 0, -40, 100, 100, 5] });
    expect(view([BLK1, 'BLK FORM 0.2 X+1E15 Y+100 Z+0'])).toEqual({ warns: [], stock: true, box: [0, 0, -40, 1e15, 100, 5] });
    expect(view(['BLK FORM CYLINDER Z R50 L40'])).toEqual({ warns: ['BLK FORM CYLINDER는 둘레 상자로 그림'], stock: true, box: [-50, -50, -40, 50, 50, 5] });
    expect(view([])).toEqual({ warns: [], stock: false, box: PATH_BOX });
  });

  it('새 경고는 네 사전에 있고 옮기면 한글이 남지 않는다', () => {
    for (const l of LANGS) expect(dict(l)[MSG], l).toBeTruthy();
    for (const l of LANGS) expect(translate(MSG, l), l).not.toMatch(/[가-힣]/);
    expect(translate(MSG, 'en')).toBe('Workpiece box (BLK FORM) coordinates are too large — not used');
  });
});
