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
 * 일의 크기: 삼각형 수 n, 삼각형들이 덮은 마디의 합 A일 때 O(n + A) 아홉 번. 삼각형마다 닿는 줄과 그 줄의 x 구간만 본다. 기억은 파일 바이트 그대로(글이면 삼각형마다 36바이트)와 옮겨 둔 것(kept).
 * 603차: 훑는 수와 한 번의 일을 함께 줄였다 — 위와 아래에서 본 높이를 한 번에(z의 부호만 다르다), 둘레의 여덟 자리는 가운데와 다를 수 있는 자리에서만(Near), 점은 두 개에 하나꼴의 네모로 나눠(Bins) 삼각형이 닿는 줄에서만 본다. 어느 것도 어림하지 않으므로 답은 비트까지 전과 같다.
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
/** 이 앱이 저장한 한 면짜리 STL의 머리글(export-data.ts — 인치는 화면의 단위 글 그대로 in). 610차: 전에는 inch를 찾아 인치 소재를 이 앱의 것으로 알아보지 못했다 */
const OWN = /^OpenCAD NC viewer - stock\b.*\((mm|in)(?:ch)?\)/;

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
    own: own ? (own[1] === 'mm' ? 'mm' : 'inch') : null,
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
  /** 603차: 옮겨 둔 삼각형들(kept) */
  all?: Kept;
}
/** 격자의 X · Y · Z로 옮긴 삼각형들(아홉 수씩). 옆이나 아래에서 본 것은 축만 바꾸거나 z의 부호만 뒤집은 것이므로 — 옮긴 수가 비트까지 같다 — 여러 쪽에서 나눠 쓴다 */
interface Kept {
  t: Float64Array;
  /** 이 쪽의 x · y · z가 t의 몇째 수인가, z의 부호를 뒤집나 */
  of: readonly [number, number, number];
  flip: boolean;
}
/** 옮긴 삼각형을 적어 둘 만한 수(18.9 MB). 넘으면 훑을 때마다 파일에서 읽는다 */
const KEEP = 2 ** 18;
/** 603차: 목표 모양을 훑기 전에 삼각형을 모두 옮겨 둔다(수가 아닌 것은 뺀다) */
export function kept(goal: Goal): Goal {
  if (goal.all || goal.stl.count > KEEP) return goal;
  const t = new Float64Array(goal.stl.count * 9);
  const raw = new Float64Array(9);
  const one = new Float64Array(9);
  let n = 0;
  for (let i = 0; i < goal.stl.count; i++) {
    goal.stl.at(i, raw);
    if (place(raw, goal.m, one)) t.set(one, n++ * 9);
  }
  return { ...goal, all: { t: t.subarray(0, n * 9), of: [0, 1, 2], flip: false } };
}
/** 그 목표를 축 a가 위인 좌표(u = (a + 1)째 · v = (a + 2)째 · w = a째)로 본 것 */
export function turned({ stl, m, all }: Goal, a: number): Goal {
  if (a === 2) return { stl, m, ...(all ? { all } : {}) };
  const of = [0, 1, 2].map((r) => (a + 1 + r) % 3) as [number, number, number];
  return { stl, m: Float64Array.from({ length: 12 }, (_, k) => (k < 9 ? m[of[Math.floor(k / 3)]! * 3 + (k % 3)]! : m[9 + of[k - 9]!]!)), ...(all ? { all: { ...all, of } } : {}) };
}
/** 그 목표를 아래에서 본 것(z의 부호를 뒤집은 자리) */
export const upturned = ({ stl, m, all }: Goal): Goal => ({ stl, m: m.map((v, k) => (k > 5 && k !== 9 && k !== 10 ? -v : v)), ...(all ? { all: { ...all, flip: !all.flip } } : {}) });

/** 쉬는 사이(ms) */
const SLICE = 80;

/** 삼각형마다(격자의 좌표로). 쉴 때마다 한 비율(0~1)을 준다 */
export function* eachTriangle(goal: Goal, run: (t: Float64Array) => void): Generator<number> {
  const raw = new Float64Array(9);
  const t = new Float64Array(9);
  const n = goal.all ? goal.all.t.length / 9 : goal.stl.count;
  let end = performance.now() + SLICE;
  for (let from = 0; from < n; from += 512) {
    const to = Math.min(n, from + 512);
    if (goal.all) someKept(goal.all, from, to, t, run);
    else
      for (let i = from; i < to; i++) {
        goal.stl.at(i, raw);
        if (place(raw, goal.m, t)) run(t);
      }
    if (to < n && performance.now() > end) {
      yield to / n;
      end = performance.now() + SLICE;
    }
  }
}
function someKept({ t: all, of: [a, b, c], flip }: Kept, from: number, to: number, t: Float64Array, run: (t: Float64Array) => void): void {
  const s = flip ? -1 : 1;
  for (let o = from * 9; o < to * 9; o += 9) {
    t[0] = all[o + a]!;
    t[1] = all[o + b]!;
    t[2] = s * all[o + c]!;
    t[3] = all[o + 3 + a]!;
    t[4] = all[o + 3 + b]!;
    t[5] = s * all[o + 3 + c]!;
    t[6] = all[o + 6 + a]!;
    t[7] = all[o + 6 + b]!;
    t[8] = s * all[o + 6 + c]!;
    run(t);
  }
}

/**
 * 603차: 훑는 삼각형의 세 변을 아래 끝에서 위 끝으로(변마다 아래 끝의 y · 위 끝의 y · 아래 끝의 x · 위 끝의 x · x의 차 · y의 차).
 * 두 삼각형이 나눠 쓰는 변은 어느 쪽에서 보든 같은 차례가 되어 같은 값이 나온다
 */
const E = new Float64Array(18);
function edgesOf(t: Float64Array): void {
  for (let k = 0, e = 0; k < 9; k += 3, e += 6) {
    let p = k;
    let q = k === 6 ? 0 : k + 3;
    if (t[p + 1]! > t[q + 1]! || (t[p + 1] === t[q + 1] && t[p]! > t[q]!)) {
      p = q;
      q = k;
    }
    E[e] = t[p + 1]!;
    E[e + 1] = t[q + 1]!;
    E[e + 2] = t[p]!;
    E[e + 3] = t[q]!;
    E[e + 4] = t[q]! - t[p]!;
    E[e + 5] = t[q + 1]! - t[p + 1]!;
  }
}
/** 높이 y의 가로줄이 삼각형(edgesOf를 부른 것)을 지나는 x 구간(닿지 않으면 lo > hi) */
const cross = { lo: 0, hi: 0 };
function crossAt(y: number): void {
  let lo = Infinity;
  let hi = -Infinity;
  for (let e = 0; e < 18; e += 6) {
    const py = E[e]!;
    const qy = E[e + 1]!;
    if (y < py || y > qy) continue;
    const x = y === qy ? E[e + 3]! : E[e + 2]! + ((y - py) * E[e + 4]!) / E[e + 5]!;
    if (x < lo) lo = x;
    if (x > hi) hi = x;
    if (py === qy && E[e + 2]! < lo) lo = E[e + 2]!;
  }
  cross.lo = lo;
  cross.hi = hi;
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

/** 603차: 옆으로 r 안에서 재면 가운데와 다를 수 있는 자리(1) — 어느 삼각형의 변이 r 안을 지나거나, 기운 삼각형이 덮었다. 나머지는 둘레까지 재어도 가운데와 같은 값이다 */
export interface Near {
  r: number;
  at: Uint8Array;
}

/** 한 축에서 마디의 자리들(o만큼 떨어진 것 — 소재 밖이면 소재의 가장자리) */
function nodeLine(n: number, at: number, d: number, o: number): Float64Array {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.max(at, Math.min(at + (n - 1) * d, at + i * d + o));
  return out;
}
/** 그 자리들에서 v보다 작지 않은 첫 번호 */
function firstAt(at: Float64Array, v: number, a: number, d: number, o: number): number {
  let i = Math.max(0, Math.min(at.length, Math.ceil((v - a - o) / d)));
  while (i > 0 && at[i - 1]! >= v) i--;
  while (i < at.length && at[i]! < v) i++;
  return i;
}

/** 삼각형(planeOf · edgesOf를 부른 것)이 덮은 마디의 높이를 올린다. up · down = 위 · 아래에서 보이나 */
function raiseNodes(t: Float64Array, spec: GridSpec, X: Float64Array, Y: Float64Array, ox: number, oy: number, h: Float32Array, w: Float32Array, up: boolean, down: boolean): void {
  const { nx, ny, x0, y0, dx, dy, top, bottom } = spec;
  const { lo: zl, hi: zh, gx, gy, ax, ay, z: az } = plane;
  const y1 = Math.max(t[1]!, t[4]!, t[7]!);
  const flat = gx === 0 && gy === 0;
  const z1 = Math.min(top, Math.max(zl, Math.min(zh, az)));
  const z2 = Math.min(-bottom, 0 - Math.max(zl, Math.min(zh, az)));
  for (let j = firstAt(Y, Math.min(t[1]!, t[4]!, t[7]!), y0, dy, oy); j < ny && Y[j]! <= y1; j++) {
    const y = Y[j]!;
    crossAt(y);
    const { lo, hi } = cross;
    let i = firstAt(X, lo, x0, dx, ox);
    let k = j * nx + i;
    if (flat) {
      for (; i < nx && X[i]! <= hi; i++, k++) {
        if (up && z1 > h[k]!) h[k] = z1;
        if (down && z2 > w[k]!) w[k] = z2;
      }
      continue;
    }
    const gy1 = gy * (y - ay);
    for (; i < nx && X[i]! <= hi; i++, k++) {
      const v = Math.max(zl, Math.min(zh, az + gx * (X[i]! - ax) + gy1));
      if (up && Math.min(top, v) > h[k]!) h[k] = Math.min(top, v);
      if (down && Math.min(-bottom, 0 - v) > w[k]!) w[k] = Math.min(-bottom, 0 - v);
    }
  }
}
/** 그 삼각형 때문에 둘레의 높이가 다를 수 있는 마디를 적는다. 줄마다 위아래로 r 안에서 삼각형의 x 구간을 넉넉히 보고, 두 변에서 모두 r 넘게 안쪽인 마디는 평평한 삼각형이면 뺀다 */
function markNodes(t: Float64Array, spec: GridSpec, r: number, near: Uint8Array): void {
  const { nx, ny, x0, y0, dx, dy } = spec;
  const ya = Math.min(t[1]!, t[4]!, t[7]!);
  const yb = Math.max(t[1]!, t[4]!, t[7]!);
  const flat = plane.gx === 0 && plane.gy === 0;
  const j1 = Math.min(ny - 1, Math.floor((yb + r - y0) / dy + 1e-6));
  const mark = (row: number, a: number, b: number): void => {
    const i1 = Math.min(nx - 1, Math.floor((b - x0) / dx + 1e-6));
    for (let i = Math.max(0, Math.ceil((a - x0) / dx - 1e-6)); i <= i1; i++) near[row + i] = 1;
  };
  for (let j = Math.max(0, Math.ceil((ya - r - y0) / dy - 1e-6)); j <= j1; j++) {
    const y = y0 + j * dy;
    const p = Math.max(ya, Math.min(yb, y - r));
    const q = Math.min(yb, Math.max(ya, y + r));
    crossAt(p);
    let { lo, hi } = cross;
    crossAt(q);
    const [in0, in1] = [Math.max(lo, cross.lo) + r, Math.min(hi, cross.hi) - r];
    lo = Math.min(lo, cross.lo);
    hi = Math.max(hi, cross.hi);
    for (let k = 0; k < 9; k += 3)
      if (t[k + 1]! >= p && t[k + 1]! <= q) {
        if (t[k]! < lo) lo = t[k]!;
        if (t[k]! > hi) hi = t[k]!;
      }
    if (flat && y - r >= ya && y + r <= yb && in0 < in1) {
      mark(j * nx, lo - r, in0);
      mark(j * nx, in1, hi + r);
    } else mark(j * nx, lo - r, hi + r);
  }
}
/** 좌표의 반올림이 넘을 수 없는 몫 */
const slackOf = (spec: GridSpec, t: Float64Array): number => {
  let m = Math.max(Math.abs(spec.x0), Math.abs(spec.y0), Math.abs(spec.x0 + (spec.nx - 1) * spec.dx), Math.abs(spec.y0 + (spec.ny - 1) * spec.dy));
  for (let k = 0; k < 9; k++) if (k % 3 !== 2) m = Math.max(m, Math.abs(t[k]!));
  return 1e-9 * m;
};

/**
 * 마디마다 (ox, oy)만큼 떨어진 자리의 높이. 소재 밖으로 나간 자리는 소재의 가장자리에서 잰다(부품이 소재 끝까지인 곳).
 * 603차: w가 있으면 아래에서 본 높이(z의 부호를 뒤집은 것)도 함께 — 뒤집은 목표 모양을 따로 훑은 것과 같은 값이다(자리와 변은 같고 높이의 부호만 반대다). near가 있으면 둘레까지 재면 다를 수 있는 마디를 적는다
 */
export function* nodeHeights(goal: Goal, spec: GridSpec, ox: number, oy: number, h: Float32Array, w: Float32Array | null = null, near: Near | null = null): Generator<number> {
  const { top, bottom } = spec;
  h.fill(bottom);
  w?.fill(-top);
  const X = nodeLine(spec.nx, spec.x0, spec.dx, ox);
  const Y = nodeLine(spec.ny, spec.y0, spec.dy, oy);
  yield* eachTriangle(goal, (t) => {
    if (!planeOf(t)) return;
    const up = plane.hi > bottom;
    const down = !!w && plane.lo < top;
    if (!up && !down) return;
    edgesOf(t);
    raiseNodes(t, spec, X, Y, ox, oy, h, w ?? h, up, down);
    if (near) markNodes(t, spec, near.r + slackOf(spec, t), near.at);
  });
}

/** 603차: 마디마다 at만큼 떨어진 자리들까지 재었을 때의 가장 높은 값. 지금까지의 것보다 높아질 수 없는 삼각형은 건너뛰므로 높은 데의 삼각형 몇 개만 잰다 */
export function* peakOf(goal: Goal, spec: GridSpec, at: readonly (readonly [number, number])[]): Generator<number, number> {
  const { top, bottom } = spec;
  const best = new Float32Array([bottom]);
  const lines = at.map(([ox, oy]) => ({ X: nodeLine(spec.nx, spec.x0, spec.dx, ox), Y: nodeLine(spec.ny, spec.y0, spec.dy, oy), ox, oy }));
  yield* eachTriangle(goal, (t) => {
    if (!planeOf(t) || plane.hi <= bottom || Math.fround(Math.min(top, plane.hi)) <= best[0]!) return;
    edgesOf(t);
    const { lo: zl, hi: zh, gx, gy, ax, ay, z } = plane;
    const y1 = Math.max(t[1]!, t[4]!, t[7]!);
    for (const { X, Y, ox, oy } of lines)
      for (let j = firstAt(Y, Math.min(t[1]!, t[4]!, t[7]!), spec.y0, spec.dy, oy); j < spec.ny && Y[j]! <= y1; j++) {
        crossAt(Y[j]!);
        const { hi } = cross;
        for (let i = firstAt(X, cross.lo, spec.x0, spec.dx, ox); i < spec.nx && X[i]! <= hi; i++) {
          const v = Math.min(top, Math.max(zl, Math.min(zh, z + gx * (X[i]! - ax) + gy * (Y[j]! - ay))));
          if (v > best[0]!) best[0] = v;
        }
      }
  });
  return best[0]!;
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

/** 삼각형마다(keep이 참인 것), 그 둘레 R 안에 걸린 묶음의 점마다 */
export function* overPoints(goal: Goal, pts: Points, R: number, keep: () => boolean, run: (i: number, t: Float64Array) => void): Generator<number> {
  const { spec } = pts;
  if (!pts.count) return;
  const [x0, y0, x1, y1] = [spec.x0, spec.y0, spec.x0 + (spec.nx - 1) * spec.dx, spec.y0 + (spec.ny - 1) * spec.dy];
  yield* eachTriangle(goal, (t) => {
    if (!planeOf(t) || !keep()) return;
    edgesOf(t);
    const [ya, yb] = [(span.ya = Math.min(t[1]!, t[4]!, t[7]!)), (span.yb = Math.max(t[1]!, t[4]!, t[7]!))];
    span.xa = Math.min(t[0]!, t[3]!, t[6]!);
    span.xb = Math.max(t[0]!, t[3]!, t[6]!);
    if (span.xa > x1 + R || span.xb < x0 - R || ya > y1 + R || yb < y0 - R) return;
    const j1 = pts.row(yb + R);
    for (let j = pts.row(ya - R); j <= j1; j++) {
      // 이 줄의 묶음들에 닿는 토막의 x 구간: 줄의 위아래 끝과 그 사이의 꼭짓점에서
      const [p, q] = [Math.max(ya, y0 + j * pts.py - R), Math.min(yb, y0 + (j + 1) * pts.py + R)];
      if (p > q) continue;
      crossAt(p);
      let { lo, hi } = cross;
      crossAt(q);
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

/**
 * 603차: 훑을 점들을 점 FEW개에 하나꼴의 네모에 나눠, 가로줄마다 이어 담은 것. 높이 지도의 묶음(4 × 4칸)에는 작은 부품이면 점이 수백 개씩 들어, 삼각형마다 그 안에 놓이지 않은 점을 그 몇 배로 보았다.
 * 담은 차례는 점의 본디 번호(id)로 되돌리므로 답은 어느 쪽으로 훑든 같다
 */
export interface Bins {
  nx: number;
  ny: number;
  x0: number;
  y0: number;
  /** 네모의 너비의 역수와 높이 */
  kx: number;
  h: number;
  start: Uint32Array;
  id: Uint32Array;
  x: Float64Array;
  y: Float64Array;
}
const FEW = 2;
function binsOf(pts: Points): Bins {
  if (pts.bins.of) return pts.bins.of;
  const { spec, count: n } = pts;
  const { x0, y0 } = spec;
  const [w, d] = [(spec.nx - 1) * spec.dx, (spec.ny - 1) * spec.dy];
  const side = Math.sqrt((w * d * FEW) / Math.max(1, n));
  const [nx, ny] = [w, d].map((v) => Math.max(1, Math.min(4096, Math.ceil(v / side)))) as [number, number];
  const [kx, ky] = [nx / w, ny / d];
  const start = new Uint32Array(nx * ny + 1);
  const at = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const c = Math.max(0, Math.min(nx - 1, Math.floor((pts.x[i]! - x0) * kx)));
    const r = Math.max(0, Math.min(ny - 1, Math.floor((pts.y[i]! - y0) * ky)));
    start[(at[i] = r * nx + c) + 1]!++;
  }
  for (let c = 0; c < nx * ny; c++) start[c + 1]! += start[c]!;
  const fill = start.slice();
  const [id, x, y] = [new Uint32Array(n), new Float64Array(n), new Float64Array(n)];
  for (let i = 0; i < n; i++) {
    const k = fill[at[i]!]!++;
    id[k] = i;
    x[k] = pts.x[i]!;
    y[k] = pts.y[i]!;
  }
  return (pts.bins.of = { nx, ny, x0, y0, kx, h: d / ny, start, id, x, y });
}

/** 603차: overBins가 준 줄에서 — 옮긴 자리의 x가 in0보다 크고 in1보다 작으면 반드시 그 삼각형 안이고(줄 전체에서 두 변의 안쪽이므로 변마다 다시 셈하지 않는다), 옮기지 않은 x가 out0보다 작거나 out1보다 크면 반드시 밖이다 */
const strip = { in0: 0, in1: 0, out0: 0, out1: 0 };
/**
 * 603차: 삼각형마다(keep이 참인 것), 그것에 닿을 수 있는 점의 줄마다 run(i0, i1)을 부른다 — 담은 차례로 [i0, i1)의 점들이다(그 줄에서 삼각형의 안과 밖은 strip에). R = 점을 옮겨 잴 거리의 한도.
 * 한 줄의 안쪽은 두 끝에서 정해진다: 삼각형은 볼록하므로 왼쪽 변은 줄의 두 끝 가운데 하나에서 가장 오른쪽이다. 넉넉히 볼 곳에는 반올림의 몫(slack)을 더하고 반드시 안인 곳에서는 뺀다
 */
function* overBins(goal: Goal, pts: Points, b: Bins, R: number, keep: () => boolean, run: (i0: number, i1: number) => void): Generator<number> {
  if (!pts.count) return;
  const { spec } = pts;
  const { nx, ny, x0, y0, kx, h, start } = b;
  const [x1, y1] = [x0 + (spec.nx - 1) * spec.dx, y0 + (spec.ny - 1) * spec.dy];
  const far = Math.max(Math.abs(x0), Math.abs(y0), Math.abs(x1), Math.abs(y1));
  yield* eachTriangle(goal, (t) => {
    if (!planeOf(t) || !keep()) return;
    const xa = Math.min(t[0]!, t[3]!, t[6]!);
    const xb = Math.max(t[0]!, t[3]!, t[6]!);
    const ya = Math.min(t[1]!, t[4]!, t[7]!);
    const yb = Math.max(t[1]!, t[4]!, t[7]!);
    if (xa > x1 + R || xb < x0 - R || ya > y1 + R || yb < y0 - R) return;
    edgesOf(t);
    const slack = 1e-9 * Math.max(far, Math.abs(xa), Math.abs(xb), Math.abs(ya), Math.abs(yb));
    const r = R + slack;
    const j1 = Math.min(ny - 1, Math.floor((yb + r - y0) / h));
    for (let j = Math.max(0, Math.floor((ya - r - y0) / h)); j <= j1; j++) {
      const [low, high] = [y0 + j * h - r, y0 + (j + 1) * h + r];
      const p = Math.max(ya, low);
      const q = Math.min(yb, high);
      if (p > q) continue;
      crossAt(p);
      let { lo, hi } = cross;
      let [in0, in1] = [lo, hi];
      crossAt(q);
      if (low >= ya && high <= yb) {
        in0 = Math.max(in0, cross.lo) + slack;
        in1 = Math.min(in1, cross.hi) - slack;
      } else in0 = Infinity;
      if (cross.lo < lo) lo = cross.lo;
      if (cross.hi > hi) hi = cross.hi;
      for (let k = 0; k < 9; k += 3)
        if (t[k + 1]! >= p && t[k + 1]! <= q) {
          if (t[k]! < lo) lo = t[k]!;
          if (t[k]! > hi) hi = t[k]!;
        }
      if (lo - r > x1 || hi + r < x0) continue;
      const c0 = Math.max(0, Math.min(nx - 1, Math.floor((lo - r - x0) * kx - 1e-6)));
      const c1 = Math.max(0, Math.min(nx - 1, Math.floor((hi + r - x0) * kx + 1e-6)));
      const i0 = start[j * nx + c0]!;
      const i1 = start[j * nx + c1 + 1]!;
      if (i0 >= i1) continue;
      strip.in0 = in0;
      strip.in1 = in1;
      strip.out0 = lo - r;
      strip.out1 = hi + r;
      run(i0, i1);
    }
  });
}

/** 603차: 점마다 at만큼 옮긴 자리(소재 밖으로 나간 자리는 소재의 가장자리) — 옮긴 자리가 m개면 점마다 m개씩. 옮길 것이 없으면 그대로 준다 */
function moved(v: Float64Array, at: readonly number[], v0: number, v1: number): Float64Array {
  const m = at.length;
  let still = m === 1 && !at[0];
  for (let i = 0; still && i < v.length; i++) still = v[i]! >= v0 && v[i]! <= v1;
  if (still) return v;
  const out = new Float64Array(v.length * m);
  for (let i = 0, o = 0; i < v.length; i++) for (let k = 0; k < m; k++) out[o++] = Math.max(v0, Math.min(v1, v[i]! + at[k]!));
  return out;
}

/** 점 (x, y)에서 r 안을 삼각형(edgesOf를 부른 것)의 변이 지나나 */
function edgeWithin(x: number, y: number, r: number): boolean {
  for (let e = 0; e < 18; e += 6) {
    const [u, v, ex, ey] = [x - E[e + 2]!, y - E[e]!, E[e + 4]!, E[e + 5]!];
    const l2 = ex * ex + ey * ey;
    const s = l2 > 0 ? Math.max(0, Math.min(1, (u * ex + v * ey) / l2)) : 0;
    if ((u - s * ex) ** 2 + (v - s * ey) ** 2 <= r * r) return true;
  }
  return false;
}
/**
 * 삼각형(overBins가 부른 것)에서 담은 차례로 [i0, i1)의 점들을 올린다. 점마다 자리가 m개씩(X · Y — 자리마다의 높이도 up · low에 m개씩)이고 at은 옮기지 않은 x다
 */
function raisePoints(i0: number, i1: number, m: number, at: Float64Array, X: Float64Array, Y: Float64Array, up: Float32Array, low: Float32Array, top: number, bottom: number, both: boolean): void {
  const { lo, hi, gx, gy, ax, ay, z: az } = plane;
  const { in0, in1, out0, out1 } = strip;
  // 그쪽에서 보이지 않는 삼각형이면 −∞: 어느 점도 더 높일 수 없다
  const u1 = hi > bottom ? Math.min(top, hi) : -Infinity;
  const l1 = both && lo < top ? Math.min(-bottom, -lo) : -Infinity;
  for (let k = i0; k < i1; k++) {
    if (at[k]! < out0 || at[k]! > out1) continue;
    for (let i = k * m, end = i + m; i < end; i++) {
      const rise = up[i]! < u1;
      const sink = low[i]! < l1;
      if (!rise && !sink) continue;
      const x = X[i]!;
      const y = Y[i]!;
      if (!(x > in0 && x < in1)) {
        crossAt(y);
        if (!(x >= cross.lo && x <= cross.hi)) continue;
      }
      const v = Math.max(lo, Math.min(hi, az + gx * (x - ax) + gy * (y - ay)));
      if (rise && Math.min(top, v) > up[i]!) up[i] = Math.min(top, v);
      if (sink && Math.min(-bottom, 0 - v) > low[i]!) low[i] = Math.min(-bottom, 0 - v);
    }
  }
}
/** 그 점들 가운데 둘레까지 재면 다를 수 있는 것을 near에. 이미 이 삼각형보다 높은 점은 보지 않는다 — 그 높이를 낸 삼각형의 변이 r 안을 지나거나 기울었으면 그때 적었다 */
function markPoints(i0: number, i1: number, X: Float64Array, Y: Float64Array, up: Float32Array, low: Float32Array, top: number, bottom: number, both: boolean, r: number, near: Uint8Array): void {
  const u1 = plane.hi > bottom ? Math.min(top, plane.hi) : -Infinity;
  const l1 = both && plane.lo < top ? Math.min(-bottom, -plane.lo) : -Infinity;
  const flat = plane.gx === 0 && plane.gy === 0;
  const { in0, in1, out0, out1 } = strip;
  for (let i = i0; i < i1; i++) {
    const x = X[i]!;
    if (x < out0 || x > out1 || near[i] || !(up[i]! < u1 || low[i]! < l1)) continue;
    if (x - r > in0 && x + r < in1) {
      if (!flat) near[i] = 1;
      continue;
    }
    if (edgeWithin(x, Y[i]!, r)) near[i] = 1;
    else if (!flat) {
      crossAt(Y[i]!);
      if (x >= cross.lo && x <= cross.hi) near[i] = 1;
    }
  }
}

/** 흩은 점마다 (ox, oy)만큼 떨어진 자리의 높이. 603차: w가 있으면 아래에서 본 높이도, near가 있으면 둘레까지 재면 다를 수 있는 점도(nodeHeights) */
export function* pointHeights(goal: Goal, pts: Points, ox: number, oy: number, z: Float32Array, w: Float32Array | null = null, near: Near | null = null): Generator<number> {
  const { spec, count } = pts;
  const { top, bottom } = spec;
  const b = binsOf(pts);
  const X = moved(b.x, [ox], spec.x0, spec.x0 + (spec.nx - 1) * spec.dx);
  const Y = moved(b.y, [oy], spec.y0, spec.y0 + (spec.ny - 1) * spec.dy);
  const up = new Float32Array(count).fill(bottom);
  const low = w ? new Float32Array(count).fill(-top) : up;
  const at = near ? new Uint8Array(count) : null;
  const r = near ? near.r * (1 + 1e-9) : 0;
  yield* overBins(goal, pts, b, Math.max(Math.abs(ox), Math.abs(oy), r), () => plane.hi > bottom || (!!w && plane.lo < top), (i0, i1) => {
    if (at) markPoints(i0, i1, X, Y, up, low, top, bottom, !!w, r, at);
    raisePoints(i0, i1, 1, b.x, X, Y, up, low, top, bottom, !!w);
  });
  for (let i = 0; i < count; i++) z[b.id[i]!] = up[i]!;
  if (w) for (let i = 0; i < count; i++) w[b.id[i]!] = low[i]!;
  if (at) for (let i = 0; i < count; i++) near!.at[b.id[i]!] = at[i]!;
}

/**
 * 600차: 흩은 점마다 자리들(at)에서 잰 높이의 가장 높은 값과 가장 낮은 값을 한 번 훑어 up · low에 넓힌다. pointHeights를 자리마다 부른 것과 같은 값이다(점마다 자리 수만큼 기억하므로 점을 나눠 부른다).
 * 603차: w가 있으면 아래에서 본 높이의 띠도 함께
 */
export function* pointRing(goal: Goal, pts: Points, at: readonly (readonly [number, number])[], up: Float32Array, low: Float32Array, w: readonly [Float32Array, Float32Array] | null = null): Generator<number> {
  const { spec } = pts;
  const { top, bottom } = spec;
  const m = at.length;
  const n = pts.count * m;
  const b = binsOf(pts);
  const X = moved(b.x, at.map((p) => p[0]), spec.x0, spec.x0 + (spec.nx - 1) * spec.dx);
  const Y = moved(b.y, at.map((p) => p[1]), spec.y0, spec.y0 + (spec.ny - 1) * spec.dy);
  const z1 = new Float32Array(n).fill(bottom);
  const z2 = w ? new Float32Array(n).fill(-top) : z1;
  const R = at.reduce((r, [ox, oy]) => Math.max(r, Math.abs(ox), Math.abs(oy)), 0);
  yield* overBins(goal, pts, b, R, () => plane.hi > bottom || (!!w && plane.lo < top), (i0, i1) => raisePoints(i0, i1, m, b.x, X, Y, z1, z2, top, bottom, !!w));
  const widen = (z: Float32Array, hi: Float32Array, lo: Float32Array): void => {
    for (let i = 0, k = 0; i < pts.count; i++) {
      const o = b.id[i]!;
      let [p, q] = [hi[o]!, lo[o]!];
      for (const end = k + m; k < end; k++) {
        const v = z[k]!;
        if (v > p) p = v;
        if (v < q) q = v;
      }
      hi[o] = p;
      lo[o] = q;
    }
  };
  widen(z1, up, low);
  if (w) widen(z2, w[0], w[1]);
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
  const b = binsOf(pts);
  yield* overBins(goal, pts, b, Math.max(Math.abs(ox), Math.abs(oy)), () => true, (i0, i1) => {
    const { lo, hi, gx, gy, ax, ay, z, up } = plane;
    const { in0, in1, out0, out1 } = strip;
    for (let i = i0; i < i1; i++) {
      if (b.x[i]! < out0 || b.x[i]! > out1) continue;
      const x = b.x[i]! + ox;
      const y = b.y[i]! + oy;
      if (!(x > in0 && x < in1)) {
        let p = Infinity;
        let q = -Infinity;
        for (let e = 0; e < 18; e += 6) {
          if (y < E[e]! || y >= E[e + 1]!) continue;
          const v = E[e + 2]! + ((y - E[e]!) * E[e + 4]!) / E[e + 5]!;
          if (v < p) p = v;
          if (v > q) q = v;
        }
        if (!(x >= p && x < q)) continue;
      }
      run(b.id[i]!, Math.max(lo, Math.min(hi, z + gx * (x - ax) + gy * (y - ay))), up);
    }
  });
}

/**
 * 595차: 한 변 gap인 칸과 갈래마다 점 하나. 삼각형이 어느 차례로 오든, 어느 꼭짓점부터 적혔든 같은 점이 남는다 — rank가 작은 것, 그다음 왼쪽, 그다음 아래. 소재 밖의 점은 받지 않는다.
 * 전에는 먼저 온 점이 남아, 같은 부품을 삼각형의 차례만 바꿔 저장해도 적는 자리와 부피의 끝자리가 달랐다
 */
class OnePerCell {
  /** 칸과 갈래의 열쇠(열린 주소 — 603차: 점마다 Map을 두 번 찾던 것)와, 자리마다 x · y · rank · 열쇠 */
  private slot = new Int32Array(1 << 11);
  private readonly v = new Grow(new Float64Array(4096));
  constructor(
    private readonly spec: GridSpec,
    private readonly gap: number,
  ) {}
  /** 열쇠가 든(또는 들어갈) 자리 */
  private find(key: number): number {
    const { slot } = this;
    const { a } = this.v;
    const m = slot.length - 1;
    const high = Math.floor(key / 2 ** 31);
    const h = Math.imul((key - high * 2 ** 31) ^ Math.imul(high, 0x85ebca6b), 0x9e3779b1);
    for (let i = (h ^ (h >>> 15)) & m; ; i = (i + 1) & m) if (!slot[i] || a[slot[i]! * 4 - 1] === key) return i;
  }
  add(x: number, y: number, kind: number, rank: number): void {
    const { spec, gap } = this;
    const u = x - spec.x0;
    const w = y - spec.y0;
    if (!(u >= 0 && w >= 0 && u <= (spec.nx - 1) * spec.dx && w <= (spec.ny - 1) * spec.dy)) return;
    // 끝자리의 반올림으로 칸이 바뀌지 않게
    const key = (Math.floor(w / gap + 1e-6) * 2 ** 24 + Math.floor(u / gap + 1e-6)) * 128 + kind;
    const i = this.find(key);
    const n = this.slot[i]!;
    if (!n) {
      this.v.push(x);
      this.v.push(y);
      this.v.push(rank);
      this.v.push(key);
      this.slot[i] = this.v.n / 4;
      if (this.v.n > this.slot.length * 2) {
        this.slot = new Int32Array(this.slot.length * 4);
        for (let k = 1; k <= this.v.n / 4; k++) this.slot[this.find(this.v.a[k * 4 - 1]!)] = k;
      }
      return;
    }
    const a = this.v.a;
    const k = n * 4 - 4;
    const d = rank - a[k + 2]! || near(x - a[k]!, gap) || near(y - a[k + 1]!, gap);
    if (!(d < 0)) return;
    a[k] = x;
    a[k + 1] = y;
    a[k + 2] = rank;
  }
  /** 칸의 차례대로(sorted가 거짓이면 온 차례대로 — 세기만 할 때) */
  each(put: (x: number, y: number, kind: number) => void, sorted = true): void {
    const { a, n } = this.v;
    const keys = new Float64Array(n / 4);
    for (let k = 0; k < keys.length; k++) keys[k] = a[k * 4 + 3]!;
    if (sorted) keys.sort();
    for (let i = 0; i < keys.length; i++) {
      const k = sorted ? this.slot[this.find(keys[i]!)]! * 4 - 4 : i * 4;
      put(a[k]!, a[k + 1]!, keys[i]! - Math.floor(keys[i]! / 128) * 128);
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

/** 둘레를 재는 자리들이 가운데에서 떨어진 거리 */
export const reachOf = (at: readonly (readonly [number, number])[]): number => at.reduce((r, [x, y]) => Math.max(r, Math.hypot(x, y)), 0);

/** 위 · 아래 띠를 재는 자리: 가운데와, 반지름 e인 원을 담는 정팔각형의 꼭짓점 */
export const ringOf = (e: number): [number, number][] => [[0, 0], ...Array.from({ length: 8 }, (_, k): [number, number] => [(e * Math.cos((k * Math.PI) / 4)) / Math.cos(Math.PI / 8), (e * Math.sin((k * Math.PI) / 4)) / Math.cos(Math.PI / 8)])];

/**
 * 살핌 점을 놓을 자리: 벽(위에서 보면 선)의 바로 안과 바로 밖(rim만큼, wall = 참), 그 밖의 삼각형은 가운데로 반만큼 줄인 둘레를 따라 — 칸보다 좁은 모따기나 작은 구멍도 걸린다.
 * 간격은 gap이고, 한 변 gap인 칸마다 하나씩만(벽은 바라보는 쪽마다 하나) 놓는다 — 삼각형이 칸보다 훨씬 잘아도 점의 수가 넘치지 않는다.
 * 595차: 벽의 점은 그 벽이 지나는 칸의 가운데에 놓는다(그런 칸이 없는 짧은 벽만 벽의 가운데) — 한 벽이 삼각형 몇 개로 나뉘었든 같은 자리다.
 * sorted = 칸의 차례대로 준다(세기만 할 때는 거짓).
 */
export function* goalPoints(goal: Goal, spec: GridSpec, gap: number, rim: number, put: (x: number, y: number, wall: boolean) => void, sorted = true): Generator<number> {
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
  pick.each((x, y, kind) => put(x, y, kind > 0), sorted);
}
