// @vitest-environment jsdom
/**
 * 254차: 파일 끌어 놓기 견딤 — 창 어디에나 파일을 끌어 놓아 여는 길(app.ts bindDrop)이 실제 사용에서 끊기거나 엇나갈 때(가짜 끌기 사건 — jsdom에는 DragEvent·DataTransfer가 없다)
 * (가) 끌어 놓기 덮개(.dropmask)가 끌기가 끝난 뒤 남지 않고, 남았으면 누름·창 blur에 걷히며, (나) 파일이 아닌 것(링크·그림)을 입력 칸 밖에 놓으면 브라우저 기본 동작(그 주소로 옮김 —
 * 연 프로그램을 잃음)을 막고 입력 칸에 글을 놓는 기본 동작은 그대로, (다) 여러 파일·폴더·0바이트·앱이 열지 않는 종류는 이미 있는 꼴(제목 = 주 프로그램·「읽지 않은 파일」·
 * 열기 실패 알림)로 끝나고 앞 문서는 그대로, 여는 중·대화 상자·재생 중 놓기는 나중 것이 이기며, (라) 덮개는 화면 읽기·키보드에 닿지 않는다.
 * 감사 표는 .runtime/r254/progress.md와 같은 번호(D 끌기 끝·N 파일 아닌 끌기·M 여러 파일·R 다른 일 중·A 접근성).
 * - 고친 것: 끄는 동안 포인터 밑 칸이 지워지면 그 칸의 dragleave가 창에 오지 않아 셈(depth)이 남고 덮개가 남던 것(D7 — 마지막으로 들어간 칸을 떠날 때 걷음),
 *   창 blur·누름이 덮개를 걷지 않던 것(D4·D9 — 이미 있는 듣개에), 파일이 아닌 끌기를 막지 않던 것(N1·N2).
 * 실제 앱(jsdom·가짜 뷰어)·해석은 워커와 같은 길(parseForView)을 바로 부르는 가짜 손님(job.test 꼴 — 한 번 붙잡아 둘 수 있게). 내용은 Node File(jsdom Blob에는 arrayBuffer가 없다).
 * 기다림은 마감 시간 안 조건(ci-guard 13번), 가짜(matchMedia·ResizeObserver·rAF)는 시험마다 처음 꼴로.
 */
import { File as NodeFile } from 'node:buffer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ctl = vi.hoisted(() => ({
  /** 다음 해석 한 번을 이 약속이 풀릴 때까지 붙잡는다(여는 중 덮개 — R1) */
  gate: null as Promise<void> | null,
  /** 해석한 이름(차례) */
  opened: [] as string[],
}));

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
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
      ctl.opened.push(name);
      const gate = ctl.gate;
      ctl.gate = null;
      if (gate) await gate;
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
import { BINARY_MESSAGE } from '../../src/app/format';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const PROGRAM_A = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
const PROGRAM_B = 'G21 G90 G17\nT2 M6\nS1200 M3\nG0 X0 Y0 Z5\nG1 Z-2 F80\nG1 X15 Y8\nG0 Z5\nM30\n';
const MAIN = '%\nO1000 (MAIN)\nG21 G17 G90 G54\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nM98 P1001\nM98 P1002\nG0 Z50\nM30\n%\n';
const SUB_A = '%\nO1001\nG1 Z-1 F100\nG1 X20 Y0\nG0 Z5\nM99\n%\n';
const SUB_B = '%\nO1002\nG1 Z-1 F100\nG1 X0 Y20\nG0 Z5\nM99\n%\n';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1]);
const enc = new TextEncoder();
const nodeFile = (name: string, body: string | Uint8Array): File =>
  new NodeFile([(typeof body === 'string' ? enc.encode(body) : body) as Uint8Array<ArrayBuffer>], name) as unknown as File;
/** 폴더를 놓으면 files에 드는 항목 — 크기 0·종류 빈 글, 읽으면 거절(Chrome NotFoundError 꼴) */
function folder(name: string): File {
  const gone = (): Promise<ArrayBuffer> => Promise.reject(new DOMException('A requested file or directory could not be found at the time an operation was processed.', 'NotFoundError'));
  return Object.assign(new NodeFile([], name), { arrayBuffer: gone, slice: () => ({ arrayBuffer: gone }) }) as unknown as File;
}

type Drag = Event & { readonly dataTransfer: { types: string[]; files: File[]; dropEffect: string } };
const FILES = ['Files'];
const LINK = ['text/uri-list', 'text/plain'];
const IMAGE = ['text/html', 'text/uri-list'];
/** 가짜 끌기 사건을 target에서 보낸다(버블 — 떼어진 칸에서 보내면 창에 닿지 않는다: 브라우저와 같다) */
function drag(type: 'dragenter' | 'dragover' | 'dragleave' | 'drop', target: EventTarget, types: string[] = FILES, files: File[] = [], relatedTarget: EventTarget | null = null): Drag {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { types, files, dropEffect: 'copy' } });
  Object.defineProperty(ev, 'relatedTarget', { value: relatedTarget });
  target.dispatchEvent(ev);
  return ev as Drag;
}
/** 파일을 끌어 와 target에 놓는다(enter → over → drop) */
function dropFiles(target: EventTarget, files: File[]): Drag {
  drag('dragenter', target);
  drag('dragover', target);
  return drag('drop', target, FILES, files);
}

const mask = (): HTMLElement => document.querySelector<HTMLElement>('.dropmask')!;
const zone = (): HTMLElement => document.querySelector<HTMLElement>('.dropzone')!;
const canvas = (): HTMLCanvasElement => fake.FakeViewer.last!.canvas;
const idle = (app: NcViewerApp): boolean => !app.state().busy;
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 5000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

/** 앱이 창에 단 듣개(시험 끝에 뗀다 — 앞 시험의 앱이 놓기·키를 함께 받지 않게) */
const added: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = [];
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  // bind는 겹친 꼴의 마지막(워커 사건 이름)만 남기니 글 이름 꼴로
  const add = window.addEventListener.bind(window) as (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) => void;
  const record = (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions): void => {
    if (fn) added.push([type, fn, opts]);
    add(type, fn, opts);
  };
  if (!vi.isMockFunction(window.addEventListener)) vi.spyOn(window, 'addEventListener').mockImplementation(record as unknown as typeof window.addEventListener);
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
/** 앱을 세우고 문서 A를 끌어 놓아 연다 */
async function withDocA(): Promise<NcViewerApp> {
  const app = makeApp();
  dropFiles(zone(), [nodeFile('a.nc', PROGRAM_A)]);
  expect(await until(() => app.state().docName === 'a.nc' && idle(app))).toBe(true);
  return app;
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번 — 240·253차 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  // 첫 열기가 기다리는 해석기·코어(가짜)도(1회 고치기 전 — 첫 시험의 열기가 2초 마감을 넘었다)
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
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  // 프레임은 돌리지 않는다(재생은 켜 둔 채로만 — 보는 길은 약속으로 끝난다)
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  ctl.gate = null;
  ctl.opened = [];
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('(가) 덮개 — 끌기가 끝나면 걷힌다', () => {
  it('D1·D2·D3(지킴) 칸 사이를 옮겨도 덮개는 그대로, 창 밖으로 나가거나 Esc로 취소하면(지금 칸 dragleave) 걷히고, 파일을 놓으면 걷히고 열린다', async () => {
    const app = makeApp();
    const icon = zone().querySelector<HTMLElement>('.dz-icon')!;
    // hidden은 lib.dom에서 boolean | 'until-found'
    const seen: (boolean | string)[] = [];
    const enter = drag('dragenter', zone());
    seen.push(mask().hidden);
    // 새 칸 dragenter 다음에 옛 칸 dragleave(브라우저 차례)
    drag('dragenter', icon, FILES, [], zone());
    drag('dragleave', zone(), FILES, [], icon);
    seen.push(mask().hidden);
    drag('dragleave', icon);
    seen.push(mask().hidden);
    // Esc 취소: 사양대로 지금 칸에 dragleave 하나
    drag('dragenter', icon);
    seen.push(mask().hidden);
    drag('dragleave', icon);
    seen.push(mask().hidden);
    const over = drag('dragover', zone());
    const drop = dropFiles(icon, [nodeFile('a.nc', PROGRAM_A)]);
    seen.push(mask().hidden);
    expect(await until(() => app.state().docName === 'a.nc' && idle(app))).toBe(true);
    expect([seen, enter.defaultPrevented, over.defaultPrevented, over.dataTransfer.dropEffect, drop.defaultPrevented, ctl.opened, uncaught]).toEqual([
      [false, false, true, false, true, true],
      true,
      true,
      'copy',
      true,
      ['a.nc'],
      [],
    ]);
  });

  it('D7(고침) 끄는 동안 포인터 밑 칸이 지워지면(알림 닫힘·다시 그린 칸 — 그 칸의 dragleave는 창에 오지 않는다) 창 밖으로 나갈 때 덮개가 걷히고, 다음 끌기도 그대로', async () => {
    const app = await withDocA();
    const root = document.getElementById('app')!;
    // 지워질 칸(알림 상자 자리 흉내)
    const gone = document.createElement('div');
    root.append(gone);
    drag('dragenter', gone);
    const shown = !mask().hidden;
    gone.remove();
    drag('dragenter', root, FILES, [], gone);
    drag('dragleave', gone, FILES, [], root);
    drag('dragleave', root);
    const after = mask().hidden;
    // 다음 끌기: 다시 보이고 놓으면 걷힘
    drag('dragenter', canvas());
    const again = !mask().hidden;
    drag('drop', canvas(), FILES, [nodeFile('b.nc', PROGRAM_B)]);
    expect(await until(() => app.state().docName === 'b.nc' && idle(app))).toBe(true);
    expect([shown, after, again, mask().hidden, uncaught]).toEqual([true, true, true, true, []]);
  });

  it('D4(고침) 끄는 중 Alt/⌘+Tab으로 창이 초점을 잃으면(끝 사건 없이) 덮개가 걷히고, 다시 들어오면 다시 보인다', () => {
    makeApp();
    drag('dragenter', zone());
    const shown = !mask().hidden;
    window.dispatchEvent(new Event('blur'));
    const after = mask().hidden;
    drag('dragenter', zone());
    const again = !mask().hidden;
    drag('dragleave', zone());
    expect([shown, after, again, mask().hidden, uncaught]).toEqual([true, true, true, true, []]);
  });

  it('D9(고침) 끝 사건을 받지 못해 남은 덮개는 끝난 뒤 첫 누름에 걷힌다(덮개는 pointer-events none — 누름은 밑 칸으로 가고 그 칸 동작은 그대로)', () => {
    makeApp();
    // dragleave를 덜 보내는 브라우저 흉내: 들어온 뒤 아무 끝 사건 없음
    drag('dragenter', zone());
    const shown = !mask().hidden;
    const press = new Event('pointerdown', { bubbles: true, cancelable: true });
    document.querySelector<HTMLElement>('.statusbar')!.dispatchEvent(press);
    expect([shown, mask().hidden, press.defaultPrevented, uncaught]).toEqual([true, true, false, []]);
  });
});

describe('(나) 파일이 아닌 끌기', () => {
  it('N1·N2(고침) 다른 페이지의 링크·그림을 3D 보기·시작 화면에 놓으면 기본 동작(그 주소로 옮김)을 막고 「놓지 못함」(dropEffect none) — 덮개 없음·연 문서 그대로', async () => {
    const app = await withDocA();
    const evs = [...(['dragenter', 'dragover', 'drop'] as const).map((t) => drag(t, canvas(), LINK)), ...(['dragenter', 'dragover', 'drop'] as const).map((t) => drag(t, canvas(), IMAGE))];
    const masked = !mask().hidden;
    await new Promise((r) => setTimeout(r, 20));
    expect([evs.map((e) => e.defaultPrevented), evs[1]!.dataTransfer.dropEffect, evs[4]!.dataTransfer.dropEffect, masked, app.state().docName, ctl.opened, uncaught]).toEqual([
      [true, true, true, true, true, true],
      'none',
      'none',
      false,
      'a.nc',
      ['a.nc'],
      [],
    ]);
    // 시작 화면(문서 없음)에서도
    makeApp();
    const start = (['dragenter', 'dragover', 'drop'] as const).map((t) => drag(t, zone(), IMAGE));
    expect([start.map((e) => e.defaultPrevented), mask().hidden]).toEqual([[true, true, true], true]);
  });

  it('N3(지킴) 글을 코드 찾기 칸에 놓는 기본 동작(글 넣기)은 막지 않는다', async () => {
    const app = await withDocA();
    app.openFind();
    const input = document.querySelector<HTMLInputElement>('input[type=search]')!;
    const evs = (['dragenter', 'dragover', 'drop'] as const).map((t) => drag(t, input, ['text/plain']));
    expect([input.getAttribute('aria-label'), evs.map((e) => e.defaultPrevented), evs[1]!.dataTransfer.dropEffect, mask().hidden]).toEqual(['코드에서 찾기', [false, false, false], 'copy', true]);
  });
});

describe('(다) 여러 파일·폴더·0바이트·안 여는 종류', () => {
  it('M1(지킴) 부프로그램 · 주 프로그램 · 부프로그램 차례로 놓아도 주 프로그램(남이 부르지 않고 M30)이 문서 이름(제목 막대)이고 한 작업 — 덮개 걷힘', async () => {
    const app = makeApp();
    dropFiles(zone(), [nodeFile('O1001.nc', SUB_A), nodeFile('main.nc', MAIN), nodeFile('O1002.nc', SUB_B)]);
    expect(await until(() => !!app.state().jobFiles && idle(app))).toBe(true);
    const title = document.querySelector('.titlebar')?.textContent ?? '';
    expect([app.state().docName, app.state().jobFiles, title.includes('main.nc'), mask().hidden, uncaught]).toEqual(['main.nc', ['main.nc', 'O1001.nc', 'O1002.nc'], true, true, []]);
  });

  it('M2·M4(지킴) 폴더·그림이 섞이면 「읽지 않은 파일」 알림으로 빼고 나머지를 한 작업으로', async () => {
    const app = makeApp();
    dropFiles(zone(), [folder('progs'), nodeFile('pic.png', PNG), nodeFile('main.nc', MAIN), nodeFile('O1001.nc', SUB_A)]);
    expect(await until(() => !!app.state().jobFiles && idle(app))).toBe(true);
    const text = document.body.textContent ?? '';
    expect([app.state().jobFiles, text.includes('읽지 않은 파일'), text.includes('progs, pic.png'), mask().hidden, uncaught]).toEqual([['main.nc', 'O1001.nc'], true, true, true, []]);
  });

  it('M3·M5·M6(지킴) 앞 문서 A를 연 채 폴더 하나·0바이트 .nc·그림을 놓으면 이미 있는 열기 실패 알림으로 끝나고 A 그대로', async () => {
    const app = await withDocA();
    const got: (string | null)[] = [];
    for (const f of [folder('progs'), nodeFile('e.nc', ''), nodeFile('pic.png', PNG)]) {
      const before = ctl.opened.length;
      dropFiles(canvas(), [f]);
      expect(await until(() => idle(app) && !!app.state().error?.includes(f.name))).toBe(true);
      got.push(app.state().error, app.state().docName, String(ctl.opened.length - before), String(mask().hidden));
    }
    expect(got[0]).toContain('파일을 읽지 못했습니다(');
    expect(got[8]).toContain(BINARY_MESSAGE);
    expect([got[1], got[3], got[5], got[7], got[9], got[11], got[2], got[6], got[10], uncaught]).toEqual(['a.nc', 'true', 'a.nc', 'true', 'a.nc', 'true', '0', '1', '0', []]);
  });
});

describe('(4) 다른 일 중 놓기', () => {
  it('R1(지킴) 여는 중(덮개) 또 놓으면 나중에 놓은 파일이 이기고 여는 중 덮개·끌기 덮개가 남지 않는다', async () => {
    const app = makeApp();
    let release = (): void => {};
    ctl.gate = new Promise<void>((r) => (release = r));
    dropFiles(zone(), [nodeFile('a.nc', PROGRAM_A)]);
    expect(await until(() => ctl.opened.length === 1 && app.state().busy)).toBe(true);
    dropFiles(document.body, [nodeFile('b.nc', PROGRAM_B)]);
    expect(await until(() => app.state().docName === 'b.nc' && idle(app))).toBe(true);
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect([app.state().docName, idle(app), mask().hidden, ctl.opened, uncaught]).toEqual(['b.nc', true, true, ['a.nc', 'b.nc'], []]);
  });

  it('R3·R6(지킴) 키보드 단축키 창을 연 채·재생 중 놓으면 새 문서가 열리고 재생은 멈추며 창은 그대로(글은 단축키 표 — 문서 값 없음)', async () => {
    const app = await withDocA();
    app.togglePlay();
    const playing = app.state().playing;
    (app as unknown as { openShortcuts(): void }).openShortcuts();
    expect(await until(() => !!document.querySelector('.sc-box'))).toBe(true);
    const box = document.querySelector<HTMLElement>('.sc-box')!;
    dropFiles(box, [nodeFile('b.nc', PROGRAM_B)]);
    expect(await until(() => app.state().docName === 'b.nc' && idle(app))).toBe(true);
    expect([playing, app.state().playing, box.isConnected, box.textContent?.includes('a.nc'), mask().hidden, uncaught]).toEqual([true, false, true, false, true, []]);
  });
});

describe('(라) 덮개 접근성', () => {
  it('A1(지킴) 덮개는 aria-hidden이고 초점을 받는 자손이 없다(키보드·화면 읽기에 닿지 않음 — inert 없이도)', () => {
    makeApp();
    drag('dragenter', zone());
    const m = mask();
    expect([m.hidden, m.getAttribute('aria-hidden'), m.querySelectorAll('a, button, input, select, textarea, [tabindex]').length]).toEqual([false, 'true', 0]);
  });
});
