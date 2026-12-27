/**
 * 639차: 기울인 면의 이론 거칠기(순수 셈) — 면마다 그 면의 좌표에서는 공구가 똑바로 서 있으므로, 이동을 면의 좌표로 옮겨 finish-mill.ts에 그대로 묻는다.
 *
 * - **원호**: 화면의 좌표에서 기운 평면의 원호는 5도씩의 직선으로 나뉘어 있다(emitter.ts emitArcOut). 그대로 두면 오목한 벽을 곧은 벽으로 보아 실제보다 곱다고 하므로, 한 줄에서 나온 고른 조각들을 원호로 되살린다.
 * - **다른 면이 걷어 낸 데**: 자리를 서로 아는 면(whole.ts)끼리는, 이 면의 다듬지 않은 벽을 다른 면이 깎아 없앴는지 겉의 바로 안쪽 점을 그 면의 좌표로 옮겨 묻는다. 깎은 차례와는 상관없다(어느 쪽이 먼저든 남지 않는다).
 *   자리를 모르는 면(회전축만 돌린 면 · 작업 좌표계가 다른 면)은 그 면만 본다. 이미 없는 데를 거칠다고 할 수 있다.
 * - 깎는 동안 회전축이 도는 이동과 방향을 모르는 이동은 셈하지 않고 까닭(tilt)으로 남긴다.
 *
 * 일의 양: 면의 수 × 이동의 수 + 남은 겉에서 본 자리의 수 × 자리를 아는 면의 수.
 */
import { applyAffine, type Affine } from './affine';
import { addLack, noFinish, type FinishResult } from './finish';
import { millFinish, type MillFinish } from './finish-mill';
import { FLAG_MACHINE_EST, FLAG_OFF_WORK, FLAG_TOOL_TILT, MOVE_ARC, MOVE_FEED, MOVE_RAPID, type NcFaces } from './model';
import type { SimMoves } from './sim/engine';
import { faceAt, faceMoves, toFacePoint } from './sim/face';
import { prepareTool, type PreparedTool } from './sim/tool';
import { sweptOf } from './swept';

type Lined = SimMoves & { line: ArrayLike<number> };

/** 면 하나: 번호, 화면 → 면과 면 → 화면(적힌 좌표가 그대로 면의 좌표면 null), 그 면의 좌표로 적은 소재, 다른 면과의 자리를 아는가 */
export interface FinishSide {
  id: number;
  back: Affine | null;
  frame: Affine | null;
  stock: MillFinish['stock'];
  joined: boolean;
}

/** 조각이 꺾이는 각이 이 안이고 길이와 각이 고르면 한 원호에서 나온 것이다(라디안) */
const BEND = 0.12;
/** 고른 면의 이동만 남겨 그 면의 좌표로. 나뉜 원호는 첫 조각에 되살리고 나머지 조각은 뺀다 */
function sideMoves(m: Lined, faces: NcFaces, { id, back }: Pick<FinishSide, 'id' | 'back'>): SimMoves {
  const { flags } = faceMoves(m, faces, id);
  if (id) for (let i = 0; i < m.count; i++) flags[i] = flags[i]! & ~(FLAG_TOOL_TILT | FLAG_OFF_WORK);
  if (!back) return { ...m, flags };
  const points = new Float64Array((m.count + 1) * 3);
  const p = (i: number, a: number): number => points[i * 3 + a]!;
  for (let i = 0; i <= m.count; i++) toFacePoint(back, m.points[i * 3]!, m.points[i * 3 + 1]!, m.points[i * 3 + 2]!, points, i * 3);
  const kind = Uint8Array.from(m.kind);
  const arc = Int32Array.from(m.arc);
  const [center, plane, sweep]: number[][] = [Array.from(m.arcCenter), Array.from(m.arcPlane), Array.from(m.arcSweep)];
  /** 조각의 X · Y 길이와 가는 각, 높이의 차이 */
  const step = (i: number): [len: number, dir: number, up: number] => [Math.hypot(p(i, 3) - p(i, 0), p(i, 4) - p(i, 1)), Math.atan2(p(i, 4) - p(i, 1), p(i, 3) - p(i, 0)), p(i, 5) - p(i, 2)];
  const cut = (i: number): boolean => i < m.count && kind[i] === MOVE_FEED && !(flags[i]! & FLAG_MACHINE_EST);
  const turnOf = (a: number, b: number): number => ((((b - a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  for (let i = 0; i < m.count; i++) {
    if (!cut(i) || !cut(i + 1) || m.line[i] !== m.line[i + 1]) continue;
    const [len, dir, up] = step(i);
    const turn = turnOf(dir, step(i + 1)[1]);
    if (len < 1e-7 || Math.abs(turn) < 1e-4 || Math.abs(turn) > BEND) continue;
    let end = i + 1;
    for (let at = dir; cut(end) && m.line[end] === m.line[i]; end++) {
      const s = step(end);
      if (Math.abs(s[0] - len) > 1e-5 * len + 1e-7 || Math.abs(turnOf(at, s[1]) - turn) > 1e-5 || Math.abs(s[2] - up) > 1e-6) break;
      at = s[1];
    }
    if (end < i + 2) continue;
    // 조각의 길이 = 2R·sin(각 ÷ 2). 가운데는 조각의 왼쪽(왼쪽으로 돌면)에
    const far = len / 2 / Math.tan(Math.abs(turn) / 2);
    const [ux, uy] = [Math.cos(dir), Math.sin(dir)];
    const s = Math.sign(turn);
    const [x, y] = [(p(i, 0) + p(i, 3)) / 2 - s * uy * far, (p(i, 1) + p(i, 4)) / 2 + s * ux * far];
    arc[i] = plane.push(0) - 1;
    center.push(x, y, p(i, 2));
    sweep.push(turn * (end - i));
    kind[i] = MOVE_ARC;
    // 이동 i는 점 i에서 점 i + 1까지다: 사이의 점을 모두 원호의 끝으로
    for (let k = i + 1; k < end; k++) {
      flags[k] = flags[k]! | FLAG_MACHINE_EST;
      points.copyWithin(k * 3, end * 3, end * 3 + 3);
    }
    i = end - 1;
  }
  return { ...m, flags, kind, arc, points, arcCenter: Float64Array.from(center), arcPlane: Uint8Array.from(plane), arcSweep: Float64Array.from(sweep) };
}

/** 겉의 바로 안쪽 점을 볼 때의 여유 */
const OUT = 1e-6;
/** solid = 정한 소재(화면의 좌표). 어림한 소재면 null: 그 밖을 없는 살로 보지 않는다 */
export function* facesFinish(g: Omit<MillFinish, 'moves' | 'stock' | 'gone'> & { moves: Lined }, faces: NcFaces, sides: readonly FinishSide[], solid: MillFinish['stock'] | null): Generator<void, FinishResult> {
  const out = noFinish();
  const shapes = new Map<number, PreparedTool | null>();
  const shapeOf = (n: number): PreparedTool | null => {
    let s = shapes.get(n);
    if (s === undefined) shapes.set(n, (s = g.tools.has(n) ? prepareTool(g.tools.get(n)!.tool) : null));
    return s;
  };
  const eps = 0.005 * (g.inch ? 1 / 25.4 : 1);
  const all = [];
  for (const side of sides) {
    yield;
    const moves = sideMoves(g.moves, faces, side);
    const cuts = (i: number): boolean => moves.kind[i] !== MOVE_RAPID && !(moves.flags[i]! & FLAG_MACHINE_EST);
    const index = side.joined && sides.length > 1 ? yield* sweptOf(moves, { center: moves.arcCenter, plane: moves.arcPlane, sweep: moves.arcSweep }, shapeOf, eps, cuts) : null;
    all.push({ side, moves, index });
  }
  /** 면마다의 깎는 이동 수로 나눈 진행 */
  const share = all.map(({ moves: x }) => x.flags.reduce((n, f, i) => n + (i < x.count && x.kind[i] !== MOVE_RAPID && !(f & FLAG_MACHINE_EST) ? 1 : 0), 0));
  const whole = share.reduce((a, b) => a + b, 0);
  let done = 0;
  for (const [k, { side, moves }] of all.entries()) {
    const others = side.joined ? all.filter((o) => o.side !== side && o.index) : [];
    const [at, q] = [[0, 0, 0], [0, 0, 0]];
    const gone = (x: number, y: number, z: number): boolean => {
      if (side.frame) applyAffine(side.frame, [x, y, z], at);
      else [at[0], at[1], at[2]] = [x, y, z];
      if (side.joined && solid && at.some((v, k) => v < solid.min[k]! - OUT || v > solid.max[k]! + OUT)) return true;
      return others.some((o) => {
        if (o.side.back) applyAffine(o.side.back, at, q);
        else [q[0], q[1], q[2]] = [at[0]!, at[1]!, at[2]!];
        return o.index!.swept(q[0]!, q[1]!, q[2]!);
      });
    };
    const r = yield* millFinish({ ...g, moves, stock: side.stock, ...(side.joined ? { gone } : {}), say: (v) => g.say?.((done + share[k]! * v) / whole) });
    done += share[k]!;
    for (const [i, l] of r.spots) out.spots.set(i, l);
    for (const [why, l] of r.lacks) for (const i of l) addLack(out, why, i);
  }
  const m = g.moves;
  for (let i = 0; i < m.count; i++) if (m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST) && faceAt(faces, i) < 0) addLack(out, 'tilt', i);
  return out;
}
