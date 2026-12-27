// @vitest-environment jsdom
/**
 * 291차: 다른 웹페이지 안에 넣었을 때(iframe 임베드) 견딤 — 넣는 쪽이 sandbox(allow-scripts만 — 출처 null)·allow 없음·제3자 저장소 막힘·아주 작은 틀·
 * 부모 쪽 초점, 부모가 넘기는 파일·이상한 메시지. 경우 번호는 .runtime/r291/progress.md (A) 표와 같다.
 * E1 (가) sandbox 틀: 저장소·IndexedDB·서비스 워커 읽기·워커 만들기가 SecurityError — 잡히지 않은 오류 없이 열려 부모에게 ready(F1), 열기는 알아듣는 한 줄 글(F2),
 *    저장 실패 알림은 한 번(277차), 새 창 부름 0
 * E2 (나) 부모가 넘긴 0바이트·아주 큼(1 GiB 넘음 — F3)·같은 파일 거듭 — 독립 앱의 파일 열기와 같은 글·같은 차례. NC 아닌 파일은 site-kit이 거르고(판단·둠),
 *    (바) 부모가 넘긴 파일도 최근 문서에 든다(판단·둠 — 그 넣은 사이트 아래 칸)
 * E3 (다) 이상한 메시지(부모 아닌 창·모양이 다른 객체·아주 많은 파일·파일 아닌 값) — 앱 부름 0·잡히지 않은 오류 0(거르기는 site-kit 몫), 그 뒤 바른 열기는 그대로
 * E4 (라) 크기 0 틀(숨긴 틀)·아주 작은 틀(200×150)에서 열고 메뉴를 펴고 크기가 바뀌어도 NaN·잡히지 않은 오류 0(겹침은 jsdom 배치가 없어 실기 확인 거리)
 * E5 (마) 부모 쪽에 초점이 있는 동안 부모가 넘긴 파일·?sample을 열어도 틀이 초점을 가져가지 않음(F4) — 틀에 초점이 있거나 넣지 않은 화면이면 그대로 3D 보기로
 * 넣은 틀은 site-kit acceptEmbeddedFiles에 가짜 창(pwa.test 꼴 — 진짜 거르기)을 넘겨 흉내 낸다. 어긴 것은 목록 전체를 메시지로 낸다.
 * 전역 가짜(저장소·서비스 워커·Worker·File·Blob·rAF·matchMedia·ResizeObserver·창 크기·open)는 시험마다 되돌리고 파일 끝에 듣개를 거둔다(파일 끝 시계는 setupFiles — ci-guard 19번).
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmbedOptions, EmbedWindow } from 'opencad-site-kit/embed/app';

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
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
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
  return {
    FakeViewer,
    /** 넣은 화면(iframe)인 척: isFramed와 acceptEmbeddedFiles가 받을 가짜 창 */
    framed: false,
    frame: undefined as EmbedWindow | undefined,
  };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
// 앱이 부르는 꼴 그대로 진짜 acceptEmbeddedFiles(진짜 거르기)에 가짜 창만 넘긴다(frame이 없으면 jsdom 창 — 넣지 않은 화면)
vi.mock('opencad-site-kit/embed/app', async (importOriginal) => {
  const real = await importOriginal<typeof import('opencad-site-kit/embed/app')>();
  return {
    ...real,
    isFramed: () => fake.framed,
    acceptEmbeddedFiles: (open: (files: File[]) => unknown, options?: EmbedOptions) => real.acceptEmbeddedFiles(open, options, fake.frame),
  };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';
import { memoryBackend, type MemoryBackend } from './recent-memory';

const SAMPLE = new TextEncoder().encode(ncSampleProgram());
const bytes = (): ArrayBuffer => SAMPLE.slice().buffer as ArrayBuffer;
const BLOCKED = '이 페이지 안에서는 파일을 열 수 없습니다. 앱을 새 탭에서 직접 여십시오.';
const SAVE_FAIL = '바꾼 값을 이 브라우저에 기억하지 못했습니다. 이 창을 닫으면 사라집니다.';

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(241·243·290차 꼴) ─────────────────────────
const parseScope = {
  onmessage: null as ((ev: { data: unknown }) => void) | null,
  onmessageerror: null as unknown,
  to: null as FakeWorker | null,
  postMessage(msg: unknown): void {
    const w = this.to;
    if (w && !w.terminated) w.onmessage?.({ data: msg });
  },
};
let parses = 0;
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {}
  postMessage(msg: unknown): void {
    if (this.opts.name !== 'opencad-nc-parse') return;
    parses++;
    setTimeout(() => {
      if (this.terminated) return;
      parseScope.to = this;
      try {
        parseScope.onmessage!({ data: msg });
      } catch (e) {
        this.onerror?.(new ErrorEvent('error', { message: `Uncaught ${(e as Error).name}: ${(e as Error).message}`, cancelable: true }));
      } finally {
        parseScope.to = null;
      }
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}
/** 출처 null 틀(sandbox에 allow-same-origin 없음)의 Chrome: http 주소의 워커를 만들지 못한다 */
class DeniedWorker {
  constructor(url: unknown) {
    throw new DOMException(`Failed to construct 'Worker': Script at '${String(url)}' cannot be accessed from origin 'null'.`, 'SecurityError');
  }
}

// ───────────────────────── 막힌 틀(sandbox — allow-scripts만) ─────────────────────────
const START = {
  localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
  indexedDB: Object.getOwnPropertyDescriptor(globalThis, 'indexedDB'),
};
const denied = (what: string): DOMException => new DOMException(what, 'SecurityError');
/** 저장소·IndexedDB 이름에 닿으면 SecurityError, navigator.serviceWorker를 읽으면 SecurityError(Chrome 글), 워커를 만들면 SecurityError */
function sandbox(): void {
  for (const name of ['localStorage', 'indexedDB'] as const)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get: () => {
        throw denied('The operation is insecure.');
      },
    });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    get: () => {
      throw denied("Failed to read the 'serviceWorker' property from 'Navigator': Service worker is disabled because the context is sandboxed and lacks the 'allow-same-origin' flag.");
    },
  });
  vi.stubGlobal('Worker', DeniedWorker);
}
function unsandbox(): void {
  for (const name of ['localStorage', 'indexedDB'] as const) {
    const d = START[name];
    if (d) Object.defineProperty(globalThis, name, d);
    else delete (globalThis as unknown as Record<string, unknown>)[name];
  }
  delete (navigator as unknown as Record<string, unknown>).serviceWorker;
}

// ───────────────────────── 넣은 틀의 부모 흉내 ─────────────────────────
const uncaught: string[] = [];
interface Posted {
  message: Record<string, unknown>;
  origin: string;
}
/** iframe 안의 앱 창 흉내: 부모에게 보낸 글을 모으고, 부모(또는 다른 창)가 보낸 글을 넣는다 */
function frame() {
  const posted: Posted[] = [];
  const parent = { postMessage: (message: unknown, origin: string) => void posted.push({ message: message as Record<string, unknown>, origin }) };
  const listeners: ((event: MessageEvent) => void)[] = [];
  const w: EmbedWindow = {
    self: {},
    top: {},
    parent,
    addEventListener: (_type, listener) => void listeners.push(listener),
    document: { documentElement: { setAttribute: () => {} } },
  };
  const send = (data: unknown, source: unknown = parent): void => {
    for (const l of listeners)
      try {
        l({ data, source, origin: 'https://host.example' } as unknown as MessageEvent);
      } catch (e) {
        uncaught.push(`message listener: ${(e as Error).message}`);
      }
  };
  /** 부모가 받은 글 한 줄씩(「type code id」) */
  const replies = (): string[] => posted.map(({ message: m }) => [m.type, m.code, m.id].filter((x) => x != null).join(' '));
  return { w, send, replies };
}
const open = (id: string, files: unknown): object => ({ type: 'opencad:open', protocol: 1, id, files });

function makeApp(o: { framed: boolean; href?: string; recent?: MemoryBackend | null }): { app: NcViewerApp; f: ReturnType<typeof frame> } {
  const f = frame();
  fake.framed = o.framed;
  fake.frame = o.framed ? f.w : undefined;
  history.replaceState(null, '', o.href ?? '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  // recent null = 앱 기본(IndexedDB 바탕 — 막힌 틀이면 게터가 던져 바탕 없음)
  const app = o.recent === null ? new NcViewerApp(root) : new NcViewerApp(root, { recent: new RecentStore(o.recent ?? memoryBackend()) });
  return { app, f };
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
const startError = (): string => {
  const el = document.querySelector<HTMLElement>('.start-error');
  return el && !el.hidden ? (el.textContent ?? '') : '';
};
const toasts = (kind: 'info' | 'error'): string[] => [...document.querySelectorAll(`.toast.${kind}`)].map((t) => t.firstChild?.textContent ?? '');
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
/** 앱이 보인 것 한 줄: 연 문서·시작 화면 오류 칸·오류 알림, 아무것도 없으면 「조용함」 */
function shown(app: NcViewerApp): string {
  const s = app.state();
  if (s.docName !== null && !s.busy) return `doc ${s.docName}`;
  if (startError()) return `error ${startError()}`;
  if (toasts('error').length) return `toast ${toasts('error').join(' | ')}`;
  return '조용함';
}

// ───────────────────────── 창 크기·크기 감시 ─────────────────────────
const SIZE0 = { innerWidth: window.innerWidth, innerHeight: window.innerHeight };
function size(w: number, h: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
}
const observers: (() => void)[] = [];
class FakeResizeObserver {
  constructor(cb: () => void) {
    observers.push(cb);
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
/** 틀 크기가 바뀜: 크기 감시 알림 모두와 창 resize */
function resized(): void {
  for (const cb of observers) cb();
  window.dispatchEvent(new Event('resize'));
}
/** NaN·Infinity가 든 자리(글·style·aria-value*) */
function oddSpots(): string[] {
  const out: string[] = [];
  if (/NaN/.test(document.body.textContent ?? '')) out.push('글에 NaN');
  for (const el of document.querySelectorAll('*'))
    for (const a of el.attributes)
      if ((a.name === 'style' || a.name.startsWith('aria-value')) && /NaN|Infinity/.test(a.value)) out.push(`${el.tagName.toLowerCase()}.${el.className} ${a.name}="${a.value}"`);
  return out;
}

const opened: unknown[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/view/sample');
  vi.stubGlobal('self', parseScope);
  await import('../../src/worker/parse.worker');
  vi.unstubAllGlobals();
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  // jsdom의 Blob·File에는 arrayBuffer가 없다 — 브라우저처럼 읽히는 Node 것으로(site-kit도 이것으로 File을 만든다 — pwa.test 꼴)
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  // 새 창(allow-popups 없음 — null): 앱이 부르면 셈
  vi.stubGlobal('open', (...a: unknown[]): null => {
    opened.push(a);
    return null;
  });
  observers.length = 0;
  opened.length = 0;
  uncaught.length = 0;
  parses = 0;
});
afterEach(() => {
  unsandbox();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  size(SIZE0.innerWidth, SIZE0.innerHeight);
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  fake.framed = false;
  fake.frame = undefined;
});

describe('291차 다른 웹페이지 안에 넣었을 때(iframe 임베드)', () => {
  it('E1 (가) sandbox 틀(allow-scripts만): 저장소·서비스 워커·워커가 막혀도 잡히지 않은 오류 없이 열려 부모에게 ready(F1), 열기는 알아듣는 한 줄(F2), 저장 실패 알림 한 번', async () => {
    sandbox();
    const { app, f } = makeApp({ framed: true, recent: null });
    await tick();
    const bad: string[] = [];
    if (JSON.stringify(f.replies()) !== '["opencad:ready"]') bad.push(`처음 부모에게 보낸 글: ${JSON.stringify(f.replies())} — 기대 ["opencad:ready"]`);
    // 부모가 넘긴 파일 — 워커를 만들 수 없으니 열지 못함을 알아듣는 글로, 부모에게는 끝남(done — 실패는 앱 화면이 알린다)
    f.send(open('j1', [{ name: 'part.nc', data: new NodeBlob([SAMPLE]) }]));
    expect(await until(() => f.replies().length > 1 && idle(app))).toBe(true);
    if (shown(app) !== `error part.nc: ${BLOCKED}`) bad.push(`부모가 넘긴 파일: ${shown(app)}`);
    if (f.replies()[1] !== 'opencad:done j1') bad.push(`부모가 받은 답: ${f.replies()[1]}`);
    // 틀 안의 예제 열기도 같은 글
    await app.openSample();
    if (shown(app) !== `error ${NC_SAMPLE_NAME}: ${BLOCKED}`) bad.push(`예제 열기: ${shown(app)}`);
    // 설정을 두 번 바꿈(저장 막힘) — 277차 알림은 한 번
    app.setSettings({ ...app.settings, dogleg: true });
    app.setSettings({ ...app.settings, dogleg: false });
    const told = toasts('error').filter((t) => t === SAVE_FAIL).length;
    if (told !== 1) bad.push(`저장 실패 알림 ${told}번 — 기대 1`);
    if (opened.length) bad.push(`새 창 부름 ${opened.length}번`);
    if (/NaN|Failed to|origin 'null'|SecurityError|sandboxed/.test(document.body.textContent ?? '')) bad.push(`영어 원문·NaN이 화면에: ${document.body.textContent}`);
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });

  it('E2 (나) 부모가 넘긴 0바이트·아주 큼(F3)·같은 파일 거듭 — 독립 앱의 파일 열기와 같은 글·같은 차례, NC 아닌 파일은 site-kit이 거름(판단), 부모가 넘긴 파일도 최근 문서에(바 — 판단)', async () => {
    const bad: string[] = [];
    const recent = memoryBackend();
    const { app, f } = makeApp({ framed: true, recent });
    const answered = (id: string): boolean => f.replies().some((r) => r.endsWith(` ${id}`));
    // 0바이트
    f.send(open('z', [{ name: 'empty.nc', data: new ArrayBuffer(0) }]));
    expect(await until(() => answered('z') && idle(app))).toBe(true);
    if (shown(app) !== 'error empty.nc: 빈 파일입니다.') bad.push(`0바이트: ${shown(app)}`);
    if (!f.replies().includes('opencad:done z')) bad.push(`0바이트 답: ${JSON.stringify(f.replies())}`);
    // 아주 큼: 합 2 GiB(크기 꼬리표 — site-kit은 size로 잰다; 내용은 시험 가짜라 짧다). 크기로 거절하지 않고 독립 앱처럼 연다(2026-11-02)
    f.send(open('h', [{ name: 'huge.nc', data: { [Symbol.toStringTag]: 'Blob', size: 2 * 1024 ** 3 } }]));
    expect(await until(() => answered('h') && idle(app))).toBe(true);
    const h = f.replies().find((r) => r.endsWith(' h'));
    if (h !== 'opencad:done h') bad.push(`아주 큼: 부모가 받은 답 ${h} — 기대 opencad:done h`);
    if (!shown(app).includes('huge.nc')) bad.push(`아주 큼: 앱 화면 「${shown(app)}」 — 그 파일을 열거나 까닭을 보여야 함`);
    // 같은 파일 거듭(빠르게 셋) — 마지막 것만 열림, 답 셋, 오류 알림 0
    for (const id of ['s1', 's2', 's3']) f.send(open(id, [{ name: 'part.nc', data: bytes() }]));
    expect(await until(() => ['s1', 's2', 's3'].every(answered) && idle(app))).toBe(true);
    if (shown(app) !== 'doc part.nc') bad.push(`같은 파일 셋: ${shown(app)}`);
    if (!['s1', 's2', 's3'].every((id) => f.replies().includes(`opencad:done ${id}`))) bad.push(`같은 파일 셋 답: ${JSON.stringify(f.replies())}`);
    if (toasts('error').length) bad.push(`같은 파일 셋 오류 알림: ${toasts('error').join(' | ')}`);
    // NC 아닌 파일만 — site-kit이 거르고 부모에게 unsupported, 틀의 연 문서는 그대로(판단·둠 — progress 11번)
    f.send(open('p', [{ name: 'photo.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).buffer }]));
    await tick();
    if (!f.replies().includes('opencad:error unsupported p')) bad.push(`NC 아닌 파일 답: ${JSON.stringify(f.replies())}`);
    if (shown(app) !== 'doc part.nc') bad.push(`NC 아닌 파일 뒤: ${shown(app)}`);
    // 638차: 확장자 없는 이름은 앱이 내용으로 가린다. NC면 열고 done, 아니면(글 · 이진) 부모에게 unsupported로 답하고(site-kit 44 — 전에는 까닭을 버리고 open-failed) 까닭을 보이며 연 문서는 그대로 둔다
    const text = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;
    f.send(open('n', [{ name: 'O1000', data: bytes() }]));
    expect(await until(() => answered('n') && idle(app))).toBe(true);
    if (!f.replies().includes('opencad:done n') || shown(app) !== 'doc O1000') bad.push(`확장자 없는 NC: ${shown(app)} ${JSON.stringify(f.replies())}`);
    f.send(open('t', [{ name: 'README', data: text('Tool list and notes for the operator\n') }]));
    expect(await until(() => answered('t') && idle(app))).toBe(true);
    f.send(open('b', [{ name: 'photo', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).buffer }]));
    expect(await until(() => answered('b') && idle(app))).toBe(true);
    if (!['t', 'b'].every((id) => f.replies().includes(`opencad:error unsupported ${id}`)) || shown(app) !== 'doc O1000') bad.push(`확장자 없는 다른 파일: ${shown(app)} ${JSON.stringify(f.replies())}`);
    if (!toasts('error').some((t) => t.includes('README')) || !toasts('error').some((t) => t.includes('photo'))) bad.push(`까닭 알림: ${toasts('error').join(' | ')}`);
    // (바) 판단 고정: 부모가 넘긴 파일도 최근 문서에 한 줄(같은 파일 셋도 한 줄) — 지우는 길 0(progress 23번)
    expect(await until(() => [...recent.entries.values()].some((v) => v.entry.name === 'part.nc'))).toBe(true);
    const rows = [...recent.entries.values()].filter((v) => v.entry.name === 'part.nc').length;
    if (rows !== 1) bad.push(`최근 문서 part.nc ${rows}줄 — 기대 1`);
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });

  it('E3 (다) 이상한 메시지 — 앱 부름 0·잡히지 않은 오류 0, 모양이 틀린 열기는 부모에게 bad-request(site-kit 몫), 그 뒤 바른 열기는 그대로', async () => {
    const { app, f } = makeApp({ framed: true });
    const many = Array.from({ length: 33 }, (_, i) => ({ name: `p${i}.nc`, data: bytes() }));
    const cases: [unknown, unknown?][] = [
      [null],
      ['opencad:open'],
      [42],
      [{ type: 1 }],
      [{ type: 'other:open', protocol: 1, id: 'x', files: [{ name: 'a.nc', data: bytes() }] }],
      [{ type: 'opencad:open', id: 'b1', files: [{ name: 'a.nc', data: bytes() }] }],
      [{ type: 'opencad:open', protocol: 2, id: 'b2', files: [{ name: 'a.nc', data: bytes() }] }],
      [{ type: 'opencad:open', protocol: 1, files: [{ name: 'a.nc', data: bytes() }] }],
      [open('b3', 'a.nc')],
      [open('b4', [])],
      [open('b5', [{ name: 'a.nc', data: 'G0 X1' }])],
      [open('b6', [{ name: 'a.nc', data: null }])],
      [open('b7', [{ data: bytes() }])],
      [open('b8', [{ name: '../a.nc', data: bytes() }])],
      [open('b9', [{ name: `${'a'.repeat(300)}.nc`, data: bytes() }])],
      [open('b10', many)],
      [{ type: 'opencad:close', protocol: 1, id: 'b11' }],
      // 부모가 아닌 창(다른 틀·열린 창)이 보낸 바른 꼴
      [open('b12', [{ name: 'a.nc', data: bytes() }]), {}],
    ];
    for (const [data, source] of cases) f.send(data, source ?? undefined);
    await tick();
    const bad: string[] = [];
    const want = ['opencad:ready', ...['b1', 'b2', '', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9', 'b10'].map((id) => `opencad:error bad-request${id ? ` ${id}` : ''}`)];
    if (JSON.stringify(f.replies()) !== JSON.stringify(want)) bad.push(`부모가 받은 답: ${JSON.stringify(f.replies())}`);
    if (parses || app.state().docName !== null || startError() || toasts('error').length) bad.push(`앱이 움직임: 해석 ${parses} · 문서 ${app.state().docName} · 오류 「${startError()}」 · 알림 ${toasts('error').length}`);
    // 그 뒤 바른 열기는 그대로
    f.send(open('ok', [{ name: 'part.nc', data: bytes() }]));
    expect(await until(() => f.replies().includes('opencad:done ok') && idle(app))).toBe(true);
    if (shown(app) !== 'doc part.nc') bad.push(`바른 열기: ${shown(app)}`);
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });

  it('E4 (라) 크기 0 틀(숨긴 틀)·아주 작은 틀(200×150)에서 열고 메뉴를 펴고 크기가 바뀌어도 NaN·잡히지 않은 오류 0', async () => {
    const bad: string[] = [];
    for (const [w, h, w2, h2] of [
      [0, 0, 200, 150],
      [200, 150, 0, 0],
    ] as const) {
      size(w, h);
      const { app, f } = makeApp({ framed: true });
      resized();
      f.send(open(`t${w}`, [{ name: 'part.nc', data: bytes() }]));
      expect(await until(() => app.state().docName === 'part.nc' && idle(app))).toBe(true);
      // 설정 메뉴를 편다(펼침 상자 자리 셈 — 화면 크기로)
      document.querySelector<HTMLElement>('.theme-btn')?.click();
      resized();
      // 숨긴 틀이 커짐 · 보이던 틀이 0으로
      size(w2, h2);
      resized();
      await tick();
      if (shown(app) !== 'doc part.nc') bad.push(`${w}×${h}: ${shown(app)}`);
      for (const s of oddSpots()) bad.push(`${w}×${h} → ${w2}×${h2}: ${s}`);
    }
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });

  it('E5 (마) 부모 쪽에 초점이 있는 동안 부모가 넘긴 파일·?sample을 열어도 틀이 초점을 가져가지 않는다(F4) — 틀에 초점이 있거나 넣지 않은 화면이면 그대로 3D 보기로', async () => {
    const bad: string[] = [];
    const moves: string[] = [];
    const onFocus = (e: FocusEvent): void => void moves.push((e.target as Element).className || (e.target as Element).tagName);
    document.addEventListener('focusin', onFocus);
    try {
      const away = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
      // a. 부모에 초점(틀 문서는 초점 없음) — 부모가 넘긴 파일
      {
        const { app, f } = makeApp({ framed: true });
        moves.length = 0;
        f.send(open('a', [{ name: 'part.nc', data: bytes() }]));
        expect(await until(() => app.state().docName === 'part.nc' && idle(app))).toBe(true);
        if (app.state().docName !== 'part.nc') bad.push(`a. 열리지 않음: ${shown(app)}`);
        if (moves.length) bad.push(`a. 부모 초점 · 넘긴 파일: 초점 옮김 ${moves.join(' → ')}`);
      }
      // b. 틀 안 열기 칸을 눌러 둔 뒤 부모로 초점이 감(틀 문서의 activeElement는 열기 칸 그대로) — 부모가 넘긴 파일
      {
        const { app, f } = makeApp({ framed: true });
        document.querySelector<HTMLElement>('.dropzone')!.focus();
        moves.length = 0;
        f.send(open('b', [{ name: 'part.nc', data: bytes() }]));
        expect(await until(() => app.state().docName === 'part.nc' && idle(app))).toBe(true);
        if (moves.length) bad.push(`b. 틀에서 부모로 간 뒤 넘긴 파일: 초점 옮김 ${moves.join(' → ')}`);
      }
      // c. ?sample로 넣은 틀(<opencad-viewer sample>) — 쪽을 열 때 부모에 초점
      {
        moves.length = 0;
        const { app } = makeApp({ framed: true, href: '/opencad-nc/?sample' });
        expect(await until(() => app.state().docName === NC_SAMPLE_NAME && idle(app))).toBe(true);
        if (app.state().docName !== NC_SAMPLE_NAME) bad.push(`c. 예제가 열리지 않음: ${shown(app)}`);
        if (moves.length) bad.push(`c. ?sample 넣은 틀: 초점 옮김 ${moves.join(' → ')}`);
      }
      // d. 틀에 초점(사용자가 틀 안에 있음) — 그대로 3D 보기로
      away.mockReturnValue(true);
      {
        const { app, f } = makeApp({ framed: true });
        f.send(open('d', [{ name: 'part.nc', data: bytes() }]));
        expect(await until(() => app.state().docName === 'part.nc' && idle(app))).toBe(true);
        if (document.activeElement !== app.viewer?.canvas) bad.push(`d. 틀에 초점: 3D 보기로 가지 않음(${document.activeElement?.className})`);
      }
      // e. 넣지 않은 화면 — 창 초점과 상관없이 그대로 3D 보기로(독립 앱은 바뀜 0)
      away.mockReturnValue(false);
      {
        const { app } = makeApp({ framed: false });
        await app.openFile(new NodeFile([SAMPLE], 'part.nc') as unknown as File);
        if (document.activeElement !== app.viewer?.canvas) bad.push(`e. 넣지 않은 화면: 3D 보기로 가지 않음(${document.activeElement?.className})`);
      }
    } finally {
      document.removeEventListener('focusin', onFocus);
    }
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });
});
