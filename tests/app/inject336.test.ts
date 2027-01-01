// @vitest-environment jsdom
/**
 * 336차 (A) 파일 글이 마크업·코드·객체 꼴로 해석되는 길 감사(방어 보안 — 우리 앱이 사용자가 연 파일의 글을 화면에 넣을 때). 감사 표는 .runtime/r336/inject-table.md와 같은 번호.
 * (나) 실제 앱(jsdom)에서 넣어 봄 — 위험 글은 이 시험 파일 안 글로만(실제 브라우저·망에서 돌리지 않는다):
 * - ① 파일 이름 여섯(태그 꼴 둘·javascript: 주소 꼴·__proto__·constructor·정규식 꼴)으로 열기 → 시작 화면 오류 칸·문서 제목·제목 막대·최근 문서(이름·지우기 단추)·알림 상자에
 *   글로만 보이고(태그 요소·on* 속성·javascript: 링크 0, alert 0), Object.prototype에 새 열쇠 0.
 * - ② 프로그램 이름·주석·공구 이름·LBL·이름 변수에 같은 글을 넣은 G-code·Heidenhain·Siemens 조각 → 코드·공구·가공·변수·정보 탭과 찾기 칸(정규식 꼴 글 — 한도 안 시간).
 * - ③ 판재 파일(XML 개체 참조 이름·PGI direction·KDT Quadrant·MPR 매크로·인자·머리 이름)에 Object.prototype 이름 → 글 그대로·면 여섯 가운데 하나·구조 복제(워커 → 화면) 됨.
 * (가) 정적 표: src HTML 자리(33줄 — 넣는 값은 고정 아이콘·부르는 쪽 원문·원문 고르기뿐; 값 출처는 file-text248 「소스 글」도 고정), 링크 href 자리 6, 정규식 생성 6(파일 글 0),
 *   코드로 도는 글 0, 글 열쇠 표(Record<string, …>) 28의 열쇠 출처 — 파일 글 그대로 찾는 표 넷은 프로토타입 없이(336차 고침).
 * 뷰어 코어(WebGL)는 가짜, 해석 워커는 받은 요청을 진짜 해석(parseForView)으로 바로 답하는 가짜. 기다림은 마감 시간 안 조건으로(ci-guard 13번).
 */
import { File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serialize } from 'node:v8';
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

import { APP_TITLE, NcViewerApp } from '../../src/app/app';
import { parseForView } from '../../src/app/payload';
import type { NcOpenOptions } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { parseMpr, type MprPart } from '../../src/mpr';
import { parseKdtXml, parsePgi } from '../../src/wangs';
import { parseXml } from '../../src/xml';
import { memoryBackend } from './recent-memory';
import { useSimTimers } from './sim-timers';

// 262차(CI): 앱을 만든 시험 파일의 장면 올리기 시계를 시험 끝에 비운다(sim-timers.ts — 이 파일은 깎기를 켜지 않지만 같은 꼴로)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
/** 처음 Object.prototype 열쇠(오염 셈의 기준) */
const PROTO = Object.getOwnPropertyNames(Object.prototype).sort().join(' ');

// ───────────────────────── 넣어 볼 글(지시문의 꼴 그대로 — 이 파일 안 글로만) ─────────────────────────
const IMG = '<img src=x onerror=alert(1)>';
const B = '<b>굵게</b>';
const JS = 'javascript:alert(1)';
const RE = '(a+)+$';
/** ① 파일 이름(확장자 .nc — 확장자 없는 이름은 내용 판별 밖이라 「NC 프로그램으로 보이지 않습니다」로 막힌다) */
const NAMES: readonly (readonly [label: string, name: string])[] = [
  ['㉠ img onerror', `${IMG}.nc`],
  ['㉡ b 태그', `${B}.nc`],
  ['㉢ javascript: 주소', `${JS}.nc`],
  ['㉣ __proto__', '__proto__.nc'],
  ['㉤ constructor', 'constructor.nc'],
  ['㉥ 정규식 (a+)+$', `${RE}.nc`],
];
const PROG = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X20 Y10\nM30\n';
/** 그릴 것이 없는 프로그램 — 「이름: 그릴 공구 경로를 찾지 못했습니다 …」(시작 화면 오류 칸·알림 상자) */
const EMPTY = 'G21 G90\nM30\n';
/** 정규식 꼴 글로 찾을 때 오래 걸리는 줄(되돌아가기 폭발 꼴 입력 — 찾기가 정규식이면 여기서 멈춘다) */
const SLOW = `${'a'.repeat(40)}!`;

// ② 프로그램 조각: 머리 주석 = 프로그램 이름, (T1 …) = 공구 1 이름, ; 주석, #<이름> 변수(해석기 Map)
const GCODE = `%
O0336 (${IMG})
(T1 ${B} D=6.)
#<__proto__> = 5
#<constructor> = 7
T1 M6
G21 G90 G17
G0 X0 Y0 Z5 ; ${JS}
G1 Z-1 F100 ; ${RE}
G1 X#<__proto__> Y#<constructor> ; ${SLOW}
G1 X0 Y0
M30
%
`;
// 이름만 있는 공구(TOOL CALL "이름"), 있는 표지·없는 표지를 부르는 CALL LBL(해석 경고에 파일 조각이 낌)
const HEID = `0 BEGIN PGM P336 MM
1 BLK FORM 0.1 Z X+0 Y+0 Z-20
2 BLK FORM 0.2 X+100 Y+100 Z+0
3 TOOL CALL "${IMG}" Z S3000 F500
4 L X+10 Y+10 Z+5 R0 FMAX ; ${B}
5 CALL LBL "__proto__"
6 TOOL CALL "constructor" Z S2000
7 L X+40 Y+40 FMAX ; ${JS}
8 CALL LBL "${RE}"
9 L X+60 Y+60 F300
10 M30
11 LBL "__proto__"
12 L X+20 Y+20 Z-2 F200
13 LBL 0
14 END PGM P336 MM
`;
// Siemens 이름 공구(T="이름" — 공구 번호 100000부터, 공구 표 이름 칸·보이기 단추 이름)
const SIEM = `%_N_T336_MPF
; ${IMG}
T="${IMG}"
M6
G90 G0 X0 Y0 Z5
G1 Z-1 F100
T="__proto__"
M6
G1 X10 ; ${JS}
T="constructor"
M6
G1 Y10 ; ${RE}
M30
`;

// ③ 판재 파일
const FACES: readonly string[] = ['top', 'bottom', 'left', 'right', 'front', 'back'];
/** Object.prototype의 이름(개체 참조·Quadrant 값으로 넣어 봄) */
const PROTO_NAMES = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString'];
const pgi = (dir: string): string => `<?xml version="1.0" encoding="utf-8"?>
<pgi>
 <panel length="600" width="400" thickness="18" name="p336" quantity="1">
  <outlines><outline x="0" y="400" bulge="0"/><outline x="600" y="400" bulge="0"/><outline x="600" y="0" bulge="0"/><outline x="0" y="0" bulge="0"/><outline x="0" y="400" bulge="0"/></outlines>
  <hole x="32" y="40" z="0" diameter="5" depth="13" direction="${dir}" enable="1" order="1"/>
  <mark x="100" y="100" z="0" direction="${dir}" enable="1" order="2"/>
 </panel>
</pgi>
`;
const OUTLINE = '<PanelOutline><Vertex><X1>0</X1><Y1>400</Y1></Vertex><Vertex><X1>600</X1><Y1>400</Y1></Vertex><Vertex><X1>600</X1><Y1>0</Y1></Vertex><Vertex><X1>0</X1><Y1>0</Y1></Vertex><Vertex><X1>0</X1><Y1>400</Y1></Vertex></PanelOutline>';
const kdt = (name: string, cads: string): string => `<?xml version="1.0" encoding="utf-8"?>
<KDTPanelFormat>
 <PANEL>
  <PanelLength>600</PanelLength><PanelWidth>400</PanelWidth><PanelThickness>18</PanelThickness>
  <PanelName>${name}</PanelName><PanelQuantity>1</PanelQuantity><Inch>0</Inch>
  ${OUTLINE}
 </PANEL>
 <CAD><TypeNo>1</TypeNo><TypeName>Vertical Hole</TypeName><X1>32</X1><Y1>40</Y1><Depth>13</Depth><Diameter>5</Diameter><Enable>1</Enable></CAD>
${cads}
</KDTPanelFormat>
`;
/** 옆 구멍(TypeNo 2 — Quadrant로 옆면, 모르면 원점 X1 = 0이라 왼쪽면) */
const sideHole = (q: string): string => `<CAD><TypeNo>2</TypeNo><TypeName>Horizontal Hole</TypeName><X1>0</X1><Y1>100</Y1><Z1>9</Z1><Depth>20</Depth><Diameter>8</Diameter><Quadrant>${q}</Quadrant><Enable>1</Enable></CAD>`;
// 540차: 이름이 표에 없으면 번호로 가르므로(103 = BohrHoriz) 매크로 constructor·__proto__는 표에 없는 번호(153·104)로 — 이름이 표의 물려받은 함수를 종류로 받지 않는지만 본다
const MPR = `[H
VERSION="4.0 Alpha"
INCH="0"
_BSX=600.000000
_BSY=400.000000
_BSZ=19.000000
__proto__="1"
constructor="2"

[001
L="600"
B="400"
D="19"

<100 \\WerkStck\\
LA="L"
BR="B"
DI="D"

<102 \\BohrVert\\
XA="100"
YA="100"
TI="12"
DU="8"
__proto__="3"
constructor="4"
MNM="${IMG}"

<153 \\constructor\\
XA="10"
YA="10"

<104 \\__proto__\\
XA="20"
YA="20"
!
`;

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
      const result = parseForView(msg.name!, new Uint8Array(msg.bytes!), msg.nc ?? {}, () => {}, []);
      this.onmessage?.({ data: { id: msg.id, type: 'done', result } });
    }, 0);
  }
  terminate(): void {}
}

// ───────────────────────── 관찰 ─────────────────────────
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
function makeApp(): NcViewerApp {
  document.body.innerHTML = '<div id="app"></div>';
  return new NcViewerApp(document.getElementById('app')!, { recent: new RecentStore(memoryBackend()) });
}
const startError = (): string => {
  const el = document.querySelector<HTMLElement>('.start-error');
  return el && !el.hidden ? (el.textContent ?? '') : '';
};
/** 마크업으로 풀린 흔적: 앱이 만들지 않는 꼴(img 등)·파일 글 b 요소, on* 속성, http·https·blob·쪽 안 밖 링크·주소 속성, 파일 글이 든 style */
function injected(): string[] {
  const out: string[] = [];
  for (const el of document.querySelectorAll('img, iframe, script, object, embed, svg image')) out.push(el.tagName.toLowerCase());
  for (const el of document.querySelectorAll('b')) if (el.textContent === '굵게') out.push('b(파일 글)');
  for (const el of document.querySelectorAll('*')) {
    for (const a of el.attributes) {
      if (/^on/i.test(a.name)) out.push(`${el.tagName.toLowerCase()}[${a.name}]`);
      if (/^(href|src|action|formaction|xlink:href|data)$/i.test(a.name) && /^\s*(javascript|data|vbscript):/i.test(a.value)) out.push(`${el.tagName.toLowerCase()}[${a.name}=${a.value}]`);
    }
    const style = el.getAttribute('style');
    if (style && /javascript:|url\(|expression\(|alert/i.test(style)) out.push(`${el.tagName.toLowerCase()}[style]`);
  }
  return out;
}
const protoNow = (): string => Object.getOwnPropertyNames(Object.prototype).sort().join(' ');
/** 새 빈 객체가 물려받은 polluted(오염이면 값이 있음) */
const polluted = (): unknown => (({}) as { polluted?: unknown }).polluted;
const alerts = (): number => vi.mocked(window.alert).mock.calls.length;

const TABS = ['code', 'tools', 'ops', 'vars', 'info'] as const;
/** 파일을 고른 것처럼 열고 그 문서의 탭을 차례로 눌러 그린 글을 모은다(몸통은 탭을 바꾸면 비워진다) */
async function openTour(app: NcViewerApp, name: string, text: string): Promise<{ ok: boolean; seen: string }> {
  const ok = await app.openFile(file(name, text));
  let seen = document.body.textContent ?? '';
  for (const k of TABS) {
    const b = document.querySelector<HTMLButtonElement>(`.panel-tab[data-tab="${k}"]`);
    if (!b) continue;
    b.click();
    const body = document.getElementById('panel-body')!;
    expect(await until(() => body.dataset.tab === k && body.childElementCount > 0 && !(body.textContent ?? '').includes('불러오는 중…'))).toBe(true);
    seen += `\n${document.body.textContent ?? ''}`;
  }
  return { ok, seen };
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
  vi.stubGlobal('File', NodeFile);
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  uncaught.length = 0;
  localStorage.clear();
  history.replaceState(null, '', '/opencad-nc/');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('336차 (나) 실제 앱: 파일 글이 마크업·코드·객체 꼴로 풀리지 않는다', () => {
  it('① 파일 이름 여섯 — 시작 화면 오류 칸·문서 제목·제목 막대·최근 문서(이름·지우기 단추)·알림 상자에 글 그대로(어긴 것 전체를 이름과 함께)', async () => {
    const bad: string[] = [];
    for (const [label, name] of NAMES) {
      const app = makeApp();
      if (await app.openFile(file(name, EMPTY))) bad.push(`${label}: 그릴 것 없는 프로그램이 열림`);
      if (!startError().startsWith(`${name}: `)) bad.push(`${label} 시작 화면 오류 칸: 「${startError().slice(0, 60)}」(「이름: 까닭」 글이어야)`);
      if (!(await app.openFile(file(name, PROG)))) {
        bad.push(`${label}: 열리지 않음`);
        continue;
      }
      if (document.title !== `${name} - ${APP_TITLE}`) bad.push(`${label} 문서 제목: 「${document.title}」`);
      const doc = document.querySelector('.docname');
      if (doc?.textContent !== name) bad.push(`${label} 제목 막대: 「${doc?.textContent ?? ''}」(이름 그대로여야)`);
      const row = (): Element | undefined => [...document.querySelectorAll('.recent-list .recent-item')].find((li) => li.querySelector('.recent-name')?.textContent === name);
      if (!(await until(() => !!row()))) bad.push(`${label} 최근 문서: 이름 그대로인 줄 없음`);
      else {
        const del = row()!.querySelector('.recent-del');
        for (const a of ['title', 'aria-label']) if (del?.getAttribute(a) !== `최근 문서에서 ${name} 지우기`) bad.push(`${label} 최근 문서 지우기 ${a}: 「${del?.getAttribute(a)}」`);
      }
      // 알림 상자(문서가 있을 때 그릴 것 없는 프로그램)
      await app.openFile(file(name, EMPTY));
      if (![...document.querySelectorAll('.toasts > .toast')].some((t) => (t.textContent ?? '').includes(name))) bad.push(`${label} 알림 상자: 이름 글 없음`);
      bad.push(...injected().map((x) => `${label}: 마크업으로 풀림 ${x}`));
    }
    expect([bad, alerts(), uncaught, protoNow(), polluted()], `파일 이름 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([[], 0, [], PROTO, undefined]);
  });

  it('② 프로그램 이름·주석·공구 이름·LBL·이름 변수 — 탭(코드·공구·가공·변수·정보)에 글 그대로, 찾기 칸은 정규식 꼴 글도 한도 안 시간(어긴 것 전체)', async () => {
    const bad: string[] = [];
    const cases: readonly (readonly [string, string, string, readonly string[]])[] = [
      ['Fanuc G-code', 'g336.nc', GCODE, [IMG, B, JS, RE]],
      ['Heidenhain 대화식', 'h336.h', HEID, [IMG, B, JS, RE, 'constructor', '__proto__']],
      ['Siemens', 's336.mpf', SIEM, [IMG, JS, RE, 'constructor', '__proto__']],
    ];
    for (const [label, name, text, shown] of cases) {
      const app = makeApp();
      const r = await openTour(app, name, text);
      if (!r.ok) bad.push(`${label}: 열리지 않음(「${startError().slice(0, 80)}」)`);
      for (const s of shown) if (!r.seen.includes(s)) bad.push(`${label}: 「${s}」가 글로 보이지 않음`);
      bad.push(...injected().map((x) => `${label}: 마크업으로 풀림 ${x}`));
    }
    // 찾기 칸(코드 탭): 위험 글·정규식 꼴 글로 찾기 — 앱 찾기는 글 견줌(정규식 아님)이라 되돌아가기 폭발 꼴 줄에서도 바로 끝난다
    const app = makeApp();
    if (!(await app.openFile(file('find336.nc', GCODE)))) bad.push('찾기: 열리지 않음');
    const api = window.opencadApp!;
    api.togglePanel(true);
    api.setPanelTab('code');
    if (!(await until(() => !!document.querySelector('.code-search input')))) bad.push('찾기 칸 없음');
    else
      for (const q of [IMG, B, JS, RE, '__proto__', 'constructor', `^(${RE})`]) {
        const input = document.querySelector<HTMLInputElement>('.code-search input')!;
        input.value = q;
        const t0 = performance.now();
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        const ms = performance.now() - t0;
        if (ms > 1000) bad.push(`찾기 「${q}」: ${Math.round(ms)} ms(1초 한도)`);
        if (input.value !== q) bad.push(`찾기 칸 글이 바뀜 「${input.value}」`);
      }
    bad.push(...injected().map((x) => `찾기: 마크업으로 풀림 ${x}`));
    expect([bad, alerts(), uncaught, protoNow(), polluted()], `프로그램 글 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([[], 0, [], PROTO, undefined]);
  });

  it('③ 판재 파일의 Object.prototype 이름 — XML 개체 참조는 글 그대로, PGI direction·KDT Quadrant는 모르는 값(면 여섯 가운데 하나·구조 복제 됨), MPR 매크로·인자·머리 이름은 오염 0(어긴 것 전체)', () => {
    const bad: string[] = [];
    /** 해석이 던지지 않고, 작업 면이 여섯 가운데 하나이고, 워커가 화면으로 넘길 수 있는지(구조 복제 — 함수가 들면 DataCloneError) */
    const partOf = (where: string, run: () => MprPart): MprPart | null => {
      let part: MprPart | null = null;
      try {
        part = run();
      } catch (e) {
        bad.push(`${where}: 해석이 던짐 — ${(e as Error).message}`);
      }
      for (const op of part?.operations ?? []) if (op.face !== undefined && !FACES.includes(op.face)) bad.push(`${where}: 작업 「${op.label}」 면이 ${typeof op.face}(「${String(op.face).slice(0, 30)}」)`);
      try {
        if (part) serialize(part);
      } catch (e) {
        bad.push(`${where}: 구조 복제 실패(워커 → 화면 넘기기) — ${(e as Error).message.slice(0, 60)}`);
      }
      return part;
    };
    // XML 이름 개체 참조: 아는 다섯(lt gt amp quot apos) 밖은 글 그대로
    for (const n of PROTO_NAMES) {
      const got = parseXml(`<r>a&${n};b&lt;</r>`).root.text;
      if (got !== `a&${n};b<`) bad.push(`XML 개체 &${n}; → 「${got.slice(0, 50)}」(글 그대로여야)`);
    }
    const named = partOf('KDT 판 이름', () => parseKdtXml(kdt('a&amp;b&constructor;&toString;', '')));
    if (named && named.name !== 'a&b&constructor;&toString;') bad.push(`KDT 판 이름: 「${named.name.slice(0, 60)}」(a&b&constructor;&toString; 그대로여야)`);
    // PGI direction(소문자로 찾음): 모르는 방향 — 구멍은 해석 실패로 목록에, 모르는 요소는 면 없는 점
    for (const dir of ['constructor', '__proto__']) {
      const p = partOf(`PGI direction="${dir}"`, () => parsePgi(pgi(dir)));
      if (p && !p.warnings.some((w) => w.includes(`direction="${dir}"`))) bad.push(`PGI direction="${dir}": 「방향을 몰라」 경고 없음`);
    }
    // KDT Quadrant(그대로 찾음): 모르는 값 — 원점 위치(X1 = 0)로 왼쪽면, 경고 한 줄
    for (const q of ['constructor', 'toString', 'valueOf', '__proto__']) {
      const p = partOf(`KDT Quadrant ${q}`, () => parseKdtXml(kdt('k336', sideHole(q))));
      if (p && !p.warnings.some((w) => w.includes(`Quadrant 값('${q}')`))) bad.push(`KDT Quadrant ${q}: 「Quadrant 값을 몰라」 경고 없음`);
      if (p && !p.operations.some((o) => o.face === 'left')) bad.push(`KDT Quadrant ${q}: 왼쪽면 구멍 없음`);
    }
    // MPR: 매크로 이름 constructor·__proto__는 모르는 매크로, 인자·머리 이름은 오염 0, MNM 글 그대로
    const m = partOf('MPR', () => parseMpr(MPR));
    if (m) {
      for (const n of ['constructor', '__proto__']) {
        const op = m.operations.find((o) => o.macro === n);
        if (op?.kind !== 'other') bad.push(`MPR 매크로 ${n}: 종류 ${op?.kind}(모르는 매크로 other여야)`);
      }
      const drill = m.operations.find((o) => o.macro === 'BohrVert');
      if (drill?.label !== IMG) bad.push(`MPR MNM: 「${drill?.label}」(글 그대로여야)`);
      if (Object.getPrototypeOf(m.header) !== Object.prototype || (drill && Object.getPrototypeOf(drill.params) !== Object.prototype)) bad.push('MPR 머리·인자 표의 프로토타입이 바뀜');
    }
    expect([bad, protoNow(), polluted()], `판재 파일 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([[], PROTO, undefined]);
  });
});

// ───────────────────────── (가) 주입 표 — 정적 셈 ─────────────────────────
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
  read(p)
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
/** ① HTML 자리(html: 옵션·innerHTML·insertAdjacentHTML·outerHTML)와 그 뒤 `${…}` 식(중괄호 짝으로) */
const SINK = /html: |innerHTML|insertAdjacentHTML|outerHTML/;
function exprs(line: string): string[] {
  const at = line.search(SINK);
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
const SINKS: Record<string, number> = {
  'src/app/aim.ts': 1,
  // 유입 ④-1: 시작 화면 「주소로 열기」 단추(고정 아이콘 link + 앱 원문) 18 → 19
  // 646차: 시작 화면의 단추 셋을 한 자리에서 만든다 19 → 17
  'src/app/app.ts': 17,
  // 575차: 견주기 탭의 이전·다음 차이 단추(고정 아이콘 — icon(ic), 부르는 곳 둘이 글자 그대로)
  'src/app/compare-ui.ts': 1,
  // 615차: 줄 고치기의 단추 다섯(고정 그림 — PENCIL · ICON). 616차: 이 줄부터 다시 시작(고정 그림 — RESUME) 1 → 2
  // 646차: 가공 프로그램 짓기 단추(고정 그림 — DRAFT) 3 → 4
  'src/app/doc-late.ts': 4,
  'src/app/dom.ts': 2,
  'src/app/edit-ui.ts': 1,
  'src/app/measure-lock.ts': 1,
  'src/app/measure-track.ts': 1,
  'src/app/notices.ts': 1,
  'src/app/panel-info.ts': 1,
  'src/app/panel-late.ts': 4,
  'src/app/panel.ts': 2,
  'src/app/sim.ts': 1,
};
/** 넣는 값의 출처(번역 사전 값은 HTML 자리에 들지 않는다 — 번역층은 넣은 뒤 글 마디를 옮김). 파일 글은 0 */
const KINDS: readonly (readonly [kind: string, re: RegExp, n: number])[] = [
  ['고정 아이콘(icons.ts 상수 SVG)', /^icon\([^`]*\)$/, 16],
  ['부르는 쪽 원문(tbtn·재생 막대 mk·깎기 띠 btn — 글자 그대로 넘김)', /^(?:label|text|text \? `<span>\$\{text\}<\/span>` : '')$/, 4],
  ['원문 고르기(삼항 — 글자 둘)', /^[\w.]+ \? '[^']*' : '[^']*'$/, 3],
];
/** ② 링크 href 자리(src/app) — 앱 상수(https)·쪽 안 #·임시 주소(blob:)·언어 주소(앱 링크의 원래 href)·canonical(사이트 자료) */
const HREF = /\bhref: (?!string\b)|\.href = |setAttribute\(\s*'href'/;
const HREFS: readonly (readonly [string, string])[] = [
  ['src/app/app.ts', 'href: TOOLS_URL'],
  ['src/app/app.ts', 'href: REPO_URL'],
  ['src/app/app.ts', "href: '#'"],
  ['src/app/app.ts', 'a.href = URL.createObjectURL('],
  // 유입 ④-2: 공유용 HTML 내려받기의 임시 주소(blob: — 그림 저장과 같은 꼴)
  ['src/app/share-file.ts', 'a.href = URL.createObjectURL('],
  // 574차: 표 CSV·STL 내려받기의 임시 주소(blob: — 같은 꼴)
  ['src/app/export-data.ts', 'a.href = URL.createObjectURL('],
  // 589차: 여러 짝을 담은 종이의 첫 쪽에서 그 짝의 쪽으로 — 번호로만 지은 쪽 안 조각(파일 글 0)
  ['src/app/set-sheet.ts', 'href: `#${pageId(i)}`'],
  ['src/app/i18n.ts', "setAttribute('href',rendered)"],
  ['src/app/i18n.ts', "setAttribute('href',data.url)"],
  // G코드 사전 쪽 찾기(정적 쪽): 같은 쪽을 가리키는 쪽 안 링크를 그 링크의 #조각만으로 — 값은 빌드가 쓴 그 쪽 링크의 해시(파일 글 아님)
  ['src/dictionary/search.ts', 'a.setAttribute(\'href\', u.hash)'],
];
/** ④ 정규식 생성 — 넣는 값은 수·숫자 글·고정 글자뿐(파일 글 0). 찾기 칸 글은 정규식이 아니라 글 견줌(toUpperCase·includes) */
const REGEXES: Record<string, readonly string[]> = {
  // 610차: panel.ts에서 옮김
  'src/app/doc-late.ts': ['N0*${nm[1]}'],
  // 653차: 구멍에 붙은 글의 낱말표를 짓는 도우미(넣는 글은 이 파일의 상수뿐 — 도면의 글은 대어 볼 뿐 넣지 않는다)
  'src/callout.ts': ["new RegExp(s, 'y')"],
  // 585차: 차례로 이은 글의 끝줄 표지(model.ts의 상수)
  'src/chain.ts': ['${JOB_CHAIN_MARK}'],
  // 566차: LinuxCNC 선반 판별의 낱말 글자(고정 — P Z I J K X Y F U W Q)
  'src/gcode.ts': ['END${m}', '${L}'],
  // 572차: PLANE 블록의 값 이름(고정 — SPA·EULPR·BX·P1X …)
  'src/heidenhain.ts': ['P0?${k}', '|\\\\s)${k}', '^${letter}'],
  // 576차: 공구 주석의 낱말 표를 모으는 도우미(넣는 글은 이 파일의 상수뿐 — 주석 글은 넣지 않는다)
  'src/model.ts': ["new RegExp(s, 'i')"],
};
/** ④ 글을 코드로 돌리는 꼴·마크업 해석기 — 0 */
const EXEC = /new Function\(|\beval\(|set(?:Timeout|Interval)\(\s*['"`]|srcdoc|document\.write|createContextualFragment|DOMParser/;
/** ③ 글 열쇠 표(이름: Record<string, …> = …) */
const TABLE = /\b(?:const|let|readonly) (\w+): (?:Partial<)?Record<string,.*?> = (?:\{|Object\b)/;
/** 336차 고침: 파일 글 그대로(또는 소문자로) 찾는 표 — 프로토타입 없이(Object.create(null)) */
const NULL_PROTO = ['src/mpr.ts MACRO_KIND', 'src/wangs.ts PGI_FACES', 'src/wangs.ts QUADRANT_FACES', 'src/xml.ts NAMED'];
/** 나머지 표와 열쇠 출처(둠 — 까닭) */
const TABLES: Record<string, string> = {
  'src/app/buy-doc.ts UNIT': '642차 붙여 넣은 표의 단위(NUMBER가 받아들인 낱말만 — 없는 것은 문서의 단위로)',
  'src/app/app.ts tools': '앱 단추 이름',
  'src/app/doc.ts KIND_LABEL': '앱 이동 종류',
  'src/app/doc.ts MPR_KIND': '앱 작업 종류',
  // 577차: 작업 시트의 면 이름 — 해석기가 정한 여섯 면 이름(FACES)뿐, 파일 글이 아님
  'src/app/sheet.ts FACE': '앱 면 이름',
  'src/app/i18n.ts loaders': '언어 코드(지원 언어·언어 고르기 — 파일 글 아님)',
  'src/app/keys.ts LOCK_KEYS': '키 이름(KeyboardEvent.key)',
  'src/app/notices.ts DIALECT_NOTICE': '해석기 방언 이름(앱 열거)',
  'src/app/notices.ts LATHE_SYSTEM_NOTICE': '선반 좌표 꼴(앱 열거)',
  'src/app/settings.ts out': '숫자 열쇠(/^\\d{1,6}$/)·저장소 칸 합치기(파일 글 아님) 둘',
  'src/emitter.ts AXIS_INDEX': '앱 옵션(x·y·z)',
  'src/expr.ts FANUC_ROUND': '파일 글(함수 이름)을 대문자로 찾음 — Object.prototype 이름(소문자·낙타 꼴)에 걸리지 않음',
  'src/expr.ts FUNCS': '같음(대문자)',
  // 620차: 옮기기 점검의 표 — 열쇠는 낱말의 수를 String(수)로 바꾼 것과 표가 정한 글자 하나뿐이라 파일 글이 들지 않음
  'src/port-lathe.ts T': 'G 번호를 글로(String(Number), 622차) — 파일 글 아님',
  'src/port-lathe.ts FORMS': '표의 뜻(앱이 정함, 622차)',
  'src/port-lathe.ts LINUX': '같음',
  'src/port.ts G': '수를 글로(String(Number)) — 파일 글 아님',
  'src/port.ts M': '같음',
  'src/port.ts PROOFS': '표의 칸의 첫 글자(앱이 정함)',
  'src/app/port-ui.ts BY': '표의 코드 이름(앱이 정함)',
  'src/mpr.ts header': '파일 글 열쇠로 채움 — 한 단·글 값(__proto__는 글 값을 버림 — 오염 0), 읽는 쪽은 고정 이름',
  'src/scene.ts lids': '앞붙임 열쇠(mpr-op-번호)',
  'src/siemens.ts code': '알려진 CYCLE8x 이름일 때만 찾음',
  'src/wangs.ts KNOWN_TOOLS': '파일 글(공구 이름)을 대문자로 찾음',
  'src/wangs.ts header': '파일 글 열쇠로 채움(in 판정이 Object.prototype 이름을 건너뜀 — 읽는 쪽은 고정 이름) — 한 단·글 값, 오염 0',
  'src/wangs.ts params': '같음',
  'src/xml.ts attrs': '같음(속성 이름)',
};

describe('336차 (가) 주입 표 — 정적 셈(새 자리가 생기면 출처를 다시 보고 표에)', () => {
  it('HTML 자리 36줄(13파일)의 넣는 값은 고정 아이콘·부르는 쪽 원문·원문 고르기뿐, href 10자리, 정규식 생성 8(파일 글 0), 글을 코드로 돌리는 꼴 0, 글 열쇠 표 28 — 파일 글 그대로 찾는 넷은 프로토타입 없이(어긴 것 전체)', () => {
    const bad: string[] = [];
    const sinks: Record<string, number> = {};
    const kinds = KINDS.map(() => 0);
    const hrefs: string[] = [];
    const regexes: Record<string, number> = {};
    const tables: string[] = [];
    for (const p of tsFiles('src'))
      for (const l of code(p)) {
        if (EXEC.test(l)) bad.push(`${p}: 글을 코드·마크업으로 — 「${l.trim().slice(0, 80)}」`);
        if (SINK.test(l)) {
          sinks[p] = (sinks[p] ?? 0) + 1;
          for (const e of exprs(l)) {
            const k = KINDS.findIndex(([, re]) => re.test(e));
            if (k < 0) bad.push(`${p}: HTML 자리에 표 밖 값 \${${e}} — 파일·문서 글이면 textContent·h()의 글 자식으로`);
            else kinds[k]!++;
          }
        }
        if (HREF.test(l)) {
          const hit = HREFS.find(([f, s]) => f === p && l.includes(s));
          if (hit) hrefs.push(`${p} ${hit[1]}`);
          else bad.push(`${p}: 표 밖 href 자리 「${l.trim().slice(0, 80)}」 — 파일 글이면 같은 앱 주소·blob:만`);
        }
        if (l.includes('new RegExp(')) {
          regexes[p] = (regexes[p] ?? 0) + 1;
          if (!(REGEXES[p] ?? []).some((s) => l.includes(s))) bad.push(`${p}: 표 밖 정규식 생성 「${l.trim().slice(0, 80)}」 — 파일 글이면 특수 글자 이스케이프·시간 한도`);
        }
        const t = TABLE.exec(l);
        if (t) {
          const key = `${p} ${t[1]}`;
          tables.push(key);
          if (NULL_PROTO.includes(key) !== l.includes('Object.create(null)')) bad.push(`${key}: ${NULL_PROTO.includes(key) ? '프로토타입 없이 만들지 않음(Object.create(null))' : '표에 없는 프로토타입 없는 표'}`);
          if (!NULL_PROTO.includes(key) && !TABLES[key]) bad.push(`${key}: 표에 없는 글 열쇠 표 — 열쇠가 파일 글이면 Map·Object.create(null)로`);
        }
      }
    if (JSON.stringify(sinks) !== JSON.stringify(SINKS)) bad.push(`HTML 자리 ${JSON.stringify(sinks)}(표 ${JSON.stringify(SINKS)})`);
    KINDS.forEach(([kind, , n], i) => {
      if (kinds[i] !== n) bad.push(`HTML 자리 값 「${kind}」 ${kinds[i]}(표 ${n})`);
    });
    if (hrefs.length !== HREFS.length) bad.push(`href 자리 ${hrefs.length}(표 ${HREFS.length}): ${hrefs.join(' · ')}`);
    const wantRe = Object.fromEntries(Object.entries(REGEXES).map(([f, s]) => [f, s.length]));
    if (JSON.stringify(Object.fromEntries(Object.entries(regexes).sort())) !== JSON.stringify(wantRe)) bad.push(`정규식 생성 ${JSON.stringify(regexes)}(표 ${JSON.stringify(wantRe)})`);
    const want = [...NULL_PROTO, ...Object.keys(TABLES), 'src/app/settings.ts out'].sort();
    if (tables.sort().join('\n') !== want.join('\n')) bad.push(`글 열쇠 표 ${tables.length}(표 ${want.length}): 더함 [${tables.filter((t) => !want.includes(t)).join(' · ')}] 빠짐 [${want.filter((t) => !tables.includes(t)).join(' · ')}]`);
    expect(bad, `주입 표 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });
});
