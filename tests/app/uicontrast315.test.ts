/**
 * 315차(초점 표시·UI 경계 대비 — WCAG 1.4.11 글 아닌 대비 + 2.4.13 초점 모양(AAA — 판단 거리)): 저시력·색약 사용자는 흐린 초점 고리·흐린 칸 테두리·흐린 상태 표시를 보지 못해
 * 지금 어디에 있는지·어디를 눌러야 하는지·무엇이 켜졌는지 모른다. 소스 CSS(styles.css :root·밝은 테마·대비 높이기 덩이 변수)로 네 꼴(어두움·밝음 × 보통·대비 높이기)의
 * WCAG 2 상대 휘도 대비를 셈한다(앱·브라우저를 띄우지 않는다). 감사 표는 .runtime/r315/ui-contrast.md와 같은 번호.
 * - (가)(라) 초점 고리: 선택자에 :focus가 든 규칙은 모두 표에(새 초점 규칙은 판정과 함께). 고리는 2px 실선 바깥선(강제 색에도 남는다 — 259차)·표의 offset이고,
 *   이웃 바탕마다 네 꼴 모두 3:1 이상. 바깥 고리(offset 1px)는 1px 틈이 있어 양쪽이 둘레 바탕, 안쪽 고리(−2px — 칸 둘레 2px를 다 덮음)는 칸 바탕(켬 포함)과 둘레 바탕.
 *   마우스를 같은 칸에 함께 올린 때·재생 줄 높이만큼의 안쪽 쪽은 바깥 쪽이 3:1을 넘어 2.4.13(AAA) 판단 거리로 셈만 한다.
 * - (나)(다) 칸 테두리·상태 표시·아이콘: 쌍마다 그 규칙의 지금 값(소스 글)으로 셈해 판정이 표와 같다 —
 *   지킴·고침 = 네 꼴 3:1 이상 / 결정 거리 ① = 보통 설정에서 기준 밑이고 대비 높이기 덩이가 두 테마 모두 기준 위(301차가 사용자에게 올린 보통 색 — --border-soft·--text-faint·경고 줄 번호) /
 *   결정 거리 ② = 바탕 색(--accent-soft)만으로 그린 상태 — 네 꼴 모두 기준 밑(바탕을 짙게 하면 그 위 글 대비와 많은 칸이 바뀐다) /
 *   경계 불요 = 글·아이콘이 단추를 알린다(1.4.11 이해 문서 — 테두리·바탕은 꾸밈) / 판단 = 까닭과 함께 셈만.
 * - 셈 밖: 글 대비(1.4.3 — 301차·결정 거리 ①), 코어(3D 보기 안 색·뷰 큐브·캔버스 안쪽 테두리), site-kit(언어 메뉴 — 시스템 색 Highlight), 사용자 문서 색(공구 색 견본),
 *   브라우저가 그리는 꼴(accent-color 없는 범위 칸·끈 체크 상자 테두리 — 실기 확인 거리).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 소스 글: CSS 규칙(a11yprefs301 꼴 — @media 한 깊이, 선택자 목록은 하나씩) ─────────────────────────

const SHEETS = { vlist: 'src/view/vlist.css', styles: 'src/app/styles.css', shortcuts: 'src/app/shortcuts.css' } as const;
type Sheet = keyof typeof SHEETS;
interface Rule {
  readonly sheet: Sheet;
  readonly media: string;
  readonly sel: string;
  readonly d: readonly (readonly [string, string])[];
  readonly at: number;
}
const MORE = '(prefers-contrast: more)';
const NARROW = '(max-width: 759.98px)';
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
const bare = (sheet: Sheet): string => read(SHEETS[sheet]).replace(/\/\*[\s\S]*?\*\/|@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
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
function rulesOf(sheet: Sheet): Rule[] {
  const css = bare(sheet);
  if (/@(?!media )[a-z-]+/.test(css)) throw new Error(`${sheet}: 모르는 @규칙`);
  const out: Rule[] = [];
  let at = 0;
  const add = (media: string, sels: string, body: string): void => {
    const d = body
      .split(';')
      .map((x) => x.trim())
      .filter((x) => x.includes(':'))
      .map((x): [string, string] => {
        const i = x.indexOf(':');
        return [x.slice(0, i).trim().toLowerCase(), x.slice(i + 1).trim().replace(/\s*!important$/, '')];
      });
    at++;
    for (const sel of splitList(sels)) out.push({ sheet, media: norm(media), sel, d, at });
  };
  let blocks = 0;
  for (const m of css.matchAll(/@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}|([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1] !== undefined) {
      blocks++;
      for (const r of m[2]!.matchAll(/([^{}]+)\{([^{}]*)\}/g)) add(m[1], r[1]!, r[2]!);
    } else add('', m[3]!, m[4]!);
  }
  if (blocks !== (css.match(/@media/g) ?? []).length) throw new Error(`${sheet}: @media 덩어리를 다 읽지 못함`);
  return out;
}
const ALL: readonly Rule[] = (Object.keys(SHEETS) as Sheet[]).flatMap(rulesOf);
/** 그 자리(시트·조건·선택자) 규칙들에서 그 속성의 마지막 값 */
const last = (sheet: Sheet, media: string, sel: string, prop: string): string | undefined =>
  ALL.filter((r) => r.sheet === sheet && r.media === media && r.sel === sel)
    .flatMap((r) => r.d.filter(([k]) => k === prop).map(([, v]) => v))
    .at(-1);
const key = (r: { sheet: Sheet; sel: string }): string => `${r.sheet} ${r.sel}`;

// ───────────────────────── 색 셈(WCAG 2 상대 휘도·대비) ─────────────────────────

type Theme = 'dark' | 'light';
/** 네 꼴: 어두움·밝음(보통), 어두움·밝음(대비 높이기) */
const CASES: readonly (readonly [Theme, boolean])[] = [
  ['dark', false],
  ['light', false],
  ['dark', true],
  ['light', true],
];
/** 변수 값: styles.css의 :root·:root[data-theme='light'] 규칙(맨 바깥과, more면 대비 높이기 덩이)을 무게(:root 1 · 테마 2)와 차례로 겹친다 */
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
  if (s.includes('var(')) throw new Error(`변수 고리: ${v}`);
  return s;
}
type Rgba = readonly [number, number, number, number];
function parse(raw: string): Rgba {
  const v = raw.trim().toLowerCase();
  let m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) return [parseInt(m[1]!.slice(0, 2), 16), parseInt(m[1]!.slice(2, 4), 16), parseInt(m[1]!.slice(4, 6), 16), 1];
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(v);
  if (m) return [+m[1]!, +m[2]!, +m[3]!, m[4] === undefined ? 1 : +m[4]];
  m = /^color-mix\(in srgb,\s*(.+?)\s+([\d.]+)%,\s*transparent\)$/.exec(v);
  if (m) {
    const c = parse(m[1]!);
    return [c[0], c[1], c[2], (c[3] * +m[2]!) / 100];
  }
  throw new Error(`모르는 색: ${raw}`);
}
/** 층(아래 → 위)을 sRGB로 겹친 불투명 색 */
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
const r2 = (x: number): string => (Math.round(x * 100) / 100).toFixed(2);
/** 규칙 값의 색 부분: 줄임 값(바깥선·테두리)은 굵기·꼴 뒤, 그림자는 길이 셋 뒤 */
function colorPart(prop: string, v: string): string {
  if (/^(?:outline|border(?:-(?:top|right|bottom|left))?)$/.test(prop)) return v.replace(/^[\d.]+px\s+(?:solid|dashed)\s+/, '');
  if (prop === 'box-shadow') return v.replace(/^(?:inset\s+)?(?:-?[\d.]+(?:px)?\s+){3}/, '');
  return v;
}

// 바탕 층
const P = 'var(--bg-panel)';
const TB = 'var(--bg-toolbar)';
const TT = 'var(--bg-title)';
const APP = 'var(--bg-app)';
const IN = 'var(--bg-input)';
const VIEW = 'var(--view-bg)';
const TOAST = 'var(--toast-bg)';
const HOV = 'var(--bg-hover)';
const SOFT = 'var(--accent-soft)';
/** 재생 중인 코드 줄 바탕(vlist .vlist-row.cur) */
const PLAYING = 'rgba(255, 180, 76, 0.16)';
/** 3D 보기 위 띠(측정·재생·판단 — 94%)를 가장 나쁜 장면 화소(흰색·검은색) 위에 */
const FLOAT = 'color-mix(in srgb, var(--bg-panel) 94%, transparent)';
const FLOAT_W = ['#ffffff', FLOAT] as const;
const FLOAT_K = ['#000000', FLOAT] as const;

// ───────────────────────── (가)(라) 초점 고리 표 ─────────────────────────

type Side = readonly [name: string, layers: readonly string[], judge?: '판단'];
interface Ring {
  /** .runtime/r315/ui-contrast.md 표 A 번호 */
  readonly n: string;
  readonly sheet: Sheet;
  readonly sel: string;
  /** outline-offset — 1px(바깥 — 1px 틈) · −2px(안쪽 — 칸 둘레 2px를 다 덮음) */
  readonly offset: '1px' | '-2px';
  readonly sides: readonly Side[];
}
const RINGS: readonly Ring[] = [
  {
    n: 'R1',
    sheet: 'styles',
    sel: ':focus-visible',
    offset: '1px',
    sides: [
      ['제목·상태 막대', [TT]],
      ['도구 막대·패널 머리·발', [TB]],
      ['패널·메뉴·상자·창', [P]],
      ['시작 화면', [APP]],
      ['3D 보기', [VIEW]],
      ['알림', [TOAST]],
      ['3D 위 띠(흰 장면)', FLOAT_W],
      ['3D 위 띠(검은 장면)', FLOAT_K],
    ],
  },
  { n: 'R2', sheet: 'styles', sel: '.menu button:focus-visible', offset: '-2px', sides: [['메뉴(바깥·항목 바탕)', [P]], ['마우스를 함께 올린 항목 안쪽', [HOV], '판단']] },
  { n: 'R3', sheet: 'styles', sel: '.st-warn:focus-visible', offset: '1px', sides: [['상태 막대', [TT]]] },
  { n: 'R4', sheet: 'styles', sel: '.panel-tab:focus-visible', offset: '-2px', sides: [['패널 머리', [TB]]] },
  { n: 'R5', sheet: 'styles', sel: '.code-list:focus-visible', offset: '-2px', sides: [['코드 목록·패널', [P]], ['고른 줄 안쪽', [P, SOFT]], ['재생 줄 안쪽(줄 높이만)', [P, PLAYING], '판단']] },
  { n: 'R6', sheet: 'styles', sel: '.seg:focus-visible', offset: '-2px', sides: [['단면 상자(바깥·축 바탕)', [P]], ['켠 축 안쪽', [P, SOFT]], ['마우스를 함께 올린 축 안쪽', [HOV], '판단']] },
  { n: 'R7', sheet: 'shortcuts', sel: '.sc-body:focus-visible', offset: '-2px', sides: [['단축키 창', [P]]] },
];
/** 고리가 아닌 초점 규칙과 까닭(바깥선을 지우는 것은 259차 표의 셋 가운데 창 몸통 하나, 언어 메뉴는 site-kit) */
const FOCUS_OTHER: Readonly<Record<string, string>> = {
  'styles .skip-link:not(:focus)': '초점이 없을 때 1화소로 자름(309차) — 초점이면 2px 강조 테두리(F1) + 맨 바깥 고리(R1)',
  'styles .warn-list .warn-item:focus-visible': '바탕 soft를 더함 — 고리는 맨 바깥 규칙(R1)',
  'styles .notice:has(:focus-visible) .nt-text': '띠 글 펼침(223차) — 고리 아님',
  'styles .view:has(> .measure-bar:not([hidden])) > .notice-bar:not(:focus-within)': '재는 동안 접는 판단 띠(565차 — 초점이 안에 있으면 그대로) — 고리 아님',
  'styles .dropzone:focus-visible': '점선 테두리 강조색(167차, F2) — 고리는 맨 바깥 규칙(R1)',
  'styles .toast-act:focus-visible': '바탕 강조 — 고리는 맨 바깥 규칙(R1)',
  'styles .language-trigger:focus-visible': 'site-kit 언어 메뉴 — 시스템 색 Highlight(셈 밖)',
  'styles .language-list button:focus-visible': 'site-kit 언어 메뉴 — 시스템 색 Highlight(셈 밖)',
  'styles .language-list button:focus': 'site-kit 언어 메뉴 — 바탕',
  'shortcuts .sc-box:focus': '창 몸통(tabindex −1 — 조작 칸 아님) 바깥선 끔, 열면 닫기 버튼에 초점(259차 표)',
};

// ───────────────────────── (나)(다) 쌍 표 ─────────────────────────

type Want = '지킴' | '고침' | '결정 거리 ①' | '결정 거리 ②' | '경계 불요' | '판단';
interface Pair {
  /** .runtime/r315/ui-contrast.md 표 B 번호 */
  readonly n: string;
  readonly what: string;
  /** 색을 정하는 규칙(시트·선택자·속성·조건) — 값은 지금 소스 글에서 읽는다(대비 높이기 꼴은 그 덩이의 같은 선택자가 덮으면 그 값) */
  readonly src: readonly [Sheet, string, string, string?];
  /** 그 색 아래 층(반투명 색이면 — 아래 → 위) */
  readonly under?: readonly string[];
  /** 이웃 바탕(아래 → 위) */
  readonly bg: readonly string[];
  readonly want: Want;
}
const C = (n: string, sel: string, prop: string, bg: readonly string[], want: Want, what: string, more: Partial<Pick<Pair, 'under'>> & { sheet?: Sheet; media?: string } = {}): Pair => ({
  n,
  what,
  src: [more.sheet ?? 'styles', sel, prop, more.media],
  bg,
  want,
  ...(more.under ? { under: more.under } : {}),
});
const PAIRS: readonly Pair[] = [
  // 초점 꼴 테두리(고리 말고)
  C('F1', '.skip-link', 'border', [TT], '지킴', '「본문으로 건너뛰기」 2px 강조 테두리 ↔ 제목 막대'),
  C('F1b', '.skip-link', 'border', [P], '지킴', '건너뛰기 링크 테두리 ↔ 제 바탕'),
  C('F2', '.dropzone:focus-visible', 'border-color', [APP], '지킴', '열기 칸 초점 점선 ↔ 시작 화면'),
  C('F2b', '.dropzone:focus-visible', 'border-color', [P], '지킴', '열기 칸 초점 점선 ↔ 칸 바탕'),
  // (나) 입력 칸 경계 — 칸 바탕(--bg-input)이 패널과 1.03~1.28:1이라 테두리가 칸을 알린다
  // 502차: 결정 거리 ① → 고침 — 칸 셋 테두리를 새 토큰 --border-input(대비 높이기 덩이 값)으로 보통 화면도 3:1 넘김(1.4.11 이해 문서 Figure 32·45)
  C('N1', '.num-input', 'border', [P], '고침', '숫자 칸 테두리 ↔ 패널'),
  C('N1b', '.num-input', 'border', [IN], '고침', '숫자 칸 테두리 ↔ 칸 바탕'),
  C('N2', '.code-search input', 'border', [P], '고침', '코드 찾기 칸 테두리 ↔ 패널'),
  C('N3', '.select', 'border', [P], '고침', '고르기 칸 테두리 ↔ 패널'),
  C('N4', ".num-input[aria-invalid='true']", 'border-color', [P], '지킴', '받지 않는 값 2px 위험 색 ↔ 패널(169차)'),
  C('N4b', ".num-input[aria-invalid='true']", 'border-color', [IN], '지킴', '받지 않는 값 ↔ 칸 바탕'),
  C('N5', '.group-item input', 'accent-color', [P], '지킴', '체크 상자 켬 채움(끔 테두리는 브라우저 기본 — 셈 밖)'),
  C('N6', ".play input[type='range']", 'accent-color', [P], '지킴', '패널 재생 위치 막대 채움·손잡이'),
  // 503차: 결정 거리 ① → 고침 — 손잡이 막대를 칸 테두리 토큰 --border-input으로 보통 화면도 3:1(1.4.11 — 끌고 누르는 구성 요소를 알리는 유일한 표시, tests/app/evidence503)
  C('N7', '.panel-grip::after', 'background', [TB], '고침', '좁은 화면 시트 크기 손잡이 막대 ↔ 패널 머리', { media: NARROW }),
  // (나) 단추 경계 — 글·아이콘이 단추를 알린다
  C('B1', '.btn.small', 'border', [P], '경계 불요', '작은 단추(재생·걷기) 테두리'),
  C('B2', '.mb-btn', 'border', FLOAT_W, '경계 불요', '측정·재생·판단 띠 단추 테두리(흰 장면)'),
  C('B3', '.tbtn.outline', 'border-color', [APP], '경계 불요', '외곽 단추 테두리(시작 화면)'),
  C('B4', '.seg-row', 'border', [P], '경계 불요', '단면 축 묶음 테두리'),
  C('B5', '.dropzone', 'border', [APP], '경계 불요', '열기 칸 점선(안에 「파일 열기」 단추·글)'),
  C('B6', '.tbtn.primary', 'background', [P], '경계 불요', '파일 열기 단추 바탕(흰 글)'),
  C('B7', '.toast-act', 'border', [TOAST], '지킴', '알림 동작 단추 테두리'),
  C('B8', '.st-warn', 'border', [TT], '경계 불요', '상태 막대 경고 단추 테두리(글 「경고 N」)', { under: [TT, 'color-mix(in srgb, var(--warn, #d9a43a) 16%, transparent)'] }),
  // (나) 상태 표시
  C('T1', ".tbtn[aria-pressed='true']", 'border-color', [TB], '고침', '켠 도구(측정·단면·패널·재생) 테두리 ↔ 도구 막대', { under: [TB, SOFT] }),
  C('T2', '.btn.small.on', 'border-color', [P], '지킴', '켠 작은 단추(재생·단면 뒤집기) 테두리'),
  C('T3', '.mb-btn.mb-lock.on', 'border-color', FLOAT_W, '지킴', '측정 방향 잠금 켬(흰 장면)'),
  C('T3b', '.mb-btn.mb-lock.on', 'border-color', FLOAT_K, '지킴', '측정 방향 잠금 켬(검은 장면)'),
  C('T4', '.mb-btn.mb-track.on', 'border-color', FLOAT_W, '지킴', '끌어온 점 있음 테두리(흰 장면)'),
  C('T5', '.panel-tab.active', 'border-bottom-color', [TB], '지킴', '고른 패널 탭 밑줄'),
  C('T6', ".menu button[aria-checked='true']::before", 'background', [P], '지킴', '고른 메뉴 항목 점'),
  C('T7', ".menu button[role='menuitemcheckbox'][aria-checked='true']::before", 'color', [P], '지킴', '켠 메뉴 항목 ✓'),
  C('T8', '.vlist-row.cur', 'box-shadow', [P, PLAYING], '고침', '재생 중인 코드 줄 왼쪽 막대 ↔ 줄 바탕', { sheet: 'vlist' }),
  C('T8b', '.vlist-row.cur', 'box-shadow', [P], '고침', '재생 중인 코드 줄 왼쪽 막대 ↔ 목록 바탕', { sheet: 'vlist' }),
  C('T9', '.vlist-row.hit', 'box-shadow', [P], '지킴', '찾은 줄 왼쪽 막대'),
  C('T9b', '.vlist-row.hit', 'box-shadow', [P, SOFT], '지킴', '찾은 줄 막대 ↔ 고른 줄 바탕'),
  C('T10', '.vlist-row.sel', 'background', [P], '결정 거리 ②', '고른 코드 줄 바탕만(↑↓로 옮기는 줄)', { sheet: 'vlist', under: [P] }),
  C('T11', 'tr.current td', 'background', [P], '결정 거리 ②', '강조한 공구·가공 줄 바탕만', { under: [P] }),
  C('T12', ".seg[aria-pressed='true']", 'background', [P], '판단', '켠 축 바탕(글 색·굵기 600으로도 보임)', { under: [P] }),
  C('T13', '.snap-tip.locked', 'border-color', [VIEW], '지킴', '붙잡기 풍선 잠금 테두리(글 「잠금」도)'),
  // (다) 상태 아이콘·그림 단추
  C('I1', '.icon-btn', 'color', [TB], '지킴', '패널 ✕'),
  C('I2', '.toggle', 'color', [P], '지킴', '공구 눈'),
  C('I2b', '.toggle', 'color', [P, SOFT], '지킴', '강조한 줄의 공구 눈'),
  C('I3', '.toggle.off', 'color', [P], '지킴', '숨긴 공구 눈'),
  // 503차: 결정 거리 ① → 고침 — 흐린 글 토큰을 보통 화면도 1.4.3 꼴로 올려(tests/app/evidence503) 강조한 줄 위 눈 아이콘도 3:1
  C('I3b', '.toggle.off', 'color', [P, SOFT], '고침', '강조한 줄의 숨긴 눈(301차 A14b)'),
  C('I4', '.code-search .find-icon', 'color', [P], '지킴', '찾기 칸 돋보기'),
  C('I5', '.toast-x', 'color', [TOAST], '지킴', '알림 ✕'),
  C('I6', '.recent-del', 'color', [P], '지킴', '최근 문서 지우기'),
  C('I7', '.tbtn', 'color', [TB], '지킴', '도구 막대 아이콘(재생·측정·단면)'),
  C('I7b', '.tbtn', 'color', [TT], '지킴', '제목 막대 아이콘'),
  C('I8', '.dz-icon', 'color', [P, SOFT], '지킴', '열기 칸 아이콘'),
  C('I9', '.privacy svg', 'color', [APP], '지킴', '내 컴퓨터 안 처리 아이콘'),
  // 503차: 결정 거리 ① → 고침 — 경고 줄 번호를 고정 #e8a33d에서 테마의 경고 색 var(--warn)으로(tests/app/evidence503)
  C('I10', '.vlist-row.warn .ln', 'color', [P], '고침', '경고 난 줄 ▲·줄 번호(301차 C1)'),
  // 506차: 분홍 테두리 하나로는 밝은 3D 바탕 3:1 밑이 맞아 「판단」 그대로 — 바깥 1px 어두운 고리(box-shadow 퍼짐)와 둘 가운데 하나가 3:1인지는 tests/app/ring-altgr506이 셈
  C('I11', '.sec-handle', 'border', [VIEW], '판단', '단면 손잡이 분홍 테두리(코어 단면 색과 짝 — 259차 색 그대로, 506차 바깥 고리)'),
  C('I12', '.aim-reticle', 'color', [VIEW], '지킴', '정밀 조준 십자선'),
];
/** 쌍의 대비 — 대비 높이기 꼴은 그 덩이의 같은 선택자가 덮으면 그 값 */
function measure(p: Pair, theme: Theme, more: boolean): number {
  const t = tokens(theme, more);
  const [sheet, sel, prop, media] = p.src;
  const v = (more ? last(sheet, MORE, sel, prop) : undefined) ?? last(sheet, media ?? '', sel, prop);
  if (v === undefined) throw new Error(`${p.n} 규칙 없음: ${sheet} ${sel} ${prop}`);
  return ratio(over([...(p.under ?? []), colorPart(prop, v)], t), over(p.bg, t));
}
function judge(p: Pair): { vals: number[]; got: string } {
  const vals = CASES.map(([th, m]) => measure(p, th, m));
  if (p.want === '경계 불요' || p.want === '판단') return { vals, got: p.want };
  const ok = (x: number): boolean => x >= 3;
  const [d, l, dm, lm] = vals as [number, number, number, number];
  const got = vals.every(ok) ? (p.want === '고침' ? '고침' : '지킴') : !(ok(d) && ok(l)) && ok(dm) && ok(lm) ? '결정 거리 ①' : vals.every((x) => !ok(x)) ? '결정 거리 ②' : '어김';
  return { vals, got };
}

// 표를 보려면 U315_TABLE=1(.runtime/r315/ui-contrast.md 값)
if (process.env.U315_TABLE)
  console.info(
    `315차 대비 — 어두움·밝음 / 대비 높이기 어두움·밝음\n${[
      ...RINGS.flatMap((g) => g.sides.map(([name, layers]) => `${g.n}\t${g.sel} ↔ ${name}\t${CASES.map(([th, m]) => r2(ratio(over(['var(--accent)'], tokens(th, m)), over(layers, tokens(th, m))))).join(' · ')}`)),
      ...PAIRS.map((p) => {
        const j = judge(p);
        return `${p.n}\t${p.src[0]} ${p.src[1]} ${p.src[2]}\t${j.vals.map(r2).join(' · ')}\t${j.got}(표 ${p.want})`;
      }),
    ].join('\n')}`,
  );

// ───────────────────────── 시험 ─────────────────────────

describe('315차 초점 표시·UI 경계 대비(소스 글 — 정적 셈)', () => {
  it('(가)(라) 초점 규칙은 모두 표에 — 고리는 2px 실선 강조색 바깥선·표의 offset(안쪽 −2px은 칸 둘레를 다 덮음), 고리 아닌 초점 규칙은 바깥선을 지우지 않고 그림자로 그리지 않음', () => {
    const bad: string[] = [];
    const focus = ALL.filter((r) => r.sel.includes(':focus'));
    const ringKeys = new Set(RINGS.map(key));
    for (const r of focus) {
      const k = key(r);
      if (!ringKeys.has(k) && !(k in FOCUS_OTHER)) bad.push(`표 밖 초점 규칙 ${k}`);
      if (r.d.some(([p]) => p === 'box-shadow')) bad.push(`그림자 초점 ${k}(강제 색에 지워짐 — 바깥선으로)`);
      if (k in FOCUS_OTHER && r.d.some(([p]) => p.startsWith('outline')) && !/site-kit|창 몸통/.test(FOCUS_OTHER[k]!)) bad.push(`고리 아닌 초점 규칙이 바깥선을 바꿈 ${k}`);
    }
    for (const k of [...ringKeys, ...Object.keys(FOCUS_OTHER)]) if (!focus.some((r) => key(r) === k)) bad.push(`표에 있으나 CSS에 없음 ${k}`);
    for (const g of RINGS) {
      const v = last(g.sheet, '', g.sel, 'outline') ?? '';
      const m = /^([\d.]+)px solid (.+)$/.exec(v);
      if (!m || +m[1]! < 2) bad.push(`${g.n} ${g.sel} 바깥선 ${v || '없음'}(2px 이상 실선이어야 — 2.4.13)`);
      else if (m[2] !== 'var(--accent)') bad.push(`${g.n} ${g.sel} 고리 색 ${m[2]}(표는 var(--accent))`);
      const off = last(g.sheet, '', g.sel, 'outline-offset');
      if (off !== g.offset) bad.push(`${g.n} ${g.sel} outline-offset ${off ?? '없음'}(표 ${g.offset})`);
    }
    // 강조색은 대비 높이기 덩이가 바꾸지 않는다(고리 대비는 보통 꼴과 같음 — 덩이가 바꾸면 이 표를 다시 셈)
    if (ALL.some((r) => r.media === MORE && r.d.some(([p]) => p === '--accent'))) bad.push('대비 높이기 덩이가 --accent를 바꿈');
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(가) 고리 이웃 바탕마다 두 테마 × 보통·대비 높이기 3:1 이상 — 판단 칸(마우스를 함께 올린 안쪽·재생 줄 높이 안쪽)은 바깥 쪽이 3:1을 넘어 셈만', () => {
    const bad: string[] = [];
    for (const g of RINGS) {
      const color = colorPart('outline', last(g.sheet, '', g.sel, 'outline') ?? '');
      for (const [name, layers, j] of g.sides) {
        const vals = CASES.map(([th, m]) => ratio(over([color], tokens(th, m)), over(layers, tokens(th, m))));
        if (j === '판단') continue;
        if (vals.some((x) => x < 3)) bad.push(`${g.n} ${g.sel} ↔ ${name}: ${vals.map(r2).join(' · ')}`);
      }
      // 판단 칸이 있는 고리는 판단 아닌 이웃(바깥 쪽)이 있어야 한다
      if (g.sides.some(([, , j]) => j === '판단') && !g.sides.some(([, , j]) => j !== '판단')) bad.push(`${g.n} 판단 칸뿐`);
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(나)(다) 칸 테두리·상태 표시·아이콘 쌍마다 판정이 표와 같다 — 지킴·고침 네 꼴 3:1, 결정 거리 ①은 대비 높이기 덩이가 두 테마 모두 덮음, ②는 바탕만(네 꼴 모두 밑)', () => {
    const bad: string[] = [];
    for (const p of PAIRS) {
      const j = judge(p);
      if (j.got !== p.want) bad.push(`${p.n} ${p.what}: ${j.got}(표 ${p.want}) — 어두움 ${r2(j.vals[0]!)}·밝음 ${r2(j.vals[1]!)}, 대비 높이기 ${r2(j.vals[2]!)}·${r2(j.vals[3]!)} / 기준 3`);
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
