// @vitest-environment jsdom
/**
 * 298차: 설치 앱(홈 화면·독립 창 — display-mode: standalone · iOS navigator.standalone) 견딤. 그 창에는 주소창·뒤로 단추·새로 고침 띠가 없다.
 * 번호(L·T·F·E·C·N)는 .runtime/r298/progress.md (A) 표와 같다.
 * - 소스 글: 앱이 만드는 바깥 링크마다 target·rel, 「새로 고친 뒤」 안내 자리 표, 위·아래 가장자리에 붙는 칸의 안전 영역(고정 칸 표·독립 창 블록),
 *   매니페스트·메타 색과 테마 값·첫 그리기 전 테마.
 * - 실제 앱(jsdom): matchMedia `(display-mode: standalone)` 참 · `navigator.standalone` 참(iOS) 가짜로 앱을 세워 링크가 새 창으로 열리는지·설정 메뉴에
 *   「새로 고침」이 있고 누르면 다시 읽는지, 보통 탭(둘 다 거짓)은 그대로인지((바)), 열린 창에 둘째·셋째 파일이 오면(launchQueue — focus-existing) 뒤 파일이 이기는지(F2).
 * - (B) 워크플로: 실패한 실행에서만 도는 진단(작업 요약·아티팩트 7일)과, vitest github-actions 기본 보고기(실패 주석)를 끄는 reporters 설정이 없는지.
 * 고친 것: L1 도구 링크(독립 창이면 새 창), T1~T3 독립 창 설정 메뉴 「새로 고침」, E6 단축키 창 덮개의 안전 영역(독립 창 블록).
 * 어긴 것은 목록 전체를 메시지로. tests/를 훑는 가드(sim-timers262) 꼴로 맨 위 useSimTimers()(18번), 전역 가짜(matchMedia·launchQueue·navigator.standalone)·
 * 오류 듣개·jsdom 가상 콘솔 듣개는 시험·파일 끝에 되돌린다(19번 — 파일 끝 시계는 setupFiles). 기다림은 조건과 마감 시간으로(13번).
 */
import { File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync } from 'node:fs';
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
    current: unknown = null;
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
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return this.current;
    }
    setScene(s: unknown): void {
      this.current = s;
    }
    handleKey(): boolean {
      return false;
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
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
const SA = '(display-mode: standalone)';

// ───────────────────────── 소스 글 ─────────────────────────
interface CssRule {
  readonly sheet: string;
  readonly media: string;
  readonly sel: string;
  readonly body: string;
}
/** 주석을 뺀 CSS의 규칙(@media 한 깊이 — forced-colors259 꼴) */
function cssRules(sheet: string): CssRule[] {
  const css = read(sheet).replace(/\/\*[\s\S]*?\*\//g, '');
  const out: CssRule[] = [];
  let blocks = 0;
  for (const m of css.matchAll(/@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}|([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1] !== undefined) {
      blocks++;
      for (const r of m[2]!.matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.push({ sheet, media: norm(m[1]), sel: norm(r[1]!), body: norm(r[2]!) });
    } else out.push({ sheet, media: '', sel: norm(m[3]!), body: norm(m[4]!) });
  }
  if (blocks !== (css.match(/@media/g) ?? []).length) throw new Error(`${sheet}: @media 덩어리를 다 읽지 못함`);
  return out;
}
const SHEETS = ['src/app/styles.css', 'src/app/shortcuts.css'];
const RULES = SHEETS.flatMap(cssRules);
const rule = (sheet: string, media: string, sel: string): CssRule | undefined => RULES.find((r) => r.sheet === sheet && r.media === media && r.sel === sel);
/** 변수 값(:root 규칙 안 --이름: 값) */
const cssVar = (r: CssRule | undefined, name: string): string | undefined => new RegExp(`${name}: ([^;]+)`).exec(r?.body ?? '')?.[1]?.trim();

/** 앱 화면 링크 표: 독립 창에서 새 창으로 여는 꼴(늘 — 보통 탭도 새 창 / 독립 창만 — 보통 탭은 같은 탭) */
const LINKS: Readonly<Record<string, '늘' | '독립 창' | '쪽 안'>> = {
  toolsLink: '독립 창', // L1 같은 출처 도구 목록(앱 범위 밖) — 보통 탭은 같은 탭(261차 bfcache 되살림 설계)
  repoLink: '늘', // L2 GitHub
  skip: '쪽 안', // L3 309차 본문으로 건너뛰기(href '#' — 누름 기본 동작을 막고 본문 첫 칸에 초점, 주소·창을 떠나지 않음)
  to: '쪽 안', // L5 589차 여러 짝을 담은 종이의 첫 쪽 → 그 짝의 쪽(인쇄하는 글에만 있어 화면에서는 누를 수 없음, PDF 안 링크)
};
/** 「새로 고친 뒤」처럼 브라우저 띠(새로 고침)에 기대는 안내 글이 있는 자리(T1·T2) — 독립 창은 설정 메뉴 「새로 고침」이 그 길 */
// 498차: 그래픽 문맥을 끝내 되찾지 못할 때 할 일 안내(app.ts — 「페이지를 새로 고친 뒤 파일을 다시 여세요」, SKP 480과 같은 글)도 같은 판정 — 독립 창은 설정 메뉴 「새로 고침」
const RELOAD_TEXTS: readonly string[] = ['src/app/app.ts', 'src/app/core.ts', 'src/app/protocol.ts'];
/** 화면 위·아래에 고정(fixed)한 칸(인쇄·강제 색 덩이 밖)과 판정 */
const FIXED: Readonly<Record<string, string>> = {
  '.toasts': 'E4 아래 안전 영역',
  '.dropmask': 'E7 셈 밖 — 끄는 동안 그림만(누르기 없음)',
  '.language-control-floating': 'E8 셈 밖 — 제목 막대가 없을 때(앱이 서기 전)만',
  '.language-list': 'E9 site-kit 몫 — 언어 단추 아래 자리',
  '.sc-back': 'E6 독립 창 블록의 위·아래 안전 영역',
};

function srcLines(dir: string, files: string[]): { file: string; line: string }[] {
  return files.flatMap((f) =>
    read(`${dir}/${f}`)
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .map((line) => ({ file: `${dir}/${f}`, line })),
  );
}

describe('298차 (A) 독립 창 — 소스 글', () => {
  it('L·T 링크마다 독립 창에서 새 창(target _blank·rel noopener — 표의 꼴), 「새로 고친 뒤」 안내 자리는 표 그대로·독립 창 설정 메뉴에 「새로 고침」', () => {
    const bad: string[] = [];
    const app = read('src/app/app.ts');
    const urls = new Map([...app.matchAll(/^const (\w+_URL) = '([^']+)';$/gm)].map((m) => [m[1]!, m[2]!]));
    const lines = srcLines('src/app', readdirSync(join(ROOT, 'src/app')).filter((n) => n.endsWith('.ts')));
    const anchors = lines.filter((l) => /h\('a'/.test(l.line));
    const seen: Record<string, string> = {};
    for (const { file, line } of anchors) {
      const m = /const (\w+) = h\('a', \{ (.*)\}\);$/.exec(line.trim());
      if (!m) {
        bad.push(`${file}: 모르는 링크 꼴 「${line.trim().slice(0, 100)}」`);
        continue;
      }
      const [, name, attrs] = m as unknown as [string, string, string];
      // 589차: 인쇄하는 글 안의 링크(href `#set-pair-N`)도 쪽 안
      // 309차: 쪽 안 링크(href '#')는 독립 창에서도 떠나지 않는다 — 누름에서 기본 동작을 막는지는 bypass309가 본다
      if (/href: (?:'#'|`#)/.test(attrs)) {
        seen[name] = '쪽 안';
        continue;
      }
      const href = /href: (\w+)/.exec(attrs)?.[1];
      if (!href || !/^https?:/.test(urls.get(href) ?? '')) bad.push(`${name}: href ${href} — 바깥 주소 상수가 아님`);
      const always = /target: '_blank'/.test(attrs) && /rel: 'noopener'/.test(attrs);
      const alone = /target: alone && '_blank'/.test(attrs) && /rel: alone && 'noopener'/.test(attrs);
      seen[name] = always ? '늘' : alone ? '독립 창' : '없음';
    }
    if (JSON.stringify(seen) !== JSON.stringify(LINKS)) bad.push(`(가) 링크 꼴 ${JSON.stringify(seen)} — 표 ${JSON.stringify(LINKS)}(새 링크는 판정과 함께 표에)`);
    // 독립 창 판정: 표준 질의와 iOS navigator.standalone 둘 다
    if (!app.includes(`const alone = window.matchMedia?.('${SA}').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;`))
      bad.push('독립 창 판정 줄(display-mode standalone · navigator.standalone)이 없음');
    // T1~T3: 설정 메뉴 끝에 독립 창일 때만 「새로 고침」(다시 읽기)
    if (!/\.\.\.\(alone \? \[menuItem\('새로 고침', 'menuitem', \(\) => location\.reload\(\)\)\] : \[\]\)/.test(app)) bad.push('(마) 독립 창 설정 메뉴 「새로 고침」 줄이 없음');
    // 「새로 고친 뒤」 안내 자리(띠의 새로 고침에 기대는 글) — 새 자리는 판정과 함께 표에
    const relies = [...new Set(lines.filter((l) => /새로 고친 뒤|새로 고침하|주소창|주소 막대|뒤로 가기를/.test(l.line)).map((l) => l.file))].sort();
    if (JSON.stringify(relies) !== JSON.stringify(RELOAD_TEXTS)) bad.push(`(가) 띠에 기대는 안내 글 자리 ${JSON.stringify(relies)} — 표 ${JSON.stringify(RELOAD_TEXTS)}`);
    // T4·T5: 새 판 알림·조각 받기 실패는 앱 안 「새로 고침」 단추(289·214차)
    if (!/toast\('새 버전이 있습니다\.', 'info', 60_000, \{ label: '새로 고침', run:/.test(app)) bad.push('(마) 새 판 알림의 「새로 고침」 단추가 바뀜');
    if (!/\{ label: '새로 고침', run: \(\) => location\.reload\(\) \}/.test(read('src/app/dom.ts'))) bad.push('(마) 조각 받기 실패의 「새로 고침」 단추가 바뀜');
    expect(bad, `독립 창 링크·안내 어김 ${bad.length}`).toEqual([]);
  });

  it('E 화면 위·아래 가장자리: 고정 칸은 모두 표에, 붙은 띠는 안전 영역(제목 막대·상태 막대·좌우·알림·단축키 창 덮개) — 보통 탭 값은 그대로', () => {
    const bad: string[] = [];
    const fixed = RULES.filter((r) => r.media === '' && /(^|; )position: fixed(;|$)/.test(r.body)).map((r) => r.sel);
    if (JSON.stringify([...fixed].sort()) !== JSON.stringify(Object.keys(FIXED).sort())) bad.push(`고정 칸 ${JSON.stringify(fixed)} — 표 ${JSON.stringify(Object.keys(FIXED))}(새 칸은 판정과 함께)`);
    const has = (sheet: string, media: string, sel: string, want: string, what: string): void => {
      const r = rule(sheet, media, sel);
      if (!r?.body.includes(want)) bad.push(`(다) ${what}: ${sheet}${media ? ` ${media}` : ''} ${sel} 「${want}」 없음(있는 것 「${r?.body ?? '규칙 없음'}」)`);
    };
    const S = 'src/app/styles.css';
    const K = 'src/app/shortcuts.css';
    has(S, SA, '#app > .titlebar', 'padding-top: env(safe-area-inset-top, 0px)', 'E1 제목 막대(iOS 상태 막대 겹침)');
    has(S, SA, '#app > .titlebar', 'box-shadow: inset 0 env(safe-area-inset-top, 0px) 0 #232830', 'C3 상태 막대 띠를 어둡게');
    has(S, '', '.statusbar', 'padding: 0 10px env(safe-area-inset-bottom, 0px)', 'E2 상태 막대(홈 표시줄)');
    has(S, '', '#app', 'padding-left: env(safe-area-inset-left, 0px); padding-right: env(safe-area-inset-right, 0px)', 'E3 좌우 노치');
    has(S, '', '.toasts', 'bottom: max(calc(38px + env(safe-area-inset-bottom, 0px)), var(--toast-clear, 0px))', 'E4 알림 상자');
    has(K, SA, '.sc-back', 'padding-top: max(16px, env(safe-area-inset-top, 0px))', 'E6 단축키 창 머리(제목·닫기)');
    has(K, SA, '.sc-back', 'padding-bottom: max(16px, env(safe-area-inset-bottom, 0px))', 'E6 단축키 창 끝');
    // (바) 보통 탭: 덮개 바깥 규칙의 여백은 그대로
    has(K, '', '.sc-back', 'padding: 16px', '(바) 보통 탭 단축키 창 여백');
    expect(bad, `가장자리 어김 ${bad.length}`).toEqual([]);
  });

  it('C 매니페스트·메타: 독립 창·머리 색 = 어두운 제목 막대 색, 앱이 테마마다 theme-color를 제목 막대 색으로, 첫 그리기 전에 테마를 정한다', () => {
    const bad: string[] = [];
    const manifest = JSON.parse(read('site/manifest.webmanifest')) as Record<string, string>;
    const html = read('index.html');
    const dark = cssVar(rule('src/app/styles.css', '', ':root'), '--bg-title');
    const light = cssVar(rule('src/app/styles.css', '', ":root[data-theme='light']"), '--bg-title');
    const meta = /<meta name="theme-color" content="([^"]+)"/.exec(html)?.[1];
    const got = { display: manifest.display, theme: manifest.theme_color, background: manifest.background_color, meta };
    const want = { display: 'standalone', theme: dark, background: dark, meta: dark };
    if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`(라) 매니페스트·메타 ${JSON.stringify(got)} — ${JSON.stringify(want)}`);
    if (!read('src/app/app.ts').includes(`setAttribute('content', t === 'light' ? '${light}' : '${dark}')`)) bad.push(`(라) 앱 theme-color가 제목 막대 색(밝음 ${light}·어두움 ${dark})이 아님`);
    for (const re of [/viewport-fit=cover/, /<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" \/>/, /<meta name="apple-mobile-web-app-capable" content="yes" \/>/, /<meta name="mobile-web-app-capable" content="yes" \/>/])
      if (!re.test(html)) bad.push(`index.html ${re.source} 없음`);
    // C4: 머리 스크립트가 모듈보다 먼저 data-theme(흰 번쩍임 0)
    const at = html.indexOf("document.documentElement.setAttribute('data-theme', t)");
    if (at < 0 || at > html.indexOf('<script type="module"')) bad.push('(라) 첫 그리기 전 테마(머리 스크립트)가 모듈 앞에 없음');
    // F1·F2: 파일 연결은 창 하나(열린 창이 받는다)
    const site = read('tools/site.mjs');
    if (!/launch_type: 'single-client'/.test(site) || !/launch_handler: \{ client_mode: \['focus-existing', 'auto'\] \}/.test(site)) bad.push('(나) 파일 연결 창 하나(single-client·focus-existing)가 바뀜');
    expect(bad, `색·매니페스트 어김 ${bad.length}`).toEqual([]);
  });
});

// ───────────────────────── 실제 앱 ─────────────────────────
type Mode = 'standalone' | 'ios' | 'tab';
function setMode(mode: Mode): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: mode === 'standalone' && q === SA, addEventListener: () => {}, removeEventListener: () => {} }));
  if (mode === 'ios') Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
}
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const click = (el: Element): boolean => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
/** 설정 메뉴(테마 단추의 메뉴) 항목 */
const settingsItems = (): HTMLButtonElement[] => [...(document.querySelector('.theme-btn')?.closest('.menu-wrap')?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])];
/** 보이는 바깥 링크: [글, target, rel] */
const outLinks = (): [string, string, string][] =>
  [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) => !a.closest('[hidden]') && /^https?:/.test(a.getAttribute('href')!)).map((a) => [a.getAttribute('aria-label') ?? a.textContent ?? '', a.target, a.rel]);
/** 띠(주소창·뒤로·새로 고침)에 기대는 화면 글 */
const BAND = /주소창|주소 막대|새로 고침하|새로 고친 뒤|뒤로 가기/;
const bandTexts = (): string[] => {
  const out: string[] = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.parentElement && !n.parentElement.closest('[hidden], script, style') && BAND.test(n.textContent ?? '')) out.push(n.textContent!.trim());
  return out;
};

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 다시 읽기(location.reload) 셈 — jsdom은 탐색하지 않고 가상 콘솔에 「Not implemented: navigation」(swupdate289 꼴). 그 밖 글은 원래 듣개로 */
const reloads: string[] = [];
let forward: ((e: Error) => void)[] = [];
const onJsdom = (e: Error): void => {
  if (/navigation/.test(e.message)) reloads.push(e.message);
  else for (const f of forward) f(e);
};
type VirtualConsole = {
  on(t: string, f: (e: Error) => void): void;
  off(t: string, f: (e: Error) => void): void;
  listeners(t: string): ((e: Error) => void)[];
  removeAllListeners(t: string): void;
};
const vconsole = (globalThis as unknown as { jsdom?: { virtualConsole?: VirtualConsole } }).jsdom?.virtualConsole;
class IdleWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
  forward = vconsole?.listeners('jsdomError') ?? [];
  vconsole?.removeAllListeners('jsdomError');
  vconsole?.on('jsdomError', onJsdom);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  vconsole?.off('jsdomError', onJsdom);
  for (const f of forward) vconsole?.on('jsdomError', f);
  forward = [];
  delete (navigator as unknown as Record<string, unknown>).standalone;
  localStorage.clear();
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
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', IdleWorker);
  uncaught.length = 0;
  reloads.length = 0;
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete (navigator as unknown as Record<string, unknown>).standalone;
  document.body.innerHTML = '';
});

const PROG_A = 'G21 G90 G17\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y0\nG1 X20 Y10\nG0 Z5\nM30\n';
const PROG_B = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-2 F200\nG1 X40 Y0\nG1 X40 Y30\nG1 X0 Y30\nG1 X0 Y0\nG0 Z5\nG0 X0 Y0\nM30\n';
const handle = (name: string, text: string): { getFile(): Promise<File> } => ({ getFile: async () => new NodeFile([new TextEncoder().encode(text)], name) as unknown as File });

describe('298차 (A) 독립 창 — 실제 앱', () => {
  it.each([
    ['standalone', '표준 질의(display-mode: standalone)'],
    ['ios', 'iOS 홈 화면(navigator.standalone)'],
  ] as const)('L1·T1~T3 %s — %s: 바깥 링크는 모두 새 창, 설정 메뉴 끝 「새로 고침」은 다시 읽는다, 띠에 기대는 화면 글 0', async (mode, _label) => {
    const bad: string[] = [];
    setMode(mode);
    const app = makeApp();
    expect(await until(() => app.state().ready)).toBe(true);
    for (const [name, target, rel] of outLinks()) if (target !== '_blank' || !/\bnoopener\b/.test(rel)) bad.push(`(가) 링크 「${name}」 target ${target || '없음'} · rel ${rel || '없음'} — 같은 독립 창에서 열려 연 문서를 버림`);
    if (outLinks().length !== 2) bad.push(`바깥 링크 ${outLinks().length}개(2 — 도구·GitHub)`);
    const items = settingsItems();
    const last = items.at(-1);
    if (last?.textContent !== '새로 고침' || last.getAttribute('role') !== 'menuitem') bad.push(`(마) 설정 메뉴 끝 항목 「${last?.textContent ?? '없음'}」(「새로 고침」이어야 — ${items.map((b) => b.textContent).join('·')})`);
    else {
      click(last);
      expect(await until(() => reloads.length > 0, 300)).toBe(true);
      if (reloads.length !== 1) bad.push(`(마) 「새로 고침」 누름 다시 읽기 ${reloads.length}번(1)`);
    }
    // 첫 화면·문서를 연 화면 글에 띠에 기대는 안내 0
    bad.push(...bandTexts().map((t) => `첫 화면 띠 글 「${t}」`));
    await app.openBuffer('part.nc', new TextEncoder().encode(PROG_A).buffer as ArrayBuffer);
    expect(await until(() => app.state().parsed && !app.state().busy)).toBe(true);
    bad.push(...bandTexts().map((t) => `문서 화면 띠 글 「${t}」`));
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('N1 (바) 보통 탭(독립 창 아님): 도구 링크는 같은 탭(target 없음)·GitHub는 새 창, 설정 메뉴에 「새로 고침」 없음 — 고치기 전과 같다', async () => {
    const bad: string[] = [];
    setMode('tab');
    const app = makeApp();
    expect(await until(() => app.state().ready)).toBe(true);
    const got = outLinks().map(([n, t, r]) => `${n}|${t}|${r}`);
    // 497차(G201 보기 1): 새 창 링크 이름 끝에 「(새 창)」 — 보통 탭은 GitHub만 새 창이라 그것만
    if (JSON.stringify(got) !== JSON.stringify(['OpenCAD 도구||', 'GitHub(새 창)|_blank|noopener'])) bad.push(`보통 탭 링크 ${JSON.stringify(got)}`);
    const names = settingsItems().map((b) => b.textContent);
    if (JSON.stringify(names) !== JSON.stringify(['밝은 / 어두운 테마로 바꾸기', '3D 보기 밖에서도 한 글자 단축키(F·1~7·?)', '키보드 단축키?', '방문 통계 설정'])) bad.push(`보통 탭 설정 메뉴 ${JSON.stringify(names)}`);
    if (reloads.length) bad.push(`다시 읽기 ${reloads.length}`);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('F1·F2·F3 데스크톱 「연결 프로그램」: 독립 창이 열린 채 둘째·셋째 파일이 잇달아 오면(focus-existing — 같은 consumer) 마지막 파일이 이기고 앞 문서와 섞이지 않으며, 파일 없는 launch는 아무것도 바꾸지 않는다', async () => {
    const bad: string[] = [];
    setMode('standalone');
    let consumer: ((p: { files?: { getFile(): Promise<File> }[]; targetURL?: string }) => void) | null = null;
    vi.stubGlobal('launchQueue', { setConsumer: (fn: typeof consumer) => void (consumer = fn) });
    const app = makeApp();
    expect(await until(() => app.state().ready && consumer !== null)).toBe(true);
    if (!consumer) bad.push('launchQueue consumer를 걸지 않음');
    else {
      const take = consumer as (p: { files?: { getFile(): Promise<File> }[]; targetURL?: string }) => void;
      take({ files: [handle('first.nc', PROG_A)] });
      if (!(await until(() => app.state().docName === 'first.nc' && !app.state().busy))) bad.push(`F1 첫 파일이 열리지 않음(${app.state().docName} · ${app.state().error})`);
      const linesA = app.state().lines;
      // 열린 창에 둘이 잇달아 — 뒤가 이긴다(앞 열기는 차례로 버림)
      take({ files: [handle('second.nc', PROG_B)] });
      take({ files: [handle('third.nc', PROG_A)] });
      expect(await until(() => app.state().docName === 'third.nc' && !app.state().busy)).toBe(true);
      await new Promise((r) => setTimeout(r, 30));
      const s = app.state();
      if (s.docName !== 'third.nc' || s.lines !== linesA || s.busy || s.error) bad.push(`F2 열린 창의 둘째·셋째: 문서 ${s.docName} · 줄 ${s.lines}(${linesA}) · 덮개 ${s.busy} · 오류 ${s.error}`);
      if (document.title.indexOf('third.nc') !== 0) bad.push(`F2 창 제목 「${document.title}」`);
      // 파일 없이 주소만(앱 아이콘을 다시 누름 등)
      take({ targetURL: location.href });
      await new Promise((r) => setTimeout(r, 30));
      if (app.state().docName !== 'third.nc' || app.state().error) bad.push(`F3 파일 없는 launch 뒤 문서 ${app.state().docName} · 오류 ${app.state().error}`);
    }
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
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

describe('298차 (B) 실패 진단 — 워크플로 소스 글', () => {
  it('휴대폰 검사 두 작업 끝에 실패한 실행에서만 도는 진단(작업 요약에 도구·확인 기록 끝 줄, browser-check는 아티팩트 7일) — 진단만(명령·측정 0), vitest는 github-actions 기본 보고기 그대로', () => {
    const bad: string[] = [];
    const jobs = jobsOf(read('.github/workflows/mobile-validation.yml'));
    const onFail = (job: string): string[] => stepsOf(jobs[job] ?? '').filter((s) => /^\s+if: failure\(\)\s*$/m.test(s));
    const vm = onFail('validate-mobile');
    const bc = onFail('browser-check');
    if (vm.length !== 1 || !/>> "\$GITHUB_STEP_SUMMARY"/.test(vm[0] ?? '') || !(vm[0] ?? '').includes('"$RUNNER_TEMP"/bg/*.log')) bad.push(`validate-mobile 실패 진단 ${vm.length}단계 — 도구 기록 끝 줄을 작업 요약에 하나여야`);
    const summary = bc.find((s) => /\$GITHUB_STEP_SUMMARY/.test(s)) ?? '';
    if (!summary.includes('.runtime/performance/browser.txt') || !summary.includes('"$RUNNER_TEMP"/bg/*.log')) bad.push('browser-check 실패 진단: 확인 출력·도구 기록 끝 줄을 작업 요약에');
    const upload = bc.find((s) => /uses: actions\/upload-artifact@v6/.test(s)) ?? '';
    if (bc.length !== 2 || !/retention-days: 7\b/.test(upload) || !/include-hidden-files: true/.test(upload) || !/name: browser-check-failure/.test(upload)) bad.push(`browser-check 실패 진단 ${bc.length}단계 — 요약 하나·아티팩트(7일) 하나여야`);
    // 진단만: 실패 때 단계에 빌드·시험·재기 명령·시간 제한이 없다(덮는 일·측정 그대로)
    for (const s of [...vm, ...bc]) if (/\b(?:npm|npx|node|vitest|lighthouse|playwright-cli)\b|timeout-minutes/.test(s.replace(/^\s*-\s+name:.*$/m, ''))) bad.push(`진단 단계에 명령·시간 제한: ${s.trim().split('\n')[0]}`);
    // 그 밖 작업·워크플로에는 실패 때 단계 없음(덮는 일 그대로)
    const others = ['ci.yml', 'deploy.yml'].filter((f) => /if: failure\(\)/.test(read(`.github/workflows/${f}`)));
    if (others.length) bad.push(`실패 때 단계가 표 밖 워크플로에: ${others.join(', ')}`);
    // vitest: GITHUB_ACTIONS면 기본 보고기에 github-actions(실패 시험마다 파일·시험 이름 주석)가 붙는다 — reporters를 두면 빠지므로 두지 않는다
    for (const f of ['ci.yml', 'deploy.yml']) for (const l of read(`.github/workflows/${f}`).split('\n').filter((x) => /vitest run/.test(x))) if (/--reporter/.test(l)) bad.push(`${f}: vitest 줄에 --reporter 「${l.trim()}」`);
    if (/reporters?\s*:/.test(read('vite.config.ts'))) bad.push('vite.config.ts test에 reporters — github-actions 기본 보고기가 빠진다');
    expect(bad, `실패 진단 어김 ${bad.length}`).toEqual([]);
  });
});
