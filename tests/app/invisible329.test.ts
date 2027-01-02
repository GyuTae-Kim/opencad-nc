// @vitest-environment jsdom
/**
 * 329차 (A) 보이지 않는 글자 감사 — 두 갈래(.runtime/r329/invisible-table.md와 같은 번호). 보이지 않는 글자는 모두 이스케이프로 적는다(ci-guard 15번 — 넓힌 글자 무리).
 * ㉠ 화면용 표시 글자가 값으로 새는지: 328차가 속성·제목 글에 붙인 FSI(U+2068)…PDI(U+2069)와 마디 짝 맞춤 글자, 파일 글 자리 표시 글자(i18n.ts mixed — 사용 영역 U+E000~)가
 *    값 — 그림 저장 내려받기 이름·최근 문서 기록(이름·열쇠)·주소·localStorage·자동 확인 상태(docName·error)·콘솔 오류 글·언어를 바꾼 뒤 다시 읽은 문서 제목 — 으로 새지 않는지.
 *    이름 속 원래 글자는 사용자 자료라 그대로이고(그림 저장 이름은 267차 safeFileName이 방향 글자를 「_」로) 앱이 더한 글자만 센다. 문서 제목은 화면 글이라 328차 가둠(isolateText) 그대로이되 겹쳐 쌓이지 않는다.
 * ㉡ 파일 이름의 보이지 않는 글자(U+200B·U+200D·U+2060·U+00AD·U+00A0·U+FEFF)가 확장자·형식 판정·최근 문서 같음·찾기 칸을 깨는지:
 *    확장자 끝(안)에 붙은 보이지 않는 글자로 내용 판별이 안 되는 프로그램을 열지 못하던 것만 고친다(payload.ts kindName — 판별에 쓰는 이름에서만 뺌, 이름은 그대로).
 *    최근 문서 같음(이름·크기 열쇠 — 보이지 않는 글자가 다르면 다른 문서)은 지금 동작 그대로(517차 — 운영 체제도 다른 파일로 둠), 찾기는 518차가 보이지 않는 글자를 건너뛰게 고쳤다.
 * - 값 자리 표(정적 셈): src/app 값 만들기 자리 줄 수와 화면용 표시 글자를 만드는 자리 — 값 자리 줄에 화면 글 함수(isolateText·mixText·mixNodes·textContent·document.title)가 들지 않는다.
 * 뷰어 코어(WebGL)는 가짜(그림은 작은 Blob), 해석 워커는 받은 요청을 진짜 해석(parseForView)으로 바로 답하는 가짜(bidi328 꼴). 기다림은 마감 시간 안 조건으로(ci-guard 13번).
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
    toBlob(_type?: unknown): Promise<Blob> {
      return Promise.resolve(new Blob(['png'], { type: 'image/png' }));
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

import { translate } from '../../site/i18n-core.mjs';
import { APP_TITLE, NcViewerApp } from '../../src/app/app';
import { isolateText } from '../../src/app/filetext';
import { installLocalization } from '../../src/app/i18n';
import { NOT_NC_MESSAGE, checkNcInput, parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { memoryBackend, type MemoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 앱을 만든 시험 파일의 장면 올리기 시계를 시험 끝에 비운다(sim-timers.ts — 이 파일은 깎기를 켜지 않지만 같은 꼴로)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 글자(모두 이스케이프) ─────────────────────────
/** 앱이 화면에만 쓰려고 더할 수 있는 글자: 가둠(U+2066~U+2069)·사용 영역 자리 글자(U+E000~U+F8FF)·너비 없는 글자·NBSP·soft hyphen·BOM */
const MARKS = /[\u00A0\u00AD\u200B-\u200D\u2060\u2066-\u2069\uFEFF\uE000-\uF8FF]/g;
const marks = (s: string): number => s.match(MARKS)?.length ?? 0;
/** 메시지용: 보이지 않는 글자·방향 글자를 이스케이프 글로(날 글자를 기록에 내지 않음) */
const show = (s: string): string =>
  s.replace(/[\u0000-\u001f\u007f-\u00A0\u00AD\u0590-\u08FF\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uE000-\uF8FF\uFEFF]/g, (c) => `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);

/** ㉠ 328차 bidi328의 이름 넷 — ① 오른쪽 글자, ② U+202E 덮어쓰기, ③ 닫지 않은 U+2067 가둠, ④ 짝 없는 U+2069 뒤 U+202E */
const SHOWN: readonly (readonly [label: string, name: string])[] = [
  ['① 아랍 글자', '\u0645\u062B\u0627\u0644.nc'],
  ['② U+202E 덮어쓰기', 'a\u202Egnp.nc'],
  ['③ 닫지 않은 U+2067', 'x\u2067y.nc'],
  ['④ 짝 없는 U+2069 뒤 U+202E', 'a\u2069\u202Eb.nc'],
];
const PROG = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
/** 그릴 것이 없는 프로그램 — 「이름: 그릴 공구 경로를 찾지 못했습니다 …」(문서가 있으면 알림 상자) */
const EMPTY = 'G21 G90\nM30\n';
/** 내용만으로는 G-code로 판별되지 않는 작은 프로그램(G·M 낱말 둘 — index.ts detectNcFormat은 셋부터) — 확장자로 연다 */
const SMALL = 'G0 X0 Y0\nG1 X10 Y5 F100\n';
/** 줄 번호 없는 Heidenhain 대화식 조각(내용 판별 꼴 BEGIN PGM·「번호 L」 없음) — 확장자 .h로 연다 */
const HFRAG = 'L X+0 Y+0 Z+5 R0 FMAX\nL Z-1 F100\nL X+20 Y+10\n';
/** 찾기: 주석 낱말 가운데 U+200B */
const FINDPROG = 'G21 G90\n(T\u200BOOL 1)\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\n(공구 바\u2060꿈)\n(\u1100\u1161\u1100\u1169\u11BC)\n\u200BN120 G0 Z5\nM30\n';
/** 518차 찾기 [친 글, 셈 글] — 고치기 전에는 주석 속 U+200B·U+2060과 풀어쓴 한글(NFD) 때문에 「없음」 */
const FINDS: [string, string][] = [
  ['TOOL', '1/1'],
  ['T\u200BOOL', '1/1'],
  ['\uFEFFtool\u00AD', '1/1'],
  ['바꿈', '1/1'],
  ['가공', '1/1'],
  ['\u1100\u1161\u1100\u1169\u11BC', '1/1'],
  ['N120', '1/1'],
  ['G1', '1/2'],
  ['TOOL 2', '없음'],
  ['\u200B', ''],
];

/** ㉡ 확장자·형식 판정: [이름, 내용, 바랄 형식 — null이면 열지 못함(NOT_NC — 확장자 없는 이름과 같게)] */
const KIND_NAMES: readonly (readonly [name: string, text: string, kind: string | null])[] = [
  ['e.nc', SMALL, 'gcode'],
  ['e.nc\u200B', SMALL, 'gcode'],
  ['e.nc\u200D', SMALL, 'gcode'],
  ['e.nc\u2060', SMALL, 'gcode'],
  ['e.nc\uFEFF', SMALL, 'gcode'],
  ['e.nc\u00A0', SMALL, 'gcode'],
  ['e.nc ', SMALL, 'gcode'],
  ['e.n\u00ADc', SMALL, 'gcode'],
  ['h.h', HFRAG, 'heidenhain'],
  ['h.h\u200B', HFRAG, 'heidenhain'],
  ['x', SMALL, null],
  ['\u200B', SMALL, null],
];
/** ㉡ 최근 문서: 같은 내용을 이 이름들로 열면(a.nc는 두 번) 기록은 이름마다 하나 — 보이지 않는 글자가 다르면 다른 문서(판단 거리 — 이름·크기 열쇠 그대로) */
const RECENT_NAMES = ['a.nc', 'a\u200D.nc', 'a.nc', 'a\u200B.nc', '\uFEFFa.nc', 'a\u00A0b.nc', '\u200B'];

// ───────────────────────── 가짜 해석 워커(받은 요청을 진짜 해석으로 바로 답함) ─────────────────────────
interface Posted {
  type: string;
  id?: number;
  name?: string;
  bytes?: ArrayBuffer;
  nc?: NcOpenOptions;
}
class FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessageerror: ((ev: Event) => void) | null = null;
  constructor(
    _url: unknown,
    readonly opts: { name?: string } = {},
  ) {}
  postMessage(msg: Posted): void {
    if (this.opts.name !== 'opencad-nc-parse' || msg.type !== 'open') return;
    setTimeout(() => {
      try {
        const result = parseForView(msg.name!, new Uint8Array(msg.bytes!), msg.nc ?? {}, () => {}, []);
        this.onmessage?.({ data: { id: msg.id, type: 'done', result } });
      } catch (e) {
        this.onmessage?.({ data: { id: msg.id, type: 'error', message: (e as Error).message } });
      }
    }, 0);
  }
  terminate(): void {}
}

// ───────────────────────── 관찰 ─────────────────────────
const URL_START = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
};
let made = 0;
const clicks: string[] = [];
const logged: string[] = [];
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 조건이 설 때까지(마감 시간 — ci-guard 13번) */
async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const file = (name: string, text: string): File => new NodeFile([text], name) as unknown as File;
const size = (text: string): number => new TextEncoder().encode(text).length;
let backend: MemoryBackend;
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  // 실제 쪽처럼 <title>이 있어야 번역층의 제목 감시가 붙는다(index.html)
  document.title = APP_TITLE;
  backend = memoryBackend();
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(backend) });
}
/** 그림 저장을 눌러 내려받기 이름을 받는다(저장하지 못하면 null) */
async function saved(app: NcViewerApp): Promise<string | null> {
  const before = clicks.length;
  await app.savePng();
  return clicks.length > before ? clicks.at(-1)! : null;
}
async function pickLanguage(code: string): Promise<boolean> {
  document.querySelector<HTMLButtonElement>(`.language-list [data-language="${code}"]`)?.click();
  return until(() => document.documentElement.lang === code && !!document.title);
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('opencad-viewer3d');
  await import('opencad-viewer3d/viewcube');
  await import('../../src/app/notices');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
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
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => `blob:${location.origin}/${++made}` });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement): void {
    clicks.push(this.download);
  });
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void logged.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ')));
  clicks.length = 0;
  logged.length = 0;
  uncaught.length = 0;
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = URL_START[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('329차 ㉠ 화면용 표시 글자(FSI·PDI·사용 영역 자리 글자)가 값으로 새지 않는다 — 실제 앱', () => {
  it('이름 넷: 오류 상태·문서 이름·그림 저장 이름·최근 문서 기록·주소·localStorage·콘솔 글에 앱이 더한 글자 0, 언어를 두 번 바꾼 뒤 문서 제목은 328차 가둠 그대로(겹쳐 쌓이지 않음)', async () => {
    const bad: string[] = [];
    const app = makeApp();
    const root = document.getElementById('app')!;
    const dispose = await installLocalization(root);
    try {
      // 영어 화면에서 연다 — 열 때마다 앱이 쓴 제목(한국어 꼬리)을 번역층이 다시 읽어(i18n.ts sourceMessage(document.title)) 옮긴다. 끝에 한국어로 한 번 더(metadata 길)
      if (!(await pickLanguage('en'))) bad.push('언어 en으로 바뀌지 않음');
      const title = (name: string, code: string): string => `${isolateText(name)} - ${translate(APP_TITLE, code)}`;
      for (const [label, name] of SHOWN) {
        const vals: [string, string][] = [];
        const base = marks(name);
        // 문서가 있을 때 그릴 것 없는 프로그램(첫 이름은 시작 화면) — 오류 상태 글
        await app.openFile(file(name, EMPTY));
        vals.push(['오류 상태(state().error)', app.state().error ?? '']);
        if (!(await app.openFile(file(name, PROG)))) {
          bad.push(`${label}: 열리지 않음`);
          continue;
        }
        vals.push(['문서 이름(state().docName)', app.state().docName ?? '']);
        const png = await saved(app);
        if (png === null) bad.push(`${label}: 그림 저장 이름 없음`);
        else vals.push(['그림 저장 내려받기 이름', png]);
        const id = `${name}:${size(PROG)}`;
        if (!(await until(() => backend.entries.has(id)))) bad.push(`${label}: 최근 문서 기록 없음(열쇠 「${show(id)}」 — 있는 열쇠 ${[...backend.entries.keys()].map(show).join(' · ')})`);
        else vals.push(['최근 문서 기록 이름', backend.entries.get(id)!.entry.name]);
        for (const [where, v] of vals) {
          const added = marks(v) - base;
          if (added > 0) bad.push(`${label} ${where}: 앱이 더한 표시 글자 ${added}(「${show(v)}」)`);
          if (where !== '그림 저장 내려받기 이름' && !v.includes(name)) bad.push(`${label} ${where}: 이름이 그대로 들지 않음(「${show(v)}」)`);
        }
        // 주소: 이름이 들지 않고(이 앱은 문서 이름을 주소에 쓰지 않는다) 표시 글자·그 퍼센트 꼴 0
        const href = location.href;
        if (marks(decodeURIComponent(href)) || /%E2%81%A[6-9]|%EE%[89AB]|%EF%[89AB]/i.test(href)) bad.push(`${label} 주소: 표시 글자 「${show(decodeURIComponent(href))}」`);
        // 번역층이 다시 읽어 쓴 문서 제목: 328차 가둠(isolateText) 그대로 + 옮긴 꼬리 — 더 쌓이지 않음 · 사용 영역 글자 0
        if (!(await until(() => document.title === title(name, 'en')))) bad.push(`${label} en 문서 제목 「${show(document.title)}」(「${show(title(name, 'en'))}」이어야)`);
        {
          const code = 'en';
          const want = isolateText(name) + ' - ';
          const t = document.title;
          if (!t.startsWith(want) || marks(t) !== marks(want) || /[\uE000-\uF8FF]/.test(t)) bad.push(`${label} ${code} 문서 제목 「${show(t)}」(앞이 「${show(want)}」, 표시 글자 ${marks(want)}이어야)`);
        }
      }
      const last = SHOWN.at(-1)![1];
      if (!(await pickLanguage('ko')) || !(await until(() => document.title === title(last, 'ko')))) bad.push(`ko로 바꾼 뒤 문서 제목 「${show(document.title)}」(「${show(title(last, 'ko'))}」이어야)`);
      // localStorage 값(설정·테마·판 너비 — 이름이 들지 않는다)과 콘솔 오류 글
      for (const k of Object.keys(localStorage)) {
        const v = localStorage.getItem(k) ?? '';
        if (marks(v) || SHOWN.some(([, n]) => v.includes(n))) bad.push(`localStorage ${k}: 「${show(v)}」`);
      }
      for (const l of logged) if (marks(l) > Math.max(...SHOWN.map(([, n]) => marks(n)))) bad.push(`콘솔 오류 글: 「${show(l)}」`);
      if (document.documentElement.lang !== 'ko') bad.push(`끝 언어 ${document.documentElement.lang}`);
    } finally {
      dispose();
    }
    expect([bad, uncaught], `표시 글자 샘 ${bad.length}:\n${bad.join('\n')}`).toEqual([[], []]);
  });
});

describe('329차 ㉡ 파일 이름의 보이지 않는 글자 — 확장자·형식 판정(고침)·최근 문서 같음(517차 풀림)·찾기(518차 고침)', () => {
  it('확장자 끝·안의 보이지 않는 글자(U+200B·U+200D·U+2060·U+FEFF·U+00A0·빈칸·U+00AD)가 있어도 확장자로 형식을 정해 연다 — 판별 함수와 실제 앱(이름은 그대로)', async () => {
    const bad: string[] = [];
    for (const [name, text, kind] of KIND_NAMES) {
      const c = checkNcInput(name, new TextEncoder().encode(text));
      const got = c.ok ? (c.kind ?? 'gcode') : null;
      if (got !== kind) bad.push(`checkNcInput 「${show(name)}」: ${c.ok ? `형식 ${c.kind}` : `열지 못함 「${c.message.slice(0, 30)}…」`}(바람 ${kind ?? '열지 못함'})`);
      if (!kind && !(!c.ok && c.message === NOT_NC_MESSAGE)) bad.push(`checkNcInput 「${show(name)}」: 확장자 없는 이름과 같은 글(NOT_NC)이 아님`);
    }
    const app = makeApp();
    for (const [name, text, kind] of KIND_NAMES.filter(([n]) => /[\u200B]$/.test(n) && n.length > 1)) {
      const ok = await app.openFile(file(name, text));
      const s = app.state();
      if (!ok || s.kind !== kind || s.docName !== name) bad.push(`실제 앱 「${show(name)}」: 열림 ${ok} · 형식 ${s.kind} · 이름 「${show(s.docName ?? '')}」(바람 열림 · ${kind} · 이름 그대로)`);
    }
    expect([bad, uncaught], `확장자·형식 판정 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  it('최근 문서: 보이지 않는 글자만 다른 이름은 다른 기록, 같은 파일은 한 기록(이름 그대로)', async () => {
    const bad: string[] = [];
    const app = makeApp();
    for (const name of RECENT_NAMES) if (!(await app.openFile(file(name, PROG)))) bad.push(`「${show(name)}」 열리지 않음`);
    const want = [...new Set(RECENT_NAMES)];
    expect(await until(() => backend.entries.size >= want.length)).toBe(true);
    const got = [...backend.entries.values()].map((v) => v.entry);
    const names = got.map((e) => e.name).sort();
    if (JSON.stringify(names) !== JSON.stringify([...want].sort())) bad.push(`최근 문서 이름 ${names.map(show).join(' · ')}(바람 ${want.map(show).join(' · ')})`);
    for (const e of got) if (e.id !== `${e.name}:${size(PROG)}`) bad.push(`최근 문서 열쇠 「${show(e.id)}」(이름:크기 그대로여야)`);
    expect([bad, uncaught], `최근 문서 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([[], []]);
  });

  it('518차 찾기 칸: 보이지 않는 글자를 건너뛰고 한글 조합(NFC·NFD)을 맞춰 견준다 — 보이지 않는 글자뿐이면 찾지 않음', async () => {
    const bad: string[] = [];
    const app = makeApp();
    if (!(await app.openFile(file('find329.nc', FINDPROG)))) bad.push('찾기 프로그램이 열리지 않음');
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('code');
    if (!(await until(() => !!document.querySelector('.code-search input')))) bad.push('찾기 칸 없음');
    else {
      const count = (): string => document.querySelector('.find-count')?.textContent ?? '';
      /** 친 글이 바뀌면 앞 찾기 결과를 버린다(input — 그 뒤 Enter가 새 글로 훑음) */
      const find = (q: string, want: string): Promise<boolean> => {
        const input = document.querySelector<HTMLInputElement>('.code-search input')!;
        input.value = q;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        return until(() => count() === want, 1500);
      };
      for (const [q, want] of FINDS) {
        // 앞 셈 글이 남아 맞은 듯 보이지 않게 사이마다 다른 셈 글로
        await (want === '없음' ? find('M30', '1/1') : find('ZZZ', '없음'));
        if (!(await find(q, want))) bad.push(`찾기 「${show(q)}」: 셈 글 「${count()}」(바람 「${want}」)`);
      }
    }
    expect([bad, uncaught], `찾기 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([[], []]);
  });
});

// ───────────────────────── (가) 값 자리 표 — 정적 셈 ─────────────────────────
/** [값 종류, 꼴, src/app 파일별 줄 수(주석 줄 뺌)] — .runtime/r329/invisible-table.md (가) */
const VALUE_SITES: readonly (readonly [string, RegExp, Record<string, number>])[] = [
  // 유입 ④-2: 공유용 HTML 내려받기(share-file.ts — 이름은 shareFileName(문서 이름) — 그림 저장과 같은 safeFileName 다듬기, 값은 원본 바이트를 품은 HTML)
  // 574차: 표 CSV·깎은 모양 STL(export-data.ts — 이름은 같은 safeFileName, 값은 파일 글과 사전 글 그대로)
  ['내려받기 이름', /\.download\s*=/, { 'app.ts': 1, 'export-data.ts': 1, 'share-file.ts': 1 }],
  // 577차: 작업 시트의 3D 그림(sheet.ts — 캔버스 PNG, 글 없음)
  // 588차: 여러 짝의 작업 시트에 싣는 3D 그림(set-sheet.ts — 위와 같음)
  ['임시 주소', /createObjectURL\(/, { 'app.ts': 1, 'export-data.ts': 1, 'set-sheet.ts': 1, 'share-file.ts': 1, 'sheet.ts': 1 }],
  // 유입 ④-1: 정보 탭 「링크 복사」 — 값은 openUrlLink(쪽 주소, 받은 파일 주소)뿐(화면 글 아님)
  // 615차: 줄을 고치는 칸에 붙인 글을 줄마다 나눔(읽기만 — 쓰지 않음)
  ['클립보드', /clipboard|writeText\(|execCommand\(/, { 'app.ts': 1, 'craft-sizes-ui.ts': 1, 'edit-ui.ts': 1 }],
  // 유입 ④-1: 다른 사이트 확인 창 취소 — withoutOpenParam(location.href)(주소에서 ?open만 뺌, 화면 글 아님)
  // 500차: 다른 문서를 연 뒤 시작 인자 빼기(syncStartArgs — withoutStartParams(location.href), 화면 글 아님) 2 → 3
  ['주소 바꾸기', /history\.(?:replace|push)State\(/, { 'app.ts': 3, 'i18n.ts': 1 }],
  ['localStorage 쓰기', /\.setItem\(/, { 'keys.ts': 1, 'panel-late.ts': 1, 'settings.ts': 1, 'theme.ts': 1 }],
  ['최근 문서 기록', /recent\.add\(/, { 'app.ts': 3 }],
  // 334차: 이름 차례는 recent.ts nameOrder 한곳(정의·sortRecent 부름 — 화면 언어 Intl.Collator, localeCompare 0)
  // 583차: 폴더의 파일 차례도 nameOrder로(folder.ts sorted — 경로를 견주기만)
  ['정렬 열쇠', /localeCompare\(|nameOrder\(/, { 'folder.ts': 1, 'recent.ts': 2 }],
  // 345차: protocol.ts errorText — 내부 꼴뿐인 오류 값(「[object Object]」 등)은 화면에 「알 수 없는 오류」, 값은 console.warn에만
  // 유입 ④-1: 다른 사이트 받기 실패의 날 글(화면에는 사이트 이름 든 원문)·주소로 열기 상자 조각 받기 실패(단축키 창 꼴) — 날 오류 값 그대로 3 → 5
  // 유입 ④-2: 공유용 HTML 조각 받기 실패(단축키 창 꼴) 5 → 6
  // 574차: 내보내기 조각 받기 실패(같은 꼴) doc-late.ts 0 → 1
  // 575차: 견주기 조각 받기 실패(같은 꼴) panel-info.ts 0 → 1
  // 577차: 작업 시트 조각 받기 실패(같은 꼴) panel-info.ts 1 → 2, 작업 시트 sheet.ts 2(3D 그림을 뜨지 못한 까닭 — 그림 없이 인쇄·시트를 만들지 못한 까닭 — 알림은 정한 글뿐)
  // 583차: 폴더 열기 조각 받기 실패(같은 꼴) app.ts 6 → 7, 짝짓기 실패 compare-set.ts 1·놓은 폴더를 열지 못함 folder.ts 1(날 오류 값 그대로, 화면에는 errorParts)
  // 586차: 고친 짝을 되살릴 표를 읽지 못함 compare-set.ts 1 → 2(날 오류 값 그대로, 화면에는 errorParts)
  // 587차: 옮긴 가공을 모으다가(compare-ui.ts 1)·찾다가(compare-set.ts 2 → 3) 메모리가 모자람(날 오류 값 그대로, 화면에는 정한 안내 글)
  // 588차: 한꺼번에 인쇄·저장 조각 받기 실패와 만들지 못함 compare-set.ts 3 → 5, 3D 보기를 만들지 못함·그림을 뜨지 못함 set-sheet.ts 2(날 오류 값 그대로, 화면에는 errorParts나 그림 없는 시트)
  // 589차: 짝이 없는 파일의 절삭을 모으다가 메모리가 모자람 compare-ui.ts 1 → 2(587차와 같음 — 화면에는 정한 안내 글)
  // 591차: 목표 모양 조각 받기 실패 panel-info.ts 2 → 3(날 오류 값 그대로, 화면에는 다시 시도 알림)
  // 593차: 판의 옮긴 가공을 모으다가 메모리가 모자람 compare-panel.ts 2(견준 짝·짝이 없는 판 — 587차와 같은 꼴)
  // 596차: 놓은 목표 모양의 조각 받기 실패(595차 app.ts 7 → 8)를 notices.ts 1로 옮김
  // 615차: 줄 고치기 조각 받기 실패(같은 꼴) doc-late.ts 1 → 2
  // 618차: 기계의 이동 범위 조각 받기 실패(같은 꼴) panel-info.ts 3 → 4. 620차: 옮기기 점검 조각(같은 꼴) 4 → 5
  // 616차: 다시 시작 조각 받기 실패(같은 꼴) doc-late.ts 2 → 3 · 지은 파일을 다시 읽지 못함(상자의 말로도 보임) · 권할 줄을 지어 보다 난 오류(그 줄만 건너뜀) restart-ui.ts 2
  // 624차: 옮기고 돌리기 조각 받기 실패(같은 꼴) doc-late.ts 5 → 6 · 지은 파일을 다시 읽지 못함(상자의 말로도 보임) place-ui.ts 1
  // 625차: 합치기 조각 받기 실패(같은 꼴) place-ui.ts 1 → 2 · 지은 파일을 다시 읽지 못함(상자의 말로도 보임) join-ui.ts 1
  // 626차: 줄 번호 · 구멍 점검 조각 받기 실패(같은 꼴) doc-late.ts 6 → 7 · panel-info.ts 6 → 7 · 지은 파일을 다시 읽지 못함(상자의 말로도 보임) number-ui.ts 1
  // 630차: 지은 파일을 다시 읽지 못함(상자의 말로도 보임) join-turn-ui.ts 1
  // 623차: 공구 준비표 조각 받기 실패(다시 시도 알림) panel-info.ts 5 → 6
  // 622차: 시간 재는 조각 받기 실패 둘(연 문서, 화면 밖의 것 — 적힌 길의 시간 그대로 둠) doc-late.ts 3 → 5
  // 628차: 합치기 조각을 받는 자리를 하나로 옮김(같은 꼴) doc-late.ts 8 → 9 · place-ui.ts 2 → 1
  // 627차: 펼치기 조각 받기 실패(같은 꼴) doc-late.ts 7 → 8 · 지은 파일을 다시 읽지 못함(상자의 말로도 보임) unfold-ui.ts 1
  // 632차: 이송 고치기 조각 받기 실패(같은 꼴) doc-late.ts 9 → 10 · 재지 못함과 다시 읽지 못함(상자의 말로도 보임) feeds-ui.ts 2
  // 641차: 남은 살 깎기 상자(kit-ui.ts 3 → 4)의 조각 받기 실패 · 그 상자(rest-ui.ts 3 — 찾지 못함 · 인쇄 조각은 화면에도 보임, 고른 길을 깎기에 알리지 못함은 다음에 찾을 때 보임)
  // 640차: 공구 바꿔 보기 상자(kit-ui.ts 2 → 3)의 조각 받기 실패 · 그 상자(swap-ui.ts 4 — 깎아 보지 못함 · 짓지 못함 · 인쇄 조각은 화면에도 보임, 고른 길을 깎기에 알리지 못함은 다음에 보기를 누를 때 보임)
  // 639차: 견적 상자(kit-ui.ts 1 → 2) · 그 인쇄(cost-ui.ts 1) · 엑셀 쓰기(export-data.ts 1)의 조각 받기 실패(다시 하기 알림으로도 보임)
  // 642차: 소재 고르기 상자(kit-ui.ts 4 → 5)의 조각 받기 실패 · 그 상자(buy-ui.ts 2 — 셈하지 못함 · 인쇄 조각은 화면에도 보임). rest-ui.ts 3 → 4: 한 파일로 잇지 못함(화면에도 보임)
  // 643차: 돌리기 전 확인 — 조각 받기 실패(panel-info.ts) · 그 상자(check-ui.ts 6: 갈래 하나의 셈, 깎아 보기, 인쇄 조각, 깎기 조각 받기 셋 — 앞의 셋은 화면에도 보임). 섞어 자르기의 셈(buy-ui.ts 2 → 3, 상자에 적음)
  // 645차: 자리마다의 원점 조각 받기 실패(다시 시도 알림) panel-info.ts 8 → 9
  // 646차: 폴더 열기의 조각 받기 실패를 여는 자리 하나로(app.ts 7 → 3 — 폴더 · 주소로 열기 · 공유용 HTML · 단축키 창, dom.ts openLate 1) · 가공 짓기의 셈하지 못함(craft-ui.ts 1, 상자에 적음. 647차 선반의 것 craft-turn-ui.ts 1. 648차 도면을 읽지 못함 · 선을 잇지 못함 craft-draw-ui.ts 2)
  // 661차: 3D 모형을 읽지 못함(craft-solid-ui.ts 1 — 까닭은 상자에도 보임)
  ['콘솔 오류 글', /console\.(?:error|warn|log)\(/, { 'app.ts': 3, 'buy-ui.ts': 3, 'check-ui.ts': 6, 'compare-panel.ts': 2, 'compare-set.ts': 5, 'compare-ui.ts': 2, 'cost-ui.ts': 1, 'craft-draw-ui.ts': 2, 'craft-job-ui.ts': 1, 'craft-sizes-ui.ts': 2, 'craft-solid-ui.ts': 1, 'craft-turn-ui.ts': 1, 'craft-ui.ts': 1, 'doc-late.ts': 14, 'dom.ts': 1, 'export-data.ts': 1, 'feeds-ui.ts': 2, 'finish-ui.ts': 2, 'folder.ts': 1, 'gauge-ui.ts': 1, 'join-turn-ui.ts': 1, 'join-ui.ts': 1, 'kit-ui.ts': 5, 'notices.ts': 1, 'number-ui.ts': 1, 'panel-info.ts': 9, 'panel.ts': 1, 'place-ui.ts': 1, 'power-ui.ts': 2, 'protocol.ts': 1, 'queue-ui.ts': 2, 'rest-ui.ts': 4, 'restart-ui.ts': 2, 'set-sheet.ts': 2, 'sheet.ts': 2, 'swap-ui.ts': 4, 'tour-ui.ts': 1, 'unfold-ui.ts': 1 }],
];
/** 값 자리 줄에 들면 안 되는 화면 글 함수(화면용 표시 글자를 품은 글) */
const SHOWN_TEXT = /isolateText|mixText|mixNodes|mixSpan|textContent|document\.title|getAttribute/;
/** [화면용 표시 글자를 만드는·다시 읽는 자리, 꼴, 줄 수] — 값으로 가지 않는다(표) */
const MARK_SITES: readonly (readonly [string, RegExp, Record<string, number>])[] = [
  ['FSI…PDI 감쌈(328차)', /isolateText\(/, { 'app.ts': 1, 'filetext.ts': 1, 'i18n.ts': 1 }],
  ['마디 짝 맞춤(328차)', /bidiEdges\(/, { 'filetext.ts': 2, 'i18n.ts': 1 }],
  ['파일 글 자리 글자(사용 영역)', /0xe000/, { 'i18n.ts': 2 }],
  ['제목 다시 읽기(번역층 — 다시 제목으로만 씀)', /titleSource = sourceMessage\(/, { 'i18n.ts': 2 }],
  ['다시 읽히게 붙이는 NBSP', /\+ NBSP/, { 'keysnap.ts': 1, 'measure-lock.ts': 3 }],
];

describe('329차 (가) 값 자리 표 — 정적 셈', () => {
  it('src/app 값 만들기 자리·표시 글자 자리 줄 수가 표와 같고, 값 자리 줄에 화면 글 함수가 들지 않으며, 판별 이름 다듬기(kindName)가 한곳이다', () => {
    const bad: string[] = [];
    const files = readdirSync(join(ROOT, 'src/app')).filter((x) => x.endsWith('.ts')).sort();
    const code = (f: string): string[] => read(`src/app/${f}`).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
    for (const [what, re, want] of [...VALUE_SITES, ...MARK_SITES]) {
      const got: Record<string, number> = {};
      for (const f of files) {
        const lines = code(f).filter((l) => re.test(l));
        if (lines.length) got[f] = lines.length;
        if (VALUE_SITES.some(([w]) => w === what)) for (const l of lines) if (SHOWN_TEXT.test(l)) bad.push(`${what} ${f}: 화면 글 함수가 든 값 자리 「${l.trim().slice(0, 90)}」`);
      }
      if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${what}: ${JSON.stringify(got)}(표 ${JSON.stringify(want)}) — 새 자리면 표시 글자가 새는지 보고 표에`);
    }
    // 그림 저장 이름은 문서 이름(사용자 자료) 그대로 safeFileName으로, 최근 문서 기록은 파일·문서 이름 그대로
    const app = code('app.ts');
    if (!app.some((l) => l.includes('safeFileName(d.name.replace('))) bad.push('그림 저장 이름: safeFileName(d.name…) 아님');
    if (app.filter((l) => /recent\.add\((?:file|f|d)\.name\b/.test(l)).length !== 3) bad.push('최근 문서 기록: 이름 그대로(file·f·d.name) 셋이 아님');
    const pay = code('payload.ts');
    if (pay.filter((l) => l.includes('kindName(')).length !== 2) bad.push(`payload.ts kindName( 줄 ${pay.filter((l) => l.includes('kindName(')).length}(정의 1·checkNcInput 1)`);
    expect(bad, `값 자리 표 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });
});
