// @vitest-environment jsdom
/**
 * 유입 ④-1(공유하면 퍼지는 기능 — 파일 주소로 열기): 포럼·메신저에 붙인 「이 파일 보기」 링크(앱 주소 + ?open=<GitHub 등 공개 파일 주소>)가 앱으로 바로 열린다.
 * 규칙은 site-kit opencad-site-kit/open-url(resolveOpenUrl·openUrlInit·openUrlFinalAllowed·openUrlLink), 앱은 화면·글(format.ts·url-dialog.ts·app.ts·panel-info.ts).
 * P. 순수 함수 — 시작 주소 규칙 연결(GitHub 파일 쪽 → 원본 파일 주소·다른 사이트 표시·거절 까닭 글), 「주소로 열기」 칸 값(앞 https:// 없는 사이트 이름), ?open 지우기
 * A1 다른 사이트 ?open= — 받기 전에 확인 창(제목·사이트 이름 든 본문·주소 전체), 받지 않음, 「열기」면 쿠키·보낸 쪽 주소 없이 CORS로 받고 연다
 * A2 확인 창 「취소」·Esc·바깥 누르기 — 받지 않고 시작 화면 그대로, 주소에서 ?open을 지우고, 다른 칸의 inert가 풀린다
 * A3 다른 사이트 받기 실패(TypeError) — 그 사이트 이름 든 글과 「원래 주소 열기」(새 창, noopener). 다른 사이트에서 http로 넘겨지면 넘겨짐 거절 글
 * A4 시작 화면 「주소로 열기」 — 빈 값·http 다른 사이트는 상자 안 까닭 글(aria-invalid), 「github.com/…」는 확인 창 없이 원본 파일 주소로 받아 연다, 「취소」는 받지 않음
 * A5 「링크 복사」 — 주소로 연 문서(같은 사이트 포함)만 정보 탭에 단추, 누르면 공유 링크를 클립보드에·알림, 쓰지 못하면 그 링크를 오류 알림에. 예제로 연 문서에는 없음
 * 받기는 가짜 fetch(실제 네트워크 없음), 3D 보기 코어·워커는 가짜(openlink290 꼴). 가짜는 시험마다 되돌리고 기다림은 마감 시간 안 조건(ci-guard 13번).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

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

import { openUrlLink } from 'opencad-site-kit/open-url';
import { NcViewerApp } from '../../src/app/app';
import { REDIRECT_REFUSED, addressRefusalText, addressTarget, openRefusalText, parseStartParams, withoutOpenParam } from '../../src/app/format';
import { RecentStore } from '../../src/app/recent';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';

const SAMPLE = new TextEncoder().encode(ncSampleProgram());
const PAGE = 'http://localhost:3000/opencad-nc/';
/** 실제 공개 G코드 파일(LinuxCNC 저장소의 예제)의 GitHub 파일 쪽 주소와 원본 파일 주소 */
const BLOB = 'https://github.com/LinuxCNC/linuxcnc/blob/master/nc_files/arcspiral.ngc';
const RAW = 'https://raw.githubusercontent.com/LinuxCNC/linuxcnc/master/nc_files/arcspiral.ngc';
const CROSS_INIT = { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' };
const SITE_BODY = 'raw.githubusercontent.com에서 파일을 받아 이 브라우저에서 엽니다. 파일은 OpenCAD 서버를 거치지 않지만, 그 사이트에는 이 기기의 인터넷 주소(IP)가 전해집니다.';
const CROSS_FAIL = 'raw.githubusercontent.com에서 파일을 받지 못했습니다. 그 사이트가 다른 사이트의 파일 읽기를 막았거나 인터넷 연결이 끊겼습니다. 파일을 내려받아 직접 여십시오.';

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(openlink290 꼴) ─────────────────────────
const parseScope = {
  onmessage: null as ((ev: { data: unknown }) => void) | null,
  onmessageerror: null as unknown,
  to: null as FakeWorker | null,
  postMessage(msg: unknown): void {
    const w = this.to;
    if (w && !w.terminated) w.onmessage?.({ data: msg });
  },
};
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

// ───────────────────────── 가짜 fetch ─────────────────────────
interface FakeResponse {
  ok: boolean;
  status: number;
  redirected: boolean;
  url: string;
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}
/** 받은 주소·받기 설정(신호 뺌) */
const fetched: { url: string; init: Record<string, unknown> }[] = [];
function respond(o: { url?: string; redirected?: boolean } = {}): FakeResponse {
  return {
    ok: true,
    status: 200,
    redirected: o.redirected ?? false,
    url: o.url ?? '',
    headers: { get: (n: string): string | null => (n.toLowerCase() === 'content-type' ? 'text/plain; charset=utf-8' : null) },
    arrayBuffer: async (): Promise<ArrayBuffer> => SAMPLE.slice().buffer as ArrayBuffer,
  };
}
function serve(answer: (url: string) => FakeResponse | Promise<FakeResponse>): void {
  vi.stubGlobal('fetch', async (u: unknown, init: Record<string, unknown> = {}) => {
    const { signal: _s, ...rest } = init;
    fetched.push({ url: String(u), init: rest });
    return answer(String(u));
  });
}

// ───────────────────────── 앱과 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

function makeApp(href: string): NcViewerApp {
  history.replaceState(null, '', href);
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>('[role="dialog"].ud-box');
const startError = (): string => {
  const el = document.querySelector<HTMLElement>('.start-error');
  return el && !el.hidden ? (el.firstChild?.textContent ?? '') : '';
};
const toasts = (kind: 'info' | 'error'): string[] => [...document.querySelectorAll(`.toast.${kind}`)].map((t) => t.firstChild?.textContent ?? '');
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
const opened = (app: NcViewerApp): boolean => app.state().docName !== null && idle(app);
const button = (root: ParentNode, label: string): HTMLButtonElement | undefined => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label);
/** 앱 뿌리의 다른 자식이 inert인 수(상자가 열린 동안만 0 아님) */
const inertKids = (): number => [...document.getElementById('app')!.children].filter((el) => el.hasAttribute('inert')).length;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/url-dialog');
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
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  serve(() => respond());
  fetched.length = 0;
  uncaught.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('P. 순수 함수 — 시작 주소 규칙 연결·「주소로 열기」 칸 값·?open 지우기', () => {
  it('P1 parseStartParams는 site-kit resolveOpenUrl을 따르고, 받지 않는 까닭마다 글', () => {
    const j = (v: unknown): string => JSON.stringify(v);
    const cases: [string, unknown][] = [
      ['?open=/files/a.nc', { kind: 'url', url: 'http://localhost:3000/files/a.nc', name: 'a.nc', crossOrigin: false, host: 'localhost:3000' }],
      [`?open=${encodeURIComponent(BLOB)}`, { kind: 'url', url: RAW, name: 'arcspiral.ngc', crossOrigin: true, host: 'raw.githubusercontent.com' }],
      [`?open=${encodeURIComponent(`${RAW}#L3`)}`, { kind: 'url', url: RAW, name: 'arcspiral.ngc', crossOrigin: true, host: 'raw.githubusercontent.com' }],
      ['?open=', { kind: 'error', message: '열 파일 주소(?open=)가 비어 있습니다.' }],
      ['?open=http://[', { kind: 'error', message: '열 파일 주소(?open=)가 올바르지 않습니다.' }],
      ['?open=javascript:alert(1)', { kind: 'error', message: '열 파일 주소는 http·https 주소여야 합니다.' }],
      ['?open=http://other.example/a.nc', { kind: 'error', message: '다른 사이트의 파일은 https 주소만 열 수 있습니다.' }],
      ['?open=https://u:p@other.example/a.nc', { kind: 'error', message: '사용자 이름·암호가 든 파일 주소는 열지 않습니다.' }],
    ];
    const bad = cases.flatMap(([q, want]) => (j(parseStartParams(q, PAGE)) === j(want) ? [] : [`${q}: ${j(parseStartParams(q, PAGE))} — 기대 ${j(want)}`]));
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('P2 「주소로 열기」 칸 — 앞 https:// 없는 사이트 이름 + 경로는 https로, 같은 사이트 주소·이름만은 그대로, 빈 값·깨진 주소는 칸 글', () => {
    const t = (v: string): string => {
      const r = addressTarget(v, PAGE);
      return typeof r === 'string' ? `거절 ${r}` : `${r.crossOrigin ? '다른' : '같은'} ${r.url}`;
    };
    expect([
      t(BLOB),
      t('  github.com/LinuxCNC/linuxcnc/blob/master/nc_files/arcspiral.ngc '),
      t('raw.githubusercontent.com/LinuxCNC/linuxcnc/master/nc_files/arcspiral.ngc'),
      t('/files/a.nc'),
      t('part.nc'),
      t(''),
      t('http://other.example/a.nc'),
      t('ftp://other.example/a.nc'),
    ]).toEqual([`다른 ${RAW}`, `다른 ${RAW}`, `다른 ${RAW}`, '같은 http://localhost:3000/files/a.nc', '같은 http://localhost:3000/opencad-nc/part.nc', '거절 empty', '거절 insecure', '거절 scheme']);
    // 칸 글: 빈 값·깨진 주소는 ?open= 없이, 나머지는 시작 주소와 같은 글
    expect([addressRefusalText('empty'), addressRefusalText('invalid'), addressRefusalText('insecure') === openRefusalText('insecure'), addressRefusalText('credentials') === openRefusalText('credentials')]).toEqual([
      '파일 주소를 넣으십시오.',
      '파일 주소가 올바르지 않습니다. https://로 시작하는 주소 전체를 넣으십시오.',
      true,
      true,
    ]);
  });

  it('P3 withoutOpenParam — ?open(대소문자 다른 꼴도)만 지우고 다른 인자·조각·언어 주소는 그대로', () => {
    expect([
      withoutOpenParam(`https://x.test/opencad-nc/en/?open=${encodeURIComponent(RAW)}&sample#v`),
      withoutOpenParam('https://x.test/opencad-nc/?OPEN=a.nc&opener=1'),
      withoutOpenParam('https://x.test/opencad-nc/?open=a.nc'),
    ]).toEqual(['https://x.test/opencad-nc/en/?sample#v', 'https://x.test/opencad-nc/?opener=1', 'https://x.test/opencad-nc/']);
  });
});

describe('A. 실제 앱 — 다른 사이트 파일 확인 창', () => {
  it('A1 다른 사이트 ?open= — 받기 전에 확인 창, 「열기」면 CORS·쿠키 없이·보낸 쪽 주소 없이 받아 연다', async () => {
    const app = makeApp(`/opencad-nc/?open=${encodeURIComponent(BLOB)}`);
    expect(await until(() => !!dialog())).toBe(true);
    const box = dialog()!;
    const title = document.getElementById(box.getAttribute('aria-labelledby')!)?.textContent;
    const desc = document.getElementById(box.getAttribute('aria-describedby')!)?.textContent;
    const seen = [title, desc, box.querySelector('code.ud-url')?.textContent, box.getAttribute('aria-modal'), document.activeElement?.textContent, fetched.length, inertKids() > 0];
    expect(seen).toEqual(['다른 사이트의 파일 열기', SITE_BODY, RAW, 'true', '열기', 0, true]);
    button(box, '열기')!.click();
    expect(await until(() => opened(app))).toBe(true);
    await tick();
    expect([fetched, app.state().docName, dialog(), inertKids(), location.search, uncaught]).toEqual([
      [{ url: RAW, init: CROSS_INIT }],
      'arcspiral.ngc',
      null,
      0,
      `?open=${encodeURIComponent(BLOB)}`,
      [],
    ]);
  });

  it('A2 「취소」·Esc·바깥 누르기 — 받지 않고 시작 화면 그대로, 주소에서 ?open을 지우고 inert가 풀린다', async () => {
    const bad: string[] = [];
    const ways: [string, (box: HTMLElement) => void][] = [
      ['취소', (box) => button(box, '취소')!.click()],
      ['Esc', (box) => box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))],
      [
        '바깥 누르기',
        (box) => {
          const back = box.parentElement!;
          back.dispatchEvent(new Event('pointerdown', { bubbles: true }));
          back.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        },
      ],
    ];
    for (const [label, act] of ways) {
      fetched.length = 0;
      const app = makeApp(`/opencad-nc/?utm_source=x&open=${encodeURIComponent(RAW)}#v`);
      if (!(await until(() => !!dialog()))) {
        bad.push(`${label}: 확인 창이 뜨지 않음`);
        continue;
      }
      // 상자 안 누르기(글을 끌어 고르기 꼴)는 닫지 않는다
      dialog()!.querySelector('p')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      dialog()!.querySelector('p')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      if (!dialog()) bad.push(`${label}: 상자 안 누르기로 닫힘`);
      act(dialog()!);
      await tick();
      await tick();
      const got = [dialog(), fetched.length, app.state().docName, startError(), location.pathname + location.search + location.hash, inertKids(), idle(app)];
      const want = [null, 0, null, '', '/opencad-nc/?utm_source=x#v', 0, true];
      if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${label}: ${JSON.stringify(got)}`);
    }
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });

  it('A3 다른 사이트 받기 실패(TypeError) — 사이트 이름 든 글과 「원래 주소 열기」(새 창), https에서 http로 넘겨지면 넘겨짐 거절 글', async () => {
    const opens: unknown[][] = [];
    vi.stubGlobal('open', (...a: unknown[]) => void opens.push(a));
    serve(() => Promise.reject(new TypeError('Failed to fetch')));
    let app = makeApp(`/opencad-nc/?open=${encodeURIComponent(RAW)}`);
    expect(await until(() => !!dialog())).toBe(true);
    button(dialog()!, '열기')!.click();
    expect(await until(() => startError() !== '' && idle(app))).toBe(true);
    const act = button(document.querySelector('.start-error')!, '원래 주소 열기');
    expect([startError(), app.state().error, !!act]).toEqual([CROSS_FAIL, CROSS_FAIL, true]);
    act!.click();
    expect(opens).toEqual([[RAW, '_blank', 'noopener']]);
    // 문서가 열려 있으면 알림 상자의 동작 단추
    serve(() => respond());
    app = makeApp('/opencad-nc/');
    expect(await app.openSample()).toBe(true);
    serve(() => Promise.reject(new TypeError('Load failed')));
    expect(await app.openUrl(RAW)).toBe(false);
    const toast = [...document.querySelectorAll('.toast.error')].at(-1);
    expect([toast?.firstChild?.textContent, button(toast!, '원래 주소 열기')?.className, app.state().docName]).toEqual([CROSS_FAIL, 'toast-act', NC_SAMPLE_NAME]);
    // 넘겨진 끝 주소: 다른 사이트에서 시작해 http로 — 받지 않음(공용 규칙 openUrlFinalAllowed)
    serve(() => respond({ url: 'http://cdn.example/arcspiral.ngc', redirected: true }));
    app = makeApp('/opencad-nc/');
    expect(await app.openUrl(RAW)).toBe(false);
    expect(startError()).toBe(`arcspiral.ngc: ${REDIRECT_REFUSED}`);
    // https 파일 서버로 넘김(GitHub 릴리스 꼴)은 연다
    serve(() => respond({ url: 'https://objects.example/arcspiral.ngc', redirected: true }));
    expect([await app.openUrl(RAW), app.state().docName, uncaught]).toEqual([true, 'arcspiral.ngc', []]);
  });
});

describe('A. 실제 앱 — 시작 화면 「주소로 열기」', () => {
  it('A4 빈 값·http 다른 사이트는 상자 안 까닭 글, 「github.com/…」는 확인 창 없이 원본 파일 주소로 받아 연다, 「취소」는 받지 않음', async () => {
    const app = makeApp('/opencad-nc/');
    const start = button(document.querySelector('.dz-actions')!, '주소로 열기');
    expect(start?.getAttribute('type')).toBe('button');
    // 「취소」 — 받지 않고 여는 단추로 초점
    start!.focus();
    start!.click();
    expect(await until(() => !!dialog())).toBe(true);
    const input = (): HTMLInputElement => dialog()!.querySelector<HTMLInputElement>('input')!;
    const label = dialog()!.querySelector(`label[for="${input().id}"]`)?.textContent;
    expect([dialog()!.querySelector('h2')?.textContent, label, input().type, document.activeElement === input(), document.getElementById(input().getAttribute('aria-describedby')!)?.textContent]).toEqual([
      '주소로 열기',
      '파일 주소',
      'url',
      true,
      'GitHub 파일 주소도 됩니다.',
    ]);
    button(dialog()!, '취소')!.click();
    await tick();
    expect([dialog(), fetched.length, document.activeElement === start, inertKids()]).toEqual([null, 0, true, 0]);
    // 받지 않는 주소 — 상자는 그대로, 칸 밑 까닭 글(role=alert)·aria-invalid·칸에 초점
    start!.click();
    expect(await until(() => !!dialog())).toBe(true);
    const err = (): HTMLElement => dialog()!.querySelector<HTMLElement>('.ud-error')!;
    const bad: string[] = [];
    for (const [v, want] of [
      ['', '파일 주소를 넣으십시오.'],
      ['http://other.example/a.nc', '다른 사이트의 파일은 https 주소만 열 수 있습니다.'],
    ] as const) {
      input().value = v;
      button(dialog()!, '열기')!.click();
      await tick();
      const got = [!!dialog(), err().hidden, err().textContent, err().getAttribute('role'), input().getAttribute('aria-invalid'), document.activeElement === input(), fetched.length];
      if (JSON.stringify(got) !== JSON.stringify([true, false, want, 'alert', 'true', true, 0])) bad.push(`${v || '(빈 값)'}: ${JSON.stringify(got)}`);
    }
    expect(bad, bad.join('\n')).toEqual([]);
    // 받는 주소(앞 https:// 없이) — 확인 창 없이 원본 파일 주소로 받아 연다(사용자가 직접 넣은 주소)
    input().value = 'github.com/LinuxCNC/linuxcnc/blob/master/nc_files/arcspiral.ngc';
    dialog()!.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(await until(() => opened(app))).toBe(true);
    await tick();
    expect([fetched, app.state().docName, dialog(), document.querySelectorAll('.sc-back').length, uncaught]).toEqual([[{ url: RAW, init: CROSS_INIT }], 'arcspiral.ngc', null, 0, []]);
  });
});

describe('A. 실제 앱 — 링크 복사', () => {
  it('A5 주소로 연 문서만 정보 탭에 「링크 복사」 — 공유 링크를 클립보드에·알림, 쓰지 못하면 그 링크를 오류 알림에', async () => {
    const written: string[] = [];
    let fail = false;
    // jsdom 22의 navigator에는 clipboard가 없다 — 시험 동안만 붙이고 끝에 뗀다
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (t: string) => (fail ? Promise.reject(new DOMException('denied', 'NotAllowedError')) : void written.push(t)) },
    });
    onTestFinished(() => void delete (navigator as { clipboard?: unknown }).clipboard);
    const infoLink = (): HTMLButtonElement | undefined => {
      window.opencadApp!.setPanelTab('info');
      return button(document.querySelector('.panel-body')!, '링크 복사');
    };
    // 같은 사이트 ?open=(예제 파일 꼴)도 주소로 연 문서 — 다른 인자·조각 없이 절대 주소(언어 주소는 그대로 — site-kit 시험)
    let app = makeApp('/opencad-nc/?open=/files/part.nc&utm_source=x#top');
    expect(await until(() => opened(app))).toBe(true);
    const share = 'http://localhost:3000/opencad-nc/?open=http%3A%2F%2Flocalhost%3A3000%2Ffiles%2Fpart.nc';
    expect(openUrlLink(location.href, 'http://localhost:3000/files/part.nc')).toBe(share);
    infoLink()!.click();
    expect(await until(() => toasts('info').includes('링크를 복사했습니다.'))).toBe(true);
    expect(written).toEqual([share]);
    // 쓰지 못함 — 그 링크를 글로(직접 복사)
    fail = true;
    infoLink()!.click();
    expect(await until(() => toasts('error').length > 0)).toBe(true);
    expect(toasts('error')).toEqual([`링크를 복사하지 못했습니다. 이 링크를 직접 복사하십시오: ${share}`]);
    // 다른 사이트 파일(물은 뒤 연 문서)도
    fail = false;
    written.length = 0;
    app = makeApp(`/opencad-nc/?open=${encodeURIComponent(RAW)}`);
    expect(await until(() => !!dialog())).toBe(true);
    button(dialog()!, '열기')!.click();
    expect(await until(() => opened(app))).toBe(true);
    infoLink()!.click();
    expect(await until(() => written.length > 0)).toBe(true);
    expect(written).toEqual([`http://localhost:3000/opencad-nc/?open=${encodeURIComponent(RAW)}`]);
    // 예제로 연 문서(주소 없음)에는 두지 않는다
    app = makeApp('/opencad-nc/');
    expect(await app.openSample()).toBe(true);
    expect([infoLink(), uncaught]).toEqual([undefined, []]);
  });
});
