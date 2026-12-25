// @vitest-environment jsdom
/**
 * 249차: 입력기(IME)·자판 배치 키 견딤 — 한국어 사용자가 먼저 겪는 키 쪽. 감사 표는 .runtime/r249/progress.md와 같은 번호(K·N).
 * - (가) 라틴 밖 자판(한글 두벌식·일본어 かな·러시아어 키릴)·입력기 처리 중('Process')에서도 앱 단축키 Ctrl/⌘+O·F·G가 듣는다 — 적힌 글자(key)가 라틴 글자면 그대로,
 *   아니면 물리 키(code KeyA~KeyZ)로(keys.ts latinKey). 라틴 자판(AZERTY·Dvorak·독일어)은 적힌 글자가 먼저 — 측정 잠금 X·Y·Z·L(lockKeyOf)도 그 위에.
 *   ?는 적힌 글자만(자판마다 자리가 달라 code로 보면 다른 글자를 받는다). F 전체 보기·1~7 표준 뷰는 코어 규칙(handleKey — e.key만)이라 앱은 그대로 넘긴다(코어 몫 — 넘긴 키만 본다).
 * - (나) 코드 찾기 칸·깎기 탭 숫자 칸에서 입력기 조합 중(isComposing, Safari는 조합을 끝내는 Enter가 isComposing false·keyCode 229) Enter·Esc·화살표·Tab은
 *   앱 동작(다음 찾기·칸 비우기·값 걸기·줄 옮기기)을 하지 않는다(keys.ts composing). 창 키는 글 칸이면 고르지 않는다(keys.ts editable — 그대로).
 * - (다) 찾기 칸 「:줄 번호」·N 번호는 전각(：１２·Ｎ５０·전각 공백)도 반각과 같게(NFKC — 글 찾기는 친 그대로), type=number 칸은 브라우저가 다듬은 빈 값 + badInput에 오류 글(229차).
 * - (라) 찾기 칸 input 사건은 조합 중에도 멈추지 않고, 조합 글자마다 훑지 않으며(250 ms 멈춤 뒤 한 번), compositionend 뒤 마지막 값으로 센다.
 * 뷰어 코어(WebGL)는 가짜(handleKey가 받은 키를 적음), 해석은 워커와 같은 길(parseForView), 깎기 워커는 같은 실행기를 같은 스레드에서(196·229차 꼴).
 * jsdom 22는 KeyboardEvent init의 keyCode·isComposing을 받는다(Object.defineProperty 없이 — 첫 시험이 확인). 저부하: 사건 몇 개, 깎기 격자 256.
 */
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
import { composing, keyAction, latinKey, type KeyContext } from '../../src/app/keys';
import { lockKeyOf } from '../../src/app/measure-lock';
import type { SimRequest } from '../../src/sim/protocol';
import { SimRunner } from '../../src/sim/runner';
import { ncSampleProgram } from '../../src/view/sample';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(환경이 닫힌 뒤 울려 처리되지 않은 오류 — sim-timers.ts)
useSimTimers();

/** 깎기 워커 대신: 같은 실행기를 이 스레드에서(메시지는 다음 틱에 — sim.test 꼴), 받은 처음 요청을 센다 */
class FakeWorker {
  static inits: SimRequest[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  private dead = false;
  private readonly runner = new SimRunner((msg) => setTimeout(() => !this.dead && this.onmessage?.({ data: msg }), 0), (run) => setTimeout(() => !this.dead && run(), 0));
  postMessage(msg: SimRequest): void {
    if (msg.type === 'init') FakeWorker.inits.push(msg);
    if (!this.dead) this.runner.handle(msg);
  }
  terminate(): void {
    this.dead = true;
  }
}

/** 줄 번호가 있는 작은 G-code(0부터: 2 = N10 … 6 = N50 … 7·9 = G43 … 11 = N100) */
const PROG = ['%', 'O0249', 'N10 G21 G90 G17', 'N20 T1 M6', 'N30 G0 X0 Y0 Z5', 'N40 G1 Z-1 F100', 'N50 G1 X10', 'N60 G43 H1 Z5', 'N70 G1 Y10', 'N80 G43 H1 Z3', 'N90 G1 X0 Y0', 'N100 M30', '%', ''].join('\n');
const enc = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;
/** 전각 공백(U+3000 — 날 글자 대신 글자 번호로) */
const WIDE_SPACE = String.fromCharCode(0x3000);

const until = async (ok: () => boolean, ms = 4000): Promise<void> => {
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
const key = (el: EventTarget, init: KeyboardEventInit): KeyboardEvent => {
  const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(ev);
  return ev;
};
const toBody = (): void => (document.activeElement as HTMLElement | null)?.blur?.();
function makeApp(): { app: NcViewerApp; root: HTMLElement } {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root), root };
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/shortcuts');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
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
  fake.FakeViewer.keys.length = 0;
  FakeWorker.inits.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

describe('249차 (가) 키 글자 읽기 — 순수 함수', () => {
  it('latinKey: 라틴 글자면 적힌 글자(AZERTY·Dvorak·독일어 그대로), 라틴 밖 글자·Process면 물리 키, 기호·이름 키는 그대로 — composing: isComposing 또는 keyCode 229', () => {
    const cases: [string, string, string][] = [
      ['f', 'KeyF', 'f'],
      ['F', 'KeyF', 'f'],
      ['ㄹ', 'KeyF', 'f'],
      ['Process', 'KeyF', 'f'],
      ['は', 'KeyF', 'f'],
      ['а', 'KeyF', 'f'],
      ['ㅐ', 'KeyO', 'o'],
      ['a', 'KeyQ', 'a'],
      ['q', 'KeyA', 'q'],
      ['z', 'KeyY', 'z'],
      ['o', 'KeyS', 'o'],
      [';', 'KeyZ', ';'],
      // 리드 알림(STEP 263차 회귀): 라틴 자판의 기호·악센트 라틴 글자는 물리 키로 바꾸지 않는다 — AZERTY ?(M 자리)·Dvorak '·,·.(Q·W·E 자리)·폴란드어 ą·터키어 ı·€(AltGr+E)
      ['?', 'KeyM', '?'],
      ["'", 'KeyQ', "'"],
      [',', 'KeyW', ','],
      ['.', 'KeyE', '.'],
      ['ą', 'KeyA', 'ą'],
      ['ı', 'KeyI', 'ı'],
      ['€', 'KeyE', '€'],
      ['Unidentified', 'KeyF', ''],
      ['é', 'Digit2', 'é'],
      ['?', 'Slash', '?'],
      ['1', 'Digit1', '1'],
      ['Enter', 'Enter', ''],
      ['ArrowUp', 'ArrowUp', ''],
    ];
    expect(cases.map(([k, code]) => [k, code, latinKey({ key: k, code })])).toEqual(cases);
    // jsdom이 init의 keyCode·isComposing을 받는다(받지 않으면 0·false라 아래 [true, true]가 어긋난다)
    const safari = new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229 });
    const chrome = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true });
    expect([safari.keyCode, chrome.isComposing]).toEqual([229, true]);
    expect([composing(safari), composing(chrome), composing(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13 })), composing(new KeyboardEvent('keydown', { key: 'Process' }))]).toEqual([true, true, false, false]);
  });

  it('keyAction(Ctrl/⌘+O·F·G)·lockKeyOf(X·Y·Z·L): 한글·키릴·Process는 물리 키로, Dvorak의 ;(Z 자리)는 Z가 아님 — 수정 키 없는 한글 ㄹ은 코어 규칙으로 넘김(코어 몫)', () => {
    const base: KeyContext = { key: '', ctrl: false, meta: false, alt: false, editable: false, onButton: false, onCanvas: false, hasDoc: true, canPlay: false, hasCode: true };
    const act = (k: string, code: string, o: Partial<KeyContext> = {}): unknown => keyAction({ ...base, key: k, code, ...o });
    expect([
      act('ㄹ', 'KeyF', { ctrl: true }),
      act('Process', 'KeyF', { meta: true }),
      act('ㅎ', 'KeyG', { ctrl: true }),
      act('п', 'KeyG', { meta: true }),
      act('ㅐ', 'KeyO', { ctrl: true }),
      act('щ', 'KeyO', { meta: true }),
      act('s', 'KeyO', { ctrl: true }),
      act('o', 'KeyS', { ctrl: true }),
      act('?', 'Digit7', { shift: true }),
      act(',', 'Slash', { shift: true }),
      act('ㄹ', 'KeyF'),
      act('?', 'KeyM', { shift: true }),
      act(',', 'KeyW', { ctrl: true }),
      act("'", 'KeyQ', { meta: true }),
    ]).toEqual([
      { type: 'find', next: false },
      { type: 'find', next: false },
      { type: 'find', next: true },
      { type: 'find', next: true },
      { type: 'open' },
      { type: 'open' },
      null,
      { type: 'open' },
      { type: 'shortcuts' },
      { type: 'viewer' },
      { type: 'viewer' },
      { type: 'shortcuts' },
      null,
      null,
    ]);
    expect([lockKeyOf({ key: ';', code: 'KeyZ' }), lockKeyOf({ key: 'ㅋ', code: 'KeyZ' }), lockKeyOf({ key: 'Process', code: 'KeyL' }), lockKeyOf({ key: 'z', code: 'KeyY' }), lockKeyOf({ key: 'ㅁ', code: 'KeyA' })]).toEqual([
      null,
      'z',
      'l',
      'z',
      null,
    ]);
  });
});

describe('249차 실제 앱(jsdom)', () => {
  it('(가) 한글·かな·키릴·Process 자판의 Ctrl/⌘+F·G·O가 라틴 자판과 같은 일(찾기 칸·다음 찾기·파일 고르기), 라틴 자판은 적힌 글자, ?는 적힌 글자 — 한 글자 ㄹ은 코어로 넘김', async () => {
    const t0 = Date.now();
    const { app, root } = makeApp();
    expect(await app.openBuffer('k249.nc', enc(PROG))).toBe(true);
    const api = window.opencadApp!;
    const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
    const findInput = (): HTMLInputElement | null => root.querySelector<HTMLInputElement>('.code-search input');
    const files: unknown[] = [];
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement): void {
      if (this.type === 'file' && root.contains(this)) files.push(1);
    });

    // Ctrl/⌘+F: 찾기 칸을 열고 초점(3D 보기·초점 없는 곳에서)
    const finds: [string, KeyboardEventInit, EventTarget][] = [
      ['한글 ㄹ', { key: 'ㄹ', code: 'KeyF', ctrlKey: true }, document.body],
      ['입력기 처리 중', { key: 'Process', code: 'KeyF', metaKey: true }, canvas],
      ['かな は', { key: 'は', code: 'KeyF', ctrlKey: true }, document.body],
      ['키릴 а', { key: 'а', code: 'KeyF', ctrlKey: true }, canvas],
      ['라틴 f', { key: 'f', code: 'KeyF', ctrlKey: true }, document.body],
    ];
    const found: unknown[] = [];
    for (const [label, init, at] of finds) {
      toBody();
      if (at === canvas) canvas.focus();
      const ev = key(at, init);
      found.push([label, ev.defaultPrevented, !!findInput() && document.activeElement === findInput()]);
    }
    expect(found).toEqual(finds.map(([label]) => [label, true, true]));

    // Ctrl/⌘+G: 다음 찾기(G43 — 7·9번 줄)
    const input = findInput()!;
    input.value = 'G43';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const nexts: unknown[] = [];
    for (const init of [
      { key: 'ㅎ', code: 'KeyG', ctrlKey: true },
      { key: 'п', code: 'KeyG', metaKey: true },
    ]) {
      toBody();
      key(document.body, init);
      nexts.push(api.state.selLine);
    }
    expect(nexts).toEqual([7, 9]);

    // Ctrl/⌘+O: 파일 고르기(숨은 파일 칸 누름) — AZERTY Q 자리의 a·Dvorak O 자리의 s는 아님, Dvorak S 자리의 o는 열기
    const opens: [string, KeyboardEventInit, number][] = [
      ['한글 ㅐ', { key: 'ㅐ', code: 'KeyO', ctrlKey: true }, 1],
      ['키릴 щ', { key: 'щ', code: 'KeyO', metaKey: true }, 1],
      ['입력기 처리 중', { key: 'Process', code: 'KeyO', ctrlKey: true }, 1],
      ['AZERTY a(Q 자리)', { key: 'a', code: 'KeyQ', ctrlKey: true }, 0],
      ['Dvorak s(O 자리)', { key: 's', code: 'KeyO', ctrlKey: true }, 0],
      ['Dvorak o(S 자리)', { key: 'o', code: 'KeyS', ctrlKey: true }, 1],
    ];
    const opened: unknown[] = [];
    for (const [label, init] of opens) {
      toBody();
      const n = files.length;
      const ev = key(document.body, init);
      opened.push([label, files.length - n, ev.defaultPrevented ? 1 : 0]);
    }
    expect(opened).toEqual(opens.map(([label, , n]) => [label, n, n]));

    // ?: 적힌 글자(한글 자판 Shift+/, 러시아어 자판 Shift+7, AZERTY Shift+M 자리)면 단축키 창, 러시아어 Shift+/(적힌 글자 ,)는 아님
    const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>('[aria-modal="true"]');
    for (const init of [
      { key: '?', code: 'Slash', shiftKey: true },
      { key: '?', code: 'Digit7', shiftKey: true },
      { key: '?', code: 'KeyM', shiftKey: true },
    ]) {
      toBody();
      key(document.body, init);
      await until(() => !!dialog());
      key(document.activeElement ?? dialog()!, { key: 'Escape' });
      await until(() => !dialog());
    }
    toBody();
    key(document.body, { key: ',', code: 'Slash', shiftKey: true });
    await stays(() => !dialog());
    expect(dialog()).toBeNull();

    // 한 글자 ㄹ(F 자리 — 전체 보기)은 코어 규칙(handleKey — e.key만)으로 그대로 넘긴다: 라틴 밖 자판의 F는 코어 몫
    toBody();
    fake.FakeViewer.keys.length = 0;
    const ev = key(document.body, { key: 'ㄹ', code: 'KeyF' });
    // Dvorak ,(W 자리)는 바뀌지 않고 적힌 글자 그대로 넘긴다(앱이 받는 키 아님)
    const dv = key(document.body, { key: ',', code: 'KeyW' });
    expect([fake.FakeViewer.keys, ev.defaultPrevented, dv.defaultPrevented, uncaught]).toEqual([['ㄹ', ','], false, false, []]);
    expect(Date.now() - t0).toBeLessThan(4000);
  });

  it('(나)(라)(다) 코드 찾기 칸: 조합 중 Enter·Esc·화살표·Tab은 앱 동작 없음, compositionend 뒤 마지막 값으로 한 번 셈, 전각 「:줄 번호」·N 번호는 반각과 같게', async () => {
    const t0 = Date.now();
    const { app, root } = makeApp();
    expect(await app.openBuffer('k249.nc', enc(PROG))).toBe(true);
    const api = window.opencadApp!;
    key(document.body, { key: 'f', code: 'KeyF', ctrlKey: true });
    const input = root.querySelector<HTMLInputElement>('.code-search input')!;
    const count = root.querySelector<HTMLElement>('.find-count')!;
    expect(document.activeElement).toBe(input);
    const sel = (): number => api.state.selLine;
    const typing = (v: string): void => {
      input.value = v;
      input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText', data: v }));
    };

    // 조합 중: 한글 입력기로 친 글자가 아직 조합 상태(Chrome isComposing·Safari keyCode 229)
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
    typing('G');
    typing('G4');
    const s0 = sel();
    const evs = [
      key(input, { key: 'Enter', isComposing: true, keyCode: 229 }),
      key(input, { key: 'Enter', keyCode: 229 }),
      key(input, { key: 'Enter', shiftKey: true, isComposing: true, keyCode: 229 }),
      key(input, { key: 'Escape', isComposing: true, keyCode: 229 }),
      key(input, { key: 'ArrowDown', isComposing: true, keyCode: 229 }),
      key(input, { key: 'Tab', isComposing: true, keyCode: 229 }),
    ];
    expect([sel(), input.value, document.activeElement === input, evs.map((e) => e.defaultPrevented), count.textContent]).toEqual([s0, 'G4', true, [false, false, false, false, false, false], '']);

    // (라) 조합을 끝냄: 그 자리에서는 훑지 않고(셈 글 빈 채), 멈춘 뒤 마지막 값(G43 — 7·9번 줄)으로 한 번
    typing('G43');
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'G43' }));
    expect(count.textContent).toBe('');
    await until(() => count.textContent === '2개');

    // 조합이 아닌 Enter는 다음 찾기, Esc는 칸을 비우고 코드 목록으로(그대로)
    expect(key(input, { key: 'Enter' }).defaultPrevented).toBe(true);
    expect([sel(), count.textContent]).toEqual([7, '1/2']);
    key(input, { key: 'Escape' });
    expect([input.value, document.activeElement === root.querySelector('.code-list')]).toEqual(['', true]);

    // (다) 「:줄 번호」·N 번호: 전각 쌍점·숫자·전각 공백·전각 N도 반각과 같은 줄로(줄마다 다른 줄 — 앞 줄에 머물러 통과하지 않게)
    input.focus();
    const go: [string, number][] = [
      [':12', 11],
      [':１１', 10],
      ['：１０', 9],
      [`:${WIDE_SPACE}９`, 8],
      ['Ｎ５０', 6],
      ['ｎ１００', 11],
      [':5', 4],
    ];
    const went: [string, number][] = [];
    for (const [q] of go) {
      input.value = q;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      key(input, { key: 'Enter' });
      went.push([q, sel()]);
    }
    expect(went).toEqual(go);
    expect(uncaught).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(4000);
  });

  it('(나)(다) 깎기 탭 숫자 칸: 다시 그린 칸(196차 친 글 되살림)의 조합 Enter는 값을 걸지 않고 보통 Enter만 한 번 — 전각 숫자는 브라우저가 다듬은 빈 값 + badInput에 오류 글', async () => {
    const t0 = Date.now();
    localStorage.setItem('opencad-nc.sim', JSON.stringify({ res: 256, color: 'depth', paths: true }));
    const { app, root } = makeApp();
    expect(await app.openBuffer('opencad-sample.nc', enc(ncSampleProgram()))).toBe(true);
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('sim');
    await until(() => !!root.querySelector('.panel-body .sim-status'));
    const body = (): Element => root.querySelector('.panel-body')!;
    const ctl = (label: string): HTMLInputElement => [...body().querySelectorAll<HTMLInputElement>('input')].find((el) => el.getAttribute('aria-label') === label)!;
    const done = (): boolean => {
      const s = api.state.sim;
      return !!s && s.on && !s.computing && !!s.stats;
    };
    const X = 'X 범위 — 최대';
    body().querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    const typed = ctl(X);
    typed.focus();
    typed.value = '123.25';
    await until(done);
    // 계산 결과로 탭을 다시 그려 친 글이 새 칸에 남았다(196차 — 이 칸의 Enter가 앱이 내는 change)
    expect([ctl(X) !== typed, document.activeElement === ctl(X), ctl(X).value]).toEqual([true, true, '123.25']);
    const n0 = FakeWorker.inits.length;
    key(ctl(X), { key: 'Enter', isComposing: true, keyCode: 229 });
    key(ctl(X), { key: 'Enter', keyCode: 229 });
    await stays(() => FakeWorker.inits.length === n0);
    const whileComposing = FakeWorker.inits.length - n0;
    key(ctl(X), { key: 'Enter' });
    await until(() => FakeWorker.inits.length > n0);
    expect([whileComposing, FakeWorker.inits.length - n0]).toEqual([0, 1]);
    await until(done);

    // (다) type=number 칸에 전각 숫자: 값 다듬기가 빈 값으로(jsdom도 같음), 브라우저는 badInput — 229차 받는 꼴 글
    const dia = ctl('T1 지름');
    dia.focus();
    dia.value = '１２.５';
    const sanitized = dia.value;
    Object.defineProperty(dia, 'validity', { configurable: true, value: { badInput: true } });
    dia.dispatchEvent(new Event('change', { bubbles: true }));
    const id = dia.getAttribute('aria-describedby');
    expect([sanitized, dia.getAttribute('aria-invalid'), id ? document.getElementById(id)?.textContent : null]).toEqual(['', 'true', '0보다 큰 수를 넣으십시오.']);
    delete (dia as unknown as Record<string, unknown>).validity;
    expect(uncaught).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});
