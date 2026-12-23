// @vitest-environment jsdom
/**
 * 347차(README 남은 일 「여러 파일 작업」 — 219차 「남은 까닭은 풍선 글 틀에 파일 이름을 끼울 틀」): 공구 표 줄 풍선 글 「처음 나온 줄 N」이 여러 파일 작업에서
 * 파일 이름 없이 그 파일 안 줄 번호만 보여, 부프로그램 파일에서 처음 나온 공구(O1001.nc 2번 줄)가 주 프로그램의 같은 번호 줄로 읽혔다
 * (코드 줄 번호 칸·상태 막대·경고 줄·보정 경로 경고는 「파일 · 줄」 — 62차).
 * 고침(panel-info.ts renderTools): 여러 파일 작업이면 「처음 나온 줄 파일 · N」 — 있는 틀 「처음 나온 줄 {0}」에 보정 경로 경고(payload.ts jobLineText)와 같은
 * 「파일 · N」을 끼움(새 원문 0). 파일 이름은 파일 글(mixText — 그 속성은 data-i18n-keep으로 번역층이 건너뛰고, 언어를 바꾸면 앱이 패널을 다시 그림).
 * 파일 하나는 그대로 「처음 나온 줄 N」(번역층이 옮김).
 * 고치기 전: (가) 「처음 나온 줄 4」·「처음 나온 줄 2」(파일 이름 없음 — 두 줄이 다른 파일인지 모름), (나) 영어 「First line 4」·「First line 2」.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return 0;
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
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      return parseForView(
        name,
        new Uint8Array(data),
        (opts ?? {}) as object,
        () => {},
        extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })),
      );
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { installLocalization } from '../../src/app/i18n';

/** 주 프로그램: T1이 4번 줄, O1001을 부름 */
const MAIN = `%
O1000 (MAIN)
G21 G17 G90 G54
T1 M6
S1000 M3
G0 X0 Y0 Z5
M98 P1001
M30
%
`;
/** 부프로그램: T7이 2번 줄 */
const SUB = 'O1001\nT7 M6\nG1 Z-1 F100\nX10\nM99\n';
/** 파일 하나: T1이 2번 줄 */
const ONE = 'G21 G90 G17\nT1 M6\nG0 X0 Y0 Z5\nG1 Z-1 F100\nX10\nM30\n';

function textFile(name: string, text: string): File {
  const bytes = new TextEncoder().encode(text);
  return { name, size: bytes.length, slice: () => ({ arrayBuffer: async () => bytes.slice().buffer }), arrayBuffer: async () => bytes.slice().buffer } as unknown as File;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
/** 조건을 시간으로 기다린다(ci-guard 13번 — 횟수 아님) */
const until = async (ok: () => boolean, ms = 5000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await tick();
  if (!ok()) throw new Error(`${ms / 1000}초 안에 참이 되지 않음`);
};
const trs = (): HTMLTableRowElement[] => [...document.querySelectorAll<HTMLTableRowElement>('.panel-body table.tools tbody tr.clickable')];
/** 공구 표 누르는 줄의 [풍선 글의 「처음 나온 줄」 몫, data-i18n-keep] — 절삭이 있는 공구는 뒤에 「 · X … mm」 절삭 범위가 붙는다(그 몫은 따로 본다) */
const rows = (): [string | null, string | null][] => trs().map((r) => [r.getAttribute('title')?.split(' · X ')[0] ?? null, r.getAttribute('data-i18n-keep')]);
/** T7(부프로그램 공구)·파일 하나 T1의 절삭 범위 몫 */
const RANGE = ' · X 0 ~ 10 · Y 0 ~ 0 · Z -1 ~ 5 mm';

let dispose: (() => void) | undefined;

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 맨 위 곁효과 없는 모듈)
  await import('../../src/app/panel-info');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await import('../../src/app/doc-late');
});
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterAll(() => {
  vi.unstubAllGlobals();
});

async function makeApp(): Promise<{ app: NcViewerApp; root: HTMLElement }> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = new NcViewerApp(root, {});
  dispose = await installLocalization(root);
  return { app, root };
}
async function toEnglish(): Promise<void> {
  document.querySelector<HTMLButtonElement>('.language-list [data-language="en"]')!.click();
  await until(() => document.documentElement.lang === 'en');
}

describe('347차 공구 표 「처음 나온 줄」 풍선 글 — 여러 파일 작업의 파일 이름', () => {
  it('(가) 여러 파일 작업: 줄마다 「처음 나온 줄 파일 · N」(파일 글 — 번역층은 건너뜀), 파일 하나는 그대로 「처음 나온 줄 N」', async () => {
    const { app } = await makeApp();
    expect(await app.openFiles([textFile('main.nc', MAIN), textFile('O1001.nc', SUB)])).toBe(true);
    window.opencadApp!.setPanelTab('tools');
    await until(() => rows().length === 2);
    // T1은 주 프로그램 4번 줄, T7은 O1001.nc 2번 줄(이은 글에서는 13번째 줄)
    expect(rows()).toEqual([
      ['처음 나온 줄 main.nc · 4', 'title'],
      ['처음 나온 줄 O1001.nc · 2', 'title'],
    ]);
    // 절삭 범위 몫은 그대로 뒤에(T1은 주 프로그램에서 절삭 없음 — 범위 없음)
    expect(trs().map((r) => r.title.endsWith(RANGE))).toEqual([false, true]);
    expect(await app.openFile(textFile('one.nc', ONE))).toBe(true);
    window.opencadApp!.setPanelTab('tools');
    await until(() => rows().length === 1 && rows()[0]![0] === '처음 나온 줄 2');
    expect(rows()).toEqual([['처음 나온 줄 2', null]]);
  });

  it('(나) 영어 화면: 여러 파일 작업은 「First line 파일 · N」(한글 파일 이름도 그대로), 파일 하나는 번역층이 「First line N」', async () => {
    const { app } = await makeApp();
    // 한글 파일 이름(사전 낱말 「가공」이 든 이름) — 번역층이 파일 이름을 옮기지 않는지
    expect(await app.openFiles([textFile('가공 본.nc', MAIN), textFile('O1001.nc', SUB)])).toBe(true);
    window.opencadApp!.setPanelTab('tools');
    await until(() => rows().length === 2);
    expect(rows().map((r) => r[0])).toEqual(['처음 나온 줄 가공 본.nc · 4', '처음 나온 줄 O1001.nc · 2']);
    // 언어를 바꾸면 앱이 패널을 다시 그린다(속성은 data-i18n-keep — 번역층 밖)
    await toEnglish();
    await until(() => rows()[0]?.[0]?.startsWith('First line') === true);
    expect(rows()).toEqual([
      ['First line 가공 본.nc · 4', 'title'],
      ['First line O1001.nc · 2', 'title'],
    ]);
    // 절삭 범위 몫(한글 없는 수·단위)은 옮길 것이 없어 그대로 붙는다
    expect(trs()[1]!.title).toBe(`First line O1001.nc · 2${RANGE}`);
    expect(await app.openFile(textFile('one.nc', ONE))).toBe(true);
    window.opencadApp!.setPanelTab('tools');
    await until(() => rows().length === 1 && rows()[0]![0] === 'First line 2');
    expect(rows()).toEqual([['First line 2', null]]);
  });
});
