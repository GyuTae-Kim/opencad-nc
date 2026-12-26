// @vitest-environment jsdom
/**
 * 320차: 위치 알림(WCAG 2.4.8 — AAA, 어김이 아닌 판단 거리) — 인지 장애·화면 낭독기·확대 사용자는 화면 한 부분만 보며 지금 자리를 잃기 쉽다.
 * 「지금 어느 문서·어느 탭·어느 줄·어느 깊이(하위 프로그램·사이클·반복)」가 화면과 보조 기술에 드러나는지. 감사 표는 .runtime/r320/location-table.md.
 * - (가)(라) 소스 글 표(LOC_SITES): src/app 코드 줄의 위치 자리(document.title 쓰기·aria-current·aria-selected·lineLabel 부름)가 모두 표에 있고 표의 줄이 모두 있다.
 * - (나)(다) 실제 앱: 하위 프로그램이 든 표본(context305·structure306과 같은 MAIN·SUB — 새 큰 표본 없음)을 여러 파일 작업과 한 파일로 열고 한 걸음으로
 *   부프로그램 안에 들어가면 지금 줄이 코드 목록 aria-current(하나)·재생 칸·재생 띠·상태 막대 글로, 지금 탭이 aria-selected·탭 몸통 이름으로,
 *   재생이 aria-pressed로 닿고 문서 제목이 문서를 따라온다. 깊이: 여러 파일이면 줄 글에 부프로그램 파일 이름(D1 — 부른 쪽은 없음, 판단 거리 「깊이 일부」),
 *   한 파일이면 「줄 N」만(D2 — 판단 거리 「깊이 모름」, 부르기 깊이 빵 부스러기는 해석기 이동 표가 바뀌는 결정 거리)이라 그 꼴을 고정한다.
 * - (B) Node 판 한곳: 워크플로 여섯 setup-node가 모두 `node-version-file: .nvmrc`(checkout 뒤)이고 .nvmrc는 22(판 올리기는 사람이 정함) —
 *   로컬 시험은 Node 24, CI는 22라 src·tests·scripts·tools·site에 Node 23·24에만 있는 이름이 없어야 한다(로컬 통과·CI 실패의 씨앗).
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), rAF는 손으로 돌리는 줄, 기다림은 마감 시간 안 조건(ci-guard 13번),
 * 맡은 조각은 미리 받는다(5번), 깎기 탭 시계는 useSimTimers(18번), 스텁은 파일 끝에 되돌린다(19번).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePoints: number[][] = [];
    measureTrackPoints: number[][] = [];
    measureHoverSnap: unknown = null;
    measureHoverLock: unknown = null;
    measureInferenceLock: unknown = null;
    measureLabelRect = null;
    keyboardCursor: unknown = null;
    viewCubeRect = null;
    viewCubeSize = 112;
    gridVisible = true;
    viewCubeVisible = true;
    axesVisible = true;
    section = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      this.canvas.setAttribute('aria-label', '3D 보기');
      wrap.append(this.canvas);
      host.append(wrap);
      // 앱이 부르는 나머지(setScene·highlight·setMarker…)는 아무 일도 하지 않는다
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    get measurePointCount(): number {
      return 0;
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    handleKey(): boolean {
      return false;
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
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      return parseForView(
        name,
        new Uint8Array(data.slice(0)),
        (opts ?? {}) as object,
        () => {},
        extra.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) })),
      );
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { APP_TITLE, NcViewerApp } from '../../src/app/app';
import { jobLineOf } from '../../src/app/doc';
import { loadPanelInfo } from '../../src/app/panel';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 앱이 깎기 조각을 받을 수 있어 시험 끝에 그 시계를 비운다(ci-guard 18번 — 깎기는 켜지 않는다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const SELF = 'tests/app/location320.test.ts';
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
/** context305·structure306과 같은 주 프로그램·부프로그램(M98 P1001 → O1001) */
const MAIN = `%\nO1000 (MAIN)\nG21 G17 G90 G54\nT1 M6\nG0 X0 Y0 Z5\nM98 P1001\nG0 X100 Y0\nM30\n%\n`;
const SUB = `%\nO1001 (SUB)\nG1 Z-1 F100\nG1 X20 Y10\nG0 Z5\nM99\n%\n`;
/** 같은 두 프로그램을 한 파일에(주 프로그램 M30 뒤 O1001 블록) */
const ONE = `${MAIN.slice(0, MAIN.lastIndexOf('%\n'))}${SUB.slice(2)}`;
// job.test와 같은 꼴(jsdom 22 Blob에는 arrayBuffer가 없다)
const file = (name: string, text: string): File => {
  const bytes = new TextEncoder().encode(text);
  return { name, size: bytes.length, slice: () => ({ arrayBuffer: async () => bytes.slice().buffer }), arrayBuffer: async () => bytes.slice().buffer } as unknown as File;
};

// ───────────────────────── (가)(라) 소스 글 표 ─────────────────────────

/** [자리(location-table.md 번호), 파일, 코드 줄 조각, 그 조각이 든 코드 줄 수, 알려 주는 것] */
type Site = readonly [id: string, file: string, snip: string, n: number, what: string];
const LOC_SITES: readonly Site[] = [
  ['L1', 'src/app/app.ts', 'document.title = `${isolateText(d.name)} - ${APP_TITLE}`', 1, '문서를 열면 「파일 이름 - 앱 이름」(328차 — 방향 글자가 든 이름은 가둠)'],
  ['L1', 'src/app/i18n.ts', 'document.title = titleText(titleSource)', 2, '언어를 바꾸면 앱 이름 꼬리만 옮김(235차)'],
  ['L3', 'src/app/panel.ts', "'aria-selected': on ? 'true' : 'false'", 1, '지금 탭'],
  ['L4', 'src/app/panel.ts', "lineLabel(this.doc, info.line) : ['전체 경로']", 1, '패널 재생 칸 줄'],
  ['L6', 'src/app/app.ts', 'lineLabel(this.doc, info.line) : []', 1, '재생 띠 줄'],
  ['L7', 'src/app/panel-late.ts', "el.setAttribute('aria-current', String(at === (doc.selLine >= 0 ? doc.selLine : (play?.line ?? -1))))", 1, '코드 목록 지금 줄(173차 — 615차: 줄을 고치는 동안은 읽은 결과의 줄 번호로)'],
  ['L9', 'src/app/edit-ui.ts', "el.setAttribute('aria-current', 'true');", 1, '고치고 있는 줄(615차)'],
  ['L8', 'src/app/doc-late.ts', 'lineLabel(d, d.selLine)', 2, '상태 막대·패널 아래 띠의 고른 줄'],
  ['L9', 'src/app/panel-info.ts', "'aria-current': cur ? 'true' : null", 1, '공구 표 지금 줄(174차)'],
  ['L9', 'src/app/panel-info.ts', "'aria-current': sel ? 'true' : null", 1, '판재 가공 표 지금 줄(174차)'],
  // 575차 견주기 탭: 목록의 지금 차이와 줄 이름(연 문서의 줄 — 목록·두 프로그램의 줄)
  ['L10', 'src/app/compare-ui.ts', "el.setAttribute('aria-current', 'true')", 1, '견주기 목록의 지금 차이'],
  ['L10', 'src/app/compare-ui.ts', "el.removeAttribute('aria-current')", 1, '견주기 목록의 다른 차이'],
  ['L10', 'src/app/shape-ui.ts', "el.setAttribute('aria-current', 'true')", 1, '깎은 모양이 다른 곳 목록의 고른 자리(590차)'],
  ['L10', 'src/app/shape-ui.ts', "el.removeAttribute('aria-current')", 1, '깎은 모양이 다른 곳 목록의 다른 자리(590차)'],
  ['L8', 'src/app/compare-ui.ts', 'lineLabel(side ? { job: this.otherJob } : this.d, l)', 1, '견주기 탭 두 프로그램의 줄(578차 — 견준 쪽도 여러 파일 작업이면 파일 이름까지)'],
  ['L8', 'src/app/compare-ui.ts', 'lineLabel({ job: this.otherJob },', 1, '견주기 목록의 더해진 이동 줄(578차)'],
  ['L8', 'src/app/port-ui.ts', 'mixSpan(lineLabel(d, l))', 1, '작업 시트에 싣는 옮기기 점검의 줄 번호(여러 파일 작업이면 파일 이름과 함께 — 622차)'],
  ['L8', 'src/app/port-ui.ts', 'lineLabel(this.d, near)', 1, '옮기기 점검의 이동이 달라지는 자리 — 까닭이 있을 만한 앞 줄(620차)'],
  ['L8', 'src/app/compare-ui.ts', 'lineLabel(this.d, this.d.nc!.moves.line', 1, '견주기 목록의 줄'],
  // 576차: 글이 같은데 길이 다른 까닭 줄 앞의 줄 이름(같은 까닭은 「줄 3, 줄 4」로 묶음)
  ['L8', 'src/app/compare-ui.ts', "if (row) row[0] = [...row[0], ', ', ...lineLabel(this.d, la)];", 1, '견주기 까닭 줄 — 같은 까닭의 다음 줄'],
  ['L8', 'src/app/compare-ui.ts', 'else out.set(key, [lineLabel(this.d, la),', 1, '견주기 까닭 줄'],
  // 577차: 판재 견주기 목록의 줄(더해진 가공은 견준 파일의 줄 — 앞에 +)
  ['L8', 'src/app/compare-panel.ts', 'return p.a.length ? lineLabel(this.d, c.a[p.a[0]!]!.line)', 1, '판재 견주기 목록의 줄'],
  // 596차: 두 물림을 나눌 자리의 목록(고른 자리는 aria-current)과 나눈 자리의 줄
  ['L10', 'src/app/target-ui.ts', "b.setAttribute('aria-current', 'true')", 1, '나눌 자리 목록의 고른 자리'],
  ['L8', 'src/app/target-ui.ts', 'apart([lineLabel(this.fileOf(s), line),', 1, '나눈 자리의 줄(601차 — 더한 파일을 나눴으면 그 파일의 줄 번호)'],
  ['L8', 'src/app/target-ui.ts', 'const at = lineLabel(file, line);', 1, '597차 다른 자리를 깎은 물림의 줄(더한 파일이면 그 파일의 줄 번호)'],
  ['L8', 'src/app/target-ui.ts', 'lineLabel(d, r.line),', 1, '나눌 자리 목록의 줄'],
  ['L8', 'src/app/target-ui.ts', '부른 곳: ${lineLabel(d, r.call)}', 1, '나눌 자리가 부프로그램 안이면 부른 줄'],
  ['L8', 'src/app/target-ui.ts', 'at.typed !== at.line ?', 1, '이동이 없는 줄을 적었을 때 실제로 나눈 줄'],
  ['L8', 'src/app/keysnap.ts', 'lineLabel(d, line)', 1, '가상 커서 알림의 줄'],
  ['D1', 'src/app/doc.ts', 'export function lineLabel(', 1, '줄 글 — 여러 파일 작업이면 「파일 · 줄 N」, 아니면 「줄 N」(깊이 없음)'],
];
/** 위치 자리 꼴이 든 코드 줄 */
const LOC_LINE = /document\.title = |aria-current|'aria-selected'|lineLabel\(/;
/** 주석 줄(//·*·/* 로 시작)을 뺀 코드 줄 */
const codeLines = (f: string): string[] => read(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
const appFiles = (): string[] => readdirSync(join(ROOT, 'src/app')).filter((n) => n.endsWith('.ts')).sort().map((n) => `src/app/${n}`);

// ───────────────────────── 앱 ─────────────────────────
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function frame(): void {
  const now = [...frames.values()];
  frames.clear();
  for (const cb of now) cb(performance.now());
}
/** 조건을 마감 시간까지 기다린다(ci-guard 13번) */
async function until(ok: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다린 조건이 마감 안에 맞지 않음');
    frame();
    await new Promise((r) => setTimeout(r, 5));
  }
}
function makeApp(): { app: NcViewerApp; root: HTMLElement } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  return { app: new NcViewerApp(root, { recent: new RecentStore(memoryBackend()) }), root };
}
const opened = (): Promise<void> => until(() => !document.querySelector('.busy:not([hidden])'));
const text = (el: Element | null | undefined): string => (el?.textContent ?? '').trim();
/** 처음부터 한 걸음씩 — 부프로그램 안 줄에 닿으면 그 줄(이은 글의 줄, 0부터) */
function stepInto(app: NcViewerApp, inside: (line: number) => boolean): number {
  app.seek(null);
  for (let k = 0; k < 20; k++) {
    app.stepMove(1);
    const line = app.playbackInfo()?.line ?? -1;
    if (line >= 0 && inside(line)) return line;
  }
  throw new Error('한 걸음 스무 번 안에 부프로그램에 들어가지 못함');
}

/** 지금 자리가 닿는 칸마다 견줌 — 어긴 것은 bad에, 본 글은 seen에 */
function lookAt(app: NcViewerApp, root: HTMLElement, where: string, want: { line: number; label: string; ln: string; code: string; title: string }, bad: string[], seen: string[]): void {
  // 코드 목록 지금 줄: aria-current="true"는 하나, 그 줄이 재생 줄(번호 칸·줄 글)
  const cur = [...root.querySelectorAll<HTMLElement>('.code-list .vlist-row[aria-current="true"]')];
  if (cur.length !== 1) bad.push(`${where}: 코드 목록 aria-current 줄 ${cur.length}개(하나여야)`);
  const row = cur[0];
  if (row && (row.dataset.row !== String(want.line) || text(row.querySelector('.ln')) !== want.ln || text(row.querySelector('.tx')) !== want.code))
    bad.push(`${where}: aria-current 줄 ${row.dataset.row}「${text(row.querySelector('.ln'))} ${text(row.querySelector('.tx'))}」(${want.line}「${want.ln} ${want.code}」이어야)`);
  // 패널 재생 칸 줄 글
  const playLine = text(root.querySelector('.panel .play-info [data-i18n-skip]'));
  if (playLine !== want.label) bad.push(`${where}: 패널 재생 칸 줄 「${playLine}」(「${want.label}」이어야)`);
  // 상태 막대 고른 것(한 걸음은 그 줄을 고른다)
  const sel = text(root.querySelector('.statusbar .st-sel'));
  if (!sel.startsWith(want.label)) bad.push(`${where}: 상태 막대 고른 것 「${sel}」(「${want.label}」로 시작해야)`);
  // 지금 탭: aria-selected 하나, 몸통 이름 = 그 탭
  const tabs = [...root.querySelectorAll<HTMLElement>('.panel-tabs [role="tab"][aria-selected="true"]')];
  const body = root.querySelector('#panel-body');
  if (tabs.length !== 1 || tabs[0]!.dataset.tab !== 'code' || body?.getAttribute('aria-labelledby') !== tabs[0]!.id)
    bad.push(`${where}: 지금 탭 ${tabs.map((t) => t.dataset.tab).join(',')} · 몸통 이름 ${body?.getAttribute('aria-labelledby')}(코드 탭 하나·몸통 이름 그 탭이어야)`);
  // 문서 제목
  if (document.title !== want.title) bad.push(`${where}: 문서 제목 「${document.title}」(「${want.title}」이어야)`);
  seen.push(`${where} ${playLine}`);
  // 패널을 닫으면 재생 띠 줄 글·막대 시간
  app.togglePanel(false);
  const strip = root.querySelector<HTMLElement>('.play-strip');
  const stripLine = text(strip?.querySelector('.ps-line'));
  if (!strip || strip.hidden || stripLine !== want.label) bad.push(`${where}: 재생 띠 ${strip?.hidden ? '숨음' : '보임'} 줄 「${stripLine}」(보이고 「${want.label}」이어야)`);
  if (!/\d:\d/.test(strip?.querySelector('input[type="range"]')?.getAttribute('aria-valuetext') ?? '')) bad.push(`${where}: 재생 띠 막대 aria-valuetext에 시간 없음`);
  app.togglePanel(true);
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/app/sim');
  await loadPanelInfo();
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
  frames.clear();
  localStorage.clear();
});
afterEach(() => {
  frames.clear();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝: 스텁·rAF 줄을 되돌린다(ci-guard 19번 — 앱 시계는 setupFiles·useSimTimers가 비운다)
  vi.unstubAllGlobals();
  frames.clear();
});

describe('320차 위치 알림(WCAG 2.4.8 — AAA 판단 거리)', () => {
  it('(가)(라) 위치 자리 표: src/app 코드 줄의 document.title 쓰기·aria-current·aria-selected·lineLabel 부름이 모두 표에 있고 표의 줄이 모두 있다(어긴 것 전체)', () => {
    const bad: string[] = [];
    const found: string[] = [];
    for (const f of appFiles()) for (const l of codeLines(f)) if (LOC_LINE.test(l)) found.push(`${f}: ${l.trim()}`);
    for (const s of found) {
      const rows = LOC_SITES.filter(([, f, snip]) => s.startsWith(`${f}: `) && s.includes(snip));
      if (rows.length !== 1) bad.push(`표 밖(또는 겹친) 위치 줄 ${rows.length}: ${s}`);
    }
    for (const [id, f, snip, n] of LOC_SITES) {
      const k = found.filter((s) => s.startsWith(`${f}: `) && s.includes(snip)).length;
      if (k !== n) bad.push(`${id} ${f}: 「${snip}」 줄 ${k}(표 ${n})`);
    }
    expect([found.length, bad], `위치 줄 ${found.length} · 어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([LOC_SITES.reduce((s, r) => s + r[3], 0), []]);
  });

  it('(나)(다) 부프로그램 안으로 한 걸음 — 지금 줄·탭·재생·문서 제목이 aria-current·aria-selected·aria-pressed·칸 글로 닿고, 깊이는 여러 파일이면 파일 이름(D1)·한 파일이면 「줄 N」만(D2 — 판단 거리) (어긴 것 전체)', async () => {
    const { app, root } = makeApp();
    const bad: string[] = [];
    const seen: string[] = [];
    const api = window.opencadApp!;

    // ① 여러 파일 작업: main.nc + O1001.nc
    expect(await app.openFiles([file('main.nc', MAIN), file('O1001.nc', SUB)])).toBe(true);
    await opened();
    app.togglePanel(true);
    api.setPanelTab('code');
    await until(() => !!root.querySelector('.code-list .vlist-row'));
    const job = app.doc!.job ?? null;
    const a = stepInto(app, (line) => jobLineOf(job, line)?.file === 'O1001.nc');
    const j = jobLineOf(job, a)!;
    lookAt(app, root, '여러 파일', { line: a, label: `O1001.nc · 줄 ${j.local}`, ln: String(j.local), code: SUB.split('\n')[j.local - 1]!, title: `main.nc - ${APP_TITLE}` }, bad, seen);

    // 재생 중: 도구 막대·패널 재생 단추 aria-pressed·이름(손으로 돌리는 rAF라 자리는 그대로)
    const playBtn = (app as unknown as { playBtn: HTMLButtonElement }).playBtn;
    const panelPlay = root.querySelector<HTMLElement>('.panel .play-btn');
    const pressed = (): string => `${playBtn.getAttribute('aria-pressed')}/${playBtn.getAttribute('aria-label')}/${panelPlay?.getAttribute('aria-pressed')}`;
    // 497차: 재생 단추는 이름(보이는 글)이 바뀌므로 눌림(aria-pressed)을 두지 않는다(APG 토글 단추 — 이름이 바뀌면 aria-pressed 불필요) — 상태는 이름이 알림
    if (pressed() !== 'null/재생/null') bad.push(`멈춘 채 재생 단추 ${pressed()}`);
    app.togglePlay();
    if (pressed() !== 'null/재생 멈춤/null') bad.push(`재생 중 재생 단추 ${pressed()}(null/재생 멈춤/null이어야)`);
    app.togglePlay();

    // ② 한 파일: 주 프로그램 M30 뒤 O1001 블록 — 문서 제목이 새 문서를 따라오고, 줄 글은 「줄 N」만(깊이 모름 — 판단 거리)
    expect(await app.openBuffer('one.nc', enc(ONE))).toBe(true);
    await opened();
    app.togglePanel(true);
    api.setPanelTab('code');
    const lines = ONE.split('\n');
    const head = lines.indexOf('O1001 (SUB)');
    await until(() => !!root.querySelector(`.code-list .vlist-row[data-row="${head}"]`));
    const b = stepInto(app, (line) => line > head);
    lookAt(app, root, '한 파일', { line: b, label: `줄 ${b + 1}`, ln: String(b + 1), code: lines[b]!, title: `one.nc - ${APP_TITLE}` }, bad, seen);
    // 블록 이름(O1001 머리 줄)은 코드 목록에서 거슬러 닿는다 — 깊이(부른 쪽)는 화면 어디에도 없음(D2 판단 거리)
    const headRow = root.querySelector(`.code-list .vlist-row[data-row="${head}"] .tx`);
    if (text(headRow) !== 'O1001 (SUB)') bad.push(`한 파일: 코드 목록 ${head}줄 「${text(headRow)}」(O1001 머리 줄이어야)`);

    console.info(`320차: 부프로그램 안 위치 — ${seen.join(' · ')}`);
    expect(bad, `위치 알림 어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });
});

// ───────────────────────── (B) Node 판 한곳 ─────────────────────────
/** 워크플로의 jobs: 아래 작업마다 글(주석 줄 뺌 — interrupt317 꼴) */
function jobsOf(y: string): Record<string, string> {
  const body = y.slice(y.indexOf('\njobs:\n') + 7).replace(/^\s*#.*\n/gm, '');
  const ms = [...body.matchAll(/^ {2}([\w-]+):\s*$/gm)];
  const out: Record<string, string> = {};
  ms.forEach((m, k) => (out[m[1]!] = body.slice(m.index!, ms[k + 1]?.index ?? body.length)));
  return out;
}
const stepsOf = (job: string): string[] => job.split(/\n(?=\s*- (?:name|uses|run):)/).slice(1);

/** Node 23·24에만 있는 이름(CI는 22) — 로컬 24에서 통과해도 CI 22에서 깨진다 */
const NODE24_ONLY: readonly (readonly [name: string, re: RegExp])[] = [
  ['RegExp.escape', /\bRegExp\.escape\b/],
  ['Float16Array·Math.f16round', /\bFloat16Array\b|\bMath\.f16round\b/],
  ['Error.isError', /\bError\.isError\b/],
  ['Promise.try', /\bPromise\.try\b/],
  ['Math.sumPrecise', /\bMath\.sumPrecise\b/],
  ['Uint8Array base64·hex', /\bUint8Array\.from(?:Base64|Hex)\b|\.to(?:Base64|Hex)\(\)/],
  ['using 선언', /^\s*(?:await\s+)?using\s+[A-Za-z_$][\w$]*\s*=/m],
  ['정규식 꾸밈자', /\(\?-?[ims]+(?:-[ims]+)?:/],
  ['URLPattern·import.meta.main', /\bURLPattern\b|\bimport\.meta\.main\b/],
];
const SCAN_DIRS = ['src', 'tests', 'scripts', 'tools', 'site'];

describe('320차 (B) Node 판 맞춤', () => {
  it('워크플로 setup-node 여섯 곳이 모두 checkout 뒤 `node-version-file: .nvmrc`(따로 적은 node-version 0)이고 .nvmrc는 22 — package.json engines가 있으면 같은 판(어긴 것 전체)', () => {
    const bad: string[] = [];
    const got: string[] = [];
    const nvmrc = existsSync(join(ROOT, '.nvmrc')) ? read('.nvmrc') : null;
    if (nvmrc === null) bad.push('.nvmrc 없음(판을 한곳에서 — 판 올리기는 사람이 정함)');
    else if (nvmrc !== '22\n') bad.push(`.nvmrc 「${JSON.stringify(nvmrc)}」(22 — 판을 올리지 않는다)`);
    for (const f of readdirSync(join(ROOT, '.github/workflows')).filter((n) => /\.ya?ml$/.test(n)).sort()) {
      const y = read(`.github/workflows/${f}`);
      if (/^\s*node-version:/m.test(y)) bad.push(`${f}: node-version 따로 적음 ${(y.match(/^\s*node-version:.*$/gm) ?? []).map((l) => l.trim()).join(' · ')}`);
      for (const [job, body] of Object.entries(jobsOf(y))) {
        const steps = stepsOf(body);
        const co = steps.findIndex((s) => /^\s*- uses: actions\/checkout@/.test(s));
        steps.forEach((s, k) => {
          if (!/^\s*- uses: actions\/setup-node@/.test(s)) return;
          got.push(`${f} ${job}`);
          if (!/^\s+node-version-file: \.nvmrc\s*$/m.test(s)) bad.push(`${f} ${job}: setup-node에 node-version-file: .nvmrc 없음`);
          if (co < 0 || co > k) bad.push(`${f} ${job}: setup-node가 checkout 앞(.nvmrc를 읽지 못함)`);
        });
      }
    }
    if (got.length !== 6) bad.push(`setup-node ${got.length}곳(여섯이어야): ${got.join(' · ')}`);
    const engines = (JSON.parse(read('package.json')) as { engines?: { node?: string } }).engines?.node;
    if (engines !== undefined && nvmrc !== null && !engines.includes(nvmrc.trim())) bad.push(`package.json engines.node 「${engines}」이 .nvmrc ${nvmrc.trim()}과 다름`);
    expect(bad, `Node 판 한곳 어긴 것 ${bad.length}건:\n${bad.join('\n')}`).toEqual([]);
  });

  it('src·tests·scripts·tools·site에 Node 23·24에만 있는 이름 0 — 로컬 24 통과·CI 22 실패 막기(쓴 자리 전체)', () => {
    const hits: string[] = [];
    let files = 0;
    for (const dir of SCAN_DIRS) {
      if (!existsSync(join(ROOT, dir))) continue;
      for (const rel of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
        const p = `${dir}/${rel.split('\\').join('/')}`;
        if (!/\.(?:[cm]?ts|[cm]?js)$/.test(p) || p.includes('node_modules') || p === SELF) continue;
        files++;
        const src = read(p);
        for (const [name, re] of NODE24_ONLY) if (re.test(src)) hits.push(`${p}: ${name}`);
      }
    }
    expect(files, '훑은 파일 수').toBeGreaterThan(100);
    expect(hits, `Node 23·24에만 있는 이름 ${hits.length}곳:\n${hits.join('\n')}`).toEqual([]);
  });
});
