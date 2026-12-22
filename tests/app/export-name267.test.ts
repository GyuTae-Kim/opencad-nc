// @vitest-environment jsdom
/**
 * 267차: 내보내는 파일 이름 견딤 — 앱이 내려받기 이름을 만드는 곳은 그림 저장(savePng — `<a download>`) 한 자리이고, 그 이름은 문서 이름(고른 파일·
 * 여러 파일 작업의 주 파일·주소 ?open= 끝 마디·공유 받은 파일)에서 온다 — 사용자가 고를 수 없는 글이다. 감사 표는 .runtime/r267/progress.md와 같은 번호.
 * (가) 운영 체제가 못 쓰는 글자·이름(Windows 금지 글자 `< > : " / \ | ? *`·제어 글자·예약 이름 CON·PRN·AUX·NUL·COM·LPT — 확장자가 붙어도·줄기 끝 점·빈칸),
 * (나) UTF-8 255바이트 — `.png`를 지키고 줄기를 글자 묶음 경계(서로게이트 쌍·결합 문자·NFD 한글 자모·이모지 ZWJ 가운데를 자르지 않음)에서 줄임,
 * (다) 방향 바꿈·가둠·표시 글자로 보이는 확장자 속이기(U+202A~202E·U+2066~2069·U+200E·U+200F·U+061C), (라) 비거나 점뿐인 이름 → opencad-nc.
 * 순수 함수(doc-late.ts safeFileName — 문서를 연 뒤 받는 조각, 첫 화면 JS 밖)와 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통,
 * url-png243 꼴)의 그림 저장 이름을 함께 본다.
 * 방향 글자는 소스에 날 글자로 두지 않는다(공용 규칙 15번 — 모두 \u 이스케이프). 가짜(fetch·임시 주소·a.click)는 시험마다 처음 꼴로 돌린다.
 */
import { File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync, statSync } from 'node:fs';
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

import { NcViewerApp } from '../../src/app/app';
import { safeFileName } from '../../src/app/doc-late';
import { RecentStore } from '../../src/app/recent';
import { ncSampleProgram } from '../../src/view/sample';
import { memoryBackend } from './recent-memory';

const SAMPLE = new TextEncoder().encode(ncSampleProgram());
const bytes = (s: string): number => new TextEncoder().encode(s).length;
/** 시험 메시지에서 보이지 않는 글자·결합 글자를 \u{…}로(실패 목록을 읽을 수 있게 — 날 방향 글자를 기록에 내지 않음) */
const show = (s: string): string => JSON.stringify(s.replace(/[\p{C}\p{M}ᅠ-ᇿ]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`));

/** 내려받기 이름이 어기는 기준 — (가)~(라) */
function violations(name: string): string[] {
  const out: string[] = [];
  const stem = name.endsWith('.png') ? name.slice(0, -4) : name;
  if (stem === name) out.push('확장자 .png 아님');
  if (/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name)) out.push('(가) 금지·제어 글자');
  if (/^(con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(\.|$)/i.test(name)) out.push('(가) 예약 이름');
  if (/[\s.]$/.test(stem)) out.push('(가) 줄기 끝 점·빈칸');
  if (bytes(name) > 255) out.push(`(나) ${bytes(name)}바이트`);
  if (/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/.test(name)) out.push('(다) 방향 글자');
  if (/[\ud800-\udfff]/u.test(name)) out.push('(나) 짝 없는 서로게이트');
  if (!stem || /^[\s.]/.test(stem)) out.push('(라) 빈·점 이름');
  return out;
}

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(241·243차 꼴) ─────────────────────────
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
      } finally {
        parseScope.to = null;
      }
    }, 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}

const URL_START = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
};
let made = 0;
const clicks: string[] = [];
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

function makeApp(href: string): NcViewerApp {
  history.replaceState(null, '', href);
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
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
/** 그림 저장을 눌러 내려받기 이름을 받는다(저장하지 못하면 null) */
async function saved(app: NcViewerApp): Promise<string | null> {
  const before = clicks.length;
  await app.savePng();
  return clicks.length > before ? clicks.at(-1)! : null;
}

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
  vi.stubGlobal('fetch', async () => ({
    ok: true,
    status: 200,
    headers: { get: (): string => 'text/plain' },
    arrayBuffer: async (): Promise<ArrayBuffer> => SAMPLE.slice().buffer as ArrayBuffer,
  }));
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => `blob:${location.origin}/${++made}` });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement): void {
    clicks.push(this.download);
  });
  clicks.length = 0;
  uncaught.length = 0;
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

const PAIR = '\u{1F469}\u200D\u{1F4BB}';
const NFD_HAN = '한';

describe('safeFileName — 순수 함수(doc-late.ts)', () => {
  it('P1 (가)(다) 금지·제어·방향 글자와 짝 없는 서로게이트는 「_」 — 다른 글자는 그대로', () => {
    const cases: [string, string][] = [
      ['a<b>:c"d/e\\f|g?h*i', 'a_b__c_d_e_f_g_h_i.png'],
      ['a\u0000b\u001fc\u007fd\te\nf', 'a_b_c_d_e_f.png'],
      ['O1234\u202Egnp.exe', 'O1234_gnp.exe.png'],
      ['a\u202Ab\u202Bc\u202Cd\u202De\u2066f\u2067g\u2068h\u2069i\u200Ej\u200Fk\u061Cl', 'a_b_c_d_e_f_g_h_i_j_k_l.png'],
      ['\ud800ab\udc00', '_ab_.png'],
      ['가공 O1234 (주 프로그램)·ä', '가공 O1234 (주 프로그램)·ä.png'],
      [`${PAIR}${NFD_HAN}é`, `${PAIR}${NFD_HAN}é.png`],
    ];
    const got = cases.map(([s]) => safeFileName(s, '.png'));
    expect(got.map(show)).toEqual(cases.map(([, w]) => show(w)));
  });

  it('P2 (가)(라) 예약 이름(확장자가 붙어도·대소문자)·앞뒤 점·빈칸·빈 이름 → 「_」 덧붙임·지움·opencad-nc', () => {
    const cases: [string, string][] = [
      ['CON', 'CON_.png'],
      ['con.tar', 'con_.tar.png'],
      ['Nul.', 'Nul_.png'],
      ['aux ', 'aux_.png'],
      ['COM1', 'COM1_.png'],
      ['lpt9.x.y', 'lpt9_.x.y.png'],
      ['COM0', 'COM0_.png'],
      ['LPT¹', 'LPT¹_.png'],
      ['PRN', 'PRN_.png'],
      ['CONSOLE', 'CONSOLE.png'],
      ['xcon', 'xcon.png'],
      ['CON-1', 'CON-1.png'],
      ['', 'opencad-nc.png'],
      ['.', 'opencad-nc.png'],
      ['..', 'opencad-nc.png'],
      [' . . ', 'opencad-nc.png'],
      ['　', 'opencad-nc.png'],
      // 518차: 보이는 글자가 없는 이름도 빈 이름과 같게(U+FEFF뿐은 빈칸 지우기로 전에도) — 보이는 글자가 있으면 그대로
      ['\u200B', 'opencad-nc.png'],
      ['\u00AD\u2060', 'opencad-nc.png'],
      ['a\u200Bb', 'a\u200Bb.png'],
      ['.hidden', 'hidden.png'],
      ['part. ', 'part.png'],
      ['  a b  ', 'a b.png'],
    ];
    expect(cases.map(([s]) => safeFileName(s, '.png'))).toEqual(cases.map(([, w]) => w));
  });

  it('P3 (나) UTF-8 255바이트 — 확장자 몫을 빼고 줄기를 글자 묶음 경계에서(서로게이트 쌍·결합 문자·NFD 한글·ZWJ 가운데를 자르지 않음)', () => {
    const a = (n: number): string => 'a'.repeat(n);
    const cases: [string, string, string][] = [
      ['251바이트 그대로', a(251), `${a(251)}.png`],
      ['252 → 251', a(252), `${a(251)}.png`],
      ['한글 83자 + aa = 251 그대로', `${'가'.repeat(83)}aa`, `${'가'.repeat(83)}aa.png`],
      ['한글 84자 252 → 83자', '가'.repeat(84), `${'가'.repeat(83)}.png`],
      ['결합 문자 가운데(e + U+0301)', `${a(249)}é`, `${a(249)}.png`],
      ['서로게이트 쌍 가운데', `${a(249)}\u{1F600}`, `${a(249)}.png`],
      ['NFD 한글 음절 가운데', `${a(245)}${NFD_HAN}`, `${a(245)}.png`],
      ['이모지 ZWJ 묶음 가운데', `${a(245)}${PAIR}`, `${a(245)}.png`],
      ['자른 끝 빈칸·점 지움', `${a(249)} .${a(10)}`, `${a(249)}.png`],
    ];
    const got = cases.map(([, s]) => safeFileName(s, '.png'));
    expect(got.map(show)).toEqual(cases.map(([, , w]) => show(w)));
    expect(got.filter((n) => bytes(n) > 255)).toEqual([]);
    // 확장자 몫이 다르면 그만큼(.jpeg 5바이트 — 줄기 250)
    expect(safeFileName(a(300), '.jpeg')).toBe(`${a(250)}.jpeg`);
    // 아주 긴 줄기(주소 ?open= 끝 마디 — 1 MiB 한 번, 메모리에서)도 곧 끝난다
    const t0 = performance.now();
    const long = safeFileName('가'.repeat(1 << 20), '.png');
    expect([bytes(long), long.endsWith('가.png'), performance.now() - t0 < 1000]).toEqual([253, true, true]);
  });
});

describe('실제 앱 — 그림 저장의 <a download> 이름(문서 이름이 온 길마다)', () => {
  // [줄 이름, 주소 끝 이름(고른 파일은 문서 이름), 바랄 내려받기 이름, 바랄 문서 이름(없으면 둘째 칸 그대로)]
  // 545차: 주소 끝 마디는 문서 이름이 될 때 경로 나눔 앞·제어 글자를 걷는다(format.ts downloadName — RFC 6266 §4.3) — 경로 나눔이 든 금지 글자 이름은
  // 고른 파일 이름(F11)으로 옮겼고, 주소의 제어 글자는 문서 이름에서 이미 빠진다(U2)
  const viaUrl: [string, string, string, string?][] = [
    ['U1 금지 글자', 'a<b>:c"d|e?f*g.nc', 'a_b__c_d_e_f_g.png'],
    ['U2 제어 글자(문서 이름에서 걷음 — 545차)', 'a\u0000b\u001fc\u007fd\te.nc', 'abcde.png', 'abcde.nc'],
    ['U3 RLO로 확장자 속이기', 'O1234\u202Egnp.exe.nc', 'O1234_gnp.exe.png'],
    ['U4 가둠·표시 글자', 'a\u2066b\u2067c\u2068d\u2069e\u200Ef\u200Fg\u061Ch\u202Ai.nc', 'a_b_c_d_e_f_g_h_i.png'],
    ['U5 한글 100자(300바이트)', `${'가'.repeat(100)}.nc`, `${'가'.repeat(83)}.png`],
    ['U6 결합 문자 100묶음', `${'é'.repeat(100)}.nc`, `${'é'.repeat(83)}.png`],
    ['U7 NFD 한글 40음절(macOS 이름)', `${NFD_HAN.repeat(40)}.nc`, `${NFD_HAN.repeat(27)}.png`],
    ['U8 이모지 ZWJ 30묶음', `${PAIR.repeat(30)}.nc`, `${PAIR.repeat(22)}.png`],
  ];
  const viaFile: [string, string, string][] = [
    ['F1 예약 이름', 'CON.nc', 'CON_.png'],
    ['F2 예약 이름 + 확장자 둘', 'nul.tar.nc', 'nul_.tar.png'],
    ['F3 예약 이름 대소문자·끝 빈칸', 'Lpt9 .nc', 'Lpt9_.png'],
    ['F4 예약 아님', 'CONSOLE.nc', 'CONSOLE.png'],
    ['F5 확장자만', '.nc', 'opencad-nc.png'],
    ['F6 점뿐', '...nc', 'opencad-nc.png'],
    ['F7 점·빈칸뿐', ' . .nc', 'opencad-nc.png'],
    ['F8 앞 점(숨은 파일)', '.hidden.nc', 'hidden.png'],
    ['F9 줄기 끝 점·빈칸', 'part. .nc', 'part.png'],
    ['F10 보통 이름', 'O1234.nc', 'O1234.png'],
    ['F11 금지 글자·경로 나눔', 'a<b>:c"d|e?f*g\\h/i.nc', 'a_b__c_d_e_f_g_h_i.png'],
    ['F12 제어 글자', 'a\u0000b\u001fc\u007fd\te.nc', 'a_b_c_d_e.png'],
  ];

  it('주소 ?open= 끝 마디(아무 글자 — 퍼센트 꼴) · 고른 파일 이름 — 이름마다 (가)~(라)를 어기지 않고 바랄 이름 그대로', async () => {
    const bad: string[] = [];
    for (const [label, name, want, doc = name] of viaUrl) {
      // 물음 값은 한 번 풀린다(URLSearchParams) — 경로 안 글자로 남게 두 번 싼다
      const app = makeApp(`/opencad-nc/?open=${encodeURIComponent(`/files/${encodeURIComponent(name)}`)}`);
      const opened = await until(() => app.state().docName !== null && idle(app));
      const got = opened ? await saved(app) : null;
      if (!opened || app.state().docName !== doc) bad.push(`${label}: 열리지 않음(문서 이름 ${show(String(app.state().docName))})`);
      else if (got === null) bad.push(`${label}: 저장되지 않음`);
      else {
        const v = violations(got);
        if (v.length || got !== want) bad.push(`${label}: ${show(got)}${v.length ? ` — ${v.join('·')}` : ''}${got !== want ? ` (바람 ${show(want)})` : ''}`);
      }
    }
    const app = makeApp('/opencad-nc/');
    for (const [label, name, want] of viaFile) {
      const ok = await app.openFile(new NodeFile([SAMPLE], name) as unknown as File);
      const got = ok ? await saved(app) : null;
      if (!ok || app.state().docName !== name) bad.push(`${label}: 열리지 않음`);
      else if (got === null) bad.push(`${label}: 저장되지 않음`);
      else {
        const v = violations(got);
        if (v.length || got !== want) bad.push(`${label}: ${show(got)}${v.length ? ` — ${v.join('·')}` : ''}${got !== want ? ` (바람 ${show(want)})` : ''}`);
      }
    }
    expect(bad).toEqual([]);
    expect(uncaught).toEqual([]);
  });

  it('소스 글: 내려받기 이름을 쓰는 자리(`.download =`)는 모두 safeFileName을 거친다 — 새 내보내기 길도 같은 다듬기로', () => {
    const root = resolve(__dirname, '../../src');
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : /\.ts$/.test(n) ? [join(dir, n)] : []));
    const lines = walk(root).flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .map((l, i) => [`${f.slice(root.length + 1)}:${i + 1}`, l] as const)
        .filter(([, l]) => /\.download\s*=/.test(l)),
    );
    expect(lines.filter(([, l]) => !l.includes('safeFileName(')).map(([at, l]) => `${at} ${l.trim()}`)).toEqual([]);
    // 그림 저장(app.ts)·표 CSV와 깎은 모양 STL(574차 — export-data.ts)·공유용 HTML 저장(유입 ④-2 — share-file.ts)
    expect(lines.map(([at]) => at)).toEqual([expect.stringMatching(/^app[\\/]app\.ts:\d+$/), expect.stringMatching(/^app[\\/]export-data\.ts:\d+$/), expect.stringMatching(/^app[\\/]share-file\.ts:\d+$/)]);
  });
});
