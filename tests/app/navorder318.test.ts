// @vitest-environment jsdom
/**
 * 318차: 일관된 차례(WCAG 3.2.3 일관된 내비게이션 — AA)와 보이는 차례 = DOM 차례(1.3.2·2.4.3). 감사 표는 .runtime/r318/navorder-table.md.
 * 인지 장애·저시력(확대해 한 부분만 보는)·화면 낭독기 사용자는 늘 같은 자리에 있는 단추 차례를 외워 쓴다 — 상태·폭·언어·문서 종류에 따라 같은 묶음의 남은 항목끼리
 * 상대 차례가 바뀌면 다른 단추를 누른다. 항목이 숨거나 더해지는 것은 지킴(3.2.3은 빠짐을 허용), 남은 것끼리 차례가 바뀌면 어김.
 * - 소스 글: src CSS에 order·flex 뒤집기·grid-area·grid-column·grid-template-areas 0, grid-row는 앱 뿌리 네 줄(붙이는 차례 그대로)뿐. 3D 보기 띠는 보이는 차례
 *   (판단 띠 → 아래쪽 띠 — 넓은 화면 위 끝, 좁은 화면은 아래 띠들 위로 올림)로 붙이고, 판재 따라가기 두 자리(깎기 탭·띠)는 한 빌더.
 * - 실제 앱(jsdom — 폭은 matchMedia 가짜와 styles.css 덩이 조건 셈): 시작 화면·오류 띠·문서(판단 띠 둘)·패널 열림·재생 띠·재생 중·측정 중·깎기 탭·단축키 창 ×
 *   넓은 창·좁은 창(마우스)·휴대폰 세로·휴대폰 가로·태블릿 가로, 문서 넷(Siemens 방언·Heidenhain·선반·판재), 언어 다섯에서 묶음마다 항목 열쇠(처음 본 원문 aria-label·
 *   data-tab·그림 이름)를 DOM 차례로 뽑아, 어느 두 꼴이든 둘 다에 남은 항목끼리 차례가 같은지 본다. 같은 명령을 옮겨 담는 묶음(넓은 막대 ↔ 「보기 설정」 넘침 메뉴,
 *   패널 재생 칸 ↔ 재생 띠)은 명령 열쇠로 견준다. 3D 보기 띠는 보이는 차례 표(CSS 셈 — 소스 글 시험이 그 값을 고정)와도 견준다.
 * - 고친 것: ① 「보기 설정」 메뉴의 소재 깎기가 격자·뷰 큐브·좌표축 뒤(넓은 화면은 그리기 메뉴 안 — 그 앞), ② 패널 재생 칸의 속도가 「전체」 뒤(재생 띠는 앞 — 띠 ✕는
 *   띠 셋의 끝 자리라 패널 쪽을 맞춤), ③ 3D 보기 띠 DOM이 측정 띠 → 판단 띠(보이기는 판단 띠가 위).
 * 어긴 것은 목록 전체를 메시지로. 기다림은 마감 시간 안 조건(ci-guard 13번), 앱이 받는 조각은 미리(5번), 창 듣개·스텁·창 크기·주소는 시험 끝에 되돌린다(18·19번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePts = 0;
    measureHoverSnap = null;
    measureInferenceLock = null;
    measureHoverLock = null;
    measureLabelRect = null;
    keyboardCursor = null;
    viewCubeRect = null;
    section = null;
    gridVisible = true;
    viewCubeVisible = true;
    axesVisible = true;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return this.measurePts;
    }
    get measureTrackPoints(): number[][] {
      return [];
    }
    get scene(): unknown {
      return null;
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
      if (!on) this.measurePts = 0;
    }
    clearMeasure(): void {
      this.measurePts = 0;
    }
    onMeasure(): () => void {
      return () => {};
    }
    onMeasureHoverChange(): () => void {
      return () => {};
    }
    onSectionChange(): () => void {
      return () => {};
    }
    getProjection(): string {
      return 'perspective';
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

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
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
import { installLocalization } from '../../src/app/i18n';
import { ICONS } from '../../src/app/icons';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { SHORTCUTS } from '../../src/app/shortcuts';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI) 가드 꼴: 이 파일은 깎기 탭을 그린다(깎기는 켜지 않음) — 새 시험 파일은 맨 위에 둔다
useSimTimers();

const ROOT = join(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const files = (dir: string, ext: RegExp): string[] =>
  readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? files(`${dir}/${n}`, ext) : ext.test(n) ? [`${dir}/${n}`] : []));
const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
const enc = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;

// ───────────────────────── CSS 덩이 조건 셈(311차 orientation 꼴) ─────────────────────────

interface Rule {
  readonly media: string;
  readonly sels: readonly string[];
  readonly d: Readonly<Record<string, string>>;
}
const decl = (b: string): Record<string, string> =>
  Object.fromEntries(b.split(';').map((x) => x.split(':')).filter((p) => p.length > 1).map(([k, ...v]) => [k!.trim(), v.join(':').trim()]));
/** 주석을 뺀 CSS의 규칙(맨 바깥과 @media 덩이 안 — 글 차례 그대로) */
function rulesOf(css: string): Rule[] {
  const raw = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Rule[] = [];
  const push = (media: string, sel: string, body: string): void => void out.push({ media, sels: sel.split(',').map((s) => s.trim()), d: decl(body) });
  for (const m of raw.matchAll(/@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}|([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1] !== undefined) for (const r of m[2]!.matchAll(/([^{}]+)\{([^{}]*)\}/g)) push(m[1].trim(), r[1]!, r[2]!);
    else push('', m[3]!, m[4]!);
  }
  return out;
}
interface Form {
  readonly name: string;
  readonly vw: number;
  readonly vh: number;
  readonly touch: boolean;
}
/** 미디어 조건(쉼표 = 또는, and = 그리고, 앞 「not all and」 = 아님): 폭·높이·pointer만 셈, 그 밖은 거짓 */
function mq(media: string, w: { vw: number; vh: number; touch: boolean }): boolean {
  if (!media) return true;
  return media.split(',').some((part) => {
    const neg = /^not all and /.test(part.trim());
    const ok = part
      .trim()
      .replace(/^not all and /, '')
      .split(/\s+and\s+/)
      .every((c) => {
        const m = /^\(([a-z-]+):\s*([^)]+)\)$/.exec(c.trim());
        if (!m) return false;
        const v = m[2]!.trim();
        if (m[1] === 'max-width') return w.vw <= parseFloat(v);
        if (m[1] === 'min-width') return w.vw >= parseFloat(v);
        if (m[1] === 'max-height') return w.vh <= parseFloat(v);
        if (m[1] === 'min-height') return w.vh >= parseFloat(v);
        if (m[1] === 'pointer') return (v === 'coarse') === w.touch;
        return false;
      });
    return neg ? !ok : ok;
  });
}
const STYLES = 'src/app/styles.css';
let RULES: readonly Rule[] = [];
/** 그 꼴에서 그 선택자(고르개 목록에 그 글 그대로)가 받는 선언(글 차례대로 겹침) */
const style = (sel: string, f: Form, rules: readonly Rule[] = RULES): Record<string, string> =>
  Object.assign({}, ...rules.filter((r) => r.sels.includes(sel) && mq(r.media, f)).map((r) => r.d)) as Record<string, string>;

/** 폭 다섯: 넓은 창·좁은 창(759.98px 밑, 마우스)·휴대폰 세로·휴대폰 가로(손가락 낮은 창 — 휴대폰 막대)·태블릿 가로(넓은 막대 + 측정 띠) */
const FORMS: readonly Form[] = [
  { name: '넓은 1280×800', vw: 1280, vh: 800, touch: false },
  { name: '좁은 창 700×800(마우스)', vw: 700, vh: 800, touch: false },
  { name: '휴대폰 세로 390×844', vw: 390, vh: 844, touch: true },
  { name: '휴대폰 가로 844×390', vw: 844, vh: 390, touch: true },
  { name: '태블릿 가로 1024×768', vw: 1024, vh: 768, touch: true },
];
const WIDE = FORMS[0]!;
const PHONE = FORMS[2]!;
const TWO: readonly Form[] = [WIDE, PHONE];

// ───────────────────────── matchMedia 가짜·창 크기 ─────────────────────────

const vp = { vw: WIDE.vw, vh: WIDE.vh, touch: WIDE.touch };
type Change = (ev: { matches: boolean; media: string }) => void;
interface FakeMql {
  readonly media: string;
  matches: boolean;
  readonly fns: Set<Change>;
  addEventListener(type: string, fn: Change): void;
  removeEventListener(type: string, fn: Change): void;
  addListener(fn: Change): void;
  removeListener(fn: Change): void;
}
const mqls: FakeMql[] = [];
function matchMediaFake(media: string): FakeMql {
  const l: FakeMql = {
    media,
    matches: mq(media, vp),
    fns: new Set<Change>(),
    addEventListener: (type, fn) => void (type === 'change' && l.fns.add(fn)),
    removeEventListener: (type, fn) => void (type === 'change' && l.fns.delete(fn)),
    addListener: (fn) => void l.fns.add(fn),
    removeListener: (fn) => void l.fns.delete(fn),
  };
  mqls.push(l);
  return l;
}
const innerWidth0 = window.innerWidth;
const innerHeight0 = window.innerHeight;
/** 그 꼴로: 창 크기 → resize → 뒤집힌 미디어 목록의 change(브라우저 차례) */
function setForm(f: Form): void {
  vp.vw = f.vw;
  vp.vh = f.vh;
  vp.touch = f.touch;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: f.vw });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: f.vh });
  window.dispatchEvent(new Event('resize'));
  for (const l of mqls) {
    const m = mq(l.media, vp);
    if (m === l.matches) continue;
    l.matches = m;
    for (const fn of [...l.fns]) fn({ matches: m, media: l.media });
  }
}

/** DOM이 잇달아 20 ms 조용할 때까지(마감 3초 — ci-guard 13번: 횟수가 아니라 시간과 조건) */
const quiet = (): Promise<void> =>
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
      t = setTimeout(fin, 20);
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(fin, 20);
    const cap = setTimeout(fin, 3000);
  });
/** 조건을 마감 시간 안에서 기다린다(어기면 false — 시험은 「이르지 못한 상태」로 적는다) */
const until = async (ok: () => boolean, ms = 5000): Promise<boolean> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
};

// ───────────────────────── 항목 열쇠 ─────────────────────────

/** 그림 표(icons.ts를 같은 파서로 읽은 속 글 — 310차 consistent 꼴) */
const SIG = new Map<string, string>();
const iconOf = (el: Element): string => {
  const svg = el.querySelector('svg');
  return svg ? (SIG.get(clean(svg.innerHTML)) ?? '?') : '';
};
/** 재생 묶음의 명령 열쇠(그림 이름 — 언어와 상관없음; 띠 ✕는 이 묶음에서 「재생 끝내기(전체 경로)」 — 310차 같은 일 무리) */
const PLAY_ICON: Readonly<Record<string, string>> = {
  first: '처음으로',
  stepBack: '이전 이동',
  play: '재생·멈춤',
  pause: '재생·멈춤',
  stepFwd: '다음 이동',
  all: '전체 경로',
  close: '전체 경로',
  toHere: '여기까지 그리기',
};
function playKey(el: Element): string {
  if (el.localName === 'select') return '재생 속도';
  if (el.localName === 'input') return '재생 위치';
  const ic = iconOf(el);
  return ic
    .split('|')
    .map((n) => PLAY_ICON[n])
    .find((v): v is string => !!v) ?? `그림 「${ic}」`;
}
/** 처음 본 원문 열쇠(data-tab → aria-label → 첫 span 글 → title → 글) — 같은 칸은 언어를 바꿔도 같은 열쇠 */
const KEY = new WeakMap<Element, string>();
let lang = 'ko';
const late: string[] = [];
function keyOf(el: Element, group: string): string {
  const had = KEY.get(el);
  if (had !== undefined) return had;
  const e = el as HTMLElement;
  const k = clean(e.dataset.tab ?? e.getAttribute('aria-label') ?? e.querySelector(':scope > span')?.textContent ?? e.getAttribute('title') ?? e.textContent ?? '');
  if (lang !== 'ko' && e.dataset.tab === undefined) late.push(`${group}: 언어 ${lang}에서 처음 본 칸 「${k}」 — 원문 열쇠로 견줄 수 없음`);
  KEY.set(el, k);
  return k;
}
/** 넓은 막대 투영 단추(지금 투영 이름) ↔ 넘침 메뉴 투영 두 항목 = 한 명령 */
const PROJ = new Set(['원근 투영(누르면 평행)', '평행 투영(누르면 원근)', '원근 투영', '평행 투영']);
const cmd = (k: string): string => (PROJ.has(k) ? '투영' : k);

// ───────────────────────── 묶음 차례 모으기·견주기 ─────────────────────────

/** 묶음 → (차례 글 → 처음 본 꼴) */
const SEQ = new Map<string, Map<string, string>>();
function put(group: string, tag: string, keys: readonly string[]): void {
  const seq = [...new Set(keys)];
  if (seq.length < 2) return;
  let g = SEQ.get(group);
  if (!g) SEQ.set(group, (g = new Map<string, string>()));
  const k = seq.join('\n');
  if (!g.has(k)) g.set(k, tag);
}
/** 어느 두 꼴이든 둘 다에 남은 항목끼리 차례가 같은지 — 어긴 짝마다 한 줄(처음 본 두 꼴과 그 차례) */
function audit(): string[] {
  const out = new Map<string, string>();
  for (const [group, g] of SEQ) {
    const list = [...g].map(([k, tag]) => ({ tag, keys: k.split('\n') }));
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!;
        const b = list[j]!;
        const at = new Map(b.keys.map((k, n) => [k, n] as const));
        const both = a.keys.filter((k) => at.has(k));
        for (let x = 0; x < both.length; x++)
          for (let y = x + 1; y < both.length; y++) {
            if (at.get(both[x]!)! < at.get(both[y]!)!) continue;
            const id = `${group}|${[both[x], both[y]].sort().join('|')}`;
            if (!out.has(id)) out.set(id, `${group}: 「${both[x]}」·「${both[y]}」 차례가 갈림 — ${a.tag} [${a.keys.join(' › ')}] / ${b.tag} [${b.keys.join(' › ')}]`);
          }
      }
  }
  return [...out.values()];
}

/** 그 꼴 CSS가 숨기는 막대 칸(display none — 덩이 조건 셈) */
const GONE = ['.toolbar .wide-only', '.toolbar .narrow-only', '#app.no-doc .toolbar'];
const BANDS = '3D 보기 띠(DOM 차례 ↔ 보이는 차례)';
const MOVED = '넓은 막대 ↔ 「보기 설정」 넘침 메뉴(옮겨 담는 명령)';
const PLAY = '재생 묶음(패널 재생 칸 ↔ 재생 띠)';
function bandOf(el: Element): string | null {
  if (el.matches('.play-strip.sim-steps')) return '따라가기 띠';
  if (el.matches('.play-strip')) return '재생 띠';
  if (el.matches('.measure-bar')) return '측정 띠';
  if (el.matches('.notice-bar')) return '판단 띠';
  return null;
}

/** 지금 상태·꼴에서 묶음마다 보이는 항목 열쇠를 DOM 차례로 */
function snap(root: HTMLElement, state: string, f: Form): void {
  const gone = GONE.filter((s) => style(s, f).display === 'none').join(', ');
  const barShown = style('.measure-bar:not([hidden])', f).display === 'flex';
  const vis = (el: Element): boolean => !el.closest('[hidden]') && !(gone && el.closest(gone));
  const tag = `${state} · ${f.name}${lang === 'ko' ? '' : ` · ${lang}`}`;
  const trig = (el: Element): Element => (el.matches('.menu-wrap') ? el.querySelector(':scope > button')! : el);
  const items = (wrap: Element): HTMLElement[] => [...wrap.querySelectorAll<HTMLElement>(':scope > .menu > button')].filter((b) => !b.hidden);
  const ctl = (el: Element): HTMLElement[] => [...el.querySelectorAll<HTMLElement>('button, select, input')].filter((c) => !c.hidden);

  put('제목 막대', tag, [...root.querySelectorAll('.titlebar > .title-actions > *, .titlebar > .language-control')].filter(vis).map((el) => (el.matches('.language-control') ? 'site-kit 언어 메뉴' : keyOf(trig(el), '제목 막대'))));
  const top = [...root.querySelectorAll('.toolbar > :not(.tb-sep)')].filter(vis);
  put('도구 막대(남는 항목)', tag, top.map((el) => keyOf(trig(el), '도구 막대')));
  const moved: string[] = [];
  for (const el of top) {
    if (el.matches('.menu-wrap.wide-only, .menu-wrap.narrow-only')) moved.push(...items(el).map((b) => cmd(keyOf(b, MOVED))));
    else if (el.matches('.wide-only')) moved.push(cmd(keyOf(el, MOVED)));
  }
  put(MOVED, tag, moved);
  for (const wrap of root.querySelectorAll('.menu-wrap'))
    if (wrap.querySelector(':scope > .menu') && vis(wrap)) {
      const name = keyOf(trig(wrap), '메뉴 단추');
      put(`메뉴 「${name}」`, tag, items(wrap).map((b) => keyOf(b, `메뉴 「${name}」`)));
    }
  const head = root.querySelector('aside.panel > .panel-head');
  if (head && vis(head)) put('패널 탭 줄', tag, [...head.querySelectorAll('[role="tab"], :scope > button')].map((el) => keyOf(el, '패널 탭 줄')));
  const pp = root.querySelector('aside.panel > .play');
  if (pp && vis(pp)) put(PLAY, `패널 재생 칸 · ${tag}`, ctl(pp).map(playKey));
  const ps = root.querySelector('.view > .play-strip:not(.sim-steps)');
  if (ps && vis(ps)) put(PLAY, `재생 띠 · ${tag}`, ctl(ps).map(playKey));
  const mb = root.querySelector('.measure-bar');
  if (mb && barShown && vis(mb)) put('측정 띠', tag, ctl(mb.querySelector('.mb-acts')!).map((b) => keyOf(b, '측정 띠')));
  put('상태 막대', tag, [...root.querySelectorAll<HTMLElement>('.statusbar > *')].filter((el) => !el.hidden).map((el) => el.className.split(' ')[0]!));
  const view = root.querySelector('.view');
  if (view && vis(view))
    put(
      BANDS,
      `DOM · ${tag}`,
      [...view.children].filter((el) => !(el as HTMLElement).hidden && (barShown || !el.matches('.measure-bar'))).map(bandOf).filter((b): b is string => !!b),
    );
}

/** Siemens 방언·찾지 못한 프로그램 — 판단 띠 둘(302·310차 표본), 재생·줄 고르기가 되는 G-code */
const SIE = ['; PART 1', 'G71 G17 G90', 'T="FLAT_D6" D1', 'M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F200', 'G1 X20', 'G1 Y20', 'L9001', 'M30', ''].join('\n');
/** 문서 종류: Heidenhain 대화식·선반(lathe-tools 표본)·판재 MPR(abbr316 표본) */
const DOCS: readonly (readonly [string, string, string])[] = [
  ['t.h', ['0 BEGIN PGM T MM', '1 BLK FORM 0.1 Z X+0 Y+0 Z-20', '2 BLK FORM 0.2 X+100 Y+100 Z+0', '3 L X+150 Y+50 Z+30 R0 FMAX', '4 L X+50 Y+50 Z+30 F500', '5 END PGM T MM'].join('\n'), 'Heidenhain'],
  ['turn.nc', 'O1000\nG18 G21 G40 G99\nT0101\nG0 X80. Z5.\nG42 G1 X40. Z2. F0.2\nG1 Z-20.\nX60.\nG40 G0 X80.\nM30\n', '선반'],
  ['b.mpr', ['[H', 'VERSION="4.0 Alpha"', '_BSX=600', '_BSY=400', '_BSZ=19', '', '<100 \\WerkStck\\', 'LA="600"', 'BR="400"', 'DI="19"', '', '<102 \\BohrVert\\', 'XA="100"', 'YA="100"', 'TI="10"', 'DU="8"', ''].join('\n'), '판재(MPR)'],
];

const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
let dispose: (() => void) | undefined;
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
  RULES = rulesOf(read(STYLES));
  for (const [k, v] of Object.entries(ICONS)) {
    const t = document.createElement('template');
    t.innerHTML = v;
    const s = clean(t.content.firstElementChild!.innerHTML);
    SIG.set(s, SIG.has(s) ? `${SIG.get(s)}|${k}` : k);
  }
});
beforeEach(() => {
  mqls.length = 0;
  vp.vw = WIDE.vw;
  vp.vh = WIDE.vh;
  vp.touch = WIDE.touch;
  vi.stubGlobal('matchMedia', matchMediaFake);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  // 깎기 워커는 켜지 않는다(깎기 탭만 그림 — 계산 없음)
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(): void {}
      terminate(): void {}
    },
  );
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
  const add = window.addEventListener.bind(window) as (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => {
    if (fn) added.push([type, fn, opts]);
    add(type, fn, opts);
  }) as unknown as typeof window.addEventListener);
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  lang = 'ko';
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth0 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: innerHeight0 });
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('318차 소스 글 — 보이는 차례 = DOM 차례(1.3.2·2.4.3)', () => {
  it('src CSS에 order·flex 뒤집기·grid-area·grid-column·grid-template-areas 0, grid-row는 앱 뿌리 네 줄(= 붙이는 차례)뿐, 3D 보기 띠는 보이는 차례(판단 띠 → 아래쪽 띠)로 붙이고 판재 따라가기 두 자리는 한 빌더', () => {
    const bad: string[] = [];
    // (라) 차례를 옮길 수 있는 CSS 선언 표 — 새 줄은 판정과 함께 여기에
    const MOVES = /^(?:order|grid-area|grid-row|grid-column|grid-template-areas|grid-auto-flow)(?:-start|-end)?\s*:|^(?:flex-direction|flex-flow)\s*:.*reverse/;
    const seen: string[] = [];
    for (const f of files('src', /\.css$/)) {
      const css = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of css.matchAll(/([^{};]+)\{([^{}]*)\}/g))
        for (const d of m[2]!.split(';')) {
          const x = clean(d);
          if (MOVES.test(x)) seen.push(`${f} ${clean(m[1]!)} { ${x} }`);
        }
    }
    const want = ['titlebar', 'toolbar', 'workspace', 'statusbar'].map((c, i) => `src/app/styles.css #app > .${c} { grid-row: ${i + 1} }`);
    if (JSON.stringify([...seen].sort()) !== JSON.stringify([...want].sort())) bad.push(`차례를 옮기는 CSS 선언이 표와 다름: ${seen.join(' / ')}`);
    for (const f of files('src/app', /\.ts$/))
      if (/\.style\.(order|flexDirection|flexFlow|gridArea|gridRow|gridColumn)\b|setProperty\(\s*'(order|flex-direction|flex-flow|grid-area|grid-row|grid-column)'|['";]\s*(order|flex-direction|grid-area|grid-row|grid-column)\s*:/.test(read(f))) bad.push(`${f}: 코드가 차례를 옮기는 스타일을 씀`);
    const app = read('src/app/app.ts');
    // grid-row 1~4 = 앱 뿌리에 붙이는 차례
    if (!app.includes('root.append(titlebar, toolbar, this.workspace, status, ')) bad.push('app.ts 앱 뿌리 붙이는 차례가 바뀜(grid-row 1~4 표 다시 볼 것)');
    // 3D 보기 띠의 보이는 차례(CSS 셈): 판단 띠는 넓은 화면 위 끝(top 8px), 좁은 화면은 아래 끝에서 측정·재생 띠 위로 올림 — 측정·재생(따라가기) 띠는 아래 끝
    const facts: readonly (readonly [string, string | undefined, string])[] = [
      ['넓은 화면 판단 띠 top', style('.notice-bar', WIDE).top, '8px'],
      ['좁은 화면 판단 띠 bottom', style('.notice-bar', PHONE).bottom, '10px'],
      ['좁은 화면 측정 띠가 있을 때 판단 띠 bottom', style('.view:has(.measure-bar:not([hidden])) .notice-bar', PHONE).bottom, 'max(76px, var(--notice-clear, 0px))'],
      ['좁은 화면 재생 띠가 있을 때 판단 띠 bottom', style('.view:has(.play-strip:not([hidden])) .notice-bar', PHONE).bottom, 'max(140px, var(--notice-clear, 0px))'],
      ['측정 띠 bottom', style('.measure-bar', WIDE).bottom, '10px'],
      ['재생·따라가기 띠 bottom', style('.play-strip', WIDE).bottom, '10px'],
    ];
    for (const [what, got, want1] of facts) if (got !== want1) bad.push(`보이는 차례 표의 근거 CSS가 바뀜 — ${what}: ${String(got)} (표는 ${want1})`);
    const line = /this\.viewEl\.append\(([^)]*)\);/.exec(app)?.[1]?.split(',').map((s) => s.trim()) ?? [];
    const at = (n: string): number => line.indexOf(n);
    if (!(at('this.noticeBar') >= 0 && at('this.noticeBar') < at('this.measureBar') && at('this.noticeBar') < at('this.playStrip.el')))
      bad.push(`3D 보기 띠를 붙이는 차례 [${line.join(', ')}] — 판단 띠(보이기는 위)가 측정·재생 띠보다 뒤면 Tab·읽는 차례가 아래 띠 → 위 띠`);
    // 판재 가공 하나씩 따라가기: 깎기 탭 칸과 3D 보기 띠가 한 빌더(같은 차례)
    const sim = read('src/app/sim.ts');
    for (const s of ["h('div', { class: 'ps-acts' }, first, prev, next, all)", "class: strip ? 'play-strip sim-steps' : 'sim-steps'"]) if (sim.split(s).length !== 2) bad.push(`sim.ts 따라가기 빌더 줄이 하나가 아님: ${s}`);
    expect(bad, `보이는 차례 ≠ DOM 차례 ${bad.length}`).toEqual([]);
  });
});

describe('318차 실제 앱 — 상태·폭·문서 종류·언어가 바뀌어도 묶음마다 남은 항목끼리 차례가 같다(WCAG 3.2.3)', () => {
  it('상태 아홉 × 폭 다섯(넓은 창·좁은 창·휴대폰 세로·가로·태블릿 가로), 문서 넷, 언어 다섯 — 제목 막대·도구 막대·넘침 메뉴·펼침 메뉴·패널 탭·재생 묶음·측정 띠·상태 막대·단축키 창·3D 보기 띠', async () => {
    const bad: string[] = [];
    const need = (ok: boolean, what: string): void => void (ok || bad.push(`이르지 못한 상태: ${what}`));
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
    await quiet();
    const api = window.opencadApp!;
    const all = (state: string, forms: readonly Form[] = FORMS): void => {
      for (const f of forms) {
        setForm(f);
        snap(root, state, f);
      }
      setForm(WIDE);
    };
    const tool = (label: string): HTMLButtonElement => root.querySelector<HTMLButtonElement>(`.toolbar button[aria-label="${label}"]`)!;
    const shown = (sel: string): boolean => !!root.querySelector(sel) && !root.querySelector(sel)!.closest('[hidden]');
    // 보이는 차례 표(소스 글 시험이 근거 CSS를 고정): 판단 띠가 측정·재생·따라가기 띠보다 위
    for (const low of ['측정 띠', '재생 띠', '따라가기 띠']) put(BANDS, '보이는 차례(CSS — 판단 띠가 위)', ['판단 띠', low]);

    all('시작 화면');
    need(!(await app.openBuffer('bad.MPF', enc(''))), '빈 파일이 열리지 않음');
    await quiet();
    need(shown('.start-error'), '시작 화면 오류 띠');
    all('시작 화면 오류 띠');

    need(await app.openBuffer('part.MPF', enc(SIE)), 'Siemens 문서를 엶');
    need(await until(() => root.querySelectorAll('.notice-bar [data-notice]').length === 2 && !!root.querySelector('.mb-lock')), '판단 띠 둘·측정 도구 조각');
    api.togglePanel(false);
    await quiet();
    all('문서(판단 띠 둘)·패널 닫힘');
    api.togglePanel(true);
    api.setPanelTab('code');
    await quiet();
    need(shown('aside.panel > .play'), '패널 재생 칸');
    all('패널 열림(코드 탭)');
    api.stepMove(1);
    api.togglePanel(false);
    await quiet();
    need(shown('.view > .play-strip:not(.sim-steps)'), '재생 띠(한 이동 걷기·패널 닫힘)');
    all('한 이동 걷기·패널 닫힘(재생 띠)');
    api.togglePlay();
    need(app.state().playing, '재생 중');
    all('재생 중·패널 닫힘', TWO);
    api.togglePanel(true);
    all('재생 중·패널 열림', TWO);
    api.togglePlay();
    api.togglePanel(false);
    await quiet();

    tool('측정').click();
    await quiet();
    need(app.state().measuring, '측정 중');
    setForm(PHONE);
    need(shown('.view > .measure-bar') && shown('.view > .notice-bar'), '좁은 화면 측정 중 측정 띠 + 판단 띠');
    all('측정 중(판단 띠 둘)');
    tool('측정').click();
    await quiet();

    api.togglePanel(true);
    api.setPanelTab('sim');
    need(await until(() => !!root.querySelector('.panel-body section.prop-group')), '깎기 탭');
    await quiet();
    all('깎기 탭', TWO);
    api.setPanelTab('code');
    await quiet();

    // 단축키 창: 설정 메뉴 「키보드 단축키」로 열어 두 폭에서 줄 차례(= SHORTCUTS 자료 차례)
    root.querySelector<HTMLButtonElement>('.titlebar .menu-wrap > button')!.click();
    [...root.querySelectorAll<HTMLButtonElement>('.titlebar .menu > button')].find((b) => b.querySelector('span')?.textContent === '키보드 단축키')?.click();
    need(await until(() => !!document.querySelector('.sc-box')), '단축키 창');
    const rows = (): string[] => [...document.querySelectorAll('.sc-box dt')].map((dt) => clean(dt.textContent ?? ''));
    need(JSON.stringify(rows()) === JSON.stringify(SHORTCUTS.flatMap((g) => g.rows.map((r) => r.keys.join(' ')))), '단축키 창 줄 = SHORTCUTS 자료 차례');
    for (const f of TWO) {
      setForm(f);
      put('단축키 창 항목', f.name, rows());
    }
    setForm(WIDE);
    document.querySelector<HTMLButtonElement>('.sc-box .sc-close')?.click();
    await quiet();

    // 문서 종류(밀링 Siemens 방언 위에 Heidenhain·선반·판재)
    for (const [name, text, what] of DOCS) {
      need(await app.openBuffer(name, enc(text)), `${what} 문서를 엶`);
      api.togglePanel(true);
      await quiet();
      all(`${what} 문서·패널 열림`, TWO);
    }

    // 다섯 언어: 같은 칸은 처음 본 원문 열쇠로(패널 재생 칸은 언어를 바꾸면 다시 그려 그림 이름 열쇠)
    need(await app.openBuffer('part.MPF', enc(SIE)), 'Siemens 문서를 다시 엶');
    api.togglePanel(true);
    api.setPanelTab('code');
    api.stepMove(1);
    await quiet();
    dispose = await installLocalization(root);
    await quiet();
    const langs = (state: string): void => {
      for (const f of TWO) {
        setForm(f);
        snap(root, `${state}·패널 열림`, f);
        api.togglePanel(false);
        snap(root, `${state}·패널 닫힘(재생 띠)`, f);
        api.togglePanel(true);
      }
      setForm(WIDE);
    };
    langs('언어 메뉴를 단 뒤');
    for (const next of ['en', 'de', 'ja', 'zh-CN', 'ko']) {
      document.querySelector<HTMLButtonElement>(`.language-list [data-language="${next}"]`)?.click();
      need(await until(() => document.documentElement.lang === next), `언어 ${next}`);
      lang = next;
      await quiet();
      langs('언어 바꿈');
    }

    // 묶음이 모였는지(헛 통과 막기): 제목 막대·도구 막대·넘침 메뉴·메뉴 넷·패널 탭 줄·재생 묶음·측정 띠·상태 막대·단축키 창·3D 보기 띠
    for (const g of ['제목 막대', '도구 막대(남는 항목)', MOVED, '패널 탭 줄', PLAY, '측정 띠', '상태 막대', '단축키 창 항목', BANDS]) need(SEQ.has(g), `묶음 ${g}`);
    need([...SEQ.keys()].filter((g) => g.startsWith('메뉴 「')).length === 4, `펼침 메뉴 넷(${[...SEQ.keys()].filter((g) => g.startsWith('메뉴 「')).join('·')})`);
    need((SEQ.get(PLAY)?.size ?? 0) >= 2 && (SEQ.get(MOVED)?.size ?? 0) >= 2, '옮겨 담는 두 묶음이 두 꼴 이상');
    const found = [...late, ...audit()];
    expect([...bad, ...found], `차례 어김·이르지 못한 상태 ${bad.length + found.length}`).toEqual([]);
  });
});
