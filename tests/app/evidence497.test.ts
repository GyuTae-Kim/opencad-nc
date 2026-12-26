// @vitest-environment jsdom
/**
 * 497차: README 「사용자 결정 거리」 셋을 근거로 풀었다(사용자 지시 12-11 「근거는 찾아서 해결하고」).
 * - P 재생 단추 이름·눌림 — WAI-ARIA APG Button 패턴: 「it is critical the label on a toggle does not change when its state changes」,
 *   이름이 바뀌는 설계면 「the aria-pressed attribute would not be needed」. 두 재생 단추는 보이는 글(재생 ↔ 멈춤)을 이름이 따르므로(2.5.3)
 *   `aria-pressed`를 빼고, 도구 막대 재생의 켬 모양은 class `on`(같은 CSS 규칙 — 그림 그대로). 다른 켜고 끄는 도구는 토글 그대로.
 * - L 새 창 두 링크 예고 — WCAG 기법 G201 보기 1: 「The name or label that describes a control can include the warning about opening in a new window.」
 *   새 창일 때만 이름에 「(새 창)」(GitHub 늘 · 도구 링크는 독립 창만), 보이는 글은 이름 앞머리 그대로(2.5.3).
 * - H 머리글 단계 뜀 — W3C WAI 자습서 Headings: 「Skipping heading ranks can be confusing and should be avoided where possible」,
 *   「Headings are useful for labeling page regions.」 문서 패널(aside) 맨 앞에 화면 밖 자름 h2 「문서 패널」 — h1 → h2 → h3, 패널 묶음 h3은 그대로.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), rAF는 손으로 돌리는 줄, 기다림은 마감 시간 조건(ci-guard 13번 — 고정 시간 0),
 * 앱이 받는 조각은 미리(5번), 시계는 useSimTimers·setupFiles(18·19번).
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
    keyboardCursor = null;
    viewCubeRect = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      this.canvas.setAttribute('aria-label', '3D 보기');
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

import { translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 앱 시계를 시험 끝에 비운다(ci-guard 18번 — 깎기는 켜지 않는다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const enc = new TextEncoder();
const SA = '(display-mode: standalone)';
const PROG = ['G21 G90 G17', 'T1 M6', 'G0 X0 Y0 Z10', 'G1 Z-1 F100', 'G1 X10', 'G1 Y10', 'G1 X0', 'G0 Z10', 'M30'].join('\n');
const LANGS = ['en', 'de', 'ja', 'zh-CN'] as const;
const H1 = 'h1 「OpenCAD NC 뷰어」';
const PANEL_H2 = 'h2 「문서 패널」';

// ───────────────────────── 기다림·손으로 돌리는 rAF ─────────────────────────

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function runFrames(): void {
  for (let k = 0; k < 10 && frames.size; k++) {
    const now = [...frames.values()];
    frames.clear();
    const t = performance.now();
    for (const cb of now) cb(t);
  }
}
const until = async (ok: () => boolean, ms = 5000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    runFrames();
    await new Promise((r) => setTimeout(r));
  }
};
function setMode(alone: boolean): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: alone && q === SA, addEventListener: () => {}, removeEventListener: () => {} }));
}
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
async function openDoc(): Promise<NcViewerApp> {
  setMode(false);
  const app = makeApp();
  await until(() => app.state().ready);
  expect(await app.openBuffer('p.nc', enc.encode(PROG).buffer as ArrayBuffer)).toBe(true);
  await until(() => app.state().parsed && !app.state().busy);
  return app;
}

// ───────────────────────── 셈 ─────────────────────────

const clean = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
/** 숨음(hidden·aria-hidden·display none 안) — 화면 밖 자름은 보조 기술에 닿으므로 셈 안(headings332 꼴) */
function shown(el: Element): boolean {
  for (let e: Element | null = el; e; e = e.parentElement) {
    if (e.hasAttribute('hidden') || e.getAttribute('aria-hidden') === 'true' || (e as HTMLElement).style?.display === 'none') return false;
  }
  return true;
}
const levelOf = (el: Element): number => Number(el.getAttribute('aria-level') ?? /^h([1-6])$/.exec(el.localName)?.[1] ?? 2);
/** 보이는 머리글 차례 — 「hN 「글」」 */
const heads = (): Element[] => [...document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')].filter(shown);
const rows = (): string[] => heads().map((el) => `h${levelOf(el)} 「${clean(el.textContent)}」`);
/** 단계 뜀(앞보다 둘 이상 깊어짐) */
function jumps(): string[] {
  const hs = heads();
  const bad: string[] = [];
  for (let i = 1; i < hs.length; i++) if (levelOf(hs[i]!) > levelOf(hs[i - 1]!) + 1) bad.push(`h${levelOf(hs[i - 1]!)} 「${clean(hs[i - 1]!.textContent)}」 → h${levelOf(hs[i]!)} 「${clean(hs[i]!.textContent)}」`);
  return bad;
}
const playOf = (app: NcViewerApp): HTMLButtonElement => (app as unknown as { playBtn: HTMLButtonElement }).playBtn;
const link = (href: string): HTMLAnchorElement => document.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!;
const GITHUB = 'https://github.com/GyuTae-Kim/opencad-nc';
const TOOLS = 'https://gyutae-kim.github.io/opencad';

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  await loadPanelInfo();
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
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 800);
  frames.clear();
  localStorage.clear();
});
afterEach(() => {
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

describe('497차 P 재생 단추 — 이름이 보이는 글을 따르므로 눌림(aria-pressed) 없음(APG 토글 단추)', () => {
  it('P1 도구 막대 재생: 재생 중·멈춘 뒤 이름 「재생 멈춤」/「재생」, aria-pressed 없음', async () => {
    const app = await openDoc();
    const btn = playOf(app);
    app.togglePlay();
    const playing = `${btn.getAttribute('aria-label')}/${btn.getAttribute('aria-pressed')}`;
    app.togglePlay();
    const stopped = `${btn.getAttribute('aria-label')}/${btn.getAttribute('aria-pressed')}`;
    expect([playing, stopped]).toEqual(['재생 멈춤/null', '재생/null']);
  });

  it('P2 도구 막대 재생 켬 모양: 재생 중 class on, 멈춘 뒤 없음', async () => {
    const app = await openDoc();
    const btn = playOf(app);
    app.togglePlay();
    const playing = btn.classList.contains('on');
    app.togglePlay();
    expect([playing, btn.classList.contains('on')]).toEqual([true, false]);
  });

  it('P3 패널 재생: 보이는 글 「멈춤」/「재생」·class on 그대로, aria-pressed 없음', async () => {
    const app = await openDoc();
    app.togglePanel(true);
    await until(() => !!document.querySelector('.panel .play-btn'));
    const btn = document.querySelector<HTMLButtonElement>('.panel .play-btn')!;
    const look = (): string => `${clean(btn.textContent)}/${btn.classList.contains('on')}/${btn.getAttribute('aria-pressed')}`;
    app.togglePlay();
    const playing = look();
    app.togglePlay();
    expect([playing, look()]).toEqual(['멈춤/true/null', '재생/false/null']);
  });

  it('P4 styles.css: 도구 막대 눌림 꼴 규칙(보통·강제 색)에 .tbtn.on — 재생 켬 모양 그대로', () => {
    const css = readFileSync(join(ROOT, 'src/app/styles.css'), 'utf8');
    expect(css.match(/\.tbtn\[aria-pressed='true'\],\s*\.tbtn\.on\s*[{,]/g)?.length ?? 0).toBe(2);
  });

  it('P5 가드: 재생 밖 켜고 끄는 도구 막대 단추는 aria-pressed 그대로(토글)', async () => {
    const app = await openDoc();
    const btn = playOf(app);
    const others = [...document.querySelectorAll('.tbtn[aria-pressed]')].filter((b) => b !== btn);
    expect(others.length).toBeGreaterThan(0);
  });
});

describe('497차 L 새 창 두 링크 — 이름에 「(새 창)」(G201 보기 1)', () => {
  it('L1 보통 탭: GitHub 「GitHub(새 창)」·새 창·noopener, 도구 링크 「OpenCAD 도구」·같은 탭', async () => {
    setMode(false);
    const app = makeApp();
    await until(() => app.state().ready);
    const g = link(GITHUB);
    const t = link(TOOLS);
    expect([g.getAttribute('aria-label'), g.getAttribute('target'), /\bnoopener\b/.test(g.getAttribute('rel') ?? ''), t.getAttribute('aria-label'), t.getAttribute('target')]).toEqual([
      'GitHub(새 창)',
      '_blank',
      true,
      'OpenCAD 도구',
      null,
    ]);
  });

  it('L2 독립 창: 도구 링크 「OpenCAD 도구(새 창)」·새 창, GitHub 「GitHub(새 창)」', async () => {
    setMode(true);
    const app = makeApp();
    await until(() => app.state().ready);
    const g = link(GITHUB);
    const t = link(TOOLS);
    expect([t.getAttribute('aria-label'), t.getAttribute('target'), g.getAttribute('aria-label'), g.getAttribute('target')]).toEqual(['OpenCAD 도구(새 창)', '_blank', 'GitHub(새 창)', '_blank']);
  });

  it.each(LANGS)('L3 %s: 새 이름 둘이 한글 없이 옮겨짐', (lang) => {
    const out = ['GitHub(새 창)', 'OpenCAD 도구(새 창)'].map((s) => translate(s, lang));
    expect(out.filter((s) => /[가-힣]/.test(s))).toEqual([]);
  });

  it('L4 가드: 보이는 글은 그대로이고 이름이 그 글로 시작(2.5.3 이름 안 보이는 글)', async () => {
    for (const alone of [false, true]) {
      setMode(alone);
      const app = makeApp();
      await until(() => app.state().ready);
      for (const [href, label] of [
        [GITHUB, 'GitHub'],
        [TOOLS, 'OpenCAD 도구'],
      ] as const) {
        const a = link(href);
        expect(clean(a.querySelector('.lbl')?.textContent)).toBe(label);
        expect(a.getAttribute('aria-label')!.startsWith(label)).toBe(true);
      }
    }
  });
});

describe('497차 H 머리글 단계 뜀 — 문서 패널 맨 앞 화면 밖 h2(WAI 자습서 Headings)', () => {
  it('H1 문서·패널 정보 탭: 단계 뜀 0, h1 → h2 「문서 패널」 → 묶음 h3', async () => {
    const app = await openDoc();
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('info');
    await until(() => !!document.querySelector('.panel-body .prop-group h3'));
    expect({ jumps: jumps(), head: rows().slice(0, 2) }).toEqual({ jumps: [], head: [H1, PANEL_H2] });
  });

  it('H2 패널 공구 탭: 보이는 머리글 = h1 → h2 「문서 패널」 → 공구 준비표 묶음 h3(623차), 단계 뜀 0', async () => {
    const app = await openDoc();
    app.togglePanel(true);
    window.opencadApp!.setPanelTab('tools');
    await until(() => !!document.querySelector('.panel-body table.tools'));
    expect({ jumps: jumps(), rows: rows() }).toEqual({ jumps: [], rows: [H1, PANEL_H2, 'h3 「공구 준비표와 수명」', 'h3 「구멍마다의 공정 점검」'] });
  });

  it('H3 숨은 꼴: aside.panel 첫 자식이 h2 「문서 패널」(화면 밖 자름), aside 이름 그대로', async () => {
    await openDoc();
    const aside = document.querySelector('aside.panel')!;
    const first = aside.firstElementChild!;
    const style = first.getAttribute('style') ?? '';
    expect([first.localName, clean(first.textContent), /position:\s*absolute/.test(style), /clip/.test(style), aside.getAttribute('aria-label')]).toEqual(['h2', '문서 패널', true, true, '문서 패널']);
  });

  it('H4 가드 시작 화면(문서 없음): 단계 뜀 0, 「문서 패널」 머리글 안 보임(패널 숨음)', async () => {
    setMode(false);
    const app = makeApp();
    await until(() => app.state().ready);
    expect({ jumps: jumps(), panel: rows().includes(PANEL_H2) }).toEqual({ jumps: [], panel: false });
  });
});
