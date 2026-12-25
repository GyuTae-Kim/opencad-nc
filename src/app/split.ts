/**
 * 596차: 한 글에 이어 적은 두 물림을 나눈다(순수 셈 — 화면은 target-ui.ts, 자리의 기록은 model.ts NcBreaks).
 *
 * 나누는 것은 글이 아니라 해석이 끝난 이동이다: 뒤쪽도 앞에서 켠 공구 · 보정 · 좌표계 · 모달 · 변수를 이어받고, 부프로그램이나 고리 안의 멈춤이면 몇 번째 지날 때인지까지 가린다.
 * 어디서 뒤집어 물렸는지는 글에 없다. 후보를 늘어놓을 뿐이고 고르는 것은 사용자다.
 *
 * 뒤쪽을 따로 적은 프로그램과 같게 만드는 규칙:
 * | 무엇 | 하는 일 |
 * |---|---|
 * | 잇는 급속(앞쪽 끝 → 뒤쪽 처음) | 뒤쪽 것으로 두되 깎지 않는다. X · Y · Z를 모두 적거나 첫 절삭이 나올 때까지의 급속이다 — 뒤집은 공작물에서 앞쪽이 끝난 자리는 뜻이 없다 |
 * | 작업 좌표계 | 원점 값을 아는 두 좌표계면 화면에서 떨어져 있다. 뒤쪽의 첫 절삭이 쓰는 좌표계의 좌표로 옮긴다 |
 * | 단위 | 뒤쪽의 첫 절삭이 쓰는 단위로 바꾼다(자리와 옮길 거리를 그 프로그램에 적힌 수로 읽게) |
 * | 공작물 | 자리 앞에 적은 것은 앞쪽, 뒤에 적은 것은 뒤쪽의 소재다. 뒤쪽에 없으면 그 절삭 범위로 어림한다 |
 * | 한도에서 멈춘 읽기 | 글의 끝이 빠졌으므로 뒤쪽의 일이다 |
 *
 * 597차: 자리는 여럿일 수 있다(splitMany). 뒤집지 않고 이어 깎는 토막(joined)은 잇는 급속도 그대로 깎는다 — 나누지 않은 것과 답이 같아야 한다.
 * 토막마다 문서의 좌표에서 얼마나 옮겼는지(Piece.o · f)를 함께 주어, 그런 토막의 목표 모양을 문서에서 겹치는 자리에 놓게 한다.
 *
 * M30 · M2 · %로 끝난 뒤의 프로그램은 이동이 없으므로(컨트롤러가 거기서 멈춘다) 그 줄부터 다시 읽어 lowerOf로 넘긴다.
 */
import { sliceComp } from '../comp';
import { BREAK_PROGRAM, BREAK_ROW, BREAK_STOP, BREAK_WCS, FLAG_MACHINE_EST, FLAG_START_EST, MOVE_RAPID } from '../model';
import { cutBox, type SimBox } from '../sim/setup';
import { cutOf } from './shape-setup';
import type { NcPayload } from './protocol';

/** 고른 자리: 종류(BREAK_*, −1 = 줄 번호로 고름), 줄, 그 줄을 몇 번째 지날 때인가(0부터) */
export interface SplitAt {
  kind: number;
  line: number;
  nth: number;
}

/** 자리 하나: 그 뒤의 첫 이동(−1 = 다시 읽어야 하는 다음 프로그램), X · Y · Z를 모두 적은 다음의 이동(모르면 −1), 그 줄을 모두 몇 번 지나나, 주 프로그램에서 부른 줄(−1 = 주 프로그램 안) */
export interface SplitRow extends SplitAt {
  move: number;
  clear: number;
  of: number;
  call: number;
  /** 앞쪽의 마지막 절삭과 뒤쪽의 첫 절삭 */
  last: number;
  first: number;
}

type Moves = NcPayload['moves'];
const cuts = (m: Moves, i: number): boolean => m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST);

/** 줄 line을 지난 때마다의 첫 이동 */
function runsOf(m: Moves, line: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < m.count; i++) if (m.line[i] === line && (!i || m.line[i - 1] !== line)) out.push(i);
  return out;
}

/** 해석기가 적은 자리마다 */
function rowsOf(nc: NcPayload): SplitRow[] {
  const at = nc.breaks?.at ?? [];
  const seen = new Map<string, number>();
  const rows: SplitRow[] = [];
  for (let k = 0; k < at.length; k += BREAK_ROW) {
    const [kind, line, move, call, clear] = at.slice(k, k + BREAK_ROW) as [number, number, number, number, number];
    const key = `${kind} ${line}`;
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    rows.push({ kind, line, nth, move, clear, call, of: 0, last: -1, first: -1 });
  }
  for (const r of rows) r.of = seen.get(`${r.kind} ${r.line}`)!;
  return rows;
}

/**
 * 고를 만한 자리(지나는 차례): 앞과 뒤에 모두 절삭이 있는 것만. 사이에 절삭이 없는 자리들은 하나다 — 멈춤이 있으면 그것(M0 뒤의 G55), 없으면 먼저 나온 것.
 * 그 뒤에 M30으로 끝난 다음의 프로그램들
 */
export function splitRows(nc: NcPayload): SplitRow[] {
  const m = nc.moves;
  const out: SplitRow[] = [];
  let [i, last] = [0, -1];
  let same: SplitRow[] = [];
  const close = (first: number): void => {
    const r = same.find((x) => x.kind !== BREAK_WCS) ?? same[0];
    if (r && last >= 0) out.push({ ...r, last, first });
    same = [];
  };
  const pass = (to: number): void => {
    for (; i < to; i++)
      if (cuts(m, i)) {
        close(i);
        last = i;
      }
  };
  for (const r of rowsOf(nc)) {
    pass(Math.min(m.count, r.move));
    same.push(r);
  }
  pass(m.count);
  for (const line of nc.breaks?.next ?? []) if (last >= 0) out.push({ kind: BREAK_PROGRAM, line, nth: 0, move: -1, clear: -1, of: 1, call: -1, last, first: -1 });
  return out;
}

/** 줄 번호로 고른 자리. 그 줄에 이동이 없으면 이동이 있는 다음 줄이다(없으면 null) */
export function splitLine(nc: NcPayload, line: number, nth = 0): SplitRow | null {
  const m = nc.moves;
  // 그 줄이 멈춤이거나 좌표계를 바꾸는 줄이면 그 자리
  const own = rowsOf(nc).filter((r) => r.line === line);
  const hit = own.find((r) => r.kind === BREAK_STOP) ?? own[0];
  if (hit && !runsOf(m, line).length) {
    const list = own.filter((r) => r.kind === hit.kind);
    return { ...list[Math.min(nth, list.length - 1)]!, kind: -1, nth: Math.min(nth, list.length - 1), of: list.length };
  }
  let to = line;
  let runs = runsOf(m, line);
  if (!runs.length) {
    to = Infinity;
    for (let i = 0; i < m.count; i++) if (m.line[i]! > line && m.line[i]! < to) to = m.line[i]!;
    if (to === Infinity) return null;
    runs = runsOf(m, to);
  }
  const k = Math.min(nth, runs.length - 1);
  return { kind: -1, line: to, nth: k, move: runs[k]!, clear: -1, of: runs.length, call: -1, last: -1, first: -1 };
}

/** 이동 i가 든 줄로 고른 자리(그 줄을 여러 번 지나면 그 이동을 지날 때) */
export const splitMove = (nc: NcPayload, i: number): SplitRow | null => splitLine(nc, nc.moves.line[i]!, runsOf(nc.moves, nc.moves.line[i]!).filter((v) => v <= i).length - 1);

/** 고른 자리를 (다시 읽었을 수도 있는) 문서에서 찾는다. 없으면 null */
export function splitFind(nc: NcPayload, at: SplitAt): SplitRow | null {
  if (at.kind === BREAK_PROGRAM && nc.breaks?.next.includes(at.line)) return { ...at, move: -1, clear: -1, of: 1, call: -1, last: -1, first: -1 };
  const r = at.kind < 0 ? splitLine(nc, at.line, at.nth) : rowsOf(nc).find((x) => x.kind === at.kind && x.line === at.line && x.nth === at.nth);
  return r && r.line === at.line && r.nth === at.nth ? r : null;
}

/** 이동 from부터 to 앞까지의 자료. 다른 표(호 · 공구 · 글)는 그대로 가리킨다 */
function slice(nc: NcPayload, from: number, to: number): NcPayload {
  const { moves: m, breaks } = nc;
  const moves: Moves = { ...m, count: to - from };
  for (const k of ['kind', 'line', 'tool', 'feed', 'spindle', 'flags', 'wcs', 'modal', 'hNum', 'dNum', 'arc'] as const) moves[k] = m[k].subarray(from, to) as never;
  moves.points = m.points.subarray(from * 3, to * 3 + 3);
  // 이동 번호로 찾는 다른 표는 견주기가 쓰지 않는다
  const { dirs: _d, breaks: _b, seams: _s, cutBounds: _c, compRuns, bentArcs, stock, faces, ...rest } = nc;
  const out: NcPayload = { ...rest, moves };
  // 621차: 깎기가 옮긴 길을 셈하는 데 드는 표
  if (compRuns) {
    const own = sliceComp({ compRuns, bentArcs }, from, to);
    if (own.compRuns.length) out.compRuns = own.compRuns;
    if (own.bentArcs) out.bentArcs = own.bentArcs;
  } else if (bentArcs) out.bentArcs = sliceComp({ bentArcs }, from, to).bentArcs!;
  const cut = cutBox(moves, nc.arcs, 0);
  if (cut) out.cutBounds = cut;
  if (faces) {
    const runs = [...faces.move].map((v, k) => [Math.max(v, from), Math.min(faces.move[k + 1] ?? m.count, to), faces.face[k]!] as const).filter(([a, b]) => a < b);
    out.faces = { move: Int32Array.from(runs, (r) => r[0] - from), face: Int32Array.from(runs, (r) => r[2]), list: faces.list };
  }
  // 공작물: 이 구간에서 마지막으로 적은 것
  const all = breaks?.stock;
  const boxes = all ? Array.from({ length: all.length / 7 }, (_, k) => all.slice(k * 7, k * 7 + 7)) : [];
  const box = boxes.filter((b) => b[0]! >= from && (b[0]! < to || to === m.count)).pop();
  if (box) out.stock = { min: box.slice(1, 4) as SimBox['min'], max: box.slice(4) as SimBox['max'] };
  else if (stock && !all && !from) out.stock = stock;
  return out;
}

/** 597차: 나눈 토막. 토막의 좌표 = (문서의 좌표 − o) × f */
export interface Piece {
  nc: NcPayload;
  o: readonly number[];
  f: number;
}
const HERE = { o: [0, 0, 0], f: 1 } as const;

/** 이동 at부터의 첫 절삭이 쓰는 좌표계의 원점(화면의 좌표)과 단위. 적어 둔 것이 없으면 null */
export function originOf(nc: NcPayload, at = 0): { o: number[]; units: 'mm' | 'inch' } | null {
  const m = nc.moves;
  let first = at;
  while (first < m.count && !cuts(m, first)) first++;
  const base = nc.breaks?.base ?? [];
  let k = base.length - BREAK_ROW;
  while (k >= 0 && base[k]! > first) k -= BREAK_ROW;
  return k < 0 ? null : { o: base.slice(k + 1, k + 4), units: base[k + 4] ? 'inch' : 'mm' };
}

/** 뒤집어 물린 쪽: 잇는 급속을 깎지 않게 하고(joined = 뒤집지 않고 이어 깎으므로 그대로), 첫 절삭의 좌표계와 단위로 옮긴다. at = 문서에서 이 구간의 첫 이동 */
function lower(nc: NcPayload, whole: NcPayload, at: number, clear: number, joined = false): Piece {
  const m = nc.moves;
  const flags = m.flags.slice();
  const p = m.points;
  let left = joined ? 0 : 7;
  for (let i = 0; i < m.count && !joined && m.kind[i] === MOVE_RAPID && (clear < 0 ? left : i < clear - at); i++) {
    flags[i] = flags[i]! | FLAG_START_EST;
    for (let a = 0; a < 3; a++) if (p[i * 3 + a] !== p[i * 3 + 3 + a]) left &= ~(1 << a);
  }
  const out: NcPayload = { ...nc, moves: { ...m, flags } };
  const base = originOf(whole, at);
  if (!base) return { nc: out, ...HERE };
  const { o, units } = base;
  const f = units === nc.units ? 1 : units === 'inch' ? 1 / 25.4 : 25.4;
  if (f === 1 && !o.some((v) => v)) return { nc: out, ...HERE };
  // 옮기며 생긴 1e-14의 어긋남이 칸 가장자리를 바꾸지 않게 적은 값으로 다듬는다(sim/face.ts toFacePoint와 같게)
  const put = (v: number, a: number): number => Math.round((v - o[a]!) * f * 1e9) / 1e9;
  const points = (list: Float64Array): Float64Array => list.map((v, i) => put(v, i % 3));
  const box = (b: SimBox): SimBox => ({ min: b.min.map(put) as SimBox['min'], max: b.max.map(put) as SimBox['max'] });
  out.units = units;
  out.moves.points = points(p);
  out.arcs = { ...nc.arcs, center: points(nc.arcs.center) };
  out.tools = nc.tools.map((t) => (t.diameter === undefined ? t : { ...t, diameter: t.diameter * f }));
  if (nc.compRuns) out.compRuns = nc.compRuns.map((r) => ({ ...r, radius: r.radius * f, ...(r.delta ? { delta: r.delta * f } : {}) }));
  if (nc.bentArcs) out.bentArcs = { ...nc.bentArcs, center: points(nc.bentArcs.center) };
  if (nc.cutBounds) out.cutBounds = box(nc.cutBounds);
  if (nc.stock) out.stock = box(nc.stock);
  if (nc.faces) out.faces = { ...nc.faces, list: nc.faces.list.map((x) => ({ ...x, top: x.top * f, ...(x.frame ? { frame: x.frame.map((v, i) => (i < 9 ? v : put(v, i - 9))) } : {}) })) };
  return { nc: out, o, f };
}

/** 597차: 자리들(지나는 차례)에서 나눈 토막들(end를 주면 그 이동 앞까지). joined = 앞 토막에 뒤집지 않고 이어 깎는다 */
export function splitMany(nc: NcPayload, at: readonly (Pick<SplitRow, 'move' | 'clear'> & { joined?: boolean })[], end = nc.moves.count): Piece[] {
  const cut = cutOf(nc);
  const list = at.map(({ move, clear, joined }, k) => lower(slice(nc, move, at[k + 1]?.move ?? end), nc, move, clear, joined));
  // 줄마다의 알림은 이 문서의 정보 탭에 있다
  list.forEach((x, k) => (x.nc.warnItems = cut && k === at.length - 1 ? [{ ...cut, lines: [] }] : []));
  const upper = slice(nc, 0, at[0]!.move);
  upper.warnItems = nc.warnItems.filter((w) => w !== cut);
  return [{ nc: upper, ...HERE }, ...list];
}

/** 자리의 앞쪽과 뒤쪽(end를 주면 그 이동 앞까지) */
export const splitNc = (nc: NcPayload, at: Pick<SplitRow, 'move' | 'clear'>, end?: number): [NcPayload, NcPayload] => splitMany(nc, [at], end).map((x) => x.nc) as [NcPayload, NcPayload];

/**
 * 고른 자리에서 다음 자리까지만 깎아 본다: [뒤집어 깎을 뒤쪽(끝까지면 null — 이미 견줬다), 뒤집지 않고 이어 깎은 것].
 * 공구를 바꾸려고 멈춘 자리를 골랐으면 그 다음 공구는 아직 앞면을 깎는다 — 진짜 뒤집는 자리가 더 뒤에 있어도 이 구간만 보면 안다
 */
export function splitTrial(nc: NcPayload, at: Pick<SplitRow, 'move' | 'clear'>): [NcPayload | null, NcPayload] {
  const next = splitRows(nc).find((r) => r.move > at.move && r.last >= at.move);
  return next ? [splitNc(nc, at, next.move)[1], slice(nc, 0, next.move)] : [null, nc];
}

/** M30으로 끝난 다음의 프로그램(그 줄부터 다시 읽은 것). 공구 목록이 앞 프로그램에만 있으면 그 지름을 쓴다 — 같은 기계의 같은 번호다 */
export function lowerOf(nc: NcPayload, doc: NcPayload): NcPayload {
  const tools = nc.tools.map((t) => {
    const was = doc.tools.find((x) => x.number === t.number);
    return t.diameter !== undefined || was?.diameter === undefined ? t : { ...was, ...t, diameter: was.diameter };
  });
  return lower({ ...nc, tools }, nc, 0, 0).nc;
}

/** 절삭이 있나 */
export function hasCuts(nc: NcPayload): boolean {
  for (let i = 0; i < nc.moves.count; i++) if (cuts(nc.moves, i)) return true;
  return false;
}
