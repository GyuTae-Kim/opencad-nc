// @vitest-environment jsdom
/**
 * 308차: 저절로 움직이거나 바뀌는 내용 감사(WCAG 2.2.2 일시 정지·멈춤·숨김, 2.3.1 세 번 번쩍임). 감사 표는 .runtime/r308/progress.md 표 A1(움직이는 것 M1~M12)·A2(알림 칸 L1~L13).
 * - (다)(라) 소스 글: 깜박이는 꼴(setInterval·CSS 애니메이션·@keyframes·text-decoration blink·SVG <animate>·<marquee>·<blink>) 0, 자기를 다시 거는 rAF 고리는 재생 tick 하나(M1).
 * - (가) 실제 앱: 문서를 열고 프레임 360(6초)과 실제 시간을 흘려도 저절로 움직이는 것이 없다(rAF 고리 0·화면 바뀜 0·재생·깎기 꺼짐·읽는 중 덮개 숨음).
 * - (가)(나)(라) 재생(사용자가 시작함): 멈출 길 넷(도구 막대 단추 — 휴대폰 막대에도·Space·패널 단추·재생 띠 단추)이 이름·눌림과 함께 닿고 멈추면 고리가 선다.
 *   6초 재생(×1)과 빠른 재생(×10) 동안 알림 칸에 들리는 바뀜이 처음 1초 뒤 0(시간 흘린 만큼 늘지 않음 — 143·231·276차 판정 그대로),
 *   1초(60프레임) 안에 꼴(class·hidden·style)이 세 번 넘게 바뀌는 요소 0 — 코드 목록 지금 줄 강조는 옮겨 가는 한 줄(M2 — 번쩍임 넓이 문턱 밑)이라 셈 밖.
 * 어긴 것은 목록 전체를 메시지로. rAF는 손으로 돌리는 줄(프레임 시각으로 재생 시간을 흘림), 뷰어 코어는 가짜, 해석은 워커와 같은 길(parseForView).
 * 기다림은 마감 시간 안 조건(화면이 두 번 잇달아 조용할 때까지 — ci-guard 13번), 앱이 받는 조각은 미리(5번), 깎기는 켜지 않는다(18번 — 가드 꼴대로 도우미를 부름), 창 듣개·스텁은 시험 끝에 되돌린다(19번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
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
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      // 앱이 부르는 나머지(setScene·setMarker·setDrawLimitBySegmentId…)는 아무 일도 하지 않는다
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    handleKey(): boolean {
      return false;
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

// 262차(CI) 가드 꼴: 깎기 탭 장면 올리기 시계를 시험 끝에 비운다(이 파일은 깎기를 켜지 않는다 — 새 시험 파일은 맨 위에 둔다)
useSimTimers();

const ROOT = join(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
function files(dir: string, keep: RegExp): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? files(`${dir}/${n}`, keep) : keep.test(n) ? [`${dir}/${n}`] : []));
}

// ───────────────────────── (다)(라) 소스 글 ─────────────────────────

describe('308차 (다)(라) 소스 글 — 깜박이는 꼴과 스스로 도는 고리', () => {
  it('setInterval·CSS 애니메이션·@keyframes·blink·SVG <animate>·marquee 0, 자기를 다시 거는 rAF 고리는 재생 tick(app.ts) 하나', () => {
    const bad: string[] = [];
    const loops: string[] = [];
    for (const f of files('src', /\.ts$/)) {
      const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      if (/\bsetInterval\s*\(/.test(code)) bad.push(`${f}: setInterval — 스스로 되풀이하는 시계(깜박임·저절로 바뀜 후보 — 표 A1에 더하고 멈출 길을 본다)`);
      if (/<(?:animate|marquee|blink)\b/i.test(code)) bad.push(`${f}: 움직이는 표시 꼴(<animate>·<marquee>·<blink>)`);
      // 이름 붙은 함수를 다시 거는 rAF(고리) — 한 번만 도는 rAF는 화살표 함수로 건다
      for (const m of code.matchAll(/requestAnimationFrame\(\s*([A-Za-z_$][\w$]*)\s*\)/g)) loops.push(`${f}:${m[1]}`);
    }
    if (JSON.stringify(loops) !== JSON.stringify(['src/app/app.ts:tick', 'src/app/app.ts:tick'])) bad.push(`이름 붙은 rAF 고리 ${JSON.stringify(loops)} — 재생 tick 둘(시작·다음 프레임)뿐이어야(새 고리는 표 A1에 더하고 멈출 길을 본다)`);
    for (const f of [...files('src', /\.css$/), 'index.html', ...files('public', /\.(?:html|svg|css)$/)]) {
      const t = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
      // 519차: 여는 중 덮개의 모름 꼴 막대(busy-slide — 옆으로 오가기만, 깜박임 아님, 동작 줄이기를 켜지 않은 묶음 안) 하나만
      for (const m of t.matchAll(/@keyframes\s+([\w-]+)/g)) if (f !== 'src/app/styles.css' || m[1] !== 'busy-slide') bad.push(`${f}: @keyframes ${m[1]}`);
      // 동작 줄이기 덩이의 animation-duration: 0s(296차)는 움직임을 끄는 줄이라 셈 밖
      for (const m of t.matchAll(/(?:^|[;{\s])(animation(?:-name|-iteration-count)?)\s*:\s*([^;}]*)/g)) if (m[2]!.trim() !== 'busy-slide 1.2s ease-in-out infinite alternate') bad.push(`${f}: ${m[1]}: ${m[2]!.trim()}`);
      if (/text-decoration[^;}]*\bblink\b/.test(t)) bad.push(`${f}: text-decoration blink`);
      if (/<(?:animate|animateTransform|marquee|blink)\b/i.test(t)) bad.push(`${f}: 움직이는 표시 꼴`);
    }
    expect(bad, `깜박이는 꼴·스스로 도는 고리 어김 ${bad.length}`).toEqual([]);
  });
});

// ───────────────────────── (가)(나)(라) 실제 앱(jsdom) ─────────────────────────

/** 줄마다 이동 하나 — G1(10 mm, F600 = 약 1초)과 G0이 번갈아(빠른 재생에서 줄·이동 꼴이 프레임마다 바뀜) */
const PROG = ['G21 G90 G17', 'T1 M6', 'S1000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F600', ...Array.from({ length: 24 }, (_, i) => (i % 2 ? `G0 X0 Y${i}` : `G1 X10 Y${i} F600`)), 'G0 Z5', 'M30', ''].join('\n');

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// 손으로 돌리는 rAF 줄: 프레임마다 시각을 1/60초씩 흘린다(재생 tick이 이 시각으로 재생 시간을 셈)
const pending = new Map<number, FrameRequestCallback>();
let rafId = 0;
let clock = 0;
/** 재생을 켜기 바로 앞(앱이 performance.now()로 시작 시각을 잡는다) */
const syncClock = (): void => void (clock = performance.now());
function frame(): void {
  clock += 1000 / 60;
  const cbs = [...pending.values()];
  pending.clear();
  for (const cb of cbs) cb(clock);
}

/** 알림 칸(aria-live — off 빼고 — ·role=status·alert) */
const LIVE = '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"]';
const looks = (el: Element): string => `${el.getAttribute('class') ?? ''}|${el.hasAttribute('hidden')}|${el.getAttribute('style') ?? ''}`;
const name = (el: Element): string => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}${el.getAttribute('aria-label') ? `[${el.getAttribute('aria-label')}]` : ''}`;

/** 화면 바뀜을 프레임마다 모은다: 알림 칸에 들리는 글, 꼴(class·hidden·style)이 바뀐 요소의 프레임 번호 */
class Watch {
  private readonly buf: MutationRecord[] = [];
  private readonly obs: MutationObserver;
  private readonly base = new Map<Element, string>();
  readonly changes = new Map<Element, number[]>();
  readonly heard: { frame: number; text: string }[] = [];
  records = 0;
  codeRows = 0;
  f = 0;
  constructor(root: Element) {
    for (const el of root.querySelectorAll('*')) this.base.set(el, looks(el));
    this.obs = new MutationObserver((rs) => void this.buf.push(...rs));
    this.obs.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'style'] });
  }
  frames(n: number): void {
    for (let i = 0; i < n; i++) {
      frame();
      this.f++;
      this.collect();
    }
  }
  collect(): void {
    const recs = [...this.buf.splice(0), ...this.obs.takeRecords()];
    this.records += recs.length;
    const seen = new Set<Element>();
    for (const r of recs) {
      const t = r.target.nodeType === 1 ? (r.target as Element) : r.target.parentElement;
      if (!t) continue;
      if (r.type === 'attributes') seen.add(t);
      const region = t.closest(LIVE);
      if (!region || region.closest('[hidden], [aria-hidden="true"], [inert]')) continue;
      // 알림 칸 안의 aria-live=off 조각은 들리지 않는다(measure-lock 잠금 글 꼴)
      const off = t.closest('[aria-live="off"]');
      if (off && region.contains(off)) continue;
      const text = r.type === 'characterData' ? (r.target.textContent ?? '') : r.type === 'childList' ? [...r.addedNodes].map((n) => n.textContent ?? '').join('') : '';
      if (text.replace(/[\s ]/g, '')) this.heard.push({ frame: this.f, text: `${name(region)}: ${text.trim().slice(0, 60)}` });
    }
    for (const el of seen) {
      const now = looks(el);
      const was = this.base.get(el);
      this.base.set(el, now);
      if (was === undefined || was === now) continue;
      if (el.closest('.code-list')) {
        this.codeRows++;
        continue;
      }
      const list = this.changes.get(el) ?? [];
      list.push(this.f);
      this.changes.set(el, list);
    }
  }
  /** 60프레임(1초) 안에 꼴이 세 번 넘게 바뀐 요소 */
  blinking(): string[] {
    const out: string[] = [];
    for (const [el, fs] of this.changes) {
      let most = 0;
      for (let i = 0; i < fs.length; i++) most = Math.max(most, fs.filter((x) => x >= fs[i]! && x < fs[i]! + 60).length);
      if (most > 3) out.push(`${name(el)} 1초에 ${most}번 바뀜(프레임 ${fs.slice(0, 8).join(',')}…)`);
    }
    return out;
  }
  stop(): void {
    this.collect();
    this.obs.disconnect();
  }
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 앱이 창에 단 듣개(시험 끝에 뗀다 — 앞 시험의 앱이 창 키를 받지 않게) */
const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
const hadScroll = Object.prototype.hasOwnProperty.call(Element.prototype, 'scrollIntoView');
const origScroll = Element.prototype.scrollIntoView;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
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
  pending.clear();
  uncaught.length = 0;
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    pending.set(++rafId, cb);
    return rafId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void pending.delete(id));
  Element.prototype.scrollIntoView = function (): void {};
  localStorage.clear();
  const add = window.addEventListener.bind(window) as (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => {
    if (fn) added.push([type, fn, opts]);
    add(type, fn, opts);
  }) as unknown as typeof window.addEventListener);
});
afterEach(() => {
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  pending.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (hadScroll) Element.prototype.scrollIntoView = origScroll;
  else Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  document.body.innerHTML = '';
  localStorage.clear();
  history.replaceState(null, '', '/');
});

/** 앱을 만들고 문서를 연 뒤 한 번만 도는 프레임(처음 맞춤 등)을 다 돌린다 */
async function openApp(): Promise<{ root: HTMLElement; app: NcViewerApp; bad: string[] }> {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) });
  const bad: string[] = [];
  if (!(await app.openBuffer('m308.nc', new TextEncoder().encode(PROG).buffer as ArrayBuffer))) bad.push('문서를 열지 못함');
  if (!(await settle(root))) bad.push('문서를 연 뒤 3초 안에 화면이 조용해지지 않음');
  return { root, app, bad };
}
/** 걸린 프레임을 돌리며 화면이 두 번 잇달아 조용할 때까지(마감 3초 — ci-guard 13번 꼴: 횟수가 아니라 조건과 시간) */
async function settle(root: Element): Promise<boolean> {
  const end = Date.now() + 3000;
  let seen = 0;
  const obs = new MutationObserver((rs) => void (seen += rs.length));
  obs.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
  let quiet = 0;
  while (quiet < 2 && Date.now() < end) {
    for (let i = 0; i < 10 && pending.size; i++) frame();
    await wait(20);
    seen += obs.takeRecords().length;
    quiet = seen || pending.size ? 0 : quiet + 1;
    seen = 0;
  }
  obs.disconnect();
  return quiet >= 2;
}
const toolbarPlay = (root: HTMLElement): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>('.toolbar button.tbtn[title="공구 경로 재생 / 멈춤 (Space)"]');

describe('308차 (가)(나)(라) 실제 앱', () => {
  it('(가) 문서를 열고 프레임 360(6초)과 실제 시간을 흘려도 저절로 움직이는 것이 없다 — rAF 고리·화면 바뀜 0, 재생·깎기 꺼짐, 읽는 중 덮개 숨음', async () => {
    const { root, bad } = await openApp();
    const api = window.opencadApp!;
    if (pending.size) bad.push(`문서를 연 뒤에도 도는 rAF ${pending.size}개(스스로 움직이는 고리)`);
    const watch = new Watch(root);
    watch.frames(360);
    await wait(150);
    watch.stop();
    if (watch.records) bad.push(`가만히 둔 6초 동안 화면 바뀜 ${watch.records}건 — 들림 ${JSON.stringify(watch.heard)}`);
    if (api.state.playing) bad.push('문서를 열자 재생이 스스로 시작함');
    if (api.state.sim !== null) bad.push('깎기 흉내가 스스로 켜짐');
    // M5 읽는 중 진행 막대·단계 글은 그 일의 본질 — 다 읽으면 덮개가 숨어 멈춘다
    if (!root.querySelector<HTMLElement>('.busy')?.hidden) bad.push('다 읽었는데 읽는 중 덮개(진행 막대)가 남음');
    if (root.querySelector('.sim-chip')) bad.push('깎기 진행 칩이 남음');
    const tb = toolbarPlay(root);
    // 497차: 재생 단추는 aria-pressed 없음(이름이 바뀌는 단추 — APG) — 멈춤은 class on 없음·이름 「재생」
    if (!tb || tb.hidden || tb.classList.contains('on') || tb.hasAttribute('aria-pressed') || tb.getAttribute('aria-label') !== '재생') bad.push(`도구 막대 재생 단추 꼴 ${tb ? `${tb.hidden}/${tb.classList.contains('on')}/${tb.getAttribute('aria-pressed')}/${tb.getAttribute('aria-label')}` : '없음'}`);
    if (uncaught.length) bad.push(...uncaught);
    expect(bad, `저절로 움직임 어김 ${bad.length}`).toEqual([]);
  });

  it('(가)(나)(라) 재생은 멈출 길 넷(도구 막대·Space·패널·재생 띠)이 이름·눌림과 함께 닿고, 재생 동안 알림 칸이 시간 따라 읽히지 않으며 1초에 세 번 넘게 바뀌는 요소가 없다', async () => {
    const { root, bad } = await openApp();
    const api = window.opencadApp!;
    api.setPanelTab('code');
    if (!(await settle(root))) bad.push('코드 탭을 연 뒤 화면이 조용해지지 않음');
    const tb = toolbarPlay(root)!;
    // 휴대폰 도구 막대에도 남는 단추(wide-only가 아님) — 패널·재생 띠가 숨는 때(측정 중 등)에도 멈출 길
    if (!tb || tb.closest('.wide-only')) bad.push('도구 막대 재생 단추가 없거나 넓은 화면 전용');
    const stopped = (how: string): void => {
      if (api.state.playing) bad.push(`${how}: 멈추지 않음`);
      frame();
      frame();
      if (pending.size) bad.push(`${how}: 멈춘 뒤에도 rAF ${pending.size}개가 다시 걸림`);
    };

    // 재생 속도(패널 칸 — 기본 ×10)를 바꾼다
    const speed = root.querySelector<HTMLSelectElement>('.panel select[aria-label="재생 속도"]');
    const setSpeed = (v: string): void => {
      if (!speed) return void bad.push('패널 재생 속도 칸 없음');
      speed.value = v;
      speed.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setSpeed('1');
    // M1 도구 막대 단추로 켜서 ×1로 6초 — 알림 칸 들림·꼴 바뀜을 센다
    const watch = new Watch(root);
    syncClock();
    // 328차: 누를 때 앱이 잡는 앞 시각을 clock과 같게 — 따로면 그 사이 일만큼 재생한 초가 줄었다(여유 0.5초 — idle300 (다) 326차 꼴: 허용을 넓히지 않고 누르는 동안 시계를 멈춘다)
    const frozen = vi.spyOn(performance, 'now').mockReturnValue(clock);
    tb.click();
    frozen.mockRestore();
    // 497차: 도구 막대 재생은 aria-pressed 없이 이름(재생 ↔ 재생 멈춤)과 켬 모양 class on(APG 토글 단추 — 이름이 바뀌면 aria-pressed 불필요)
    if (!api.state.playing || !tb.classList.contains('on') || tb.hasAttribute('aria-pressed') || tb.getAttribute('aria-label') !== '재생 멈춤') bad.push(`도구 막대 단추로 켠 꼴 ${api.state.playing}/${tb.classList.contains('on')}/${tb.getAttribute('aria-pressed')}/${tb.getAttribute('aria-label')}`);
    watch.frames(60);
    const first = watch.heard.length;
    watch.frames(300);
    const sec = api.state.playSec ?? -1;
    if (!api.state.playing || sec < 5.5 || sec > 6.5) bad.push(`×1로 6초 뒤 재생 ${api.state.playing} · 자리 ${sec.toFixed(2)}초(6초 어림)`);
    // 빠른 재생(×10): 줄·이동 꼴(G1·G0)이 몇 프레임마다 바뀌고 끝에 닿아 스스로 선다
    setSpeed('10');
    watch.frames(120);
    watch.stop();
    if (first > 2) bad.push(`재생 처음 1초 알림 칸 들림 ${first}번: ${JSON.stringify(watch.heard.slice(0, first))}`);
    const later = watch.heard.filter((x) => x.frame > 60);
    if (later.length) bad.push(`(나) 재생 1초 뒤에도 알림 칸이 읽힘 ${later.length}번(시간 따라 늚): ${JSON.stringify(later.slice(0, 6))}`);
    const blink = watch.blinking();
    if (blink.length) bad.push(`(다)(라) 1초에 세 번 넘게 꼴이 바뀌는 요소 ${blink.length}: ${blink.join(' / ')}`);
    if (api.state.playing) {
      tb.click();
      stopped('도구 막대 단추');
    } else {
      // 빠른 재생이 끝에 닿아 스스로 섰다(끝에서 멈춤 — 되풀이 없음)
      if (tb.classList.contains('on') || tb.hasAttribute('aria-pressed') || tb.getAttribute('aria-label') !== '재생') bad.push(`끝에 닿아 선 뒤 도구 막대 단추 꼴 ${tb.classList.contains('on')}/${tb.getAttribute('aria-pressed')}/${tb.getAttribute('aria-label')}`);
      stopped('끝에 닿음');
    }

    // Space(3D 보기 — 단추·글 칸 밖)
    const canvas = root.querySelector('canvas')!;
    syncClock();
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
    if (!api.state.playing) bad.push('Space로 켜지지 않음');
    for (let i = 0; i < 5; i++) frame();
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
    stopped('Space');

    // 패널 재생 단추 — 497차: 이름(보이는 글 재생 ↔ 멈춤)이 바뀌므로 aria-pressed 없음(APG 토글 단추), 켬 모양은 class on
    const pb = root.querySelector<HTMLButtonElement>('.panel .play-btn');
    if (!pb) bad.push('패널 재생 단추 없음');
    else {
      syncClock();
      pb.click();
      frame();
      const pbLook = (): string => `${pb.classList.contains('on')}/${pb.getAttribute('aria-pressed')}/${pb.textContent?.trim()}`;
      if (!api.state.playing || pbLook() !== 'true/null/멈춤') bad.push(`패널 단추로 켠 꼴 ${api.state.playing}/${pbLook()}`);
      pb.click();
      if (pbLook() !== 'false/null/재생') bad.push(`패널 단추로 멈춘 뒤 꼴 ${pbLook()}`);
      stopped('패널 단추');
    }

    // 재생 띠(패널을 닫으면 — 휴대폰은 처음부터): 띠 단추 이름이 「재생 멈춤」이고 누르면 선다
    api.togglePanel(false);
    syncClock();
    tb.click();
    frame();
    const strip = root.querySelector<HTMLElement>('.play-strip:not(.sim-steps)');
    const sb = strip?.querySelector<HTMLButtonElement>('button[aria-label="재생 멈춤"]');
    if (!strip || strip.hidden || !sb) bad.push(`재생 띠가 보이지 않거나 「재생 멈춤」 단추가 없음(띠 ${strip ? (strip.hidden ? '숨음' : '보임') : '없음'})`);
    else {
      sb.click();
      if (sb.getAttribute('aria-label') !== '재생') bad.push(`재생 띠 단추로 멈춘 뒤 이름 ${sb.getAttribute('aria-label')}`);
      stopped('재생 띠 단추');
    }

    if (api.state.sim !== null) bad.push('깎기 흉내가 스스로 켜짐');
    if (uncaught.length) bad.push(...uncaught);
    expect(bad, `재생 멈출 길·알림·깜박임 어김 ${bad.length}(코드 목록 지금 줄 꼴 바뀜 ${watch.codeRows}번 — 셈 밖)`).toEqual([]);
  });
});
