// @vitest-environment jsdom
/**
 * 302차: 이름이 하는 일을 알려 주는지(WCAG 2.4.6 제목과 이름표 · 4.1.2 이름·역할 · 1.3.1 제목·영역 구조) — 화면 낭독기·음성 제어 사용자는 단추·링크를 이름으로 찾고
 * (로터 목록·「○○ 누르기」) 제목·영역으로 화면을 건너뛴다. 감사 표는 .runtime/r302/progress.md 1A(상태·마디·판정).
 * - 실제 앱(jsdom)을 상태마다(시작 화면·설정 메뉴·단축키 창·문서 열림 패널 탭마다·표준 뷰·그리기 메뉴·단면 상자·측정·깎기·재생 중(패널 닫힘·열림)·알림·판단 띠·
 *   같은 깊이 공구 둘·휴대폰 꼴(시트·보기 설정 메뉴)) 만들어, 보이는(hidden·inert·aria-hidden·CSS display:none 밖 — 넓은 화면·휴대폰 CSS 두 꼴) 단추·링크·칸·영역·제목의
 *   접근 이름(aria-labelledby → aria-label → 감싼 label·글 → title → placeholder)과 설명(aria-describedby → title)을 셈한다(228차 label-in-name 셈 꼴을 넓힘).
 *   (가) 같은 이름의 누를 칸·입력 칸이 여럿이면 설명으로 갈리거나 SAME 표(같은 명령의 두 길)여야 한다 — 아니면 어김,
 *   (나) 이름 없음·기호만·class 꼴 이름, 켜고 끄는 단추(aria-pressed)의 이름이 상태와 함께 바뀜(두 번 읽힘 — FLIP 표 밖이면 어김),
 *   (다) 제목 차례 뜀(h1 다음 h3)·같은 수준 같은 글 제목·같은 역할 영역 여럿의 이름 없음·겹침·이름 없는 대화 상자,
 *   (라) 다른 네 언어에서 이름·설명·풍선 글에 한국어가 남음, (마) 상태가 바뀐 뒤 이름·상태(재생·투영·눈·메뉴·단면 상자)를 단언한다 — 어긴 것 목록 전체를 메시지로.
 * - 셈 밖: 코어 몫(3D 보기 캔버스 — 가짜 뷰어), site-kit 몫(언어 메뉴).
 * - 고친 것((바) aria·id만 — 보이는 글·레이아웃·키 0): (가) 최근 문서 ✕(같은 파일 이름·다른 크기) — 설명이 같은 줄 「열기」, 공구 표 Z 최저(예제 T1·T2 모두 -6) — 이름 = 보이는 수 + 공구 칸,
 *   판단 띠 ✕ 「이 안내 닫기」 — 설명이 그 줄 글, 알림 ✕·「다시 시도」 — 설명이 그 알림, (나) 공구 눈 — 이름 「… 보이기」 하나(켜짐은 aria-pressed).
 *   둔 것이던 재생 단추 이름 바뀜 + 눌림(FLIP)·패널 묶음 제목 h1 다음 h3(JUMP)은 497차가 근거로 풂(두 표 모두 빔 — 재생 aria-pressed 뺌·문서 패널 화면 밖 h2).
 * - (B) browser-check에 Chrome 데우기(validate-mobile과 같은 줄) — 확인 단계가 새 러너의 Chrome 찬 시작(1.6~34 s)을 물지 않게(progress 1B).
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), 깎기 워커는 같은 실행기를 같은 스레드에서, rAF는 손으로 돌리는 줄(재생 중 화면이 가라앉게),
 * 기다림은 마감 시간 조건(ci-guard 13번), 깎기 탭 시계는 useSimTimers(18번), 가짜는 파일 끝에 되돌린다(19번).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    measureHoverSnap = null;
    measureHoverLock = null;
    measureInferenceLock = null;
    measureLabelRect = null;
    keyboardCursor = null;
    viewCubeRect = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    handleKey(): boolean {
      return false;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return null;
    }
    /** 투영은 쥔다(앱 도구 막대 이름이 상태를 따라가는지 — (마)) */
    proj = 'perspective';
    setProjection(p: string): void {
      this.proj = p;
    }
    getProjection(): string {
      return this.proj;
    }
    getRenderMode(): string {
      return 'shadedEdges';
    }
    groups(): unknown[] {
      return [];
    }
  }
  return { FakeViewer };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { loadFailed, toast } from '../../src/app/dom';
import { installLocalization } from '../../src/app/i18n';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { SimRunner } from '../../src/sim/runner';
import { ncSampleProgram } from '../../src/view/sample';
import { useFastClosest } from './fast-closest';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();
// 번역층·셈이 마디마다 부르는 closest를 이 파일 동안 matches 오르기로(228차 꼴 — 단언은 그대로)
useFastClosest();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const enc = new TextEncoder();
const LANGS = ['en', 'ja', 'zh-CN', 'de'] as const;
/** 판단 띠 둘(Siemens 판별·찾지 못한 프로그램)과 이름만 있는 공구 — 228차 표본 */
const SIE = ['; PART 1', 'G71 G17 G90', 'T="FLAT_D6" D1', 'M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F200', 'G1 X20', 'G1 Y20', 'L9001', 'M30', ''].join('\n');
/** 같은 깊이(Z-1)까지 깎는 공구 둘 — 공구 표 「Z 최저」 단추 글이 같다 */
const TWIN = ['G21 G90', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F100', 'G1 X20', 'G0 Z5', 'T2 M6', 'G0 X0 Y10', 'G1 Z-1 F100', 'G1 X20', 'G0 Z5', 'M30', ''].join('\n');

/** 워커 대신: 같은 실행기를 이 스레드에서(메시지는 다음 틱에 — 228차 꼴) */
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  private dead = false;
  private readonly runner = new SimRunner((msg) => setTimeout(() => !this.dead && this.onmessage?.({ data: msg }), 0));
  postMessage(msg: Parameters<SimRunner['handle']>[0]): void {
    if (!this.dead) this.runner.handle(msg);
  }
  terminate(): void {
    this.dead = true;
  }
}

// ───────────────────────── 판정 표 ─────────────────────────

/** (가) 같은 이름이 여럿이어도 하는 일이 같은 것(같은 명령의 두 길) — 모든 마디가 sel에 맞아야 한다 */
const SAME: readonly { readonly name: string; readonly sel: string; readonly why: string }[] = [
  { name: '예제 열기', sel: '.title-actions .tbtn, .dz-actions .tbtn', why: '제목 막대·시작 화면 — 둘 다 openSample(예제 열기)' },
  // 도구 막대·재생 띠·패널 재생 칸의 「재생」·「재생 멈춤」(모두 togglePlay)은 설명(풍선 글)이 서로 달라 위 셈의 설명 가름에서 먼저 지나간다 — 표에 두지 않는다
  { name: '소재 깎기', sel: '[role="menuitemcheckbox"], .panel-body .group-item input', why: '그리기 메뉴 항목·깎기 탭 상자 — 둘 다 setSim → SimView.setOn(같은 켜짐)' },
];
/**
 * (다) 제목 차례 뜀을 두는 것: 없음 — 497차가 문서 패널 맨 앞에 화면 밖 자름 h2 「문서 패널」을 두어 h1 → h2 → 묶음 h3(W3C WAI 자습서 Headings
 * 「Skipping heading ranks can be confusing and should be avoided where possible」). 302차는 묶음 제목 h1 다음 h3을 사용자 결정 거리로 두었다
 */
const JUMP: readonly { readonly sel: string; readonly why: string }[] = [];
/**
 * (나) 켜고 끄는 단추(aria-pressed)의 이름이 상태와 함께 바뀌어도 두는 것: 없음 — 497차가 두 재생 단추(도구 막대·패널)의 aria-pressed를 뺐다(WAI-ARIA APG Button 패턴:
 * 토글은 이름이 바뀌지 않아야 하고, 이름이 바뀌는 설계면 aria-pressed가 필요 없음 — 보이는 글 재생 ↔ 멈춤이 2.5.3으로 이름). 켬 모양은 class on(.tbtn.on·.btn.small.on)
 */
const FLIP: readonly { readonly what: RegExp; readonly why: string }[] = [];

// ───────────────────────── CSS 숨김 읽기(228차 꼴 — display 하나) ─────────────────────────

interface Form {
  readonly name: string;
  readonly w: number;
  readonly h: number;
  readonly coarse: boolean;
}
const WIDE: Form = { name: '넓은 화면', w: 1280, h: 800, coarse: false };
const PHONE: Form = { name: '휴대폰', w: 390, h: 844, coarse: true };

/** @media 조건(앱 CSS·앱 matchMedia가 쓰는 꼴 — 색·움직임·인쇄 덩이는 이 셈의 보통 화면 밖, 모르는 조건이면 던져 이 시험을 고치게) */
function media(q: string, f: Form): boolean {
  return q.split(',').some((part) => {
    let p = part.trim();
    const not = p.startsWith('not all and ');
    if (not) p = p.slice('not all and '.length);
    const ok = p.split(/\s+and\s+/).every((cond) => {
      if (cond.trim() === 'print') return false;
      const m = /^\(\s*([a-z-]+)\s*:\s*([^)]*?)\s*\)$/.exec(cond.trim());
      if (!m) throw new Error(`모르는 @media 조건: ${cond}`);
      const k = m[1]!;
      const v = m[2]!;
      if (k === 'max-width') return f.w <= parseFloat(v);
      // 564차: 760~999 폭 도구 막대의 글 접기
      if (k === 'min-width') return f.w >= parseFloat(v);
      if (k === 'max-height') return f.h <= parseFloat(v);
      if (k === 'pointer') return (v === 'coarse') === f.coarse;
      if (/^(display-mode|prefers-color-scheme|prefers-reduced-motion|prefers-contrast|forced-colors)$/.test(k)) return false;
      throw new Error(`모르는 @media 조건: ${cond}`);
    });
    return not ? !ok : ok;
  });
}
function splitTop(s: string): string[] {
  const out: string[] = [];
  let d = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') d++;
    else if (ch === ')' || ch === ']') d--;
    if (ch === ',' && d === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}
function lastCompound(s: string): string {
  let d = 0;
  let cur = '';
  let gap = false;
  for (const ch of s) {
    if (d === 0 && /[\s>+~]/.test(ch)) {
      gap = true;
      continue;
    }
    if (gap) {
      cur = '';
      gap = false;
    }
    if (ch === '(' || ch === '[') d++;
    else if (ch === ')' || ch === ']') d--;
    cur += ch;
  }
  return cur;
}
const FN = /:(not|is|has|where)\(((?:[^()]|\([^()]*\))*)\)/g;
function spec(sel: string): number {
  let extra = 0;
  const rest = sel.replace(FN, (_m, fn: string, inner: string) => {
    if (fn !== 'where') extra += Math.max(0, ...splitTop(inner).map(spec));
    return '';
  });
  const a = (rest.match(/#[\w-]+/g) ?? []).length;
  const b = (rest.match(/\.[\w-]+|\[[^\]]*\]|(?<!:):[\w-]+(?:\([^)]*\))?/g) ?? []).length;
  const c = (rest.replace(/\[[^\]]*\]/g, '').replace(/\([^)]*\)/g, '').match(/(?:^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return a * 10000 + b * 100 + c + extra;
}
function keyOf(sel: string): { tag: string | null; cls: string[]; id: string | null } {
  const c = lastCompound(sel).replace(FN, '').replace(/\[[^\]]*\]/g, '').replace(/::?[\w-]+(?:\([^)]*\))?/g, '');
  return { tag: /^[a-z][\w-]*/i.exec(c)?.[0]?.toLowerCase() ?? null, cls: [...c.matchAll(/\.([\w-]+)/g)].map((m) => m[1]!), id: /#([\w-]+)/.exec(c)?.[1] ?? null };
}
interface Rule {
  readonly media: string | null;
  readonly sel: string;
  readonly spec: number;
  readonly order: number;
  readonly key: ReturnType<typeof keyOf>;
  readonly decls: readonly (readonly [string, boolean])[];
}
let ORDER = 0;
function rulesOf(text: string, file: string): Rule[] {
  const css = text.replace(/\/\*[\s\S]*?\*\/|@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  const out: Rule[] = [];
  let blocks = 0;
  const add = (m: string | null, sels: string, body: string): void => {
    const decls = body
      .split(';')
      .map((d) => d.trim())
      .filter((d) => /^display\s*:/i.test(d))
      .map((d): [string, boolean] => {
        const v = d.slice(d.indexOf(':') + 1).trim();
        return [v.replace(/\s*!important$/, ''), /!important$/.test(v)];
      });
    if (!decls.length) return;
    for (const s of splitTop(sels)) if (!/::[\w-]+|:(?:before|after)\b/.test(s)) out.push({ media: m, sel: s, spec: spec(s), order: ORDER++, key: keyOf(s), decls });
  };
  for (const m of css.matchAll(/@([\w-]+)([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}|([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1] !== undefined) {
      if (m[1] !== 'media') throw new Error(`${file}: 모르는 @규칙 @${m[1]}`);
      blocks++;
      for (const r of m[3]!.matchAll(/([^{}]+)\{([^{}]*)\}/g)) add(m[2]!.trim(), r[1]!, r[2]!);
    } else add(null, m[4]!, m[5]!);
  }
  if (blocks !== (css.match(/@media/g) ?? []).length) throw new Error(`${file}: @media 덩어리를 다 읽지 못함`);
  return out;
}
const RULES: readonly Rule[] = ['src/view/vlist.css', 'src/app/styles.css', 'src/app/shortcuts.css'].flatMap((p) => rulesOf(read(p), p));
const threw = new Set<string>();
const hit = (el: Element, sel: string): boolean => {
  if (threw.has(sel)) return false;
  try {
    return el.matches(sel);
  } catch {
    threw.add(sel);
    return false;
  }
};
interface Ctx {
  readonly form: Form;
  readonly memo: Map<Element, string>;
  readonly active: readonly Rule[];
}
function displayOf(el: Element, c: Ctx): string {
  const got = c.memo.get(el);
  if (got !== undefined) return got;
  let best = -1;
  let v = '';
  for (const r of c.active) {
    const k = r.key;
    if ((k.tag && k.tag !== '*' && k.tag !== el.localName) || (k.id && el.id !== k.id) || !k.cls.every((x) => el.classList.contains(x))) continue;
    if (!hit(el, r.sel)) continue;
    for (const [val, imp] of r.decls) {
      const w = (imp ? 2e9 : 0) + r.spec * 1e4 + r.order;
      if (w > best) {
        best = w;
        v = val;
      }
    }
  }
  const inline = /(?:^|;)\s*display\s*:\s*([^;!]+?)\s*(!important)?\s*(?:;|$)/i.exec(el.getAttribute('style') ?? '');
  if (inline && (inline[2] ? 3e9 : 1e9) > best) v = inline[1]!;
  c.memo.set(el, v);
  return v;
}
function cssShown(el: Element, c: Ctx): boolean {
  for (let n: Element | null = el; n; n = n.parentElement) if (displayOf(n, c) === 'none') return false;
  return true;
}
/** 화면 읽기에 보이는가(숨김·inert·aria-hidden·CSS display:none 밖) */
const atShown = (el: Element, c: Ctx): boolean => !el.closest('[hidden], [inert], [aria-hidden="true"]') && cssShown(el, c);

// ───────────────────────── 이름·설명·역할(접근 이름 셈을 줄인 꼴) ─────────────────────────

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
const norm = (s: string): string => clean(s).toLowerCase();
const FIELD = /^(input|select|textarea)$/;
/** 이름 셈의 글(CSS로 숨은 마디·aria-hidden·그림 빼고, 이름을 단 아이 마디는 그 이름, 입력 칸 마디는 뺌) */
function textOf(node: Node, c: Ctx): string {
  let s = '';
  for (const k of node.childNodes) {
    if (k.nodeType === 3) s += k.nodeValue ?? '';
    else if (k.nodeType === 1) {
      const e = k as Element;
      if (/^(svg|script|style|template)$/.test(e.localName) || FIELD.test(e.localName) || displayOf(e, c) === 'none' || e.getAttribute('aria-hidden') === 'true') continue;
      const al = e.getAttribute('aria-label')?.trim();
      s += ` ${al || textOf(e, c)} `;
    }
  }
  return s;
}
function roleOf(el: Element): string {
  const r = el.getAttribute('role')?.trim().split(/\s+/)[0];
  if (r) return r;
  const t = el.localName;
  if (t === 'button' || t === 'summary') return 'button';
  if (t === 'a') return el.hasAttribute('href') ? 'link' : '';
  if (/^h[1-6]$/.test(t)) return 'heading';
  if (t === 'select') return 'combobox';
  if (t === 'textarea') return 'textbox';
  if (t === 'input') {
    const ty = (el.getAttribute('type') ?? 'text').toLowerCase();
    return ({ checkbox: 'checkbox', radio: 'radio', range: 'slider', number: 'spinbutton', search: 'searchbox', button: 'button', submit: 'button', reset: 'button', file: 'button' } as Record<string, string>)[ty] ?? 'textbox';
  }
  if (t === 'main') return 'main';
  if (t === 'nav') return 'navigation';
  if (t === 'aside') return 'complementary';
  if (t === 'header' || t === 'footer') return el.parentElement?.closest('article, aside, main, nav, section') ? '' : t === 'header' ? 'banner' : 'contentinfo';
  const named = !!(el.getAttribute('aria-label')?.trim() || el.getAttribute('aria-labelledby')?.trim());
  if (t === 'section') return named ? 'region' : '';
  if (t === 'form') return named ? 'form' : '';
  if (t === 'dialog') return 'dialog';
  return '';
}
const FROM_CONTENT = /^(button|link|tab|menuitem|menuitemradio|menuitemcheckbox|option|heading|cell|columnheader|rowheader|switch|checkbox|radio|treeitem|tooltip)$/;
interface Named {
  readonly name: string;
  readonly from: 'labelledby' | 'aria-label' | 'label' | 'content' | 'title' | 'placeholder' | 'none';
}
function nameOf(el: Element, c: Ctx): Named {
  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (ids)
    return {
      from: 'labelledby',
      name: clean(
        ids
          .split(/\s+/)
          .map((id) => {
            const r = document.getElementById(id);
            return r ? (r === el ? clean(textOf(r, c)) : r.getAttribute('aria-label')?.trim() || textOf(r, c)) : '';
          })
          .join(' '),
      ),
    };
  const al = el.getAttribute('aria-label')?.trim();
  if (al) return { from: 'aria-label', name: clean(al) };
  if (FIELD.test(el.localName)) {
    const lab = el.closest('label');
    const t = lab ? clean(textOf(lab, c)) : '';
    if (t) return { from: 'label', name: t };
  } else if (FROM_CONTENT.test(roleOf(el))) {
    const t = clean(textOf(el, c));
    if (t) return { from: 'content', name: t };
  }
  const ti = el.getAttribute('title')?.trim();
  if (ti) return { from: 'title', name: clean(ti) };
  const ph = el.getAttribute('placeholder')?.trim();
  return ph ? { from: 'placeholder', name: clean(ph) } : { from: 'none', name: '' };
}
/** 설명: aria-describedby(가리킨 마디의 이름 셈 글) → 이름으로 쓰지 않은 title */
function descOf(el: Element, c: Ctx, n: Named): string {
  const ids = el.getAttribute('aria-describedby')?.trim();
  if (ids)
    return clean(
      ids
        .split(/\s+/)
        .map((id) => {
          const r = document.getElementById(id);
          return r ? r.getAttribute('aria-label')?.trim() || textOf(r, c) : '';
        })
        .join(' '),
    );
  return n.from === 'title' ? '' : clean(el.getAttribute('title') ?? '');
}

// ───────────────────────── 셈 ─────────────────────────

const CONTROLS =
  'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="slider"], [role="switch"], [role="checkbox"], [role="radio"], [role="separator"][tabindex], [tabindex]:not([tabindex="-1"])';
const REGIONS = 'header, footer, main, nav, aside, section, form, dialog, [role]';
const LANDMARK = /^(banner|main|navigation|complementary|contentinfo|region|search|form)$/;
const DIALOG = /^(dialog|alertdialog)$/;
const PRESS = /^(button|link|menuitem|menuitemradio|menuitemcheckbox|tab|switch|checkbox|radio|option)$/;
const FIELD_ROLE = /^(combobox|slider|textbox|searchbox|spinbutton|listbox)$/;
/** 코어 몫(3D 보기 캔버스·뷰 큐브 — 가짜 뷰어)·site-kit 몫(언어 메뉴) */
const CORE = '.v3d';
const KIT = '.language-control, .language-list';

const describe1 = (el: Element): string =>
  `${el.localName}${[...el.classList].map((k) => `.${k}`).join('')}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''} (안: ${el.parentElement?.className || el.parentElement?.localName || '-'})`;
const clip = (s: string): string => (s.length > 70 ? `${s.slice(0, 70)}…` : s);

interface Item {
  readonly el: Element;
  readonly role: string;
  readonly name: string;
  readonly from: Named['from'];
  readonly desc: string;
}
interface Report {
  readonly problems: Set<string>;
  readonly rows: string[];
  readonly core: Set<string>;
  readonly kit: Set<string>;
  readonly sameSeen: Set<string>;
  states: number;
  nodes: number;
}
const newReport = (): Report => ({ problems: new Set(), rows: [], core: new Set(), kit: new Set(), sameSeen: new Set(), states: 0, nodes: 0 });

function collect(c: Ctx): { controls: Item[]; regions: Item[]; heads: { el: Element; level: number; text: string; inDialog: boolean }[]; core: string[]; kit: string[] } {
  const core: string[] = [];
  const kit: string[] = [];
  const item = (el: Element): Item => {
    const n = nameOf(el, c);
    return { el, role: roleOf(el), name: n.name, from: n.from, desc: descOf(el, c, n) };
  };
  const controls: Item[] = [];
  for (const el of document.querySelectorAll(CONTROLS)) {
    if (!atShown(el, c)) continue;
    if (el.closest(CORE)) {
      core.push(describe1(el));
      continue;
    }
    if (el.closest(KIT)) {
      kit.push(describe1(el));
      continue;
    }
    controls.push(item(el));
  }
  const regions: Item[] = [];
  for (const el of document.querySelectorAll(REGIONS)) {
    if (!atShown(el, c) || el.closest(KIT)) continue;
    const r = roleOf(el);
    if (LANDMARK.test(r) || DIALOG.test(r)) regions.push(item(el));
  }
  const heads: { el: Element; level: number; text: string; inDialog: boolean }[] = [];
  for (const el of document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')) {
    if (!atShown(el, c) || el.closest(KIT)) continue;
    const lv = Number(el.getAttribute('aria-level') ?? (/^h([1-6])$/.exec(el.localName)?.[1] ?? '2'));
    heads.push({ el, level: lv, text: nameOf(el, c).name, inDialog: !!el.closest('[role="dialog"], [role="alertdialog"], dialog') });
  }
  return { controls, regions, heads, core, kit };
}

/** 지금 화면 하나를 한 CSS 꼴로 센다 */
function scan(state: string, f: Form, active: readonly Rule[], rep: Report, sink = rep.problems, record = true): void {
  const c: Ctx = { form: f, memo: new Map(), active };
  const { controls, regions, heads, core, kit } = collect(c);
  const at = `${state} · ${f.name}`;
  if (record) {
    rep.states++;
    rep.nodes += controls.length + regions.length + heads.length;
    for (const x of core) rep.core.add(x);
    for (const x of kit) rep.kit.add(x);
    rep.rows.push(
      `${at}: 칸 ${controls.length} · 영역 ${regions.length} · 제목 ${heads.map((h) => `h${h.level} 「${clip(h.text)}」`).join(' → ') || '없음'}`,
      ...controls.map((x) => `    ${x.role} 「${clip(x.name)}」(${x.from})${x.desc ? ` 설명 「${clip(x.desc)}」` : ''} · ${describe1(x.el)}`),
      ...regions.map((x) => `    [${x.role}] 「${clip(x.name)}」 · ${describe1(x.el)}`),
    );
  }
  // (가) 같은 이름
  const groups = new Map<string, Item[]>();
  for (const x of controls) {
    if (!x.name || !(PRESS.test(x.role) || FIELD_ROLE.test(x.role))) continue;
    const k = norm(x.name);
    groups.set(k, [...(groups.get(k) ?? []), x]);
  }
  for (const [k, xs] of groups) {
    if (xs.length < 2) continue;
    const descs = xs.map((x) => norm(x.desc));
    if (descs.every(Boolean) && new Set(descs).size === xs.length) continue;
    const same = SAME.find((s) => norm(s.name) === k && xs.every((x) => hit(x.el, s.sel)));
    if (same) {
      if (record) rep.sameSeen.add(same.name);
      continue;
    }
    sink.add(`${at} · (가) 같은 이름 「${clip(xs[0]!.name)}」 ${xs.length}개(설명 「${xs.map((x) => clip(x.desc) || '-').join('」·「')}」) — ${xs.map((x) => describe1(x.el)).join(' / ')}`);
  }
  // (나) 이름 없음·기호만·class 꼴
  for (const x of controls) {
    if (!x.name) sink.add(`${at} · (나) 이름 없음 · ${x.role} · ${describe1(x.el)}`);
    else if (/^[\s\p{P}\p{S}]+$/u.test(x.name)) sink.add(`${at} · (나) 기호만 「${x.name}」 · ${describe1(x.el)}`);
    else if (/^[a-z0-9]+(?:[-_][a-z0-9]+)+$/.test(x.name)) sink.add(`${at} · (나) class 꼴 이름 「${x.name}」 · ${describe1(x.el)}`);
  }
  // (다) 제목 차례·같은 글 제목
  let prev = heads[0]?.inDialog ? heads[0].level - 1 : 0;
  heads.forEach((h, i) => {
    if (h.level > prev + 1) {
      const j = JUMP.find((x) => hit(h.el, x.sel));
      if (!j) sink.add(`${at} · (다) 제목 차례 뜀 h${prev} → h${h.level} 「${clip(h.text)}」 · ${describe1(h.el)}`);
      else if (record) rep.sameSeen.add(`JUMP ${j.sel}`);
    }
    const before = heads[i - 1];
    if (before && before.level === h.level && norm(before.text) === norm(h.text)) sink.add(`${at} · (다) 같은 수준 같은 글 제목 h${h.level} 「${clip(h.text)}」`);
    if (!h.text) sink.add(`${at} · (다) 글 없는 제목 · ${describe1(h.el)}`);
    prev = h.level;
  });
  // (다) 영역: 하나뿐이어야 하는 역할, 여럿이면 이름이 있고 서로 달라야
  const byRole = new Map<string, Item[]>();
  for (const x of regions) byRole.set(x.role, [...(byRole.get(x.role) ?? []), x]);
  for (const [r, xs] of byRole) {
    if (/^(banner|main|contentinfo)$/.test(r) && xs.length > 1) sink.add(`${at} · (다) ${r} 영역 ${xs.length}개`);
    if (DIALOG.test(r) && xs.some((x) => !x.name)) sink.add(`${at} · (다) 이름 없는 대화 상자 · ${xs.filter((x) => !x.name).map((x) => describe1(x.el)).join(' / ')}`);
    if (xs.length > 1 && !/^(banner|main|contentinfo)$/.test(r)) {
      const names = xs.map((x) => norm(x.name));
      if (names.some((n) => !n) || new Set(names).size < names.length) sink.add(`${at} · (다) ${r} 영역 ${xs.length}개의 이름 없음·겹침 「${xs.map((x) => x.name || '-').join('」·「')}」`);
    }
  }
}

/** (라) 다른 언어: 보이는 칸·영역·제목의 이름·설명·풍선 글에 한국어(파일 글 — translate=no 안 — 빼고) */
function langScan(state: string, lang: string, f: Form, active: readonly Rule[], sink: Set<string>): number {
  const c: Ctx = { form: f, memo: new Map(), active };
  const { controls, regions, heads } = collect(c);
  let n = 0;
  for (const x of [...controls, ...regions, ...heads.map((h) => ({ el: h.el, role: 'heading', name: h.text, from: 'content' as const, desc: '' }))]) {
    n++;
    if (x.el.closest('[translate="no"]')) continue;
    for (const [what, v] of [
      ['이름', x.name],
      ['설명', x.desc],
      ['풍선 글', x.el.getAttribute('title') ?? ''],
      ['역할 설명', x.el.getAttribute('aria-roledescription') ?? ''],
    ] as const)
      if (/[가-힣]/.test(v)) sink.add(`${state} · ${lang} · (라) ${what}에 한국어 「${clip(v)}」 · ${describe1(x.el)}`);
  }
  return n;
}

// ───────────────────────── 켜고 끄는 단추 이름(두 번 읽힘) ─────────────────────────

function keyEl(el: Element): string {
  const dk = el.getAttribute('data-key');
  if (dk) return `key:${dk}`;
  const parts: string[] = [];
  for (let n: Element | null = el, i = 0; n && i < 4; n = n.parentElement, i++)
    parts.unshift(`${n.localName}.${[...n.classList].filter((k) => !/^(on|off|active|current)$/.test(k)).join('.')}:${n.parentElement ? [...n.parentElement.children].indexOf(n) : 0}`);
  return parts.join('>');
}
type Pressed = Map<string, { name: string; pressed: string; what: string }>;
function pressedNow(): Pressed {
  const c: Ctx = { form: WIDE, memo: new Map(), active: [] };
  const out: Pressed = new Map();
  for (const el of document.querySelectorAll('[aria-pressed]')) out.set(keyEl(el), { name: nameOf(el, c).name, pressed: el.getAttribute('aria-pressed') ?? '', what: describe1(el) });
  return out;
}

// ───────────────────────── 기다림·손으로 돌리는 rAF ─────────────────────────

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
/** 걸린 프레임을 돌린다(그 안에서 건 것은 다음 번 — 열 번 한도: 재생 고리는 늘 하나 남음) */
function runFrames(): void {
  for (let k = 0; k < 10 && frames.size; k++) {
    const now = [...frames.values()];
    frames.clear();
    const t = performance.now();
    for (const cb of now) cb(t);
  }
}
const until = async (ok: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    runFrames();
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** DOM이 quietMs 잇달아 조용할 때까지(마감 4초 — ci-guard 13번: 횟수가 아니라 시간과 조건) */
const quiet = (quietMs = 30): Promise<void> =>
  new Promise((done) => {
    let t: ReturnType<typeof setTimeout>;
    const fin = (): void => {
      clearTimeout(t);
      clearTimeout(cap);
      mo.disconnect();
      done();
    };
    const mo = new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(fin, quietMs);
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(fin, quietMs);
    const cap = setTimeout(fin, 4000);
  });
const settle = async (): Promise<void> => {
  runFrames();
  await quiet();
  runFrames();
};

// ───────────────────────── 걸음 ─────────────────────────

const FORMS = [WIDE, PHONE].map((f) => [f, RULES.filter((r) => r.media === null || media(r.media, f))] as const);
let dispose: (() => void) | undefined;

interface Tour {
  readonly rep: Report;
  readonly flips: Map<string, string>;
  readonly states: string[];
  readonly follow: string[];
  readonly langNodes: number;
}

async function tour(): Promise<Tour> {
  vi.stubGlobal('matchMedia', (q: string) => {
    let matches = false;
    try {
      matches = media(q, WIDE);
    } catch {
      /* 앱이 모르는 질의를 물으면 거짓 */
    }
    return { media: q, matches, addEventListener: () => {}, removeEventListener: () => {} };
  });
  vi.stubGlobal('innerWidth', WIDE.w);
  vi.stubGlobal('innerHeight', WIDE.h);
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const backend = memoryBackend();
  // 최근 문서 둘 — 같은 파일 이름·다른 크기(같은 프로그램을 고쳐 다시 연 꼴 — recentId는 이름·크기)
  backend.entries.set('a', { entry: { id: 'a', name: 'part.MPF', size: 2048, time: Date.now() - 3_600_000 }, data: enc.encode(SIE).buffer as ArrayBuffer });
  backend.entries.set('b', { entry: { id: 'b', name: 'part.MPF', size: 1024, time: Date.now() - 2 * 86_400_000 }, data: enc.encode(SIE).buffer as ArrayBuffer });
  const app = new NcViewerApp(root, { recent: new RecentStore(backend) });
  dispose = await installLocalization(root);
  const api = window.opencadApp!;
  const rep = newReport();
  const states: string[] = [];
  const follow: string[] = [];
  const flips = new Map<string, string>();
  let last = pressedNow();
  const look = async (state: string): Promise<void> => {
    await settle();
    states.push(state);
    for (const [f, active] of FORMS) scan(state, f, active, rep);
    // 켜고 끄는 단추: 지난 상태와 견줘 눌림이 바뀌며 이름도 바뀐 것
    const now = pressedNow();
    for (const [k, b] of now) {
      const a = last.get(k);
      if (a && a.pressed !== b.pressed && a.name !== b.name) flips.set(b.what, `「${a.name}」(${a.pressed}) → 「${b.name}」(${b.pressed})`);
    }
    last = now;
  };
  const want = (what: string, got: string | null | undefined, exp: string): void => {
    if (got !== exp) follow.push(`(마) ${what}: 「${got}」(기대 「${exp}」)`);
  };
  const tool = (label: string): HTMLButtonElement => root.querySelector<HTMLButtonElement>(`.toolbar button[aria-label="${label}"], .toolbar button[aria-label^="${label}"]`)!;

  await app.renderRecent();
  await look('시작 화면(최근 문서 둘 — 같은 이름)');
  // 설정 메뉴(제목 막대 — 문서 없이도)
  const settingsBtn = root.querySelector<HTMLButtonElement>('.title-actions button[aria-haspopup="menu"]')!;
  settingsBtn.click();
  await look('시작 화면 + 설정 메뉴');
  want('설정 메뉴 연 뒤 aria-expanded', settingsBtn.getAttribute('aria-expanded'), 'true');
  settingsBtn.click();
  want('설정 메뉴 닫은 뒤 aria-expanded', settingsBtn.getAttribute('aria-expanded'), 'false');
  // 키보드 단축키 창(? 키 — 대화 상자, 밖은 inert)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }));
  await until(() => !!document.querySelector('[role="dialog"][aria-modal="true"]'));
  await look('단축키 창');
  document.querySelector<HTMLButtonElement>('.sc-close')!.click();
  await until(() => !document.querySelector('[role="dialog"][aria-modal="true"]'));

  // 문서 열림: 예제(공구 셋·고정 사이클) — 패널 탭마다
  expect(await app.openBuffer('opencad-sample.nc', enc.encode(ncSampleProgram()).buffer as ArrayBuffer)).toBe(true);
  api.togglePanel(true);
  const tabs = [...root.querySelectorAll<HTMLElement>('.panel-tab')].map((t) => t.dataset.tab!);
  for (const k of tabs) {
    api.setPanelTab(k);
    await until(() => root.querySelector(`.panel-tab[data-tab="${k}"]`)?.getAttribute('aria-selected') === 'true');
    if (k === 'sim') await until(() => !!root.querySelector('.panel-body table.sim-tools'));
    await look(`예제 · 패널 ${k} 탭`);
  }
  // 펼침 메뉴(표준 뷰·그리기)·단면 상자
  for (const label of ['표준 뷰', '그리기']) {
    const b = tool(label);
    b.click();
    await look(`예제 · ${label} 메뉴`);
    want(`${label} 메뉴 aria-expanded`, b.getAttribute('aria-expanded'), 'true');
    b.click();
  }
  const sec = root.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
  sec.click();
  await look('예제 · 단면 상자');
  want('단면 상자 aria-expanded', sec.getAttribute('aria-expanded'), 'true');
  sec.click();
  want('단면 상자 닫은 뒤 aria-expanded', sec.getAttribute('aria-expanded'), 'false');
  // 투영(이름이 상태를 따라가는지)
  const proj = tool('원근 투영');
  proj.click();
  await settle();
  want('투영 단추(평행으로 바꾼 뒤) 이름', proj.getAttribute('aria-label'), '평행 투영(누르면 원근)');
  proj.click();
  await settle();
  want('투영 단추(원근으로 되돌린 뒤) 이름', proj.getAttribute('aria-label'), '원근 투영(누르면 평행)');
  // 측정
  app.toggleMeasure(true);
  await until(() => !!app.state().measureTools);
  await look('예제 · 측정 켬');
  want('측정 단추 aria-pressed', tool('측정').getAttribute('aria-pressed'), 'true');
  app.toggleMeasure(false);
  // 깎기 켬(깎기 탭)
  await app.setSim(true);
  api.setPanelTab('sim');
  await until(() => !!root.querySelector('.panel-body table.sim-tools'));
  await look('예제 · 깎기 켬(깎기 탭)');
  await app.setSim(false);
  api.setPanelTab('tools');
  // 재생: 패널 닫힘(재생 띠) → 패널 열림 → 멈춤
  api.togglePanel(false);
  await settle();
  app.togglePlay();
  await look('예제 · 재생 중(패널 닫힘 — 재생 띠)');
  const playBtn = tool('재생');
  want('도구 막대 재생(재생 중) 이름', playBtn.getAttribute('aria-label'), '재생 멈춤');
  want('재생 띠 재생(재생 중) 이름', root.querySelector('.ps-acts > button:nth-child(3)')?.getAttribute('aria-label'), '재생 멈춤');
  api.togglePanel(true);
  await look('예제 · 재생 중(패널 열림)');
  want('패널 재생 칸(재생 중) 글', root.querySelector('.play-row .play-btn')?.textContent, '멈춤');
  app.togglePlay();
  await look('예제 · 멈춤(패널 열림)');
  want('도구 막대 재생(멈춘 뒤) 이름', playBtn.getAttribute('aria-label'), '재생');
  want('패널 재생 칸(멈춘 뒤) 글', root.querySelector('.play-row .play-btn')?.textContent, '재생');

  // 공구 표 눈(켜고 끄기 — 이름과 상태)
  api.setPanelTab('tools');
  await until(() => !!root.querySelector('.panel-body table.tools'));
  const eye = (): HTMLButtonElement => root.querySelector<HTMLButtonElement>('.panel-body table.tools button.toggle')!;
  const eyeKey = eye().dataset.key;
  eye().click();
  await look('예제 · 공구 탭(첫 공구 숨김)');
  want('공구 눈(숨긴 뒤) aria-pressed', root.querySelector(`.panel-body button[data-key="${eyeKey}"]`)?.getAttribute('aria-pressed'), 'false');
  root.querySelector<HTMLButtonElement>(`.panel-body button[data-key="${eyeKey}"]`)!.click();
  await look('예제 · 공구 탭(다시 보임)');

  // 같은 깊이 공구 둘(공구 표 「Z 최저」)
  expect(await app.openBuffer('twin.nc', enc.encode(TWIN).buffer as ArrayBuffer)).toBe(true);
  api.togglePanel(true);
  api.setPanelTab('tools');
  await until(() => root.querySelectorAll('.panel-body table.tools tbody tr').length === 2);
  await look('같은 깊이 공구 둘 · 공구 탭');

  // 판단 띠 둘(Siemens 판별·찾지 못한 프로그램) + 알림(받기 실패 둘 — 「다시 시도」 둘, 안내 하나)
  expect(await app.openBuffer('part.MPF', enc.encode(SIE).buffer as ArrayBuffer)).toBe(true);
  api.togglePanel(true);
  api.setPanelTab('tools');
  await until(() => root.querySelectorAll('.notice-bar [data-notice]').length === 2);
  loadFailed('키보드 단축키', () => {});
  loadFailed('소재 깎기', () => {});
  // 안내 하나(앱이 쓰는 글 — 사전에 있어 네 언어로 옮겨진다)
  toast('새 버전이 있습니다.', 'info', 60_000);
  await look('판단 띠 둘 + 알림 셋(공구 탭)');
  // 휴대폰 꼴: 보기 설정 메뉴(좁은 화면 — 넓은 화면 CSS에서는 숨음)
  const more = tool('보기 설정');
  more.click();
  await look('판단 띠 둘 + 알림 셋 + 보기 설정 메뉴(휴대폰 꼴)');
  more.click();

  // (라) 다른 네 언어: 같은 화면(판단 띠·알림·공구 탭)
  let langNodes = 0;
  for (const lang of LANGS) {
    document.querySelector<HTMLButtonElement>(`.language-list [data-language="${lang}"]`)!.click();
    await until(() => document.documentElement.lang === lang);
    await settle();
    for (const [f, active] of FORMS) langNodes += langScan('판단 띠·알림·공구 탭', lang, f, active, rep.problems);
  }
  document.querySelector<HTMLButtonElement>('.language-list [data-language="ko"]')!.click();
  await until(() => document.documentElement.lang === 'ko');
  await settle();

  // 스스로 확인(셈이 어김을 잡는지): 같은 이름 다른 일·기호만·제목 뜀·이름 없는 같은 역할 영역
  const probe = document.createElement('div');
  probe.innerHTML =
    '<button type="button" class="p302">닫기</button><button type="button" class="p302">닫기</button><button type="button" class="p302">×</button><h6>p302 제목</h6><section aria-label="p302"></section><section aria-label="p302"></section>';
  document.body.append(probe);
  const self = new Set<string>();
  scan('스스로 확인', WIDE, FORMS[0]![1], rep, self, false);
  probe.remove();
  // 512차: 패널이 이름 있는 region(「문서 패널」)이라 열린 채면 넣은 둘과 함께 셋으로 셈 — 수 대신 겹친 이름 둘을 잡았는지 본다
  const selfOk = ['(가) 같은 이름 「닫기」 2개', '(나) 기호만 「×」', '(다) 제목 차례 뜀', '「p302」·「p302」'].filter((k) => ![...self].some((m) => m.includes(k)));
  if (selfOk.length) follow.push(`스스로 확인 — 잡지 못함: ${selfOk.join(' · ')}`);
  return { rep, flips, states, follow, langNodes };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/shortcuts');
});
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('Worker', FakeWorker);
  frames.clear();
  localStorage.clear();
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝(ci-guard 19번): 손 rAF 줄·가짜를 비운다(시계는 setupFiles가 비운다)
  frames.clear();
  vi.unstubAllGlobals();
});

describe('302차 이름이 하는 일을 알려 주는지 — 실제 앱 상태마다', () => {
  it('(가)~(라): 보이는 단추·링크·칸·영역·제목 — 같은 이름은 설명으로 갈리거나 같은 명령, 이름 없음·기호만 0, 켜고 끄는 단추 이름은 상태와 함께 바뀌지 않음(FLIP 표 밖), 제목 차례·영역 이름, 네 언어 한국어 0, (마) 상태 뒤 이름', async () => {
    const t0 = Date.now();
    const { rep, flips, states, follow, langNodes } = await tour();
    const flipBad = [...flips].filter(([what]) => !FLIP.some((f) => f.what.test(what))).map(([what, v]) => `(나) 켜고 끄는 단추 이름이 상태와 함께 바뀜(두 번 읽힘) ${v} · ${what}`);
    if (process.env.N302_TABLE) console.info(rep.rows.join('\n'));
    console.info(
      `302차: 상태 ${states.length}(셈 ${rep.states}번 — 두 CSS 꼴) · 본 마디 ${rep.nodes} · 네 언어 마디 ${langNodes} · 같은 명령 표 ${[...rep.sameSeen].join('·') || '없음'} · 두 번 읽힘 ${flips.size}(${[...flips.keys()].join(' / ')}) · 코어 몫 ${[...rep.core].join(' / ') || '없음'} · site-kit 몫 ${rep.kit.size} · ${Date.now() - t0} ms`,
    );
    expect([...rep.problems, ...flipBad, ...follow]).toEqual([]);
    // 표가 본 것만 남게(쓰지 않는 SAME 줄은 지운다)
    expect([...SAME.filter((s) => !rep.sameSeen.has(s.name)).map((s) => s.name), ...JUMP.filter((j) => !rep.sameSeen.has(`JUMP ${j.sel}`)).map((j) => j.sel)]).toEqual([]);
    // 두 번 읽힘 표(FLIP)도 본 것만
    expect(FLIP.filter((f) => ![...flips.keys()].some((w) => f.what.test(w))).map((f) => String(f.what))).toEqual([]);
    expect(RULES.filter((r) => threw.has(r.sel) && !/\.nt-text|\.notice-bar|\.toasts?\b|:has\(/.test(r.sel)).map((r) => r.sel)).toEqual([]);
  });
});

// ───────────────────────── (B) 워크플로 ─────────────────────────
/** 워크플로의 jobs: 아래 작업마다 글(주석 줄 뺌 — inp288 꼴) */
function jobsOf(y: string): Record<string, string> {
  const body = y.slice(y.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '');
  const ms = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  const out: Record<string, string> = {};
  ms.forEach((m, k) => (out[m[1]!] = body.slice(m.index!, ms[k + 1]?.index ?? body.length)));
  return out;
}
const stepsOf = (job: string): string[] => job.split(/\n(?=\s*- (?:name|uses):)/).slice(1);

describe('302차 (B) 휴대폰 브라우저 확인의 Chrome 찬 시작 — 워크플로 소스 글', () => {
  it('browser-check는 validate-mobile과 같은 줄의 Chrome 데우기를 글꼴 캐시 받기 뒤·checkout 앞에 두고, 도구 기다림이 그 끝(warm.rc)까지 기다린 뒤 확인 단계 — 확인 명령·설정은 그대로', () => {
    const bad: string[] = [];
    const mv = jobsOf(read('.github/workflows/mobile-validation.yml'));
    const warmOf = (job: string): string => stepsOf(mv[job] ?? '').find((s) => /- name: Start warming Chrome in the background/.test(s)) ?? '';
    const line = (s: string): string => /^\s*nohup sh -c .*warm\.log" 2>&1 &$/m.exec(s)?.[0]?.trim() ?? '';
    const vm = warmOf('validate-mobile');
    const bc = warmOf('browser-check');
    if (!line(vm) || line(bc) !== line(vm)) bad.push(`browser-check 데우기 줄이 validate-mobile과 다름: 「${line(bc)}」`);
    const steps = stepsOf(mv['browser-check'] ?? '');
    const at = (re: RegExp): number => steps.findIndex((s) => re.test(s));
    const warm = at(/- name: Start warming Chrome/);
    const glyph = at(/- name: Restore the Korean glyph files/);
    const checkout = at(/uses: actions\/checkout@/);
    const wait = at(/- name: Wait for browser check tools/);
    const check = at(/- name: Check the candidate build in a mobile browser/);
    if (!(glyph >= 0 && warm === glyph + 1 && checkout === warm + 1)) bad.push(`데우기 자리 ${warm}(글꼴 받기 ${glyph} 바로 뒤·checkout ${checkout} 앞이어야)`);
    if (!(wait >= 0 && check === wait + 1)) bad.push(`도구 기다림 ${wait} · 확인 ${check}`);
    const w = steps[wait] ?? '';
    if (!/until \[ -e "\$RUNNER_TEMP\/bg\/fonts\.rc" \] && \[ -e "\$RUNNER_TEMP\/bg\/audit\.rc" \] && \[ -e "\$RUNNER_TEMP\/bg\/warm\.rc" \]; do sleep 0\.5; done/.test(w)) bad.push('도구 기다림이 warm.rc까지 기다려야');
    if (!w.includes('"$RUNNER_TEMP/bg/warm.log"')) bad.push('도구 기다림이 데우기 기록 끝 줄을 보여야');
    // 확인 단계 명령·설정·시간 제한 그대로(세션마다 새 프로필 — 데우기는 따로 된 프로필)
    const c = steps[check] ?? '';
    for (const need of ['timeout-minutes: 5', '--config=tools/mobile-browser.json', 'session="mobile-$GITHUB_RUN_ID"', 'node tools/check-browser-result.mjs .runtime/performance/browser.txt']) if (!c.includes(need)) bad.push(`확인 단계에 「${need}」 없음`);
    if (!/--user-data-dir="\$RUNNER_TEMP\/bg\/warm-profile"/.test(bc)) bad.push('데우기는 따로 된 프로필(warm-profile)이어야');
    expect(bad, `browser-check 데우기 어김 ${bad.length}`).toEqual([]);
  });
});
