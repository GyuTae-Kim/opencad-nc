/**
 * 398차: 388차가 남긴 「BLK FORM 값이 정해지지 않은 Q 변수라 NaN이 되는 꼴의 경고 글(갈래에 따라 「좌표가 너무 커서」로 알릴 수 있음 —
 * 확인 안 함)」(README 남은 일 388차 줄). Q 변수가 든 공작물 상자 값을 세어 보니 NaN·무한이 상자까지 가는 길이 없었다(셈 0):
 * - 값은 `value()` → `expr()`로 읽고, Q 변수는 정해지지 않으면 0(프로그램 전체 뜻)이며, 식 결과가 유한하지 않으면(0으로 나눔·넘침)
 *   `ExprError`로 그 블록을 「읽을 수 없는 블록」으로 알린다(53차) — 상자 검사(`setStock`, 「좌표가 너무 커서」)까지 가지 않는다.
 * - NaN은 빠진 축뿐이고 0.2가 「값을 읽지 못해 쓰지 않음」으로 알린다(388차). CYLINDER의 R·L은 자릿수·Q 하나만 받아(`findWord`)
 *   식은 빠짐으로 읽혀 같은 경고가 난다.
 * 이 시험이 그 셈을 굳힌다 — 읽지 못한 값이 「너무 커서」로 알려지면(상자 검사로 NaN이 새면) 실패한다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';

const UNREAD_MSG = '공작물 상자(BLK FORM) 값을 읽지 못해 쓰지 않음';
const BIG_MSG = '공작물 상자(BLK FORM) 좌표가 너무 커서 쓰지 않음';
const CYL_MSG = 'BLK FORM CYLINDER는 둘레 상자로 그림';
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

/** Q 변수 식이 유한한 수가 아닌(읽지 못한) 공작물 상자 값 — 상자는 쓰지 않고, 「너무 커서」가 아닌 읽지 못한 까닭으로 알린다 */
const UNREAD: [string, string[]][] = [
  ['0.2 X가 0으로 나눈 Q 식', [BLK1, 'BLK FORM 0.2 X+Q5/0 Y+100 Z+0']],
  ['0.2 X가 넘친 Q 식', ['FN 0: Q5 = +1E300', BLK1, 'BLK FORM 0.2 X+Q5*Q5 Y+100 Z+0']],
  ['0.2 증분 IX가 0으로 나눈 Q 식', [BLK1, 'BLK FORM 0.2 IX+Q5/0 Y+100 Z+0']],
  ['0.1 Z가 0으로 나눈 Q 식', ['BLK FORM 0.1 Z X+0 Y+0 Z-Q5/0', 'BLK FORM 0.2 X+100 Y+100 Z+0']],
  ['CYLINDER R이 Q 식', ['BLK FORM CYLINDER Z R+Q5/0 L40']],
  ['CYLINDER L이 넘친 Q 식', ['FN 0: Q5 = +1E300', 'BLK FORM CYLINDER Z R50 L+Q5*Q5']],
];

describe('398차 Q 변수가 든 공작물 상자(BLK FORM) 값의 경고 글', () => {
  it('읽지 못한 Q 식 여섯은 상자 없이 「읽을 수 없는 블록」·「값을 읽지 못해」로 알리고 「너무 커서」는 0(셈 0 — 고치기 전에도 0)', () => {
    const big = UNREAD.filter(([, v]) => view(v).warns.includes(BIG_MSG)).map(([name]) => name);
    expect(big).toEqual([]);
    for (const [name, v] of UNREAD) {
      const r = view(v);
      expect(r.stock, name).toBe(false);
      expect(r.box, name).toEqual(PATH_BOX);
      expect(r.warns.length, name).toBeGreaterThan(0);
      for (const w of r.warns) expect(w === UNREAD_MSG || w.startsWith('읽을 수 없는 블록 — '), `${name}: ${w}`).toBe(true);
    }
  });

  it('읽은 Q 값은 앞 그대로 상자를 쓰고, 정말 큰 Q 값만 「너무 커서」로 알린다', () => {
    expect(view(['FN 0: Q5 = +100', BLK1, 'BLK FORM 0.2 X+Q5 Y+100 Z+0'])).toEqual({ warns: [], stock: true, box: [0, 0, -40, 100, 100, 5] });
    expect(view(['FN 0: Q1 = +50', 'FN 0: Q2 = +40', 'BLK FORM CYLINDER Z R+Q1 L+Q2'])).toEqual({ warns: [CYL_MSG], stock: true, box: [-50, -50, -40, 50, 50, 5] });
    expect(view(['FN 0: Q5 = +2E15', BLK1, 'BLK FORM 0.2 X+Q5 Y+100 Z+0'])).toEqual({ warns: [BIG_MSG], stock: false, box: PATH_BOX });
  });
});
