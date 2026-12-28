/**
 * 645차: 여러 자리에 놓고 깎는 프로그램의 자리(순수 셈). 자리는 해석기가 원점을 그린 데다(gcode.ts noteSeat — 머리의 `(SEAT …)`나 사용자가 넣은 값).
 *
 * - plainNc: 이동을 저마다 제 작업 좌표계의 값으로 되돌린 것. 글을 고치거나 새로 짓는 도구는 화면의 자리가 아니라 프로그램에 적힌 값으로 셈하고 적어야 한다
 *   (다시 시작은 이동의 자리를 그대로 적는다 — 놓은 자리의 값을 적으면 다른 부품 위로 내려온다).
 * - seatOpts: 지은 파일에 머리의 주석이 없어도 같은 자리로 읽게 하는 값.
 * - seatsOf: 이동마다 어느 자리의 것인가와, 자리마다 깎는 범위(깎기의 소재 · 고정구 · 작업 시트가 쓴다).
 */
import { BREAK_ROW, FLAG_MACHINE_EST, FLAG_OFF_WORK, FLAG_START_EST, MOVE_ARC, MOVE_RAPID, type NcArcs, type NcBreaks, type NcFaces, type NcHoles, type NcSeat, type NcTool } from './model';
import { arcExtend, boxOf, emptyBox, extendBox } from './bounds';
import { seatNotesIn, seatWcs, type SeatTable } from './seat-note';
import { sourceLine, type NcSource } from './text';

type Path = { count: number; kind: Uint8Array; points: Float64Array; line: ArrayLike<number>; tool: Int32Array; flags: Uint16Array; wcs: Uint8Array; arc: Int32Array };
/** 자리를 아는 깎는 이동인가 */
const cutting = (m: Path, i: number): boolean => m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & (FLAG_MACHINE_EST | FLAG_OFF_WORK));
/** 깎는 이동 i가 지나는 데를 상자에 넣고, 두 끝 가운데 낮은 높이를 준다 */
function addCut(m: Path, arcs: Pick<NcArcs, 'center' | 'plane' | 'sweep'>, i: number, box: Float64Array): number {
  const e = m.points.subarray(i * 3 + 3, i * 3 + 6);
  const s = m.flags[i]! & FLAG_START_EST ? e : m.points.subarray(i * 3, i * 3 + 3);
  const a = m.arc[i]!;
  if (m.kind[i] === MOVE_ARC && a >= 0 && s !== e) arcExtend(s, e, arcs.center.subarray(a * 3, a * 3 + 3), arcs.plane[a]!, arcs.sweep[a]!, box);
  else for (const p of [s, e]) extendBox(box, p[0]!, p[1]!, p[2]!);
  return Math.min(s[2]!, e[2]!);
}

interface SeatDoc {
  source: NcSource;
  seats?: NcSeat[];
  faces?: NcFaces;
  breaks?: NcBreaks;
  holes?: NcHoles;
  moves: Path;
  arcs: Pick<NcArcs, 'center' | 'plane' | 'sweep'>;
}

/** 글이 G10 등으로 그 축(0 ~ 2)의 원점을 적었는가. 적었으면 머리의 주석이나 사용자가 넣은 값보다 먼저다 */
export const wrote = ({ own }: Pick<NcSeat, 'own'>, axis: number): boolean => !!(own & (1 << axis));
/** 글이 적은 것이 아닌 원점을 옮겨 그린 좌표계가 있는가 */
export const placed = (nc: Pick<SeatDoc, 'seats'>): boolean => !!nc.seats?.some((s) => s.at.some((v, a) => !!v && !wrote(s, a)));

const plain = new WeakMap<object, object>();
/** 놓은 자리가 있으면 저마다 제 작업 좌표계의 값으로 되돌린 것(이동의 수와 번호는 그대로), 없으면 그대로. 일의 양: 이동 수 */
export function plainNc<T extends SeatDoc>(nc: T): T {
  if (!placed(nc)) return nc;
  let out = plain.get(nc) as T | undefined;
  if (!out) {
    const base = nc.breaks?.base ?? [];
    const { moves: m, arcs, holes } = nc;
    const points = m.points.slice();
    const center = arcs.center.slice();
    const [top, bottom] = [holes?.top.slice(), holes?.bottom.slice()];
    let [k, h] = [0, 0];
    for (let i = 0; i < m.count; i++) {
      while (k < base.length && base[k]! <= i) k += 5;
      const o = k ? k - 4 : -1;
      for (let a = 0; a < 3; a++) {
        const v = o < 0 ? 0 : base[o + a]!;
        if (!i) points[a]! -= v;
        points[i * 3 + 3 + a]! -= v;
        if (m.arc[i]! >= 0) center[m.arc[i]! * 3 + a] = arcs.center[m.arc[i]! * 3 + a]! - v;
      }
      for (; holes && h < holes.count && holes.move[h]! <= i; h++) for (let a = 0; a < 3; a++) for (const t of [top!, bottom!]) t[h * 3 + a]! -= o < 0 ? 0 : base[o + a]!;
    }
    out = { ...nc, moves: { ...m, points }, arcs: { ...arcs, center }, ...(holes ? { holes: { ...holes, top, bottom } } : {}), breaks: { ...nc.breaks!, base: base.map((v, i) => (i % 5 === 0 || i % 5 === 4 ? v : 0)) } };
    delete out.seats;
    plain.set(nc, out);
  }
  return out;
}

/** 이동 i를 하며 지난 자리(화면 좌표)를 그 작업 좌표계의 값으로: 기계의 화면에 나오는 값이다. 놓은 자리가 없거나 면마다의 좌표면 그대로. 일의 양: 원점이 바뀐 수의 로그 */
export function ownAt(nc: Pick<SeatDoc, 'seats' | 'faces' | 'breaks'>, i: number, at: ArrayLike<number>): number[] {
  const base = !nc.faces && placed(nc) ? nc.breaks!.base : [];
  let [lo, hi] = [0, base.length / BREAK_ROW];
  while (lo < hi) {
    const k = (lo + hi) >> 1;
    if (base[k * BREAK_ROW]! <= i) lo = k + 1;
    else hi = k;
  }
  return [0, 1, 2].map((a) => at[a]! - (lo ? base[(lo - 1) * BREAK_ROW + 1 + a]! : 0));
}
/** 공구마다의 깎는 범위와 가장 깊은 줄을 제 작업 좌표계의 값으로 고친다: 공구 표의 「Z 최저」는 프로그램에 적힌 값이다. 일의 양: 이동 수 */
export function ownTools(nc: SeatDoc & { tools: NcTool[] }): void {
  const { moves: m, arcs } = plainNc(nc);
  const by = new Map(nc.tools.map((t) => [t.number, { t, box: emptyBox(), low: Infinity, line: -1 }]));
  for (let i = 0; i < m.count; i++) {
    const x = by.get(m.tool[i]!);
    if (!x || !cutting(m, i)) continue;
    const low = addCut(m, arcs, i, x.box);
    if (low < x.low) [x.low, x.line] = [low, m.line[i]!];
  }
  for (const { t, box, line } of by.values()) {
    const b = boxOf(box);
    if (b) [t.cutMin, t.cutMax, t.minZLine] = [[...b.min], [...b.max], line];
  }
}

/** 지은 파일을 처음 파일과 같은 자리로 읽게 하는 값(놓은 자리가 없으면 빈 것) */
export function seatOpts(nc: Pick<SeatDoc, 'seats'>): { seats?: SeatTable } {
  return placed(nc) ? { seats: Object.fromEntries(nc.seats!.map((s) => [s.name, s.at.map((v, a) => (wrote(s, a) ? null : v))])) } : {};
}
/** 처음 고른 좌표계가 다른 파일(now)의 이동을 was의 화면 좌표로. 모르는 축은 그대로 */
export function onto<T extends SeatDoc>(now: T, was: Pick<SeatDoc, 'seats'>): T {
  const at = placed(was) ? was.seats!.find((s) => s.wcs === (now.seats?.[0]?.wcs ?? now.moves.wcs.find((w) => w !== 255)))?.at : null;
  if (!at?.some(Boolean)) return now;
  const by = (list: Float64Array): Float64Array => list.map((v, i) => v + (at[i % 3] ?? 0));
  return { ...now, moves: { ...now.moves, points: by(now.moves.points) }, arcs: { ...now.arcs, center: by(now.arcs.center) } };
}

/** 자리 하나 */
export interface Seat {
  /** 파일에 적힌 번호(적히지 않았으면 차례) */
  n: number;
  /** 작업 좌표계의 이름. null = 처음 자리의 좌표계에 옮겨 적음 */
  name: string | null;
  /** 원점이 화면 좌표에서 놓인 데 */
  at: [number, number, number];
  /** 깎는 이동이 지나는 상자(화면 좌표 · 공구 중심). 깎지 않는 자리면 null */
  box: { min: [number, number, number]; max: [number, number, number] } | null;
}
export interface Seats {
  list: Seat[];
  /** 이동마다 몇째 자리인가 */
  of: Uint16Array;
}
const seen = new WeakMap<object, Seats | null>();
/**
 * 자리가 둘 이상이면 자리들과 이동마다의 자리, 아니면 null. 원점이 같은 좌표계는 한 자리다(원점을 모르는 것도 기준과 같은 자리로 그린다).
 * 좌표를 옮겨 적은 자리(SHIFTED)는 좌표계가 같으므로 합친 파일의 `(PROGRAM n T…)`로 가른다. 글이 스스로 원점을 적은 파일(G10)은 한 부품에 원점을 여럿 둔 것일 수 있어 자리로 보지 않는다.
 * 일의 양: 줄 수(옮겨 적은 자리가 있을 때만) + 이동 수
 */
export function seatsOf(nc: SeatDoc): Seats | null {
  const had = seen.get(nc);
  if (had !== undefined) return had;
  const out = find(nc);
  seen.set(nc, out);
  return out;
}
/** 주 프로그램의 끝(M30 · M2) */
const ENDS = /M\s*0*(?:2|30)(?!\d)/i;
const PROGRAM = /^\s*(?:N\d+\s*)?\(PROGRAM (\d{1,4}) T/;
function find(nc: SeatDoc): Seats | null {
  if (nc.faces) return null;
  const notes = seatNotesIn(nc.source);
  const shifted = notes.some((s) => s.n > 1 && !s.wcs && s.at?.some(Boolean));
  if (!placed(nc) && !shifted) return null;
  const { moves: m, arcs } = nc;
  const list: Seat[] = [];
  const near = (a: readonly number[], b: readonly number[]): boolean => a.every((v, k) => Math.abs(v - b[k]!) < 1e-6);
  const put = (n: number | undefined, name: string | null, at: Seat['at']): number => {
    let k = 0;
    while (k < list.length && !near(list[k]!.at, at)) k++;
    return k < list.length ? k : list.push({ n: n ?? list.length + 1, name, at, box: null }) - 1;
  };
  /** 좌표계 → 자리 */
  const byWcs = new Map((nc.seats ?? []).map((s) => [s.wcs, put(notes.find((x) => x.wcs && seatWcs(x.wcs) === s.name)?.n, s.name, s.at.map((v) => v ?? 0) as Seat['at'])]));
  if (!list.length) put(1, notes[0]!.wcs && seatWcs(notes[0]!.wcs), [0, 0, 0]);
  /** 줄 → 그 줄이 든 합친 프로그램의 자리(옮겨 적은 것만, 아니면 -1). -2 = 주 프로그램이 끝난 뒤(부프로그램)라 부른 줄의 것 */
  let part: Int16Array | null = null;
  if (shifted) {
    const seat = new Map(notes.filter((s) => s.n > 1 && !s.wcs && s.at).map((s) => [s.n, put(s.n, null, [...s.at!])]));
    part = new Int16Array(nc.source.lineCount).fill(-1);
    for (let i = 0, k = -1; i < part.length; i++) {
      const t = sourceLine(nc.source, i);
      const q = t.includes('(PROGRAM ') && PROGRAM.exec(t);
      if (q) k = seat.get(Number(q[1])) ?? -1;
      part[i] = k;
      if (k > -2 && ENDS.test(t.replace(/\([^)]*\)/g, ' '))) k = -2;
    }
  }
  const of = new Uint16Array(m.count);
  const boxes = list.map(() => emptyBox());
  for (let i = 0, k = 0; i < m.count; i++) {
    const own = part ? part[m.line[i]!]! : -1;
    if (own >= 0) k = own;
    else if (own === -1 && m.wcs[i] !== 255) k = byWcs.get(m.wcs[i]!) ?? 0;
    of[i] = k;
    if (cutting(m, i)) addCut(m, arcs, i, boxes[k]!);
  }
  boxes.forEach((b, k) => {
    const got = boxOf(b);
    if (got) list[k]!.box = { min: [...got.min] as Seat['at'], max: [...got.max] as Seat['at'] };
  });
  return list.filter((s) => s.box).length > 1 ? { list, of } : null;
}

/** 깎는 것이 있는 첫 자리 */
export function firstSeat(l: Seats): number {
  let k = 0;
  while (k < l.list.length - 1 && !l.list[k]!.box) k++;
  return k;
}
const alone = new WeakMap<Seats, Map<number, object>>();
/**
 * 자리 하나만 깎는 것(이동의 수와 번호는 그대로 — 다른 자리의 이동은 자리를 모르는 이동으로 표시해 깎는 셈이 건너뛴다). 부품 하나의 크기 · 치수 · 목표 모양을 볼 때 쓴다.
 * 일의 양: 이동 수(자리마다 한 번)
 */
export function oneSeat<T extends SeatDoc & { cutBounds?: { min: [number, number, number]; max: [number, number, number] } }>(nc: T, k: number): T {
  const l = seatsOf(nc);
  if (!l) return nc;
  const had = alone.get(l) ?? new Map<number, object>();
  alone.set(l, had);
  let out = had.get(k) as T | undefined;
  if (!out) {
    const flags = nc.moves.flags.slice();
    for (let i = 0; i < nc.moves.count; i++) if (l.of[i] !== k) flags[i] = (flags[i]! & ~FLAG_START_EST) | FLAG_MACHINE_EST;
    const { holes: h } = nc;
    const mine = h && Array.from({ length: h.count }, (_, i) => i).filter((i) => l.of[h.move[i]!] === k);
    const pick = <A extends Uint32Array | Int32Array | Uint16Array>(a: A): A => (a as Uint32Array).filter((_, i) => l.of[h!.move[i]!] === k) as A;
    out = {
      ...nc,
      moves: { ...nc.moves, flags },
      ...(h && mine ? { holes: { ...h, count: mine.length, top: Float64Array.from(mine.flatMap((i) => [...h.top.subarray(i * 3, i * 3 + 3)])), bottom: Float64Array.from(mine.flatMap((i) => [...h.bottom.subarray(i * 3, i * 3 + 3)])), line: pick(h.line), tool: pick(h.tool), cycle: pick(h.cycle), move: pick(h.move) } } : {}),
      ...(l.list[k]?.box ? { cutBounds: l.list[k].box } : {}),
    };
    had.set(k, out);
    seen.set(out, null);
  }
  return out;
}
