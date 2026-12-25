// @vitest-environment jsdom
/**
 * 314차: 동시 입력 방식 감사(WCAG 2.5.6 동시 입력 방식(AAA) + 2.1.1 키보드) — 손 떨림·한 손 사용자는 손가락과 마우스·키보드를 섞어 쓰고, 트랙패드·키보드를 붙인 태블릿과
 * 터치 노트북은 「손가락 기기」·「마우스 기기」 어느 쪽으로도 판정된다. 판정 하나로 한 입력 길(마우스 끌기·휠·오른쪽 누름·풍선 글 / 손가락 끌기·두 손가락·길게 누름 /
 * 단축키·초점)을 끄면 그 사람은 쓸 수 없다. 감사 표는 .runtime/r314/input-modes.md(판정 자리 J·E·C, 꼴 A~D).
 * - 고친 것: 넓은 화면(휴대폰 판정 그대로)에서 손가락 → 마우스 판정이 되면(태블릿에 키보드·트랙패드를 이음) 측정 띠가 숨는데(styles.css) 손가락 판정 듣기(266차)는
 *   초점을 보지 않아 띠 안 초점이 문서로 빠졌다(키보드로 처음부터 Tab) — 153차가 휴대폰 ↔ 넓은 화면 바뀜에 둔 3D 보기 길을 같은 듣기 안에(새 듣개 0).
 * - 소스 글: 앱·코어는 포인터 사건만 듣고(마우스·손가락 전용 사건·any-pointer·hover 질의·maxTouchPoints 0 — 코어는 휠·오른쪽 누름도 기기 판정 없이), 키 처리는 입력 판정을
 *   보지 않으며, 포인터 질의 덩이가 숨기는 것은 표(다른 길과 함께)뿐이고 초점 테두리를 끄지 않는다.
 * - 실제 앱(jsdom): 네 꼴(A 손가락 판정 + 마우스 / B 마우스 판정 + 손가락 / C 손가락 판정 + 키보드 / D 판정 바뀜)에서 막히는 길이 없다.
 * 어긴 것은 목록 전체를 메시지로. 기다림은 마감 안 조건(ci-guard 13번), 앱이 받는 조각은 미리(5번), 이 파일이 건 시계·창 듣개는 시험마다 끝에 거둔다(18·19번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    gridVisible = true;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    measureHoverSnap = null;
    measureHoverLock = null;
    measureInferenceLock = null;
    measureLabelRect = null;
    keyboardCursor = null;
    viewCubeRect = null;
    current: unknown = null;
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
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    setGridVisible(on: boolean): void {
      this.gridVisible = on;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return this.current;
    }
    setScene(s: unknown): void {
      this.current = s;
    }
    onMeasure(): () => void {
      return () => {};
    }
    getCamera(): object {
      return { cam: 1 };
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
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object, () => {}, []);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { AIM_HOLD_MS, touchPointerEvent } from '../../src/app/aim';
import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI) 가드 꼴: 이 파일은 깎기를 켜지 않지만 새 실제 앱 시험 파일은 맨 위에 둔다
useSimTimers();

const ROOT = join(__dirname, '..', '..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const files = (dir: string, ext: RegExp): string[] =>
  readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? files(`${dir}/${n}`, ext) : ext.test(n) ? [`${dir}/${n}`] : []));

// ───────────────────────── 소스 글 ─────────────────────────

/** 한 입력 길만 듣거나 기기를 어림하는 꼴(마우스·손가락 전용 사건, any-pointer·hover 질의, 손가락 수 어림) — 앱·코어 모두 0이어야 한다 */
const FORBID: readonly RegExp[] = [
  /any-pointer/,
  /any-hover/,
  /\(\s*hover\s*:/,
  /maxTouchPoints/,
  /\bon(?:touch|mouse)[a-z]+\b/,
  /['"](?:mouse(?:down|up|move|over|out|enter|leave)|touch(?:start|move|end|cancel))['"]/,
];
const COARSE = '(pointer: coarse)';
const NOT_COARSE = 'not all and (pointer: coarse)';
const PHONE_BAR = '(max-width: 759.98px), (pointer: coarse) and (max-height: 499.98px)';
/** 포인터 질의 덩이가 숨기는 것과 다른 길(표 C — 새로 숨기면 다른 길과 함께 더해야 통과) */
const HIDE: Readonly<Record<string, readonly [media: string, other: string]>> = {
  '.fine-only': [COARSE, '마우스 기기 안내 줄(끌어다 놓기·시작 화면 키 줄·단축키 창 가상 커서 줄) — 끌어 놓기 듣기·키는 그대로, 단축키 창이 모든 키를 보임'],
  '.menu kbd': [COARSE, '메뉴의 단축키 표시 — 키는 그대로, 설정 메뉴 「키보드 단축키」·? 창'],
  '.coarse-only': [NOT_COARSE, '손가락 안내 줄 — 같은 글이 풍선 글(title)·aria-describedby'],
  '.tbtn .lbl': [PHONE_BAR, '휴대폰 막대 글 — aria-label·풍선 글'],
  '.toolbar .wide-only': [PHONE_BAR, '넓은 전용 단추 — 「보기 설정」 메뉴(311차)·키(F7 등)'],
  '.play-row:lang(de) > .btn.small:first-child > span': [PHONE_BAR, '독일어 재생 단추 줄의 첫 단추 글 「Anfang」(569차 — 단추가 두 줄이 되던 것) — 그림은 그대로, 이름은 풍선 글(title) 「Zum Anfang」'],
  '.view:has(> .measure-bar:not([hidden])) > .notice-bar:not(:focus-within)': ['(max-width: 759.98px), (pointer: coarse)', '재는 동안의 판단 띠(565차 — 그림 아래쪽 53px을 덮었다) — 측정을 마치면 그대로 돌아오고, 같은 선택은 정보 탭 「기계·읽기 설정」. 초점이 안에 있으면 접지 않음'],
  '#app.no-doc .toolbar': [PHONE_BAR, '문서 없는 막대 — 쓸 수 없는 단추뿐'],
};

interface Rule {
  readonly media: string;
  readonly sels: readonly string[];
  readonly d: Readonly<Record<string, string>>;
}
const decl = (b: string): Record<string, string> =>
  Object.fromEntries(b.split(';').map((x) => x.split(':')).filter((p) => p.length > 1).map(([k, ...v]) => [k!.trim(), v.join(':').trim()]));
/** 주석을 뺀 CSS의 규칙(맨 바깥과 @media 덩이 안 — 311차 orientation 꼴) */
function rulesOf(css: string): Rule[] {
  const raw = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Rule[] = [];
  const push = (media: string, sel: string, body: string): void => void out.push({ media, sels: sel.split(',').map((s) => s.trim()), d: decl(body) });
  for (const m of raw.matchAll(/@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}|([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1] !== undefined) for (const r of m[2]!.matchAll(/([^{}]+)\{([^{}]*)\}/g)) push(m[1].trim(), r[1]!, r[2]!);
    else push('', m[3]!, m[4]!);
  }
  return out;
}
/** 그 선언이 숨기거나 막는 것(보임·누름·초점 테두리) */
const hides = (d: Readonly<Record<string, string>>): string[] =>
  [
    /^none/.test(d.display ?? '') ? 'display' : '',
    d.visibility === 'hidden' ? 'visibility' : '',
    /^none/.test(d['pointer-events'] ?? '') ? 'pointer-events' : '',
    /^(?:none|0)\b/.test(d.outline ?? '') || /^none/.test(d['outline-style'] ?? '') ? 'outline' : '',
  ].filter(Boolean);

describe('314차 소스 글 — 한 입력 길만 듣는 꼴 0·키 처리는 입력 판정을 보지 않음·포인터 덩이가 숨기는 것은 표뿐', () => {
  it('앱(src·index.html)과 코어는 포인터 사건만 듣고 기기를 어림하지 않으며, 코어는 휠·오른쪽 누름도 판정 없이 듣는다. 키 처리(onKey·keys·keysnap)는 손가락·휴대폰 판정을 보지 않고, 포인터 질의 덩이는 표 C 밖을 숨기지 않고 초점 테두리를 끄지 않는다', () => {
    const bad: string[] = [];
    const core = files('node_modules/opencad-viewer3d/src', /\.ts$/);
    for (const f of [...files('src', /\.(?:ts|css)$/), 'index.html', ...core]) {
      const t = read(f);
      // 615차: edit-ui.ts의 mousedown은 치던 칸의 초점을 지키는 데만 쓴다. 초점은 mousedown의 기본 동작이라 포인터 사건으로는 막을 수 없고, 손가락과 펜도 이 사건을 뒤이어 낸다(하는 일은 click)
      if (f !== 'src/app/edit-ui.ts') for (const re of FORBID) if (re.test(t)) bad.push(`${f}: ${re.source}`);
    }
    if (!core.length) bad.push('코어 소스(node_modules/opencad-viewer3d/src)를 읽지 못함');
    const viewer = core.find((f) => f.endsWith('/viewer.ts'));
    const vt = viewer ? read(viewer) : '';
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'contextmenu'])
      if (!vt.includes(`(cv, '${type}'`)) bad.push(`코어 viewer.ts: 3D 보기 캔버스에 ${type} 듣기가 없음(코어 몫 — 표 다시 볼 것)`);
    if (/\(pointer:\s*(?:coarse|fine)\)/.test(core.map(read).join('\n'))) bad.push('코어가 포인터 질의로 입력을 가름(코어 몫 — 표 다시 볼 것)');
    // 키 처리: 블루투스 키보드를 붙인 손가락 기기에서도 같은 단축키
    const app = read('src/app/app.ts');
    const at = app.indexOf('  private onKey(ev: KeyboardEvent): void {');
    const onKey = at < 0 ? '' : app.slice(at, app.indexOf('\n  }\n', at));
    if (!onKey) bad.push('app.ts onKey를 찾지 못함');
    for (const [name, text] of [['app.ts onKey', onKey], ['keys.ts', read('src/app/keys.ts')], ['keysnap.ts', read('src/app/keysnap.ts')]] as const)
      for (const re of [/touch/, /coarse/, /isPhone\(/, /pointerType/, /matchMedia/]) if (re.test(text)) bad.push(`${name}: 키 처리가 입력 판정(${re.source})을 봄`);
    // 포인터 질의 덩이(손가락·마우스·휴대폰 막대·낮은 창)가 숨기는 것
    const seen = new Set<string>();
    for (const f of files('src', /\.css$/))
      for (const r of rulesOf(read(f))) {
        if (!/pointer/.test(r.media)) continue;
        const h = hides(r.d);
        if (!h.length) continue;
        for (const sel of r.sels) {
          const want = HIDE[sel];
          if (h.includes('outline') || h.includes('pointer-events')) bad.push(`${f}: @media ${r.media} — ${sel} ${h.join('·')}(초점 테두리·누름을 끔)`);
          else if (!want || want[0] !== r.media) bad.push(`${f}: @media ${r.media} — ${sel} 숨김(표 C에 다른 길 없음)`);
          else seen.add(sel);
        }
      }
    for (const sel of Object.keys(HIDE)) if (!seen.has(sel)) bad.push(`표 C의 ${sel} 숨김이 CSS에 없음(표 다시 볼 것)`);
    // 측정 띠: 좁은 화면·손가락 판정에서만 보인다(넓은 마우스 기기는 Esc·도구 막대 측정 단추·Shift·머무르기 — 표 C1 판단 거리)
    const css = rulesOf(read('src/app/styles.css'));
    if (!css.some((r) => r.media === '' && r.sels.includes('.measure-bar') && r.d.display === 'none')) bad.push('측정 띠 기본 숨김이 바뀜(표 C1 다시 볼 것)');
    if (!css.some((r) => r.media === '(max-width: 759.98px), (pointer: coarse)' && r.sels.includes('.measure-bar:not([hidden])') && r.d.display === 'flex')) bad.push('측정 띠를 보이는 조건이 바뀜(표 C1·app.ts 판정 바뀜 초점 다시 볼 것)');
    expect(bad, `한 입력 길을 막는 꼴 ${bad.length}`).toEqual([]);
  });
});

// ───────────────────────── 실제 앱(jsdom) ─────────────────────────

const PROGRAM = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;

/** 가짜 화면: 폭·높이·주 포인터(coarse)·붙은 다른 포인터(anyFine 마우스·anyCoarse 손가락) */
const vp = { w: 1280, h: 800, coarse: false, anyFine: false, anyCoarse: false };
/** 미디어 조건(쉼표 = 또는, and = 그리고, 앞 「not all and」 = 아님): 폭·높이·pointer·any-pointer만 셈, 그 밖(테마·독립 창)은 거짓 */
function mq(media: string): boolean {
  return media.split(',').some((part) => {
    const neg = /^not all and /.test(part.trim());
    const ok = part
      .trim()
      .replace(/^not all and /, '')
      .split(/\s+and\s+/)
      .every((c) => {
        const m = /^\(([a-z-]+):\s*([^)]+)\)$/.exec(c.trim());
        if (!m) return false;
        const v = m[2]!.trim();
        if (m[1] === 'max-width') return vp.w <= parseFloat(v);
        if (m[1] === 'max-height') return vp.h <= parseFloat(v);
        if (m[1] === 'pointer') return (v === 'coarse') === vp.coarse;
        if (m[1] === 'any-pointer') return v === 'coarse' ? vp.coarse || vp.anyCoarse : !vp.coarse || vp.anyFine;
        return false;
      });
    return neg ? !ok : ok;
  });
}
type Change = (ev: { matches: boolean; media: string }) => void;
interface FakeMql {
  readonly media: string;
  matches: boolean;
  readonly fns: Set<Change>;
  addEventListener(type: string, fn: Change): void;
  removeEventListener(type: string, fn: Change): void;
}
const mqls: FakeMql[] = [];
function matchMediaFake(media: string): FakeMql {
  const l: FakeMql = {
    media,
    matches: mq(media),
    fns: new Set<Change>(),
    addEventListener: (type, fn) => void (type === 'change' && l.fns.add(fn)),
    removeEventListener: (type, fn) => void (type === 'change' && l.fns.delete(fn)),
  };
  mqls.push(l);
  return l;
}
/** 주 포인터가 바뀜(키보드·트랙패드를 잇고 뗌 — 2-in-1): 값이 뒤집힌 미디어 목록마다 change(브라우저 꼴) */
function switchInput(coarse: boolean): void {
  vp.coarse = coarse;
  const flipped = mqls.filter((l) => {
    const m = mq(l.media);
    if (m === l.matches) return false;
    l.matches = m;
    return true;
  });
  for (const l of flipped) for (const fn of [...l.fns]) fn({ matches: l.matches, media: l.media });
}

type Kind = 'touch' | 'mouse' | 'pen';
function ptr(type: string, kind: Kind, id: number, x = 0, y = 0): MouseEvent {
  if (kind !== 'mouse') return touchPointerEvent(type, id, x, y, kind);
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerdown' ? 1 : 0 });
  Object.defineProperty(e, 'pointerId', { value: id });
  Object.defineProperty(e, 'pointerType', { value: 'mouse' });
  Object.defineProperty(e, 'isPrimary', { value: true });
  return e;
}
/** 누르고 떼고 click(마우스·손가락 같은 차례) */
function press(el: Element, kind: Kind, id: number): void {
  el.dispatchEvent(ptr('pointerdown', kind, id));
  el.dispatchEvent(ptr('pointerup', kind, id));
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}
const key = (el: Element, k: string, code = ''): boolean => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, code, bubbles: true, cancelable: true, shiftKey: k === '?' }));

class FakeRO {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function flush(): void {
  for (let round = 0; round < 6 && frames.size; round++) {
    const now = [...frames.values()];
    frames.clear();
    for (const cb of now) cb(0);
  }
}
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
/** 이 파일에서 앱이 건 시계 — 시험마다 끝에 비운다(ci-guard 18번) */
const timers = new Set<unknown>();
/** 이 파일에서 앱이 창에 단 듣개 — 시험마다 끝에 뗀다(앞 시험 앱의 창 키 듣개가 뒤 시험의 키를 받지 않게 — 311차 꼴) */
const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
async function until(cond: () => boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
/** 문서를 열고 측정을 켠 앱(측정 도구 조각을 받은 뒤) */
async function measuringApp(): Promise<{ app: NcViewerApp; v: InstanceType<typeof fake.FakeViewer> }> {
  document.body.innerHTML = '<div id="app"></div>';
  const app = new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
  expect(await app.openBuffer('c314.nc', bytes(PROGRAM))).toBe(true);
  expect(await until(() => app.state().measureTools)).toBe(true);
  app.toggleMeasure(true);
  flush();
  expect(app.state().measuring).toBe(true);
  return { app, v: fake.FakeViewer.last! };
}
const aimTimer = (app: NcViewerApp): unknown => (app as unknown as { aim: { timer: unknown } }).aim.timer;
const toolBtn = (label: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll<HTMLButtonElement>('.toolbar .tbtn')].find((b) => b.querySelector('.lbl')?.textContent === label);
const describeEl = (el: Element | null): string => (el ? `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ').join('.')}` : ''}${el.getAttribute('aria-label') ? `「${el.getAttribute('aria-label')}」` : ''}` : 'null');

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});
beforeEach(() => {
  mqls.length = 0;
  Object.assign(vp, { w: 1280, h: 800, coarse: false, anyFine: false, anyCoarse: false });
  vi.stubGlobal('matchMedia', matchMediaFake);
  vi.stubGlobal('ResizeObserver', FakeRO);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => (frames.set(++frameId, cb), frameId));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  vi.stubGlobal('setTimeout', (cb: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    const id: unknown = realSetTimeout(() => {
      timers.delete(id);
      cb(...args);
    }, ms);
    timers.add(id);
    return id;
  });
  vi.stubGlobal('clearTimeout', (id: unknown) => {
    timers.delete(id);
    realClearTimeout(id as Parameters<typeof clearTimeout>[0]);
  });
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(): void {}
      terminate(): void {}
    },
  );
  const add = window.addEventListener.bind(window) as (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => {
    if (fn && fn !== (onError as unknown)) added.push([type, fn, opts]);
    add(type, fn, opts);
  }) as unknown as typeof window.addEventListener);
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  frames.clear();
  for (const id of timers) realClearTimeout(id as Parameters<typeof clearTimeout>[0]);
  timers.clear();
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('314차 실제 앱 — 네 꼴에서 막히는 입력 길이 없다', () => {
  it('A·C 손가락 판정 태블릿(1024×768)에 마우스·블루투스 키보드: 막대 풍선 글이 남고 3D 보기의 마우스 누름·끌기·휠·오른쪽 누름·두 번 누름이 코어에 그대로, F7 격자·Space 재생·? 단축키 창(키 표 그대로 — Esc로 닫으면 3D 보기로)', async () => {
    Object.assign(vp, { w: 1024, h: 768, coarse: true, anyFine: true });
    const { app, v } = await measuringApp();
    const bad: string[] = [];
    // (나) 풍선 글(마우스 올림 정보)을 손가락 판정이 지우지 않는다
    const btns = [...document.querySelectorAll<HTMLElement>('.titlebar .tbtn, .toolbar .tbtn')];
    const bare = btns.filter((b) => !b.getAttribute('title')?.trim()).map(describeEl);
    if (btns.length < 15 || bare.length) bad.push(`손가락 판정에서 풍선 글 없는 막대 단추 ${bare.length}/${btns.length}: ${bare.join(', ')}`);
    // (나) 마우스 길: 3D 보기 캔버스(코어)에 그대로 닿고 앱이 막지 않는다(측정 중 — 손가락 조준 시계도 걸지 않음)
    const got: string[] = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'contextmenu', 'dblclick'])
      v.canvas.addEventListener(type, (e) => got.push(`${e.type}${(e as PointerEvent).pointerType ? `:${(e as PointerEvent).pointerType}` : ''}`));
    v.canvas.dispatchEvent(ptr('pointerdown', 'mouse', 1, 300, 300));
    if (aimTimer(app) !== null) bad.push('손가락 판정 기기의 마우스 누름에 정밀 조준 시계가 걸림');
    v.canvas.dispatchEvent(ptr('pointermove', 'mouse', 1, 340, 320));
    v.canvas.dispatchEvent(ptr('pointerup', 'mouse', 1, 340, 320));
    const free = ['wheel', 'contextmenu', 'dblclick'].filter((type) => v.canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: type === 'contextmenu' ? 2 : 0 })));
    if (got.join() !== 'pointerdown:mouse,pointermove:mouse,pointerup:mouse,wheel,contextmenu,dblclick') bad.push(`마우스 사건이 코어에 그대로 닿지 않음: ${got.join()}`);
    if (free.length !== 3) bad.push(`앱이 막은 마우스 사건: ${['wheel', 'contextmenu', 'dblclick'].filter((t) => !free.includes(t)).join()}`);
    // (라) 키보드 길: 단축키는 손가락 판정과 상관없이
    v.canvas.focus();
    key(v.canvas, 'F7');
    if (v.gridVisible !== false || toolBtn('격자')?.getAttribute('aria-pressed') !== 'false') bad.push(`손가락 판정에서 F7이 격자를 끄지 않음(격자 ${String(v.gridVisible)}·단추 ${toolBtn('격자')?.getAttribute('aria-pressed')})`);
    key(v.canvas, ' ', 'Space');
    const played = app.state().playing;
    key(v.canvas, ' ', 'Space');
    if (!played || app.state().playing) bad.push(`손가락 판정에서 Space가 재생·멈춤을 하지 않음(${String(played)} → ${String(app.state().playing)})`);
    key(v.canvas, '?');
    if (!(await until(() => !!document.querySelector('.sc-box')))) bad.push('손가락 판정에서 ?가 단축키 창을 열지 않음');
    else {
      const kbds = document.querySelectorAll('.sc-box dt kbd').length;
      if (kbds < 10) bad.push(`단축키 창 키 표 ${kbds}개(손가락 판정에서도 모든 키)`);
      key(document.activeElement ?? document.body, 'Escape');
      if (document.querySelector('.sc-box') || document.activeElement !== v.canvas) bad.push(`Esc로 단축키 창을 닫지 못하거나 초점이 3D 보기로 돌아오지 않음(${describeEl(document.activeElement)})`);
    }
    if (![...document.querySelectorAll('[role="menuitem"]')].some((b) => b.textContent?.startsWith('키보드 단축키'))) bad.push('설정 메뉴에 「키보드 단축키」 항목이 없음');
    expect(bad, `손가락 판정 + 마우스·키보드에서 막힌 길 ${bad.length}`).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('B 마우스 판정 터치 노트북(1280×800): 한 손가락 끌기·두 손가락이 코어에 그대로, 손가락 길게 누르면 정밀 조준(판정이 아니라 누름의 꼴로)', async () => {
    const { app, v } = await measuringApp();
    const bad: string[] = [];
    const got: string[] = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) v.canvas.addEventListener(type, (e) => got.push(`${e.type}:${(e as PointerEvent).pointerType}:${(e as PointerEvent).pointerId}`));
    // 한 손가락 끌기(궤도)
    v.canvas.dispatchEvent(ptr('pointerdown', 'touch', 11, 100, 100));
    v.canvas.dispatchEvent(ptr('pointermove', 'touch', 11, 160, 100));
    v.canvas.dispatchEvent(ptr('pointerup', 'touch', 11, 160, 100));
    // 두 손가락(이동·확대)
    v.canvas.dispatchEvent(ptr('pointerdown', 'touch', 12, 200, 200));
    v.canvas.dispatchEvent(ptr('pointerdown', 'touch', 13, 260, 200));
    v.canvas.dispatchEvent(ptr('pointermove', 'touch', 12, 180, 200));
    v.canvas.dispatchEvent(ptr('pointermove', 'touch', 13, 300, 200));
    v.canvas.dispatchEvent(ptr('pointerup', 'touch', 12, 180, 200));
    v.canvas.dispatchEvent(ptr('pointerup', 'touch', 13, 300, 200));
    const want = ['pointerdown:touch:11', 'pointermove:touch:11', 'pointerup:touch:11', 'pointerdown:touch:12', 'pointerdown:touch:13', 'pointermove:touch:12', 'pointermove:touch:13', 'pointerup:touch:12', 'pointerup:touch:13'];
    const lost = want.filter((w) => !got.includes(w));
    if (lost.length) bad.push(`마우스 판정 기기의 손가락 사건이 코어에 닿지 않음: ${lost.join(', ')}`);
    // 길게 누름 정밀 조준(측정 중)
    v.canvas.dispatchEvent(ptr('pointerdown', 'touch', 14, 120, 140));
    if (!(await until(() => app.state().aiming, AIM_HOLD_MS + 2000))) bad.push('마우스 판정 기기에서 손가락 길게 누름이 정밀 조준을 켜지 않음');
    v.canvas.dispatchEvent(ptr('pointerup', 'touch', 14, 120, 140));
    if (app.state().aiming) bad.push('손가락을 떼도 정밀 조준이 남음');
    expect(bad, `마우스 판정 + 손가락에서 막힌 길 ${bad.length}`).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('D 판정 바뀜 — 넓은 화면 태블릿(1024×768)에 키보드·트랙패드를 이어 손가락 → 마우스 판정: 숨는 측정 띠 안 초점은 3D 보기로, 바뀐 뒤 F7·마우스 누름도 된다', async () => {
    Object.assign(vp, { w: 1024, h: 768, coarse: true });
    const { app, v } = await measuringApp();
    const bad: string[] = [];
    const close = document.querySelector<HTMLButtonElement>('.measure-bar button[aria-label="측정 끝내기"]')!;
    close.focus();
    expect(document.activeElement).toBe(close);
    switchInput(false);
    flush();
    // 넓은 마우스 기기는 측정 띠가 숨는다(styles.css 기본 display none — 좁은 화면·손가락 판정에서만 보임): 브라우저는 그 안 초점을 문서로 보낸다(focus fixup)
    if (document.activeElement !== v.canvas) bad.push(`손가락 → 마우스 판정(넓은 화면): 숨는 측정 띠 안 초점이 3D 보기로 가지 않음(${describeEl(document.activeElement)} — 브라우저는 문서로, 키보드로 처음부터 Tab)`);
    key(v.canvas, 'F7');
    if (v.gridVisible !== false) bad.push('판정이 바뀐 뒤 F7이 격자를 끄지 않음');
    const measure = toolBtn('측정');
    if (!measure) bad.push('도구 막대 측정 단추가 없음');
    else press(measure, 'mouse', 1);
    if (app.state().measuring) bad.push('판정이 바뀐 뒤 마우스로 누른 도구 막대 측정 단추가 측정을 끄지 않음');
    // 다시 손가락 판정(키보드를 뗌): 막히는 것 없이 그대로
    switchInput(true);
    flush();
    if (measure) press(measure, 'touch', 2);
    if (!app.state().measuring) bad.push('다시 손가락 판정이 된 뒤 손가락으로 누른 측정 단추가 측정을 켜지 않음');
    expect(bad, `판정 바뀜에 막힌 길 ${bad.length}`).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('D 판정 바뀜 — 휴대폰 폭(390×844)은 손가락 → 마우스 판정이어도 측정 띠가 남으니(좁은 화면 조건) 띠 안 초점을 옮기지 않는다', async () => {
    Object.assign(vp, { w: 390, h: 844, coarse: true });
    await measuringApp();
    const close = document.querySelector<HTMLButtonElement>('.measure-bar button[aria-label="측정 끝내기"]')!;
    close.focus();
    switchInput(false);
    flush();
    expect(describeEl(document.activeElement), '휴대폰 폭에서는 측정 띠가 남아 초점도 그대로').toBe(describeEl(close));
    expect(uncaught).toEqual([]);
  });
});
