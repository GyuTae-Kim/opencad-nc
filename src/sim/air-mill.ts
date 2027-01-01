/**
 * 617차: 밀링의 이송이 소재에 닿는가 — 이동을 깎기 바로 앞의 높이 지도에서, 길을 칸 하나씩 나눠 본다(순수 셈. 시간으로 바꾸는 것은 air.ts).
 *
 * - **깎음**: 그 칸을 지나는 동안 날이 처음 닿는 마디가 있다. 먼저 날의 앞쪽 가장자리 몇 자리만 보고(대부분 여기서 끝난다), 없으면 둘레의 마디를 모두 본다.
 * - **닿아 있음**: 공구를 재는 한계(칸의 대각선)만큼 옆으로 키우면 닿는 마디가 있다. 벽은 마지막으로 깎인 마디와 그다음 마디 사이 어디에나 있을 수 있다.
 *   높이는 마디마다 꼭 맞으므로 아래로는 키우지 않는다: 다 깎은 바닥을 같은 높이로 다시 지나는 평 끝은 빈 데다(거리 0).
 *   두 마디 사이에 숨은 얇은 벽(air-wall.ts)을 지나는 길도 닿아 있음이다(618차).
 * - **빈 데**: 그 밖. 소재 상자의 겉은 꼭 맞는 자리라 키우지 않는다. 겉에 두께 0으로 닿아 지나는 것은 닿아 있음이다(618차 — 실제 소재가 조금만 커도 깎는다).
 * - 같은 공구가 전에 깎고 지나간 이동과 끝점이 같으면(거꾸로 가도) 벽에 닿아 있어도 깎을 것이 없다: 빈 데이고 거리는 0이다.
 *
 * 다른 면에서도 깎는 프로그램이면(flesh) 그 마디의 기둥에 정말 살이 남았는지 묻는다. 조금이라도 남았으면 닿은 것이다.
 *
 * 일의 양: 길의 칸마다 앞쪽 자리 열셋. 거기서 닿지 않은 데만, 날이 쓸고 갈 둘레에서 공구 끝보다 높은 덩어리의 마디.
 * 거리는 허공의 길이 끝날 때 덩어리 여덟쯤씩 나아가며 재고, 앞에서 잰 거리보다 가까워질 수 없는 데는 건너뛴다.
 */
import { FLAG_CYCLE, FLAG_MACHINE_EST, MOVE_ARC, MOVE_DRILL, MOVE_RAPID, PLANE_AXES } from '../model';
import { AIR_FAR, AirRun, type AirBook, type AirPiece } from './air';
import { lowest, ThinWalls, WALL } from './air-wall';
import type { SimMoves } from './engine';
import { EMPTY, WHOLE, type CutFlesh } from './flesh';
import { BLOCK, type HeightGrid } from './grid';
import { profileAt, type PreparedTool } from './tool';

/** 이만큼(mm) 낮아지지 않는 것은 닿은 것이 아니다(높이 지도의 끝자리) */
const SKIM = 0.001;
/** 깎는 길에 이어져 닿아 있는 채 이보다(칸의 수, 적어도 공구의 지름) 짧게 가는 것은 깎는 중이다 */
const REST = 3;

/** 평 끝의 앞쪽 자리: 축에서 옆으로 반지름의 몫, 1을 넘으면 가장자리에서 안으로 칸의 수(부호는 쪽) */
const SIDES: readonly number[] = [0, 0.35, -0.35, 0.7, -0.7, 1.6, -1.6, 2.5, -2.5, 4, -4, 0.9, -0.9];

/** 공구 끝에서 up만큼 위의 반지름 */
function radiusAt(t: PreparedTool, up: number): number {
  if (t.code === 3) return Math.min(t.r, t.flat + up / t.slope);
  const rc = Math.max(0, t.rc - up);
  return t.code === 0 ? t.r : t.flat + Math.sqrt(Math.max(0, t.rc * t.rc - rc * rc));
}

export class MillAir {
  private readonly run: AirRun;
  private readonly cell: number;
  /** 옆으로 재는 한계 */
  private readonly pad: number;
  private readonly tol: number;
  /** 두 끝이 이만큼까지 어긋나도 같은 길 */
  private readonly slip: number;
  private readonly wide: number;
  private readonly far: number;
  private readonly walls: ThinWalls;
  /** look이 가른 토막: 상태, 처음, 끝(거리) */
  private parts: number[] = [];
  private tool: PreparedTool | null = null;
  private going = -1;
  /** 하고 있는 이동에서 온 거리와, 이미 본 데까지 */
  private off = 0;
  private reach = 0;
  private speed = 0;
  private again = false;
  // ── 칸마다: 1 닿아 있음, 2 깎음 ──
  private bins = new Uint8Array(64);
  private near = new Int32Array(65);
  /** 전에 지난 이동의 표(처음 물을 때 만든다)와, 거기 넣은 이동의 수 */
  private table: Int32Array | null = null;
  private put = 0;
  /** 길의 열쇠: 두 끝의 합과 차이가 든 칸 여섯과, 경계에 걸렸으면 옆 칸의 쪽 */
  private readonly key = new Float64Array(12);

  /** speed = 이동마다 이송(단위/분), mm = 문서 단위로 1 mm */
  constructor(
    private readonly moves: SimMoves,
    private readonly grid: HeightGrid,
    private readonly toolFor: (tool: number) => PreparedTool,
    private readonly rates: Float32Array,
    mm: number,
    private readonly flesh: CutFlesh | null,
    book: AirBook,
    place: (move: number, along: number) => [number, number, number],
  ) {
    const { dx, dy, nx } = grid.spec;
    this.cell = Math.max(dx, dy);
    this.pad = Math.hypot(dx, dy);
    this.tol = SKIM * mm;
    this.slip = this.tol / 10;
    this.wide = Math.ceil(nx / BLOCK);
    this.far = AIR_FAR * mm;
    this.walls = new ThinWalls(moves, grid, toolFor, this.tol);
    this.run = new AirRun(book, mm, (tool) => Math.max(REST * this.cell, 2 * this.toolFor(tool).r), (run, from, to, tool) => this.nearest(run, from, to, this.toolFor(tool)), place);
  }

  begin(i: number): void {
    this.off = 0;
    if (this.going === i) return;
    this.going = i;
    this.reach = 0;
    if (i !== this.next) this.since = Infinity;
    this.next = i + 1;
    const m = this.moves;
    this.run.begin(m.tool[i]!);
    if (m.kind[i] === MOVE_RAPID) {
      this.run.stop();
      this.tool = null;
      this.since = Infinity;
      return;
    }
    this.tool = this.toolFor(m.tool[i]!);
    this.speed = this.rates[i]!;
    this.again = false;
    this.asked = false;
    this.radius = 0;
    this.chord = [-1, 0];
    const a = m.arc[i]!;
    if (m.kind[i] === MOVE_ARC && a >= 0 && a < m.arcPlane.length) {
      const [u, v, w] = PLANE_AXES[m.arcPlane[a]!] ?? PLANE_AXES[0]!;
      this.radius = Math.hypot(m.points[i * 3 + u]! - m.arcCenter[a * 3 + u]!, m.points[i * 3 + v]! - m.arcCenter[a * 3 + v]!);
      this.rise = Math.abs(m.points[i * 3 + 3 + w]! - m.points[i * 3 + w]!) / Math.max(1e-9, Math.abs(m.arcSweep[a]!));
    }
  }

  /** 원호나 나선을 나눈 현의 길이 c → 그 현이 자른 길의 길이. 현은 원호보다 짧다 */
  private arcOf(c: number): number {
    const { radius: r, rise } = this;
    if (!(r > 0) || !(c > 0)) return c;
    if (Math.abs(c - this.chord[0]) < 1e-9 * c) return this.chord[1];
    let [p, q] = [0, Math.PI];
    for (let k = 0; k < 40; k++) {
      const d = (p + q) / 2;
      if (Math.hypot(2 * r * Math.sin(d / 2), rise * d) < c) p = d;
      else q = d;
    }
    const len = Math.max(c, p * Math.hypot(r, rise));
    this.chord = [c, len];
    return len;
  }
  private asked = false;
  /** 623차: 마지막으로 본 선분에서 깎은 데가 없다 */
  private calm = false;
  /** 원호의 반지름(곧은 이동이면 0)과 1라디안마다 오르내리는 높이, 마지막으로 바꾼 현의 길이 */
  private radius = 0;
  private rise = 0;
  private chord: [number, number] = [-1, 0];
  /** 마지막으로 깎은 데에서 온 길 */
  private since = Infinity;
  private next = -1;

  /** 선분 하나를 내리기 바로 앞에(격자의 좌표) */
  segment(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    const t = this.tool;
    if (!t) return;
    const len = this.arcOf(Math.hypot(bx - ax, by - ay, bz - az));
    const at = this.off;
    this.off += len;
    if (!(len > 0) || !Number.isFinite(len) || this.off <= this.reach + 1e-12) return;
    // 나눠 깎던 이동이면 앞서 본 데는 이미 깎였다
    const f = Math.max(0, (this.reach - at) / len);
    this.reach = this.off;
    if (f > 0) [ax, ay, az] = [ax + (bx - ax) * f, ay + (by - ay) * f, az + (bz - az) * f];
    const l = len * (1 - f);
    // 칸보다 짧은 이동은 깎는 중에도 닿는 마디가 없을 수 있다: 칸 하나만큼은 이어서 깎는 것으로 본다(짧은 이동마다 둘레를 다시 보지 않게)
    if ((this.since += l) <= this.cell) return this.run.cut(l, this.speed > 0 ? (l / this.speed) * 60 : 0);
    this.look(t, at + len * f, l, ax, ay, az, bx, by, bz);
  }

  /** 선분이 덩어리의 마디를 낮췄다 */
  lowered(bx: number, by: number): void {
    this.walls.lowered(bx, by, this.going);
  }

  /** 이동을 끝까지 했다 */
  end(): void {
    this.going = -1;
    this.walls.end();
    this.run.commit();
  }
  /** 자리를 모르는 이동을 건너뛴다 */
  skip(): void {
    this.run.stop();
    this.going = -1;
  }
  /** 되감았다 */
  drop(): void {
    if (this.going < 0) return;
    this.going = this.next = -1;
    this.walls.drop();
    this.run.drop();
  }
  /** 다른 면으로 넘어가거나 다 봤다 */
  rest(): void {
    this.run.stop();
  }

  /** 토막 [p, q](거리)를 state로 */
  private give(state: number, at: number, len: number, p: number, q: number, s: readonly [number, number, number, number, number, number]): void {
    const l = q - p;
    if (!(l > 0)) return;
    const sec = this.speed > 0 ? (l / this.speed) * 60 : 0;
    if (state === 2) {
      this.since = len - q;
      return this.run.cut(l, sec);
    }
    if (state === 1 && this.cycled()) return this.run.cut(l, sec);
    const again = state === 1 && this.repeated();
    if (state === 1 && !again) return this.run.touch(l, sec, this.going);
    const on = (v: number): [number, number, number] => [s[0] + ((s[3] - s[0]) * v) / len, s[1] + ((s[4] - s[1]) * v) / len, s[2] + ((s[5] - s[2]) * v) / len];
    this.run.clear({ move: this.going, at: at + p, len: l, sec, a: on(p), b: on(q), ...(again ? { again } : {}) });
  }

  /** 고정 사이클이 구멍 안에서 오르내리는 이동인가: 사이클의 일이라 바꿀 수 있는 길이 아니다(이송으로 나오는 보링 · 탭) */
  private cycled(): boolean {
    const { kind, flags } = this.moves;
    const i = this.going;
    return kind[i] === MOVE_DRILL || (i > 0 && kind[i - 1] === MOVE_DRILL && !!(flags[i]! & FLAG_CYCLE));
  }

  private look(t: PreparedTool, at: number, len: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    const s = [ax, ay, az, bx, by, bz] as const;
    this.parts.length = 0;
    this.part(t, len, ...s);
    const { parts } = this;
    let clear = false;
    for (let k = 0; k < parts.length; k += 3) clear ||= !parts[k];
    const hid = clear && Math.min(az, bz) < this.grid.spec.top - this.tol ? this.hidden(t, ...s) : null;
    for (let k = 0; k < parts.length; k += 3) {
      const [state, p, q] = [parts[k]!, parts[k + 1]!, parts[k + 2]!];
      let from = p;
      if (!state && hid)
        for (const [a, b] of hid) {
          const [f, g] = [Math.max(from, a * len), Math.min(q, b * len)];
          if (!(g > f)) continue;
          this.give(0, at, len, from, f, s);
          this.give(1, at, len, f, g, s);
          from = g;
        }
      this.give(state, at, len, from, q, s);
    }
  }

  /** 두 마디 사이에 숨은 벽에 닿는 구간들(비율, 앞에서부터). 지나간 벽은 날의 아랫면까지 낮춘다 */
  private hidden(t: PreparedTool, ax: number, ay: number, az: number, bx: number, by: number, bz: number): [number, number][] | null {
    const [dx, dy, dz] = [bx - ax, by - ay, bz - az];
    const l2 = dx * dx + dy * dy;
    const bin = this.cell / Math.hypot(dx, dy, dz);
    let out: [number, number][] | null = null;
    const [i0, i1, j0, j1] = this.blocks(Math.min(ax, bx) - t.r - this.cell, Math.max(ax, bx) + t.r, Math.min(ay, by) - t.r - this.cell, Math.max(ay, by) + t.r);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const list = this.walls.of(i, j);
        for (let k = 0; k < list.length; k += WALL) {
          const [wx, wy, top] = [list[k]! - ax, list[k + 1]! - ay, list[k + 2]! - this.tol];
          const on = this.span(t, 0, wx, wy, az, dz, l2, wx * dx + wy * dy, top);
          if (!on) continue;
          (out ??= []).push([on[0], Math.max(on[0] + bin, l2 > 0 ? on[2] : 1)]);
          this.walls.lower(list, k, lowest(t, ax, ay, az, bx, by, bz, list[k]!, list[k + 1]!));
        }
      }
    if (!out) return out;
    out.sort((p, q) => p[0] - q[0]);
    const all: [number, number][] = [];
    for (const e of out) {
      const last = all[all.length - 1];
      if (last && e[0] <= last[1]) last[1] = Math.max(last[1], e[1]);
      else all.push(e);
    }
    return all;
  }

  /** 선분을 깎음 · 닿아 있음 · 빈 데로 가른다(parts에) */
  private part(t: PreparedTool, len: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    const put = (state: number, p: number, q: number): void => {
      if (q > p) this.parts.push(state, p, q);
    };
    const { spec } = this.grid;
    const [dx, dy, dz] = [bx - ax, by - ay, bz - az];
    const R = t.r + this.pad;
    // 날이 소재 상자의 위에 들고 소재 윗면보다 낮은 데만 본다
    if (dz > 0 && Math.hypot(dx, dy) < 1e-9) {
      // 곧장 올라가는 길에는 살이 없다: 공구가 있던 자리의 위는 이미 비어 있다. 고정 사이클이 구멍에서 나오는 것은 사이클의 일이다
      const q = this.cycled() ? Math.max(0, Math.min(1, (this.highest(ax - R, ax + R, ay - R, ay + R) - az) / dz)) : 0;
      put(2, 0, q * len);
      return put(0, q * len, len);
    }
    let [f, g] = [0, 1];
    const within = (from: number, d: number, lo: number, hi: number): void => {
      if (Math.abs(d) < 1e-12) {
        if (from < lo || from > hi) g = -1;
        return;
      }
      const [p, q] = [(lo - from) / d, (hi - from) / d];
      f = Math.max(f, Math.min(p, q));
      g = Math.min(g, Math.max(p, q));
    };
    within(ax, dx, spec.x0 - R, spec.x0 + (spec.nx - 1) * spec.dx + R);
    within(ay, dy, spec.y0 - R, spec.y0 + (spec.ny - 1) * spec.dy + R);
    if (g > f) {
      const [x0, x1] = [ax + dx * f, ax + dx * g];
      const [y0, y1] = [ay + dy * f, ay + dy * g];
      const high = this.highest(Math.min(x0, x1) - R, Math.max(x0, x1) + R, Math.min(y0, y1) - R, Math.max(y0, y1) + R);
      within(az, dz, -Infinity, high - this.tol);
    }
    if (!(g > f)) return put(0, 0, len);
    put(0, 0, f * len);
    const n = Math.max(1, Math.ceil(((g - f) * len) / this.cell - 1e-9));
    if (n > this.bins.length) {
      this.bins = new Uint8Array(n * 2);
      this.near = new Int32Array(n * 2 + 1);
    }
    const { bins } = this;
    bins.fill(0, 0, n);
    const step = (g - f) / n;
    // 앞쪽 가장자리
    const flat = Math.hypot(dx, dy);
    // 623차: 바로 앞이 깎지 않던 데면 여기도 그렇기 쉽다: 낮출 마디가 하나도 없는지부터 본다
    const still = !this.flesh && flat > 1e-9 && this.calm && this.scan(t, ax, ay, az, dx, dy, dz, f, step, 0, n - 1, true);
    if (!still && !this.flesh && flat > 1e-9) for (let k = 0; k < n; k++) if (this.meets(t, ax, ay, az, dx, dy, dz, flat, f + step * k, f + step * (k + 1))) bins[k] = 2;
    for (let k = 0; k < n && !still; k++) {
      if (bins[k]) continue;
      let e = k;
      while (e + 1 < n && !bins[e + 1]) e++;
      this.scan(t, ax, ay, az, dx, dy, dz, f, step, k, e);
      k = e;
    }
    this.calm = true;
    for (let k = 0; k < n; ) {
      if (bins[k] === 2) this.calm = false;
      let e = k + 1;
      while (e < n && bins[e] === bins[k]) e++;
      put(bins[k]!, (f + step * k) * len, (f + step * e) * len);
      k = e;
    }
    put(0, g * len, len);
  }

  /** 네모 안 덩어리들의 가장 높은 마디(없으면 -Infinity) */
  private highest(x0: number, x1: number, y0: number, y1: number): number {
    const { spec, bmax } = this.grid;
    const [i0, i1, j0, j1] = this.blocks(x0, x1, y0, y1);
    let high = -Infinity;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) high = Math.max(high, bmax[j * this.wide + i]!);
    return Math.min(high, spec.top);
  }

  private blocks(x0: number, x1: number, y0: number, y1: number): [number, number, number, number] {
    const s = this.grid.spec;
    const at = (v: number, n: number): number => Math.max(0, Math.min(n - 1, v)) >> 3;
    const [a, b] = [Math.ceil((x0 - s.x0) / s.dx - 1e-9), Math.floor((x1 - s.x0) / s.dx + 1e-9)];
    const [c, d] = [Math.ceil((y0 - s.y0) / s.dy - 1e-9), Math.floor((y1 - s.y0) / s.dy + 1e-9)];
    if (a > s.nx - 1 || b < 0 || c > s.ny - 1 || d < 0) return [0, -1, 0, -1];
    return [at(a, s.nx), at(b, s.nx), at(c, s.ny), at(d, s.ny)];
  }

  /** 비율 u0에서 u1까지 가는 동안 날의 앞쪽이 처음 닿는 마디가 있나(몇 자리만 본다: 거짓이면 모름) */
  private meets(t: PreparedTool, ax: number, ay: number, az: number, dx: number, dy: number, dz: number, flat: number, u0: number, u1: number): boolean {
    const [ux, uy] = [dx / flat, dy / flat];
    const [px, py, pz] = [ax + dx * u1, ay + dy * u1, az + dz * u1];
    const [qx, qy, qz] = [ax + dx * u0, ay + dy * u0, az + dz * u0];
    const { r } = t;
    const c = this.cell;
    /** 축에서 앞으로 w, 옆으로 v인 마디가 이번에 처음 닿나 */
    const hit = (w: number, v: number): boolean => {
      const k = this.nodeAt(px + ux * w - uy * v, py + uy * w + ux * v);
      if (k < 0) return false;
      const { spec, h } = this.grid;
      const [x, y] = [spec.x0 + (k % spec.nx) * spec.dx, spec.y0 + Math.floor(k / spec.nx) * spec.dy];
      const top = h[k]! - this.tol;
      const d = Math.hypot(x - px, y - py);
      // 꼭 반지름만큼 떨어진 마디는 여기서 정하지 않는다(소재의 겉에 두께 0으로 닿는 것일 수 있다)
      if (d > r - this.tol || top <= pz + profileAt(t, d)) return false;
      const e = Math.hypot(x - qx, y - qy);
      return e > r || top <= qz + profileAt(t, e);
    };
    if (t.code === 0) {
      const rim = r - 0.5 * c;
      for (let k = 0; k < 13; k++) {
        const v = SIDES[k]! >= 1 ? r - (SIDES[k]! - 1) * c : SIDES[k]! <= -1 ? -r - (SIDES[k]! + 1) * c : SIDES[k]! * r;
        if (Math.abs(v) <= r && hit(Math.sqrt(Math.max(0, rim * rim - v * v)), v)) return true;
      }
      return false;
    }
    // 둥근 날은 살의 겉이 놓인 높이의 반지름에서 닿는다: 바로 앞과 둘레의 겉으로 어림한다
    for (const out of [0.95, 0.4, 0])
      for (let k = 0; k < 7; k++) {
        const [cos, sin] = [Math.cos((k * Math.PI) / 7.5 - 1.25), Math.sin((k * Math.PI) / 7.5 - 1.25)];
        const at = this.nodeAt(px + (ux * cos - uy * sin) * out * r, py + (uy * cos + ux * sin) * out * r);
        if (at < 0) continue;
        const up = this.grid.h[at]! - pz;
        if (up <= 0) continue;
        const d = Math.max(0, radiusAt(t, up) - 0.4 * c);
        if (hit(d * cos, d * sin)) return true;
      }
    return false;
  }

  /** 가장 가까운 마디(격자 밖이면 -1) */
  private nodeAt(x: number, y: number): number {
    const { x0, y0, dx, dy, nx, ny } = this.grid.spec;
    const i = Math.round((x - x0) / dx);
    const j = Math.round((y - y0) / dy);
    return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i;
  }

  /** 칸 k … e를 둘레의 마디로 가른다. still: 날이 낮출 수 있는 마디를 만나면 아무것도 적지 않고 거짓(그 밖의 답은 같다) */
  private scan(t: PreparedTool, ax: number, ay: number, az: number, dx: number, dy: number, dz: number, f: number, step: number, k: number, e: number, still = false): boolean {
    const { spec, h, bmax } = this.grid;
    const { nx, ny } = spec;
    const { bins, near, tol, flesh } = this;
    const [u0, u1] = [f + step * k, f + step * (e + 1)];
    const R = t.r + this.pad;
    const [x0, y0, z0] = [ax + dx * u0, ay + dy * u0, az + dz * u0];
    const [vx, vy, vz] = [dx * (u1 - u0), dy * (u1 - u0), dz * (u1 - u0)];
    const l2 = vx * vx + vy * vy;
    const low = Math.min(z0, z0 + vz) + tol;
    const n = e - k + 1;
    const slack = 1e-9 * t.r;
    /** 이 칸들 앞에 지나온 길이 칸 둘보다 길다(짧은 이동은 이동마다 높이 지도가 낮아지므로 볼 것이 없다) */
    const late = (u0 - f) * Math.hypot(dx, dy, dz) > 2 * this.cell;
    near.fill(0, 0, n + 1);
    const bin = (u: number): number => Math.max(0, Math.min(n - 1, Math.floor(u * n)));
    /** 아직 깎는다고 하지 않은 칸의 수: 모두 깎으면 그만 본다 */
    let left = n;
    const [i0, i1, j0, j1] = this.blocks(Math.min(x0, x0 + vx) - R, Math.max(x0, x0 + vx) + R, Math.min(y0, y0 + vy) - R, Math.max(y0, y0 + vy) + R);
    for (let bj = j0; bj <= j1; bj++)
      for (let bi = i0; bi <= i1; bi++) {
        if (!(bmax[bj * this.wide + bi]! > low)) continue;
        const [ia, ib] = [bi * BLOCK, Math.min(nx - 1, bi * BLOCK + BLOCK - 1)];
        const [ja, jb] = [bj * BLOCK, Math.min(ny - 1, bj * BLOCK + BLOCK - 1)];
        const kept = flesh ? flesh.survey(spec.x0 + ia * spec.dx, spec.x0 + ib * spec.dx, spec.y0 + ja * spec.dy, spec.y0 + jb * spec.dy, Math.max(spec.bottom, low - tol), bmax[bj * this.wide + bi]!) : WHOLE;
        if (kept === EMPTY) continue;
        for (let j = ja; j <= jb; j++) {
          const wy = spec.y0 + j * spec.dy - y0;
          for (let i = ia; i <= ib; i++) {
            let top = h[j * nx + i]!;
            if (!(top > low)) continue;
            const wx = spec.x0 + i * spec.dx - x0;
            const kk = wx * vx + wy * vy;
            const q = l2 > 0 ? Math.max(0, Math.min(1, kk / l2)) : 0;
            const d2 = (wx - vx * q) ** 2 + (wy - vy * q) ** 2;
            if (d2 > R * R) continue;
            // 629차: 높이 지도는 이 선분을 다 간 뒤에야 낮아진다. 앞의 칸에서 이미 깎고 지나간 마디는 그 날의 아랫면까지 낮은 것이다(전에는 뒤에서도 닿아 있다고 셌다)
            if (late) {
              top = Math.min(top, lowest(t, ax, ay, az, x0, y0, z0, x0 + wx, y0 + wy));
              if (!(top > low)) continue;
            }
            if (still && d2 <= (t.r + slack) ** 2 && (!t.code || top > low + profileAt(t, Math.max(0, Math.sqrt(d2) - slack)) - slack)) return false;
            // 소재 상자의 겉은 꼭 맞는 자리다
            const inner = this.padOf(i, j, x0 + vx * q, y0 + vy * q, top);
            // 겉을 이만큼도 파고들지 않으면 두께 0으로 닿아 지나는 것이다
            const pad = inner || tol;
            if (d2 > (t.r + pad) ** 2 * (1 + 1e-12)) continue;
            if (t.code && top <= low + profileAt(t, Math.min(t.r, Math.max(0, Math.sqrt(d2) - pad)))) continue;
            // 다른 면에서도 깎인 기둥이면 남은 살의 토막마다
            const some = kept !== WHOLE;
            if (some && !(flesh!.left(spec.x0 + i * spec.dx, spec.y0 + j * spec.dy, Math.max(spec.bottom, low - tol), top) > tol)) continue;
            for (let q2 = 0; q2 < (some ? flesh!.count : 1); q2++) {
              const [roof, bed] = some ? [flesh!.upper[q2]!, flesh!.lower[q2]!] : [top, -Infinity];
              const wide = this.span(t, pad, wx, wy, z0, vz, l2, kk, roof - tol, n);
              if (!wide) continue;
              const own = inner ? (d2 <= t.r * t.r * (1 + 1e-12) ? this.span(t, 0, wx, wy, z0, vz, l2, kk, roof - tol, n) : null) : this.span(t, -tol, wx, wy, z0, vz, l2, kk, roof - tol, n);
              /** 공구 끝이 그 살의 아래로 빠져나가는 때 */
              const under = (at: readonly [number, number, number], p: number): number => (bed > low ? Math.min(at[2], this.span(t, p, wx, wy, z0, vz, l2, kk, bed, n)?.[0] ?? 1) : at[2]);
              near[bin(wide[0])]!++;
              // 이 선분이 깎는 마디는 가장 깊이 깎은 뒤에는 닿아 있는 것이 아니다. 곧장 내려가는 날은 끝으로만 깎는다
              near[bin(own ? under(own, 0) : l2 > 0 ? wide[1] : under(wide, pad)) + 1]!--;
              if (!own) continue;
              for (let b = bin(own[0]); b <= bin(under(own, 0)); b++) {
                if (bins[k + b] !== 2) left--;
                bins[k + b] = 2;
              }
            }
            if (!left) return true;
          }
        }
      }
    let sum = 0;
    for (let b = 0; b < n; b++) {
      sum += near[b]!;
      if (sum > 0 && !bins[k + b]) bins[k + b] = 1;
    }
    return true;
  }

  /**
   * 공구의 축이 (x, y)일 때 마디에서 날 쪽으로 살이 더 나와 있을 수 있는 만큼. 공구가 소재 상자의 밖이면 상자의 겉에 놓인 마디는 꼭 맞고, 바로 안쪽 마디는 겉의 마디가 같은 높이로 막고 있으면 볼 것이 없다.
   * 618차: 겉을 따라 이웃한 마디가 이미 깎였으면 살의 끝이 그 사이 어디에나 있을 수 있어 꼭 맞지 않는다
   */
  private padOf(i: number, j: number, x: number, y: number, top: number): number {
    const { h, spec } = this.grid;
    const { x0, y0, nx, ny, dx, dy } = spec;
    const row = j * nx;
    const [ex, ey] = [nx - 1, ny - 1];
    if (i > 1 && j > 1 && i < ex - 1 && j < ey - 1) return this.pad;
    /** 겉의 마디 k와 그 겉을 따라 양옆(step)의 마디가 모두 그만큼 높다. at = 겉에서 몇째(끝이면 옆이 하나다) */
    const face = (k: number, step: number, at: number, end: number): boolean => h[k]! >= top && (!at || h[k - step]! >= top) && (at === end || h[k + step]! >= top);
    const out = (x < x0 && i < 2 && face(row, nx, j, ey)) || (x > x0 + ex * dx && i > ex - 2 && face(row + ex, nx, j, ey)) || (y < y0 && j < 2 && face(i, 1, i, ex)) || (y > y0 + ey * dy && j > ey - 2 && face(ey * nx + i, 1, i, ex));
    return out ? 0 : this.pad;
  }

  /**
   * 623차: 둥근 날이 높이를 바꾸지 않고 옆으로 갈 때는 좁혀 가지 않고 바로 푼다(up = 공구 끝에서 마디까지, [a, b] = 날의 둘레가 지나는 동안).
   * 답을 n칸으로 나눠 쓰므로, 칸의 경계나 닿고 말고의 경계에 가까우면 undefined: 좁혀 간 답과 칸이 다를 수 있다
   */
  private level(t: PreparedTool, pad: number, ww: number, l2: number, kk: number, up: number, a: number, b: number, n: number): [number, number, number] | null | undefined {
    const mid = kk / l2;
    let m = Math.max(a, Math.min(b, mid));
    const d = Math.sqrt(Math.max(0, l2 * m * m - 2 * kk * m + ww));
    const deep = profileAt(t, Math.min(t.r, Math.max(0, d - pad)));
    if (Math.abs(up - deep) < 1e-6 * t.r) return undefined;
    if (deep > up) return null;
    /** 가장 가까운 때에서, 축이 v만큼 떨어지는 때까지 */
    const half = (v: number): number => Math.sqrt(Math.max(0, kk * kk - l2 * (ww - v * v))) / l2;
    // 끝의 평평한 데가 지나는 동안은 높이가 같다: 처음 든 때
    if (d < pad + t.flat) m = Math.max(a, mid - half(pad + t.flat));
    const w = radiusAt(t, up);
    if (w < t.r) {
      const h = half(w + pad);
      a = Math.max(a, mid - h);
      b = Math.min(b, mid + h);
    }
    const plain = (v: number): boolean => v <= 0 || v >= 1 || Math.abs(v * n - Math.round(v * n)) > 2e-4 * n;
    return plain(a) && plain(b) && plain(m) ? [a, b, m] : undefined;
  }

  /** 옆으로 pad만큼 키운 공구가 높이 top인 마디에 닿는 동안 [처음, 끝]과 가장 깊은 때(비율). 닿지 않으면 null. n = 답을 이만큼의 칸으로만 쓴다(0이면 값 그대로) */
  private span(t: PreparedTool, pad: number, wx: number, wy: number, z0: number, vz: number, l2: number, kk: number, top: number, n = 0): [number, number, number] | null {
    const R = t.r + pad;
    const ww = wx * wx + wy * wy;
    let [a, b] = [0, 1];
    if (l2 > 0) {
      const e = kk * kk - l2 * (ww - R * R);
      if (e < 0) return null;
      const w = Math.sqrt(e);
      [a, b] = [Math.max(0, (kk - w) / l2), Math.min(1, (kk + w) / l2)];
    } else if (ww > R * R) return null;
    if (!(b >= a)) return null;
    // 바닥이 평평한 채 옆으로 가면 닿는 동안 높이가 같다(가장 잦은 꼴이라 따로 — 623차)
    if (!t.code && !vz) return z0 < top ? [a, b, a] : null;
    const quick = n && !vz && l2 > 0 ? this.level(t, pad, ww, l2, kk, top - z0, a, b, n) : undefined;
    if (quick !== undefined) return quick;
    const low = (u: number): number => z0 + vz * u + (t.code ? profileAt(t, Math.min(t.r, Math.max(0, Math.sqrt(Math.max(0, l2 * u * u - 2 * kk * u + ww)) - pad))) : 0);
    // 평 끝이나 곧장 내려가는 길은 높이가 곧은 선이다: 그 밖은 아래로 볼록하므로 가장 낮은 때를 좁혀 간다
    let m = vz > 0 ? a : b;
    if (t.code && l2 > 0) {
      let [p, q] = [a, b];
      for (let k = 0; k < 24 && q - p > 1e-4; k++) {
        const [c, d] = [p + (q - p) / 3, q - (q - p) / 3];
        if (low(c) <= low(d)) q = d;
        else p = c;
      }
      m = (p + q) / 2;
    } else if (!vz) m = a;
    if (!(low(m) < top)) return null;
    const edge = (from: number): number => {
      if (low(from) < top) return from;
      let [p, q] = [from, m];
      for (let k = 0; k < 20; k++) {
        const c = (p + q) / 2;
        if (low(c) < top) q = c;
        else p = c;
      }
      return q;
    };
    return [edge(a), edge(b), m];
  }

  // ───────────────────────── 소재까지의 거리 ─────────────────────────

  private nearest(run: readonly AirPiece[], from: number, to: number, t: PreparedTool): number | null {
    let best = this.far;
    const step = BLOCK * this.cell;
    /** 토막 p의 [f, g](거리)에서 */
    const look = (p: AirPiece, f: number, g: number): number => {
      const on = (v: number): [number, number, number] => [p.a[0] + ((p.b[0] - p.a[0]) * v) / p.len, p.a[1] + ((p.b[1] - p.a[1]) * v) / p.len, p.a[2] + ((p.b[2] - p.a[2]) * v) / p.len];
      const [a, b] = [on(f), on(g)];
      // 소재 윗면보다 그만큼 위면 더 가까울 수 없다
      const up = Math.min(a[2], b[2]) - this.grid.spec.top;
      const v = up >= best ? up : this.gapAt(t, a, b, Math.min(this.far, best + 4 * step));
      best = Math.min(best, v);
      return v;
    };
    // 가장 가까운 데는 대개 소재에서 나온 데나 들어가는 데다: 두 끝부터 재면 가운데를 거의 건너뛴다
    const ends: [AirPiece, number, number][] = [];
    let at = 0;
    for (const p of run) {
      const [lo, hi] = [Math.max(from, at) - at, Math.min(to, at + p.len) - at];
      at += p.len;
      if (hi > lo) ends[ends.length ? 1 : 0] = [p, lo, hi];
    }
    if (ends.length) look(ends[0]![0], ends[0]![1], Math.min(ends[0]![2], ends[0]![1] + step));
    if (best > 0 && ends.length > 1) look(ends[1]![0], Math.max(ends[1]![1], ends[1]![2] - step), ends[1]![2]);
    else if (best > 0 && ends.length) look(ends[0]![0], Math.max(ends[0]![1], ends[0]![2] - step), ends[0]![2]);
    /** 마지막으로 잰 거리와, 그 뒤로 간 길 */
    let known = 0;
    let gone = 0;
    at = 0;
    for (const p of run) {
      const [lo, hi] = [Math.max(from, at) - at, Math.min(to, at + p.len) - at];
      at += p.len;
      if (!(hi > lo)) continue;
      const n = Math.max(1, Math.ceil((hi - lo) / step));
      for (let k = 0; k < n && best > 0; k++) {
        gone += (hi - lo) / n;
        // 가까워질 수 있는 것은 간 길만큼이다
        if (known - gone >= best) continue;
        known = look(p, lo + ((hi - lo) * k) / n, lo + ((hi - lo) * (k + 1)) / n);
        gone = 0;
      }
    }
    return best <= 0 ? 0 : best < this.far ? best : null;
  }

  /** 짧은 선분에서 소재까지의 거리(most보다 멀면 most) */
  private gapAt(t: PreparedTool, a: readonly [number, number, number], b: readonly [number, number, number], most: number): number {
    const { spec, h, bmax } = this.grid;
    const { nx, ny } = spec;
    const [vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l2 = vx * vx + vy * vy;
    const low = Math.min(a[2], b[2]);
    const [X0, X1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
    const [Y0, Y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
    const reach = t.r + this.pad + most;
    const [i0, i1, j0, j1] = this.blocks(X0 - reach, X1 + reach, Y0 - reach, Y1 + reach);
    let best = most;
    /** 옆으로 d, 위로 v만큼 떨어진 원기둥까지 */
    const away = (d: number, v: number): number => Math.hypot(Math.max(0, d), Math.max(0, v));
    const list: [number, number, number][] = [];
    /** 639차: 마디 사이에 숨은 벽은 그 덩어리의 가장 높은 마디보다 높을 수 있다: 소재 윗면까지 선다고 보고 따로 본다 */
    const thin: [number, number, number][] = [];
    for (let bj = j0; bj <= j1; bj++)
      for (let bi = i0; bi <= i1; bi++) {
        const [xa, xb] = [spec.x0 + bi * BLOCK * spec.dx, spec.x0 + Math.min(nx - 1, bi * BLOCK + BLOCK - 1) * spec.dx];
        const [ya, yb] = [spec.y0 + bj * BLOCK * spec.dy, spec.y0 + Math.min(ny - 1, bj * BLOCK + BLOCK - 1) * spec.dy];
        const d = Math.hypot(Math.max(0, xa - X1, X0 - xb), Math.max(0, ya - Y1, Y0 - yb));
        const g = away(d - t.r - this.pad, low - bmax[bj * this.wide + bi]!);
        if (g < most) list.push([g, bi, bj]);
        if (!this.flesh) thin.push([away(d - t.r - this.pad, low - spec.top), bi, bj]);
      }
    /** 점 (x, y)에 높이 top까지 선 살에서 가장 가까운 거리 */
    const from = (x: number, y: number, top: number, pad: number): number => {
      const [wx, wy] = [x - a[0], y - a[1]];
      const q = l2 > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / l2)) : 0;
      const gap = (u: number): number => this.off2(t, Math.max(0, Math.hypot(wx - vx * u, wy - vy * u) - pad), a[2] + vz * u - top);
      // 곧장 오르내리면 가장 낮은 끝에서 가장 가깝다
      let v = gap(l2 > 0 ? q : vz < 0 ? 1 : 0);
      // 기운 길에서는 옆으로 가장 가까운 때가 가장 가까운 때가 아니다(아래로 볼록하다)
      if (vz && l2 > 0 && v > 0) {
        let [c, d] = [0, 1];
        for (let k = 0; k < 16; k++) {
          const [e, f] = [c + (d - c) / 3, d - (d - c) / 3];
          if (gap(e) <= gap(f)) d = f;
          else c = e;
        }
        v = Math.min(v, gap((c + d) / 2));
      }
      return v;
    };
    // 가까울 수 있는 덩어리부터: 더 가까울 수 없으면 그친다
    list.sort((p, q) => p[0] - q[0]);
    for (const [g, bi, bj] of list) {
      if (g >= best) break;
      const [ja, jb] = [bj * BLOCK, Math.min(ny - 1, bj * BLOCK + BLOCK - 1)];
      const [ia, ib] = [bi * BLOCK, Math.min(nx - 1, bi * BLOCK + BLOCK - 1)];
      const kept = this.flesh ? this.flesh.survey(spec.x0 + ia * spec.dx, spec.x0 + ib * spec.dx, spec.y0 + ja * spec.dy, spec.y0 + jb * spec.dy, Math.max(spec.bottom, low - most), bmax[bj * this.wide + bi]!) : WHOLE;
      if (kept === EMPTY) continue;
      for (let j = ja; j <= jb; j++)
        for (let i = ia; i <= ib; i++) {
          const [x, y] = [spec.x0 + i * spec.dx, spec.y0 + j * spec.dy];
          let top = h[j * nx + i]!;
          const [wx, wy] = [x - a[0], y - a[1]];
          const q = l2 > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / l2)) : 0;
          const pad = this.padOf(i, j, a[0] + vx * q, a[1] + vy * q, top);
          const side = Math.hypot(wx - vx * q, wy - vy * q);
          if (away(side - t.r - pad, low - top) >= best) continue;
          if (kept !== WHOLE) {
            if (!(this.flesh!.left(x, y, Math.max(spec.bottom, low - most), top) > this.tol)) continue;
            top = this.flesh!.upper[0]!;
          }
          best = Math.min(best, from(x, y, top, pad));
        }
    }
    // 629차: 두 마디 사이에 숨은 벽까지(전에는 얇게 남은 살 위를 지나면 그 밑의 바닥까지 쟀다)
    for (const [g, bi, bj] of thin) {
      if (g >= best) continue;
      const walls = this.walls.of(bi, bj);
      for (let k = 0; k < walls.length; k += WALL) best = Math.min(best, from(walls[k]!, walls[k + 1]!, walls[k + 2]!, this.pad));
    }
    return best;
  }

  /** 공구 축에서 d, 공구 끝에서 아래로 v만큼 떨어진 점에서 날의 겉까지(닿으면 0) */
  private off2(t: PreparedTool, d: number, v: number): number {
    if (t.code < 3) {
      // 끝의 둥근 데는 반지름 flat인 고리에 놓인 반지름 rc의 원이다(평 끝이면 rc = 0)
      const [flat, rc] = t.code === 0 ? [t.r, 0] : [t.flat, t.rc];
      const e = Math.max(0, d - flat);
      return v + rc <= 0 ? Math.max(0, d - t.r) : v <= 0 && e <= 0 ? 0 : Math.max(0, Math.hypot(e, v + rc) - rc);
    }
    // 원뿔: 평평한 끝의 가장자리 (flat, 0)에서 (r, 높이)까지의 비탈과, 그 위의 원기둥
    const wide = t.r - t.flat;
    const top = wide * t.slope;
    const y = -v;
    if (y >= top) return Math.max(0, d - t.r);
    const e = d - t.flat;
    if (d <= t.r && y >= Math.max(0, e) * t.slope) return 0;
    if (e <= 0) return -y;
    const u = Math.max(0, Math.min(1, (e * wide + y * top) / (wide * wide + top * top)));
    return Math.hypot(e - u * wide, y - u * top);
  }

  // ───────────────────────── 지나간 길 ─────────────────────────

  /** 하고 있는 이동을 같은 공구가 전에 이미 지났나(이동마다 한 번만 찾는다) */
  private repeated(): boolean {
    if (this.asked) return this.again;
    this.asked = true;
    const { count } = this.moves;
    try {
      this.table ??= new Int32Array(2 ** Math.ceil(Math.log2(2 * count + 2))).fill(-1);
    } catch {
      // 표를 둘 기억이 없으면 모름으로 둔다
      return (this.again = false);
    }
    for (; this.put < this.going; this.put++) this.slot(this.put, true);
    return (this.again = this.slot(this.going, false));
  }

  /**
   * 이동 i와 같은 길이 표에 있나. add면 넣는다.
   * 642차: 두 끝이 0.0001 mm까지 어긋나도 같은 길이다. 컨트롤러가 옮긴 길(반경 보정)은 들어온 길과 나가는 길의 끝이 적은 자릿수만큼(0.00001 mm쯤) 어긋나, 같은 길로 나가는데 깎는 중이라고 했다.
   * 칸의 경계에 걸린 수는 옆 칸도 본다(칸은 어긋남의 이백 배라 거의 늘 한 칸만 본다)
   */
  private slot(i: number, add: boolean): boolean {
    const m = this.moves;
    if (m.kind[i] === MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST) return false;
    const table = this.table!;
    const p = m.points;
    const cell = this.tol * 20;
    const slip = this.slip;
    const key = this.key;
    let near = 0;
    // 거꾸로 가도 같은 수. 합만 보면 한 점을 가운데 두고 도는 반원들이 모두 한 자리에 몰린다: 차이도 넣는다(623차)
    for (let k = 0; k < 6; k++) {
      const [v, w] = [p[i * 3 + (k >> 1)]!, p[i * 3 + 3 + (k >> 1)]!];
      const q = (k & 1 ? Math.abs(v - w) : v + w) / cell;
      key[k] = Math.floor(q);
      const over = q - Math.floor(q);
      key[k + 6] = over < 0.011 ? -1 : over > 0.989 ? 1 : 0;
      if (key[k + 6]) near |= 1 << k;
    }
    // near의 부분집합마다: 그 수들만 옆 칸으로
    for (let sub = add ? 0 : near; ; sub = (sub - 1) & near) {
      let x = 0;
      for (let k = 0; k < 6; k++) x = Math.imul(x ^ (key[k]! + (sub & (1 << k) ? key[k + 6]! : 0)), 0x9e3779b1) ^ (x >>> 13);
      x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0;
      let k = (x ^ (x >>> 16)) & (table.length - 1);
      for (; table[k]! >= 0; k = (k + 1) & (table.length - 1)) {
        const [a, b] = [i * 3, table[k]! * 3];
        // 한 칸에 든 다른 길은 X의 합과 차이에서 거의 모두 갈린다
        if (Math.abs(p[a]! + p[a + 3]! - p[b]! - p[b + 3]!) < 2 * slip && Math.abs(Math.abs(p[a]! - p[a + 3]!) - Math.abs(p[b]! - p[b + 3]!)) < 2 * slip && this.alike(i, table[k]!)) return true;
      }
      if (add) table[k] = i;
      if (!sub) return false;
    }
  }

  private alike(i: number, o: number): boolean {
    const m = this.moves;
    const p = m.points;
    if (m.tool[i] !== m.tool[o] || (m.kind[i] === MOVE_ARC) !== (m.kind[o] === MOVE_ARC)) return false;
    const eps = this.slip;
    const ends = (back: boolean): boolean => [0, 1, 2].every((k) => Math.abs(p[i * 3 + k]! - p[o * 3 + k + (back ? 3 : 0)]!) < eps && Math.abs(p[i * 3 + 3 + k]! - p[o * 3 + k + (back ? 0 : 3)]!) < eps);
    const [same, back] = [ends(false), ends(true)];
    if (!same && !back) return false;
    if (m.kind[i] !== MOVE_ARC) return true;
    const [a, b] = [m.arc[i]!, m.arc[o]!];
    if (a < 0 || b < 0 || m.arcPlane[a] !== m.arcPlane[b] || [0, 1, 2].some((k) => Math.abs(m.arcCenter[a * 3 + k]! - m.arcCenter[b * 3 + k]!) > eps)) return false;
    const [s, r] = [m.arcSweep[a]!, m.arcSweep[b]!];
    const [u, v] = PLANE_AXES[m.arcPlane[a]!]!;
    const wide = Math.hypot(p[i * 3 + u]! - m.arcCenter[a * 3 + u]!, p[i * 3 + v]! - m.arcCenter[a * 3 + v]!);
    return (same && Math.abs(s - r) * wide < 4 * eps) || (back && Math.abs(s + r) * wide < 4 * eps);
  }
}
