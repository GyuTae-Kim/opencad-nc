/**
 * 319차 (A) 긴 글 읽기 꼴 감사(WCAG 1.4.8 시각적 표현 — AAA라 어김이 아닌 판단 거리; 한쪽으로 크게 벗어난 것만 그 칸만 고침):
 * 앱이 보여 주는 글 덩이(시작 화면 소개·안내, 해석 판단 띠, 알림 상자, 패널 도움 글·경고 목록, 단축키 창 안내)의 줄 길이·줄 간격·문단 간격·맞춤·확대 꼴을
 * 소스 CSS 글로 셈한다 — 앱을 띄우지 않는 정적 셈(text-spacing225의 규칙 읽기 꼴). 감사 표 TABLE은 .runtime/r319/readable-table.md(커밋 밖)와 같은 번호.
 * - 줄 길이 어림: 넓은 화면(1920 CSS px, 패널 380 → 3D 보기 1540)에서 그 칸 최대 폭 ÷ 글자 크기 = em(한글·한자·가나 1em, 라틴 약 0.5em —
 *   40em = CJK 40자 = 라틴 80자, 1.4.8 기준). 60em(기준의 1.5배)을 넘으면 「크게 벗어남」 — 그 칸만 max-width 40em으로 고쳤다
 *   (판단 띠 글: 칸 96em · 독일어 163자 한 줄, 시작 화면 단축키 줄: 63em 두 줄). 칸 폭이 60em을 넘어도 글이 정해져 짧은 칸은 다섯 언어 가장 긴 글로 센다(최근 문서 안내).
 *   알림 상자는 모든 화면에 뜨는 칸이라 폭을 바꾸면 여러 화면 꼴이 바뀌어 결정 거리(표에만).
 * - 줄 간격: 글 덩이에 line-height 1.3 밑 0(1.5 밑은 판단 거리 — 앱 기본 body 1.45·판단 띠 1.35, 바꾸면 앱 전체 꼴이라 결정 거리).
 *   문단 간격은 값만 고정(리드 기준 「틈 ≥ 줄 간격 × 1.5」에 닿는 덩이 0 — 결정 거리). 맞춤: text-align justify 0. 확대(200%): 글 덩이에 nowrap·pre 0.
 * (B) 299차 「직전 main 배포 실패」 경고가 작업 시간 제한으로 끊긴 배포(실행 결론 cancelled — 318차 실측 44493385497)도 센다: 마지막 끝난 배포가 cancelled일 때만
 *   gh run view 한 번 더로 build·test 조각·deploy 작업이 그 작업 제한(deploy.yml)에 30초 안으로 닿았는지 본다 — 그룹 취소(잇단 병합)·baseline-reports는 그대로 조용.
 *   단계 셸을 가짜 gh(받은 --jq를 진짜 jq로 거침)로 돌린다 — GITHUB_STEP_SUMMARY는 이 파일이 만든 임시 폴더 안 파일(ci-guard 26번, 파일 끝에 지움).
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const cache = new Map<string, string>();
const read = (p: string): string => {
  let t = cache.get(p);
  if (t === undefined) cache.set(p, (t = readFileSync(join(ROOT, p), 'utf8')));
  return t;
};

// ───────────────────────── (A) CSS 규칙 읽기(text-spacing225 꼴) ─────────────────────────
const SHEETS = { vlist: 'src/view/vlist.css', styles: 'src/app/styles.css', shortcuts: 'src/app/shortcuts.css' } as const;
type Sheet = keyof typeof SHEETS;
interface Rule {
  readonly sheet: Sheet;
  readonly media: string;
  readonly sel: string;
  readonly d: readonly (readonly [string, string])[];
}
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
function rulesOf(sheet: Sheet): Rule[] {
  const css = read(SHEETS[sheet]).replace(/\/\*[\s\S]*?\*\//g, '');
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
/** 맨 바깥(넓은 화면) 같은 선택자 규칙의 선언 — 뒤가 이김 */
const decl = (sheet: Sheet, sel: string): Map<string, string> => new Map(RULES.filter((r) => r.sheet === sheet && r.media === '' && r.sel === sel).flatMap((r) => r.d));

const SCREEN = 1920;
const REM = 16;
/** 길이 값(px·em·calc(100% − px)·calc(100vw − px)·min(rem, 100%)·var(--x, px)) — 모르면 NaN */
function len(v: string | undefined, base: number, fs: number): number {
  if (!v) return NaN;
  let m: RegExpExecArray | null;
  if ((m = /^([\d.]+)px$/.exec(v))) return Number(m[1]);
  if ((m = /^([\d.]+)em$/.exec(v))) return Number(m[1]) * fs;
  if ((m = /^calc\(100% - ([\d.]+)px\)$/.exec(v))) return base - Number(m[1]);
  if ((m = /^calc\((?:100vw|var\(--toast-w, 100vw\)) - ([\d.]+)px\)$/.exec(v))) return SCREEN - Number(m[1]);
  if ((m = /^min\(([\d.]+)rem, 100%\)$/.exec(v))) return Math.min(Number(m[1]) * REM, base);
  if ((m = /^var\(--[\w-]+, ([\d.]+)px\)$/.exec(v))) return Number(m[1]);
  return NaN;
}
const fsOwn = (m: ReadonlyMap<string, string>): number | undefined => {
  const v = m.get('font-size') ?? /^([\d.]+px)\b/.exec(m.get('font') ?? '')?.[1];
  return v && /^[\d.]+px$/.test(v) ? parseFloat(v) : undefined;
};
const lhOwn = (m: ReadonlyMap<string, string>): number | undefined => {
  const v = m.get('line-height') ?? /\/\s*([\d.]+)\s/.exec(m.get('font') ?? '')?.[1];
  return v && /^[\d.]+$/.test(v) ? Number(v) : undefined;
};
const BODY = decl('styles', 'body');
const BODY_FS = fsOwn(BODY) ?? NaN;
const BODY_LH = lhOwn(BODY) ?? NaN;
const PANEL = len(decl('styles', '.panel').get('width'), SCREEN, BODY_FS);
const VIEW = SCREEN - PANEL;

/** 글 폭(em): 한글·한자·가나·전각 1em, 그 밖(라틴·숫자·기호·빈칸) 0.5em — 리드 어림 */
const CJK = /[ᄀ-ᇿ⺀-鿿가-힯豈-﫿＀-￯]/;
const emOf = (s: string): number => [...s].reduce((a, c) => a + (CJK.test(c) ? 1 : 0.5), 0);
const LOCALES = ['en', 'de', 'ja', 'zh-CN'].map((l) => JSON.parse(read(`site/locales/${l}.json`)) as Record<string, string>);
/** 정해진 글(한 칸에 이어 보이는 사전 열쇠들)의 다섯 언어 가장 긴 폭(em) */
const longest = (keys: readonly string[]): number => Math.max(emOf(keys.join(' ')), ...LOCALES.map((t) => emOf(keys.map((k) => t[k] ?? k).join(' '))));
const r1 = (x: number): number => Math.round(x * 10) / 10;

// ───────────────────────── 감사 표 ─────────────────────────
/** 고침 = 60em 넘어 그 칸만 max-width 40em · 둠 = 40~60em(판단 거리) · 지킴 = 40em 안 · 결정 거리 = 크게 넘지만 고치면 여러 화면 꼴 */
type Verdict = '고침' | '둠' | '지킴' | '결정 거리';
interface Box {
  readonly sel: string;
  readonly prop: string;
  readonly sheet?: Sheet;
  /** 100%의 바탕 폭(없으면 3D 보기 폭) */
  readonly base?: number;
}
interface Row {
  readonly n: number;
  readonly what: string;
  readonly sheet?: Sheet;
  readonly sel: string;
  /** 글자 크기(px) — 규칙·fsFrom·body 차례로 읽은 값과 같아야 */
  readonly fs: number;
  readonly fsFrom?: string;
  /** 줄 간격 — 규칙·lhFrom·body */
  readonly lh: number;
  readonly lhFrom?: string;
  /** 문단 간격 — 규칙의 margin 선언들(없으면 빈 글) */
  readonly margin: string;
  /** 넓은 화면 칸 폭: 담는 칸의 폭 값과 거기서 뺄 여백·테두리·옆 칸(px — why에 근거) */
  readonly box: Box;
  readonly minus: number;
  /** 글이 정해진 칸: 한국어 원문(사전 열쇠) — 다섯 언어 가장 긴 글 폭과 칸 폭 가운데 작은 쪽 */
  readonly texts?: readonly string[];
  /** 넓은 화면 한 줄 최대 em(셈 — 소수 한 자리) */
  readonly em: number;
  readonly verdict: Verdict;
  readonly why: string;
}
const START: Box = { sel: '.start-card', prop: 'max-width' };
const SIDE: Box = { sel: '.panel', prop: 'width' };
const SC: Box = { sheet: 'shortcuts', sel: '.sc-box', prop: 'width', base: SCREEN - 32 };
const TABLE: readonly Row[] = [
  { n: 1, what: '시작 화면 머리 풀이', sel: '.start .lead', fs: 14, lh: 1.45, margin: 'margin: 0 0 18px', box: START, minus: 0, em: 54.3, verdict: '둠', why: '1.36배 — 60em 밑' },
  { n: 2, what: '끌어 놓기 칸 풀이(가운데 맞춤)', sel: '.dz-sub', fs: 13, lh: 1.45, margin: 'margin: 0 0 14px', box: START, minus: 36, em: 55.7, verdict: '둠', why: '칸 여백 32·테두리 4 — 1.39배' },
  { n: 3, what: '시작 화면 오류 칸', sel: '.start-error', fs: 13, lh: 1.45, margin: 'margin-top: 12px', box: START, minus: 26, em: 56.5, verdict: '둠', why: '여백 24·테두리 2, 오류 글은 보통 한 줄 — 1.41배' },
  { n: 4, what: '형식 풀이', sel: '.fmt .note', fs: 12, lh: 1.45, margin: '', box: START, minus: 182, em: 48.2, verdict: '둠', why: '이름 열 150·사이 10·여백 20·테두리 2 — 1.2배' },
  { n: 5, what: '내 기기 처리 안내', sel: '.privacy', fs: 13, lh: 1.45, margin: 'margin: 16px 0 6px', box: START, minus: 24, em: 56.6, verdict: '둠', why: '자물쇠 16·사이 8 — 1.42배(실제 한 줄)' },
  { n: 6, what: '시작 화면 단축키 줄', sel: '.keys', fs: 12, lh: 1.45, margin: 'margin: 0', box: START, minus: 0, em: 40, verdict: '고침', why: '760px = 63.3em(en 176자·ko 74em — 두 줄 모두 칸 폭) → max-width 40em' },
  {
    n: 7,
    what: '최근 문서 안내',
    sel: '.recent-note',
    fs: 12,
    lh: 1.45,
    margin: 'margin: 6px 0 0 4px',
    box: START,
    minus: 26,
    texts: ['최근 문서는 이 기기의 이 브라우저에만 저장하며 서버로 보내지 않습니다.'],
    em: 58.5,
    verdict: '둠',
    why: '카드 여백 20·테두리 2·왼쪽 4 — 칸 61.2em이지만 글이 정해져 한 줄(de 117자) 1.46배',
  },
  {
    n: 8,
    what: '해석 판단 띠 글',
    sel: '.notice .nt-text',
    fs: 13,
    fsFrom: '.notice',
    lh: 1.35,
    lhFrom: '.notice',
    margin: '',
    box: { sel: '.notice-bar', prop: 'max-width' },
    minus: 151,
    em: 40,
    verdict: '고침',
    why: '띠 1400 − 테두리·여백 21·사이 16·✕ 32·가장 짧은 동작 단추 약 82 = 96.1em(de 163자 한 줄) → max-width 40em',
  },
  { n: 9, what: '알림 상자', sel: '.toast', fs: 13, lh: 1.45, margin: '', box: { sel: '.toasts', prop: 'max-width' }, minus: 48, em: 142.2, verdict: '결정 거리', why: '모든 화면에 뜨는 칸 — 폭을 바꾸면 여러 화면 꼴(앱 글은 보통 한 줄 49em 안팎)' },
  { n: 10, what: '패널 도움 글(설정 칸·깎기·정보 탭)', sel: '.hint', fs: 11.5, lh: 1.45, margin: 'margin: 6px 0', box: SIDE, minus: 21, em: 31.2, verdict: '지킴', why: '패널 테두리 1·여백 20(좁은 화면 시트 759px은 64.3em — 넓은 화면 셈 밖, 판단 거리)' },
  { n: 11, what: '정보 탭 경고 목록', sel: '.warn-list li', fs: 13, lh: 1.45, margin: 'margin: 2px 0', box: SIDE, minus: 39, em: 26.2, verdict: '지킴', why: '목록 들여쓰기 18' },
  { n: 12, what: '빈 탭 안내', sel: '.empty', fs: 13, lh: 1.45, margin: 'margin: 0', box: SIDE, minus: 29, em: 27, verdict: '지킴', why: '여백 8 — 한 줄' },
  { n: 13, what: '단축키 창 끝 안내', sheet: 'shortcuts', sel: '.sc-note', fs: 12, lh: 1.45, margin: 'margin: 12px 0 0', box: SC, minus: 34, em: 42.5, verdict: '둠', why: '창 여백 32·테두리 2 — 1.06배' },
  { n: 14, what: '단축키 창 풀이', sheet: 'shortcuts', sel: '.sc-body dd', fs: 13, lh: 1.45, margin: 'margin: 0', box: SC, minus: 48, em: 38.2, verdict: '지킴', why: '열 사이 14 — 키 열 폭을 빼지 않은 위 끝' },
  { n: 15, what: '앱이 서기 전 안내(index.html)', sel: '.site-intro', fs: 15, lh: 1.7, margin: 'margin: auto', box: { sel: '.site-intro', prop: 'max-width' }, minus: 32, em: 45.9, verdict: '둠', why: '여백 32 — 1.15배, 줄 간격 1.7' },
  // 321차(WCAG 2.2.6): 7번 칸 아래 같은 선택자 둘째 문단 — 브라우저가 사이트 자료를 지우면 최근 문서가 사라짐을 미리 알림(tests/app/expiry321.test.ts)
  {
    n: 16,
    what: '최근 문서 안내 둘째 문단(321차)',
    sel: '.recent-note',
    fs: 12,
    lh: 1.45,
    margin: 'margin: 6px 0 0 4px',
    box: START,
    minus: 26,
    texts: ['브라우저가 사이트 자료를 지우면 사라집니다(비공개 창을 닫을 때, Safari에서 7일 동안 열지 않을 때).'],
    em: 57,
    verdict: '둠',
    why: '7번과 같은 칸 — 글이 정해져 한 줄(de 114자) 1.43배',
  },
];

interface Seen {
  readonly own: Map<string, string>;
  readonly fs: number;
  readonly lh: number;
  readonly margin: string;
  readonly line: number;
}
/** 한 줄의 지금 CSS 값과 넓은 화면 한 줄 em */
function seen(r: Row): Seen {
  const sh = r.sheet ?? 'styles';
  const own = decl(sh, r.sel);
  const fs = fsOwn(own) ?? (r.fsFrom ? fsOwn(decl(sh, r.fsFrom)) : undefined) ?? BODY_FS;
  const lh = lhOwn(own) ?? (r.lhFrom ? lhOwn(decl(sh, r.lhFrom)) : undefined) ?? BODY_LH;
  const margin = [...own]
    .filter(([k]) => k.startsWith('margin'))
    .map(([k, v]) => `${k}: ${v}`)
    .join('; ');
  const boxPx = len(decl(r.box.sheet ?? 'styles', r.box.sel).get(r.box.prop), r.box.base ?? VIEW, fs);
  const ownMax = len(own.get('max-width'), boxPx, fs);
  const px = Math.min(boxPx - r.minus, Number.isNaN(ownMax) ? Infinity : ownMax);
  const line = Math.min(px / fs, r.texts ? longest(r.texts) : Infinity);
  return { own, fs, lh, margin, line };
}

describe('319차 (A) 긴 글 읽기 꼴(WCAG 1.4.8) — 소스 CSS 정적 셈', () => {
  it(`글 덩이 표 ${TABLE.length}줄: 선택자·글자 크기·줄 간격·문단 간격이 CSS와 같고 넓은 화면 한 줄 em 셈이 표와 같다(body 13px/1.45 · 패널 380)`, () => {
    const bad: string[] = [];
    if (BODY_FS !== 13 || BODY_LH !== 1.45 || PANEL !== 380) bad.push(`body ${BODY_FS}px/${BODY_LH} · 패널 ${PANEL}(13px/1.45 · 380이어야 — 바꾸면 표 전체를 다시 셈)`);
    for (const r of TABLE) {
      const s = seen(r);
      if (!s.own.size) {
        bad.push(`#${r.n} ${r.sel}: 규칙 없음(선택자가 바뀌었으면 표도)`);
        continue;
      }
      if (s.fs !== r.fs) bad.push(`#${r.n} ${r.sel}: 글자 ${s.fs}px(표 ${r.fs})`);
      if (s.lh !== r.lh) bad.push(`#${r.n} ${r.sel}: 줄 간격 ${s.lh}(표 ${r.lh})`);
      if (s.margin !== r.margin) bad.push(`#${r.n} ${r.sel}: 문단 간격 「${s.margin}」(표 「${r.margin}」)`);
      if (r1(s.line) !== r.em) bad.push(`#${r.n} ${r.what} ${r.sel}: 넓은 화면 한 줄 ${r1(s.line)}em(표 ${r.em}em)`);
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('넓은 화면 한 줄이 60em(라틴 120·CJK 60자 — 1.4.8 기준의 1.5배)을 넘는 글 덩이 0(결정 거리 알림 상자 하나 뺌) — 고친 칸은 max-width 40em 이하, 줄 간격 1.3 밑 0', () => {
    const bad: string[] = [];
    for (const r of TABLE) {
      const s = seen(r);
      const at = `#${r.n} ${r.what} ${r.sel}: 한 줄 ${r1(s.line)}em(라틴 약 ${Math.round(s.line * 2)}자·CJK ${Math.round(s.line)}자)`;
      if (r.verdict !== '결정 거리' && !(s.line <= 60)) bad.push(`${at} — 기준 40em의 1.5배 넘음(그 칸만 max-width 40em)`);
      if (r.verdict === '고침' && !(len(s.own.get('max-width'), Infinity, s.fs) <= 40 * s.fs)) bad.push(`#${r.n} ${r.sel}: 고친 칸의 max-width ${s.own.get('max-width') ?? '없음'}(40em 이하여야)`);
      if ((r.verdict === '고침' || r.verdict === '지킴') && !(s.line <= 40)) bad.push(`${at} — 판정 ${r.verdict}인데 40em 넘음`);
      if (r.verdict === '둠' && !(s.line > 40 && s.line <= 60)) bad.push(`${at} — 판정 둠(40~60em)과 다름`);
      if (!(s.lh >= 1.3)) bad.push(`#${r.n} ${r.sel}: 줄 간격 ${s.lh} — 1.3 밑(크게 벗어남)`);
      if (!r.why.trim()) bad.push(`#${r.n} ${r.sel}: 까닭 빔`);
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
    const count = (v: Verdict): number => TABLE.filter((r) => r.verdict === v).length;
    // 321차: 둠 8 → 9(16번 최근 문서 안내 둘째 문단)
    expect([count('고침'), count('둠'), count('지킴'), count('결정 거리'), TABLE.filter((r) => r.verdict === '결정 거리').map((r) => r.sel)]).toEqual([2, 9, 4, 1, ['.toast']]);
  });

  it('맞춤 justify·text-justify 0(text-align은 left·center·right·inherit뿐), 글 덩이 규칙에 white-space nowrap·pre 0 — 200% 확대에 가로로 밀리지 않음', () => {
    const all = (Object.keys(SHEETS) as Sheet[]).map((s) => read(SHEETS[s]).replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');
    const justify = all.match(/text-align:\s*justify|text-justify/g) ?? [];
    const aligns = [...new Set(RULES.flatMap((r) => r.d.filter(([k]) => k === 'text-align').map(([, v]) => v)))].sort();
    const nowrap = TABLE.filter((r) => /^(nowrap|pre)$/.test(decl(r.sheet ?? 'styles', r.sel).get('white-space') ?? '')).map((r) => r.sel);
    expect({ justify, aligns, nowrap }).toEqual({ justify: [], aligns: ['center', 'inherit', 'left', 'right'], nowrap: [] });
  });
});

// ───────────────────────── (B) 워크플로 ─────────────────────────
/** 워크플로의 jobs: 아래 작업마다 글(주석 줄 뺌 — inp288·offline299 꼴) */
function jobsOf(y: string): Record<string, string> {
  const body = y.slice(y.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '');
  const ms = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  const out: Record<string, string> = {};
  ms.forEach((m, k) => (out[m[1]!] = body.slice(m.index!, ms[k + 1]?.index ?? body.length)));
  return out;
}
const stepsOf = (job: string): string[] => job.split(/\n(?=\s*- (?:name|uses|run|if|id):)/).slice(1);
/** 그 단계의 `run: |` 셸 글(들여쓰기 뺌 — a11yprefs301 꼴) */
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
const noteStep = (): string => stepsOf(jobsOf(read('.github/workflows/mobile-validation.yml'))['browser-check'] ?? '').find((s) => /- name: Note a failed main deploy/.test(s)) ?? '';

// 가짜 gh: 부른 갈래(run list · run view)를 적고, 시험이 준 JSON을 받은 --jq 식 그대로 진짜 jq로 거른다. 이 파일이 만든 임시 폴더 안(파일 끝에 지움)
const TMP = mkdtempSync(join(tmpdir(), 'readable319-'));
const BIN = join(TMP, 'bin');
mkdirSync(BIN);
writeFileSync(
  join(BIN, 'gh'),
  [
    '#!/bin/sh',
    'echo "$1 $2" >> "$F_LOG"',
    'q=""',
    'prev=""',
    'for a in "$@"; do',
    '  if [ "$prev" = "--jq" ]; then q="$a"; fi',
    '  prev="$a"',
    'done',
    'case "$1 $2" in',
    '  "run list") [ "${F_LIST_FAIL:-}" = 1 ] && exit 1; printf \'%s\' "${F_RUNS:-}" | jq -r "$q" ;;',
    '  "run view") [ "${F_JOBS_FAIL:-}" = 1 ] && exit 1; printf \'%s\' "${F_JOBS:-}" | jq -r "$q" ;;',
    '  *) exit 3 ;;',
    'esac',
    '',
  ].join('\n'),
);
chmodSync(join(BIN, 'gh'), 0o755);
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

let runs = 0;
/** GitHub 기본 셸(bash -e -o pipefail)로 경고 단계를 돌린다 */
function note(script: string, env: Readonly<Record<string, string>>): { code: number | null; out: string; summary: string; calls: string[]; err: string } {
  const dir = join(TMP, `run-${++runs}`);
  mkdirSync(dir);
  const files = { output: join(dir, 'output'), summary: join(dir, 'summary'), log: join(dir, 'calls') };
  for (const f of [files.output, files.summary, files.log]) writeFileSync(f, '');
  const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
    encoding: 'utf8',
    timeout: 10_000,
    env: {
      PATH: `${BIN}:${process.env.PATH ?? ''}`,
      HOME: dir,
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_OUTPUT: files.output,
      GITHUB_STEP_SUMMARY: files.summary,
      GH_TOKEN: 'x',
      F_LOG: files.log,
      ...env,
    },
  });
  const rd = (p: string): string => readFileSync(p, 'utf8');
  return { code: r.status, out: r.stdout ?? '', summary: rd(files.summary), calls: rd(files.log).split('\n').filter(Boolean), err: `${r.stderr ?? ''}${r.error ? String(r.error) : ''}` };
}

describe('319차 (B) 시간 제한으로 끊긴 main 배포도 경고 — 299차 경고 단계', () => {
  it('「Note a failed main deploy」: 끝난 배포 하나(그대로) + cancelled일 때만 작업 목록 한 번 더 — 단계의 build·test 조각·deploy 제한이 deploy.yml 작업 제한과 같고 baseline-reports는 셈 밖', () => {
    const bad: string[] = [];
    const sh = runScript(noteStep());
    for (const need of [
      '--json conclusion,headSha,url,databaseId',
      'if [ "${1:-}" = failure ]',
      'elif [ "${1:-}" = cancelled ] && [ -n "${4:-}" ]',
      'gh run view "$4" --repo "$GITHUB_REPOSITORY" --json jobs',
      'select(.conclusion == "cancelled")',
      '::warning title=Main deploy hit a time limit::',
      '>> "$GITHUB_STEP_SUMMARY"',
    ])
      if (!sh.includes(need)) bad.push(`그 단계 셸에 「${need}」 없음`);
    const gh = sh.match(/\bgh run (?:list|view)\b/g) ?? [];
    if (gh.join(' ') !== 'gh run list gh run view') bad.push(`gh 부름 ${gh.join(' · ') || '0'}(run list 하나 · run view 하나여야)`);
    const limits = Object.fromEntries(Object.entries(jobsOf(read('.github/workflows/deploy.yml'))).map(([k, body]) => [k, Number(/^ {4}timeout-minutes:\s*(\d+)\s*$/m.exec(body)?.[1] ?? NaN)]));
    const inStep: Record<string, RegExp> = { build: /\.name == "build" then (\d+)/, test: /startswith\("test \("\)\) then (\d+)/, deploy: /\.name == "deploy" then (\d+)/ };
    for (const [k, re] of Object.entries(inStep)) {
      const v = Number(re.exec(sh)?.[1] ?? NaN);
      if (!(v > 0) || v !== limits[k]) bad.push(`단계의 ${k} 제한 ${v}분 ≠ deploy.yml ${k} 작업 제한 ${limits[k]}분(제한을 바꾸면 단계도)`);
    }
    if (/baseline-reports/.test(sh)) bad.push('baseline-reports(continue-on-error — 사이트와 무관)를 셈');
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('단계 셸(bash -e, 가짜 gh — 진짜 jq): 실패는 299차 그대로, 작업이 제한에 닿아 끊긴 cancelled만 경고·요약 한 줄 — 그룹 취소·제한 앞 취소·baseline-reports·API 실패는 조용, 늘 0으로 끝남', () => {
    const sh = runScript(noteStep());
    expect(sh, '경고 단계 셸이 없음').not.toBe('');
    const at = (s: number): string => new Date(Date.UTC(2026, 11, 1, 0, 0, s)).toISOString().replace('.000Z', 'Z');
    const job = (name: string, conclusion: string, s: number): object => ({ name, conclusion, startedAt: at(0), completedAt: at(s) });
    const shards = (conclusion: string, s: number): object[] => [1, 2, 3, 4, 5].map((k) => job(`test (${k}/5)`, conclusion, s));
    const last = (conclusion: string): string => JSON.stringify([{ conclusion, headSha: '0123456789abcdef', url: 'https://github.com/o/r/actions/runs/77', databaseId: 77 }]);
    const jobs = (...js: object[]): string => JSON.stringify({ jobs: js });
    const URL = 'https://github.com/o/r/actions/runs/77';
    const CASES: readonly { name: string; env: Record<string, string>; want: 'none' | 'failed' | { hit: string }; calls: number }[] = [
      { name: '성공', env: { F_RUNS: last('success') }, want: 'none', calls: 1 },
      { name: '실패(299차 그대로)', env: { F_RUNS: last('failure') }, want: 'failed', calls: 1 },
      {
        name: '그룹 취소(잇단 병합 — 뒤 실행이 올림)',
        env: { F_RUNS: last('cancelled'), F_JOBS: jobs(job('build', 'success', 20), ...shards('cancelled', 40), job('deploy', 'skipped', 0), job('baseline-reports', 'cancelled', 45)) },
        want: 'none',
        calls: 2,
      },
      { name: 'build가 10분 제한에 닿음', env: { F_RUNS: last('cancelled'), F_JOBS: jobs(job('build', 'cancelled', 602), ...shards('success', 50), job('deploy', 'skipped', 0)) }, want: { hit: 'build ran 602 s of its 10 min limit' }, calls: 2 },
      {
        name: 'test (3/5)가 15분 제한에 닿음',
        env: { F_RUNS: last('cancelled'), F_JOBS: jobs(job('build', 'success', 20), job('test (1/5)', 'success', 50), job('test (3/5)', 'cancelled', 901), job('deploy', 'skipped', 0)) },
        want: { hit: 'test (3/5) ran 901 s of its 15 min limit' },
        calls: 2,
      },
      { name: 'deploy가 20분 제한에 닿음', env: { F_RUNS: last('cancelled'), F_JOBS: jobs(job('build', 'success', 20), ...shards('success', 5), job('deploy', 'cancelled', 1205)) }, want: { hit: 'deploy ran 1205 s of its 20 min limit' }, calls: 2 },
      {
        name: 'baseline-reports만 15분 제한(continue-on-error — 사이트와 무관)',
        env: { F_RUNS: last('cancelled'), F_JOBS: jobs(job('build', 'success', 20), ...shards('success', 5), job('deploy', 'success', 40), job('baseline-reports', 'cancelled', 905)) },
        want: 'none',
        calls: 2,
      },
      { name: '제한 30초 앞보다 먼저 취소(14분 20초)', env: { F_RUNS: last('cancelled'), F_JOBS: jobs(job('build', 'success', 20), job('test (2/5)', 'cancelled', 860)) }, want: 'none', calls: 2 },
      { name: '작업 목록 받기 실패', env: { F_RUNS: last('cancelled'), F_JOBS_FAIL: '1' }, want: 'none', calls: 2 },
      { name: '마지막 배포 받기 실패', env: { F_LIST_FAIL: '1' }, want: 'none', calls: 1 },
    ];
    const bad: string[] = [];
    for (const c of CASES) {
      const r = note(sh, c.env);
      const warns = r.out.split('\n').filter((l) => l.startsWith('::warning'));
      const lines = r.summary.split('\n').filter(Boolean);
      if (r.code !== 0) bad.push(`${c.name}: 끝 코드 ${r.code} ${r.err.trim()}`);
      if (r.calls.length !== c.calls) bad.push(`${c.name}: gh ${r.calls.length}번 ${r.calls.join(' · ')}(${c.calls}번이어야)`);
      if (c.want === 'none') {
        if (warns.length || lines.length) bad.push(`${c.name}: 경고 「${warns.join(' | ')}」 요약 「${lines.join(' | ')}」(없어야)`);
      } else if (c.want === 'failed') {
        if (warns.length !== 1 || !warns[0]!.startsWith(`::warning title=Main deploy failed::The last main deploy failed (${URL}, 01234567)`)) bad.push(`${c.name}: 경고 「${warns.join(' | ')}」`);
        if (lines.length !== 1 || !lines[0]!.startsWith(`Last main deploy failed: ${URL} (01234567)`)) bad.push(`${c.name}: 요약 「${lines.join(' | ')}」`);
      } else {
        if (warns.length !== 1 || !warns[0]!.includes(`(${c.want.hit}; ${URL}, 01234567)`)) bad.push(`${c.name}: 경고 「${warns.join(' | ')}」`);
        if (lines.length !== 1 || !lines[0]!.startsWith(`Last main deploy was cancelled at a job time limit (${c.want.hit}): ${URL} (01234567)`)) bad.push(`${c.name}: 요약 「${lines.join(' | ')}」`);
      }
    }
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
