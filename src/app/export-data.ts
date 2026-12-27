/**
 * 574차: 표(공구·가공·구멍)를 CSV로, 깎은 모양을 이진 STL로 내려받기 — 버튼을 누를 때 받는 조각(doc-late.ts withExport, 첫 화면 JS 밖).
 *
 * CSV 규칙은 같은 저작자의 SKP·STEP 뷰어 것을 그대로 옮겼다(opencad-skp partscsv.ts · opencad-step bom.ts):
 * - 글 앞 BOM(엑셀이 UTF-8을 알아봄), 줄 끝 CRLF, 글 칸은 모두 큰따옴표로 싸고 안의 큰따옴표는 두 번(RFC 4180 꼴)
 * - 파일이 적은 이름이 수식으로 읽히지 않게(OWASP CSV Injection): `=`·`+`·`-`·`@`(전각 포함)나 탭·줄 바꿈으로 시작하는 글 칸은 앞에 작은따옴표
 * - 화면 언어가 소수점으로 쉼표를 쓰면(독일어) 엑셀 관례대로 칸은 `;`로 나누고 소수점도 쉼표로. 단위는 따로 한 칸(수 칸을 그대로 더할 수 있게)
 * 수는 화면에 보이는 자리(format.ts fmtNum) 그대로, 천 단위 쉼표만 뺀다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { isFramed } from 'opencad-site-kit/embed/app';
import { trackExport } from 'opencad-site-kit/analytics';
import { formatDuration } from '../view/playback';
import type { FileSet, Mended } from './compare-set';
import { pathOf, samePath } from './folder';
import { MPR_KIND, jobLineOf, mprOps, unitLabel, type MprOpRow, type NcDoc } from './doc';
import { safeFileName } from './doc-late';
import { loadFailed, mixSpan, toast } from './dom';
import { joinMixed, mix, type Mixed } from './filetext';
import { fmtInt, fmtNum, screenLanguage } from './format';
import { mixText, uiText } from './i18n';
import type { LoadCell } from './load-ui';
import type { MovedLine } from './moved-ui';
import type { XCell } from './xlsx';
import { errorParts } from './protocol';
import { ringOf, turnTriangles, type TurnLoop } from '../sim/turn-shape';

export type TableKind = 'tools' | 'operations' | 'holes';
type TableDoc = Pick<NcDoc, 'kind' | 'nc' | 'scene' | 'job'>;

/** 수식으로 읽힐 글머리(빈칸 뒤 포함) */
const FORMULA = /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/;
const text = (s: string): string => (s ? `"${FORMULA.test(s) ? "'" : ''}${s.replace(/"/g, '""')}"` : '');
const FACE = new Map([['top', '윗면'], ['bottom', '아랫면'], ['left', '왼쪽면'], ['right', '오른쪽면'], ['front', '앞면'], ['back', '뒷면']]);

/** 줄 번호(여러 파일 작업이면 「파일 · 그 파일 안 줄」 — 코드 탭·풍선 글과 같은 셈) */
function lineCell(d: TableDoc, line: number | undefined): string {
  if (line === undefined || line < 0) return '';
  const at = jobLineOf(d.job, line);
  return at ? text(`${at.file} · ${at.local}`) : String(line + 1);
}

/** 가공이 들어가는 면: MPR은 해석기가 적은 이름(윗면이면 없음), PGI·XML은 파일이 적은 면 */
function faceOf(o: MprOpRow): string {
  return o.side ?? FACE.get(o.face ?? (/^(?:drill|contour|groove|pocket)/.test(o.kind) ? 'top' : '')) ?? '';
}

const commaOf = (lang: string): boolean => (0.5).toLocaleString(lang)[1] === ',';
const ui = (s: string): string => text(uiText(s));

/** 표 하나의 CSV 글. 보이는 표(공구·가공 탭)와 같은 차례·같은 값이고, 구멍은 자리마다 한 줄 */
export const tableCsv = (d: TableDoc, kind: TableKind, lang: string): string => csvOf(tableRows(d, kind, commaOf(lang)), commaOf(lang));

/** 그 표의 줄(첫 줄은 칸 이름) */
function tableRows(d: TableDoc, kind: TableKind, comma: boolean): string[][] {
  const u = unitLabel(d.scene.units);
  const unit = text(u);
  const num = (v: number | undefined, digits?: number): string => {
    if (v === undefined || !Number.isFinite(v)) return '';
    const s = fmtNum(v, digits).replace(/,/g, '');
    return comma ? s.replace('.', ',') : s;
  };
  /** 길이 합(이송 길이·윤곽 길이)의 자리 — 공구 탭과 같게(mm 첫째, 인치 둘째) */
  const sum = (v: number): string => num(v, u === 'in' ? 2 : 1);
  const tools = d.nc?.tools ?? [];
  const toolName = (n: number): string => (n >= 100000 ? '' : n >= 0 ? text(`T${n}`) : ui('공구 없음'));
  let head: string[];
  let rows: string[][];
  if (kind === 'tools') {
    head = ['번호', '이름', '지름', '반지름', 'Z 최저', '시간', '시간(초)', '이송 길이', '단위'];
    rows = tools.map((t) => [toolName(t.number), text(t.name ?? ''), num(t.diameter || undefined), num(t.diameter ? t.diameter / 2 : undefined), num(t.cutMin?.[2]), text(formatDuration(t.time)), num(t.time, 1), sum(t.feedLength), unit]);
  } else if (kind === 'operations') {
    head = ['번호', '가공', '면', '종류', '지름', '깊이', '관통', '길이', '폭', '두께', '개수', '공구', '상태', '줄', '단위'];
    rows = mprOps(d.scene).map((o) => [
      String(o.index + 1),
      // MPR 가공 이름은 파일 글, PGI·XML은 앱이 지은 이름(옮긴다 — 가공 탭과 같게)
      o.label && d.kind === 'mpr' ? text(o.label) : ui(o.label || (MPR_KIND[o.kind] ?? o.kind)),
      ui(faceOf(o)),
      ui(MPR_KIND[o.kind] ?? o.kind),
      num(o.diameter || undefined),
      num(o.depth),
      o.through ? ui('관통') : '',
      num(o.length || undefined),
      num(o.width || undefined),
      num(o.thickness),
      o.holeCount ? String(o.holeCount) : '',
      o.tool === undefined ? '' : text(`T${o.tool}`),
      ui(o.enabled ? '켜짐' : '꺼짐'),
      lineCell(d, o.line),
      unit,
    ]);
  } else {
    const same = new Map<string, number>();
    /** 지름·깊이 따위가 같은 구멍 수(열쇠 = 그 칸들의 글) */
    const counted = (list: { key: string; cells: (n: string) => string[] }[]): string[][] => {
      for (const x of list) same.set(x.key, (same.get(x.key) ?? 0) + 1);
      return list.map((x) => x.cells(String(same.get(x.key))));
    };
    const h = d.nc?.holes;
    if (h) {
      const byNumber = new Map(tools.map((t) => [t.number, t]));
      head = ['번호', '공구', '이름', '지름', '깊이(R 점부터)', '같은 구멍 수', 'X', 'Y', 'Z(R 점)', '바닥 X', '바닥 Y', '바닥 Z', '줄', '단위'];
      rows = counted(
        Array.from({ length: h.count }, (_, i) => {
          const a = Array.from(h.top.subarray(i * 3, i * 3 + 3));
          const b = Array.from(h.bottom.subarray(i * 3, i * 3 + 3));
          const t = byNumber.get(h.tool[i]!);
          const cut = [toolName(h.tool[i]!), text(t?.name ?? ''), num(t?.diameter || undefined), num(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!))];
          return { key: cut.join(), cells: (n) => [String(i + 1), ...cut, n, ...[...a, ...b].map((v) => num(v)), lineCell(d, h.line[i]), unit] };
        }),
      );
    } else {
      const ops = mprOps(d.scene);
      const p = d.scene.points?.find((x) => x.id === 'mpr-hole-centers');
      head = ['번호', '가공', '면', '지름', '깊이', '관통', '같은 구멍 수', 'X', 'Y', 'Z', '줄', '단위'];
      rows = counted(
        Array.from(p?.pointIds ?? [], (oi, i) => {
          const o = ops[oi]!;
          const cut = [ui(faceOf(o)), num(o.diameter || undefined), num(o.depth), o.through ? ui('관통') : ''];
          const at = Array.from(p!.positions.subarray(i * 3, i * 3 + 3));
          return { key: cut.join(), cells: (n) => [String(i + 1), String(o.index + 1), ...cut, n, ...at.map((v) => num(v)), lineCell(d, o.line), unit] };
        }),
      );
    }
  }
  return [head.map(ui), ...rows];
}
const linesOf = (rows: string[][], comma: boolean): string => rows.map((c) => c.join(comma ? ';' : ',') + '\r\n').join('');
const csvOf = (rows: string[][], comma: boolean): string => '\ufeff' + linesOf(rows, comma);

/**
 * 581차: 여러 파일을 견준 결과(폴더째·판 여러 장) — 짝마다 한 줄(바꾸기 전 묶음의 차례), 그 뒤에 짝이 없는 파일. 화면은 다른 짝만 적지만 표에는 같은 짝도 있다(무엇을 견줬는지의 기록).
 * 「함께 읽은 파일」은 그 프로그램이 부르는 파일(두 쪽을 합쳐 한 번씩). 583차: 폴더째면 이름은 상대 경로이고, 옮기거나 이름을 바꾼 짝은 「바뀐 뒤 이름」이 따로 있다.
 * 587차: 다른 파일로 옮긴 가공(moved — moved-ui.ts)이 있으면 그 뒤에 한 줄씩. 차이 수 칸은 비운다(짝마다의 수에 이미 들어 있다)
 * 586차: 직접 고친 짝(mended — compare-set.ts)이 있으면 맨 뒤에 한 줄씩. 나중에 이 표를 골라 되살린다(fix-csv.ts)
 */
export function setCsv(set: Pick<FileSet, 'only' | 'about'> & { rows: readonly CsvPair[] }, lang: string, mended: readonly Mended[] = [], moved: readonly CsvMoved[] = []): string {
  const fixed = mended.map(([a, b, cut]) => [text(a), text(b), ui(cut ? '직접 끊은 짝' : '직접 이은 짝'), '', '', '']);
  return csvOf([SET_HEAD.map(ui), ...set.rows.map(pairCells), ...onlyCells(set), ...moved.map(movedCells), ...fixed], commaOf(lang));
}
type CsvPair = Omit<FileSet['rows'][number], 'kind' | 'mates'>;
type CsvMoved = Pick<MovedLine<unknown>, 'sure' | 'names' | 'where' | 'text'>;
const SET_HEAD = ['이름', '바뀐 뒤 이름', '상태', '차이 수', '내용', '함께 읽은 파일'];
/** 짝의 이름 두 칸 */
const nameCells = (r: Pick<CsvPair, 'a' | 'b'>): string[] => [text(pathOf(r.a[0]!)), samePath(r.a[0]!, r.b[0]!) ? '' : text(pathOf(r.b[0]!))];
/** 두 쪽의 주 프로그램이 부르는 파일(두 쪽을 합쳐 한 번씩) */
export const calledBy = (r: Pick<CsvPair, 'a' | 'b'>): string[] => [...new Set([...r.a.slice(1), ...r.b.slice(1)].map(pathOf))];
const pairCells = (r: CsvPair): string[] => [...nameCells(r), ui(r.failed ? '견주지 못함' : r.text ? '다름' : '같음'), r.failed ? '' : String(r.count), r.text ? text(mixText(r.text)) : '', text(calledBy(r).join(', '))];
const onlyCells = ({ only, about }: Pick<FileSet, 'only' | 'about'>): string[][] =>
  only.flatMap((names, k) => names.map((n, i) => [text(n), '', ui(k ? '바뀐 뒤에만' : '바꾸기 전에만'), '', text(mixText(about?.[k as 0 | 1].get(i) ?? [])), '']));
const movedCells = ({ sure, names: [a, b], where, text: what }: CsvMoved): string[] => [text(a), text(b), ui(sure ? '옮긴 가공' : '옮겼는지 살필 가공'), '', text(mixText(joinMixed([where, what]))), ''];

/** 588차: 표 하나에 담는 짝: 결과 한 줄(note = 싣지 못한 것과 까닭), 차이마다의 글, 옮긴 가공 */
interface PairTable {
  name: Mixed;
  row: CsvPair;
  note: Mixed | null;
  places: readonly Mixed[];
  moved: readonly CsvMoved[];
}
/**
 * 588차: 고른 짝마다의 차이표와 작업 시트를 표 하나로(set-sheet.ts). 앞의 「짝」 칸으로 줄을 모으고, 그 뒤의 칸과 차례는 위의 결과 표·공구 표·가공 표 그대로다.
 * 결과 줄 뒤에 차이마다 한 줄(상태 「차이」), 옮긴 가공 한 줄씩. 공구 표와 가공 표는 칸이 달라 빈 줄 뒤에 따로 두고, 어느 쪽 파일의 것인지를 둘째 칸에 적는다.
 * 담을 때마다 글로 바꿔 쥐므로(add·sheet) 문서는 바로 놓을 수 있다. 고친 짝은 적지 않는다(되살리는 표는 「결과 CSV로 저장」 하나 — fix-csv.ts)
 */
export class PairsCsv {
  private readonly comma: boolean;
  private readonly parts: [string[], string[], string[]] = [[], [], []];

  constructor(lang: string) {
    this.comma = commaOf(lang);
  }

  private put(to: 0 | 1 | 2, name: Mixed, rows: string[][]): void {
    const id = text(mixText(name));
    this.parts[to].push(linesOf(rows.map((c) => [id, ...c]), this.comma));
  }

  *add({ name, row, note, places, moved }: PairTable): Generator<void, void> {
    const cells = pairCells(row);
    if (note) cells[4] = text(mixText(joinMixed([...(row.text ? [row.text] : []), note])));
    this.put(0, name, [cells]);
    const own = nameCells(row);
    for (let i = 0; i < places.length; i += 256) {
      this.put(0, name, places.slice(i, i + 256).map((t) => [...own, ui('차이'), '', text(mixText(t)), '']));
      yield;
    }
    this.put(0, name, moved.map(movedCells));
  }

  /** 작업 시트의 표(s = 0 바꾸기 전 · 1 바뀐 뒤 파일) */
  *sheet(name: Mixed, [s, d]: readonly [0 | 1, NcDoc]): Generator<void, void> {
    const [head, ...rows] = tableRows(d, d.nc ? 'tools' : 'operations', this.comma);
    yield;
    const k = d.nc ? 1 : 2;
    if (!this.parts[k].length) this.parts[k].push('\r\n' + linesOf([[ui('짝'), ui('쪽'), ...head!]], this.comma));
    this.put(k, name, rows.map((c) => [ui(s ? '바뀐 뒤' : '바꾸기 전'), ...c]));
  }

  /** 다 담은 표의 글 조각들(짝이 없는 파일과 그 사이에서 옮긴 가공은 결과 줄의 끝에) */
  done(set: Pick<FileSet, 'only' | 'about'>, moved: readonly CsvMoved[] = []): string[] {
    const { comma, parts } = this;
    return [csvOf([[ui('짝'), ...SET_HEAD.map(ui)]], comma), ...parts[0], linesOf([...onlyCells(set), ...moved.map(movedCells)].map((c) => ['', ...c]), comma), ...parts[1], ...parts[2]];
  }
}

/** 내려받기 이름의 꼬리 */
const TAIL: Record<TableKind, string> = { tools: '-tools.csv', operations: '-operations.csv', holes: '-holes.csv' };

/**
 * 내려받기. 이름은 문서 이름의 줄기 + 꼬리(그림 저장과 같은 267차 다듬기 — safeFileName).
 * 다른 웹페이지에 넣은 화면(iframe)은 그 페이지가 내려받기를 막았어도(sandbox에 allow-downloads 없음) 브라우저가 앱에 알려 주지 않아, 저장했다고 단정하지 않고 푸는 길을 함께 적는다
 */
function download(b: Blob, docName: string, tail: string, format: 'csv' | 'stl' | 'dxf' | null, done: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b);
  a.download = safeFileName(docName.replace(/\.[^.]+$/, ''), tail);
  a.click();
  if (format) trackExport(format);
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  if (isFramed()) toast([done, ' ', '내려받은 파일이 없으면 이 화면을 넣은 웹페이지가 저장을 막은 것이니, 새 창에서 열어 저장하십시오.'], 'info', 10_000);
  else toast(done, 'info', 4000);
}

/** 저장하지 못한 까닭(메모리 부족 등) — 그림 저장과 같은 꼴 */
function attempt(run: () => void): void {
  try {
    run();
  } catch (e) {
    toast([mixSpan(mix`파일을 저장하지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error');
  }
}

/** 615차: 줄을 고친 프로그램. 이름의 확장자까지 tail이다. 글로 알리면 휴대폰 브라우저가 .txt를 덧붙이므로 이진으로 */
export const saveText = (docName: string, tail: string, bytes: Uint8Array<ArrayBuffer>, say = '고친 프로그램을 새 파일로 저장했습니다. 처음 파일은 그대로입니다.'): void => attempt(() => download(new Blob([bytes], { type: 'application/octet-stream' }), docName, tail, null, say));

/** 627차: 나눈 프로그램들을 zip 하나로(src/zip.ts) */
export const saveZip = (docName: string, tail: string, bytes: Uint8Array<ArrayBuffer>, say: string): void => attempt(() => download(new Blob([bytes], { type: 'application/zip' }), docName, tail, null, say));

const saveCsv = (d: NcDoc, tail: string, make: (lang: string) => string | string[]): void =>
  attempt(() => download(new Blob([make(screenLanguage())].flat(), { type: 'text/csv;charset=utf-8' }), d.name, tail, 'csv', '표를 CSV로 저장했습니다.'));
export const savePairs = (d: NcDoc, table: PairsCsv, set: Pick<FileSet, 'only' | 'about'>, moved: readonly CsvMoved[]): void => saveCsv(d, '-pairs.csv', () => table.done(set, moved));
/** 607차: 깎기 탭의 깎는 양(load-ui.ts loadTables). 칸이 다른 두 표는 빈 줄로 나눈다(위 PairsCsv처럼) */
function loadCsv(d: TableDoc, tables: readonly LoadCell[][][], lang: string): string {
  const comma = commaOf(lang);
  const cell = (c: LoadCell): string => {
    if (typeof c === 'string') return ui(c);
    if ('file' in c) return text(c.file);
    if ('line' in c) return lineCell(d, c.line);
    const v = fmtNum(c[0], c[1]).replace(/,/g, '');
    return comma ? v.replace('.', ',') : v;
  };
  return '\ufeff' + tables.map((t) => linesOf(t.map((r) => r.map(cell)), comma)).join('\r\n');
}
export const saveLoad = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-load.csv', (lang) => loadCsv(d, tables, lang));
/** 614차: 닿은 줄(touch-ui.ts touchTables). 깎는 양과 같은 꼴로 표 셋을 빈 줄로 나눈다 */
export const saveTouch = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-contacts.csv', (lang) => loadCsv(d, tables, lang));
/** 619차: 절삭 조건(cond-ui.ts condTables) */
export const saveCond = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-cutting.csv', (lang) => loadCsv(d, tables, lang));
/** 619차: 기계의 이동 범위(reach-ui.ts reachTables) */
export const saveReach = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-travel.csv', (lang) => loadCsv(d, tables, lang));
/** 623차: 공구 준비표와 수명(kit-ui.ts kitTables) */
export const saveKit = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-toolkit.csv', (lang) => loadCsv(d, tables, lang));
/** 638차: 기계에 걸 차례(queue-ui.ts) */
export const saveQueue = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-queue.csv', (lang) => loadCsv(d, tables, lang));
/** 639차: 가공비 견적(cost-ui.ts). 고객에게 줄 것과 안에서 볼 것은 이름도 다르다. 엑셀은 표마다 시트 하나, CSV는 빈 줄로 나눈다 */
export const saveCost = (d: NcDoc, tables: Sheets, as: 'csv' | 'xlsx', customer: boolean | 'order'): void => saveSheets(d, tables, as, customer === 'order' ? '-order' : customer ? '-quote' : '-cost');
/** 642차: 소재 고르기(buy-ui.ts) */
export const saveBuy = (d: NcDoc, tables: Sheets, as: 'csv' | 'xlsx'): void => saveSheets(d, tables, as, '-stock');
type Sheets = readonly (readonly [name: string, rows: LoadCell[][]])[];
function saveSheets(d: NcDoc, tables: Sheets, as: 'csv' | 'xlsx', tail: string): void {
  if (as === 'csv') return saveCsv(d, `${tail}.csv`, (lang) => loadCsv(d, tables.map(([, rows]) => rows), lang));
  void import('./xlsx').then(
    (m) =>
      attempt(() => {
        const cell = (c: LoadCell): XCell => (typeof c === 'string' ? (c ? uiText(c) : '') : 'file' in c ? c.file : 'line' in c ? String(c.line + 1) : c);
        const bytes = m.xlsxOf(tables.map(([name, rows]) => ({ name: uiText(name), rows: rows.map((r) => r.map(cell)) })));
        download(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), d.name, `${tail}.xlsx`, null, '표를 엑셀 파일로 저장했습니다.');
      }),
    (e: unknown) => {
      console.error(e);
      loadFailed('엑셀로 저장', () => saveSheets(d, tables, as, tail));
    },
  );
}
/** 626차: 구멍마다의 공정(hole-ui.ts holeTables) */
export const saveHoles = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-hole-steps.csv', (lang) => loadCsv(d, tables, lang));
/** 634차: 깎는 힘과 동력(power-ui.ts powerTables) */
export const savePower = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-power.csv', (lang) => loadCsv(d, tables, lang));
/** 636차: 첫 제품의 측정표와 고칠 보정(gauge-ui.ts) */
export const saveGauge = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-first-part.csv', (lang) => loadCsv(d, tables, lang));
/** 637차: 줄마다의 이론 거칠기(finish-ui.ts) */
export const saveFinish = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-finish.csv', (lang) => loadCsv(d, tables, lang));
/** 640차: 공구 바꿔 보기(swap-ui.ts) */
export const saveSwap = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-swap.csv', (lang) => loadCsv(d, tables, lang));
/** 643차: 돌리기 전 확인(check-ui.ts) */
export const saveCheck = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-check.csv', (lang) => loadCsv(d, tables, lang));
/** 641차: 남은 살 깎기(rest-ui.ts) */
export const saveRest = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-rest.csv', (lang) => loadCsv(d, tables, lang));
/** 635차: 빈 이동 줄이기(tour-ui.ts tourTables) */
export const saveTour = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-tour.csv', (lang) => loadCsv(d, tables, lang));
/** 620차: 다른 컨트롤러로 옮길 때 달라지는 줄(port-ui.ts) */
export const savePort = (d: NcDoc, tables: readonly LoadCell[][][]): void => saveCsv(d, '-control.csv', (lang) => loadCsv(d, tables, lang));
export const saveTable = (d: NcDoc, kind: TableKind): void => saveCsv(d, TAIL[kind], (lang) => tableCsv(d, kind, lang));
export const saveSet = (d: NcDoc, set: FileSet, mended: readonly Mended[], moved: readonly MovedLine<unknown>[]): void => saveCsv(d, '-compare.csv', (lang) => setCsv(set, lang, mended, moved));

// ───────────────────────── 깎은 모양 STL ─────────────────────────

interface StockStl {
  data: ArrayBuffer;
  triangles: number;
  /** 닫힌 입체의 부피(장면 단위의 세제곱) */
  volume: number;
  /** 원점에서 먼 소재라 뺀 거리(장면 단위) */
  shift: number[];
}

type Put = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) => void;

/** 원점에서 축마다 1 km보다 멀면 뺄 거리(1,000의 배수) */
const farShift = (lo: readonly number[], hi: readonly number[], units: string): number[] => {
  const far = units === 'inch' ? 1e6 / 25.4 : 1e6;
  return lo.map((v, a) => (v > far || hi[a]! < -far ? Math.floor(v / 1000) * 1000 : 0));
};

/**
 * 깎기 탭이 3D 보기에 올린 그물(윗면 조각·옆면 — src/sim/mesh.ts)을 이진 STL로. 다시 깎지 않는다.
 * 화면의 바닥은 넓은 사각형으로 묶여 옆면·구멍 벽의 마디와 이어지지 않으므로(T자 이음매 — 닫힌 입체로 읽지 못하는 프로그램이 있음) 바닥만 윗면 조각에서 만든다:
 * 관통한 곳(세 마디가 모두 바닥 높이)이 없는 조각은 가장자리 마디 고리의 부채꼴, 있으면 남은 윗면 삼각형을 바닥에 비춘 것. 두께 없는 곳(관통·판 밖)은 뺀다.
 * 좌표는 장면 좌표. STL은 32비트 수라 축마다 소재가 원점에서 1 km보다 멀면 1,000의 배수를 빼고 알린다(STEP 뷰어 515차 farShift와 같은 규칙)
 */
export function stockStl(tiles: readonly Mesh3d[], walls: Mesh3d, units: string, face = false): StockStl {
  const org = walls.origin ?? [0, 0, 0];
  const M = walls.matrix;
  /** 582차: 고른 면의 좌표 → 장면 좌표(원점에서 뺀 자리·방향은 돌리기만) */
  const turn = (x: number, y: number, z: number): number[] => (M ? [0, 1, 2].map((k) => M[k]! * x + M[4 + k]! * y + M[8 + k]! * z) : [x, y, z]);
  const base = turn(org[0]!, org[1]!, org[2]!).map((v, k) => v + (M ? M[12 + k]! : 0));
  const w = walls.positions;
  const low = w[2]!;
  const floor = low + 3e-7 * (Math.abs(org[2]!) + Math.abs(low));
  /** 바닥 높이(32비트 반올림 차 안)는 옆면의 바닥 값 하나로 */
  const zOf = (z: number): number => (z <= floor ? low : z);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < w.length; i += 3) {
    const q = turn(w[i]!, w[i + 1]!, w[i + 2]!);
    for (let a = 0; a < 3; a++) {
      const v = q[a]! + base[a]!;
      if (v < lo[a]!) lo[a] = v;
      if (v > hi[a]!) hi[a] = v;
    }
  }
  const shift = farShift(lo, hi, units);

  const each = (put: Put): void => {
    for (const m of tiles) {
      const p = m.positions;
      const I = m.indices!;
      let through = false;
      for (let k = 0; k < I.length; k += 3) {
        const [a, b, c] = [I[k]! * 3, I[k + 1]! * 3, I[k + 2]! * 3];
        const [za, zb, zc] = [zOf(p[a + 2]!), zOf(p[b + 2]!), zOf(p[c + 2]!)];
        if (za === low && zb === low && zc === low) through = true;
        else put(p[a]!, p[a + 1]!, za, p[b]!, p[b + 1]!, zb, p[c]!, p[c + 1]!, zc);
      }
      // 줄 우선 격자면 첫 줄의 마디 수(깎이지 않은 조각은 가운데 점이 앞이라 1 — 이미 부채꼴)
      const n = p.length / 3;
      let cols = 1;
      while (cols < n && p[cols * 3 + 1] === p[1]) cols++;
      through ||= I.length !== (cols - 1) * (n / cols - 1) * 6;
      if (cols < 2 || through) {
        for (let k = 0; k < I.length; k += 3) {
          const [a, b, c] = [I[k]! * 3, I[k + 1]! * 3, I[k + 2]! * 3];
          if (zOf(p[a + 2]!) === low && zOf(p[b + 2]!) === low && zOf(p[c + 2]!) === low) continue;
          put(p[a]!, p[a + 1]!, low, p[c]!, p[c + 1]!, low, p[b]!, p[b + 1]!, low);
        }
        continue;
      }
      const ring: number[] = [];
      for (let i = 0; i < cols; i++) ring.push(i);
      for (let i = cols * 2 - 1; i < n; i += cols) ring.push(i);
      for (let i = n - 2; i >= n - cols; i--) ring.push(i);
      for (let i = n - 2 * cols; i > 0; i -= cols) ring.push(i);
      const [mx, my] = [(p[0]! + p[(n - 1) * 3]!) / 2, (p[1]! + p[(n - 1) * 3 + 1]!) / 2];
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k]! * 3;
        const b = ring[(k + 1) % ring.length]! * 3;
        put(mx, my, low, p[b]!, p[b + 1]!, low, p[a]!, p[a + 1]!, low);
      }
    }
    const I = walls.indices!;
    for (let k = 0; k < I.length; k += 3) {
      const [a, b, c] = [I[k]! * 3, I[k + 1]! * 3, I[k + 2]! * 3];
      const [za, zb, zc] = [zOf(w[a + 2]!), zOf(w[b + 2]!), zOf(w[c + 2]!)];
      const at = (i: number, j: number, zi: number, zj: number): boolean => w[i] === w[j] && w[i + 1] === w[j + 1] && zi === zj;
      if (!at(a, b, za, zb) && !at(b, c, zb, zc) && !at(c, a, zc, za)) put(w[a]!, w[a + 1]!, za, w[b]!, w[b + 1]!, zb, w[c]!, w[c + 1]!, zc);
    }
  };

  return writeStl(each, turn, base, shift, `stock${face ? ', one face only' : ''}`, units);
}

/** 삼각형 하나씩 부르는 것(each)을 이진 STL로. place = 그물의 점 → 원점에서 뺀 장면의 점, base = 그 원점, what = 머리글에 적을 것 */
function writeStl(each: (put: Put) => void, place: (x: number, y: number, z: number) => number[], base: readonly number[], shift: number[], what: string, units: string): StockStl {
  let triangles = 0;
  each(() => triangles++);
  const data = new ArrayBuffer(84 + triangles * 50);
  const dv = new DataView(data);
  new Uint8Array(data).set(new TextEncoder().encode(`OpenCAD NC viewer - ${what} (${unitLabel(units as NcDoc['scene']['units'])})`));
  dv.setUint32(80, triangles, true);
  const [ox, oy, oz] = [base[0]! - shift[0]!, base[1]! - shift[1]!, base[2]! - shift[2]!];
  let off = 84;
  let six = 0;
  each((...p) => {
    const [ax, ay, az] = place(p[0], p[1], p[2]) as [number, number, number];
    const [bx, by, bz] = place(p[3], p[4], p[5]) as [number, number, number];
    const [cx, cy, cz] = place(p[6], p[7], p[8]) as [number, number, number];
    const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    six += ax * n[0]! + ay * n[1]! + az * n[2]!;
    const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    for (const v of [n[0]! / l, n[1]! / l, n[2]! / l, ax + ox, ay + oy, az + oz, bx + ox, by + oy, bz + oz, cx + ox, cy + oy, cz + oz]) {
      dv.setFloat32(off, v, true);
      off += 4;
    }
    off += 2;
  });
  return { data, triangles, volume: six / 6, shift };
}

/** 저장하고 알린다 */
function giveStl(d: NcDoc, s: StockStl, notes: readonly string[]): void {
  const u = unitLabel(d.scene.units);
  download(new Blob([s.data], { type: 'model/stl' }), d.name, '-stock.stl', 'stl', `깎은 모양을 STL로 저장했습니다(삼각형 ${fmtInt(s.triangles)}개 · 부피 ${fmtNum(s.volume, 1)} ${u}³).`);
  for (const t of notes) toast(t, 'info', 10_000);
  if (s.shift.some((v) => v))
    toast(`원점에서 먼 소재라 STL은 원점 가까이로 옮겨 담았습니다(X ${fmtInt(0 - s.shift[0]!)} · Y ${fmtInt(0 - s.shift[1]!)} · Z ${fmtInt(0 - s.shift[2]!)}만큼).`, 'info', 10_000);
}

export function saveStock(d: NcDoc, tiles: readonly Mesh3d[], walls: Mesh3d, face = false): void {
  attempt(() => giveStl(d, stockStl(tiles, walls, d.scene.units, face), face ? ['저장한 STL은 고른 면 하나만 깎은 모양입니다. 깎지 않은 이동의 자리에는 소재가 남아 있습니다.'] : []));
}

/** 610차: 모든 면을 합친 모양의 그물(sim.ts — 이미 장면의 자리에 있다)을 STL로. 머리글은 이 앱의 한 면짜리 STL(sim/target.ts OWN — 마디의 높이로 견준다)과 갈린다. left = 빼놓은 면이 있나 */
export function wholeStl(parts: readonly Mesh3d[], faces: number, left: boolean, units: string): StockStl {
  const base = parts[0]!.origin!;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const { positions: p } of parts)
    for (let k = 0; k < p.length; k++) {
      const v = p[k]! + base[k % 3]!;
      if (v < lo[k % 3]!) lo[k % 3] = v;
      if (v > hi[k % 3]!) hi[k % 3] = v;
    }
  const each = (put: Put): void => {
    for (const { positions: p, indices: t } of parts)
      for (let k = 0; k < t!.length; k += 3) {
        const [a, b, c] = [t![k]! * 3, t![k + 1]! * 3, t![k + 2]! * 3];
        put(p[a]!, p[a + 1]!, p[a + 2]!, p[b]!, p[b + 1]!, p[b + 2]!, p[c]!, p[c + 1]!, p[c + 2]!);
      }
  };
  return writeStl(each, (x, y, z) => [x, y, z], base, farShift(lo, hi, units), `merged stock, ${faces} faces${left ? ', some left out' : ''}`, units);
}

/** 빼놓은 면이 있으면 그 까닭(notes)도 알린다 */
export function saveWhole(d: NcDoc, parts: readonly Mesh3d[], faces: number, notes: readonly string[]): void {
  attempt(() => giveStl(d, wholeStl(parts, faces, notes.length > 0, d.scene.units), notes));
}

// ───────────────────────── 선반(614차) ─────────────────────────

/** 회전체를 이진 STL로: 윤곽을 축 둘레로 돌린 닫힌 입체. 둘레는 가장 큰 반지름에서 처짐이 0.01 mm(0.0004 inch) 안이게 나눈다(많아야 360) */
export function turnStl(loops: readonly TurnLoop[], units: string): StockStl {
  const ring = ringOf(loops, units === 'inch' ? 0.0004 : 0.01);
  return writeStl((put) => turnTriangles(loops, ring, put), (x, y, z) => [x, y, z], [0, 0, 0], [0, 0, 0], `turned stock, ${ring} sides`, units);
}

/**
 * 단면의 윤곽을 DXF(R12 글)로: 축의 위쪽 반만, X = 프로그램의 Z, Y = 반지름. 고리마다 닫힌 POLYLINE 하나와 축선 하나.
 * 원호와 노즈의 둥근 귀는 어긋남이 0.002 mm 안인 짧은 선분들이다. 단위는 $INSUNITS(1 인치 · 4 mm)에 적는다
 */
export function turnDxf(loops: readonly TurnLoop[], units: string): string {
  const out: (string | number)[] = [0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, units === 'inch' ? 1 : 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'];
  const n = (v: number): string => String(Math.round(v * 1e6) / 1e6 + 0);
  let [lo, hi] = [Infinity, -Infinity];
  for (const { points: p } of loops) {
    out.push(0, 'POLYLINE', 8, 'PROFILE', 66, 1, 70, 1, 10, n(0), 20, n(0), 30, n(0));
    for (let k = 0; k < p.length; k += 2) {
      out.push(0, 'VERTEX', 8, 'PROFILE', 10, n(p[k]!), 20, n(p[k + 1]!), 30, n(0));
      lo = Math.min(lo, p[k]!);
      hi = Math.max(hi, p[k]!);
    }
    out.push(0, 'SEQEND', 8, 'PROFILE');
  }
  if (lo < hi) out.push(0, 'LINE', 8, 'AXIS', 10, n(lo), 20, n(0), 30, n(0), 11, n(hi), 21, n(0), 31, n(0));
  out.push(0, 'ENDSEC', 0, 'EOF');
  let text = '';
  for (let k = 0; k < out.length; k += 2) text += `${out[k]}\r\n${out[k + 1]}\r\n`;
  return text;
}

export function saveTurn(d: NcDoc, loops: readonly TurnLoop[], as: 'stl' | 'dxf'): void {
  attempt(() => {
    if (!loops.length) return toast('다 깎아 남은 소재가 없습니다.');
    if (as === 'stl') giveStl(d, turnStl(loops, d.scene.units), []);
    else download(new Blob([turnDxf(loops, d.scene.units)], { type: 'image/vnd.dxf' }), d.name, '-profile.dxf', 'dxf', '단면의 윤곽을 DXF로 저장했습니다(X = 프로그램의 Z, Y = 반지름).');
  });
}
