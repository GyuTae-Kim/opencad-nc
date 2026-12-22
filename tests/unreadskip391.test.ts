/**
 * 391차: 388차 꼴(읽지 못한 값을 경고 없이 건너뜀)을 다른 자리에서 찾음.
 * 지시문 grep(src/gcode.ts·siemens.ts·mpr.ts의 값 검사 뒤 `continue`·`return`)의 정적 셈은 0이었다 — `if (!Number.isFinite`
 * 둘은 ExprError를 던져 「읽을 수 없는 블록」으로 알리고, Siemens `?.value === undefined) continue;` 셋은 낱말이 없을 때만이다
 * (Siemens 수 낱말은 늘 값을 품는다). 합성 NC로 동작을 훑자 Heidenhain 평문 좌표 낱말 하나가 걸렸다:
 * `coords()`가 축 낱말 꼴(X+…·IY+…)이 자기 정규식(자릿수·Q 변수만)에 맞지 않으면 말없이 건너뛰어, `L X+1E1 Y+5`는 X가 빠진 채
 * (0, 5)로 가고 해석 경고는 0이었다(L·C·CR·CT 등 일곱 길이 같은 coords를 씀). 같은 방언의 극(CC)은 지수를 읽고 엉뚱한 글은 알린다.
 * 이제 380차 꼴로 「지금처럼 그 축만 빼고 그리되 알린다」 — 그림은 그대로. 지수 글을 좌표 값으로 받을지는 388차처럼 결정 거리로 둔다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { translate } from '../site/i18n.mjs';

const KEY = "좌표 낱말 '{0}'을(를) 읽지 못해 그 축은 빼고 그림";
const msg = (w: string): string => KEY.replace('{0}', w);
const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const dict = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url), 'utf8'));
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const round = (v: number): number => Math.round(v * 1000) / 1000 + 0;

const view = (name: string, src: string) => {
  const r = parseForView(name, new TextEncoder().encode(src), {});
  const b = r.scene.bounds;
  return { warns: texts(r.nc?.warnItems), box: b ? [...b.min, ...b.max].map(round) : null };
};
const heid = (v: string[]): string =>
  ['BEGIN PGM P MM', 'L X+0 Y+0 Z+5 FMAX', 'L Z-1 F100', ...v, 'L Z+5 FMAX', 'END PGM P MM'].map((s, i) => `${i} ${s}`).join('\n') + '\n';
const h = (v: string[]) => view('v.h', heid(v));

/** 읽지 못한 좌표 낱말이 든 블록 · 그 낱말을 뺀 같은 블록 · 그 낱말 — 고치기 전에는 모두 경고 0으로 그 축만 빠졌다 */
const UNREAD: [string, string[], string[], string][] = [
  ['L 지수 X+1E1', ['L X+1E1 Y+5'], ['L Y+5'], 'X+1E1'],
  ['L 글자 X+abc', ['L X+abc Y+5'], ['L Y+5'], 'X+abc'],
  ['L 쉼표 소수 X+1,5', ['L X+1,5 Y+5'], ['L Y+5'], 'X+1,5'],
  ['L 증분 IY+1E1', ['L X+10 IY+1E1'], ['L X+10'], 'IY+1E1'],
  ['L 부호 없는 지수 Z1E1', ['L X+10 Z1E1'], ['L X+10'], 'Z1E1'],
  ['CR 끝점 Y+1E1', ['CR X+10 Y+1E1 R+5 DR-'], ['CR X+10 R+5 DR-'], 'Y+1E1'],
  ['C 끝점 X+1E1', ['CC X+5 Y+0', 'C X+1E1 Y+0 DR+'], ['CC X+5 Y+0', 'C Y+0 DR+'], 'X+1E1'],
];

describe('391차 읽지 못한 좌표 낱말(Heidenhain 평문)', () => {
  it('읽지 못한 좌표 낱말 일곱은 그 축만 빼고 그리되 해석 경고 하나로 알린다 — 그림은 그 낱말을 뺀 블록과 같다(고치기 전 일곱 모두 경고 0)', () => {
    const silent = UNREAD.filter(([, bad, , w]) => !h(bad).warns.includes(msg(w))).map(([name]) => name);
    expect(silent).toEqual([]);
    for (const [name, bad, clean, w] of UNREAD) {
      const b = h(bad);
      const c = h(clean);
      expect(b.warns, name).toEqual([...c.warns, msg(w)]);
      expect(b.box, name).toEqual(c.box);
    }
  });

  it('읽은 좌표·좌표 아닌 낱말·축 글자만 있는 낱말은 앞 그대로(새 경고 0)', () => {
    const base = h([]).warns;
    expect(base).toEqual([]);
    // 감싼 틀의 `L Z-1 F100`이 뒤 M3 앞이라 「주축이 멈춘 채 절삭 이동」 하나뿐(좌표 낱말 경고 0)
    expect(h(['L X+10 Y+5 R0 F200 M3', 'L IX-5 IY+1.5', 'FN 0: Q1 = +10', 'L X+Q1 Y-Q1', 'L X+0 Y+0'])).toEqual({
      warns: ['주축이 멈춘 채(M5·M6·S0) 절삭 이동'],
      box: [0, -10, -1, 10, 6.5, 5],
    });
    // 부호만 있는 값은 전처럼 블록 전체를 읽을 수 없는 블록으로(값 식 오류)
    expect(h(['L X+ Y+5']).warns).toEqual([...base, '읽을 수 없는 블록 — 식이 끝났다']);
    // 극(CC)은 지수를 읽는다(앞 그대로 — 바꾸지 않음)
    expect(h(['CC X+5E0 Y+0', 'C X+10 Y+0 DR+'])).toEqual(h(['CC X+5 Y+0', 'C X+10 Y+0 DR+']));
  });

  it('새 경고는 네 사전에 있고 옮기면 한글이 남지 않는다(낱말은 그대로)', () => {
    for (const l of LANGS) expect(dict(l)[KEY], l).toBeTruthy();
    for (const l of LANGS) expect(translate(msg('X+1E1'), l), l).not.toMatch(/[가-힣]/);
    for (const l of LANGS) expect(translate(msg('X+1E1'), l), l).toContain('X+1E1');
    expect(translate(msg('X+1E1'), 'en')).toBe("Could not read the coordinate word 'X+1E1' — that axis is left out");
  });
});

describe('391차 다른 방언 가드 — 읽지 못한 값은 블록 경고(첫 셈 0을 굳힘)', () => {
  const prog = (b: string): string => `G0 X0 Y0 Z5\nG1 Z-1 F100\n${b}\nG1 X0 Y0\nM30\n`;
  const unread = (name: string, b: string): string[] => view(name, prog(b)).warns.filter((w) => w.startsWith('읽을 수 없는 블록 — '));

  it('Fanuc 꼴 셋·Siemens 꼴 넷은 「읽을 수 없는 블록」으로 알린다', () => {
    for (const b of ['G1 X[1/0] Y5', 'G1 X Y5', 'G1 X1..5 Y5']) expect(unread('a.nc', b), b).toHaveLength(1);
    for (const b of ['G1 X=1/0 Y5', 'G1 X= Y5', 'G1 X=SQRT(-1) Y5', 'G2 X10 Y0 CR=1/0']) expect(unread('a.mpf', b), b).toHaveLength(1);
  });

  it('정적 셈: 세 파일의 `if (!Number.isFinite` 줄은 모두 던지거나 알리고, Siemens 수 낱말은 늘 값을 품는다', () => {
    const src = (f: string): string => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    const quiet = ['gcode.ts', 'siemens.ts', 'mpr.ts'].flatMap((f) =>
      src(f)
        .split('\n')
        .map((s, i) => [`${f}:${i + 1}`, s] as const)
        .filter(([, s]) => s.includes('if (!Number.isFinite(') && !/throw |w\.add\(|warn/.test(s))
        .map(([at]) => at),
    );
    expect(quiet).toEqual([]);
    const pushes = src('siemens.ts')
      .split('\n')
      .filter((s) => s.includes('words.push({ name'));
    expect(pushes.length).toBeGreaterThan(0);
    for (const s of pushes) expect(s, s.trim()).toMatch(/value: v|str: s/);
    // Heidenhain coords(): 축 낱말 꼴이 정규식에 안 맞으면 알리는 줄이 있다(391차)
    const coords = src('heidenhain.ts').split('private coords(')[1]!.split('\n  }\n')[0]!;
    expect(coords).toContain('this.w.add(');
  });
});
