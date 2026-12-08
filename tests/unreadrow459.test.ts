/**
 * 459차: WangShi PGI 줄 구멍 값이 숫자로 읽히지 않을 때(458차 (나) — 리드가 정한 첫 후보).
 * - src/wangs.ts Values.opt(name, loud)는 값이 있는데 숫자로도 식으로도 읽히지 않으면 판재 값 한도를 넘은 경우(380차)만 알리고
 *   나머지는 알림 없이 undefined를 돌려줬다. 그래서 <hole>의 줄 구멍 수 no(→ 1)·간격 xi·yi·zi(→ 0, 간격이 0이면 줄을 만들지 않음)가
 *   no="abc"·xi="?" 꼴이면 줄 구멍이 경고 없이 한 구멍으로 줄었다(구멍이 빠진 그림). 모르는 요소의 z(옆면 점 높이 → 0)도 같은 꼴.
 * - 고침: loud 자리(기본값으로 갈음하는 자리)에서 읽지 못한 값도 num()의 멈춤 원문 「{0}: {1} 값('{2}')을 숫자로 읽을 수 없어 해석하지 못함」과
 *   꼴을 맞춘 새 원문 「{0}: {1} 값('{2}')을 숫자로 읽을 수 없어 기본값으로 봄」으로 알린다. 읽는 값·그림은 그대로(380차 꼴).
 * - 가드: 바른 줄(윗면·옆면) · 빈 값(xi="" — 빠진 값은 이번 차수에 셈만, 새 원문이 붙지 않음) · 한도 넘는 값은 380차 원문 하나뿐 · 네 사전.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePgi } from '../src/index';

const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const dict = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url), 'utf8'));
const E20 = '1' + '0'.repeat(20);
const BIG = ' — 값이 너무 큼(판재 값 한도 넘음)';
const KEY = "{0}: {1} 값('{2}')을 숫자로 읽을 수 없어 기본값으로 봄";
const TAIL = '을 숫자로 읽을 수 없어 기본값으로 봄';
const unread = (label: string, name: string, raw: string): string => `${label}: ${name} 값('${raw}')${TAIL}`;
const BAD = ['abc', '?'];

const pgi = (els: string[]): string =>
  '<?xml version="1.0" encoding="utf-8"?>\n<pgi>\n <panel length="400" width="300" thickness="18" name="p" quantity="1">\n' +
  '  <hole x="150" y="22" z="0" diameter="10" depth="12" direction="z-" enable="1" order="1"/>\n' +
  els.map((e, i) => `  ${e.replace('/>', ` enable="1" order="${i + 2}"/>`)}\n`).join('') +
  ' </panel>\n</pgi>\n';
const attrs = (o: Record<string, string>): string =>
  Object.entries(o)
    .map(([k, v]) => `${k}="${v}"`)
    .join(' ');
/** 윗면 줄 구멍 — 기본은 3개(간격 xi 32) */
const row = (o: Record<string, string>): string => `<hole ${attrs({ x: '50', y: '100', z: '0', diameter: '8', depth: '10', no: '3', xi: '32', yi: '0', ...o })} direction="z-"/>`;
/** 왼쪽 옆면(x+) 줄 구멍 — 기본은 높이 쪽으로 3개(간격 zi 4: 높이 5·9·13) */
const sideRow = (o: Record<string, string>): string => `<hole ${attrs({ x: '0', y: '100', z: '5', diameter: '5', depth: '10', no: '3', yi: '0', zi: '4', ...o })} direction="x+"/>`;
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const panel = (els: string[]) => {
  const part = parsePgi(pgi(els));
  return { warns: texts(part.warningItems), holes: part.stats.holes };
};
const defaults = (warns: string[]): string[] => warns.filter((w) => w.includes(TAIL));

describe('459차 PGI 줄 구멍 — 숫자로 읽히지 않는 no·xi·yi·zi는 기본값으로 읽되 알림(그림 그대로)', () => {
  for (const raw of BAD) {
    it(`no="${raw}" — 한 구멍으로 읽고(고정 구멍 + 1) 알림 하나`, () => {
      expect(panel([row({ no: raw })])).toEqual({ warns: [unread('<hole>', 'no', raw)], holes: 2 });
    });
    it(`xi="${raw}" — 간격 0으로 읽어 한 구멍, 알림 하나`, () => {
      expect(panel([row({ xi: raw })])).toEqual({ warns: [unread('<hole>', 'xi', raw)], holes: 2 });
    });
    it(`yi="${raw}"(xi 0) — 간격 0으로 읽어 한 구멍, 알림 하나`, () => {
      expect(panel([row({ xi: '0', yi: raw })])).toEqual({ warns: [unread('<hole>', 'yi', raw)], holes: 2 });
    });
    it(`옆면 zi="${raw}" — 간격 0으로 읽어 한 구멍, 기본값 알림 하나`, () => {
      const r = panel([sideRow({ zi: raw })]);
      expect(r.holes).toBe(2);
      expect(defaults(r.warns)).toEqual([unread('<hole>', 'zi', raw)]);
    });
  }

  it('모르는 요소의 옆면 z가 숫자로 읽히지 않으면 0으로 읽되 알림 하나(같은 꼴)', () => {
    const good = panel(['<foo x="10" y="100" z="9" direction="x+"/>']);
    const bad = panel(['<foo x="10" y="100" z="abc" direction="x+"/>']);
    expect(defaults(good.warns)).toEqual([]);
    expect(bad.warns.filter((w) => w.endsWith(`: z 값('abc')${TAIL}`))).toHaveLength(1);
    expect(bad.warns).toHaveLength(good.warns.length + 1);
  });

  it('가드: 바른 줄은 그대로(윗면 고정 + 3 = 4·옆면 4) — 알림 0', () => {
    expect(panel([row({})])).toEqual({ warns: [], holes: 4 });
    const side = panel([sideRow({})]);
    expect(side.holes).toBe(4);
    expect(defaults(side.warns)).toEqual([]);
  });

  it('가드: 빈 값(xi="")은 빠진 값 — 이번 고침의 새 원문이 붙지 않음(빠진 값 기본 0은 셈만)', () => {
    const r = panel([row({ xi: '' })]);
    expect(r.holes).toBe(2);
    expect(defaults(r.warns)).toEqual([]);
  });

  it('가드: 판재 값 한도를 넘는 값은 380차 원문 하나뿐(새 원문 겹침 0)', () => {
    expect(panel([row({ xi: E20 })])).toEqual({ warns: [`<hole> xi 식 "${E20}"을 계산할 수 없음${BIG}`], holes: 2 });
    expect(panel([row({ no: E20 })])).toEqual({ warns: [`<hole> no 식 "${E20}"을 계산할 수 없음${BIG}`], holes: 2 });
  });

  it('네 사전에 새 원문 틀이 있고 값에 한글이 없으며 자리 셋을 그대로 둔다', () => {
    for (const lang of LANGS) {
      const v = dict(lang)[KEY];
      expect(v, lang).toBeTruthy();
      expect(v, lang).not.toMatch(/[가-힣]/);
      for (const slot of ['{0}', '{1}', '{2}']) expect(v!.split(slot), `${lang} ${slot}`).toHaveLength(2);
    }
  });
});
