/**
 * 376차: 이름 표 값을 uiText 없이 템플릿에 끼우는 꼴(DWG 491·492차 꼴 — 리드가 좁힘, 먼저 실제 표시 길로 셈).
 * - 셈(README 개발 376차 문단): src 템플릿 `${…}` 자리에 한국어 이름 표 값이 끼는 곳 18(아래 훑개 — DWG formname492 꼴에 제품명이 많은 Record<…, string> 표를 더함)을
 *   그 글이 화면에 닿는 실제 길로 옮겨 봤다 — 번역층(src/app/i18n.ts value: 글 통째 translate — 틀 {0}이 잡은 값은 옮기지 않고, 맞는 틀이 없으면 「 · 」·「 — 」 나눔 글 조각마다)·
 *   mixSpan·mixText(파일 글 자리는 사용 영역 글자, ui 없음 — 같은 글 통째 길).
 *   리드 grep 넷(doc.ts 문서 종류 글·이동 설명, panel-info.ts 「자동 (…)」, sim.ts 깎기 막힘 알림)은 0 — 한글 값마다 통째 열쇠(「자동 (일반 ISO)」)이거나
 *   나눔 글 조각이 통째 열쇠, 나머지 값은 제품명(Fanuc·Siemens Sinumerik 등 — 번역하지 않는 값).
 *   남은 자리 하나: wangs.ts 판재 가공 이름의 면 꼬리(FACE_SUFFIX) — 옆면 넷의 통째 열쇠가 없는 아홉 꼴에서 앞 틀(「톱 홈 {0} × {1} · 폭 {2}」 등)이
 *   「 (왼쪽면)」을 잡은 값 그대로 남겼다(정보 탭 가공 표 — 영어 「Saw groove 600 × 8 · width 4 (왼쪽면)」; PGI line·path·circle은 옆면에 둘 수 있다).
 * - 고침: 옆면 넷 × 아홉 꼴 = 통째 열쇠 36을 네 사전에(앞 차수 「수평 드릴 … (왼쪽면)」·「포켓 … (왼쪽면)」과 같은 꼴 — 값은 그 꼴의 윗면 값 + 「폭 {0} (…면)」의 면 꼬리).
 *   해석기 글은 작업자 스레드에서 지어 화면 언어를 몰라 uiText로 옮겨 끼울 수 없다 — 이 길의 번역은 번역층의 통째 열쇠. 한국어 화면은 글자 하나 안 바뀐다(사전만).
 * - 가드: src 템플릿 자리에 날 이름 표 값은 SITES에만 — 닿는 값마다 실제 길(render)로 영어·독일어 한글 0. 새 자리는 uiText로 옮겨 끼우거나 통째 열쇠와 함께 SITES에.
 * - 남김: 닿지 않는 값(render에서 뺀 둘 — 까닭은 그 줄). 깊이 0 꼴 「직선 경로」·「직선 경로 Ø{0}」·「라우팅 Ø{0}」(이름 표 밖 — 열쇠가 없어 윗면도 통째 한국어)은
 *   377차가 통째 열쇠 23으로 고쳤다(tests/depthzero377.test.ts가 지킴).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { translate } from '../site/i18n.mjs';

const LANGS = ['en', 'de'] as const;
const HANGUL = /[가-힣]/;
const dict = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url), 'utf8'));

// ---------------------------------------------------------------- 훑개(DWG formname492와 같은 꼴 — 템플릿 글과 ${…} 자리)
interface Tpl {
  start: number;
  lits: string[];
  slots: string[];
}
function templates(text: string): Tpl[] {
  const out: Tpl[] = [];
  const n = text.length;
  let i = 0;
  const prev = (): [string, string] => {
    let j = i - 1;
    while (j >= 0 && /\s/.test(text[j]!)) j--;
    const c = j < 0 ? '' : text[j]!;
    let w = '';
    while (j >= 0 && /\w/.test(text[j]!)) w = text[j--]! + w;
    return [c, w];
  };
  const skipString = (q: string): void => {
    i++;
    while (i < n && text[i] !== q && text[i] !== '\n') i += text[i] === '\\' ? 2 : 1;
    i++;
  };
  const skipRegex = (): void => {
    i++;
    let cls = false;
    while (i < n && text[i] !== '\n') {
      const c = text[i];
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === '[') cls = true;
      else if (c === ']') cls = false;
      else if (c === '/' && !cls) break;
      i++;
    }
    i++;
    while (/[a-z]/.test(text[i] ?? '')) i++;
  };
  const scanTemplate = (): void => {
    const t: Tpl = { start: i, lits: [], slots: [] };
    i++;
    let lit = '';
    while (i < n) {
      const c = text[i]!;
      if (c === '\\') {
        lit += text.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (c === '`') {
        i++;
        break;
      }
      if (c === '$' && text[i + 1] === '{') {
        t.lits.push(lit);
        lit = '';
        i += 2;
        const s = i;
        scanCode('}');
        t.slots.push(text.slice(s, i));
        i++;
        continue;
      }
      lit += c;
      i++;
    }
    t.lits.push(lit);
    out.push(t);
  };
  const scanCode = (close: string | null): void => {
    let depth = 0;
    while (i < n) {
      const c = text[i]!;
      if (c === '/' && text[i + 1] === '/') {
        while (i < n && text[i] !== '\n') i++;
        continue;
      }
      if (c === '/' && text[i + 1] === '*') {
        const e = text.indexOf('*/', i + 2);
        i = e < 0 ? n : e + 2;
        continue;
      }
      if (c === '/') {
        const [p, w] = prev();
        if (p === '' || '(,=:[!&|?{};+-*%<>~^'.includes(p) || ['return', 'typeof', 'case', 'of', 'in'].includes(w)) {
          skipRegex();
          continue;
        }
      }
      if (c === "'" || c === '"') {
        skipString(c);
        continue;
      }
      if (c === '`') {
        scanTemplate();
        continue;
      }
      if (c === '{' || c === '(' || c === '[') depth++;
      else if (c === '}' || c === ')' || c === ']') {
        if (depth === 0 && c === close) return;
        depth--;
      }
      i++;
    }
  };
  scanCode(null);
  return out;
}
function blockEnd(text: string, open: number): number {
  const pairs: Record<string, string> = { '{': '}', '[': ']', '(': ')' };
  const stack: string[] = [];
  for (let i = open; i < text.length; i++) {
    const c = text[i]!;
    if (c === "'" || c === '"' || c === '`') {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
      continue;
    }
    if (pairs[c]) stack.push(pairs[c]!);
    else if (c === stack[stack.length - 1]) {
      stack.pop();
      if (!stack.length) return i + 1;
    }
  }
  return text.length;
}
const strings = (s: string): string[] => [...s.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1] ?? m[2]!);
const dropUi = (s: string): string => {
  let out = s;
  for (let m = /\b(?:uiText|translate)\(/.exec(out); m; m = /\b(?:uiText|translate)\(/.exec(out)) out = out.slice(0, m.index) + 'W' + out.slice(blockEnd(out, m.index + m[0].length - 1));
  return out;
};
/** `uiText(식)` 한 겹이면 그 식(옮겨 끼운 자리) */
const unwrapUi = (s: string): string | null => /^\s*uiText\(([\s\S]*)\)\s*;?\s*$/.exec(s)?.[1] ?? null;
const lineOf = (text: string, pos: number): number => text.slice(0, pos).split('\n').length;

interface NameSlot {
  file: string;
  line: number;
  expr: string;
  /** 이름 표의 한글 값(제품명 등 한글 없는 값은 옮길 것이 없어 뺌) */
  values: string[];
  /** uiText로 옮겨 끼움 */
  wrapped: boolean;
  template: string;
}

/** DWG nameSlots(491·492차)와 같은 표·가져오기·변수 따라가기. 376차: src 전체(해석기 글도 화면에 닿는다)·한글 글 없는 템플릿도·제품명이 많은 Record<…, string> 표도 */
function nameSlots(files: Readonly<Record<string, string>>): NameSlot[] {
  const tables: Record<string, Map<string, string[]>> = {};
  const imports: Record<string, Map<string, string>> = {};
  for (const [f, text] of Object.entries(files)) {
    const own = new Map<string, string[]>();
    for (const m of text.matchAll(/(?:^|\n)\s*(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;\n]+(?:=>[^=;\n]+)?)?=\s*(?:Object\.freeze\(|new Map(?:<[^>]*>)?\()?\s*([{[])/g)) {
      const open = m.index! + m[0].length - 1;
      const body = text.slice(open, blockEnd(text, open));
      const ko = strings(dropUi(body)).filter((s) => HANGUL.test(s));
      if (ko.length >= 2 && (ko.length * 2 >= strings(body).length || /Record<[\w$]+,\s*string>/.test(m[0])) && !/=>|function\b/.test(body.slice(0, 400))) own.set(m[1]!, ko);
    }
    tables[f] = own;
    const dir = f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : '';
    const map = new Map<string, string>();
    for (const m of text.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*'(\.{1,2}\/[^']+)'/g)) {
      const parts: string[] = [];
      for (const p of `${dir}${m[2]}`.split('/')) {
        if (p === '..') parts.pop();
        else if (p && p !== '.') parts.push(p);
      }
      for (const nm of m[1]!.split(',')) {
        const name = nm.trim().replace(/^type\s+/, '').split(/\s+as\s+/);
        if (name[0]) map.set((name[1] ?? name[0]).trim(), `${parts.join('/')}.ts`);
      }
    }
    imports[f] = map;
  }
  const tableOf = (f: string, name: string): string[] | undefined => tables[f]!.get(name) ?? tables[imports[f]!.get(name) ?? '']?.get(name);
  const refIn = (f: string, s: string): string[] | null => {
    for (const m of dropUi(s).matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)(?=\s*(?:\[|\.|\?\.|$))/g)) {
      const v = tableOf(f, m[1]!);
      if (v) return v;
    }
    return null;
  };
  const out: NameSlot[] = [];
  for (const [f, text] of Object.entries(files)) {
    for (const t of templates(text)) {
      t.slots.forEach((raw) => {
        const inner = unwrapUi(raw);
        let wrapped = inner !== null;
        const expr = inner ?? raw;
        if (/^\s*(?:uiText|translate)\(/.test(expr)) return;
        let hit = refIn(f, expr);
        const v = /^\s*([A-Za-z_$][\w$]*)(?:!?(?:\.[\w$]+|\[[^\]]*\]))*!?\s*$/.exec(expr);
        if (!hit && v) {
          const base = v[1]!.replace(/\$/g, '\\$');
          const before = text.slice(Math.max(0, t.start - 4000), t.start);
          const defs = [
            ...before.matchAll(new RegExp(`(?:const|let)\\s+${base}\\s*(?::[^=;\\n]+)?=\\s*([^;\\n]+)`, 'g')),
            ...before.matchAll(new RegExp(`for\\s*\\(\\s*const\\s+(?:${base}|\\[[^\\]]*\\b${base}\\b[^\\]]*\\])\\s+of\\s+([^)\\n]+)\\)`, 'g')),
            ...before.matchAll(new RegExp(`([A-Za-z_$][\\w$.\\[\\]]*)\\.(?:map|forEach|find|filter|some|flatMap)\\(\\s*\\(?\\s*(?:${base}|\\[[^\\]]*\\b${base}\\b[^\\]]*\\])\\s*[,):]`, 'g')),
          ].sort((a, b) => a.index! - b.index!);
          const d = defs[defs.length - 1]?.[1];
          if (d) {
            const dw = unwrapUi(d);
            if (dw !== null) wrapped = true;
            hit = refIn(f, dw ?? d);
          }
        }
        if (!hit) return;
        const template = t.lits
          .map((l, j) => (j ? `{${j - 1}}` : '') + l)
          .join('')
          .replace(/\s+/g, ' ');
        out.push({ file: f, line: lineOf(text, t.start), expr: raw.trim(), values: hit, wrapped, template });
      });
    }
  }
  return out;
}

const SRC = new URL('../src/', import.meta.url);
const walk = (dir: URL, pre = ''): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(new URL(`${d.name}/`, dir), `${pre}${d.name}/`) : d.name.endsWith('.ts') ? [`${pre}${d.name}`] : []));
const ALL: Record<string, string> = Object.fromEntries(walk(SRC).map((f) => [f, readFileSync(new URL(f, SRC), 'utf8')]));
const key = (f: string, t: string): string => `${f} | ${t}`;

// ---------------------------------------------------------------- 셈 표(자리마다 실제 길 — render는 그 길이 번역층에 넘기는 글, 수는 보기 값)
/** mixSpan·mixText가 파일 글(작업 파일 이름·이름 붙은 공구) 자리에 넣는 사용 영역 글자(src/app/i18n.ts mixed) */
const FILE = String.fromCharCode(0xe000);
/** measure.ts TRACK_PARALLEL_LABEL·TRACK_PERPENDICULAR_LABEL(trackDirName 앞 조각) */
const TRACK = ['끌어온 점에서 모서리와 나란히', '끌어온 점에서 모서리에 수직'] as const;
/** 판재 가공 이름이 닿는 길: 정보 탭 가공 표 칸(panel-info.ts — 이름 통째)·고른 것·키 붙잡기(「가공 N · 이름」 mix — 글 통째)·꺼진 가공(「 · 꺼짐」) */
const ops = (label: string): string[] => [label, `가공 3 · ${label}`, `가공 3 · ${label} · 꺼짐`];
const BOTTOM = ' (아랫면)';

interface Site {
  file: string;
  template: string;
  /** 같은 틀 자리 수(기본 1) */
  count?: number;
  /** 화면에 닿는 실제 길과 판정(셈 표의 한 줄) */
  why: string;
  /** 값 v를 끼운 글 — 그 길이 번역층(글 통째 translate)에 넘기는 꼴. 없으면 화면 글이 아님 */
  render?: (v: string) => string[];
}
const SITES: readonly Site[] = [
  {
    file: 'app/doc.ts',
    template: 'G-code · {0}',
    why: '리드 grep — 문서 종류 글(docLabel): 상태 막대(statusParts 이음 — 번역층 통째)·정보 「형식」 칸. 틀 「G-code · {0}」 없음 → 나눔 글 조각 「일반 ISO」·「Heidenhain 대화식」 통째 열쇠, 나머지 제품명',
    render: (v) => [`G-code · ${v} · 단위 mm · 12.3 KB · 이동 1,234 · 선분 1,200 · 읽기 45 ms`, `G-code · ${v}`],
  },
  {
    file: 'app/doc.ts',
    template: '{0}{1}{2}',
    why: '리드 grep — 이동 설명(moveSummary mix): 상태 막대 고른 것(mixSpan — 글 통째, ui 없음)·키 붙잡기 이름. 나눔 글 조각 통째 열쇠',
    render: (v) => [`줄 12 · ${v} · 1, 2, 3`, `줄 12 · ${v} · T1 · F1,200 · 1, 2, 3`, `${FILE} · 줄 3 · ${v} · ${FILE} · F1,200 · 1, 2, 3`, `줄 12 · ${v} · T1 · F1,200`],
  },
  {
    file: 'app/panel-info.ts',
    template: '자동 ({0})',
    why: '리드 grep — 형식 고르기 「자동」 option(번역층 통째). 틀 「자동 ({0})」이 값을 그대로 잡지만 한글 값 둘은 통째 열쇠(「자동 (일반 ISO)」·「자동 (Heidenhain 대화식)」)',
    render: (v) => [`자동 (${v})`],
  },
  {
    file: 'app/sim.ts',
    template: '시뮬레이션하지 않음 — {0}',
    why: '리드 grep — 깎기 막힘 알림(toast — 번역층 통째). 틀 없음 → 「 — 」 나눔 글 조각 통째 열쇠',
    render: (v) => [`시뮬레이션하지 않음 — ${v}`],
  },
  {
    file: 'app/panel-info.ts',
    template: '{0}{1} · {2}',
    why: '리드 grep 밖(셋째 자리 식) — 정보 「G-code 형식 · 단위」 칸(번역층 통째). 나눔 글 조각 통째 열쇠',
    render: (v) => [`${v} · mm`, `${v} · 선반 · inch`],
  },
  {
    file: 'app/measure-lock.ts',
    template: '{0} · {1} 위',
    why: '리드 grep 밖 — 만나는 점 이름(trackDirName): 측정 풍선·상태 막대 조각. 값마다 통째 열쇠(31·32차)',
    // 「끌어온 점에서 모서리와 나란히 · 끌어온 점 나란한 선 위」는 닿지 않음 — 나란한 두 안내 선은 만나지 않는다(trackDirName 주석, 사전에 없음)
    render: (v) => TRACK.filter((_t, i) => !(i === 0 && v === '끌어온 점 나란한 선')).map((t) => `${t} · ${v} 위`),
  },
  {
    file: 'app/sim.ts',
    template: '{0}({1})',
    why: '576차 — 깎기 탭 자루·홀더 치수 표 머리(칸마다 번역층 통째). 값마다 틀 열쇠 「날 길이({0})」 …',
    render: (v) => [`${v}(mm)`, `${v}(inch)`],
  },
  {
    file: 'app/fixture-ui.ts',
    template: '{0}({1})',
    why: '613차 — 고정구의 바이스 치수 줄 이름(칸마다 번역층 통째). 값마다 틀 열쇠 「조의 폭({0})」 …',
    render: (v) => [`${v}(mm)`, `${v}(inch)`],
  },
  {
    file: 'app/fixture-ui.ts',
    template: '바이스 — {0}',
    why: '613차 — 같은 칸의 aria-label(번역층 통째). 값마다 통째 열쇠 「바이스 — 조의 폭」 …',
    render: (v) => [`바이스 — ${v}`],
  },
  {
    file: 'app/compare-ui.ts',
    template: '{0} · {1}',
    why: '575차 — 견주기 탭 「G-code 형식 · 단위」 두 값(칸마다 번역층 통째 — change). 나눔 글 조각 통째 열쇠',
    render: (v) => [`${v} · mm`, `${v} · inch`],
  },
  {
    file: 'app/sheet.ts',
    template: '{0}{1}',
    why: '577차 — 작업 시트의 형식 칸(번역층 통째). 나눔 글 조각 통째 열쇠',
    render: (v) => [v, `${v} · 선반`],
  },
  { file: 'app/buy-ui.ts', template: '{0}의 {1}', why: '642차 — 소재 고르기의 칸 이름 「살 소재 1의 지름」 · 「가진 토막 1의 지름」(치수마다 통째 열쇠)', render: (v) => [`살 소재 1의 ${v}`, `가진 토막 1의 ${v}`] },
  { file: 'app/buy-ui.ts', template: '토막의 {0}', why: '642차 — 소재 고르기의 CSV와 엑셀 항목(치수마다 통째 열쇠)', render: (v) => [`토막의 ${v}`] },
  // 660차: 치수표가 칸을 부르는 이름(data-title). 화면에는 「 · 」에서 나눠 마디마다 적으므로 번역층이 마디마다 통째 열쇠로 옮긴다(craft-sizes-ui.ts wordsFor)
  { file: 'app/craft-ui.ts', template: '{0}{1}번 가공 · {2}', why: '속성 글 — 화면에는 마디마다' },
  { file: 'app/craft-turn-ui.ts', template: '{0}{1}번 가공 · {2}', why: '속성 글 — 화면에는 마디마다' },
  { file: 'app/craft-turn-ui.ts', template: '{0} · {1}', why: '속성 글 — 화면에는 마디마다' },
  { file: 'app/shortcuts.ts', template: 'sc-note {0}', why: '훑개가 잡은 class 이름(변수 따라가기 — 글 아님)' },
  {
    file: 'wangs.ts',
    template: '{0} Ø{1} × {2}{3}{4}',
    why: '판재 구멍 이름 — 면 꼬리마다 통째 열쇠(수평 드릴 옆면 넷·수직 드릴 아랫면)',
    // 도어 컵 줄(「(3개)」)은 닿지 않음 — 줄 구멍은 PGI hole뿐인데 그 길은 공구 이름이 없어 컵이 아니다(hole의 cup)
    render: (v) => (v === BOTTOM ? ['수직 드릴 Ø8 × 22', '수직 드릴 Ø8 × 22 (3개)', '도어 컵 Ø35 × 13'] : ['수평 드릴 Ø8 × 22', '수평 드릴 Ø8 × 22 (3개)']).flatMap((l) => ops(l + v)),
  },
  { file: 'wangs.ts', template: '톱 홈 {0} × {1} · 폭 {2}{3}', why: '판재 톱 홈 — 376차 옆면 통째 열쇠 넷', render: (v) => ops(`톱 홈 600 × 8 · 폭 4${v}`) },
  { file: 'wangs.ts', template: '톱 홈 {0} × {1}{2}', why: '판재 톱 선 — 376차 옆면 통째 열쇠 넷', render: (v) => ops(`톱 홈 600 × 8${v}`) },
  // 깊이 0 꼴(「직선 경로」·「직선 경로 Ø8」)은 이름 표 밖 — 377차 통째 열쇠(depthzero377이 지킴)
  { file: 'wangs.ts', template: '직선 경로{0}{1}{2}', why: '판재 직선 경로 — 376차 옆면 통째 열쇠 여덟', render: (v) => [`직선 경로 깊이 6${v}`, `직선 경로 Ø8 × 6${v}`].flatMap(ops) },
  { file: 'wangs.ts', template: '포켓 {0} × {1} × {2}{3}{4}', why: '판재 사각 포켓 — 면 꼬리마다 통째 열쇠(앞 차수)', render: (v) => [`포켓 80 × 60 × 6${v}`, `포켓 80 × 60 × 6 (회전 30°)${v}`].flatMap(ops) },
  { file: 'wangs.ts', template: '원형 포켓 Ø{0} × {1}{2}', count: 2, why: '판재 원형 포켓(path·circle) — 376차 옆면 통째 열쇠 넷', render: (v) => ops(`원형 포켓 Ø20 × 6${v}`) },
  { file: 'wangs.ts', template: '포켓 경로 × {0}{1}', why: '판재 포켓 경로 — 376차 옆면 통째 열쇠 넷', render: (v) => ops(`포켓 경로 × 6${v}`) },
  // 깊이 0 꼴(「라우팅 Ø8」·「라우팅 (…면)」)은 이름 표 밖 — 377차 통째 열쇠(depthzero377이 지킴)
  { file: 'wangs.ts', template: '라우팅{0}{1}{2}', why: '판재 라우팅 — 376차 옆면 통째 열쇠 여덟', render: (v) => [`라우팅 깊이 6${v}`, `라우팅 Ø8 × 6${v}`].flatMap(ops) },
  { file: 'wangs.ts', template: '원형 경로 Ø{0} × {1}{2}', why: '판재 원형 경로 — 376차 옆면 통째 열쇠 넷', render: (v) => ops(`원형 경로 Ø20 × 6${v}`) },
  { file: 'wangs.ts', template: '{0} (미지원)', why: 'XML 모르는 가공 이름 — 값마다 통째 열쇠', render: (v) => ops(`${v} (미지원)`) },
];

/** 376차가 더한 통째 열쇠의 바탕 꼴 아홉(윗면 열쇠)과 옆면 넷 */
const BASES = ['톱 홈 {0} × {1} · 폭 {2}', '톱 홈 {0} × {1}', '직선 경로 Ø{0} × {1}', '직선 경로 깊이 {0}', '원형 포켓 Ø{0} × {1}', '포켓 경로 × {0}', '라우팅 Ø{0} × {1}', '라우팅 깊이 {0}', '원형 경로 Ø{0} × {1}'];
const SIDES = [' (뒷면)', ' (앞면)', ' (오른쪽면)', ' (왼쪽면)'];

describe('템플릿에 끼운 한국어 이름 표 값(376차)', () => {
  const all = nameSlots(ALL);

  it('셈: 날 이름 표 값 자리 26은 SITES와 같다 — 새 자리는 uiText로 옮겨 끼우거나 통째 열쇠와 함께 SITES에', () => {
    const raw = all.filter((s) => !s.wrapped);
    const found = new Map<string, number>();
    for (const s of raw) found.set(key(s.file, s.template), (found.get(key(s.file, s.template)) ?? 0) + 1);
    const listed = new Map(SITES.map((x) => [key(x.file, x.template), x.count ?? 1]));
    const bad = raw.filter((s) => !listed.has(key(s.file, s.template))).map((s) => `${s.file}:${s.line} \${${s.expr}} — ${s.template}`);
    const count = [...listed].filter(([k, n]) => (found.get(k) ?? 0) !== n).map(([k, n]) => `${k}: ${found.get(k) ?? 0}(기대 ${n})`);
    expect(bad, `SITES 밖 날 이름 표 값 자리 ${bad.length}\n${bad.join('\n')}`).toEqual([]);
    expect(count, `자리 수가 다른 SITES 줄 ${count.length}\n${count.join('\n')}`).toEqual([]);
    expect(raw.length).toBe(28);
  });

  it('SITES: 닿는 값마다 실제 길(번역층 글 통째)로 영어·독일어 한글 0 — 리드 grep 넷은 고치기 전에도 0, 판재 옆면 꼬리는 376차 통째 열쇠로 0', () => {
    const left: string[] = [];
    for (const site of SITES.filter((x) => x.render)) {
      for (const s of all.filter((x) => !x.wrapped && x.file === site.file && x.template === site.template)) {
        if (!s.values.length) left.push(`${site.file}:${s.line}: 값 없음`);
        for (const v of s.values)
          for (const text of site.render!(v))
            for (const l of LANGS) {
              const out = translate(text, l);
              if (HANGUL.test(out)) left.push(`${l} ${site.file}:${s.line} ${JSON.stringify(text)} → ${JSON.stringify(out)}`);
            }
      }
    }
    expect(left, `한글이 남은 글 ${left.length}\n${left.join('\n')}`).toEqual([]);
  });

  it('고친 열쇠 36: 네 사전에 옆면 넷 × 아홉 꼴이 있고, 값은 그 꼴의 윗면 값 + 그 언어의 면 꼬리(「폭 {0} (…면)」 값의 꼬리 — 앞 차수 꼴)', () => {
    const left: string[] = [];
    for (const l of ['en', 'de', 'ja', 'zh-CN']) {
      const d = dict(l);
      for (const side of SIDES) {
        const tail = d[`폭 {0}${side}`]!.slice(d['폭 {0}']!.length);
        for (const b of BASES) if (d[b + side] !== d[b]! + tail) left.push(`${l} ${b}${side}: ${JSON.stringify(d[b + side])} (기대 ${JSON.stringify(d[b]! + tail)})`);
      }
    }
    expect(left, `${left.length}\n${left.join('\n')}`).toEqual([]);
  });

  it('가드 자체: 날 표 값 자리는 잡고 uiText로 옮긴 자리는 넘긴다(변수 따라가기 포함) — 날 꼴은 틀이 잡은 값을 옮기지 않아 영어에 한국어를 남긴다', () => {
    const fake = nameSlots({
      'app/x.ts': [
        "const KIND: Record<string, string> = { a: '가상 형식', b: '일반 ISO', c: 'Fanuc' };",
        "const a = (k: string) => h('option', {}, `자동 (${KIND[k]})`);",
        "const b = (k: string) => h('option', {}, `자동 (${uiText(KIND[k]!)})`);",
        "const FACE: Record<string, string> = { l: ' (가상면)', r: ' (왼쪽면)' };",
        'const c = (k: string) => { const s = FACE[k]; return `톱 홈 1 × 2${s}`; };',
      ].join('\n'),
    });
    expect(fake.map((s) => `${s.wrapped ? '옮김' : '날'} ${s.template} ${s.values.join('/')}`).sort()).toEqual(
      ['날 자동 ({0}) 가상 형식/일반 ISO', '옮김 자동 ({0}) 가상 형식/일반 ISO', '날 톱 홈 1 × 2{0}  (가상면)/ (왼쪽면)'].sort(),
    );
    expect(translate('자동 (가상 형식)', 'en')).toMatch(HANGUL);
    expect(translate(`자동 (${translate('일반 ISO', 'en')})`, 'en')).toBe('Automatic (General ISO)');
  });
});
