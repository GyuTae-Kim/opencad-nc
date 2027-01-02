// @vitest-environment jsdom
/**
 * 328차 (A) 파일 글 방향 가둠 감사(WCAG 1.3.2 의미 있는 차례 — 속임 이름(Trojan Source 계열)): 파일에서 온 글(파일 이름·공구 이름)이 오른쪽에서 왼쪽으로 쓰는
 * 글자나 눈에 안 보이는 방향 글자를 품어도 둘레 앱 글(「이름: 안내」·「이름 - 앱 이름」·「최근 문서에서 이름 지우기」·「이름 보이기」)의 차례를 바꾸지 않는지 실제 앱(jsdom)에서 본다.
 * 감사 표는 .runtime/r328/bidi-table.md와 같은 번호. 방향 글자는 모두 이스케이프로 적는다(ci-guard 15번).
 * - 이름: ① 아랍 글자, ② U+202E(덮어쓰기), ③ 닫지 않은 U+2067(가둠), ④ 짝 없는 U+2069 뒤 U+202E(248차 CSS 가둠을 새는 꼴), 견줌 ⓪ 왼쪽 글자뿐(글·속성 그대로).
 * - 마디(파일 글 칸 translate="no" — 248차 CSS unicode-bidi: isolate): 가둘 글이면 dir="auto"이고, 칸 밖 앱 글 자리의 열린 방향 글자 깊이 0
 *   (UAX #9 X1~X8 줄임 셈 — 칸은 브라우저가 CSS 가둠을 푸는 꼴대로 앞에 가둠 글자·뒤에 PDI를 넣어 센다). 이름 글자는 그대로 든다(지우지 않음).
 * - 속성·제목(CSS가 닿지 않음): 가둘 글이면 FSI(U+2068)…PDI(U+2069)로 감싸고 앞뒤 앱 글 자리 깊이 0, 왼쪽 글자뿐이면 그대로.
 * - 자리: 시작 화면 오류 칸·알림 상자(마디), 문서 제목·제목 막대·최근 문서 이름과 지우기 단추(제목·속성), 공구 표 보이기 단추(속성), 찾기 칸(친 글을 셈 글에 되풀이하지 않음).
 * - 정적 표: src/app 파일 글 자리 줄 수(주석 줄 뺌)와 고친 한곳(filetext.ts bidiEdges·isolateText, i18n.ts mixNodes·mixText, app.ts 문서 제목).
 * 뷰어 코어(WebGL)는 가짜, 해석 워커는 받은 요청을 진짜 해석(parseForView)으로 바로 답하는 가짜. 기다림은 마감 시간 안 조건으로(ci-guard 13번).
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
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

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});

import { APP_TITLE, NcViewerApp } from '../../src/app/app';
import { safeFileName } from '../../src/app/doc-late';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 앱을 만든 시험 파일의 장면 올리기 시계를 시험 끝에 비운다(sim-timers.ts — 이 파일은 깎기를 켜지 않지만 같은 꼴로)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 이름(방향 글자는 이스케이프) ─────────────────────────
const NAMES: readonly (readonly [label: string, name: string])[] = [
  ['⓪ 왼쪽 글자뿐', 'p328.nc'],
  ['① 아랍 글자', '\u0645\u062B\u0627\u0644.nc'],
  ['② U+202E 덮어쓰기', 'a\u202Egnp.nc'],
  ['③ 닫지 않은 U+2067', 'x\u2067y.nc'],
  ['④ 짝 없는 U+2069 뒤 U+202E', 'a\u2069\u202Eb.nc'],
];
/** 가둘 글(오른쪽 글자·방향 글자 — 앱 가늠과 따로 시험이 정한 범위) */
const RTL = /[\u0590-\u08FF\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const FSI = '\u2068';
const PDI = '\u2069';
/** 메시지용: 방향 글자를 이스케이프 글로 */
const show = (s: string): string => s.replace(/[\u0590-\u08FF\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, (c) => `\\u${c.charCodeAt(0).toString(16).toUpperCase()}`);
const PROG = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
/** 그릴 것이 없는 프로그램 — 「이름: 그릴 공구 경로를 찾지 못했습니다 …」(시작 화면 오류 칸·알림 상자) */
const EMPTY = 'G21 G90\nM30\n';
/** Siemens 이름 공구(T="이름" — 공구 번호 100000부터, 공구 표 보이기 단추 이름이 「이름 보이기」) */
const TOOLS = `%_N_T328_MPF\n${NAMES.map(([, n], i) => `T="${n}"\nM6\nG90 G0 X${i * 10} Y0 Z5\nG1 Z-1 F100\nG1 X${i * 10 + 5} Y5\n`).join('')}M30\n`;

// ───────────────────────── 방향 깊이 셈(UAX #9 X1~X8 줄임) ─────────────────────────
/**
 * 논리 차례 글의 자리(UTF-16)마다 그 글자에 걸린 열린 방향 글자 수: LRE·RLE·LRO·RLO는 쌓고, PDF는 맨 위가 가둠이 아니면 하나 닫고,
 * LRI·RLI·FSI는 가둠으로 쌓고, PDI는 열린 가둠이 있으면 그 가둠과 그 위를 함께 닫는다(없으면 버림). 깊이 넘침(125)은 셈 밖 — 시험 이름은 짧다
 */
function depths(s: string): number[] {
  const stack: boolean[] = [];
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x2069) {
      if (stack.includes(true)) {
        let top = stack.pop();
        while (top !== true) top = stack.pop();
      }
    } else if (c === 0x202c) {
      if (stack.length && !stack[stack.length - 1]) stack.pop();
    }
    out.push(stack.length);
    if (c >= 0x202a && c <= 0x202e && c !== 0x202c) stack.push(false);
    else if (c >= 0x2066 && c <= 0x2068) stack.push(true);
  }
  return out;
}
/** 요소의 논리 차례 글과 자리마다 앱 글인지 — 가두는 칸(translate="no" — 248차 CSS, dir 속성, bdi)은 앞에 FSI(dir="auto")·LRI, 뒤에 PDI를 넣어 센다 */
function logical(root: Element): { text: string; app: boolean[] } {
  let text = '';
  const app: boolean[] = [];
  const put = (s: string, isApp: boolean): void => {
    text += s;
    for (let i = 0; i < s.length; i++) app.push(isApp);
  };
  const walk = (n: Node, inFile: boolean): void => {
    if (n.nodeType === Node.TEXT_NODE) return put(n.nodeValue ?? '', !inFile);
    if (!(n instanceof Element)) return;
    const iso = n.matches('[translate="no"], [dir], bdi');
    if (iso) put(n.getAttribute('dir') === 'auto' ? FSI : '\u2066', false);
    for (const c of Array.from(n.childNodes)) walk(c, inFile || iso);
    if (iso) put(PDI, false);
  };
  for (const c of Array.from(root.childNodes)) walk(c, false);
  return { text, app };
}
/** 마디 자리: 이름 칸이 있고(글자 그대로), 가둘 글이면 dir="auto", 칸 밖 앱 글 자리 깊이 0 */
function nodeFaults(where: string, root: Element | null | undefined, name: string): string[] {
  if (!root) return [`${where}: 자리 없음`];
  const out: string[] = [];
  const cells = [...root.querySelectorAll('[translate="no"]')].filter((e) => (e.textContent ?? '').includes(name));
  if (!cells.length) out.push(`${where}: 이름 칸 없음(글 「${show(root.textContent ?? '')}」)`);
  for (const e of cells) {
    if ((e.getAttribute('dir') === 'auto') !== RTL.test(name)) out.push(`${where}: 이름 칸 dir ${e.getAttribute('dir')}(가둘 글이면 auto, 아니면 없음)`);
    if (!RTL.test(name) && e.textContent !== name) out.push(`${where}: 왼쪽 글자뿐인 이름 칸 글이 바뀜 「${show(e.textContent ?? '')}」`);
  }
  const { text, app } = logical(root);
  const d = depths(text);
  const bad = d.findIndex((x, i) => app[i] && x > 0);
  if (bad >= 0) out.push(`${where}: 앱 글 「${show(text.slice(bad, bad + 12))}…」이 파일 글 가둠 안(깊이 ${d[bad]} — 칸 밖으로 샘)`);
  return out;
}
/** 속성·제목 글: 왼쪽 글자뿐이면 앞 + 이름 + 뒤 그대로, 가둘 글이면 앞 + FSI … PDI + 뒤이고 이름 글자 그대로·앞뒤 앱 글 자리 깊이 0 */
function textFaults(where: string, got: string | null, name: string, pre: string, post: string): string[] {
  if (got === null) return [`${where}: 없음`];
  if (!RTL.test(name)) return got === pre + name + post ? [] : [`${where}: 「${show(got)}」(그대로 「${pre}${name}${post}」여야)`];
  const out: string[] = [];
  if (!got.startsWith(pre + FSI) || !got.endsWith(PDI + post) || !got.includes(name)) out.push(`${where}: FSI…PDI로 감싸지 않음 「${show(got)}」`);
  const d = depths(got);
  const bad = d.findIndex((x, i) => (i < pre.length || i >= got.length - post.length) && x > 0);
  if (bad >= 0) out.push(`${where}: 앱 글 자리 ${bad}(「${show(got.slice(bad, bad + 8))}」)가 파일 글 가둠 안(깊이 ${d[bad]})`);
  return out;
}

// ───────────────────────── 가짜 해석 워커(받은 요청을 진짜 해석으로 바로 답함) ─────────────────────────
interface Posted {
  type: string;
  id?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {}
  postMessage(msg: Posted): void {
    if (this.opts.name !== 'opencad-nc-parse' || msg.type !== 'open') return;
    setTimeout(() => {
      const result = parseForView(msg.name!, new Uint8Array(msg.bytes!), msg.nc ?? {}, () => {}, []);
      this.onmessage?.({ data: { id: msg.id, type: 'done', result } });
    }, 0);
  }
  terminate(): void {}
}

// ───────────────────────── 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const file = (name: string, text: string): File => new NodeFile([text], name) as unknown as File;
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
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
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  uncaught.length = 0;
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('328차 (나) 실제 앱: 방향 글자·오른쪽 글자가 든 이름이 둘레 앱 글의 차례를 바꾸지 않는다', () => {
  it('시작 화면 오류 칸·문서 제목·제목 막대·최근 문서(이름·지우기 단추)·알림 상자 — 이름 다섯(어긴 것 전체를 자리·이름과 함께)', async () => {
    const bad: string[] = [];
    for (const [label, name] of NAMES) {
      const app = makeApp();
      // 시작 화면 오류 칸(마디): 「이름: 그릴 공구 경로를 찾지 못했습니다 …」
      if (await app.openFile(file(name, EMPTY))) bad.push(`${label}: 그릴 것 없는 프로그램이 열림`);
      const err = document.querySelector('.start-error');
      bad.push(...nodeFaults(`${label} 시작 화면 오류 칸`, err && !(err as HTMLElement).hidden ? err : null, name));
      // 열기: 문서 제목(제목) · 제목 막대 이름(이름만 — flex 칸) · 최근 문서 줄 이름과 지우기 단추 title·aria-label(속성)
      if (!(await app.openFile(file(name, PROG)))) {
        bad.push(`${label}: 열리지 않음`);
        continue;
      }
      bad.push(...textFaults(`${label} 문서 제목`, document.title, name, '', ` - ${APP_TITLE}`));
      const doc = document.querySelector('.docname');
      if (doc?.textContent !== name) bad.push(`${label} 제목 막대: 「${show(doc?.textContent ?? '')}」(이름 그대로여야)`);
      const row = (): Element | undefined => [...document.querySelectorAll('.recent-list .recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === name);
      if (!(await until(() => !!row()))) bad.push(`${label} 최근 문서: 줄 없음`);
      else {
        const del = row()!.querySelector('.recent-del');
        for (const a of ['title', 'aria-label']) bad.push(...textFaults(`${label} 최근 문서 지우기 ${a}`, del?.getAttribute(a) ?? null, name, '최근 문서에서 ', ' 지우기'));
      }
      // 알림 상자(마디 — 문서가 있을 때 그릴 것 없는 프로그램)
      await app.openFile(file(name, EMPTY));
      const toast = [...document.querySelectorAll('.toasts > .toast')].find((t) => (t.textContent ?? '').includes(name));
      bad.push(...nodeFaults(`${label} 알림 상자`, toast, name));
    }
    expect([bad, uncaught], `방향 가둠 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  it('520차: 줄 바꿈이 든 이름 — 열리고, 칸에는 이름 글 그대로(브라우저는 빈칸으로 그림), 제목·지우기 단추·그림 저장 이름은 한 줄 글로 쓸 수 있다', async () => {
    const name = 'a\nb328.nc';
    const app = makeApp();
    expect(await app.openFile(file(name, EMPTY))).toBe(false);
    const cells = (root: Element | null | undefined): string[] => [...(root?.querySelectorAll('[translate="no"]') ?? [])].map((e) => e.textContent ?? '');
    expect(cells(document.querySelector('.start-error'))).toContain(name);
    expect(await app.openFile(file(name, PROG))).toBe(true);
    // document.title은 빈칸류를 빈칸 하나로 줄여 돌려준다(HTML)
    expect([document.title, document.querySelector('.docname')?.textContent]).toEqual([`a b328.nc - ${APP_TITLE}`, name]);
    const row = (): Element | undefined => [...document.querySelectorAll('.recent-list .recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === name);
    expect(await until(() => !!row())).toBe(true);
    expect(row()!.querySelector('.recent-del')!.getAttribute('aria-label')).toBe(`최근 문서에서 ${name} 지우기`);
    expect([safeFileName('a\nb328', '.png'), uncaught]).toEqual(['a_b328.png', []]);
  });

  it('공구 표 보이기 단추 aria-label(이름 공구 — 속성)·찾기 칸(친 글을 셈 글에 되풀이하지 않음)', async () => {
    const bad: string[] = [];
    const app = makeApp();
    const api = window.opencadApp!;
    expect(await app.openFile(file('tools328.mpf', TOOLS))).toBe(true);
    api.togglePanel(true);
    api.setPanelTab('tools');
    const body = (): HTMLElement | null => document.getElementById('panel-body');
    if (!(await until(() => body()?.dataset.tab === 'tools' && !!body()!.querySelector('button.toggle')))) bad.push('공구 탭이 그려지지 않음');
    for (const [label, name] of NAMES) {
      const eye = [...document.querySelectorAll('#panel-body button.toggle')].find((b) => (b.getAttribute('aria-label') ?? '').includes(name));
      bad.push(...textFaults(`${label} 공구 표 보이기 단추`, eye?.getAttribute('aria-label') ?? null, name, '', ' 보이기'));
      const cell = [...document.querySelectorAll('#panel-body td[translate="no"]')].find((td) => td.textContent === name);
      if (!cell) bad.push(`${label} 공구 표 이름 칸: 이름 그대로인 칸 없음`);
    }
    api.setPanelTab('code');
    if (!(await until(() => !!document.querySelector('.code-search input')))) bad.push('찾기 칸 없음');
    else
      for (const [label, name] of NAMES) {
        const input = document.querySelector<HTMLInputElement>('.code-search input')!;
        input.value = name;
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        const count = document.querySelector('.find-count');
        expect(await until(() => !!count?.textContent)).toBe(true);
        const shown = count?.textContent ?? '';
        if (shown.includes(name) || RTL.test(shown)) bad.push(`${label} 찾기 셈 글이 친 글을 되풀이 「${show(shown)}」`);
        if (input.value !== name) bad.push(`${label} 찾기 칸 글이 바뀜 「${show(input.value)}」`);
      }
    expect([bad, uncaught], `공구 표·찾기 칸 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([[], []]);
  });
});

// ───────────────────────── (가) 파일 글 자리 표 — 정적 셈 ─────────────────────────
/** 파일 글 자리 꼴이 든 코드 줄(주석 줄 뺌): 섞은 글 옮기기(mixText — 속성·알림 글, mixNodes·mixSpan·fileSpan — 마디), 파일 글 칸(translate), 문서 제목 */
const PLACE = /mixText\(|mixNodes\(|mixSpan\(|fileSpan\(|translate: |'translate', 'no'|document\.title = /;
/**
 * src/app 파일별 그 줄 수(.runtime/r328/bidi-table.md) — 새 자리가 생기면 가둠(마디 CSS·dir, 속성·제목 FSI…PDI)을 보고 표에.
 * 347차 panel-info.ts 13 → 14: 공구 표 줄 풍선 글(여러 파일 작업의 「처음 나온 줄 파일 · N」 — 속성이라 mixText가 FSI…PDI로 가둠)
 * 473차 app.ts 19 → 21: 「읽지 않은 파일」 알림의 까닭 두 줄(unreadWhy — 이진 글·읽기 실패 글, 머리와 같은 mixSpan 마디라 파일 글 칸 CSS가 가둠)
 * 유입 ④-1 app.ts 21 → 22: 링크 복사 실패 알림(링크 글 — mixSpan 마디, 파일 글 칸 CSS가 가둠). url-dialog.ts 2: 다른 사이트 확인 창 본문(사이트 이름 — mixSpan 마디)·
 *   주소 전체 칸(code translate=no — 주소는 왼쪽 글자뿐인 URL 꼴, 칸이 따로 줄). 유입 ④-2 share-file.ts 1: 공유용 HTML 저장 실패 알림(까닭 — mixSpan 마디)
 * 574차 export-data.ts 1: 표 CSV·깎은 모양 STL 저장 실패 알림(까닭 — mixSpan 마디, 공유용 HTML 꼴)
 * 575차 compare-ui.ts 6: 견주기 탭의 요약·오류·목록 줄·두 프로그램의 줄 원문과 알림 둘(모두 mixSpan·fileSpan 마디 — 파일 글 칸 CSS가 가둠)
 * 576차 compare-ui.ts 6 → 8: 찾지 못한 프로그램 이름·글이 같은데 다른 까닭 줄(mixSpan·fileSpan 마디). sim.ts 8 → 11: 자루·홀더 치수 표의 공구 이름 칸·닿은 줄 목록의 줄과 공구 이름(공구 표와 같은 꼴)
 * 577차 compare-ui.ts 8 → 9: 이름 줄의 섞은 글 칸(mixSpan — 판재 값 이름은 파일 글). compare-panel.ts 2: 견주지 못한 값 이름·고른 가공의 자리(mixSpan 마디). sheet.ts 4: 작업 시트의 경고 줄 이름(mixSpan)·
 *   공구 이름 같은 파일 글 칸(span translate=no)·문서 이름(h1 translate=no)·작업 파일 이름(mixSpan) — 시트는 앱 문서 안이라 같은 파일 글 칸 CSS가 가둠
 * 578차 compare-ui.ts 9 → 10: 견준 쪽에서 잇지 않은 파일 이름. compare-panel.ts 2 → 6: 여러 장 견주기의 상태 글·결과 알림·다른 판 줄·견주지 못한 파일 줄(모두 mixSpan 마디)
 * 580차 여러 장 견주기의 넷을 compare-set.ts로 옮김(compare-panel.ts 6 → 2) — 프로그램 여러 개도 같은 자리
 * 581차 export-data.ts 1 → 2: 견준 결과 CSV의 내용 칸(표 칸도 CSS가 없으니 속성처럼 mixText가 FSI…PDI로 가둠 — 오른쪽 글자·방향 글자가 든 파일 글에만 붙는다)
 * 582차 sim.ts 11 → 12: 깎기를 켤 때의 「고른 면 하나만 …」 알림(mixSpan 마디 — 앱 글과 수뿐이라 가둘 파일 글이 없음)
 * 583차 compare-set.ts 4 → 6: 짝짓지 못한 오류 알림·「옮기거나 이름이 바뀐 파일」 줄. folder.ts 3: 폴더에서 읽지 못한 것·폴더를 열지 못한 까닭·한 프로그램만 열었다는 알림(모두 mixSpan 마디)
 * 584차 compare-set.ts 6 → 7: 짝 고치기 칸의 파일 이름(option translate=no — 고르기 목록은 운영체제가 줄마다 따로 그린다). sheet.ts 4 → 5: 면마다의 가공 표의 공구 이름(mixSpan 마디)
 * 585차 compare-set.ts 7 → 9: 차례에 더한 파일의 줄(fileSpan 마디)과 「빼기」로 되돌아온 고를 것(option translate=no)
 * 586차 compare-set.ts 9 → 11: 고친 짝을 되살린 알림(앱 글과 수뿐)과 그 표를 읽지 못한 까닭의 알림(둘 다 mixSpan 마디). 얹지 않은 짝의 이름은 change 칸(이름마다 파일 글 마디)
 * 587차 compare-set.ts 11 → 12: 다른 파일로 옮긴 가공의 줄(자리와 내용 — 둘 다 mixSpan 마디, 이름마다 파일 글). export-data.ts 2 → 3: 그 줄의 CSV 내용 칸(581차와 같이 mixText가 가둠)
 * 588차 여러 짝을 한꺼번에 인쇄·저장: set-sheet.ts 8(첫 쪽의 짝 이름·부르는 파일·결과·싣지 못한 까닭·요약, 짝마다의 제목 둘, 옮긴 가공의 자리와 내용 — 모두 mixSpan 마디), compare-set.ts 12 → 14(고르는 상자의 짝 이름과 결과·만들지 못한 까닭의 알림), compare-ui.ts 10 → 12(인쇄하는 차이표의 요약과 차이 줄),
 *   export-data.ts 3 → 6(짝마다의 CSV — 581차와 같이 mixText가 가두고 text()가 싼다)
 * 589차 compare-set.ts 14 → 15: 짝이 없는 파일의 줄(이름은 fileSpan, 읽지 못한 까닭은 mixSpan 마디). export-data.ts 6 → 7: 그 줄의 CSV 내용 칸(581차와 같이 mixText가 가둠)
 * 598차 compare-set.ts 15 → 17: 정하지 못한 짝의 줄(두 파일의 이름과 까닭 — 둘 다 mixSpan 마디, 이름마다 파일 글)과 그 까닭에 드는 이름
 * 590차 shape-ui.ts 4: 깎은 모양 묶음의 상태 글(견주지 못한 까닭 — 앱 글)·모르는 것의 줄(공구 이름은 이름마다 파일 글)·자리의 줄(좌표)·알려 둘 것(모두 mixSpan 마디)
 * 559차 keysnap.ts 2 → 1: 가상 커서 알림의 고른 것 이름 두 줄을 한 함수로 모음(같은 mixText)
 * 595차 target-ui.ts 1 → 2: 견줄 부품 고르기의 부품 이름(고를 것 글 — mixText가 FSI…PDI로 가둠)
 * 596차 target-ui.ts 2 → 4: 나눌 자리의 줄과 고른 자리(줄 번호 · 그 줄의 글 · 공구 — 마디마다 mixSpan, 프로그램 글은 파일 글)와 이동이 없는 줄의 안내. notices.ts 3 → 4: 목표 모양을 둘 넘게 놓은 알림(이름마다 파일 글 — mixSpan 마디)
 * 597차 target-ui.ts 4 → 5: 목록의 물림을 읽지 못한 까닭(592차와 같은 꼴 — mixSpan 마디)
 * 601차 target-ui.ts 5 → 6: 더한 파일의 나눌 자리 목록의 이름(파일 이름 · 나눌 자리 — aria-label이라 mixText가 FSI…PDI로 가둠)
 * 605차 load-ui.ts 5: 한꺼번에 깎는 양의 공구 이름(translate=no 칸 — CSS 가둠)과 줄 이름(mixSpan 마디 — 파일 글은 bidiEdges), 나머지는 수와 좌표
 * 607차 load-ui.ts 5 → 6: 그 줄의 종이 꼴(작업 시트 — 같은 mixSpan 마디). sim.ts 12 → 13: 종이에 적는 깎은 값의 공구 이름(translate=no 칸)
 * 592차 target-ui.ts 1: 아래에서 깎는 프로그램을 읽지 못한 까닭(파일 이름은 파일 글, 까닭은 원문 — mixSpan 마디)
 * 608차 panel-info.ts 14 → 15 · sheet.ts 5 → 7: 프로그램이 적은 모서리 폭의 줄 이름(mixSpan 마디 — 여러 파일 작업이면 파일 이름이 든다)
 * 609차 panel-info.ts 15 → 16 · sheet.ts 7 → 8: 회전축이 이송을 묶는 줄의 이름(mixSpan 마디 — 같음)
 */
/**
 * 614차 sim.ts 13 → 14: 닿은 줄을 저장하지 못한 까닭(mixSpan 마디). touch-ui.ts 2 · turn-ui.ts 8: 닿은 줄과 놓은 고정구의 이름, 줄 이름, 공구 이름과 주석의 이름(제 칸 하나 · mixSpan 마디 · 칸 이름은 mixText가 가둠)
 * 616차 restart-ui.ts 4: 줄 이름과 읽지 못한 까닭(mixSpan 마디 — 더한 줄의 글은 제 칸 하나)
 * 617차 restart-ui.ts 4 → 5: 묻는 M 코드가 든 줄의 글(translate=no인 제 칸 하나). air-ui.ts 4: 허공을 지난 줄의 이름(mixSpan 마디)과 공구 이름(translate=no 칸)
 * 621차 replace-ui.ts 3: 줄 이름(mixSpan 마디), 바뀌는 줄의 앞뒤 글과 낱말이 다른 것(translate=no인 제 칸 하나). comp-ui.ts 2: 공구 이름(translate=no 칸), 옮길 수 없는 자리의 경고(mixSpan 마디)
 * 624차 place-ui.ts 9: 줄 이름과 읽지 못한 까닭(mixSpan 마디), 처음 줄과 새 줄의 글 · 넣은 코드 · 공구 번호 · 기계 이름(translate=no인 제 칸 하나)
 * 625차 join-ui.ts 18: 프로그램 이름 · 공구의 이름과 번호 · 처음 줄과 새 줄의 글 · 좌표계(translate=no인 제 칸 하나), 읽지 못한 까닭과 더하지 못한 알림(mixSpan 마디)
 * 626차 hole-ui.ts 6: 공구 · 프로그램의 이름과 치수(translate=no인 제 칸 하나), 줄 이름과 읽지 못한 까닭(mixSpan 마디). number-ui.ts 4: 처음 줄과 새 줄의 글(translate=no), 줄 이름과 까닭(mixSpan 마디). join-ui.ts 21 → 25(644차): 여러 자리에 놓을 프로그램의 이름 · 자리마다의 원점 표 · 이동 범위의 기계 이름(translate=no인 제 칸), sheet.ts 8 → 9: 자리마다의 원점. join-ui.ts 18 → 21: 고정구에 닿는 줄의 글 · 공구 번호 · 몇 번째 프로그램(translate=no인 제 칸 하나)
 * 630차 join-turn-ui.ts 14: 프로그램과 공구의 이름 · 처음 줄과 새 줄의 글 · 좌표계 · 자리와 보정의 번호(translate=no인 제 칸 하나), 읽지 못한 까닭과 더하지 못한 알림(mixSpan 마디)
 * 623차 kit-ui.ts 8: 줄 이름과 읽지 못한 까닭(mixSpan 마디), 공구 · 프로그램 · 재질의 이름과 치수(translate=no인 제 칸 하나)
 * 622차 port-ui.ts 4 → 9: 작업 시트에 싣는 줄 이름과 달라지는 곳의 수(mixSpan 마디), 컨트롤러의 이름과 체계(앱이 정한 영어, translate=no)
 * 620차 port-ui.ts 4: 줄 이름(mixSpan 마디)과 그 줄의 글(fileSpan — 제 칸 하나), 코드 · 대신 쓰는 코드 · 컨트롤러의 이름(앱이 정한 영어 · 숫자, translate=no)
 * 619차 reach-ui.ts 7 → 8(작업 시트의 기계 이름 — translate=no인 제 칸 하나). book-ui.ts 2: 이름 고르기(translate=no인 option)와 읽지 못한 까닭(mixSpan 마디). cond-ui.ts 15: 줄 이름(mixSpan 마디), 공구와 기준의 이름 · 회전수와 이송의 말(translate=no인 제 칸 하나)
 * 618차 reach-ui.ts 7: 줄 이름과 읽지 못한 까닭(mixSpan 마디), 원점 · 길이의 이름과 고른 기계의 이름(translate=no인 제 칸 하나)
 * 615차 turn-ui.ts 8 → 10: 많이 깎는 곳의 줄 이름(mixSpan 마디). edit-ui.ts 7: 줄 이름과 읽지 못한 까닭(mixSpan 마디 — 줄의 글은 제 칸 하나)
 * 613차 fixture-ui.ts 8: 고정구 파일의 이름(칸 이름 — aria-label이라 mixText가 FSI…PDI로 가둠, 읽지 못한 까닭 — mixSpan 마디, 묶음 제목과 목록은 제 마디 하나)
 * 627차 panel.ts 3 → 2 · panel-late.ts 1: 코드 줄을 옮김. unfold-ui.ts 6: 까닭의 줄과 M 코드의 줄 · 새 파일의 글(translate=no인 제 칸 하나), 줄 이름과 읽지 못한 까닭(mixSpan 마디)
 * 632차 sim.ts 14 → 15(길에 칠한 색의 눈금 — 파일 글이 아니라 셈한 값과 단위라 translate=no) · feeds-ui.ts 7: 까닭의 줄과 바뀐 줄의 글(translate=no인 제 칸 하나), 줄 이름과 재지 못한 까닭(mixSpan 마디)
 * 634차 power-ui.ts 13 · feeds-ui.ts 7 → 9 · turn-ui.ts 10 → 11: 공구 이름과 재료 · 기계의 이름, 앞 판의 파일 이름(translate=no인 제 칸 하나), 줄 이름과 재지 못한 까닭(mixSpan 마디), 셈한 값과 단위(파일 글이 아님)
 * 636차 gauge-ui.ts 8: 줄 이름(mixSpan 마디) · 공구 이름과 치수에 붙인 이름(translate=no인 제 칸) · 고르기의 글(data-i18n-skip — 공구 이름은 option 안이라 가둘 수 없고 그 줄에만 듦) · 읽지 못한 까닭. tour-ui.ts 7 → 10: 한 줄로 여럿을 뚫는 줄 · 높이를 낮추지 않은 줄 · 높이만 낮춘 줄의 줄 이름과 공구(같은 꼴)
 * 637차 finish-ui.ts 14: 공구 이름(translate=no인 제 칸), 줄 이름과 재지 못한 까닭(mixSpan 마디), 프로그램의 줄(code translate=no), 셈한 값과 단위(파일 글이 아님)
 * 635차 tour-ui.ts 7: 공구 이름(translate=no인 제 칸), 줄 이름과 읽지 못한 까닭(mixSpan 마디), 프로그램의 줄(code translate=no)
 */
// 638차 queue-ui.ts 8: 프로그램 · 공구 · 기계의 이름(translate=no인 제 칸)과 날짜(파일 글이 아님)
// 639차 cost-ui.ts: 프로그램 · 공구 · 재질 · 부품의 이름과 사용자가 적은 줄의 이름(translate=no인 제 칸), 셈한 값(파일 글이 아님). queue-ui.ts에 더한 고정구의 이름도 제 칸(있던 줄 안)
// 640차 swap-ui.ts: 문서와 공구의 이름, 사용자가 적은 가진 공구의 이름, 고친 줄의 앞뒤, 줄로 가는 이름(모두 translate=no인 제 칸). cost-ui.ts에 더한 것은 준비를 나눠 갖는 프로그램의 이름(제 칸)
// 641차 rest-ui.ts 9: 문서와 공구의 이름, 줄로 가는 이름(translate=no인 제 칸이나 mixSpan 마디), 셈한 값과 단위(파일 글이 아님). cost-order.ts 4: 담은 부품과 준비의 이름(사용자의 글 — translate=no인 제 칸)
// 642차 buy-ui.ts 6: 프로그램과 소재의 이름 · 통화 · 재질의 이름(translate=no인 제 칸). rest-ui.ts 9 → 10: 번호가 같은 공구의 이름(mixSpan 마디)
// 643차 check-ui.ts: 프로그램과 공구의 이름 · 보정 번호 · 본 때(mixSpan 마디나 translate=no인 제 칸). mix-ui.ts 4: 부품과 소재의 이름 · 통화(translate=no인 제 칸), 644차 4 → 6: 판의 남는 띠와 배치 표의 부품 이름(translate=no인 제 칸 · CSV의 파일 글 칸)
// 645차: 여러 자리 — 좌표계의 이름과 자리(seat-ui.ts · sheet.ts · 고른 자리의 이름 finish-ui.ts · gauge-ui.ts · sim.ts 고르기), 이동 범위의 원점 글(reach-ui.ts mixSpan 마디). 모두 translate=no인 제 칸이나 mixSpan 마디
// 646차 craft-ui.ts 4: 넣은 치수와 잰 치수의 칸, 그림의 번호(파일 글이 아님 — translate=no인 제 칸), 오류의 글(mixSpan 마디)
// 647차 craft-turn-ui.ts 4: 잰 치수의 칸, 그림의 번호(파일 글이 아님 — translate=no인 제 칸), 오류의 글(mixSpan 마디)
// 648차 craft-draw-ui.ts 8: 레이어의 이름과 파일의 이름(translate=no인 제 칸 — CSS가 가둠), 윤곽의 번호와 크기 · 도면의 자리 · 그림의 번호(파일 글이 아님), 오류의 글(mixSpan 마디)
// 650차 craft-turn-ui.ts 5: 모양에서 어긋난 자리(Z와 지름뿐 — translate=no인 제 칸). 651차 5 → 8: 깎지 못하고 남은 자리와 두께(좌표와 수뿐 — translate=no인 제 칸)
// 652차 craft-turn-ui.ts 8 → 10: 두 글이 도면보다 더 깎은 자리(Z와 지름뿐)와, 세팅 글의 상자. craft-two-ui.ts 2: 도면에 있는 곧은 원통들과 남은 데(좌표와 수뿐 — translate=no인 제 칸)
// 653차 craft-holes-ui.ts 7: 도면의 글(구멍에 붙은 글 · 잇지 못한 글 · 읽지 못한 낱말)과 원의 지름들, 나사의 이름, 표의 칸 — 모두 translate=no인 제 칸 하나. craft-ui.ts 4 → 6: 공구의 지름과 어긋난 구멍의 자리(수와 좌표뿐). craft-turn-ui.ts 10 → 11: 두 구멍이 뚫린 자리(Z뿐)
// 656차 craft-back-ui.ts 2: 숨은선 윤곽의 레이어 이름(translate=no인 제 칸 — CSS가 가둠), 번호와 자리(파일 글이 아님)
// 654차 craft-holes-ui.ts 7 → 6: 공구의 이름을 한 함수(toolTitle)로 모음. craft-flip-ui.ts 1: 뒤집기 앞뒤의 그림의 번호와 축의 이름(파일 글이 아님 — translate=no인 제 칸)
// 658차 sim.ts 17 → 18: T홈 커터의 공구 이름(translate=no인 제 칸)
// 657차 craft-letter-ui.ts 2: 글꼴에 없는 글자들, 거꾸로 읽히는 번호(사람이 넣은 글 — translate=no인 제 칸). sim.ts 16 → 17: 나사 밀의 공구 이름(translate=no인 제 칸)
// 659차 craft-hold-ui.ts 1: 자루와 홀더의 칸 앞에 적는 공구의 번호(translate=no인 제 칸)
// 660차 craft-job-ui.ts 3: 연 일감의 이름과 모르는 칸의 자리 · 값(translate=no인 제 칸), 오류의 글(mixSpan 마디). craft-sizes-ui.ts 12: 사람이 지은 열과 규격의 이름, 수와 공구의 번호(translate=no인 제 칸), 오류의 글
// 661차 craft-solid-ui.ts 4: 모형 파일의 이름(translate=no인 제 칸), 오류의 글(mixSpan 마디), 부품의 이름을 담은 고르는 칸, 그림의 번호(파일 글이 아님). craft-sizes-ui.ts 12 → 13: 식과 나온 값(translate=no인 제 칸)
// 662차 craft-scan-ui.ts 1: 표의 수 칸(translate=no — 파일 글이 아님). craft-sizes-ui.ts 13 → 14: 고르는 칸에 적을 수 있는 이름들(앱의 글 — translate=no인 제 칸)
// 661차 craft-ui.ts 6 → 7: 3D 모형의 셈의 %(수뿐 — 화면 읽기에는 감춘 제 칸)
const PLACES: Record<string, number> = { 'craft-job-ui.ts': 3, 'craft-solid-ui.ts': 4, 'craft-scan-ui.ts': 1, 'craft-sizes-ui.ts': 14, 'craft-hold-ui.ts': 1, 'craft-letter-ui.ts': 2, 'craft-back-ui.ts': 2, 'craft-draw-ui.ts': 8, 'craft-flip-ui.ts': 1, 'craft-holes-ui.ts': 6, 'craft-turn-ui.ts': 11, 'craft-two-ui.ts': 2, 'craft-ui.ts': 7, 'seat-ui.ts': 4, 'check-ui.ts': 17, 'mix-ui.ts': 6, 'buy-ui.ts': 6, 'rest-ui.ts': 10, 'cost-order.ts': 4, 'swap-ui.ts': 12, 'queue-ui.ts': 8, 'cost-ui.ts': 7, 'air-ui.ts': 4, 'app.ts': 22, 'book-ui.ts': 2, 'compare-panel.ts': 2, 'compare-set.ts': 17, 'compare-ui.ts': 12, 'comp-ui.ts': 2, 'cond-ui.ts': 15, 'doc-late.ts': 3, 'dom.ts': 5, 'edit-ui.ts': 7, 'export-data.ts': 7, 'feeds-ui.ts': 9, 'finish-ui.ts': 15, 'fixture-ui.ts': 8, 'folder.ts': 3, 'gauge-ui.ts': 9, 'i18n.ts': 5, 'hole-ui.ts': 6, 'join-turn-ui.ts': 14, 'join-ui.ts': 25, 'keysnap.ts': 1, 'kit-ui.ts': 8, 'load-ui.ts': 6, 'notices.ts': 4, 'number-ui.ts': 4, 'panel-info.ts': 16, 'power-ui.ts': 13, 'port-ui.ts': 9, 'panel.ts': 2, 'panel-late.ts': 1, 'place-ui.ts': 9, 'reach-ui.ts': 10, 'replace-ui.ts': 3, 'restart-ui.ts': 5, 'set-sheet.ts': 8, 'shortcuts.ts': 1, 'shape-ui.ts': 4, 'share-file.ts': 1, 'sheet.ts': 10, 'sim.ts': 18, 'target-ui.ts': 6, 'touch-ui.ts': 2, 'tour-ui.ts': 10, 'turn-ui.ts': 11, 'unfold-ui.ts': 6, 'url-dialog.ts': 2 };
/** 고친 한곳(파일 · 줄 조각 · 수) */
const FIXES: readonly (readonly [string, string, number])[] = [
  ['filetext.ts', 'export function bidiEdges(', 1],
  ['filetext.ts', 'export function isolateText(', 1],
  ['i18n.ts', 'isolateText(f.file)', 1],
  ['i18n.ts', 'bidiEdges(file.file)', 1],
  ['i18n.ts', "el.dir = 'auto'", 1],
  ['app.ts', 'document.title = `${isolateText(d.name)} - ${APP_TITLE}`;', 1],
];

describe('328차 (가) 파일 글 자리 표 — 정적 셈', () => {
  it('src/app 파일 글 자리 줄 수가 표와 같고, 고친 한곳이 있고, 248차 CSS 가둠(파일 글 칸)이 그대로다', () => {
    const bad: string[] = [];
    const code = (f: string): string[] => read(`src/app/${f}`).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
    const got: Record<string, number> = {};
    for (const f of readdirSync(join(ROOT, 'src/app')).filter((x) => x.endsWith('.ts')).sort()) {
      const n = code(f).filter((l) => PLACE.test(l)).length;
      if (n) got[f] = n;
    }
    for (const f of new Set([...Object.keys(PLACES), ...Object.keys(got)])) if ((got[f] ?? 0) !== (PLACES[f] ?? 0)) bad.push(`${f}: 파일 글 자리 줄 ${got[f] ?? 0}(표 ${PLACES[f] ?? 0}) — 새 자리면 가둠을 보고 표에`);
    for (const [f, snip, n] of FIXES) {
      const c = code(f).filter((l) => l.includes(snip)).length;
      if (c !== n) bad.push(`${f}: 「${snip}」 ${c}(표 ${n})`);
    }
    if (!/\[translate=(['"])no\1\]\s*\{[^}]*unicode-bidi:\s*isolate/.test(read('src/app/styles.css'))) bad.push('styles.css: 파일 글 칸 CSS 가둠(248차) 없음');
    expect(bad, `파일 글 자리 표 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });
});
