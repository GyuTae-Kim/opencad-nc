/** 642차: 프로그램이 깎는 범위와, 소재의 토막이 그보다 작은 데(순수 함수 — 공구 준비표가 프로그램마다 재고 소재 고르기 buy-ui.ts가 쓴다). 길이는 mm다 */
import type { Piece } from '../buy';
import { FLAG_MACHINE_EST, FLAG_START_EST, MOVE_DRILL, MOVE_RAPID } from '../model';
import { oneSeat, seatsOf } from '../seats';
import { barWork, type BarWork } from '../bar-work';
import { turnToolRows, type TurnToolTable } from '../sim/turn-setup';
import { sourceLine } from '../text';
import type { NcPayload } from './protocol';

export const INCH = 25.4;

/** 프로그램 하나가 말하는 것(mm). size = 밀링: 공구 가운데가 옆으로 가는 X · Y의 폭과, 가장 높은 옆 깎기에서 가장 깊은 데까지. 선반: 깎는 가장 큰 지름과 길이 */
export interface Span {
  lathe: boolean;
  size: number[];
  /** 구멍의 가운데들이 벌어진 X · Y(구멍이 없으면 null). 구멍은 늘 부품 안에 있다 — 옆으로 가는 길은 소재 밖까지 나간다(정면 가공 · 들어가고 나오는 길) */
  holes: number[] | null;
  /** 파일이 적은 소재의 크기. 선반: [바깥지름, (관이면 안지름,) 길이] */
  stock: number[] | null;
  /** 655차: 선반이 봉에서 잘라 떨구는 부품 하나(없으면 null, 여러 개를 자르면 'many') */
  bar?: BarWork | 'many' | null;
}
/** 기울인 면이 있거나 깎는 이동이 없으면 null. turning = 선반 공구에 넣어 둔 값 */
export function spanOf(nc: NcPayload, turning: TurnToolTable = {}): Span | null {
  // 645차: 여러 자리에 놓은 파일은 부품 하나의 크기를 말한다. 자리마다 다르면 축마다 가장 큰 것
  const l = seatsOf(nc);
  if (l) {
    const each = l.list.flatMap((s, k) => (s.box ? (spanOf(oneSeat(nc, k)) ?? []) : []));
    const most = (f: (s: Span) => number[] | null): number[] | null => each.reduce<number[] | null>((v, s) => ((x) => (x ? x.map((n, a) => Math.max(n, v?.[a] ?? 0)) : v))(f(s)), null);
    return each.length ? { lathe: false, size: most((s) => s.size)!, holes: most((s) => s.holes), stock: most((s) => s.stock) } : null;
  }
  const { moves: m, cutBounds: b } = nc;
  if (!b || nc.faces) return null;
  const f = nc.units === 'inch' ? INCH : 1;
  const est = FLAG_MACHINE_EST | FLAG_START_EST;
  let [high, low, face] = [-Infinity, Infinity, -Infinity];
  const hole = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.count; i++) {
    if (m.kind[i] === MOVE_RAPID || m.flags[i]! & est) continue;
    const [x0, y0, z0, x1, y1, z1] = [0, 1, 2, 3, 4, 5].map((k) => m.points[i * 3 + k]!) as [number, number, number, number, number, number];
    low = Math.min(low, z1);
    const flat = Math.abs(z1 - z0) < 1e-6;
    if (m.kind[i] === MOVE_DRILL) [hole[0], hole[1], hole[2], hole[3]] = [Math.min(hole[0]!, x1), Math.min(hole[1]!, y1), Math.max(hole[2]!, x1), Math.max(hole[3]!, y1)];
    else if (flat && (Math.abs(x1 - x0) > 1e-6 || Math.abs(y1 - y0) > 1e-6)) high = Math.max(high, z1);
    if (flat && Math.abs(x1 - x0) > 1e-6) face = Math.max(face, z1);
  }
  const s = nc.stock;
  const stock = s ? s.max.map((v, k) => (v - s.min[k]!) * f) : null;
  if (nc.lathe) return { lathe: true, size: [2 * b.max[0] * f, ((face > -Infinity ? face : b.max[2]) - b.min[2]) * f], holes: null, stock: s && !s.left ? [2 * s.max[0] * f, ...(s.bore ? [2 * s.bore * f] : []), (s.max[2] - s.min[2]) * f] : null, bar: barWork(nc, turnToolRows(nc, (i) => sourceLine(nc.source, i), nc.source.lineCount, turning)) };
  return { lathe: false, size: [(b.max[0] - b.min[0]) * f, (b.max[1] - b.min[1]) * f, high > -Infinity ? Math.max(0, high - low) * f : 0], holes: hole[2]! > -Infinity ? [(hole[2]! - hole[0]!) * f, (hole[3]! - hole[1]!) * f] : null, stock: stock && stock.every((v) => v > 0) ? stock : null };
}

export type Tight = { what: 'deep' | 'long' | 'holes' | 'stock'; axis: number; have: number; need: number };
/** 토막이 프로그램에 견줘 작은 데 */
export function tightOf(piece: Piece, s: Span): Tight[] {
  const out: Tight[] = [];
  const tol = 0.01;
  if (s.lathe) {
    if (piece.shape !== 'box' && s.size[1]! > piece.size.at(-1)! + tol) out.push({ what: 'long', axis: 2, have: piece.size.at(-1)!, need: s.size[1]! });
    return out;
  }
  if (piece.shape !== 'box') {
    // 판에서 딴 둥근 소재: 축이 Z다
    if (s.size[2]! > piece.size.at(-1)! + tol) out.push({ what: 'deep', axis: 2, have: piece.size.at(-1)!, need: s.size[2]! });
    return out;
  }
  if (s.size[2]! > piece.size[2]! + tol) out.push({ what: 'deep', axis: 2, have: piece.size[2]!, need: s.size[2]! });
  if (s.holes) for (const a of [0, 1]) if (s.holes[a]! > piece.size[a]! + tol) out.push({ what: 'holes', axis: a, have: piece.size[a]!, need: s.holes[a]! });
  if (s.stock) for (const a of [0, 1, 2]) if (s.stock[a]! > piece.size[a]! + tol) out.push({ what: 'stock', axis: a, have: piece.size[a]!, need: s.stock[a]! });
  return out;
}
