// @vitest-environment jsdom
/**
 * 341차 (A): 주소로 열기 응답 처리 — 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로, 243·290차 꼴)에 가짜 fetch가 진짜 Response를
 * 갈래마다 돌려준다(파일 픽스처 0 — 시험 안 글·바이트, 주소 이름은 같은 출처·예약 이름). 번호는 .runtime/r341/response-table.md와 같다.
 * N ① 이름: %인코딩 경로·Content-Disposition filename*(한글)·경로 나눔·제어 글자가 든 filename·날 UTF-8 바이트 filename·끝이 빈 경로·확장자 없음·
 *   같은 출처 되돌린 뒤 주소·?open= 링크와 준 이름(자동화 API)보다 서버 이름 — 문서 이름·제목·최근 문서 기록(주소로 연 문서는 넣지 않음 — 290차)
 * W ② 웹 페이지: content-type 없는 HTML 몸·text/html; charset·글 꼴 머리에 HTML 몸·대문자 꼴 — 「웹 페이지가 왔습니다」, 주석에 든 <html>은 열림
 * S ③④ 상태·몸: 204·205·206·304·빈 200·203·다른 출처 되돌림·끊긴 몸(읽다 던짐)·gzip 머리와 짧은 Content-Length
 *   — 모든 갈래에서 받는 동안 덮개는 모름 꼴(% 글·aria-valuenow 0 — 앱은 Content-Length를 읽지 않는다)
 * P downloadName 순수 함수 표. 어긴 것은 목록 전체를 메시지로. 가짜(fetch·Worker·rAF·matchMedia·ResizeObserver)는 시험마다 되돌리고 파일 끝에 듣개를 거둔다
 * (파일 끝 시계는 setupFiles — ci-guard 19번). 실제 망 0(받기는 대역).
 */
import { ReadableStream as NodeReadableStream } from 'node:stream/web';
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

import { NcViewerApp } from '../../src/app/app';
import { downloadName } from '../../src/app/format';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend, type MemoryBackend } from './recent-memory';

/** 작은 G-code(확장자 없이도 내용으로 G-code — G·M 낱말과 축 셋 넘게) */
const PROG = 'O1000\nG21 G90 G17\nG0 X0 Y0 Z5\nG1 Z-1 F200\nG1 X20 Y0\nG1 X20 Y10\nG1 X0 Y10\nG0 Z5\nM30\n';
const PAGE = '파일 대신 웹 페이지가 왔습니다. 주소가 맞는지 확인하십시오.';
/** 유입 ④-1: 넘겨진 끝 주소 거절 글(format.ts REDIRECT_REFUSED) */
const OTHER = '파일 주소가 이 앱이 열지 않는 주소로 넘어갔습니다. 파일을 내려받아 직접 여십시오.';
const HTTP = (n: number): string => `part.nc: 파일을 받지 못했습니다(HTTP ${n}).`;
/** 「한글」을 날 UTF-8 바이트로 보낸 머리 값(머리 값은 바이트 하나가 글자 하나) */
const RAW_UTF8 = String.fromCharCode(0xed, 0x95, 0x9c, 0xea, 0xb8, 0x80);

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(243·290차 꼴) ─────────────────────────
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

// ───────────────────────── 응답(진짜 Response — 시험 안 글·바이트) ─────────────────────────
interface Answer {
  status?: number;
  headers?: Record<string, string>;
  url?: string;
  redirected?: boolean;
}
/** 몸이 글이면 바이트로(머리를 주지 않으면 content-type 없음), null이면 빈 몸 상태(204·205·304) */
function res(text: string | null, o: Answer = {}): Response {
  const r = new Response(text === null ? null : Buffer.from(text, 'utf8'), { status: o.status ?? 200, headers: o.headers ?? {} });
  // 진짜 Response의 url·redirected는 받기가 정한다 — 되돌림 흉내는 그 값만 덮는다
  if (o.url !== undefined) Object.defineProperty(r, 'url', { value: o.url });
  if (o.redirected) Object.defineProperty(r, 'redirected', { value: true });
  return r;
}
const TEXT = { 'content-type': 'text/plain' };
const named = (cd: string): Record<string, string> => ({ ...TEXT, 'content-disposition': cd });
/** 몸을 읽다 끊김(망 끊김 — 몸통 스트림이 조각 하나 뒤 오류): Content-Length는 다 받을 길이 */
function broken(): Response {
  const stream = new NodeReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(Buffer.from(PROG.slice(0, 24), 'utf8'));
      c.error(new TypeError('network error'));
    },
  });
  return new Response(stream as unknown as ReadableStream<Uint8Array>, { headers: { ...TEXT, 'content-length': String(PROG.length) } });
}

type Want = { doc: string } | { error: string | RegExp };
/** via: api = 자동화 API openUrl(이름 없이·또는 준 이름), link = ?open= 주소(앱이 주소 끝 이름을 풀어 줌) */
interface Row {
  id: string;
  via: 'api' | 'link';
  url: string;
  name?: string;
  answer: () => Response;
  want: Want;
}
const LINK = '/files/part.nc';

const NAMES: Row[] = [
  { id: 'N1 %인코딩 경로(API — 이름 없이)', via: 'api', url: '/files/%ED%95%9C%EA%B8%80.nc', answer: () => res(PROG, { headers: TEXT }), want: { doc: '한글.nc' } },
  {
    id: 'N2 Content-Disposition filename*(한글)>filename',
    via: 'api',
    url: '/files/get?id=7',
    answer: () => res(PROG, { headers: named(`attachment; filename="fallback.nc"; filename*=UTF-8''%ED%95%9C%EA%B8%80%20%EB%8F%84%EB%A9%B4.nc`) }),
    want: { doc: '한글 도면.nc' },
  },
  { id: 'N3 filename에 경로 나눔·탭', via: 'api', url: '/files/get?id=8', answer: () => res(PROG, { headers: named('attachment; filename="..\\\\up/x\tpart.nc"') }), want: { doc: 'xpart.nc' } },
  // 545차: 주소 끝 마디도 풀고 나서 서버 이름과 같은 다듬기 — 경로 나눔(%2F·%5C) 앞을 버리고 제어 글자·앞뒤 빈칸을 걷는다(RFC 6266 §4.3 —
  // SKP 524·IFC 1과 같은 판단). 전에는 풀기만 해 「a/b.nc」·줄 바꿈이 든 이름이 문서 이름·제목에 남았다(내려받기 이름 다듬기는 그대로 safeFileName — 267차)
  { id: 'N4 주소 끝에 %2F(풀면 / — 마지막 마디만)', via: 'api', url: '/files/a%2Fb.nc', answer: () => res(PROG, { headers: TEXT }), want: { doc: 'b.nc' } },
  { id: 'N5 filename 날 UTF-8 바이트', via: 'api', url: '/files/get?id=9', answer: () => res(PROG, { headers: named(`attachment; filename="${RAW_UTF8}.nc"`) }), want: { doc: '한글.nc' } },
  { id: 'N6 끝이 빈 경로 /raw/', via: 'api', url: '/files/raw/', answer: () => res(PROG, { headers: TEXT }), want: { doc: 'program.nc' } },
  { id: 'N7 확장자 없음(내용으로 G-code — 로컬 열기와 같은 길)', via: 'api', url: '/files/download', answer: () => res(PROG, { headers: TEXT }), want: { doc: 'download' } },
  { id: 'N8 확장자 없는 주소 + filename', via: 'api', url: '/files/download', answer: () => res(PROG, { headers: named('inline; filename=part.nc') }), want: { doc: 'part.nc' } },
  {
    id: 'N9 같은 출처로 되돌린 뒤 주소',
    via: 'api',
    url: '/files/latest',
    answer: () => res(PROG, { headers: TEXT, url: 'http://localhost:3000/files/v2/%ED%8C%8C%EC%9D%BC.nc', redirected: true }),
    want: { doc: '파일.nc' },
  },
  { id: 'N10 ?open= 링크 + filename*', via: 'link', url: '/files/get%3Fid%3D10', answer: () => res(PROG, { headers: named(`attachment; filename*=utf-8''%EB%A7%81%ED%81%AC.nc`) }), want: { doc: '링크.nc' } },
  { id: 'N11 준 이름보다 서버 이름(HTML download 속성 꼴)', via: 'api', url: '/files/get?id=11', name: 'mine.nc', answer: () => res(PROG, { headers: named('attachment; filename="server.nc"') }), want: { doc: 'server.nc' } },
  { id: 'N12 준 이름(서버 이름 없음)', via: 'api', url: '/files/x%20y.nc', name: 'mine.nc', answer: () => res(PROG, { headers: TEXT }), want: { doc: 'mine.nc' } },
  // 545차: ?open= 링크(물음 값은 한 번 풀린다 — 경로 안 %꼴로 남게 %25로 싼다)
  { id: 'N13 ?open= 끝에 %2F..%2F 경로', via: 'link', url: '/files/x%252F..%252Fpart.nc', answer: () => res(PROG, { headers: TEXT }), want: { doc: 'part.nc' } },
  { id: 'N14 ?open= 끝에 %5C 경로', via: 'link', url: '/files/C%253A%255Cjobs%255Cpart.nc', answer: () => res(PROG, { headers: TEXT }), want: { doc: 'part.nc' } },
  { id: 'N15 ?open= 끝에 제어 글자(LF·TAB·DEL·C1 NEL)', via: 'link', url: '/files/a%250Ab%2509c%257Fd%25C2%2585.nc', answer: () => res(PROG, { headers: TEXT }), want: { doc: 'abcd.nc' } },
  { id: 'N16 ?open= 끝 앞뒤 빈칸', via: 'link', url: '/files/%2520part.nc%2520', answer: () => res(PROG, { headers: TEXT }), want: { doc: 'part.nc' } },
  { id: 'N17 ?open= 끝이 경로 나눔뿐(%2F)', via: 'link', url: '/files/dir%252F', answer: () => res(PROG, { headers: TEXT }), want: { doc: 'program.nc' } },
];

const PAGES: Row[] = [
  {
    id: 'W1 content-type 없는 HTML 몸(로그인 쪽 꼴)',
    via: 'link',
    url: LINK,
    answer: () => res('<!DOCTYPE html>\n<html lang="en"><head><title>Sign in</title></head><body></body></html>'),
    want: { error: `part.nc: ${PAGE}` },
  },
  { id: 'W2 text/html; charset=utf-8', via: 'link', url: LINK, answer: () => res('<!doctype html><p>404</p>', { headers: { 'content-type': 'text/html; charset=utf-8' } }), want: { error: `part.nc: ${PAGE}` } },
  { id: 'W3 text/plain 머리에 HTML 몸(앞 빈칸)', via: 'link', url: LINK, answer: () => res('\n  <html>\n<body>Not Found</body></html>', { headers: TEXT }), want: { error: `part.nc: ${PAGE}` } },
  {
    id: 'W4 octet-stream 머리에 대문자 <HTML>',
    via: 'link',
    url: LINK,
    answer: () => res('<HTML><BODY>moved</BODY></HTML>', { headers: { 'content-type': 'application/octet-stream' } }),
    want: { error: `part.nc: ${PAGE}` },
  },
  { id: 'W5 주석에 든 <html>은 G-code — 열림', via: 'link', url: '/files/note.nc', answer: () => res(`(<html> 표시 주석)\n${PROG}`, { headers: TEXT }), want: { doc: 'note.nc' } },
];

const STATES: Row[] = [
  { id: 'S1 204 빈 몸', via: 'link', url: LINK, answer: () => res(null, { status: 204 }), want: { error: HTTP(204) } },
  { id: 'S2 205', via: 'link', url: LINK, answer: () => res(null, { status: 205 }), want: { error: HTTP(205) } },
  {
    id: 'S3 206 부분(범위를 묻지 않았다)',
    via: 'link',
    url: LINK,
    answer: () => res(PROG.slice(0, 30), { status: 206, headers: { ...TEXT, 'content-range': `bytes 0-29/${PROG.length}` } }),
    want: { error: HTTP(206) },
  },
  { id: 'S4 304', via: 'link', url: LINK, answer: () => res(null, { status: 304 }), want: { error: HTTP(304) } },
  { id: 'S5 빈 200', via: 'link', url: LINK, answer: () => res('', { headers: TEXT }), want: { error: 'part.nc: 빈 파일입니다.' } },
  { id: 'S6 203(중간 서버가 바꾼 200)', via: 'link', url: LINK, answer: () => res(PROG, { status: 203, headers: TEXT }), want: { doc: 'part.nc' } },
  { id: 'S7 다른 출처로 되돌림', via: 'link', url: LINK, answer: () => res(PROG, { headers: TEXT, url: 'https://other.example/part.nc', redirected: true }), want: { error: `part.nc: ${OTHER}` } },
  { id: 'S8 몸을 읽다 끊김', via: 'link', url: LINK, answer: broken, want: { error: /^part\.nc: 파일을 (?:받지|읽지) 못했습니다/ } },
  {
    id: 'S9 gzip 머리와 짧은 Content-Length',
    via: 'api',
    url: '/files/gz.nc',
    answer: () => res(PROG, { headers: { ...TEXT, 'content-encoding': 'gzip', 'content-length': '12' } }),
    want: { doc: 'gz.nc' },
  },
];

// ───────────────────────── 앱과 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
const fetched: string[] = [];

function makeApp(href: string, recent: MemoryBackend): NcViewerApp {
  history.replaceState(null, '', href);
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(recent) });
}
const startError = (): string => {
  const el = document.querySelector<HTMLElement>('.start-error');
  return el && !el.hidden ? (el.textContent ?? '') : '';
};
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
/** 조건이 설 때까지(마감 시간 — ci-guard 13번), 서지 않으면 false */
const until = (cond: () => boolean): Promise<boolean> => vi.waitUntil(cond, { timeout: 3000, interval: 5 }).then(
  () => true,
  () => false,
);

/** 한 갈래: 받기를 붙잡아 받는 동안 덮개를 보고, 응답을 준 뒤 문서·제목·오류 칸·최근 문서를 견준다 — 어긴 것 */
async function run(row: Row): Promise<string[]> {
  const bad: string[] = [];
  let release = (): void => {};
  fetched.length = 0;
  vi.stubGlobal('fetch', (u: unknown) => {
    fetched.push(String(u));
    return new Promise<Response>((ok) => {
      release = () => ok(row.answer());
    });
  });
  const recent = memoryBackend();
  const app = makeApp(row.via === 'link' ? `/opencad-nc/?open=${row.url}` : '/opencad-nc/', recent);
  const done = row.via === 'api' ? app.openUrl(row.url, row.name) : null;
  if (!(await until(() => fetched.length === 1 && app.state().busy))) return [`${row.id}: 받기가 시작되지 않음(받기 ${fetched.length})`];
  // ③ 받는 동안: 길이를 모르는 꼴(% 글·aria-valuenow 0). 이름 칸(.busy-name — 파일 글: 「%ED%95…」 꼴 이름이 % 글로 잡혔다)은 뺀다
  const busy = document.querySelector<HTMLElement>('.busy')!;
  const words = (busy.textContent ?? '').replace(busy.querySelector('.busy-name')?.textContent ?? '', '');
  if (busy.hidden) bad.push(`${row.id}: 받는 동안 덮개 없음`);
  if (busy.querySelectorAll('[aria-valuenow], [role="progressbar"], progress, meter').length || /\d\s*%/.test(words)) bad.push(`${row.id}: 받는 동안 정해진 % 꼴`);
  release();
  if (done) await done;
  if (!(await until(() => (app.state().docName !== null || startError() !== '') && idle(app)))) bad.push(`${row.id}: 끝나지 않음(덮개·바쁨)`);
  const doc = app.state().docName;
  const err = startError();
  const w = row.want;
  if ('doc' in w) {
    if (doc !== w.doc || !document.title.startsWith(`${w.doc} - `) || err) bad.push(`${row.id}: 문서 「${doc}」·제목 「${document.title}」·오류 「${err}」 — 바람 문서 「${w.doc}」`);
  } else if (doc !== null || !(typeof w.error === 'string' ? err === w.error : w.error.test(err))) bad.push(`${row.id}: 문서 「${doc}」·오류 「${err}」 — 바람 오류 「${String(w.error)}」`);
  if (recent.entries.size) bad.push(`${row.id}: 최근 문서 ${recent.entries.size}줄(주소로 연 문서는 넣지 않음 — 290차)`);
  if (fetched.length !== 1) bad.push(`${row.id}: 받기 ${fetched.length}번`);
  return bad;
}
async function runAll(rows: readonly Row[]): Promise<string[]> {
  const bad: string[] = [];
  for (const row of rows) bad.push(...(await run(row)));
  return [...bad, ...uncaught];
}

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
  uncaught.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('341차 (A) 주소로 열기 응답 — 실제 앱', () => {
  it('N ① 파일 이름: 서버 이름(filename*>filename — 경로 나눔·제어 글자 걷음)>준 이름>되돌린 뒤·연 주소 끝(%인코딩을 풀고 마지막 마디만·제어 글자 걷음 — 545차)', async () => {
    const bad = await runAll(NAMES);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('W ② 웹 페이지: content-type이 text/html이거나 몸 앞머리가 <!doctype html·<html이면 「웹 페이지가 왔습니다」(주석 속 <html>은 열림)', async () => {
    const bad = await runAll(PAGES);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it('S ③④ 상태·몸: 200~203만 받은 것(204·205·206·304는 「HTTP n」), 빈 몸·끊긴 몸·다른 출처 되돌림은 실패 글, 받는 동안 모름 꼴', async () => {
    const bad = await runAll(STATES);
    expect(bad, `어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });
});

describe('341차 (A) downloadName 순수 함수 표', () => {
  it('P 경우마다 기대 값(깨진 %꼴·빈 이름·따옴표 안 ;·UTF-8 아닌 바이트·다른 매개변수·윈도 경로)', () => {
    const cases: [string | null, (string | undefined)[], string][] = [
      ["attachment; filename*=UTF-8''%E0%A4%A.nc", [], '%E0%A4%A.nc'],
      ['attachment; filename=""', ['/a/b.nc'], 'b.nc'],
      ['attachment; filename="a;b.nc"', [], 'a;b.nc'],
      ["attachment; filename*=iso-8859-1'en'%A3.nc", [], '%A3.nc'],
      [`attachment; filename="caf${String.fromCharCode(0xe9)}.nc"`, [], `caf${String.fromCharCode(0xe9)}.nc`],
      ['form-data; name="f"; filename="x.nc"', [], 'x.nc'],
      ['attachment; xfilename="no.nc"', ['/y.nc'], 'y.nc'],
      [null, ['http://localhost:3000/files/'], ''],
      [null, [undefined, '', 'C:\\jobs\\PART.NC'], 'PART.NC'],
      [null, ['/files/%ED%95%9C%EA%B8%80.nc?v=2#top'], '한글.nc'],
      // 545차: 주소 끝도 마지막 마디만·제어 글자 걷음, 다듬어 비면 다음 주소로
      [null, ['/files/a%2F..%2Fb.nc'], 'b.nc'],
      [null, ['/files/a%0D%0Ab%00.nc'], 'ab.nc'],
      [null, ['/files/dir%2F', '/files/next.nc'], 'next.nc'],
    ];
    const bad = cases.flatMap(([cd, urls, want]) => {
      const got = downloadName(cd, ...urls);
      return got === want ? [] : [`downloadName(${JSON.stringify(cd)}, ${JSON.stringify(urls)}) = ${JSON.stringify(got)} — 바람 ${JSON.stringify(want)}`];
    });
    expect(bad, bad.join('\n')).toEqual([]);
  });
});
