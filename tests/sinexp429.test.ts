/**
 * 429차: 392차가 남긴 Siemens 꼴 — Sinumerik 설명서의 지수 꼴 `EX`(`R1=1.874EX8`·`R0=-0.1EX-5`)는 `Scan.number()`가
 * 앞 수만 읽고 남은 `EX3`을 따로 낱말로 갈라 「Siemens 낱말 'EX3'은(는) 무시함」 뒤 `X=1EX3`을 X=1로 그렸다(값이 1000배 틀림).
 * 이제 수에 바로 붙은 `EX[+-]n`을 값으로 받는다. 설명서 값 범위(10의 ±300제곱) 밖이라 넘치거나(무한) 0으로 사라지는 값은
 * 392차 `1E400`과 같은 「읽을 수 없는 블록 — 지수 글 '…'은(는) 읽지 않음」으로 알리고 그 블록은 그리지 않는다(사전 바꿈 0).
 * E 하나 꼴(`1E400`)을 값으로 받을지는 결정 거리 그대로(392차 시험).
 * 방언은 내용으로 가린다 — 첫 줄에 Siemens 머리 `%_N_…_MPF`를 둔다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';

const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const round = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const UNREAD = '읽을 수 없는 블록';
const msg = (t: string): string => `${UNREAD} — 지수 글 '${t}'은(는) 읽지 않음`;

/** 블록 b를 G1 Z-1 다음 줄에 둔 Siemens 프로그램(b가 null이면 그 줄을 뺀 프로그램) */
const prog = (b: string | null): string =>
  ['%_N_T429_MPF', 'G0 X0 Y0 Z5', 'G1 Z-1 F100', ...(b === null ? [] : [b]), 'G1 X0 Y0', 'M30'].join('\n') + '\n';
const view = (b: string | null) => {
  const r = parseForView('a.mpf', new TextEncoder().encode(prog(b)), {});
  const bb = r.scene.bounds;
  return { dialect: r.nc?.dialect, warns: texts(r.nc?.warnItems), box: bb ? [...bb.min, ...bb.max].map(round) : null };
};
const unread = (ws: string[]): string[] => ws.filter((w) => w.startsWith(UNREAD));

/** EX 지수 꼴 블록 · 같은 값을 소수로 쓴 블록 — 고치기 전에는 앞 수만 값이 되어 그림·경고가 달랐다 */
const SAME: [string, string, string][] = [
  ['X=1EX3', 'G1 X=1EX3 Y5', 'G1 X=1000 Y5'],
  ['한 글자 주소 X1EX3', 'G1 X1EX3 Y5', 'G1 X1000 Y5'],
  ['음 지수 Y=25EX-1', 'G1 X5 Y=25EX-1', 'G1 X5 Y=2.5'],
  ['부호 지수 X=-0.1EX+2', 'G1 X=-0.1EX+2 Y5', 'G1 X=-10 Y5'],
  ['식 안 X=2*1.5EX1', 'G1 X=2*1.5EX1 Y5', 'G1 X=30 Y5'],
  ['변수 R1=2EX2', 'R1=2EX2\nG1 X=R1 Y5', 'R1=200\nG1 X=R1 Y5'],
];

/** 설명서 값 범위 밖 EX 지수 꼴 · 알릴 지수 글 */
const OUT: [string, string, string][] = [
  ['넘침 X=1EX400', 'G1 X=1EX400 Y5', '1EX400'],
  ['사라짐 X=1EX-400', 'G1 X=1EX-400 Y5', '1EX-400'],
];

describe('429차 Sinumerik 지수 꼴 EX', () => {
  it('EX 지수 꼴 여섯은 같은 값을 소수로 쓴 블록과 그림·경고가 같다(고치기 전 여섯 모두 앞 수만 값)', () => {
    expect(view(null).dialect).toBe('siemens');
    const wrong = SAME.filter(([, b, plain]) => JSON.stringify(view(b)) !== JSON.stringify(view(plain))).map(([name]) => name);
    expect(wrong).toEqual([]);
    for (const [name, b] of SAME) expect(view(b).warns.filter((w) => w.includes("'EX")), name).toEqual([]);
  });

  it('값 범위 밖(넘침·사라짐)은 「읽을 수 없는 블록 — 지수 글」 하나로 알리고 그 블록은 그리지 않는다', () => {
    const clean = view(null);
    for (const [name, b, t] of OUT) {
      const v = view(b);
      expect(unread(v.warns), name).toEqual([msg(t)]);
      expect(
        v.warns.filter((w) => !w.startsWith(UNREAD)),
        name,
      ).toEqual(clean.warns);
      expect(v.box, name).toEqual(clean.box);
    }
  });

  it('수에 붙지 않은 EX는 앞 그대로 — 띄어 쓴 낱말 EX3은 무시한다고 알리고, 숫자 없는 EX는 값을 바꾸지 않는다', () => {
    const spaced = view('G1 X10 EX3');
    expect(unread(spaced.warns)).toEqual([]);
    expect(spaced.warns).toContain("Siemens 낱말 'EX3'은(는) 무시함");
    expect(spaced.box).toEqual(view('G1 X10').box);
    const bare = view('G1 X=1EX Y5');
    expect(unread(bare.warns)).toEqual([]);
    expect(bare.box).toEqual(view('G1 X=1 Y5').box);
  });
});
