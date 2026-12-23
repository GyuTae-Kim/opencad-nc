// @vitest-environment jsdom
/**
 * 297차: 빈 상태 견딤 — 파일 없음(첫 화면)·0바이트·주석만·이동 0(설정 줄만)·공백 줄만·공구 0(T 없이 이동)·쓰이지 않은 공구(머리 주석의 공구 목록에만)·
 * 깎기 0(급속뿐)·가공 0 판재(판만)·찾기 0·측정 점 0·최근 문서 0에서 화면이 무엇을 보이는지. 번호(E1~E17)는 .runtime/r297/progress.md (A) 표와 같다.
 * (가) 보이는 글·풍선 글·aria 글·칸 값에 뜻 없는 값(NaN·undefined·null·-0·Infinity, 없는 줄 「줄 0」·「0번 줄」)이 없고, 보이는 표·목록이 머리만 남지 않으며,
 *     보이는 패널 탭 몸통이 비지 않는다
 * (나) 내용이 있어야 하는 일(재생·한 걸음·여기까지 그리기·측정·찾기 다음·PNG 저장·깎기 켜기·보기 맞추기·키)이 예외·처리 안 된 거절 없이 끔(disabled·숨김)이나
 *     알림(셈 글·알림 상자)이고, 빈 것을 누른 일이 고른 것을 말없이 지우지 않는다
 * (다) 0바이트·주석만·이동 0·공백만 파일은 덮개가 걷히고 시작 화면 오류 칸(role=alert)에 「이름: 까닭」, 문서가 열린 채면 알림 상자 — 앞 문서는 그대로(241차 ①′)
 * (라) 빈 상태 글은 보이는 글(aria-hidden 밖)이고 네 언어 사전에 있다
 * (마) 빈 → 내용 있음(문서 열기·찾기 글 고침·최근 문서 생김)이면 안내 글이 사라지고 보통 화면으로
 * 고친 것(E8): 공구 표에서 이동이 없는 공구 줄(머리 주석의 공구 목록에만 있는 공구 등)의 풍선 글이 「처음 나온 줄 0」(없는 줄)이고 누르는 꼴이었으며, 누르면 고른 줄·강조를
 * 말없이 지웠다 — 그 줄은 「이동 없음」(있는 원문)·누르는 꼴 없음·누름이 아무것도 바꾸지 않는다(이동이 있는 줄은 그대로 — (바)).
 * 어긴 것은 목록 전체를 메시지로 낸다. 깎기 탭을 그리므로 맨 위에서 useSimTimers()(18번 — sim-timers262), 전역 가짜는 시험마다·오류 듣개는 파일 끝에 되돌린다
 * (파일 끝 시계는 setupFiles — 19번). 해석은 워커와 같은 길(parseForView), 깎기 워커는 아무 일도 하지 않는 칸. 기다림은 조건과 마감 시간으로(13번).
 */
import { File as NodeFile } from 'node:buffer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    static last: FakeViewer | null = null;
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
    current: unknown = null;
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
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
    }
    get measurePointCount(): number {
      return 0;
    }
    get scene(): unknown {
      return this.current;
    }
    setScene(s: unknown): void {
      this.current = s;
    }
    handleKey(): boolean {
      return false;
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
    async open(name: string, data: ArrayBuffer, opts: unknown) {
      return parseForView(name, new Uint8Array(data), (opts ?? {}) as object);
    }
    cancel(): void {}
  }
  return { ParseWorkerClient };
});

import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

useSimTimers();

// ───────────────────────── 빈 상태 입력 ─────────────────────────
/** E7 공구 0: T 없이 절삭 */
const NO_TOOL = 'G21 G90 G17\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y0\nG1 X20 Y10\nG0 Z5\nM30\n';
/** E8 쓰이지 않은 공구: 머리 주석 공구 목록의 T9는 이동이 없다(emitter 「주석·공구 정의에만 있고 쓰이지 않은 공구」 — 이동 0·처음 나온 줄 없음) */
const UNUSED = '(T1 D=6. FLAT END MILL)\n(T9 D=10. FLAT END MILL)\nG21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y0\nG1 X20 Y10\nG0 Z5\nM30\n';
/** E9 깎기 0: 급속뿐 */
const RAPID_ONLY = 'G21 G90\nG0 X0 Y0 Z5\nG0 X20 Y10 Z5\nG0 X40 Y0\nM30\n';
/** E10 가공 0 판재: 판(WerkStck)만 */
const PANEL_EMPTY = '[H\nVERSION="4.0 Alpha"\n_BSX=300\n_BSY=200\n_BSZ=19\n\n<100 \\WerkStck\\\nLA="300"\nBR="200"\nDI="19"\n!\n';
/** E2~E5 거절되는 빈 파일 — 이름·내용·까닭 */
const NO_PATH = '그릴 공구 경로를 찾지 못했습니다. 이동 명령(G0·G1·L 등)이 없는 프로그램일 수 있습니다.';
const EMPTY_FILES: { id: string; label: string; name: string; text: string; reason: string }[] = [
  { id: 'E2', label: '0바이트', name: 'empty.nc', text: '', reason: '빈 파일입니다.' },
  { id: 'E3', label: '주석만', name: 'comments.nc', text: '%\n(PROGRAM NOTE)\n; only comments here\n(END)\n%\n', reason: NO_PATH },
  { id: 'E4', label: '이동 0(설정 줄만)', name: 'setup.nc', text: 'G21 G90 G17\nG54\nM5\nM30\n', reason: NO_PATH },
  { id: 'E5', label: '공백 줄만', name: 'blank.nc', text: '\n   \n\t\n\n', reason: NO_PATH },
];
/** 첫 화면 상태 막대 안내 */
const STATUS_EMPTY = '파일을 열면 형식·단위·크기·이동 수·읽은 시간이 여기에 보입니다.';
/** (라) 빈 상태 글 — 네 언어 사전에 있어야 한다 */
const EMPTY_TEXTS = [
  '빈 파일입니다.',
  NO_PATH,
  STATUS_EMPTY,
  '없음',
  '이동 없음',
  '공구 정보가 없습니다.',
  '가공이 없습니다.',
  '변수가 없습니다.',
  '경고가 없습니다.',
  '최근 문서를 모두 지웠습니다.',
  '측정: 잴 시작점을 누르십시오',
];

// ───────────────────────── 화면 글 감사 ─────────────────────────
/** (가) 뜻 없는 값 */
const MEANINGLESS: [string, RegExp][] = [
  ['NaN', /\bNaN\b/],
  ['undefined', /\bundefined\b/],
  ['null', /\bnull\b/],
  ['Infinity', /\bInfinity\b|∞/],
  ['-0', /(?<![\w.,])-0(?:[.,]0+)?(?![\d.,])/],
  ['없는 줄', /줄 0(?![\d.,])|(?<![\d.,])0번 줄|줄 -\d/],
];
const ATTRS = ['title', 'aria-label', 'aria-valuetext', 'aria-description', 'placeholder'];
/** 보이지 않는 칸(hidden 조상)과 파일 글인 코드 목록(프로그램 줄)은 건너뛴다 */
const skipped = (el: Element): boolean => !!el.closest('[hidden], .code-list, template, script, style');
/** 지금 보이는 글·풍선 글·aria 글·칸 값 */
function screenTexts(): string[] {
  const out: string[] = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const t = n.textContent?.trim();
    if (t && n.parentElement && !skipped(n.parentElement)) out.push(t);
  }
  for (const el of document.body.querySelectorAll('*')) {
    if (skipped(el)) continue;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v) out.push(`[${a}] ${v}`);
    }
    if (el instanceof HTMLInputElement && el.type !== 'hidden' && el.value) out.push(`[value] ${el.value}`);
  }
  return out;
}
/** (가) 지금 화면 전체: 뜻 없는 값, 머리만 남은 표·목록, 빈 패널 몸통 */
function audit(where: string, bad: string[]): void {
  for (const t of screenTexts()) for (const [kind, re] of MEANINGLESS) if (re.test(t)) bad.push(`${where}: (가) ${kind} 「${t.slice(0, 120)}」`);
  for (const t of document.querySelectorAll('table')) if (!skipped(t) && !t.querySelector('tbody tr')) bad.push(`${where}: (가) 머리만 남은 표 「${t.querySelector('thead')?.textContent ?? ''}」`);
  for (const l of document.querySelectorAll('ul.warn-list, ul.recent-list')) if (!skipped(l) && !l.children.length) bad.push(`${where}: (가) 빈 목록 ${l.className}`);
  const body = document.querySelector<HTMLElement>('.panel-body');
  if (body && !skipped(body) && body.dataset.tab !== 'code' && !body.textContent?.trim()) bad.push(`${where}: (가) 빈 패널 몸통(${body.dataset.tab})`);
}
/** (라) 글이 보이는 마디에 있는지(숨김·aria-hidden 밖) */
const reachable = (el: Element | null): boolean => !!el && !el.closest('[hidden], [aria-hidden="true"]') && !!el.textContent?.trim();

// ───────────────────────── 앱 ─────────────────────────
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const text = (sel: string): string => document.querySelector(sel)?.textContent ?? '';
const shown = (sel: string): HTMLElement | null => {
  const el = document.querySelector<HTMLElement>(sel);
  return el && !el.closest('[hidden]') ? el : null;
};
const toastText = (kind = ''): string => [...document.querySelectorAll(`.toast${kind}`)].map((t) => t.textContent ?? '').join(' | ');
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
type Tools = Record<string, { el: HTMLButtonElement; needsDoc: boolean }>;
const toolsOf = (app: NcViewerApp): Tools => (app as unknown as { tools: Tools }).tools;
/** (나) 문서가 있어야 하는 막대 버튼 가운데 끄지 않은 것 */
const liveDocTools = (app: NcViewerApp): string[] =>
  Object.entries(toolsOf(app))
    .filter(([, t]) => t.needsDoc && !t.el.disabled)
    .map(([k]) => k);
const key = (init: KeyboardEventInit): boolean => document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
const enter = (el: HTMLElement): boolean => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
const click = (el: Element): boolean => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));

/** 패널 탭마다 그려 (가)를 본다 — 깎기 탭은 깎기 조각을 받아 상태 글이 생길 때까지 */
async function tour(where: string, bad: string[]): Promise<void> {
  const body = (): HTMLElement => document.querySelector<HTMLElement>('.panel-body')!;
  const tabs = [...document.querySelectorAll<HTMLElement>('.panel-tabs .panel-tab')].map((b) => b.dataset.tab!);
  for (const k of tabs) {
    window.opencadApp!.setPanelTab(k);
    const ok = await until(() => {
      const b = body();
      if (b.dataset.tab !== k || /불러오는 중/.test(b.textContent ?? '')) return false;
      if (k === 'code') return !!b.querySelector('.code-list');
      if (k === 'sim') return !!b.querySelector('.sim-status');
      return !!b.textContent?.trim();
    });
    if (!ok) bad.push(`${where} ${k} 탭: 몸통이 비었거나 불러오는 중에 멈춤 「${body().textContent?.trim().slice(0, 80) ?? ''}」`);
    audit(`${where} ${k} 탭`, bad);
  }
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 깎기 워커 대신: 아무 일도 하지 않는다(이 시험은 깎기 계산을 보지 않는다) */
class IdleWorker {
  onmessage: unknown = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  postMessage(): void {}
  terminate(): void {}
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  localStorage.clear();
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
  // 프레임은 돌리지 않는다(이 시험이 보는 길은 프레임 없이 끝난다)
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', IdleWorker);
  uncaught.length = 0;
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('297차 빈 상태 — 첫 화면·빈 파일', () => {
  it('E1 파일 없음: 안내 글이 보이고, 문서가 있어야 하는 일은 끔·조용한 되돌림(예외 0)이며, 문서를 열면 보통 화면으로(가)(나)(라)(마)', async () => {
    const bad: string[] = [];
    const app = makeApp();
    expect(await until(() => app.state().ready)).toBe(true);
    audit('E1 첫 화면', bad);
    // (라) 상태 막대 안내·시작 카드가 보이는 글, 최근 문서 0이면 카드째 숨김(E15 — 머리만 남지 않음)
    if (!reachable(shown('.st-main')) || text('.st-main') !== STATUS_EMPTY) bad.push(`E1 상태 막대 안내 「${text('.st-main')}」`);
    if (!shown('.start .dropzone')) bad.push('E1 시작 화면 열기 칸이 보이지 않음');
    if (shown('.recent')) bad.push('E15 최근 문서 0인데 카드가 보임');
    // (나) 문서가 있어야 하는 막대 버튼은 끔, 재생은 숨김(E14·E16)
    const live = liveDocTools(app);
    if (live.length) bad.push(`E1 문서 없이 켜진 막대 버튼: ${live.join(', ')}`);
    if (shown('.toolbar [aria-label="재생"]') || shown('.play-strip')) bad.push('E1 문서 없이 재생 단추·띠가 보임');
    // (나) 키·부름: 예외·처리 안 된 거절 0, 상태 그대로
    const before = JSON.stringify(app.state());
    for (const init of [{ key: ' ' }, { key: 'f' }, { key: '1' }, { key: 'F7' }, { key: 'ArrowRight' }, { key: 'ArrowDown' }, { key: 'Escape' }, { key: 'f', ctrlKey: true }, { key: 'g', ctrlKey: true }])
      try {
        key(init);
      } catch (e) {
        bad.push(`E1 키 ${JSON.stringify(init)}: 던짐 ${(e as Error).message}`);
      }
    try {
      app.togglePlay();
      app.stepMove(1);
      app.stepMove(-1);
      app.seek(0);
      app.drawToLine(0);
      app.stepLine(1);
      app.openFind(true);
      app.toggleMeasure(true);
      app.fitItems(['x']);
      app.selectLine(2);
      app.setHighlight(['x']);
      await app.savePng();
    } catch (e) {
      bad.push(`E1 부름: 던짐 ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, 0));
    if (JSON.stringify(app.state()) !== before) bad.push(`E1 문서 없이 상태가 바뀜 ${before} → ${JSON.stringify(app.state())}`);
    if (toastText('.error')) bad.push(`E1 문서 없이 오류 알림 「${toastText('.error')}」`);
    // (마) 문서를 열면 안내 글이 사라지고 막대 버튼이 켜진다
    expect(await app.openBuffer('part.nc', bytes(NO_TOOL))).toBe(true);
    if (text('.st-main') === STATUS_EMPTY || shown('.start')) bad.push(`E1(마) 문서를 연 뒤에도 첫 화면 안내 「${text('.st-main')}」`);
    const off = Object.entries(toolsOf(app))
      .filter(([, t]) => t.needsDoc && t.el.disabled)
      .map(([k]) => k);
    if (off.length) bad.push(`E1(마) 문서를 연 뒤에도 꺼진 막대 버튼: ${off.join(', ')}`);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  for (const c of EMPTY_FILES)
    it(`${c.id} ${c.label}: 덮개가 걷히고 시작 화면 오류 칸(role=alert)에 「이름: 까닭」 — 그 뒤 문서를 열면 오류 칸이 사라진다(가)(다)(라)(마)`, async () => {
      const bad: string[] = [];
      const app = makeApp();
      const ok = await app.openBuffer(c.name, bytes(c.text));
      await new Promise((r) => setTimeout(r, 0));
      const st = app.state();
      const err = shown('.start-error');
      if (ok !== false || st.docName !== null) bad.push(`${c.id} 열림 ${ok} · 문서 ${st.docName}`);
      // (다) 진행 표시가 걷히고(덮개·busy), 시작 화면 그대로, 3D 보기 숨김, 알림 없는 빈 화면이 아님
      if (st.busy || !document.querySelector<HTMLElement>('.busy')!.hidden) bad.push(`${c.id} 덮개가 남음`);
      if (!shown('.start') || shown('.view')) bad.push(`${c.id} 시작 화면이 아니거나 3D 보기가 보임`);
      if (!err || err.getAttribute('role') !== 'alert' || !reachable(err)) bad.push(`${c.id} 오류 칸이 보이지 않거나 role=alert가 아님`);
      else if (!text('.start-error').startsWith(`${c.name}: ${c.reason}`)) bad.push(`${c.id} 오류 칸 글 「${text('.start-error')}」이 「${c.name}: ${c.reason}」로 시작하지 않음`);
      const live = liveDocTools(app);
      if (live.length) bad.push(`${c.id} 빈 파일 뒤 켜진 막대 버튼: ${live.join(', ')}`);
      audit(`${c.id} ${c.label}`, bad);
      // (마) 다음 문서를 열면 오류 칸이 사라진다
      expect(await app.openBuffer('part.nc', bytes(NO_TOOL))).toBe(true);
      if (shown('.start-error')) bad.push(`${c.id}(마) 문서를 연 뒤에도 오류 칸 「${text('.start-error')}」`);
      expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
    });

  it('E6 문서가 열린 채 빈 파일·주석만 파일: 알림 상자(role=alert)에 「이름: 까닭」, 앞 문서·덮개·패널은 그대로 쓸 수 있다(다)', async () => {
    const bad: string[] = [];
    const app = makeApp();
    expect(await app.openBuffer('part.nc', bytes(NO_TOOL))).toBe(true);
    for (const c of [EMPTY_FILES[0]!, EMPTY_FILES[1]!]) {
      const ok = await app.openBuffer(c.name, bytes(c.text));
      await new Promise((r) => setTimeout(r, 0));
      const t = [...document.querySelectorAll<HTMLElement>('.toast.error')].find((x) => x.textContent?.includes(c.name));
      if (ok !== false || app.state().docName !== 'part.nc' || app.state().busy) bad.push(`E6 ${c.label}: 열림 ${ok} · 문서 ${app.state().docName} · 덮개 ${app.state().busy}`);
      if (!t || !reachable(t) || t.closest('[role="alert"]') === null) bad.push(`E6 ${c.label}: 알림 상자 없음 「${toastText()}」`);
      else if (!t.textContent!.includes(c.reason)) bad.push(`E6 ${c.label}: 알림 글 「${t.textContent}」에 「${c.reason}」 없음`);
    }
    audit('E6', bad);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('E15 최근 문서: 0이면 카드째 숨기고, 열면 보이며, 모두 지우면 다시 숨기고 알린다(가)(라)(마)', async () => {
    const bad: string[] = [];
    const app = makeApp();
    expect(await until(() => app.state().ready)).toBe(true);
    if (shown('.recent')) bad.push('E15 처음 0인데 카드가 보임');
    const f = new NodeFile([new TextEncoder().encode(NO_TOOL)], 'part.nc') as unknown as File;
    expect(await app.openFile(f)).toBe(true);
    if (!(await until(() => document.querySelectorAll('.recent-list .recent-item').length === 1 && !document.querySelector<HTMLElement>('.recent')!.hidden))) bad.push('E15(마) 연 뒤 최근 문서 카드·줄이 없음');
    click(document.querySelector('.recent-clear')!);
    if (!(await until(() => document.querySelector<HTMLElement>('.recent')!.hidden && toastText().includes('최근 문서를 모두 지웠습니다.')))) bad.push(`E15 모두 지운 뒤 카드 숨김·알림 없음 「${toastText()}」`);
    if (document.querySelectorAll('.recent-list .recent-item').length) bad.push('E15 모두 지운 뒤 줄이 남음');
    audit('E15', bad);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });
});

describe('297차 빈 상태 — 열린 문서의 빈 목록', () => {
  it('E7·E11·E12·E13 공구 0 문서: 패널 탭마다 뜻 없는 값 0, 찾기 0은 「없음」(다음 찾기도 예외 없이 그대로)·글을 고치면 셈, 측정 점 0은 안내와 「다시 재기」 끔', async () => {
    const bad: string[] = [];
    const app = makeApp();
    expect(await app.openBuffer('notool.nc', bytes(NO_TOOL))).toBe(true);
    app.togglePanel(true);
    await tour('E7 공구 0', bad);
    window.opencadApp!.setPanelTab('tools');
    expect(await until(() => !!document.querySelector('.panel-body table.tools tbody tr'))).toBe(true);
    const label = document.querySelector('.panel-body table.tools tbody tr')?.children[2]?.textContent;
    if (label !== '공구 없음') bad.push(`E7 공구 탭 첫 줄 번호 칸 「${label}」(「공구 없음」이어야)`);
    window.opencadApp!.setPanelTab('info');
    expect(await until(() => /경고/.test(text('.panel-body')))).toBe(true);
    if (!text('.panel-body').includes('경고가 없습니다.')) bad.push('E11 경고 0 안내 없음');

    // E12 찾기 0: 셈 칸(aria-live) 「없음」, 다음 찾기도 예외 없이 그대로(고른 줄 그대로), 글을 고치면 셈 글로
    app.openFind();
    const input = document.querySelector<HTMLInputElement>('.code-search input')!;
    const count = (): HTMLElement => document.querySelector<HTMLElement>('.find-count')!;
    app.selectLine(3);
    input.value = 'T5';
    enter(input);
    if (count().textContent !== '없음' || count().getAttribute('aria-live') !== 'polite' || !reachable(count())) bad.push(`E12 찾기 0 셈 칸 「${count().textContent}」`);
    enter(input);
    enter(input);
    if (count().textContent !== '없음' || app.state().selLine !== 3) bad.push(`E12 찾기 0에서 다음 찾기: 셈 「${count().textContent}」 · 고른 줄 ${app.state().selLine}(3이어야)`);
    audit('E12 찾기 0', bad);
    input.value = 'G1';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    enter(input);
    if (!/^\d+\/\d+$/.test(count().textContent ?? '')) bad.push(`E12(마) 글을 고친 뒤 셈 「${count().textContent}」`);

    // E13 측정 점 0: 측정 띠 안내, 「다시 재기」 끔
    app.toggleMeasure(true);
    expect(await until(() => app.measuring && !document.querySelector<HTMLElement>('.measure-bar')!.hidden)).toBe(true);
    const bar = document.querySelector<HTMLElement>('.measure-bar')!;
    if (bar.hidden || !reachable(bar.querySelector('.mb-text')) || !text('.mb-text').startsWith('측정: 잴 시작점을 누르십시오')) bad.push(`E13 측정 띠 안내 「${text('.mb-text')}」`);
    // 「다시 재기」(app.ts measureClear) — 측정 도구 조각이 그 앞에 넣는 끌어온 점·방향 잠금 단추(점 0이면 숨김)가 아니라 그 단추를 고른다
    const clear = bar.querySelector<HTMLButtonElement>('.mb-btn[title="찍은 점과 결과 지우기"]');
    if (!clear || !clear.disabled) bad.push(`E13 점 0인데 「다시 재기」가 ${clear ? '켜짐' : '없음'}`);
    const shownActs = [...bar.querySelectorAll<HTMLButtonElement>('.mb-btn')].filter((b) => !b.hidden && !b.disabled).map((b) => b.title);
    if (shownActs.join() !== '측정 끝내기') bad.push(`E13 점 0에서 보이고 켜진 측정 띠 단추 [${shownActs.join(', ')}](「측정 끝내기」 하나여야)`);
    audit('E13 측정 점 0', bad);
    app.toggleMeasure(false);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('E8 쓰이지 않은 공구: 이동이 없는 공구 줄은 없는 줄(「처음 나온 줄 0」)을 보이지 않고 누르는 꼴이 아니며, 누름이 고른 줄·강조를 지우지 않는다 — 이동이 있는 줄은 그대로(가)(나)(바)', async () => {
    const bad: string[] = [];
    const app = makeApp();
    expect(await app.openBuffer('unused.nc', bytes(UNUSED))).toBe(true);
    app.togglePanel(true);
    await tour('E8 쓰이지 않은 공구', bad);
    window.opencadApp!.setPanelTab('tools');
    const row = (n: string): HTMLTableRowElement | undefined => [...document.querySelectorAll<HTMLTableRowElement>('.panel-body table.tools tbody tr')].find((r) => r.children[2]?.textContent === n);
    expect(await until(() => !!row('T9'))).toBe(true);
    const t9 = row('T9');
    const t1 = row('T1');
    if (!t9 || !t1) bad.push(`E8 공구 줄 T1·T9가 없음 — ${[...document.querySelectorAll('.panel-body table.tools tbody tr')].map((r) => r.children[2]?.textContent).join(', ')}`);
    else {
      if (t9.classList.contains('clickable')) bad.push('E8 이동 없는 T9 줄이 누르는 꼴(clickable)');
      if (t9.title !== '이동 없음') bad.push(`E8 이동 없는 T9 줄 풍선 글 「${t9.title}」(「이동 없음」이어야)`);
      // (바) 이동이 있는 T1 줄은 그대로: 누르는 꼴·처음 나온 줄 1 이상
      if (!t1.classList.contains('clickable') || !/^처음 나온 줄 [1-9]\d*/.test(t1.title)) bad.push(`E8(바) T1 줄 꼴 「${t1.className}」·「${t1.title}」`);
    }
    // (나) 고른 줄·강조를 둔 채 이동 없는 공구 줄을 누르면 아무것도 바뀌지 않는다
    app.selectLine(4);
    app.setHighlight(['nc-cut-1']);
    const t9b = row('T9');
    if (t9b) {
      click(t9b);
      t9b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }));
      const d = app.doc!;
      if (d.selLine !== 4 || d.highlight.join() !== 'nc-cut-1') bad.push(`E8 이동 없는 T9 줄 누름이 고른 것을 바꿈: 고른 줄 4 → ${d.selLine}, 강조 nc-cut-1 → [${d.highlight.join(', ')}]`);
    }
    // (바) 이동이 있는 T1 줄 누름은 그대로 그 공구 경로 강조·첫 이동 줄 고르기
    const t1b = row('T1');
    if (t1b) {
      app.setHighlight([]);
      click(t1b);
      const d = app.doc!;
      if (!d.highlight.length || d.selLine < 0) bad.push(`E8(바) T1 줄 누름: 강조 [${d.highlight.join(', ')}] · 고른 줄 ${d.selLine}`);
    }
    audit('E8 공구 탭', bad);
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('E9 깎기 0(급속뿐)·E10 가공 0 판재: 패널 탭마다 뜻 없는 값 0, 깎기 탭은 「시뮬레이션하지 않음」 까닭, 켜면 알림(예외 0)', async () => {
    const bad: string[] = [];
    for (const [id, name, src, why, tabs] of [
      ['E9', 'rapid.nc', RAPID_ONLY, '절삭 이동(이송·원호·드릴)이 없어 시뮬레이션할 것이 없습니다.', {}],
      ['E10', 'board.mpr', PANEL_EMPTY, '판 윗면에서 위→아래로 깎는 가공이 없어 시뮬레이션할 것이 없습니다.', { ops: '가공이 없습니다.', vars: '변수가 없습니다.' }],
    ] as const) {
      const app = makeApp();
      expect(await app.openBuffer(name, bytes(src))).toBe(true);
      app.togglePanel(true);
      await tour(`${id} ${name}`, bad);
      for (const [k, want] of Object.entries(tabs as Record<string, string>)) {
        window.opencadApp!.setPanelTab(k);
        expect(await until(() => text('.panel-body').includes(want))).toBe(true);
        const p = [...document.querySelectorAll('.panel-body p.empty')].find((x) => x.textContent === want) ?? null;
        if (!reachable(p)) bad.push(`${id} ${k} 탭 안내 「${want}」가 보이는 글이 아님 — 「${text('.panel-body').slice(0, 80)}」`);
      }
      window.opencadApp!.setPanelTab('sim');
      expect(await until(() => !!document.querySelector('.panel-body .sim-block'))).toBe(true);
      if (!text('.panel-body .sim-block').includes(why)) bad.push(`${id} 깎기 탭 까닭 「${text('.panel-body .sim-block')}」`);
      await app.setSim(true);
      if (!(await until(() => toastText().includes(`시뮬레이션하지 않음 — ${why}`)))) bad.push(`${id} 깎기를 켜도 까닭 알림 없음 「${toastText()}」`);
      audit(`${id} 깎기 켬`, bad);
      await app.setSim(false);
    }
    expect([...bad, ...uncaught], [...bad, ...uncaught].join('\n')).toEqual([]);
  });

  it('(라) 빈 상태 글은 네 언어 사전에 모두 있다(한국어가 남지 않음)', async () => {
    const catalogs: Record<string, Record<string, string>> = {
      en: (await import('../../site/locales/en.json')).default,
      ja: (await import('../../site/locales/ja.json')).default,
      'zh-CN': (await import('../../site/locales/zh-CN.json')).default,
      de: (await import('../../site/locales/de.json')).default,
    };
    const missing: string[] = [];
    for (const [lang, cat] of Object.entries(catalogs)) for (const k of EMPTY_TEXTS) if (!cat[k] || /[가-힣]/.test(cat[k])) missing.push(`${lang}: 「${k}」`);
    expect(missing, missing.join('\n')).toEqual([]);
  });
});
