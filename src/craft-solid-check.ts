/**
 * 661차: 3D 모형에서 지은 글을 다시 읽은 이동이 모형을 파먹지 않는가, 어디에 얼마나 남는가(순수 셈). 길은 craft-solid.ts, 이 셈을 부르는 워커의 일은 craft-solid-job.ts.
 *
 * 1. **파먹는가**: 읽은 이동마다(급속도, 다른 가공의 이동도) 공구의 온 몸과 세모를 견준다(craft-reach.ts dig). 점을 찍어 보지 않고 이동 하나에서 가장 깊은 데를 좁혀 찾는다. 공구를 0.003 mm 가늘게, 0.003 mm 위로 본 것이 어느 세모에도 들지 않아야 한다.
 * 2. **높이로 한 번 더**: 소재를 깎아 보는 엔진(sim/engine.ts)이 남긴 높이가 모형의 윗면(sim/target.ts)보다 낮은 마디가 있나. 위의 셈과 식도 코드도 다르다. 벽의 가장자리에 걸친 마디는 둘레 아홉 마디의 가장 낮은 높이와 견준다.
 * 3. **남은 살**: 마디마다 남은 소재의 꼭대기에서 모형까지의 가장 가까운 거리. 위에서 본 높이의 차로 재면 벽 곁의 얇은 살이 벽의 높이만큼 두꺼워 보인다. 모형은 위에서 본 것이라 언더컷의 아래는 찬 것으로 본다.
 *    마디의 점까지만 재면 참보다 한 칸까지 두껍게 나온다(얇게 말하지 않는 쪽). 들어가지 못했다고 말할 데는 세모까지의 거리를 바로 잰다.
 *
 * **들어가지 못한 데**: 층을 아무리 얕게 나눠도 그 공구로는 걷을 수 없는 살이다. 공구가 내려갈 수 있는 모든 자리에 공구를 대었을 때 남는 높이를 성긴 마디에서 내고, 거기서 모형까지가 (남길 살 + 성긴 칸 둘)보다 멀면 그렇다고 본다.
 * 그래서 그 밖의 데에 남는 것은 (층의 깊이 + 남길 살 + 성긴 칸 둘)보다 두껍지 않다: 층이 더 남기는 높이는 층의 깊이까지이고, 모형까지의 거리는 높이보다 빨리 늘지 않는다. 이보다 두껍게 남은 데(내려갈 자리가 없어 비운 데)도 함께 센다.
 * 이어진 것끼리 묶어 가장 두꺼운 데와 자리를 준다.
 *
 * 일의 양: 이동 수 × 곁의 칸 + 두껍게 남은 마디 수 × (그 두께 ÷ 칸)² + 성긴 마디 수 × (공구 반지름 ÷ 성긴 칸)².
 */
import { NONE, Reach, grown, rise, wider, type Tip } from './craft-reach';
import { eachChord, type SimMoves } from './sim/engine';
import type { GridSpec } from './sim/grid';

export interface SolidSeeAsk {
  moves: SimMoves & { line: ArrayLike<number> };
  /** 이동마다 몇째 공구인가와 그 공구들의 밑 */
  tool: ArrayLike<number>;
  tips: readonly Tip[];
  /** 깎아 본 소재의 높이와 그 격자 */
  spec: GridSpec;
  left: Float32Array;
  /** 황삭이 내려간 가장 낮은 높이, 가장 깊은 층, 벽과 바닥에 남길 살 */
  floor: number;
  deep: number;
  leave: number;
  under: number;
  /** 황삭의 공구(벽과 바닥에 남길 살을 더해 굵게 보기 앞의 것) */
  rough: Tip;
  /** 662차: 면에 수직으로 남길 살을 지켜야 하는 토막(다듬기)마다 그 살. 없는 토막은 모형만 지킨다 */
  keep?: readonly (number | null)[];
  mm: number;
}
/** 공구가 들어가지 못해 남은 데: 가장 두꺼운 자리와 두께, 위에서 본 가장 큰 높이의 차, 위에서 본 넓이 */
export interface SolidLeft {
  x: number;
  y: number;
  z: number;
  thick: number;
  high: number;
  area: number;
}
export interface SolidRest {
  left: SolidLeft[];
  /** left가 아닌 데에 남을 수 있는 가장 두꺼운 살(셈으로 나온 한도)과, 재어 본 가장 두꺼운 것 */
  step: number;
  most: number;
  /** 위에서 본 그림: 마디마다 0 = 넣은 대로, 1 = 층의 계단, 2 = 들어가지 못함, 3 = 바닥 Z까지 걷은 데 */
  paint: { nx: number; ny: number; look: Uint8Array };
}
/** gouge 모형을 파먹음, keep 모형은 그대로지만 남길 살보다 얇게 깎음(662차), low 깎아 본 높이가 모형보다 낮음 */
export type SolidBad = { ok: false; fault: 'gouge' | 'keep' | 'low'; move: number; deep: number; x: number; y: number; z: number };
export type SolidSeen = { ok: true; rest: SolidRest } | SolidBad;

const SLICE = 60;
const HAIR = 0.003;
/** 들어가지 못한 데를 볼 성긴 격자의 긴 쪽의 칸 수 */
const COARSE = 200;

/** 1과 2: 읽은 이동이 모형을 파먹으면 그 자리(아니면 null) */
export function* seeGouge(reach: Reach, top: Float32Array, q: Pick<SolidSeeAsk, 'moves' | 'tool' | 'tips' | 'keep' | 'spec' | 'left' | 'mm'>): Generator<number, SolidBad | null> {
  const { moves: m, mm } = q;
  const hair = HAIR / mm;
  let end = performance.now() + SLICE;
  // ── 1. 읽은 이동이 모형을 파먹나 ──
  const thin = q.tips.map((t, k) => ((keep) => (keep == null ? { tip: wider(t, -hair), up: hair * (1 + t.slope) } : { tip: grown(t, keep - hair), up: hair - keep }))(q.keep?.[k]));
  let bad: SolidBad | null = null;
  // 남길 살보다 얇게 깎은 데를 찾았어도, 모형까지 파먹은 데가 있으면 그것을 말한다
  for (let i = 0; i < m.count && (bad as SolidBad | null)?.fault !== 'gouge'; i++) {
    const { tip, up } = thin[q.tool[i]!]!;
    eachChord(m, i, 1, hair / 2, (ax, ay, az, bx, by, bz) => {
      if ((bad as SolidBad | null)?.fault === 'gouge' || !Number.isFinite(ax + ay + az + bx + by + bz)) return;
      const hit = reach.dig(tip, ax, ay, az + up, bx, by, bz + up, true);
      if (!hit) return;
      // 하나라도 있으면 그 이동에서 가장 깊은 데를 말한다
      const w = reach.dig(tip, ax, ay, az + up, bx, by, bz + up)!;
      const at = (a: number, b: number): number => a + (b - a) * w.s;
      if (bad && w.deep + up <= hair / 2) return;
      bad = { ok: false, fault: w.deep + up > hair / 2 ? 'gouge' : 'keep', move: i, deep: w.deep + up > hair / 2 ? w.deep + up : w.deep, x: at(ax, bx), y: at(ay, by), z: at(az, bz) };
    });
    if (i % 64 === 63 && performance.now() > end) {
      yield (0.6 * i) / m.count;
      end = performance.now() + SLICE;
    }
  }
  if (bad) return bad;

  // ── 2. 깎아 본 높이와 모형의 윗면 ──
  const { nx, ny, dx, dy, x0, y0 } = q.spec;
  const { left } = q;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (left[k]! >= top[k]! - 2 * hair) continue;
      let low = Infinity;
      for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) low = Math.min(low, top[b * nx + a]!);
      if (left[k]! < low - 2 * hair) return { ok: false, fault: 'low', move: -1, deep: low - left[k]!, x: x0 + i * dx, y: y0 + j * dy, z: left[k]! };
    }
  return null;
}

export function* seeSolid(reach: Reach, top: Float32Array, q: SolidSeeAsk): Generator<number, SolidSeen> {
  const bad = yield* seeGouge(reach, top, q);
  if (bad) return bad;
  const { nx, ny, dx, dy, x0, y0 } = q.spec;
  const { left } = q;
  let end = performance.now() + SLICE;

  // ── 3. 남은 살 ──
  const cell = Math.max(dx, dy);
  const fine = q.leave + q.under + cell;
  // ── 공구가 들어가지 못한 데(성긴 마디에서) ──
  const every = Math.max(1, Math.ceil(Math.max(nx, ny) / COARSE));
  const [cx, cy] = [dx * every, dy * every];
  const lim = q.leave + q.under + 2 * Math.max(cx, cy);
  const step = q.deep + lim;
  const look = new Uint8Array(nx * ny);
  const thick = new Float32Array(nx * ny);
  /** 그 마디에서 남아야 하는 높이: 모형의 윗면이나, 황삭이 내려간 바닥 */
  const solid = (k: number): number => Math.max(top[k]!, q.floor);
  let most = 0;
  const narrow = yield* barred(reach, q, solid, every, lim);
  const offs = ringsOf(dx, dy, step + 64 * cell);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      let t = Math.max(0, left[k]! - solid(k));
      if (t > fine) {
        // 가까운 마디부터: 모형의 그 마디의 꼭대기까지의 거리
        for (let n = 0; n < offs.d.length; n++) {
          const d = offs.d[n]!;
          if (d >= t) break;
          const [a, b] = [i + offs.i[n]!, j + offs.j[n]!];
          if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
          const up = Math.max(0, left[k]! - solid(b * nx + a));
          if (up < t) t = Math.min(t, Math.sqrt(d * d + up * up));
          if (t <= fine) break;
        }
        // 칸보다 얇은 날개는 마디에 걸리지 않는다: 두껍다고 말하기 앞에 세모까지의 거리를 바로 잰다
        if (t > step || (t > fine && narrow(i, j))) t = reach.far(x0 + i * dx, y0 + j * dy, left[k]!, t);
      }
      thick[k] = t;
      if (t > step || (t > fine && narrow(i, j))) look[k] = 2;
      else {
        most = Math.max(most, t);
        look[k] = t > fine ? 1 : top[k]! < q.floor && left[k]! <= q.floor + fine ? 3 : 0;
      }
    }
    if (performance.now() > end) {
      yield 0.6 + (0.4 * j) / ny;
      end = performance.now() + SLICE;
    }
  }
  return { ok: true, rest: { left: clumps(look, thick, left, solid, q.spec), step, most, paint: { nx, ny, look } } };
}

/**
 * 그 마디가 공구로는 걷을 수 없는 살의 곁인가. 공구가 내려갈 수 있는 높이를 소재의 둘레까지 성긴 마디마다 내고(벽과 바닥에 남길 살을 더해), 그 자리들에 선 공구의 밑 가운데 가장 낮은 것이 그 마디에 남는 높이다.
 * 성긴 마디의 자리만 대어 보므로 참보다 한 칸 가까이 많이 남는 것으로 나온다: lim이 그만큼을 담는다
 */
function* barred(reach: Reach, q: SolidSeeAsk, solid: (k: number) => number, every: number, lim: number): Generator<number, (i: number, j: number) => boolean> {
  const { nx, ny, dx, dy, x0, y0 } = q.spec;
  const tip = wider(q.rough, q.leave);
  const [cx, cy] = [dx * every, dy * every];
  const [pi, pj] = [Math.ceil(tip.r / cx) + 1, Math.ceil(tip.r / cy) + 1];
  const [mx, my] = [Math.ceil(nx / every) + 1, Math.ceil(ny / every) + 1];
  const wide = mx + 2 * pi;
  const can = new Float64Array(wide * (my + 2 * pj));
  let end = performance.now() + SLICE;
  for (let j = 0; j < my + 2 * pj; j++) {
    for (let i = 0; i < wide; i++) can[j * wide + i] = Math.max(q.floor, reach.over(tip, x0 + (i - pi) * cx, y0 + (j - pj) * cy, NONE) + q.under);
    if (performance.now() > end) {
      yield 0.6;
      end = performance.now() + SLICE;
    }
  }
  const offs = ringsOf(cx, cy, q.rough.r);
  const far = offs.d.findIndex((d) => d >= q.rough.r);
  const count = far < 0 ? offs.d.length : far;
  const up = Float64Array.from(offs.d.subarray(0, count), (d) => rise(q.rough, d));
  const out = new Uint8Array(mx * my);
  for (let j = 0; j < my; j++) {
    for (let i = 0; i < mx; i++) {
      const o = (j + pj) * wide + i + pi;
      let low = can[o]!;
      for (let n = 0; n < count; n++) low = Math.min(low, can[o + offs.j[n]! * wide + offs.i[n]!]! + up[n]!);
      const over = low - solid(Math.min(ny - 1, j * every) * nx + Math.min(nx - 1, i * every));
      if (over > lim && reach.far(x0 + i * cx, y0 + j * cy, low, over) > lim) out[j * mx + i] = 1;
    }
    if (performance.now() > end) {
      yield 0.65;
      end = performance.now() + SLICE;
    }
  }
  return (i, j) => out[Math.round(j / every) * mx + Math.round(i / every)] === 1;
}
/** 가까운 것부터 늘어놓은 이웃 마디들(far까지) */
function ringsOf(dx: number, dy: number, far: number): { i: Int16Array; j: Int16Array; d: Float64Array } {
  const [a, b] = [Math.min(200, Math.ceil(far / dx)), Math.min(200, Math.ceil(far / dy))];
  const all: [number, number, number][] = [];
  for (let j = -b; j <= b; j++) for (let i = -a; i <= a; i++) if (i || j) all.push([i, j, Math.hypot(i * dx, j * dy)]);
  all.sort((p, q) => p[2] - q[2]);
  return { i: Int16Array.from(all, (p) => p[0]), j: Int16Array.from(all, (p) => p[1]), d: Float64Array.from(all, (p) => p[2]) };
}
/** 들어가지 못한 마디들을 이어진 것끼리 묶는다. 두꺼운 것부터. 일의 양: 마디 수 */
export function clumps(look: Uint8Array, thick: Float32Array, left: Float32Array, solid: (k: number) => number, { nx, ny, dx, dy, x0, y0 }: GridSpec): SolidLeft[] {
  const seen = new Uint8Array(look.length);
  const out: SolidLeft[] = [];
  for (let k0 = 0; k0 < look.length; k0++) {
    if (look[k0] !== 2 || seen[k0]) continue;
    const go = [k0];
    seen[k0] = 1;
    const own: SolidLeft = { x: 0, y: 0, z: 0, thick: 0, high: 0, area: 0 };
    while (go.length) {
      const k = go.pop()!;
      const [i, j] = [k % nx, Math.floor(k / nx)];
      own.area += dx * dy;
      own.high = Math.max(own.high, left[k]! - solid(k));
      if (thick[k]! > own.thick) [own.thick, own.x, own.y, own.z] = [thick[k]!, x0 + i * dx, y0 + j * dy, left[k]!];
      for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++)
        for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) {
          const n = b * nx + a;
          if (look[n] !== 2 || seen[n]) continue;
          seen[n] = 1;
          go.push(n);
        }
    }
    out.push(own);
  }
  return out.sort((a, b) => b.thick - a.thick);
}

/** 곧게만 내려가는 이송(몇째 이동): 공구의 밑에 살이 있으면 날이 없는 가운데로 누른다. 그 이동 앞까지 깎은 높이에서 공구가 닿을 데를 본다(craft-check.ts) */
export function pressed(tip: Tip, { nx, ny, dx, dy, x0, y0 }: GridSpec, h: Float32Array, x: number, y: number, z: number, tol: number): boolean {
  const r = tip.r - Math.max(dx, dy);
  if (r <= 0) return false;
  for (let j = Math.max(0, Math.ceil((y - r - y0) / dy)); j <= Math.min(ny - 1, Math.floor((y + r - y0) / dy)); j++)
    for (let i = Math.max(0, Math.ceil((x - r - x0) / dx)); i <= Math.min(nx - 1, Math.floor((x + r - x0) / dx)); i++) {
      const d = Math.hypot(x0 + i * dx - x, y0 + j * dy - y);
      if (d < r && h[j * nx + i]! > z + rise(tip, d) + tol) return true;
    }
  return false;
}
