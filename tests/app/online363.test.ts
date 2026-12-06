// @vitest-environment jsdom
/**
 * 363차: 연결이 돌아오면(window 'online') 끊긴 동안 그린 늦은 조각 받기 실패 글(dom.ts failText — 「인터넷 연결이 끊겨 {이름}을(를) 불러오지 못했습니다.
 * 연결되면 다시 시도하십시오.」)과 그 버튼을 지금 연결 상태로 다시 그린다. 전에는 오래 남는 두 자리 — 시작 화면 오류 칸(app.ts renderStartFail)·탭 몸통(panel.ts waitTab) —
 * 이 다른 일로 다시 그릴 때까지 끊긴 때 글로 남았고, 끊긴 채 눌러 본 다시 시도면 214차대로 「새로 고침」이어야 할 버튼도 「다시 시도」였다(다른 앱 SKP 376차 꼴을 NC 코드로 셈).
 * 알림 상자 갈래(8초 뒤 닫힘)·워커 받기 실패 글(workerFault — 끊겨 받지 못한 까닭은 지난 일로 맞음)은 셈 밖.
 * 늦은 조각 받기 실패는 가짜 공장(offline299 꼴), 끊김은 navigator.onLine(파일 끝에 되돌린다).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ctl = vi.hoisted(() => ({
  fail: new Set<string>(),
  error: (): Error => new TypeError('Failed to fetch dynamically imported module: https://x.test/app/assets/chunk-x.js'),
}));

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
  return { FakeViewer };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
// 늦게 받는 조각: 이름이 ctl.fail에 있는 동안 받기 실패(던진 공장은 캐시되지 않아 다시 받기가 공장을 다시 부른다)
vi.mock('../../src/app/sim', async (importOriginal) => {
  if (ctl.fail.has('sim')) throw ctl.error();
  return importOriginal();
});
vi.mock('../../src/view/sample', async (importOriginal) => {
  if (ctl.fail.has('sample')) throw ctl.error();
  return importOriginal();
});

import { NcViewerApp } from '../../src/app/app';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱의 장면 올리기 시계를 시험 끝에 비운다(sim-timers.ts)
useSimTimers();

interface Posted {
  type: string;
  id?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
/** 해석 워커는 받은 요청을 해석해 돌려준다. 깎기 워커는 조용히 둔다 */
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {}
  postMessage(msg: Posted): void {
    if (this.opts.name !== 'opencad-nc-parse') return;
    setTimeout(() => {
      if (this.terminated) return;
      this.onmessage?.({ data: { id: msg.id, type: 'done', result: parseForView(msg.name!, new Uint8Array(msg.bytes!), msg.nc ?? {}, () => {}, []) } });
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}
const PROG = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;

/** 끊긴 때 글(299차)과 연결된 때 글(211차) */
const offText = (name: string): string => `인터넷 연결이 끊겨 ${name}을(를) 불러오지 못했습니다. 연결되면 다시 시도하십시오.`;
const onText = (name: string): string => `${name}을(를) 불러오지 못했습니다.`;

/** 끊김 흉내(navigator.onLine — 브라우저가 확실히 아는 끊김만 거짓) */
const net = { offline: false };
/** 연결이 돌아옴(브라우저가 onLine을 참으로 바꾸고 window에 online을 보낸다) */
const online = (): void => {
  net.offline = false;
  window.dispatchEvent(new Event('online'));
};

/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
const until = (cond: () => boolean, timeout = 3000): Promise<boolean> =>
  vi
    .waitFor(
      () => {
        if (!cond()) throw new Error('아직');
      },
      { timeout, interval: 5 },
    )
    .then(
      () => true,
      () => false,
    );

function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}

beforeAll(async () => {
  // 가짜 공장 뒤 원래 조각을 미리 평가해 둔다(ci-guard 5번), 앱이 기다리지 않고 받는 조각도
  await Promise.all(['../../src/app/sim', '../../src/view/sample'].map((m) => vi.importActual(m)));
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  // 끊김 흉내는 이 문서의 navigator에만(파일 끝에 지워 원래 getter로)
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !net.offline });
});
afterAll(() => {
  net.offline = false;
  delete (navigator as unknown as Record<string, unknown>).onLine;
});

describe('363차 연결이 돌아오면 끊긴 동안 그린 받기 실패 글을 지금 연결 상태로', () => {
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
    vi.stubGlobal('Worker', FakeWorker);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    ctl.fail.clear();
    net.offline = false;
    localStorage.clear();
  });
  afterEach(() => {
    net.offline = false;
    ctl.fail.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('시작 화면 오류 칸(예제 열기): 연결되면 끊긴 때 글이 연결된 때 글로 — 누르지 않았으면 「다시 시도」, 끊긴 채 눌러 본 뒤면 「새로 고침」, 초점은 같은 자리 버튼', async () => {
    const bad: string[] = [];
    ctl.fail.add('sample');
    const app = makeApp();
    const box = document.querySelector<HTMLElement>('.start-error')!;
    const OFF = offText('예제 열기');
    const ON = onText('예제 열기');
    net.offline = true;
    if (await app.openSample()) bad.push('예제 조각 없이 열림');
    if (box.hidden || box.textContent !== `${OFF} 다시 시도`) bad.push(`끊긴 동안 오류 칸 「${box.textContent}」 hidden ${box.hidden}`);
    // (가) 누르지 않은 실패에 연결이 돌아옴 — 글만 연결된 때 꼴(고치기 전: 끊긴 때 글 그대로)
    online();
    if (box.textContent !== `${ON} 다시 시도`) bad.push(`(가) 연결 뒤 오류 칸 「${box.textContent}」 — 「${ON} 다시 시도」여야`);
    // (나) 다시 끊겨 누른 다시 시도가 또 실패(끊긴 동안은 「다시 시도」 그대로 — 299차) — 초점은 그 버튼
    net.offline = true;
    const b1 = box.querySelector<HTMLButtonElement>('button');
    b1?.focus();
    b1?.click();
    if (!(await until(() => !!box.querySelector('button') && box.querySelector('button') !== b1))) bad.push('(나) 다시 시도 뒤 오류 칸을 다시 그리지 않음');
    if (box.textContent !== `${OFF} 다시 시도`) bad.push(`(나) 끊긴 채 누른 다시 시도의 또 실패 「${box.textContent}」`);
    const b2 = box.querySelector<HTMLButtonElement>('button');
    if (document.activeElement !== b2) bad.push('(나) 또 실패 뒤 초점이 새 버튼이 아님');
    // 연결이 돌아오면 214차대로 「새로 고침」(같은 문서에서 받지 못한 모듈은 다시 받기가 곧바로 실패할 수 있다), 초점은 같은 자리 새 버튼
    online();
    if (box.textContent !== `${ON} 새로 고침`) bad.push(`(나) 연결 뒤 오류 칸 「${box.textContent}」 — 「${ON} 새로 고침」이어야`);
    const b3 = box.querySelector<HTMLButtonElement>('button');
    if (!b3 || document.activeElement !== b3) bad.push(`(나) 연결 뒤 초점 ${document.activeElement?.tagName} 「${document.activeElement?.textContent}」 — 오류 칸의 새 버튼이어야`);
    if (box.hidden || box.getAttribute('role') !== 'alert') bad.push(`오류 칸 hidden ${box.hidden} role ${box.getAttribute('role')}`);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('탭 몸통(깎기 탭): 연결되면 끊긴 때 글이 연결된 때 글로 — 같은 버튼이면 다시 읽히지 않고(새 alert 0) 초점 그대로, 실패 글 없는 몸통은 다시 그리지 않음', async () => {
    const bad: string[] = [];
    ctl.fail.add('sim');
    const app = makeApp();
    if (!(await app.openBuffer('part.nc', bytes(PROG)))) bad.push(`문서 열기 실패 ${app.state().error}`);
    const api = window.opencadApp!;
    api.togglePanel(true);
    const body = document.querySelector<HTMLElement>('.panel-body')!;
    let alerts = 0;
    const add = (rs: MutationRecord[]): void => {
      for (const r of rs) for (const n of r.addedNodes) if (n instanceof Element) alerts += Number(n.matches('[role="alert"]')) + n.querySelectorAll('[role="alert"]').length;
    };
    const mo = new MutationObserver(add);
    mo.observe(body, { childList: true, subtree: true });
    const seen = (): number => (add(mo.takeRecords()), alerts);
    const OFF = offText('깎기');
    const ON = onText('깎기');
    const failP = (text: string): HTMLElement | undefined => [...body.querySelectorAll<HTMLElement>('p[data-fail]')].find((p) => p.firstChild?.textContent === text);
    try {
      net.offline = true;
      api.setPanelTab('sim');
      if (!(await until(() => !!failP(OFF)))) bad.push(`끊긴 동안 깎기 탭 글 — 몸통 「${body.textContent}」`);
      if (failP(OFF)?.textContent !== `${OFF} 다시 시도` || seen() !== 1) bad.push(`끊긴 동안 첫 실패 「${failP(OFF)?.textContent}」 alert ${seen()}`);
      failP(OFF)?.querySelector<HTMLButtonElement>('button')?.focus();
      // (가) 누르지 않은 실패에 연결이 돌아옴 — 연결된 때 글, 버튼 「다시 시도」 그대로라 다시 읽히지 않음(220차 열쇠), 초점은 같은 열쇠 버튼(137차)
      online();
      if (failP(OFF)) bad.push('(가) 연결 뒤에도 끊긴 때 글이 남음');
      if (failP(ON)?.textContent !== `${ON} 다시 시도`) bad.push(`(가) 연결 뒤 몸통 「${body.textContent}」 — 「${ON} 다시 시도」여야`);
      if (seen() !== 1 || failP(ON)?.getAttribute('role') !== null) bad.push(`(가) 연결 뒤 새 alert ${seen() - 1} role ${failP(ON)?.getAttribute('role')}(같은 글 열쇠면 다시 읽히지 않아야)`);
      if (document.activeElement !== failP(ON)?.querySelector('button')) bad.push(`(가) 연결 뒤 초점 ${document.activeElement?.tagName} 「${document.activeElement?.textContent}」`);
      // (나) 다시 끊겨 누른 다시 시도가 또 실패 — 연결되면 「새로 고침」(214차)
      net.offline = true;
      const btn = failP(ON)?.querySelector<HTMLButtonElement>('button');
      btn?.click();
      if (!(await until(() => !!failP(OFF) && failP(OFF)?.querySelector('button') !== btn))) bad.push(`(나) 끊긴 채 누른 다시 시도 뒤 몸통 「${body.textContent}」`);
      online();
      if (failP(ON)?.textContent !== `${ON} 새로 고침`) bad.push(`(나) 연결 뒤 몸통 「${body.textContent}」 — 「${ON} 새로 고침」이어야`);
      // (다) 실패 글 없는 몸통(정보 탭)은 연결이 돌아와도 다시 그리지 않는다(같은 마디)
      api.setPanelTab('info');
      const first = body.firstElementChild;
      if (!first || body.querySelector('p[data-fail]')) bad.push(`(다) 정보 탭 몸통 「${body.textContent?.slice(0, 80)}」`);
      net.offline = true;
      online();
      if (body.firstElementChild !== first) bad.push('(다) 실패 글 없는 몸통을 다시 그림');
    } finally {
      mo.disconnect();
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });
});
