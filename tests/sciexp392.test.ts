/**
 * 392차: 391차가 남긴 Siemens 꼴 — 수에 바로 붙은 지수 글(`X=1E400`·`X1E3`·`R1=2E2`)은 `Scan.number()`가 앞 수(1)만 읽고
 * 남은 `E400`이 한 글자 주소 E로 갈려(E 낱말은 어디서도 쓰지 않음) 경고 없이 X=1로 그려졌다. Sinumerik의 지수 꼴은 `EX`(1EX3)라
 * `1E400`을 값으로 받을지는 결정 거리 — 받지 않고, 같은 해석기의 다른 읽지 못한 값(X=1/0·X=·SQRT(-1))처럼
 * 「읽을 수 없는 블록 — 지수 글 '…'은(는) 읽지 않음」으로 알린다(그 블록은 그리지 않음).
 * 방언은 내용으로 가린다(확장자가 아님) — 표지 없는 글은 일반 G-code 길로 가므로 첫 줄에 Siemens 머리 `%_N_…_MPF`를 둔다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { translate } from '../site/i18n.mjs';

const KEY = "지수 글 '{0}'은(는) 읽지 않음";
const reason = (t: string): string => KEY.replace('{0}', t);
const msg = (t: string): string => `읽을 수 없는 블록 — ${reason(t)}`;
const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const dict = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url), 'utf8'));
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const round = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const UNREAD = '읽을 수 없는 블록';

/** 블록 b를 G1 Z-1 다음 줄에 둔 Siemens 프로그램(b가 null이면 그 줄을 뺀 프로그램) */
const prog = (b: string | null): string =>
  ['%_N_T392_MPF', 'G0 X0 Y0 Z5', 'G1 Z-1 F100', ...(b === null ? [] : [b]), 'G1 X0 Y0', 'M30'].join('\n') + '\n';
const view = (b: string | null) => {
  const r = parseForView('a.mpf', new TextEncoder().encode(prog(b)), {});
  const bb = r.scene.bounds;
  return { dialect: r.nc?.dialect, warns: texts(r.nc?.warnItems), box: bb ? [...bb.min, ...bb.max].map(round) : null };
};
const unread = (ws: string[]): string[] => ws.filter((w) => w.startsWith(UNREAD));

/** 수에 붙은 지수 글이 든 블록 · 알릴 지수 글 — 고치기 전에는 모두 경고 0으로 앞 수만 값이 되었다 */
const SIEM: [string, string, string][] = [
  ['X=1E400', 'G1 X=1E400 Y5', '1E400'],
  ['한 글자 주소 X1E3', 'G1 X1E3 Y5', '1E3'],
  ['음 지수 X=1.5E-3', 'G1 X=1.5E-3 Y5', '1.5E-3'],
  ['식 안 X=2*1E1', 'G1 X=2*1E1 Y5', '1E1'],
  ['부호 지수 Y=-1E+1', 'G1 X5 Y=-1E+1', '1E+1'],
  ['이송 F=1E3', 'G1 X5 F=1E3', '1E3'],
  ['변수 R1=2E2', 'R1=2E2', '2E2'],
];

describe('392차 수에 붙은 지수 글(Siemens)', () => {
  it('지수 글 일곱은 「읽을 수 없는 블록 — 지수 글」 하나로 알리고 그 블록은 그리지 않는다(고치기 전 일곱 모두 경고 0)', () => {
    expect(view(null).dialect).toBe('siemens');
    const silent = SIEM.filter(([, b, t]) => !view(b).warns.includes(msg(t))).map(([name]) => name);
    expect(silent).toEqual([]);
    const clean = view(null);
    for (const [name, b, t] of SIEM) {
      const v = view(b);
      expect(unread(v.warns), name).toEqual([msg(t)]);
      expect(
        v.warns.filter((w) => !w.startsWith(UNREAD)),
        name,
      ).toEqual(clean.warns);
      expect(v.box, name).toEqual(clean.box);
    }
  });

  it('지수 글이 아닌 값은 앞 그대로(새 경고 0) — 띄어 쓴 E 낱말·식·함수 EXP·주석 안 지수 글', () => {
    for (const b of ['G1 X10.5 Y-5', 'R1=10 G1 X=R1*2 Y=.5', 'G1 X=EXP(0) Y5', 'G1 X10 Y5 ; X=1E3', 'G1 X10 E5']) expect(unread(view(b).warns), b).toEqual([]);
    // 띄어 쓴 E 낱말은 전처럼 그 낱말만 무시하고 X10으로 간다
    expect(view('G1 X10 E5')).toEqual(view('G1 X10'));
  });

  it('Sinumerik 지수 꼴 EX(1EX3)는 429차가 값으로 받는다 — 낱말 EX3 무시 알림 없이 X=1000으로 간다(tests/sinexp429.test.ts)', () => {
    const v = view('G1 X=1EX3 Y5');
    expect(unread(v.warns)).toEqual([]);
    expect(v.warns).not.toContain("Siemens 낱말 'EX3'은(는) 무시함");
    expect(v.box).toEqual(view('G1 X=1000 Y5').box);
  });

  it('새 까닭은 네 사전에 있고 옮기면 한글이 남지 않는다(지수 글은 그대로)', () => {
    for (const l of LANGS) expect(dict(l)[KEY], l).toBeTruthy();
    for (const l of LANGS) expect(translate(reason('1E400'), l), l).not.toMatch(/[가-힣]/);
    for (const l of LANGS) expect(translate(reason('1E400'), l), l).toContain('1E400');
    expect(translate(reason('1E400'), 'en')).toBe("Exponent notation '1E400' is not read");
  });

  it('정적 셈: Scan.number()는 수에 붙은 지수 글을 던진다', () => {
    const src = readFileSync(new URL('../src/siemens.ts', import.meta.url), 'utf8');
    const body = src.split('  number(): number | undefined {')[1]!.split('\n  }\n')[0]!;
    expect(body).toContain('throw new ExprError(');
    expect(body).toContain('지수 글');
  });
});
