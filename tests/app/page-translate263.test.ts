// @vitest-environment jsdom
/**
 * 263차: 브라우저 쪽 번역(Chrome·Edge 「이 페이지 번역」) 견딤. 앱은 다섯 언어를 스스로 내지만 그 밖 언어 사용자는 브라우저 번역을 켠다 —
 * 번역기는 글 마디를 `<font style="vertical-align: inherit;"><font …>번역 글</font></font>`로 바꿔 넣고 원래 마디는 DOM에서 떨어진다.
 * 이 파일의 번역 흉내(pageTranslator)는 그 꼴을 따른다: translate="no"·notranslate 칸 밖, 글자가 든 글 마디를 두 겹 font로 바꾸고,
 * 그 뒤 DOM에 새로 들어온 글도 옮기며(번역기는 바뀐 화면도 따라 옮긴다), 제 font 안 글을 남이 바꾸면 그 글을 다시 옮긴다(되부름 셈 — 한도에서 멈춤).
 * (가) 번역을 켠 뒤 앱이 고치는 살아 있는 글(재생 한 걸음의 시간·이동 상태·고른 것·아래 띠)이 보이는 글에 새 값으로 있다
 *     (쥔 글 마디의 data만 바꾸면 떨어진 마디라 화면에 옛 글이 남는다 — 흉내가 그 꼴을 잡는지 대조 칸으로 함께 본다)
 * (나) 번역기가 앱이 받은 다른 언어 사전과 같은 낱말로 옮기면(독일어 사전을 받은 뒤 영어 화면을 독일어로 번역) 앱 번역층이 그 font 안 글을
 *     원문으로 거꾸로 찾아 화면 언어로 되돌리고 번역기가 다시 옮기며 서로 되불렀다 — 번역층은 번역기가 넣은 font 안 글을 옮기지 않는다(263차 고침)
 * (다) 번역되면 뜻이 깨지는 글(코드 목록 줄 글 — G-code·Heidenhain 낱말·주석, 제목 막대 파일 이름)은 translate="no"(263차 고침)
 * (마) 264차: 번역기는 옮긴 뒤 `<html lang>`을 옮긴 언어(vi 등 — 앱 사전에 없음)로 바꾼다. 앱이 그 값을 화면 언어로 읽으면 측정 글상자(캔버스)·가상 커서 알림이
 *     한국어 원문, 최근 문서 시각이 그 언어 꼴, 단축키 창이 열린 동안 온 알림을 빠뜨리고 알림 칸을 통째로 다시 넣었다 — 앱은 번역층이 정한 언어를 읽는다(264차 고침)
 * 번역을 켜지 않은 보통 화면은 font가 없고 앱 번역층이 그대로 옮긴다.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView — i18n-live201.test.ts 꼴).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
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

import * as core from 'opencad-viewer3d';
import { catalogs, normalize, translate } from '../../site/i18n.mjs';
import { NcViewerApp } from '../../src/app/app';
import { putLive } from '../../src/app/dom';
import { fmtInt } from '../../src/app/format';
import { installLocalization } from '../../src/app/i18n';
import { KeySnap, type KeySnapHost } from '../../src/app/keysnap';
import { measureLabelFormat } from '../../src/app/measure-label';
import { MeasureLock, UNLOCK_SAID } from '../../src/app/measure-lock';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore, formatRecentTime } from '../../src/app/recent';
import { openShortcutsDialog } from '../../src/app/shortcuts';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 18번(262차 공용 규칙): 깎기 탭은 켜지 않지만 앱을 만드는 파일 — 늦은 장면 올리기 시계가 파일 끝 뒤에 남지 않게 같은 도우미를 부른다
useSimTimers();

/** jsdom의 원래 관찰자(번역 흉내·조용함 기다림은 이것 — 앱이 만든 관찰자만 센다) */
const NativeMO = globalThis.MutationObserver;
/** 앱이 만든 관찰자의 부름 수(beforeEach에서 전역 관찰자를 세는 꼴로 바꾼 뒤 installLocalization이 만든 것) */
let appCalls = 0;

/** 번역 흉내가 넣는 표시(번역 글처럼 — 화면에서 원래 글 앞에 붙는다) */
const VI = '‹vi›';
const DE = '‹de›';
const strip = (s: string | null | undefined): string => (s ?? '').split(VI).join('').split(DE).join('');

interface PageTranslator {
  /** 제 font 안 글을 남이 바꿔 다시 옮긴 수(한도를 넘으면 더 옮기지 않고 세기만) */
  readonly again: number;
  /** 제 font 안 글 가운데 남이 바꾼 채 남은 것(번역기 글이 아닌 것) */
  reverted(): string[];
  /** 옮긴 글 마디 수 */
  readonly wrapped: number;
  /** 제 font 안 글(지금 붙어 있는 것) */
  texts(): string[];
  stop(): void;
}

/**
 * 브라우저 쪽 번역 흉내: 지금 화면을 옮기고 그 뒤 들어오는 글도 옮긴다. tr은 글 하나를 옮기는 함수(앞뒤 빈칸은 그대로).
 * translate="no"·notranslate·script·style·textarea 안과 글자가 없는 글(수·기호만)은 옮기지 않는다
 */
function pageTranslator(tr: (core: string) => string, cap = 40): PageTranslator {
  const ours = new WeakSet<Node>();
  const written = new Map<Text, string>();
  let again = 0;
  let wrapped = 0;
  const move = (s: string): string => {
    const lead = s.match(/^\s*/)![0];
    const trail = s.slice(lead.length).match(/\s*$/)![0];
    return lead + tr(s.slice(lead.length, s.length - trail.length)) + trail;
  };
  const eligible = (t: Text): boolean =>
    !!t.parentElement && !ours.has(t.parentElement) && !t.parentElement.closest('[translate="no"], .notranslate, script, style, textarea') && /\p{L}/u.test(t.data);
  const wrap = (t: Text): void => {
    const outer = document.createElement('font');
    const inner = document.createElement('font');
    outer.setAttribute('style', 'vertical-align: inherit;');
    inner.setAttribute('style', 'vertical-align: inherit;');
    const n = document.createTextNode(move(t.data));
    inner.append(n);
    outer.append(inner);
    ours.add(outer);
    ours.add(inner);
    written.set(n, n.data);
    wrapped++;
    t.replaceWith(outer);
  };
  const walk = (root: Node): void => {
    if (root.nodeType === Node.TEXT_NODE) {
      if (eligible(root as Text)) wrap(root as Text);
      return;
    }
    if (!(root instanceof Element) || ours.has(root)) return;
    const found: Text[] = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (eligible(n as Text)) found.push(n as Text);
    found.forEach(wrap);
  };
  const mo = new NativeMO((records) => {
    const seen = new Set<Node>();
    for (const r of records) {
      if (r.type === 'characterData') {
        const t = r.target as Text;
        if (!t.isConnected || seen.has(t)) continue;
        seen.add(t);
        const mine = written.get(t);
        if (mine === undefined) {
          if (eligible(t)) wrap(t);
        } else if (t.data !== mine) {
          // 번역기는 바뀐 글을 다시 옮긴다(한도까지 — 그 뒤는 세기만)
          if (++again <= cap) written.set(t, (t.data = move(t.data)));
        }
        continue;
      }
      for (const n of Array.from(r.addedNodes)) {
        if (!n.isConnected || seen.has(n) || ours.has(n)) continue;
        seen.add(n);
        walk(n);
      }
    }
  });
  walk(document.body);
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  return {
    get again() {
      return again;
    },
    get wrapped() {
      return wrapped;
    },
    reverted: () => [...written].filter(([t, w]) => t.isConnected && t.data !== w).map(([t, w]) => `${t.parentElement?.closest('[class]')?.className ?? '?'}: 「${t.data}」 ≠ 번역기 글 「${w}」`),
    texts: () => [...written].filter(([t]) => t.isConnected).map(([t]) => t.data),
    stop: () => mo.disconnect(),
  };
}

/** DOM이 잇달아 세 번 조용할 때까지(마감 시간 안 — 13번) */
async function quiet(ms = 5000): Promise<void> {
  let n = 0;
  const mo = new NativeMO((r) => {
    n += r.length;
  });
  mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
  const end = Date.now() + ms;
  try {
    let still = 0;
    let last = -1;
    while (still < 3) {
      if (Date.now() > end) throw new Error('DOM이 조용해지지 않음');
      await new Promise((r) => setTimeout(r, 0));
      if (n === last) still++;
      else {
        still = 0;
        last = n;
      }
    }
  } finally {
    mo.disconnect();
  }
}

const PROGRAM = ['%', 'O1000 (ROUGH POCKET)', 'G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F200 (PLUNGE)', 'G1 X10', 'G1 Y10', 'G1 X0', 'M30', '%', ''].join('\n');
const NAME = 'rough pocket.nc';
const enc = new TextEncoder();

let dispose: (() => void) | undefined;
let translator: PageTranslator | undefined;
beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각(정보 탭·3D 보기 위 UI·측정 도구)을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
});
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  appCalls = 0;
  vi.stubGlobal('MutationObserver', function (cb: MutationCallback) {
    return new NativeMO((r, o) => {
      appCalls++;
      cb(r, o);
    });
  } as unknown as typeof MutationObserver);
  localStorage.clear();
});
afterEach(() => {
  translator?.stop();
  translator = undefined;
  dispose?.();
  dispose = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

/** 마지막으로 연 앱(264차 (마) — 최근 문서 다시 그리기) */
let lastApp: NcViewerApp | undefined;
/** 영어 화면 앱에 예제 프로그램을 열고 패널 코드 탭(recent — 최근 문서 저장소) */
async function openApp(recent = new RecentStore(memoryBackend())): Promise<HTMLElement> {
  history.replaceState(null, '', '/opencad-nc/en/');
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = (lastApp = new NcViewerApp(root, { recent }));
  dispose = await installLocalization(root);
  expect(await app.openBuffer(NAME, enc.encode(PROGRAM).buffer as ArrayBuffer)).toBe(true);
  const api = window.opencadApp!;
  api.togglePanel(true);
  api.setPanelTab('code');
  await quiet();
  return root;
}

describe('263차: 브라우저 쪽 번역(font 두 겹으로 글 마디를 바꿔 넣음)을 켠 화면', () => {
  it('(다) 코드 목록 줄 글·제목 막대 파일 이름은 translate="no"라 번역기가 건드리지 않고 앱 글은 옮겨진다 — 번역을 켜지 않은 화면은 font 0, 앱 번역층 그대로', async () => {
    const root = await openApp();
    const tab = (): string => [...root.querySelectorAll('.panel-tab')].map((b) => b.textContent).join(' | ');
    // 번역을 켜지 않은 보통 화면: font 없음, 탭 글은 앱이 옮긴 영어, 파일 글은 그대로
    const plain = {
      fonts: document.querySelectorAll('font').length,
      tabs: tab(),
      name: root.querySelector('.docname')?.textContent,
      code: [...root.querySelectorAll('.code-list .tx')].some((e) => e.textContent === 'O1000 (ROUGH POCKET)'),
    };
    translator = pageTranslator((s) => VI + s);
    // 코드 줄을 다시 그린다(가상 목록 — 번역기는 새로 들어온 줄도 옮긴다)
    window.opencadApp!.selectLine(6);
    await quiet();
    const broken = [...root.querySelectorAll('.code-list .tx, .docname')].filter((e) => e.textContent!.includes(VI)).map((e) => `${e.className}: ${e.textContent}`);
    expect({ plain, broken, ui: tab().includes(VI), noTranslate: [...root.querySelectorAll('.code-list .tx, .docname')].filter((e) => !e.closest('[translate="no"]')).length }).toEqual({
      plain: { fonts: 0, tabs: [...root.querySelectorAll('.panel-tab')].map((b) => strip(b.textContent)).join(' | '), name: NAME, code: true },
      broken: [],
      ui: true,
      noTranslate: 0,
    });
    expect(plain.tabs).not.toMatch(/[가-힣]/);
  });

  it('(가) 번역을 켠 뒤 앱이 고친 살아 있는 글(재생 한 걸음 시간·이동 상태·고른 것·아래 띠)이 보이는 글에 새 값으로 — 쥔 마디의 data만 바꾼 대조 칸은 옛 글이 남는다', async () => {
    const root = await openApp();
    const api = window.opencadApp!;
    const els = (): [string, Element][] => [
      ['재생 시간', root.querySelector('.play .play-info > .mono-dim')!],
      ['이동 상태', root.querySelector('.play .play-state')!],
      ['고른 것', root.querySelector('.st-sel')!],
      ['아래 띠', root.querySelector('.panel-foot')!],
    ];
    const read = (): string[] => els().map(([, e]) => strip(e.textContent));
    // 번역 없이 세 걸음의 글(같은 앱 같은 문서)
    const seen: string[][] = [];
    for (let k = 0; k < 3; k++) {
      api.stepMove(1);
      await quiet();
      seen.push(read());
    }
    api.stepMove(-2);
    await quiet();
    const back = read();
    // 대조 칸: 글 마디를 쥐고 data만 바꾸는 꼴(번역기가 바꿔 넣으면 떨어진 마디라 화면에 남지 않는다)
    const held = document.createElement('p');
    held.className = 'held';
    held.textContent = 'held old words';
    root.append(held);
    const heldText = held.firstChild as Text;
    await quiet();
    translator = pageTranslator((s) => VI + s);
    await quiet();
    const wrappedLive = els().filter(([, e]) => e.querySelector('font')).map(([n]) => n);
    const stale: string[] = [];
    for (const k of [1, 2]) {
      api.stepMove(1);
      await quiet();
      read().forEach((t, i) => {
        if (t !== seen[k]![i]) stale.push(`${k}걸음 ${els()[i]![0]}: 「${t}」 ≠ 「${seen[k]![i]}」`);
      });
    }
    heldText.data = 'held new words';
    await quiet();
    if (strip(held.textContent) !== 'held new words') stale.push(`대조 칸: 「${strip(held.textContent)}」`);
    expect({ distinct: new Set(seen.map((s) => s.join('\n'))).size, back: back.join('\n') === seen[0]!.join('\n'), wrappedLive: wrappedLive.length > 0, stale, again: translator.again }).toEqual({
      distinct: 3,
      back: true,
      wrappedLive: true,
      stale: ['대조 칸: 「held old words」'],
      again: 0,
    });
  });

  it('(나) 번역기가 앱이 받은 다른 언어 사전 낱말로 옮겨도(영어 화면 → 독일어) 앱 번역층은 font 안 글을 되돌리지 않고, 둘이 서로 되부르지 않는다(앱 관찰자 부름 수 유한)', async () => {
    await openApp();
    // 영어 사전 값 → 원문 → 독일어 사전 값(그 밖 글은 표시를 붙여 옮김). 시험은 사이트 사전 넷을 모두 받은 상태(site/i18n.mjs)라 앱이 독일어 사전을 받은 뒤와 같다
    const en = catalogs.en as Record<string, string>;
    const de = catalogs.de as Record<string, string>;
    const key = new Map(Object.entries(en).map(([k, v]) => [normalize(v), k] as const));
    const german = (s: string): string => {
      const k = key.get(normalize(s));
      return k && de[k] ? de[k]! : DE + s;
    };
    const before = appCalls;
    translator = pageTranslator(german);
    await quiet();
    const calls = appCalls - before;
    const hits = translator.texts().filter((t) => !t.includes(DE) && t.trim()).length;
    expect({ hits: hits > 0, again: translator.again, reverted: translator.reverted(), calls: calls <= 2 ? '2 이하' : calls }).toEqual({ hits: true, again: 0, reverted: [], calls: '2 이하' });
  });

  it('(마) 264차: 번역기가 <html lang>을 옮긴 언어(vi — 앱 사전에 없음)로 바꿔도 측정 글상자·가상 커서 알림·키보드 붙잡기 사전·최근 문서 시각·단축키 창 알림·알림 칸 열쇠·수 꼴은 화면 언어(en)', async () => {
    const recent = new RecentStore(memoryBackend());
    expect(await recent.add('old part.nc', new ArrayBuffer(8))).toBe(true);
    const root = await openApp(recent);
    const app = lastApp!;
    // 번역을 켜기 전(화면 언어 en): 알림 칸 두 마디, 키보드 붙잡기(마지막 알림), 단축키 창(열어 둠)
    const st = document.createElement('p');
    root.append(st);
    putLive(st, 'status one ', 'status two');
    const host = { viewer: { canvas: document.createElement('canvas'), setKeyboardSnap: () => {} }, doc: null, pickThrough: false, viewEl: document.createElement('div'), keyMeasured: () => {} };
    const ks = new KeySnap(host as unknown as KeySnapHost, core);
    ks.live.textContent = 'last alert';
    const parent = document.createElement('div');
    const polite = document.createElement('p');
    polite.setAttribute('aria-live', 'polite');
    parent.append(polite);
    document.body.append(parent);
    const shut = openShortcutsDialog(parent);
    await quiet();
    // 번역을 켬: 글 마디를 옮기고 html lang을 옮긴 언어로(Chrome·Edge)
    translator = pageTranslator((s) => VI + s);
    const lang0 = document.documentElement.lang;
    document.documentElement.lang = 'vi';
    try {
      await quiet();
      const en = (k: string): string => translate(k, 'en');
      const bad: string[] = [];
      // 3D 보기 측정 글상자(캔버스 — 번역기가 못 옮김)
      const label = measureLabelFormat()({ distance: 50 } as never, { source: 'measure', num: (n: number) => n.toFixed(3), unit: 'mm', lines: ['거리 50.000 mm'] } as never)[0];
      // 294차: 수는 앱 수 꼴(fmtNum — 측정 띠와 같은 「50」, 코어 수 꼴 「50.000」이 아님 — numdisplay294)
      if (label !== `${en('거리')} 50 mm`) bad.push(`measure-label.ts 측정 글상자: 「${label}」`);
      // 가상 커서 알림 영역(Tab 후보 차례·방향 잠금 풂)
      const layer = document.createElement('div');
      const keyLive = document.createElement('div');
      keyLive.className = 'key-live';
      layer.append(keyLive);
      const ml = new MeasureLock({ viewer: () => null, touch: () => false, layer, changed: () => {} }) as unknown as { sayCycle(name: string | null, order: string): void; sayLock(): void };
      ml.sayCycle('중간점', ' 1/2');
      if (keyLive.textContent !== `${en('중간점')} 1/2`) bad.push(`measure-lock.ts 후보 차례 알림: 「${keyLive.textContent}」`);
      ml.sayLock();
      await vi.waitFor(() => expect(keyLive.textContent).not.toMatch(/ 1\/2$/));
      if (keyLive.textContent !== en(UNLOCK_SAID)) bad.push(`measure-lock.ts 잠금 알림: 「${keyLive.textContent}」`);
      // 키보드 붙잡기 다음 맞춤(문서·판 너머·언어가 바뀔 때): 코어 알림 사전·「모서리에 수직」, 앞 언어 글 비우기는 앱 언어가 바뀔 때만
      ks.sync();
      const perp = (ks as unknown as { perpName: string }).perpName;
      if (perp !== en('모서리에 수직') || ks.live.textContent !== 'last alert') bad.push(`keysnap.ts 알림 사전: 「${perp}」 · 마지막 알림 「${ks.live.textContent}」`);
      // 최근 문서 시각(translate="no" 칸 — 번역기가 옮기지 않아 앱이 정한 꼴이 그대로 보인다)
      await app.renderRecent();
      const entry = (await recent.list())[0]!;
      const meta = (app as unknown as { recentList: HTMLElement }).recentList.querySelector('.recent-meta')?.textContent ?? '';
      const when = formatRecentTime(entry.time, Date.now(), 'en');
      if (!meta.endsWith(` · ${when}`)) bad.push(`app.ts 최근 문서 시각: 「${meta}」(en 「${when}」)`);
      // 단축키 창: 열린 동안 번역을 켜도 그 동안 온 알림을 닫은 뒤 넣는다
      polite.textContent = 'new alert';
      shut();
      const sc = parent.querySelector('.sc-live')!;
      const heard = await vi.waitFor(() => expect(sc.textContent).not.toBe(''), { timeout: 1000 }).then(() => true, () => false);
      if (!heard || !strip(sc.textContent).includes('new alert')) bad.push(`shortcuts.ts 창 알림: 「${strip(sc.textContent)}」`);
      // 늦은 비우기 시계(5초)가 할 일이 없게(18번): 다시 열고 닫아 차례를 넘긴다
      openShortcutsDialog(parent)();
      // 알림 칸(putLive): 앞의 같은 마디(번역기가 옮긴 font)는 두고 바뀐 마디만 다시 넣는다
      const kept = st.firstChild;
      putLive(st, 'status one ', 'status three');
      if (st.firstChild !== kept) bad.push(`dom.ts 알림 칸: 같은 앞 마디까지 다시 넣음(「${strip(st.textContent)}」)`);
      // 수 꼴(번역층이 정한 언어 — 지키는 줄)
      if (fmtInt(12345) !== (12345).toLocaleString('en')) bad.push(`format.ts 셈 수: 「${fmtInt(12345)}」`);
      const differs = [en('거리') !== '거리', when !== formatRecentTime(entry.time, Date.now(), 'vi'), (12345).toLocaleString('en') !== (12345).toLocaleString('vi')];
      expect({ lang: document.documentElement.lang, differs, bad }).toEqual({ lang: 'vi', differs: [true, true, true], bad: [] });
    } finally {
      document.documentElement.lang = lang0;
    }
  });
});
