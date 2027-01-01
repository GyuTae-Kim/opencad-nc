/**
 * 613차: 공구가 바이스 · 클램프 · 고정구에 닿는가(순수 셈 — 워커와 시험이 쓴다).
 *
 * 고정구는 깎이지 않으므로 소재의 높이 지도와 상관없다. 재생 자리와도 상관없이 프로그램 전체를 한 번 본다. 이동을 점으로 나누지 않고 쓸고 간 자리로 보아, 긴 급속 하나가 얇은 클램프를 지나는 것도 찾는다.
 *
 * 공구는 축 둘레로 도는 세 덩이다: 날(끝의 꼴까지), 자루, 홀더. 저마다 아랫면에서 위로 끝없이 이어진 것으로 본다. 높이 지도가 언더컷을 보지 않는 것과 같다.
 * 그래서 고정구의 **윗면**만 있으면 된다. 고정구 한 점이 공구의 축에서 옆으로 d, 공구 끝에서 위로 h만큼 떨어져 있을 때 덩이까지의 거리(안이면 음수)가 reach(d, h)다.
 *
 * | 고정구 | 윗면 | 답 |
 * |---|---|---|
 * | 상자(바이스의 조 · 클램프)와, 90도로 돌린 것 | 네모 하나 | 정확하다. 볼록한 덩이까지의 거리는 볼록한 함수이고 네모까지의 옆 거리도 곧은 이동을 따라 볼록해서, 이동을 따라 가장 가까운 자리를 셋으로 나눠 찾으면 놓치지 않는다 |
 * | 파일의 그물과, 비스듬히 돌린 상자 | 칸마다 그 칸에 든 가장 높은 점 | 참모양은 칸 둘(대각선과, 가리는 어림 — slack) 안에서 이보다 작다. 그만큼 더 파고들어야 닿았다고 하고, 그 사이는 「가까움」으로 가른다. 닿는 것을 닿지 않는다고 하지 않는다 |
 *
 * 원호는 현의 처짐이 tol의 반인 선분들로 나눈다(하나에 20,000개까지라, 한 줄로 백 바퀴 가까이 도는 나선부터는 그보다 굵어진다). 닿음은 tol보다 깊이, 옆으로도 tol보다 많이 겹친 것이다(꼭 맞닿은 것은 닿음이 아니다).
 *
 * 곧게 물러나는 이동은 앞의 이동이 이미 말한 자리라 보지 않는다(engine.ts와 같다).
 * 높이를 모르는 이동(기계 좌표로 물러난 뒤 옆으로 가는 것)은 보지 않고 센다. 그 높이에서 내려오는 이동은 끝점만 본다: 곧게 내려오면 끝점이 가장 깊다.
 *
 * 일의 양: 이동 수 × 그 면의 고정구 조각 수(상자끼리 견줘 거의 모두 여기서 끝난다) + 가까운 이동마다 조각 하나에 수백 번의 덧셈. 그물은 네 갈래로 나눠 가며 지금 답보다 멀면 통째로 버린다.
 * 그물을 칸으로 옮기는 것은 면마다 한 번(삼각형마다 덮는 칸의 수)이고, 그 면의 이동이 있을 때만 한다. 칸은 조각마다 많아야 백만 개쯤이고 면 KEEP개의 것까지만 쥔다(면을 자주 오가면 다시 옮긴다).
 */
import { composeAffine } from '../affine';
import { FLAG_MACHINE_EST, FLAG_START_EST, MOVE_ARC, MOVE_RAPID, type NcFaces } from '../model';
import { eachChord, moveBox, type SimMoves } from './engine';
import { toFacePoint } from './face';
import type { SimBox } from './setup';
import { prepareTool, profileAt, type PreparedTool, type SimTool } from './tool';

/** 고정구의 한 조각: 상자나 삼각형들(꼭짓점 아홉 수씩). 저마다 of번 면의 좌표에 있다 */
export interface FixturePiece {
  /** 목록에 적을 고정구의 번호(바이스는 조각이 둘) */
  item: number;
  box?: SimBox;
  mesh?: Float64Array;
  /** 놓은 면의 번호와, 그 면의 좌표 → 화면(똑바로 선 면이면 null) */
  of: number;
  frame: Float64Array | null;
}

/** 볼 면 하나 */
export interface FixtureView {
  id: number;
  /** 화면 → 그 면의 좌표(똑바로 선 면이면 null) */
  back: Float64Array | null;
  /** 이 면에서 깎을 때 물려 있는 조각(pieces의 번호) */
  pieces: number[];
}

export interface FixtureInput {
  /** flags는 해석기의 것 그대로 */
  moves: SimMoves;
  line: ArrayLike<number>;
  /** 면을 나누지 않는 프로그램이면 null(보는 면은 views의 하나) */
  faces: NcFaces | null;
  views: FixtureView[];
  pieces: FixturePiece[];
  tools: { number: number; tool: SimTool }[];
  defaultTool: SimTool;
  /** 닿은 것으로 보지 않는 겹침 */
  tol: number;
  /** 이보다 가까우면 「가까움」 */
  clear: number;
}

/** 줄 · 공구 · 덩이 · 고정구마다 하나 */
export interface FixtureRow {
  move: number;
  line: number;
  tool: number;
  /** 0 날, 1 자루, 2 홀더 */
  part: 0 | 1 | 2;
  item: number;
  /** 어느 면에서 */
  face: number;
  touch: boolean;
  /** 그 자리가 급속인가 */
  rapid: boolean;
  /** 틈(닿았으면 0). 칸으로 옮긴 그물이면 실제 틈은 여기에 slack까지 더한 사이에 있다 */
  gap: number;
  slack: number;
  /** 고정구의 윗면에서 덩이의 아랫면까지 파고든 높이(가까움이면 0) */
  depth: number;
  /** 닿는 동안 공구의 축이 고정구 위로 가지 않았으면 옆으로 겹친 폭(아니면 0) */
  side: number;
  /** 고정구의 그 점(그 면의 좌표) */
  at: [number, number, number];
}

export interface FixtureResult {
  rows: FixtureRow[];
  /** 높이를 몰라 보지 않은 이동의 수(옆으로 가는 것만) */
  high: number;
}

/** 공구의 한 덩이 */
interface Lump {
  part: 0 | 1 | 2;
  r: number;
  rc: number;
  slope: number;
  /** 끝이 잘린 원뿔에서 평평한 끝의 반지름 */
  flat?: number;
  up: number;
  tool: PreparedTool | null;
}

/** 고정구의 윗면 하나 */
interface Top {
  item: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  top: number;
  slack: number;
  /** 칸으로 옮긴 그물: 칸의 크기와, 덩어리(1, 2, 4 … 칸)마다의 가장 높은 값 */
  cell: number;
  nx: number;
  ny: number;
  tops: Float32Array[] | null;
}

/** 그물을 옮길 칸: 긴 변에 이만큼, 모두 이만큼까지 */
const LONG = 1024;
const NODES = 2 ** 20;
const KEEP = 8;
const GOLD = (Math.sqrt(5) - 1) / 2;

function lumpsOf(t: PreparedTool): Lump[] {
  return [{ part: 0, r: t.r, rc: t.rc, slope: t.slope, flat: t.slope > 0 ? t.flat : 0, up: 0, tool: t }, ...(t.bodies ?? []).map((b): Lump => ({ part: (b.part + 1) as 1 | 2, r: b.r, rc: 0, slope: 0, up: b.up, tool: null }))];
}

/** 축에서 옆으로 d, 공구 끝에서 위로 h인 점에서 덩이의 겉면까지(안이면 음수) */
export function reach(s: Pick<Lump, 'r' | 'rc' | 'slope' | 'flat' | 'up'>, d: number, h: number): number {
  const y = h - s.up;
  const { r, rc, slope: k, flat = 0 } = s;
  if (!(k > 0)) {
    // 모서리를 rc로 둥글린 원기둥(평 끝 0, 볼은 반지름)
    const a = d - (r - rc);
    const b = rc - y;
    return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - rc;
  }
  const a = d - r;
  const [wide, e] = [r - flat, d - flat];
  const b = (e * k - y) / Math.sqrt(1 + k * k);
  if (a <= 0 && b <= 0 && y >= 0) return Math.max(a, b, -y);
  if (a > 0 && y >= wide * k) return a;
  if (e <= 0) return -y;
  const u = Math.max(0, Math.min(1, (e + k * y) / (wide * (1 + k * k))));
  return Math.hypot(e - u * wide, y - u * wide * k);
}

/** 0 … 1에서 볼록한 f가 가장 작은 자리(times번 좁힌다: 한 번에 0.618배) */
function lowest(f: (t: number) => number, times = 44): number {
  let [a, b] = [0, 1];
  let [c, d] = [1 - GOLD, GOLD];
  let [fc, fd] = [f(c), f(d)];
  for (let k = 0; k < times; k++) {
    if (fc <= fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - GOLD * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + GOLD * (b - a);
      fd = f(d);
    }
  }
  const m = (a + b) / 2;
  const v = f(m);
  return f(0) <= v ? 0 : f(1) <= v ? 1 : m;
}

/** 곧은 선분 하나를 따라 가는 덩이와 네모 하나 */
class Sweep {
  ax = 0;
  ay = 0;
  az = 0;
  dx = 0;
  dy = 0;
  dz = 0;
  /** 선분의 상자와 낮은 끝 */
  private x0 = 0;
  private x1 = 0;
  private y0 = 0;
  private y1 = 0;
  private low = 0;
  private point = false;
  /** 네모와 그 높이 */
  private u0 = 0;
  private u1 = 0;
  private v0 = 0;
  private v1 = 0;
  private top = 0;
  lump!: Lump;
  /** 마지막으로 찾은 자리 */
  t = 0;
  /** 자리를 좁히는 횟수 */
  private times = 44;

  /** fine = 자리를 이만큼까지만 가린다(0이면 끝까지) */
  segment(ax: number, ay: number, az: number, bx: number, by: number, bz: number, fine = 0): void {
    [this.ax, this.ay, this.az, this.dx, this.dy, this.dz] = [ax, ay, az, bx - ax, by - ay, bz - az];
    [this.x0, this.x1, this.y0, this.y1, this.low] = [Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by), Math.max(ay, by), Math.min(az, bz)];
    this.point = ax === bx && ay === by && az === bz;
    this.times = fine > 0 ? Math.max(3, Math.min(44, Math.ceil(Math.log(Math.hypot(this.dx, this.dy, this.dz) / fine) / Math.log(1 / GOLD)))) : 44;
  }

  rect(u0: number, u1: number, v0: number, v1: number, top: number): void {
    this.u0 = u0;
    this.u1 = u1;
    this.v0 = v0;
    this.v1 = v1;
    this.top = top;
  }

  /** 상자끼리만 견준 거리(실제보다 멀지 않다) */
  rough(): number {
    return reach(this.lump, Math.hypot(Math.max(this.u0 - this.x1, 0, this.x0 - this.u1), Math.max(this.v0 - this.y1, 0, this.y0 - this.v1)), this.top - this.low);
  }

  private far = (t: number): number => {
    const x = this.ax + this.dx * t;
    const y = this.ay + this.dy * t;
    return Math.hypot(Math.max(this.u0 - x, 0, x - this.u1), Math.max(this.v0 - y, 0, y - this.v1));
  };
  private gap = (t: number): number => reach(this.lump, this.far(t), this.top - this.az - this.dz * t);

  /** 가장 가까운 자리의 거리 */
  nearest(): number {
    this.t = this.point ? 0 : lowest(this.gap, this.times);
    return this.gap(this.t);
  }

  /** 옆 거리가 r을 넘지 않는 동안(없으면 null) */
  private within(r: number): [number, number] | null {
    const { far } = this;
    const m = this.point ? 0 : lowest(far, this.times);
    if (far(m) > r) return null;
    /** 안(m)과 밖(e)의 사이 */
    const edge = (e: number): number => {
      if (far(e) <= r) return e;
      let [a, b] = [m, e];
      for (let k = 0; k < 40; k++) {
        const c = (a + b) / 2;
        if (far(c) <= r) a = c;
        else b = c;
      }
      return a;
    };
    return [edge(0), edge(1)];
  }
  /** 자리 t에서 네모의 윗면이 덩이의 가장 낮은 데보다 얼마나 위인가 */
  private over = (t: number): number => this.top - this.az - this.dz * t - this.lump.up;

  /** 옆으로 r 안에 드는 동안 덩이의 아랫면이 윗면보다 내려간 가장 큰 높이(들지 않으면 -Infinity) */
  deepest(r: number): number {
    const span = this.within(r);
    if (!span) return -Infinity;
    const { lump, far, over } = this;
    const [a, b] = span;
    const deep = (t: number): number => over(t) - (lump.tool ? profileAt(lump.tool, Math.min(lump.r, far(t))) : 0);
    this.t = this.point ? 0 : a + (b - a) * lowest((q) => -deep(a + (b - a) * q), this.times);
    return deep(this.t);
  }

  /** 닿는 동안 축이 네모 위로 지나나 */
  above(tol: number): boolean {
    const span = this.within(1e-6);
    return !!span && Math.max(this.over(span[0]), this.over(span[1])) > tol;
  }

  /** 옆으로 가장 많이 겹친 폭: 윗면의 높이에서 덩이의 반지름 − 옆 거리(오목한 함수라 하나뿐이다) */
  beside(): number {
    const { r, rc, slope, flat = 0 } = this.lump;
    const wide = (y: number): number => (y < 0 ? wide(0) + 1e6 * y : slope > 0 ? Math.min(r, flat + y / slope) : y < rc ? r - rc + Math.sqrt(Math.max(0, rc * rc - (rc - y) ** 2)) : r);
    const less = (t: number): number => this.far(t) - wide(this.over(t));
    return Math.max(0, -less(this.point ? 0 : lowest(less, this.times)));
  }

  /** 자리 t에서 네모의 가장 가까운 점 */
  spot(): [number, number, number] {
    const x = this.ax + this.dx * this.t;
    const y = this.ay + this.dy * this.t;
    return [Math.max(this.u0, Math.min(this.u1, x)), Math.max(this.v0, Math.min(this.v1, y)), this.top];
  }
}

/** 그물에서 가장 가까운(또는 깊은) 칸을 찾는다. 가까운 덩어리부터 보고, 덩어리의 답이 지금 답보다 못하면 통째로 버린다 */
function search(o: Top, w: Sweep, better: (leaf: boolean) => boolean): void {
  if (!o.tops) {
    w.rect(o.x0, o.x1, o.y0, o.y1, o.top);
    better(true);
    return;
  }
  const aim = (l: number, i: number, j: number): boolean => {
    const size = 2 ** l;
    const high = o.tops![l]![j * Math.ceil(o.nx / size) + i]!;
    w.rect(o.x0 + i * size * o.cell, Math.min(o.x1, o.x0 + (i + 1) * size * o.cell), o.y0 + j * size * o.cell, Math.min(o.y1, o.y0 + (j + 1) * size * o.cell), high);
    return high > -Infinity;
  };
  const stack = [o.tops.length - 1, 0, 0];
  const near: [number, number, number][] = [];
  while (stack.length) {
    const j = stack.pop()!;
    const i = stack.pop()!;
    const l = stack.pop()!;
    if (!aim(l, i, j) || !better(!l) || !l) continue;
    const [nx, ny] = [Math.ceil((o.nx * 2) / 2 ** l), Math.ceil((o.ny * 2) / 2 ** l)];
    near.length = 0;
    for (let e = 0; e < 4; e++) {
      const [ci, cj] = [i * 2 + (e & 1), j * 2 + (e >> 1)];
      if (ci < nx && cj < ny && aim(l - 1, ci, cj)) near.push([w.rough(), ci, cj]);
    }
    // 가까운 것이 맨 위에 오게
    for (const [, ci, cj] of near.sort((p, q) => q[0] - p[0])) stack.push(l - 1, ci, cj);
  }
}

/** 볼록한 여러 각 꼴(xyz씩 n개)에서 축 k의 값이 v보다 큰(sign 1) 또는 작은(-1) 쪽만. 남은 꼭짓점 수 */
function clip(p: Float64Array, n: number, k: 0 | 1, v: number, sign: 1 | -1, out: Float64Array): number {
  let m = 0;
  for (let i = 0; i < n; i++) {
    const [a, b] = [i * 3, ((i + 1) % n) * 3];
    const [da, db] = [(p[a + k]! - v) * sign, (p[b + k]! - v) * sign];
    if (da >= 0) {
      for (let e = 0; e < 3; e++) out[m * 3 + e] = p[a + e]!;
      m++;
    }
    if (da * db < 0) {
      const f = da / (da - db);
      for (let e = 0; e < 3; e++) out[m * 3 + e] = p[a + e]! + (p[b + e]! - p[a + e]!) * f;
      m++;
    }
  }
  return m;
}

/** 삼각형들 → 칸마다 그 칸에 든 가장 높은 점 */
function rasterize(item: number, t: Float64Array): Top | null {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const fine = (i: number): boolean => {
    for (let k = 0; k < 9; k++) if (!Number.isFinite(t[i + k]!)) return false;
    return true;
  };
  for (let i = 0; i < t.length; i += 9)
    if (fine(i))
      for (let k = 0; k < 9; k++) {
        const [e, v] = [k % 3, t[i + k]!];
        if (v < lo[e]!) lo[e] = v;
        if (v > hi[e]!) hi[e] = v;
      }
  if (!(hi[0]! >= lo[0]!)) return null;
  const [wx, wy] = [hi[0]! - lo[0]!, hi[1]! - lo[1]!];
  const cell = Math.max(Math.max(wx, wy) / LONG, Math.sqrt((wx * wy) / NODES), 1e-9);
  const nx = Math.max(1, Math.ceil(wx / cell - 1e-9));
  const ny = Math.max(1, Math.ceil(wy / cell - 1e-9));
  let map = new Float32Array(nx * ny).fill(-Infinity);
  const [p, q, s, cut] = [0, 0, 0, 0].map(() => new Float64Array(30)) as [Float64Array, Float64Array, Float64Array, Float64Array];
  const at = (v: number, from: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor((v - from) / cell)));
  // 칸의 금에 놓인 점을 반올림으로 잃지 않게
  const eps = 1e-6 * cell;
  for (let i = 0; i < t.length; i += 9) {
    if (!fine(i)) continue;
    const top = Math.max(t[i + 2]!, t[i + 5]!, t[i + 8]!);
    const flat = top === Math.min(t[i + 2]!, t[i + 5]!, t[i + 8]!);
    p.set(t.subarray(i, i + 9));
    // 평면의 기울기(곧게 선 삼각형이면 쓰지 않는다)
    const [ux, uy, uz, vx, vy, vz] = [p[3]! - p[0]!, p[4]! - p[1]!, p[5]! - p[2]!, p[6]! - p[0]!, p[7]! - p[1]!, p[8]! - p[2]!];
    const area = ux * vy - uy * vx;
    const [gx, gy] = [(uz * vy - uy * vz) / area, (ux * vz - uz * vx) / area];
    const j1 = at(Math.max(t[i + 1]!, t[i + 4]!, t[i + 7]!), lo[1]!, ny);
    for (let j = at(Math.min(t[i + 1]!, t[i + 4]!, t[i + 7]!), lo[1]!, ny); j <= j1; j++) {
      const [y0, y1] = [lo[1]! + j * cell - eps, lo[1]! + (j + 1) * cell + eps];
      const m = clip(q, clip(p, 3, 1, y0, 1, q), 1, y1, -1, s);
      if (!m) continue;
      let [a, b] = [Infinity, -Infinity];
      // 줄의 두 금에서 저마다 삼각형이 차지하는 데: 둘 다에 드는 칸은 통째로 삼각형 안이다
      let [l0, l1, r0, r1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let e = 0; e < m; e++) {
        const [x, y] = [s[e * 3]!, s[e * 3 + 1]!];
        [a, b] = [Math.min(a, x), Math.max(b, x)];
        if (y - y0 < eps) [l0, r0] = [Math.min(l0, x), Math.max(r0, x)];
        if (y1 - y < eps) [l1, r1] = [Math.min(l1, x), Math.max(r1, x)];
      }
      const [from, to] = [Math.max(l0, l1), Math.min(r0, r1)];
      const high = p[2]! + gy * ((gy > 0 ? y1 : y0) - p[1]!);
      for (let c = at(a, lo[0]!, nx); c <= at(b, lo[0]!, nx); c++) {
        const o = j * nx + c;
        if (map[o]! >= top) continue;
        const [x0, x1] = [lo[0]! + c * cell - eps, lo[0]! + (c + 1) * cell + eps];
        let z = top;
        if (!flat && x0 >= from && x1 <= to) z = Math.min(top, high + gx * ((gx > 0 ? x1 : x0) - p[0]!));
        else if (!flat) {
          const n = clip(q, clip(s, m, 0, x0, 1, q), 0, x1, -1, cut);
          z = -Infinity;
          for (let e = 0; e < n; e++) if (cut[e * 3 + 2]! > z) z = cut[e * 3 + 2]!;
        }
        if (z > map[o]!) map[o] = z;
      }
    }
  }
  const tops = [map];
  for (let [mx, my] = [nx, ny]; mx * my > 1; ) {
    const [cx, cy] = [Math.ceil(mx / 2), Math.ceil(my / 2)];
    const up = new Float32Array(cx * cy).fill(-Infinity);
    for (let j = 0; j < my; j++) for (let k = 0; k < mx; k++) up[(j >> 1) * cx + (k >> 1)] = Math.max(up[(j >> 1) * cx + (k >> 1)]!, map[j * mx + k]!);
    tops.push(up);
    [map, mx, my] = [up, cx, cy];
  }
  return { item, x0: lo[0]!, y0: lo[1]!, x1: hi[0]!, y1: hi[1]!, top: hi[2]!, slack: cell * (Math.SQRT2 + 0.4), cell, nx, ny, tops };
}

/** 상자의 겉면 삼각형 열둘(꼭짓점 아홉 수씩, 바깥에서 반시계) */
export function boxMesh({ min, max }: SimBox): Float64Array {
  const at = (k: number): number[] => [0, 1, 2].map((e) => (k & (1 << e) ? max : min)[e]!);
  return Float64Array.from([0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5].flatMap(at));
}

/** 조각 하나를 면의 좌표에서 */
function placeOn({ id, back }: FixtureView, p: FixturePiece): Top | null {
  const flat = ({ min, max }: SimBox): Top => ({ item: p.item, x0: min[0], y0: min[1], x1: max[0], y1: max[1], top: max[2], slack: 0, cell: 0, nx: 0, ny: 0, tops: null });
  const same = p.of === id || (!back && !p.frame);
  if (same) return p.box ? flat(p.box) : rasterize(p.item, p.mesh!);
  const one = Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const m = composeAffine(back ?? one, p.frame ?? one);
  const mesh = p.mesh ? p.mesh.slice() : boxMesh(p.box!);
  const q = [0, 0, 0];
  for (let i = 0; i < mesh.length; i += 3) {
    toFacePoint(m, mesh[i]!, mesh[i + 1]!, mesh[i + 2]!, q);
    mesh.set(q, i);
  }
  // 90도로 돌린 상자는 그대로 상자다
  if (p.box && m.slice(0, 9).every((v) => Math.abs(v) < 1e-9 || Math.abs(Math.abs(v) - 1) < 1e-9)) {
    const out: SimBox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    mesh.forEach((v, i) => {
      out.min[i % 3] = Math.min(out.min[i % 3]!, v);
      out.max[i % 3] = Math.max(out.max[i % 3]!, v);
    });
    return flat(out);
  }
  return rasterize(p.item, mesh);
}

/** 프로그램 전체를 본다. 어디까지 왔는지(0 … 1)를 이따금 준다 */
export function* fixtureHits(input: FixtureInput): Generator<number, FixtureResult> {
  const { moves: all, line, faces, views, pieces, tol, clear } = input;
  const tools = new Map(input.tools.map((t) => [t.number, lumpsOf(prepareTool(t.tool))]));
  const fallback = lumpsOf(prepareTool(input.defaultTool));
  const rows = new Map<string, FixtureRow>();
  let high = 0;
  const w = new Sweep();
  const seen = new Map(views.map((v) => [v.id, v]));
  /** 옮겨 둔 윗면(마지막에 쓴 것이 뒤에) */
  const kept = new Map<number, Top[]>();
  const topsOf = (v: FixtureView): Top[] => {
    const tops = kept.get(v.id) ?? v.pieces.map((n) => placeOn(v, pieces[n]!)).filter((x) => x !== null);
    kept.delete(v.id);
    kept.set(v.id, tops);
    if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
    return tops;
  };
  const runs = faces ? { move: faces.move, face: faces.face } : { move: [0], face: [views[0]?.id ?? 0] };

  for (let k = 0; k < runs.move.length; k++) {
    const v = seen.get(runs.face[k]!);
    const to = Math.min(all.count, runs.move[k + 1] ?? all.count);
    if (!v?.pieces.length) continue;
    const m: SimMoves = v.back ? { ...all, back: v.back } : all;
    const a = [0, 0, 0, 0, 0, 0];
    let tops: Top[] | null = null;
    for (let i = runs.move[k]!; i < to; i++) {
      if (!(i & 1023)) yield i / all.count;
      const flags = m.flags[i]!;
      const from = (flags & FLAG_START_EST) !== 0;
      if (flags & (FLAG_MACHINE_EST | FLAG_START_EST)) {
        const p = m.points;
        if (Math.hypot(p[i * 3 + 3]! - p[i * 3]!, p[i * 3 + 4]! - p[i * 3 + 1]!) > 1e-9) high++;
        if (!from) continue;
      }
      const lumps = tools.get(m.tool[i]!) ?? fallback;
      const { lo, hi, from: z0, to: z1 } = moveBox(m, i);
      if (![...lo, ...hi].every(Number.isFinite)) continue;
      // 곧게 물러나는 이동은 이미 지나온 자리다
      if (m.kind[i] !== MOVE_ARC && !from && z1 >= z0 && Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!) < 1e-9) continue;
      tops ??= topsOf(v);
      const rapid = m.kind[i] === MOVE_RAPID;
      for (const lump of lumps) {
        w.lump = lump;
        for (const o of tops) {
          // 이동 전체의 상자로 먼저 거른다
          w.segment(lo[0]!, lo[1]!, lo[2]!, hi[0]!, hi[1]!, hi[2]!);
          w.rect(o.x0, o.x1, o.y0, o.y1, o.top);
          // 여유를 두지 않으면 정말 겹친 것만(맞닿은 것은 뺀다)
          const limit = clear > 0 ? clear : -tol;
          if (!(w.rough() < limit)) continue;
          const got = { best: limit, at: null as FixtureRow['at'] | null, depth: 0, side: 0, above: false };
          // 그물은 칸의 1/4(fine)까지만 가린다: 찾은 것보다 그만큼까지 가까운 칸이 더 있을 수 있어, 그만큼 뺀 것을 답으로 한다
          const { slack } = o;
          const fine = o.cell / 4;
          const seg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): void => {
            [a[0], a[1], a[2], a[3], a[4], a[5]] = [ax, ay, az, bx, by, bz];
            if (v.back) {
              toFacePoint(v.back, ax, ay, az, a);
              toFacePoint(v.back, bx, by, bz, a, 3);
            }
            w.segment(a[0]!, a[1]!, a[2]!, a[3]!, a[4]!, a[5]!, fine / 2);
            // 이 선분에서 가장 가까운 곳
            let own = limit + fine;
            search(o, w, (leaf) => {
              if (w.rough() >= own - fine - 1e-9) return false;
              const g = w.nearest() - fine / 2;
              if (g >= own - fine - 1e-9) return false;
              if (!leaf) return true;
              own = g;
              if (g - fine < got.best) {
                got.best = g - fine;
                if (!got.depth) got.at = w.spot();
              }
              return true;
            });
            own -= fine;
            if (!(own + slack < -tol)) return;
            if (slack || w.above(tol)) got.above = true;
            else got.side = Math.max(got.side, w.beside());
            // 닿았다: 얼마나 깊이. 그물이면 칸만큼 안쪽에서 재고, 거기서 재지 못하면 겹친 만큼
            let deep = got.depth;
            search(o, w, (leaf) => {
              const d = w.rough() < 0 ? w.deepest(lump.r - Math.max(tol, slack)) : -Infinity;
              if (d <= deep + fine + 1e-9) return false;
              if (!leaf) return true;
              deep = d;
              got.at = w.spot();
              return true;
            });
            got.depth = deep || -own - slack;
          };
          if (from) seg(m.points[i * 3 + 3]!, m.points[i * 3 + 4]!, m.points[i * 3 + 5]!, m.points[i * 3 + 3]!, m.points[i * 3 + 4]!, m.points[i * 3 + 5]!);
          else eachChord(m, i, 1, tol / 2, seg);
          const { at, best, depth, side, above } = got;
          if (!at) continue;
          const touch = depth > 0;
          const row: FixtureRow = { move: i, line: line[i] ?? -1, tool: m.tool[i]!, part: lump.part, item: o.item, face: v.id, touch, rapid, gap: touch ? 0 : Math.max(0, best), slack, depth: touch ? depth : 0, side: touch && !above ? side : 0, at };
          const key = `${row.line} ${row.tool} ${row.part} ${row.item}`;
          const was = rows.get(key);
          if (!was) rows.set(key, row);
          else if (touch && !was.touch) Object.assign(was, row);
          else if (touch === was.touch && (touch ? depth > was.depth : row.gap < was.gap)) Object.assign(was, row, { move: was.move });
        }
      }
    }
  }
  return { rows: [...rows.values()], high };
}
