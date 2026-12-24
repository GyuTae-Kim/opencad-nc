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
 */
import type { SimBox } from '../sim/setup';
import type { NcDoc } from './doc';
import type { Mixed } from './filetext';
import type { NcPayload } from './protocol';
import { flipped, roughStock, tipped, type GoalPlace, type GoalSeat, type Pose, type Rough, type ShapeDoc } from './shape-setup';
import { originOf, splitFind, splitMany, type Piece, type SplitAt, type SplitRow } from './split';

/** 이 문서를 나눈 자리와 그 줄의 글(다시 읽은 문서에서 같은 자리인지 본다), 줄 번호로 골랐으면 그 줄. sure = 뒤집지 않은 자리로 보여도 결과를 본다 */
export interface CutAt extends SplitAt {
  text: string;
  typed: number;
  of: number;
  sure: boolean;
  /** 이 문서의 이동(-1 = 다시 읽는 다음 프로그램) */
  move: number;
}

/** 더한 물림: 고른 파일이나 이 문서를 나눈 자리, 읽은 것(읽는 중이면 null), 놓는 값(fresh = 소재 윗면 가운데에 맞출 것) */
export interface Setup {
  files: File[];
  split: CutAt | null;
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
  /** 옮길 거리를 사용자가 정했다 */
  seat?: boolean;
}
export type Turns = readonly (Setup | null)[];

/** 연 문서의 놓는 값 */
export interface Lead {
  nc: NcPayload;
  pose: Pose;
  shift: readonly number[];
}

/** 연 문서의 토막인가(다음 프로그램으로 다시 읽은 것은 아니다) */
const part = (s: Setup | null): boolean => !s || (!!s.split && s.split.move >= 0);
/** 따라가는 물림의 처음 */
const rootOf = (s: Setup | null): Setup | null => (s?.like ? rootOf(s.like) : s);
/** 같은 쪽에서 깎는다. 옆끼리는 같은 자리에 놓기로 한 것만 */
const sameSide = (a: Setup | null, b: Setup | null): boolean => (a?.across || b?.across ? !!a?.across && !!b?.across && rootOf(a) === rootOf(b) : !!a?.under === !!b?.under);

/** 뒤집지 않고 이어 깎는 앞 토막(null = 연 문서의 첫 토막). 사이에 다른 쪽 물림이 끼었거나 토막이 아니면 undefined */
export function joinedTo(turns: Turns, s: Setup): Setup | null | undefined {
  if (!part(s)) return undefined;
  for (let k = turns.indexOf(s) - 1; k >= 0 && sameSide(turns[k]!, s); k--) if (part(turns[k]!)) return turns[k]!;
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
  const from = zero(like, like ? like.doc?.nc : lead.nc);
  const to = zero(s, s.doc?.nc);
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
export const turnedFrom = (lead: Pose, s: Setup): Pose => (s.across ? tipped(lead) : flipped(lead));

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
  [next.follow, next.fresh, next.seat] = [s.follow, s.fresh, s.seat];
  for (const x of rest) x.like = next;
}

/** 이 문서의 토막들을 지나는 차례로(파일로 더한 물림의 자리는 그대로) */
export function inOrder(turns: Turns): (Setup | null)[] {
  const from = (s: Setup | null): boolean => !s || !!s.split;
  const at = (s: Setup | null): number => (!s ? -1 : s.split!.move < 0 ? 1e15 + s.split!.line : s.split!.move);
  const parts = turns.filter(from).sort((a, b) => at(a) - at(b));
  return turns.map((s) => (from(s) ? parts.shift()! : s));
}

/** 손대지 않은 토막은 앞 토막의 반대쪽에서 깎는다고 본다. 자리를 어떤 차례로 눌러도 답이 같다 */
export function alternate(turns: Turns, lead: Lead): void {
  let under = false;
  for (const s of turns) {
    // 옆에서 깎는 토막은 위와 아래의 차례를 바꾸지 않는다
    if (!s?.split || s.across) continue;
    if (!s.side && !s.seat && (s.follow || s.like !== undefined) && s.under === under) {
      release(turns, s, lead);
      s.under = !under;
      settleIn(turns, s, lead.pose);
    }
    under = s.under;
  }
}

/** 옆의 물림과 차례를 바꿀 수 있나(이 문서의 토막끼리는 파일에 적힌 차례다) */
export function canSwap(turns: Turns, k: number): boolean {
  const [a, b] = [turns[k], turns[k + 1]];
  return a !== undefined && b !== undefined && !((!a || a.split) && (!b || b.split));
}

/** 이 문서를 나눈 토막들을 채운다. 자리의 차례로 다시 놓은 목록과 첫 토막(나누지 않았으면 null)을 돌려준다 */
export function carve(d: ShapeDoc, was: Turns, textOf: (line: number) => string): [(Setup | null)[], ShapeDoc | null] {
  const nc = d.nc!;
  const found = new Map<Setup, SplitRow>();
  for (const s of was) {
    if (!s?.split) continue;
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
