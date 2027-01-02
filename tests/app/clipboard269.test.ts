// @vitest-environment jsdom
/**
 * 269차: 클립보드(복사·잘라내기·붙여 넣기) 견딤 — 사용자는 G 코드 줄·좌표·소요 시간·공구 정보·오류 알림 글을 복사해 메신저·문서·다른 CAM에 붙인다.
 * 앱은 클립보드를 직접 쓰지 않으므로(복사 단추 없음) 브라우저 기본 복사·붙이기가 앱에서 깨지지 않는지를 본다.
 * (가) 글 칸·코드 목록·패널·3D 보기·시작 화면에서 Ctrl/⌘ + C·X·V·A·Z(한글 자판·Shift+Z·Y·Windows Insert 꼴·되풀이)와 copy·cut·paste 사건을 앱이 막거나 앱 일이 켜지지 않는다,
 * (나) 코드 목록(가상 목록)에서 고른 글이 줄 누름·다시 채움·굴림 뒤에도 같은 글이고, 굴려 DOM 밖으로 나간 줄은 엉뚱한 줄 글이 아니라 남은 줄만 남는다,
 * (다) 공구 표·판재 가공 표의 한 줄 안 글을 끌어 고르면 그 누름이 표를 다시 그려 고른 글을 지우지 않는다(두 번 누르기 맞춰 보기·한 번 누르기는 그대로),
 * (라) 코드 찾기 칸에 여러 줄·앞뒤 빈칸·전각·천 단위 쉼표·아주 큰 수·아주 긴 글을 붙여도 앱 상태가 깨지지 않는다(숫자 칸은 255차 num-input255),
 * 정적 글: user-select: none은 코드 줄 번호에만(Safari 접두어 꼴 함께), 앱 src에 클립보드 API·사건 듣개 0 — 유입 ④-1 정보 탭 「링크 복사」의 쓰기 한 줄(app.ts copyLink)만 예외.
 * 감사 표는 .runtime/r269/progress.md(K 키·L 목록·V 값·P 붙이기 번호). 기다림은 마감 시간 안 조건(ci-guard 13번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
    static grids: boolean[] = [];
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
    gridVisible = true;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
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
import { RecentStore } from '../../src/app/recent';
import { listWindow } from '../../src/view/vlist';
import { memoryBackend } from './recent-memory';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

/** 줄 번호가 있는 작은 G-code(공구 하나) */
const PROG = ['%', 'O0269', 'N10 G21 G90 G17', 'N20 T1 M6', 'N30 G0 X0 Y0 Z5', 'N40 G1 Z-1 F100', 'N50 G1 X10', 'N60 G1 Y10', 'N70 G1 X0', 'N80 G1 Y0', 'N90 M30', '%', ''].join('\n');
/** 긴 G-code(코드 목록을 굴림 — 줄 4000) */
const LONG_LINES = ['%', 'O0269', 'G21 G90 G17', 'T1 M6', 'G0 X0 Y0 Z5', ...Array.from({ length: 3992 }, (_, i) => `N${(i + 1) * 10} G1 X${i % 50} Y${i % 7} F500`), 'M30', '%'];
const LONG = LONG_LINES.join('\n');
/** 작은 판재 가공(MPR — 구멍 둘) */
const MPR = [
  '[H',
  'VERSION="4.0 Alpha"',
  '_BSX=600.000000',
  '_BSY=400.000000',
  '_BSZ=19.000000',
  '',
  '<100 \\WerkStck\\',
  'LA="600"',
  'BR="400"',
  'DI="19"',
  '',
  ...[100, 300].flatMap((x, i) => ['<102 \\BohrVert\\', `XA="${x}"`, 'YA="100"', 'TI="12"', 'DU="8"', `MNM="drill ${i + 1}"`, '']),
].join('\n');
const enc = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;
/** 전각 공백(U+3000 — 일본어·중국어 문서에서 붙인 글 앞뒤) */
const WIDE = String.fromCharCode(0x3000);

/** 복사·잘라내기·붙이기·모두 고르기·되돌리기 키(라틴·한글 두벌식 — 물리 키 같은 자리)·다시 하기·Windows Ctrl+Insert */
const CLIP_KEYS: KeyboardEventInit[] = [
  { key: 'c', code: 'KeyC' },
  { key: 'x', code: 'KeyX' },
  { key: 'v', code: 'KeyV' },
  { key: 'a', code: 'KeyA' },
  { key: 'z', code: 'KeyZ' },
  { key: 'Z', code: 'KeyZ', shiftKey: true },
  { key: 'y', code: 'KeyY' },
  { key: 'ㅊ', code: 'KeyC' },
  { key: 'ㅌ', code: 'KeyX' },
  { key: 'ㅍ', code: 'KeyV' },
  { key: 'ㅁ', code: 'KeyA' },
  { key: 'ㅋ', code: 'KeyZ' },
  { key: 'Insert', code: 'Insert' },
];
const MODS: [string, KeyboardEventInit][] = [
  ['Ctrl', { ctrlKey: true }],
  ['⌘', { metaKey: true }],
];
/** 수정 키 없이 Shift만인 Windows 붙이기·잘라내기 */
const SHIFT_KEYS: KeyboardEventInit[] = [
  { key: 'Insert', code: 'Insert', shiftKey: true },
  { key: 'Delete', code: 'Delete', shiftKey: true },
];

async function until(ok: () => boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const key = (el: EventTarget, init: KeyboardEventInit): KeyboardEvent => {
  const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(ev);
  return ev;
};
const click = (el: Element, detail = 1): void => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
const toBody = (): void => (document.activeElement as HTMLElement | null)?.blur?.();
/** 숨은 파일 칸 누름(고르기 창 부름)을 센다 */
function fileClicks(root: HTMLElement): unknown[] {
  const files: unknown[] = [];
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement): void {
    if (this.type === 'file' && root.contains(this)) files.push(1);
  });
  return files;
}
/** 글 마디 안 [from, to)를 고른다 — 고른 글 */
function pick(a: Node, from: number, b: Node, to: number): string {
  const r = document.createRange();
  r.setStart(a, from);
  r.setEnd(b, to);
  const s = document.getSelection()!;
  s.removeAllRanges();
  s.addRange(r);
  return s.toString();
}
const picked = (): string => document.getSelection()?.toString() ?? '';

/**
 * 한 자리에 클립보드 키(Ctrl·⌘ × 처음·되풀이, Shift+Insert·Delete)와 copy·cut·paste 사건을 보내 어긴 것을 모은다: 막음(defaultPrevented)·상태 바뀜(snap)·초점 옮김·고른 글 바뀜.
 * at이 null이면 문서(초점 없음 — body)
 */
function probe(bad: string[], place: string, at: HTMLElement | null, snap: () => string): void {
  if (!at || document.activeElement !== at) toBody();
  at?.focus();
  const target = at ?? document.body;
  const focus = document.activeElement;
  const sel = picked();
  const sends: [string, () => Event][] = [];
  for (const [m, mod] of MODS)
    for (const k of CLIP_KEYS)
      for (const repeat of [false, true]) sends.push([`${m}+${k.shiftKey ? 'Shift+' : ''}${k.key}(${k.code}${repeat ? ' 되풀이' : ''})`, () => key(target, { ...k, ...mod, repeat })]);
  for (const k of SHIFT_KEYS) sends.push([`Shift+${k.key}`, () => key(target, k)]);
  for (const type of ['copy', 'cut', 'paste'])
    sends.push([`${type} 사건`, () => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      target.dispatchEvent(ev);
      return ev;
    }]);
  for (const [what, send] of sends) {
    const before = snap();
    const ev = send();
    if (ev.defaultPrevented) bad.push(`${place} ${what}: 막음`);
    if (snap() !== before) bad.push(`${place} ${what}: 상태 ${before} → ${snap()}`);
    if (document.activeElement !== focus) bad.push(`${place} ${what}: 초점 옮김`);
    if (picked() !== sel) bad.push(`${place} ${what}: 고른 글 ${JSON.stringify(sel)} → ${JSON.stringify(picked())}`);
  }
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

/** 앱이 창에 단 듣개(시험 끝에 뗀다 — 앞 시험의 앱이 키를 함께 받지 않게 — 254차 꼴) */
const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
/** 앱이 어디에든 단 클립보드·고르기 사건 듣개(269차 감사 표 E1 — 0이어야) */
const CLIPPY = new Set(['copy', 'cut', 'paste', 'beforecopy', 'beforecut', 'beforepaste', 'beforeinput', 'selectstart', 'selectionchange']);
let clippy: string[] = [];
/** 기다리는 그리기 틀(requestAnimationFrame) 수 — 굴림 뒤 가상 목록이 다 그렸는지(조건으로 기다림) */
let frames = 0;
function makeApp(recent = new RecentStore(memoryBackend())): { app: NcViewerApp; root: HTMLElement } {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const proto = EventTarget.prototype.addEventListener;
  vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) {
    if (CLIPPY.has(type)) clippy.push(`${type} on ${(this as Element).className || (this as Element).tagName || String(this)}`);
    if (this === window && fn) added.push([type, fn, opts]);
    proto.call(this, type, fn, opts);
  });
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent }), root };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/shortcuts');
  await import('../../src/app/payload');
  await import('../../src/view/sample');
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
  frames = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames++;
    return setTimeout(() => {
      frames--;
      cb(0);
    }, 0);
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    clearTimeout(id);
    frames = Math.max(0, frames - 1);
  });
  fake.FakeViewer.grids.length = 0;
  uncaught.length = 0;
  clippy = [];
  localStorage.clear();
});
afterEach(() => {
  document.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('(가) 클립보드 키·사건을 앱이 막지 않고 앱 일이 함께 켜지지 않는다', () => {
  it('K1~K11·E1 시작 화면·문서 화면: 문서·3D 보기·패널 탭·코드 목록(고른 글)·코드 찾기 칸·정보 탭 숫자 칸·공구 표 버튼·상태 막대에서 Ctrl/⌘ + C·X·V·A·Z(한글·되풀이)·copy·cut·paste', async () => {
    const t0 = Date.now();
    const store = new RecentStore(memoryBackend());
    await store.add('a.nc', enc(PROG), 1);
    const { app, root } = makeApp(store);
    expect(await until(() => !!root.querySelector('.recent-list .recent-name'))).toBe(true);
    const files = fileClicks(root);
    const bad: string[] = [];
    const q = (s: string): HTMLElement => {
      const el = root.querySelector<HTMLElement>(s);
      if (!el) bad.push(`찾지 못함 ${s}`);
      return el ?? document.body;
    };
    const startSnap = (): string => JSON.stringify([app.state(), files.length, document.querySelectorAll('[aria-modal="true"]').length]);
    probe(bad, '시작 화면 문서', null, startSnap);
    probe(bad, '열기 칸', q('.dropzone'), startSnap);
    probe(bad, '최근 문서', q('.recent-list button'), startSnap);

    expect(await app.openBuffer('c269.nc', enc(PROG))).toBe(true);
    const api = window.opencadApp!;
    api.selectLine(4);
    expect(await until(() => frames === 0)).toBe(true);
    const field = (s: string): string => root.querySelector<HTMLInputElement>(s)?.value ?? '-';
    const snap = (): string =>
      JSON.stringify([app.state(), fake.FakeViewer.grids.length, files.length, document.querySelectorAll('[aria-modal="true"]').length, field('.code-search input'), field('.panel-body input.num-input')]);
    probe(bad, '문서', null, snap);
    probe(bad, '3D 보기', fake.FakeViewer.last!.canvas, snap);
    probe(bad, '패널 탭', q('.panel-tabs [role="tab"][aria-selected="true"]'), snap);
    // 코드 목록: 줄 글을 골라 둔 채(Ctrl/⌘+C로 복사하려는 때)
    const row = q('.code-list .vlist-row[data-row="5"] .tx');
    const sel = pick(row.firstChild!, 0, row.firstChild!, 7);
    probe(bad, '코드 목록', q('.code-list'), snap);
    // 코드 찾기 칸(Ctrl/⌘ 글자는 앱 키로 읽는 칸 — 256차): 대조로 Ctrl+F가 칸을 연다(막음)
    toBody();
    const ctrlF = key(document.body, { key: 'f', code: 'KeyF', ctrlKey: true }).defaultPrevented;
    const find = q('.code-search input') as HTMLInputElement;
    find.value = 'G1 X';
    find.select();
    probe(bad, '코드 찾기 칸', find, snap);
    probe(bad, '상태 막대', q('.statusbar'), snap);
    // 정보 탭 숫자 칸(기계 설정 — type=number)
    api.setPanelTab('info');
    const num = q('.panel-body input.num-input') as HTMLInputElement;
    num.value = '12.5';
    probe(bad, '정보 탭 숫자 칸', num, snap);
    // 공구 표(눈 버튼 — 표 줄은 초점을 받지 않는다)
    api.setPanelTab('tools');
    probe(bad, '공구 표 버튼', q('.panel-body button.toggle'), snap);
    // 탐지 대조: 창에 Ctrl/⌘+V를 막는 듣개를 잠깐 달면 같은 probe가 잡는다(위 0건이 시험이 못 봐서가 아님 — KeyV 라틴·한글 × Ctrl·⌘ × 처음·되풀이 = 8)
    const stopPaste = (e: KeyboardEvent): void => void ((e.ctrlKey || e.metaKey) && e.code === 'KeyV' && e.preventDefault());
    window.addEventListener('keydown', stopPaste);
    const ctl: string[] = [];
    probe(ctl, '대조', null, snap);
    window.removeEventListener('keydown', stopPaste);
    expect(bad, `앱이 막거나 바꾼 클립보드 입력 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
    expect([ctl.length, ctrlF, sel, files.length, clippy, uncaught]).toEqual([8, true, 'N40 G1 ', 0, [], []]);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});

describe('(나) 코드 목록에서 고른 글 — 줄 누름·다시 채움·굴림', () => {
  it('L2·L3 고른 글이 줄 누름·두 번 누름·다른 줄 고름·굴림 뒤에도 같은 글이고, 굴려 DOM 밖으로 나가면 엉뚱한 줄 글이 아니다', async () => {
    const t0 = Date.now();
    const { app, root } = makeApp();
    expect(await app.openBuffer('c269-long.nc', enc(LONG))).toBe(true);
    const api = window.opencadApp!;
    const lines = app.state().lines;
    const list = root.querySelector<HTMLElement>('.code-list')!;
    const rowEl = (i: number): HTMLElement | null => list.querySelector<HTMLElement>(`.vlist-row[data-row="${i}"]`);
    const tx = (i: number): Text => rowEl(i)!.querySelector('.tx')!.firstChild as Text;
    /** 그린 줄 번호 */
    const nums = (): number[] => [...list.querySelectorAll<HTMLElement>('.vlist-row')].map((r) => Number(r.dataset.row));
    /** 지금 굴림 자리에서 그려야 할 줄 범위를 그렸는가(가상 목록이 그리기 틀에서 다시 그림 — 조건으로 기다림) */
    const drawn = (): boolean => {
      const w = listWindow(list.scrollTop, 300, 18, lines);
      const n = nums();
      return n[0] === w.first && n.length === w.last - w.first;
    };
    expect(await until(() => !!rowEl(20) && drawn())).toBe(true);
    const bad: string[] = [];
    /** 고른 글이 want이고 그 끝 마디가 문서에 붙어 있는지, 그린 줄이 기대 범위의 이어진 줄이고 글이 원문과 같은지 */
    const check = (what: string, want: string): void => {
      const got = picked();
      const s = document.getSelection()!;
      if (got !== want || !s.anchorNode?.isConnected || !s.focusNode?.isConnected) bad.push(`${what}: 고른 글 ${JSON.stringify(want)} → ${JSON.stringify(got)}${s.anchorNode?.isConnected ? '' : ' (마디 떨어짐)'}`);
      const w = listWindow(list.scrollTop, 300, 18, lines);
      const n = nums();
      const wrong = [...list.querySelectorAll<HTMLElement>('.vlist-row')].filter((r) => r.querySelector('.tx')?.textContent !== LONG_LINES[Number(r.dataset.row)]).length;
      if (n[0] !== w.first || n.length !== w.last - w.first || n.some((k, i) => k !== w.first + i) || wrong) bad.push(`${what}: 그린 줄 ${n[0]}~${n.at(-1)}(${n.length}) 기대 ${w.first}~${w.last - 1}, 원문과 다른 줄 ${wrong}`);
    };
    const scrollTo = async (st: number): Promise<void> => {
      list.scrollTop = st;
      list.dispatchEvent(new Event('scroll'));
      if (!(await until(drawn))) bad.push(`굴림 ${st}: 그린 줄 ${nums()[0]}~${nums().at(-1)}`);
    };
    // 줄 20 안 글을 끌어 고름 → 마지막 click이 줄 고르기(고른 줄은 바뀌고 고른 글은 그대로 — 고른 줄의 다시 채움은 그 자리에서 그림)
    const s0 = pick(tx(20), 2, tx(20), 9);
    click(rowEl(20)!.querySelector('.tx')!);
    const selAfterClick = api.state.selLine;
    check('줄 누름', s0);
    // 두 번 눌러 낱말 고르기(둘째 click은 고른 줄을 푼다)
    click(rowEl(20)!.querySelector('.tx')!, 2);
    check('두 번 누름', s0);
    // 3D·다른 길로 다른 줄을 고름(코드 목록 다시 채움 — 굴리지 않음)
    app.selectLine(30);
    check('다른 줄 고름', s0);
    // 조금 굴림(첫 줄 그대로) · first가 바뀌는 굴림(줄 20은 아직 보임)
    await scrollTo(2 * 18);
    check('2줄 굴림', s0);
    await scrollTo(14 * 18);
    check('14줄 굴림', s0);
    // 여러 줄을 끌어 고른 뒤 굴림(고른 줄이 모두 남음)
    const s1 = pick(tx(18), 3, tx(24), 5);
    await scrollTo(16 * 18);
    check('여러 줄 고른 뒤 굴림', s1);
    // 아주 멀리 굴림: 고른 줄이 DOM 밖 — 고른 글은 비거나 처음 고른 글의 일부(엉뚱한 줄 글이 아님)
    await scrollTo(2000 * 18);
    const far = picked();
    if (far && !s1.includes(far)) bad.push(`멀리 굴림: 처음 고른 글에 없는 글 ${JSON.stringify(far.slice(0, 80))}`);
    check('멀리 굴림(그린 줄)', far);
    expect(bad, `코드 목록에서 고른 글이 바뀐 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
    expect([s0.length, s1.length > 60, selAfterClick, api.state.selLine, uncaught]).toEqual([7, true, 20, 30, []]);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});

describe('(다) 표의 한 줄 안 글을 골라 복사', () => {
  it('V2 공구 표: 줄 안 글을 골라 둔 누름은 표를 다시 그려 지우지 않고, 고른 것 없는 누름·두 번 누름(맞춰 보기)은 그대로', async () => {
    const t0 = Date.now();
    const { app, root } = makeApp();
    expect(await app.openBuffer('c269.nc', enc(PROG))).toBe(true);
    const api = window.opencadApp!;
    api.setPanelTab('tools');
    const tr = (): HTMLTableRowElement => root.querySelector<HTMLTableRowElement>('.panel-body table.tools tbody tr')!;
    expect(await until(() => !!tr())).toBe(true);
    const bad: string[] = [];
    // 번호 칸(T1)·시간 칸 — 한 칸 안, 두 칸에 걸쳐
    const cells = (): HTMLTableCellElement[] => [...tr().cells];
    for (const [what, a, b] of [
      ['번호 칸', 2, 2],
      ['시간 칸', 6, 6],
      ['시간~이송 길이', 6, 7],
    ] as const) {
      const was = tr();
      const ta = cells()[a]!.firstChild!;
      const tb = cells()[b]!.firstChild!;
      const s = pick(ta, 0, tb, (tb.textContent ?? '').length);
      click(cells()[a]!);
      if (picked() !== s || tr() !== was || api.state.selLine !== -1) bad.push(`${what}: 고른 글 ${JSON.stringify(s)} → ${JSON.stringify(picked())}, 표 ${tr() === was ? '그대로' : '다시 그림'}, 고른 줄 ${api.state.selLine}`);
    }
    // 고른 것 없는 누름은 그 공구 강조·첫 이동 줄(그대로)
    document.getSelection()!.removeAllRanges();
    click(cells()[2]!);
    const plain = api.state.selLine;
    // 두 번 누르기(브라우저는 둘째 누름에 낱말을 고른다): 강조를 켠 채 맞춰 보기 — 고른 글이 있어도 그대로
    click(cells()[2]!);
    app.selectLine(-1);
    const t = cells()[2]!.firstChild!;
    pick(t, 0, t, 2);
    click(cells()[2]!, 2);
    expect(bad, `표 누름이 고른 글을 지운 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
    expect([plain >= 0, api.state.selLine === plain, tr().getAttribute('aria-current'), uncaught]).toEqual([true, true, 'true', []]);
    expect(Date.now() - t0).toBeLessThan(4000);
  });

  it('V3 판재 가공 표: 줄 안 글을 골라 둔 누름은 고르지 않고 표를 그대로, 고른 것 없는 누름은 그 가공을 고른다', async () => {
    const t0 = Date.now();
    const { app, root } = makeApp();
    expect(await app.openBuffer('c269.mpr', enc(MPR))).toBe(true);
    const api = window.opencadApp!;
    api.setPanelTab('ops');
    const rows = (): HTMLTableRowElement[] => [...root.querySelectorAll<HTMLTableRowElement>('.panel-body tbody tr.clickable')];
    expect(await until(() => rows().length === 2)).toBe(true);
    const was = rows()[1]!;
    const name = was.cells[1]!.firstChild!;
    const s = pick(name, 0, name, (name.textContent ?? '').length);
    click(was.cells[1]!);
    const kept = [picked(), rows()[1] === was, rows().filter((r) => r.getAttribute('aria-current') === 'true').length];
    document.getSelection()!.removeAllRanges();
    click(rows()[1]!.cells[1]!);
    const chose = rows().map((r) => r.getAttribute('aria-current'));
    expect([s, kept, chose, uncaught]).toEqual(['drill 2', ['drill 2', true, 0], [null, 'true'], []]);
    expect(Date.now() - t0).toBeLessThan(4000);
  });
});

describe('(라) 코드 찾기 칸에 붙여 넣기', () => {
  it('P1 여러 줄·앞뒤 빈칸·전각·천 단위 쉼표·아주 큰 수·음수·아주 긴 글: 앱이 붙이기를 막지 않고 NaN·예외 없이 줄로 가거나 「없음」', async () => {
    const t0 = Date.now();
    const { app, root } = makeApp();
    expect(await app.openBuffer('c269-long.nc', enc(LONG))).toBe(true);
    const lines = app.state().lines;
    toBody();
    key(document.body, { key: 'f', code: 'KeyF', ctrlKey: true });
    const input = root.querySelector<HTMLInputElement>('.code-search input')!;
    const count = root.querySelector<HTMLElement>('.code-search .find-count')!;
    expect(document.activeElement).toBe(input);
    /**
     * [이름, 붙인 글, 칸 값(브라우저 값 다듬기 뒤 — 줄바꿈만 지움), 간 줄(null = 그대로 3), 셈 글(null = 줄 가기라 셈 글을 바꾸지 않음 —
     * 「:」로 시작하는 글은 줄 가기 꼴이 아니어도 셈 글을 비움(panel.ts findScan — 그대로))]
     */
    const cases: [string, string, string, number | null, string | null][] = [
      ['여러 줄 줄 번호', ':1\r\n20\n', ':120', 119, null],
      ['여러 줄 G-code', 'N20 G1\nX1', 'N20 G1X1', null, '없음'],
      ['N 번호 + 끝 줄바꿈', 'N1000\n', 'N1000', 104, '1/1'],
      ['앞뒤 빈칸·전각 공백·전각 숫자', `${WIDE} ：１２０ \t`, `${WIDE} ：１２０ \t`, 119, null],
      ['천 단위 쉼표 줄 번호', ':1,200', ':1,200', null, ''],
      ['천 단위 쉼표 N', 'N1,000', 'N1,000', null, '없음'],
      ['아주 큰 수(Infinity)', `:${'9'.repeat(400)}`, `:${'9'.repeat(400)}`, lines - 1, null],
      ['0줄', ':0', ':0', 0, null],
      ['음수 줄', ':-5', ':-5', null, ''],
      ['아주 긴 글', 'G1 '.repeat(20000), 'G1 '.repeat(20000), null, '없음'],
    ];
    const got: unknown[] = [];
    for (const [what, text, , line, n] of cases) {
      app.selectLine(3);
      input.value = text;
      const paste = new Event('paste', { bubbles: true, cancelable: true });
      input.dispatchEvent(paste);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const enter = key(input, { key: 'Enter' });
      const sel = window.opencadApp!.state.selLine;
      const shown = count.textContent ?? '';
      got.push([what, input.value, line === null && sel === 3 ? null : sel, n === null ? null : shown, paste.defaultPrevented, enter.defaultPrevented, /NaN|Infinity|undefined/.test(shown)]);
    }
    expect(got).toEqual(cases.map(([what, , value, line, n]) => [what, value, line, n, false, true, false]));
    expect([clippy, uncaught]).toEqual([[], []]);
    expect(Date.now() - t0).toBeLessThan(4000);
  });
});

describe('정적 글 — user-select·클립보드 API', () => {
  it('L1·E1 user-select: none은 코드 줄 번호(.vlist-row .ln)에만이고 Safari 접두어 꼴(-webkit-user-select)도 함께, 앱 src에 클립보드 API·사건 듣개 0', () => {
    const bad: string[] = [];
    const sheets = ['src/app/styles.css', 'src/view/vlist.css', 'src/app/shortcuts.css'];
    const none: string[] = [];
    for (const f of sheets) {
      const css = read(f);
      for (const m of css.matchAll(/(-webkit-)?user-select\s*:\s*([^;}]+)/g)) {
        const head = css.slice(0, m.index);
        const open = head.lastIndexOf('{');
        const sel = head.slice(head.lastIndexOf('}', open) + 1, open).replace(/\/\*[\s\S]*?\*\//g, '').trim().replace(/\s+/g, ' ');
        if (m[2]!.trim() === 'none') none.push(`${f.replace(/^src\/(app|view)\//, '')} ${sel} ${m[1] ?? ''}user-select`);
      }
    }
    const want = ['vlist.css .vlist-row .ln user-select', 'vlist.css .vlist-row .ln -webkit-user-select'];
    if (none.sort().join(' | ') !== [...want].sort().join(' | ')) bad.push(`user-select: none 자리: ${none.join(' | ') || '없음'} (기대 ${want.join(' | ')})`);
    const tsFiles = (dir: string): string[] =>
      readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? tsFiles(`${dir}/${n}`) : n.endsWith('.ts') ? [`${dir}/${n}`] : []));
    // 유입 ④-1: 정보 탭 「링크 복사」(app.ts copyLink — 누른 때 공유 링크를 쓰기만. 읽기·복사 사건 듣개 없음 — 사용자의 복사·붙이기는 그대로)
    // 615차: 줄을 고치는 칸에 여러 줄을 붙이면 줄마다 나눠 넣음(한 줄이면 브라우저 몫 그대로)
    // 660차: 치수표의 칸에 표를 붙이면 칸마다 나눠 넣음(한 칸이면 브라우저 몫 그대로)
    const allow = ["src/app/craft-sizes-ui.ts el.addEventListener('paste', (e) => {", "src/app/craft-sizes-ui.ts const grid = gridIn(e.clipboardData?.getData('text/plain') ?? '');", 'src/app/app.ts .then(() => navigator.clipboard.writeText(link))', "src/app/edit-ui.ts input.addEventListener('paste', (e) => this.paste(e, input));", "src/app/edit-ui.ts const rows = (e.clipboardData?.getData('text/plain') ?? '').split(/\\r\\n|\\r|\\n/);"];
    for (const f of tsFiles('src'))
      read(f)
        .split('\n')
        .forEach((line, i) => {
          if (allow.includes(`${f} ${line.trim()}`)) return;
          if (/navigator\.clipboard|execCommand\(|clipboardData|addEventListener\(\s*['"](copy|cut|paste|beforecopy|beforecut|beforepaste|beforeinput|selectstart|selectionchange)['"]|\.on(copy|cut|paste|beforeinput|selectstart)\s*=/.test(line)) bad.push(`${f}:${i + 1} ${line.trim()}`);
        });
    expect(bad, `클립보드 감사가 다시 봐야 할 자리 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
