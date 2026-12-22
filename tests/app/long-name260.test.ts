// @vitest-environment jsdom
/**
 * 260차: 파일에서 온 아주 긴 이름·글(띄어쓰기 없는 경로 꼴 이름·한중일 300자 주석·결합 문자·여러 파일 작업의 파일 이름·판재 변수 이름)이
 * 320 px 폭에서 화면을 깨지 않는지(WCAG 1.4.10 리플로·1.3.1). jsdom은 배치를 재지 않아 판정은 CSS 글과 DOM 꼴로 한다 — 감사 표는 .runtime/r260/progress.md와 같은 번호.
 * - (가) 파일 글 칸마다 말줄임(overflow hidden·nowrap/pre·ellipsis 셋 — overflow hidden이면 flex 자동 최소도 0) 또는 줄바꿈(overflow-wrap — flex·grid 항목은
 *   최소 폭 셈에 드는 anywhere, 아니면 break-word + min-width: 0; flex 항목은 flex: none·flex-shrink 0이 아님; nowrap·pre를 물려받지 않음).
 *   표 밖에 말줄임·줄 수 자름 규칙이 새로 생기면 실패(새 칸은 이 표에 판정과 함께 더한다).
 * - (나) 말줄임 칸은 그 칸에 title(전체 글 — 실제 앱에서 본다) 또는 표에 적은 다른 길.
 * - (다) 코드 목록 줄은 JS가 정한 줄 높이(vlist 위치 셈도 그 값 — 잰 높이를 쓰지 않음)이고 CSS는 줄을 바꾸거나 높이를 바꾸지 않는다.
 * - (라) 글 틀(「{0}: 까닭」·「읽지 않은 파일: {0}」·「{파일} · N번 줄」·「{파일} · 줄 N」)의 뒤 글은 이름과 같은 줄바꿈 칸에 있다.
 * 실제 앱(jsdom·가짜 뷰어)에 해석은 같은 스레드 parseForView(job.test 꼴 가짜 해석 손님 — 덮개를 볼 때만 문을 쥔다).
 */
import { File as NodeFile } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
  return { FakeViewer, gate: null as Promise<void> | null };
});

vi.mock('opencad-viewer3d', async (importOriginal) => {
  const core = await importOriginal<typeof import('opencad-viewer3d')>();
  function Viewer3d(host: HTMLElement): object {
    return new fake.FakeViewer(host);
  }
  return { ...core, Viewer3d };
});
// 해석 손님: 워커 대신 같은 스레드에서 parseForView(job.test 꼴). 문(gate)이 있으면 그동안 기다린다(덮개가 떠 있는 동안을 보려고)
vi.mock('../../src/app/client', async () => {
  const { parseForView } = await import('../../src/app/payload');
  class ParseWorkerClient {
    async open(name: string, data: ArrayBuffer, opts: unknown, _progress: unknown, extra: { name: string; bytes: ArrayBuffer }[] = []) {
      if (fake.gate) await fake.gate;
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
import { RecentStore } from '../../src/app/recent';
import { memoryBackend } from './recent-memory';

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

// ───────────────────────── 아주 긴 글(띄어쓰기 없음) ─────────────────────────
/** 결합 문자: e + U+0301(결합 예음 부호) 30번 — 날 글자로 쓰지 않고 글자 번호로 */
const COMB = String.fromCharCode(0x65, 0x301).repeat(30);
/** 경로 꼴 이름(파일 이름에는 / \ 를 넣지 않는다 — 열기가 마지막 조각만 이름으로 쓴다) — 200자 남짓 */
const PATH = `C_CNC_PROGRAMS_${'ENDMILL_D10_L75_ROUGHING_'.repeat(8)}O1234.NC`;
const CJK = `${'가공프로그램'.repeat(15)}${'加工程序'.repeat(15)}${'カコウ'.repeat(15)}.nc`;
const SUBN = `${'SUBPROGRAM_POCKET_FINISH_'.repeat(8)}O1001.nc`;
const HEIDN = `${'HEIDENHAIN_CYCLE_'.repeat(12)}P1.h`;
const BINN = `${'BINARY_DUMP_'.repeat(16)}.png`;
/** 한·중·일 300자 주석 */
const NOTE = `${'가'.repeat(100)}${'漢'.repeat(100)}${'カ'.repeat(100)}`;
const VAR = 'PANEL_LENGTH_FOR_LEFT_SIDE_BOARD_'.repeat(6);
/** 3천 자 남짓 코드 줄 */
const LONG_LINE = `G1 X10 (${NOTE.repeat(10)})`;
const NUL = String.fromCharCode(0).repeat(64);

// 머리 주석(O 번호 뒤 괄호)·공구 주석(T1 이름 — 결합 문자)·아주 긴 코드 줄
const PROG = `%
O1234 (${NOTE})
(T1 ${COMB} D=6.)
T1 M6
G21 G90 G17
G0 X0 Y0 Z5
G1 Z-1 F100
${LONG_LINE}
G1 Y10
M30
%
`;
// 여러 파일 작업(job.test 꼴): 주 프로그램이 O1001을 부르고, 부프로그램 4번 줄 G22에서 경고
const MAIN = `%
O1000 (MAIN)
G21 G17 G90 G54
T1 M6
S1000 M3
G0 X0 Y0 Z5
M98 P1001
M30
%
`;
const SUB = `%\nO1001 (SUB A)\nG1 Z-1 F100\nG22 X1 Y1\nX10\nG0 Z5\nM99\n%\n`;
/** G-code 작업에 든 Heidenhain 파일 — 잇지 않은 파일(job.ts) */
const HEID = `0 BEGIN PGM P1 MM\n1 L X+0 Y+0 Z+5 FMAX\n2 END PGM P1 MM\n`;
const OUTLINE =
  '<PanelOutline><Vertex><X1>0</X1><Y1>400</Y1></Vertex><Vertex><X1>600</X1><Y1>400</Y1></Vertex><Vertex><X1>600</X1><Y1>0</Y1></Vertex><Vertex><X1>0</X1><Y1>0</Y1></Vertex><Vertex><X1>0</X1><Y1>400</Y1></Vertex></PanelOutline>';
/** KDT XML: 긴 변수 이름(Key)과 한중일 설명(Comment) */
const KDT = `<?xml version="1.0" encoding="utf-8"?>
<KDTPanelFormat>
 <PANEL>
  <PanelLength>600</PanelLength><PanelWidth>400</PanelWidth><PanelThickness>18</PanelThickness>
  <PanelName>P260</PanelName><PanelQuantity>1</PanelQuantity><Inch>0</Inch>
  <Params><Param Comment="${NOTE}" Key="${VAR}" Value="600.00"/></Params>
  ${OUTLINE}
 </PANEL>
 <CAD><TypeNo>1</TypeNo><TypeName>Vertical Hole</TypeName><X1>32</X1><Y1>40</Y1><Depth>13</Depth><Diameter>5</Diameter><Enable>1</Enable></CAD>
</KDTPanelFormat>
`;

// ───────────────────────── 소스 글: CSS 규칙(259차 forced-colors259 rulesOf 꼴) ─────────────────────────
const SHEETS = { vlist: 'src/view/vlist.css', styles: 'src/app/styles.css', shortcuts: 'src/app/shortcuts.css' } as const;
type Sheet = keyof typeof SHEETS;
interface Rule {
  readonly sheet: Sheet;
  readonly media: string;
  /** 선택자 하나(목록은 나눔) */
  readonly sel: string;
  readonly d: readonly (readonly [string, string])[];
}
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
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
/** 주석을 빼고 @media 덩어리 안팎 규칙을 읽는다(선택자 목록은 하나씩) */
function rulesOf(sheet: Sheet): Rule[] {
  const css = read(SHEETS[sheet]).replace(/\/\*[\s\S]*?\*\/|@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  if (/@(?!media )[a-z-]+/.test(css)) throw new Error(`${sheet}: 모르는 @규칙`);
  const out: Rule[] = [];
  const add = (media: string, sels: string, body: string): void => {
    const d = body
      .split(';')
      .map((x) => x.trim())
      .filter((x) => x.includes(':'))
      .map((x): [string, string] => {
        const i = x.indexOf(':');
        return [x.slice(0, i).trim().toLowerCase(), x.slice(i + 1).trim().replace(/\s*!important$/, '')];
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
/** 맨 바깥(@media 밖) 규칙에서 그 선택자 하나의 선언(뒤 규칙이 이김) */
function own(sel: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of ALL) if (r.media === '' && r.sel === sel) for (const [k, v] of r.d) m.set(k, v);
  return m;
}

// ───────────────────────── 감사 표: 파일 글 칸(progress.md 표 번호) ─────────────────────────
/** 부모 꼴: flex(가로 flex 항목 — 줄어야 함)·col(세로 flex·가운데 맞춤 — 폭은 늘림/맞춤)·grid(고정 최소 열 — 자동 최소 0)·block·table(.table-wrap 굴림 상자 안 표 칸) */
type Parent = 'flex' | 'col' | 'grid' | 'block' | 'table';
interface Cell {
  readonly n: string;
  readonly sel: string;
  /** E 말줄임, W 줄바꿈 */
  readonly mode: 'E' | 'W';
  readonly parent: Parent;
  /** white-space·overflow-wrap·word-break를 물려주는 조상 규칙(가까운 것부터) */
  readonly inherit?: readonly string[];
  /** 말줄임 칸의 전체 글 길: title(실제 앱에서 본다) 또는 다른 길 */
  readonly full?: string;
  readonly what: string;
}
const CELLS: readonly Cell[] = [
  { n: '1', sel: '.docname', mode: 'E', parent: 'flex', full: 'title', what: '제목 막대 파일 이름(좁은 화면은 숨김)' },
  { n: '2', sel: '.busy-name', mode: 'E', parent: 'flex', full: 'title', what: '덮개 여는 파일 이름' },
  { n: '3', sel: '.recent-name', mode: 'E', parent: 'col', full: 'title', what: '최근 문서 이름' },
  { n: '5', sel: '.start-error', mode: 'W', parent: 'block', what: '시작 화면 오류 「{0}: 까닭」(부모 .start-card는 블록)' },
  { n: '6', sel: '.toast', mode: 'W', parent: 'col', what: '알림 「읽지 않은 파일: {0}」·「{0}: 다시 읽었습니다.」' },
  { n: '7', sel: '.st-sel', mode: 'E', parent: 'flex', inherit: ['.statusbar'], full: 'title', what: '상태 막대 고른 것(작업 파일 · 줄 N·이름 공구·가공 이름)' },
  { n: '8', sel: '.st-main', mode: 'E', parent: 'flex', inherit: ['.statusbar'], full: '정보 탭 줄마다 같은 값(형식 줄 title)', what: '상태 막대 문서 요약(MPR 판 글)' },
  { n: '9', sel: '.play-strip .ps-line', mode: 'W', parent: 'flex', what: '재생 띠 줄 「{파일} · 줄 N」' },
  { n: '10', sel: '.play-strip .ps-state', mode: 'E', parent: 'flex', full: '패널 재생 칸 .play-state(줄바꿈 — 같은 글)·화면 읽기 DOM 글', what: '재생 띠 이동 상태(이름 공구)' },
  { n: '11', sel: '.notice .nt-text', mode: 'W', parent: 'flex', what: '판단 띠 글(좁은 화면은 줄 수 자름 — title·누르기·초점으로 펼침)' },
  { n: '12', sel: '.vlist-row .tx', mode: 'E', parent: 'flex', inherit: ['.vlist-row'], full: '패널 아래 띠 고른 줄 원문 80자·화면 읽기 DOM 글(코드 줄은 이름이 아닌 원문 — 225차)', what: '코드 줄' },
  { n: '13', sel: '.play-info .mono-dim', mode: 'W', parent: 'flex', what: '패널 재생 칸 줄(190차)' },
  { n: '14', sel: '.panel-foot', mode: 'W', parent: 'block', what: '패널 아래 띠(고른 줄 이름·원문·고른 것)' },
  { n: '15', sel: '.prop-row .v', mode: 'E', parent: 'grid', full: 'title', what: '정보 탭 값(파일 이름)' },
  { n: '16', sel: '.prop-row .k', mode: 'W', parent: 'grid', what: '정보 탭 이름(보정 구간 「{파일} · N번 줄 왼쪽」)' },
  { n: '17', sel: 'table.grid .wrap', mode: 'W', parent: 'table', inherit: ['table.grid td'], what: '표 이름 칸(공구·가공·변수 이름·식·설명·깎기 공구)' },
  { n: '21', sel: '.warn-list .warn-item .ln', mode: 'W', parent: 'flex', inherit: ['.warn-list'], what: '경고 줄 이름 「{파일} · N번 줄」' },
  { n: '22', sel: '.warn-list .warn-item .msg', mode: 'W', parent: 'flex', inherit: ['.warn-list'], what: '경고 글·작업 파일 이름' },
  { n: '25', sel: '.hint', mode: 'W', parent: 'block', what: '안내 줄(잇지 않은 파일·찾지 못한 프로그램)' },
  { n: '26', sel: '.group-item .name', mode: 'W', parent: 'flex', what: '묶음 이름(이름 공구)' },
  { n: '28', sel: '.sim-steps .ss-name', mode: 'W', parent: 'flex', what: '따라가기 가공 이름' },
  { n: '29', sel: '.sim-block', mode: 'W', parent: 'block', what: '깎기 막힘 줄(작업 파일 · N번 줄·코드 조각)' },
];
const sel = (n: string): string => CELLS.find((c) => c.n === n)!.sel;
/** 물려받는 속성: 그 칸에 없으면 표에 적은 조상 규칙에서 */
function inherited(c: Cell, prop: string): string | undefined {
  const mine = own(c.sel).get(prop);
  if (mine !== undefined) return mine;
  for (const a of c.inherit ?? []) {
    const v = own(a).get(prop);
    if (v !== undefined) return v;
  }
  return undefined;
}
/** flex 줄어듦(flex-shrink) — flex 줄임 글에서 */
function shrink(d: Map<string, string>): number {
  if (d.has('flex-shrink')) return Number(d.get('flex-shrink'));
  const f = d.get('flex');
  if (!f || f === 'auto' || f === 'initial') return 1;
  if (f === 'none') return 0;
  const t = f.split(' ');
  return t.length > 1 && /^[\d.]+$/.test(t[1]!) ? Number(t[1]) : 1;
}
/** 칸 하나의 어김 목록(없으면 빈 배열) */
function verdict(c: Cell): string[] {
  const d = own(c.sel);
  const bad: string[] = [];
  const ws = inherited(c, 'white-space') ?? 'normal';
  const hidden = /^(hidden|clip)$/.test(d.get('overflow') ?? '');
  if (!d.size) bad.push('규칙 없음');
  if (c.parent === 'flex' && shrink(d) === 0) bad.push(`flex ${d.get('flex') ?? ''} — 줄지 않아 칸이 한 줄 글 폭`);
  if (c.mode === 'E') {
    if (!hidden) bad.push('overflow hidden 없음');
    if (!/^(nowrap|pre)$/.test(ws)) bad.push(`white-space ${ws}`);
    if (d.get('text-overflow') !== 'ellipsis') bad.push('text-overflow ellipsis 없음');
    // flex 항목: overflow가 visible이 아니면 자동 최소가 0(스크롤 칸) — min-width: 0과 같다
    if (c.parent === 'flex' && d.get('min-width') !== '0' && !hidden) bad.push('min-width 0 없음');
  } else {
    const ow = inherited(c, 'overflow-wrap') ?? inherited(c, 'word-wrap');
    const wb = inherited(c, 'word-break');
    const any = ow === 'anywhere' || wb === 'break-all';
    const brk = any || ow === 'break-word' || wb === 'break-word';
    if (!brk) bad.push('줄바꿈 꼴(overflow-wrap) 없음');
    if (/^(nowrap|pre)$/.test(ws)) bad.push(`white-space ${ws}`);
    // break-word는 최소 내용 폭 셈에 들지 않아 flex·grid 자동 최소(min-width: auto)가 긴 낱말 폭 — min-width: 0이 있어야 줄어든다
    if ((c.parent === 'flex' || c.parent === 'grid') && brk && !any && d.get('min-width') !== '0') bad.push('break-word인데 min-width 0 없음');
  }
  return bad.map((b) => `#${c.n} ${c.sel}: ${b}`);
}

// ───────────────────────── 앱 ─────────────────────────
const enc = (t: string): Uint8Array => new TextEncoder().encode(t);
const file = (name: string, text: string): File => new NodeFile([enc(text) as Uint8Array<ArrayBuffer>], name) as unknown as File;
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
/** 패널 탭을 눌러 그 몸통이 그려질 때까지(file-text248 꼴) */
async function showTab(k: string): Promise<HTMLElement> {
  document.querySelector<HTMLButtonElement>(`.panel-tab[data-tab="${k}"]`)!.click();
  const body = document.getElementById('panel-body')!;
  expect(await until(() => body.dataset.tab === k && body.childElementCount > 0 && !(body.textContent ?? '').includes('불러오는 중…'))).toBe(true);
  return body;
}

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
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
  localStorage.clear();
});
afterEach(() => {
  fake.gate = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('CSS(소스 글): 파일 글 칸마다 말줄임 또는 줄바꿈 — 320 px에서 칸·띠·패널이 넓어지지 않음', () => {
  it(`(가) 감사 표 칸 ${CELLS.length}개: 말줄임 셋(flex 항목은 줄어듦) 또는 줄바꿈(flex·grid 항목은 anywhere 또는 min-width: 0, flex: none 아님)`, () => {
    expect(CELLS.flatMap(verdict)).toEqual([]);
  });

  it('(나) 표 밖에 말줄임·줄 수 자름 규칙이 없고, 말줄임 칸마다 전체 글 길(title 또는 다른 길)이 적혀 있다', () => {
    const ellipsis = [...new Set(ALL.filter((r) => r.d.some(([k, v]) => k === 'text-overflow' && v === 'ellipsis')).map((r) => r.sel))].sort();
    // .titlebar .brand는 앱 이름(좁은 화면 — 파일 글 아님)
    expect(ellipsis).toEqual([...CELLS.filter((c) => c.mode === 'E').map((c) => c.sel), '.titlebar .brand'].sort());
    const clamp = [...new Set(ALL.filter((r) => r.d.some(([k]) => /line-clamp$/.test(k))).map((r) => r.sel))].sort();
    expect(clamp).toEqual(['.notice .nt-text', '.notice-bar:has(.notice + .notice) .notice .nt-text', '.view:has(.play-strip:not([hidden])) .notice .nt-text'].sort());
    expect(CELLS.filter((c) => c.mode === 'E' && !c.full).map((c) => c.n)).toEqual([]);
  });

  it('(다) 코드 목록 줄: 줄 높이는 JS 값(18·손가락 24 px — 위치 셈도 그 값), CSS는 줄을 바꾸거나 높이를 바꾸지 않는다(줄 칸은 잘림)', () => {
    const row = own('.vlist-row');
    expect([row.get('display'), row.get('overflow'), row.get('white-space')]).toEqual(['flex', 'hidden', 'pre']);
    const rowRules = ALL.filter((r) => /vlist-row|\.tx(?![\w-])/.test(r.sel));
    const bad = rowRules.flatMap((r) =>
      r.d
        .filter(([k, v]) => (k === 'white-space' && !/^(pre|nowrap)$/.test(v)) || /^(overflow-wrap|word-wrap|word-break|line-clamp|-webkit-line-clamp|height|min-height|max-height)$/.test(k))
        .map(([k, v]) => `${r.sheet} ${r.media} ${r.sel} { ${k}: ${v} }`),
    );
    expect([rowRules.length > 8, bad]).toEqual([true, []]);
    expect(read('src/app/panel.ts')).toContain('rowHeight: coarse ? 24 : 18,');
    const vl = read('src/view/vlist.ts');
    // 284차: 줄 높이는 여전히 모든 줄에 같은 JS 값 하나 — 목록이 처음 보일 때 높이 없는 줄 마디 하나로 글 줄 높이를 한 번 재어(브라우저 최소 글꼴 크기) 그보다 낮게 두지 않을 뿐,
    // 줄마다 재거나 줄 글이 줄 높이를 바꾸지 않는다(재는 곳은 그 한 줄)
    expect([
      vl.includes('r.style.height = `${this.opts.rowHeight}px`;'),
      vl.match(/offsetHeight|getBoundingClientRect|scrollHeight|getComputedStyle/g),
      vl.includes('this.lh = Math.ceil(p.getBoundingClientRect().height) || -1;'),
    ]).toEqual([true, ['getBoundingClientRect'], true]);
  });
});

describe('CSS(소스 글): 한국어보다 긴 언어에서 화면 밖으로 나가거나 잘리던 앱 글(558차 — 실제 브라우저로 재어 고친 자리)', () => {
  // 고치기 전: 1280 폭 공구 표 끝 칸 en 31·de 70 px, 깎기 탭 공구 표 끝 칸 en 89·de 178·ja 87·zh-CN 26 px가 패널 밖, 390 폭에서 앱 이름(네 언어)·측정 안내·찾기 칸 자리 글(다섯 언어)이 잘림
  const last = (sel: string, prop: string, media?: RegExp): string | undefined =>
    ALL.filter((r) => r.sel === sel && (media ? media.test(r.media) : !r.media))
      .flatMap((r) => r.d.filter(([k]) => k === prop).map(([, v]) => v))
      .at(-1);

  it('표 머리 글은 한 줄로 고집하지 않고 낱말(독일어 긴 낱말은 붙임표)에서 바꾸며, 깎기 탭 표의 끝 칸(출처)도 줄을 바꾼다', () => {
    expect([last('table.grid th', 'white-space'), last('table.grid th', 'word-break'), last('table.grid th', 'hyphens')]).toEqual([undefined, 'keep-all', 'auto']);
    expect(last('table.sim-tools td.dim', 'white-space')).toBe('normal');
    // 일본어 「フラットエンドミル」(108px)와 화살표가 드는 칸 폭, 그만큼 줄어들 수 있는 수 칸
    expect([last('table.sim-tools .select.small', 'max-width'), last('table.sim-tools .sim-num .num-input', 'min-width')]).toEqual(['11.5em', '4.6em']);
  });

  it('560차: 깎기 탭 공구 표에 받지 않는 지름을 넣어도 오류 글이 열을 넓히지 않고 칸 안에서 줄을 바꾼다(고치기 전 표가 다섯 언어에서 최대 147px 넘침)', () => {
    const e = 'table.sim-tools .num-err';
    expect([last(e, 'width'), last(e, 'min-width'), last(e, 'white-space'), last(e, 'overflow-wrap')]).toEqual(['0', '100%', 'normal', 'anywhere']);
  });

  it('559차: 판재 문서의 다섯 탭(가공·변수·코드·정보·깎기)은 옆 여백을 줄여 영어·독일어에서도 기본 패널 폭·휴대폰 폭에 다 들고(고치기 전 9~34px 넘침), 네 탭은 그대로', () => {
    const five = ['.panel-tab:nth-child(1):nth-last-child(5)', '.panel-tab:nth-child(1):nth-last-child(5) ~ .panel-tab'];
    expect([last('.panel-tab', 'padding'), ...five.map((s) => last(s, 'padding'))]).toEqual(['0 14px', '0 9px', '0 9px']);
  });

  it('휴대폰: 앱 이름은 두 줄까지, 측정 안내(.st-sel)는 파일 요약보다 먼저 다 보이고, 찾기 칸은 글 16px(확대 막음)·자리 글은 더 작게', () => {
    expect([last('.titlebar .brand', 'white-space', /767px/), last('.titlebar .brand', 'line-height', /767px/)]).toEqual(['normal', '1.15']);
    expect([last('.st-sel', 'flex-shrink', /759\.98px/), last('.st-sel', 'max-width', /759\.98px/)]).toEqual(['0', '70%']);
    expect([last('.code-search input', 'font-size', /coarse/), last('.code-search input::placeholder', 'font-size', /coarse/)]).toEqual(['16px', '13px']);
  });
});

describe('실제 앱(jsdom): 아주 긴 이름의 파일을 열어 칸마다 전체 글 길과 글 틀 뒤 글', () => {
  it('(나)(다) 파일 하나(경로 꼴 이름·한중일 300자 머리 주석·결합 문자 공구 이름·3천 자 코드 줄) — 덮개·제목 막대·최근 문서·정보 탭의 말줄임 칸은 title에 이름 전부', async () => {
    const app = makeApp();
    let release!: () => void;
    fake.gate = new Promise<void>((r) => {
      release = () => r();
    });
    const opening = app.openFile(file(PATH, PROG));
    const busy = document.querySelector<HTMLElement>('.busy')!;
    const shown = await until(() => !busy.hidden);
    const bn = document.querySelector<HTMLElement>('.busy-name')!;
    const during = [shown, bn.matches(sel('2')), bn.textContent, bn.title];
    fake.gate = null;
    release();
    expect(await within(opening, 3000)).toBe(true);
    // 덮개(여는 동안) — 앞이 같은 긴 이름 둘을 가를 길
    expect(during).toEqual([true, true, PATH, PATH]);
    const dn = document.querySelector<HTMLElement>('.docname')!;
    expect([dn.matches(sel('1')), dn.textContent, dn.title]).toEqual([true, PATH, PATH]);
    // 최근 문서 줄(시작 화면 — 이름 칸)
    expect(await until(() => [...document.querySelectorAll('.recent-name')].some((n) => n.textContent === PATH))).toBe(true);
    const rn = [...document.querySelectorAll<HTMLElement>('.recent-name')].find((n) => n.textContent === PATH)!;
    expect([rn.matches(sel('3')), rn.getAttribute('translate'), rn.title]).toEqual([true, 'no', PATH]);
    // 정보 탭 파일 줄
    const info = await showTab('info');
    const fv = info.querySelector<HTMLElement>('.prop-row .v[translate="no"]')!;
    expect([fv.matches(sel('15')), fv.textContent, fv.title]).toEqual([true, PATH, PATH]);
    // 공구 표: 결합 문자 이름은 줄바꿈 칸(번호 칸 T1로 가른다)
    const tools = await showTab('tools');
    const tn = [...tools.querySelectorAll<HTMLElement>('td[translate="no"]')].find((td) => td.textContent === COMB);
    expect([tn?.matches(sel('17')), tn?.previousElementSibling?.textContent]).toEqual([true, 'T1']);
    // 코드: 줄마다 높이 18 px(손가락 아님), 긴 줄도 글은 줄 칸 안 말줄임 칸(DOM 글은 전부 — 화면 읽기)
    const code = await showTab('code');
    const rows = [...code.querySelectorAll<HTMLElement>('.vlist-row')];
    const long = rows.find((r) => r.querySelector('.tx')?.textContent === LONG_LINE);
    expect([rows.length >= 11, rows.every((r) => r.style.height === '18px'), long?.querySelector('.tx')?.matches(sel('12'))]).toEqual([true, true, true]);
  });

  it('(라) 빈 파일(긴 이름) — 시작 화면 오류 「{0}: 까닭」의 뒤 글이 이름과 같은 줄바꿈 칸에', async () => {
    const app = makeApp();
    expect(await within(app.openFile(file(PATH, '')), 3000)).toBe(false);
    const err = document.querySelector<HTMLElement>('.start-error')!;
    const t = err.textContent ?? '';
    expect([err.hidden, err.matches(sel('5')), t.startsWith(`${PATH}: `), t.length > PATH.length + 4, [...err.querySelectorAll('[translate="no"]')].map((e) => e.textContent)]).toEqual([
      false,
      true,
      true,
      true,
      [PATH],
    ]);
  });

  it('(가)(라) 여러 파일 작업(한중일 주 프로그램·경로 꼴 부프로그램 + 이진·다른 형식 파일) — 알림·판단 띠·경고 줄 이름·작업 파일·안내 줄·상태 막대·재생 띠 줄', async () => {
    const app = makeApp();
    expect(await within(app.openFiles([file(CJK, MAIN), file(SUBN, SUB), file(HEIDN, HEID), file(BINN, NUL)]), 3000)).toBe(true);
    // 알림 「읽지 않은 파일: {0}」(이진 — 이름이 끝)
    const toast = [...document.querySelectorAll<HTMLElement>('.toast')].find((x) => (x.textContent ?? '').includes(BINN));
    expect([toast?.matches(sel('6')), toast?.textContent?.includes(`읽지 않은 파일: ${BINN}`)]).toEqual([true, true]);
    // 판단 띠 「… 주 프로그램 {0}」(title에 전부)
    expect(await until(() => !!document.querySelector('.notice-bar [data-notice=job] .nt-text'))).toBe(true);
    const nt = document.querySelector<HTMLElement>('.notice-bar [data-notice=job] .nt-text')!;
    expect([nt.matches(sel('11')), nt.title.includes(CJK)]).toEqual([true, true]);
    const info = await showTab('info');
    // 작업 파일 이름·잇지 않은 파일 안내 줄
    const files = [...info.querySelectorAll<HTMLElement>('.job-files .msg')];
    expect(files.map((m) => [m.matches(sel('22')), m.textContent])).toEqual([
      [true, CJK],
      [true, SUBN],
    ]);
    const hint = [...info.querySelectorAll<HTMLElement>('p.hint')].find((p) => (p.textContent ?? '').startsWith('잇지 않은 파일'));
    expect([hint?.matches(sel('25')), hint?.textContent]).toEqual([true, `잇지 않은 파일(형식이 다르거나 NC 프로그램이 아님): ${HEIDN}`]);
    // 경고 줄 이름 「{파일} · N번 줄」 — 뒤 「N번 줄」이 같은 칸
    const w = [...info.querySelectorAll<HTMLButtonElement>('.warn-list .warn-item')].find((b) => (b.textContent ?? '').includes('G22'))!;
    const ln = w.querySelector<HTMLElement>('.ln')!;
    expect([ln.matches(sel('21')), ln.textContent]).toEqual([true, `${SUBN} · 4번 줄`]);
    // 누르면 그 줄 — 상태 막대 고른 것(말줄임 — title에 전부)
    w.click();
    const st = document.querySelector<HTMLElement>('.st-sel')!;
    expect([st.matches(sel('7')), (st.textContent ?? '').includes(`${SUBN} · 줄 4`), st.title.includes(`${SUBN} · 줄 4`)]).toEqual([true, true, true]);
    // 재생 띠 줄 「{파일} · 줄 N」(패널을 닫고 끝 자리로)
    app.togglePanel(false);
    app.seek(app.playbackInfo()!.total);
    const strip = document.querySelector<HTMLElement>('.play-strip:not(.sim-steps)')!;
    const line = strip.querySelector<HTMLElement>('.ps-line')!;
    expect([strip.hidden, line.matches(sel('9')), new RegExp(`^(${esc(CJK)}|${esc(SUBN)}) · 줄 \\d+$`).test(line.textContent ?? '')]).toEqual([false, true, true]);
  });

  it('(가) 판재 XML 변수 이름(긴 키)·설명 — 변수 표 칸은 줄바꿈 칸(공구 표 이름 칸과 같은 꼴), 깎기 공구 표 이름 칸도(소스 글)', async () => {
    const app = makeApp();
    expect(await within(app.openFile(file('k260.xml', KDT)), 3000)).toBe(true);
    const vars = await showTab('vars');
    const cells = [...vars.querySelectorAll<HTMLElement>('td')];
    const name = cells.find((td) => td.textContent === VAR);
    const note = cells.find((td) => td.textContent === NOTE);
    expect([name?.matches(sel('17')), name?.getAttribute('translate'), note?.matches(sel('17'))]).toEqual([true, 'no', true]);
    // 깎기 공구 표(깎기 조각 — 여기서 열지 않는다): 이름 공구(Heidenhain TOOL CALL "이름"·Siemens T="이름") 칸
    expect(read('src/app/sim.ts')).toContain("h('td', { class: 'wrap', translate: named !== undefined ? 'no' : null }, name),");
  });
});
