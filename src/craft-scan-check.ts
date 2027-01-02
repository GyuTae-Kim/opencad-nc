/**
 * 662차: 3D 모형을 다듬은 글을 다시 읽은 이동에서, 줄과 줄 사이에 남는 골과 공구가 닿지 못해 남는 살(순수 셈). 길은 craft-scan.ts, 모형을 파먹는지는 craft-solid-check.ts가 먼저 본다.
 *
 * **남은 높이**: 위에서 본 점에 남는 살의 꼭대기는, 그 점을 지난 이동마다 공구의 밑이 가장 낮았던 높이의 가장 작은 값이다. 볼이 곧게 달리면 식이 닫힌다(둥근 기둥의 밑): 이동이 위에서 본 길이 1에 기울기 m으로 오르고 점이 그 줄에서 h 떨어졌으면,
 * 가장 낮은 데는 점의 발에서 뒤로 m × √((n² − h²) ÷ (1 + m²))만큼 간 자리다(n = 볼의 반지름). 코너 R은 평평한 데 때문에 닫히지 않아, 커지기만 하는 기울기가 0이 되는 데를 반씩 좁힌다.
 *
 * **골의 꼭대기**: 이웃한 두 줄이 남긴 높이는 저마다 제 줄에서 멀어질수록 커지므로 한 데에서만 만난다. 줄을 따라가며 그 만나는 데를 좁혀 찾고, 거기서 모형까지의 가장 가까운 거리에서 남길 살을 뺀 것이 골의 높이다. 가장 높은 것들의 둘레는 더 촘촘히 본다.
 * 위에서 잰 높이로 재면 기운 벽의 골이 부풀고, 줄에 직교한 벽의 살은 벽의 높이만큼 커 보인다.
 *
 * **닿지 못하는 데**: 남은 점에서 가장 가까운 모형의 점에 공구를 꼭 대어 본다(둥근 귀의 가운데를 그 점의 바깥으로 반지름만큼). 거기 선 공구가 모형의 다른 데에 걸리면 이 공구로는 닿을 수 없는 살이다: 안쪽 귀와 볼보다 좁은 골. 걸리지 않는데 골보다 두껍게 남았으면 살이 두꺼워 비운 데다.
 *
 * 일의 양: 줄의 길이 ÷ 줄의 사이 × 이웃 토막(많아야 15만 자리) + 마디 수 × 가장 가까운 세모를 찾는 일.
 */
import { NONE, PIN, Reach, grown, rise, type Tip } from './craft-reach';
import { clumps, type SolidLeft } from './craft-solid-check';
import { MOVE_RAPID } from './model';
import type { GridSpec } from './sim/grid';

/** 다듬기 하나: 읽은 글의 몇째 토막인가와, 넣은 것 */
export interface ScanPass {
  block: number;
  tip: Tip;
  leave: number;
  tol: number;
  along: 'x' | 'y';
  rows: readonly number[];
  /** 살이 두꺼워 비운 토막들(craft-scan.ts) */
  skips: readonly number[];
  step: number;
  /** 평평한 데에 남는 골의 높이 */
  flat: number;
  box: readonly number[] | null;
  floor: number;
  /** 황삭을 따로 한 글이면 거기서 모형에 남긴 살 */
  rough: number | null;
}
interface ScanSeeAsk {
  moves: { count: number; kind: ArrayLike<number>; points: ArrayLike<number> };
  /** 이동마다 몇째 토막인가와, 그 토막들의 공구 */
  tool: ArrayLike<number>;
  tips: readonly Tip[];
  passes: readonly ScanPass[];
  spec: GridSpec;
  /** 깎아 본 소재의 높이. known = 황삭까지 한 글이라 그대로 믿는다. 아니면 앞의 황삭이 모형에 넣은 살까지만 남겼다고 본다 */
  left: Float32Array;
  known: boolean;
  mm: number;
}
export interface ScanRest {
  /** 다듬은 데에 남은 가장 높은 골과 그 자리 */
  high: { h: number; x: number; y: number; z: number } | null;
  /** 모형을 위에서 본 넓이 가운데, 넣은 골의 한 배 반보다 높게 남은 몫 */
  share: number;
  /** 공구가 닿지 못했거나 살이 두꺼워 비운 데. narrow = 이 공구로는 닿을 수 없음 */
  left: (SolidLeft & { narrow: boolean })[];
  /** 볼의 끝이 문지르는 평평한 데: 높이와 넓이(넓은 것부터) */
  flats: { z: number; area: number }[];
  /** 황삭을 따로 한 글이면 다듬기 앞의 소재(마디마다의 높이): 모형을 모든 쪽으로 넣은 살만큼 부풀린 것. 자루와 홀더가 닿는지 볼 때 쓴다 */
  before: Float32Array | null;
  /** 마디마다 0 넣은 대로, 1 골이 더 높음, 2 공구가 닿지 못하거나 비움, 3 모형의 밖, 4 다듬을 네모의 밖 */
  paint: { nx: number; ny: number; look: Uint8Array };
}

const SLICE = 60;
/** 골을 볼 자리의 수 */
const SPOTS = 150_000;

/** 곧은 이동을 한 공구가 그 점에 남기는 높이(닿지 않으면 Infinity). 이동은 위에서 본 두 끝과 높이 */
export function sweptAt(t: Tip, ax: number, ay: number, az: number, bx: number, by: number, bz: number, x: number, y: number): number {
  const [dx, dy, dz] = [bx - ax, by - ay, bz - az];
  const A = dx * dx + dy * dy;
  const B = (ax - x) * dx + (ay - y) * dy;
  const C = (ax - x) * (ax - x) + (ay - y) * (ay - y);
  if (!(A > 1e-18)) return C < t.r * t.r ? Math.min(az, bz) + rise(t, Math.sqrt(C)) : Infinity;
  const h2 = Math.max(0, C - (B * B) / A);
  if (h2 >= t.r * t.r) return Infinity;
  // 공구가 그 점을 덮는 구간
  const w = Math.sqrt((t.r * t.r - h2) * A);
  const [lo, hi] = [Math.max(0, (-B - w) / A), Math.min(1, (-B + w) / A)];
  if (lo > hi) return Infinity;
  const at = (s: number): number => az + dz * s + rise(t, Math.min(t.r, Math.sqrt(Math.max(0, (A * s + 2 * B) * s + C))));
  if (!dz) return at(Math.max(lo, Math.min(hi, -B / A)));
  let s: number;
  if (!t.flat) s = (-dz * Math.sqrt((t.nose * t.nose - h2) / (1 + (dz * dz) / A)) - B) / A;
  else {
    let [p, q] = [lo, hi];
    for (let k = 0; k < 40; k++) {
      const m = (p + q) / 2;
      const d = Math.sqrt(Math.max(0, (A * m + 2 * B) * m + C));
      const e = d - t.flat;
      const g = e <= 0 ? dz : dz + (e / Math.sqrt(Math.max(1e-30, t.nose * t.nose - e * e))) * ((A * m + B) / d);
      if (g < 0) p = m;
      else q = m;
    }
    s = (p + q) / 2;
  }
  return Math.min(at(Math.max(lo, Math.min(hi, s))), at(lo), at(hi));
}

/** 줄 하나의 토막들: 줄을 따라 작은 자리부터 [u, z, u, z] */
type Row = Float64Array;

export function* seeScan(reach: Reach, top: Float32Array, q: ScanSeeAsk): Generator<number, ScanRest> {
  const { moves: m, mm, spec } = q;
  const tiny = 1e-6 / mm;
  const { nx, ny, dx, dy, x0, y0 } = spec;
  const floor = q.passes.reduce((z, p) => Math.min(z, p.floor), Infinity);
  const cell = Math.max(dx, dy);
  let end = performance.now() + SLICE;
  const late = (): boolean => performance.now() > end;
  const rest = (): void => void (end = performance.now() + SLICE);
  const passes = q.passes.map((p) => ({ ...p, turn: p.along === 'y', lines: [] as Row[] }));
  // ── 읽은 이동을 줄과, 어디서나 찾을 칸에 나눠 담기 ──
  const index = new Shelf(passes.reduce((r, p) => Math.max(r, p.tip.r), 0));
  const close = 2e-3 / (mm > 1 ? 10 : 1);
  for (const [n, p] of passes.entries()) {
    const own: number[][] = p.rows.map(() => []);
    for (let i = 0; i < m.count; i++) {
      if (q.tool[i] !== p.block || m.kind[i] === MOVE_RAPID) continue;
      const at = (k: number): number => m.points[i * 3 + k]!;
      const [ax, ay, az, bx, by, bz] = [at(0), at(1), at(2), at(3), at(4), at(5)];
      if (!Number.isFinite(ax + ay + az + bx + by + bz)) continue;
      index.add(n, ax, ay, az, bx, by, bz);
      const [ua, va, ub, vb] = p.turn ? [ay, -ax, by, -bx] : [ax, ay, bx, by];
      const k = Math.round((va - p.rows[0]!) / p.step);
      if (k < 0 || k >= own.length || Math.abs(va - p.rows[k]!) > close || Math.abs(vb - p.rows[k]!) > close) continue;
      if (ua <= ub) own[k]!.push(ua, az, ub, bz);
      else own[k]!.push(ub, bz, ua, az);
    }
    p.lines = own.map((l) => {
      const order = Array.from({ length: l.length / 4 }, (_, k) => k).sort((a, b) => l[a * 4]! - l[b * 4]! || l[a * 4 + 2]! - l[b * 4 + 2]!);
      return Float64Array.from(order.flatMap((k) => l.slice(k * 4, k * 4 + 4)));
    });
  }
  index.pack();
  if (late()) {
    yield 0.05;
    rest();
  }
  /** 모든 다듬기가 그 점에 남긴 높이 */
  const swept = (x: number, y: number): number => index.low(x, y, passes);
  // 황삭까지 한 글이면 그 이동들이 남긴 높이도 마디가 아니라 이동에서 바로 낸다
  const before = new Shelf(q.tips.reduce((r, t) => Math.max(r, t.r), 0));
  for (let i = 0; q.known && i < m.count; i++) {
    const b = q.tool[i]!;
    const at = (k: number): number => m.points[i * 3 + k]!;
    if (m.kind[i] === MOVE_RAPID || passes.some((p) => p.block === b) || !Number.isFinite(at(0) + at(1) + at(2))) continue;
    before.add(b, at(0), at(1), at(2), at(3), at(4), at(5));
    if (i % 256 === 255 && late()) {
      yield 0.05;
      rest();
    }
  }
  before.pack();
  const others = q.tips.map((tip) => ({ tip }));
  // 황삭을 따로 한 글이면 다듬기 앞의 소재는 모형을 모든 쪽으로 넣은 살만큼 부풀린 것이다: 둥근 바늘이 얹히는 높이(밑)에 반지름을 더하면 그 윗면이다
  const swell = passes.reduce((w, p) => Math.max(w, p.rough ?? 0), 0);
  const ball: Tip = { flat: 0, nose: swell, slope: 0, r: Math.max(swell, 1e-7) };
  const swollen = (x: number, y: number): number => Math.min(spec.top, Math.max(floor, reach.over(ball, x, y, NONE) + swell));
  const raw = q.known ? null : new Float32Array(nx * ny);
  for (let j = 0; raw && j < ny; j++) {
    for (let i = 0; i < nx; i++) raw[j * nx + i] = swollen(x0 + i * dx, y0 + j * dy);
    if (late()) {
      yield 0.05;
      rest();
    }
  }
  const left = raw ? q.left.map((h, k) => Math.min(h, raw[k]!)) : q.left;
  /** 그 점에 남은 소재의 꼭대기 */
  const stock = (x: number, y: number): number => Math.min(swept(x, y), q.known ? Math.min(spec.top, before.low(x, y, others)) : swollen(x, y));
  const fit = 0.01 / mm;
  const want = passes.reduce((w, p) => Math.min(w, p.flat), Infinity);
  const lim = 1.5 * want + passes.reduce((w, p) => Math.max(w, p.tol), 0);
  /** 공구의 가운데가 지날 수 있었던 자리인가: 곁의 두 줄이 거기를 살이 두껍다고 비우지 않았으면 그렇다 */
  const driven = (p: (typeof passes)[number], u: number, v: number): boolean => {
    const k = Math.floor((v - p.rows[0]!) / p.step);
    for (let i = 0; i < p.skips.length; i += 3) if ((p.skips[i] === k || p.skips[i] === k + 1) && u >= p.skips[i + 1]! && u <= p.skips[i + 2]!) return false;
    return true;
  };
  const world = (p: (typeof passes)[number], u: number, v: number): [number, number] => (p.turn ? [-v, u] : [u, v]);
  /** 모형의 그 점에 꼭 댄 공구가 다른 데에 걸리지 않는 다듬기가 하나라도 있나. n = 그 점에서 바깥. went면 그 공구가 정말 거기를 지났을 때만 */
  const fits = (p: { x: number; y: number; z: number }, nx: number, ny: number, nz: number, went: boolean): boolean =>
    passes.some((a) => {
      // 길을 지을 때의 공구(남길 살과 벗어남의 0.4배까지 부풀린 것)로 댄다: 지름이 꼭 같은 골에는 들어가지 못한다
      const pad = a.leave + 0.4 * a.tol;
      const r = pad + a.tip.nose;
      const flat = Math.hypot(nx, ny);
      const out = r + (flat > 1e-9 ? a.tip.flat / flat : 0);
      const [x, y, z] = [p.x + nx * out, p.y + ny * out, p.z + nz * r - a.tip.nose];
      if (z < a.floor - fit || (a.box && (x < a.box[0]! - fit || y < a.box[1]! - fit || x > a.box[2]! + fit || y > a.box[3]! + fit))) return false;
      if (went && !(a.turn ? driven(a, y, -x) : driven(a, x, y))) return false;
      // 다른 데에 걸려 g만큼 들려야 하면, 그 점에는 볼이 비킨 만큼 남는다: 점에서 바깥으로 t만큼 간 데가 볼의 겉이면 |(t − r)n − g·위| = r. 세모끼리 안으로 조금 꺾인 데에 걸리는 것(골의 크기까지)은 닿은 것으로 본다
      // 꼭 닿은 면이 셈의 끝자리에서 걸리지 않게 머리카락만큼 가늘게 댄다
      const thin = pad - 0.3 * fit;
      const base = z - thin + a.tol;
      const g = reach.over(grown(a.tip, thin), x, y, base) - base;
      const s = r * r - g * g * (1 - nz * nz);
      return g <= 0 || (s > 0 && r + g * nz - Math.sqrt(s) <= fit + lim);
    });
  /**
   * 그 점에서 가장 가까운 모형. 위에서 보이지 않는 밑은 찬 것으로 본다(craft-solid-check.ts와 같다): 옆에 그 점보다 높이 솟은 모형이 더 가까이 있으면 그 기둥의 옆까지다.
   * 챙의 옆면을 따라 선 얇은 살이, 챙의 아래에서는 가까운 면이 없어 챙의 높이만큼 두꺼워 보이는 것을 막는다
   */
  const footAt = (x: number, y: number, z: number, far: number): Foot | null => {
    const f = reach.foot(x, y, z, far);
    const higher = (r: number): boolean => reach.over({ flat: r, nose: 0, slope: 0, r }, x, y, z + tiny, true) > z + tiny;
    let hi = (f ? f.d : far) * 0.999;
    if (!(hi > 2 * tiny) || !higher(hi)) return f;
    let lo = 0;
    for (let i = 0; i < 20; i++) {
      const r = (lo + hi) / 2;
      if (higher(r)) hi = r;
      else lo = r;
    }
    return { d: hi, x, y, z, hung: true };
  };
  /** 그 점에서 모형까지가 모두 살인가(깎아 본 마디의 높이로). 사이가 비었으면 그 모형에 붙은 살이 아니다 */
  const joined = (x: number, y: number, z: number, f: Foot): boolean =>
    !!f.hung ||
    f.d < 2 * cell ||
    [0.25, 0.5, 0.75].every((w) => {
      const [i, j] = [Math.floor((x + (f.x - x) * w - x0) / dx), Math.floor((y + (f.y - y) * w - y0) / dy)];
      let h = -Infinity;
      for (let b = Math.max(0, j); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i); a <= Math.min(nx - 1, i + 1); a++) h = Math.max(h, left[b * nx + a]!);
      return h === -Infinity || h >= z + (f.z - z) * w - fit;
    });
  /** 그 점에 붙은 모형: 가장 가까운 데와 사이가 비었으면 바로 밑의 모형 위에 선 살이고, 밑에도 모형이 없으면 모형의 밖에 선 소재라 세지 않는다 */
  const stands = (x: number, y: number, z: number, f: Foot | null): Foot | null => {
    if (!f || joined(x, y, z, f)) return f;
    const low = reach.over(PIN, x, y, NONE);
    const on = Math.max(low, floor);
    return low > NONE && z > on ? { d: z - on, x, y, z: on, ...(low < floor - fit ? { bare: true as const } : {}) } : null;
  };
  /** 그 점의 가장 가까운 모형에 공구를 댈 수 있었나 */
  const reached = (x: number, y: number, z: number, f: Foot, went: boolean): boolean => !f.bare && (!!f.hung || fits(f, (x - f.x) / f.d, (y - f.y) / f.d, (z - f.z) / f.d, went));
  const least = passes.reduce((l, p) => Math.min(l, p.leave), Infinity);
  /** 그 점에 h만큼 높이 남았을 때의 골: 모형까지의 거리에서 남길 살을 뺀 것과, 공구가 닿을 수 있는 데인가. 모형의 것이 아니면 null */
  const thickAt = (x: number, y: number, h: number, more: number): { h: number; on: boolean } | null => {
    const up = h - floor;
    if (!(up > tiny) || !Number.isFinite(h)) return null;
    const solid = reach.over(PIN, x, y, floor - 1);
    if (h - Math.max(solid, floor) - least <= more) return null;
    const f = stands(x, y, h, footAt(x, y, h, solid > floor ? h - solid + tiny : up));
    if (!f || f.d - least <= more || f.z < floor - fit) return null;
    return { h: f.d - least, on: f.d > tiny && reached(x, y, h, f, true) };
  };

  // ── 줄과 줄 사이 ──
  let high: ScanRest['high'] = null;
  interface Near { h: number; n: number; k: number; u: number; du: number }
  let best: Near[] = [];
  /** 두 줄 사이에서 u를 지나는 단면의 가장 높은 골. more보다 높지 않으면 null */
  const crestAt = (n: number, k: number, u: number, more: number): { h: number; x: number; y: number; z: number } | null => {
    const p = passes[n]!;
    const [a, b] = [p.rows[k]!, p.rows[k + 1]!];
    const [la, lb] = [p.lines[k]!, p.lines[k + 1]!];
    const [ca, cb] = [covers(la, u, tiny), covers(lb, u, tiny)];
    if (!ca && !cb) return null;
    const list: number[] = [];
    if (ca && cb) {
      let [lo, hi] = [a, b];
      for (let i = 0; i < 22; i++) {
        const v = (lo + hi) / 2;
        if (rowAt(p.tip, la, u, v - a) < rowAt(p.tip, lb, u, b - v)) lo = v;
        else hi = v;
      }
      list.push((lo + hi) / 2);
    } else for (const w of [0.25, 0.5, 0.75, 1]) list.push(ca ? a + (b - a) * w : b - (b - a) * w);
    let out: { h: number; x: number; y: number; z: number } | null = null;
    for (const v of list) {
      const [x, y] = world(p, u, v);
      const z = stock(x, y);
      const t = thickAt(x, y, z, Math.max(more, out?.h ?? 0));
      if (t?.on) out = { h: t.h, x, y, z };
    }
    return out;
  };
  const size = passes.reduce((s, p) => s + p.lines.reduce((w, l) => w + (l.length ? l[l.length - 2]! - l[0]! : 0), 0), 0);
  for (const [n, p] of passes.entries()) {
    const du = Math.max(Math.min(p.step, p.tip.r / 3), size / SPOTS);
    for (let k = 0; k + 1 < p.rows.length; k++) {
      const ends = [p.lines[k]!, p.lines[k + 1]!].filter((l) => l.length);
      if (!ends.length) continue;
      const [u0, u1] = [ends.reduce((w, l) => Math.min(w, l[0]!), Infinity), ends.reduce((w, l) => Math.max(w, l[l.length - 2]!), -Infinity)];
      const c = Math.max(1, Math.ceil((u1 - u0) / du));
      for (let i = 0; i <= c; i++) {
        const u = u0 + ((u1 - u0) * i) / c;
        const got = crestAt(n, k, u, (high?.h ?? 0) * 0.8);
        if (!got) continue;
        best.push({ h: got.h, n, k, u, du: (u1 - u0) / c });
        if (!high || got.h > high.h) high = got;
      }
      if (best.length > 4000) best = best.sort((a, b) => b.h - a.h).slice(0, 200);
      if (late()) {
        yield 0.05 + (0.45 * (n + k / p.rows.length)) / passes.length;
        rest();
      }
    }
  }
  // 가장 높은 것들은 두 자리 사이를 더 촘촘히
  for (const b of best.sort((a, c) => c.h - a.h).slice(0, 24)) {
    let [at, half] = [b.u, b.du];
    let most = b.h;
    for (let i = 0; i < 9; i++, half /= 2)
      for (const u of [at - half / 2, at + half / 2]) {
        const got = crestAt(b.n, b.k, u, most);
        if (!got) continue;
        [at, most] = [u, got.h];
        if (got.h > (high?.h ?? 0)) high = got;
      }
    if (late()) {
      yield 0.5;
      rest();
    }
  }

  // ── 마디마다: 그림과, 공구가 닿지 못한 데 ──
  const look = new Uint8Array(nx * ny);
  /** 마디에 남은 살(남길 살을 뺀 것). 볼 것이 없으면 0 */
  const thick = new Float32Array(nx * ny);
  const solid = (k: number): number => Math.max(top[k]!, floor);
  const outside = (x: number, y: number): boolean => passes.every((p) => p.box && (x < p.box[0]! || y < p.box[1]! || x > p.box[2]! || y > p.box[3]!));
  /**
   * 벽 곁의 얇은 살은 마디와 마디 사이에서 가장 두껍다: 가장 가까운 모형에서 옆으로 멀어지며 살이 끝나는 데까지 더 본다. went면 공구가 닿을 수 있던 데까지만.
   * enough보다 두꺼울 수 없으면 거기서 그친다(옆으로 간 만큼의 두 배까지 두꺼워질 수 있다고 본다: 같은 높이에서는 간 만큼까지다)
   */
  const sharpen = (x: number, y: number, z: number, f: Foot, went: boolean, enough = 0): { h: number; x: number; y: number; z: number; f: Foot } => {
    let out = { h: f.d - least, x, y, z, f };
    const flat = Math.hypot(x - f.x, y - f.y);
    if (flat < 1e-3 * f.d) return out;
    const [nu, nv] = [(x - f.x) / flat, (y - f.y) / flat];
    const at = (s: number): typeof out | null => {
      const [a, b] = [x + nu * s, y + nv * s];
      const h = stock(a, b);
      if (!(h > floor + tiny) || !Number.isFinite(h) || outside(a, b)) return null;
      const g = stands(a, b, h, footAt(a, b, h, h - floor + tiny));
      return g && g.z >= floor - fit && (!went || reached(a, b, h, g, true)) ? { h: g.d - least, x: a, y: b, z: h, f: g } : null;
    };
    let [good, bad] = [0, NaN];
    for (let s = cell / 3; s < 1.7 * cell; s += cell / 3) {
      const p = at(s);
      if (!p || p.h < out.h) {
        bad = s;
        break;
      }
      [good, out] = [s, p];
    }
    for (let i = 0; i < 10 && bad === bad && out.h + 2 * (bad - good) > enough; i++) {
      const s = (good + bad) / 2;
      const p = at(s);
      if (p && p.h >= out.h) [good, out] = [s, p];
      else bad = s;
    }
    return out;
  };
  for (let j = 0; j < ny; j++) {
    const y = y0 + j * dy;
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = x0 + i * dx;
      const on = top[k]! > floor - fit;
      look[k] = on ? (outside(x, y) ? 4 : 0) : 3;
      if (left[k]! - solid(k) - least <= Math.min(lim, high?.h ?? 0) || outside(x, y)) continue;
      const f = stands(x, y, left[k]!, footAt(x, y, left[k]!, on ? left[k]! - top[k]! + tiny : left[k]! - floor));
      if (!f || f.z < floor - fit || !(f.d > tiny)) continue;
      // 남길 살보다 얇은 마디도 그 너머에 더 두꺼운 살이 설 수 있으니, 볼 것으로 적어 둔다
      thick[k] = f.d > least - 1.5 * cell ? Math.max(tiny, f.d - least) : 0;
    }
    if (late()) {
      yield 0.5 + (0.3 * j) / ny;
      rest();
    }
  }
  // 두꺼운 것부터, 공구가 닿을 수 있었던 데의 가장 두꺼운 것을 찾는다. 마디의 너머는 바깥으로 더 두꺼운 이웃이 없을 때만 본다
  const order = Array.from(thick.keys()).filter((k) => thick[k]! > 0 && thick[k]! + 1.7 * cell > (high?.h ?? 0));
  order.sort((a, b) => thick[b]! - thick[a]!);
  /** 둘레에 더 두꺼운 마디가 없나: 그 너머에서 살이 더 두꺼워질 수 있는 마디 */
  const ends = (k: number): boolean => {
    const [i, j, t] = [k % nx, Math.floor(k / nx), thick[k]!];
    for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) if (thick[b * nx + a]! > t + 0.3 * cell) return false;
    return true;
  };
  /**
   * 벽을 오르내리는 줄들 사이에 곧게 선 골은 줄의 가운데에서 가장 두껍다: 마디가 그 가운데에서 비켜 있으면 얇게 본다. 벽을 따라 양쪽으로 반씩 좁혀 옮기며, 조금 안쪽에서 다시 바깥으로 더 본다
   */
  const along = (p: ReturnType<typeof sharpen>, went: boolean): typeof p => {
    let best = p;
    for (let d = cell / 2; d > cell / 40; d /= 2) {
      const flat = Math.hypot(best.x - best.f.x, best.y - best.f.y);
      if (flat < 1e-3 * best.f.d) return best;
      const [nu, nv] = [(best.x - best.f.x) / flat, (best.y - best.f.y) / flat];
      const back = flat - Math.min(0.4 * flat, cell);
      for (const v of [d, -d]) {
        const [x, y] = [best.f.x + nu * back - nv * v, best.f.y + nv * back + nu * v];
        const z = stock(x, y);
        if (!(z > floor + tiny) || !Number.isFinite(z) || outside(x, y)) continue;
        const f = stands(x, y, z, footAt(x, y, z, z - floor + tiny));
        if (!f || !(f.d > tiny) || f.z < floor - fit || (went && !reached(x, y, z, f, true))) continue;
        const q = sharpen(x, y, z, f, went, best.h);
        if (q.h > best.h && (!went || reached(q.x, q.y, q.z, q.f, true))) best = q;
      }
    }
    return best;
  };
  /** 마디가 골의 가운데에서 비켜 있어 얇게 볼 수 있는 만큼: 줄의 사이의 반에서 볼이 선 기울기 × 칸의 대각선의 반 */
  const shy = passes.reduce((w, p) => Math.max(w, ((e) => (e / Math.sqrt(Math.max(1e-12, p.tip.nose * p.tip.nose - e * e))) * 0.71 * cell)(Math.min(0.95 * p.tip.nose, Math.max(0, p.step / 2 - p.tip.flat)))), 0);
  /** 마디의 너머에서 그때까지의 가장 높은 골에 가깝거나 더 두꺼웠던 것과, 공구가 닿은 데 */
  const beyond: [number, number, boolean, ReturnType<typeof sharpen>][] = [];
  for (const [n, k] of order.entries()) {
    const t = thick[k]!;
    const most = high?.h ?? 0;
    if (t + 1.7 * cell + shy <= most) break;
    const last = ends(k);
    if (!last && t <= most) continue;
    const [x, y, z] = [x0 + (k % nx) * dx, y0 + Math.floor(k / nx) * dy, left[k]!];
    const f = stands(x, y, z, footAt(x, y, z, t + least + cell));
    const on = !!f && reached(x, y, z, f, true);
    if (!f || (!last && !on)) continue;
    let p = sharpen(x, y, z, f, false, most - shy);
    if (p.h <= most - shy) continue;
    let went = reached(p.x, p.y, p.z, p.f, true);
    if (last) beyond.push([k, p.h, went, p]);
    // 너머가 공구가 닿지 못한 데면, 닿을 수 있던 데까지만 다시 본다
    if (!went && on) [p, went] = [sharpen(x, y, z, f, true), true];
    if (went && p.h > most) high = { h: p.h, x: p.x, y: p.y, z: p.z };
    if (late()) {
      yield 0.8 + (0.15 * n) / order.length;
      rest();
    }
  }
  // 벽에 선 골의 가운데를 찾아 간다: 닿은 데의 것 가운데 가장 높은 골에 가까운 것들만
  beyond.sort((a, b) => b[1] - a[1]);
  for (const [, h, went, p] of beyond.filter((v) => v[2] && v[1] > (high?.h ?? 0) - shy).slice(0, 200)) {
    if (!went || h <= (high?.h ?? 0) - shy) continue;
    const q = along(p, true);
    if (q.h > (high?.h ?? 0)) high = { h: q.h, x: q.x, y: q.y, z: q.z };
    if (late()) {
      yield 0.95;
      rest();
    }
  }
  /** 이보다 두꺼우면 다듬은 데의 골이 아니다: 공구가 닿지 못했거나 비운 데다 */
  const ceiling = (high?.h ?? 0) * 1.02 + fit;
  let [all, over] = [0, 0];
  for (let k = 0; k < look.length; k++) {
    if (look[k] === 4) continue;
    all += +(look[k] === 0);
    if (thick[k]! <= Math.min(lim, ceiling)) continue;
    over += +(look[k] === 0 && thick[k]! > lim);
    // 가장 높은 골에 가까우면 거기가 정말 지나간 데인지 본다: 비운 데의 가장자리가 마디 사이에서 골보다 높을 수 있다
    const [x, y] = [x0 + (k % nx) * dx, y0 + Math.floor(k / nx) * dy];
    const never = thick[k]! > 0.8 * (high?.h ?? 0) && thick[k]! <= ceiling && ((f) => !!f && !reached(x, y, left[k]!, f, true))(footAt(x, y, left[k]!, thick[k]! + least + cell));
    if (thick[k]! > ceiling || never) look[k] = 2;
    else if (look[k] === 0) look[k] = 1;
  }
  // 공구가 닿지 못한 살도 마디와 마디 사이에서만 골보다 두꺼울 수 있다: 그런 데도 표에 넣는다
  let tries = 200;
  const tips = new Map<number, ReturnType<typeof sharpen>>();
  for (const [k, h, went, p] of beyond) {
    // 공구가 닿지 못한 것은 가장 높은 골을 조금만 넘어도 적는다
    const bar = went ? ceiling : (high?.h ?? 0) * 1.001 + tiny;
    if (h <= bar - shy || look[k] === 2) continue;
    const at = h > bar || tries-- <= 0 ? p : along(p, false);
    if (at.h > bar) {
      [look[k], thick[k]] = [2, at.h];
      tips.set(k, at);
    }
    if (late()) {
      yield 0.97;
      rest();
    }
  }
  const spots = clumps(look, thick, left, solid, spec).flatMap((c) => {
    const p = tips.get(Math.round((c.y - y0) / dy) * nx + Math.round((c.x - x0) / dx)) ?? sharpen(c.x, c.y, c.z, stands(c.x, c.y, c.z, footAt(c.x, c.y, c.z, 1e9))!, false);
    return p.h > (high?.h ?? 0) ? [{ ...c, x: p.x, y: p.y, z: p.z, thick: p.h, narrow: !p.f.bare && !reached(p.x, p.y, p.z, p.f, false) }] : [];
  });
  return { high, share: all ? over / all : 0, before: raw, left: spots, flats: flatsOf(reach.t, top, spec, passes, mm), paint: { nx, ny, look } };
}
/** hung = 모형의 면이 아니라 챙의 밑을 채운 기둥의 옆이다. bare = 모형은 바닥 Z보다 낮고 그 위에 선 소재다: 면을 다듬는 길이 지나는 데가 아니다 */
type Foot = NonNullable<ReturnType<Reach['foot']>> & { hung?: true; bare?: true };

/** 줄이 그 자리를 지나나 */
function covers(l: Row, u: number, tiny: number): boolean {
  let [a, b] = [0, l.length / 4];
  while (a < b) {
    const m = (a + b) >> 1;
    if (l[m * 4 + 2]! < u - tiny) a = m + 1;
    else b = m;
  }
  return a < l.length / 4 && l[a * 4]! <= u + tiny;
}
/** 줄 하나가 그 줄에서 d만큼 떨어진 점에 남기는 높이. 일의 양: 공구의 지름 안의 토막 수 */
function rowAt(t: Tip, l: Row, u: number, d: number): number {
  let [a, b] = [0, l.length / 4];
  while (a < b) {
    const m = (a + b) >> 1;
    if (l[m * 4 + 2]! < u - t.r) a = m + 1;
    else b = m;
  }
  let low = Infinity;
  for (let k = a * 4; k < l.length && l[k]! < u + t.r; k += 4) low = Math.min(low, sweptAt(t, l[k]!, 0, l[k + 1]!, l[k + 2]!, 0, l[k + 3]!, u, d));
  return low;
}

/** 이동들을 공구 반지름의 3분의 1만 한 칸에 나눠 담아, 점에 남는 높이를 찾는다 */
class Shelf {
  private readonly raw: number[] = [];
  private readonly who: number[] = [];
  private cells = new Map<number, number[]>();
  private seen = new Uint32Array(0);
  private turn = 0;
  private readonly cell: number;
  /** 둘레의 칸들: 가까운 것부터 */
  private readonly around: { i: number; j: number }[] = [];
  constructor(r: number) {
    this.cell = r / 3;
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) this.around.push({ i, j });
    this.around.sort((a, b) => Math.hypot(a.i, a.j) - Math.hypot(b.i, b.j));
  }
  private key(i: number, j: number): number {
    return (i + 1e6) * 4e6 + j + 1e6;
  }
  add(n: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    const id = this.who.length;
    this.who.push(n);
    this.raw.push(ax, ay, az, bx, by, bz);
    const { cell } = this;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / (cell / 2)));
    let last = NaN;
    for (let k = 0; k <= steps; k++) {
      const key = this.key(Math.floor((ax + ((bx - ax) * k) / steps) / cell), Math.floor((ay + ((by - ay) * k) / steps) / cell));
      if (key === last) continue;
      last = key;
      const l = this.cells.get(key);
      if (!l) this.cells.set(key, [id]);
      else if (l[l.length - 1] !== id) l.push(id);
    }
  }
  /** 칸마다 낮은 이동부터: 이미 찾은 것보다 높은 이동이 나오면 그 칸은 그만 본다 */
  pack(): void {
    this.seen = new Uint32Array(this.who.length);
    const low = (id: number): number => Math.min(this.raw[id * 6 + 2]!, this.raw[id * 6 + 5]!);
    for (const l of this.cells.values()) l.sort((a, b) => low(a) - low(b));
  }
  /**
   * 그 점에 남는 높이. 가까운 칸부터 본다: 칸까지 d 떨어졌으면 거기 든 이동은 저마다의 가장 낮은 끝보다 공구의 밑이 d에서 들린 만큼은 높으므로, 이미 찾은 것보다 낮을 수 없는 칸과 이동은 보지 않는다
   */
  low(x: number, y: number, passes: readonly { tip: Tip }[]): number {
    const { raw, who, cell, seen } = this;
    const turn = ++this.turn;
    let low = Infinity;
    const [ci, cj] = [Math.floor(x / cell), Math.floor(y / cell)];
    for (const { i, j } of this.around) {
      const l = this.cells.get(this.key(ci + i, cj + j));
      if (!l) continue;
      // 토막은 반 칸마다 담겼다: 칸에서 그 반의 대각선까지는 벗어나 있을 수 있다
      const d = Math.hypot(Math.max(0, (ci + i) * cell - x, x - (ci + i + 1) * cell), Math.max(0, (cj + j) * cell - y, y - (cj + j + 1) * cell)) - 0.36 * cell;
      let up = Infinity;
      for (const { tip: t } of passes) if (d < t.r) up = Math.min(up, rise(t, Math.max(0, d)));
      if (up === Infinity) continue;
      for (const id of l) {
        const o = id * 6;
        if (Math.min(raw[o + 2]!, raw[o + 5]!) + up >= low) break;
        if (seen[id] === turn) continue;
        seen[id] = turn;
        const t = passes[who[id]!]!.tip;
        low = Math.min(low, sweptAt(t, raw[o]!, raw[o + 1]!, raw[o + 2]!, raw[o + 3]!, raw[o + 4]!, raw[o + 5]!, x, y));
      }
    }
    return low;
  }
}

/** 볼(평평한 데가 없는 공구)의 끝이 문지르는 평평한 데: 수평인 세모의 높이마다, 위에서 본 마디에서 잰 넓이. 볼의 단면보다 넓은 것만, 넓은 것부터 셋 */
function flatsOf(t: Float64Array, top: Float32Array, { nx, x0, y0, dx, dy }: GridSpec, passes: readonly ScanPass[], mm: number): ScanRest['flats'] {
  const balls = passes.filter((p) => !p.tip.flat);
  const same = 1e-3 / mm;
  const zs: number[] = [];
  for (let o = 0; balls.length && o < t.length; o += 9) {
    const z = t[o + 2]!;
    if (Math.abs(t[o + 5]! - z) < 1e-6 / mm && Math.abs(t[o + 8]! - z) < 1e-6 / mm && balls.some((p) => z > p.floor - same)) zs.push(z);
  }
  zs.sort((a, b) => a - b);
  const all = zs.filter((z, k) => !k || z - zs[k - 1]! > same).map((z) => ({ z, area: 0 }));
  for (let k = 0; all.length && k < top.length; k++) {
    const h = top[k]!;
    let [a, b] = [0, all.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (all[m]!.z < h - same) a = m + 1;
      else b = m;
    }
    const [x, y] = [x0 + (k % nx) * dx, y0 + Math.floor(k / nx) * dy];
    if (a < all.length && all[a]!.z <= h + same && balls.some((p) => !p.box || (x > p.box[0]! && y > p.box[1]! && x < p.box[2]! && y < p.box[3]!))) all[a]!.area += dx * dy;
  }
  const r = balls.reduce((w, p) => Math.max(w, p.tip.r), 0);
  return all.filter((f) => f.area > Math.PI * r * r).sort((a, b) => b.area - a.area).slice(0, 3);
}
