/**
 * 660차: 치수표 — 짓기 상자의 칸 가운데 규격마다 달라질 것을 표로 적어 규격마다 글을 짓는다(순수 셈: 글에서 표로, 칸마다 · 줄마다의 잘못, 글의 머리에 적을 줄). 화면은 src/app/craft-sizes-ui.ts다.
 *
 * - **빈 칸을 채우지 않는다.** 기준이나 앞 규격의 값으로 깎는 글이 나가지 않도록, 한 칸이라도 비었거나 수로 읽히지 않는 규격은 짓지 않고 까닭을 말한다.
 * - 규격의 이름은 파일 이름과 글의 머리에 글자 그대로 적힌다. 그래서 두 곳에 모두 적을 수 있는 글자만 받고, 대소문자만 다른 이름도 같은 이름으로 본다.
 * - 쉼표가 든 수는 소수점인지 천의 자리인지 갈리면 읽지 않는다(1,500). 갈리지 않으면(12,5 · 0,125) 소수점으로 읽는다.
 * - 수 뒤에 단위가 적혀 있으면 상자의 단위와 같을 때만 뗀다. 다르면 바꾸지 않고 말한다.
 */
import { plainText } from './nc-write';

/** 열 하나: 이름과, 이 값이 들어갈 상자의 칸들(칸의 길 — craft-sizes-ui.ts) */
export interface SizeCol {
  name: string;
  to: string[];
}
export interface SizeRow {
  name: string;
  /** 열의 차례대로, 사람이 적은 글 그대로 */
  cells: string[];
}
export interface SizeTable {
  cols: SizeCol[];
  rows: SizeRow[];
}
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
export function tableIn(v: unknown): SizeTable {
  const o = record(v) ? v : {};
  const list = (l: unknown): Record<string, unknown>[] => (Array.isArray(l) ? l.filter(record) : []);
  const cols = list(o.cols).map((c): SizeCol => ({ name: text(c.name), to: Array.isArray(c.to) ? c.to.filter((x): x is string => typeof x === 'string') : [] }));
  return { cols, rows: list(o.rows).map((r): SizeRow => ({ name: text(r.name), cells: cols.map((_, k) => (Array.isArray(r.cells) ? text(r.cells[k]) : '')) })) };
}

/** 가공이나 계단마다 바뀌지 않는 번호를 단다(간직한 것에 없거나 겹치면 새로). 마지막 번호를 준다: 뺀 것의 번호를 다시 쓰면 치수표의 열이 다른 가공을 가리킨다 */
export function numbered(lists: readonly (readonly { id: number }[])[], last: unknown): number {
  const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;
  const all = lists.flat();
  let seq = all.reduce((q, p) => (whole(p.id) ? Math.max(q, p.id) : q), whole(last) ? last : 0);
  const seen = new Set<number>();
  for (const p of all) {
    if (!whole(p.id) || seen.has(p.id)) p.id = ++seq;
    seen.add(p.id);
  }
  return seq;
}

// ───────────────────────── 칸 ─────────────────────────

/** empty 빈 칸, comma 쉼표의 뜻이 갈림, unit 상자와 다른 단위, word 수가 아님, pick 고를 수 있는 이름이 아님(662차 — 고르는 칸) */
export type CellFault = 'empty' | 'comma' | 'unit' | 'word' | 'pick';
const UNIT = /^(.*\d)\s*(mm|밀리|ミリ|毫米|inch|in\.?|인치|インチ|英寸|["″])$/i;
/** 칸의 글에서 상자에 넣을 글. 수를 받는 칸이면 수로 읽히는 꼴로 */
export function cellIn(cell: string, number: boolean, inch: boolean): { ok: true; text: string } | { ok: false; fault: CellFault } {
  const no = (fault: CellFault): { ok: false; fault: CellFault } => ({ ok: false, fault });
  const bare = cell.trim();
  if (!bare) return no('empty');
  if (!number) return { ok: true, text: bare };
  let t = bare.normalize('NFKC').replace(/[\u2212\u2013\u2012]/g, '-').trim();
  const m = UNIT.exec(t);
  if (m) {
    if (/^(?:mm|밀리|ミリ|毫米)$/i.test(m[2]!) === inch) return no('unit');
    t = m[1]!.trim();
  }
  if (t.includes(',')) {
    const c = /^([-+]?)(\d*),(\d+)$/.exec(t);
    if (!c || (c[3]!.length === 3 && !/^0*$/.test(c[2]!))) return no(/^[-+]?[\d.,]+$/.test(t) ? 'comma' : 'word');
    t = `${c[1]}${c[2]}.${c[3]}`;
  }
  if (!/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(t)) return no('word');
  return { ok: true, text: String(Number(t)) };
}
/** 기준의 값에 견줘 이상한 값: sign 부호가 다름, inch 25.4배나 그 몫(인치와 mm가 섞임), far 다섯 배가 넘거나 5분의 1이 안 됨 */
export type Odd = 'sign' | 'inch' | 'far';
export function oddOf(v: number, base: number): Odd | null {
  if (!v || !base || v === base) return null;
  if (v > 0 !== base > 0) return 'sign';
  const by = v / base;
  if ([by, 1 / by].some((q) => Math.abs(q / 25.4 - 1) < 0.02)) return 'inch';
  return by >= 5 || by <= 0.2 ? 'far' : null;
}

// ───────────────────────── 이름 ─────────────────────────

/** none 비었음, letters 쓸 수 없는 글자, same 다른 규격과 같은 이름 */
export type NameFault = 'none' | 'letters' | 'same';
const NAME = /^[A-Z0-9][A-Z0-9._+-]*$/;
/** 파일 이름과 글의 머리에 적는 이름. 둘이 늘 같도록 여기서만 낸다 */
export const stampOf = (name: string): string => name.trim().toUpperCase();
const LONG = 30;
export function namesOf(rows: readonly SizeRow[]): (NameFault | null)[] {
  const count = new Map<string, number>();
  for (const r of rows) count.set(stampOf(r.name), (count.get(stampOf(r.name)) ?? 0) + 1);
  return rows.map((r) => {
    const s = stampOf(r.name);
    return !s ? 'none' : !NAME.test(s) || /\.$/.test(s) || s.length > LONG ? 'letters' : count.get(s)! > 1 ? 'same' : null;
  });
}
/** 글의 머리에 적을 줄들. values = 상자의 칸에서 도로 읽은 값. 영문으로 적을 수 없는 열의 이름은 차례의 번호로 적는다 */
export function headOf(name: string, cols: readonly SizeCol[], values: readonly string[]): string[] {
  return [`SIZE ${stampOf(name)}`, ...cols.map((c, k) => {
    const own = plainText(c.name);
    return `${own && own === c.name.trim().toUpperCase() ? own : `DIM ${k + 1}`} = ${plainText(values[k]!)}`;
  })];
}

// ───────────────────────── 글에서 표로 ─────────────────────────

/** 엑셀에서 옮긴 글이나 CSV를 줄과 칸으로. 탭이 있으면 탭, 없으면 첫 줄에 더 많은 쪽(; 나 ,)으로 나눈다. 따옴표 안의 구분자와 줄 바꿈은 글이다 */
export function gridIn(t: string): string[][] {
  const s = t.replace(/^\ufeff/, '');
  const first = s.slice(0, s.search(/[\r\n]|$/));
  const comma = s.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
  const out: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (i < s.length) {
    let cell = '';
    if (s[i] === '"') {
      const from = i;
      for (i++; i < s.length; i++) {
        if (s[i] !== '"') cell += s[i];
        else if (s[i + 1] === '"') cell += s[i++];
        else break;
      }
      i++;
      // 따옴표로 닫히지 않는 칸(1/2"처럼 뒤에 붙은 것이 아니라 앞에 붙은 것)은 글자 그대로다
      if (i < s.length && s[i] !== comma && s[i] !== '\n' && s[i] !== '\r') [cell, i] = ['', from];
    }
    while (i < s.length && s[i] !== comma && s[i] !== '\n' && s[i] !== '\r') cell += s[i++];
    row.push(cell.trim());
    if (s[i] === comma) {
      i++;
      if (i === s.length) row.push('');
      continue;
    }
    if (s[i] === '\r' && s[i + 1] === '\n') i++;
    i++;
    out.push(row);
    row = [];
  }
  if (row.length) out.push(row);
  return out;
}
/** 열의 이름이 같은지 볼 꼴: 전각과 대소문자만 다르면 같은 이름이다 */
export const colKey = (t: string): string => t.normalize('NFKC').trim().toLowerCase();
/** 첫 줄에 이름이 적힌 표를 지금의 열에 맞춰 읽는다. lost = 이 치수표에 없는 열, none = 파일에 없는 열(그 칸은 비워 둔다) */
export function rowsIn(grid: readonly (readonly string[])[], cols: readonly SizeCol[]): { ok: true; rows: SizeRow[]; lost: string[]; none: string[] } | { ok: false; fault: 'head' | 'twice' } {
  const [head, ...body] = grid;
  const names = (head ?? []).slice(1).map(colKey);
  if (!names.length || !cols.some((c) => names.includes(colKey(c.name)))) return { ok: false, fault: 'head' };
  if (names.some((n, k) => n && names.indexOf(n) !== k) || new Set(cols.map((c) => colKey(c.name))).size !== cols.length) return { ok: false, fault: 'twice' };
  const at = cols.map((c) => names.indexOf(colKey(c.name)));
  return {
    ok: true,
    rows: body.filter((r) => r.some((c) => c.trim())).map((r) => ({ name: (r[0] ?? '').trim(), cells: at.map((k) => (k < 0 ? '' : (r[k + 1] ?? '').trim())) })),
    lost: (head ?? []).slice(1).filter((n, k) => n.trim() && !cols.some((c) => colKey(c.name) === names[k])),
    none: cols.filter((_, k) => at[k]! < 0).map((c) => c.name),
  };
}
/** 표를 CSV로(칸에 구분자나 따옴표가 있으면 따옴표로 싼다). 앞의 BOM은 엑셀이 글자를 바로 읽게 한다 */
export const csvText = (rows: readonly (readonly string[])[], comma = ','): string => `\ufeff${rows.map((r) => r.map((c) => (/["\r\n\t,;]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(comma)).join('\r\n')}\r\n`;

// ───────────────────────── 견주기 ─────────────────────────

/** 글 하나가 쓰는 공구: 부르는 이름과, 같은 공구인지 가릴 꼴 */
export interface SizeTool {
  call: string;
  look: string;
}
/** 규격마다의 공구를 견준다. clash = 같은 이름으로 다른 공구를 부르는 것들, only = 모든 규격이 부르지는 않는 것 */
export function toolsApart(list: readonly { name: string; tools: readonly SizeTool[] }[]): { clash: { call: string; looks: { look: string; names: string[] }[] }[]; only: { call: string; names: string[] }[] } {
  const calls = new Map<string, Map<string, string[]>>();
  for (const { name, tools } of list)
    for (const t of tools) {
      const looks = calls.get(t.call) ?? new Map<string, string[]>();
      calls.set(t.call, looks.set(t.look, [...(looks.get(t.look) ?? []), name]));
    }
  const all = [...calls].map(([call, looks]) => ({ call, looks: [...looks].map(([look, names]) => ({ look, names })) }));
  return { clash: all.filter((c) => c.looks.length > 1), only: all.flatMap((c) => ((names) => (names.length < list.length ? [{ call: c.call, names }] : []))([...new Set(c.looks.flatMap((l) => l.names))])) };
}
/** 가공마다, 소재의 바닥보다 얼마나 아래로 가나(바닥이 남으면 음수)와, 포켓이 소재의 옆으로 얼마나 나가나. key = 물림과 칸과 그 안의 차례 */
export interface SizeDeep {
  key: string;
  no: string;
  past: number;
  out: number;
}
/** 기준과 견줘 달라진 가공. open 막혔던 것이 뚫림, shut 뚫렸던 것이 막힘, more 뚫고 더 내려가는 깊이가 다름, out 소재 안이던 포켓이 옆으로 나감 */
export function deepApart(base: readonly SizeDeep[], own: readonly SizeDeep[], tol: number): { what: 'open' | 'shut' | 'more' | 'out'; no: string; was: number; now: number }[] {
  const was = new Map(base.map((d) => [d.key, d]));
  return own.flatMap((d) => {
    const b = was.get(d.key);
    if (!b) return [];
    const [through, now] = [b.past > -tol, d.past > -tol];
    const what = through !== now ? (now ? 'open' : 'shut') : through && Math.abs(b.past - d.past) > tol ? 'more' : null;
    return [...(what ? [{ what, no: d.no, was: b.past, now: d.past } as const] : []), ...(b.out <= tol && d.out > tol ? [{ what: 'out', no: d.no, was: b.out, now: d.out } as const] : [])];
  });
}
