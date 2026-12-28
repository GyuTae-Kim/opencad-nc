/**
 * 645차: 여러 자리에 놓고 깎는 파일의 자리마다의 원점 — 그린 자리(nc.seats), 머리에 적힌 것(`(SEAT …)`), 기계에 넣은 원점(이동 범위의 칸)을 견준다(순수 함수).
 * 정보 탭의 칸(seat-ui.ts) · 이동 범위(reach-ui.ts) · 돌리기 전 확인(check-ui.ts) · 작업 시트(sheet.ts)가 모두 이것으로 말한다: 저마다 따로 셈하면 한 곳은 괜찮다고 하고 다른 곳은 다르다고 한다.
 */
import { MOVE_RAPID } from '../model';
import type { SeatTable } from '../seat-note';
import { seatNotesIn, seatWcs } from '../seat-note';
import { wrote } from '../seats';
import { lineOf, wordLine, type CheckLine } from './check-doc';
import { joinMixed, mix, type Mixed } from './filetext';
import { fmtNum } from './format';
import type { NcPayload } from './protocol';

/** 좌표계의 이름 → 기계 좌표(mm) */
type Origins = Readonly<Record<string, readonly (number | null)[]>>;
const AXES = 'XYZ';
/** 기계의 원점을 잴 때의 끝자리만큼은 다른 것으로 보지 않는다(mm) */
export const DRIFT = 0.01;

export interface SeatRow {
  wcs: number;
  name: string;
  /** 파일에 적힌 번호(없으면 null) */
  n: number | null;
  /** 그린 자리(문서의 단위). 모르는 축은 null이고 기준과 같은 자리에 그린다 */
  at: readonly (number | null)[];
  /** 글이 G10 등으로 적은 축(비트) */
  own: number;
  /** 머리에 적힌 자리(기준 좌표계에서 잰 것). 적히지 않았으면 null */
  note: readonly number[] | null;
}
/** 여러 작업 좌표계에서 깎는 밀링 G-code의 좌표계들(첫째가 기준). 일의 양: 이동 수. 볼 것이 없으면 null. 여러 면을 돌려 깎는 프로그램은 좌표계마다 테이블이 돌아 있어 자리로 말하지 않는다 */
export function seatRows(nc: Pick<NcPayload, 'seats' | 'kind' | 'lathe' | 'faces' | 'source' | 'moves'>): SeatRow[] | null {
  if (nc.kind !== 'gcode' || nc.lathe || nc.faces || !nc.seats) return null;
  // 깎는 좌표계만(물러날 때만 고르는 G500 따위는 자리가 아니다)과 기준
  const { moves: m } = nc;
  const cuts = new Set<number>();
  for (let i = 0; i < m.count; i++) if (m.kind[i] !== MOVE_RAPID && m.wcs[i] !== 255) cuts.add(m.wcs[i]!);
  if (cuts.size < 2) return null;
  const notes = new Map(seatNotesIn(nc.source).flatMap((s) => (s.wcs && s.at ? [[seatWcs(s.wcs), s] as const] : [])).reverse());
  const base = notes.get(nc.seats[0]!.name)?.at;
  return nc.seats.filter((s, k) => !k || cuts.has(s.wcs)).map((s) => {
    const said = notes.get(s.name);
    return { ...s, n: said?.n ?? null, note: said?.at && base ? said.at.map((v, a) => v - base[a]!) : null };
  });
}
const known = (r: SeatRow): boolean => r.at.every((v) => v !== null);
/** 고친 표(기준은 0). 모두 비웠으면 false(겹쳐 그림) */
export const tableOf = (rows: readonly SeatRow[], next: readonly (readonly (number | null)[])[]): SeatTable | false =>
  next.slice(1).every((v) => v.every((x) => x === null)) ? false : Object.fromEntries(rows.map((r, k) => [r.name, k ? next[k]! : [0, 0, 0]]));
/** 「X95 Y0 Z8」. 0인 축을 뺄 수도 있다 */
export const spotText = (v: readonly (number | null)[], digits: number, all = true): string => v.flatMap((x, a) => (x === null || (!all && !x) ? [] : [`${AXES[a]}${fmtNum(x, digits)}`])).join(' ');

/** 기계에 넣은 원점(mm)끼리의 거리가 그린 자리와 다른 좌표계와 그 차이(문서의 단위). blank = 견줄 원점을 넣지 않은 좌표계 */
export function driftOf(rows: readonly SeatRow[], origins: Origins, inch: boolean): { off: { row: SeatRow; by: number[] }[]; blank: string[] } {
  const k = inch ? 25.4 : 1;
  const base = origins[rows[0]!.name] ?? [];
  const off: { row: SeatRow; by: number[] }[] = [];
  const blank = new Set<string>();
  for (const row of rows.slice(1)) {
    const here = origins[row.name] ?? [];
    const by = [0, 1, 2].map((a) => {
      if (wrote(row, a)) return 0;
      const [p, q] = [here[a] ?? null, base[a] ?? null];
      if (q === null) blank.add(rows[0]!.name);
      if (p === null) blank.add(row.name);
      return p === null || q === null ? 0 : (p - q) / k - (row.at[a] ?? 0);
    });
    if (by.some((v) => Math.abs(v) * k > DRIFT + 1e-9)) off.push({ row, by: by.map((v) => (Math.abs(v) * k > DRIFT + 1e-9 ? v : 0)) });
  }
  return { off, blank: rows.map((r) => r.name).filter((n) => blank.has(n)) };
}
/** 넣은 원점들에서 셈한 자리. 하나라도 비었으면 null */
export function measured(rows: readonly SeatRow[], origins: Origins, inch: boolean): (number | null)[][] | null {
  const k = inch ? 25.4 : 1;
  const out = rows.map((r) => [0, 1, 2].map((a) => (wrote(r, a) ? null : [origins[r.name]?.[a] ?? null, origins[rows[0]!.name]?.[a] ?? null])).map((v) => (v === null ? null : v[0] === null || v[1] === null ? NaN : Math.round(((v[0]! - v[1]!) / k) * 1e5) / 1e5)));
  return out.some((v) => v.some((x) => Number.isNaN(x))) ? null : out;
}
/** 원점을 넣지 않은 좌표계를, 원점을 넣은 자리와 자리마다의 거리에서 채운 것(mm)과 채운 이름들 */
export function filled(rows: readonly SeatRow[] | null, origins: Origins, inch: boolean): { origins: Record<string, (number | null)[]>; from: string[] } {
  const out = Object.fromEntries(Object.entries(origins).map(([n, v]) => [n, [...v]]));
  const from = new Set<string>();
  const k = inch ? 25.4 : 1;
  for (const row of rows ?? []) {
    const own = out[row.name] ?? [null, null, null];
    for (const a of [0, 1, 2] as const) {
      if ((own[a] ?? null) !== null || wrote(row, a) || row.at[a] === null) continue;
      const root = rows!.find((r) => r !== row && r.at[a] !== null && !wrote(r, a) && (origins[r.name]?.[a] ?? null) !== null);
      if (!root) continue;
      own[a] = origins[root.name]![a]! + (row.at[a]! - root.at[a]!) * k;
      from.add(row.name);
    }
    if (from.has(row.name)) out[row.name] = own;
  }
  return { origins: out, from: [...from] };
}

/** 이동 범위의 칸에 넣은 원점과 그린 자리가 다르다는 글(화면 · 시트 · 확인이 같은 글) */
export const driftText = ({ row, by }: { row: SeatRow; by: readonly number[] }, u: string, digits: number): Mixed => mix`기계에 넣은 ${{ file: row.name }}의 원점은 그린 자리와 ${{ file: spotText(by, digits, false) }} ${u}만큼 다릅니다.`;

const widest = (v: readonly number[]): number => v.reduce((n, x) => Math.max(n, Math.abs(x)), 0);

/** 돌리기 전 확인의 한 줄: 자리마다의 원점을 아는가, 기계의 원점과 같은가 */
export function seatCheck(nc: NcPayload, origins: Origins, u: string): CheckLine {
  const rows = seatRows(nc);
  if (!rows) return lineOf('seat', { there: false, looked: false, count: 0, seen: [], gaps: [] });
  const inch = nc.units === 'inch';
  const digits = inch ? 4 : 3;
  const lost = rows.filter((r) => !known(r));
  const { off, blank } = driftOf(rows, origins, inch);
  const first = (r: SeatRow): number => {
    const m = nc.moves;
    let i = 0;
    while (i < m.count && m.wcs[i] !== r.wcs) i++;
    return i < m.count ? wordLine(nc, m.line[i]!, r.name.replaceAll(' ', '')) : -1;
  };
  const top = off.reduce<(typeof off)[0] | null>((p, q) => (!p || widest(q.by) > widest(p.by) ? q : p), null);
  const other = rows.filter((r) => r.note && r.at.some((v, a) => !wrote(r, a) && Math.abs((v ?? 0) - r.note![a]!) * (inch ? 25.4 : 1) > DRIFT));
  return lineOf('seat', {
    looked: lost.length < rows.length - 1 && blank.length < rows.length,
    count: off.length,
    seen: [joinMixed(rows.filter(known).map((r): Mixed => [{ file: `${r.name} ${spotText(r.at, digits)}` }])), ...(blank.length ? [] : [['기계에 넣은 원점끼리의 거리와 견줬습니다.']])],
    worst: top && { line: first(top.row), text: driftText(top, u, digits) },
    gaps: [
      ...(lost.length ? [mix`원점의 자리를 몰라 처음 좌표계와 겹쳐 봤습니다: ${joinMixed(lost.map((r): Mixed => [{ file: r.name }]))}. 옆 자리의 부품과 고정구에 닿는지 알 수 없습니다. 정보 탭의 「자리마다의 원점」에 넣으십시오.`] : []),
      ...(blank.length ? [mix`기계에서 잡은 원점을 넣지 않아, 그린 자리와 같은지 보지 못했습니다: ${joinMixed(blank.map((n): Mixed => [{ file: n }]))}. 정보 탭의 「기계의 이동 범위」에 넣으십시오.`] : []),
      ...(other.length ? [mix`파일의 머리에 적힌 것과 다르게 놓고 봤습니다: ${joinMixed(other.map((r): Mixed => [{ file: r.name }]))}`] : []),
    ],
  });
}
