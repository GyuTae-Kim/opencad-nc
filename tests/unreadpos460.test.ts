/**
 * 460차: WangShi PGI에서 숫자로 읽히지 않는 위치 값이 알림 없이 그림을 바꾸던 두 자리(459차 남은 일 — 리드가 정한 첫 후보).
 * ① 모르는 요소의 x·y(src/wangs.ts 모르는 요소 갈래 — Values.opt 조용한 길): 못 읽으면 위치 점이 빠지고, 남는 글은
 *    「{요소}: 해석하지 못해 목록에만 넣음」뿐이라 어느 값 때문인지 알 수 없었다(x·y가 아예 없는 요소와 같은 글).
 * ② 사각 포켓 center축(centerOf): 못 읽고 확장 str축이 있으면 str + 크기/2 자리로 알림 없이 그렸다.
 * - 고침: 그림은 그대로 두고 449·450차 원문(「…을 숫자로 읽을 수 없어 그 꼭짓점을 뺌」)과 꼴을 맞춘 원문 둘로 알린다 —
 *   ①「{0}: {1} 값('{2}')을 숫자로 읽을 수 없어 위치 점을 뺌」, ②「{0}: {1} 값('{2}')을 숫자로 읽을 수 없어 {3} 기준으로 봄」.
 *   459차 원문(「…기본값으로 봄」)은 ①은 점을 빼고 ②는 다른 값으로 갈음하므로 뜻이 맞지 않아 다시 쓰지 않는다.
 * - 가드: 바른 값 · 빈 값(빠진 값은 알리지 않음 — 459차 결정 거리) · 한도 넘는 값은 380차 원문 하나뿐 · str가 없으면 이미 있는 멈춤 알림 · 네 사전.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePgi } from '../src/index';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const dict = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url), 'utf8'));
const E20 = '1' + '0'.repeat(20);
const BIG = '값이 너무 큼(판재 값 한도 넘음)';
const DROP_KEY = "{0}: {1} 값('{2}')을 숫자로 읽을 수 없어 위치 점을 뺌";
const STR_KEY = "{0}: {1} 값('{2}')을 숫자로 읽을 수 없어 {3} 기준으로 봄";
const UNREAD = '을 숫자로 읽을 수 없어 ';
const drop = (name: string, raw: string): string => `: ${name} 값('${raw}')을 숫자로 읽을 수 없어 위치 점을 뺌`;
const instead = (name: string, raw: string, str: string): string => `: ${name} 값('${raw}')을 숫자로 읽을 수 없어 ${str} 기준으로 봄`;
const BAD = ['abc', '?'];

type Op = { kind: string; at?: number[]; prism?: { outline: number[] } };
const pgi = (els: string[]): string =>
  '<?xml version="1.0" encoding="utf-8"?>\n<pgi>\n <panel length="400" width="300" thickness="18" name="p" quantity="1">\n' +
  '  <hole x="150" y="22" z="0" diameter="10" depth="12" direction="z-" enable="1" order="1"/>\n' +
  els.map((e) => `  ${e}\n`).join('') +
  ' </panel>\n</pgi>\n';
const read = (els: string[]): { warns: string[]; ops: Op[] } => {
  const part = parsePgi(pgi(els));
  return { warns: (part.warningItems ?? []).map((w) => w.text), ops: part.operations as Op[] };
};
const ends = (warns: string[], tail: string): string[] => warns.filter((w) => w.endsWith(tail));
const unreads = (warns: string[]): string[] => warns.filter((w) => w.includes(UNREAD));
const bigs = (warns: string[]): string[] => warns.filter((w) => w.includes(BIG));

/** 모르는 요소(윗면) — x·y는 글 그대로(빈 글이면 속성 없음과 견줌) */
const foo = (o: Record<string, string>): string =>
  `<foo ${Object.entries(o)
    .map(([k, v]) => `${k}="${v}"`)
    .join(' ')} direction="z-" enable="1" order="2"/>`;
const points = (ops: Op[]): number => ops.filter((o) => o.kind === 'other' && o.at).length;

/** 윗면 사각 포켓 50 × 30 — str축이 있으면 그 모서리 + 크기/2가 가운데(strX 40 → 65, strY 300 → 315) */
const pocket = (center: Record<string, string>, ext: Record<string, string>): string => {
  const attrs = { length: '50', width: '30', depth: '5', direction: 'z-', cornerRadius: '0', angle: '0', centerZ: '0', ...center };
  const a = Object.entries(attrs)
    .map(([k, v]) => `${k}="${v}"`)
    .join(' ');
  const e = Object.entries(ext)
    .map(([k, v]) => `<extension key="${k}" value="${v}"/>`)
    .join('');
  return `<pocket ${a} enable="1" order="2"><extensions>${e}</extensions></pocket>`;
};
const middle = (ops: Op[]): number[] | undefined => {
  const p = ops.find((o) => o.kind === 'pocket');
  if (!p?.prism) return undefined;
  const o = p.prism.outline;
  const xs = o.filter((_, i) => i % 3 === 0);
  const ys = o.filter((_, i) => i % 3 === 1);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};

describe('460차 ① PGI 모르는 요소 — 숫자로 읽히지 않는 x·y는 점을 빼되 알림(그림 그대로)', () => {
  const good = read([foo({ x: '10', y: '100' })]);
  for (const raw of BAD) {
    it(`x="${raw}" — 점 0개, 「위치 점을 뺌」 알림 하나`, () => {
      const r = read([foo({ x: raw, y: '100' })]);
      expect(points(r.ops)).toBe(0);
      expect(ends(r.warns, drop('x', raw))).toHaveLength(1);
      expect(r.warns).toHaveLength(good.warns.length + 1);
    });
    it(`y="${raw}" — 점 0개, 「위치 점을 뺌」 알림 하나`, () => {
      const r = read([foo({ x: '10', y: raw })]);
      expect(points(r.ops)).toBe(0);
      expect(ends(r.warns, drop('y', raw))).toHaveLength(1);
      expect(r.warns).toHaveLength(good.warns.length + 1);
    });
  }

  it('x·y 둘 다 못 읽으면 알림 둘(x, y 차례)', () => {
    const r = read([foo({ x: 'abc', y: '?' })]);
    expect(points(r.ops)).toBe(0);
    expect(r.warns.filter((w) => w.endsWith('위치 점을 뺌'))).toEqual([expect.stringMatching(/: x 값\('abc'\)/), expect.stringMatching(/: y 값\('\?'\)/)]);
  });

  it('가드: 바른 x·y는 점 하나 — 못 읽은 값 알림 0', () => {
    expect(points(good.ops)).toBe(1);
    expect(unreads(good.warns)).toEqual([]);
  });

  it('가드: 빈 x(빠진 값)는 알리지 않음 — x가 없는 요소와 같은 글·점 0개', () => {
    const blank = read([foo({ x: '', y: '100' })]);
    const none = read([foo({ y: '100' })]);
    expect(points(blank.ops)).toBe(0);
    expect(unreads(blank.warns)).toEqual([]);
    expect(blank.warns).toEqual(none.warns);
  });

  it('가드: 한도 넘는 x는 380차 원문 하나뿐(「위치 점을 뺌」 0)', () => {
    const r = read([foo({ x: E20, y: '100' })]);
    expect(points(r.ops)).toBe(0);
    expect(bigs(r.warns)).toHaveLength(1);
    expect(unreads(r.warns)).toEqual([]);
  });
});

describe('460차 ② PGI 사각 포켓 — 숫자로 읽히지 않는 center축은 str축 자리로 그리되 알림(그림 그대로)', () => {
  const blank = read([pocket({ centerX: '', centerY: '315' }, { strX: '40' })]);
  for (const raw of BAD) {
    it(`centerX="${raw}" + strX 40 — 가운데 (65, 315), 「strX 기준으로 봄」 알림 하나`, () => {
      const r = read([pocket({ centerX: raw, centerY: '315' }, { strX: '40' })]);
      expect(middle(r.ops)).toEqual([65, 315]);
      expect(ends(r.warns, instead('centerX', raw, 'strX'))).toHaveLength(1);
      expect(r.warns).toHaveLength(blank.warns.length + 1);
    });
  }

  it('centerY="abc" + strY 300 — 가운데 (65, 315), 「strY 기준으로 봄」 알림 하나', () => {
    const r = read([pocket({ centerX: '65', centerY: 'abc' }, { strY: '300' })]);
    expect(middle(r.ops)).toEqual([65, 315]);
    expect(ends(r.warns, instead('centerY', 'abc', 'strY'))).toHaveLength(1);
  });

  it('가드: 바른 centerX는 str축보다 앞섬 — 알림 0', () => {
    const r = read([pocket({ centerX: '65', centerY: '315' }, { strX: '999' })]);
    expect(middle(r.ops)).toEqual([65, 315]);
    expect(unreads(r.warns)).toEqual([]);
  });

  it('가드: 빈 centerX(빠진 값)는 알리지 않고 strX 자리 — centerX가 없는 포켓과 같은 글', () => {
    const none = read([pocket({ centerY: '315' }, { strX: '40' })]);
    expect(middle(blank.ops)).toEqual([65, 315]);
    expect(unreads(blank.warns)).toEqual([]);
    expect(blank.warns).toEqual(none.warns);
  });

  it('가드: str축이 없으면 이미 있는 멈춤 알림 하나(「기준으로 봄」 0)', () => {
    const r = read([pocket({ centerX: 'abc', centerY: '315' }, {})]);
    expect(middle(r.ops)).toBeUndefined();
    expect(ends(r.warns, ": centerX 값('abc')을 숫자로 읽을 수 없어 해석하지 못함")).toHaveLength(1);
    expect(r.warns.filter((w) => w.endsWith('기준으로 봄'))).toEqual([]);
  });

  it('가드: 한도 넘는 centerX는 380차 원문 하나뿐 — strX 자리', () => {
    const r = read([pocket({ centerX: E20, centerY: '315' }, { strX: '40' })]);
    expect(middle(r.ops)).toEqual([65, 315]);
    expect(bigs(r.warns)).toHaveLength(1);
    expect(unreads(r.warns)).toEqual([]);
  });
});

describe('460차 사전 — 새 원문 둘이 네 사전에', () => {
  it.each(LANGS)('%s', (lang) => {
    const d = dict(lang);
    for (const key of [DROP_KEY, STR_KEY]) {
      const v = d[key];
      expect(typeof v === 'string' && v.length > 0 && v !== key).toBe(true);
      for (const n of key === STR_KEY ? ['{0}', '{1}', '{2}', '{3}'] : ['{0}', '{1}', '{2}']) expect(v).toContain(n);
    }
  });
});
