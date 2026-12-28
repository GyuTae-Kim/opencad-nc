// @vitest-environment jsdom
/**
 * 248차: 파일에서 온 글 안전(남이 만든 NC 파일 — 내려받은 파일·공유 받은 파일·주소로 연 파일). G-code 주석·프로그램 이름·공구 이름(주석 속 T 줄),
 * Heidenhain(TOOL CALL "이름"·LBL "이름"·; 주석)·Siemens(; 주석·MSG("…")·DEF STRING·T="이름")·KDT XML·PGI(판재 작업 이름·공구 이름·속성 값)·파일 이름에
 * HTML·링크·수식 머리·방향 바꿈(U+202E)·제어 문자·짝 없는 서로게이트·수만 글자를 넣은 작은 프로그램을 실제 앱(jsdom·가짜 뷰어)에서 열어
 * 코드·공구·가공·변수·정보 탭과 PNG 저장까지 다 보고 (가)~(마)를 단언한다. 감사 표는 .runtime/r248/progress.md와 같은 번호.
 * - (가) HTML로 풀리지 않음: globalThis.__xss가 서지 않고 DOM에 img·on* 속성·javascript: 링크가 없고 그 글이 글 그대로 보인다.
 *   앱이 HTML로 넣는 자리(h()의 html·innerHTML·insertAdjacentHTML)는 아이콘·앱 원문뿐인지 소스 글로도 센다(새 자리·새 값이 생기면 실패 — 출처를 다시 볼 것).
 * - (나) 속성: 링크는 앱 상수(https)뿐, style에 파일 글이 들지 않는다. (다) 내보내기: PNG 이름은 파일 이름 + .png, 복사·표 꼴 복사는 앱에 없다(생기면 수식 머리 막기와 함께).
 * - (라) 방향 바꿈: 파일 글 칸(translate="no")은 CSS로 글자 방향을 가둔다(248차 고침 — 뒤에 잇는 앱 글을 뒤집지 않게), 해석 경고가 끼운 파일 조각의
 *   방향 바꿈·가둠 글자는 경고를 모을 때 U+FFFD로(248차 고침 — model.ts NcWarnings). 제어 문자·짝 없는 서로게이트·수만 글자에도 정해진 시간 안에 열린다.
 * - (마) XML: DOCTYPE 안 개체 선언(바깥 파일·개체 폭증)을 풀지 않고 숫자 참조만 푼다 — 글이 늘지 않고 정해진 시간 안에 끝난다.
 * 실제 앱에 진짜 해석 손님(client.ts)과 가짜 Worker — 받은 요청을 진짜 해석 워커 몸통(parse.worker.ts — 가짜 self)에 같은 스레드에서 넘긴다(241·243차 꼴).
 * 저부하: 수만 글자는 한 번씩(메모리에서), 그림은 가짜 toBlob. 가짜(Worker·주소·임시 주소·a.click·globalThis.__xss)는 시험마다 처음 꼴로 돌린다.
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
import { RecentStore } from '../../src/app/recent';
import { ncSampleProgram } from '../../src/view/sample';
import { parseXml } from '../../src/xml';
import { memoryBackend } from './recent-memory';

// ───────────────────────── 남이 만든 글(지시문의 꼴 그대로) ─────────────────────────
const IMG = '<img src=x onerror=globalThis.__xss=1>';
const SVG = '"><svg onload=globalThis.__xss=1>';
const JS = 'javascript:globalThis.__xss=1';
const EQ = '=HYPERLINK("http://x")';
const RLO = '\u202Egpj.exe';
/** 제어 문자(NUL 하나 — looksBinary는 NUL이 넷 넘어야 이진으로 본다)·ESC 색 꼴 */
const CTRL = '\u0000\u0001\u0007\u001b[31m\u001f';
/** 방향을 바꾸거나 가두는 글자(끼워 넣기·덮어쓰기·가두기 — U+202A~U+202E, U+2066~U+2069) */
const BIDI = /[\u202A-\u202E\u2066-\u2069]/;
const LONG = 50_000;

const enc = (t: string): Uint8Array => new TextEncoder().encode(t);
/** XML 글로(속성·글 칸에 넣을 수 있게) */
const x = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// 머리 주석 = 프로그램 이름(80자), (T1 …) = 공구 1 이름, ; 주석·괄호 주석은 코드 줄 그대로
const FANUC = `%
O1234 (${IMG})
(T1 ${SVG} D=6.)
T1 M6
G21 G90 G17
G0 X0 Y0 Z5 ; ${JS}
G1 Z-1 F100 (${EQ})
G1 X10 (${RLO} ${CTRL})
G1 Y10
G1 X0 Y0
M30
%
`;
// 이름만 있는 공구 셋(TOOL CALL "이름" — 공구 표 이름 칸), 없는 표지를 부르는 CALL LBL(해석 경고에 파일 조각이 끼임)
const HEID = `0 BEGIN PGM P248 MM
1 BLK FORM 0.1 Z X+0 Y+0 Z-20
2 BLK FORM 0.2 X+100 Y+100 Z+0
3 TOOL CALL "${IMG}" Z S3000 F500
4 L X+10 Y+10 Z+5 R0 FMAX ; ${SVG}
5 L Z-2 F200
6 L X+40 Y+10
7 TOOL CALL "${JS}" Z S2000
8 L X+40 Y+40 FMAX
9 TOOL CALL "${RLO}" Z S1000
10 L X+20 Y+40 FMAX
11 CALL LBL "${RLO}"
12 L X+60 Y+60 F300 ; ${EQ}
13 END PGM P248 MM
`;
const SIEM = `%_N_T248_MPF
; ${IMG}
DEF STRING[60] S1="${JS}"
MSG("${JS}")
T="${IMG}"
M6
G90 G0 X0 Y0 Z5
G1 Z-1 F100 ; ${EQ}
G1 X10 ; ${RLO} ${CTRL}
G1 Y10
M30
`;
const OUTLINE = '<PanelOutline><Vertex><X1>0</X1><Y1>400</Y1></Vertex><Vertex><X1>600</X1><Y1>400</Y1></Vertex><Vertex><X1>600</X1><Y1>0</Y1></Vertex><Vertex><X1>0</X1><Y1>0</Y1></Vertex><Vertex><X1>0</X1><Y1>400</Y1></Vertex></PanelOutline>';
/** KDT XML: 판 이름·변수 풀이·모르는 종류(TypeNo 99~95 — 작업 목록 이름과 해석 경고에 TypeName이 낌)·공구 이름 */
const kdt = (cads: string): string => `<?xml version="1.0" encoding="utf-8"?>
<KDTPanelFormat>
 <PANEL>
  <PanelLength>600</PanelLength><PanelWidth>400</PanelWidth><PanelThickness>18</PanelThickness>
  <PanelName>${x(IMG)}</PanelName><PanelQuantity>1</PanelQuantity><Inch>0</Inch>
  <Params>
   <Param Comment="${x(SVG)}" Key="L" Value="600.00"/>
   <Param Comment="${x(JS)}" Key="W" Value="400.00"/>
   <Param Comment="${x(EQ)}" Key="T" Value="18.00"/>
  </Params>
  ${OUTLINE}
 </PANEL>
 <CAD><TypeNo>1</TypeNo><TypeName>Vertical Hole</TypeName><X1>32</X1><Y1>40</Y1><Depth>13</Depth><Diameter>5</Diameter><Enable>1</Enable></CAD>
${cads}
</KDTPanelFormat>
`;
const KDT = kdt(
  [
    `<CAD><TypeNo>99</TypeNo><TypeName>${x(IMG)}</TypeName><Enable>1</Enable></CAD>`,
    `<CAD><TypeNo>98</TypeNo><TypeName>${x(SVG)}</TypeName><Enable>1</Enable></CAD>`,
    `<CAD><TypeNo>97</TypeNo><TypeName>${x(JS)}</TypeName><Enable>1</Enable></CAD>`,
    // 숫자 참조: 방향 바꿈·짝 없는 서로게이트·제어 문자(XML 숫자 참조만 이 글자들을 낼 수 있다 — 바이트 글은 TextDecoder가 서로게이트를 U+FFFD로)
    `<CAD><TypeNo>96</TypeNo><TypeName>${x(EQ)} &#x202E;gpj.exe &#xD800;&#1;&#x7;</TypeName><Enable>1</Enable></CAD>`,
    `<CAD><TypeNo>5</TypeNo><TypeName>Circle</TypeName><ToolName>${x(IMG)}</ToolName><CenterX>200</CenterX><CenterY>200</CenterY><Radius>17.5</Radius><Empty>1</Empty><Width>35</Width><Depth>13</Depth><Enable>1</Enable></CAD>`,
  ].join('\n'),
);
/** DOCTYPE 안 개체 선언: 바깥 파일(SYSTEM)·개체 폭증(a9 = lol × 10⁹) */
const DTD = (root: string): string =>
  `<!DOCTYPE ${root} [\n<!ENTITY e SYSTEM "file:///etc/passwd">\n<!ENTITY a0 "lol">\n${Array.from({ length: 9 }, (_, i) => `<!ENTITY a${i + 1} "${`&a${i};`.repeat(10)}">`).join('\n')}\n]>`;
const PGI_BOMB = `<?xml version="1.0" encoding="utf-8"?>
${DTD('pgi')}
<pgi>
 <panel length="600" width="400" thickness="18" name="&a9;&e;" quantity="1">
  <outlines><outline x="0" y="400" bulge="0"/><outline x="600" y="400" bulge="0"/><outline x="600" y="0" bulge="0"/><outline x="0" y="0" bulge="0"/><outline x="0" y="400" bulge="0"/></outlines>
  <hole x="32" y="40" z="0" diameter="5" depth="13" direction="z-" enable="1" order="1"/>
 </panel>
</pgi>
`;
const KDT_BOMB = kdt(`<CAD><TypeNo>94</TypeNo><TypeName>&a9;&e;</TypeName><Enable>1</Enable></CAD>`).replace('<KDTPanelFormat>', `${DTD('KDTPanelFormat')}\n<KDTPanelFormat>`);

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

// 임시 주소·내려받기 가짜(243차 꼴 — jsdom에는 createObjectURL이 없고 a.click은 이동하지 않는다)
const URL_START = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
};
let made = 0;
const clicks: { href: string; download: string }[] = [];

// ───────────────────────── 앱과 관찰 ─────────────────────────
const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);
const g = globalThis as unknown as Record<string, unknown>;

function makeApp(): NcViewerApp {
  history.replaceState(null, '', '/opencad-nc/');
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
function within<T>(p: Promise<T>, ms: number): Promise<T | '응답 없음'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<'응답 없음'>((r) => (timer = setTimeout(() => r('응답 없음'), ms)))]).finally(() => clearTimeout(timer));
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
/** 처리 안 된 약속 거부는 다음 시계 차례에 알려진다(한 번 — 알림 차례) */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')!.hidden;
const startError = (): string => {
  const el = document.querySelector<HTMLElement>('.start-error');
  return el && !el.hidden ? (el.textContent ?? '') : '';
};
type Doc = { scene: { warnings?: string[] }; nc?: { warnItems: { text: string }[] }; mpr?: { warnItems: { text: string }[] } } | null;
const docOf = (app: NcViewerApp): Doc => (app as unknown as { doc: Doc }).doc;
/** 문서의 해석 경고 글(경고 묶음 글 — 정보 탭·코드 줄 풍선 글이 쓰는 것, 그다음 「N번 줄: 」을 붙인 장면 경고) */
const warningsOf = (app: NcViewerApp): string[] => {
  const d = docOf(app);
  return [...(d?.nc?.warnItems ?? d?.mpr?.warnItems ?? []).map((w) => w.text), ...(d?.scene.warnings ?? [])];
};

/** (가)(나) HTML로 풀린 흔적: 앱이 만들지 않는 꼴(img 등), on* 속성, http·https 밖 링크, 파일 글이 든 style */
function injected(): string[] {
  const out: string[] = [];
  for (const el of document.querySelectorAll('img, iframe, script, object, embed')) out.push(el.tagName.toLowerCase());
  for (const el of document.querySelectorAll('*')) {
    for (const a of el.attributes) if (/^on/i.test(a.name)) out.push(`${el.tagName.toLowerCase()}[${a.name}]`);
    const style = el.getAttribute('style');
    if (style && /globalThis|javascript:|url\(|expression\(/i.test(style)) out.push(`${el.tagName.toLowerCase()}[style]`);
  }
  for (const a of document.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href')!;
    if (!/^https?:$/.test(new URL(href, document.baseURI).protocol)) out.push(`a[href=${href}]`);
  }
  return out;
}

const TABS = ['code', 'tools', 'ops', 'vars', 'info'] as const;
/**
 * 파일을 고른 것처럼 열고, 그 문서의 탭(코드·공구·가공·변수·정보)을 차례로 눌러 그린 뒤 PNG를 저장한다.
 * 몸통은 탭을 바꾸면 비워지므로 탭마다 보인 글을 모은다(seen)
 */
async function openTour(app: NcViewerApp, name: string, text: string): Promise<{ ok: boolean | '응답 없음'; ms: number; seen: string; tabs: string[]; download: string | undefined }> {
  const t0 = performance.now();
  const ok = await within(app.openFile(new NodeFile([enc(text) as Uint8Array<ArrayBuffer>], name) as unknown as File), 3000);
  const ms = performance.now() - t0;
  await tick();
  let seen = document.body.textContent ?? '';
  const tabs: string[] = [];
  for (const k of TABS) {
    const b = document.querySelector<HTMLButtonElement>(`.panel-tab[data-tab="${k}"]`);
    if (!b) continue;
    b.click();
    const body = document.getElementById('panel-body')!;
    if (await until(() => body.dataset.tab === k && body.childElementCount > 0 && !(body.textContent ?? '').includes('불러오는 중…'))) tabs.push(k);
    seen += `\n${document.body.textContent ?? ''}`;
  }
  const before = clicks.length;
  if (ok === true) await within(app.savePng(), 3000);
  return { ok, ms, seen, tabs, download: clicks.length > before ? clicks.at(-1)!.download : undefined };
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  await import('../../src/view/sample');
  // 해석 워커 몸통: 모듈이 처음 읽힐 때의 self에 처리기를 단다(240차 꼴)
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
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (): string => `blob:${location.origin}/${++made}` });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: (): void => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement): void {
    clicks.push({ href: this.href, download: this.download });
  });
  clicks.length = 0;
  uncaught.length = 0;
  delete g.__xss;
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const k of ['createObjectURL', 'revokeObjectURL'] as const) {
    const d = URL_START[k];
    if (d) Object.defineProperty(URL, k, d);
    else delete (URL as unknown as Record<string, unknown>)[k];
  }
  delete g.__xss;
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('(가)(나)(다) 실제 앱: 남이 만든 글을 넣은 프로그램을 열고 탭·PNG 저장까지 — HTML로 풀리지 않고 글 그대로', () => {
  const cases: [string, string, string, string[], string[]][] = [
    // [줄 이름, 파일 이름, 글, 열려야 할 탭, 글 그대로 보여야 할 조각]
    ['Fanuc G-code', `${IMG}.nc`, FANUC, ['code', 'tools', 'info'], [IMG, SVG, JS, EQ, RLO]],
    ['Heidenhain 대화식', 'h248.h', HEID, ['code', 'tools', 'info'], [IMG, SVG, JS, EQ, 'CALL LBL']],
    ['Siemens', 's248.mpf', SIEM, ['code', 'tools', 'info'], [IMG, JS, EQ, RLO]],
    ['KDT XML 판재', 'k248.xml', KDT, ['ops', 'vars', 'code', 'info'], [IMG, SVG, JS, EQ]],
  ];
  for (const [label, name, text, wantTabs, shown] of cases)
    it(label, async () => {
      const app = makeApp();
      const r = await openTour(app, name, text);
      // 열림·정해진 시간·처리 안 된 오류 없음·탭이 그려짐
      expect([r.ok, r.ms < 3000, uncaught, idle(app)]).toEqual([true, true, [], true]);
      expect(r.tabs).toEqual(TABS.filter((k) => wantTabs.includes(k)));
      // (가) HTML로 풀리지 않음 — 스크립트가 돌지 않고 앱이 만들지 않는 꼴이 없다, (나) 링크·style
      expect([g.__xss, injected()]).toEqual([undefined, []]);
      // 글 그대로(속성이 아니라 글 마디로)
      expect(shown.filter((s) => !r.seen.includes(s))).toEqual([]);
      // (다) PNG 이름 = 파일 이름(확장자 뺌) + .png — 267차: 운영 체제 금지 글자(< >)는 앱이 「_」로 다듬는다(export-name267)
      expect(r.download).toBe(`${name.replace(/\.[^.]+$/, '').replace(/[<>]/g, '_')}.png`);
    });
});

describe('(라) 방향 바꿈·제어 문자·짝 없는 서로게이트·수만 글자', () => {
  it('파일 이름·공구 이름의 U+202E는 파일 글 칸(translate="no") 안에만 들고, 그 칸은 CSS로 글자 방향을 가둔다(뒤에 잇는 앱 글을 뒤집지 않게)', async () => {
    const app = makeApp();
    const name = `${RLO}.nc`;
    // 빈 파일 → 시작 화면 오류 칸 「이름: 까닭」 — 이름만 파일 글 칸, 까닭은 그 밖
    expect(await within(app.openFile(new NodeFile([], name) as unknown as File), 3000)).toBe(false);
    const err = document.querySelector<HTMLElement>('.start-error')!;
    const holder = [...err.querySelectorAll('[translate="no"]')].map((e) => e.textContent);
    expect([holder, startError().startsWith(`${name}: `), startError().length > name.length + 2]).toEqual([[name], true, true]);
    // 같은 이름으로 예제를 열면 제목 막대(펼친 칸 — 따로 줄)·최근 문서 줄(파일 글 칸)·PNG 이름
    const r = await openTour(app, name, ncSampleProgram());
    // 267차: 내려받기 이름의 방향 바꿈 글자는 「_」(보이는 확장자 속이기 — export-name267), 화면 이름은 그대로(가둠)
    expect([r.ok, document.querySelector('.docname')!.textContent, r.download]).toEqual([true, name, '_gpj.exe.png']);
    expect(await until(() => [...document.querySelectorAll('.recent-name[translate="no"]')].some((n) => n.textContent === name))).toBe(true);
    // 공구 표: 이름만 있는 공구(TOOL CALL "\u202Egpj.exe")의 이름 칸
    const h = makeApp();
    await openTour(h, 'h248.h', HEID);
    document.querySelector<HTMLButtonElement>('.panel-tab[data-tab="tools"]')!.click();
    expect(await until(() => [...document.querySelectorAll('#panel-body td[translate="no"]')].some((td) => td.textContent === RLO))).toBe(true);
    expect([uncaught, g.__xss]).toEqual([[], undefined]);
    // 248차 고침: 파일 글 칸이 글자 방향을 가두는 규칙(첫 화면 CSS) — 없으면 이름 뒤 「: 까닭」·「 · 좌표」가 뒤집혀 보였다
    const css = readFileSync(resolve(__dirname, '../../src/app/styles.css'), 'utf8');
    expect(/\[translate=(['"])no\1\]\s*\{[^}]*unicode-bidi:\s*isolate/.test(css)).toBe(true);
  });

  it('해석 경고가 끼운 파일 조각의 방향 바꿈·가둠 글자는 U+FFFD로 — 경고의 앱 글이 뒤집히지 않는다(제어 문자·짝 없는 서로게이트는 그대로 글)', async () => {
    const h = makeApp();
    await openTour(h, 'h248.h', HEID);
    const hw = warningsOf(h);
    const k = makeApp();
    const r = await openTour(k, 'k248.xml', KDT);
    const kw = warningsOf(k);
    const shown = [...document.querySelectorAll('#panel-body .warn-list li')].map((li) => li.textContent ?? '');
    expect([r.ok, uncaught]).toEqual([true, []]);
    // 찾을 경고: CALL LBL "\u202Egpj.exe": 표지가 없음 · CAD 96 …\u202Egpj.exe \uD800…: 해석하지 못해 목록에만 넣음
    const lbl = hw.filter((w) => w.includes('CALL LBL') && w.includes('표지가 없음'));
    const cad = kw.filter((w) => w.startsWith('CAD 96 '));
    expect([lbl.length > 0, cad.length > 0, cad.every((w) => w.includes('\uD800') && w.includes('\u0001')), shown.some((s) => s.includes('CAD 96 '))]).toEqual([true, true, true, true]);
    // 248차 고침(model.ts NcWarnings): 방향 바꿈 글자 없음, 그 자리는 U+FFFD
    expect([...hw, ...kw, ...shown].filter((w) => BIDI.test(w))).toEqual([]);
    expect([...lbl, ...cad].every((w) => w.includes('\uFFFD'))).toBe(true);
  });

  it(`수만 글자(${LONG}) 주석 줄·공구 이름·판재 작업 이름 — 정해진 시간 안에 열리고 쓸 수 있으며, 그 경고를 다른 언어로 옮겨도 멈추지 않는다`, async () => {
    const A = 'A'.repeat(LONG);
    const progs: [string, string][] = [
      ['long.nc', FANUC.replace('G1 Y10\n', `G1 Y10 (${A})\n`)],
      ['long.h', HEID.replace(`"${JS}"`, `"${A}"`)],
      ['long.xml', kdt(`<CAD><TypeNo>95</TypeNo><TypeName>${A}</TypeName><Enable>1</Enable></CAD>`)],
    ];
    const times: number[] = [];
    let longWarning = '';
    for (const [name, text] of progs) {
      const app = makeApp();
      const r = await openTour(app, name, text);
      times.push(Math.round(r.ms));
      expect([name, r.ok, r.ms < 3000, idle(app), r.seen.includes(A), uncaught]).toEqual([name, true, true, true, true, []]);
      longWarning ||= warningsOf(app).find((w) => w.includes(A)) ?? '';
    }
    // 판재 작업 이름이 낀 해석 경고(5만 자)를 영어로 옮기는 번역층(site-kit translate — 틀 맞추기 정규식)
    const { translate } = await import('../../site/i18n.mjs');
    const t0 = performance.now();
    const en = translate(longWarning, 'en');
    const ms = performance.now() - t0;
    expect([longWarning.length > LONG, en.includes(A), /[가-힣]/.test(en), ms < 1000]).toEqual([true, true, false, true]);
    expect(times.every((t) => t < 3000)).toBe(true);
  });
});

describe('(마) XML 판재 파일: DOCTYPE 안 개체 선언(바깥 파일·개체 폭증)을 풀지 않는다', () => {
  it('parseXml: 선언한 개체는 글 그대로, 숫자 참조만 푼다(범위 밖 숫자는 그대로) — 글이 늘지 않고 바로 끝난다', () => {
    const many = '&a9;'.repeat(10_000);
    const text = `<?xml version="1.0"?>\n${DTD('r')}\n<r x="&a9;&e;">${many}&e;&#x41;&#xD800;&#0;&#x110000;&#99999999999999999999;</r>`;
    const t0 = performance.now();
    const { root, problems } = parseXml(text);
    const ms = performance.now() - t0;
    expect([root.name, root.attrs.x, root.text.length, root.text.endsWith('&e;A\uD800\u0000&#x110000;&#99999999999999999999;'), ms < 200]).toEqual([
      'r',
      '&a9;&e;',
      many.length + '&e;A\uD800\u0000&#x110000;&#99999999999999999999;'.length,
      true,
      true,
    ]);
    expect(problems.map((p) => p.message)).toContain('DOCTYPE 선언은 읽지 않음(개체 선언도 풀지 않음)');
  });

  it('실제 앱: DOCTYPE 폭탄을 품은 PGI는 열리되 개체를 풀지 않고(경고로 알림), KDT XML은 풀지 않은 채 열거나 거절한다 — 정해진 시간·덮개 없음', async () => {
    const p = makeApp();
    const r = await openTour(p, 'p248.pgi', PGI_BOMB);
    expect([r.ok, r.ms < 3000, idle(p), warningsOf(p).includes('XML: DOCTYPE 선언은 읽지 않음(개체 선언도 풀지 않음)'), r.seen.includes('lollol'), uncaught]).toEqual([true, true, true, true, false, []]);
    const k = makeApp();
    const t0 = performance.now();
    const ok = await within(k.openFile(new NodeFile([enc(KDT_BOMB) as Uint8Array<ArrayBuffer>], 'k248-dtd.xml') as unknown as File), 3000);
    await tick();
    // 지금: 형식 판별(xmlRootName)이 [ … ] 안 선언을 건너뛰지 못해 KDT로 보지 않고 「… 아닌 XML 파일」로 거절(풀지 않음은 같음 — 남은 일)
    expect([ok === '응답 없음', performance.now() - t0 < 3000, idle(k), (document.body.textContent ?? '').includes('lollol'), uncaught]).toEqual([false, true, true, false, []]);
    expect(ok === true || startError().startsWith('k248-dtd.xml: ')).toBe(true);
  });
});

describe('소스 글: HTML로 넣는 자리와 복사(재발 막기 — 새 자리·새 값이 생기면 출처를 다시 본다)', () => {
  const ROOT = resolve(__dirname, '../..');
  function tsFiles(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(join(ROOT, dir)).sort()) {
      const p = `${dir}/${name}`;
      if (statSync(join(ROOT, p)).isDirectory()) out.push(...tsFiles(p));
      else if (name.endsWith('.ts')) out.push(p);
    }
    return out;
  }
  const code = (p: string): string[] =>
    readFileSync(join(ROOT, p), 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
  /** 줄에서 HTML 자리(html:·innerHTML·insertAdjacentHTML·outerHTML) 뒤의 `${…}` 식들(중괄호 짝으로) */
  function exprs(line: string): string[] {
    const at = line.search(/html: |innerHTML|insertAdjacentHTML|outerHTML/);
    const out: string[] = [];
    for (let i = line.indexOf('${', at); i >= 0; i = line.indexOf('${', i + 2)) {
      let depth = 1;
      let j = i + 2;
      for (; j < line.length && depth; j++) depth += line[j] === '{' ? 1 : line[j] === '}' ? -1 : 0;
      out.push(line.slice(i + 2, j - 1));
      i = j - 2;
    }
    return out;
  }
  /**
   * 248차 표 H1~H9(.runtime/r248/progress.md): 아이콘(icons.ts 상수 SVG)·앱 원문 글자. label·text는 tbtn·재생 막대 mk·깎기 띠 btn의 글 —
   * 부르는 쪽이 모두 글자 그대로의 앱 원문이다(app.ts tbtn 22곳·panel.ts mk 6곳·sim.ts btn 「끝까지」). 파일·문서 글을 넣으려면 textContent·h()의 자식 글로
   */
  const SAFE = [/^icon\([^`]*\)$/, /^(label|text)$/, /^[\w.]+ \? '[^']*' : '[^']*'$/, /^text \? `<span>\$\{text\}<\/span>` : ''$/];
  const SINKS: Record<string, number> = {
    'src/app/aim.ts': 1,
    // 유입 ④-1: 시작 화면 「주소로 열기」 단추(아이콘 + 앱 원문 — 파일 열기·예제 열기와 같은 꼴) 18 → 19
    // 646차: 시작 화면의 단추 셋을 한 자리에서 만든다 19 → 17
    'src/app/app.ts': 17,
    // 575차: 견주기 탭의 이전·다음 차이 단추(고정 아이콘)
    'src/app/compare-ui.ts': 1,
    // 615차: 줄 고치기 단추(고정 그림 — PENCIL)와 그 밑의 단추 넷(고정 그림 — ICON). 616차: 이 줄부터 다시 시작(고정 그림 — RESUME) 1 → 2
    // 646차: 가공 프로그램 짓기 단추(고정 그림 — DRAFT) 3 → 4
    'src/app/doc-late.ts': 4,
    'src/app/dom.ts': 2,
    'src/app/edit-ui.ts': 1,
    'src/app/measure-lock.ts': 1,
    'src/app/measure-track.ts': 1,
    'src/app/notices.ts': 1,
    'src/app/panel-info.ts': 1,
    // 627차: 재생 막대 짓기와 찾기 막대를 옮김 6 → 2
    'src/app/panel.ts': 2,
    'src/app/panel-late.ts': 4,
    'src/app/sim.ts': 1,
  };

  it('HTML로 넣는 자리 36줄(13파일)과 그 값은 아이콘·앱 원문뿐 — DOMParser 0', () => {
    const seen: Record<string, number> = {};
    const bad: string[] = [];
    for (const p of tsFiles('src'))
      for (const l of code(p)) {
        if (/DOMParser/.test(l)) bad.push(`${p}: DOMParser`);
        if (!/html: |innerHTML|insertAdjacentHTML|outerHTML/.test(l)) continue;
        seen[p] = (seen[p] ?? 0) + 1;
        for (const e of exprs(l)) if (!SAFE.some((re) => re.test(e))) bad.push(`${p}: \${${e}}`);
      }
    expect([seen, bad]).toEqual([SINKS, []]);
  });

  it('(다) 복사·표 꼴 복사는 링크 복사 한 줄과 표 CSV 한 줄뿐 — 더 생기면 칸 머리(=·+·-·@·탭·CR)를 수식으로 풀리지 않게 하고 이 줄을 고친다', () => {
    const hits = tsFiles('src').flatMap((p) => code(p).filter((l) => /navigator\.clipboard|execCommand\(\s*'copy'|text\/csv|text\/tab-separated/.test(l)).map((l) => `${p}: ${l.trim()}`));
    // 유입 ④-1: 정보 탭 「링크 복사」(app.ts copyLink) — 복사 값은 openUrlLink(이 쪽 주소, 받은 파일 주소)로 늘 「http(s)://」로 시작하는 주소 한 줄(표 꼴·칸 머리 =·+·-·@ 없음)
    // 574차: 표 CSV 저장(export-data.ts) — 글 칸은 모두 큰따옴표로 싸고 수식 글머리 앞에 작은따옴표(칸마다 — tests/app/export-data574.test.ts)
    // 581차: 견준 결과 CSV도 같은 저장 줄(saveCsv)로 — 부르는 곳은 tableCsv·setCsv·loadCsv(607차 — 깎는 양, 614차 — 닿은 줄, 619차 — 절삭 조건 · 이동 범위, 620차 — 옮길 때 달라지는 줄, 626차 — 구멍마다의 공정, 634차 — 동력과 토크, 635차 — 빈 이동 줄이기, 636차 — 첫 제품의 측정표, 637차 — 이론 거칠기, 638차 — 기계에 걸 차례, 640차 — 공구 바꿔 보기) 셋뿐이고, 글 칸은 모두 같은 text()로 싼다(같은 시험 파일)
    expect(hits).toEqual(['src/app/app.ts: .then(() => navigator.clipboard.writeText(link))', expect.stringMatching(/^src\/app\/export-data\.ts: .*new Blob\(\[make\(/)]);
    // 586차: 고친 짝의 줄(mended — 파일 이름 둘)도 setCsv 안에서 text()로 싼다(fix-csv586 시험이 수식 글머리 이름으로 본다)
    // 587차: 옮긴 가공의 줄(moved — 파일 이름 둘과 내용)도 setCsv 안에서 text()로 싼다(app/moved587 시험이 수식 글머리 이름으로 본다)
    // 588차: 짝마다의 표(PairsCsv — 짝 이름·차이 글·파일 이름)도 담을 때 text()로 싼다(app/set-sheet588 시험이 수식 글머리 이름으로 본다)
    expect(code('src/app/export-data.ts').filter((l) => /=> saveCsv\(/.test(l)).map((l) => /=> ([\w.]+)\(\w+(?:, \w+)?(?:, (?:lang|mended|moved))*\)\);/.exec(l)?.[1])).toEqual(['table.done', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'loadCsv', 'tableCsv', 'setCsv']);
  });
});
