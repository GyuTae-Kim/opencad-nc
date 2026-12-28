// @vitest-environment jsdom
/**
 * 316차: 약어·전문 용어 풀이(WCAG 3.1.4 약어 + 3.1.3 낯선 낱말 — 둘 다 AAA, 어김이 아닌 판단 거리) — 인지 장애·CNC를 처음 쓰는 사람·외국어 사용자는
 * 「F1200 · S12000 M3」·「G43 H1 · G54 · G90 · G17」·「L × W × T」 같은 약어를 모르면 화면을 읽지 못한다. 감사 표는 .runtime/r316/abbr-table.md(A1~A29·B1~B8).
 * - 소스 글 표(ABBR): 약어마다 화면에 내는 src 줄 조각과 풀이 자리·판정. 풀이가 화면 어디에도 없던 11(이동 상태 줄 10 + 가공 탭 「크기(L × W × T)」 1)은 고침:
 *   상태 줄(패널 아래 띠의 이동·모달·원호 줄, 패널 재생 칸 상태, 재생 띠 상태)의 풍선 글·설명 = 약어 풀이 한 줄(doc-late.ts STATE_KEY — 새 원문 하나, 사전 넷),
 *   「크기(L × W × T)」 칸 이름 = 있는 원문 「판 정보(길이·폭·두께)」(새 원문 0). 보이는 꼴은 그대로, 새 듣개 0.
 * - 실제 앱 상태(첫 화면·문서 연 화면(코드 탭 원호 줄·재생 자리)·공구 표·정보 탭·패널을 닫은 재생 띠·판재 가공 탭)에서 상태 줄 꼴(S… M3·G90 · G17·· R n)이 든 글마다
 *   그 글·칸·조상의 풍선 글(title)·설명(aria-description·aria-describedby)에 든 약어의 풀이 낱말이 닿는지 — 어긴 것 목록 전체를 메시지로. 공구 표의 T·Ø는 열 머리 글, Z 최저는 열 머리 풍선 글.
 * - (라) 다섯 언어: 새 원문의 네 언어 값이 약어(F·S·M3·M4·T·G43 H·G41/G42 D·G54·G90·G91·G17·G16·R)를 그대로 두고 풀이 낱말을 품는지.
 * 뷰어 코어(WebGL)는 가짜, 해석은 워커와 같은 길(parseForView), rAF는 손으로 돌리는 줄, 기다림은 마감 시간 조건(ci-guard 13번), 시계는 useSimTimers·setupFiles(18·19번).
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  class FakeViewer {
    readonly canvas: HTMLCanvasElement;
    measureMode = false;
    measurePoints: unknown[] = [];
    measureTrackPoints: unknown[] = [];
    measureHoverSnap = null;
    keyboardCursor = null;
    viewCubeRect = null;
    constructor(host: HTMLElement) {
      const wrap = document.createElement('div');
      wrap.className = 'v3d';
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      this.canvas.setAttribute('aria-label', '3D 보기');
      wrap.append(this.canvas);
      host.append(wrap);
      return new Proxy(this, { get: (t, p, r) => (p in t ? Reflect.get(t, p, r) : () => null) });
    }
    setMeasureMode(on: boolean): void {
      this.measureMode = on;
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
import { loadPanelInfo } from '../../src/app/panel';
import { useSimTimers } from './sim-timers';

// 앱이 깎기 조각을 받을 수 있어 시험 끝에 그 시계를 비운다(ci-guard 18번 — 깎기는 켜지 않는다)
useSimTimers();

const ROOT = resolve(__dirname, '../..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const enc = new TextEncoder();
const buf = (s: string): ArrayBuffer => enc.encode(s).buffer as ArrayBuffer;

/** 이동 상태 줄의 약어 풀이(새 원문 — doc-late.ts STATE_KEY와 같은 글) */
const K1 = 'F 이송 속도(G93 역시간 · G95 회전당) · S 주축 회전수(M3 정회전 · M4 역회전) · T 공구 · G43 H 공구 길이 보정 · G41/G42 D 반경 보정 · G54~G59 작업 좌표계 · G90 절대 · G91 증분 · G17~G19 평면 · G16 극좌표 · R 반지름';
/** 「크기(L × W × T)」 풀이(있는 원문 — 깎기 탭 소재 「정한 곳」 값) */
const LWT = '판 정보(길이·폭·두께)';

/** 공구 하나(지름 주석 — 공구 표 Ø 칸)·주축 M3·길이 보정 H·반경 보정 D·G55·원호(9번째 줄 — 0부터 8) — state.test 표본 */
const PROG = ['G21 G17 G90 G55', 'T7 M6 (T7 D=6. FLAT END MILL)','S2500 M3', 'M8', 'G0 X0 Y0 Z10', 'G43 H7 Z5', 'G1 Z-1 F300', 'G41 D7 X10 Y0', 'G2 X20 Y10 I0 J10', 'G40 G1 X30', 'G91 G1 X5', 'G90', 'M5', 'M30'].join('\n');
const ARC_LINE = 8;
/** 판재 하나(공작물 600 × 400 × 19)·수직 구멍 하나 — buttons286 표본 꼴 */
const MPR = ['[H', 'VERSION="4.0 Alpha"', '_BSX=600', '_BSY=400', '_BSZ=19', '', '<100 \\WerkStck\\', 'LA="600"', 'BR="400"', 'DI="19"', '', '<102 \\BohrVert\\', 'XA="100"', 'YA="100"', 'TI="10"', 'DU="8"', '',
  // 564차: 홈(폭)·포켓(크기)·윤곽(깊이 — ZA는 아랫면에서 잰 높이라 19 − 7 = 12)의 값 칸
  '<109 \\Nuten\\', 'XA="0"', 'YA="200"', 'XE="600"', 'YE="200"', 'NB="4"', 'TI="8"', '',
  '<112 \\Tasche\\', 'XA="300"', 'YA="300"', 'LA="100"', 'BR="50"', 'TI="6"', '',
  '<105 \\Konturfraesen\\', 'EA="1:0"', 'EE="1:1"', 'ZA="7"', 'TNO="101"', ''].join('\n').replace('<100', ']1\n$E0\nKP\nX=20\nY=20\nZ=0\n\n$E1\nKL\nX=500\nY=20\n\n<100');

// ───────────────────────── 소스 글 표 ─────────────────────────

/** [번호, 약어, 파일, 화면에 내는 줄 조각, 판정(고침 = 316차에 풀이를 단 것 · 지킴 = 풀이가 이미 있음 · 둠 = 판단 거리 · 셈 밖)] */
type Abbr = readonly [id: string, abbr: string, file: string, snip: string, verdict: string];
const ABBR: readonly Abbr[] = [
  // 382차: 이송 글은 fmtFeed(소수 1자리 → 프로그램 F 값 그대로 — tests/feeddigits382.test.ts)
  ['A1', 'F(이송 속도)', 'src/app/doc-late.ts', 'parts.push(`F${fmtFeed(m.feed[i]!)}', '고침 — 상태 줄 풍선 글 K1'],
  ['A2', 'S·M3·M4(주축 회전수)', 'src/app/doc-late.ts', 'parts.push(sp > 0 ? `S${rpm} M3`', '고침 — K1'],
  ['A3', 'T(공구) — 상태 줄', 'src/app/doc.ts', '`T${t}`', '고침 — K1(공구 표·깎기 표는 열 머리 「번호」 둘레 글로 지킴)'],
  ['A4', 'G43 H(공구 길이 보정)', 'src/app/doc-late.ts', '`G43${h >= 0 ? ` H${h}${hl}`', '고침 — K1'],
  ['A5', 'G41/G42 D(반경 보정)', 'src/app/doc-late.ts', '`G41${dd >= 0 ? ` D${dd}`', '고침 — K1'],
  ['A6', 'G54~G59(작업 좌표계)', 'src/app/doc-late.ts', 'if (idx <= 5) return `G${54 + idx}`', '고침 — K1'],
  ['A7', 'G90/G91(절대/증분)', 'src/app/doc-late.ts', "md & MODAL_INC ? 'G91' : 'G90'", '고침 — K1'],
  ['A8', 'G17~G19(평면)', 'src/app/doc-late.ts', "['G17', 'G18', 'G19'][md & MODAL_PLANE]", '고침 — K1'],
  ['A9', 'G16(극좌표)', 'src/app/doc-late.ts', "g.push('G16')", '고침 — K1(「G81 사이클」은 뒤 낱말로 지킴)'],
  ['A10', 'R(반지름) — 원호 줄', 'src/app/doc-late.ts', '`중심 ${fmtPt(ownAt(nc, i, c), nc.lathe)} · R', '고침 — K1'],
  ['A11', 'Ø(지름)', 'src/app/panel-info.ts', '`Ø${fmtNum(t.diameter)}`', '지킴 — 지름 기호, 열 머리 「지름」'],
  ['A12', 'Z 최저', 'src/app/panel-info.ts', "title: '이 공구의 절삭(이송·호·드릴) 가운데 가장 낮은 Z' }, 'Z 최저'", '지킴 — 열 머리 풍선 글'],
  ['A13', 'L × W × T', 'src/app/panel-info.ts', "row('크기(L × W × T)'", '고침 — 칸 이름 풍선 글 = 있는 원문 「판 정보(길이·폭·두께)」'],
  ['A14', 'LA·BR·DI', 'src/app/sim.ts', "'판 크기(LA·BR·DI)'", '셈 밖 — 파일 낱말(MPR 변수)'],
  ['A15', 'BLK FORM·TOOL CALL·L·C·CR·CT·FK·Q', 'src/app/app.ts', "'BLK FORM 공작물, TOOL CALL", '셈 밖 — Heidenhain 낱말'],
  ['A16', '노즈 R', 'src/app/panel-info.ts', '노즈 R(mm)`', '지킴 — 묶음 풀이 줄 「노즈 반지름」'],
  ['A17', '모서리 R', 'src/app/sim.ts', "label(isBull ? '모서리 R'", '둠 — 한국 현장 표기(다른 언어는 풀어 씀)'],
  ['A18', 'dx·dy·dz', 'src/app/doc-late.ts', '· dx ${fmtX(m.dx, d.nc?.lathe)}', '둠 — 수학 표기, 둘레 글 「거리」'],
  ['A19', 'H·D(번호 확인)', 'src/app/panel-info.ts', "check('H·D 번호 확인', '공구 길이 보정 H·반경 보정 D", '지킴 — 칸 풍선 글'],
  ['A20', 'G54·G28·G53·M91(설정 칸 이름)', 'src/app/panel-info.ts', "tri('G54 원점의 기계 좌표(mm)'", '지킴 — 칸 이름 자체'],
  ['A21', '선반 G 코드 체계 A/B/C', 'src/app/panel-info.ts', "'Fanuc 선반 G 코드 체계 — A:", '지킴 — 고르기 풍선 글'],
  ['A22', 'G18·U·W·G43.4·A·B·C', 'src/app/panel-info.ts', "'G18 평면, X를 지름으로", '지킴 — 그 풍선 글·안내 줄이 풀이'],
  ['A23', 'G20/G21', 'src/app/panel-info.ts', "title: 'G20/G21이 없을 때 쓰는 단위'", '지킴 — 고르기 풍선 글'],
  ['A24', 'NC', 'src/app/app.ts', "'NC 프로그램을 3D 공구 경로로 봅니다'", '지킴 — 둘레 글(형식 줄)·제품 이름'],
  ['A25', 'mm·inch·KB·ms', 'src/app/doc.ts', '`단위 ${u}`', '둠 — 흔한 단위 기호'],
  ['A26', '키 이름(F·F7·Esc·Ctrl/⌘ …)', 'src/app/shortcuts.ts', "{ keys: ['F'], label: '전체 보기' }", '셈 밖 — 키 이름(옆에 하는 일)'],
  ['A27', '형식·제품 이름(G-code·ISO·MPR·PNG …)', 'src/app/app.ts', "'G-code·Heidenhain 대화식·woodWOP MPR", '둠 — 고유 이름'],
  ['A28', '찾기 칸 자리 글(T5 · G43 · N100)', 'src/app/panel-late.ts', "placeholder: '찾기 — T5", '셈 밖 — 찾을 코드 낱말 예'],
  ['A29', '상태 막대 고른 것·가상 커서(… · T1 · F1200)', 'src/app/doc-late.ts', 'return mix`${head} · ${moveSummary', '둠 — 상태 막대 풍선 글은 잘린 요약 전문 몫, 풀이는 같은 이동의 상태 줄'],
  ['B1', '급속', 'src/app/panel-info.ts', "row('급속 길이'", '둠 — 낱말 뜻(빠른 이동)·급속 속도 칸 풍선 글'],
  ['B2', '이송·절삭', 'src/app/panel-info.ts', "'절삭 범위(이송·호·드릴)'", '지킴 — 「절삭(이송·호·드릴)」 풀이'],
  ['B3', '휴지(드웰)', 'src/app/panel-info.ts', "row('이송 · 급속 · 휴지'", '둠 — 낱말 뜻(멈춤)'],
];
/** 고친 자리(소스 줄 조각 · 줄 수) */
const FIX_SITES: readonly (readonly [string, string, number])[] = [
  ['src/app/doc-late.ts', `export const STATE_KEY = '${K1}';`, 1],
  ['src/app/doc-late.ts', 'legend: uiText(STATE_KEY)', 1],
  ['src/app/doc-late.ts', 'title: STATE_KEY', 3],
  ['src/app/app.ts', "s.state.title = st ? st.legend : '';", 1],
  ['src/app/panel.ts', "p.state.title = st ? st.legend : '';", 1],
  ['src/app/panel-info.ts', `setAttribute('title', '${LWT}')`, 1],
];
/** K1이 네 언어에서 그대로 두는 약어와 풀이 낱말(언어마다) */
const KEEP = ['F ', 'G93', 'G95', 'S ', 'M3', 'M4', 'T ', 'G43 H', 'G41/G42 D', 'G54', 'G59', 'G90', 'G91', 'G17', 'G19', 'G16', 'R '];
const WORDS: Record<string, readonly string[]> = {
  en: ['feed rate', 'spindle speed', 'tool length offset', 'radius compensation', 'work coordinate system', 'absolute', 'incremental', 'plane', 'polar', 'radius'],
  de: ['Vorschub', 'Spindeldrehzahl', 'Werkzeuglängenkorrektur', 'Werkzeugradiuskorrektur', 'Werkstückkoordinatensystem', 'absolut', 'inkremental', 'Ebene', 'Polarkoordinaten', 'Radius'],
  ja: ['送り速度', '主軸回転数', '工具長補正', '工具径補正', 'ワーク座標系', 'アブソリュート', 'インクレメンタル', '平面', '極座標', '半径'],
  'zh-CN': ['进给速度', '主轴转速', '刀具长度补偿', '刀具半径补偿', '工件坐标系', '绝对', '增量', '平面', '极坐标', '半径'],
};
/** 「판 정보(길이·폭·두께)」 값이 품는 길이·폭·두께 낱말 */
const LWT_WORDS: Record<string, readonly string[]> = { en: ['length', 'width', 'thickness'], de: ['Länge', 'Breite', 'Dicke'], ja: ['長さ', '幅', '厚さ'], 'zh-CN': ['长度', '宽度', '厚度'] };

// ───────────────────────── 실제 앱 셈 ─────────────────────────

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();
/** 상태 줄 꼴(주축 「S… M3/M4」·모달 「G90 · G17」·원호 「· R n」) — 이런 글은 상태 줄만 낸다 */
const STATE_LINE = /\bS\d+ M[34]\b|\bG9[01] · G1[789]\b|· R \d/;
/** [약어 꼴, 약어, K1 안 풀이 낱말] */
const NEED: readonly (readonly [RegExp, string, string])[] = [
  [/(?:^|[\s·(])F\d/, 'F', '이송 속도'],
  [/\bS\d+ M[34]\b/, 'S·M3·M4', '주축 회전수'],
  [/(?:^|· )T\d+\b/, 'T', '공구'],
  [/\bG43 H\d/, 'G43 H', '공구 길이 보정'],
  [/\bG4[12] D\d/, 'G41/G42 D', '반경 보정'],
  [/\bG5[4-9]\b/, 'G54~G59', '작업 좌표계'],
  [/\bG9[01]\b/, 'G90/G91', '증분'],
  [/\bG1[789]\b/, 'G17~G19', '평면'],
  [/\bG16\b/, 'G16', '극좌표'],
  [/· R \d/, 'R', '반지름'],
];
const shown = (el: Element): boolean => !el.closest('[hidden], [inert], [aria-hidden="true"]');
/** 그 칸과 조상의 풍선 글·설명(aria-description·aria-describedby가 가리킨 글) */
function described(el: Element): string {
  const out: string[] = [];
  for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
    for (const a of ['title', 'aria-description']) if (e.getAttribute(a)) out.push(e.getAttribute(a)!);
    for (const id of e.getAttribute('aria-describedby')?.split(/\s+/) ?? []) if (id) out.push(document.getElementById(id)?.textContent ?? '');
  }
  return out.join(' ');
}
const where = (el: Element): string => `${el.localName}.${[...el.classList].join('.')} ← ${el.parentElement?.localName}.${[...(el.parentElement?.classList ?? [])].join('.')}`;
/** 상태 줄 꼴 글마다 든 약어의 풀이 낱말이 그 글·풍선 글·설명에 닿는지. 본 칸 자리(class) 모음을 돌려준다 */
function audit(state: string, bad: string[], seen: Set<string>): void {
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    const text = clean(n.nodeValue ?? '');
    if (!el || !STATE_LINE.test(text) || !shown(el) || el.closest('.code-list, script, style')) continue;
    const host = el.closest('.ps-state, .play-state, .panel-foot > div') ?? el;
    seen.add([...host.classList][0] ?? host.localName);
    const reach = `${text} ${described(el)}`;
    for (const [re, abbr, word] of NEED) if (re.test(text) && !reach.includes(word)) bad.push(`${state}: 「${text}」의 ${abbr} — 풀이 「${word}」가 닿지 않음(${where(host)})`);
  }
}
/** 표 칸의 열 머리(th) */
function headOf(td: HTMLTableCellElement): HTMLTableCellElement | undefined {
  const table = td.closest('table')!;
  return table.querySelectorAll<HTMLTableCellElement>('thead th')[td.cellIndex];
}

// ───────────────────────── 기다림·손으로 돌리는 rAF ─────────────────────────

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
function runFrames(): void {
  for (let k = 0; k < 10 && frames.size; k++) {
    const now = [...frames.values()];
    frames.clear();
    const t = performance.now();
    for (const cb of now) cb(t);
  }
}
const until = async (ok: () => boolean, ms = 5000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('기다리다 시간이 다 됨');
    runFrames();
    await new Promise((r) => setTimeout(r, 5));
  }
};

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/sim');
  await import('../../src/app/viewer-ui');
  await import('../../src/app/notices');
  await loadPanelInfo();
});
beforeEach(() => {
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
  history.replaceState(null, '', '/opencad-nc/');
  localStorage.clear();
});
afterAll(() => {
  // 파일 끝(ci-guard 19번): 손 rAF 줄·가짜를 비운다(시계는 setupFiles가 비운다)
  frames.clear();
  vi.unstubAllGlobals();
});

describe('316차 약어·전문 용어 풀이(WCAG 3.1.4·3.1.3 — AAA 판단 거리)', () => {
  it('소스 글 표: 약어마다 화면에 내는 줄과 판정, 고친 자리, 새 원문의 네 언어 값(약어 그대로·풀이 낱말) — 어긴 것 목록 전체', () => {
    const bad: string[] = [];
    for (const [id, abbr, file, snip] of ABBR) if (!read(file).includes(snip)) bad.push(`${id} ${abbr}: ${file}에 「${snip}」 없음(자리가 바뀌면 표와 판정을 함께)`);
    for (const [file, snip, n] of FIX_SITES) {
      const got = read(file).split(snip).length - 1;
      if (got !== n) bad.push(`고친 자리 ${file} 「${snip.slice(0, 60)}」 ${got}곳(기대 ${n})`);
    }
    // 풀이가 화면 어디에도 없던 것 = 고친 것 11(상태 줄 10 + L × W × T)
    expect(ABBR.filter(([, , , , v]) => v.startsWith('고침')).map(([id]) => id)).toEqual(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A13']);
    for (const code of ['en', 'de', 'ja', 'zh-CN']) {
      const cat = JSON.parse(read(`site/locales/${code}.json`)) as Record<string, string>;
      const v = cat[K1];
      if (!v) {
        bad.push(`(라) ${code}: 새 원문(상태 줄 약어 풀이) 값 없음`);
        continue;
      }
      for (const k of KEEP) if (!v.replace(/[～–]/g, '~').includes(k)) bad.push(`(라) ${code}: 약어 「${k}」를 그대로 두지 않음`);
      for (const w of WORDS[code]!) if (!v.includes(w)) bad.push(`(라) ${code}: 풀이 낱말 「${w}」 없음`);
      for (const w of LWT_WORDS[code]!) if (!cat[LWT]?.includes(w)) bad.push(`(라) ${code}: 「${LWT}」 값에 「${w}」 없음`);
    }
    expect(bad).toEqual([]);
  });

  it('실제 앱: 첫 화면·코드 탭 원호 줄·재생 자리·공구 표·정보 탭·재생 띠·판재 가공 탭에서 약어마다 풀이가 닿는다 — 어긴 것 목록 전체', async () => {
    const t0 = Date.now();
    vi.stubGlobal('matchMedia', (q: string) => ({ media: q, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 800);
    history.replaceState(null, '', '/opencad-nc/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new NcViewerApp(root);
    const api = window.opencadApp!;
    const bad: string[] = [];
    const seen = new Set<string>();

    // 첫 화면 — 상태 줄 꼴 글 0(형식 줄·키 줄은 둘레 글·키 이름 — 표 A24·A26)
    audit('첫 화면', bad, seen);

    // 문서 · 코드 탭 · 원호 줄(패널 아래 띠: 이동·모달·끝점·원호) · 재생 자리(패널 재생 칸 상태)
    expect(await app.openBuffer('s.nc', buf(PROG))).toBe(true);
    api.togglePanel(true);
    api.setPanelTab('code');
    api.selectLine(ARC_LINE);
    api.seek(1);
    await until(() => root.querySelectorAll('.panel-foot .state').length === 2 && !!root.querySelector('.panel .play-state:not([hidden])')?.textContent);
    audit('코드 탭 · 원호 줄 · 재생 자리', bad, seen);
    const foot = [...root.querySelectorAll('.panel-foot > div')].map((d) => clean(d.textContent ?? ''));
    expect(foot.some((t) => / · R 10 · /.test(t)), foot.join(' / ')).toBe(true);

    // 공구 표: T·Ø는 열 머리 글(둘레 글), Z 최저는 열 머리 풍선 글
    api.setPanelTab('tools');
    await until(() => !!root.querySelector('.panel-body table.tools tbody td'));
    audit('공구 탭', bad, seen);
    let cells = 0;
    for (const td of root.querySelectorAll<HTMLTableCellElement>('.panel-body table.tools tbody td')) {
      const t = clean(td.textContent ?? '');
      const want = /^T\d+$/.test(t) ? '번호' : /^Ø/.test(t) ? '지름' : null;
      if (!want) continue;
      cells++;
      const head = clean(headOf(td)?.textContent ?? '');
      if (head !== want) bad.push(`공구 탭: 「${t}」 열 머리가 「${want}」가 아님(「${head}」)`);
    }
    const zth = [...root.querySelectorAll('.panel-body table.tools thead th')].find((th) => clean(th.textContent ?? '') === 'Z 최저');
    if (!zth?.getAttribute('title')?.includes('가장 낮은 Z')) bad.push(`공구 탭: 「Z 최저」 열 머리 풍선 글 없음(${zth?.getAttribute('title')})`);

    // 정보 탭: H·D 번호 확인 칸 풍선 글
    api.setPanelTab('info');
    await until(() => !!root.querySelector('.panel-body .prop-group'));
    audit('정보 탭', bad, seen);
    const hd = [...root.querySelectorAll('.panel-body label')].find((l) => l.textContent?.includes('H·D 번호 확인'));
    if (!hd?.getAttribute('title')?.includes('공구 길이 보정 H·반경 보정 D')) bad.push(`정보 탭: 「H·D 번호 확인」 풍선 글 없음(${hd?.getAttribute('title')})`);

    // 패널을 닫은 재생 띠(재생 자리가 있으면 보인다)
    api.togglePanel(false);
    await until(() => !(root.querySelector('.play-strip') as HTMLElement | null)?.hidden && !!root.querySelector('.play-strip .ps-state')?.textContent);
    audit('재생 띠', bad, seen);

    // 판재 문서 · 가공 탭: 공작물 「크기(L × W × T)」 칸 이름 풍선 글
    expect(await app.openBuffer('b.mpr', buf(MPR))).toBe(true);
    api.togglePanel(true);
    api.setPanelTab('ops');
    await until(() => [...root.querySelectorAll('.panel-body .prop-row .k')].some((k) => k.textContent === '크기(L × W × T)'));
    audit('판재 · 가공 탭', bad, seen);
    // 564차: 전에는 홈 폭·포켓 크기·윗면 윤곽 깊이가 어디에도 없었다(「깊이 8」·「깊이 6」·「T101」)
    expect([...root.querySelectorAll('.panel-body table.grid tbody tr')].map((tr) => tr.children[3]!.textContent)).toEqual(['Ø8 · 깊이 10 · 1개', '깊이 8 · 폭 4', '깊이 6 · 100 × 50', '깊이 12 · 길이 480 · T101']);
    const lwt = [...root.querySelectorAll('.panel-body .prop-row .k')].find((k) => k.textContent === '크기(L × W × T)')!;
    if (lwt.getAttribute('title') !== LWT) bad.push(`가공 탭: 「크기(L × W × T)」 칸 이름 풍선 글 「${lwt.getAttribute('title')}」(기대 「${LWT}」)`);

    // 상태 줄 세 자리(패널 아래 띠·패널 재생 칸·재생 띠)를 모두 보았고, 공구 표 T·Ø 칸을 보았다
    expect({ bad, seen: [...seen].sort(), cells: cells >= 2 }).toEqual({ bad: [], seen: ['play-state', 'ps-state', 'state', 'dim'].sort(), cells: true });
    console.info(`316차: 약어 풀이 — 상태 줄 ${seen.size}자리 · ${Date.now() - t0} ms`);
  });
});
