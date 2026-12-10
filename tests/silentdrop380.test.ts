/**
 * 380차: 379차가 남긴 「경고 없이」 둘(원칙 — 경고 없이 바꾸거나 빼지 않음).
 * (가) PGI 판재 값 한도(PANEL_VALUE_MAX 1e7)를 넘는 값: 줄 구멍 간격 xi·yi·수 no는 경고 없이 기본값으로 읽혀 줄 구멍이 한 구멍으로 줄었고(구멍이 빠짐),
 *     외곽선 꼭짓점은 경고 없이 빠져 판 모양이 바뀌었고, 변수(params)는 경고 없이 정해지지 않았고, 구멍 x·y·z·지름·깊이는
 *     「값('…')을 숫자로 읽을 수 없어」라는 틀린 까닭으로 알렸다 → MPR(src/mpr.ts evalExpr)과 같은 원문
 *     「{0} 식 "{1}"을 계산할 수 없음」 + 「 — 값이 너무 큼(판재 값 한도 넘음)」(변수는 「변수 {0} 식 "{1}"을 계산할 수 없음」). 그림은 그대로.
 * (나) Heidenhain 음수 배율: iTNC 530 사이클 설명서(670388-25) 11.7절 293쪽(늘리기는 SCL 1보다 크게 99.999999까지, 줄이기는 1보다 작게
 *     0.000001까지)·294쪽(SCL 입력 범위 0~99.999999), 11.8절 296쪽 축별 배율(Cycle 26)도 입력 범위 0~99.999999
 *     — 음수는 입력 범위 밖(거울은 Cycle 8). 지금처럼 그 값만 무시하되 이미 있는 틀
 *     「CYCL DEF {0}은(는) 지원하지 않음」으로 알림. 그림은 그대로.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePgi } from '../src/index';
import { parseForView } from '../src/app/payload';
import { translate } from '../site/i18n.mjs';

const E20 = '1' + '0'.repeat(20);
const BIG = ' — 값이 너무 큼(판재 값 한도 넘음)';
const LANGS = ['en', 'de', 'ja', 'zh-CN'];
const dict = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url), 'utf8'));

const pgi = (holes: string[], extra = '', outline = ''): string =>
  '<?xml version="1.0" encoding="utf-8"?>\n<pgi>\n <panel length="400" width="300" thickness="18" name="p" quantity="1">\n' +
  extra +
  (outline ? `  <outlines>${outline}</outlines>\n` : '') +
  '  <hole x="150" y="22" z="0" diameter="10" depth="12" direction="z-" enable="1" order="1"/>\n' +
  holes.map((h, i) => `  <hole ${h} direction="z-" enable="1" order="${i + 2}"/>\n`).join('') +
  ' </panel>\n</pgi>\n';
const row = (o: Record<string, string>): string =>
  Object.entries({ x: '50', y: '100', z: '0', diameter: '8', depth: '10', no: '3', xi: '32', yi: '0', ...o })
    .map(([k, v]) => `${k}="${v}"`)
    .join(' ');
const outline = (x3: string): string =>
  `<outline x="0" y="0" bulge="0"/><outline x="400" y="0" bulge="0"/><outline x="${x3}" y="300" bulge="0"/><outline x="0" y="300" bulge="0"/>`;
const texts = (items: readonly { text: string }[] | undefined): string[] => (items ?? []).map((w) => w.text);
const panel = (src: string) => {
  const part = parsePgi(src);
  return { warns: texts(part.warningItems), holes: part.stats.holes, failed: part.stats.other, outline: part.workpiece?.outline?.length ?? 0 };
};

const heid = (v: string[]): string =>
  ['BEGIN PGM P MM', 'L X+0 Y+0 Z+5 FMAX', ...v, 'L Z-1 F100', 'L X+10', 'L Y+10', 'L X+0', 'L Y+0', 'L Z+5 FMAX', 'END PGM P MM'].map((s, i) => `${i} ${s}`).join('\n') + '\n';
const view = (v: string[]) => {
  const r = parseForView('v.h', new TextEncoder().encode(heid(v)), {});
  const b = r.scene.bounds!;
  return { warns: texts(r.nc?.warnItems), box: [...b.min, ...b.max].map((n) => Number(n.toFixed(6))) };
};

describe('380차 (가) PGI 판재 값 한도 — MPR과 같은 원문으로 알림', () => {
  it('줄 구멍 간격·수(xi·yi·no)가 한도를 넘으면 경고 없이 줄이 한 구멍으로 줄지 않는다 — 알리고 그림은 그대로(구멍 2)', () => {
    for (const [field, o] of [
      ['xi', { xi: E20 }],
      ['yi', { xi: '0', yi: E20 }],
      ['no', { no: E20 }],
    ] as const) {
      const r = panel(pgi([row(o)]));
      expect(r.warns, field).toEqual([`<hole> ${field} 식 "${E20}"을 계산할 수 없음${BIG}`]);
      expect(r.holes, field).toBe(2);
    }
  });

  it('구멍 x·y·z·지름·깊이가 한도를 넘으면 까닭을 「숫자로 읽을 수 없어」가 아니라 한도로(한도 바로 위 1.5E7도)', () => {
    for (const [field, v] of [
      ['x', E20],
      ['x', '15000000'],
      ['y', E20],
      ['z', E20],
      ['diameter', E20],
      ['depth', E20],
    ] as const) {
      const r = panel(pgi([row({ [field]: v })]));
      expect(r.warns, field).toEqual([`<hole> ${field} 식 "${v}"을 계산할 수 없음${BIG}`]);
      expect([r.holes, r.failed], field).toEqual([1, 1]);
    }
    // 수가 아닌 값은 앞 그대로
    expect(panel(pgi([row({ y: 'abc' })])).warns).toEqual(["<hole>: y 값('abc')을 숫자로 읽을 수 없어 해석하지 못함"]);
  });

  it('변수(params)가 한도를 넘으면 MPR 「변수 {0} 식」으로 알리고, 외곽선 꼭짓점은 경고 없이 빠지지 않는다', () => {
    const v = panel(pgi([row({ x: 'a' })], `  <params><param key="a" value="${E20}" description=""/></params>\n`));
    expect(v.warns[0]).toBe(`변수 a 식 "${E20}"을 계산할 수 없음${BIG}`);
    expect(v.warns).toHaveLength(2);
    const o = panel(pgi([row({})], '', outline(E20)));
    expect(o.warns).toEqual([`<outline> x 식 "${E20}"을 계산할 수 없음${BIG}`]);
  });

  it('정상 입력은 경고 0·그림 그대로(구멍 4·외곽선 사각)', () => {
    expect(panel(pgi([row({})]))).toEqual({ warns: [], holes: 4, failed: 0, outline: 0 });
    expect(panel(pgi([row({})], '', outline('400')))).toEqual({ warns: [], holes: 4, failed: 0, outline: 0 });
  });
});

describe('380차 (나) Heidenhain 음수 배율 — 입력 범위 밖이라 「지원하지 않음」으로 알리고 그림은 그대로', () => {
  const BASE = [0, 0, -1, 10, 10, 5];
  it('CYCL DEF 11 SCL 음수(글자·Q 변수)는 알리고 앞 배율 그대로', () => {
    expect(view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL-1'])).toEqual({ warns: ['CYCL DEF 11.1 SCL-1은(는) 지원하지 않음'], box: BASE });
    expect(view(['Q1 = -2', 'CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL+Q1'])).toEqual({ warns: ['CYCL DEF 11.1 SCL+Q1은(는) 지원하지 않음'], box: BASE });
    expect(view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 2', 'CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL -0.5'])).toEqual({
      warns: ['CYCL DEF 11.1 SCL-0.5은(는) 지원하지 않음'],
      box: [0, 0, -2, 20, 20, 10],
    });
  });

  it('CYCL DEF 26 축별 배율 음수는 그 축마다 알리고 그 축만 1(다른 축은 그대로)', () => {
    expect(view(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X-1 Y0.6 CCX+0 CCY+0'])).toEqual({ warns: ['CYCL DEF 26.1 X-1은(는) 지원하지 않음'], box: [0, 0, -1, 10, 6, 5] });
    expect(view(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X-2 Y-2']).warns).toEqual(['CYCL DEF 26.1 X-2은(는) 지원하지 않음', 'CYCL DEF 26.1 Y-2은(는) 지원하지 않음']);
  });

  it('양수 배율은 그대로(경고 0), SCL 0은 앞 그대로 두되 알림(490차 사용자 결정 — 전에는 경고 0)', () => {
    expect(view([])).toEqual({ warns: [], box: BASE });
    expect(view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 0.5'])).toEqual({ warns: [], box: [0, 0, -0.5, 5, 5, 5] });
    expect(view(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X1.4 Y0.6 CCX+0 CCY+0'])).toEqual({ warns: [], box: [0, 0, -1, 14, 6, 5] });
    expect(view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 0'])).toEqual({ warns: ['CYCL DEF 11.1 SCL0은(는) 지원하지 않음'], box: BASE });
  });
});

describe('380차 새 경고는 사전에 있는 원문만 — 네 언어 한글 0', () => {
  it('틀 셋이 네 사전에 있고, 새 경고 글을 옮기면 한글이 남지 않는다(MPR 대조 글과 같은 꼴)', () => {
    for (const l of LANGS) {
      const d = dict(l);
      for (const k of ['{0} 식 "{1}"을 계산할 수 없음', '변수 {0} 식 "{1}"을 계산할 수 없음', '값이 너무 큼(판재 값 한도 넘음)', 'CYCL DEF {0}은(는) 지원하지 않음']) expect(d[k], `${l} ${k}`).toBeTruthy();
    }
    const msgs = [
      ...panel(pgi([row({ xi: E20 })])).warns,
      ...panel(pgi([row({ x: 'a' })], `  <params><param key="a" value="${E20}" description=""/></params>\n`)).warns.slice(0, 1),
      ...panel(pgi([row({})], '', outline(E20))).warns,
      ...view(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL-1']).warns,
      ...view(['CYCL DEF 26.0 AXIS-SPECIFIC SCALING', 'CYCL DEF 26.1 X-1']).warns,
      `BohrVert XA 식 "${E20}"을 계산할 수 없음${BIG}`,
    ];
    expect(msgs).toHaveLength(6);
    for (const l of LANGS) for (const m of msgs) expect(translate(m, l), `${l}: ${m}`).not.toMatch(/[가-힣]/);
    expect(translate('CYCL DEF 11.1 SCL-1은(는) 지원하지 않음', 'en')).toBe('CYCL DEF 11.1 SCL-1 is not supported');
  });
});
