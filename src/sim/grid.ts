/**
 * 깎기 시뮬레이션의 높이 지도(z-buffer/dexel 한 겹): 소재 윗면 위 고른 격자의 마디마다 남은 소재의 높이.
 *
 * - 마디 (i, j)는 (x0 + i·dx, y0 + j·dy)에 있고 처음 높이는 소재 윗면(top), 가장 낮게는 소재 바닥(bottom — 뚫리면 바닥에 멈춘다).
 * - 공구가 선분 하나를 지나가면 마디마다 "그 선분 위 어느 자리의 공구 아랫면이 가장 낮은가"(쓸고 지나간 자리의 아래 껍질)를 구해
 *   지금 높이보다 낮으면 내린다. 3축(공구 방향 Z)만 — 공구 아래로 파인 곳(언더컷)은 한 겹 높이 지도로 나타낼 수 없다.
 * - 수평 이동은 선분까지 거리만으로(평 엔드밀은 거리도 필요 없이) 정확하다. 수직 이동은 가장 낮은 끝점으로 정확하다.
 *   기울어진 이동은 평 엔드밀(구간 끝점)·볼 엔드밀(공 중심이 지나간 캡슐과 수직선의 아래 교점)이 닫힌 꼴로 정확하고,
 *   불 노즈·드릴은 볼록 함수의 황금 분할 탐색(24번)이다.
 * - 8×8 마디 덩어리마다 가장 높은 마디를 두어, 공구 끝보다 낮은 덩어리는 통째로 건너뛴다(같은 자리를 여러 번 지나는 경로가 빨라진다).
 * - 바뀐 마디가 든 조각(TILE_CELLS칸 단위, 이웃 마디까지)을 표시해 그물을 바뀐 조각만 다시 만든다.
 */
import { profileAt, type PreparedTool } from './tool';

export interface GridSpec {
  /** 첫 마디 x·y */
  x0: number;
  y0: number;
  /** 마디 수(2 이상) */
  nx: number;
  ny: number;
  /** 마디 간격 */
  dx: number;
  dy: number;
  /** 소재 윗면·바닥 높이 */
  top: number;
  bottom: number;
  /** 645차: 여러 자리에 놓은 소재의 상자들. 있으면 그 밖은 처음부터 뚫린 곳(바닥 높이)이고, 저마다 제 윗면에서 시작해 제 바닥까지만 깎인다. 겹치면 높은 윗면과 낮은 바닥 */
  blocks?: readonly { min: readonly number[]; max: readonly number[] }[];
}

/** 조각 한 변의 칸 수(마디는 +1) */
export const TILE_CELLS = 64;

/** 마디 수 한도(메모리 — 높이 4 B + 표시 1 B, 그물 꼭짓점 28 B) */
export const MAX_GRID_NODES = 2_200_000;

/** 건너뛰기 덩어리 한 변의 마디 수 */
export const BLOCK = 8;

/**
 * 소재 상자와 긴 변 칸 수 → 격자. 칸은 정사각형에 가깝게(긴 변 기준), 마디 수가 한도를 넘으면 칸을 키운다.
 * 548차: 키울 때는 한도 안에서 바란 칸 수에 가장 가까운(가장 많은) 긴 변 칸 수로 — 긴 변 칸 수가 늘면 짧은 변 칸 수도 줄지 않아 마디 수가
 * 함께 늘므로 이분 탐색. 전에는 칸을 1.1배씩 키워, 2048칸을 고른 정사각 소재가 한도 220만 안의 가장 큰 1,482칸이 아니라 1,399칸(약 6% 거침)이었다
 */
export function gridFor(box: { min: readonly number[]; max: readonly number[] }, longCells: number, maxNodes = MAX_GRID_NODES): GridSpec {
  const w = Math.max(1e-6, box.max[0]! - box.min[0]!);
  const l = Math.max(1e-6, box.max[1]! - box.min[1]!);
  const long = Math.max(w, l);
  const n = Math.max(8, Math.round(longCells));
  const cells = (k: number): [number, number] => {
    const cell = long / k;
    return [Math.max(1, Math.round(w / cell)), Math.max(1, Math.round(l / cell))];
  };
  const fits = ([cx, cy]: [number, number]): boolean => (cx + 1) * (cy + 1) <= maxNodes;
  let c = cells(n);
  if (!fits(c)) {
    // 맞는 가장 큰 긴 변 칸 수 k(lo는 맞고 hi는 넘는다 — 칸 하나면 마디 넷)
    let lo = 1;
    let hi = n;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (fits(cells(mid))) lo = mid;
      else hi = mid;
    }
    c = cells(lo);
  }
  const [cx, cy] = c;
  return { x0: box.min[0]!, y0: box.min[1]!, nx: cx + 1, ny: cy + 1, dx: w / cx, dy: l / cy, top: box.max[2]!, bottom: box.min[2]! };
}

/**
 * 바닥이 평평한 영역들(판재의 홈·포켓처럼 파일이 모양을 정한 가공): 영역마다 닫힌 고리 여럿(짝홀 규칙 — 안쪽 고리는 구멍)과 바닥 높이.
 * 고리는 xy 점열(끝점을 되풀이하지 않아도 된다)
 */
export interface SimRegions {
  /** 영역마다 첫 고리 번호(길이 = 영역 수 + 1) */
  ringStart: Uint32Array;
  /** 고리마다 첫 점 번호(길이 = 고리 수 + 1) */
  pointStart: Uint32Array;
  /** 점 xy */
  xy: Float64Array;
  /** 영역 바닥 높이 */
  z: Float64Array;
  /** 1 = 판 외곽선: 고리들 밖(처음부터 소재가 없는 곳)을 소재 바닥까지 내리고 표시 2 */
  outside: Uint8Array;
}

/** 마디 표시: 급속이 깎음 */
export const MARK_RAPID = 1;
/** 마디 표시: 판 밖(처음부터 소재가 없는 곳) */
export const MARK_OUTSIDE = 2;
/**
 * 마디 표시 비트(348차 — softMarks 격자만, 위 둘과 함께 붙음): 비탈 날(볼·불 노즈·원뿔 끝·기울어진 이동)이 마지막으로 내린 마디.
 * 판재 벽 문턱이 드릴 끝 비탈로 낮아도 이 비트가 없는 칸(평 끝·영역 내리기)의 높이 차는 벽으로 본다(mesh.ts tileNormals)
 */
export const MARK_SOFT = 4;
/** 590차 마디 표시: 견준 쪽이 더 깎은 곳 · 덜 깎은 곳(shape.ts — 깎은 모양을 견준 그물에만) */
export const MARK_MORE = 8;
export const MARK_LESS = 16;
/** 592차: 위와 아래에서 깎아 뚫린 마디(높이와 상관없이 뚫린 것으로 그린다) */
export const MARK_HOLE = 32;

/** 한 번 내리기의 결과 */
export interface StampResult {
  /** 살펴본 마디 수(일의 양 — 저장점 간격에 쓴다) */
  visited: number;
  /** 높이가 바뀐 마디 수 */
  changed: number;
  /** 급속이면: 가장 깊게 깎은 깊이(깎지 않았으면 0) */
  rapidDepth: number;
}

/** 576차: 자루·홀더가 소재에 파고든 가장 깊은 곳(depth 0이면 닿지 않음): 깊이, 이동 안 자리, 그 마디의 xy와 소재 높이 */
export interface BodyTouch {
  depth: number;
  t: number;
  x: number;
  y: number;
  z: number;
}

/**
 * 605차: 선분 하나를 내리는 동안 바뀐 덩어리를 듣는 쪽(load.ts). 마디를 내리는 셈은 그대로라 높이가 비트까지 같고, 듣지 않을 때 드는 일이 없다.
 * before는 덩어리를 보기 전에(every · asks이거나 late인 덩어리만), after는 바뀐 덩어리마다 부르고 그 덩어리의 가장 높은 마디를 돌려준다(blockMax를 대신한다).
 * 평 끝의 수평 이동은 낮아진 높이의 합(low)과 마디 수를 바로 준다(flat — 가장자리 덩어리는 마디의 몫이 달라, 612차 mixed인 덩어리는 마디마다 남은 살이 달라 after로)
 */
export interface NodeTrace {
  every: boolean;
  /** 덩어리마다: 1 = flat으로 바뀐 뒤 아직 다시 보지 않음 */
  readonly late: Uint8Array;
  /** 612차: 다른 면에서도 깎인 소재로 잰다 — 덩어리마다 before를 부르고, before가 그 덩어리를 마디마다 볼지(mixed) 정한다 */
  readonly asks: boolean;
  readonly mixed: boolean;
  /** high = 덩어리의 가장 높은 마디 */
  before(bx: number, by: number, high: number): void;
  after(bx: number, by: number): number;
  flat(bx: number, by: number, low: number, nodes: number): void;
}

const GOLD = (Math.sqrt(5) - 1) / 2;

/** 공구 단면 높이(끝 위로, 0 ≤ d ≤ r) */
function prof(code: number, r: number, rc: number, flatR: number, slope: number, d: number): number {
  if (code === 0) return 0;
  if (code === 1) {
    const q = r * r - d * d;
    return r - (q > 0 ? Math.sqrt(q) : 0);
  }
  if (code === 2) {
    if (d <= flatR) return 0;
    const e = d - flatR;
    const q = rc * rc - e * e;
    return rc - (q > 0 ? Math.sqrt(q) : 0);
  }
  return Math.max(0, d - flatR) * slope;
}

/** 기울어진 선분: t에서 공구 아랫면 높이(불 노즈·원뿔 탐색용) */
function along(t: PreparedTool, az: number, ddz: number, L2: number, kk: number, ww: number, tt: number): number {
  const q = L2 * tt * tt - 2 * kk * tt + ww;
  let d = q > 0 ? Math.sqrt(q) : 0;
  if (d > t.r) d = t.r;
  return az + ddz * tt + prof(t.code, t.r, t.rc, t.flat, t.slope, d);
}

export class HeightGrid {
  readonly spec: GridSpec;
  /** 마디 높이(행 우선: j·nx + i) */
  readonly h: Float32Array;
  /** 마디 표시: 1 = 급속이 깎음(MARK_RAPID), 2 = 판 밖(MARK_OUTSIDE), 비트 4 = 비탈 날이 내림(MARK_SOFT — softMarks 격자만) */
  readonly mark: Uint8Array;
  readonly tile = TILE_CELLS;
  /** 조각 수(가로·세로) */
  readonly tilesX: number;
  readonly tilesY: number;
  /** 바뀐 조각(다시 만들 그물) */
  readonly dirty: Uint8Array;
  /** 가장자리 마디가 바뀌었는지(옆면 그물) */
  wallDirty = true;
  /** 급속이 이보다 깊게 깎은 마디만 표시한다(앞 이동과 소수점 끝만 다른 같은 자리 복귀를 빨갛게 그리지 않게) */
  rapidTol = 0;
  /** 급속이 깎은 마디를 표시할지(engine.ts doubt) */
  paintRapid = true;
  /** 655차: 소재를 어림한 문서의 급속이면 깎은 마디를 바로 칠하지 않고 모은다. boxes = 틀림없이 소재인 상자들([작은 X, 큰 X, 작은 Y, 큰 Y]를 이어 적음), met = 거기의 살을 깎았다 */
  watch: { boxes: readonly number[]; met: boolean; cut: number[] } | null = null;
  /** 348차: 참이면 내린 마디에 비탈 표시(MARK_SOFT)를 두고 걷는다 — 판재 실행기만 켬(G-code 격자·표시는 예전 그대로) */
  softMarks = false;
  /** 605차: 바뀐 덩어리를 듣는 쪽(engine.ts가 처음 깎는 이동에서만 둔다) */
  trace: NodeTrace | null = null;
  /** 611차: 다른 면에서도 깎인 소재(engine.ts가 둔다). 급속 · 자루 · 홀더가 닿은 깊이만 여기서 다시 잰다 — 높이 지도는 이 면이 깎은 것 그대로다 */
  flesh: { top(x: number, y: number, z: number, h: number): number } | null = null;
  /** 611차: 다른 면들이 깎을 때마다 달라지는 수(engine.ts가 이동마다 적는다) */
  age = 0;
  /** 611차: 마디마다 다른 면까지 본 남은 살의 높이(자루 · 홀더가 닿은 마디만 낮아진다)와, 거기에 살이 있는 것을 본 때의 age */
  private eff: Float32Array | null = null;
  private asked: Float64Array | null = null;
  /** 덩어리마다 가장 높은 마디 */
  readonly bmax: Float32Array;
  /** 612차: 덩어리마다 가장 낮은 마디보다 높지 않은 값(그 덩어리를 깎은 선분의 가장 낮은 끝). 다른 면이 이 면이 비운 데를 찾을 때 덩어리째 건너뛴다(flesh.ts) */
  readonly least: Float32Array;
  /** 645차: 소재가 여럿이면 마디마다의 처음 높이와 바닥(소재 밖은 곁에 있는 소재의 것 — 그물이 저마다의 바닥에서 끝난다), 가장 높은 바닥 */
  readonly start: Float32Array | null = null;
  readonly floors: Float32Array | null = null;
  private readonly highFloor: number = -Infinity;
  private readonly bw: number;
  private readonly bh: number;
  /** 줄마다 캡슐 안 마디 구간(작업 배열) */
  private rowA = new Int32Array(64);
  private rowB = new Int32Array(64);

  constructor(spec: GridSpec) {
    if (!(spec.nx >= 2 && spec.ny >= 2)) throw new Error('격자 마디가 모자랍니다');
    this.spec = spec;
    this.h = new Float32Array(spec.nx * spec.ny).fill(spec.top);
    this.mark = new Uint8Array(spec.nx * spec.ny);
    this.tilesX = Math.ceil((spec.nx - 1) / TILE_CELLS);
    this.tilesY = Math.ceil((spec.ny - 1) / TILE_CELLS);
    this.dirty = new Uint8Array(this.tilesX * this.tilesY).fill(1);
    this.bw = Math.ceil(spec.nx / BLOCK);
    this.bh = Math.ceil(spec.ny / BLOCK);
    this.bmax = new Float32Array(this.bw * this.bh).fill(spec.top);
    this.least = this.bmax.slice();
    if (!spec.blocks) return;
    // 일의 양: 마디 수 + 상자마다 그 안의 마디 수
    const { nx, ny } = spec;
    this.start = new Float32Array(nx * ny).fill(spec.bottom);
    this.floors = this.start.slice();
    const own = new Uint8Array(nx * ny);
    const span = (lo: number, hi: number, from: number, step: number, n: number): [number, number] => [Math.max(0, Math.ceil((lo - from) / step - 1e-6)), Math.min(n - 1, Math.floor((hi - from) / step + 1e-6))];
    const areas = spec.blocks.map(({ min, max }) => [...span(min[0]!, max[0]!, spec.x0, spec.dx, nx), ...span(min[1]!, max[1]!, spec.y0, spec.dy, ny), Math.fround(min[2]!), Math.fround(max[2]!)] as const);
    for (const [i0, i1, j0, j1, low] of areas) for (let j = Math.max(0, j0 - 1); j <= Math.min(ny - 1, j1 + 1); j++) this.floors.fill(low, j * nx + Math.max(0, i0 - 1), j * nx + Math.min(nx, i1 + 2));
    for (const [i0, i1, j0, j1, low, high] of areas) {
      this.highFloor = Math.max(this.highFloor, low);
      for (let j = j0; j <= j1; j++)
        for (let k = j * nx + i0; k <= j * nx + i1; k++) {
          this.start[k] = own[k] ? Math.max(this.start[k]!, high) : high;
          this.floors[k] = own[k] ? Math.min(this.floors[k]!, low) : low;
          own[k] = 1;
        }
    }
    this.fresh();
  }

  /** 처음 높이로(표시는 지운다) */
  private fresh(): void {
    this.mark.fill(0);
    if (this.start) {
      this.h.set(this.start);
      for (let by = 0; by < this.bh; by++) for (let bx = 0; bx < this.bw; bx++) this.blockMax(bx, by);
      return;
    }
    this.h.fill(this.spec.top);
    this.bmax.fill(this.spec.top);
    this.least.fill(this.spec.top);
  }

  /** 처음 상태로 */
  reset(): void {
    this.fresh();
    this.dirty.fill(1);
    this.wallDirty = true;
  }

  /** 611차: 다른 면을 되감았다 — 낮춰 둔 높이를 버린다 */
  forget(): void {
    this.eff = this.asked = null;
  }

  /** 611차: 마디 k의 기둥에서 z와 h 사이에 남은 살의 가장 높은 데. 살은 돌아오지 않으므로 적어 두고, 다른 면이 더 깎지 않았으면 다시 묻지 않는다 */
  private left(k: number, x: number, y: number, z: number, h: number): number {
    this.eff ??= new Float32Array(this.h.length).fill(Infinity);
    this.asked ??= new Float64Array(this.h.length).fill(-1);
    if (this.asked[k] === this.age) return h;
    const at = this.flesh!.top(x, y, z, h);
    if (at < h) this.eff[k] = at;
    if (at > z) this.asked[k] = this.age;
    return at;
  }

  /** 611차: 이 범위에 높이 z보다 높은 덩어리가 있는가(넉넉히 본다) */
  over(x0: number, x1: number, y0: number, y1: number, z: number): boolean {
    const s = this.spec;
    const i0 = Math.max(0, Math.floor((x0 - s.x0) / s.dx / BLOCK));
    const i1 = Math.min(this.bw - 1, Math.floor((x1 - s.x0) / s.dx / BLOCK));
    const j0 = Math.max(0, Math.floor((y0 - s.y0) / s.dy / BLOCK));
    const j1 = Math.min(this.bh - 1, Math.floor((y1 - s.y0) / s.dy / BLOCK));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (this.bmax[j * this.bw + i]! > z) return true;
    return false;
  }

  /** 높이·표시를 복사해 둔다(저장점) */
  snapshot(): { h: Float32Array; mark: Uint8Array } {
    return { h: this.h.slice(), mark: this.mark.slice() };
  }

  /** 저장점으로(null이면 처음 상태로) 되돌린다 — 다른 마디가 든 조각만 바뀐 것으로 표시한다 */
  restore(s: { h: Float32Array; mark: Uint8Array } | null): void {
    const { nx } = this.spec;
    const T = this.tile;
    const top = Math.fround(this.spec.top);
    const { start } = this;
    for (let ty = 0; ty < this.tilesY; ty++)
      for (let tx = 0; tx < this.tilesX; tx++) {
        const k = ty * this.tilesX + tx;
        if (this.dirty[k]) continue;
        const i1 = Math.min(nx - 1, tx * T + T);
        const j1 = Math.min(this.spec.ny - 1, ty * T + T);
        outer: for (let j = ty * T; j <= j1; j++) {
          const base = j * nx;
          for (let i = tx * T; i <= i1; i++)
            if (this.h[base + i] !== (s ? s.h[base + i] : start ? start[base + i] : top) || this.mark[base + i] !== (s ? s.mark[base + i] : 0)) {
              this.markTiles(Math.max(0, tx * T - 1), Math.min(nx - 1, i1 + 1), Math.max(0, ty * T - 1), Math.min(this.spec.ny - 1, j1 + 1));
              break outer;
            }
        }
      }
    if (s) {
      this.h.set(s.h);
      this.mark.set(s.mark);
      for (let by = 0; by < this.bh; by++) for (let bx = 0; bx < this.bw; bx++) this.blockMax(bx, by);
    } else this.fresh();
    this.wallDirty = true;
  }

  /** 덩어리 (bx, by)의 가장 높은 마디와 가장 낮은 마디를 다시 잰다 */
  private blockMax(bx: number, by: number): void {
    const { nx, ny } = this.spec;
    const i1 = Math.min(nx - 1, bx * BLOCK + BLOCK - 1);
    const j1 = Math.min(ny - 1, by * BLOCK + BLOCK - 1);
    let m = -Infinity;
    let low = Infinity;
    for (let j = by * BLOCK; j <= j1; j++) {
      const b = j * nx;
      for (let i = bx * BLOCK; i <= i1; i++) {
        if (this.h[b + i]! > m) m = this.h[b + i]!;
        if (this.h[b + i]! < low) low = this.h[b + i]!;
      }
    }
    this.bmax[by * this.bw + bx] = m;
    this.least[by * this.bw + bx] = low;
  }

  /** 605차: 마디가 낮아지기만 한 덩어리의 가장 높은 마디 — 전의 가장 높은 값이 하나라도 남아 있으면 그대로라 거기서 그친다 */
  private lowerMax(bx: number, by: number): void {
    const { nx, ny } = this.spec;
    const { h } = this;
    const was = this.bmax[by * this.bw + bx]!;
    const i1 = Math.min(nx - 1, bx * BLOCK + BLOCK - 1);
    const j1 = Math.min(ny - 1, by * BLOCK + BLOCK - 1);
    let m = -Infinity;
    for (let j = by * BLOCK; j <= j1; j++)
      for (let k = j * nx + bx * BLOCK, end = j * nx + i1; k <= end; k++) {
        const v = h[k]!;
        if (v === was) return;
        if (v > m) m = v;
      }
    this.bmax[by * this.bw + bx] = m;
  }

  /** 마디 범위 [i0, i1] × [j0, j1](이웃 포함해 넘겨준다)가 든 조각을 바뀐 것으로 */
  markTiles(i0: number, i1: number, j0: number, j1: number): void {
    const T = this.tile;
    const tx0 = i0 >= 1 ? Math.floor((i0 - 1) / T) : 0;
    const tx1 = Math.min(this.tilesX - 1, Math.floor(i1 / T));
    const ty0 = j0 >= 1 ? Math.floor((j0 - 1) / T) : 0;
    const ty1 = Math.min(this.tilesY - 1, Math.floor(j1 / T));
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) this.dirty[ty * this.tilesX + tx] = 1;
    const { nx, ny } = this.spec;
    if (i0 <= 1 || j0 <= 1 || i1 >= nx - 2 || j1 >= ny - 2) this.wallDirty = true;
  }

  /** 줄 j0…j1마다 캡슐(xy 선분 a → b + 반지름 R)과 만나는 마디 구간을 rowA·rowB에(L = 선분 길이, 0이면 점). 만나지 않는 줄은 [1, 0] */
  private capsuleRows(ax: number, ay: number, bx: number, by: number, R: number, L: number, i0: number, i1: number, j0: number, j1: number): void {
    const s = this.spec;
    const R2 = R * R;
    const vertical = L === 0;
    const nRows = j1 - j0 + 1;
    if (this.rowA.length < nRows) {
      this.rowA = new Int32Array(nRows * 2);
      this.rowB = new Int32Array(nRows * 2);
    }
    const rowA = this.rowA;
    const rowB = this.rowB;
    const ux = vertical ? 1 : (bx - ax) / L;
    const uy = vertical ? 0 : (by - ay) / L;
    for (let j = j0; j <= j1; j++) {
      const y = s.y0 + j * s.dy;
      let xa = Infinity;
      let xb = -Infinity;
      let ey = y - ay;
      if (ey * ey <= R2) {
        const w = Math.sqrt(R2 - ey * ey);
        xa = ax - w;
        xb = ax + w;
      }
      if (!vertical) {
        ey = y - by;
        if (ey * ey <= R2) {
          const w = Math.sqrt(R2 - ey * ey);
          if (bx - w < xa) xa = bx - w;
          if (bx + w > xb) xb = bx + w;
        }
        // 띠: 0 ≤ (P−A)·u ≤ L, −R ≤ (P−A)·n ≤ R  (n = (−uy, ux)), P = (X, y)
        let lo = -Infinity;
        let hi = Infinity;
        const eu = (y - ay) * uy - ax * ux;
        if (Math.abs(ux) > 1e-12) {
          let p = -eu / ux;
          let q = (L - eu) / ux;
          if (p > q) [p, q] = [q, p];
          lo = p;
          hi = q;
        } else if (eu < -1e-12 || eu > L + 1e-12) lo = Infinity;
        const cn = -uy;
        const en = (y - ay) * ux + ax * uy;
        if (Math.abs(cn) > 1e-12) {
          let p = (-R - en) / cn;
          let q = (R - en) / cn;
          if (p > q) [p, q] = [q, p];
          if (p > lo) lo = p;
          if (q < hi) hi = q;
        } else if (en < -R - 1e-12 || en > R + 1e-12) lo = Infinity;
        if (lo <= hi) {
          if (lo < xa) xa = lo;
          if (hi > xb) xb = hi;
        }
      }
      const r = j - j0;
      if (!(xa <= xb)) {
        rowA[r] = 1;
        rowB[r] = 0;
        continue;
      }
      rowA[r] = Math.max(i0, Math.ceil((xa - s.x0) / s.dx - 1e-9));
      rowB[r] = Math.min(i1, Math.floor((xb - s.x0) / s.dx + 1e-9));
    }
  }

  /**
   * 576차: 공구 끝이 (ax,ay,az) → (bx,by,bz)로 갈 때 날 위쪽의 둥근 몸통(자루·홀더 — 반지름 R, 아랫면은 공구 끝에서 up 위, 위로는 끝없음)이
   * **그 순간의** 남은 소재에 파고드는 가장 깊은 곳을 out에 적는다(out.depth보다 깊을 때만). 살펴본 마디 수를 돌려준다.
   *
   * 마디마다 자리 t(0…1)로 푼다: 몸통이 덮는 동안 [t1, t2], 날(반지름 cut)이 덮는 동안 [c1, c2]. 높이는 t에 고르게 바뀌므로 끝만 보면 된다.
   * - 날이 지나지 않는 마디(벽): 덮는 동안 가장 낮은 공구 높이로 잰다.
   * - 몸통이 날보다 굵음: 날이 닿기 전(t1…c1)만 처음 높이로 잰다. 날이 지나간 뒤(c2…t2)의 낮아진 높이는 깎은 다음 after로 한 번 더 본다.
   * - 몸통이 날보다 굵지 않음: 날이 먼저 온다. 날 길이 안의 소재는 날이 깎으므로, 날이 닿을 때(c1) 이미 날 길이보다 높이 솟은 소재만 자루에 닿는다.
   * 움직임을 시작할 때 이미 닿아 있던 마디는 더 깊어질 때만 센다 — 앞 이동이 알린 자리에서 물러나는 이동을 또 알리지 않게.
   */
  touchSegment(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cut: number, R: number, up: number, tol: number, after: boolean, out: BodyTouch): number {
    const s = this.spec;
    const zLow = Math.min(az, bz) + up + tol;
    if (!(zLow < s.top) || !(R > 0) || !Number.isFinite(ax + ay + az + bx + by + bz)) return 0;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - R - s.x0) / s.dx));
    const i1 = Math.min(s.nx - 1, Math.floor((Math.max(ax, bx) + R - s.x0) / s.dx));
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by) - R - s.y0) / s.dy));
    const j1 = Math.min(s.ny - 1, Math.floor((Math.max(ay, by) + R - s.y0) / s.dy));
    if (i0 > i1 || j0 > j1) return 0;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const L2 = dx * dx + dy * dy;
    const L = Math.sqrt(L2);
    const point = L <= 1e-9 * Math.max(1, Math.abs(ax), Math.abs(ay), Math.abs(bx), Math.abs(by));
    this.capsuleRows(ax, ay, bx, by, R, point ? 0 : L, i0, i1, j0, j1);
    const R2 = R * R;
    const C2 = cut * cut * (1 + 1e-9);
    let visited = 0;
    for (let bj = Math.floor(j0 / BLOCK); bj <= Math.floor(j1 / BLOCK); bj++)
      for (let bi = Math.floor(i0 / BLOCK); bi <= Math.floor(i1 / BLOCK); bi++) {
        if (this.bmax[bj * this.bw + bi]! <= zLow) continue;
        for (let j = Math.max(j0, bj * BLOCK); j <= Math.min(j1, bj * BLOCK + BLOCK - 1); j++) {
          const y = s.y0 + j * s.dy;
          const wy = y - ay;
          const ib = Math.min(this.rowB[j - j0]!, bi * BLOCK + BLOCK - 1);
          for (let i = Math.max(this.rowA[j - j0]!, bi * BLOCK); i <= ib; i++) {
            const k = j * s.nx + i;
            let h = this.h[k]!;
            if (this.eff && this.eff[k]! < h) h = this.eff[k]!;
            if (h <= zLow) continue;
            visited++;
            const x = s.x0 + i * s.dx;
            const wx = x - ax;
            const ww = wx * wx + wy * wy;
            // 덮는 동안: |w − t·d|² ≤ ρ² (점이면 늘 또는 전혀)
            let t1 = 0;
            let t2 = 1;
            let c1 = 0;
            let c2 = ww <= C2 ? 1 : -1;
            if (point) {
              if (ww > R2) continue;
            } else {
              const kk = wx * dx + wy * dy;
              const q = kk * kk - L2 * (ww - R2);
              if (q < 0) continue;
              t1 = Math.max(0, (kk - Math.sqrt(q)) / L2);
              t2 = Math.min(1, (kk + Math.sqrt(q)) / L2);
              if (t1 > t2) continue;
              const p = kk * kk - L2 * (ww - C2);
              c1 = p < 0 ? 2 : Math.max(0, (kk - Math.sqrt(p)) / L2);
              c2 = p < 0 ? -1 : Math.min(1, (kk + Math.sqrt(p)) / L2);
            }
            const cuts = c1 <= c2;
            let at: number;
            if (after) {
              if (!cuts || t2 <= c2) continue;
              at = t2;
            } else at = dz < 0 ? (cuts ? c1 : t2) : t1;
            let over = h - (az + dz * at) - up;
            if (over <= tol) continue;
            if (this.flesh) {
              // 다른 면이 이미 비운 살이면 남은 데까지 낮춘다
              h = this.left(k, x, y, zLow, h);
              over = h - (az + dz * at) - up;
              if (h <= zLow || over <= tol) continue;
            }
            // 처음부터 닿아 있던 마디는 더 깊어질 때만
            if (!after && t1 === 0 && over <= Math.max(0, h - az - up) + tol && h - az - up > tol) continue;
            if (over > out.depth + 1e-6 || (over > out.depth - 1e-6 && at < out.t)) {
              out.depth = over;
              out.t = at;
              out.x = x;
              out.y = y;
              out.z = h;
            }
          }
        }
      }
    return visited;
  }

  /**
   * 646차: 공구 끝이 (x, y, z)에 있을 때 날이 소재에 잠긴 가장 큰 깊이(높이는 그대로 둔다). 옆으로 rapidTol까지만 겹친 것은 맞닿은 것이다. paint면 그보다 깊이 잠긴 마디를 급속의 색으로 표시한다.
   * 일의 양: 날의 원 안의 마디 수
   */
  sunk(x: number, y: number, z: number, t: PreparedTool, paint = false): number {
    const { nx, ny, x0, y0, dx, dy, bottom } = this.spec;
    const r = t.r - this.rapidTol;
    const [i0, i1] = [Math.max(0, Math.ceil((x - r - x0) / dx)), Math.min(nx - 1, Math.floor((x + r - x0) / dx))];
    const [j0, j1] = [Math.max(0, Math.ceil((y - r - y0) / dy)), Math.min(ny - 1, Math.floor((y + r - y0) / dy))];
    let most = 0;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(x0 + i * dx - x, y0 + j * dy - y);
        if (!(d < r)) continue;
        const k = j * nx + i;
        const deep = this.h[k]! - Math.max(z + profileAt(t, d), this.floors ? this.floors[k]! : bottom);
        if (deep > most) most = deep;
        if (paint && deep > this.rapidTol) this.red(k, x0 + i * dx, y0 + j * dy);
      }
    if (paint && most > this.rapidTol) this.markTiles(Math.max(0, i0 - 1), Math.min(nx - 1, i1 + 1), Math.max(0, j0 - 1), Math.min(ny - 1, j1 + 1));
    return most;
  }

  /** 급속이 rapidTol보다 깊이 깎은 마디 하나: 급속의 색으로, 또는(watch) 모아 둔다 */
  private red(k: number, x: number, y: number): void {
    const { watch: w } = this;
    if (!w) {
      if (this.paintRapid) this.mark[k] = MARK_RAPID;
      return;
    }
    w.cut.push(k);
    if (w.met) return;
    // 상자가 점이나 선이어도(구멍 하나 · 한 줄의 구멍) 곁의 마디로 본다
    const { dx, dy } = this.spec;
    for (let b = 0; b < w.boxes.length; b += 4)
      if (x > w.boxes[b]! - dx && x < w.boxes[b + 1]! + dx && y > w.boxes[b + 2]! - dy && y < w.boxes[b + 3]! + dy) {
        w.met = true;
        return;
      }
  }
  /** 655차: 모아 둔 마디를 급속의 색으로 */
  redden(cut: readonly number[]): void {
    for (const k of cut) this.mark[k] = (this.mark[k]! & MARK_SOFT) | MARK_RAPID;
  }

  /**
   * 공구 끝이 (ax,ay,az) → (bx,by,bz)로 지나간 자리를 내린다. rapid면 깎은 마디를 표시하고 가장 깊게 깎은 깊이를 돌려준다.
   * 격자 밖은 무시한다(일부만 걸치면 걸친 부분만)
   */
  stampSegment(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: PreparedTool, rapid = false): StampResult {
    const res: StampResult = { visited: 0, changed: 0, rapidDepth: 0 };
    if (!(Number.isFinite(ax) && Number.isFinite(ay) && Number.isFinite(az) && Number.isFinite(bx) && Number.isFinite(by) && Number.isFinite(bz))) return res;
    const s = this.spec;
    const zLow = Math.min(az, bz);
    // 공구 끝이 소재 윗면보다 높으면 닿지 않는다(날 높이 profile ≥ 0)
    if (zLow >= s.top) return res;
    const R = t.r;
    const R2 = R * R;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - R - s.x0) / s.dx - 1e-9));
    const i1 = Math.min(s.nx - 1, Math.floor((Math.max(ax, bx) + R - s.x0) / s.dx + 1e-9));
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by) - R - s.y0) / s.dy - 1e-9));
    const j1 = Math.min(s.ny - 1, Math.floor((Math.max(ay, by) + R - s.y0) / s.dy + 1e-9));
    if (i0 > i1 || j0 > j1) return res;
    const ddx = bx - ax;
    const ddy = by - ay;
    const ddz = bz - az;
    const L2 = ddx * ddx + ddy * ddy;
    const L = Math.sqrt(L2);
    const scale = Math.max(1, Math.abs(ax), Math.abs(ay), Math.abs(az), Math.abs(bx), Math.abs(by), Math.abs(bz));
    const vertical = L <= 1e-9 * scale;
    const horizontal = !vertical && Math.abs(ddz) <= 1e-9 * scale;
    this.capsuleRows(ax, ay, bx, by, R, vertical ? 0 : L, i0, i1, j0, j1);
    // 645차: 바닥이 마디마다 다른 데까지 내려가면 아래의 셈이 저마다의 바닥에서 멈춘다
    const floors = zLow < this.highFloor ? this.floors : null;
    if (horizontal && t.code === 0 && !floors) return this.sweepFlat(zLow, i0, i1, j0, j1, rapid, res);
    const rowA = this.rowA;
    const rowB = this.rowB;
    const h = this.h;
    const nx = s.nx;
    const bottom = s.bottom;
    const code = t.code;
    const flatR = t.flat;
    const rc = t.rc;
    const slope = t.slope;
    // 348차: 평 끝 공구의 수평·수직 이동만 평평한 바닥·수직 벽을 남긴다 — 그 밖(비탈 날·기울어진 이동)이 내린 마디는 비탈 표시
    const soft = this.softMarks ? (code !== 0 || !(horizontal || vertical) ? MARK_SOFT : 0) : -1;
    // 볼 캡슐: 공 중심 A' = (ax, ay, az+R) → B' = (bx, by, bz+R), 아래에서 올라오는 수직선 원점 높이 zr
    const zr = zLow - 2 * R - 1;
    const baba = L2 + ddz * ddz;
    // 603차: 비탈 날은 선분에서 멀수록 높다. 지금 높이보다 낮아질 수 없는 거리의 마디는 거리²만으로 거른다(반올림의 몫을 넉넉히 더하므로 남은 마디의 셈과 답은 전과 같다)
    const quick = code !== 0;
    const { trace } = this;
    const inv = vertical ? 0 : 1 / L2;
    const spare = 1e-7 * R2 + 1e-12 * R * scale;
    const cone = code === 3 ? 1 / slope : 0;
    let visited = 0;
    let changed = 0;
    let rapidDepth = 0;
    const bw = this.bw;
    const bx0 = Math.floor(i0 / BLOCK);
    const bx1 = Math.floor(i1 / BLOCK);
    const by0 = Math.floor(j0 / BLOCK);
    const by1 = Math.floor(j1 / BLOCK);
    for (let byi = by0; byi <= by1; byi++) {
      const ja = Math.max(j0, byi * BLOCK);
      const jb = Math.min(j1, byi * BLOCK + BLOCK - 1);
      for (let bxi = bx0; bxi <= bx1; bxi++) {
        // 덩어리의 가장 높은 마디가 공구 끝보다 낮으면 통째로 건너뛴다
        if (this.bmax[byi * bw + bxi]! <= zLow) continue;
        if (trace && (trace.every || trace.asks || trace.late[byi * bw + bxi])) trace.before(bxi, byi, this.bmax[byi * bw + bxi]!);
        const ia0 = bxi * BLOCK;
        const ib0 = ia0 + BLOCK - 1;
        let ci0 = Infinity;
        let ci1 = -Infinity;
        let cj0 = Infinity;
        let cj1 = -Infinity;
        for (let j = ja; j <= jb; j++) {
          const r = j - j0;
          const ia = rowA[r]! > ia0 ? rowA[r]! : ia0;
          const ib = rowB[r]! < ib0 ? rowB[r]! : ib0;
          if (ia > ib) continue;
          const y = s.y0 + j * s.dy;
          const wy = y - ay;
          const base = j * nx;
          for (let i = ia; i <= ib; i++) {
            const k = base + i;
            const cur = h[k]!;
            if (cur <= zLow) continue;
            visited++;
            const x = s.x0 + i * s.dx;
            const wx = x - ax;
            if (quick) {
              const g = cur - zLow;
              // 볼은 g(2R − g), 불 노즈는 평평한 데까지 더한 것, 원뿔은 (끝의 반지름 + g/기울기)²보다 멀면 닿지 않는다
              let lim = Infinity;
              if (code === 1) lim = g < R ? g * (2 * R - g) : Infinity;
              else if (code === 3) lim = (flatR + g * cone) ** 2;
              else if (g < rc) {
                const e = flatR + Math.sqrt(g * (2 * rc - g));
                lim = e * e;
              }
              if (lim < R2) {
                let tt = (wx * ddx + wy * ddy) * inv;
                tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
                const ex = wx - tt * ddx;
                const ey = wy - tt * ddy;
                if (ex * ex + ey * ey > lim * (1 + 1e-9) + spare) continue;
              }
            }
            let z: number;
            if (horizontal) {
              if (code === 0) z = az;
              else {
                // 선분까지 거리
                let tt = (wx * ddx + wy * ddy) / L2;
                tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
                const ex = wx - tt * ddx;
                const ey = wy - tt * ddy;
                let d = Math.sqrt(ex * ex + ey * ey);
                if (d > R) d = R;
                z = az + prof(code, R, rc, flatR, slope, d);
              }
            } else if (vertical) {
              let d = Math.sqrt(wx * wx + wy * wy);
              if (d > R) d = R;
              z = zLow + prof(code, R, rc, flatR, slope, d);
            } else if (code === 1) {
              // 볼: 수직선 (x, y, zr + τ)과 캡슐(반지름 R)의 아래 교점
              const oaz = zr - az - R;
              const baoa = ddx * wx + ddy * wy + ddz * oaz;
              const oaoa = wx * wx + wy * wy + oaz * oaz;
              const bq = baba * oaz - baoa * ddz;
              const cq = baba * oaoa - baoa * baoa - R2 * baba;
              const hq = bq * bq - L2 * cq;
              z = Infinity;
              if (hq >= 0) {
                const tau = (-bq - Math.sqrt(hq)) / L2;
                const yq = baoa + tau * ddz;
                if (yq > 0 && yq < baba) z = zr + tau;
                else {
                  // 끝 공(가까운 쪽)
                  const ocz = yq <= 0 ? oaz : zr - bz - R;
                  const ocx = yq <= 0 ? wx : x - bx;
                  const ocy = yq <= 0 ? wy : y - by;
                  const c2 = ocx * ocx + ocy * ocy + ocz * ocz - R2;
                  const h2 = ocz * ocz - c2;
                  if (h2 >= 0) z = zr - ocz - Math.sqrt(h2);
                }
              }
              if (z === Infinity) {
                // 수치 오차로 캡슐 가장자리를 비켜 간 마디: 반지름 안인 끝 공으로(밖이면 그대로)
                const da = Math.sqrt(wx * wx + wy * wy);
                const db = Math.sqrt((x - bx) * (x - bx) + (y - by) * (y - by));
                if (da <= R) z = az + prof(1, R, R, 0, 0, da);
                if (db <= R) z = Math.min(z, bz + prof(1, R, R, 0, 0, db));
              }
            } else {
              // 공구 끝 자리 p(t) = A + t·D 가운데 마디에서 R 안인 구간 [t1, t2]
              const kk = wx * ddx + wy * ddy;
              const ww = wx * wx + wy * wy;
              const disc = kk * kk - L2 * (ww - R2);
              let t1: number;
              let t2: number;
              if (disc <= 0) t1 = t2 = Math.min(1, Math.max(0, kk / L2));
              else {
                const sq = Math.sqrt(disc);
                t1 = (kk - sq) / L2;
                t2 = (kk + sq) / L2;
                if (t1 < 0) t1 = 0;
                if (t2 > 1) t2 = 1;
                if (t1 > t2) t1 = t2 = Math.min(1, Math.max(0, kk / L2));
              }
              if (code === 0) z = az + ddz * (ddz > 0 ? t1 : t2);
              else {
                // 불 노즈·원뿔: 볼록 함수 — 황금 분할
                z = Math.min(along(t, az, ddz, L2, kk, ww, t1), along(t, az, ddz, L2, kk, ww, t2));
                if (t2 - t1 > 1e-12) {
                  let lo = t1;
                  let hi = t2;
                  let m1 = hi - GOLD * (hi - lo);
                  let m2 = lo + GOLD * (hi - lo);
                  let f1 = along(t, az, ddz, L2, kk, ww, m1);
                  let f2 = along(t, az, ddz, L2, kk, ww, m2);
                  for (let it = 0; it < 24; it++) {
                    if (f1 <= f2) {
                      hi = m2;
                      m2 = m1;
                      f2 = f1;
                      m1 = hi - GOLD * (hi - lo);
                      f1 = along(t, az, ddz, L2, kk, ww, m1);
                    } else {
                      lo = m1;
                      m1 = m2;
                      f1 = f2;
                      m2 = lo + GOLD * (hi - lo);
                      f2 = along(t, az, ddz, L2, kk, ww, m2);
                    }
                  }
                  if (f1 < z) z = f1;
                  if (f2 < z) z = f2;
                }
              }
            }
            if (z < bottom) z = bottom;
            if (floors && z < floors[k]!) z = floors[k]!;
            if (z >= cur) continue;
            h[k] = z;
            changed++;
            if (rapid) {
              let dd = cur - z;
              if (dd > this.rapidTol && this.flesh) dd = this.flesh.top(x, y, z, cur) - z;
              if (dd > this.rapidTol) this.red(k, x, y);
              if (dd > rapidDepth) rapidDepth = dd;
            }
            if (soft >= 0) this.mark[k] = (this.mark[k]! & ~MARK_SOFT) | soft;
            if (i < ci0) ci0 = i;
            if (i > ci1) ci1 = i;
            if (j < cj0) cj0 = j;
            if (j > cj1) cj1 = j;
          }
        }
        if (ci0 <= ci1) {
          if (trace) this.bmax[byi * bw + bxi] = trace.after(bxi, byi);
          else this.lowerMax(bxi, byi);
          if (zLow < this.least[byi * bw + bxi]!) this.least[byi * bw + bxi] = zLow;
          this.markTiles(Math.max(0, ci0 - 1), Math.min(nx - 1, ci1 + 1), Math.max(0, cj0 - 1), Math.min(s.ny - 1, cj1 + 1));
        }
      }
    }
    res.visited = visited;
    res.changed = changed;
    res.rapidDepth = rapidDepth;
    return res;
  }

  /**
   * 605차: 평 끝 공구의 수평 이동 — 띠 안의 마디가 모두 같은 높이가 된다(위의 셈과 답이 비트까지 같다). 덩어리가 통째로 띠 안이면 가장 높은 마디도 그 높이라 다시 재지 않는다.
   * 걷어 낸 부피를 재는 데 드는 시간을 여기서 번다
   */
  private sweepFlat(at: number, i0: number, i1: number, j0: number, j1: number, rapid: boolean, res: StampResult): StampResult {
    const { rowA, rowB, h, mark, bmax, bw, trace } = this;
    const { nx, ny, bottom } = this.spec;
    const z = at < bottom ? bottom : at;
    const zf = Math.fround(z);
    const soft = this.softMarks;
    let visited = 0;
    let changed = 0;
    let rapidDepth = 0;
    for (let byi = Math.floor(j0 / BLOCK); byi <= Math.floor(j1 / BLOCK); byi++) {
      const ja = Math.max(j0, byi * BLOCK);
      const jb = Math.min(j1, byi * BLOCK + BLOCK - 1);
      for (let bxi = Math.floor(i0 / BLOCK); bxi <= Math.floor(i1 / BLOCK); bxi++) {
        const b = byi * bw + bxi;
        if (bmax[b]! <= at) continue;
        const edge = !(bxi && byi && bxi < bw - 1 && byi < this.bh - 1);
        if (trace && (trace.every || trace.asks || (edge && trace.late[b]))) trace.before(bxi, byi, bmax[b]!);
        const ia0 = bxi * BLOCK;
        const ib0 = ia0 + BLOCK - 1;
        let ci0 = Infinity;
        let ci1 = -1;
        let cj0 = -1;
        let cj1 = -1;
        let low = 0;
        /** 정말 낮아진 마디 수. 앞서 같은 높이로 깎은 마디는 32비트로 적으며 조금 올라간 만큼 다시 바뀌지만 낮아진 것이 아니다(619차 — 세면 절입의 평균이 얕아졌다) */
        let sunk = 0;
        let full = jb - ja === BLOCK - 1;
        for (let j = ja; j <= jb; j++) {
          const r = j - j0;
          const ia = rowA[r]! > ia0 ? rowA[r]! : ia0;
          const ib = rowB[r]! < ib0 ? rowB[r]! : ib0;
          if (ib - ia !== BLOCK - 1) full = false;
          const base = j * nx;
          let first = -1;
          let last = -1;
          for (let k = base + ia; k <= base + ib; k++) {
            const cur = h[k]!;
            if (cur <= at) continue;
            visited++;
            if (z >= cur) continue;
            h[k] = z;
            changed++;
            low += cur - zf;
            if (cur > zf) sunk++;
            if (rapid) {
              let dd = cur - z;
              if (dd > this.rapidTol && this.flesh) dd = this.flesh.top(this.spec.x0 + (k - base) * this.spec.dx, this.spec.y0 + j * this.spec.dy, z, cur) - z;
              if (dd > this.rapidTol) this.red(k, this.spec.x0 + (k - base) * this.spec.dx, this.spec.y0 + j * this.spec.dy);
              if (dd > rapidDepth) rapidDepth = dd;
            }
            if (soft) mark[k] = mark[k]! & ~MARK_SOFT;
            if (first < 0) first = k - base;
            last = k - base;
          }
          if (first < 0) continue;
          if (first < ci0) ci0 = first;
          if (last > ci1) ci1 = last;
          if (cj0 < 0) cj0 = j;
          cj1 = j;
        }
        if (cj0 < 0) continue;
        if (full) bmax[b] = zf;
        else this.lowerMax(bxi, byi);
        if (at < this.least[b]!) this.least[b] = at;
        if (trace) {
          if (edge || trace.mixed) trace.after(bxi, byi);
          else if (sunk) trace.flat(bxi, byi, low, sunk);
        }
        this.markTiles(Math.max(0, ci0 - 1), Math.min(nx - 1, ci1 + 1), Math.max(0, cj0 - 1), Math.min(ny - 1, cj1 + 1));
      }
    }
    res.visited = visited;
    res.changed = changed;
    res.rapidDepth = rapidDepth;
    return res;
  }

  /** 590차: 영역 ri의 고리에서 거리 e 안에 있는 마디 */
  private nearRings(reg: SimRegions, ri: number, e: number): Set<number> {
    const s = this.spec;
    const out = new Set<number>();
    for (let r = reg.ringStart[ri]!; r < reg.ringStart[ri + 1]!; r++) {
      const p0 = reg.pointStart[r]!;
      const p1 = reg.pointStart[r + 1]!;
      for (let p = p0; p < p1; p++) {
        const q = p + 1 < p1 ? p + 1 : p0;
        const [ax, ay, bx, by] = [reg.xy[p * 2]!, reg.xy[p * 2 + 1]!, reg.xy[q * 2]!, reg.xy[q * 2 + 1]!];
        const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - e - s.x0) / s.dx - 1e-9));
        const i1 = Math.min(s.nx - 1, Math.floor((Math.max(ax, bx) + e - s.x0) / s.dx + 1e-9));
        const j0 = Math.max(0, Math.ceil((Math.min(ay, by) - e - s.y0) / s.dy - 1e-9));
        const j1 = Math.min(s.ny - 1, Math.floor((Math.max(ay, by) + e - s.y0) / s.dy + 1e-9));
        if (i0 > i1 || j0 > j1) continue;
        this.capsuleRows(ax, ay, bx, by, e, Math.hypot(bx - ax, by - ay), i0, i1, j0, j1);
        for (let j = j0; j <= j1; j++) for (let i = this.rowA[j - j0]!; i <= this.rowB[j - j0]!; i++) out.add(j * s.nx + i);
      }
    }
    return out;
  }

  /**
   * 영역 ri(바닥이 평평한 홈·포켓)를 내린다: 고리들 안(짝홀 규칙)의 마디를 바닥 높이로. 줄마다 변과 만나는 x를 구해 짝지은 구간을 채운다.
   * 줄 높이를 아주 조금 위·아래로 옮겨 두 번 재고 합친다 — 경계 위의 마디(위·아래 변 줄, 꼭짓점이 걸친 줄 포함)를 빠짐없이 안으로 본다.
   * 판 밖 영역(outside)은 거꾸로 고리들 안이 아닌 마디(경계 위는 판 안)를 소재 바닥까지 내리고 표시 2.
   * 590차: inner > 0이면 고리에서 그 거리 안의 마디는 내리지 않는다(shape.ts — 영역을 조금 줄여 깎은 것)
   */
  stampRegion(reg: SimRegions, ri: number, inner = 0): StampResult {
    const res: StampResult = { visited: 0, changed: 0, rapidDepth: 0 };
    if (!(ri >= 0 && ri + 1 < reg.ringStart.length)) return res;
    const s = this.spec;
    const outside = reg.outside[ri] === 1;
    const zIn = reg.z[ri]!;
    if (!outside && !(zIn < s.top)) return res;
    const z = Math.fround(outside ? s.bottom : Math.max(s.bottom, zIn));
    const r0 = reg.ringStart[ri]!;
    const r1 = reg.ringStart[ri + 1]!;
    const xy = reg.xy;
    let ymin = Infinity;
    let ymax = -Infinity;
    for (let r = r0; r < r1; r++)
      for (let p = reg.pointStart[r]!; p < reg.pointStart[r + 1]!; p++) {
        const y = xy[p * 2 + 1]!;
        if (y < ymin) ymin = y;
        if (y > ymax) ymax = y;
      }
    if (!(ymin <= ymax) && !outside) return res;
    const nx = s.nx;
    const rim = inner > 0 ? this.nearRings(reg, ri, inner) : null;
    const j0 = outside ? 0 : Math.max(0, Math.ceil((ymin - s.y0) / s.dy - 1e-9));
    const j1 = outside ? s.ny - 1 : Math.min(s.ny - 1, Math.floor((ymax - s.y0) / s.dy + 1e-9));
    const xs: number[] = [];
    const inRow = new Uint8Array(nx);
    const eps = 1e-6 * s.dy;
    const h = this.h;
    let ci0 = Infinity;
    let ci1 = -Infinity;
    let cj0 = Infinity;
    let cj1 = -Infinity;
    let visited = 0;
    let changed = 0;
    for (let j = j0; j <= j1; j++) {
      const yRow = s.y0 + j * s.dy;
      inRow.fill(0);
      let ra = nx;
      let rb = -1;
      for (const y of [yRow - eps, yRow + eps]) {
        xs.length = 0;
        for (let r = r0; r < r1; r++) {
          const p0 = reg.pointStart[r]!;
          const p1 = reg.pointStart[r + 1]!;
          for (let p = p0; p < p1; p++) {
            const q = p + 1 < p1 ? p + 1 : p0;
            const ay = xy[p * 2 + 1]!;
            const by = xy[q * 2 + 1]!;
            if (ay <= y === by <= y) continue;
            const ax = xy[p * 2]!;
            xs.push(ax + ((y - ay) * (xy[q * 2]! - ax)) / (by - ay));
          }
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const ia = Math.max(0, Math.ceil((xs[k]! - s.x0) / s.dx - 1e-9));
          const ib = Math.min(nx - 1, Math.floor((xs[k + 1]! - s.x0) / s.dx + 1e-9));
          for (let i = ia; i <= ib; i++) inRow[i] = 1;
          if (ia < ra) ra = ia;
          if (ib > rb) rb = ib;
        }
      }
      // 안 영역은 채운 구간만, 판 밖은 줄 전체를 본다
      const ia = outside ? 0 : ra;
      const ib = outside ? nx - 1 : rb;
      const base = j * nx;
      for (let i = ia; i <= ib; i++) {
        if ((inRow[i] === 1) === outside) continue;
        const n = base + i;
        if (rim?.has(n)) continue;
        visited++;
        if (outside) {
          if (h[n] === z && this.mark[n] === MARK_OUTSIDE) continue;
          this.mark[n] = MARK_OUTSIDE;
        } else if (!(z < h[n]!)) continue;
        else if (this.softMarks) this.mark[n] = this.mark[n]! & ~MARK_SOFT;
        h[n] = z;
        changed++;
        if (i < ci0) ci0 = i;
        if (i > ci1) ci1 = i;
        if (j < cj0) cj0 = j;
        if (j > cj1) cj1 = j;
      }
    }
    if (ci0 <= ci1) {
      for (let by = Math.floor(cj0 / BLOCK); by <= Math.floor(cj1 / BLOCK); by++) for (let bx = Math.floor(ci0 / BLOCK); bx <= Math.floor(ci1 / BLOCK); bx++) this.blockMax(bx, by);
      this.markTiles(Math.max(0, ci0 - 1), Math.min(nx - 1, ci1 + 1), Math.max(0, cj0 - 1), Math.min(s.ny - 1, cj1 + 1));
    }
    res.visited = visited;
    res.changed = changed;
    return res;
  }
}

/** 시험·비교용: 마디 (i, j) 높이 */
export function heightAt(g: HeightGrid, i: number, j: number): number {
  return g.h[j * g.spec.nx + i]!;
}
