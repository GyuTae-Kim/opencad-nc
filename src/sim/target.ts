/**
 * 591차: 목표 모양(STL)을 깎은 모양 견주기(shape.ts)의 한쪽으로 — 파일 읽기, 삼각형을 위에서 본 높이로, 살핌 점을 놓을 자리(순수 셈, 워커와 시험이 쓴다).
 *
 * 꼴: 이진(머리글 80바이트 · 삼각형 수 · 삼각형마다 50바이트)은 파일 크기가 수와 맞는지로 알아본다 — 머리글이 「solid」로 시작하는 이진이 흔하다. 글은 solid로 시작하고 facet이 있는 것.
 * 삼각형에 적힌 법선은 쓰지 않는다. 방향(꼭짓점의 차례)은 위에서 보이지 않는 면을 가릴 때만 쓰고, 통째로 뒤집혔으면 부피의 부호로 안다.
 *
 * 높이: 칸마다 그 자리에 놓인 삼각형 가운데 가장 높은 것. 덮은 삼각형이 없으면 소재 바닥(뚫린 곳 · 부품의 둘레 밖). 옆으로 T/2 안의 가장 높은 값과 가장 낮은 값(위 · 아래 띠)은
 * 반지름 T/2인 원을 담는 정팔각형의 꼭짓점과 가운데, 아홉 자리에서 잰 것으로 정한다 — 평평한 바닥과 벽에서는 정확히 T, 비탈에서는 법선 거리로 T의 1.3배까지 너그럽다.
 * 이웃한 삼각형이 나눠 쓰는 모서리는 늘 같은 차례로 셈해 같은 값이 나온다(틈으로 새는 점이 없다).
 *
 * 595차: 3MF(threemf.ts)와 OBJ(target-read.ts)도 같은 Stl 꼴로 읽어 그 뒤는 모두 이 파일의 셈을 쓴다. 파일이 말한 단위 · 부품 · 읽지 않은 것은 Stl.file에 담는다.
 *
 * 일의 크기: 삼각형 수 n, 삼각형들이 덮은 마디의 합 A일 때 O(n + A) 아홉 번. 삼각형마다 닿는 줄과 그 줄의 x 구간만 본다. 기억은 파일 바이트 그대로(글이면 삼각형마다 36바이트).
 */
import type { GridSpec } from './grid';
import type { Points } from './shape';

/** 목표 모양 파일의 길이 단위(앞의 것은 3MF가 적는 여섯 가지) */
export type TargetUnit = 'mm' | 'inch' | 'cm' | 'm' | 'micron' | 'ft';

/** 부품 하나의 삼각형 구간 */
export interface TargetPart {
  name: string;
  start: number;
  count: number;
}

/** 595차: 3MF · OBJ가 말한 것(STL에는 없다) */
interface TargetFile {
  kind: '3mf' | 'obj';
  /** 적힌 단위(OBJ에는 없다) */
  unit: TargetUnit | null;
  /** 부품이 둘 이상일 때만 */
  parts: TargetPart[];
  /** 가리키는 물체를 찾지 못했거나 변환을 읽지 못해 뺀 것 */
  lost: number;
  /** 부품이 아니라 뺀 것(3D 프린터의 지지대 등) */
  spare: number;
  /** 읽지 않은 자유 곡면(OBJ) */
  curves: number;
  /** 모양을 바꾸는데 읽지 않은 확장(3MF)의 이름 */
  unread: string[];
}

export interface Stl {
  count: number;
  /** 삼각형 i의 꼭짓점 셋을 파일의 수 그대로 */
  at(i: number, out: Float64Array): void;
  text: boolean;
  /** 적힌 수만큼 없거나 끝맺지 않았다 */
  cut: boolean;
  /** 꼭짓점 셋을 다 읽지 못한 것 */
  bad: number;
  /** 이 앱이 저장한 「깎은 모양 STL」의 머리글이면 그 단위 */
  own: 'mm' | 'inch' | null;
  file?: TargetFile;
}

/** 늘어나는 수의 줄 */
export class Grow<T extends Float64Array | Uint32Array> {
  n = 0;
  constructor(public a: T) {}
  push(v: number): void {
    if (this.n === this.a.length) {
      const wide = new (this.a.constructor as new (n: number) => T)(this.n * 2);
      wide.set(this.a);
      this.a = wide;
    }
    this.a[this.n++] = v;
  }
}

const HEAD = 84;
const FACET = 50;
export const NOT_TARGET = 'STL·3MF·OBJ 파일이 아니거나 삼각형이 없습니다';
const OWN = /^OpenCAD NC viewer - stock\b.*\((mm|inch)\)/;

export function readStl(data: ArrayBuffer): Stl {
  const v = new DataView(data);
  const have = Math.max(0, Math.floor((data.byteLength - HEAD) / FACET));
  const said = data.byteLength >= HEAD ? v.getUint32(80, true) : 0;
  if (data.byteLength !== HEAD + said * FACET || !said) {
    const start = new TextDecoder().decode(new Uint8Array(data, 0, Math.min(4096, data.byteLength)));
    if (/^\s*solid\b/i.test(start) && /\s(facet|endsolid)\b/i.test(start)) return readText(new Uint8Array(data));
  }
  const cut = !said || said > have;
  const count = cut ? have : said;
  // 크기와 안 맞는 수가 1억 3천만(6.7 GB)을 넘으면 잘린 STL이 아니라 다른 파일이다(글 파일이면 이 네 바이트가 글자라 늘 이보다 크다)
  if (!count || (cut && said >= 2 ** 27)) throw new Error(NOT_TARGET);
  const own = OWN.exec(String.fromCharCode(...new Uint8Array(data, 0, 80)));
  return {
    count,
    // -0은 0으로(같은 꼭짓점은 같은 비트로)
    at: (i, out) => {
      for (let k = 0, o = HEAD + i * FACET + 12; k < 9; k++, o += 4) out[k] = v.getFloat32(o, true) + 0;
    },
    text: false,
    cut,
    bad: 0,
    own: own ? (own[1] as 'mm' | 'inch') : null,
  };
}

function readText(b: Uint8Array): Stl {
  let xyz = new Float32Array(9 * 1024);
  let count = 0;
  let bad = 0;
  const one = new Float64Array(9);
  /** 이 삼각형에서 읽은 수(−1 = 삼각형 밖), 꼭짓점의 남은 수 */
  let [n, left] = [-1, 0];
  let ended = false;
  const close = (): void => {
    if (n < 0) return;
    if (n !== 9) bad++;
    else {
      if (count * 9 === xyz.length) {
        const wide = new Float32Array(xyz.length * 2);
        wide.set(xyz);
        xyz = wide;
      }
      xyz.set(one, count++ * 9);
    }
    n = -1;
  };
  for (let i = 0; i < b.length; ) {
    while (i < b.length && b[i]! <= 32) i++;
    const s = i;
    while (i < b.length && b[i]! > 32) i++;
    if (i === s) break;
    if (left) {
      const x = Number(String.fromCharCode(...b.subarray(s, Math.min(i, s + 64))));
      if (n >= 0 && n < 9) one[n] = x;
      n++;
      left--;
      continue;
    }
    // 낱말은 처음 글자와 길이로 가른다(vertex · facet · endfacet · solid · endsolid)
    const c = b[s]! | 32;
    const len = i - s;
    if (c === 118 && len === 6) {
      if (n >= 0) left = 3;
    } else if (c === 102 && len === 5) {
      close();
      n = 0;
      ended = false;
    } else if (c === 101 && len === 8) {
      close();
      if ((b[s + 3]! | 32) === 115) {
        ended = true;
        while (i < b.length && b[i] !== 10 && b[i] !== 13) i++;
      }
    } else if (c === 115 && len === 5) while (i < b.length && b[i] !== 10 && b[i] !== 13) i++;
  }
  const cut = !ended || n >= 0;
  if (n >= 0) bad++;
  if (!count) throw new Error(NOT_TARGET);
  return {
    count,
    at: (i, out) => {
      for (let k = 0; k < 9; k++) out[k] = xyz[i * 9 + k]! + 0;
    },
    text: true,
    cut,
    bad,
    own: null,
  };
}

/** 이 앱이 저장한 STL의 격자(돌린 뒤 파일의 단위) */
interface StlLattice {
  x0: number;
  y0: number;
  dx: number;
  dy: number;
  nx: number;
  ny: number;
}

/** 파일을 한 번 훑어 안 것 */
export interface StlLook {
  count: number;
  /** 읽지 못했거나 수가 아닌 값이 든 삼각형 */
  bad: number;
  cut: boolean;
  /** 모서리마다 삼각형이 짝을 이룬다 */
  closed: boolean;
  /** 이웃끼리 방향이 맞고 겹친 삼각형이 없다 */
  matched: boolean;
  /** 돌린 뒤의 상자(파일의 단위) */
  min: number[];
  max: number[];
  /** 아래를 보는 면이 가장 낮은 곳에서 얼마나 위까지 있나(평평한 밑면뿐이면 0) */
  under: number;
  own: 'mm' | 'inch' | null;
  lattice: StlLattice | null;
  file?: TargetFile;
  /** 592차: 더한 프로그램마다 그 면으로 돌린 뒤의 상자(파일의 단위) */
  more?: { min: number[]; max: number[] }[];
}

/** 벽을 세로로 보는 기울기(수평 성분에 대한 수직 성분) */
const UPRIGHT = 1e-4;

/** turn = 장면 → 면의 회전(3 × 3, 없으면 그대로) */
export function lookStl(stl: Stl, turn: ArrayLike<number> | null, maxNodes: number): StlLook {
  const m = new Float64Array([...(turn ? Array.from(turn).slice(0, 9) : [1, 0, 0, 0, 1, 0, 0, 0, 1]), 0, 0, 0]);
  const t = new Float64Array(9);
  const raw = new Float64Array(9);
  const bits = new Uint32Array(new Float32Array(9).buffer);
  const f32 = new Float32Array(bits.buffer);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let bad = stl.bad;
  // 모서리(방향 없는)의 해시: 모두 짝을 이루면 xor가 0, 방향까지 짝을 이루면 부호를 붙인 합이 0
  const xor = [0, 0];
  const sum = [0, 0];
  const point = (k: number, s: number): number => {
    let h = s;
    for (let a = 0; a < 3; a++) {
      h = Math.imul(h ^ bits[k * 3 + a]!, 0xcc9e2d51);
      h = Math.imul((h << 15) | (h >>> 17), 0x1b873593);
    }
    return h ^ (h >>> 16);
  };
  let six = 0;
  const from = [NaN, 0, 0];
  const facing = [-Infinity, -Infinity];
  const legs: [number[], number[]] = [[], []];
  const step = Math.max(1, Math.floor(stl.count / 200_000));
  for (let i = 0; i < stl.count; i++) {
    stl.at(i, raw);
    if (!place(raw, m, t)) {
      bad++;
      continue;
    }
    f32.set(raw);
    for (let k = 0; k < 9; k++) {
      const a = k % 3;
      if (t[k]! < min[a]!) min[a] = t[k]!;
      if (t[k]! > max[a]!) max[a] = t[k]!;
    }
    const h = [point(0, 1), point(1, 1), point(2, 1)];
    const g = [point(0, 7), point(1, 7), point(2, 7)];
    for (let k = 0; k < 3; k++) {
      const n = (k + 1) % 3;
      if (h[k] === h[n] && g[k] === g[n]) continue;
      const up = h[k] !== h[n] ? h[k]! < h[n]! : g[k]! < g[n]!;
      const [p, q] = up ? [k, n] : [n, k];
      const e0 = Math.imul(h[p]! ^ Math.imul(h[q]!, 0x9e3779b1), 0x85ebca6b);
      const e1 = Math.imul(g[p]! ^ Math.imul(g[q]!, 0xc2b2ae35), 0x27d4eb2f);
      const [w0, w1] = [e0 ^ (e0 >>> 15), e1 ^ (e1 >>> 13)];
      xor[0]! ^= w0;
      xor[1]! ^= w1;
      sum[0] = (sum[0]! + (up ? w0 : -w0)) | 0;
      sum[1] = (sum[1]! + (up ? w1 : -w1)) | 0;
    }
    if (from[0] !== from[0]) from.splice(0, 3, t[0]!, t[1]!, t[2]!);
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = Array.from(t, (v, k) => v - from[k % 3]!) as [number, number, number, number, number, number, number, number, number];
    const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    six += ax * nx + ay * ny + az * nz;
    if (Math.abs(nz) > UPRIGHT * Math.hypot(nx, ny)) {
      const s = nz > 0 ? 0 : 1;
      facing[s] = Math.max(facing[s]!, t[2]!, t[5]!, t[8]!);
      // 격자의 삼각형은 두 변이 축과 나란하고 그 길이가 한 칸이다
      if (stl.own && i % step === 0) {
        const eps = 4e-6 * Math.max(Math.abs(t[0]!), Math.abs(t[1]!), 1e-6);
        const [lx, ly] = [span3(t, 0, eps), span3(t, 1, eps)];
        if (lx && ly) (legs[0].push(lx), legs[1].push(ly));
      }
    }
  }
  if (bad >= stl.count + stl.bad) throw new Error(NOT_TARGET);
  const down = facing[six < 0 ? 0 : 1]!;
  const lattice = legs[0].length ? latticeOf(legs, min, max, maxNodes) : null;
  return { count: stl.count + stl.bad, bad, cut: stl.cut, closed: !xor[0] && !xor[1], matched: !sum[0] && !sum[1], min, max, under: Math.max(0, down - min[2]!), own: stl.own, lattice, ...(stl.file ? { file: stl.file } : {}) };
}

/** 축 a의 값이 딱 둘이면 그 사이(아니면 0) */
function span3(t: Float64Array, a: number, eps: number): number {
  const [p, q, r] = [t[a]!, t[a + 3]!, t[a + 6]!];
  const w = Math.max(p, q, r) - Math.min(p, q, r);
  const same = (Math.abs(p - q) < eps ? 1 : 0) + (Math.abs(q - r) < eps ? 1 : 0) + (Math.abs(r - p) < eps ? 1 : 0);
  return same === 1 && w > 4 * eps ? w : 0;
}

function latticeOf(legs: readonly number[][], min: readonly number[], max: readonly number[], maxNodes: number): StlLattice | null {
  const [cx, cy] = legs.map((l, a) => Math.round((max[a]! - min[a]!) / l.sort((p, q) => p - q)[l.length >> 1]!)) as [number, number];
  if (cx < 1 || cy < 1 || (cx + 1) * (cy + 1) > maxNodes) return null;
  return { x0: min[0]!, y0: min[1]!, dx: (max[0]! - min[0]!) / cx, dy: (max[1]! - min[1]!) / cy, nx: cx + 1, ny: cy + 1 };
}

/** 삼각형을 m(3 × 3과 이동)으로 옮긴다. 수가 아닌 값이 있으면 거짓 */
function place(raw: Float64Array, m: Float64Array, out: Float64Array): boolean {
  let s = 0;
  for (let k = 0; k < 9; k += 3) {
    const [x, y, z] = [raw[k]!, raw[k + 1]!, raw[k + 2]!];
    out[k] = m[0]! * x + m[1]! * y + m[2]! * z + m[9]!;
    out[k + 1] = m[3]! * x + m[4]! * y + m[5]! * z + m[10]!;
    out[k + 2] = m[6]! * x + m[7]! * y + m[8]! * z + m[11]!;
    s += out[k]! + out[k + 1]! + out[k + 2]!;
  }
  return Number.isFinite(s);
}

/** 견줄 목표: 파일의 삼각형과, 격자의 좌표로 옮기는 변환 */
export interface Goal {
  stl: Stl;
  m: Float64Array;
}

/** 쉬는 사이(ms) */
const SLICE = 80;

/** 삼각형마다(격자의 좌표로). 쉴 때마다 한 비율(0~1)을 준다 */
export function* eachTriangle(goal: Goal, run: (t: Float64Array) => void): Generator<number> {
  const raw = new Float64Array(9);
  const t = new Float64Array(9);
  let end = performance.now() + SLICE;
  for (let i = 0; i < goal.stl.count; i++) {
    goal.stl.at(i, raw);
    if (place(raw, goal.m, t)) run(t);
    if (i % 512 === 511 && performance.now() > end) {
      yield i / goal.stl.count;
      end = performance.now() + SLICE;
    }
  }
}

/** 높이 y의 가로줄이 삼각형을 지나는 x 구간(닿지 않으면 lo > hi) */
const cross = { lo: 0, hi: 0 };
function crossAt(t: Float64Array, y: number): void {
  cross.lo = Infinity;
  cross.hi = -Infinity;
  for (let k = 0; k < 9; k += 3) {
    const n = (k + 3) % 9;
    // 두 삼각형이 나눠 쓰는 모서리는 어느 쪽에서 보든 같은 차례로
    const back = t[k + 1]! > t[n + 1]! || (t[k + 1] === t[n + 1] && t[k]! > t[n]!);
    const [p, q] = back ? [n, k] : [k, n];
    const [py, qy] = [t[p + 1]!, t[q + 1]!];
    if (y < py || y > qy) continue;
    const x = y === qy ? t[q]! : t[p]! + ((y - py) * (t[q]! - t[p]!)) / (qy - py);
    if (x < cross.lo) cross.lo = x;
    if (x > cross.hi) cross.hi = x;
    if (py === qy && t[p]! < cross.lo) cross.lo = t[p]!;
  }
}

/** 삼각형의 평면: z = z0 + gx·x + gy·y. 위에서 보면 선인 것(벽)은 거짓 */
const plane = { ax: 0, ay: 0, z: 0, gx: 0, gy: 0, lo: 0, hi: 0, up: true };
function planeOf(t: Float64Array): boolean {
  const [ax, ay, az] = [t[0]!, t[1]!, t[2]!];
  const [ux, uy, uz, vx, vy, vz] = [t[3]! - ax, t[4]! - ay, t[5]! - az, t[6]! - ax, t[7]! - ay, t[8]! - az];
  const det = ux * vy - uy * vx;
  if (Math.abs(det) <= 1e-12 * Math.max(ux * ux + uy * uy, vx * vx + vy * vy)) return false;
  plane.up = det > 0;
  plane.ax = ax;
  plane.ay = ay;
  plane.z = az;
  plane.gx = (uz * vy - vz * uy) / det;
  plane.gy = (vz * ux - uz * vx) / det;
  plane.lo = Math.min(az, t[5]!, t[8]!);
  plane.hi = Math.max(az, t[5]!, t[8]!);
  return true;
}
const heightAt = (x: number, y: number): number => Math.max(plane.lo, Math.min(plane.hi, plane.z + plane.gx * (x - plane.ax) + plane.gy * (y - plane.ay)));

/** 마디마다 (ox, oy)만큼 떨어진 자리의 높이. 소재 밖으로 나간 자리는 소재의 가장자리에서 잰다(부품이 소재 끝까지인 곳) */
export function* nodeHeights(goal: Goal, spec: GridSpec, ox: number, oy: number, h: Float32Array): Generator<number> {
  h.fill(spec.bottom);
  const line = (n: number, at: number, d: number, o: number): Float64Array => Float64Array.from({ length: n }, (_, i) => Math.max(at, Math.min(at + (n - 1) * d, at + i * d + o)));
  const X = line(spec.nx, spec.x0, spec.dx, ox);
  const Y = line(spec.ny, spec.y0, spec.dy, oy);
  /** v보다 작지 않은 첫 번호 */
  const first = (at: Float64Array, v: number, a: number, d: number, o: number): number => {
    let i = Math.max(0, Math.min(at.length, Math.ceil((v - a - o) / d)));
    while (i > 0 && at[i - 1]! >= v) i--;
    while (i < at.length && at[i]! < v) i++;
    return i;
  };
  yield* eachTriangle(goal, (t) => {
    if (!planeOf(t) || plane.hi <= spec.bottom) return;
    const y1 = Math.max(t[1]!, t[4]!, t[7]!);
    for (let j = first(Y, Math.min(t[1]!, t[4]!, t[7]!), spec.y0, spec.dy, oy); j < spec.ny && Y[j]! <= y1; j++) {
      const y = Y[j]!;
      crossAt(t, y);
      const { lo, hi } = cross;
      for (let i = first(X, lo, spec.x0, spec.dx, ox), k = j * spec.nx + i; i < spec.nx && X[i]! <= hi; i++, k++) {
        const z = Math.min(spec.top, heightAt(X[i]!, y));
        if (z > h[k]!) h[k] = z;
      }
    }
  });
}

/** 꼭짓점이 마디에 놓인 STL(이 앱이 저장한 것): 마디마다 그 자리의 꼭짓점 가운데 가장 높은 것으로 올린다 */
export function* nodeVertices(goal: Goal, spec: GridSpec, h: Float32Array): Generator<number> {
  yield* eachTriangle(goal, (t) => {
    for (let k = 0; k < 9; k += 3) {
      const [u, v] = [(t[k]! - spec.x0) / spec.dx, (t[k + 1]! - spec.y0) / spec.dy];
      const [i, j] = [Math.round(u), Math.round(v)];
      if (Math.abs(u - i) > 0.01 || Math.abs(v - j) > 0.01 || i < 0 || j < 0 || i >= spec.nx || j >= spec.ny) continue;
      const z = Math.min(spec.top, t[k + 2]!);
      if (z > h[j * spec.nx + i]!) h[j * spec.nx + i] = z;
    }
  });
}

/** 위에서 본 삼각형의 상자 */
const span = { xa: 0, xb: 0, ya: 0, yb: 0 };
const within = (x: number, y: number): boolean => y >= span.ya && y <= span.yb && x >= span.xa && x <= span.xb;

/** 삼각형마다(keep이 참인 것), 그 둘레 R 안에 걸린 묶음의 점마다 */
export function* overPoints(goal: Goal, pts: Points, R: number, keep: () => boolean, run: (i: number, t: Float64Array) => void): Generator<number> {
  const { spec } = pts;
  if (!pts.count) return;
  const [x0, y0, x1, y1] = [spec.x0, spec.y0, spec.x0 + (spec.nx - 1) * spec.dx, spec.y0 + (spec.ny - 1) * spec.dy];
  yield* eachTriangle(goal, (t) => {
    if (!planeOf(t) || !keep()) return;
    const [ya, yb] = [(span.ya = Math.min(t[1]!, t[4]!, t[7]!)), (span.yb = Math.max(t[1]!, t[4]!, t[7]!))];
    span.xa = Math.min(t[0]!, t[3]!, t[6]!);
    span.xb = Math.max(t[0]!, t[3]!, t[6]!);
    if (span.xa > x1 + R || span.xb < x0 - R || ya > y1 + R || yb < y0 - R) return;
    const j1 = pts.row(yb + R);
    for (let j = pts.row(ya - R); j <= j1; j++) {
      // 이 줄의 묶음들에 닿는 토막의 x 구간: 줄의 위아래 끝과 그 사이의 꼭짓점에서
      const [p, q] = [Math.max(ya, y0 + j * pts.py - R), Math.min(yb, y0 + (j + 1) * pts.py + R)];
      if (p > q) continue;
      crossAt(t, p);
      let { lo, hi } = cross;
      crossAt(t, q);
      lo = Math.min(lo, cross.lo);
      hi = Math.max(hi, cross.hi);
      for (let k = 0; k < 9; k += 3)
        if (t[k + 1]! >= p && t[k + 1]! <= q) {
          lo = Math.min(lo, t[k]!);
          hi = Math.max(hi, t[k]!);
        }
      const c1 = pts.col(hi + R);
      for (let c = pts.col(lo - R); c <= c1; c++) for (let i = pts.start[j * pts.nx + c]!; i < pts.start[j * pts.nx + c + 1]!; i++) run(i, t);
    }
  });
}

/** 흩은 점마다 (ox, oy)만큼 떨어진 자리의 높이 */
export function* pointHeights(goal: Goal, pts: Points, ox: number, oy: number, z: Float32Array): Generator<number> {
  const { spec } = pts;
  z.fill(spec.bottom);
  const [x1, y1] = [spec.x0 + (spec.nx - 1) * spec.dx, spec.y0 + (spec.ny - 1) * spec.dy];
  yield* overPoints(goal, pts, Math.max(Math.abs(ox), Math.abs(oy)), () => plane.hi > spec.bottom, (i, t) => {
    if (z[i]! >= Math.min(spec.top, plane.hi)) return;
    const y = Math.max(spec.y0, Math.min(y1, pts.y[i]! + oy));
    const x = Math.max(spec.x0, Math.min(x1, pts.x[i]! + ox));
    if (!within(x, y)) return;
    crossAt(t, y);
    if (x < cross.lo || x > cross.hi) return;
    const v = Math.min(spec.top, heightAt(x, y));
    if (v > z[i]!) z[i] = v;
  });
}

/** 600차: 흩은 점마다 자리들(at)에서 잰 높이의 가장 높은 값과 가장 낮은 값을 한 번 훑어 up · low에 넓힌다. pointHeights를 자리마다 부른 것과 같은 값이다(점마다 자리 수만큼 기억하므로 점을 나눠 부른다) */
export function* pointRing(goal: Goal, pts: Points, at: readonly (readonly [number, number])[], up: Float32Array, low: Float32Array): Generator<number> {
  const { spec } = pts;
  const m = at.length;
  const z = new Float32Array(pts.count * m).fill(spec.bottom);
  const [x1, y1] = [spec.x0 + (spec.nx - 1) * spec.dx, spec.y0 + (spec.ny - 1) * spec.dy];
  const R = at.reduce((r, [ox, oy]) => Math.max(r, Math.abs(ox), Math.abs(oy)), 0);
  yield* overPoints(goal, pts, R, () => plane.hi > spec.bottom, (i, t) => {
    const high = Math.min(spec.top, plane.hi);
    for (let k = 0; k < m; k++) {
      if (z[i * m + k]! >= high) continue;
      const y = Math.max(spec.y0, Math.min(y1, pts.y[i]! + at[k]![1]));
      const x = Math.max(spec.x0, Math.min(x1, pts.x[i]! + at[k]![0]));
      if (!within(x, y)) continue;
      crossAt(t, y);
      if (x < cross.lo || x > cross.hi) continue;
      const v = Math.min(spec.top, heightAt(x, y));
      if (v > z[i * m + k]!) z[i * m + k] = v;
    }
  });
  for (let i = 0; i < pts.count; i++)
    for (let k = i * m; k < (i + 1) * m; k++) {
      if (z[k]! > up[i]!) up[i] = z[k]!;
      if (z[k]! < low[i]!) low[i] = z[k]!;
    }
}

/**
 * 592차: 점마다 (ox, oy)만큼 떨어진 자리의 세로줄에서 부품 속의 빈 높이(면이 모두 맞물린 STL만). 가장 높은 면과 가장 낮은 면의 사이에서 살의 두께(위를 보는 면의 높이 합 − 아래를 보는 면의 높이 합)를 뺀다 —
 * 닿기만 한 덩어리는 0, 서로 파고든 덩어리는 음수다. 이웃한 삼각형이 나눠 쓰는 모서리의 점은 한쪽에서만 센다(아래 · 왼쪽 끝은 들고 위 · 오른쪽 끝은 뺀 구간)
 */
export function* pointVoids(goal: Goal, pts: Points, ox: number, oy: number, out: Float64Array): Generator<number> {
  const [hi, lo] = [new Float64Array(pts.count).fill(-Infinity), new Float64Array(pts.count).fill(Infinity)];
  out.fill(0);
  yield* pointLayers(goal, pts, ox, oy, (i, z, up) => {
    out[i] = out[i]! + (up ? z : -z);
    if (z > hi[i]!) hi[i] = z;
    if (z < lo[i]!) lo[i] = z;
  });
  // 통째로 뒤집힌 STL은 합의 부호가 거꾸로다
  for (let i = 0; i < pts.count; i++) out[i] = hi[i]! < lo[i]! ? 0 : hi[i]! - lo[i]! - Math.abs(out[i]!);
}

/** 599차: 점마다 (ox, oy)만큼 떨어진 자리의 세로줄이 만나는 면의 높이와, 그 면이 위를 보는지. 이웃한 삼각형이 나눠 쓰는 모서리에서는 한쪽만 */
export function* pointLayers(goal: Goal, pts: Points, ox: number, oy: number, run: (i: number, z: number, up: boolean) => void): Generator<number> {
  yield* overPoints(goal, pts, Math.max(Math.abs(ox), Math.abs(oy)), () => true, (i, t) => {
    const [x, y] = [pts.x[i]! + ox, pts.y[i]! + oy];
    if (!within(x, y)) return;
    let [a, b] = [Infinity, -Infinity];
    for (let k = 0; k < 9; k += 3) {
      const n = (k + 3) % 9;
      const [p, q] = t[k + 1]! > t[n + 1]! ? [n, k] : [k, n];
      if (y < t[p + 1]! || y >= t[q + 1]!) continue;
      const v = t[p]! + ((y - t[p + 1]!) * (t[q]! - t[p]!)) / (t[q + 1]! - t[p + 1]!);
      if (v < a) a = v;
      if (v > b) b = v;
    }
    if (!(x >= a && x < b)) return;
    run(i, heightAt(x, y), plane.up);
  });
}

/**
 * 595차: 한 변 gap인 칸과 갈래마다 점 하나. 삼각형이 어느 차례로 오든, 어느 꼭짓점부터 적혔든 같은 점이 남는다 — rank가 작은 것, 그다음 왼쪽, 그다음 아래. 소재 밖의 점은 받지 않는다.
 * 전에는 먼저 온 점이 남아, 같은 부품을 삼각형의 차례만 바꿔 저장해도 적는 자리와 부피의 끝자리가 달랐다
 */
class OnePerCell {
  private readonly at = new Map<number, number>();
  private readonly v = new Grow(new Float64Array(3072));
  constructor(
    private readonly spec: GridSpec,
    private readonly gap: number,
  ) {}
  add(x: number, y: number, kind: number, rank: number): void {
    const { spec, gap } = this;
    const [u, w] = [x - spec.x0, y - spec.y0];
    if (!(u >= 0 && w >= 0 && u <= (spec.nx - 1) * spec.dx && w <= (spec.ny - 1) * spec.dy)) return;
    // 끝자리의 반올림으로 칸이 바뀌지 않게
    const key = (Math.floor(w / gap + 1e-6) * 2 ** 24 + Math.floor(u / gap + 1e-6)) * 128 + kind;
    const k = this.at.get(key);
    if (k === undefined) {
      this.at.set(key, this.v.n);
      for (const n of [x, y, rank]) this.v.push(n);
      return;
    }
    const a = this.v.a;
    const d = rank - a[k + 2]! || near(x - a[k]!, gap) || near(y - a[k + 1]!, gap);
    if (d < 0) [a[k], a[k + 1], a[k + 2]] = [x, y, rank];
  }
  /** 칸의 차례대로 */
  each(put: (x: number, y: number, kind: number) => void): void {
    for (const key of Float64Array.from(this.at.keys()).sort()) {
      const k = this.at.get(key)!;
      put(this.v.a[k]!, this.v.a[k + 1]!, key % 128);
    }
  }
}
const near = (d: number, gap: number): number => (Math.abs(d) < gap * 1e-6 ? 0 : d);

/** 위나 아래를 보는 삼각형의 가운데(칸마다 높이를 서른둘로 나눈 켜에 하나씩만 — 아주 잔 삼각형이 몰려도 점의 수가 넘치지 않는다) */
export function* midPoints(goal: Goal, spec: GridSpec, put: (x: number, y: number) => void): Generator<number> {
  const pick = new OnePerCell(spec, Math.max(spec.dx, spec.dy));
  yield* eachTriangle(goal, (t) => {
    if (!planeOf(t)) return;
    const [x, y, z] = [(t[0]! + t[3]! + t[6]!) / 3, (t[1]! + t[4]! + t[7]!) / 3, (t[2]! + t[5]! + t[8]!) / 3];
    pick.add(x, y, Math.max(0, Math.min(32, Math.floor(((z - spec.bottom) * 32) / (spec.top - spec.bottom) + 1e-6))) * 2 + (plane.up ? 1 : 0), 0);
  });
  pick.each(put);
}

/** 592차: 다른 쪽으로 돌려서 본 상자(파일의 단위) */
export function boxOf(stl: Stl, turn: ArrayLike<number>): { min: number[]; max: number[] } {
  const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  const all = eachTriangle({ stl, m: Float64Array.from([...Array.from(turn).slice(0, 9), 0, 0, 0]) }, (t) => {
    for (let k = 0; k < 9; k++) {
      min[k % 3] = Math.min(min[k % 3]!, t[k]!);
      max[k % 3] = Math.max(max[k % 3]!, t[k]!);
    }
  });
  while (!all.next().done);
  return { min, max };
}

/** 위 · 아래 띠를 재는 자리: 가운데와, 반지름 e인 원을 담는 정팔각형의 꼭짓점 */
export const ringOf = (e: number): [number, number][] => [[0, 0], ...Array.from({ length: 8 }, (_, k): [number, number] => [(e * Math.cos((k * Math.PI) / 4)) / Math.cos(Math.PI / 8), (e * Math.sin((k * Math.PI) / 4)) / Math.cos(Math.PI / 8)])];

/**
 * 살핌 점을 놓을 자리: 벽(위에서 보면 선)의 바로 안과 바로 밖(rim만큼, wall = 참), 그 밖의 삼각형은 가운데로 반만큼 줄인 둘레를 따라 — 칸보다 좁은 모따기나 작은 구멍도 걸린다.
 * 간격은 gap이고, 한 변 gap인 칸마다 하나씩만(벽은 바라보는 쪽마다 하나) 놓는다 — 삼각형이 칸보다 훨씬 잘아도 점의 수가 넘치지 않는다.
 * 595차: 벽의 점은 그 벽이 지나는 칸의 가운데에 놓는다(그런 칸이 없는 짧은 벽만 벽의 가운데) — 한 벽이 삼각형 몇 개로 나뉘었든 같은 자리다.
 */
export function* goalPoints(goal: Goal, spec: GridSpec, gap: number, rim: number, put: (x: number, y: number, wall: boolean) => void): Generator<number> {
  const pick = new OnePerCell(spec, gap);
  yield* eachTriangle(goal, (t) => {
    if (Math.max(t[2]!, t[5]!, t[8]!) <= spec.bottom) return;
    if (planeOf(t)) {
      const [mx, my] = [(t[0]! + t[3]! + t[6]!) / 3, (t[1]! + t[4]! + t[7]!) / 3];
      pick.add(mx, my, 0, 0);
      for (let k = 0; k < 9; k += 3) {
        const n = (k + 3) % 9;
        const [ax, ay, bx, by] = [(mx + t[k]!) / 2, (my + t[k + 1]!) / 2, (mx + t[n]!) / 2, (my + t[n + 1]!) / 2];
        const c = Math.ceil(Math.hypot(bx - ax, by - ay) / gap);
        if (c > 1) for (let s = 0; s <= c; s++) pick.add(ax + ((bx - ax) * s) / c, ay + ((by - ay) * s) / c, 0, 0);
      }
      return;
    }
    // 벽: 가장 긴 변을 위에서 본 선분
    let [p, q, l] = [0, 0, 0];
    for (let k = 0; k < 9; k += 3) {
      const n = (k + 3) % 9;
      const d = Math.hypot(t[n]! - t[k]!, t[n + 1]! - t[k + 1]!);
      if (d > l) [p, q, l] = [k, n, d];
    }
    if (!l) return;
    const [ux, uy] = [(t[q]! - t[p]!) / l, (t[q + 1]! - t[p + 1]!) / l];
    // 벽을 따라 더 길게 가는 축에서, 벽이 지나는 칸의 가운데마다
    const [a, u, x0] = Math.abs(ux) > Math.abs(uy) - 1e-6 ? [0, ux, spec.x0] : [1, uy, spec.y0];
    const [n0, n1] = [t[p + a]!, t[q + a]!].sort((m, n) => m - n).map((v) => (v - x0) / gap - 0.5) as [number, number];
    const [i0, i1] = [Math.max(0, Math.ceil(n0 - 1e-6)), Math.min(((a ? spec.ny - 1 : spec.nx - 1) * (a ? spec.dy : spec.dx)) / gap, Math.floor(n1 + 1e-6))];
    const short = Math.ceil(n0 - 1e-6) > Math.floor(n1 + 1e-6);
    for (const s of [-1, 1]) {
      const kind = 1 + ((Math.round((Math.atan2(ux * s, -uy * s) * 4) / Math.PI + 1e-6) + 8) % 8);
      const drop = (d: number, rank: number): void => pick.add(t[p]! + ux * d - uy * rim * s, t[p + 1]! + uy * d + ux * rim * s, kind, rank);
      if (short) drop(l / 2, 1);
      else for (let i = i0; i <= i1; i++) drop((x0 + (i + 0.5) * gap - t[p + a]!) / u, 0);
    }
  });
  pick.each((x, y, kind) => put(x, y, kind > 0));
}
