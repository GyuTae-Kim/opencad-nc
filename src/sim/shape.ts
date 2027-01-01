/**
 * 590차: 두 프로그램이 **깎은 모양**을 견준다(순수 셈 — DOM 없음, 워커와 시험이 쓴다). 같은 소재 · 같은 격자에서 두 쪽을 끝까지 깎아(engine.ts) 높이를 뺀다.
 *
 * 허용치 T(SHAPE_TOL)는 두 깎인 면 사이의 거리다. 높이만 빼면 벽은 마디 하나의 자리 차이가 깊이만큼의 차이가 되므로, 쪽마다 높이를 둘 만든다:
 * 날을 T/2만큼 줄인 것(위 = 이보다 높지 않다)과 늘린 것(아래 = 이보다 낮지 않다). 한쪽의 위가 다른 쪽의 아래보다도 T 넘게 낮을 때만 「더 깎았다」.
 * - 옆으로 T 안에서 어긋난 벽은 이 구간에 묻힌다. 볼은 반지름을 T/2 줄이고 늘리면 면이 법선으로 T/2씩 움직이므로(끝 자리를 맞춘 몫은 높이의 T가 갚는다) 비탈에서도 법선 거리 T.
 *   원뿔은 r이 바뀌어도 비탈은 그대로라 남는 몫 (√(1+기울기²) − 1)·T/2를 높이로 더한다.
 * - 그래서 원호를 T 안의 직선으로 나눈 것, 소수 셋째 자리로 자른 좌표, 인치와 mm로 적은 같은 치수는 다르다고 나오지 않는다.
 *
 * 칸보다 작은 다름: 마디 말고도 살핌 점을 둔다 — 절삭 선분의 가운데, 벽의 바로 안과 바로 밖(볼 · 불 노즈 · 드릴은 그 깊이에서 닿는 반지름과 그 안쪽 몇 곳), 모서리와 끝점 둘레(칸의 1/4 간격으로 — 길이 아주 길어 점이 마디보다 많아지면 벌린다). 다른 곳의 둘레는 어느 한쪽의 벽이거나
 * 길의 가운데이므로, 큰 소재의 작은 구멍 하나나 0.1 mm 옮긴 벽도 걸린다. 두 쪽에 똑같이 있는 선분은 다름을 만들지 않으므로 한쪽에만 있는 선분이 닿는 둘레에만 둔다.
 *
 * 부피: 다른 칸마다 고르게 흩은 점(R2 수열)에서 줄이지도 늘리지도 않은 날로 다시 깎아 높이의 차를 잰다 — 마디 수로 세면 벽마다 칸 반만큼 틀린다.
 *
 * 일의 크기: 선분 수 n, 마디 수 N, 살핌 점 P(N 넘게 두지 않는다 — 넘으면 간격을 늘린다)일 때 훑기 O(n) 다섯 번 안쪽, 깎기는 깎기 시뮬레이션의 두 배 × 두 쪽,
 * 다시 깎기는 다른 칸의 점(10만, 다른 칸이 더 많으면 칸마다 하나)에 한 번씩. 점의 높이는 그 점을 더 낮출 수 있는 선분만 셈한다(Points.bands · lowAt). 603차: 선분은 성긴 것부터 찍어(Bunch) 나머지가 거리만 보고 끝나게 한다.
 * 기억은 마디마다 높이 넷, 점마다 자리와 높이 넷, 선분마다 해시 8바이트.
 *
 * 591차: 둘째 쪽이 목표 모양(STL — target.ts)일 수도 있다. 이동이 없으므로 훑기는 하지 않고 온 소재를 본다. 살핌 점은 프로그램의 길과 함께 STL의 벽과 좁은 면에도 두고, 위 · 아래 띠는 옆으로 T/2 안의
 * 가장 높은 값과 낮은 값이다. 부품의 둘레 밖에서 소재 끝까지 이어지고 부품에 닿지 않은 남은 소재는 다른 곳으로 세지 않고 따로 준다(rest) — 둘레를 따라 떼어 낸 틀이다.
 * 이 앱이 저장한 STL(own)은 마디마다 잰 높이를 이은 면이라 벽이 한 칸 비스듬하다. 참인 값은 마디에만 있으므로 그 STL의 격자에서 마디끼리만 견주고, 원호를 칸의 1/4까지 거칠게 나눠 깎은 것이라 날의 띠를 그만큼 넓힌다.
 *
 * 597차: 목표 모양과 견줄 때 한쪽에서 깎는 프로그램이 여럿일 수 있다(sides = 깎는 차례). 높이는 가장 낮은 것만 남으므로 같은 쪽의 것들을 한 격자에 차례로 깎으면 이어 깎은 것과 같고, 답은 차례에 기대지 않는다.
 * 여럿이면 자리마다 어느 물림의 몇째 이동인지(ShapePlace.by) 적는다 — credit의 표.
 */
import { FLAG_MACHINE_EST, MOVE_ARC } from '../model';
import { SIM_MOVE_REGION, SimEngine, type SimMoves } from './engine';
import { toFacePoint } from './face';
import { FACE, LEFT, ON, WALL, flood, splitFrames, type Split } from './frame';
import { HeightGrid, MARK_LESS, MARK_MORE, type GridSpec, type SimRegions, type StampResult } from './grid';
import { finder, type Cut, type Keep } from './keep';
import type { SeatAsk } from './seat-fit';
import type { ShapeMesh } from './shape-protocol';
import type { SidePaint } from './side-paint';
import { Grow, goalPoints, kept, nodeHeights, nodeVertices, peakOf, pointHeights, pointRing, reachOf, ringOf, type Bins, type Goal, type Near, type Stl } from './target';
import { profileAt, type PreparedTool } from './tool';

/** 허용치(mm) = 0.0005 inch. CAM이 원호를 직선으로 나눌 때 흔히 쓰는 0.01 mm에, 소수 셋째 자리로 자른 끝점의 어긋남(0.0007)을 양쪽 몫으로 더한 값 */
export const SHAPE_TOL = 0.0127;

/** 견줄 한쪽 */
export interface ShapeSide {
  moves: SimMoves;
  /** 공구 번호 → 날(격자의 단위)과 이름표(두 쪽에서 같은 날이면 같은 글) */
  tools: { number: number; tool: PreparedTool; key: string }[];
  /** 이동의 길이 단위 → 격자의 단위(인치 글을 mm 격자에서 = 25.4). 점은 moves.back이 옮긴다 */
  scale: number;
  /** 592차: 아래에서 깎는다(flip.ts). moves.back은 격자의 좌표에서 Z의 부호를 뒤집은 자리로 옮긴다 */
  under?: boolean;
  /** 599차: 옆에서 깎는다(sides.ts) — 공구가 격자의 X축(0)이나 Y축(1)과 나란하다. moves.back은 그 축이 위인 좌표로 옮긴다(under면 그 축의 −쪽에서) */
  across?: 0 | 1;
}
export interface ShapeInput {
  spec: GridSpec;
  /** 허용치(격자의 단위) */
  tol: number;
  /** 두 프로그램. 목표 모양과 견주면 물림마다 하나씩, 깎는 차례로 */
  sides: readonly ShapeSide[];
  /** 목표 모양: 파일의 수 → 격자의 좌표(affine.ts 꼴 12개), 이 앱이 저장한 STL인가, 면이 모두 맞물렸나 */
  goal?: { m: Float64Array; own: boolean; whole?: boolean };
  /** 592차: 아래에서 깎는 프로그램이 있다(flip.ts) */
  flip?: boolean;
  /** 599차: 옆에서 깎는 물림이 있는 축(X · Y)마다 그 축을 위로 놓은 격자 */
  across?: readonly [GridSpec | null, GridSpec | null];
  /** 601차: 물림이 하나나 둘이어도 파먹은 곳마다 어느 이동인지 적는다(app/turn-hint.ts가 물림이 바뀐 자리를 찾는다). 수들은 프로그램 하나를 토막 낼 이동의 번호 — 토막마다 깎은 것이 있는지도 준다(ShapeResult.idle) */
  who?: readonly number[];
  /** 604차: 이 견주기의 물림마다 깎은 것을 워커에 이만큼(바이트)까지 간직한다(keep.ts) */
  keep?: number;
  /** 606차: 워커가 성긴 칸(coarser)으로 견준 어림을 먼저 보내고(shape-protocol.ts rough) 이어서 이것을 셈한다 */
  ahead?: boolean;
  /** 606차: 살핌 점과 부피를 재는 점을 덜 놓는다(어림이면 될 때) */
  few?: boolean;
  /** 606차: 쓰지 않을 것을 셈하지 않는다 — names: 물림이 여럿이어도 자리마다 어느 물림의 것인지, mesh: 소재의 그림과 어느 쪽에서도 보이지 않는 면(자리를 찾으려고 깎아 볼 때 — setups.ts tryCuts) */
  skip?: 'names' | 'mesh';
  /** 602차: 깎지 않고, 뒤집은 부품이 놓였을 만한 자리들에 who로 토막 낸 프로그램을 대어만 본다(seat-fit.ts). 답은 ShapeResult.fits */
  seats?: SeatAsk;
}

/** 이어진 자리 하나(길이는 격자의 단위) */
export interface ShapePlace {
  /** 둘째 쪽이 더 깎은 곳(거짓이면 덜 깎은 곳) */
  more: boolean;
  volume: number;
  /** 위에서 본 넓이(부피를 나누면 평균 깊이) */
  area: number;
  /** 가장 큰 높이 차이와 그 자리(x · y · 첫째 쪽 높이 · 둘째 쪽 높이) */
  depth: number;
  at: [number, number, number, number];
  min: [number, number];
  max: [number, number];
  /** 마디에는 걸리지 않고 살핌 점에만 걸렸다 — 칸보다 좁다 */
  thin: boolean;
  /** 592차: 두 쪽에서 깎는 부품이면 위쪽(0) · 아래쪽(1) · 뚫을 곳(2) */
  side?: 0 | 1 | 2;
  /** 599차: 옆에서 본 자리면 그 축(X = 0 · Y = 1). 넓이 · at · min · max는 그 축이 위인 좌표(flip.ts Axis)이고 side의 위 · 아래는 그 축의 + · −다 */
  across?: 0 | 1;
  /** 594차: 탭(브리지)으로 보이는 남은 살(frame.ts) */
  tab?: boolean;
  /** 597차: 그 자리를 그렇게 깎은 물림(sides의 번호)과 이동. 가까이 지난 이동이 없으면 없다 */
  by?: [number, number];
  /** 601차: 파먹은 곳이면 그 자리에서 목표보다 깊이 들어간 첫 이동(by는 지금 깊이까지 처음 간 이동이라 정삭일 수 있다). ShapeInput.who일 때만 */
  since?: [number, number];
}

export interface ShapeResult {
  /** 부피가 큰 것부터 */
  places: ShapePlace[];
  /** 더 깎은 부피와 덜 깎은 부피 */
  more: number;
  less: number;
  /** 소재에 닿는 이동이 두 쪽에서 똑같다(차례와 방향만 다를 수 있다) — 높이를 셈할 것도 없이 같은 모양이다 */
  identical: boolean;
  /** 급속이 소재를 지난 이동 수와 첫 이동(쪽마다) */
  rapid: [number, number][];
  /** 견준 마디 수와 살핌 점 수 */
  nodes: number;
  probes: number;
  /** 591차: 목표 모양의 둘레 밖에서 소재 끝까지 이어진 남은 소재의 부피 */
  rest: number;
  /** 594차: 그 가운데 탭이나 남은 살로 부품에 아직 붙어 있는 틀의 부피(frame.ts) — rest에 들지 않는다 */
  held?: number;
  /** 592차: 뚫을 곳에 남은 허용치보다 얇은 막(가장 두꺼운 두께와 그 자리) */
  film?: { thick: number; at: [number, number] };
  /** 592차: 위에서도 아래에서도 보이지 않는 면이 있는 자리. overlap = 덩어리끼리 파고들어 다 가리지 못했다 */
  hidden?: { at: number[]; overlap: boolean };
  /** 601차: who의 토막마다, 소재에서 깎아 낸 것이 하나도 없나 */
  idle?: boolean[];
  /** 602차: 자리 · 토막마다 seat-fit.ts FIT개씩의 수 */
  fits?: Float64Array;
  /** SeatAsk.slide의 자리마다 내린 만큼 */
  drops?: Float64Array;
}

/** 606차: 고운 답에 앞서 보일 성긴 셈: 칸을 가로세로 COARSER배로 */
const COARSER = 4;
export function coarser(input: ShapeInput): ShapeInput {
  const { who: _w, keep: _k, ahead: _a, goal, ...rest } = input;
  const wide = (s: GridSpec): GridSpec => {
    const [cx, cy] = [Math.ceil((s.nx - 1) / COARSER), Math.ceil((s.ny - 1) / COARSER)];
    return { ...s, nx: cx + 1, ny: cy + 1, dx: ((s.nx - 1) * s.dx) / cx, dy: ((s.ny - 1) * s.dy) / cy };
  };
  const [u, v] = input.across ?? [];
  return { ...rest, spec: wide(input.spec), ...(input.across ? { across: [u ? wide(u) : null, v ? wide(v) : null] } : {}), goal: { ...goal!, whole: false }, few: true, skip: 'names' };
}

/** 쉬는 사이(ms) — 부르는 쪽이 진행을 알린다 */
const SLICE = 80;
/** 가장자리에서 살핌 점까지(T/2의 배수): 벽이 T의 1.05배 넘게 어긋나면 점이 걸린다 */
export const RIM = 1.1;
/** 살핌 점은 칸의 1/DENSE까지 촘촘히 */
export const DENSE = 4;
/** 살핌 점을 많아야 이만큼 놓는다(넘으면 간격을 늘린다) */
export const roomOf = ({ few }: Pick<ShapeInput, 'few'>, nodes: number): number => Math.max(few ? nodes / 4 : nodes, few ? 10_000 : 100_000);
/** 부피를 재려고 다른 칸에 흩는 점의 수(다른 칸이 더 많으면 칸마다 하나) */
export const spotsOf = ({ few }: Pick<ShapeInput, 'few'>): number => (few ? 10_000 : 100_000);
/** 살핌 점과 다시 깎는 점의 묶음 한 변(칸) */
const PACK = 4;
/** 601차: 이동을 이만큼씩 묶어 지나간 네모를 담고(hullsOf), 점은 한 변 COARSE칸으로 성기게 센다 */
const HULL = 64;
const COARSE = 64;
/** R2 수열(플라스틱 수의 거듭제곱 역수) */
const R2X = 0.7548776662466927;
const R2Y = 0.5698402909980532;

interface BandTool extends PreparedTool {
  id: number;
  /** 줄인 날(높이의 위)과 늘린 날(아래), 원뿔이면 끝을 올리고 내리는 몫 */
  small: PreparedTool;
  big: PreparedTool;
  lift: number;
}

/** 날을 e만큼 늘리거나(양수) 줄인 것 */
function grown(t: PreparedTool, e: number): PreparedTool {
  const r = Math.max(1e-9, t.r + e);
  if (t.code === 1) return { code: 1, r, rc: r, flat: 0, slope: 0 };
  if (t.code === 2 && t.rc + e > 1e-9) return { code: 2, r, rc: t.rc + e, flat: t.flat, slope: 0 };
  if (t.code === 3) return { code: 3, r, rc: 0, flat: Math.min(r, t.flat), slope: t.slope };
  return { code: 0, r, rc: 0, flat: r, slope: 0 };
}

const bandTool = ({ bodies: _, ...t }: PreparedTool, id: number, e: number): BandTool => ({ ...t, id, small: grown(t, -e), big: grown(t, e), lift: t.code === 3 ? (Math.sqrt(1 + t.slope * t.slope) - 1) * e : 0 });

/** 끝에서 h만큼 위에서 날의 반지름(profileAt의 거꾸로) */
function radiusAt(t: PreparedTool, h: number): number {
  if (t.code === 3) return Math.min(t.r, t.flat + Math.max(0, h) / t.slope);
  if (t.code === 0 || h >= t.rc) return t.r;
  return t.flat + Math.sqrt(Math.max(0, t.rc * t.rc - (t.rc - h) ** 2));
}

/**
 * 살핌 점을 놓을 반지름들: 벽의 바로 안과 밖. 볼 · 불 노즈 · 드릴은 끝이 가라앉은 만큼(h)만 소재에 닿으므로 그 높이의 반지름과,
 * 앞서 깎인 바닥에서는 더 안쪽만 드러나므로 그 안의 몇 곳
 */
function rims(t: PreparedTool, h: number, e: number): number[] {
  if (t.code === 0 || !(t.r > 0)) return [t.r - RIM * e, t.r + RIM * e];
  const w = radiusAt(t, h);
  return [w + RIM * e, w - 3 * e, ...(w < t.r ? [] : [w - RIM * e]), w * 0.9, w * 0.75, w * 0.5];
}

/** 32비트 둘의 모임(열린 주소) */
class KeySet {
  private t = new Uint32Array(1 << 12);
  private n = 0;
  has(a: number, b: number): boolean {
    return this.t[this.find(a, b) + 1] !== 0;
  }
  add(a: number, b: number): boolean {
    let i = this.find(a, b);
    if (this.t[i + 1]) return false;
    if (++this.n * 4 > this.t.length) {
      const old = this.t;
      this.t = new Uint32Array(old.length * 2);
      for (let k = 0; k < old.length; k += 2)
        if (old[k + 1]) {
          const j = this.find(old[k]!, old[k + 1]!);
          this.t[j] = old[k]!;
          this.t[j + 1] = old[k + 1]!;
        }
      i = this.find(a, b);
    }
    this.t[i] = a;
    this.t[i + 1] = b | 1;
    return true;
  }
  private find(a: number, b: number): number {
    const m = this.t.length - 2;
    b = (b | 1) >>> 0;
    a >>>= 0;
    for (let i = (Math.imul(a ^ (b >>> 7), 2) >>> 0) & m; ; i = (i + 2) & m) if (!this.t[i + 1] || (this.t[i] === a && this.t[i + 1] === b)) return i;
  }
}

/** 정수들의 해시 둘(h[0], h[1]) */
const h = new Uint32Array(2);
let [ha, hb] = [0, 0];
/** 정수 하나를 섞는다 */
function mix(x: number): void {
  ha = Math.imul(ha ^ x, 0xcc9e2d51);
  ha = (ha << 15) | (ha >>> 17);
  hb = Math.imul(hb ^ x ^ (ha >>> 9), 0x1b873593);
  hb = (hb << 13) | (hb >>> 19);
}
function open(): void {
  ha = 0x9e3779b9;
  hb = 0x85ebca6b;
}
function shut(): void {
  h[0] = Math.imul(ha ^ (ha >>> 16), 0x85ebca6b);
  h[1] = Math.imul(hb ^ (hb >>> 15), 0xc2b2ae35);
}
function hash(v: ArrayLike<number>): void {
  open();
  for (let i = 0; i < v.length; i++) mix(v[i]!);
  shut();
}

/** 점 (x, y)에서 선분 a → b(변위 dx · dy, 길이² l2 > 0)까지의 거리² */
function segment2(ax: number, ay: number, dx: number, dy: number, l2: number, x: number, y: number): number {
  const s = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
  return (x - ax - s * dx) ** 2 + (y - ay - s * dy) ** 2;
}

/** 603차: 날 끝에서 g만큼 위의 점을 낮출 수 있는 가장 먼 거리²(반올림의 몫 spare를 더해 넉넉히. g가 0보다 크지 않으면 −1). 볼은 g(2R − g), 불 노즈는 평평한 데까지 더한 것, 원뿔은 (끝의 반지름 + g/기울기)² */
function limitOf(t: PreparedTool, g: number, spare: number): number {
  if (!(g > 0)) return -1;
  const { code, r, rc } = t;
  if (code === 1 && g < r) return g * (2 * r - g) * (1 + 1e-9) + spare;
  if (code === 2 && g < rc) return (t.flat + Math.sqrt(g * (2 * rc - g))) ** 2 * (1 + 1e-9) + spare;
  if (code === 3 && g < (r - t.flat) * t.slope) return (t.flat + g / t.slope) ** 2 * (1 + 1e-9) + spare;
  return r * r * (1 + 1e-9) + spare;
}

/**
 * 선분이 지나간 날의 아랫면이 (x, y)에서 가장 낮은 높이. grid.ts stampSegment와 같은 셈을 점 하나에. 닿지 않거나 cur보다 낮지 않은 것이 뻔하면 Infinity —
 * 날 끝의 가장 낮은 높이에 가장 가까운 거리의 날 높이를 더한 것보다 낮을 수는 없다(3D 정삭은 점마다 수십 번 지나가 대개 여기서 끝난다)
 */
export function lowAt(t: PreparedTool, ax: number, ay: number, az: number, bx: number, by: number, bz: number, x: number, y: number, cur = Infinity): number {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const wx = x - ax;
  const wy = y - ay;
  const R2 = t.r * t.r;
  const L2 = dx * dx + dy * dy;
  const ww = wx * wx + wy * wy;
  if (L2 <= 1e-18 * Math.max(1, ax * ax, ay * ay, az * az, bz * bz)) return ww > R2 ? Infinity : Math.min(az, bz) + profileAt(t, Math.sqrt(ww));
  const kk = wx * dx + wy * dy;
  const c = kk / L2;
  const t0 = Math.max(0, Math.min(1, c));
  const near = Math.max(0, ww - 2 * kk * t0 + L2 * t0 * t0);
  if (near > R2) return Infinity;
  const least = profileAt(t, Math.sqrt(near));
  if (Math.abs(dz) <= 1e-12) return az + dz * t0 + least;
  if (Math.min(az, bz) + least >= cur) return Infinity;
  const sq = Math.sqrt(Math.max(0, kk * kk - L2 * (ww - R2)));
  let lo = Math.max(0, (kk - sq) / L2);
  let hi = Math.min(1, (kk + sq) / L2);
  if (lo > hi) lo = hi = t0;
  if (t.code === 0) return az + dz * (dz > 0 ? lo : hi);
  if (az + dz * (dz > 0 ? lo : hi) + least >= cur) return Infinity;
  const at = (s: number): number => az + dz * s + profileAt(t, Math.min(t.r, Math.sqrt(Math.max(0, ww - 2 * kk * s + L2 * s * s))));
  // 볼과 원뿔은 기울기가 0인 자리를 바로 푼다(길을 늘인 직선까지의 거리² = side)
  const side = Math.max(0, ww - kk * c);
  if (t.code === 1) return at(Math.max(lo, Math.min(hi, c - dz * Math.sqrt(Math.max(0, R2 - side) / (L2 * (L2 + dz * dz))))));
  if (t.code === 3 && !t.flat) {
    const k = t.slope * t.slope * L2 - dz * dz;
    return at(k > 0 ? Math.max(lo, Math.min(hi, c - dz * Math.sqrt(side / (L2 * k)))) : dz > 0 ? lo : hi);
  }
  // 불 노즈와 끝이 잘린 원뿔: 볼록 함수의 황금 분할
  const G = 0.6180339887498949;
  let best = Math.min(at(lo), at(hi));
  let p = hi - G * (hi - lo);
  let q = lo + G * (hi - lo);
  let fp = at(p);
  let fq = at(q);
  for (let i = 0; i < 32; i++) {
    best = Math.min(best, fp, fq);
    if (fp <= fq) {
      hi = q;
      q = p;
      fq = fp;
      p = hi - G * (hi - lo);
      fp = at(p);
    } else {
      lo = p;
      p = q;
      fp = fq;
      q = lo + G * (hi - lo);
      fq = at(q);
    }
  }
  return best;
}

/** 영역 ri의 고리들에 대해 점이 안인지(짝홀)와 둘레까지의 거리 */
function ringAt(reg: SimRegions, ri: number, x: number, y: number): [boolean, number] {
  let inside = false;
  let d2 = Infinity;
  for (let r = reg.ringStart[ri]!; r < reg.ringStart[ri + 1]!; r++) {
    const p0 = reg.pointStart[r]!;
    const p1 = reg.pointStart[r + 1]!;
    for (let p = p0; p < p1; p++) {
      const q = p + 1 < p1 ? p + 1 : p0;
      const [ax, ay, bx, by] = [reg.xy[p * 2]!, reg.xy[p * 2 + 1]!, reg.xy[q * 2]!, reg.xy[q * 2 + 1]!];
      if (ay <= y !== by <= y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) inside = !inside;
      const [ex, ey] = [bx - ax, by - ay];
      const l2 = ex * ex + ey * ey;
      const s = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / l2)) : 0;
      d2 = Math.min(d2, (x - ax - s * ex) ** 2 + (y - ay - s * ey) ** 2);
    }
  }
  return [inside, Math.sqrt(d2)];
}

/** 점마다의 높이와, 묶음마다 가장 높은 점(이보다 낮지 않은 날은 그 묶음을 건너뛴다 — grid.ts의 덩어리와 같은 꼴) */
interface Heights {
  z: Float32Array;
  top: Float32Array;
}

/** 흩은 점들을 묶음(PACK × PACK칸)에 나눠 담은 것 */
export class Points {
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** 묶음(가로로 nx개씩)마다 첫 점 번호 */
  readonly start: Uint32Array;
  readonly nx: number;
  private readonly ny: number;
  private readonly px: number;
  readonly py: number;

  /** 603차: 목표 모양을 훑을 때 쓰는 더 잔 묶음(target.ts binsOf — 처음 쓸 때 만들고, 같은 점들을 다르게 본 것(seen)끼리 나눠 쓴다) */
  readonly bins: { of: Bins | null } = { of: null };

  /** xy의 처음 n점(격자 안의 점만 주어야 한다). order = 담은 차례 → 처음 번호 */
  readonly order: Uint32Array;
  constructor(readonly spec: GridSpec, xy: Float64Array, readonly count: number) {
    this.nx = Math.ceil((spec.nx - 1) / PACK);
    this.ny = Math.ceil((spec.ny - 1) / PACK);
    this.px = spec.dx * PACK;
    this.py = spec.dy * PACK;
    const start = (this.start = new Uint32Array(this.nx * this.ny + 1));
    const of = new Uint32Array(count);
    for (let k = 0; k < count; k++) start[(of[k] = this.col(xy[k * 2]!) + this.nx * this.row(xy[k * 2 + 1]!)) + 1]!++;
    for (let c = 0; c < this.nx * this.ny; c++) start[c + 1]! += start[c]!;
    this.x = new Float64Array(count);
    this.y = new Float64Array(count);
    this.order = new Uint32Array(count);
    const at = start.slice();
    for (let k = 0; k < count; k++) {
      const i = at[of[k]!]!++;
      this.x[i] = xy[k * 2]!;
      this.y[i] = xy[k * 2 + 1]!;
      this.order[i] = k;
    }
  }
  col(x: number): number {
    return Math.max(0, Math.min(this.nx - 1, Math.floor((x - this.spec.x0) / this.px)));
  }
  row(y: number): number {
    return Math.max(0, Math.min(this.ny - 1, Math.floor((y - this.spec.y0) / this.py)));
  }

  /** 601차: 네모 [x0, x1] × [y0, y1]에 점이 있을 수 있나(COARSE × COARSE칸의 누적 수로 — 없다고 하면 정말로 없다) */
  private sums: Uint32Array | null = null;
  within(x0: number, y0: number, x1: number, y1: number): boolean {
    const { spec } = this;
    const bin = (v: number, from: number, width: number): number => Math.max(0, Math.min(COARSE - 1, Math.floor(((v - from) / width) * COARSE)));
    const [w, d] = [(spec.nx - 1) * spec.dx, (spec.ny - 1) * spec.dy];
    if (!this.sums) {
      const s = (this.sums = new Uint32Array((COARSE + 1) ** 2));
      for (let i = 0; i < this.count; i++) s[(bin(this.y[i]!, spec.y0, d) + 1) * (COARSE + 1) + bin(this.x[i]!, spec.x0, w) + 1]!++;
      for (let j = 1; j <= COARSE; j++) for (let i = 1, k = j * (COARSE + 1) + 1; i <= COARSE; i++, k++) s[k]! += s[k - 1]! + s[k - COARSE - 1]! - s[k - COARSE - 2]!;
    }
    const s = this.sums;
    const [i0, i1, j0, j1] = [bin(x0, spec.x0, w), bin(x1, spec.x0, w) + 1, bin(y0, spec.y0, d) * (COARSE + 1), (bin(y1, spec.y0, d) + 1) * (COARSE + 1)];
    return s[j1 + i1]! - s[j0 + i1]! - s[j1 + i0]! + s[j0 + i0]! > 0;
  }

  /** 처음 번호의 차례로 적은 것(뒤가 모자라면 0)을 담은 차례로 */
  told(v: Grow<Uint32Array>): Uint8Array {
    const out = new Uint8Array(this.count);
    for (let i = 0; i < this.count; i++) if (this.order[i]! < v.n) out[i] = v.a[this.order[i]!]!;
    return out;
  }

  /** 592차: 같은 점들을 윗면과 바닥이 다른 격자로 본 것 */
  seen(spec: GridSpec): Points {
    return Object.assign(Object.create(Points.prototype) as Points, this, { spec });
  }

  /** 깎지 않은 높이 */
  fresh(): Heights {
    const { top } = this.spec;
    const h = { z: new Float32Array(this.count).fill(top), top: new Float32Array(this.nx * this.ny).fill(top) };
    for (let c = 0; c < h.top.length; c++) if (this.start[c + 1] === this.start[c]) h.top[c] = -Infinity;
    return h;
  }

  /** 상자(반지름 R만큼 넓힌 선분)에 걸린 묶음마다. 줄마다 그 줄에 닿는 선분 토막의 x만 본다 */
  private each(ax: number, ay: number, bx: number, by: number, R: number, run: (pack: number, i: number, j: number) => void): void {
    const s = this.spec;
    if (Math.max(ay, by) + R < s.y0 || Math.max(ax, bx) + R < s.x0 || Math.min(ay, by) - R > s.y0 + (s.ny - 1) * s.dy || Math.min(ax, bx) - R > s.x0 + (s.nx - 1) * s.dx) return;
    const [j0, j1] = [this.row(Math.min(ay, by) - R), this.row(Math.max(ay, by) + R)];
    const dy = by - ay;
    for (let j = j0; j <= j1; j++) {
      let [t0, t1] = [0, 1];
      if (Math.abs(dy) > 1e-12) {
        const y0 = s.y0 + j * this.py - R;
        const [p, q] = [(y0 - ay) / dy, (y0 + this.py + 2 * R - ay) / dy];
        t0 = Math.max(0, Math.min(p, q));
        t1 = Math.min(1, Math.max(p, q));
        if (t0 > t1) continue;
      }
      const [xa, xb] = [ax + (bx - ax) * t0, ax + (bx - ax) * t1];
      const i1 = this.col(Math.max(xa, xb) + R);
      for (let i = this.col(Math.min(xa, xb) - R); i <= i1; i++) run(j * this.nx + i, i, j);
    }
  }

  /** 597차: 선분에서 R 안에 있을 수 있는 묶음의 점마다 */
  close(ax: number, ay: number, bx: number, by: number, R: number, run: (i: number) => void): void {
    this.each(ax, ay, bx, by, R, (pack) => {
      for (let i = this.start[pack]!; i < this.start[pack + 1]!; i++) run(i);
    });
  }

  /** 묶음의 점마다 높이를 낮춘다(low = 이보다 낮아지지 않는다) */
  private lower(h: Heights, pack: number, low: number, at: (x: number, y: number, cur: number) => number): void {
    const { z, top } = h;
    let max = -Infinity;
    for (let i = this.start[pack]!; i < this.start[pack + 1]!; i++) {
      let v = z[i]!;
      if (v > low) {
        const w = Math.max(this.spec.bottom, at(this.x[i]!, this.y[i]!, v));
        if (w < v) v = z[i] = w;
      }
      if (v > max) max = v;
    }
    top[pack] = max;
  }

  /**
   * 선분이 지나간 날로 점들을 낮춘다. 603차: 점마다 날의 높이를 셈하기 전에 선분까지의 거리²만으로 거른다 — 날의 아랫면은 가운데에서 멀수록 높으므로, 지금 높이보다 낮아질 수 있는 거리(radiusAt)보다 먼 점은 바뀌지 않는다.
   * 정삭은 점마다 수백 번 지나가고 거의 모두 여기서 끝난다. 거르는 거리에는 반올림의 몫을 넉넉히 더하므로 남은 점의 셈은 전과 같다
   */
  stamp(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: PreparedTool, h: Heights): void {
    this.bands(ax, ay, az, bx, by, bz, 0, t, h, null, null);
  }
  /** 603차: 굵은 날 t를 lift만큼 내려 h에, (있으면) 가는 날 t2를 lift만큼 올려 h2에 — 같은 선분이므로 점마다의 거리를 한 번만 잰다 */
  bands(ax: number, ay: number, az: number, bx: number, by: number, bz: number, lift: number, t: PreparedTool, h: Heights, t2: PreparedTool | null, h2: Heights | null): void {
    const { spec, nx, px, py, start, x: X, y: Y } = this;
    const { x0, y0, bottom } = spec;
    const { z, top } = h;
    const R = t.r;
    if (Math.max(ay, by) + R < y0 || Math.max(ax, bx) + R < x0 || Math.min(ay, by) - R > y0 + (spec.ny - 1) * spec.dy || Math.min(ax, bx) - R > x0 + (spec.nx - 1) * spec.dx) return;
    const [a1, b1] = [az - lift, bz - lift];
    const [a2, b2] = [az + lift, bz + lift];
    const low = Math.min(a1, b1);
    const low2 = t2 ? Math.min(a2, b2) : Infinity;
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    // lowAt이 한 점으로 보는 선분
    const inv = l2 <= 1e-18 * Math.max(1, ax * ax, ay * ay, az * az, bz * bz) ? 0 : 1 / l2;
    const half = Math.hypot(px, py) / 2;
    const spare = 1e-7 * R * R + 1e-12 * R * (1 + Math.abs(low) + Math.abs(lift));
    const j1 = this.row(Math.max(ay, by) + R);
    for (let j = this.row(Math.min(ay, by) - R); j <= j1; j++) {
      let s0 = 0;
      let s1 = 1;
      if (Math.abs(dy) > 1e-12) {
        const from = y0 + j * py - R;
        const p = (from - ay) / dy;
        const q = (from + py + 2 * R - ay) / dy;
        s0 = Math.max(0, Math.min(p, q));
        s1 = Math.min(1, Math.max(p, q));
        if (s0 > s1) continue;
      }
      const xa = ax + dx * s0;
      const xb = ax + dx * s1;
      const i1 = this.col(Math.max(xa, xb) + R);
      const cy = y0 + (j + 0.5) * py - ay;
      for (let i = this.col(Math.min(xa, xb) - R); i <= i1; i++) {
        const pack = j * nx + i;
        const lim = limitOf(t, top[pack]! - low, spare);
        const lim2 = h2 ? limitOf(t2!, h2.top[pack]! - low2, spare) : -1;
        if (lim < 0 && lim2 < 0) continue;
        // 묶음의 가운데에서도 그만큼 멀면 그 안의 어느 점도 닿지 않는다
        const cx = x0 + (i + 0.5) * px - ax;
        const s = Math.max(0, Math.min(1, (cx * dx + cy * dy) * inv));
        const away = Math.sqrt((cx - s * dx) * (cx - s * dx) + (cy - s * dy) * (cy - s * dy)) - half;
        if (away > 0 && away * away > lim && away * away > lim2) continue;
        let max = -Infinity;
        let max2 = -Infinity;
        for (let k = start[pack]!, end = start[pack + 1]!; k < end; k++) {
          let v = z[k]!;
          let u = h2 ? h2.z[k]! : -Infinity;
          if (v > low || u > low2) {
            const wx = X[k]! - ax;
            const wy = Y[k]! - ay;
            const s = Math.max(0, Math.min(1, (wx * dx + wy * dy) * inv));
            const near = (wx - s * dx) * (wx - s * dx) + (wy - s * dy) * (wy - s * dy);
            if (v > low && near <= lim && near <= limitOf(t, v - low, spare)) {
              const w = Math.max(bottom, lowAt(t, ax, ay, a1, bx, by, b1, X[k]!, Y[k]!, v));
              if (w < v) v = z[k] = w;
            }
            if (u > low2 && near <= lim2 && near <= limitOf(t2!, u - low2, spare)) {
              const w = Math.max(bottom, lowAt(t2!, ax, ay, a2, bx, by, b2, X[k]!, Y[k]!, u));
              if (w < u) u = h2!.z[k] = w;
            }
          }
          if (v > max) max = v;
          if (u > max2) max2 = u;
        }
        top[pack] = max;
        if (h2) h2.top[pack] = max2;
      }
    }
  }

  /** 영역 ri를 e만큼 늘려(음수면 줄여) 바닥 높이로. outside면 밖을 */
  region(reg: SimRegions, ri: number, e: number, h: Heights): void {
    const s = this.spec;
    const out = reg.outside[ri] === 1;
    const at = Math.max(s.bottom, out ? s.bottom : reg.z[ri]!);
    const box = out ? [s.x0, s.y0, s.x0 + (s.nx - 1) * s.dx, s.y0 + (s.ny - 1) * s.dy] : ringBox(reg, ri);
    const my = (box[1]! + box[3]!) / 2;
    this.each(box[0]!, my, box[2]!, my, (box[3]! - box[1]!) / 2 + Math.abs(e), (pack) => {
      if (h.top[pack]! <= at) return;
      this.lower(h, pack, at, (x, y) => {
        const [inside, d] = ringAt(reg, ri, x, y);
        return (inside !== out ? d : -d) >= -e ? at : Infinity;
      });
    });
  }
}

/** 영역 ri의 상자 [x0, y0, x1, y1] */
function ringBox(reg: SimRegions, ri: number): number[] {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let p = reg.pointStart[reg.ringStart[ri]!]!; p < reg.pointStart[reg.ringStart[ri + 1]!]!; p++)
    for (const a of [0, 1]) {
      b[a] = Math.min(b[a]!, reg.xy[p * 2 + a]!);
      b[a + 2] = Math.max(b[a + 2]!, reg.xy[p * 2 + a]!);
    }
  return b;
}

/** 엔진이 부르는 격자의 자리 — 높이를 담지 않고 선분과 영역을 받기만 하는 것도 같은 꼴이다 */
export interface Cutter {
  spec: GridSpec;
  rapidTol: number;
  paintRapid: boolean;
  stampSegment(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: PreparedTool, rapid?: boolean): StampResult;
  stampRegion(reg: SimRegions, ri: number): StampResult;
  /** 603차: 이동이 끝났다 — 모아 둔 선분을 마저 찍는다(runner가 부른다) */
  end?(): void;
}
const NONE: StampResult = { visited: 0, changed: 0, rapidDepth: 0 };
type Segment = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: BandTool) => void;
type Region = (reg: SimRegions, ri: number) => void;
export const cutter = (spec: GridSpec, seg: Segment, reg: Region): Cutter => ({
  spec,
  rapidTol: 0,
  paintRapid: true,
  stampSegment: (ax, ay, az, bx, by, bz, t) => (seg(ax, ay, az, bx, by, bz, t as BandTool), NONE),
  stampRegion: (r, ri) => (reg(r, ri), NONE),
});

/** 한 번에 모으는 선분 */
const BUNCH = 4096;
/**
 * 603차: 선분을 모았다가 성긴 것부터(64개에 하나, 16개에 하나, 4개에 하나, 나머지) 찍는다. 높이는 가장 낮은 것만 남으므로 차례를 바꾸어도 남는 높이가 같고, 성긴 것이 먼저 거의 다 낮춰 두면 나머지는 거리만 보고 끝난다 —
 * 잘게 나뉜 길을 차례대로 찍으면 다가오는 날이 점 하나를 수십 번씩 조금씩 낮춘다
 */
class Bunch {
  private readonly at = new Float64Array(BUNCH * 6);
  private readonly tools: BandTool[] = [];
  constructor(private readonly run: Segment) {}
  readonly add: Segment = (ax, ay, az, bx, by, bz, t) => {
    const o = this.tools.push(t) * 6 - 6;
    this.at[o] = ax;
    this.at[o + 1] = ay;
    this.at[o + 2] = az;
    this.at[o + 3] = bx;
    this.at[o + 4] = by;
    this.at[o + 5] = bz;
    if (this.tools.length === BUNCH) this.flush();
  };
  flush(): void {
    const { at, tools, run } = this;
    for (let step = 64; step >= 1; step /= 4)
      for (let k = 0; k < tools.length; k += step) {
        if (step < 64 && k % (step * 4) === 0) continue;
        const o = k * 6;
        run(at[o]!, at[o + 1]!, at[o + 2]!, at[o + 3]!, at[o + 4]!, at[o + 5]!, tools[k]!);
      }
    tools.length = 0;
  }
}
/** 선분을 모아 찍는 cutter(찍은 높이만 남기고 차례는 보지 않는 셈에) */
export function sinker(spec: GridSpec, seg: Segment, reg: Region): Cutter {
  const bunch = new Bunch(seg);
  return { ...cutter(spec, bunch.add, reg), end: () => bunch.flush() };
}

/** 601차: 이동 HULL개씩 묶은 네모(깎는 쪽에서 본 x0 · y0 · x1 · y1)와 그 가운데 가장 굵은 날의 반지름 */
function hullsOf(m: SimMoves, radius: (tool: number) => number): Float64Array {
  const out = new Float64Array(Math.ceil(m.count / HULL) * 5);
  for (let o = 0; o < out.length; o += 5) out.set([Infinity, Infinity, -Infinity, -Infinity, 0], o);
  const { back, points: p } = m;
  /** 길이를 몇 배로 옮기나 */
  const f = back ? Math.hypot(back[0]!, back[1]!, back[2]!) : 1;
  const q = [0, 0, 0];
  for (let i = 0; i < m.count; i++) {
    if (m.flags[i]! & FLAG_MACHINE_EST) continue;
    const o = Math.floor(i / HULL) * 5;
    const put = (x: number, y: number, z: number, r: number): void => {
      q[0] = x;
      q[1] = y;
      if (back) toFacePoint(back, x, y, z, q);
      if (q[0]! - r < out[o]!) out[o] = q[0]! - r;
      if (q[1]! - r < out[o + 1]!) out[o + 1] = q[1]! - r;
      if (q[0]! + r > out[o + 2]!) out[o + 2] = q[0]! + r;
      if (q[1]! + r > out[o + 3]!) out[o + 3] = q[1]! + r;
    };
    if (m.kind[i] === SIM_MOVE_REGION) {
      put(0, 0, 0, Infinity);
      continue;
    }
    const r = radius(m.tool[i]!);
    if (r > out[o + 4]!) out[o + 4] = r;
    const k = i * 3;
    put(p[k]!, p[k + 1]!, p[k + 2]!, 0);
    put(p[k + 3]!, p[k + 4]!, p[k + 5]!, 0);
    const a = m.arc[i]!;
    if (m.kind[i] !== MOVE_ARC || a < 0) continue;
    // 원호는 두 끝을 품은 공에 담는다(나선이면 큰 쪽 반지름)
    const [x, y, z] = [m.arcCenter[a * 3]!, m.arcCenter[a * 3 + 1]!, m.arcCenter[a * 3 + 2]!];
    put(x, y, z, f * Math.max(Math.hypot(p[k]! - x, p[k + 1]! - y, p[k + 2]! - z), Math.hypot(p[k + 3]! - x, p[k + 4]! - y, p[k + 5]! - z)));
  }
  return out;
}

/** 쪽마다의 날의 띠와, 이동을 끝까지 돌리며 진행(0~1)을 이어 세는 것 */
export interface Runner {
  /** 이동을 cut에 맡긴다(share = 온 셈에서 이 걸음의 몫) */
  run(side: number, cut: Cutter, share: number): Generator<number, SimEngine>;
  /** 597차: 여러 쪽을 차례로 한 cut에(몫은 고르게) */
  all(list: readonly number[], cut: Cutter, share: number): Generator<number, SimEngine[]>;
  /**
   * 601차: 점들의 높이만 보는 cut에 — all과 같되 점에서 날의 반지름의 reach배 안을 지날 수 있는 이동의 묶음만 맡긴다. 건너뛴 이동은 어느 점에도 닿지 않으므로 답이 같다.
   * 옆 물림이 있으면 위 물림의 이동을 점 몇 개 때문에 여남은 번 훑었다(sides.ts exact)
   */
  near(list: readonly number[], cut: Cutter, pts: Points, share: number, reach?: number): Generator<number>;
  /** 597차: 지금 돌리는 쪽과 이동 */
  where(): [number, number];
  /** 진행을 주는 다른 셈 */
  step<T>(g: Generator<number, T>, share: number): Generator<number, T>;
  /** 아무것도 깎지 않는 날 */
  none: BandTool;
}

export function runner(sides: readonly ShapeSide[], tol: number, e: number): Runner {
  const ids = new Map<string, number>();
  const tools = sides.map(({ tools: list }) => {
    const by = new Map<number, BandTool>();
    for (const t of list) {
      if (!ids.has(t.key)) ids.set(t.key, ids.size);
      by.set(t.number, bandTool(t.tool, ids.get(t.key)!, e));
    }
    return by;
  });
  const none = bandTool({ code: 0, r: 1e-9, rc: 0, flat: 1e-9, slope: 0 }, -1, 0);
  // 전체에서 이 걸음이 차지하는 몫
  let from = 0;
  let now: [number, SimEngine];
  const engine = (side: number, cut: Cutter): SimEngine => {
    const { moves, scale } = sides[side]!;
    // 원호는 허용치보다 훨씬 잘게 나눈다 — 나눈 몫이 허용치를 먹지 않게
    const eng = new SimEngine(moves, cut as unknown as HeightGrid, (n) => tools[side]!.get(n) ?? none, { chordTol: tol / 16 / scale, rapidTol: tol, maxCheckpoints: 1, checkpointWork: Infinity });
    now = [side, eng];
    return eng;
  };
  const hulls: Float64Array[] = [];
  function* near(list: readonly number[], cut: Cutter, pts: Points, share: number, reach = 1): Generator<number> {
    for (const k of list) {
      const { count } = sides[k]!.moves;
      const h = (hulls[k] ??= hullsOf(sides[k]!.moves, (n) => tools[k]!.get(n)?.big.r ?? 0));
      const eng = engine(k, cut);
      const part = share / list.length;
      const hit = (c: number): boolean => {
        const r = h[c * 5 + 4]! * reach + tol;
        return pts.within(h[c * 5]! - r, h[c * 5 + 1]! - r, h[c * 5 + 2]! + r, h[c * 5 + 3]! + r);
      };
      for (let c = 0; c * HULL < count; c++) {
        if (!hit(c)) continue;
        eng.done = c * HULL;
        while ((c + 1) * HULL < count && hit(c + 1)) c++;
        const end = { move: Math.min(count, (c + 1) * HULL), frac: 0 };
        while (!eng.advance(end, SLICE)) yield from + (part * eng.done) / count;
      }
      cut.end?.();
      from += part;
      yield from;
    }
  }
  function* run(side: number, cut: Cutter, share: number): Generator<number, SimEngine> {
    const { moves } = sides[side]!;
    const eng = engine(side, cut);
    const end = { move: moves.count, frac: 0 };
    while (!eng.advance(end, SLICE)) yield from + (share * eng.done) / Math.max(1, moves.count);
    cut.end?.();
    from += share;
    yield from;
    return eng;
  }
  function* all(list: readonly number[], cut: Cutter, share: number): Generator<number, SimEngine[]> {
    const out: SimEngine[] = [];
    for (const k of list) out.push(yield* run(k, cut, share / list.length));
    return out;
  }
  function* step<T>(g: Generator<number, T>, share: number): Generator<number, T> {
    let r = g.next();
    for (; !r.done; r = g.next()) yield from + share * r.value;
    from += share;
    yield from;
    return r.value;
  }
  return { run, all, near, step, none, where: () => [now[0], now[1].done] };
}

/** 소재에 닿는 토막과 영역만 넘긴다 */
function scan(spec: GridSpec, tol: number, onSeg: Segment, onReg: Region): Cutter {
  const [w, d] = [(spec.nx - 1) * spec.dx, (spec.ny - 1) * spec.dy];
  /** 소재에 닿는가(넉넉히) */
  const hits = (x0: number, y0: number, x1: number, y1: number, z: number, r: number): boolean =>
    z < spec.top && Math.max(x0, x1) + r >= spec.x0 && Math.min(x0, x1) - r <= spec.x0 + w && Math.max(y0, y1) + r >= spec.y0 && Math.min(y0, y1) - r <= spec.y0 + d;
  return cutter(
    spec,
    (ax, ay, az, bx, by, bz, t) => {
      if (!Number.isFinite(ax + ay + az + bx + by + bz) || !hits(ax, ay, bx, by, Math.min(az, bz), t.r + tol)) return;
      // 소재 윗면 위의 토막은 보지 않는다(급속의 높이만 다른 내려가기가 다른 선분이 되지 않게)
      const top = spec.top;
      if (az > top || bz > top) {
        const f = (top - Math.min(az, bz)) / Math.abs(bz - az);
        if (az > bz) [ax, ay, az] = [bx + (ax - bx) * f, by + (ay - by) * f, top];
        else [bx, by, bz] = [ax + (bx - ax) * f, ay + (by - ay) * f, top];
      }
      onSeg(ax, ay, az, bx, by, bz, t);
    },
    (reg, ri) => {
      if (reg.z[ri]! < spec.top || reg.outside[ri]) onReg(reg, ri);
    },
  );
}

/** 길을 따라 살핌 점을 놓을 자리마다 put을 부른다(gap = 간격, 칸보다 벌리면 모서리도 그만큼 걸러서) */
export function walk(spec: GridSpec, tol: number, e: number, gap: number, put: (x: number, y: number) => void): Cutter {
  const cell = Math.max(spec.dx, spec.dy);
  /** 앞 선분의 끝과 방향, 앞 점을 놓은 뒤 간 길이 */
  let [ex, ey, ez, ux, uy, left] = [NaN, NaN, NaN, 0, 0, 0];
  let last: BandTool | null = null;
  const every = Math.max(1, Math.round(gap / cell));
  // 칸보다 촘촘히 놓을 때는 둘레의 점도 그만큼 늘린다
  const close = Math.max(1, Math.round(cell / gap));
  let turns = 0;
  const ring = (x: number, y: number, at: number[], a0: number, n: number): void => {
    for (const s of at) if (s > 0) for (let k = 0; k < n; k++) put(x + s * Math.cos(a0 + (k * 2 * Math.PI) / n), y + s * Math.sin(a0 + (k * 2 * Math.PI) / n));
  };
  return scan(
    spec,
    tol,
    (ax, ay, az, bx, by, bz, t) => {
      const L = Math.hypot(bx - ax, by - ay);
      const go = t === last && Math.hypot(ax - ex, ay - ey) <= tol / 100;
      const turn = !go || Math.abs(az - ez) > tol;
      // 이어지지 않으면 앞 길이 끝난 자리의 둘레
      if (!go && last) ring(ex, ey, rims(last, spec.top - ez, e), 0, every > 1 ? 6 : 16 * close);
      [ex, ey, ez] = [bx, by, bz];
      last = t;
      if (L <= tol / 100) {
        put(ax, ay);
        const at = rims(t, spec.top - Math.min(az, bz), e);
        ring(ax, ay, [t.r / 2], 0, 6);
        ring(ax, ay, at, 0, Math.max(every > 1 ? 6 : 16 * close, Math.min(256, Math.ceil((2 * Math.PI * t.r) / gap))));
        [ux, uy, left] = [0, 0, 0];
        return;
      }
      const [vx, vy] = [(bx - ax) / L, (by - ay) / L];
      const corner = turn || vx * ux + vy * uy < 0.94;
      [ux, uy] = [vx, vy];
      if (corner && turns++ % every === 0) {
        put(ax, ay);
        ring(ax, ay, rims(t, spec.top - az, e), Math.atan2(vy, vx), 16 * close);
      }
      // 간격보다 짧은 토막이 이어지면 간 길이를 모아서, 꺾이면 그 이동의 가운데부터(짧은 이동 하나만 다를 수 있다)
      let s = corner && every === 1 ? Math.min(gap, L) / 2 : gap - left;
      for (; s <= L; s += gap) {
        const [x, y] = [ax + vx * s, ay + vy * s];
        put(x, y);
        for (const o of rims(t, spec.top - az - ((bz - az) * s) / L, e))
          for (const k of [-o, o])
            if (o > 0) put(x - vy * k, y + vx * k);
      }
      left = L - (s - gap);
    },
    (reg, ri) => {
      for (let r = reg.ringStart[ri]!; r < reg.ringStart[ri + 1]!; r++) {
        const [p0, p1] = [reg.pointStart[r]!, reg.pointStart[r + 1]!];
        for (let p = p0; p < p1; p++) {
          const n = p + 1 < p1 ? p + 1 : p0;
          const [ax, ay] = [reg.xy[p * 2]!, reg.xy[p * 2 + 1]!];
          const [vx, vy] = [reg.xy[n * 2]! - ax, reg.xy[n * 2 + 1]! - ay];
          const L = Math.hypot(vx, vy);
          if (!L) continue;
          const m = Math.max(1, Math.ceil(L / gap));
          for (let k = 0; k < m; k++) for (const o of [-RIM * e, RIM * e]) put(ax + (vx * (k + 0.5)) / m - (vy / L) * o, ay + (vy * (k + 0.5)) / m + (vx / L) * o);
        }
      }
    },
  );
}

/** 목표 모양의 살핌 점을 한 변 g인 칸마다 하나씩 */
export const goalAt = (goal: Goal, spec: GridSpec, g: number, e: number, put: (x: number, y: number, wall: boolean) => void, sorted = true): Generator<number> => goalPoints(goal, spec, g, RIM * e, put, sorted);

/** 놓은 살핌 점. 층마다 같은 길을 도는 프로그램은 같은 자리가 되풀이되므로 겹치는 것은 놓지 않는다 */
export class Spread {
  xy = new Float64Array(1 << 12);
  n = 0;
  private readonly placed = new KeySet();
  constructor(private readonly e: number) {}
  /** 놓았으면 참 */
  put(x: number, y: number): boolean {
    const q = this.e / 8;
    open();
    mix(Math.round(x / q) | 0);
    mix(Math.round(y / q) | 0);
    shut();
    if (!this.placed.add(h[0]!, h[1]!)) return false;
    if (this.n * 2 === this.xy.length) {
      const wide = new Float64Array(this.xy.length * 2);
      wide.set(this.xy);
      this.xy = wide;
    }
    this.xy[this.n * 2] = x;
    this.xy[this.n++ * 2 + 1] = y;
    return true;
  }
}

/** 한쪽을 깎는다: 줄인 날로 위 띠(up), 늘린 날로 아래 띠(low)를 마디와 살핌 점에 함께. told = 이동마다 소재가 깎였는지를 바로 알려야 한다(ShapeInput.who) */
export function bandCutter(tol: number, e: number, up: HeightGrid, low: HeightGrid, pts: Points, zu: Heights, zl: Heights, told = false): Cutter {
  const { spec } = up;
  low.rapidTol = tol;
  const thin: PreparedTool = { code: 0, r: e, rc: 0, flat: e, slope: 0 };
  const bunch = new Bunch((ax, ay, az, bx, by, bz, t) => {
    up.stampSegment(ax, ay, az + t.lift, bx, by, bz + t.lift, t.small);
    pts.bands(ax, ay, az, bx, by, bz, t.lift, t.big, zl, t.small, zu);
    if (!told) low.stampSegment(ax, ay, az - t.lift, bx, by, bz - t.lift, t.big);
  });
  return {
    ...cutter(spec, () => {}, () => {}),
    end: () => bunch.flush(),
    stampSegment: (ax, ay, az, bx, by, bz, tool, rapid) => {
      const t = tool as BandTool;
      // 윗면보다 위를 지나는 것은 아무것도 깎지 않는다(수가 아닌 것은 격자가 거른다)
      if (Math.min(az, bz) - t.lift >= spec.top) return NONE;
      // 급속이 깎은 깊이는 그때까지 깎인 높이에서 잰다
      if (rapid) bunch.flush();
      const r = told || rapid ? low.stampSegment(ax, ay, az - t.lift, bx, by, bz - t.lift, t.big, rapid) : NONE;
      bunch.add(ax, ay, az, bx, by, bz, t);
      return r;
    },
    stampRegion: (reg, ri) => {
      bunch.flush();
      up.stampRegion(reg, ri, e);
      const r = low.stampRegion(reg, ri);
      const at = reg.outside[ri] ? spec.bottom : reg.z[ri]!;
      for (let k = reg.ringStart[ri]!; k < reg.ringStart[ri + 1]!; k++) {
        const [p0, p1] = [reg.pointStart[k]!, reg.pointStart[k + 1]!];
        for (let p = p0; p < p1; p++) {
          const n = p + 1 < p1 ? p + 1 : p0;
          low.stampSegment(reg.xy[p * 2]!, reg.xy[p * 2 + 1]!, at, reg.xy[n * 2]!, reg.xy[n * 2 + 1]!, at, thin);
        }
      }
      pts.region(reg, ri, -e, zu);
      pts.region(reg, ri, e, zl);
      return r;
    },
  };
}

/** 604차: 한쪽에서 본 물림들을 끝까지 깎은 것: 마디의 위 띠(up)와 아래 띠, 살핌 점의 두 띠 */
interface ViewCut extends Pick<Cut, 'low' | 'zu' | 'zl' | 'rapid' | 'idle'> {
  up: HeightGrid;
}
/** 한쪽: 그쪽에서 깎는 물림들(list = Runner의 번호)과 격자 */
export type ViewOf = Pick<Cut, 'slot' | 'sides' | 'spec' | 'tol' | 'e' | 'who' | 'want'> & { list: readonly number[] };
/**
 * 604차: 한쪽을 끝까지 깎는다. 간직한 것(old — keep.ts)이 있으면 마디는 그대로 쓰고, 점은 같은 자리에 있던 것이면 그 높이를 쓰고 새 자리의 것만 가까운 이동으로 깎는다.
 * 점의 높이는 그 점을 지나간 날들만으로 정해지므로(어느 점과 함께 재는지와 상관없다) 답은 비트까지 같다
 */
export function* cutView(turns: Runner, v: ViewOf, pts: Points, share: number, keep?: Keep, old?: Cut): Generator<number, ViewCut> {
  const { top, bottom } = v.spec;
  if (!old && keep?.sunk(v)) {
    // 한쪽만 견주며 목표 모양을 내리는 중이다(바닥이 따라 내려간다). 조금 더 깊이 깎아 두면 다음에 더 내려도 다시 깎지 않는다
    const deep = { ...v.spec, bottom: bottom - (top - bottom) / 4 };
    yield* cutting(turns, { ...v, spec: deep }, pts.seen(deep), share, keep);
    old = keep.find(v);
  }
  return yield* cutting(turns, v, pts, share, keep, old);
}
function* cutting(turns: Runner, v: ViewOf, pts: Points, share: number, keep?: Keep, old?: Cut): Generator<number, ViewCut> {
  const { list, spec, tol, e, who } = v;
  const up = new HeightGrid(spec);
  const { x, y, count } = pts;
  let out: ViewCut;
  if (old) {
    up.h.set(old.up);
    const [zu, zl] = [new Float32Array(count), new Float32Array(count)];
    const at = finder(old.x, old.y);
    const left: number[] = [];
    for (let i = 0; i < count; i++) {
      const k = at(x[i]!, y[i]!);
      if (k < 0) left.push(i);
      else [zu[i], zl[i]] = [old.zu[k]!, old.zl[k]!];
    }
    if (left.length) {
      const few = new Points(spec, Float64Array.from({ length: left.length * 2 }, (_, k) => (k % 2 ? y : x)[left[k >> 1]!]!), left.length);
      const [fu, fl] = [few.fresh(), few.fresh()];
      yield* turns.near(list, sinker(spec, (ax, ay, az, bx, by, bz, t) => few.bands(ax, ay, az, bx, by, bz, t.lift, t.big, fl, t.small, fu), (reg, ri) => (few.region(reg, ri, -e, fu), few.region(reg, ri, e, fl))), few, share);
      few.order.forEach((k, i) => ([zu[left[k]!], zl[left[k]!]] = [fu.z[i]!, fl.z[i]!]));
    }
    out = { up, low: old.low, zu, zl, rapid: old.rapid, ...(who ? { idle: old.idle! } : {}) };
  } else {
    const low = new HeightGrid(spec);
    const [zu, zl] = [pts.fresh(), pts.fresh()];
    const cut = bandCutter(tol, e, up, low, pts, zu, zl, !!who);
    const idle = who && [...who, 0].map(() => true);
    if (who) {
      let part = 0;
      const { stampSegment } = cut;
      cut.stampSegment = (...p) => {
        const r = stampSegment(...p);
        if (r.changed) {
          const [, move] = turns.where();
          while (part < who.length && move >= who[part]!) part++;
          idle![part] = false;
        }
        return r;
      };
    }
    const rapid = (yield* turns.all(list, cut, share)).map(rapidOf);
    out = { up, low: low.h, zu: zu.z, zl: zl.z, rapid, ...(idle ? { idle } : {}) };
  }
  // 깎은 그림에 뚫린 곳을 적으며 위 띠를 고치므로 따로 둔다
  const told = old?.idle ? { who: old.who!, idle: old.idle } : who ? { who, idle: out.idle! } : {};
  keep?.put({ slot: v.slot, sides: v.sides, spec, tol, e, want: v.want, ...told, low: out.low, zu: out.zu, zl: out.zl, rapid: out.rapid, up: old?.up ?? up.h.slice(), x, y });
  return out;
}

/** 높이 v까지 hi는 올리고 lo는 내린다 */
function widen(v: Float32Array, hi: Float32Array, lo: Float32Array): void {
  for (let i = 0; i < v.length; i++) {
    const z = v[i]!;
    if (z > hi[i]!) hi[i] = z;
    if (z < lo[i]!) lo[i] = z;
  }
}

/** 그쪽에서 본 목표 모양과 격자(아래에서 본 것은 z의 부호를 뒤집은 것) */
export interface View {
  goal: Goal;
  spec: GridSpec;
}
/** 자리마다의 띠: 쪽마다 위 띠와 아래 띠 */
export type Bands = readonly Float32Array[];

/** 한 번에 둘레를 재는 자리의 수 */
const FEW = 200_000;
/** 603차: ask의 처음 m곳(xy = 그 자리)에서 둘레까지 재어 of의 쪽마다 띠(g)를 넓힌다 */
export function* widenAt(views: readonly View[], of: readonly (0 | 1)[], ring: readonly (readonly [number, number])[], ask: Uint32Array, m: number, xy: (k: number) => [number, number], g: Bands): Generator<number> {
  for (let from = 0; from < m; from += FEW) {
    const n = Math.min(FEW, m - from);
    const q = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) q.set(xy(ask[from + i]!), i * 2);
    const { goal, spec } = views[of[0]!]!;
    const few = new Points(spec, q, n);
    const all = of.flatMap((s) => [g[s * 2]!, g[s * 2 + 1]!]);
    const some = all.map((v) => {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = v[ask[from + few.order[i]!]!]!;
      return out;
    });
    for (const f of pointRing(goal, few, ring.slice(1), some[0]!, some[1]!, some.length > 2 ? [some[2]!, some[3]!] : null)) yield (from + f * n) / m;
    all.forEach((v, k) => {
      const w = some[k]!;
      for (let i = 0; i < n; i++) v[ask[from + few.order[i]!]!] = w[i]!;
    });
  }
}
/** 마디의 자리 */
export const nodeAt = ({ x0, y0, nx, dx, dy }: GridSpec) => (k: number): [number, number] => [x0 + (k % nx) * dx, y0 + Math.floor(k / nx) * dy];
/** 0이 아닌 것의 번호들 */
export function listed(v: Uint8Array | Int32Array): Uint32Array {
  let n = 0;
  for (let k = 0; k < v.length; k++) if (v[k]) n++;
  const out = new Uint32Array(n);
  for (let k = 0, m = 0; m < n; k++) if (v[k]) out[m++] = k;
  return out;
}

/** 이 앱이 저장한 STL(꼭짓점이 마디에 놓인 것)의 높이를 마디와 살핌 점에 */
function* ownHeights(goal: Goal, spec: GridSpec, h: Float32Array, pts: Points, z: Float32Array): Generator<number> {
  for (const f of nodeHeights(goal, spec, 0, 0, h)) yield f / 2;
  yield* nodeVertices(goal, spec, h);
  for (const f of pointHeights(goal, pts, 0, 0, z)) yield (1 + f) / 2;
}
/**
 * 600차: 마디의 띠. 603차: 두 쪽을 함께 잰다. ring이 참인 쪽만 둘레까지. 둘레까지 재면 가운데와 다를 수 있는 마디(near)가 드물면 그 마디만 둘레를 재고, 기운 면이 많으면 온 격자를 자리마다 훑는다 — 답은 같다
 */
export function* nodeBands(views: readonly View[], at: readonly (readonly [number, number])[], ring: readonly boolean[], g: Bands, near: Near): Generator<number> {
  const [{ goal, spec }] = views as [View];
  for (const f of nodeHeights(goal, spec, 0, 0, g[0]!, g[2]!, near)) yield f / at.length;
  g[1]!.set(g[0]!);
  g[3]!.set(g[2]!);
  const of = ([0, 1] as const).filter((s) => ring[s]);
  if (!of.length) return;
  const ask = listed(near.at);
  if (ask.length * 6 < near.at.length) {
    yield* widenAt(views, of, at, ask, ask.length, nodeAt(spec), g);
    return;
  }
  const t = of.map(() => new Float32Array(near.at.length));
  const v = views[of[0]!]!;
  for (const [k, [ox, oy]] of at.entries()) {
    if (!k) continue;
    for (const f of nodeHeights(v.goal, v.spec, ox, oy, t[0]!, t[1] ?? null)) yield (k + f) / at.length;
    of.forEach((s, i) => widen(t[i]!, g[s * 2]!, g[s * 2 + 1]!));
  }
}

/** 자리마다 목표가 있나(ON) · 살이 남았나(LEFT) */
function stateOf(kind: Uint8Array, high: Float32Array, floor: number): Uint8Array {
  const out = new Uint8Array(kind.length);
  for (let k = 0; k < out.length; k++) out[k] = (high[k]! > floor ? ON : 0) | (kind[k] === 1 ? LEFT : 0);
  return out;
}
/** 603차: 자리마다 0 = 같다, 1 = 둘째가 더 깎음, 2 = 덜 깎음(h = 첫째 쪽의 위 띠 · 아래 띠, 둘째 쪽의 위 띠 · 아래 띠) */
function apart(h: Bands, tol: number): Uint8Array {
  const [up0, low0, up1, low1] = h as [Float32Array, Float32Array, Float32Array, Float32Array];
  const out = new Uint8Array(up0.length);
  for (let k = 0; k < out.length; k++) out[k] = up1[k]! < low0[k]! - tol ? 1 : up0[k]! < low1[k]! - tol ? 2 : 0;
  return out;
}

const rapidOf = (g: SimEngine): [number, number] => [g.events.length, g.events[0]?.move ?? -1];

export const emptyPlace = (more: boolean): ShapePlace => ({ more, volume: 0, area: 0, depth: 0, at: [0, 0, 0, 0], min: [Infinity, Infinity], max: [-Infinity, -Infinity], thin: true });

/** 603차: 마디의 비트를 그 마디를 낀 칸 넷에 */
export function markCells(cells: Uint8Array, node: Uint8Array, nx: number, ny: number): void {
  const cx = nx - 1;
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k++) {
      const v = node[k]!;
      if (!v) continue;
      const c = j * cx + i;
      if (j && i) cells[c - cx - 1]! |= v;
      if (j && i < cx) cells[c - cx]! |= v;
      if (j < ny - 1 && i) cells[c - 1]! |= v;
      if (j < ny - 1 && i < cx) cells[c]! |= v;
    }
}
/** 603차: 칸의 비트를 그 칸의 마디 넷에(마디마다 그것을 낀 칸들의 비트를 모은 것) */
export function nodesOf(cells: Uint8Array, nx: number, ny: number): Uint8Array {
  const out = new Uint8Array(nx * ny);
  for (let j = 0, c = 0; j < ny - 1; j++)
    for (let k = j * nx, end = k + nx - 1; k < end; k++, c++) {
      const v = cells[c]!;
      if (!v) continue;
      out[k]! |= v;
      out[k + 1]! |= v;
      out[k + nx]! |= v;
      out[k + nx + 1]! |= v;
    }
  return out;
}
export function highest(v: Float32Array): number {
  let m = -Infinity;
  for (let k = 0; k < v.length; k++) if (v[k]! > m) m = v[k]!;
  return m;
}
/** 칸 c에 고르게 흩은 점(R2 수열의 from째부터 to째 앞까지)을 xy에. 양수에서 1을 뺀 나머지는 버림을 뺀 것과 비트까지 같다 */
export function scatter(spec: GridSpec, c: number, from: number, to: number, xy: Float64Array): void {
  const cx = spec.nx - 1;
  const [i, j] = [c % cx, Math.floor(c / cx)];
  for (let s = from; s < to; s++) {
    const [u, v] = [0.5 + s * R2X, 0.5 + s * R2Y];
    xy[s * 2] = spec.x0 + (i + (u - Math.floor(u))) * spec.dx;
    xy[s * 2 + 1] = spec.y0 + (j + (v - Math.floor(v))) * spec.dy;
  }
}
/** 자리의 상자와 깊이를 (x, y)까지 넓힌다 */
export function reachTo(p: ShapePlace, x: number, y: number, depth: number): void {
  p.min[0] = Math.min(p.min[0], x);
  p.min[1] = Math.min(p.min[1], y);
  p.max[0] = Math.max(p.max[0], x);
  p.max[1] = Math.max(p.max[1], y);
  p.depth = Math.max(p.depth, depth);
}

/** 595차: 적을 자리를 고를 때의 거리 — 자리의 한가운데까지. 목표 모양의 삼각형 안에 놓은 점은 면을 어떻게 나눴는지에 달려 있어, 그만큼 깊은 다른 점이 없을 때만 */
export const farFrom = (p: ShapePlace, x: number, y: number, wall: number): number => Math.hypot(x - (p.min[0] + p.max[0]) / 2, y - (p.min[1] + p.max[1]) / 2) + (wall === FACE ? 1e12 : 0);

/** 595차: 적을 자리를 (x, y)로 바꿀까 — 한가운데에 더 가까우면. 같은 거리면 왼쪽, 그다음 아래(점이 어느 차례로 오든 같은 자리) */
export function closer(p: ShapePlace, was: number | undefined, far: number, x: number, y: number, tol: number): boolean {
  const near = (d: number): number => (Math.abs(d) < tol / 100 ? 0 : d);
  return was === undefined || (near(far - was) || near(x - p.at[0]) || near(y - p.at[1])) < 0;
}

/** 595차: 부피가 큰 것부터. 끝자리만 다르면 깊은 것, 그다음 아래 · 왼쪽부터 */
export function bySize(p: ShapePlace, r: ShapePlace): number {
  const off = (a: number, b: number): number => (Math.abs(a - b) <= 1e-6 * Math.max(Math.abs(a), Math.abs(b)) ? 0 : a - b);
  return off(r.volume, p.volume) || off(r.depth, p.depth) || off(p.at[1], r.at[1]) || off(p.at[0], r.at[0]);
}

/** 597차: 한쪽에서 본 자리들 — 그쪽에서 깎는 물림들, 자리마다 본디 날로 낸 높이 */
interface Skin {
  spec: GridSpec;
  list: readonly number[];
  z: ArrayLike<number>;
  has(p: ShapePlace): boolean;
}

/**
 * 597차: 자리마다 어느 물림의 몇째 이동이 그렇게 깎았는지(ShapePlace.by). 견주는 점은 자리마다 적은 점(at) 하나다.
 *
 * | 자리 | 적는 이동 |
 * |---|---|
 * | 파먹은 곳 | 지금 면을 처음 낸 이동 |
 * | 남은 살 | 가장 조금 고쳐 걷어 낼 수 있던 이동: 지금 면을 낸 것이면 남은 깊이, 옆을 지난 것(날 끝이 지금 면보다 낮다)이면 날에서 점까지의 거리. 같으면 나중 것 |
 * | | 날의 반지름보다 멀리 지난 것뿐이면 적지 않는다(아무도 깎으러 가지 않은 살) |
 *
 * 뚫을 곳에 남은 살은 두 쪽을 함께 본다. 어느 물림을 먼저 넣고 돌리든 답이 같게, 같은 값은 (물림, 이동)의 차례로 가린다
 */
export function* credit(r: Runner, places: readonly ShapePlace[], skins: readonly Skin[], tol: number, who = false): Generator<number> {
  const eps = tol / 50;
  const best = new Float64Array(places.length).fill(Infinity);
  for (const { spec, list, z, has } of skins) {
    const of = places.flatMap((p, k) => (has(p) ? [k] : []));
    if (!of.length) continue;
    // 자리는 몇 개뿐이라 성긴 묶음에 담는다
    const pts = new Points({ ...spec, nx: 33, ny: 33, dx: ((spec.nx - 1) * spec.dx) / 32, dy: ((spec.ny - 1) * spec.dy) / 32 }, Float64Array.from(of.flatMap((k) => places[k]!.at.slice(0, 2))), of.length);
    /** 파먹기 시작한 높이까지 */
    const bite = (k: number): number => z[k]! + (who && !places[k]!.more ? places[k]!.depth - tol : 0);
    const high = of.reduce((v, k) => Math.max(v, z[k]!, bite(k)), -Infinity) + eps;
    yield* r.near(list, cutter(spec, (ax, ay, az, bx, by, bz, t) => {
      const low = Math.min(az, bz);
      if (!(low < high)) return;
      const [dx, dy] = [bx - ax, by - ay];
      const l2 = Math.max(1e-30, dx * dx + dy * dy);
      pts.close(ax, ay, bx, by, 2 * t.r, (i) => {
        const k = of[pts.order[i]!]!;
        const p = places[k]!;
        const [x, y, top] = [pts.x[i]!, pts.y[i]!, z[k]!];
        const cut = top < spec.top - eps ? lowAt(t, ax, ay, az, bx, by, bz, x, y) : Infinity;
        const made = cut <= top + eps;
        // 날의 가장자리가 스친 점은 옆의 벽을 바르게 깎은 것일 수 있다
        if (who && !p.more && cut < bite(k) && Math.sqrt(segment2(ax, ay, dx, dy, l2, x, y)) < t.r - tol) p.since ??= r.where();
        let miss = made ? (p.more ? p.depth : 0) : Infinity;
        if (p.more && low < top - eps) {
          const d = Math.max(0, Math.sqrt(segment2(ax, ay, dx, dy, l2, x, y)) - t.r);
          if (d <= t.r) miss = Math.min(miss, d);
        }
        // close는 묶음째로 주므로 먼 이동도 온다(miss = 무한대)
        if (!(miss < Infinity && miss <= best[k]! + eps)) return;
        const by1 = r.where();
        const was = p.by;
        const later = !was || by1[0] > was[0] || (by1[0] === was[0] && by1[1] >= was[1]);
        if (miss < best[k]! - eps || later === p.more) p.by = by1;
        best[k] = Math.min(best[k]!, miss);
      });
    }, () => {}), pts, 0.02, 2);
  }
  if (who) for (const p of places) if (!p.more && p.by) p.since ??= p.by;
}

export interface ShapeOutput {
  result: ShapeResult;
  /** 첫째 쪽이 깎은 높이 지도 — 다른 칸의 마디에 MARK_MORE · MARK_LESS. 이동이 똑같으면 깎지 않아 없다 */
  grid: HeightGrid | null;
  /** 592차: 아래에서 깎은 높이 지도(Z의 부호를 뒤집은 것) */
  under?: HeightGrid;
  /** 602차: 옆에서 깎는 물림이 있으면 소재의 그물(carved.ts) */
  mesh?: Pick<ShapeMesh, 'tiles' | 'rest' | 'under'>;
  /** 600차: 옆의 자리가 있으면 그것을 칠한 목표 모양 */
  paint?: SidePaint;
}

/** 깎은 모양을 견준다(stl = 목표 모양). 쉴 때마다 진행(0~1)을 준다 */
export function* compareShapes(input: ShapeInput, stl?: Stl, store?: Keep): Generator<number, ShapeOutput> {
  const { spec, tol } = input;
  /** 604차: 간직한 것은 목표 모양과 견줄 때만 */
  const keep = input.goal ? store : undefined;
  const sides = keep?.own(input.sides) ?? input.sides;
  const goal: Goal | null = input.goal ? (keep?.goalOf(stl!, input.goal.m) ?? kept({ stl: stl!, m: input.goal.m })) : null;
  const own = !!input.goal?.own;
  const e = tol / 2 + (own ? Math.min(spec.dx, spec.dy) / 4 : 0);
  const turns = runner(sides, tol, e);
  const { run, all, step, none } = turns;
  /** 첫째 쪽의 프로그램들 */
  const mine = goal ? sides.map((_, k) => k) : [0];

  // ── 1. 훑기: 소재에 닿는 선분을 두 쪽의 모임에 담고, 한쪽에만 있는 것이 닿는 둘레를 적는다 ──
  const [w, d] = [(spec.nx - 1) * spec.dx, (spec.ny - 1) * spec.dy];
  const seen = [new KeySet(), new KeySet()] as const;
  const q = tol / 1000;
  const v7 = new Int32Array(7);
  const key: Segment = (ax, ay, az, bx, by, bz, t) => {
    const [a0, a1, a2, b0, b1, b2] = [Math.round(ax / q) | 0, Math.round(ay / q) | 0, Math.round(az / q) | 0, Math.round(bx / q) | 0, Math.round(by / q) | 0, Math.round(bz / q) | 0];
    // 방향은 보지 않는다
    const back = a0 !== b0 ? a0 > b0 : a1 !== b1 ? a1 > b1 : a2 > b2;
    if (back) [v7[0], v7[1], v7[2], v7[3], v7[4], v7[5]] = [b0, b1, b2, a0, a1, a2];
    else [v7[0], v7[1], v7[2], v7[3], v7[4], v7[5]] = [a0, a1, a2, b0, b1, b2];
    v7[6] = t.id;
    hash(v7);
  };
  const regionKey = (reg: SimRegions, ri: number): void => {
    const v = [reg.outside[ri]!, Math.round(reg.z[ri]! / q) | 0];
    for (let r = reg.ringStart[ri]!; r < reg.ringStart[ri + 1]!; r++) {
      v.push(-1);
      for (let k = reg.pointStart[r]! * 2; k < reg.pointStart[r + 1]! * 2; k++) v.push(Math.round(reg.xy[k]! / q) | 0);
    }
    hash(v);
  };
  const packs = [Math.ceil((spec.nx - 1) / PACK), Math.ceil((spec.ny - 1) / PACK)] as const;
  const near = new Uint8Array(packs[0] * packs[1]);
  const col = (x: number): number => Math.floor((x - spec.x0) / (spec.dx * PACK));
  const row = (y: number): number => Math.floor((y - spec.y0) / (spec.dy * PACK));
  let only = 0;
  const mark = (x0: number, y0: number, x1: number, y1: number, r: number): void => {
    only++;
    const [i0, i1] = [Math.max(0, col(Math.min(x0, x1) - r)), Math.min(packs[0] - 1, col(Math.max(x0, x1) + r))];
    for (let j = Math.max(0, row(Math.min(y0, y1) - r)); j <= Math.min(packs[1] - 1, row(Math.max(y0, y1) + r)); j++) near.fill(1, j * packs[0] + i0, j * packs[0] + i1 + 1);
  };
  const lone = (other: KeySet): Cutter =>
    scan(
      spec,
      tol,
      (ax, ay, az, bx, by, bz, t) => {
        key(ax, ay, az, bx, by, bz, t);
        if (!other.has(h[0]!, h[1]!)) mark(ax, ay, bx, by, t.r + 2 * tol);
      },
      (reg, ri) => {
        regionKey(reg, ri);
        const b = reg.outside[ri] ? [spec.x0, spec.y0, spec.x0 + w, spec.y0 + d] : ringBox(reg, ri);
        if (!other.has(h[0]!, h[1]!)) mark(b[0]!, b[1]!, b[2]!, b[3]!, 2 * tol);
      },
    );
  const add = (set: KeySet): Cutter => scan(spec, tol, (ax, ay, az, bx, by, bz, t) => (key(ax, ay, az, bx, by, bz, t), void set.add(h[0]!, h[1]!)), (reg, ri) => (regionKey(reg, ri), void set.add(h[0]!, h[1]!)));
  if (goal) {
    near.fill(1);
    only = 1;
  } else {
    yield* run(0, add(seen[0]), 0.02);
    yield* run(1, add(seen[1]), 0.02);
    yield* run(0, lone(seen[1]), 0.02);
    yield* run(1, lone(seen[0]), 0.02);
  }
  const nodes = spec.nx * spec.ny;
  // 다른 선분이 없다: 깎는 차례와 방향이 달라도 남는 높이는 같다(가장 낮은 것만 남는다)
  if (!only) return { grid: null, result: { places: [], more: 0, less: 0, identical: true, rapid: [[0, -1], [0, -1]], nodes, probes: 0, rest: 0 } };

  // ── 2. 살핌 점 ──
  const cell = Math.max(spec.dx, spec.dy);
  const near1 = (x: number, y: number): boolean => {
    if (!(x >= spec.x0 && y >= spec.y0 && x <= spec.x0 + w && y <= spec.y0 + d)) return false;
    return near[Math.min(packs[0] - 1, col(x)) + packs[0] * Math.min(packs[1] - 1, row(y))] === 1;
  };
  // 놓을 점을 먼저 세어, 여유가 있으면 칸의 1/4까지 촘촘히 놓고(칸보다 작은 조각도 걸리게) 마디 수보다 많으면 간격을 늘린다
  let want = 0;
  const count = (x: number, y: number): void => void (want += near1(x, y) ? 1 : 0);
  /** 604차: 첫째 쪽을 깎은 것이 있나 */
  const view = { slot: 4, sides, list: mine, spec, tol, e, ...(input.who ? { who: input.who } : {}) };
  const old = keep?.find(view);
  if (old) want = old.want;
  else if (!own) yield* all(mine, walk(spec, tol, e, cell, count), 0.02);
  const mineWant = want;
  if (!goal) yield* run(1, walk(spec, tol, e, cell, count), 0.02);
  else if (!own) yield* step(goalAt(goal, spec, cell, e, count, false), 0.02);
  const gap = cell * Math.max(1 / DENSE, want / roomOf(input, nodes));
  const spread = new Spread(e);
  const place = (x: number, y: number): boolean => near1(x, y) && spread.put(x, y);
  // 부품의 벽에 붙은 점(목표 모양의 점을 먼저 놓아 번호가 앞이다)
  const walls = new Grow(new Uint32Array(1 << 12));
  if (goal && !own)
    yield* step(goalAt(goal, spec, gap, e, (x, y, wall) => {
      if (place(x, y)) walls.push(wall ? WALL : FACE);
    }), 0.02);
  for (const list of own ? [] : goal ? [mine] : [[0], [1]]) {
    const to = walk(spec, tol, e, gap, place);
    yield* all(list, to, 0.02);
    // 맨 끝 길의 둘레까지: 이어지지 않는 선분 하나를 더 받게 한다
    to.stampSegment(spec.x0, spec.y0, spec.bottom - 1, spec.x0, spec.y0, spec.bottom - 1, none);
  }
  const n = spread.n;
  const pts = new Points(spec, spread.xy, n);
  const where = pts.told(walls);

  // ── 3. 두 쪽을 깎는다 ──
  const { who } = input;
  const a = yield* cutView(turns, { ...view, want: mineWant }, pts, 0.36, keep, old);
  const b = goal ? null : yield* cutView(turns, { ...view, list: [1], want: 0, who: undefined }, pts, 0.36);
  /** 견준 두 쪽의 높이(첫째 쪽 위 · 아래, 둘째 쪽 위 · 아래): 마디와 살핌 점 */
  const h4 = [a.up.h, a.low, b?.up.h ?? new Float32Array(nodes), b?.low ?? new Float32Array(nodes)] as const;
  const z = [a.zu, a.zl, b?.zu ?? pts.fresh().z, b?.zl ?? pts.fresh().z] as const;
  const [g0, g1, g2, g3] = h4;
  const [z0, z1, z2, z3] = z;
  const floor = Math.fround(spec.bottom);
  const ring = ringOf(e);
  if (goal && own) {
    yield* step(ownHeights(goal, spec, g2, pts, z2), 0.36);
    g3.set(g2);
    z3.set(z2);
  } else if (goal) {
    // 603차: 가운데에서만 재고, 둘레까지 재면 답이 달라질 수 있는 자리만 둘레를 — 위 띠는 오르기만 하고 아래 띠는 내리기만 하므로, 가운데로 재어 다르지 않고 목표가 있으면 둘레까지 재어도 그렇다
    const r = reachOf(ring);
    const [nodeNear, pointNear] = [nodes, n].map((m): Near => ({ r, at: new Uint8Array(m) })) as [Near, Near];
    yield* step(nodeHeights(goal, spec, 0, 0, g2, null, nodeNear), 0.12);
    yield* step(pointHeights(goal, pts, 0, 0, z2, null, pointNear), 0.06);
    g3.set(g2);
    z3.set(z2);
    for (const [near, h, xy] of [[nodeNear.at, h4, nodeAt(spec)], [pointNear.at, z, (k: number): [number, number] => [pts.x[k]!, pts.y[k]!]]] as const) {
      const odd = apart(h, tol);
      const goal1 = h[2]!;
      const ask = listed(near).filter((k) => odd[k] || !(goal1[k]! > floor));
      yield* step(widenAt([{ goal, spec }], [0], ring, ask, ask.length, xy, h.slice(2)), 0.09);
    }
  }

  // ── 4. 다른 마디 · 살핌 점 → 칸 → 이어진 자리 ──
  const [cx, cy] = [spec.nx - 1, spec.ny - 1];
  const cells = new Uint8Array(cx * cy);
  const [node, probe] = [apart(h4, tol), apart(z, tol)];
  const cellAt = (x: number, y: number): number => Math.max(0, Math.min(cx - 1, Math.floor((x - spec.x0) / spec.dx + 1e-6))) + cx * Math.max(0, Math.min(cy - 1, Math.floor((y - spec.y0) / spec.dy + 1e-6)));
  markCells(cells, node, spec.nx, spec.ny);
  for (let k = 0; k < n; k++) if (probe[k]) cells[cellAt(pts.x[k]!, pts.y[k]!)]! |= probe[k]!;
  let places: (ShapePlace & { edge?: boolean; held?: boolean })[] = [];
  // 살핌 점의 간격까지는 이어진 것으로 본다 — 벽을 따라 한 칸씩 걸린 띠가 한 자리가 되게
  const reach = 1 + Math.min(4, Math.ceil(gap / Math.min(spec.dx, spec.dy)));
  const label = [new Int32Array(cx * cy), new Int32Array(cx * cy)] as const;
  for (const v of [1, 2] as const) {
    const of = label[v - 1]!;
    flood(cells, v, cx, cy, reach, of, () => places.push(emptyPlace(v === 1)), (i, j) => {
      if (goal && !own && v === 1 && (!i || !j || i === cx - 1 || j === cy - 1)) places[places.length - 1]!.edge ??= true;
    });
  }
  /** 다른 칸들 */
  const hot = listed(cells);
  let marked = hot.length;
  /** 594차: 틀을 가른 뒤에는 한 칸에 두 자리가 있을 수 있다(goal = 목표의 높이, firm = 깊이를 잴 점) */
  let split: Split | null = null;
  const placeAt = (v: number, c: number, x: number, y: number, goal: number, firm: boolean): number => (split && v === 1 ? split.at(c, x, y, goal > floor, firm) : label[v === 1 ? 0 : 1]![c]!) - 1;
  /** 603차: 다른 마디(k)와 살핌 점(~k)을 한 번만 모으고, 그 자리의 번호도 틀을 가르기 앞뒤에 한 번씩만 찾는다 */
  const [odd1, odd2] = [listed(node), listed(probe)];
  const odd = new Int32Array(odd1.length + odd2.length);
  odd.set(odd1);
  odd2.forEach((k, m) => (odd[odd1.length + m] = ~k));
  const whose = new Int32Array(odd.length);
  const nameAll = (): void => {
    for (let m = 0; m < odd.length; m++) {
      const k = odd[m]!;
      if (k >= 0) {
        const [i, j] = [k % spec.nx, Math.floor(k / spec.nx)];
        whose[m] = placeAt(node[k]!, Math.min(i, cx - 1) + cx * Math.min(j, cy - 1), spec.x0 + i * spec.dx, spec.y0 + j * spec.dy, node[k] === 1 ? g2[k]! : g3[k]!, true);
      } else whose[m] = placeAt(probe[~k]!, cellAt(pts.x[~k]!, pts.y[~k]!), pts.x[~k]!, pts.y[~k]!, probe[~k] === 1 ? z2[~k]! : z3[~k]!, true);
    }
  };
  /**
   * 다른 마디와 살핌 점을 모두 그 자리와 함께. 확실한 만큼만: 더 깎은 쪽의 위와 덜 깎은 쪽의 아래(평평한 곳에서는 둘이 같다).
   * wall: 부품의 벽에 붙은 점(WALL) · 목표 모양의 삼각형 안에 놓은 점(FACE) · 그 밖(0)
   */
  const each = (seen: (p: (typeof places)[0], x: number, y: number, z0: number, z1: number, thin: boolean, wall: number) => void): void => {
    for (let m = 0; m < odd.length; m++) {
      const p = places[whose[m]!];
      if (!p) continue;
      const k = odd[m]!;
      if (k >= 0) seen(p, spec.x0 + (k % spec.nx) * spec.dx, spec.y0 + Math.floor(k / spec.nx) * spec.dy, node[k] === 1 ? g1[k]! : g0[k]!, node[k] === 1 ? g2[k]! : g3[k]!, false, 0);
      else seen(p, pts.x[~k]!, pts.y[~k]!, probe[~k] === 1 ? z1[~k]! : z0[~k]!, probe[~k] === 1 ? z2[~k]! : z3[~k]!, true, where[~k]!);
    }
  };
  nameAll();
  each((p, _x, _y, _z0, z1, _thin, wall) => {
    // 부품에 닿았거나 부품 위에 남은 것이면 떼어 낸 틀이 아니다
    if (wall === WALL || z1 > spec.bottom + tol) p.edge = false;
  });
  // 594차: 부품에 닿은 것 가운데 탭으로 붙은 틀을 가른다
  if (goal && !own && places.some((p) => p.edge === false)) {
    const top = Math.max(spec.bottom, yield* step(peakOf(goal, spec, ring), 0));
    split = yield* splitFrames({
      spec,
      node: stateOf(node, g2, floor),
      pts,
      point: stateOf(probe, z2, floor),
      wall: where,
      rim: RIM * e,
      label: label[0],
      touches: places.map((p) => p.more && p.edge === false),
      reach,
      paths: (see) => all(mine, cutter(spec, (ax, ay, az, bx, by, bz, t) => void (Math.min(az, bz) < top - tol && see(ax, ay, bx, by, t.r)), () => {}), 0.02),
    });
    if (split) for (const f of split.fresh) places.push({ ...emptyPlace(true), ...(f.frame ? { edge: true, held: f.held } : {}), ...(f.tab ? { tab: true } : {}) });
    for (const id of split?.tabs ?? []) places[id - 1]!.tab = true;
    if (split) nameAll();
  }
  each((p, x, y, z0, z1, thin) => {
    if (!thin) p.thin = false;
    reachTo(p, x, y, Math.abs(z0 - z1));
  });
  // 적을 자리: 가장 깊은 점 가운데 그 자리의 한가운데에 가까운 것(바닥이 평평한 구멍이면 구멍의 중심)
  const off = new Map<ShapePlace, number>();
  each((p, x, y, z0, z1, _thin, wall) => {
    if (Math.abs(z0 - z1) < p.depth - tol / 10) return;
    const far = farFrom(p, x, y, wall);
    if (!closer(p, off.get(p), far, x, y, tol)) return;
    off.set(p, far);
    p.at = [x, y, z0, z1];
  });

  // ── 5. 부피: 다른 칸에 고르게 흩은 점에서 본디 날로 다시 깎는다 ──
  if (marked) {
    /** 이 앱이 저장한 STL이면 다른 칸의 마디들과 그 칸(마디 사이의 높이는 모른다) */
    const spots: [number, number][] = [];
    if (own) {
      for (let j = 0, k = 0; j < spec.ny; j++)
        for (let i = 0; i < spec.nx; i++, k++) {
          let of = -1;
          for (let b = Math.max(0, j - 1); b <= Math.min(cy - 1, j); b++) for (let a = Math.max(0, i - 1); a <= Math.min(cx - 1, i); a++) if (cells[b * cx + a]) of = b * cx + a;
          if (of >= 0) spots.push([k, of]);
        }
      marked = spots.length;
    }
    const per = own ? 1 : Math.max(1, Math.min(1024, Math.floor(spotsOf(input) / marked)));
    const last = marked * per;
    const many = new Float64Array((last + places.length) * 2);
    // 자리마다 가장 큰 차이의 점도 — 줄이고 늘린 날의 몫이 빠진 높이로 적는다
    places.forEach((p, i) => many.set(p.at.slice(0, 2), (last + i) * 2));
    const at = new Uint32Array(marked);
    spots.forEach(([k, c], s) => {
      at[s] = c;
      many[s * 2] = spec.x0 + (k % spec.nx) * spec.dx;
      many[s * 2 + 1] = spec.y0 + Math.floor(k / spec.nx) * spec.dy;
    });
    if (!own)
      hot.forEach((c, k) => {
        at[k] = c;
        scatter(spec, c, k * per, (k + 1) * per, many);
      });
    const fine = new Points(spec, many, last + places.length);
    const cut = [fine.fresh(), fine.fresh()] as const;
    const deep = [cut[0].z, cut[1].z] as const;
    if (goal && !own) yield* step(pointHeights(goal, fine, 0, 0, deep[1]), 0.06);
    if (own) for (let i = 0; i < fine.count; i++) deep[1][i] = g2[Math.round((fine.x[i]! - spec.x0) / spec.dx) + spec.nx * Math.round((fine.y[i]! - spec.y0) / spec.dy)]!;
    for (const side of goal ? ([0] as const) : ([0, 1] as const))
      yield* turns.near(side ? [1] : mine, sinker(spec, (ax, ay, az, bx, by, bz, t) => fine.stamp(ax, ay, az, bx, by, bz, t, cut[side]), (reg, ri) => fine.region(reg, ri, 0, cut[side])), fine, 0.06);
    const area = (spec.dx * spec.dy) / per;
    const most = new Map(places.map((p) => [p, p.depth]));
    const skin = new Float64Array(places.length);
    for (let i = 0; i < fine.count; i++) {
      const k = fine.order[i]!;
      const v = deep[0][i]! - deep[1][i]!;
      if (k >= last) {
        const q = places[k - last]!;
        q.depth = Math.abs(v);
        skin[k - last] = deep[0][i]!;
        [q.at[2], q.at[3]] = [deep[0][i]!, deep[1][i]!];
        continue;
      }
      const c = at[Math.floor(k / per)]!;
      const p = places[placeAt(v > 0 ? 1 : 2, c, fine.x[i]!, fine.y[i]!, deep[1][i]!, false)];
      // 마디끼리 견줄 때 가장자리의 마디는 반 칸, 모서리의 마디는 반의반 칸을 맡는다
      const half = (u: number, max: number): number => (own && (u < 0.5 || u > max - 0.5) ? 0.5 : 1);
      if (!p || !v) continue;
      const a = area * half((fine.x[i]! - spec.x0) / spec.dx, cx) * half((fine.y[i]! - spec.y0) / spec.dy, cy);
      // 벽에 걸친 마디는 벽의 자리를 몰라 벽만큼 달라 보일 수 있다 — 그 자리에서 확실한 깊이까지만 센다
      const dz = own ? Math.min(Math.abs(v), most.get(p)!) : Math.abs(v);
      p.volume += dz * a;
      if (dz > tol / 2) p.area += a;
    }
    if ((mine.length > 1 || input.who) && input.skip !== 'names') yield* credit(turns, places, [{ spec, list: mine, z: skin, has: () => true }], tol, !!who);
  }
  const grid = a.up;
  // 틀은 칠하지도 세지도 않고 부피만 준다
  let [rest, held] = [0, 0];
  for (const p of places) if (p.edge) p.held ? (held += p.volume) : (rest += p.volume);
  for (const c of hot) if (cells[c]! & 1 && ((split && !split.paints(c)) || places[label[0][c]! - 1]?.edge)) cells[c]! &= ~1;
  places = places.filter((p, i) => !p.edge && !split?.gone.includes(i + 1));
  for (const p of places) delete p.edge;
  if (marked) {
    const seen = nodesOf(cells, spec.nx, spec.ny);
    for (const k of listed(seen)) grid.mark[k] = (node[k]! || seen[k]!) & 1 ? MARK_MORE : MARK_LESS;
  }
  places.sort(bySize);
  const sum = (more: boolean): number => places.reduce((s, p) => s + (p.more === more ? p.volume : 0), 0);
  return { grid, result: { places, more: sum(true), less: sum(false), identical: false, rapid: [...a.rapid, ...(b ? b.rapid : a.rapid.length > 1 ? [] : [[0, -1] as [number, number]])], nodes, probes: n, rest, ...(held ? { held } : {}), ...(a.idle ? { idle: a.idle } : {}) } };
}
