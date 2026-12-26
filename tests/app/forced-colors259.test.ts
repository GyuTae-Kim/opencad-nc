/**
 * 259차(강제 색 모드 — Windows 대비 테마·`forced-colors: active`; WCAG 1.4.11·4.1.2·2.4.7·1.4.1): 브라우저가 글·바탕·테두리·바깥선 색을 시스템 색으로 바꾸고
 * box-shadow·text-shadow·배경 그림을 지운다(바탕은 투명도만 남아 투명 바탕은 투명, 투명 테두리·바깥선은 보이는 색이 된다). jsdom은 강제 색을 그리지 않아 판정은 CSS 글로 한다
 * (이 파일은 DOM 없이 — 227차 focus-obscured227 rulesOf 꼴). 감사 표는 .runtime/r259/progress.md와 같은 줄 번호.
 * - 상태 선택자(앱이 붙이는 상태 클래스·aria 상태·:disabled 등): 같은 상태 열쇠(상태가 든 마지막 칸까지의 선택자)의 규칙 가운데 강제 색에도 남는 속성
 *   (불투명도·테두리 굵기·모양·글리프·배치·밑줄)이 없으면 강제 색 덩이에 그 열쇠가 있어야 한다 — 글·아이콘 모양으로 같은 상태가 보이는 것만 「다른 길」로 근거 코드와 함께.
 *   표 밖에 상태 선택자가 새로 생기면 실패하고, 앱이 붙이는 상태 이름(classList·className 틀·aria 속성)이 바뀌면 이름 표에서 실패한다.
 * - 초점: 바깥선을 지우는 규칙은 표의 까닭(다시 두는 규칙·조작 칸 아님)이 있어야 하고, 초점 규칙에 box-shadow가 있으면 강제 색 덩이에 바깥선이 있어야 한다.
 * - 색 뜻·덧그림: 공구 색 견본과 3D 보기(캔버스는 강제 색에도 테마 바탕을 그대로 그림) 위 바탕 없는 십자선·단면 손잡이는 색을 그대로(forced-color-adjust: none),
 *   바탕만으로 그린 진척 채움·시트 손잡이 막대는 시스템 색 바탕, 아이콘은 currentColor, src 인라인 고정 색은 그 둘뿐.
 * - 강제 색 덩이는 styles.css 끝 하나(main.ts가 vlist.css 다음에 가져와 같은 무게 규칙보다 뒤), 시스템 색만.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 소스 글: CSS 규칙 ─────────────────────────

const SHEETS = { vlist: 'src/view/vlist.css', styles: 'src/app/styles.css', shortcuts: 'src/app/shortcuts.css' } as const;
type Sheet = keyof typeof SHEETS;
interface Rule {
  readonly sheet: Sheet;
  readonly media: string;
  /** 선택자 하나(목록은 나눔) */
  readonly sel: string;
  readonly d: readonly (readonly [string, string])[];
  /** 파일 안 차례 */
  readonly at: number;
}
const FORCED = '(forced-colors: active)';
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
const bare = (sheet: Sheet): string => read(SHEETS[sheet]).replace(/\/\*[\s\S]*?\*\/|@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
/** 괄호 밖 쉼표로 선택자 목록을 나눈다 */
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
/** 주석을 빼고 @media 덩어리 안팎 규칙을 읽는다(227차 꼴 — 선택자 목록은 하나씩) */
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
const FORCED_RULES = ALL.filter((r) => r.media === FORCED);
const RULES = ALL.filter((r) => r.media !== FORCED);
const val = (r: Rule | undefined, prop: string): string | undefined => r?.d.find(([k]) => k === prop)?.[1];
const where = (r: { sheet: Sheet; media: string; sel: string }): string => `${r.sheet}${r.media ? ` ${r.media}` : ''} ${r.sel}`;

// ───────────────────────── 소스 글: 앱이 붙이는 상태 이름 ─────────────────────────

function tsFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? tsFiles(`${dir}/${n}`) : n.endsWith('.ts') ? [`${dir}/${n}`] : []));
}
const SRC: readonly (readonly [string, string])[] = tsFiles('src').map((p) => [p, read(p)]);

/** 상태 클래스(켬·고름·지금 줄·찾은 줄·잠금·끄는 중·펼침·접음·경고·오류·숨김·문서 없음·받는 중) — classList·className 틀·알림 종류에서 */
const STATE_CLASS = ['active', 'cur', 'current', 'dragging', 'error', 'hit', 'is-busy', 'locked', 'no-doc', 'no-dir', 'off', 'on', 'open', 'sel', 'shut', 'typing', 'warn'] as const;
/** 상태가 아닌 이름(자리·배치·이름표·모양) */
// 279차 walk: 걸음 버튼 표지(Enter를 누르고 있으면 되풀이마다 누름 — app.ts onKey가 읽기만, 모양 없음)
// 297차 clickable: 누를 수 있는 표 줄 꼴(styles.css tr.clickable — 손가락 꼴·올림 바탕뿐, 상태 아님). 갈 줄이 없는 공구 줄(panel-info.ts renderTools)만 빼려고 틀 조건이 됐다
// 519차 unknown: 진행 막대의 모름 꼴(app.ts showBar — 폭·움직임뿐, 색으로 알리는 상태 아님. 바탕은 강제 색 규칙 CanvasText 그대로)
// 577차 has-sheet: 작업 시트가 문서에 있는 동안(body) — 인쇄에서만 앱을 숨기는 표지(sheet.css @media print), 화면 모양 없음
const OTHER_CLASS = ['clickable', 'code', 'has-sheet', 'icon', 'language-control-floating', 'play-btn', 'unknown', 'walk'] as const;
/** 상태 aria 속성과 상태가 아닌 aria 속성(이름·풀이·관계·알림 영역·값 글) */
// 588차 disabled: 여러 짝을 만드는 동안 막은 두 버튼(초점이 남게 disabled 대신)
const STATE_ARIA = ['busy', 'checked', 'current', 'disabled', 'expanded', 'invalid', 'pressed', 'selected'] as const;
// 338차 posinset·setsize: 가상 목록 줄(vlist.ts)·잘라 보이는 보정 구간 항목(panel-info.ts)의 자리·전체 수 — 상태가 아니고 꾸미는 선택자 0
const OTHER_ARIA = ['atomic', 'controls', 'describedby', 'description', 'haspopup', 'hidden', 'label', 'labelledby', 'live', 'modal', 'orientation', 'posinset', 'setsize', 'valuenow', 'valuetext'] as const;

function appClasses(): string[] {
  const out = new Set<string>();
  for (const [, t] of SRC) {
    for (const m of t.matchAll(/classList\.(?:toggle|add)\('([\w-]+)'/g)) out.add(m[1]!);
    // 조건 틀: `vlist-row${i === doc.selLine ? ' sel' : ''}…`·`toggle${visible ? '' : ' off'}`
    for (const m of t.matchAll(/class(?:Name)?(?::| =) `([^`]*)`/g)) for (const w of m[1]!.matchAll(/'\s?([\w-]+)'/g)) out.add(w[1]!);
  }
  // 알림 상자는 종류 이름을 클래스로(dom.ts toast — `toast ${kind}`)
  const dom = read('src/app/dom.ts');
  if (/class: `toast \$\{kind\}`/.test(dom)) for (const m of /kind: ((?:'[\w-]+'(?: \| )?)+)/.exec(dom)![1]!.matchAll(/'([\w-]+)'/g)) if (m[1] !== 'info') out.add(m[1]!);
  return [...out].sort();
}
function appAria(): string[] {
  const out = new Set<string>();
  // h() 속성 열쇠('aria-x': …)와 setAttribute·removeAttribute·toggleAttribute('aria-x', …)
  for (const [, t] of SRC) for (const m of t.matchAll(/'aria-([a-z]+)'(?= *[,):])/g)) out.add(m[1]!);
  return [...out].sort();
}

const esc = (s: string): string => s.replace(/[-.]/g, (c) => `\\${c}`);
/** 선택자 한 칸(조합자 사이)에 상태가 드는가 */
const TOKEN = new RegExp(`\\.(?:${STATE_CLASS.map(esc).join('|')})(?![\\w-])|\\[aria-(?:${STATE_ARIA.join('|')})|:(?:checked|disabled|indeterminate)(?![\\w-])`);
const stripNot = (s: string): string => s.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '');
/** 상태 열쇠: 상태가 든 마지막 칸까지(가상 요소 뺌) — 같은 열쇠의 규칙은 한 상태를 함께 그린다 */
function keyOf(sel: string): string | null {
  const parts = stripNot(sel).replace(/\s*([>+~])\s*/g, ' $1 ').split(' ');
  let last = -1;
  parts.forEach((p, i) => {
    if (TOKEN.test(p)) last = i;
  });
  return last < 0 ? null : parts.slice(0, last + 1).join(' ').replace(/::?(?:before|after)$/, '');
}

/** 강제 색이 지우거나 시스템 색으로 덮는 속성 */
const ERASED = /^(?:background(?:-color|-image)?|box-shadow|text-shadow|color|accent-color|caret-color|fill|stroke|outline-color|border(?:-(?:top|right|bottom|left))?-color)$/;
/** 혼자서는 상태를 보이지 않는 속성(자리·크기·누르기·글꼴 굵기 — 굵기만은 비글자 대비 표시가 아니다) */
const NEUTRAL = new Set([
  'cursor', 'transition', 'position', 'top', 'right', 'bottom', 'left', 'inset', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'border-radius', 'z-index', 'transform', 'transform-origin', 'line-height', 'font-weight', 'font-size', 'font-variant-numeric', 'pointer-events', 'vertical-align', '-webkit-tap-highlight-color',
]);
/** 강제 색에도 남는 속성인가(true), 아닌가(false), 모르는 속성(null — 표에 더해 판정) */
function kept(k: string, v: string): boolean | null {
  if (ERASED.test(k) || NEUTRAL.has(k)) return false;
  if (k === 'content') return !/^(?:''|""|none)$/.test(v);
  if (['opacity', 'display', 'visibility', 'overflow', '-webkit-line-clamp', 'line-clamp', 'text-decoration', 'text-decoration-line', 'border-width', 'border-style', 'outline-style', 'outline-width'].includes(k)) return true;
  if (/^(?:border(?:-(?:top|right|bottom|left|block|inline))?|outline)$/.test(k)) return /\d/.test(v) && !/^(?:none|0)$/.test(v);
  return null;
}
const keeps = (r: Rule): boolean => r.d.some(([k, v]) => kept(k, v) === true);

const STATE_RULES = RULES.filter((r) => keyOf(r.sel) !== null);
/** 강제 색 덩이가 그 열쇠를 덮는가 — 같은 열쇠의 강제 색 규칙, 또는 색을 그대로 두는(forced-color-adjust: none) 칸 안 */
function covered(key: string): boolean {
  return FORCED_RULES.some((f) => {
    if (keyOf(f.sel) === key) return true;
    if (val(f, 'forced-color-adjust') !== 'none') return false;
    return key === f.sel || (key.startsWith(f.sel) && /^[.:[ ]/.test(key.slice(f.sel.length)));
  });
}

// ───────────────────────── 감사 표 ─────────────────────────

type Verdict = '고침' | '남음' | '다른 길' | '색 그대로' | '사이트 키트';
interface State {
  /** progress.md 표 A 줄 번호 */
  readonly row: number;
  readonly sheet: Sheet;
  readonly media: string;
  readonly sel: string;
  readonly verdict: Verdict;
  readonly what: string;
  /** 다른 길: 같은 상태를 보이는 글·아이콘(소스 글) */
  readonly ev?: { readonly src: string; readonly re: RegExp };
}
const NARROW = '(max-width: 759.98px)';
const PHONE = '(max-width: 759.98px), (pointer: coarse) and (max-height: 499.98px)';
const S = (row: number, sel: string, verdict: Verdict, what: string, more: Partial<Pick<State, 'media' | 'ev'>> = {}): State => ({ row, sheet: 'styles', media: '', sel, verdict, what, ...more });
const STATES: readonly State[] = [
  S(1, '.tbtn:disabled', '남음', '비활성 도구 버튼 — 불투명도'),
  S(2, ".tbtn[aria-pressed='true']", '고침', '켠 도구(측정·단면·패널·재생) — 투명 테두리가 모든 버튼에 보여 켬·끔 같음 → Highlight'),
  S(3, ".tbtn[aria-busy='true']", '남음', '측정 조각 받는 중 — 불투명도'),
  S(4, ".menu button[aria-checked='true']::before", '고침', '고른 메뉴 항목(라디오) 점 — 바탕만 → CanvasText'),
  S(5, ".menu button[role='menuitemcheckbox'][aria-checked='true']::before", '남음', '켠 체크 항목 — 글리프 ✓'),
  S(6, '.mb-btn:disabled', '남음', '비활성 띠 버튼 — 불투명도'),
  S(7, '.mb-btn.mb-lock.on', '고침', '측정 방향 잠금 켬 → Highlight'),
  S(8, '.mb-btn.mb-track.on', '다른 길', '끌어온 점이 있음 — 배지 수 글(on ⇔ n > 0)', { ev: { src: 'src/app/measure-track.ts', re: /this\.badge\.textContent = n \? String\(n\) : '';\n\s*this\.button\.classList\.toggle\('on', n > 0\);/ } }),
  S(9, '.snap-tip.locked', '다른 길', '툴팁 잠금 — 글 「잠금」(만나는 점은 이름 「잠근 …」)', { ev: { src: 'src/app/measure-lock.ts', re: /tip\.locked && !lockMeet\(meet\) \? \[' · ', h\('b', \{ class: 'st-lock' \}, '잠금'\)\]/ } }),
  S(10, '.vlist-row.warn .ln', '남음', '경고 난 코드 줄 번호 — 같은 열쇠의 글리프 ▲(11)'),
  S(11, '.vlist-row.warn .ln::before', '남음', '경고 글리프 ▲'),
  S(12, '.vlist-row.hit', '고침', '코드 찾기 맞은 줄 — 안쪽 그림자 막대만 → 글 밑줄'),
  S(13, '.vlist-row.hit .tx', '고침', '맞은 줄 글 — 글 색만 → 밑줄'),
  S(14, '.notice.open .nt-text', '남음', '판단 띠 글 펼침 — 배치', { media: NARROW }),
  S(15, '.notice.shut:not(.open) .nt-text', '남음', 'Esc로 접은 글 — 배치', { media: NARROW }),
  S(16, '.toast.error', '남음', '오류 알림 — 왼쪽 테두리 4px'),
  S(17, '.panel-tab.active', '고침', '고른 패널 탭 — 투명 아래 테두리가 모든 탭에 보이고 굵기만 남음 → Highlight'),
  S(18, '.btn.small.on', '고침', '패널 재생 켬 → Highlight'),
  S(19, ".btn.small[aria-pressed='true']", '고침', '단면 뒤집기 켬 → Highlight'),
  S(20, 'tr.current td', '고침', '강조한 공구·가공 줄 — 바탕만 → 위아래 2px 선(줄 안 버튼·칩 글 색은 그대로라 Highlight 바탕은 쓰지 않음)'),
  S(21, 'tr.off td:not(:first-child)', '남음', '숨긴 공구·끈 가공 줄 — 불투명도'),
  S(22, '.toggle.off', '다른 길', '숨긴 공구 눈 — 아이콘 모양 eye ↔ eyeOff', { ev: { src: 'src/app/panel-info.ts', re: /'aria-pressed': String\(visible\), html: icon\(visible \? 'eye' : 'eyeOff'\)/ } }),
  S(23, '.toggle:disabled', '남음', '비활성 눈 — 불투명도'),
  S(24, '.chip.warn', '다른 길', '끈 가공 칩 — 글 「꺼짐」(켬은 「켜짐」)', { ev: { src: 'src/app/panel-info.ts', re: /o\.enabled \? h\('span', \{ class: 'chip' \}, '켜짐'\) : h\('span', \{ class: 'chip warn' \}, '꺼짐'\)/ } }),
  S(25, ".seg[aria-pressed='true']", '고침', '고른 단면 축 — 굵기만 남음 → Highlight'),
  S(26, '.sec-handle.dragging', '색 그대로', '단면 손잡이 끄는 중 — 손잡이째 색 그대로(표 C 3)'),
  S(27, '.sec-handle.no-dir::after', '남음', '방향 없는 손잡이 — 배치'),
  S(28, '.language-trigger[aria-expanded="true"]', '사이트 키트', '언어 목록 펼침 — 목록이 뜸'),
  S(29, '.language-list button[aria-checked="true"]::after', '남음', '고른 언어 — 글리프 ✓(사이트 키트)'),
  S(30, ".num-input[aria-invalid='true']", '남음', '받지 않는 값 — 테두리 2px(168·169차)'),
  S(31, '#app.no-doc .toolbar', '남음', '문서 없음 — 도구 막대 접음', { media: PHONE }),
  { row: 32, sheet: 'vlist', media: '', sel: '.vlist-row.sel', verdict: '고침', what: '고른 코드 줄 — 바탕·글 색만 → Highlight(줄 번호·글 칸도)' },
  { row: 33, sheet: 'vlist', media: '', sel: '.vlist-row.cur', verdict: '고침', what: '재생 중인 줄 — 바탕·안쪽 그림자만 → 안쪽 바깥선 2px' },
  // 301차: 대비 높이기 덩이(prefers-contrast: more)가 경고 줄 번호 색만 올린다(a11yprefs301) — 같은 열쇠(.vlist-row.warn)의 글리프 ▲(11)가 강제 색에도 남음
  S(34, '.vlist-row.warn .ln', '남음', '대비 높이기 덩이의 경고 줄 번호 색 — 같은 열쇠의 글리프 ▲(11)', { media: '(prefers-contrast: more)' }),
  // 유입 ④-1: 「주소로 열기」 주소 칸의 받지 않는 주소 — 숫자 칸(30)과 같은 꼴(테두리 2px, 칸 밑 오류 글도 있음)
  { row: 35, sheet: 'shortcuts', media: '', sel: ".ud-input[aria-invalid='true']", verdict: '남음', what: '받지 않는 주소 — 테두리 2px(30과 같은 꼴) · 칸 밑 오류 글' },
  // 497차: 도구 막대 재생은 이름이 바뀌어 aria-pressed를 쓰지 않으므로(APG 토글 단추) 켬 모양을 class on으로 — 2와 같은 규칙(보통·강제 색)
  S(36, '.tbtn.on', '고침', '재생 중 도구 막대 재생 단추 — 2와 같은 덩이 → Highlight'),
  S(37, ".warn-item[aria-current='true']", '고침', '575차 견주기 목록의 지금 차이 — 바탕만 → Highlight(줄 번호 글도)'),
  S(38, ".btn[aria-disabled='true']", '남음', '588차 여러 짝을 만드는 동안 막은 버튼 — 불투명도(진행 글도 곁에)'),
  S(39, '.btn:disabled', '남음', '597차 차례를 바꿀 수 없는 물림의 「앞으로·뒤로」와 맞출 소재가 없는 맞춤 버튼 — 불투명도(1과 같은 꼴. 진짜 disabled라 강제 색에서는 브라우저가 GrayText로 그림)'),
];
/** 강제 색 덩이에서 상태 열쇠가 아닌 칸(표 C): 바탕만으로 그린 칸·색을 그대로 둘 칸 */
const EXTRA: Readonly<Record<string, string>> = {
  '.progress .bar': '읽는 중 진척 채움(aria-hidden, 단계 글에 %가 없음) — 바탕만',
  '.panel-grip::after': '좁은 화면 시트 크기 손잡이 막대(손잡이는 tabindex 0) — 바탕만',
  '.swatch': '공구 색 견본 — 3D 보기 공구 경로 색(캔버스 — 강제 색에도 그대로)과 잇는 뜻',
  '.cmp-key': '견주기 탭의 빠진 길·더해진 길 견본 — 3D 보기의 두 길 색(캔버스)과 잇는 뜻, 점선·실선으로도 갈림(575차). 590차: 더 깎은·덜 깎은 부피 줄의 견본(shape-key — 3D에 칠한 색과 같고 옆 글이 뜻을 말함)',
  '.aim-reticle': '3D 보기 위 바탕 없는 정밀 조준 십자선(흰 테두리 + 조준 색)',
  '.sec-handle': '3D 보기 위 바탕 없는 단면 손잡이',
};
const SYSTEM = new Set(['Canvas', 'CanvasText', 'Highlight', 'HighlightText', 'ButtonFace', 'ButtonText', 'LinkText', 'GrayText', 'Field', 'FieldText', 'Mark', 'MarkText']);

// ───────────────────────── 시험 ─────────────────────────

describe('259차 강제 색 모드(Windows 대비 테마) — 소스 글', () => {
  it('앱이 붙이는 상태 이름(classList·className 틀·알림 종류·aria 속성)은 모두 이름 표에 있다 — 새 상태는 판정과 함께', () => {
    expect(appClasses()).toEqual([...STATE_CLASS, ...OTHER_CLASS].sort());
    expect(appAria()).toEqual([...STATE_ARIA, ...OTHER_ARIA].sort());
    // 속성 꼴로 붙이는 aria 상태(el.ariaPressed = …)는 없다 — 위 셈 밖이 되지 않게
    expect(SRC.filter(([, t]) => /\.aria[A-Z][a-z]+ =/.test(t)).map(([p]) => p)).toEqual([]);
  });

  it('상태 선택자는 모두 표에 있고 표 줄은 모두 있다(39) — 속성은 모두 판정할 수 있다', () => {
    const got = STATE_RULES.map(where);
    const want = STATES.map(where);
    expect(got.filter((w) => !want.includes(w))).toEqual([]);
    expect(want.filter((w) => !got.includes(w))).toEqual([]);
    expect(STATES.map((s) => s.row)).toEqual(STATES.map((_, i) => i + 1));
    const unknown = STATE_RULES.flatMap((r) => r.d.filter(([k, v]) => kept(k, v) === null).map(([k]) => `${where(r)} ${k}`));
    expect(unknown).toEqual([]);
    const count = (v: Verdict): number => STATES.filter((s) => s.verdict === v).length;
    // 고침 열셋: 497차 36줄(.tbtn.on — 재생 켬 모양), 열넷: 575차 37줄(견주기 목록의 지금 차이). 남음 열아홉: 597차 39줄(꺼진 버튼)
    expect([count('고침'), count('남음'), count('다른 길'), count('색 그대로'), count('사이트 키트')]).toEqual([14, 19, 4, 1, 1]);
  });

  it('(가) 강제 색에도 남는 표시가 없는 상태는 강제 색 덩이가 덮는다 — 어긴 선택자 0', () => {
    const groups = new Map<string, Rule[]>();
    for (const r of STATE_RULES) groups.set(keyOf(r.sel)!, [...(groups.get(keyOf(r.sel)!) ?? []), r]);
    const bad: string[] = [];
    for (const [key, rs] of groups) {
      if (rs.some(keeps) || covered(key)) continue;
      for (const r of rs) {
        const s = STATES.find((x) => where(x) === where(r));
        if (s && (s.verdict === '다른 길' || s.verdict === '사이트 키트')) continue;
        bad.push(where(r));
      }
    }
    expect(bad).toEqual([]);
  });

  it('표 판정마다 근거: 고침은 남는 표시가 없고 덩이가 덮음, 남음은 같은 열쇠에 남는 속성, 다른 길은 그 글, 색 그대로는 덮는 칸, 사이트 키트는 언어 메뉴', () => {
    const out: string[] = [];
    for (const s of STATES) {
      const key = keyOf(s.sel)!;
      const group = STATE_RULES.filter((r) => keyOf(r.sel) === key);
      const r = STATE_RULES.find((x) => where(x) === where(s));
      if (!r) continue;
      if (s.verdict === '고침' && (group.some(keeps) || !FORCED_RULES.some((f) => keyOf(f.sel) === key))) out.push(`#${s.row} 고침: ${s.sel}`);
      if (s.verdict === '남음' && !group.some(keeps)) out.push(`#${s.row} 남음: ${s.sel}`);
      if (s.verdict === '다른 길' && (group.some(keeps) || !s.ev || !s.ev.re.test(read(s.ev.src)))) out.push(`#${s.row} 다른 길: ${s.sel}`);
      if (s.verdict === '색 그대로' && !covered(key)) out.push(`#${s.row} 색 그대로: ${s.sel}`);
      if (s.verdict === '사이트 키트' && !s.sel.startsWith('.language-')) out.push(`#${s.row} 사이트 키트: ${s.sel}`);
    }
    expect(out).toEqual([]);
  });

  it('(나) 초점은 바깥선 — 바깥선을 지우는 규칙은 셋(다시 두는 규칙·조작 칸 아님), 초점 규칙에 그림자면 강제 색 바깥선', () => {
    const base = RULES.find((r) => r.sheet === 'styles' && r.media === '' && r.sel === ':focus-visible');
    expect(val(base, 'outline')).toMatch(/^2px solid /);
    const off = RULES.filter((r) => r.d.some(([k, v]) => (k === 'outline' && /^(?:none|0)$/.test(v)) || (k === 'outline-style' && v === 'none') || (k === 'outline-width' && v === '0')));
    expect(off.map(where)).toEqual(['vlist .vlist', 'styles .menu button:hover', 'shortcuts .sc-box:focus']);
    // .vlist: 쓰는 목록은 코드 목록 하나 — .code-list:focus-visible(0,2,0)가 다시 둔다
    expect(SRC.flatMap(([, t]) => t.match(/new VirtualList\(/g) ?? []).length).toBe(1);
    expect(read('src/app/panel.ts')).toMatch(/new VirtualList\(\{\n[^}]*className: 'code-list',/);
    expect(val(RULES.find((r) => r.sel === '.code-list:focus-visible'), 'outline')).toMatch(/^2px solid /);
    // .menu button:hover: 같은 무게(0,2,1)의 .menu button:focus-visible가 뒤라 올린 채 초점이어도 바깥선
    const hover = RULES.find((r) => r.sel === '.menu button:hover')!;
    const focus = RULES.find((r) => r.sel === '.menu button:focus-visible')!;
    expect(val(focus, 'outline')).toMatch(/^2px solid /);
    expect(focus.at).toBeGreaterThan(hover.at);
    // .sc-box:focus: 창 몸통(tabindex −1 — 조작 칸 아님), 열면 닫기 버튼에 초점
    expect(read('src/app/shortcuts.ts')).toMatch(/class: 'sc-box', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id, tabindex: -1/);
    expect(read('src/app/shortcuts.ts')).toMatch(/\n\s*shut\.focus\(\);/);
    // 그림자로 그린 초점은 강제 색 덩이에 바깥선
    const shadow = RULES.filter((r) => r.sel.includes(':focus') && r.d.some(([k]) => k === 'box-shadow'));
    expect(shadow.filter((r) => !FORCED_RULES.some((f) => f.sel === r.sel && /\d/.test(val(f, 'outline') ?? ''))).map(where)).toEqual([]);
  });

  it('(다)(라) 공구 색 견본·캔버스 위 바탕 없는 십자선·단면 손잡이는 색 그대로, 바탕만으로 그린 채움·손잡이 막대는 시스템 색, 아이콘은 currentColor', () => {
    const f = (sel: string): Rule | undefined => FORCED_RULES.find((r) => r.sel === sel);
    for (const sel of ['.swatch', '.cmp-key', '.aim-reticle', '.sec-handle']) expect(val(f(sel), 'forced-color-adjust'), sel).toBe('none');
    for (const sel of ['.progress .bar', '.panel-grip::after']) {
      expect(SYSTEM.has(val(f(sel), 'background') ?? ''), sel).toBe(true);
      // 보통 규칙은 바탕만으로 그린다(테두리·글 없음)
      const r = RULES.filter((x) => x.sel === sel);
      expect(r.length, sel).toBeGreaterThan(0);
      expect(r.flatMap((x) => x.d.filter(([k, v]) => (/^(?:border|outline)/.test(k) && k !== 'border-radius') || (k === 'content' && kept(k, v)))), sel).toEqual([]);
    }
    // 견본은 공구 표 줄에 — 같은 줄에 공구 번호 글(1.4.1 — 색만이 아님). 302차: 번호 칸에 id(Z 최저 단추 이름이 가리킴)가 붙어 속성 상자는 비지 않을 수 있다
    // 312차(WCAG 1.1.1): 견본은 그림 역할과 그 색 값 이름(rgb — 바탕과 같은 값)을 갖는다(nontext312)
    expect(read('src/app/panel-info.ts')).toMatch(/const rgb = rgbCss\(t\.color[^\n]*\);[\s\S]*?h\('td', \{\}, h\('span', \{ class: 'swatch', role: 'img', 'aria-label': rgb, style: `background:\$\{rgb\}` \}\)\),\n\s*h\('td', \{[^\n]*\}, label\),/);
    // 632차: sim.ts 하나 = 길에 칠한 색의 눈금(3D와 같은 색, 값은 옆의 글)
    // src 인라인 고정 색은 견본(공구 색 바탕·575차 견주기 두 길의 선)·십자선 흰 테두리 둘뿐 — 새 고정 색 덧그림은 이 셈에서 실패
    const fixed = SRC.flatMap(([p, t]) => [...t.matchAll(/(?:stroke|fill)="#[0-9a-fA-F]{3,8}"|style: `[^`]*(?:background|color)|\.style\.(?:background|color|borderColor|fill|stroke)(?![\w-])/g)].map(() => p));
    expect(fixed).toEqual(['src/app/aim.ts', 'src/app/aim.ts', 'src/app/compare-ui.ts', 'src/app/panel-info.ts', 'src/app/shape-ui.ts', 'src/app/sim.ts']);
    // 아이콘은 글 색을 따름
    const icons = read('src/app/icons.ts');
    expect(icons.match(/<svg /g)).toHaveLength(1);
    expect(icons).toMatch(/<svg [^>]*fill="none" stroke="currentColor"/);
    expect(icons).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(read('src/app/measure-track.ts')).toMatch(/<svg [^>]*stroke="currentColor"/);
  });

  it('강제 색 덩이는 styles.css 끝 하나·시스템 색만 — 표 밖 칸 없음, vlist.css보다 뒤에 가져옴', () => {
    expect((Object.keys(SHEETS) as Sheet[]).map((s) => (bare(s).match(/forced-colors/g) ?? []).length)).toEqual([0, 1, 0]);
    const css = bare('styles');
    expect(css.slice(css.indexOf(`@media ${FORCED}`))).toMatch(/^@media \(forced-colors: active\) \{(?:[^{}]*\{[^{}]*\})*[^{}]*\}\s*$/);
    expect(read('src/app/main.ts')).toMatch(/import '\.\.\/view\/vlist\.css';\nimport '\.\/styles\.css';/);
    const bad: string[] = [];
    for (const r of FORCED_RULES) {
      if (r.sheet !== 'styles') bad.push(`자리 ${where(r)}`);
      const key = keyOf(r.sel);
      const fixedKey = key !== null && STATES.some((s) => s.verdict === '고침' && keyOf(s.sel) === key);
      if (!fixedKey && !(r.sel in EXTRA)) bad.push(`표 밖 ${r.sel}`);
      for (const [k, v] of r.d) {
        if (!['background', 'color', 'outline', 'outline-offset', 'text-decoration', 'border-block', 'forced-color-adjust'].includes(k)) bad.push(`속성 ${r.sel} ${k}`);
        if (/var\(|#|rgb|color-mix|transparent/.test(v)) bad.push(`값 ${r.sel} ${k}: ${v}`);
        if ((k === 'background' || k === 'color') && !SYSTEM.has(v)) bad.push(`시스템 색 아님 ${r.sel} ${k}: ${v}`);
      }
    }
    expect(bad).toEqual([]);
    // 고친 열쇠마다 덩이 규칙이 하나 넘게(열한 열쇠 — #12·13은 한 열쇠)
    const fixedKeys = new Set(STATES.filter((s) => s.verdict === '고침').map((s) => keyOf(s.sel)!));
    // 열두 열쇠: 497차 .tbtn.on(재생 켬 모양 — 새 열쇠), 열셋: 575차 .warn-item[aria-current]
    expect(fixedKeys.size).toBe(13);
    expect([...fixedKeys].filter((k) => !FORCED_RULES.some((f) => keyOf(f.sel) === k))).toEqual([]);
  });
});
