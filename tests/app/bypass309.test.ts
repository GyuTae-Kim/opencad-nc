// @vitest-environment jsdom
/**
 * 309차: 블록 건너뛰기 감사(WCAG 2.4.1 — 기법 G1 건너뛰기 링크·ARIA11 영역). 감사 표는 .runtime/r309/progress.md 표 A1·A2.
 * - 영역(header = banner·main·aside 「문서 패널」 = complementary·footer = contentinfo)은 화면 읽기 사용자의 건너뛰기 길이지만, 화면 읽기를 쓰지 않는 키보드 사용자에게는
 *   영역 사이를 옮길 키(F6 꼴)가 없어 문서를 열 때마다 제목 막대·도구 막대 칸을 Tab으로 하나씩 지나야 했다 — 쪽 맨 앞 「본문으로 건너뛰기」(초점이 갈 때만 보임)가 그 길.
 * - 실제 앱(jsdom): 넓은·좁은 꼴마다 문서 없음·문서·읽는 중에 Tab 차례(DOM 차례 — disabled·tabindex −1·[hidden]·inert·그 꼴 CSS가 숨기는 막대 단추 뺌)의 첫 칸이
 *   건너뛰기 링크이고, 누르면(Enter = click) 초점이 본문 첫 칸(시작 화면 열기 칸·3D 보기·읽는 중 「취소」 — 모두 main 안)으로 가며 주소(#)가 바뀌지 않는다.
 *   영역은 banner·main·contentinfo 하나씩(+ 패널을 열면 이름 있는 complementary·코드 찾기 search). 링크 없이 Tab만으로 본문 첫 칸까지의 수는 표에 적으려 console.info로만.
 * - 소스 글: 보이게 숨김 꼴(초점이 없을 때만 앱 알림 영역 LIVE_HIDDEN과 같은 1화소 자름 — 보통 화면·마우스·손가락 흐름 그대로), 사전 넷에 원문, 위 Tab 셈이 기대는 막대 숨김 규칙.
 * 어긴 것은 목록 전체를 메시지로. 뷰어 코어는 가짜, 해석은 워커와 같은 길(parseForView), 숨은·inert 칸은 초점을 받지 않는다(focus-rules.ts — 브라우저 꼴).
 * 기다림은 마감 시간 안 조건(DOM이 잇달아 조용할 때까지 — ci-guard 13번), 앱이 받는 조각은 미리(5번), 창 듣개·스텁·번역층은 시험 끝에 되돌린다(18·19번).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      // 코어 캔버스는 키보드 초점을 받는다(tabIndex 0 — focus-audit208 가짜와 같게)
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return null;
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
import { RecentStore } from '../../src/app/recent';
import { browserFocus, focused } from './focus-rules';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI) 가드 꼴: 깎기 탭 장면 올리기 시계를 시험 끝에 비운다(이 파일은 깎기를 켜지 않는다 — 새 시험 파일은 맨 위에 둔다)
useSimTimers();

const ROOT = join(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const SKIP_TEXT = '본문으로 건너뛰기';

// ───────────────────────── 소스 글 ─────────────────────────

const css = read('src/app/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
/** 그 선택자 규칙의 선언 글(@media 안팎 모두 — 빈칸을 하나로) */
const decls = (sel: string): string[] => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.trim() === sel).map((m) => m[2]!.replace(/\s+/g, ' ').trim());

describe('309차 소스 글 — 건너뛰기 링크를 숨기는 꼴·사전·Tab 셈이 기대는 막대 규칙', () => {
  it('초점이 없을 때만 앱 알림 영역(LIVE_HIDDEN)과 같은 1화소 자름, 바탕 규칙은 숨기지 않음, 사전 넷에 원문, 좁은·넓은 막대 숨김 규칙 그대로', () => {
    const bad: string[] = [];
    const live = /const LIVE_HIDDEN = '([^']+)'/.exec(read('src/app/app.ts'))?.[1];
    if (!live) bad.push('app.ts LIVE_HIDDEN(앱의 보이게 숨김 꼴)이 없음');
    const off = decls('.skip-link:not(:focus)');
    if (off.length !== 1) bad.push(`.skip-link:not(:focus) 규칙 ${off.length}개(1 — 초점이 없을 때만 자름)`);
    // 자리(position)는 바탕 규칙 몫 — 나머지 값은 알림 영역과 같다
    for (const kv of (live ?? '').split(';').filter((x) => x && !x.startsWith('position'))) {
      const [k, v] = kv.split(':') as [string, string];
      if (!off[0]?.includes(`${k}: ${v}`)) bad.push(`.skip-link:not(:focus)에 「${k}: ${v}」 없음`);
    }
    const base = decls('.skip-link');
    if (base.length !== 1 || !/position: absolute/.test(base[0] ?? '')) bad.push(`.skip-link 바탕 규칙 ${base.length}개·자리 「${base[0] ?? ''}」(absolute 하나 — 막대 칸 줄을 밀지 않음)`);
    if (/display: none|visibility: hidden|opacity: 0/.test(base.join(';'))) bad.push('.skip-link 바탕 규칙이 초점을 받아도 숨김(display·visibility·opacity)');
    for (const [sel, why] of [
      ['.toolbar .narrow-only', '넓은 화면 막대의 「보기 설정」'],
      ['.toolbar .wide-only', '좁은 화면 막대의 넓은 전용 단추'],
      ['#app.no-doc .toolbar', '좁은 화면 문서 없음 막대'],
    ] as const)
      if (!decls(sel).some((d) => /display: none/.test(d))) bad.push(`${sel} 숨김 규칙 없음(${why} — 이 파일의 Tab 셈이 기대는 꼴)`);
    for (const lang of ['en', 'ja', 'zh-CN', 'de']) {
      const v = (JSON.parse(read(`site/locales/${lang}.json`)) as Record<string, string>)[SKIP_TEXT];
      if (!v || /[가-힣]/.test(v)) bad.push(`${lang} 사전에 「${SKIP_TEXT}」 없음·한국어(${v ?? '-'})`);
    }
    expect(bad, `건너뛰기 링크 소스 글 어김 ${bad.length}`).toEqual([]);
  });
});

// ───────────────────────── 실제 앱(jsdom) ─────────────────────────

interface Form {
  readonly name: string;
  readonly narrow: boolean;
}
const WIDE: Form = { name: '넓은 화면 1280', narrow: false };
const NARROW: Form = { name: '좁은 화면 390', narrow: true };
/** 그 꼴에서 styles.css가 숨기는 막대 칸(위 소스 글 it이 그 규칙이 그대로인지 본다) */
const cssHidden = (f: Form): string => (f.narrow ? '.toolbar .wide-only, #app.no-doc .toolbar' : '.toolbar .narrow-only');
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]';
/** 본문 첫 칸: 시작 화면 열기 칸·3D 보기·패널 탭·코드 목록·읽는 중 「취소」 */
const BODY = '.start .dropzone, .v3d canvas, .panel-tab, .code-list, .busy-cancel';

/** Tab 차례(DOM 차례 — 브라우저처럼 막힌·tabindex −1·숨은·inert 칸과 그 꼴 CSS가 숨기는 막대 칸을 뺀다) */
function tabOrder(root: HTMLElement, f: Form): HTMLElement[] {
  const hide = cssHidden(f);
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && !el.closest('[hidden], [inert]') && !el.closest(hide));
}
const label = (el: Element): string => (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 24) || `${el.localName}.${[...el.classList].join('.')}`;

const ROLE: Readonly<Record<string, string>> = { header: 'banner', main: 'main', aside: 'complementary', footer: 'contentinfo', nav: 'navigation' };
/** 보이는 영역(landmark)과 이름 */
function landmarks(root: HTMLElement): string[] {
  const out: string[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('header, main, aside, footer, nav, section, [role]')) {
    if (el.closest('[hidden]')) continue;
    const named = el.getAttribute('aria-label') ?? (el.getAttribute('aria-labelledby') ? (document.getElementById(el.getAttribute('aria-labelledby')!)?.textContent ?? '') : '');
    const role = el.getAttribute('role') ?? (el.localName === 'section' ? (named ? 'region' : '') : (ROLE[el.localName] ?? ''));
    if (/^(banner|main|complementary|contentinfo|navigation|region|search|form)$/.test(role)) out.push(named ? `${role} 「${named}」` : role);
  }
  return out;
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

const PROG = ['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F600', 'G1 X10', 'G1 Y10', 'G0 Z5', 'M30', ''].join('\n');

let dispose: (() => void) | undefined;
/** 앱이 창에 단 듣개(시험 끝에 뗀다 — 앞 시험의 앱이 창 키를 받지 않게) */
const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  browserFocus();
  localStorage.clear();
  const add = window.addEventListener.bind(window) as (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => {
    if (fn) added.push([type, fn, opts]);
    add(type, fn, opts);
  }) as unknown as typeof window.addEventListener);
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

async function mount(f: Form): Promise<{ root: HTMLElement; app: NcViewerApp }> {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: f.narrow && /max-width/.test(q), addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
  vi.stubGlobal('innerWidth', f.narrow ? 390 : 1280);
  vi.stubGlobal('innerHeight', f.narrow ? 844 : 800);
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
  dispose = await installLocalization(root);
  await quiet();
  return { root, app };
}

describe('309차 실제 앱 — 쪽 첫 Tab은 건너뛰기 링크, 누르면 본문 첫 칸', () => {
  for (const f of [WIDE, NARROW])
    it(`${f.name}: 문서 없음·문서·읽는 중 — 첫 Tab은 「${SKIP_TEXT}」, 누르면 본문 첫 칸(main 안)·주소 그대로, 영역은 banner·main·contentinfo 하나씩(+ 패널 「문서 패널」)`, async () => {
      const { root, app } = await mount(f);
      const bad: string[] = [];
      const rows: string[] = [];
      const check = (state: string, target: string): void => {
        const order = tabOrder(root, f);
        const at = order.findIndex((el) => el.matches(BODY));
        const before = order.slice(0, Math.max(0, at)).filter((el) => !el.matches('a.skip-link'));
        const plain = order.filter((el) => !el.matches('a.skip-link'));
        const kinds = ['.start .dropzone', '.v3d canvas', '.panel-tab', '.code-list', '.busy-cancel'].map((s) => [s, plain.findIndex((el) => el.matches(s)) + 1] as const).filter(([, n]) => n > 0);
        rows.push(`${state}: 링크 없이 본문 첫 칸(${at >= 0 ? label(order[at]!) : '없음'})까지 Tab ${before.length + 1} [${kinds.map(([s, n]) => `${s} ${n}`).join(' · ')}] — 앞 칸 ${before.length}(${before.map(label).join('·')})`);
        const first = order[0];
        if (!first?.matches('a.skip-link')) return void bad.push(`${f.name} · ${state}: 쪽 첫 Tab이 건너뛰기 링크가 아님(「${first ? label(first) : '없음'}」) — 본문 첫 칸까지 Tab ${before.length + 1}`);
        if (first.textContent !== SKIP_TEXT) bad.push(`${f.name} · ${state}: 링크 글 「${first.textContent}」`);
        const hash = location.hash;
        first.focus();
        if (document.activeElement !== first) bad.push(`${f.name} · ${state}: 건너뛰기 링크가 초점을 받지 못함`);
        const go = first.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        if (go) bad.push(`${f.name} · ${state}: 누름의 기본 동작(주소 # 옮김)을 막지 않음`);
        if (location.hash !== hash) bad.push(`${f.name} · ${state}: 주소가 바뀜(${hash} → ${location.hash})`);
        const want = root.querySelector(target);
        const now = focused();
        if (!want || now !== want) bad.push(`${f.name} · ${state}: 누른 뒤 초점 「${now ? label(now) : '없음'}」 — 본문 첫 칸 ${target}이 아님`);
        else if (!want.closest('main')) bad.push(`${f.name} · ${state}: 본문 첫 칸 ${target}이 main 밖`);
      };
      const regions = (state: string, want: string[]): void => {
        const got = landmarks(root);
        if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${f.name} · ${state}: 영역 ${JSON.stringify(got)} — 기대 ${JSON.stringify(want)}`);
      };

      // 문서 없음(시작 화면): 본문 첫 칸은 열기 칸
      check('문서 없음', '.start .dropzone');
      regions('문서 없음', ['banner', 'main', 'contentinfo']);
      // 문서(패널을 연 채): 본문 첫 칸은 3D 보기
      if (!(await app.openBuffer('b309.nc', new TextEncoder().encode(PROG).buffer as ArrayBuffer))) bad.push('문서를 열지 못함');
      await quiet();
      window.opencadApp!.togglePanel(true);
      await quiet();
      check('문서', '.v3d canvas');
      // 코드 탭 찾기 칸 묶음(role=search — 하나뿐이라 이름 없이 지킴)도 영역
      // 512차: 패널은 이름 있는 region(main 안 complementary 0 — APG·axe best-practice). 전에는 complementary 「문서 패널」
      regions('문서·패널 열림', ['banner', 'main', 'region 「문서 패널」', 'search', 'contentinfo']);
      // 읽는 중 덮개(다시 읽기 — 덮는 칸은 inert): 본문 첫 칸은 「취소」
      const busy = app as unknown as { setBusy(stage: string | null, fraction?: number, name?: string): void };
      busy.setBusy('여는 중', 0.1, 'b309.nc');
      check('읽는 중', '.busy-cancel');
      busy.setBusy(null);
      await quiet();
      console.info(`309차 ${f.name} — ${rows.join(' / ')} · 머리글 ${[...root.querySelectorAll('h1, h2, h3')].filter((h) => !h.closest('[hidden]')).map((h) => `${h.localName} 「${label(h)}」`).join(' → ')}`);
      expect(bad, `건너뛰기 어김 ${bad.length}`).toEqual([]);
    });
});
