/**
 * 661차: 위에서 내려오는 공구가 3D 모형(세모들)에 닿는 높이(순수 셈). 황삭의 길(craft-solid.ts)과 지은 글의 확인(craft-solid-check.ts)이 쓴다.
 *
 * **공구의 밑**: 축에서 d만큼 떨어진 데의 밑은 공구의 끝보다 f(d)만큼 높다. d ≤ a(평평한 데)에서 0, 그 밖은 둥근 귀면 R − √(R² − (d − a)²), 원뿔이면 (d − a) ÷ tan(날의 각의 반). 반지름 r의 밖에는 공구가 없고, 위로는 끝없이 찼다고 본다.
 *
 * **닿는 높이**: 공구의 축이 (x, y)에 있을 때 세모 T를 파먹지 않는 가장 낮은 끝의 높이는 T의 점 p 가운데 축에서 r 안인 것들의 (p의 z − f(축까지의 거리))의 가장 큰 값이다. f는 볼록하고 커지기만 하므로 이 값은 세모 위에서 오목하다.
 * 그래서 가장 큰 데는 면의 안, 모서리, 꼭짓점 가운데 하나이고, 면의 안에서 찾지 못하면 세 모서리의 것 가운데 가장 큰 것이다.
 *
 * | 닿는 데 | 가장 높은 점 |
 * |---|---|
 * | 면(기울기 G = 가장 가파른 쪽으로 1 갈 때 오르는 높이) | 축에서 가장 가파른 쪽으로 a + R·G ÷ √(1 + G²)만큼 간 점. 높이는 축 밑의 면 + G·a + R·(√(1 + G²) − 1). 원뿔은 G가 날보다 누우면 a, 아니면 r |
 * | 모서리(축에서 h 떨어진 줄, 1 갈 때 m 오름) | 평 바닥은 r의 원 안의 가장 높은 끝. 볼(a = 0)은 발에서 오르는 쪽으로 ρ·m ÷ √(1 + m²), ρ = √(R² − h²). 둥근 귀(a > 0)는 m = f′(d)·s ÷ d가 되는 s를 반씩 좁혀 찾는다. 원뿔은 s = h·c ÷ √(1 − c²), c = m × tan(날의 각의 반) |
 * | 꼭짓점 | 모서리의 끝으로 자른 것 |
 *
 * **옆으로 가는 동안**: 세모 하나에 닿는 높이는 축의 자리에 대해서도 오목하다(세모와, 거꾸로 세운 공구의 합은 볼록하다). 그래서 곧은 이동에서 가장 깊이 파먹는 데를 점을 찍어 보지 않고 좁혀 찾는다.
 *
 * 일의 양: 세모를 공구 반지름의 4분의 1만 한 칸에 나눠 담고, 칸마다의 가장 높은 데를 먼저 보아 지금까지의 답을 넘을 수 없는 칸과 세모는 건너뛴다.
 */

/** 공구의 밑. flat = 평평한 데의 반지름, nose = 귀의 둥근 반지름, slope = 원뿔이면 바깥으로 1 갈 때 오르는 높이, r = 온 반지름 */
export interface Tip {
  flat: number;
  nose: number;
  slope: number;
  r: number;
}
export const tipOf = (dia: number, nose: number): Tip => ({ flat: Math.max(0, dia / 2 - nose), nose, slope: 0, r: dia / 2 });
/** 옆으로 w만큼 굵게 본 공구(벽에 남길 살). 음수면 가늘게 */
export const wider = (t: Tip, w: number): Tip => {
  const nose = Math.min(t.nose, t.r + w);
  return { ...t, flat: Math.max(0, t.flat + w), nose: t.slope ? 0 : nose, r: Math.max(1e-9, t.r + w) };
};
/** 축에서 d 떨어진 데의 밑이 끝보다 얼마나 높은가 */
export function rise(t: Tip, d: number): number {
  const s = d - t.flat;
  if (s <= 0) return 0;
  if (t.slope) return s * t.slope;
  return t.nose - Math.sqrt(Math.max(0, t.nose * t.nose - s * s));
}

/** 662차: 위에서 본 점의 바로 밑에 있는 모형의 높이를 볼 바늘 */
export const PIN: Tip = { flat: 0, nose: 0, slope: 0, r: 1e-7 };
/** 662차: 공구를 모든 쪽으로 by만큼 부풀린 것(면에 수직으로 남길 살) */
export const grown = (t: Tip, by: number): Tip => ({ flat: t.flat, nose: Math.max(0, t.nose + by), slope: 0, r: Math.max(1e-9, t.r + by) });
/** 적는 자리 하나(mm 셋째, inch 넷째) */
export const unitOf = (mm: number): number => (mm > 1 ? 1e-4 : 1e-3);
/** 벗어남으로 넣을 수 있는 가장 작은 값: 이보다 작으면 반올림만으로 모형을 파먹는다 */
export const leastTol = (mm: number): number => 5 * unitOf(mm);

/** 줄의 사이가 step일 때 평평한 데에 남는 골의 높이 */
export function scallopOf(t: Tip, step: number): number {
  return rise(t, Math.min(step / 2, t.r));
}
/** 평평한 데의 골이 high가 되는 줄의 사이 */
export function stepFor(t: Tip, high: number): number {
  const d = t.nose - Math.min(high, t.nose);
  return 2 * (t.flat + Math.sqrt(t.nose * t.nose - d * d));
}

/** 어느 세모에도 닿지 않는다 */
export const NONE = -Infinity;

export class Reach {
  /** 세모의 수 */
  readonly n: number;
  private readonly gx: Float64Array;
  private readonly gy: Float64Array;
  /** 가장 높은 꼭짓점 */
  readonly top: Float64Array;
  private readonly x0: number;
  private readonly y0: number;
  private readonly nx: number;
  private readonly ny: number;
  /** 칸마다 세모들의 처음(그다음 칸의 처음까지)과, 그 칸 안의 가장 높은 데 */
  private readonly from: Uint32Array;
  private readonly list: Uint32Array;
  private readonly high: Float64Array;
  private readonly seen: Uint32Array;
  private turn = 0;
  /** far가 마지막으로 찾은 세모(없으면 −1) */
  private nearest = -1;

  /** t = 세모마다 꼭짓점 셋(아홉 수씩), cell = 칸의 크기 */
  constructor(readonly t: Float64Array, readonly cell: number) {
    const n = (this.n = t.length / 9);
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let k = 0; k < t.length; k += 3) {
      if (t[k]! < x0) x0 = t[k]!;
      if (t[k]! > x1) x1 = t[k]!;
      if (t[k + 1]! < y0) y0 = t[k + 1]!;
      if (t[k + 1]! > y1) y1 = t[k + 1]!;
    }
    [this.x0, this.y0] = [x0, y0];
    this.nx = n ? Math.floor((x1 - x0) / cell) + 1 : 0;
    this.ny = n ? Math.floor((y1 - y0) / cell) + 1 : 0;
    this.gx = new Float64Array(n);
    this.gy = new Float64Array(n);
    this.top = new Float64Array(n);
    this.seen = new Uint32Array(n);
    const cells = this.nx * this.ny;
    this.high = new Float64Array(cells).fill(NONE);
    this.from = new Uint32Array(cells + 1);
    for (let k = 0; k < n; k++) this.plane(k);
    for (let k = 0; k < n; k++) this.each(k, (c) => void this.from[c + 1]!++);
    for (let c = 0; c < cells; c++) this.from[c + 1]! += this.from[c]!;
    const at = this.from.slice();
    this.list = new Uint32Array(this.from[cells]!);
    for (let k = 0; k < n; k++)
      this.each(k, (c, i, j) => {
        this.list[at[c]!++] = k;
        const z = this.most(k, i, j);
        if (z > this.high[c]!) this.high[c] = z;
      });
  }
  /** 면의 기울기(위에서 보면 선인 것은 NaN)와 가장 높은 데 */
  private plane(k: number): void {
    const { t } = this;
    const o = k * 9;
    const [ax, ay, az] = [t[o]!, t[o + 1]!, t[o + 2]!];
    const [ux, uy, uz, vx, vy, vz] = [t[o + 3]! - ax, t[o + 4]! - ay, t[o + 5]! - az, t[o + 6]! - ax, t[o + 7]! - ay, t[o + 8]! - az];
    const det = ux * vy - uy * vx;
    const flat = Math.abs(det) > 1e-10 * Math.max(ux * ux + uy * uy, vx * vx + vy * vy);
    this.gx[k] = flat ? (uz * vy - vz * uy) / det : NaN;
    this.gy[k] = flat ? (vz * ux - uz * vx) / det : NaN;
    this.top[k] = Math.max(az, t[o + 5]!, t[o + 8]!);
  }
  /** 그 칸 안에서 세모가 가장 높을 수 있는 데 */
  private most(k: number, i: number, j: number): number {
    const gx = this.gx[k]!;
    if (gx !== gx) return this.top[k]!;
    const gy = this.gy[k]!;
    const o = k * 9;
    const x = this.x0 + (i + (gx > 0 ? 1 : 0)) * this.cell;
    const y = this.y0 + (j + (gy > 0 ? 1 : 0)) * this.cell;
    return Math.min(this.top[k]!, this.t[o + 2]! + gx * (x - this.t[o]!) + gy * (y - this.t[o + 1]!) + 1e-9);
  }
  /** 세모가 지나는 칸마다(줄마다 세모의 x 구간만) */
  private each(k: number, run: (c: number, i: number, j: number) => void): void {
    const { t, cell, x0, y0, nx, ny } = this;
    const o = k * 9;
    const ya = Math.min(t[o + 1]!, t[o + 4]!, t[o + 7]!);
    const yb = Math.max(t[o + 1]!, t[o + 4]!, t[o + 7]!);
    const j1 = Math.min(ny - 1, Math.floor((yb - y0) / cell));
    for (let j = Math.max(0, Math.floor((ya - y0) / cell)); j <= j1; j++) {
      const lo = Math.max(ya, y0 + j * cell);
      const hi = Math.min(yb, y0 + (j + 1) * cell);
      let [xa, xb] = [Infinity, -Infinity];
      for (let e = 0; e < 9; e += 3) {
        const q = e === 6 ? 0 : e + 3;
        const [px, py, qx, qy] = [t[o + e]!, t[o + e + 1]!, t[o + q]!, t[o + q + 1]!];
        const [l, h] = py < qy ? [py, qy] : [qy, py];
        if (h < lo || l > hi) continue;
        // 모서리를 이 줄의 높이로 자른 두 끝
        for (const y of [Math.max(l, lo), Math.min(h, hi)]) {
          const x = h > l ? px + ((y - py) / (qy - py)) * (qx - px) : px;
          xa = Math.min(xa, x);
          xb = Math.max(xb, x);
        }
        if (h === l) {
          xa = Math.min(xa, qx);
          xb = Math.max(xb, qx);
        }
      }
      if (xa > xb) continue;
      const i1 = Math.min(nx - 1, Math.floor((xb - x0) / cell + 1e-9));
      for (let i = Math.max(0, Math.floor((xa - x0) / cell - 1e-9)); i <= i1; i++) run(j * nx + i, i, j);
    }
  }

  /** 모서리 하나에 닿는 높이(r 안에 없으면 NONE) */
  private edge(p: Tip, x: number, y: number, a: number, b: number): number {
    const { t } = this;
    const [px, py, pz] = [t[a]!, t[a + 1]!, t[a + 2]!];
    const [dx, dy, dz] = [t[b]! - px, t[b + 1]! - py, t[b + 2]! - pz];
    const len = Math.sqrt(dx * dx + dy * dy);
    const { r } = p;
    if (len < 1e-9) {
      const d = Math.sqrt((x - px) * (x - px) + (y - py) * (y - py));
      return d < r ? Math.max(pz, pz + dz) - rise(p, d) : NONE;
    }
    const [ux, uy] = [dx / len, dy / len];
    const l0 = (x - px) * ux + (y - py) * uy;
    const h = Math.abs((x - px) * uy - (y - py) * ux);
    if (h >= r) return NONE;
    const w = Math.sqrt(r * r - h * h);
    const lo = Math.max(0, l0 - w);
    const hi = Math.min(len, l0 + w);
    if (lo >= hi) return NONE;
    const m = Math.abs(dz) / len;
    /** 발에서 오르는 쪽으로 얼마나 */
    let s = h < p.flat ? Math.sqrt(p.flat * p.flat - h * h) : 0;
    if (!p.nose && !p.slope) s = w;
    else if (p.slope) {
      const c = m / p.slope;
      s = Math.max(s, c >= 1 ? w : Math.min(w, (h * c) / Math.sqrt(1 - c * c)));
    } else if (!p.flat) s = (w * m) / Math.sqrt(1 + m * m);
    else {
      let [u, v] = [s, w];
      for (let k = 0; k < 40 && v - u > 1e-7 * r; k++) {
        const q = (u + v) / 2;
        const d = Math.sqrt(h * h + q * q);
        const e = d - p.flat;
        if (e <= 0 || m * Math.sqrt(Math.max(0, p.nose * p.nose - e * e)) * d > e * q) u = q;
        else v = q;
      }
      s = (u + v) / 2;
    }
    const l = dz >= 0 ? l0 + s : l0 - s;
    return this.at(p, pz, dz / len, l0, h, l < lo ? lo : l > hi ? hi : l);
  }
  private at(p: Tip, pz: number, m: number, l0: number, h: number, l: number): number {
    const d = Math.sqrt(h * h + (l - l0) * (l - l0));
    return pz + m * l - rise(p, d < p.r ? d : p.r);
  }

  /**
   * 세모 k가 그 자리에서 공구를 들어 올릴 수 있는 가장 높은 데(밑으로는 얼마든지 낮을 수 있다): 세모가 놓인 끝없는 면에 닿는 높이다. 세모는 그 면의 한 조각이라 이보다 높이 들지 못한다.
   * 곧은 이동을 따라 이 값은 곧게 변하므로, 두 끝에서 길보다 낮으면 그 세모는 보지 않아도 된다. 곧추선 면과 원뿔은 모른다(Infinity)
   */
  private cap(p: Tip, k: number, x: number, y: number): number {
    const gx = this.gx[k]!;
    if (gx !== gx || p.slope) return Infinity;
    const gy = this.gy[k]!;
    const o = k * 9;
    const gg = gx * gx + gy * gy;
    return this.t[o + 2]! + gx * (x - this.t[o]!) + gy * (y - this.t[o + 1]!) + Math.sqrt(gg) * p.flat + p.nose * (Math.sqrt(1 + gg) - 1) + 1e-9;
  }
  /** 세모 k만 볼 때 공구의 끝이 내려갈 수 있는 가장 낮은 높이 */
  one(p: Tip, k: number, x: number, y: number): number {
    const { t } = this;
    const o = k * 9;
    const gx = this.gx[k]!;
    if (gx === gx) {
      const gy = this.gy[k]!;
      const g = Math.sqrt(gx * gx + gy * gy);
      let [cx, cy, d] = [x, y, 0];
      if (g > 0) {
        d = p.slope ? (g < p.slope ? p.flat : p.r) : p.flat + (p.nose * g) / Math.sqrt(1 + g * g);
        cx += (gx / g) * d;
        cy += (gy / g) * d;
      }
      // 닿는 점이 세모 안인가
      const s1 = (t[o + 3]! - t[o]!) * (cy - t[o + 1]!) - (t[o + 4]! - t[o + 1]!) * (cx - t[o]!);
      const s2 = (t[o + 6]! - t[o + 3]!) * (cy - t[o + 4]!) - (t[o + 7]! - t[o + 4]!) * (cx - t[o + 3]!);
      const s3 = (t[o]! - t[o + 6]!) * (cy - t[o + 7]!) - (t[o + 1]! - t[o + 7]!) * (cx - t[o + 6]!);
      if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) return Math.min(this.top[k]!, t[o + 2]! + gx * (cx - t[o]!) + gy * (cy - t[o + 1]!)) - rise(p, d);
      // 닿는 점이 밖에 있으면, 오목한 값의 꼭대기는 그 점 쪽으로 난 모서리에 있다(꼭대기에서 그 점으로 가는 동안 낮아지지 않으므로). 셋의 합은 세모의 넓이의 두 배다
      const det = s1 + s2 + s3;
      return Math.max(s1 * det <= 0 ? this.edge(p, x, y, o, o + 3) : NONE, s2 * det <= 0 ? this.edge(p, x, y, o + 3, o + 6) : NONE, s3 * det <= 0 ? this.edge(p, x, y, o + 6, o) : NONE);
    }
    return Math.max(this.edge(p, x, y, o, o + 3), this.edge(p, x, y, o + 3, o + 6), this.edge(p, x, y, o + 6, o));
  }

  /** 공구의 끝이 내려갈 수 있는 가장 낮은 높이. low보다 낮으면 low. any면 low보다 높은 것을 하나 찾는 대로 그친다 */
  over(p: Tip, x: number, y: number, low: number, any = false): number {
    const { cell, x0, y0, nx, ny, from, list, high, seen, top } = this;
    const { r } = p;
    const turn = ++this.turn;
    let best = low;
    const [ci, cj] = [Math.floor((x - x0) / cell), Math.floor((y - y0) / cell)];
    const far = Math.ceil(r / cell);
    // 가운데 칸에서 바깥으로 네모난 고리를 그리며
    for (let ring = 0; ring <= far; ring++) {
      for (let j = cj - ring; j <= cj + ring; j++) {
        if (j < 0 || j >= ny) continue;
        const dy = Math.max(0, y0 + j * cell - y, y - y0 - (j + 1) * cell);
        if (dy >= r) continue;
        const side = Math.abs(j - cj) === ring;
        for (let i = ci - ring; i <= ci + ring; i += side ? 1 : Math.max(1, 2 * ring)) {
          if (i < 0 || i >= nx) continue;
          const c = j * nx + i;
          if (high[c]! <= best) continue;
          const dx = Math.max(0, x0 + i * cell - x, x - x0 - (i + 1) * cell);
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d >= r) continue;
          const f = rise(p, d);
          if (high[c]! - f <= best) continue;
          for (let q = from[c]!; q < from[c + 1]!; q++) {
            const k = list[q]!;
            if (seen[k] === turn || top[k]! - f <= best) continue;
            seen[k] = turn;
            if (this.cap(p, k, x, y) <= best) continue;
            const v = this.one(p, k, x, y);
            if (v > best) {
              best = v;
              if (any) return best;
            }
          }
        }
      }
    }
    return best;
  }

  /**
   * 곧은 이동이 모형을 얼마나 깊이 파먹나(z로 잰 것. 파먹지 않으면 null)와, 그 자리(이동의 몫)와 세모. any면 하나 찾는 대로 그친다.
   * 세모마다: 옆으로 가장 가까운 데에서 시작해, 오목한 값의 꼭대기를 좁혀 찾는다
   */
  dig(p: Tip, ax: number, ay: number, az: number, bx: number, by: number, bz: number, any = false): { deep: number; s: number; k: number } | null {
    const { cell, x0, y0, nx, ny, from, list, high, seen, top } = this;
    const { r } = p;
    const turn = ++this.turn;
    const low = Math.min(az, bz);
    let worst: { deep: number; s: number; k: number } | null = null;
    const [i0, i1] = [Math.max(0, Math.floor((Math.min(ax, bx) - r - x0) / cell)), Math.min(nx - 1, Math.floor((Math.max(ax, bx) + r - x0) / cell))];
    const [j0, j1] = [Math.max(0, Math.floor((Math.min(ay, by) - r - y0) / cell)), Math.min(ny - 1, Math.floor((Math.max(ay, by) + r - y0) / cell))];
    const half = cell * Math.SQRT1_2;
    const [dx, dy] = [bx - ax, by - ay];
    const ll = dx * dx + dy * dy;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const c = j * nx + i;
        if (high[c]! <= low) continue;
        const [mx, my] = [x0 + (i + 0.5) * cell - ax, y0 + (j + 0.5) * cell - ay];
        const s0 = ll > 0 ? Math.max(0, Math.min(1, (mx * dx + my * dy) / ll)) : 0;
        const d = Math.max(0, Math.sqrt((mx - s0 * dx) ** 2 + (my - s0 * dy) ** 2) - half);
        if (d >= r) continue;
        const f = rise(p, d);
        if (high[c]! - f <= low) continue;
        for (let q = from[c]!; q < from[c + 1]!; q++) {
          const k = list[q]!;
          if (seen[k] === turn || top[k]! - f <= low) continue;
          seen[k] = turn;
          if (this.cap(p, k, ax, ay) <= az && this.cap(p, k, bx, by) <= bz) continue;
          const near = this.beside(k, ax, ay, bx, by);
          if (near.d >= r || top[k]! - rise(p, near.d) <= low) continue;
          const over = (s: number): number => this.one(p, k, ax + s * dx, ay + s * dy) - (az + s * (bz - az));
          // 제자리에서 오르내리면 낮은 끝이 가장 깊다
          const first = ll > 0 ? near.s : az > bz ? 1 : 0;
          let [best, at] = [over(first), first];
          if (ll > 0 && !(any && best > 0)) {
            let [lo, hi] = [0, 1];
            let [el, eh] = [over(0), over(1)];
            if (el > best) [best, at] = [el, 0];
            if (eh > best) [best, at] = [eh, 1];
            for (let n = 0; n < 48 && (hi - lo) * Math.sqrt(ll) > 1e-9 * r; n++) {
              const [u, v] = [lo + (hi - lo) * 0.45, lo + (hi - lo) * 0.55];
              const [eu, ev] = [over(u), over(v)];
              if (eu > best) [best, at] = [eu, u];
              if (ev > best) [best, at] = [ev, v];
              if (any && best > 0) break;
              // 오목한 값은 두 점을 이어 늘인 선을 넘지 못한다: 남은 데의 꼭대기가 이미 찾은 것보다 깊을 수 없으면 그친다
              const gap = v - u;
              const cap = Math.max(eu + (Math.max(0, eu - ev) / gap) * (u - lo), ev + (Math.max(0, ev - eu) / gap) * (hi - v), Math.min(eu + (Math.max(0, eu - el) / (u - lo)) * gap, ev + (Math.max(0, ev - eh) / (hi - v)) * gap));
              if (cap <= Math.max(best > 0 ? best : 0, worst ? worst.deep : 0)) break;
              // 닿지 않는 데는 가장 가까운 자리가 있는 쪽을 남긴다
              if (eu === NONE && ev === NONE ? near.s > v : eu === NONE ? true : ev === NONE ? false : eu < ev) [lo, el] = [u, eu];
              else [hi, eh] = [v, ev];
            }
          }
          if (best > 0 && (!worst || best > worst.deep)) {
            worst = { deep: best, s: at, k };
            if (any) return worst;
          }
        }
      }
    return worst;
  }
  /** 점에서 가장 가까운 세모까지의 거리(far보다 멀면 far) */
  far(x: number, y: number, z: number, far: number): number {
    const { cell, x0, y0, nx, ny, from, list, seen } = this;
    const turn = ++this.turn;
    let best = far;
    this.nearest = -1;
    const [ci, cj] = [Math.floor((x - x0) / cell), Math.floor((y - y0) / cell)];
    for (let ring = 0; (ring - 1) * cell < best; ring++) {
      if (ci - ring >= nx || cj - ring >= ny || ci + ring < 0 || cj + ring < 0) {
        if (ring > Math.max(nx, ny) + Math.abs(ci) + Math.abs(cj)) break;
      }
      for (let j = Math.max(0, cj - ring); j <= Math.min(ny - 1, cj + ring); j++) {
        const side = Math.abs(j - cj) === ring;
        for (let i = ci - ring; i <= ci + ring; i += side ? 1 : Math.max(1, 2 * ring)) {
          if (i < 0 || i >= nx) continue;
          const dx = Math.max(0, x0 + i * cell - x, x - x0 - (i + 1) * cell);
          const dy = Math.max(0, y0 + j * cell - y, y - y0 - (j + 1) * cell);
          if (dx * dx + dy * dy >= best * best) continue;
          const c = j * nx + i;
          for (let q = from[c]!; q < from[c + 1]!; q++) {
            const k = list[q]!;
            if (seen[k] === turn) continue;
            seen[k] = turn;
            const d = this.off(k, x, y, z);
            if (d < best) [best, this.nearest] = [d, k];
          }
        }
      }
    }
    return best;
  }
  /** 662차: 점에서 가장 가까운 세모 위의 점과 거리(far보다 멀면 null) */
  foot(x: number, y: number, z: number, far: number): { d: number; x: number; y: number; z: number } | null {
    const d = this.far(x, y, z, far);
    if (this.nearest < 0) return null;
    const { t } = this;
    const o = this.nearest * 9;
    const at = (a: number, b: number): [number, number, number] => [0, 1, 2].map((k) => t[o + k]! + a * (t[o + 3 + k]! - t[o + k]!) + b * (t[o + 6 + k]! - t[o + k]!)) as [number, number, number];
    const off = (p: readonly number[]): number => Math.hypot(p[0]! - x, p[1]! - y, p[2]! - z);
    const [u, v, w] = [[3, 4, 5], [6, 7, 8]].map((l) => l.map((k, a) => t[o + k]! - t[o + a]!)).concat([[x - t[o]!, y - t[o + 1]!, z - t[o + 2]!]]) as [number[], number[], number[]];
    const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    const [uu, uv, vv, wu, wv] = [dot(u, u), dot(u, v), dot(v, v), dot(w, u), dot(w, v)];
    const det = uu * vv - uv * uv;
    const clip = (c: number): number => (c > 0 ? (c < 1 ? c : 1) : 0);
    const c = uu + vv - 2 * uv > 0 ? clip((vv - uv + wu - wv) / (uu + vv - 2 * uv)) : 0;
    // 세 모서리의 가장 가까운 점과, 발이 안에 있으면 그 점
    const all = [at(uu > 0 ? clip(wu / uu) : 0, 0), at(0, vv > 0 ? clip(wv / vv) : 0), at(c, 1 - c)];
    if (det > 1e-20 * uu * vv) {
      const [a, b] = [(vv * wu - uv * wv) / det, (uu * wv - uv * wu) / det];
      if (a >= 0 && b >= 0 && a + b <= 1) all.push(at(a, b));
    }
    const p = all.reduce((m, e) => (off(e) < off(m) ? e : m));
    return { d, x: p[0], y: p[1], z: p[2] };
  }
  /** 점에서 세모까지: 면에 내린 발이 세모 안이면 그 거리, 아니면 세 모서리 가운데 가장 가까운 것 */
  private off(k: number, x: number, y: number, z: number): number {
    const { t } = this;
    const o = k * 9;
    const [px, py, pz] = [x - t[o]!, y - t[o + 1]!, z - t[o + 2]!];
    const [ux, uy, uz, vx, vy, vz] = [t[o + 3]! - t[o]!, t[o + 4]! - t[o + 1]!, t[o + 5]! - t[o + 2]!, t[o + 6]! - t[o]!, t[o + 7]! - t[o + 1]!, t[o + 8]! - t[o + 2]!];
    const [uu, uv, vv, pu, pv] = [ux * ux + uy * uy + uz * uz, ux * vx + uy * vy + uz * vz, vx * vx + vy * vy + vz * vz, px * ux + py * uy + pz * uz, px * vx + py * vy + pz * vz];
    const det = uu * vv - uv * uv;
    if (det > 1e-20 * uu * vv) {
      const [a, b] = [(vv * pu - uv * pv) / det, (uu * pv - uv * pu) / det];
      if (a >= 0 && b >= 0 && a + b <= 1) return Math.sqrt((px - a * ux - b * vx) ** 2 + (py - a * uy - b * vy) ** 2 + (pz - a * uz - b * vz) ** 2);
    }
    const edge = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): number => {
      const ll = bx * bx + by * by + bz * bz;
      const s = ll > 0 ? Math.max(0, Math.min(1, ((px - ax) * bx + (py - ay) * by + (pz - az) * bz) / ll)) : 0;
      return (px - ax - s * bx) ** 2 + (py - ay - s * by) ** 2 + (pz - az - s * bz) ** 2;
    };
    return Math.sqrt(Math.min(edge(0, 0, 0, ux, uy, uz), edge(0, 0, 0, vx, vy, vz), edge(ux, uy, uz, vx - ux, vy - uy, vz - uz)));
  }
  /** 위에서 본 세모와 곧은 이동이 가장 가까운 데: 거리와 이동의 몫 */
  private beside(k: number, ax: number, ay: number, bx: number, by: number): { d: number; s: number } {
    const { t } = this;
    const o = k * 9;
    const [dx, dy] = [bx - ax, by - ay];
    const ll = dx * dx + dy * dy;
    let [d2, at] = [Infinity, 0];
    const take = (d: number, s: number): void => {
      if (d < d2) [d2, at] = [d, s];
    };
    let inside = 0;
    for (let e = 0; e < 9; e += 3) {
      const q = e === 6 ? 0 : e + 3;
      const [px, py, qx, qy] = [t[o + e]!, t[o + e + 1]!, t[o + q]!, t[o + q + 1]!];
      const [ex, ey] = [qx - px, qy - py];
      inside += Math.sign(ex * (ay - py) - ey * (ax - px));
      // 꼭짓점에서 이동까지
      const s = ll > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / ll)) : 0;
      take((ax + s * dx - px) ** 2 + (ay + s * dy - py) ** 2, s);
      // 이동의 두 끝에서 모서리까지
      const ee = ex * ex + ey * ey;
      for (const [u, x, y] of [[0, ax, ay], [1, bx, by]] as const) {
        const w = ee > 0 ? Math.max(0, Math.min(1, ((x - px) * ex + (y - py) * ey) / ee)) : 0;
        take((px + w * ex - x) ** 2 + (py + w * ey - y) ** 2, u);
      }
      // 서로 가로지르면 0
      const det = dx * ey - dy * ex;
      if (det) {
        const u = ((px - ax) * ey - (py - ay) * ex) / det;
        const w = ((px - ax) * dy - (py - ay) * dx) / det;
        if (u >= 0 && u <= 1 && w >= 0 && w <= 1) take(0, u);
      }
    }
    // 처음부터 세모 안이면 0(가로지르는 모서리가 없을 때)
    if (d2 > 0 && Math.abs(inside) === 3) take(0, 0);
    return { d: Math.sqrt(d2), s: at };
  }
}
