/**
 * 301차(보기 접근성 설정 견딤): 휴대폰·데스크톱 사용자가 켜 두는 대비 높이기(iOS·macOS 「대비 증가」 — prefers-contrast: more)·투명도 줄이기
 * (prefers-reduced-transparency: reduce)·색 반전(iOS 스마트·고전적 반전 — inverted-colors: inverted)·데이터 절약(Save-Data·prefers-reduced-data).
 * 감사 표는 .runtime/r301/progress.md 표 1A-1~4와 같은 번호.
 * - (가) 글·테두리 쌍마다 두 테마의 WCAG 대비(1.4.3 글 4.5:1 · 1.4.11 테두리·아이콘 3:1 — sRGB 상대 휘도, 반투명은 바탕 위에 겹친 뒤)를 셈한다.
 *   보통 설정에서 기준 밑인 쌍은 대비 높이기 덩이가 기준 위로 올려야 한다(보통 화면 색은 그대로 — 바꿀지는 사용자 결정 거리).
 *   흐린 글(--text-faint)·고정 글 색 규칙이 표 밖에 새로 생기면 실패한다.
 * - (나) 3D 보기 위 반투명 띠(94·92%)의 글은 가장 나쁜 장면 화소(흰색·검은색) 위에서 셈한다 — 기준 위라 투명도 줄이기 덩이를 두지 않는다. 반투명 바탕 규칙은 모두 표에.
 * - (다) 색 반전: 캔버스·공구 색 견본·십자선·단면 손잡이를 일부만 다시 뒤집는 규칙 0(시스템이 같이 뒤집어 짝이 맞음 — 스마트 반전은 실기 확인 거리),
 *   색 이름을 쓰는 글은 묶음 이름·선 꼴과 함께(1.4.1).
 * - (라) 데이터 절약: 앞질러 받는 링크·글꼴 0, 앱 JS가 Save-Data·줄이기 질의를 읽지 않음(판단만 — 서비스 워커 미리 담기는 299차 오프라인 견딤 그대로).
 * - (마) 강제 색 덩이(259차)는 styles.css 끝 하나 그대로 — 새 덩이는 그 앞. (바) 새 덩이는 대비 높이기 하나 — 변수·글 색·자리 글 불투명도만, 보통 값 그대로.
 * - 앱 JS가 네 질의를 읽는 자리는 0이라(theme283 C11이 실제 앱에서 대비 질의를 뒤집어 봄) 이 파일은 DOM 없이 소스 글만 — 실제 앱·가짜 matchMedia는 두지 않는다.
 * - (B) main 배포 test 조각의 판정 단계(PR이 이미 같은 트리에서 시험 조각을 모두 통과했으면 그 조각을 건너뜀): 워크플로 글 + 그 셸을 가짜 gh로 돌려
 *   판정할 수 없는 경우마다 거짓인지 본다. 가짜 gh·GITHUB_OUTPUT·GITHUB_STEP_SUMMARY는 이 파일이 만든 임시 폴더 안 파일(파일 끝에 지움).
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 소스 글: CSS 규칙(forced-colors259 꼴 — @media 한 깊이, 선택자 목록은 하나씩) ─────────────────────────

const SHEETS = { vlist: 'src/view/vlist.css', styles: 'src/app/styles.css', shortcuts: 'src/app/shortcuts.css' } as const;
type Sheet = keyof typeof SHEETS;
interface Rule {
  readonly sheet: Sheet;
  readonly media: string;
  readonly sel: string;
  readonly d: readonly (readonly [string, string])[];
  /** 파일 안 차례 */
  readonly at: number;
}
const MORE = '(prefers-contrast: more)';
const FORCED = '(forced-colors: active)';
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

// ───────────────────────── 색 셈(WCAG 2 상대 휘도·대비) ─────────────────────────

type Theme = 'dark' | 'light';
const THEMES: readonly Theme[] = ['dark', 'light'];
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
/** var()를 안쪽부터 값으로(되받이 값 `var(--a, var(--b))`·변수 값 안 var도 — 여덟 번 넘게 남으면 고리) */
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
  if (v === 'darkgray') return [169, 169, 169, 1];
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return [...[...m[1]!].map((c) => parseInt(c + c, 16)), 1] as unknown as Rgba;
  m = /^#([0-9a-f]{6})$/.exec(v);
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
/** 바탕 층(아래 → 위)을 sRGB로 겹친 불투명 색 */
function over(layers: readonly string[], t: ReadonlyMap<string, string>): [number, number, number] {
  let c: [number, number, number] = [0, 0, 0];
  layers.forEach((l, i) => {
    const [r, g, b, a] = parse(resolveVar(l, t));
    if (i === 0 && a < 1) throw new Error(`맨 아래 바탕이 반투명: ${l}`);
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
const fg = (v: string, t: ReadonlyMap<string, string>): [number, number, number] => {
  const [r, g, b, a] = parse(resolveVar(v, t));
  if (a < 1) throw new Error(`반투명 글 색: ${v}`);
  return [r, g, b];
};
const r2 = (x: number): number => Math.round(x * 100) / 100;

// ───────────────────────── (가) 쌍 표 ─────────────────────────

type Verdict = '지킴' | '고침' | '셈 밖';
interface Pair {
  /** progress.md 표 1A-1 번호 */
  readonly n: string;
  readonly what: string;
  /** 색을 정하는 맨 바깥 규칙(시트·선택자·속성) — 없으면 브라우저 기본(자리 글) */
  readonly src: readonly [Sheet, string, string] | null;
  /** 글·테두리 색(CSS 값) — src 규칙의 그 속성 값(테두리는 줄임 값 안) */
  readonly fg: string;
  /** 대비 높이기 덩이에서 같은 선택자가 덮는 색(없으면 fg) — 덩이 안 그 선택자 */
  readonly moreSel?: string;
  /** 바탕 층(아래 → 위 — 반투명 층은 그 위에 겹침) */
  readonly bg: readonly string[];
  readonly min: 4.5 | 3;
  readonly want: Verdict;
}
const PANEL = 'var(--bg-panel)';
/** 강조한 표 줄·고른 코드 줄 바탕(tr.current td · .vlist-row.sel) */
const SOFT = 'var(--accent-soft)';
/** 재생 중인 코드 줄 바탕(vlist .vlist-row.cur) */
const PLAYING = 'rgba(255, 180, 76, 0.16)';
const FAINT = 'var(--text-faint)';
const DIM = 'var(--text-dim)';
const S = (n: string, sel: string, fgv: string, bg: readonly string[], want: Verdict, what: string, more: Partial<Pick<Pair, 'min' | 'src' | 'moreSel'>> = {}): Pair => ({
  n,
  what,
  src: ['styles', sel, 'color'],
  fg: fgv,
  bg,
  min: 4.5,
  want,
  ...more,
});
// 503차: 보통 화면 글 쌍도 기준 위(1.4.3 — 토큰 값·경고 줄 번호 var(--warn)·맨 바깥 자리 글 규칙, tests/app/evidence503) — 「고침」(대비 높이기만) → 「지킴」(네 꼴)
const PAIRS: readonly Pair[] = [
  S('A1', '.keys', FAINT, ['var(--bg-app)'], '지킴', '시작 화면 단축키 줄'),
  S('A2', '.recent-meta', FAINT, [PANEL], '지킴', '최근 문서 크기·때'),
  S('A3', '.recent-note', FAINT, [PANEL], '지킴', '최근 문서 안내'),
  S('A4', '.busy-name', FAINT, [PANEL], '지킴', '읽는 중 덮개의 파일 이름'),
  S('A5', '.warn-list .warn-item .cnt', FAINT, [PANEL], '지킴', '경고 수'),
  S('A6', '.prop-group h3', FAINT, [PANEL], '지킴', '정보 탭 묶음 머리'),
  S('A7', '.faint', FAINT, [PANEL], '지킴', '표 흐린 칸(가공 번호)'),
  S('A7b', '.faint', FAINT, [PANEL, SOFT], '지킴', '강조한 표 줄의 흐린 칸'),
  S('A8', '.hint', FAINT, [PANEL], '지킴', '패널 풀이 글'),
  S('A9', '.group-item.opt .hint.inline', FAINT, [PANEL], '지킴', '선택 기능 줄 풀이'),
  S('A10', '.empty', FAINT, [PANEL], '지킴', '빈 표 글'),
  { n: 'A11', what: '코드 줄 번호', src: ['vlist', '.vlist-row .ln', 'color'], fg: FAINT, bg: [PANEL], min: 4.5, want: '지킴' },
  { n: 'A11b', what: '고른 코드 줄 번호', src: ['vlist', '.vlist-row .ln', 'color'], fg: FAINT, bg: [PANEL, SOFT], min: 4.5, want: '지킴' },
  { n: 'A11c', what: '재생 중인 코드 줄 번호', src: ['vlist', '.vlist-row .ln', 'color'], fg: FAINT, bg: [PANEL, PLAYING], min: 4.5, want: '지킴' },
  S('A12', '.docname:not(:empty)::before', FAINT, ['var(--bg-title)'], '셈 밖', '문서 이름 앞 「— 」 — 장식 구분 글(1.4.3 예외)'),
  S('A13', '.code-search .find-icon', FAINT, [PANEL], '지킴', '찾기 칸 돋보기(그림 3:1)', { min: 3 }),
  S('A14', '.toggle.off', FAINT, [PANEL], '지킴', '숨긴 공구 눈 아이콘(그림 3:1)', { min: 3 }),
  S('A14b', '.toggle.off', FAINT, [PANEL, SOFT], '지킴', '강조한 공구 줄의 숨긴 눈 아이콘', { min: 3 }),
  S('B1', '.statusbar', DIM, ['var(--bg-title)'], '지킴', '상태 막대'),
  S('B2', '.chip', DIM, [PANEL, 'var(--chip-bg)'], '지킴', '칩(공구 묶음 수·켜짐)'),
  S('B2b', '.chip', DIM, [PANEL, SOFT, 'var(--chip-bg)'], '지킴', '강조한 표 줄의 칩'),
  S('B3', '.dim', DIM, [PANEL], '지킴', '표 흐린 글(변수 식·설명)'),
  S('B3b', '.dim', DIM, [PANEL, SOFT], '지킴', '강조한 표 줄의 흐린 글'),
  S('B4', '.panel-tab', DIM, ['var(--bg-toolbar)'], '지킴', '고르지 않은 패널 탭'),
  S('B5', '.start .lead', DIM, ['var(--bg-app)'], '지킴', '시작 화면 머리 풀이'),
  S('B6', '.toast-x', DIM, ['var(--toast-bg)'], '지킴', '알림 닫기 ✕'),
  S('B7', 'table.grid th', DIM, [PANEL], '지킴', '표 머리'),
  { n: 'B8', what: '단축키 창 끝 글', src: ['shortcuts', '.sc-note', 'color'], fg: DIM, bg: [PANEL], min: 4.5, want: '지킴' },
  S('C1', '.vlist-row.warn .ln', 'var(--warn)', [PANEL], '지킴', '경고 난 코드 줄 번호', { moreSel: '.vlist-row.warn .ln' }),
  S('C1b', '.vlist-row.warn .ln', 'var(--warn)', [PANEL, SOFT], '지킴', '고른 줄의 경고 줄 번호', { moreSel: '.vlist-row.warn .ln' }),
  S('C1c', '.vlist-row.warn .ln', 'var(--warn)', [PANEL, PLAYING], '지킴', '재생 중인 줄의 경고 줄 번호', { moreSel: '.vlist-row.warn .ln' }),
  S('C2', '.chip.warn', 'var(--warn)', [PANEL, 'color-mix(in srgb, var(--warn) 20%, transparent)'], '지킴', '끈 가공 칩 「꺼짐」'),
  S('C3', '.tbtn.primary', '#fff', ['var(--accent-strong)'], '지킴', '파일 열기 단추'),
  S('C3b', '.mb-badge', '#fff', ['var(--accent-strong)'], '지킴', '끌어온 점 수'),
  S('C3c', '.toast-act:hover', '#fff', ['var(--accent-strong)'], '지킴', '알림 동작 단추(올림)'),
  S('C3d', '.toast-act:focus-visible', '#fff', ['var(--accent-strong)'], '지킴', '알림 동작 단추(초점)'),
  S('C5', ".tbtn[aria-pressed='true']", 'var(--accent-text)', ['var(--bg-toolbar)', SOFT], '지킴', '켠 도구 단추'),
  S('C6', '.recent-files', 'var(--accent-text, var(--accent))', [PANEL], '지킴', '여러 파일 작업 이은 글'),
  S('C7', '.st-warn', 'var(--text)', ['var(--bg-title)', 'color-mix(in srgb, var(--warn, #d9a43a) 16%, transparent)'], '지킴', '상태 막대 경고 단추'),
  S('C8', '.start-error', 'var(--text)', ['var(--bg-app)', 'color-mix(in srgb, var(--danger) 12%, transparent)'], '지킴', '시작 화면 오류 글'),
  // 503차: 맨 바깥 자리 글 규칙(흐린 글 색·불투명) — 전에는 앱 규칙 없음 = WebKit·Chromium UA darkGray 어림
  S('C10', '::placeholder', FAINT, ['var(--bg-input)'], '지킴', '자리 글(찾기 칸·숫자 칸)', { moreSel: '::placeholder' }),
  // 502차: 칸 셋 테두리는 새 토큰 --border-input(대비 높이기 덩이의 --border-soft 값)으로 보통 화면도 3:1 — 「고침」(대비 높이기만) → 「지킴」(네 꼴)
  S('D1', '.num-input', 'var(--border-input)', [PANEL], '지킴', '숫자 칸 테두리 ↔ 패널(1.4.11)', { min: 3, src: ['styles', '.num-input', 'border'] }),
  S('D1b', '.num-input', 'var(--border-input)', ['var(--bg-input)'], '지킴', '숫자 칸 테두리 ↔ 칸 바탕', { min: 3, src: ['styles', '.num-input', 'border'] }),
  S('D2', '.code-search input', 'var(--border-input)', [PANEL], '지킴', '찾기 칸 테두리', { min: 3, src: ['styles', '.code-search input', 'border'] }),
  S('D3', '.select', 'var(--border-input)', [PANEL], '지킴', '고르기 칸 테두리', { min: 3, src: ['styles', '.select', 'border'] }),
  S('D4', ':focus-visible', 'var(--accent)', [PANEL], '지킴', '초점 바깥선 ↔ 패널', { min: 3, src: ['styles', ':focus-visible', 'outline'] }),
  S('D4b', ':focus-visible', 'var(--accent)', ['var(--bg-toolbar)'], '지킴', '초점 바깥선 ↔ 도구 막대', { min: 3, src: ['styles', ':focus-visible', 'outline'] }),
  S('D4c', ':focus-visible', 'var(--accent)', ['var(--bg-app)'], '지킴', '초점 바깥선 ↔ 시작 화면', { min: 3, src: ['styles', ':focus-visible', 'outline'] }),
  S('D4d', ':focus-visible', 'var(--accent)', ['var(--bg-title)'], '지킴', '초점 바깥선 ↔ 제목 막대', { min: 3, src: ['styles', ':focus-visible', 'outline'] }),
];
/** 쌍의 대비(테마마다 — more면 대비 높이기 덩이를 겹친 값) */
function measure(p: Pair, theme: Theme, more: boolean): number {
  const t = tokens(theme, more);
  const sel = p.moreSel ?? p.src?.[1];
  const prop = p.src?.[2] ?? 'color';
  const moreFg = more && sel ? last(p.src?.[0] ?? 'styles', MORE, sel, prop) : undefined;
  return ratio(fg(moreFg ?? p.fg, t), over(p.bg, t));
}
const row = (p: Pair): { normal: number[]; more: number[]; got: string } => {
  const normal = THEMES.map((th) => measure(p, th, false));
  const more = THEMES.map((th) => measure(p, th, true));
  const got = p.want === '셈 밖' ? '셈 밖' : normal.every((x) => x >= p.min) && more.every((x) => x >= p.min) ? '지킴' : more.every((x) => x >= p.min) ? '고침' : '어김';
  return { normal, more, got };
};

/** 바탕으로 쓰는 불투명 변수와 글 색 변수 */
const BASES = ['--bg-app', '--bg-title', '--bg-toolbar', '--bg-panel', '--bg-input', '--toast-bg'] as const;
const TEXT_TOKENS = ['--text', '--text-dim', '--text-faint', '--accent-text'] as const;

// 표를 보려면 A301_TABLE=1(progress.md 표 1A-1 값)
if (process.env.A301_TABLE)
  console.info(
    `301차 (가) 대비 표 — 보통 어두움·밝음 / 대비 높이기 어두움·밝음\n${PAIRS.map((p) => {
      const r = row(p);
      return `${p.n}\t${p.src ? `${p.src[0]} ${p.src[1]}` : p.moreSel}\t${r.normal.map(r2).join(' · ')}\t${r.more.map(r2).join(' · ')}\t${r.got}(표 ${p.want})`;
    }).join('\n')}`,
  );

describe('301차 (가) 대비 높이기 — 쌍마다 두 테마 대비(소스 글)', () => {
  it('표의 색은 CSS 규칙 그대로, 흐린 글(--text-faint)·고정 글 색 규칙은 모두 표에 — 새 흐린 글은 판정과 함께', () => {
    const bad: string[] = [];
    for (const p of PAIRS) {
      if (!p.src) {
        // 자리 글은 앱 규칙이 없다(브라우저 기본) — 맨 바깥 ::placeholder 규칙 0
        if (ALL.some((r) => r.media === '' && /::?placeholder/.test(r.sel))) bad.push(`${p.n} 맨 바깥 자리 글 규칙이 생김 — 보통 값으로 셈`);
        continue;
      }
      const [sheet, sel, prop] = p.src;
      const v = last(sheet, '', sel, prop);
      if (v === undefined || (prop === 'color' ? v !== p.fg : !v.includes(p.fg))) bad.push(`${p.n} ${sheet} ${sel} ${prop}: ${v ?? '없음'}(표 ${p.fg})`);
    }
    // 바탕 층 근거: 재생 줄·고른 줄·칩·끈 가공 칩·상태 막대 경고·시작 오류·표 머리의 바탕 값
    const want: [Sheet, string, string][] = [
      ['vlist', '.vlist-row.cur', PLAYING],
      ['vlist', '.vlist-row.sel', SOFT],
      ['styles', 'tr.current td', SOFT],
      ['styles', '.chip', 'var(--chip-bg)'],
      ['styles', '.chip.warn', 'color-mix(in srgb, var(--warn) 20%, transparent)'],
      ['styles', '.st-warn', 'color-mix(in srgb, var(--warn, #d9a43a) 16%, transparent)'],
      ['styles', '.start-error', 'color-mix(in srgb, var(--danger) 12%, transparent)'],
      ['styles', 'table.grid th', PANEL],
      ['styles', '.tbtn.primary', 'var(--accent-strong)'],
      ['styles', '.mb-badge', 'var(--accent-strong)'],
    ];
    for (const [sheet, sel, v] of want) if (last(sheet, '', sel, 'background') !== v) bad.push(`바탕 ${sheet} ${sel}: ${last(sheet, '', sel, 'background') ?? '없음'}(표 ${v})`);
    // 맨 바깥 규칙의 마지막 글 색이 --text-faint·고정 hex인 선택자는 모두 표에
    const finalColor = new Map<string, string>();
    for (const r of ALL) if (r.media === '') for (const [k, v] of r.d) if (k === 'color') finalColor.set(`${r.sheet} ${r.sel}`, v);
    const inTable = new Set(PAIRS.filter((p) => p.src && p.src[2] === 'color').map((p) => `${p.src![0]} ${p.src![1]}`));
    for (const [k, v] of finalColor) if ((v === FAINT || /^#[0-9a-f]{3,8}$/i.test(v)) && !inTable.has(k)) bad.push(`표 밖 흐린·고정 글 색 ${k}: ${v}`);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('쌍마다 판정이 표와 같다 — 보통 설정에서 기준 밑인 쌍은 대비 높이기 덩이에서 두 테마 모두 기준 위, 지킨 쌍은 덩이에서도 기준 위', () => {
    const bad: string[] = [];
    for (const p of PAIRS) {
      const r = row(p);
      if (r.got !== p.want)
        bad.push(`${p.n} ${p.what}: ${r.got}(표 ${p.want}) — 보통 어두움 ${r2(r.normal[0]!)}·밝음 ${r2(r.normal[1]!)}, 대비 높이기 ${r2(r.more[0]!)}·${r2(r.more[1]!)} / 기준 ${p.min}`);
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('글 색 변수 넷 × 불투명 바탕 여섯: 보통 설정에서도 기준 밑 0(503차 — 전에는 --text-faint뿐), 대비 높이기에서는 두 테마 모두 4.5 이상 · 입력 칸 테두리·초점은 3 이상', () => {
    const below: string[] = [];
    const bad: string[] = [];
    for (const th of THEMES) {
      const t0 = tokens(th, false);
      const t1 = tokens(th, true);
      for (const tok of TEXT_TOKENS)
        for (const b of BASES) {
          const n = ratio(fg(`var(${tok})`, t0), over([`var(${b})`], t0));
          const m = ratio(fg(`var(${tok})`, t1), over([`var(${b})`], t1));
          if (n < 4.5) below.push(`${th} ${tok}/${b}`);
          if (m < 4.5) bad.push(`대비 높이기 ${th} ${tok}/${b} ${r2(m)}`);
        }
      for (const b of ['--bg-panel', '--bg-input', '--bg-toolbar']) {
        const m = ratio(fg('var(--border-soft)', t1), over([`var(${b})`], t1));
        if (m < 3) bad.push(`대비 높이기 ${th} --border-soft/${b} ${r2(m)}`);
      }
      for (const b of BASES) for (const t of [t0, t1]) if (ratio(fg('var(--accent)', t), over([`var(${b})`], t)) < 3) bad.push(`${th} 초점 --accent/${b}`);
    }
    // 503차: 보통 토큰도 4.5 이상(1.4.3 — tests/app/evidence503) — 전에는 --text-faint만 기준 밑(표 1A-1)
    if (below.length) bad.push(`보통 설정 기준 밑: ${below.join(', ')}(없어야 — 503차)`);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

// ───────────────────────── (나) 투명도 줄이기 ─────────────────────────

/** 3D 보기 위 반투명 띠 — 글 색과 띠 바탕 규칙(장면 화소는 흰색·검은색 가운데 나쁜 쪽) */
const FLOAT: readonly { readonly n: string; readonly sel: string; readonly fgs: readonly string[] }[] = [
  { n: 'E1·E2', sel: '.measure-bar', fgs: ['var(--text)', DIM, 'var(--accent-text)'] },
  { n: 'E3', sel: '.notice', fgs: ['var(--text)'] },
  { n: 'E4', sel: '.play-strip', fgs: ['var(--text)', DIM] },
  { n: 'E5', sel: '.sim-chip', fgs: ['var(--text)'] },
];
/** 반투명 바탕(rgba·color-mix … transparent)을 쓰는 맨 바깥 규칙과 판정 */
const TRANSLUCENT: Readonly<Record<string, string>> = {
  'styles .measure-bar': '3D 위 글 띠(E)',
  'styles .play-strip': '3D 위 글 띠(E)',
  'styles .notice': '3D 위 글 띠(E)',
  'styles .sim-chip': '3D 위 글 띠(E)',
  'styles .st-warn': '불투명 바탕 위 — (가) C7',
  'styles .st-warn:hover': '불투명 바탕 위 — 올린 동안(글 --text)',
  'styles .start-error': '불투명 바탕 위 — (가) C8',
  'styles .chip.warn': '불투명 바탕 위 — (가) C2',
  'vlist .vlist-row.cur': '불투명 바탕 위 — (가) A11c·C1c',
  'vlist .vlist-row:hover': '불투명 바탕 위 — 올린 동안',
  "vlist :root[data-theme='light'] .vlist-row:hover": '불투명 바탕 위 — 올린 동안',
  'styles .busy': '덮개 — 글은 안의 불투명 카드',
  "styles :root[data-theme='light'] .busy": '덮개 — 글은 안의 불투명 카드',
  'styles .dropmask': '덮개 — 글은 안의 불투명 칸',
  'shortcuts .sc-back': '덮개 — 글은 안의 불투명 창',
  // 유입 ④-1: 주소로 열기 상자 안 오류 글(불투명 상자 --bg-panel 위 — 시작 화면 오류 칸 C8과 같은 색 섞음)
  'shortcuts .ud-error': '불투명 바탕 위 — 주소로 열기 상자 안(C8과 같은 꼴)',
  'styles .sec-handle': '3D 위 손잡이 — 글 0(259차 색 그대로)',
  'styles .sec-handle.dragging': '3D 위 손잡이 — 글 0',
};

describe('301차 (나) 투명도 줄이기 — 3D 보기 위 반투명 띠(소스 글)', () => {
  it('반투명 바탕 규칙은 모두 표에, 흐림 효과(backdrop-filter)·filter 0', () => {
    const got = new Set<string>();
    for (const r of ALL)
      if (r.media === '' && r.d.some(([k, v]) => /^background(-color)?$/.test(k) && /rgba\(|color-mix\(.*transparent\)/.test(v))) got.add(`${r.sheet} ${r.sel}`);
    expect({ outside: [...got].filter((k) => !(k in TRANSLUCENT)), stale: Object.keys(TRANSLUCENT).filter((k) => !got.has(k)) }).toEqual({ outside: [], stale: [] });
    expect(ALL.filter((r) => r.d.some(([k]) => /^(-webkit-)?(backdrop-)?filter$/.test(k))).map((r) => `${r.sheet} ${r.sel}`)).toEqual([]);
  });

  it('띠 글은 가장 나쁜 장면 화소 위에서도 두 테마 4.5 이상 — 투명도 줄이기 덩이를 두지 않는다(어김 0)', () => {
    const bad: string[] = [];
    for (const e of FLOAT) {
      const bgs = ALL.filter((r) => r.sheet === 'styles' && r.media === '' && r.sel === e.sel).flatMap((r) => r.d.filter(([k]) => k === 'background').map(([, v]) => v));
      // 반투명을 모르는 브라우저 몫 불투명 바탕이 먼저, 반투명이 뒤
      if (bgs.length !== 2 || bgs[0] !== PANEL || !/transparent\)$/.test(bgs[1]!)) bad.push(`${e.n} ${e.sel} 바탕 ${bgs.join(' → ')}`);
      for (const th of THEMES)
        for (const more of [false, true]) {
          const t = tokens(th, more);
          for (const f of e.fgs) {
            const c = fg(f, t);
            const worst = Math.min(...['#ffffff', '#000000'].map((scene) => ratio(c, over([scene, bgs[1] ?? PANEL], t))));
            if (worst < 4.5) bad.push(`${e.n} ${e.sel} ${th}${more ? ' 대비 높이기' : ''} ${f} ${r2(worst)}`);
          }
        }
    }
    const blocks = (Object.keys(SHEETS) as Sheet[]).map((s) => (bare(s).match(/prefers-reduced-transparency/g) ?? []).length);
    if (blocks.some(Boolean)) bad.push(`투명도 줄이기 덩이 ${blocks.join('·')} — 표 1A-2는 어김 0(덩이 없음)`);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

// ───────────────────────── (다)(라)(마)(바) ─────────────────────────

function tsFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? tsFiles(`${dir}/${n}`) : n.endsWith('.ts') ? [`${dir}/${n}`] : []));
}
/** 주석을 뺀 소스 글(줄 주석은 줄 머리·빈칸 뒤 //만 — 주소 안 //는 남김) */
const code = (f: string): string =>
  read(f)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1');

describe('301차 (다)(라)(마)(바) — 색 반전·데이터 절약·강제 색·새 덩이 꼴(소스 글)', () => {
  it('(다) 캔버스·공구 견본·십자선·단면 손잡이를 일부만 다시 뒤집는 규칙 0, 색 이름 글은 묶음 이름·선 꼴과 함께', () => {
    const bad: string[] = [];
    for (const s of Object.keys(SHEETS) as Sheet[]) if (/inverted-colors/.test(bare(s))) bad.push(`${s}: 색 반전 덩이 — 넣으면 캔버스·견본·십자선·손잡이를 함께(표 1A-3)`);
    const words = /빨간|빨강|파란|파랑|노란|노랑|초록|주황|분홍|하늘색|남색/;
    const named: string[] = [];
    for (const f of tsFiles('src'))
      code(f)
        .split('\n')
        .forEach((l) => {
          if (words.test(l)) named.push(f);
        });
    if (named.join(' ') !== 'src/app/panel-info.ts src/app/panel-info.ts') bad.push(`색 이름 글 자리 ${named.join(' ') || '없음'}(panel-info 보정 경로 둘이어야 — 표 1A-3 I5)`);
    if ((read('src/app/panel-info.ts').match(/묶음 "보정 경로"\(분홍 실선\)/g) ?? []).length !== 2) bad.push('보정 경로 글이 묶음 이름·실선과 함께가 아님');
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(라) 앞질러 받는 링크·글꼴 0, 앱 JS가 네 설정 질의·Save-Data를 읽지 않음(판단만 — 표 1A-4)', () => {
    const bad: string[] = [];
    const html = read('index.html');
    for (const m of html.matchAll(/<link\b[^>]*>/g)) if (/rel="(?:modulepreload|prefetch|preload|dns-prefetch|preconnect)"/.test(m[0])) bad.push(`index.html ${m[0]}`);
    for (const s of Object.keys(SHEETS) as Sheet[]) if (/url\(|@font-face/.test(bare(s))) bad.push(`${s}: 받는 글꼴·그림`);
    for (const f of tsFiles('src')) if (/prefers-contrast|prefers-reduced-transparency|inverted-colors|prefers-reduced-data|saveData|Save-Data/.test(code(f))) bad.push(`${f}: 설정 질의를 JS가 읽음`);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('(마)(바) 대비 높이기 덩이는 styles.css에 하나·강제 색 덩이(파일 끝) 앞 — 변수·글 색·자리 글 불투명도만, 보통 값 그대로', () => {
    const bad: string[] = [];
    const counts = (Object.keys(SHEETS) as Sheet[]).map((s) => (bare(s).match(/@media \(prefers-contrast: more\)/g) ?? []).length);
    if (counts.join(' ') !== '0 1 0') bad.push(`대비 높이기 덩이 ${counts.join(' ')}(styles.css에 하나여야)`);
    const css = bare('styles');
    const at = css.indexOf(`@media ${MORE}`);
    if (!(at >= 0 && at < css.indexOf(`@media ${FORCED}`))) bad.push('대비 높이기 덩이가 강제 색 덩이 앞이 아님');
    if (!/^@media \(forced-colors: active\) \{(?:[^{}]*\{[^{}]*\})*[^{}]*\}\s*$/.test(css.slice(css.indexOf(`@media ${FORCED}`)))) bad.push('강제 색 덩이가 파일 끝 하나가 아님(259차)');
    const SELS = [':root', ":root[data-theme='light']", '.vlist-row.warn .ln', '::placeholder'];
    for (const r of ALL.filter((x) => x.media === MORE)) {
      if (!SELS.includes(r.sel)) bad.push(`덩이 선택자 ${r.sel}`);
      for (const [k, v] of r.d) {
        if (!(k.startsWith('--') || k === 'color' || (k === 'opacity' && r.sel === '::placeholder'))) bad.push(`덩이 속성 ${r.sel} ${k}`);
        if (/rgba|transparent|color-mix/.test(v)) bad.push(`덩이 값 ${r.sel} ${k}: ${v}(불투명 색만)`);
      }
    }
    // (바) 보통 설정 값(덩이가 보통 값을 건드리지 않음) — 503차가 1.4.3으로 올린 값(어두움 dim·흐린 글, 밝음 흐린 글·경고, 경고 줄 번호 var(--warn) — tests/app/evidence503)
    const keep: [string, Theme, string][] = [
      ['--text-dim', 'dark', '#c8ced6'],
      ['--text-faint', 'dark', '#b4bbc5'],
      ['--border-soft', 'dark', '#46505d'],
      ['--text-dim', 'light', '#4f5b69'],
      ['--text-faint', 'light', '#5d6773'],
      ['--border-soft', 'light', '#c9d0da'],
      ['--warn', 'light', '#8f4f00'],
    ];
    for (const [k, th, v] of keep) if (tokens(th, false).get(k) !== v) bad.push(`보통 ${th} ${k} ${tokens(th, false).get(k)}(그대로 ${v})`);
    if (last('styles', '', '.vlist-row.warn .ln', 'color') !== 'var(--warn)') bad.push('보통 경고 줄 번호 색이 바뀜');
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

// ───────────────────────── (B) main 배포 시험 조각 판정 ─────────────────────────

/** 워크플로의 jobs: 아래 작업마다 글(주석 줄 뺌 — inp288 꼴) */
function jobsOf(y: string): Record<string, string> {
  const body = y.slice(y.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '');
  const ms = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  const out: Record<string, string> = {};
  ms.forEach((m, k) => (out[m[1]!] = body.slice(m.index!, ms[k + 1]?.index ?? body.length)));
  return out;
}
const stepsOf = (job: string): string[] => job.split(/\n(?=\s*- (?:name|uses|run|if|id):)/).slice(1);
const PROOF = /- name: Check whether a pull request already passed these test shards on this tree/;
const SKIP_IF = "if: steps.proven.outputs.proven != 'true'";
/** 그 단계의 `run: |` 셸 글(들여쓰기 뺌) */
function runScript(step: string): string {
  const lines = step.split('\n');
  const i = lines.findIndex((l) => /^\s+run: \|\s*$/.test(l));
  if (i < 0) return '';
  const key = /^(\s*)/.exec(lines[i]!)![1]!.length;
  const body: string[] = [];
  for (const l of lines.slice(i + 1)) {
    if (l.trim() && /^(\s*)/.exec(l)![1]!.length <= key) break;
    body.push(l);
  }
  const ind = Math.min(...body.filter((l) => l.trim()).map((l) => /^(\s*)/.exec(l)![1]!.length));
  return `${body.map((l) => l.slice(ind)).join('\n').trimEnd()}\n`;
}
const proofStep = (): string => stepsOf(jobsOf(read('.github/workflows/deploy.yml')).test ?? '').find((s) => PROOF.test(s)) ?? '';

// 가짜 gh(끝점마다 시험이 준 값 — jq를 거친 꼴)와 실행마다 GITHUB_OUTPUT·GITHUB_STEP_SUMMARY 파일: 이 파일이 만든 임시 폴더 안(파일 끝에 지움)
const TMP = mkdtempSync(join(tmpdir(), 'a11yprefs301-'));
const BIN = join(TMP, 'bin');
mkdirSync(BIN);
writeFileSync(
  join(BIN, 'gh'),
  [
    '#!/bin/sh',
    'echo "$2" >> "$F_LOG"',
    'case "$2" in',
    '  */check-runs*) [ "${F_CHECKS_FAIL:-}" = 1 ] && exit 1; printf \'%s\\n\' "${F_CHECKS:-}" ;;',
    '  */pulls) [ "${F_PULLS_FAIL:-}" = 1 ] && exit 1; printf \'%s\\n\' "${F_HEAD:-}" ;;',
    '  */git/commits/"$F_MAIN") [ "${F_TREE_FAIL:-}" = 1 ] && exit 1; printf \'%s\\n\' "${F_TREE_MAIN:-}" ;;',
    '  */git/commits/*) printf \'%s\\n\' "${F_TREE_HEAD:-}" ;;',
    '  *) exit 3 ;;',
    'esac',
    '',
  ].join('\n'),
);
chmodSync(join(BIN, 'gh'), 0o755);
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

let runs = 0;
/** GitHub 기본 셸(bash -e)로 판정 단계를 돌린다 */
function decide(script: string, env: Readonly<Record<string, string>>): { code: number | null; output: string; summary: string; calls: string[]; err: string } {
  const dir = join(TMP, `run-${++runs}`);
  mkdirSync(dir);
  const files = { output: join(dir, 'output'), summary: join(dir, 'summary'), log: join(dir, 'calls') };
  for (const f of Object.values(files)) writeFileSync(f, '');
  const r = spawnSync('bash', ['-e', '-c', script], {
    encoding: 'utf8',
    timeout: 10_000,
    env: {
      PATH: `${BIN}:${process.env.PATH ?? ''}`,
      HOME: dir,
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_SHA: 'main1',
      GITHUB_OUTPUT: files.output,
      GITHUB_STEP_SUMMARY: files.summary,
      GH_TOKEN: 'x',
      SHARDS: '5',
      F_LOG: files.log,
      F_MAIN: 'main1',
      ...env,
    },
  });
  const rd = (p: string): string => readFileSync(p, 'utf8');
  return { code: r.status, output: rd(files.output), summary: rd(files.summary), calls: rd(files.log).split('\n').filter(Boolean), err: `${r.stderr ?? ''}${r.error ? String(r.error) : ''}` };
}

describe('301차 (B) main 배포 — PR이 같은 트리에서 이미 통과한 시험 조각은 건너뜀', () => {
  it('deploy.yml test 조각: 러너 줄 다음 판정 단계(push만·실패해도 다 돎·2분) 뒤 checkout·setup-node·npm ci·시험이 모두 판정이 참이 아닐 때만 — 권한 읽기 셋, deploy·build·ci.yml 그대로', () => {
    const bad: string[] = [];
    const dep = read('.github/workflows/deploy.yml');
    const j = jobsOf(dep);
    const steps = stepsOf(j.test ?? '');
    const heads = steps.map((s) => s.trim().split('\n')[0]!.trim());
    const want = ['- name: Note the runner', '- name: Check whether a pull request already passed these test shards on this tree', '- uses: actions/checkout@v5', '- uses: actions/setup-node@v5', '- run: npm ci --no-audit --no-fund', '- run: npx vitest run --shard=${{ matrix.shard }}/5'];
    if (JSON.stringify(heads) !== JSON.stringify(want)) bad.push(`test 단계 ${heads.join(' | ')}`);
    const proof = proofStep();
    for (const need of ['id: proven', "if: github.event_name == 'push'", 'continue-on-error: true', 'GH_TOKEN: ${{ github.token }}', 'SHARDS: ${{ strategy.job-total }}'])
      if (!proof.includes(need)) bad.push(`판정 단계에 「${need}」 없음`);
    const stepMin = Number(/^\s+timeout-minutes: (\d+)\s*$/m.exec(proof)?.[1] ?? NaN);
    if (!(stepMin >= 1 && stepMin <= 2)) bad.push(`판정 단계 timeout-minutes ${stepMin}(1~2 — API가 멈추면 끊고 다 돎)`);
    const sh = runScript(proof);
    if (/\$\{\{/.test(sh)) bad.push('판정 셸에 ${{ }} 식(환경 변수로)');
    for (const need of ['/commits/$GITHUB_SHA/pulls', '/git/commits/$GITHUB_SHA', '/git/commits/$head', '/commits/$head/check-runs', '>> "$GITHUB_OUTPUT"', '"$GITHUB_STEP_SUMMARY"'])
      if (!sh.includes(need)) bad.push(`판정 셸에 「${need}」 없음`);
    for (const s of steps.slice(2)) if (!s.includes(SKIP_IF)) bad.push(`판정 뒤 단계에 건너뜀 조건 없음: ${s.trim().split('\n')[0]}`);
    if (!/permissions:\n\s+contents: read\n\s+checks: read\n\s+pull-requests: read\n/.test(j.test ?? '')) bad.push('test 권한이 contents·checks·pull-requests 읽기 셋이 아님');
    if (/: write/.test(j.test ?? '')) bad.push('test 작업에 쓰기 권한');
    if (!/needs: \[build, test\]/.test(j.deploy ?? '') || /\bif:/.test((j.deploy ?? '').split('steps:')[0]!)) bad.push('deploy 작업 needs·조건이 바뀜(조각 작업은 건너뛰어도 성공)');
    if (/proven|check-runs/.test(j.build ?? '') || /proven|check-runs/.test(read('.github/workflows/ci.yml'))) bad.push('build 작업·PR CI에 판정(PR 시험은 늘 다 돎)');
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('판정 셸(bash -e, 가짜 gh): 같은 트리·조각 모두 통과일 때만 proven=true, 판정할 수 없는 경우(PR 없음·API 실패·트리 다름·조각 실패·빠짐·수 모름)는 모두 false — 늘 0으로 끝나고 요약 한 줄', () => {
    const sh = runScript(proofStep());
    expect(sh, '판정 단계 셸이 없음').not.toBe('');
    const OK = { F_HEAD: 'head1', F_TREE_MAIN: 'tree1', F_TREE_HEAD: 'tree1', F_CHECKS: '5 5' };
    const CASES: readonly { name: string; env: Record<string, string>; want: 'true' | 'false'; calls?: number }[] = [
      { name: 'PR 머리가 같은 트리에서 조각 다섯 통과', env: OK, want: 'true', calls: 4 },
      { name: '병합 PR 없음(손 push)', env: { ...OK, F_HEAD: '' }, want: 'false', calls: 1 },
      { name: 'PR 찾기 API 실패', env: { ...OK, F_PULLS_FAIL: '1' }, want: 'false', calls: 1 },
      { name: '트리 다름(사이에 다른 병합)', env: { ...OK, F_TREE_HEAD: 'tree2' }, want: 'false' },
      { name: 'main 트리 API 실패', env: { ...OK, F_TREE_FAIL: '1' }, want: 'false' },
      { name: '조각 하나 실패·건너뜀', env: { ...OK, F_CHECKS: '5 4' }, want: 'false' },
      { name: '조각 하나 빠짐', env: { ...OK, F_CHECKS: '4 4' }, want: 'false' },
      { name: '검사 API 실패', env: { ...OK, F_CHECKS_FAIL: '1' }, want: 'false' },
      { name: '조각 수를 모름(SHARDS 빔)', env: { ...OK, SHARDS: '' }, want: 'false' },
    ];
    const bad: string[] = [];
    for (const c of CASES) {
      const r = decide(sh, c.env);
      const lines = r.summary.split('\n').filter(Boolean);
      if (r.code !== 0) bad.push(`${c.name}: 끝 코드 ${r.code} ${r.err.trim()}`);
      if (r.output !== `proven=${c.want}\n`) bad.push(`${c.name}: 출력 「${r.output.trim()}」(proven=${c.want}이어야)`);
      if (lines.length !== 1 || !lines[0]!.startsWith(c.want === 'true' ? 'Test shard skipped: ' : 'Test shard runs: ')) bad.push(`${c.name}: 요약 「${r.summary.trim()}」`);
      if (r.calls.length > 4 || (c.calls !== undefined && r.calls.length !== c.calls)) bad.push(`${c.name}: API ${r.calls.length}번 ${r.calls.join(' ')}`);
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
