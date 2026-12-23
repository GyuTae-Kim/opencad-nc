/**
 * 벡터로 적은 공구 방향(578차): Sinumerik `A3= B3= C3=`과 Heidenhain `LN … TX TY TZ`을 이동에 이어 두고, 재생하는 공구와 경로 위의 방향 선이 함께 쓴다.
 *
 * - 벡터는 좌표처럼 공작물 좌표의 것이라 기계 구조를 몰라도 그릴 수 있다. 공구 끝 → 자루 쪽이고(840D sl 프로그래밍 설명서의 검색 요지 — 「공구 어댑터 쪽을 가리키고 길이는 뜻이 없다」),
 *   적힌 길이와 상관없이 길이 1로 둔다. 돌린 좌표계(TRANS·ROT·PLANE …) 안의 벡터는 좌표와 함께 돌린다(정한 것)
 * - 한 블록 동안에는 앞 방향에서 새 방향까지 두 벡터가 놓인 평면에서 고르게 돈다. Sinumerik ORIVECT·ORIPLANE이 이 꼴이고(검색 요지), Heidenhain은 TCPM의
 *   PATHCTRL AXIS(회전축을 고르게)와 VECTOR 가운데 하나다(iTNC 530 사용 설명서 340 49x-07, 491쪽). 회전축을 고르게 돌리는 쪽은 기계 구조를 알아야 해 같은 꼴로 그린다(정한 것)
 * - 벡터 뒤에 회전축 각(A·B·C)을 적으면: A·B가 모두 0도면 똑바로 선 것으로, 아니면 기계 구조를 몰라 방향을 모르는 것으로 본다(정한 것). C만 돌면 똑바로 선 공구는 그대로다
 *
 * 579차: 기계 설정에서 5축 기계 구조를 고르면 공구 끝점 제어(G43.4·G234·TRAORI·M128) 동안의 각에서도 방향을 셈한다(kinOf·kinDir).
 * 580차: 기울인 작업 평면에 공구를 맞추는 프로그램(G53.1·CYCLE800·PLANE … TURN)은 평면의 법선이 공구 방향이라 구조를 몰라도 안다(planeNormal, emitter.ts setPlane).
 */
import { FLAG_MACHINE_EST, FLAG_START_EST, MOVE_RAPID, PLANE_AXES, arcLength, type NcDirs, type NcProgram } from './model';

/** 이만큼(길이 1 벡터의 성분) 안이면 같은 방향 — 셋째 자리로 반올림한 벡터까지(compare.ts DIR_TOL과 같은 까닭) */
const SAME = 0.0009;
/** 정반대에서 이만큼(라디안) 안이면 두 벡터가 놓인 평면을 정할 수 없다 — 셋째 자리로 반올림한 두 벡터가 만드는 어긋남 */
const FLIP = 0.0025;

/** 똑바로 섰는가(+Z) */
export const isUpright = (v: ArrayLike<number>, o = 0): boolean => v[o + 2]! > 0 && Math.abs(v[o]!) <= SAME && Math.abs(v[o + 1]!) <= SAME;

/** 같은 방향인가(길이 1끼리 — 0 0 0은 어느 것과도 같지 않다) */
export const sameDir = (v: ArrayLike<number>, w: ArrayLike<number>): boolean =>
  !!(v[0] || v[1] || v[2]) && !!(w[0] || w[1] || w[2]) && [0, 1, 2].every((k) => Math.abs(v[k]! - w[k]!) <= SAME);

/** 580차: 작업 평면을 놓는 변환 r의 법선(옮긴 Z축, 길이 1). 거울이 든 변환은 공구가 어느 쪽에서 들어가는지 몰라 0 0 0 */
export function planeNormal(r: ArrayLike<number>): number[] {
  const [x, y, z] = [r[2]!, r[5]!, r[8]!];
  const l = Math.hypot(x, y, z);
  const side = (r[3]! * r[7]! - r[6]! * r[4]!) * x + (r[6]! * r[1]! - r[0]! * r[7]!) * y + (r[0]! * r[4]! - r[3]! * r[1]!) * z;
  return side > 0 && l > 0 && l < Infinity ? [x / l, y / l, z / l] : [0, 0, 0];
}

/** Z축에서 기운 각(도, 0 ~ 180) */
export const tiltOf = (v: ArrayLike<number>): number => (Math.atan2(Math.hypot(v[0]!, v[1]!), v[2]!) * 180) / Math.PI;

/** 5축 기계 구조: 공작물에서 본 공구 방향 = R(outer)·R(inner)·Z. 축 번호는 0 A(X 둘레) · 1 B(Y) · 2 C(Z), sign은 축마다 도는 부호 */
export interface NcKin {
  outer: number;
  inner: number;
  sign: readonly number[];
}

/**
 * 기계 구조 글(NcMachineOptions.axes5) → 셈할 꼴(모르는 글이면 null).
 * + 각은 공작물에서 본 공구가 그 축 둘레로 오른손으로 도는 쪽이다(회전축 감기와 같음 — LinuxCNC 가공 센터 문서 「counterclockwise when viewed from the positive end」,
 * 「from the point of view of the workpiece」). 그래서 테이블은 반대로 돌고, 공작물에서 보면 공작물에 가까운 축이 바깥 회전이 된다:
 * - head-XY: X가 Y를 싣는 머리 → R(X)·R(Y) · table-XY: X가 Y를 싣는 테이블(공작물은 Y 위) → R(Y)·R(X) · mixed-XY: 머리 X, 테이블 Y → R(Y)·R(X)
 * - 뒤의 -X·-XY는 + 쪽이 반대로 도는 축
 * 안쪽이 C인 짝은 기울지 못하므로 구조가 아니다
 */
export function kinOf(code: string | undefined): NcKin | null {
  const m = /^(head|table|mixed)-([ABC])([ABC])(?:-([ABC]{1,2}))?$/.exec(code ?? '');
  if (!m) return null;
  const [p, q] = ['ABC'.indexOf(m[2]!), 'ABC'.indexOf(m[3]!)];
  const [outer, inner] = m[1] === 'head' ? [p, q] : [q, p];
  if (inner === 2 || inner === outer) return null;
  return { outer, inner, sign: ['A', 'B', 'C'].map((c) => (m[4]?.includes(c) ? -1 : 1)) };
}

/** 각 a(A·B·C, 도)에서의 공구 방향(공작물 좌표, 공구 끝 → 자루) */
export function kinDir(k: NcKin, a: ArrayLike<number>): number[] {
  const v = [0, 0, 1];
  for (const x of [k.inner, k.outer]) {
    const t = (k.sign[x]! * a[x]! * Math.PI) / 180;
    const [i, j] = [(x + 1) % 3, (x + 2) % 3];
    const [p, q] = [v[i]!, v[j]!];
    v[i] = p * Math.cos(t) - q * Math.sin(t);
    v[j] = p * Math.sin(t) + q * Math.cos(t);
  }
  return v;
}

/**
 * 기록의 상태(NcDirs.why): 0 각을 고르게 이음 · 1 공구 끝점 제어가 꺼짐 · 2 기울인 작업 평면 · 3 구조로 셈할 수 없는 축 · 4 각을 모름 · 5 두 방향이 놓인 평면으로 이음(PATHCTRL VECTOR) ·
 * 6 평면에 맞춰 도는 블록(580차 — 도는 동안은 모르고 닿은 뒤에 안다)
 */
export type DirWhy = 0 | 1 | 2 | 3 | 4 | 5 | 6;
const NO_ANGLE = [NaN, NaN, NaN];

/** 해석하며 방향을 모은다. 첫 칸은 프로그램 처음의 방향(모르는 방향은 0,0,0). 579차: angle(처음 각)을 주면 기록마다 각과 상태도 적는다 */
export class DirLog {
  private n = 0;
  private move = new Uint32Array(256);
  private line = new Uint32Array(256);
  /** 다음 기록 때의 이동 수(그 블록의 이동은 여기를 넘지 않는다) */
  private stop = new Uint32Array(256);
  private dir = new Float32Array(768);
  /** 579차: 기계 구조를 고른 때만 — 기록마다 각 셋(벡터로 정했거나 모르면 NaN)과 상태 */
  private ang: Float64Array | null = null;
  private why = new Uint8Array(256);

  constructor(first: readonly number[], angle?: readonly number[]) {
    if (angle) this.ang = new Float64Array(768);
    this.put(0, 0, first, angle ?? NO_ANGLE, 0);
  }

  private put(move: number, line: number, v: readonly number[], angle: readonly number[], why: DirWhy): void {
    const n = this.n++;
    if (n === this.move.length) {
      const more = <T extends Uint32Array | Float32Array | Float64Array | Uint8Array>(a: T): T => {
        const b = new (a.constructor as new (k: number) => T)(a.length * 2);
        b.set(a);
        return b;
      };
      this.move = more(this.move);
      this.line = more(this.line);
      this.stop = more(this.stop);
      this.dir = more(this.dir);
      this.why = more(this.why);
      if (this.ang) this.ang = more(this.ang);
    }
    this.move[n] = move;
    this.line[n] = line;
    this.stop[n] = 0xffffffff;
    this.dir.set(v, n * 3);
    this.why[n] = why;
    this.ang?.set(angle, n * 3);
  }

  /** 다음 이동(move)을 만들 블록(line)의 방향. 앞과 같으면 더 적지 않는다(각을 적는 때는 각과 상태까지 같아야 — A30에서 C만 한 바퀴 돌면 끝 방향은 같다) */
  add(move: number, line: number, v: readonly number[], angle: readonly number[] = NO_ANGLE, why: DirWhy = 0): void {
    const k = this.n - 1;
    if (this.stop[k]! > move) this.stop[k] = move;
    const turned = this.why[k] !== why || (!!this.ang && angle.some((x, a) => !Object.is(x, this.ang![k * 3 + a])));
    if (turned || v.some((x, a) => Math.abs(x - this.dir[k * 3 + a]!) > 1e-6)) this.put(move, line, v, angle, why);
  }

  /** 지금 방향을 모르는가 */
  get lost(): boolean {
    return this.dir.subarray((this.n - 1) * 3, this.n * 3).every((x) => !x);
  }

  finish(lines: ArrayLike<number>, count: number): NcDirs {
    const { n } = this;
    const move = this.move.slice(0, n);
    const end = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const stop = Math.min(count, this.stop[i]!);
      let m = move[i]!;
      // 앞 블록의 모서리 호(RND)가 이 블록의 이동을 넣을 때 먼저 들어간다
      if (i && m + 1 < stop && lines[m] !== this.line[i] && lines[m + 1] === this.line[i]) move[i] = ++m;
      if (i) while (m < stop && lines[m] === this.line[i]) m++;
      end[i] = m;
    }
    const why = this.why.slice(0, n);
    return { count: n, move, end, dir: this.dir.slice(0, n * 3), ...(this.ang ? { ang: this.ang.slice(0, n * 3) } : {}), ...(this.ang || why.some((v) => v) ? { why } : {}) };
  }
}

/** 두 방향(길이 1) 사이 t(0 ~ 1): 두 벡터가 놓인 평면에서 고르게 돈다. 정반대면 도는 평면을 정할 수 없어 끝까지 앞 방향으로 둔다(정한 것) */
export function dirMix(a: readonly number[], b: readonly number[], t: number): readonly number[] {
  if (t >= 1) return b;
  const cross = Math.hypot(a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!);
  const w = Math.atan2(cross, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!);
  if (t <= 0 || Math.PI - w < FLIP) return a;
  if (w < 1e-6) return b;
  const [p, q] = [Math.sin((1 - t) * w) / Math.sin(w), Math.sin(t * w) / Math.sin(w)];
  return [0, 1, 2].map((k) => a[k]! * p + b[k]! * q);
}

/** 이동 i에 걸리는 기록(그 이동까지 나온 마지막 것) */
function recordOf(d: NcDirs, i: number): number {
  let lo = 0;
  let hi = d.count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (d.move[mid]! <= i) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** 기록 r의 방향(모르면 null) */
function known(d: NcDirs, r: number): number[] | null {
  const v = [d.dir[r * 3]!, d.dir[r * 3 + 1]!, d.dir[r * 3 + 2]!];
  return v[0] || v[1] || v[2] ? v : null;
}

/** 기록 r의 블록을 f(0 ~ 1)만큼 지났을 때의 방향 */
function dirIn(d: NcDirs, r: number, f: number): readonly number[] | null {
  const to = known(d, r);
  const from = r > 0 ? known(d, r - 1) : null;
  if (f < 1 && d.why?.[r] === 6) return null;
  if (d.ang && r > 0 && f < 1) {
    // 579차: 두 끝을 각으로 적었으면 각을 고르게 잇는다(축 보간). 끝점 제어가 꺼진 동안은 똑바로 선 자리만 안다
    const a = d.ang.subarray(r * 3 - 3, r * 3 + 3);
    const why = d.why![r]!;
    const k = kinOf(d.kin);
    if (k && why < 2 && !a.some(Number.isNaN)) {
      const v = kinDir(k, [0, 1, 2].map((x) => a[x]! + (a[x + 3]! - a[x]!) * f));
      return why && !isUpright(v) ? null : v;
    }
    // 모르는 방향에서 돌아오는 블록은 끝에 닿아서야 안다
    if (!from) return null;
  }
  return to && from ? dirMix(from, to, f) : to;
}

/** 이동 i의 방향을 모르는 까닭(NcDirs.why — 적지 않은 자료면 0) */
export const dirWhy = (d: NcDirs, i: number): number => d.why?.[recordOf(d, i)] ?? 0;

/** 이동 i를 frac(0 ~ 1)만큼 지났을 때의 공구 방향(모르면 null). time = 이동마다 끝난 시각 */
export function dirAt(d: NcDirs, time: ArrayLike<number>, i: number, frac = 1): readonly number[] | null {
  const r = recordOf(d, i);
  const [first, end] = [d.move[r]!, d.end[r]!];
  if (i >= end) return known(d, r);
  const at = (k: number): number => (k > 0 ? time[k - 1]! : 0);
  const all = at(end) - at(first);
  return dirIn(d, r, all > 0 ? (at(i) - at(first) + (at(i + 1) - at(i)) * frac) / all : (i - first + frac) / (end - first));
}

/** 절삭 이동 가운데 공구가 기운 것의 수와 처음 이동(−1 = 없음), 방향을 모르는 것의 처음 이동 */
export function tiltedCuts(d: NcDirs, m: { count: number; kind: ArrayLike<number>; flags: ArrayLike<number> }): { count: number; first: number; unknown: number } {
  const out = { count: 0, first: -1, unknown: -1 };
  let r = 0;
  for (let i = 0; i < m.count; i++) {
    while (r + 1 < d.count && d.move[r + 1]! <= i) r++;
    if (m.kind[i] === MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST) continue;
    const from = i < d.end[r]! && r > 0 ? r - 1 : r;
    if (!known(d, r)) {
      if (out.unknown < 0) out.unknown = i;
    } else if (!isUpright(d.dir, r * 3) || (known(d, from) && (!isUpright(d.dir, from * 3) || (from !== r && swung(d, r))))) {
      if (!out.count++) out.first = i;
    }
  }
  return out;
}

/** 579차: 두 끝은 똑바른데 그 사이에 A·B가 도는 블록인가(A0 → A360) */
function swung(d: NcDirs, r: number): boolean {
  return !!d.ang && [r * 3, r * 3 + 1].some((k) => Math.abs(d.ang![k]! - d.ang![k - 3]!) > 0.05);
}

/** 방향 선의 간격: 절삭 범위 대각선의 1/TICK_SPAN, 길이는 대각선의 TICK_LENGTH. 길이 많은 프로그램(면 다듬질)도 TICK_MAX칸까지만 — 넘으면 경로를 덮는다 */
const TICK_SPAN = 24;
const TICK_LENGTH = 0.07;
const TICK_MAX = 240;

/** 절삭 길을 따라 고른 간격마다 공구 끝에서 자루 쪽으로 짧은 선분(세계 좌표에서 원점 o를 뺀 값, 이동 번호). 그릴 것이 없으면 null */
export function dirTicks(p: NcProgram, o: readonly number[]): { positions: Float32Array; ids: Uint32Array } | null {
  const d = p.dirs;
  if (!d) return null;
  const m = p.moves;
  const pts = m.points;
  const point = (i: number): Float64Array => pts.subarray(i * 3, i * 3 + 3);
  const center = (a: number): Float64Array => p.arcs.center.subarray(a * 3, a * 3 + 3);
  const length = (i: number): number => {
    const a = m.arc[i]!;
    if (a >= 0) return arcLength(point(i), point(i + 1), center(a), p.arcs.plane[a]!, p.arcs.sweep[a]!);
    return Math.hypot(pts[i * 3 + 3]! - pts[i * 3]!, pts[i * 3 + 4]! - pts[i * 3 + 1]!, pts[i * 3 + 5]! - pts[i * 3 + 2]!);
  };
  const drawn = (i: number): boolean => m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & (FLAG_MACHINE_EST | FLAG_START_EST));
  let total = 0;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = d.move[1] ?? 0; i < m.count; i++) {
    if (!drawn(i)) continue;
    total += length(i);
    for (let k = i * 3; k < i * 3 + 6; k++) {
      lo[k % 3] = Math.min(lo[k % 3]!, pts[k]!);
      hi[k % 3] = Math.max(hi[k % 3]!, pts[k]!);
    }
  }
  const size = Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
  if (!(total > 0) || !(size > 0)) return null;
  const n = Math.max(1, Math.min(TICK_MAX, Math.round((total / size) * TICK_SPAN)));
  const step = total / n;
  const pos: number[] = [];
  const ids: number[] = [];
  let next = 0;
  let gone = 0;
  let r = 0;
  /** 기록 r의 블록에서 지난 길이와 그 블록의 길이 */
  let inBlock = 0;
  let block = 0;
  for (let i = d.move[1] ?? 0; i < m.count && next <= n; i++) {
    const was = r;
    while (r + 1 < d.count && d.move[r + 1]! <= i) r++;
    if (r !== was) {
      inBlock = block = 0;
      for (let k = i; k < d.end[r]!; k++) block += length(k);
    }
    const l = length(i);
    if (drawn(i)) {
      for (; next <= n && next * step <= gone + l + total * 1e-9; next++) {
        const t = l > 0 ? Math.min(1, Math.max(0, (next * step - gone) / l)) : 1;
        const v = dirIn(d, r, i < d.end[r]! ? (block > 0 ? (inBlock + l * t) / block : t) : 1);
        if (!v) continue;
        const q = along(p, i, t);
        for (let k = 0; k < 3; k++) q.push(q[k]! + v[k]! * size * TICK_LENGTH);
        for (let k = 0; k < 6; k++) pos.push(q[k]! - o[k % 3]!);
        ids.push(i);
      }
      gone += l;
    }
    inBlock += l;
  }
  return ids.length ? { positions: Float32Array.from(pos), ids: Uint32Array.from(ids) } : null;
}

/** 이동 i 위의 점(t = 0 ~ 1). 호는 장면처럼 반지름·높이를 고르게 바꾼다(scene.ts) */
function along(p: NcProgram, i: number, t: number): number[] {
  const pts = p.moves.points;
  const q = [0, 1, 2].map((k) => pts[i * 3 + k]! + (pts[i * 3 + 3 + k]! - pts[i * 3 + k]!) * t);
  const a = p.moves.arc[i]!;
  if (a < 0) return q;
  const [x, y] = PLANE_AXES[p.arcs.plane[a]!]!;
  const [cx, cy] = [p.arcs.center[a * 3 + x]!, p.arcs.center[a * 3 + y]!];
  const [u, v] = [pts[i * 3 + x]! - cx, pts[i * 3 + y]! - cy];
  const r0 = Math.hypot(u, v);
  const s = r0 + (Math.hypot(pts[i * 3 + 3 + x]! - cx, pts[i * 3 + 3 + y]! - cy) - r0) * t;
  const w = Math.atan2(v, u) + p.arcs.sweep[a]! * t;
  q[x] = cx + s * Math.cos(w);
  q[y] = cy + s * Math.sin(w);
  return q;
}
