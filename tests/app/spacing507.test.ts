/**
 * 507차 정적 가드(DOM 없음 — 소스 글만 읽음):
 * ① 319차 남은 일 「앱 기본 줄 간격 1.45 → 1.5·문단 사이 틈」 — WCAG 2.2 Understanding 1.4.12(글 간격, AA)는 기본값을 요구하지 않는다
 *   (「Content is not required to use these text spacing values」). 사용자가 줄 높이 1.5배·문단 뒤 2배·글자 0.12em·낱말 0.16em으로 넓혀도
 *   글·기능을 잃지 않으면 되고, 넓혀서 생긴 말줄임은 그 글을 볼 길이 있으면 된다(「so long as the content is still available」).
 *   앱 CSS 셋은 225차 `text-spacing225`가 규칙마다 지키고, 여기는 그 밖 둘 — 225차 뒤에 생긴 사전 쪽 CSS와 덮어쓰기를 막는 자리 — 를 지킨다.
 * ② 307차 「해석 설정을 최근 문서마다 기억할지」 — Understanding 3.3.7(중복 입력)은 세션 사이 저장을 요구하지 않는다
 *   (「does not add a requirement to store information between sessions」). 설정은 앱 전체 기억이고 최근 문서 기록 꼴에 설정 칸이 없다.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const walk = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
const SRC = walk('src');
const CSS = SRC.filter((f) => f.endsWith('.css')).sort();
const TS = SRC.filter((f) => f.endsWith('.ts')).sort();
const noComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const CSS_TEXT = new Map(CSS.map((f) => [f, noComments(read(f))] as const));
const DICT_CSS = 'src/dictionary/dictionary.css';
/** 577차: 작업 시트 — 화면에서는 늘 숨기고 종이에만 찍는다(1.4.12는 화면 글). 글을 자르는 꼴 0·고정 높이는 그림뿐인지는 아래에서 */
const PRINT_CSS = 'src/app/sheet.css';
const EDIT_CSS = 'src/app/edit.css';
const DICT_HTML = read('gcode-dictionary/index.html');
const SPACING225 = read('tests/app/text-spacing225.test.ts');
const RECENT = read('src/app/recent.ts');

/** 규칙 덩이(@media 안 규칙도 낱개로) — 선택자와 선언 글 */
const rules = (css: string): { sel: string; body: string }[] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].replace(/\s+/g, ' ').trim(), body: m[2] }));

describe('507차 — 글 간격(1.4.12)·최근 문서 저장 꼴(3.3.7) 가드', () => {
  it('① src의 CSS 파일은 여섯 — text-spacing225가 셈하는 앱 셋·줄 고치기 하나(615차 — 고정 높이와 말줄임 0)·사전 쪽 하나·인쇄에만 쓰는 작업 시트 하나(새 CSS 파일이 생기면 글 간격 셈을 다시)', () => {
    const line = SPACING225.match(/const SHEETS = \{([^}]*)\}/);
    expect(line).not.toBeNull();
    const sheets = [...(line?.[1] ?? '').matchAll(/'(src\/[^']+\.css)'/g)].map((m) => m[1]).sort();
    expect(sheets).toEqual(['src/app/shortcuts.css', 'src/app/styles.css', 'src/view/vlist.css']);
    expect(CSS).toEqual([...sheets, EDIT_CSS, DICT_CSS, PRINT_CSS].sort());
    // 615차: 줄 고치기 — 글을 자르거나 높이를 못박는 꼴이 없다(고치는 칸은 코드 목록의 줄 높이를 따르고, 넘치는 글은 칸 안에서 옆으로 굴린다)
    expect(rules(CSS_TEXT.get(EDIT_CSS) ?? '').filter((r) => /text-overflow|line-clamp|(?:^|[;\s])(?:height|max-height):\s*[0-9.]+[a-z]/.test(r.body)).map((r) => r.sel)).toEqual([]);
    const sheet = CSS_TEXT.get(PRINT_CSS) ?? '';
    const screen = sheet.slice(0, sheet.indexOf('@media print'));
    expect(rules(screen).filter((r) => r.sel.endsWith('.sheet')).map((r) => r.body.replace(/\s+/g, ''))).toEqual(['display:none;']);
    const print = rules(sheet.slice(sheet.indexOf('{', sheet.indexOf('@media print')) + 1));
    expect(print.filter((r) => /text-overflow:\s*ellipsis|line-clamp|overflow:\s*hidden/.test(r.body)).map((r) => r.sel)).toEqual([]);
    expect(print.filter((r) => /(?:^|[;\s])(?:height|max-height):\s*[0-9.]+[a-z]/.test(r.body)).map((r) => r.sel)).toEqual(['.sheet img']);
  });

  it('① 사용자의 글 간격 덮어쓰기를 막는 자리 0 — CSS 다섯의 글 간격 속성 !important 0, src TS의 인라인 글 간격 설정 0', () => {
    const SPACING = /^(?:line-height|letter-spacing|word-spacing|margin(?:-[a-z-]+)?|font)$/;
    const important = CSS.flatMap((f) =>
      [...(CSS_TEXT.get(f) ?? '').matchAll(/([a-z-]+)\s*:[^;{}]*!important/g)].filter((m) => SPACING.test(m[1])).map((m) => `${f}: ${m[1]}`),
    );
    expect(important).toEqual([]);
    const INLINE = /\b(?:lineHeight|letterSpacing|wordSpacing)\b|['"](?:line-height|letter-spacing|word-spacing)['"]/;
    const inline = TS.flatMap((f) => read(f).split('\n').flatMap((l, i) => (INLINE.test(l) ? [`${f}:${i + 1}`] : [])));
    expect(inline).toEqual([]);
  });

  it('① 사전 쪽 CSS의 잘림 꼴은 빵 부스러기 지금 항목 말줄임 하나이고 고정 높이 0 — 그 글은 같은 쪽 h1에 들어 넓혀 잘려도 잃지 않음', () => {
    const css = rules(CSS_TEXT.get(DICT_CSS) ?? '');
    const clipped = css.filter((r) => /text-overflow:\s*ellipsis|line-clamp|overflow:\s*hidden/.test(r.body)).map((r) => r.sel);
    expect(clipped).toEqual(['.gc-crumbs [aria-current]']);
    const fixed = css.filter((r) => /(?:^|[;\s])(?:height|max-height):\s*[0-9.]+(?:px|em|rem)/.test(r.body)).map((r) => r.sel);
    expect(fixed).toEqual([]);
    const crumb = DICT_HTML.match(/aria-current="page">([^<]+)</)?.[1] ?? '';
    const h1 = DICT_HTML.match(/<h1>([^<]+)</)?.[1] ?? '';
    expect(crumb).toBe('G코드 사전');
    expect(crumb.split(/\s+/).every((w) => h1.includes(w))).toBe(true);
  });

  it('① 몸 글 줄 간격은 단위 없는 1.45 그대로 — 1.4.12는 기본값 1.5를 요구하지 않고, 단위 없는 값이라 글자 크기를 따라간다', () => {
    expect(CSS_TEXT.get('src/app/styles.css')).toMatch(/body\s*\{[^}]*font:\s*13px\/1\.45\s/);
  });

  it('② 최근 문서 기록 꼴은 열쇠·이름·크기·시각·파일 수뿐 — 해석 설정 칸 0(설정은 앱 전체 기억, 3.3.7은 세션 사이 저장을 요구하지 않음)', () => {
    const body = RECENT.match(/export interface RecentEntry \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const keys = [...body.matchAll(/^\s*(\w+)\??:/gm)].map((m) => m[1]);
    expect(keys).toEqual(['id', 'name', 'size', 'time', 'files']);
  });
});
