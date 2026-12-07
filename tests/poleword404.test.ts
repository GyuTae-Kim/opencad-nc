/**
 * 404차: 403차 「다른 앱 후보」 — 변환·좌표계 명령의 값 없는 축 낱말을 `?? 0`으로 받는 다른 자리.
 * Siemens 극(G110·G111·G112)의 `wu?.value ?? 0`과 축별 프로그램 원점(G58·G59)의 `value !== undefined` 건너뜀을 셌다.
 * 첫 셈 0: 일반 블록의 한 글자 주소는 뒤 글자가 수일 때만 낱말이 되고(수를 못 읽으면 읽을 수 없는 블록),
 * 값 없는 `X`는 이름 낱말로 「Siemens 낱말 'X'은(는) 무시함」 경고를 낸다 — 위 `?? 0`은 낱말이 없을 때(뜻이 정해진 기본)만 걸린다.
 * 이 시험은 그 동작을 가드로 굳힌다: 값 없는 축 낱말은 경고 하나와 그 축을 빼고 적은 것과 같은 그림(말없이 0이 아님).
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';

const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const prog = (v: string[]): string =>
  ['G90 G17 G71', 'G0 X0 Y0 Z5', ...v, 'G1 Z-1 F100', 'G1 X10', 'G1 Y10', 'G0 Z5', 'M30'].join('\n') + '\n';
const view = (v: string[]) => {
  const r = parseForView('v.mpf', new TextEncoder().encode(prog(v)), { dialect: 'siemens' });
  const b = r.scene.bounds!;
  return { warns: texts(r.nc?.warnItems), box: [...b.min, ...b.max].map((n) => Number(n.toFixed(6)) + 0) };
};
const IGN = "Siemens 낱말 'X'은(는) 무시함";
const BAD = /읽을 수 없는 블록/;

/** 값 없는 X를 넣은 꼴(bare)이 X를 빼고 적은 꼴(omit)과 같은 그림이고, 경고는 IGN 하나만 더한다 */
const sameAsOmitted = (bare: string[], omit: string[]): void => {
  const a = view(bare);
  const o = view(omit);
  expect(a.box).toEqual(o.box);
  expect(a.warns.filter((w) => w === IGN)).toHaveLength(1);
  expect(a.warns.filter((w) => w !== IGN)).toEqual(o.warns);
  expect(o.warns).not.toContain(IGN);
};

describe('404차 Siemens 극·축별 원점의 값 없는 축 낱말 — 말없이 0으로 읽지 않고 무시 경고(가드)', () => {
  it('G58(대체)·G59(더하기): 값 없는 X는 그 축을 그대로 두고 알린다 — X0과 다른 그림', () => {
    sameAsOmitted(['TRANS X3', 'G58 X Y5'], ['TRANS X3', 'G58 Y5']);
    sameAsOmitted(['TRANS X3', 'G59 X Y5'], ['TRANS X3', 'G59 Y5']);
    // 값 없는 X를 0으로 읽었다면 G58 X0처럼 X 이동 3이 지워졌을 것이다
    expect(view(['TRANS X3', 'G58 X Y5']).box).not.toEqual(view(['TRANS X3', 'G58 X0 Y5']).box);
  });

  it('G110·G111·G112 극: 값 없는 X는 없는 축처럼 놓고 알린다', () => {
    sameAsOmitted(['G111 X Y10', 'G1 RP=5 AP=0'], ['G111 Y10', 'G1 RP=5 AP=0']);
    sameAsOmitted(['G0 X2 Y2', 'G110 X Y3', 'G1 RP=4 AP=90'], ['G0 X2 Y2', 'G110 Y3', 'G1 RP=4 AP=90']);
    sameAsOmitted(['G111 X4 Y4', 'G112 X Y2', 'G1 RP=1 AP=0'], ['G111 X4 Y4', 'G112 Y2', 'G1 RP=1 AP=0']);
  });

  it('보통 이동의 값 없는 축 낱말도 같은 경고', () => {
    sameAsOmitted(['G1 X Y3'], ['G1 Y3']);
  });

  it('읽는 꼴은 무시 경고·읽을 수 없는 블록 0', () => {
    for (const v of [
      ['TRANS X3', 'G58 X0 Y5'],
      ['TRANS X3', 'G59 X1 Y5'],
      ['G111 X0 Y10', 'G1 RP=5 AP=0'],
      ['G111 X4 Y4', 'G112 X1 Y2', 'G1 RP=1 AP=0'],
      ['G111 X=2 Y=3', 'G1 RP=1 AP=0'],
    ]) {
      const w = view(v).warns;
      expect(w).not.toContain(IGN);
      expect(w.filter((t) => BAD.test(t))).toEqual([]);
    }
  });

  it('수가 아닌 값(X=)은 읽을 수 없는 블록으로 알린다(옛 동작)', () => {
    expect(view(['G111 X= Y10', 'G1 RP=5 AP=0']).warns.filter((t) => BAD.test(t))).toHaveLength(1);
  });
});
