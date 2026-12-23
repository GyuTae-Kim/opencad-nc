/** 591차: 시험에 쓰는 닫힌 STL — 손으로 부피를 셀 수 있는 부품을 삼각형으로 만들고 이진·글로 적는다 */
export type Tri = number[];
type Pt = [number, number, number];

const uniq = (v: number[]): number[] => [...new Set(v)].sort((a, b) => a - b);

/** 사각 [x0, y0, x1, y1, 바닥 z]를 차례로 덮어쓴 계단 모양(처음 것이 소재의 윗면). z가 바닥(low)이면 뚫린 곳 */
export function steps(low: number, rects: readonly (readonly number[])[]): Tri[] {
  const [xs, ys] = [0, 1].map((a) => uniq(rects.flatMap((r) => [r[a]!, r[a + 2]!]))) as [number[], number[]];
  const zs = uniq([low, ...rects.map((r) => r[4]!)]);
  const top = (i: number, j: number): number => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return low;
    const [x, y] = [(xs[i]! + xs[i + 1]!) / 2, (ys[j]! + ys[j + 1]!) / 2];
    return rects.reduce((z, r) => (x > r[0]! && x < r[2]! && y > r[1]! && y < r[3]! ? r[4]! : z), low);
  };
  const out: Tri[] = [];
  const quad = (a: Pt, b: Pt, c: Pt, d: Pt): void => void out.push([...a, ...b, ...c], [...a, ...c, ...d]);
  // 벽은 높이의 단마다 나눠야 모서리가 맞물린다
  const wall = (a: [number, number], b: [number, number], z0: number, z1: number): void => {
    for (let k = 1; k < zs.length; k++) if (zs[k - 1]! >= z0 && zs[k]! <= z1) quad([...a, zs[k - 1]!], [...b, zs[k - 1]!], [...b, zs[k]!], [...a, zs[k]!]);
  };
  for (let j = 0; j <= ys.length - 1; j++)
    for (let i = 0; i <= xs.length - 1; i++) {
      const z = top(i, j);
      if (z > low) {
        const [x0, x1, y0, y1] = [xs[i]!, xs[i + 1]!, ys[j]!, ys[j + 1]!];
        quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
        quad([x0, y0, low], [x0, y1, low], [x1, y1, low], [x1, y0, low]);
      }
      // 왼쪽 이웃과의 벽(높은 쪽에서 바깥을 본다)
      const w = top(i - 1, j);
      if (j < ys.length - 1) w > z ? wall([xs[i]!, ys[j]!], [xs[i]!, ys[j + 1]!], z, w) : w < z && wall([xs[i]!, ys[j + 1]!], [xs[i]!, ys[j]!], w, z);
      const s = top(i, j - 1);
      if (i < xs.length - 1) s > z ? wall([xs[i + 1]!, ys[j]!], [xs[i]!, ys[j]!], z, s) : s < z && wall([xs[i]!, ys[j]!], [xs[i + 1]!, ys[j]!], s, z);
    }
  return out;
}

/** 볼록한 옆모습(x, z — 반시계)을 y0에서 y1까지 밀어낸 것 */
export function prism(side: readonly [number, number][], y0: number, y1: number): Tri[] {
  const out: Tri[] = [];
  const n = side.length;
  const at = (k: number, y: number): Pt => [side[k % n]![0], y, side[k % n]![1]];
  for (let k = 1; k < n - 1; k++) out.push([...at(0, y0), ...at(k, y0), ...at(k + 1, y0)], [...at(0, y1), ...at(k + 1, y1), ...at(k, y1)]);
  for (let k = 0; k < n; k++) out.push([...at(k, y0), ...at(k, y1), ...at(k + 1, y1)], [...at(k, y0), ...at(k + 1, y1), ...at(k + 1, y0)]);
  return out;
}

/** 한가운데(cx, cy)에서 바깥으로 [반지름, 높이]를 이은 둥근 모양(처음은 반지름 0)을 반 변 half인 사각에 담은 것 */
export function round(cx: number, cy: number, half: number, low: number, profile: readonly [number, number][], n = 72): Tri[] {
  const out: Tri[] = [];
  const at = (r: number, k: number, z: number): Pt => [cx + r * Math.cos((2 * Math.PI * (k % n)) / n), cy + r * Math.sin((2 * Math.PI * (k % n)) / n), z];
  const edge = (k: number, z: number): Pt => {
    const [c, s] = [Math.cos((2 * Math.PI * (k % n)) / n), Math.sin((2 * Math.PI * (k % n)) / n)];
    const m = half / Math.max(Math.abs(c), Math.abs(s));
    return [cx + c * m, cy + s * m, z];
  };
  const add = (a: Pt, b: Pt, c: Pt): void => void out.push([...a, ...b, ...c]);
  const last = profile[profile.length - 1]!;
  for (let k = 0; k < n; k++) {
    add([cx, cy, profile[0]![1]], at(profile[1]![0], k, profile[1]![1]), at(profile[1]![0], k + 1, profile[1]![1]));
    for (let i = 2; i <= profile.length; i++) {
      const [p, q] = [profile[i - 1]!, profile[i]];
      const [a, b] = [at(p[0], k, p[1]), at(p[0], k + 1, p[1])];
      const [c, d] = q ? [at(q[0], k + 1, q[1]), at(q[0], k, q[1])] : [edge(k + 1, last[1]), edge(k, last[1])];
      add(a, d, c);
      add(a, c, b);
    }
    add(edge(k, last[1]), edge(k, low), edge(k + 1, low));
    add(edge(k, last[1]), edge(k + 1, low), edge(k + 1, last[1]));
    add([cx, cy, low], edge(k + 1, low), edge(k, low));
  }
  return out;
}

export const moved = (t: readonly Tri[], f: number, s: readonly number[] = [0, 0, 0]): Tri[] => t.map((q) => q.map((v, k) => v * f + s[k % 3]!));

export function binary(tris: readonly Tri[], head = 'part'): ArrayBuffer {
  const b = new ArrayBuffer(84 + tris.length * 50);
  const v = new DataView(b);
  new Uint8Array(b).set(new TextEncoder().encode(head).slice(0, 80));
  v.setUint32(80, tris.length, true);
  tris.forEach((t, i) => t.forEach((x, k) => v.setFloat32(84 + i * 50 + 12 + k * 4, x, true)));
  return b;
}

export const text = (tris: readonly Tri[], name = 'part'): ArrayBuffer =>
  new TextEncoder().encode(`solid ${name}\n${tris.map((t) => `  facet normal 0 0 0\n    outer loop\n${[0, 3, 6].map((k) => `      vertex ${t.slice(k, k + 3).map((v) => v.toExponential(6)).join(' ')}\n`).join('')}    endloop\n  endfacet\n`).join('')}endsolid ${name}\n`).buffer as ArrayBuffer;
