/**
 * 637차: 밀링의 이론 거칠기 — 다 깎은 뒤에 남는 벽 · 바닥 · 볼과 불 노즈로 훑은 면에서, 날의 둥근 끝이 남기는 골의 높이(순수 셈 — 식은 src/finish.ts, 화면은 src/app/finish-ui.ts).
 *
 * | 면 | 어떻게 |
 * |---|---|
 * | 벽 | 벽 바로 바깥의 점을 다른 어느 이동도 쓸지 않으면 남는 벽이다(황삭의 벽은 다듬기가 쓸고 간다). 같은 벽을 여럿이 지났으면 가장 고운 것 |
 * | V날의 옆면(639차) | 날의 원뿔에 닿은 겉을 아래에서 위로 훑어, 살이 남은 가장 낮은 데의 반지름으로 셈한다. 거기가 가장 거칠다. 날 끝까지 살이면(글자를 판 홈의 바닥) 반지름이 0이라 셈하지 않는다 |
 * | 볼 · 불 노즈의 코너 | 길에 직교한 단면에서 이웃한 길의 날들을 겹쳐, 다른 날에 덮이지 않은 원호의 끝(두 날이 만나는 골의 꼭대기)을 찾는다. 폭은 두 중심 사이의 거리라 기운 면에서도 면을 따라 잰 것이다 |
 * | 길의 귀 | 길이 꺾이는 데서는 골이 귀의 가운데 선을 따라 더 높다: 꺾인 자리의 공구에서 바깥 길까지를 따로 본다 |
 * | 불 노즈의 바닥 | 코너 R만 바닥에 닿는다고 본다 |
 *
 * 이웃한 길의 폭이 날의 반지름보다 넓으면 골인지 남긴 모양인지 가를 수 없어 세지 않고 그렇다고 말한다(gap). 평 엔드밀의 바닥은 날 끝의 기울기가 정해 셈하지 않는다(flat).
 * 여기서는 공구가 똑바로 서 있다. 기울인 면은 finish-faces.ts가 그 면의 좌표로 옮겨 부르고, 다른 면이 걷어 낸 데는 gone으로 묻는다.
 * 이송은 공구의 중심을 따라 잰 것이다. 날 수를 모르면 날 하나의 이송을 지어내지 않는다.
 *
 * 일의 양: 볼과 불 노즈의 길이 ÷ 반지름의 반 × 그 단면의 칸에 든 길의 조각 수. 벽은 이동의 수 × 그 자리의 칸에 든 이동의 수.
 */
import { addLack, addSpot, coneRidge, cusp, heightAt, noFinish, ridge, type FinishKind, type FinishLack, type FinishResult, type FinishSpot } from './finish';
import { FLAG_INVERSE_TIME, FLAG_MACHINE_EST, FLAG_PER_REV, FLAG_START_EST, FLAG_TOOL_TILT, MOVE_ARC, MOVE_DRILL, MOVE_RAPID } from './model';
import { STEP } from './place';
import { eachChord, type SimMoves } from './sim/engine';
import { prepareTool, type PreparedTool, type SimTool } from './sim/tool';
import { sweptOf } from './swept';

export interface MillFinish {
  /** 깎는 길(반경 보정으로 옮긴 길이면 옮긴 것) */
  moves: SimMoves;
  /** 길의 이동마다: 적힌 이송(분당, FLAG_PER_REV면 회전당) × 컨트롤러가 원호에서 바꾸는 몫, 회전수 */
  feed(move: number): number;
  spin(move: number): number;
  tools: ReadonlyMap<number, { tool: SimTool; sure: boolean; teeth: number }>;
  stock: { min: readonly number[]; max: readonly number[] };
  inch: boolean;
  /** 639차: 그 점(겉의 바로 안쪽)을 다른 면에서 이미 걷어 냈나 */
  gone?(x: number, y: number, z: number): boolean;
  /** 639차 검토: 얼마나 했나(0 ~ 1, 줄지 않는다) */
  say?(done: number): void;
}

/** 단면에서 본 이웃 하나: 길의 가운데(코너의 높이)와 날의 꼴. e = 단면에서 떨어진 거리(길의 끝에 선 공구) */
interface Near {
  a: number;
  b: number;
  s: PreparedTool;
  e: number;
}
/** 덮인 각도 하나와 덮은 날 */
interface Cover {
  from: number;
  to: number;
  by: Near | null;
  /** 덮은 코너의 가운데(옆) */
  ca: number;
}
/** 덮이지 않은 각도 */
interface Gap {
  u: number;
  v: number;
  left: Cover | null;
  right: Cover | null;
}
/** 공구 하나의 길을 짧은 조각으로 나눈 것과 그 칸 */
interface Track {
  s: PreparedTool;
  tool: number;
  /** ax ay az bx by bz … (z는 코너의 가운데 높이) */
  seg: number[] | Float64Array;
  /** 조각마다 가는 쪽(길이 1) */
  dir: Float64Array;
  move: number[];
  /** 앞이나 뒤가 이어지지 않는 조각(1 = 앞, 2 = 뒤) */
  open: number[];
  cells: number[][];
  size: number;
  x0: number;
  y0: number;
  nx: number;
  ny: number;
  stamp: Int32Array;
}
/** 가로지르는 길에 깎인 골: 꼭대기, 살 쪽, 깎이지 않았을 때의 높이 */
interface Ridge {
  q: readonly number[];
  n: readonly number[];
  high: number;
}
const TAU = 2 * Math.PI;
/** 이보다 많이 엇갈린 길은 이웃이 아니라 가로지르는 길이다 */
const ALONG = 0.9;
/** 불 노즈가 이보다 가파르게 오르내리면 단면의 꼴이 다르다 */
const STEEP = 0.02;

export function* millFinish(g: MillFinish): Generator<void, FinishResult> {
  const { moves: m, stock } = g;
  const out = noFinish();
  const mm = g.inch ? 1 / 25.4 : 1;
  const [eps, same] = [0.005 * mm, 0.002 * mm];
  const shapes = new Map<number, PreparedTool>();
  const shapeOf = (n: number): PreparedTool | null => {
    let s = shapes.get(n);
    const t = g.tools.get(n);
    if (!s && t) shapes.set(n, (s = prepareTool(t.tool)));
    return s ?? null;
  };
  const p = (i: number, a: number): number => m.points[i * 3 + a]!;
  const arcs = { center: m.arcCenter, plane: m.arcPlane, sweep: m.arcSweep };
  const index = yield* sweptOf(m, arcs, shapeOf, eps, (i) => {
    if (m.kind[i] === MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST) return false;
    if (!(m.flags[i]! & FLAG_TOOL_TILT)) return true;
    addLack(out, 'tilt', i);
    return false;
  });
  const { cuts } = index;
  const inStock = (x: number, y: number): boolean => x > stock.min[0]! && x < stock.max[0]! && y > stock.min[1]! && y < stock.max[1]!;
  /** 날 하나의 이송. 모르면 까닭 */
  const bite = (i: number): number | FinishLack => {
    const t = g.tools.get(m.tool[i]!)!;
    if (!t.sure) return 'size';
    const f = g.feed(i);
    if (!(f > 0) || m.flags[i]! & FLAG_INVERSE_TIME) return 'feed';
    const spin = Math.abs(g.spin(i));
    if (!(m.flags[i]! & FLAG_PER_REV) && !spin) return 'spin';
    if (!t.teeth) return 'teeth';
    return (m.flags[i]! & FLAG_PER_REV ? f : f / spin) / t.teeth;
  };
  const gone = (x: number, y: number, z: number): boolean => !!g.gone?.(x, y, z);
  const put = (i: number, what: FinishKind, r: number, along: number, rho: number, at: [number, number, number], step: Pick<FinishSpot, 'p' | 'r2' | 'cut' | 'nose'> | null = null, n: readonly number[] | null = null, lean?: number): void => {
    const s = bite(i);
    // 옆 폭의 골만으로도 말할 수 있는 것은 날 수를 몰라도 말한다
    if (typeof s === 'string') {
      addLack(out, s, i);
      if (!step || s === 'size') return;
    }
    const t: FinishSpot = { move: i, what, r, s: typeof s === 'string' ? 0 : s, rho: n ? bendOf(i, n, at) : rho, p: 0, r2: r, cut: 0, ...step, along, ...(lean ? { lean } : {}), h: 0, at };
    t.h = heightAt(t);
    addSpot(out, t);
  };
  const vertical = (i: number): boolean => m.kind[i] === MOVE_DRILL || (m.arc[i]! < 0 && Math.hypot(p(i, 3) - p(i, 0), p(i, 4) - p(i, 1)) < 1e-9);

  // ───────────────────────── 벽과 바닥 ─────────────────────────
  const round = [...new Set(cuts.map((i) => m.tool[i]!))].some((t) => shapeOf(t)!.rc > 0);
  /** 벽과 바닥을 보는 몫: 볼과 불 노즈가 있으면 이웃한 길을 겹쳐 보는 일이 거의 모두다 */
  const early = round ? 0.05 : 1;
  for (let q = 0; q < cuts.length; q++) {
    if (q % 256 === 255) {
      g.say?.((early * q) / cuts.length);
      yield;
    }
    const i = cuts[q]!;
    const s = shapeOf(m.tool[i]!)!;
    if (vertical(i) || m.flags[i]! & FLAG_START_EST) continue;
    const [x0, y0, z0, x1, y1, z1] = [0, 1, 2, 3, 4, 5].map((a) => p(i, a)) as [number, number, number, number, number, number];
    const a = m.arc[i]!;
    const arc = m.kind[i] === MOVE_ARC && a >= 0 && !m.arcPlane[a];
    const [cx, cy, sweep] = arc ? [m.arcCenter[a * 3]!, m.arcCenter[a * 3 + 1]!, m.arcSweep[a]!] : [0, 0, 0];
    const [rc, start] = arc ? [Math.hypot(x0 - cx, y0 - cy), Math.atan2(y0 - cy, x0 - cx)] : [0, 0];
    const len = arc ? rc * Math.abs(sweep) : Math.hypot(x1 - x0, y1 - y0);
    if (len < 0.02 * mm) continue;
    /** 길의 w에서 자리와 왼쪽 */
    const at = (w: number): [x: number, y: number, lx: number, ly: number] => {
      if (!arc) return [x0 + (x1 - x0) * w, y0 + (y1 - y0) * w, -(y1 - y0) / len, (x1 - x0) / len];
      const t = start + sweep * w;
      const k = -Math.sign(sweep);
      return [cx + rc * Math.cos(t), cy + rc * Math.sin(t), k * Math.cos(t), k * Math.sin(t)];
    };
    const n = Math.min(12, Math.max(3, Math.ceil(len / Math.max(s.r, mm))));
    // 날의 둥근 귀 위의 곧은 옆날이 벽을 낸다
    const high = Math.max(Math.max(z0, z1) + (s.code === 3 ? (s.r - s.flat) * s.slope : s.rc) + eps, stock.min[2]! + eps);
    if (high < stock.max[2]!)
      for (const side of [1, -1] as const)
        for (let k = 0; k < n; k++) {
          const [x, y, lx, ly] = at((k + 0.5) / n);
          const [wx, wy] = [x + lx * side * s.r, y + ly * side * s.r];
          const [ox, oy] = [wx + lx * side * eps, wy + ly * side * eps];
          if (!inStock(ox, oy) || index.swept(ox, oy, high)) continue;
          // 다른 면이 벽의 한쪽만 걷어 냈을 수 있다: 높이마다 물어 하나라도 남았으면 남은 벽이다
          if (g.gone && [0, 0.25, 0.5, 0.75, 1].every((w) => ((e) => index.swept(ox, oy, e) || gone(ox, oy, e))(high + (stock.max[2]! - eps - high) * w))) continue;
          // 원호의 안쪽 벽은 볼록하고(공구가 바깥), 바깥쪽 벽은 오목하다
          const rho = arc ? (lx * side * (cx - x) + ly * side * (cy - y) > 0 ? rc : -rc) : 0;
          if (rho > 0 && rho <= s.r) continue;
          const own = bite(i);
          const h = typeof own === 'string' ? Infinity : ridge(s.r, own, rho);
          if (finer(i, wx, wy, high, lx, ly, h)) continue;
          put(i, 'wall', s.r, s.r, rho, [wx, wy, high]);
        }
    if (s.code === 3) flank(i, s, n, at, arc ? [cx, cy, rc] : null);
    if (s.code === 1 || Math.abs(z1 - z0) > 1e-9 || z0 < stock.min[2]! + eps || z0 >= stock.max[2]!) continue;
    for (let k = 0; k < n; k++) {
      const [x, y, lx, ly] = at((k + 0.5) / n);
      if (!inStock(x, y) || index.swept(x, y, z0 - eps)) continue;
      if (g.gone && [0, 0.8, -0.8].every((w) => gone(x + lx * w * s.r, y + ly * w * s.r, z0 - eps))) continue;
      if (s.code === 3) addLack(out, 'cone', i);
      else if (!s.rc) addLack(out, 'flat', i);
      else put(i, 'floor', s.rc, s.rc, 0, [x, y, z0]);
      break;
    }
  }
  /** 639차: 원뿔 날의 옆면이 낸 겉. 살이 남은 가장 낮은 데가 반지름이 가장 작아 가장 거칠다 */
  function flank(i: number, s: PreparedTool, n: number, at: (w: number) => [x: number, y: number, lx: number, ly: number], turn: readonly [cx: number, cy: number, rc: number] | null): void {
    const [z0, z1] = [p(i, 2), p(i, 5)];
    if (!(s.slope > 0)) return;
    const size = Math.hypot(1, s.slope);
    const [out1, down] = [s.slope / size, 1 / size];
    for (const side of [1, -1] as const)
      for (let k = 0; k < n; k++) {
        const w = (k + 0.5) / n;
        const [x, y, lx, ly] = at(w);
        const z = z0 + (z1 - z0) * w;
        const top = Math.min(s.r, s.flat + (stock.max[2]! - z) / s.slope);
        const spot = (rho: number, off: number): [number, number, number] => [x + lx * side * (rho + off * out1), y + ly * side * (rho + off * out1), z + (rho - s.flat) * s.slope - off * down];
        /** 날에서 반지름 rho인 데가 깎은 겉이 남아 있나 */
        const left = (rho: number): boolean => {
          const [a, b, c] = spot(rho, eps);
          return inStock(a, b) && c > stock.min[2]! && c < stock.max[2]! && !index.swept(a, b, c) && !gone(a, b, c);
        };
        const steps = 24;
        const least = s.flat + Math.min(2 * eps, (top - s.flat) / 2);
        let [lo, hi] = [0, 0];
        for (let q = 0; q <= steps && !hi; q++) {
          const rho = least + (top - least) * (q / steps) * (1 - 1e-6);
          if (rho > 0 && left(rho)) hi = rho;
          else lo = rho;
        }
        if (!hi) continue;
        // 날 끝까지 살이거나, 오르내리며 깎아 원뿔의 꼴이 그대로 남지 않는다
        if (hi <= least || Math.abs(z1 - z0) > 1e-9) {
          addLack(out, 'cone', i);
          continue;
        }
        for (let q = 0; q < 30; q++) {
          const mid = (lo + hi) / 2;
          if (left(mid)) hi = mid;
          else lo = mid;
        }
        // 물은 점은 겉에서 eps만큼 안쪽이고 벽을 깎은 날은 반만큼 넉넉히 본다: 그 차이만큼 되돌린 데가 벽과 만나는 선이다
        hi = Math.min(top, hi + eps * Math.max(0, out1 - 0.5));
        const rho = turn ? (lx * side * (turn[0] - x) + ly * side * (turn[1] - y) > 0 ? turn[2] : -turn[2]) : 0;
        if (rho > 0 && rho <= hi) continue;
        const own = bite(i);
        const here = spot(hi, 0);
        if (smoother(i, s, here, lx, ly, typeof own === 'string' ? Infinity : coneRidge(hi, own, rho))) continue;
        put(i, 'chamfer', hi, hi, rho, here, null, null, out1);
      }
  }
  /** 같은 비탈을 더 곱게(같으면 더 뒤에서) 지난 다른 원뿔 날이 있나 */
  function smoother(i: number, s: PreparedTool, [x, y, z]: readonly number[], nx: number, ny: number, h: number): boolean {
    for (const o of index.at(x!, y!)) {
      const t = shapeOf(m.tool[o]!)!;
      if (o === i || t.code !== 3 || Math.abs(t.slope - s.slope) > 1e-6 || Math.abs(p(o, 5) - p(o, 2)) > 1e-9 || vertical(o)) continue;
      const [far, low] = index.near(o, x!, y!);
      if (low >= z! || far > t.r || Math.abs(far - t.flat - (z! - low) / t.slope) > same) continue;
      const a = m.arc[o]!;
      let rho = 0;
      if (m.kind[o] === MOVE_ARC && a >= 0 && !m.arcPlane[a]) {
        const [cx, cy] = [m.arcCenter[a * 3]!, m.arcCenter[a * 3 + 1]!];
        const rc = Math.hypot(p(o, 0) - cx, p(o, 1) - cy);
        rho = Math.hypot(x! - cx, y! - cy) < rc ? rc : -rc;
      } else if (Math.abs((p(o, 3) - p(o, 0)) * nx + (p(o, 4) - p(o, 1)) * ny) > 0.05 * Math.hypot(p(o, 3) - p(o, 0), p(o, 4) - p(o, 1))) continue;
      const v = bite(o);
      if (typeof v === 'string') continue;
      const v2 = coneRidge(far, v, rho);
      if (v2 < h * (1 - 1e-9) || (v2 <= h * (1 + 1e-9) && o > i)) return true;
    }
    return false;
  }
  /** 같은 벽을 더 곱게(같으면 더 뒤에서) 지난 다른 이동이 있나 */
  function finer(i: number, x: number, y: number, z: number, nx: number, ny: number, h: number): boolean {
    for (const o of index.at(x, y)) {
      if (o === i || index.lowest[o]! >= z || vertical(o)) continue;
      const s = shapeOf(m.tool[o]!)!;
      const [far, low] = index.near(o, x, y);
      if (Math.abs(far - s.r) > same || low + s.rc > z) continue;
      const a = m.arc[o]!;
      let rho = 0;
      if (m.kind[o] === MOVE_ARC && a >= 0 && !m.arcPlane[a]) {
        const [cx, cy] = [m.arcCenter[a * 3]!, m.arcCenter[a * 3 + 1]!];
        const rc = Math.hypot(p(o, 0) - cx, p(o, 1) - cy);
        rho = Math.hypot(x - cx, y - cy) < rc ? rc : -rc;
      } else if (Math.abs((p(o, 3) - p(o, 0)) * nx + (p(o, 4) - p(o, 1)) * ny) > 0.05 * Math.hypot(p(o, 3) - p(o, 0), p(o, 4) - p(o, 1))) continue;
      const v = bite(o);
      if (typeof v === 'string') continue;
      const t = ridge(s.r, v, rho);
      if (t < h * (1 - 1e-9) || (t <= h * (1 + 1e-9) && o > i)) return true;
    }
    return false;
  }
  yield;

  // ───────────────────────── 볼과 불 노즈의 코너 ─────────────────────────
  if (!round) return out;
  const tracks = new Map<number, Track>();
  let extent = mm;
  for (let q = 0; q < cuts.length; q++) {
    if (q % STEP === STEP - 1) yield;
    const i = cuts[q]!;
    const s = shapeOf(m.tool[i]!)!;
    let t = tracks.get(m.tool[i]!);
    if (!t) tracks.set(m.tool[i]!, (t = { s, tool: m.tool[i]!, seg: [], dir: new Float64Array(0), move: [], open: [], cells: [], size: 0, x0: 0, y0: 0, nx: 0, ny: 0, stamp: new Int32Array(0) }));
    if (vertical(i)) continue;
    const up = s.code === 3 ? (s.r - s.flat) * s.slope : s.rc;
    eachChord(m, i, 1, 0.0005 * mm, (ax, ay, az, bx, by, bz) => {
      if (Math.hypot(bx - ax, by - ay, bz - az) < 1e-9) return;
      const k = t.move.length;
      let open = 3;
      if (k) {
        const l = t.seg;
        const o = (k - 1) * 6;
        // 앞 조각에서 곧게 이어지면 끝이 아니다
        if (Math.hypot(l[o + 3]! - ax, l[o + 4]! - ay, l[o + 5]! - az - up) < 1e-6) {
          const [u, v] = [[l[o + 3]! - l[o]!, l[o + 4]! - l[o + 1]!, l[o + 5]! - l[o + 2]!], [bx - ax, by - ay, bz - az]];
          if ((u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!) / (Math.hypot(u[0]!, u[1]!, u[2]!) * Math.hypot(v[0]!, v[1]!, v[2]!)) > 0.95) {
            t.open[k - 1]! &= 1;
            open = 2;
          }
        }
      }
      (t.seg as number[]).push(ax, ay, az + up, bx, by, bz + up);
      t.move.push(i);
      t.open.push(open);
    });
  }
  for (const t of tracks.values()) {
    yield;
    const n = t.move.length;
    t.seg = Float64Array.from(t.seg);
    t.dir = new Float64Array(n * 3);
    for (let k = 0; k < n; k++) {
      const v = [0, 1, 2].map((a) => t.seg[k * 6 + 3 + a]! - t.seg[k * 6 + a]!);
      const l = Math.hypot(v[0]!, v[1]!, v[2]!);
      for (const a of [0, 1, 2]) t.dir[k * 3 + a] = v[a]! / l;
    }
    let [x1, y1, long] = [-Infinity, -Infinity, 0];
    [t.x0, t.y0] = [Infinity, Infinity];
    for (let k = 0; k < n; k++)
      for (const o of [0, 3]) {
        const [x, y] = [t.seg[k * 6 + o]!, t.seg[k * 6 + o + 1]!];
        [t.x0, t.y0, x1, y1] = [Math.min(t.x0, x), Math.min(t.y0, y), Math.max(x1, x), Math.max(y1, y)];
        if (o) long += Math.hypot(x - t.seg[k * 6]!, y - t.seg[k * 6 + 1]!);
      }
    if (!n) continue;
    extent = Math.max(extent, x1 - t.x0, y1 - t.y0);
    t.size = Math.max((x1 - t.x0) / 400, (y1 - t.y0) / 400, t.s.r / 2, long / 2e6, 0.05 * mm);
    [t.nx, t.ny] = [Math.floor((x1 - t.x0) / t.size) + 1, Math.floor((y1 - t.y0) / t.size) + 1];
    t.cells = Array.from({ length: t.nx * t.ny });
    t.stamp = new Int32Array(n).fill(-1);
    for (let k = 0; k < n; k++) {
      if (k % STEP === STEP - 1) yield;
      const [ax, ay, bx, by] = [t.seg[k * 6]!, t.seg[k * 6 + 1]!, t.seg[k * 6 + 3]!, t.seg[k * 6 + 4]!];
      const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / t.size) * 2 + 1;
      let last = -1;
      for (let e = 0; e <= steps; e++) {
        const c = cellOf(t, ax + ((bx - ax) * e) / steps, ay + ((by - ay) * e) / steps);
        if (c !== last) (t.cells[c] ??= []).push(k);
        last = c;
      }
    }
  }
  function cellOf(t: Track, x: number, y: number): number {
    const on = (v: number, n: number): number => Math.min(n - 1, Math.max(0, Math.floor(v / t.size)));
    return on(y - t.y0, t.ny) * t.nx + on(x - t.x0, t.nx);
  }
  let ask = 0;
  let work = 0;
  /** 점 둘레 far 안의 칸에 든 조각마다 */
  function around(t: Track, x: number, y: number, far: number, use: (id: number) => void): void {
    ask++;
    const on = (v: number, n: number): number => Math.min(n - 1, Math.max(0, Math.floor(v / t.size)));
    if (x + far < t.x0 || y + far < t.y0 || x - far > t.x0 + t.nx * t.size || y - far > t.y0 + t.ny * t.size) return;
    const [k0, k1, j1] = [on(x - far - t.x0, t.nx), on(x + far - t.x0, t.nx), on(y + far - t.y0, t.ny)];
    for (let j = on(y - far - t.y0, t.ny); j <= j1; j++)
      for (let k = k0; k <= k1; k++) {
        const cell = t.cells[j * t.nx + k];
        if (!cell) continue;
        for (const id of cell) {
          if (t.stamp[id] === ask) continue;
          t.stamp[id] = ask;
          use(id);
        }
      }
  }
  /** 가로지르는 길을 볼 만큼 길의 쪽이 여럿인가 */
  const mixed = turns();
  const ridges: Ridge[] = [];

  /** 바로 앞에서 본 자리가 낸 답을 다른 이동에도 적는 것 */
  const recent: ((move: number) => void)[] = [];
  const note = (i: number, f: (move: number) => void): void => {
    recent.push(f);
    f(i);
  };
  /** 볼 조각의 수와, 앞의 공구에서 본 수 */
  const all = [...tracks.values()].reduce((n, t) => n + (t.s.rc ? t.move.length : 0), 0);
  let before = 0;
  for (const t of tracks.values()) {
    if (!t.s.rc) continue;
    const { s } = t;
    const flat = s.r - s.rc;
    let gone = Infinity;
    for (let k = 0; k < t.move.length; k++) {
      const [ax, ay, az, bx, by, bz] = t.seg.slice(k * 6, k * 6 + 6) as unknown as [number, number, number, number, number, number];
      const len = Math.hypot(bx - ax, by - ay, bz - az);
      const i = t.move[k]!;
      const flatLen = Math.hypot(bx - ax, by - ay);
      if (t.open[k]! & 1) gone = Infinity;
      if (m.flags[i]! & FLAG_START_EST || flatLen < 1e-9) continue;
      const each = Math.max(s.rc / 2, 0.1 * mm);
      // 짧은 조각이 이어지면 반지름의 반마다 한 번만 보고, 사이의 이동은 바로 앞에서 본 이웃을 제 이송으로 쓴다
      const n = gone + len >= each ? Math.max(1, Math.min(64, Math.ceil(len / each))) : 0;
      gone = n ? 0 : gone + len;
      if (n) recent.length = 0;
      else if (t.move[k - 1] !== i) for (const f of recent) f(i);
      for (let e = 0; e < n; e++) {
        if (++work % 64 === 0) {
          g.say?.(early + ((1 - early) * (before + k)) / all);
          yield;
        }
        const d = [(bx - ax) / len, (by - ay) / len, (bz - az) / len];
        const see = (w: number): boolean => look(t, i, [ax + (bx - ax) * w, ay + (by - ay) * w, az + (bz - az) * w], d, flat);
        const w = (e + 0.5) / n;
        // 가로지르는 길이 깎아 낸 골은 자리마다 높이가 다르다: 그 길들 사이마다 보아 이 구간에서 가장 높은 데를 찾는다
        ridges.length = 0;
        if (!see(w)) continue;
        // 깎인 골은 자리마다 달라 다음 조각에 옮겨 적지 못한다
        gone = Infinity;
        for (const r of ridges.splice(0)) {
          yield;
          see(w + tallest(r, d, len / n / 2) / len);
        }
      }
      // 길이 꺾이거나 끝나는 데
      if (t.open[k]! & 2 && s.code === 1) corner(t, i, k, [(bx - ax) / len, (by - ay) / len, (bz - az) / len]);
    }
    before += t.move.length;
  }
  return out;

  /** 길 위의 한 자리에서, 길에 직교한 단면을 본다. 답 = 가로지르는 길에 깎인 골이 있나 */
  function look(t: Track, i: number, c: readonly number[], d: readonly number[], flat: number): boolean {
    const { s } = t;
    let shaved = false;
    const h = Math.hypot(d[0]!, d[1]!);
    // 단면의 옆(수평)과 위
    const side = [-d[1]! / h, d[0]! / h, 0];
    const up = [-(d[2]! * d[0]!) / h, -(d[2]! * d[1]!) / h, h];
    const [cx, cy, cz, dx, dy, dz, sx, sy, ux, uy, uz] = [c[0]!, c[1]!, c[2]!, d[0]!, d[1]!, d[2]!, side[0]!, side[1]!, up[0]!, up[1]!, up[2]!];
    /** 단면의 선을 따라 far까지, 길 쪽으로 wide까지 칸을 걸으며 걸친 조각을 모은다. 거짓 = 같은 길을 더 곱게(같으면 더 뒤에서) 다시 지났다 */
    const walk = (list: Near[], o: Track, far: number, wide: number): boolean => {
      const reach = s.r + o.s.r;
      const [seg, dir] = [o.seg, o.dir];
      ask++;
      const stepA = o.size / 2;
      let seen = -1;
      const from = -Math.floor(wide / stepA) * stepA;
      for (let w = from; w <= wide; w += stepA)
        for (let a = -far - stepA; a <= far + stepA; a += stepA) {
          const x = cx + sx * a + (dx / h) * w;
          const y = cy + sy * a + (dy / h) * w;
          if (x < o.x0 - o.size || y < o.y0 - o.size || x > o.x0 + (o.nx + 1) * o.size || y > o.y0 + (o.ny + 1) * o.size) continue;
          const at = cellOf(o, x, y);
          if (at === seen) continue;
          seen = at;
          const cell = o.cells[at];
          if (!cell) continue;
          for (const id of cell) {
            if (o.stamp[id] === ask) continue;
            o.stamp[id] = ask;
            const q = id * 6;
            const u0 = (seg[q]! - cx) * dx + (seg[q + 1]! - cy) * dy + (seg[q + 2]! - cz) * dz;
            const u1 = (seg[q + 3]! - cx) * dx + (seg[q + 4]! - cy) * dy + (seg[q + 5]! - cz) * dz;
            let w1: number;
            let e = 0;
            const [gx, gy, gz] = [dir[id * 3]!, dir[id * 3 + 1]!, dir[id * 3 + 2]!];
            if (u0 <= 0 !== u1 <= 0) {
              // 많이 엇갈린 길은 이웃이 아니다(가로지르는 길은 골의 꼭대기에서 따로 본다)
              if (Math.abs(gx * dx + gy * dy + gz * dz) < ALONG) continue;
              w1 = u0 / (u0 - u1);
            } else {
              // 길의 끝에 선 공구가 이 단면에 걸친 만큼
              const end = Math.abs(u0) < Math.abs(u1) ? 0 : 1;
              e = Math.abs(end ? u1 : u0);
              if (e >= o.s.rc || !(o.open[id]! & (end ? 2 : 1)) || o.s.code === 3) continue;
              w1 = end;
            }
            const vx = seg[q]! + (seg[q + 3]! - seg[q]!) * w1 - cx;
            const vy = seg[q + 1]! + (seg[q + 4]! - seg[q + 1]!) * w1 - cy;
            const vz = seg[q + 2]! + (seg[q + 5]! - seg[q + 2]!) * w1 - cz;
            let a1 = vx * sx + vy * sy;
            let b1 = vx * ux + vy * uy + vz * uz;
            if (!e) {
              // 조금 엇갈렸으면 두 길 사이의 가장 가까운 거리로
              const off = (a1 * sx + b1 * ux) * gx + (a1 * sy + b1 * uy) * gy + b1 * uz * gz;
              const l2 = a1 * a1 + b1 * b1;
              const k = l2 > 0 ? Math.sqrt(Math.max(0, 1 - (off * off) / l2)) : 1;
              a1 *= k;
              b1 *= k;
            }
            if (Math.abs(a1) >= reach || Math.abs(b1) >= s.rc + o.s.r + reach) continue;
            if (!e && a1 * a1 + b1 * b1 < same * same && Math.abs(o.s.rc - s.rc) < 1e-9 && Math.abs(o.s.r - s.r) < 1e-9) {
              // 같은 길을 다시 지났다: 더 고운 것, 같으면 뒤의 것
              const j = o.move[id]!;
              if (j === i) continue;
              const [mine, its] = [bite(i), bite(j)];
              if (typeof its === 'number' && (typeof mine === 'string' || its < mine * (1 - 1e-9) || (its <= mine * (1 + 1e-9) && j > i))) return false;
              continue;
            }
            list.push({ a: a1, b: b1, s: o.s, e });
          }
        }
      return true;
    };
    const sectors: [number, number, number][] = flat > 1e-9 ? [[-flat, Math.PI, 1.5 * Math.PI], [flat, 1.5 * Math.PI, TAU]] : [[0, Math.PI, TAU]];
    // 640차: 촘촘히 훑은 바닥에서는 바로 옆의 길들이 날을 다 덮는다. 가까운 칸만 보고 다 덮였으면 더 볼 것이 없다
    const near: Near[] = [];
    for (const o of tracks.values()) if (!walk(near, o, 0, 0)) return false;
    if (near.length && sectors.every(([a0, from, to]) => !gapsOf(coversBy(nearest(near), a0, s.rc, from, to), from, to).length)) return false;
    const list: Near[] = [];
    // 길이 오르내리면 단면이 기운 만큼 넓게
    for (const o of tracks.values()) if (!walk(list, o, s.r + o.s.r, Math.abs(dz) * (s.r + o.s.r) + o.size)) return false;
    const lead = nearest(list);
    const world = (a: number, b: number): [number, number, number] => [0, 1, 2].map((k) => c[k]! + side[k]! * a + up[k]! * b) as [number, number, number];
    const solid = (q: readonly number[]): boolean => inStock(q[0]!, q[1]!) && q[2]! > stock.min[2]! && q[2]! < stock.max[2]!;
    for (const [a0, from, to] of sectors) {
      // 640차: 가까운 것들이 남긴 틈에 닿지 않는 이웃은 답을 바꾸지 못한다(남는 틈은 그 틈의 안이다)
      const open = gapsOf(coversBy(lead, a0, s.rc, from, to), from, to);
      const gaps = list.length <= lead.length ? open : gapsOf(coversBy(list.filter((o) => lead.includes(o) || touches(o, a0, s.rc, open)), a0, s.rc, from, to), from, to);
      for (const { u, v, left, right } of gaps) {
        const skin = [0.5, 0.05, 0.95].some((w) => {
          const f = u + (v - u) * w;
          const q = world(a0 + (s.rc + eps) * Math.cos(f), (s.rc + eps) * Math.sin(f));
          return solid(q) && !gone(...q);
        });
        if (!skin) continue;
        if (s.code === 2 && Math.abs(d[2]!) > STEEP) {
          note(i, (j) => addLack(out, 'ramp', j));
          continue;
        }
        let some = false;
        for (const [f, x] of [[u, left], [v, right]] as const) {
          const o = x?.by;
          if (!o) continue;
          const [ka, kb] = [a0 + s.rc * Math.cos(f), s.rc * Math.sin(f)];
          const at3 = world(ka, kb);
          if (!solid(at3)) continue;
          const step = Math.hypot(x.ca - a0, o.b);
          if (step > Math.min(s.rc, o.s.rc)) {
            note(i, (j) => addLack(out, 'gap', j));
            some = true;
            continue;
          }
          // 두 원에 함께 닿는 선에서 만나는 점까지
          const sin = (s.rc - o.s.rc) / step;
          const [ea, eb] = [(x.ca - a0) / step, o.b / step];
          const out2 = ea * Math.sin(f) - eb * Math.cos(f) > 0 ? 1 : -1;
          const [na, nb] = [ea * sin - eb * out2 * Math.sqrt(1 - sin * sin), eb * sin + ea * out2 * Math.sqrt(1 - sin * sin)];
          const high = s.rc * (1 - (Math.cos(f) * na + Math.sin(f) * nb));
          const n3 = [0, 1, 2].map((k) => side[k]! * na + up[k]! * nb);
          const cut = mixed ? crossed(at3, n3, high, d) : 0;
          some = true;
          if (cut > 0) {
            shaved = true;
            ridges.push({ q: at3, n: n3, high });
          }
          if (cut >= high) continue;
          // 이웃한 길들이 휜 면을 따라 놓였으면, 골은 두 길을 잇는 곧은 면이 아니라 휜 면에서 잰다
          const bow = high * (s.code === 1 && s.rc === o.s.rc ? curve(list, o, [na, nb]) * s.rc : 0);
          const along = flat > 1e-9 ? flat / Math.max(1e-3, Math.abs(Math.cos(f))) + s.rc : s.r;
          note(i, (j) => put(j, s.code === 1 ? 'ball' : 'side', s.rc, along, 0, at3, { p: step, r2: o.s.rc, cut: cusp(s.rc, o.s.rc, step) - high - bow + cut, ...(flat > 1e-9 ? { nose: { flat, out: s.rc * Math.abs(Math.cos(f)), up: Math.abs(n3[2]!), wide: spread(j, at3) } } : {}) }, n3));
        }
        if (!some && s.code === 1) {
          const f = u + (v - u) / 2;
          const n3 = [0, 1, 2].map((k) => side[k]! * Math.cos(f) + up[k]! * Math.sin(f));
          note(i, (j) => put(j, 'ball', s.r, s.r, 0, world(s.rc * Math.cos(f), s.rc * Math.sin(f)), null, n3));
        }
      }
    }
    return shaved;
  }

  /** 왼쪽과 오른쪽에서 가장 가까운 것 하나씩, 더 낮은 것 가운데서도 하나씩(차례는 그대로) */
  function nearest(list: readonly Near[]): Near[] {
    if (list.length <= 6) return [...list];
    const best: (Near | null)[] = [null, null, null, null];
    const far = [Infinity, Infinity, Infinity, Infinity];
    for (const o of list) {
      if (o.e) continue;
      const k = (o.a < 0 ? 0 : 1) + (o.b < -same ? 2 : 0);
      const l2 = o.a * o.a + o.b * o.b;
      if (l2 < far[k]!) [best[k], far[k]] = [o, l2];
    }
    return list.filter((o) => best.includes(o));
  }
  function coversBy(list: readonly Near[], a0: number, r: number, from: number, to: number): Cover[] {
    const out: Cover[] = [];
    for (const o of list) coverBy(out, a0, r, from, to, o);
    return out;
  }
  /** 덮이지 않은 각도들과 그 양옆의 날 */
  function gapsOf(covers: Cover[], from: number, to: number): Gap[] {
    covers.sort((x, y) => x.from - y.from);
    let [at, by] = [from, null as Cover | null];
    const gaps: Gap[] = [];
    for (const x of covers) {
      if (x.from > at + 1e-9) gaps.push({ u: at, v: x.from, left: by, right: x });
      if (x.to > at) [at, by] = [x.to, x];
    }
    if (at < to - 1e-9) gaps.push({ u: at, v: to, left: by, right: null });
    return gaps;
  }
  /** 이웃 o가 그 틈들 가운데 하나에라도 닿을 수 있나(넉넉히) */
  function touches({ a, b, s, e }: Near, a0: number, r: number, gaps: readonly Gap[]): boolean {
    const flat = s.r - s.rc;
    for (const { u, v } of gaps) {
      const f = (u + v) / 2;
      // 틈의 가운데에서 틈의 끝까지(호의 길이는 그보다 길다)
      const half = ((v - u) / 2) * r + 1e-5 * r;
      const [x, z] = [a0 + r * Math.cos(f) - a, r * Math.sin(f) - b];
      const side = Math.abs(x);
      if ((side - flat) ** 2 + z * z < (s.rc + half) ** 2) return true;
      if (!e && ((side < flat + half && z > -s.rc - half) || (side < s.r + half && z > -half))) return true;
    }
    return false;
  }

  /** 원(가운데 a0, 반지름 r)의 아래 반에서 이웃 o가 덮는 각도 */
  function coverBy(to: Cover[], a0: number, r: number, lo: number, hi: number, o: Near): void {
    const add = (f: number, e: number, by: Near | null, ca: number): void => {
      const [u, v] = [Math.max(f, lo), Math.min(e, hi)];
      if (v > u + 1e-12) to.push({ from: u, to: v, by, ca });
    };
    const { a, b, s } = o;
    const flat = s.r - s.rc;
    // 끝에 선 공구가 비스듬히 걸친 만큼 작은 원
    const rc = o.e ? Math.sqrt(Math.max(0, s.rc * s.rc - o.e * o.e)) : s.rc;
    if (rc > 0)
      for (const ca of flat > 1e-9 ? [a - flat, a + flat] : [a]) {
        const [x, y] = [ca - a0, b];
        const d = Math.hypot(x, y);
        if (d >= r + rc || r >= d + rc) continue;
        if (rc >= d + r) {
          add(lo, hi, o, ca);
          continue;
        }
        const half = Math.acos(Math.max(-1, Math.min(1, (d * d + r * r - rc * rc) / (2 * d * r))));
        const mid = Math.atan2(y, x);
        for (const turn of [0, TAU]) add(mid + turn - half, mid + turn + half, o, ca);
        if (mid < 0) add(mid + 2 * TAU - half, mid + 2 * TAU + half, o, ca);
      }
    // 평평한 바닥 위와 자루(끝에 선 공구에서는 자루를 보지 않는다)
    const box = (from: number, end: number, low: number): void => {
      if (end <= a0 - r || from >= a0 + r || low >= 0) return;
      const on = (v: number): number => TAU - Math.acos(Math.max(-1, Math.min(1, (v - a0) / r)));
      const [u, v] = [on(from), on(end)];
      if (low <= -r) return add(u, v, null, a);
      const k = Math.asin(-low / r);
      add(Math.max(u, Math.PI), Math.min(v, Math.PI + k), null, a);
      add(Math.max(u, TAU - k), Math.min(v, TAU), null, a);
    };
    if (o.e) return;
    if (flat > 1e-9 && s.code !== 3) box(a - flat, a + flat, b - rc);
    box(a - s.r, a + s.r, b);
  }

  /** 골의 꼭대기 q에서 살 쪽(n)으로, 가로지르는 길이 깎아 낸 깊이(high까지) */
  function crossed(q: readonly number[], n: readonly number[], high: number, d: readonly number[]): number {
    let cut = 0;
    for (const o of tracks.values()) if (o.s.code !== 3) around(o, q[0]!, q[1]!, o.s.r, (id) => void (Math.abs(aim(o, id, d)) < ALONG && (cut = deeper(o, id, q, n, high, cut))));
    return cut;
  }
  /** 조각이 가는 쪽과 d 사이의 코사인 */
  function aim(o: Track, id: number, d: readonly number[]): number {
    return o.dir[id * 3]! * d[0]! + o.dir[id * 3 + 1]! * d[1]! + o.dir[id * 3 + 2]! * d[2]!;
  }
  /** 이미 cut만큼 깎인 데를 이 조각이 더 깎은 깊이(high까지). 그 길도 날 하나마다 골을 남기므로 그만큼은 깎지 못한 것으로 본다 */
  function deeper(o: Track, id: number, q: readonly number[], n: readonly number[], high: number, cut: number): number {
    const deep0 = cut + 1e-7 * mm;
    if (cut >= high || !inside(o, id, q[0]! + n[0]! * deep0, q[1]! + n[1]! * deep0, q[2]! + n[2]! * deep0)) return cut;
    const s = bite(o.move[id]!);
    const rise = typeof s === 'number' ? Math.min(high, ridge(o.s.r, s)) : 0;
    const deep = (v: number): boolean => inside(o, id, q[0]! + n[0]! * (v + rise), q[1]! + n[1]! * (v + rise), q[2]! + n[2]! * (v + rise));
    if (!deep(deep0)) return cut;
    if (deep(high)) return high;
    let [lo, hi] = [cut, high];
    for (let e = 0; e < 24; e++) {
      const mid = (lo + hi) / 2;
      if (deep(mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  }
  /** 골의 꼭대기를 길을 따라 앞뒤로 half까지 옮겨 볼 때, 가로지르는 길에 가장 덜 깎인 데까지의 거리 */
  function tallest({ q, n, high }: Ridge, d: readonly number[], half: number): number {
    // 가로지르는 조각마다 가장 많이 깎은 자리: 이 자리들 사이에서는 봉우리가 하나다
    const marks = [-half, half];
    const mark = (t: number): void => void (Math.abs(t) < half && marks.push(t));
    const near: [Track, number][] = [];
    for (const o of tracks.values()) {
      if (o.s.code === 3) continue;
      around(o, q[0]!, q[1]!, o.s.r + half, (id) => {
        const c = aim(o, id, d);
        if (Math.abs(c) >= ALONG) return;
        const [gx, gy, gz] = [o.dir[id * 3]!, o.dir[id * 3 + 1]!, o.dir[id * 3 + 2]!];
        const [x, y, z] = [o.seg[id * 6]! - q[0]!, o.seg[id * 6 + 1]! - q[1]!, o.seg[id * 6 + 2]! - q[2]!];
        const [on, off] = [x * d[0]! + y * d[1]! + z * d[2]!, x * gx + y * gy + z * gz];
        const len = Math.hypot(o.seg[id * 6 + 3]! - o.seg[id * 6]!, o.seg[id * 6 + 4]! - o.seg[id * 6 + 1]!, o.seg[id * 6 + 5]! - o.seg[id * 6 + 2]!);
        // 골을 따라간 선과 이 조각이 가장 가까운 데(조각의 끝일 수 있다)
        const w = Math.min(len, Math.max(0, (on * c - off) / (1 - c * c)));
        const t = Math.min(half, Math.max(-half, on + w * c));
        const v = Math.min(len, Math.max(0, t * c - off));
        // 볼의 중심보다 낮은 데는 길에서 반지름 안에 든 것만 깎는다
        if (o.s.code === 1 && high + Math.abs(d[2]!) * half < Math.min(z, z + gz * len) && Math.hypot(x + gx * v - d[0]! * t, y + gy * v - d[1]! * t, z + gz * v - d[2]! * t) >= o.s.r) return;
        near.push([o, id]);
        mark(on + w * c);
      });
    }
    marks.sort((a, b) => a - b);
    const left = (t: number): number => {
      const at = [q[0]! + d[0]! * t, q[1]! + d[1]! * t, q[2]! + d[2]! * t];
      return high - near.reduce((cut, [o, id]) => deeper(o, id, at, n, high, cut), 0);
    };
    const parts = [0.02, 0.25, 0.5, 0.75, 0.98];
    const peaks: { at: number; h: number; lo: number; hi: number }[] = [];
    for (let k = 0; k + 1 < marks.length; k++) {
      const [a, b] = [marks[k]!, marks[k + 1]!];
      if (b - a < 1e-9) continue;
      const peak = { at: a, h: -1, lo: a, hi: b };
      for (const [e, w] of parts.entries()) {
        const at = a + (b - a) * w;
        const h = left(at);
        if (h > peak.h) Object.assign(peak, { at, h, lo: a + (b - a) * (parts[e - 1] ?? 0), hi: a + (b - a) * (parts[e + 1] ?? 1) });
      }
      peaks.push(peak);
    }
    // 봉우리가 표본 사이에 있으면 잰 것이 낮으므로, 가장 높은 것의 절반이 넘는 구간은 모두 다듬어 본다
    const top = peaks.reduce((h, x) => Math.max(h, x.h), 0);
    let best = { at: 0, h: -1 };
    for (const x of peaks) {
      if (x.h < top / 2) continue;
      let [lo, hi] = [x.lo, x.hi];
      for (let k = 0; k < 16; k++) {
        const [u, v] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
        if (left(u) < left(v)) lo = u;
        else hi = v;
      }
      const at = (lo + hi) / 2;
      const h = left(at);
      for (const y of [x, { at, h }]) if (y.h > best.h) best = y;
    }
    return best.at;
  }
  /** 조각을 따라간 날 안의 점인가 */
  function inside(o: Track, id: number, x: number, y: number, z: number): boolean {
    const k = id * 6;
    const l = o.seg;
    const [ax, ay, az] = [l[k]!, l[k + 1]!, l[k + 2]!];
    const [gx, gy, gz] = [l[k + 3]! - ax, l[k + 4]! - ay, l[k + 5]! - az];
    const flat = o.s.r - o.s.rc;
    const l2 = gx * gx + gy * gy;
    const wh = l2 > 1e-18 ? Math.min(1, Math.max(0, ((x - ax) * gx + (y - ay) * gy) / l2)) : 0;
    const far = Math.hypot(x - ax - gx * wh, y - ay - gy * wh);
    const c = az + gz * wh;
    if (far >= o.s.r) return false;
    if (z >= c) return true;
    if (flat > 1e-9) return far < flat ? z > c - o.s.rc : Math.hypot(far - flat, z - c) < o.s.rc;
    const l3 = l2 + gz * gz;
    const w = Math.min(1, Math.max(0, ((x - ax) * gx + (y - ay) * gy + (z - az) * gz) / l3));
    return Math.hypot(x - ax - gx * w, y - ay - gy * w, z - az - gz * w) < o.s.rc;
  }
  /** 많이 엇갈린 조각들이 함께 있나 */
  function turns(): boolean {
    for (const t of tracks.values()) {
      const first = [t.seg[3]! - t.seg[0]!, t.seg[4]! - t.seg[1]!];
      const l = Math.hypot(first[0]!, first[1]!);
      for (let k = 0; k < t.move.length; k++) {
        const v = [t.seg[k * 6 + 3]! - t.seg[k * 6]!, t.seg[k * 6 + 4]! - t.seg[k * 6 + 1]!];
        if (Math.abs(first[0]! * v[0]! + first[1]! * v[1]!) < ALONG * l * Math.hypot(v[0]!, v[1]!)) return true;
      }
    }
    return tracks.size > 1;
  }

  /** 662차: 위에서 본 원호를 도는 길이면, 골의 꼭대기에서 날 사이가 공구의 가운데보다 몇 배 벌어지나(안쪽의 골은 좁아지지만 그쪽 이웃의 것이 더 높다) */
  function spread(i: number, at: readonly number[]): number {
    const a = m.arc[i]!;
    if (m.kind[i] !== MOVE_ARC || a < 0 || m.arcPlane[a]) return 1;
    const [cx, cy] = [m.arcCenter[a * 3]!, m.arcCenter[a * 3 + 1]!];
    return Math.max(1, Math.hypot(at[0]! - cx, at[1]! - cy) / Math.hypot(p(i, 0) - cx, p(i, 1) - cy));
  }
  /** 가는 길이 면에 직교하는 쪽으로 휜 반지름(+ 볼록 · − 오목). n = 살 쪽 */
  function bendOf(i: number, n: readonly number[], at: readonly number[]): number {
    const a = m.arc[i]!;
    if (m.kind[i] === MOVE_ARC && a >= 0) {
      // 원호가 도는 평면이 면에 서 있는 만큼만
      const axis = m.arcPlane[a] === 0 ? 2 : m.arcPlane[a] === 1 ? 1 : 0;
      const c = [0, 1, 2].map((k) => (k === axis ? 0 : m.arcCenter[a * 3 + k]! - at[k]!));
      const e = [0, 1, 2].map((k) => (k === axis ? 0 : m.arcCenter[a * 3 + k]! - p(i, k)));
      const r = Math.hypot(e[0]!, e[1]!, e[2]!);
      const l = Math.hypot(c[0]!, c[1]!, c[2]!) || 1;
      const k = (c[0]! * n[0]! + c[1]! * n[1]! + c[2]! * n[2]!) / l / r;
      return Math.abs(k) > 1e-6 ? 1 / k : 0;
    }
    // 짧은 직선으로 이은 곡면: 앞뒤 이동과 꺾인 만큼. 볼록하게 휜 것은 고르게 휘었는지 알 수 없어 빼지 않는다
    // n과 d는 바로 앞에서 본 자리의 것일 수 있으므로, 꺾인 만큼은 이 이동의 쪽에서 잰다
    let k = 0;
    const g = [0, 1, 2].map((q) => p(i, q + 3) - p(i, q));
    const own = Math.hypot(g[0]!, g[1]!, g[2]!);
    for (const o of [i - 1, i + 1]) {
      if (o < 0 || o >= m.count || m.kind[o] === MOVE_RAPID || m.tool[o] !== m.tool[i] || m.arc[o]! >= 0) continue;
      const v = [0, 1, 2].map((q) => p(o, q + 3) - p(o, q));
      const l = Math.hypot(v[0]!, v[1]!, v[2]!);
      if (l < 1e-9 || own < 1e-9 || (v[0]! * g[0]! + v[1]! * g[1]! + v[2]! * g[2]!) / l / own < 0.9) continue;
      const turn = [0, 1, 2].reduce((s, q) => s + (v[q]! / l - g[q]! / own) * n[q]!, 0) * (o < i ? -1 : 1);
      k = Math.min(k, turn / ((l + own) / 2));
    }
    return k < -1e-6 ? 1 / k : 0;
  }
  /** 이웃한 길들의 가운데가 놓인 곡선의 휨(1/반지름): + 오목한 면, − 볼록한 면 */
  function curve(list: readonly Near[], o: Near, n: readonly [number, number]): number {
    // 위에 떠 있는 황삭의 길이 아니라 면에 놓인 길: 그 쪽에서 살 쪽으로 가장 기운 것(같은 곡선 위의 점이면 어느 것이든 휨이 같다)
    const next = (a: number, b: number, ex: number, ey: number, far: number): Near | null => {
      let [best, d] = [null as Near | null, -Infinity];
      for (const x of list) {
        const [u, v] = [x.a - a, x.b - b];
        const l = Math.hypot(u, v);
        const lean = (u * n[0] + v * n[1]) / l;
        if (x.e || x.s.rc !== o.s.rc || l < same || l >= far || u * ex + v * ey < 0.7 * l || lean <= d) continue;
        [best, d] = [x, lean];
      }
      return best;
    };
    const l = Math.hypot(o.a, o.b);
    const [ex, ey] = [o.a / l, o.b / l];
    const [back, fore] = [next(0, 0, -ex, -ey, 2.5 * l), next(o.a, o.b, ex, ey, 2.5 * l)];
    /** 세 점의 휨: 가운데 점이 살 쪽으로 나와 있으면 오목 */
    const bend = (a: readonly number[], b: readonly number[], c: readonly number[]): number => {
      const [u, v, w] = [[b[0]! - a[0]!, b[1]! - a[1]!], [c[0]! - b[0]!, c[1]! - b[1]!], [c[0]! - a[0]!, c[1]! - a[1]!]];
      const k = (2 * Math.abs(u[0]! * v[1]! - u[1]! * v[0]!)) / (Math.hypot(u[0]!, u[1]!) * Math.hypot(v[0]!, v[1]!) * Math.hypot(w[0]!, w[1]!));
      return (v[0]! / Math.hypot(v[0]!, v[1]!) - u[0]! / Math.hypot(u[0]!, u[1]!)) * n[0] + (v[1]! / Math.hypot(v[0]!, v[1]!) - u[1]! / Math.hypot(u[0]!, u[1]!)) * n[1] < 0 ? k : -k;
    };
    const ks = [...(back ? [bend([back.a, back.b], [0, 0], [o.a, o.b])] : []), ...(fore ? [bend([0, 0], [o.a, o.b], [fore.a, fore.b])] : [])];
    // 두 쪽이 함께 휜 만큼만: 한쪽만 꺾인 것은 면의 끝이나 다른 면이다. 볼록한 것은 한쪽만 보고 빼지 않는다
    const [k, l2] = [ks[0] ?? 0, ks[1] ?? Math.max(0, ks[0] ?? 0)];
    return k * l2 <= 0 ? 0 : Math.sign(k) * Math.min(Math.abs(k), Math.abs(l2), 1 / o.s.rc);
  }

  /** 길이 꺾인 자리에 선 볼에서 꺾인 바깥으로: 바깥 길에 덮이는 데까지가 귀의 골이다 */
  function corner(t: Track, i: number, k: number, d: readonly number[]): void {
    const l = t.seg;
    const o = (k + 1) * 6;
    const c = [l[k * 6 + 3]!, l[k * 6 + 4]!, l[k * 6 + 5]!];
    if (k + 1 >= t.move.length || Math.hypot(l[o]! - c[0]!, l[o + 1]! - c[1]!, l[o + 2]! - c[2]!) > 1e-6) return;
    const v = [0, 1, 2].map((q) => l[o + 3 + q]! - l[o + q]!);
    const size = Math.hypot(v[0]!, v[1]!, v[2]!);
    const b = [0, 1, 2].map((q) => d[q]! - v[q]! / size);
    const lb = Math.hypot(b[0]!, b[1]!, b[2]!);
    // 되돌아가는 길에는 바깥이 없고, 조금 꺾인 데는 골이 거의 같다
    if (lb < 0.4 || lb > 1.95) return;
    let n = [d[1]! * v[2]! - d[2]! * v[1]!, d[2]! * v[0]! - d[0]! * v[2]!, d[0]! * v[1]! - d[1]! * v[0]!];
    const ln = Math.hypot(n[0]!, n[1]!, n[2]!);
    n = n.map((x) => (n[2]! < 0 ? x : -x) / ln);
    const { r } = t.s;
    const at = (x: number): [number, number, number] => [0, 1, 2].map((q) => c[q]! + (b[q]! / lb) * x + n[q]! * Math.sqrt(r * r - x * x)) as [number, number, number];
    const near: [Track, number][] = [];
    for (const q of tracks.values()) around(q, c[0]!, c[1]!, 1.5 * r + q.s.r, (id) => void (q.s.code !== 3 && !(q === t && (id === k || id === k + 1)) && near.push([q, id])));
    const open = (x: number): boolean => {
      const [px, py, pz] = at(x);
      return !near.some(([q, id]) => inside(q, id, px, py, pz));
    };
    const [px, py, pz] = at(0);
    if (!inStock(px, py) || pz <= stock.min[2]! || pz >= stock.max[2]! || !open(1e-4 * r) || gone(px, py, pz - eps)) return;
    let [lo, hi] = [0, 0];
    for (let q = 1; q <= 40 && !hi; q++) {
      const x = (q / 40) * 0.5 * r;
      if (open(x)) lo = x;
      else hi = x;
    }
    if (!hi) return;
    for (let q = 0; q < 30; q++) {
      const mid = (lo + hi) / 2;
      if (open(mid)) lo = mid;
      else hi = mid;
    }
    if (lo > same) put(i, 'ball', r, r, 0, at(lo), { p: 2 * lo, r2: r, cut: 0 });
  }
}
