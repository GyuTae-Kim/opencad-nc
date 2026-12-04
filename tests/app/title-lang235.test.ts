// @vitest-environment jsdom
/**
 * 235차(WCAG 2.4.2 문서 제목·3.1.1 페이지 언어·3.1.2 부분 언어): 문서 제목은 지금 화면의 목적(연 문서 이름과 앱 이름)을 지금 화면 언어로,
 * html lang은 지금 화면 언어, 다른 언어로 쓴 부분(언어 이름)은 lang을 단다(.runtime/r235/progress.md 표와 같은 번호).
 * - 고친 것(새 원문 0, 사전 바꿈 0 — i18n.ts 번역층):
 *   T3c·e 다른 언어 화면에서 지금 문서와 같은 이름을 다시 열면 제목에 앱이 쓴 한국어 꼬리(「OpenCAD NC 뷰어」)가 남았다 — 제목 감시가 앱이 쓴 원문을 「원문을 옮긴 글」과 견주었는데,
 *   파일 이름이 든 문서 제목은 사전에 없어 옮겨도 원문 그대로라 같다고 보고 두었다.
 *   T9 한글 없는 다른 언어 제목이 쓰이면 감시가 그 글을 그대로 다시 써 끝없이 돌았다(리드 덧말 — STEP 249차 꼴).
 *   T8 첫 사전을 받지 못해 한국어로 선 다른 언어 쪽은 정적 쪽 제목이 그 언어로 남았다(사전이 없어 원문을 되찾지 못함).
 *   P5 언어 사전 받기 실패 알림의 언어 이름(그 언어로 쓴 이름)에 lang이 없었다.
 * - 새 쓰기 자리 막기는 소스 글로: src의 제목·lang 쓰기 줄은 모두 표(판정과 함께)에 들고 줄 수가 같아야 한다.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView — 234차 꼴). 독일어 사전은 받기를 실패시킬 수 있게 공장을 흉내 낸다(211차 꼴 — 이 파일에서 처음 받기 전에만).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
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
  return { FakeViewer, ctl: { failDe: false } };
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
// 독일어 사전 조각: ctl.failDe면 받지 못함(오프라인에서 새 판과 옛 캐시가 엇갈림 꼴)
vi.mock('../../site/locales/de.json', async (importOriginal) => {
  if (fake.ctl.failDe) throw new TypeError('Failed to fetch dynamically imported module: http://localhost/assets/de.js');
  return importOriginal();
});

import { languages } from '../../site/i18n-core.mjs';
import { APP_TITLE, NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';
import { loadPanelInfo } from '../../src/app/panel';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';

const ROOT = resolve(__dirname, '../..');
const META = JSON.parse(readFileSync(join(ROOT, 'site/metadata.json'), 'utf8')) as { title: string; siteName: string };
/** 사전(파일에서 바로 — 독일어 사전 공장 흉내를 거치지 않게) */
const dicts: Record<string, Record<string, string>> = {};
const T = (l: string, k: string): string => (l === 'ko' ? k : (dicts[l] ??= JSON.parse(readFileSync(join(ROOT, `site/locales/${l}.json`), 'utf8')))[k]!);
const PART = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F200\nG1 X20\nM30\n';
const enc = new TextEncoder();

// ───────────────────────── 소스 글: 제목·lang 쓰기 자리 ─────────────────────────
/** src(.ts)의 제목·lang 쓰기 줄: [파일, 줄 조각, 줄 수, 판정(progress.md 표 번호)] — 새 쓰기 자리가 생기면 판정과 함께 여기에 */
const WRITES: readonly (readonly [string, string, number, string])[] = [
  ['src/app/app.ts', 'document.title = `${isolateText(d.name)} - ${APP_TITLE}`;', 1, 'T3·T5 — 문서를 열면 「이름 - 앱 이름」 원문(앱 이름 꼬리는 번역층 제목 감시가 화면 언어로). 328차: 방향 글자·오른쪽 글자가 든 이름은 FSI…PDI로 가둠'],
  ['src/app/i18n.ts', 'document.title = titleText(titleSource);', 2, 'T2·T3c·T8·T9 고침 — 설치·언어 바꿈(metadata)과 제목 감시가 원문을 지금 언어로 한 번'],
  ['src/app/i18n.ts', 'document.documentElement.lang = language;', 1, 'L2~L5 — 설치·언어 바꿈(첫 사전을 받지 못하면 ko)'],
  ['src/app/i18n.ts', 'if (file.lang) el.lang = file.lang;', 1, 'P5 고침 — 파일 글 자리 마디에 그 글의 언어(언어 이름)'],
  ['src/app/keysnap.ts', 'this.lang = lang;', 1, '셈 밖 — 키보드 붙잡기 알림이 기억한 화면 언어(쪽 언어를 쓰지 않음)'],
];
const WRITE = /document\.title\s*=(?!=)|\.lang\s*=(?!=)/;
function grepSrc(re: RegExp): { file: string; line: string }[] {
  const out: { file: string; line: string }[] = [];
  const walk = (dir: string): void => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n.endsWith('.ts')) for (const line of readFileSync(p, 'utf8').split('\n')) if (re.test(line)) out.push({ file: relative(ROOT, p).split('\\').join('/'), line: line.trim() });
    }
  };
  walk(join(ROOT, 'src'));
  return out;
}

// ───────────────────────── DOM 도우미 ─────────────────────────
const until = async (ok: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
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
    mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    t = setTimeout(fin, quietMs);
    const cap = setTimeout(fin, 4000);
  });
/** 정적 쪽처럼 head에 제목 하나 */
function setTitle(text: string): void {
  document.head.innerHTML = '';
  const t = document.createElement('title');
  t.textContent = text;
  document.head.append(t);
}
function mount(): { root: HTMLElement; app: NcViewerApp } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { root, app: new NcViewerApp(root) };
}
let lang = 'ko';
async function switchTo(next: string): Promise<void> {
  document.querySelector<HTMLButtonElement>(`.language-list [data-language="${next}"]`)!.click();
  await until(() => document.documentElement.lang === next);
  lang = next;
  await quiet();
}
/** html lang과 제목이 지금 화면 언어(lang)와 그 제목인가 */
const check = (title: string, why: string): void => expect([document.documentElement.lang, document.title], why).toEqual([lang, title]);
/** 문서 제목 기준 값: 「이름 - {그 언어 앱 이름}」 */
const docTitle = (name: string): string => `${name} - ${T(lang, APP_TITLE)}`;

let dispose: (() => void) | undefined;
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각(깎기·정보 탭·3D 보기 위 UI·측정 도구·단축키 창)을 미리 받아 둔다(ci-guard 5번 — 234차 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
});
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  // 깎기 워커는 켜지 않는다(이 시험은 계산 없음) — 만들어져도 아무것도 하지 않는 칸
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
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  fake.ctl.failDe = false;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
});

describe('235차 문서 제목·페이지 언어·부분 언어(WCAG 2.4.2·3.1.1·3.1.2)', () => {
  it('다른 언어 쪽(/en/)에서 열고: 언어를 바꾼 뒤·문서를 연 뒤·같은 이름을 다시 연 뒤에도 제목은 「이름 - {그 언어 앱 이름}」, html lang은 그 언어 — 한글 없는 다른 언어 제목이 쓰여도 감시는 한 번 옮기고 멈춘다', async () => {
    const t0 = Date.now();
    expect(APP_TITLE).toBe(META.siteName);
    setTitle(T('en', META.title));
    history.replaceState(null, '', '/opencad-nc/en/');
    const { app, root } = mount();
    dispose = await installLocalization(root);
    lang = 'en';
    check(T('en', META.title), 'en 쪽 처음 열기(T1·T2·L2)');
    // P1: 언어 메뉴 항목은 그 언어로 쓴 이름에 lang(site-kit — 앱 밖 자리, 지킴만 본다)
    expect([...document.querySelectorAll<HTMLElement>('.language-list [data-language]')].map((b) => [b.lang, b.textContent])).toEqual(languages.map((l) => [l.code, l.label]));

    await switchTo('ja');
    check(T('ja', META.title), 'ja로 바꿈(L3)');
    // T9: 한글 없는 다른 언어 제목(en 쪽 제목)이 쓰이면 — 앞 꼴은 그 글을 그대로 다시 써 감시가 끝없이 돌았다(쓰기 기록 50에서 감시를 떼어 끊는다)
    let writes = 0;
    const cap = new MutationObserver((records) => {
      writes += records.length;
      if (writes > 50) {
        cap.disconnect();
        dispose?.();
        dispose = undefined;
      }
    });
    cap.observe(document.querySelector('title')!, { childList: true, characterData: true, subtree: true });
    document.title = T('en', META.title);
    await quiet();
    cap.disconnect();
    expect([writes <= 4, document.title], `T9 쓰기 ${writes}`).toEqual([true, T('ja', META.title)]);

    // T3b·c: 예제 열기, 같은 이름 다시(앞 꼴은 한국어 꼬리), 다른 이름, 그 이름 다시
    await switchTo('en');
    const open = async (name: string, text: string): Promise<void> => {
      expect(await app.openBuffer(name, enc.encode(text).buffer as ArrayBuffer), name).toBe(true);
      await quiet();
    };
    await open(NC_SAMPLE_NAME, ncSampleProgram());
    check(docTitle(NC_SAMPLE_NAME), 'en 예제 열기(T3b·T5)');
    await open(NC_SAMPLE_NAME, ncSampleProgram());
    check(docTitle(NC_SAMPLE_NAME), 'en 예제 다시 열기(T3c)');
    await open('part.nc', PART);
    check(docTitle('part.nc'), 'en 다른 이름(T3b)');
    await open('part.nc', PART);
    check(docTitle('part.nc'), 'en 같은 이름 다시(T3c)');
    // T3d·e: 연 뒤 언어를 바꾸고, 바꾼 뒤 같은 이름 다시
    for (const l of ['ja', 'zh-CN', 'ko']) {
      await switchTo(l);
      check(docTitle('part.nc'), `${l}로 바꿈(T3d)`);
      await open('part.nc', PART);
      check(docTitle('part.nc'), `${l} 같은 이름 다시(T3e)`);
    }
    expect(/[가-힣]/.test(T('zh-CN', APP_TITLE)) || /[가-힣]/.test(T('ja', APP_TITLE)) || /[가-힣]/.test(T('en', APP_TITLE))).toBe(false);
    console.info(`235차: 제목·lang × 네 언어 · 같은 이름 다시 열기 · 감시 고리 · ${Date.now() - t0} ms`);
  });

  it('첫 사전을 받지 못한 다른 언어 쪽(/de/): 한국어로 선 화면의 제목은 한국어 사이트 제목, 언어 사전 받기 실패 알림의 언어 이름은 lang="de" 마디 — 다시 시도 셈·바꾼 언어로 다시 옮김·받으면 닫힘은 그대로', async () => {
    fake.ctl.failDe = true;
    setTitle(T('de', META.title));
    history.replaceState(null, '', '/opencad-nc/de/');
    const { root } = mount();
    dispose = await installLocalization(root);
    lang = 'ko';
    check(META.title, 'de 쪽 — 사전을 받지 못해 한국어로 섬(T8·L4)');
    const errors = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.toasts > .toast.error')];
    const fail = (l: string): string => T(l, '{0}을(를) 불러오지 못했습니다.').replace('{0}', 'Deutsch');
    /** 알림 글(첫 마디)과 그 안 언어 이름 마디 */
    const seen = (t: HTMLElement): (string | null | undefined)[] => {
      const n = t.firstElementChild?.querySelector('[lang]');
      return [t.firstElementChild?.textContent, n?.getAttribute('lang'), n?.getAttribute('translate'), n?.textContent];
    };
    expect(errors().map(seen), '처음 실패 알림(P5)').toEqual([[fail('ko'), 'de', 'no', 'Deutsch']]);
    // 다시 시도(아직 받지 못함): 같은 글 알림 하나, 버튼은 「새로 고침」(214차 셈 — 열쇠는 이름 글)
    const first = errors()[0]!;
    first.querySelector<HTMLButtonElement>('.toast-act')!.click();
    await until(() => errors().length === 1 && errors()[0] !== first);
    await quiet();
    expect([errors().length, errors()[0]!.querySelector('.toast-act')?.textContent, ...seen(errors()[0]!)]).toEqual([1, '새로 고침', fail('ko'), 'de', 'no', 'Deutsch']);
    // 영어로 바꾸면 알림 글을 새 언어로 다시 옮겨도(202차 relangToasts) 이름 마디의 lang은 그대로
    await switchTo('en');
    check(T('en', META.title), 'en으로 바꿈(T8 — 앞 꼴은 독일어 쪽 제목이 남음)');
    expect(errors().map(seen), 'en 화면의 실패 알림').toEqual([[fail('en'), 'de', 'no', 'Deutsch']]);
    // 받을 수 있게 되면 메뉴로 다시 골라 받고 그 실패 알림은 닫힌다(214차 loadDone — 같은 열쇠)
    fake.ctl.failDe = false;
    await switchTo('de');
    check(T('de', META.title), 'de로 받음');
    expect(errors()).toHaveLength(0);
  });

  it('소스 글: src의 제목·lang 쓰기 줄은 모두 표에 들고 줄 수가 같다(새 쓰기 자리는 판정과 함께 표에)', () => {
    const found = grepSrc(WRITE);
    const stray = found.filter((s) => !WRITES.some(([f, snip]) => f === s.file && s.line.includes(snip)));
    expect(stray.map((s) => `${s.file}: ${s.line.slice(0, 120)}`)).toEqual([]);
    const off = WRITES.map(([f, snip, n]) => [f, snip, found.filter((s) => s.file === f && s.line.includes(snip)).length, n] as const).filter(([, , got, n]) => got !== n);
    expect(off).toEqual([]);
    expect(found.length).toBe(WRITES.reduce((a, [, , n]) => a + n, 0));
  });
});
