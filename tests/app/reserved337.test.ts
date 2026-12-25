// @vitest-environment jsdom
/**
 * 337차(브라우저·OS 예약 단축키 충돌 감사): 앱 단축키가 ① 브라우저·OS가 먼저 먹어 웹 쪽이 가로챌 수 없는 키(확실 — 모든 데스크톱 브라우저: Ctrl/⌘+W·T·N·Q, Ctrl+Tab,
 * Ctrl+Shift+N·T·W, Ctrl+PgUp·PgDn, Alt+F4, Mac ⌘+H·M·`)를 쓰려 하지 않는지, ② 브라우저 기본 기능 키(찾기·저장·인쇄·열기·확대·주소창·북마크·새로 고침·개발 도구,
 * 입력 칸 편집 Ctrl/⌘+C·V·X·A·Z)를 뜻 없이 가로채지 않는지 본다. 표는 .runtime/r337/keys-table.md(R1~R16)와 같은 번호.
 * - (가) 정적: keyAction은 확실 예약 키를 어느 자리에서도 고르지 않고, 도움말 글(단축키 창 표·src/app 코드 줄 글·사전 값)에 확실 예약 키가 0이다.
 *   keyAction이 고르는 수식 키 단축키는 Ctrl/⌘+O·F·G와 Shift+Ctrl/⌘+F·G(R5 — 결정 거리 그대로)뿐 — 그 밖 Ctrl/⌘ 글자·숫자·±는 브라우저 몫.
 * - (나) 실제 앱(jsdom): 문서 없음·문서·3D 보기·코드 찾기 칸·정보 탭 칸·단축키 창에서 ②·① 키마다 keydown을 보내, 앱이 맡는 자리에서만 preventDefault하고 그 일을 하며
 *   (R1 파일 고르기·R3·R4 찾기·R6 격자) 그 밖에서는 막지도 전파를 끊지도 않고 아무 일도 하지 않는지(어긴 것 전체를 메시지로).
 * 337차 고침: R2 Shift+Ctrl/⌘+O가 Ctrl/⌘+O처럼 파일 고르기 창을 띄워 Chrome·Edge 북마크 관리자(Firefox Library)를 막았다 — Shift가 있으면 열기로 고르지 않는다(keys.ts).
 * jsdom은 브라우저 예약을 흉내 내지 못한다 — 브라우저가 먼저 먹는지는 표(실기 확인 거리). 뷰어 코어는 가짜(handleKey가 받은 키를 적음), 해석은 워커와 같은 길(parseForView).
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

/** 키를 보내는 초점 자리: 문서 없음(시작 화면 body)·문서(body)·3D 보기(캔버스)·코드 찾기 칸·정보 탭 숫자 칸·키보드 단축키 창(닫기 버튼) */
type Where = 'noDoc' | 'doc' | 'canvas' | 'find' | 'field' | 'dialog';
const WHERE: readonly Where[] = ['noDoc', 'doc', 'canvas', 'find', 'field', 'dialog'];
/** 앱이 할 일(메서드 — 셈만, 몸은 부르지 않음) */
const ACTS = ['chooseFile', 'openFind', 'toggleGrid', 'togglePlay', 'stepMove', 'stepLine'] as const;
type Act = (typeof ACTS)[number];
/** 키 하나: 표 번호·이름·사건 init·앱이 맡는 자리(그 밖은 브라우저 몫 — 막지 않음)·앱이 할 일·보내지 않는 자리 */
interface Key {
  row: string;
  name: string;
  init: KeyboardEventInit;
  app: readonly Where[];
  act?: Act;
  notIn?: readonly Where[];
}
const OPEN_AT: readonly Where[] = ['noDoc', 'doc', 'canvas', 'find'];
const FIND_AT: readonly Where[] = ['doc', 'canvas', 'find'];
/** Ctrl(윈도·리눅스)과 ⌘(Mac) 두 꼴 */
const both = (row: string, name: string, key: string, c: string, opt: { app?: readonly Where[]; act?: Act; shift?: boolean; notIn?: readonly Where[] } = {}): Key[] =>
  (['Ctrl', '⌘'] as const).map((m) => ({
    row,
    name: `${m}+${name}`,
    init: { key, code: c, ctrlKey: m === 'Ctrl', metaKey: m === '⌘', shiftKey: !!opt.shift },
    app: opt.app ?? [],
    act: opt.act,
    notIn: opt.notIn,
  }));
const one = (row: string, name: string, init: KeyboardEventInit, opt: { app?: readonly Where[]; act?: Act; notIn?: readonly Where[] } = {}): Key => ({ row, name, init, app: opt.app ?? [], act: opt.act, notIn: opt.notIn });

/** ② 브라우저 기능 키(앱 뜻이 있는 것과 없는 것)·입력 칸 편집 키·① 확실 예약 키 */
const KEYS: readonly Key[] = [
  ...both('R1', 'O', 'o', 'KeyO', { app: OPEN_AT, act: 'chooseFile' }),
  ...both('R2', 'Shift+O', 'O', 'KeyO', { shift: true }),
  ...both('R3', 'F', 'f', 'KeyF', { app: FIND_AT, act: 'openFind' }),
  ...both('R4', 'G', 'g', 'KeyG', { app: FIND_AT, act: 'openFind' }),
  ...both('R5', 'Shift+F', 'F', 'KeyF', { app: FIND_AT, act: 'openFind', shift: true }),
  ...both('R5', 'Shift+G', 'G', 'KeyG', { app: FIND_AT, act: 'openFind', shift: true }),
  one('R6', 'F7', { key: 'F7', code: 'F7' }, { app: ['doc', 'canvas'], act: 'toggleGrid' }),
  // ② 브라우저 기능 — 앱 뜻 없음(넘김): 저장·인쇄·주소창·북마크·새로 고침·기록·내려받기·검색·확대·축소·원래 크기
  ...(
    [
      ['S', 's', 'KeyS'],
      ['P', 'p', 'KeyP'],
      ['L', 'l', 'KeyL'],
      ['D', 'd', 'KeyD'],
      ['R', 'r', 'KeyR'],
      ['H', 'h', 'KeyH'],
      ['J', 'j', 'KeyJ'],
      ['K', 'k', 'KeyK'],
      ['E', 'e', 'KeyE'],
      ['U', 'u', 'KeyU'],
      ['B', 'b', 'KeyB'],
      ['=', '=', 'Equal'],
      ['-', '-', 'Minus'],
      ['0', '0', 'Digit0'],
    ] as const
  ).flatMap(([n, k, c]) => both('②', n, k, c)),
  ...both('②', '+', '+', 'Equal', { shift: true }),
  ...both('②', 'Shift+Delete', 'Delete', 'Delete', { shift: true }),
  ...['F1', 'F3', 'F5', 'F6', 'F10', 'F11', 'F12'].map((f) => one('②', f, { key: f, code: f })),
  // 입력 칸 편집 키
  ...(
    [
      ['C', 'c', 'KeyC'],
      ['V', 'v', 'KeyV'],
      ['X', 'x', 'KeyX'],
      ['A', 'a', 'KeyA'],
      ['Z', 'z', 'KeyZ'],
      ['Y', 'y', 'KeyY'],
    ] as const
  ).flatMap(([n, k, c]) => both('편집', n, k, c)),
  ...both('편집', 'Shift+Z', 'Z', 'KeyZ', { shift: true }),
  // ① 확실 예약 키(브라우저가 먼저 — 앱이 고르지 않아야). 단축키 창의 Tab은 창 몫(R16 — 수식 키를 보지 않지만 Ctrl+Tab은 브라우저가 먼저)이라 보내지 않는다
  ...(
    [
      ['W', 'w', 'KeyW', false],
      ['T', 't', 'KeyT', false],
      ['N', 'n', 'KeyN', false],
      ['Q', 'q', 'KeyQ', false],
      ['Shift+W', 'W', 'KeyW', true],
      ['Shift+T', 'T', 'KeyT', true],
      ['Shift+N', 'N', 'KeyN', true],
      ['PageUp', 'PageUp', 'PageUp', false],
      ['PageDown', 'PageDown', 'PageDown', false],
    ] as const
  ).flatMap(([n, k, c, s]) => both('①', n, k, c, { shift: s })),
  one('①', 'Ctrl+Tab', { key: 'Tab', code: 'Tab', ctrlKey: true }, { notIn: ['dialog'] }),
  one('①', 'Ctrl+Shift+Tab', { key: 'Tab', code: 'Tab', ctrlKey: true, shiftKey: true }, { notIn: ['dialog'] }),
  one('①', 'Alt+F4', { key: 'F4', code: 'F4', altKey: true }),
  one('①', '⌘+H', { key: 'h', code: 'KeyH', metaKey: true }),
  one('①', '⌘+M', { key: 'm', code: 'KeyM', metaKey: true }),
  one('①', '⌘+`', { key: '`', code: 'Backquote', metaKey: true }),
];

/** 확실 예약 키를 적은 도움말 글 꼴(Ctrl·Strg·⌘ + W·T·N·Q·Tab·PgUp·PgDn, Alt+F4, ⌘+H·M·`) */
const SURE_TEXT = /(?:Ctrl|Strg|Cmd|⌘)(?:\/⌘)?\+(?:Shift\+|Umschalt\+)?(?:W|T|N|Q|Tab|PgUp|PgDn|PageUp|PageDown|Bild)(?![\w가-힣])|Alt\+F4|⌘\+?[HM`](?![\w가-힣])/i;
/** 확실 예약 키 사건 꼴(keyAction 문맥 — 글자는 적힌 key) */
const SURE: readonly (readonly [string, Partial<KeyContext>])[] = [
  ...['w', 't', 'n', 'q', 'W', 'T', 'N', 'Tab', 'PageUp', 'PageDown'].flatMap((k) =>
    [{ ctrl: true }, { meta: true }].flatMap((m) => [false, true].map((s): readonly [string, Partial<KeyContext>] => [`${m.ctrl ? 'Ctrl' : '⌘'}+${s ? 'Shift+' : ''}${k}`, { ...m, shift: s, key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k }])),
  ),
  ['Alt+F4', { alt: true, key: 'F4', code: 'F4' }],
  ['⌘+H', { meta: true, key: 'h', code: 'KeyH' }],
  ['⌘+M', { meta: true, key: 'm', code: 'KeyM' }],
  ['⌘+`', { meta: true, key: '`', code: 'Backquote' }],
];
const BASE: KeyContext = { key: '', ctrl: false, meta: false, alt: false, editable: false, onButton: false, onCanvas: false, hasDoc: true, canPlay: true, hasCode: true };
const CONTEXTS: readonly Partial<KeyContext>[] = [{}, { onCanvas: true }, { inCode: true }, { hasDoc: false }, { measureDirecting: true }, { canStepOps: true }, { charKeysOff: true }, { onButton: true }, { keyCursor: true, onCanvas: true }];

// ───────────────────────── DOM 도우미 ─────────────────────────
/** 조건이 설 때까지(마감 8초 — ci-guard 13번: 횟수가 아니라 시간과 조건, vi.waitFor) */
const until = (ok: () => boolean, what: string): Promise<void> =>
  vi.waitFor(
    () => {
      if (!ok()) throw new Error(`기다림: ${what}`);
    },
    { timeout: 8000, interval: 5 },
  );
/** 칸 이름: aria-label → 감싼 label의 이름 칸(.name) */
const nameOf = (el: Element): string => el.getAttribute('aria-label') ?? el.closest('label')?.querySelector('.name')?.textContent?.trim() ?? el.tagName.toLowerCase();
const byName = (name: string): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('input, select')].find((c) => nameOf(c) === name);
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

describe('337차 (가) 예약 키 — 정적', () => {
  it('① 확실 예약 키는 keyAction이 어느 자리에서도 고르지 않고, 도움말 글(단축키 창 표·src/app 코드 줄 글·사전 값)에 0', () => {
    const taken: string[] = [];
    for (const [name, k] of SURE)
      for (const w of CONTEXTS) {
        const a = keyAction({ ...BASE, ...w, ...k });
        if (a) taken.push(`${name} ${JSON.stringify(w)} → ${a.type}`);
      }
    expect(taken, `확실 예약 키를 고른 것 ${taken.length}:\n${taken.join('\n')}`).toEqual([]);
    const help: string[] = [];
    for (const g of SHORTCUTS) for (const r of g.rows) for (const k of r.keys) if (SURE_TEXT.test(k)) help.push(`단축키 창 「${g.title}」 ${k}`);
    const files = (readdirSync(join(ROOT, 'src/app'), { recursive: true }) as string[]).map((r) => `src/app/${r.split('\\').join('/')}`).filter((p) => p.endsWith('.ts'));
    for (const p of files) for (const l of code(p)) if (SURE_TEXT.test(l)) help.push(`${p}: ${l.trim().slice(0, 100)}`);
    const locales = readdirSync(join(ROOT, 'site/locales')).filter((n) => n.endsWith('.json'));
    for (const n of locales) {
      const d = JSON.parse(readFileSync(join(ROOT, 'site/locales', n), 'utf8')) as Record<string, unknown>;
      for (const [k, v] of Object.entries(d)) if (typeof v === 'string' && SURE_TEXT.test(v)) help.push(`site/locales/${n} 「${k}」 → 「${v}」`);
    }
    expect([files.length > 30, locales.length], '훑은 src/app .ts 30 넘음·사전 넷').toEqual([true, 4]);
    expect(help, `도움말 글에 확실 예약 키 ${help.length}:\n${help.join('\n')}`).toEqual([]);
  });

  it('② keyAction이 고르는 수식 키 단축키는 Ctrl/⌘+O·F·G와 Shift+Ctrl/⌘+F·G(R5)뿐 — Shift+Ctrl/⌘+O(R2 북마크 관리자)·그 밖 글자·숫자·±·편집 키는 넘긴다', () => {
    const got = new Set<string>();
    const chars = [...'abcdefghijklmnopqrstuvwxyz0123456789', '=', '-', '+', '`', ',', '.', '/', ';', "'", '[', ']', '\\'];
    for (const w of CONTEXTS)
      for (const m of [{ ctrl: true }, { meta: true }])
        for (const shift of [false, true])
          for (const ch of chars) {
            const key = shift ? ch.toUpperCase() : ch;
            const c = /^[a-z]$/.test(ch) ? `Key${ch.toUpperCase()}` : /^\d$/.test(ch) ? `Digit${ch}` : '';
            const a = keyAction({ ...BASE, ...w, ...m, shift, key, code: c });
            if (a) got.add(`${m.ctrl ? 'Ctrl' : '⌘'}+${shift ? 'Shift+' : ''}${ch.toUpperCase()} → ${a.type}`);
          }
    expect([...got].sort()).toEqual(
      ['Ctrl+F → find', 'Ctrl+G → find', 'Ctrl+O → open', 'Ctrl+Shift+F → find', 'Ctrl+Shift+G → find', '⌘+F → find', '⌘+G → find', '⌘+O → open', '⌘+Shift+F → find', '⌘+Shift+G → find'].sort(),
    );
  });
});

describe('337차 (나) 실제 앱(jsdom) — 브라우저 기능 키·확실 예약 키·입력 칸 편집 키', () => {
  it('앱이 맡는 자리에서만 막고 그 일을 하며(R1·R3·R4·R5·R6), 그 밖(R2·② 나머지·편집 키·① 키)은 어느 초점에서도 막지도 전파를 끊지도 않고 아무 일도 하지 않는다', async () => {
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root);
    const api = window.opencadApp!;
    const spies = Object.fromEntries(ACTS.map((n) => [n, vi.spyOn(NcViewerApp.prototype, n).mockImplementation(() => {})])) as unknown as Record<Act, { mock: { calls: unknown[] } }>;

    const bad: string[] = [];
    const seen: Record<Where, number> = { noDoc: 0, doc: 0, canvas: 0, find: 0, field: 0, dialog: 0 };
    let prevented = 0;
    let handed = 0;
    /** 그 자리에 KEYS를 모두 보낸다(사건마다 초점을 다시 놓고 — 앱 일 몸은 부르지 않음) */
    const sweep = (where: Where, at: () => HTMLElement): void => {
      for (const k of KEYS) {
        if (k.notIn?.includes(where)) continue;
        const el = at();
        if (el === document.body) (document.activeElement as HTMLElement | null)?.blur?.();
        else el.focus();
        const before = ACTS.map((n) => spies[n].mock.calls.length);
        const v0 = fake.FakeViewer.keys.length;
        const ev = new KeyboardEvent('keydown', { ...k.init, bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
        seen[where]++;
        if (ev.defaultPrevented) prevented++;
        handed += fake.FakeViewer.keys.length - v0;
        const acted = ACTS.filter((n, i) => spies[n].mock.calls.length !== before[i]);
        const mine = k.app.includes(where);
        const out: string[] = [];
        if (mine) {
          if (!ev.defaultPrevented) out.push('막지 않음(앱이 맡는 자리)');
          if (acted.join() !== k.act) out.push(`할 일 [${acted.join(', ')}](기대 ${k.act})`);
        } else {
          if (ev.defaultPrevented) out.push('preventDefault(브라우저 몫을 막음)');
          if (!reached.has(ev)) out.push('전파 막힘(문서까지 닿지 않음)');
          if (acted.length) out.push(`앱 일 [${acted.join(', ')}]`);
        }
        if (out.length) bad.push(`${k.row} ${where} ${k.name}: ${out.join(' · ')}`);
      }
    };

    // 문서 없음(시작 화면)
    sweep('noDoc', () => document.body);
    expect(await app.openBuffer('opencad-sample.nc', enc(ncSampleProgram()))).toBe(true);
    // 문서(초점 없는 body)·3D 보기
    sweep('doc', () => document.body);
    const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
    sweep('canvas', () => canvas);
    // 코드 찾기 칸(256차 — Ctrl/⌘이 있으면 글 칸으로 치지 않음)
    api.togglePanel(true);
    api.setPanelTab('code');
    await until(() => !!root.querySelector('.code-search input'), '코드 찾기 칸');
    const find = root.querySelector<HTMLInputElement>('.code-search input')!;
    sweep('find', () => find);
    // 정보 탭 숫자 칸(글 칸 — 앱이 아무것도 가로채지 않음)
    api.setPanelTab('info');
    await until(() => !!byName('급속 속도(mm/분)'), '정보 탭 급속 속도 칸');
    const field = byName('급속 속도(mm/분)')!;
    sweep('field', () => field);
    // 키보드 단축키 창(aria-modal — 앱 창 키가 고르지 않음): ? 로 연다(openShortcuts는 셈하지 않아 그대로)
    (document.activeElement as HTMLElement | null)?.blur?.();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '?', code: 'Slash', shiftKey: true, bubbles: true, cancelable: true }));
    await until(() => !!dialog() && dialog()!.contains(document.activeElement), '키보드 단축키 창');
    const shut = document.activeElement as HTMLElement;
    sweep('dialog', () => shut);
    shut.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    expect(dialog(), '단축키 창 Esc로 닫힘').toBeNull();

    const sent = Object.values(seen).reduce((a, b) => a + b, 0);
    expect(WHERE.map((w) => seen[w] > 0), '여섯 자리 모두 보냄').toEqual(WHERE.map(() => true));
    expect(bad, `예약 키·브라우저 기능 키 어긴 것 ${bad.length}곳:\n${bad.join('\n')}`).toEqual([]);
    expect(uncaught).toEqual([]);
    console.info(`337차: 키 ${KEYS.length} · 보낸 사건 ${sent}(${WHERE.map((w) => `${w} ${seen[w]}`).join(' · ')}) · 앱이 막음 ${prevented} · 코어로 넘김 ${handed} · 어긴 것 ${bad.length}`);
  });
});
