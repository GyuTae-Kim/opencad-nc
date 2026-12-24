/**
 * 594차: 목표 모양과 견준 남은 살에서 탭(브리지)으로 붙은 바깥 틀을 가른다(순수 셈 — 한쪽만 깎는 shape.ts와 두 쪽을 깎는 flip.ts가 같은 규칙으로 쓴다).
 *
 * 말: 둘레 = 목표가 있는 자리의 가장자리(구멍의 벽도), d = 둘레까지의 거리, D = 그 둘레를 따라간 날(중심이 둘레에서 반지름의 반~한 배 반, 바깥 둘레와 구멍을 따로)의 지름,
 * W = 홈의 폭 — 홈 건너 남은 살까지의 거리 가운데 가장 좁은 뚜렷한 값(0.9 D ~ 2.15 D: 한두 번 지나간 홈, 두 칸 반보다 넓을 때만).
 *
 * | 자리 | 조건 | 이름 |
 * |---|---|---|
 * | d ≥ W | 소재 끝에 닿음 | 틀(부피만 따로) |
 * | | 닿지 않음(구멍의 심, 떼어 둔 고리) | 남은 살 |
 * | d < W | 부품에 닿고, 바깥 끝이 틀 · 소재 끝 · 다른 부품에 닿고, 홈을 따라 잰 폭이 2 D 안이고, 양옆이 뚫렸고, 부품 위에 남은 살이 섞이지 않음 | 탭으로 보이는 곳(남은 살) |
 * | | 부품에 닿지 않음 | 바깥의 것에 붙인다 |
 * | | 그 밖 | 남은 살 |
 *
 * 홈의 한가운데(W/3 ~ 2W/3)에서 이어진 몫이 40%를 넘지 않는 둘레가 하나라도 있어야 가른다 — 둘레를 깎지 않았거나, 절반이 붙었거나, 바닥에 얇게 남았으면(어니언 스킨) 온통 남은 살이다.
 * 벽을 따라 남은 얇은 살이 탭과 이어졌으면 홈의 바깥 2/3에서 다시 묶어 가른다. 폭이 2 D 안이고 양옆이 뚫린 덜 깎은 곳은 탭과 모양이 같아 가를 수 없다 — 그래서 탭도 남은 살로 센다.
 *
 * 일의 크기는 곱이 아니라 합이다: 마디마다 이웃 여덟을 두 번과 바뀐 데의 둘레만 두 번 더(가장 가까운 둘레), 이어진 자리의 마디와 살핌 점마다 가까운 둘레 점 몇십 개, 프로그램 훑기 한 번. 부품에 닿은 자리가 목표 밖에 남은 것이 없으면 하지 않는다.
 * 기억은 마디마다 9바이트(부품과 바깥의 번호, 가까운 둘레, 바뀐 차례), 남은 살의 마디와 점마다 16바이트, 둘레 점마다 30바이트쯤, 가를 것이 있으면 칸마다 46바이트(정수 배열의 합).
 */
import type { GridSpec } from './grid';
import type { Points } from './shape';
import { Grow } from './target';

/** 비트 v가 선 칸들을 reach칸 안에서 이어진 것끼리 묶는다: of에 open()이 준 번호(1부터)를 적고, 칸마다 seen을 부른다 */
export function flood(cells: Uint8Array, v: number, cx: number, cy: number, reach: number, of: Int32Array, open: () => number, seen: (i: number, j: number) => void): void {
  const stack: number[] = [];
  for (let c = 0; c < cells.length; c++) {
    if (!(cells[c]! & v) || of[c]) continue;
    const id = open();
    of[c] = id;
    stack.push(c);
    while (stack.length) {
      const s = stack.pop()!;
      const i = s % cx;
      const j = (s - i) / cx;
      seen(i, j);
      const x0 = i > reach ? i - reach : 0;
      const x1 = i + reach < cx ? i + reach : cx - 1;
      const y1 = j + reach < cy ? j + reach : cy - 1;
      for (let y = j > reach ? j - reach : 0; y <= y1; y++)
        for (let t = y * cx + x0, end = y * cx + x1; t <= end; t++)
          if (cells[t]! & v && !of[t]) {
            of[t] = id;
            stack.push(t);
          }
    }
  }
}

/** 마디와 살핌 점의 상태(비트): 목표가 있는 자리, 남은 살이 있는 자리 */
export const ON = 1;
export const LEFT = 2;
/** 살핌 점을 놓은 곳: 목표 모양의 삼각형 안 · 세로 벽의 바로 곁(그 밖은 0) */
export const FACE = 1;
export const WALL = 2;

/** 가를 것 */
interface Leftover {
  spec: GridSpec;
  /** 마디마다의 상태 */
  node: Uint8Array;
  pts: Points;
  /** 살핌 점마다의 상태와, 어디에 놓은 점인가(WALL · FACE) */
  point: Uint8Array;
  wall: Uint8Array;
  /** 600차: 길의 벽에서 그 바로 밖의 살핌 점까지의 거리 — 홈의 폭은 그 점에서 재므로 이만큼 넓다 */
  rim: number;
  /** 남은 살의 칸 → 자리 번호(1부터). 가른 것은 새 번호로 고쳐 쓴다 */
  label: Int32Array;
  /** 자리마다: 부품에 닿았나 */
  touches: boolean[];
  /** 자리를 묶을 때 이어진 것으로 본 칸 수 */
  reach: number;
  /** 부품의 윗면보다 낮게 옆으로 간 날마다(두 쪽이면 두 프로그램 모두) */
  paths(run: (ax: number, ay: number, bx: number, by: number, r: number) => void): Generator<number>;
}

export interface Split {
  /** 새로 만든 자리들(번호는 touches의 수 다음부터). frame = 바깥 틀(held = 부품에 아직 붙어 있다) */
  fresh: { frame: boolean; held: boolean; tab: boolean }[];
  /** 틀이 없는 자리 가운데 탭으로 보이는 것 */
  tabs: number[];
  /** 갈라서 없어진 자리 */
  gone: number[];
  /** 칸 c 안의 점이 든 자리. firm = 틀의 벽에 붙은 점은 틀로(탭의 깊이를 틀의 높이로 적지 않게) — 부피는 홈의 폭 그대로 나눈다 */
  at(c: number, x: number, y: number, on: boolean, firm: boolean): number;
  /** 이 칸에 틀 말고 다른 자리가 있나 */
  paints(c: number): boolean;
}

/** 홈의 한가운데에서 이보다 많이 이어졌으면 틀로 가르지 않는다 */
const HELD = 0.4;
/** 탭으로 볼 폭(날의 지름의 배수) */
const WIDE = 2;
/** 칸을 홈 안과 밖으로 나눌 때는 홈의 바깥 벽을 이만큼 안쪽으로 본다 — 벽에 붙은 점이 반올림으로 홈 안에 들면 틀의 벽을 따라 온 둘레가 한 자리가 된다. 부피는 폭 그대로 나눈다 */
const LIP = 0.93;

/** 칸의 비트: 홈 안의 살, 홈 밖의 살, 홈 안 가운데 벽에서 먼 2/3, 탭이 아닌 것, 부품 위의 살 */
const NEAR = 1;
const CORE = 2;
const UPPER = 4;
const REST = 8;
const OVER = 16;

/** 홈 하나: 폭과 날의 지름, 한가운데에서 이어진 마디와 뚫린 마디 */
interface Groove {
  w: number;
  tool: number;
  held: number;
  free: number;
}

/** 홈 안에서 이어진 것 하나 */
interface Piece {
  /** 부품 위에 남은 것이 섞였다 · 부품에 닿았다 · 홈 밖의 것에 닿았다 · 소재의 끝에 옆이나 바깥으로 닿았다 */
  on: boolean;
  touch: boolean;
  core: boolean;
  side: boolean;
  out: boolean;
  parts: Set<number>;
  /** 홈의 바깥 2/3에서 묶은 수 */
  tops: number;
  /** 벽에 닿은 점들과 홈 한가운데의 점들을 둘러싼 상자 [x0, y0, x1, y1] */
  foot: number[];
  neck: number[];
  /** 마디로 센 넓이와 홈의 폭 · 날 */
  area: number;
  w: number;
  tool: number;
}
const piece = (): Piece => ({ on: false, touch: false, core: false, side: false, out: false, parts: new Set(), tops: 0, foot: [Infinity, Infinity, -Infinity, -Infinity], neck: [Infinity, Infinity, -Infinity, -Infinity], area: 0, w: Infinity, tool: Infinity });
const grow = (b: number[], x: number, y: number): void => {
  [b[0], b[1], b[2], b[3]] = [Math.min(b[0]!, x), Math.min(b[1]!, y), Math.max(b[2]!, x), Math.max(b[3]!, y)];
};
/** 홈의 한가운데로 볼 띠의 반 */
const midst = (w: number, cell: number): number => Math.max(cell, w / 6);
/** 탭으로 보이나(deep = 넓이를 센 띠의 폭) */
function tabLike(p: Piece, deep: number, cell: number): boolean {
  if (p.on || !p.touch || p.side || !(p.core || p.out || p.parts.size > 1)) return false;
  const [d, r, m] = [p.tool, p.tool / 2, midst(p.w, cell)];
  // 폭: 넓이로, 그리고 목의 점들이 벌어진 거리로(거친 칸에서는 마디 몇으로 센 넓이가 모자란다). 목은 띠의 끝에서 날의 둥근 만큼 벌어진다
  if (p.area > WIDE * d * deep || Math.hypot(p.neck[2]! - p.neck[0]!, p.neck[3]! - p.neck[1]!) > Math.hypot(WIDE * d + 2 * (r - Math.sqrt(Math.max(0, r * r - m * m))), 2 * m + cell)) return false;
  // 밑동은 목보다 날의 반지름까지만 벌어진다 — 더 벌어졌으면 벽에 남은 살이 이어진 것이다
  return p.foot.every((v, k) => (k < 2 ? p.neck[k]! - v : v - p.neck[k]!) <= r + 1.5 * cell);
}

/** 이어진 부품(양수)과 부품이 없는 이어진 자리(음수)의 번호를 마디마다. 처음 만난 마디의 차례다. 603차: 가로로 이어진 토막째 번호를 적고, 위아래 줄에서는 토막마다 마디 하나만 담는다 */
function partsOf(node: Uint8Array, nx: number): { partOf: Int32Array; gaps: number } {
  const n = node.length;
  const partOf = new Int32Array(n);
  let [solids, gaps] = [0, 0];
  const stack: number[] = [];
  for (let k0 = 0; k0 < n; k0++) {
    if (partOf[k0]) continue;
    const on = node[k0]! & ON;
    const id = on ? ++solids : -++gaps;
    stack.push(k0);
    while (stack.length) {
      let k = stack.pop()!;
      if (partOf[k]) continue;
      const from = k - (k % nx);
      while (k > from && !partOf[k - 1] && (node[k - 1]! & ON) === on) k--;
      let above = false;
      let under = false;
      for (; k < from + nx && !partOf[k] && (node[k]! & ON) === on; k++) {
        partOf[k] = id;
        const p = k >= nx && !partOf[k - nx] && (node[k - nx]! & ON) === on;
        if (p && !above) stack.push(k - nx);
        above = p;
        const q = k + nx < n && !partOf[k + nx] && (node[k + nx]! & ON) === on;
        if (q && !under) stack.push(k + nx);
        under = q;
      }
    }
  }
  return { partOf, gaps };
}

/** 살이 남은 마디(k)와 살핌 점(~k)의 번호 */
function leftOf(node: Uint8Array, point: Uint8Array): Int32Array {
  let n = 0;
  for (let k = 0; k < node.length; k++) n += (node[k]! >> 1) & 1;
  for (let k = 0; k < point.length; k++) n += (point[k]! >> 1) & 1;
  const out = new Int32Array(n);
  let m = 0;
  for (let k = 0; k < node.length; k++) if (node[k]! & LEFT) out[m++] = k;
  for (let k = 0; k < point.length; k++) if (point[k]! & LEFT) out[m++] = ~k;
  return out;
}

/** 목표가 없는 마디 가운데 둘레까지의 거리²이 r2를 넘지 않는 것 */
function besideOf(node: Uint8Array, near: Int32Array, xs: Float64Array, ys: Float64Array, { nx, x0, y0, dx, dy }: GridSpec, r2: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < node.length; k++) {
    if (node[k]! & ON) continue;
    const t = near[k]!;
    const [u, v] = [xs[t]! - (x0 + (k % nx) * dx), ys[t]! - (y0 + Math.floor(k / nx) * dy)];
    if (!(u * u + v * v > r2)) out.push(k);
  }
  return out;
}

/** 부품의 마디 가운데 바깥(또는 구멍)과 이웃한 것마다 — gap = 그 바깥의 번호(여럿이면 큰 것) */
function eachBrink(partOf: Int32Array, nx: number, run: (k: number, gap: number) => void): void {
  const n = partOf.length;
  for (let from = 0; from < n; from += nx)
    for (let k = from; k < from + nx; k++) {
      if (partOf[k]! < 0) continue;
      let gap = 0;
      if (k > from && partOf[k - 1]! < gap) gap = partOf[k - 1]!;
      if (k < from + nx - 1 && partOf[k + 1]! < gap) gap = partOf[k + 1]!;
      if (from && partOf[k - nx]! < gap) gap = partOf[k - nx]!;
      if (from + nx < n && partOf[k + nx]! < gap) gap = partOf[k + nx]!;
      if (gap) run(k, -gap);
    }
}

/**
 * 한 줄의 마디마다 이웃(옆의 둘과, 앞서 지난 줄의 셋)이 가리키는 둘레 점이 더 가까우면 그것으로(turn이 짝수면 위로 가며, 홀수면 아래로 가며).
 * 603차: last = 마디마다 마지막으로 바뀐 turn. 거리는 줄기만 하므로, 같은 쪽에서 앞서 내밀었던 것과 그대로인 이웃은 다시 재지 않는다 — 셋째와 넷째 turn에서는 바뀐 데의 둘레만 재면 된다
 */
function carry(xs: Float64Array, ys: Float64Array, near: Int32Array, last: Uint8Array, spec: GridSpec, j: number, turn: number): void {
  const { nx, ny, x0, dx } = spec;
  const y = spec.y0 + j * spec.dy;
  const row = j * nx;
  const b = turn % 2 ? j + 1 : j - 1;
  const back = b >= 0 && b < ny ? b * nx - row : 0;
  let left = false;
  for (let i = 0; i < nx; i++) {
    const k = row + i;
    const p = back && i ? k + back - 1 : -1;
    const q = back ? k + back : -1;
    const r = back && i < nx - 1 ? k + back + 1 : -1;
    // 앞서 이쪽으로 지난 뒤로 바뀐 이웃이 없다
    if (turn > 1 && !left && !(p >= 0 && last[p]! >= turn) && !(q >= 0 && last[q]! >= turn) && !(r >= 0 && last[r]! >= turn)) continue;
    const x = x0 + i * dx;
    const own = near[k]!;
    let t = own;
    let d = Infinity;
    if (t >= 0) d = (xs[t]! - x) * (xs[t]! - x) + (ys[t]! - y) * (ys[t]! - y);
    for (let e = 0; e < 4; e++) {
      const o = e === 0 ? (i ? near[k - 1]! : -1) : e === 1 ? (p >= 0 ? near[p]! : -1) : e === 2 ? (q >= 0 ? near[q]! : -1) : r >= 0 ? near[r]! : -1;
      if (o < 0 || o === t) continue;
      const f = (xs[o]! - x) * (xs[o]! - x) + (ys[o]! - y) * (ys[o]! - y);
      if (t < 0 || f < d) {
        t = o;
        d = f;
      }
    }
    left = t !== own;
    if (!left) continue;
    near[k] = t;
    last[k] = turn + 1;
  }
  for (let i = nx - 2; i >= 0; i--) {
    const k = row + i;
    const o = near[k + 1]!;
    const t = near[k]!;
    if (o < 0 || o === t || (turn > 1 && last[k + 1] !== turn + 1)) continue;
    const x = x0 + i * dx;
    if (t >= 0 && !((xs[o]! - x) * (xs[o]! - x) + (ys[o]! - y) * (ys[o]! - y) < (xs[t]! - x) * (xs[t]! - x) + (ys[t]! - y) * (ys[t]! - y))) continue;
    near[k] = o;
    last[k] = turn + 1;
  }
}

export function* splitFrames(s: Leftover): Generator<number, Split | null> {
  const { spec, node, pts, point, label, touches, reach } = s;
  const { nx, ny, dx, dy, x0, y0 } = spec;
  const [cx, cy] = [nx - 1, ny - 1];
  const cell = Math.max(dx, dy);
  const colOf = (x: number): number => Math.max(0, Math.min(cx - 1, Math.floor((x - x0) / dx + 1e-6)));
  const rowOf = (y: number): number => Math.max(0, Math.min(cy - 1, Math.floor((y - y0) / dy + 1e-6)));
  const cellAt = (x: number, y: number): number => rowOf(y) * cx + colOf(x);
  const nodeCell = (k: number): number => Math.min(cy - 1, Math.floor(k / nx)) * cx + Math.min(cx - 1, k % nx);
  /** 가장 가까운 마디의 상태(격자 밖이면 −1) */
  const stateAt = (x: number, y: number): number => {
    const [i, j] = [Math.round((x - x0) / dx), Math.round((y - y0) / dy)];
    return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : node[j * nx + i]!;
  };

  // ── 1. 볼 자리: 부품에 닿았고 목표 밖에 남은 살이 있는 것 ──
  const seek = new Uint8Array(touches.length + 1);
  let any = false;
  const look = (c: number): void => {
    if (!touches[label[c]! - 1]) return;
    seek[label[c]!] = 1;
    any = true;
  };
  for (let k = 0; k < node.length; k++) if (node[k] === LEFT) look(nodeCell(k));
  for (let k = 0; k < pts.count; k++) if (point[k] === LEFT) look(cellAt(pts.x[k]!, pts.y[k]!));
  if (!any) return null;

  // ── 2. 둘레의 점: 세로 벽 바로 밖의 살핌 점과, 목표 밖에 이웃한 목표의 마디(기운 벽). 이어진 부품과 그 바깥마다 번호 ──
  const { partOf, gaps } = partsOf(node, nx);
  /** 둘레 하나 = 부품 하나와 그 바깥(또는 구멍) 하나: 구멍을 가는 날로 땄다고 바깥 둘레의 탭까지 그 날로 재지 않게 */
  const rims = new Map<number, number>();
  const rimOf = (solid: number, gap: number): number => {
    const k = solid * (gaps + 1) + gap;
    if (!rims.has(k)) rims.set(k, rims.size + 1);
    return rims.get(k)!;
  };
  const [gx, gy, gp] = [new Grow(new Float64Array(1024)), new Grow(new Float64Array(1024)), new Grow(new Uint32Array(1024))];
  for (let k = 0; k < pts.count; k++) {
    if (s.wall[k] !== WALL || point[k]! & ON) continue;
    const [x, y] = [pts.x[k]!, pts.y[k]!];
    const [i, j] = [Math.round((x - x0) / dx), Math.round((y - y0) / dy)];
    // 가장 가까운 부품의 마디와 바깥의 마디
    const p = [0, 0];
    const far = [Infinity, Infinity];
    for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++)
      for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) {
        const q = partOf[b * nx + a]!;
        const f = (x0 + a * dx - x) ** 2 + (y0 + b * dy - y) ** 2;
        const e = q > 0 ? 0 : 1;
        if (f < far[e]!) [p[e], far[e]] = [Math.abs(q), f];
      }
    gx.push(x);
    gy.push(y);
    gp.push(rimOf(p[0]!, p[1]!));
  }
  eachBrink(partOf, nx, (k, gap) => {
    gx.push(x0 + (k % nx) * dx);
    gy.push(y0 + Math.floor(k / nx) * dy);
    gp.push(rimOf(partOf[k]!, gap));
  });
  if (!gx.n) return null;
  /** 둘레 점의 자리와 그 둘레의 번호 */
  const [xs, ys, ps] = [gx.a.subarray(0, gx.n), gy.a.subarray(0, gx.n), gp.a.subarray(0, gx.n)];
  const parts = rims.size;

  // ── 3. 마디마다 가장 가까운 둘레 점: 이웃의 답을 이어받으며 앞뒤로 두 번씩 ──
  const near = new Int32Array(node.length).fill(-1);
  const far2 = (t: number, x: number, y: number): number => (xs[t]! - x) ** 2 + (ys[t]! - y) ** 2;
  for (let t = 0; t < xs.length; t++) {
    const k = rowOf(ys[t]!) * nx + colOf(xs[t]!);
    for (let e = 0; e < 4; e++) {
      const q = k + (e & 1) + (e > 1 ? nx : 0);
      const x = x0 + (q % nx) * dx;
      const y = y0 + Math.floor(q / nx) * dy;
      if (near[q]! < 0 || far2(t, x, y) < far2(near[q]!, x, y)) near[q] = t;
    }
  }
  const last = new Uint8Array(near.length);
  for (let turn = 0; turn < 4; turn++)
    for (let b = 0; b < ny; b++) {
      carry(xs, ys, near, last, spec, turn % 2 ? ny - 1 - b : b, turn);
      if (b % 256 === 255) yield 0;
    }
  // 칸마다의 둘레 점(가까운 것을 더 좁혀 찾는다)
  const start = new Uint32Array(cx * cy + 1);
  for (let t = 0; t < xs.length; t++) start[cellAt(xs[t]!, ys[t]!) + 1]!++;
  for (let c = 0; c < cx * cy; c++) start[c + 1]! += start[c]!;
  const list = new Uint32Array(xs.length);
  const fill = start.slice();
  for (let t = 0; t < xs.length; t++) list[fill[cellAt(xs[t]!, ys[t]!)]!++] = t;
  /**
   * 찾은 둘레 점과 그 거리. 595차: 거리는 칸의 백만분의 일로 자르고 그 반을 더한다 — 홈의 폭이 딱 두 칸 반이거나 마디가 폭의 딱 1/3 · 2/3에 놓이면,
   * 좌표의 끝자리 반올림(단위를 바꿔 저장한 같은 부품)만으로 틀이 온통 남은 살이 되곤 했다
   */
  const grain = cell * 1e-6;
  const wee = cell * cell;
  const hit = { t: -1, d: 0 };
  const find = (x: number, y: number): void => {
    const k = rowOf(y) * nx + colOf(x);
    let t = -1;
    let d = Infinity;
    // 칸의 한가운데는 벽을 따라 놓은 두 점에서 똑같이 멀다: 그때는 왼쪽, 그다음 아래의 것으로(거리는 줄기만 하고, 같으면 자리가 앞으로만 간다 — 돌지 않는다)
    const see = (q: number): void => {
      const f = far2(q, x, y);
      const tie = 1e-6 * (f + wee);
      if (f >= d + tie) return;
      const near = t >= 0 && !(f < d - tie);
      const u = near ? xs[q]! - xs[t]! : -1;
      const v = near ? ys[q]! - ys[t]! : 0;
      if (u < -grain || (u <= grain && v < -grain)) t = q;
      if (f < d) d = f;
    };
    see(near[k]!);
    see(near[k + 1]!);
    see(near[k + nx]!);
    see(near[k + nx + 1]!);
    for (let was = -1; was !== t; ) {
      was = t;
      const i = colOf(xs[t]!);
      const j = rowOf(ys[t]!);
      const [i0, i1] = [i ? i - 1 : 0, i < cx - 1 ? i + 2 : cx];
      for (let b = j ? j - 1 : 0; b <= j + 1 && b < cy; b++) for (let q = start[b * cx + i0]!, end = start[b * cx + i1]!; q < end; q++) see(list[q]!);
    }
    hit.t = t;
    hit.d = (Math.round(Math.sqrt(d) / grain) + 0.5) * grain;
  };

  // ── 4. 둘레를 따라간 날 ──
  /** 둘레마다 날의 반지름 → 따라간 길이 */
  const rides = Array.from({ length: parts + 1 }, () => new Map<number, number>());
  yield* s.paths((ax, ay, bx, by, r) => {
    const l = Math.hypot(bx - ax, by - ay);
    const n = Math.ceil(l / cell);
    for (let i = 0; i < n; i++) {
      const [x, y] = [ax + ((bx - ax) * (i + 0.5)) / n, ay + ((by - ay) * (i + 0.5)) / n];
      if (stateAt(x, y) > 0 && stateAt(x, y) & ON) continue;
      const k = rowOf(y) * nx + colOf(x);
      let [t, d] = [-1, Infinity];
      for (const q of [k, k + 1, k + nx, k + nx + 1]) {
        const f = far2(near[q]!, x, y);
        if (f < d) [t, d] = [near[q]!, f];
      }
      const ride = rides[ps[t]!]!;
      if (Math.abs(Math.sqrt(d) - r) <= r / 2) ride.set(r, (ride.get(r) ?? 0) + l / n);
    }
  });
  /** 둘레마다 날의 지름(작은 것부터) */
  const tools = rides.map((ride) => {
    const long = [...ride.values()].reduce((a, b) => Math.max(a, b), 0);
    return [...ride].flatMap(([r, l]) => (l >= long / 20 ? [2 * r] : [])).sort((a, b) => a - b);
  });
  const toolFor = (w: number, part: number): number | undefined => tools[part]!.find((t) => w >= 0.9 * t && w <= 2.15 * t);
  const widest = 2.15 * tools.reduce((a, l) => Math.max(a, l[l.length - 1] ?? 0), 0);
  if (!widest) return null;

  // ── 5. 홈의 폭: 부품 쪽이 뚫린 남은 살의 거리를 자리와 둘레마다 모은다 ──
  const lefts = leftOf(node, point);
  /** 603차: 그것마다 찾은 둘레 점과 거리(여러 번 찾으므로 적어 둔다. 거리는 늘 0보다 크다 — 0이면 아직) */
  const [leftT, leftD] = [new Int32Array(lefts.length), new Float64Array(lefts.length)];
  const findLeft = (m: number, x: number, y: number): void => {
    if (leftD[m]) {
      hit.t = leftT[m]!;
      hit.d = leftD[m]!;
      return;
    }
    find(x, y);
    leftT[m] = hit.t;
    leftD[m] = hit.d;
  };
  /** 목표 밖에 남은 마디와 살핌 점을 모두(k < 0이면 살핌 점 ~k). m = findLeft에 줄 번호 */
  const eachLeft = (run: (k: number, c: number, x: number, y: number, v: number, m: number) => void): void => {
    for (let m = 0; m < lefts.length; m++) {
      const k = lefts[m]!;
      if (k >= 0) run(k, nodeCell(k), x0 + (k % nx) * dx, y0 + Math.floor(k / nx) * dy, node[k]!, m);
      else run(k, cellAt(pts.x[~k]!, pts.y[~k]!), pts.x[~k]!, pts.y[~k]!, point[~k]!, m);
    }
  };
  const key = (id: number, part: number): number => id * (parts + 1) + part;
  const fronts = new Map<number, number[]>();
  eachLeft((_k, c, x, y, v, m) => {
    if (v & ON || !seek[label[c]!]) return;
    findLeft(m, x, y);
    const { t, d } = hit;
    if (d < 1.6 * cell || d > widest) return;
    const f = 1 - (1.5 * cell) / d;
    if (stateAt(xs[t]! + (x - xs[t]!) * f, ys[t]! + (y - ys[t]!) * f) !== 0) return;
    const at = key(label[c]!, ps[t]!);
    if (fronts.has(at)) fronts.get(at)!.push(d);
    else fronts.set(at, [d]);
  });
  const grooves = new Map<number, Groove>();
  for (const [at, all] of fronts) {
    all.sort((a, b) => a - b);
    /** i째 값부터 f배 안에 모인 수 */
    const within = (f: number, i0: number, i1: number): number[] => {
      const count: number[] = [];
      for (let i = i0, end = i0; i < i1; i++) {
        while (end < all.length && all[end]! <= all[i]! * f) end++;
        count.push(end - i);
      }
      return count;
    };
    // 5% 안에 모인 수가 가장 많은 곳의 1/3은 되는 가장 좁은 무리에서 10%까지, 0.5% 안에 모인 수가 가장 많은 봉우리의 절반이 넘는 첫 봉우리 —
    // 탭의 옆면은 더 좁은 거리에 드문드문 흩어지고, 벽 하나에 얇은 살이 남은 변은 그 옆에 조금 더 먼 봉우리를 만든다
    const loose = within(1.05, 0, all.length);
    const top = loose.reduce((a, n) => Math.max(a, n), 0);
    let first = 0;
    while (loose[first]! * 3 < top) first++;
    let last = first;
    while (last < all.length && all[last]! <= all[first]! * 1.1) last++;
    const tight = within(1.005, first, last);
    const most = tight.reduce((a, n) => Math.max(a, n), 0);
    let best = 0;
    while (tight[best]! * 2 < most) best++;
    while (best + 1 < tight.length && tight[best + 1]! > tight[best]!) best++;
    const w = all[first + best + (tight[best]! >> 1)]!;
    const tool = toolFor(w, at % (parts + 1));
    if (top >= 3 && w >= 2.5 * cell && tool) grooves.set(at, { w, tool, held: 0, free: 0 });
  }

  // ── 6. 홈의 한가운데에서 이어진 몫 ──
  const wide = [...grooves.values()].reduce((a, g) => Math.max(a, g.w), 0);
  /** 둘레마다의 홈(남은 살이 여러 자리로 나뉘었으면 여럿) */
  const byPart: [number, Groove][][] = Array.from({ length: parts + 1 }, () => []);
  for (const [at, g] of grooves) byPart[at % (parts + 1)]!.push([Math.floor(at / (parts + 1)), g]);
  for (const k of wide ? besideOf(node, near, xs, ys, spec, (0.7 * wide) ** 2) : []) {
    const [x, y] = [x0 + (k % nx) * dx, y0 + Math.floor(k / nx) * dy];
    find(x, y);
    const { t, d } = hit;
    const id = label[nodeCell(k)]!;
    const inBand = (g: Groove | undefined): g is Groove => !!g && d >= g.w / 3 && d <= (2 * g.w) / 3;
    if (node[k]! & LEFT) {
      const g = grooves.get(key(id, ps[t]!));
      if (inBand(g)) g.held++;
      continue;
    }
    // 뚫린 마디: 홈 건너에 어느 자리가 있나
    for (const [own, g] of byPart[ps[t]!]!) {
      if (!inBand(g)) continue;
      for (const e of [0.5, 1.25, 2]) {
        const f = (g.w + e * cell) / d;
        const [qx, qy] = [xs[t]! + (x - xs[t]!) * f, ys[t]! + (y - ys[t]!) * f];
        if (stateAt(qx, qy) !== LEFT || label[cellAt(qx, qy)] !== own) continue;
        g.free++;
        break;
      }
    }
  }
  /** 가를 자리 → 폭을 재지 못한 둘레에 쓸 홈 */
  const split = new Map<number, Groove>();
  for (const [at, g] of grooves) {
    const id = Math.floor(at / (parts + 1));
    if (!g.free || g.held > HELD * (g.held + g.free)) continue;
    if (!split.has(id) || g.w < split.get(id)!.w) split.set(id, g);
  }
  const grooveOf = (id: number, t: number): Groove => grooves.get(key(id, ps[t]!)) ?? split.get(id)!;

  // ── 7. 홈 안과 밖으로 ──
  const was = label.slice();
  const bits = new Uint8Array(cx * cy);
  const core = new Int32Array(cx * cy);
  const over = new Int32Array(cx * cy);
  /** 홈 밖은 반 칸으로 잘라 잇는다: 마디는 두 반 칸마다, 벽은 살핌 점마다 — 가는 벽이 끊기지 않고, 두 칸 반보다 넓은 홈은 건너지 않는다 */
  const [hx, hy] = [2 * cx, 2 * cy];
  const far = new Uint8Array(split.size ? hx * hy : 0);
  const half = (x: number, y: number): number => Math.max(0, Math.min(hy - 1, Math.floor((2 * (y - y0)) / dy + 1e-6))) * hx + Math.max(0, Math.min(hx - 1, Math.floor((2 * (x - x0)) / dx + 1e-6)));
  /** 홈 안은 살핌 점의 간격만큼만 잇는다 — 한 칸을 더 건너면 거친 칸에서 이웃한 탭이 한 자리가 된다 */
  const step = Math.max(1, reach - 1);
  const around = (k: number, run: (c: number) => void): void => {
    const [i, j] = [k % nx, Math.floor(k / nx)];
    for (let y = Math.max(0, j - 1); y <= Math.min(cy - 1, j); y++) for (let x = Math.max(0, i - 1); x <= Math.min(cx - 1, i); x++) run(y * cx + x);
  };
  eachLeft((k, c, x, y, v, m) => {
    if (!split.has(was[c]!)) return;
    let b = OVER;
    if (!(v & ON)) {
      findLeft(m, x, y);
      const { w } = grooveOf(was[c]!, hit.t);
      b = hit.d >= LIP * w ? CORE : hit.d >= w / 3 ? NEAR | UPPER : NEAR;
    }
    if (b === CORE) far[half(x, y)] = 1;
    if (k < 0) bits[c]! |= b;
    else around(k, (q) => (bits[q]! |= b));
  });
  const fresh: Split['fresh'] = [];
  const add = (tab: boolean, frame = false, held = false): number => touches.length + fresh.push({ frame, held, tab });

  /** 묶은 것들의 사실을 모은다. upper = 홈의 바깥 2/3만 */
  const survey = (of: Int32Array, all: Piece[], upper: boolean, wOf: (id: number, t: number) => Groove | null): void => {
    eachLeft((k, c, x, y, v, m) => {
      const p = all[of[c]! - 1];
      if (!p) return;
      if (v & ON) return void (upper || ((p.on = true), (p.touch = true)));
      findLeft(m, x, y);
      const { t, d } = hit;
      const g = wOf(was[c]!, t);
      if (!g || d >= LIP * g.w || (upper && d < g.w / 3)) {
        if (g && d >= LIP * g.w) p.core = true;
        return;
      }
      if (g.w < p.w) [p.w, p.tool] = [g.w, g.tool];
      if (d <= 1.01 * cell || (k < 0 && s.wall[~k] === WALL)) {
        p.touch = true;
        p.parts.add(ps[t]!);
        grow(p.foot, x, y);
      }
      if (Math.abs(d - g.w / 2) <= midst(g.w, cell)) grow(p.neck, x, y);
      if (k < 0) return;
      p.area += dx * dy;
      const [i, j] = [k % nx, Math.floor(k / nx)];
      if (!i || !j || i === nx - 1 || j === ny - 1) p[d > (2 * g.w) / 3 ? 'out' : 'side'] = true;
    });
  };
  const beside = (c: number): boolean => {
    const [i, j] = [c % cx, Math.floor(c / cx)];
    for (let y = Math.max(0, j - 1); y <= Math.min(cy - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(cx - 1, i + 1); x++) if (bits[y * cx + x]! & CORE) return true;
    return false;
  };

  if (split.size) {
    const of = new Int32Array(cx * cy);
    const all: Piece[] = [];
    flood(bits, NEAR | OVER, cx, cy, step, of, () => all.push(piece()), (i, j) => {
      if (beside(j * cx + i)) all[all.length - 1]!.core = true;
    });
    survey(of, all, false, grooveOf);
    // 홈의 바깥 2/3에서 다시 묶은 것: 하나에 둘이 들었으면 얇은 살로 이어진 탭들이다
    const up = new Uint8Array(cx * cy);
    for (let c = 0; c < up.length; c++) if (of[c] && bits[c]! & UPPER) up[c] = 1;
    const high = new Int32Array(cx * cy);
    const tops: Piece[] = [];
    flood(up, 1, cx, cy, step, high, () => tops.push(piece()), (i, j) => {
      const c = j * cx + i;
      if (high[c] === tops.length && !tops[tops.length - 1]!.touch) [tops[tops.length - 1]!.touch] = [!!++all[of[c]! - 1]!.tops];
      if (beside(c)) tops[tops.length - 1]!.core = true;
    });
    // 부품에 닿지 않은 것은 바깥의 것이다
    const ids = all.map((p) => (!p.touch ? 0 : p.tops < 2 && tabLike(p, p.w, cell) ? add(true) : -1));
    for (let c = 0; c < of.length; c++) {
      if (!split.has(was[c]!)) continue;
      label[c] = 0;
      if (!of[c]) continue;
      const id = ids[of[c]! - 1]!;
      if (id > 0) label[c] = id;
      else if (id) bits[c]! |= REST;
      else bits[c] = CORE;
    }
    // 부품에 닿지 않은 것은 그 점들도 홈 밖으로
    eachLeft((_k, c, x, y) => {
      if (split.has(was[c]!) && of[c] && !ids[of[c]! - 1]) far[half(x, y)] = 1;
    });
    // 얇은 살이나 부품 위에 남은 살과 이어진 탭: 홈의 바깥 2/3에서 다시 묶고, 그 밑동은 홈을 가로질러 닿는 것에 붙인다
    if (ids.includes(-1)) {
      survey(high, tops, true, grooveOf);
      const named: number[] = tops.map((p) => (tabLike(p, (2 * p.w) / 3, cell) ? -1 : 0));
      for (let c = 0; c < up.length; c++) {
        // 부품 위의 살만 있는 칸은 탭의 밑동이 아니다
        if (!(bits[c]! & REST) || !(bits[c]! & NEAR)) continue;
        let h = high[c]!;
        if (!h) {
          // 홈의 한가운데에서, 옆으로는 밑동이 벌어진 만큼(날 반지름의 반)까지. 칸이 벽에 걸치면 어느 쪽이 홈인지 몰라 두 쪽을 다 본다
          const [x, y] = [x0 + ((c % cx) + 0.5) * dx, y0 + (Math.floor(c / cx) + 0.5) * dy];
          find(x, y);
          const [bx, by, d] = [xs[hit.t]!, ys[hit.t]!, Math.max(hit.d, 1e-9)];
          const { w, tool } = grooveOf(was[c]!, hit.t);
          const [ux, uy] = [(x - bx) / d, (y - by) / d];
          for (const f of [w / 2, -w / 2]) for (const e of [0, 1, -1, 2, -2]) h ||= high[cellAt(bx + ux * f - (uy * e * tool) / 8, by + uy * f + (ux * e * tool) / 8)]!;
        }
        if (!h || !named[h - 1]) continue;
        if (named[h - 1]! < 0) named[h - 1] = add(true);
        label[c] = named[h - 1]!;
        // 벽에 걸친 칸이면 부품 위의 살은 남은 것끼리
        if (!(bits[c]! & OVER)) bits[c]! &= ~REST;
      }
      // 나머지는 이어진 것끼리 남은 살
      const left = new Int32Array(cx * cy);
      const names: number[] = [];
      flood(bits, REST, cx, cy, step, left, () => names.push(add(false)), () => {});
      for (let c = 0; c < left.length; c++) {
        if (!left[c]) continue;
        over[c] = names[left[c]! - 1]!;
        label[c] ||= over[c]!;
      }
    }
    // 홈 밖: 소재 끝에 닿으면 틀
    const joined = new Int32Array(hx * hy);
    const edges: { edge: boolean; held: boolean }[] = [];
    flood(far, 1, hx, hy, 2, joined, () => edges.push({ edge: false, held: false }), (i, j) => {
      const e = edges[edges.length - 1]!;
      const [a, b] = [i >> 1, j >> 1];
      if (!e.held) for (let y = Math.max(0, b - 1); y <= Math.min(cy - 1, b + 1); y++) for (let x = Math.max(0, a - 1); x <= Math.min(cx - 1, a + 1); x++) if (label[y * cx + x]) e.held = true;
    });
    // 반 칸이 아니라 소재의 끝에 놓인 점으로 본다 — 끝에서 조금 떨어진 고리가 틀이 되지 않게
    eachLeft((_k, _c, x, y) => {
      const id = joined[half(x, y)]!;
      if (id) edges[id - 1]!.edge ||= Math.min(x - x0, y - y0, x0 + cx * dx - x, y0 + cy * dy - y) < cell / 50;
    });
    const names = edges.map((e) => add(false, e.edge, e.held));
    eachLeft((k, c, x, y) => {
      const id = joined[half(x, y)]!;
      if (!id) return;
      const put = (q: number): void => {
        if (bits[q]! & CORE) core[q] = names[id - 1]!;
      };
      if (k < 0) put(c);
      else around(k, put);
    });
  }

  // ── 8. 틀 없이 부품에 붙은 것(소재를 몰라 홈의 바깥 벽이 소재 끝인 것, 홈 하나를 나눠 쓰는 두 부품 사이) ──
  const lone: Piece[] = touches.map(piece);
  // 소재 끝이 날의 바깥 끝에 꼭 놓이므로 조금 넓게 본다
  const alone = tools.map((l): Groove | null => (l.length ? { w: 1.15 * l[l.length - 1]!, tool: l[0]!, held: 0, free: 0 } : null));
  survey(was, lone, false, (id, t) => (seek[id] && !split.has(id) ? alone[ps[t]!]! : null));
  const tabs = lone.flatMap((p, i) => (seek[i + 1] && !split.has(i + 1) && !p.core && tabLike(p, p.w, cell) ? [i + 1] : []));
  if (!split.size && !tabs.length) return null;

  return {
    fresh,
    tabs,
    gone: [...split.keys()],
    at: (c, x, y, on, firm) => {
      const [a, b] = [label[c]!, core[c]!];
      if (on) return over[c]! || a;
      if (!b || (!a && firm)) return a || b;
      find(x, y);
      const { t, d } = hit;
      const { w } = grooveOf(was[c]!, t);
      // 600차: 부피는 벽의 참 자리에서 나눈다 — 살핌 점까지로 나누면 그 틈의 온 높이 틀이 낮은 탭에 들어 1 mm 탭이 7~20% 크게 나왔다
      if (d >= (firm ? w * LIP : w - s.rim)) return b;
      // 바깥 벽의 여유 띠: 홈을 가로질러 바로 안쪽에 있는 것의 끝이다
      const f = (LIP * w - cell / 2) / d;
      return a || label[cellAt(xs[t]! + (x - xs[t]!) * f, ys[t]! + (y - ys[t]!) * f)]! || b;
    },
    paints: (c) => !!label[c] || !!(core[c] && !fresh[core[c]! - 1 - touches.length]!.frame),
  };
}
