/**
 * 597차: 물림의 목록 — 어느 쪽에서 깎는지, 목표 모양을 어디에 놓는지, 이 문서를 나눈 토막인지(순수 셈 — 화면은 target-ui.ts, 나누기는 split.ts).
 *
 * 목록(Turns)은 깎는 차례이고 null이 연 문서다(나눴으면 그 첫 토막). 연 문서가 깎는 쪽이 「위」다.
 *
 * | 물림 | 손대지 않았을 때 목표 모양을 놓는 자리 |
 * |---|---|
 * | 아래에서 깎는 것 가운데 처음 놓은 것 | 연 문서의 방향을 X축으로 뒤집어 그 프로그램의 소재 윗면 가운데(592차) |
 * | 연 문서와 같은 쪽 | 연 문서와 같은 자리 — 저마다 첫 절삭이 쓰는 작업 좌표계의 좌표로. 같은 쪽을 나눠 저장한 파일은 원점이 같다 |
 * | 아래의 둘째부터 | 처음 놓은 아래쪽 물림과 같은 자리(위와 같은 뜻으로) |
 * | 옆에서 깎는 것(599차) | 연 문서의 방향을 X축을 축으로 앞면이 위로 오게 세워 그 프로그램의 소재 윗면 가운데. 옆은 넷이라 같은 자리에 놓을 것은 사용자가 고른다(sameWay) |
 * | 앞 토막에서 뒤집지 않고 이어 깎는 토막 | 문서에서 겹치는 자리 — 좌표계가 바뀌었어도 그 원점의 차이를 안다. 나누지 않은 것과 답이 같다 |
 *
 * 601차: 더한 파일도 나눌 수 있다. 토막은 제 파일(sourceOf)의 물림이고, 위 표의 「토막」과 「앞 토막」은 모두 같은 파일 안의 것이다.
 *
 * | 파일을 나눈 뒤 | 하는 일 |
 * |---|---|
 * | 첫 토막 | 더한 물림 그대로다(쪽과 놓은 자리를 지킨다). 읽은 것 전부는 whole에 둔다 |
 * | 둘째부터 | 손대지 않았으면 그 파일의 앞 토막의 반대쪽. 옆을 깎는 파일이면 앞면 다음은 뒷면(back) |
 * | 차례 | 같은 파일의 토막끼리는 파일에 적힌 차례. 다른 파일의 물림과는 바꿀 수 있다 |
 * | 파일을 뺌 | 그 파일의 토막이 모두 빠진다. 토막 하나를 빼면 앞 토막에 이어진다 |
 */
import { FLAG_MACHINE_EST, FLAG_START_EST, MOVE_RAPID } from '../model';
import type { SimBox } from '../sim/setup';
import type { NcDoc } from './doc';
import type { Mixed } from './filetext';
import type { NcPayload } from './protocol';
import { seatsOf, shiftOf, sideSeatsOf, turnedPose, type How } from './seats';
import { CELLS, type Trial } from './turn-hint';
import { affine, ZERO3 } from '../affine';
import { gridFor } from '../sim/grid';
import type { ShapeInput } from '../sim/shape';
import type { StlLook } from '../sim/target';
import { sourceLine } from '../text';
import { flipped, goalSetup, poseOf, roughStock, tipped, type GoalPlace, type GoalReady, type GoalSeat, type Pose, type Rough, type ShapeDoc, type ShapeOptions } from './shape-setup';
import { originOf, splitFind, splitMany, type Piece, type SplitAt, type SplitRow } from './split';

/** 문서나 더한 파일을 나눈 자리와 그 줄의 글(다시 읽은 문서에서 같은 자리인지 본다), 줄 번호로 골랐으면 그 줄. sure = 뒤집지 않은 자리로 보여도 결과를 본다 */
export interface CutAt extends SplitAt {
  text: string;
  typed: number;
  of: number;
  sure: boolean;
  /** 그 파일의 이동(-1 = 다시 읽는 다음 프로그램) */
  move: number;
}

/** 더한 물림: 고른 파일이나 나눈 자리, 읽은 것(읽는 중이면 null), 놓는 값(fresh = 소재 윗면 가운데에 맞출 것) */
export interface Setup {
  files: File[];
  split: CutAt | null;
  /** 601차: 더한 파일을 나눈 토막이면 그 파일의 물림(없으면 연 문서의 토막이거나 파일 그대로다) */
  of?: Setup;
  /** 601차: 더한 파일에서 읽은 것 전부. 나눴으면 doc은 그 첫 토막이다 */
  whole?: ShapeDoc | null;
  /** 읽을 때마다 다른 번호 */
  no: number;
  title: string;
  job: NcDoc['job'];
  doc: ShapeDoc | null;
  error: Mixed | null;
  /** 아래에서 깎는다 */
  under: boolean;
  /** 599차: 옆에서 깎는다(under는 거짓). 어느 옆인지는 방향이 말한다 */
  across?: boolean;
  /** 601차: 처음 방향이 앞면이 아니라 뒷면이다(옆을 깎는 파일의 다음 토막) */
  back?: boolean;
  /** 깎는 쪽을 사용자가 정했다 */
  side?: boolean;
  /** 나눈 토막이 문서에서 옮겨진 것 */
  piece: Pick<Piece, 'o' | 'f'>;
  /** 놓는 자리를 따라가는 물림(null = 연 문서). undefined면 제 값(pose · shift)이다 */
  like?: Setup | null;
  pose: Pose;
  /** 방향을 손대지 않았다: 연 문서의 방향을 따라 뒤집는다 */
  follow: boolean;
  shift: number[];
  fresh: boolean;
  /** 601차: 놓는 법(없으면 소재 윗면 가운데) */
  how?: How;
  /** 옮길 거리를 사용자가 정했다 */
  seat?: boolean;
}
export type Turns = readonly (Setup | null)[];
/** 손대지 않은 물림(처음에는 아래에서 깎는다) */
export const newSetup = (of: Partial<Setup>): Setup => ({ files: [], split: null, no: 0, title: '', job: null, doc: null, error: null, under: true, piece: { o: [0, 0, 0], f: 1 }, pose: { up: 0, turn: 0 }, follow: true, shift: [0, 0, 0], fresh: true, ...of });
/** 자리 r에서 나눈다(typed = 치던 줄 — 그 줄에 이동이 없으면 r은 다음 줄이다) */
export const cutOn = (nc: NcPayload, r: SplitRow, typed = r.line): CutAt => ({ kind: r.kind, line: r.line, nth: r.nth, of: r.of, move: r.move, typed, text: sourceLine(nc.source, r.line), sure: false });

/** 연 문서의 놓는 값 */
export interface Lead {
  nc: NcPayload;
  pose: Pose;
  shift: readonly number[];
}
/** 목표 모양을 연 문서에 놓는 값. auto = 옮길 거리를 소재 윗면 가운데에 맞춘 것이고 손대지 않았다 */
export interface LeadSeat extends Pick<GoalPlace, 'unit' | 'tol'> {
  pose: Pose;
  shift: number[];
  fresh: boolean;
  auto: boolean;
}

/** 601차: 물림이 든 파일: 연 문서면 null, 더한 파일이면 그 파일의 물림 */
export const sourceOf = (s: Setup | null): Setup | null => (!s || s.of ? (s?.of ?? null) : s.split ? null : s);
/** 그 파일의 이동을 끊은 토막인가(다음 프로그램으로 다시 읽은 것은 아니다) */
const part = (s: Setup | null): boolean => !s?.split || s.split.move >= 0;
/** 나누기 전의 프로그램 */
const wholeOf = (s: Setup | null | undefined): NcPayload | null | undefined => (s?.whole ?? s?.doc)?.nc;
/** 따라가는 물림의 처음 */
const rootOf = (s: Setup | null): Setup | null => (s?.like ? rootOf(s.like) : s);
/** 같은 쪽에서 깎는다. 옆끼리는 같은 자리에 놓기로 한 것만 */
const sameSide = (a: Setup | null, b: Setup | null): boolean => (a?.across || b?.across ? !!a?.across && !!b?.across && rootOf(a) === rootOf(b) : !!a?.under === !!b?.under);

/** 뒤집지 않고 이어 깎는 같은 파일의 앞 토막(null = 연 문서의 첫 토막). 사이에 다른 쪽 물림이 끼었거나 토막이 아니면 undefined */
export function joinedTo(turns: Turns, s: Setup): Setup | null | undefined {
  if (!part(s)) return undefined;
  const from = sourceOf(s);
  for (let k = turns.indexOf(s) - 1; k >= 0 && sameSide(turns[k]!, s); k--) if (part(turns[k]!) && sourceOf(turns[k]!) === from) return turns[k]!;
  return undefined;
}

const inches = (nc: NcPayload | null | undefined): number => (nc?.units === 'inch' ? 25.4 : 1);
const tidy = (v: number): number => Math.round(v * 1e9) / 1e9 + 0;

/** 물림 s에서 목표 모양을 놓는 값(그 문서의 단위) */
export function placeOf(turns: Turns, s: Setup, lead: Lead): { pose: Pose; shift: number[] } {
  if (s.like === undefined) return { pose: s.pose, shift: s.shift };
  const units = inches(s.doc?.nc);
  const before = joinedTo(turns, s);
  if (before !== undefined) {
    // 앞 토막의 값 → 문서의 좌표 → 이 토막의 좌표
    const at = before ? placeOf(turns, before, lead) : lead;
    const { o, f } = before?.piece ?? { o: [0, 0, 0], f: 1 };
    return { pose: at.pose, shift: at.shift.map((v, a) => tidy((v / f + o[a]! - s.piece.o[a]!) * s.piece.f)) };
  }
  const { like } = s;
  /** 첫 절삭이 쓰는 좌표계의 원점(나눈 토막은 이미 그 좌표계의 좌표다) */
  const zero = (x: Setup | null, nc: NcPayload | null | undefined): readonly number[] => (!x?.split && nc && originOf(nc)?.o) || [0, 0, 0];
  const at = like ? placeOf(turns, like, lead) : lead;
  const from = zero(like, like ? wholeOf(like) : lead.nc);
  const to = zero(s, wholeOf(s));
  return { pose: at.pose, shift: at.shift.map((v, a) => tidy(((v - from[a]!) * inches(like ? like.doc?.nc : lead.nc)) / units + to[a]!)) };
}

/** 뒤집지 않고 이어 깎는 토막이면 그 처음 토막의 원점이 놓인 Z */
function datum(turns: Turns, s: Setup): { z0?: number } {
  let root: Setup | null = s;
  for (let x: Setup | null | undefined = s; x !== undefined; x = x && x.like !== undefined ? joinedTo(turns, x) : undefined) root = x;
  return root === s ? {} : { z0: ((root?.piece.o[2] ?? 0) - s.piece.o[2]!) * s.piece.f };
}

/** 견줄 준비에 넣을 물림들(읽은 것만)과 깎는 차례 */
export function placed(turns: Turns, lead: Lead): Required<Pick<GoalPlace, 'more' | 'seq'>> {
  const read = turns.filter((s): s is Setup => !!s?.doc);
  return {
    more: read.map((s) => ({ doc: s.doc!, ...placeOf(turns, s, lead), same: !s.under, ...(s.across ? { across: true } : {}), here: !!s.split && s.split.move < 0, ...datum(turns, s) })),
    seq: turns.flatMap((s) => (!s ? [0] : s.doc ? [read.indexOf(s) + 1] : [])),
  };
}

/** 물림 s의 놓는 자리를 손대지 않은 것으로: 같은 쪽에 이미 놓은 것이 있으면 그것을 따라간다 */
export function settleIn(turns: Turns, s: Setup, lead: Pose): void {
  const root = s.across ? undefined : s.under ? turns.find((x) => x && x !== s && x.under && x.like === undefined) : null;
  s.like = root;
  s.seat = false;
  if (root !== undefined) return;
  [s.pose, s.follow, s.shift, s.fresh] = [turnedFrom(lead, s), true, [0, 0, 0], true];
}

/** 연 문서의 방향에서 물림 s의 처음 방향 */
export const turnedFrom = (lead: Pose, s: Setup): Pose => (!s.across ? flipped(lead) : s.back ? flipped(tipped(lead)) : tipped(lead));

/** 599차: 물림 s와 같은 자리에 놓을 수 있는 것(null = 연 문서, 없으면 undefined). 옆이면 같은 면을 위로 올린, 제 자리에 놓인 것 */
export function sameWay(turns: Turns, s: Setup): Setup | null | undefined {
  if (s.across) return turns.find((x) => x !== s && x?.across && x.like === undefined && x.pose.up === s.pose.up);
  return turns.find((x) => x !== s && !x?.across && (x ? x.under && s.under && x.like === undefined : !s.under));
}

/** 물림 s를 그것과 같은 자리에 */
export function joinWay(turns: Turns, s: Setup, lead: Lead): void {
  const root = sameWay(turns, s);
  release(turns, s, lead);
  settleIn(turns, s, lead.pose);
  if (s.across && root) [s.like, s.seat] = [root, false];
}

/** 따라가던 자리를 제 값으로 */
export function takePlace(turns: Turns, s: Setup, lead: Lead): void {
  if (s.like === undefined) return;
  const { pose, shift } = placeOf(turns, s, lead);
  [s.pose, s.shift, s.like, s.follow, s.fresh, s.seat] = [pose, [...shift], undefined, false, false, true];
}

/** 옮길 거리를 손대지 않은 물림은 물림이 바뀔 때마다 소재 윗면 가운데에 다시 맞춘다 */
export function refit(turns: Turns): void {
  for (const s of turns) if (s && s.like === undefined && !s.seat) s.fresh = true;
}

/** 물림 s를 맞출 소재: 적은 것이 없으면 s를 따라가는 물림들까지 하나로 합친 프로그램처럼 어림한다 */
export function seatOf(turns: Turns, s: Setup, seats: readonly GoalSeat[]): GoalSeat {
  const read = turns.filter((x): x is Setup => !!x?.doc);
  const own = seats[read.indexOf(s)]!;
  if (own.given) return own;
  const units = s.doc!.nc!.units;
  const list = read.flatMap((x, k) => {
    const [g, f] = [seats[k]!, inches(x.doc!.nc) / inches(s.doc!.nc)];
    // 목표 모양을 같은 방향으로 놓으므로 그 상자의 구석끼리 겹친다
    const at = (b: SimBox): SimBox => ({ min: b.min.map((v, a) => (v - g.box.min[a]!) * f + own.box.min[a]!) as SimBox['min'], max: b.max.map((v, a) => (v - g.box.min[a]!) * f + own.box.min[a]!) as SimBox['max'] });
    return (x === s || x.like === s) && g.stock ? [{ g, f, at }] : [];
  });
  const written = list.find((x) => x.g.given);
  if (written) return { ...own, stock: written.at(written.g.stock!) };
  const rough = list.flatMap(({ g: { rough: r, box }, f, at }): Rough[] => (r ? [{ stock: at(r.stock), cut: r.cut && at(r.cut), z0: (r.z0 - box.min[2]) * f + own.box.min[2], r: r.r * f }] : []));
  return rough.length > 1 ? { ...own, stock: roughStock(rough, units) } : own;
}

/** 물림 s를 빼거나 쪽을 바꾸기 앞서: 이것을 따라가던 물림들이 놓인 자리를 지킨다 */
export function release(turns: Turns, s: Setup, lead: Lead): void {
  const [next, ...rest] = turns.filter((x): x is Setup => !!x && x.like === s);
  if (!next) return;
  takePlace(turns, next, lead);
  [next.follow, next.fresh, next.seat, next.how] = [s.follow, s.fresh, s.seat, s.how];
  for (const x of rest) x.like = next;
}

/** 같은 파일의 토막들을 지나는 차례로(다른 파일의 물림들 사이에서 맡은 자리는 그대로) */
export function inOrder(turns: Turns): (Setup | null)[] {
  const at = (s: Setup | null): number => (!s?.split ? -1 : s.split.move < 0 ? 1e15 + s.split.line : s.split.move);
  const parts = new Map<Setup | null, (Setup | null)[]>();
  for (const s of turns) parts.set(sourceOf(s), [...(parts.get(sourceOf(s)) ?? []), s]);
  for (const list of parts.values()) list.sort((a, b) => at(a) - at(b));
  return turns.map((s) => parts.get(sourceOf(s))!.shift()!);
}

/** 손대지 않은 토막은 같은 파일의 앞 토막의 반대쪽에서 깎는다고 본다. 자리를 어떤 차례로 눌러도 답이 같다 */
export function alternate(turns: Turns, lead: Lead): void {
  const last = new Map<Setup | null, Setup | null>();
  for (const s of turns) {
    const from = sourceOf(s);
    // 옆에서 깎는 토막은 위와 아래의 차례를 바꾸지 않는다
    if (s?.across && !from?.across) continue;
    const was = last.get(from);
    if (s?.split && !s.side && !s.seat && (s.follow || s.like !== undefined)) {
      const want = was?.across ? { under: false, across: true, back: !was.back } : { under: !was?.under, across: false, back: false };
      if (s.under !== want.under || !!s.across !== want.across || !!s.back !== want.back) {
        release(turns, s, lead);
        Object.assign(s, want);
        settleIn(turns, s, lead.pose);
      }
    }
    last.set(from, s);
  }
}

/** 옆의 물림과 차례를 바꿀 수 있나(같은 파일의 토막끼리는 파일에 적힌 차례다) */
export function canSwap(turns: Turns, k: number): boolean {
  const [a, b] = [turns[k], turns[k + 1]];
  return a !== undefined && b !== undefined && sourceOf(a) !== sourceOf(b);
}

/** 연 문서나 더한 파일(from) d를 나눈 토막들을 채운다. 자리의 차례로 다시 놓은 목록과 첫 토막(나누지 않았으면 null)을 돌려준다 */
export function carve(d: ShapeDoc, was: Turns, textOf: (line: number) => string, from: Setup | null = null): [(Setup | null)[], ShapeDoc | null] {
  const nc = d.nc!;
  const found = new Map<Setup, SplitRow>();
  for (const s of was) {
    if (!s?.split || sourceOf(s) !== from) continue;
    const r = splitFind(nc, s.split);
    if (!r || textOf(r.line) !== s.split.text) {
      s.error = ['다시 읽은 프로그램에서 나눈 자리를 찾지 못했습니다. 나눌 자리를 다시 고르십시오.'];
      continue;
    }
    s.split = { ...s.split, of: r.of, move: r.move };
    if (r.move >= 0) found.set(s, r);
  }
  const turns = inOrder(was);
  const rows = turns.flatMap((s): [Setup, SplitRow][] => (s && found.has(s) ? [[s, found.get(s)!]] : []));
  if (!rows.length) return [turns, null];
  const [upper, ...list] = splitMany(nc, rows.map(([s, r]) => ({ ...r, joined: s.like !== undefined && joinedTo(turns, s) !== undefined })));
  rows.forEach(([s], k) => {
    s.piece = { o: list[k]!.o, f: list[k]!.f };
    s.doc = { nc: list[k]!.nc, mpr: null, scene: d.scene };
  });
  return [turns, { nc: upper!.nc, mpr: null, scene: d.scene }];
}

/** 놓은 목표 모양의 윗면 가운데를 소재 윗면 가운데로 옮기는 거리 */
function centered(shift: readonly number[], { box, stock }: GoalSeat): number[] {
  const mid = (b: SimBox, a: number): number => (a < 2 ? (b.min[a]! + b.max[a]!) / 2 : b.max[2]);
  return shift.map((v, a) => Math.round((v + mid(stock!, a) - mid(box, a)) * 1e6) / 1e6);
}
/** 601차: 물림 s에서 목표 모양을 옮길 거리. lead = 연 문서, front = 거기서 놓은 목표 모양과 소재 */
function seated(s: Setup, own: GoalSeat, lead: NcPayload, at: LeadSeat, front: GoalSeat): number[] {
  const f = inches(lead) / inches(s.doc!.nc);
  const to = s.how ? shiftOf(frontOf(lead, at, front), s.pose, s.how).map((v) => v * f) : [NaN];
  // 소재로 잡은 원점인데 그사이 소재를 지웠으면 모른다
  return to.some(Number.isNaN) ? centered(s.shift, own) : to.map((v) => Math.round(v * 1e6) / 1e6);
}
/** 602차: 연 문서에 놓인 것(seats.ts) */
const frontOf = (nc: NcPayload, { pose, shift }: LeadSeat, { box, stock, given }: GoalSeat): Parameters<typeof shiftOf>[0] => ({ pose, shift, box, stock, given, zero: originOf(nc)?.o ?? ZERO3 });

/** 물림마다 목표 모양을 놓고 견줄 준비를 한다. 방향을 바꿨거나 새로 더한 것(fresh)은 소재 윗면 가운데에 놓고 그 값을 적는다. first = 연 문서를 나눴으면 첫 토막 */
export function seatAll(d: ShapeDoc, first: ShapeDoc | null, turns: Turns, at: LeadSeat, look: StlLook, o: ShapeOptions): GoalReady {
  const setup = (): GoalReady => goalSetup(first ?? d, look, { first, unit: at.unit, pose: at.pose, shift: at.shift, tol: at.tol, ...placed(turns, { nc: d.nc!, pose: at.pose, shift: at.shift }) }, o);
  const ready = setup();
  const lead = at.fresh && ready.stock;
  const read = turns.filter((s): s is Setup => !!s?.doc);
  const loose = read.flatMap((s, k) => ((g) => (s.fresh && s.like === undefined && g?.stock ? [[s, seatOf(turns, s, ready.more!)] as const] : []))(ready.more?.[k]));
  const was = at.shift;
  if (lead) [at.shift, at.fresh] = [centered(at.shift, ready), false];
  /** 연 문서에서 목표 모양을 옮긴 만큼 그 상자도 */
  const by = (v: number, a: number): number => v + at.shift[a]! - was[a]!;
  const front = lead ? { ...ready, box: { min: ready.box.min.map(by), max: ready.box.max.map(by) } as SimBox } : ready;
  for (const [s, g] of loose) [s.shift, s.fresh] = [seated(s, g, d.nc!, at, front), false];
  return lead || loose.length ? setup() : ready;
}

/** 601차: 연 문서를 자리들에서 나눠 앞 토막의 반대쪽에서 차례로 깎는 물림들. how = 처음 뒤집은 물림을 놓는 법. 604차: to = 옆으로 세운 것이 있으면 토막마다 놓는 법(null = 연 문서와 같은 쪽) */
export function cutTurns(nc: NcPayload, at: readonly SplitRow[], how: How, lead: Lead, to?: readonly (How | null)[]): (Setup | null)[] {
  const turns: (Setup | null)[] = [null];
  if (to) {
    const known = new Map<How, Setup>();
    at.forEach((r, k) => {
      const h = to[k] ?? null;
      const s = newSetup({ split: cutOn(nc, r), under: !!h && !h.side, across: !!h?.side, side: true });
      const like = h && known.get(h);
      if (!h || like) s.like = like;
      else {
        known.set(h, s);
        [s.pose, s.follow, s.how] = [h.side ?? turnedPose(lead.pose, h.turn), false, h];
      }
      turns.push(s);
    });
    return turns;
  }
  for (const r of at) {
    const s = newSetup({ split: cutOn(nc, r) });
    turns.push(s);
    settleIn(turns, s, lead.pose);
  }
  alternate(turns, lead);
  const [, low] = turns;
  if (low && how.turn) [low.pose, low.follow] = [turnedPose(lead.pose, how.turn), false];
  if (low) low.how = how;
  return turns;
}

/** 604차: 더한 물림이 있을 때 연 문서(null)나 더한 파일(s)을 그 하나만 놓고 보는 것. 목표 모양은 지금 놓인 자리 그대로 */
export interface Alone {
  d: ShapeDoc;
  on: LeadSeat;
  look: StlLook;
}
export function aloneOf(d: ShapeDoc, turns: Turns, s: Setup | null, at: LeadSeat, { more, ...look }: StlLook): Alone {
  if (!s) return { d, on: { ...at, shift: [...at.shift] }, look };
  const { pose, shift } = placeOf(turns, s, { nc: d.nc!, pose: at.pose, shift: at.shift });
  const box = more![turns.filter((x) => x?.doc).indexOf(s)]!;
  // 손대지 않은 자리는 소재 윗면 가운데에 맞춘 것이라, 나누면 소재의 어림과 함께 다시 맞춘다
  return { d: s.doc!, on: { unit: at.unit, tol: (at.tol * inches(d.nc)) / inches(s.doc!.nc), pose, shift: [...shift], fresh: false, auto: s.like === undefined && !s.seat && !s.how }, look: { ...look, min: box.min, max: box.max } };
}

/** 604차: 연 문서(null)나 더한 파일(from)에서, 그 하나만 놓고 깎아 본 물림들(cut)을 그 파일 바로 뒤에 끼운다. 놓은 자리는 깎아 본 그대로다. 돌려주는 것은 새 목록과 연 문서에서 옮길 거리(null이면 그대로) */
export function cutInto(turns: Turns, from: Setup | null, { turns: cut, on }: Pick<Trial, 'turns' | 'on'>, lead: Lead): { turns: (Setup | null)[]; shift: number[] | null } {
  // 같은 답으로 다시 나눌 수 있으므로(나누지 않기로 되돌린 뒤) 깎아 본 것은 그대로 두고 베낀 것을 끼운다
  const copy = new Map(cut.slice(1).map((s) => [s!, { ...s! }]));
  const pieces = [...copy.values()];
  for (const s of pieces) if (s.like) s.like = copy.get(s.like)!;
  if (from) {
    release(turns, from, lead);
    [from.pose, from.shift, from.like, from.follow, from.fresh, from.seat] = [on.pose, [...on.shift], undefined, false, false, true];
  }
  const up = poseOf(lead.pose).slice(6);
  for (const s of pieces) {
    s.side = true;
    if (from) s.of = from;
    if (s.like === null) s.like = from;
    if (s.like === undefined) [s.follow, s.fresh, s.seat, s.how] = [false, false, true, undefined];
    // 그 파일이 깎는 쪽을 위로 보고 나눈 것이라, 연 문서에서 보아 어느 쪽인지 다시 적는다
    const root = rootOf(s);
    const way = root ? poseOf(root.pose).slice(6).reduce((n, v, a) => n + v * up[a]!, 0) : 1;
    [s.under, s.across] = [way < -0.5, Math.abs(way) < 0.5];
  }
  const k = turns.indexOf(from);
  return { turns: [...turns.slice(0, k + 1), ...pieces, ...turns.slice(k + 1)], shift: from ? null : [...on.shift] };
}

/** 602차: 연 문서를 자리들(rows)에서 토막 내, 뒤집은 부품이 놓였을 만한 자리들에 대어 볼 것과 그 놓는 법들. 기울인 면이 있으면 토막마다 고르는 면이 다를 수 있어 null */
export function trySeats(nc: NcPayload, rows: readonly SplitRow[], g: GoalReady, seat: LeadSeat): { input: ShapeInput; hows: How[] } | null {
  if (nc.faces || !('input' in g.ready)) return null;
  const list = seatsOf(frontOf(nc, seat, g));
  const who = rows.map((r) => r.move);
  // 소재를 모르면 그 윗면이 원점일 수 있다. 앞쪽과 같은 높이에 놓은 것과 부품의 윗면에서 내려 본다. 드문 자리(변의 가운데)까지 내려 보면 우연히 맞는 것이 는다
  const slide = g.given ? [] : list.flatMap(({ how: { at: [x, y, z] } }, i) => ((z[0] === 'lead' || z[0] === 'part') && z[1] && (x[1] === 0.5) === (y[1] === 0.5) ? [i + 1] : []));
  const seats = { slide, zero: [0, ...who].map((m) => originOf(nc, m)?.o ?? ZERO3), to: [affine([1, 0, 0, 0, 1, 0, 0, 0, 1], ZERO3), ...list.map((x) => x.to)] };
  return { input: { ...g.ready.input, spec: gridFor(g.box, CELLS), who, seats }, hows: [...list, ...slide.map((i) => list[i - 1]!)].map((x) => x.how) };
}

/** 604차: trySeats와 같되 부품을 옆으로 세운 자리들. 자리가 네 배라 점은 반만 고른다 */
export function trySides(nc: NcPayload, rows: readonly SplitRow[], g: GoalReady, seat: LeadSeat): { input: ShapeInput; hows: How[] } | null {
  if (nc.faces || !('input' in g.ready)) return null;
  const list = sideSeatsOf(frontOf(nc, seat, g));
  const who = rows.map((r) => r.move);
  const seats = { slide: [], most: 64, zero: [0, ...who].map((m) => originOf(nc, m)?.o ?? ZERO3), to: [affine([1, 0, 0, 0, 1, 0, 0, 0, 1], ZERO3), ...list.map((x) => x.to)] };
  return { input: { ...g.ready.input, spec: gridFor(g.box, CELLS), who, seats }, hows: list.map((x) => x.how) };
}

/**
 * 601차: 그렇게 나눴을 때 첫 자리 뒤의 물림들만 깎아 볼 것. 나눌 수 없거나 견줄 수 없으면 null.
 * 첫 토막이 파먹은 것은 이미 견준 답에 있고, 토막이 파먹는 부피는 다른 토막과 상관없다. 놓는 자리는 모두 넣고 정한다
 */
export function tryCuts(d: ShapeDoc, at: readonly SplitRow[], how: How, seat: LeadSeat, look: StlLook, o: ShapeOptions, to?: readonly (How | null)[]): Trial | null {
  // 기울인 면이 있으면 토막마다 고르는 면이 다를 수 있다
  if (d.nc!.faces) return null;
  const on = { ...seat, shift: [...seat.shift], fresh: seat.fresh || seat.auto };
  const [turns, first] = carve(d, cutTurns(d.nc!, at, how, { nc: d.nc!, ...on }, to), (line) => sourceLine(d.nc!.source, line));
  const more = turns.slice(1) as Setup[];
  if (!first || more.some((s) => !s.doc)) return null;
  const { ready, more: seats } = seatAll(d, first, turns, on, { ...look, more: more.map((s) => boxFrom(look, on.pose, placeOf(turns, s, { nc: d.nc!, ...on }).pose)) }, o);
  if (!('input' in ready)) return null;
  const of = ready.setups?.map((x) => x.of) ?? [0, 1];
  // 606차: 어느 자리가 맞는지 부피를 견줄 뿐이라(화면에 보이는 답이 아니다) 점을 덜 놓고 그림을 만들지 않는다
  const input: ShapeInput = { ...ready.input, few: true, skip: 'mesh' };
  const sides = input.sides.filter((_, k) => of[k]);
  const through = more.some((s, k) => (s.doc!.nc!.cutBounds?.min[2] ?? -Infinity) <= (seats?.[k]?.box.min[2] ?? Infinity));
  return { input: { ...input, sides }, whole: input, through, turns, first, on, seat: more.map((s) => (s.like === undefined ? [s.pose.up, s.pose.turn, ...s.shift.map((v) => Math.round(v * 1e3))].join() : turns.indexOf(s.like))).join(' ') };
}

/** 601차: 연 문서의 이동 from부터 to 앞까지에 소재(정했거나 적은 것, 모르면 목표 모양의 둘레)를 깎을 만한 것이 하나도 없나(이동마다 담는 상자로 — 닿을 수도 있으면 닿은 것으로 본다. 목표 모양의 둘레는 날의 반지름만큼 더 떨어져야 한다: 외곽은 둘레를 스쳐 지난다) */
export function inAir({ moves: m, arcs }: NcPayload, { box, stock, given, ready }: GoalReady): (from: number, to: number) => boolean {
  const b = given ? stock! : box;
  const r = ('input' in ready ? ready.input.sides[0]!.tools.reduce((n, t) => Math.max(n, t.tool.r), 0) : 0) * (given ? 1 : 2);
  const p = m.points;
  const near = (i: number): boolean => {
    const [e, a] = [i * 3 + 3, m.arc[i]!];
    const s = m.flags[i]! & FLAG_START_EST ? e : i * 3;
    if (given && a < 0 && Math.min(p[s + 2]!, p[e + 2]!) >= b.max[2]) return false;
    return [0, 1].every((k) => {
      let [lo, hi] = [Math.min(p[s + k]!, p[e + k]!), Math.max(p[s + k]!, p[e + k]!)];
      if (a >= 0) {
        const c = arcs.center[a * 3 + k]!;
        const [x, y, z] = [0, 1, 2].map((q) => p[e + q]! - arcs.center[a * 3 + q]!) as [number, number, number];
        const R = Math.hypot(x, y, z);
        [lo, hi] = [Math.min(lo, c - R), Math.max(hi, c + R)];
      }
      return hi + r > b.min[k]! && lo - r < b.max[k]!;
    });
  };
  return (from, to) => {
    let cuts = 0;
    for (let i = from; i < to; i++) {
      if (m.kind[i] === MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST) continue;
      if (near(i)) return false;
      cuts++;
    }
    return cuts > 0;
  };
}

/** 방향 was로 돌려 잰 상자를 방향 now로 */
function boxFrom({ min, max }: StlLook, was: Pose, now: Pose): { min: number[]; max: number[] } {
  const [p, q] = [poseOf(was), poseOf(now)];
  const out = { min: [0, 0, 0], max: [0, 0, 0] };
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) {
      const v = [0, 1, 2].reduce((n, k) => n + q[r * 3 + k]! * p[c * 3 + k]!, 0);
      if (v) [out.min[r], out.max[r]] = v > 0 ? [min[c]!, max[c]!] : [-max[c]!, -min[c]!];
    }
  return out;
}
