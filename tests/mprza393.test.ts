import { describe, expect, it } from 'vitest';
import { parseMpr, type MprContourOp } from '../src/mpr';

// 393차: 윤곽 깎기(Konturfraesen) ZA="@d"의 d를 `Number(…) || 0`으로 읽어
// 변수·식(@T·@D/2)이면 경고 없이 0(윤곽 Z 그대로 — 얕게 그림), @1E400이면 무한 Z, @1E30이면 판 한도 밖 Z가
// 경고 없이 경로에 들어가던 것 — 다른 매크로 값과 같은 식 계산(변수·식·판 한도·「계산할 수 없음」 경고)으로 읽는다.
const mpr = (za: string): string => `[H
VERSION="4.0"
INCH="0"
_BSX=600
_BSY=400
_BSZ=19

[001
D="19"
KM="Dicke"
T="3"
KM="Tiefe"

]1
$E0
KP
X=50
Y=50
Z=D

$E1
KL
X=550
Y=50

$E2
KL
X=550
Y=350

<100 \\WerkStck\\
LA="600"
BR="400"
DI="D"

<105 \\Konturfraesen\\
EA="1:0"
EE="1:2"
TNO="101"
ZA="${za}"
!
`;

const read = (za: string): { zs: number[]; bad: string[] } => {
  const p = parseMpr(mpr(za), { name: 'za393.mpr' });
  const op = p.operations.find((o) => o.kind === 'contour') as MprContourOp | undefined;
  return {
    zs: (op?.path ?? []).map((q) => q.z),
    bad: p.warnings.filter((w) => w.includes('계산할 수 없음')),
  };
};

describe('MPR 윤곽 깎기 ZA="@d" 깊이 값(393차)', () => {
  it('변수·식이면 그 값만큼 윤곽 Z에서 깊게(경고 없이 0이 아님)', () => {
    expect(read('@T')).toEqual({ zs: [16, 16, 16], bad: [] });
    expect(read('@D/2')).toEqual({ zs: [9.5, 9.5, 9.5], bad: [] });
  });

  it('무한·판 한도 밖·모르는 변수는 경로에 넣지 않고 「계산할 수 없음」 경고 하나', () => {
    for (const za of ['@1E400', '@1E30', '@-1E30', '@NOPE']) {
      const r = read(za);
      expect(r.zs, za).toEqual([19, 19, 19]);
      expect(r.bad, za).toHaveLength(1);
      expect(r.bad[0], za).toContain('Konturfraesen ZA');
    }
  });

  it('가드: 수 글은 앞과 같다(@2·@0·@-1.5·@ 2·빈 @), 경고 0', () => {
    expect(read('@2')).toEqual({ zs: [17, 17, 17], bad: [] });
    expect(read('@0')).toEqual({ zs: [19, 19, 19], bad: [] });
    expect(read('@-1.5')).toEqual({ zs: [20.5, 20.5, 20.5], bad: [] });
    expect(read('@ 2')).toEqual({ zs: [17, 17, 17], bad: [] });
    expect(read('@')).toEqual({ zs: [19, 19, 19], bad: [] });
  });

  it('가드: @ 없는 ZA도 식을 읽는다(564차부터 판 아랫면에서 잰 높이)', () => {
    expect(read('5')).toEqual({ zs: [5, 5, 5], bad: [] });
    expect(read('T')).toEqual({ zs: [3, 3, 3], bad: [] });
  });
});

// 564차: @ 없는 ZA는 판 아랫면(Z 0)에서 잰 높이(SM="1"이면 윗면에서 잰 깊이). 전에는 늘 윗면에서 잰 깊이로 읽어 관통(ZA=0)이 판 윗면에 그려졌다.
describe('MPR 윤곽 깎기 ZA의 기준(564차)', () => {
  const op = (za: string, extra = ''): MprContourOp => {
    const text = mpr(za).replace(/ZA="[^"]*"\n!/, `${za === '' ? '' : `ZA="${za}"\n`}${extra}!`);
    return parseMpr(text).operations.find((o) => o.kind === 'contour') as MprContourOp;
  };
  const at = (za: string, extra = ''): [number | undefined, number | undefined] => [op(za, extra).path![0]!.z, op(za, extra).depth];

  it('여러 번에 나눠 내려가는 차례(두께 19에 13 → 7 → 1 → -1)가 높이 그대로이고 깊이는 윗면에서', () => {
    expect(['13', '7', '1', '-1'].map((v) => at(v))).toEqual([
      [13, 6],
      [7, 12],
      [1, 18],
      [-1, 20],
    ]);
  });

  it('ZA=0은 관통(아랫면), 두께와 같으면 윗면(깊이 없음)', () => {
    expect(at('0', 'SM="0"\n')).toEqual([0, 19]);
    expect(at('D')).toEqual([19, undefined]);
  });

  it('SM="1"은 윗면에서 잰 깊이 — 두께 + 10이면 아랫면 밑 10', () => {
    expect(at('D+10', 'SM="1"\n')).toEqual([-10, 29]);
    expect(at('5', 'SM="1"\n')).toEqual([14, 5]);
  });

  it('가드: ZA 없이 TI만 있으면 전처럼 윗면에서 잰 깊이, "@d"는 윤곽 Z에서', () => {
    expect(at('', 'TI="5"\n')).toEqual([14, 5]);
    expect(at('@2')).toEqual([17, 2]);
  });
});
