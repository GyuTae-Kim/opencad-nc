/**
 * 602차: 옆에서 깎는 물림이 든 소재의 그림(순수 셈). 위와 아래에서 본 높이 지도 둘로는 옆에서 판 홈과 구멍을 그릴 수 없다.
 *
 * 깎고 남은 소재는 물림의 방향마다 높이 지도 밑에 남은 덩어리들의 교집합이다. 그 겉면은 저마다의 높이 지도의 면 가운데 다른 방향이 비우지 않은 곳을 모은 것이고, 그것뿐이다.
 * 그래서 부피를 칸으로 나누지 않고, 방향마다 그물을 그대로 만들어 다른 방향의 그물이 비운 쪽을 잘라 낸다. 관통한 창, 서로 만난 구멍, 옆에서 위의 주머니로 뚫린 구멍도 따로 볼 것이 없다.
 *
 * | 면 | 그리는 것 |
 * |---|---|
 * | 위 · 아래 | 전과 같은 조각 그물. 다른 방향이 비운 삼각형을 빼고, 걸친 삼각형은 잘라서 더한다 |
 * | 옆 물림이 있는 축의 두 옆면 | 그 축의 높이 지도의 그물(깎지 않은 쪽은 소재의 옆면이다) |
 * | 옆 물림이 없는 축의 두 옆면 | 전과 같은 띠. 다른 방향이 비운 곳을 잘라 낸다 |
 *
 * 자르는 셈은 정확하다: 다른 그물도 삼각형이므로, 삼각형을 그 그물의 칸 줄과 빗변에서 나누면 조각마다 평면 하나와만 만난다. 두 면이 만나는 곳은 양쪽에서 같은 선이 되어 틈이 없다.
 * 칸보다 작은 오차는 전과 같은 것뿐이다(높이 지도의 벽은 한 칸 안에서 비스듬하다).
 *
 * 일의 크기: 삼각형마다 다른 방향(많아야 넷)의 높이를 그 둘레의 마디에서 읽고, 걸친 것만 지나는 칸마다 나눈다. 걸친 삼각형은 두 면이 만나는 선을 따라서만 있다.
 */
import type { Axis, Pair } from './flip';
import type { GridSpec, HeightGrid } from './grid';
import { buildTile, buildWalls, fanIndices, gridIndices, type PlainArrays, type TileArrays } from './mesh';

/** 꼭짓점 하나: 자리(그림의 원점에서), 색, 법선(없으면 0) */
export type Vert = number[];
type Mesh = Omit<PlainArrays, 'indices'>;
const SIZE = 9;

/** 다른 방향의 물림이 비운 곳: 높이 지도와 그 축 · 쪽 */
interface Wall {
  a: Axis;
  s: 0 | 1;
  spec: GridSpec;
  h: Float32Array;
}

/** 다각형을 값 d의 0에서 둘로(0인 것은 앞의 것에) */
export function split(poly: Vert[], d: (v: Vert) => number): [Vert[], Vert[]] {
  const at: number[] = [];
  let [over, under] = [true, true];
  for (const p of poly) {
    const v = d(p);
    at.push(v);
    if (!(v >= 0)) over = false;
    if (!(v <= 0)) under = false;
  }
  if (over) return [poly, []];
  if (under) return [[], poly];
  const out: [Vert[], Vert[]] = [[], []];
  poly.forEach((p, k) => {
    const n = (k + 1) % poly.length;
    const [x, y] = [at[k]!, at[n]!];
    if (x >= 0) out[0].push(p);
    if (x <= 0) out[1].push(p);
    if (!(x * y < 0)) return;
    const t = x / (x - y);
    const q = poly[n]!;
    const v: Vert = [];
    for (let c = 0; c < p.length; c++) v.push(p[c]! + (q[c]! - p[c]!) * t);
    out[0].push(v);
    out[1].push(v);
  });
  return out;
}

/** 넓이가 있는 다각형인가 */
const wide = (p: Vert[]): boolean => p.length > 2;

/** 610차: 다각형에서 높이 지도 h(마디 nx × ny)의 면 아래에 든 조각들 — 자르는 셈은 여기 하나다(옆 물림 · 모든 면을 합친 모양 whole.ts). U · V = 칸으로 센 자리, W = 높이, near = 칸 줄에서 이만큼(칸) 안의 점은 줄 위의 것(그림의 점은 32비트라 넉넉히) */
export function under(poly: Vert[], U: (p: Vert) => number, V: (p: Vert) => number, W: (p: Vert) => number, { nx, ny }: Pick<GridSpec, 'nx' | 'ny'>, h: ArrayLike<number>, near = 1e-6): Vert[][] {
  /** 칸 줄마다 나눈다. 반올림으로 줄에서 살짝 벗어난 점은 줄 위의 점이다 */
  const slabs = (list: Vert[][], f: (p: Vert) => number, n: number): [Vert[], number][] =>
    list.flatMap((poly) => {
      const out: [Vert[], number][] = [];
      let [low, high] = [Infinity, -Infinity];
      for (const p of poly) [low, high] = [Math.min(low, f(p)), Math.max(high, f(p))];
      const first = Math.max(0, Math.min(n - 2, Math.floor(low + near)));
      const last = Math.max(first, Math.min(n - 2, Math.ceil(high - near) - 1));
      let rest = poly;
      for (let k = first; k < last && wide(rest); k++) {
        const [over, below] = split(rest, (p) => ((v) => (Math.abs(v) < near ? 0 : v))(f(p) - k - 1));
        if (wide(below)) out.push([below, k]);
        rest = over;
      }
      if (wide(rest)) out.push([rest, last]);
      return out;
    });
  const out: Vert[][] = [];
  for (const [strip, i] of slabs([poly], U, nx))
    for (const [cell, j] of slabs([strip], V, ny)) {
      const k = j * nx + i;
      const [ha, hb, hd, he] = [h[k]!, h[k + 1]!, h[k + nx]!, h[k + nx + 1]!];
      const [right, left] = split(cell, (p) => ((v) => (Math.abs(v) < near ? 0 : v))(U(p) - i - (V(p) - j)));
      for (const [part, plane] of [
        [right, (x: number, y: number): number => ha + (hb - ha) * x + (he - hb) * y],
        [left, (x: number, y: number): number => ha + (he - hd) * x + (hd - ha) * y],
      ] as const) {
        if (!wide(part)) continue;
        const [keep] = split(part, (p) => plane(U(p) - i, V(p) - j) - W(p));
        if (wide(keep)) out.push(keep);
      }
    }
  return out;
}

class Carver {
  /** 잘라서 더할 삼각형 */
  private readonly loose: number[] = [];
  constructor(
    private readonly walls: readonly Wall[],
    private readonly origin: readonly [number, number, number],
  ) {}

  /** 점들을 담는 상자(X · Y · Z의 작은 쪽 셋, 큰 쪽 셋) */
  private readonly box = new Float64Array(6);
  private clear(): void {
    this.box.fill(Infinity, 0, 3).fill(-Infinity, 3);
  }
  private add(v: ArrayLike<number>, o = 0): void {
    for (let c = 0; c < 3; c++) {
      const x = v[o + c]! + this.origin[c]!;
      if (x < this.box[c]!) this.box[c] = x;
      if (x > this.box[c + 3]!) this.box[c + 3] = x;
    }
  }
  /** 상자가 벽 w의 안에 다 있나(1) · 밖에 다 있나(−1) · 걸쳤나(0) */
  private side({ a, s, spec, h }: Wall): 1 | 0 | -1 {
    const [cu, cv] = [(a + 1) % 3, (a + 2) % 3];
    const [u0, v0, u1, v1] = [this.box[cu]!, this.box[cv]!, this.box[cu + 3]!, this.box[cv + 3]!];
    const [w0, w1] = s ? [-this.box[a + 3]!, -this.box[a]!] : [this.box[a]!, this.box[a + 3]!];
    const at = (x: number, x0: number, d: number, n: number, up: boolean): number => Math.max(0, Math.min(n - 1, up ? Math.ceil((x - x0) / d - 1e-6) : Math.floor((x - x0) / d + 1e-6)));
    const [i0, i1] = [at(u0, spec.x0, spec.dx, spec.nx, false), at(u1, spec.x0, spec.dx, spec.nx, true)];
    const [j0, j1] = [at(v0, spec.y0, spec.dy, spec.ny, false), at(v1, spec.y0, spec.dy, spec.ny, true)];
    const eps = 1e-6 * Math.max(1, Math.abs(spec.top), Math.abs(spec.bottom));
    let [inside, outside] = [true, true];
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const z = h[j * spec.nx + i]!;
        if (z < w1 - eps) inside = false;
        if (z >= w0 - eps) outside = false;
        if (!inside && !outside) return 0;
      }
    return inside ? 1 : -1;
  }

  /** 다각형에서 벽 w가 비우지 않은 조각들 */
  private cut({ a, s, spec, h }: Wall, poly: Vert[]): Vert[][] {
    const [cu, cv] = [(a + 1) % 3, (a + 2) % 3];
    return under(
      poly,
      (p) => (p[cu]! + this.origin[cu]! - spec.x0) / spec.dx,
      (p) => (p[cv]! + this.origin[cv]! - spec.y0) / spec.dy,
      (p) => (p[a]! + this.origin[a]!) * (s ? -1 : 1),
      spec,
      h,
    );
  }

  /** 점들이 모두 다른 방향의 물림이 비우지 않은 곳에 있나(축 own의 것은 보지 않는다) */
  whole(positions: Float32Array, own: number): boolean {
    this.clear();
    for (let o = 0; o < positions.length; o += 3) this.add(positions, o);
    return this.walls.every((w) => w.a === own || this.side(w) > 0);
  }
  /** 번호 t의 삼각형을 자른다: 그대로면 참, 아니면 남은 조각을 모아 두고 거짓 */
  keeps(m: Mesh, t: ArrayLike<number>, own: number): boolean {
    this.clear();
    for (let k = 0; k < 3; k++) this.add(m.positions, t[k]! * 3);
    let list: Vert[][] | null = null;
    for (const w of this.walls) {
      if (w.a === own) continue;
      if (!list) {
        const on = this.side(w);
        if (on > 0) continue;
        if (on < 0) return false;
        list = [[0, 1, 2].map((k): Vert => [...m.positions.subarray(t[k]! * 3, t[k]! * 3 + 3), ...m.colors.subarray(t[k]! * 4, t[k]! * 4 + 3), ...(m.normals ? m.normals.subarray(t[k]! * 3, t[k]! * 3 + 3) : [0, 0, 0])])];
      }
      list = list.flatMap((poly) => {
        this.clear();
        for (const v of poly) this.add(v);
        const on = this.side(w);
        return on > 0 ? [poly] : on < 0 ? [] : this.cut(w, poly);
      });
      if (!list.length) return false;
    }
    if (!list) return true;
    for (const poly of list)
      for (let k = 2; k < poly.length; k++)
        for (let e = 0; e < 3; e++) {
          const v = poly[e ? k - 2 + e : 0]!;
          for (let c = 0; c < SIZE; c++) this.loose.push(v[c]!);
        }
    return false;
  }

  /** 모아 둔 조각을 그물로 */
  take(): PlainArrays | null {
    const { loose } = this;
    const n = loose.length / SIZE;
    if (!n) return null;
    const out = { positions: new Float32Array(n * 3), colors: new Float32Array(n * 4), normals: new Float32Array(n * 3), indices: new Uint32Array(n) };
    for (let k = 0, o = 0; k < n; k++, o += SIZE) {
      for (let c = 0; c < 3; c++) {
        out.positions[k * 3 + c] = loose[o + c]!;
        out.colors[k * 4 + c] = loose[o + 3 + c]!;
        out.normals[k * 3 + c] = loose[o + 6 + c]!;
      }
      out.colors[k * 4 + 3] = 1;
      out.indices[k] = k;
    }
    this.loose.length = 0;
    return out;
  }
}

/** 번호로 적은 그물에서 다른 방향이 비우지 않은 삼각형의 번호 */
function kept(c: Carver, m: Mesh, indices: Uint32Array, own: number): Uint32Array {
  const out = new Uint32Array(indices.length);
  let n = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const tri = indices.subarray(t, t + 3);
    if (!c.keeps(m, tri, own)) continue;
    out.set(tri, n);
    n += 3;
  }
  return out.slice(0, n);
}

/** 옆 물림이 든 소재의 그물: 위와 아래의 조각과, 나머지(잘라서 더한 것 · 옆면) */
export function carvedMesh(pairs: ReadonlyMap<Axis, Pair>, origin: [number, number, number]): { tiles: TileArrays[]; under: TileArrays[]; rest: PlainArrays[] } {
  const walls: Wall[] = [];
  // 뚫린 곳은 두 쪽의 높이가 한쪽 끝에서 만난 것으로 적혀 있어(flip.ts judge) 깎지 않은 쪽의 것도 봐야 한다
  for (const [a, p] of pairs) for (const s of [0, 1] as const) walls.push({ a, s, spec: p.views[s].spec, h: p.grids[s]!.h });
  const c = new Carver(walls, origin);
  const rest: PlainArrays[] = [];
  /** 축 a의 u · v · w(그쪽에서 본 것)를 X · Y · Z로 제자리에서 */
  const placed = (v: Float32Array, a: Axis, s: 0 | 1): Float32Array => {
    const out = new Float32Array(v.length);
    for (let k = 0; k < v.length; k += 3) {
      out[k + ((a + 1) % 3)] = v[k]!;
      out[k + ((a + 2) % 3)] = v[k + 1]!;
      out[k + a] = s ? 0 - v[k + 2]! : v[k + 2]!;
    }
    return out;
  };
  const lists: [TileArrays[], TileArrays[]] = [[], []];
  for (const [a, p] of pairs)
    for (const s of [0, 1] as const) {
      const g: HeightGrid = p.grids[s]!;
      const seen = [origin[(a + 1) % 3]!, origin[(a + 2) % 3]!, s ? -origin[a]! : origin[a]!];
      const [nx, ny] = [Math.ceil((g.spec.nx - 1) / g.tile), Math.ceil((g.spec.ny - 1) / g.tile)];
      for (let ty = 0; ty < ny; ty++)
        for (let tx = 0; tx < nx; tx++) {
          let t = buildTile(g, tx, ty, seen, 'stock');
          let at = placed(t.positions, a, s);
          const all = c.whole(at, a);
          if (all && a === 2) {
            lists[s].push(t);
            continue;
          }
          if (!all && t.flat) at = placed((t = buildTile(g, tx, ty, seen, 'stock', undefined, true)).positions, a, s);
          const m: Mesh = { positions: at, colors: t.colors, ...(t.normals ? { normals: placed(t.normals, a, s) } : {}) };
          const every = t.indices?.slice() ?? (t.flat ? fanIndices : gridIndices)(t.cols, t.rows);
          const indices = all ? every : kept(c, m, every, a);
          // 부호를 뒤집으면 삼각형의 앞뒤도 뒤집힌다
          if (indices.length) a === 2 ? lists[s].push({ ...t, indices }) : rest.push({ ...m, indices: s ? indices.reverse() : indices });
          const loose = c.take();
          if (loose) rest.push(s ? { ...loose, indices: loose.indices.reverse() } : loose);
        }
    }
  // 옆 물림이 없는 축의 옆면은 위와 아래의 높이 사이의 띠다
  const z = pairs.get(2)!;
  const band = buildWalls(z.grids[0]!, origin, 'stock', z.grids[1]!);
  const { nx, ny } = z.spec;
  const [front, left] = [(nx - 1) * 12, (ny - 1) * 12];
  for (const [a, from, n] of [[1, 0, front], [0, front, left]] as const) {
    if (pairs.has(a)) continue;
    const indices = kept(c, band, band.indices.subarray(from, from + n), 2);
    if (indices.length) rest.push({ ...band, indices });
    const loose = c.take();
    if (loose) rest.push(loose);
  }
  return { tiles: lists[0], under: lists[1], rest };
}
