// @vitest-environment jsdom
/**
 * 유입 ④-2(공유하면 퍼지는 기능 — 공유용 HTML로 저장): 연 원본 파일을 품은 HTML 한 파일(site-kit opencad-site-kit/share-html)을 내려받는다.
 * 앱 자리: 정보 탭 「문서」 묶음의 「공유용 HTML로 저장」(panel-info.ts shareParts)과 안내 줄, 만들기·내려받기는 누를 때 받는 조각(share-file.ts).
 * P. 순수 함수 — 내려받기 이름(shareHtmlName 뒤 앱 다듬기)·받지 않는 까닭 글(빈 파일·200 MB 넘음)
 * A1 예제 — 단추·안내 줄, 누르면 「<이름>.html」 내려받기·text/html·품은 바이트 = 원본·trackExport('html')·안내 알림
 * A2 고른 파일(UTF-16 BOM — 문서 글은 UTF-8로 바뀌지만) — 품은 바이트는 고른 파일 그대로
 * A3 G코드 사전 「재생」 예제·주소(?open=)로 연 파일 — 품은 바이트 = 그 프로그램·받은 바이트
 * A4 숨김 — 문서 없음(누르기 길도 아무 일 없음)·여러 파일을 처음 이은 작업(하나로 품을 원본 없음)
 * A6·A7(561차) — 앱은 열지만 받는 쪽이 거르던 이름(확장자 없음·모르는 확장자), 담기지 않는 해석 설정을 저장 알림에 적음
 * A5 오류 — 빈 파일·200 MB 넘음·읽기 실패는 알림 글, 통계·내려받기 없음
 * 받기는 가짜 fetch, 3D 보기 코어·워커는 가짜(openlink290 꼴). jsdom 22의 Blob·File에는 arrayBuffer·text가 없어 Node 것으로(url-png243 꼴 — 시험마다 되돌림).
 * 기다림은 마감 시간 안 조건(ci-guard 13번), 가짜는 시험마다·파일 끝에 되돌린다.
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { gunzipSync } from 'node:zlib';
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
  /** 앱이 부른 trackExport 형식들 */
  return { FakeViewer, exports: [] as string[] };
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
  return { ...m, trackExport: (f: Parameters<typeof m.trackExport>[0]): void => void fake.exports.push(String(f)) };
});

import { ShareHtmlError } from 'opencad-site-kit/share-html';
import { EMBED_ACCEPT, NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { notCarried, saveShareFile, shareFileName, shareInnerName, shareRefusal } from '../../src/app/share-file';
import { defaultSettings } from '../../src/app/settings';
import { demoProgram } from '../../src/view/demos';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';

const enc = new TextEncoder();
const SAMPLE = enc.encode(ncSampleProgram());
const HINT = '받는 사람이 설치 없이 브라우저에서 바로 보는 HTML 파일 하나로 저장합니다. 보기 화면은 인터넷에서 OpenCAD 앱을 불러옵니다. 파일이 그대로 들어 있어 받는 사람이 원본 파일도 꺼낼 수 있습니다.';
const SAVED = '공유용 HTML로 저장했습니다.';
const SAVED_BARE = `${SAVED} 바꾼 해석 설정(형식·단위·선반·기계 등)은 담기지 않아, 받는 사람에게는 기본 설정으로 열립니다.`;
const EMPTY = '빈 파일은 공유용 HTML로 만들 수 없습니다.';
const BIG = '200 MB보다 큰 파일은 공유용 HTML로 만들 수 없습니다.';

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

// ───────────────────────── 내려받기 가로채기(임시 주소·<a download> — export-name267·url-png243 꼴) ─────────────────────────
const URL_START = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
};
/** 만든 임시 주소의 Blob과 누른 내려받기 */
const blobs = new Map<string, Blob>();
const clicks: { href: string; download: string }[] = [];
function stubDownloads(): void {
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: (b: Blob): string => {
      const u = `blob:${location.origin}/${blobs.size + 1}`;
      blobs.set(u, b);
      return u;
    },
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement): void {
    clicks.push({ href: this.href, download: this.download });
  });
}
function restoreDownloads(): void {
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = URL_START[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
}

/** 내려받은 공유 HTML을 푼다: 글·품은 파일 이름·인코딩·품은 바이트(gzip이면 풀어서) */
async function unpack(b: Blob): Promise<{ type: string; lang: string; name: string; encoding: string; bytes: number[] }> {
  const html = await b.text();
  const m = /<script type="text\/plain" id="opencad-file" data-name="([^"]*)" data-encoding="(\w+)" data-size="\d+">([^<]*)<\/script>/.exec(html);
  if (!m) throw new Error('공유 HTML에 파일 칸이 없음');
  const raw = Buffer.from(m[3]!.trim(), 'base64');
  const bytes = m[2] === 'gzip' ? gunzipSync(raw) : raw;
  return { type: b.type, lang: /<html lang="([^"]+)">/.exec(html)?.[1] ?? '', name: m[1]!, encoding: m[2]!, bytes: [...bytes] };
}

// ───────────────────────── 앱과 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
const fetched: string[] = [];

function makeApp(href = '/opencad-nc/'): NcViewerApp {
  history.replaceState(null, '', href);
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await tick();
  }
  return true;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
const toasts = (kind: 'info' | 'error'): string[] => [...document.querySelectorAll(`.toast.${kind}`)].map((t) => t.firstChild?.textContent ?? '');
/** 정보 탭을 그려 그 안 「공유용 HTML로 저장」 단추(없으면 undefined)와 안내 줄 */
function infoShare(): { button: HTMLButtonElement | undefined; hint: string | undefined } {
  window.opencadApp!.setPanelTab('info');
  const body = document.querySelector('.panel-body')!;
  const button = [...body.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '공유용 HTML로 저장');
  const hint = [...body.querySelectorAll('p.hint')].map((p) => p.textContent ?? '').find((t) => t === HINT);
  return { button, hint };
}
/** 단추를 누르고 내려받기 하나를 기다려 푼다 */
async function press(button: HTMLButtonElement): Promise<{ download: string } & Awaited<ReturnType<typeof unpack>>> {
  const before = clicks.length;
  button.click();
  if (!(await until(() => clicks.length > before))) throw new Error('내려받기가 없음');
  const c = clicks.at(-1)!;
  return { download: c.download, ...(await unpack(blobs.get(c.href)!)) };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/share-file');
  await import('../../src/view/sample');
  await import('../../src/view/demos');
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
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  vi.stubGlobal('fetch', async (u: unknown) => {
    fetched.push(String(u));
    return {
      ok: true,
      status: 200,
      redirected: false,
      url: '',
      headers: { get: (n: string): string | null => (n.toLowerCase() === 'content-type' ? 'text/plain' : null) },
      arrayBuffer: async (): Promise<ArrayBuffer> => SAMPLE.slice().buffer as ArrayBuffer,
    };
  });
  stubDownloads();
  fetched.length = 0;
  uncaught.length = 0;
  clicks.length = 0;
  blobs.clear();
  fake.exports.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreDownloads();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('P. 순수 함수 — 내려받기 이름·받지 않는 까닭 글', () => {
  it('P1 이름은 원본 이름 + .html(경로 글자 뺌) 뒤 앱 다듬기(예약 이름·빈 이름), 까닭 글은 빈 파일·200 MB 넘음만', () => {
    expect(['part.nc', 'C:\\jobs\\O1001.NC', 'dir/a<b>.mpf', 'CON', '', 'ガイド.h'].map(shareFileName)).toEqual([
      'part.nc.html',
      'O1001.NC.html',
      'ab.mpf.html',
      'CON_.html',
      'opencad-share.html',
      'ガイド.h.html',
    ]);
    // 561차: 품는 이름은 받는 쪽이 아는 확장자로 — 이미 알면 그대로
    const inner = (name: string, kind?: 'gcode' | 'heidenhain' | 'mpr' | 'pgi' | 'xml'): string => shareInnerName({ name, kind });
    expect([inner('part.NC', 'gcode'), inner('a.mpf'), inner('O5611', 'gcode'), inner('SLOT.TXT'), inner('T1', 'heidenhain'), inner('판', 'mpr'), inner('판', 'pgi'), inner('판.txt', 'xml')]).toEqual([
      'part.NC', 'a.mpf', 'O5611.nc', 'SLOT.TXT.nc', 'T1.h', '판.mpr', '판.pgi', '판.txt.xml',
    ]);
    expect([shareRefusal(new ShareHtmlError('empty')), shareRefusal(new ShareHtmlError('too-large')), shareRefusal(new Error('x')), shareRefusal('x')]).toEqual([EMPTY, BIG, null, null]);
  });
});

describe('A. 실제 앱 — 공유용 HTML로 저장', () => {
  it('A1 예제 — 정보 탭 단추·안내 줄, 누르면 「<이름>.html」·text/html·품은 바이트 = 원본·trackExport(html)·안내 알림', async () => {
    const app = makeApp();
    expect(await app.openSample()).toBe(true);
    const { button, hint } = infoShare();
    expect([!!button, button?.getAttribute('type'), hint]).toEqual([true, 'button', HINT]);
    const got = await press(button!);
    expect(await until(() => toasts('info').includes(SAVED))).toBe(true);
    expect([got.download, got.type, got.lang, got.name, got.bytes, fake.exports, uncaught]).toEqual([
      `${NC_SAMPLE_NAME}.html`,
      'text/html;charset=utf-8',
      'ko',
      NC_SAMPLE_NAME,
      [...SAMPLE],
      ['html'],
      [],
    ]);
  });

  it('A2 고른 파일(UTF-16 BOM — 문서 글은 UTF-8로 바뀐다) — 품은 바이트는 고른 파일 그대로', async () => {
    const text = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
    const utf16 = new Uint8Array([0xff, 0xfe, ...new Uint8Array(Uint16Array.from(text, (c) => c.charCodeAt(0)).buffer)]);
    const app = makeApp();
    expect(await app.openFile(new NodeFile([utf16], 'utf16.nc') as unknown as File)).toBe(true);
    const got = await press(infoShare().button!);
    expect([app.state().docName, got.download, got.name, got.bytes, fake.exports]).toEqual(['utf16.nc', 'utf16.nc.html', 'utf16.nc', [...utf16], ['html']]);
  });

  it('A3 G코드 사전 「재생」 예제·주소(?open=)로 연 파일 — 품은 바이트 = 그 프로그램·받은 바이트', async () => {
    const demo = demoProgram('g02-g03')!;
    let app = makeApp();
    expect(await app.openDemo('g02-g03')).toBe(true);
    const a = await press(infoShare().button!);
    expect([a.download, a.name, a.bytes]).toEqual([`${demo.name}.html`, demo.name, [...enc.encode(demo.text)]]);
    app = makeApp('/opencad-nc/?open=/files/part.nc');
    expect(await until(() => app.state().docName === 'part.nc' && idle(app))).toBe(true);
    const b = await press(infoShare().button!);
    expect([fetched, b.download, b.bytes, fake.exports, uncaught]).toEqual([['http://localhost:3000/files/part.nc'], 'part.nc.html', [...SAMPLE], ['html', 'html'], []]);
  });

  it('A4 숨김 — 문서 없음(누르기 길도 아무 일 없음)·여러 파일을 처음 이은 작업(하나로 품을 원본 없음)', async () => {
    let app = makeApp();
    app.saveShareHtml();
    await tick();
    expect([document.querySelector('.panel-body button'), clicks.length, fake.exports]).toEqual([null, 0, []]);
    app = makeApp();
    const main = new NodeFile([enc.encode('O1000\nG0 X0 Y0 Z5\nM98 P1001\nM30\n')], 'O1000.nc') as unknown as File;
    const sub = new NodeFile([enc.encode('O1001\nG1 X10 F100\nM99\n')], 'O1001.nc') as unknown as File;
    expect(await app.openFiles([main, sub])).toBe(true);
    const { button, hint } = infoShare();
    app.saveShareHtml();
    await tick();
    expect([button, hint, clicks.length, uncaught]).toEqual([undefined, undefined, 0, []]);
  });

  it('A4b 여러 파일을 골랐는데 하나만 열리면(나머지는 이진·NC 아님 — 520차) 파일 하나 열기와 같게 단추가 있고 그 파일을 품는다', async () => {
    const nc = new NodeFile([enc.encode('G21 G90\nG0 X0 Y0 Z5\nG1 X10 F100\nM30\n')], 'part.nc') as unknown as File;
    const jpg = new NodeFile([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 1, 2, 3, 0, 0])], 'setup.jpg') as unknown as File;
    const txt = new NodeFile([enc.encode('작업 안내: 물을 켜고 시작\n')], 'readme.txt') as unknown as File;
    for (const files of [[jpg, nc], [nc, txt], [txt, nc, jpg]]) {
      const app = makeApp();
      expect(await app.openFiles(files)).toBe(true);
      const { button } = infoShare();
      expect([app.state().docName, !!button], files.map((f) => f.name).join(' · ')).toEqual(['part.nc', true]);
      const got = await press(button!);
      expect([got.download, got.name, got.bytes]).toEqual(['part.nc.html', 'part.nc', [...new Uint8Array(await nc.arrayBuffer())]]);
    }
    expect(uncaught).toEqual([]);
  });

  it('A6(561차) 확장자가 없거나 모르는 확장자인 파일 — 앱은 내용으로 열지만 넣은 화면은 알린 확장자만 받아 받는 사람이 「열지 못했습니다」만 봤다: 품는 이름에 형식 확장자, 내려받기 이름·바이트는 그대로', async () => {
    const G = 'O5611\nG21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
    const H = 'BEGIN PGM T1 MM\nTOOL CALL 1 Z S2000\nL X+10 Y+20 Z+5 R0 FMAX M3\nL Z-3 F200\nL X+50 F400\nEND PGM T1 MM\n';
    for (const [name, text, inner] of [['O5611', G, 'O5611.nc'], ['SLOT.TXT', G, 'SLOT.TXT.nc'], ['T1', H, 'T1.h']] as const) {
      const app = makeApp();
      expect(await app.openFile(new NodeFile([enc.encode(text)], name) as unknown as File)).toBe(true);
      const got = await press(infoShare().button!);
      expect([app.state().docName, got.download, got.name, got.bytes]).toEqual([name, `${name}.html`, inner, [...enc.encode(text)]]);
      expect(EMBED_ACCEPT).toContain(inner.slice(inner.lastIndexOf('.')));
    }
  });

  it('A7(561차) 단위 없는 파일을 inch로 바꿔 보다가 저장하면 받는 쪽은 mm로 연다 — 해석 설정이 담기지 않음을 알림에 적고, 바꾸지 않았으면 짧은 알림 그대로', async () => {
    const app = makeApp();
    expect(await app.openFile(new NodeFile([enc.encode('G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n')], 'nounit.nc') as unknown as File)).toBe(true);
    await press(infoShare().button!);
    expect(await until(() => toasts('info').includes(SAVED))).toBe(true);
    await app.reparse({ ...app.doc!.ncOptions, units: 'inch' });
    expect(app.state().units).toBe('inch');
    await press(infoShare().button!);
    expect(await until(() => toasts('info').includes(SAVED_BARE)), toasts('info').join(' | ')).toBe(true);
    // 알리는 것: 형식·단위·선반·정수 단위·회전축·주 프로그램·기계 설정. 알리지 않는 것: 기본값 그대로, 보기 선택(보정 경로·꺼진 가공 — 숨긴 묶음처럼 보기 상태), 다시 읽지 않는 설정
    const d = defaultSettings();
    const yes: Parameters<typeof notCarried>[] = [[{ dialect: 'haas' }], [{ units: 'inch' }], [{ lathe: false }], [{ latheSystem: 'B' }], [{ integerUnits: true }], [{ rotary: true }], [{ jobMain: 'O1.nc' }], [{}, { ...d, blockDelete: true }], [{}, { ...d, rapidFeedMm: 5000 }]];
    const no: Parameters<typeof notCarried>[] = [[], [{}], [{ dialect: 'auto', units: 'mm', integerUnits: false, rotary: false }], [{ comp: true, mprDisabled: true }, d], [{}, { ...d, toolSize: true }]];
    expect([yes.map((a) => notCarried(...a)), no.map((a) => notCarried(...a))]).toEqual([yes.map(() => true), no.map(() => false)]);
  });

  it('A5 오류 — 빈 파일·200 MB 넘음·읽기 실패는 알림 글, 통계·내려받기 없음', async () => {
    makeApp();
    const big = new NodeBlob(['G0 X1']) as unknown as Blob;
    Object.defineProperty(big, 'size', { value: 200 * 1024 * 1024 + 1 });
    const broken = new NodeBlob(['G0 X1']) as unknown as Blob;
    Object.defineProperty(broken, 'arrayBuffer', { value: () => Promise.reject(new Error('NotReadableError: read failed')) });
    const results = [
      await saveShareFile({ name: 'empty.nc', original: new NodeBlob([]) as unknown as Blob }),
      await saveShareFile({ name: 'big.nc', original: big }),
      await saveShareFile({ name: 'broken.nc', original: broken }),
    ];
    expect([results, toasts('error'), clicks.length, fake.exports]).toEqual([
      [false, false, false],
      [EMPTY, BIG, '공유용 HTML을 저장하지 못했습니다: NotReadableError: read failed'],
      0,
      [],
    ]);
  });
});
