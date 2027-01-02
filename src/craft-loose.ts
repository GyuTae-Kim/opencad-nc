/**
 * 649차: 부품이나 조각을 소재에서 떼어 내는 가공과, 그 뒤에 떨어진 것에 닿는 가공들(순수 셈 — 화면의 붉은 말은 src/app/craft-ui.ts). 떨어진 것을 깎으면 날에 걸려 튄다.
 *
 * | 소재의 바닥까지 가는 가공 | 떨어지는 것(what) |
 * |---|---|
 * | 바깥 둘레(네모 · 둥근 · 도면), 붙임살 없이 | 부품(part): 윤곽에 남길 살을 더한 것 |
 * | 도면의 포켓 | 남긴 섬(isle) |
 * | 도면의 포켓, 벽을 따라 한 줄로 붙임살 없이 | 가운데의 조각(slug): 벽에서 남길 살과 공구 지름보다 안쪽 |
 * | 홈 깎기(658차): 트인 두 끝 사이로 바닥까지 | 도면의 선과 같다 |
 * | 도면의 선 | 선이 닫혔거나 스스로 만나거나, 이미 뚫린 데와 두 번 만나면 조각(piece). 어느 쪽이 떨어지는지 모르므로 뒤의 가공을 모두 센다 |
 *
 * **닿는가**: 뒤의 가공이 깎는 길에서 공구의 원이 떨어진 것에 닿거나 스친다(0.01 mm 안). 그 윗면보다 높은 이동과 급속은 보지 않는다.
 * 곁을 지나기만 하는 것, 이미 뚫린 홈 안만 지나는 것은 세지 않는다.
 *
 * 일의 양: 떼어 내는 가공마다 뒤의 이동 수 × 곁의 토막 수. 윤곽의 네모에 들지 않는 이동은 바로 지난다.
 */
import { drawn, drills, inside, lowOf, ring, shapeOf, stockShape, type CraftCut, type CraftJob, type CraftPart } from './craft';
import { Walls, deepest, holds, tracks } from './craft-draw';
import { boxOf, windingOf } from './outline';
import { arcEdge, distanceTo, lengthOf, lineEdge, meets, pointAt, type Edge } from './rest-curve';

export interface Parted {
  part: number;
  what: 'part' | 'isle' | 'slug' | 'piece';
  /** 떨어진 것에 닿는 뒤의 가공들 */
  after: number[];
  /** 붙임살을 둘 수 있는 가공인가 */
  tab: boolean;
}
/** 떨어진 것 하나: 윤곽들 안에서 벽까지 skin보다 깊은 데(음수면 윤곽 밖으로 그만큼까지) */
interface Piece {
  loops: readonly (readonly Edge[])[];
  /** 안에 있어도 떨어진 것이 아닌 데(섬은 따로 센다) */
  isles: readonly (readonly Edge[])[];
  skin: number;
  walls: Walls;
  box: readonly [number, number, number, number];
}
const pieceOf = (loops: readonly (readonly Edge[])[], isles: readonly (readonly Edge[])[], skin: number, size: number): Piece => ({ loops, isles, skin, walls: new Walls(size, [...loops, ...isles].flat()), box: boxOf(loops.flat()) });
const within = (l: readonly (readonly Edge[])[], x: number, y: number): boolean => l.some((q) => windingOf(q, x, y) !== 0);

/** 네모나 원의 윤곽(작업 좌표) */
export function shapeEdges(p: CraftPart): Edge[] {
  const s = shapeOf(p);
  const [c, q] = [Math.cos(s.turn), Math.sin(s.turn)];
  const at = (x: number, y: number): [number, number] => [s.x + x * c - y * q, s.y + x * q + y * c];
  return ring(s.hx, s.hy, s.r, 0).map((e) => (e.r ? arcEdge(...at(e.cx, e.cy), e.r, e.a0 + s.turn, e.sweep) : lineEdge(...at(e.ax, e.ay), ...at(e.bx, e.by))));
}
/** 공구의 반지름이 r인 그 가공이 떨어진 것에 닿나 */
function* touches(cut: CraftCut, r: number, p: Piece, tol: number): Generator<void, boolean> {
  const need = r - p.skin + tol;
  const far = r + Math.max(0, -p.skin) + tol;
  const off = (b: readonly [number, number, number, number]): boolean => b[0] > p.box[2] + far || b[2] < p.box[0] - far || b[1] > p.box[3] + far || b[3] < p.box[1] - far;
  /** 벽에서 안쪽으로 떨어진 거리(밖이면 음수). 답이 갈리는 데에서만 안팎을 묻는다 */
  const depth = (x: number, y: number): number => {
    const d = p.walls.dist(x, y, 4 * far + Math.abs(p.skin));
    // 벽까지의 거리만으로 이미 닿지 않거나(속에 든 조각) 이미 닿는다(부품)
    if (d <= -need || need > d) return d;
    return within(p.loops, x, y) && !within(p.isles, x, y) ? d : -d;
  };
  /** 닿으려면 벽에서 안쪽으로 −need보다 깊어야 한다 */
  const one = (e: Edge): boolean => !off(boxOf([e])) && !holds(e, (x, y) => -depth(x, y), need, tol / 2);
  for (const [x, y] of cut.holes) if (one(lineEdge(x, y, x, y))) return true;
  let n = 0;
  for (const { e, how, z0, z1 } of tracks(cut)) {
    if (++n % 1024 === 0) yield;
    if (how && Math.min(z0, z1) < cut.top - 1e-9 && one(e)) return true;
  }
  return false;
}

export function* partedBy(job: CraftJob, cuts: readonly CraftCut[]): Generator<void, Parted[]> {
  const out: Parted[] = [];
  const tol = 0.01 / (job.mm ?? 1);
  const stock = stockShape(job);
  const { bottom } = job.stock;
  /** 지금까지 바닥까지 뚫린 길들 */
  const bores: { r: number; w: Walls }[] = [];
  for (const [i, cut] of cuts.entries()) {
    yield;
    const p = job.parts[cut.part]!;
    if (p.kind === 'edge' || p.kind === 'face' || lowOf(p, cut) > bottom + 1e-9) continue;
    const r = p.tool.dia / 2;
    const size = Math.max(4 * r, 1e-3);
    if (drills(p.kind)) {
      bores.push({ r, w: new Walls(size, cut.holes.map(([x, y]) => lineEdge(x, y, x, y))) });
      continue;
    }
    const ringed = drawn(p.kind) && !p.draw!.whole;
    // 붙임살은 한 줄로 돌 때만 남는다
    const tabs = ringed && !!p.draw!.tabs?.at.length;
    const found: [Parted['what'], Piece][] = [];
    if (p.kind === 'boss' || p.kind === 'disc') found.push(['part', pieceOf([shapeEdges(p)], [], -p.leave, size)]);
    if (p.kind === 'outline' && !tabs) found.push(['part', pieceOf(p.draw!.loops, [], -p.leave, size)]);
    if (p.kind === 'cavity') {
      const { loops, islands } = p.draw!;
      if (ringed && !tabs) {
        const slug = pieceOf(loops, islands, p.leave + 2 * r, size);
        // 폭이 좁으면 가운데에 남는 조각이 없다
        const deep = (x: number, y: number): number => (within(loops, x, y) && !within(islands, x, y) ? 1 : -1) * slug.walls.dist(x, y);
        if (loops.some((l) => deepest(boxOf(l), deep, tol).d > slug.skin + 2 * tol)) found.push(['slug', slug]);
      }
      if (islands.length) found.push(['isle', pieceOf(islands, [], -p.leave, size)]);
    }
    for (const [what, piece] of found) {
      const after: number[] = [];
      for (const c of cuts.slice(i + 1)) if (yield* touches(c, c.reach ?? job.parts[c.part]!.tool.dia / 2, piece, tol)) after.push(c.part);
      out.push({ part: cut.part, what, after, tab: ringed && what !== 'isle' });
    }
    if (p.kind === 'line' || p.slot) {
      if (splits(cut.slot?.road ?? cut.draw!.wall, cut.slot ? cut.slot.half + r : r, tol, bores, (x, y) => inside(stock, x, y))) out.push({ part: cut.part, what: 'piece', after: cuts.slice(i + 1).map((c) => c.part), tab: false });
    } else bores.push({ r, w: new Walls(size, [...tracks(cut)].flatMap(({ e, how, z0, z1 }) => (how && Math.max(z0, z1) <= bottom + 1e-9 ? [e] : []))) });
  }
  return out;
}

/** 끝까지 자른 선들이 소재를 가르나: 길마다 이미 뚫린 데(소재의 밖까지)와 만나는 데를 센다 */
function splits(wall: readonly Edge[], r: number, tol: number, bores: { r: number; w: Walls }[], room: (x: number, y: number) => number): boolean {
  let any = false;
  const runs: Edge[][] = [];
  for (const e of wall) {
    const was = runs[runs.length - 1];
    const z = was?.[was.length - 1];
    if (z && Math.hypot(z.bx - e.ax, z.by - e.ay) < tol / 10) was.push(e);
    else runs.push([e]);
  }
  for (const run of runs) {
    let [spots, on] = [0, false];
    for (const e of run) {
      const n = Math.max(1, Math.ceil(lengthOf(e) / (r / 4)));
      for (let k = 0; k <= n; k++) {
        const [x, y] = pointAt(e, k / n);
        const hit = room(x, y) < r + tol || bores.some((b) => b.w.dist(x, y, r + b.r + 2 * tol) <= r + b.r + tol);
        if (hit && !on) spots++;
        on = hit;
      }
    }
    const [a, b] = [run[0]!, run[run.length - 1]!];
    const shut = Math.hypot(a.ax - b.bx, a.ay - b.by) < tol / 10 && run.reduce((q, e) => q + lengthOf(e), 0) > 2 * r;
    if (spots > 1 || shut || knots(run, r, tol)) any = true;
    bores.push({ r, w: new Walls(4 * r, run) });
  }
  return any;
}
/** 길이 스스로 만나 안에 조각을 가두나: 가로지르거나, 길을 따라 먼 데에 홈이 닿는다 */
function knots(run: readonly Edge[], r: number, tol: number): boolean {
  const at: number[] = [];
  let all = 0;
  for (const e of run) {
    at.push(all);
    all += lengthOf(e);
  }
  for (const [i, e] of run.entries())
    for (let j = i + 2; j < run.length; j++) {
      const f = run[j]!;
      const between = at[j]! - at[i]! - lengthOf(e);
      if (between > tol && meets(e, f).length) return true;
      if (between > 2 * Math.PI * r && Math.min(distanceTo(f, e.ax, e.ay), distanceTo(f, e.bx, e.by), distanceTo(e, f.ax, f.ay), distanceTo(e, f.bx, f.by)) < 2 * r - tol) return true;
    }
  return false;
}
