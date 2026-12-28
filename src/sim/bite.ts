/**
 * 632차: 길의 토막마다 날이 얼마나 무는지 — 깎는 양에 맞춰 이송을 고쳐 쓰는 데(src/feeds.ts) 쓴다. 높이 지도를 처음부터 끝까지 한 번 깎으며, 토막을 깎기 바로 앞에 날의 앞쪽에 남은 살을 잰다.
 *
 * load.ts와 다른 것: load.ts는 창(공구 지름) 하나를 가는 동안의 평균이라 귀에서 갑자기 커지는 것이 뭉개진다. 여기는 그 자리에서 물린 단면을 잰다.
 *
 * - **단면**(area) = 나아가는 쪽에 수직인 폭의 띠마다, 날 앞에 있는 살의 높이 − 날이 지나간 뒤의 높이. 부피율 = 단면 × 이송(Sandvik Coromant의 Q = ap · ae · vf를 자리마다 나눠 셈한 것).
 *   비스듬히 내려가면 날의 바닥이 누르는 넓이도 그 기울기만큼 더한다. 곧장 내려가는 것(down)은 바닥의 넓이다.
 *   646차: 소재의 바닥보다 아래에는 살이 없다. 날이 바닥 밑으로 내려가면 바닥까지만 센다(뚫고 나간 날의 바닥은 누르지도 않는다).
 * - **감긴 각**(angle) = 날의 앞 반 바퀴에서 살에 닿은 띠들의 각. **칩**(chip) = 닿은 띠 가운데 나아가는 쪽으로 가장 앞선 것의 cos: 날 하나의 가장 두꺼운 칩은 날 하나의 이송 × 이 값이다.
 * - **겉**(skin, 634차) = 그 단면을 깎는 날이 살에 닿은 겉의 넓이(날의 앞 반 바퀴에서). 날 하나가 한 바퀴에 걷어 내는 살은 단면 × 날 하나의 이송이므로, 칩의 평균 두께 = 날 하나의 이송 × 단면 ÷ 겉이다(src/power.ts).
 *   바닥이 누르는 몫은 따로 둔다(push · press): 옆날의 칩보다 훨씬 얇다.
 * - **칸의 어림**: 살의 옆 경계는 칸 반 개까지 어긋난다. 재는 값마다 이웃한 칸까지 살이 있다고 본 것(over · chipOver)을 함께 준다. 빠르게 해도 되는지는 그것으로 정한다.
 * - **허공**(state 0) = 날의 앞과 밑, 그리고 칸 하나 반 바깥까지 아무것도 없다. 다 깎은 바닥이나 벽에 닿아 지나면 깎는 것이 없어도 닿은 것(state 1)이다: 다듬은 겉을 문지르는 길을 허공이라 하지 않는다.
 * - **칸보다 얇은 벽**: 두 길 사이에 남아 높이 지도에 보이지 않을 수 있는 벽(air-wall.ts)에 닿으면 허공이 아니다(닿은 것으로 본다). 깎는 길에서는 보지 않는다.
 *
 * 일의 양: 토막 수(깎는 길 ÷ 토막 길이 + 이동 수) × (띠 64개까지, 둥근 날은 띠 40개 × 높이 10개까지 × 재는 자리) + 공구가 쓸고 간 넓이 ÷ 칸 넓이. 이동 수의 제곱으로 느는 고리는 없다.
 */
import { FLAG_MACHINE_EST, MOVE_RAPID } from '../model';
import { ThinWalls, WALL } from './air-wall';
import { eachChord, type SimMoves } from './engine';
import { toFacePoint } from './face';
import { EMPTY, WHOLE, fleshOf } from './flesh';
import { BLOCK, HeightGrid, type GridSpec } from './grid';
import type { SimOthers } from './protocol';
import { prepareTool, profileAt, type PreparedTool, type SimTool } from './tool';
import { widenMoves, widenOthers, type CompVia } from './via';

export const BITE_AIR = 0;
const BITE_TOUCH = 1;
export const BITE_CUT = 2;

export interface BiteInput {
  moves: SimMoves;
  grid: GridSpec;
  tools: { number: number; tool: SimTool }[];
  defaultTool: SimTool;
  via?: CompVia;
  /** 635차: 여러 면에서 깎는 프로그램이면, 그 이동의 앞까지 다른 면들이 걷어 낸 살은 물지 않는다 */
  others?: SimOthers;
}
/** 토막마다의 값(차례로) */
export interface Bites {
  count: number;
  /** 프로그램의 이동과, 그 안의 처음과 끝(0 … 1) */
  move: Int32Array;
  from: Float32Array;
  to: Float32Array;
  len: Float32Array;
  /** 물린 단면(단위²)과, 이웃한 칸까지 살이 있다고 본 것 */
  area: Float32Array;
  over: Float32Array;
  /** 가장 두꺼운 칩 ÷ 날 하나의 이송, 이웃한 칸까지 본 것 */
  chip: Float32Array;
  chipOver: Float32Array;
  /** 감긴 각(도)과 축 방향 깊이(646차: 살의 두께 — 바닥 밑으로 내려간 만큼은 뺀다) */
  angle: Float32Array;
  depth: Float32Array;
  /** 646차: 공구 끝에서 물린 살의 윗면까지의 높이. 날이 바닥 밑으로 내려가면 depth보다 크다 — 둥근 날이 어느 폭으로 깎는지는 이것으로 안다(src/power.ts) */
  high: Float32Array;
  /** 634차: 단면이 가장 큰 자리에서 옆날이 닿은 겉(단위²), 단면 가운데 바닥이 누르는 몫과 그 겉 */
  skin: Float32Array;
  push: Float32Array;
  press: Float32Array;
  state: Uint8Array;
  /** 곧장 내려감 */
  down: Uint8Array;
  /** 급속 없이 이어진 길의 번호 */
  run: Int32Array;
  cell: number;
  /** 토막의 길이 */
  size: number;
}

/** 칸 하나의 몇 배 바깥까지 비어야 허공인가 */
const CLEAR = 1.5;
const STRIPS = 64;
/** 둥근 날은 띠마다 높이까지 나눠 보므로 띠를 덜 나눈다 */
const ROUND_STRIPS = 40;
/** 점에서 가장 가까운 마디까지의 가장 먼 거리(칸의 대각선 반) */
const HALF = 0.72;

/** 둥근 날의 아랫면을 나누는 높이의 수(가장 많이) */
const LAYERS = 10;

/** 공구가 칸에 견주어 가늘어 물린 폭을 말할 수 없나 */
export const biteCoarse = (diameter: number, cell: number): boolean => diameter < 8 * cell;

/** 634차: 반지름 a인 원에서 옆으로 s인 폭 w의 띠가 차지하는 호의 길이 */
const swept = (s: number, w: number, a: number): number => a * (Math.asin(Math.max(-1, Math.min(1, (s + w / 2) / a))) - Math.asin(Math.max(-1, Math.min(1, (s - w / 2) / a))));

class Grow {
  n = 0;
  readonly cols: Float32Array[] = [];
  constructor(private readonly width: number) {
    for (let k = 0; k < width; k++) this.cols.push(new Float32Array(4096));
  }
  push(row: readonly number[]): void {
    if (this.n === this.cols[0]!.length)
      for (let k = 0; k < this.width; k++) {
        const b = new Float32Array(this.n * 2);
        b.set(this.cols[k]!);
        this.cols[k] = b;
      }
    for (let k = 0; k < this.width; k++) this.cols[k]![this.n] = row[k]!;
    this.n++;
  }
}

export function* measureBites(input: BiteInput): Generator<number, Bites> {
  const { via } = input;
  const m = via ? widenMoves(input.moves, via) : input.moves;
  const grid = new HeightGrid(input.grid);
  const { h, floors } = grid;
  const { nx, ny, x0, y0, dx: cx, dy: cy, top } = input.grid;
  const bottom = Math.fround(input.grid.bottom);
  const cell = Math.max(cx, cy);
  const prepared = new Map<number, PreparedTool>(input.tools.map((t) => [t.number, prepareTool(t.tool)]));
  const fallback = prepareTool(input.defaultTool);
  const size = 4 * cell;
  /** 닿았다고 볼 틈: 높이 지도는 float32이고 원호를 나눈 현은 칸의 1/4까지 벗어난다(평면 안에서만) */
  const tol = 1e-4 * Math.max(1, Math.abs(top)) + 1e-3 * cell;
  const toolFor = (n: number): PreparedTool => prepared.get(n) ?? fallback;
  const flesh = input.others ? fleshOf(m, via ? widenOthers(input.others, via) : input.others, toolFor, tol, 0) : null;
  /** 635차: 지금 재는 자리에서 다른 면이 비운 데가 있나와, 살을 보는 가장 낮은 높이. 646차: 방금 본 마디(at)의 소재 바닥 */
  let [hollow, level, bed] = [WHOLE, 0, bottom];
  const at = (x: number, y: number): number => {
    const i = Math.round((x - x0) / cx);
    const j = Math.round((y - y0) / cy);
    const k = j * nx + i;
    const out = i < 0 || j < 0 || i >= nx || j >= ny;
    bed = floors && !out ? floors[k]! : bottom;
    // 645차: 소재의 바닥까지 뚫린 데와 소재와 소재의 사이에는 살이 없다. 전에는 바닥보다 아래로 내려간 날이 거기를 지나면 내려간 만큼 물린 것으로 보았다
    const v = out || h[k]! <= bed ? -Infinity : h[k]!;
    if (hollow === WHOLE || !(v > level)) return v;
    if (hollow === EMPTY) return -Infinity;
    // 가운데가 비었으면 남은 살의 길이만큼만 있는 것으로 본다
    const long = flesh!.left(x, y, level, v);
    return long > 0 ? level + long : -Infinity;
  };
  const walls = new ThinWalls(m, grid, toolFor, tol);
  const [bx, by] = [Math.ceil(nx / BLOCK) - 1, Math.ceil(ny / BLOCK) - 1];
  const blockOf = (v: number, from: number, d: number, last: number): number => Math.max(0, Math.min(last, Math.floor((v - from) / d / BLOCK)));
  /** 선분 둘레 reach 안의 덩어리마다 */
  const around = (ax: number, ay: number, ex: number, ey: number, reach: number, f: (i: number, j: number) => void): void => {
    const [i0, i1, j0, j1] = [blockOf(Math.min(ax, ex) - reach, x0, cx, bx), blockOf(Math.max(ax, ex) + reach, x0, cx, bx), blockOf(Math.min(ay, ey) - reach, y0, cy, by), blockOf(Math.max(ay, ey) + reach, y0, cy, by)];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(i, j);
  };
  // ── 한 자리에서 잰 것 ──
  const strip = new Float64Array(STRIPS + 8);
  const wide = new Float64Array(STRIPS + 8);
  /** 646차: 그 살의 바닥 */
  const beds = new Float64Array(STRIPS + 8);
  const wideBeds = new Float64Array(STRIPS + 8);
  /** 둥근 날의 띠마다 깎는 높이와, 앞뒤로 한 칸까지 본 것 */
  const tall = new Float64Array(STRIPS + 8);
  const broad = new Float64Array(STRIPS + 8);
  const got = { area: 0, over: 0, chip: 0, chipOver: 0, angle: 0, depth: 0, high: 0, skin: 0, push: 0, press: 0, state: BITE_AIR };
  /** 둥근 날의 띠마다 깎는 높이가 닿은 겉 */
  const skins = new Float64Array(STRIPS + 8);
  /** 둥근 날의 띠 하나: 높이의 면마다 그 바로 앞까지의 거리와, 그 면이 시작하고 끝나는 높이(끝에서 위로) */
  interface Round {
    ahead: Float64Array;
    low: Float64Array;
    high: Float64Array;
    /** 634차: 높이 1에 닿는 겉 */
    skin: Float64Array;
  }
  /** 634차: 공구마다 바닥의 겉 ÷ 위에서 본 넓이(원뿔 끝이면 1 ÷ sin 반각) */
  const slants = new Map<PreparedTool, number>();
  const slantOf = (t: PreparedTool): number => {
    let v = slants.get(t);
    if (v === undefined) {
      const n = 64;
      v = 0;
      for (let k = 0; k < n; k++) {
        const [a, b] = [(t.r * k) / n, (t.r * (k + 1)) / n];
        // 둥근 끝은 옆에서 곧추서므로 마디 사이의 현으로 잰다
        v += (Math.PI * (a + b) * Math.hypot(b - a, profileAt(t, b) - profileAt(t, a))) / (Math.PI * t.r * t.r);
      }
      slants.set(t, v);
    }
    return v;
  };
  /** 공구마다 띠들(한 번만 셈한다). 나눈 수는 모서리 반지름 ÷ 칸(LAYERS까지)이다 */
  const rounds = new Map<PreparedTool, Round[]>();
  const roundsOf = (t: PreparedTool, n: number, w: number): Round[] => {
    let list = rounds.get(t);
    if (!list) {
      const { r } = t;
      list = Array.from({ length: n }, (_, k) => {
        const s = -r + (k + 0.5) * w;
        const inner = Math.max(Math.abs(s), t.code === 2 ? t.flat : 0);
        const parts = Math.max(2, Math.min(LAYERS, Math.ceil((r - inner) / cell)));
        // 처음 것은 가장 안쪽의 앞(높이가 없다), 마지막은 날의 옆면이다(위로 끝이 없다)
        const edge = (q: number): number => inner + ((r - inner) * Math.min(q, parts)) / parts;
        const row: Round = { ahead: new Float64Array(parts + 2), low: new Float64Array(parts + 2), high: new Float64Array(parts + 2), skin: new Float64Array(parts + 2) };
        for (let q = 0; q < parts + 2; q++) {
          row.ahead[q] = Math.sqrt(Math.max(0, (edge(q) + HALF * cell) ** 2 - s * s));
          row.low[q] = profileAt(t, edge(Math.max(0, q - 1)));
          row.high[q] = q > parts ? Infinity : profileAt(t, edge(q));
          const [a, tall] = [(edge(q) + edge(Math.max(0, q - 1))) / 2, row.high[q]! - row.low[q]!];
          row.skin[q] = q && tall > 0 ? swept(s, w, a) * (q > parts ? 1 : Math.hypot(1, (edge(q) - edge(q - 1)) / tall)) : 0;
        }
        return row;
      });
      rounds.set(t, list);
    }
    return list;
  };
  /** 둥근 날의 띠마다 깎는 높이(tall)와, 앞뒤로 한 칸까지 살이 있다고 본 것(broad). 날의 아랫면을 높이로 나눠, 그 높이의 면 바로 앞에 살이 있는 몫만 센다. 옆으로 한 칸은 이웃한 띠의 것으로 본다 */
  const layers = (x: number, y: number, z: number, ux: number, uy: number, n: number, w: number, more: number, t: PreparedTool): void => {
    const list = roundsOf(t, n, w);
    for (let k = 0; k < n; k++) {
      const { ahead, low, high, skin } = list[k]!;
      const s = -t.r + (k + 0.5) * w;
      const [sx, sy] = [x - uy * s, y + ux * s];
      let [own, far, wet] = [0, 0, 0];
      let back = at(sx + ux * ahead[0]!, sy + uy * ahead[0]!) - z;
      let backBed = bed - z;
      for (let q = 1; q < ahead.length; q++) {
        const a = ahead[q]!;
        const here = at(sx + ux * a, sy + uy * a) - z;
        const hereBed = bed - z;
        const from = Math.max(low[q]!, hereBed);
        const tall = Math.min(here, high[q]!) - from;
        if (tall > 0) {
          own += tall;
          wet += tall * skin[q]!;
        }
        let [near, floor] = [at(sx + ux * (a + cell), sy + uy * (a + cell)) - z, bed - z];
        if (here > near) [near, floor] = [here, hereBed];
        if (back > near) [near, floor] = [back, backBed];
        far += Math.max(0, Math.min(near, high[q]!) - Math.max(low[q]!, floor));
        [back, backBed] = [here, hereBed];
      }
      tall[k + more] = own;
      skins[k + more] = wet;
      broad[k + more] = far;
    }
  };
  const look = (x: number, y: number, z: number, ux: number, uy: number, slope: number, t: PreparedTool, go: number): void => {
    // slope = 내려가는 몫(이동 길이에 대한 −dz, 곧장이면 1). ux · uy는 평면 안의 나아가는 쪽, go = 다음에 잴 때까지 가는 거리
    const r = t.r;
    if (flesh) {
      const wide = r + 3 * cell;
      level = Math.max(bottom, z - go * slope - 2 * tol);
      hollow = top > level ? flesh.survey(x - wide, x + wide, y - wide, y + wide, level, top) : WHOLE;
    }
    const flat = Math.sqrt(Math.max(0, 1 - slope * slope));
    const n = Math.max(8, Math.min(t.code ? ROUND_STRIPS : STRIPS, Math.ceil((4 * r) / cell)));
    const w = (2 * r) / n;
    const more = Math.min(4, Math.ceil(cell / w));
    let [area, over, chip, chipOver, depth, high, turn, skin, push, press] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    if (flat > 0) {
      // 띠마다 날 앞의 살. 칸 하나 더 앞까지 본 것은 over에만
      for (let k = -more; k < n + more; k++) {
        const s = -r + (k + 0.5) * w;
        // 가장 가까운 마디가 날이 막 지나온 원 안에 들지 않을 만큼 앞(옆 끝에서는 원이 나아가는 쪽과 나란해 조금 더 앞을 본다)
        const a = Math.sqrt(Math.max(0, (r + HALF * cell) ** 2 - s * s));
        const near = (strip[k + more] = at(x + ux * a - uy * s, y + uy * a + ux * s));
        beds[k + more] = wideBeds[k + more] = bed;
        wide[k + more] = Math.max(near, at(x + ux * (a + cell) - uy * s, y + uy * (a + cell) + ux * s));
        if (wide[k + more]! > near) wideBeds[k + more] = bed;
      }
      if (t.code) {
        layers(x, y, z, ux, uy, n, w, more, t);
        // 날의 바깥에 있는 띠는 옆면만 닿는다
        for (let k = 0; k < more; k++) for (const q of [k, n + more + k]) broad[q] = wide[q]! - Math.max(z + profileAt(t, r), wideBeds[q]!);
      }
      for (let k = 0; k < n; k++) {
        const s = -r + (k + 0.5) * w;
        const edge = z + profileAt(t, Math.abs(s));
        const floor = Math.max(edge, beds[k + more]!);
        const front = Math.sqrt(Math.max(0, 1 - (s / r) * (s / r)));
        // 둥근 날은 높이마다 살에 닿는 앞뒤 자리가 다르다: 앞쪽 끝이 소재를 벗어나도 바닥 쪽은 아직 깎는다(633차)
        const own = t.code ? tall[k + more]! : strip[k + more]! - floor;
        if (own > tol) {
          area += own * w;
          chip = Math.max(chip, front);
          const top = t.code ? floor + own : strip[k + more]!;
          depth = Math.max(depth, top - Math.max(z, beds[k + more]!));
          high = Math.max(high, top - z);
          // 떨어진 두 벽에 닿으면 사이의 각은 넣지 않는다
          const angle = Math.asin(Math.min(1, (s + w / 2) / r)) - Math.asin(Math.max(-1, (s - w / 2) / r));
          turn += angle;
          skin += t.code ? skins[k + more]! : own * r * angle;
        }
        let [near, rim] = [-Infinity, 0];
        // 날 앞의 살은 이웃한 띠의 것이라도 제 바닥에서 끝난다
        for (let q = k; q <= k + 2 * more; q++) [near, rim] = [Math.max(near, wide[q]! - Math.max(edge, wideBeds[q]!)), Math.max(rim, broad[q]!)];
        if (t.code ? rim > tol : near > tol) {
          over += (t.code ? rim : near) * w;
          let reach = front;
          for (let q = -more; q <= more; q++) {
            const e = (s + q * w) / r;
            if (Math.abs(e) < 1 && wide[k + more + q]! - Math.max(edge, wideBeds[k + more + q]!) > tol) reach = Math.max(reach, Math.sqrt(1 - e * e));
          }
          chipOver = Math.max(chipOver, reach);
        }
      }
      area *= flat;
      over *= flat;
    }
    // 날의 밑: 내려가면 누르는 넓이, 아니면 닿았는지만
    let touch = over > 0;
    if (slope > 0 || !touch) {
      const reach = r + CLEAR * cell;
      const q = Math.max(1, Math.min(12, Math.ceil(reach / cell)));
      const d = reach / q;
      let [under, all] = [0, 0];
      for (let i = -q; i <= q; i++)
        for (let j = -q; j <= q; j++) {
          const e = Math.hypot(i, j) * d;
          if (e > reach) continue;
          const low = z + (e < r ? profileAt(t, e) : 0);
          const v = at(x + i * d, y + j * d) - low;
          if (e < r) all++;
          if (v < -tol - go * slope) continue;
          touch = true;
          // 646차: 이미 바닥을 뚫고 나간 데는 누르지 않는다
          if (e < r && low > bed) under++;
        }
      if (slope > 0 && all) {
        const b = (Math.PI * r * r * under * slope) / all;
        [push, press] = [b, (Math.PI * r * r * under * slantOf(t)) / all];
        area += b;
        over += b;
        if (!flat && b) [chip, chipOver] = [1, 1];
      }
    }
    // 빈 데로 보이면, 두 길 사이에 칸보다 얇게 남은 벽이 있는지까지 본다
    if (!touch && z < top - tol) {
      const reach = r + CLEAR * cell;
      around(x, y, x, y, reach + cell, (i, j) => {
        const list = walls.of(i, j);
        for (let k = 0; k < list.length; k += WALL) {
          const e = Math.hypot(list[k]! - x, list[k + 1]! - y);
          const low = Math.max(bottom, z + (e < r ? profileAt(t, e) : 0));
          if (e > reach || list[k + 2]! <= low + tol) continue;
          touch = true;
          // 지나간 벽은 날의 아랫면까지 낮아진다
          if (e < r) walls.lower(list, k, low);
        }
      });
    }
    if (area > got.area) [got.area, got.skin, got.push, got.press] = [area, skin, push, press];
    if (over > got.over) got.over = over;
    if (chip > got.chip) got.chip = chip;
    if (chipOver > got.chipOver) got.chipOver = chipOver;
    if (depth > got.depth) got.depth = depth;
    if (high > got.high) got.high = high;
    if (turn > 0) got.angle = Math.max(got.angle, (turn * 180) / Math.PI);
    got.state = Math.max(got.state, area > 0 ? BITE_CUT : touch ? BITE_TOUCH : BITE_AIR);
  };

  // ── 길을 따라 ──
  const out = new Grow(17);
  let [run, broke] = [0, true];
  let work = 0;
  const seg: number[] = [];
  /** 선분을 깎고, 마디마다 누가 낮췄는지 적는다 */
  const cut = (a: readonly [number, number, number], b: readonly [number, number, number], t: PreparedTool, i: number, rapid: boolean): void => {
    const got = grid.stampSegment(a[0], a[1], a[2], b[0], b[1], b[2], t, rapid);
    work += got.visited + 8;
    if (got.changed) around(a[0], a[1], b[0], b[1], t.r + cell, (p, q) => walls.lowered(p, q, i));
  };
  for (let i = 0; i < m.count; i++) {
    if (m.flags[i]! & FLAG_MACHINE_EST) {
      broke = true;
      continue;
    }
    const t = toolFor(m.tool[i]!);
    const rapid = m.kind[i] === MOVE_RAPID;
    if (!rapid) flesh?.upTo(i, Infinity, () => 0);
    if (rapid || (i && m.tool[i] !== m.tool[i - 1])) broke = true;
    seg.length = 0;
    eachChord(m, i, 1, cell / 4, (ax, ay, az, bx, by, bz) => void seg.push(ax, ay, az, bx, by, bz));
    if (m.back) for (let k = 0; k < seg.length; k += 3) toFacePoint(m.back, seg[k]!, seg[k + 1]!, seg[k + 2]!, seg, k);
    let all = 0;
    for (let k = 0; k < seg.length; k += 6) all += Math.hypot(seg[k + 3]! - seg[k]!, seg[k + 4]! - seg[k + 1]!, seg[k + 5]! - seg[k + 2]!);
    if (rapid) {
      for (let k = 0; k < seg.length; k += 6) cut([seg[k]!, seg[k + 1]!, seg[k + 2]!], [seg[k + 3]!, seg[k + 4]!, seg[k + 5]!], t, i, true);
    } else if (all > 0) {
      if (broke) run++;
      broke = false;
      const own = via ? via.of[i]! : i;
      // 보정으로 옮긴 길은 조각마다 이동 하나다: 프로그램의 이동에서 어디쯤인지(나누는 데 쓰지 않는다)
      const [f0, f1] = via ? [via.from[i]!, i + 1 < via.at[own + 1]! ? via.from[i + 1]! : 1] : [0, 1];
      const parts = Math.max(1, Math.round(all / size));
      // 다음에 잴 때까지 가는 거리는 날 앞을 보는 거리와 같다: 사이에서 닿기 시작한 살도, 이동의 끝에서 가장 커지는 귀도 놓치지 않는다
      const each = Math.max(1, Math.ceil(all / parts / (HALF * cell) - 1e-9));
      const line = seg.length === 6 && Math.hypot(seg[3]! - seg[0]!, seg[4]! - seg[1]!) <= 1e-9 * all;
      let [k, done] = [0, 0];
      /** 현 k에서 간 거리 */
      let here = 0;
      let len = 0;
      const lengthAt = (q: number): number => Math.hypot(seg[q + 3]! - seg[q]!, seg[q + 4]! - seg[q + 1]!, seg[q + 5]! - seg[q + 2]!);
      len = lengthAt(0);
      const point = (d: number): [number, number, number] => [0, 1, 2].map((a) => seg[k + a]! + ((seg[k + 3 + a]! - seg[k + a]!) * d) / Math.max(1e-12, len)) as [number, number, number];
      for (let p = 0; p < parts; p++) {
        got.area = got.over = got.chip = got.chipOver = got.angle = got.depth = got.high = got.skin = got.push = got.press = 0;
        got.state = BITE_AIR;
        for (let q = 0; q < each; q++) {
          // 자리에서 재고, 다음 자리까지 깎는다
          const goal = (all * (p + (q + 1) / each)) / parts;
          const c = point(here);
          const [ex, ey, ez] = [seg[k + 3]! - seg[k]!, seg[k + 4]! - seg[k + 1]!, seg[k + 5]! - seg[k + 2]!];
          const g = Math.hypot(ex, ey);
          look(c[0], c[1], c[2], g > 0 ? ex / g : 1, g > 0 ? ey / g : 0, Math.max(0, -ez / Math.max(1e-12, len)), t, all / parts / each);
          work += 200;
          const last = p === parts - 1 && q === each - 1;
          while (last || done < goal - 1e-9) {
            const go = last ? len - here : Math.min(len - here, goal - done);
            const [a, b] = [point(here), last || go >= len - here - 1e-12 ? ([seg[k + 3]!, seg[k + 4]!, seg[k + 5]!] as const) : point(here + go)];
            cut(a, b, t, i, false);
            done += go;
            here += go;
            if (here >= len - 1e-9) {
              if (k + 6 >= seg.length) break;
              k += 6;
              here = 0;
              len = lengthAt(k);
            }
          }
        }
        out.push([own, f0 + ((f1 - f0) * p) / parts, p === parts - 1 ? f1 : f0 + ((f1 - f0) * (p + 1)) / parts, all / parts, got.area, got.over, got.chip, got.chipOver, got.angle, got.depth, got.state, +line, run, got.skin, got.push, got.press, got.high]);
      }
    }
    walls.end();
    if (work > 200_000) {
      work = 0;
      yield i / m.count;
    }
  }
  const c = out.cols.map((v) => v.slice(0, out.n));
  return {
    count: out.n,
    move: Int32Array.from(c[0]!),
    from: c[1]!,
    to: c[2]!,
    len: c[3]!,
    area: c[4]!,
    over: c[5]!,
    chip: c[6]!,
    chipOver: c[7]!,
    angle: c[8]!,
    depth: c[9]!,
    state: Uint8Array.from(c[10]!),
    down: Uint8Array.from(c[11]!),
    run: Int32Array.from(c[12]!),
    skin: c[13]!,
    push: c[14]!,
    press: c[15]!,
    high: c[16]!,
    cell,
    size,
  };
}

/** 635차: 면마다 따로 잰 것을 이동의 차례로 잇는다(면마다 이동이 다르다). 칸과 토막의 길이는 가장 큰 것으로 */
export function joinBites(parts: readonly Bites[]): Bites {
  if (parts.length === 1) return parts[0]!;
  const count = parts.reduce((n, b) => n + b.count, 0);
  const out = { count, cell: 0, size: 0 } as Bites;
  const cols = ['move', 'from', 'to', 'len', 'area', 'over', 'chip', 'chipOver', 'angle', 'depth', 'high', 'skin', 'push', 'press', 'state', 'down', 'run'] as const;
  for (const k of cols) (out[k] as Float32Array) = new (parts[0]![k].constructor as Float32ArrayConstructor)(count);
  const at = parts.map(() => 0);
  let [run, was, last] = [0, -1, -1];
  for (let p = 0; p < count; p++) {
    let q = -1;
    for (const [k, b] of parts.entries()) if (at[k]! < b.count && (q < 0 || b.move[at[k]!]! < parts[q]!.move[at[q]!]!)) q = k;
    const b = parts[q]!;
    const i = at[q]!++;
    for (const k of cols) out[k][p] = b[k][i]!;
    if (q !== was || b.run[i] !== last) run++;
    [was, last, out.run[p]] = [q, b.run[i]!, run];
  }
  for (const b of parts) [out.cell, out.size] = [Math.max(out.cell, b.cell), Math.max(out.size, b.size)];
  return out;
}
