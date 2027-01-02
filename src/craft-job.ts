/**
 * 660차: 일감 파일 — 짓기 상자에 넣은 것 모두와 도면을 이름을 붙여 파일로 간직한다(순수 셈: 적기 · 읽기 · 모르는 칸 찾기). 화면은 src/app/craft-job-ui.ts다.
 *
 * - 도면은 읽은 윤곽이 아니라 **파일의 바이트 그대로** 담는다. 다시 열면 같은 도면을 같은 길로 읽으므로 윤곽의 이름과 번호가 같다.
 * - 다시 읽은 값과 파일의 값을 하나하나 견준다. 이 앱이 모르는 칸이나 모르는 낱말, 읽으며 달라진 값이 하나라도 있으면 그 자리를 모두 말한다: 새 앱에서 더한 가공을 옛 앱이 말없이 「윗면 깎기」로 읽어 깎는 일이 없게 한다.
 */
const FORMAT = 'opencad-nc-craft-job';
const VERSION = 1;
export interface CraftJobFile {
  name: string;
  lathe: boolean;
  inch: boolean;
  /** 컨트롤러와 좌표계 따위(상자의 머리) */
  head: Record<string, unknown>;
  values: Record<string, unknown>;
  drawing: { name: string; bytes: Uint8Array } | null;
}
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function base64(b: Uint8Array): string {
  let s = '';
  // 세 바이트씩 끊어야 이어 붙일 수 있다
  for (let k = 0; k < b.length; k += 0x6000) s += btoa(Array.from(b.subarray(k, k + 0x6000), (c) => String.fromCharCode(c)).join(''));
  return s;
}
export function jobText(j: CraftJobFile): string {
  return `${JSON.stringify({ format: FORMAT, version: VERSION, name: j.name, machine: j.lathe ? 'lathe' : 'mill', unit: j.inch ? 'inch' : 'mm', head: j.head, values: j.values, drawing: j.drawing && { name: j.drawing.name, size: j.drawing.bytes.length, base64: base64(j.drawing.bytes) } }, null, 1)}\n`;
}
/** json 깨진 파일, format 일감이 아님, version 더 새 앱의 일감, broken 있어야 할 것이 없거나 도면이 깨짐 */
export type JobFault = 'json' | 'format' | 'version' | 'broken';
/** odd = 이 앱이 모르는 칸의 자리(파일의 맨 위에서) */
export function jobIn(t: string): { ok: true; job: CraftJobFile; odd: string[] } | { ok: false; fault: JobFault } {
  const no = (fault: JobFault): { ok: false; fault: JobFault } => ({ ok: false, fault });
  let o: unknown;
  try {
    o = JSON.parse(t.replace(/^\ufeff/, ''));
  } catch {
    return no('json');
  }
  if (!record(o) || o.format !== FORMAT) return no('format');
  if (typeof o.version !== 'number' || o.version > VERSION) return no('version');
  const d = o.drawing;
  if (typeof o.name !== 'string' || (o.machine !== 'mill' && o.machine !== 'lathe') || (o.unit !== 'mm' && o.unit !== 'inch') || !record(o.head) || !record(o.values) || !(d === null || (record(d) && typeof d.name === 'string' && typeof d.base64 === 'string'))) return no('broken');
  let drawing: CraftJobFile['drawing'] = null;
  if (d) {
    try {
      const s = atob(d.base64 as string);
      drawing = { name: d.name as string, bytes: Uint8Array.from(s, (c) => c.charCodeAt(0)) };
    } catch {
      return no('broken');
    }
    if (drawing.bytes.length !== d.size) return no('broken');
  }
  const known = ['format', 'version', 'name', 'machine', 'unit', 'head', 'values', 'drawing'];
  return { ok: true, job: { name: o.name, lathe: o.machine === 'lathe', inch: o.unit === 'inch', head: o.head, values: o.values, drawing }, odd: [...Object.keys(o).filter((k) => !known.includes(k)), ...(d ? Object.keys(d).filter((k) => !['name', 'size', 'base64'].includes(k)).map((k) => `drawing.${k}`) : [])] };
}

/** 모르는 칸 하나: 자리, 파일에 적힌 글, 읽은 글(없으면 null) */
export interface Strange {
  at: string;
  was: string;
  now: string | null;
}
/** 비어 있는 것: 모르는 칸이어도 아무 뜻이 없다 */
const blank = (v: unknown): boolean => v === null || v === '' || v === false || (Array.isArray(v) && !v.length) || (record(v) && Object.values(v).every(blank));
const shown = (v: unknown): string => ((s) => (s.length > 60 ? `${s.slice(0, 60)}…` : s))(typeof v === 'string' ? v : JSON.stringify(v));
/** 파일의 값(raw) 가운데 읽은 값(read)에 그대로 들지 않은 것들. 파일에 없던 칸이 읽은 값에 있는 것은 옛 앱의 일감이다: 비어 있으면 짓기 전에 상자가 묻는다 */
export function strangers(raw: unknown, read: unknown, at = ''): Strange[] {
  if (Array.isArray(raw)) {
    if (!Array.isArray(read)) return blank(raw) ? [] : [{ at, was: shown(raw), now: read === undefined ? null : shown(read) }];
    return raw.flatMap((v, k) => strangers(v, read[k], `${at}[${k + 1}]`));
  }
  if (record(raw)) {
    if (!record(read)) return blank(raw) ? [] : [{ at, was: shown(raw), now: read === undefined ? null : shown(read) }];
    return Object.entries(raw).flatMap(([k, v]) => strangers(v, Object.hasOwn(read, k) ? read[k] : undefined, at ? `${at}.${k}` : k));
  }
  return raw === read || (read === undefined && blank(raw)) ? [] : [{ at, was: shown(raw), now: read === undefined ? null : shown(read) }];
}
