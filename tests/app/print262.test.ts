// @vitest-environment jsdom
/**
 * 262차: 브라우저 인쇄(Ctrl+P·⌘P·브라우저 메뉴 인쇄) 견딤 — 사용자가 공구 경로·코드 목록·공구 표를 종이·PDF로 남길 때. 감사 표는 .runtime/r262/progress.md 표 1과 같은 번호(P·O·K·B·T·M).
 * jsdom은 인쇄·배치를 하지 않아 (나)(다)(라)는 CSS 글로(259차 forced-colors259 rulesOf 꼴), (가)(마)는 실제 앱에 beforeprint·afterprint 사건을 보내 DOM 꼴로 본다.
 * - (가) 3D 보기: 코어가 WebGL 캔버스를 preserveDrawingBuffer: false로 만들어(코어 설정 — 보고만) 그린 뒤 버퍼가 비면 인쇄에 빈 칸·검은 칸일 수 있다.
 *   beforeprint는 기다려 주지 않아 같은 일 안에서 renderNow 뒤 drawImage(코어 toBlob 앞 반과 같은 동기 길)로 뜬 2D 캔버스를 GL 캔버스 바로 뒤(덧그림 캔버스 아래)에 두고
 *   afterprint에서 걷는다(doc-late.ts printShot — 늦은 판단 띠 조각). 뜨지 못하면 두지 않는다.
 * - (나) 3D 보기·패널 위에 뜨는 칸(맨 바깥 규칙의 absolute·fixed·sticky + z-index)은 @media print 덩이에서 숨기거나(O) 표(KEEP)에 까닭과 함께 — 새 덮개는 판정해야 통과.
 * - (다) 글 색 변수(color: var(--…))는 인쇄에서 흰 종이와 글 뒤 바탕 변수(인쇄 값) 모두에 4.5:1 이상(밝은 테마 글 값과 같게), 고정 밝은 글은 표에 까닭과 함께.
 * - (라) 몸통·#app 높이는 풀지 않는다(보고 둠 — 풀면 .v3d(absolute) 3D 보기 칸이 0 높이로 접히고 코드 목록이 줄 수 × 줄 높이만큼 빈 쪽): 덩이에 높이·넘침 규칙이 생기면 다시 판정하게.
 * - (마) afterprint 뒤 화면이 그대로(떠 둔 캔버스만 걷힘 — 문서·고른 줄·재생 상태·위치·보기 칸 차례), 두 번 온 beforeprint에도 하나, 시작 화면(뷰어 없음)은 아무것도 하지 않는다.
 * 뷰어 코어(WebGL)는 가짜(GL·덧그림 캔버스 둘과 renderNow), 해석은 워커와 같은 길(parseForView), rAF는 손으로(돌리지 않음). 기다림은 마감 시간 조건(ci-guard 13번).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  /** 다시 그림·뜨기 차례 */
  const log: string[] = [];
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    readonly overlay: HTMLCanvasElement;
    measureMode = false;
    /** 참이면 renderNow가 던진다(문맥을 잃음 흉내) */
    fail = false;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'v3d-gl';
      this.canvas.tabIndex = 0;
      this.canvas.width = 640;
      this.canvas.height = 480;
      this.overlay = document.createElement('canvas');
      this.overlay.className = 'v3d-overlay';
      wrap.append(this.canvas, this.overlay);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    renderNow(): void {
      if (this.fail) throw new Error('그래픽 문맥을 잃음');
      log.push('render');
    }
    handleKey(): boolean {
      return false;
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
  return { FakeViewer, log };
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

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 소스 글: CSS 규칙(259차 rulesOf 꼴) ─────────────────────────

const SHEETS = { vlist: 'src/view/vlist.css', styles: 'src/app/styles.css', shortcuts: 'src/app/shortcuts.css' } as const;
type Sheet = keyof typeof SHEETS;
interface Rule {
  readonly sheet: Sheet;
  readonly media: string;
  /** 선택자 하나(목록은 나눔) */
  readonly sel: string;
  /** 선언(값은 !important까지 그대로) */
  readonly d: readonly (readonly [string, string])[];
}
const PRINT = 'print';
const FORCED = '(forced-colors: active)';
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
const bare = (sheet: Sheet): string => read(SHEETS[sheet]).replace(/\/\*[\s\S]*?\*\/|@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
/** 괄호 밖 쉼표로 선택자 목록을 나눈다 */
function splitList(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(norm(cur));
      cur = '';
    } else cur += ch;
  }
  out.push(norm(cur));
  return out.filter(Boolean);
}
function rulesOf(sheet: Sheet): Rule[] {
  const css = bare(sheet);
  if (/@(?!media )[a-z-]+/.test(css)) throw new Error(`${sheet}: 모르는 @규칙`);
  const out: Rule[] = [];
  const add = (media: string, sels: string, body: string): void => {
    const d = body
      .split(';')
      .map((x) => x.trim())
      .filter((x) => x.includes(':'))
      .map((x): [string, string] => {
        const i = x.indexOf(':');
        return [x.slice(0, i).trim().toLowerCase(), x.slice(i + 1).trim()];
      });
    for (const sel of splitList(sels)) out.push({ sheet, media: norm(media), sel, d });
  };
  let blocks = 0;
  for (const m of css.matchAll(/@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}|([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1] !== undefined) {
      blocks++;
      for (const r of m[2]!.matchAll(/([^{}]+)\{([^{}]*)\}/g)) add(m[1], r[1]!, r[2]!);
    } else add('', m[3]!, m[4]!);
  }
  if (blocks !== (css.match(/@media/g) ?? []).length) throw new Error(`${sheet}: @media 덩어리를 다 읽지 못함`);
  return out;
}
const ALL: readonly Rule[] = (Object.keys(SHEETS) as Sheet[]).flatMap(rulesOf);
const PRINT_RULES = ALL.filter((r) => r.media === PRINT);
/** 그 규칙에서 그 속성의 값(같은 규칙에 둘이면 뒤 것 — `height: 100vh; height: 100dvh` 꼴) */
const val = (r: Rule | undefined, prop: string): string | undefined => r?.d.filter(([k]) => k === prop).at(-1)?.[1];
const where = (r: { sheet: Sheet; media: string; sel: string }): string => `${r.sheet}${r.media ? ` ${r.media}` : ''} ${r.sel}`;

/** 인쇄 덩이에서 숨기는 칸(표 1 O1~O12) */
const HIDE: readonly string[] = [
  '.menu', // O1 펼친 메뉴
  '.sec-pop', // O2 단면 보기 상자
  '.toasts', // O3 알림 상자(fixed — 쪽마다)
  '.dropmask', // O4 끌어 놓기 덮개(fixed)
  '.busy', // O5 여는 중 덮개
  '.sc-back', // O6 단축키 창(shortcuts.css — 선택자는 styles.css 덩이 하나에)
  '.snap-tip', // O7 붙잡기 툴팁
  '.aim-layer', // O8 정밀 조준 십자선
  '.measure-bar', // O9 측정 아래 띠(.measure-flash·.mb-badge 품음)
  '.play-strip', // O10 재생 띠
  '.notice-bar', // O11 해석 판단 띠
  '.sec-handle', // O12 단면 손잡이
];
/** 인쇄에도 두는 위층 칸과 까닭(표 1 K) */
const KEEP: Readonly<Record<string, string>> = {
  '.panel-grip': 'K1 패널 크기 손잡이 — 투명 띠, 내용을 가리지 않음',
  '.gl-lost': 'K2 그래픽 문맥 잃음 안내 — 3D 보기가 빈 까닭',
  '.sim-chip': 'K3 깎기 계산 표시 칩 — 보기의 설명(찍을지는 모양 결정)',
  '.start': 'K4 시작 화면 — 문서가 없을 때 쪽 내용 자체',
  'table.grid th': 'K5 sticky 표 머리 — 인쇄에서는 제자리',
  '.sim-lathe-tools :is(th, td):first-child': 'K5 635차 선반 공구 표의 sticky 번호 칸 — 인쇄에서는 제자리',
  '.language-control-floating': 'K6 site-kit 언어 메뉴 — site-kit 몫(보고만)',
  '.language-list': 'K6 site-kit 언어 목록 — site-kit 몫(보고만)',
  '.skip-link': 'K7 309차 본문으로 건너뛰기 링크 — 초점이 없으면 1화소로 자름(인쇄 쪽에 나오지 않음)',
};

describe('262차 인쇄 — CSS 글(@media print 한 덩이)', () => {
  it('(나) 3D 보기·패널 위에 뜨는 칸은 인쇄 덩이에서 숨기거나 둘 까닭이 표에 — 덩이는 styles.css에 하나, 숨김은 display: none !important', () => {
    expect((Object.keys(SHEETS) as Sheet[]).map((s) => `${s} ${(bare(s).match(/@media print\b/g) ?? []).length}`)).toEqual(['vlist 0', 'styles 1', 'shortcuts 0']);
    const hidden = PRINT_RULES.filter((r) => /^none\s*!important$/.test(val(r, 'display') ?? '')).map((r) => r.sel);
    expect(hidden).toEqual(HIDE);
    // 맨 바깥 규칙 가운데 위층(absolute·fixed·sticky + z-index) 칸: 숨김이나 KEEP에 모두(새 덮개는 판정과 함께 표에)
    const layered = ALL.filter((r) => r.media === '' && /^(absolute|fixed|sticky)$/.test(val(r, 'position') ?? '') && val(r, 'z-index') !== undefined).map((r) => r.sel);
    const unjudged = layered.filter((s) => !HIDE.includes(s) && !(s in KEEP));
    expect(unjudged, '판정 없는 위층 칸(HIDE 또는 KEEP에 까닭과 함께)').toEqual([]);
    expect(
      [...HIDE, ...Object.keys(KEEP)].filter((s) => !layered.includes(s)),
      '표에 있으나 CSS에 없는 칸',
    ).toEqual([]);
    expect(layered.length).toBe(HIDE.length + Object.keys(KEEP).length);
  });

  it('(다) 글 색 변수는 인쇄에서 흰 종이와 글 뒤 바탕(인쇄 값) 모두에 4.5:1 이상(밝은 테마 글 값), 고정 밝은 글은 숨긴 칸 안이거나 표에 까닭과 함께', () => {
    const outer = (sel: string): Rule | undefined => ALL.find((r) => r.media === '' && r.sel === sel && r.sheet === 'styles');
    const dark = outer(':root')!;
    const light = outer(":root[data-theme='light']")!;
    const printRoot = PRINT_RULES.find((r) => r.sel === ':root');
    expect(val(printRoot, 'color-scheme')).toBe('light');
    const printVal = (t: string): string => val(printRoot, t) ?? val(dark, t)!;
    // 글 색으로 쓰는 변수(color: var(--x …) — 인쇄·강제 색 덩이 밖)
    const uses = new Map<string, string[]>();
    for (const r of ALL) {
      if (r.media === PRINT || r.media === FORCED) continue;
      const m = /^var\((--[\w-]+)/.exec(val(r, 'color') ?? '');
      if (m) uses.set(m[1]!, [...(uses.get(m[1]!) ?? []), r.sel]);
    }
    const TEXT = ['--text', '--text-dim', '--text-faint', '--accent-text', '--warn'];
    // 인쇄에서 숨긴 칸 안에서만 쓰는 글 색 변수(T2)
    const INSIDE_HIDDEN: Readonly<Record<string, string>> = { '--aim': '.aim-reticle', '--bg-panel': '.measure-flash' };
    expect([...uses.keys()].sort()).toEqual([...TEXT, ...Object.keys(INSIDE_HIDDEN)].sort());
    for (const [t, sel] of Object.entries(INSIDE_HIDDEN)) expect(uses.get(t), t).toEqual([sel]);
    // 글 뒤 바탕 변수(바탕 그래픽을 켜고 찍을 때)
    const BG = ['--bg-app', '--bg-title', '--bg-toolbar', '--bg-panel', '--bg-input', '--bg-hover'];
    const bad: string[] = [];
    for (const t of TEXT) {
      if (printVal(t) !== val(light, t)) bad.push(`${t} 인쇄 ${printVal(t)} ≠ 밝은 테마 ${val(light, t)}`);
      for (const b of ['#ffffff', ...BG.map(printVal)]) if (contrast(printVal(t), b) < 4.5) bad.push(`${t} ${printVal(t)} / ${b} ${contrast(printVal(t), b).toFixed(2)}`);
      if (contrast(val(light, t)!, '#ffffff') < 4.5) bad.push(`밝은 테마 ${t} ${val(light, t)} / 흰 종이`);
    }
    expect(bad, '인쇄 글 색(어두운 테마 → 밝은 테마 글 값, 바탕 변수 흰색)').toEqual([]);
    // 고정 색 글(변수·상속·시스템 색이 아닌 값) 가운데 흰 종이에 4.5:1 밑
    const fixed = ALL.filter((r) => r.media !== FORCED && r.media !== PRINT && /^#[0-9a-f]{3,6}$/i.test(val(r, 'color') ?? '') && contrast(val(r, 'color')!, '#ffffff') < 4.5).map((r) => r.sel);
    expect(fixed).toEqual([
      '.tbtn.primary', // T3 보고 둠 — 바탕(--accent-strong)과 짝인 흰 버튼 글, 두 테마 같음
      '.mb-badge', // T5 .measure-bar 안(숨김)
      // 503차: 경고 줄 번호(T4)는 고정 #e8a33d → 테마 경고 색 var(--warn)(1.4.3 — 인쇄는 밝은 테마 값 4.5 이상) — 목록에서 빠짐
      '.toast-act:hover', // T5 .toasts 안(숨김)
      '.toast-act:focus-visible',
    ]);
  });

  it('(라) 보고 둠: 인쇄 덩이는 높이·넘침을 풀지 않는다 — 3D 보기 칸(코어 .v3d absolute)은 내용 높이가 0, 코드 목록 안 칸은 줄 수 × 줄 높이(모양 결정)', () => {
    expect(PRINT_RULES.flatMap((r) => r.d.filter(([k]) => /^(height|min-height|max-height|overflow(-[xy])?|position)$/.test(k)).map(([k, v]) => `${where(r)} { ${k}: ${v} }`))).toEqual([]);
    // 근거 줄: 앱 틀은 한 화면 높이, 코드 목록 안 칸은 목록 전체 높이를 JS가 준다
    expect(val(ALL.find((r) => r.media === '' && r.sel === '#app'), 'height')).toBe('100dvh');
    expect(read('src/view/vlist.ts')).toMatch(/this\.inner\.style\.height = /);
  });
});

// ───────────────────────── 실제 앱(jsdom): beforeprint·afterprint ─────────────────────────

interface Fake {
  readonly canvas: HTMLCanvasElement;
  readonly overlay: HTMLCanvasElement;
  fail: boolean;
}
const PROGRAM = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nG1 Y20\nG0 Z5\nM30\n';
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer as ArrayBuffer;
const print = (type: 'beforeprint' | 'afterprint'): void => void window.dispatchEvent(new Event(type));

/** 조건을 마감 시간까지 기다린다(ci-guard 13번) */
async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
const canvases = (): string[] => [...document.querySelectorAll('canvas')].map((c) => c.className || 'shot');

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
let savedGetContext: unknown;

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
  // rAF는 걸어 두기만(돌리지 않음 — 재생이 인쇄 사이에 나아가지 않는지 보려고)
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  // 2D 문맥 가짜: 뜬 원본만 적는다(jsdom 22는 캔버스 그리기가 없다)
  savedGetContext = proto.getContext;
  proto.getContext = function (this: HTMLCanvasElement, type: string) {
    return type === '2d' ? { drawImage: (src: HTMLCanvasElement) => void fake.log.push(`draw ${src.className}`) } : null;
  };
  fake.log.length = 0;
  uncaught.length = 0;
});
afterEach(() => {
  proto.getContext = savedGetContext;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('262차 인쇄 — 실제 앱(beforeprint·afterprint)', () => {
  it('(가)(마) 문서를 연 3D 보기: beforeprint에 같은 일 안에서 다시 그린 뒤 뜬 2D 캔버스를 GL 캔버스 바로 뒤(덧그림 아래)에 두고, 두 번 와도 하나, afterprint에 걷어 화면이 그대로', async () => {
    const app = makeApp();
    // 시작 화면(뷰어 없음): 사건이 와도 아무것도 하지 않는다
    print('beforeprint');
    print('afterprint');
    expect(canvases()).toEqual([]);
    expect(await app.openBuffer('print262.nc', bytes(PROGRAM))).toBe(true);
    expect(await until(() => app.state().parsed)).toBe(true);
    const api = window.opencadApp!;
    const v = api.viewer as unknown as Fake;
    api.selectLine(3);
    api.togglePlay();
    expect(app.state().playing).toBe(true);
    const before = JSON.stringify(app.state());
    const order = (): string[] => [...v.canvas.parentElement!.children].map((e) => e.className || 'shot');
    expect(order()).toEqual(['v3d-gl', 'v3d-overlay']);
    fake.log.length = 0;

    print('beforeprint');
    expect(fake.log, '다시 그린 뒤 그 일 안에서 뜸').toEqual(['render', 'draw v3d-gl']);
    expect(order()).toEqual(['v3d-gl', 'shot', 'v3d-overlay']);
    const shot = v.canvas.nextElementSibling as HTMLCanvasElement;
    expect(shot.localName).toBe('canvas');
    expect([shot.width, shot.height]).toEqual([640, 480]);
    expect(['position', 'object-fit', 'pointer-events'].map((k) => shot.style.getPropertyValue(k))).toEqual(['absolute', 'contain', 'none']);
    expect(shot.getAttribute('aria-hidden')).toBe('true');
    // 두 번 와도(브라우저가 미리보기를 다시 그림) 하나
    print('beforeprint');
    expect(order()).toEqual(['v3d-gl', 'shot', 'v3d-overlay']);
    expect(v.canvas.nextElementSibling).not.toBe(shot);

    print('afterprint');
    expect(order()).toEqual(['v3d-gl', 'v3d-overlay']);
    expect(canvases()).toEqual(['v3d-gl', 'v3d-overlay']);
    // 문서·고른 줄·재생 상태·위치·패널 그대로
    expect(JSON.stringify(app.state())).toBe(before);
    print('afterprint');
    expect(uncaught).toEqual([]);
  });

  it('(가) 뜨지 못하면(문맥을 잃어 다시 그리기가 던짐) 바꿔 두지 않고 오류도 없다', async () => {
    const app = makeApp();
    expect(await app.openBuffer('print262b.nc', bytes(PROGRAM))).toBe(true);
    expect(await until(() => app.state().parsed)).toBe(true);
    const v = window.opencadApp!.viewer as unknown as Fake;
    v.fail = true;
    print('beforeprint');
    expect(canvases()).toEqual(['v3d-gl', 'v3d-overlay']);
    print('afterprint');
    v.fail = false;
    print('beforeprint');
    expect(canvases()).toEqual(['v3d-gl', 'shot', 'v3d-overlay']);
    print('afterprint');
    expect(canvases()).toEqual(['v3d-gl', 'v3d-overlay']);
    expect(uncaught).toEqual([]);
  });

  it('소스 글: 인쇄 사건 듣기는 doc-late.ts printShot 한 줄(beforeprint·afterprint 고리), 앱은 뷰어를 만들 때 한 번 부르고, window.print는 작업 시트 하나, matchMedia 인쇄 질의는 없다', () => {
    function files(dir: string): string[] {
      return readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? files(`${dir}/${n}`) : n.endsWith('.ts') ? [`${dir}/${n}`] : []));
    }
    const hits: string[] = [];
    for (const f of files('src'))
      read(f)
        .split('\n')
        .forEach((line, i) => {
          if (/beforeprint|afterprint|window\.print\b|matchMedia\(['"]print|printShot\(/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line)) hits.push(`${f}:${i + 1} ${line.trim()}`);
        });
    expect(hits.map((h) => h.replace(/:\d+ /, ' '))).toEqual([
      'src/app/app.ts docLate().printShot(v);',
      "src/app/doc-late.ts export function printShot(v: Pick<Viewer3d, 'canvas' | 'renderNow'>): void {",
      "src/app/doc-late.ts for (const type of ['beforeprint', 'afterprint'] as const)",
      "src/app/doc-late.ts if (type === 'afterprint' || !c.isConnected) return;",
      // 577차: 작업 시트 단추(누를 때 받는 조각) — 단추로 부른 인쇄가 아니면 시트를 걷어 지금 화면을 찍는다
      "src/app/sheet.ts window.addEventListener('beforeprint', () => {",
      'src/app/sheet.ts window.print();',
    ]);
  });
});

// ───────────────────────── 대비(WCAG 상대 밝기) ─────────────────────────

function lum(hex: string): number {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}
function contrast(a: string, b: string): number {
  if (!/^#[0-9a-f]{3,6}$/i.test(a) || !/^#[0-9a-f]{3,6}$/i.test(b)) return 0;
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}
