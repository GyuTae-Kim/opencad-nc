/**
 * 602차: 뒤집어 물린 부품이 놓였을 만한 자리들(순수 셈 — 대어 보는 것은 sim/seat-fit.ts, 고르는 것은 turn-hint.ts).
 *
 * 원점을 어디에 잡았는지는 글에 없지만 아무 데나 잡지는 않는다:
 *
 * | 축 | 원점이 놓였을 만한 데 |
 * |---|---|
 * | X · Y | 부품이나 (적혀 있으면) 소재의 작은 쪽 끝 · 가운데 · 큰 쪽 끝, 연 문서의 원점이 놓인 바로 그 점, 앞쪽과 같은 좌표에 부품이나 소재의 작은 쪽 구석이 오는 자리(바이스 턱과 멈춤쇠) |
 * | Z | 부품이나 소재의 윗면 · 아랫면, 앞쪽과 같은 좌표에 그 윗면이나 아랫면이 오는 자리(받침의 높이가 같음) |
 *
 * X와 Y는 같은 것으로 잡는다(부품이나 소재의 아홉 점은 어느 것이나). 위에서 보아 90°씩 돌린 네 방향마다 한다.
 *
 * 604차: 옆으로 세운 물림(sideSeatsOf)도 같은 데에 원점을 잡는다. 옆면이 넷이고 저마다 네 방향이라 네 배가 된다 — 위와 아래로 풀리지 않는 토막이 있을 때만 대어 본다.
 */
import { affine, type Affine } from '../affine';
import type { SimBox } from '../sim/setup';
import { flipped, poseOf, type Pose } from './shape-setup';

/** 축마다 원점을 잡은 데: 'part' · 'raw' = 부품 · 소재의 끝(0 · 1)이나 가운데(0.5)가 원점, 'lead' · 'level' = 부품 · 소재의 그 끝이 앞쪽과 같은 좌표, 'body' = 앞쪽의 원점이 놓인 점 */
type Anchor = readonly ['lead' | 'level' | 'part' | 'raw' | 'body', number];
/** 처음 뒤집은 물림에서 목표 모양을 놓는 법 */
export interface How {
  /** X축을 축으로 뒤집고 위에서 보아 90°씩 더 돌리는 수(2 = Y축을 축으로 뒤집은 것) */
  turn: number;
  at: readonly [Anchor, Anchor, Anchor];
  /** 그보다 이만큼 아래(연 문서의 단위): 모르는 소재의 윗면이 원점일 때 */
  drop?: number;
  /** 604차: 옆으로 세운 물림이면 목표 모양의 방향(turn은 보지 않는다) */
  side?: Pose;
}
/** 연 문서에 놓은 목표 모양: 방향 · 옮긴 거리, 그 상자와 소재, 작업 좌표계의 원점 */
export interface Front {
  pose: Pose;
  shift: readonly number[];
  box: SimBox;
  stock: SimBox | null;
  given: boolean;
  zero: readonly number[];
}

type XY = readonly [Anchor, Anchor];
const ENDS = [0, 0.5, 1] as const;
/** 두 축의 쌍(흔한 것부터). 부품이나 소재의 아홉 점은 어느 것이나 */
const PAIRS: readonly XY[] = [
  ...(['lead', 'part', 'raw', 'level', 'body'] as const).map((of): XY => [[of, 0], [of, 0]]),
  ...(['part', 'raw'] as const).map((of): XY => [[of, 0.5], [of, 0.5]]),
  ...(['part', 'raw'] as const).flatMap((of) => ENDS.flatMap((x) => ENDS.map((y): XY => [[of, x], [of, y]]))),
];
const HIGH: readonly Anchor[] = [['lead', 1], ['part', 1], ['raw', 1], ['level', 1], ['level', 0], ['lead', 0], ['part', 0], ['raw', 0]];
const TURNS = [0, 2, 1, 3] as const;

/** 뒤집은 물림의 방향 */
export const turnedPose = (lead: Pose, turn: number): Pose => ((p) => ({ ...p, turn: (p.turn + turn) % 4 }))(flipped(lead));

/** 뒤집은 물림에서 목표 모양이 pose로 놓였고 원점이 at이면 옮길 거리(그 물림의 작업 좌표계, 연 문서의 단위). 소재를 모르면 소재로 잡은 축은 NaN */
export function shiftOf(f: Front, pose: Pose, { at, drop = 0 }: Pick<How, 'at' | 'drop'>): number[] {
  const [a, b] = [poseOf(pose), poseOf(f.pose)];
  /** 앞쪽의 좌표 → 뒤집은 물림의 방향(옮기기 전) */
  const turn = (p: readonly number[]): number[] => [0, 1, 2].map((r) => [0, 1, 2].reduce((n, k) => n + [0, 1, 2].reduce((m, c) => m + a[r * 3 + c]! * b[k * 3 + c]!, 0) * (p[k]! - f.shift[k]!), 0));
  const boxAt = (s: SimBox): [number[], number[]] => {
    const [p, q] = [turn(s.min), turn(s.max)];
    return [p.map((v, k) => Math.min(v, q[k]!)), p.map((v, k) => Math.max(v, q[k]!))];
  };
  const part = boxAt(f.box);
  const raw = f.given ? boxAt(f.stock!) : null;
  const zero = turn(f.zero);
  return at.map(([of, p], k) => {
    const own = of === 'raw' || of === 'level' ? raw : part;
    if (!own) return NaN;
    const v = own[0][k]! + (own[1][k]! - own[0][k]!) * p;
    const down = k === 2 ? drop : 0;
    if (of === 'part' || of === 'raw') return 0 - v - down;
    if (of === 'body') return 0 - zero[k]!;
    // 앞쪽에서 그 끝이 놓인 좌표에
    const lead = of === 'lead' ? f.box : f.stock!;
    return (p ? lead.max : lead.min)[k]! - f.zero[k]! - v - down;
  });
}

/** 뒤집은 물림이 놓였을 만한 자리들(흔한 것부터): 놓는 법과, 그 물림의 작업 좌표계 → 앞쪽의 좌표. 값이 같은 것은 하나만 */
export const seatsOf = (f: Front): Place[] => TURNS.flatMap((turn) => placesOf(f, turnedPose(f.pose, turn), { turn }));
/** 604차: 옆으로 세운 물림의 것 */
export function sideSeatsOf(f: Front): Place[] {
  const up = poseOf(f.pose).slice(6);
  return [0, 1, 2, 3, 4, 5].flatMap((k) => (poseOf({ up: k, turn: 0 }).slice(6).some((v, a) => v * up[a]!) ? [] : TURNS.flatMap((turn) => placesOf(f, { up: k, turn }, { turn: 0, side: { up: k, turn } }))));
}
export interface Place {
  how: How;
  to: Affine;
}
function placesOf(f: Front, pose: Pose, as: Pick<How, 'turn' | 'side'>): Place[] {
  const out: Place[] = [];
  const [a, b] = [poseOf(pose), poseOf(f.pose)];
  /** 돌려놓기(shiftOf의 거꾸로) */
  const back = [0, 1, 2].flatMap((k) => [0, 1, 2].map((r) => [0, 1, 2].reduce((m, c) => m + a[r * 3 + c]! * b[k * 3 + c]!, 0)));
  const seen = new Set<string>();
  for (const xy of PAIRS)
    for (const z of HIGH) {
      const at: How['at'] = [...xy, z];
      const s = shiftOf(f, pose, { at });
      const key = s.map((v) => Math.round(v * 1e4)).join();
      if (s.some(Number.isNaN) || seen.has(key)) continue;
      seen.add(key);
      out.push({ how: { ...as, at }, to: affine(back, [0, 1, 2].map((k) => f.shift[k]! - [0, 1, 2].reduce((n, r) => n + back[k * 3 + r]! * s[r]!, 0))) });
    }
  return out;
}
