/**
 * 636차: 밀링 프로그램에서 자로 잴 수 있는 치수 — 다 깎은 뒤에 남는 벽과 바닥을 찾고, 그것을 마지막으로 깎은 줄과 보정을 붙인다(순수 셈 — src/app/gauge-ui.ts가 부른다).
 *
 * 높이 지도를 쓰지 않는다. 지도의 벽은 한 칸 안에서 비스듬해 μm를 말할 수 없다. 길에서 바로 낸다: 곧은 절삭의 벽 = 공구 중심의 길 ± 공구의 반지름, 바닥 = 그 이동의 Z.
 *
 * | 가리는 것 | 어떻게 |
 * |---|---|
 * | 남는 벽인가 | 벽 바로 바깥의 점을 다른 어느 이동도 쓸지 않는다(황삭의 벽은 다듬기가 쓸고 간다) |
 * | 남는 바닥인가 | 그 자리의 바닥 바로 밑을 다른 이동이 쓸지 않는다 |
 * | 마지막으로 깎은 것 | 같은 면을 더 뒤에서, 같거나 더 깊게 다시 지난 것이 있으면 그것 |
 *
 * 보정이 듣는 쪽: 반경 보정을 켠 이동의 윤곽 쪽 벽은 D가 늘면 살 쪽에서 물러나고, 반대쪽 벽은 같은 만큼 더 파고든다. 보정을 끈 길(중심의 길)의 벽은 D로 바뀌지 않는다.
 *
 * 보지 않는 것: 기울인 공구, 비스듬한 벽과 볼로 깎은 면, 온 원이 아닌 원호(귀의 R). 몇인지 말한다(left).
 *
 * 일의 양: 절삭 이동의 수 + 벽과 바닥의 후보 × 그 자리의 칸에 든 이동의 수. 치수는 물을 때 찾는다(벽의 수의 제곱이지만, 같은 평면의 벽은 하나로 모은다).
 */
import { FLAG_CYCLE, FLAG_MACHINE_EST, FLAG_TOOL_TILT, MOVE_ARC, MOVE_DRILL, MOVE_RAPID, type NcHoles } from './model';
import { STEP } from './place';
import { diaAt } from './sim/cond';
import { prepareTool, type PreparedTool, type SimTool } from './sim/tool';
import { faceTerms, faceWhy, type GaugeFace, type GaugeReg, type GaugeSpot, type GaugeTerm, type LockWhy, type SpotKind } from './gauge';

export interface MillGauge {
  /** 깎는 길(반경 보정으로 옮긴 길이면 옮긴 것) */
  moves: { count: number; kind: ArrayLike<number>; points: Float64Array; arc: ArrayLike<number>; tool: ArrayLike<number>; flags: ArrayLike<number> };
  arcs: { center: Float64Array; plane: ArrayLike<number>; sweep: Float64Array };
  /** 길의 이동 → 줄, 작업 좌표계 */
  line(move: number): number;
  wcs(move: number): string;
  tools: ReadonlyMap<number, { tool: SimTool; sure: boolean }>;
  /** 그 이동에서 켜진 보정. side = 윤곽이 길의 어느 쪽에 있나(1 = 왼쪽, −1 = 오른쪽, 0 = 양쪽 모두 윤곽) */
  comp(move: number): { reg: GaugeReg; side: 1 | -1 | 0 } | LockWhy | null;
  length(move: number): GaugeReg | LockWhy;
  /** 소재. 크기를 어림했으면 sure가 거짓(깎지 않은 면에서 잰 치수를 내지 않는다) */
  stock: { min: readonly number[]; max: readonly number[]; sure: boolean };
  holes: NcHoles | null;
  inch: boolean;
}

/** 벽 하나: u를 따라 잰 자리 c에 있고, 살은 face(1 = +u 쪽, −1 = −u 쪽)에 있다 */
interface Wall {
  c: number;
  face: 1 | -1;
  /** 벽을 따라 [처음, 끝] */
  from: number;
  to: number;
  z: number;
  end: GaugeFace;
  /** 원점이 1 옮겨 갈 때 c가 변하는 몫 */
  org: 0 | 1;
  wcs: string;
  move: number;
}
interface Round {
  x: number;
  y: number;
  r: number;
  /** 구멍의 벽(살이 바깥)인가 */
  inner: boolean;
  z: number;
  end: GaugeFace;
  wcs: string;
  move: number;
}
interface Floor {
  z: number;
  x: number;
  y: number;
  end: GaugeFace;
  org: 0 | 1;
  wcs: string;
  move: number;
}
export interface MillSpots {
  regs: Map<string, GaugeReg>;
  /** 원 · 깊이 · 높이: 늘 모두. 폭과 턱은 도면의 치수 둘레에서만 */
  find(nominal: number | null, within: number, line?: number): GaugeSpot[];
  /** 보지 않은 절삭 이동: 기울인 공구, 비스듬한 길이나 볼로 깎은 면 */
  left: { tilt: number; slope: number };
  walls: number;
}

export function* millSpots(g: MillGauge): Generator<void, MillSpots> {
  const { moves: m, arcs } = g;
  // 소재를 어림했으면 옆과 바닥의 끝을 모른다: 거기까지 살이 있는 것으로 보고, 깎지 않은 면에서 잰 치수는 내지 않는다
  const stock = g.stock.sure ? g.stock : { min: [-Infinity, -Infinity, -Infinity], max: [Infinity, Infinity, g.stock.max[2]!], sure: false };
  const mm = g.inch ? 1 / 25.4 : 1;
  /** 벽 바로 바깥 · 바닥 바로 밑을 보는 거리와, 같은 자리로 보는 거리 */
  const [eps, same] = [0.005 * mm, 0.0015 * mm];
  const shapes = new Map<number, PreparedTool>();
  const shapeOf = (n: number): PreparedTool | null => {
    let s = shapes.get(n);
    const t = g.tools.get(n);
    if (!s && t) shapes.set(n, (s = prepareTool(t.tool)));
    return s ?? null;
  };
  const p = (i: number, a: number): number => m.points[i * 3 + a]!;
  const left = { tilt: 0, slope: 0 };
  const cuts: number[] = [];
  let [wide, long] = [0, 0];
  const [lo, hi] = [[Infinity, Infinity], [-Infinity, -Infinity]];
  for (let i = 0; i < m.count; i++) {
    if (i % STEP === STEP - 1) yield;
    if (m.kind[i] === MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST) continue;
    if (m.flags[i]! & FLAG_TOOL_TILT) {
      left.tilt++;
      continue;
    }
    const s = shapeOf(m.tool[i]!);
    if (!s) continue;
    cuts.push(i);
    wide = Math.max(wide, s.r);
    const b = boxOf(i);
    long += Math.max(b[2] - b[0], b[3] - b[1]);
    for (const a of [0, 1]) [lo[a], hi[a]] = [Math.min(lo[a]!, b[a]! - s.r), Math.max(hi[a]!, b[a + 2]! + s.r)];
  }
  const regs = new Map<string, GaugeReg>();
  const use = (r: GaugeReg): string => {
    if (!regs.has(r.id)) regs.set(r.id, r);
    return r.id;
  };
  const originOf = (wcs: string, a: number): string => use({ id: `${wcs} ${'XYZ'[a]}`, kind: 'org', name: `${wcs} ${'XYZ'[a]}`, tool: -1 });

  // ── 자리마다 지나간 이동(칸) ──
  const extent = cuts.length ? Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, 1e-6) : 1;
  // 칸에 적는 수를 모두 더해 몇백만 안에 둔다: 긴 길이 아주 많으면 칸을 키운다
  const size = Math.max(extent / 400, wide, long / 1e6);
  const [nx, ny] = [0, 1].map((a) => (cuts.length ? Math.floor((hi[a]! - lo[a]!) / size) + 1 : 1)) as [number, number];
  const cells: number[][] = Array.from({ length: nx * ny });
  for (let q = 0; q < cuts.length; q++) {
    if (q % STEP === STEP - 1) yield;
    const i = cuts[q]!;
    const r = shapeOf(m.tool[i]!)!.r;
    const b = boxOf(i);
    const slim = m.kind[i] !== MOVE_ARC;
    const [x0, y0, x1, y1] = [p(i, 0), p(i, 1), p(i, 3), p(i, 4)];
    for (let j = cellAt(b[1] - r, 1); j <= cellAt(b[3] + r, 1); j++) {
      let [a, e] = [b[0] - r, b[2] + r];
      if (slim && Math.abs(y1 - y0) > 1e-9) {
        // 이 줄의 칸들에 닿는 토막의 X만
        const t = [lo[1]! + j * size - r, lo[1]! + (j + 1) * size + r].map((y) => Math.min(1, Math.max(0, (y - y0) / (y1 - y0))));
        const [u, v] = t.map((w) => x0 + (x1 - x0) * w) as [number, number];
        [a, e] = [Math.min(u, v) - r, Math.max(u, v) + r];
      }
      for (let k = cellAt(a, 0); k <= cellAt(e, 0); k++) (cells[j * nx + k] ??= []).push(i);
    }
  }
  function cellAt(v: number, a: number): number {
    return Math.min((a ? ny : nx) - 1, Math.max(0, Math.floor((v - lo[a]!) / size)));
  }
  /** 이동의 X · Y 범위 */
  function boxOf(i: number): [number, number, number, number] {
    const [x0, y0, x1, y1] = [p(i, 0), p(i, 1), p(i, 3), p(i, 4)];
    const a = m.arc[i]!;
    if (m.kind[i] !== MOVE_ARC || a < 0 || arcs.plane[a]) return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
    const [cx, cy] = [arcs.center[a * 3]!, arcs.center[a * 3 + 1]!];
    const r = Math.max(Math.hypot(x0 - cx, y0 - cy), Math.hypot(x1 - cx, y1 - cy));
    return [cx - r, cy - r, cx + r, cy + r];
  }
  /** 점에서 이동까지의 X · Y 거리와 그 자리의 Z */
  function near(i: number, x: number, y: number): [far: number, z: number] {
    const [x0, y0, z0, x1, y1, z1] = [0, 1, 2, 3, 4, 5].map((a) => p(i, a)) as [number, number, number, number, number, number];
    const a = m.arc[i]!;
    if (m.kind[i] === MOVE_ARC && a >= 0 && !arcs.plane[a]) {
      const [cx, cy, sweep] = [arcs.center[a * 3]!, arcs.center[a * 3 + 1]!, arcs.sweep[a]!];
      const [r0, r1] = [Math.hypot(x0 - cx, y0 - cy), Math.hypot(x1 - cx, y1 - cy)];
      const full = 2 * Math.PI;
      const start = Math.atan2(y0 - cy, x0 - cx);
      let turn = (Math.atan2(y - cy, x - cx) - start) * Math.sign(sweep);
      turn -= Math.floor(turn / full) * full;
      let best: [number, number] = [Infinity, 0];
      // 여러 바퀴면 바퀴마다. 가장 가까운 것 가운데 낮은 것
      for (let t = turn; t <= Math.abs(sweep) + 1e-9; t += full) {
        const w = t / Math.abs(sweep);
        const e: [number, number] = [Math.abs(Math.hypot(x - cx, y - cy) - (r0 + (r1 - r0) * w)), z0 + (z1 - z0) * w];
        if (e[0] < best[0] - 1e-12 || (e[0] < best[0] + 1e-12 && e[1] < best[1])) best = e;
      }
      for (const e of [[Math.hypot(x - x0, y - y0), z0], [Math.hypot(x - x1, y - y1), z1]] as const) if (e[0] < best[0]) best = [e[0], e[1]];
      return best;
    }
    const [dx, dy] = [x1 - x0, y1 - y0];
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-18) return [Math.hypot(x - x0, y - y0), Math.min(z0, z1)];
    const w = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / l2));
    return [Math.hypot(x - x0 - dx * w, y - y0 - dy * w), z0 + (z1 - z0) * w];
  }
  let lately = -1;
  /** 높이 z의 그 점을 쓸고 간 이동 가운데 test를 지나는 것이 있나. 두 길이 맞닿기만 한 선은 남는 살이 아니다(eps의 반) */
  function swept(x: number, y: number, z: number, test?: (i: number) => boolean): boolean {
    if (!cuts.length || x < lo[0]! || x > hi[0]! || y < lo[1]! || y > hi[1]!) return false;
    const hit = (i: number): boolean => {
      const s = shapeOf(m.tool[i]!)!;
      const [far, low] = near(i, x, y);
      return far < s.r + eps / 2 && low < z && far < diaAt(s, z - low) / 2 + eps / 2 && (!test || test(i));
    };
    // 바로 앞에서 쓸고 간 이동이 이 점도 쓸었을 때가 많다
    if (lately >= 0 && hit(lately)) return true;
    for (const i of cells[cellAt(y, 1) * nx + cellAt(x, 0)] ?? []) {
      if (!hit(i)) continue;
      lately = i;
      return true;
    }
    return false;
  }
  const inStock = (x: number, y: number): boolean => x > stock.min[0]! && x < stock.max[0]! && y > stock.min[1]! && y < stock.max[1]!;

  // ── 벽 · 원 · 바닥 ──
  const walls = new Map<string, { ux: number; uy: number; list: Wall[] }>();
  const rounds: Round[] = [];
  const floors: Floor[] = [];
  const ring = new Map<string, Round & { seen: number }>();
  const BINS = 24;
  const faceOf = (i: number, terms: GaugeTerm[], why: LockWhy | null): GaugeFace => ({ tool: m.tool[i]!, line: g.line(i), terms, why });
  /** 길의 side쪽(1 = 왼쪽) 벽: D가 1 늘 때 살 쪽으로 가는 몫 */
  const wallFace = (i: number, side: 1 | -1): { end: GaugeFace; push: number } => {
    const c = g.comp(i);
    if (!c || typeof c === 'string') return { end: faceOf(i, [], c || (g.tools.get(m.tool[i]!)!.tool.kind === 'drill' ? 'drill' : 'centre')), push: 0 };
    const own = !c.side || c.side === side;
    return { end: { ...faceOf(i, [{ reg: use(c.reg), k: 0 }], null), ...(own ? {} : { far: true as const }) }, push: own ? -1 : 1 };
  };
  for (let q = 0; q < cuts.length; q++) {
    if (q % 256 === 255) yield;
    const i = cuts[q]!;
    const s = shapeOf(m.tool[i]!)!;
    const [x0, y0, z0, x1, y1, z1] = [0, 1, 2, 3, 4, 5].map((a) => p(i, a)) as [number, number, number, number, number, number];
    const flat = Math.abs(z1 - z0) < 1e-9;
    const a = m.arc[i]!;
    const arc = m.kind[i] === MOVE_ARC && a >= 0 && !arcs.plane[a];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (m.kind[i] === MOVE_DRILL || (!arc && len < 1e-9)) continue;
    // 볼과 뾰족한 날의 벽은 높이마다 다르고, 비스듬한 길의 바닥은 한 높이가 아니다
    if (s.code === 1 || s.code === 3 || (!flat && !arc)) {
      if (!(m.flags[i]! & FLAG_CYCLE)) left.slope++;
      continue;
    }
    const low = Math.min(z0, z1);
    const top = Math.max(z0, z1);
    // 벽을 보는 높이: 날의 둥근 귀 위, 소재 안
    const z = Math.max(top + s.rc + eps, stock.min[2]! + eps);
    const inside = z < stock.max[2]!;
    if (arc) {
      const [cx, cy, sweep] = [arcs.center[a * 3]!, arcs.center[a * 3 + 1]!, arcs.sweep[a]!];
      const rc = Math.hypot(x0 - cx, y0 - cy);
      const start = Math.atan2(y0 - cy, x0 - cx);
      const n = Math.max(1, Math.round((Math.abs(sweep) / (2 * Math.PI)) * BINS));
      if (inside && Math.abs(Math.hypot(x1 - cx, y1 - cy) - rc) < same * 4)
        for (const inner of [true, false]) {
          const r = inner ? rc + s.r : rc - s.r;
          if (r < 4 * eps) continue;
          let seen = 0;
          for (let k = 0; k < n; k++) {
            const t = start + (sweep * (k + 0.5)) / n;
            const far = r + (inner ? eps : -eps);
            const [x, y] = [cx + far * Math.cos(t), cy + far * Math.sin(t)];
            if (inStock(x, y) && !swept(x, y, z)) seen |= 1 << Math.floor((((t / (2 * Math.PI)) % 1) + 1) * BINS) % BINS;
          }
          if (!seen) continue;
          // 왼쪽으로 돌면(반시계) 왼쪽이 안이다
          const side = (sweep > 0) === inner ? -1 : 1;
          const { end, push } = wallFace(i, side);
          for (const t of end.terms) t.k = 2 * push * (inner ? 1 : -1);
          const key = `${Math.round(cx / same / 2)} ${Math.round(cy / same / 2)} ${Math.round(r / same / 2)} ${inner} ${end.tool} ${end.terms.map((t) => `${t.reg} ${t.k}`)}`;
          const had = ring.get(key);
          if (had) Object.assign(had, { seen: had.seen | seen, z: Math.min(had.z, low), end, move: i });
          else ring.set(key, { x: cx, y: cy, r, inner, z: low, end, wcs: g.wcs(i), move: i, seen });
        }
    } else if (inside && len >= 0.2 * mm) {
      const [dx, dy] = [(x1 - x0) / len, (y1 - y0) / len];
      for (const side of [1, -1] as const) {
        const [ox, oy] = [-dy * side, dx * side];
        const ts = [0.5, 0.25, 0.75, 0.05, 0.95].filter((t) => {
          const [x, y] = [x0 + dx * len * t + ox * (s.r + eps), y0 + dy * len * t + oy * (s.r + eps)];
          return inStock(x, y) && !swept(x, y, z);
        });
        if (!ts.length) continue;
        // 마주 본 벽끼리 만나게, 방향은 반 바퀴 안의 것 하나로
        const flip = ox < -1e-9 || (Math.abs(ox) <= 1e-9 && oy < 0) ? -1 : 1;
        const [ux, uy] = [ox * flip + 0, oy * flip + 0];
        const key = `${Math.round(ux * 1e5)} ${Math.round(uy * 1e5)}`;
        let dir = walls.get(key);
        if (!dir) walls.set(key, (dir = { ux, uy, list: [] }));
        const along = (t: number): number => (x0 + dx * len * t) * -dir.uy + (y0 + dy * len * t) * dir.ux;
        const [t0, t1] = [ts.reduce((n, t) => Math.min(n, t), 1), ts.reduce((n, t) => Math.max(n, t), 0)];
        const [u, v] = [along(t0 === 0.05 ? 0 : t0), along(t1 === 0.95 ? 1 : t1)];
        const { end, push } = wallFace(i, side);
        // 살 쪽으로 push만큼 가면 자리 c는 살의 방향으로 변한다
        for (const t of end.terms) t.k = push * flip;
        dir.list.push({ c: (x0 + ox * s.r) * dir.ux + (y0 + oy * s.r) * dir.uy, face: flip as 1 | -1, from: Math.min(u, v), to: Math.max(u, v), z: low, end, org: 1, wcs: g.wcs(i), move: i });
      }
    }
    if (!flat || z0 < stock.min[2]! + eps || z0 > stock.max[2]!) continue;
    const mid = arc ? middle(i) : [(x0 + x1) / 2, (y0 + y1) / 2];
    for (const [x, y] of [mid, [x0, y0], [x1, y1]] as [number, number][]) {
      if (!inStock(x, y) || swept(x, y, z0 - eps)) continue;
      // 같은 높이를 뒤에서 다시 지난 것이 있으면 그것이 마지막이다
      if (swept(x, y, z0 + eps * 2 + s.rc, (o) => o > i && (m.tool[o] !== m.tool[i] || lengthId(o) !== lengthId(i)) && Math.abs(near(o, x, y)[1] - z0) < eps)) continue;
      put(z0, x, y, i);
      break;
    }
  }
  function lengthId(i: number): string {
    const r = g.length(i);
    return typeof r === 'string' ? r : r.id;
  }
  function middle(i: number): [number, number] {
    const a = m.arc[i]!;
    const [cx, cy] = [arcs.center[a * 3]!, arcs.center[a * 3 + 1]!];
    const t = Math.atan2(p(i, 1) - cy, p(i, 0) - cx) + arcs.sweep[a]! / 2;
    const r = Math.hypot(p(i, 0) - cx, p(i, 1) - cy);
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
  }
  function put(z: number, x: number, y: number, i: number): void {
    const reg = g.length(i);
    const end = typeof reg === 'string' ? faceOf(i, [], reg) : faceOf(i, [{ reg: use(reg), k: 1 }], null);
    const had = floors.find((f) => Math.abs(f.z - z) < same && f.end.tool === end.tool && f.end.terms[0]?.reg === end.terms[0]?.reg && f.wcs === g.wcs(i));
    if (had) Object.assign(had, { x, y, end, move: i });
    else floors.push({ z, x, y, end, org: 1, wcs: g.wcs(i), move: i });
  }
  for (const r of ring.values()) {
    let n = 0;
    for (let b = 0; b < BINS; b++) n += (r.seen >> b) & 1;
    if (n >= BINS * 0.8) rounds.push(r);
  }
  // 같은 원을 다른 공구나 다른 보정으로 뒤에서 끝까지 다시 돌았으면 앞의 것은 남지 않는다
  for (let a = rounds.length - 1; a >= 0; a--) {
    const o = rounds[a]!;
    if (rounds.some((r) => r.move > o.move && r.inner === o.inner && r.z <= o.z + same && Math.abs(r.r - o.r) < same && Math.hypot(r.x - o.x, r.y - o.y) < same)) rounds.splice(a, 1);
  }
  yield;
  // ── 뚫은 구멍 ──
  const drilled: Round[] = [];
  const points: { x: number; y: number; move: number; tool: number; line: number; wcs: string }[] = rounds.map((r) => ({ x: r.x, y: r.y, move: r.move, tool: r.end.tool, line: r.end.line, wcs: r.wcs }));
  const { holes } = g;
  /** 구멍의 이동을 차례로 찾던 자리 */
  let drillAt = 0;
  for (let h = 0; holes && h < holes.count; h++) {
    if (h % STEP === STEP - 1) yield;
    const [x, y, top, z] = [holes.bottom[h * 3]!, holes.bottom[h * 3 + 1]!, holes.top[h * 3 + 2]!, holes.bottom[h * 3 + 2]!];
    if (Math.hypot(holes.top[h * 3]! - x, holes.top[h * 3 + 1]! - y) > same || top < z || !inStock(x, y)) continue;
    const tool = holes.tool[h]!;
    const t = g.tools.get(tool);
    const move = holeMove(h);
    if (move < 0) continue;
    const line = holes.line[h]!;
    // 더 굵은 공구가 뒤에서 넓힌 구멍의 벽은 남지 않는다
    const s = shapeOf(tool);
    if (t?.sure && s && !swept(x + s.r + eps, y, Math.max(z + s.r * s.slope + eps, stock.min[2]! + eps))) {
      const same0 = drilled.find((d) => d.end.tool === tool);
      if (!same0) drilled.push({ x, y, r: s.r, inner: true, z, end: { tool, line, terms: [], why: holes.cycle[h]! % 100 === 85 || holes.cycle[h]! % 100 === 86 || holes.cycle[h]! % 100 === 76 ? 'bar' : 'drill' }, wcs: g.wcs(move), move });
    }
    if (!points.some((q) => Math.hypot(q.x - x, q.y - y) < same)) points.push({ x, y, move, tool, line, wcs: g.wcs(move) });
    if (z > stock.min[2]! + eps && !swept(x, y, z - eps)) put(z, x, y, move);
  }
  /** 구멍을 낸 첫 이동(옮긴 길의 번호로) */
  function holeMove(h: number): number {
    const want = holes!.line[h]!;
    // 이동의 차례와 구멍의 차례는 같다: 앞에서 찾은 데부터
    for (let a = drillAt; a < cuts.length; a++) {
      const i = cuts[a]!;
      if (g.line(i) === want && Math.abs(p(i, 3) - holes!.bottom[h * 3]!) < same && Math.abs(p(i, 4) - holes!.bottom[h * 3 + 1]!) < same) {
        drillAt = a;
        return i;
      }
    }
    return -1;
  }
  // ── 같은 면을 더 뒤에서 다시 지난 것이 마지막이다 ──
  for (const dir of walls.values()) {
    yield;
    dir.list.sort((a, b) => a.c - b.c);
    dir.list = merged(dir.list);
  }
  function merged(list: Wall[]): Wall[] {
    const out: Wall[] = [];
    for (let a = 0; a < list.length; ) {
      let b = a;
      while (b < list.length && list[b]!.c - list[a]!.c < same) b++;
      const own = list.slice(a, b);
      for (const face of [1, -1] as const) {
        const mine = own.filter((w) => w.face === face).sort((x, y) => x.move - y.move);
        const kept: Wall[] = [];
        for (const w of mine) {
          // 앞의 것 가운데 이 토막이 덮은 것을 뺀다
          for (let k = kept.length - 1; k >= 0; k--) {
            const o = kept[k]!;
            if (keyOf(o) === keyOf(w) && w.from < o.to + same && w.to > o.from - same) {
              // 같은 공구 · 같은 보정이면 한 면으로
              Object.assign(w, { from: Math.min(w.from, o.from), to: Math.max(w.to, o.to), z: Math.min(w.z, o.z) });
              kept.splice(k, 1);
            } else if (w.from <= o.from + same && w.to >= o.to - same && w.z <= o.z + same) kept.splice(k, 1);
          }
          kept.push(w);
        }
        for (const w of kept) out.push(w);
      }
      a = b;
    }
    return out;
  }
  function keyOf(w: Wall): string {
    return `${w.end.tool} ${w.end.terms.map((t) => `${t.reg} ${t.k}`)} ${w.wcs}`;
  }
  const wallCount = [...walls.values()].reduce((n, d) => n + d.list.length, 0);
  // 깎지 않은 소재의 옆면과 윗면 · 바닥
  const raw: GaugeFace = { tool: -1, line: -1, terms: [], why: 'raw' };
  const sides = (u: { ux: number; uy: number }): Wall[] => {
    const a = Math.abs(u.ux) > 1 - 1e-9 ? 0 : Math.abs(u.uy) > 1 - 1e-9 ? 1 : -1;
    if (a < 0 || !stock.sure) return [];
    const [from, to] = [stock.min[1 - a]!, stock.max[1 - a]!];
    return ([[stock.min[a]!, 1], [stock.max[a]!, -1]] as const).map(([c, face]): Wall => ({ c, face, from: a ? -to : from, to: a ? -from : to, z: stock.min[2]!, end: raw, org: 0, wcs: '', move: -1 }));
  };

  function spot(kind: SpotKind, value: number, faces: GaugeFace[], signs: readonly number[], org: GaugeTerm | null, at: [number, number, number], why: LockWhy | null = null): GaugeSpot {
    const terms = faceTerms(faces, signs);
    // 어느 칸인지 모르는 면이 밀린 것을 원점의 일이라 하지 않는다
    if (faces.some((f) => f.why === 'slot')) org = null;
    return { id: `${kind} ${value.toFixed(3)} ${faces.map((f) => f.line).join(' ')} ${at.map((v) => Math.round(v / same / 4)).join(' ')}`, kind, value, faces, terms, org, why: terms.length ? null : (why ?? faceWhy(faces)), at };
  }
  const touches = (s: GaugeSpot, line: number): boolean => s.faces.some((f) => f.line === line);

  function find(nominal: number | null, within: number, line = -1): GaugeSpot[] {
    const out: GaugeSpot[] = [];
    const ok = (v: number): boolean => v > same && (nominal === null || Math.abs(v - nominal) <= within + 1e-9);
    const add = (s: GaugeSpot): void => {
      if (line < 0 || touches(s, line)) out.push(s);
    };
    for (const r of [...rounds, ...drilled]) if (ok(2 * r.r)) add(spot(r.end.why === 'drill' || r.end.why === 'bar' ? 'drill' : r.inner ? 'bore' : 'boss', 2 * r.r, [r.end], [1], null, [r.x, r.y, r.z]));
    // ── 깊이와 높이 ──
    const tops: Floor[] = [...floors, ...(stock.sure ? [{ z: stock.max[2]!, x: 0, y: 0, end: raw, org: 0 as const, wcs: '', move: -1 }] : [])];
    const lows: Floor[] = [...floors, ...(stock.sure ? [{ z: stock.min[2]!, x: 0, y: 0, end: raw, org: 0 as const, wcs: '', move: -1 }] : [])];
    for (const a of tops)
      for (const b of lows) {
        if (!ok(a.z - b.z) || (a.end === raw && b.end === raw) || a.wcs !== b.wcs && a.org && b.org) continue;
        const cut = a.org ? a : b;
        add(spot(b.end === raw ? 'height' : 'depth', a.z - b.z, [a.end, b.end], [1, -1], a.org === b.org ? null : { reg: originOf(cut.wcs, 2), k: a.org - b.org }, [b.end === raw ? a.x : b.x, b.end === raw ? a.y : b.y, b.z]));
      }
    // ── 폭과 턱 ──
    if (nominal !== null || line >= 0)
      for (const dir of walls.values()) {
        const list = [...dir.list, ...sides(dir)].sort((a, b) => a.c - b.c);
        const axis = Math.abs(dir.ux) > 1 - 1e-9 ? 0 : Math.abs(dir.uy) > 1 - 1e-9 ? 1 : -1;
        const reach = nominal === null ? Infinity : nominal + within + same;
        let start = 0;
        for (let k = 0; k < list.length; k++) {
          const b = list[k]!;
          if (nominal !== null) while (list[start]!.c < b.c - reach) start++;
          for (let j = start; j < k; j++) {
            const a = list[j]!;
            const v = b.c - a.c;
            if (nominal !== null && v < nominal - within - same) break;
            if (!ok(v) || (a.end === raw && b.end === raw) || (line >= 0 && a.end.line !== line && b.end.line !== line) || Math.min(a.to, b.to) - Math.max(a.from, b.from) < same || (a.org && b.org && a.wcs !== b.wcs)) continue;
            const rawSide = a.end === raw || b.end === raw;
            const kind: SpotKind = a.face === b.face ? 'step' : a.face < 0 ? 'slot' : 'land';
            const mid = (Math.max(a.from, b.from) + Math.min(a.to, b.to)) / 2;
            const c = (a.c + b.c) / 2;
            const org: GaugeTerm | null = rawSide && axis >= 0 ? { reg: originOf((a.end === raw ? b : a).wcs, axis), k: (b.org - a.org) * Math.sign(axis ? dir.uy : dir.ux) } : null;
            add(spot(rawSide ? 'edge' : kind, v, [a.end, b.end], [-1, 1], org, [c * dir.ux - mid * dir.uy, c * dir.uy + mid * dir.ux, Math.max(a.z, b.z)]));
          }
        }
      }
    // ── 구멍의 자리: 소재의 옆면에서, 구멍끼리 ──
    if (nominal !== null || line >= 0) {
      const own = (q: (typeof points)[number]): GaugeFace => ({ tool: q.tool, line: q.line, terms: [], why: 'pitch' });
      const list = line >= 0 ? points.filter((q) => q.line === line) : points;
      if (stock.sure)
        for (const q of list)
          for (const a of [0, 1] as const)
            for (const [end, k] of [[stock.min[a]!, 1], [stock.max[a]!, -1]] as const) {
              const v = k * ((a ? q.y : q.x) - end);
              if (ok(v)) add(spot('edge', v, [raw, own(q)], [1, 1], { reg: originOf(q.wcs, a), k }, [q.x, q.y, stock.max[2]!], 'pitch'));
            }
      if (nominal !== null && list.length <= 1500)
        for (let k = 0; k < list.length; k++)
          for (let j = 0; j < k; j++) {
            const [a, b] = [list[j]!, list[k]!];
            const v = Math.hypot(a.x - b.x, a.y - b.y);
            if (ok(v) && out.length < 400) add(spot('pitch', v, [own(a), own(b)], [1, 1], null, [(a.x + b.x) / 2, (a.y + b.y) / 2, stock.max[2]!], 'pitch'));
          }
    }
    return out;
  }
  return { regs, find, left, walls: wallCount };
}
