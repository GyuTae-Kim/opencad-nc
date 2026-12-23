// @vitest-environment jsdom
/**
 * 292차: 브라우저 기능이 없을 때 견딤 — 앱이 쓰는 웹 API·내장·문법이 사용자 대상 브라우저(iOS Safari 15.4~17 · Safari 16 · Firefox ESR 115 · 최근 Android Chrome·
 * 삼성 인터넷 — 2026-10-20 휴대폰 보기·측정) 가운데 어디에 없을 때. 번호는 .runtime/r292/progress.md (A) 표와 같다.
 * N1 (가)(나) 「없는 브라우저」 묶음(대상 가운데 하나라도 없는 것 — requestIdleCallback·파일 고르기 창·압축 흐름·OffscreenCanvas·ClipboardItem·launchQueue·
 *    navigator.serviceWorker·share·clipboard·vibrate·deviceMemory·storage·Intl.Segmenter·toSorted 무리·groupBy·Set 모음 셈·Promise.withResolvers·
 *    AbortSignal.timeout/any·Array.fromAsync·isWellFormed·URL.canParse/parse·ArrayBuffer transfer)을 지운 채 실제 앱의 첫 화면 길 — 시작 화면·파일 열기·예제 열기·
 *    측정 켜기 — 과 PNG 저장: 잡히지 않은 오류 0·오류 글 0·연 문서, PNG 이름은 코드 포인트 대체 길(3번)
 * N2 (가)(마) 대체 길 일의 수와 있는 브라우저 그대로: Intl.Segmenter가 있으면 글자 묶음으로 자른 이름(267차 그대로), navigator.vibrate가 없으면 조준만·있으면 한 번(4번),
 *    deviceMemory가 없으면 휴대폰 384·그 밖 1024(5번)
 * N3 (나)(다) 1번: iOS Safari 15.4~16.3·Safari 16.0~16.3은 정규식 뒤돌아보기·클래스 정적 블록을 몰라 그 글이 든 모듈이 통째로 읽히지 않는다(SyntaxError) —
 *    해석 워커(gcode.ts)에 있어 모든 파일 열기가 「워커를 받지 못했습니다」였다. src 전체에 0(어긴 자리 목록), 바꾼 G 코드 찾기(detectLatheSystem)는 같은 결과(표)
 * 지운 전역·가짜(Worker·Blob·File·matchMedia·ResizeObserver·rAF·a.click)는 시험마다, URL 임시 주소 가짜는 파일 끝에 되돌리고 듣개를 거둔다(파일 끝 시계는 setupFiles — 19번).
 */
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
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
    /** 그림 저장(PNG) — 코어 toBlob 대신 작은 Blob */
    toBlob(): Promise<Blob> {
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

import { AIM_HOLD_MS, TouchAim, touchPointerEvent } from '../../src/app/aim';
import { NcViewerApp } from '../../src/app/app';
import { RecentStore } from '../../src/app/recent';
import { detectLatheSystem } from '../../src/gcode';
import { longCellsFor } from '../../src/sim/setup';
import { NC_SAMPLE_NAME, ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';

const SAMPLE = new TextEncoder().encode(ncSampleProgram());
const file = (name: string): File => new NodeFile([SAMPLE], name) as unknown as File;
const SRC = resolve(__dirname, '../../src');

// ───────────────────────── 「없는 브라우저」 — 대상 가운데 하나라도 없는 것(progress (A) 표 — 이보다 옛 브라우저에만 없는 것은 넣지 않는다) ─────────────────────────
type Strip = [owner: () => object, keys: string[]];
const MISSING: Strip[] = [
  // Safari: requestIdleCallback·파일 고르기 창 없음, 압축 흐름·OffscreenCanvas는 16.4 전 없음, ClipboardItem은 Firefox 127 전, launchQueue는 Chromium만
  [() => globalThis, ['requestIdleCallback', 'cancelIdleCallback', 'showSaveFilePicker', 'showOpenFilePicker', 'showDirectoryPicker', 'CompressionStream', 'DecompressionStream', 'OffscreenCanvas', 'ClipboardItem', 'launchQueue']],
  // Firefox 사생활 창: serviceWorker 없음, Firefox 데스크톱: share 없음, Safari·Firefox: vibrate(Safari)·deviceMemory 없음, storage.estimate는 Safari 17 전
  [() => navigator, ['serviceWorker', 'share', 'canShare', 'clipboard', 'vibrate', 'deviceMemory', 'storage']],
  // Firefox ESR 115: Intl.Segmenter 없음(125부터)
  [() => Intl, ['Segmenter']],
  // Safari 15.x: toSorted 무리 없음(16부터), Safari 16.4 전: Array.fromAsync·isWellFormed 없음, Safari 17 전: Set 모음 셈·URL.canParse 없음, Safari 17.4 전: groupBy·withResolvers·AbortSignal.any·transfer 없음
  [() => Array.prototype, ['toSorted', 'toReversed', 'toSpliced', 'with']],
  [() => Array, ['fromAsync']],
  [() => Object, ['groupBy']],
  [() => Map, ['groupBy']],
  [() => Set.prototype, ['union', 'intersection', 'difference', 'symmetricDifference', 'isSubsetOf', 'isSupersetOf', 'isDisjointFrom']],
  [() => Promise, ['withResolvers']],
  [() => AbortSignal, ['timeout', 'any']],
  [() => String.prototype, ['isWellFormed', 'toWellFormed']],
  [() => URL, ['canParse', 'parse']],
  [() => ArrayBuffer.prototype, ['transfer', 'transferToFixedLength']],
];

/** 이름을 그 주인과 원형 사슬에서 모두 지운다(Object.prototype 앞까지) — 되돌리는 함수를 돌려준다 */
function strip(list: Strip[]): () => void {
  const saved: { owner: object; key: string; desc: PropertyDescriptor }[] = [];
  for (const [get, keys] of list)
    for (const key of keys)
      for (let o: object | null = get(); o && o !== Object.prototype; o = Object.getPrototypeOf(o) as object | null) {
        const desc = Object.getOwnPropertyDescriptor(o, key);
        if (!desc) continue;
        if (!desc.configurable) throw new Error(`지울 수 없는 이름: ${key}`);
        saved.push({ owner: o, key, desc });
        delete (o as Record<string, unknown>)[key];
      }
  return () => {
    for (const s of saved.reverse()) Object.defineProperty(s.owner, s.key, s.desc);
  };
}
/** 이름 하나를 값으로 둔다(있는 브라우저 흉내) — 되돌리는 함수를 돌려준다 */
function put(owner: object, key: string, value: unknown): () => void {
  const desc = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, { configurable: true, writable: true, value });
  return () => {
    if (desc) Object.defineProperty(owner, key, desc);
    else delete (owner as Record<string, unknown>)[key];
  };
}

// ───────────────────────── PNG 이름(3번) ─────────────────────────
const ZWJ = String.fromCodePoint(0x200d);
const [MAN, WOMAN, GIRL] = [0x1f468, 0x1f469, 0x1f467].map((c) => String.fromCodePoint(c));
/** 가 80자(240바이트) + 가족 그림 글자 묶음 하나(남자·ZWJ·여자·ZWJ·여자아이 — 18바이트): 「.png」를 붙이면 255바이트를 넘어 줄기를 줄인다 */
const LONG = `${'가'.repeat(80)}${MAN}${ZWJ}${WOMAN}${ZWJ}${GIRL}`;
/** Intl.Segmenter 없음(Firefox ESR 115) — 코드 포인트로: 남자·ZWJ·여자까지(255바이트) */
const CUT_POINTS = `${'가'.repeat(80)}${MAN}${ZWJ}${WOMAN}.png`;
/** 있음 — 글자 묶음 경계에서: 가족 묶음은 통째로 빠진다(267차 그대로) */
const CUT_GRAPHEMES = `${'가'.repeat(80)}.png`;
const downloads: string[] = [];

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(241·243·290·291차 꼴) ─────────────────────────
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
class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

function makeApp(): NcViewerApp {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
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
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const startError = (): string => {
  const el = document.querySelector<HTMLElement>('.start-error');
  return el && !el.hidden ? (el.textContent ?? '') : '';
};
const toasts = (kind: 'info' | 'error'): string[] => [...document.querySelectorAll(`.toast.${kind}`)].map((t) => t.firstChild?.textContent ?? '');
/** 앱이 보인 것 한 줄: 연 문서·시작 화면 오류 칸·오류 알림, 아무것도 없으면 「조용함」 */
function shown(app: NcViewerApp): string {
  const s = app.state();
  if (s.docName !== null && !s.busy) return `doc ${s.docName}`;
  if (startError()) return `error ${startError()}`;
  if (toasts('error').length) return `toast ${toasts('error').join(' | ')}`;
  return '조용함';
}
/** 지금 문서를 PNG로 저장하고 내려받기 이름을 돌려준다 */
async function savedName(app: NcViewerApp): Promise<string | undefined> {
  downloads.length = 0;
  await app.savePng();
  return downloads[0];
}
const utf8 = (s: string): number => new TextEncoder().encode(s).length;

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
/** 파일 끝에 되돌릴 것(URL 임시 주소 가짜 — 앱의 PNG 저장이 4초 뒤 거두는 시계는 파일 끝 setupFiles가 비운다) */
const atEnd: (() => void)[] = [];

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/view/sample');
  vi.stubGlobal('self', parseScope);
  await import('../../src/worker/parse.worker');
  vi.unstubAllGlobals();
  // jsdom에는 임시 주소(URL.createObjectURL)가 없다 — PNG 저장 길이 닿게
  atEnd.push(put(URL, 'createObjectURL', () => 'blob:nofeature292'), put(URL, 'revokeObjectURL', () => {}));
  window.addEventListener('error', onError);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  window.removeEventListener('error', onError);
  process.off('unhandledRejection', onRejection);
  for (const back of atEnd.splice(0).reverse()) back();
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  // jsdom의 Blob·File에는 arrayBuffer가 없다 — 브라우저처럼 읽히는 Node 것으로
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  // 내려받기: <a download>.click()을 이동 없이 이름만 적는다
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
  uncaught.length = 0;
  downloads.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('292차 브라우저 기능이 없을 때(대상: iOS Safari 15.4~17 · Safari 16 · Firefox ESR 115)', () => {
  it('N1 (가)(나) 「없는 브라우저」 묶음을 지운 채 첫 화면 길 — 시작 화면·파일 열기·예제 열기·측정 켜기와 PNG 저장이 잡히지 않은 오류·오류 글 없이 돈다', async () => {
    const bad: string[] = [];
    const back = strip(MISSING);
    try {
      const still = MISSING.flatMap(([get, keys]) => keys.filter((k) => k in get()));
      if (still.length) bad.push(`지우지 못한 이름: ${still.join(', ')}`);
      const app = makeApp();
      await tick();
      const start = document.querySelector<HTMLElement>('.start');
      if (!start || start.hidden || !start.querySelector('.dropzone')) bad.push('시작 화면(열기 칸)이 보이지 않음');
      if (startError()) bad.push(`시작 화면 오류: ${startError()}`);
      // 파일 열기
      const opened = await app.openFile(file('part.nc'));
      if (!opened || shown(app) !== 'doc part.nc') bad.push(`파일 열기: ${shown(app)}`);
      // 예제 열기
      await app.openSample();
      if (shown(app) !== `doc ${NC_SAMPLE_NAME}`) bad.push(`예제 열기: ${shown(app)}`);
      // 측정 켜기(측정 도구 조각을 받은 뒤)
      expect(await until(() => app.state().measureTools)).toBe(true);
      app.toggleMeasure(true);
      expect(await until(() => app.state().measuring)).toBe(true);
      if (!app.state().measuring) bad.push('측정이 켜지지 않음');
      app.toggleMeasure(false);
      // PNG 저장 — 긴 이름은 Intl.Segmenter 없이 코드 포인트로 자른다(3번 대체 길)
      await app.openFile(file(`${LONG}.nc`));
      const name = await savedName(app);
      if (name !== CUT_POINTS) bad.push(`PNG 이름 ${JSON.stringify(name)}(${utf8(name ?? '')}바이트) — 기대 코드 포인트로 자른 ${utf8(CUT_POINTS)}바이트 이름`);
      if (!toasts('info').includes('지금 화면을 PNG로 저장했습니다.')) bad.push(`PNG 저장 알림 없음: ${toasts('info').join(' | ')}`);
      if (toasts('error').length) bad.push(`오류 알림: ${toasts('error').join(' | ')}`);
      if (/is not a function|is not defined|Cannot read properties|NaN/.test(document.body.textContent ?? '')) bad.push(`화면에 영어 원문 오류·NaN: ${document.body.textContent}`);
    } finally {
      back();
    }
    if (typeof Intl.Segmenter !== 'function' || typeof Array.prototype.toSorted !== 'function' || !('withResolvers' in Promise)) bad.push('지운 이름을 되돌리지 못함');
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });

  it('N2 (가)(마) 대체 길 일의 수와 있는 브라우저 그대로 — Intl.Segmenter(3번)·navigator.vibrate(4번)·deviceMemory(5번)', async () => {
    const bad: string[] = [];
    // 3번 있음: 글자 묶음 경계(267차 그대로 — 없을 때는 N1의 코드 포인트 길)
    const app = makeApp();
    await app.openFile(file(`${LONG}.nc`));
    const name = await savedName(app);
    if (name !== CUT_GRAPHEMES) bad.push(`Intl.Segmenter 있음: PNG 이름 ${JSON.stringify(name)} — 기대 글자 묶음 경계 ${utf8(CUT_GRAPHEMES)}바이트`);
    // 4번: 터치 정밀 조준 — vibrate가 없으면(iOS Safari) 떨림만 빠지고 조준 그대로, 있으면 한 번
    vi.useFakeTimers();
    for (const has of [false, true]) {
      const buzz = vi.fn();
      const back = has ? put(navigator, 'vibrate', buzz) : strip([[() => navigator, ['vibrate']]]);
      document.body.innerHTML = '';
      const wrap = document.createElement('div');
      const canvas = document.createElement('canvas');
      const layer = document.createElement('div');
      wrap.append(canvas);
      document.body.append(wrap, layer);
      const aim = new TouchAim(canvas, { enabled: () => true, layer });
      try {
        canvas.dispatchEvent(touchPointerEvent('pointerdown', 1, 100, 200));
        vi.advanceTimersByTime(AIM_HOLD_MS);
        const got = `${aim.aiming ? '조준' : '조준 안 됨'} · 떨림 ${buzz.mock.calls.length}`;
        const want = `조준 · 떨림 ${has ? 1 : 0}`;
        if (got !== want) bad.push(`vibrate ${has ? '있음' : '없음'}: ${got} — 기대 ${want}`);
        canvas.dispatchEvent(touchPointerEvent('pointerup', 1, 100, 200));
      } finally {
        aim.dispose();
        back();
      }
    }
    vi.useRealTimers();
    // 5번: deviceMemory가 없으면(Safari·Firefox — undefined) 휴대폰 384·그 밖 1024, 있으면 메모리로
    const cells = [longCellsFor('auto', false, undefined), longCellsFor('auto', true, undefined), longCellsFor('auto', false, 8), longCellsFor('auto', false, 4), longCellsFor('auto', false, 2)];
    if (JSON.stringify(cells) !== '[1024,384,1024,512,384]') bad.push(`자동 해상도(없음·없음 휴대폰·8·4·2 GB): ${JSON.stringify(cells)}`);
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });

  it('N3 (나)(다) 1번: 정규식 뒤돌아보기·클래스 정적 블록이 src에 0(iOS Safari 15.4~16.3·Safari 16.0~16.3에서 모듈이 통째로 읽히지 않는 꼴), 바꾼 G 코드 찾기는 같은 결과', () => {
    const bad: string[] = [];
    const tsFiles = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tsFiles(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));
    for (const f of tsFiles(SRC))
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\/|\/?\*)/.test(line)) return;
          const at = `src/${relative(SRC, f)}:${i + 1}`;
          if (/\(\?<[=!]/.test(line)) bad.push(`${at} 정규식 뒤돌아보기 — ${line.trim()}`);
          if (/(^|[\s;{}])static\s*\{/.test(line)) bad.push(`${at} 클래스 정적 블록 — ${line.trim()}`);
        });
    // 같은 결과: 뒤돌아보기가 하던 앞 글자 검사 — 글자·_·#(대소문자 없이) 바로 뒤의 G는 세지 않고, 숫자·빈칸·줄 첫머리 뒤의 G는 센다(붙은 G도)
    const cases: [string, string][] = [
      ['G90G79X10Z5', 'B'],
      ['N5G79X10Z5', 'B'],
      ['G 79 X10 Z5', 'B'],
      ['g79 x10 z5', 'B'],
      ['#G79X10Z5', 'A'],
      ['XG79 X10 Z5', 'A'],
      ['xg79 x10 z5', 'A'],
      ['_G79 X10 Z5', 'A'],
      ['G79.1 X10 Z5', 'A'],
      ['G7900 X10 Z5', 'A'],
      ['G20X10Z5', 'C'],
      ['G20G79X1Z1', 'A G77·G78·G79 G20·G21·G24'],
    ];
    for (const [code, want] of cases) {
      const g = detectLatheSystem(code);
      const got = [g.system, ...g.hints].join(' ');
      if (got !== want) bad.push(`detectLatheSystem(${JSON.stringify(code)}) = ${got} — 기대 ${want}`);
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });
});
