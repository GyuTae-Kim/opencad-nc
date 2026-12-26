/**
 * 630차: 한 봉에서 여러 선반 프로그램을 이어 깎을 때의 모양(순수 셈 — src/join-lathe.ts가 쓴다).
 *
 * 토막(공구 하나가 깎는 이동들)을 차례대로 깎으며, 토막마다 걷어 낸 부피 · 급속이 소재에 닿은 줄 · 잘라 낸 자리를 적는다.
 * 두 차례를 이렇게 견준다: 토막마다 걷어 낸 부피와 닿은 줄이 같고 마지막 모양이 같으면, 어느 공구도 처음 차례와 다른 살을 만나지 않은 것이다.
 * 마지막 모양만으로는 모자란다: 앞의 부품이 붙은 채로 뒤 부품의 앞면을 깎아도 마지막 모양은 같다.
 *
 * 잘라 낸 조각은 봉에서 떨어지므로 그 자리에서 치운다. 그래서 다음 부품의 앞은 비어 있다.
 * 일의 양: 이동 수의 합(토막마다 제 이동만 본다) + 토막의 수 × 남은 모양의 꺾인 자리 수.
 */
import type { SimMoves } from './engine';
import { TurnEngine, type TurnStock, type TurnTool } from './turn';
import { FAR, SKIN_RAW, TurnSolid, type Slab } from './turn-solid';

/** 토막 하나: 봉의 자리로 옮긴 이동(이 토막의 것만) */
export interface TurnPiece {
  moves: SimMoves;
  /** 나사를 깎는 이동 [처음, 끝) 짝(이 토막의 번호) */
  threads: Int32Array;
  /** 보정을 켠 이동의 노즈 중심 경로(봉의 자리) */
  comp: { at: Int32Array; seg: Float64Array } | null;
  tools: { number: number; tool: TurnTool }[];
}
interface PieceFacts {
  volume: number;
  /** 급속이 소재에 닿은 이동(이 토막의 번호)과 깊이 */
  hits: { move: number; depth: number }[];
  /** 이 토막에서 봉이 끊어진 자리 [왼쪽, 오른쪽] */
  parted: [number, number] | null;
  /** 이 토막을 마친 봉의 앞 끝(끊은 조각을 치우기 앞 — 끊는 토막이면 다 깎은 부품의 앞면) */
  front: number;
  /** 끊은 뒤에 떨어져 나간 쪽을 깎은 이동(없으면 -1) */
  late: number;
  /** 치수를 몰라 깎지 않은 공구 */
  unknown: number[];
}
export interface TurnRun {
  pieces: PieceFacts[];
  solid: TurnSolid;
}

/** 살이 있는 데의 앞 끝(없으면 NaN) */
export function frontOf(solid: TurnSolid): number {
  let z = NaN;
  for (let s: Slab | null = solid.first; s; s = s.next) if (s.iv.length) z = s.z1;
  return z;
}

export function* runPieces(pieces: readonly TurnPiece[], stock: TurnStock, inch: boolean): Generator<void, TurnRun> {
  const tol = inch ? 0.0005 : 0.01;
  let solid = new TurnSolid(stock.back, stock.front, Math.max(0, stock.inner), stock.outer);
  const out: PieceFacts[] = [];
  for (const p of pieces) {
    const { count } = p.moves;
    const none = new Float32Array(count);
    const e = new TurnEngine({ moves: p.moves, speed: none, feed: none, jobs: Int32Array.of(0), threads: p.threads, tools: p.tools, stock, guess: true, comp: p.comp, tol, plain: true }, inch);
    e.solid = solid;
    // 한 걸음은 이동 하나씩이라 큰 토막에서도 화면이 멈추지 않는다
    for (let i = 0; i < count; ) {
      i = Math.min(count, i + 500);
      e.advance({ move: i, frac: 0 });
      yield;
    }
    const { facts } = e;
    const front = frontOf(e.solid);
    let parted: PieceFacts['parted'] = null;
    if (facts.parted) {
      const gap = e.solid.gap();
      parted = gap ?? [facts.parted.z, facts.parted.z];
      e.solid.carve({ z: [parted[0], FAR], a: [-FAR, -FAR], b: [FAR, FAR] }, SKIN_RAW);
      e.solid.bare = false;
    }
    solid = e.solid;
    const late = facts.hits.find((x) => x.what === 'late');
    out.push({ volume: facts.volume, hits: facts.hits.filter((x) => x.what === 'rapid').map(({ move, depth }) => ({ move, depth })), parted, front, late: late ? late.move : -1, unknown: facts.skips.size?.tools ?? [] });
    yield;
  }
  return { pieces: out, solid };
}

/** 두 모양이 다른 데의 가장 앞 Z(같으면 null). 두 쪽의 꺾인 자리 사이마다 두 끝에서 반지름을 견준다 */
export function solidsDiffer(a: TurnSolid, b: TurnSolid, tol: number): number | null {
  const cuts: number[] = [];
  for (const s of [a, b]) for (let q: Slab | null = s.first; q; q = q.next) cuts.push(q.z0, q.z1);
  cuts.sort((x, y) => x - y);
  let [p, q]: (Slab | null)[] = [a.first, b.first];
  let worst: number | null = null;
  for (let k = 0; k + 1 < cuts.length; k++) {
    const [l, r] = [cuts[k]!, cuts[k + 1]!];
    if (r - l <= tol) continue;
    const mid = (l + r) / 2;
    while (p && p.z1 <= mid) p = p.next;
    while (q && q.z1 <= mid) q = q.next;
    const at = (s: Slab | null, z: number): number[] => {
      if (!s || s.z0 > mid) return [];
      const t = (z - s.z0) / (s.z1 - s.z0);
      const v = Array.from({ length: s.iv.length / 2 }, (_, i) => s.iv[i * 2]! + (s.iv[i * 2 + 1]! - s.iv[i * 2]!) * t);
      // 두께가 없는 구간은 살이 아니다
      return v.flatMap((lo, i) => (i % 2 || v[i + 1]! - lo <= tol ? [] : [lo, v[i + 1]!]));
    };
    for (const z of [l + (r - l) * 0.01, r - (r - l) * 0.01]) {
      const [u, v] = [at(p, z), at(q, z)];
      if (u.length !== v.length || u.some((x, i) => Math.abs(x - v[i]!) > tol)) worst = r;
    }
  }
  return worst;
}
