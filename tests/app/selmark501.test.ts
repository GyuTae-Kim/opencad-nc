/**
 * 501차(README 315차 사용자 결정 거리 — 근거 찾아 풂): 고른 코드 줄(↑↓로 옮기는 줄 — vlist.css .vlist-row.sel)과 강조한 공구·가공 표 줄(styles.css tr.current td)은
 * 바탕(--accent-soft, 패널과 1.19~1.32:1)만으로 보였다. WCAG 2.2 Understanding 1.4.11: 고름 같은 상태를 알리는 시각 정보는 이웃 색과 3:1, 색조만으로 알리면
 * 1.4.1(색만으로 알리지 않기) 몫 — 「This criterion requires a visible alternative to color.」 가장 작은 꼴: 바탕·글 색은 그대로 두고(글 대비 바뀜 0)
 * 같은 규칙에 위아래 1px 강조색 선(background-image 그라디언트 — 새 선택자 0, 강제 색은 그림을 지우고 지금 덩이 그대로)을 더한다.
 * 소스 CSS 정적 셈(uicontrast315 꼴 — 앱·브라우저를 띄우지 않는다): 네 꼴(어두움·밝음 × 보통·대비 높이기)의 WCAG 2 상대 휘도 대비.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

const SHEETS = { vlist: 'src/view/vlist.css', styles: 'src/app/styles.css' } as const;
type Sheet = keyof typeof SHEETS;
interface Rule {
  readonly sheet: Sheet;
  readonly media: string;
  readonly sel: string;
  readonly d: readonly (readonly [string, string])[];
  readonly at: number;
}
const MORE = '(prefers-contrast: more)';
const FORCED = '(forced-colors: active)';
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** 선택자 목록을 하나씩(괄호 안 쉼표는 그대로) */
function splitList(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(norm(cur));
      cur = '';
    } else cur += ch;
  }
  out.push(norm(cur));
  return out.filter(Boolean);
}
/** 규칙(@media 한 깊이). 선언 값의 괄호 안 쌍점·쌍반점은 없다고 본다(이 두 시트) */
function rulesOf(sheet: Sheet): Rule[] {
  const css = read(SHEETS[sheet]).replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Rule[] = [];
  let at = 0;
  const add = (media: string, sels: string, body: string): void => {
    const d = body
      .split(';')
      .map((x) => x.trim())
      .filter((x) => x.includes(':'))
      .map((x): [string, string] => {
        const i = x.indexOf(':');
        return [x.slice(0, i).trim().toLowerCase(), norm(x.slice(i + 1))];
      });
    at++;
    for (const sel of splitList(sels)) out.push({ sheet, media: norm(media), sel, d, at });
  };
  for (const m of css.matchAll(/@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}|([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1] !== undefined) for (const r of m[2]!.matchAll(/([^{}]+)\{([^{}]*)\}/g)) add(m[1], r[1]!, r[2]!);
    else add('', m[3]!, m[4]!);
  }
  return out;
}
const ALL: readonly Rule[] = (Object.keys(SHEETS) as Sheet[]).flatMap(rulesOf);
/** 보통 덩이(조건 없음)에서 그 선택자 규칙의 선언들(차례대로) */
const decls = (sheet: Sheet, sel: string, media = ''): (readonly [string, string])[] =>
  ALL.filter((r) => r.sheet === sheet && r.media === media && r.sel === sel).flatMap((r) => r.d);
const last = (sheet: Sheet, sel: string, prop: string, media = ''): string | undefined =>
  decls(sheet, sel, media)
    .filter(([k]) => k === prop)
    .map(([, v]) => v)
    .at(-1);

// ───────────────────────── 색 셈(WCAG 2 상대 휘도·대비 — uicontrast315과 같은 꼴) ─────────────────────────

type Theme = 'dark' | 'light';
const CASES: readonly (readonly [Theme, boolean])[] = [
  ['dark', false],
  ['light', false],
  ['dark', true],
  ['light', true],
];
function tokens(theme: Theme, more: boolean): Map<string, string> {
  const w = (r: Rule): number => (r.sel === ':root' ? 1 : 2);
  const rs = ALL.filter(
    (r) => r.sheet === 'styles' && (r.media === '' || (more && r.media === MORE)) && (r.sel === ':root' || (theme === 'light' && r.sel === ":root[data-theme='light']")),
  ).sort((a, b) => w(a) - w(b) || a.at - b.at);
  const out = new Map<string, string>();
  for (const r of rs) for (const [k, v] of r.d) if (k.startsWith('--')) out.set(k, v);
  return out;
}
function resolveVar(v: string, t: ReadonlyMap<string, string>): string {
  let s = v;
  for (let i = 0; i < 8 && s.includes('var('); i++)
    s = s.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_m, name: string, fb?: string) => {
      const x = t.get(name) ?? fb;
      if (x === undefined) throw new Error(`정하지 않은 변수 ${name}`);
      return x.trim();
    });
  return s;
}
type Rgba = readonly [number, number, number, number];
function parse(raw: string): Rgba {
  const v = raw.trim().toLowerCase();
  let m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) return [parseInt(m[1]!.slice(0, 2), 16), parseInt(m[1]!.slice(2, 4), 16), parseInt(m[1]!.slice(4, 6), 16), 1];
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(v);
  if (m) return [+m[1]!, +m[2]!, +m[3]!, m[4] === undefined ? 1 : +m[4]];
  throw new Error(`모르는 색: ${raw}`);
}
function over(layers: readonly string[], t: ReadonlyMap<string, string>): [number, number, number] {
  let c: [number, number, number] = [0, 0, 0];
  layers.forEach((l, i) => {
    const [r, g, b, a] = parse(resolveVar(l, t));
    if (i === 0 && a < 1) throw new Error(`맨 아래 층이 반투명: ${l}`);
    c = [r * a + c[0] * (1 - a), g * a + c[1] * (1 - a), b * a + c[2] * (1 - a)];
  });
  return c;
}
const lin = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = (c: readonly number[]): number => 0.2126 * lin(c[0]!) + 0.7152 * lin(c[1]!) + 0.0722 * lin(c[2]!);
const ratio = (a: readonly number[], b: readonly number[]): number => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

const P = 'var(--bg-panel)';
const SOFT = 'var(--accent-soft)';
/** 위아래 1px 강조색 선(줄 높이와 상관없이 — 크기·자리 속성 없이 그라디언트 하나) */
const MARK = 'linear-gradient(var(--accent) 1px, transparent 1px, transparent calc(100% - 1px), var(--accent) calc(100% - 1px))';
const TARGETS = [
  ['vlist', '.vlist-row.sel', '고른 코드 줄'],
  ['styles', 'tr.current td', '강조한 공구·가공 표 줄'],
] as const;

// ───────────────────────── 시험 ─────────────────────────

describe('501차 고른 코드 줄·강조한 표 줄의 두 번째 표시(WCAG 1.4.11·1.4.1 — 소스 글 정적 셈)', () => {
  it.each(TARGETS)('S1 %s %s: 바탕 뒤에 위아래 1px 강조색 선(background-image)', (sheet, sel) => {
    const d = decls(sheet, sel);
    const bg = d.findIndex(([k]) => k === 'background');
    const img = d.findIndex(([k]) => k === 'background-image');
    expect(last(sheet, sel, 'background-image'), sel).toBe(MARK);
    // 바탕 줄임 값(background)이 그림을 지우지 않게 그 뒤
    expect(img, sel).toBeGreaterThan(bg);
  });

  it.each(TARGETS)('S2 %s %s(%s): 선 색이 줄 안쪽(패널 + 고름 바탕)·바깥(패널)과 네 꼴 모두 3:1 이상', (sheet, sel) => {
    const v = last(sheet, sel, 'background-image') ?? '';
    const color = /^linear-gradient\((var\(--[\w-]+\)) 1px,/.exec(v)?.[1];
    expect(color, `${sel} 선 없음`).toBeDefined();
    const bad: string[] = [];
    for (const [th, more] of CASES) {
      const t = tokens(th, more);
      for (const [name, layers] of [
        ['안쪽', [P, SOFT]],
        ['바깥', [P]],
      ] as const) {
        const r = ratio(over([color!], t), over(layers, t));
        if (r < 3) bad.push(`${th}${more ? '·대비 높이기' : ''} ${name} ${r.toFixed(2)}`);
      }
    }
    expect(bad, sel).toEqual([]);
  });

  it('S3 바탕·글 색은 그대로 — 글 대비 바뀜 0', () => {
    expect(last('vlist', '.vlist-row.sel', 'background')).toBe(SOFT);
    expect(last('vlist', '.vlist-row.sel', 'color')).toBe('var(--text)');
    expect(last('styles', 'tr.current td', 'background')).toBe(SOFT);
    expect(last('styles', 'tr.current td', 'color')).toBeUndefined();
  });

  it('S4 새 상태 선택자 0 — 보통 덩이에서 고른 줄·강조 줄 선택자는 그 둘뿐(강제 색 표 forced-colors259 그대로)', () => {
    const got = ALL.filter((r) => r.media === '' && (r.sel.includes('.vlist-row.sel') || r.sel.includes('tr.current'))).map((r) => `${r.sheet} ${r.sel}`);
    expect([...new Set(got)].sort()).toEqual(['styles tr.current td', 'vlist .vlist-row.sel']);
  });

  it('S5 찾은 줄 막대(box-shadow)와 겹치면 둘 다 남고, 재생 줄은 전처럼 그 꼴이 앞선다', () => {
    expect(last('styles', '.vlist-row.hit', 'box-shadow')).toBe('inset 3px 0 0 var(--accent)');
    expect(decls('styles', '.vlist-row.hit').filter(([k]) => k.startsWith('background'))).toEqual([]);
    expect(last('vlist', '.vlist-row.cur', 'background')).toBe('rgba(255, 180, 76, 0.16)');
    const sel = ALL.find((r) => r.sheet === 'vlist' && r.media === '' && r.sel === '.vlist-row.sel')!;
    const cur = ALL.find((r) => r.sheet === 'vlist' && r.media === '' && r.sel === '.vlist-row.cur')!;
    expect(cur.at).toBeGreaterThan(sel.at);
  });

  it('S6 강제 색 덩이는 그대로(그림은 강제 색이 지움) — 고른 줄 Highlight, 강조 줄 위아래 2px 선', () => {
    expect(last('styles', '.vlist-row.sel', 'background', FORCED)).toBe('Highlight');
    expect(last('styles', '.vlist-row.sel', 'color', FORCED)).toBe('HighlightText');
    expect(last('styles', 'tr.current td', 'border-block', FORCED)).toBe('2px solid');
  });
});
