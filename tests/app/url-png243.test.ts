// @vitest-environment jsdom
/**
 * 243차: 주소로 받는 값·그림 저장 실패 견딤 — 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로, 241·242차 꼴)을 그 주소로 세우거나
 * 그림 저장을 눌러 본다. 감사 표는 .runtime/r243/progress.md와 같은 번호(A·B).
 * A. 시작 물음(?open=·?sample)·한 번 쓰는 물음(?recent=·?share=·?share-error=)·주소 끝 파일 이름·물음 열쇠가 깨졌거나 이상하거나 남이 만든 것이어도
 *   (가) 잡히지 않은 예외·약속 거부 없고 (나) ?open=이 받을 수 없는 주소면(javascript:·data:·file:·빈 값·다른 출처·받기 거절·404) 이미 있는 받기 실패 글이고 덮개가 남지 않으며
 *   (다) 남이 만든 글이 HTML로 풀리지 않고(파일 이름 `<img src=x onerror=alert(1)>`) (라) 아주 긴 주소(1 MiB — 한 번, 메모리에서)·아주 많은 인자에도 멈추지 않고
 *   (마) 한 번 쓰는 인자는 쓴 뒤 주소에서 지우고 다른 인자는 쓴 그대로 둔다. 지시문의 `?url=`은 코드에 없다(열 주소는 `?open=`) — 읽지 않음을 함께 본다.
 * B. 그림 저장(savePng)이 실패해도 — 코어 toBlob이 null로 풂(실제 코어는 주지 않는 값)·거절(문맥 잃음)·동기로 던짐(2D 문맥 null 꼴), createObjectURL이 던짐 —
 *   (가) 잡히지 않은 거부 없이 (나) 이미 있는 실패 글로 알리고(성공 알림 없음) (다) 바쁨·누른 버튼 막음이 남지 않아 다시 누를 수 있으며 (라) trackExport는 성공했을 때만
 *   (마) 임시 주소는 실패 길에서도 남지 않는다(실패 길은 만들기 전에 끝남, 성공 길은 4초 뒤 거둠 — 가짜 시계).
 * 저부하: 실제 네트워크 받기 없음(fetch는 가짜), 큰 캔버스를 만들지 않음(toBlob은 가짜), 1 MiB 물음은 한 번만.
 * 가짜(fetch·주소·toBlob·createObjectURL·revokeObjectURL·a.click)는 시험마다 처음 꼴로 돌린다. R243_TABLE=1이면 끝에 관찰 표를 찍는다.
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  /** 그림 저장 가짜: ok = PNG, null = null로 풂, reject = 거절(코어의 문맥 잃음 글), throw = 동기로 던짐(코어가 2D 문맥을 얻지 못한 꼴 — drawImage TypeError) */
  const png = { mode: 'ok' as 'ok' | 'null' | 'reject' | 'throw', calls: 0 };
  /** 앱이 부른 trackExport 형식들 */
  const exports: string[] = [];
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
    toBlob(_type?: unknown): Promise<Blob | null> {
      png.calls++;
      if (png.mode === 'throw') throw new TypeError("Cannot read properties of null (reading 'drawImage')");
      if (png.mode === 'reject') return Promise.reject(new Error('3D 보기 문맥이 없어 그림을 만들 수 없습니다'));
      if (png.mode === 'null') return Promise.resolve(null);
      return Promise.resolve(new Blob(['png'], { type: 'image/png' }));
    }
  }
  return { FakeViewer, png, exports };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
vi.mock('opencad-site-kit/analytics', async (importOriginal) => {
  const m = await importOriginal<typeof import('opencad-site-kit/analytics')>();
  return {
    ...m,
    trackExport: (f: Parameters<typeof m.trackExport>[0]): void => {
      fake.exports.push(String(f));
      m.trackExport(f);
    },
  };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';
import { memoryBackend, type MemoryBackend } from './recent-memory';

const SAMPLE = new TextEncoder().encode(ncSampleProgram());
const HTML_NAME = '<img src=x onerror=alert(1)>.nc';
/** format.ts parseStartParams의 글(?open=) */
const OPEN = {
  empty: '열 파일 주소(?open=)가 비어 있습니다.',
  bad: '열 파일 주소(?open=)가 올바르지 않습니다.',
  http: '열 파일 주소는 http·https 주소여야 합니다.',
  // 유입 ④-1: 다른 사이트 파일은 https만(묻고 연다)·사용자 이름·암호가 든 주소는 받지 않는다(site-kit resolveOpenUrl — 290차 「다른 사이트의 파일은 열지 않습니다」를 대신함)
  insecure: '다른 사이트의 파일은 https 주소만 열 수 있습니다.',
  credentials: '사용자 이름·암호가 든 파일 주소는 열지 않습니다.',
};
const SHARE_MISSING = '공유한 파일을 이 브라우저에서 찾지 못했습니다. 열기로 직접 여십시오.';
const SAVED = '지금 화면을 PNG로 저장했습니다.';
const SAVE_FAIL = '그림을 저장하지 못했습니다: ';

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(241·242차 꼴) ─────────────────────────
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

// ───────────────────────── 가짜 fetch·임시 주소·내려받기 ─────────────────────────
type FetchMode = 'ok' | '404' | 'cors' | 'html';
const fetched: string[] = [];
/** ok = 예제 글(text/plain), 404, cors = 다른 출처로 넘겨져 거절된 꼴(TypeError Failed to fetch), html = 없는 주소에 시작 페이지를 돌려주는 서버 */
function stubFetch(mode: FetchMode): void {
  vi.stubGlobal('fetch', async (u: unknown) => {
    fetched.push(String(u));
    if (mode === 'cors') throw new TypeError('Failed to fetch');
    return {
      ok: mode !== '404',
      status: mode === '404' ? 404 : 200,
      headers: { get: (): string => (mode === 'html' ? 'text/html; charset=utf-8' : 'text/plain') },
      arrayBuffer: async (): Promise<ArrayBuffer> => SAMPLE.slice().buffer as ArrayBuffer,
    };
  });
}
const URL_START = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
};
/** 임시 주소 가짜: 브라우저처럼 Blob이 아니면 TypeError, throws = 만들기가 던짐(메모리 꼴) */
const urls = { throws: false, made: [] as string[], revoked: [] as string[] };
function stubObjectUrls(): void {
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: (b: unknown): string => {
      if (!(b instanceof Blob)) throw new TypeError("Failed to execute 'createObjectURL' on 'URL': Overload resolution failed.");
      if (urls.throws) throw new Error('가짜: 임시 주소를 만들지 못함(메모리)');
      const u = `blob:${location.origin}/${urls.made.length + 1}`;
      urls.made.push(u);
      return u;
    },
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (u: string): void => void urls.revoked.push(u) });
}
function restoreObjectUrls(): void {
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = URL_START[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
}
/** 내려받기 누름(a.click — jsdom은 이동을 하지 않으니 적기만) */
const clicks: { href: string; download: string }[] = [];

// ───────────────────────── 앱과 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
const rows: string[] = [];

function makeApp(href: string, recent: MemoryBackend = memoryBackend()): NcViewerApp {
  history.replaceState(null, '', href);
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(recent) });
}
async function settle<T>(p: Promise<T>): Promise<T | '거부'> {
  try {
    return await p;
  } catch (e) {
    uncaught.push(`rejection: ${String((e as Error)?.message ?? e)}`);
    return '거부';
  }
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
/** 처리 안 된 약속 거부는 다음 시계 차례에 알려진다(한 번 — 알림 차례) */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const startError = (): string => {
  const el = document.querySelector<HTMLElement>('.start-error');
  return el && !el.hidden ? (el.textContent ?? '') : '';
};
const toasts = (kind: 'info' | 'error'): string[] => [...document.querySelectorAll(`.toast.${kind}`)].map((t) => t.firstChild?.textContent ?? '');
/** 덮개·바쁨이 남지 않음 */
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
/** 남이 만든 글이 HTML로 풀리지 않음(앱은 img를 만들지 않는다 — 그림은 인라인 SVG) */
const noMarkup = (): boolean => document.querySelectorAll('img, [onerror]').length === 0;
const pngButton = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('button[aria-label="PNG 저장"]')!;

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
  if (process.env.R243_TABLE) console.info(`243차 관찰 표\n${rows.join('\n')}`);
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
  stubFetch('404');
  stubObjectUrls();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement): void {
    clicks.push({ href: this.href, download: this.download });
  });
  fetched.length = 0;
  clicks.length = 0;
  urls.made.length = 0;
  urls.revoked.length = 0;
  urls.throws = false;
  fake.png.mode = 'ok';
  fake.png.calls = 0;
  fake.exports.length = 0;
  uncaught.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreObjectUrls();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('A. ?open= — 받을 수 없는 주소는 받기 전에 거르거나 이미 있는 받기 실패 글로(나), 덮개가 남지 않는다', () => {
  // [주소 물음, 보일 글] — 받기 전에 거르는 것(fetch 0)
  const refused: [string, string][] = [
    ['?open=javascript:alert(1)', OPEN.http],
    ['?open=data:text/plain,G0X1', OPEN.http],
    ['?open=file:///tmp/part.nc', OPEN.http],
    ['?open=java%09script:alert(1)', OPEN.http],
    ['?open=blob:http://localhost:3000/x', OPEN.http],
    ['?open=', OPEN.empty],
    ['?open=%20%20', OPEN.empty],
    ['?open=http://[', OPEN.bad],
    // 다른 사이트 https 파일(?open=https://other.example/…)은 묻는다 — tests/app/openurl-share.test.ts
    ['?open=//other.example/part.nc', OPEN.insecure],
    ['?open=http://other.example/part.nc', OPEN.insecure],
    ['?open=http://localhost:3000@other.example/part.nc', OPEN.credentials],
    ['?open=https://user:pw@other.example/part.nc', OPEN.credentials],
  ];
  it('A1 javascript:·data:·file:·blob:·빈 값·깨진 주소·다른 사이트 http·사용자 이름 든 주소 — 받지 않고 그 까닭 글, 덮개 없음, 그 뒤 예제가 열린다', async () => {
    for (const [q, want] of refused) {
      uncaught.length = 0;
      fetched.length = 0;
      const app = makeApp(`/opencad-nc/${q}`);
      expect(await until(() => startError() !== '')).toBe(true);
      await tick();
      const seen = [startError(), fetched.length, app.state().docName, idle(app), noMarkup(), uncaught];
      rows.push(`A1 ${q}\t${seen.slice(0, 4).join('\t')}`);
      expect(seen).toEqual([want, 0, null, true, true, []]);
    }
    // (라) 그 뒤에도 쓸 수 있다: 예제 열기
    const app = makeApp('/opencad-nc/?open=javascript:alert(1)');
    expect([await app.openSample(), app.state().docName, idle(app)]).toEqual([true, NC_SAMPLE_NAME, true]);
  });

  it('A2 지시문의 ?url=은 앱이 읽지 않는다 — 받지도 알리지도 않고 시작 화면 그대로', async () => {
    const app = makeApp('/opencad-nc/?url=javascript:alert(1)');
    await tick();
    await tick();
    expect([startError(), fetched.length, app.state().docName, idle(app), uncaught]).toEqual(['', 0, null, true, []]);
  });

  it('A3 같은 출처 주소를 받지 못함(다른 출처로 넘겨져 거절·404·웹 페이지가 옴) — 「이름: 까닭」 받기 실패 글, 덮개가 걷히고, 그 뒤 예제가 열린다', async () => {
    for (const [mode, why] of [
      ['cors', '파일을 받지 못했습니다(네트워크 오류).'],
      ['404', '파일을 받지 못했습니다(HTTP 404).'],
      ['html', '파일 대신 웹 페이지가 왔습니다. 주소가 맞는지 확인하십시오.'],
    ] as const) {
      stubFetch(mode);
      fetched.length = 0;
      const app = makeApp('/opencad-nc/?open=/files/part.nc');
      expect(await until(() => startError() !== '')).toBe(true);
      await tick();
      rows.push(`A3 ${mode}\t${startError()}\t받기 ${fetched.join(' ')}`);
      expect([startError(), fetched, app.state().docName, idle(app), uncaught]).toEqual([`part.nc: ${why}`, ['http://localhost:3000/files/part.nc'], null, true, []]);
      expect([await app.openSample(), app.state().docName, idle(app)]).toEqual([true, NC_SAMPLE_NAME, true]);
    }
  });
});

describe('A. 주소 끝 파일 이름·?sample 값 — 깨진 퍼센트 꼴도 던지지 않고(가), 남이 만든 이름은 글로만(다)', () => {
  it('A4 이름 %E0%A4%A(깨진 퍼센트 꼴 — decodeURIComponent URIError)는 그대로 이름으로 열린다', async () => {
    stubFetch('ok');
    // 물음 값을 한 번 풀면 %E0%A4%A인 꼴(이름 디코딩이 던짐 — format.ts 145)과, 물음 값 자체가 깨진 꼴(URLSearchParams가 U+FFFD로 바꾸고 주소가 다시 퍼센트로 씀)
    for (const [q, name] of [
      ['?open=/files/%25E0%25A4%25A.nc', '%E0%A4%A.nc'],
      ['?open=/files/%E0%A4%A.nc', '%EF%BF%BD%A.nc'],
    ] as const) {
      const app = makeApp(`/opencad-nc/${q}`);
      expect(await until(() => app.state().docName !== null && idle(app))).toBe(true);
      await tick();
      rows.push(`A4 ${q}\t${app.state().docName}\t${document.title}`);
      expect([app.state().docName, document.title.startsWith(`${name} - `), startError(), uncaught]).toEqual([name, true, '', []]);
    }
  });

  it('A5 이름 <img src=x onerror=alert(1)>.nc — 열어도·받지 못해도·공유로 열어도 HTML로 풀리지 않고 그 글 그대로', async () => {
    const q = `/opencad-nc/?open=/files/${encodeURIComponent(HTML_NAME)}`;
    // 받지 못함: 시작 화면 오류 칸
    stubFetch('404');
    makeApp(q);
    expect(await until(() => startError() !== '')).toBe(true);
    expect([startError(), noMarkup()]).toEqual([`${HTML_NAME}: 파일을 받지 못했습니다(HTTP 404).`, true]);
    // 열림: 제목·상태 줄·패널 등 이름이 드는 칸
    stubFetch('ok');
    const app = makeApp(q);
    expect(await until(() => app.state().docName !== null && idle(app))).toBe(true);
    await tick();
    expect([app.state().docName, document.title.startsWith(`${HTML_NAME} - `), document.body.textContent!.includes(HTML_NAME), noMarkup()]).toEqual([HTML_NAME, true, true, true]);
    // 공유로 받은 파일(?share=) — 연 뒤 최근 문서 목록 줄에도
    const recent = memoryBackend();
    recent.shares.set('k1', [{ name: HTML_NAME, data: new NodeBlob([SAMPLE]) as unknown as Blob }]);
    // jsdom 22의 File에는 arrayBuffer가 없다 — 브라우저처럼 읽히는 Node 것으로(pwa.test 꼴; 시험 끝에 unstubAllGlobals로 돌린다)
    vi.stubGlobal('File', NodeFile);
    const shared = makeApp('/opencad-nc/?share=k1', recent);
    expect(await until(() => shared.state().docName === HTML_NAME && idle(shared))).toBe(true);
    expect(await until(() => [...document.querySelectorAll('.recent-list .recent-name')].some((n) => n.textContent === HTML_NAME))).toBe(true);
    expect([location.search, noMarkup(), uncaught]).toEqual(['', true, []]);
  });

  it('A6 ?sample= 이상한 값(HTML·깨진 퍼센트 꼴)은 값을 쓰지 않고 예제를 연다', async () => {
    for (const v of [encodeURIComponent('<img src=x onerror=alert(1)>'), '%E0%A4%A']) {
      const app = makeApp(`/opencad-nc/?sample=${v}`);
      expect(await until(() => app.state().docName !== null && idle(app))).toBe(true);
      await tick();
      expect([app.state().docName, startError(), noMarkup(), uncaught]).toEqual([NC_SAMPLE_NAME, '', true, []]);
    }
  });
});

describe('A. 한 번 쓰는 물음(?recent=·?share=·?share-error=) — 없는 열쇠는 이미 있는 알림 길, 쓴 뒤 주소에서 지우고 다른 인자는 쓴 그대로(마)', () => {
  it('A7 없는 열쇠 ?recent=·?share=, 남이 만든 ?share-error= — 알림 글, 주소에서 지움', async () => {
    for (const q of ['?recent=nope', '?share=nope']) {
      makeApp(`/opencad-nc/${q}`);
      expect(await until(() => startError() !== '')).toBe(true);
      expect([startError(), location.search, uncaught]).toEqual([SHARE_MISSING, '', []]);
    }
    makeApp(`/opencad-nc/?share-error=${encodeURIComponent('<img src=x onerror=alert(1)>')}`);
    await tick();
    expect([toasts('error'), location.search, noMarkup(), uncaught]).toEqual([['공유한 파일을 받지 못했습니다. 열기로 직접 여십시오.'], '', true, []]);
  });

  it('A8 깨진 퍼센트 꼴 열쇠(format.ts 183 — URIError)·같은 뜻의 퍼센트 열쇠·해시와 함께 — 한 번 쓰는 것만 지우고 나머지는 쓴 그대로', async () => {
    makeApp('/opencad-nc/?sample&x=%E0%A4%A&%E0%A4%A=1&recent=nope&rec%65nt=2&Recent=3#v');
    expect(await until(() => startError() !== '')).toBe(true);
    // ?recent=을 쓰면 ?sample은 쓰지 않는다(공유 받은 파일이 먼저 — 그대로 남아 새로 고치면 예제).
    // 290차: 아는 인자 이름은 대소문자를 가리지 않아(손으로 고친 링크가 조용히 무시되던 것) 대문자 Recent=3도 한 번 쓰는 인자로 지운다(openlink290)
    expect([startError(), location.search, location.hash, uncaught]).toEqual([SHARE_MISSING, '?sample&x=%E0%A4%A&%E0%A4%A=1', '#v', []]);
  });

  it('A9 아주 많은 인자(2,000개)와 한 번 쓰는 둘 — 둘만 지우고 2,000개는 그 차례 그대로', async () => {
    const many = Array.from({ length: 2000 }, (_, i) => `p${i}=${i}`).join('&');
    makeApp(`/opencad-nc/?${many}&recent=nope&share-error=store`);
    expect(await until(() => startError() !== '')).toBe(true);
    expect([location.search === `?${many}`, startError(), toasts('error'), uncaught]).toEqual([true, SHARE_MISSING, ['공유한 파일을 받지 못했습니다. 열기로 직접 여십시오.'], []]);
  });
});

describe('A. 아주 긴 주소(라) — 1 MiB 물음 한 번(메모리에서)', () => {
  it('A10 ?open= 이름 560 KiB + 인자 5만 8천 개(합 1 MiB 넘음) — 멈추지 않고 받기 실패 글, 덮개 없음, 주소는 그대로', async () => {
    const name = `${'a'.repeat(560 * 1024)}.nc`;
    const params = Array.from({ length: 58_000 }, (_, i) => `k${i}=1`).join('&');
    const q = `?open=/files/${name}&${params}`;
    const t0 = Date.now();
    const app = makeApp(`/opencad-nc/${q}`);
    expect(await until(() => startError() !== '', 5000)).toBe(true);
    const ms = Date.now() - t0;
    await tick();
    rows.push(`A10 물음 ${q.length} 글자\t${ms} ms\t오류 칸 ${startError().length} 글자`);
    expect([q.length > 1024 * 1024, ms < 3000, startError() === `${name}: 파일을 받지 못했습니다(HTTP 404).`, idle(app), location.search === q, uncaught]).toEqual([true, true, true, true, true, []]);
  });
});

describe('B. 그림 저장이 실패해도 — 실패 글·성공 알림 없음·다시 누를 수 있음·trackExport는 성공 때만·임시 주소 남지 않음', () => {
  it('B1~B4 toBlob null·거절·동기로 던짐, createObjectURL 던짐 → 그 뒤 다시 누르면 저장(B0)', async () => {
    const app = makeApp('/opencad-nc/');
    expect(await app.openSample()).toBe(true);
    expect(await until(() => idle(app))).toBe(true);
    const cases = [
      ['B1 toBlob null', 'null', false, "Failed to execute 'createObjectURL' on 'URL': Overload resolution failed."],
      ['B2 toBlob 거절', 'reject', false, '3D 보기 문맥이 없어 그림을 만들 수 없습니다'],
      ['B3 toBlob 동기로 던짐', 'throw', false, "Cannot read properties of null (reading 'drawImage')"],
      ['B4 createObjectURL 던짐', 'ok', true, '가짜: 임시 주소를 만들지 못함(메모리)'],
    ] as const;
    // 떠 있는 알림을 ✕로 닫는다 — 알림 넷 한도(147차)는 넷이 넘으면 안내(info)부터 빼서, 오류 넷 뒤의 성공 알림은 붙자마자 빠진다(시험이 성공 알림을 놓치지 않게)
    const closeToasts = (): void => {
      for (const x of [...document.querySelectorAll<HTMLButtonElement>('.toast .toast-x')]) x.click();
    };
    for (const [label, mode, urlThrows, why] of cases) {
      closeToasts();
      fake.png.mode = mode;
      urls.throws = urlThrows;
      const calls = fake.png.calls;
      const done = await settle(app.savePng());
      await tick();
      rows.push(`${label}\t${toasts('error').join(' | ')}\t안내 ${toasts('info').length}\ttrack ${fake.exports.length}\t주소 ${urls.made.length}`);
      expect([done, fake.png.calls - calls, toasts('error'), toasts('info'), fake.exports, urls.made, clicks, uncaught]).toEqual([undefined, 1, [`${SAVE_FAIL}${why}`], [], [], [], [], []]);
      // (다) 바쁨·버튼 막음이 남지 않음
      expect([idle(app), pngButton().disabled, pngButton().getAttribute('aria-disabled')]).toEqual([true, false, null]);
    }
    // B0 다시 누르면 저장: 내려받기 한 번·성공 알림·trackExport('png') 한 번·4초 뒤 임시 주소 거둠(가짜 시계)
    closeToasts();
    fake.png.mode = 'ok';
    urls.throws = false;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await app.savePng();
    // 성공 알림은 2.5초 뒤 닫히니 시계를 돌리기 전에 본다
    const saved = toasts('info').includes(SAVED);
    const before = [...urls.revoked];
    vi.advanceTimersByTime(4000);
    vi.useRealTimers();
    expect([clicks, saved, fake.exports, urls.made, before, urls.revoked]).toEqual([
      [{ href: 'blob:http://localhost:3000/1', download: 'opencad-sample.png' }],
      true,
      ['png'],
      ['blob:http://localhost:3000/1'],
      [],
      ['blob:http://localhost:3000/1'],
    ]);
    // 막대 버튼으로 한 번 더(누를 수 있음)
    pngButton().click();
    expect(await until(() => fake.exports.length === 2)).toBe(true);
    await tick();
    expect([clicks.length, urls.made.length, uncaught]).toEqual([2, 2, []]);
  });
});
