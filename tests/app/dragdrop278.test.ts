// @vitest-environment jsdom
/**
 * 278차: 끌어 놓기(파일 드롭) 견딤 다시 보기 — 254차(drag-drop254) 뒤에 남은 꼴. 감사 표는 .runtime/r278/progress.md와 같은 번호
 * (G 파일이 아닌 끌기 · N 끌기 끝과 깜빡임 · M 여러 파일 · R 열지 못하는 것 · B 다른 일 중). jsdom에는 DragEvent·DataTransfer가 없어
 * types·files·dropEffect만 든 가짜를 사건에 붙여 창으로 보낸다(파일 끝에 앱이 단 창 듣개·바꾼 전역을 지운다).
 * - 고친 것: G8 링크·글을 고르기 칸(select — 재생 속도·정보 탭·깎기 탭)에 놓으면 막지 않아 브라우저가 그 주소로 옮겨 연 문서를 잃던 것
 *   (파일이 아닌 끌기를 그대로 두는 판정이 키보드 몫 isEditableTarget을 그대로 써 select를 글 받는 칸으로 봄),
 *   N6 끄는 동안 앞 열기가 끝나 앱이 초점을 옮기면(focusin — 254차가 남은 덮개를 걷으려 둔 듣개) 끌어 놓기 덮개가 걷히고 끌기가 이어져도 다시 뜨지 않던 것.
 * - 굳힘(지킴): 글 칸 글 넣기·앱 안 링크 끌기, 칸 사이 깜빡임 0, 여러 파일 판단 띠(주 프로그램·잇지 않은 파일), Files인데 파일 0·이진 여럿,
 *   펼친 메뉴·깎기 계산 중 놓기, 끌기를 시작하는 코드 0(정적 글).
 * 해석은 워커와 같은 길(parseForView)을 바로 부르는 가짜 손님(254차 꼴 — 한 번 붙잡을 수 있게), 깎기 워커는 답하지 않는 가짜(계산 중으로 남음).
 * 기다림은 마감 시간 안 조건(ci-guard 13번), 어긴 것은 목록 전체를 한 번에 단언한다.
 */
import { File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ctl = vi.hoisted(() => ({
  /** 다음 해석 한 번을 이 약속이 풀릴 때까지 붙잡는다 */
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
import { useSimTimers } from './sim-timers';

// 262차(CI): 깎기 탭을 켠 앱이 기다리는 장면 올리기 시계를 시험 끝에 비우고 파일 끝 뒤에는 걸지 않는다(공용 규칙 18번)
useSimTimers();

const PROGRAM_A = 'G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20\nG1 Y10\nG0 Z5\nM30\n';
const PROGRAM_B = 'G21 G90 G17\nT2 M6\nS1200 M3\nG0 X0 Y0 Z5\nG1 Z-2 F80\nG1 X15 Y8\nG0 Z5\nM30\n';
const PANEL = `<?xml version="1.0" encoding="utf-8"?>
<pgi>
 <panel length="400" width="300" thickness="18" name="p" quantity="1">
  <pocket length="80" width="60" depth="6" direction="z-" cornerRadius="0" angle="0" centerX="100" centerY="150" centerZ="0" enable="1" order="1"/>
  <hole x="100" y="150" z="0" diameter="10" depth="12" direction="z-" enable="1" order="2"/>
 </panel>
</pgi>
`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1]);
const enc = new TextEncoder();
const nodeFile = (name: string, body: string | Uint8Array): File =>
  new NodeFile([(typeof body === 'string' ? enc.encode(body) : body) as Uint8Array<ArrayBuffer>], name) as unknown as File;

type Drag = Event & { readonly dataTransfer: { types: string[]; files: File[]; dropEffect: string } };
const FILES = ['Files'];
const LINK = ['text/uri-list', 'text/plain'];
const TEXT = ['text/plain'];
/** 가짜 끌기 사건을 target에서 보낸다(버블) */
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
const noticeText = (): string => document.querySelector('[data-notice="job"]')?.textContent ?? '';
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 5000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}

// 깎기 워커(답하지 않는다 — 켜면 계산 중으로 남는다)
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  terminated = false;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {
    FakeWorker.made.push(this);
  }
  postMessage(): void {}
  terminate(): void {
    this.terminated = true;
  }
}
const simWorkers = (): FakeWorker[] => FakeWorker.made.filter((w) => w.opts.name === 'opencad-nc-sim');

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

/** 앱이 창에 단 듣개(시험 끝에 뗀다 — 앞 시험의 앱이 놓기를 함께 받지 않게) */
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
  // 앱이 기다리지 않고 받는 조각·첫 열기가 기다리는 해석기·코어(가짜)를 미리 받아 둔다(ci-guard 5번 — 254차 꼴)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/shortcuts');
  await import('../../src/app/notices');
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
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.made = [];
  ctl.gate = null;
  ctl.opened = [];
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  for (const [type, fn, opts] of added.splice(0)) window.removeEventListener(type, fn, opts);
  ctl.gate = null;
  FakeWorker.made = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('(가) 파일이 아닌 끌기', () => {
  it('G8(고침) 링크·글을 고르기 칸(select)에 놓아도 브라우저 기본 동작(그 주소로 옮김 — 연 문서를 잃음)을 막고 놓지 못함 — G7 글 칸 글 넣기는 그대로, G4 앱 안 링크를 3D 보기에 놓아도 막음', async () => {
    const app = await withDocA();
    const bad: string[] = [];
    const selects = [...document.querySelectorAll<HTMLSelectElement>('#app select')];
    if (!selects.length) bad.push('시험 틀: 고르기 칸 0');
    for (const sel of selects)
      for (const types of [LINK, TEXT]) {
        const evs = (['dragenter', 'dragover', 'drop'] as const).map((t) => drag(t, sel, types));
        const free = evs.filter((e) => !e.defaultPrevented).map((e) => e.type);
        if (free.length) bad.push(`G8 ${sel.getAttribute('aria-label')} ${types[0]}: 막지 않음 ${free.join('·')}`);
        if (evs[1]!.dataTransfer.dropEffect !== 'none') bad.push(`G8 ${sel.getAttribute('aria-label')} ${types[0]}: dropEffect ${evs[1]!.dataTransfer.dropEffect}`);
      }
    // G7: 글을 받는 칸(코드 찾기 search·숫자 칸 number)은 글 넣기 그대로
    app.openFind();
    const search = document.querySelector<HTMLInputElement>('input[type=search]');
    const num = document.createElement('input');
    num.type = 'number';
    document.getElementById('app')!.append(num);
    if (!search) bad.push('시험 틀: 코드 찾기 칸 없음');
    for (const el of [search, num]) {
      if (!el) continue;
      const evs = (['dragenter', 'dragover', 'drop'] as const).map((t) => drag(t, el, TEXT));
      if (evs.some((e) => e.defaultPrevented)) bad.push(`G7 ${el.type}: 글 넣기를 막음`);
    }
    // G4: 앱 안 링크(제목 막대 a href)를 끌어 3D 보기에 놓음
    const links = [...document.querySelectorAll<HTMLAnchorElement>('.titlebar a[href]')];
    if (!links.length) bad.push('시험 틀: 제목 막대 링크 0');
    for (const a of links) {
      const evs = [drag('dragenter', canvas(), LINK, [], a), drag('dragover', canvas(), LINK), drag('drop', canvas(), LINK)];
      if (evs.some((e) => !e.defaultPrevented)) bad.push(`G4 ${a.getAttribute('aria-label')}: 3D 보기에 놓기를 막지 않음`);
    }
    if (!mask().hidden) bad.push('파일이 아닌 끌기에 덮개가 뜸');
    await new Promise((r) => setTimeout(r, 20));
    if (app.state().docName !== 'a.nc' || ctl.opened.join() !== 'a.nc') bad.push(`앞 문서·열기가 바뀜: ${app.state().docName} · ${ctl.opened.join()}`);
    if (app.state().error) bad.push(`오류 알림: ${app.state().error}`);
    expect([bad, uncaught]).toEqual([[], []]);
  });
});

describe('(나) 끌기 끝과 깜빡임', () => {
  it('N1·N2(지킴) 파일을 끌어 아이 칸을 차례로 지나 내려갔다 올라와도 덮개는 한 번 떠 그대로(깜빡임 0), 창 밖으로 나가면 걷히고 다시 들어오면 다시 뜬다', () => {
    makeApp();
    const bad: string[] = [];
    const kids = [zone(), ...zone().querySelectorAll<HTMLElement>('*')].slice(0, 6);
    const path = [...kids, ...kids.slice(0, -1).reverse()];
    drag('dragenter', path[0]!);
    if (mask().hidden) bad.push('들어와도 덮개 없음');
    for (let i = 1; i < path.length; i++) {
      // 브라우저 차례: 새 칸 dragenter → 옛 칸 dragleave → 새 칸 dragover
      drag('dragenter', path[i]!, FILES, [], path[i - 1]!);
      if (mask().hidden) bad.push(`${i} enter 뒤 걷힘`);
      drag('dragleave', path[i - 1]!, FILES, [], path[i]!);
      if (mask().hidden) bad.push(`${i} 옛 칸 leave 뒤 걷힘(깜빡임)`);
      drag('dragover', path[i]!);
      if (mask().hidden) bad.push(`${i} over 뒤 걷힘`);
    }
    drag('dragleave', path.at(-1)!);
    if (!mask().hidden) bad.push('창 밖으로 나가도 남음');
    drag('dragenter', zone());
    if (mask().hidden) bad.push('다시 들어와도 덮개 없음');
    drag('dragleave', zone());
    expect([path.length, bad, uncaught]).toEqual([11, [], []]);
  });

  it('N6(고침) 앞 파일을 여는 사이 다른 파일을 끌어 오면, 앞 열기가 끝나 앱이 초점을 3D 보기로 옮겨도(focusin) 끌기가 이어지는 동안 덮개가 다시 보이고 놓으면 걷히며 나중 파일이 열린다', async () => {
    const app = makeApp();
    const bad: string[] = [];
    let release = (): void => {};
    ctl.gate = new Promise<void>((r) => (release = r));
    dropFiles(zone(), [nodeFile('a.nc', PROGRAM_A)]);
    expect(await until(() => ctl.opened.length === 1 && app.state().busy)).toBe(true);
    // 여는 중 덮개 밖(제목 막대 — 작업 영역은 inert)으로 둘째 파일을 끌어 옴
    const bar = document.querySelector<HTMLElement>('.titlebar')!;
    drag('dragenter', bar);
    if (mask().hidden) bad.push('끌어 와도 덮개 없음');
    let moved = 0;
    const count = (): void => void moved++;
    document.addEventListener('focusin', count);
    release();
    const opened = await until(() => app.state().docName === 'a.nc' && idle(app));
    document.removeEventListener('focusin', count);
    if (!opened || !moved) bad.push(`시험 틀: 앞 열기 ${opened} · 초점 옮김 ${moved}`);
    // 끌기는 이어진다(제목 막대 위 — 새 칸 경계를 넘지 않음)
    drag('dragover', bar);
    if (mask().hidden) bad.push('N6: 앞 열기가 초점을 옮긴 뒤 끌기가 이어져도(dragover) 덮개가 걷힌 채');
    drag('dragover', bar);
    const done = drag('drop', bar, FILES, [nodeFile('b.nc', PROGRAM_B)]);
    if (!mask().hidden) bad.push('놓은 뒤 덮개 남음');
    if (!(await until(() => app.state().docName === 'b.nc' && idle(app)))) bad.push(`나중 파일이 열리지 않음: ${app.state().docName}`);
    if (!mask().hidden) bad.push('열린 뒤 덮개 남음');
    expect([done.defaultPrevented, ctl.opened, bad, uncaught]).toEqual([true, ['a.nc', 'b.nc'], [], []]);
  });
});

describe('(다) 여러 파일', () => {
  it('M2·M3(지킴) 서로 부르지 않는 G 코드 둘·판재 파일 둘을 놓으면 판단 띠가 무엇을 주 프로그램으로 열었는지(잇지 않은 파일 수까지) 알린다', async () => {
    const app = makeApp();
    const bad: string[] = [];
    dropFiles(zone(), [nodeFile('a.nc', PROGRAM_A), nodeFile('b.nc', PROGRAM_B)]);
    if (!(await until(() => !!app.state().jobFiles && idle(app)))) bad.push('G 코드 둘이 열리지 않음');
    const gcode = [app.state().docName, app.state().jobFiles, noticeText()];
    dropFiles(canvas(), [nodeFile('p1.pgi', PANEL), nodeFile('p2.pgi', PANEL)]);
    if (!(await until(() => app.state().docName === 'p1.pgi' && idle(app)))) bad.push(`판재 둘이 열리지 않음: ${app.state().docName} · ${app.state().error}`);
    const panel = [app.state().docName, app.state().jobFiles, noticeText()];
    if (!String(gcode[2]).includes('파일 2개를 한 작업으로 읽었습니다') || !String(gcode[2]).includes('주 프로그램 a.nc')) bad.push(`M2 띠: ${gcode[2]}`);
    if (!String(panel[2]).includes('파일 1개를 한 작업으로 읽었습니다') || !String(panel[2]).includes('주 프로그램 p1.pgi') || !String(panel[2]).includes('잇지 않은 파일 1개')) bad.push(`M3 띠: ${panel[2]}`);
    expect([gcode.slice(0, 2), panel.slice(0, 2), mask().hidden, bad, uncaught]).toEqual([['a.nc', ['a.nc', 'b.nc']], ['p1.pgi', ['p1.pgi']], true, [], []]);
  });
});

describe('(라) 열지 못하는 것', () => {
  it('R4·R3(지킴) Files 형식인데 파일이 없는 놓기(다른 앱의 파일 약속)는 아무것도 열지 않고 덮개를 걷고, 이진 파일 여럿은 이미 있는 이진 알림 — 앞 문서 그대로·던짐 0', async () => {
    const app = await withDocA();
    const bad: string[] = [];
    drag('dragenter', canvas());
    if (mask().hidden) bad.push('끌어 와도 덮개 없음');
    const empty = drag('drop', canvas(), FILES, []);
    await new Promise((r) => setTimeout(r, 20));
    if (!mask().hidden) bad.push('R4: 파일 없는 놓기 뒤 덮개 남음');
    if (!empty.defaultPrevented) bad.push('R4: 기본 동작을 막지 않음');
    if (app.state().error || ctl.opened.length !== 1) bad.push(`R4: 오류·열기 ${app.state().error} · ${ctl.opened.join()}`);
    dropFiles(canvas(), [nodeFile('p1.png', PNG), nodeFile('p2.png', PNG)]);
    if (!(await until(() => idle(app) && !!app.state().error?.includes('p1.png, p2.png')))) bad.push(`R3: 알림 ${app.state().error}`);
    else if (!app.state().error!.includes(BINARY_MESSAGE)) bad.push(`R3: 이진 알림이 아님 ${app.state().error}`);
    expect([app.state().docName, ctl.opened, mask().hidden, bad, uncaught]).toEqual(['a.nc', ['a.nc'], true, [], []]);
  });
});

describe('(마) 다른 일 중 놓기', () => {
  it('B7·B4(지킴) 깎기 계산 중 열지 못한 놓기(이진)면 깎기 그대로, 펼친 메뉴·깎기 계산 중 새 파일을 놓으면 메뉴는 닫히고 앞 깎기 워커는 끝나 새 문서로 다시 계산', async () => {
    const app = await withDocA();
    const bad: string[] = [];
    await app.setSim(true);
    if (!(await until(() => !!app.state().sim?.computing))) bad.push(`시험 틀: 깎기 계산 중 아님 ${JSON.stringify(app.state().sim)}`);
    const first = simWorkers()[0];
    dropFiles(canvas(), [nodeFile('pic.png', PNG)]);
    if (!(await until(() => idle(app) && !!app.state().error?.includes('pic.png')))) bad.push(`B7: 이진 알림 ${app.state().error}`);
    const kept = [simWorkers().length, first?.terminated, app.state().sim?.on, app.state().docName];
    const menuBtn = document.querySelector<HTMLButtonElement>('.menu-wrap > button[aria-haspopup="menu"]:not([disabled])');
    menuBtn?.click();
    const opened = menuBtn?.getAttribute('aria-expanded');
    dropFiles(canvas(), [nodeFile('b.nc', PROGRAM_B)]);
    if (!(await until(() => app.state().docName === 'b.nc' && idle(app)))) bad.push(`새 파일이 열리지 않음: ${app.state().docName}`);
    const after = [simWorkers().length, first?.terminated, simWorkers()[1]?.terminated, app.state().sim?.on, app.state().sim?.computing];
    expect([kept, opened, menuBtn?.getAttribute('aria-expanded'), after, mask().hidden, bad, uncaught]).toEqual([
      [1, false, true, 'a.nc'],
      'true',
      'false',
      [2, true, false, true, true],
      true,
      [],
      [],
    ]);
  });
});

describe('정적 글', () => {
  it('끌기·놓기 듣개는 app.ts bindDrop 넷뿐이고 앱 안에서 끌기를 시작하는 코드(draggable·dragstart·dragend)는 0 — 앱 안 끌기는 브라우저 기본(링크·고른 글)뿐이라 G 꼴이 모두다', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.ts')) files.push(p);
      }
    };
    walk('src');
    const listen: string[] = [];
    const start: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/addEventListener\(\s*'(drag[a-z]*|drop)'/g)) listen.push(`${f}:${m[1]}`);
      if (/draggable|'dragstart'|'dragend'/.test(text)) start.push(f);
    }
    expect([files.length > 50, listen.sort(), start]).toEqual([true, ['src/app/app.ts:dragenter', 'src/app/app.ts:dragleave', 'src/app/app.ts:dragover', 'src/app/app.ts:drop'], []]);
  });
});
