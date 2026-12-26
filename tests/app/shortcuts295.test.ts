// @vitest-environment jsdom
/**
 * 295차: 단축키 도움말과 실제 동작 일치 감사 — 키보드 단축키 창 표(shortcuts.ts SHORTCUTS)·버튼 풍선 글(title)·aria-keyshortcuts·메뉴 kbd·3D 보기 설명(KEY_HELP)·
 * 시작 화면 키 줄에 적힌 키가 실제로 그 일을 하는지.
 * - 표 줄마다 그 줄의 키 글(「Ctrl/⌘+F」·「Shift+→」·「1~7」)로 KeyboardEvent(key·code·ctrlKey/metaKey·shiftKey)를 만들어 실제 앱(jsdom — 가짜 뷰어)에 보내고
 *   일의 수·상태를 단언한다. Ctrl/⌘ 줄은 macOS·Windows 흉내(navigator.platform·userAgent)에서 Ctrl과 ⌘를 모두 보낸다(앱은 플랫폼을 가르지 않는다 — 둘 다 받아야 표와 같다).
 *   글자 키는 249차 규칙(적힌 라틴 글자 먼저, 한글 입력기 글자·Process는 물리 키 code)대로 자판 꼴(한글 두벌식·독일어 QWERTZ·AZERTY ?)도 함께 보낸다.
 * - 코어가 받는 키(F·1~7·Shift·Tab 돌리기·가상 커서 — 셈 밖)는 앱이 넘기는 몫만 본다: 3D 보기 밖이면 앱이 Viewer3d.handleKey로 한 번 넘기고,
 *   3D 보기 안이면 앱이 막지 않아 코어의 캔버스 듣개(가짜 뷰어가 같은 꼴로 단다)가 한 번 받는다.
 * - 풍선 글에 키를 적은 버튼은 모두 이 시험의 표(TIPS)에 있고 그 키는 단축키 창 표에 있다(찾기 칸의 Enter·Shift+Enter는 칸 몫 — 그 칸에서 그 일을 하는지 본다).
 * - 소스 글: 창 전역 키 처리 자리(keys.ts keyAction·app.ts onKey·measure-lock.ts escTip·undoKey·axisKey·keysnap.ts key)의 키는 모두 표에 있고,
 *   src의 키 듣개 자리는 모두 갈래(창 전역 — 위에서 훑음 · 칸 몫 — 까닭)에 든다(새 듣개를 달고 표·이 시험을 맞추지 않으면 실패).
 * 어긴 것은 목록 전체를 메시지로 낸다. 감사 표는 .runtime/r295/progress.md. 기다림은 마감 시간 안 조건(ci-guard 13번), 맡은 조각은 미리 받는다(5번),
 * 깎기 탭은 켜지 않고(18번 — 판재 한 가공씩은 깎기 탭 문맥만 흉내), 창 듣개·전역 가짜는 시험 끝에 되돌린다(19번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
    static grids: boolean[] = [];
    /** 코어 handleKey가 받은 키(앱이 넘긴 것과 캔버스 듣개가 받은 것 — 「shift+」는 Shift를 함께 누른 이름 키) */
    static got: string[] = [];
    /** 찍은 측정 점 수(Esc가 지운다 — 코어 clearMeasure 흉내) */
    static points = 0;
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    measureHoverSnap = null;
    measureHoverLock = null;
    measureInferenceLock = null;
    measureLabelRect = null;
    keyboardCursor: unknown = null;
    viewCubeRect = null;
    gridVisible = true;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      // 코어의 캔버스 키 듣개(opts.keyboard — 캔버스가 받은 키를 handleKey로)와 같은 꼴
      this.canvas.addEventListener('keydown', (e) => this.handleKey(e));
      wrap.append(this.canvas);
      host.append(wrap);
      FakeViewer.last = this;
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setGridVisible(on: boolean): void {
      this.gridVisible = on;
      FakeViewer.grids.push(on);
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    handleKey(e: KeyboardEvent): boolean {
      FakeViewer.got.push(`${e.shiftKey && e.key !== 'Shift' && e.key.length > 1 ? 'shift+' : ''}${e.key}`);
      if (e.key === 'Escape' && FakeViewer.points > 0) {
        FakeViewer.points = 0;
        return true;
      }
      return e.key === 'f' || e.key === 'F' || /^[1-7]$/.test(e.key);
    }
    get measurePointCount(): number {
      return FakeViewer.points;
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
      // 읽는 중 Esc(읽기 멈추기) 확인용: 이 이름은 끝나지 않는다
      if (name === 'hang.nc') return new Promise<never>(() => {});
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { KEY_HELP } from '../../src/app/keysnap';
import { MeasureLock } from '../../src/app/measure-lock';
import { RecentStore } from '../../src/app/recent';
import { SHORTCUTS, type ShortcutRow } from '../../src/app/shortcuts';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(sim-timers.ts — 이 파일은 깎기 탭을 켜지 않지만 sim-timers262 가드 꼴 그대로)
useSimTimers();

const ROOT = join(__dirname, '../..');
/** 0부터 센 줄: 7·9 = G43 */
const PROG = ['%', 'O0295', 'N10 G21 G90 G17', 'N20 T1 M6', 'N30 G0 X0 Y0 Z5', 'N40 G1 Z-1 F100', 'N50 G1 X10', 'N60 G43 H1 Z5', 'N70 G1 Y10', 'N80 G43 H1 Z3', 'N90 G1 X0 Y0', 'N100 M30', '%', ''].join('\n');
const G43 = [7, 9];

type Init = KeyboardEventInit & { key: string };
/** 표의 키 이름 → key·code */
const NAMED: Record<string, Init> = {
  '→': { key: 'ArrowRight', code: 'ArrowRight' },
  '←': { key: 'ArrowLeft', code: 'ArrowLeft' },
  '↑': { key: 'ArrowUp', code: 'ArrowUp' },
  '↓': { key: 'ArrowDown', code: 'ArrowDown' },
  Space: { key: ' ', code: 'Space' },
  Esc: { key: 'Escape', code: 'Escape' },
  Enter: { key: 'Enter', code: 'Enter' },
  Tab: { key: 'Tab', code: 'Tab' },
  Shift: { key: 'Shift', code: 'ShiftLeft' },
  F7: { key: 'F7', code: 'F7' },
  '?': { key: '?', code: 'Slash' },
};
/** 표의 키 글 하나 → 보낼 keydown(1~7은 펼침, Ctrl/⌘는 Ctrl·⌘ 둘, 글자는 작은 글자 key·물리 키 code) */
function inits(label: string): Init[] {
  const range = /^(\d)~(\d)$/.exec(label);
  if (range) return Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, i) => ({ key: String(Number(range[1]) + i), code: `Digit${Number(range[1]) + i}` }));
  const parts = label.split('+');
  const last = parts.pop()!;
  const base: Init = NAMED[last] ?? (/^[A-Z]$/.test(last) ? { key: last.toLowerCase(), code: `Key${last}` } : { key: last });
  const one: Init = { ...base, shiftKey: parts.includes('Shift') || base.key === 'Shift' || base.key === '?' };
  return parts.includes('Ctrl/⌘') ? [{ ...one, ctrlKey: true }, { ...one, metaKey: true }] : [one];
}
const rowInits = (r: ShortcutRow): Init[] => r.keys.flatMap(inits);
/** 코어가 받은 키 이름(가짜 뷰어 handleKey와 같은 꼴) */
const coreName = (k: Init): string => `${k.shiftKey && k.key !== 'Shift' && k.key.length > 1 ? 'shift+' : ''}${k.key}`;
const show = (k: Init): string => `${k.ctrlKey ? 'Ctrl+' : ''}${k.metaKey ? '⌘+' : ''}${k.shiftKey ? 'Shift+' : ''}${JSON.stringify(k.key)}(${k.code ?? ''})`;
/** 표의 키(줄 키 글·「+」로 나눈 조각·1~7 펼침) — 다른 자리에 적힌 키를 견준다 */
const tableKeys = (): Set<string> => {
  const out = new Set<string>();
  for (const g of SHORTCUTS)
    for (const r of g.rows)
      for (const k of r.keys) {
        out.add(k);
        for (const p of k.split('+')) out.add(p);
        const range = /^(\d)~(\d)$/.exec(k);
        if (range) for (let d = Number(range[1]); d <= Number(range[2]); d++) out.add(String(d));
      }
  return out;
};
const ARROWS = ['→', '←', '↑', '↓'];
/** 소스 글의 key 값 → 표의 키 이름 */
const NAME: Record<string, string> = { ' ': 'Space', Spacebar: 'Space', Escape: 'Esc', ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓' };

/** macOS·Windows 흉내(앱은 플랫폼을 읽지 않는다 — 두 꼴에서 같은 일을 해야 표의 「Ctrl/⌘」와 같다) */
const PLATFORMS = [
  ['macOS', 'MacIntel', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'],
  ['Windows', 'Win32', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'],
] as const;
function onPlatform(platform: string, ua: string): void {
  Object.defineProperty(navigator, 'platform', { value: platform, configurable: true });
  Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
}

async function until(ok: () => boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 앱이 창에 단 듣개(시험 끝에 뗀다 — 254·256차 꼴) */
const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/payload');
  await import('opencad-viewer3d');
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  fake.FakeViewer.grids.length = 0;
  fake.FakeViewer.got.length = 0;
  fake.FakeViewer.points = 0;
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'platform');
  Reflect.deleteProperty(navigator, 'userAgent');
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('295차: 단축키 표·풍선 글·aria에 적힌 키는 실제로 그 일을 한다', () => {
  it('표 줄마다 그 키를 실제 앱에 보내면 적힌 일이 한 번 일어나고(macOS·Windows, Ctrl·⌘, 자판 꼴), 풍선 글·메뉴 kbd·3D 보기 설명·키 줄의 키는 표에 있다', async () => {
    const t0 = Date.now();
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const add = window.addEventListener.bind(window) as (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
    vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => {
      if (fn) added.push([type, fn, opts]);
      add(type, fn, opts);
    }) as unknown as typeof window.addEventListener);
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
    expect(await app.openBuffer('k295.nc', new TextEncoder().encode(PROG).buffer as ArrayBuffer)).toBe(true);
    const api = window.opencadApp!;
    api.togglePanel(true);
    const fv = (): InstanceType<typeof fake.FakeViewer> => fake.FakeViewer.last!;
    const core = fake.FakeViewer.got;

    // 일을 세는 자리(부르는 그대로 — 고르기 창·측정 잠금·Shift 접선만 세기만)
    const play = vi.spyOn(app, 'togglePlay');
    const step = vi.spyOn(app, 'stepMove');
    const line = vi.spyOn(app, 'stepLine');
    const open = vi.spyOn(app, 'chooseFile').mockImplementation(() => {});
    const arrow = vi.spyOn(MeasureLock.prototype, 'arrow').mockImplementation(() => {});
    const shiftDown = vi.spyOn(MeasureLock.prototype, 'shiftDown').mockImplementation(() => {});
    let directing = false;
    vi.spyOn(MeasureLock.prototype, 'directing', 'get').mockImplementation(() => directing);

    const send = (where: 'body' | 'canvas' | 'code' | HTMLElement, k: Init): KeyboardEvent => {
      let el: HTMLElement;
      if (where === 'body') {
        (document.activeElement as HTMLElement | null)?.blur?.();
        el = document.body;
      } else {
        el = where === 'canvas' ? fv().canvas : where === 'code' ? root.querySelector<HTMLElement>('.code-list')! : where;
        el.focus();
      }
      const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...k });
      el.dispatchEvent(ev);
      return ev;
    };
    const keyup = (k: Init): void => void document.body.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, ...k }));
    const measure = async (on: boolean): Promise<void> => {
      app.toggleMeasure(on);
      expect(await until(() => api.state.measuring === on && (!on || (api.state.measureTools && fv().measureMode)))).toBe(true);
    };
    const dialogs = (): number => document.querySelectorAll('[aria-modal="true"]').length;
    const findInput = (): HTMLInputElement | null => root.querySelector<HTMLInputElement>('.code-search input');
    const next = (cur: number): number => G43.find((l) => l > cur) ?? G43[0]!;
    const prev = (cur: number): number => [...G43].reverse().find((l) => l < cur) ?? G43[G43.length - 1]!;
    /** 코어가 받은 키가 꼭 그 하나인지 */
    const coreOnce = (where: string, k: Init, out: string[]): void => {
      if (core.join('|') !== coreName(k)) out.push(`${where} ${show(k)}: 코어가 받은 키 ${JSON.stringify(core)} — ${coreName(k)} 하나여야`);
    };
    /** 코어 몫 키를 보내고 코어가 한 번 받았는지(앱이 그 키로 앱 일을 하지 않았는지 — 걸음·줄·잠금 셈 그대로) */
    const toCore = (where: 'body' | 'canvas', k: Init, out: string[]): void => {
      const before = [step.mock.calls.length, line.mock.calls.length, arrow.mock.calls.length];
      core.length = 0;
      send(where, k);
      coreOnce(where, k, out);
      const after = [step.mock.calls.length, line.mock.calls.length, arrow.mock.calls.length];
      if (after.join() !== before.join()) out.push(`${where} ${show(k)}: 코어 몫 키인데 앱이 걸음·줄·잠금을 함(${before} → ${after})`);
    };
    const axisOf: Record<string, string | null> = { ArrowRight: 'x', ArrowLeft: 'y', ArrowUp: 'z', ArrowDown: null };

    type Exec = (ks: Init[]) => Promise<string[]> | string[];
    const EXEC: Record<string, Exec> = {
      '보기 도구|F|전체 보기': (ks) => {
        const out: string[] = [];
        for (const where of ['body', 'canvas'] as const) for (const k of ks) toCore(where, k, out);
        return out;
      },
      '보기 도구|1~7|표준 뷰': (ks) => {
        const out: string[] = [];
        for (const where of ['body', 'canvas'] as const) for (const k of ks) toCore(where, k, out);
        return out;
      },
      '보기 도구|F7|격자': (ks) => {
        const out: string[] = [];
        for (const k of ks)
          for (let i = 0; i < 2; i++) {
            const n = fake.FakeViewer.grids.length;
            const was = fv().gridVisible;
            const ev = send('body', k);
            if (fake.FakeViewer.grids.length !== n + 1 || fv().gridVisible === was || !ev.defaultPrevented) out.push(`${show(k)}: 격자 켜고 끄기 ${n} → ${fake.FakeViewer.grids.length}·${was} → ${fv().gridVisible}·막음 ${ev.defaultPrevented}`);
          }
        return out;
      },
      '재생|Space|재생/멈춤': (ks) => {
        const out: string[] = [];
        for (const k of ks)
          for (let i = 0; i < 2; i++) {
            const was = api.state.playing;
            const n = play.mock.calls.length;
            const ev = send('body', k);
            if (api.state.playing === was || play.mock.calls.length !== n + 1 || !ev.defaultPrevented) out.push(`${show(k)}: 재생 ${was} → ${api.state.playing}·부름 ${play.mock.calls.length - n}`);
          }
        return out;
      },
      '재생|→ ←|다음 이동 · 이전 이동': (ks) => {
        const out: string[] = [];
        for (const k of ks) {
          const n = step.mock.calls.length;
          send('body', k);
          const got = step.mock.calls.slice(n).map((c) => c[0]);
          const want = k.key === 'ArrowRight' ? 1 : -1;
          if (got.join() !== String(want) || api.state.playSec === null) out.push(`${show(k)}: 한 이동 걷기 ${JSON.stringify(got)}(${want}이어야)·재생 자리 ${api.state.playSec}`);
        }
        return out;
      },
      '재생|Shift+→ Shift+←|다음·이전 이동(10개씩)': (ks) => {
        const out: string[] = [];
        for (const k of ks) {
          const n = step.mock.calls.length;
          send('body', k);
          const got = step.mock.calls.slice(n).map((c) => c[0]);
          const want = k.key === 'ArrowRight' ? 10 : -10;
          if (got.join() !== String(want)) out.push(`${show(k)}: 걷기 ${JSON.stringify(got)}(${want}이어야)`);
        }
        return out;
      },
      // 판재 깎기 탭에서 가공 하나씩 따라가기: 깎기 탭(SimView)을 세우지 않고 그 문맥(재생할 수 없음·한 가공씩 됨)만 흉내 — 앱 키가 stepBy로 보내는지
      '재생|→ ←|다음 가공 · 이전 가공': (ks) => {
        const out: string[] = [];
        const can = vi.spyOn(app as unknown as { canPlay(): boolean }, 'canPlay').mockReturnValue(false);
        const stepBy = vi.fn();
        const host = app as unknown as { sim: unknown };
        host.sim = new Proxy({ canStepOps: true, stepBy } as Record<string | symbol, unknown>, { get: (t, p) => (p in t ? t[p] : () => null) });
        try {
          for (const k of ks) {
            const n = stepBy.mock.calls.length;
            const s = step.mock.calls.length;
            send('body', k);
            const got = stepBy.mock.calls.slice(n).map((c) => c[0]);
            const want = k.key === 'ArrowRight' ? 1 : -1;
            if (got.join() !== String(want) || step.mock.calls.length !== s) out.push(`${show(k)}: 한 가공씩 ${JSON.stringify(got)}(${want}이어야)·이동 걷기 ${step.mock.calls.length - s}`);
          }
        } finally {
          host.sim = null;
          can.mockRestore();
        }
        return out;
      },
      '코드|↓ ↑|다음 줄 · 이전 줄': (ks) => {
        const out: string[] = [];
        // 가운데 줄에서(처음·끝 줄이면 ↑·↓가 그 자리에 머문다)
        api.selectLine(4);
        for (const where of ['canvas', 'code'] as const)
          for (const k of ks) {
            const n = line.mock.calls.length;
            const was = api.state.selLine;
            send(where, k);
            const got = line.mock.calls.slice(n).map((c) => c[0]);
            const want = k.key === 'ArrowDown' ? 1 : -1;
            if (got.join() !== String(want) || api.state.selLine === was) out.push(`${where} ${show(k)}: 줄 옮기기 ${JSON.stringify(got)}(${want}이어야)·고른 줄 ${was} → ${api.state.selLine}`);
          }
        return out;
      },
      '코드|Ctrl/⌘+F|코드에서 찾기': (ks) => {
        const out: string[] = [];
        // (라) 한글 두벌식 자판의 F 자리(ㄹ) — 249차 latinKey
        const all = [...ks, { key: 'ㄹ', code: 'KeyF', ctrlKey: true }];
        for (const [os, p, ua] of PLATFORMS) {
          onPlatform(p, ua);
          for (const k of all) {
            const ev = send('body', k);
            if (document.activeElement !== findInput() || !ev.defaultPrevented) out.push(`${os} ${show(k)}: 찾기 칸에 초점 ${document.activeElement === findInput()}·막음 ${ev.defaultPrevented}`);
          }
        }
        return out;
      },
      '코드|Ctrl/⌘+G|다음 찾기': (ks) => {
        const out: string[] = [];
        const input = findInput();
        if (!input) return ['찾기 칸이 없음(Ctrl/⌘+F 줄 뒤여야)'];
        input.value = 'G43';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const c0 = api.state.selLine;
        send(input, { key: 'Enter', code: 'Enter' });
        if (api.state.selLine !== next(c0)) out.push(`찾기 칸 Enter: ${c0} → ${api.state.selLine}(${next(c0)}이어야)`);
        const all = [...ks, { key: 'ㅎ', code: 'KeyG', ctrlKey: true }];
        for (const [os, p, ua] of PLATFORMS) {
          onPlatform(p, ua);
          for (const k of all) {
            const cur = api.state.selLine;
            const ev = send('body', k);
            if (api.state.selLine !== next(cur) || !ev.defaultPrevented) out.push(`${os} ${show(k)}: 다음 찾기 ${cur} → ${api.state.selLine}(${next(cur)}이어야)·막음 ${ev.defaultPrevented}`);
          }
        }
        return out;
      },
      '측정|Shift|측정 중 방향 잠금': async (ks) => {
        const out: string[] = [];
        await measure(true);
        directing = true;
        const shiftUp = vi.spyOn(MeasureLock.prototype, 'shiftUp').mockImplementation(() => {});
        for (const where of ['body', 'canvas'] as const)
          for (const k of ks) {
            const n = shiftDown.mock.calls.length;
            const u = shiftUp.mock.calls.length;
            core.length = 0;
            send(where, k);
            keyup(k);
            coreOnce(where, k, out);
            if (shiftDown.mock.calls.length !== n + 1 || shiftUp.mock.calls.length !== u + 1) out.push(`${where} ${show(k)}: 원호 접선 잠금 누름 ${shiftDown.mock.calls.length - n}·뗌 ${shiftUp.mock.calls.length - u}(하나씩이어야)`);
          }
        shiftUp.mockRestore();
        return out;
      },
      '측정|→ ← ↑|X·Y·Z축 방향 잠그기(다시 누르면 풀기)': (ks) => lockArrows(ks),
      '측정|↓|지금 방향 잠그기(다시 누르면 풀기)': (ks) => lockArrows(ks),
      '측정|Tab Shift+Tab|마우스 커서 자리에 겹친 후보 돌리기': (ks) => {
        const out: string[] = [];
        for (const k of ks) {
          core.length = 0;
          const ev = send('canvas', k);
          coreOnce('canvas', k, out);
          if (ev.defaultPrevented) out.push(`${show(k)}: 앱이 막음(코어 몫)`);
        }
        return out;
      },
      '측정|Esc|찍은 점과 결과 지우기': async (ks) => {
        const out: string[] = [];
        for (const where of ['body', 'canvas'] as const)
          for (const k of ks) {
            fake.FakeViewer.points = 1;
            core.length = 0;
            send(where, k);
            if (fake.FakeViewer.points !== 0 || !api.state.measuring) out.push(`${where} ${show(k)}: 찍은 점 ${fake.FakeViewer.points}(0이어야)·측정 ${api.state.measuring}(켠 채)`);
            coreOnce(where, k, out);
          }
        directing = false;
        await measure(false);
        return out;
      },
      '가상 커서|Enter|가상 커서 켜기': (ks) => {
        const out: string[] = [];
        fv().keyboardCursor = null;
        for (const k of ks) toCore('canvas', k, out);
        return out;
      },
      '가상 커서|← → ↑ ↓|커서 옮기기': (ks) => cursorKeys(ks),
      '가상 커서|Shift+← Shift+→ Shift+↑ Shift+↓|커서 크게 옮기기': (ks) => cursorKeys(ks),
      '가상 커서|Tab Shift+Tab|겹친 후보 돌리기': (ks) => cursorKeys(ks),
      '가상 커서|Enter|고르거나 찍기': (ks) => cursorKeys(ks),
      '가상 커서|Esc|가상 커서 끄기': (ks) => {
        api.selectLine(4);
        const out = cursorKeys(ks);
        if (api.state.selLine !== 4) out.push(`가상 커서 Esc가 고른 줄까지 지움(4 → ${api.state.selLine})`);
        return out;
      },
      '가상 커서|X Y Z|X·Y·Z축 방향 잠그기(다시 누르면 풀기)': async (ks) => {
        // (라) 독일어 QWERTZ(Z 글자는 Y 자리)·한글 두벌식(ㅌ은 X 자리)·Caps Lock 큰 글자
        return lockLetters([...ks.map((k) => [k, k.key] as const), [{ key: 'z', code: 'KeyY' }, 'z'], [{ key: 'ㅌ', code: 'KeyX' }, 'x'], [{ key: 'X', code: 'KeyX' }, 'x']]);
      },
      '가상 커서|L|지금 방향 잠그기(다시 누르면 풀기)': async (ks) => lockLetters([...ks.map((k) => [k, null] as const), [{ key: 'ㅣ', code: 'KeyL' }, null], [{ key: 'Process', code: 'KeyL' }, null]]),
      '기타|Ctrl/⌘+O|파일 열기': (ks) => {
        const out: string[] = [];
        const all = [...ks, { key: 'ㅐ', code: 'KeyO', ctrlKey: true }];
        for (const [os, p, ua] of PLATFORMS) {
          onPlatform(p, ua);
          for (const k of all) {
            const n = open.mock.calls.length;
            const ev = send('body', k);
            if (open.mock.calls.length !== n + 1 || !ev.defaultPrevented) out.push(`${os} ${show(k)}: 고르기 창 ${open.mock.calls.length - n}번(한 번이어야)·막음 ${ev.defaultPrevented}`);
          }
        }
        return out;
      },
      '기타|Esc|고른 것 지우기': (ks) => {
        const out: string[] = [];
        for (const k of ks) {
          api.selectLine(4);
          send('body', k);
          if (api.state.selLine !== -1) out.push(`${show(k)}: 고른 줄 ${api.state.selLine}(-1이어야)`);
        }
        return out;
      },
      '기타|?|키보드 단축키': async (ks) => {
        const out: string[] = [];
        // (라) AZERTY의 ?는 M 자리(code KeyM) — 적힌 글자로 받는다(249차)
        for (const k of [...ks, { key: '?', code: 'KeyM', shiftKey: true }]) {
          const ev = send('body', k);
          const opened = await until(() => dialogs() === 1);
          if (!opened || !ev.defaultPrevented) out.push(`${show(k)}: 단축키 창 ${dialogs()}개·막음 ${ev.defaultPrevented}`);
          if (opened) send(document.activeElement as HTMLElement, { key: 'Escape', code: 'Escape' });
          if (!(await until(() => dialogs() === 0))) out.push(`${show(k)}: 창이 닫히지 않음`);
        }
        return out;
      },
    };
    /** 측정 첫 점 뒤 화살표 잠금(3D 보기 밖 — 가상 커서 꺼짐): 측정을 켜 둔 채 */
    async function lockArrows(ks: Init[]): Promise<string[]> {
      const out: string[] = [];
      if (!api.state.measuring) await measure(true);
      directing = true;
      for (const k of ks) {
        const n = arrow.mock.calls.length;
        const s = step.mock.calls.length;
        const ev = send('body', k);
        const got = arrow.mock.calls.slice(n).map((c) => c[0]);
        if (JSON.stringify(got) !== JSON.stringify([axisOf[k.key]]) || step.mock.calls.length !== s || !ev.defaultPrevented) out.push(`${show(k)}: 잠금 ${JSON.stringify(got)}(${JSON.stringify([axisOf[k.key]])}이어야)·이동 걷기 ${step.mock.calls.length - s}`);
      }
      return out;
    }
    /** 가상 커서가 켜진 3D 보기의 키: 앱은 막지 않고 코어가 한 번 받는다 */
    function cursorKeys(ks: Init[]): string[] {
      const out: string[] = [];
      fv().keyboardCursor = { x: 10, y: 10 };
      for (const k of ks) toCore('canvas', k, out);
      fv().keyboardCursor = null;
      return out;
    }
    /** 가상 커서가 켜진 동안 측정 첫 점 뒤 글자 잠금(measure-lock.ts axisKey) */
    async function lockLetters(cases: (readonly [Init, string | null])[]): Promise<string[]> {
      const out: string[] = [];
      await measure(true);
      directing = true;
      fv().keyboardCursor = { x: 10, y: 10 };
      for (const [k, want] of cases) {
        const n = arrow.mock.calls.length;
        const ev = send('canvas', k);
        const got = arrow.mock.calls.slice(n).map((c) => c[0]);
        if (JSON.stringify(got) !== JSON.stringify([want]) || !ev.defaultPrevented) out.push(`${show(k)}: 잠금 ${JSON.stringify(got)}(${JSON.stringify([want])}이어야)·막음 ${ev.defaultPrevented}`);
      }
      fv().keyboardCursor = null;
      directing = false;
      await measure(false);
      return out;
    }

    const bad: string[] = [];
    const used = new Set<string>();
    for (const g of SHORTCUTS)
      for (const r of g.rows) {
        const id = `${g.title}|${r.keys.join(' ')}|${r.label}`;
        const run = EXEC[id];
        if (!run) {
          bad.push(`표 줄 「${id}」을 보낼 길이 이 시험에 없음 — 그 키가 하는 일을 더할 것`);
          continue;
        }
        used.add(id);
        bad.push(...(await run(rowInits(r))).map((m) => `「${id}」 ${m}`));
      }
    for (const id of Object.keys(EXEC)) if (!used.has(id)) bad.push(`이 시험의 줄 「${id}」이 표에 없음(표에서 빠짐)`);

    // ── 풍선 글(title)·메뉴 kbd·3D 보기 설명·aria-keyshortcuts·시작 화면 키 줄 ──
    const table = tableKeys();
    /** 키를 적은 풍선 글 → 표의 키(local: 그 칸 안 키 — 그 칸에서 본다) */
    const TIPS: Record<string, { keys: string[]; local?: true }> = {
      '파일 열기 (Ctrl+O)': { keys: ['Ctrl/⌘+O'] },
      '전체 보기 (F)': { keys: ['F'] },
      '표준 뷰 (1 앞 · 2 뒤 · 3 왼쪽 · 4 오른쪽 · 5 위 · 6 아래 · 7 등각)': { keys: ['1~7'] },
      '바닥 격자 (F7)': { keys: ['F7'] },
      '두 점 거리·dx·dy·dz (Esc로 지우기)': { keys: ['Esc'] },
      '공구 경로 재생 / 멈춤 (Space)': { keys: ['Space'] },
      '재생 / 멈춤 (Space)': { keys: ['Space'] },
      '이전 이동 (←, Shift+← 10개)': { keys: ['←', 'Shift+←'] },
      '다음 이동 (→, Shift+→ 10개)': { keys: ['→', 'Shift+→'] },
      '읽기 멈추기 (Esc) — 열린 문서는 그대로 둡니다': { keys: ['Esc'] },
      '이전 찾기 (Shift+Enter)': { keys: ['Shift+Enter'], local: true },
      '다음 찾기 (Enter)': { keys: ['Enter'], local: true },
    };
    const HINT = /\([^()]*(?:Ctrl|⌘|Shift|Esc|Enter|Space|F\d+|[←→↑↓])[^()]*\)|\((?:F|\d [^()]*)\)/;
    const titles = [...new Set([...root.querySelectorAll<HTMLElement>('button[title], a[title], input[title], select[title], [role="separator"][title]')].map((e) => e.title))];
    const hinted = titles.filter((t) => HINT.test(t)).sort();
    for (const t of hinted) if (!TIPS[t]) bad.push(`풍선 글 「${t}」에 키가 적혔는데 이 시험의 표(TIPS)에 없음 — 그 키가 하는 일을 보고 더할 것`);
    for (const [t, v] of Object.entries(TIPS)) {
      if (!titles.includes(t)) bad.push(`TIPS 「${t}」 풍선 글이 앱에 없음`);
      if (!v.local) for (const k of v.keys) if (!table.has(k)) bad.push(`풍선 글 「${t}」의 키 ${k}가 단축키 창 표에 없음`);
    }
    // 찾기 칸 안 키(풍선 글 둘): Enter 다음 찾기, Shift+Enter 이전 찾기
    const input = findInput()!;
    for (const [k, go] of [[{ key: 'Enter', code: 'Enter' }, next], [{ key: 'Enter', code: 'Enter', shiftKey: true }, prev]] as const) {
      const cur = api.state.selLine;
      send(input, k);
      if (api.state.selLine !== go(cur)) bad.push(`찾기 칸 ${show(k)}: ${cur} → ${api.state.selLine}(${go(cur)}이어야)`);
    }
    // 메뉴 kbd(설정 ?·표준 뷰 1~7)
    const kbds = [...root.querySelectorAll('kbd')].map((e) => e.textContent ?? '');
    for (const k of kbds) if (!table.has(k)) bad.push(`메뉴 kbd 「${k}」가 표에 없음`);
    // 3D 보기 설명(aria-description — 화면 읽기)에 적힌 키
    if (fv().canvas.getAttribute('aria-description') !== KEY_HELP) bad.push('3D 보기 설명이 KEY_HELP가 아님');
    for (const [word, keys] of [['Enter', ['Enter']], ['화살표', ARROWS], ['Tab', ['Tab']], ['Esc', ['Esc']], ['X·Y·Z', ['X', 'Y', 'Z']], ['L로', ['L']], ['Shift+Tab', ['Shift+Tab']]] as const) {
      if (!KEY_HELP.includes(word)) bad.push(`KEY_HELP에 「${word}」가 없음(이 시험 목록을 맞출 것)`);
      for (const k of keys) if (!table.has(k)) bad.push(`KEY_HELP의 키 ${k}가 표에 없음`);
    }
    // aria-keyshortcuts(없음 — 생기면 그 값의 키가 표에 있어야)
    for (const el of document.querySelectorAll('[aria-keyshortcuts]'))
      for (const k of (el.getAttribute('aria-keyshortcuts') ?? '').split(/\s+/)) if (!table.has(k.replace(/^(Control|Meta)\+/, 'Ctrl/⌘+'))) bad.push(`aria-keyshortcuts ${k}가 표에 없음`);
    // 시작 화면 키 줄: 「키 일」 쌍마다 표에 같은 키 줄이 있고 그 일 글을 품는다(Ctrl+O는 표의 Ctrl/⌘+O — Ctrl을 두 플랫폼 모두 받는 것은 위 줄이 봄)
    const keysLine = root.querySelector('.start .keys.fine-only')?.textContent ?? '';
    const pairs = keysLine.replace(/^키: /, '').split(' · ');
    if (pairs.length < 8) bad.push(`시작 화면 키 줄이 짧음: ${keysLine}`);
    for (const p of pairs) {
      const [k, ...rest] = p.split(' ');
      const key = k === 'Ctrl+O' ? 'Ctrl/⌘+O' : k!;
      const what = rest.join(' ');
      if (!SHORTCUTS.some((g) => g.rows.some((r) => r.keys.includes(key) && r.label.includes(what)))) bad.push(`시작 화면 키 줄 「${p}」과 같은 표 줄이 없음`);
    }
    // 읽는 중 Esc(덮개 「취소」 풍선 글): 읽기를 멈추고 열린 문서는 그대로
    void api.open('hang.nc', 'G1 X1');
    const busy = api.state.busy;
    send('body', { key: 'Escape', code: 'Escape' });
    if (!busy || api.state.busy || api.state.docName !== 'k295.nc') bad.push(`읽는 중 Esc: 읽는 중 ${busy} → ${api.state.busy}(멈춰야)·문서 ${api.state.docName}`);

    expect(bad, bad.join('\n')).toEqual([]);
    expect(hinted.length).toBe(Object.keys(TIPS).length);
    expect(uncaught).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(6000);
  });

  it('창 전역 키 처리 자리(소스 글)의 키는 모두 표에 있고, src의 키 듣개 자리는 모두 갈래(창 전역·칸 몫)에 든다', () => {
    const read = (f: string): string => readFileSync(join(ROOT, 'src', f), 'utf8');
    const fn = (src: string, head: string, end: string): string => {
      const i = src.indexOf(head);
      return i < 0 ? '' : src.slice(i, src.indexOf(end, i));
    };
    const keys = read('app/keys.ts');
    const lock = read('app/measure-lock.ts');
    const bodies: [string, string][] = [
      ['keys.ts keyAction', fn(keys, 'export function keyAction(', '\n}\n')],
      ['app.ts onKey', fn(read('app/app.ts'), '  private onKey(', '\n  }\n')],
      ['measure-lock.ts escTip', fn(lock, '  private escTip(', '\n  }\n')],
      ['measure-lock.ts undoKey', fn(lock, '  private undoKey(', '\n  }\n')],
      ['measure-lock.ts axisKey', fn(lock, '  private axisKey(', '\n  }\n')],
      ['keysnap.ts key', fn(read('app/keysnap.ts'), '  key(ev: KeyboardEvent', '\n  }\n')],
    ];
    const bad: string[] = [];
    const found: [string, string][] = [];
    for (const [where, b] of bodies) {
      if (!b) {
        bad.push(`${where}: 함수를 찾지 못함(이 시험의 머리 글을 맞출 것)`);
        continue;
      }
      for (const m of b.matchAll(/\.key\s*[!=]==\s*'([^']*)'/g)) found.push([where, NAME[m[1]!] ?? m[1]!]);
      for (const m of b.matchAll(/\bk === '([a-z])'/g)) found.push([where, `Ctrl/⌘+${m[1]!.toUpperCase()}`]);
      if (/\.key\.startsWith\('Arrow'\)/.test(b)) for (const a of ARROWS) found.push([where, a]);
      if (/ in LOCK_KEYS/.test(b)) for (const m of fn(keys, 'const LOCK_KEYS', '};').matchAll(/(Arrow\w+):/g)) found.push([where, NAME[m[1]!] ?? m[1]!]);
      if (/lockKeyOf\(/.test(b)) for (const m of fn(lock, 'export function lockKeyOf(', '\n}\n').matchAll(/c === '([a-z])'/g)) found.push([where, m[1]!.toUpperCase()]);
    }
    const table = tableKeys();
    for (const [where, k] of found) if (!table.has(k)) bad.push(`${where}: 키 ${k}를 받는데 단축키 창 표에 없음`);
    // 훑기가 비지 않았다(지금 창 전역 키)
    expect([...new Set(found.map(([, k]) => k))].sort()).toEqual(['?', 'Ctrl/⌘+F', 'Ctrl/⌘+G', 'Ctrl/⌘+O', 'Enter', 'Esc', 'F7', 'L', 'Shift', 'Space', 'Tab', 'X', 'Y', 'Z', '←', '↑', '→', '↓'].sort());

    // 키 듣개 자리 갈래: 창 전역(app.ts onKey·Shift 누름/뗌, measure-lock.ts 창 keydown/keyup — 위에서 훑음)과
    // 칸 몫(app.ts 시작 화면 열기 칸 Enter·Space·메뉴 APG ↑↓·Home·End·Tab, panel.ts 탭 줄 APG ←→·Home·End·크기 손잡이 APG 분리자 화살표·Enter·찾기 칸 Enter·Shift+Enter·Esc,
    // sim.ts 깎기 숫자 칸 Enter, shortcuts.ts 창 Esc·Tab, url-dialog.ts 주소로 열기 상자 Esc·Tab(유입 ④-1) — 칸 안 키·풍선 글·APG 꼴이라 단축키 창 표 밖)
    // 615차 edit-ui.ts 둘: 줄을 고치는 칸과 코드 목록(칸 몫 — 하는 법은 칸 위의 줄과 단추의 풍선 글에)
    // 621차 replace-ui.ts 둘: 찾아 바꾸기 상자의 두 칸(칸 몫 — Enter로 다음 칸과 버튼으로)
    const SITES: Record<string, number> = { 'app/app.ts': 4, 'app/edit-ui.ts': 2, 'app/measure-lock.ts': 2, 'app/panel.ts': 1, 'app/panel-late.ts': 2, 'app/replace-ui.ts': 2, 'app/shortcuts.ts': 1, 'app/sim.ts': 1, 'app/url-dialog.ts': 1 };
    const files = (dir: string): string[] =>
      readdirSync(join(ROOT, 'src', dir)).flatMap((n) => {
        const rel = dir ? `${dir}/${n}` : n;
        return statSync(join(ROOT, 'src', rel)).isDirectory() ? files(rel) : /\.ts$/.test(n) ? [rel] : [];
      });
    const sites: Record<string, number> = {};
    for (const f of files('')) {
      const s = read(f);
      const n = (s.match(/addEventListener\(\s*'key(?:down|up)'|\['keydown', 'keyup'\]|^\s*'key(?:down|up)',\s*$|\.onkey(?:down|up|press)\s*=/gm) ?? []).length;
      if (n) sites[f] = n;
    }
    if (JSON.stringify(Object.entries(sites).sort()) !== JSON.stringify(Object.entries(SITES).sort())) bad.push(`키 듣개 자리 ${JSON.stringify(sites)} — 갈래 표 ${JSON.stringify(SITES)}(새 자리는 창 전역이면 위 훑기에, 칸 몫이면 까닭과 함께 이 표에)`);
    expect(bad, bad.join('\n')).toEqual([]);
  });
});
