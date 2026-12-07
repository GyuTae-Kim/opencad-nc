/**
 * 406차: 404·405차가 미룬 Fanuc 쪽 — `G52`·`G92`·`G10 L2`·`G68`·`G51`의 값 없는 축 낱말(`G52 X Y5` 꼴).
 * 첫 셈 0: 일반 블록 읽기(gcode.ts parseSlow)는 한 글자 주소 뒤에 값이 없으면 다음 글자를 식으로 읽다가
 * ExprError(「알 수 없는 식」·「식이 끝났다」)를 내고, 그 블록을 「읽을 수 없는 블록」으로 알린 뒤 통째로 건너뛴다 —
 * 값 없는 축을 말없이 0으로 넣거나 그 낱말만 말없이 빼지 않는다. Fanuc·Haas·일반 ISO·Mach3와
 * Okuma(따로 방언이 아니라 Fanuc 방언 + Okuma 표지 — looksOkuma)·Mazak(src에 따로 방언 없음 — Fanuc·ISO 길)이 같은 길이다.
 * 이 시험은 그 동작을 가드로 굳힌다: 값 없는 축 낱말이 든 좌표계 블록은 경고 하나와 그 블록을 뺀 것과 같은 그림(X0으로 읽은 그림이 아님).
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';

type D = 'fanuc' | 'haas' | 'okuma' | 'iso' | 'mach3';
const DIALECTS: readonly D[] = ['fanuc', 'haas', 'okuma', 'iso', 'mach3'];
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const prog = (d: D, v: string[]): string =>
  [...(d === 'okuma' ? ['(OKUMA OSP)'] : []), 'G90 G17 G21', 'G0 X0 Y0 Z5', ...v, 'G1 Z-1 F100', 'G1 X10', 'G1 Y10', 'G0 Z5', 'M30'].join('\n') + '\n';
const view = (d: D, v: string[]) => {
  const r = parseForView('v.nc', new TextEncoder().encode(prog(d, v)), { dialect: d === 'okuma' ? 'fanuc' : d });
  const b = r.scene.bounds!;
  return { warns: texts(r.nc?.warnItems), box: [...b.min, ...b.max].map((n) => Number(n.toFixed(6)) + 0) };
};
const BAD = /^읽을 수 없는 블록/;

/** 값 없는 축 낱말이 든 블록(bare)이 그 블록을 뺀 꼴(skip)과 같은 그림이고, 경고는 읽을 수 없는 블록 하나만 더한다 */
const sameAsSkipped = (d: D, bare: string[], skip: string[]): void => {
  const a = view(d, bare);
  const o = view(d, skip);
  const tag = `${d}: ${bare.join(' / ')}`;
  expect(a.box, tag).toEqual(o.box);
  expect(a.warns.filter((w) => BAD.test(w)), tag).toHaveLength(1);
  expect(a.warns.filter((w) => !BAD.test(w)), tag).toEqual(o.warns);
  expect(o.warns.filter((w) => BAD.test(w)), tag).toEqual([]);
};

/** [값 없는 축 낱말 꼴, 그 블록을 뺀 꼴, 같은 블록의 X0 꼴] */
const CASES: readonly [string[], string[], string[]][] = [
  [['G52 X3', 'G52 X Y5'], ['G52 X3'], ['G52 X3', 'G52 X0 Y5']],
  [['G52 X3', 'G52XY5'], ['G52 X3'], ['G52 X3', 'G52X0Y5']],
  [['G52 X3', 'G52 Y5 X'], ['G52 X3'], ['G52 X3', 'G52 Y5 X0']],
  [['G0 X2 Y2', 'G92 X Y5'], ['G0 X2 Y2'], ['G0 X2 Y2', 'G92 X0 Y5']],
  [['G10 L2 P1 X Y5', 'G54'], ['G54'], ['G10 L2 P1 X0 Y5', 'G54']],
  [['G68 X Y5 R30'], [], ['G68 X0 Y5 R30']],
  [['G51 X Y5 P2'], [], ['G51 X0 Y5 P2']],
];

describe('406차 Fanuc 쪽 좌표계 명령의 값 없는 축 낱말 — 말없이 0으로 읽지 않고 읽을 수 없는 블록(가드)', () => {
  it('G52·G92·G10 L2·G68·G51: 값 없는 X가 든 블록은 알리고 건너뛴다 — 다섯 방언', () => {
    for (const d of DIALECTS) for (const [bare, skip] of CASES) sameAsSkipped(d, bare, skip);
  });

  it('Fanuc·Haas: 값 없는 X를 0으로 읽은 그림(X0 꼴)과 다르다', () => {
    for (const d of ['fanuc', 'haas'] as const) {
      for (const [bare, , zero] of CASES) {
        // G10 L2 P1 X0 Y5 + G54는 이 그림 상자로 블록을 뺀 꼴과 갈리지 않는다(같은 상자) — 위 두 시험만 본다
        if (bare[0]!.startsWith('G10')) continue;
        expect(view(d, bare).box, `${d}: ${bare.join(' / ')}`).not.toEqual(view(d, zero).box);
      }
    }
  });

  it('값을 적은 꼴은 읽을 수 없는 블록 0(옛 동작)', () => {
    // Okuma 꼴이 정말 Okuma 표지 길을 탔는지
    expect(view('okuma', []).warns.some((w) => w.startsWith('Okuma OSP 프로그램으로 보임'))).toBe(true);
    for (const d of DIALECTS) {
      for (const [, , zero] of CASES) expect(view(d, zero).warns.filter((w) => BAD.test(w)), `${d}: ${zero.join(' / ')}`).toEqual([]);
    }
  });
});
