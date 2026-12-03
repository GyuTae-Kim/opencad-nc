// @vitest-environment jsdom
/**
 * 293차: 파일 글자 인코딩 견딤 — 한국·일본 가공 현장의 CAM·컨트롤러가 쓴 파일(주석·프로그램 이름·공구 이름이 EUC-KR(CP949)·Shift_JIS),
 * Windows 메모장 「유니코드」(UTF-16 LE/BE BOM)·UTF-8 BOM·대부분 ASCII에 한두 줄만 다른 인코딩인 섞인 파일, 서유럽 windows-1252(Heidenhain 독일어 주석).
 * 번호는 .runtime/r293/progress.md (A) 표와 같다. 바이트 표본은 이 파일 안에서 만든다(EUC-KR·Shift_JIS는 TextDecoder로 거꾸로 찾은 표 — legacyBytes).
 * E1 표(순수 함수 — guessEncoding·makeSource·sourceLine·여는 길 parseForView): 인코딩마다 추정 값, 줄 글·해석(이동 수·소요 시간·공구 이름·경고)이 UTF-8 판과 같은지,
 *    UTF-16이 아닌 파일은 여는 길이 같은 배열을 그대로 쓰는지(마 — 바이트 하나 다르지 않게), UTF-16은 UTF-8 판과 바이트 하나 다르지 않은지(라 — 1 MiB 넘는 조각 경계 포함)
 * E2 (나)(마) 오판 견줌: 원래 windows-1252로 잘 보이던 서유럽 글(독일어 Heidenhain·프랑스어·스페인어·포르투갈어 대문자·°·±·Ø·µ·앞 차수 시험 표본)은 그대로 windows-1252
 * E3 실제 앱(jsdom·가짜 뷰어·가짜 Worker — 해석 요청은 진짜 해석 워커 몸통): 인코딩마다 열어 코드 목록 글·공구 표·찾기(찾은 줄 — ASCII 빠른 길·풀린 글)·
 *    해석 결과(이동 수·줄 수·선분 수·소요 시간)가 UTF-8 판과 같은지
 * 어긴 것은 목록 전체를 메시지로 낸다. 전역 가짜(Worker·matchMedia·ResizeObserver·rAF)는 시험마다, 듣개는 파일 끝에 되돌린다(파일 끝 시계는 setupFiles — 19번).
 * 깎기 탭은 켜지 않는다(18번).
 */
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

import { NcViewerApp } from '../../src/app/app';
import { parseForView } from '../../src/app/payload';
import type { ParseResult } from '../../src/app/protocol';
import { RecentStore } from '../../src/app/recent';
import { guessEncoding, makeSource, sourceLine, type NcSource } from '../../src/text';
import { memoryBackend } from './recent-memory';

// ───────────────────────── 바이트 표본 ─────────────────────────
/** jsdom 시험 환경의 TextEncoder는 다른 영역의 Uint8Array를 줘 src의 `instanceof Uint8Array`가 거짓(복사)이 된다 — 같은 영역 배열로(브라우저·워커는 한 영역) */
const utf8 = (s: string): Uint8Array => Uint8Array.from(new TextEncoder().encode(s));
const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, k) => a + k);
const REPLACEMENT = String.fromCharCode(0xfffd);
const tables = new Map<string, Map<string, number[]>>();
/** EUC-KR(KS X 1001 칸)·Shift_JIS 바이트: 두 바이트를 모두 풀어 거꾸로 찾은 표로 쓴다(표에 없는 글자는 던진다) */
function legacyBytes(label: 'euc-kr' | 'shift_jis', text: string): Uint8Array {
  let t = tables.get(label);
  if (!t) {
    t = new Map();
    const dec = new TextDecoder(label);
    const leads = label === 'euc-kr' ? range(0xa1, 0xfe) : [...range(0x81, 0x9f), ...range(0xe0, 0xef)];
    for (const a of leads)
      for (let b = label === 'euc-kr' ? 0xa1 : 0x40; b <= 0xfe; b++) {
        const ch = dec.decode(Uint8Array.of(a, b));
        if (ch.length === 1 && ch.charCodeAt(0) >= 0x80 && ch !== REPLACEMENT && !t.has(ch)) t.set(ch, [a, b]);
      }
    tables.set(label, t);
  }
  const out: number[] = [];
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    const b = c < 0x80 ? [c] : t.get(ch);
    if (!b) throw new Error(`${label}로 쓸 수 없는 글자 ${ch}`);
    out.push(...b);
  }
  return Uint8Array.from(out);
}
/** windows-1252(라틴 1 칸 A0–FF만 — 표본 글자) */
function latin1(text: string): Uint8Array {
  return Uint8Array.from([...text].map((ch) => {
    const c = ch.charCodeAt(0);
    if (c > 0xff || (c >= 0x80 && c < 0xa0)) throw new Error(`windows-1252 표본 밖 글자 ${ch}`);
    return c;
  }));
}
/** UTF-16 + BOM(메모장 「유니코드」 저장 꼴) */
function utf16(text: string, order: 'le' | 'be'): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  out.set(order === 'le' ? [0xff, 0xfe] : [0xfe, 0xff]);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out[2 + i * 2] = order === 'le' ? c & 0xff : c >> 8;
    out[3 + i * 2] = order === 'le' ? c >> 8 : c & 0xff;
  }
  return out;
}
const withBom = (b: Uint8Array): Uint8Array => Uint8Array.from([0xef, 0xbb, 0xbf, ...b]);
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, k) => v === b[k]);

/** 같은 G-code 틀에 주석 넷(프로그램 이름·공구 이름·경로 주석·공구 이름) */
const NC = (c: [string, string, string, string]): string =>
  ['%', `O1000 (${c[0]})`, 'G21 G90 G17 G54', `T1 M6 (D10 ${c[1]})`, 'S8000 M3', 'G0 X0 Y0 Z5', 'G1 Z-1 F300', 'G1 X40 Y0 F1200', 'G2 X40 Y20 R10', `G1 X0 Y20 (${c[2]})`, 'G0 Z5', `T2 M6 (D6 ${c[3]})`, 'G81 X10 Y10 Z-5 R2 F200', 'G80', 'M30', '%', ''].join('\n');
const ASCII = NC(['TOOL CHANGE', 'FLAT END MILL', 'PATH END', 'DRILL']);
const KO = NC(['공구 교환', '평엔드밀 황삭', '가공 경로 끝', '드릴']);
const JA = NC(['工具交換', 'エンドミル 荒加工', '加工経路の終わり', 'ドリル']);
const DE = NC(['Werkzeugwechsel ä ö ü ß', 'Schaftfräser Schruppen', 'Größe prüfen 20 °C', 'Bohrer Ø6']);
/** 대부분 ASCII에 두 줄만 EUC-KR */
const MIX = NC(['공구 교환', 'FLAT END MILL', '가공 경로 끝', 'DRILL']);
const crlf = (s: string): string => s.replace(/\n/g, '\r\n');
/** 1 MiB 넘는 UTF-16(풀기 조각 경계를 넘는다 — 경계가 한글·한자 줄 가운데) — 약 1080자 주석 줄 600(줄 수를 적게 — 시험 시간) */
const BIG = `G21 G90\nG0 X0 Y0 Z5\nG1 X1 Y1 Z0 F100\n${`(${'공구 교환 가공 경로 工具 '.repeat(60)})\n`.repeat(600)}M30\n`;

type Enc = NcSource['encoding'] | string;
interface Row {
  name: string;
  bytes: Uint8Array;
  /** 같은 글(UTF-8 판의 글) */
  text: string;
  /** 표본이 맞는지 볼 풀개 이름 */
  label: string;
  /** 여는 길 뒤 NcSource.encoding */
  enc: Enc;
  /** UTF-16이 아니면 여는 길이 같은 배열을 그대로 쓴다(마) */
  same: boolean;
  /** 코드 목록에서 찾을 글(글자 — 풀린 글 길, ASCII — 빠른 길) */
  needles: string[];
}
const ROWS: Row[] = [
  { name: 'ASCII', bytes: utf8(ASCII), text: ASCII, label: 'utf-8', enc: 'utf-8', same: true, needles: ['TOOL', 'M6'] },
  { name: 'UTF-8', bytes: utf8(KO), text: KO, label: 'utf-8', enc: 'utf-8', same: true, needles: ['공구', 'M6'] },
  { name: 'UTF-8 BOM', bytes: withBom(utf8(KO)), text: KO, label: 'utf-8', enc: 'utf-8', same: true, needles: ['공구', 'M6'] },
  { name: 'EUC-KR 「공구 교환」', bytes: legacyBytes('euc-kr', KO), text: KO, label: 'euc-kr', enc: 'euc-kr', same: true, needles: ['공구', '황삭', 'M6'] },
  { name: 'Shift_JIS 「工具交換」', bytes: legacyBytes('shift_jis', JA), text: JA, label: 'shift_jis', enc: 'shift_jis', same: true, needles: ['工具', 'ドリル', 'M6'] },
  { name: 'windows-1252 「Werkzeugwechsel ä ö ü ß」', bytes: latin1(DE), text: DE, label: 'windows-1252', enc: 'windows-1252', same: true, needles: ['größe', 'M6'] },
  { name: '섞인 파일(ASCII + EUC-KR 두 줄)', bytes: legacyBytes('euc-kr', MIX), text: MIX, label: 'euc-kr', enc: 'euc-kr', same: true, needles: ['공구', 'M6'] },
  { name: 'UTF-16 LE BOM(CRLF)', bytes: utf16(crlf(KO), 'le'), text: crlf(KO), label: 'utf-16le', enc: 'utf-8', same: false, needles: ['공구', 'M6'] },
  { name: 'UTF-16 BE BOM(CRLF)', bytes: utf16(crlf(JA), 'be'), text: crlf(JA), label: 'utf-16be', enc: 'utf-8', same: false, needles: ['工具', 'M6'] },
];
const BIG_ROW: Row = { name: 'UTF-16 LE BOM 1 MiB 넘음', bytes: utf16(BIG, 'le'), text: BIG, label: 'utf-16le', enc: 'utf-8', same: false, needles: [] };

/** 여는 길(워커 몸통과 같은 함수)의 결과를 비교할 글로 — 줄 글·해석 */
function parsed(bytes: Uint8Array): { res: ParseResult; lines: string[]; parse: string } | string {
  let res: ParseResult;
  try {
    res = parseForView('part.nc', bytes);
  } catch (e) {
    return `열기 오류 「${(e as Error).message}」`;
  }
  const nc = res.nc;
  if (!nc) return `NC 결과 없음(${res.kind})`;
  const lines = Array.from({ length: nc.source.lineCount }, (_, i) => sourceLine(nc.source, i));
  const parse = JSON.stringify({
    dialect: nc.dialect,
    units: nc.units,
    moves: nc.stats.moveCount,
    time: nc.stats.time,
    tools: nc.tools.map((t) => [t.number, t.diameter ?? null, t.name ?? null]),
    warn: nc.warnItems.map((w) => w.text),
  });
  return { res, lines, parse };
}
const refs = new Map<string, ReturnType<typeof parsed>>();
const refOf = (text: string): ReturnType<typeof parsed> => refs.get(text) ?? (refs.set(text, parsed(utf8(text))), refs.get(text)!);
/** 다른 줄 글 목록(앞 몇 개) */
function lineDiff(got: string[], want: string[]): string {
  const out: string[] = [];
  if (got.length !== want.length) out.push(`줄 수 ${got.length}(UTF-8 판 ${want.length})`);
  for (let i = 0; i < Math.min(got.length, want.length) && out.length < 4; i++) if (got[i] !== want[i]) out.push(`${i + 1}줄 「${got[i]}」(UTF-8 판 「${want[i]}」)`);
  return out.join(' · ');
}

// ───────────────────────── 가짜 Worker — 해석 요청은 진짜 해석 워커 몸통으로(241·243·290·291·292차 꼴) ─────────────────────────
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
async function until(cond: () => boolean, ms = 5000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 5));
  }
  return true;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const idle = (app: NcViewerApp): boolean => !app.state().busy && !!document.querySelector<HTMLElement>('.busy')?.hidden;
const startError = (): string => {
  const el = document.querySelector<HTMLElement>('.start-error');
  return el && !el.hidden ? (el.textContent ?? '') : '';
};
const toasts = (kind: 'info' | 'error'): string[] => [...document.querySelectorAll(`.toast.${kind}`)].map((t) => t.firstChild?.textContent ?? '');
const codeRows = (): string[] => [...document.querySelectorAll<HTMLElement>('.code-list .vlist-row')].map((r) => r.textContent ?? '');
const toolRows = (): string[] => [...document.querySelectorAll<HTMLElement>('table.tools tr')].map((r) => r.textContent ?? '');
const typeFind = (v: string): void => {
  const i = document.querySelector<HTMLInputElement>('input[aria-label="코드에서 찾기"]');
  if (!i) return;
  i.value = v;
  i.dispatchEvent(new Event('input', { bubbles: true }));
};
type Peek = { panel: { findScan(): Int32Array }; doc: { nc?: { stats: { time: number } } } | null };
const peek = (app: NcViewerApp): Peek => app as unknown as Peek;

/** 실제 앱으로 열어 보인 것(코드 목록·공구 표·찾은 줄·해석 셈) — 열리지 않으면 글 */
async function observe(bytes: Uint8Array, needles: string[]): Promise<string> {
  const app = makeApp();
  await tick();
  const ok = await window.opencadApp!.open('part.nc', bytes);
  if (!(await until(() => idle(app)))) return '열기가 끝나지 않음';
  const s = app.state();
  if (!ok || s.docName !== 'part.nc') return `열리지 않음: ${startError() || toasts('error').join(' | ') || '조용함'}`;
  window.opencadApp!.togglePanel(true);
  window.opencadApp!.setPanelTab('tools');
  await tick();
  const tools = toolRows();
  window.opencadApp!.setPanelTab('code');
  await tick();
  const code = codeRows();
  const hits: Record<string, number[]> = {};
  for (const q of needles) {
    typeFind(q);
    hits[q] = [...peek(app).panel.findScan()];
  }
  return JSON.stringify({ moves: s.moves, lines: s.lines, segments: s.segments, tools: s.tools, warnings: s.warnings, time: peek(app).doc?.nc?.stats.time, code, toolRows: tools, hits, errors: toasts('error') }, null, 1);
}

const uncaught: string[] = [];
const onError = (ev: ErrorEvent): void => void uncaught.push(`error: ${ev.message}`);
const onRejection = (reason: unknown): void => void uncaught.push(`rejection: ${String((reason as Error)?.message ?? reason)}`);

beforeAll(async () => {
  // 앱이 기다리지 않고 받는 조각을 미리 받아 둔다(ci-guard 5번)
  await import('../../src/app/viewer-ui');
  await import('../../src/app/panel-info');
  await import('../../src/app/measure-tools');
  await import('../../src/app/notices');
  vi.stubGlobal('self', parseScope);
  await import('../../src/worker/parse.worker');
  vi.unstubAllGlobals();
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
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Worker', FakeWorker);
  uncaught.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('293차 파일 글자 인코딩 — EUC-KR·Shift_JIS·UTF-16 BOM·UTF-8 BOM·섞인 파일·windows-1252', () => {
  it('E1 표 — guessEncoding·makeSource·sourceLine·여는 길(parseForView): 줄 글·해석이 UTF-8 판과 같고, UTF-16이 아니면 같은 배열(마)·UTF-16은 UTF-8 판과 같은 바이트(라)', () => {
    const bad: string[] = [];
    for (const r of [...ROWS, BIG_ROW]) {
      // 표본이 맞는지(이 파일이 만든 바이트를 그 인코딩으로 풀면 같은 글 — BOM은 풀개가 뗀다)
      if (new TextDecoder(r.label).decode(r.bytes) !== r.text) bad.push(`${r.name}: 표본 바이트가 그 인코딩 글이 아님`);
      const ref = refOf(r.text);
      if (typeof ref === 'string') {
        bad.push(`${r.name}: UTF-8 판 ${ref}`);
        continue;
      }
      if (r.same) {
        const g = guessEncoding(r.bytes);
        if (g !== r.enc) bad.push(`${r.name}: guessEncoding ${g}(기대 ${r.enc})`);
        const src = makeSource(r.bytes);
        const d = lineDiff(Array.from({ length: src.lineCount }, (_, i) => sourceLine(src, i)), ref.lines);
        if (src.encoding !== r.enc || d) bad.push(`${r.name}: makeSource ${src.encoding} ${d}`);
      }
      const got = parsed(r.bytes);
      if (typeof got === 'string') {
        bad.push(`${r.name}: ${got}`);
        continue;
      }
      const src = got.res.nc!.source;
      if (src.encoding !== r.enc) bad.push(`${r.name}: 여는 길 encoding ${src.encoding}(기대 ${r.enc})`);
      if (r.same ? src.bytes !== r.bytes : !sameBytes(src.bytes, utf8(r.text))) bad.push(`${r.name}: 여는 길 바이트 — ${r.same ? '같은 배열이 아님(바이트를 바꿈)' : 'UTF-8 판과 다름'}`);
      const d = lineDiff(got.lines, ref.lines);
      if (d) bad.push(`${r.name}: 줄 글 ${d}`);
      if (got.parse !== ref.parse) bad.push(`${r.name}: 해석 ${got.parse}(UTF-8 판 ${ref.parse})`);
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('E2 (나)(마) 오판 견줌 — 원래 windows-1252로 잘 보이던 서유럽 글은 그대로 windows-1252(줄 글 그대로)', () => {
    const WEST: [string, string][] = [
      ['독일어 Heidenhain', '0 BEGIN PGM WZW MM\n1 ; Werkzeugwechsel ä ö ü ß\n2 TOOL CALL 1 Z S8000 ; Schaftfräser\n3 L X+10 Y+0 R0 FMAX ; Größe prüfen\n4 ; MAßE PRüFEN\n5 END PGM WZW MM\n'],
      ['독일어 대문자·기호', '(GRÖßE ÜBER 20 °C ±0.5 Ø6 µm)\n(ÄNDERUNG DURCHMESSER Ø10)\nG0 X0 Y0\n'],
      ['프랑스어', '(Ébauche fraise Ø10 profondeur)\n(Finition côté gauche à 45°)\n(Perçage élément)\nM30\n'],
      ['스페인어', '(AÑO ÁNGULO 90° CAÑÓN)\n(Fresado de acabado)\n'],
      ['포르투갈어 대문자', '(OPERAÇÃO DE DESBASTE)\n(INFORMAÇÕES DA FERRAMENTA)\n(OPERAÇÃO FINAL)\n'],
      // 앞 차수 시험 표본(inp288 LATIN·mpr 「Länge」)
      ['inp288 LATIN', 'G21 G90\n(MAßE PRüFEN)\nG0 X0 Y0 Z5\nG1 X10 Y0 Z-1 F100\n(spülen)\nM30\n'],
      ['mpr Länge', '[H\nVERSION="4.0"\n[001\nL="1"\nKM="Länge"\n!\n'],
    ];
    const bad: string[] = [];
    for (const [name, text] of WEST) {
      const b = latin1(text);
      const g = guessEncoding(b);
      if (g !== 'windows-1252') bad.push(`${name}: guessEncoding ${g}(windows-1252여야)`);
      const src = makeSource(b);
      const d = lineDiff(Array.from({ length: src.lineCount }, (_, i) => sourceLine(src, i)), text.replace(/\n$/, '').split('\n'));
      if (d) bad.push(`${name}: 줄 글 ${d}`);
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('E3 실제 앱 — 인코딩마다 연 코드 목록 글·공구 표·찾은 줄·해석 셈이 UTF-8 판과 같다(잡히지 않은 오류 0)', async () => {
    const bad: string[] = [];
    const seen = new Map<string, string>();
    for (const r of ROWS) {
      const key = `${r.text}\n${r.needles.join('|')}`;
      let want = seen.get(key);
      if (want === undefined) seen.set(key, (want = await observe(utf8(r.text), r.needles)));
      const got = await observe(r.bytes, r.needles);
      if (got !== want) bad.push(`${r.name}: ${got}\n  — UTF-8 판: ${want}`);
      else if (!/"code": \[\s*"/.test(got) || !/"toolRows": \[\s*"/.test(got)) bad.push(`${r.name}: 코드 목록·공구 표가 비었음 ${got}`);
    }
    expect([bad, uncaught], bad.join('\n')).toEqual([[], []]);
  });
});
