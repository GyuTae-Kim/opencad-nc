/**
 * 463차: LinuxCNC o-코드 `if`·`elseif`·`while`·`do … while`·`repeat` 줄에 식(`[…]`)이 아예 없으면 알림 없이 0(거짓)이 되던 것.
 * 파서는 `call`이 아닌 o-코드 낱말 뒤에 `[`가 없으면 값을 비워 두고(식이 있는데 깨졌으면 「읽을 수 없는 블록」으로 이미 알림),
 * 실행 칸은 빈 값을 거짓·0번으로 읽어 `if`·`elseif`는 거짓 갈래로, `while`·`repeat`는 몸통을 건너뛰고, `do … while`은 되돌지 않는다 —
 * 블록이 통째로 빠지는데 까닭을 알 수 없었다. 그림은 그대로(지금처럼 0으로 봄) 두고 o-코드 원문 꼴로 알림 하나를 더한다.
 * 다섯 낱말이 한 원문을 쓴다(낱말은 소문자). 값이 쓰이지 않는 자리(앞 갈래를 탄 `elseif`)는 알리지 않는다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { moveEnd, type NcProgram } from '../src/model';

const KEY = 'o{0} {1}: 식이 없어 0(거짓)으로 봄';
const msg = (label: string, kw: string): string => KEY.replace('{0}', label).replace('{1}', kw);
const NEW = /식이 없어 0\(거짓\)으로 봄/;
const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const dict = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url), 'utf8'));

const run = (text: string): NcProgram => parseGcode(text, { initialPosition: [0, 0, 0], dialect: 'linuxcnc' });
const xs = (p: NcProgram): number[] => {
  const out: number[] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(Math.round(moveEnd(p.moves, i)[0] * 1000) / 1000);
  return out;
};
const said = (p: NcProgram, kw: string): number => p.warnings.filter((w) => w.includes(msg('100', kw))).length;
const anyNew = (p: NcProgram): number => p.warnings.filter((w) => NEW.test(w)).length;

/** 낱말마다 프로그램 틀(e = 낱말 뒤 글 — ''이면 식 없음)과 식 없음·[0]·참 식의 X 끝점 */
const CASES: { kw: string; prog: (e: string) => string; truthy: string; bare: number[]; yes: number[] }[] = [
  {
    kw: 'if',
    prog: (e) => `G0 X1\no100 if${e}\nG0 X2\no100 else\nG0 X3\no100 endif\nG0 X99\n`,
    truthy: ' [1]',
    bare: [1, 3, 99],
    yes: [1, 2, 99],
  },
  {
    kw: 'elseif',
    prog: (e) => `G0 X1\no100 if [0]\nG0 X2\no100 elseif${e}\nG0 X3\no100 else\nG0 X4\no100 endif\nG0 X99\n`,
    truthy: ' [1]',
    bare: [1, 4, 99],
    yes: [1, 3, 99],
  },
  {
    kw: 'while',
    prog: (e) => `#1=0\nG0 X1\no100 while${e}\n#1=[#1+1]\nG0 X[#1*10]\no100 endwhile\nG0 X99\n`,
    truthy: ' [#1LT3]',
    bare: [1, 99],
    yes: [1, 10, 20, 30, 99],
  },
  {
    // do … while: 몸통은 한 번 돌고 끝의 while이 되돌지 않음
    kw: 'while',
    prog: (e) => `#1=0\nG0 X1\no100 do\n#1=[#1+1]\nG0 X[#1*10]\no100 while${e}\nG0 X99\n`,
    truthy: ' [#1LT3]',
    bare: [1, 10, 99],
    yes: [1, 10, 20, 30, 99],
  },
  {
    kw: 'repeat',
    prog: (e) => `#1=0\nG0 X1\no100 repeat${e}\n#1=[#1+1]\nG0 X[#1*10]\no100 endrepeat\nG0 X99\n`,
    truthy: ' [3]',
    bare: [1, 99],
    yes: [1, 10, 20, 30, 99],
  },
];
const NAMES = ['if', 'elseif', 'while … endwhile', 'do … while', 'repeat'];

describe('463차 식이 없는 o-코드 제어 줄', () => {
  CASES.forEach((c, i) => {
    it(`${NAMES[i]}: 식이 없으면 알림 하나 — 그림은 [0]과 같고 짝 뒤로 이어 감(고치기 전 알림 0)`, () => {
      const p = run(c.prog(''));
      expect(said(p, c.kw)).toBe(1);
      expect(anyNew(p)).toBe(1);
      expect(xs(p)).toEqual(c.bare);
      expect(xs(p)).toEqual(xs(run(c.prog(' [0]'))));
      expect(p.warnings.some((w) => w.includes('짝이 되는'))).toBe(false);
    });
  });

  it('대조: 식이 있으면([0]·참 식·[3]) 새 알림 0, 그림은 지금 그대로', () => {
    CASES.forEach((c, i) => {
      const zero = run(c.prog(' [0]'));
      const yes = run(c.prog(c.truthy));
      expect(anyNew(zero), NAMES[i]).toBe(0);
      expect(anyNew(yes), NAMES[i]).toBe(0);
      expect(xs(zero), NAMES[i]).toEqual(c.bare);
      expect(xs(yes), NAMES[i]).toEqual(c.yes);
    });
  });

  it('고리 안에서 되풀이돼도 같은 알림은 하나로 모임(repeat [3] 안의 식 없는 if)', () => {
    const p = run('#2=0\no200 repeat [3]\n#2=[#2+1]\no100 if\nG0 X5\no100 endif\nG0 X[#2*10]\no200 endrepeat\n');
    expect(said(p, 'if')).toBe(1);
    expect(xs(p)).toEqual([10, 20, 30]);
  });

  it('가드: 앞 갈래를 탄 elseif(식을 보지 않음)·빈 변수 식·깨진 식은 새 알림 0', () => {
    const taken = run('G0 X1\no100 if [1]\nG0 X2\no100 elseif\nG0 X3\no100 endif\nG0 X99\n');
    expect(anyNew(taken)).toBe(0);
    expect(xs(taken)).toEqual([1, 2, 99]);
    const vacant = run('G0 X1\no100 if [#99]\nG0 X2\no100 endif\nG0 X99\n');
    expect(anyNew(vacant)).toBe(0);
    expect(xs(vacant)).toEqual([1, 99]);
    const broken = run('G0 X1\no100 if [1+]\nG0 X2\no100 endif\nG0 X99\n');
    expect(anyNew(broken)).toBe(0);
    // 알림 글 앞에는 「n번 줄: 」이 붙는다(NcWarnings.list)
    expect(broken.warnings.some((w) => w.includes('읽을 수 없는 블록'))).toBe(true);
  });

  it('사전 넷에 새 원문 — 값은 {0}·{1}을 품고 한글이 없음', () => {
    for (const lang of LANGS) {
      const v = dict(lang)[KEY];
      expect(v, lang).toBeTruthy();
      expect(v, lang).toContain('{0}');
      expect(v, lang).toContain('{1}');
      expect(/[가-힣]/.test(v ?? ''), lang).toBe(false);
    }
  });
});
