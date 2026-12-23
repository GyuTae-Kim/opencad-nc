// @vitest-environment jsdom
/**
 * 284차(브라우저 글꼴 크기 설정): 눈이 어두운 사용자는 크롬 「글꼴 맞춤 설정 → 최소 글꼴 크기」·파이어폭스 「최소 글꼴 크기」를 16·20·24px로 정하거나
 * 기본 글꼴 크기를 키운다(크롬 「매우 크게」 = 24px). 최소 글꼴 크기는 px로 적은 글도 그보다 작으면 그 크기로 키우고(배치 — px 칸 크기는 그대로),
 * 기본 글꼴 크기는 rem·em·%로 적은 글만 키운다. jsdom은 배치를 하지 않아 세 CSS 파일 규칙 글을 읽어 셈한다(225차 text-spacing225 꼴 — 규칙 읽기 그대로).
 * - 고정 px 높이(height)·px 줄 높이를 가진 규칙은 모두 표(TABLE — .runtime/r284/progress.md 표의 T 번호)나 글 없는 칸(NO_TEXT)에 있어야 한다(새 칸은 판정과 함께 더해야 통과).
 * - 글 칸: 최소 글꼴 16·20·24px의 줄 높이(글 크기 × 줄 높이 수 — 정하지 않았으면 이어받은 body 1.45 등, px 줄 높이는 글이 그 밖으로 나가므로 max(px, 1.2 × 글))가
 *   고정 칸 안 높이에 들거나, 칸이 글에 맞춰 는다(min-height). 284차 고침: 넘침을 숨긴 글 칸(한 줄·입력 칸·고르기·overflow hidden 조상) 13규칙의 height → min-height(같은 값),
 *   상태 막대 경고의 px 줄 높이 → 수 — 기본 설정(최소 글꼴 없음)에서는 줄이 칸 안에 들어 칸 크기·자리가 그대로(base 셈).
 * - 코드 목록(가상 목록 — 줄은 줄 번호 × 줄 높이 자리, overflow hidden): 줄 높이 = 입력 방식의 값(마우스 18·손가락 24)과 처음 보일 때 잰 글 줄 높이 가운데 큰 것(vlist.ts).
 * - (다) 기본 글꼴 크기: 앱 글은 px뿐(rem 0)이라 따르지 않는다 — 1.4.4는 브라우저 확대(268차)로 지키므로 어김 아님, px → rem 바꿈은 사용자 결정 거리.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { VirtualList } from '../../src/view/vlist';

const ROOT = resolve(__dirname, '../..');
const cache = new Map<string, string>();
const read = (p: string): string => {
  let t = cache.get(p);
  if (t === undefined) cache.set(p, (t = readFileSync(join(ROOT, p), 'utf8')));
  return t;
};
// main.ts가 vlist.css → styles.css 차례로 가져오고, shortcuts.css는 단축키 창 조각과 함께 붙는다
const SHEETS = { vlist: 'src/view/vlist.css', styles: 'src/app/styles.css', shortcuts: 'src/app/shortcuts.css' } as const;
type Sheet = keyof typeof SHEETS;

// ───────────────────────── CSS 규칙 읽기(225차 꼴) ─────────────────────────

interface Rule {
  readonly sheet: Sheet;
  readonly media: string;
  readonly sel: string;
  readonly d: readonly (readonly [string, string])[];
}
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
function rulesOf(sheet: Sheet): Rule[] {
  const css = read(SHEETS[sheet]).replace(/\/\*[\s\S]*?\*\/|@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  if (/@(?!media\b)[a-z-]+/.test(css)) throw new Error(`${sheet}: 모르는 @규칙`);
  const out: Rule[] = [];
  const add = (media: string, sel: string, body: string): void => {
    const d = body
      .split(';')
      .map((x) => x.trim())
      .filter((x) => x.includes(':'))
      .map((x): [string, string] => {
        const i = x.indexOf(':');
        return [x.slice(0, i).trim().toLowerCase(), x.slice(i + 1).trim().replace(/\s*!important$/, '')];
      });
    out.push({ sheet, media: norm(media), sel: norm(sel).replace(/\s*,\s*/g, ', '), d });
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
const RULES: readonly Rule[] = (Object.keys(SHEETS) as Sheet[]).flatMap(rulesOf);
const rulesAt = (sheet: Sheet, media: string, sel: string): Rule[] => RULES.filter((r) => r.sheet === sheet && r.media === media && r.sel === sel);
const declOf = (rs: readonly Rule[]): Map<string, string> => new Map(rs.flatMap((r) => r.d));
const where = (e: { sheet: Sheet; media?: string; sel: string }): string => `${e.sheet}${e.media ? ` ${e.media}` : ''} ${e.sel}`;

// ───────────────────────── 감사 표 ─────────────────────────

const COARSE = '(pointer: coarse)';
const NARROW = '(max-width: 759.98px)';
const PHONE_TITLE = '(max-width: 767px)';
/** 셈하는 최소 글꼴 크기(px) */
const MINS = [16, 20, 24] as const;

/** 글 = 고정 높이 글 칸(최소 글꼴에서도 들거나 늚) · 넘쳐 보임 = 글이 칸 밖으로 보이지만 잘리지 않고 누를 자리·아이콘을 건드리지 않음(둔 까닭 why) */
type Kind = '글' | '넘쳐 보임';
interface Entry {
  readonly n: string;
  readonly sheet: Sheet;
  readonly media?: string;
  readonly sel: string;
  readonly text: string;
  readonly kind: Kind;
  /** 글 크기(px) — 규칙(또는 fsSel 규칙)이 px 글 크기를 정하면 같아야 한다 */
  readonly fs: number;
  readonly fsSel?: string;
  /** 규칙이 줄 높이를 정하지 않을 때 이어받는 수(기본 body 1.45) */
  readonly L?: number;
  /** 높이·여백·테두리를 받는 바탕 규칙(맨 바깥 — 먼저 겹침) */
  readonly also?: readonly string[];
  /** 글: 기본 설정(최소 글꼴 없음)의 칸 높이 — 283차까지의 고정 height(바꾼 뒤에도 생김새 그대로) */
  readonly base?: number;
  readonly why?: string;
}
const TABLE: readonly Entry[] = [
  { n: 'T1', sheet: 'styles', sel: '.titlebar', text: '제목 막대(앱 이름·문서 이름 — 말줄임은 아이 칸)', kind: '글', fs: 15, fsSel: '.brand', base: 44 },
  { n: 'T1', sheet: 'styles', media: PHONE_TITLE, sel: '.titlebar', text: '제목 막대(휴대폰)', kind: '글', fs: 15, fsSel: '.brand', base: 44 },
  { n: 'T2', sheet: 'styles', sel: '.tbtn', text: '제목·도구 막대 버튼(한 줄)', kind: '글', fs: 13, base: 32 },
  { n: 'T3', sheet: 'styles', media: COARSE, sel: '.tbtn', text: '제목·도구 막대 버튼(손가락)', kind: '글', fs: 13, base: 38 },
  { n: 'T3', sheet: 'styles', sel: '.tbtn.big', text: '시작 화면 큰 버튼', kind: '글', fs: 14, also: ['.tbtn'], base: 40 },
  { n: 'T3', sheet: 'styles', media: COARSE, sel: '.tbtn.recent-clear', text: '최근 문서 모두 지우기(손가락)', kind: '글', fs: 13, also: ['.tbtn'], base: 44 },
  { n: 'T4', sheet: 'styles', sel: '.mb-btn', text: '측정·재생·따라가기 버튼(한 줄)', kind: '글', fs: 13, base: 38 },
  { n: 'T5', sheet: 'styles', sel: '.notice .mb-btn', text: '판단 띠 버튼(줄 높이 1.35 — .notice)', kind: '글', fs: 13, L: 1.35, also: ['.mb-btn'], base: 32 },
  { n: 'T6', sheet: 'styles', sel: '.code-search input', text: '코드 찾기 칸(입력 칸)', kind: '글', fs: 12.5, base: 28 },
  { n: 'T6', sheet: 'styles', media: COARSE, sel: '.code-search input', text: '코드 찾기 칸(손가락)', kind: '글', fs: 16, base: 38 },
  { n: 'T7', sheet: 'styles', sel: '.statusbar', text: '상태 막대(overflow hidden·한 줄 — content-box)', kind: '글', fs: 12, base: 25 },
  { n: 'T8', sheet: 'styles', sel: '.st-warn', text: '상태 막대 경고(숨긴 조상 T7)', kind: '글', fs: 12, base: 20 },
  { n: 'T9', sheet: 'styles', sel: '.panel-tab', text: '패널 탭(한 줄)', kind: '글', fs: 13, base: 36 },
  { n: 'T10', sheet: 'styles', sel: '.btn.small', text: '작은 버튼(한 줄)', kind: '글', fs: 13, base: 28 },
  { n: 'T11', sheet: 'styles', sel: '.select', text: '고르기', kind: '글', fs: 13, base: 28 },
  { n: 'T11', sheet: 'styles', sel: '.select.small', text: '재생 속도·공구 종류 고르기', kind: '글', fs: 13, also: ['.select'], base: 28 },
  { n: 'T12', sheet: 'styles', media: COARSE, sel: '.btn.small, .select, .select.small', text: '작은 버튼·고르기(손가락)', kind: '글', fs: 13, also: ['.btn.small'], base: 34 },
  { n: 'T13', sheet: 'styles', sel: '.seg', text: '단면 축(숨긴 조상 .seg-row)', kind: '글', fs: 13, base: 30 },
  { n: 'T13', sheet: 'styles', media: COARSE, sel: '.seg', text: '단면 축(손가락)', kind: '글', fs: 13, base: 38 },
  { n: 'T14', sheet: 'styles', sel: '.num-input', text: '숫자 칸(입력 칸)', kind: '글', fs: 13, base: 28 },
  { n: 'T14', sheet: 'styles', sel: ".num-input[aria-invalid='true']", text: '받지 않는 값 숫자 칸(테두리 2px)', kind: '글', fs: 13, also: ['.num-input'], base: 28 },
  { n: 'T15', sheet: 'styles', media: COARSE, sel: '.num-input', text: '숫자 칸(손가락 16px)', kind: '글', fs: 16, base: 36 },
  { n: 'T20', sheet: 'styles', sel: '.toast-x', text: '알림 ✕(기호 18px, 줄 높이 1)', kind: '글', fs: 18, base: 26 },
  {
    n: 'T17',
    sheet: 'styles',
    sel: '.mb-badge',
    text: '끌어온 점 수 배지',
    kind: '넘쳐 보임',
    fs: 11,
    why: '절대 자리·누르기 받지 않음(누를 자리·아이콘 자리 그대로) · 수는 단추 이름·풍선 글에도(118차 — aria-hidden) · 키우면 38px 단추 아이콘을 더 덮음',
  },
  { n: 'T18', sheet: 'styles', sel: 'kbd', text: '키 글(메뉴·단축키 창)', kind: '넘쳐 보임', fs: 11, why: '인라인 — 테두리 칸은 글 크기로 늚, 줄은 부모 줄 높이(1.45 × 글)가 받음' },
  { n: 'T19', sheet: 'styles', sel: '.chip', text: '정보 탭 묶음 수', kind: '넘쳐 보임', fs: 11, why: '높이 없는 인라인 블록 — 누르지 않음, 부모 줄 높이가 받음(225차 「높이 없음」)' },
];
/** 고정 px 높이지만 글이 없는 칸(아이콘·선·막대·손잡이·화면 읽기 전용) */
const NO_TEXT: readonly string[] = [
  'styles .tbtn .caret svg',
  'styles .icon-btn',
  'styles .tb-sep',
  "styles .menu button[aria-checked='true']::before",
  'styles .menu-sep',
  'styles .aim-reticle',
  'styles .mb-btn svg',
  'styles .code-search .find-icon svg',
  'styles .btn.icon-only svg',
  'styles .dz-icon',
  'styles .dz-icon svg',
  'styles .progress',
  'styles .btn.small svg',
  'styles .swatch',
  'styles .shape-key',
  'styles .toggle',
  'styles .toggle svg',
  `styles ${COARSE} .toggle`,
  `styles ${NARROW} .panel-grip`,
  `styles ${NARROW} .panel-grip::after`,
  'styles .language-trigger',
  `styles ${PHONE_TITLE} .language-trigger`,
  'shortcuts .sc-live',
  // 309차: 건너뛰기 링크의 초점 없는 꼴(1화소로 감춤 — 초점이 가면 빠지고 바탕 규칙 .skip-link는 min-height라 글에 맞춰 늚)
  'styles .skip-link:not(:focus)',
];

// ───────────────────────── 셈 ─────────────────────────

const toks = (v: string): string[] => v.trim().split(/\s+(?![^()]*\))/);
const len = (v: string | undefined): number => {
  const m = /^(-?[\d.]+)px$/.exec((v ?? '').trim());
  return m ? +m[1]! : 0;
};
const bw = (v: string): number => (/^(none|0)(\s|$)/.test(v.trim()) ? 0 : +(/(-?[\d.]+)px/.exec(v)?.[1] ?? 3));
const pxHeight = (v: string | undefined): boolean => /^[\d.]+px$/.test((v ?? '').trim()) && len(v) > 0;
/** 줄 높이 선언(line-height, 없으면 font 줄임 값의 「/ 줄 높이」) */
const lhOf = (m: ReadonlyMap<string, string>): string | undefined => m.get('line-height') ?? /\/\s*([\d.]+(?:px)?)/.exec(m.get('font') ?? '')?.[1];
const fontPx = (m: ReadonlyMap<string, string>): number | null => {
  const fs = m.get('font-size');
  if (fs && /px$/.test(fs)) return parseFloat(fs);
  const x = /([\d.]+)px/.exec(m.get('font') ?? '');
  return x ? +x[1]! : null;
};
/** 칸 높이: 고정(height px)인지, 높이(고정 또는 min-height)와 칸 안 높이·위아래 여백 + 테두리(border-box) */
function vbox(m: ReadonlyMap<string, string>): { fixed: boolean; h: number; inner: number; extra: number } {
  const fixed = pxHeight(m.get('height'));
  const h = fixed ? len(m.get('height')) : len(m.get('min-height'));
  let pt = 0;
  let pb = 0;
  const p = m.get('padding');
  if (p !== undefined) [pt, pb] = ((t) => [len(t[0]), len(t[2] ?? t[0])])(toks(p));
  const pk = m.get('padding-block');
  if (pk !== undefined) [pt, pb] = ((t) => [len(t[0]), len(t[1] ?? t[0])])(toks(pk));
  if (m.has('padding-top')) pt = len(m.get('padding-top'));
  if (m.has('padding-bottom')) pb = len(m.get('padding-bottom'));
  let bt = 0;
  let bb = 0;
  const b = m.get('border');
  if (b !== undefined) bt = bb = bw(b);
  const bwd = m.get('border-width');
  if (bwd !== undefined) [bt, bb] = ((t) => [len(t[0]), len(t[2] ?? t[0])])(toks(bwd));
  if (m.has('border-top')) bt = bw(m.get('border-top')!);
  if (m.has('border-bottom')) bb = bw(m.get('border-bottom')!);
  const extra = m.get('box-sizing') === 'content-box' ? 0 : pt + pb + bt + bb;
  return { fixed, h, inner: h - extra, extra };
}
/** 최소 글꼴 M(0 = 기본 설정)에서 그 칸 글 줄의 높이 */
function lineAt(e: Entry, m: ReadonlyMap<string, string>, M: number): number {
  const f = Math.max(e.fs, M);
  const lh = lhOf(m);
  if (lh && /px$/.test(lh)) return Math.max(parseFloat(lh), 1.2 * f);
  return f * (lh && /^[\d.]+$/.test(lh) ? +lh : (e.L ?? 1.45));
}
const merged = (e: Entry): Map<string, string> =>
  declOf([...(e.also ?? []).flatMap((s) => rulesAt(e.sheet, '', s)), ...(e.media ? rulesAt(e.sheet, '', e.sel) : []), ...rulesAt(e.sheet, e.media ?? '', e.sel)]);
const r2 = (v: number): number => Math.round(v * 100) / 100;

describe('284차 브라우저 글꼴 크기 설정(최소 글꼴 크기·기본 글꼴 크기) 감사', () => {
  it('고정 px 높이·px 줄 높이 규칙은 모두 표(글·넘쳐 보임)나 글 없는 칸에 있고, 표·글 없는 칸 줄의 규칙은 모두 CSS에 있다', () => {
    const keys = new Set([...TABLE.map(where), ...NO_TEXT]);
    const watched = RULES.filter((r) => pxHeight(r.d.find(([k]) => k === 'height')?.[1]) || r.d.some(([k, v]) => (k === 'line-height' && /px$/.test(v)) || (k === 'font' && /\/\s*[\d.]+px/.test(v))));
    const outside = [...new Set(watched.map((r) => where({ sheet: r.sheet, media: r.media || undefined, sel: r.sel })))].filter((k) => !keys.has(k));
    const stale = [...TABLE.filter((e) => !rulesAt(e.sheet, e.media ?? '', e.sel).length).map(where), ...NO_TEXT.filter((k) => !RULES.some((r) => where({ sheet: r.sheet, media: r.media || undefined, sel: r.sel }) === k))];
    expect({ outside, stale }).toEqual({ outside: [], stale: [] });
  });

  it('(가) 글 칸은 최소 글꼴 16·20·24px의 줄이 고정 칸 안에 들거나 칸이 글에 맞춰 늘고(min-height), 기본 설정에서는 칸 높이가 283차와 같다', () => {
    const bad: string[] = [];
    const grown: string[] = [];
    for (const e of TABLE.filter((x) => x.kind === '글')) {
      const m = merged(e);
      const fs = fontPx(e.fsSel ? declOf(rulesAt(e.sheet, '', e.fsSel)) : m);
      if (fs !== null && fs !== e.fs) bad.push(`${e.n} ${where(e)}: 글 크기 ${fs} ≠ 표 ${e.fs}`);
      const { fixed, h, inner, extra } = vbox(m);
      if (!(h > 0)) bad.push(`${e.n} ${where(e)}: 높이도 min-height도 없음 — 표가 낡음`);
      for (const M of MINS) {
        const need = lineAt(e, m, M);
        if (fixed && inner < need - 1e-9) {
          bad.push(`${e.n} ${where(e)}: 최소 글꼴 ${M}px — 고정 칸 안 ${inner} < 줄 ${r2(need)}`);
          break;
        }
      }
      // 기본 설정(최소 글꼴 없음): 고정이면 그 높이, min-height면 max(min-height, 줄 + 여백·테두리) — 283차 고정 높이와 같아야 한다
      const normal = fixed ? h : Math.max(h, lineAt(e, m, 0) + extra);
      if (r2(normal) !== e.base) bad.push(`${e.n} ${where(e)}: 기본 설정 칸 높이 ${r2(normal)} ≠ ${e.base}(생김새가 바뀜)`);
      if (!fixed) grown.push(`${e.n}:${e.base}→${r2(Math.max(h, lineAt(e, m, 24) + extra))}`);
    }
    console.info(`284차 최소 글꼴 24px에서 늘어나는 칸(기본 → 24px): ${grown.join(' ') || '없음'}`);
    expect(bad).toEqual([]);
  });

  it('(마) 넘쳐 보이는 칸(배지·키 글·묶음 수)은 둔 까닭이 지금 규칙과 맞고, (다) 기본 글꼴 크기로 커지는 글(rem·em·%)은 px 부모의 0.75em 하나뿐', () => {
    const bad: string[] = [];
    for (const e of TABLE.filter((x) => x.kind === '넘쳐 보임')) {
      const m = merged(e);
      const fs = fontPx(m);
      if (fs !== e.fs) bad.push(`${e.n} ${where(e)}: 글 크기 ${fs} ≠ 표 ${e.fs}`);
      if (!e.why) bad.push(`${e.n} ${where(e)}: 까닭 없음`);
      if (e.sel === '.mb-badge') {
        if (m.get('position') !== 'absolute' || m.get('pointer-events') !== 'none') bad.push(`${e.n}: 배지가 절대 자리·누르기 없음이 아님`);
        if (!read('src/app/measure-track.ts').includes("h('span', { class: 'mb-badge', 'aria-hidden': 'true'")) bad.push(`${e.n}: 배지가 화면 읽기에서 숨지 않음 — 수를 이름에 두는 다른 길 확인`);
      } else if (m.has('height') || m.has('max-height')) bad.push(`${e.n} ${where(e)}: 높이가 생김 — 글 칸으로 셈`);
    }
    // 브라우저 기본 글꼴 크기는 rem·em·%로 적은 글만 키운다 — 새로 생기면 그 칸이 커질 때 잘리는지 (가) 표로 셈해야 한다
    const rel = RULES.flatMap((r) =>
      r.d.filter(([k, v]) => (k === 'font-size' || k === 'font') && /^[\d.]+(rem|em|%)(\s|\/|$)/.test(v)).map(([k, v]) => `${where({ sheet: r.sheet, media: r.media || undefined, sel: r.sel })} { ${k}: ${v} }`),
    );
    expect(rel).toEqual(['styles .vlist-row.warn .ln::before { font-size: 0.75em }']);
    const px = RULES.reduce((a, r) => a + r.d.filter(([k, v]) => (k === 'font-size' || k === 'font') && /^[\d.]+px/.test(v)).length, 0);
    console.info(`284차 (다): px 글 크기 ${px}줄 · rem·em·% ${rel.length}줄 — 기본 글꼴 크기 설정을 따르지 않음(사용자 결정 거리)`);
    expect(bad).toEqual([]);
  });

  describe('(나) 코드 목록 줄 높이: 입력 방식의 값과 처음 보일 때 잰 글 줄 높이 가운데 큰 것', () => {
    const realRect = Element.prototype.getBoundingClientRect;
    /** 지금 흉내 내는 글 줄 높이(px) — 브라우저에서 인라인 높이가 없는 줄 마디는 글 줄만큼 높다 */
    let line = 17.4;
    beforeAll(() => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe(): void {}
          unobserve(): void {}
          disconnect(): void {}
        },
      );
      Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
        const el = this as HTMLElement;
        const h = el.classList.contains('vlist-row') ? (el.style.height ? parseFloat(el.style.height) : line) : 0;
        return { x: 0, y: 0, left: 0, top: 0, width: 0, height: h, right: 0, bottom: h, toJSON: () => ({}) } as DOMRect;
      };
    });
    afterEach(() => {
      document.body.replaceChildren();
    });
    afterAll(() => {
      Element.prototype.getBoundingClientRect = realRect;
      vi.unstubAllGlobals();
    });

    it('기본 글꼴(12px × 1.45 = 17.4)은 18·24 그대로, 최소 글꼴 16·20·24px(23.2·29·34.8)이면 줄 높이가 글 줄만큼 — 입력 방식이 바뀌어도', () => {
      // 정적: 줄 높이의 바탕은 panel.ts의 입력 방식 값, 코드 줄 글은 12px에 body 줄 높이 1.45를 이어받아 기본 설정에서 18에 든다
      expect([read('src/app/panel.ts').includes('rowHeight: coarse ? 24 : 18,'), read('src/app/panel.ts').includes('this.code?.setRowHeight(this.host.touch ? 24 : 18);')]).toEqual([true, true]);
      const vfs = len(declOf(rulesAt('vlist', '', '.vlist')).get('font-size'));
      expect([vfs, /font: 13px\/1\.45 /.test(read('src/app/styles.css')), r2(vfs * 1.45) <= 18]).toEqual([12, true, true]);
      const bad: string[] = [];
      const N = 5000;
      for (const [lbl, l] of [
        ['기본', 17.4],
        ['최소 16', 23.2],
        ['최소 20', 29],
        ['최소 24', 34.8],
      ] as const) {
        for (const base of [18, 24]) {
          line = l;
          const list = new VirtualList({ rowHeight: base, render: (i, el) => void (el.textContent = `N${i * 10}`) });
          document.body.append(list.el);
          Object.defineProperty(list.el, 'clientHeight', { configurable: true, get: () => 300 });
          const look = (step: string, want: number): void => {
            const rows = [...list.el.querySelectorAll<HTMLElement>('.vlist-rows > *')];
            const hs = [...new Set(rows.map((r) => r.style.height))].join('/');
            const inner = list.el.querySelector<HTMLElement>('.vlist-inner')!.style.height;
            if (hs !== `${want}px` || inner !== `${N * want}px`) bad.push(`${lbl} · ${step}: 줄 ${hs} · 내용 ${inner}(바람 ${want}px · ${N * want}px)`);
            if (!rows.length || rows.some((r) => r.dataset.row === undefined)) bad.push(`${lbl} · ${step}: 줄 ${rows.length}개 · 잰 마디가 남음`);
          };
          list.setCount(N);
          look(`처음 ${base}`, Math.max(base, Math.ceil(l)));
          // 입력 방식이 바뀌면(손가락 ↔ 마우스 — panel.ts onPointer) 그 값과 잰 줄 가운데 큰 것
          const other = base === 18 ? 24 : 18;
          list.setRowHeight(other);
          look(`${base} → ${other}`, Math.max(other, Math.ceil(l)));
          list.el.remove();
        }
      }
      expect(bad).toEqual([]);
    });
  });
});
