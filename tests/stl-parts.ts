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

/** 592차: 상자 [x0, y0, z0, x1, y1, z1, 채움(1) · 비움(0)]를 차례로 덮어쓴 모양 — 아래에서 판 곳과 옆으로 뚫은 곳도 만든다. 면은 단마다 나눠 모서리가 맞물린다 */
export function boxes(list: readonly (readonly number[])[]): Tri[] {
  const at = [0, 1, 2].map((a) => uniq(list.flatMap((b) => [b[a]!, b[a + 3]!])));
  const n = at.map((v) => v.length - 1);
  const full = (c: readonly number[]): boolean => {
    if (c.some((i, a) => i < 0 || i >= n[a]!)) return false;
    const m = c.map((i, a) => (at[a]![i]! + at[a]![i + 1]!) / 2);
    return list.reduce((on, b) => (m.every((v, a) => v > b[a]! && v < b[a + 3]!) ? b[6]! > 0 : on), false);
  };
  const out: Tri[] = [];
  for (let i = 0; i < n[0]!; i++)
    for (let j = 0; j < n[1]!; j++)
      for (let k = 0; k < n[2]!; k++) {
        const c = [i, j, k];
        if (!full(c)) continue;
        for (const a of [0, 1, 2])
          for (const s of [0, 1]) {
            const next = c.slice();
            next[a]! += s ? 1 : -1;
            if (full(next)) continue;
            // a축에 수직인 면: 나머지 두 축(b, d)으로 바깥에서 보아 반시계
            const [b, d] = [(a + 1) % 3, (a + 2) % 3];
            const p = (u: number, v: number): number[] => {
              const q = [0, 0, 0];
              q[a] = at[a]![c[a]! + s]!;
              q[b] = at[b]![c[b]! + u]!;
              q[d] = at[d]![c[d]! + v]!;
              return q;
            };
            const r = s ? [p(0, 0), p(1, 0), p(1, 1), p(0, 1)] : [p(0, 0), p(0, 1), p(1, 1), p(1, 0)];
            out.push([...r[0]!, ...r[1]!, ...r[2]!], [...r[0]!, ...r[2]!, ...r[3]!]);
          }
      }
  return out;
}

/** 592차: 반 변 half인 사각 판(z0~z1)에 한가운데로 뚫린 둥근 구멍. wall = 구멍 벽의 [반지름, 높이](위에서 아래로) */
export function bored(cx: number, cy: number, half: number, wall: readonly (readonly [number, number])[], n = 72): Tri[] {
  const out: Tri[] = [];
  const dir = (k: number): [number, number] => [Math.cos((2 * Math.PI * (k % n)) / n), Math.sin((2 * Math.PI * (k % n)) / n)];
  const at = (i: number, k: number): number[] => [cx + wall[i]![0] * dir(k)[0], cy + wall[i]![0] * dir(k)[1], wall[i]![1]];
  const rim = (i: number, k: number): number[] => {
    const [c, s] = dir(k);
    const m = half / Math.max(Math.abs(c), Math.abs(s));
    return [cx + c * m, cy + s * m, wall[i]![1]];
  };
  const quad = (a: number[], b: number[], c: number[], d: number[]): void => void out.push([...a, ...b, ...c], [...a, ...c, ...d]);
  const low = wall.length - 1;
  for (let k = 0; k < n; k++) {
    quad(at(0, k), rim(0, k), rim(0, k + 1), at(0, k + 1));
    quad(at(low, k + 1), rim(low, k + 1), rim(low, k), at(low, k));
    quad(rim(low, k), rim(low, k + 1), rim(0, k + 1), rim(0, k));
    for (let i = 0; i < low; i++) quad(at(i, k), at(i, k + 1), at(i + 1, k + 1), at(i + 1, k));
  }
  return out;
}
