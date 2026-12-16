// @vitest-environment jsdom
/**
 * 296차: 움직임 줄이기 설정 견딤 감사 — OS·브라우저의 「동작 줄이기」(`prefers-reduced-motion: reduce`, WCAG 2.3.3·2.2.2)를 켠 사용자에게
 * - (가) CSS: 저장소 CSS 셋(styles·shortcuts·vlist)의 전환·애니메이션 선언마다(표 MOTION — 새로 생기면 표에 더한다) 맨 위 단계 움직임 줄이기 블록 하나가
 *   덮는지(`*, ::before, ::after`에 `transition-duration: 0s !important`·`animation-duration: 0s !important`), 블록 밖에 !important 전환·애니메이션이 없는지,
 *   블록이 그 둘 밖의 것을 바꾸지 않는지((마) — 켜지 않은 사용자는 그대로).
 * - (나) 스크립트: 실제 앱(jsdom — 가짜 뷰어)을 동작 줄이기 matchMedia 가짜로 만들어 뷰어 옵션(animate: 'auto' — 코어가 따름)·카메라 부름 인자(true 0)·
 *   scrollIntoView의 behavior(smooth 0)·한가한 동안 rAF 셈(재생을 켜지 않으면 0)을 본다.
 * - (다) 연 채 OS 설정을 바꿔도(change 사건) 앱은 굳힌 값 없이 'auto' 그대로이고 움직임 줄이기 질의에 듣개를 달지 않는다(코어 몫 — 새 듣개 0).
 * - (라) 공구 경로 재생은 문서를 열어도 스스로 시작하지 않고, 사용자가 켜고 같은 길로 멈춘다(멈추면 rAF 0).
 * 어긴 것은 목록 전체를 메시지로 낸다. 감사 표는 .runtime/r296/progress.md. 기다림은 마감 시간 안 조건(ci-guard 13번), 맡은 조각은 미리 받는다(5번),
 * 깎기 탭은 켜지 않는다(18번 — 도우미는 가드 꼴 그대로), matchMedia·rAF·scrollIntoView 가짜와 창 듣개는 시험 끝에 되돌린다(19번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    /** 만든 뷰어마다 받은 옵션 */
    static opts: unknown[] = [];
    /** 카메라 부름(이름(인자)) */
    static calls: string[] = [];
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
    constructor(host: HTMLElement, opts?: unknown) {
      FakeViewer.opts.push(opts);
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    private note(name: string, args: unknown[]): void {
      FakeViewer.calls.push(`${name}(${args.map((a) => String(a)).join(',')})`);
    }
    fit(...a: unknown[]): void {
      this.note('fit', a);
    }
    setView(...a: unknown[]): void {
      this.note('setView', a);
    }
    flyTo(...a: unknown[]): Promise<boolean> {
      this.note('flyTo', a);
      return Promise.resolve(true);
    }
    zoomToRect(...a: unknown[]): void {
      this.note('zoomToRect', a);
    }
    setAnimate(...a: unknown[]): void {
      this.note('setAnimate', a);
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
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI) 가드 꼴: 깎기 탭 장면 올리기 시계를 시험 끝에 비운다(이 파일은 깎기 탭을 켜지 않는다 — 295차 CI 실패 뒤 새 시험 파일은 맨 위에 둔다)
useSimTimers();

const ROOT = join(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();

// ───────────────────────── (가)(마) CSS 소스 글 ─────────────────────────

const SHEETS = ['src/app/styles.css', 'src/app/shortcuts.css', 'src/view/vlist.css'] as const;
const REDUCE = '(prefers-reduced-motion: reduce)';
interface Decl {
  readonly sheet: string;
  readonly media: string;
  readonly sel: string;
  readonly prop: string;
  readonly value: string;
  readonly important: boolean;
}
/** 주석을 빼고 @media 덩어리 안팎 선언을 읽는다(forced-colors259 꼴 — @media 하나 깊이) */
function declsOf(sheet: string): { decls: Decl[]; keyframes: number; reduceBlocks: number } {
  const css = read(sheet).replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Decl[] = [];
  const add = (media: string, sels: string, body: string): void => {
    for (const part of body.split(';')) {
      const i = part.indexOf(':');
      if (i < 0) continue;
      const raw = part.slice(i + 1).trim();
      out.push({ sheet, media: norm(media), sel: norm(sels), prop: part.slice(0, i).trim().toLowerCase(), value: norm(raw.replace(/\s*!\s*important$/, '')), important: /!\s*important$/.test(raw) });
    }
  };
  let blocks = 0;
  for (const m of css.matchAll(/@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}|([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1] !== undefined) {
      blocks++;
      for (const r of m[2]!.matchAll(/([^{}]+)\{([^{}]*)\}/g)) add(m[1], r[1]!, r[2]!);
    } else add('', m[3]!, m[4]!);
  }
  if (blocks !== (css.match(/@media/g) ?? []).length) throw new Error(`${sheet}: @media 덩어리를 다 읽지 못함`);
  return { decls: out, keyframes: (css.match(/@keyframes\b/g) ?? []).length, reduceBlocks: [...css.matchAll(/@media([^{]*)\{/g)].filter((m) => norm(m[1]!) === REDUCE).length };
}
const MOTION_PROP = /^(?:transition|transition-duration|transition-delay|transition-property|animation|animation-name|animation-duration|animation-delay|animation-iteration-count)$/;

/** 전환·애니메이션 선언 표(progress.md 표 A) — 켜지 않은 사용자의 꼴 그대로, 동작 줄이기에서는 블록이 덮는다 */
/** 동작 줄이기를 켜지 않은 묶음(519차 M3 — 켠 사용자에게는 선언이 아예 걸리지 않고, 걸려도 블록이 덮는다) */
const ANY = '(prefers-reduced-motion: no-preference)';
const MOTION: readonly { row: string; sheet: string; media?: string; sel: string; prop: string; value: string; what: string }[] = [
  { row: 'M1', sheet: 'src/app/styles.css', sel: '.dropzone', prop: 'transition', value: 'border-color 0.15s, background 0.15s', what: '끌어 놓기 칸 테두리·바탕 색(꾸밈)' },
  { row: 'M2', sheet: 'src/app/styles.css', sel: '.progress .bar', prop: 'transition', value: 'width 0.18s ease-out', what: '읽는 중 진행 막대 너비(진행 — 줄이면 그 자리 너비로 바로)' },
  { row: 'M3', sheet: 'src/app/styles.css', media: ANY, sel: '.progress .bar.unknown', prop: 'animation', value: 'busy-slide 1.2s ease-in-out infinite alternate', what: '모름 꼴 막대(519차 — 주소 받기·첫 문서의 코어 기다림, 불러오는 동안만 — WCAG 2.2.2 Note 4)' },
];

describe('296차 (가)(마) CSS — 전환·애니메이션은 동작 줄이기 블록 하나가 덮고, 켜지 않은 사용자는 그대로', () => {
  it('표의 전환마다 맨 위 단계 동작 줄이기 블록(styles.css 하나)이 시간을 0으로 덮고, 블록 밖 !important 전환·표 밖 @keyframes·smooth 굴림이 없다', () => {
    const all = SHEETS.map(declsOf);
    const decls = all.flatMap((s) => s.decls);
    const bad: string[] = [];
    // 표와 같은 선언(새 전환·애니메이션은 표에 더하고 덮이는지 본다)
    const found = decls.filter((d) => d.media !== REDUCE && MOTION_PROP.test(d.prop)).map((d) => `${d.sheet} ${d.media ? `${d.media} ` : ''}${d.sel} { ${d.prop}: ${d.value}${d.important ? ' !important' : ''} }`);
    const want = MOTION.map((m) => `${m.sheet} ${m.media ? `${m.media} ` : ''}${m.sel} { ${m.prop}: ${m.value} }`);
    for (const f of found) if (!want.includes(f)) bad.push(`표 밖 전환·애니메이션: ${f}`);
    for (const w of want) if (!found.includes(w)) bad.push(`표의 선언이 없음(바뀜): ${w}`);
    const keyframes = all.reduce((n, s) => n + s.keyframes, 0);
    if (keyframes !== 1) bad.push(`@keyframes ${keyframes}개 — 모름 꼴 막대 busy-slide 하나(519차)여야, 새것은 표에 더하고 블록이 덮는지 본다`);
    // 블록: styles.css(첫 화면 — 셋 모두의 요소에 걸림)에 하나, 대상 *·::before·::after, 두 시간만 0s !important
    const blocks = SHEETS.map((s, i) => [s, all[i]!.reduceBlocks] as const).filter(([, n]) => n > 0);
    if (JSON.stringify(blocks) !== JSON.stringify([['src/app/styles.css', 1]])) bad.push(`동작 줄이기 블록 자리·수 ${JSON.stringify(blocks)} — styles.css에 하나여야`);
    const block = decls.filter((d) => d.media === REDUCE);
    const sels = [...new Set(block.map((d) => d.sel))];
    if (block.length && JSON.stringify(sels) !== JSON.stringify(['*, ::before, ::after'])) bad.push(`블록 대상 ${JSON.stringify(sels)} — 「*, ::before, ::after」여야`);
    const got = block.map((d) => `${d.prop}: ${d.value}${d.important ? ' !important' : ''}`);
    const zero = ['transition-duration: 0s !important', 'animation-duration: 0s !important'];
    if (block.length && JSON.stringify(got) !== JSON.stringify(zero)) bad.push(`(마) 블록 선언 ${JSON.stringify(got)} — 두 시간 0만(그 밖을 바꾸지 않음)`);
    // 표 줄마다 덮이는지(블록 밖 !important는 * 블록을 이긴다)
    for (const m of MOTION) {
      const d = decls.find((x) => x.media !== REDUCE && x.sheet === m.sheet && x.sel === m.sel && x.prop === m.prop);
      const need = m.prop.startsWith('animation') ? zero[1]! : zero[0]!;
      if (!got.includes(need)) bad.push(`${m.row} ${m.sel} ${m.prop}: ${m.value} — 동작 줄이기에서도 움직임(블록이 ${need.split(':')[0]}를 덮지 않음) · ${m.what}`);
      else if (d?.important) bad.push(`${m.row} ${m.sel} — !important 전환이라 블록이 덮지 못함`);
    }
    // (마) 질의 밖에서 전환을 끄는 규칙 0(켜지 않은 사용자의 움직임 그대로)
    for (const d of decls) if (d.media !== REDUCE && /^(?:transition|animation)(?:-duration)?$/.test(d.prop) && /^(?:none|0s?)$/.test(d.value)) bad.push(`(마) 질의 밖에서 끔: ${d.sheet} ${d.sel} { ${d.prop}: ${d.value} }`);
    for (const d of decls) if (d.prop === 'scroll-behavior' && d.value === 'smooth') bad.push(`(나) 부드러운 굴림 CSS: ${d.sheet} ${d.sel}`);
    expect(bad, `CSS 움직임 줄이기 어김 ${bad.length}`).toEqual([]);
  });

  it('(나) 스크립트 소스 글: 부드러운 굴림 0, 카메라 부름에 animate true 0, setAnimate 0, 뷰어는 animate: \'auto\'로 만든다(코어가 질의를 따르고 듣는다)', () => {
    const ts = (dir: string): string[] =>
      readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? ts(`${dir}/${n}`) : n.endsWith('.ts') ? [`${dir}/${n}`] : []));
    const bad: string[] = [];
    let made = 0;
    for (const f of ts('src')) {
      const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      if (/behavior:\s*['"]smooth/.test(code)) bad.push(`${f}: behavior smooth`);
      if (/\.setAnimate\(/.test(code)) bad.push(`${f}: setAnimate(앱이 코어 설정을 덮음)`);
      for (const m of code.matchAll(/\.(?:fit|setView|zoomToRect|flyTo)\(([^()]*)\)/g)) if (/\btrue\b/.test(m[1]!)) bad.push(`${f}: ${m[0]} — 움직임을 굳힘`);
      for (const m of code.matchAll(/new (?:core\.)?Viewer3d\(([^;]*)\);/g)) {
        made++;
        if (!/animate: 'auto'/.test(m[1]!)) bad.push(`${f}: ${m[0]} — animate: 'auto'가 아님`);
      }
    }
    if (made !== 1) bad.push(`뷰어를 만드는 자리 ${made}곳(app.ts 하나여야)`);
    expect(bad, `스크립트 움직임 어김 ${bad.length}`).toEqual([]);
  });
});

// ───────────────────────── (나)(다)(라) 실제 앱(jsdom) ─────────────────────────

/** 줄 4 = G53(경고 — 정보 탭 경고 목록) */
const PROG = 'G21 G90 G17\nT1 M6\nG0 X0 Y0 Z10\nG1 Z-1 F100\nG53 G0 Z0\nG0 X10\nG1 Z-1\nG1 X20 Y10\nG0 Z5\nM30\n';

async function until(ok: () => boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

type Listener = (e: { matches: boolean; media: string }) => void;
interface FakeQuery {
  readonly media: string;
  matches: boolean;
  readonly listeners: Set<Listener>;
  onchange: null;
  addEventListener(type: string, fn: Listener): void;
  removeEventListener(type: string, fn: Listener): void;
  addListener(fn: Listener): void;
  removeListener(fn: Listener): void;
  dispatchEvent(): boolean;
}
const queries = new Map<string, FakeQuery>();
let reduce = true;
const isReduce = (q: string): boolean => norm(q) === REDUCE;
function matchMedia(q: string): FakeQuery {
  let m = queries.get(q);
  if (!m) {
    const listeners = new Set<Listener>();
    m = {
      media: q,
      matches: false,
      listeners,
      onchange: null,
      addEventListener: (type, fn) => void (type === 'change' && listeners.add(fn)),
      removeEventListener: (type, fn) => void (type === 'change' && listeners.delete(fn)),
      addListener: (fn) => void listeners.add(fn),
      removeListener: (fn) => void listeners.delete(fn),
      dispatchEvent: () => true,
    };
    queries.set(q, m);
  }
  m.matches = isReduce(q) ? reduce : false;
  return m;
}
/** OS 설정을 연 채 바꿈(change 사건) */
function setReduce(on: boolean): void {
  reduce = on;
  for (const m of queries.values())
    if (isReduce(m.media)) {
      m.matches = on;
      for (const fn of [...m.listeners]) fn({ matches: on, media: m.media });
    }
}

let rafs = 0;
const scrolls: string[] = [];
const hadScroll = Object.prototype.hasOwnProperty.call(Element.prototype, 'scrollIntoView');
const origScroll = Element.prototype.scrollIntoView;
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 앱이 창에 단 듣개(시험 끝에 뗀다) */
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
  queries.clear();
  reduce = true;
  rafs = 0;
  scrolls.length = 0;
  fake.FakeViewer.opts.length = 0;
  fake.FakeViewer.calls.length = 0;
  uncaught.length = 0;
  vi.stubGlobal('matchMedia', matchMedia);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    rafs++;
    return setTimeout(() => cb(performance.now()), 0);
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  Element.prototype.scrollIntoView = function (this: Element, arg?: boolean | ScrollIntoViewOptions): void {
    scrolls.push(typeof arg === 'object' ? JSON.stringify(arg) : String(arg));
  };
  localStorage.clear();
});
afterEach(() => {
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (hadScroll) Element.prototype.scrollIntoView = origScroll;
  else Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  queries.clear();
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('296차 (나)(다)(라) 실제 앱 — 동작 줄이기를 켠 채', () => {
  it('뷰어는 animate: \'auto\'(카메라 부름에 true 0), 굴림은 바로, 한가하면 rAF 0, 재생은 스스로 시작하지 않고 사용자가 켜고 멈춘다, 연 채 설정을 바꿔도 앱이 굳힌 값·새 듣개 0', async () => {
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const add = window.addEventListener.bind(window) as (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
    vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => {
      if (fn) added.push([type, fn, opts]);
      add(type, fn, opts);
    }) as unknown as typeof window.addEventListener);
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
    expect(await app.openBuffer('m296.nc', new TextEncoder().encode(PROG).buffer as ArrayBuffer)).toBe(true);
    const api = window.opencadApp!;
    const calls = fake.FakeViewer.calls;
    const bad: string[] = [];
    if (!(await until(() => calls.includes('fit(false)')))) bad.push(`처음 맞춤 fit(false)가 오지 않음: ${JSON.stringify(calls)}`);

    // (나) 뷰어 옵션: 코어가 질의를 따르게 'auto'(앱이 처음 한 번 읽어 true/false로 굳히지 않음)
    const opts = fake.FakeViewer.opts.map((o) => (o as { animate?: unknown } | undefined)?.animate);
    if (JSON.stringify(opts) !== JSON.stringify(['auto'])) bad.push(`뷰어 animate 옵션 ${JSON.stringify(opts)} — ['auto']여야`);
    // 사용자 카메라 길: 전체 보기 단추·표준 뷰 메뉴 일곱 — animate 인자를 주지 않아 코어 설정(동작 줄이기면 바로)을 따른다
    const fitBtn = [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.title === '전체 보기 (F)');
    if (!fitBtn) bad.push('전체 보기 단추 없음');
    fitBtn?.click();
    const views = [...root.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')].filter((b) => /^[1-7]$/.test(b.querySelector('kbd')?.textContent ?? ''));
    if (views.length !== 7) bad.push(`표준 뷰 메뉴 항목 ${views.length}(7이어야)`);
    for (const b of views) b.click();
    const user = calls.filter((c) => c !== 'fit(false)' && c !== 'setView(front,false)');
    if (user.length !== 8 || user[0] !== 'fit()' || user.slice(1).some((c) => !/^setView\([A-Za-z]+\)$/.test(c))) bad.push(`사용자 카메라 부름 ${JSON.stringify(user)} — fit()·setView(뷰) 여덟(animate 인자 없음)`);
    for (const c of calls) if (/\btrue\b/.test(c) || /^(?:setAnimate|flyTo)\(/.test(c)) bad.push(`카메라 움직임을 굳힘: ${c}`);

    // (나) 굴림: 정보 탭 경고 목록·코드 줄 보이기는 바로(smooth 0)
    (app as unknown as { showInfoTab(): void }).showInfoTab();
    if (!(await until(() => scrolls.length > 0))) bad.push('경고 목록 scrollIntoView가 오지 않음');
    api.selectLine(4);
    api.stepMove(1);
    await wait(20);
    for (const s of scrolls) if (/smooth/.test(s)) bad.push(`부드러운 굴림: ${s}`);

    // (라) 재생·깎기 흉내는 스스로 시작하지 않는다 — 한가한 동안 rAF 0
    await wait(40);
    rafs = 0;
    await wait(150);
    if (rafs !== 0) bad.push(`한가한 동안 rAF ${rafs}번(스스로 움직이는 고리)`);
    if (api.state.playing) bad.push('문서를 열자 재생이 스스로 시작함');
    if (api.state.sim !== null) bad.push('깎기 흉내가 스스로 켜짐');

    // (다) 연 채 OS 설정을 바꿈: 앱은 이 질의를 듣지 않고(코어 몫) 굳힌 값을 쓰지 않는다
    const appHeard = [...queries.values()].filter((m) => isReduce(m.media)).reduce((n, m) => n + m.listeners.size, 0);
    if (appHeard) bad.push(`앱이 움직임 줄이기 질의에 듣개 ${appHeard}(새 듣개 0 — 코어 'auto'가 듣는다)`);
    setReduce(false);
    setReduce(true);
    await wait(10);
    if (calls.some((c) => /^setAnimate\(/.test(c)) || fake.FakeViewer.opts.length !== 1) bad.push('설정을 바꾸자 앱이 뷰어를 다시 만들거나 설정을 덮음');

    // (라) 사용자가 켜면 돌고(동작 줄이기에서도 — 사용자가 켠 일) 같은 길로 멈추면 고리가 선다(WCAG 2.2.2)
    api.togglePlay();
    if (!api.state.playing) bad.push('재생 단추로 켜지지 않음');
    if (!(await until(() => rafs > 0))) bad.push('재생을 켰는데 rAF 고리가 돌지 않음');
    api.togglePlay();
    if (api.state.playing) bad.push('재생 단추로 멈추지 않음');
    rafs = 0;
    await wait(80);
    if (rafs !== 0) bad.push(`멈춘 뒤 rAF ${rafs}번`);

    if (uncaught.length) bad.push(...uncaught);
    expect(bad, `동작 줄이기 실제 앱 어김 ${bad.length}`).toEqual([]);
  });
});
