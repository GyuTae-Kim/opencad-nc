// @vitest-environment jsdom
/**
 * 330차(WCAG 2.1.1 키보드·2.1.4 글자 키 단축키와 맞물림): AltGr·Option 글자 입력 견딤 — 독일어(앱 다섯 언어 가운데 하나)·폴란드어·프랑스어 자판은
 * @·{·}·[·]·\·|·€·~를 AltGr(오른쪽 Alt)로, Mac은 Option(⌥)+글자로 친다. 윈도 브라우저는 AltGr를 ctrlKey+altKey(getModifierState('AltGraph') 참)로,
 * Mac은 altKey와 그 특수 글자(key)로 보낸다. 표는 .runtime/r330/keys-table.md(K1~K11)와 같은 번호.
 * - ①② 코드 찾기 칸·정보 탭 설정 칸·깎기 탭 소재·공구 표 칸(고르기 상자 포함)마다 윈도 AltGr 꼴(누를 때 오는 Control·AltGraph 키 포함)·Mac Option 꼴 글자가
 *   앱 단축키(파일 고르기·찾기 칸 초점·다음 찾기·줄 옮기기·단축키 창·3D 보기로 넘김)를 부르지 않고, preventDefault·전파 막기 없이 문서까지 닿는다(글자가 칸에 들어갈 수 있음).
 *   코드 찾기 칸은 256차에 Ctrl/⌘이 있으면 글 칸으로 치지 않아(AltGr = ctrlKey) 헝가리어 AltGr+F [·G ]·폴란드어 AltGr+O ó 꼴도 함께 본다.
 * - ③ 3D 보기(캔버스)·초점 없는 문서에서도 같은 글자가 Ctrl/⌘+F·G·O·?·F·1~7을 부르지 않는다(Mac Option+F ƒ·G ©·O ø·1 ¡·7 ¶ 포함).
 * - ④ Alt 단축키 0: keyAction은 Alt가 있는 키를 모든 자리에서 넘기고, 단축키 창 표에 Alt·⌥·Option 키가 없다 — Option 특수 글자로도 먹어야 할 단축키가 없다.
 * - 키 처리기 표(정적 — 주석 줄을 뺀 'keydown'·'keyup'·'keypress' 듣개 줄 수)와 글자를 맞추는 두 곳(keyAction·측정 축 잠금 axisKey)의 Alt 거르기를 고정한다
 *   (처리기를 더하거나 거르기를 바꾸면 표와 ①~④를 다시 본다).
 * 고친 것 0(감사 — 어김 0). 뷰어 코어는 가짜(handleKey가 받은 키를 적음), 해석은 워커와 같은 길(parseForView), 깎기는 켜지 않음. 저부하: 앱 하나, 사건 수백 개.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    /** 앱이 코어 규칙(handleKey)으로 넘긴 키 */
    static keys: string[] = [];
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
    handleKey(e: KeyboardEvent): boolean {
      FakeViewer.keys.push(e.key);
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

import { NcViewerApp } from '../../src/app/app';
import { keyAction, type KeyContext } from '../../src/app/keys';
import { loadPanelInfo } from '../../src/app/panel';
import { SHORTCUTS } from '../../src/app/shortcuts';
import { SimRunner } from '../../src/sim/runner';
import { ncSampleProgram } from '../../src/view/sample';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 그린 앱이 기다리는 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(sim-timers.ts — ci-guard 18번)
useSimTimers();

/** 깎기 워커 대신: 같은 실행기를 이 스레드에서(깎기는 켜지 않아 부르지 않음) */
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  private dead = false;
  private readonly runner = new SimRunner((msg) => setTimeout(() => !this.dead && this.onmessage?.({ data: msg }), 0), (run) => setTimeout(() => !this.dead && run(), 0));
  postMessage(msg: Parameters<SimRunner['handle']>[0]): void {
    if (!this.dead) this.runner.handle(msg);
  }
  terminate(): void {
    this.dead = true;
  }
}

const ROOT = resolve(__dirname, '../..');
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
const code = (p: string): string[] => readFileSync(join(ROOT, p), 'utf8').split('\n').filter((l) => !COMMENT.test(l));

type Typed = readonly [key: string, code: string];
/** ① 윈도 AltGr 글자(독일어 자판 — code는 물리 키): @ Q · { 7 · [ 8 · ] 9 · } 0 · \ ß · € E · | < · ~ + */
const ALTGR: readonly Typed[] = [
  ['@', 'KeyQ'],
  ['{', 'Digit7'],
  ['[', 'Digit8'],
  [']', 'Digit9'],
  ['}', 'Digit0'],
  ['\\', 'Minus'],
  ['€', 'KeyE'],
  ['|', 'IntlBackslash'],
  ['~', 'BracketRight'],
];
/** ② Mac Option 글자(독일어 Mac 자판): @ L · € E */
const OPTION: readonly Typed[] = [
  ['@', 'KeyL'],
  ['€', 'KeyE'],
];
/** ③ 단축키 글자 자리와 겹치는 AltGr 글자(헝가리어 F [·G ], 폴란드어 O ó·Z ż) */
const ALTGR_ON_KEYS: readonly Typed[] = [
  ['[', 'KeyF'],
  [']', 'KeyG'],
  ['ó', 'KeyO'],
  ['ż', 'KeyZ'],
];
/** ③ 단축키 글자 자리와 겹치는 Mac Option 글자(미국 Mac 자판 F ƒ·G ©·O ø·1 ¡·7 ¶·/ ÷·X ≈) */
const OPTION_ON_KEYS: readonly Typed[] = [
  ['ƒ', 'KeyF'],
  ['©', 'KeyG'],
  ['ø', 'KeyO'],
  ['¡', 'Digit1'],
  ['¶', 'Digit7'],
  ['÷', 'Slash'],
  ['≈', 'KeyX'],
];
/** 자판을 열지 않는 input 갈래(셈 밖 — 323차 표 N1~N6) */
const NO_KEYBOARD = new Set(['checkbox', 'range', 'file', 'hidden', 'button', 'submit', 'reset', 'radio', 'color']);
/** 키 사건 듣개 줄(주석 뺀 'keydown'·'keyup'·'keypress' — app.ts:652 한 줄이 keydown·keyup 둘) — 표 K1~K11 */
const HANDLERS: Record<string, number> = {
  'src/app/app.ts': 4,
  'src/app/measure-lock.ts': 2,
  'src/app/panel.ts': 1,
  // 627차: 크기 손잡이와 찾기 칸을 panel.ts에서 옮김
  'src/app/panel-late.ts': 2,
  // 615차: 줄 고치기 — 고치는 칸(Enter · ↑↓ · Esc, Ctrl+Z · Y는 altKey를 거름)과 코드 목록(Enter · F2 · Ctrl+Z, altKey를 거름) 달기 둘 · 떼기 하나
  'src/app/edit-ui.ts': 3,
  // 621차: 찾아 바꾸기 상자의 두 칸(Enter로 다음 칸 · 바꾸기 버튼으로 — 글자를 맞추지 않음)
  'src/app/replace-ui.ts': 2,
  // 577차: 정보 탭 숫자 칸에서 Tab으로 나가는지 적기(576차 sim.ts와 같은 꼴 — 글자를 맞추지 않음)
  'src/app/panel-info.ts': 1,
  'src/app/shortcuts.ts': 1,
  // 576차: 깎기 탭 숫자 칸에서 Tab으로 나가는지 적기(글자를 맞추지 않음 — 막지도 않음) 1 → 2
  'src/app/sim.ts': 2,
  // 유입 ④-1: 주소로 열기 상자 keydown(Esc·Tab만 — 글자 키를 맞추지 않음, 칸 글은 브라우저 몫)
  'src/app/url-dialog.ts': 1,
};

/** 윈도 AltGr 꼴: ctrlKey + altKey, AltGraph 상태 참(jsdom이 init의 modifierAltGraph를 받지 않으면 getModifierState를 덮는다) */
function altGr(key: string, c: string): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', { key, code: c, ctrlKey: true, altKey: true, modifierAltGraph: true, bubbles: true, cancelable: true } as KeyboardEventInit);
  if (!ev.getModifierState('AltGraph')) {
    const own = ev.getModifierState.bind(ev);
    Object.defineProperty(ev, 'getModifierState', { value: (k: string) => k === 'AltGraph' || own(k) });
  }
  return ev;
}
/** Mac Option 꼴: altKey, key = 만든 특수 글자 */
const option = (key: string, c: string): KeyboardEvent => new KeyboardEvent('keydown', { key, code: c, altKey: true, bubbles: true, cancelable: true });
/** 윈도에서 AltGr를 누를 때 글자 앞에 오는 두 키(Chrome — Control 다음 AltGraph, 둘 다 ctrlKey) */
const altGrDown = (): [string, KeyboardEvent][] => [
  ['AltGr 누름 Control', new KeyboardEvent('keydown', { key: 'Control', code: 'ControlLeft', ctrlKey: true, bubbles: true, cancelable: true })],
  ['AltGr 누름 AltGraph', altGr('AltGraph', 'AltRight')],
];
/** 한 칸·한 자리에 보내는 사건 모두(새 사건 — 사건은 한 번만 보낸다) */
const allTyped = (): [string, KeyboardEvent][] => [
  ...altGrDown(),
  ...ALTGR.map(([k, c]): [string, KeyboardEvent] => [`① AltGr ${k}(${c})`, altGr(k, c)]),
  ...OPTION.map(([k, c]): [string, KeyboardEvent] => [`② Option ${k}(${c})`, option(k, c)]),
  ...ALTGR_ON_KEYS.map(([k, c]): [string, KeyboardEvent] => [`③ AltGr ${k}(${c})`, altGr(k, c)]),
  ...OPTION_ON_KEYS.map(([k, c]): [string, KeyboardEvent] => [`③ Option ${k}(${c})`, option(k, c)]),
];

// ───────────────────────── DOM 도우미 ─────────────────────────
const until = async (ok: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** 일어나지 않아야 할 것을 볼 때: 조건이 마감 시간까지 그대로인지(시간으로 — ci-guard 13번) */
const stays = async (ok: () => boolean, ms = 150): Promise<void> => {
  const end = Date.now() + ms;
  while (ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 5));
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
/** 칸 이름: aria-label → 감싼 label의 이름 칸(.name) */
const nameOf = (el: Element): string => el.getAttribute('aria-label') ?? el.closest('label')?.querySelector('.name')?.textContent?.trim() ?? el.tagName.toLowerCase();
const byName = (name: string): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('input, select')].find((c) => nameOf(c) === name);
const who = (el: Element | null): string => (el ? `${el.tagName.toLowerCase()} 「${nameOf(el)}」` : '없음');
const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>('[aria-modal="true"]');
const enc = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;

/** 문서(bubble)까지 닿은 사건 — 앱이 capture에서 전파를 막으면 여기 오지 않는다 */
const reached = new Set<Event>();
const onReach = (e: Event): void => void reached.add(e);
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각(깎기·정보 탭·3D 보기 위 UI·측정 도구·알림·단축키 창)을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await loadPanelInfo();
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/shortcuts');
  document.addEventListener('keydown', onReach);
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  document.removeEventListener('keydown', onReach);
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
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
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
  uncaught.length = 0;
  reached.clear();
  fake.FakeViewer.keys.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

describe('330차 키 처리기 표(정적)·④ Alt 단축키 0', () => {
  it('키 사건 듣개 줄이 표와 같고(K1~K11), 글자를 맞추는 두 곳(keyAction·axisKey)이 Alt 있는 키를 거른다', () => {
    const files = (readdirSync(join(ROOT, 'src/app'), { recursive: true }) as string[])
      .map((r) => `src/app/${r.split('\\').join('/')}`)
      .filter((p) => p.endsWith('.ts'))
      .sort();
    const got: Record<string, number> = {};
    for (const p of files) {
      // 듣개를 거는 줄만(app.ts:656 `type === 'keyup'` 같은 견줌 줄은 뺀다)
      const n = code(p).filter((l) => /'key(?:down|up|press)'/.test(l) && !/[=!]==\s*'key/.test(l)).length;
      if (n) got[p] = n;
    }
    expect(got, '키 사건 듣개 줄 — 처리기를 더하거나 빼면 표(keys-table)와 ①~④를 다시').toEqual(HANDLERS);
    const keys = code('src/app/keys.ts').join('\n');
    const lock = code('src/app/measure-lock.ts').join('\n');
    expect([
      keys.includes("const k = mod && !c.alt ? latinKey(c) : '';"),
      keys.includes('if (mod || c.alt) return null;'),
      /e\.target !== v\.canvas \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey \|\| e\.shiftKey/.test(lock),
    ]).toEqual([true, true, true]);
  });

  it('④ keyAction은 Alt가 있는 키(AltGr·Option 글자·이름 키·Ctrl/⌘+Alt 글자)를 모든 자리에서 넘기고, 단축키 창 표에 Alt·⌥·Option 키가 없다 — AltGr 꼴 사건은 AltGraph 상태가 참', () => {
    const base: KeyContext = { key: '', ctrl: false, meta: false, alt: true, editable: false, onButton: false, onCanvas: false, hasDoc: true, canPlay: true, hasCode: true };
    const where: Partial<KeyContext>[] = [{}, { onCanvas: true }, { editable: true }, { inCode: true }, { onButton: true }, { measureDirecting: true }, { canStepOps: true }, { charKeysOff: true }, { hasDoc: false }];
    const mods: Partial<KeyContext>[] = [{}, { ctrl: true }, { meta: true }, { shift: true }];
    const named: readonly Typed[] = [
      ['f', 'KeyF'],
      ['o', 'KeyO'],
      ['g', 'KeyG'],
      ['?', 'Slash'],
      ['1', 'Digit1'],
      ['7', 'Digit7'],
      ['F7', 'F7'],
      [' ', 'Space'],
      ['Escape', 'Escape'],
      ['ArrowRight', 'ArrowRight'],
      ['ArrowDown', 'ArrowDown'],
      ['ㄹ', 'KeyF'],
      ['Process', 'KeyO'],
    ];
    const taken: string[] = [];
    for (const w of where)
      for (const m of mods)
        for (const [key, c] of [...ALTGR, ...OPTION, ...ALTGR_ON_KEYS, ...OPTION_ON_KEYS, ...named]) {
          const a = keyAction({ ...base, ...w, ...m, key, code: c });
          if (a) taken.push(`${JSON.stringify({ ...w, ...m })} ${key}(${c}) → ${a.type}`);
        }
    expect(taken, `Alt가 있는데 단축키로 먹은 키 ${taken.length}:\n${taken.join('\n')}`).toEqual([]);
    expect(SHORTCUTS.flatMap((g) => g.rows.flatMap((r) => r.keys)).filter((k) => /alt|⌥|option/i.test(k))).toEqual([]);
    const ev = altGr('@', 'KeyQ');
    expect([ev.ctrlKey, ev.altKey, ev.getModifierState('AltGraph'), option('€', 'KeyE').getModifierState('AltGraph')]).toEqual([true, true, true, false]);
  });
});

describe('330차 실제 앱(jsdom) — AltGr·Option 글자', () => {
  it('①② 코드 찾기 칸·정보 탭 설정 칸·깎기 탭 소재·공구 표 칸: 단축키로 먹거나 막지 않는다 — ③ 3D 보기·문서에서도 단축키를 부르지 않는다', async () => {
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root);
    const api = window.opencadApp!;
    const files: unknown[] = [];
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement): void {
      if (this.type === 'file' && root.contains(this)) files.push(1);
    });
    expect(await app.openBuffer('opencad-sample.nc', enc(ncSampleProgram()))).toBe(true);

    const bad: string[] = [];
    const fields: string[] = [];
    const skipped: string[] = [];
    let sent = 0;
    /** 사건 하나를 보내고 어긴 것(빈 목록 = 지킴): 막음·전파 막힘·초점·값·파일 고르기·3D 보기로 넘김·고른 줄 */
    const send = (at: Element, ev: KeyboardEvent, focus: Element | null, value?: () => string): string[] => {
      const v0 = value?.();
      const f0 = files.length;
      const k0 = fake.FakeViewer.keys.length;
      const l0 = api.state.selLine;
      at.dispatchEvent(ev);
      sent++;
      const out: string[] = [];
      if (ev.defaultPrevented) out.push('preventDefault(글자가 칸에 들어가지 못함)');
      if (!reached.has(ev)) out.push('전파 막힘(문서까지 닿지 않음)');
      if (document.activeElement !== focus) out.push(`초점이 옮김(${who(document.activeElement)})`);
      if (value && value() !== v0) out.push('값이 바뀜');
      if (files.length !== f0) out.push('파일 고르기 창(Ctrl/⌘+O)');
      if (fake.FakeViewer.keys.length !== k0) out.push(`3D 보기 단축키로 넘김(${fake.FakeViewer.keys.slice(-1)[0]})`);
      if (api.state.selLine !== l0) out.push(`고른 줄이 바뀜(${l0} → ${api.state.selLine} — 다음 찾기·줄 옮기기)`);
      return out;
    };
    const seen = new Set<Element>();
    /** 지금 화면에서 처음 보는 글 칸(자판을 여는 input·고르기 상자·textarea·contenteditable)마다 ①②③ 글자를 보냄 */
    const typeInto = (where: string): void => {
      for (const el of document.querySelectorAll<HTMLElement>('input, select, textarea, [contenteditable]')) {
        if (seen.has(el) || (el instanceof HTMLInputElement && NO_KEYBOARD.has(el.type))) continue;
        seen.add(el);
        const name = `${where} ${who(el)}`;
        el.focus();
        if (document.activeElement !== el) {
          // 끈 칸(재생 속도 등 — 문서에 따라)은 초점을 받지 않아 글을 칠 수 없다(셈 밖)
          skipped.push(name);
          continue;
        }
        fields.push(name);
        const value = (): string => ('value' in el ? String((el as HTMLInputElement).value) : (el.textContent ?? ''));
        for (const [label, ev] of allTyped()) {
          const miss = send(el, ev, el, value);
          if (miss.length) bad.push(`${name} ${label}: ${miss.join(' · ')}`);
        }
      }
    };

    // 코드 탭: 찾는 글이 있어야 다음 찾기(Ctrl/⌘+G — 헝가리어 AltGr+G ])가 고른 줄을 옮긴다 — 셈이 끝난 뒤 보낸다
    api.togglePanel(true);
    api.setPanelTab('code');
    await until(() => !!root.querySelector('.code-search input'));
    const find = root.querySelector<HTMLInputElement>('.code-search input')!;
    const count = root.querySelector<HTMLElement>('.find-count')!;
    find.value = 'T';
    find.dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => !!count.textContent);
    await quiet();
    typeInto('코드 탭');
    // 정보 탭: 해석 설정·기계·읽기 설정 숫자 칸·고르기 상자
    api.setPanelTab('info');
    await until(() => !!byName('급속 속도(mm/분)'));
    await quiet();
    typeInto('정보 탭');
    // 깎기 탭(끔 — 계산 없이 소재 범위·공구 표)
    api.setPanelTab('sim');
    await until(() => !!byName('T3 끝 각(도)'));
    await quiet();
    typeInto('깎기 탭');
    await stays(() => !dialog());
    if (dialog()) bad.push('글 칸: 키보드 단축키 창이 열림(?)');

    // ③ 3D 보기(캔버스)·초점 없는 문서
    const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
    canvas.focus();
    for (const [label, ev] of allTyped()) {
      const miss = send(canvas, ev, canvas);
      if (miss.length) bad.push(`③ 3D 보기 ${label}: ${miss.join(' · ')}`);
    }
    (document.activeElement as HTMLElement | null)?.blur?.();
    for (const [label, ev] of allTyped()) {
      const miss = send(document.body, ev, document.body);
      if (miss.length) bad.push(`③ 문서 ${label}: ${miss.join(' · ')}`);
    }
    await stays(() => !dialog() && document.activeElement === document.body);
    if (dialog()) bad.push('③ 키보드 단축키 창이 열림(?)');
    if (document.activeElement !== document.body) bad.push(`③ 늦게 초점이 옮김(${who(document.activeElement)} — 찾기 칸 열기)`);

    expect(fields.length, `글 칸(${fields.length}):\n${fields.join('\n')}`).toBeGreaterThan(20);
    expect(bad, `AltGr·Option 글자를 단축키로 먹거나 막은 것 ${bad.length}곳:\n${bad.join('\n')}`).toEqual([]);
    expect(uncaught).toEqual([]);
    console.info(`330차: 글 칸 ${fields.length} · 초점 없어 뺀 칸 ${skipped.length} · 보낸 사건 ${sent} · 어긴 것 ${bad.length}`);
  });
});
