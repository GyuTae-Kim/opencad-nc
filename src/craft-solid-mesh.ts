/**
 * 661차: 놓은 3D 모형의 세모에서 짓기 앞에 알아 둘 것(순수 셈): 작업 좌표로 놓기, 굽은 면을 나눈 꺾임, 위에서 보이지 않는 밑.
 *
 * **꺾임**: 모서리를 나눠 쓰는 두 세모의 법선 사이의 각. 45도보다 완만한 것만 굽은 면을 나눈 것으로 본다(그보다 가파른 것은 부품의 모서리다). 원래가 둥근 면이면, 폭 c의 세모가 φ만큼 꺾일 때 세모는 그 면에서 c ÷ 2 × tan(φ ÷ 4)까지 벗어나 있다.
 * 세모가 원래의 면에서 얼마나 떨어졌는지는 모형에 적혀 있지 않으므로 이것은 어림이고, 깎은 것은 세모와 견준다.
 *
 * **보이지 않는 밑**: 아래를 보는 세모 가운데 모형의 바닥보다 위에 있는 것. 안팎은 모형의 부피의 부호로 안다. 여러 덩어리를 겹쳐 놓은 모형에서는 다른 덩어리의 속에 묻힌 밑면이 많다: 높은 것부터 그 바로 밑이 비었는지(밑에 있는 면의 드나듦을 세어) 보고 처음 나온 것을 준다.
 *
 * 일의 양: 세모 수 × (1 + 묻힌 밑면의 수 × 4), 많아야 8천만. 기억은 세모마다 꼭짓점 셋(72바이트)과 모서리의 표(세모마다 48바이트쯤).
 */
import type { Stl } from './sim/target';

/** m = 3 × 3과 옮김(열두 수). 수가 아닌 세모는 뺀다 */
export function placeTriangles(stl: Stl, m: ArrayLike<number>): Float64Array {
  const out = new Float64Array(stl.count * 9);
  const raw = new Float64Array(9);
  let n = 0;
  for (let i = 0; i < stl.count; i++) {
    stl.at(i, raw);
    let sum = 0;
    for (let k = 0; k < 9; k += 3)
      for (let a = 0; a < 3; a++) sum += out[n + k + a] = m[a * 3]! * raw[k]! + m[a * 3 + 1]! * raw[k + 1]! + m[a * 3 + 2]! * raw[k + 2]! + m[9 + a]!;
    if (Number.isFinite(sum)) n += 9;
  }
  return out.subarray(0, n);
}

export interface SolidFacts {
  /** 굽은 면의 가장 큰 꺾임(도)과, 원래가 둥근 면일 때 세모가 벗어난 가장 큰 거리와 그 자리 */
  bend: { angle: number; off: number; x: number; y: number; z: number } | null;
  /** 위에서 보이지 않는 밑 가운데 가장 높은 데의 자리 */
  under: { x: number; y: number; z: number } | null;
}
const SMOOTH = Math.cos(Math.PI / 4) + 1e-4;

/** tri = 놓은 세모들, low = 모형의 가장 낮은 높이, mm = 1이 몇 mm인가 */
export function solidFacts(tri: Float64Array, low: number, mm: number): SolidFacts {
  const n = tri.length / 9;
  const normal = new Float64Array(n * 3);
  let six = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    const [ax, ay, az] = [tri[o]! - tri[0]!, tri[o + 1]! - tri[1]!, tri[o + 2]! - tri[2]!];
    const [ux, uy, uz, vx, vy, vz] = [tri[o + 3]! - tri[o]!, tri[o + 4]! - tri[o + 1]!, tri[o + 5]! - tri[o + 2]!, tri[o + 6]! - tri[o]!, tri[o + 7]! - tri[o + 1]!, tri[o + 8]! - tri[o + 2]!];
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    six += ax * x + ay * y + az * z;
    const l = Math.hypot(x, y, z);
    // 길이는 넓이의 두 배: 넓이가 없는 세모는 0
    normal[i * 3] = l ? x / l : 0;
    normal[i * 3 + 1] = l ? y / l : 0;
    normal[i * 3 + 2] = l ? z / l : 0;
  }
  const sign = six < 0 ? -1 : 1;
  const under = underOf(tri, normal, sign, low + 0.01 / mm, 0.001 / mm);

  // ── 모서리마다 두 세모 ──
  let size = 1024;
  while (size < n * 4) size *= 2;
  /** 먼저 나온 세모와 그 변(짝을 찾으면 비운다). 0 = 빈 자리 */
  const table = new Uint32Array(size);
  const bits = new Float64Array(6);
  const words = new Uint32Array(bits.buffer);
  const hash = (o: number, p: number): number => {
    // 두 끝의 차례에 상관없게 더한다
    let h = 0;
    for (const at of [o, p]) {
      bits[0] = tri[at]! + 0;
      bits[1] = tri[at + 1]! + 0;
      bits[2] = tri[at + 2]! + 0;
      let w = 7;
      for (let k = 0; k < 6; k++) {
        w = Math.imul(w ^ words[k]!, 0xcc9e2d51);
        w = Math.imul((w << 15) | (w >>> 17), 0x1b873593);
      }
      h = (h + (w ^ (w >>> 15))) | 0;
    }
    return (Math.imul(h, 0x9e3779b1) >>> 7) & (size - 1);
  };
  const same = (a: number, b: number): boolean => tri[a] === tri[b] && tri[a + 1] === tri[b + 1] && tri[a + 2] === tri[b + 2];
  let bend: SolidFacts['bend'] = null;
  let angle = 1;
  for (let i = 0; i < n; i++) {
    for (let e = 0; e < 3; e++) {
      const [a, b] = [i * 9 + e * 3, i * 9 + ((e + 1) % 3) * 3];
      let h = hash(a, b);
      for (; table[h]; h = (h + 1) & (size - 1)) {
        const was = table[h]! - 1;
        const [c, d] = [Math.floor(was / 3) * 9 + (was % 3) * 3, Math.floor(was / 3) * 9 + (((was % 3) + 1) % 3) * 3];
        if (!(same(a, d) && same(b, c)) && !(same(a, c) && same(b, d))) continue;
        const j = Math.floor(was / 3);
        const dot = Math.abs(normal[i * 3]! * normal[j * 3]! + normal[i * 3 + 1]! * normal[j * 3 + 1]! + normal[i * 3 + 2]! * normal[j * 3 + 2]!);
        if (dot > SMOOTH && dot < 1 - 1e-7) {
          // 그 모서리에서 잰 두 세모의 폭 가운데 좁은 것
          const long = Math.hypot(tri[a]! - tri[b]!, tri[a + 1]! - tri[b + 1]!, tri[a + 2]! - tri[b + 2]!);
          const wide = Math.min(twice(tri, i), twice(tri, j)) / long;
          const turn = Math.acos(dot);
          const off = (wide / 2) * Math.tan(turn / 4);
          angle = Math.min(angle, dot);
          if (!bend || off > bend.off) bend = { angle: 0, off, x: (tri[a]! + tri[b]!) / 2, y: (tri[a + 1]! + tri[b + 1]!) / 2, z: (tri[a + 2]! + tri[b + 2]!) / 2 };
        }
        break;
      }
      if (!table[h]) table[h] = i * 3 + e + 1;
    }
  }
  if (bend) bend.angle = (Math.acos(angle) * 180) / Math.PI;
  return { bend, under };
}
/** 아래를 보는 세모를 높은 것부터: 그 가운데의 바로 밑이 다른 덩어리의 속이 아니면 보이지 않는 밑이다 */
function underOf(tri: Float64Array, normal: Float64Array, sign: number, low: number, hair: number): SolidFacts['under'] {
  const n = tri.length / 9;
  const mid = (i: number, a: number): number => (tri[i * 9 + a]! + tri[i * 9 + 3 + a]! + tri[i * 9 + 6 + a]!) / 3;
  const down: number[] = [];
  for (let i = 0; i < n; i++) if (sign * normal[i * 3 + 2]! < -1e-3 && mid(i, 2) > low) down.push(i);
  down.sort((a, b) => mid(b, 2) - mid(a, 2));
  /** 그 점의 바로 밑이 덩어리 몇 개의 속인가(i는 그 점이 든 세모) */
  const depthAt = (i: number, x: number, y: number, z: number): number => {
    let depth = 0;
    for (let j = 0; j < n; j++) {
      const o = j * 9;
      const nz = normal[j * 3 + 2]!;
      if (j === i || !nz) continue;
      const [ax, ay, bx, by, cx, cy] = [tri[o]! - x, tri[o + 1]! - y, tri[o + 3]! - x, tri[o + 4]! - y, tri[o + 6]! - x, tri[o + 7]! - y];
      if ((ax > 0 && bx > 0 && cx > 0) || (ax < 0 && bx < 0 && cx < 0) || (ay > 0 && by > 0 && cy > 0) || (ay < 0 && by < 0 && cy < 0)) continue;
      const [s1, s2, s3] = [ax * by - ay * bx, bx * cy - by * cx, cx * ay - cy * ax];
      // 모서리에 꼭 걸린 것은 한쪽에서만 센다
      if (!((s1 > 0 && s2 > 0 && s3 > 0) || (s1 < 0 && s2 < 0 && s3 < 0) || (nz > 0 ? s1 >= 0 && s2 >= 0 && s3 >= 0 : s1 <= 0 && s2 <= 0 && s3 <= 0))) continue;
      const at = tri[o + 2]! - (normal[j * 3]! * -ax + normal[j * 3 + 1]! * -ay) / nz;
      if (at < z - hair) depth -= Math.sign(nz) * sign;
    }
    return depth;
  };
  for (const [k, i] of down.entries()) {
    // 묻힌 밑면만 잇달아 나와 일이 너무 커지면 더 세지 않는다: 그다음 것을 보이지 않는 밑으로 본다(없다고 하지 않는 쪽)
    if (k * n > 2e7) return { x: mid(i, 0), y: mid(i, 1), z: mid(i, 2) };
    // 가운데는 목에 가려 있을 수 있다: 세 귀의 곁도 본다
    for (const v of [-1, 0, 1, 2]) {
      const [x, y, z] = [0, 1, 2].map((a) => (v < 0 ? mid(i, a) : 0.15 * mid(i, a) + 0.85 * tri[i * 9 + v * 3 + a]!)) as [number, number, number];
      if (depthAt(i, x, y, z) < 1) return { x, y, z };
    }
  }
  return null;
}
/** 세모의 넓이의 두 배 */
function twice(t: Float64Array, i: number): number {
  const o = i * 9;
  const [ux, uy, uz, vx, vy, vz] = [t[o + 3]! - t[o]!, t[o + 4]! - t[o + 1]!, t[o + 5]! - t[o + 2]!, t[o + 6]! - t[o]!, t[o + 7]! - t[o + 1]!, t[o + 8]! - t[o + 2]!];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
}
