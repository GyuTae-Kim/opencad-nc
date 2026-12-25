/**
 * 면(공구 방향) 하나만 깎기(582차): 해석기가 적은 면 기록(model.ts NcFaces)에서 고를 면을 뽑고, 그 면의 이동만 남긴 표시와 화면 → 면 변환을 만든다.
 *
 * 높이 지도는 칸마다 윗면 높이 하나라 공구 축이 하나인 이동만 담을 수 있다. 그래서 고른 면 하나만 깎고, 나머지는 세어 알린다.
 * 610차: 다 깎은 모양은 면마다 남은 것의 겹친 데라, 끝까지 깎은 높이 지도들을 겹쳐 따로 보인다(whole.ts).
 */
import { FLAG_MACHINE_EST, MOVE_RAPID, type NcFace, type NcFaces } from '../model';
import { invertAffine, type Affine } from '../affine';
import type { SimMoveData, SimSkip } from './setup';

/** 절삭 이동이 있는 면: 번호(NcFaces.list), 그 면, 절삭 이동 수, 첫 절삭 이동 */
export interface FaceRow {
  id: number;
  face: NcFace;
  cuts: number;
  move: number;
}

const cuts = (m: SimMoveData, i: number): boolean => m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST);

/** 구간마다 부른다: 이동 [from, to)의 면 id */
function eachRun(faces: NcFaces, count: number, run: (from: number, to: number, id: number) => void): void {
  const { move, face } = faces;
  for (let k = 0; k < move.length; k++) run(move[k]!, Math.min(count, move[k + 1] ?? count), face[k]!);
}

/** 면마다의 절삭(처음 나온 차례)과 어느 면에도 넣지 못한 절삭 이동 수 */
export function faceRows(m: SimMoveData, faces: NcFaces): { rows: FaceRow[]; loose: number } {
  const by = new Map<number, FaceRow>();
  let loose = 0;
  eachRun(faces, m.count, (from, to, id) => {
    for (let i = from; i < to; i++) {
      if (!cuts(m, i)) continue;
      const r = by.get(id);
      if (id < 0) loose++;
      else if (r) r.cuts++;
      else by.set(id, { id, face: faces.list[id]!, cuts: 1, move: i });
    }
  });
  return { rows: [...by.values()], loose };
}

/** 처음 고르는 면: 똑바로 선 면, 없으면 절삭 이동이 가장 많은 면(같으면 먼저 나온 것) */
export function firstFace(rows: readonly FaceRow[]): FaceRow | undefined {
  return rows.find((r) => r.id === 0) ?? rows.reduce<FaceRow | undefined>((a, r) => (!a || r.cuts > a.cuts ? r : a), undefined);
}

/** 고른 면이 아닌 이동을 건너뛰게(기계 좌표 쪽 추정 이동처럼) 표시한 사본과, 깎지 않는 절삭 이동(없으면 null) */
export function faceMoves(m: SimMoveData & { line: ArrayLike<number> }, faces: NcFaces, id: number): { flags: Uint16Array; skip: SimSkip | null } {
  const flags = m.flags.slice();
  let skip: SimSkip | null = null;
  eachRun(faces, m.count, (from, to, f) => {
    if (f === id) return;
    for (let i = from; i < to; i++) {
      if (cuts(m, i)) {
        skip ??= { count: 0, move: i, line: m.line[i]! };
        skip.count++;
      }
      flags[i] = flags[i]! | FLAG_MACHINE_EST;
    }
  });
  return { flags, skip };
}

/** 610차: 고른 면들의 이동만 남긴 표시(faceMoves와 같은 표시) */
export function faceFlags(flags: Uint16Array, faces: NcFaces, count: number, keep: (id: number) => boolean): Uint16Array {
  const out = flags.slice();
  eachRun(faces, count, (from, to, f) => {
    if (!keep(f)) for (let i = from; i < to; i++) out[i] = out[i]! | FLAG_MACHINE_EST;
  });
  return out;
}

/** 611차: 고른 면들의 첫 절삭 이동(없으면 Infinity). 어느 면에도 넣지 못한 이동은 -1로 묻는다 */
export function firstCut(m: SimMoveData, faces: NcFaces, pick: (id: number) => boolean): number {
  let first = Infinity;
  eachRun(faces, m.count, (from, to, f) => {
    for (let i = from; first === Infinity && pick(f) && i < to; i++) if (cuts(m, i)) first = i;
  });
  return first;
}

/** 611차: 이동 i의 면 번호 */
export function faceAt({ move, face }: NcFaces, i: number): number {
  let lo = 0;
  let hi = move.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (move[mid]! <= i) lo = mid;
    else hi = mid - 1;
  }
  return face[lo]!;
}

/** 화면 → 면 변환(적힌 좌표가 그대로 면의 좌표면 null) */
export const faceBack = (f: NcFace): Affine | null => (f.frame ? invertAffine(Float64Array.from(f.frame)) : null);

/** 변환 b를 지난 점을 out[o]부터. 소수 아홉째 자리로 다듬어 적은 값으로 돌아온다 — 변환을 거치며 생긴 1e-14의 어긋남이 칸 가장자리를 바꾸지 않게 */
export function toFacePoint(b: ArrayLike<number>, x: number, y: number, z: number, out: number[] | Float64Array, o = 0): void {
  for (let k = 0; k < 3; k++) {
    const v = b[k * 3]! * x + b[k * 3 + 1]! * y + b[k * 3 + 2]! * z + b[9 + k]!;
    out[o + k] = Math.round(v * 1e9) / 1e9;
  }
}

/** 면 → 화면 변환을 뷰어의 4×4 행렬(열 우선)로 */
export function faceMatrix(frame: ArrayLike<number>): Float64Array {
  const f = frame;
  return Float64Array.from([f[0]!, f[3]!, f[6]!, 0, f[1]!, f[4]!, f[7]!, 0, f[2]!, f[5]!, f[8]!, 0, f[9]!, f[10]!, f[11]!, 1]);
}
