/**
 * 639차: 표를 엑셀 통합 문서(.xlsx, ISO/IEC 29500의 SpreadsheetML)로. 수는 수로, 글은 글로 담아(수식으로 읽히지 않는다) 엑셀에서 바로 셈할 수 있다. 누르면 받는 조각이다.
 * zip은 누르지 않고 담기만 한다(src/zip.ts).
 */
import { zipOf } from '../zip';

/** 글이나 [수, 소수 자리]. 첫 줄은 칸 이름 */
export type XCell = string | readonly [value: number, places: number];
interface XSheet {
  name: string;
  rows: readonly (readonly XCell[])[];
}

/** XML 1.0이 담지 못하는 글자(제어 문자, 짝 없는 대리 코드)는 뺀다 */
const xml = (s: string): string =>
  [...s]
    .filter((c) => {
      const n = c.codePointAt(0)!;
      return n === 9 || n === 10 || n === 13 || (n >= 32 && (n < 0xd800 || n > 0xdfff) && n !== 0xfffe && n !== 0xffff);
    })
    .join('')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
/** 0부터 센 칸 → A · B … Z · AA */
const column = (n: number): string => (n < 26 ? '' : column(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
/** 시트 이름에 쓸 수 없는 글자를 빼고 31자까지. 같은 이름이 있으면 번호를 붙인다 */
function sheetNames(sheets: readonly XSheet[]): string[] {
  const out: string[] = [];
  for (const [i, s] of sheets.entries()) {
    const base = [...s.name].filter((c) => !'[]:*?/\\\''.includes(c)).join('').trim().slice(0, 28) || `Sheet${i + 1}`;
    let name = base;
    for (let k = 2; out.some((x) => x.toLowerCase() === name.toLowerCase()); k++) name = `${base} ${k}`;
    out.push(name);
  }
  return out;
}
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACK = 'http://schemas.openxmlformats.org/package/2006';
/** 소수 자리마다 꼴 하나(0 ~ 6) */
const PLACES = 7;

function sheetXml(rows: XSheet['rows']): string {
  const wide = rows.reduce((n, r) => Math.max(n, r.length), 0);
  const size = Array.from({ length: wide }, (_, c) => rows.reduce((n, r) => Math.max(n, typeof r[c] === 'string' ? Math.min(48, [...(r[c] as string)].reduce((k, x) => k + (x.codePointAt(0)! > 0x2e80 ? 2 : 1), 0)) : 12), 8) + 2);
  const cell = (v: XCell, r: number, c: number): string => {
    const at = `${column(c)}${r + 1}`;
    if (typeof v === 'string') return v ? `<c r="${at}" t="inlineStr"${r ? '' : ' s="1"'}><is><t xml:space="preserve">${xml(v)}</t></is></c>` : '';
    return Number.isFinite(v[0]) ? `<c r="${at}" s="${2 + Math.min(PLACES - 1, v[1])}"><v>${Number(v[0].toFixed(Math.min(PLACES - 1, v[1])))}</v></c>` : '';
  };
  return `${HEAD}<worksheet xmlns="${MAIN}">${wide ? `<cols>${size.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i, c)).join('')}</row>`).join('')}</sheetData></worksheet>`;
}

export function xlsxOf(sheets: readonly XSheet[], at = new Date()): Uint8Array<ArrayBuffer> {
  const names = sheetNames(sheets);
  const formats = Array.from({ length: PLACES }, (_, k) => `<numFmt numFmtId="${164 + k}" formatCode="#,##0${k ? `.${'0'.repeat(k)}` : ''}"/>`).join('');
  const files: [string, string][] = [
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${PACK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${PACK}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${PACK}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="${PLACES}">${formats}</numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${PLACES + 2}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>${Array.from({ length: PLACES }, (_, k) => `<xf numFmtId="${164 + k}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('')}</cellXfs></styleSheet>`],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows)]),
  ];
  const enc = new TextEncoder();
  return zipOf(files.map(([name, body]) => ({ name, bytes: enc.encode(body) })), at);
}
