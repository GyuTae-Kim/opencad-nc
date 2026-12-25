/**
 * 610차: 합친 그물(whole.ts)의 이음매를 맞춘다(순수 셈). 자른 조각은 만나는 데서만 잘게 나뉘어, 한쪽의 긴 모서리에 다른 쪽의 마디가 여럿 놓인다(T자 이음매).
 * 눈에는 틈이 없지만 닫힌 입체로 읽지 못하는 프로그램이 있으므로, 짝이 없는 모서리에 놓인 마디를 그 삼각형에도 넣어 모서리마다 삼각형 둘이 되게 한다.
 *
 * 점은 만들 때 격자 q의 배수로 맞춰 있어(whole.ts Mesher) 같은 자리의 점은 비트까지 같다. 볼 삼각형은 자른 것과 통째로 넣은 덩어리의 가장자리뿐이다(rim) — 덩어리의 안쪽은 늘 짝이 맞는다.
 * 일의 크기: 볼 삼각형의 수 + 짝 없는 모서리마다 그 둘레의 마디 몇 개.
 */

export interface SeamPart {
  positions: Float32Array;
  normals: Int16Array;
  indices: Uint32Array;
  /** 볼 삼각형의 번호(셋씩 끊은 차례) */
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
  id(x: number, y: number, z: number): number {
    // +0 = -0을 0으로
    this.f[0] = x + 0;
    this.f[1] = y + 0;
    this.f[2] = z + 0;
    const [a, b, c] = [this.i[0]!, this.i[1]!, this.i[2]!];
    const k = this.slot(a, b, c);
    if (this.table[k]! >= 0) return this.table[k]!;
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

/** 짝이 없는 모서리에 놓인 마디를 넣는다. cell = 마디를 찾을 칸의 크기, tol = 모서리에서 이보다 떨어진 마디는 그 위의 것이 아니다 */
export function stitch(parts: SeamPart[], cell: number, tol: number): void {
  const w = new Welder();
  const { at } = w;
  const WIDE = 2 ** 26;
  /** 모서리(번호가 작은 쪽 · 큰 쪽)마다: 작은 쪽 → 큰 쪽으로 지난 수에서 거꾸로 지난 수를 뺀 것. 열린 주소의 표라 모서리가 수백만이어도 가볍다 */
  let size = 64;
  while (size < parts.reduce((n, p) => n + p.rim.length, 0) * 4) size *= 2;
  const [from, to, count] = [new Int32Array(size).fill(-1), new Int32Array(size), new Int32Array(size)];
  const edge = (a: number, b: number): void => {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    let k = Math.imul(lo, 0x9e3779b1) ^ Math.imul(hi, 0x85ebca77);
    k = (k ^ (k >>> 15)) & (size - 1);
    while (from[k]! >= 0 && (from[k] !== lo || to[k] !== hi)) k = (k + 1) & (size - 1);
    from[k] = lo;
    to[k] = hi;
    count[k]! += a < b ? 1 : -1;
  };
  const ids = parts.map((p) => {
    const out = new Int32Array(p.rim.length * 3);
    for (let k = 0; k < p.rim.length; k++) {
      for (let e = 0; e < 3; e++) {
        const o = p.indices[p.rim[k]! * 3 + e]! * 3;
        out[k * 3 + e] = w.id(p.positions[o]!, p.positions[o + 1]!, p.positions[o + 2]!);
      }
      for (let e = 0; e < 3; e++) edge(out[k * 3 + e]!, out[k * 3 + ((e + 1) % 3)]!);
    }
    return out;
  });
  // 짝 없는 모서리와 그 끝점을 칸마다
  const open = new Set<number>();
  const put = new Set<number>();
  for (let k = 0; k < size; k++) if (count[k]) open.add(from[k]! * WIDE + to[k]!) && put.add(from[k]!).add(to[k]!);
  if (!open.size) return;
  /** 칸의 번호를 섞은 수 → 그 칸의 끝점(다른 칸과 겹쳐도 아래에서 거리로 거른다) */
  const bins = new Map<number, number[]>();
  const bin = (x: number, y: number, z: number): number => Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(z, 0xc2b2ae3d);
  const box = (v: number): number => Math.floor(v / cell);
  for (const v of put) {
    const k = bin(box(at[v * 3]!), box(at[v * 3 + 1]!), box(at[v * 3 + 2]!));
    const l = bins.get(k);
    if (l) l.push(v);
    else bins.set(k, [v]);
  }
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
  parts.forEach((p, n) => {
    const own = ids[n]!;
    const [verts, tris, lit]: number[][] = [[], [], []];
    const base = p.positions.length / 3;
    const gone = new Set<number>();
    for (let k = 0; k < p.rim.length; k++) {
      const v = [own[k * 3]!, own[k * 3 + 1]!, own[k * 3 + 2]!];
      const ring: number[] = [];
      v.forEach((a, e) => {
        const b = v[(e + 1) % 3]!;
        ring.push(a);
        if (open.has(a < b ? a * WIDE + b : b * WIDE + a)) for (const c of between(a, b)) ring.push(c);
      });
      if (ring.length === 3) continue;
      gone.add(p.rim[k]!);
      // 가운데 점에서 부채꼴로(늘어놓은 점은 볼록한 삼각형의 둘레다)
      const o = verts!.length / 3 + base;
      for (let e = 0; e < 3; e++) verts!.push((at[v[0]! * 3 + e]! + at[v[1]! * 3 + e]! + at[v[2]! * 3 + e]!) / 3);
      for (const a of ring) verts!.push(at[a * 3]!, at[a * 3 + 1]!, at[a * 3 + 2]!);
      // 삼각형 하나의 꼭짓점은 법선이 모두 같거나 모두 0이다
      const n = p.indices[p.rim[k]! * 3]! * 3;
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
}
