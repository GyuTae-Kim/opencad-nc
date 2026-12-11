// @vitest-environment jsdom
/**
 * 285차: 그래픽 문맥(WebGL) 잃음·되찾음 견딤 — 휴대폰이 앱을 뒤로 보냈다 돌아올 때, 노트북이 잠자기에서 깨어날 때, GPU 드라이버가 다시 시작할 때,
 * 탭을 많이 열어 브라우저가 오래된 문맥을 거둘 때 3D 보기의 문맥이 사라진다(코어 onContextLost — 되찾으면 코어가 그때 장면을 다시 올리고 onContextRestore).
 * 감사 표는 .runtime/r285/progress.md 표 1A와 같은 번호(L 일, F 고침).
 * - (가) 잃은 동안 PNG 저장(코어 toBlob 거절 — 106차 꼴)·인쇄·새 파일 열기·끌어 놓기·줄 고르기·재생·단면·측정·깎기 켜기·다른 탭에서 돌아옴이 오류 없이 되고,
 *   거절은 까닭을 말하는 알림 하나(「다시 준비하는 중」을 되풀이하지 않음)·바쁨 깃발이 남지 않는다.
 * - (나) 되찾은 뒤 앱 상태(문서·고른 줄·재생·깎기·측정·패널·테마)가 잃기 전과 같고, 앱은 되찾음에 뷰어에 아무것도 다시 넘기지 않는다
 *   (코어가 그때 장면 — 잃은 동안 연 새 파일 — 을 다시 올린다; 앞 장면을 다시 넘기지 않음).
 * - (다) 잃음·되찾음마다 안내 하나·알림 영역 한 번 — 잃음 두 번·되찾음만·되찾음 두 번에도 쌓이거나 남지 않는다.
 * - (라) 잃고 되찾기 세 번에 뷰어 부름·듣개·시계·임시 주소·저장소 쓰기 0.
 * - (마) 열린 메뉴·알림·깎기 탭·초점이 그대로, 같은 안내 글이 화면 읽기에 한 번(F1 — 보이는 안내는 aria-hidden, 알림 영역이 맡음 — 197차 깎기 칩 꼴).
 * 뷰어 코어는 가짜(잃음·되찾음 알림을 쥐고 시험이 부름, 잃은 동안 toBlob 거절, 모든 함수 부름을 이름으로 적음), 해석은 워커와 같은 길(parseForView), 깎기 워커는 보낸 수만 세는 가짜,
 * 깎기 탭 시계는 useSimTimers(ci-guard 18번), 기다림은 마감 시간 안 조건(13번), 감시·스텁은 시험마다와 파일 끝에 되돌린다(19번).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

const fake = vi.hoisted(() => {
  /** 뷰어 함수 부름(이름)·넘긴 장면·잃음·되찾음 알림·잃었는지·그림 요청 수 */
  const seen = { calls: [] as string[], scenes: [] as unknown[], lostCbs: [] as (() => void)[], restoreCbs: [] as ((need: unknown) => void)[], lost: false, png: 0, posts: 0 };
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
    section = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'gl';
      this.canvas.tabIndex = 0;
      wrap.append(this.canvas);
      host.append(wrap);
      // 앞 시험 앱의 뷰어 알림은 버린다(셈은 그 시험 앱의 뷰어 것만 — 시험 틀)
      seen.lostCbs.length = 0;
      seen.restoreCbs.length = 0;
      return new Proxy(this, {
        get: (t, p, r) =>
          p in t
            ? Reflect.get(t, p, r)
            : () => {
                seen.calls.push(String(p));
                return null;
              },
      });
    }
    onContextLost(cb: () => void): () => void {
      seen.lostCbs.push(cb);
      return () => {};
    }
    onContextRestore(cb: (need: unknown) => void): () => void {
      seen.restoreCbs.push(cb);
      return () => {};
    }
    setScene(s: unknown): void {
      seen.calls.push('setScene');
      seen.scenes.push(s);
    }
    setMeasureMode(on: boolean): void {
      seen.calls.push('setMeasureMode');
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
    /** 코어 0.114.0: 문맥을 잃은 동안은 선택이 없어도 거절(106차 — 빈 그림 대신) */
    toBlob(_type?: unknown): Promise<Blob> {
      seen.png++;
      return seen.lost ? Promise.reject(new Error('3D 보기 문맥이 없어 그림을 만들 수 없습니다')) : Promise.resolve(new Blob(['png'], { type: 'image/png' }));
    }
  }
  return { FakeViewer, seen };
});

vi.mock('opencad-viewer3d', async (importOriginal) => ({ ...(await importOriginal<object>()), Viewer3d: fake.FakeViewer }));
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress?: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object, undefined, extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })));
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { toast } from '../../src/app/dom';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(ci-guard 18번)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const LOST = '그래픽을 다시 준비하는 중…';
const CORE_NO_GL = '3D 보기 문맥이 없어 그림을 만들 수 없습니다';
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG1 Y20\nG0 Z5\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
function textFile(name: string, text: string): File {
  const b = new TextEncoder().encode(text);
  return { name, size: b.length, slice: () => ({ arrayBuffer: async () => b.slice().buffer }), arrayBuffer: async () => b.slice().buffer } as unknown as File;
}

// ───────────────────────── 앱과 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
let writes: MockInstance<Storage['setItem']>;
let urls = 0;
let frames = 0;
const URL_START = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
};
function restoreObjectUrls(): void {
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = URL_START[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
}
const canvasProto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
const savedGetContext = canvasProto.getContext;
const docProps = document as unknown as Record<string, unknown>;

function makeApp(): NcViewerApp {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
/** 코어가 문맥을 잃었다고 알림(코어 webglcontextlost 처리 끝의 onContextLost) */
function lose(): void {
  fake.seen.lost = true;
  for (const cb of [...fake.seen.lostCbs]) cb();
}
/** 코어가 문맥을 되찾고 장면을 다시 올린 뒤 알림(놓은 것이 없어 need는 빈 목록 — context-core 시험) */
function regain(): void {
  fake.seen.lost = false;
  for (const cb of [...fake.seen.restoreCbs]) cb({ meshes: [], textures: [] });
}
const notes = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.gl-lost')];
const live = (): HTMLElement => document.querySelector<HTMLElement>('#app > .app-live')!;
const toasts = (): string[] => [...document.querySelectorAll('.toast')].map((t) => t.textContent ?? '');
/** 알림 영역에 넣은 글(빈 글은 비움) — 관찰을 건 뒤부터 */
function watchLive(): { takes: () => string[]; stop: () => void } {
  const obs = new MutationObserver(() => {});
  obs.observe(live(), { childList: true, characterData: true, subtree: true });
  return {
    takes: () => obs.takeRecords().map((r) => (r.type === 'characterData' ? (r.target.textContent ?? '') : [...r.addedNodes].map((n) => n.textContent).join(''))),
    stop: () => obs.disconnect(),
  };
}
/** 화면 읽기 프로그램이 읽는 자리(aria-hidden·hidden 조상 밖)에 있는 그 글의 칸 — 읽기 모드로 몇 번 읽히는지 */
function spoken(text: string): string[] {
  const out: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent?.includes(text)) continue;
    let hidden = false;
    for (let el = n.parentElement; el; el = el.parentElement) if (el.getAttribute('aria-hidden') === 'true' || el.hidden) hidden = true;
    if (!hidden) out.push(n.parentElement?.className || n.parentElement?.tagName || '?');
  }
  return out;
}
const png = (app: NcViewerApp): Promise<void> => app.savePng();
const pngBusy = (app: NcViewerApp): boolean => (app as unknown as { pngBusy: boolean }).pngBusy;
function vis(hidden: boolean): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}
function drop(files: File[]): void {
  const ev = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files, dropEffect: 'copy' } });
  window.dispatchEvent(ev);
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  await import('../../src/app/payload');
  await import('../../src/view/sample');
  await loadPanelInfo();
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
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
  // rAF는 걸어 두기만(돌리지 않음) — 건 수를 센다
  frames = 0;
  vi.stubGlobal('requestAnimationFrame', () => ++frames);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: unknown = null;
      onerror: unknown = null;
      postMessage(): void {
        fake.seen.posts++;
      }
      terminate(): void {}
    },
  );
  urls = 0;
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => `blob:${location.origin}/${++urls}` });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
  // 인쇄 그림(doc-late printShot)의 2D 문맥 가짜 — jsdom은 캔버스 그리기가 없다
  canvasProto.getContext = function (this: HTMLCanvasElement, type: string) {
    return type === '2d' ? { drawImage: () => {} } : null;
  };
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
  writes = vi.spyOn(Storage.prototype, 'setItem');
  fake.seen.calls.length = 0;
  fake.seen.scenes.length = 0;
  fake.seen.lost = false;
  fake.seen.png = 0;
  fake.seen.posts = 0;
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  fake.seen.lost = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreObjectUrls();
  canvasProto.getContext = savedGetContext;
  delete docProps.visibilityState;
  delete docProps.hidden;
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝: 감시·스텁(워커·rAF·matchMedia)·임시 주소·2D 문맥 가짜·보임 상태·오류 듣개를 되돌린다(ci-guard 19번 — 앱 시계는 setupFiles·useSimTimers가 비운다)
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreObjectUrls();
  canvasProto.getContext = savedGetContext;
  delete docProps.visibilityState;
  delete docProps.hidden;
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});

describe('(가)(나) 잃은 동안 하는 일 · 되찾은 뒤 상태', () => {
  it('L2~L9: 잃은 동안 PNG(까닭 알림 하나·바쁨 풀림)·인쇄·새 파일 열기·끌어 놓기·줄 고르기·재생·단면·측정·깎기 켜기·다른 탭 돌아옴이 오류 없이, 되찾음에 뷰어 부름 0·상태 그대로·앞 장면을 다시 넘기지 않음', async () => {
    const app = makeApp();
    const bad: string[] = [];
    expect(await app.openSample()).toBe(true);
    const scene0 = fake.seen.scenes.at(-1);
    lose();
    if (notes().length !== 1 || live().textContent !== LOST) bad.push(`L1 잃음 · 안내 ${notes().length}개·알림 영역 「${live().textContent}」`);

    // L2 PNG — 코어 거절 → 까닭을 말하는 알림 하나(같은 글은 211차 꼴로 하나 — 새로 붙음), 바쁨 깃발 풀림, 임시 주소 0. 두 번째 누름도 같은 알림(막히지 않음)
    for (const n of [1, 2]) {
      const u0 = urls;
      await png(app);
      await tick();
      const errs = toasts().filter((t) => t.includes('그림을 저장하지 못했습니다'));
      const last = toasts().at(-1) ?? '';
      if (errs.length !== 1 || !last.includes('그림을 저장하지 못했습니다') || !last.includes(CORE_NO_GL) || last.includes('다시 준비'))
        bad.push(`L2 PNG ${n}번째 · 그림 실패 알림 ${errs.length}개·마지막 알림 「${last}」(까닭을 말하는 하나여야 — 「다시 준비하는 중」을 되풀이하지 않음)`);
      if (pngBusy(app)) bad.push(`L2 PNG ${n}번째 · 바쁨 깃발이 남음`);
      if (urls !== u0) bad.push(`L2 PNG ${n}번째 · 임시 주소 ${urls - u0}개`);
    }
    if (fake.seen.png !== 2) bad.push(`L2 PNG · 코어 그림 요청 ${fake.seen.png}번(2여야)`);

    // L3 인쇄 — 던짐 0, afterprint에 떠 둔 그림이 걷힘
    window.dispatchEvent(new Event('beforeprint'));
    window.dispatchEvent(new Event('afterprint'));
    const stray = [...document.querySelectorAll('canvas')].filter((c) => c.className !== 'gl' && c.getAttribute('aria-hidden') === 'true').length;
    if (stray) bad.push(`L3 인쇄 · afterprint 뒤 떠 둔 그림 ${stray}개`);

    // L8 새 파일 열기·끌어 놓기 — 코어에 새 장면을 넘김(되찾으면 코어가 그것을 다시 올림)
    const s1 = fake.seen.scenes.length;
    if (!(await app.openBuffer('lost-open.nc', bytes(PROGRAM)))) bad.push('L8 새 파일 열기 · 열지 못함');
    drop([textFile('lost-drop.nc', PROGRAM.replace('X20', 'X30'))]);
    if (!(await until(() => app.state().docName === 'lost-drop.nc' && !app.state().busy))) bad.push(`L8 끌어 놓기 · 문서 ${app.state().docName}·바쁨 ${app.state().busy}`);
    const newScene = fake.seen.scenes.at(-1);
    if (fake.seen.scenes.length < s1 + 2 || newScene === scene0) bad.push(`L8 · 잃은 동안 넘긴 장면 ${fake.seen.scenes.length - s1}번(새 파일 둘)`);

    // L4·L5·L6·L7 줄 고르기·재생·단면·측정·깎기 켜기(코어 상태 — 앱은 넘기기만)
    const api = window.opencadApp!;
    api.selectLine(3);
    api.seek(0.5);
    api.togglePlay();
    api.setSection('z', 0.5);
    app.toggleMeasure(true);
    await tick();
    api.setPanelTab('sim');
    await app.setSim(true);
    if (!app.state().sim?.on || !fake.seen.posts) bad.push(`L7 깎기 켜기 · 켜짐 ${app.state().sim?.on}·워커 보냄 ${fake.seen.posts}`);
    if (app.state().selLine < 0 || !app.state().playing || !app.state().measuring) bad.push(`L4~L6 · 고른 줄 ${app.state().selLine}·재생 ${app.state().playing}·측정 ${app.state().measuring}`);

    // L9 다른 탭에 갔다 돌아옴
    vis(true);
    vis(false);
    await tick();
    // 알림 영역은 잃은 동안 연 문서의 판단 띠 새 줄이 덮을 수 있다(새 알림 — L13) — 보이는 안내만 그대로인지 본다
    if (notes().length !== 1) bad.push(`L1 잃은 동안 · 안내 ${notes().length}개(하나 그대로여야)`);

    // L11 되찾음: 뷰어 부름 0(앞 장면을 다시 넘기지 않음 — 코어가 그때 장면을 다시 올림)·상태 그대로·안내 거둠
    const before = JSON.stringify(app.state());
    const c0 = fake.seen.calls.length;
    const sc0 = fake.seen.scenes.length;
    const w0 = writes.mock.calls.length;
    regain();
    await tick();
    const calls = fake.seen.calls.slice(c0);
    if (calls.length || fake.seen.scenes.length !== sc0) bad.push(`L11 되찾음 · 뷰어 부름 ${calls.join('·')}(0이어야 — 다시 넘길 것 없음)`);
    if (JSON.stringify(app.state()) !== before) bad.push(`L11 되찾음 · 상태가 바뀜\n  앞 ${before}\n  뒤 ${JSON.stringify(app.state())}`);
    if (writes.mock.calls.length !== w0) bad.push(`L11 되찾음 · 저장소 쓰기 ${writes.mock.calls.slice(w0).map((c) => c[0]).join('·')}`);
    if (notes().length || live().textContent !== '') bad.push(`L11 되찾음 · 안내 ${notes().length}개·알림 영역 「${live().textContent}」`);
    if (fake.seen.scenes.at(-1) !== newScene && fake.seen.scenes.length === sc0) bad.push('L8 되찾음 · 코어의 마지막 장면이 새 파일 장면이 아님');

    // 되찾은 뒤 PNG는 그대로 저장
    await png(app);
    await tick();
    if (!toasts().at(-1)?.includes('지금 화면을 PNG로 저장했습니다.') || pngBusy(app)) bad.push(`되찾은 뒤 PNG · 마지막 알림 ${toasts().at(-1)}·바쁨 ${pngBusy(app)}`);
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
    await app.setSim(false);
  });

  it('L10 (나): 문서·고른 줄·재생 자리·측정·깎기·패널·테마를 둔 채 잃고 되찾으면 상태가 잃기 전과 같고 앱은 뷰어에 아무것도 넘기지 않는다(처음으로 돌아가지 않음)', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    const api = window.opencadApp!;
    api.selectLine(4);
    api.seek(0.25);
    app.toggleMeasure(true);
    api.setPanelTab('sim');
    await app.setSim(true);
    await tick();
    const s0 = JSON.stringify(app.state());
    const c0 = fake.seen.calls.length;
    lose();
    regain();
    await tick();
    expect({ calls: fake.seen.calls.slice(c0), same: JSON.stringify(app.state()) === s0 ? true : `${s0}\n→ ${JSON.stringify(app.state())}`, uncaught }).toEqual({ calls: [], same: true, uncaught: [] });
    await app.setSim(false);
  });
});

describe('(다)(라)(마) 알림·쌓임·초점·화면 읽기', () => {
  it('L1·L13 (다): 잃음 두 번(되찾음 없이)은 안내 하나·알림 한 번, 되찾음 두 번·되찾음만은 아무것도 남기지 않음', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    const w = watchLive();
    lose();
    lose();
    const a = { notes: notes().length, writes: w.takes() };
    regain();
    regain();
    const b = { notes: notes().length, writes: w.takes(), text: live().textContent };
    regain();
    const c = { notes: notes().length, writes: w.takes() };
    w.stop();
    expect({ a, b, c, uncaught }).toEqual({ a: { notes: 1, writes: [LOST] }, b: { notes: 0, writes: [''], text: '' }, c: { notes: 0, writes: [] }, uncaught: [] });
  });

  it('L11 (라): 잃고 되찾기 세 번 빠르게 — 잃음마다 알림 한 번·할 일 안내 시계 하나(498차), 뷰어 부름·듣개·rAF·임시 주소·저장소 쓰기 0, 안내가 남지 않음', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    window.opencadApp!.setPanelTab('sim');
    await app.setSim(true);
    await tick();
    const w = watchLive();
    const add = vi.spyOn(EventTarget.prototype, 'addEventListener');
    const timeout = vi.spyOn(globalThis, 'setTimeout');
    const interval = vi.spyOn(globalThis, 'setInterval');
    const c0 = fake.seen.calls.length;
    const w0 = writes.mock.calls.length;
    const f0 = frames;
    const u0 = urls;
    const p0 = fake.seen.posts;
    for (let i = 0; i < 3; i++) {
      lose();
      regain();
    }
    const got = {
      writes: w.takes(),
      calls: fake.seen.calls.slice(c0),
      listeners: add.mock.calls.length,
      timers: timeout.mock.calls.length + interval.mock.calls.length,
      frames: frames - f0,
      urls: urls - u0,
      storage: writes.mock.calls.length - w0,
      posts: fake.seen.posts - p0,
      notes: notes().length,
      live: live().textContent,
    };
    w.stop();
    add.mockRestore();
    timeout.mockRestore();
    interval.mockRestore();
    // 498차: 잃음마다 10초 할 일 안내 시계 하나(SKP 480과 같은 꼴 — 되찾음이 거둠, tests/app/stuck498) — 시계 0 → 3
    expect({ ...got, uncaught }).toEqual({ writes: [LOST, '', LOST, '', LOST, ''], calls: [], listeners: 0, timers: 3, frames: 0, urls: 0, storage: 0, posts: 0, notes: 0, live: '', uncaught: [] });
    await app.setSim(false);
  });

  it('L14·L15 (마): 열린 메뉴·알림·깎기 탭·초점은 잃음·되찾음에 그대로, 안내는 누름·초점을 받지 않고 같은 글이 화면 읽기에 한 번(F1 — 알림 영역이 맡고 보이는 안내는 aria-hidden)', async () => {
    const app = makeApp();
    const bad: string[] = [];
    expect(await app.openSample()).toBe(true);
    window.opencadApp!.setPanelTab('sim');
    await app.setSim(true);
    const settings = document.querySelector<HTMLButtonElement>('.theme-btn')!;
    settings.click();
    const first = document.querySelector<HTMLElement>('.menu[role="menu"]:not([hidden]) [role^="menuitem"]');
    first?.focus();
    toast('문맥 시험 알림', 'info', 60_000);
    const t0 = toasts().length;
    if (!first || document.activeElement !== first || settings.getAttribute('aria-expanded') !== 'true') bad.push(`시험 틀 · 메뉴 ${settings.getAttribute('aria-expanded')}·초점 ${document.activeElement === first}`);
    lose();
    const n = notes()[0];
    if (!n) bad.push('L1 · 안내가 없음');
    else {
      if (n.textContent !== LOST) bad.push(`L1 · 안내 글 「${n.textContent}」`);
      if (n.getAttribute('role') || n.getAttribute('aria-live') || n.tabIndex >= 0) bad.push(`L14 · 안내 role ${n.getAttribute('role')}·aria-live ${n.getAttribute('aria-live')}·tabIndex ${n.tabIndex}`);
    }
    const said = spoken(LOST);
    if (JSON.stringify(said) !== JSON.stringify(['app-live']))
      bad.push(`L15 · 같은 안내 글이 화면 읽기에 ${said.length}번(${said.join('·')}) — 알림 영역 하나여야(보이는 안내는 aria-hidden — 197차 .sim-chip 꼴)`);
    for (const [tag, run] of [
      ['잃음', () => {}],
      ['되찾음', regain],
    ] as const) {
      run();
      if (document.activeElement !== first) bad.push(`L14 ${tag} · 초점이 옮겨짐(${(document.activeElement as HTMLElement | null)?.className})`);
      if (settings.getAttribute('aria-expanded') !== 'true' || !document.querySelector('.menu[role="menu"]:not([hidden])')) bad.push(`L14 ${tag} · 열린 설정 메뉴가 닫힘`);
      if (toasts().length !== t0) bad.push(`L14 ${tag} · 알림 수 ${toasts().length}(${t0})`);
      if (!app.state().sim?.on || app.state().panelTab !== 'sim') bad.push(`L14 ${tag} · 깎기 탭 ${app.state().panelTab}·깎기 ${app.state().sim?.on}`);
    }
    bad.push(...uncaught);
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
    await app.setSim(false);
  });
});

describe('정적 글 — 잃음·되찾음 듣개 한 곳·되찾음에 하는 일', () => {
  it('잃음·되찾음 듣개는 app.ts에 하나씩, 되찾음은 안내 떼기·영역 비우기만(뷰어 부름·시계·듣개·저장소 0), 안내는 aria-hidden·누름 통과, PNG는 거절을 알림으로·바쁨을 finally에서 품', () => {
    const bad: string[] = [];
    const files = [
      ...readdirSync(join(ROOT, 'src/app')).filter((f) => f.endsWith('.ts')).map((f) => `src/app/${f}`),
      ...readdirSync(join(ROOT, 'src/view')).filter((f) => f.endsWith('.ts')).map((f) => `src/view/${f}`),
    ];
    const count = (re: RegExp): string[] => files.flatMap((f) => (read(f).match(re) ?? []).map(() => f));
    const lostAt = count(/\.onContextLost\(/g);
    const restoreAt = count(/\.onContextRestore\(/g);
    if (JSON.stringify(lostAt) !== JSON.stringify(['src/app/app.ts']) || JSON.stringify(restoreAt) !== JSON.stringify(['src/app/app.ts']))
      bad.push(`잃음 듣개 ${lostAt.join('·')}·되찾음 듣개 ${restoreAt.join('·')}(app.ts 하나씩이어야)`);
    const app = read('src/app/app.ts');
    const at = app.indexOf('v.onContextRestore(');
    const body = at < 0 ? '' : app.slice(at, app.indexOf('});', at));
    if (!body) bad.push('app.ts v.onContextRestore( 없음');
    else if (/viewer|\bv\.|setTimeout|setInterval|requestAnimationFrame|addEventListener|storage|applyDoc|toast\(/.test(body.replace(/^v\.onContextRestore\(/, '')))
      bad.push(`되찾음 듣개가 안내 떼기·영역 비우기 밖의 일을 함:\n${body}`);
    const lostAdd = /h\('div', \{ class: 'gl-lost'[^}]*\}/.exec(app)?.[0] ?? '';
    if (!/'aria-hidden': 'true'/.test(lostAdd)) bad.push(`F1 · 안내 h() ${lostAdd || '(없음)'} — aria-hidden 없음(알림 영역과 같은 글이 화면 읽기에 두 번)`);
    const save = app.slice(app.indexOf('async savePng()'), app.indexOf('async savePng()') + 2000);
    if (!/catch \(e\) \{[\s\S]*?toast\([\s\S]*?'error'\)/.test(save) || !/finally \{\s*this\.pngBusy = false;/.test(save)) bad.push('savePng · 거절 알림(catch → toast error)·finally pngBusy 풀기 꼴이 아님');
    const css = read('src/app/styles.css');
    const rule = /\.gl-lost \{([^}]*)\}/.exec(css)?.[1] ?? '';
    if (!/pointer-events: none/.test(rule)) bad.push('styles.css .gl-lost pointer-events: none 없음(누를 칸을 가림)');
    expect(bad, `어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});
