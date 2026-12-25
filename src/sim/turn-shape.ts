/**
 * 614차: 회전체(turn-solid.ts) → 단면의 윤곽(닫힌 고리)과, 축 둘레로 돌린 그물(순수 셈).
 *
 * 윤곽은 토막마다의 안 · 바깥 선과, 토막 사이에서 살이 한쪽에만 있는 데의 벽을 이은 것이다. 벽은 두 토막의 구간 끝 모두에서 나뉘므로 선의 끝과 벽의 끝이 늘 같은 점이고(T자 이음매가 없음),
 * 그래서 돌린 그물도 모서리마다 짝이 있는 닫힌 입체다. 살은 가는 쪽의 왼쪽에 있다(Z가 오른쪽, 반지름이 위).
 */
import { SKIN_CUT, SKIN_RAPID, SKIN_RAW, type Slab, type TurnSolid } from './turn-solid';

/** 닫힌 고리 하나: 점(z, r)을 이어 적음(끝점은 첫 점과 이어짐)과, 점마다 거기서 시작하는 선의 겉 */
export interface TurnLoop {
  points: Float64Array;
  skin: Uint8Array;
}

interface Edge {
  z0: number;
  r0: number;
  z1: number;
  r1: number;
  skin: number;
  used: boolean;
}

/** 이웃 토막의 끝 값이 이만큼 안이면 같은 점으로 */
const SNAP = 1e-7;

/** 윤곽의 고리들. tol = 곧은 선으로 줄일 때의 어긋남 한도 */
export function turnLoops(solid: TurnSolid, tol: number): TurnLoop[] {
  const slabs: { z0: number; z1: number; iv: number[]; skin: number[] }[] = [];
  for (let s: Slab | null = solid.first; s; s = s.next) {
    const iv = s.iv.slice();
    // 앞 토막의 끝과 셈의 끝자리만 다른 값은 같게
    const was = slabs[slabs.length - 1];
    if (was) for (let k = 0; k < iv.length; k += 2) for (let j = 1; j < was.iv.length; j += 2) if (Math.abs(was.iv[j]! - iv[k]!) < SNAP) iv[k] = was.iv[j]!;
    // 두께가 없는 구간은 뺀다
    const keep: number[] = [];
    const skin: number[] = [];
    for (let k = 0; k < iv.length; k += 4)
      if (iv[k + 2]! - iv[k]! > SNAP || iv[k + 3]! - iv[k + 1]! > SNAP) {
        keep.push(iv[k]!, iv[k + 1]!, Math.max(iv[k]!, iv[k + 2]!), Math.max(iv[k + 1]!, iv[k + 3]!));
        skin.push(s.skin[k / 2]!, s.skin[k / 2 + 1]!);
      }
    slabs.push({ z0: s.z0, z1: s.z1, iv: keep, skin });
  }
  const edges: Edge[] = [];
  const add = (z0: number, r0: number, z1: number, r1: number, skin: number): void => {
    if (z0 !== z1 || r0 !== r1) edges.push({ z0, r0, z1, r1, skin, used: false });
  };
  for (const { z0, z1, iv, skin } of slabs)
    for (let k = 0; k < iv.length; k += 4) {
      add(z0, iv[k]!, z1, iv[k + 1]!, skin[k / 2]!);
      add(z1, iv[k + 3]!, z0, iv[k + 2]!, skin[k / 2 + 1]!);
    }
  for (let n = 0; n <= slabs.length; n++) {
    const [l, r] = [slabs[n - 1], slabs[n]];
    const a = l ? l.iv.filter((_, k) => k & 1) : [];
    const b = r ? r.iv.filter((_, k) => !(k & 1)) : [];
    const z = r ? r.z0 : l!.z1;
    const cuts = [...new Set([...a, ...b])].sort((x, y) => x - y);
    const inside = (iv: readonly number[], v: number): boolean => {
      for (let k = 0; k < iv.length; k += 2) if (v > iv[k]! && v < iv[k + 1]!) return true;
      return false;
    };
    // 소재의 처음 끝면은 깎지 않은 겉이다
    const skin = l && r ? SKIN_CUT : SKIN_RAW;
    for (let k = 0; k + 1 < cuts.length; k++) {
      const mid = (cuts[k]! + cuts[k + 1]!) / 2;
      const [p, q] = [inside(a, mid), inside(b, mid)];
      if (p && !q) add(z, cuts[k]!, z, cuts[k + 1]!, skin);
      else if (q && !p) add(z, cuts[k + 1]!, z, cuts[k]!, skin);
    }
  }
  return chain(edges, tol);
}

/** 선들을 고리로 잇고 곧은 데를 줄인다 */
function chain(edges: Edge[], tol: number): TurnLoop[] {
  const from = new Map<string, Edge[]>();
  const key = (z: number, r: number): string => `${z} ${r}`;
  for (const e of edges) {
    const k = key(e.z0, e.r0);
    const list = from.get(k);
    if (list) list.push(e);
    else from.set(k, [e]);
  }
  const out: TurnLoop[] = [];
  for (const start of edges) {
    if (start.used) continue;
    const loop: Edge[] = [];
    let e: Edge | undefined = start;
    while (e && !e.used) {
      e.used = true;
      loop.push(e);
      e = from.get(key(e.z1, e.r1))?.find((x) => !x.used);
    }
    out.push(slim(loop, (z, r) => (from.get(key(z, r))?.length ?? 0) > 1, tol));
  }
  return out;
}

/**
 * 고리의 점을 줄인다: 지금 점에서 사이의 점이 모두 tol 안에 드는 쪽(각의 범위)을 좁혀 가다가, 다음 점이 벗어나면 앞 점에서 꺾는다(점마다 한 번).
 * 겉이 바뀌는 데, 두 고리가 닿은 데, 벽의 끝은 지킨다
 */
function slim(loop: Edge[], shared: (z: number, r: number) => boolean, tol: number): TurnLoop {
  const n = loop.length;
  const hold = (k: number): boolean => {
    const [a, b] = [loop[(k + n - 1) % n]!, loop[k]!];
    return a.skin !== b.skin || (a.z0 === a.z1) !== (b.z0 === b.z1) || shared(b.z0, b.r0);
  };
  let first = 0;
  while (first < n && !hold(first)) first++;
  first %= n;
  const [pts, skin]: [number[], number[]] = [[], []];
  let lo = -Infinity;
  let hi = Infinity;
  let base = 0;
  let [az, ar] = [0, 0];
  const anchor = (e: Edge): void => {
    pts.push(e.z0, e.r0);
    skin.push(e.skin);
    [az, ar, lo, hi] = [e.z0, e.r0, -Infinity, Infinity];
  };
  anchor(loop[first]!);
  for (let j = 0; j < n; j++) {
    const e = loop[(first + j) % n]!;
    if (j && hold((first + j) % n)) anchor(e);
    // e의 끝까지 곧게 갈 수 있나
    const [dz, dr] = [e.z1 - az, e.r1 - ar];
    const d = Math.hypot(dz, dr);
    const dir = Math.atan2(dr, dz);
    if (lo === -Infinity) base = dir;
    let turn = dir - base;
    if (turn > Math.PI) turn -= 2 * Math.PI;
    else if (turn < -Math.PI) turn += 2 * Math.PI;
    if (turn < lo || turn > hi) {
      anchor(e);
      base = Math.atan2(e.r1 - e.r0, e.z1 - e.z0);
      const w = Math.asin(Math.min(1, tol / Math.max(1e-12, Math.hypot(e.z1 - e.z0, e.r1 - e.r0))));
      [lo, hi] = [-w, w];
      continue;
    }
    const w = Math.asin(Math.min(1, tol / Math.max(1e-12, d)));
    lo = Math.max(lo, turn - w);
    hi = Math.min(hi, turn + w);
  }
  return { points: Float64Array.from(pts), skin: Uint8Array.from(skin) };
}

interface TurnMesh {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

type Rgb = readonly [number, number, number];
/** 둘레를 나누는 수: 가장 큰 반지름에서 처짐이 tol 안이게, 24 ~ 360 */
export function ringOf(loops: readonly TurnLoop[], tol: number): number {
  let r = 0;
  for (const { points } of loops) for (let k = 1; k < points.length; k += 2) r = Math.max(r, points[k]!);
  const n = r > tol ? Math.ceil(Math.PI / Math.acos(1 - tol / r)) : 24;
  return Math.max(24, Math.min(360, Math.ceil(n / 4) * 4));
}

/** 이웃한 두 선의 꺾임이 이보다 작으면 매끈하게 잇는다 */
const SMOOTH = Math.cos((25 * Math.PI) / 180);

/** 윤곽을 축(Z) 둘레로 돌린 그물. origin을 뺀 좌표이고, 선마다 두 테두리를 따로 두어 귀가 날카롭다(닫힌 입체는 turnTriangles) */
export function revolve(loops: readonly TurnLoop[], ring: number, origin: readonly number[], paint: (skin: number, r: number) => Rgb): TurnMesh {
  let lines = 0;
  for (const { points: p } of loops) for (let k = 0, n = p.length; k < n; k += 2) if (p[k + 1]! > 0 || p[(k + 3) % n]! > 0) lines++;
  const wide = ring + 1;
  const out: TurnMesh = { positions: new Float32Array(lines * wide * 6), normals: new Float32Array(lines * wide * 6), colors: new Float32Array(lines * wide * 8), indices: new Uint32Array(lines * ring * 6) };
  const [cos, sin] = [new Float64Array(wide), new Float64Array(wide)];
  for (let j = 0; j < wide; j++) [cos[j], sin[j]] = [Math.cos((2 * Math.PI * (j % ring)) / ring), Math.sin((2 * Math.PI * (j % ring)) / ring)];
  let v = 0;
  let t = 0;
  for (const { points: p, skin } of loops) {
    const n = p.length / 2;
    const at = (k: number): [number, number] => [p[((k + n) % n) * 2]!, p[((k + n) % n) * 2 + 1]!];
    /** 선 k의 바깥쪽 법선(살은 왼쪽이라 오른쪽이 바깥) */
    const out2 = (k: number): [number, number] => {
      const [a, b] = [at(k), at(k + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    };
    for (let k = 0; k < n; k++) {
      const [a, b] = [at(k), at(k + 1)];
      if (!(a[1] > 0 || b[1] > 0)) continue;
      const own = out2(k);
      const near = (o: [number, number]): [number, number] => {
        if (own[0] * o[0] + own[1] * o[1] < SMOOTH) return own;
        const l = Math.hypot(own[0] + o[0], own[1] + o[1]);
        return [(own[0] + o[0]) / l, (own[1] + o[1]) / l];
      };
      const base = v / 3;
      for (const [q, m] of [[a, near(out2(k - 1))], [b, near(out2(k + 1))]] as const) {
        const c = paint(skin[k]!, q[1]);
        for (let j = 0; j < wide; j++) {
          out.positions[v] = q[1] * cos[j]! - origin[0]!;
          out.positions[v + 1] = q[1] * sin[j]! - origin[1]!;
          out.positions[v + 2] = q[0] - origin[2]!;
          out.normals[v] = m[1] * cos[j]!;
          out.normals[v + 1] = m[1] * sin[j]!;
          out.normals[v + 2] = m[0];
          out.colors.set([c[0], c[1], c[2], 1], (v / 3) * 4);
          v += 3;
        }
      }
      for (let j = 0; j < ring; j++) {
        const [p0, p1, q0, q1] = [base + j, base + j + 1, base + wide + j, base + wide + j + 1];
        if (b[1] > 0) {
          out.indices.set([p0, q0, q1], t);
          t += 3;
        }
        if (a[1] > 0) {
          out.indices.set([p0, q1, p1], t);
          t += 3;
        }
      }
    }
  }
  return { ...out, indices: out.indices.slice(0, t) };
}

/** 닫힌 입체의 삼각형을 하나씩(꼭짓점을 함께 쓴다 — STL) */
export function turnTriangles(loops: readonly TurnLoop[], ring: number, put: (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) => void): void {
  const [cos, sin] = [new Float64Array(ring + 1), new Float64Array(ring + 1)];
  for (let j = 0; j <= ring; j++) [cos[j], sin[j]] = [Math.cos((2 * Math.PI * (j % ring)) / ring), Math.sin((2 * Math.PI * (j % ring)) / ring)];
  for (const { points: p } of loops)
    for (let k = 0, n = p.length; k < n; k += 2) {
      const [z0, r0, z1, r1] = [p[k]!, p[k + 1]!, p[(k + 2) % n]!, p[(k + 3) % n]!];
      if (!(r0 > 0 || r1 > 0)) continue;
      for (let j = 0; j < ring; j++) {
        const [c, s, d, t] = [cos[j]!, sin[j]!, cos[j + 1]!, sin[j + 1]!];
        if (r1 > 0) put(r0 * c, r0 * s, z0, r1 * c, r1 * s, z1, r1 * d, r1 * t, z1);
        if (r0 > 0) put(r0 * c, r0 * s, z0, r1 * d, r1 * t, z1, r0 * d, r0 * t, z0);
      }
    }
}

export { SKIN_CUT, SKIN_RAPID, SKIN_RAW };
