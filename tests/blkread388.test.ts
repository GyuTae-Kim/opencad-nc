/**
 * 388차: 387차가 남긴 「BLK FORM CYLINDER의 R·L이 지수 글(R2E15)이면 그 줄 전체를 경고 없이 건너뜀 · BLK FORM 0.2 축이 빠지면(NaN)
 * 상자 없이 경고 0」(README 남은 일 387차 줄). 읽지 못한 값 때문에 공작물 상자를 그리지 않으면서 해석 경고도 내지 않아,
 * 사용자는 상자가 왜 없는지 알 길이 없었다(읽지 못한 것은 알린다는 원칙 어김). 이제 해석 경고 하나로 알린다.
 * 지수 글을 R·L 값으로 받을지는 설명서 입력 꼴 근거 거리라 그대로 둔다(읽지 않고 알리기만).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { translate } from '../site/i18n.mjs';

const MSG = '공작물 상자(BLK FORM) 값을 읽지 못해 쓰지 않음';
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

/** 읽지 못한 값이 든 공작물 상자 여덟 — 고치기 전에는 모두 상자도 경고도 없었다 */
const UNREAD: [string, string[]][] = [
  ['CYLINDER 반지름 지수 R2E15', ['BLK FORM CYLINDER Z R2E15 L40']],
  ['CYLINDER 지름 지수 D1E2', ['BLK FORM CYLINDER Z D1E2 L40']],
  ['CYLINDER 길이 지수 L4E1(한도 안 값)', ['BLK FORM CYLINDER Z R50 L4E1']],
  ['CYLINDER 반지름 빠짐', ['BLK FORM CYLINDER Z L40']],
  ['CYLINDER 길이 빠짐', ['BLK FORM CYLINDER Z R50']],
  ['0.2 Z축 빠짐', [BLK1, 'BLK FORM 0.2 X+100 Y+100']],
  ['0.1 Z축 빠짐', ['BLK FORM 0.1 Z X+0 Y+0', 'BLK FORM 0.2 X+100 Y+100 Z+0']],
  ['0.2 앞 0.1 없음', ['BLK FORM 0.2 X+100 Y+100 Z+0']],
];

describe('388차 읽지 못한 공작물 상자(BLK FORM) 값', () => {
  it('읽지 못한 값이 든 상자 여덟은 쓰지 않고 해석 경고 하나로 알린다 — 장면 범위는 경로 그대로(고치기 전 여덟 모두 경고 0)', () => {
    const silent = UNREAD.filter(([, v]) => !view(v).warns.includes(MSG)).map(([name]) => name);
    expect(silent).toEqual([]);
    for (const [name, v] of UNREAD) expect(view(v), name).toEqual({ warns: [MSG], stock: false, box: PATH_BOX });
  });

  it('읽은 상자는 앞 그대로(새 경고 0 — 지수 글 0.2·한도 밖 387차 경고·CYLINDER 둘레 상자 경고)', () => {
    expect(view([BLK1, 'BLK FORM 0.2 X+100 Y+100 Z+0'])).toEqual({ warns: [], stock: true, box: [0, 0, -40, 100, 100, 5] });
    expect(view([BLK1, 'BLK FORM 0.2 X+1E2 Y+100 Z+0'])).toEqual({ warns: [], stock: true, box: [0, 0, -40, 100, 100, 5] });
    expect(view(['BLK FORM CYLINDER Z R50 L40'])).toEqual({ warns: ['BLK FORM CYLINDER는 둘레 상자로 그림'], stock: true, box: [-50, -50, -40, 50, 50, 5] });
    expect(view(['BLK FORM CYLINDER Z D100 L40'])).toEqual({ warns: ['BLK FORM CYLINDER는 둘레 상자로 그림'], stock: true, box: [-50, -50, -40, 50, 50, 5] });
    expect(view([BLK1, 'BLK FORM 0.2 X+2E15 Y+100 Z+0'])).toEqual({ warns: ['공작물 상자(BLK FORM) 좌표가 너무 커서 쓰지 않음'], stock: false, box: PATH_BOX });
    expect(view([])).toEqual({ warns: [], stock: false, box: PATH_BOX });
  });

  it('새 경고는 네 사전에 있고 옮기면 한글이 남지 않는다', () => {
    for (const l of LANGS) expect(dict(l)[MSG], l).toBeTruthy();
    for (const l of LANGS) expect(translate(MSG, l), l).not.toMatch(/[가-힣]/);
    expect(translate(MSG, 'en')).toBe('Workpiece box (BLK FORM) value could not be read — not used');
  });
});
