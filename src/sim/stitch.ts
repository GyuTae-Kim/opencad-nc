/**
 * 610차: 합친 그물(whole.ts)의 이음매를 맞춘다(순수 셈). 자른 조각은 만나는 데서만 잘게 나뉘어, 한쪽의 긴 모서리에 다른 쪽의 마디가 여럿 놓인다(T자 이음매).
 * 눈에는 틈이 없지만 닫힌 입체로 읽지 못하는 프로그램이 있으므로, 짝이 없는 모서리에 놓인 마디를 그 삼각형에도 넣어 모서리마다 삼각형 둘이 되게 한다.
 *
 * 611차까지는 드물게 짝 없는 모서리가 몇 개 남았다: 세 겉면이 만나는 한 점을 겉면마다 다른 길로 셈하면 격자 한두 칸 떨어진 두 점이 되고, 그 사이의 실틈은 마디를 넣어도 닫히지 않는다. 612차:
 * ① 짝 없는 모서리의 끝점과 아주 짧은 모서리의 끝점은 가까우면(tol) 한 점으로 모은다. 그 점을 쓰는 삼각형을 모두 함께 옮기므로 이미 맞은 짝은 그대로다.
 * ② 마디를 넣고도 남은 짝 없는 모서리는 늘 닫힌 고리다(삼각형마다 둘레의 방향의 합은 0이다). 고리를 삼각형으로 메운다. 그래서 어떤 그물이 와도 끝에는 짝 없는 모서리가 없다.
 *
 * 점은 만들 때 격자 q의 배수로 맞춰 있어(whole.ts Mesher) 같은 자리의 점은 비트까지 같다. 볼 모서리는 자른 것과 통째로 넣은 덩어리의 가장자리뿐이다(rim) — 덩어리의 안쪽은 늘 짝이 맞는다.
 * 일의 크기: 볼 삼각형의 수(점을 모은 것이 있으면 한두 번 더, 그때만 모든 꼭짓점을 한 번) + 짝 없는 모서리마다 그 둘레의 마디 몇 개.
 */

export interface SeamPart {
  positions: Float32Array;
  normals: Int16Array;
  indices: Uint32Array;
  /** 볼 삼각형: 번호(셋씩 끊은 차례) × 8 + 다른 덩어리와 만나는 모서리(첫째 1, 둘째 2, 셋째 4의 합) */
  rim: Uint32Array;
}

/** 점마다의 번호(자리의 비트가 같으면 같은 번호) */
class Welder {
  private table = new Int32Array(1 << 12).fill(-1);
  private bits = new Int32Array(3072);
  n = 0;
  private readonly f = new Float32Array(3);
  private readonly i = new Int32Array(this.f.buffer);
  constructor(readonly at: number[] = []) {}
  private slot(a: number, b: number, c: number): number {
    const m = this.table.length - 1;
    let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77) ^ Math.imul(c, 0xc2b2ae3d);
    h ^= h >>> 15;
    for (let k = h & m; ; k = (k + 1) & m) {
      const e = this.table[k]!;
      if (e < 0 || (this.bits[e * 3] === a && this.bits[e * 3 + 1] === b && this.bits[e * 3 + 2] === c)) return k;
    }
  }
  /** add = 처음 보는 자리에 번호를 줄까(아니면 -1) */
  id(x: number, y: number, z: number, add = true): number {
    // +0 = -0을 0으로
    this.f[0] = x + 0;
    this.f[1] = y + 0;
    this.f[2] = z + 0;
    const [a, b, c] = [this.i[0]!, this.i[1]!, this.i[2]!];
    const k = this.slot(a, b, c);
    if (this.table[k]! >= 0 || !add) return this.table[k]!;
    if (this.n * 3 + 3 > this.bits.length) {
      const old = this.bits;
      this.bits = new Int32Array(old.length * 2);
      this.bits.set(old);
    }
    this.bits.set([a, b, c], this.n * 3);
    this.at.push(x, y, z);
    this.table[k] = this.n++;
    if (this.n * 2 > this.table.length) {
      this.table = new Int32Array(this.table.length * 2).fill(-1);
      for (let e = 0; e < this.n; e++) this.table[this.slot(this.bits[e * 3]!, this.bits[e * 3 + 1]!, this.bits[e * 3 + 2]!)] = e;
    }
    return this.n - 1;
  }
}

/** 짝이 없는 모서리를 없앤다. cell = 마디를 찾을 칸의 크기, tol = 모서리에서 이보다 떨어진 마디는 그 위의 것이 아니고, 두 배보다 가까운 두 점은 한 점이다 */
export function stitch(parts: SeamPart[], cell: number, tol: number): void {
  const w = new Welder();
  const { at } = w;
  const WIDE = 2 ** 26;
  const ids = parts.map((p) => {
    const out = new Int32Array(p.rim.length * 3);
    for (let k = 0; k < out.length; k++) {
      const o = p.indices[(p.rim[(k / 3) | 0]! >> 3) * 3 + (k % 3)]! * 3;
      out[k] = w.id(p.positions[o]!, p.positions[o + 1]!, p.positions[o + 2]!);
    }
    return out;
  });
  /** 점마다 모인 점(모이지 않았으면 저 자신) */
  const rep = Int32Array.from({ length: w.n }, (_, k) => k);
  const near = (a: number, b: number): boolean => Math.hypot(at[a * 3]! - at[b * 3]!, at[a * 3 + 1]! - at[b * 3 + 1]!, at[a * 3 + 2]! - at[b * 3 + 2]!) <= 2 * tol;
  const to = (v: number): number => {
    while (rep[v] !== v) v = rep[v]!;
    return v;
  };
  /** 가까운 두 점을 모은다(모인 점끼리 가까울 때만 — 줄줄이 끌려가지 않게) */
  const join = (a: number, b: number): boolean => {
    [a, b] = [to(a), to(b)];
    if (a === b || !near(a, b)) return false;
    rep[Math.max(a, b)] = Math.min(a, b);
    return true;
  };
  let joined = false;
  for (const own of ids) for (let k = 0; k < own.length; k += 3) for (let e = 0; e < 3; e++) if (near(own[k + e]!, own[k + ((e + 1) % 3)]!)) joined = join(own[k + e]!, own[k + ((e + 1) % 3)]!) || joined;

  /** 모서리(번호가 작은 쪽 · 큰 쪽)마다: 작은 쪽 → 큰 쪽으로 지난 수에서 거꾸로 지난 수를 뺀 것. 열린 주소의 표라 모서리가 수백만이어도 가볍다 */
  let size = 64;
  while (size < parts.reduce((n, p) => n + p.rim.length, 0) * 4) size *= 2;
  const [from, end, count] = [new Int32Array(size), new Int32Array(size), new Int32Array(size)];
  const edge = (a: number, b: number): void => {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    let k = Math.imul(lo, 0x9e3779b1) ^ Math.imul(hi, 0x85ebca77);
    k = (k ^ (k >>> 15)) & (size - 1);
    while (from[k]! >= 0 && (from[k] !== lo || end[k] !== hi)) k = (k + 1) & (size - 1);
    from[k] = lo;
    end[k] = hi;
    count[k]! += a < b ? 1 : -1;
  };
  /** 짝 없는 모서리: a · WIDE + b(a < b) → a에서 b로 지난 수에서 거꾸로 지난 수를 뺀 것 */
  const open = new Map<number, number>();
  /** 칸의 번호를 섞은 수 → 그 칸에 든 짝 없는 모서리의 끝점(다른 칸과 겹쳐도 아래에서 거리로 거른다) */
  const bins = new Map<number, number[]>();
  const bin = (x: number, y: number, z: number): number => Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(z, 0xc2b2ae3d);
  const box = (v: number): number => Math.floor(v / cell);
  for (let again = true; again; ) {
    again = false;
    from.fill(-1);
    count.fill(0);
    open.clear();
    bins.clear();
    parts.forEach(({ rim }, n) => {
      const own = ids[n]!;
      for (let k = 0; k < rim.length; k++)
        for (let e = 0; e < 3; e++) {
          const [a, b] = [to(own[k * 3 + e]!), to(own[k * 3 + ((e + 1) % 3)]!)];
          if ((rim[k]! >> e) & 1 && a !== b) edge(a, b);
        }
    });
    const put = new Set<number>();
    for (let k = 0; k < size; k++) if (count[k]) open.set(from[k]! * WIDE + end[k]!, count[k]!) && put.add(from[k]!).add(end[k]!);
    for (const v of put) {
      const [x, y, z] = [at[v * 3]!, at[v * 3 + 1]!, at[v * 3 + 2]!];
      // 이미 넣은 끝점과 가까우면 모은다(칸의 가장자리에서는 옆 칸도)
      const sides = (c: number): Set<number> => new Set([box(c - 2 * tol), box(c + 2 * tol)]);
      for (const i of sides(x))
        for (const j of sides(y))
          for (const l of sides(z)) for (const o of bins.get(bin(i, j, l)) ?? []) if (join(o, v)) again = joined = true;
      const k = bin(box(x), box(y), box(z));
      const l = bins.get(k);
      if (l) l.push(v);
      else bins.set(k, [v]);
    }
  }
  if (joined) {
    for (const p of parts)
      for (let o = 0; o < p.positions.length; o += 3) {
        const v = w.id(p.positions[o]!, p.positions[o + 1]!, p.positions[o + 2]!, false);
        if (v >= 0 && rep[v] !== v) for (let e = 0, r = to(v); e < 3; e++) p.positions[o + e] = at[r * 3 + e]!;
      }
  }
  if (!open.size && !joined) return;
  /** 모서리 a → b 사이에 놓인 마디(a에서 가까운 차례) */
  const between = (a: number, b: number): number[] => {
    const [px, py, pz] = [at[a * 3]!, at[a * 3 + 1]!, at[a * 3 + 2]!];
    const [dx, dy, dz] = [at[b * 3]! - px, at[b * 3 + 1]! - py, at[b * 3 + 2]! - pz];
    const l2 = dx * dx + dy * dy + dz * dz;
    const steps = Math.max(1, Math.ceil(Math.sqrt(l2) / cell));
    const found = new Map<number, number>();
    // 모서리를 칸만 한 토막으로 나눠, 토막마다 그 상자에 닿는 칸만 본다
    for (let s = 0; s < steps; s++) {
      const [t0, t1] = [s / steps, (s + 1) / steps];
      const span = (o: number, d: number): [number, number] => [box(Math.min(o + d * t0, o + d * t1) - tol), box(Math.max(o + d * t0, o + d * t1) + tol)];
      const [[x0, x1], [y0, y1], [z0, z1]] = [span(px, dx), span(py, dy), span(pz, dz)];
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++)
          for (let z = z0; z <= z1; z++)
            for (const v of bins.get(bin(x, y, z)) ?? []) {
              if (v === a || v === b || found.has(v)) continue;
              const [rx, ry, rz] = [at[v * 3]! - px, at[v * 3 + 1]! - py, at[v * 3 + 2]! - pz];
              const t = (rx * dx + ry * dy + rz * dz) / l2;
              if (t > 0 && t < 1 && Math.hypot(rx - t * dx, ry - t * dy, rz - t * dz) <= tol) found.set(v, t);
            }
    }
    return [...found].sort((u, v) => u[1] - v[1]).map(([v]) => v);
  };
  /** 모서리 a → b를 n번 더 지난 것으로 */
  const pass = (a: number, b: number, n: number): void => {
    const key = a < b ? a * WIDE + b : b * WIDE + a;
    const sum = (open.get(key) ?? 0) + (a < b ? n : -n);
    if (sum) open.set(key, sum);
    else open.delete(key);
  };
  const first = new Set(open.keys());
  parts.forEach((p, n) => {
    const own = ids[n]!;
    const [verts, tris, lit]: number[][] = [[], [], []];
    const base = p.positions.length / 3;
    const gone = new Set<number>();
    for (let k = 0; k < p.rim.length; k++) {
      const v = [to(own[k * 3]!), to(own[k * 3 + 1]!), to(own[k * 3 + 2]!)];
      if (v[0] === v[1] || v[1] === v[2] || v[2] === v[0]) {
        gone.add(p.rim[k]! >> 3);
        continue;
      }
      const ring: number[] = [];
      v.forEach((a, e) => {
        const b = v[(e + 1) % 3]!;
        ring.push(a);
        if (!((p.rim[k]! >> e) & 1) || !first.has(a < b ? a * WIDE + b : b * WIDE + a)) return;
        const mid = between(a, b);
        if (!mid.length) return;
        pass(a, b, -1);
        [...mid, b].forEach((c, k) => pass(k ? mid[k - 1]! : a, c, 1));
        for (const c of mid) ring.push(c);
      });
      if (ring.length === 3) continue;
      gone.add(p.rim[k]! >> 3);
      // 가운데 점에서 부채꼴로(늘어놓은 점은 볼록한 삼각형의 둘레다)
      const o = verts!.length / 3 + base;
      for (let e = 0; e < 3; e++) verts!.push((at[v[0]! * 3 + e]! + at[v[1]! * 3 + e]! + at[v[2]! * 3 + e]!) / 3);
      for (const a of ring) verts!.push(at[a * 3]!, at[a * 3 + 1]!, at[a * 3 + 2]!);
      // 삼각형 하나의 꼭짓점은 법선이 모두 같거나 모두 0이다
      const n = p.indices[(p.rim[k]! >> 3) * 3]! * 3;
      for (let e = 0; e <= ring.length; e++) lit!.push(p.normals[n]!, p.normals[n + 1]!, p.normals[n + 2]!);
      ring.forEach((_, e) => tris!.push(o, o + 1 + e, o + 1 + ((e + 1) % ring.length)));
    }
    if (!gone.size) return;
    const positions = new Float32Array(p.positions.length + verts!.length);
    positions.set(p.positions);
    positions.set(verts!, p.positions.length);
    const indices = new Uint32Array(p.indices.length - gone.size * 3 + tris!.length);
    let m = 0;
    for (let k = 0; k < p.indices.length; k += 3) if (!gone.has(k / 3)) indices.set(p.indices.subarray(k, k + 3), (m += 3) - 3);
    indices.set(tris!, m);
    const normals = new Int16Array(positions.length);
    normals.set(p.normals);
    normals.set(lit!, p.normals.length);
    p.normals = normals;
    p.positions = positions;
    p.indices = indices;
  });
  fill(parts[0]!, open, WIDE, at);
}

/** 남은 짝 없는 모서리(고리들)를 삼각형으로 메워 p에 더한다 */
function fill(p: SeamPart, open: ReadonlyMap<number, number>, wide: number, at: readonly number[]): void {
  if (!open.size) return;
  /** 점마다 거꾸로 지나야 할 다음 점들 */
  const next = new Map<number, number[]>();
  for (const [key, n] of open) {
    const [lo, hi] = [Math.floor(key / wide), key % wide];
    const [a, b] = n > 0 ? [hi, lo] : [lo, hi];
    for (let k = Math.abs(n); k > 0; k--) {
      const l = next.get(a);
      if (l) l.push(b);
      else next.set(a, [b]);
    }
  }
  const tris: number[] = [];
  for (const start of next.keys()) {
    // 갈 수 있는 데까지 가며, 지난 점에 다시 닿으면 그 고리를 떼어 메운다. 들어온 만큼 나가므로 늘 고리로 끝난다
    const path = [start];
    const seen = new Map([[start, 0]]);
    for (let b = next.get(start)!.pop(); b !== undefined; b = next.get(path[path.length - 1]!)?.pop()) {
      const k = seen.get(b);
      if (k === undefined) {
        seen.set(b, path.length);
        path.push(b);
        continue;
      }
      for (let e = k + 1; e + 1 < path.length; e++) tris.push(path[k]!, path[e]!, path[e + 1]!);
      for (const v of path.splice(k + 1)) seen.delete(v);
    }
  }
  const base = p.positions.length;
  const positions = new Float32Array(base + tris.length * 3);
  positions.set(p.positions);
  tris.forEach((v, k) => positions.set([at[v * 3]!, at[v * 3 + 1]!, at[v * 3 + 2]!], base + k * 3));
  const normals = new Int16Array(positions.length);
  normals.set(p.normals);
  const indices = new Uint32Array(p.indices.length + tris.length);
  indices.set(p.indices);
  tris.forEach((_, k) => (indices[p.indices.length + k] = base / 3 + k));
  Object.assign(p, { positions, normals, indices });
}
