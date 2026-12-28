/**
 * 644차: 여러 자리에 놓고 한 번에 깎는 파일의 머리에 적는 주석. 자리마다 어느 좌표계이고 처음 자리의 원점에서 얼마나 떨어졌는지를, 기계에서도 작업 시트에서도 같은 데서 읽는다.
 *
 * `(SEAT 1 G54)` · `(SEAT 2 G55 X95. Y0. Z8.)` · 좌표를 옮겨 적어 원점을 따로 잡지 않는 자리는 `(SEAT 2 SHIFTED X95. Y0. Z0.)`. 자리를 모르면 X 뒤를 적지 않는다.
 */
import { sourceLine, type NcSource } from './text';

export interface SeatNote {
  n: number;
  /** null = 처음 자리의 좌표계에 옮겨 적음 */
  wcs: string | null;
  at: readonly [number, number, number] | null;
}
const show = (v: number): string => {
  const t = String(Math.round(v * 1e4) / 1e4 + 0);
  return t.includes('.') ? t : `${t}.`;
};
export const seatNote = ({ n, wcs, at }: SeatNote): string => `(SEAT ${n} ${wcs ?? 'SHIFTED'}${n > 1 && at ? ` X${show(at[0])} Y${show(at[1])} Z${show(at[2])}` : ''})`;

const NOTE = /^\s*\(SEAT (\d{1,4}) (SHIFTED|G\d{2,3}(?:\.\d)?(?: P\d{1,3})?)(?: X(-?[\d.]{1,16}) Y(-?[\d.]{1,16}) Z(-?[\d.]{1,16}))?\)\s*$/;
/** 머리의 주석은 이 줄 안에 있다: %와 프로그램 번호 바로 뒤에 적는다 */
const HEAD = 40;
/** 파일에 적힌 자리들(차례대로). 없으면 빈 것. 일의 양: 머리 HEAD줄 + 자리의 수 */
export function seatNotesIn(source: NcSource): SeatNote[] {
  const out: SeatNote[] = [];
  for (let i = 0; i < source.lineCount && (out.length || i < HEAD); i++) {
    const m = NOTE.exec(sourceLine(source, i).slice(0, 120));
    if (m) out.push({ n: Number(m[1]), wcs: m[2] === 'SHIFTED' ? null : m[2]!, at: m[3] === undefined ? (m[1] === '1' ? [0, 0, 0] : null) : [Number(m[3]), Number(m[4]), Number(m[5])] });
    else if (out.length) break;
  }
  return out.length > 1 ? out : [];
}
/** Haas의 G154 P는 앱에서 G54.1 P로 부른다 */
export const seatWcs = (name: string): string => name.replace(/^G154 /, 'G54.1 ');

/** 645차: 좌표계의 이름(앱에서 부르는 이름) → 처음 자리의 원점에서 잰 거리. 모르는 축은 null */
export type SeatTable = Readonly<Record<string, readonly (number | null)[]>>;
/** 적힌 자리들의 표(원점을 따로 잡는 자리가 둘이 안 되면 null). 한 좌표계를 두 번 적었으면 먼저 적은 것 */
export function seatTable(notes: readonly SeatNote[]): SeatTable | null {
  const out = new Map<string, readonly number[]>();
  for (const { wcs, at } of notes) if (wcs && at && !out.has(seatWcs(wcs))) out.set(seatWcs(wcs), at);
  return out.size > 1 ? Object.fromEntries(out) : null;
}
